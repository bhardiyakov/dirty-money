// ============================================================================
// VfxPresets — os PRESETS de fogo e explosão do VfxManager (render/VfxManager.js), com os LIMITES que seguram o orçamento.
// Unidades do mundo: s, m, m/s, m/s² (o VfxManager roda as partículas com updateSpeed = 1/60: a idade anda em segundos a 60 quadros).
// Cada camada tem uma CAPACIDADE fixa (o tamanho do buffer, alocado uma vez no pool) e uma QUANTIDADE por disparo (≤ capacidade):
// o teto de overdraw de uma explosão é a soma das capacidades × a área máxima (o gradiente de tamanho × a escala, ambos limitados).
//   VfxPresets.LIMITS      tetos globais (validação)        VfxPresets.BUDGET[level]   pool, luzes e escala por nível gráfico
//   VfxPresets.LAYERS      as camadas (núcleo, bola de fogo, fumaça, faíscas, chama, fumaça do fogo)
//   VfxPresets.EXPLOSIONS  'large' (carro, helicóptero) · 'small' (granada) · 'air' (no ar)
//   VfxPresets.FIRES       'car' · 'ground'          VfxPresets.validate() → lista de erros (vazia = ok)
// ============================================================================

/** @typedef {[number, number]} Range                                       [mínimo, máximo] */
/** @typedef {[number, number, number, number, number]} ColorStop           [idade 0..1, r, g, b, a] */
/** @typedef {[number, number, number]} SizeStop                            [idade 0..1, tamanho mín. (m), tamanho máx. (m)] */
/** @typedef {[number, number]} FactorStop                                  [idade 0..1, fator] */
/** @typedef {'flare' | 'flipbook'} VfxTexture */
/** @typedef {'add' | 'standard'} VfxBlend */
/** @typedef {'sphere' | 'hemisphere' | 'cylinder'} VfxShape */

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
 * @property {Range} cells              [primeira, última] célula do flipbook (só texture = 'flipbook')
 * @property {boolean} stretched        billboard esticado pela velocidade (faíscas)
 */

/**
 * As camadas de uma explosão: quantas partículas cada uma solta.
 * @typedef {Object} ExplosionCounts
 * @property {number} core
 * @property {number} fire
 * @property {number} smoke
 * @property {number} sparks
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
 * @property {number} smoke             partículas de fumaça com intensidade 1 (≤ capacidade da camada 'fireSmoke')
 * @property {number} scale
 */

/**
 * @typedef {Object} VfxBudget
 * @property {number} explosions        explosões simultâneas (o tamanho do pool)
 * @property {number} fires             focos de fogo simultâneos
 * @property {number} lights            luzes dinâmicas (PointLight) ativas por quadro (0 = nenhuma: nenhum custo nos materiais)
 * @property {number} density           × a quantidade de partículas de cada disparo
 * @property {number} flipbook          px do lado da textura do flipbook (4 × 4 células)
 */

/**
 * @typedef {Object} VfxLimits
 * @property {number} maxCapacity       partículas por camada
 * @property {number} maxParticleSize   m: tamanho × escala máximos (o teto do overdraw de uma partícula)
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
		maxCapacity: 128, maxParticleSize: 10, maxScale: 1.6, minScale: 0.3, maxLife: 4, maxWindow: 0.25,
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
		// o NÚCLEO incandescente: poucos quadros brancos-amarelos, aditivo, some em ~0,2 s
		core: Object.freeze({
			capacity: 12, texture: 'flare', blend: 'add', shape: 'sphere', radius: 0.4, life: [0.12, 0.22], speed: [0, 1.2], gravity: 0,
			size: [[0, 1.2, 1.8], [0.35, 3.0, 3.8], [1, 3.4, 4.2]],
			color: [[0, 1, 1, 0.92, 1], [0.4, 1, 0.78, 0.4, 0.9], [1, 0.9, 0.35, 0.1, 0]],
			velocity: [[0, 1], [1, 0.3]], rotation: [0, 0], spin: [0, 0], cells: [0, 0], stretched: false,
		}),
		// a BOLA DE FOGO: flipbook aditivo que cresce, gira devagar e esfria (amarelo → laranja → vermelho escuro)
		fire: Object.freeze({
			capacity: 40, texture: 'flipbook', blend: 'add', shape: 'hemisphere', radius: 0.9, life: [0.55, 0.95], speed: [2.5, 6.5], gravity: 2.2,
			size: [[0, 1.0, 1.6], [0.3, 2.3, 3.2], [1, 3.0, 4.2]],
			color: [[0, 1, 0.92, 0.66, 1], [0.25, 1, 0.58, 0.16, 0.95], [0.6, 0.62, 0.16, 0.04, 0.55], [1, 0.12, 0.03, 0.01, 0]],
			velocity: [[0, 1], [0.35, 0.35], [1, 0.12]], rotation: [0, 6.2832], spin: [-1.4, 1.4], cells: [0, 15], stretched: false,
		}),
		// a FUMAÇA: o mesmo flipbook (as células mais soltas), mistura normal, escura, sobe e abre
		smoke: Object.freeze({
			capacity: 28, texture: 'flipbook', blend: 'standard', shape: 'hemisphere', radius: 1.1, life: [1.6, 2.8], speed: [1.5, 4.0], gravity: 1.4,
			size: [[0, 1.6, 2.4], [0.35, 3.4, 4.6], [1, 4.6, 6.2]],
			color: [[0, 0.22, 0.2, 0.18, 0], [0.12, 0.2, 0.18, 0.17, 0.72], [0.6, 0.15, 0.15, 0.15, 0.45], [1, 0.12, 0.12, 0.12, 0]],
			velocity: [[0, 1], [0.3, 0.3], [1, 0.1]], rotation: [0, 6.2832], spin: [-0.5, 0.5], cells: [4, 15], stretched: false,
		}),
		// as FAÍSCAS e estilhaços: pontos minúsculos esticados pela velocidade, caem com a gravidade
		sparks: Object.freeze({
			capacity: 80, texture: 'flare', blend: 'add', shape: 'hemisphere', radius: 0.5, life: [0.4, 1.1], speed: [8, 19], gravity: -9.81,
			size: [[0, 0.07, 0.14], [1, 0.04, 0.08]],
			color: [[0, 1, 0.92, 0.6, 1], [0.6, 1, 0.5, 0.12, 1], [1, 0.5, 0.1, 0, 0]],
			velocity: [[0, 1], [1, 0.6]], rotation: [0, 0], spin: [0, 0], cells: [0, 0], stretched: true,
		}),
		// FOGO CONTÍNUO: as chamas (flipbook aditivo, sobem num cilindro) e a fumaça dele
		flame: Object.freeze({
			capacity: 40, texture: 'flipbook', blend: 'add', shape: 'cylinder', radius: 0.9, life: [0.45, 0.85], speed: [1.2, 2.6], gravity: 2.0,
			size: [[0, 0.7, 1.0], [0.4, 1.3, 1.8], [1, 0.6, 0.9]],
			color: [[0, 1, 0.85, 0.5, 0], [0.15, 1, 0.62, 0.2, 0.9], [0.7, 0.75, 0.2, 0.05, 0.5], [1, 0.2, 0.04, 0.01, 0]],
			velocity: [[0, 1], [1, 0.6]], rotation: [0, 6.2832], spin: [-1.0, 1.0], cells: [0, 11], stretched: false,
		}),
		fireSmoke: Object.freeze({
			capacity: 24, texture: 'flipbook', blend: 'standard', shape: 'cylinder', radius: 0.8, life: [2.0, 3.4], speed: [1.0, 2.2], gravity: 0.8,
			size: [[0, 1.0, 1.4], [1, 3.4, 4.6]],
			color: [[0, 0.16, 0.15, 0.14, 0], [0.15, 0.14, 0.13, 0.13, 0.6], [1, 0.12, 0.12, 0.12, 0]],
			velocity: [[0, 1], [1, 0.5]], rotation: [0, 6.2832], spin: [-0.4, 0.4], cells: [6, 15], stretched: false,
		}),
	});

	/** @type {Readonly<Record<string, ExplosionPreset>>} */
	const EXPLOSIONS = Object.freeze({
		large: Object.freeze({ counts: Object.freeze({ core: 10, fire: 36, smoke: 24, sparks: 70 }), scale: 1, window: 0.08, light: 9, lightRange: 26, lightTime: 0.45 }),
		small: Object.freeze({ counts: Object.freeze({ core: 6, fire: 18, smoke: 12, sparks: 40 }), scale: 0.6, window: 0.06, light: 5, lightRange: 16, lightTime: 0.3 }),
		air: Object.freeze({ counts: Object.freeze({ core: 10, fire: 32, smoke: 20, sparks: 50 }), scale: 1.1, window: 0.08, light: 7, lightRange: 30, lightTime: 0.4 }),
	});

	/** @type {Readonly<Record<string, FirePreset>>} */
	const FIRES = Object.freeze({
		car: Object.freeze({ flame: 34, smoke: 20, scale: 1 }),
		ground: Object.freeze({ flame: 26, smoke: 14, scale: 1.3 }),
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
			if (L.texture === 'flipbook' && (L.cells[0] < 0 || L.cells[1] > 15 || L.cells[0] > L.cells[1])) err.push(`${name}: células ${L.cells[0]}..${L.cells[1]} fora de 0..15`);
		}
		for (const name of Object.keys(EXPLOSIONS)) {
			const E = EXPLOSIONS[name], C = E.counts;
			if (C.core > LAYERS.core.capacity || C.fire > LAYERS.fire.capacity || C.smoke > LAYERS.smoke.capacity || C.sparks > LAYERS.sparks.capacity) err.push(`explosão ${name}: quantidade maior que a capacidade`);
			if (E.window <= 0 || E.window > LIMITS.maxWindow) err.push(`explosão ${name}: janela ${E.window} s`);
			if (E.scale < LIMITS.minScale || E.scale > LIMITS.maxScale) err.push(`explosão ${name}: escala ${E.scale}`);
		}
		for (const name of Object.keys(FIRES)) {
			const F = FIRES[name];
			if (F.flame > LAYERS.flame.capacity || F.smoke > LAYERS.fireSmoke.capacity) err.push(`fogo ${name}: quantidade maior que a capacidade`);
		}
		for (const name of Object.keys(BUDGET)) {
			const B = BUDGET[name];
			if (B.explosions > LIMITS.maxExplosions || B.fires > LIMITS.maxFires || B.lights > LIMITS.maxLights) err.push(`orçamento ${name} acima dos limites`);
		}
		return err;
	}

	return Object.freeze({ LIMITS, BUDGET, LAYERS, EXPLOSIONS, FIRES, validate });
})();
