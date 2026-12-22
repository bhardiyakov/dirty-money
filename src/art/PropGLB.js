// ============================================================================
// PropGLB — OBJETOS DE CENÁRIO em GLB (assets/props/*.glb, preparados por tools/prop_glb/bake.cjs: as peças do Tripo juntas, uma
// folha de textura só por modelo, base no chão, em metros). Hoje: o POSTE DE RUA da cidade, o SEMÁFORO e a BOMBA DE GASOLINA (world/GasStation.js).
//
//   • Lido aqui mesmo (o Babylon do jogo vem sem o carregador de glTF): uma malha por grupo (o semáforo vem em 4: poste, braço, caixa
//     das lentes e caixinha do pedestre — montadas pelo cruzamento), a imagem do atlas. glTF é destro: Z é espelhado na leitura (o
//     braço aponta para +X; a frente da caixa e da caixinha do pedestre fica em −Z).
//   • Começa a baixar assim que a página abre (os ~170 KB dos dois); a pré-carga do jogo espera (game._preload) e, pronto, os postes
//     e semáforos da cidade são trocados (StreetProps.glbReady, SignalProps). Sem o arquivo (ou ?props=0): o desenho de antes.
//   • `mesh(scene, id, group)`: a geometria de um grupo numa malha nova (cada pedaço da cidade tem a sua, com as cópias por instância
//     ou já mescladas); `merge(...)`: várias cópias transformadas numa malha só (o semáforo: 1 desenho por pedaço da cidade).
// Os postes da FAVELA continuam com o desenho de antes (o modelo dela ainda não existe): ver WorldBuilder._streetLamps (l.glb).
// ============================================================================

const PropGLB = {
	URLS: { poste: './assets/props/poste.glb', semaforo: './assets/props/semaforo.glb', bomba: './assets/props/bomba.glb' },
	// medidas tiradas do modelo preparado (assets/props/poste.json): a luminária a 2,10 m da coluna, embaixo a 5,74 m, em cima 5,97 m
	LAMP: { arm: 2.1, lightY: 5.72, top: 5.97 },
	// semáforo (assets/props/semaforo.json): braço de 3,13 m a 4,6 m de altura; caixa de 4,44 a 5,87 m com as 3 lentes e as palas (tools/prop_glb/spec/semaforo.json: box);
	// pedestre no meio a 2,48 m, a lente 0,28 m à frente do meio, a presilha para +X (o lado do poste)
	SIG: { arm: 3.13, armY: 4.64, box: { y0: 4.44, y1: 5.87, front: 0.11 }, lens: { red: 5.6, yellow: 5.13, green: 4.71 }, ped: { y: 2.48, front: 0.28 } },
	data: {},             // id → { groups: { nome: { pos, nrm, uv, idx } }, img: Uint8Array } (quando pronto)
	_p: {},
	get on() {
		const q = typeof location !== 'undefined' ? location.search : '';
		if (/[?&]props=0\b/.test(q)) return false;
		return !(typeof Config !== 'undefined' && Config.art && Config.art.propGlb === false);
	},
	load(id) {
		if (!this._p[id]) this._p[id] = (typeof AssetIO !== 'undefined' ? AssetIO.bytes(this.URLS[id]) : fetch(this.URLS[id]).then((r) => r.arrayBuffer()))
			.then((b) => { const D = b ? this.parse(b) : null; if (D) this.data[id] = D; return D; })
			.catch((e) => { console.warn('[PropGLB] não leu', id, e); return null; });
		return this._p[id];
	},
	// tudo o que o jogo usa (a pré-carga espera isto; com timeout: rede lenta segue com o desenho de antes)
	ready() { return this.on ? Promise.all(Object.keys(this.URLS).map((id) => this.load(id))) : Promise.resolve([]); },
	has(id) { return !!this.data[id]; },

	parse(buf) {
		const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
		if (dv.getUint32(0, true) !== 0x46546c67) return null;
		const jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jl))), o = b.byteOffset + 20 + jl + 8;
		const view = (i) => { const V = J.bufferViews[i]; return b.buffer.slice(o + (V.byteOffset || 0), o + (V.byteOffset || 0) + V.byteLength); };
		const acc = (i, T) => new T(view(J.accessors[i].bufferView));
		const groups = {};
		for (const me of J.meshes) {
			const q = me.primitives[0], P = acc(q.attributes.POSITION, Float32Array), N = acc(q.attributes.NORMAL, Float32Array), U = acc(q.attributes.TEXCOORD_0, Float32Array);
			const I = J.accessors[q.indices].componentType === 5125 ? acc(q.indices, Uint32Array) : Uint32Array.from(acc(q.indices, Uint16Array));
			for (let i = 2; i < P.length; i += 3) { P[i] = -P[i]; N[i] = -N[i]; }                     // (destro → canhoto: espelha Z…)
			for (let t = 0; t < I.length; t += 3) { const k = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = k; }      // (…e a ordem do triângulo)
			groups[me.name || 'prop'] = { pos: P, nrm: N, uv: U, idx: I };
		}
		return { groups, img: new Uint8Array(view(J.images[0].bufferView)), mime: J.images[0].mimeType || 'image/jpeg' };
	},

	// Um material por modelo e cena (o atlas). Fosco, dos dois lados (o Tripo entrega peças finas de uma face só).
	material(scene, id) {
		const k = '_propMat_' + id;
		if (scene[k] && !scene[k].isDisposed) return scene[k];
		const D = this.data[id], m = new BABYLON.StandardMaterial('prop_' + id, scene);
		m.specularColor = new BABYLON.Color3(0.08, 0.08, 0.08); m.specularPower = 32; m.backFaceCulling = false;
		const url = URL.createObjectURL(new Blob([D.img], { type: D.mime }));
		m.diffuseTexture = new BABYLON.Texture(url, scene, false, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE, () => URL.revokeObjectURL(url));
		m.diffuseTexture.wrapU = m.diffuseTexture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
		return (scene[k] = m);
	},
	mesh(scene, id, group, name) {
		const G = this.data[id].groups[group];
		const m = new BABYLON.Mesh(name, scene), vd = new BABYLON.VertexData();
		vd.positions = G.pos; vd.normals = G.nrm; vd.uvs = G.uv; vd.indices = G.idx;
		vd.applyToMesh(m, false);
		m.material = this.material(scene, id); m.isPickable = false;
		return m;
	},
	// Várias cópias de grupos numa malha só: list = [{ group, ax, az (o +X do modelo), fx, fz (o −Z do modelo: a frente), sx (escala em X),
	// x, y, z }]. As normais seguem a escala (inversa-transposta).
	// As mesmas cópias como INSTÂNCIAS FINAS de um grupo: a geometria do modelo vai à placa uma vez por pedaço (não uma por poste) e cada
	// cópia é uma matriz de 64 bytes — o semáforo mesclado custava ~24 MB de vértices no total. A base pode sair espelhada (o material é
	// dos dois lados) e a escala em X do braço deixa a normal um pouco torta: não se vê numa barra fina.
	thin(scene, id, group, list, name) {
		const G = this.data[id].groups[group]; if (!G || !list.length) return null;
		// (cada pedaço com a SUA cópia do modelo — poucas centenas de vértices: o Babylon guarda o buffer das instâncias na geometria, e
		// pedaços dividindo uma só desenhavam todos as matrizes do último — os semáforos sumiam e só as lentes ficavam no lugar)
		const m = new BABYLON.Mesh(name, scene), vd = new BABYLON.VertexData();
		vd.positions = G.pos; vd.normals = G.nrm; vd.uvs = G.uv; vd.indices = G.idx;
		vd.applyToMesh(m, false);
		const M = new Float32Array(list.length * 16);
		list.forEach((it, i) => {
			const sx = it.sx || 1, o = i * 16;
			M[o] = it.ax * sx; M[o + 2] = it.az * sx; M[o + 5] = 1; M[o + 8] = -it.fx; M[o + 10] = -it.fz;
			M[o + 12] = it.x; M[o + 13] = it.y; M[o + 14] = it.z; M[o + 15] = 1;
		});
		m.thinInstanceSetBuffer('matrix', M, 16, true);
		m.thinInstanceRefreshBoundingInfo(false);
		m.material = this.material(scene, id); m.isPickable = false;
		return m;
	},
	merge(scene, id, list, name) {
		const pos = [], nrm = [], uv = [], idx = [];
		for (const it of list) {
			const G = this.data[id].groups[it.group]; if (!G) continue;
			const base = pos.length / 3, sx = it.sx || 1, ax = it.ax, az = it.az, fx = -it.fx, fz = -it.fz;          // (Z do modelo = −frente)
			for (let i = 0; i < G.pos.length; i += 3) {
				const x = G.pos[i] * sx, y = G.pos[i + 1], z = G.pos[i + 2];
				pos.push(it.x + ax * x + fx * z, it.y + y, it.z + az * x + fz * z);
				let nx = G.nrm[i] / sx, ny = G.nrm[i + 1], nz = G.nrm[i + 2]; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
				nrm.push(ax * nx + fx * nz, ny, az * nx + fz * nz);
			}
			for (let i = 0; i < G.uv.length; i++) uv.push(G.uv[i]);
			// (a base escolhida pode ser espelhada — braço e frente em qualquer combinação: o material é dos dois lados)
			for (let t = 0; t < G.idx.length; t++) idx.push(base + G.idx[t]);
		}
		if (!idx.length) return null;
		const m = new BABYLON.Mesh(name, scene), vd = new BABYLON.VertexData();
		vd.positions = pos; vd.normals = nrm; vd.uvs = uv; vd.indices = idx;
		vd.applyToMesh(m, false);
		m.material = this.material(scene, id); m.isPickable = false;
		return m;
	},
};
if (typeof window !== 'undefined') { window.PropGLB = PropGLB; if (PropGLB.on) PropGLB.ready(); }      // (começa a baixar já)
