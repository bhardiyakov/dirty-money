// ============================================================================
// CarArt3D — os carros em 3D DE VERDADE (assets/cars/carros3d.js, gerado por tools/carros3d a partir do gerador procedural de
// veículos): carroceria com volume, vidros, faróis, lanternas e as QUATRO RODAS separadas, que rolam e esterçam, com a carroceria
// balançando sobre a suspensão. Substitui o sprite do atlas (CarActor) nos modelos que existem no arquivo; motos, bicicletas e
// barcos continuam no atlas 2D. Config.art.cars3d = false (ou ?cars2d na URL) volta aos sprites.
//
//   • UMA malha por modelo, com INSTÂNCIAS (thin instances): todos os carros daquele modelo na tela = 1 chamada de desenho (rodas
//     inclusas: a roda é replicada nos 4 cantos e cada vértice sabe de qual roda é). Só os carros perto da câmera viram instância;
//     um único material para todos os modelos e um único buffer de atributos por modelo (~10 µs de CPU por modelo na tela).
//   • Leve para a câmera de cima: o gerador sai no detalhe 0,3, simplificado (4 mm) e sem o que nunca aparece visto de cima (fundo
//     do chassi, interior, lado de dentro das rodas) — ~4,4 mil triângulos por carro em média (o pacote original tem ~33 mil).
//   • No shader (vértice): a roda ROLA (ângulo pela distância percorrida ÷ raio) e as dianteiras ESTERÇAM; a carroceria gira em volta
//     do eixo das rodas — mergulha na freada, senta na arrancada, inclina para fora na curva, quica nos buracos — enquanto as rodas
//     ficam no chão. Amassados (fases 1..3) deformam a lataria (frente esmagada, teto afundado na fase 3).
//   • No shader (fragmento): pintura da tabela do jogo (CarSheet.PAINTS: pintura e pintura 2, desbotada, carcaça queimada), luz do
//     SOL DO MUNDO (CarArt.setSun) e do céu, brilho do verniz, reflexo do céu nos vidros e cromados, riscos e vidros trincados com
//     o amassado, banda de rodagem com sulcos (dá para ver a roda girar) e as luzes acesas (faróis, freio, setas, ré, giroflex, luminoso
//     do táxi) — que não escurecem com a noite.
//   • Profundidade "achatada": cada carro grava profundidade só numa fatia fina logo acima do chão (base + 0,30..0,47 m). Ele se esconde
//     sob prédios, viadutos e copas como antes, e os personagens 2,5D (quads a 0,5 m) continuam passando POR CIMA dele, como com o sprite.
//
// Mesma interface do CarActor (setPosition / setHeading / setY / setVariant / setDamage / setVisible / update / animate / dispose,
// rotates, tire, variant, shade, y), mais setLamps (CarLights) e setFlat (pneus furados, Vehicle).
//
// OUTROS VEÍCULOS (assets/cars/veiculos3d.js, VEH3D — o mesmo gerador, o mesmo material): motos, helicópteros e barcos. Cada modelo
// tem um `kind` e o ator muda o jeito de andar:
//   • moto: duas rodas no plano do meio (a da frente esterça); o veículo INTEIRO deita na curva (setLean, pela linha das rodas no
//     chão) e cai de lado (setModel('<id>_caida')); `seat` = o ponto do banco, onde o RiderActor põe o piloto 2,5D.
//   • barco: origem na linha d'água (y do sprite antigo − 0,8); o que fica abaixo dela não é desenhado (o casco "entra" na água);
//     empina com a aceleração e inclina na curva.
//   • helicóptero: os rotores giram no shader (o principal em volta de Y, o de cauda em volta do eixo lateral); desenhado no grupo 2
//     (por cima da cidade, como o desenho antigo) com profundidade de verdade — HeliVisual (HeliArt.js) é quem o move.
// ============================================================================

const CarArt3D = {
	ready: null,           // Promise: binário descomprimido (começa ao carregar a página)
	_bin: null,            // ArrayBuffer com as malhas dos carros (descomprimido)
	_binV: null,           // … e o dos outros veículos (VEH3D)
	_defs: null,           // id -> modelo (CAR3D e VEH3D juntos; D.pack diz de qual binário)
	_scene: null,
	_models: {},           // id -> { mesh, n, cap, mat (matrizes: Float32Array 16×cap), inst (atributos: 16×cap), buf, dims }
	studio: null,          // { l, c, tint }: o showroom da tunagem (TuneGarage) — luz própria, profundidade de verdade, só os atores `studio`
	material: null,        // UM material para todos os modelos (entre malhas seguidas o Babylon não reenvia os uniformes)
	_paints: null,
	live: new Set(),       // atores vivos
	squash: 1,             // profundidade achatada (1 = jogo; a ferramenta usa 0 com a câmera livre)
	stats: null,

	// Ligado (Config.art.cars3d, ?cars2d desliga) e com o arquivo carregado.
	available() {
		if (typeof CAR3D === 'undefined' || !CAR3D.models) return false;
		if (!this._defs) {
			// todos os modelos dos dois arquivos, cada um sabendo de qual binário ele é
			this._defs = {};
			for (const [k, D] of Object.entries(CAR3D.models)) { D.pack = 'car'; this._defs[k] = D; }
			if (typeof VEH3D !== 'undefined' && VEH3D.models) for (const [k, D] of Object.entries(VEH3D.models)) { D.pack = 'veh'; this._defs[k] = D; }
		}
		if (typeof Config !== 'undefined' && Config.art && Config.art.cars3d === false) return false;
		return !(typeof location !== 'undefined' && /[?&]cars2d/.test(location.search));
	},
	has(id) { return this.available() && !!this._defs[CarArt3D.baseId(id)]; },
	// Modelo de uma folha: as motos caídas ('<id>_caida') são o mesmo modelo deitado.
	baseId(id) { return String(id).replace(/_caida$/, ''); },
	def(id) { return this.available() ? this._defs[CarArt3D.baseId(id)] || null : null; },
	get K() { return (typeof Config !== 'undefined' && Config.vehicle && Config.vehicle.scale) || 1; },

	_bytes(b64) { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; },

	// Descomprime o binário (nativo do navegador, em segundo plano). A carga do jogo espera `ready` antes de criar o trânsito.
	load() {
		if (this.ready) return this.ready;
		const t0 = performance.now();
		const inflate = (P) => {
			const z = this._bytes(P.z);
			return typeof DecompressionStream === 'function'
				? new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()
				: Promise.resolve(Inflate.zlib(z, P.raw).buffer);
		};
		const veh = typeof VEH3D !== 'undefined' && VEH3D.z;
		this.ready = Promise.all([inflate(CAR3D), veh ? inflate(VEH3D) : null])
			.then(([buf, bufV]) => { this._bin = buf; this._binV = bufV; this._ms = performance.now() - t0; })
			.catch((e) => console.warn('[CARROS 3D] descompressão assíncrona falhou, vai na hora', e));
		return this.ready;
	},

	// Prepara a cena (uma vez). Sem o binário pronto, descomprime na hora (síncrono).
	init(scene) {
		if (this._scene === scene) return;
		const now = (P) => { const u = Inflate.zlib(this._bytes(P.z), P.raw); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); };
		if (!this._bin) { const t0 = performance.now(); this._bin = now(CAR3D); this._ms = performance.now() - t0; }
		if (!this._binV && typeof VEH3D !== 'undefined' && VEH3D.z) this._binV = now(VEH3D);
		this._scene = scene;
		this._models = {};
		this._paints = CarArt._paintTable(scene);
		CarLook.init(scene);                       // ambiente e detalhe assados (render/CarLook.js)
		this._register();
		this.material = this._material();
		this.materialAir = this._material();       // (helicópteros: no grupo 2, sem a profundidade achatada)
		this._obs = scene.onBeforeRenderObservable.add(() => this.flush());
		this.stats = { decodeMs: Math.round(this._ms || 0), models: Object.keys(this._defs).length, bytes: CAR3D.raw + (typeof VEH3D !== 'undefined' ? VEH3D.raw || 0 : 0) };
		console.log(`[CARROS 3D] ${this.stats.models} modelos (detalhe ${CAR3D.detail}): ${(CAR3D.raw / 1048576).toFixed(1)} MB descomprimidos em ${this.stats.decodeMs} ms`);
	},

	// Ferramenta (tools/carros3d): troca o arquivo carregado e refaz tudo.
	async reload(scene) {
		for (const m of Object.values(this._models)) { m.mesh.dispose(); m.buf.dispose(); }
		if (this.material) this.material.dispose();
		if (this.materialAir) this.materialAir.dispose();
		if (this._scene && this._obs) this._scene.onBeforeRenderObservable.remove(this._obs);
		this._models = {}; this._scene = null; this._bin = null; this._binV = null; this._defs = null; this.ready = null;
		await this.load();
		this.init(scene);
	},

	// ALTA DEFINIÇÃO (só a garagem da tunagem, TuneGarage): baixa assets/cars/hd/<id>.js (gerado por `gerar.mjs hd`: detalhe 2, sem
	// simplificar, todos os lados — bordas redondas e superfícies lisas de perto) e registra o modelo '<id>@hd', que o ator usa como
	// qualquer outro. Promise → o id HD, ou null (sem o arquivo / falhou: a garagem fica com o modelo do jogo).
	_hdBins: {},
	loadHD(id) {
		const k = id + '@hd';
		if (!this.available()) return Promise.resolve(null);
		if (this._defs[k]) return Promise.resolve(k);
		const L = this._hdLoads || (this._hdLoads = {});
		if (L[id]) return L[id];
		const got = () => {
			const H = window.CAR3D_HD && window.CAR3D_HD[id];
			if (!H) return null;
			const z = this._bytes(H.z);
			const buf = typeof DecompressionStream === 'function'
				? new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()
				: Promise.resolve().then(() => { const u = Inflate.zlib(z, H.raw); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); });
			return buf.then((b) => { this._hdBins[id] = b; this._defs[k] = Object.assign({}, H.model, { pack: 'hd:' + id }); delete window.CAR3D_HD[id]; return k; });
		};
		return (L[id] = new Promise((res) => {
			if (window.CAR3D_HD && window.CAR3D_HD[id]) { res(got()); return; }
			const s = document.createElement('script');
			s.src = `./assets/cars/hd/${encodeURIComponent(id)}.js`; s.async = true;
			s.onload = () => res(got());
			s.onerror = () => { L[id] = null; res(null); };
			document.head.appendChild(s);
		}).catch(() => { L[id] = null; return null; }));
	},

	actor(modelId, variant, scale = 1) {
		if (!this._scene) this.init(CarArt.scene || CarArt._scene);
		const a = new Car3DActor(CarArt3D.baseId(modelId), variant, scale);
		if (modelId !== a.modelId) a.setModel(modelId);
		return a;
	},

	// ---------------------------------------------------------------- malhas
	// Lê uma seção do binário: posições (Int16 × q), normais (Int8), material (Uint8) e índices.
	_read(sec, q, pack = 'car') {
		const buf = pack === 'veh' ? this._binV : pack.startsWith('hd:') ? this._hdBins[pack.slice(3)] : this._bin, nv = sec.nv, al = (n) => (n + 3) & ~3;
		let o = sec.at;
		const P = new Int16Array(buf, o, nv * 3); o += al(nv * 6);
		const N = new Int8Array(buf, o, nv * 3); o += al(nv * 3);
		const M = new Uint8Array(buf, o, nv); o += al(nv);
		const T = sec.pt ? new Uint8Array(buf, o, nv) : null; if (sec.pt) o += al(nv);      // (a PEÇA de cada vértice: tools/carros3d/parts.js)
		const I = sec.i32 ? new Uint32Array(buf, o, sec.ni) : new Uint16Array(buf, o, sec.ni);
		return { nv, ni: sec.ni, P, N, M, T, I, q };
	},

	// Malha do modelo (na 1ª vez que um carro dele aparece): carroceria + 4 cópias da roda (+ os rotores), atributos por vértice:
	//   position/normal (eixos do jogo, m reais) | color = (cor sRGB, tipo) | pbr = (rugosidade, metal, verniz, estampa)
	//   wc = (centro da roda / do rotor, qual parte: 0 carroceria, 1 diant. esq., 2 diant. dir., 3 tras. esq., 4 tras. dir.,
	//        5 rotor principal, 6 rotor de cauda, 7..16 as PEÇAS da carroceria — PARTS)
	_model(id) {
		let m = this._models[id];
		if (m) return m;
		const D = this._defs[id], P = D.pack, body = this._read(D.body, D.q, P), wheel = D.wheel ? this._read(D.wheel, D.q, P) : null;
		const rotors = (D.rotors || []).map((r) => ({ r, g: this._read(r.sec, D.q, P) }));
		const W = wheel ? D.wheels : [];
		// CABINE ESCURA (tipo 14): uma caixa por dentro dos vidros, do peitoril ao teto — só aparece com uma porta aberta (o shader a
		// tira do quadro com tudo fechado): pela abertura se vê o escuro do interior, não o acabamento que o modelo não tem
		const car = (D.kind || 'car') === 'car', cab = car && D.parts && (D.parts[9] || D.parts[10]) ? this.cabinOf(id) : null, CQ = cab ? cab.quads : [];
		const nv = body.nv + (wheel ? wheel.nv * W.length : 0) + rotors.reduce((a, o) => a + o.g.nv, 0) + CQ.length * 4;
		const ni = body.ni + (wheel ? wheel.ni * W.length : 0) + rotors.reduce((a, o) => a + o.g.ni, 0) + CQ.length * 12;
		const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 4), pbr = new Float32Array(nv * 4), wc = new Float32Array(nv * 4);
		const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
		const mats = D.mats, inner = mats.map((mt) => car && /^(forro|estofado)/.test(mt.n));      // (o forro e os bancos: o INTERIOR, tipo 13)
		let v = 0, t = 0;
		const put = (src, flip, c, part) => {
			const base = v;
			for (let i = 0; i < src.nv; i++, v++) {
				const s = flip ? -1 : 1, mt = mats[src.M[i]];
				pos[v * 3] = src.P[i * 3] * src.q * s; pos[v * 3 + 1] = src.P[i * 3 + 1] * src.q; pos[v * 3 + 2] = src.P[i * 3 + 2] * src.q * s;
				nor[v * 3] = src.N[i * 3] / 127 * s; nor[v * 3 + 1] = src.N[i * 3 + 1] / 127; nor[v * 3 + 2] = src.N[i * 3 + 2] / 127 * s;
				col[v * 4] = mt.c[0]; col[v * 4 + 1] = mt.c[1]; col[v * 4 + 2] = mt.c[2]; col[v * 4 + 3] = inner[src.M[i]] ? 13 : mt.k;
				pbr[v * 4] = mt.r; pbr[v * 4 + 1] = mt.m; pbr[v * 4 + 2] = mt.cc; pbr[v * 4 + 3] = mt.s || 0;
				if (c) { wc[v * 4] = c[0]; wc[v * 4 + 1] = c[1]; wc[v * 4 + 2] = c[2]; wc[v * 4 + 3] = part; }
				else if (src.T) wc[v * 4 + 3] = src.T[i];                     // (peça da carroceria: 7 capô … 16 porta traseira dir.; o pivô vem do modelo)
			}
			for (let i = 0; i < src.ni; i++) idx[t++] = base + src.I[i];
		};
		put(body, false, null, 0);
		// a roda do arquivo é a da DIREITA; a da esquerda é ela girada 180° em volta do eixo vertical (x, z → -x, -z), como no glTF
		for (const c of W) put(wheel, !c[4], c, 1 + (c[3] ? 0 : 2) + (c[4] ? 1 : 0));
		for (const { r, g } of rotors) put(g, false, r.c, r.axis === 'y' ? 5 : 6);
		for (const Q of CQ) {                                                         // (dos dois lados: a parede é vista de fora e de dentro)
			const b = v, e1 = [0, 1, 2].map((c) => Q[1][c] - Q[0][c]), e2 = [0, 1, 2].map((c) => Q[3][c] - Q[0][c]);
			let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
			const l = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map((x) => x / l);
			for (const q of Q) {
				pos[v * 3] = q[0]; pos[v * 3 + 1] = q[1]; pos[v * 3 + 2] = q[2]; nor[v * 3] = n[0]; nor[v * 3 + 1] = n[1]; nor[v * 3 + 2] = n[2];
				col[v * 4] = 0.06; col[v * 4 + 1] = 0.062; col[v * 4 + 2] = 0.07; col[v * 4 + 3] = 14; pbr[v * 4] = 0.9; v++;
			}
			idx[t++] = b; idx[t++] = b + 1; idx[t++] = b + 2; idx[t++] = b; idx[t++] = b + 2; idx[t++] = b + 3;
			idx[t++] = b; idx[t++] = b + 2; idx[t++] = b + 1; idx[t++] = b; idx[t++] = b + 3; idx[t++] = b + 2;
		}
		return (this._models[id] = this._mesh(id, D, W, pos, nor, col, pbr, wc, idx));
	},
	// Malha SÓ DA PEÇA `code` do modelo (o destroço: na 1ª vez que aquela peça cai) — os vértices da carroceria com aquela peça e os
	// triângulos inteiros dela (a pele de fora, a de dentro, a borda). Assim o destroço não processa o carro inteiro só para cortá-lo.
	_part(id, code) {
		const key = id + '#p' + code;
		if (this._models[key]) return this._models[key];
		const no = this._noPart || (this._noPart = new Set());                   // (as peças que o modelo não tem: não procura de novo)
		if (no.has(key)) return null;
		const D = this._defs[id], body = D && this._read(D.body, D.q, D.pack);
		if (!body || !body.T) { no.add(key); return null; }
		const map = new Int32Array(body.nv).fill(-1), tri = [];
		let nv = 0;
		for (let i = 0; i + 2 < body.ni; i += 3) {
			const a = body.I[i], b = body.I[i + 1], c = body.I[i + 2];
			if (body.T[a] !== code || body.T[b] !== code || body.T[c] !== code) continue;
			for (const x of [a, b, c]) { if (map[x] < 0) map[x] = nv++; tri.push(map[x]); }
		}
		if (!tri.length) { no.add(key); return null; }
		const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 4), pbr = new Float32Array(nv * 4), wc = new Float32Array(nv * 4), mats = D.mats, q = body.q;
		for (let i = 0; i < body.nv; i++) {
			const v = map[i];
			if (v < 0) continue;
			const mt = mats[body.M[i]];
			pos[v * 3] = body.P[i * 3] * q; pos[v * 3 + 1] = body.P[i * 3 + 1] * q; pos[v * 3 + 2] = body.P[i * 3 + 2] * q;
			nor[v * 3] = body.N[i * 3] / 127; nor[v * 3 + 1] = body.N[i * 3 + 1] / 127; nor[v * 3 + 2] = body.N[i * 3 + 2] / 127;
			col[v * 4] = mt.c[0]; col[v * 4 + 1] = mt.c[1]; col[v * 4 + 2] = mt.c[2]; col[v * 4 + 3] = mt.k;
			pbr[v * 4] = mt.r; pbr[v * 4 + 1] = mt.m; pbr[v * 4 + 2] = mt.cc; pbr[v * 4 + 3] = mt.s || 0;
			wc[v * 4 + 3] = code;
		}
		return (this._models[key] = this._mesh(key, D, D.wheels || [], pos, nor, col, pbr, wc, nv > 65535 ? new Uint32Array(tri) : new Uint16Array(tri)));
	},
	_mesh(id, D, W, pos, nor, col, pbr, wc, idx) {
		const scene = this._scene, mesh = new BABYLON.Mesh('car3d_' + id, scene);
		const vd = new BABYLON.VertexData();
		vd.positions = pos; vd.normals = nor; vd.colors = col; vd.indices = idx;
		vd.applyToMesh(mesh, false);
		mesh.setVerticesData('pbr', pbr, false, 4);
		mesh.setVerticesData('wc', wc, false, 4);
		const front = W.filter((c) => c[3]), rear = W.filter((c) => !c[3]);
		const m = { id, mesh, n: 0, cap: 0, D, R: D.R || 0.3, zf: front.length ? front[0][2] : D.len * 0.3, zr: rear.length ? rear[0][2] : -D.len * 0.3 };
		// (vai em cada instância: o material é um só; raio −1 = barco: o shader corta o que fica abaixo da linha d'água)
		m.dims = [Math.max(D.max[2], -D.min[2]), D.h, D.wid / 2, D.kind === 'boat' ? -1 : D.R || 0.3];
		// medidas e DOBRADIÇAS do modelo: uniformes da malha (o material é um só — postos a cada desenho, no onBind)
		mesh._car = this._uniforms(D, m.dims, m);
		m.parts = D.parts || null;
		const air = D.kind === 'heli';
		mesh.material = air ? this.materialAir : this.material;
		mesh.freezeWorldMatrix();                  // (a malha fica na origem: a posição de cada carro está na instância)
		mesh.renderingGroupId = air ? 2 : 1;       // depois do chão (marcas de pneu, sangue, poças), antes dos personagens 2,5D e das copas
		mesh.isPickable = false;
		mesh.alwaysSelectAsActiveMesh = true;      // (o recorte é feito aqui: só os carros perto da câmera viram instância)
		mesh.doNotSyncBoundingInfo = true;
		this._grow(m, 8);
		return m;
	},

	// ONDE ESTÃO AS LÂMPADAS do modelo (m sem a escala, do lado direito — o esquerdo é o espelho), tiradas dos PRÓPRIOS vértices de
	// cada lente: farol (tipo 6, na frente), lanterna (7, atrás), setas (8) e ré (9). x/y = o miolo da lente, z = a ponta dela (a
	// superfície de fora), zm = o meio dela no comprimento, xo = a borda de fora, h = a altura da lente. null = o modelo não tem aquela lâmpada. Uma vez por modelo.
	lampsOf(id) {
		const D = this._defs[id];
		if (!D) return null;
		if (D._lamps !== undefined) return D._lamps;
		const b = this._read(D.body, D.q, D.pack), acc = {};
		for (let i = 0; i < b.nv; i++) {
			let k = D.mats[b.M[i]].k;
			if (k === 4 && /^farol/.test(D.mats[b.M[i]].n)) k = 10;                  // (o refletor do farol: o farol de quem não tem lente acesa — o superesportivo)
			if (k < 6 || k > 10) continue;
			const x = Math.abs(b.P[i * 3] * b.q), y = b.P[i * 3 + 1] * b.q, z = b.P[i * 3 + 2] * b.q, f = z >= 0;
			const key = 'htsrb'[k - 6] + (f ? 'F' : 'R'), a = acc[key] || (acc[key] = { n: 0, x: 0, y: 0, z: 0, ze: f ? -9 : 9, xo: 0, y0: 9, y1: -9 });
			a.n++; a.x += x; a.y += y; a.z += z; a.ze = f ? Math.max(a.ze, z) : Math.min(a.ze, z); a.xo = Math.max(a.xo, x); a.y0 = Math.min(a.y0, y); a.y1 = Math.max(a.y1, y);
		}
		const out = (a) => (a && a.n >= 8 ? { x: a.x / a.n, y: a.y / a.n, z: a.ze, zm: a.z / a.n, xo: a.xo, h: a.y1 - a.y0 } : null);
		const tail = out(acc.tR);
		// (sem farol nenhum na malha — o superesportivo de faróis escamoteáveis: na ponta da frente, na altura e no afastamento da lanterna)
		const head = out(acc.hF) || out(acc.bF) || (tail && D.max ? { x: tail.x, y: tail.y * 0.92, z: D.max[2] * 0.97, xo: tail.xo, h: Math.min(tail.h, 0.08) } : null);
		return (D._lamps = { head, tail, sigF: out(acc.sF), sigR: out(acc.sR), rev: out(acc.rR) });
	},

	// A FOLGA DA CAIXA DE RODA de cada roda (m sem a escala): do eixo até a lataria logo acima do pneu (na faixa da largura dele), menos
	// o raio — quanto a carroceria pode descer ali sem o para-lama entrar no pneu. [{ x, z, c }] na ordem de D.wheels. Uma vez por modelo.
	wellOf(id) {
		const D = this._defs[id];
		if (!D) return null;
		if (D._well !== undefined) return D._well;
		const b = this._read(D.body, D.q, D.pack), R = D.R || 0.3, tw = (D.tw || 0.2) / 2, skip = /^(pneu|chassi|aro|freio|forro|estofado|metal|motor)/;
		const W = D.wheels || [], out = W.map((w) => ({ x: w[0], z: w[2], c: 9 }));
		for (let i = 0; i < b.nv; i++) {
			if (skip.test(D.mats[b.M[i]].n)) continue;
			const x = b.P[i * 3] * b.q, y = b.P[i * 3 + 1] * b.q, z = b.P[i * 3 + 2] * b.q;
			for (let j = 0; j < W.length; j++) {
				const w = W[j];
				if (Math.abs(x - w[0]) > tw || y < w[1] + 0.05) continue;
				out[j].c = Math.min(out[j].c, Math.hypot(y - w[1], z - w[2]) - R);
			}
		}
		return (D._well = out.length ? out : null);
	},

	// O PERFIL DA LATARIA visto de lado (m sem a escala): a altura do topo (na faixa do meio da largura) em 13 pontos da traseira à
	// frente — capô, para-brisa, teto e porta-malas de verdade, para o corpo de quem é atropelado (PhysRagdoll._cabin). Uma vez por modelo.
	profileOf(id) {
		const D = this._defs[String(id).replace(/@hd$/, '')];                 // (the player's HD car: same shape, and its profile is already made)
		if (!D) return null;
		if (D._prof !== undefined) return D._prof;
		const b = this._read(D.body, D.q, D.pack), N = 12, hl = D.len / 2, dz = D.len / N, top = new Array(N + 1).fill(0), mx = D.wid * 0.36;
		const put = (z, y) => { const t = (z + hl) / dz, i = Math.round(t); if (i >= 0 && i <= N && Math.abs(t - i) < 0.35) top[i] = Math.max(top[i], y); };
		for (let i = 0; i + 2 < b.ni; i += 3) {
			const v = [b.I[i], b.I[i + 1], b.I[i + 2]].map((j) => [b.P[j * 3] * b.q, b.P[j * 3 + 1] * b.q, b.P[j * 3 + 2] * b.q]);
			// (as chapas grandes têm poucos vértices: cada aresta é percorrida)
			for (let e = 0; e < 3; e++) {
				const p = v[e], q = v[(e + 1) % 3], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[2] - p[2]) / (dz * 0.5)));
				for (let s = 0; s <= n; s++) { const t = s / n; if (Math.abs(p[0] + (q[0] - p[0]) * t) < mx) put(p[2] + (q[2] - p[2]) * t, p[1] + (q[1] - p[1]) * t); }
			}
		}
		for (let i = 0; i <= N; i++) if (!top[i]) top[i] = Math.max(top[i - 1] || 0, i < N ? top[i + 1] : 0);
		return (D._prof = { hl, hw: D.wid / 2, dz, top });
	},

	// A CABINE do modelo (m sem a escala), pelos vidros: a faixa de baixo (o peitoril) e a de cima (o teto) — onde começa e acaba o
	// vidro (z) e a meia largura (x) em cada altura. Dá a caixa escura do interior (quads) e o lugar da CABEÇA do motorista (banco da
	// esquerda) e do passageiro (o mesmo, espelhado): seat = (x, y, z, raio). null = sem vidro (moto, barco).
	cabinOf(id) {
		const D = this._defs[id];
		if (!D) return null;
		if (D._cab !== undefined) return D._cab;
		const b = this._read(D.body, D.q, D.pack), G = [];
		let y0 = 9, y1 = -9;
		for (let i = 0; i < b.nv; i++) {
			if (D.mats[b.M[i]].k !== 3) continue;
			const y = b.P[i * 3 + 1] * b.q;
			G.push(Math.abs(b.P[i * 3] * b.q), y, b.P[i * 3 + 2] * b.q); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
		}
		if (G.length < 30 || y1 - y0 < 0.2) return (D._cab = null);
		const band = (a, c) => {
			const o = { z0: 9, z1: -9, hw: 0 };
			for (let i = 0; i < G.length; i += 3) {
				const y = G[i + 1];
				if (y < y0 + (y1 - y0) * a || y > y0 + (y1 - y0) * c) continue;
				o.z0 = Math.min(o.z0, G[i + 2]); o.z1 = Math.max(o.z1, G[i + 2]); o.hw = Math.max(o.hw, G[i]);
			}
			return o;
		};
		const lo = band(0, 0.25), hi = band(0.75, 1), i = 0.06;
		const yb = y0 - 0.04, yt = y1 - 0.03, a = lo.hw - i, c = hi.hw - i;
		const L = [[-a, yb, lo.z0 + i], [-a, yb, lo.z1 - i], [-c, yt, hi.z1 - i], [-c, yt, hi.z0 + i]];
		const R = L.map((p) => [-p[0], p[1], p[2]]);
		const quads = [L, R, [L[3], L[2], R[2], R[3]], [L[1], R[1], R[2], L[2]], [L[0], L[3], R[3], R[0]]];      // lados, teto, frente, trás
		const hz = Math.max(hi.z0 + 0.3, hi.z1 - 0.5);
		return (D._cab = { y0, y1, lo, hi, quads, seat: [hi.hw * 0.5, y0 + (y1 - y0) * 0.45, hz, 0.11] });
	},

	// As peças do modelo nos uniformes: partP[k] = (pivô, ângulo máximo ou comprimento), partA[k] = (eixo, tipo), k = peça − 7.
	PARTS: { hood: 7, trunk: 8, dFL: 9, dFR: 10, dRL: 11, dRR: 12, bumpF: 13, bumpR: 14, rearL: 15, rearR: 16 },
	_uniforms(D, dims, m) {
		const pp = new Float32Array(40), pa = new Float32Array(40);
		for (const [code, P] of Object.entries(D.parts || {})) {
			const k = (+code - 7) * 4;
			if (k < 0 || k >= 40) continue;
			pp[k] = P.p[0]; pp[k + 1] = P.p[1]; pp[k + 2] = P.p[2]; pp[k + 3] = P.t === 2 ? P.w : P.m;
			pa[k] = P.a[0]; pa[k + 1] = P.a[1]; pa[k + 2] = P.a[2]; pa[k + 3] = P.t;
		}
		// (as lâmpadas — a luz delas na própria lataria — e a cabeça de quem vai sentado — a silhueta no vidro)
		const LM = this._defs[m.id] && (D.kind || 'car') === 'car' ? this.lampsOf(m.id) : null, C = (D.kind || 'car') === 'car' && this._defs[m.id] ? this.cabinOf(m.id) : null;
		const lv = (l) => (l ? new BABYLON.Vector4(l.x, l.y, l.z, 1) : new BABYLON.Vector4(0, -9, 0, 0)), st = C ? C.seat : [0, 0, 0, 0];
		return { dims: new BABYLON.Vector4(dims[0], dims[1], dims[2], dims[3]), ax: new BABYLON.Vector4(m.zf, m.zr, D.max[2], D.min[2]), pp, pa,
			lmH: lv(LM && LM.head), lmT: lv(LM && LM.tail), cab: new BABYLON.Vector4(st[0], st[1], st[2], st[3]) };
	},

	// PEÇAS DA TUNAGEM em 3D: caixas montadas no próprio modelo, numa malha extra com os mesmos atributos do carro (sobe, desce e
	// inclina junto com a carroceria; a parte pintada pega a pintura do carro). Uma malha por modelo e estilo, feita na 1ª vez que
	// aparece. As medidas vêm da lataria (os vértices do modelo) e das rodas — servem para qualquer carro do jogo.
	// (de cima, peça na cor do carro some sobre a lataria: bordas pretas/carbono e o que passa um pouco do corpo desenham o contorno)
	_extra(id, key, build) {
		const D = this._defs[id], body = this._read(D.body, D.q, D.pack), pos = [], nor = [], col = [], pbr = [], wc = [], idx = [];
		const pm = D.mats.find((t) => t.k === 1) || { c: [0.5, 0.5, 0.5], r: 0.35, m: 0.2, cc: 0.8 };
		const mats = { paint: [pm.c, 1, pm.r, pm.m, pm.cc], carbon: [[0.05, 0.055, 0.06], 0, 0.28, 0.15, 0.9], black: [[0.04, 0.04, 0.045], 0, 0.6, 0.1, 0.2] };
		// Polígono plano (3 ou 4 pontos) com a normal n, dos dois lados (a malha do carro tem a sua orientação; a peça vale dos dois).
		const poly = (Q, n, mt) => {
			const b = pos.length / 3;
			for (const q of Q) { pos.push(...q); nor.push(...n); col.push(...mt[0], mt[1]); pbr.push(mt[2], mt[3], mt[4], 0); wc.push(0, 0, 0, 0); }
			if (Q.length === 4) idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2);
			else idx.push(b, b + 1, b + 2, b, b + 2, b + 1);
		};
		// Caixa com as BORDAS CHANFRADAS (faces recuadas, uma faixa inclinada em cada aresta e um triângulo em cada canto): a quina pega
		// o brilho como uma peça de verdade, em vez do corte seco de um cubo.
		const box = (x0, y0, z0, x1, y1, z1, mt) => {
			const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], h = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2];
			const b = Math.min(0.035, Math.min(h[0], h[1], h[2]) * 0.45), H = (k) => h[k] - b, r2 = Math.SQRT1_2, r3 = 1 / Math.sqrt(3);
			const pt = (v) => [c[0] + v[0], c[1] + v[1], c[2] + v[2]];
			const other = (a) => [0, 1, 2].filter((k) => k !== a);
			for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {                                        // faces
				const [u, w] = other(a), n = [0, 0, 0]; n[a] = s;
				poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const v = [0, 0, 0]; v[a] = s * h[a]; v[u] = i * H(u); v[w] = j * H(w); return pt(v); }), n, mt);
			}
			for (let a = 0; a < 3; a++) for (let e = a + 1; e < 3; e++) for (const sa of [-1, 1]) for (const se of [-1, 1]) {      // arestas
				const k = 3 - a - e, n = [0, 0, 0]; n[a] = sa * r2; n[e] = se * r2;
				const P = (onA, sk) => { const v = [0, 0, 0]; v[a] = sa * (onA ? h[a] : H(a)); v[e] = se * (onA ? H(e) : h[e]); v[k] = sk * H(k); return pt(v); };
				poly([P(true, -1), P(true, 1), P(false, 1), P(false, -1)], n, mt);
			}
			for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {               // cantos
				const S = [sx, sy, sz], C = (a) => pt(S.map((s, k) => s * (k === a ? h[k] : H(k))));
				poly([C(0), C(1), C(2)], [sx * r3, sy * r3, sz * r3], mt);
			}
		};
		// Arco extrudado para o lado (sx = ±1): anel entre os raios ri e ro em volta do centro (cy, cz), de a0 a a1 (0 = frente, π/2 =
		// em cima), de |x| = xi (dentro da lataria) a xo, com a borda de fora chanfrada nos dois raios.
		const arch = (sx, xi, xo, cy, cz, ri, ro, a0, a1, mt) => {
			const N = 16, bv = Math.min(0.04, (ro - ri) * 0.3, (xo - xi) * 0.4), xm = xo - bv;
			const P = (x, r, a) => [sx * x, cy + Math.sin(a) * r, cz + Math.cos(a) * r];
			for (let i = 0; i < N; i++) {
				const a = a0 + (a1 - a0) * i / N, b = a0 + (a1 - a0) * (i + 1) / N, m = (a + b) / 2, rad = [0, Math.sin(m), Math.cos(m)];
				const ring = (r0, x0, r1, x1, n) => poly([P(x0, r0, a), P(x0, r0, b), P(x1, r1, b), P(x1, r1, a)], n, mt);
				ring(ro, xi, ro, xm, rad);                                                                                     // em cima (raio de fora)
				ring(ro, xm, ro - bv, xo, [sx * Math.SQRT1_2, rad[1] * Math.SQRT1_2, rad[2] * Math.SQRT1_2]);                  // chanfro de fora
				ring(ro - bv, xo, ri + bv, xo, [sx, 0, 0]);                                                                     // a face lateral
				ring(ri + bv, xo, ri, xm, [sx * Math.SQRT1_2, -rad[1] * Math.SQRT1_2, -rad[2] * Math.SQRT1_2]);                // chanfro de dentro
				ring(ri, xm, ri, xi, [0, -rad[1], -rad[2]]);                                                                   // por baixo (raio de dentro)
			}
			for (const [a, s] of [[a0, -1], [a1, 1]]) {                                                                       // as duas pontas
				const t = [0, Math.cos(a) * s, -Math.sin(a) * s];
				poly([P(xi, ri, a), P(xm, ri, a), P(xo, ri + bv, a), P(xo, ro - bv, a)], t, mt);
				poly([P(xi, ri, a), P(xo, ro - bv, a), P(xm, ro, a), P(xi, ro, a)], t, mt);
			}
		};
		// Lataria: maior |x| e menor/maior y dos vértices dentro de uma faixa (z0..z1, y0..y1).
		const scan = (z0, z1, y0, y1) => {
			let w = 0, lo = 9, hi = -9;
			for (let i = 0; i < body.nv; i++) {
				const x = body.P[i * 3] * body.q, y = body.P[i * 3 + 1] * body.q, z = body.P[i * 3 + 2] * body.q;
				if (z < z0 || z > z1 || y < y0 || y > y1) continue;
				if (Math.abs(x) > w) w = Math.abs(x); if (y < lo) lo = y; if (y > hi) hi = y;
			}
			return { w: w || D.wid / 2, lo: lo < 9 ? lo : y0, hi: hi > -9 ? hi : y1 };
		};
		build({ box, arch, scan, M: mats, hw: D.wid / 2, zr: D.min[2], zf: D.max[2], R: D.R || 0.3, W: D.wheels || [], TW: D.tw || 0.22 });
		const k = id + key;
		return (this._models[k] = this._mesh(k, D, D.wheels || [], new Float32Array(pos), new Float32Array(nor), new Float32Array(col), new Float32Array(pbr), new Float32Array(wc), pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)));
	},

	// AEROFÓLIO (style 1 = lip na tampa, 2 = asa GT na cor do carro, 3 = asa GT de carbono), na beira traseira; a altura é o ponto mais
	// alto da faixa de trás da lataria (longe dos retrovisores).
	_wing(id, style) {
		return this._extra(id, '#w' + style, ({ box, scan, M, hw, zr }) => {
			const top = Math.max(scan(zr, zr + 0.5, 0, 9).hi, 0), skin = style === 3 ? M.carbon : M.paint;
			if (style === 1) {
				box(-hw * 0.84, top - 0.02, zr + 0.12, hw * 0.84, top + 0.05, zr + 0.42, skin);
				box(-hw * 0.86, top + 0.03, zr + 0.02, hw * 0.86, top + 0.12, zr + 0.13, M.black);                                  // borda do lip
				return;
			}
			const lift = 0.32, edge = style === 3 ? M.carbon : M.black;
			for (const s of [-1, 1]) {
				box(s * hw * 0.5 - 0.035, top - 0.03, zr + 0.18, s * hw * 0.5 + 0.035, top + lift, zr + 0.34, M.black);             // suportes
				box(s * hw * 0.98 - 0.04, top + lift - 0.12, zr - 0.16, s * hw * 0.98 + 0.04, top + lift + 0.1, zr + 0.44, edge);   // placas das pontas
			}
			box(-hw * 0.96, top + lift - 0.01, zr - 0.08, hw * 0.96, top + lift + 0.05, zr + 0.4, skin);                            // a asa
			box(-hw * 0.96, top + lift + 0.04, zr - 0.14, hw * 0.96, top + lift + 0.1, zr - 0.04, edge);                            // borda de fuga (gurney)
		});
	},

	// BODYKIT (style 1 = kit de rua, 2 = kit de corrida, 3 = wide body):
	//   rua        lip dianteiro, saias e o para-choque traseiro mais baixo, tudo na cor do carro, com uma borda preta embaixo
	//   corrida    splitter de carbono que passa da frente, canards nas quinas, saias com friso de carbono e difusor com aletas
	//   wide body  alargadores sobre as quatro rodas (o carro fica mais largo), saias largas, splitter e difusor pretos
	_kit(id, style) {
		return this._extra(id, '#k' + style, ({ box, arch, scan, M, zr, zf, R, W, TW }) => {
			const fr = W.filter((c) => c[3]), rr = W.filter((c) => !c[3]);
			const zF = fr.length ? fr[0][2] : zf * 0.62, zR = rr.length ? rr[0][2] : zr * 0.62;
			const nose = scan(zf - 0.45, zf + 1, 0, 0.75), tail = scan(zr - 1, zr + 0.45, 0, 0.8), sill = scan(zR + R, zF - R, 0, 0.6);
			const lo = Math.max(0.06, Math.min(nose.lo, sill.lo, tail.lo)), nw = nose.w * 0.96, tw = tail.w * 0.96, sw = sill.w;
			const accent = style === 2 ? M.carbon : M.black, wide = style === 3 ? 0.13 : 0;
			// FRENTE: lip/splitter embaixo do para-choque, um pouco à frente dele
			if (style === 2) {
				box(-nw, lo - 0.05, zf - 0.34, nw, lo - 0.015, zf + 0.07, M.carbon);                                                // splitter
				for (const s of [-1, 1]) box(s * nw - 0.1 * s - 0.08, lo + 0.12, zf - 0.32, s * nw - 0.1 * s + 0.08, lo + 0.17, zf + 0.04, M.carbon);   // canards
			} else {
				box(-nw, lo - 0.04, zf - (style === 1 ? 0.42 : 0.3), nw, lo + (style === 1 ? 0.04 : 0.01), zf + 0.06, style === 1 ? M.paint : M.black);
				box(-nw * 0.98, lo - 0.07, zf - 0.04, nw * 0.98, lo - 0.02, zf + 0.09, M.black);                                       // borda
			}
			// SAIAS entre as rodas
			for (const s of [-1, 1]) {
				const x0 = s * (sw - 0.05), x1 = s * (sw + 0.07 + wide);
				box(Math.min(x0, x1), lo - 0.03, zR + R * 1.05, Math.max(x0, x1), lo + 0.16, zF - R * 1.05, M.paint);
				const e0 = s * (sw + 0.05 + wide), e1 = s * (sw + 0.09 + wide);
				box(Math.min(e0, e1), lo - 0.04, zR + R * 1.05, Math.max(e0, e1), lo + 0.02, zF - R * 1.05, accent);                      // friso
			}
			// TRASEIRA: saia / difusor
			if (style === 1) {
				box(-tw, lo - 0.04, zr - 0.05, tw, lo + 0.08, zr + 0.4, M.paint);
				box(-tw * 0.98, lo - 0.06, zr - 0.08, tw * 0.98, lo - 0.01, zr + 0.02, M.black);
			} else {
				box(-tw * 0.8, lo - 0.05, zr - 0.12, tw * 0.8, lo + 0.02, zr + 0.45, accent);                                            // difusor
				for (let i = -2; i <= 2; i++) box(i * tw * 0.3 - 0.025, lo, zr - 0.12, i * tw * 0.3 + 0.025, lo + 0.18, zr + 0.3, accent);   // aletas
			}
			// ALARGADORES (wide body): um ARCO em volta de cada roda, saindo da lateral da lataria, com a borda de fora arredondada
			if (style === 3) for (const c of W) {
				const here = scan(c[2] - R, c[2] + R, c[1] + R * 0.1, c[1] + R * 1.4), xi = here.w - 0.05, xo = Math.max(here.w, Math.abs(c[0]) + TW / 2) + 0.12;
				arch(c[0] < 0 ? -1 : 1, xi, xo, c[1], c[2], R * 1.08, R * 1.42, -0.18, Math.PI + 0.18, M.paint);
			}
		});
	},

	// Capacidade de instâncias do modelo: as matrizes (thin instances do Babylon) e UM buffer com os 6 atributos por instância
	// (ia, ib, ic, pa, pb, pc: 24 floats) — um envio por modelo por quadro. (As medidas do modelo são uniformes: _uniforms.)
	STRIDE: 24,
	_grow(m, cap) {
		const g = (a, n) => { const b = new Float32Array(n); if (a) b.set(a.subarray(0, Math.min(a.length, n))); return b; }, S = this.STRIDE;
		m.mat = g(m.mat, cap * 16); m.inst = g(m.inst, cap * S);
		m.mesh.thinInstanceSetBuffer('matrix', m.mat, 16, false);
		if (m.buf) m.buf.dispose();
		m.buf = new BABYLON.Buffer(this._scene.getEngine(), m.inst, true, S, false, true);
		['ia', 'ib', 'ic', 'pa', 'pb', 'pc'].forEach((k, i) => m.mesh.setVerticesBuffer(m.buf.createVertexBuffer(k, i * 4, 4)));
		m.cap = cap;
		m.mesh.thinInstanceCount = 0;
	},

	_register() {
		if (BABYLON.Effect.ShadersStore.car3dVertexShader) return;
		BABYLON.Effect.ShadersStore.car3dVertexShader = `
			precision highp float;
			attribute vec3 position;
			attribute vec3 normal;
			attribute vec4 color;     // cor do material (sRGB) + tipo
			attribute vec4 pbr;       // rugosidade, metal, verniz, estampa (1 = farol, friso, placa, letreiro… colado na lataria)
			attribute vec4 wc;        // centro da roda + qual roda (0 = carroceria)
			attribute vec4 ia;        // giro das rodas (rad), esterço (rad, + = direita), arfagem (+ = nariz desce), rolagem (+ = teto p/ esquerda)
			attribute vec4 ib;        // sobe/desce (m), guinada da carroceria (rad), linha da pintura, fase do amassado
			attribute vec4 ic;        // sombra de prédio (1 = sol), faróis, lanternas, bits (setas, ré, giroflex, pneus furados)
			attribute vec4 pa;        // PEÇAS: o quanto abriu (rad) cada porta — diant. esq., diant. dir., tras. esq., tras. dir.
			attribute vec4 pb;        // capô, porta-malas / tampa / portas de trás (rad, a porta que corre: fração), para-choque dianteiro e traseiro pendendo (rad, o sinal = o lado que soltou)
			attribute vec4 pc;        // AMASSADO por região (0..1): frente, traseira, lado esquerdo, lado direito
			#include<instancesDeclaration>
			uniform mat4 viewProjection;
			uniform vec4 dmU;         // medidas do modelo: meio comprimento, altura, meia largura, raio da roda (m, sem a escala)
			uniform vec4 axU;         // eixo dianteiro (z), eixo traseiro (z), a ponta da frente (z), a ponta de trás (z)
			uniform vec4 partP[10];   // as dobradiças do modelo (peça − 7): pivô + ângulo máximo (para-choque: a meia largura)
			uniform vec4 partA[10];   // ... eixo (o ângulo positivo abre) + tipo (0 gira, 1 corre, 2 pende)
			uniform float squash;     // profundidade achatada (ver o topo do arquivo)
			varying vec4 vNK;         // normal (mundo) + tipo
			varying vec4 vWS;         // posição (mundo) + sombra
			varying vec4 vCR;         // cor + linha da pintura
			varying vec4 vPD;         // rugosidade, metal, verniz, amassado
			varying vec4 vLP;         // posição de repouso (modelo / roda) + qual roda
			varying vec4 vLt;         // faróis, lanternas, bits, -
			varying vec4 vEyeB;       // o OLHO no espaço do modelo (m sem a escala: a silhueta de quem está dentro) + a altura da base (barco: a linha d'água)
			varying float vOc;        // quem vai dentro (os bits de 524288 para cima de ic.w ÷ 524288: motorista 1, passageiro 2, foco 4, sorteio 8/16)
			uniform vec3 eye;

			float h3(vec3 p) { vec3 p3 = fract(p * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
			float vnoise(vec3 p) {
				vec3 i = floor(p), f = fract(p);
				f = f * f * (3.0 - 2.0 * f);
				float a = mix(h3(i), h3(i + vec3(1.0, 0.0, 0.0)), f.x), b = mix(h3(i + vec3(0.0, 1.0, 0.0)), h3(i + vec3(1.0, 1.0, 0.0)), f.x);
				float c = mix(h3(i + vec3(0.0, 0.0, 1.0)), h3(i + vec3(1.0, 0.0, 1.0)), f.x), d = mix(h3(i + vec3(0.0, 1.0, 1.0)), h3(i + vec3(1.0, 1.0, 1.0)), f.x);
				return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
			}
			// giro em volta do eixo X (o topo vai para a frente, +Z, com a > 0), Y (a frente vai para a direita, +X) e Z (o topo vai para -X)
			vec3 rx(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x, v.y * c - v.z * s, v.z * c + v.y * s); }
			vec3 ry(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
			vec3 rz(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }
			float bit(float f, float n) { return mod(floor(f / n), 2.0); }
			vec3 rotA(vec3 v, vec3 a, float t) { float c = cos(t), s = sin(t); return v * c + cross(a, v) * s + a * dot(a, v) * (1.0 - c); }
			// o ângulo da peça k (= peça − 7) nesta instância
			float pAng(float k) {
				if (k < 0.5) return pb.x; if (k < 1.5) return pb.y; if (k < 2.5) return pa.x; if (k < 3.5) return pa.y;
				if (k < 4.5) return pa.z; if (k < 5.5) return pa.w; if (k < 6.5) return pb.z; if (k < 7.5) return pb.w; return pb.y;
			}

			void main(void) {
				#include<instancesVertex>
				vec4 dims = dmU;
				vec3 p = position, n = normal;
				float part = wc.w;
				// ib.w: fase do amassado + 4 × as peças que CAÍRAM (bit k = peça 7 + k) + 0,5 se RISCADO à chave, negativo = esta instância é o
				// DESTROÇO da peça −ib.w−1
				float code = ib.w, dbr = code < -0.5 ? -code - 1.0 : -1.0, gone = floor(max(code, 0.0) / 4.0), dent = floor(max(code, 0.0) - gone * 4.0), keyed = fract(max(code, 0.0));
				float pk = part > 6.5 ? part - 7.0 : -1.0;
				if ((dbr > -0.5 && abs(pk - dbr) > 0.5) || (pk > -0.5 && dbr < -0.5 && bit(gone, exp2(pk)) > 0.5)) {
					gl_Position = vec4(0.0, 0.0, 2.0, 1.0);                       // (a peça que não está aqui: fora do recorte)
					vNK = vec4(0.0); vWS = vec4(0.0); vCR = vec4(0.0); vPD = vec4(0.0); vLP = vec4(0.0); vLt = vec4(0.0); vEyeB = vec4(0.0);
					return;
				}
				// a CABINE escura (tipo 14): só com alguma porta aberta (fechada, nem entra no quadro)
				if (color.a > 13.5 && abs(pa.x) + abs(pa.y) + abs(pa.z) + abs(pa.w) < 0.02) {
					gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
					vNK = vec4(0.0); vWS = vec4(0.0); vCR = vec4(0.0); vPD = vec4(0.0); vLP = vec4(0.0); vLt = vec4(0.0); vEyeB = vec4(0.0);
					return;
				}
				if (part > 4.5 && part < 6.5) {
					// ROTOR do helicóptero: o principal gira em volta de Y (ângulo ia.x), o de cauda em volta do eixo lateral (ia.y)
					if (part < 5.5) { p = ry(p, ia.x); n = ry(n, ia.x); } else { p = rx(p, ia.y); n = rx(n, ia.y); }
					p += wc.xyz;
				} else if (part > 0.5 && part < 4.5) {
					// RODA: rola, esterça (dianteiras) e vai para o canto dela, pneu furado = o aro desce
					p = rx(p, ia.x); n = rx(n, ia.x);
					if (part < 2.5) { p = ry(p, ia.y); n = ry(n, ia.y); }
					float fl = bit(ic.w, 32.0 * pow(2.0, part - 1.0));
					p.y -= fl * dims.w * 0.22;
					p += wc.xyz;
				} else {
					// CARROCERIA: amassados (no repouso), depois a suspensão (gira em volta do eixo das rodas)
					// (profundidade de verdade — estúdio, ferramenta: a estampa e as lâmpadas saem um tico da superfície de baixo, sem brigar com ela)
					if (squash < 0.5) { float kd = floor(color.a + 0.5); p += n * (pbr.w * 0.004 + (kd > 5.5 && kd < 9.5 ? 0.004 : 0.0)); }
					float d = dent;
					// AMASSADO POR REGIÃO (Vice City: exagerado e legível de longe): a ponta batida encurta e enruga, o capô empena para
					// cima no meio, a lateral afunda (mais no meio do carro, nas portas) — tudo no repouso, antes das peças e da suspensão
					if (dot(pc, vec4(1.0)) > 0.001 && dbr < -0.5) {
						// (o que encurta é o BALANÇO, do eixo para fora: a roda fica no lugar e a ponta não passa dela — o meio é a cabine)
						float nz = vnoise(p * 3.1) * 0.65 + vnoise(p * 7.3) * 0.35, R = max(dims.w, 0.2);
						float oF = max(axU.z - axU.x, 0.3), oR = max(axU.y - axU.w, 0.3);
						float aF = smoothstep(axU.x - R * 0.4, axU.z, p.z), aR = smoothstep(-axU.y - R * 0.4, -axU.w, -p.z);
						float fF = smoothstep(dims.x * 0.1, dims.x, p.z), fR = smoothstep(dims.x * 0.1, dims.x, -p.z);
						float fL = smoothstep(dims.z * 0.05, dims.z, -p.x), fD = smoothstep(dims.z * 0.05, dims.z, p.x);
						float top = smoothstep(dims.y * 0.3, dims.y * 0.6, p.y);
						float mid = (1.0 - smoothstep(axU.x * 0.3, axU.x - R * 0.8, p.z)) * (1.0 - smoothstep(-axU.y * 0.3, -axU.y - R * 0.8, -p.z));
						p.z -= pc.x * aF * oF * 0.5 * (0.7 + 0.6 * nz);
						p.z += pc.y * aR * oR * 0.5 * (0.7 + 0.6 * nz);
						p.y += (pc.x * fF * (1.0 - fF) + pc.y * fR * (1.0 - fR)) * 0.55 * top * (0.4 + nz);      // a chapa de cima empena
						p.y -= (pc.x * aF * aF + pc.y * aR * aR) * 0.12;
						p.x += pc.z * fL * (0.15 + 0.85 * mid) * dims.z * 0.32 * (0.7 + 0.6 * nz);
						p.x -= pc.w * fD * (0.15 + 0.85 * mid) * dims.z * 0.32 * (0.7 + 0.6 * nz);
						float amt = pc.x * fF + pc.y * fR + pc.z * fL + pc.w * fD;
						p -= n * amt * (nz - 0.4) * 0.11;                                                         // as rugas
						n = normalize(n + (vec3(vnoise(p * 6.0), vnoise(p * 6.0 + 7.1), vnoise(p * 6.0 + 3.3)) - 0.5) * 1.3 * min(1.0, amt));
					}
					if (d > 0.5) {
						float fr = smoothstep(dims.x * 0.35, dims.x, p.z), rr = smoothstep(dims.x * 0.5, dims.x, -p.z) * 0.6;
						float sd = smoothstep(dims.z * 0.55, dims.z, abs(p.x)) * 0.5, nz = vnoise(p * 3.3) * 0.7 + vnoise(p * 9.0) * 0.3;
						float amt = (d / 3.0) * (0.02 + 0.1 * max(fr, max(rr, sd))) * (0.25 + 0.75 * nz);
						p -= n * amt;
						if (d > 2.5) {
							p.z -= fr * fr * dims.x * 0.09;                                                    // frente esmagada
							p.y -= smoothstep(dims.y * 0.7, dims.y, p.y) * (0.05 + 0.05 * nz);                 // teto afundado
							n = normalize(n + (vec3(vnoise(p * 6.0), vnoise(p * 6.0 + 7.1), vnoise(p * 6.0 + 3.3)) - 0.5) * 0.9);
						} else n = normalize(n + (vec3(vnoise(p * 6.0), vnoise(p * 6.0 + 7.1), vnoise(p * 6.0 + 3.3)) - 0.5) * 0.35 * d * max(fr, sd));
					}
					// A PEÇA (porta, capô, tampa, para-choque): gira na dobradiça (ou corre, ou pende de um lado) — o destroço fica centrado no pivô
					if (pk > -0.5) {
						int ki = int(pk + 0.5);
						vec4 P0 = partP[ki], A0 = partA[ki];
						float ang = dbr > -0.5 ? 0.0 : pAng(pk);
						if (A0.w < 0.5) { p = P0.xyz + rotA(p - P0.xyz, A0.xyz, ang); n = rotA(n, A0.xyz, ang); }
						else if (A0.w < 1.5) p += A0.xyz * ang * P0.w + vec3(sign(P0.x) * 0.08 * min(1.0, ang * 6.0), 0.0, 0.0);
						else if (abs(ang) > 0.0001) {
							vec3 pv = P0.xyz + vec3(-sign(ang) * P0.w, 0.0, 0.0);
							p = pv + rz(p - pv, -ang); n = rz(n, -ang);                   // (a ponta solta cai)
						}
						if (dbr > -0.5) p -= P0.xyz + pa.xyz;                                  // (o destroço: centrado no meio da peça)
					}
					if (dbr < -0.5) {
						float py = max(dims.w, 0.0);
						p.y -= py;
						p = rx(p, ia.z); n = rx(n, ia.z);
						p = rz(p, ia.w); n = rz(n, ia.w);
						p = ry(p, ib.y); n = ry(n, ib.y);
						p.y += py + ib.x;
					}
				}
				vec4 wp = finalWorld * vec4(p, 1.0);
				gl_Position = viewProjection * wp;
				if (squash > 0.5) {
					float base = finalWorld[3].y;
					// (estampa: um pouco mais perto da câmera que a lataria logo abaixo — não "briga" com ela nem afunda depois da simplificação)
					// (o INTERIOR — forro, bancos, a cabine escura — fica bem atrás na fatia: o vidro na frente dele não "briga" pelo pixel)
					vec4 dp = viewProjection * vec4(wp.x, base + 0.3 + 0.17 * clamp((wp.y - base) / 3.5, 0.0, 1.0) + pbr.w * 0.002 - (color.a > 12.5 ? 0.035 : 0.0), wp.z, 1.0);
					gl_Position.z = dp.z / dp.w * gl_Position.w;
				}
				vNK = vec4(normalize((finalWorld * vec4(n, 0.0)).xyz), color.a);
				// ic.x: a sombra de prédio (0..~1,2) + 4 × o ESMAECER em 1/255 (0 = inteiro; CarArt3D._fadeInst — Zones.life × nascimento)
				float fq = floor(ic.x * 0.25);
				vWS = vec4(wp.xyz, ic.x - fq * 4.0);
				vCR = vec4(color.rgb, ib.z);
				vPD = vec4(pbr.xyz, dent + keyed);
				vLP = vec4(position, part);
				// (os bits de quem vai dentro num varying à parte, pequeno: com tudo junto o número passa de 4 milhões e o erro da
				// interpolação troca bits — pontinhos pretos no vidro e na lanterna)
				float hiB = floor(ic.w / 524288.0);
				vOc = hiB;
				vLt = vec4(ic.y, ic.z, ic.w - hiB * 524288.0, 1.0 - fq / 255.0);
				// (o olho levado para o modelo: a matriz é giro × escala uniforme — a inversa é a transposta ÷ escala²)
				vec3 de = eye - finalWorld[3].xyz;
				float k2 = max(dot(finalWorld[0].xyz, finalWorld[0].xyz), 1e-6);
				vEyeB = vec4(vec3(dot(de, finalWorld[0].xyz), dot(de, finalWorld[1].xyz), dot(de, finalWorld[2].xyz)) / k2, finalWorld[3].y);
			}`;
		BABYLON.Effect.ShadersStore.car3dFragmentShader = `
			#extension GL_OES_standard_derivatives : enable
			precision highp float;
			varying vec4 vNK;
			varying vec4 vWS;
			varying vec4 vCR;
			varying vec4 vPD;
			varying vec4 vLP;
			varying vec4 vLt;
			varying vec4 vEyeB;
			varying float vOc;
			uniform vec4 dmU;         // medidas do modelo (ver o vértice)
			uniform vec4 lmH;         // o miolo do FAROL do modelo (lado direito, m sem a escala) + 1 = tem (e o da LANTERNA, abaixo)
			uniform vec4 lmT;         // o miolo da LANTERNA
			uniform vec4 cabU;        // a CABEÇA de quem vai no banco da frente (x do lado direito, y, z, raio) — 0 = sem cabine
			uniform sampler2D paints;
			uniform sampler2D lfTex;       // o campo de luz da noite (render/NightLights.js): postes, vitrines, faróis e giroflex na lataria
			uniform vec4 lfP;              // centro x, z, 1 / tamanho, força
			uniform float paintRows;
			uniform vec4 fogP;        // névoa de distância (câmera de perseguição): início, fim (m do olho), ligada, teto
			uniform vec3 fogC;
			${Atmosphere.glsl()}
			uniform vec3 eye;
			uniform vec3 sunL;        // direção PARA o sol (mundo)
			uniform vec3 sunC;        // cor do sol × intensidade relativa (0 = sem sol)
			uniform vec3 tint;        // cor ambiente dos sprites (dia/noite)
			uniform vec3 skyZ;        // o céu da hora (render/SkyDome.js): zênite...
			uniform vec4 skyH;        // ...e horizonte, w = 1 com o domo (0 = o céu fixo de antes)
			uniform vec4 axU;         // eixos das rodas (z) e as pontas do modelo — a sombra das caixas de roda
			uniform samplerCube envMap;    // a cidade em volta, assada (render/CarLook.js): R prédios, G janelas acesas, B chão — nítida
			uniform samplerCube envBlur;   // ... e pré-filtrada (cone de ~26°) para as superfícies ásperas
			uniform sampler2D detailTex;   // detalhe repetível: R relevo da tinta, G sujeira, B flocos, A riscos
			uniform float lookAmp;         // m de relevo para R = 1

			float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
			float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
			float bit(float f, float n) { return mod(floor(f / n), 2.0); }
			bool is(float k, float v) { return abs(k - v) < 0.5; }
			// Worley: distância ao ponto mais próximo (x) e ao segundo (y) de uma grade de células com um ponto sorteado em cada
			vec2 worley(vec2 p) {
				vec2 i = floor(p), f = fract(p);
				float d1 = 8.0, d2 = 8.0;
				for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
					vec2 g = vec2(float(x), float(y));
					float d = length(g + vec2(h2(i + g), h2(i + g + 17.3)) - f);
					if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
				}
				return vec2(d1, d2);
			}
			// AMBIENTE refletido: céu da hora (com o domo: o pôr do sol laranja e a noite azul-escura aparecem na lataria e nos vidros),
			// chão escuro abaixo e — LOD 0 — a CIDADE dos cubos assados: prédios na cor do horizonte escurecida, janelas acesas à noite;
			// liso lê o cubo nítido, áspero o pré-filtrado. O sol não entra aqui: é o lobo GGX, à parte.
			vec3 envC(vec3 r, float rough, float day, float lod) {
				vec3 hz = mix(vec3(0.8, 0.86, 0.92) * (0.35 + 0.65 * day), skyH.rgb, skyH.w);
				vec3 zn = mix(vec3(0.4, 0.54, 0.74) * (0.35 + 0.65 * day), skyZ, skyH.w);
				vec3 up = mix(hz, zn, pow(max(r.y, 0.0), 0.6)), grd = mix(hz * 0.62, hz * 0.24, min(1.0, -r.y * 3.0));
				if (lod > 0.5) return r.y > 0.0 ? up : grd;
				vec4 m = rough < 0.15 ? textureCube(envMap, r) : textureCube(envBlur, r);
				vec3 c = mix(up, grd, m.b);
				c = mix(c, hz * (0.3 + 0.14 * day), min(1.0, m.r * 1.15));
				return c + vec3(1.0, 0.76, 0.42) * m.g * (1.0 - day) * 1.6;
			}
			// GGX (Trowbridge-Reitz) + visibilidade de Smith-Schlick + Fresnel de Schlick; a = rugosidade²
			float ggxD(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159265 * d * d); }
			float visS(float nl, float nv, float a) { float k = a * 0.5; return 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)); }
			float specSun(float nh, float nl, float nv, float a) { return min(ggxD(nh, a) * visS(nl, nv, a) * nl, 24.0); }
			// a integral do ambiente (split-sum) em forma fechada — Karis, "Physically Based Shading on Mobile": F0 × x + y
			vec2 envBRDF(float rough, float nv) {
				vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
				float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
				return vec2(-1.04, 1.04) * a + r.zw;
			}
			// relevo por GRADIENTE DE SUPERFÍCIE (Mikkelsen): a orientação vem da própria geometria — CarLook.checkBump confere a conta
			vec3 bumpN(vec3 n, vec3 dpx, vec3 dpy, float dhx, float dhy) {
				vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
				float det = dot(dpx, r1);
				vec3 g = sign(det) * (dhx * r1 + dhy * r2);
				return normalize(abs(det) * n - g);
			}

			// O raio do olho (o, d) passa a quanto (em raios) do elipsoide de centro c e semieixos r? → 1 = bate em cheio, 0 = passa longe
			// (borda macia: a silhueta borrada de quem está lá dentro, sem malha nenhuma). Só conta o que está DEPOIS do vidro (t > 0).
			float hitE(vec3 o, vec3 d, vec3 c, vec3 r) {
				vec3 q = (o - c) / r, v = d / r;
				float t = max(-dot(q, v) / dot(v, v), 0.0);
				return 1.0 - smoothstep(0.7, 1.15, length(q + v * t));
			}
			// o mesmo, com a borda escolhida (e0..e1: nítido perto de 1) e, em P, o ponto do raio mais perto do centro e em m o quanto
			// ele está "por dentro" (1 no meio, 0 na borda): o volume arredondado da parte do corpo
			float hitP(vec3 o, vec3 d, vec3 c, vec3 r, float e0, float e1, out vec3 P, out float m) {
				vec3 q = (o - c) / r, v = d / r;
				float t = max(-dot(q, v) / dot(v, v), 0.0), l = length(q + v * t);
				P = o + d * t; m = sqrt(max(0.0, 1.0 - l * l));
				return 1.0 - smoothstep(e0, e1, l);
			}
			// tom de pele, cabelo e roupa de quem vai sentado (s = sorteio por carro e banco, 0..1)
			vec3 skinC(float s) { return s < 0.25 ? vec3(0.78, 0.6, 0.48) : s < 0.5 ? vec3(0.62, 0.44, 0.32) : s < 0.75 ? vec3(0.45, 0.3, 0.2) : vec3(0.3, 0.2, 0.14); }
			vec3 hairC(float s) { return s < 0.45 ? vec3(0.04, 0.035, 0.03) : s < 0.75 ? vec3(0.16, 0.1, 0.06) : s < 0.9 ? vec3(0.45, 0.34, 0.2) : vec3(0.5, 0.5, 0.5); }
			vec3 shirtC(float s) {
				float k = floor(s * 8.0);
				return k < 1.0 ? vec3(0.85, 0.85, 0.82) : k < 2.0 ? vec3(0.08, 0.08, 0.09) : k < 3.0 ? vec3(0.12, 0.22, 0.5) : k < 4.0 ? vec3(0.6, 0.12, 0.1) :
					k < 5.0 ? vec3(0.95, 0.75, 0.1) : k < 6.0 ? vec3(0.15, 0.4, 0.2) : k < 7.0 ? vec3(0.4, 0.4, 0.42) : vec3(0.2, 0.55, 0.75);
			}
			float dith4(vec2 p) { vec2 a = floor(p), h = floor(a * 0.5); return fract(a.x * 0.5 + a.y * a.y * 0.75) + 0.25 * fract(h.x * 0.5 + h.y * h.y * 0.75); }
			void main(void) {
				if (vLt.w < 0.999 && dith4(gl_FragCoord.xy) + 0.03125 > vLt.w) discard;      // ESMAECER: pontilhado ordenado 4×4 (borda do raio da vida, nascimento)
				vec4 dims = dmU;
				if (dims.w < -0.5 && vWS.y < vEyeB.w - 0.02) discard;                 // barco: o casco abaixo da linha d'água fica na água
				float kind = floor(vNK.w + 0.5);
				// os BITS da instância (setas, pneus, vidros, lâmpadas quebradas, ocupantes) inteiros: o varying chega com o erro da
				// interpolação (com valores na casa do milhão, frações que viravam outro bit — vidro "quebrado" em pontinhos)
				float BT = floor(vLt.z + 0.5), OC = floor(vOc + 0.5);
				vec3 N = normalize(vNK.xyz);
				vec3 V = normalize(eye - vWS.xyz);
				// linha da pintura + 1024 × LOD (CarLook.lodOf: 0 perto/jogador, 1 meia distância, 2 longe)
				float rw = floor(vCR.w + 0.5), lod = floor(rw / 1024.0);
				float row = (rw - lod * 1024.0 + 0.5) / paintRows;
				// DETALHE (LOD 0): UMA leitura, projetada no espaço do modelo — laterais/frente ou teto, pelo normal — então o desenho anda
				// com o carro, não escorrega pelo mundo. As derivadas do relevo ficam dentro do mesmo if: o LOD é o mesmo no carro inteiro,
				// então o quadrado 2×2 de pixels só se divide na borda entre dois carros de LOD diferente (e lá o relevo nem aparece).
				vec4 dd = vec4(0.5, 0.0, 0.0, 0.0);
				vec3 dpx = vec3(0.0), dpy = vec3(0.0);
				float dhx = 0.0, dhy = 0.0;
				if (lod < 0.5) {
					vec3 Lm = vLP.xyz;
					vec2 duv = abs(N.y) > 0.7 ? Lm.xz : vec2(Lm.x + Lm.z, Lm.y);              // (fora da leitura: o conversor do WebGPU não aceita desvio na coordenada)
					dd = texture2D(detailTex, duv * 0.5);
					float hb = dd.r * lookAmp;
					dpx = dFdx(vWS.xyz); dpy = dFdy(vWS.xyz); dhx = dFdx(hb); dhy = dFdy(hb);
				}
				vec3 fx = texture2D(paints, vec2(0.625, row)).rgb;         // r = carcaça queimada, g = desbotada, b = acabamento (tunagem)
				vec3 c = vCR.rgb;
				float rough = vPD.x, metal = vPD.y, coat = vPD.z, dent = floor(vPD.w + 0.1), pxY = fwidth(vLP.y);
				bool painted = is(kind, 1.0) || is(kind, 2.0);
				if (is(kind, 1.0)) c = texture2D(paints, vec2(0.125, row)).rgb;
				else if (is(kind, 2.0)) c = texture2D(paints, vec2(0.375, row)).rgb;
				float glass = is(kind, 3.0) ? 1.0 : 0.0;
				vec3 L = vLP.xyz;
				// ---- VIDRO ESTILHAÇADO POR TIRO, um por um (Vehicle.breakGlass → bits 512.. de ic.w): 0 para-brisa, 1 traseiro, 2/3 janela
				// da frente esq./dir., 4/5 de trás esq./dir. Qual vidro é este pixel: o lateral fica perto da lateral, o resto, na frente
				// ou atrás do meio. Quebrado: o buraco escuro do interior com as trincas (células de Worley) e cacos claros na moldura.
				float broken = 0.0;
				if (glass > 0.5 && BT >= 511.5) {
					float wi = abs(L.x) > dims.z * 0.66 || abs(L.z) < dims.x * 0.18 ? (L.x < 0.0 ? 2.0 : 3.0) + (L.z < -dims.x * 0.05 ? 2.0 : 0.0) : (L.z > 0.0 ? 0.0 : 1.0);
					broken = bit(BT, 512.0 * pow(2.0, wi));
					if (broken > 0.5) {
						vec2 w = worley(vec2(L.x + L.y * 0.7, L.z + L.y * 0.5) * 11.0);
						float edge = 1.0 - smoothstep(0.0, 0.08, w.y - w.x), shard = step(0.62, h2(floor(vec2(L.x + L.y * 0.7, L.z + L.y * 0.5) * 11.0 + 0.5)));
						c = mix(vec3(0.035, 0.04, 0.045), vec3(0.62, 0.68, 0.7), max(edge * 0.75, shard * 0.35));
						glass = 0.12;
					}
				}
				// ---- riscos (fase 1+) na lataria e vidros trincados (2) / estourados (3)
				if (dent > 0.5 && vLP.w < 0.5) {
					float zone = max(smoothstep(dims.x * 0.3, dims.x, abs(L.z)), smoothstep(dims.z * 0.5, dims.z, abs(L.x)) * 0.7);
					if (painted || is(kind, 0.0)) {
						// riscos compridos (ao longo do carro), esparsos, mais nas pontas e nas laterais, manchas escuras da batida
						float st = n2(vec2(L.z * 2.5 + L.y * 1.3, (L.x + L.y) * 70.0));
						float m = smoothstep(0.86 - dent * 0.025, 0.9 - dent * 0.025, st) * zone * min(1.0, dent * 0.5);
						c = mix(c, c * 0.55 + vec3(0.13), m);
						c *= 1.0 - 0.22 * (dent / 3.0) * zone * smoothstep(0.45, 0.85, n2(L.xz * 3.0 + L.y * 2.0));
					}
					if (glass > 0.5 && dent > 1.5 && broken < 0.5) {
						// vidro estilhaçado: as bordas das células (Worley) viram trincas — em partes do vidro na fase 2, na 3 ele estourou
						vec2 w = worley(vec2(L.x + L.y * 0.7, L.z + L.y * 0.5) * 9.0);
						float edge = 1.0 - smoothstep(0.0, 0.07, w.y - w.x);
						if (dent > 2.5) { c = mix(vec3(0.05, 0.055, 0.06), vec3(0.55, 0.6, 0.62), edge * 0.6); glass = 0.15; }
						else c = mix(c, vec3(0.75, 0.8, 0.82), edge * 0.7 * smoothstep(0.35, 0.65, n2(L.xz * 2.3 + 1.7)));
					}
				}
				// ---- RISCADO À CHAVE (o flanelinha: npc/ParkingGuards.js): dois riscos compridos e tortos nas laterais, até o metal claro
				if (vPD.w - dent > 0.25 && painted && (vLP.w < 0.5 || vLP.w > 6.5) && abs(L.x) > dims.z * 0.6) {
					float w1 = dims.y * 0.5 + 0.05 * sin(L.z * 1.7) + 0.018 * sin(L.z * 9.0 + 1.0), w2 = dims.y * 0.41 + 0.04 * sin(L.z * 2.6 + 2.0) + 0.014 * sin(L.z * 13.0);
					float hw = max(0.005, pxY * 0.6), on1 = 1.0 - smoothstep(hw, hw + pxY + 0.004, abs(L.y - w1)), on2 = (1.0 - smoothstep(hw, hw + pxY + 0.004, abs(L.y - w2))) * step(-dims.x * 0.35, L.z) * step(L.z, dims.x * 0.5);
					float k = max(on1 * step(abs(L.z), dims.x * 0.8), on2);
					c = mix(c, dot(c, vec3(0.33)) > 0.55 ? vec3(0.2, 0.2, 0.21) : vec3(0.78, 0.78, 0.76), k * 0.85); coat *= 1.0 - k; rough = mix(rough, 0.6, k);
				}
				// ---- pneu: banda de rodagem com sulcos (gira com a roda) e lateral um pouco mais clara
				if (is(kind, 5.0) && vLP.w > 0.5) {
					float r = length(L.yz), a = atan(L.y, L.z);
					float tread = smoothstep(dims.w * 0.9, dims.w * 0.97, r);
					float gr = step(0.5, fract(a * 4.7746 + step(0.0, L.x) * 0.5));               // 30 sulcos por volta
					c *= mix(1.0, mix(1.25, 0.55, gr), tread);
				}
				// ---- tinta desbotada (carro velho) e carcaça queimada
				if (painted) {
					float l = dot(c, vec3(0.3, 0.59, 0.11));
					c = mix(c, vec3(l) * 0.96, fx.g * 0.35);
					coat *= 1.0 - fx.g; rough = mix(rough, 0.75, fx.g);
				}
				// ---- acabamento da TUNAGEM (CarSheet.PAINTS[].fx): fosco (sem verniz), cromado (espelho que reflete o céu) e perolizado
				// (a cor vira da pintura para a pintura 2 conforme o ângulo: o teto mostra uma, as laterais e as curvas a outra)
				if (painted && fx.b > 0.1) {
					if (fx.b < 0.37) { rough = 0.72; coat = 0.0; metal = 0.0; c *= 0.92; }
					else if (fx.b < 0.62) { rough = 0.04; metal = 1.0; coat = 0.3; }
					else {
						float fl = smoothstep(0.05, 0.8, 1.0 - clamp(dot(N, V), 0.0, 1.0)) * 0.85 + 0.15 * smoothstep(0.3, -0.3, N.y);
						c = mix(texture2D(paints, vec2(0.125, row)).rgb, texture2D(paints, vec2(0.375, row)).rgb, clamp(fl, 0.0, 1.0));
						coat = 1.0; rough = min(rough, 0.16); metal = max(metal, 0.4);
					}
				}
				if (fx.r > 0.5) {
					float l = n2(L.xz * 5.0 + L.y * 2.0);
					c = glass > 0.5 ? vec3(0.03) : vec3(0.07, 0.06, 0.055) + l * vec3(0.07, 0.06, 0.05);
					rough = 0.95; metal = 0.0; coat = 0.0; glass *= 0.2;
				}
				// ---- SUJEIRA e riscos (LOD 0): barro na parte de baixo (mais no carro velho), riscos finos no carro batido ou velho
				if (painted && lod < 0.5 && vLP.w < 0.5) {
					float low = 1.0 - smoothstep(dims.w * 0.5, dims.y * 0.55, L.y);
					float grime = dd.g * low * (0.3 + 0.7 * fx.g);
					c = mix(c, c * 0.5 + vec3(0.05, 0.043, 0.035), grime * 0.6);
					rough = mix(rough, 0.85, grime * 0.7); coat *= 1.0 - grime * 0.8;
					c = mix(c, c * 0.55 + vec3(0.14), dd.a * min(1.0, fx.g * 0.7 + dent * 0.25));
				}
				// ---- relevo fino da tinta (LOD 0): só na lataria pintada, o verniz ondula de leve
				vec3 Ng = N;
				if (lod < 0.5 && painted) N = bumpN(N, dpx, dpy, dhx, dhy);
				// ---- SOMBRA DE OCLUSÃO (LOD 0/1): caixas de roda (perto do arco em volta de cada eixo, nas laterais) e a parte de baixo
				float ao = 1.0;
				if (lod < 1.5 && vLP.w < 0.5 && dims.w > 0.05) {
					float R0 = dims.w;
					float dw = min(length(vec2(L.y - R0, L.z - axU.x)), length(vec2(L.y - R0, L.z - axU.y)));
					float well = (1.0 - smoothstep(R0 * 1.02, R0 * 1.5, dw)) * smoothstep(dims.z * 0.35, dims.z * 0.75, abs(L.x));
					float under = (1.0 - smoothstep(R0 * 0.4, R0 * 1.5, L.y)) * clamp(0.6 - 0.4 * Ng.y, 0.0, 1.0);
					ao = 1.0 - 0.7 * well - 0.3 * under;
				}
				// ---- luz: céu (hemisfério) + sol, relativa a uma superfície plana voltada para cima (o teto fica com a cor do material,
				// como no desenho, as laterais e as rampas clareiam ou escurecem conforme o lado do sol)
				float sh = clamp((vWS.w - 0.62) / 0.38, 0.0, 1.0);
				vec3 sun = sunC * sh;
				float sunI = dot(sun, vec3(0.333)), day = clamp(dot(sunC, vec3(0.333)), 0.0, 1.0);
				float skyA = 0.6 + 0.4 * N.y;
				float dif = max(dot(N, sunL), 0.0), dif0 = max(sunL.y, 0.0);
				float lit = (0.7 * skyA + 1.3 * sunI * dif) / (0.7 + 1.3 * sunI * dif0);
				float NV = clamp(dot(N, V), 0.001, 1.0);
				vec3 R = reflect(-V, N);
				vec3 Hh = normalize(sunL + V);
				float nh = max(dot(N, Hh), 0.0), NL = max(dot(N, sunL), 0.0), VH = max(dot(V, Hh), 0.0);
				float fv = pow(1.0 - NV, 5.0), fs = pow(1.0 - VH, 5.0);
				vec3 col;
				if (glass > 0.5) {
					// VIDRO: Fresnel do vidro (F0 = 0,04) sobre a película escura — de frente vê o interior, rasante vira espelho do
					// céu e da cidade; o sol é um brilho nítido (o disco dele, não um ponto). Sem refração (nenhuma passada a mais).
					float F = 0.07 + 0.93 * pow(1.0 - NV, 4.0);
					// a película mais CLARA: vê-se o interior em penumbra (o céu entrando pelos outros vidros) e, contra ele, a SILHUETA
					// escura de quem vai sentado — motorista no banco da esquerda (bit 524288 de ic.w), passageiro na direita (1048576):
					// cabeça e ombros, analíticos (hitE), seguindo o olho através do vidro
					vec3 inside = (c * 1.2 + vec3(0.16, 0.17, 0.18)) * (0.55 + 0.5 * lit) * ao;
					if (cabU.w > 0.0 && OC > 0.5 && glass > 0.5) {
						vec3 rd = normalize(L - vEyeB.xyz), ro = L, hd = cabU.xyz, r = vec3(cabU.w);
						vec3 dark = vec3(0.045, 0.04, 0.038) * (0.6 + 0.4 * lit);
						if (lod > 1.5) {
							// LONGE: só um vulto por banco (uma elipse borrada: cabeça e tronco juntos)
							float occ = 0.0;
							if (bit(OC, 1.0) > 0.5) occ = hitE(ro, rd, vec3(-hd.x, hd.y - cabU.w * 1.6, hd.z - cabU.w * 0.2), r * vec3(1.5, 3.0, 1.2));
							if (bit(OC, 2.0) > 0.5) occ = max(occ, hitE(ro, rd, vec3(hd.x, hd.y - cabU.w * 1.6, hd.z - cabU.w * 0.2), r * vec3(1.5, 3.0, 1.2)));
							inside = mix(inside, dark, occ * 0.75);
						} else {
							// PERTO: a FORMA de quem vai sentado — cabeça com cabelo, pescoço, ombros e tronco com a roupa, os braços (o
							// motorista com as mãos no volante) — na penumbra da cabine: cor apagada e borda macia. FOCO (bit 2097152: o
							// carro que o jogador está para roubar — Game._carFocus): nítido, com a cor e o volume de cada parte.
							float fc = bit(OC, 4.0), e0 = mix(0.72, 0.9, fc), e1 = mix(1.12, 1.02, fc);
							float sd0 = bit(OC, 8.0) + 2.0 * bit(OC, 16.0), rowS = rw - lod * 1024.0;
							float amb = (0.22 + 0.4 * lit) * mix(0.55, 1.0, fc);
							for (int i = 0; i < 2; i++) {
								float sd = i == 0 ? -1.0 : 1.0;
								if (bit(OC, i == 0 ? 1.0 : 2.0) < 0.5) continue;
								float sk = fract(sin(rowS * 12.9898 + sd0 * 78.233 + sd * 37.719) * 43758.5453);
								vec3 h = vec3(hd.x * sd, hd.y, hd.z), P; float m, cv;
								vec3 pc = vec3(0.0); float occ = 0.0;
								// tronco e ombros (a roupa)
								cv = hitP(ro, rd, h + vec3(0.0, -cabU.w * 3.2, -cabU.w * 0.35), r * vec3(2.0, 2.1, 1.2), e0, e1, P, m);
								pc = mix(pc, shirtC(fract(sk * 7.31)) * (0.55 + 0.45 * m), cv); occ = max(occ, cv);
								// braços: o motorista estica até o volante, o passageiro deixa caídos
								vec3 ar = i == 0 ? vec3(cabU.w * 1.55, -cabU.w * 3.0, cabU.w * 1.7) : vec3(cabU.w * 1.75, -cabU.w * 3.7, cabU.w * 0.2);
								vec3 rr = i == 0 ? r * vec3(0.45, 0.5, 1.9) : r * vec3(0.48, 1.5, 0.55);
								for (int j = 0; j < 2; j++) {
									vec3 c2 = h + vec3(j == 0 ? -ar.x : ar.x, ar.y, ar.z);
									cv = hitP(ro, rd, c2, rr, e0, e1, P, m);
									vec3 ac = mix(shirtC(fract(sk * 7.31)), skinC(sk), i == 0 ? smoothstep(c2.z, c2.z + rr.z, P.z) : 1.0 - smoothstep(c2.y - rr.y, c2.y, P.y));      // (a mão de fora da manga)
									pc = mix(pc, ac * (0.55 + 0.45 * m), cv); occ = max(occ, cv);
								}
								// pescoço e cabeça (pele), com o cabelo em cima e atrás
								cv = hitP(ro, rd, h + vec3(0.0, -cabU.w * 1.25, -cabU.w * 0.12), r * vec3(0.42, 0.6, 0.42), e0, e1, P, m);
								pc = mix(pc, skinC(sk) * (0.5 + 0.4 * m), cv); occ = max(occ, cv);
								cv = hitP(ro, rd, h, r * vec3(0.85, 1.1, 0.95), e0, e1, P, m);
								float hair = max(smoothstep(-0.05, 0.3, (P.y - h.y) / cabU.w), 1.0 - smoothstep(-0.5, -0.05, (P.z - h.z) / cabU.w));      // (smoothstep sempre crescente: invertido é indefinido — pontinhos pretos)
								pc = mix(pc, mix(skinC(sk) * (0.55 + 0.45 * m), hairC(fract(sk * 3.77)) * (0.6 + 0.4 * m), hair), cv); occ = max(occ, cv);
								inside = mix(inside, mix(dark, pc * amb, mix(0.35, 1.0, fc)), occ * mix(0.85, 0.97, fc));
							}
						}
					}
					col = mix(inside, envC(R, 0.02, day, lod), F) + sun * specSun(nh, NL, NV, 0.02) * (0.04 + 0.96 * fs);
				} else if (kind > 12.5) {
					// INTERIOR (forro, bancos, a cabine escura com a porta aberta): escuro, sem brilho, só manchas BORRADAS de claro e escuro
					// (volumes que se adivinham — o acabamento de dentro, que o modelo não tem, não aparece)
					float bl = n2(L.zy * 2.3 + L.x * 1.7) * 0.6 + n2(L.zy * 5.1 - L.x * 3.0) * 0.4;
					float det = 0.0;
					if (kind > 13.5 && cabU.w > 0.0) {
						// (na cabine: o ENCOSTO com o apoio de cabeça e, do lado do motorista, o VOLANTE — desfocados, só a forma)
						float zb = cabU.z - cabU.w * 1.6;
						det = (1.0 - smoothstep(0.55, 1.2, length(vec2((L.z - zb) / 0.2, (L.y - cabU.y + 0.42) / 0.5)))) * 0.8;
						det = max(det, 1.0 - smoothstep(0.5, 1.25, length(vec2((L.z - zb) / 0.13, (L.y - cabU.y) / 0.12))));
						float wr = length(vec2(L.z - cabU.z - 0.48, (L.y - cabU.y + 0.3) * 1.3));
						if (L.x < 0.0) det = max(det, 0.7 * (1.0 - smoothstep(0.025, 0.09, abs(wr - 0.16))));
					}
					col = mix(vec3(0.045, 0.047, 0.053), c * 0.5 + 0.03, 0.35) * (0.55 + 0.9 * bl) + vec3(0.075, 0.078, 0.085) * det;
					// (o forro e os bancos — tipo 13 — um tico mais claros e com a luz pela FACE: pela porta aberta o assoalho, as laterais e
					// os bancos se separam e o vão lê como uma cavidade com moldura, não um recorte preto chapado; a cabine — 14 — fica o fundo escuro)
					float tub = 1.0 - step(13.5, kind);
					col *= mix(1.0, 1.8, tub) * mix(0.6 + 0.4 * lit, 0.3 + 0.7 * lit, tub) * ao * (0.8 + 0.35 * smoothstep(dims.y * 0.45, dims.y * 0.95, L.y));      // (o teto, perto da luz que entra, um tico mais claro)
				} else {
					// LATARIA, plásticos, cromados: base GGX (ambiente pelo split-sum + o sol) e, por cima, o VERNIZ (2ª camada lisa,
					// F0 = 0,04) que tira luz da base onde reflete — a pintura escurece nas bordas e ganha o reflexo nítido
					// UMA leitura da cidade por pixel: com verniz, é o reflexo nítido dele (a base embaixo, borrada de qualquer jeito, fica
					// com o céu analítico); sem verniz (cromado, plástico), é o da própria base na rugosidade dela
					float a = max(rough * rough, 0.012);
					bool coated = coat > 0.01;
					vec3 envR = envC(R, coated ? 0.03 : rough, day, lod);
					vec3 F0 = mix(vec3(0.04), c, metal);
					vec2 ab = envBRDF(rough, NV);
					vec3 spec = (coated ? envC(R, rough, day, 1.0) : envR) * (F0 * ab.x + ab.y) * ao;
					spec += sun * specSun(nh, NL, NV, a) * (F0 + (1.0 - F0) * fs);
					// (pintura metálica: o pigmento entre os flocos ainda espalha luz — só o cromado de verdade perde o difuso inteiro)
					col = c * clamp(lit, 0.35, 1.7) * (1.0 - metal * (painted ? 0.6 : 1.0)) * ao + spec;
					// flocos metálicos (LOD 0): pontinhos que acendem com o sol, só na pintura metálica/perolizada
					if (lod < 0.5 && painted && metal > 0.2) col += sun * c * pow(dd.b, 14.0) * 5.0 * ggxD(nh, 0.3) * 0.12 * metal;
					if (coated) {
						float Fc = (0.04 + 0.96 * fv) * coat;
						vec3 cc = envR * ao * Fc + sun * specSun(nh, NL, NV, 0.02) * (0.04 + 0.96 * fs) * coat;
						col = col * (1.0 - Fc) + cc;
					}
					if (glass > 0.0) col = mix(col, c + envC(R, 0.1, day, lod) * 0.08, 0.5);
				}
				// ---- LENTES (LOD 0/1): o REFLETOR cromado facetado atrás da lente — apagada, brilha com o céu; acesa, as facetas variam
				float facet = 1.0;
				if (lod < 1.5 && kind > 5.5 && kind < 9.5) {
					// (o refletor é visto ATRAVÉS da lente: o reflexo sai na cor dela — vermelho na lanterna, âmbar na seta)
					vec2 fc = fract(vec2(L.x * 70.0, L.y * 70.0 + L.z * 35.0)) - 0.5;
					vec3 Nf = normalize(N + vec3(fc.x, fc.y, -fc.x * 0.5) * 0.5);
					vec3 tintL = c / max(max(c.r, max(c.g, c.b)), 0.05);
					vec3 refl = (envC(reflect(-V, Nf), 0.15, day, lod) * 0.55 + sun * pow(max(dot(Nf, Hh), 0.0), 60.0)) * tintL;
					col = mix(col, c * 0.45 * lit + refl * 0.6, 0.6);
					facet = 0.9 + 0.2 * smoothstep(0.35, 0.0, length(fc));
				}
				col *= tint * vWS.w;
				// ---- A RUA ACESA NA LATARIA: a luz que cai ali (a mesma do chão) e, no verniz e no vidro, o REFLEXO dela — o campo lido
				// adiante, para onde o raio refletido aponta: a lâmpada desliza pelo capô com o carro andando. Uma ou duas leituras.
				if (lfP.w > 0.0) {
					vec2 lu = (vWS.xz - lfP.xy) * lfP.z + 0.5;
					if (lu.x > 0.0 && lu.x < 1.0 && lu.y > 0.0 && lu.y < 1.0) {
						vec4 lf = texture2D(lfTex, lu);
						float hb = clamp(lf.a / max(max(lf.r, lf.g), 0.001), 0.0, 1.0);
						vec3 li = lf.rgb * lfP.w * mix(1.0, 1.0 - 0.8 * smoothstep(dims.y * 0.5, dims.y * 0.8, L.y), hb);
						col += c * (glass > 0.5 ? 0.1 : 0.5) * (vec3(1.0) - exp(-li)) * (0.55 + 0.45 * abs(N.y)) * ao;
						if (lod < 1.5 && kind < 12.5) {
							vec3 lr = texture2D(lfTex, clamp(lu + R.xz * (3.0 + 5.0 * abs(R.y)) * lfP.z, 0.0, 1.0)).rgb * lfP.w;
							col += (vec3(1.0) - exp(-lr)) * (0.05 + 0.45 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0)) * (1.0 - rough) * ao;
						}
					}
				}
				// ---- A LUZ DAS LÂMPADAS NA PRÓPRIA LATARIA (LOD 0/1): o farol aceso clareia o para-choque e o capô em volta da lente, a
				// lanterna tinge de vermelho a traseira — forte à noite, quase nada de dia (o sol apaga). Pela distância ao miolo da lente
				// do modelo (lmH/lmT, CarArt3D.lampsOf); o farol/lanterna quebrado (bits 32768..) não acende nada daquele lado.
				vec3 lq = vec3(abs(L.x), L.y, L.z);
				float lnk = 0.25 + 0.75 * (1.0 - day);
				if (lod < 1.5 && vLP.w < 0.5 && glass < 0.5 && kind < 5.5 && vLt.x + vLt.y > 0.01) {
					float sideB = L.x < 0.0 ? 1.0 : 2.0, brk = BT >= 32767.5 ? 1.0 : 0.0;
					vec3 dH = (lq - lmH.xyz) * vec3(1.0, 1.7, 0.8), dT = (lq - lmT.xyz) * vec3(1.0, 1.7, 0.8);
					float eH = vLt.x * lmH.w * exp(-dot(dH, dH) * 26.0) * (1.0 - brk * bit(BT, 32768.0 * sideB));
					float eT = vLt.y * lmT.w * exp(-dot(dT, dT) * 30.0) * (1.0 - brk * bit(BT, 131072.0 * sideB));
					col += (c * 0.7 + 0.1) * (vec3(1.0, 0.9, 0.72) * eH * 0.9 + vec3(1.0, 0.12, 0.08) * eT * 1.1) * lnk * (1.0 - fx.r);
				}
				// ---- luzes acesas (não escurecem com a noite), carcaça queimada não acende nada
				float on = 0.0; vec3 ec = vec3(0.0);
				float fl = BT, siren = step(0.5, bit(fl, 8.0) + bit(fl, 16.0));       // giroflex ligado: a fase apagada ainda brilha um pouco
				// (farol e lanterna: o MIOLO da lente — a lâmpada — mais quente e mais forte que a borda; de noite o contraste cresce)
				if (is(kind, 6.0)) { on = vLt.x; vec3 d = lq - lmH.xyz; ec = vec3(1.0, 0.95, 0.82) * (1.35 + (0.5 + 0.6 * lnk) * exp(-dot(d, d) * 90.0) * lmH.w); }
				else if (is(kind, 7.0)) { on = vLt.y; vec3 d = lq - lmT.xyz; ec = vec3(1.0, 0.1, 0.07) * (0.7 + vLt.y * 0.9) * (1.0 + 0.5 * lnk * exp(-dot(d, d) * 90.0) * lmT.w); }
				else if (is(kind, 8.0)) { on = L.x < 0.0 ? bit(fl, 1.0) : bit(fl, 2.0); ec = vec3(1.0, 0.58, 0.08) * 1.6; }
				else if (is(kind, 9.0)) { on = bit(fl, 4.0); ec = vec3(1.0, 1.0, 0.96) * 1.3; }
				else if (is(kind, 10.0)) { on = siren * (0.3 + 0.7 * bit(fl, 8.0)); ec = vec3(0.25, 0.5, 1.0) * 2.0; }
				else if (is(kind, 11.0)) { on = siren * (0.3 + 0.7 * bit(fl, 16.0)); ec = vec3(1.0, 0.2, 0.15) * 2.0; }
				else if (is(kind, 12.0)) { on = vLt.x; ec = vCR.rgb * 1.4 + 0.1; }
				if (dent > 2.5 && (is(kind, 6.0) || is(kind, 7.0))) on *= step(0.5, h2(floor(L.xz * 4.0)));    // lâmpada quebrada
				// FAROL / LANTERNA QUEBRADOS (CarParts → bits 32768.. de ic.w: farol esq., dir., lanterna esq., dir.): apagado e estilhaçado
				if ((is(kind, 6.0) || is(kind, 7.0) || is(kind, 8.0)) && fl >= 32767.5) {
					float lb = bit(fl, (L.z > 0.0 ? 32768.0 : 131072.0) * (L.x < 0.0 ? 1.0 : 2.0));
					if (lb > 0.5) {
						on = 0.0;
						vec2 w = worley(L.xy * 26.0 + L.z * 3.0);
						col = mix(col * 0.3, vec3(0.5, 0.52, 0.55) * tint, (1.0 - smoothstep(0.0, 0.06, w.y - w.x)) * 0.8);
					}
				}
				col = mix(col, ec * facet, clamp(on, 0.0, 1.0) * (1.0 - fx.r));
				if (fogP.z > 0.5) col = atmoTint(col, fogC, atmoHaze(length(vWS.xyz - eye), vWS.y, vec4(fogP.xyw, fogP.z - 1.0)));      // (perseguição: a névoa de distância)
				gl_FragColor = vec4(col, 1.0);
			}`;
	},

	_material() {
		const m = new BABYLON.ShaderMaterial('car3d', this._scene, { vertex: 'car3d', fragment: 'car3d' }, {
			attributes: ['position', 'normal', 'color', 'pbr', 'wc', 'ia', 'ib', 'ic', 'pa', 'pb', 'pc'],
			uniforms: ['world', 'viewProjection', 'squash', 'paintRows', 'eye', 'sunL', 'sunC', 'tint', 'fogP', 'fogC', 'skyZ', 'skyH', 'dmU', 'axU', 'partP', 'partA', 'lookAmp', 'lmH', 'lmT', 'cabU', 'lfP'],
			samplers: ['paints', 'envMap', 'envBlur', 'detailTex', 'lfTex'],
		});
		m.setTexture('paints', this._paints);
		m.setTexture('envMap', CarLook.env);              // (as texturas do acabamento: UMA de cada para todos os carros)
		m.setTexture('envBlur', CarLook.envBlur);
		m.setTexture('detailTex', CarLook.detail);
		m.setTexture('lfTex', NightLights.tex || NightLights._emptyTex());
		m.setVector4('lfP', BABYLON.Vector4.Zero());
		m.setFloat('lookAmp', CarLook.AMP);
		m.setFloat('paintRows', this._paints._rows);
		m.setFloat('squash', this.squash);
		m.setVector3('eye', new BABYLON.Vector3(0, 100, 0));
		m.setVector3('sunL', new BABYLON.Vector3(0, 1, 0));
		m.setColor3('sunC', new BABYLON.Color3(1, 1, 1));
		m.setColor3('tint', new BABYLON.Color3(1, 1, 1));
		m.setVector4('fogP', new BABYLON.Vector4(0, 1, 0, 0));
		m.setColor3('fogC', new BABYLON.Color3(0, 0, 0));
		m.setColor3('skyZ', new BABYLON.Color3(0.4, 0.54, 0.74));
		m.setVector4('skyH', new BABYLON.Vector4(0.8, 0.86, 0.92, 0));
		m.backFaceCulling = true;
		m.checkReadyOnlyOnce = true;               // (sem refazer a lista de defines a cada malha a cada quadro)
		// (as medidas e as dobradiças de CADA modelo: uniformes postos a cada desenho — o material é um só para todos)
		m.onBindObservable.add((mesh) => {
			const e = m.getEffect(), c = mesh && mesh._car;
			if (!e || !c) return;
			e.setVector4('dmU', c.dims); e.setVector4('axU', c.ax); e.setArray4('partP', c.pp); e.setArray4('partA', c.pa);
			e.setVector4('lmH', c.lmH); e.setVector4('lmT', c.lmT); e.setVector4('cabU', c.cab);
		});
		return m;
	},

	// ---------------------------------------------------------------- por quadro
	// Junta os carros perto da câmera nas instâncias de cada modelo (antes do render). Fora do alcance = nem vira instância.
	flush() {
		const sc = this._scene, cam = sc && sc.activeCamera;
		if (!cam) return;
		const M = this._models;
		for (const id in M) M[id].n = 0;
		const cp = cam.position, eng = sc.getEngine(), G = typeof CompassCamera !== 'undefined' && CompassCamera.current;
		const aspect = eng.getRenderWidth() / Math.max(1, eng.getRenderHeight());
		let cx = cp.x, cz = cp.z, reach;
		if (G && G.camera === cam && G.tilted) { const g = G.groundHalf(); cx = G.focus.x; cz = G.focus.z; reach = Math.hypot(g.x, g.z) * 1.2 + 10; }      // (2.5D: around the ground at the screen centre)
		else reach = Math.tan((cam.fov || 0.8) / 2) * Math.max(10, cp.y) * Math.max(1, aspect) * 1.5 + 10;
		const r2 = reach * reach;
		const S = this.studio, chase = !S && typeof CompassCamera !== 'undefined' && CompassCamera.chase >= 0.5;
		const ct = !S && this.contactOn ? this._contactMesh() : null, fade = chase && typeof Zones !== 'undefined', now = performance.now();
		const g = typeof game !== 'undefined' ? game : null, hero = g && g.activeCar ? g.activeCar.visual : null;
		const heroA = hero && hero.body ? hero.body : hero;               // (moto/bicicleta: o veículo do RiderActor)
		let nc = 0;
		CarLook.resetCounts();
		if (ct) ct.n = 0;
		for (const a of this.live) {
			if (!a.visible || !a._placed || (S && !a.studio)) continue;               // (estúdio da tunagem: só o carro da plataforma)
			const dx = a.x - cx, dz = a.z - cz;
			if (this.squash && dx * dx + dz * dz > r2 + (a.kind === 'heli' ? 900 : 0)) continue;
			// ESMAECER (3ª pessoa): na borda do raio da vida e ao ser reposicionado o veículo entra e sai em pontilhado (Zones.life ×
			// nascimento, _born); além dela nem vira instância. (Helicóptero e avião no céu e barco no mar aberto: inteiros — a vida é a da rua.)
			const k = fade && (a.kind === 'car' || a.kind === 'moto') ? this.alphaOf(a, now) : 1;
			if (k <= 0.004) continue;
			const m = M[a.modelId] || this._model(a.modelId);
			if (m.n >= m.cap) this._grow(m, m.cap * 2);
			a._write(m, m.n++);
			if (k < 1) this._fadeInst(m, m.n - 1, k);
			// LOD (render/CarLook.js): o carro do jogador e o da garagem são sempre 0; o nível vai junto da linha da pintura (ib.z)
			a._lod = CarLook.lodOf(dx * dx + dz * dz, a === heroA || !!S);
			CarLook.counts[a._lod]++;
			if (a._lod) this._lodInst(m, m.n - 1, a._lod);
			if (ct && (a.kind === 'car' || a.kind === 'moto') && !a.fallen && a.tLift < 0.3 && k > 0.5) nc = this._contactWrite(ct, nc, a);
			if ((a.wing || a.kit) && a.kind === 'car') {                       // peças da tunagem: outras malhas, com os mesmos atributos do carro
				if (a.wing) { const w = M[a.modelId + '#w' + a.wing] || this._wing(a.modelId, a.wing); if (w.n >= w.cap) this._grow(w, w.cap * 2); a._write(w, w.n++); if (k < 1) this._fadeInst(w, w.n - 1, k); if (a._lod) this._lodInst(w, w.n - 1, a._lod); }
				if (a.kit) { const w = M[a.modelId + '#k' + a.kit] || this._kit(a.modelId, a.kit); if (w.n >= w.cap) this._grow(w, w.cap * 2); a._write(w, w.n++); if (k < 1) this._fadeInst(w, w.n - 1, k); if (a._lod) this._lodInst(w, w.n - 1, a._lod); }
			}
		}
		for (const b of this.debris) if (!S) this._writeDebris(b);
		const s = CarArt._sun, d = Config.light.sunDir, dl = Math.hypot(d[0], d[1], d[2]);
		const tint = typeof SpriteMaterial !== 'undefined' ? SpriteMaterial.sharedTint() : null;
		const u = this._u || (this._u = { l: new BABYLON.Vector3(), c: new BABYLON.Color3(), e: new BABYLON.Vector3() });
		if (s) { u.l.set(s.x, s.y, s.z); u.c.set(s.r, s.g, s.b); } else { u.l.set(-d[0] / dl, -d[1] / dl, -d[2] / dl); u.c.set(1, 1, 1); }
		if (S) { u.l.copyFrom(S.l); u.c.copyFrom(S.c); }                       // estúdio: a luz dos refletores, não a do sol
		u.e.copyFrom(cp);
		// Perseguição (câmera baixa atrás do veículo): profundidade de verdade (a "achatada" é para a câmera alta) e a névoa da cena.
		const fp = this._fp || (this._fp = new BABYLON.Vector4(0, 1, 0, 0));
		fp.set(sc.fogStart, sc.fogEnd, chase ? 1 + Atmosphere.low : 0, typeof CompassCamera !== 'undefined' ? CompassCamera.hazeMax : 1);      // (w: o teto da névoa)
		const D = !S && typeof SkyDome !== 'undefined' && SkyDome.mat ? SkyDome : null;       // (o céu da hora; no estúdio, o fixo)
		if (!u.z) { u.z = new BABYLON.Color3(); u.h = new BABYLON.Vector4(); }
		if (D) { u.z.set(D.zen[0], D.zen[1], D.zen[2]); u.h.set(D.hor[0], D.hor[1], D.hor[2], 1); } else u.h.w = 0;
		for (const mt of [this.material, this.materialAir]) {
			mt.setColor3('skyZ', u.z); mt.setVector4('skyH', u.h);
			mt.setVector3('eye', u.e); mt.setVector3('sunL', u.l); mt.setColor3('sunC', u.c); mt.setFloat('squash', mt === this.material && !S && !chase ? this.squash : 0);
			mt.setVector4('fogP', fp); mt.setColor3('fogC', sc.fogColor);
			if (NightLights.tex) { mt.setTexture('lfTex', NightLights.tex); mt.setVector4('lfP', S ? (this._lf0 || (this._lf0 = BABYLON.Vector4.Zero())) : NightLights.P); }
			if (S) mt.setColor3('tint', S.tint); else if (tint) mt.setColor3('tint', tint);
		}
		for (const id in M) {
			const m = M[id], mesh = m.mesh;
			mesh.isVisible = m.n > 0;
			if (!m.n) continue;
			mesh.thinInstanceCount = m.n;
			mesh.thinInstanceBufferUpdated('matrix');
			m.buf.updateDirectly(m.inst, 0, m.n);
		}
	},

	// O quanto o veículo aparece (0..1): a borda do raio da vida (Zones.life) × o nascimento (_born, ao ser reposicionado — Vehicle.teleport:
	// entra em BORN_S s).
	BORN_S: 0.9,
	alphaOf(a, now = performance.now()) {
		const z = Zones.life(a.x, a.z);
		return a._born ? z * Math.min(1, (now - a._born) / (this.BORN_S * 1000)) : z;
	},
	// Grava o esmaecer na instância i de m: 4 × (1 − k) em 1/255 somado à sombra de prédio (ic.x; o shader separa as duas).
	_fadeInst(m, i, k) { m.inst[i * this.STRIDE + 8] += 4 * Math.round((1 - k) * 255); },
	// Grava o LOD na instância i de m: 1024 × lod somado à linha da pintura (ib.z; o shader separa os dois).
	_lodInst(m, i, lod) { m.inst[i * this.STRIDE + 6] += 1024 * lod; },

	// SOMBRA DE CONTATO: debaixo de cada carro e moto perto da câmera, um retângulo de cantos redondos escuro e macio no chão (a luz do
	// céu que não chega debaixo do veículo). A sombra do sol (ShadowBoxBatch) só aparece de um lado e some à noite e na sombra dos
	// prédios; esta fica sempre — com a câmera baixa e perto (perseguição), é o que "assenta" o carro no asfalto. Um desenho só (thin
	// instances), sem textura (o degradê é feito no shader), sem gravar profundidade.
	contactOn: !(typeof location !== 'undefined' && /[?&]contato=0\b/.test(location.search)),
	_contactMesh() {
		if (this._ct) return this._ct;
		const sc = this._scene;
		BABYLON.Effect.ShadersStore.carContactVertexShader = `
			precision highp float;
			attribute vec3 position;
			#include<instancesDeclaration>
			uniform mat4 viewProjection;
			varying vec2 vQ;
			varying vec4 vT;
			void main(void) {
				#include<instancesVertex>
				vQ = position.xz * 2.0;
				// (o quad é plano, y = 0: a coluna do eixo Y da matriz não mexe na posição e leva os PNEUS — CarArt3D._contactWrite)
				vT = vec4(finalWorld[1].x, finalWorld[1].z, max(finalWorld[1].y, 0.01), max(finalWorld[1].w, 0.01));
				gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
			}`;
		BABYLON.Effect.ShadersStore.carContactFragmentShader = `
			precision highp float;
			varying vec2 vQ;
			varying vec4 vT;          // pneus (coordenadas do quad, simétricos): x, z do centro, raios x, z da mancha
			uniform float strength;
			void main(void) {
				// retângulo de cantos redondos (o miolo: metade da largura, 64% do comprimento) com a borda sumindo até a beira do quad
				vec2 q = max(abs(vQ) - vec2(0.5, 0.64), 0.0) / vec2(0.5, 0.36);
				float a = 1.0 - smoothstep(0.0, 1.0, length(q));
				// onde o pneu encosta: a mancha mais escura que "planta" o carro no asfalto
				vec2 t = (abs(vQ) - vT.xy) / vT.zw;
				float tyre = 1.0 - smoothstep(0.35, 1.0, length(t));
				gl_FragColor = vec4(0.0, 0.0, 0.0, max(a * sqrt(a) * strength, tyre * 0.82));
			}`;
		const mt = new BABYLON.ShaderMaterial('carContact', sc, { vertex: 'carContact', fragment: 'carContact' }, { attributes: ['position'], uniforms: ['world', 'viewProjection', 'strength'], needAlphaBlending: true });
		mt.setFloat('strength', 0.58);
		mt.disableDepthWrite = true;
		mt.zOffset = -4;                           // (rente ao asfalto: o deslocamento de profundidade ganha da rua sem levantar o quad)
		mt.backFaceCulling = false;
		mt.checkReadyOnlyOnce = true;
		const mesh = new BABYLON.Mesh('carContact', sc), vd = new BABYLON.VertexData();
		vd.positions = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5]; vd.indices = [0, 2, 1, 0, 3, 2];
		vd.applyToMesh(mesh);
		mesh.material = mt; mesh.renderingGroupId = 1; mesh.alphaIndex = -1000;
		mesh.alwaysSelectAsActiveMesh = true; mesh.isPickable = false; mesh.doNotSyncBoundingInfo = true;
		const cap = 64, mat = new Float32Array(cap * 16);
		mesh.thinInstanceSetBuffer('matrix', mat, 16, false);
		mesh.thinInstanceCount = 0;
		this._ct = { mesh, mat, cap };
		this._scene.onBeforeRenderObservable.add(() => {
			const C = this._ct;
			if (C._n !== C.n) { C._n = C.n; }
			C.mesh.isVisible = C.n > 0;
			if (C.n) { C.mesh.thinInstanceCount = C.n; C.mesh.thinInstanceBufferUpdated('matrix'); }
		});
		return this._ct;
	},
	_contactWrite(C, n, a) {
		if (n >= C.cap) {
			const cap = C.cap * 2, mat = new Float32Array(cap * 16); mat.set(C.mat);
			C.mat = mat; C.cap = cap; C.mesh.thinInstanceSetBuffer('matrix', mat, 16, false);
		}
		const moto = a.kind === 'moto', sx = moto ? Math.max(1.1, a.hw * 2.8) : a.hw * 2 * 1.5, sz = a.hl * 2 * (moto ? 1.2 : 1.24);
		const s = Math.sin(a.heading), c = Math.cos(a.heading), M = C.mat, o = n * 16;
		M[o] = c * sx; M[o + 1] = 0; M[o + 2] = -s * sx; M[o + 3] = 0;
		// coluna do eixo Y (o quad é plano: não mexe na posição): os pneus nas coordenadas do quad — centro x, raio x, centro z, raio z
		const T = a.tire, tx = T ? T.x / (sx / 2) : 0, tz = T ? T.z / (sz / 2) : 0.5;
		M[o + 4] = moto ? 0 : tx; M[o + 5] = T ? (T.wid * 0.62) / (sx / 2) : 0.1; M[o + 6] = tz; M[o + 7] = T ? (a.R * 0.75) / (sz / 2) : 0.1;
		M[o + 8] = s * sz; M[o + 9] = 0; M[o + 10] = c * sz; M[o + 11] = 0;
		M[o + 12] = a.x; M[o + 13] = a.y - 1.5 + 0.045 + (typeof Relief !== 'undefined' ? Relief.at(a.x, a.z) + Relief.liftSmooth(a, a.x, a.z) : 0); M[o + 14] = a.z; M[o + 15] = 1;
		C.n = n + 1;
		return n + 1;
	},

	// DESTROÇOS (CarParts): a peça que caiu é a MESMA malha do modelo, numa instância a mais em que só ela aparece (ib.w = −(k+1)),
	// centrada no pivô — sem malha nova e sem desenho a mais. b = { model, k, variant, x, y, z, q: [x, y, z, w] (giro), s (escala), fade }.
	debris: [],
	_writeDebris(b) {
		const m = this._part(b.model, b.k + 7) || this._models[b.model] || this._model(b.model);
		if (m.n >= m.cap) this._grow(m, m.cap * 2);
		const i = m.n++, M = m.mat, o = i * 16, [qx, qy, qz, qw] = b.q, k = b.s * (b.fade === undefined ? 1 : b.fade);
		M[o] = (1 - 2 * (qy * qy + qz * qz)) * k; M[o + 1] = 2 * (qx * qy + qz * qw) * k; M[o + 2] = 2 * (qx * qz - qy * qw) * k; M[o + 3] = 0;
		M[o + 4] = 2 * (qx * qy - qz * qw) * k; M[o + 5] = (1 - 2 * (qx * qx + qz * qz)) * k; M[o + 6] = 2 * (qy * qz + qx * qw) * k; M[o + 7] = 0;
		M[o + 8] = 2 * (qx * qz + qy * qw) * k; M[o + 9] = 2 * (qy * qz - qx * qw) * k; M[o + 10] = (1 - 2 * (qx * qx + qy * qy)) * k; M[o + 11] = 0;
		M[o + 12] = b.x; M[o + 13] = b.y; M[o + 14] = b.z; M[o + 15] = 1;
		const A = m.inst, q = i * this.STRIDE;
		for (let j = 0; j < this.STRIDE; j++) A[q + j] = 0;
		A[q + 6] = b.variant; A[q + 7] = -(b.k + 1); A[q + 8] = b.shade === undefined ? 1 : b.shade;
		if (b.off) { A[q + 12] = b.off[0]; A[q + 13] = b.off[1]; A[q + 14] = b.off[2]; }
		if (b.dent) { A[q + 20] = b.dent; A[q + 21] = b.dent; }
	},

	// Quantos carros 3D estão na tela agora e em quantas chamadas de desenho (DevMode / medições).
	count() { let n = 0, calls = 0; for (const id in this._models) { const m = this._models[id]; if (m.n) { n += m.n; calls++; } } return { cars: n, calls, live: this.live.size, models: Object.keys(this._models).length }; },
};

// ----------------------------------------------------------------------------
// Car3DActor — UM carro 3D (uma instância da malha do modelo). Guarda o estado da suspensão e das rodas; a matriz e os atributos
// são escritos uma vez por quadro (CarArt3D.flush), só se o carro estiver perto da câmera.
// ----------------------------------------------------------------------------
class Car3DActor {
	constructor(modelId, variant, scale = 1) {
		const D = CarArt3D._defs[modelId];
		this.modelId = modelId;
		this.kind = D.kind || 'car';                 // 'car' | 'moto' | 'boat' | 'heli' (ver o topo)
		this.variant = variant;
		this.scale = scale;
		this.k = CarArt3D.K * scale;
		this.dent = 0;
		this.keyed = false;                          // riscado à chave (Vehicle.keyed)
		this.shade = 1;
		this._shadeTimer = Math.random() * 0.3;
		this.x = 0; this.z = 0; this.y = 1.5; this.heading = 0;
		this.visible = true;
		this._placed = false;                        // só aparece quando recebe a 1ª posição
		this.rotates = true;                         // (CarLights/CarDoors: a frente desenhada é a do heading exato)
		// rodas (m, já na escala): para as marcas de pneu e os tiros no pneu (Vehicle.wheelWorld) — o par simétrico mais próximo
		const W = D.wheels, f = W.find((w) => w[3]), r = W.find((w) => !w[3]);
		this.R = (D.R || 0.3) * this.k;
		this.tire = f ? { z: ((f[2] - (r ? r[2] : -f[2])) / 2) * this.k, x: Math.abs(f[0]) * this.k, len: this.R * 2, wid: (D.tw || 0.2) * this.k } : null;
		this.hl = D.len / 2 * this.k; this.hw = D.wid / 2 * this.k;
		// a folga de cada caixa de roda (CarArt3D.wellOf, na escala): o batente da suspensão (_drop)
		const WL = this.kind === 'car' && CarArt3D.wellOf(modelId);
		this.well = WL ? WL.map((w) => ({ x: w.x * this.k, z: w.z * this.k, c: Math.max(0, w.c - 0.01) * this.k })) : null;
		// where the model's lamps are (CarLights puts its glows there): height above the road, half spacing, front / rear offsets
		this.lampGeom = this.kind === 'moto' ? { y: D.h * this.k * 0.72, roof: D.h * this.k, x: 0.04 * this.k, zF: this.hl * 0.88, zR: -this.hl * 0.92 }
			: this.kind === 'boat' ? { y: D.h * this.k * 0.6, roof: D.h * this.k, x: this.hw * 0.5, zF: this.hl * 0.9, zR: -this.hl * 0.95 }
			: { y: D.h * this.k * 0.42, roof: D.h * this.k, x: this.hw * 0.68, zF: this.hl * 0.96, zR: -this.hl * 0.96 };
		// ... e, no carro e na moto, a lente DE VERDADE de cada modelo (CarArt3D.lampsOf): o farol e a lanterna têm cada um a sua altura,
		// o seu afastamento e a sua ponta (yR/xR = as da lanterna; xo = a borda de fora do farol, onde fica a seta)
		const LM = (this.kind === 'car' || this.kind === 'moto') && CarArt3D.lampsOf(modelId), Gk = this.lampGeom, k = this.k;
		Gk.yR = Gk.y; Gk.xR = Gk.x; Gk.xo = Gk.x + 0.3 * k; Gk.hH = 0.14 * k; Gk.hT = 0.14 * k; Gk.zFm = Gk.zF; Gk.zRm = Gk.zR;
		if (LM && LM.head) { Gk.x = LM.head.x * k; Gk.y = LM.head.y * k; Gk.zF = LM.head.z * k; Gk.zFm = (LM.head.zm !== undefined ? LM.head.zm : LM.head.z) * k; Gk.xo = LM.head.xo * k; Gk.hH = Math.max(0.06, LM.head.h) * k; }
		if (LM && LM.tail) { Gk.xR = LM.tail.x * k; Gk.yR = LM.tail.y * k; Gk.zR = LM.tail.z * k; Gk.zRm = LM.tail.zm * k; Gk.hT = Math.max(0.06, LM.tail.h) * k; }
		else if (LM && LM.head) { Gk.xR = Gk.x; Gk.yR = Gk.y; }
		Gk.real = !!(LM && LM.head);
		// the tailpipe's mouth (CarLights puts the exhaust smoke there; m from the centre: x = right, y = above the road, z = forward):
		// a car's under the rear bumper on the left; a motorbike's beside the rear wheel on the right, a little higher
		const G = this.lampGeom, R = this.R;
		if (this.kind === 'moto') { G.ex = this.hw * 0.42; G.ey = R * 1.15; G.ez = -this.hl * 0.8; }
		else if (this.kind === 'car') { G.ex = -this.hw * 0.55; G.ey = Math.min(0.42, R * 0.95); G.ez = -this.hl * 1.0; }
		// moto: o ponto do banco (m no jogo, a partir do centro: z = frente, y = altura) — o RiderActor põe o piloto ali
		this.seat = D.seat ? { z: D.seat[0] * this.k, y: D.seat[1] * this.k } : null;
		// inclinação do veículo inteiro (moto, barco, helicóptero): bank = deita para a direita (+), tilt = nariz para baixo (+)
		this.bank = 0; this._vb = 0; this.lean = 0; this.tilt = 0; this._vt = 0; this.fallen = false;
		this.waveOn = false; this.waveBank = 0; this.waveTilt = 0;          // (barco boiando no mar 3D: os ângulos do corpo físico — Boat.syncVisual)
		// capotamento (Vehicle.rollover): o carro INTEIRO gira em volta do meio da altura dele — tRoll em volta do comprimento (+ = teto
		// para a esquerda), tPitch em volta da largura (+ = nariz para baixo) — e sobe tLift m (no ar)
		this.tRoll = 0; this.tPitch = 0; this.tLift = 0;
		this.rotorA = 0; this.rotorB = 0;            // (helicóptero: ângulos dos rotores, postos pelo HeliVisual)
		this._t = Math.random() * 10;
		// estado da suspensão (rad / m) e das rodas
		this.steer = 0; this.spin = 0;
		this.pitch = 0; this._vp = 0; this.roll = 0; this._vr = 0; this.yaw = 0; this._vy = 0; this.heave = 0; this._vh = 0;
		this._bumpT = 0.3 + Math.random();
		this._px = null; this._pz = 0;
		// luzes (CarLights.setLamps) e pneus furados
		this.lamps = { head: 0, tail: 0, bits: 0 };
		this.wing = 0;                               // aerofólio da tunagem (0 = nenhum; CarArt3D._wing)
		this.kit = 0;                                // bodykit da tunagem (0 = de fábrica; CarArt3D._kit)
		this.lower = 0;                              // rebaixamento da suspensão (m)
		this.flatBits = 0;
		this.glassBits = 0;
		// PEÇAS (CarParts): o quanto cada uma abriu (rad), o amassado por região, as que caíram (bits) e os faróis/lanternas quebrados
		this.pa = [0, 0, 0, 0];                     // portas: diant. esq., diant. dir., tras. esq., tras. dir.
		this.pb = [0, 0, 0, 0];                     // capô, porta-malas/tampa/portas de trás, para-choque dianteiro e traseiro (pendendo)
		this.pc = [0, 0, 0, 0];                     // amassado: frente, traseira, esquerda, direita (0..1)
		this.gone = 0;                              // bit k = a peça 7 + k caiu
		this.lampBits = 0;                          // 32768 farol esq., 65536 dir., 131072 lanterna esq., 262144 dir.
		this.occ = 0;                               // quem vai dentro (a silhueta no vidro): 524288 motorista, 1048576 passageiro
		this.focus = false;                         // FOCO (Game._carFocus: o carro que o jogador está para roubar): quem vai dentro aparece nítido
		this.seed = (CarArt3D._seq = (CarArt3D._seq || 0) + 1) * 5 & 3;     // sorteio de pele, cabelo e roupa de quem vai sentado (junto da linha da pintura; sem Math.random: não mexe na sequência dos testes)
		this.occX = 0;
		this.sagH = 0; this.sagR = 0; this._wT = 0;  // PESO de quem vai dentro (setOccupants/weigh): a carroceria assenta mais baixa e pende para o lado
		CarArt3D.live.add(this);
	}

	// Onde está AGORA o ponto (x, y, z) da carroceria (m na escala, a partir do centro no chão: x = direita, z = frente), com ela
	// balançando na suspensão — a MESMA conta do shader (mergulho, rolagem, guinada, sobe e desce): o brilho das lâmpadas acompanha
	// a frente que mergulha na freada. Escreve em o (x, y, z) e devolve o.
	bodyPoint(x, y, z, o) {
		if (this.kind !== 'car' || this.tRoll || this.tPitch || this.tLift) { o.x = x; o.y = y; o.z = z; return o; }
		const R = this.R;
		let px = x, py = y - R, pz = z, c = Math.cos(this.pitch), s = Math.sin(this.pitch), t;
		t = py * c - pz * s; pz = pz * c + py * s; py = t;                          // rx (mergulho)
		c = Math.cos(this.roll); s = Math.sin(this.roll);
		t = px * c - py * s; py = px * s + py * c; px = t;                          // rz (rolagem)
		c = Math.cos(this.yaw); s = Math.sin(this.yaw);
		t = px * c + pz * s; pz = pz * c - px * s; px = t;                          // ry (guinada)
		o.x = px; o.y = py + R + this._drop(); o.z = pz;
		return o;
	}

	// Quanto a carroceria sobe/desce no eixo (m): o balanço (heave) menos o rebaixamento, com o BATENTE da suspensão — o mergulho da
	// freada, a rolagem da curva e o rebaixamento somados não descem nenhuma caixa de roda além da folga dela (o para-lama não entra
	// no pneu): a carroceria para no batente e sobe o que passou. (A mesma conta do shader: y −= z·sen(mergulho), y += x·sen(rolagem).)
	_drop() {
		const h = this.heave - this.lower, W = this.well;
		if (!W) return h;
		const sp = Math.sin(this.pitch), sr = Math.sin(this.roll);
		let up = 0;
		for (const w of W) up = Math.max(up, -w.c - (h - w.z * sp + w.x * sr));
		return h + up;
	}

	setPosition(x, z) { this.x = x; this.z = z; this._placed = true; }
	setHeading(h) { this.heading = h; }
	setY(y) { this.y = y; }
	setVariant(v) { this.variant = v; }
	setDamage(d) { this.dent = Math.max(0, Math.min(3, d | 0)); }
	setVisible(v) { this.visible = !!v; }
	// Moto: '<id>_caida' = o mesmo modelo deitado de lado (piloto arremessado; Vehicle._bikeLook, MotoTaxi).
	setModel(id) { this.fallen = /_caida$/.test(String(id)); }
	// Moto: inclinação na curva (RiderActor.setLean, já suavizada): −1..+1, + = curva para a direita — a moto deita para dentro.
	// direct: com piloto, deita ESSE ângulo na hora (o piloto tem o mesmo: corpo e moto juntos); sem (descanso), pela mola.
	setLean(v, direct = false) {
		this.lean = +v || 0;
		this._direct = !!direct && this.kind === 'moto';
		if (this._direct && !this.fallen) { this.bank = this.lean * 0.5; this._vb = 0; }
	}

	// Luzes (CarLights, a cada quadro, só para os carros perto): head/tail = 0..1 (lanterna 1 = freio), sigL/sigR = seta piscando
	// AGORA (já com o pisca), siren = 0 desligado | 1 fase azul | 2 fase vermelha, reverse = luz de ré.
	setLamps(head, tail, sigL, sigR, siren = 0, reverse = false) {
		const L = this.lamps;
		L.head = head; L.tail = tail;
		L.bits = (sigL ? 1 : 0) + (sigR ? 2 : 0) + (reverse ? 4 : 0) + (siren === 1 ? 8 : siren === 2 ? 16 : 0);
	}

	// Quem vai sentado (CarLights, a cada quadro, só os carros perto): a silhueta do motorista e a do passageiro atrás do vidro.
	// Cada um PESA: o carro assenta ~1 cm por pessoa e pende para o lado dela (motorista à esquerda); quem entra ou sai sem passar por
	// weigh (o passageiro que desce, o motorista arrancado) ainda dá o seu tranco na mola.
	setOccupants(driver, passenger) {
		this.occX = driver || passenger ? (this.focus ? 2097152 : 0) + 4194304 * (this.seed & 3) : 0;      // (o foco e o sorteio das roupas: o shader)
		const occ = (driver ? 524288 : 0) + (passenger ? 1048576 : 0);
		if (occ === this.occ && this._occSeen) return;
		const dD = (driver ? 1 : 0) - (this.occ & 524288 ? 1 : 0), dP = (passenger ? 1 : 0) - (this.occ & 1048576 ? 1 : 0);
		this.occ = occ;
		this.sagH = -(driver ? 0.012 : 0) - (passenger ? 0.011 : 0);
		this.sagR = (driver ? 0.007 : 0) - (passenger ? 0.0065 : 0);
		if (!this._occSeen) { this._occSeen = true; this.heave = this.sagH; this.roll = this.sagR; return; }      // (chegou perto já ocupado: sem tranco)
		if (performance.now() - this._wT > 3000) { if (dD) this.weigh(-1, dD * 0.7); if (dP) this.weigh(1, dP * 0.7); }
	}
	// Pneu i ESTOUROU (tiro): o canto cai de uma vez e o carro inteiro dá um tranco para aquele lado antes de assentar no aro
	// (o aro baixa pelo bit de pneu furado; o tranco é a mola — 0 diant. esq., 1 diant. dir., 2 tras. esq., 3 tras. dir.).
	jolt(i) {
		if (this.kind !== 'car') return;
		const left = i % 2 === 0, front = i < 2;
		this._vh -= 0.55; this._vr += left ? 0.75 : -0.75; this._vp += front ? 0.45 : -0.45;
	}
	// Alguém senta (m > 0) ou levanta (m < 0) do lado side (−1 esquerda/motorista, +1 direita): o tranco na suspensão — a carroceria
	// afunda de uma vez daquele lado e volta balançando até assentar no peso novo (Game._enterCar no `sitin`, _climbOut no `sitout`).
	weigh(side, m = 1) {
		if (this.kind !== 'car') return;
		this._vh -= 0.7 * m; this._vr -= side * 0.36 * m; this._vp += 0.05 * m;      // (banco da frente: o nariz desce um tico)
		this._wT = performance.now();
	}
	// A porta do lado side BATEU fechando (CarDoors, k 0..1 a força): a carroceria leva o tranco — encolhe um tico e balança para lá.
	slam(side, k = 1) {
		if (this.kind !== 'car') return;
		this._vh -= 0.12 * k; this._vr += side * 0.3 * k;
	}

	// Pneus furados (Vehicle.flat: [diant. esq., diant. dir., tras. esq., tras. dir.]): o aro desce e aquele canto afunda.
	// Vidros quebrados por tiro (Vehicle.glass: bit i = vidro i — ver o shader): estilhaçados, o interior escuro aparece.
	setGlass(mask) { this.glassBits = (mask | 0) * 512; }
	setFlat(F) { this.flatBits = F ? (F[0] ? 32 : 0) + (F[1] ? 64 : 0) + (F[2] ? 128 : 0) + (F[3] ? 256 : 0) : 0; this._flat = F; }

	// Física visual (Vehicle._bodyMotion, a cada quadro): aF/aL = aceleração à frente / para a direita (m/s²), steer = volante
	// (-1..1, + = direita), yr = giro do chassi (rad/s). As rodas da frente viram até ~27° e rolam pela distância percorrida; a
	// carroceria segue molas amortecidas (pouco: passa do ponto e assenta) — freada mergulha o nariz, arrancada senta a traseira,
	// curva inclina para fora e "atrasa" a carroceria um pouco; em velocidade, buracos e emendas do asfalto dão trancos.
	animate(dt, aF, aL, steer, yr = null) {
		if (dt <= 0) return;
		if (this.kind !== 'car') { this._animated = true; return this._animateOther(dt, aF, aL, steer); }
		// LONGE (LOD 2, render/CarLook.js): suspensão e rodas a cada 3 quadros, com o tempo somado — ninguém vê o balanço a 80 m
		if (this._lod === 2) {
			this._accDt = (this._accDt || 0) + dt;
			if ((this._skip = (this._skip || 0) + 1) < 3) return;
			dt = this._accDt; this._accDt = 0; this._skip = 0;
		} else this._accDt = this._skip = 0;
		const lim = (v, m) => Math.max(-m, Math.min(m, v));
		this.steer += (lim(steer || 0, 1) * 0.47 - this.steer) * Math.min(1, dt * 10);
		// rodas: rolam pela distância andada ao longo da frente (teleporte = ignora); o giro por quadro tem teto para não "andar para
		// trás" com o efeito estroboscópico em alta velocidade
		if (this._px !== null) {
			let d = (this.x - this._px) * Math.sin(this.heading) + (this.z - this._pz) * Math.cos(this.heading);
			if (Math.abs(d) > 4) d = 0;
			this._speed = d / dt;
			const da = lim(d / this.R, 0.42);
			this.spin = (this.spin + da) % (Math.PI * 2);
		}
		this._px = this.x; this._pz = this.z;
		const sp = Math.abs(this._speed || 0), h = Math.min(dt, 1 / 30);
		// pneus furados: o canto do pneu baixa (arfagem/rolagem fixas) e o carro "sabonta" de leve andando
		const F = this._flat;
		let fp = 0, fr = 0;
		if (F) { fp = ((F[2] + F[3]) - (F[0] + F[1])) * 0.012; fr = ((F[0] + F[2]) - (F[1] + F[3])) * 0.018; }
		const ck = this.comK || 1;                                     // centro de massa mais alto (van, SUV): mergulha e rola mais (CarDynamics)
		const tp = lim(-aF * 0.0042 * ck, 0.05 * ck) + fp;             // freando (aF < 0) o nariz desce
		const tr = lim(aL * 0.0068 * ck, 0.07 * ck) + fr + this.sagR;              // curva para a direita (aL > 0): teto vai para a esquerda (fora)
		const ty = yr === null ? 0 : lim(-yr * 0.022, 0.045);          // a carroceria gira um pouco atrasada em relação ao chassi
		this._vp += (150 * (tp - this.pitch) - 9 * this._vp) * h; this.pitch += this._vp * h;
		this._vr += (120 * (tr - this.roll) - 6.5 * this._vr) * h; this.roll += this._vr * h;
		this._vy += (90 * (ty - this.yaw) - 7 * this._vy) * h; this.yaw += this._vy * h;
		// trancos do asfalto: andando, de tempos em tempos a carroceria leva um tranco vertical (e um pouco na arfagem/rolagem)
		this._bumpT -= dt * Math.min(1, sp / 12);
		if (this._bumpT <= 0) {
			this._bumpT = 0.4 + Math.random() * 1.6;
			if (sp > 3) {
				const k = Math.min(1, sp / 25);
				this._vh += (Math.random() < 0.5 ? -1 : 1) * (0.25 + 0.35 * Math.random()) * k;
				this._vp += (Math.random() - 0.5) * 0.5 * k; this._vr += (Math.random() - 0.5) * 0.35 * k;
			}
		}
		this._vh += (-260 * (this.heave - this.sagH) - 13 * this._vh) * h; this.heave += this._vh * h;
	}

	// Moto e barco: rodas (moto) e o veículo inteiro inclinando por molas. Moto: deita para dentro da curva (setLean) e mergulha na
	// freada; caída, fica de lado. Barco: empina com a aceleração e a velocidade (planando), inclina para dentro da curva e balança.
	_animateOther(dt, aF, aL, steer) {
		const lim = (v, m) => Math.max(-m, Math.min(m, v)), h = Math.min(dt, 1 / 30);
		this._t += dt;
		if (this.kind === 'moto') {
			this.steer += (lim(steer || 0, 1) * 0.35 - this.steer) * Math.min(1, dt * 10);
			if (this._px !== null) {
				let d = (this.x - this._px) * Math.sin(this.heading) + (this.z - this._pz) * Math.cos(this.heading);
				if (Math.abs(d) > 4) d = 0;
				this._speed = d / dt;
				this.spin = (this.spin + lim(d / this.R, 0.42)) % (Math.PI * 2);
			}
		} else if (this._px !== null) this._speed = Math.hypot(this.x - this._px, this.z - this._pz) / dt;
		this._px = this.x; this._pz = this.z;
		const sp = Math.abs(this._speed || 0);
		let tb, tt;
		if (this.kind === 'moto') { tb = this.fallen ? 1.42 : this.lean * 0.5; tt = this.fallen ? 0 : lim(-aF * 0.004, 0.05); }
		else if (this.waveOn) { tb = lim(aL * 0.008, 0.14); tt = -Math.min(0.09, sp * 0.004) - lim(aF * 0.006, 0.05); }      // (barco boiando no mar 3D: o balanço é o do corpo — waveBank/waveTilt)
		else { tb = lim(aL * 0.008, 0.14) + Math.sin(this._t * 1.7) * 0.012; tt = -Math.min(0.09, sp * 0.004) - lim(aF * 0.006, 0.05) + Math.sin(this._t * 1.3 + 1) * 0.01; }
		if (this.kind === 'moto' && this._direct && !this.fallen) { this.bank = tb; this._vb = 0; }      // (com piloto: o ângulo dele, sem mola)
		else { this._vb += (110 * (tb - this.bank) - 14 * this._vb) * h; this.bank += this._vb * h; }
		this._vt += (120 * (tt - this.tilt) - 12 * this._vt) * h; this.tilt += this._vt * h;
	}
	// Helicóptero (HeliVisual): inclinação do voo e ângulos dos rotores, direto.
	setFlight(tilt, bank, rotorA, rotorB) { this.tilt = tilt; this.bank = bank; this.rotorA = rotorA; this.rotorB = rotorB; }

	// Escurece na sombra de um prédio (suave, a ~4 consultas/s) — como o CarActor.
	update(dt) {
		// (motos de enfeite — mototáxi, pontos de moto — não chamam animate: a moto deita/cai mesmo assim)
		if (this.kind === 'moto' && !this._animated && dt > 0) this._animateOther(dt, 0, 0, 0);
		this._animated = false;
		this._shadeTimer -= dt;
		if (this._shadeTimer <= 0) {
			this._shadeTimer = 0.25;
			this._shadeTarget = typeof MapGeo !== 'undefined' && MapGeo.inShadow(this.x, this.z) ? 0.66 : 1;
		}
		if (this._shadeTarget === undefined || Math.abs(this._shadeTarget - this.shade) < 0.004) return;
		this.shade += (this._shadeTarget - this.shade) * Math.min(1, dt * 9);
	}

	// Escreve a instância `i` do modelo m: matriz (posição, rumo, escala; a base no chão = y − 1,5 — o y é o do sprite antigo) e os
	// atributos ia/ib/ic/dm (ver o shader), no mesmo deslocamento das matrizes (16 floats por instância nos dois buffers).
	_write(m, i) {
		if (this.kind !== 'car') return this._writeOther(m, i);
		const s = Math.sin(this.heading), c = Math.cos(this.heading), k = this.k, M = m.mat, o = i * 16;
		if (this.tRoll || this.tPitch || this.tLift) this._writeTumble(M, o, m.dims);
		else if (typeof Relief !== 'undefined' && Relief.on && !this.studio) this._writeSlope(M, o, s, c, k);
		else {
			M[o] = c * k; M[o + 1] = 0; M[o + 2] = -s * k; M[o + 3] = 0;
			M[o + 4] = 0; M[o + 5] = k; M[o + 6] = 0; M[o + 7] = 0;
			M[o + 8] = s * k; M[o + 9] = 0; M[o + 10] = c * k; M[o + 11] = 0;
			M[o + 12] = this.x; M[o + 13] = this.y - 1.5; M[o + 14] = this.z; M[o + 15] = 1;
		}
		const A = m.inst, L = this.lamps, q = i * CarArt3D.STRIDE, PA = this.pa, PB = this.pb, PC = this.pc;
		A[q] = this.spin; A[q + 1] = this.steer; A[q + 2] = this.pitch; A[q + 3] = this.roll;                       // ia
		A[q + 4] = this._drop() / k; A[q + 5] = this.yaw; A[q + 6] = this.variant; A[q + 7] = this.dent + 4 * this.gone + (this.keyed ? 0.5 : 0);    // ib
		A[q + 8] = this.shade; A[q + 9] = L.head; A[q + 10] = L.tail; A[q + 11] = L.bits + this.flatBits + this.glassBits + this.lampBits + this.occ + this.occX;      // ic
		A[q + 12] = PA[0]; A[q + 13] = PA[1]; A[q + 14] = PA[2]; A[q + 15] = PA[3];                                 // pa
		A[q + 16] = PB[0]; A[q + 17] = PB[1]; A[q + 18] = PB[2]; A[q + 19] = PB[3];                                 // pb
		A[q + 20] = PC[0]; A[q + 21] = PC[1]; A[q + 22] = PC[2]; A[q + 23] = PC[3];                                 // pc
	}

	// RELEVO (map/Relief.js): o carro em cima do CHÃO DE VERDADE (Relief.floor: o terreno + o que a malha de chão tem a mais — o asfalto,
	// a calçada, o meio-fio) DEBAIXO DE CADA RODA, deitado na encosta. O plano pelas 4 rodas: a inclinação ao longo dele pelo eixo mais
	// alto de cada ponta, a de lado pelo lado mais alto, e a altura tal que nenhuma roda fica abaixo do chão (uma roda no meio-fio ergue
	// aquele canto, sem o pneu entrar na guia). Suavizado por roda (sobe o meio-fio sem tranco). Base ortonormal: direita, cima, frente
	// (linhas da matriz, × k).
	_writeSlope(M, o, s, c, k) {
		const x = this.x, z = this.z, R = Relief, T = this.tire, hl = T ? Math.max(0.6, T.z) : Math.max(1, this.hl * 0.8), hw = T ? Math.max(0.4, T.x) : Math.max(0.6, this.hw * 0.9);
		const g = this._gw || (this._gw = [NaN, NaN, NaN, NaN]);
		for (let i = 0; i < 4; i++) {                                                                      // FE, FD, TE, TD
			const u = i < 2 ? hl : -hl, v = i % 2 ? hw : -hw, h = R.floor(x + s * u + c * v, z + c * u - s * v);
			g[i] = Number.isNaN(g[i]) || Math.abs(h - g[i]) > 1 ? h : g[i] + (h - g[i]) * 0.3;
		}
		const gf = (Math.max(g[0], g[1]) - Math.max(g[2], g[3])) / (2 * hl), gr = (Math.max(g[1], g[3]) - Math.max(g[0], g[2])) / (2 * hw);
		let base = -1e9;
		for (let i = 0; i < 4; i++) base = Math.max(base, g[i] - gf * (i < 2 ? hl : -hl) - gr * (i % 2 ? hw : -hw));
		let fx = s, fy = gf, fz = c, l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;               // frente
		let rx = c, ry = gr, rz = -s;                                                                      // direita (antes de ortogonalizar)
		let ux = fy * rz - fz * ry, uy = fz * rx - fx * rz, uz = fx * ry - fy * rx;                         // cima = frente × direita
		l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
		rx = uy * fz - uz * fy; ry = uz * fx - ux * fz; rz = ux * fy - uy * fx;                             // direita = cima × frente
		M[o] = rx * k; M[o + 1] = ry * k; M[o + 2] = rz * k; M[o + 3] = 0;
		M[o + 4] = ux * k; M[o + 5] = uy * k; M[o + 6] = uz * k; M[o + 7] = 0;
		M[o + 8] = fx * k; M[o + 9] = fy * k; M[o + 10] = fz * k; M[o + 11] = 0;
		M[o + 12] = x; M[o + 13] = this.y - 1.5 + base; M[o + 14] = z; M[o + 15] = 1;
	}

	// Carro capotando: Rx(tPitch) → Rz(tRoll) → Ry(rumo), em volta do ponto no meio da altura do modelo (dims[1] = altura, sem a escala),
	// erguido tLift m.
	_writeTumble(M, o, d) {
		const k = this.k, h = this.heading, b = this.tRoll, t = this.tPitch;
		const ch = Math.cos(h), sh = Math.sin(h), cb = Math.cos(b), sb = Math.sin(b), ct = Math.cos(t), st = Math.sin(t);
		const img = (x, y, z, out) => {
			const y1 = y * ct - z * st, z1 = y * st + z * ct;
			const x2 = x * cb - y1 * sb, y2 = x * sb + y1 * cb;
			M[out] = (x2 * ch + z1 * sh) * k; M[out + 1] = y2 * k; M[out + 2] = (-x2 * sh + z1 * ch) * k; M[out + 3] = 0;
		};
		img(1, 0, 0, o); img(0, 1, 0, o + 4); img(0, 0, 1, o + 8);
		const hc = (d ? d[1] : 1.4) * 0.5;                                    // (pivô: meia altura, no espaço do modelo)
		M[o + 12] = this.x - M[o + 4] * hc; M[o + 13] = this.y - 1.5 + this.tLift + hc * k - M[o + 5] * hc + (typeof Relief !== 'undefined' ? Relief.at(this.x, this.z) + Relief.liftSmooth(this, this.x, this.z) : 0); M[o + 14] = this.z - M[o + 6] * hc; M[o + 15] = 1;
	}

	// Moto, barco, helicóptero: o veículo INTEIRO gira (rumo, deitar, empinar) em volta da origem do modelo — o chão sob o centro
	// (moto: a linha das rodas; barco: a linha d'água) — e o y do sprite antigo vira a base (barco: −0,8; o resto: −1,5).
	_writeOther(m, i) {
		const k = this.k, M = m.mat, o = i * 16, h = this.heading, b = this.bank + (this.waveOn ? this.waveBank : 0), t = this.tilt + (this.waveOn ? this.waveTilt : 0);
		const ch = Math.cos(h), sh = Math.sin(h), cb = Math.cos(b), sb = Math.sin(b), ct = Math.cos(t), st = Math.sin(t);
		// imagem de um eixo local: Rx(tilt) → Rz(bank) → Ry(rumo)
		const img = (x, y, z, out) => {
			const y1 = y * ct - z * st, z1 = y * st + z * ct;
			const x2 = x * cb + y1 * sb, y2 = -x * sb + y1 * cb;
			M[out] = (x2 * ch + z1 * sh) * k; M[out + 1] = y2 * k; M[out + 2] = (-x2 * sh + z1 * ch) * k; M[out + 3] = 0;
		};
		img(1, 0, 0, o); img(0, 1, 0, o + 4); img(0, 0, 1, o + 8);
		M[o + 12] = this.x; M[o + 13] = this.y - (this.kind === 'boat' ? 0.8 : 1.5) + (this.fallen ? 0.06 : 0) + (this.kind === 'moto' && typeof Relief !== 'undefined' ? Relief.at(this.x, this.z) + Relief.liftSmooth(this, this.x, this.z) : 0); M[o + 14] = this.z; M[o + 15] = 1;
		const A = m.inst, L = this.lamps, air = this.kind === 'heli', q = i * CarArt3D.STRIDE;
		A[q] = air ? this.rotorA : this.spin; A[q + 1] = air ? this.rotorB : this.steer; A[q + 2] = 0; A[q + 3] = 0;    // ia
		A[q + 4] = 0; A[q + 5] = 0; A[q + 6] = this.variant; A[q + 7] = this.dent + (this.keyed ? 0.5 : 0);                // ib
		A[q + 8] = this.shade; A[q + 9] = this.fallen ? 0 : L.head; A[q + 10] = this.fallen ? 0 : L.tail; A[q + 11] = L.bits + this.flatBits;      // ic
		for (let j = 12; j < 24; j++) A[q + j] = 0;                                                                   // pa, pb, pc
	}

	dispose() {
		if (this._disposed) return;
		this._disposed = true;
		CarArt3D.live.delete(this);
	}
}

if (CarArt3D.available()) CarArt3D.load();          // descomprime já durante a carga da página / menu
