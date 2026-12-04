// ============================================================================
// Relief — o RELEVO DE VERDADE (Config.relief): o mapa de alturas do WorldMap (morros, favelas, encostas — até ~80 m) deixa de ser só
// sombreado e vira altura na tela. A física, a navegação e a lógica do jogo seguem no plano (x, z); quem DESENHA soma a altura do chão:
//   • o mundo estático: MeshBatch.build desloca cada vértice (o chão e as ruas seguem a encosta — os pisos grandes são subdivididos
//     antes); construção (MeshBatch.anchor) fica NIVELADA: a parte de cima sobe por igual (a altura do meio do lote) e só a base desce
//     até o chão — no morro, a casa ganha a parede de baixo, como um barraco em cima de pilares;
//   • árvores 3D, brilhos (GlowBatch), personagens 2,5D (SpriteActor), carros 3D (inclinados pela encosta), sombras e a câmera.
//   at(x, z)            altura do chão (m) em (x, z) — 0 com o relevo desligado (`?relevo=0`). Em cima de uma PONTE, o tabuleiro: quem
//                       anda, dirige, sangra ou brilha lá em cima sobe junto (deck). Quem está EMBAIXO dela (nadando, de barco) usa ground.
//   ground(x, z)        só o terreno (sem o tabuleiro das pontes) — o mundo estático (MeshBatch) e quem passa por baixo
//   deck(x, z)          a altura do tabuleiro de ponte em (x, z) acima do terreno (RoadPlan.bridgeH) — 0 fora dele
//   slope(x, z, dx, dz) inclinação (m/m) andando na direção (dx, dz) normalizada
// ============================================================================

const Relief = {
	get on() { return !!(Config.relief && Config.relief.on && typeof WorldMap !== 'undefined' && WorldMap.h); },
	at(x, z) {
		if (!this.on || !WorldMap.inWorld(x, z)) return 0;                 // (fora do mundo — o palco dos interiores: chão plano)
		return WorldMap.heightAt(x, z) * Config.relief.scale + RoadPlan.bridgeH(x, z);
	},
	ground(x, z) {
		if (!this.on || !WorldMap.inWorld(x, z)) return 0;
		return WorldMap.heightAt(x, z) * Config.relief.scale;
	},
	deck(x, z) { return this.on && typeof RoadPlan !== 'undefined' ? RoadPlan.bridgeH(x, z) : 0; },
	slope(x, z, dx, dz) {
		if (!this.on) return 0;
		const e = 1.5;
		return (this.at(x + dx * e, z + dz * e) - this.at(x - dx * e, z - dz * e)) / (2 * e);
	},
};
