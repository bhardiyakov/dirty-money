// ============================================================================
// CityLights — A CIDADE ACESA ATÉ O HORIZONTE, à noite (no voo, todo o campo visual; no chão, além do detalhe de perto):
//   • JANELAS no mapa de longe (lod/FarProxy.js): um plugin no material das caixas acende janelas nas paredes (as do próprio prédio com a fachada
//     de longe do FarProxy — ffWin/ffCell —, senão uma grade de 3,4 × 3,1 m;
//     a fração acesa pela hora — WindowLights: casas e escritórios). Longe, quando a janela fica menor que um pixel, a parede ganha o
//     brilho médio delas (sem cintilar);
//   • POSTES e CASAS: um ponto de luz para cada poste do mapa (na cor da lâmpada do bairro — WorldBuilder: LED branco, o que resta de sódio laranja)
//     e para as casas da favela (as vielas não têm poste) — milhares de pontos numa chamada só, somados à imagem. Perto do olho (até a
//     faixa do miúdo do LOD, onde o brilho de verdade dos postes ainda está) eles somem aos poucos; longe, encolhem até 1 px e
//     esmaecem na névoa, sem sumir.
// No voo à noite o detalhe miúdo encolhe (lod/AirLod.js): estes pontos e as janelas seguram a cidade inteira acesa.
// Ciclo de vida: CityLights.update(dt, game) todo quadro (Game — monta os pontos na primeira noite) · windows(material) · dispose().
// `?luzes=0` desliga.
// ============================================================================

const CityLights = {
	mesh: null,
	mat: null,
	on: false,
	stats: { points: 0, lamps: 0, homes: 0, on: false },
	get wanted() {
		const q = typeof location !== 'undefined' ? location.search : '';
		return !(Config.lod && Config.lod.cityLights === false) && !/[?&]luzes=0\b/.test(q);
	},
	// A noite das janelas (0 de dia .. 1): a mesma das fachadas de perto.
	get night() { return typeof WindowLights !== 'undefined' ? WindowLights.state[0] : 0; },

	update(dt, game) {
		if (!this.wanted || !game.scene || !game.camera) return;
		const gc = game.camera, cam = game.scene.activeCamera, n = this.night;
		const want = !!cam && n > 0.02 && gc.chase >= 0.5 && !gc.flat && !(typeof Interiors !== 'undefined' && Interiors.active);
		if ((want || (cam && n > 0.02 && typeof Interiors !== 'undefined' && Interiors.active)) && !this.mesh) this._build(game);      // (dentro de um interior também monta: nasce desligado)
		if (!this.mesh) return;
		if (want !== this.on) { this.on = want; this.mesh.setEnabled(want); this.stats.on = want; }
		if (!want) return;
		const E = cam.globalPosition || cam.position, sc = game.scene, U = this._U;
		// (no voo as poças e os brilhos de verdade dos postes saem todos — AirLod.R.glow —: os pontos vão até o avião, sem o buraco perto)
		const airGlowOff = typeof AirLod !== 'undefined' && AirLod.active && AirLod.R.glow < 0;
		const nearR = airGlowOff ? 0 : typeof AirLod !== 'undefined' && AirLod._groundOn && Number.isFinite(AirLod.R.fine) ? AirLod.R.fine : 60;
		const H = game.gameEngine && game.gameEngine.engine ? game.gameEngine.engine.getRenderHeight() : 720;
		this.mat.setVector4('eye', U.eye.set(E.x, E.y, E.z, nearR));
		this.mat.setVector4('P', U.P.set(n, H / (2 * Math.tan((cam.fov || 0.9) / 2)), 0.9, Math.min(2, Math.max(1, H / 540))));
		this.mat.setVector4('fogP', U.fogP.set(sc.fogStart, sc.fogEnd, typeof CompassCamera !== 'undefined' ? CompassCamera.hazeMax : 0.8, Atmosphere.low));
	},

	// Os pontos: cada poste (o cabeçote, na cor da lâmpada) e as casas da favela (uma luz em ~60% delas).
	_build(game) {
		const W = game.gameEngine && game.gameEngine.world, lamps = (W && W.streetLamps) || [], P = [], C = [];
		const R = (x, z) => {
			let h = typeof Relief !== 'undefined' ? Relief.at(x, z) : 0;
			if (typeof Corcovado !== 'undefined' && Corcovado.built) h += Corcovado.hmWorld(x, z);
			return h;
		};
		const LY = typeof StreetFurniture !== 'undefined' && StreetFurniture.LAMP_Y ? StreetFurniture.LAMP_Y : 5.6;
		for (const l of lamps) {
			const t = l.tint || [1.0, 0.7, 0.4];
			P.push(l.hx, R(l.x, l.z) + LY, l.hz); C.push(0.4 + t[0] * 0.6, 0.4 + t[1] * 0.6, 0.4 + t[2] * 0.6, 1);
		}
		let homes = 0;
		const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
		const blocks = typeof CityGrid !== 'undefined' ? CityGrid.blocks.concat(CityGrid.extraBlocks || []) : [];
		for (const blk of blocks) {
			if (blk.district !== 'favela' || blk.open) continue;
			for (const lot of blk.lots || []) {
				if (!lot.height) continue;
				const x = (lot.x0 + lot.x1) / 2, z = (lot.z0 + lot.z1) / 2, h = hash(x, z);
				if (h > 0.6) continue;
				const A = typeof WorldBuilder !== 'undefined' && WorldBuilder.lotAnchor ? WorldBuilder.lotAnchor(lot) : null;
				const y = (A ? A.h : R(x, z)) + Math.min(lot.height, 2.2 + h * 4);
				P.push(x + (hash(z, x) - 0.5) * (lot.x1 - lot.x0) * 0.6, y, z + (hash(x + 1, z) - 0.5) * (lot.z1 - lot.z0) * 0.6);
				const w = hash(z + 3, x);
				if (w < 0.55) C.push(1.0, 0.62, 0.3, 0.8); else if (w < 0.85) C.push(1.0, 0.85, 0.62, 0.8); else C.push(0.75, 0.85, 1.0, 0.8);
				homes++;
			}
		}
		const sc = game.scene, m = this.mesh = new BABYLON.Mesh('cityLights', sc);
		m.setVerticesData('position', new Float32Array(P), false, 3);
		m.setVerticesData('color', new Float32Array(C), false, 4);
		const n = P.length / 3, I = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
		for (let i = 0; i < n; i++) I[i] = i;
		m.setIndices(I);                                  // (sem índices o Babylon não cria a submalha: nada seria desenhado)
		m.isPickable = false;
		m.receiveShadows = false;
		m.alwaysSelectAsActiveMesh = true;                // (o mapa inteiro: sem teste de recorte)
		m.doNotSyncBoundingInfo = true;
		m.applyFog = false;
		this._shaders();
		const mat = this.mat = new BABYLON.ShaderMaterial('cityLights', sc, { vertex: 'cityLights', fragment: 'cityLights' }, {
			attributes: ['position', 'color'],
			uniforms: ['viewProjection', 'eye', 'P', 'fogP'],
			needAlphaBlending: true,
		});
		mat.pointsCloud = true;
		mat.alphaMode = BABYLON.Engine.ALPHA_ADD;
		mat.disableDepthWrite = true;
		mat.backFaceCulling = false;
		mat.fogEnabled = false;
		m.material = mat;
		m.setEnabled(false);
		this._U = { eye: new BABYLON.Vector4(), P: new BABYLON.Vector4(), fogP: new BABYLON.Vector4() };
		this.stats.points = P.length / 3; this.stats.lamps = lamps.length; this.stats.homes = homes;
		console.log(`[LUZES] a cidade acesa até o horizonte: ${lamps.length} postes e ${homes} casas`);
	},

	_shaders() {
		const S = BABYLON.Effect.ShadersStore;
		if (S.cityLightsVertexShader) return;
		// eye = o olho e o raio do miúdo (perto, os brilhos de verdade) · P = noite, px por metro a 1 m, tamanho da luz (m), px mínimo
		// fogP = começo e fim da névoa, o teto dela
		S.cityLightsVertexShader = `
			precision highp float;
			attribute vec3 position;
			attribute vec4 color;
			uniform mat4 viewProjection;
			uniform vec4 eye;
			uniform vec4 P;
			uniform vec4 fogP;
			varying vec3 vC;
			varying float vA;
			${Atmosphere.glsl()}
			void main(void) {
				vec4 p = viewProjection * vec4(position, 1.0);
				float d = length(position - eye.xyz);
				float near = smoothstep(eye.w * 0.75, eye.w, d);
				float px = P.z * P.y / max(d, 1.0);
				float fog = atmoHaze(d, position.y, fogP);
				gl_PointSize = clamp(px, P.w, 7.0);
				vA = near * P.x * clamp(px / P.w, 0.45, 1.0) * (1.0 - fog * 0.55) * color.a;
				vC = color.rgb;
				p.z = min(p.z, p.w * 0.99999);
				gl_Position = p;
			}`;
		S.cityLightsFragmentShader = `
			precision highp float;
			varying vec3 vC;
			varying float vA;
			void main(void) {
				vec2 q = gl_PointCoord * 2.0 - 1.0;
				float a = clamp(1.0 - dot(q, q), 0.0, 1.0);
				if (vA * a < 0.004) discard;
				gl_FragColor = vec4(vC * vA * (0.35 + a) * 1.5, 1.0);
			}`;
	},

	// As janelas do mapa de longe: o plugin no material dele (FarProxy.start).
	windows(material) {
		if (!this.wanted) return null;
		if (!this._wcls) this._wcls = this._windowsClass();
		return new this._wcls(material);
	},
	_windowsClass() {
		return class FarWindowsPlugin extends BABYLON.MaterialPluginBase {
			constructor(material) {
				super(material, 'FarWindows', 260, { FARWIN: false });
				this._enable(true);
			}
			getClassName() { return 'FarWindowsPlugin'; }
			prepareDefines(defines) { defines.FARWIN = true; }
			getUniforms() {
				return { ubo: [{ name: 'fwP', size: 4, type: 'vec4' }, { name: 'fwL', size: 4, type: 'vec4' }], fragment: 'uniform vec4 fwP;\nuniform vec4 fwL;' };
			}
			bindForSubMesh(ub) {
				const s = typeof WindowLights !== 'undefined' ? WindowLights.state : [0, 0, 0, 0], sc = this._material.getScene(), cam = sc.activeCamera;
				const H = sc.getEngine().getRenderHeight();
				ub.updateFloat4('fwP', s[0], s[1], s[3], cam ? 2 * Math.tan((cam.fov || 0.9) / 2) / Math.max(1, H) : 0.001);
				const L = typeof WindowLights !== 'undefined' ? WindowLights.lod : [1e6, 2e6, 1, 0];      // (a mesma queda das janelas de perto)
				ub.updateFloat4('fwL', L[0], L[1], L[2], L[3]);
			}
			getCustomCode(shaderType) {
				if (shaderType !== 'fragment') return null;
				// fwP = noite das janelas, fração acesa (casas), fração acesa (escritórios), metros por pixel a 1 m
				// (sem ponto e vírgula em comentário GLSL: o Babylon corta a linha ali)
				return {
					CUSTOM_FRAGMENT_DEFINITIONS: `
						#ifdef FARWIN
						float fwHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
						#endif`,
					CUSTOM_FRAGMENT_BEFORE_FOG: `
						#if defined(FARWIN) && defined(NORMAL)
						bool fwWall = fwP.x > 0.002 && abs(vNormalW.y) < 0.35;
						#ifdef FARFAC
						fwWall = fwWall && vFfA.w > -0.5;                        // (not the ground, a cliff is as steep as a wall)
						#endif
						if (fwWall) {
							vec2 fp = vec2(abs(vNormalW.x) > abs(vNormalW.z) ? vPositionW.z : vPositionW.x, vPositionW.y);
							vec2 cl = floor(fp / vec2(3.4, 3.1)), fr = fract(fp / vec2(3.4, 3.1));
							float bld = fwHash(floor(vPositionW.xz / 24.0) + vec2(3.0, 9.0));
							float frac = bld < 0.3 ? fwP.z : fwP.y;
							// pela distância (fwL, a conta das janelas de perto): a borda da janela amacia e o brilho cai
							float fwD = length(vPositionW - vEyePosition.xyz), fwK = smoothstep(fwL.x, fwL.y, fwD), e = 0.015 + 0.3 * fwK * fwL.w;
							float lit = step(fwHash(cl), frac) * smoothstep(0.2 - e, 0.2 + e, fr.x) * (1.0 - smoothstep(0.8 - e, 0.8 + e, fr.x))
								* smoothstep(0.25 - e, 0.25 + e, fr.y) * (1.0 - smoothstep(0.75 - e, 0.75 + e, fr.y));
							#ifdef FARFAC
							// com a fachada de longe (FarProxy): a janela acesa é a do prédio (a baia e o vão do estilo, já filtrados)
							if (vFfA.w > 0.5) { cl = ffCell + floor(vPositionW.xz / 64.0) * 7.0; lit = step(fwHash(cl), frac) * ffWin; }
							#endif
							float h2 = fwHash(cl + vec2(17.3, 5.1));
							vec3 wc = h2 < 0.55 ? vec3(1.0, 0.82, 0.55) : (h2 < 0.8 ? vec3(0.95, 0.93, 0.86) : vec3(0.72, 0.82, 1.0));
							float px = fwD * fwP.w;
							color.rgb += wc * mix(lit, frac * 0.36, smoothstep(0.9, 2.4, px)) * fwP.x * 1.3 * mix(1.0, fwL.z, fwK);
						}
						#endif`,
				};
			}
		};
	},

	dispose() {
		if (this.mesh) { this.mesh.dispose(); this.mesh = null; }
		if (this.mat) { this.mat.dispose(); this.mat = null; }
		this.on = false;
	},
};
