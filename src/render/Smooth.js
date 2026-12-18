// ============================================================================
// Smooth — GRÁFICO SUAVE (sempre ligado: o jogo é só em alta definição):
//   • resolução real do monitor: a tela é desenhada na densidade de pixels do aparelho (até Config.perf.dprCap), sem o navegador
//     ampliar a imagem (Windows a 125%/150%, telas retina) — ver GameEngine._applyScale;
//   • MSAA nas bordas da geometria (prédios, meios-fios, postes, carros 3D; 4×, 8× no preset HD): o jogo é desenhado num alvo
//     multiamostrado — o 1º pós-processamento da câmera — e resolvido na tela. Sem WebGL 2: FXAA. (Os personagens 2,5D são sprites:
//     o antisserrilhado deles é o supersampling no próprio shader — NpcArt, Config.art.npcAA);
//   • texturas do mundo (asfalto, calçada, faixas, telhados: Pixel.toTexture) com filtro trilinear e anisotrópico, e o chão do mundo
//     grande (TerrainSplat) sem a grade de 5 cm: sem o grão "serrilhado" nem pixels de tamanhos desiguais com a câmera andando;
//   • sombras com borda macia (PCF do preset: baixa no Medium, média no High, alta no HD).
// (Config.art.smooth = false ou pixelate = true, só para depurar, voltam ao de antes. O AutoQuality não mexe nele.)
// ============================================================================

const Smooth = {
	on: false,
	pp: null,              // pós-processamento do antisserrilhado (MSAA ou FXAA), o 1º da câmera

	// Ligado nos Ajustes e fora do modo pixel art.
	get wanted() { const A = Config.art; return !A.pixelate && A.smooth !== false; },

	// Aplica o estado desejado (boot, Ajustes, AutoQuality). Refaz a escala da tela (a densidade do monitor só vale com ele ligado).
	apply(game) {
		const on = this.wanted, ge = game.gameEngine;
		if (on === this.on && !!this.pp === on) return;
		this.on = on;
		if (ge && ge.resize) { ge.resize(); if (game.camera) { game.camera.fitPixelScale(ge.viewHeight); game.camera.onResize(); } }
		if (game.camera) this._antialias(game.camera.camera, ge.engine, on && !Config.art.aaOff);      // (aaOff: Ajustes › Gráficos avançados, sem antisserrilhado)
		this._textures(game.scene, on);
		if (ge && ge.shadowGenerator) { const Q = BABYLON.ShadowGenerator, k = Config.art.pcf; ge.shadowGenerator.filteringQuality = !on || k === 'low' ? Q.QUALITY_LOW : k === 'high' ? Q.QUALITY_HIGH : Q.QUALITY_MEDIUM; }      // (o PCF do preset: Medium baixo, High médio, HD alto)
		this._thaw(game.scene);
		console.log(`[GRÁFICO] suave ${on ? 'ligado' : 'desligado'}${on ? ` (${this.pp ? this.pp.name : '-'}, ${ge.engine.getRenderWidth()}×${ge.engine.getRenderHeight()})` : ''}`);
	},

	// Zoom (Game, todo quadro, com os px da tela por metro): árvores, arbustos e mobiliário de rua (PropSprites, atlas de paleta) com
	// o gráfico suave usam o bilinear à mão "nítido" — o miolo de cada pixel da arte fica duro e só a borda entre pixels é suavizada,
	// na medida do zoom (como os personagens 2,5D, NpcArt.setZoom).
	zoom(game, screenPxPerMeter) {
		const props = game.gameEngine.world && game.gameEngine.world.props;
		if (props && props.setSharp) props.setSharp(this.on ? Math.max(1, Math.round(screenPxPerMeter / Config.art.ppu * 8) / 8) : 0);
	},

	// Os materiais do mundo são congelados depois da carga (Game._freezeStaticMaterials): não reavaliam os defines (qualidade da
	// sombra) nem reenviam o uniform do chão (TerrainSplat). Trocando o ajuste no meio do jogo, descongela e congela de novo depois
	// que os shaders novos ficaram prontos.
	_thaw(scene) {
		const list = scene.materials.filter((m) => m.isFrozen);
		if (!list.length) return;
		for (const m of list) m.unfreeze();
		clearTimeout(this._refreeze);
		this._refreeze = setTimeout(() => { for (const m of list) if (!m.isFrozen) m.freeze(); }, 2000);
	},

	_antialias(cam, eng, on) {
		if (on && !this.pp) {
			if (eng.webGLVersion >= 2 && eng.getCaps().maxMSAASamples > 1) {
				this.pp = new BABYLON.PassPostProcess('msaa', 1.0, cam, BABYLON.Texture.BILINEAR_SAMPLINGMODE, eng);
				this.pp.samples = this.samples(eng);
			} else this.pp = new BABYLON.FxaaPostProcess('fxaa', 1.0, cam, BABYLON.Texture.BILINEAR_SAMPLINGMODE, eng);
			// o MSAA só vale no 1º pós-processamento (é nele que a cena é desenhada): na frente do borrão de velocidade, se houver
			if (cam._postProcesses[0] !== this.pp) { cam.detachPostProcess(this.pp); cam.attachPostProcess(this.pp, 0); }
		} else if (!on && this.pp) {
			cam.detachPostProcess(this.pp);
			this.pp.dispose();
			this.pp = null;
		}
	},

	// Amostras do MSAA: as do preset (Config.art.msaa — 4; 8 no HD), até o que a placa aceita; 8× só com a tela de até 4 Mpx (num
	// monitor 4K o alvo multiamostrado passaria de meio GB).
	samples(eng) {
		const want = Config.art.msaa || 4, px = eng.getRenderWidth() * eng.getRenderHeight(), cap = eng.getCaps().maxMSAASamples;
		if ((Config.art.aaTarget || 0) > 8) return Math.max(2, Math.min(px > 6e6 ? 4 : 8, cap));      // 16×/20×/30×: MSAA no máximo + supersampling (superK)
		return Math.max(2, Math.min(want > 4 && px > 4.2e6 ? 4 : want, cap));
	},

	// Antisserrilhado acima de 8× (16×, 20×, 30×): as amostras do MSAA (≤ 8) × o supersampling — a tela é desenhada maior e reduzida.
	// Devolve o fator de ESCALA LINEAR extra (amostras totais ≈ amostras do MSAA × k²).
	superK(eng) {
		const t = Config.art.aaTarget || 0;
		if (t <= 8 || Config.art.aaOff || !this.wanted) return 1;
		const hw = eng.webGLVersion >= 2 ? Math.max(2, Math.min(8, eng.getCaps().maxMSAASamples)) : 1;
		return Math.sqrt(t / hw);
	},

	// ALPHA-TO-COVERAGE nos materiais de alpha test (impostores das árvores, faixas da rua, grades): desenhando no alvo multiamostrado,
	// o alfa da borda vira cobertura parcial das amostras — o recorte fica macio e para de cintilar ao longe, sem misturar nem ordenar
	// (custo zero). O estado não passa pelo cache do Babylon: liga no bind do material e desliga no unbind (logo depois do draw).
	coverage(mat) {
		const gl = mat && mat.getScene().getEngine()._gl;
		if (!gl || mat._dmA2C || !gl.SAMPLE_ALPHA_TO_COVERAGE) return mat;
		mat._dmA2C = true;
		const eng = mat.getScene().getEngine();
		let on = false;
		mat.onBindObservable.add(() => {
			const rt = eng._currentRenderTarget;
			if (rt && rt.samples > 1) { gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); on = true; }
		});
		mat.onUnBindObservable.add(() => { if (on) { gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); on = false; } });
		return mat;
	},

	// Amostragem das texturas do mundo (as feitas por Pixel.toTexture com mipmaps e repetição: os ladrilhos do chão e dos telhados).
	// Atlas de sprites (sem repetição) continuam nítidos: filtrar misturaria os vizinhos no atlas.
	sampling(tex) { return this.on ? BABYLON.Texture.TRILINEAR_SAMPLINGMODE : BABYLON.Texture.NEAREST_NEAREST_MIPNEAREST; },
	_textures(scene, on) {
		for (const t of scene.textures) {
			if (!t._dmTile) continue;
			t.updateSamplingMode(this.sampling(t));
			t.anisotropicFilteringLevel = on ? Math.max(4, t._dmAniso || 1) : (t._dmAniso || 1);
		}
	},
};
