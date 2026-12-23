// ============================================================================
// NpcGLB — os NPCs em modelos 3D de verdade (assets/personagens/*.glb: cada um com o esqueleto do herói posto por
// tools/glb_rig/rig.cjs), no lugar do boneco do gerador. Ver docs/personagens-3d.md ("NPCs em GLB").
//
// Poucos modelos, INÚMERAS pessoas:
//   • MODELOS: mulher, mulher idosa, homem magro, homem gordo e homem idoso. O TIPO do NPC escolhe o modelo (a vovó, a idosa; o senhor,
//     o idoso; o torcedor, o gordo…) e, onde cabe, a variante sorteia (parte dos trabalhadores é gorda). O sorteio é fixo pela variante.
//     O homem magro ainda tem cinco versões JÁ VESTIDAS (bermuda e camiseta, regata, casaco, sem camisa, sunga), escolhidas pelo
//     contexto em que a pessoa aparece — praia, corrida, frio, ida ao trabalho (dressFor).
//   • CORES: a textura do modelo é repintada com as cores da ficha da variante (NpcData.variantSpec: pele, cabelo, blusa, calça,
//     tênis, chapéu). A mesma NPC tem sempre as mesmas cores.
//   • ROUPA: o tipo diz o traje (com opções sorteadas pela variante): manga curta, comprida (casaco, moletom, terno, social), regata,
//     sem camisa, biquíni; calça, bermuda, sunga, vestido (a saia é uma peça de malha presa ao quadril e às coxas); e chapéus (boné,
//     pescador, chapéu de aba, de praia, gorro), presos ao osso da cabeça. A pintura troca a cor de cada pedaço do corpo (a textura é
//     separada uma vez em regiões — pele, cabelo, blusa, calça, tênis — e em partes do corpo pelo osso de cada triângulo).
//   • JEITO DE ANDAR: o do gerador (o idoso já anda com o clipe walk_old), com um ajuste por modelo no retarget (HeroGLBRig._style):
//     idoso curvado e de joelho dobrado; gordo de pernas e braços abertos, balançando o tronco.
// Fica no gerador: o traficante mascarado fora dos bondes e os NPCs de longe (o nível de detalhe
// mais leve — pequenos na tela, o boneco de poucos triângulos basta).
// Config.art.char3d.npcGlb = false (ou ?npcglb=0) desliga.
// ============================================================================

const NpcGLB = {
	get on() {
		const q = typeof location !== 'undefined' ? location.search : '';
		if (/[?&]npcglb=0\b/.test(q)) return false;
		const C = (typeof Config !== 'undefined' && Config.art && Config.art.char3d) || {};
		return C.npcGlb !== false && typeof HeroGLB !== 'undefined' && typeof NpcData !== 'undefined' && NpcData.ok && typeof AssetIO !== 'undefined' && AssetIO.available;
	},
	// Os NPCs em GLB a QUALQUER distância (o boneco do gerador não volta: era ele que "pipocava" na troca de longe para perto). De longe,
	// a malha de resolução reduzida (HeroGLB.reduced): LOD_TRIS = os triângulos no nível L2 e no L3 do Char3D.
	LOD_TRIS: [2000, 900],

	// Os modelos. hairLight: cabelo grisalho (claro) na textura; style: o ajuste do andar (HeroGLBRig._style); chest: a altura do peito
	// (fração da altura — a faixa do biquíni).
	MODELS: {
		mulher: { url: './assets/personagens/mulher_base.glb', chest: [0.67, 0.75] },
		mulher_idosa: { url: './assets/personagens/mulher_idosa.glb', hairLight: true, style: 'old', chest: [0.66, 0.74] },
		homem_magro: { url: './assets/personagens/homem_magro.glb' },
		homem_gordo: { url: './assets/personagens/homem_gordo.glb', style: 'heavy' },
		homem_idoso: { url: './assets/personagens/homem_idoso.glb', hairLight: true, style: 'old' },
		// Os homens magros JÁ VESTIDOS (dressed: a roupa vem modelada; a pintura só troca as cores — ver DRESSED e dressFor)
		homem_magro_trabalho: { url: './assets/personagens/homem_magro_trabalho.glb', dressed: { top: 'tee', legs: 'shorts' } },
		homem_magro_regata: { url: './assets/personagens/homem_magro_regata.glb', dressed: { top: 'tank', legs: 'shorts' } },
		homem_magro_casaco: { url: './assets/personagens/homem_magro_casaco.glb', dressed: { top: 'long', legs: 'pants' }, longTop: true },
		homem_magro_semcamisa: { url: './assets/personagens/homem_magro_semcamisa.glb', dressed: { top: 'bare', legs: 'shorts' } },
		homem_magro_sunga: { url: './assets/personagens/homem_magro_sunga.glb', dressed: { top: 'bare', legs: 'swim' } },
		// (longTop: o casaco desce até o quadril — o tronco todo é blusa; hairLight: o cabelo da textura é grisalho)
		// As mulheres JÁ VESTIDAS (print: a chance de manter a estampa original do pano em vez de pintar de uma cor)
		mulher_bikini: { url: './assets/personagens/mulher_bikini.glb', dressed: { top: 'bikini', legs: 'bikini' }, print: 0.4 },
		mulher_vestido: { url: './assets/personagens/mulher_vestido.glb', dressed: { top: 'tee', legs: 'dress' } },
		mulher_casaco: { url: './assets/personagens/mulher_casaco.glb', dressed: { top: 'long', legs: 'pants' }, longTop: true, hairLight: true },
		mulher_shorts: { url: './assets/personagens/mulher_shorts.glb', dressed: { top: 'tank', legs: 'shorts' } },
		// O MANEQUIM (careca, de biquíni): a base para medir e encaixar cabelos novos; não sai nas ruas por enquanto
		mulher_careca: { url: './assets/personagens/mulher_careca.glb', dressed: { top: 'bikini', legs: 'bikini' }, print: 0.4, mannequin: true },
		// FARDAS e coletes (uniform: a textura fica como veio — só a pele é pintada no tom da pessoa; ver FORCE e _forced)
		soldado_exercito: { url: './assets/personagens/soldado_exercito.glb', dressed: { top: 'long', legs: 'pants' }, uniform: true, head: 1.26 },
		pm_bope: { url: './assets/personagens/pm_bope.glb', dressed: { top: 'long', legs: 'pants' }, uniform: true, head: 1.17 },
		pm_balaclava: { url: './assets/personagens/pm_balaclava.glb', dressed: { top: 'long', legs: 'pants' }, uniform: true, head: 1.22 },
		pm_mulher: { url: './assets/personagens/pm_mulher.glb', dressed: { top: 'long', legs: 'pants' }, uniform: true, head: 1.28 },
		mototaxi: { url: './assets/personagens/mototaxi.glb', dressed: { top: 'tee', legs: 'pants' }, uniform: true },
		// O PROTAGONISTA de cueca (nude: a roupa inteira é pintada por cima do corpo pela peça vestida — HeroGLB.lookOf, _wearNude)
		heroi: { url: './assets/personagens/heroi_base.glb', nude: true },
		pm_homem: { url: './assets/personagens/pm_homem.glb', dressed: { top: 'long', legs: 'pants' }, uniform: true, head: 1.3 },
		// OS BANDIDOS (band: o pano amarrado na cabeça ganha a cor da facção — verde o C.V, vermelho o C.P.C; ver GANG)
		bandido_flamengo: { url: './assets/personagens/bandido_flamengo.glb', dressed: { top: 'tee', legs: 'shorts' }, uniform: true, band: true, head: 1.16 },
		bandido_vasco: { url: './assets/personagens/bandido_vasco.glb', dressed: { top: 'tee', legs: 'shorts' }, uniform: true, band: true, head: 1.17 },
		bandido_playboy: { url: './assets/personagens/bandido_playboy.glb', dressed: { top: 'tee', legs: 'pants' }, uniform: true },
		// (bandOn: a peça na cor da facção não é o pano da cabeça — a bermuda de um, o moletom do outro — e é achada pela parte do corpo, a altura e a cor do pixel; nunca é pele)
		bandido_01: { url: './assets/personagens/bandido_01.glb', dressed: { top: 'bare', legs: 'shorts' }, uniform: true, band: true, bandOn: (pt, y) => y > 0.27 && y < 0.515 && (pt === 3 || pt === 7 || pt === 8) },
		bandido_02: { url: './assets/personagens/bandido_02.glb', dressed: { top: 'long', legs: 'pants' }, uniform: true, band: true, bandOn: (pt, y, r, g) => y > 0.35 && g > r * 1.3 },
		// SERVIÇOS (skinAt: onde a cor de pele é mesmo pele — não a flanela laranja, a bermuda cáqui, a sandália, a jaqueta vermelha)
		socorrista: { url: './assets/personagens/socorrista.glb', dressed: { top: 'tee', legs: 'pants' }, uniform: true },
		flanelinha: { url: './assets/personagens/flanelinha.glb', dressed: { top: 'tee', legs: 'shorts' }, uniform: true, skinAt: (pt, y, r, g) => g < r * 0.74 && ((pt !== 3 && pt !== 7) || y < 0.32) },
		motoboy: { url: './assets/personagens/motoboy.glb', dressed: { top: 'long', legs: 'pants' }, uniform: true, skinAt: (pt, y, r, g) => g > r * 0.42 && g < r * 0.8 && (pt === 1 || pt === 6 || (pt === 5 && y < 0.46)) },
	},
	// (head: a cabeça em escala no osso — as fardas e os bandidos de camisa de time vieram com a cabeça menor que a dos civis; medido
	//  pelo alto da cabeça acima do osso dela: civis ~0,154 da altura, PM ~0,118, soldado 0,122, BOPE/balaclava 0,13, bandidos 0,132.
	//  O corpo encolhe o que a cabeça cresceu — fitH —, para a altura da pessoa não mudar. ?glbhead=0 desliga, para comparar.)
	// Quem usa farda: o tipo do gerador → o modelo. (PM homem fica no gerador; na OPERAÇÃO na favela — PoliceOperation, ator._op —
	// metade da tropa vai de balaclava; quem pilota mototáxi — Bikes.actor, ator._mototaxi — veste o colete.)
	FORCE: { exercito: 'soldado_exercito', bope_capacete: 'pm_bope', bope_touca: 'pm_balaclava', pm_policial: 'pm_homem', pm_policial_f: 'pm_mulher', socorrista: 'socorrista', civil_motoboy: 'motoboy' },
	OP_BALACLAVA: 0.5,
	// Os traficantes armados dos bondes (GangManager, ator._gang = { f: facção, d: fundura no morro 0..1 }): na entrada e na borda da
	// favela metade é playboy; mais para dentro, quase todos são da FAVELA (camisa de time, sem camisa ou moletom). Uma peça de cada um —
	// o pano na cabeça, a bermuda ou o moletom — é da cor da facção.
	GANG: { favela: ['bandido_flamengo', 'bandido_vasco', 'bandido_01', 'bandido_02'], playboyEdge: 0.5, playboyIn: 0.15, edge: 0.4, color: { cv: [46, 160, 67] }, rival: [200, 36, 36] },
	_forced(a, I) {
		let id = this.FORCE[I.type] || null, band = null;
		if (a._gang) {
			if (a._glbSeed == null) a._glbSeed = Math.random();
			const G = this.GANG, r = (this._hash('gang:' + I.type + '#' + I.v + ':' + a._glbSeed) % 1000) / 1000, pb = (a._gang.d || 0) < G.edge ? G.playboyEdge : G.playboyIn;
			id = r < pb ? 'bandido_playboy' : G.favela[Math.floor((r - pb) / (1 - pb) * G.favela.length)];
			band = G.color[a._gang.f] || G.rival;
		}
		if (a._op) { if (a._glbSeed == null) a._glbSeed = Math.random(); if ((this._hash('op:' + I.type + '#' + I.v + ':' + a._glbSeed) % 1000) / 1000 < this.OP_BALACLAVA) id = 'pm_balaclava'; }
		if (a._mototaxi) id = 'mototaxi';
		if (a._flanelinha) id = 'flanelinha';                              // (npc/Flanelinhas.js)
		// (UNIFORME sem modelo próprio — o frentista, world/GasStation.js: ator._uniforme = { model, cloth, bottom, hatC, shoe }, cores [r, g, b])
		if (a._uniforme) { const U = a._uniforme; return { model: U.model, top: 'tee', legs: 'pants', hat: 'cap', w: 1, cores: { cloth: U.cloth, bottom: U.bottom, hatC: U.hatC, shoe: U.shoe } }; }
		const M = id && this.MODELS[id];
		return M ? { model: id, top: M.dressed.top, legs: M.dressed.legs, hat: null, w: 1, uniform: true, band: M.band ? band : null } : null;
	},

	// O TRAJE de cada tipo. model: o modelo (ou [modelo, chance de gordo] para os homens comuns); w: largura; top / legs / hat: opções
	// (a variante sorteia uma de cada lista; chapéu null = sem; pair: a parte de baixo acompanha a de cima, na mesma posição da lista).
	//   top: tee (manga curta) · long (manga comprida: casaco, moletom, terno, social) · tank (regata) · bare (sem camisa) · bikini
	//   legs: pants · shorts · swim (sunga) · bikini · dress (vestido: a cor da blusa e a saia de malha)
	//   hat: cap · bucket (pescador) · fedora (chapéu de aba) · sunhat (de praia) · beanie (gorro)
	TYPES: {
		civil_trabalhador: { model: ['homem_magro', 0.35], top: ['tee', 'tee', 'long'], legs: ['pants'], hat: [null, null, 'cap'] },
		civil_senhor: { model: 'homem_idoso', top: ['long', 'tee'], legs: ['pants'], hat: ['fedora', null] },
		civil_praia: { model: 'mulher', top: ['bikini', 'tank'], legs: ['bikini', 'shorts'], pair: true, hat: [null, 'sunhat'] },
		civil_executiva: { model: 'mulher', top: ['long'], legs: ['pants', 'dress'] },
		civil_turista: { model: ['homem_magro', 0.45], top: ['tee'], legs: ['shorts'], hat: ['cap', 'bucket', 'sunhat'] },
		civil_estudante: { model: 'homem_magro', w: 0.96, top: ['tee', 'long'], legs: ['pants'] },
		civil_ambulante: { model: ['homem_magro', 0.35], top: ['tee', 'tank'], legs: ['shorts'], hat: ['cap', 'bucket', null] },
		civil_black_power: { model: 'mulher', top: ['tee', 'tank'], legs: ['pants', 'dress', 'shorts'] },
		civil_entregador: { model: 'homem_magro', top: ['long'], legs: ['pants'], hat: ['beanie'] },
		civil_torcedor: { model: 'homem_gordo', top: ['tee'], legs: ['shorts'], hat: [null, 'bucket'] },
		civil_banhista: { model: ['homem_magro', 0.3], w: 1.05, top: ['bare'], legs: ['swim', 'shorts'] },
		civil_corredora: { model: 'mulher', w: 0.96, top: ['tank'], legs: ['shorts'], hat: [null, 'cap'] },
		civil_executivo: { model: ['homem_magro', 0.3], top: ['long'], legs: ['pants'] },
		civil_vovo: { model: 'mulher_idosa', top: ['long', 'tee'], legs: ['dress', 'pants'], hat: [null, null, 'sunhat'] },
		civil_skatista: { model: 'homem_magro', w: 0.96, top: ['long', 'tee'], legs: ['shorts', 'pants'], hat: ['cap', 'beanie'] },
		civil_mano: { model: 'homem_magro', top: ['tee', 'tank'], legs: ['shorts'], hat: ['bucket', 'cap'] },
		civil_chanel: { model: 'mulher', top: ['tee', 'long'], legs: ['pants', 'dress'] },
		civil_trancas: { model: 'mulher', w: 1.08, top: ['tee', 'tank'], legs: ['shorts', 'dress'] },
		civil_topete: { model: 'homem_magro', w: 0.95, top: ['tee', 'long'], legs: ['pants'] },
		civil_repartido: { model: 'homem_idoso', top: ['long'], legs: ['pants'], hat: [null, 'fedora'] },
		trafic_fuzil: { model: 'homem_magro', top: ['tank', 'bare'], legs: ['shorts'], hat: ['cap'] },
		trafic_pistola: { model: 'homem_magro', top: ['tee'], legs: ['shorts'] },
		academia_m: { model: 'homem_magro', w: 1.08, top: ['tank'], legs: ['shorts'] },
		academia_f: { model: 'mulher', top: ['tank'], legs: ['pants', 'shorts'] },
		loja_homem: { model: ['homem_magro', 0.35], top: ['tee'], legs: ['pants'] },
		loja_mulher: { model: 'mulher', top: ['tee', 'long'], legs: ['pants', 'dress'] },
		loja_jovem: { model: 'homem_magro', w: 0.95, top: ['long', 'tee'], legs: ['shorts'] },
		loja_executivo: { model: 'homem_magro', top: ['long'], legs: ['pants'] },
		loja_executiva: { model: 'mulher', top: ['long'], legs: ['pants', 'dress'] },
		loja_senhor: { model: 'homem_idoso', top: ['tee', 'long'], legs: ['pants'], hat: [null, 'fedora'] },
		loja_atendente: { model: 'homem_magro', top: ['tee'], legs: ['pants'] },
		loja_atendente_f: { model: 'mulher', top: ['tee'], legs: ['pants'] },
	},

	_hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; },
	// O modelo e o traje do tipo / variante (fixo): { model, top, legs, hat, w } — ou null (fica no gerador). Também serve ao NPC.js (o
	// passo do gordo), com o GLB ligado ou não.
	pick(type, v) {
		const T = this.TYPES[type];
		if (!T) return null;
		const h = this._hash(type + '#' + v), r = (k) => (this._hash(h + ':' + k) % 997) / 997;
		const one = (L, k) => (L && L.length ? L[Math.floor(r(k) * L.length) % L.length] : null);
		const model = Array.isArray(T.model) ? (r(0) < T.model[1] ? 'homem_gordo' : T.model[0]) : T.model;
		const top = one(T.top, 1), legs = T.pair ? T.legs[T.top.indexOf(top)] || T.legs[0] : one(T.legs, 2);
		return { model, top, legs, hat: one(T.hat, 3), w: model === 'homem_gordo' ? 1 : T.w || 1 };
	},

	// OS MODELOS JÁ VESTIDOS: trocam o modelo base (homem magro, mulher) pelo de roupa modelada conforme a pessoa e a hora em que ela
	// aparece —
	//   homem: bermuda e camiseta (quem vai trabalhar, de manhã e no fim da tarde, no centro e na periferia); regata (quem corre ou treina;
	//          um pouco em qualquer lugar); casaco (à noite e com chuva); sem camisa e sunga (praia e mar);
	//   mulher: biquíni (praia e mar); vestido (qualquer lugar); casaco (à noite e com chuva); shorts (qualquer lugar, mais quem corre e a
	//          academia).
	// Sorteado UMA vez por pessoa (guardado no ator até ela reaparecer em outro lugar — NPC.relocate): não troca de roupa no meio da cena.
	// NA AREIA (Footprints.isSand, ou quem nada / toma sol): 90% dos homens de sunga ou sem camisa e TODA mulher de biquíni — os
	// modelos sem traje de banho modelado (gordo, idosos) ganham a sunga / o biquíni pintado; no calçadão (orla) a roupa é variada.
	SAND_SWIM: 0.9,
	dressFor(P, I, a) {
		const k = I.type + '#' + I.v;
		if (!a._glbOut) a._glbOut = new Map();                                  // (por desenho: quem veste outro por um tempo e volta, volta igual)
		if (a._glbOut.has(k)) return a._glbOut.get(k);
		const C = this.ctxOf(a);
		if (a._glbSeed == null) a._glbSeed = Math.random();
		const rr = (s) => (this._hash(k + ':' + s + ':' + a._glbSeed) % 1000) / 1000, r = rr('m'), r2 = rr('h');
		if (P.model !== 'homem_magro' && P.model !== 'mulher') {
			let o = P;
			const fem = /^mulher/.test(P.model);
			if (C.sand && (fem || rr('a') < this.SAND_SWIM)) o = Object.assign({}, P, fem ? { top: 'bikini', legs: 'bikini' } : { top: 'bare', legs: 'swim' }, { hat: P.hat === 'sunhat' || P.hat === 'cap' || P.hat === 'bucket' ? P.hat : null });
			a._glbOut.set(k, o);
			return o;
		}
		const W = P.model === 'mulher' ? this.outfitWeightsF(I.type, C) : this.outfitWeights(I.type, C);
		let tot = 0;
		for (const id in W) tot += W[id];
		let x = r * tot, pick = P.model;
		for (const id in W) { x -= W[id]; if (x < 0) { pick = id; break; } }
		let out = P;
		if (pick !== P.model) {
			const M = this.MODELS[pick], D = M.dressed;
			out = { model: pick, top: D.top, legs: D.legs, hat: this._hatFor(pick, P, r2, C), w: 1, print: !!(M.print && rr('p') < M.print) };
		}
		a._glbOut.set(k, out);
		return out;
	},
	_hatFor(id, P, r, C) {
		switch (id) {
			case 'homem_magro_casaco': case 'mulher_casaco': return r < 0.4 ? 'beanie' : P.hat === 'cap' ? 'cap' : null;
			case 'homem_magro_regata': return r < 0.3 ? 'cap' : null;
			case 'mulher_shorts': return r < 0.25 ? 'cap' : null;
			case 'homem_magro_trabalho': return P.hat === 'cap' || P.hat === 'bucket' ? P.hat : null;
			case 'mulher_bikini': return r < 0.3 ? 'sunhat' : null;
			case 'mulher_vestido': return C.beach && r < 0.35 ? 'sunhat' : null;
		}
		return null;
	},
	// Onde e quando a pessoa aparece: o papel dela (corre, toma sol, nada), o bairro, a hora e a chuva.
	ctxOf(a) {
		const N = a._npc, g = typeof window !== 'undefined' ? window.game : null, p = (N && N.position) || (a.mesh && a.mesh.position);
		let biome = null, district = null;
		if (p && typeof CityGrid !== 'undefined' && CityGrid._blockAtPoint) { const b = CityGrid._blockAtPoint(p.x, p.z); if (b) { biome = b.biome; district = b.district; } }
		const dn = g && g.dayNight, h = dn ? dn.hour : 12, rain = typeof Weather !== 'undefined' && Weather.cur ? Weather.cur.k : 0;
		const role = N ? N.role : null;
		const sand = role === 'swim' || role === 'sun' || !!(p && typeof Footprints !== 'undefined' && Footprints.isSand && Footprints._sand && Footprints.isSand(p.x, p.z));
		return {
			sand,
			role, biome, district, hour: h, night: dn ? dn.night || 0 : 0, rain,
			beach: role === 'sun' || role === 'swim' || biome === 'beach' || biome === 'resort',
			jog: role === 'jog', commute: (h >= 5.5 && h < 10) || (h >= 16.5 && h < 19.5),
			city: biome === 'downtown' || biome === 'commercial' || district === 'favela' || biome === 'residential' || biome === 'industrial',
		};
	},
	WORKERS: /civil_trabalhador|loja_atendente|civil_ambulante|civil_mano|loja_homem|civil_estudante|civil_topete|trafic_pistola/,
	// Os pesos de cada traje (homem_magro: o modelo base com a roupa pintada, como antes). Os já vestidos são a maioria: têm ~2.500
	// triângulos, o base 9.141 — o base fica para o que eles não cobrem (terno, calça social, roupa de turista...).
	outfitWeights(type, C) {
		const W = { homem_magro: 0.35, homem_magro_trabalho: 0, homem_magro_regata: 0.2, homem_magro_casaco: 0, homem_magro_semcamisa: 0, homem_magro_sunga: 0 };
		if (C.sand) { W.homem_magro = 0.5; W.homem_magro_regata = 0.5; W.homem_magro_sunga = 4.5; W.homem_magro_semcamisa = 4.5; return W; }      // (90% de banho)
		if (type === 'civil_banhista' || C.role === 'swim' || C.role === 'sun') { W.homem_magro = 0.15; W.homem_magro_sunga = C.role === 'sun' ? 2.5 : 3; W.homem_magro_semcamisa = 3; W.homem_magro_regata = 0.5; return W; }
		if (C.jog || type === 'academia_m') { W.homem_magro = 0.3; W.homem_magro_regata = 4; W.homem_magro_semcamisa = C.beach ? 1.5 : 0.2; return W; }
		if (C.beach) { W.homem_magro_semcamisa = 1.5; W.homem_magro_sunga = 0.8; W.homem_magro_regata = 0.8; }
		if (type === 'trafic_fuzil') W.homem_magro_semcamisa += 1;
		const cold = Math.max(Math.min(1, C.night * 1.2), C.rain > 0.03 ? 1 : 0);
		if (cold > 0.3 && !C.beach) W.homem_magro_casaco = 2.2 * cold + (C.rain > 0.03 ? 1 : 0);
		if (this.WORKERS.test(type)) W.homem_magro_trabalho = 1.4 * (C.city ? 1.3 : 1) * (C.commute ? 1.6 : 1);
		else if (!/executivo/.test(type)) W.homem_magro_trabalho = C.city && C.commute ? 0.5 : 0.25;
		if (/executivo/.test(type)) { W.homem_magro = 3; W.homem_magro_regata = 0; }
		return W;
	},

	// Os pesos de cada traje da mulher (mulher: o modelo base com a roupa pintada, como antes).
	outfitWeightsF(type, C) {
		const W = { mulher: 0.4, mulher_bikini: 0, mulher_vestido: 0.7, mulher_casaco: 0, mulher_shorts: 0.6 };
		if (C.sand) return { mulher: 0, mulher_bikini: 1, mulher_vestido: 0, mulher_casaco: 0, mulher_shorts: 0 };                           // (biquíni, sempre)
		if (type === 'civil_praia' || C.role === 'swim' || C.role === 'sun') { W.mulher = 0.4; W.mulher_bikini = C.role === 'swim' ? 6 : 4; W.mulher_shorts = 0.6; W.mulher_vestido = 0.3; return W; }
		if (C.jog || type === 'academia_f' || type === 'civil_corredora') { W.mulher = 0.4; W.mulher_shorts = 4; W.mulher_vestido = 0; return W; }
		if (C.beach) { W.mulher_bikini = 1.5; W.mulher_shorts += 0.6; }
		const cold = Math.max(Math.min(1, C.night * 1.2), C.rain > 0.03 ? 1 : 0);
		if (cold > 0.3 && !C.beach) { W.mulher_casaco = 2.2 * cold + (C.rain > 0.03 ? 1 : 0); W.mulher_shorts *= 0.4; }
		if (/executiva/.test(type)) { W.mulher = 2.5; W.mulher_vestido = 1.2; W.mulher_shorts = 0; }
		return W;
	},

	// O tipo e a variante do ator (pela linha da paleta dele): { type, v, spec } — null se não for NPC do gerador.
	identOf(a) {
		if (typeof NpcArt === 'undefined' || !a || !a.npcType) return null;
		const row = a.npcRow | 0;
		if (!this._rowKey || this._rowN !== NpcArt._rows.size) {          // (linha → chave "tipo#variante", refeito quando nascem linhas)
			this._rowKey = new Map();
			for (const [k, r] of NpcArt._rows) this._rowKey.set(r, k);
			this._rowN = NpcArt._rows.size;
		}
		const k = this._rowKey.get(row);
		if (!k) return null;
		const parts = String(k).split('#'), v = +parts[parts.length - 1] || 0;
		return { type: parts[0], v, spec: NpcArt._rowSpec.get(k) || null };
	},

	// A cada quadro, para cada NPC 3D (Char3DActor com paleta), antes do lugar dela: liga, troca ou solta o GLB.
	// PRÉ-CARGA (na 1ª vez que um NPC pede GLB): todos os modelos, um a cada 0,15 s — o arquivo, as regiões da textura (a pintura fica
	// pronta antes de alguém precisar) e as malhas reduzidas. Quem aparece depois já monta no mesmo quadro, sem esperar.
	// PRÉ-CARGA SEM TRAVAR: cada modelo custa ~150–250 ms de processador (as regiões da textura, a separação das roupas e as duas
	// malhas reduzidas) — antes eram todos em ~3 s, logo ao sair na rua (o jogo engasgava). Agora começa PRE_DELAY s depois e faz uma
	// etapa por vez, num momento ocioso do navegador (requestIdleCallback), PRE_GAP s entre um modelo e outro. Quem aparece na tela
	// antes disso carrega na hora (ensure), como sempre.
	PRE_DELAY: 6, PRE_GAP: 1.2,
	_idle(fn) { if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout: 3000 }); else setTimeout(fn, 120); },
	preload(scene) {
		if (this._pre) return;
		this._pre = true;
		const ids = Object.keys(this.MODELS).filter((id) => id !== 'heroi');
		const next = (i) => setTimeout(() => step(i + 1), this.PRE_GAP * 1000);
		const step = (i) => {
			if (i >= ids.length || scene.isDisposed) return;
			const id = ids[i];
			HeroGLB.load(this.MODELS[id].url).then((D0) => this._idle(() => {
				try {
					const D = D0 && HeroGLB.lite(D0);
					if (!D || scene.isDisposed) { next(i); return; }
					D._model = id;
					const red = (k, n = 0) => {                                        // (as reduzidas depois das regiões: separa as peças)
						if (k >= this.LOD_TRIS.length) { next(i); return; }
						if (k === 0 && !D._npcBase && D.color && n < 40) { setTimeout(() => red(k, n + 1), 150); return; }
						this._reduceLater(scene, D, this.LOD_TRIS[k]); red(k + 1);      // (in pump() steps)
					};
					this._base(scene, D);
					red(0);
				} catch (e) { console.warn('[NpcGLB] pré-carga:', id, e); next(i); }
			}), () => next(i));
		};
		setTimeout(() => step(0), this.PRE_DELAY * 1000);
	},
	// Does this NPC get a GLB (asked before the first ensure())?
	wants(C3) {
		const I = this.on && this.identOf(C3.actor);
		return !!(I && I.spec && (this._forced(C3.actor, I) || this.pick(I.type, I.v)));
	},
	ensure(C3) {
		if (!this._pre && this.on) this.preload(C3.scene);
		const a = C3.actor, key = (a.npcType || '') + ':' + (a.npcRow | 0) + (a._flanelinha ? ':flanelinha' : '');
		if (C3._glbKey === key) return;
		C3._glbKey = key;
		const I = this.identOf(a), F = I && I.spec && this._forced(a, I), P0 = F || (I && I.spec && this.pick(I.type, I.v)), P = F || (P0 && this.dressFor(P0, I, a));
		C3._glbHold = !!(this.on && P);                                     // (vai ganhar um GLB: o boneco do gerador não aparece enquanto ele monta)
		if (!this.on || !P) { if (C3.glb) this._park(C3); return; }
		const look = this.lookOf(I.spec, P);
		if (C3.glb && C3.glb.modelId === P.model) {
			if (this._mats.has(look.key)) this._dress(C3.glb, look);
			else { C3.glb._dressing = true; this._jobs.push({ C3, it: this._redressSteps(C3, C3.glb, key, look) }); }      // (a new outfit: painted in steps, hidden meanwhile)
			return;
		}
		if (C3.glb) this._park(C3);                                         // (another model: the rig goes back to the pool, not to the bin)
		if (C3._glbWait) { C3._glbKey = null; return; }
		C3._glbWait = true;
		HeroGLB.load(this.MODELS[P.model].url).then((D0) => this._jobs.push({ C3, it: this._buildSteps(C3, key, D0, P, look) }), () => { C3._glbWait = false; });
	},
	// BUILD STREAMING. Building a GLB NPC costs ~10 ms of CPU (painting the outfit texture is most of it; then the skeleton, the mesh
	// and LOD clones, the clothes). So: NPCs inside the 3D radius ask for their model even while off screen (Char3DActor.update), and
	// the build is a list of small steps (the paint goes in pixel slices) run by pump() under a per-frame budget (BUILD_MS), on-screen
	// NPCs first. A model is ready before the camera turns to its NPC, and no single frame pays for a whole build.
	BUILD_MS: 3, BUILD_MS_LOW: 2,                                           // (ms per frame for the queued builds; LOW = weak devices)
	BUILD_FRAC: 0.12, BUILD_MS_MAX: 12, BUILD_MS_RUSH: 5,                   // (a slow frame gets a share of its own length, up to MAX: no backlog; RUSH = driving fast: a slow frame must not get slower)
	PAINT_SLICE: 32768,                                                     // (pixels painted per step: 1/8 of a 512 x 512 texture)
	_jobs: [], _bgTick: 0,
	*_buildSteps(C3, key, D0, P, look) {
		const D = D0 && HeroGLB.lite(D0);                                   // (o esqueleto enxuto: 50 ossos — HeroGLB.lite)
		const stale = () => !D || !C3.actor || C3.root.isDisposed() || C3.glb || C3._glbKey !== key;
		const drop = () => { C3._glbWait = false; if (C3._glbKey !== key) C3._glbKey = null; };
		if (stale()) { drop(); return; }
		D._model = P.model;
		yield* this._materialSteps(C3.scene, D, look);                      // (1. the painted outfit, in slices)
		yield;
		if (stale()) { drop(); return; }
		try {
			// 2. the rig: a parked one of the same model (no new skeleton, no clone) or a new one
			const parked = this._unpark(P.model, C3);
			const R = (C3.glb = parked || new HeroGLBRig(C3.scene, C3, D, { name: 'npc_glb', lods: this.LOD_TRIS, material: this.material(C3.scene, D, look) }));
			R.modelId = P.model;
			R.lodLater = (n) => this._reduceLater(C3.scene, D, n);
			R.lodWarm = (m) => this._warmLater(m);
			if (!parked) this._headFit(R, D, this.MODELS[P.model].head);
			R.style = /[?&]glbstyle=0\b/.test(location.search) ? null : this.MODELS[P.model].style || null;          // (?glbstyle=0: sem o ajuste do andar)
			R.hold = true;                                                     // (até a textura pintada chegar: nada na tela — nem o boneco do gerador, nem o GLB cru)
			const t0 = performance.now(); R.gate = (C) => !R._dressing && (!!(R.material && R.material.diffuseTexture) || !D.color || performance.now() - t0 > 4000);      // (sem textura no arquivo, ou ela não chega em 4 s: mostra assim mesmo)
			R.half = !!Config.perf.halfFar && !/[?&]glbhalf=0\b/.test(location.search); R._ph = (Math.random() * 2) | 0;      // (pose a meia taxa a média distância só no aparelho fraco — halfFar: a 30 FPS a meia taxa aparece como animação travada; ?glbhalf=0 desliga)
			C3._glbWait = false;
			yield;
			if (C3.glb !== R || R.C3 !== C3 || C3._glbKey !== key || !C3.actor) return;      // (the body went to another NPC meanwhile)
			this._dress(R, look);                                              // (3. the clothes: material, skirt and hat)
			this._warmFade([R.mesh, ...(R.extras || [])]);
			yield;
			if (C3.glb !== R || R.C3 !== C3 || C3._glbKey !== key || !C3.actor) return;
			for (const n of R.lodTris || []) { yield* HeroGLB.reducedSteps(C3.scene, D, n); yield; }      // (the reduced meshes, once per model, in steps: R.sync() only clones)
			if (C3.glb !== R || R.C3 !== C3 || C3._glbKey !== key || !C3.actor) return;
			if (R.lodTris && C3.model) R._lod(C3.model);                      // (4. the LOD clone for the current distance — not on the first frame on screen)
		} catch (e) { C3._glbWait = false; console.warn('[NpcGLB] não montou o NPC:', e); this.failed = true; }
	},
	// The FADING shader (an NPC appearing at the edge of the life radius is drawn with visibility < 1: another shader) starts
	// compiling here, off screen, the first time each kind of mesh shows up — not in the frame of the first fade.
	_fadeWarm: new Set(),
	_fadeKey(m) {
		const mat = m && m.material;
		if (!mat || !m.subMeshes || !m.subMeshes.length) return null;
		const k = (m.skeleton ? 's' : '') + (mat.diffuseTexture ? 't' : '') + m.getVerticesDataKinds().join();      // (the LOD meshes carry other attributes: another shader)
		return this._fadeWarm.has(k) ? null : k;
	},
	// On the loading screen: the shaders every GLB NPC uses (textured body, plain skirt/hat; whole and fading; even and uneven scale), on a throwaway skinned
	// triangle. Where the browser cannot compile in parallel, linking them during the game was a 40–50 ms frame.
	async warm(scene) {
		if (!this.on) return;
		const sk = new BABYLON.Skeleton('npcWarm', 'npcWarm', scene), I = BABYLON.Matrix.Identity();
		new BABYLON.Bone('b', sk, null, I);
		const tex = BABYLON.RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene, false, false), drop = [];
		for (const uv of [true, false]) {
			const m = new BABYLON.Mesh('npcWarm', scene), v = new BABYLON.VertexData(), mat = this._newMat(scene);
			v.positions = [0, 0, 0, 1, 0, 0, 0, 1, 0]; v.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1]; v.indices = [0, 1, 2];
			if (uv) { v.uvs = [0, 0, 1, 0, 0, 1]; mat.diffuseTexture = tex; }
			v.matricesIndices = new Array(12).fill(0); v.matricesWeights = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
			v.applyToMesh(m); m.skeleton = sk; m.material = mat;
			drop.push(m, mat);
			for (const k of [1, 1.1]) {                                       // (taller than wide: Babylon uses another shader)
				m.scaling.y = k; m.computeWorldMatrix(true);
				for (const al of [1, 0.5]) { m.visibility = al; await new Promise((ok) => { setTimeout(ok, 4000); mat.forceCompilation(m, ok); }); }
			}
		}
		for (const o of drop) o.dispose();
		tex.dispose(); sk.dispose();
	},
	_newMat(scene) {
		const mat = new BABYLON.StandardMaterial('npc_glb_mat', scene);
		mat.specularColor = new BABYLON.Color3(0.06, 0.06, 0.06); mat.specularPower = 24; mat.backFaceCulling = false;
		return mat;
	},
	// A LOD mesh switched in: its fading shader in a background step (not in the frame of the switch).
	_warmLater(m) {
		if (!this._fadeKey(m)) return;
		this._jobs.push({ C3: this._BG, it: (function* (self) { yield; if (!m.isDisposed()) self._warmFade([m]); })(this) });
	},
	_warmFade(meshes) {
		for (const m of meshes) {
			const k = this._fadeKey(m);
			if (!k) continue;
			this._fadeWarm.add(k);
			const mat = m.material;
			const v = m.visibility;
			m.visibility = 0.5;
			try { mat.forceCompilation(m); } catch (e) { /* (compiled when it fades) */ }
			m.visibility = v;
		}
	},
	*_redressSteps(C3, R, key, look) {
		try { yield* this._materialSteps(C3.scene, R.D, look); } finally { R._dressing = false; }
		if (C3.glb === R && R.C3 === C3 && C3._glbKey === key && C3.actor) this._dress(R, look);
	},
	pump(scene) {
		const J = this._jobs;
		if (!J.length) return;
		const shown = J.findIndex((j) => j.C3.shown);
		if (shown < 0 && (this._bgTick ^= 1)) return;                         // (only off-screen builds: one step every other frame)
		const ms = Config.perf.halfFar ? this.BUILD_MS_LOW : this.BUILD_MS, dt = scene ? scene.getEngine().getDeltaTime() : 0;
		const budget = shown < 0 ? 0 : Math.min(typeof Rush !== 'undefined' && Rush.on ? this.BUILD_MS_RUSH : this.BUILD_MS_MAX, Math.max(ms, dt * this.BUILD_FRAC)), t0 = performance.now();
		const held = new Set();                                              // (jobs waiting for the worker: not again this frame)
		do {
			let k = J.findIndex((j) => j.C3 === this._URGENT && !held.has(j));      // (a model's regions first: its NPCs wait for them)
			if (k < 0) k = J.findIndex((j) => j.C3.shown && !held.has(j));          // (then on screen)
			if (k < 0) k = J.findIndex((j) => !held.has(j));
			if (k < 0) break;
			let done = true;
			try { const r = J[k].it.next(); done = r.done; if (r.value === 'wait') held.add(J[k]); } catch (e) { J[k].C3._glbWait = false; console.warn('[NpcGLB] build step:', e); }
			if (done) J.splice(k, 1);
		} while (J.length && performance.now() - t0 < budget);
		this.waiting = held.size;
	},
	waiting: 0,                                                             // (jobs of the last pump that only wait for the painter)
	// THE PAINTER: the regions of a model and the painted pixels are pure arithmetic over 512 x 512 pixels (~5 to 15 ms each) — they run
	// in a Worker (npcPaintWorker.js, which imports this same file). A job posts its request and yields 'wait' until the answer
	// arrives. No Worker (or it broke, or a synchronous caller): the same functions run here, in slices.
	PAINT_ASKS: 3,                                                          // (requests in flight: few, so who is on screen goes first)
	_wk: undefined, _wkOut: new Map(), _wkN: 0, _sync: false,
	_painter() {
		if (this._wk !== undefined) return this._wk;
		this._wk = null;
		if (typeof Worker === 'undefined' || /[?&]glbworker=0\b/.test(location.search)) return null;
		try {
			const w = new Worker('./src/art/npcPaintWorker.js');
			w.onmessage = (e) => { const r = this._wkOut.get(e.data.n); this._wkOut.delete(e.data.n); if (r) { r.done = true; r.out = e.data.out; } };
			w.onerror = (e) => {
				console.warn('[NpcGLB] painter worker failed, painting on the main thread:', e.message);
				this._wk = null; w.terminate();
				for (const r of this._wkOut.values()) r.done = true;
				this._wkOut.clear();
			};
			this._wk = w;
		} catch (e) { /* (no Worker here: the main thread paints) */ }
		return this._wk;
	},
	*_ask(msg) {                                                            // → the answer, or null (paint here)
		if (this._sync || !this._painter()) return null;
		while (this._wkOut.size >= this.PAINT_ASKS) yield 'wait';
		if (!this._wk) return null;
		const r = { done: false, out: null };
		this._wkOut.set((msg.n = ++this._wkN), r);
		this._wk.postMessage(msg);
		while (!r.done) yield 'wait';
		return r.out;
	},
	// RIG POOL: an NPC that changes model (its 3D body was handed to someone else — Char3D._pool) parks its rig here instead of
	// destroying it; the next NPC of that model takes it (a new parent, new clothes) for the price of a material swap.
	RIG_POOL_PER_MODEL: 4,
	_rigs: new Map(),
	_park(C3) {
		const R = C3.glb;
		C3.glb = null;
		if (!R) return;
		const list = this._rigs.get(R.modelId) || [];
		if (list.length >= this.RIG_POOL_PER_MODEL || R.conv.isDisposed()) { R.dispose(); return; }
		R._show(false);
		R.conv.parent = null;
		R.C3 = null;
		list.push(R);
		this._rigs.set(R.modelId, list);
	},
	_unpark(modelId, C3) {
		const list = this._rigs.get(modelId);
		const R = list && list.pop();
		if (!R) return null;
		R.C3 = C3;
		R.conv.parent = C3.root;
		R._on = false;
		R.conv.setEnabled(false);
		R._restOf = null;                                                   // (another body: the rest pose is measured again)
		const g = C3.actor.mesh.renderingGroupId;
		for (const m of [R.mesh, ...(R.lodMeshes || []), ...(R.extras || [])]) if (m) m.renderingGroupId = g;
		return R;
	},
	_headFit(R, D, k) {
		if (!k || k === 1 || R.headBone === undefined || /[?&]glbhead=0\b/.test(location.search)) { R.headK = 1; R.fitH = 1; return; }
		let top = 0; for (let i = 1; i < D.pos.length; i += 3) top = Math.max(top, D.pos[i]);
		R.headK = k; R.fitH = top / (top + (k - 1) * Math.max(0, top - R.Pb[R.headBone][1]));
	},
	_dress(R, look) {
		R.shape = { w: look.w, h: R.fitH || 1 };
		const m = this.material(R.mesh.getScene(), R.D, look);
		if (R.material !== m || R.mesh.material !== m) { for (const x of R.lodMeshes || [R.mesh]) if (x) x.material = m; R.material = m; }
		if (!R.look || R.look.parts !== look.parts) NpcGLBWear.fit(R, look);
		R.look = look;
	},

	// As cores da ficha (um tom de cada rampa de 5), o traje e o porte. key: a textura; parts: as peças de malha.
	lookOf(spec, P) {
		const PAL = NpcData.PAL, hex = NpcData.hexrgb, pick = (name, fb, t = 3) => hex((PAL[name] || PAL[fb] || PAL.cinza)[t]);
		const L = {
			model: P.model, top: P.top, legs: P.legs, hat: P.hat, w: P.w,
			skin: pick(spec.skin, 'pele_parda', 2), hair: pick(spec.hair_color, 'preto', 2), cloth: pick(spec.top_color, 'branco', 3),
			bottom: pick(spec.bottom_color, 'jeans', 2), shoe: pick(spec.shoe_color, 'tenis_branco', 3), hatC: pick(spec.hat_color, 'roupa_preta', 2),
		};
		// (biquíni e sunga: uma cor de praia — a da calça costuma ser jeans; o tom mais vivo da blusa)
		if (P.legs === 'bikini' || P.legs === 'swim') L.bottom = pick(spec.top_color, 'azul', 2);
		if (P.top === 'bare' || P.top === 'bikini') L.cloth = P.top === 'bikini' ? L.bottom : L.cloth;
		if (P.hat && !spec.hat_color) L.hatC = pick(spec.bottom_color, 'roupa_preta', 2);
		const dressed = !!(this.MODELS[P.model] || {}).dressed;
		if (dressed && P.legs === 'dress') L.bottom = L.cloth;                       // (o vestido modelado: uma peça, uma cor)
		L.print = !!P.print;
		L.uniform = !!P.uniform;                                                    // (farda: só a pele pintada)
		L.band = P.band || null;                                                    // (bandido: a peça na cor da facção)                                                        // (a estampa original do pano: só pele e cabelo pintados)
		if (P.cores) Object.assign(L, P.cores);
		L.skirt = P.legs === 'dress' && !dressed;                                   // (a saia de malha: só no vestido pintado)
		L.key = [P.model, P.top, P.legs, L.print ? 'estampa' : '', L.uniform ? 'farda' : '', L.band ? 'pano' + L.band.join('.') : '', ...[L.skin, L.hair, L.cloth, L.bottom, L.shoe].map((c) => c.join('.'))].join('|');
		L.parts = [P.model, L.skirt ? 'saia:' + L.cloth.join('.') : '', P.hat ? P.hat + ':' + L.hatC.join('.') : ''].join('|');
		return L;
	},

	// ---------------------------------------------------------------- texturas e materiais por combinação
	_mats: new Map(),     // key → { mat, look, D } (as menos usadas saem acima de MAX_MATS)
	get MAX_MATS() { return Config.perf.halfFar ? 48 : 96; },                 // (1,4 MB cada; a cidade cheia tem ~70 roupas à vista: com 48 era repintar sem parar)
	material(scene, D, look) { return this._run(this._materialSteps(scene, D, look)); },
	_run(it) {
		const was = this._sync;
		this._sync = true;                                                   // (all at once: never waits for the worker)
		try { let r = it.next(); while (!r.done) r = it.next(); return r.value; } finally { this._sync = was; }
	},
	// The material of a look, as steps (the paint in slices — BUILD STREAMING); material() runs them all at once.
	*_materialSteps(scene, D, look) {
		let e = this._mats.get(look.key);
		if (e && !e.mat.isDisposed) { this._mats.delete(look.key); this._mats.set(look.key, e); return e.mat; }       // (vai para o fim: usada agora)
		const base = this._base(scene, D);
		const tex = base ? yield* this._paintSteps(scene, base, look) : null;
		e = this._mats.get(look.key);
		if (e && !e.mat.isDisposed) { if (tex) tex.dispose(); return e.mat; }      // (built meanwhile by a synchronous caller)
		const mat = this._newMat(scene);
		mat.diffuseTexture = tex;
		e = { mat, look, D };
		this._mats.set(look.key, e);
		while (this._mats.size > this.MAX_MATS) {
			const [k, old] = this._mats.entries().next().value;
			if (Object.values(old.mat.meshMap).some(Boolean)) { this._mats.delete(k); this._mats.set(k, old); break; }      // (em uso: fica)
			this._mats.delete(k); if (old.mat.diffuseTexture) old.mat.diffuseTexture.dispose(); old.mat.dispose();
		}
		return mat;
	},
	// A textura do modelo em pixels + o MAPA DE REGIÕES (uma vez por modelo). A imagem chega depois: até lá o NPC usa a textura como veio
	// (sem pintura); quem pintou cedo é refeito quando ela chega.
	_base(scene, D) {
		if (D._npcBase !== undefined) return D._npcBase;
		D._npcBase = null;
		if (!D.color || typeof document === 'undefined') return null;
		const img = new Image(), url = URL.createObjectURL(new Blob([D.color.bytes], { type: D.color.mime }));
		img.onload = () => { URL.revokeObjectURL(url); this._jobs.push({ C3: this._URGENT, it: this._baseSteps(scene, D, img) }); };      // (in pump() steps — BUILD STREAMING)
		img.src = url;
		return null;
	},
	// (the regions, then the outfits already made for this model, repainted: all in pump() steps)
	*_baseSteps(scene, D, img) {
		try {
			D._npcBase = yield* this._regionSteps(D, img);
			for (const e of [...this._mats.values()]) {
				if (e.D !== D || e.mat.isDisposed) continue;
				const tex = yield* this._paintSteps(scene, D._npcBase, e.look);
				if (e.mat.isDisposed) { tex.dispose(); continue; }
				const old = e.mat.diffuseTexture; e.mat.diffuseTexture = tex; if (old) old.dispose();
			}
		} catch (err) { console.warn('[NpcGLB] regiões:', err); }
	},
	_URGENT: { shown: true }, _BG: { shown: false },
	_reduceLater(scene, D, n) {                                             // (a reduced mesh asked by a LOD switch: in steps, not in the frame)
		const k = n + (D._npcBase ? 'r' : '');
		if (!D._redQ) D._redQ = new Set();
		if (D._redQ.has(k)) return;
		D._redQ.add(k);
		this._jobs.push({ C3: this._BG, it: (function* () { try { yield* HeroGLB.reducedSteps(scene, D, n); } finally { D._redQ.delete(k); } })() });
	},                                               // (a job no NPC owns that NPCs on screen wait for: full budget)
	// PARTES DO CORPO pelo osso que mais puxa o triângulo: 1 cabeça · 2 tronco · 3 quadril · 4 braço · 5 antebraço · 6 mão · 7 coxa ·
	// 8 canela · 9 pé.
	PART_OF: [[/Head|Facial|Eye|Neck/, 1], [/Spine|Waist|Clavicle/, 2], [/Hip|Pelvis|BoneRoot/, 3], [/Upperarm|Elbow/, 4], [/Forearm/, 5],
		[/Hand|Pinky|Ring|Mid|Index|Thumb/, 6], [/Thigh|Knee/, 7], [/Calf/, 8], [/Foot|Toe/, 9]],
	// Regiões (pela cor do pixel e a parte): 0 resto · 1 pele · 2 cabelo · 3 blusa · 4 calça · 5 tênis. Guarda por pixel a classe, a
	// parte, a altura (fração) e a cor média de cada região (a base da conta da pintura).
	_regions(D, img) { return this._run(this._regionSteps(D, img)); },
	*_regionSteps(D, img) {
		const S = 512, c = document.createElement('canvas');
		c.width = c.height = S;
		const g = c.getContext('2d', { willReadFrequently: true });
		g.drawImage(img, 0, 0, S, S);
		const px = g.getImageData(0, 0, S, S).data;
		yield;
		const id = D._paintId || (D._paintId = ++this._wkN);
		const B = yield* this._ask({ id, px, D: { pos: D.pos, uv: D.uv, idx: D.idx, ji: D.ji, jw: D.jw, joints: D.joints.map((j) => ({ name: j.name })), _model: D._model } });
		if (B) return Object.assign(B, { D, id });                          // (id: the worker keeps its own copy under it)
		return yield* this._regionPixels(D, px);
	},
	*_regionPixels(D, px) {                                                 // (yields between slices: pump() spreads it over frames)
		const M = this.MODELS[D._model] || {}, S = 512;
		let top = 0;
		for (let i = 1; i < D.pos.length; i += 3) top = Math.max(top, D.pos[i]);
		const partOfJ = D.joints.map((j) => { for (const [re, p] of this.PART_OF) if (re.test(j.name)) return p; return 2; });
		// (each pixel: the body part and the height of the triangle over it — rasterized here, in steps, with a 0.75 px margin like the
		// old canvas stroke; the canvas drew everything in one go when its pixels were read)
		const I = D.idx, P = D.pos, U = D.uv, JI = D.ji, JW = D.jw, acc = new Float32Array(10), slice = this.PAINT_SLICE;
		const ptA = new Uint8Array(S * S), hyA = new Uint8Array(S * S), EDGE = 0.75;
		yield;
		for (let t = 0; t < I.length; t += 3) {
			if (t && t % 384 === 0) yield;                                   // (128 triangles a step)
			acc.fill(0);
			for (let e = 0; e < 3; e++) { const v = I[t + e]; for (let q = 0; q < 4; q++) acc[partOfJ[JI[v * 4 + q]]] += JW[v * 4 + q]; }
			let pt = 1;
			for (let p = 2; p < 10; p++) if (acc[p] > acc[pt]) pt = p;
			const a = I[t], b = I[t + 1], d = I[t + 2], y = (P[a * 3 + 1] + P[b * 3 + 1] + P[d * 3 + 1]) / (3 * top), yv = Math.round(Math.max(0, Math.min(1, y)) * 255);
			const ax = U[a * 2] * S, ay = U[a * 2 + 1] * S, bx = U[b * 2] * S, by = U[b * 2 + 1] * S, cx = U[d * 2] * S, cy = U[d * 2 + 1] * S;
			const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
			if (Math.abs(area) < 1e-9) continue;
			const sg = area > 0 ? 1 : -1, E = [[ax, ay, bx, by], [bx, by, cx, cy], [cx, cy, ax, ay]].map(([px, py, qx, qy]) => { const l = Math.hypot(qx - px, qy - py) || 1; return [px, py, (qx - px) * sg / l, (qy - py) * sg / l]; });
			const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 1)), x1 = Math.min(S - 1, Math.ceil(Math.max(ax, bx, cx) + 1));
			const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - 1)), y1 = Math.min(S - 1, Math.ceil(Math.max(ay, by, cy) + 1));
			for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
				const X = xx + 0.5, Y = yy + 0.5;
				let inside = true;
				for (const [px, py, dx, dy] of E) if (dx * (Y - py) - dy * (X - px) < -EDGE) { inside = false; break; }
				if (inside) { const i = yy * S + xx; ptA[i] = pt; hyA[i] = yv; }
			}
		}
		const cls = new Uint8Array(S * S), part = new Uint8Array(S * S), hy = new Uint8Array(S * S);
		const sum = Array.from({ length: 6 }, () => [0, 0, 0, 0]), h7 = new Uint8Array(S * S);      // (h7: a peça na cor da facção — o pano na cabeça ou a do bandOn)
		yield;
		for (let i = 0; i < S * S; i++) {
			if (i && i % slice === 0) yield;
			const r = px[i * 4] / 255, gg = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255, pt = ptA[i], y = hyA[i] / 255;
			part[i] = pt; hy[i] = hyA[i];
			const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), sat = mx > 0 ? (mx - mn) / mx : 0, lum = 0.3 * r + 0.59 * gg + 0.11 * b;
			const head = pt === 1, legs = pt === 3 || pt === 7 || pt === 8, body = pt === 2 || pt === 4 || pt === 5;
			let k = 0;
			if (M.bandOn && M.bandOn(pt, y, r, gg, b)) h7[i] = 1;                                                              // (bandido: a bermuda ou o moletom da facção)
			if (M.dressed) {                                                                                                   // (já vestido: o que não é pele nem cabelo é roupa)
				if (r > gg && gg >= b * 0.85 && sat > 0.28 && mx > 0.18 && r - b > 0.12 && (!M.band || M.bandOn || gg > r * 0.42) && (!M.skinAt || M.skinAt(pt, y, r, gg))) k = 1;     // (bandido: o vermelho da camisa não é pele)
				else if (head && !M.band && (y > 0.84 || lum < 0.2) && lum < 0.3 && sat < 0.5 && r + 0.02 >= b) k = 2;      // (bandido: o escuro da cabeça é o pano amarrado, não cabelo)
				else if (head && M.hairLight && y > 0.8 && lum > 0.42 && sat < 0.2) k = 2;                                    // (cabelo: preto ou castanho — o capuz azul-escuro não)
				else if (head) { k = 7; if (!M.bandOn) h7[i] = y > 0.86 ? 1 : 0; }                                                          // (o pano: do queixo para cima)                                                                                          // (na cabeça: capuz / gola ou detalhe do rosto)
				else if (pt === 9) k = 5;
				else if (pt >= 2 && pt <= 8 && pt !== 6) k = 6;                                                                // (blusa ou calça: decidido abaixo pela cor)
				cls[i] = k;
				continue;
			}
			if (r > gg && gg >= b * 0.85 && sat > 0.28 && mx > 0.18 && r - b > 0.12) k = 1;                                     // pele (alaranjada)
			else if (head && y > 0.84 && (lum < 0.3 ? sat < 0.5 : M.hairLight && lum > 0.42 && sat < 0.2)) k = 2;              // cabelo
			else if ((body || pt === 3) && lum > 0.5 && sat < 0.25) k = 3;                                                    // blusa (clara)
			else if ((legs || pt === 2) && b > r + 0.02 && lum < 0.5 && lum > 0.02) k = 4;                                   // calça (azul-escura)
			else if (pt === 9 && lum > 0.5 && sat < 0.25) k = 5;                                                              // tênis (claro)
			cls[i] = k;
			if (k) { const s = sum[k]; s[0] += r; s[1] += gg; s[2] += b; s[3]++; }
		}
		yield;
		if (M.dressed && M.print) { this._printIslands(cls, S); yield; }
		if (M.dressed) { yield* this._splitCloth(px, cls, part, sum, M.longTop, hy); yield; }
		// (as bordas das regiões — o pixel misturado na costura — ficavam sem região: o pixel cercado por uma região entra nela; duas passadas)
		for (let it = 0; it < 2; it++) {
			const nc = cls.slice();
			for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
				if (x === 1 && y % 128 === 0) yield;
				const i = y * S + x;
				if (cls[i]) continue;
				const cnt = [0, 0, 0, 0, 0, 0];
				for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cnt[cls[i + dy * S + dx]]++;
				let best = 0;
				for (let k = 1; k < 6; k++) if (cnt[k] > cnt[best] || (best === 0 && cnt[k] >= 4)) best = k;
				if (best && cnt[best] >= 4) nc[i] = best;
			}
			cls.set(nc);
		}
		const avg = sum.map((s) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : [1, 1, 1]));
		// (a pele de cada parte do corpo tem o seu claro médio: o rosto vem mais escuro que os braços na textura — cada parte conta
		// a sombra em relação à média dela, e o tom fica igual no corpo todo)
		const ps = new Float64Array(10), pn = new Float64Array(10);
		for (let i = 0; i < S * S; i++) if (cls[i] === 1) { ps[part[i]] += 0.3 * px[i * 4] / 255 + 0.59 * px[i * 4 + 1] / 255 + 0.11 * px[i * 4 + 2] / 255; pn[part[i]]++; }
		const lum = avg.map((c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]), skinL = Array.from(ps, (v, p) => (pn[p] > 200 ? v / pn[p] : lum[1]));
		return { S, px, cls, part, hy, h7, avg, lum, skinL, nude: !!M.nude, chest: M.chest || [0.68, 0.76], dressed: !!M.dressed, D };
	},
	// A roupa do modelo já vestido (classe 6 provisória) vira blusa (3) ou calça (4): no tronco, conforme a cor se parece mais com a do pano
	// dos braços e do tronco ou com a das coxas e canelas (a barra da camiseta, o cós da bermuda); braço é blusa, perna é calça. Sem camisa
	// (pouco pano em cima), tudo é a peça de baixo. Na cabeça (7), o que tem a cor da blusa é o capuz ou a gola; o resto fica como veio. Refaz a soma das cores de todas as classes (a média da pintura).
	// A ESTAMPA (flores laranja no biquíni): o pixel "de pele" cercado de pano (numa janela de 9×9, mais pano que pele) é pano.
	_printIslands(cls, S) {
		const R = 4, W = S + 1, ic = new Int32Array(W * W), is = new Int32Array(W * W);
		for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
			const i = y * S + x, j = (y + 1) * W + x + 1;
			ic[j] = (cls[i] === 6) + ic[j - 1] + ic[j - W] - ic[j - W - 1];
			is[j] = (cls[i] === 1) + is[j - 1] + is[j - W] - is[j - W - 1];
		}
		const box = (A, x0, y0, x1, y1) => A[y1 * W + x1] - A[y0 * W + x1] - A[y1 * W + x0] + A[y0 * W + x0];
		const out = [];
		for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
			const i = y * S + x;
			if (cls[i] !== 1) continue;
			const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(S, x + R + 1), y1 = Math.min(S, y + R + 1);
			if (box(ic, x0, y0, x1, y1) > box(is, x0, y0, x1, y1)) out.push(i);
		}
		for (const i of out) cls[i] = 6;
	},
	*_splitCloth(px, cls, part, sum, longTop, hy) {                        // (steps: the 7 x 7 passes are the heavy part)
		const n = cls.length;
		// As AMOSTRAS de cada peça: blusa = o pano dos braços e do peito (alto do tronco); calça = o pano das coxas e canelas. Cada peça vira
		// uma gaussiana de cor (média e covariância): a sombra do pano branco (cinza, sem matiz) continua blusa e o azul-marinho da bermuda
		// continua calça, mesmo quando os dois têm o mesmo claro — a borda segue a costura pintada na textura, pixel a pixel.
		const G = () => ({ n: 0, s: [0, 0, 0], q: [0, 0, 0, 0, 0, 0] }), gT = G(), gL = G();
		const add = (g, i) => { const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2]; g.n++; g.s[0] += r; g.s[1] += gg; g.s[2] += b; g.q[0] += r * r; g.q[1] += r * gg; g.q[2] += r * b; g.q[3] += gg * gg; g.q[4] += gg * b; g.q[5] += b * b; };
		for (let i = 0; i < n; i++) {
			if (cls[i] !== 6) continue;
			const p = part[i];
			if (p === 4 || p === 5 || (p === 2 && hy[i] > 0.64 * 255)) add(gT, i);
			else if (p === 7 || p === 8) add(gL, i);
		}
		const top = gT.n > 0.08 * (gT.n + gL.n) && gT.n > 400;
		const fit = (g) => {                                                       // (média e a inversa da covariância, com um piso de ruído)
			const N = g.n || 1, m = g.s.map((v) => v / N), q = g.q.map((v) => v / N);
			const c = [q[0] - m[0] * m[0] + 60, q[1] - m[0] * m[1], q[2] - m[0] * m[2], q[3] - m[1] * m[1] + 60, q[4] - m[1] * m[2], q[5] - m[2] * m[2] + 60];
			const [a, b, d, e, f, k] = c, A = e * k - f * f, B = -(b * k - d * f), C = b * f - d * e, det = a * A + b * B + d * C || 1;
			const inv = [A / det, B / det, C / det, (a * k - d * d) / det, -(a * f - b * d) / det, (a * e - b * b) / det];
			return { m, inv, ld: Math.log(Math.abs(det)) };
		};
		const fT = fit(gT), fL = fit(gL);
		const nll = (F, i) => {
			const x = px[i * 4] - F.m[0], y = px[i * 4 + 1] - F.m[1], z = px[i * 4 + 2] - F.m[2], v = F.inv;
			return x * (v[0] * x + v[1] * y + v[2] * z) + y * (v[1] * x + v[3] * y + v[4] * z) + z * (v[2] * x + v[4] * y + v[5] * z) + F.ld;
		};
		yield;
		for (let i = 0; i < n; i++) {
			if (cls[i] === 6) { const p = part[i]; cls[i] = !top || p === 8 ? 4 : p === 4 || p === 5 || (longTop && (p === 2 || p === 3 || p === 7) && hy[i] > 0.455 * 255) ? 3 : nll(fL, i) < nll(fT, i) ? 4 : 3; }      // (a barra da blusa puxa o osso da coxa: lá também vale a cor)
			else if (cls[i] === 7) cls[i] = top && (px[i * 4] - fT.m[0]) ** 2 + (px[i * 4 + 1] - fT.m[1]) ** 2 + (px[i * 4 + 2] - fT.m[2]) ** 2 < 3 * 55 * 55 ? 3 : 0;      // (na cabeça: o capuz ou a gola, perto da cor da blusa)
		}
		// (o pixel solto ou a manchinha — sombra, dobra ou risco no meio da peça — fica com a maioria em volta: janela 7×7, duas passadas,
		// só entre blusa e calça; a borda de verdade, que separa duas áreas grandes, não se mexe)
		const S = Math.round(Math.sqrt(n)), R = 3;
		for (let it = 0; it < 2; it++) {
			const nc = cls.slice();
			for (let y = R; y < S - R; y++) for (let x = R; x < S - R; x++) {
				if (x === R && y % 32 === 0) yield;
				const i = y * S + x, k = cls[i];
				if (k !== 3 && k !== 4) continue;
				let c3 = 0, c4 = 0;
				for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const c = cls[i + dy * S + dx]; if (c === 3) c3++; else if (c === 4) c4++; }
				if (k === 3 && c4 > 2.2 * c3) nc[i] = 4; else if (k === 4 && c3 > 2.2 * c4) nc[i] = 3;
			}
			cls.set(nc);
		}
		for (let k = 0; k < 6; k++) sum[k].fill(0);
		for (let i = 0; i < n; i++) { const k = cls[i]; if (k) { const s = sum[k]; s[0] += px[i * 4] / 255; s[1] += px[i * 4 + 1] / 255; s[2] += px[i * 4 + 2] / 255; s[3]++; } }
	},
	// O que cada pixel VESTE no traje (0 como veio · 1 pele · 2 cabelo · 3 blusa · 4 calça · 5 tênis). k: a região do pixel na textura.
	// O corpo de cueca VESTIDO pela peça (nada de roupa na textura): o tronco é a blusa (sem camisa: pele), o braço só na manga, o
	// quadril e a coxa a calça (bermuda ou calça), a canela só na calça comprida, o pé o tênis (chinelo: pele — a sola é fina); a cabeça
	// e as mãos ficam como vieram (o cabelo, a pele).
	// (Os cortes do tronco e das pernas são por ALTURA — fração da altura do modelo, NUDE_Y —, não pelo osso: a borda fica reta.)
	NUDE_Y: { neck: 0.815, waist: 0.555, shorts: 0.37, sole: 0.035 },
	_wearNude(k, part, y, look) {
		if (k === 2) return 2;
		const top = look.top, legs = look.legs, Y = this.NUDE_Y;
		if (part === 4 || part === 5) return top === 'long' || (top === 'tee' && part === 4) ? 3 : 1;
		if (part === 6) return k === 1 ? 1 : 0;
		if (part === 1 || y >= Y.neck) return k === 1 ? 1 : 0;
		if (y >= Y.waist) return top === 'bare' ? 1 : 3;                          // tronco: a blusa
		if (part === 9 || y < Y.sole * 3) return look.flip ? (y < Y.sole ? 5 : 1) : 5; // pé: tênis (chinelo: só a sola)
		if (legs === 'pants') return 4;
		return y >= Y.shorts ? 4 : 1;                                             // bermuda até acima do joelho
	},
	_wear(k, part, y, look, B) {
		if (k === 0) { if (part === 4 || part === 5) k = 1; else if (part === 7 || part === 8) k = 4; else return 0; }      // (o pixel sem região no braço é pele; na perna, calça)
		if (k === 2 || k === 5) return k;
		const top = look.top, legs = look.legs, nude = top === 'bare' || top === 'bikini';
		switch (part) {
			case 1: case 6: case 9: return k;
			case 2:                                                         // tronco
				if (k === 4) return legs === 'dress' ? 3 : (legs === 'bikini' || legs === 'swim') && nude ? 1 : 4;
				if (top === 'bare') return 1;
				if (top === 'bikini') return y > B.chest[0] && y < B.chest[1] ? 3 : 1;
				return k;
			case 4:                                                         // braço
				if (top === 'long') return 3;
				if (top === 'tank' || nude) return 1;
				return k;
			case 5: return top === 'long' ? 3 : k;                          // antebraço
			case 3:                                                         // quadril
				if (legs === 'dress') return 3;
				if (k === 3) return nude ? 4 : 3;
				return 4;
			case 7:                                                         // coxa
				if (legs === 'dress') return 3;
				if (legs === 'bikini') return 1;
				if (legs === 'swim') return y > 0.4 ? 4 : 1;
				return 4;
			case 8: return legs === 'pants' ? 4 : 1;                        // canela
		}
		return k;
	},
	// Pinta: cada pixel ganha a cor do que veste (pele, cabelo, blusa, calça, tênis) e guarda o claro e escuro dele (a luminância relativa à
	// média da região de origem: quase toda na pele — a sombra e o detalhe do rosto ficam —, suavizada no pano, e pouca quando o pano vira pele).
	_paint(scene, B, look) { return this._run(this._paintSteps(scene, B, look)); },
	*_paintSteps(scene, B, look) {
		if (!B) return null;
		const out = (B.id && (yield* this._ask({ id: B.id, look }))) || (yield* this._paintPixels(B, look));
		const t = BABYLON.RawTexture.CreateRGBATexture(out, B.S, B.S, scene, true, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
		t.name = 'npc_glb_tex';
		return t;
	},
	*_paintPixels(B, look) {
		const S = B.S, out = new Uint8Array(S * S * 4), px = B.px, cls = B.cls, avg = B.avg, lum = B.lum;
		if (look.band && B.h7L === undefined) {                             // (a luz média da peça da facção: guarda o claro e escuro dele)
			let t = 0, n = 0;
			for (let i = 0; i < S * S; i++) if (B.h7[i] && cls[i] !== 1) { t += 0.3 * px[i * 4] / 255 + 0.59 * px[i * 4 + 1] / 255 + 0.11 * px[i * 4 + 2] / 255; n++; }
			B.h7L = n ? t / n : 0.5;
		}
		// (look.seam [de, até]: a pele é medida só nessa faixa de altura — a junção do pescoço do protagonista: a cabeça e o corpo vêm de
		// texturas diferentes; medidos na mesma linha, o tom dos dois bate ali)
		let seam = 0;
		if (look.seam) {
			const kk = look.seam.join(',');
			if (!B._seam) B._seam = new Map();
			if (!B._seam.has(kk)) {
				let t = 0, n = 0;
				for (let i = 0; i < S * S; i++) { const y = B.hy[i] / 255; if (cls[i] === 1 && y >= look.seam[0] && y <= look.seam[1]) { t += 0.3 * px[i * 4] / 255 + 0.59 * px[i * 4 + 1] / 255 + 0.11 * px[i * 4 + 2] / 255; n++; } }
				B._seam.set(kk, n > 50 ? t / n : 0);
			}
			seam = B._seam.get(kk);
		}
		const pat = look.pattern && B.dressed && !look.uniform ? NpcGLBPrint.prep(B, look) : null;      // (a estampa da blusa: NpcGLBPrint)
		const tgt = [null, look.skin, look.hair, look.cloth, look.bottom, look.shoe, look.band].map((c) => c && [c[0] / 255, c[1] / 255, c[2] / 255]);
		yield;
		// O que o pixel veste e a conta da luz dependem só da região, da parte e da altura: cada combinação é resolvida uma vez (tabela) e os
		// 262 mil pixels só consultam.
		const slice = this.PAINT_SLICE, part = B.part, hy = B.hy, h7 = B.h7;
		const W = new Int8Array(1 << 16).fill(-1), F = new Float32Array(1 << 16), REF = new Float32Array(1 << 16);
		const wears = (k, pt, y, h) => B.nude ? this._wearNude(k, pt, y, look) : look.uniform ? (k === 1 ? 1 : look.band && h && k !== 1 ? 6 : 0) : B.dressed ? (look.print && (k === 3 || k === 4) ? 0 : look.legPaint && k === 1 && (pt === 7 || pt === 8) ? 4 : k) : this._wear(k, pt, y, look, B);
		const paint = (from, to) => { for (let i = from; i < to; i++) {              // (fora do gerador: o navegador compila o laço)
			const o = i * 4, k = cls[i], pt = part[i], h = h7 && h7[i] ? 1 : 0, c = ((k << 4 | pt) << 1 | h) << 8 | hy[i];
			let w = W[c];
			if (w < 0) {
				w = W[c] = wears(k, pt, hy[i] / 255, h);
				const skin = w === 1;
				F[c] = B.nude && w > 1 ? 0.3 : skin ? (k === 1 && pt !== 7 && pt !== 8 ? 0.8 : 0.1) : 0.55;
				REF[c] = 255 * ((w === 6 ? B.h7L : skin && k === 1 ? (seam || B.skinL[pt]) : lum[k]) || 1);
			}
			out[o + 3] = 255;
			if (!w) { out[o] = px[o]; out[o + 1] = px[o + 1]; out[o + 2] = px[o + 2]; continue; }
			const T = pat && w === 3 ? NpcGLBPrint.at(pat, i, pt) : tgt[w];
			let l = 1 + ((0.3 * px[o] + 0.59 * px[o + 1] + 0.11 * px[o + 2]) / REF[c] - 1) * F[c];
			const lo = w === 1 ? 0.72 : 0.35, hi = w === 1 ? 1.18 : 1.6;
			l = (l < lo ? lo : l > hi ? hi : l) * 255;
			const r = T[0] * l, g = T[1] * l, b = T[2] * l;
			out[o] = r > 255 ? 255 : r; out[o + 1] = g > 255 ? 255 : g; out[o + 2] = b > 255 ? 255 : b;
		} };
		for (let i = 0; i < S * S; i += slice) { paint(i, i + slice); yield; }
		return out;
	},
};

// ============================================================================
// NpcGLBPrint — as ESTAMPAS e os ESTILOS da blusa (listras, xadrez, floral, camuflado, tie-dye, camisa de time, raglan, gola contrastante,
// polo, logo no peito). O desenho é feito no ESPAÇO DO CORPO, não no da textura: cada pixel da textura sabe o ponto do corpo que ele
// pinta (a posição de repouso, rasterizada triângulo a triângulo com as coordenadas baricêntricas), e a estampa é uma função desse ponto.
// Assim a listra atravessa a costura da textura sem quebrar, o número fica nas costas e a flor não se corta onde a textura muda de ilha.
// Coordenadas do modelo: altura 0 (pé) a 1 (topo), +x o lado esquerdo do boneco, +z a frente.
// ============================================================================
const NpcGLBPrint = {
	// a posição do corpo de cada pixel (uma vez por modelo), e as medidas da blusa: o alto da gola e a ponta da manga
	_pos(B) {
		if (B.p3) return B.p3;
		const S = B.S, D = B.D, P = D.pos, U = D.uv, I = D.idx, p3 = new Float32Array(S * S * 3).fill(NaN);
		for (let t = 0; t < I.length; t += 3) {
			const a = I[t], b = I[t + 1], c = I[t + 2];
			const ax = U[a * 2] * S - 0.5, ay = U[a * 2 + 1] * S - 0.5, bx = U[b * 2] * S - 0.5, by = U[b * 2 + 1] * S - 0.5, cx = U[c * 2] * S - 0.5, cy = U[c * 2 + 1] * S - 0.5;
			const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
			if (Math.abs(den) < 1e-9) continue;
			const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 1)), x1 = Math.min(S - 1, Math.ceil(Math.max(ax, bx, cx) + 1));
			const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - 1)), y1 = Math.min(S - 1, Math.ceil(Math.max(ay, by, cy) + 1));
			const e = Math.min(0.5, 1.5 / Math.sqrt(Math.abs(den)));                     // (folga de ~1 pixel: a borda da ilha também ganha ponto)
			for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
				let l0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / den, l1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / den, l2 = 1 - l0 - l1;
				if (l0 < -e || l1 < -e || l2 < -e) continue;
				const i = (y * S + x) * 3, inside = l0 >= 0 && l1 >= 0 && l2 >= 0;
				if (!inside) {
					if (p3[i] === p3[i]) continue;                                          // (a folga não passa por cima de quem está dentro)
					l0 = Math.max(0, l0); l1 = Math.max(0, l1); l2 = Math.max(0, l2);       // (na folga: o ponto da borda, sem extrapolar)
					const sm = l0 + l1 + l2; l0 /= sm; l1 /= sm; l2 /= sm;
				}
				for (let k = 0; k < 3; k++) p3[i + k] = P[a * 3 + k] * l0 + P[b * 3 + k] * l1 + P[c * 3 + k] * l2;
			}
		}
		// (a gola: o alto da blusa no tronco; a manga: a ponta mais baixa no braço — por percentil, um pixel solto não conta)
		const ys = [], sl = [[], []];
		for (let i = 0; i < S * S; i++) {
			if (B.cls[i] !== 3 || p3[i * 3] !== p3[i * 3]) continue;
			const y = p3[i * 3 + 1], pt = B.part[i];
			if (pt === 2 && y > 0.6) ys.push(y);
			if ((pt === 4 || pt === 5) && y > 0.45 && Math.abs(p3[i * 3]) > 0.1) sl[p3[i * 3] > 0 ? 0 : 1].push(y);      // (a borda da ilha pode cair noutra parte: só o que está na altura do braço)
		}
		const q = (a, f, d) => { if (a.length < 20) return d; a.sort((x, y) => x - y); return a[Math.floor(f * (a.length - 1))]; };
		B.collarY = q(ys, 0.985, 0.8); B.sleeveY = [q(sl[0], 0.02, 1), q(sl[1], 0.02, 1)];
		return (B.p3 = p3);
	},
	PATTERNS: ['stripes_h', 'stripes_v', 'plaid', 'floral', 'camo', 'tiedye', 'jersey', 'raglan', 'ringer', 'polo', 'logo'],
	prep(B, look) {
		if (!B.D || !B.D.uv) return null;
		const c = (v) => v && [v[0] / 255, v[1] / 255, v[2] / 255];
		return { B, p3: this._pos(B), kind: look.pattern, sleeves: look.top !== 'tank', C: c(look.cloth), A: c(look.acc || look.cloth), A2: c(look.acc2 || look.acc || look.cloth) };
	},
	_h(x, y, z) { let h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); },
	_noise(x, y, z) {                                                                  // (ruído de valor 3D suave, 0..1)
		const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), fx = x - X, fy = y - Y, fz = z - Z;
		const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz), h = this._h.bind(this);
		const L = (a, b, t) => a + (b - a) * t;
		return L(L(L(h(X, Y, Z), h(X + 1, Y, Z), u), L(h(X, Y + 1, Z), h(X + 1, Y + 1, Z), u), v), L(L(h(X, Y, Z + 1), h(X + 1, Y, Z + 1), u), L(h(X, Y + 1, Z + 1), h(X + 1, Y + 1, Z + 1), u), v), w);
	},
	_mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; },
	// o algarismo em 7 segmentos (para o número da camisa de time): u, v de 0 a 1 dentro da caixa do algarismo
	SEG: { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' },
	_digit(d, u, v, t) {
		if (u < 0 || u > 1 || v < 0 || v > 1) return false;
		const on = this.SEG[d], H = (y) => Math.abs(v - y) < t && u > t * 0.5 && u < 1 - t * 0.5, V = (x, y0, y1) => Math.abs(u - x) < t * 0.9 && v > y0 && v < y1;
		return (on.includes('a') && H(1 - t)) || (on.includes('g') && H(0.5)) || (on.includes('d') && H(t)) ||
			(on.includes('f') && V(t * 0.9, 0.5, 1)) || (on.includes('b') && V(1 - t * 0.9, 0.5, 1)) || (on.includes('e') && V(t * 0.9, 0, 0.5)) || (on.includes('c') && V(1 - t * 0.9, 0, 0.5));
	},
	// a cor da blusa no pixel i (parte pt do corpo)
	at(Q, i, pt) {
		const p = Q.p3, x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], C = Q.C, A = Q.A, A2 = Q.A2, B = Q.B;
		if (x !== x) return C;
		const ax = Math.abs(x), r = Math.hypot(x, z + 0.03), sleeve = (pt === 4 || pt === 5) && ax > 0.1;      // (na borda da ilha, o mapa de partes e o ponto do corpo podem discordar: a manga é a que está fora do tronco)
		const collar = !sleeve && y > B.collarY - 0.02 && r < 0.09;                 // (a gola: a beira de cima da blusa em volta do pescoço)
		// (a costura da manga no ombro, pela geometria — o osso que puxa o triângulo deixa a borda em dentes): a manga comum começa no
		// ombro; a raglan desce em diagonal da gola até a axila
		const setIn = y > 0.69 ? ax > 0.108 : sleeve, rag = y > 0.69 ? ax > 0.05 + 0.6 * (B.collarY - y) : sleeve;
		const cuff = sleeve && Q.sleeves && y < B.sleeveY[x > 0 ? 0 : 1] + 0.016;      // (o punho: a ponta da manga — a regata não tem)
		switch (Q.kind) {
			case 'stripes_h': return Math.floor(y / 0.026) % 2 ? A : C;
			case 'stripes_v': return Math.floor((x + 1) / 0.022) % 2 ? A : C;
			case 'plaid': {
				const h = Math.floor(y / 0.034) % 2, v = Math.floor((x + 1) / 0.034) % 2, fine = Math.abs(((y + 0.017) % 0.034) - 0.017) < 0.002 || Math.abs(((x + 1.017) % 0.034) - 0.017) < 0.002;
				if (fine) return A2;
				return h && v ? this._mix(A, [0, 0, 0], 0.25) : h || v ? this._mix(C, A, 0.5) : C;
			}
			case 'floral': {
				const c = 0.05, X = Math.floor(x / c), Y = Math.floor(y / c), Z = Math.floor(z / c);
				for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
					const cx = X + dx, cy = Y + dy, cz = Z + dz, h = this._h(cx, cy, cz);
					if (h < 0.22) continue;                                                  // (nem toda célula tem flor)
					const fx = (cx + 0.2 + 0.6 * this._h(cx + 7, cy, cz)) * c, fy = (cy + 0.2 + 0.6 * this._h(cx, cy + 7, cz)) * c, fz = (cz + 0.2 + 0.6 * this._h(cx, cy, cz + 7)) * c;
					const ddx = x - fx, ddy = y - fy, ddz = z - fz, d = Math.hypot(ddx, ddy, ddz);
					if (d > 0.025) continue;
					const th = Math.atan2(ddy, ax > 0.06 ? ddz * Math.sign(x) : ddx), R = 0.022 * (0.45 + 0.55 * Math.abs(Math.cos(2.5 * th + h * 6)));
					if (d < 0.0045) return A2;
					if (d < R) return h > 0.7 ? A : this._mix(A, A2, 0.55);
				}
				return C;
			}
			case 'camo': {
				const n = this._noise(x * 16, y * 16, z * 16) * 0.65 + this._noise(x * 38 + 5, y * 38, z * 38) * 0.35;
				return n < 0.36 ? this._mix(C, [0, 0, 0], 0.45) : n < 0.5 ? C : n < 0.63 ? A : A2;
			}
			case 'tiedye': {
				const dy = y - 0.62, d = Math.hypot(x, dy, Math.min(0, z) * 0.6), t = d * 26 + Math.atan2(x, dy) * 1.6 + (z < 0 ? 1.5 : 0);
				const k = ((t % 3) + 3) % 3, f = k - Math.floor(k), sm = f * f * (3 - 2 * f), cols = [C, A, A2];
				return this._mix(cols[Math.floor(k)], cols[(Math.floor(k) + 1) % 3], sm);
			}
			case 'jersey': {
				if (collar || cuff) return A2;
				if ((Q.sleeves && setIn) || (!sleeve && ax > 0.088)) return A;                      // (as mangas e as faixas do lado)
				if (z < -0.02 && !sleeve) {                                               // (o número nas costas: 10)
					const v = (y - 0.58) / 0.085, w = 0.034, u0 = (-x - 0.004) / w, u1 = (-x + 0.004 + w) / w;
					if (this._digit(1, u1, v, 0.15) || this._digit(0, u0, v, 0.15)) return A2;      // (visto de costas: o 1 à esquerda)
				}
				if (z > 0.02 && Math.hypot(x - 0.045, y - 0.715) < 0.013) return A2;     // (o escudo no peito)
				return C;
			}
			case 'raglan': return rag || collar ? A : C;
			case 'ringer': return collar || cuff ? A : C;
			case 'polo': {
				if (collar) return A;
				if (z > 0.02 && ax < 0.007 && y > B.collarY - 0.07) return this._mix(C, [0, 0, 0], 0.2);     // (a carcela de botões)
				return C;
			}
			case 'logo': {
				if (z < 0.02 || sleeve) return C;
				const e = (x * x) / (0.052 * 0.052) + ((y - 0.69) ** 2) / (0.03 * 0.03);
				if (e < 1) return Math.abs(y - 0.69) < 0.006 && ax < 0.036 ? C : A;
				return C;
			}
		}
		return C;
	},
};

// ============================================================================
// NpcGLBWear — as PEÇAS DE MALHA por cima do modelo (a saia do vestido e os chapéus), com a pele no mesmo esqueleto do NPC: a saia
// presa ao quadril e às coxas (anda com as pernas), o chapéu à cabeça. A forma é medida na malha do modelo (uma vez por modelo e peça):
// a saia veste o contorno do quadril e das coxas (a maior distância do meio em cada direção, por altura), o chapéu, o alto da cabeça.
// ============================================================================
const NpcGLBWear = {
	_geo: new Map(),      // "modelo|peça" → VertexData (no espaço do glTF do modelo)
	_mats: new Map(),     // cor → material liso
	fit(R, look) {
		for (const m of R.extras || []) m.dispose();
		R.extras = [];
		const scene = R.mesh.getScene(), D = R.D, add = (kind, color) => {
			const vd = this._shape(D, kind);
			if (!vd) return;
			const m = new BABYLON.Mesh('npc_glb_' + kind, scene);
			vd.applyToMesh(m, false);
			m.parent = R.conv; m.skeleton = R.skel; m.numBoneInfluencers = 4;
			m.material = this._mat(scene, color);
			m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m._char3d = true;
			m.renderingGroupId = R.mesh.renderingGroupId;
			R.extras.push(m);
		};
		if (look.skirt) add('saia', look.cloth);
		if (look.hat) add(look.hat, look.hatC);
	},
	_mat(scene, c) {
		const k = c.join('.');
		let m = this._mats.get(k);
		if (m && !m.isDisposed) return m;
		m = new BABYLON.StandardMaterial('npc_glb_peca', scene);
		m.diffuseColor = new BABYLON.Color3(c[0] / 255, c[1] / 255, c[2] / 255);
		m.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05); m.backFaceCulling = false;
		this._mats.set(k, m);
		return m;
	},
	// As medidas do modelo (uma vez): a altura, os ossos, a cabeça e o contorno do corpo por altura.
	_measure(D) {
		if (D._wear) return D._wear;
		const P = D.pos, n = P.length / 3, byName = new Map(D.joints.map((j, k) => [j.name, k]));
		let top = 0;
		for (let i = 0; i < n; i++) top = Math.max(top, P[i * 3 + 1]);
		const arm = new Set(D.joints.map((j, k) => (/Clavicle|arm|Elbow|Hand|Pinky|Ring|Mid|Index|Thumb/.test(j.name) ? k : -1)).filter((k) => k >= 0));
		const domJ = new Int32Array(n);
		for (let v = 0; v < n; v++) { let b = 0; for (let q = 1; q < 4; q++) if (D.jw[v * 4 + q] > D.jw[v * 4 + b]) b = q; domJ[v] = D.ji[v * 4 + b]; }
		const head = byName.get('Head'), hv = [];
		for (let i = 0; i < n; i++) if (domJ[i] === head) hv.push(i);
		// a cabeça: o alto e o contorno acima da testa
		let hTop = 0, hMin = 1e9;
		for (const i of hv) { hTop = Math.max(hTop, P[i * 3 + 1]); hMin = Math.min(hMin, P[i * 3 + 1]); }
		const brow = hTop - (hTop - hMin) * 0.38;
		let cx = 0, cn = 0, rx = 0, rz0 = 1e9, rz1 = -1e9;
		for (const i of hv) if (P[i * 3 + 1] > brow) { cx += P[i * 3]; cn++; }
		cx /= cn || 1;
		for (const i of hv) if (P[i * 3 + 1] > brow) { rx = Math.max(rx, Math.abs(P[i * 3] - cx)); rz0 = Math.min(rz0, P[i * 3 + 2]); rz1 = Math.max(rz1, P[i * 3 + 2]); }
		const W = (D._wear = { top, byName, head: { x: cx, z: (rz0 + rz1) / 2, top: hTop, brow, rx, rz: (rz1 - rz0) / 2 } });
		const inBand = (i, y) => Math.abs(P[i * 3 + 1] - y) <= top * 0.012 && !arm.has(domJ[i]);
		// o contorno do corpo (sem os braços) numa altura: a maior distância do meio em cada uma de N direções
		W.ring = (y, N, cxz) => {
			const R = new Float32Array(N);
			for (let i = 0; i < n; i++) {
				if (!inBand(i, y)) continue;
				const dx = P[i * 3] - cxz[0], dz = P[i * 3 + 2] - cxz[1], a = Math.atan2(dz, dx), s = Math.round(((a / (2 * Math.PI)) * N + N) % N) % N, d = Math.hypot(dx, dz);
				for (let q = -1; q <= 1; q++) { const j = (s + q + N) % N; if (d > R[j]) R[j] = d; }
			}
			return R;
		};
		W.center = (y) => {
			let x = 0, z = 0, c = 0;
			for (let i = 0; i < n; i++) if (inBand(i, y)) { x += P[i * 3]; z += P[i * 3 + 2]; c++; }
			return [x / (c || 1), z / (c || 1)];
		};
		return W;
	},
	_shape(D, kind) {
		const key = (D._model || '') + '|' + kind;
		if (this._geo.has(key)) return this._geo.get(key);
		const W = this._measure(D);
		let vd = null;
		try { vd = kind === 'saia' ? this._skirt(W) : this._hat(W, kind); } catch (e) { console.warn('[NpcGLB] peça', kind, e); }
		this._geo.set(key, vd);
		return vd;
	},
	// A SAIA: anéis da cintura (55% da altura) até o joelho (30%), cada um no contorno do corpo naquela altura (e nunca mais estreito que
	// o de cima), um pouco folgado e abrindo para baixo. A pele: o alto no quadril; para baixo, cada lado vai passando para a coxa do lado
	// (o glTF tem a direita em −X).
	_skirt(W) {
		const N = 28, RINGS = 9, y0 = W.top * 0.55, y1 = W.top * 0.3, c0 = W.center(y0);
		const pos = [], idx = [], ji = [], jw = [], hip = W.byName.has('Pelvis') ? W.byName.get('Pelvis') : W.byName.get('Hip'), tR = W.byName.get('R_Thigh'), tL = W.byName.get('L_Thigh');
		let prev = null;
		for (let r = 0; r < RINGS; r++) {
			const t = r / (RINGS - 1), y = y0 + (y1 - y0) * t, R = W.ring(y, N, c0);
			for (let s = 0; s < N; s++) {
				R[s] = Math.max(R[s], prev ? prev[s] : 0);                    // (o contorno cru: a folga não acumula de anel em anel)
				const d = R[s] * (1.04 + 0.06 * t) + W.top * 0.004;
				const a = (s / N) * 2 * Math.PI, side = Math.cos(a);
				pos.push(c0[0] + side * d, y, c0[1] + Math.sin(a) * d);
				const f = Math.min(1, t * 1.15) * 0.8, wR = f * Math.max(0, Math.min(1, 0.5 - side * 0.9)), wL = f * Math.max(0, Math.min(1, 0.5 + side * 0.9));
				const s2 = wR + wL, kR = s2 > f ? (wR / s2) * f : wR, kL = s2 > f ? (wL / s2) * f : wL;
				ji.push(hip, tR, tL, 0); jw.push(1 - kR - kL, kR, kL, 0);
			}
			prev = R;
		}
		for (let r = 0; r < RINGS - 1; r++) for (let s = 0; s < N; s++) {
			const a = r * N + s, b = r * N + ((s + 1) % N), c = a + N, d = b + N;
			idx.push(a, c, b, b, c, d);
		}
		return this._vd(pos, idx, ji, jw);
	},
	// CHAPÉUS (no espaço do glTF, presos 100% à cabeça): copa (meia esfera ou cilindro) e aba (anel); o boné tem a pala para a frente (+Z).
	_hat(W, kind) {
		const H = W.head, h = H.top - H.brow, rx = H.rx * 1.12, rz = H.rz * 1.12, pos = [], idx = [], NR = 24;
		const ring = (y, ax, az) => { const b = pos.length / 3; for (let s = 0; s < NR; s++) { const a = (s / NR) * 2 * Math.PI; pos.push(H.x + Math.cos(a) * ax, y, H.z + Math.sin(a) * az); } return b; };
		const strip = (a, b) => { for (let s = 0; s < NR; s++) { const s1 = (s + 1) % NR; idx.push(a + s, b + s, a + s1, a + s1, b + s, b + s1); } };
		const cap = (a) => { const c = pos.length / 3; pos.push(H.x, pos[a * 3 + 1], H.z); for (let s = 0; s < NR; s++) idx.push(c, a + s, a + ((s + 1) % NR)); };
		const dome = (yb, hh, sx, sz, steps = 5) => {
			let prev = ring(yb, sx, sz);
			for (let k = 1; k <= steps; k++) { const t = k / steps, e = Math.cos((t * Math.PI) / 2), cur = ring(yb + hh * Math.sin((t * Math.PI) / 2), sx * Math.max(0.05, e), sz * Math.max(0.05, e)); strip(prev, cur); prev = cur; }
			cap(prev);
		};
		const y0 = H.brow + h * 0.12;
		if (kind === 'cap') {
			dome(y0, h * 1.0, rx, rz);
			const b = pos.length / 3, N = 12;            // a pala: meia-lua para a frente
			for (let s = 0; s <= N; s++) { const a = Math.PI * (s / N); pos.push(H.x + Math.cos(a) * rx * 0.95, y0, H.z + Math.sin(a) * rz * 0.9, H.x + Math.cos(a) * rx * 0.95, y0 - h * 0.05, H.z + Math.sin(a) * rz * 1.75); }
			for (let s = 0; s < N; s++) { const a = b + s * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
		} else if (kind === 'beanie') {
			dome(y0 - h * 0.12, h * 1.08, rx * 1.02, rz * 1.02);
		} else if (kind === 'bucket') {
			const a = ring(y0, rx * 1.02, rz * 1.02), b = ring(y0 + h * 0.85, rx * 0.88, rz * 0.88);
			strip(a, b); cap(b); strip(ring(y0 - h * 0.18, rx * 1.45, rz * 1.45), a);
		} else if (kind === 'fedora') {
			const a = ring(y0, rx, rz), b = ring(y0 + h * 1.0, rx * 0.86, rz * 0.82);
			strip(a, b); cap(b); strip(ring(y0 - h * 0.02, rx * 1.6, rz * 1.6), a);
		} else if (kind === 'sunhat') {
			dome(y0, h * 0.85, rx, rz, 4);
			strip(ring(y0 - h * 0.18, rx * 2.1, rz * 2.1), ring(y0, rx, rz));
		} else return null;
		const hd = W.byName.get('Head'), n = pos.length / 3, ji = [], jw = [];
		for (let i = 0; i < n; i++) { ji.push(hd, 0, 0, 0); jw.push(1, 0, 0, 0); }
		return this._vd(pos, idx, ji, jw);
	},
	_vd(pos, idx, ji, jw) {
		const vd = new BABYLON.VertexData(), nrm = [];
		vd.positions = pos; vd.indices = idx;
		BABYLON.VertexData.ComputeNormals(pos, idx, nrm);
		vd.normals = nrm; vd.matricesIndices = ji; vd.matricesWeights = jw;
		return vd;
	},
};
