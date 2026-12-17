// ============================================================================
// Flinch — REAÇÃO PARCIAL a um tiro ou golpe: um tranco LOCAL nos ossos do boneco 3D, por cima da animação que estiver tocando (andar,
// correr, mirar, brigar, morrer). Não interrompe nada e não usa física: é uma rotação de uma cadeia de ossos em volta da junta dela,
// que sobe rápido e volta amortecida (pico em ~0,07 s, some em ~0,4 s).
//
//   • CABEÇA (acima de ~1,5 m): a cabeça vai para trás na direção do tiro/soco, o peito acompanha um pouco;
//   • PEITO: o tronco (peito, cabeça e braços) dobra em volta da cintura na direção do impacto;
//   • OMBRO (no peito, mas pegando de lado — mais de 12 cm do meio): o tronco gira em volta da vertical (o ombro atingido vai para
//     trás) e o braço daquele lado é jogado na direção do tiro;
//   • BARRIGA: o tronco se curva em volta da cintura PARA O LADO DE ONDE VEIO o golpe (dobra sobre a barriga);
//   • PERNA (abaixo de ~0,8 m): a perna do lado atingido é jogada para trás e o tronco tomba para aquele lado.
// Vários impactos somam (até 4 ao mesmo tempo). O que está na mão (arma, celular) segue o osso da mão.
//
// Ligado em combat/Combat.js (a bala que acertou — altura e lado do impacto — e o golpe corpo a corpo: o tipo de golpe escolhe a região).
// Os ossos são aplicados em art/Char3D.js (Char3DActor._pose, no fim — depois da transição entre clipes).
//   Config.art.flinch = { on, peak, life, max, amp: { head, chest, shoulder, belly, leg } }      `?tranco=0` desliga.
// ============================================================================

const Flinch = {
	// o relógio: o do jogo (Char3D.time — câmera lenta e passo fixo valem para o tranco também); sem ele, o real
	now() { return typeof Char3D !== 'undefined' && Char3D.time !== undefined ? Char3D.time : performance.now() / 1000; },
	get C() { return (typeof Config !== 'undefined' && Config.art && Config.art.flinch) || {}; },
	get on() {
		if (this._on === undefined) this._on = !/[?&]tranco=0\b/.test(typeof location !== 'undefined' ? location.search : '');
		return this._on && this.C.on !== false;
	},
	stats: { hits: 0, applied: 0 },
	// Os ossos (a ordem do gerador — Char3D.BONE): o tronco de cima e as cadeias de cada braço e perna.
	UPPER: [2, 3, 4, 5, 6, 10, 11, 12],
	ARM: { R: [4, 5, 6], L: [10, 11, 12] },
	LEG: { R: [7, 8, 9], L: [13, 14, 15] },
	ALL: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
	MELEE: { punch: 'head', punchL: 'head', hook: 'head', uppercut: 'head', elbow: 'head', kick: 'belly', knee: 'belly', roundhouse: 'head', stab: 'belly', swing: 'chest', bat: 'chest', baton: 'chest', takedown: 'chest' },

	// Um impacto em `ent` (NPC, policial, jogador — quem tem .actor): dx, dz = para onde o impacto empurra (no mundo); y = altura do
	// ponto atingido acima do chão (m; sem ela: pelo tipo de golpe, ou o peito); ox, oz = do centro do corpo até o ponto atingido
	// (o lado: ombro, perna); power ≈ 0,3 (de raspão) a 1,3 (escopeta à queima-roupa); kind = o golpe (Melee) ou 'gun'.
	hit(ent, o) {
		const a = ent && ent.actor;
		if (!this.on || !a || !o) return;
		const l = Math.hypot(o.dx || 0, o.dz || 0);
		if (!(l > 1e-6)) return;
		let region = o.region;
		if (!region) {
			const y = o.y;
			if (y === undefined || y === null) region = (o.kind && this.MELEE[o.kind]) || 'chest';
			else if (y >= 1.5) region = 'head';
			else if (y >= 1.05) region = 'chest';
			else if (y >= 0.8) region = 'belly';
			else region = 'leg';
		}
		const L = a._flinch || (a._flinch = []);
		if (L.length >= (this.C.max || 4)) L.shift();
		L.push({ t0: Flinch.now(), region, dx: o.dx / l, dz: o.dz / l, ox: o.ox || 0, oz: o.oz || 0, p: Math.max(0.2, Math.min(1.5, o.power || 0.7)) });
		this.stats.hits++;
	},

	// CAMBALEIO de quem leva o tiro CORRENDO (o jogador e os NPCs — ver player.takeDamage e NPC.takeDamage): em vez de parar no clipe
	// 'hurt', a corrida segue e o corpo todo balança por cima dela, como um boneco de molas — um pêndulo amortecido de 2 eixos (de lado e
	// para a frente/trás) que o impacto empurra: inclina para onde a bala empurrou, passa um pouco do ponto ao se segurar e volta (some em
	// ~1 s). O corpo inteiro inclina sobre os pés, o tronco mais (dobra na cintura), a cabeça fica para trás um instante (chicote) e o
	// braço do outro lado abre para equilibrar. Na perna (`leg`), o corpo afunda para o lado da perna atingida (o passo falha).
	//   Config.art.flinch.stagger = { w (rad/s), zeta, kick (rad/s por 1 de power), max (rad), body, torso, head, arm }
	stagger(ent, o) {
		const a = ent && ent.actor;
		if (!this.on || !a || !o) return false;
		const l = Math.hypot(o.dx || 0, o.dz || 0);
		if (!(l > 1e-6)) return false;
		const S = this.C.stagger || {}, hd = a.heading || 0, fx = Math.sin(hd), fz = Math.cos(hd), rx = Math.cos(hd), rz = -Math.sin(hd);
		const dx = o.dx / l, dz = o.dz / l, bx = dx * rx + dz * rz, by = dx * fx + dz * fz;          // (o empurrão: x direita, y frente do corpo)
		const st = a._stg || (a._stg = { x: 0, y: 0, vx: 0, vy: 0, t: Flinch.now(), sink: 0, side: 1 });
		const k = (S.kick || 2.4) * Math.max(0.3, Math.min(1.5, o.power || 0.8));
		st.vx += bx * k; st.vy += by * k;
		if (o.leg) {                                                     // (a perna falha: afunda e tomba para o lado dela)
			const sideX = (o.ox || 0) * rx + (o.oz || 0) * rz, sg = sideX >= 0 ? 1 : -1;
			st.vx += sg * k * 0.6; st.vy += k * 0.35; st.sink = Math.min(1, st.sink + 0.8); st.side = sg;
		}
		this.stats.staggers = (this.stats.staggers || 0) + 1;
		return true;
	},
	// a mola do cambaleio no tempo do jogo (sub-passos de ≤ 1/60 s: estável em qualquer quadro); acabou (parada) → some
	_stgStep(st, now) {
		const S = this.C.stagger || {}, w = S.w || 9, z = S.zeta || 0.4, mx = S.max || 0.38;
		let dt = Math.min(0.25, Math.max(0, now - st.t)); st.t = now;
		while (dt > 1e-5) {
			const h = Math.min(dt, 1 / 60); dt -= h;
			st.vx += (-w * w * st.x - 2 * z * w * st.vx) * h; st.vy += (-w * w * st.y - 2 * z * w * st.vy) * h;
			st.x = Math.max(-mx, Math.min(mx, st.x + st.vx * h)); st.y = Math.max(-mx, Math.min(mx, st.y + st.vy * h));
			st.sink *= Math.exp(-4 * h);
		}
		return Math.abs(st.x) + Math.abs(st.y) + (Math.abs(st.vx) + Math.abs(st.vy)) / w + st.sink > 0.004;
	},
	_applyStagger(C, st) {
		const S = this.C.stagger || {}, B = C._B, w = S.w || 9;
		if (!this._stgStep(st, Flinch.now())) { C.actor._stg = null; return; }
		const tx = st.x, ty = st.y, ang = Math.hypot(tx, ty);
		// o corpo todo, sobre o pé mais baixo (o chão sob a bacia)
		const fz = Math.min(B[9 * 12 + 11], B[15 * 12 + 11]), piv = this._piv || (this._piv = [0, 0, 0]);
		piv[0] = B[1 * 12 + 3]; piv[1] = B[1 * 12 + 7]; piv[2] = fz;
		if (st.sink > 0.01 && C.model && C.model.unit) {               // (a perna atingida dobra: a bacia e o tronco descem; os pés ficam)
			const d = st.sink * (S.sink || 0.06) / (C.model.unit * (C._sc || 1));
			for (let b = 0; b <= 7; b++) B[b * 12 + 11] -= d;
			for (let b = 10; b <= 13; b++) B[b * 12 + 11] -= d;
		}
		if (ang > 1e-4) {
			this._rot(B, C, this.ALL, piv, -ty, tx, 0, ang * (S.body || 0.35));
			this._rot(B, C, this.UPPER, 2, -ty, tx, 0, ang * (S.torso || 0.75));
		}
		// a cabeça atrasada (chicote: contra a velocidade da mola) e o braço do outro lado abrindo (equilíbrio, pelo tombo de lado)
		const hx = -st.vx / w, hy = -st.vy / w, ha = Math.hypot(hx, hy) * (S.head || 0.45);
		if (ha > 1e-4) this._rot(B, C, [3], 3, -hy, hx, 0, ha);
		const arm = Math.abs(tx) * (S.arm || 1.4);
		if (arm > 0.01) {
			const side = tx > 0 ? 'L' : 'R', sg = side === 'R' ? 1 : -1;   // (tomba para a direita: o braço esquerdo abre)
			this._rot(B, C, this.ARM[side], this.ARM[side][0], 0, 1, 0, -sg * arm);
		}
		this.stats.applied++;
	},

	// Char3DActor._pose (no fim): os trancos vivos deste ator, nos ossos (C._B) e nos objetos da mão.
	apply(C) {
		if (!C._B || !C.root || !C.actor) return;
		if (C.actor._stg) this._applyStagger(C, C.actor._stg);
		const L = C.actor._flinch;
		if (!L || !L.length) return;
		const now = Flinch.now(), peak = this.C.peak || 0.07, life = this.C.life || 0.6, A = this.C.amp || {};
		// a frente e a direita do corpo no mundo (o rumo do ator: 0 = +z, +x à direita)
		const hd = C.actor.heading || 0, fx = Math.sin(hd), fz = Math.cos(hd), rx = Math.cos(hd), rz = -Math.sin(hd);
		const B = C._B;
		for (let i = L.length - 1; i >= 0; i--) {
			const h = L[i], age = now - h.t0;
			if (age > life || age < 0) { L.splice(i, 1); continue; }
			const x = age / peak, e = x * Math.exp(1 - x) * h.p;                 // (sobe até o pico e volta amortecida, sem passar do ponto)
			if (e < 0.004) continue;
			// a direção do impacto e o lado do ponto atingido, no espaço do corpo (x direita, y frente, z cima)
			const bx = h.dx * rx + h.dz * rz, by = h.dx * fx + h.dz * fz;
			const sideX = h.ox * rx + h.oz * rz, side = sideX >= 0 ? 'R' : 'L', sg = side === 'R' ? 1 : -1;
			const lateral = Math.abs(sideX) > 0.12;
			// eixo que leva o alto para onde o impacto empurra: up × d
			const ax = -by, ay = bx;
			switch (h.region) {
				case 'head':
					this._rot(B, C, [3], 3, ax, ay, 0, e * (A.head || 0.55));
					this._rot(B, C, this.UPPER, 2, ax, ay, 0, e * (A.head || 0.55) * 0.25);
					break;
				case 'chest':
					if (lateral) {
						// OMBRO: o tronco gira (o ombro atingido vai para trás — para onde o tiro empurra) e o braço é jogado
						const tw = sg * by * e * (A.shoulder || 0.45) * 0.8;                      // (o torque do ombro: lado × empurrão)
						this._rot(B, C, this.UPPER, 2, 0, 0, 1, tw);
						this._limb(B, C, this.ARM[side], bx, by, e * (A.shoulder || 0.45));
						this._rot(B, C, this.UPPER, 2, ax, ay, 0, e * (A.chest || 0.3) * 0.4);
					} else this._rot(B, C, this.UPPER, 2, ax, ay, 0, e * (A.chest || 0.3));
					break;
				case 'belly':
					this._rot(B, C, this.UPPER, 2, ax, ay, 0, -e * (A.belly || 0.35));          // (dobra PARA O LADO de onde veio)
					break;
				case 'leg':
					this._limb(B, C, this.LEG[side], bx, by, e * (A.leg || 0.4));
					this._rot(B, C, this.UPPER, 2, 0, 1, 0, sg * e * (A.leg || 0.4) * 0.35);     // (o tronco tomba para o lado atingido)
					break;
			}
			this.stats.applied++;
		}
		if (!L.length) C.actor._flinch = null;
	},

	// Um BRAÇO ou uma PERNA: gira a cadeia em volta da junta de cima, no plano do membro com o empurrão — a ponta (mão, pé) vai PARA
	// ONDE o impacto empurra, seja qual for a pose (pendurado, esticado mirando, no meio da passada).
	_limb(B, C, chain, bx, by, ang) {
		const j = chain[0] * 12, t = chain[chain.length - 1] * 12;
		const vx = B[t + 3] - B[j + 3], vy = B[t + 7] - B[j + 7], vz = B[t + 11] - B[j + 11];
		// eixo = membro × empurrão (o membro quase na direção do empurrão: sem eixo, nada a fazer)
		const ax = vy * 0 - vz * by, ay = vz * bx - vx * 0, az = vx * by - vy * bx;
		const vl = Math.hypot(vx, vy, vz), al = Math.hypot(ax, ay, az);
		if (!(vl > 1e-3) || al < vl * 0.2) return;
		this._rot(B, C, chain, chain[0], ax, ay, az, ang);
	},
	// Gira os ossos `bones` (linhas 3×4 em C._B) em volta da junta do osso `pivot` (ou do ponto [x, y, z] do corpo), no eixo (ax, ay, az)
	// do corpo, pelo ângulo `ang` (rad). Os objetos na mão de um dos braços girados vão junto.
	_rot(B, C, bones, pivot, ax, ay, az, ang) {
		if (!(Math.abs(ang) > 1e-4)) return;
		const al = Math.hypot(ax, ay, az); if (!(al > 1e-6)) return;
		ax /= al; ay /= al; az /= al;
		const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
		const q00 = t * ax * ax + c, q01 = t * ax * ay - s * az, q02 = t * ax * az + s * ay;
		const q10 = t * ax * ay + s * az, q11 = t * ay * ay + c, q12 = t * ay * az - s * ax;
		const q20 = t * ax * az - s * ay, q21 = t * ay * az + s * ax, q22 = t * az * az + c;
		const pd = pivot * 12, px = Array.isArray(pivot) ? pivot[0] : B[pd + 3], py = Array.isArray(pivot) ? pivot[1] : B[pd + 7], pz = Array.isArray(pivot) ? pivot[2] : B[pd + 11];
		const one = (M, d) => {
			for (let col = 0; col < 3; col++) {
				const r0 = M[d + col], r1 = M[d + 4 + col], r2 = M[d + 8 + col];
				M[d + col] = q00 * r0 + q01 * r1 + q02 * r2; M[d + 4 + col] = q10 * r0 + q11 * r1 + q12 * r2; M[d + 8 + col] = q20 * r0 + q21 * r1 + q22 * r2;
			}
			const x = M[d + 3] - px, y = M[d + 7] - py, z = M[d + 11] - pz;
			M[d + 3] = q00 * x + q01 * y + q02 * z + px; M[d + 7] = q10 * x + q11 * y + q12 * z + py; M[d + 11] = q20 * x + q21 * y + q22 * z + pz;
		};
		// os objetos na mão: os perto de uma mão que está entre os ossos girados (antes de girar a mão)
		const hands = [];
		if (bones.includes(6)) hands.push(6);
		if (bones.includes(12)) hands.push(12);
		if (hands.length && C.props && C._on && C._on.size) {
			for (const name of C._on) {
				const P = C.props.get(name); if (!P || !P.B) continue;
				let near = false;
				for (const hb of hands) {
					const other = hb === 6 ? 12 : 6, h = hb * 12, o = other * 12;
					const dh = Math.hypot(P.B[3] - B[h + 3], P.B[7] - B[h + 7], P.B[11] - B[h + 11]), dot = Math.hypot(P.B[3] - B[o + 3], P.B[7] - B[o + 7], P.B[11] - B[o + 11]);
					if (dh <= dot || hands.length === 2) { near = true; break; }
				}
				if (near) one(P.B, 0);
			}
		}
		for (const b of bones) one(B, b * 12);
	},
};
