// ============================================================================
// Skyline — O FIM DO HORIZONTE NUNCA É UM BORRÃO: sempre há prédios ou morros lá longe.
// Um ANEL em volta da câmera, logo antes do recorte dela (maxZ), desenhado numa chamada só. Cada uma das N colunas (0,5° cada) é
// a SILHUETA do que existe naquela direção ALÉM do anel — tirada do mapa de verdade e, fora do mapa, de uma paisagem inventada:
//   • DENTRO DO MAPA, uma grade de 16 m com o mais alto de cada célula: o relevo (Relief, o morro do Cristo), cada prédio (CityGrid —
//     a altura do lote) e os marcos (DetailCuller.FAR: o Cristo, o Pão de Açúcar). Também a cor do chão e dos telhados e a densidade
//     de luz (onde há cidade) — para quem olha de cima;
//   • FORA DO MAPA, uma grade de 40 m com uma paisagem que fecha o círculo: uma serra perto (ilhas e morros de 60 a 680 m), uma serra
//     mais alta ao fundo e trechos de CIDADE na beira d'água (como Niterói vista do Rio), com prédios de 12 a 82 m.
// A cada vez que o olho anda (STEP m, ou sobe 12 m, ou o anel muda de raio), uma marcha por coluna, de um pouco antes do anel para
// fora, guarda o ponto mais alto em ângulo (o TOPO) e o mais alto entre os prédios (a linha da CIDADE, que pode ficar na frente de um
// morro) — com a DISTÂNCIA de cada um. O perfil novo é calculado em fatias (orçamento de ms por quadro) e entra misturado em 0,5 s.
// PARALLAX (dezembro/2026): cada ponto do perfil fica PRESO AO MUNDO — no lugar de onde foi medido (a "âncora", o olho daquela hora)
// — e, todo quadro, o vertex shader o reprojeta do olho de AGORA para o anel: andando, a cidade lá na frente desliza mais que a serra
// ao fundo, como no mundo de verdade, e o mesmo prédio continua no mesmo lugar (antes o anel ia junto com a câmera e, a cada 18 m,
// o perfil novo "trocava" a silhueta). São DUAS camadas numa chamada só: a da CIDADE (na frente, a 99,2% do raio) e a do TOPO (os
// morros, a serra, os marcos — atrás). Como o perfil não envelhece, ele é refeito a cada STEP = 70 m (era 18): ~4× menos marchas.
// O shader pinta cada pixel como o que está ali naquela distância:
//   • abaixo da linha da cidade: a fachada (cada prédio com o seu tom; à noite, as janelas acesas pela hora — WindowLights);
//   • acima dela, até o topo: o morro ou a serra (o Cristo e os marcos, claros — à noite, iluminados);
//   • olhando de cima (avião, morro), onde o raio chega ao chão antes do morro: o CHÃO lá longe, com a cor do mapa (telhados, mata,
//     asfalto, o mar) e, à noite, as luzes da cidade inteira;
//   • tudo na névoa da distância — o mesmo teto da névoa do resto (CompassCamera.haze): a borda do mundo desenhado some no anel.
// Desenhado como sólido (grava profundidade): o que está mais perto cobre o anel; o céu (SkyDome) só pinta o que sobra acima dele.
// Ciclo de vida: Skyline.update(dt, game) todo quadro (Game — monta as grades em fatias na primeira vez) · dispose().
// `?silhueta=0` desliga (o horizonte volta a terminar na névoa).
// ============================================================================

const Skyline = {
	N: 720,                            // colunas (com o aparelho mínimo, 360)
	mesh: null,
	mat: null,
	on: false,
	ready: false,                      // as grades estão montadas
	stats: { profiles: 0, ms: 0, buildMs: 0, R: 0, urban: 0, top: 0 },
	_job: null, _pjob: null,
	_in: null, _out: null,             // grades de dentro (16 m) e de fora (40 m) do mapa
	_eye: null, _R: 0, _blend: 1,
	_anc0: null, _anc1: null,          // as âncoras (o olho de onde o perfil velho e o novo foram medidos)
	STEP: 70,                          // m que o olho anda até o perfil ser refeito (a marcha começa STEP × 1,15 antes do anel)

	get wanted() {
		const q = typeof location !== 'undefined' ? location.search : '';
		return !(Config.lod && Config.lod.skyline === false) && !/[?&]silhueta=0\b/.test(q);
	},

	update(dt, game) {
		if (!this.wanted || !game.scene || !game.camera) return;
		const gc = game.camera, cam = game.scene.activeCamera;
		const want = !!cam && gc.chase >= 0.5 && !gc.flat && !(typeof Interiors !== 'undefined' && Interiors.active);
		if (!this.ready) {
			if (!want) return;
			if (!this._job) this._job = this._build(game.scene);
			const t0 = performance.now();
			while (performance.now() - t0 < 2.5) { if (this._job.next().done) { this._job = null; this.ready = true; break; } }
			this.stats.buildMs += performance.now() - t0;
			if (!this.ready) return;
			this._mesh(game.scene);
			console.log(`[SILHUETA] horizonte com prédios e morros: grades ${this._in.nx}×${this._in.nz} (16 m, cor ${this._in.tx}×${this._in.tz} de 8 m) e ${this._out.n}² (40 m) em ${this.stats.buildMs.toFixed(0)} ms`);
		}
		if (want !== this.on) { this.on = want; this.mesh.setEnabled(want); }
		if (!want) return;
		const E = cam.globalPosition || cam.position, R = Math.max(60, cam.maxZ * 0.985);
		// um perfil novo quando o olho anda, sobe ou o anel muda de raio (o horizonte do aparelho, o voo)
		const L = this._eye;
		if (!this._pjob && (!L || Math.hypot(E.x - L.x, E.z - L.z) > this.STEP || Math.abs(E.y - L.y) > 12 || Math.abs(R / this._R - 1) > 0.04)) {
			this._eye = { x: E.x, y: E.y, z: E.z }; this._R = R;
			this._pjob = this._profile(E.x, E.y, E.z, R);
		}
		if (this._pjob) {
			const t0 = performance.now(), first = this.stats.profiles === 0 || this._snapNext;
			while (performance.now() - t0 < (first ? 50 : 1.5)) { if (this._pjob.next().done) { this._pjob = null; this._swap(first); this._snapNext = false; break; } }
			this.stats.ms += performance.now() - t0;
		}
		if (this._blend < 1) this._blend = Math.min(1, this._blend + dt * 2);
		this._uniforms(game, E, R);
	},

	// Mede de novo do olho de agora, sem mistura (testes; teleporte longe).
	remeasure() { this._eye = null; this._pjob = null; this._snapNext = true; },

	// ---------------------------------------------------------------- desenho
	// Duas camadas de N colunas (a 0: o TOPO, atrás; a 1: a CIDADE, na frente), dois vértices por coluna (a base e o alto).
	// position = direção da coluna a partir da âncora (cos, 0|1, sen) · prof = inclinação e distância do ponto (velho, novo) ·
	// info = tipo do ponto (0 morro/serra, 1 prédio, 2 marco), camada, ângulo da coluna (rad, sem dar a volta), 0
	_mesh(scene) {
		const N = this.N = Config.perf && Config.perf.minimal ? 360 : 720, C1 = (N + 1) * 2, V = C1 * 2;
		const P = new Float32Array(V * 3), I = [];
		this._prof = new Float32Array(V * 4);
		this._info = new Float32Array(V * 4);
		for (let L = 0; L < 2; L++) {
			for (let i = 0; i <= N; i++) {
				const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
				for (let r = 0; r < 2; r++) { const k = L * C1 + i * 2 + r, v = k * 3; P[v] = c; P[v + 1] = r; P[v + 2] = s; this._info[k * 4 + 1] = L; this._info[k * 4 + 2] = a; }
				if (i < N) { const b = L * C1 + i * 2; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
			}
		}
		this._cur = { top: new Float32Array(N), urb: new Float32Array(N) };
		const m = this.mesh = new BABYLON.Mesh('skyline', scene);
		m.setVerticesData('position', P, false, 3);
		m.setVerticesData('prof', this._prof, true, 4);
		m.setVerticesData('info', this._info, true, 4);
		m.setIndices(I);
		m.isPickable = false;
		m.receiveShadows = false;
		m.alwaysSelectAsActiveMesh = true;                   // (em volta da câmera: sem teste de recorte)
		m.doNotSyncBoundingInfo = true;
		m.applyFog = false;
		this._shaders();
		const mat = this.mat = new BABYLON.ShaderMaterial('skyline', scene, { vertex: 'skyline', fragment: 'skyline' }, {
			attributes: ['position', 'prof', 'info'],
			uniforms: ['viewProjection', 'ring', 'misc', 'anc0', 'anc1', 'fogC', 'fogK', 'tint', 'seaC', 'winP', 'mapP', 'pxA'],
			samplers: ['mapT'],
		});
		mat.backFaceCulling = false;
		mat.fogEnabled = false;
		mat.setTexture('mapT', this._mapTex);
		m.material = mat;
		m.setEnabled(false);
		this._U = { ring: new BABYLON.Vector4(), misc: new BABYLON.Vector4(), anc0: new BABYLON.Vector4(), anc1: new BABYLON.Vector4(), fogK: new BABYLON.Vector4(), winP: new BABYLON.Vector4(), seaC: new BABYLON.Color3(), tint: new BABYLON.Color3() };
	},

	_uniforms(game, E, R) {
		const m = this.mat, U = this._U, sc = game.scene, cam = sc.activeCamera;
		m.setVector4('ring', U.ring.set(E.x, E.y, E.z, R));
		m.setVector4('misc', U.misc.set(-40, this._blend, (performance.now() / 1000) % 600, 0));
		const a0 = this._anc0 || E, a1 = this._anc1 || E;
		m.setVector4('anc0', U.anc0.set(a0.x, a0.y, a0.z, 0));
		m.setVector4('anc1', U.anc1.set(a1.x, a1.y, a1.z, 0));
		m.setColor3('fogC', sc.fogColor);
		m.setVector4('fogK', U.fogK.set(typeof CompassCamera !== 'undefined' ? CompassCamera.hazeMax : 0.8, sc.fogEnd, 0, 0));
		const t = typeof SpriteMaterial !== 'undefined' && SpriteMaterial.sharedTint ? SpriteMaterial.sharedTint() : null;
		m.setColor3('tint', t ? U.tint.copyFrom(t) : U.tint.set(1, 1, 1));
		const sea = typeof SkyDome !== 'undefined' && SkyDome.sea ? SkyDome.sea : [0.14, 0.23, 0.28];
		m.setColor3('seaC', U.seaC.set(sea[0], sea[1], sea[2]));
		const W = typeof WindowLights !== 'undefined' ? WindowLights.state : [0, 0, 0, 0];
		m.setVector4('winP', U.winP.set(W[0], W[1], W[2], W[3]));
		const G = this._in;
		if (!U.mapP) U.mapP = new BABYLON.Vector4(G.x0, G.z0, 1 / (G.tx * G.T), 1 / (G.tz * G.T));
		m.setVector4('mapP', U.mapP);
		// metros por pixel a 1 m de distância (as janelas viram brilho médio quando ficam menores que um pixel)
		const H = game.gameEngine && game.gameEngine.engine ? game.gameEngine.engine.getRenderHeight() : 720;
		m.setFloat('pxA', 2 * Math.tan((cam.fov || 0.9) / 2) / Math.max(1, H));
	},

	// O perfil novo entra: o que estava na tela (o novo de antes, com a âncora dele) vira o velho e a mistura recomeça. Os dois descrevem
	// o MESMO mundo (cada um reprojetado do olho de agora): a mistura só resolve o que um esconde e o outro mostra.
	_swap(snap) {
		const N = this.N, P = this._prof, I = this._info, C = this._cur, nw = this._new, C1 = (N + 1) * 2;
		this._anc0 = snap ? nw.anchor : this._anc1;
		this._anc1 = nw.anchor;
		let urban = 0, top = 0;
		for (let i = 0; i <= N; i++) {
			const j = i % N;
			for (let L = 0; L < 2; L++) {
				const sl = L ? nw.urb[j] : nw.top[j], d = L ? nw.dUrb[j] : nw.dTop[j], kd = L ? nw.kUrb[j] : nw.kTop[j];
				for (let r = 0; r < 2; r++) {
					const v = (L * C1 + i * 2 + r) * 4;
					if (snap) { P[v] = sl; P[v + 1] = d; } else { P[v] = P[v + 2]; P[v + 1] = P[v + 3]; }
					P[v + 2] = sl; P[v + 3] = d;
					I[v] = kd;
				}
			}
			if (i < N) { C.top[j] = nw.top[j]; C.urb[j] = nw.urb[j]; if (nw.kUrb[j] > 0) urban++; top = Math.max(top, nw.top[j]); }
		}
		this.mesh.updateVerticesData('prof', P);
		this.mesh.updateVerticesData('info', I);
		this._blend = snap ? 1 : 0;
		this.stats.profiles++; this.stats.R = Math.round(this._R); this.stats.urban = urban; this.stats.top = +(Math.atan(top) * 180 / Math.PI).toFixed(2);
	},

	// A marcha de cada coluna, do anel para fora: o topo (o mais alto em ângulo) e a linha da cidade (o mais alto entre os prédios).
	*_profile(ex, ey, ez, R) {
		const N = this.N, G = this._in, O = this._out;
		const nw = this._new || (this._new = { top: new Float32Array(N), dTop: new Float32Array(N), kTop: new Float32Array(N), urb: new Float32Array(N), dUrb: new Float32Array(N), kUrb: new Float32Array(N) });
		// (começa STEP × 1,15 antes do anel: até o próximo perfil o olho anda no máximo STEP, e o que fica entre o anel e o olho de
		// lá continua coberto — o que cai para dentro do anel é desenhado nele, atrás do prédio de verdade que já está ali, do mesmo tamanho)
		const r0 = Math.max(40, R - this.STEP * 1.15);
		const W = Config.world, gS = G.S, oS = O.S, oN = O.n, rMax = Math.hypot(ex - O.cx, ez - O.cz) + O.half;
		const seaTop = -ey / Math.max(R, rMax * 0.8);        // (sem nada: a linha do mar lá longe)
		for (let i = 0; i < N; i++) {
			const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
			let top = -1e9, dTop = R, kTop = 0, urb = -1e9, dUrb = R, kUrb = 0;
			for (let r = r0; r < rMax;) {
				const x = ex + c * r, z = ez + s * r;
				let h, k;
				if (x >= W.minX && x < W.maxX && z >= W.minZ && z < W.maxZ) {
					const gi = ((x - G.x0) / gS) | 0, gj = ((z - G.z0) / gS) | 0, q = gj * G.nx + gi;
					h = G.h[q]; k = G.k[q];
					r += Math.max(9, r * 0.02);
				} else {
					const oi = ((x - O.x0) / oS) | 0, oj = ((z - O.z0) / oS) | 0;
					if (oi < 0 || oj < 0 || oi >= oN || oj >= oN) break;
					const q = oj * oN + oi;
					h = O.h[q]; k = O.k[q];
					r += Math.max(24, r * 0.028);
				}
				const sl = (h - ey) / r;
				if (sl > top) { top = sl; dTop = r; kTop = k; }
				if ((k === 1 || k === 2) && sl > urb) { urb = sl; dUrb = r; kUrb = k; }
			}
			if (top < seaTop) { top = seaTop; dTop = rMax; kTop = 0; }
			if (urb < -1e8) { urb = -10; dUrb = R; kUrb = 0; }
			nw.top[i] = top; nw.dTop[i] = dTop; nw.kTop[i] = kTop; nw.urb[i] = urb; nw.dUrb[i] = dUrb; nw.kUrb[i] = kUrb;
			if ((i & 63) === 63) yield;
		}
		nw.anchor = { x: ex, y: ey, z: ez };
	},

	// ---------------------------------------------------------------- as grades (uma vez, em fatias)
	*_build(scene) {
		const W = Config.world, S = 16, nx = Math.ceil((W.maxX - W.minX) / S), nz = Math.ceil((W.maxZ - W.minZ) / S);
		const G = this._in = { S, x0: W.minX, z0: W.minZ, nx, nz, h: new Float32Array(nx * nz), k: new Uint8Array(nx * nz) };
		// a cor do chão visto de cima (rgb) e a densidade de luz (a), em células de 8 m (o dobro da grade das alturas: nítido de cima)
		const T = 8, tx = Math.ceil((W.maxX - W.minX) / T), tz = Math.ceil((W.maxZ - W.minZ) / T), tex = new Uint8Array(tx * tz * 4);
		G.tx = tx; G.tz = tz; G.T = T;
		const R = (x, z) => {
			let h = typeof Relief !== 'undefined' ? Relief.at(x, z) : 0;
			if (typeof Corcovado !== 'undefined' && Corcovado.built) h += Corcovado.hmWorld(x, z);
			return h;
		};
		const M = typeof WorldMap !== 'undefined' ? WorldMap : null;
		if (typeof FarProxy !== 'undefined') FarProxy.prototype._colors.call({});
		const BIO = typeof FarProxy !== 'undefined' ? FarProxy.BIOME : null, B = M && M.B;
		const put = (q, c, a) => { const t = q * 4; tex[t] = Math.round(c[0] * 255); tex[t + 1] = Math.round(c[1] * 255); tex[t + 2] = Math.round(c[2] * 255); tex[t + 3] = Math.round(a * 255); };
		// o relevo
		for (let j = 0; j < nz; j++) {
			for (let i = 0; i < nx; i++) {
				const x = W.minX + (i + 0.5) * S, z = W.minZ + (j + 0.5) * S;
				G.h[j * nx + i] = Math.max(R(x, z), R(x - 5, z - 5), R(x + 5, z + 5));
			}
			if ((j & 15) === 15) yield;
		}
		// o bioma (a cor do chão)
		for (let j = 0; j < tz; j++) {
			for (let i = 0; i < tx; i++) {
				const x = W.minX + (i + 0.5) * T, z = W.minZ + (j + 0.5) * T;
				let c = [0.4, 0.55, 0.3];
				if (M && BIO && M.biome) {
					const ci = Math.max(0, Math.min(M.nx - 1, Math.floor((x - W.minX) / W.cell))), cj = Math.max(0, Math.min(M.nz - 1, Math.floor((z - W.minZ) / W.cell)));
					c = BIO[M.biome[cj * M.nx + ci]] || c;
				}
				put(j * tx + i, c, 0);
			}
			if ((j & 31) === 31) yield;
		}
		// as quadras (o chão da cidade e a luz das ruas) e os prédios (a altura do lote, a cor do telhado)
		const cellsOf = (x0, z0, x1, z1, f) => {
			const i0 = Math.max(0, Math.floor((x0 - G.x0) / S)), i1 = Math.min(nx - 1, Math.floor((x1 - G.x0) / S));
			const j0 = Math.max(0, Math.floor((z0 - G.z0) / S)), j1 = Math.min(nz - 1, Math.floor((z1 - G.z0) / S));
			for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * nx + i);
		};
		const texOf = (x0, z0, x1, z1, f) => {
			const i0 = Math.max(0, Math.floor((x0 - G.x0) / T)), i1 = Math.min(tx - 1, Math.floor((x1 - G.x0) / T));
			const j0 = Math.max(0, Math.floor((z0 - G.z0) / T)), j1 = Math.min(tz - 1, Math.floor((z1 - G.z0) / T));
			for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * tx + i);
		};
		let n = 0;
		const blocks = typeof CityGrid !== 'undefined' ? CityGrid.blocks.concat(CityGrid.extraBlocks || []) : [];
		for (const blk of blocks) {
			const s = blk.slab, gc = typeof FarProxy !== 'undefined' ? FarProxy.groundColor(blk) : [0.6, 0.59, 0.56];
			const dens = blk.district === 'favela' ? 0.75 : blk.open ? 0.15 : 0.5;
			texOf(s[0], s[1], s[2], s[3], (q) => { put(q, gc, Math.max(tex[q * 4 + 3] / 255, dens)); });
			if (!blk.open) for (const lot of blk.lots || []) {
				if (!lot.height) continue;
				const A = typeof WorldBuilder !== 'undefined' && WorldBuilder.lotAnchor ? WorldBuilder.lotAnchor(lot) : null;
				const top = (A ? A.h : R((lot.x0 + lot.x1) / 2, (lot.z0 + lot.z1) / 2)) + lot.height;
				const rc = typeof FarProxy !== 'undefined' ? FarProxy.roofColor(lot.roof) : [0.6, 0.6, 0.6];
				cellsOf(lot.x0, lot.z0, lot.x1, lot.z1, (q) => { if (top > G.h[q]) { G.h[q] = top; G.k[q] = 1; } });
				texOf(lot.x0 + 1, lot.z0 + 1, lot.x1 - 1, lot.z1 - 1, (q) => put(q, rc, 1));
			}
			if (++n % 40 === 0) yield;
		}
		// os marcos (o Cristo, o Pão de Açúcar): o alto da caixa, se ela é estreita (o morro inteiro já está no relevo)
		if (typeof DetailCuller !== 'undefined') for (const m of DetailCuller.FAR) {
			if (m.isDisposed()) continue;
			const b = m.getBoundingInfo().boundingBox, lo = b.minimumWorld, hi = b.maximumWorld;
			if (hi.x - lo.x > 90 || hi.z - lo.z > 90) continue;
			cellsOf(lo.x, lo.z, hi.x, hi.z, (q) => { if (hi.y > G.h[q]) { G.h[q] = hi.y; G.k[q] = 2; } });
		}
		this._mapTex = BABYLON.RawTexture.CreateRGBATexture(tex, tx, tz, scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
		this._mapTex.wrapU = this._mapTex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
		this._mapTex.name = 'skylineMap';
		yield;
		// FORA do mapa: a paisagem que fecha o círculo (pelo ângulo em volta do centro do mapa)
		const cx = (W.minX + W.maxX) / 2, cz = (W.minZ + W.maxZ) / 2, hx = (W.maxX - W.minX) / 2, hz = (W.maxZ - W.minZ) / 2;
		const OS = 40, half = 6800, on = Math.ceil(half * 2 / OS);
		const O = this._out = { S: OS, n: on, half, cx, cz, x0: cx - half, z0: cz - half, h: new Float32Array(on * on), k: new Uint8Array(on * on) };
		const per = Skyline._noise();
		for (let j = 0; j < on; j++) {
			for (let i = 0; i < on; i++) {
				const x = O.x0 + (i + 0.5) * OS, z = O.z0 + (j + 0.5) * OS;
				if (x >= W.minX && x < W.maxX && z >= W.minZ && z < W.maxZ) continue;
				const f = Skyline.farAt(x - cx, z - cz, hx, hz, per);
				O.h[j * on + i] = f.h; O.k[j * on + i] = f.k;
			}
			if ((j & 7) === 7) yield;
		}
	},

	// Ruído periódico no ângulo (0..1, emenda em 2π): per(θ, frequência, semente).
	_noise() {
		const T = new Map();
		const rnd = (seed, i) => { let v = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453; return v - Math.floor(v); };
		return (th, f, seed) => {
			const t = ((th / (Math.PI * 2)) % 1 + 1) % 1 * f, i = Math.floor(t), u = t - i, w = u * u * (3 - 2 * u);
			const key = seed * 1000 + f;
			let a = T.get(key);
			if (!a) { a = new Float32Array(f); for (let k = 0; k < f; k++) a[k] = rnd(seed, k); T.set(key, a); }
			return a[i % f] + (a[(i + 1) % f] - a[i % f]) * w;
		};
	},
	// A paisagem de fora do mapa em (x, z) relativos ao centro dele: { h, k } (k: 0 nada/mar, 1 prédio, 3 serra).
	farAt(x, z, hx, hz, per) {
		const rho = Math.hypot(x, z), th = Math.atan2(z, x), cs = Math.abs(Math.cos(th)), sn = Math.abs(Math.sin(th));
		const e = Math.min(cs > 1e-6 ? hx / cs : 1e9, sn > 1e-6 ? hz / sn : 1e9);          // a borda do mapa nessa direção
		let h = 0, k = 0;
		// a serra perto: ilhas e morros (60 a 680 m), com a crista recortada
		const rm = e + 650 + 1400 * per(th, 5, 1), wm = 380 + 520 * per(th, 7, 2);
		const tm = (rho - rm) / wm;
		if (tm > -1 && tm < 1) {
			const H = 60 + 620 * Math.pow(per(th, 4, 3), 1.35) * (0.72 + 0.28 * per(th, 23, 4)) * (0.86 + 0.14 * per(th, 71, 5));
			const v = H * Math.pow(1 - tm * tm, 1.3);
			if (v > h) { h = v; k = 3; }
		}
		// a serra do fundo, mais alta
		const rb = e + 2800 + 900 * per(th, 3, 6), wb = 700 + 300 * per(th, 9, 7), tb = (rho - rb) / wb;
		if (tb > -1 && tb < 1) {
			const H = 260 + 640 * per(th, 5, 8) * (0.78 + 0.22 * per(th, 37, 9));
			const v = H * Math.pow(1 - tb * tb, 1.1);
			if (v > h) { h = v; k = 3; }
		}
		// a cidade do outro lado da água: trechos de prédios na beira, antes da serra — uma base contínua (os prédios baixos, 8 a 18 m)
		// e as torres em cima (2 em cada 3 quarteirões de 60 m, 20 a 95 m), mais altas no miolo do trecho
		const urb = Math.max(0, Math.min(1, (per(th, 6, 10) - 0.5) / 0.16));
		if (urb > 0) {
			const rc = e + 240 + 360 * per(th, 9, 11), wc = 170 + 150 * per(th, 13, 12);
			if (Math.abs(rho - rc) < wc) {
				const idx = Math.floor(th * rc / 60), ring = Math.floor((rho - rc + wc) / 90), hs = (s) => { const v = Math.sin(idx * 12.9898 + ring * 39.71 + s * 78.233) * 43758.5453; return v - Math.floor(v); };
				const fall = 1 - Math.abs(rho - rc) / wc;
				const base = (8 + 10 * hs(3)) * Math.min(1, urb * 1.6);
				const tower = hs(1) < 0.66 ? (20 + 75 * Math.pow(hs(2), 1.8)) * urb * (0.5 + 0.5 * fall) : 0;
				const v = Math.max(base, tower);
				if (v > h) { h = v; k = 1; }
			}
		}
		return { h, k };
	},

	_shaders() {
		const S = BABYLON.Effect.ShadersStore;
		if (S.skylineVertexShader) return;
		S.skylineVertexShader = `
			precision highp float;
			attribute vec3 position;
			attribute vec4 prof;
			attribute vec4 info;
			uniform mat4 viewProjection;
			uniform vec4 ring;
			uniform vec4 misc;
			uniform vec4 anc0;
			uniform vec4 anc1;
			varying vec3 vW;
			varying vec4 vInfo;
			varying vec2 vD;
			void main(void) {
				// o ponto de verdade no mundo (velho e novo, cada um da sua âncora), reprojetado do olho de agora para o anel
				vec3 P0 = anc0.xyz + vec3(position.x * prof.y, prof.x * prof.y, position.z * prof.y);
				vec3 P1 = anc1.xyz + vec3(position.x * prof.w, prof.z * prof.w, position.z * prof.w);
				vec3 P = mix(P0, P1, misc.y);
				vec2 v = P.xz - ring.xz;
				float Lh = max(1.0, length(v));
				vec2 u = v / Lh;
				float Rl = ring.w * (info.y > 0.5 ? 0.992 : 1.0);
				float yTop = max(misc.x, ring.y + (P.y - ring.y) / Lh * Rl);
				vec3 w = vec3(ring.x + u.x * Rl, mix(misc.x, yTop, position.y), ring.z + u.y * Rl);
				vW = w;
				vInfo = info;
				vD = vec2(Lh, info.z * mix(prof.y, prof.w, misc.y));
				gl_Position = viewProjection * vec4(w, 1.0);
			}`;
		// ring = olho (xyz) e raio do anel · misc = base do anel (y), mistura, relógio · fogK = teto da névoa, fim da névoa
		// winP = noite das janelas, fração acesa (casas), relógio, fração acesa (escritórios) · mapP = canto e 1/tamanho da grade de dentro
		// (sem ponto e vírgula em comentário de linha uniform: o Babylon corta a linha ali)
		S.skylineFragmentShader = `
			precision highp float;
			varying vec3 vW;
			varying vec4 vInfo;
			varying vec2 vD;
			uniform vec4 ring;
			uniform vec4 misc;
			uniform vec3 fogC;
			uniform vec4 fogK;
			uniform vec3 tint;
			uniform vec3 seaC;
			uniform vec4 winP;
			uniform vec4 mapP;
			uniform float pxA;
			uniform sampler2D mapT;
			float hs(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
			// janelas acesas numa fachada em (x, y) metros, vista a d m: grade de 3,4 x 3,1 m, uma em cada célula
			vec3 windows(vec2 p, float d, float frac) {
				vec2 c = floor(p / vec2(3.4, 3.1)), f = fract(p / vec2(3.4, 3.1));
				float lit = step(hs(c), frac) * step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.75);
				float h2 = hs(c + vec2(17.3, 5.1));
				vec3 col = h2 < 0.55 ? vec3(1.0, 0.86, 0.6) : (h2 < 0.8 ? vec3(0.95, 0.95, 0.9) : vec3(0.75, 0.85, 1.0));
				float px = d * pxA;
				return col * mix(lit, frac * 0.36, smoothstep(0.9, 2.2, px));
			}
			void main(void) {
				vec3 E = ring.xyz;
				float R = ring.w;
				vec3 dv = vW - E;
				float Lh = max(1.0, length(dv.xz));
				vec3 dir = normalize(dv);
				float s = dv.y / Lh;
				float night = winP.x;
				vec3 col;
				vec3 glow = vec3(0.0);
				float D;
				float dF = vD.x;
				float kind = vInfo.x;
				float tg = dir.y < -1e-4 ? E.y / -dir.y * length(dir.xz) : 1e9;
				if (tg < dF && tg > R * 0.9) {
					D = tg;
					vec2 gp = E.xz + dir.xz / max(1e-4, length(dir.xz)) * tg;
					vec2 uv = (gp - mapP.xy) * mapP.zw;
					float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
					vec4 m = texture2D(mapT, clamp(uv, 0.0, 1.0));
					col = mix(seaC, m.rgb * tint, inside);
					float px = D * pxA;
					vec2 c = floor(gp / 7.0);
					float dens = m.a * inside;
					float lit = step(hs(c), dens * 0.42) * step(hs(c + 3.7), 0.5);
					glow = vec3(1.0, 0.78, 0.5) * mix(lit, dens * 0.11, smoothstep(0.6, 2.0, px)) * 2.2 * night;
				} else {
					D = dF;
					float yF = E.y + s * dF;
					float xF = vD.y;                                   // (o metro ao longo do arco, preso ao mundo: as fachadas não deslizam)
					if (kind > 1.5 && kind < 2.5) {
						col = vec3(0.86, 0.84, 0.8) * tint;
						glow = vec3(0.95, 0.92, 0.85) * night * 0.55;
					} else if (kind > 0.5 && kind < 1.5) {
						float b = floor(xF / 26.0), v = hs(vec2(b, 7.0));
						col = mix(vec3(0.5, 0.52, 0.56), vec3(0.74, 0.72, 0.68), v) * tint;
						col *= 0.92 + 0.08 * step(0.5, fract(xF / 26.0));
						glow = windows(vec2(xF, yF), dF, mix(winP.y, winP.w, step(0.6, v))) * night * 1.8;
					} else {
						float n = hs(floor(vec2(xF / 9.0, yF / 7.0)));
						col = mix(vec3(0.22, 0.31, 0.24), vec3(0.3, 0.36, 0.3), n) * tint;
						col = mix(col, vec3(0.42, 0.44, 0.45) * tint, smoothstep(0.55, 1.0, hs(floor(vec2(xF / 40.0, yF / 30.0)))) * 0.35);
						vec2 c = floor(vec2(xF / 6.0, yF / 5.0));
						float base = 1.0 - smoothstep(0.0, 140.0, yF);
						glow = vec3(1.0, 0.8, 0.55) * step(hs(c), 0.05 * base) * night * 1.3 * (1.0 - smoothstep(0.8, 2.0, dF * pxA));
					}
				}
				// a névoa: um pouco abaixo do teto dela no anel (a silhueta se destaca do céu) e mais densa lá longe e embaixo (o ar perto do
				// chão). Com o tempo fechado ou dentro de uma nuvem (teto 1), some tudo na névoa, como o resto.
				float far = max(0.0, D - R);
				float hz = fogK.x * (0.82 + 0.16 * (1.0 - exp(-far / 5000.0)));
				hz = mix(hz, 1.0, smoothstep(0.8, 1.0, fogK.x));
				hz = min(1.0, hz + (1.0 - smoothstep(0.0, 120.0, vW.y - misc.x - 40.0)) * 0.03);
				col = mix(col, fogC, hz);
				col += glow * (0.35 + 0.65 * (1.0 - hz));
				gl_FragColor = vec4(col, 1.0);
			}`;
	},

	dispose() {
		if (this.mesh) { this.mesh.dispose(); this.mesh = null; }
		if (this.mat) { this.mat.dispose(); this.mat = null; }
		if (this._mapTex) { this._mapTex.dispose(); this._mapTex = null; }
		this.ready = false; this.on = false; this._job = null; this._pjob = null; this._eye = null;
	},
};
