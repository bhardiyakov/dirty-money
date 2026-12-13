// ============================================================================
// InteriorLevels — os interiores 3D (art/Interior3D.js) ganham ALTURA e ANDARES:
//   • PÉ-DIREITO alto (4,4–5,8 m) e TETO de forro: a sala fecha em cima, o personagem está num lugar fechado;
//   • MEZANINO (o segundo andar): uma laje sobre o fundo da sala, com guarda-corpo de vidro, pilares e mobília própria (mesas do
//     restaurante, estoque da loja, escritório do banco, sala de estar da casa);
//   • NÚCLEO de circulação, anexo a uma parede lateral (fora da sala, onde não há móvel no caminho): uma porta no chão dá num hall com a
//     ESCADA, que sobe até um patamar e entra no mezanino por um vão da mesma parede; em algumas salas, o ELEVADOR, no mesmo hall;
//   • TERRAÇO na cobertura (só com o elevador): deque, guarda-corpo, mesas com guarda-sol, espreguiçadeiras e piscina nas coberturas,
//     a cidade em volta (um panorama que acende as janelas à noite) e o céu do horário.
// Andar lá em cima é o mesmo estado das escadarias do Corcovado (Walkways: Player.walk / deckH) — o mezanino e a escada formam uma rede,
// o terraço outra (entra só de elevador). Os sólidos do chão continuam os da sala (Interiors.obstacles), mais as paredes do núcleo, a
// parte alta da escada e os pilares.
//   plan(data)          → o plano da sala (pé-direito, mezanino, núcleo, vãos nas paredes, terraço) — antes da casca
//   build(room)         → monta tudo na sala; devolve o estado (redes, pontos do elevador)
//   obstacles(room, l)  → os sólidos da sala com a parede do núcleo aberta e os sólidos novos
//   enter(lv) / leave(lv), setRoof(room, on), update(room, cam, dt)
// ============================================================================

const InteriorLevels = {
	MZ: 2.95,              // altura do piso do mezanino (m)
	SLAB: 0.26,            // espessura da laje
	AW: 2.8,               // largura do núcleo (escada e elevador), para fora da parede
	RUN: 1.6,              // m de escada por m de subida (degraus de ~18 cm com piso de ~29 cm)
	// O que cada tipo de sala tem lá em cima: up = o mezanino (dining, storage, office, lounge, gym); roof = o terraço (elevador);
	// roofOdd = só nas variações ímpares; H = pé-direito sem mezanino.
	KIND: {
		burger: { up: 'dining', roof: 'dining', roofOdd: true }, pizza: { up: 'dining', roof: 'dining' }, italian: { up: 'dining', roof: 'dining' },
		japanese: { up: 'dining', roof: 'dining' }, bar: { up: 'dining', roof: 'bar' }, bakery: { up: 'dining' }, fit: { up: 'dining', roof: 'dining', roofOdd: true },
		mart: { up: 'storage' }, pharmacy: { up: 'storage' }, clothes: { up: 'storage' }, guns: { up: 'office' }, jewelry: { up: 'office' },
		bank_branch: { up: 'office' }, bank_hq: { up: 'office', roof: 'lounge' }, gym: { up: 'gym', roof: 'lounge', roofOdd: true },
		home_apto: { up: 'lounge', roof: 'lounge', roofOdd: true }, home_cobertura: { up: 'lounge', roof: 'pool' }, home_mansion: { up: 'lounge', roof: 'pool' },
		drugs: { H: 3.9 }, home_simple: { H: 3.6 },
	},
	_kind(S) { const st = String(S.style || ''); return this.KIND[st] || this.KIND[st.replace(/\d+$/, '')] || null; },

	// ---------------------------------------------------------------- plano
	plan(data) {
		const S = data.S;
		if (!S) return null;
		if (data.home) return { H: 3.5 };                                                      // (o esconderijo: o barraco, um pouco mais alto e com forro)
		const K = this._kind(S) || {}, T = S.T, W = S.W, D = S.D;
		const P = { H: K.H || 4.6 };
		if (!K.up || D < 12 || W < 16) return P;
		const obs = data.obs.filter((o) => !o.wall), bz = (o) => (o.bz1 !== undefined ? o.bz1 : o.z1);
		// o mezanino: o fundo da sala (~1/4 da profundidade), acima dos móveis de lá
		const md = Math.min(3.6, Math.max(2.8, D * 0.26)), z0 = D - T - md;
		let tall = 0;
		for (const o of obs) if (bz(o) > z0 - 0.2 && o.z0 < D - T) tall = Math.max(tall, o.h || 0);
		const y = Math.max(this.MZ, Math.min(3.5, tall + 0.45));
		// o núcleo: o hall (porta no chão em zd), a escada para o norte, o patamar e o vão para o mezanino; o elevador ao sul do hall
		const L = y * this.RUN, lob = 1.5, land = 1.5, elev = !!K.roof && (!K.roofOdd || (S.seed & 1));
		const zLo = z0 + 0.25 - lob - L - 0.1, zHi = D - T - 0.25 - land + 0.1 - lob - L;
		const free = (side, zd) => {
			const x0 = side === 'w' ? 0 : W - T - 1.3, x1 = side === 'w' ? T + 1.3 : W;
			if (obs.some((o) => o.x1 > x0 && o.x0 < x1 && bz(o) > zd - 1.0 && o.z0 < zd + 1.0)) return false;
			const d = S.door; return !(zd < T + 1.6 && ((side === 'w' && d.x0 < 2) || (side === 'e' && d.x1 > W - 2)));
		};
		let core = null;
		for (const side of ['w', 'e']) {
			for (let zd = zHi; zd >= zLo && !core; zd -= 0.25) {
				if (elev && zd - lob - 2.1 < 0.2) continue;                                 // (o poço do elevador cabe ao sul do hall)
				if (zd - 0.9 < T + 0.3) continue;
				if (free(side, zd)) core = { side, zd };
			}
			if (core) break;
		}
		if (!core) return P;
		const zs0 = core.zd + lob, zs1 = zs0 + L, zl1 = zs1 + land;
		Object.assign(core, { AW: this.AW, zs0, zs1, zl1, elev, ze1: core.zd - lob, ze0: core.zd - lob - 2.1 });
		core.zc0 = elev ? core.ze0 - 0.05 : core.zd - lob;
		core.zc1 = zl1;
		P.H = Math.max(5.6, y + 2.75);
		P.mz = { z0, y, kind: K.up };
		P.core = core;
		const hole = [[core.zd - 0.8, core.zd + 0.8, 0, 2.45], [zs1 + 0.12, zl1 - 0.12, y, y + 2.35]];
		P.holes = core.side === 'w' ? { w: hole } : { e: hole };
		if (elev) P.roof = { y: P.H + 0.32, kind: K.roof };
		return P;
	},

	// ---------------------------------------------------------------- montagem
	build(R) {
		const P = R.lv;
		if (!P || !P.mz) return null;
		const S = R.S, T = S.T, W = S.W, D = S.D, H = P.H, c = P.core, mz = P.mz, y = mz.y, o = R.o, hex = (h, a) => R.hex(h, a);
		const X = (u) => (c.side === 'w' ? -u : W + u), xr = (u0, u1) => { const a = X(u0), b = X(u1); return [Math.min(a, b), Math.max(a, b)]; };
		const ubox = (B, u0, y0, z0, u1, y1, z1, col, bottom = false) => { const [a, b] = xr(u0, u1); B.box(a, y0, z0, b, y1, z1, col, {}, !bottom); };
		const B = new I3Batch(), G = new I3Batch(), L = new I3Batch(), A = new I3Batch();      // peças, vidro, luzes, núcleo
		const lv = { obs: [], block: [], onRoof: false, roofMats: [], rng: Pixel.rng(S.seed * 13 + 5) };
		const rng = lv.rng;
		// --- a laje do mezanino, com o piso de madeira, a borda de concreto e as luzes embutidas embaixo
		const fl = mz.kind === 'storage' || mz.kind === 'gym' ? hex('#7a7c80') : hex('#8a6440'), edge = hex('#6a6660');
		B.box(T, y - this.SLAB, mz.z0, W - T, y, D - T, { top: fl, side: edge, front: edge, back: edge });
		B.quad([T, y - this.SLAB, D - T], [W - T, y - this.SLAB, D - T], [W - T, y - this.SLAB, mz.z0], [T, y - this.SLAB, mz.z0], [0, -1, 0], null, hex('#d6d0c6'));      // (o forro embaixo da laje)
		for (let x = T + 1.4; x < W - T - 1; x += 2.6) for (let z = mz.z0 + 0.9; z < D - T - 0.5; z += 1.6) L.cyl(x, z, 0.11, y - this.SLAB - 0.012, y - this.SLAB - 0.006, hex('#fff4d8'), 10, 0.11, false);
		// guarda-corpo: montantes, corrimão e vidro
		const steel = hex('#9aa0a6');
		for (let x = T + 0.05; x <= W - T; x += 1.25) B.box(x - 0.025, y, mz.z0 + 0.03, x + 0.025, y + 1.05, mz.z0 + 0.08, steel);
		B.box(T, y + 1.02, mz.z0 + 0.01, W - T, y + 1.08, mz.z0 + 0.1, steel);
		G.quad([T, y + 0.08, mz.z0 + 0.055], [W - T, y + 0.08, mz.z0 + 0.055], [W - T, y + 0.98, mz.z0 + 0.055], [T, y + 0.98, mz.z0 + 0.055], [0, 0, -1], null, hex('#bfe0ee', 0.28));
		// pilares (onde não há móvel embaixo)
		const obs0 = R.data.obs.filter((q) => !q.wall), bz = (q) => (q.bz1 !== undefined ? q.bz1 : q.z1);
		const clear = (x0, z0, x1, z1) => !obs0.some((q) => q.x1 > x0 && q.x0 < x1 && bz(q) > z0 && q.z0 < z1);
		for (let k = 1, n = Math.max(2, Math.round((W - 2 * T) / 5)); k < n; k++) {
			const x = T + ((W - 2 * T) * k) / n;
			for (const dx of [0, 0.5, -0.5, 1, -1]) {
				const cx = x + dx, z = mz.z0 + 0.3;
				if (!clear(cx - 0.3, z - 0.3, cx + 0.3, z + 0.3)) continue;
				B.box(cx - 0.15, 0, z - 0.15, cx + 0.15, y - this.SLAB, z + 0.15, hex('#c9c3b8'));
				lv.obs.push({ x0: cx - 0.17, z0: z - 0.17, x1: cx + 0.17, z1: z + 0.17, h: y });
				break;
			}
		}
		// --- a mobília do mezanino (deixa livre a chegada da escada, junto da parede do núcleo)
		const ax0 = c.side === 'w' ? T + 2.1 : T + 0.3, ax1 = c.side === 'w' ? W - T - 0.3 : W - T - 2.1;
		this._furnish(R, B, G, L, lv, mz.kind, ax0, mz.z0 + 0.35, ax1, D - T - 0.05, y, rng);
		// --- o núcleo: piso, paredes, forro, escada, patamar, porta e o elevador
		const wallC = hex('#d8d0c2'), conc = hex('#8e8a84'), stepC = hex('#b4aa98'), nose = hex('#6a5a48');
		{ const [a, b] = xr(0, c.AW); A.quad([a, 0.012, c.zc0], [b, 0.012, c.zc0], [b, 0.012, c.zc1], [a, 0.012, c.zc1], [0, 1, 0], null, conc); }
		ubox(A, c.AW, 0, c.zc0 - 0.2, c.AW + 0.2, H, c.zc1 + 0.2, wallC);                        // parede de fora
		ubox(A, -T, 0, c.zc0 - 0.2, c.AW, H, c.zc0, wallC); ubox(A, -T, 0, c.zc1, c.AW, H, c.zc1 + 0.2, wallC);      // as pontas
		{ const [a, b] = xr(0, c.AW); A.quad([a, H, c.zc1], [b, H, c.zc1], [b, H, c.zc0], [a, H, c.zc0], [0, -1, 0], null, hex('#e2ddd2')); }
		const n = Math.max(8, Math.round(y / 0.18)), rise = y / n, run = (c.zs1 - c.zs0) / n;
		for (let i = 0; i < n; i++) {
			const z0 = c.zs0 + i * run;
			ubox(A, 0.02, 0, z0, c.AW - 0.02, (i + 1) * rise, c.zs1 + 0.02, { top: stepC, side: hex('#9a9284'), front: stepC });
			ubox(A, 0.02, (i + 1) * rise - 0.03, z0 - 0.02, c.AW - 0.02, (i + 1) * rise + 0.005, z0 + 0.04, nose);
		}
		ubox(A, 0, y - this.SLAB, c.zs1, c.AW, y, c.zl1, { top: stepC, side: edge, front: edge }, true);   // patamar
		const rail = (u) => { const [a, b] = xr(u - 0.03, u + 0.03); A.quad([a, 0.95, c.zs0], [b, 0.95, c.zs0], [b, y + 0.95, c.zs1], [a, y + 0.95, c.zs1], [0, 1, 0], null, steel); };
		rail(c.AW - 0.06);                                                                     // corrimão na parede de fora
		L.box(...((a) => [a[0], H - 0.04, (c.zc0 + c.zc1) / 2 - 0.6, a[1], H - 0.01, (c.zc0 + c.zc1) / 2 + 0.6])(xr(c.AW / 2 - 0.12, c.AW / 2 + 0.12)), hex('#fff6e0'));
		// batentes dos vãos (do lado de dentro da sala)
		const wood = hex('#4a3424'), xin = c.side === 'w' ? T : W - T, s = c.side === 'w' ? 1 : -1, jb = (z, y0, y1) => B.box(Math.min(xin, xin + s * 0.06), y0, z - 0.06, Math.max(xin, xin + s * 0.06), y1, z + 0.06, wood);
		jb(c.zd - 0.8, 0, 2.45); jb(c.zd + 0.8, 0, 2.45); B.box(Math.min(xin, xin + s * 0.06), 2.42, c.zd - 0.86, Math.max(xin, xin + s * 0.06), 2.55, c.zd + 0.86, wood);
		// placa "ESCADA ↑" acima da porta do núcleo
		L.box(Math.min(xin, xin + s * 0.04), 2.62, c.zd - 0.32, Math.max(xin, xin + s * 0.04), 2.82, c.zd + 0.32, hex('#3cd47a'));
		if (c.elev) this._elevator(R, A, L, lv, c, H, ubox, xr, hex);
		lv.obs.push(...this._coreObs(R, c, H, y));
		// --- as malhas (iluminadas pelas luzes da sala: entram antes de _lights)
		const mat = R._mat('andar_pecasMat', null, { emissive: 0.34 });
		R._add(B.mesh('andar_mezanino', R.scene, mat, R.root));
		R._add(A.mesh('andar_nucleo', R.scene, R._mat('andar_nucleoMat', null, { emissive: 0.42 }), R.root));
		const gl = R._mat('andar_vidroMat', null, { emissive: 0.5 }); gl.alpha = 0.999; gl.disableDepthWrite = true;
		const gm = G.mesh('andar_vidro', R.scene, gl, R.root); if (gm) { R._add(gm); gm.hasVertexAlpha = true; }
		const lm = R._mat('andar_luzMat', null, { emissive: 1 }); lm.disableLighting = true;
		R._add(L.mesh('andar_luzes', R.scene, lm, R.root));
		// --- as redes de caminho (coordenadas do palco)
		const ox = o.x, oz = o.z, ux = (u) => ox + X(u);
		const parts = [
			{ seg: true, entry: true, a: [ux(c.AW / 2), oz + c.zs0, 0], b: [ux(c.AW / 2), oz + c.zs1, y], w: c.AW - 0.1 },
			{ rect: [ox + xr(0.05, c.AW - 0.05)[0], oz + c.zs1 - 0.2, ox + xr(0.05, c.AW - 0.05)[1], oz + c.zl1 - 0.05], h: y },
			{ rect: [ox + xr(-T - 0.9, 0.4)[0], oz + c.zs1 + 0.15, ox + xr(-T - 0.9, 0.4)[1], oz + c.zl1 - 0.15], h: y },
			{ rect: [ox + T + 0.02, oz + mz.z0 + 0.14, ox + W - T - 0.02, oz + D - T - 0.02], h: y },
		];
		lv.net = { name: 'mezanino', parts, block: lv.block.map((b) => ({ x0: ox + b.x0, z0: oz + b.z0, x1: ox + b.x1, z1: oz + b.z1, h: y })) };
		lv.y = y; lv.H = H;
		if (P.roof) this._roof(R, lv, c, P.roof, xr, ubox, hex);
		return lv;
	},

	// A mobília de cima, num retângulo (x0..x1, z0..z1) na altura y: o que bloqueia o caminho vai para lv.block (coordenadas da sala).
	_furnish(R, B, G, L, lv, kind, x0, z0, x1, z1, y, rng) {
		const hex = (h, a) => R.hex(h, a), blk = (a, b, cc, d) => lv.block.push({ x0: a - 0.15, z0: b - 0.15, x1: cc + 0.15, z1: d + 0.15 });
		const plant = (x, z) => { B.cyl(x, z, 0.22, y, y + 0.42, hex('#9a5236'), 10, 0.27); B.ball(x, y + 0.85, z, 0.38, 0.45, 0.38, hex('#3f7a3a'), 8); blk(x - 0.27, z - 0.27, x + 0.27, z + 0.27); };
		const table = (x, z, w, d, col) => {
			const top = hex(col);
			B.box(x - w / 2, y + 0.72, z - d / 2, x + w / 2, y + 0.77, z + d / 2, top);
			B.cyl(x, z, 0.05, y, y + 0.72, hex('#2a2624'), 8);
			B.cyl(x, z, 0.24, y, y + 0.03, hex('#2a2624'), 10);
		};
		const chair = (x, z, face, col) => {
			const cc = hex(col), sy = y + 0.46;
			B.box(x - 0.21, sy, z - 0.21, x + 0.21, sy + 0.05, z + 0.21, cc);
			for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box(x + dx * 0.18 - 0.02, y, z + dz * 0.18 - 0.02, x + dx * 0.18 + 0.02, sy, z + dz * 0.18 + 0.02, R.shade(cc, 0.6));
			if (face === 'n') B.box(x - 0.21, sy, z - 0.22, x + 0.21, y + 0.95, z - 0.18, cc); else B.box(x - 0.21, sy, z + 0.18, x + 0.21, y + 0.95, z + 0.22, cc);
		};
		const sofa = (x, z, w, col) => {
			const cc = hex(col), dk = R.shade(cc, 0.75);
			B.box(x - w / 2, y, z - 0.45, x + w / 2, y + 0.42, z + 0.45, cc);
			B.box(x - w / 2, y + 0.42, z + 0.2, x + w / 2, y + 0.92, z + 0.45, dk);
			B.box(x - w / 2, y + 0.42, z - 0.45, x - w / 2 + 0.18, y + 0.66, z + 0.45, dk); B.box(x + w / 2 - 0.18, y + 0.42, z - 0.45, x + w / 2, y + 0.66, z + 0.45, dk);
			blk(x - w / 2, z - 0.45, x + w / 2, z + 0.45);
		};
		const W = x1 - x0, mid = (z0 + z1) / 2;
		if (kind === 'dining') {
			const cols = ['#7a4a2a', '#5a3a24', '#8a5a34'], tc = ['#d8d2c4', '#6a4a30', '#c8c0b0'][Math.floor(rng() * 3)];
			const n = Math.max(1, Math.floor(W / 2.4));
			for (let i = 0; i < n; i++) {
				const x = x0 + (W * (i + 0.5)) / n;
				table(x, mid, 0.8, 0.8, tc); blk(x - 0.4, mid - 0.4, x + 0.4, mid + 0.4);
				chair(x, mid - 0.62, 's', cols[i % 3]); chair(x, mid + 0.62, 'n', cols[(i + 1) % 3]);
				blk(x - 0.22, mid - 0.84, x + 0.22, mid - 0.4); blk(x - 0.22, mid + 0.4, x + 0.22, mid + 0.84);
				L.ball(x, y + 2.05, mid, 0.09, 0.07, 0.09, hex('#ffe2a0'), 8);
				B.box(x - 0.006, y + 2.1, mid - 0.006, x + 0.006, R.H, mid + 0.006, hex('#1a1410'));
				B.cyl(x, mid, 0.26, y + 1.98, y + 2.12, hex('#2f3a34'), 12, 0.08);
			}
			plant(x0 + 0.3, z1 - 0.35); plant(x1 - 0.3, z1 - 0.35);
		} else if (kind === 'storage') {
			const box = ['#b08a58', '#a07a48', '#c09a68'];
			for (let x = x0 + 0.2; x < x1 - 0.8; x += 1.4) {
				const h = 1 + Math.floor(rng() * 3);
				for (let k = 0; k < h; k++) { const w = 0.5 + rng() * 0.15; B.box(x, y + k * 0.46, z1 - 0.7, x + w * 1.6, y + (k + 1) * 0.46 - 0.02, z1 - 0.1, hex(box[(k + Math.floor(x)) % 3])); }
				blk(x, z1 - 0.7, x + 0.95, z1 - 0.1);
			}
			for (let x = x0 + 0.6; x < x1 - 1.6; x += 3.2) {                                    // estantes de aço com caixas
				B.box(x, y, mid - 0.35, x + 1.8, y + 0.04, mid + 0.05, hex('#5a6068'));
				for (const yy of [0.5, 1.1, 1.7]) B.box(x, y + yy, mid - 0.35, x + 1.8, y + yy + 0.04, mid + 0.05, hex('#5a6068'));
				for (const dx of [0, 1.76]) B.box(x + dx, y, mid - 0.35, x + dx + 0.04, y + 1.8, mid + 0.05, hex('#3a4048'));
				for (const yy of [0.04, 0.54, 1.14]) for (let bx = x + 0.1; bx < x + 1.6; bx += 0.5) B.box(bx, y + yy, mid - 0.3, bx + 0.38, y + yy + 0.32, mid, hex(box[Math.floor(bx * 3) % 3]));
				blk(x, mid - 0.35, x + 1.8, mid + 0.05);
			}
		} else if (kind === 'office') {
			for (let x = x0 + 0.4, i = 0; x < x1 - 1.4; x += 2.8, i++) {
				B.box(x, y + 0.72, mid - 0.4, x + 1.4, y + 0.76, mid + 0.3, hex('#5a4030'));
				B.box(x, y, mid - 0.4, x + 0.06, y + 0.72, mid + 0.3, hex('#3a2a20')); B.box(x + 1.34, y, mid - 0.4, x + 1.4, y + 0.72, mid + 0.3, hex('#3a2a20'));
				B.box(x + 0.45, y + 0.76, mid + 0.05, x + 0.95, y + 1.1, mid + 0.09, hex('#1a1c20'));                    // monitor
				L.quad([x + 0.48, y + 0.79, mid + 0.045], [x + 0.92, y + 0.79, mid + 0.045], [x + 0.92, y + 1.07, mid + 0.045], [x + 0.48, y + 1.07, mid + 0.045], [0, 0, -1], null, hex('#6ab0e0'));
				chair(x + 0.7, mid - 0.75, 'n', '#2a2a30');
				blk(x, mid - 0.4, x + 1.4, mid + 0.3);
			}
			for (let x = x0 + 0.2; x < x1 - 0.5; x += 1.7) { B.box(x, y, z1 - 0.55, x + 0.5, y + 1.3, z1 - 0.05, hex('#6a7078')); blk(x, z1 - 0.55, x + 0.5, z1 - 0.05); }
			plant(x1 - 0.35, mid);
		} else if (kind === 'gym') {
			for (let x = x0 + 0.3; x < x1 - 1; x += 1.9) {                                          // esteiras e bicicletas
				B.box(x, y, mid - 0.35, x + 0.8, y + 0.2, mid + 0.9, hex('#2a2c30'));
				B.box(x + 0.05, y + 0.2, mid - 0.3, x + 0.75, y + 0.23, mid + 0.85, hex('#1a1a1c'));
				B.box(x + 0.05, y + 0.2, mid - 0.4, x + 0.1, y + 1.25, mid - 0.32, hex('#8a9098')); B.box(x + 0.7, y + 0.2, mid - 0.4, x + 0.75, y + 1.25, mid - 0.32, hex('#8a9098'));
				B.box(x + 0.05, y + 1.2, mid - 0.45, x + 0.75, y + 1.35, mid - 0.3, hex('#30343a'));
				L.quad([x + 0.25, y + 1.25, mid - 0.455], [x + 0.55, y + 1.25, mid - 0.455], [x + 0.55, y + 1.33, mid - 0.455], [x + 0.25, y + 1.33, mid - 0.455], [0, 0, -1], null, hex('#3cff8a'));
				blk(x, mid - 0.45, x + 0.8, mid + 0.9);
			}
		} else {                                                                                   // lounge (casas)
			const pal = [['#6a7a8a', '#c8b8a0'], ['#8a4a3a', '#d8c8a8'], ['#3a5a4a', '#c0b090']][Math.floor(rng() * 3)];
			B.quad([x0 + 0.4, y + 0.006, mid - 1.0], [x1 - 0.4, y + 0.006, mid - 1.0], [x1 - 0.4, y + 0.006, z1 - 0.2], [x0 + 0.4, y + 0.006, z1 - 0.2], [0, 1, 0], null, hex(pal[1]));
			sofa((x0 + x1) / 2, z1 - 0.6, Math.min(3, W * 0.4), pal[0]);
			B.box((x0 + x1) / 2 - 0.6, y, mid - 0.3, (x0 + x1) / 2 + 0.6, y + 0.4, mid + 0.25, hex('#4a3628')); blk((x0 + x1) / 2 - 0.6, mid - 0.3, (x0 + x1) / 2 + 0.6, mid + 0.25);
			if (W > 6) { sofa(x0 + 1.2, mid, 1.6, pal[0]); }
			B.box(x1 - 1.4, y, z1 - 0.4, x1 - 0.2, y + 0.7, z1 - 0.05, hex('#3a2a20')); blk(x1 - 1.4, z1 - 0.4, x1 - 0.2, z1 - 0.05);
			B.box(x1 - 1.35, y + 0.75, z1 - 0.12, x1 - 0.25, y + 1.4, z1 - 0.08, hex('#101214'));       // TV
			L.quad([x1 - 1.32, y + 0.78, z1 - 0.125], [x1 - 0.28, y + 0.78, z1 - 0.125], [x1 - 0.28, y + 1.37, z1 - 0.125], [x1 - 1.32, y + 1.37, z1 - 0.125], [0, 0, -1], null, hex('#4a78a8'));
			plant(x0 + 0.35, z1 - 0.35);
		}
	},

	// O elevador no hall do núcleo: o poço ao sul do hall, a porta de aço virada para ele, o botão e o mostrador.
	_elevator(R, A, L, lv, c, H, ubox, xr, hex) {
		const steel = hex('#a9b1b9'), frame = hex('#5a6068'), z = c.ze1;
		ubox(A, -0.02, 0, c.ze0, c.AW + 0.02, H, z, { top: hex('#cfc8bc'), side: hex('#cfc8bc'), front: hex('#cfc8bc'), back: hex('#b8b2a6') });
		const uc = c.AW / 2;
		ubox(A, uc - 0.66, 0, z, uc + 0.66, 2.32, z + 0.05, frame);
		ubox(A, uc - 0.58, 0.02, z + 0.05, uc - 0.01, 2.24, z + 0.07, steel); ubox(A, uc + 0.01, 0.02, z + 0.05, uc + 0.58, 2.24, z + 0.07, steel);
		const [b0, b1] = xr(uc + 0.8, uc + 0.9); L.box(b0, 1.05, z + 0.05, b1, 1.18, z + 0.08, hex('#ffcf4a'));      // o botão
		const [d0, d1] = xr(uc - 0.3, uc + 0.3); L.box(d0, 2.42, z + 0.05, d1, 2.6, z + 0.075, hex('#ff5a3a'));         // o mostrador
		const xo = (u) => (c.side === 'w' ? -u : R.S.W + u);
		lv.groundCall = { x: R.o.x + xo(uc), z: R.o.z + z + 0.95 };
		lv.faceIn = c.side === 'w' ? Math.PI / 2 : -Math.PI / 2;                        // (olhando para o lado da sala)
	},

	// Os sólidos do núcleo (para quem anda no chão): as paredes dele, o poço do elevador e a escada a partir de onde ela passa de ~1 m.
	_coreObs(R, c, H, y) {
		const W = R.S.W, ox = R.o.x, oz = R.o.z, T = R.S.T, xr = (u0, u1) => { const a = c.side === 'w' ? -u0 : W + u0, b = c.side === 'w' ? -u1 : W + u1; return [Math.min(a, b), Math.max(a, b)]; };
		const box = (u0, z0, u1, z1, h) => { const [a, b] = xr(u0, u1); return { x0: ox + a, z0: oz + z0, x1: ox + b, z1: oz + z1, h, wall: 1 }; };
		const out = [box(c.AW, c.zc0 - 0.2, c.AW + 0.25, c.zc1 + 0.2, H), box(-T, c.zc0 - 0.25, c.AW + 0.25, c.zc0, H), box(-T, c.zc1, c.AW + 0.25, c.zc1 + 0.25, H)];
		const k = 1.0 / y;                                                                   // (a escada só barra onde já passa de 1 m)
		out.push(box(0, c.zs0 + (c.zs1 - c.zs0) * k, c.AW, c.zl1, y));
		if (c.elev) out.push(box(-0.02, c.ze0, c.AW + 0.02, c.ze1, H));
		return out;
	},

	// Os sólidos da sala com a parede do núcleo aberta na porta (a parede vira duas) e os sólidos novos.
	obstacles(R, list) {
		const lv = R.levels, c = R.lv && R.lv.core;
		if (!lv || !c) return list;
		const W = R.S.W, T = R.S.T, ox = R.o.x, oz = R.o.z, wx0 = ox + (c.side === 'w' ? 0 : W - T), wx1 = ox + (c.side === 'w' ? T : W);
		const out = [], d0 = oz + c.zd - 0.8, d1 = oz + c.zd + 0.8;
		for (const q of list) {
			if (q.wall && Math.abs(q.x0 - wx0) < 0.05 && Math.abs(q.x1 - wx1) < 0.05 && q.z0 < d0 && q.z1 > d1) {
				out.push(Object.assign({}, q, { z1: d0 }), Object.assign({}, q, { z0: d1 }));
				continue;
			}
			out.push(q);
		}
		for (const q of lv.obs) out.push(q.wall ? q : { x0: ox + q.x0, z0: oz + q.z0, x1: ox + q.x1, z1: oz + q.z1, h: q.h });
		return out;
	},

	// ---------------------------------------------------------------- o terraço
	_roof(R, lv, c, P, xr, ubox, hex) {
		const S = R.S, W = S.W, D = S.D, H = R.H, y = P.y, root = new BABYLON.TransformNode('terraco', R.scene);
		root.parent = R.root;
		const [ca, cb] = xr(-S.T, c.AW + 0.25), x0 = Math.min(0, ca), x1 = Math.max(W, cb);
		const B = new I3Batch(), Lg = new I3Batch(), Wt = new I3Batch(), rng = lv.rng;
		const deck = P.kind === 'pool' ? hex('#c8bca8') : hex('#8a6a4a'), conc = hex('#9a958c'), wall = hex('#c8c0b2');
		B.box(x0, H, 0, x1, y, D, { top: deck, side: conc, front: conc, back: conc });
		for (let x = x0 + 0.4; x < x1; x += 0.4) B.box(x - 0.006, y, 0.2, x + 0.006, y + 0.004, D - 0.2, R.shade(deck, 0.82));       // tábuas / juntas
		const ph = 1.05, pt = 0.25;
		B.box(x0, y, 0, x1, y + ph, pt, wall); B.box(x0, y, D - pt, x1, y + ph, D, wall); B.box(x0, y, pt, x0 + pt, y + ph, D - pt, wall); B.box(x1 - pt, y, pt, x1, y + ph, D - pt, wall);
		for (const [a, b, cc, d] of [[x0, 0, x1, pt], [x0, D - pt, x1, D], [x0, 0, x0 + pt, D], [x1 - pt, 0, x1, D]]) B.box(a - 0.03, y + ph, b - 0.03, cc + 0.03, y + ph + 0.05, d + 0.03, hex('#e2dccf'));
		// a casa de máquinas do elevador, com a porta
		const uc = c.AW / 2;
		ubox(B, -0.05, y, c.ze0 - 0.05, c.AW + 0.1, y + 2.75, c.ze1 + 0.05, { top: hex('#8a8680'), side: wall, front: wall, back: wall });
		ubox(B, uc - 0.66, y, c.ze1 + 0.05, uc + 0.66, y + 2.32, c.ze1 + 0.1, hex('#5a6068'));
		ubox(B, uc - 0.58, y + 0.02, c.ze1 + 0.1, uc + 0.58, y + 2.24, c.ze1 + 0.12, hex('#a9b1b9'));
		{ const [a, b] = xr(uc - 0.3, uc + 0.3); Lg.box(a, y + 2.42, c.ze1 + 0.05, b, y + 2.6, c.ze1 + 0.08, hex('#ff5a3a')); }
		const [h0, h1] = xr(-0.05, c.AW + 0.1), block = [{ x0: h0, z0: c.ze0 - 0.05, x1: h1, z1: c.ze1 + 0.12 }];
		lv.roofObs = [{ x0: R.o.x + h0, z0: R.o.z + c.ze0 - 0.05, x1: R.o.x + h1, z1: R.o.z + c.ze1 + 0.12, h: y + 2.75, wall: 1 }];      // (a câmera não entra na casa de máquinas)
		const blk = (a, b, cc, d) => block.push({ x0: a - 0.15, z0: b - 0.15, x1: cc + 0.15, z1: d + 0.15 });
		const xo = (u) => (c.side === 'w' ? -u : W + u);
		lv.roofCall = { x: R.o.x + xo(uc), z: R.o.z + c.ze1 + 1.1 };
		// floreiras junto do guarda-corpo
		for (let x = x0 + 1.2; x < x1 - 1; x += 3.1) {
			B.box(x - 0.55, y, D - pt - 0.5, x + 0.55, y + 0.5, D - pt, hex('#6a5a4a'));
			for (let k = 0; k < 3; k++) B.ball(x - 0.35 + k * 0.35, y + 0.68, D - pt - 0.25, 0.26, 0.3, 0.22, hex(['#3f7a3a', '#4a8a3e', '#356a32'][k]), 7);
			blk(x - 0.55, D - pt - 0.5, x + 0.55, D - pt);
		}
		const umbrella = (x, z, col) => {
			B.cyl(x, z, 0.03, y, y + 2.3, hex('#d8d8d0'), 6);
			const cc = hex(col);
			for (let s = 0; s < 8; s++) { const a0 = (s / 8) * Math.PI * 2, a1 = ((s + 1) / 8) * Math.PI * 2; B.quad([x, y + 2.45, z], [x, y + 2.45, z], [x + Math.cos(a1) * 1.3, y + 2.1, z + Math.sin(a1) * 1.3], [x + Math.cos(a0) * 1.3, y + 2.1, z + Math.sin(a0) * 1.3], [0, 1, 0], null, s & 1 ? cc : R.shade(cc, 0.85)); }
		};
		const table = (x, z) => {
			B.box(x - 0.45, y + 0.72, z - 0.45, x + 0.45, y + 0.76, z + 0.45, hex('#e8e4dc'));
			B.cyl(x, z, 0.04, y, y + 0.72, hex('#3a3a3a'), 6);
			for (const [dx, dz] of [[-0.7, 0], [0.7, 0], [0, -0.7], [0, 0.7]]) { B.box(x + dx - 0.2, y + 0.44, z + dz - 0.2, x + dx + 0.2, y + 0.49, z + dz + 0.2, hex('#2a2a2a')); B.cyl(x + dx, z + dz, 0.03, y, y + 0.44, hex('#2a2a2a'), 5); }
			blk(x - 0.9, z - 0.9, x + 0.9, z + 0.9);
		};
		const lounger = (x, z) => { B.box(x - 0.33, y + 0.25, z - 0.95, x + 0.33, y + 0.36, z + 0.95, hex('#f0ece4')); B.box(x - 0.33, y + 0.36, z + 0.55, x + 0.33, y + 0.8, z + 0.95, hex('#e4ded2')); B.box(x - 0.3, y, z - 0.9, x + 0.3, y + 0.25, z + 0.9, hex('#8a6a4a')); blk(x - 0.33, z - 0.95, x + 0.33, z + 0.95); };
		const zx0 = Math.max(x0 + 1, c.side === 'w' ? 1 : 1), zx1 = Math.min(x1 - 1, W - 1);
		const fx0 = c.side === 'w' ? Math.max(zx0, 1.2) : zx0, fx1 = c.side === 'e' ? Math.min(zx1, W - 1.2) : zx1;
		if (P.kind === 'pool') {
			const px0 = W * 0.38, px1 = W - 1.4, pz0 = 1.6, pz1 = Math.min(D - 2.4, 6.4);
			B.box(px0 - 0.25, y, pz0 - 0.25, px1 + 0.25, y + 0.12, pz1 + 0.25, hex('#f2efe8'));
			Wt.quad([px0, y + 0.1, pz0], [px1, y + 0.1, pz0], [px1, y + 0.1, pz1], [px0, y + 0.1, pz1], [0, 1, 0], [0, 0, (px1 - px0) / 2, 0, (px1 - px0) / 2, (pz1 - pz0) / 2, 0, (pz1 - pz0) / 2], hex('#3ab4d8'));
			block.push({ x0: px0 - 0.3, z0: pz0 - 0.3, x1: px1 + 0.3, z1: pz1 + 0.3 });
			for (let x = px0 + 0.4; x < px1 - 0.4; x += 1.2) lounger(x, pz1 + 1.5);
			umbrella(fx0 + 2, 3, '#e8e2d4'); table(fx0 + 2, 3);
		} else if (P.kind === 'bar') {
			const bx0 = fx0 + 1, bx1 = Math.min(fx1, bx0 + 4.5), bz = D - 2.6;
			B.box(bx0, y, bz, bx1, y + 1.05, bz + 0.6, hex('#5a3a24')); B.box(bx0 - 0.05, y + 1.05, bz - 0.05, bx1 + 0.05, y + 1.1, bz + 0.65, hex('#2a2a2a'));
			blk(bx0, bz, bx1, bz + 0.6);
			for (let x = bx0 + 0.4; x < bx1; x += 0.8) { B.cyl(x, bz - 0.5, 0.18, y + 0.72, y + 0.78, hex('#b8382c'), 10); B.cyl(x, bz - 0.5, 0.03, y, y + 0.72, hex('#9aa0a8'), 6); }
			for (let x = fx0 + 1.6, i = 0; x < fx1 - 1; x += 3.6, i++) { umbrella(x, 3.2, ['#d84a3a', '#2a8a6a', '#e8b83a'][i % 3]); table(x, 3.2); }
		} else {
			const cols = P.kind === 'lounge' ? ['#e8e2d4', '#6a7a8a'] : ['#d84a3a', '#2a6a8a', '#e8b83a', '#3a8a4a'];
			for (let x = fx0 + 1.4, i = 0; x < fx1 - 1; x += 3.4, i++) for (const z of [3, Math.min(D - 3.4, 7)]) { umbrella(x, z, cols[(i + (z > 4 ? 1 : 0)) % cols.length]); table(x, z); }
		}
		// varal de luzes entre postes nos cantos
		const posts = [[x0 + 0.5, 0.5], [x1 - 0.5, 0.5], [x1 - 0.5, D - 0.5], [x0 + 0.5, D - 0.5]];
		for (const [px, pz] of posts) B.cyl(px, pz, 0.04, y, y + 3.2, hex('#3a3a3a'), 6);
		for (let i = 0; i < 4; i++) {
			const [ax, az] = posts[i], [bx, bz] = posts[(i + 1) % 4], n = Math.max(6, Math.round(Math.hypot(bx - ax, bz - az) / 0.9));
			for (let k = 1; k < n; k++) { const t = k / n, sag = Math.sin(t * Math.PI) * 0.55; Lg.ball(ax + (bx - ax) * t, y + 3.1 - sag, az + (bz - az) * t, 0.06, 0.07, 0.06, hex(k % 3 ? '#ffd890' : '#ffb060'), 6); }
		}
		// as malhas: sem as luzes da sala — a cor do horário (update)
		const mk = (b, name, emissive, extra) => {
			if (b.empty) return null;
			const m = new BABYLON.StandardMaterial(name + 'Mat', R.scene);
			m.disableLighting = true; m.emissiveColor = new BABYLON.Color3(emissive, emissive, emissive); m.diffuseColor = BABYLON.Color3.Black(); m.specularColor = BABYLON.Color3.Black(); m.backFaceCulling = false;
			if (extra) extra(m);
			R.mats.push(m);
			const mesh = b.mesh(name, R.scene, m, root); R.meshes.push(mesh); mesh.renderingGroupId = 0;
			return { m, mesh };
		};
		lv.roofMats.push(mk(B, 'terraco_pecas', 1));
		lv.roofGlow = mk(Lg, 'terraco_luzes', 1);
		lv.roofWater = mk(Wt, 'terraco_agua', 1);
		this._panorama(R, lv, root, (x0 + x1) / 2, D / 2, y);
		root.setEnabled(false);
		lv.roofNode = root; lv.roofY = y;
		const ox = R.o.x, oz = R.o.z, m = pt + 0.05;
		lv.roofNet = { name: 'terraco', parts: [{ rect: [ox + x0 + m, oz + m, ox + x1 - m, oz + D - m], h: y }], block: block.map((b) => ({ x0: ox + b.x0, z0: oz + b.z0, x1: ox + b.x1, z1: oz + b.z1, h: y })) };
	},

	// A CIDADE EM VOLTA do terraço: o céu (uma cúpula na cor do horário) e um anel de prédios recortados contra ele, com as janelas que
	// acendem à noite (uma segunda camada, aditiva).
	_panorama(R, lv, root, cx, cz, y) {
		const TW = 2048, TH = 256, base = document.createElement('canvas'), win = document.createElement('canvas');
		base.width = win.width = TW; base.height = win.height = TH;
		const g = base.getContext('2d'), w = win.getContext('2d'), rng = Pixel.rng(R.S.seed * 3 + 77);
		g.clearRect(0, 0, TW, TH); w.clearRect(0, 0, TW, TH);
		for (const [layer, hMin, hMax, col, a] of [[0, 60, 150, '#5a6270', 0.75], [1, 40, 120, '#353b46', 1]]) {
			let x = 0;
			while (x < TW) {
				const bw = 26 + rng() * 70, bh = hMin + rng() * (hMax - hMin), top = TH - bh;
				g.globalAlpha = a; g.fillStyle = col; g.fillRect(x, top, bw + 1, bh);
				if (rng() < 0.2) g.fillRect(x + bw * 0.4, top - 14, 3, 14);                       // antena
				if (layer === 1) for (let wy = top + 6; wy < TH - 6; wy += 9) for (let wx = x + 4; wx < x + bw - 5; wx += 8) if (rng() < 0.38) { w.fillStyle = rng() < 0.8 ? '#ffd890' : '#bfe0ff'; w.fillRect(wx, wy, 4, 5); }
				x += bw + (rng() < 0.3 ? 6 + rng() * 20 : 0);
			}
		}
		g.globalAlpha = 1;
		const mk = (cv, name, add) => {
			const t = R._tex(name + 'Tex', cv, true); t.hasAlpha = true; t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
			const m = new BABYLON.StandardMaterial(name + 'Mat', R.scene);
			m.disableLighting = true; m.diffuseTexture = t; m.useAlphaFromDiffuseTexture = true; m.emissiveColor = new BABYLON.Color3(1, 1, 1); m.diffuseColor = BABYLON.Color3.Black();
			m.specularColor = BABYLON.Color3.Black(); m.backFaceCulling = false; m.fogEnabled = false;      // (a névoa de distância apagava a cidade)
			if (add) { m.alphaMode = BABYLON.Engine.ALPHA_ADD; m.disableDepthWrite = true; m.emissiveTexture = t; }
			else m.emissiveTexture = t;
			R.mats.push(m);
			const cyl = BABYLON.MeshBuilder.CreateCylinder(name, { height: 46, diameter: 150, tessellation: 48, cap: BABYLON.Mesh.NO_CAP, sideOrientation: BABYLON.Mesh.DOUBLESIDE }, R.scene);
			cyl.parent = root; cyl.position.set(cx, y - 14 + 23, cz); cyl.material = m; cyl.isPickable = false; cyl.alphaIndex = add ? 3 : 2;
			cyl.computeWorldMatrix(true); cyl.refreshBoundingInfo();                  // (o volume já no palco: Interiors._unloadCity não o toma pela cidade)
			R.meshes.push(cyl);
			return m;
		};
		const sky = BABYLON.MeshBuilder.CreateSphere('terraco_ceu', { diameter: 180, segments: 12, sideOrientation: BABYLON.Mesh.BACKSIDE }, R.scene);
		const sm = new BABYLON.StandardMaterial('terraco_ceuMat', R.scene);
		sm.disableLighting = true; sm.fogEnabled = false; sm.diffuseColor = BABYLON.Color3.Black(); sm.specularColor = BABYLON.Color3.Black(); sm.emissiveColor = new BABYLON.Color3(0.5, 0.65, 0.85);
		R.mats.push(sm); sky.material = sm; sky.parent = root; sky.position.set(cx, y, cz); sky.isPickable = false; R.meshes.push(sky);
		sky.computeWorldMatrix(true); sky.refreshBoundingInfo();
		lv.sky = sm;
		lv.city = mk(base, 'terraco_cidade', false);
		lv.lights = mk(win, 'terraco_janelas', true);
	},

	// ---------------------------------------------------------------- estado
	enter(lv) {
		if (!lv || typeof Walkways === 'undefined') return;
		this.leave(lv);
		Walkways.add(lv.net);
		if (lv.roofNet) Walkways.add(lv.roofNet);
	},
	leave(lv) {
		if (!lv || typeof Walkways === 'undefined') return;
		Walkways.nets = Walkways.nets.filter((n) => n !== lv.net && n !== lv.roofNet);
	},
	setRoof(R, on) {
		const lv = R && R.levels;
		if (!lv || !lv.roofNode) return;
		lv.onRoof = !!on;
		lv.roofNode.setEnabled(!!on);
		if (typeof Interiors !== 'undefined' && Interiors.active && Interiors.active.room.i3d === R && lv.roofObs) {      // (os sólidos de lá de cima, só enquanto se está lá)
			Interiors.obstacles = Interiors.obstacles.filter((q) => !lv.roofObs.includes(q));
			if (on) Interiors.obstacles.push(...lv.roofObs);
		}
	},
	update(R, cam, dt) {
		const lv = R.levels;
		if (!lv || !lv.onRoof) return;
		const t = typeof SpriteMaterial !== 'undefined' ? SpriteMaterial.sharedTint() : { r: 1, g: 1, b: 1 };
		const k = Math.max(0.1, Math.min(1, 0.3 * t.r + 0.59 * t.g + 0.11 * t.b)), night = Math.max(0, Math.min(1, (0.75 - k) / 0.5));
		for (const e of lv.roofMats) if (e) e.m.emissiveColor.set(0.2 + 0.8 * k * t.r, 0.2 + 0.8 * k * t.g, 0.22 + 0.8 * k * t.b);
		if (lv.roofWater) { const m = lv.roofWater.m; m.emissiveColor.set(0.25 + 0.6 * k, 0.3 + 0.6 * k, 0.35 + 0.6 * k); }
		if (lv.roofGlow) lv.roofGlow.m.emissiveColor.set(0.4 + 0.6 * night, 0.4 + 0.6 * night, 0.4 + 0.6 * night);
		if (lv.sky) lv.sky.emissiveColor.set(0.03 + 0.55 * k * k, 0.05 + 0.68 * k * k, 0.12 + 0.8 * k * k);
		if (lv.city) lv.city.emissiveColor.set(0.15 + 0.7 * k, 0.17 + 0.7 * k, 0.2 + 0.7 * k);
		if (lv.lights) lv.lights.alpha = night;
	},
};
