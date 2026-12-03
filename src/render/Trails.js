// ============================================================================
// Trails — o RASTRO do GTA San Andreas em VELOCIDADE MUITO ALTA ("trails"): cada quadro novo misturado por cima do anterior. Só aparece
// dirigindo/voando rápido (de speedFrom até speedTo m/s a força sobe de 0 até `keep`); andando ou devagar, a imagem fica nítida.
// O HORIZONTE fica nítido (antes uma faixa logo abaixo dele era desfocada — o longe "sumia" num borrão): lá longe agora há prédios e
// morros (lod/Skyline.js). A força do rastro vale para 30 quadros/s e é corrigida pelo tempo do quadro. Com a gradação ligada
// (render/Lighting.js) as duas passadas do rastro só entram na cadeia em velocidade. Fica antes do CRT (render/CrtFilter.js) na cadeia.
//   Config.art.trails = { on, keep, speedFrom, speedTo }      `?blur=0` desliga.
// ============================================================================

const Trails = {
	get C() { return (Config.art && Config.art.trails) || {}; },
	get on() {
		const q = typeof location !== 'undefined' ? location.search : '';
		return this.C.on !== false && !/[?&]blur=0\b/.test(q);
	},

	_shader() {
		if (BABYLON.Effect.ShadersStore.trailsFragmentShader) return;
		BABYLON.Effect.ShadersStore.trailsFragmentShader = `
			precision highp float;
			varying vec2 vUV;
			uniform sampler2D textureSampler;     // o quadro de agora
			uniform sampler2D histSampler;        // o quadro anterior já misturado (a saída da passada 'trailsHist')
			uniform float keep;                   // quanto do quadro anterior fica (0..1) - só em velocidade alta
			void main(void) {
				vec3 now = texture2D(textureSampler, vUV).rgb;
				gl_FragColor = vec4(keep > 0.0 ? mix(now, texture2D(histSampler, vUV).rgb, keep) : now, 1.0);
			}`;
	},

	// A velocidade do que o jogador dirige/pilota (m/s), ou 0 a pé.
	_speed() {
		const g = typeof game !== 'undefined' ? game : null;
		if (!g) return 0;
		if (g.mode === 'car' && g.activeCar) return Math.abs(g.activeCar.speed || 0);
		if (g.mode === 'heli' && g.chopper) return Math.abs(g.chopper.speed || 0);
		return 0;
	},

	// camera: a câmera do jogo; engine: o BABYLON.Engine.
	// Duas passadas: 'trails' mistura o quadro com o HISTÓRICO; 'trailsHist' copia o resultado — a textura dela é o histórico do quadro
	// seguinte e a entrada do que vem depois (o CRT).
	attach(camera, engine) {
		if (!this.on) return null;
		this._shader();
		const scene = camera.getScene();
		const mix = new BABYLON.PostProcess('trails', 'trails', ['keep'], ['histSampler'], 1.0, camera, BABYLON.Texture.BILINEAR_SAMPLINGMODE, engine, false);
		const hist = new BABYLON.PassPostProcess('trailsHist', 1.0, camera, BABYLON.Texture.BILINEAR_SAMPLINGMODE, engine, false);
		const C = this.C, base = Math.max(0, Math.min(0.9, C.keep !== undefined ? C.keep : 0.5));
		const s0 = C.speedFrom || 25, s1 = Math.max(s0 + 1, C.speedTo || 40);
		// Com a gradação (render/Lighting.js) na cadeia, o RASTRO (as duas passadas abaixo: misturar com o quadro anterior e guardar o
		// resultado) só entra enquanto o carro está rápido — parado, a pé ou devagar, são duas passadas de tela cheia a menos por quadro.
		const merged = typeof Lighting !== 'undefined' && !!Lighting.grade;
		let frames = 0, k = 0, attached = true, idle = 0;
		const detach = () => {
			camera.detachPostProcess(hist); camera.detachPostProcess(mix); attached = false;
			const P = camera._postProcesses;                                                  // (o Babylon deixa null no lugar: tira, para não acumular)
			for (let i = P.length - 1; i >= 0; i--) if (!P[i]) P.splice(i, 1);
		};
		const attach = () => {
			const at = camera._postProcesses.indexOf(Lighting.head);                        // (logo antes da gradação e do brilho: depois do antisserrilhado, se houver)
			if (at < 0) { camera.attachPostProcess(mix); camera.attachPostProcess(hist); }
			else { camera.attachPostProcess(mix, at); camera.attachPostProcess(hist, at + 1); }
			attached = true; frames = 0;
		};
		if (merged) detach();
		scene.onBeforeRenderObservable.add(() => {
			if (this.off) { if (attached && merged) detach(); return; }       // (modo seguro: core/SafeMode.js)
			const dt = Math.min(0.2, engine.getDeltaTime() / 1000);
			const t = Math.max(0, Math.min(1, (this._speed() - s0) / (s1 - s0))), want = t * t * (3 - 2 * t);
			k += (want - k) * Math.min(1, dt * 4);
			if (merged) {
				idle = k < 0.01 ? idle + dt : 0;
				if (!attached && k >= 0.01) attach();
				else if (attached && idle > 1) detach();
			}
			this._k = k;
		});
		mix.onApply = (effect) => {
			effect.setTextureFromPostProcessOutput('histSampler', hist);
			const dt = Math.min(0.2, engine.getDeltaTime() / 1000);
			effect.setFloat('keep', frames++ < 2 || this._k < 0.01 ? 0 : Math.pow(base * this._k, dt * 30));      // (os 2 primeiros quadros: o histórico ainda está vazio)
		};
		mix.onSizeChangedObservable.add(() => { frames = 0; });                       // (janela mudou de tamanho: histórico novo, vazio)
		return mix;
	},
};
