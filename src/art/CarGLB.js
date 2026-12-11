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
//   • FARÓIS e LANTERNAS EM 3D: os triângulos que são mais farol (na frente, na altura e nos cantos dos faróis, escuros/cinza-azulados)
//     ou lanterna (vermelhos, atrás) na textura ganham uma LENTE de verdade — a mesma forma, saltada 2 cm da lataria, com as bordas
//     fechadas — de material farol/lanterna (acende à noite e no freio, quebra na batida). As luzes do CarLights (brilho e cone no
//     chão) vão para o meio de cada lente.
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
		sedan_popular: { url: './assets/cars/glb/hb20.glb', name: 'HB20 sedã' },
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

		// ---- LENTES dos faróis e das lanternas (3D): os triângulos que são mais farol/lanterna na textura, saltados, com as bordas fechadas
		const lampC = { 6: [], 7: [] }, lampT = [];
		for (let t = 0; t < nt; t++) { const f = fr[t]; if (f[6] > 0.45) lampT.push([t, 6]); else if (f[7] > 0.45) lampT.push([t, 7]); }
		this._lenses(P, N, U, KK, TT, I, lampT, lampC);
		// ---- o sentido da face da frente (para o que é montado aqui) e o interior escuro (aberta a porta, não se vê através do carro)
		let agree = 0;
		for (let t = 0; t < Math.min(nt, 3000); t++) {
			const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
			agree += Math.sign((uy * vz - uz * vy) * N[a] + (uz * vx - ux * vz) * N[a + 1] + (ux * vy - uy * vx) * N[a + 2]);
		}
		this._cabin(P, N, U, KK, TT, I, { conv: agree >= 0 ? 1 : -1, x: hw - 0.14, y0: R * 1.05, y1: g.waist, z0: zC + 0.05, z1: zA - 0.05 });

		// ---- materiais: lataria (13: a textura decide no shader), lente do farol (6) e da lanterna (7), forro (0, sem textura)
		const MT = {
			13: { n: 'lataria', k: 13, s: 0, c: [0.5, 0.5, 0.5], r: 0.38, m: 0.25, cc: 0.75 },
			6: { n: 'farol', k: 6, s: 1, c: [0.85, 0.87, 0.9], r: 0.05, m: 0, cc: 0 },
			7: { n: 'lanterna', k: 7, s: 1, c: [0.75, 0.08, 0.1], r: 0.08, m: 0.1, cc: 0 },
			0: { n: 'forro', k: 0, s: 0, c: [0.09, 0.09, 0.1], r: 0.85, m: 0, cc: 0 },
			5: { n: 'pneu', k: 5, s: 0, c: [0.11, 0.11, 0.11], r: 0.9, m: 0, cc: 0 },
			4: { n: 'aro', k: 4, s: 0, c: [0.7, 0.7, 0.72], r: 0.3, m: 0.85, cc: 0 },
		};
		const mats = [MT[13], MT[6], MT[7], MT[0], MT[5], MT[4]], mi = { 13: 0, 6: 1, 7: 2, 0: 3, 5: 4, 4: 5 };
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
		D._lens = { head: lampT.filter((x) => x[1] === 6).length, tail: lampT.filter((x) => x[1] === 7).length };
		return D;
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
