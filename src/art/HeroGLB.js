// ============================================================================
// HeroGLB — o PERSONAGEM PRINCIPAL num modelo 3D de verdade (assets/personagens/heroi.glb: malha com textura e esqueleto de 78 ossos),
// no lugar do boneco montado pelo gerador. Ver docs/personagens-3d.md ("O jogador em GLB").
//
// O modelo não traz animações: quem anima é o mesmo gerador de sempre. O Char3DActor do jogador continua calculando, a cada quadro, a
// pose dos 16 ossos do gerador (todos os ~100 clipes: andar, correr, armas, briga, carro, nadar…) — aqui essa pose é RETARGETADA para
// o esqueleto do GLB:
//   • cada osso do GLB que tem par no gerador (quadril, coluna, cabeça, braço, antebraço, mão, coxa, canela, pé) recebe a rotação do
//     osso do gerador em relação ao repouso dele (no repouso do gerador os membros apontam para baixo e o resto é a identidade);
//     braços e pernas do GLB são primeiro "endireitados" para baixo (A: do jeito que vierem — pose A, pose T —, a direção do osso vai
//     para a vertical), e só então giram junto;
//   • a coluna do meio e o pescoço ficam com metade do caminho entre os vizinhos; clavículas, ossos de torção, dedos e olhos seguem o pai
//     do jeito que estão no repouso;
//   • o quadril anda junto com a pélvis do gerador (pulo, agachar, cair), na escala do modelo.
// O corpo do gerador fica escondido; o que ele tem na mão (armas, garrafa, celular), a sombra projetada e a silhueta do raio-X
// continuam vindo dele (a mesma pose: caem no lugar).
// Config.art.char3d.heroGlb = false (ou ?heroi=gerador) volta ao boneco do gerador.
//
// O arquivo é lido aqui mesmo (GLB 2.0: JSON + binário; uma malha com pele) — o Babylon do jogo vem sem o carregador de glTF.
// Espaços: o glTF é destro com Y para cima e o boneco olha para +Z, com a mão DIREITA em −X; o corpo do gerador é Z para cima, olha
// para +Y, direita em +X. M (gerador → glTF) = (x, y, z) → (−x, z, y), uma rotação própria. O nó `conv` leva o glTF ao Babylon
// (canhoto): espelha X — no Babylon o boneco olha para +Z com a direita em +X, como o corpo do gerador (p.x, p.z, p.y).
// ============================================================================

const HeroGLB = {
	// O protagonista DE CUECA (heroi_base.glb): a roupa é pintada por cima, pela peça que ele veste (Outfit → lookOf → NpcGLB.material,
	// _wearNude). ?heroi=antigo volta ao modelo de roupa fixa (heroi.glb — que segue sendo a referência do esqueleto: tools/glb_rig).
	url: './assets/personagens/heroi_base.glb',
	OLD: './assets/personagens/heroi.glb',
	get urlNow() { return this.mode === 'antigo' ? this.OLD : this.url; },
	get on() {
		const q = typeof location !== 'undefined' ? location.search : '';
		if (/[?&]heroi=gerador\b/.test(q)) return false;
		const C = (typeof Config !== 'undefined' && Config.art && Config.art.char3d) || {};
		return C.heroGlb !== false;
	},
	_data: new Map(),     // url → o arquivo já lido (promessa)
	load(url = this.url) {
		let P = this._data.get(url);
		if (!P) this._data.set(url, (P = AssetIO.bytes(url).then((b) => (b ? HeroGLB.parse(b) : null)).catch((e) => { console.warn('[HeroGLB] não leu o modelo:', url, e); return null; })));
		return P;
	},
	// A malha de um modelo, uma vez por cena (desligada): cada boneco é um CLONE dela — a geometria na placa é uma só para todos.
	source(scene, D) {
		if (D._src && !D._src.isDisposed()) return D._src;
		const m = (D._src = new BABYLON.Mesh('glb_fonte', scene)), vd = new BABYLON.VertexData();
		vd.positions = D.pos; vd.normals = D.nrm; if (D.uv) vd.uvs = D.uv; vd.indices = D.idx;
		vd.matricesIndices = Float32Array.from(D.ji); vd.matricesWeights = D.jw;
		vd.applyToMesh(m, false);
		m.numBoneInfluencers = 4;
		m.setEnabled(false); m.isPickable = false;
		return m;
	},
	// Outra malha com a MESMA geometria. (Mesh.clone copia propriedade por propriedade e refaz a caixa varrendo os vértices: ~1 ms por boneco)
	twin(src, name, parent) { const m = new BABYLON.Mesh(name, src.getScene(), parent); src.geometry.applyToMesh(m); return m; },
	// A MALHA DE RESOLUÇÃO REDUZIDA (os NPCs de longe — o nível de detalhe L2 e L3 do Char3D): por AGRUPAMENTO DE VÉRTICES numa grade 3D.
	// Os vértices de uma célula viram um só (a posição média da célula); a ilha da textura é respeitada (o vértice da costura de cada ilha
	// fica com o UV dela — a textura não escorre de uma ilha à outra), e o vértice que sobra herda os pesos dos ossos do vértice mais perto
	// da média. O triângulo que vira linha ou ponto sai. O tamanho da célula é procurado até chegar perto de `tris` triângulos.
	// Uma vez por modelo e alvo (D._dec).
	reducedReady(D, tris) { const m = D._dec && D._dec.get(tris + (D._npcBase ? 'r' : '')); return m === null || (!!m && !m.isDisposed()); },
	reduced(scene, D, tris) { const it = this.reducedSteps(scene, D, tris); let r = it.next(); while (!r.done) r = it.next(); return r.value; },
	// CELLS: a célula já procurada de cada modelo (id do modelo | triângulos dele | alvo), gerada por tools/lod_cells.cjs: sem a busca (14
	// malhas montadas e jogadas fora, ~10 ms cada). Modelo que mudou ou não está na tabela: procura.
	CELLS: {},
	*reducedSteps(scene, D, tris) {                                                     // (yields between the cell-size tries: NpcGLB.pump spreads it)
		if (!D._dec) D._dec = new Map();
		const key = tris + (D._npcBase ? 'r' : '');
		if (D._dec.has(key)) { const m = D._dec.get(key); if (m && !m.isDisposed()) return m; }
		const I = D.idx, P = D.pos, nv = P.length / 3, nt = I.length / 3;
		if (nt <= tris * 1.2) { D._dec.set(key, null); return null; }                       // (já é leve: usa a de perto)
		// as ilhas (vértices ligados por triângulo: o glTF duplica o vértice na costura da textura)
		const up = new Int32Array(nv).map((_, i) => i), find0 = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
		// (com as regiões da textura prontas — NpcGLB._regions —, a peça também separa: pele, cabelo, blusa e calça não se juntam numa célula)
		const B = D._npcBase, U = D.uv, regOf = (i) => { if (!B || !U) return 0; const S = B.S, x = Math.min(S - 1, Math.max(0, Math.floor(U[i * 2] * S))), y = Math.min(S - 1, Math.max(0, Math.floor(U[i * 2 + 1] * S))); return B.cls[y * S + x]; };
		const reg = new Uint8Array(nv).map((_, i) => regOf(i)), find = (a) => find0(a) * 8 + reg[a];
		for (let t = 0; t < I.length; t += 3) { const a = find0(I[t]), b = find0(I[t + 1]); up[b] = a; up[find0(I[t + 2])] = a; }
		let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
		for (let i = 0; i < nv; i++) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], P[i * 3 + c]); mx[c] = Math.max(mx[c], P[i * 3 + c]); }
		yield;
		const build = function* (cell) {
			const cellOf = new Int32Array(nv), cid = new Map(), sum = [];
			for (let i = 0; i < nv; i++) {
				const k = Math.floor((P[i * 3] - mn[0]) / cell) + 1024 * (Math.floor((P[i * 3 + 1] - mn[1]) / cell) + 1024 * Math.floor((P[i * 3 + 2] - mn[2]) / cell));
				let c = cid.get(k);
				if (c === undefined) { c = sum.length; cid.set(k, c); sum.push([0, 0, 0, 0]); }
				cellOf[i] = c; const S = sum[c]; S[0] += P[i * 3]; S[1] += P[i * 3 + 1]; S[2] += P[i * 3 + 2]; S[3]++;
			}
			yield;
			const rep = new Map(), best = new Map(), out = [];                          // (célula + ilha → o vértice que fica)
			for (let i = 0; i < nv; i++) {
				const c = cellOf[i], S = sum[c], k = c * nv * 8 + find(i), d = (P[i * 3] - S[0] / S[3]) ** 2 + (P[i * 3 + 1] - S[1] / S[3]) ** 2 + (P[i * 3 + 2] - S[2] / S[3]) ** 2;
				const b = best.get(k);
				if (b === undefined || d < b) { best.set(k, d); rep.set(k, i); }
			}
			yield;
			const vOf = (i) => rep.get(cellOf[i] * nv * 8 + find(i));
			for (let t = 0; t < I.length; t += 3) {
				const a = vOf(I[t]), b = vOf(I[t + 1]), c = vOf(I[t + 2]);
				if (a === b || b === c || a === c) continue;
				out.push(a, b, c);
			}
			return { out, cellOf, sum, vOf };
		};
		const ck = D._model + '|' + nt + '|' + key, cell = this.CELLS[ck];
		let lo = 0.002, hi = 0.12, R = cell ? yield* build(cell) : null;
		for (let it = 0; it < 14 && !cell; it++) {                                       // (a célula que dá ~tris triângulos)
			if (it) yield;
			const mid = Math.sqrt(lo * hi), r = yield* build(mid);
			if (r.out.length / 3 > tris) lo = mid; else { hi = mid; R = r; }
		}
		if (!R) R = yield* build(hi);
		if (!cell) (this.cellsFound || (this.cellsFound = {}))[ck] = hi;                 // (lido por tools/lod_cells.cjs)
		yield;
		// a malha nova: só os vértices que ficaram, na posição média da célula
		const used = new Map(), pos = [], nrm = [], uv = [], ji = [], jw = [], idx = [];
		for (const v of R.out) {
			let o = used.get(v);
			if (o === undefined) {
				o = pos.length / 3; used.set(v, o);
				const S = R.sum[R.cellOf[v]];
				pos.push(S[0] / S[3], S[1] / S[3], S[2] / S[3]); nrm.push(D.nrm[v * 3], D.nrm[v * 3 + 1], D.nrm[v * 3 + 2]);
				if (D.uv) uv.push(D.uv[v * 2], D.uv[v * 2 + 1]);
				for (let q = 0; q < 4; q++) { ji.push(D.ji[v * 4 + q]); jw.push(D.jw[v * 4 + q]); }
			}
			idx.push(o);
		}
		if (D._dec.has(key)) { const m0 = D._dec.get(key); if (!m0 || !m0.isDisposed()) return m0; }      // (another build made it meanwhile)
		const m = new BABYLON.Mesh('glb_fonte_' + tris, scene), vd = new BABYLON.VertexData();
		vd.positions = pos; vd.normals = nrm; if (uv.length) vd.uvs = uv; vd.indices = idx;
		vd.matricesIndices = Float32Array.from(ji); vd.matricesWeights = jw;
		vd.applyToMesh(m, false);
		m.numBoneInfluencers = 4; m.setEnabled(false); m.isPickable = false;
		m._tris = idx.length / 3;
		D._dec.set(key, m);
		return m;
	},
	// O ESQUELETO ENXUTO (para os NPCs): os ossos que nunca saem da pose de repouso em relação ao pai — as torções do braço, antebraço,
	// coxa e canela, os ossos de joelho e cotovelo, a clavícula, o rosto, os olhos, a ponta do pé e a raiz — são juntados ao primeiro
	// ancestral que se mexe: o vértice preso a um deles anda exatamente como se estivesse preso ao ancestral (a cadeia de repouso entre
	// os dois é fixa), então a imagem é a mesma, com 50 ossos em vez de 78 para calcular a cada quadro. LIVE: os que o retarget move
	// (HeroGLBRig.MAP) e os dedos (fecham em volta do que está na mão). Uma vez por modelo; ?glblite=0 usa o esqueleto inteiro.
	LIVE: /^(Hip|Pelvis|Waist|Spine0[12]|NeckTwist0[12]|Head|[RL]_(Upperarm|Forearm|Hand|Thigh|Calf|Foot)|[RL]_(Index|Mid|Ring|Pinky|Thumb)[123])$/,
	lite(D) {
		if (!D || D._full) return D;
		if (D._lite) return D._lite;
		if (typeof location !== 'undefined' && /[?&]glblite=0\b/.test(location.search)) return D;
		const J = D.joints, live = J.map((j) => this.LIVE.test(j.name));
		const hip = J.findIndex((j) => j.name === 'Hip');
		if (hip < 0) return D;
		const V = BABYLON.Vector3, Q = BABYLON.Quaternion, M4 = BABYLON.Matrix;
		const L = J.map((j) => M4.Compose(new V(j.s[0], j.s[1], j.s[2]), new Q(j.q[0], j.q[1], j.q[2], j.q[3]), new V(j.t[0], j.t[1], j.t[2])));
		const up = (k) => { let p = J[k].parent; while (p >= 0 && !live[p]) p = J[p].parent; return p; };
		const idx = new Int32Array(J.length).fill(-1), joints = [];
		J.forEach((j, k) => { if (live[k]) { idx[k] = joints.length; joints.push(null); } });
		J.forEach((j, k) => {
			if (!live[k]) return;
			let M = L[k], p = J[k].parent;
			while (p >= 0 && !live[p]) { M = M.multiply(L[p]); p = J[p].parent; }         // (linha × pai: o repouso do osso visto do ancestral vivo)
			const s = new V(), q = new Q(), t = new V();
			M.decompose(s, q, t);
			joints[idx[k]] = { name: j.name, node: j.node, parent: p >= 0 ? idx[p] : -1, t: [t.x, t.y, t.z], q: [q.x, q.y, q.z, q.w], s: [s.x, s.y, s.z] };
		});
		const to = J.map((j, k) => (live[k] ? idx[k] : up(k) >= 0 ? idx[up(k)] : idx[hip]));      // (o osso de cada junta antiga)
		const ji = new Uint16Array(D.ji.length);
		for (let i = 0; i < ji.length; i++) ji[i] = to[D.ji[i]];
		const order = [], seen = new Set(), visit = (k) => { if (seen.has(k)) return; const p = joints[k].parent; if (p >= 0) visit(p); seen.add(k); order.push(k); };
		joints.forEach((_, k) => visit(k));
		const E = (D._lite = { joints, order, pos: D.pos, nrm: D.nrm, uv: D.uv, idx: D.idx, ji, jw: D.jw, color: D.color, normal: D.normal, tint: D.tint, _full: D });
		return E;
	},
	// GLB → { joints: [{ name, parent, t, q, s }], order, pos, nrm, uv, idx, ji, jw, images: [{ mime, bytes }], color, normal }
	parse(buf) {
		const dv = new DataView(buf);
		if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('não é GLB');
		const jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
		const binOff = 20 + jl + 8;
		const T = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
		const W = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
		const acc = (i) => {
			const a = J.accessors[i], v = J.bufferViews[a.bufferView], C = T[a.componentType], n = a.count * W[a.type];
			const off = binOff + (v.byteOffset || 0) + (a.byteOffset || 0);
			if (v.byteStride && v.byteStride !== C.BYTES_PER_ELEMENT * W[a.type]) throw new Error('GLB com dados intercalados');
			return new C(buf.slice(off, off + n * C.BYTES_PER_ELEMENT));
		};
		const nodes = J.nodes, par = {};
		nodes.forEach((n, i) => (n.children || []).forEach((c) => { par[c] = i; }));
		const skin = J.skins[0], jidx = new Map(skin.joints.map((n, k) => [n, k]));
		const mn = nodes.findIndex((n) => n.mesh !== undefined && n.skin !== undefined);
		const prim = J.meshes[nodes[mn].mesh].primitives[0], A = prim.attributes;
		// o pai de cada junta (um nó que não é junta no meio — "Armature" — entra como transformação fixa da junta de cima)
		const joints = skin.joints.map((n) => {
			const N = nodes[n];
			if (N.matrix) throw new Error('GLB com matriz no nó');
			let p = par[n], pre = null;
			while (p !== undefined && !jidx.has(p)) { const P = nodes[p]; if (P.rotation || P.translation || (P.scale && P.scale.some((x) => Math.abs(x - 1) > 1e-4))) pre = P; p = par[p]; }
			if (pre) throw new Error('GLB: nó intermediário com transformação');
			return { name: N.name, node: n, parent: p === undefined ? -1 : jidx.get(p), t: N.translation || [0, 0, 0], q: N.rotation || [0, 0, 0, 1], s: N.scale || [1, 1, 1] };
		});
		// pais antes dos filhos (o Babylon calcula os ossos na ordem da lista)
		const order = [], seen = new Set(), visit = (k) => { if (seen.has(k)) return; const p = joints[k].parent; if (p >= 0) visit(p); seen.add(k); order.push(k); };
		joints.forEach((_, k) => visit(k));
		const mat = J.materials[prim.material] || {}, pbr = mat.pbrMetallicRoughness || {};
		const img = (ti) => {
			if (!ti) return null;
			const im = J.images[J.textures[ti.index].source], v = J.bufferViews[im.bufferView], off = binOff + (v.byteOffset || 0);
			return { mime: im.mimeType, bytes: buf.slice(off, off + v.byteLength) };
		};
		return {
			joints, order, pos: acc(A.POSITION), nrm: acc(A.NORMAL), uv: A.TEXCOORD_0 !== undefined ? acc(A.TEXCOORD_0) : null,
			idx: acc(prim.indices), ji: acc(A.JOINTS_0), jw: acc(A.WEIGHTS_0),
			color: img(pbr.baseColorTexture), normal: img(mat.normalTexture), tint: pbr.baseColorFactor || null,
		};
	},
	// Liga o GLB ao boneco 3D do jogador (Char3DActor): o modelo chega e passa a valer no próximo quadro.
	// MODO do protagonista: 'busto' (o padrão: a cabeça do heroi_base.glb no corpo já vestido — HeroBust), 'pintado' (?heroi=pintado: o
	// corpo de cueca com a roupa pintada por cima) ou 'antigo' (?heroi=antigo: heroi.glb, a roupa fixa da textura).
	get mode() {
		const q = typeof location !== 'undefined' ? location.search : '';
		if (/[?&]heroi=antigo\b/.test(q) || typeof NpcGLB === 'undefined') return 'antigo';
		return /[?&]heroi=pintado\b/.test(q) ? 'pintado' : 'busto';
	},
	attach(C3) {
		if (!this.on || typeof AssetIO === 'undefined' || !AssetIO.available) return;
		const mode = this.mode;
		if (mode === 'busto') return HeroBust.attach(C3, this.specNow());
		this.load(this.urlNow).then((D) => {
			if (!D) C3._glbFail = true;
			if (!D || C3.root.isDisposed()) return;
			try {
				const nude = mode === 'pintado';
				if (nude) D._model = 'heroi';
				const look = nude ? this.lookOf() : null;
				C3.glb = new HeroGLBRig(C3.scene, C3, D, look ? { material: NpcGLB.material(C3.scene, D, look) } : {});
				if (look) { C3.glb.dressed = true; NpcGLB._dress(C3.glb, look); }
			} catch (e) { C3._glbFail = true; console.warn('[HeroGLB] não montou o modelo:', e); }
		});
	},
	specNow() { return typeof PlayerLook !== 'undefined' && PlayerLook.spec ? PlayerLook.spec() : {}; },
	// A ROUPA DO JOGADOR no modelo de cueca: a ficha dele (PlayerLook.spec — a peça vestida, a cor tingida, a pele e o cabelo) vira o traje
	// da pintura dos NPCs (top: regata · camiseta · manga comprida; legs: bermuda · calça; o chinelo deixa o pé de pele; boné, touca e
	// chapéu de pescador são peças de malha).
	TOP: { tank: 'tank', tshirt: 'tee', polo: 'tee', jersey: 'tee', hoodie: 'long', jacket: 'long', none: 'bare' },
	HAT: { cap: 'cap', cap_back: 'cap', beanie: 'beanie', bucket: 'bucket' },
	lookOf(spec) {
		if (!spec) spec = typeof PlayerLook !== 'undefined' && PlayerLook.spec ? PlayerLook.spec() : {};
		const P = { model: 'heroi', top: this.TOP[spec.top] || (spec.top ? 'tee' : 'bare'), legs: /shorts/.test(spec.bottom || '') ? 'shorts' : 'pants', hat: this.HAT[spec.head] || null, w: 1 };
		const L = NpcGLB.lookOf(spec, P);
		L.flip = spec.shoes === 'flipflop';
		L.key += L.flip ? '|chinelo' : '';
		return L;
	},
	// Trocou de roupa (Char3D._playerSpec): repinta o modelo.
	dress(C3, spec) {
		if (this.mode === 'busto') return HeroBust.dress(C3, spec);
		const R = C3 && C3.glb;
		if (!R || !R.dressed) return;
		try { NpcGLB._dress(R, this.lookOf(spec)); } catch (e) { console.warn('[HeroGLB] roupa:', e); }
	},
};

// ============================================================================
// HeroBust — o PROTAGONISTA = a CABEÇA dele (heroi_base.glb) no CORPO JÁ VESTIDO de um dos homens dos NPCs (homem_magro_trabalho:
// camiseta e bermuda · _regata · _casaco · _semcamisa · _sunga), escolhido pela parte de cima e de baixo que ele veste (Outfit). Como
// todos os GLB têm o mesmo esqueleto (tools/glb_rig), a cabeça passa de um modelo ao outro osso a osso: cada vértice dela vai da pose
// de repouso do herói à do corpo pela média dos ossos que o puxam (v' = Σ w·(v · W_herói⁻¹ · W_corpo)), e vira uma peça de malha presa
// ao esqueleto do corpo. A cabeça do corpo some (os triângulos dela saem do índice); o pescoço dos dois se sobrepõe (sem buraco).
// Cores: o corpo é pintado como os NPCs vestidos (a pele do jogador, a cor da blusa e da calça dele); a cabeça, com a pele e o cabelo.
// Trocar de roupa troca o corpo (outro GLB) ou só repinta.
// ============================================================================
const HeroBust = {
	HEAD: /^(Head|FacialBone|[RL]_Eye)$/,
	NECK: /^NeckTwist0[12]$/,
	// parte de cima (forma do gerador) → o corpo vestido; a parte de baixo vem do modelo (bermuda, calça, sunga) e é pintada da cor da peça
	BODY: { tank: 'homem_magro_regata', tee: 'homem_magro_trabalho', long: 'homem_magro_casaco', bare: 'homem_magro_semcamisa' },
	bodyOf(spec) {
		const top = HeroGLB.TOP[spec.top] || (spec.top ? 'tee' : 'bare');
		let id = this.BODY[top] || 'homem_magro_trabalho';
		if (top === 'bare' && /swim|sunga/.test(spec.bottom || '')) id = 'homem_magro_sunga';
		return id;
	},
	lookOf(spec, id) {
		const M = NpcGLB.MODELS[id], P = { model: id, top: M.dressed.top, legs: M.dressed.legs, hat: HeroGLB.HAT[spec.head] || null, w: 1 };
		const L = NpcGLB.lookOf(spec, P);
		// calça escolhida num corpo de bermuda: a perna de pele vira calça (e o contrário não dá: a calça modelada fica)
		L.legPaint = /shorts/.test(M.dressed.legs) && !/shorts|swim/.test(spec.bottom || '') ? 1 : 0;
		if (L.legPaint) L.key += '|calca';
		// a ESTAMPA e o ESTILO da blusa (NpcGLBPrint): a da ficha, e a polo pela forma (gola e carcela)
		const pat = spec.pattern || (spec.top === 'polo' ? 'polo' : null);
		if (pat && M.dressed.top !== 'bare' && NpcGLBPrint.PATTERNS.includes(pat)) {
			const PAL = NpcData.PAL, hex = NpcData.hexrgb, pick = (n, fb) => hex((PAL[n] || PAL[fb] || PAL.branco)[3]);
			L.pattern = pat; L.acc = pick(spec.accent, 'branco'); L.acc2 = pick(spec.accent2 || spec.accent, 'branco');
			L.key += '|' + pat + ':' + L.acc.join('.') + ':' + L.acc2.join('.');
		}
		L.seam = [0.72, 0.8]; L.key += '|junta';                                    // (o tom da pele medido logo abaixo do corte do pescoço)
		return L;
	},
	headLook(spec) { const L = NpcGLB.lookOf(spec, { model: 'heroi', top: 'bare', legs: 'shorts', hat: null, w: 1 }); L.key = 'busto|' + L.key; L.seam = [0.79, 0.84]; return L; },      // (o tom: logo acima do corte)
	attach(C3, spec) {
		const id = this.bodyOf(spec), job = (C3._bustJob = (C3._bustJob || 0) + 1);
		Promise.all([HeroGLB.load(HeroGLB.url), HeroGLB.load(NpcGLB.MODELS[id].url)]).then(([H, B]) => {
			if (!H || !B) C3._glbFail = true;                                    // (a tela de carregamento não espera a textura que não vem)
			if (!H || !B || C3.root.isDisposed() || job !== C3._bustJob) return;
			try {
				H._model = 'heroi'; B._model = id;
				const look = this.lookOf(spec, id), old = C3.glb;
				const R = new HeroGLBRig(C3.scene, C3, B, { name: 'heroi_busto', material: NpcGLB.material(C3.scene, B, look) });
				R.dressed = true; R.bust = true; R.modelId = id;
				this._trim(R);
				const go = () => { if (R.mesh.isDisposed()) return; if (B._npcBase) this._trim(R, B._npcBase); else setTimeout(go, 120); };      // (a textura chega depois: aí corta pelo plano, guardando o pano)
				go();
				NpcGLB._dress(R, look);
				R.head = this._head(R, H, B, this.headLook(spec));
				if (old) { if (old._on) R._show(true); old.dispose(); }
				C3.glb = R;
			} catch (e) { C3._glbFail = true; console.warn('[HeroBust] não montou o protagonista:', e); }
		});
	},
	// Trocou de roupa: outro corpo (outro GLB) ou só as cores.
	dress(C3, spec) {
		const R = C3 && C3.glb;
		if (!R || !R.bust) return;
		const id = this.bodyOf(spec);
		if (id !== R.modelId) return this.attach(C3, spec);
		try {
			NpcGLB._dress(R, this.lookOf(spec, id));
			if (R.head) R.head.material = NpcGLB.material(R.mesh.getScene(), R.head._D, this.headLook(spec));
		} catch (e) { console.warn('[HeroBust] roupa:', e); }
	},
	// a pose de repouso de cada osso no espaço do modelo (a cadeia das transformações locais)
	_world(D) {
		if (D._W) return D._W;
		const W = [], V = BABYLON.Vector3;
		for (const k of D.order) {
			const j = D.joints[k], L = BABYLON.Matrix.Compose(new V(j.s[0], j.s[1], j.s[2]), new BABYLON.Quaternion(j.q[0], j.q[1], j.q[2], j.q[3]), new V(j.t[0], j.t[1], j.t[2]));
			W[k] = j.parent >= 0 ? L.multiply(W[j.parent]) : L;
		}
		return (D._W = W);
	},
	_dom(D, v) { let b = 0, bw = -1; for (let i = 0; i < 4; i++) { const w = D.jw[v * 4 + i]; if (w > bw) { bw = w; b = D.ji[v * 4 + i]; } } return b; },
	// O CORTE DO PESCOÇO: um plano reto (altura da base do pescoço do corpo, na pose de repouso, em fração da altura do modelo). A cabeça do
	// herói é recortada EXATAMENTE nele (o triângulo que cruza o plano é cortado, não sai inteiro: a borda fica reta, não em dentes) e vai
	// um tico para fora (INFLA, ao longo da normal), por cima do pescoço do corpo; o corpo perde a pele e o cabelo acima do plano (a borda
	// serrilhada dele fica por baixo da do herói); no casaco, o PANO acima do corte fica (o capuz).
	NECK_CUT: 0.004, OVER: 0.005, INFLA: 0.0016,
	_cutY(B) {
		const W = this._world(B), k = B.joints.findIndex((j) => j.name === 'NeckTwist01');
		return (k >= 0 ? W[k].getTranslation().y : 0.785) + this.NECK_CUT;
	},
	// a cabeça do corpo sai: antes de a textura chegar, o triângulo preso à cabeça (2 ou 3 vértices); depois (base: as regiões da textura),
	// o que está acima do corte e não é pano
	_trim(R, base) {
		const D = R.D, isH = D.joints.map((j) => this.HEAD.test(j.name)), I = D.idx, out = [], P = D.pos, U = D.uv, cy = this._cutY(D) + this.OVER;
		if (!base) {
			for (let t = 0; t < I.length; t += 3) { let h = 0; for (let e = 0; e < 3; e++) if (isH[this._dom(D, I[t + e])]) h++; if (h < 2) out.push(I[t], I[t + 1], I[t + 2]); }
			R.mesh.makeGeometryUnique();
			R.mesh.setIndices(out);
			for (const m of R.xr || []) { m.makeGeometryUnique(); m.setIndices(out); }        // (o raio-X também sem a cabeça do corpo)
			return;
		}
		const hood = !!(NpcGLB.MODELS[R.modelId] || {}).longTop;                        // (o casaco tem capuz: o pano acima do corte fica)
		const clsAt = (u, v) => { const S = base.S, x = Math.min(S - 1, Math.max(0, Math.floor(u * S))), y = Math.min(S - 1, Math.max(0, Math.floor(v * S))); return base.cls[y * S + x]; };
		const pos = Array.from(P), nrm = Array.from(D.nrm), uv = U ? Array.from(U) : null, ji = Array.from(D.ji), jw = Array.from(D.jw);
		const edge = new Map(), cut = (a, b) => {                                       // (o vértice novo na borda do corte, um por aresta)
			const key = a < b ? a + ',' + b : b + ',' + a;
			if (edge.has(key)) return edge.get(key);
			const f = (P[a * 3 + 1] - cy) / (P[a * 3 + 1] - P[b * 3 + 1]), o = pos.length / 3, w = new Map();
			for (let i = 0; i < 3; i++) pos.push(P[a * 3 + i] + (P[b * 3 + i] - P[a * 3 + i]) * f);
			const n = [0, 1, 2].map((i) => D.nrm[a * 3 + i] + (D.nrm[b * 3 + i] - D.nrm[a * 3 + i]) * f), nl = Math.hypot(...n) || 1;
			nrm.push(n[0] / nl, n[1] / nl, n[2] / nl);
			if (uv) uv.push(U[a * 2] + (U[b * 2] - U[a * 2]) * f, U[a * 2 + 1] + (U[b * 2 + 1] - U[a * 2 + 1]) * f);
			for (let i = 0; i < 4; i++) { w.set(D.ji[a * 4 + i], (w.get(D.ji[a * 4 + i]) || 0) + D.jw[a * 4 + i] * (1 - f)); w.set(D.ji[b * 4 + i], (w.get(D.ji[b * 4 + i]) || 0) + D.jw[b * 4 + i] * f); }
			const top = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4), sw = top.reduce((s2, e) => s2 + e[1], 0) || 1;
			for (let i = 0; i < 4; i++) { ji.push(top[i] ? top[i][0] : 0); jw.push(top[i] ? top[i][1] / sw : 0); }
			edge.set(key, o);
			return o;
		};
		for (let t = 0; t < I.length; t += 3) {
			const v = [I[t], I[t + 1], I[t + 2]], a = v[0], b = v[1], c = v[2];
			let cloth = 0;
			if (U) for (const [u, w] of [[(U[a * 2] + U[b * 2] + U[c * 2]) / 3, (U[a * 2 + 1] + U[b * 2 + 1] + U[c * 2 + 1]) / 3], [U[a * 2], U[a * 2 + 1]], [U[b * 2], U[b * 2 + 1]], [U[c * 2], U[c * 2 + 1]]]) { const k = clsAt(u, w); if (k === 3 || k === 4) cloth++; }
			const d = v.map((i) => cy - P[i * 3 + 1]);                                    // (≥ 0: abaixo do corte, fica)
			if ((hood && cloth >= 3) || (d[0] >= 0 && d[1] >= 0 && d[2] >= 0)) { out.push(a, b, c); continue; }
			if (d[0] < 0 && d[1] < 0 && d[2] < 0) continue;
			const poly = [];
			for (let e = 0; e < 3; e++) {
				const e1 = (e + 1) % 3;
				if (d[e] >= 0) poly.push(v[e]);
				if ((d[e] >= 0) !== (d[e1] >= 0)) poly.push(cut(v[e], v[e1]));
			}
			for (let e = 1; e + 1 < poly.length; e++) out.push(poly[0], poly[e], poly[e + 1]);
		}
		const vd = new BABYLON.VertexData();
		vd.positions = pos; vd.normals = nrm; if (uv) vd.uvs = uv; vd.indices = out;
		vd.matricesIndices = ji; vd.matricesWeights = jw;
		for (const m of [R.mesh, ...(R.xr || [])]) { m.makeGeometryUnique(); vd.applyToMesh(m, false); m.numBoneInfluencers = 4; }
	},
	// a cabeça e o pescoço do herói, levados à pose do corpo e presos ao esqueleto dele, recortados no plano do pescoço (uma vez por par)
	_geo(H, B) {
		const key = B._model;
		if (!H._bust) H._bust = new Map();
		if (H._bust.has(key)) return H._bust.get(key);
		const WH = this._world(H), WB = this._world(B), byName = new Map(B.joints.map((j, k) => [j.name, k]));
		const jm = H.joints.map((j) => (byName.has(j.name) ? byName.get(j.name) : 0));
		const T = H.joints.map((j, k) => WH[k].clone().invert().multiply(WB[jm[k]]));
		const cy = this._cutY(B), V = BABYLON.Vector3, p = new V(), n = new V(), tp = new V(), tn = new V(), cache = new Map();
		const vert = (v) => {                                                          // o vértice do herói na pose do corpo
			let o = cache.get(v);
			if (o) return o;
			p.set(H.pos[v * 3], H.pos[v * 3 + 1], H.pos[v * 3 + 2]); n.set(H.nrm[v * 3], H.nrm[v * 3 + 1], H.nrm[v * 3 + 2]);
			let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0;
			const w = new Map();
			for (let i = 0; i < 4; i++) {
				const k = H.jw[v * 4 + i];
				if (!k) continue;
				V.TransformCoordinatesToRef(p, T[H.ji[v * 4 + i]], tp); V.TransformNormalToRef(n, T[H.ji[v * 4 + i]], tn);
				x += tp.x * k; y += tp.y * k; z += tp.z * k; nx += tn.x * k; ny += tn.y * k; nz += tn.z * k;
				const j = jm[H.ji[v * 4 + i]]; w.set(j, (w.get(j) || 0) + k);
			}
			const nl = Math.hypot(nx, ny, nz) || 1;
			o = { p: [x, y, z], n: [nx / nl, ny / nl, nz / nl], uv: H.uv ? [H.uv[v * 2], H.uv[v * 2 + 1]] : [0, 0], w, id: -1 };
			cache.set(v, o);
			return o;
		};
		const mix = (A, B2, f) => {                                                    // o ponto na borda do corte (entre A e B, na fração f)
			const L = (a, b) => a.map((x, i) => x + (b[i] - x) * f), w = new Map();
			for (const [j, k] of A.w) w.set(j, k * (1 - f));
			for (const [j, k] of B2.w) w.set(j, (w.get(j) || 0) + k * f);
			const nn = L(A.n, B2.n), nl = Math.hypot(...nn) || 1;
			return { p: L(A.p, B2.p), n: nn.map((x) => x / nl), uv: L(A.uv, B2.uv), w, id: -1 };
		};
		const pos = [], nrm = [], uv = [], ji = [], jw = [], idx = [], I = H.idx;
		const emit = (o) => {
			if (o.id >= 0) return o.id;
			o.id = pos.length / 3;
			const f = this.INFLA;
			pos.push(o.p[0] + o.n[0] * f, o.p[1] + o.n[1] * f, o.p[2] + o.n[2] * f); nrm.push(...o.n); uv.push(...o.uv);
			const top = [...o.w].sort((a, b) => b[1] - a[1]).slice(0, 4), sw = top.reduce((s, e) => s + e[1], 0) || 1;
			for (let i = 0; i < 4; i++) { ji.push(top[i] ? top[i][0] : 0); jw.push(top[i] ? top[i][1] / sw : 0); }
			return o.id;
		};
		for (let t = 0; t < I.length; t += 3) {
			const A = [vert(I[t]), vert(I[t + 1]), vert(I[t + 2])], d = A.map((o) => o.p[1] - cy);
			if (d[0] < 0 && d[1] < 0 && d[2] < 0) continue;
			if (d[0] >= 0 && d[1] >= 0 && d[2] >= 0) { idx.push(emit(A[0]), emit(A[1]), emit(A[2])); continue; }
			const poly = [];                                                           // (Sutherland–Hodgman: o triângulo cortado no plano)
			for (let e = 0; e < 3; e++) {
				const P0 = A[e], P1 = A[(e + 1) % 3], d0 = d[e], d1 = d[(e + 1) % 3];
				if (d0 >= 0) poly.push(P0);
				if ((d0 >= 0) !== (d1 >= 0)) poly.push(mix(P0, P1, d0 / (d0 - d1)));
			}
			for (let e = 1; e + 1 < poly.length; e++) idx.push(emit(poly[0]), emit(poly[e]), emit(poly[e + 1]));
		}
		const vd = new BABYLON.VertexData();
		vd.positions = pos; vd.normals = nrm; if (H.uv) vd.uvs = uv; vd.indices = idx;
		vd.matricesIndices = ji; vd.matricesWeights = jw;
		H._bust.set(key, vd);
		return vd;
	},
	_head(R, H, B, look) {
		const scene = R.mesh.getScene(), m = new BABYLON.Mesh('heroi_cabeca', scene);
		this._geo(H, B).applyToMesh(m, false);
		m.parent = R.conv; m.skeleton = R.skel; m.numBoneInfluencers = 4;
		m.material = NpcGLB.material(scene, H, look); m._D = H;
		m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m._char3d = true;
		m.renderingGroupId = R.mesh.renderingGroupId;
		return m;
	},
};

// ---------------------------------------------------------------- matrizes 3×3 (linhas) — poucas e sem alocar a cada quadro
const H3 = {
	mul(a, b, o) {
		const r = H3._t;
		for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
		for (let k = 0; k < 9; k++) o[k] = r[k];
		return o;
	},
	tmul(a, b, o) {          // aᵀ·b
		const r = H3._t;
		for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i] * b[j] + a[3 + i] * b[3 + j] + a[6 + i] * b[6 + j];
		for (let k = 0; k < 9; k++) o[k] = r[k];
		return o;
	},
	transpose(a, o) { o[0] = a[0]; o[1] = a[3]; o[2] = a[6]; o[3] = a[1]; o[4] = a[4]; o[5] = a[7]; o[6] = a[2]; o[7] = a[5]; o[8] = a[8]; return o; },
	tv(a, v) { return [a[0] * v[0] + a[3] * v[1] + a[6] * v[2], a[1] * v[0] + a[4] * v[1] + a[7] * v[2], a[2] * v[0] + a[5] * v[1] + a[8] * v[2]]; },
	mv(a, v) { return [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2]]; },
	ofQ(q, o = new Float32Array(9)) {
		const [x, y, z, w] = q;
		o[0] = 1 - 2 * (y * y + z * z); o[1] = 2 * (x * y - z * w); o[2] = 2 * (x * z + y * w);
		o[3] = 2 * (x * y + z * w); o[4] = 1 - 2 * (x * x + z * z); o[5] = 2 * (y * z - x * w);
		o[6] = 2 * (x * z - y * w); o[7] = 2 * (y * z + x * w); o[8] = 1 - 2 * (x * x + y * y);
		return o;
	},
	toQ(m, q) {              // → [x, y, z, w]
		const t = m[0] + m[4] + m[8];
		let x, y, z, w;
		if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); w = 0.25 / s; x = (m[7] - m[5]) * s; y = (m[2] - m[6]) * s; z = (m[3] - m[1]) * s; }
		else if (m[0] > m[4] && m[0] > m[8]) { const s = 2 * Math.sqrt(1 + m[0] - m[4] - m[8]); w = (m[7] - m[5]) / s; x = 0.25 * s; y = (m[1] + m[3]) / s; z = (m[2] + m[6]) / s; }
		else if (m[4] > m[8]) { const s = 2 * Math.sqrt(1 + m[4] - m[0] - m[8]); w = (m[2] - m[6]) / s; x = (m[1] + m[3]) / s; y = 0.25 * s; z = (m[5] + m[7]) / s; }
		else { const s = 2 * Math.sqrt(1 + m[8] - m[0] - m[4]); w = (m[3] - m[1]) / s; x = (m[2] + m[6]) / s; y = (m[5] + m[7]) / s; z = 0.25 * s; }
		q[0] = x; q[1] = y; q[2] = z; q[3] = w;
		return q;
	},
	// a menor rotação que leva a direção a (unitária) para b
	between(a, b) {
		const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
		if (d < -0.9999) return H3.ofQ([1, 0, 0, 0]);
		const w = 1 + d, n = Math.hypot(c[0], c[1], c[2], w);
		return H3.ofQ([c[0] / n, c[1] / n, c[2] / n, w / n]);
	},
	_t: new Float32Array(9),
};

class HeroGLBRig {
	// O par de cada osso do GLB no gerador. g: osso do gerador (índice na ordem do Worker: root, pelvis, chest, head, uarm_R, farm_R,
	// hand_R, thigh_R, shin_R, foot_R, uarm_L, farm_L, hand_L, thigh_L, shin_L, foot_L); mix: [outro osso, fração] (metade do caminho);
	// to: o osso filho que dá a direção do membro (endireitado para baixo no repouso).
	static get MAP() {
		const M = {
			Hip: { g: 1 }, Pelvis: { g: 1 }, Waist: { g: 1 }, Spine01: { g: 1, mix: [2, 0.5] }, Spine02: { g: 2 },
			NeckTwist01: { g: 2, mix: [3, 0.5] }, NeckTwist02: { g: 3 }, Head: { g: 3 },
		};
		for (const [sd, o] of [['R', 0], ['L', 6]]) {
			M[sd + '_Upperarm'] = { g: 4 + o, to: sd + '_Forearm' };
			M[sd + '_Forearm'] = { g: 5 + o, to: sd + '_Hand' };
			M[sd + '_Hand'] = { g: 6 + o, to: sd + '_Mid1' };
			M[sd + '_Thigh'] = { g: 7 + o, to: sd + '_Calf' };
			M[sd + '_Calf'] = { g: 8 + o, to: sd + '_Foot' };
			M[sd + '_Foot'] = { g: 9 + o };
		}
		return M;
	}
	// opts: { material (o da cor do NPC; sem ele, o do arquivo), name }
	constructor(scene, C3, D, opts = {}) {
		this.C3 = C3; this.D = D;
		const n = D.joints.length, J = D.joints;
		// repouso: rotação e posição no mundo do glTF
		this.Wb = J.map(() => new Float32Array(9)); this.Pb = J.map(() => [0, 0, 0]); this.Lb = J.map((j) => H3.ofQ(j.q));
		for (const k of D.order) {
			const j = J[k], p = j.parent;
			if (p < 0) { this.Wb[k].set(this.Lb[k]); this.Pb[k] = j.t.slice(); }
			else { H3.mul(this.Wb[p], this.Lb[k], this.Wb[k]); const d = H3.mv(this.Wb[p], j.t); this.Pb[k] = [this.Pb[p][0] + d[0], this.Pb[p][1] + d[1], this.Pb[p][2] + d[2]]; }
		}
		const byName = new Map(J.map((j, k) => [j.name, k])), MAP = HeroGLBRig.MAP;
		this.map = J.map(() => null);
		for (const [name, m] of Object.entries(MAP)) {
			const k = byName.get(name);
			if (k === undefined) continue;
			const e = { g: m.g, mix: m.mix || null, base: new Float32Array(this.Wb[k]) };
			if (m.to && byName.has(m.to)) {         // endireitado: a direção do membro vai para baixo (−Y)
				const c = this.Pb[byName.get(m.to)], p = this.Pb[k], d = [c[0] - p[0], c[1] - p[1], c[2] - p[2]], L = Math.hypot(d[0], d[1], d[2]) || 1;
				H3.mul(H3.between([d[0] / L, d[1] / L, d[2] / L], [0, -1, 0]), this.Wb[k], e.base);
			}
			this.map[k] = e;
		}
		this.wrist = { R: byName.get('R_Hand'), L: byName.get('L_Hand') };
		// DEDOS: fechados em volta do que está na mão (e na briga). Cada falange gira no eixo dos nós dos dedos (do mindinho ao
		// indicador, no repouso), para o lado da palma; o polegar fecha menos.
		this.curl = { R: 0, L: 0 }; this.fingers = { R: [], L: [] }; this.fac = { R: null, L: null };      // (fac: quanto cada dedo fecha — o dedo no gatilho, o polegar ao longo do ferro)
		for (const sd of ['R', 'L']) {
			const ix = byName.get(sd + '_Index1'), pk = byName.get(sd + '_Pinky1'), h = byName.get(sd + '_Hand');
			if (ix === undefined || pk === undefined || h === undefined) continue;
			const a = this.Pb[ix], b = this.Pb[pk], ax = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], L = Math.hypot(ax[0], ax[1], ax[2]) || 1;
			for (let c = 0; c < 3; c++) ax[c] /= L;
			// a palma olha para o corpo: a ponta do dedo médio girada um pouco tem de chegar mais perto do meio (x = 0)
			const m1 = this.Pb[byName.get(sd + '_Mid1')], hp = this.Pb[h], d = [m1[0] - hp[0], m1[1] - hp[1], m1[2] - hp[2]];
			const tip = H3.mv(HeroGLBRig._axisRot(ax, 0.3), d), sgn = Math.abs(hp[0] + tip[0]) < Math.abs(hp[0] + d[0]) ? 1 : -1;
			for (const f of ['Index', 'Mid', 'Ring', 'Pinky', 'Thumb']) for (let n = 1; n <= 3; n++) {
				const k = byName.get(sd + '_' + f + n);
				if (k === undefined) continue;
				const al = H3.tv(this.Wb[k], ax);          // o eixo no espaço do osso
				this.fingers[sd].push({ k, f, axis: al, s: sgn * (f === 'Thumb' ? (n === 1 ? 0.15 : 0.45) : n === 1 ? 1.25 : 1.35) });
				this.map[k] = this.map[k] || null;
			}
		}
		this.fingerOf = new Map();
		for (const sd of ['R', 'L']) for (const F of this.fingers[sd]) this.fingerOf.set(F.k, [sd, F]);
		this.Pc = J.map(() => [0, 0, 0]);
		this.hip = byName.get('Hip');
		if (this.hip === undefined) throw new Error('GLB sem o osso Hip');
		this.headBone = byName.get('Head'); this.headK = 1;          // (headK: a cabeça em escala — NpcGLB.MODELS[].head, para todos terem a mesma proporção)
		let top = 0;
		for (let i = 1; i < D.pos.length; i += 3) top = Math.max(top, D.pos[i]);
		this.height = top;
		// a malha (no espaço do glTF, debaixo do nó que espelha X para o Babylon)
		const nm = opts.name || 'heroi_glb';
		this.conv = new BABYLON.TransformNode(nm, scene);
		this.conv.parent = C3.root;
		const mesh = this.mesh = HeroGLB.twin(HeroGLB.source(scene, D), nm + '_malha', this.conv);
		mesh.setEnabled(true);
		mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh._char3d = true;
		mesh.renderingGroupId = C3.actor.mesh.renderingGroupId;
		// o esqueleto (os ossos na ordem pais-antes; o índice de cada um é o da junta no arquivo)
		const sk = this.skel = new BABYLON.Skeleton(nm + '_esqueleto', nm + '_esqueleto', scene);
		this.bones = new Array(n);
		this._m = new BABYLON.Matrix(); this._q = new BABYLON.Quaternion(); this._v = new BABYLON.Vector3(); this._s = new BABYLON.Vector3();
		for (const k of D.order) {
			const j = J[k], L = BABYLON.Matrix.Compose(new BABYLON.Vector3(j.s[0], j.s[1], j.s[2]), new BABYLON.Quaternion(j.q[0], j.q[1], j.q[2], j.q[3]), new BABYLON.Vector3(j.t[0], j.t[1], j.t[2]));
			this.bones[k] = new BABYLON.Bone(j.name, sk, j.parent >= 0 ? this.bones[j.parent] : null, L, L.clone(), L.clone(), k);
		}
		mesh.skeleton = sk;
		mesh.numBoneInfluencers = 4;
		this.ownMat = !opts.material;
		mesh.material = this.material = opts.material || HeroGLBRig.material(scene, D);
		// os níveis de RESOLUÇÃO (os NPCs: opts.lods = [triângulos no L2, no L3]); as malhas reduzidas entram na primeira vez que o nível
		// aparece, no mesmo esqueleto e material (HeroGLB.reduced)
		this.lodTris = opts.lods || null; this.lodMeshes = [mesh]; this.lodNow = 0;
		this.xr = [];
		this.W = J.map(() => new Float32Array(9));
		this._g3 = [0, 0, 0]; this._w3 = [0, 0, 0]; this._r3 = [0, 0, 0]; this._atRest = new Uint8Array(n);
		this._tq = [0, 0, 0, 1]; this._T = new Float32Array(9); this._Rg = Array.from({ length: 16 }, () => new Float32Array(9));
		this._on = false;
		this.conv.setEnabled(false);
	}
	static material(scene, D) {
		const m = new BABYLON.StandardMaterial('heroi_glb_mat', scene);
		const tex = (im) => {
			const url = URL.createObjectURL(new Blob([im.bytes], { type: im.mime }));
			const t = new BABYLON.Texture(url, scene, false, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE, () => URL.revokeObjectURL(url));
			return t;
		};
		if (D.color) m.diffuseTexture = tex(D.color);
		// (o mapa de normais do arquivo fica de fora: nesta malha ele marcava as facetas em vez de suavizar)
		m.specularColor = new BABYLON.Color3(0.08, 0.08, 0.08);
		m.specularPower = 24;
		m.backFaceCulling = false;
		return m;
	}
	// Mostra / esconde o GLB e o corpo do gerador (o que está na mão, a sombra e o raio-X continuam do gerador).
	_show(on) {
		const C = this.C3;
		for (const m of [C.body, C.polyMesh]) if (m && m.isEnabled() === on) m.setEnabled(!on);
		if (this._on !== on) { this._on = on; this.conv.setEnabled(on); }
	}
	_hideAll() {
		const C = this.C3;
		for (const m of [C.body, C.polyMesh]) if (m && m.isEnabled()) m.setEnabled(false);
		if (this._on) { this._on = false; this.conv.setEnabled(false); }
	}
	// A cada quadro, depois do Char3DActor calcular a pose (_B: 16 ossos, 3 linhas de 4 cada) e lugar.
	sync() {
		const C = this.C3, M = C.model;
		if (!M || !C.shown || (this.gate && !this.gate(C)) || !this._rest(M)) {
			if (this.hold && C.shown) { this._hideAll(); return; }                  // (NPC: esperando a textura — nada na tela, nem o gerador)
			this._show(false); return;
		}
		// (meia taxa: o NPC a média distância — nível de detalhe 1 ou mais — refaz a pose um quadro sim, outro não, alternando entre eles;
		// o lugar e o giro do corpo seguem o nó do boneco a cada quadro)
		// (de longe — L2 e L3 — o Char3DActor já refaz a pose a cada 2 ou 3 quadros, LOD_EVERY: o GLB acompanha só nos quadros em que
		// ela mudou; em L1, a meia taxa)
		// (a pose do gerador mudou desde a última vez — o NÚMERO da pose, não uma marca que alguém apaga: com a marca, um NPC andando às
		// vezes ficava com as pernas paradas, deslizando; o quadro pulado pela meia taxa fica para o próximo)
		this._hc = (this._hc | 0) + 1;
		const half = this.half && (M._lod | 0) === 1 && this._on && (this._hc & 1);
		if (!half && (C._poseN !== this._pol || !this._on)) { this._fist(C); this._apply(C._B); this._pol = C._poseN; }
		const s = this.scale * (C._sc || 1);
		if (C._posed) { C._posed = false; this._props(C, s, M); }
		const sh = this.shape, h = sh ? sh.h : 1, w = sh ? sh.w : 1;          // (porte do NPC: altura e largura)
		this.conv.scaling.set(-s * h * w, s * h, s * h * w);
		const al = C._alpha === undefined ? 1 : C._alpha;                   // (NPC nascendo / sumindo: esmaece)
		if (this.mesh.visibility !== al) { this.mesh.visibility = al; for (const m of this.extras || []) m.visibility = al; }
		this.conv.position.y = -(M.lift || 0);
		if (this.lodTris) this._lod(M);
		const g = C.actor.mesh.renderingGroupId;
		if (this.mesh.renderingGroupId !== g) for (const m of [this.mesh, ...this.xr, ...(this.extras || [])]) m.renderingGroupId = g;
		this._show(true);
	}
	// O nível de RESOLUÇÃO pelo nível de detalhe do Char3D (o tamanho na tela, com a folga dele: ninguém fica trocando): L0 e L1 a malha
	// cheia; L2 e L3 as reduzidas. Só uma está ligada; a troca é na mesma pose e no mesmo material.
	_lod(M) {
		const l = M._lod | 0, want = l <= 1 ? 0 : l === 2 ? 1 : 2;
		if (want === this.lodNow) { const m = this.lodMeshes[want]; if (m && m.material !== this.mesh0().material) m.material = this.mesh0().material; return; }
		let m = this.lodMeshes[want];
		if (m === undefined) {
			if (this.lodLater && !HeroGLB.reducedReady(this.D, this.lodTris[want - 1])) { this.lodLater(this.lodTris[want - 1]); return; }      // (not made yet: NpcGLB makes it in steps; this level waits)
			const src = HeroGLB.reduced(this.mesh0().getScene(), this.D, this.lodTris[want - 1]);
			m = this.lodMeshes[want] = src ? HeroGLB.twin(src, this.conv.name + '_lod' + want, this.conv) : null;
			if (m) { m.setEnabled(false); m.skeleton = this.skel; m.numBoneInfluencers = 4; m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m._char3d = true; }
		}
		if (!m) m = this.mesh0();                                                  // (o modelo já é leve: a cheia)
		const old = this.mesh;
		m.material = this.mesh0().material; m.visibility = old.visibility; m.renderingGroupId = old.renderingGroupId;
		if (old !== m) { if (this.lodWarm) this.lodWarm(m); old.setEnabled(false); m.setEnabled(true); this.mesh = m; }
		this.lodNow = want;
	}
	mesh0() { return this.lodMeshes ? this.lodMeshes[0] : this.mesh; }
	// A pélvis do gerador em pé (o 1º quadro da parada) e a escala: o quadril do GLB na altura do quadril do gerador.
	_rest(M) {
		if (this._restOf === M) return true;
		const I = M.clips.get('idle:none');
		if (!I || typeof I !== 'object' || !I.B) return false;
		const z = I.B[1 * 12 + 9 + 2];
		this.restZ = z;
		this.scale = (z * M.unit + (M.lift || 0)) / this.Pb[this.hip][1];
		this.k = M.unit / this.scale;          // unidade do gerador → unidade do glTF
		this.restT = [I.B[1 * 12 + 9], I.B[1 * 12 + 10], z];
		// o tronco e a cabeça do gerador na parada (a cabeça vem erguida 10° para a câmera do alto, o peito um pouco inclinado): o GLB
		// já tem a postura dele — conta só o que muda em relação a ela
		const sg = HeroGLBRig._SG, ix = HeroGLBRig._IX;
		this.Rrest = [1, 2, 3].map((g) => { const R = new Float32Array(9), o = g * 12; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) R[a * 3 + b] = sg[a] * sg[b] * I.B[o + ix[a] * 3 + ix[b]]; return R; });
		this._restOf = M;
		return true;
	}
	// O que está NA MÃO (arma, garrafa, celular) vem do gerador, preso à mão DELE: vai junto para o pulso do GLB (a mão mais perto do
	// objeto; longe das duas — coldre, mochila — fica onde está). O clarão do tiro anda com a mão direita.
	_props(C, S, M) {
		const B = C._B, u = M.unit * (C._sc || 1), d = this._dh || (this._dh = { R: [0, 0, 0], L: [0, 0, 0] });
		for (const [sd, gi] of [['R', 6], ['L', 12]]) {
			const k = this.wrist[sd], o = gi * 12, D = d[sd];
			if (k === undefined) { D[0] = D[1] = D[2] = 0; continue; }
			const g = this.Pc[k];          // glTF → corpo do gerador: (−x·S, z·S, y·S − lift) / u
			D[0] = (-g[0] * S) / u - B[o + 3]; D[1] = (g[2] * S) / u - B[o + 7]; D[2] = (g[1] * S - (M.lift || 0)) / u - B[o + 11];
		}
		const bind = C._curK && C._curK.bind;
		const near = (x, y, z, o) => { const a = x - B[o + 3], b = y - B[o + 7], c = z - B[o + 11]; return a * a + b * b + c * c; };
		for (const [name, P] of C.props) {
			if (!P || !P.mesh.isEnabled()) continue;
			// (a bar in both hands: its centre is between them — half of each hand's offset)
			if (bind && bind[name] === 'both') { const X = P.B; for (let r = 0; r < 3; r++) X[r * 4 + 3] += (d.R[r] + d.L[r]) / 2; continue; }
			const X = P.B, x = X[3], y = X[7], z = X[11], dr = near(x, y, z, 6 * 12), dl = near(x, y, z, 12 * 12);
			if (Math.min(dr, dl) > 400) continue;               // (mais de 20 unidades de qualquer mão: no corpo)
			const D = dr <= dl ? d.R : d.L;
			X[3] += D[0]; X[7] += D[1]; X[11] += D[2];
		}
		const F = C._flash;
		if (F && F.isEnabled()) { F.position.x += d.R[0] * u; F.position.y += d.R[2] * u; F.position.z += d.R[1] * u; }
	}
	static GUNS = /^(pistol|pistol_sil|revolver|smg|rifle|rifle_ak|shotgun)$/;
	static GRIP_GUN = { Index: 0.25, Mid: 0.6, Ring: 0.65, Pinky: 0.65, Thumb: 0.15 };
	static GRIP_FIRE = { Index: 0.7, Mid: 0.6, Ring: 0.65, Pinky: 0.65, Thumb: 0.15 };
	static GRIP_SUPPORT = { Index: 0.55, Mid: 0.6, Ring: 0.65, Pinky: 0.65, Thumb: 0.3 };
	// Mão fechada: segurando alguma coisa (o objeto perto daquela mão) ou brigando. Fecha e abre em ~0,15 s.
	_fist(C) {
		const B = C._B, c = C.actor.clip, fight = !!(c && /^(punch|kick|fight|brawl|block|guard|jab|hook|uppercut|elbow|knee$|roundhouse|power|flykick|grab|choke|climb|ride_|drive)/.test(c.name));
		const want = { R: fight || (c && /^(walk_umb|idle_umb)$/.test(c.name)) ? 1 : 0, L: fight ? 1 : 0 }, fac = this.fac;      // (guarda-chuva: a direita fecha no cabo)
		fac.R = fac.L = null;
		const bind = C._curK && C._curK.bind;
		for (const [name, P] of C.props) {
			if (!P || !P.mesh.isEnabled()) continue;
			if (bind && bind[name] === 'both') { want.R = want.L = 1; continue; }          // (a bar: both fists closed on it)
			const X = P.B, dd = (o) => (X[3] - B[o + 3]) ** 2 + (X[7] - B[o + 7]) ** 2 + (X[11] - B[o + 11]) ** 2, dr = dd(72), dl = dd(144);
			if (Math.min(dr, dl) < 400) {
				const grip = dr <= dl ? 'R' : 'L', other = grip === 'R' ? 'L' : 'R';
				want[grip] = 1;
				if (HeroGLBRig.GUNS.test(name)) {          // arma de fogo: o dedo no gatilho (puxa ao atirar), o polegar ao longo do ferro; a outra mão abraça por baixo
					const shoot = c && c.name === 'shoot';
					fac[grip] = shoot ? HeroGLBRig.GRIP_FIRE : HeroGLBRig.GRIP_GUN;
					want[other] = 1; fac[other] = HeroGLBRig.GRIP_SUPPORT;
				}
			}
		}
		const dt = Math.min(0.1, typeof Char3D !== 'undefined' ? Char3D.dt() : C.scene.getEngine().getDeltaTime() / 1000), k = Math.min(1, dt * 7);
		for (const sd of ['R', 'L']) this.curl[sd] += (want[sd] - this.curl[sd]) * k;
	}
	_apply(B) {
		const D = this.D, J = D.joints, W = this.W, T = this._T, Rg = this._Rg, sg = HeroGLBRig._SG, ix = HeroGLBRig._IX;
		// os ossos do gerador no espaço do glTF: R' = M·R·Mᵀ
		for (let i = 0; i < 16; i++) {
			const d = i * 12, R = Rg[i];
			for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) R[a * 3 + b] = sg[a] * sg[b] * B[d + ix[a] * 4 + ix[b]];
			if (i >= 1 && i <= 3) { const X = HeroGLBRig._mx; H3.mul(R, H3.transpose(this.Rrest[i - 1], X), R); }
		}
		if (this.style) this._style(Rg);
		const q = this._tq, qa = HeroGLBRig._qa, qb = HeroGLBRig._qb, Mx = this._m, Q = this._q;
		for (const k of D.order) {
			const p = J[k].parent, e = this.map[k];
			if (e) {
				let R = Rg[e.g];
				if (e.mix) {          // metade do caminho entre dois ossos
					H3.toQ(R, qa); H3.toQ(Rg[e.mix[0]], qb);
					const f = e.mix[1], dt = qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3], sb = dt < 0 ? -f : f;
					for (let c = 0; c < 4; c++) q[c] = qa[c] * (1 - f) + qb[c] * sb;
					const L = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]); for (let c = 0; c < 4; c++) q[c] /= L;
					R = H3.ofQ(q, HeroGLBRig._mx);
				}
				H3.mul(R, e.base, W[k]);
			} else if (p >= 0) {
				const F = this.fingerOf.get(k), c = F ? this.curl[F[0]] : 0, fa = F && this.fac[F[0]];
				if (c > 0.01) H3.mul(W[p], H3.mul(this.Lb[k], HeroGLBRig._axisRot(F[1].axis, c * F[1].s * (fa ? fa[F[1].f] : 1), HeroGLBRig._mc), HeroGLBRig._mc), W[k]);
				else {
					H3.mul(W[p], this.Lb[k], W[k]);
					// (dedo aberto, já na pose de repouso desde o quadro anterior: o osso local não muda — nada a recompor)
					if (this._atRest[k]) { const Pc = this.Pc[k], a = W[p], pp = this.Pc[p], t = J[k].t; Pc[0] = pp[0] + a[0] * t[0] + a[1] * t[1] + a[2] * t[2]; Pc[1] = pp[1] + a[3] * t[0] + a[4] * t[1] + a[5] * t[2]; Pc[2] = pp[2] + a[6] * t[0] + a[7] * t[1] + a[8] * t[2]; continue; }
					this._atRest[k] = 2;          // (marcado depois de gravar o repouso abaixo)
				}
				if (c > 0.01) this._atRest[k] = 0;
			}
			else W[k].set(this.Lb[k]);
			// rotação local = (mundo do pai)ᵀ · mundo
			if (p >= 0) H3.tmul(W[p], W[k], T); else T.set(W[k]);
			H3.toQ(T, q);
			const j = J[k];
			Q.set(q[0], q[1], q[2], q[3]);
			let t = j.t;
			if (k === this.hip) {             // o quadril anda com a pélvis do gerador
				const d = 1 * 12, g = this._g3, w = this._w3, P = this.Pb[k], kk = this.k;
				g[0] = B[d + 3] - this.restT[0]; g[1] = B[d + 7] - this.restT[1]; g[2] = B[d + 11] - this.restT[2];
				for (let c = 0; c < 3; c++) w[c] = P[c] + sg[c] * g[ix[c]] * kk;
				if (p >= 0) { const pp = this.Pb[p], a = W[p], x = w[0] - pp[0], y = w[1] - pp[1], z = w[2] - pp[2], r = this._r3; r[0] = a[0] * x + a[3] * y + a[6] * z; r[1] = a[1] * x + a[4] * y + a[7] * z; r[2] = a[2] * x + a[5] * y + a[8] * z; t = r; } else t = w;
			}
			const Pc = this.Pc[k];
			if (p >= 0) { const a = W[p], pp = this.Pc[p]; Pc[0] = pp[0] + a[0] * t[0] + a[1] * t[1] + a[2] * t[2]; Pc[1] = pp[1] + a[3] * t[0] + a[4] * t[1] + a[5] * t[2]; Pc[2] = pp[2] + a[6] * t[0] + a[7] * t[1] + a[8] * t[2]; } else { Pc[0] = t[0]; Pc[1] = t[1]; Pc[2] = t[2]; }
			const hk = k === this.headBone ? this.headK : 1;
			this._v.set(t[0], t[1], t[2]); this._s.set(j.s[0] * hk, j.s[1] * hk, j.s[2] * hk);
			BABYLON.Matrix.ComposeToRef(this._s, Q, this._v, Mx);
			const bone = this.bones[k];
			bone.getLocalMatrix().copyFrom(Mx);
			bone.markAsDirty();
			if (this._atRest[k] === 2) this._atRest[k] = 1;
		}
	}
	// O JEITO DE ANDAR do modelo, por cima da pose do gerador (os ossos dele no espaço do glTF: frente +Z, direita −X, Y para cima):
	//   old   — idoso: o tronco mais curvado para a frente, a cabeça erguida para olhar o caminho, os braços um pouco adiante (o modelo já
	//           vem curvado e de joelho dobrado; o passo curto e lento é o clipe walk_old do gerador).
	//   heavy — gordo: pernas abertas (a barriga e as coxas), braços afastados do corpo, e o tronco balança para o lado da perna de apoio.
	_style(Rg) {
		const X = HeroGLBRig._sx, pre = (i, ax, t) => { if (t) H3.mul(HeroGLBRig._axisRot(ax, t, X), Rg[i], Rg[i]); }, ex = [1, 0, 0], ez = [0, 0, 1], d = Math.PI / 180;
		if (this.style === 'old') {
			pre(1, ex, 3 * d); pre(2, ex, 9 * d); pre(3, ex, -4 * d);
			pre(4, ex, -6 * d); pre(10, ex, -6 * d);
		} else if (this.style === 'heavy') {
			// a fase do passo: qual coxa está à frente (a direção do osso, para baixo no repouso, ganha Z para a frente)
			const zR = -Rg[7][7], zL = -Rg[13][7], ph = Math.max(-1, Math.min(1, (zR - zL) / 0.5));
			pre(7, ez, -5 * d); pre(13, ez, 5 * d); pre(8, ez, 2 * d); pre(14, ez, -2 * d);
			pre(4, ez, -13 * d); pre(10, ez, 13 * d); pre(5, ez, -6 * d); pre(11, ez, 6 * d);
			pre(2, ez, 5 * d * ph); pre(1, ez, -2.5 * d * ph); pre(3, ez, -3 * d * ph);
		}
	}
	dispose() {
		for (const m of this.extras || []) m.dispose();
		if (this.head) this.head.dispose();
		for (const m of this.xr) { m.material.dispose(); m.dispose(); }
		this._show(false);
		for (const m of this.lodMeshes || [this.mesh]) if (m && !m.isDisposed()) m.dispose();
		this.skel.dispose(); if (this.ownMat) this.material.dispose(); this.conv.dispose();
	}
}
HeroGLBRig._SG = [-1, 1, 1];          // M: (x, y, z) → (−x, z, y)
HeroGLBRig._IX = [0, 2, 1];
// rotação de ângulo t em volta do eixo unitário a (linhas)
HeroGLBRig._axisRot = (a, t, o = new Float32Array(9)) => { const h = t / 2, sn = Math.sin(h); return H3.ofQ([a[0] * sn, a[1] * sn, a[2] * sn, Math.cos(h)], o); };
HeroGLBRig._mc = new Float32Array(9);
HeroGLBRig._sx = new Float32Array(9);
HeroGLBRig._qa = [0, 0, 0, 1]; HeroGLBRig._qb = [0, 0, 0, 1]; HeroGLBRig._mx = new Float32Array(9);
