// ============================================================================
// TestHide — interruptor de TESTE DE DESEMPENHO (Configurações → Gráficos): esconde os PRÉDIOS e/ou as ÁRVORES para medir quanto
// eles pesam no aparelho (compare o FPS e os números do "Mostrar FPS na tela" com e sem). Não é um nível gráfico: o mundo fica
// estranho de propósito; volta ao normal ao desligar (e ao reabrir o jogo, se não for gravado ligado).
//
//   Como esconde: cada malha ganha uma CATEGORIA na criação (_phCat: 1 prédio · 2 árvore/mato) — pelo nome (fachadas, telhados,
//   lojas, acabamentos, sombra assada dos pedaços, os prédios de longe) ou marcada pelas árvores 3D (render/Trees3D.js, todas as
//   malhas que ele monta: copa, gêmea de longe, manto). Quem desenha filtra por `m._phCat & TestHide.mask`: o recorte da câmera
//   (core/Spatial.js, RenderCuller) e o mapa de sombra (core/engine.js). Nada é ligado/desligado nas malhas — os donos delas
//   (lojas, LOD das árvores, proxies de longe) seguem mexendo em setEnabled/isVisible sem conflito.
//
//   (categoria 1 prédio · 2 árvore · 4 poste)
//   PRÉDIOS = paredes e telhados (lote e 3D), fachadas 3D, lojas (vitrine e letreiro), acabamentos (antenas, ar-condicionado,
//   calhas, ponto de ônibus, quebra-molas: o lote "trim" é um só), sombra assada dos pedaços (é quase toda de prédio), os
//   prédios de longe (farProxy, skyline, luzes da cidade). ÁRVORES = toda planta 3D e a vegetação em figura (veg_hi/veg_lo:
//   capim, arbusto, pedra pequena). POSTES = os postes de rua (StreetProps: um modelo repetido por pedaço) e o brilho das lâmpadas.
// ============================================================================
const TestHide = {
	mask: 0,                                     // bits ligados = categorias escondidas (1 prédios · 2 árvores · 4 postes)
	BUILD: /^(world_(walls_|roof_|shop|trim|xtrim|btrim|ao|mach|hide_top)|walls3d_|roof_3d_|shadow(@|$)|farProxy|skyline|cityLights)/,
	TREE: /^world_veg_(hi|lo)/,
	LAMP: /^(lamps_|lampsG_|lampsSh_|lampGlow|pole_fall)/,
	cat(m) {
		if (m._phCat !== undefined) return m._phCat;
		const n = m.name || '';
		return (m._phCat = this.BUILD.test(n) ? 1 : this.TREE.test(n) ? 2 : this.LAMP.test(n) ? 4 : 0);
	},
	init(scene) {
		if (this._scene === scene) return;
		this._scene = scene;
		for (const m of scene.meshes) this.cat(m);
		scene.onNewMeshAddedObservable.add((m) => this.cat(m));        // (o nome vem no construtor: já dá para classificar)
	},
	// liga/desliga uma categoria ('buildings' | 'trees' | 'lamps') e faz quem desenha refazer as listas
	set(kind, hide, game) {
		const bit = kind === 'trees' ? 2 : kind === 'lamps' ? 4 : 1, before = this.mask;
		this.mask = hide ? this.mask | bit : this.mask & ~bit;
		if (this.mask === before) return;
		const g = game || (typeof window !== 'undefined' && window.game);
		if (g && g.scene) this.init(g.scene);
		const ge = g && g.gameEngine;
		if (ge) ge._casterVer = (ge._casterVer | 0) + 1;              // (sombra: refaz a lista dos projetores parados)
		if (g && g.renderCuller) g.renderCuller._range = '';
	},
	// quanto está escondido agora (para o teste e o relatório): malhas e triângulos
	stats(scene) {
		const s = { buildings: { meshes: 0, tris: 0 }, trees: { meshes: 0, tris: 0 }, lamps: { meshes: 0, tris: 0 } };
		for (const m of scene.meshes) {
			const c = this.cat(m); if (!c || !m.getTotalIndices) continue;
			const e = c === 1 ? s.buildings : c === 2 ? s.trees : s.lamps, k = m._thinInstanceDataStorage && m._thinInstanceDataStorage.instancesCount;
			e.meshes++; e.tris += ((m.getTotalIndices() || 0) / 3) * (k || 1);
		}
		return s;
	},
};
if (typeof window !== 'undefined') window.TestHide = TestHide;
