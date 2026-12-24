// ============================================================================
// AirLod — O NÍVEL DE DETALHE PELA DISTÂNCIA, no chão e no voo (o nome ficou de quando era só do voo).
// NO CHÃO, com a câmera de 3ª pessoa vendo até o horizonte (lod/Horizon.js — pelo aparelho), três camadas por distância do OLHO:
//   PERTO  (até R.fine)     tudo: o detalhe miúdo, os props, a vida
//   MÉDIA  (até R.mid/big)  as malhas mescladas da cidade e do terreno (paredes, telhados, ruas, chão; a vegetação até R.mid)
//   LONGA  (até o horizonte) o MAPA DE LONGE: o relevo grosso, as quadras e os prédios em caixas (lod/FarProxy.js — montado em fatias
//                          logo depois da carga) — e também onde o terreno em pedaços (map/TerrainBuilder) não chegou
// NO VOO (Config.lod.onAlt / offAlt, com histerese) as faixas crescem (Config.lod × o nível gráfico) e mais, coordenado daqui:
//   • o TERRENO em pedaços carrega num raio menor lá no alto (o mapa de longe cobre o resto);
//   • a FÍSICA: acima de Config.lod.physicsAlt o ColliderStreamer para de criar colisores (só descarta os que ficaram longe) e o
//     terreno adia os dos paredões — o avião bate em prédio e morro pela conta dele (Chopper.floorAt / Relief), não pelo Havok, e no
//     voo rápido o streaming criava e destruía corpos à toa. Descendo, tudo volta (os pendentes nascem com o orçamento de sempre);
//   • a névoa e o alcance da câmera crescem com a altitude e a velocidade (CompassCamera.setAir/_horizon — o clima e as nuvens
//     encurtam: _vis).
// Avalia a cada 0,25 s ou quando o olho anda (4 m no chão, 20 m no voo) ou o horizonte muda — as trocas de faixa são de malha inteira
// (setEnabled no mapa de longe, máscara de camada no detalhe), nunca por quadro. Num interior, tudo volta.
// `?lod=0`: sem o corte no chão (tudo até o horizonte no detalhe cheio — para comparar); `?lodvoo=0`: sem o do voo.
// Ciclo de vida: AirLod.update(dt, game) todo quadro (cria tudo na primeira vez que precisa) · refresh() · AirLod.dispose().
// ============================================================================

const AirLod = {
	active: false,                     // no voo agora
	culler: null,
	proxy: null,
	R: { fine: 240, mid: 520, big: Infinity, far: Infinity, glow: Infinity },
	stats: { active: false, ground: false, hidden: 0, items: 0, proxyOn: 0, proxyReady: false, terrainMul: 1, physicsHold: false },
	_evalT: 0,
	_eye: null,
	_lastEye: null,
	_groundOn: false,                  // as faixas estão valendo (lá fora, no chão ou no voo)

	get wanted() {
		const q = typeof location !== 'undefined' ? location.search : '';
		return !(Config.lod && Config.lod.on === false) && !/[?&]lodvoo=0\b/.test(q);
	},
	get groundWanted() { return !(typeof location !== 'undefined' && /[?&]lod=0\b/.test(location.search)); },
	// Os raios do voo pelo nível gráfico (aparelho fraco: o detalhe sai mais cedo).
	get scale() { const L = typeof Graphics !== 'undefined' ? Graphics.level : 'high'; return L === 'low' ? 0.75 : L === 'medium' ? 0.88 : L === 'hd' ? 1.2 : 1; },
	// Até onde vão as malhas grandes da cidade (m do olho) — telhados e paredes 3D (render/Roofs3D, Walls3D) cortam aqui também; além,
	// o mapa de longe. Infinity enquanto as faixas não valem (interior, LOD desligado, mapa de longe ainda montando).
	bigCut() { return this._groundOn && this.proxy && this.proxy.ready && Number.isFinite(this.R.big) ? this.R.big : Infinity; },
	// Reavalia já (Ajustes mudou o detalhe, testes).
	refresh() { this._evalT = 0; this._ver = -1; if (this._lastEye) this._lastEye.set(1e9, 0, 0); },

	update(dt, game) {
		if (!game.scene || !game.camera) return;
		const C = Config.lod, cam = game.scene.activeCamera, gc = game.camera, k = gc.airK || 0, alt = gc.airAlt || 0;
		if (!cam) return;
		const indoors = (typeof Interiors !== 'undefined' && Interiors.active) || gc.flat, ground = this.groundWanted;
		// o mapa de longe: montado em fatias logo depois da carga (o horizonte precisa dele no chão também; no voo, desde a decolagem)
		if (!indoors && (ground || k > 0)) {
			if (!this.proxy) this.proxy = new FarProxy(game.scene);
			if (!this.proxy.ready) { this.proxy.start(); this.proxy.pump(C.buildMs); }
			if (this.proxy.ready && typeof Horizon !== 'undefined' && !Horizon.proxyReady) { Horizon.proxyReady = true; this.refresh(); }
		}
		const air = this.wanted && !indoors && (this.active ? k > 0.3 && alt > C.offAlt : k > 0.5 && alt > C.onAlt);
		if (air !== this.active) this._switch(air, game);
		if (indoors || !(ground || air)) { if (this._groundOn) this._off(); return; }
		if (!this.culler) this.culler = new DetailCuller(game.scene);
		this.culler.scan(dt);
		const E = this._eye || (this._eye = new BABYLON.Vector3()), L = this._lastEye || (this._lastEye = new BABYLON.Vector3(1e9, 0, 0));
		E.copyFrom(cam.globalPosition);
		this._evalT -= dt;
		const ver = typeof Horizon !== 'undefined' ? Horizon.ver : 0;
		if (this._groundOn && this._evalT > 0 && BABYLON.Vector3.DistanceSquared(E, L) < (air ? 400 : 16) && ver === this._ver) return;
		this._groundOn = true; this._evalT = 0.25; L.copyFrom(E); this._ver = ver;
		const HR = typeof Horizon !== 'undefined' ? Horizon.R : { fine: Infinity, mid: Infinity, big: Infinity }, R = this.R, ready = !!(this.proxy && this.proxy.ready);
		if (air) {
			const s = this.scale; R.fine = Math.max(HR.fine, C.fine * s); R.mid = Math.max(HR.mid, C.mid * s); R.big = Math.max(HR.big, C.big * s);
			// à noite, o miúdo e a vegetação encolhem (lá de cima, no escuro, eles quase não aparecem): a cidade fica acesa até a borda pelas
			// janelas do mapa de longe e pelos pontos de luz (lod/CityLights.js) — o detalhe no mínimo, a luz no campo visual inteiro
			const n = typeof WindowLights !== 'undefined' ? WindowLights.state[0] : 0;
			if (n > 0.5) { R.fine = Math.min(R.fine, C.nightFine || 140); R.mid = Math.min(R.mid, C.nightMid || 320); }
			// as poças de luz dos postes: NENHUMA no voo (−1: até a mais perto sai). Num raio, elas acendiam em sequência, pedaço a pedaço,
			// conforme o avião avançava — metade da cidade com poça e metade sem. Os pontos do CityLights (todos os postes do mapa, numa
			// chamada só, até o avião) seguram a luz de forma igual em toda a vista.
			R.glow = -1;
		}
		else if (ground && !(k > 0.3 && !this.wanted)) {
			// (subindo, antes de o voo ligar, as faixas crescem junto com a névoa — a câmera vê mais longe com a altitude)
			const m = k > 0 && typeof Horizon !== 'undefined' ? Math.max(1, gc._horizon() / Math.max(1, Horizon.effective())) : 1;
			R.fine = HR.fine * m; R.mid = HR.mid * m; R.big = HR.big * m; R.glow = R.mid;
		}
		else { R.fine = R.mid = R.big = R.glow = Infinity; }                                // (no ar com o LOD do voo desligado: nada sai)
		R.far = Infinity;
		if (!ready) R.big = Infinity;                                              // (sem o mapa de longe ainda: as grandes ficam)
		this.culler.update(E, R);
		if (ready) {
			// o longe aparece um pouco antes de o detalhe sair — e, no chão, onde o terreno em pedaços não chega (na mata, além do raio
			// de carga, o chão é só ele). Fica 2,6 m abaixo do chão de verdade: onde os dois existem, o de verdade cobre.
			const T = game.gameEngine && game.gameEngine.world && game.gameEngine.world.terrain, tr = (Config.world.loadRadius || 230) * (T && T.radiusMul || 1);
			// (e só some onde o chão de verdade JÁ ESTÁ montado — TerrainBuilder.covers: no voo rápido o terreno chega atrasado e o longe
			// segura o lugar; antes ficava o buraco até o pedaço carregar)
			const cov = this._cov || (this._cov = (c) => { const TT = game.gameEngine && game.gameEngine.world && game.gameEngine.world.terrain; return !TT || TT.covers(c.x0, c.z0, c.x1, c.z1); });
			FarProxy.nearR = R.big;
			FarProxy.liftR = tr * 0.72;                                            // (the shader ends the lift at 1.35 x this: all of it is done where the terrain in pieces may end)
			this.proxy.show(E, (air ? R.big : Math.min(R.big, tr)) * 0.98, cov);
		}
		if (air) { this._terrain(game, alt > C.terrainAlt ? C.terrainMul : 1); this._physics(game, alt > C.physicsAlt); }
		this._stats();
	},
	// Dentro de um interior (Interiors.streamOutside, todo quadro): só prepara a saída — monta o mapa de longe (as malhas nascem desligadas, não
	// aparecem na sala) e a lista de malhas do detalhe. Não liga nem desliga nada. Sem isso, o mapa de longe começava a ser montado em fatias
	// só depois de o jogador sair do esconderijo (jogo novo, ou save carregado lá dentro): o engasgo e a cidade incompleta ao sair.
	prepare(dt, game) {
		if (!game.scene || !this.groundWanted) return;
		if (!this.proxy) this.proxy = new FarProxy(game.scene);
		if (!this.proxy.ready) { this.proxy.start(); this.proxy.pump(Config.lod.buildMs); }
		if (this.proxy.ready && typeof Horizon !== 'undefined' && !Horizon.proxyReady) { Horizon.proxyReady = true; this.refresh(); }
		if (!this.culler) this.culler = new DetailCuller(game.scene);
		this.culler.scan(dt);
	},

	// Num interior (ou com tudo desligado): o detalhe volta inteiro e o mapa de longe some.
	_off() {
		this._groundOn = false;
		if (this.culler) this.culler.restoreAll();
		if (this.proxy) this.proxy.hideAll();
		this._stats();
	},

	// Subiu: as faixas do voo na próxima avaliação. Desceu: as do chão de novo, e o terreno e a física voltam.
	_switch(on, game) {
		this.active = on;
		this.refresh();
		if (!on) { this._terrain(game, 1); this._physics(game, false); }
		this._stats();
	},

	_terrain(game, mul) {
		const T = game.gameEngine && game.gameEngine.world && game.gameEngine.world.terrain;
		if (T && T.radiusMul !== mul) { T.radiusMul = mul; T._last = null; }       // (refaz a lista de pedaços na próxima atualização)
	},
	_physics(game, hold) {
		const cs = game.colliderStream, T = game.gameEngine && game.gameEngine.world && game.gameEngine.world.terrain;
		if (cs) cs.hold = hold;
		if (T && T.holdColliders !== hold) { T.holdColliders = hold; if (!hold && T.flushColliders) T.flushColliders(); }
	},
	_stats() {
		const S = this.stats, cs = typeof game !== 'undefined' && game && game.colliderStream, T = typeof game !== 'undefined' && game && game.gameEngine && game.gameEngine.world && game.gameEngine.world.terrain;
		S.active = this.active; S.ground = this._groundOn && !this.active; S.hidden = this.culler ? this.culler.stats.hidden : 0; S.items = this.culler ? this.culler.stats.items : 0;
		S.proxyOn = this.proxy ? this.proxy.shown : 0; S.proxyReady = !!(this.proxy && this.proxy.ready);
		S.terrainMul = T ? T.radiusMul || 1 : 1; S.physicsHold = !!(cs && cs.hold);
	},

	dispose() {
		if (this.culler) { this.culler.dispose(); this.culler = null; }
		if (this.proxy) { this.proxy.dispose(); this.proxy = null; }
		this.active = false;
	},
};
