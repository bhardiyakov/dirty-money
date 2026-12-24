// ============================================================================
// Aim — a MIRA do jogador com arma de fogo. Arma em punho = o retículo aparece sozinho; quem o move é sempre o jogador (sem ímã, sem
// trava) e a bala só sai no botão de atirar.
// CÂMERA DE OMBRO (a pé, na rua e nas salas 3D — Config.camera.shoulder): como num jogo de tiro em 3ª pessoa (PUBG), o retículo fica
// FIXO NO CENTRO da tela e quem mira é a CÂMERA:
//   PC:        o mouse fica travado no jogo (pointer lock, no 1º clique) e gira a câmera; botão esquerdo atira, direito MIRA (ADS).
//   CONTROLE:  o analógico direito gira e sobe/desce o olhar (mirando, mais devagar; com alguém no retículo, um pouco mais devagar
//              ainda); LT/L2 MIRA, RT/R2 atira.
//   CELULAR:   o dedo no lado direito da tela gira a câmera; o botão ATIRAR atira e, segurado, é um ANALÓGICO: arrastar o dedo nele
//              gira a câmera junto (segura o spray) e, encostado na borda, continua girando. O botão MIRA liga/desliga a mira (ADS).
// Mirar (ADS) aproxima a câmera do ombro, fecha o campo de visão e firma o tiro (a dispersão cai com o tempo — PONTARIA abaixo). Cada
// tiro SOBE a mira (Config.aim.climb): na rajada o jogador puxa para baixo para segurar o spray.
// Na câmera DE CIMA (interiores pintados), o esquema antigo de retículo solto:
//   PC (mouse):   o cursor é o retículo. Botão direito segurado = mira FIRME (o corpo vira para o retículo, anda devagar e o círculo
//                 fecha com o tempo).
//   CONTROLE:     sem LT o retículo fica à frente do personagem (o analógico direito gira a câmera); segurando LT, o analógico direito
//                 leva o retículo em volta dele (direção e distância = quanto empurra) e ele FICA onde foi deixado enquanto o LT estiver
//                 segurado. RT atira.
//   CELULAR:      o botão MIRA é um analógico: arrastar leva o retículo, e ele fica onde foi solto (sem nunca ter mirado: à frente).
//                 O botão ATIRAR atira — nada dispara sozinho.
// MIRA 3D: o tiro vai ao PONTO do mundo sob o retículo — em quem estiver desenhado ali (cabeça, peito, perna: onde o raio da câmera
// passa por ele) ou onde o raio bate primeiro (chão, parede, telhado; mirando o céu, longe no alto): a bala sobe e desce em linha reta
// até lá (Combat.fire aim3). Sem adiantar o alvo nem puxar para o peito: o tiro vai exatamente aonde o retículo aponta.
// PONTARIA — quanto o personagem acerta. Vem das habilidades do ramo COMBATE: "Mão firme" (dispersão) e "Olho de águia" (mira):
//   • a mira FIRMA com o tempo parado mirando (de 0,85 s a 0,35 s): o círculo da mira encolhe até a dispersão mínima;
//   • a dispersão mínima cai com a pontaria; andar abre o círculo; cada tiro dá um coice que desfirma um pouco (menos com pontaria).
// O círculo na tela mostra a dispersão real do próximo tiro: é a área onde a bala pode cair.
// ============================================================================

class Aim {
	static get AIM_HEIGHT() { return 1.2; }       // the ground under the reticle is taken at chest height (2.5D: what the eye points at)
	static get STICK_REACH() { return 0.42; }     // full stick = the reticle this fraction of the screen's short side away from the player
	static get FAR() { return 80; }
	static get SHOT_CONE() { return 0.6; }        // ombro: o tiro sai no máximo tanto (rad) para o lado da direção da câmera
	static get AHEAD() { return 25; }             // o retículo à frente (ninguém o moveu): tantos m adiante, na direção da câmera               // mira acima do horizonte (3ª pessoa) ou longe demais: o ponto fica a tantos m do jogador

	constructor(game) {
		this.g = game;
		this.active = false;        // steady aim (right mouse button / LT)
		this.target = null;         // what is under the reticle (person, helicopter, car) or null
		this.point = null;          // ground point the shot goes to when there is no target
		this.point3 = null;         // o ponto do mundo mirado (altura de verdade): o peito do alvo ou onde o raio da câmera bate
		this.heading = 0;           // aim direction (rad, 0 = north/+z)
		this.settle = 0;            // 0 = the gun just came up · 1 = steady
		this.source = null;         // where the reticle comes from: 'mouse' | 'stick' | 'touch' | null
		this._pad = null;           // controle: onde o analógico deixou o retículo (enquanto o LT estiver segurado)
		this._touch = null;         // celular: onde o dedo deixou o retículo (fica até mirar de novo)
		this.shoulder = false;      // câmera de ombro: o retículo fixo no centro e a câmera é a mira (_setShoulder)
		this._build();
	}

	// Pontaria de 0 a 1 (as duas habilidades no máximo = 1). Mostrada no STATUS.
	static quality() {
		const m = SkillTree.m || {};
		return Math.max(0, Math.min(1, (m.spread || 0) / 0.36 * 0.5 + (m.aim || 0) / 0.3 * 0.5));
	}
	static aimSkill() { return Math.max(0, Math.min(1, ((SkillTree.m || {}).aim || 0) / 0.3)); }

	// ------------------------------------------------------------------ por quadro
	update(dt) {
		const g = this.g, p = g.player, inp = g.input, W = Weapons[p.weapon];
		const can = g.mode === 'player' && p.alive && W && W.gun && !p.swimming && !p.rag && !g.lockpick.active && !g.hiding && !g.holdup
			&& !g.arrest && !g.death && !g.inventoryOpen && !g.menu.isOpen && !(g.motoUI && g._modalUiOpen());
		// the right stick aims (instead of turning the camera and zooming): LT held with a gun ready, or a grenade being readied (Throwables)
		if (!(W && W.gun) || g.mode !== 'player') inp.touchAds = false;                // (a MIRA do celular desliga ao guardar a arma)
		const sh = can && this._shoulderOk();
		this._setShoulder(sh);
		inp.stickAim = (can && inp.padAim && !sh) || !!(W && W.throwable && g.mode === 'player' && Throwables.s && Throwables.s.phase !== 'throw');
		const src = can ? (sh ? this._center() : this._reticle(dt)) : null;
		if (!src) { this._release(); return; }
		const q = Aim.quality();
		if (inp.aimHeld) { if (!this.active) this.settle = 0; this.settle = Math.min(1, this.settle + dt / (0.85 - 0.5 * q)); } else this.settle = 0;
		this.active = inp.aimHeld;
		this.source = src.kind;
		this.target = this._pick(src.x, src.y);
		const onT = this.target && this._onTarget(src.x, src.y, this.target);
		if (sh && !onT) this.target = null;                                          // (ombro: só conta quem o raio do centro atravessa de verdade)
		this.point3 = onT || this._worldAt(src.x, src.y);
		const at = this.target ? this.target.position : (this.point3 || this._groundAt(src.x, src.y));
		this.point = at ? { x: at.x, z: at.z } : null;
		if (sh) this.heading = g.camera.yaw;                                       // OMBRO: quem dá a direção é a CÂMERA (nunca o ponto mirado)
		else if (this.point) {
			const want = Math.atan2(this.point.x - p.position.x, this.point.z - p.position.z);
			this.heading = src.kind === 'mouse' ? want : this._lerpAngle(this.heading, want, 1 - Math.exp(-22 * dt));
		}
		if (sh) {                                                                   // ombro: arma na mão = SEMPRE de frente para onde a câmera olha
			p.aimHeading = this.heading;
			p.aimFree = !this.active; p.aimRun = !this.active;
			this._draw(W, src);
			return;
		}
		// analógico / dedo, ou a mira firme: o corpo vira para o retículo (anda de lado, não corre); o mouse o vira no tiro. Retículo
		// À FRENTE (ninguém o moveu — `ahead`): o corpo fica livre e o retículo acompanha para onde ele anda.
		p.aimHeading = this.active || (src.kind !== 'mouse' && !src.ahead) ? this.heading : null;
		p.aimFree = src.kind !== 'mouse' && !this.active;
		this._draw(W, src);
	}

	_release() {
		const p = this.g.player;
		if (this.source || this.active) { p.aimHeading = null; p.aimFree = false; }
		p.aimRun = false;
		this._setShoulder(false);
		this.active = false; this.settle = 0; this.target = null; this.point = null; this.point3 = null; this.source = null; this._pad = null;
		this.ret.style.display = 'none';
		this._cursor(false);
	}

	// Câmera de ombro? A pé na rua ou numa sala 3D (a de cima dos interiores pintados fica no esquema antigo).
	_shoulderOk() {
		const g = this.g;
		return !!(Config.camera.shoulder && Config.camera.shoulder.on) && typeof FootCamera !== 'undefined' && FootCamera.on && g.mode === 'player'
			&& !g.camera.flat && typeof CompassCamera !== 'undefined' && CompassCamera.tilted;
	}
	// Liga/desliga a câmera de ombro, a mira dela (ADS) e o mouse travado (só no PC: nem controle nem celular).
	_setShoulder(on) {
		const g = this.g, inp = g.input;
		this.shoulder = on;
		if (typeof FootCamera !== 'undefined') FootCamera.setAim(on);
		g.camera.shoulderOn = on; g.camera.ads = on && inp.aimHeld;
		inp.setLock(on && !inp.usingPad && !(g.touch && g.touch.shown));
	}
	// O retículo no CENTRO da tela (o canvas), e quem move a câmera.
	_center() {
		const inp = this.g.input, cv = this.g.scene.getEngine().getRenderingCanvas(), r = cv ? cv.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
		const c = this._c || (this._c = { x: 0, y: 0, kind: 'mouse', center: true });
		c.x = r.left + r.width / 2; c.y = r.top + r.height / 2;
		c.kind = inp.usingPad ? 'stick' : this.g.touch && this.g.touch.shown ? 'touch' : 'mouse';
		return c;
	}
	// Multiplicador do giro da câmera (Game._look): mirando, mais fino; no controle, com alguém no retículo, um pouco mais devagar (o
	// "atrito" dos jogos de tiro no console — não puxa, só não deixa passar direto).
	lookMul() {
		if (!this.shoulder) return 1;
		return (this.active ? Config.camera.shoulder.adsLook : 1) * (this.target && this.source === 'stick' ? 0.7 : 1);
	}

	// Onde está o retículo (px CSS da janela) e quem o move — sempre há um com a arma em punho. Celular: o botão MIRA arrastado
	// (input.touchAim); solto, fica onde estava (nunca mirou: à frente). Controle: com LT, o analógico direito o leva e ele fica onde
	// foi deixado; sem LT, à frente do personagem. Mouse: o cursor.
	_reticle(dt) {
		const inp = this.g.input, ahead = (kind) => { const r = this._ahead(kind); r.ahead = true; return r; };
		if (inp.touchAim) { this._touch = { x: inp.touchAim.x, y: inp.touchAim.y }; return this._fromStick(this._touch, 'touch'); }
		if (inp.usingPad || (this.g.touch && this.g.touch.shown)) {
			if (!inp.usingPad) { if (this._touch && inp.keys.shift) this._touch = null; return this._touch ? this._fromStick(this._touch, 'touch') : ahead('touch'); }      // (correndo: a mira volta para a frente)
			if (!inp.aimHeld) { this._pad = null; return ahead('stick'); }
			const rs = inp.rstick;
			if (Math.hypot(rs.x, rs.y) > 0.25) this._pad = { x: rs.x, y: rs.y };
			return this._pad ? this._fromStick(this._pad, 'stick') : ahead('stick');
		}
		return inp.mouseX >= 0 ? { x: inp.mouseX, y: inp.mouseY, kind: 'mouse' } : ahead('mouse');
	}
	// Retículo À FRENTE (ninguém o moveu): para onde a CÂMERA olha, AHEAD m adiante do personagem (de frente para a câmera ele cobria o
	// próprio personagem); na câmera de cima dos interiores, para onde ele está virado.
	_ahead(kind) {
		const cam = this.g.scene.activeCamera;
		if (!cam || typeof CompassCamera === 'undefined' || !CompassCamera.tilted) return this._fromStick(this._facing(0.5), kind, true);
		const f = cam.getDirection(BABYLON.Axis.Z), l = Math.hypot(f.x, f.z) || 1, p = this.g.player.position, d = Aim.AHEAD;
		const q = this._screen(p.x + f.x / l * d, this._chestY(), p.z + f.z / l * d);
		return { x: q.x, y: q.y, kind };
	}
	// Onde a pessoa/o helicóptero `c` aparece na tela (o peito; o helicóptero, o corpo).
	_aimAt(c, kind, y) {
		const S = typeof SpriteActor !== 'undefined' && SpriteActor.standing() ? SpriteActor.STAND_SCALE : 1;
		return kind === 'person' ? this._screen(c.position.x, y - Combat.sunkOf(c) + 1.0 * S, c.position.z) : this._screen(c.position.x, y, c.position.z);
	}

	// `screen`: v já é um vetor da tela (_facing). Senão, com o movimento absoluto (Config.camera.worldMove), o analógico aponta nos
	// eixos do MAPA como o andar (cima = norte, esquerda = oeste): a direção no mundo é projetada para a tela, mantendo o alcance.
	_fromStick(v, kind, screen = false) {
		const c = this._chest(), R = Aim.STICK_REACH * Math.min(window.innerWidth, window.innerHeight), m = Math.hypot(v.x, v.y);
		if (!screen && m > 1e-3 && Config.camera.worldMove) {
			const a = Aim.stickAngle(v), p = this.g.player.position, f = this._screen(p.x + Math.sin(a) * 5, this._chestY(), p.z + Math.cos(a) * 5);
			const dx = f.x - c.x, dy = f.y - c.y, d = Math.hypot(dx, dy) || 1;
			return { x: c.x + dx / d * m * R, y: c.y + dy / d * m * R, kind };
		}
		return { x: c.x + v.x * R, y: c.y + v.y * R, kind };
	}
	// The way the player faces, as a stick vector of length `k` on the screen.
	_facing(k) {
		const p = this.g.player, h = p.root.rotation.y, c = this._chest(), f = this._screen(p.position.x + Math.sin(h) * 5, this._chestY(), p.position.z + Math.cos(h) * 5);
		const dx = f.x - c.x, dy = f.y - c.y, d = Math.hypot(dx, dy) || 1;
		return { x: dx / d * k, y: dy / d * k };
	}
	// Right stick (x right +, y down +) → world direction (rad, 0 = north): the map's axes with Config.camera.worldMove, else turned
	// by the compass camera. (Throwables, _fromStick)
	static stickAngle(rs) { return Math.atan2(rs.x, -rs.y) + (typeof CompassCamera !== 'undefined' ? CompassCamera.moveYaw() : 0); }
	_chestY() { return this.g.player.baseY - 0.5 + Aim.AIM_HEIGHT - Combat.sunkOf(this.g.player); }
	_chest() { const p = this.g.player.position; return this._screen(p.x, this._chestY(), p.z); }

	// Esconde a seta do mouse sobre o jogo enquanto o círculo da mira está no cursor (ele é a mira).
	_cursor(hide) {
		if (hide === this._cursorHidden) return;
		this._cursorHidden = hide;
		const cv = this.g.scene.getEngine().getRenderingCanvas();
		if (cv) cv.style.cursor = hide ? 'none' : '';
	}

	// ------------------------------------------------------------------ disparo (Game._onAttack)
	// Direção do tiro: ao ponto sob o retículo (sem adiantar o alvo — a mira é manual); sem retículo, para a frente.
	// Ombro: ao ponto do raio do centro, mas nunca a mais de SHOT_CONE da direção da câmera (o ponto colado ao lado ou atrás dele — uma
	// parede rente, um telhado em cima — não vira o corpo nem o tiro para trás): passou disso, reto para onde a câmera olha.
	shotAngle(x, z, heading) {
		const q = this.point3 || this.point;
		if (this.shoulder) {
			const cy = this.g.camera.yaw, a = q ? Math.atan2(q.x - x, q.z - z) : cy;
			return Math.abs(this._wrap(a - cy)) <= Aim.SHOT_CONE ? a : cy;
		}
		return q ? Math.atan2(q.x - x, q.z - z) : heading;
	}
	// O ponto 3D do tiro (Combat.fire aim3): onde o retículo aponta no mundo; null = reto na altura do peito.
	shotPoint() { return this.point3; }

	// Multiplicador da dispersão da arma para o próximo tiro (já com a habilidade Mão firme).
	spreadMul() {
		const base = 1 - ((SkillTree.m || {}).spread || 0);
		if (!this.active) return base;
		const qa = Aim.aimSkill(), s = this.settle, ease = s * s * (3 - 2 * s);
		const steady = 0.42 - 0.22 * qa;                                            // dispersão com a mira firme
		let mul = 1.1 + (steady - 1.1) * ease;
		if (this.g.player.speed > 0.6) mul *= 1.35;                                 // andando mirando: mais aberto
		if (typeof Needs !== 'undefined') mul *= Needs.spreadMul();                // cansado: a mão treme
		return base * mul;
	}

	// Coice: cada tiro desfirma um pouco a mira (rajadas abrem o círculo; a pontaria segura melhor).
	onShot(weaponKey) {
		if (this.shoulder) {                                                        // o coice SOBE a mira (e a desvia um pouco de lado)
			const A = Config.aim, up = (A.kick[weaponKey] || 0.05) * A.climb * (this.active ? A.climbAds : 1) * (1 - A.climbSkill * Aim.quality());
			FootCamera.kick(up, (Math.random() * 2 - 1) * up * A.climbYaw * Math.PI / 180);
		}
		if (!this.active) return;
		const W = Weapons[weaponKey], kick = W && W.auto ? 0.16 : (W && W.pellets > 1 ? 0.5 : 0.3);
		this.settle = Math.max(0, this.settle - kick * (1 - 0.55 * Aim.quality()));
		if (typeof GunFeel !== 'undefined') GunFeel.shot(weaponKey);
	}

	// ------------------------------------------------------------------ alvos
	_alive(t) { return t.alive !== false && !t.destroyed; }

	// Everyone that can be shot: fn(target, kind, y) — 'person' (y = feet), 'air' (y = altitude), 'car' (y = the deck it is on).
	_forTargets(fn) {
		const g = this.g;
		const person = (t) => { if (t.alive && t.position) fn(t, 'person', t.actor && t.actor.mesh ? Math.max(0, t.actor.mesh.position.y - 0.5) : (t.position.y || 0)); };
		if (g.npcManager) for (const n of g.npcManager.npcs) person(n);
		if (g.policeManager) {
			for (const o of g.policeManager.officers) person(o);
			const h = g.policeManager.heli;
			if (h && h.alive) fn(h, 'air', h.alt || 0);
		}
		if (g.gangs) for (const o of g.gangs.members) person(o);
		if (g.watch && g.watch.lookouts) for (const o of g.watch.lookouts) if (o.actor) person(o);
		if (g.watch && g.watch.rockets) for (const o of g.watch.rockets) if (o.actor) person(o);           // (fogueteiros nos telhados)
		if (g.carDamage) for (const c of g.carDamage.allCars()) if (!c.destroyed && c !== g.activeCar) fn(c, 'car', c.elev || 0);
	}

	// What is drawn under the screen point (sx, sy), or null: a person by the line from the feet to the head as drawn (the standing
	// sprite), the helicopter by its body in the air, a car by its body. People win over a car under them.
	_pick(sx, sy) {
		const S = typeof SpriteActor !== 'undefined' && SpriteActor.standing() ? SpriteActor.STAND_SCALE : 1;
		let best = null, bs = 1;
		const cam = this.shoulder && this.g.scene.activeCamera, f = cam && cam.getDirection(BABYLON.Axis.Z), e = cam && cam.globalPosition;
		this._forTargets((t, kind, y) => {
			const P = t.position;
			if (f && (P.x - e.x) * f.x + (P.z - e.z) * f.z < 0.5) return;             // (atrás da câmera: a projeção o espelharia no meio da tela)
			const ppm = this._pxPerM(P);
			let d, r;
			if (kind === 'person') {
				const f0 = y - Combat.sunkOf(t), a = this._screen(P.x, f0 + 0.2, P.z), b = this._screen(P.x, f0 + 1.7 * S, P.z);
				d = this._segDist(sx, sy, a, b); r = Math.max(14, 0.5 * ppm);
			} else if (kind === 'air') {
				const c = this._screen(P.x, y, P.z); d = Math.hypot(sx - c.x, sy - c.y); r = Math.max(24, 2.6 * ppm);
			} else {
				const c = this._screen(P.x, y + 0.8, P.z); d = Math.hypot(sx - c.x, sy - c.y) * 1.3; r = Math.max(18, (t.halfLen + t.halfW) * 0.5 * ppm);
			}
			const s = d / r;
			if (s < bs) { bs = s; best = t; this._targetKind = kind; this._targetY = y; }
		});
		return best;
	}

	// ------------------------------------------------------------------ tela
	// Pixels da janela por metro de tamanho virado para a câmera, no ponto P do chão ({x, z}; sem P, no jogador). Na câmera de 3ª pessoa
	// (perspectiva) cai com a distância do olho; na de cima dos interiores pintados, pela altura vista.
	_pxPerM(P) {
		const cv = this.g.scene.getEngine().getRenderingCanvas(), H = cv ? cv.getBoundingClientRect().height : window.innerHeight;
		const gc = this.g.camera, cam = this.g.scene.activeCamera;
		if (cam && cam.fov && !gc.flat) {
			const q = P || this.g.player.position, e = cam.globalPosition, y = (typeof Relief !== 'undefined' ? Relief.at(q.x, q.z) : 0) + 1;
			return H / (2 * Math.tan(cam.fov / 2) * Math.max(2, Math.hypot(q.x - e.x, y - e.y, q.z - e.z)));
		}
		return H / (2 * Math.max(1, gc.view));
	}
	_segDist(px, py, a, b) {
		const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1, u = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / l2));
		return Math.hypot(px - (a.x + vx * u), py - (a.y + vy * u));
	}
	// Ground point under a window point (the camera ray × the plane at the player's chest height), or null. Com a câmera de 3ª pessoa o
	// raio pode subir (mira acima do horizonte) ou cair longe demais: aí vale o ponto a Aim.FAR m do jogador na direção do raio.
	_groundAt(sx, sy) {
		const sc = this.g.scene, cam = sc.activeCamera, cv = sc.getEngine().getRenderingCanvas();
		if (!cam || !cv) return null;
		const r = cv.getBoundingClientRect();
		const ray = sc.createPickingRay(sx - r.left, sy - r.top, BABYLON.Matrix.Identity(), cam), D = ray.direction;
		const h = typeof CompassCamera !== 'undefined' && CompassCamera.tilted ? this._chestY() : 0, t = Math.abs(D.y) < 1e-4 ? -1 : (h - ray.origin.y) / D.y;
		const P = this.g.player && this.g.player.position, F = Aim.FAR;
		if (t > 0) {
			const x = ray.origin.x + D.x * t, z = ray.origin.z + D.z * t;
			if (!P || Math.hypot(x - P.x, z - P.z) <= F) return { x, z };
		}
		const l = Math.hypot(D.x, D.z);
		if (!P || l < 1e-4) return null;
		return { x: P.x + D.x / l * F, z: P.z + D.z / l * F };
	}
	// MIRA 3D: o ponto do mundo sob o ponto da janela — o raio da câmera, a partir do jogador, até bater no chão (relevo), numa parede ou
	// telhado (CityGrid: caixas com a altura delas) — {x, y (absoluta), z}. Não bateu em nada (céu): o ponto a Aim.FAR m do jogador no
	// raio. Câmera de cima (sem perspectiva inclinada): null — o tiro segue reto na altura do peito.
	_ray(sx, sy) {
		if (typeof CompassCamera === 'undefined' || !CompassCamera.tilted) return null;
		const sc = this.g.scene, cam = sc.activeCamera, cv = sc.getEngine().getRenderingCanvas();
		if (!cam || !cv) return null;
		const r = cv.getBoundingClientRect();
		return sc.createPickingRay(sx - r.left, sy - r.top, BABYLON.Matrix.Identity(), cam);
	}
	// O ponto em que o raio da câmera passa pelo alvo `t` (no eixo dele, na altura em que o retículo está — cabeça, peito, perna), ou
	// null se o raio passa acima/abaixo dele.
	_onTarget(sx, sy, t) {
		const ray = this._ray(sx, sy);
		if (!ray || !t.position) return null;
		const O = ray.origin, D = ray.direction, P = t.position, l2 = D.x * D.x + D.z * D.z;
		if (l2 < 1e-6) return null;
		const k = ((P.x - O.x) * D.x + (P.z - O.z) * D.z) / l2;
		if (k <= 0) return null;
		const kind = Combat.airborne(t) ? 'heli' : t.elev !== undefined ? 'car' : 'person', s = Combat.spanOf(t, kind, [0, 0]), y = O.y + D.y * k;
		if (y < s[0] - 0.25 || y > s[1] + 0.25) return null;
		return { x: O.x + D.x * k, y: Math.max(s[0] + 0.05, Math.min(s[1] - 0.05, y)), z: O.z + D.z * k };
	}
	_worldAt(sx, sy) {
		const ray = this._ray(sx, sy), P = this.g.player && this.g.player.position;
		if (!ray || !P) return null;
		const O = ray.origin, D = ray.direction;
		// começa onde o raio passa pelo jogador (o que fica entre a câmera e ele não conta)
		const py = Combat.ground(P.x, P.z) + this._chestY();
		let t = Math.max(0, (P.x - O.x) * D.x + (py - O.y) * D.y + (P.z - O.z) * D.z);
		const end = t + 160;
		while (t < end) {
			const x = O.x + D.x * t, y = O.y + D.y * t, z = O.z + D.z * t, gr = Combat.ground(x, z);
			if (y <= gr) return { x, y: gr + 0.05, z };
			if (y - gr < 60) for (const o of CityGrid.obstaclesNear(x, z)) {
				if (P.x > o.x0 && P.x < o.x1 && P.z > o.z0 && P.z < o.z1) continue;      // (a construção em que ele está — embaixo da palafita, no vão: não conta)
				if (o.h > 0.9 && !o.cliff && x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && y < gr + o.h) return { x, y, z };
			}
			if (Math.hypot(x - P.x, z - P.z) > Aim.FAR && D.y >= -0.02) return { x, y, z };          // (céu: longe no alto)
			t += t < 40 ? 0.5 : 1.2;
		}
		return { x: O.x + D.x * end, y: O.y + D.y * end, z: O.z + D.z * end };
	}
	// (Throwables: the ground under the mouse cursor.)
	_mouseGround() { const inp = this.g.input; return inp.mouseX >= 0 ? this._groundAt(inp.mouseX, inp.mouseY) : null; }

	// World point -> window CSS px.
	_screen(x, y, z) {
		const sc = this.g.scene, eng = sc.getEngine(), cam = sc.activeCamera, cv = eng.getRenderingCanvas();
		const w = eng.getRenderWidth(), h = eng.getRenderHeight(), r = cv.getBoundingClientRect();
		const v = BABYLON.Vector3.Project(this._v.set(x, y + (typeof Relief !== 'undefined' ? Relief.at(x, z) : 0), z), this._I, sc.getTransformMatrix(), cam.viewport.toGlobal(w, h));
		return { x: r.left + v.x * r.width / w, y: r.top + v.y * r.height / h };
	}

	// O retículo, onde o jogador o pôs; o raio é a dispersão real naquela distância.
	_draw(W, src) {
		const p = this.g.player.position, el = this.ret, c = src;          // (o retículo fica onde o jogador o pôs: nada o puxa para o alvo)
		const at = this.point || p, dist = Math.max(2, Math.hypot(at.x - p.x, at.z - p.z));
		const spread = W.spread * this.spreadMul() * (W.pellets > 1 ? 0.8 : 1);
		const rad = Math.max(11, Math.min(90, dist * Math.tan(spread) * this._pxPerM(at)));
		el.style.display = 'block';
		el.style.transform = `translate(${c.x - rad}px, ${c.y - rad}px)`;
		el.style.width = el.style.height = rad * 2 + 'px';
		el.className = (this.settle >= 0.98 ? 'steady' : '') + (this.target ? ' lock' : '');
		if (typeof GunFeel !== 'undefined') GunFeel.reticle(c.x, c.y, !!this.target, this.active);
		this._cursor(src.kind === 'mouse' && !src.center);
	}

	_build() {
		this._v = new BABYLON.Vector3(); this._I = BABYLON.Matrix.Identity();
		const css = document.createElement('style');
		css.textContent = `
			#aimRet { position: fixed; left: 0; top: 0; z-index: 5; pointer-events: none; display: none; box-sizing: border-box; border-radius: 50%;
				border: 2px solid rgba(255,255,255,0.85); box-shadow: 0 0 0 1px rgba(0,0,0,0.55), inset 0 0 0 1px rgba(0,0,0,0.4); transition: border-color .12s; }
			#aimRet::after { content: ''; position: absolute; left: 50%; top: 50%; width: 4px; height: 4px; margin: -2px 0 0 -2px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1px #000; }
			#aimRet.steady { border-width: 3px; border-color: #4ade80; }`;
		document.head.appendChild(css);
		this.ret = document.createElement('div');
		this.ret.id = 'aimRet';
		document.body.appendChild(this.ret);
		this.hits = 0; this.kills = 0;                                      // (testes)
	}

	// ------------------------------------------------------------------ retorno de acerto (Combat: bala do jogador pegou em alguém)
	// Só o som (um estalo; derrubou: mais grave) — sem marcador nem retículo vermelho. (A escopeta põe 8 bagos: um som por disparo.)
	onHit(t, kill) {
		const now = performance.now();
		if (kill) this.kills++; else this.hits++;
		if (!kill && now - (this._markT || 0) < 70) return;
		this._markT = now;
		if (kill) { AudioFX.blip(620, 0.07, 0.11); setTimeout(() => AudioFX.blip(420, 0.11, 0.11), 70); }
		else AudioFX.blip(1900, 0.035, 0.06);
		if (typeof GunFeel !== 'undefined') GunFeel.hit(kill, !!(this.g._lastCrit && now - this.g._lastCrit < 400));
	}

	_wrap(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
	_lerpAngle(a, b, t) { return a + this._wrap(b - a) * t; }
}
