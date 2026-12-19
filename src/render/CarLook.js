// ============================================================================
// CarLook — o "acabamento" dos veículos 3D (art/CarArt3D.js): o que é COMPARTILHADO entre todos eles e assado UMA vez na abertura,
// mais a política de LOD por distância e a telemetria. Nada aqui roda dentro do render além de contas por carro no flush.
//
//   • AMBIENTE (IBL) PRÉ-FILTRADO: dois cubos com a MÁSCARA da cidade em volta — R = prédios (silhueta do horizonte), G = janelas
//     acesas, B = chão —, o NÍTIDO (32² por face: verniz, vidro, cromado liso) e o BORRADO (16², cada texel = a média de um cone de
//     ~26°: plásticos, cromado escovado). A cor sai no shader, com o céu da hora (SkyDome): de dia os prédios refletem cinza-azulados,
//     de noite escuros com as janelas acesas — um .env por hora do dia sem guardar nenhum. Sem mipmaps e lidos sem viés: o "borrado
//     pela rugosidade" já vem assado (o viés de mip por pixel custava mais que o shader antigo inteiro na medição) e nada depende de
//     derivadas dentro dos ifs por material. Só o LOD 0 lê os cubos. Os dois juntos: ~30 KB de vídeo, para todos os carros.
//   • DETALHE: uma textura 128² repetível — R = relevo fino da tinta ("casca de laranja", em metros × 1/AMP), G = sujeira (manchas
//     grandes), B = flocos metálicos (um valor por célula), A = riscos finos. O relevo é aplicado no shader por GRADIENTE DE SUPERFÍCIE
//     (Mikkelsen, "Bump Mapping Unparametrized Surfaces on the GPU"): a orientação sai da própria geometria (derivadas de tela), sem
//     tangentes nem convenção de verde para cima/para baixo — não existe mapa invertido possível. checkBump() confere isso no CPU.
//   • LOD (lodOf): 0 = o carro do jogador e os de perto (cidade refletida, relevo, flocos, sujeira, refletor das lentes, AO das
//     caixas de roda), 1 = meia distância (céu analítico, refletor, AO), 2 = longe (céu analítico, sem detalhe) — e o ator
//     de LOD 2 anima a suspensão a cada 3 quadros (Car3DActor.animate). O nível vai na instância (linha da pintura + 1024 × lod).
//   • TELEMETRIA (telemetry): carros por LOD, desenhos dos carros, materiais/texturas da cena, desenhos e malhas do quadro, tempo de
//     quadro — o painel `?perf` (RenderStats) e a aba INFO do modo dev mostram uma linha com isso.
// ============================================================================

const CarLook = {
	ENV_PX: 32,
	BLUR_PX: 16,
	BLUR_CONE: 0.45,             // rad: meio ângulo do cone que cada texel do cubo borrado média
	DETAIL_PX: 128,
	AMP: 0.0012,                 // m: altura do relevo da tinta para R = 1 (o shader multiplica)
	// distâncias (m, do foco da câmera) — o carro do jogador é sempre LOD 0
	LOD_NEAR: 32,
	LOD_MID: 80,
	_scene: null,
	env: null,
	envBlur: null,
	detail: null,
	counts: [0, 0, 0],           // carros por LOD no último quadro (CarArt3D.flush)
	bakeMs: 0,

	// Assa o cubo e a textura de detalhe (uma vez por cena).
	init(scene) {
		if (this._scene === scene && this.env) return;
		const t0 = performance.now();
		this._scene = scene;
		const S = this._skyline(512);
		this.env = this._envCube(scene, 'carEnvCube', this.ENV_PX, S, 0, 1);
		this.envBlur = this._envCube(scene, 'carEnvBlur', this.BLUR_PX, S, this.BLUR_CONE, 48);
		this.detail = this._detailTex(scene);
		this.bakeMs = performance.now() - t0;
	},

	// ---------------------------------------------------------------- LOD
	// d2 = distância² ao foco da câmera; hero = o carro do jogador (ou o da garagem).
	lodOf(d2, hero) {
		if (hero) return 0;
		if (d2 < this.LOD_NEAR * this.LOD_NEAR) return 0;
		return d2 < this.LOD_MID * this.LOD_MID ? 1 : 2;
	},
	resetCounts() { this.counts[0] = this.counts[1] = this.counts[2] = 0; },

	// ---------------------------------------------------------------- telemetria
	// Retrato do custo dos veículos e da cena (o lado da GPU vem do RenderStats quando ele está ligado).
	telemetry() {
		const sc = this._scene, c = typeof CarArt3D !== 'undefined' && CarArt3D._scene ? CarArt3D.count() : { cars: 0, calls: 0, live: 0, models: 0 };
		const r = typeof RenderStats !== 'undefined' && RenderStats.on ? RenderStats.sample() : null;
		const contact = typeof CarArt3D !== 'undefined' && CarArt3D._ct && CarArt3D._ct.n ? 1 : 0;
		const carMats = sc ? sc.materials.filter((m) => /^car3d|^carContact/.test(m.name)).length : 0;
		const perf = typeof Perf !== 'undefined' ? Perf : null;
		return {
			cars: c.cars, live: c.live, lod: this.counts.slice(), carDraws: c.calls + contact, models: c.models,
			carMaterials: carMats, sharedTextures: (this.env ? 1 : 0) + (this.envBlur ? 1 : 0) + (this.detail ? 1 : 0), sharedKB: Math.round(this.vramBytes() / 1024),
			materials: sc ? sc.materials.length : 0, textures: sc ? sc.textures.length : 0,
			drawCalls: r ? r.drawCalls : null, activeMeshes: sc ? sc.getActiveMeshes().length : 0,
			frameMs: perf ? perf.frameAvg : null, gpuMs: r ? r.gpuMs : null, bakeMs: Math.round(this.bakeMs),
		};
	},
	// Linha curta para os painéis.
	hudLine() {
		const t = this.telemetry(), f = (v, n = 1) => (v == null ? '—' : v.toFixed(n));
		return `carros ${t.cars}/${t.live} (LOD ${t.lod.join('/')}) · ${t.carDraws} desenhos · ${t.carMaterials} materiais · ambiente ${t.sharedKB} KB · quadro ${f(t.frameMs)} ms`;
	},
	// Memória de vídeo das texturas compartilhadas (os cubos sem mipmaps, o detalhe com).
	vramBytes() {
		const e = this.ENV_PX, b = this.BLUR_PX, d = this.DETAIL_PX;
		return (this.env ? e * e * 4 * 6 : 0) + (this.envBlur ? b * b * 4 * 6 : 0) + (this.detail ? d * d * 4 : 0) * 4 / 3;
	},

	// ---------------------------------------------------------------- relevo: conferência da orientação
	// A mesma conta do shader (gradiente de superfície), no CPU, num plano z = 0 visto de +z com um MORRO no meio: o normal à direita
	// do morro tem que apontar para a direita (+x) e o de cima para cima (+y) — "para fora" do morro. true = orientação certa.
	checkBump() {
		const h = (x, y) => Math.exp(-(x * x + y * y) * 8);            // morro (alto no meio)
		const at = (x, y) => {
			const e = 1e-3, N = [0, 0, 1];
			const dpdx = [e, 0, 0], dpdy = [0, e, 0];                   // a "tela" anda em x e em y
			const dhdx = h(x + e, y) - h(x, y), dhdy = h(x, y + e) - h(x, y);
			const r1 = this._cross(dpdy, N), r2 = this._cross(N, dpdx), det = this._dot(dpdx, r1);
			const g = r1.map((v, i) => Math.sign(det) * (dhdx * v + dhdy * r2[i]));
			const n = N.map((v, i) => Math.abs(det) * v - g[i]), l = Math.hypot(...n);
			return n.map((v) => v / l);
		};
		const right = at(0.3, 0), up = at(0, 0.3), left = at(-0.3, 0);
		return right[0] > 0.05 && up[1] > 0.05 && left[0] < -0.05 && right[2] > 0 && up[2] > 0;
	},
	_cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; },
	_dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; },

	// ---------------------------------------------------------------- texturas assadas
	// Gerador pseudoaleatório fixo (a mesma cidade refletida a cada abertura).
	_rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); },

	// Horizonte da cidade: por azimute (n colunas em volta), a altura angular dos prédios (sen da elevação) e a semente das janelas.
	_skyline(n) {
		const R = this._rng(9127), top = new Float32Array(n), win = new Float32Array(n), near = new Uint8Array(n);
		// duas camadas: os prédios do fundo (baixos e largos) e os da frente (mais altos, mais estreitos)
		for (const [lo, hi, wMin, wMax, layer] of [[0.06, 0.2, 10, 26, 0], [0.12, 0.42, 4, 12, 1]]) {
			let i = Math.floor(R() * n);
			for (let left = n; left > 0;) {
				const w = Math.min(left, Math.round(wMin + R() * (wMax - wMin))), gap = layer ? Math.round(R() * 5) : 0;
				const t = lo + (hi - lo) * Math.pow(R(), 1.6), sd = R();
				for (let k = 0; k < w; k++, i++) {
					const j = i % n;
					if (t > top[j]) { top[j] = t; win[j] = sd; near[j] = layer; }
				}
				i += gap; left -= w + gap;
			}
		}
		return { top, win, near };
	},

	// A máscara da cidade numa direção (x, y, z normalizada): [prédio 0..1, janela acesa 0..1, chão 0..1].
	_mask(x, y, z, S) {
		const AZ = S.top.length, a = (Math.atan2(x, z) / (2 * Math.PI) + 1) % 1, col = Math.floor(a * AZ) % AZ;
		if (y < 0) return [0, 0, 1];
		if (y >= S.top[col]) return [0, 0, 0];
		// janelas: grade (colunas pelo azimute, andares pela elevação), ~40% acesas, sorteadas por prédio
		const fl = Math.floor(y * 90), cx = Math.floor(a * AZ * 1.6);
		const on = this._hash(cx * 7.1 + fl * 13.3 + S.win[col] * 97) > 0.6 && (a * AZ * 1.6) % 1 > 0.3 && (y * 90) % 1 > 0.35;
		return [S.near[col] ? 1 : 0.8, on ? 1 : 0, 0];
	},

	// Cubo da cidade (RGBA = a máscara): faces na ordem do GL (+X, −X, +Y, −Y, +Z, −Z), direção de cada texel pela tabela do GL.
	// cone > 0: cada texel é a média de K direções espalhadas num cone de meio ângulo `cone` em volta dele (o pré-filtro).
	_envCube(scene, name, N, S, cone, K) {
		const faces = [], R = this._rng(77), jit = [];
		for (let k = 0; k < K; k++) {                                     // (o mesmo leque para todos os texels: disco de Vogel)
			const r = cone * Math.sqrt((k + 0.5) / K), t = k * 2.39996;
			jit.push([Math.cos(t) * r, Math.sin(t) * r]);
		}
		if (!cone) jit[0] = [0, 0];
		const dir = (f, sc, tc) => [[1, -tc, -sc], [-1, -tc, sc], [sc, 1, tc], [sc, -1, -tc], [sc, -tc, 1], [-sc, -tc, -1]][f];
		for (let f = 0; f < 6; f++) {
			const d = new Uint8Array(N * N * 4);
			for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
				let [x, y, z] = dir(f, (2 * u + 1) / N - 1, (2 * v + 1) / N - 1);
				const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
				// base ortonormal em volta da direção (para espalhar o cone)
				const ux = Math.abs(y) < 0.99 ? 0 : 1, uy = Math.abs(y) < 0.99 ? 1 : 0;
				let tx = uy * z, ty = -ux * z, tz = ux * y - uy * x; const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
				const bx = y * tz - z * ty, by = z * tx - x * tz, bz = x * ty - y * tx;
				let m0 = 0, m1 = 0, m2 = 0;
				for (const [p, q] of jit) {
					let sx = x + tx * p + bx * q, sy = y + ty * p + by * q, sz = z + tz * p + bz * q;
					const sl = Math.hypot(sx, sy, sz), m = this._mask(sx / sl, sy / sl, sz / sl, S);
					m0 += m[0]; m1 += m[1]; m2 += m[2];
				}
				const o = (v * N + u) * 4, k = 255 / jit.length;
				d[o] = Math.round(m0 * k); d[o + 1] = Math.round(m1 * k); d[o + 2] = Math.round(m2 * k); d[o + 3] = 255;
			}
			faces.push(d);
		}
		if (!cone) this.envFaces = faces;          // (o teste confere a orientação: o +Y é só céu, o −Y é só chão)
		const t = new BABYLON.RawCubeTexture(scene, faces, N, BABYLON.Constants.TEXTUREFORMAT_RGBA, BABYLON.Constants.TEXTURETYPE_UNSIGNED_BYTE, false, false, BABYLON.Texture.BILINEAR_SAMPLINGMODE);
		t.name = name;
		return t;
	},
	_hash(x) { const s = Math.sin(x * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); },

	// Textura de detalhe repetível (todas as contas periódicas no tamanho dela: emenda invisível).
	_detailTex(scene) {
		const P = this.DETAIL_PX, d = new Uint8Array(P * P * 4), R = this._rng(4242);
		// ruído de valor periódico: grade g×g de valores sorteados, interpolada com smoothstep
		const grid = (g) => { const a = new Float32Array(g * g); for (let i = 0; i < a.length; i++) a[i] = R(); return a; };
		const noise = (G, g, x, y) => {
			const fx = x * g, fy = y * g, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
			const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), at = (i, j) => G[((j % g + g) % g) * g + ((i % g + g) % g)];
			const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), e = at(ix + 1, iy + 1);
			return (a + (b - a) * sx) + ((c + (e - c) * sx) - (a + (b - a) * sx)) * sy;
		};
		const peel = [grid(32), grid(64)], dirt = [grid(4), grid(8), grid(16)], scr = grid(128);
		for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
			const u = x / P, v = y / P, o = (y * P + x) * 4;
			const h = noise(peel[0], 32, u, v) * 0.65 + noise(peel[1], 64, u, v) * 0.35;
			const g = noise(dirt[0], 4, u, v) * 0.55 + noise(dirt[1], 8, u, v) * 0.3 + noise(dirt[2], 16, u, v) * 0.15;
			// riscos: linhas finas quase horizontais (o carro roça de lado), raras
			const line = Math.abs(((v * 23 + noise(dirt[1], 8, u, v) * 1.7) % 1) - 0.5) < 0.012 && scr[(y % 128) * 128 + (x >> 3) % 128] > 0.72 ? 1 : 0;
			d[o] = Math.round(h * 255);
			d[o + 1] = Math.round(Math.min(1, Math.max(0, (g - 0.35) * 2.2)) * 255);
			d[o + 2] = Math.round(R() * 255);
			d[o + 3] = line * 255;
		}
		const t = new BABYLON.RawTexture(d, P, P, BABYLON.Constants.TEXTUREFORMAT_RGBA, scene, true, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
		t.name = 'carDetail';
		t.wrapU = t.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
		return t;
	},

	dispose() {
		for (const t of [this.env, this.envBlur, this.detail]) if (t) t.dispose();
		this.env = this.envBlur = this.detail = this._scene = this.envFaces = null;
	},
};
