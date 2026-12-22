// ============================================================================
// FarProxy — O MAPA INTEIRO VISTO DE LONGE (a camada LONGA do voo, lod/AirLod.js): o relevo do mundo numa grade grossa (16 m, cor do
// bioma, o asfalto da cidade), as quadras (calçada, parque, mata, praia) e cada prédio como uma CAIXA (a cor da tinta dele nas
// paredes, a do telhado em cima, a luz do sol já assada por face). Pedaços de 512 m — a mesma grade das malhas da cidade
// (Config.world.meshChunk): o frustum descarta os de fora e os pedaços inteiramente perto (onde o detalhe está à mostra) ficam
// desligados. Um material só (StandardMaterial com cor por vértice: a luz do sol e do céu e a névoa da cena, como o resto do mundo).
//   • Fica ESCONDIDO DENTRO do detalhe: o chão 2,6 m abaixo do chão de verdade, a caixa do prédio 0,6 m para dentro das paredes e
//     0,5 m abaixo do telhado — onde o detalhe ainda está à mostra ele cobre a caixa (sem z-fighting), onde o detalhe saiu (longe),
//     a caixa aparece. A troca não precisa de máscara nem de sincronia quadro a quadro com o recorte do detalhe.
//   • Montado em FATIAS (gerador com orçamento de ms por quadro) só na primeira vez que a câmera sobe: a carga do jogo não paga.
//   • À noite as paredes das caixas ganham JANELAS ACESAS (lod/CityLights.js — o plugin FarWindows): a cidade inteira acesa no voo.
//   • De dia, a FACHADA DE LONGE (plugin FarFacade, `?fachadaLonge=0` desliga): cada parede tem a grade de janelas DO PRÓPRIO prédio
//     (a baia, o andar de 3 m, o vão da janela e a cor do vidro do estilo dele em Walls3D — a mesma grade das paredes de perto), a
//     linha da laje, o térreo mais escuro e a sombra de contato no pé. Sem textura e sem vértice a mais: um vec4 por vértice (ffA) e
//     um FILTRO DE CAIXA ANALÍTICO no shader — a janela é a integral exata do trem de pulsos sobre a pegada do pixel (um pouco
//     alargada: o leve desfoque). De perto, a janela nítida; longe, ela se funde na média (vidro × área + parede) sem cintilar.
// Ciclo de vida: start(scene) · pump(ms) até `ready` · show(eye, R) por avaliação · hideAll() · dispose().
// ============================================================================

class FarProxy {
	static STEP = 16;                 // m: lado da célula do relevo grosso
	static SINK = 2.6;                // m: o chão de longe fica abaixo do de verdade (o de verdade cobre onde existe)
	static INSET = 0.6;               // m: a caixa do prédio entra para dentro das paredes
	static BIOME = null;              // cor por bioma (WorldMap.B), preenchida em _colors()
	static BLUR = 1.5;                // pegada do pixel × isto: o leve desfoque das janelas de longe (1 = só o antisserrilhado)
	static get facade() { return !(typeof location !== 'undefined' && /[?&]fachadaLonge=0\b/.test(location.search)); }

	constructor(scene) {
		this.scene = scene;
		this.ready = false;
		this.chunks = [];                                  // { mesh, x0, z0, x1, z1, on }
		this.stats = { chunks: 0, tris: 0, ms: 0, buildings: 0 };
		this._job = null;
		this.mat = null;
	}

	// Começa a montar (não monta nada ainda: pump(ms) faz o trabalho em fatias).
	start() {
		if (this._job || this.ready) return;
		this._colors();
		const mat = this.mat = new BABYLON.StandardMaterial('farProxy', this.scene);
		mat.diffuseColor = BABYLON.Color3.White();
		mat.specularColor = BABYLON.Color3.Black();
		mat.emissiveColor = new BABYLON.Color3(0.06, 0.06, 0.07);
		mat.backFaceCulling = false;                       // (caixas fechadas e chão de um lado só: a profundidade resolve, e as normais são as de fora)
		if (FarProxy.facade) new (FarProxy._fcls || (FarProxy._fcls = FarProxy._facadeClass()))(mat);      // (de dia, as janelas de cada prédio)
		if (typeof CityLights !== 'undefined') CityLights.windows(mat);      // (à noite, as janelas acesas nas paredes das caixas)
		this._job = this._build();
	}

	// Trabalha até `ms` neste quadro. true quando terminou.
	pump(ms) {
		if (this.ready) return true;
		if (!this._job) return false;
		const t0 = performance.now();
		for (;;) {
			const r = this._job.next();
			if (r.done) { this._job = null; this.ready = true; this.stats.ms += performance.now() - t0; console.log(`[LONGE] mapa de longe: ${this.stats.chunks} pedaços, ${this.stats.buildings} prédios, ${Math.round(this.stats.tris / 1000)} mil triângulos em ${this.stats.ms.toFixed(0)} ms`); return true; }
			if (performance.now() - t0 >= ms) { this.stats.ms += performance.now() - t0; return false; }
		}
	}

	// Liga os pedaços que têm alguma parte além de `R` do olho (lá o detalhe saiu); os que ficam inteiros dentro, desliga. Histerese de 8%.
	// covered(c) (opcional): o chão de verdade já está todo montado ali — sem isso o pedaço fica à mostra mesmo perto (sem buraco).
	show(eye, R, covered = null) {
		for (const c of this.chunks) {
			const fx = Math.max(Math.abs(eye.x - c.x0), Math.abs(eye.x - c.x1)), fz = Math.max(Math.abs(eye.z - c.z0), Math.abs(eye.z - c.z1));
			const far = Math.sqrt(fx * fx + fz * fz + eye.y * eye.y);                    // (o canto mais longe do pedaço)
			const want = (c.on ? far > R * 0.92 : far > R) || (covered !== null && !covered(c));
			if (want !== c.on) { c.on = want; c.mesh.setEnabled(want); }
		}
	}
	hideAll() { for (const c of this.chunks) if (c.on) { c.on = false; c.mesh.setEnabled(false); } }
	get shown() { let n = 0; for (const c of this.chunks) if (c.on) n++; return n; }

	dispose() {
		for (const c of this.chunks) c.mesh.dispose();
		this.chunks.length = 0;
		if (this.mat) { this.mat.dispose(); this.mat = null; }
		this.ready = false; this._job = null;
	}

	// ---------------------------------------------------------------- montagem
	_colors() {
		if (FarProxy.BIOME) return;
		const B = WorldMap.B, T = FarProxy.BIOME = [];
		T[B.SEA] = [0.2, 0.32, 0.4]; T[B.SAND] = [0.84, 0.78, 0.6]; T[B.GRASS] = [0.4, 0.56, 0.26]; T[B.FOREST] = [0.19, 0.34, 0.16];
		T[B.ROCK] = [0.5, 0.48, 0.45]; T[B.FAVELA] = [0.55, 0.42, 0.31];
		T[B.SCRUB] = [0.5, 0.51, 0.3]; T[B.CITY] = [0.31, 0.32, 0.34]; T[B.RESORT] = [0.44, 0.58, 0.3];
	}
	static roofColor(kind) {
		switch (kind) {
			case 'tile': return [0.66, 0.36, 0.24];
			case 'shingle': return [0.42, 0.3, 0.25];
			case 'zinc': case 'metal': return [0.6, 0.62, 0.64];
			case 'tarp': return [0.25, 0.42, 0.62];
			case 'tar': return [0.24, 0.24, 0.25];
			case 'garden': return [0.36, 0.5, 0.27];
			default: return [0.66, 0.64, 0.6];                                       // laje, concreto, slab
		}
	}
	static groundColor(blk) {
		if (blk.district === 'favela') return [0.55, 0.43, 0.32];
		if (!blk.open) return blk.ground === 'grass' ? [0.44, 0.52, 0.33] : [0.6, 0.59, 0.56];      // (calçada e gramado | calçada e pátio)
		const g = String(blk.ground || '');
		if (/praia|areia|sand/.test(g)) return [0.86, 0.79, 0.6];
		if (/mata|forest|bosque/.test(g)) return [0.2, 0.36, 0.17];
		if (/terra|earth|dirt/.test(g)) return [0.55, 0.43, 0.31];
		return [0.38, 0.55, 0.25];                                                   // parque, gramado
	}

	// O trabalho em fatias: um pedaço de 512 m por passo (o relevo, as quadras e os prédios dele).
	*_build() {
		const W = Config.world, C = W.meshChunk || 512, off = W.meshChunkOffset || 0;
		const i0 = Math.floor((W.minX + off) / C), i1 = Math.floor((W.maxX + off) / C), j0 = Math.floor((W.minZ + off) / C), j1 = Math.floor((W.maxZ + off) / C);
		// quadras e lotes por pedaço (uma passada só)
		const blocks = new Map(), key = (i, j) => i * 1000 + j;
		for (const blk of CityGrid.blocks.concat(CityGrid.extraBlocks || [])) {
			const s = blk.slab, cx = (s[0] + s[2]) / 2, cz = (s[1] + s[3]) / 2, k = key(Math.floor((cx + off) / C), Math.floor((cz + off) / C));
			let a = blocks.get(k); if (!a) blocks.set(k, a = []); a.push(blk);
		}
		yield;
		for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
			const x0 = Math.max(W.minX, i * C - off), x1 = Math.min(W.maxX, (i + 1) * C - off), z0 = Math.max(W.minZ, j * C - off), z1 = Math.min(W.maxZ, (j + 1) * C - off);
			if (x1 - x0 < 1 || z1 - z0 < 1) continue;
			const g = { P: [], N: [], C: [], I: [], F: [] };
			this._terrain(g, x0, z0, x1, z1);
			yield;
			let n = 0;
			for (const blk of blocks.get(key(i, j)) || []) { this._block(g, blk); if (++n % 24 === 0) yield; }
			if (!g.I.length) { yield; continue; }
			const mesh = new BABYLON.Mesh(`farProxy_${i}_${j}`, this.scene), vd = new BABYLON.VertexData();
			vd.positions = g.P; vd.normals = g.N; vd.colors = g.C; vd.indices = g.P.length / 3 > 65535 ? new Uint32Array(g.I) : g.I;
			vd.applyToMesh(mesh, false);
			if (FarProxy.facade) mesh.setVerticesData('ffA', new Float32Array(g.F), false, 4);
			mesh.material = this.mat;
			mesh.isPickable = false;
			mesh.receiveShadows = false;
			mesh.freezeWorldMatrix();
			mesh.doNotSyncBoundingInfo = true;
			mesh.setEnabled(false);
			this.chunks.push({ mesh, x0, z0, x1, z1, on: false });
			this.stats.chunks++; this.stats.tris += g.I.length / 3;
			yield;
		}
	}

	// O chão grosso: uma grade de STEP m com a altura do relevo (menos SINK), a cor do bioma e a normal do relevo (a luz do sol na encosta).
	_terrain(g, x0, z0, x1, z1) {
		const S = FarProxy.STEP, M = WorldMap, W = Config.world, B = M.B, T = FarProxy.BIOME, sink = FarProxy.SINK;
		const nx = Math.ceil((x1 - x0) / S), nz = Math.ceil((z1 - z0) / S), base = g.P.length / 3;
		const bio = (x, z) => {
			const ci = Math.max(0, Math.min(M.nx - 1, Math.floor((x - W.minX) / W.cell))), cj = Math.max(0, Math.min(M.nz - 1, Math.floor((z - W.minZ) / W.cell)));
			return M.biome[cj * M.nx + ci];
		};
		const R = (x, z) => (typeof Relief !== 'undefined' ? Relief.at(x, z) : 0), low = FarProxy.lowGrid(x0, z0, x1, z1, S);
		for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) {
			const x = Math.min(x1, x0 + a * S), z = Math.min(z1, z0 + b * S), h = low[b * (nx + 1) + a];
			const hx = R(x + 4, z) - R(x - 4, z), hz = R(x, z + 4) - R(x, z - 4), nl = Math.hypot(hx, 8, hz);
			const c = Suburbios.zoneAt(x, z) && !Lagoa.zone(x, z, 0) ? T[B.CITY] : T[bio(x, z)] || T[B.GRASS];      // (nos bairros, o que sobra entre as quadras é rua)
			g.P.push(x, h - sink, z); g.N.push(-hx / nl, 8 / nl, -hz / nl); g.C.push(c[0], c[1], c[2], 1); g.F.push(0, 0, 0, 0);
		}
		const row = nx + 1;
		for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) {
			const xm = x0 + (a + 0.5) * S, zm = z0 + (b + 0.5) * S;
			if (bio(xm, zm) === B.SEA && bio(xm - S * 0.4, zm - S * 0.4) === B.SEA && bio(xm + S * 0.4, zm + S * 0.4) === B.SEA) continue;     // (mar: o plano d'água desenha)
			const v = base + b * row + a;
			g.I.push(v, v + row, v + 1, v + 1, v + row, v + row + 1);
		}
	}

	// Uma quadra: o chão dela (calçada, parque, praia) um pouco acima do chão grosso e cada prédio como caixa.
	_block(g, blk) {
		const s = blk.slab, R = (x, z) => (typeof Relief !== 'undefined' ? Relief.at(x, z) : 0), sink = FarProxy.SINK - 0.35, gc = FarProxy.groundColor(blk);
		// (a laje segue o relevo em células de até STEP/2 m, cada canto no MÍNIMO do relevo das células vizinhas: numa encosta ela nunca
		// fica acima do chão de verdade — antes, um quadrilátero só, ligando os quatro cantos, furava o morro e engolia quem andava ali)
		// (quadra plana — quase todas na cidade — fica num quadrilátero só: o relevo nos cantos e no meio quase igual)
		const hs = [R(s[0], s[1]), R(s[2], s[1]), R(s[2], s[3]), R(s[0], s[3]), R((s[0] + s[2]) / 2, (s[1] + s[3]) / 2)], flat = Math.max(...hs) - Math.min(...hs) < 0.3;
		const S = FarProxy.STEP / 2, nx = flat ? 1 : Math.max(1, Math.ceil((s[2] - s[0]) / S)), nz = flat ? 1 : Math.max(1, Math.ceil((s[3] - s[1]) / S));
		const row = nx + 1, base = g.P.length / 3;
		if (blk.poly && flat) {                                                      // (contorno de verdade: a caixa dele cobriria a rua)
			for (const [x, z] of blk.poly) { g.P.push(x, R(x, z) - sink, z); g.N.push(0, 1, 0); g.C.push(gc[0], gc[1], gc[2], 1); g.F.push(0, 0, 0, 0); }
			for (const [a, b, c] of CityGrid.triangulate(blk.poly)) g.I.push(base + a, base + c, base + b);
		}
		const low = blk.poly && flat ? null : FarProxy.lowGrid(s[0], s[1], s[2], s[3], (s[2] - s[0]) / nx, (s[3] - s[1]) / nz);
		if (low) for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) {
			g.P.push(s[0] + (s[2] - s[0]) * a / nx, low[b * row + a] - sink, s[1] + (s[3] - s[1]) * b / nz); g.N.push(0, 1, 0); g.C.push(gc[0], gc[1], gc[2], 1); g.F.push(0, 0, 0, 0);
		}
		if (low) for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) { if (blk.poly && nx * nz > 1 && !RoadPlan.inPoly(blk.poly, s[0] + (s[2] - s[0]) * (a + 0.5) / nx, s[1] + (s[3] - s[1]) * (b + 0.5) / nz)) continue; const v = base + b * row + a; g.I.push(v, v + row, v + 1, v + 1, v + row, v + row + 1); }
		if (blk.open) return;
		for (const lot of blk.lots || []) {
			if (lot.safehouse || !lot.height) continue;
			const A = WorldBuilder.lotAnchor(lot), I = FarProxy.INSET, X0 = lot.x0 + I, X1 = lot.x1 - I, Z0 = lot.z0 + I, Z1 = lot.z1 - I;
			if (X1 - X0 < 0.5 || Z1 - Z0 < 0.5) continue;
			const base = A ? A.h : R((X0 + X1) / 2, (Z0 + Z1) / 2), top = base + lot.height - 0.5, bot = Math.min(R(X0, Z0), R(X1, Z1), R(X0, Z1), R(X1, Z0)) - FarProxy.SINK;
			const w3 = typeof Walls3D !== 'undefined' && Walls3D.on, wc = w3 ? Walls3D.colorOf(lot) : [0.78, 0.76, 0.72], rc = FarProxy.roofColor(lot.roof);
			const sh = (k) => [wc[0] * k, wc[1] * k, wc[2] * k], fa = FarProxy._facadeOf(lot, w3, base);
			const rv = 0.93 + 0.14 * FarProxy._h(lot.x0, lot.z1);                     // (o telhado de cada prédio num tom: a laje velha, a nova)
			this._quad(g, [[X0, top, Z0], [X1, top, Z0], [X1, top, Z1], [X0, top, Z1]], [0, 1, 0], [rc[0] * rv, rc[1] * rv, rc[2] * rv]);     // telhado
			this._quad(g, [[X0, bot, Z0], [X1, bot, Z0], [X1, top, Z0], [X0, top, Z0]], [0, 0, -1], sh(0.86), fa && fa.s);       // sul
			this._quad(g, [[X1, bot, Z1], [X0, bot, Z1], [X0, top, Z1], [X1, top, Z1]], [0, 0, 1], sh(0.96), fa && fa.n);        // norte
			this._quad(g, [[X0, bot, Z1], [X0, bot, Z0], [X0, top, Z0], [X0, top, Z1]], [-1, 0, 0], sh(0.9), fa && fa.w);        // oeste
			this._quad(g, [[X1, bot, Z0], [X1, bot, Z1], [X1, top, Z1], [X1, top, Z0]], [1, 0, 0], sh(0.8), fa && fa.e);         // leste
			this.stats.buildings++;
		}
	}

	// Quadro com 4 cantos (sentido anti-horário visto de fora), a normal e a cor.
	// Alturas dos vértices de uma grade (passo sx × sz, de x0,z0 a x1,z1) no MÍNIMO do relevo das células que tocam o vértice (amostrado a
	// cada ~4 m). Um plano entre vértices assim fica sempre abaixo do relevo da célula: o chão grosso nunca aparece por cima do de verdade.
	static lowGrid(x0, z0, x1, z1, sx, sz = sx) {
		const R = (x, z) => (typeof Relief !== 'undefined' ? Relief.at(x, z) : 0);
		const nx = Math.max(1, Math.ceil((x1 - x0) / sx - 1e-6)), nz = Math.max(1, Math.ceil((z1 - z0) / sz - 1e-6)), row = nx + 1;
		const kx = Math.max(1, Math.ceil(sx / 4)), kz = Math.max(1, Math.ceil(sz / 4)), cell = new Float32Array(nx * nz);
		for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) {
			const cx0 = x0 + a * sx, cz0 = z0 + b * sz, cx1 = Math.min(x1, cx0 + sx), cz1 = Math.min(z1, cz0 + sz);
			let m = Infinity;
			for (let j = 0; j <= kz; j++) for (let i = 0; i <= kx; i++) m = Math.min(m, R(cx0 + (cx1 - cx0) * i / kx, cz0 + (cz1 - cz0) * j / kz));
			cell[b * nx + a] = m;
		}
		const out = new Float32Array(row * (nz + 1));
		for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) {
			let m = Infinity;
			for (let j = b - 1; j <= b; j++) for (let i = a - 1; i <= a; i++) if (i >= 0 && j >= 0 && i < nx && j < nz) m = Math.min(m, cell[j * nx + i]);
			out[b * row + a] = m;
		}
		return out;
	}

	// f (opcional): a fachada do lado (_facadeOf) — o vértice leva [u (baias), v (andares), janela, vidro] em ffA.
	_quad(g, Q, n, c, f = null) {
		const b = g.P.length / 3;
		for (const q of Q) {
			g.P.push(q[0], q[1], q[2]); g.N.push(n[0], n[1], n[2]); g.C.push(c[0], c[1], c[2], 1);
			if (f) g.F.push(f.u(q[0], q[2]), (q[1] - f.y0) / 3, f.win, f.glass); else g.F.push(0, 0, 0, 0);
		}
		g.I.push(b, b + 2, b + 1, b, b + 3, b + 2);
	}

	static _h(x, z) { let h = (Math.round(x * 4) * 73856093) ^ (Math.round(z * 4) * 19349663); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }

	// A FACHADA DE LONGE de um lote, por lado (n, s, e, w): a grade das paredes de perto (Walls3D.faces — a mesma origem, o mesmo sentido,
	// a mesma baia: a janela de longe cai onde a de perto estava) e o estilo empacotado em dois inteiros no float (20 bits: folga para
	// a interpolação do varying, que o shader arredonda):
	//   win   = o vão da janela [x0, x1, y0, y1] em 5 bits cada (frações da baia e do andar)
	//   glass = a cor do vidro em 5 bits por canal + a largura da baia em 1/4 m (5 bits, ≥ 1: o "é parede" do shader)
	// Sem Walls3D: a janela comum numa baia de 3 m. y0 = a base do prédio (o andar 0 começa nela, como nas paredes de perto).
	static _facadeOf(lot, w3, y0) {
		if (!FarProxy.facade) return null;
		const st = w3 ? Walls3D.style(lot.facade) : null, W = st ? st.w : [0.3, 0.7, 0.3, 0.78], G = st ? st.glassRGB : [0.17, 0.24, 0.31];
		const q = (v) => Math.max(0, Math.min(31, Math.round(v * 31)));
		const win = q(W[0]) * 32768 + q(W[1]) * 1024 + q(W[2]) * 32 + q(W[3]), gl = q(G[0]) * 1024 + q(G[1]) * 32 + q(G[2]), out = {};
		if (st) {
			const F = Walls3D.faces(lot);
			for (const k of ['n', 's', 'e', 'w']) {
				const f = F[k];
				out[k] = { u: (x, z) => ((x - f.ox) * f.tx + (z - f.oz) * f.tz) / f.bw, y0, win, glass: gl + Math.max(1, Math.min(31, Math.round(f.bw * 4))) * 32768 };
			}
		} else {
			const glass = gl + 12 * 32768;
			out.s = { u: (x) => (x - lot.x0) / 3, y0, win, glass }; out.n = { u: (x) => (lot.x1 - x) / 3, y0, win, glass };
			out.w = { u: (x, z) => (lot.z1 - z) / 3, y0, win, glass }; out.e = { u: (x, z) => (z - lot.z0) / 3, y0, win, glass };
		}
		return out;
	}

	// O plugin da fachada de longe (no material único das caixas): pinta antes da luz (baseColor), então o sol, o céu e a névoa da
	// cena valem por cima, como na parede de verdade. ffP = metros por pixel a 1 m · o desfoque (BLUR) · a força · —
	// Deixa ffWin (quanto do pixel é janela, já filtrado) e ffCell (a janela) para o plugin das janelas acesas (CityLights).
	static _facadeClass() {
		return class FarFacadePlugin extends BABYLON.MaterialPluginBase {
			constructor(material) {
				super(material, 'FarFacade', 250, { FARFAC: false });
				this._enable(true);
			}
			getClassName() { return 'FarFacadePlugin'; }
			prepareDefines(defines) { defines.FARFAC = true; }
			getAttributes(attributes) { attributes.push('ffA'); }
			getUniforms() { return { ubo: [{ name: 'ffP', size: 4, type: 'vec4' }], fragment: 'uniform vec4 ffP;' }; }
			bindForSubMesh(ub) {
				const sc = this._material.getScene(), cam = sc.activeCamera, H = sc.getEngine().getRenderHeight();
				ub.updateFloat4('ffP', cam ? 2 * Math.tan((cam.fov || 0.9) / 2) / Math.max(1, H) : 0.001, FarProxy.BLUR, 1, 0);
			}
			getCustomCode(shaderType) {
				if (shaderType === 'vertex') {
					return {
						CUSTOM_VERTEX_DEFINITIONS: '#ifdef FARFAC\nattribute vec4 ffA;\nvarying vec4 vFfA;\n#endif',
						CUSTOM_VERTEX_MAIN_END: '#ifdef FARFAC\nvFfA = ffA;\n#endif',
					};
				}
				// (sem ponto e vírgula em comentário GLSL: o Babylon corta a linha ali)
				return {
					CUSTOM_FRAGMENT_DEFINITIONS: `
						#ifdef FARFAC
						varying vec4 vFfA;
						float ffWin = 0.0;
						vec2 ffCell = vec2(0.0);
						float ffHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
						// a integral do trem de pulsos (1 em [a, b] de cada período de 1) e a média dele numa janela de meia largura e
						float ffI(float x, float a, float b) { return floor(x) * (b - a) + clamp(fract(x), a, b) - a; }
						float ffBox(float x, float a, float b, float e) { return (ffI(x + e, a, b) - ffI(x - e, a, b)) / (2.0 * e); }
						#endif`,
					CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
						#if defined(FARFAC) && defined(NORMAL)
						if (vFfA.w > 0.5 && abs(vNormalW.y) < 0.35) {
							float ffZ = floor(vFfA.z + 0.5), ffW = floor(vFfA.w + 0.5);
							vec4 ffR = mod(floor(ffZ / vec4(32768.0, 1024.0, 32.0, 1.0)), 32.0) / 31.0;
							vec3 ffG = mod(floor(ffW / vec3(1024.0, 32.0, 1.0)), 32.0) / 31.0;
							float ffBw = max(0.5, floor(ffW / 32768.0) / 4.0);
							vec3 ffV = vEyePosition.xyz - vPositionW;
							float ffPx = length(ffV) * ffP.x * ffP.y;
							// a pegada do pixel em baias (esticada pelo ângulo da parede) e em andares
							float ffCos = max(0.2, abs(dot(normalize(vNormalW.xz), ffV.xz / max(0.01, length(ffV.xz)))));
							float eu = max(0.02, 0.5 * ffPx / (ffBw * ffCos)), ev = max(0.02, 0.5 * ffPx / 3.0);
							float wv = ffBox(vFfA.y, ffR.z, ffR.w, ev);
							ffWin = ffBox(vFfA.x, ffR.x, ffR.y, eu) * wv;
							ffCell = floor(vFfA.xy);
							// cada janela num tom (o reflexo, a cortina), que vira a média quando a pegada cobre a janela
							float ffT = mix(0.7 + 0.6 * ffHash(ffCell + floor(vPositionW.xz / 64.0) * 7.0), 1.0, smoothstep(0.3, 0.9, max(eu, ev)));
							vec3 ffGl = ffG * ffT * mix(0.6, 1.0, smoothstep(0.9, 1.1, vFfA.y));
							vec3 ffC = baseColor.rgb * (1.0 - 0.16 * ffBox(vFfA.y, 0.0, 0.07, ev) * (1.0 - wv));
							ffC = mix(ffC, ffGl, ffWin * ffP.z);
							baseColor.rgb = ffC * mix(0.72, 1.0, smoothstep(0.0, 1.4, vFfA.y));
						}
						#endif`,
				};
			}
		};
	}
}
