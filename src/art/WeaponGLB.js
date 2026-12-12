// ============================================================================
// WeaponGLB — as ARMAS NA MÃO em GLB (assets/props/armas/*.glb: pistola, pistola com silenciador, SMG, faca e cassetete). Entram no
// lugar dos pontos do gerador (as armas de folha / primitivas): o mesmo objeto na mão, com a MESMA matriz do gerador (P.B), só que em
// triângulos com a textura do modelo. Usado por Char3DActor._prop (art/Char3D.js) — o jogador (HeroGLB) e os NPCs.
//   • Espaço do objeto (o do gerador): empunhadura na origem, cano em +y, alto em +z, +x à direita de quem empunha (destro). Cada
//     modelo é girado/escalado/deslocado para ele: `y` e `z` = onde ficam o cano (ponta) e o alto no GLB, `grip` = o ponto do GLB
//     onde a palma segura, `s` = unidades do gerador por unidade do GLB (1 unidade ≈ 2 cm).
//   • O mesmo caminho do gerador: p → matriz do osso (B) → (x, z, y) × unit → mundo (Char3D, vertex shader `weaponGlb`).
//   • Sem o arquivo (rede, file://) ou com ?armas3d=0: os pontos de antes.
// MUZZLE/SUPPORT: a boca do cano e a mão de apoio no espaço do objeto, iguais aos do gerador (tools/asset_baker/generator/NpcGenChar.js).
// ============================================================================

const WeaponGLB = {
	URLS: {
		pistol: './assets/props/armas/pistola.glb', pistol_sil: './assets/props/armas/pistola-silenciador.glb', smg: './assets/props/armas/smg.glb',
		knife: './assets/props/armas/faca.glb', baton: './assets/props/armas/cassetete.glb',
	},
	SPEC: {
		pistol: { grip: [0.335, 0.25, 0], s: 13.3, y: [-1, 0, 0], z: [0, 1, 0] },
		pistol_sil: { grip: [0.40, 0.168, 0], s: 21.8, y: [-1, 0, 0], z: [0, 1, 0] },
		smg: { grip: [0.102, 0.19, 0], s: 34, y: [-1, 0, 0], z: [0, 1, 0] },
		knife: { grip: [0.293, 0.407, -0.1125], s: 16.3, y: [-0.86191749, -0.39778779, 0.31442504], z: [-0.50653808, 0.64768904, -0.56913802] },
		baton: { grip: [0.335, 0.052, 0], s: 26, y: [-1, 0, 0], z: [0, 1, 0] },
	},
	MUZZLE: { pistol: [0, 11.1, 5.4], pistol_sil: [0, 19.6, 5.4], smg: [0, 20.5, 5.6] },
	data: {},             // nome → { pos, nrm, uv, idx, img, mime } (já no espaço do objeto)
	_p: {}, _tpl: {}, _tex: {},
	get on() {
		const q = typeof location !== 'undefined' ? location.search : '';
		if (/[?&]armas3d=0\b/.test(q)) return false;
		return !(typeof Config !== 'undefined' && Config.art && Config.art.weaponGlb === false);
	},
	has(name) { return !!this.data[name]; },
	load(name) {
		if (!this._p[name]) this._p[name] = (typeof AssetIO !== 'undefined' ? AssetIO.bytes(this.URLS[name]) : fetch(this.URLS[name]).then((r) => r.arrayBuffer()))
			.then((b) => { const D = b ? this.parse(name, b) : null; if (D) this.data[name] = D; return D; })
			.catch((e) => { console.warn('[WeaponGLB] não leu', name, e); return null; });
		return this._p[name];
	},
	ready() { return this.on ? Promise.all(Object.keys(this.URLS).map((n) => this.load(n))) : Promise.resolve([]); },
	parse(name, buf) {
		const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
		if (dv.getUint32(0, true) !== 0x46546c67) return null;
		const jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jl))), o = b.byteOffset + 20 + jl + 8;
		const view = (i) => { const V = J.bufferViews[i]; return b.buffer.slice(o + (V.byteOffset || 0), o + (V.byteOffset || 0) + V.byteLength); };
		const acc = (i, T) => new T(view(J.accessors[i].bufferView));
		const q = J.meshes[0].primitives[0], P = acc(q.attributes.POSITION, Float32Array), N = acc(q.attributes.NORMAL, Float32Array), U = acc(q.attributes.TEXCOORD_0, Float32Array);
		const I = J.accessors[q.indices].componentType === 5125 ? acc(q.indices, Uint32Array) : Uint32Array.from(acc(q.indices, Uint16Array));
		// a textura de COR (a 1ª imagem nem sempre é ela: a faca vem com normal e metal-rugosidade)
		const m = J.materials && J.materials[q.material || 0], ti = m && m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture;
		const img = J.images[J.textures[ti ? ti.index : 0].source];
		// GLB → espaço do objeto: p = s · R · (v − grip); R tem por linhas x, y (cano) e z (alto) do objeto; x = y × z (destro)
		const S = this.SPEC[name], norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
		const ay = norm(S.y); let az = S.z; const d = az[0] * ay[0] + az[1] * ay[1] + az[2] * ay[2]; az = norm([az[0] - ay[0] * d, az[1] - ay[1] * d, az[2] - ay[2] * d]);
		const ax = [ay[1] * az[2] - ay[2] * az[1], ay[2] * az[0] - ay[0] * az[2], ay[0] * az[1] - ay[1] * az[0]], R = [ax, ay, az], s = S.s, g = S.grip;
		const pos = new Float32Array(P.length), nrm = new Float32Array(N.length);
		for (let i = 0; i < P.length; i += 3) {
			const x = P[i] - g[0], y = P[i + 1] - g[1], z = P[i + 2] - g[2];
			for (let r = 0; r < 3; r++) { pos[i + r] = s * (R[r][0] * x + R[r][1] * y + R[r][2] * z); nrm[i + r] = R[r][0] * N[i] + R[r][1] * N[i + 1] + R[r][2] * N[i + 2]; }
		}
		return { pos, nrm, uv: U, idx: I, img: new Uint8Array(view(img.bufferView)), mime: img.mimeType || 'image/jpeg' };
	},
	// O modelo (malha escondida, geometria compartilhada: os atores clonam) e a textura de cada cena.
	template(scene, name) {
		const k = name + ':' + scene.uid;
		let m = this._tpl[k];
		if (m && !m.isDisposed()) return m;
		const D = this.data[name]; if (!D) return null;
		m = new BABYLON.Mesh('wglb_' + name, scene);
		const vd = new BABYLON.VertexData();
		vd.positions = D.pos; vd.normals = D.nrm; vd.uvs = D.uv; vd.indices = D.idx;
		vd.applyToMesh(m, false);
		m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.setEnabled(false);
		return (this._tpl[k] = m);
	},
	texture(scene, name) {
		const k = name + ':' + scene.uid;
		let t = this._tex[k];
		if (t && t.getInternalTexture()) return t;
		const D = this.data[name], url = URL.createObjectURL(new Blob([D.img], { type: D.mime }));
		t = new BABYLON.Texture(url, scene, false, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE, () => URL.revokeObjectURL(url));
		t.wrapU = t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
		return (this._tex[k] = t);
	},
	registerShader() {
		if (this._sh) return;
		this._sh = true;
		BABYLON.Effect.ShadersStore.weaponGlbVertexShader = `
			precision highp float;
			attribute vec3 position;
			attribute vec3 normal;
			attribute vec2 uv;
			uniform mat4 world;
			uniform mat4 viewProjection;
			uniform vec4 B[3];
			uniform float unit;
			varying vec2 vUv;
			varying vec3 vN;
			void main(void) {
				vec3 p = vec3(dot(B[0].xyz, position) + B[0].w, dot(B[1].xyz, position) + B[1].w, dot(B[2].xyz, position) + B[2].w);
				vec3 n = vec3(dot(B[0].xyz, normal), dot(B[1].xyz, normal), dot(B[2].xyz, normal));
				vec4 wp = world * vec4(vec3(p.x, p.z, p.y) * unit, 1.0);
				vN = normalize((world * vec4(n.x, n.z, n.y, 0.0)).xyz);
				vUv = uv;
				gl_Position = viewProjection * wp;
			}`;
		BABYLON.Effect.ShadersStore.weaponGlbFragmentShader = `
			precision highp float;
			varying vec2 vUv;
			varying vec3 vN;
			uniform sampler2D tex;
			uniform vec3 tint;
			uniform float shade;
			uniform float fade;
			uniform vec3 sunL;
			float dith4(vec2 p) { vec2 a = floor(p), h = floor(a * 0.5); return fract(a.x * 0.5 + a.y * a.y * 0.75) + 0.25 * fract(h.x * 0.5 + h.y * h.y * 0.75); }
			void main(void) {
				if (fade < 0.999 && dith4(gl_FragCoord.xy) + 0.03125 > fade) discard;
				vec3 n = normalize(vN);
				float l = max(dot(n, normalize(sunL)), 0.0);
				float sky = 0.5 + 0.5 * n.y;
				vec3 c = texture2D(tex, vUv).rgb;
				c = c * (0.42 + 0.34 * sky + 0.5 * l);
				gl_FragColor = vec4(c * tint * shade, 1.0);
			}`;
	},
	material(scene, name, bindFn) {
		this.registerShader();
		const m = new BABYLON.ShaderMaterial('wglb_' + name, scene, { vertex: 'weaponGlb', fragment: 'weaponGlb' }, {
			attributes: ['position', 'normal', 'uv'], uniforms: ['world', 'viewProjection', 'B', 'unit', 'tint', 'shade', 'fade', 'sunL'], samplers: ['tex'],
		});
		m.setTexture('tex', this.texture(scene, name));
		m.backFaceCulling = false;
		m.onBindObservable.add(() => bindFn(m));
		return m;
	},
};
if (typeof window !== 'undefined') { window.WeaponGLB = WeaponGLB; if (WeaponGLB.on) WeaponGLB.ready(); }      // (começa a baixar já)
