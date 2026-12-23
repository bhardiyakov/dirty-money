// ============================================================================
// Stealth — FURTIVIDADE do jogador a pé (Config.stealth):
//   • DERRUBAR POR TRÁS: agachado, chegando por trás de quem NÃO está te vendo (pedestre, policial, traficante), E — ou o golpe, de mãos
//     livres, faca ou taco — dá um mata-leão: ele apaga em SILÊNCIO. Ninguém ouve; só quem estiver OLHANDO vê (CrimeExposure decide,
//     como em qualquer agressão — policial derrubado à vista é agressão a policial). Fica desacordado, sem sangue, por koTime s; acorda
//     assustado: o pedestre foge, o policial/traficante volta e a polícia vem ver o lugar.
//     Com a FACA na mão, o golpe por trás é LETAL (morte silenciosa: homicídio — de novo, só se alguém viu).
//   • CARREGAR / ARRASTAR O CORPO (docs/arrastar-carregar.md): E perto de um desacordado, caído (Injury) ou morto. De pé, no OMBRO
//     (mais rápido, mas à vista); agachado, ARRASTANDO PELOS PÉS (devagar e discreto). O corpo é o RAGDOLL FÍSICO preso às mãos/ombro
//     (PhysRagdoll.hold/pin) e cada passo tem o clipe do jogador. Q troca; E solta (no ombro, põe no chão); clique no ombro ARREMESSA.
//     Na água funda o corpo AFUNDA (some: ninguém acha). Quem sangra deixa RASTRO arrastado. Visto carregando: flagrante (homicídio,
//     se morto; sequestro, se vivo).
//   • LIXEIRA (caçamba, latão, caixote): no ombro, E joga dentro — some; E de novo tira. Os corpos que você pega não somem (no máximo
//     Config.stealth.keepMax = 5 de cada vez — keep).
//   • PORTA-MALAS: com o corpo, E atrás de um carro parado o põe no porta-malas (some da vista; vai junto com o carro); E de novo tira.
//     Desacordado lá dentro ACORDA e bate na tampa: a polícia perto ouve (você junto do carro = sequestro em flagrante); abrir o
//     porta-malas solta a vítima — ela foge e liga (testemunha: dá para intimidar ou subornar antes).
//   • Corpo à vista é ACHADO: o pedestre grita e liga (a polícia vem ao lugar), o policial vai até lá — sem saber quem foi.
//   • "ESTÃO ME VENDO": o olho em cima da cabeça do personagem (só o ícone fechado = ninguém te vê; amarelo = quase; vermelho = te vendo)
//     e uma seta num anel em volta de você apontando cada um que te vê/quase — agachado, procurado ou arrastando um corpo.
// Os desacordados ficam com alive = false (fora da visão da polícia, da mira e das testemunhas) e `ko` = { t, dur, phase, by }; o
// update do NPC/policial chama Stealth.koTick enquanto `ko` existir.
// ============================================================================

const Stealth = {
	drag: null,              // { b: corpo, mode: 'carry' (no ombro, de pé) | 'drag' (arrastando, agachado), reported }
	bodies: new Set(),       // corpos que podem ser achados (derrubados por você ou que você arrastou)
	trunks: new Map(),       // carro → corpo no porta-malas
	kept: [],                // corpos "escolhidos" (você pegou): não somem — no máximo Config.stealth.keepMax (keep)
	settling: [],            // corpos soltos assentando: { b, inst } (o ragdoll físico até parar — _settleTick)
	bins: new Map(),         // lixeira (CityGrid.hideSpots) → corpos dentro
	takedowns: 0, found: 0,
	_t: 0, _seeT: 0, _dragSeenT: 0,

	// ------------------------------------------------------------------ quem é quem
	_kind(g, t) {
		if (g.gangs && g.gangs.members.includes(t)) return 'gang';
		return typeof PoliceOfficer !== 'undefined' && t instanceof PoliceOfficer ? 'cop' : 'npc';
	},
	// Ainda está no jogo? (reforço que foi embora, pedestre recolhido: o corpo some da lista do gerente dele)
	_inGame(g, b) {
		return (g.npcManager && g.npcManager.npcs.includes(b)) || (g.policeManager && g.policeManager.officers.includes(b)) || (g.gangs && g.gangs.members.includes(b));
	},
	_shown(a) { return a.visible !== false && (!a.mesh || a.mesh.isEnabled()); },
	_canAct(g) {
		const p = g.player;
		return g.mode === 'player' && p && p.alive && !p.rag && !p.swimming && !(p.depth > 0) && !g.hiding && !g.holdup && !(typeof Interiors !== 'undefined' && Interiors.active);
	},

	// Dá para derrubar `t` por trás agora? (agachado, perto, atrás dele, e ele não está te vendo nem brigando/fugindo)
	_valid(g, t, S) {
		const p = g.player, P = p.position;
		if (!t || !t.alive || t.rag || t.ko || t.free || t.index < 0 || t.surrendered || t.mugger || t._rage || t.arrest || t.shooting) return false;
		if (!t.actor || !this._shown(t.actor) || !Vehicle.sameLevel(t, p)) return false;
		const dx = P.x - t.position.x, dz = P.z - t.position.z, d = Math.hypot(dx, dz);
		if (d > S.reach || d < 0.2) return false;
		const h = t.heading || 0;
		if ((Math.sin(h) * dx + Math.cos(h) * dz) / d > S.behindCos) return false;         // (não está de costas para você)
		if (t.mind && t.mind.sees) return false;                                              // policial/traficante te vendo
		const st = t.fsm && t.fsm.name;
		if (t.fleeing || st === 'FIGHT' || st === 'HURT' || st === 'FLEE' || st === 'KO') return false;
		return MapGeo.hasLineOfSight(P.x, P.z, t.position.x, t.position.z);
	},
	target(g) {
		const S = Config.stealth;
		if (!S || !this._canAct(g) || !g.player.crouched || g.player.busy || this.drag) return null;
		let best = null, bd = Infinity;
		const P = g.player.position, try_ = (t) => { if (!this._valid(g, t, S)) return; const d = Math.hypot(P.x - t.position.x, P.z - t.position.z); if (d < bd) { bd = d; best = t; } };
		if (g.npcManager) for (const n of g.npcManager.npcs) try_(n);
		if (g.policeManager) for (const o of g.policeManager.officers) try_(o);
		if (g.gangs) for (const o of g.gangs.members) try_(o);
		return best;
	},

	// ------------------------------------------------------------------ o mata-leão
	takedown(g, t) {
		const S = Config.stealth, p = g.player, P = p.position;
		const h = Math.atan2(t.position.x - P.x, t.position.z - P.z);
		p.root.rotation.y = h;
		if (!p.playAction('takedown', { lock: 0 })) p.playAction('punch', { lock: 0 });
		const kind = this._kind(g, t);
		// ele: congela onde está, de costas para você, colado à sua frente
		if (kind === 'npc') { t._dodge = null; if (t._downed) t._downed(); if (t._clearActivity) t._clearActivity(); t.waiting = null; t.crossing = null; }
		else { t.shooting = false; t.action = null; t.drawn = false; t.free = null; t.vaulting = null; }
		if (t.index >= 0) { t.nav.crowd.removeAgent(t.index); t.index = -1; }
		t.fsm.setState({ name: 'KO', update() {} });
		t.alive = false;
		t.deadTimer = 1e9;
		t.ko = { t: 0, dur: S.koTime[0] + Math.random() * (S.koTime[1] - S.koTime[0]), phase: 'grab', by: 'player', kind, x: 0, z: 0 };
		t.position.x = P.x + Math.sin(h) * S.hold; t.position.z = P.z + Math.cos(h) * S.hold;
		t.heading = h;
		if (t.transform) t.transform.rotation.y = h;
		t.actor.setHeading(h);
		t.actor.play('idle', 'none', { restart: true });
		if (typeof Flinch !== 'undefined') Flinch.stagger(t, { dx: -Math.sin(h), dz: -Math.cos(h), omega: 2 });      // (puxado para trás)
		const lethal = p.weapon === 'knife';                                                      // (faca na mão: morte silenciosa)
		t.ko.lethal = lethal;
		this.bodies.add(t);
		this.takedowns++;
		// silencioso: só quem está colado e olhando se assusta; o crime é de quem VIU (CrimeExposure). Letal: o homicídio vem com a morte.
		if (g.npcManager) g.npcManager.alertViolence(P, S.noiseR, [t]);
		if (g.heat && !lethal) g.heat.commit(kind === 'cop' ? 'cop_assault' : 'assault');
		if (g.input) g.input.rumble(0.35, 0.2, 160);
		const who = kind === 'cop' ? 'o policial' : kind === 'gang' ? 'o traficante' : 'ele';
		g._flash(lethal ? 'Faca por trás — morte silenciosa' : g.wanted && g.wanted.level > 0 ? 'Derrubou em silêncio' : `Derrubou em silêncio — ${who} vai ficar apagado um tempo`);
		return true;
	},

	// Um quadro do desacordado (chamado pelo update do NPC/policial enquanto t.ko existe).
	koTick(t, dt) {
		const K = t.ko;
		K.t += dt;
		if (K.phase === 'grab' && K.t >= Config.stealth.grabT) {
			if (K.lethal) { this._kill(t); return; }
			K.phase = 'out'; t.actor.play('lie', 'none', { restart: true });
		}
		else if (K.phase === 'out' && K.t >= K.dur) {
			if (t._inTrunk) { K.phase = 'bang'; K.bangT = 0; }                    // (acordou no porta-malas: bate na tampa)
			else if (this.drag && this.drag.b === t) K.dur += 4;              // (sendo carregado: espera soltar)
			else {
				if (t._inBin) this.wakeInBin(t);                                 // (acordou na lixeira: pula para fora)
				K.phase = 'rise';
				if (!(t._lieProne && t.actor.play('getup_f', 'none', { restart: true })) && !t.actor.play('getup', 'none', { restart: true })) K.phase = 'up';
			}
		}
		if (K.phase === 'bang') { this._bangTick(t, dt); return; }
		if (!(this.drag && this.drag.b === t)) t.actor.setPosition(t.transform.position.x, t.transform.position.z);
		t.actor.update(dt);
		if (K.phase === 'up' || (K.phase === 'rise' && t.actor.done)) this._wake(t);
	},

	// Faca por trás: ele morre ali (sangue, o corpo no chão). O homicídio é do jogador — só vira crime se alguém viu (onKill → heat).
	_kill(t) {
		const g = this.game, K = t.ko, P = t.position;
		t.ko = null;
		t.hp = 0;
		t.fsm.setState({ name: 'DEAD', update() {} });
		t.deadTimer = K.kind === 'npc' ? 28 : 40;
		t.actor.play('dead', 'none', { restart: true });
		if (typeof Blood !== 'undefined') { const h = t.heading || 0; Blood.hit(P.x, P.z, Math.sin(h), Math.cos(h), 30, t); Blood.wound(t, 30, false); }
		if (K.kind === 'npc') { if (t.ctx && t.ctx.events && t.ctx.events.onKill) t.ctx.events.onKill(t, 'player', 'npc'); }
		else if (t.manager && t.manager.events && t.manager.events.onOfficerKilled) t.manager.events.onOfficerKilled(t, 'player');
		this.kills = (this.kills || 0) + 1;
	},

	// Acordado no porta-malas: bate na tampa. A polícia perto do carro ouve e vem; vendo você junto do carro = sequestro em flagrante.
	_bangTick(t, dt) {
		const K = t.ko, car = t._inTrunk, g = this.game;
		if (!car || !g) return;
		K.bangT -= dt;
		if (K.bangT > 0) return;
		K.bangT = Config.stealth.bangEvery;
		const C = car.position, P = g.player.position, S = Config.stealth;
		AudioFX.thud(C.x, C.z);
		const dP = Math.hypot(P.x - C.x, P.z - C.z), mine = g.activeCar === car || dP < 8;
		if (dP < 30 && (K.warnT = (K.warnT || 0) - S.bangEvery) <= 0) { K.warnT = 9; g._flash('🔊 Batidas no porta-malas: ele acordou!'); }
		const pm = g.policeManager;
		if (!pm) return;
		let heard = false, sees = false;
		for (const u of pm.units) {
			if (Math.hypot(u.position.x - C.x, u.position.z - C.z) > S.bangHear) continue;
			heard = true;
			if (u.mind && u.mind.sees) sees = true;
		}
		if (!heard) return;
		pm.alertNear(C, S.bangHear);
		if (mine && sees && g.heat) g.heat.commit('kidnapping', CrimeExposure.POLICE);
	},

	// Acordou: o pedestre foge assustado; o policial/traficante volta à ronda — e a polícia vem ver o lugar (sem estrela: não viram quem foi).
	_wake(t) {
		const g = this.game, K = t.ko, p = t.transform.position;
		t.ko = null;
		this.bodies.delete(t);
		if (this.drag && this.drag.b === t) this.drop(g, true);
		t.alive = true;
		t.hp = Math.max(t.hp, t.maxHp * 0.5);
		const pos = t.nav.closestPoint(p);
		p.copyFrom(pos);
		if (K.kind === 'npc') {
			t.params.maxSpeed = Config.npc.fleeSpeed;
			t.index = t.nav.crowd.addAgent(pos, t.params, t.transform);
			t.actor.play('idle', 'none', { restart: true });
			const pl = g && g.player ? g.player.position : p;
			t.panic(new BABYLON.Vector3(pl.x, 0, pl.z), true);
		} else {
			t.params.maxSpeed = t.spec.patrol;
			t.index = t.nav.crowd.addAgent(pos, t.params, t.transform);
			t.actor.play('idle', 'none', { restart: true });
			t.fsm.setState(new PolicePatrolState(t));
			if (t._counted) { t._counted = false; if (t.group && t.group.alive >= 0) t.group.alive++; }      // (traficante: volta a contar no grupo)
		}
		t.deadTimer = 0;
		if (typeof Bubbles !== 'undefined') Bubbles.say(t, K.kind === 'npc' ? 'Fui atacado! Polícia!' : 'Quem me pegou?!', { ms: 2200, key: 'ko' + (t.id || 0) });
		if (g && g.policeManager) g.policeManager.alertNear(pos, Config.police.callRadius);
	},

	// ------------------------------------------------------------------ arrastar e carregar
	// O corpo nas mãos é o RAGDOLL FÍSICO (PhysRagdoll.hold): arrastando, os dois tornozelos dele ficam COLADOS nos punhos do jogador e o
	// resto vem pelo chão como cair (balança, bate na parede, a cabeça escorrega); no ombro, a bacia dele presa em cima do ombro direito e
	// os joelhos na frente (o braço por cima das pernas), o tronco pendurado nas costas. Cada passo tem o seu clipe do jogador (gerador:
	// drag_grab, drag_idle/drag_walk, carry_pick, carry/carry_idle, carry_drop, carry_dump, carry_throw) e os pinos entram/saem no ponto
	// certo de cada um (DRAG_EV). Sem o corpo físico (sem Havok, boneco 2,5D, orçamento cheio) segue o arrasto antigo (corda e ombro).
	// Corpo mais perto para pegar: desacordado (ko), CAÍDO E VIVO (Injury: apagado ou agonizando — o de pé com o Resgate a fazer, o E é
	// do Resgate; agachado, arrasta) ou morto. Não quem os socorristas já estão atendendo nem o que está escondido.
	_grabbable(g, b) {
		if (b.alive || b.rag || b._carried || b._inTrunk || b._inBin || !b.actor || !this._shown(b.actor) || !b.transform) return false;
		if (b.ko) return b.ko.phase === 'out';
		if (b.downed) { const D = b.downed, u = D.unit; return !D.rise && !(u && (u.state === 'treat' || u.carried === b)); }
		return b.deadTimer > 0 || !!b.persist;
	},
	bodyNear(g) {
		if (!this._canAct(g) || g.player.busy || this.drag) return null;
		const P = g.player.position, R = Config.stealth.grabR;
		let best = null, bd = R;
		const try_ = (b) => {
			if (!this._grabbable(g, b)) return;
			const d = Math.hypot(P.x - b.position.x, P.z - b.position.z);
			if (d < bd && Vehicle.sameLevel(b, g.player)) { bd = d; best = b; }
		};
		if (g.npcManager) for (const n of g.npcManager.npcs) try_(n);
		if (g.policeManager) for (const o of g.policeManager.officers) try_(o);
		if (g.gangs) for (const o of g.gangs.members) try_(o);
		// (ferido agonizando, de pé, com o Resgate ainda a fazer — ligar, estancar —: o E é dele; agachado, arrasta)
		if (best && best.downed && best.downed.mode === 'agony' && !g.player.crouched && typeof Rescue !== 'undefined' && Rescue.prompt(g)) return null;
		return best;
	},
	// Pega o corpo: agachado, pelos PÉS (arrastar); de pé, no OMBRO. Larga a arma (as duas mãos no corpo) e levanta.
	grab(g, b, mode = null) {
		const p = g.player;
		mode = mode || (p.crouched ? 'drag' : 'carry');
		if (p.crouched) p.setCrouch(false);
		if (p.weapon !== 'none') p.equip('none');
		const D = this.drag = { b, mode, reported: false, inst: null, anim: null, trail: null, stuck: 0, retry: typeof PhysRagdoll !== 'undefined' && PhysRagdoll.on ? 1.2 : 0 };
		p.dragging = b; p.carrying = mode === 'carry'; p.dragFace = null;
		b._carried = true;
		this.bodies.add(b);
		if (b.downed && typeof Rescue !== 'undefined') Rescue.remove(b);
		this.keep(b);
		this._hold(D);
		this._play(g, mode === 'carry' ? 'carry_pick' : 'drag_grab');
		this.grabs = (this.grabs || 0) + 1;
		g._flash(mode === 'drag' ? 'Arrastando pelos pés (discreto) — Q põe no ombro · E solta' : 'Corpo no ombro — E solta (perto de lixeira/porta-malas: esconde) · clique arremessa · Q arrasta');
	},
	// O ragdoll físico segurado (ou null: o arrasto antigo). Pode chegar depois (o boneco 3D ainda aparecendo): _dragTick tenta de novo.
	_hold(D) {
		if (D.inst || typeof PhysRagdoll === 'undefined') return D.inst;
		D.inst = PhysRagdoll.hold(D.b.actor, D.b.transform.position, this._tonus(D.b));
		if (D.inst) { D.b.actor._ragPose = null; D.b.actor.mesh.position.y = 0.5; this.held = (this.held || 0) + 1; }
		return D.inst;
	},
	// O tônus do corpo segurado (Config.ragdoll.phys.tone.profiles): apagado ou agonizando ainda tem músculo; morto, não.
	_tonus(b) { return b.ko || b.downed ? 'unconscious' : 'dead'; },
	// Os clipes e o momento (fração do clipe) de cada coisa: pins = os pinos entram; place = até aqui o jogador encaixa no corpo; free =
	// solta (carry_drop: no chão; carry_throw: arremessa); hide = some dentro (lixeira, porta-malas).
	DRAG_EV: {
		drag_grab: { dur: 1.0, place: 0.3, pins: 0.45 },
		carry_pick: { dur: 1.4, place: 0.3, pins: 0.38, knees: 0.6 },
		carry_drop: { dur: 1.4, free: 0.72 },
		carry_dump: { dur: 1.1, lift: [0.15, 0.55], hide: 0.6 },
		carry_throw: { dur: 0.83, free: 0.5 },
	},
	_play(g, name, o = {}) {
		const p = g.player, E = this.DRAG_EV[name] || { dur: 1 };
		const c = p.actor.sheet && p.actor.sheet.getClip && p.actor.sheet.getClip(name, 'none');
		const dur = c && c.frames && c.fps ? c.frames / c.fps : E.dur;
		p.action = null;
		const I = this.drag.inst, w = I && I.pins.get('pel');
		if (w && w.weld && /^carry_(drop|dump|throw)$/.test(name)) {
			I.swingAng = 0; I.sway('knee', null); I.sway('neck', null);
			I.pin('pel', 1, 0.3);
		}
		const played = p.playAction(name, { lock: 0 });
		this.drag.anim = Object.assign({ name, t: 0, dur, E, played }, o);
		this.drag.stuck = 0;
	},
	// Solta o corpo das mãos (vel: arremesso). Ele cai e assenta pela física (settling); o ferido volta para a lista do Resgate.
	_release(g, vel = null, spin = 0) {
		const D = this.drag;
		if (!D) return;
		const b = D.b, p = g && g.player;
		this.drag = null;
		if (p) { p.dragging = null; p.carrying = false; p.dragFace = null; if (p.action && /^(drag_|carry_)/.test(p.action.name)) p.action = null; }
		b._carried = false;
		if (D.inst && !D.inst.done) { D.inst.release(vel, spin); this.settling.push({ b, inst: D.inst }); }
		else this._dropOld(g, D);
		if (b.downed && b.downed.mode === 'agony' && typeof Rescue !== 'undefined') Rescue.add(b);
	},
	drop(g, quiet = false) {
		const D = this.drag;
		if (!D) return;
		const b = D.b;
		this._release(g);
		if (D.anim && D.anim.name !== 'carry_drop' && D.mode === 'carry') this.drops = (this.drops || 0) + 1;
		// na água funda: afunda (some de vez — ninguém acha)
		if (g && b.transform && this._deep(b.transform.position.x, b.transform.position.z)) { this._sink(g, b); return; }
		if (!quiet && g) g._flash('Soltou o corpo');
	},
	// Sem o corpo físico: do ombro para o chão, ao lado (o de sempre).
	_dropOld(g, D) {
		const b = D.b, p = g && g.player;
		if (b.actor && b.actor.mesh) b.actor.mesh.position.y = 0.5;
		if (D.mode === 'carry' && p && b.transform) {
			const h = p.root.rotation.y, q = this._tmp || (this._tmp = new BABYLON.Vector3());
			q.set(p.position.x + Math.sin(h) * 0.8, 0, p.position.z + Math.cos(h) * 0.8);
			MapGeo.resolveCircle(q, 0.3);
			b.transform.position.x = q.x; b.transform.position.z = q.z;
			b.actor.setPosition(q.x, q.z);
		}
	},
	// E com o corpo nas mãos: arrastando, solta; no ombro, põe no chão com o clipe (carry_drop) — ou, perto de um porta-malas/lixeira,
	// joga dentro (carry_dump); na água funda, joga na água.
	putDown(g) {
		const D = this.drag;
		if (!D || D.anim) return false;
		if (D.mode === 'drag' || !D.inst) { this.drop(g); return true; }
		this._play(g, 'carry_drop');
		return true;
	},
	// Clique com o corpo: no ombro, ARREMESSA à frente; arrastando, solta.
	attack(g) {
		const D = this.drag;
		if (!D || D.anim) return;
		if (D.mode === 'carry' && D.inst) { this._play(g, 'carry_throw'); return; }
		this.drop(g, true);
	},
	// Q com o corpo: do ombro para os pés (põe no chão e pega pelos pés) ou dos pés para o ombro.
	toggleMode(g) {
		const D = this.drag;
		if (!D || D.anim) return;
		if (!D.inst) { D.mode = D.mode === 'carry' ? 'drag' : 'carry'; g.player.carrying = D.mode === 'carry'; return; }
		if (D.mode === 'carry') this._play(g, 'carry_drop', { keep: true, then: 'drag' });
		else { for (const k of ['fR', 'fL']) D.inst.unpin(k); D.mode = 'carry'; g.player.carrying = true; g.player.dragFace = null; this._play(g, 'carry_pick'); }
	},
	// Jogar dentro: o porta-malas (car) ou a lixeira (spot). O corpo sobe à frente e some lá dentro na fase `hide` do carry_dump.
	_dumpInto(g, car, spot) {
		const D = this.drag, p = g.player;
		const tx = car ? car.position.x - car.fwdToRef(this._f || (this._f = new BABYLON.Vector3())).x * car.halfLen : spot.x;
		const tz = car ? car.position.z - this._f.z * car.halfLen : spot.z;
		p.root.rotation.y = Math.atan2(tx - p.position.x, tz - p.position.z);
		this._play(g, 'carry_dump', { car, spot, tx, tz, top: car ? 1.05 : (spot.h || 1.2) + 0.25 });
	},
	_deep(x, z) { return typeof MapGeo !== 'undefined' && MapGeo.waterDepth && MapGeo.waterDepth(x, z) >= Config.stealth.sinkDepth; },
	// Desova: o corpo afunda. Desacordado jogado na água morre afogado — homicídio (se alguém viu).
	_sink(g, b) {
		const K = b.ko, x = b.transform.position.x, z = b.transform.position.z;
		if (K && g.heat) g.heat.commit(K.kind === 'cop' ? 'cop_killed' : 'homicide');
		if (typeof AudioFX !== 'undefined' && AudioFX.splash) AudioFX.splash(x, z); else AudioFX.thud(x, z);
		this.forget(b);
		b.ko = null; b._found = false;
		if (g.npcManager && g.npcManager.npcs.includes(b)) { b.alive = false; b.respawn(); }
		else { b.alive = false; b.deadTimer = 0; if (b.temp) b.actor.setVisible(false); }      // (policial/traficante: volta como outro; reforço some)
		this.sunk = (this.sunk || 0) + 1;
		g._flash('🌊 O corpo afundou — ninguém vai achar');
	},
	// O corpo saiu do jogo (afundou, voltou como outra pessoa): esquece arrasto, porta-malas, lixeira, "escolhido" e "corpo para achar".
	forget(b) {
		if (this.drag && this.drag.b === b) {
			const g = this.game, D = this.drag;
			this.drag = null;
			if (g && g.player) { g.player.dragging = null; g.player.carrying = false; g.player.dragFace = null; }
			if (D.inst) D.inst.dispose();
		}
		for (let i = this.settling.length - 1; i >= 0; i--) if (this.settling[i].b === b) { this.settling[i].inst.dispose(); this.settling.splice(i, 1); }
		if (b._inTrunk) { this.trunks.delete(b._inTrunk); b._inTrunk = null; if (b.actor) b.actor.setVisible(true); }
		if (b._inBin) this._unbin(b);
		const k = this.kept.indexOf(b);
		if (k >= 0) this.kept.splice(k, 1);
		b.persist = false; b._carried = false;
		if (b.actor && b.actor.mesh) b.actor.mesh.position.y = 0.5;
		this.bodies.delete(b);
	},

	// ------------------------------------------------------------------ corpos "escolhidos" (persistentes)
	// O corpo que você pegou fica no mundo como está (não some, não vira outra pessoa) — até Config.stealth.keepMax (5) de cada vez:
	// pegou o 6º, o mais antigo volta a ser um corpo comum (some com o tempo, como os outros). Para não pesar o jogo.
	keep(b) {
		const K = this.kept, i = K.indexOf(b);
		if (i >= 0) K.splice(i, 1);
		K.push(b);
		b.persist = true;
		while (K.length > (Config.stealth.keepMax || 5)) this._unkeep(K.shift());
	},
	_unkeep(b) {
		b.persist = false;
		if (!b.alive && !b.ko && !b.downed) b.deadTimer = Math.min(b.deadTimer > 0 ? b.deadTimer : 28, 28);      // (o morto volta a sumir com o tempo)
		this.unkept = (this.unkept || 0) + 1;
	},
	_keptTick(g) {
		for (let i = this.kept.length - 1; i >= 0; i--) {
			const b = this.kept[i];
			if (b.alive || !this._inGame(g, b)) { this.kept.splice(i, 1); b.persist = false; }      // (acordou, foi embora)
		}
	},

	// ------------------------------------------------------------------ lixeira (caçamba, latão, caixote — CityGrid.hideSpots)
	BIN_CAP: { dumpster: 2, barrel: 1, crate: 1 },
	_binFree(spot) { return spot && (this.bins.get(spot) || []).length < (this.BIN_CAP[spot.kind] || 1); },
	_bin(g, b, spot) {
		let L = this.bins.get(spot);
		if (!L) this.bins.set(spot, L = []);
		L.push(b);
		b._inBin = spot;
		b.transform.position.x = spot.x; b.transform.position.z = spot.z;
		b.actor.setPosition(spot.x, spot.z);
		b.actor.setVisible(false);
		this.bodies.delete(b);
		if (b.downed && typeof Rescue !== 'undefined') Rescue.remove(b);
		if (typeof AudioFX !== 'undefined') AudioFX.thud(spot.x, spot.z);
		if (CrimeExposure.evaluate(g) && g.heat) g.heat.commit(b.ko || b.downed ? 'kidnapping' : 'homicide');      // (à vista de alguém: flagrante)
		this.binned = (this.binned || 0) + 1;
		g._flash(`🗑 Corpo ${spot.kind === 'dumpster' ? 'na caçamba' : spot.kind === 'barrel' ? 'no latão' : 'no caixote'} — ninguém vai ver`);
	},
	// Sai da lixeira (tirado por você, acordou, voltou como outro): no chão, ao lado dela (do lado de `from`).
	_unbin(b, from = null) {
		const spot = b._inBin, L = spot && this.bins.get(spot);
		if (L) { const i = L.indexOf(b); if (i >= 0) L.splice(i, 1); if (!L.length) this.bins.delete(spot); }
		b._inBin = null;
		if (!spot || !b.transform) return;
		let dx = from ? from.x - spot.x : 0, dz = from ? from.z - spot.z : -1;
		const l = Math.hypot(dx, dz) || 1, r = Math.max(spot.w || 1, spot.d || 1) / 2 + 0.55;
		const q = this._tmp || (this._tmp = new BABYLON.Vector3());
		q.set(spot.x + dx / l * r, 0, spot.z + dz / l * r);
		if (typeof MapGeo !== 'undefined' && MapGeo.resolveCircle) MapGeo.resolveCircle(q, 0.3);
		b.transform.position.x = q.x; b.transform.position.z = q.z;
		b.actor.setPosition(q.x, q.z);
		b.actor.setVisible(true);
		b.actor._ragPose = null;
	},
	// Acordou dentro da lixeira: pula para fora (o desacordado do mata-leão e o apagado do Injury).
	wakeInBin(b) { if (b._inBin) { const g = this.game; this._unbin(b, g && g.player ? g.player.position : null); } },
	binWithBody(g) {
		const spot = typeof g._nearHideSpot === 'function' ? g._nearHideSpot(2.0) : null;
		return spot && this.bins.has(spot) ? spot : null;
	},

	// ------------------------------------------------------------------ porta-malas
	// Carro parado com a traseira a até trunkR de você (não moto, barco, viatura nem destruído).
	trunkCar(g) {
		if (!this._canAct(g) || g.player.busy) return null;
		const P = g.player.position, R = Config.stealth.trunkR, f = this._f || (this._f = new BABYLON.Vector3());
		let best = null, bd = R;
		for (const c of g.vehicleManager ? g.vehicleManager.vehicles : []) {
			if (!c || c.isBike || c.isBoat || c.spec.boat || c.isChopper || c.destroyed || c.wrecked || c.role || c.speed > 1 || !c.halfLen) continue;
			if (Math.abs(c.position.x - P.x) > 8 || Math.abs(c.position.z - P.z) > 8) continue;
			c.fwdToRef(f);
			const rx = c.position.x - f.x * (c.halfLen + 0.35), rz = c.position.z - f.z * (c.halfLen + 0.35), d = Math.hypot(P.x - rx, P.z - rz);
			if (d < bd && Vehicle.sameLevel(c, g.player)) { bd = d; best = c; }
		}
		return best;
	},
	// Põe o corpo no porta-malas do carro (o fim do carry_dump; sem o corpo físico, na hora).
	stow(g, car, b = this.drag && this.drag.b) {
		if (this.drag && this.drag.b === b) {
			const D = this.drag;
			this.drag = null; g.player.dragging = null; g.player.carrying = false; g.player.dragFace = null;
			if (D.inst) D.inst.dispose();
		}
		b._carried = false;
		b._inTrunk = car;
		this.trunks.set(car, b);
		this.bodies.delete(b);
		if (b.downed && typeof Rescue !== 'undefined') Rescue.remove(b);
		if (!b.ko && !b.downed) b.deadTimer = 1e9;                                         // (o morto fica lá até alguém tirar)
		b.actor.mesh.position.y = 0.5;
		b.actor._ragPose = null;
		b.actor.setVisible(false);
		AudioFX.thud(car.position.x, car.position.z);
		// pôr um corpo no porta-malas à vista de alguém é flagrante
		if (CrimeExposure.evaluate(g) && g.heat) g.heat.commit(b.ko || b.downed ? (b.ko && b.ko.kind === 'cop' ? 'cop_assault' : 'kidnapping') : 'homicide');
		this.stowed = (this.stowed || 0) + 1;
		g._flash(b.ko || b.downed ? '🚗 No porta-malas — ele vai acordar e bater na tampa; livre-se dele antes' : '🚗 Corpo no porta-malas — leve para longe (água funda: some de vez)');
	},
	// Tira o corpo do porta-malas: morto ou ainda apagado, vai para o seu ombro; acordado, pula fora, foge e liga.
	unstow(g, car) {
		const b = this.trunks.get(car);
		if (!b) return false;
		this.trunks.delete(car);
		b._inTrunk = null;
		const f = car.fwdToRef(this._f || (this._f = new BABYLON.Vector3())), x = car.position.x - f.x * (car.halfLen + 0.6), z = car.position.z - f.z * (car.halfLen + 0.6);
		b.transform.position.x = x; b.transform.position.z = z;
		b.actor.setPosition(x, z);
		b.actor.setVisible(true);
		const K = b.ko;
		if (K && K.phase === 'bang') {
			this._wake(b);
			const rep = { type: 'kidnapping', severity: 4, masked: !!(g.heat && g.heat.isMasked), x, z };
			if (K.kind !== 'npc') { if (g.heat) g.heat.commit('kidnapping', CrimeExposure.POLICE); }      // (era policial: ele mesmo te prende)
			else if (typeof Witnesses !== 'undefined') Witnesses.witness(g, b, 'kidnap', rep);
			g._flash('😱 Ele pulou do porta-malas e fugiu — vai ligar para a polícia!');
			return true;
		}
		if (!K && !b.downed) b.deadTimer = 28;
		b.actor._ragPose = null;
		this.grab(g, b, 'carry');
		return true;
	},
	_trunkTick(g) {
		for (const [car, b] of this.trunks) {
			const gone = car.destroyed || !(g.vehicleManager && g.vehicleManager.vehicles.includes(car)) || !this._inGame(g, b);
			if (!gone) continue;
			this.trunks.delete(car); b._inTrunk = null;
			if (!this._inGame(g, b)) continue;
			// o carro sumiu (rebocado, desmanchado) ou explodiu: o corpo some com ele
			b.ko = null; b.actor.setVisible(true);
			if (g.npcManager && g.npcManager.npcs.includes(b)) { b.alive = false; b.respawn(); } else { b.alive = false; b.deadTimer = 0; }
		}
	},

	// Um quadro com o corpo nas mãos: o clipe da vez (pinos, encaixe, soltar, esconder), as âncoras nas mãos/ombro, o rastro de sangue.
	_dragTick(g, dt) {
		const D = this.drag, b = D.b, p = g.player;
		const ok = !b.alive && !b.rag && b.transform && (b.ko || b.downed || b.deadTimer > 0 || b.persist) && g.mode === 'player' && p.alive && !p.rag && !p.swimming && this._inGame(g, b);
		if (!ok) { this.drop(g, true); return; }
		if (b.downed && b.downed.rise) { this.drop(g, true); return; }
		if (!b.ko && !b.downed) b.deadTimer = Math.max(b.deadTimer, 20);                         // (o morto não some na sua mão)
		p.carrying = D.mode === 'carry';
		this._seenTick(g, b, D, dt);
		if (!D.inst && D.retry > 0) { D.retry -= dt; this._hold(D); }
		const I = D.inst;
		if (I && I.done) { D.inst = null; }
		if (D.anim) { this._animTick(g, D, dt); if (this.drag !== D) return; }
		if (!D.inst) { if (D.retry <= 0) this._dragTickOld(g, D); return; }
		D.inst.setProfile(this._tonus(b));                                                       // (morreu nas mãos: amolece)
		D.dt = dt;
		this._pinTargets(g, D);
		D.inst.update(dt);
		// o ator (o lugar do corpo para o resto do jogo: quem acha, a câmera, o corte por distância) vai com a bacia
		const pel = D.inst.pelvis();
		b.transform.position.x = pel.x; b.transform.position.z = pel.z;
		b.actor.setPosition(pel.x, pel.z);
		p.dragFace = D.mode === 'drag' && !D.anim ? Math.atan2(pel.x - p.position.x, pel.z - p.position.z) : null;
		this._trailTick(g, D, dt);
		// enroscou (o corpo preso num muro, o pé longe da mão): solta
		const key = D.mode === 'drag' ? 'fR' : 'pel', pin = D.inst.pins.get(key);
		if (pin && pin.k >= 1) {
			D.stuck = D.inst.pinErr(key) > 0.75 ? D.stuck + dt : 0;
			if (D.stuck > 0.6) { this.drop(g, true); g._flash('O corpo enroscou — soltou'); }
		}
	},
	// Os pontos do jogador: os punhos (Char3D.FIST) e o alto do ombro direito; sem o boneco 3D, estimados do corpo.
	_handPt(p, sd, out) {
		const C = p.char3d, ok = C && C.shown && C.model && C.bonePt(Char3D.BONE['hand_' + sd], Char3D.FIST, out);
		if (ok) return out;
		const h = p.root.rotation.y, s = sd === 'R' ? 1 : -1, fx = Math.sin(h), fz = Math.cos(h);
		return out.set(p.position.x + fx * 0.5 + fz * 0.18 * s, this._gy(p) + 0.62, p.position.z + fz * 0.5 - fx * 0.18 * s);
	},
	_gy(p) { return typeof Relief !== 'undefined' && Relief.floor ? Relief.floor(p.position.x, p.position.z) : 0; },
	_shoulderPt(p, out) {
		const C = p.char3d, h = p.root.rotation.y, fx = Math.sin(h), fz = Math.cos(h);
		if (!(C && C.shown && C.model && C.bonePt(Char3D.BONE.uarm_R, null, out))) out.set(p.position.x + fz * 0.17, this._gy(p) + 1.42, p.position.z - fx * 0.17);
		return out.set(out.x - fx * 0.04 - fz * 0.04, out.y + 0.17, out.z - fz * 0.04 + fx * 0.04);     // (em cima do ombro, um pouco para dentro)
	},
	// Para onde vai cada âncora neste quadro.
	_pinTargets(g, D) {
		const I = D.inst, p = g.player, V = this._pv3 || (this._pv3 = [new BABYLON.Vector3(), new BABYLON.Vector3(), new BABYLON.Vector3()]);
		if (I.pins.has('fR')) { I.movePin('fR', this._handPt(p, D.swap ? 'L' : 'R', V[0])); I.movePin('fL', this._handPt(p, D.swap ? 'R' : 'L', V[1])); }
		const wp = I.pins.get('pel');
		if (wp && wp.weld) { this._carryPose(g, D, wp); return; }
		if (I.pins.has('pel')) {
			const sh = this._shoulderPt(p, V[0]), A = D.anim, h = p.root.rotation.y, fx = Math.sin(h), fz = Math.cos(h);
			// pondo no chão / jogando dentro: a bacia desce até o chão à frente / sobe por cima da borda
			if (A && A.name === 'carry_drop') {
				const u = Math.min(1, Math.max(0, (A.t / A.dur - 0.15) / 0.57)), e = u * u * (3 - 2 * u);
				const gy = (typeof Relief !== 'undefined' && Relief.floor ? Relief.floor(p.position.x + fx * 0.6, p.position.z + fz * 0.6) : 0) + 0.18;
				sh.set(sh.x + (p.position.x + fx * 0.6 - sh.x) * e, sh.y + (gy - sh.y) * e, sh.z + (p.position.z + fz * 0.6 - sh.z) * e);
			} else if (A && A.name === 'carry_dump') {
				const L = A.E.lift, u = Math.min(1, Math.max(0, (A.t / A.dur - L[0]) / (L[1] - L[0]))), e = u * u * (3 - 2 * u);
				const gy = (typeof Relief !== 'undefined' && Relief.floor ? Relief.floor(A.tx, A.tz) : 0) + A.top;
				const mx = p.position.x + (A.tx - p.position.x) * 0.75, mz = p.position.z + (A.tz - p.position.z) * 0.75;
				sh.set(sh.x + (mx - sh.x) * e, sh.y + (Math.max(gy, sh.y) - sh.y) * e, sh.z + (mz - sh.z) * e);
			}
			I.movePin('pel', sh);
			// os joelhos dele à frente do ombro, para baixo (o braço direito por cima das pernas): a coxa deitada no ombro
			const L = D.thigh || 0.4, r = Math.cos(h), rz = -Math.sin(h);
			for (const [k, s] of [['kR', 1], ['kL', -1]]) {
				if (!I.pins.has(k)) continue;
				V[1].set(sh.x + fx * L * 0.72 + r * 0.07 * s, sh.y - L * 0.55, sh.z + fz * L * 0.72 + rz * 0.07 * s);
				I.movePin(k, V[1]);
			}
			I.blocker(V[2].set(p.position.x, this._gy(p), p.position.z));
		}
	},
	_carryCfg() { return (Config.ragdoll.phys.tone && Config.ragdoll.phys.tone.carry) || {}; },
	// NO OMBRO — a pose FIXA (Config.ragdoll.phys.tone.carry): a barriga dele em cima do seu ombro direito, o tronco e a cabeça descendo
	// pelas suas costas (tilt), a bacia/bunda para a frente e para cima, as coxas à sua frente (legTilt; os joelhos presos), o braço
	// direito por cima delas. O tronco é SOLDADO (posição e rotação): o corpo não gira em volta do ombro. Solto: a cabeça, as canelas e
	// os braços — com o balanço no ritmo dos passos (swing).
	_carryPose(g, D, wp) {
		const I = D.inst, p = g.player, CC = this._carryCfg(), V3 = BABYLON.Vector3, dt = D.dt || 1 / 60;
		const V = this._cpv || (this._cpv = { sh: new V3(), U: new V3(), F: new V3(), pos: new V3(), q: new BABYLON.Quaternion(), hip: new V3(), k: new V3() });
		const h = p.root.rotation.y, fx = Math.sin(h), fz = Math.cos(h);
		// o apoio: o alto do ombro, relativo ao jogador e filtrado (a animação do ombro tremia o corpo inteiro); sem atraso ao andar
		const sh = this._shoulderPt(p, V.sh);
		sh.y += CC.lift || 0;
		const rel = sh.subtractInPlace(p.position), a = 1 - Math.exp(-dt / Math.max(1e-3, CC.smooth || 0.06));
		if (!D.rel) D.rel = rel.clone(); else V3.LerpToRef(D.rel, rel, a, D.rel);
		const anchor = V.sh.copyFrom(D.rel).addInPlace(p.position);
		// a bacia→pescoço desce pelas costas; a barriga para a frente (contra o ombro e as costas), um pouco para baixo
		const t = CC.tilt == null ? 0.55 : CC.tilt;
		V.U.set(-fx * Math.sin(t), -Math.cos(t), -fz * Math.sin(t));
		V.F.set(fx * Math.cos(t), -Math.sin(t), fz * Math.cos(t));
		I.poseOf(1, anchor, V.U, V.F, V.pos, V.q);
		I.movePin('pel', V.pos, V.q);
		// os joelhos: dos quadris (na pose rígida) uma coxa à frente e para baixo. O quadril herda a dobra de como o corpo caiu: se ficou
		// para trás, a coxa abre mais, até o joelho passar `legFwd` à frente do ombro (senão a perna entrava no peito do jogador)
		const L = D.thigh || 0.4, tilt = CC.legTilt == null ? 0.6 : CC.legTilt, fwd = CC.legFwd == null ? 0.14 : CC.legFwd;
		for (const [k, bone] of [['kR', 7], ['kL', 13]]) {
			if (!I.pins.has(k)) continue;
			I.posePt(bone, anchor, V.U, V.F, V.hip);
			const back = (anchor.x - V.hip.x) * fx + (anchor.z - V.hip.z) * fz, b = Math.max(tilt, Math.asin(Math.min(0.9, Math.max(0, (back + fwd) / L))));
			V.k.set(V.hip.x + fx * Math.sin(b) * L, V.hip.y - Math.cos(b) * L, V.hip.z + fz * Math.sin(b) * L);
			I.movePin(k, V.k);
		}
		I.blocker(V.k.set(p.position.x, this._gy(p), p.position.z));
		// o BALANÇO: o pêndulo das canelas e da cabeça no ritmo dos passos (parado, assenta)
		const W = CC.swing || {}, sp = Math.hypot(p.velocity ? p.velocity.x : 0, p.velocity ? p.velocity.z : 0) || Math.abs(p.speed || 0);
		D.walked = (D.walked || 0) + sp * dt;
		const ph = D.walked * (W.rate || 0.75) * Math.PI * 2, e = Math.min(1, sp / 2.5);
		I.sway('knee', (W.legs || 0) * e * (0.5 + 0.5 * Math.sin(ph)), CC.kneeBend == null ? 0.15 : CC.kneeBend);
		I.sway('neck', (W.head || 0) * e * Math.sin(ph + Math.PI / 2));
	},
	// O clipe da vez: o jogador encaixa no corpo, os pinos entram, solta, esconde. Acabou o clipe: o próximo passo (then).
	_animTick(g, D, dt) {
		const A = D.anim, p = g.player, I = D.inst, E = A.E;
		A.t += dt;
		const u = A.t / A.dur;
		// o clipe foi cortado (levou um golpe, caiu): o que estava no meio para — no ombro sem os pinos, solta
		if (p.rag || (A.played && A.t > 0.15 && !(p.action && p.action.name === A.name) && u < 0.85)) {
			if (D.mode === 'carry' && I && !I.pins.has('pel')) { this.drop(g, true); return; }
			D.anim = null; return;
		}
		if (E.place && u <= E.place && I) this._placeTick(g, D, u / E.place);
		if (I) {
			if (A.name === 'drag_grab' && u >= E.pins && !I.pins.has('fR')) {
				// cada pé na mão do lado dele: de costas (os pés para você), o direito dele fica à SUA esquerda — cruza se for mais perto
				const V = this._pv3 || (this._pv3 = [new BABYLON.Vector3(), new BABYLON.Vector3(), new BABYLON.Vector3()]), d = BABYLON.Vector3.Distance;
				const hR = this._handPt(p, 'R', V[0]), hL = this._handPt(p, 'L', V[1]), a = I.bonePt(9), b = I.bonePt(15);
				D.swap = d(a, hR) + d(b, hL) > d(a, hL) + d(b, hR);
				I.pin('fR', 9, A.dur * 0.3); I.pin('fL', 15, A.dur * 0.3);
			}
			if (A.name === 'carry_pick') {
				if (u >= E.pins && !I.pins.has('pel')) {
					// o TRONCO soldado na pose do ombro (posição e rotação — _carryPose); a cabeça e as canelas soltas, com o balanço
					I.weld('pel', 1, A.dur * 0.47);
					D.thigh = BABYLON.Vector3.Distance(I.bonePt(7), I.bonePt(8)); D.rel = null; D.walked = 0;
					const W = this._carryCfg().swing || {};
					I.swingAng = W.ang || 0; I._tone();
				}
				if (u >= E.knees && !I.pins.has('kR')) { I.pin('kR', 8, A.dur * 0.3); I.pin('kL', 14, A.dur * 0.3); }
			}
			if (A.name === 'carry_drop' && u >= E.free && I.pins.size) {
				for (const k of [...I.pins.keys()]) I.unpin(k);
				I.blocker(null);
				if (!A.keep) { this.drops = (this.drops || 0) + 1; this.drop(g, true); g._flash('Pôs o corpo no chão'); return; }
			}
			if (A.name === 'carry_throw' && u >= E.free) {
				const h = p.root.rotation.y, S = Config.stealth.throwV || [3.2, 1.6];
				this.thrown = (this.thrown || 0) + 1;
				this._release(g, new BABYLON.Vector3(Math.sin(h) * S[0], S[1], Math.cos(h) * S[0]), 1.5);
				g._flash('Arremessou o corpo');
				return;
			}
			if (A.name === 'carry_dump' && u >= E.hide) {
				const b = D.b;
				if (A.car) { this.stow(g, A.car, b); return; }
				this.drag = null; p.dragging = null; p.carrying = false; p.dragFace = null;
				I.dispose();
				b._carried = false;
				this._bin(g, b, A.spot);
				return;
			}
		} else if (A.name === 'carry_dump' && u >= E.hide) {                     // (sem o corpo físico: some do mesmo jeito)
			if (A.car) { this.stow(g, A.car, D.b); return; }
			const b = D.b; this.drag = null; p.dragging = null; p.carrying = false; b._carried = false; b.actor.mesh.position.y = 0.5; this._bin(g, b, A.spot); return;
		} else if ((A.name === 'carry_drop' && u >= E.free && !A.keep) || (A.name === 'carry_throw' && u >= E.free)) { this.drop(g, true); return; }
		if (u >= 1) {
			D.anim = null;
			if (A.then === 'drag') { D.mode = 'drag'; p.carrying = false; this._play(g, 'drag_grab'); }
		}
	},
	// Começo do pegar: o jogador vai até o lugar dele (aos pés do corpo, de frente para ele; ao lado da bacia, para o ombro).
	_placeTick(g, D, k) {
		const p = g.player, I = D.inst, V = this._plv || (this._plv = [new BABYLON.Vector3(), new BABYLON.Vector3(), new BABYLON.Vector3()]);
		if (!D.spot) {
			const pel = I.bonePt(1, V[0]);
			let tx, tz;
			if (D.mode === 'drag') {
				const a = I.bonePt(9, V[1]), c = I.bonePt(15, V[2]), fx = (a.x + c.x) / 2, fz = (a.z + c.z) / 2;
				let dx = fx - pel.x, dz = fz - pel.z; const l = Math.hypot(dx, dz) || 1;
				tx = fx + dx / l * 0.5; tz = fz + dz / l * 0.5;
			} else {
				let dx = p.position.x - pel.x, dz = p.position.z - pel.z; const l = Math.hypot(dx, dz) || 1;
				tx = pel.x + dx / l * 0.55; tz = pel.z + dz / l * 0.55;
			}
			const q = this._tmp || (this._tmp = new BABYLON.Vector3());
			q.set(tx, 0, tz);
			if (typeof MapGeo !== 'undefined' && MapGeo.resolveCircle) MapGeo.resolveCircle(q, Config.player.radius);
			D.spot = { x0: p.position.x, z0: p.position.z, x: q.x, z: q.z, h0: p.root.rotation.y, h: Math.atan2(pel.x - q.x, pel.z - q.z) };
		}
		const S = D.spot, e = Math.min(1, k) * Math.min(1, k) * (3 - 2 * Math.min(1, k));
		p.position.x = S.x0 + (S.x - S.x0) * e; p.position.z = S.z0 + (S.z - S.z0) * e;
		let dh = S.h - S.h0; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
		p.root.rotation.y = S.h0 + dh * e;
		if (k >= 1) D.spot = null;
	},
	// RASTRO DE SANGUE: arrastando quem sangra (agonizando, morto ferido), o peito dele deixa uma faixa no chão por onde passa; no
	// ombro, pinga (gotas a cada ~0,8 m).
	_bleeds(b) {
		if (b.downed) return b.downed.mode === 'agony';
		return !b.ko && !b.alive && !b._noBlood;
	},
	_trailTick(g, D, dt) {
		if (typeof Blood === 'undefined' || !Blood.mesh || !this._bleeds(D.b)) return;
		const c = D.inst.bonePt(D.mode === 'drag' ? 2 : 3, this._v2 || (this._v2 = new BABYLON.Vector3()));
		const T = D.trail || (D.trail = { x: c.x, z: c.z, n: 0 });
		const dx = c.x - T.x, dz = c.z - T.z, d = Math.hypot(dx, dz);
		const step = D.mode === 'drag' ? Config.stealth.trailStep || 0.22 : 0.8;
		if (d < step) return;
		if (d < 3) {
			const gy = (typeof Relief !== 'undefined' && Relief.floor ? Relief.floor(c.x, c.z) : 0);
			if (D.mode === 'drag' && c.y - gy < 0.45) Blood.splat((c.x + T.x) / 2, (c.z + T.z) / 2, 0.21, 0.13 + Math.random() * 0.04, d * 0.5 + 0.05, dx, dz, 0.85 + Math.random() * 0.1);
			else if (D.mode === 'carry') { const sz = 0.07 + Math.random() * 0.05; Blood.splat(c.x, c.z, 0.21, sz, sz * 1.3, dx, dz, 0.85); }
			T.n++;
			this.trail = (this.trail || 0) + 1;
		}
		T.x = c.x; T.z = c.z;
	},
	// Sem o corpo físico: o corpo vem atrás, como numa corda (passou de `rope` u, é puxado até lá pelo chão andável), com a cabeça para
	// você; no ombro, o desenho do corpo atravessado em cima dele.
	_dragTickOld(g, D) {
		const b = D.b, p = g.player, S = Config.stealth, P = p.position, B = b.transform.position;
		p.dragFace = null;
		if (D.mode === 'carry') {
			const h = p.root.rotation.y;
			B.x = P.x - Math.sin(h) * 0.12; B.z = P.z - Math.cos(h) * 0.12;
			b.heading = h + Math.PI / 2;
			b.actor.setHeading(b.heading);
			b.actor.setPosition(B.x, B.z);
			b.actor.mesh.position.y = 0.5 + S.carryH;
			return;
		}
		b.actor.mesh.position.y = 0.5;
		const dx = B.x - P.x, dz = B.z - P.z, d = Math.hypot(dx, dz) || 1;
		if (d > S.rope) {
			const q = this._tmp || (this._tmp = new BABYLON.Vector3());
			q.set(P.x + dx / d * S.rope, 0, P.z + dz / d * S.rope);
			if (typeof MapGeo !== 'undefined' && MapGeo.resolveCircle) MapGeo.resolveCircle(q, 0.3);
			B.x = q.x; B.z = q.z;
		}
		const h = Math.atan2(P.x - B.x, P.z - B.z);
		b.heading = h;
		b.actor.setHeading(h);
		b.actor.setPosition(B.x, B.z);
		if (d > S.rope + 3) this.drop(g, true);                                                   // (enroscou: soltou)
	},
	// Solto: o corpo cai e assenta (o ragdoll comum); parado, fica deitado como caiu (lie/lie_f — a pose física congelada).
	_settleTick(g, dt) {
		for (let i = this.settling.length - 1; i >= 0; i--) {
			const S = this.settling[i], b = S.b;
			if (S.inst.done && b.actor._ragInst !== S.inst) { this.settling.splice(i, 1); continue; }      // (já foi: outro tomou o corpo)
			if (!this._inGame(g, b) || b.alive) { S.inst.dispose(); this.settling.splice(i, 1); continue; }
			const pel = S.inst.pelvis();
			b.transform.position.x = pel.x; b.transform.position.z = pel.z;
			b.actor.setPosition(pel.x, pel.z);
			if (!S.inst.update(dt)) continue;
			this.settling.splice(i, 1);
			const r = S.inst.finish();
			b.transform.position.x = r.x; b.transform.position.z = r.z;
			b.heading = r.heading;
			if (b.transform.rotation) b.transform.rotation.y = r.heading;
			b.actor.setHeading(r.heading);
			b.actor.setPosition(r.x, r.z);
			b._lieProne = r.prone;
			if (!b.actor.play(r.prone ? 'lie_f' : 'lie', 'none')) b.actor.play('dead', 'none');
			if (this._deep(r.x, r.z)) this._sink(g, b);
		}
	},

	// Carregando/arrastando à vista de alguém: flagrante — homicídio (morto) ou sequestro (desacordado). A polícia vendo: a cada 1,5 s
	// (a perseguição sobe); uma testemunha: o relato uma vez só (ela liga — dá para calar antes).
	_seenTick(g, b, D, dt) {
		this._dragSeenT -= dt;
		if (this._dragSeenT > 0 || !g.heat) return;
		this._dragSeenT = 1.5;
		const ex = CrimeExposure.evaluate(g);
		if (!ex) return;
		const cop = typeof PoliceOfficer !== 'undefined' && b instanceof PoliceOfficer;
		const type = b.ko ? (cop ? 'cop_assault' : 'kidnapping') : (cop ? 'cop_killed' : 'homicide');
		if (CrimeExposure.isLive(ex)) g.heat.commit(type);
		else if (!D.reported) { D.reported = true; g.heat.commit(type); }
	},

	// ------------------------------------------------------------------ corpo achado
	// A cada meio segundo: um corpo à vista de um pedestre (até sightNpc, de frente, sem parede) ou de um policial (até sightCop) é achado
	// — o pedestre grita e liga, o policial vai ver; a polícia de perto vem ao lugar (sem estrela, a não ser que vejam você).
	_findTick(g) {
		const S = Config.stealth;
		for (const b of this.bodies) {
			if (b.alive || !b.transform || (!b.ko && !(b.deadTimer > 0)) || !this._inGame(g, b)) { this.bodies.delete(b); continue; }
			if (b._found || (this.drag && this.drag.b === b)) continue;
			const B = b.position;
			let who = null;
			if (g.policeManager) for (const u of g.policeManager.officers) {
				if (!u.alive || u.rag) continue;
				const dx = B.x - u.position.x, dz = B.z - u.position.z, d = Math.hypot(dx, dz);
				if (d > S.sightCop || d < 0.5) continue;
				const h = u.heading || 0;
				if ((Math.sin(h) * dx + Math.cos(h) * dz) / d < 0.2) continue;
				if (MapGeo.hasLineOfSight(u.position.x, u.position.z, B.x, B.z)) { who = u; break; }
			}
			if (!who && g.npcManager) {
				let rays = 5;
				for (const n of g.npcManager.npcs) {
					if (!n.alive || n.rag || n.free || n.fleeing || rays <= 0) continue;
					const dx = B.x - n.position.x, dz = B.z - n.position.z, d = Math.hypot(dx, dz);
					if (d > S.sightNpc || d < 0.5) continue;
					if ((Math.sin(n.heading) * dx + Math.cos(n.heading) * dz) / d < 0.35) continue;
					rays--;
					if (MapGeo.hasLineOfSight(n.position.x, n.position.z, B.x, B.z)) { who = n; break; }
				}
			}
			if (!who) continue;
			b._found = true;
			this.found++;
			const cop = typeof PoliceOfficer !== 'undefined' && who instanceof PoliceOfficer;
			if (typeof Bubbles !== 'undefined') Bubbles.say(who, cop ? 'Tem alguém caído aqui!' : 'Socorro! Um corpo!', { ms: 2200, key: 'body' + (who.id || 0) });
			if (!cop && who.panic) who.panic(new BABYLON.Vector3(B.x, 0, B.z), true);
			const P = g.player.position, near = Math.hypot(P.x - B.x, P.z - B.z) < 45;
			if (g.policeManager) g.policeManager.alertNear(B, cop ? Config.police.callRadius * 0.6 : Config.police.callRadius);
			if (near) g._flash(cop ? '👁 Um policial achou o corpo — vai ver o lugar' : '👁 Acharam o corpo! A polícia vem ver o lugar');
		}
	},

	// ------------------------------------------------------------------ E e a dica na tela
	interact(g) {
		const D = this.drag;
		if (D) {
			if (D.anim) return true;                                                       // (no meio de um clipe: espera)
			const car0 = this.trunkCar(g), car = car0 && !this.trunks.has(car0) ? car0 : null, spot = !car0 && this._spotNear(g);
			if (car || (spot && this._binFree(spot))) {
				if (D.mode === 'drag' && D.inst) { this.toggleMode(g); return true; }          // (pelos pés: primeiro põe no ombro)
				if (D.inst) this._dumpInto(g, car, car ? null : spot);
				else if (car) this.stow(g, car);
				else { const b = D.b; this.drag = null; g.player.dragging = null; g.player.carrying = false; b._carried = false; b.actor.mesh.position.y = 0.5; this._bin(g, b, spot); }
				return true;
			}
			this.putDown(g); return true;
		}
		const t = this.target(g);
		if (t) return this.takedown(g, t);
		const car = this.trunkCar(g);
		if (car && this.trunks.has(car)) return this.unstow(g, car);                     // (atrás do carro com alguém dentro: o porta-malas primeiro)
		const b = this.bodyNear(g);
		if (b) { this.grab(g, b); return true; }
		const bin = this._canAct(g) && !g.player.busy && this.binWithBody(g);
		if (bin) {                                                                         // (a lixeira com corpo: tira o último que entrou)
			const L = this.bins.get(bin), o = L[L.length - 1];
			this._unbin(o, g.player.position);
			this.grab(g, o, 'carry');
			return true;
		}
		return false;
	},
	// A lixeira ao alcance (para jogar o corpo dentro).
	_spotNear(g) { return typeof g._nearHideSpot === 'function' ? g._nearHideSpot(2.0) : null; },
	prompt(g) {
		const D = this.drag;
		if (D) {
			if (D.anim) return '';
			const car = this.trunkCar(g), spot = !car && this._spotNear(g);
			if (car && !this.trunks.has(car)) return `<b>E</b> pôr o corpo no porta-malas<small>${D.mode === 'drag' ? 'primeiro vai para o ombro — ' : ''}some da vista e vai junto com o carro</small>`;
			if (spot) {
				const nm = spot.kind === 'dumpster' ? 'na caçamba' : spot.kind === 'barrel' ? 'no latão' : 'no caixote';
				return this._binFree(spot) ? `<b>E</b> jogar o corpo ${nm}<small>ninguém vê o que está lá dentro</small>` : `<b>E</b> soltar o corpo<small>não cabe mais ninguém ${nm}</small>`;
			}
			const h = g.player.root.rotation.y, deep = D.b.transform && this._deep(g.player.position.x + Math.sin(h) * 0.8, g.player.position.z + Math.cos(h) * 0.8);
			if (deep) return '<b>E</b> jogar o corpo na água<small>afunda — ninguém vai achar</small>';
			return D.mode === 'carry' ? '<b>E</b> pôr no chão<small>no ombro: à vista de todos — clique arremessa · Q arrasta pelos pés (discreto)</small>'
				: '<b>E</b> soltar os pés<small>arrastando: devagar e discreto — Q põe no ombro</small>';
		}
		if (!this._canAct(g)) return '';
		const t = this.target(g);
		if (t) return g.player.weapon === 'knife' ? '<b>E</b> faca por trás<small>morte silenciosa — só quem estiver olhando percebe</small>'
			: '<b>E</b> derrubar em silêncio<small>mata-leão por trás, sem ele ver — só quem estiver olhando percebe</small>';
		const car = this.trunkCar(g), tb = car && this.trunks.get(car);
		if (tb) return tb.ko && tb.ko.phase === 'bang' ? '<b>E</b> abrir o porta-malas<small>ele acordou — vai fugir e ligar para a polícia</small>' : '<b>E</b> tirar o corpo do porta-malas';
		const b = this.bodyNear(g);
		if (b) {
			const who = b.downed ? (b.downed.mode === 'agony' ? 'o ferido' : 'o desacordado') : b.ko ? 'o desacordado' : 'o corpo';
			return g.player.crouched ? `<b>E</b> arrastar ${who} pelos pés<small>devagar e discreto — corpo achado chama a polícia</small>`
				: `<b>E</b> pôr ${who} no ombro<small>agachado (Q): arrasta pelos pés — dá para esconder na lixeira ou no porta-malas</small>`;
		}
		if (!g.player.busy && this.binWithBody(g)) return '<b>E</b> tirar o corpo da lixeira';
		return '';
	},

	// ------------------------------------------------------------------ "estão me vendo"
	_build() {
		if (this.el) return;
		const st = document.createElement('style');
		st.textContent = `
			#seeEye { position: fixed; left: 0; top: 0; z-index: 11; pointer-events: none; display: none; white-space: nowrap;
				align-items: center; gap: 5px; padding: 3px 9px 3px 6px; border-radius: 999px; background: rgba(10,12,18,0.72); border: 1px solid rgba(255,255,255,0.12);
				color: #cbd5e1; font: 800 10px/1 var(--font, Inter, system-ui, sans-serif); letter-spacing: .06em; text-transform: uppercase; }
			#seeEye.on { display: flex; }
			#seeEye.hid { padding: 3px 5px; opacity: .8; }
			#seeEye.hid span { display: none; }
			#seeEye i { font-style: normal; font-size: 14px; font-family: var(--emoji, sans-serif); }
			#seeEye.near { color: #fbbf24; border-color: rgba(251,191,36,0.55); }
			#seeEye.see { color: #fff; background: rgba(185,28,28,0.88); border-color: #fca5a5; animation: seeP .5s ease-in-out infinite alternate; }
			@keyframes seeP { to { box-shadow: 0 0 14px rgba(248,113,113,0.8); } }
			#seeRing { position: fixed; inset: 0; pointer-events: none; z-index: 10; }
			#seeRing b { position: absolute; left: 0; top: 0; width: 0; height: 0; border-left: 9px solid transparent; border-right: 9px solid transparent; border-bottom: 16px solid #fbbf24;
				filter: drop-shadow(0 0 3px rgba(0,0,0,0.8)); display: none; }
			#seeRing b.see { border-bottom-color: #ef4444; }
			body:not(.mobile) #seeEye { font-size: 11px; }`;
		document.head.appendChild(st);
		const el = this.el = document.createElement('div');
		el.id = 'seeEye';
		el.innerHTML = '<i></i><span></span>';
		document.body.appendChild(el);
		const ring = this.ring = document.createElement('div');
		ring.id = 'seeRing';
		ring.innerHTML = '<b></b><b></b><b></b><b></b><b></b><b></b>';
		document.body.appendChild(ring);
	},

	// Quem te vê agora (vermelho) ou quase (amarelo): policiais e viaturas (PoliceManager: mind.sees / mind.near), traficantes, helicóptero.
	watchers(g) {
		const out = [];
		const pm = g.policeManager;
		if (pm) {
			for (const u of pm.units) { const m = u.mind; if (m && (m.sees || m.near)) out.push({ x: u.position.x, z: u.position.z, see: !!m.sees }); }
			if (pm.heli && pm.heli.alive && pm.heli.sees && !(g.hiding && !g.hiding.seen)) out.push({ x: pm.heli.position.x, z: pm.heli.position.z, see: true, heli: true });
		}
		if (g.gangs) for (const u of g.gangs.members) if (u.alive && !u.rag && u.mind && u.mind.sees) out.push({ x: u.position.x, z: u.position.z, see: true });
		return out;
	},

	_seeTick(g) {
		this._build();
		const p = g.player, wanted = g.wanted && g.wanted.level > 0;
		const show = g.mode === 'player' && p && p.alive && !g.menu.isOpen && !g.death && !g.arrest && (p.crouched || wanted || !!this.drag) && !(typeof Interiors !== 'undefined' && Interiors.active);
		const W = show ? this.watchers(g) : [];
		const see = W.some((w) => w.see), near = !see && W.length > 0;
		this.state = !show ? null : see ? 'see' : near ? 'near' : 'hidden';
		const el = this.el;
		el.classList.toggle('on', show && (W.length > 0 || p.crouched || !!this.drag));
		el.classList.toggle('see', see); el.classList.toggle('near', near); el.classList.toggle('hid', !see && !near);
		const txt = see ? 'te vendo' : near ? 'quase te vendo' : 'ninguém te vê';
		if (el._t !== txt) { el._t = txt; el.children[0].textContent = see ? '👁️' : near ? '👀' : '🫣'; el.children[1].textContent = txt; }
		// o olho em cima da cabeça; as setas num anel em volta do corpo, apontando cada um — as 6 mais perto
		const B = this.ring.children, P = p.position, yaw = typeof CompassCamera !== 'undefined' ? CompassCamera.yaw || 0 : 0;
		const head = this._proj(g, P, 2.3), body = this._proj(g, P, 1.0);
		if (show) el.style.transform = `translate(calc(${head.x.toFixed(0)}px - 50%), ${(head.y - 30).toFixed(0)}px)`;
		W.sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z));
		const cx = body.x, cy = body.y, R = Math.min(innerWidth, innerHeight) * 0.3;
		for (let i = 0; i < B.length; i++) {
			const w = W[i], b = B[i];
			if (!w) { b.style.display = 'none'; continue; }
			const a = Math.atan2(w.x - P.x, w.z - P.z) - yaw;                                     // (0 = para cima na tela)
			b.style.display = 'block';
			b.className = w.see ? 'see' : '';
			b.style.transform = `translate(${(cx + Math.sin(a) * R - 9).toFixed(0)}px, ${(cy - Math.cos(a) * R - 8).toFixed(0)}px) rotate(${(a * 180 / Math.PI).toFixed(0)}deg)`;
		}
	},

	// Ponto do mundo (x, altura y, z) na tela, em px de CSS; sem cena pronta, o meio da tela.
	_proj(g, src, y) {
		const W = innerWidth, H = innerHeight;
		try {
			const cam = g.camera.camera, eng = g.gameEngine.engine, rw = eng.getRenderWidth(), rh = eng.getRenderHeight();
			const v = BABYLON.Vector3.Project(this._pv || (this._pv = new BABYLON.Vector3()).set(src.x, y, src.z), BABYLON.Matrix.IdentityReadOnly, g.scene.getTransformMatrix(), cam.viewport.toGlobal(rw, rh));
			const x = v.x / rw * W, yy = v.y / rh * H;
			if (x > 0 && x < W && yy > 0 && yy < H) return { x, y: yy };
		} catch (e) { /* (sem câmera ainda) */ }
		return { x: W / 2, y: H / 2 };
	},

	// ------------------------------------------------------------------ loop
	update(g, dt) {
		this.game = g;
		if (this.drag) this._dragTick(g, dt);
		if (this.settling.length) this._settleTick(g, dt);
		if (this.trunks.size) this._trunkTick(g);
		this._t -= dt;
		if (this._t <= 0) { this._t = 0.5; if (this.bodies.size) this._findTick(g); if (this.kept.length) this._keptTick(g); }
		this._seeT -= dt;
		if (this._seeT <= 0) { this._seeT = 0.1; this._seeTick(g); }
	},
};
