// ============================================================================
// NightLights — LUZ DE VERDADE À NOITE (etapa 6 do upgrade visual; padrão em todos os presets, Config.light.night; `?noite=0` volta às
// poças pintadas de antes). Postes, vitrines, as lâmpadas
// da favela e os faróis e lanternas dos carros iluminam o que está perto deles — o chão, as paredes, os carros, as árvores e os
// personagens —, sem limite de lâmpadas.
//
// CAMPO DE LUZ: a cada quadro (só à noite), as fontes perto da câmera viram quads de luz (disco macio; o farol, uma elipse à frente
// do carro) desenhados de cima, aditivos, numa textura que cobre o chão visto (RenderTargetTexture com câmera ortográfica própria,
// LAYER: só ela vê esses quads). Quem recebe a luz lê a textura pela posição no mundo e soma luz × a própria cor:
//   • os StandardMaterial do mundo, por um plugin registrado para todos (RegisterMaterialPlugin, antes do mundo ser montado): chão,
//     paredes, telhados, acabamentos, carros 3D e árvores 3D. A luz cai com a altura (o poste ilumina o pé do prédio, não o telhado);
//   • os personagens 2,5D (NpcArt, uniforms lfTex/lfP), no ponto do chão sob cada pixel do desenho.
// FARÓIS: a fonte tem o desenho do facho baixo e vai marcada no alfa da textura — nas paredes a luz para na altura do facho. Lanternas,
// setas, ré, neon e giroflex (girando) entram no mesmo desenho (CarLights.lightSrc), e a lataria dos carros também lê o campo (CarArt3D).
// CHÃO MOLHADO: com chuva (Weather.cur.k), o chão reflete as luzes — o campo lido em pontos atrás de cada pixel, na direção oposta à
// câmera, vira um rastro de luz que vem até quem olha, como no asfalto molhado de verdade.
// As POÇAS pintadas no chão (os quads aditivos dos postes, das lojas, da favela e o do farol) saem: agora o chão é iluminado de fato.
// O brilho das lâmpadas (o halo no cabeçote, o farol) continua. Custo: uma textura de 512 px (256 no Low) e um desenho por quadro
// para todas as luzes, e uma leitura de textura por pixel do mundo.
//   register() (no carregamento)   init(game)   update(game)   P (Vector4: centro x, z, 1/tamanho, força)   tex
// ============================================================================

const NightLights = {
	LAYER: 0x20000000,
	CAP: 1024,                          // quads de luz por quadro
	get on() {
		const m = typeof location !== 'undefined' && location.search.match(/[?&]noite=([^&]*)/);
		if (m) return m[1].split(/[,+ ]/).includes('luz');
		return !!(typeof Config !== 'undefined' && Config.light && Config.light.night);
	},
	tex: null,
	P: null,
	// A luz dos postes no chão: meio-comprimento ao longo da rua, meia-largura através dela, quanto entra na pista e a força.
	// `?ruas=antes` = a de antes (disco de 7,5 u), `?ruas=a` | `?ruas=b` = os níveis para comparar; padrão: Config.light.street.
	STREET: { antes: { along: 7.5, across: 7.5, in: 0, k: 0.8 }, a: { along: 12, across: 9, in: 1.2, k: 1.0 }, b: { along: 15, across: 11, in: 1.6, k: 1.3 } },
	get street() {
		const m = typeof location !== 'undefined' && location.search.match(/[?&]ruas=([^&]*)/), k = m ? m[1] : (Config.light && Config.light.street) || 'antes';
		return this.STREET[k] || this.STREET.antes;
	},
	// (celular e Baixo: o reflexo do chão molhado com 3 leituras do campo de luz no lugar de 5 — o mesmo comprimento e a mesma soma)
	get lite() { return typeof Graphics !== 'undefined' && (Graphics.level === 'low' || !!Graphics.phoneOn || !!Graphics.minimal); },
	get waterOn() { return typeof Water !== 'undefined' && Water.reflect; },
	_empty: null,

	// O plugin dos StandardMaterial (chamado no carregamento do script: vale para todos os materiais criados depois).
	register() {
		if (this._reg || !this.on || typeof BABYLON === 'undefined' || !BABYLON.RegisterMaterialPlugin) return;
		this._reg = true;
		this.P = new BABYLON.Vector4(0, 0, 0, 0);
		this.W = new BABYLON.Vector4(0, 1, 0, 0);          // chão molhado: direção da câmera no chão (x, z), quanto está molhado, -
		const NL = this;
		class NightLightPlugin extends BABYLON.MaterialPluginBase {
			constructor(m) { super(m, 'NightLight', 270, { NIGHTLF: false, NIGHTSEA: false, NIGHTLITE: false }); this._sea = m.name === 'water'; this._enable(true); }
			getClassName() { return 'NightLightPlugin'; }
			prepareDefines(d) { d.NIGHTLF = !NL.off; d.NIGHTSEA = !NL.off && this._sea && NL.waterOn; d.NIGHTLITE = NL.lite; }      // (off: core/SceneProbe.js)
			getSamplers(s) { s.push('lfTex'); }
			getUniforms() {
				const ubo = [{ name: 'lfP', size: 4, type: 'vec4' }, { name: 'lfW', size: 4, type: 'vec4' }];
				let fr = 'uniform vec4 lfP;\nuniform vec4 lfW;';
				for (let i = 0; i < NL.PHONES; i++) { ubo.push({ name: 'lfF' + i, size: 4, type: 'vec4' }, { name: 'lfD' + i, size: 4, type: 'vec4' }); fr += '\nuniform vec4 lfF' + i + ';\nuniform vec4 lfD' + i + ';'; }
				return { ubo, fragment: fr };
			}
			bindForSubMesh(ub) {
				const P = NL.P, W = NL.W, F = NL.F;
				ub.updateFloat4('lfP', P.x, P.y, P.z, P.w);
				ub.updateFloat4('lfW', W.x, W.y, W.z, W.w);
				for (let i = 0, o = 0; i < NL.PHONES; i++, o += 8) { ub.updateFloat4('lfF' + i, F[o], F[o + 1], F[o + 2], F[o + 3]); ub.updateFloat4('lfD' + i, F[o + 4], F[o + 5], F[o + 6], 0); }
				ub.setTexture('lfTex', NL.tex || NL._emptyTex());
			}
			getCustomCode(type) {
				if (type !== 'fragment') return null;
				// (sem ponto e vírgula em comentário GLSL: o Babylon corta a linha ali)
				return {
					CUSTOM_FRAGMENT_DEFINITIONS: `
						#ifdef NIGHTLF
						uniform sampler2D lfTex;
						vec3 lfPhone(vec4 F, vec4 D, vec3 P, vec3 N) {
							vec3 d = F.xyz - P;
							float L = length(d);
							if (F.w <= 0.0 || L > 2.2) return vec3(0.0);
							vec3 l = d / max(L, 0.001);
							float lam = max(dot(N, l), 0.0) * 0.75 + 0.25;
							float cone = 0.08 + 0.92 * smoothstep(0.55, 0.95, dot(-l, D.xyz));
							float Lf = max(L - 0.35, 0.0);
							float att = (1.0 - L / 2.2) / (1.0 + Lf * Lf * 12.0);
							return vec3(0.84, 0.91, 1.0) * F.w * lam * cone * att;
						}
						#endif`,
					CUSTOM_FRAGMENT_BEFORE_FOG: `
						#ifdef NIGHTLF
						if (lfP.w > 0.0) {
							vec2 lfUV = (vPositionW.xz - lfP.xy) * lfP.z + 0.5;
							if (lfUV.x > 0.0 && lfUV.x < 1.0 && lfUV.y > 0.0 && lfUV.y < 1.0) {
								vec4 lfT = texture2D(lfTex, lfUV);
								vec3 lfL = lfT.rgb;
								float lfY = vPositionW.y - lfW.w;                                  // (altura a partir do chão do foco)
								float lfH = clamp(1.0 - max(lfY - 1.0, 0.0) / 8.0, 0.12, 1.0);
								// (a parte dos FARÓIS: inteira no chão, na ladeira também, e até ~1 m na parede — dali para cima, só a sobra)
								float lfB = clamp(lfT.a / max(max(lfL.r, lfL.g), 0.001), 0.0, 1.0);
								lfH *= mix(1.0, max(smoothstep(0.75, 0.95, normalW.y), 1.0 - 0.86 * smoothstep(0.75, 1.9, lfY)), lfB);
								// (a luz SATURA macio: postes vizinhos somam, mas o chão no máximo ~2x a própria cor — sem estourar no branco)
								// (o que passa do nível de um poste — farol, freio, giroflex debaixo da luz da rua — ainda soma, numa segunda curva)
								vec3 lfE = lfL * lfP.w * lfH;
								color.rgb += baseColor.rgb * (vec3(1.0) - exp(-lfE * 1.2) + 0.75 * (vec3(1.0) - exp(-max(lfE - 1.3, 0.0) * 0.4)));
								// CHÃO MOLHADO (chuva): o reflexo das luzes num rastro que vem na direção da câmera — o campo de luz lido em
								// pontos ATRÁS do pixel (para longe da câmera), só no que é chão (normal para cima, baixo)
								#ifdef NIGHTSEA
								float lfWet = 1.6;                                              // (a água: sempre molhada, o reflexo mais forte)
								#else
								float lfWet = lfW.z;
								#endif
								if (lfWet > 0.0 && normalW.y > 0.85 && lfY < 1.0) {
									vec3 lfR = vec3(0.0);
									#ifdef NIGHTLITE
									for (int i = 1; i <= 3; i++) {
										vec2 q = (vPositionW.xz + lfW.xy * float(i) * 2.67 - lfP.xy) * lfP.z + 0.5;
										lfR += texture2D(lfTex, q).rgb * (1.0 - float(i) * 0.233) * 1.81;
									}
									#else
									for (int i = 1; i <= 5; i++) {
										vec2 q = (vPositionW.xz + lfW.xy * float(i) * 1.6 - lfP.xy) * lfP.z + 0.5;
										lfR += texture2D(lfTex, q).rgb * (1.0 - float(i) * 0.14);
									}
									#endif
									color.rgb += (vec3(1.0) - exp(-lfR * 0.09 * lfWet * lfP.w)) * 0.3 * clamp(vec3(1.0) - color.rgb, 0.0, 1.0);      // (o que já está claro não estoura)
								}
							}
							// a TELA DO CELULAR acesa (NightLights.phones): uma luz branca pequena, de perto, virada para o rosto de quem olha
							if (lfF0.w > 0.0) {
								vec3 lfPh = lfPhone(lfF0, lfD0, vPositionW, normalW) + lfPhone(lfF1, lfD1, vPositionW, normalW) + lfPhone(lfF2, lfD2, vPositionW, normalW) + lfPhone(lfF3, lfD3, vPositionW, normalW);
								color.rgb += baseColor.rgb * (vec3(1.0) - exp(-lfPh));
							}
						}
						#endif`,
				};
			}
		}
		BABYLON.RegisterMaterialPlugin('NightLight', (m) => (m instanceof BABYLON.StandardMaterial && m.getClassName() === 'StandardMaterial' ? new NightLightPlugin(m) : null));
	},
	_emptyTex() {
		if (this._empty) return this._empty;
		const sc = BABYLON.Engine.LastCreatedScene;
		this._empty = new BABYLON.RawTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, BABYLON.Constants.TEXTUREFORMAT_RGBA, sc, false);
		return this._empty;
	},

	// Depois do mundo e da câmera (Game): a textura, a câmera de cima e a malha das fontes.
	init(game) {
		if (!this.on) return;
		this.register();
		this.g = game;
		const sc = game.scene, S = Graphics.level === 'low' || Graphics.phoneOn ? 256 : 512;      // (celular modesto: o campo de luz em 256)
		const rtt = this.tex = new BABYLON.RenderTargetTexture('nightLight', S, sc, false, true, BABYLON.Constants.TEXTURETYPE_HALF_FLOAT);
		rtt.clearColor = new BABYLON.Color4(0, 0, 0, 0);
		rtt.wrapU = rtt.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
		rtt.refreshRate = 0;
		const cam = this.cam = new BABYLON.FreeCamera('nightLightCam', new BABYLON.Vector3(0, 200, 0), sc);
		cam.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
		cam.upVector = new BABYLON.Vector3(0, 0, 1);
		cam.rotation = new BABYLON.Vector3(Math.PI / 2, 0, 0);
		cam.minZ = 1; cam.maxZ = 400;
		cam.layerMask = this.LAYER;
		cam.inputs.clear();
		rtt.activeCamera = cam;
		sc.customRenderTargets.push(rtt);
		// fontes: CAP quads dinâmicos (posição, uv -1..1, cor com a força no alfa)
		const n = this.CAP, pos = this._pos = new Float32Array(n * 12), col = this._col = new Float32Array(n * 16), uv = new Float32Array(n * 8), idx = new Uint32Array(n * 6);
		for (let q = 0; q < n; q++) {
			uv.set([-1, -1, 1, -1, 1, 1, -1, 1], q * 8);
			idx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
		}
		const mesh = this.mesh = new BABYLON.Mesh('nightLightSrc', sc), vd = new BABYLON.VertexData();
		vd.positions = pos; vd.colors = col; vd.uvs = uv; vd.indices = idx;
		vd.applyToMesh(mesh, true);
		mesh.layerMask = this.LAYER;
		mesh.alwaysSelectAsActiveMesh = true;
		mesh.isPickable = false;
		mesh.material = this._srcMat(sc);
		rtt.renderList = [mesh];
		this._grid = null;
	},
	_srcMat(sc) {
		BABYLON.Effect.ShadersStore.nightSrcVertexShader = `
			precision highp float;
			attribute vec3 position; attribute vec2 uv; attribute vec4 color;
			uniform mat4 viewProjection;
			varying vec2 vUV; varying vec4 vC;
			void main(void) { vUV = uv; vC = color; gl_Position = viewProjection * vec4(position, 1.0); }`;
		BABYLON.Effect.ShadersStore.nightSrcFragmentShader = `
			precision highp float;
			varying vec2 vUV; varying vec4 vC;
			void main(void) {
				if (vC.a >= 0.0) {
					float d = 1.0 - clamp(dot(vUV, vUV), 0.0, 1.0);
					gl_FragColor = vec4(vC.rgb * vC.a * d * d * d, 0.0);
					return;
				}
				// FAROL (força negativa): o desenho do FACHO BAIXO — dois focos que saem das lâmpadas e se juntam, abrindo, com o ponto
				// forte adiante do capô, a borda nítida perto do carro e o lado da calçada alcançando mais longe. No alfa vai quanto desta
				// luz é de farol: quem lê corta na altura do facho (a parede acende até a linha do farol, não até o telhado)
				float t = vUV.x * 0.5 + 0.5, v = vUV.y;
				float tt = t * (1.0 + 0.22 * smoothstep(-0.25, 0.45, v));
				float w = 0.075 + 0.52 * pow(t, 0.8), l1 = (v - 0.085) / w, l2 = (v + 0.085) / w;
				float lat = exp(-l1 * l1 * 2.2) + exp(-l2 * l2 * 2.2);
				float hot = (tt - 0.27) / 0.16, along = smoothstep(0.0, 0.07, t) * pow(max(1.0 - tt * 0.98, 0.0), 1.7) * (0.75 + 0.6 * exp(-hot * hot));
				float k = -vC.a * lat * along * (1.0 - smoothstep(0.8, 1.0, abs(v))) * (1.0 - smoothstep(0.85, 1.0, t));
				gl_FragColor = vec4(vC.rgb * k, k);
			}`;
		const m = new BABYLON.ShaderMaterial('nightSrc', sc, { vertex: 'nightSrc', fragment: 'nightSrc' }, { attributes: ['position', 'uv', 'color'], uniforms: ['viewProjection'] });
		m.alphaMode = BABYLON.Constants.ALPHA_ONEONE_ONEONE;      // (soma também o alfa: a parte dos faróis)
		m.needAlphaBlending = () => true;
		m.disableDepthWrite = true;
		m.depthFunction = BABYLON.Constants.ALWAYS;
		m.backFaceCulling = false;
		return m;
	},

	// Postes e lojas: uma grade (células de 32 u) para achar os da vizinhança sem varrer o mapa inteiro.
	_buildGrid(wb) {
		const G = new Map(), C = 32, add = (x, z, o) => { const k = Math.floor(x / C) + ',' + Math.floor(z / C); (G.get(k) || G.set(k, []).get(k)).push(o); };
		for (const l of wb.streetLamps || []) add(l.hx, l.hz, { t: 0, l });
		for (const s of wb.shopList || []) add(s.x, s.z, { t: 1, s });
		for (const l of wb._favLamps || []) add(l.x, l.z, { t: 2, l });
		for (const l of (typeof Walls3D !== 'undefined' && Walls3D.on && Walls3D.lamps) || []) add(l.x, l.z, { t: 3, l });      // lâmpada da porta e portaria (render/Walls3D.js)
		if (typeof GasStation !== 'undefined') for (const l of GasStation.lights()) add(l.x, l.z, { t: 3, l });                  // debaixo da cobertura dos postos
		this._grid = { G, C };
	},

	// Um quad de luz: centro (x, z), eixo (ax, az) de meia-largura `ra` e o perpendicular de meia-largura `rb`, cor × força.
	// LUZ DO CELULAR: quem está mexendo no celular (clipes phone / walk_phone, boneco 3D à mostra) à noite tem a tela acesa — um brilho
	// branco na tela, uma luz pontual (as PHONES mais perto da câmera; uniforms lfF/lfD do plugin: posição e força, direção da tela)
	// que bate no ROSTO de quem olha (a luz sai da tela para a cabeça), e um pouco de luz no chão, no campo de luz.
	PHONES: 4,
	F: new Float32Array(4 * 8),
	PHONE_CLIP: /^(phone|walk_phone)$/,
	_phones(game, lvl) {
		const F = this.F, list = this._phL || (this._phL = []), f = game.camera.focus;
		F.fill(0); list.length = 0;
		const C3 = typeof Char3D !== 'undefined' && Char3D.npcs;
		if (C3) for (const [a, C] of C3) {
			if (!C.shown || !a.clip || !this.PHONE_CLIP.test(a.clip.name) || (C._alpha !== undefined && C._alpha < 0.5)) continue;
			const p = C.root.position, d = (p.x - f.x) ** 2 + (p.z - f.z) ** 2;
			if (d < 3600) list.push({ C, d, a });
		}
		list.sort((x, y) => x.d - y.d);
		const S = this._phS || (this._phS = []), V = this._phV || (this._phV = [new BABYLON.Vector3(), new BABYLON.Vector3(), new BABYLON.Vector3(), new BABYLON.Vector3()]);
		const k = Math.min(1, lvl * 1.4);
		let n = 0;
		for (const { C, a } of list) {
			const ph = C.propPt('phone', V[0]);
			if (!ph) continue;
			const P = C.props.get('phone');
			if (P.mesh.isVisible) P.mesh.isVisible = false;                        // (o do gerador sai: este fica alinhado com a tela para o rosto)
			const hd = C.bonePt(Char3D.BONE.head, this.FACE, V[1]), D = V[2].copyFrom(hd).subtractInPlace(ph).normalize();
			// o aparelho: a tela (+Z) para o rosto, o comprimento (+Y) apontando para a frente da pessoa
			const h = a.heading || 0, U = V[3].set(Math.sin(h), 0, Math.cos(h)), dn = BABYLON.Vector3.Dot(U, D);
			U.subtractInPlace(D.scale(dn)).normalize();
			const M = S[n] || (S[n] = this._phone(game.scene, n));
			M.position.copyFrom(ph);
			BABYLON.Quaternion.FromLookDirectionLHToRef(D, U, M.rotationQuaternion);
			M.setEnabled(true);
			if (k > 0 && n < this.PHONES) {
				const o = n * 8;
				F[o] = ph.x + D.x * 0.05; F[o + 1] = ph.y + D.y * 0.05; F[o + 2] = ph.z + D.z * 0.05; F[o + 3] = 2.6 * k;
				F[o + 4] = D.x; F[o + 5] = D.y; F[o + 6] = D.z;
			}
			if (k > 0) this._quad(ph.x, ph.z, 1, 0, 1.1, 1.1, 0.85, 0.92, 1.0, 0.3 * k);
			if (++n >= 16) break;
		}
		for (let i = n; i < S.length; i++) if (S[i].isEnabled()) S[i].setEnabled(false);
		// a tela: apagada de dia (só o reflexo), acesa à noite
		const sm = this._scrMat;
		if (sm) sm.emissiveColor.set(0.16 + 0.62 * k, 0.2 + 0.7 * k, 0.26 + 0.74 * k);
	},
	FACE: [0, 1.5, 7.5],                 // (o meio do rosto no espaço do osso da cabeça, unidades do gerador)
	// Um celular (corpo escuro e fino + a tela), instâncias de duas malhas compartilhadas; o nó dele tem rotationQuaternion.
	_phone(scene, i) {
		const src = this._phoneSrc(scene);
		const root = new BABYLON.TransformNode('celular' + i, scene);
		root.rotationQuaternion = new BABYLON.Quaternion();
		const b = src[0].createInstance('celular_corpo' + i), s = src[1].createInstance('celular_tela' + i);
		b.parent = root; s.parent = root; s.position.z = 0.0056;
		b.isPickable = s.isPickable = false;
		return root;
	},
	_phoneSrc(scene) {
		let src = this._phSrc;
		if (!src || src[0].isDisposed()) {
			const body = BABYLON.MeshBuilder.CreateBox('celular', { width: 0.068, height: 0.142, depth: 0.01 }, scene);
			const mb = new BABYLON.StandardMaterial('celular', scene);
			mb.diffuseColor = new BABYLON.Color3(0.05, 0.05, 0.06); mb.specularColor = new BABYLON.Color3(0.3, 0.3, 0.32);
			body.material = mb;
			const scr = BABYLON.MeshBuilder.CreatePlane('celular_tela', { width: 0.06, height: 0.128, sideOrientation: BABYLON.Mesh.DOUBLESIDE }, scene);
			const m = this._scrMat = new BABYLON.StandardMaterial('celular_tela', scene);
			m.disableLighting = true; m.emissiveColor = new BABYLON.Color3(0.78, 0.9, 1.0); m.diffuseColor = BABYLON.Color3.Black(); m.specularColor = BABYLON.Color3.Black();
			scr.material = m;
			src = this._phSrc = [body, scr];
			for (const q of src) { q.isPickable = false; q.setEnabled(false); q.renderingGroupId = 1; }      // (o grupo dos personagens)
			for (const q of src) for (const v of [1, 0.5]) {                  // (the instanced shaders, opaque and fading: at load, not when the 1st phone shows)
				const v0 = q.visibility; q.visibility = v;
				try { q.material.forceCompilation(q, null, { useInstances: true }); } catch (e) { /* (compiled when drawn) */ }
				q.visibility = v0;
			}
		}
		return src;
	},
	_q: 0,
	WARM: [1.0, 0.8, 0.52],
	_quad(x, z, ax, az, ra, rb, r, g, b, k) {
		if (this._q >= this.CAP || Math.abs(k) <= 0.005) return;
		const q = this._q++, P = this._pos, Cc = this._col, px = -az, pz = ax, o = q * 12, y = 0;
		const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
		for (let i = 0; i < 4; i++) {
			const u = c[i][0], v = c[i][1];
			P[o + i * 3] = x + ax * ra * u + px * rb * v; P[o + i * 3 + 1] = y; P[o + i * 3 + 2] = z + az * ra * u + pz * rb * v;
			Cc[q * 16 + i * 4] = r; Cc[q * 16 + i * 4 + 1] = g; Cc[q * 16 + i * 4 + 2] = b; Cc[q * 16 + i * 4 + 3] = k;
		}
	},

	// Todo quadro (Game): à noite, junta as fontes perto da câmera, posiciona a câmera de cima e manda redesenhar o campo.
	update(game) {
		if (!this.tex) return;
		const wb = game.gameEngine.world, P = this.P;
		// NO VOO (lod/AirLod.js ligado) o campo de luz sai, esmaecendo em ~0,7 s: ele cobre só um quadrado em volta do foco (até ±220 m) e,
		// visto do alto, era um pedaço da cidade aceso que andava junto com o avião — o resto sem luz no chão. Lá de cima a cidade fica
		// acesa por igual pelos pontos de luz de todos os postes (lod/CityLights.js) e pelas janelas.
		const now = performance.now(), dt = Math.min(0.1, (now - (this._t || now)) / 1000), air = typeof AirLod !== 'undefined' && AirLod.active ? 1 : 0;
		this._t = now;
		if (this._air === undefined) this._air = air;
		else this._air += Math.sign(air - this._air) * Math.min(Math.abs(air - this._air), dt / 0.7);
		const lvl = (wb && wb._lampLevel || 0) * (1 - this._air);
		if (lvl <= 0.01) { if (P.w !== 0) { P.w = 0; this.tex.refreshRate = 0; } this._phones(game, 0); return; }
		if (!this._grid) this._buildGrid(wb);
		const C = game.camera, f = C.focus, gh = C.groundHalf(), H = Math.min(220, Math.hypot(gh.x, gh.z) + 14);
		this.cam.position.set(f.x, 200, f.z);
		this.cam.orthoLeft = -H; this.cam.orthoRight = H; this.cam.orthoBottom = -H; this.cam.orthoTop = H;
		P.set(f.x, f.z, 1 / (2 * H), Config.light.nightGain * lvl);
		const yaw = CompassCamera.yaw || 0, wet = typeof Weather !== 'undefined' && Weather.cur ? Weather.cur.k : 0;
		this.W.set(Math.sin(yaw), Math.cos(yaw), Math.min(1, wet * 1.2), typeof Relief !== 'undefined' ? Relief.at(f.x, f.z) : 0);      // (o rastro do reflexo: para o norte da tela, longe da câmera)
		this._q = 0;
		const St = this._st || (this._st = this.street);
		const { G, C: cell } = this._grid, i0 = Math.floor((f.x - H) / cell), i1 = Math.floor((f.x + H) / cell), j0 = Math.floor((f.z - H) / cell), j1 = Math.floor((f.z + H) / cell);
		for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
			const L = G.get(i + ',' + j);
			if (L) for (const o of L) {
				if (o.t === 0) {
					// poste: a luz cai num oval ao longo da rua (a luminária fica sobre a beira da pista), um pouco para dentro dela
					const l = o.l;
					if (l.alive !== false && !l.dark) { const dx = l.hx - l.x, dz = l.hz - l.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d; const t = l.tint || this.WARM; this._quad(l.hx + ux * St.in, l.hz + uz * St.in, -uz, ux, St.along, St.across, t[0], t[1], t[2], St.k * (t[2] < 0.4 ? 1.15 : 1)); }
				}
				else if (o.t === 1) { if (o.s.dark) continue; const c = o.s.c; this._quad(o.s.x, o.s.z, 1, 0, 5, 5, 0.45 + c[0] * 0.55, 0.45 + c[1] * 0.55, 0.45 + c[2] * 0.55, 0.6); }
				else if (o.t === 3) { const l = o.l; this._quad(l.x, l.z, l.ax, l.az, l.ra, l.rb, l.c[0], l.c[1], l.c[2], l.k); }
				else { const l = o.l; this._quad(l.x, l.z, 1, 0, 7.5, 7.5, 1.0, 0.72, 0.38, (l.cur != null ? l.cur : 0.6) * 1.1); }
			}
		}
		for (const s of (game.carLights && game.carLights.lightSrc) || []) {
			this._quad(s.x, s.z, s.fx, s.fz, s.ra, s.rb, s.r, s.g, s.b, s.k);      // (k < 0 = o desenho do farol)
		}
		this._phones(game, lvl);
		// os quads que sobraram: área zero
		this._pos.fill(0, this._q * 12);
		this.mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind, this._pos, false, false);
		this.mesh.updateVerticesData(BABYLON.VertexBuffer.ColorKind, this._col, false, false);
		this.tex.refreshRate = 1;
	},
};
NightLights.register();
