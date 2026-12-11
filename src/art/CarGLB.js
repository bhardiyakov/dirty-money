// ============================================================================
// CarGLB — CARROS EM GLB (assets/cars/glb/*.glb, feitos fora do jogo — Tripo, Blender…) no lugar do modelo do gerador procedural, com
// TUDO o que o carro do jogo tem: a mesma malha por instâncias e o mesmo material (CarArt3D), a pintura da tabela (CarSheet.PAINTS:
// o trânsito sai de várias cores), as rodas que rolam e esterçam, a suspensão, os amassados, as peças que abrem, pendem e caem
// (capô, porta-malas, 4 portas, para-choques — CarParts), os vidros que estilhaçam e os FARÓIS e LANTERNAS que acendem (CarLights).
//
// O GLB é convertido NA CARGA DA PÁGINA (antes do trânsito: CarArt3D.ready espera) para o formato do CarArt3D (o que o _read devolve
// de uma seção do binário: posições, normais, material e peça por vértice, índices) — o resto do CarArt3D não sabe que veio de um GLB.
//
//   • EIXOS: o glTF tem a frente em +Z e a direita do carro em −X (mão direita); o jogo, +X à direita → x espelhado (o espelho
//     e a mão esquerda do Babylon se anulam: a ordem dos triângulos fica a do arquivo). Escala: o comprimento do modelo
//     que ele substitui (a física, a colisão e as vagas continuam as mesmas). A base das rodas vai para y = 0.
//   • RODAS: as 4 peças redondas nos cantos, embaixo (cada roda uma peça no GLB). A da frente à direita vira a roda do modelo (o
//     CarArt3D copia nos 4 cantos e gira a da esquerda 180°); o pneu (a borda, escura) ganha os sulcos, o aro é metal.
//   • COR: a TEXTURA do GLB vai para o shader do carro (tipo 13: o UV vai no xy do atributo wc da carroceria, que ela não usa) e cada
//     PIXEL é decidido lá: lataria (claro, pouco saturado) vira a PINTURA DA TABELA × o claro/escuro da textura (os frisos, as frestas
//     e o sombreado do modelo continuam em qualquer cor); escuro acima da cintura vira VIDRO (reflete o céu, estilhaça); o resto
//     (plásticos, grade, placa, os detalhes) fica com a cor da textura. O mesmo teste roda aqui na carga (_texel) para achar as lentes.
//   • FARÓIS e LANTERNAS EM 3D: o CONTORNO de cada lâmpada vem das fotos de referência (MODELS[id].lamps: frente/trás e lado, em
//     pixels). A lataria é recortada pelos dois contornos (o pedaço exato dentro da lâmpada, com a curva da quina) e sai 2 cm como
//     LENTE, com uma moldura escura na borda: farol (com a seta âmbar no canto) e lanterna (com a ré branca em cima) — acendem à noite,
//     no freio, na seta e na ré, quebram na batida. Sem contorno, a lente sai da textura. As luzes do CarLights vão para o meio delas.
//   • PEÇAS: cortadas pela forma do carro (cada triângulo pelo centro): capô (na frente do para-brisa, em cima), porta-malas (atrás do
//     vidro traseiro), portas (as laterais entre as caixas de roda, até o alto da janela; dianteira e traseira separadas na coluna do
//     meio) e para-choques (as pontas, embaixo). Cada uma com a dobradiça, como as do gerador (tools/carros3d/parts.js).
//
// Para pôr outro carro: o arquivo em assets/cars/glb/ e uma linha em MODELS (id do modelo do jogo que ele substitui → arquivo).
// `?carglb=0` desliga (volta o modelo do gerador).
// ============================================================================

const CarGLB = {
	MODELS: {
		// HB20 sedã (o modelo do jogo dele: o "sedã compacto" — mesmas medidas, preço, cores e lugar no trânsito)
		sedan_popular: {
			url: './assets/cars/glb/hb20.glb', name: 'HB20 sedã',
			// O CONTORNO dos faróis e das lanternas, medido nas fotos de referência (pixels; o farol e a lanterna de UM lado — o outro é o
			// espelho). Cada vista diz onde ficam nela o meio e a meia largura do carro (frente/trás) ou a frente e a traseira (lado), o
			// chão e o teto: assim os pontos viram metros no modelo, qualquer que seja o tamanho da foto. A lente é o pedaço da lataria
			// que cai DENTRO do contorno de frente (ou de trás) E do de lado (o farol dobra a quina do para-lama). Os contornos passam
			// da silhueta onde a lente dobra para a outra vista (o lado de fora na vista de frente, a ponta na vista de lado).
			lamps: {
				views: { front: { cx: 432, hw: 324, gy: 918, roof: 362 }, rear: { cx: 432, hw: 324, gy: 918, roof: 362 }, side: { f: 50, r: 815, gy: 780, roof: 497 } },
				head: {
					front: [[160, 567], [190, 590], [220, 612], [257, 640], [270, 655], [260, 675], [250, 685], [195, 672], [157, 664], [118, 662], [98, 630], [100, 575], [140, 558]],
					side: [[35, 626], [60, 627], [90, 620], [127, 613], [165, 608], [188, 611], [152, 624], [115, 640], [100, 652], [80, 660], [35, 664]],
					// a SETA (âmbar): o canto de dentro, embaixo (|x| < x e y < y, em pixels da vista de frente)
					amber: { x: 228, y: 650 },
				},
				tail: {
					rear: [[148, 532], [200, 542], [250, 553], [262, 562], [280, 582], [290, 601], [285, 607], [200, 606], [160, 611], [118, 612], [100, 575], [112, 534]],
					side: [[722, 586], [740, 582], [790, 582], [835, 584], [835, 616], [780, 618], [760, 611], [738, 599], [724, 591]],
					// a luz de RÉ (branca): a faixa de cima (y acima deste, em pixels da vista de trás) e de trás (z depois deste, na vista de lado)
					white: { y: 566, z: 772 },
				},
			},
		},
	},
	LENS: 0.02,              // quanto a lente do farol/lanterna sai da lataria (m)
	loaded: {},              // id → { tris, ms }

	get on() {
		if (typeof location !== 'undefined' && /[?&]carglb=0\b/.test(location.search)) return false;
		return typeof AssetIO !== 'undefined' && AssetIO.available !== false;
	},

	// Carrega e registra todos (CarArt3D.load espera isto antes de liberar o trânsito). Falhou um: fica o modelo do gerador.
	load() {
		if (this._p) return this._p;
		if (!this.on) return (this._p = Promise.resolve());
		return (this._p = Promise.all(Object.entries(this.MODELS).map(([id, M]) => this._one(id, M).catch((e) => console.warn('[CARRO GLB] não carregou', id, e)))));
	},
	async _one(id, M) {
		const t0 = performance.now(), bytes = await AssetIO.bytes(M.url);
		if (!bytes) { console.warn('[CARRO GLB] arquivo não encontrado:', M.url); return; }
		const G = this.parse(bytes), img = G.image ? await this._pixels(G.image) : null;
		CarArt3D.available();                                                  // (monta a lista dos modelos do gerador)
		const D0 = CarArt3D._defs && CarArt3D._defs[id];
		if (!D0) { console.warn('[CARRO GLB] modelo do jogo desconhecido:', id); return; }
		const D = this.convert(G, img, D0, id, M);
		CarArt3D._defs[id] = D;
		if (CarArt3D._models[id]) { CarArt3D._models[id].mesh.dispose(); CarArt3D._models[id].buf.dispose(); delete CarArt3D._models[id]; }
		this.loaded[id] = { tris: D._tris, ms: Math.round(performance.now() - t0), parts: Object.keys(D.parts).length };
		console.log(`[CARRO GLB] ${id} ← ${M.url}: ${D._tris} triângulos, ${Object.keys(D.parts).length} peças, ${this.loaded[id].ms} ms`);
	},

	// ---------------------------------------------------------------- GLB → triângulos no mundo do arquivo (por nó/peça)
	parse(buf) {
		const dv = new DataView(buf);
		if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('não é GLB');
		const jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
		const binOff = 20 + jl + 8;
		const TY = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
		const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
		const acc = (i) => {
			const a = J.accessors[i], v = J.bufferViews[a.bufferView], C = TY[a.componentType], nc = NC[a.type], es = C.BYTES_PER_ELEMENT;
			const stride = v.byteStride || nc * es, base = binOff + (v.byteOffset || 0) + (a.byteOffset || 0), out = new Float32Array(a.count * nc);
			const view = new DataView(buf), get = { 1: (o) => (C === Int8Array ? view.getInt8(o) : view.getUint8(o)), 2: (o) => (C === Int16Array ? view.getInt16(o, true) : view.getUint16(o, true)), 4: (o) => (C === Float32Array ? view.getFloat32(o, true) : view.getUint32(o, true)) }[es];
			for (let k = 0; k < a.count; k++) for (let c = 0; c < nc; c++) out[k * nc + c] = get(base + k * stride + c * es);
			if (a.normalized) { const d = C === Uint8Array ? 255 : C === Int8Array ? 127 : C === Uint16Array ? 65535 : 32767; for (let k = 0; k < out.length; k++) out[k] = Math.max(-1, out[k] / d); }
			return out;
		};
		// matrizes 4×4 (coluna) dos nós
		const mul = (a, b) => { const r = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; r[i * 4 + j] = s; } return r; };
		const trs = (n) => {
			if (n.matrix) return Float32Array.from(n.matrix);
			const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
			return Float32Array.from([(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, t[0], t[1], t[2], 1]);
		};
		const parts = [];
		const walk = (ni, Mp) => {
			const n = J.nodes[ni], M = mul(Mp, trs(n));
			if (n.mesh !== undefined) for (const pr of J.meshes[n.mesh].primitives) {
				if (pr.mode !== undefined && pr.mode !== 4) continue;
				const P = acc(pr.attributes.POSITION), nv = P.length / 3, Nn = pr.attributes.NORMAL !== undefined ? acc(pr.attributes.NORMAL) : null, UV = pr.attributes.TEXCOORD_0 !== undefined ? acc(pr.attributes.TEXCOORD_0) : null;
				const I = pr.indices !== undefined ? acc(pr.indices) : Float32Array.from({ length: nv }, (_, i) => i);
				const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3);
				for (let i = 0; i < nv; i++) {
					const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
					pos[i * 3] = M[0] * x + M[4] * y + M[8] * z + M[12]; pos[i * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; pos[i * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
					if (Nn) { const a = Nn[i * 3], b = Nn[i * 3 + 1], c = Nn[i * 3 + 2]; let u = M[0] * a + M[4] * b + M[8] * c, v = M[1] * a + M[5] * b + M[9] * c, w = M[2] * a + M[6] * b + M[10] * c; const l = Math.hypot(u, v, w) || 1; nor[i * 3] = u / l; nor[i * 3 + 1] = v / l; nor[i * 3 + 2] = w / l; }
				}
				if (!Nn) this._normals(pos, I, nor);
				parts.push({ name: n.name || 'peça' + ni, pos, nor, uv: UV, idx: Uint32Array.from(I) });
			}
			for (const c of n.children || []) walk(c, M);
		};
		const S = J.scenes[J.scene || 0];
		for (const r of S.nodes) walk(r, Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
		// a textura de cor (a 1ª que algum material usa)
		let image = null;
		const mt = (J.materials || []).find((m) => m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture);
		if (mt) {
			const im = J.images[J.textures[mt.pbrMetallicRoughness.baseColorTexture.index].source], v = J.bufferViews[im.bufferView];
			image = { mime: im.mimeType || 'image/jpeg', bytes: new Uint8Array(buf, binOff + (v.byteOffset || 0), v.byteLength) };
		}
		return { parts, image };
	},
	_normals(pos, I, nor) {
		for (let t = 0; t < I.length; t += 3) {
			const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
			const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
			for (const k of [a, b, c]) { nor[k] += nx; nor[k + 1] += ny; nor[k + 2] += nz; }
		}
		for (let i = 0; i < nor.length; i += 3) { const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1; nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l; }
	},
	async _pixels(im) {
		const bmp = await createImageBitmap(new Blob([im.bytes], { type: im.mime }));
		const W = bmp.width, H = bmp.height, cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
		const g = cv.getContext('2d');
		g.drawImage(bmp, 0, 0);
		return { W, H, d: g.getImageData(0, 0, W, H).data };
	},
	// ---------------------------------------------------------------- o que é cada pixel da textura (o MESMO teste do shader: CarArt3D, tipo 13)
	// pnt: quanto é lataria (claro e pouco saturado, perto do tom de referência) · vidro: escuro, acima da cintura · farol: não é lataria
	// e fica na frente, na altura e no canto dos faróis · lanterna: vermelho, atrás. g = as medidas (glbU/glbV/glbW do shader).
	_texel(t, x, y, z, g) {
		const tl = 0.3 * t[0] + 0.59 * t[1] + 0.11 * t[2], mx = Math.max(t[0], t[1], t[2]), ts = (mx - Math.min(t[0], t[1], t[2])) / Math.max(mx, 0.02);
		const ss = (a, b, v) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
		const pnt = (1 - ss(0.18, 0.3, ts)) * ss(g.ref * 0.4, g.ref * 0.62, tl);
		const head = z > g.zF && y > g.yLo && y < g.yHi && Math.abs(x) > g.xMin && pnt < 0.5 && tl < g.ref * 0.8;
		const tail = z < g.zR && t[0] > 0.22 && t[0] > t[1] * 1.5 && t[0] > t[2] * 1.3;
		const glass = !head && pnt < 0.5 && tl < g.ref * 0.5 && y > g.waist;
		return head ? 6 : tail ? 7 : glass ? 3 : pnt > 0.5 ? 1 : 0;
	},
	_texAt(img, u, v) {
		if (!img) return [0.7, 0.7, 0.7];
		const { W, H, d } = img, x = Math.min(W - 1, Math.max(0, Math.floor(u * W))), y = Math.min(H - 1, Math.max(0, Math.floor(v * H))), o = (y * W + x) * 4;
		return [d[o] / 255, d[o + 1] / 255, d[o + 2] / 255];
	},
	// A fração de cada tipo na ÁREA do triângulo (pontos espalhados pelo triângulo, na textura e no espaço)
	_triKinds(img, P, U, I, t, g) {
		const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2], cnt = [0, 0, 0, 0, 0, 0, 0, 0], S = 5;
		let n = 0;
		for (let i = 0; i <= S; i++) for (let j = 0; j <= S - i; j++) {
			const wa = (i + 0.33) / (S + 1), wb = (j + 0.33) / (S + 1), wc = 1 - wa - wb;
			if (wc < 0) continue;
			const f = (A, k, d) => A[a * d + k] * wa + A[b * d + k] * wb + A[c * d + k] * wc;
			const k = this._texel(this._texAt(img, f(U, 0, 2), f(U, 1, 2)), f(P, 0, 3), f(P, 1, 3), f(P, 2, 3), g);
			cnt[k]++; n++;
		}
		return cnt.map((v) => v / Math.max(1, n));
	},

	// ---------------------------------------------------------------- conversão para o modelo do CarArt3D
	convert(G, img, D0, id, M) {
		const parts = G.parts;
		let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
		for (const p of parts) for (let i = 0; i < p.pos.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p.pos[i + c]); mx[c] = Math.max(mx[c], p.pos[i + c]); }
		const bb = (p) => { const a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.pos.length; i += 3) for (let c = 0; c < 3; c++) { a[c] = Math.min(a[c], p.pos[i + c]); b[c] = Math.max(b[c], p.pos[i + c]); } return { a, b, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], s: [b[0] - a[0], b[1] - a[1], b[2] - a[2]] }; };
		// RODAS: peças quase redondas de lado (altura ≈ comprimento), encostadas no chão, para fora do meio
		const lenF = mx[2] - mn[2], wheels = [];
		for (const p of parts) {
			const B = bb(p);
			if (B.a[1] > mn[1] + lenF * 0.02 || B.s[1] < lenF * 0.08 || Math.abs(B.s[1] / B.s[2] - 1) > 0.25 || Math.abs(B.c[0] - (mn[0] + mx[0]) / 2) < (mx[0] - mn[0]) * 0.25) continue;
			wheels.push({ p, B });
		}
		if (wheels.length !== 4) throw new Error('esperava 4 rodas separadas, achei ' + wheels.length);
		const s = D0.len / lenF, oy = Math.min(...wheels.map((w) => w.B.a[1])), cx0 = (mn[0] + mx[0]) / 2, cz0 = (mn[2] + mx[2]) / 2;
		// do arquivo para o jogo: x espelhado (a direita do carro, −X no glTF, vira +X), metros, rodas no chão, centrado
		const X = (x) => -(x - cx0) * s, Y = (y) => (y - oy) * s, Z = (z) => (z - cz0) * s;
		const wg = wheels.map((w) => ({ ...w, x: X(w.B.c[0]), y: Y(w.B.c[1]), z: Z(w.B.c[2]), R: w.B.s[1] * s / 2, tw: w.B.s[0] * s }));
		const R = wg.reduce((a, w) => a + w.R, 0) / 4, TW = wg.reduce((a, w) => a + w.tw, 0) / 4;
		const zFw = wg.filter((w) => w.z > 0).reduce((a, w, _, L) => a + w.z / L.length, 0), zRw = wg.filter((w) => w.z < 0).reduce((a, w, _, L) => a + w.z / L.length, 0);
		const xW = wg.reduce((a, w) => a + Math.abs(w.x), 0) / 4;
		const tmpl = wg.find((w) => w.x > 0 && w.z > 0) || wg[0];

		// ---- os vértices (uma lista), já no jogo, com o UV da textura
		const P = [], N = [], U = [], I = [];
		const add = (p, wheelOf) => {
			const base = P.length / 3, nv = p.pos.length / 3;
			for (let i = 0; i < nv; i++) {
				let x = X(p.pos[i * 3]), y = Y(p.pos[i * 3 + 1]), z = Z(p.pos[i * 3 + 2]);
				if (wheelOf) { x -= wheelOf.x; y -= wheelOf.y; z -= wheelOf.z; }
				P.push(x, y, z); N.push(-p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]);
				U.push(p.uv ? p.uv[i * 2] : 0.5, p.uv ? p.uv[i * 2 + 1] : 0.5);
			}
			const out = [];
			for (let t = 0; t < p.idx.length; t += 3) out.push(base + p.idx[t], base + p.idx[t + 1], base + p.idx[t + 2]);      // (espelhado E de mão esquerda: a ordem do glTF já serve)
			return out;
		};
		const wheelIdx = add(tmpl.p, tmpl);
		const wP = P.splice(0), wN = N.splice(0), wU = U.splice(0);
		for (const p of parts) if (!wheels.some((w) => w.p === p)) I.push(...add(p, null));
		const nv = P.length / 3, hl = D0.len / 2;
		let H = 0, hw = 0, hwAll = 0;
		for (let i = 0; i < nv; i++) H = Math.max(H, P[i * 3 + 1]);
		// a meia largura da LATARIA (sem os retrovisores: o que está abaixo de 55% da altura)
		for (let i = 0; i < nv; i++) { hwAll = Math.max(hwAll, Math.abs(P[i * 3])); if (P[i * 3 + 1] < H * 0.55) hw = Math.max(hw, Math.abs(P[i * 3])); }
		// o tom de referência da lataria (claro, pouco saturado): o meio-alto dos pixels assim na textura usada
		const ls = [];
		for (let i = 0; i < nv; i++) { const t = this._texAt(img, U[i * 2], U[i * 2 + 1]), l = 0.3 * t[0] + 0.59 * t[1] + 0.11 * t[2], m = Math.max(...t); if (m > 0.02 && (m - Math.min(...t)) / m < 0.2 && l > 0.3) ls.push(l); }
		ls.sort((a, b) => a - b);
		const g = { ref: ls.length ? ls[Math.floor(ls.length * 0.6)] : 0.7, waist: H * 0.6, zF: hl * 0.72, zR: -hl * 0.8, yLo: Math.max(R * 1.3, H * 0.4), yHi: H * 0.72, xMin: hw * 0.38 };
		// a CINTURA (a base das janelas): os triângulos de lado que são mais vidro
		const nt = I.length / 3, fr = [];
		const cen = (t) => { const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3; return [(P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3]; };
		const nrm = (t) => { let x = 0, y = 0, z = 0; for (let k = 0; k < 3; k++) { const v = I[t * 3 + k] * 3; x += N[v]; y += N[v + 1]; z += N[v + 2]; } const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
		const g0 = { ...g, waist: H * 0.45 };
		const sideY = [], glassZ = [];
		for (let t = 0; t < nt; t++) {
			const f = this._triKinds(img, P, U, I, t, g0), c = cen(t), n = nrm(t);
			if (f[3] > 0.6 && c[1] > H * 0.45) { glassZ.push(c[2]); if (Math.abs(n[0]) > 0.5) sideY.push(c[1]); }
		}
		sideY.sort((a, b) => a - b); glassZ.sort((a, b) => a - b);
		if (sideY.length > 3) g.waist = sideY[Math.floor(sideY.length * 0.05)] - 0.04;
		const yWin = sideY.length ? sideY[Math.floor(sideY.length * 0.95)] : H * 0.88;
		const zH = glassZ.length ? glassZ[Math.floor(glassZ.length * 0.985)] : hl * 0.4;          // a base do para-brisa
		const zT = glassZ.length ? glassZ[Math.floor(glassZ.length * 0.015)] : -hl * 0.45;       // a base do vidro traseiro
		for (let t = 0; t < nt; t++) fr.push(this._triKinds(img, P, U, I, t, g));

		// ---- as PEÇAS (pelo centro de cada triângulo)
		const yBump = Math.max(0.35, Math.min(0.6, g.waist - 0.12)), dB = Math.min(0.36, D0.len * 0.08);
		const zA = zFw - R * 1.15, zC = zRw + R * 1.15, zB = zA - (zA - zC) * 0.5;               // portas: da caixa de roda da frente à de trás, a coluna do meio
		const triPart = new Uint8Array(nt);
		for (let t = 0; t < nt; t++) {
			const [x, y, z] = cen(t), n = nrm(t);
			let code = 0;
			if (z > hl - dB && y < yBump + 0.04) code = 13;
			else if (z < -hl + dB && y < yBump + 0.04) code = 14;
			else if (z > zH + 0.02 && y > yBump && n[1] > 0.35 && Math.abs(x) < hw * 0.92) code = 7;
			else if (z < zT - 0.02 && y > yBump && (n[1] > 0.35 || (n[2] < -0.5 && y > yBump + 0.08)) && Math.abs(x) < hw * 0.92 && fr[t][7] < 0.3) code = 8;
			else if (Math.abs(n[0]) > 0.45 && Math.abs(x) > hw * 0.55 && y > R * 0.75 && y < yWin + 0.03 && z < zA + 0.05 && z > zC - 0.05) code = (z > zB ? 9 : 11) + (x > 0 ? 1 : 0);
			triPart[t] = code;
		}
		// a peça de cada vértice: o vértice dividido entre duas peças é duplicado (cada peça leva o triângulo inteiro)
		const KK = new Array(nv).fill(13), TT = new Array(nv).fill(-1);
		const dup = (v, code) => { const k = P.length / 3; P.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); N.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]); U.push(U[v * 2], U[v * 2 + 1]); KK.push(KK[v]); TT.push(code); return k; };
		for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) { const v = I[t * 3 + k]; if (TT[v] === -1) TT[v] = triPart[t]; else if (TT[v] !== triPart[t]) I[t * 3 + k] = dup(v, triPart[t]); }
		for (let i = 0; i < TT.length; i++) if (TT[i] < 0) TT[i] = 0;

		// ---- o sentido da face da frente (para o que é montado aqui)
		let agree = 0;
		for (let t = 0; t < Math.min(nt, 3000); t++) {
			const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
			agree += Math.sign((uy * vz - uz * vy) * N[a] + (uz * vx - ux * vz) * N[a + 1] + (ux * vy - uy * vx) * N[a + 2]);
		}
		const conv = agree >= 0 ? 1 : -1;
		// ---- LENTES dos faróis e das lanternas (3D): pelo CONTORNO das fotos de referência (M.lamps) ou, sem ele, pela textura
		const lampC = { 6: [], 7: [] };
		let lens;
		if (M.lamps) {
			let roof = 0;
			for (let i = 0; i < nv; i++) if (Math.abs(P[i * 3]) < 0.3 && P[i * 3 + 2] > -0.9 && P[i * 3 + 2] < 0.5) roof = Math.max(roof, P[i * 3 + 1]);
			lens = this._outline(P, N, U, KK, TT, I, nt, M.lamps, { hw, hl, roof, conv }, lampC);
		} else {
			const lampT = [];
			for (let t = 0; t < nt; t++) { const f = fr[t]; if (f[6] > 0.45) lampT.push([t, 6]); else if (f[7] > 0.45) lampT.push([t, 7]); }
			this._lenses(P, N, U, KK, TT, I, lampT, lampC);
			lens = { head: lampT.filter((x) => x[1] === 6).length, tail: lampT.filter((x) => x[1] === 7).length };
		}
		// ---- o interior escuro (aberta a porta, não se vê através do carro)
		this._cabin(P, N, U, KK, TT, I, { conv, x: hw - 0.14, y0: R * 1.05, y1: g.waist, z0: zC + 0.05, z1: zA - 0.05 });

		// ---- materiais: lataria (13: a textura decide no shader), lente do farol (6) e da lanterna (7), forro (0, sem textura)
		const MT = {
			13: { n: 'lataria', k: 13, s: 0, c: [0.5, 0.5, 0.5], r: 0.38, m: 0.25, cc: 0.75 },
			6: { n: 'farol', k: 6, s: 1, c: [0.56, 0.58, 0.62], r: 0.1, m: 0.7, cc: 0.6 },
			7: { n: 'lanterna', k: 7, s: 1, c: [0.62, 0.05, 0.07], r: 0.06, m: 0.1, cc: 0.7 },
			8: { n: 'seta', k: 8, s: 1, c: [0.92, 0.5, 0.14], r: 0.08, m: 0.2, cc: 0.6 },
			9: { n: 're', k: 9, s: 1, c: [0.86, 0.86, 0.88], r: 0.08, m: 0.4, cc: 0.6 },
			20: { n: 'moldura', k: 0, s: 1, c: [0.07, 0.07, 0.08], r: 0.4, m: 0.2, cc: 0.3 },
			0: { n: 'forro', k: 0, s: 0, c: [0.09, 0.09, 0.1], r: 0.85, m: 0, cc: 0 },
			5: { n: 'pneu', k: 5, s: 0, c: [0.11, 0.11, 0.11], r: 0.9, m: 0, cc: 0 },
			4: { n: 'aro', k: 4, s: 0, c: [0.7, 0.7, 0.72], r: 0.3, m: 0.85, cc: 0 },
		};
		const mats = [MT[13], MT[6], MT[7], MT[0], MT[5], MT[4], MT[8], MT[9], MT[20]], mi = { 13: 0, 6: 1, 7: 2, 0: 3, 5: 4, 4: 5, 8: 6, 9: 7, 20: 8 };
		const nb = P.length / 3, Mi = new Uint8Array(nb);
		for (let i = 0; i < nb; i++) Mi[i] = mi[KK[i]] !== undefined ? mi[KK[i]] : 0;
		// a RODA: o pneu (a borda) e o aro (metal) — a cor, da textura
		const wn = wP.length / 3, wMi = new Uint8Array(wn);
		for (let i = 0; i < wn; i++) wMi[i] = Math.hypot(wP[i * 3 + 1], wP[i * 3 + 2]) > R * 0.74 ? mi[5] : mi[4];
		const sec = (Pa, Na, Ua, Ma, Ta, Ia) => ({ nv: Pa.length / 3, ni: Ia.length, P: Float32Array.from(Pa), N: Float32Array.from(Na, (v) => v * 127), UV: Float32Array.from(Ua), M: Ma, T: Ta ? Uint8Array.from(Ta) : null, I: Pa.length / 3 > 65535 ? Uint32Array.from(Ia) : Uint16Array.from(Ia), pt: Ta ? 1 : 0 });
		const body = sec(P, N, U, Mi, TT, I), wheel = sec(wP, wN, wU, wMi, null, wheelIdx);
		let ymin = 1e9; for (let i = 0; i < body.nv; i++) ymin = Math.min(ymin, body.P[i * 3 + 1]);
		const D = {
			name: M.name || D0.name, glb: true, pack: 'glb', fixed: false, q: 1, mats,
			body: { glb: body }, wheel: { glb: wheel },
			wheels: [[-xW, R, zFw, 1, 0], [xW, R, zFw, 1, 1], [-xW, R, zRw, 0, 0], [xW, R, zRw, 0, 1]],
			R, tw: TW, min: [-hwAll, ymin, -hl], max: [hwAll, H, hl], len: D0.len, wid: hw * 2, h: H,
			parts: this._hinges(body, { R }),
			// a textura e as medidas que o shader usa para decidir cada pixel (as mesmas de _texel)
			tex: G.image, glbU: [1, g.ref, g.waist, hl], glbV: [g.yLo, g.yHi, g.xMin, g.zF], glbW: [g.zR, 0, 0, 0],
			_tris: (body.ni + wheel.ni * 4) / 3,
		};
		// onde ficam as luzes (CarLights): o meio das lentes
		const avg = (L, f) => L.reduce((a, v) => a + f(v), 0) / L.length;
		if (lampC[6].length && lampC[7].length) D.lampG = { y: avg(lampC[6], (v) => v[1]), x: avg(lampC[6], (v) => Math.abs(v[0])), zF: Math.max(...lampC[6].map((v) => v[2])), zR: Math.min(...lampC[7].map((v) => v[2])) };
		D._lens = lens;
		return D;
	},

	// LENTES PELO CONTORNO: cada triângulo da lataria voltado para fora perto da lâmpada é RECORTADO (Sutherland–Hodgman, no plano
	// de cada vista) pelo contorno de frente/trás e pelo de lado — os contornos não são convexos: cada um vira um leque de triângulos
	// a partir do meio, e o recorte é feito contra cada triângulo do leque. O que sobra (o pedaço exato da lataria dentro da lâmpada,
	// com a curva dela) sai LENS m pela normal: a lente; nas arestas do contorno, uma faixa escura (a moldura) fecha a borda até a
	// lataria. Cada lado do carro é o espelho do outro (o contorno vale para |x|).
	_outline(P, N, U, KK, TT, I, nt, L, m, lampC) {
		const V = L.views, d = this.LENS;
		const fx = (v, px) => (v.cx - px) / v.hw * m.hw, fy = (v, py) => (v.gy - py) / (v.gy - v.roof) * m.roof;
		const sz = (v, px) => m.hl - (px - v.f) / (v.r - v.f) * m.hl * 2;
		// o contorno em PEDAÇOS CONVEXOS (orelhas e depois Hertel–Mehlhorn: junta os vizinhos enquanto continuar convexo); cada pedaço é
		// a lista das arestas [a, b, é do contorno] no sentido anti-horário — o recorte é feito contra cada pedaço
		const fan = (pts0) => {
			let ar = 0;
			for (let i = 0; i < pts0.length; i++) { const a = pts0[i], b = pts0[(i + 1) % pts0.length]; ar += a[0] * b[1] - b[0] * a[1]; }
			const pts = ar >= 0 ? pts0 : pts0.slice().reverse(), n = pts.length;
			const cr = (a, b, c) => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
			const inside = (a, b, c, q) => cr(a, b, q) > 0 && cr(b, c, q) > 0 && cr(c, a, q) > 0;
			const left = [...Array(n).keys()], tris = [];
			while (left.length > 3) {
				let cut = false;
				for (let i = 0; i < left.length && !cut; i++) {
					const a = left[(i + left.length - 1) % left.length], b = left[i], c = left[(i + 1) % left.length];
					if (cr(a, b, c) <= 1e-12 || left.some((q) => q !== a && q !== b && q !== c && inside(a, b, c, q))) continue;
					tris.push([a, b, c]); left.splice(i, 1); cut = true;
				}
				if (!cut) { tris.push(left.slice(0, 3)); left.splice(1, 1); }
			}
			tris.push(left.slice());
			const convex = (Q) => Q.every((_, i) => cr(Q[i], Q[(i + 1) % Q.length], Q[(i + 2) % Q.length]) >= -1e-12);
			let parts = tris, merged = true;
			while (merged) {
				merged = false;
				for (let i = 0; i < parts.length && !merged; i++) for (let j = i + 1; j < parts.length && !merged; j++) {
					const A = parts[i], B = parts[j];
					for (let k = 0; k < A.length && !merged; k++) {
						const a = A[k], b = A[(k + 1) % A.length], kb = B.findIndex((v, q) => v === b && B[(q + 1) % B.length] === a);
						if (kb < 0) continue;
						const M = [];
						for (let q = 0; q < A.length; q++) M.push(A[(k + 1 + q) % A.length]);              // b … a
						for (let q = 2; q < B.length; q++) M.push(B[(kb + q) % B.length]);                // (o resto de B, depois de a até antes de b)
						if (convex(M)) { parts = parts.filter((_, q) => q !== i && q !== j); parts.push(M); merged = true; }
					}
				}
			}
			const T = parts.map((Q) => Q.map((v, i) => { const w = Q[(i + 1) % Q.length]; return [pts[v], pts[w], w === (v + 1) % n]; }));
			return { T, box: [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))] };
		};
		// um polígono (vértices { p, n, uv, e: a aresta que sai dele é borda }) recortado pelo semiplano à esquerda de a→b na projeção pr
		const clip = (poly, a, b, edge, pr) => {
			const out = [], side = (q) => { const u = pr(q.p); return (b[0] - a[0]) * (u[1] - a[1]) - (b[1] - a[1]) * (u[0] - a[0]); };
			for (let i = 0; i < poly.length; i++) {
				const S = poly[i], E = poly[(i + 1) % poly.length], s = side(S), e = side(E);
				const mid = () => { const t = s / (s - e), l = (x, y) => x.map((v, k) => v + (y[k] - v) * t); return { p: l(S.p, E.p), n: l(S.n, E.n), uv: l(S.uv, E.uv) }; };
				if (e >= 0) { if (s < 0) out.push({ ...mid(), e: S.e }); out.push({ ...E }); }
				else if (s >= 0) out.push({ ...mid(), e: edge });
			}
			return out;
		};
		const lamps = [];
		const H = L.head, T = L.tail;
		// as DIVISÕES dentro da lâmpada (a seta âmbar no canto de dentro e embaixo do farol, a ré em cima na lanterna): cortes retos
		// (semiplanos na vista de frente/trás) — cada parte é [tipo, semiplanos]; semiplano = [a, b] (fica o lado esquerdo de a→b)
		const ux = (x, keepIn) => (keepIn ? [[x, 0], [x, 1]] : [[x, 1], [x, 0]]), vy = (y, keepAbove) => (keepAbove ? [[0, y], [1, y]] : [[1, y], [0, y]]);
		if (H) {
			const xa = fx(V.front, H.amber.x), ya = fy(V.front, H.amber.y);
			lamps.push({ z: 1, a: fan(H.front.map(([x, y]) => [fx(V.front, x), fy(V.front, y)])), b: fan(H.side.map(([x, y]) => [sz(V.side, x), fy(V.side, y)])),
				split: H.amber ? [[8, [ux(xa, true), vy(ya, false)]], [6, [ux(xa, false)]], [6, [ux(xa, true), vy(ya, true)]]] : [[6, []]] });
		}
		if (T) {
			const yw = fy(V.rear, T.white.y), zw = sz(V.side, T.white.z);
			// (o corte em z é na vista de lado: [a, b, 1])
			lamps.push({ z: -1, a: fan(T.rear.map(([x, y]) => [fx(V.rear, x), fy(V.rear, y)])), b: fan(T.side.map(([x, y]) => [sz(V.side, x), fy(V.side, y)])),
				split: T.white ? [[9, [vy(yw, true), [...ux(zw, false), 1]]], [7, [vy(yw, false)]], [7, [vy(yw, true), [...ux(zw, true), 1]]]] : [[7, []]] });
		}
		const prA = (q) => [Math.abs(q[0]), q[1]], prB = (q) => [q[2], q[1]], count = { head: 0, tail: 0 };
		const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
		const emit = (poly, k, part) => {
			// a lente: o pedaço saltado pela normal (o leque do polígono, na orientação da malha) + a moldura nas bordas
			const c = poly.reduce((a, q) => a.map((v, k) => v + q.p[k] / poly.length), [0, 0, 0]);
			const top = poly.map((q) => { const n = nrm(q.n), i = P.length / 3; P.push(q.p[0] + n[0] * d, q.p[1] + n[1] * d, q.p[2] + n[2] * d); N.push(...n); U.push(...q.uv); KK.push(k); TT.push(part); return i; });
			const base = poly.map((q) => { const n = nrm(q.n), i = P.length / 3; P.push(...q.p); N.push(...n); U.push(-1, -1); KK.push(20); TT.push(part); return i; });
			const tri = (a, b, c2, n) => {
				const A = a * 3, B = b * 3, C = c2 * 3, u = [P[B] - P[A], P[B + 1] - P[A + 1], P[B + 2] - P[A + 2]], w = [P[C] - P[A], P[C + 1] - P[A + 1], P[C + 2] - P[A + 2]];
				const g = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
				if ((g[0] * n[0] + g[1] * n[1] + g[2] * n[2]) * m.conv >= 0) I.push(a, b, c2); else I.push(a, c2, b);
			};
			for (let i = 1; i + 1 < poly.length; i++) tri(top[0], top[i], top[i + 1], nrm(poly[0].n));
			for (let i = 0; i < poly.length; i++) {
				if (!poly[i].e) continue;
				const j = (i + 1) % poly.length, mid = poly[i].p.map((v, q) => (v + poly[j].p[q]) / 2), out = nrm(mid.map((v, q) => v - c[q]));
				// (a moldura: a normal dela aponta para fora da lente; os vértices dela levam essa normal — a luz da borda)
				const a0 = P.length / 3;
				for (const v of [base[i], base[j], top[j], top[i]]) { P.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); N.push(...out); U.push(-1, -1); KK.push(20); TT.push(part); }
				tri(a0, a0 + 1, a0 + 2, out); tri(a0, a0 + 2, a0 + 3, out);
			}
			if (k === 6 || k === 7) lampC[k].push(poly.map((q) => q.p).reduce((a, p) => a.map((v, q) => v + p[q] / poly.length), [0, 0, 0]));
		};
		for (let t = 0; t < nt; t++) {
			const vs = [0, 1, 2].map((k) => I[t * 3 + k]), p = vs.map((v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
			const n = nrm(vs.reduce((a, v) => [a[0] + N[v * 3], a[1] + N[v * 3 + 1], a[2] + N[v * 3 + 2]], [0, 0, 0]));
			for (const lamp of lamps) {
				const cx = (p[0][0] + p[1][0] + p[2][0]) / 3;
				if ((n[2] * lamp.z + Math.abs(n[0]) * 0.6 * Math.sign(cx * n[0])) < 0.15) continue;      // (só o que olha para fora)
				const inBox = (bx, pr) => { const q = p.map(pr); return Math.max(...q.map((u) => u[0])) >= bx[0] && Math.min(...q.map((u) => u[0])) <= bx[1] && Math.max(...q.map((u) => u[1])) >= bx[2] && Math.min(...q.map((u) => u[1])) <= bx[3]; };
				if (!inBox(lamp.a.box, prA) || !inBox(lamp.b.box, prB)) continue;
				const poly0 = vs.map((v) => ({ p: [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], n: [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], uv: [U[v * 2], U[v * 2 + 1]], e: false }));
				for (const fa of lamp.a.T) {
					let q = poly0;
					for (const [a, b, e] of fa) { q = clip(q, a, b, e, prA); if (q.length < 3) break; }
					if (q.length < 3) continue;
					for (const fb of lamp.b.T) {
						let r = q;
						for (const [a, b, e] of fb) { r = clip(r, a, b, e, prB); if (r.length < 3) break; }
						if (r.length < 3) continue;
						for (const [k, cuts] of lamp.split) {
							let s2 = r;
							for (const [a, b, side] of cuts) { s2 = clip(s2, a, b, false, side ? prB : prA); if (s2.length < 3) break; }
							if (s2.length >= 3) { emit(s2, k, TT[vs[0]]); count[lamp.z > 0 ? 'head' : 'tail']++; }
						}
					}
				}
			}
		}
		return count;
	},

	// A LENTE: cada triângulo de farol/lanterna ganha uma cópia saltada LENS m pela normal (a lente, de material da lâmpada, com o UV
	// da textura) e, em cada aresta da borda da mancha, uma faixa ligando a lataria à lente (a lente tem espessura).
	_lenses(P, N, U, KK, TT, I, lampT, lampC) {
		const d = this.LENS, edges = new Map(), key = (u, v) => (u < v ? u + ',' + v : v + ',' + u);
		for (const [t, k] of lampT) for (const [u, v] of [[I[t * 3], I[t * 3 + 1]], [I[t * 3 + 1], I[t * 3 + 2]], [I[t * 3 + 2], I[t * 3]]]) { const e = key(u, v) + ':' + k; edges.set(e, (edges.get(e) || 0) + 1); }
		const top = new Map();
		const lift = (v, k) => {
			const id = v + ':' + k;
			if (top.has(id)) return top.get(id);
			const q = P.length / 3;
			P.push(P[v * 3] + N[v * 3] * d, P[v * 3 + 1] + N[v * 3 + 1] * d, P[v * 3 + 2] + N[v * 3 + 2] * d); N.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
			U.push(U[v * 2], U[v * 2 + 1]); KK.push(k); TT.push(TT[v]);
			lampC[k].push([P[q * 3], P[q * 3 + 1], P[q * 3 + 2]]);
			top.set(id, q);
			return q;
		};
		for (const [t, k] of lampT) {
			const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2];
			I.push(lift(a, k), lift(b, k), lift(c, k));
			for (const [u, v] of [[a, b], [b, c], [c, a]]) {
				if (edges.get(key(u, v) + ':' + k) !== 1) continue;
				const A = lift(u, k), B = lift(v, k);
				I.push(u, v, B, u, B, A);                                          // (a borda: mesma volta do triângulo, por fora)
			}
		}
	},

	// Interior: uma caixa escura (sem textura: UV −1) dentro da cabine.
	_cabin(P, N, U, KK, TT, I, b) {
		const x0 = -b.x, x1 = b.x, y0 = b.y0, y1 = b.y1, z0 = b.z0, z1 = b.z1;
		const F = [[[0, 1, 0], [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]], [[0, -1, 0], [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]]],
			[[1, 0, 0], [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]]], [[-1, 0, 0], [[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]]],
			[[0, 0, 1], [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]]], [[0, 0, -1], [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]]]];
		for (const [n, Q] of F) {
			const k = P.length / 3;
			for (const q of Q) { P.push(...q); N.push(...n); U.push(-1, -1); KK.push(0); TT.push(0); }
			// (a face da frente na convenção da malha: o normal geométrico de (0,1,2) concorda com n × conv)
			const u = Q[1].map((v, c) => v - Q[0][c]), w = Q[2].map((v, c) => v - Q[0][c]), gg = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
			if ((gg[0] * n[0] + gg[1] * n[1] + gg[2] * n[2]) * b.conv > 0) I.push(k, k + 1, k + 2, k, k + 2, k + 3); else I.push(k, k + 2, k + 1, k, k + 3, k + 2);
		}
	},

	// As DOBRADIÇAS (o mesmo formato do gerador: p pivô, a eixo, t tipo, m ângulo máximo, w, c/h a caixa da peça — o destroço).
	_hinges(body, g) {
		const box = {};
		for (let i = 0; i < body.nv; i++) {
			const c = body.T[i];
			if (!c) continue;
			const B = box[c] || (box[c] = { a: [1e9, 1e9, 1e9], b: [-1e9, -1e9, -1e9] });
			for (let k = 0; k < 3; k++) { B.a[k] = Math.min(B.a[k], body.P[i * 3 + k]); B.b[k] = Math.max(B.b[k], body.P[i * 3 + k]); }
		}
		const out = {}, r3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);
		for (const [cs, B] of Object.entries(box)) {
			const code = +cs, c = r3(B.a.map((v, k) => (v + B.b[k]) / 2)), h = r3(B.a.map((v, k) => (B.b[k] - v) / 2));
			let p, a, t = 0, m = 1.15, w = h[0];
			if (code === 7) { p = [0, B.b[1] - (B.b[1] - B.a[1]) * 0.1, B.a[2]]; a = [-1, 0, 0]; m = 1.2; }
			else if (code === 8) { p = [0, B.b[1], B.b[2]]; a = [1, 0, 0]; m = 1.25; }
			else if (code === 13 || code === 14) { p = c.slice(); a = [0, 0, 1]; t = 2; m = 0.5; w = h[0]; }
			else { const right = code === 10 || code === 12; p = [right ? B.b[0] : B.a[0], g.R, B.b[2]]; a = [0, right ? -1 : 1, 0]; }
			out[code] = { p: r3(p), a, t, m, w: Math.round(w * 1000) / 1000, c, h };
		}
		return out;
	},
};
