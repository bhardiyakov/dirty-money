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
//   • O RESTO também é pintado no shader (o mesmo vec4 por vértice, w < 0 = o tipo da superfície — KIND): encosta de rocha e mata,
//     manchas do asfalto e das quadras, e os telhados com mureta, manchas, máquinas, águas de telha e chapas. Todo desenho some na
//     média quando fica menor que o pixel: nada cintila. As cores do chão são a MÉDIA das fotos do chão de perto (TerrainSplat.MEAN).
// Ciclo de vida: start(scene) · pump(ms) até `ready` · show(eye, R) por avaliação · hideAll() · dispose().
// ============================================================================

class FarProxy {
	static STEP = 16;                 // m: lado da célula do relevo grosso
	// A cell the coarse grid misses by more than ROUGH m (the edge of a cliff, a summit) is cut in FINE × FINE: without it the ground of the distance
	// stayed tens of metres under the top of a hill and its trees stood in the air. (A phone: only the worst cells.)
	static FINE = 4;
	static get ROUGH() { return typeof Config !== 'undefined' && Config.perf && Config.perf.phone ? 6 : 3; }
	// THE WOODS: beyond the terrain in pieces no tree is planted, and the hills of Rio came out as lawns. There the ground stands at the height of the
	// tops, uneven as they are ([least, most] m; `edge` m along the side of the wood, where it is low), and the shader paints the crowns, `size` m wide, in
	// the mean colour of the trees near by (`tone` × the one of the ground). On a low level it is one smooth surface.
	static WOOD = { edge: 3, height: [3.5, 9], size: 5, tone: [1.2, 1.1, 1.12] };
	static get DENSE() { return !(typeof Config !== 'undefined' && Config.perf && Config.perf.phone) && (typeof Graphics === 'undefined' || !['minimal', 'low'].includes(Graphics.level)); }
	static SINK = 2.6;                // m: o chão de longe fica abaixo do de verdade (o de verdade cobre onde existe)
	static INSET = 0.6;               // m: a caixa do prédio entra para dentro das paredes
	static EAVES = 0.55;              // m: how far the roof of a house reaches past its walls (WorldBuilder.hip)
	// w do ffA nas superfícies que não são parede (x, y, z: o que cada uma guarda)
	static KIND = { ground: -1, slab: -2, park: -3, flat: -11, tile: -12, sheet: -13, tar: -14, garden: -15 };      // chão: x = subida até o relevo, y = quão íngreme, z = altura da mata (só em ground) · telhado: x, y = metros desde o canto, z = largura e fundo (a house, z = 0: x, y = how far the corner comes out beyond nearR)
	static liftR = Infinity;          // m do olho: daqui até 1,35 × isto o chão grosso sobe até o relevo de verdade (lod/AirLod.js: pronto antes de o terreno carregado acabar)
	static nearR = Infinity;          // m from the eye: up to here the real buildings are drawn over these boxes (lod/AirLod.js: R.big)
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
		T[B.SEA] = [0.2, 0.32, 0.4]; T[B.SAND] = [0.84, 0.78, 0.6]; T[B.GRASS] = [0.4, 0.56, 0.26]; T[B.FOREST] = [0.2, 0.29, 0.13];
		T[B.ROCK] = [0.5, 0.48, 0.45]; T[B.FAVELA] = [0.55, 0.42, 0.31];
		// (com o chão de foto: a cor média da foto de cada tipo — de longe para perto o morro não muda de cor. A mata fica na cor das copas:
		// de longe é delas que se vê, não do chão de folha seca)
		const M = typeof TerrainSplat !== 'undefined' && TerrainSplat.MEAN;
		if (M) { T[B.SAND] = M.sand; T[B.GRASS] = M.grass; T[B.ROCK] = M.rock; T[B.FAVELA] = M.earth; }
		T[B.SCRUB] = M ? M.scrub : [0.5, 0.51, 0.3]; T[B.CITY] = [0.31, 0.32, 0.34]; T[B.RESORT] = M ? M.grass : [0.44, 0.58, 0.3];      // (TerrainBuilder._idFor: the lawns of the island are grass)
	}
	// O telhado de um estilo (TileFactory.roofStyles, a mesma cor de Roofs3D de perto — a do lote, se vier): [cor, KIND]
	static roofLook(style, lot = null) {
		const st = (typeof TileFactory !== 'undefined' && TileFactory.roofStyles[style]) || {}, K = FarProxy.KIND;
		const kind = st.kind === 'tile' ? K.tile : /^(metal|zinc|tarp)$/.test(st.kind) ? K.sheet : st.kind === 'tar' ? K.tar : st.kind === 'garden' ? K.garden : K.flat;
		return [typeof Roofs3D === 'undefined' || !st.kind ? FarProxy.roofColor(st.kind) : lot ? Roofs3D.toneOf(style, lot.x0, lot.z0) : Roofs3D.colorOf(style), kind];
	}
	static roofColor(kind) {
		switch (kind) {
			case 'tile': return [0.59, 0.44, 0.38];
			case 'shingle': return [0.42, 0.3, 0.25];
			case 'zinc': case 'metal': return [0.6, 0.62, 0.64];
			case 'tarp': return [0.25, 0.42, 0.62];
			case 'tar': return [0.24, 0.24, 0.25];
			case 'garden': return [0.38, 0.43, 0.31];
			default: return [0.66, 0.64, 0.6];                                       // laje, concreto, slab
		}
	}
	static groundColor(blk) {
		if (blk.district === 'favela') return FarProxy.BIOME ? FarProxy.BIOME[WorldMap.B.FAVELA] : [0.55, 0.43, 0.32];
		if (!blk.open) return blk.ground === 'grass' ? [0.44, 0.52, 0.33] : [0.6, 0.59, 0.56];      // (calçada e gramado | calçada e pátio)
		const g = String(blk.ground || '');
		if (/praia|areia|sand/.test(g)) return [0.86, 0.79, 0.6];
		if (/mata|forest|bosque/.test(g)) return [0.2, 0.36, 0.17];
		if (/terra|earth|dirt/.test(g)) return [0.55, 0.43, 0.31];
		if (/plaza|concrete/.test(g)) return [0.6, 0.59, 0.56];                       // (a square: paved like the sidewalk round it)
		if (/asphalt/.test(g)) return [0.31, 0.32, 0.34];                             // (a filling station on a highway: like the road)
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
			const pack = MeshBatch.compact && MeshBatch.fits(g.C);
			if (!pack) { vd.normals = g.N; vd.colors = g.C; }
			vd.positions = g.P; vd.indices = g.P.length / 3 > 65535 ? new Uint32Array(g.I) : g.I;
			vd.applyToMesh(mesh, false);
			if (pack) MeshBatch.pack(mesh, g.N, g.C);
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
		// One grid for the whole world, laid on the cells of the terrain: two chunks have the same heights at their border. A cell belongs to the chunk its centre is in.
		const X0 = W.minX + Math.floor((x0 - W.minX) / S) * S, Z0 = W.minZ + Math.floor((z0 - W.minZ) / S) * S, nx = Math.ceil((x1 - X0) / S), nz = Math.ceil((z1 - Z0) / S), base = g.P.length / 3;
		const bio = (x, z) => {
			const ci = Math.max(0, Math.min(M.nx - 1, Math.floor((x - W.minX) / W.cell))), cj = Math.max(0, Math.min(M.nz - 1, Math.floor((z - W.minZ) / W.cell)));
			return M.biome[cj * M.nx + ci];
		};
		const row = nx + 1, n = FarProxy.FINE;
		const R = FarProxy.heightAt, { low, fit, fine } = FarProxy.heightGrids(X0, Z0, X0 + nx * S, Z0 + nz * S, S, S, 1, FarProxy.ROUGH), K = FarProxy.KIND;
		const lift = fit.map((top, k) => Math.max(0, top - 0.5 - low[k] + sink));
		// (what is under water has the colour of the land beside it: the sea is drawn over it)
		const land = (x, z) => { for (const [i, j] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8], [8, 8], [-8, 8], [8, -8], [-8, -8]]) { const b = bio(x + i, z + j); if (b !== B.SEA) return b; } return B.SAND; };
		// (hidden at h; beyond the loaded terrain it rises by `up`)
		const vertex = (x, z, h, up, wood) => {
			const hx = R(x + 4, z) - R(x - 4, z), hz = R(x, z + 4) - R(x, z - 4), nl = Math.hypot(hx, 8, hz);
			const c = Suburbios.zoneAt(x, z) && !Lagoa.zone(x, z, 0) ? T[B.CITY] : T[land(x, z)] || T[B.GRASS];      // (nos bairros, o que sobra entre as quadras é rua)
			g.P.push(x, h, z); g.N.push(-hx / nl, 8 / nl, -hz / nl); g.C.push(c[0], c[1], c[2], 1); g.F.push(up, 1 - 8 / nl, wood, K.ground);
		};
		const d = S / n, dense = FarProxy.DENSE, tops = new Float32Array(low.length);
		if (!dense) for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) tops[b * row + a] = this._canopy(X0 + a * S, Z0 + b * S, S);      // (the woods slope down to the next corner: nothing but trees up to there)
		for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) vertex(X0 + a * S, Z0 + b * S, low[b * row + a] - sink, lift[b * row + a], tops[b * row + a]);
		// The small cells are those of the terrain, split the same way. How much the one from (x, z) on would pass over the real ground (beside a bridge),
		// at the middle of its two triangles and between them.
		const turned = (x, z) => M.turned[M.index(x + d / 2, z + d / 2)] === 1, over = (x, z) => {
			const h00 = R(x, z), h10 = R(x + d, z), h01 = R(x, z + d), h11 = R(x + d, z + d), t = turned(x, z), p = t ? h00 : h10, q = t ? h11 : h01, mid = (p + q) / 2;
			return Math.max(0, (p + q + (t ? h10 : h00)) / 3 - R(x + d * (t ? 2 : 1) / 3, z + d / 3), (p + q + (t ? h01 : h11)) / 3 - R(x + d * (t ? 1 : 2) / 3, z + d * 2 / 3), mid - R(x + d / 2, z + d / 2));
		};
		// A cell in FINE × FINE follows the real ground if the grid misses it (`fine`), and the tops of the trees; along the side of a cell that does not
		// follow the ground it keeps to the straight edge of that one, and the corners are those of the grid (no gap). The hidden height lies on the plane of the grid.
		const cut = (a, b) => {
			const k = b * row + a, at = g.P.length / 3, cx = X0 + a * S, cz = Z0 + b * S;
			const flat = (H, u, v) => (u + v <= 1 ? H[k] + u * (H[k + 1] - H[k]) + v * (H[k + row] - H[k]) : H[k + row + 1] + (1 - u) * (H[k + row] - H[k + row + 1]) + (1 - v) * (H[k + 1] - H[k + row + 1]));
			for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
				const u = i / n, v = j / n, x = cx + i * d, z = cz + j * d;
				const straight = !fine(a, b) || (i % n === 0 && j % n === 0) || (i === 0 && !fine(a - 1, b)) || (i === n && !fine(a + 1, b)) || (j === 0 && !fine(a, b - 1)) || (j === n && !fine(a, b + 1));
				const h = flat(low, u, v) - sink;
				vertex(x, z, h, straight ? flat(lift, u, v) : Math.max(0, R(x, z) - 0.6 - Math.max(over(x, z), over(x - d, z), over(x, z - d), over(x - d, z - d)) - h), dense ? this._canopy(x, z, d) : flat(tops, u, v));
			}
			for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
				const v = at + j * (n + 1) + i, up = v + n + 1;
				if (turned(cx + i * d, cz + j * d)) g.I.push(v, up, up + 1, v, up + 1, v + 1); else g.I.push(v, up, v + 1, v + 1, up, up + 1);
			}
		};
		const wooded = (a, b) => { for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) if (this._canopy(X0 + a * S + i * d, Z0 + b * S + j * d, d) > 0) return true; return false; };
		for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) {
			const xm = X0 + (a + 0.5) * S, zm = Z0 + (b + 0.5) * S;
			if (xm < x0 || xm >= x1 || zm < z0 || zm >= z1) continue;
			if (bio(xm, zm) === B.SEA && bio(xm - S * 0.4, zm - S * 0.4) === B.SEA && bio(xm + S * 0.4, zm + S * 0.4) === B.SEA) continue;     // (mar: o plano d'água desenha)
			if (fine(a, b) || (dense && wooded(a, b))) { cut(a, b); continue; }
			const v = base + b * row + a;
			g.I.push(v, v + row, v + 1, v + 1, v + row, v + row + 1);
		}
	}

	// Uma quadra: o chão dela (calçada, parque, praia) um pouco acima do chão grosso e cada prédio como caixa.
	_block(g, blk) {
		const s = blk.slab, R = (x, z) => (typeof Relief !== 'undefined' ? Relief.at(x, z) : 0), sink = FarProxy.SINK - 0.35, gc = FarProxy.groundColor(blk), kind = blk.open ? FarProxy.KIND.park : FarProxy.KIND.slab;
		// (a laje segue o relevo em células de até STEP/2 m, cada canto no MÍNIMO do relevo das células vizinhas: numa encosta ela nunca
		// fica acima do chão de verdade — antes, um quadrilátero só, ligando os quatro cantos, furava o morro e engolia quem andava ali)
		// (quadra plana — quase todas na cidade — fica num quadrilátero só: o relevo nos cantos e no meio quase igual)
		const hs = [R(s[0], s[1]), R(s[2], s[1]), R(s[2], s[3]), R(s[0], s[3]), R((s[0] + s[2]) / 2, (s[1] + s[3]) / 2)], flat = Math.max(...hs) - Math.min(...hs) < 0.3;
		const S = FarProxy.STEP / 2, nx = flat ? 1 : Math.max(1, Math.ceil((s[2] - s[0]) / S)), nz = flat ? 1 : Math.max(1, Math.ceil((s[3] - s[1]) / S));
		const row = nx + 1, base = g.P.length / 3;
		if (blk.poly && flat) {                                                      // (contorno de verdade: a caixa dele cobriria a rua)
			for (const [x, z] of blk.poly) { g.P.push(x, R(x, z) - sink, z); g.N.push(0, 1, 0); g.C.push(gc[0], gc[1], gc[2], 1); g.F.push(0, 0, 0, kind); }
			for (const [a, b, c] of PolyKit.triangulate(blk.poly)) g.I.push(base + a, base + c, base + b);
		}
		const G = blk.poly && flat ? null : FarProxy.heightGrids(s[0], s[1], s[2], s[3], (s[2] - s[0]) / nx, (s[3] - s[1]) / nz);
		if (G) for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) {
			const h = G.low[b * row + a] - sink;
			g.P.push(s[0] + (s[2] - s[0]) * a / nx, h, s[1] + (s[3] - s[1]) * b / nz); g.N.push(0, 1, 0); g.C.push(gc[0], gc[1], gc[2], 1); g.F.push(flat ? 0 : Math.max(0, G.fit[b * row + a] - 0.25 - h), 0, 0, kind);
		}
		if (G) for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) { if (blk.poly && nx * nz > 1 && !RoadPlan.inPoly(blk.poly, s[0] + (s[2] - s[0]) * (a + 0.5) / nx, s[1] + (s[3] - s[1]) * (b + 0.5) / nz)) continue; const v = base + b * row + a; g.I.push(v, v + row, v + 1, v + 1, v + row, v + row + 1); }
		if (blk.open) return;
		for (const lot of blk.lots || []) {
			if (lot.safehouse || !lot.height) continue;
			const A = WorldBuilder.lotAnchor(lot), I = FarProxy.INSET, X0 = lot.x0 + I, X1 = lot.x1 - I, Z0 = lot.z0 + I, Z1 = lot.z1 - I;
			if (X1 - X0 < 0.5 || Z1 - Z0 < 0.5) continue;
			const base = A ? A.h : R((X0 + X1) / 2, (Z0 + Z1) / 2), top = base + lot.height - 0.5, bot = Math.min(R(X0, Z0), R(X1, Z1), R(X0, Z1), R(X1, Z0)) - FarProxy.SINK;
			const w3 = typeof Walls3D !== 'undefined' && Walls3D.on, wc = w3 ? Walls3D.meanOf(lot) : [0.78, 0.76, 0.72], [rc, rk] = FarProxy.roofLook(lot.roof, lot), rw = X1 - X0, rd = Z1 - Z0;
			const sh = (k) => [wc[0] * k, wc[1] * k, wc[2] * k], fa = FarProxy._facadeOf(lot, w3, base);
			const rv = 0.93 + 0.14 * FarProxy._h(lot.x0, lot.z1);                     // (o telhado de cada prédio num tom: a laje velha, a nova)
			if (lot.casa) {
				// The four slopes of WorldBuilder._hip. Near by they end at these walls, inside the ones of the house: the eaves come out (ffA.xy) where
				// only this map is drawn. Size 0: it is the light that tells one slope from the other.
				const { faces, tone } = WorldBuilder.hip(lot, -I), mx = (X0 + X1) / 2, mz = (Z0 + Z1) / 2;
				for (const { p, n } of faces) {
					const Q = [p[0], p[1], p[2], p[3] || p[2]], eave = (y, d) => (y > 0 ? 0 : Math.sign(d) * (FarProxy.EAVES + I));
					this._quad(g, Q.map(([x, y, z]) => [x, top + y, z]), n, tone);
					g.F.splice(-16, 16, ...Q.flatMap(([x, y, z]) => [eave(y, x - mx), eave(y, z - mz), 0, FarProxy.KIND.tile]));
				}
			} else {
				this._quad(g, [[X0, top, Z0], [X1, top, Z0], [X1, top, Z1], [X0, top, Z1]], [0, 1, 0], [rc[0] * rv, rc[1] * rv, rc[2] * rv]);     // telhado
				const rs = Math.min(1023, Math.round(rw * 4)) * 1024 + Math.min(1023, Math.round(rd * 4));
				g.F.splice(-16, 16, 0, 0, rs, rk, rw, 0, rs, rk, rw, rd, rs, rk, 0, rd, rs, rk);
			}
			this._quad(g, [[X0, bot, Z0], [X1, bot, Z0], [X1, top, Z0], [X0, top, Z0]], [0, 0, -1], sh(0.86), fa && fa.s);       // sul
			this._quad(g, [[X1, bot, Z1], [X0, bot, Z1], [X0, top, Z1], [X1, top, Z1]], [0, 0, 1], sh(0.96), fa && fa.n);        // norte
			this._quad(g, [[X0, bot, Z1], [X0, bot, Z0], [X0, top, Z0], [X0, top, Z1]], [-1, 0, 0], sh(0.9), fa && fa.w);        // oeste
			this._quad(g, [[X1, bot, Z0], [X1, bot, Z1], [X1, top, Z1], [X1, top, Z0]], [1, 0, 0], sh(0.8), fa && fa.e);         // leste
			this.stats.buildings++;
		}
	}

	// Quadro com 4 cantos (sentido anti-horário visto de fora), a normal e a cor.
	// The height the ground of the distance follows: that of the terrain and the bridges. (The Pedra do Farol has a mesh of its own, drawn from anywhere.)
	// Past the shoreline it goes on under the water as a beach does: level with it, the cells of the coast stuck out of the sea.
	static heightAt(x, z) {
		const R = WorldMap.rock;
		if (typeof Relief === 'undefined' || !Relief.on) return 0;
		const h = R && x > R.x0 && x < R.x1 && z > R.z0 && z < R.z1 ? WorldMap.gridAt(x, z) * Config.relief.scale : Relief.at(x, z);
		return h > 0.05 ? h : Math.min(h, Math.max(-3, -0.15 * WaterMath.shoreDistance(x, z)));
	}
	// Alturas dos vértices de uma grade (passo sx × sz, de x0,z0 a x1,z1), amostrada a cada ~4 m, em duas versões:
	//   low  o MÍNIMO do relevo das células que tocam o vértice: o chão grosso nunca aparece por cima do de verdade, nem colado nele;
	//   fit  o relevo do vértice menos o quanto a célula passaria por cima do chão de verdade: colado nele por baixo. É a altura de quem
	//        está além do terreno carregado (o vértice sobe no shader): numa encosta `low` fica dezenas de metros abaixo, e as árvores
	//        de longe apareciam no ar.
	// pad: células a mais em volta (o pedaço vizinho calcula a mesma altura na divisa: sem fresta).
	// rough: the cells that miss the ground by more than this are to be cut by the caller (fine(a, b)), and do not pull their corners down; nor do
	// those that would take dry land under the water (the plane of the sea lies beneath the whole map: it showed beside the runway).
	static heightGrids(x0, z0, x1, z1, sx, sz = sx, pad = 0, rough = Infinity) {
		const R = FarProxy.heightAt;
		const nx = Math.max(1, Math.ceil((x1 - x0) / sx - 1e-6)), nz = Math.max(1, Math.ceil((z1 - z0) / sz - 1e-6)), row = nx + 1, cr = nx + 2 * pad;
		const kx = Math.max(1, Math.ceil(sx / 4)), kz = Math.max(1, Math.ceil(sz / 4)), cell = new Float32Array(cr * (nz + 2 * pad)), over = new Float32Array(cell.length), rugged = new Uint8Array(cell.length);
		const smp = new Float32Array((kx + 1) * (kz + 1));
		for (let b = -pad; b < nz + pad; b++) for (let a = -pad; a < nx + pad; a++) {
			const cx0 = x0 + a * sx, cz0 = z0 + b * sz, cx1 = a < nx ? Math.min(x1, cx0 + sx) : cx0 + sx, cz1 = b < nz ? Math.min(z1, cz0 + sz) : cz0 + sz;
			let m = Infinity, o = 0, miss = 0;
			for (let j = 0; j <= kz; j++) for (let i = 0; i <= kx; i++) m = Math.min(m, smp[j * (kx + 1) + i] = R(cx0 + (cx1 - cx0) * i / kx, cz0 + (cz1 - cz0) * j / kz));
			const h00 = smp[0], h10 = smp[kx], h01 = smp[kz * (kx + 1)], h11 = smp[kz * (kx + 1) + kx];
			for (let j = 0; j <= kz; j++) for (let i = 0; i <= kx; i++) {
				const u = i / kx, v = j / kz, h = u + v <= 1 ? h00 + u * (h10 - h00) + v * (h01 - h00) : h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
				o = Math.max(o, h - smp[j * (kx + 1) + i]); miss = Math.max(miss, Math.abs(h - smp[j * (kx + 1) + i]));
			}
			const c = (b + pad) * cr + a + pad, dry = Math.min(...[h00, h10, h01, h11].map((h) => (h < 0 ? Infinity : h)));
			cell[c] = m; rugged[c] = miss > rough || (rough < Infinity && o - dry > 0.25) ? 1 : 0; over[c] = rugged[c] ? 0 : o;
		}
		const low = new Float32Array(row * (nz + 1)), fit = new Float32Array(low.length);
		for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) {
			let m = Infinity, o = 0;
			for (let j = b - 1; j <= b; j++) for (let i = a - 1; i <= a; i++) if (i >= -pad && j >= -pad && i < nx + pad && j < nz + pad) { const c = (j + pad) * cr + i + pad; m = Math.min(m, cell[c]); o = Math.max(o, over[c]); }
			low[b * row + a] = m; fit[b * row + a] = R(Math.min(x1, x0 + a * sx), Math.min(z1, z0 + b * sz)) - o;
		}
		return { low, fit, fine: (a, b) => rugged[(b + pad) * cr + a + pad] > 0 };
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

	// Do trees grow on the cell of the terrain at (x, z)? (what TerrainBuilder._plant asks)
	_wood(x, z) {
		const M = WorldMap, W = Config.world, T = this._woods || (this._woods = new Int8Array(M.biome.length).fill(-1));
		if (x < W.minX || z < W.minZ || x >= W.maxX || z >= W.maxZ) return false;
		const k = M.index(x, z);
		if (T[k] < 0) T[k] = M.biome[k] === M.B.FOREST && !M.flags[k] && !RoadPlan.onPavement(x, z, 3) && !CityGrid._blockAtPoint(x, z) && ![Landmarks, Lagoa, Speedway].some((o) => o.covers(x, z, 4)) ? 1 : 0;
		return T[k] === 1;
	}
	// How high the wood stands over the corner (x, z) of the cells of the terrain: 0 where one of those within r m of it has no trees.
	_canopy(x, z, r) {
		const c = Config.world.cell, { edge, height: [low, high] } = FarProxy.WOOD, H = FarProxy._h;
		const all = (R) => { for (let j = c / 2 - R; j < R; j += c) for (let i = c / 2 - R; i < R; i += c) if (!this._wood(x + i, z + j)) return false; return true; };
		if (!all(r)) return 0;
		if (!all(r + c)) return edge;
		return low + (high - low) * (H(x, z) * 2 + H(x - c, z) + H(x + c, z) + H(x, z - c) + H(x, z + c)) / 6;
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
		const st = w3 ? Walls3D.style(lot.facade) : null, G = st ? st.glassRGB : [0.17, 0.24, 0.31];
		// (a veranda all along the floor: its parapet, 1 m high, stands in front of the window; one of iron bars lets it through)
		const V = st ? st.w : [0.3, 0.7, 0.3, 0.78], W = st && st.balc >= 1 && st.rail !== 'iron' ? [V[0], V[1], Math.max(V[2], 0.32), V[3]] : V;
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
	// cena valem por cima, como na parede de verdade. ffP = metros por pixel a 1 m · o desfoque (BLUR) · a força · nearR
	// Deixa ffWin (quanto do pixel é janela, já filtrado) e ffCell (a janela) para o plugin das janelas acesas (CityLights).
	static _facadeClass() {
		const photo = TerrainSplat.photo;                                    // (the photos of the ground near by: the walls of rock are the same)
		return class FarFacadePlugin extends BABYLON.MaterialPluginBase {
			constructor(material) {
				super(material, 'FarFacade', 250, { FARFAC: false });
				this._enable(true);
			}
			getClassName() { return 'FarFacadePlugin'; }
			prepareDefines(defines) { defines.FARFAC = true; }
			getAttributes(attributes) { attributes.push('ffA'); }
			getSamplers(samplers) { if (photo) samplers.push('splatArr'); }
			getUniforms() { return { ubo: [{ name: 'ffP', size: 4, type: 'vec4' }, { name: 'ffL', size: 4, type: 'vec4' }], vertex: 'uniform vec4 ffL;\nuniform vec4 ffP;', fragment: 'uniform vec4 ffP;' }; }
			bindForSubMesh(ub) {
				const sc = this._material.getScene(), cam = sc.activeCamera, H = sc.getEngine().getRenderHeight();
				ub.updateFloat4('ffP', cam ? 2 * Math.tan((cam.fov || 0.9) / 2) / Math.max(1, H) : 0.001, FarProxy.BLUR, 1, Math.min(1e6, FarProxy.nearR));
				const e = cam ? cam.globalPosition : BABYLON.Vector3.ZeroReadOnly;
				ub.updateFloat4('ffL', e.x, e.y, e.z, Math.min(1e6, FarProxy.liftR));
				if (photo) ub.setTexture('splatArr', photo.tex);
			}
			getCustomCode(shaderType) {
				if (shaderType === 'vertex') {
					return {
						CUSTOM_VERTEX_DEFINITIONS: '#ifdef FARFAC\nattribute vec4 ffA;\nvarying vec4 vFfA;\n#endif',
						// o chão grosso além do terreno carregado: do mínimo da vizinhança (escondido) até o relevo de verdade
						// (a building close by, where the real one is drawn for certain: out of the way. Inside the walls it could still be seen: a side of it that
						// lines up with the eye is a sliver two pixels wide, whose depth between the samples falls in front of the wall)
						CUSTOM_VERTEX_UPDATE_POSITION: '#ifdef FARFAC\nif ((ffA.w > 0.5 || ffA.w < -10.5) && length(positionUpdated.xz - ffL.xz) < ffP.w * 0.5) positionUpdated.y -= 5000.0;\nif (ffA.w < -0.5 && ffA.w > -5.0) positionUpdated.y += (ffA.x + (ffA.w > -1.5 ? ffA.z : 0.0)) * smoothstep(ffL.w, ffL.w * 1.35, length(positionUpdated.xz - ffL.xz));\nif (ffA.w < -11.5 && ffA.w > -12.5 && ffA.z < 0.5) positionUpdated.xz += ffA.xy * smoothstep(ffP.w * 0.85, ffP.w, length(positionUpdated.xz - ffL.xz));\n#endif',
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
						float ffNoise(vec2 p) {
							vec2 i = floor(p), f = fract(p);
							f = f * f * (3.0 - 2.0 * f);
							return mix(mix(ffHash(i), ffHash(i + vec2(1.0, 0.0)), f.x), mix(ffHash(i + vec2(0.0, 1.0)), ffHash(i + vec2(1.0, 1.0)), f.x), f.y);
						}
						// ruído de período m (metros) numa pegada de px metros: vira a média (0,5) antes de ficar menor que o pixel
						float ffTone(vec2 p, float m, float px) { float k = smoothstep(0.3, 0.8, px / m); if (k > 0.99) return 0.5; return mix(ffNoise(p / m), 0.5, k); }
						// quanto de uma faixa [a, b] cai na pegada px em volta de x
						float ffCov(float x, float a, float b, float px) { return clamp((min(x + 0.5 * px, b) - max(x - 0.5 * px, a)) / px, 0.0, 1.0); }
						${photo ? 'uniform highp sampler2DArray splatArr;' : ''}
						${TerrainSplat.granite('ffNoise', photo)}
						// THE CROWNS OF A WOOD, p in crowns, px = the footprint of the pixel in them: each one a dome (n leans to its side), of its own tone, one in
						// a hundred in flower (the ipe, the quaresmeira), with the shade in between. Smaller than the pixel, the mean.
						vec3 ffCrowns(vec3 c, inout vec3 n, vec2 p, float px) {
							float k = 1.0 - smoothstep(0.3, 0.9, px), best = 9.0, id = 0.5;
							if (k <= 0.0) return c;
							p += (vec2(ffNoise(p * 4.3), ffNoise(p * 4.3 + 9.2)) - 0.5) * 0.4;
							vec2 i = floor(p), f = p - i, at = vec2(0.0);
							for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) {
								vec2 g = vec2(float(a), float(b));
								float h = ffHash(i + g);
								vec2 q = f - g - 0.15 - 0.7 * vec2(h, fract(h * 57.0));
								float d = dot(q, q) - 0.12 * fract(h * 131.0);
								if (d < best) { best = d; at = q; id = fract(h * 23.0); }
							}
							n = normalize(n + vec3(at.x, 0.0, at.y) * k);
							vec3 leaf = c * mix(vec3(0.8, 0.82, 0.84), vec3(1.4, 1.3, 1.12), id * id);
							leaf = mix(leaf, id > 0.994 ? vec3(0.56, 0.5, 0.26) : vec3(0.46, 0.31, 0.34), step(0.988, id));
							leaf *= 0.72 + 0.56 * mix(ffNoise(p * 7.0), 0.5, smoothstep(0.08, 0.25, px));
							return mix(c, leaf * mix(1.16, 0.62, smoothstep(0.05, 0.45, best)), k);
						}
						vec3 ffGround(vec3 c, inout vec3 n, float steep, float kind, vec3 p, float px, float wood) {
							float big = ffTone(p.xz, 47.0, px), mid = ffTone(p.xz + 13.7, 13.0, px), small = ffTone(p.xz + 5.1, 4.2, px);
							float grain = big * 0.3 + mid * 0.35 + small * 0.35;
							vec3 tree = vec3(${FarProxy.BIOME[WorldMap.B.FOREST].map((v, i) => (v * FarProxy.WOOD.tone[i]).toFixed(3)).join(', ')}) * mix(0.88, 1.12, big);
							// verde: copas claras e vãos escuros, com manchas mais secas
							float green = smoothstep(0.0, 0.08, c.g - max(c.r, c.b));
							vec3 leaf = c * mix(0.5, 1.5, grain) * mix(vec3(1.0), vec3(1.16, 1.02, 0.78), smoothstep(0.55, 0.8, big));
							c = mix(c * mix(0.84, 1.16, grain), leaf, green);
							if (kind > -1.5) {
								// encosta: a rocha aparece onde é íngreme, com a divisa recortada (the granite of the walls near by: TerrainSplat)
								vec3 face = cross(dFdx(p), dFdy(p)), rock = granite(p, n, face / max(length(face), 1e-12));
								c = mix(c, rock, smoothstep(-0.05, 0.05, steep - 0.34 + (grain - 0.5) * 0.35));
								vec3 m = n, crowns = ffCrowns(tree, m, p.xz / ${FarProxy.WOOD.size.toFixed(1)}, px / ${FarProxy.WOOD.size.toFixed(1)});
								float trees = smoothstep(0.3, 0.9, wood);
								// (the edge of the wood, seen from outside: between the trunks it is dark)
								c = mix(c, vec3(0.13, 0.12, 0.085), smoothstep(0.0, 0.3, wood));
								c = mix(c, crowns, trees);
								n = normalize(mix(n, m, trees));
							}
							return c;
						}
						vec3 ffRoof(vec3 c, vec2 q, float size, float kind, vec3 p, float px) {
							vec2 S = vec2(floor(size / 1024.0), mod(size, 1024.0)) / 4.0;
							float seed = size < 0.5 ? 0.0 : ffHash(floor(p.xz - q + 0.5));
							float stain = ffTone(p.xz + seed * 40.0, 6.0, px) * 0.6 + ffTone(p.xz, 2.1, px) * 0.4;
							float edge = min(min(q.x, S.x - q.x), min(q.y, S.y - q.y));
							if (kind < -14.5) return c * mix(0.62, 1.38, stain);
							if (size < 0.5) return c * mix(0.82, 1.18, stain);
							if (kind < -11.5 && kind > -12.5) {
								// telha: duas águas (a cumeeira no meio do lado menor), uma no sol
								float side = S.x < S.y ? q.x - 0.5 * S.x : q.y - 0.5 * S.y;
								float lit = clamp(side / px + 0.5, 0.0, 1.0);
								return c * mix(0.82, 1.1, lit) * mix(0.82, 1.18, stain) * (1.0 - 0.25 * ffCov(abs(side), 0.0, 0.15, px));
							}
							c *= mix(0.74, 1.2, stain);
							if (kind < -12.5 && kind > -13.5) {
								// chapa: as ondas largas das telhas
								float w = S.x < S.y ? q.y : q.x;
								return c * (1.0 - 0.14 * ffBox(w / 1.1, 0.0, 0.3, max(0.02, 0.5 * px / 1.1)));
							}
							// laje: a mureta clara, a sombra dela no piso e as máquinas (caixa clara com a sombra ao lado)
							c *= 1.0 + 0.16 * ffCov(edge, -1.0, 0.4, px) - 0.24 * ffCov(edge, 0.4, 1.3, px);
							vec2 g = q / 6.0, id = floor(g), f = (fract(g) - 0.5) * 6.0;
							float r = ffHash(id + seed * 91.0);
							if (r < 0.34 && all(greaterThan(S - (id + 1.0) * 6.0, vec2(0.0)))) {
								vec2 h = vec2(0.7 + 2.6 * r, 1.7 - 2.4 * r);
								float sh = ffCov(f.x - 0.6, -h.x, h.x, px) * ffCov(f.y - 0.5, -h.y, h.y, px), bx = ffCov(f.x, -h.x, h.x, px) * ffCov(f.y, -h.y, h.y, px);
								c = mix(mix(c, c * 0.55, sh), mix(vec3(0.74, 0.75, 0.75), vec3(0.24, 0.4, 0.58), step(0.27, r)), bx);
							}
							return c;
						}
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
							// o vidro de lado reflete o céu, e a parede tem escorrido de chuva
							ffGl = mix(ffGl, vec3(0.52, 0.6, 0.68), 0.05 + 0.3 * pow(1.0 - ffCos, 2.0));
							float ffDirt = ffTone(vec2(vFfA.x * ffBw, vFfA.y * 0.35), 1.6, ffPx / ffCos) * 0.5 + ffTone(vec2(vFfA.x * ffBw + 7.0, vFfA.y), 7.0, ffPx / ffCos) * 0.5;
							vec3 ffC = baseColor.rgb * mix(0.84, 1.14, ffDirt) * (1.0 - 0.16 * ffBox(vFfA.y, 0.0, 0.07, ev) * (1.0 - wv));
							ffC = mix(ffC, ffGl, ffWin * ffP.z);
							baseColor.rgb = ffC * mix(0.72, 1.0, smoothstep(0.0, 1.4, vFfA.y));
						} else if (vFfA.w < -0.5) {
							// chão e telhados: a pegada do pixel no plano deles (esticada de lado)
							vec3 ffV = vEyePosition.xyz - vPositionW;
							float ffD = length(ffV), ffPx = ffD * ffP.x / max(0.12, abs(dot(vNormalW, ffV)) / max(0.01, ffD)), ffKd = floor(vFfA.w + 0.5);
							if (ffKd > -5.0) baseColor.rgb = ffGround(baseColor.rgb, normalW, vFfA.y, ffKd, vPositionW, ffPx, vFfA.z);
							else baseColor.rgb = ffRoof(baseColor.rgb, vFfA.xy, floor(vFfA.z + 0.5), ffKd, vPositionW, ffPx);
						}
						#endif`,
				};
			}
		};
	}
}
