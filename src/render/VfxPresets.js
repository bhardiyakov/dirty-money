// ============================================================================
// VfxPresets — os PRESETS de fogo e explosão do VfxManager (render/VfxManager.js), com os LIMITES que seguram o orçamento.
// Unidades do mundo: s, m, m/s, m/s² (o VfxManager roda as partículas com updateSpeed = 1/60: a idade anda em segundos a 60 quadros).
// Cada camada tem uma CAPACIDADE fixa (o tamanho do buffer, alocado uma vez no pool) e uma QUANTIDADE por disparo (≤ capacidade):
// o teto de overdraw de uma explosão é a soma das capacidades × a área máxima (o gradiente de tamanho × a escala, ambos limitados).
//   VfxPresets.LIMITS      tetos globais (validação)        VfxPresets.BUDGET[level]   pool, luzes e escala por nível gráfico
//   VfxPresets.LAYERS      as camadas — explosão: clarão, núcleo, bola de fogo, coluna, fumaça, faíscas, brasas, poeira; fogo:
//                          línguas de fogo, coração, brasas, fumaça
//   VfxPresets.EXPLOSIONS  'large' (carro, helicóptero) · 'small' (granada) · 'air' (no ar)
//   VfxPresets.FIRES       'car' · 'ground'          VfxPresets.validate() → lista de erros (vazia = ok)
// ============================================================================

/** @typedef {[number, number]} Range                                       [mínimo, máximo] */
/** @typedef {[number, number, number, number, number]} ColorStop           [idade 0..1, r, g, b, a] */
/** @typedef {[number, number, number]} SizeStop                            [idade 0..1, tamanho mín. (m), tamanho máx. (m)] */
/** @typedef {[number, number]} FactorStop                                  [idade 0..1, fator] */
/** @typedef {'flare' | 'fire' | 'smoke' | 'flame'} VfxTexture */
/** @typedef {'add' | 'standard'} VfxBlend */
/** @typedef {'sphere' | 'hemisphere' | 'cylinder' | 'ring'} VfxShape */

/**
 * Uma camada: UM sistema de partículas do pool.
 * @typedef {Object} VfxLayer
 * @property {number} capacity          partículas no buffer (fixo; o fallback por CPU usa capacity × LIMITS.cpuScale)
 * @property {VfxTexture} texture
 * @property {VfxBlend} blend
 * @property {VfxShape} shape           o emissor (escolhido na criação: trocar recompilaria o shader)
 * @property {number} radius            m: raio do emissor (× a escala do disparo)
 * @property {Range} life               s
 * @property {Range} speed              m/s na saída
 * @property {number} gravity           m/s² em y (+ sobe: o empuxo da chama e da fumaça)
 * @property {SizeStop[]} size          o tamanho pela idade (absoluto, × a escala do disparo)
 * @property {ColorStop[]} color        a cor pela idade
 * @property {FactorStop[]} velocity    a velocidade pela idade (o arrasto do ar)
 * @property {Range} rotation           rad: o giro inicial
 * @property {Range} spin               rad/s
 * @property {Range} cells              [primeira, última] célula do flipbook (texturas 'fire', 'smoke', 'flame')
 * @property {boolean} stretched        billboard esticado pela velocidade (faíscas)
 * @property {number} noise             força da TURBULÊNCIA (o campo de ruído desloca a partícula: fumaça enrolando, brasa tremulando); 0 = sem
 * @property {number} loop              0 = o flipbook toca uma vez na vida; > 0 = em LOOP, tantas voltas por vida (as línguas de fogo)
 */

/**
 * As camadas de uma explosão: quantas partículas cada uma solta.
 * @typedef {Object} ExplosionCounts
 * @property {number} flash
 * @property {number} core
 * @property {number} fire
 * @property {number} plume
 * @property {number} smoke
 * @property {number} sparks
 * @property {number} embers
 * @property {number} dust
 */

/**
 * @typedef {Object} ExplosionPreset
 * @property {ExplosionCounts} counts
 * @property {number} scale             escala base (tamanho, velocidade e raio)
 * @property {number} window            s: por quanto tempo as camadas soltam partículas (o resto da vida delas segue sozinho)
 * @property {number} light             intensidade do clarão (0 = sem luz)
 * @property {number} lightRange        m
 * @property {number} lightTime         s até o clarão apagar (cai com o quadrado)
 */

/**
 * @typedef {Object} FirePreset
 * @property {number} flame             partículas de chama com intensidade 1 (≤ capacidade da camada 'flame')
 * @property {number} core              o coração do fogo (≤ 'flameCore')
 * @property {number} embers            brasas (≤ 'fireEmbers')
 * @property {number} smoke             partículas de fumaça com intensidade 1 (≤ capacidade da camada 'fireSmoke')
 * @property {number} scale
 * @property {number} light             a luz tremulando do fogo (intensidade com intensidade 1; disputa as luzes com as explosões)
 * @property {number} lightRange        m
 */

/**
 * @typedef {Object} VfxBudget
 * @property {number} explosions        explosões simultâneas (o tamanho do pool)
 * @property {number} fires             focos de fogo simultâneos
 * @property {number} lights            luzes dinâmicas (PointLight) ativas por quadro (0 = nenhuma: nenhum custo nos materiais)
 * @property {number} density           × a quantidade de partículas de cada disparo
 * @property {number} flipbook          px do lado de cada flipbook (4 × 4 células)
 */

/**
 * @typedef {Object} VfxLimits
 * @property {number} maxCapacity       partículas por camada
 * @property {number} maxParticleSize   m: tamanho × escala máximos (o teto do overdraw de uma partícula: a fumaça no fim da vida)
 * @property {number} maxScale
 * @property {number} minScale
 * @property {number} maxLife           s
 * @property {number} maxWindow         s
 * @property {number} maxExplosions
 * @property {number} maxFires
 * @property {number} maxLights
 * @property {number} spawnDistance     m da câmera: além disso a explosão nem nasce (descartada)
 * @property {number} farDistance       m: além disso, metade das partículas e sem faíscas
 * @property {number} cpuScale          × a capacidade no fallback por CPU (ParticleSystem)
 */

const VfxPresets = (() => {
	/** @type {VfxLimits} */
	const LIMITS = Object.freeze({
		maxCapacity: 128, maxParticleSize: 14.5, maxScale: 1.6, minScale: 0.3, maxLife: 6, maxWindow: 0.25,
		maxExplosions: 12, maxFires: 8, maxLights: 2, spawnDistance: 380, farDistance: 160, cpuScale: 0.5,
	});

	/** @type {Readonly<Record<string, VfxBudget>>} */
	const BUDGET = Object.freeze({
		low: Object.freeze({ explosions: 4, fires: 3, lights: 0, density: 0.5, flipbook: 256 }),
		medium: Object.freeze({ explosions: 6, fires: 4, lights: 0, density: 0.75, flipbook: 256 }),
		high: Object.freeze({ explosions: 8, fires: 6, lights: 1, density: 1, flipbook: 512 }),
		hd: Object.freeze({ explosions: 12, fires: 8, lights: 2, density: 1, flipbook: 512 }),
	});

	/** @type {Readonly<Record<string, VfxLayer>>} */
	const LAYERS = Object.freeze({
		// ---------------------------------------------------------------- EXPLOSÃO (8 camadas, na ordem de VfxManager.BOOM_LAYERS)
		// o CLARÃO: um brilho enorme e curtíssimo (≈ 0,1 s) — o "flash" que estoura a imagem antes da bola de fogo
		flash: Object.freeze({
			capacity: 3, texture: 'flare', blend: 'add', shape: 'sphere', radius: 0.2, life: [0.08, 0.13], speed: [0, 0], gravity: 0,
			size: [[0, 5.0, 6.0], [0.3, 7.0, 8.0], [1, 6.0, 7.0]],
			color: [[0, 1, 0.97, 0.88, 0.95], [0.4, 1, 0.85, 0.55, 0.6], [1, 1, 0.6, 0.25, 0]],
			velocity: [[0, 1], [1, 1]], rotation: [0, 0], spin: [0, 0], cells: [0, 0], stretched: false, noise: 0, loop: 0,
		}),
		// o NÚCLEO incandescente: branco-amarelo, aditivo, some em ~0,3 s
		core: Object.freeze({
			capacity: 16, texture: 'flare', blend: 'add', shape: 'sphere', radius: 0.6, life: [0.18, 0.32], speed: [0.5, 3], gravity: 1,
			size: [[0, 1.6, 2.2], [0.35, 3.4, 4.4], [1, 3.8, 4.8]],
			color: [[0, 1, 1, 0.9, 1], [0.4, 1, 0.8, 0.42, 0.95], [1, 0.95, 0.38, 0.1, 0]],
			velocity: [[0, 1], [1, 0.3]], rotation: [0, 0], spin: [0, 0], cells: [0, 0], stretched: false, noise: 0, loop: 0,
		}),
		// a BOLA DE FOGO: nuvens turbulentas (flipbook de fogo) que estouram para fora, sobem pelo empuxo, giram e ESFRIAM
		// (branco-amarelo → laranja → vermelho → fuligem escura) — a fumaça nasce de dentro dela
		fire: Object.freeze({
			capacity: 72, texture: 'fire', blend: 'add', shape: 'hemisphere', radius: 1.2, life: [0.8, 1.6], speed: [4, 10], gravity: 3.2,
			size: [[0, 1.2, 1.9], [0.25, 2.8, 3.8], [1, 4.0, 5.4]],
			color: [[0, 1, 0.95, 0.75, 1], [0.12, 1, 0.72, 0.28, 1], [0.4, 0.95, 0.38, 0.08, 0.85], [0.75, 0.45, 0.1, 0.02, 0.45], [1, 0.08, 0.02, 0.01, 0]],
			velocity: [[0, 1], [0.25, 0.3], [1, 0.1]], rotation: [0, 6.2832], spin: [-1.6, 1.6], cells: [0, 15], stretched: false, noise: 1.2, loop: 0,
		}),
		// a COLUNA (o "cogumelo"): fogo que sobe reto do centro e vira fumaça lá em cima
		plume: Object.freeze({
			capacity: 32, texture: 'fire', blend: 'add', shape: 'cylinder', radius: 0.8, life: [1.1, 1.9], speed: [5, 9], gravity: 4.5,
			size: [[0, 1.4, 2.0], [0.4, 3.0, 4.0], [1, 4.2, 5.4]],
			color: [[0, 1, 0.9, 0.6, 0.95], [0.25, 1, 0.55, 0.15, 0.85], [0.6, 0.6, 0.15, 0.03, 0.5], [1, 0.1, 0.03, 0.01, 0]],
			velocity: [[0, 1], [0.4, 0.45], [1, 0.25]], rotation: [0, 6.2832], spin: [-1.0, 1.0], cells: [0, 15], stretched: false, noise: 0.8, loop: 0,
		}),
		// a FUMAÇA: densa e preta, iluminada de laranja por baixo no começo (a bola de fogo dentro dela), sobe, abre e dura
		smoke: Object.freeze({
			capacity: 56, texture: 'smoke', blend: 'standard', shape: 'hemisphere', radius: 1.4, life: [3.0, 5.6], speed: [2.0, 6.0], gravity: 1.9,
			size: [[0, 2.0, 2.8], [0.3, 4.4, 5.8], [1, 7.0, 9.0]],
			color: [[0, 0.42, 0.24, 0.1, 0], [0.08, 0.26, 0.17, 0.11, 0.62], [0.3, 0.16, 0.15, 0.15, 0.5], [0.7, 0.24, 0.24, 0.24, 0.26], [1, 0.3, 0.3, 0.3, 0]],
			velocity: [[0, 1], [0.2, 0.28], [1, 0.12]], rotation: [0, 6.2832], spin: [-0.45, 0.45], cells: [0, 15], stretched: false, noise: 1.0, loop: 0,
		}),
		// as FAÍSCAS e estilhaços: riscos incandescentes esticados pela velocidade, em arco com a gravidade
		sparks: Object.freeze({
			capacity: 128, texture: 'flare', blend: 'add', shape: 'hemisphere', radius: 0.6, life: [0.5, 1.5], speed: [9, 24], gravity: -9.81,
			size: [[0, 0.08, 0.16], [1, 0.04, 0.08]],
			color: [[0, 1, 0.95, 0.7, 1], [0.5, 1, 0.55, 0.14, 1], [1, 0.55, 0.1, 0, 0]],
			velocity: [[0, 1], [1, 0.55]], rotation: [0, 0], spin: [0, 0], cells: [0, 0], stretched: true, noise: 0, loop: 0,
		}),
		// as BRASAS: pontinhos laranja que ficam flutuando, caem devagar e tremulam no ar quente (o ruído) depois do estouro
		embers: Object.freeze({
			capacity: 64, texture: 'flare', blend: 'add', shape: 'sphere', radius: 1.5, life: [1.6, 3.6], speed: [2, 8], gravity: -1.2,
			size: [[0, 0.1, 0.22], [1, 0.05, 0.1]],
			color: [[0, 1, 0.85, 0.45, 1], [0.6, 1, 0.45, 0.08, 0.9], [1, 0.6, 0.12, 0, 0]],
			velocity: [[0, 1], [0.3, 0.25], [1, 0.2]], rotation: [0, 0], spin: [0, 0], cells: [0, 0], stretched: false, noise: 2.2, loop: 0,
		}),
		// a POEIRA do chão: um anel baixo de pó que corre para fora rente ao chão (a onda de choque levantando a rua)
		dust: Object.freeze({
			capacity: 32, texture: 'smoke', blend: 'standard', shape: 'ring', radius: 1.2, life: [1.2, 2.6], speed: [7, 14], gravity: 0.4,
			size: [[0, 1.2, 1.8], [0.4, 2.8, 3.6], [1, 4.0, 5.0]],
			color: [[0, 0.5, 0.44, 0.36, 0], [0.1, 0.46, 0.4, 0.33, 0.55], [1, 0.42, 0.38, 0.32, 0]],
			velocity: [[0, 1], [0.15, 0.25], [1, 0.05]], rotation: [0, 6.2832], spin: [-0.6, 0.6], cells: [0, 15], stretched: false, noise: 0.4, loop: 0,
		}),
		// ---------------------------------------------------------------- FOGO CONTÍNUO (4 camadas, VfxManager.FIRE_LAYERS)
		// as LÍNGUAS de fogo: o flipbook de chama (gota pontuda e torcida, em loop), aditivo, de branco-amarelo na base a vermelho na ponta
		flame: Object.freeze({
			capacity: 64, texture: 'flame', blend: 'add', shape: 'cylinder', radius: 1.0, life: [0.55, 1.0], speed: [1.6, 3.2], gravity: 2.6,
			size: [[0, 0.9, 1.3], [0.35, 1.7, 2.4], [1, 0.9, 1.3]],
			color: [[0, 1, 0.8, 0.4, 0], [0.12, 1, 0.68, 0.25, 0.95], [0.55, 1, 0.42, 0.08, 0.8], [1, 0.5, 0.08, 0.02, 0]],
			velocity: [[0, 1], [1, 0.7]], rotation: [-0.25, 0.25], spin: [-0.3, 0.3], cells: [0, 15], stretched: false, noise: 0.7, loop: 2.5,
		}),
		// o CORAÇÃO do fogo: chamas menores, quase brancas, coladas na base (onde a queima é mais quente)
		flameCore: Object.freeze({
			capacity: 32, texture: 'flame', blend: 'add', shape: 'cylinder', radius: 0.7, life: [0.35, 0.6], speed: [0.8, 1.8], gravity: 1.6,
			size: [[0, 0.6, 0.9], [0.4, 1.0, 1.4], [1, 0.5, 0.7]],
			color: [[0, 1, 0.95, 0.75, 0], [0.2, 1, 0.92, 0.6, 0.9], [1, 1, 0.55, 0.12, 0]],
			velocity: [[0, 1], [1, 0.7]], rotation: [-0.2, 0.2], spin: [-0.2, 0.2], cells: [0, 15], stretched: false, noise: 0.4, loop: 3,
		}),
		// as BRASAS subindo da fogueira, tremulando no ar quente
		fireEmbers: Object.freeze({
			capacity: 24, texture: 'flare', blend: 'add', shape: 'cylinder', radius: 1.0, life: [1.2, 2.6], speed: [1.5, 3.5], gravity: 1.2,
			size: [[0, 0.07, 0.15], [1, 0.03, 0.07]],
			color: [[0, 1, 0.8, 0.4, 1], [0.7, 1, 0.42, 0.06, 0.8], [1, 0.5, 0.1, 0, 0]],
			velocity: [[0, 1], [1, 0.6]], rotation: [0, 0], spin: [0, 0], cells: [0, 0], stretched: false, noise: 2.5, loop: 0,
		}),
		// a FUMAÇA do fogo: preta e grossa, sobe enrolando (o ruído) e abre lá em cima
		fireSmoke: Object.freeze({
			capacity: 48, texture: 'smoke', blend: 'standard', shape: 'cylinder', radius: 0.9, life: [3.0, 5.0], speed: [1.6, 3.0], gravity: 1.2,
			size: [[0, 1.2, 1.7], [0.4, 3.2, 4.2], [1, 5.6, 7.4]],
			color: [[0, 0.3, 0.17, 0.08, 0], [0.1, 0.13, 0.12, 0.12, 0.52], [0.6, 0.18, 0.18, 0.18, 0.28], [1, 0.24, 0.24, 0.24, 0]],
			velocity: [[0, 1], [1, 0.45]], rotation: [0, 6.2832], spin: [-0.35, 0.35], cells: [0, 15], stretched: false, noise: 1.1, loop: 0,
		}),
	});

	/** @type {Readonly<Record<string, ExplosionPreset>>} */
	const EXPLOSIONS = Object.freeze({
		large: Object.freeze({ counts: Object.freeze({ flash: 2, core: 14, fire: 64, plume: 26, smoke: 38, sparks: 110, embers: 56, dust: 26 }), scale: 1, window: 0.1, light: 12, lightRange: 32, lightTime: 0.9 }),
		small: Object.freeze({ counts: Object.freeze({ flash: 1, core: 8, fire: 32, plume: 10, smoke: 22, sparks: 60, embers: 28, dust: 14 }), scale: 0.6, window: 0.08, light: 6, lightRange: 18, lightTime: 0.45 }),
		air: Object.freeze({ counts: Object.freeze({ flash: 2, core: 14, fire: 60, plume: 18, smoke: 32, sparks: 80, embers: 48, dust: 0 }), scale: 1.1, window: 0.1, light: 9, lightRange: 34, lightTime: 0.7 }),
	});

	/** @type {Readonly<Record<string, FirePreset>>} */
	const FIRES = Object.freeze({
		car: Object.freeze({ flame: 56, core: 26, embers: 18, smoke: 40, scale: 1, light: 3.2, lightRange: 14 }),
		ground: Object.freeze({ flame: 48, core: 22, embers: 16, smoke: 34, scale: 1.3, light: 3.6, lightRange: 16 }),
	});

	/**
	 * Confere os presets contra os limites. → mensagens de erro (vazia = tudo dentro do orçamento).
	 * @returns {string[]}
	 */
	function validate() {
		/** @type {string[]} */
		const err = [];
		for (const name of Object.keys(LAYERS)) {
			const L = LAYERS[name];
			if (L.capacity < 1 || L.capacity > LIMITS.maxCapacity) err.push(`${name}: capacidade ${L.capacity} fora de 1..${LIMITS.maxCapacity}`);
			if (L.life[1] > LIMITS.maxLife || L.life[0] > L.life[1]) err.push(`${name}: vida ${L.life[0]}..${L.life[1]} s`);
			for (const s of L.size) if (s[2] * LIMITS.maxScale > LIMITS.maxParticleSize) err.push(`${name}: tamanho ${s[2]} m × escala ${LIMITS.maxScale} passa de ${LIMITS.maxParticleSize} m`);
			if (L.texture !== 'flare' && (L.cells[0] < 0 || L.cells[1] > 15 || L.cells[0] > L.cells[1])) err.push(`${name}: células ${L.cells[0]}..${L.cells[1]} fora de 0..15`);
		}
		for (const name of Object.keys(EXPLOSIONS)) {
			const E = EXPLOSIONS[name], C = E.counts;
			for (const k of Object.keys(C)) if (!LAYERS[k] || C[k] > LAYERS[k].capacity) err.push(`explosão ${name}: ${k} = ${C[k]} maior que a capacidade`);
			if (E.window <= 0 || E.window > LIMITS.maxWindow) err.push(`explosão ${name}: janela ${E.window} s`);
			if (E.scale < LIMITS.minScale || E.scale > LIMITS.maxScale) err.push(`explosão ${name}: escala ${E.scale}`);
		}
		for (const name of Object.keys(FIRES)) {
			const F = FIRES[name];
			if (F.flame > LAYERS.flame.capacity || F.core > LAYERS.flameCore.capacity || F.embers > LAYERS.fireEmbers.capacity || F.smoke > LAYERS.fireSmoke.capacity) err.push(`fogo ${name}: quantidade maior que a capacidade`);
		}
		for (const name of Object.keys(BUDGET)) {
			const B = BUDGET[name];
			if (B.explosions > LIMITS.maxExplosions || B.fires > LIMITS.maxFires || B.lights > LIMITS.maxLights) err.push(`orçamento ${name} acima dos limites`);
		}
		return err;
	}

	return Object.freeze({ LIMITS, BUDGET, LAYERS, EXPLOSIONS, FIRES, validate });
})();
