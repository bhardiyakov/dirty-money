// ============================================================================
// NPC — pedestre controlado por NavMesh (Recast Crowd) + FSM.
// O crowd atualiza automaticamente o TransformNode do agente; aqui cuidamos
// do sprite, do giro em direção ao movimento, das transições de estado e da
// obediência aos semáforos de pedestre:
//
//   - Só anda onde há NavMesh: calçadas, áreas abertas e faixas de pedestres.
//   - Ao chegar na boca de uma faixa com o sinal NÃO aberto, PARA no meio-fio
//     (anima idle) e espera abrir. Passando o sinal, atravessa.
//   - Se o sinal fecha com ele já na faixa, ACELERA para terminar a travessia.
//   - Em pânico (FLEE) ignora sinais: foge por onde der.
// ============================================================================

class NPC {
	static WADE_DIVE_S = 0.75;          // wade_dive: 9 frames at 12 fps
	// ctx = { signals } (serviços compartilhados do mundo).
	constructor(scene, nav, startPos, id, sprites, ctx, role = null) {
		this.role = role;
		this.umbrella = false;      // guarda-chuva aberto (chuva)
		this._umb = null; this._umbS = 0;
		this.free = null;           // fora do crowd (deitado na areia ou nadando): movido à mão
		this.towel = null;
		this.freeAnim = null;
		this.jogDir = Math.random() < 0.5 ? 1 : -1;
		this.scene = scene;
		this.nav = nav;
		this.ctx = ctx;
		this.id = id;
		this.index = -1;
		this.threat = new BABYLON.Vector3();
		this.target = startPos.clone();
		this.meshes = [];          // sprites não entram no pipeline de sombras do Babylon.

		this.waiting = null;       // faixa onde espera o sinal abrir
		this.waitTime = 0;
		this.crossing = null;      // faixa que está atravessando
		this.fleeAge = 0;          // segundos desde o último susto

		this.maxHp = 30;
		this.hp = this.maxHp;
		this.alive = true;
		this.deadTimer = 0;

		// Transform que o crowd vai dirigir.
		this.transform = new BABYLON.TransformNode(`npc${id}`, scene);
		this.transform.position = startPos.clone();
		this._build(sprites);

		// Parâmetros do agente no crowd.
		this.params = {
			radius: Config.npc.radius,
			height: Config.npc.height,
			maxAcceleration: Config.npc.accel,
			maxSpeed: Config.npc.wanderSpeed,
			collisionQueryRange: 2,
			pathOptimizationRange: 3,
			separationWeight: 2,
		};
		this.index = nav.crowd.addAgent(startPos, this.params, this.transform);

		// FSM.
		this.fsm = new StateMachine(this);
		this.fsm.setState(this._roleState());
	}

	// Sprite 2D: corpo A (cabelo curto) ou B (cabelo longo) + uma das variantes de cor civis.
	_build(sprites) {
		const sheet = this.id % 2 === 0 ? sprites.sheets.civA : sprites.sheets.civB;
		const variant = 2 + (this.id * 7) % sprites.civilianVariants;
		this.actor = new SpriteActor(this.scene, sheet, variant, `npcSprite${this.id}`);
		this.aqua = this.actor.aqua = new AquaticLocomotionController();
		this.actor._npc = this;                                // (NpcGLB.ctxOf: o papel e o lugar de quem veste o modelo)
		this.actor.play('idle');
		this.heading = Math.random() * Math.PI * 2;
		this.actor.setHeading(this.heading);
	}

	// ----- Interface usada pelos estados da FSM -----
	setSpeed(speed) {
		this._baseSpeed = speed;
		speed *= this._slopeMul || 1;                                   // relevo: subindo, mais devagar (_slopeTick)
		if (speed <= Config.npc.wanderSpeed * 1.05) speed *= this._gaitMul || 1;      // (o jeito de andar: idoso e quem mexe no celular, mais devagar)
		if (Math.abs(this.params.maxSpeed - speed) < 0.01) return;
		this.params.maxSpeed = speed;
		if (this.index >= 0) this.nav.crowd.updateAgentParameters(this.index, this.params);
	}

	gotoTarget(dest) {
		this.target = dest.clone();
		if (this.index >= 0) this.nav.crowd.agentGoto(this.index, dest);
	}

	distanceToTarget() {
		const p = this.position;
		const dx = p.x - this.target.x;
		const dz = p.z - this.target.z;
		return Math.sqrt(dx * dx + dz * dz);
	}

	toWander() {
		this.fsm.setState(this._walkState());
	}
	// Walking with a purpose (src/population); the crowd of an event (party) keeps strolling around it.
	_walkState() { return this.party ? new WanderState(this) : new CommuteState(this); }

	// Estado "de vocação" (corredor, banhista, nadador) ou perambular. Depois de um susto ele volta a isso.
	_roleState() {
		if (this.role === 'jog') return new JogState(this);
		if (this.role === 'sun') return new SunState(this);
		if (this.role === 'swim') return new SwimState(this);
		return this._walkState();
	}
	afterPanic() { this.fsm.setState(this._roleState()); }

	// ------------------------------------------------- fora do crowd (deitado / nadando)
	enterFree() {
		if (this.index >= 0) { this.nav.crowd.removeAgent(this.index); this.index = -1; }
		this.free = {};
	}

	// Volta ao crowd no ponto andável mais próximo (e tira a toalha).
	leaveFree() {
		this._dropTowel();
		this.free = null; this._dive = null;
		this.freeAnim = null; this._freeV = 0; this._freeDepth = 0;
		this.aqua.reset();                                   // (saiu da água)
		this.actor.mesh.position.y = 0.5;
		if (this.index >= 0 || !this.alive || this.rag) return;
		const pos = this.nav.closestPoint(this.transform.position);
		this.transform.position.copyFrom(pos);
		this.params.maxSpeed = Config.npc.wanderSpeed;
		this.index = this.nav.crowd.addAgent(pos, this.params, this.transform);
		this.actor.play('idle', 'none', { restart: true });
	}

	// Morreu/foi arremessado deitado ou nadando: larga a atividade sem mexer no crowd (quem chamou cuida dele).
	_clearActivity() {
		this.umbrella = false;
		this._dropTowel();
		this.free = null; this.freeAnim = null; this._dive = null; this._plunge = 0;
		this.actor.mesh.position.y = 0.5;
	}

	// MERGULHO (banhista): afunda (dive_in), nada peito debaixo d'água por `sec` s (dive) e volta à tona (dive_out). endDive: sobe já.
	startDive(sec) {
		if (this._dive || !this.actor.sheet.getClip('dive', 'none')) return false;
		this._dive = { phase: 'in', t: 0.7, under: sec };
		return true;
	}
	endDive() { if (this._dive && this._dive.phase !== 'out') this._dive = { phase: this._dive.phase === 'in' ? 'in' : 'out', t: this._dive.phase === 'in' ? this._dive.t : 0.7, under: 0 }; }
	get diving() { return !!this._dive && this._dive.phase === 'under'; }

	static TOWEL = { w: 1.05, l: 2 };                                          // (m)
	// The towel under somebody sunbathing: cloth on the ground itself (the slope of the sand included), washed by many summers.
	makeTowel(x, z, heading) {
		const colors = ['#d9453a', '#2f8fd0', '#e8c22c', '#2fa36a', '#e86aa0', '#8e4fb8'];
		const sc = this.scene, c = colors[this.id % colors.length];
		const cache = sc._towelMats || (sc._towelMats = {});
		if (!cache[c]) { const m = new BABYLON.StandardMaterial('towel' + c, sc), k = SunFade.hex(c); m.diffuseColor = new BABYLON.Color3(k[0], k[1], k[2]); m.specularColor = BABYLON.Color3.Black(); cache[c] = m; }
		const mesh = BABYLON.MeshBuilder.CreateGround('towel', { width: NPC.TOWEL.w, height: NPC.TOWEL.l }, sc);
		const sx = Math.sin(heading), sz = Math.cos(heading), pitch = Math.atan(Relief.slope(x, z, sx, sz)), roll = Math.atan(Relief.slope(x, z, sz, -sx));
		mesh.material = cache[c];
		mesh.position.set(x, Relief.floor(x, z) + 0.02, z);
		mesh.rotation.set(-pitch, heading, roll);
		mesh.receiveShadows = true;
		mesh.isPickable = false;
		return mesh;
	}

	_dropTowel() { if (this.towel) { this.towel.dispose(); this.towel = null; } }

	distanceToTargetXZ(x, z) { return hypot(this.position.x - x, this.position.z - z); }

	// Anda em linha reta (sem NavMesh) rumo a (gx, gz) a `speed` u/s e escolhe o clipe pela profundidade:
	// com a água no peito, nada — NADO PEITO no ritmo normal, CRAWL com pressa (voltando, assustado); antes, vadeia (com a
	// água acima da metade do corpo, andando com os braços puxando a água). O estado é do AquaticLocomotionController: longe da câmera,
	// conta reduzida. Na água embala e vira devagar. Retorna a distância que falta.
	freeMove(gx, gz, dt, speed) {
		const p = this.position, dx = gx - p.x, dz = gz - p.z, d = hypot(dx, dz) || 1;
		const A = this.aqua, was = A.swimming, crawl = was && speed > Config.npc.swimSpeed * 1.25;
		A.update(dt, p.x, p.z, { speed: this._freeV || 0, heading: this.heading, diving: this.diving, crawl, far: !Zones.near(p.x, p.z, 6) });
		const deep = A.swimming, depth = A.contact.inWater ? Math.max(0.01, MapGeo.waterDepth(p.x, p.z)) : 0, wadeDeep = A.wading && A.ratio >= Config.water.submersion.deep;
		const g = depth > 0 || d <= 0.05 ? 0 : MapGeo.slopeAlong(p.x, p.z, dx / d, dz / d);          // relevo (em terra): mais devagar subindo
		const vt = deep ? speed * (crawl ? 1.35 : 1) : speed * 1.6 * A.speedMul * MapGeo.slopeSpeed(g);
		const v = this._freeVs = depth > 0 && this._freeVs != null ? this._freeVs + (vt - this._freeVs) * (1 - Math.exp(-2.5 * dt)) : vt;     // (na água: embala devagar)
		this.actor.setSlope(g);
		if (d > 0.05) {
			const x0 = p.x, z0 = p.z, vx = dx / d * v, vz = dz / d * v;
			p.x += vx * dt; p.z += vz * dt;
			this.heading = this._lerpAngle(this.heading, Math.atan2(dx, dz), 1 - Math.exp(-(deep ? 2.6 : 6) * dt));
			if (!deep && Falls.walker(this, x0, z0, p, vx, vz, dt) === Falls.FALL) { this.ragdoll(null, Falls.body(p.x, p.z, vx, vz), false); return d; }
		}
		this._freeV = d > 0.05 ? v : 0; this._freeDepth = depth;
		// vadeando/andando: ritmo pela velocidade (pés plantados — Config.anim), não fixo; nadando: braçada no ritmo da velocidade
		const has = (c) => this.actor.sheet.getClip && this.actor.sheet.getClip(c, 'none');
		this.freeAnim = deep ? (crawl || !has('swim_breast') ? { clip: 'swim', rate: Math.max(0.7, Math.min(1.4, v / 2.2)) } : { clip: 'swim_breast', rate: Math.max(0.6, Math.min(1.4, v / 1.4)) })
			: wadeDeep && has('wade') ? { clip: 'wade', rate: Math.max(0.5, v / (Config.anim.walk * 0.54)) }
			: { clip: 'walk', rate: Math.max(0.5, v / Config.anim.walk) };
		// a água passou do peito andando: mergulha no nado (wade_dive, uma vez, enquanto segue em frente)
		if (deep && this._wasDeep === false && has('wade_dive')) this._plunge = NPC.WADE_DIVE_S;
		this._wasDeep = deep;
		if (this._plunge > 0) { this._plunge -= dt; this.freeAnim = { clip: 'wade_dive', rate: 1 }; }
		if (!deep) this._dive = null;
		else if (this._dive) {                                                                 // mergulhando: afunda → debaixo d'água → sobe
			const D = this._dive;
			if ((D.t -= dt) <= 0) {
				if (D.phase === 'in') { D.phase = 'under'; D.t = D.under; }
				else if (D.phase === 'under') { D.phase = 'out'; D.t = 0.7; }
				else this._dive = null;
			}
			if (this._dive) this.freeAnim = { clip: D.phase === 'in' ? 'dive_in' : D.phase === 'out' ? 'dive_out' : 'dive', rate: 1 };
		}
		return d;
	}

	get fleeing() { return this.fsm.name === 'FLEE'; }

	// Assaltado: para, ergue as mãos e se ajoelha encarando `fromPos` até o Game soltar (endSurrender).
	surrender(fromPos) {
		if (this.rag || !this.alive) return;
		this.threat.set(fromPos.x, 0, fromPos.z);
		this.waiting = null; this.crossing = null;
		this.fsm.setState(new SurrenderState(this));
		this.actor.play('surrender', 'none', { restart: true });
	}

	get surrendered() { return this.fsm.name === 'SURRENDER'; }

	// Liberado do assalto: levanta e sai correndo de quem o assaltou.
	endSurrender(fromPos) {
		if (!this.surrendered) return;
		this.panic(fromPos, true);
	}

	// Pânico a partir de uma ameaça (posição do crime, do tiro, da viatura...). Esquece
	// qualquer espera de semáforo: quem está assustado não respeita sinal.
	// (Quem está rendido fica congelado de medo: só `force` — o fim do assalto — o tira dali.)
	panic(threatPos, force = false) {
		if (this.rag) return;                       // voando/caído: só entra em pânico quando levantar
		if (this._rage && this.fsm.current === this._rage) { this._rage.scare(threatPos, force); return; }      // (briga de trânsito, na pista: RoadRage)
		if (this.fsm.current && this.fsm.current.onPanic && this.fsm.current.onPanic(threatPos, force)) return;      // (o estado cuida do susto: Pelada)
		if ((this.fsm.name === 'SURRENDER' || this.fsm.name === 'MUG' || this.fsm.name === 'FIGHT') && !force) return;      // (o assaltante de rua e quem está brigando não se assustam)
		this.umbrella = false;                      // (larga o guarda-chuva)
		if (this.fsm.name === "SWIM" && this.fsm.current.inWater()) { this.fsm.current.scare(threatPos); return; }   // nadando: volta à areia primeiro
		this.threat.copyFrom(threatPos);
		this.waiting = null;
		this.crossing = null;
		this.fleeAge = 0;
		if (this.fsm.name !== 'FLEE') {
			this.fsm.setState(new FleeState(this));
			if (typeof AudioFX !== 'undefined' && AudioFX.scream) AudioFX.scream(this);          // (nem todo mundo grita: AudioFX.scream sorteia e espaça)
		} else {
			this.fsm.current.enter(); // já fugindo: re-mira e renova o timer.
		}
	}

	// SAI DA FRENTE (StreetReact): um pulo de lado de `dist` m na direção (dx, dz) em ~0,45 s — o carro do jogador vindo nele, a
	// buzina — e depois foge de `from` (xingando, às vezes). Não pula quem está caído, brigando, rendido, nadando ou fora da navegação.
	dodge(dx, dz, from, dist = 2.6, say = null) {
		if (this.rag || !this.alive || this.free || this.index < 0 || this._dodge) return false;
		const st = this.fsm.name;
		if (st === 'FIGHT' || st === 'SURRENDER' || st === 'MUG' || st === 'SWIM' || this._rage) return false;
		const l = Math.hypot(dx, dz) || 1;
		this._dodge = { dx: dx / l, dz: dz / l, left: dist, v: dist / 0.45, from: { x: from.x, z: from.z }, say };
		return true;
	}
	_dodgeTick(dt) {
		const D = this._dodge, p = this.transform.position, step = Math.min(D.left, D.v * dt);
		const to = this._dTo || (this._dTo = new BABYLON.Vector3());
		to.set(p.x + D.dx * step, 0, p.z + D.dz * step);
		D.left -= step;
		const q = MapGeo.hasLineOfSight(p.x, p.z, to.x, to.z) ? this.nav.closestPoint(to) : null;
		if (q && hypot(q.x - to.x, q.z - to.z) < 0.6) this.nav.crowd.agentTeleport(this.index, q); else D.left = 0;      // (parede, sem chão: para ali)
		this.heading = this.transform.rotation.y = Math.atan2(D.dx, D.dz);
		if (!D.clip) { D.clip = true; if (!this.actor.play('leap', 'none', { restart: true })) this.actor.play('scared'); }      // (o pulo de lado; sem ele, a corrida assustada)
		this.actor.setPosition(p.x, p.z); this.actor.setHeading(this.heading);
		this.actor.update(dt, 1.5);
		if (D.left <= 1e-3) {
			this._dodge = null;
			this.panic(new BABYLON.Vector3(D.from.x, 0, D.from.z), true);
			if (D.say && typeof Bubbles !== 'undefined') Bubbles.say(this, D.say, { tone: 'angry', ms: 2200 });
		}
	}

	// Levou um golpe: cambaleia e, em seguida, foge do agressor (ou revida — ver HurtState e Temper). Brigando, só cambaleia e continua.
	hurt(fromPos) {
		if (this.rag) return;
		this.threat.set(fromPos.x, 0, fromPos.z);
		if (this.fsm.current && this.fsm.current.onHurt) { this.fsm.current.onHurt(fromPos); return; }
		this.waiting = null;
		this.crossing = null;
		this.fsm.setState(new HurtState(this));
	}

	// Dano de bala/golpe/atropelamento. source: 'player' | 'police' | 'npc'. Zerou a vida: morre.
	// impact: { dx, dz, power } (atropelamento) — com força suficiente o pedestre é ARREMESSADO (ragdoll).
	// kind: o golpe (Melee: punch, kick, stab, swing…) ou 'gun' — decide se ele revida e com quê (Temper, HurtState).
	takeDamage(amount, from, source, impact, kind = null) {
		if (!this.alive) { if (this.downed) this.hitDown(amount, from, source, kind, impact); return; }      // (caído e vivo: mais tiros/chutes acabam de matar)
		if (kind === 'gun' && typeof Posture !== 'undefined') this._postHit = Posture.hit(this, 'gun');      // (bala também gasta o equilíbrio)
		if (kind === 'gun' && typeof Injury !== 'undefined') Injury.gunHit(this);      // (muitos tiros em seguida: morre na hora)
		this.hp -= amount;
		this._hitBy = source;                                   // (quem bateu e com quê: quem revida, revida o jogador — ver HurtState)
		this._hitKind = kind;
		if (this.hp <= 0) this.die(from, source, impact, kind);
		else if (impact && impact.power >= Config.ragdoll.minPower) this.ragdoll(from, impact, false);
		else if (kind === 'gun' && this._shotReact(from)) { /* (caiu da perna ou cambaleou correndo) */ }
		else this.hurt(from);
	}

	// A velocidade com que ele anda/corre agora (m/s, no plano) — do crowd; fora dele (npc.free), zero.
	_runVel() {
		if (this.rag || this.index < 0 || !this.nav || !this.nav.crowd) return null;
		const v = this.nav.crowd.getAgentVelocity(this.index);
		return v ? { x: v.x, z: v.z, s: Math.hypot(v.x, v.z) } : null;
	}

	// TIRO (não letal) com o ponto atingido (Combat: this._shot):
	//   • NA PERNA (abaixo de ~0,8 m): a perna falha e ele CAI — com o corpo físico (Ragdoll 'trip': correndo, o embalo leva o corpo para
	//     a frente por cima da perna presa; parado, ela é varrida e ele desaba), fica um instante no chão, levanta e sai correndo;
	//   • CORRENDO (acima de Config.art.flinch.stagger.minRun m/s), em outro lugar: CAMBALEIA (Flinch.stagger) e segue correndo, sem
	//     parar (fugindo, renova a fuga para longe do tiro).
	// false = a reação de sempre (hurt).
	_shotReact(from) {
		const sh = this._shot;
		if (!sh || this.rag || !this.alive || this._rage || this.fsm.name === 'SWIM' || this.free) return false;
		const v = this._runVel(), S = Config.art.flinch && Config.art.flinch.stagger, running = !!(v && S && v.s >= (S.minRun || 3.2));
		if ((sh.region ? sh.region === 'leg' : sh.y < 0.8) && Config.npc.legShotFall !== false) {
			const l = Math.hypot(sh.dx, sh.dz) || 1, px = sh.dx / l, pz = sh.dz / l;
			const rx = Math.cos(this.heading || 0), rz = -Math.sin(this.heading || 0), side = (sh.ox * rx + sh.oz * rz) >= 0 ? 'R' : 'L';
			if (from) this.threat.set(from.x, 0, from.z);
			this.ragdoll(from, { dx: px, dz: pz, power: sh.imp ? Impact.dv(hypot(sh.imp.J.x, sh.imp.J.z)) : 0, kind: 'trip', side, imp: sh.imp, run: v && v.s > 0.5 ? { x: v.x, z: v.z } : null }, false);
			return true;
		}
		if (!running || typeof Flinch === 'undefined') return false;
		if (!Flinch.stagger(this, { dx: sh.dx, dz: sh.dz, power: sh.power, ox: sh.ox, oz: sh.oz })) return false;
		if (this.fsm.name === 'FIGHT' && this.fsm.current.onHurt) return false;          // (brigando: o estado decide)
		if (from) { this.threat.set(from.x, 0, from.z); this.panic(this.threat.clone(), true); }      // (Vector3: o {x, z} da bala não tem y)
		return true;
	}

	// Arremessado (ragdoll): sai do crowd, voa/rola/desliza; ao levantar volta ao NavMesh e foge; se morreu,
	// fica no chão com o sprite de morto (e só então solta o dinheiro / conta como crime).
	ragdoll(from, impact, lethal) {
		this._dodge = null;
		if (this.rag) return;
		this._downed();
		this._clearActivity();
		this.waiting = null; this.crossing = null;
		if (this.index >= 0) { this.nav.crowd.removeAgent(this.index); this.index = -1; }
		if (from) this.threat.set(from.x, 0, from.z);
		this.fsm.setState({ name: lethal ? 'DEAD' : 'RAG', update() {} });
		// (pancada feia sem zerar a vida — atropelamento leve —: sorteia agora se apaga/agoniza; o Ragdoll então não levanta — _ragEnd)
		this._knock = !lethal && !this._rage && impact.kind !== 'trip' && typeof Injury !== 'undefined' ? Injury.knock(impact) : null;
		this.rag = new Ragdoll(
			{ actor: this.actor, pos: this.transform.position, onEnd: (dead) => this._ragEnd(dead), onFall: (B) => Falls.onNpc(this, B, impact) },
			Object.assign({}, impact, { lethal, stay: !!this._knock, onLand: () => AudioFX.thud(this.position.x, this.position.z), onWall: (sp) => this._wallSplat(sp, impact) }));
		this.heading = this.rag.heading;
	}

	// Caiu (arremessado ou morto) no meio de uma briga: os parceiros dele reavaliam a moral (FightState.allyDown).
	_downed() {
		const S = this.fsm && this.fsm.current;
		if (S && S.name === 'FIGHT' && typeof FightState !== 'undefined') FightState.allyDown(this, S.foe);
	}

	// PRENSADO contra uma parede ou um carro (Ragdoll._move, Config.posture): dano extra pela velocidade, o estalo (som,
	// tremor) e — se a vida acabar — termina caído morto (o crime é de quem arremessou).
	_wallSplat(sp, impact) {
		const S = Config.posture, g = this.ctx.game, p = this.position, dmg = S.splatDmg + S.splatK * (sp - S.splat);
		this.hp -= dmg;
		if (this.hp <= 0 && this.rag) { this.rag.lethal = true; this.alive = false; this._killSource = (impact && impact.by) || this._hitBy || 'player'; }
		AudioFX.thud(p.x, p.z);
		if (g && g.camera && g.player && hypot(g.player.position.x - p.x, g.player.position.z - p.z) < 20) {
			g.camera.shake(0.45, impact ? impact.dx : 0, impact ? impact.dz : 0);
			if (typeof g.slowMo === 'function' && (impact && impact.by) === 'player') g.slowMo(0.08, 0.1);
		}
		if (typeof Bubbles !== 'undefined') Bubbles.say(this, ['Ai!', 'Ugh!', 'Aaah!'][Math.floor(Math.random() * 3)], { ms: 1100, key: 'post' });
		if (typeof Blood !== 'undefined') Blood.beat(this, dmg);
	}

	_ragEnd(dead) {
		this.heading = this.rag.heading;
		this._lieProne = !!this.rag.prone;                      // (caiu de bruços: deita/levanta de bruços)
		this.rag = null;
		if (dead) {
			this.deadTimer = 28;
			this._knock = null;
			const down = this._downPending;
			this._downPending = false;
			// (sobreviveu à queda — apagado ou agonizando —: deitado como caiu, sem o 'dead' com a poça; morto: a pose final do 'dead')
			if (down) { this.actor.play(this._lieProne ? 'lie_f' : 'lie', 'none', { restart: true }) || this.actor.play('dead', 'none', { restart: true }); this.actor.setPhase(1); }
			else { this.actor.play('dead', 'none', { restart: true }); this.actor.setPhase(1); }          // (já deitado: só a pose final; a poça vem do play)
			this.actor.setHeading(this.heading);
			if (down) { this._knockOut(this._killSource, down); return; }
			if (this.ctx.events) this.ctx.events.onKill(this, this._killSource, 'npc');
			return;
		}
		// Não zerou a vida, mas a pancada foi feia (atropelamento leve, batida moderada — Injury.knock): ainda pode apagar ou ficar no chão
		// agonizando, em vez de levantar.
		const kn = this._knock;
		this._knock = null;
		if (kn && !this._rage) {
			this._downed();
			this.alive = false;
			this._clearActivity();
			this.actor.play(this._lieProne ? 'lie_f' : 'lie', 'none', { restart: true }); this.actor.setPhase(1);
			this.actor.setHeading(this.heading);
			this._knockOut(this._hitBy || 'env', kn);
			return;
		}
		this._ifr = Config.posture.iframes;                              // (levantou: um instante sem levar golpe — nada de apanhar no chão sem fim)
		if (this._rage && this._rage.getUp()) return;                  // briga de trânsito: levanta ali mesmo, na pista (RoadRage)
		// Levantou: volta ao NavMesh onde caiu e sai correndo; longe dele — no pé do penhasco, na água —, volta andando ou nadando até ele.
		const pos = this.nav.closestPoint(this.transform.position);
		if (Falls.astray(this.transform.position, pos)) { this.fsm.setState(new WayBackState(this)); return; }
		this.transform.position.copyFrom(pos);
		this.params.maxSpeed = Config.npc.fleeSpeed;
		this.index = this.nav.crowd.addAgent(pos, this.params, this.transform);
		this.actor.play('idle', 'none', { restart: true });
		this.panic(this.threat);
	}

	// Cai no chão (sprite 'dead' com poça de sangue); o agente sai do crowd para ninguém tropeçar no corpo.
	// Com `impact`, antes disso ele é arremessado (o evento de morte só dispara ao pousar).
	// kind: o golpe (Melee: stab, punch…) ou 'gun' — decide se ele MORRE ou só cai DESACORDADO, sangrando (_survives).
	die(from, source, impact, kind = null) {
		this._downed();
		this.alive = false;
		this._rage = null;                                      // (morreu na briga de trânsito: o corpo não é mais dela — RoadRage)
		this._clearActivity();
		this.waiting = null; this.crossing = null;
		const down = this._survives(kind, impact);           // false (morre na hora) | 'ko' (apaga) | 'agony' (agonizando) — Injury
		// DESABA com o corpo físico (sem arremesso: tiro, facada, fogo, a borda da explosão) quando cabe — Impact.collapse
		if (!(impact && impact.power >= Config.ragdoll.minPower) && typeof PhysRagdoll !== 'undefined' && PhysRagdoll.can(this.actor, this.position))
			impact = Impact.collapse(this, from, impact, this._runVel());
		if (impact && (impact.power >= Config.ragdoll.minPower || impact.kind === 'collapse')) {
			this._killSource = source;
			this._downPending = down;                           // (arremessado: decide ao pousar — _ragEnd)
			this.ragdoll(from, impact, true);
			return;
		}
		if (this.index >= 0) { this.nav.crowd.removeAgent(this.index); this.index = -1; }
		this.fsm.setState({ name: 'DEAD', update() {} });
		this.deadTimer = 28;
		this._lieProne = false;
		this.actor.play('dead');
		this.heading = (from ? Math.atan2(this.position.x - from.x, this.position.z - from.z) : this.heading) + (Math.random() - 0.5) * 0.8;
		this.actor.setHeading(this.heading);
		if (down) { this._knockOut(source, down); return; }
		if (this.ctx.events) this.ctx.events.onKill(this, source, 'npc');
	}

	// ----- CAÍDO E VIVO (Config.injury, combat/Injury.js, world/Rescue.js): APAGADO ('ko': desmaiou, sem sangrar, acorda sozinho) ou
	// AGONIZANDO ('agony': se contorcendo, sangrando — sem socorro, morre). Os dois continuam alvo: tiro e chute acabam de matar (hitDown).
	// Zerou a vida: morre na hora, apaga ou fica agonizando? Pela CAUSA (Injury.outcome: tiro na cabeça/muitos tiros/atropelamento forte
	// matam; soco e paulada apagam; tiro nos membros e facada deixam agonizando). false = morre.
	_survives(kind, impact) {
		if (this.mugger) return false;
		const o = typeof Injury !== 'undefined' ? Injury.outcome(this, kind, impact) : 'dead';
		return o === 'dead' ? false : o;
	}
	// Caiu e não morreu. mode 'agony': no chão SANGRANDO, se contorcendo e gemendo; sem socorro (a ambulância — Rescue) a vida se esvai e
	// ele morre. mode 'ko': apagado, imóvel, sem sangue — acorda sozinho (Config.injury.ko s), levanta e foge.
	_knockOut(source, mode = 'agony') {
		const I = Config.injury, ko = mode === 'ko', [a, b] = ko ? I.ko || [18, 40] : I.bleedOut;
		this.fsm.setState({ name: 'DOWN', update() {} });
		this.deadTimer = 0;
		this.hp = I.agonyHp || 12;                               // (no chão ainda leva tiro e chute: pouca vida)
		this.downed = { mode: ko ? 'ko' : 'agony', t: a + Math.random() * (b - a), source, called: null, stable: false, poolT: ko ? Infinity : 6, groanT: ko ? Infinity : 1.5 + Math.random() * 3 };
		this.downed.total = this.downed.t;
		this.actor._writhe = ko || !(I.writhe > 0) ? null : { t0: typeof Flinch !== 'undefined' ? Flinch.now() : 0, seed: Math.random() * 6.28, k: I.writhe, kick: 0 };
		if (!ko && typeof Rescue !== 'undefined') Rescue.add(this);
		if (this.ctx.events && this.ctx.events.onDown) this.ctx.events.onDown(this, source, this.downed.mode);
	}
	// Um quadro de quem está no chão: o sangue escorrendo e o tempo que resta (agonizando; o socorrista estancou: quase para) ou o tempo
	// até acordar (apagado).
	_downTick(dt) {
		const D = this.downed;
		if (D.rise) {                                                   // (acordou: levantando)
			this.actor.setPosition(this.transform.position.x, this.transform.position.z);
			this.actor.update(dt);
			if (this.actor.done || (D.rise -= dt) <= 0) this._wakeUp();
			return;
		}
		D.t -= dt * (D.stable ? Config.injury.stableMul : 1);
		this.actor.setPosition(this.transform.position.x, this.transform.position.z);
		this.actor.update(dt);
		if (D.mode === 'ko') {
			if (D.t <= 0 && !this._carried && !this._inTrunk && !this.actor._ragInst) {      // (nas mãos, no porta-malas, assentando: espera)
				if (this._inBin && typeof Stealth !== 'undefined') Stealth.wakeInBin(this);      // (acordou na lixeira: sai)
				D.rise = 3;                                             // (no máximo: sem o clipe, acorda mesmo assim)
				this.actor._writhe = null;
				if (!(this._lieProne && this.actor.play('getup_f', 'none', { restart: true }))) this.actor.play('getup', 'none', { restart: true });
			}
			return;
		}
		const W = this.actor._writhe;
		if (W) W.k = (Config.injury.writhe || 1) * (D.stable ? 0.35 : 0.35 + 0.65 * Math.min(1, D.t / Math.max(1, D.total * 0.5)));      // (morrendo: cada vez mais fraco)
		if ((D.poolT -= dt) <= 0 && !this._carried && !this._inBin && !this._inTrunk && !this.actor._ragInst) { D.poolT = 14; if (typeof Blood !== 'undefined' && Blood.mesh) Blood._pool(this.actor); }      // (a poça se renova enquanto sangra)
		if ((D.groanT -= dt) <= 0) {
			D.groanT = 6 + Math.random() * 8;
			if (typeof Bubbles !== 'undefined' && D.t > 8) Bubbles.say(this, D.stable ? 'ufa…' : ['tô sangrando…', 'socorro…', 'ai…', 'alguém me ajuda…', 'aaai… minha perna…'][Math.floor(Math.random() * 5)], { ms: 1600, key: 'down' + this.id });
		}
		if (D.t <= 0) this._bleedOut();
	}
	// Apagado que acordou: volta ao NavMesh onde caiu, assustado, e foge (de quem bateu, se foi o jogador).
	_wakeUp() {
		const D = this.downed, g = this.ctx.game;
		this.downed = null;
		this.actor._writhe = null;
		this.alive = true;
		this.hp = Math.max(1, Math.round(this.maxHp * (Config.injury.koHp || 0.35)));
		this._gunHits = null;
		this._ifr = Config.posture.iframes;
		const pos = this.nav.closestPoint(this.transform.position);
		this.transform.position.copyFrom(pos);
		this.params.maxSpeed = Config.npc.fleeSpeed;
		this.index = this.nav.crowd.addAgent(pos, this.params, this.transform);
		this.actor.play('idle', 'none', { restart: true });
		const p = D && D.source === 'player' && g && g.player ? g.player.position : this.threat;
		this.threat.set(p.x, 0, p.z);
		this.panic(this.threat.clone(), true);
		if (typeof Bubbles !== 'undefined') Bubbles.say(this, ['Ai… minha cabeça…', 'O que aconteceu?!', 'Socorro! Polícia!'][Math.floor(Math.random() * 3)], { ms: 2000, key: 'down' + this.id });
		if (this.ctx.events && this.ctx.events.onWake) this.ctx.events.onWake(this);
	}
	// Caído e vivo levou TIRO ou CHUTE: dano (com pouca vida, acaba logo), o corpo pula — com a física, de onde está (Ragdoll 'jolt':
	// o pedaço atingido empurrado, o resto mole, e assenta de novo) — e, zerada a vida (ou na cabeça), morre ali: o crime é de quem acabou.
	hitDown(amount, from, source, kind, impact) {
		const D = this.downed;
		if (!D || D.rise) return;
		if (kind === 'gun' && typeof Injury !== 'undefined') Injury.gunHit(this);
		this.hp -= amount;
		const sh = this._shot, imp = (sh && sh.imp) || this._blow || null;
		const dying = this.hp <= 0 || !!(sh && sh.head);
		let dx = impact && impact.dx, dz = impact && impact.dz;
		if (!(dx || dz) && sh) { dx = sh.dx; dz = sh.dz; }
		if (!(dx || dz) && from) { dx = this.position.x - from.x; dz = this.position.z - from.z; }
		const l = Math.hypot(dx || 0, dz || 0) || 1;
		dx = (dx || 0) / l; dz = (dz || 0) / l;
		this.downHits = (this.downHits || 0) + 1;
		if (dying) this._downKill = source || 'player';
		const W = this.actor._writhe;
		if (W) W.kick = 1;                                       // (o espasmo de quem levou: mesmo sem o corpo físico)
		if (!this.rag && !this.actor._ragInst && typeof PhysRagdoll !== 'undefined' && PhysRagdoll.can(this.actor, this.position)) {      // (segurado/assentando — Stealth —: o corpo já é físico)
			this.rag = new Ragdoll(
				{ actor: this.actor, pos: this.transform.position, onEnd: () => this._joltEnd() },
				{ dx, dz, power: imp ? Impact.dv(hypot(imp.J.x, imp.J.y, imp.J.z)) : 0, imp, burst: impact && impact.burst, kind: 'jolt', prone: this._lieProne });
			this.jolts = (this.jolts || 0) + 1;
		} else if (imp && this.actor._ragInst) this.actor._ragInst.impulse(imp.J, imp.at);
		if (typeof Bubbles !== 'undefined' && !dying && D.mode === 'agony') Bubbles.say(this, ['AAAH!', 'Para! Para!', 'Não!'][Math.floor(Math.random() * 3)], { ms: 1100, key: 'down' + this.id });
		if (dying && !this.rag) this._finishDown();
	}
	// O corpo assentou de novo depois do tranco: a pose nova fica; se a vida acabou, morre ali.
	_joltEnd() {
		this.heading = this.rag.heading;
		this._lieProne = !!this.rag.prone;
		this.rag = null;
		if (!this.actor.play(this._lieProne ? 'lie_f' : 'lie', 'none')) this.actor.play('dead', 'none');
		if (this._downKill) this._finishDown();
	}
	// Acabou de matar quem estava no chão.
	_finishDown() {
		const src = this._downKill || (this.downed && this.downed.source) || 'env';
		this._downKill = null;
		this.downed = null;
		this.actor._writhe = null;
		this._gunHits = null;
		if (typeof Rescue !== 'undefined') Rescue.remove(this);
		this.fsm.setState({ name: 'DEAD', update() {} });
		this.deadTimer = 28;
		this.actor.play('dead', 'none', { restart: true }); this.actor.setPhase(1);
		this.finished = (this.finished || 0) + 1;
		if (this.ctx.events) this.ctx.events.onKill(this, src, 'npc', { finished: true });
	}
	// Ninguém socorreu a tempo: morreu ali.
	_bleedOut() {
		const src = this.downed ? this.downed.source : 'env';
		this.downed = null;
		this.actor._writhe = null;
		if (typeof Rescue !== 'undefined') Rescue.remove(this);
		this.fsm.setState({ name: 'DEAD', update() {} });
		this.deadTimer = 28;
		if (this.ctx.events) this.ctx.events.onKill(this, src, 'npc', { bled: true });
	}
	// Socorrido: os socorristas o levam na ambulância (some daqui e volta à cidade como outra pessoa, depois).
	rescued() {
		if (!this.downed) return;
		this.downed = null;
		this.actor._writhe = null;
		if (typeof Rescue !== 'undefined') Rescue.remove(this);
		this.actor.setVisible(true);                            // (estava na maca)
		this.respawn();
	}

	// Volta à vida como "outro" pedestre: quem é do pool volta para ele (NPCManager.park); os outros, em outro lugar, longe do jogador.
	respawn() {
		this._dodge = null;
		if (this.ko || this._inTrunk || this._inBin || this.persist || Stealth.bodies.has(this)) { this.ko = null; Stealth.forget(this); }      // (voltou como outra pessoa: sai do porta-malas, do ombro)
		this.mugger = false;                                    // (era o assaltante de um StreetCrime)
		if (this.downed) { this.downed = null; if (typeof Rescue !== 'undefined') Rescue.remove(this); }
		this.actor._writhe = null; this._gunHits = null; this._knock = null; this._downKill = null;
		this.restoreLook();
		if (this.pool) { this.alive = true; this.pool.park(this); return; }
		let pos = null;
		for (let i = 0; i < 12; i++) {
			const p = this.nav.randomWalkable();
			if (!this.ctx.playerPos || hypot(p.x - this.ctx.playerPos().x, p.z - this.ctx.playerPos().z) > 45) { pos = p; break; }
		}
		if (!pos) pos = this.nav.randomWalkable();
		this.transform.position.copyFrom(pos);
		this.params.maxSpeed = Config.npc.wanderSpeed;
		this.index = this.nav.crowd.addAgent(pos, this.params, this.transform);
		this.hp = this.maxHp;
		this.alive = true;
		this.pickpocketed = false;
		this.target = pos.clone();
		this.actor.play('idle', 'none', { restart: true });
		this.fsm.setState(this._roleState());
	}

	// Estilo de roupa (grupo de variantes da paleta: casual, biz, poor, beach, sport, tourist).
	setStyle(group) {
		const G = CharacterRig.VARIANT_GROUPS[group] || CharacterRig.VARIANT_GROUPS.casual;
		this.actor.setVariant(G[0] + Math.floor(Math.random() * (G[1] - G[0] + 1)));
	}

	// The body of an archetype (population/Archetypes.js): NpcArt type, colour variant and height (Char3D reads actor.bodyScale).
	wearBody(type, variant, scale) {
		this._look0 = null;
		this.actor.clearWounds();
		this.actor.useSheet(NpcArt.sheet(type)); this.actor.npcRow = NpcArt.row(type, variant);
		this.actor.npcType = type; this.actor._glbOut = null;
		this.actor.bodyScale = scale;
		this.actor.play('idle', 'none', { restart: true });
	}

	// Veste outro desenho por um tempo (o piloto que caiu da moto numa briga de trânsito: o mesmo tipo e cores dele). O de antes volta
	// quando ele volta ao pool (relocate / respawn).
	wearLook(sheet, row) {
		if (!this._look0) this._look0 = { sheet: this.actor.sheet, row: this.actor.npcRow };
		this.actor.useSheet(sheet); this.actor.npcRow = row;
	}
	restoreLook() {
		this._rage = null;
		if (!this._look0) return;
		this.actor.useSheet(this._look0.sheet); this.actor.npcRow = this._look0.row;
		this._look0 = null;
	}

	// Fora do crowd (briga de trânsito, na pista): anda em linha reta até (x, z) a `speed` m/s, sem atravessar prédio, virando para lá.
	// Devolve a distância que faltava.
	walkFree(x, z, speed, dt) {
		const p = this.transform.position, dx = x - p.x, dz = z - p.z, d = hypot(dx, dz);
		if (d < 0.05 || speed <= 0) { this._freeV = 0; return d; }
		const k = Math.min(d, speed * dt), x0 = p.x, z0 = p.z, vx = dx / d * speed, vz = dz / d * speed;
		p.x += dx / d * k; p.z += dz / d * k;
		MapGeo.resolveCircle(p, Config.npc.radius);
		if (Falls.walker(this, x0, z0, p, vx, vz, dt) === Falls.FALL) { this.ragdoll(null, Falls.body(p.x, p.z, vx, vz), false); return d; }
		this.heading = this._lerpAngle(this.heading, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt));
		this._freeV = speed;
		return d;
	}

	// Reaparece em `pos` (perto do jogador, fora da tela) com a vocação `role`: o pedestre "novo" que o mundo grande precisa.
	relocate(pos, role, style = null) {
		this._dodge = null;
		if (this.rag || !this.alive) return false;
		this.restoreLook();
		this.fsm.setState(new IdleState(this));               // sai do estado atual direito (solta a toalha/vaga, volta ao crowd)
		this._clearActivity();
		this.waiting = null; this.crossing = null; this.fleeAge = 99;
		this.transform.position.set(pos.x, 0, pos.z);
		this.params.maxSpeed = Config.npc.wanderSpeed;
		if (this.index < 0) this.index = this.nav.crowd.addAgent(pos, this.params, this.transform);
		else { this.nav.crowd.agentTeleport(this.index, pos); this.nav.crowd.updateAgentParameters(this.index, this.params); }
		this.role = role;
		this.flanelinha = null; this.actor._flanelinha = false;
		this.actor._glbOut = null;                             // (outra pessoa: o traje do modelo GLB é sorteado de novo — NpcGLB.dressFor)
		if (style) this.setStyle(style);
		this.target = pos.clone();
		this.actor.mesh.position.y = 0.5;
		this.actor._born = performance.now();                  // (entra esmaecendo — Char3D.alphaOf: nunca surge inteiro de uma vez)
		this.actor.play('idle', 'none', { restart: true });
		this.fsm.setState(this._roleState());
		return true;
	}

	// ------------------------------------------------------------- semáforos e calçada
	// O ponto (x, z) é lugar de PEDESTRE? Fora do asfalto (rua, avenida, estrada, a rua do morro) e fora da faixa — destino, lugar de
	// aparecer e de ficar parado nunca são na pista (atravessar, só pela faixa, com o sinal: signalGate).
	static offRoad(x, z) {
		if (typeof RoadPlan !== 'undefined' && RoadPlan.onAsphalt && RoadPlan.onAsphalt(x, z, 1.2)) return false;      // (folga: quem chega perto do destino não para na pista)
		if (typeof CityGrid !== 'undefined' && CityGrid.inCrosswalk && CityGrid.inCrosswalk(x, z, 1.0)) return false;
		if (typeof Favelas !== 'undefined' && Favelas.onRoad && Favelas.onRoad(x, z)) return false;
		return true;
	}
	// Respeitar o sinal em qualquer estado que anda (perambular, correr na orla, ir ao ponto, ao banco): esperando a faixa abrir ou
	// parado na boca dela → true (o estado não anda neste quadro). speed = a velocidade de quando a faixa abrir.
	trafficWait(dt, speed = Config.npc.wanderSpeed) {
		if (this.waiting) {
			this.waitTime += dt;
			if (this.ctx.signals.ped(this.waiting).state === 'walk' || this.waitTime > 25) { this.release(); this.setSpeed(speed); }
			return true;
		}
		return this.signalGate();
	}
	// Chamado todo frame no estado WANDER. Retorna true se está retido esperando o sinal.
	signalGate() {
		const p = this.position, near = CityGrid.crosswalksNear(p.x, p.z);
		if (!near.length) {
			if (this.crossing) { this.crossing = null; this.setSpeed(Config.npc.wanderSpeed); }
			return false;
		}
		const signals = this.ctx.signals;
		const v = this.nav.crowd.getAgentVelocity(this.index);
		const sp = v ? hypot(v.x, v.z) : 0;

		// Já atravessando: com o sinal fechando, corre para terminar; ao sair da faixa, volta ao normal.
		if (this.crossing) {
			const cw = this.crossing;
			if (NPC.inside(cw, p, 0.9)) {
				this.setSpeed(signals.ped(cw).state === 'walk' ? Config.npc.wanderSpeed : Config.npc.hurrySpeed);
				return false;
			}
			this.crossing = null;
			this.setSpeed(Config.npc.wanderSpeed);
		}

		for (const cw of near) {
			if (NPC.inside(cw, p, 0)) { this.crossing = cw; return false; }     // já está na faixa
			if (!NPC.entering(cw, p, v, sp)) continue;
			if (signals.ped(cw).state === 'walk') { this.crossing = cw; return false; }
			this._hold(cw);
			return true;
		}
		return false;
	}

	_hold(cw) {
		this.waiting = cw;
		this.waitTime = 0;
		this.setSpeed(0);
	}

	release() {
		this.crossing = this.waiting;
		this.waiting = null;
		this.setSpeed(Config.npc.wanderSpeed);
		this.nav.crowd.agentGoto(this.index, this.target);   // retoma o destino
	}

	// (x, z) dentro da faixa `cw`, com folga `m` em todos os lados.
	static inside(cw, p, m) {
		return CityGrid.inCw(cw, p.x, p.z, m);
	}

	// Está na "boca" da faixa (a ~1,8u da ponta) e indo PARA dentro dela? (quem só passa
	// pela calçada ao lado, em direção paralela à rua, não conta.)
	static entering(cw, p, v, sp) {
		if (sp < 0.5) return false;
		let along, lat, aMin, aMax, lMin, lMax, vA;
		if (cw.axis === 'o') {                                                    // faixa girada (perna diagonal): no referencial dela
			const rx = p.x - cw.cx, rz = p.z - cw.cz;
			along = rx * cw.ux + rz * cw.uz; lat = rx * cw.dx + rz * cw.dz; aMin = -cw.hl; aMax = cw.hl; lMin = -cw.hd; lMax = cw.hd; vA = v.x * cw.ux + v.z * cw.uz;
		} else {
			const ax = cw.axis === 'x';
			along = ax ? p.x : p.z; lat = ax ? p.z : p.x;
			aMin = ax ? cw.x0 : cw.z0; aMax = ax ? cw.x1 : cw.z1;
			lMin = ax ? cw.z0 : cw.x0; lMax = ax ? cw.z1 : cw.x1;
			vA = ax ? v.x : v.z;
		}
		if (lat < lMin - 0.9 || lat > lMax + 0.9) return false;
		if (along > aMin - 1.8 && along < aMin + 0.6 && vA > 0.35 * sp) return true;
		if (along < aMax + 1.8 && along > aMax - 0.6 && vA < -0.35 * sp) return true;
		return false;
	}

	// ------------------------------------------------------------ umbrella
	// GUARDA-CHUVA 3D (era um desenho assado num ângulo só, em pé ao lado do pedestre): a copa de 8 gomos em duas cores, as varetas
	// marcadas, a ponteira, o cabo e a alça em J — uma malha por cor (8) e uma INSTÂNCIA por pedestre, aberta acima da cabeça (o
	// personagem 2,5D mede ~2,3 m na tela), inclinada para a frente quando ele anda. Abre e fecha em ~0,35 s (a copa encolhe).
	// NA MÃO: com o boneco 3D à mostra, o CABO fica no punho da mão direita (o osso da pose deste quadro — Char3DActor.bonePt) e o
	// pedestre anda/espera com os clipes walk_umb / idle_umb (o braço erguido empunhando). Copa de 1,9 m de diâmetro (cobre os ombros).
	// grip: a altura do meio do cabo abaixo do centro da copa (o ponto que vai no punho).
	static get UMB() { return { colors: 8, y: 2.55, grip: -0.74 }; }
	static umbrellaSource(scene, i) {
		const cache = scene._umbSrc || (scene._umbSrc = []), c = i % NPC.UMB.colors;
		if (cache[c]) return cache[c];
		const C = [[0.08, 0.08, 0.1], [0.75, 0.1, 0.12], [0.1, 0.3, 0.7], [0.95, 0.75, 0.12], [0.12, 0.5, 0.25], [0.55, 0.15, 0.55], [0.92, 0.92, 0.9], [0.95, 0.4, 0.55]][c];
		const C2 = c === 0 ? [0.2, 0.2, 0.22] : c === 6 ? [0.2, 0.35, 0.75] : C.map((v) => Math.min(1, v * 0.62 + 0.38));
		const p = [], n = [], col = [], idx = [], push = (x, y, z, nx, ny, nz, cc) => { p.push(x, y, z); const l = Math.hypot(nx, ny, nz) || 1; n.push(nx / l, ny / l, nz / l); col.push(cc[0], cc[1], cc[2], 1); return p.length / 3 - 1; };
		const R = 0.95, H = 0.38, N = 8;
		for (let k = 0; k < N; k++) {                                       // gomos: do topo à borda, a borda entre as varetas cedendo
			const a0 = k / N * Math.PI * 2, a1 = (k + 1) / N * Math.PI * 2, am = (a0 + a1) / 2, cc = k % 2 ? C : C2;
			const t = [0, H, 0], e0 = [Math.cos(a0) * R, -0.02, Math.sin(a0) * R], e1 = [Math.cos(a1) * R, -0.02, Math.sin(a1) * R], m = [Math.cos(am) * R * 0.86, 0.03, Math.sin(am) * R * 0.86];
			for (const [a, b, q] of [[t, e0, m], [t, m, e1]]) {
				const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = q[0] - a[0], vy = q[1] - a[1], vz = q[2] - a[2];
				let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
				idx.push(push(...a, nx, ny, nz, cc), push(...b, nx, ny, nz, cc), push(...q, nx, ny, nz, cc));
			}
			const r0 = push(Math.cos(a0) * R * 1.0, -0.02, Math.sin(a0) * R, 0, 1, 0, [0.15, 0.15, 0.16]), r1 = push(Math.cos(a0) * R * 1.04, -0.05, Math.sin(a0) * R * 1.04, 0, 1, 0, [0.15, 0.15, 0.16]), r2 = push(Math.cos(a0) * R * 0.97, -0.03, Math.sin(a0) * R * 0.97 + 0.01, 0, 1, 0, [0.15, 0.15, 0.16]);
			idx.push(r0, r1, r2);                                              // pontinha da vareta
		}
		const tube = (x0, y0, z0, x1, y1, z1, r, cc) => {                   // cabo e alça (6 lados)
			const b = p.length / 3, S = 6, dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz) || 1, ax = [dx / L, dy / L, dz / L], ref = Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
			const u = [ax[1] * ref[2] - ax[2] * ref[1], ax[2] * ref[0] - ax[0] * ref[2], ax[0] * ref[1] - ax[1] * ref[0]], ul = Math.hypot(...u); u[0] /= ul; u[1] /= ul; u[2] /= ul;
			const w = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]];
			for (const [X, Y, Z] of [[x0, y0, z0], [x1, y1, z1]]) for (let k = 0; k < S; k++) { const a = k / S * Math.PI * 2, nx = u[0] * Math.cos(a) + w[0] * Math.sin(a), ny = u[1] * Math.cos(a) + w[1] * Math.sin(a), nz = u[2] * Math.cos(a) + w[2] * Math.sin(a); push(X + nx * r, Y + ny * r, Z + nz * r, nx, ny, nz, cc); }
			for (let k = 0; k < S; k++) { const k1 = (k + 1) % S; idx.push(b + k, b + S + k, b + k1, b + k1, b + S + k, b + S + k1); }
		};
		tube(0, H + 0.1, 0, 0, -0.63, 0, 0.014, [0.25, 0.25, 0.27]);        // ponteira e haste
		tube(0, -0.63, 0, 0, -0.85, 0.0, 0.028, [0.15, 0.1, 0.07]);        // cabo (onde a mão fecha)
		tube(0, -0.85, 0, 0.0, -0.93, 0.08, 0.024, [0.15, 0.1, 0.07]);     // alça em J
		tube(0, -0.93, 0.08, 0, -0.86, 0.14, 0.024, [0.15, 0.1, 0.07]);
		const m = new BABYLON.Mesh('umb3d_' + c, scene), vd = new BABYLON.VertexData();
		vd.positions = p; vd.normals = n; vd.colors = col; vd.indices = idx; vd.applyToMesh(m);
		const mat = scene._umbMat || (scene._umbMat = (() => { const q = new BABYLON.StandardMaterial('umb3d', scene); q.specularColor = new BABYLON.Color3(0.12, 0.12, 0.12); q.backFaceCulling = false; return q; })());
		m.material = mat; m.useVertexColors = true; m.isPickable = false; m.setEnabled(false);
		m.renderingGroupId = 1;                                             // (o grupo dos personagens: a mão e o cabo na mesma ordem)
		return (cache[c] = m);
	}

	_umbrellaTick(dt) {
		const want = this.umbrella && this.alive && !this.rag && !this.free;
		if (want && !this._umb) { this._umb = NPC.umbrellaSource(this.scene, this.id).createInstance('umb' + this.id); this._umb.isPickable = false; this._umbS = 0; }
		if (!this._umb) return;
		this._umbS += ((want ? 1 : 0) - this._umbS) * Math.min(1, dt * 9);
		const s = this._umbS, show = s >= 0.04 || want;
		this._umb.setEnabled(show);
		if (!show) { this.actor._after3d = null; return; }
		const p = this.transform.position, lp = this._umbP || (this._umbP = { x: p.x, z: p.z }), sp = dt > 0 ? Math.hypot(p.x - lp.x, p.z - lp.z) / dt : 0, h = this.heading || 0;
		lp.x = p.x; lp.z = p.z;
		const a = this._umbA = Math.min(0.16, sp * 0.06);                         // (inclina para onde ele anda)
		// (desenho 2,5D: acima da cabeça — debaixo de um toldo, abaixo dele: MapGeo.coverAt —, na altura do chão dali; com o boneco 3D
		// à mostra, _umbHand a põe na mão logo depois da pose deste quadro: Char3D.tick → _after3d)
		const g = typeof Relief !== 'undefined' ? Relief.at(p.x, p.z) : 0, cov = MapGeo.coverAt(p.x, p.z);
		this._umb.position.set(p.x, g + (cov > 0 ? Math.min(NPC.UMB.y, cov - 0.15) : NPC.UMB.y), p.z);
		this.actor._after3d = this._umbFn || (this._umbFn = (C) => this._umbHand(C));
		this._umb.rotation.set(a, h, 0);
		this._umb.scaling.set(0.15 + 0.85 * s, 1, 0.15 + 0.85 * s);
	}

	// Na mão (boneco 3D, depois da pose do quadro): o meio do cabo no punho direito — a copa gira em volta do punho, não do centro.
	_umbHand(C) {
		const U = this._umb;
		if (!U || !U.isEnabled() || this.rag || !this.alive) return;
		const F = C.bonePt(Char3D.BONE.hand_R, Char3D.FIST, NPC._umbV || (NPC._umbV = new BABYLON.Vector3()));
		if (!F) return;
		const a = this._umbA || 0, h = this.heading || 0, gy = NPC.UMB.grip * Math.cos(a), gz = NPC.UMB.grip * Math.sin(a);
		U.position.set(F.x - gz * Math.sin(h), F.y - gy, F.z - gz * Math.cos(h));
	}

	// ----- Jeito de andar e gestos de quem está parado -----
	// Cada pedestre anda do seu jeito (fixo pela pessoa — Temper.of): idoso curvado e devagar; uns 14% mexendo no celular; parte dos homens
	// gingando; o resto, o andar de sempre. GAIT_K: o ritmo do clipe para os pés plantados (passada × duração do ciclo, vs. o 'walk').
	static get GAIT_K() { return { walk_old: 0.544, walk_phone: 0.9, walk_swag: 1, walk_drunk: 0.96, walk_umb: 1 }; }
	static get GAIT_SPEED() { return { walk_old: 0.72, walk_phone: 0.85, walk_swag: 1 }; }
	static get FIDGETS() { return ['idle_look', 'idle_watch', 'idle_stretch']; }
	_gait() {
		const S = this.actor && this.actor.sheet;
		if (!S || !S.isNpc || typeof Temper === 'undefined') return 'walk';
		const T = Temper.of(this);
		if (this._gaitKey === T.key) return this._gaitC;
		const r = (T.r * 7919.37) % 1;                                          // (outro sorteio fixo da mesma pessoa)
		const G = T.old ? 'walk_old' : r < 0.14 ? 'walk_phone' : T.sex === 'm' && r < 0.38 ? 'walk_swag' : 'walk';
		this._gaitKey = T.key; this._gaitC = G; this._gaitMul = NPC.GAIT_SPEED[G] || 1;
		// (o gordo do modelo GLB anda um pouco mais devagar — o sorteio é o mesmo do modelo, ligado ou não: NpcGLB.pick)
		const I = typeof NpcGLB !== 'undefined' && NpcGLB.identOf(this.actor), P = I && NpcGLB.pick(I.type, I.v);
		if (P && P.model === 'homem_gordo') this._gaitMul *= 0.88;
		if (this._baseSpeed) this.setSpeed(this._baseSpeed);
		return G;
	}
	// Parado um tempo (esperando o sinal, conversando): de vez em quando um gesto — olha em volta, o relógio, se alonga. true = tocando.
	_fidgetTick(dt) {
		const S = this.actor && this.actor.sheet;
		if (!S || !S.isNpc) return false;
		this._stillT = (this._stillT || 0) + dt;
		const F = this._fidget;
		if (F) {
			if (this.actor.clipName === F && !this.actor.done) return true;
			this._fidget = null; this._stillT = 0;
			return false;
		}
		if (this._fidgetAt == null) this._fidgetAt = 5 + Math.random() * 9;
		if (this._stillT < this._fidgetAt) return false;
		this._fidgetAt = 6 + Math.random() * 10;
		const pick = NPC.FIDGETS[Math.floor(Math.random() * NPC.FIDGETS.length)];
		if (this.actor.play(pick, 'none', { restart: true })) { this._fidget = pick; this.fidgets = (this.fidgets || 0) + 1; return true; }
		this._stillT = 0;
		return false;
	}

	// ----- Loop -----
	update(dt) {
		if (this._ifr > 0) this._ifr -= dt;
		if (this._gunHits && (this._gunHits.left -= dt) <= 0) this._gunHits = null;      // (a conta dos "muitos tiros" — Injury)
		this._umbrellaTick(dt);
		if (this.rag) { Falls.cry(this, this.rag); this.rag.update(dt); return; }      // arremessado: o Ragdoll comanda o sprite e a posição
		if (this.devPreview && this.alive) {                // o NPC de teste do modo dev (src/tools/DevAnim.js): parado, só o clipe da prévia
			this.actor.setPosition(this.transform.position.x, this.transform.position.z);
			this.actor.setHeading(this.heading);
			this.actor.update(dt);
			return;
		}
		if (!this.alive) {                         // corpo no chão: só espera sumir e reaparecer
			if (this.ko) { Stealth.koTick(this, dt); return; }      // (derrubado por trás: desacordado, sem sangue — crime/Stealth.js)
			if (this.downed) { this._downTick(dt); return; }      // (desacordado, sangrando: só morre se ninguém socorrer)
			if (!this.persist) this.deadTimer -= dt;      // (corpo "escolhido" — carregado/escondido pelo jogador, Stealth.keep —: não some)
			this.actor.setPosition(this.transform.position.x, this.transform.position.z);
			this.actor.update(dt);
			if (this.deadTimer <= 0) this.respawn();
			return;
		}
		this.fleeAge += dt;
		if (this._dodge) { this._dodgeTick(dt); return; }      // pulando para fora da frente do carro (StreetReact)
		this.fsm.update(dt);
		if (this.rag) return;                               // (perdeu o chão neste passo: combat/Falls.js)

		// Deitado na areia ou nadando: sem crowd — o estado move o NPC; aqui só o sprite.
		if (this.free) {
			const S = this.fsm.current, A = (S && S.anim ? S.anim(this._freeV || 0) : this.freeAnim) || { clip: 'idle', rate: 1 };
			this.transform.rotation.y = this.heading;
			if (!this.actor.play(A.clip, A.w || 'none') && !this.actor.play(A.clip, 'none') && A.fb) this.actor.play(A.fb, 'none');      // (sem o clipe neste desenho: o de reserva)
			this._waveTick(dt);
			this.actor.setPosition(this.transform.position.x, this.transform.position.z);
			this.actor.setHeading(this.heading);
			this._waterTick(dt);
			this.actor.update(dt, A.rate);
			return;
		}

		// Vira o corpo para a direção do movimento real do agente e escolhe o clipe.
		const v = this.nav.crowd.getAgentVelocity(this.index);
		const sp2 = v ? v.x * v.x + v.z * v.z : 0;
		const CS = this.fsm.current;
		if (this.fsm.name === 'FIGHT') this.transform.rotation.y = this.heading;        // brigando: encara o adversário (FightState)
		else if (CS && CS.faceTo && sp2 <= 0.3) {                                       // parado olhando algo (a roda, o desmaiado: npc/Chaos.js)
			const T = CS.faceTo();
			if (T) { const p0 = this.transform.position; this.transform.rotation.y = this._lerpAngle(this.transform.rotation.y, Math.atan2(T.x - p0.x, T.z - p0.z), 1 - Math.exp(-8 * dt)); this.heading = this.transform.rotation.y; }
		}
		else if (sp2 > 0.3) {
			const targetY = Math.atan2(v.x, v.z);
			const t = 1 - Math.exp(-12 * dt);
			this.transform.rotation.y = this._lerpAngle(this.transform.rotation.y, targetY, t);
			this.heading = this.transform.rotation.y;
		}

		const speed = Math.sqrt(sp2);
		this._slopeTick(dt, v, speed);
		const st = this.fsm.name;
		let rate = 1;
		if (st === 'HURT') this.actor.play('idle');                               // (o corpo reage ao momento do golpe/tiro por cima: art/Flinch.js)
		else if (st === 'FIGHT') {                                                // brigando: golpe/tiro (o estado reinicia o clipe) ou guarda/avanço, com a arma na mão
			const A = this.fsm.current.anim(speed);
			if (!this.actor.play(A.clip, A.w)) this.actor.play(A.clip, 'none');
			rate = A.rate;
		}
		else if (st === 'SURRENDER') this.actor.play(this.fsm.current.kneeling ? 'kneel' : 'surrender');
		else if (st === 'MUG') {                                                  // assaltante (StreetCrime): sacar/anunciar parado; andar/correr armado
			const S = this.fsm.current, moving = S.clip === 'walk' || S.clip === 'run';
			this.actor.play(moving && speed < 0.5 ? 'idle' : S.clip, S.weapon) || this.actor.play('idle', 'none');
			if (moving) rate = Math.max(0.5, speed / (S.clip === 'run' ? Config.anim.run : Config.anim.walk));
		}
		else if (CS && CS.pose) {                                                // estados da rua viva (npc/Chaos.js): dançar, torcer, filmar, bêbado, desmaiado
			const A = CS.pose(speed);
			if (!this.actor.play(A.clip, A.w || 'none', A.restart ? { restart: true } : undefined)) this.actor.play(A.fb || (speed < 0.5 ? 'idle' : 'walk'), 'none');
			rate = A.rate || 1;
		}
		else if (speed < 0.5) { if (this.umbrella) this.actor.play('idle_umb') || this.actor.play('idle'); else if (!this._fidgetTick(dt)) this.actor.play('idle'); }
		else if (st === 'SHELTER') { this.actor.play('run'); rate = Math.max(0.5, speed / Config.anim.run); }
		else if (st === 'FLEE') { this.actor.play('scared'); rate = Math.max(0.5, speed / Config.anim.run); }
		else if (st === 'JOG') { this.actor.play('run'); rate = Math.max(0.5, speed / Config.anim.run); }
		else if (this.hp < this.maxHp * 0.4 && this.actor.play('limp')) rate = Math.max(0.5, speed / (Config.anim.walk * 0.72));      // ferido: manca (passada menor)
		else {
			const G = this.umbrella ? 'walk_umb' : this._gait();                 // o jeito de andar dele (celular, idoso, gingado; o guarda-chuva na mão)
			if (G !== 'walk' && this.actor.play(G)) rate = Math.max(0.5, speed / (Config.anim.walk * NPC.GAIT_K[G]));
			else { this.actor.play('walk'); rate = Math.max(0.5, speed / Config.anim.walk); }          // (ritmo pela velocidade: pés plantados — Config.anim)
		}
		if (speed >= 0.5) { this._stillT = 0; this._fidget = null; }

		this.actor.setPosition(this.transform.position.x, this.transform.position.z);
		this.actor.setHeading(this.heading);
		this.actor.update(dt, rate);
	}

	// Relevo (andando pela navegação): a cada 0,3 s mede a inclinação na direção da velocidade; subindo, o agente fica mais lento
	// (setSpeed × MapGeo.slopeSpeed) e o desenho troca para subindo/escalando (SpriteActor.setSlope). Longe da tela não precisa.
	_slopeTick(dt, v, speed) {
		this._slopeT = (this._slopeT || 0) - dt;
		if (this._slopeT > 0) { this.actor.setSlope(speed > 0.5 ? this._slope || 0 : 0); return; }
		this._slopeT = 0.3;
		const p = this.transform.position;
		const g = speed > 0.5 && v && Zones.near(p.x, p.z, 30) ? MapGeo.slopeAlong(p.x, p.z, v.x / speed, v.z / speed) : 0;
		this._slope = g;
		this.actor.setSlope(speed > 0.5 ? g : 0);
		const m = Math.round(MapGeo.slopeSpeed(g) * 20) / 20;
		if (m !== (this._slopeMul || 1) && this._baseSpeed) { this._slopeMul = m; this.setSpeed(this._baseSpeed); }
	}

	// Ondas (Waves) em quem está na água no modo livre: a água leva junto (vai e volta; na beira empurra para a areia) — só se o
	// destino ainda for água, para não "subir" na areia.
	_waveTick(dt) {
		const depth = this._freeDepth || 0, p = this.transform.position;
		if (!(depth > 0) || typeof Waves === 'undefined' || !Zones.near(p.x, p.z, 30)) return;
		const c = Waves.current(p.x, p.z, depth, this._wc || (this._wc = {})), k = this._dive ? 0.3 : 1, nx = p.x + c.x * k * dt, nz = p.z + c.z * k * dt;
		if (MapGeo.waterDepth(nx, nz) > 0.3) { p.x = nx; p.z = nz; }
	}

	// Na água (só no modo livre: nadando ou vadeando, ver freeMove): perto da tela, as marolas, a esteira, os respingos e os sons
	// (WaterFx.track). Fora da tela não gasta nada.
	_waterTick(dt) {
		const A = this.freeAnim, depth = A && /^(swim|walk|dive|wade)/.test(A.clip) ? (this._freeDepth || 0) : 0;
		const p = this.transform.position, g = this.ctx && this.ctx.game;
		if (!depth || !g || !g.waterFx || !Zones.near(p.x, p.z, 6)) return;
		g.waterFx.track(this, dt, { x: p.x, z: p.z, depth, speed: this._freeV || 0, swimming: this.aqua.swimming, diving: this.diving, heading: this.heading, actor: this.actor,
			who: 'npc' });
	}

	_lerpAngle(a, b, t) {
		let d = (b - a) % (Math.PI * 2);
		if (d > Math.PI) d -= Math.PI * 2;
		if (d < -Math.PI) d += Math.PI * 2;
		return a + d * t;
	}

	get position() {
		return this.transform.position;
	}

	get state() {
		return this.fsm.name;
	}
}
