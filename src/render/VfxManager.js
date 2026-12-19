// ============================================================================
// VfxManager — FOGO e EXPLOSÕES com partículas na GPU (GPUParticleSystem; ParticleSystem por CPU onde a GPU não simula), com orçamento
// fixo: tudo é alocado na criação e REUSADO; no impacto nada é criado nem destruído.
//   • Explosão = 8 camadas, cada uma um sistema do pool (BOOM_LAYERS): o CLARÃO (um brilho enorme de ~0,1 s), o NÚCLEO incandescente,
//     a BOLA DE FOGO (nuvens turbulentas que estouram, sobem e esfriam até virar fuligem), a COLUNA (o "cogumelo" subindo do centro),
//     a FUMAÇA preta (iluminada de laranja por baixo no começo, dura ~5 s), as FAÍSCAS (riscos em arco), as BRASAS (flutuam e caem
//     tremulando) e a POEIRA (um anel rente ao chão: a onda de choque). Opcional: a LUZ (PointLight com queda rápida).
//   • Fogo contínuo = 4 camadas (FIRE_LAYERS) por id (spawnFireEmitter/releaseEmitter): as LÍNGUAS de fogo (flipbook de chama em
//     loop), o CORAÇÃO quase branco na base, as BRASAS subindo e a FUMAÇA preta enrolando. A luz dele TREMULA (disputa as luzes).
//   • TEXTURAS procedurais, feitas uma vez na abertura a partir de um campo de ruído fractal (fbm) periódico: o flipbook da BOLA DE
//     FOGO (nuvem que se rasga com o tempo), o da FUMAÇA (nuvem macia, mais clara em cima) e o da CHAMA (a língua pontuda e torcida,
//     em 16 quadros que fecham o loop). TURBULÊNCIA: um ruído (NoiseProceduralTexture, desenhado uma vez) desloca as partículas na
//     GPU — a fumaça enrola e as brasas tremulam (VfxLayer.noise).
//   • POOL: VfxPresets.BUDGET[nível] vagas de explosão e de fogo. Cheio: recicla a vaga menos importante (a mais velha/longe) — ou
//     DESCARTA a nova, se ela for a menos importante de todas. Longe demais (LIMITS.spawnDistance) nem nasce.
//   • OCIOSO = CUSTO ZERO: a vaga parada SAI de scene.particleSystems (troca com o último e pop: sem alocar) e volta no disparo — a
//     cena nem anima nem desenha o que não está lá. O emissor é um Vector3 da vaga (um nó como emissor só desenha se estiver entre as
//     malhas ativas da câmera: RenderingGroup.renderParticles).
//   • LUZES: criadas na abertura e SEMPRE habilitadas (intensidade 0 parada). Ligar/desligar uma luz no impacto mudaria a lista de luzes
//     da cena e recompilaria todos os materiais (o tranco). O preço: cada luz é um termo a mais no shader dos materiais iluminados,
//     o tempo todo — por isso 0 no Low/Medium, 1 no High, 2 no HD.
//   • GPU: start() não zera o relógio interno e reset() libera os buffers (alocaria de novo no próximo impacto). Então a rajada é
//     activeParticleCount = quantidade + emitRate alto (todas nascem no primeiro quadro DESENHADO: a GPU emite no draw) e o stop() vem
//     do relógio daqui (a janela) — mas só depois de um render (settle): num quadro lento, vários updates antes do desenho perderiam a rajada.
//     As unidades são do mundo: updateSpeed = 1/60 (a idade anda em segundos a 60 quadros; a cena corrige pelo fps).
//   • Sem closures, sem objetos novos e sem `new Vector3` no update nem no disparo (a posição é copiada para o ponto da vaga).
// API: new VfxManager(scene, { level, forceCpu, warm }) · spawnExplosion(pos, opts) · spawnFireEmitter(id, pos, opts) ·
//      releaseEmitter(id) · flash(x, y, z, luz, alcance, s) (só o clarão: o fogo do cano) · update(dt) todo quadro · stats() · dispose().   (pos = qualquer { x, y, z }: VfxManager.at(x, y, z) é um
//      rascunho reusado para quem não tem um vetor à mão.)
// ============================================================================

/** @typedef {{ x: number, y: number, z: number }} VfxPoint */
/**
 * @typedef {Object} ExplosionOptions
 * @property {string} [preset]          'large' (padrão) · 'small' · 'air'
 * @property {number} [scale]           × a escala do preset (a potência: CarSpec.blast, bl)
 * @property {boolean} [light]          clarão (padrão: sim, se o orçamento tiver luzes)
 */
/**
 * @typedef {Object} FireOptions
 * @property {string} [preset]          'car' (padrão) · 'ground'
 * @property {number} [intensity]       0..1 (× as partículas)
 * @property {number} [scale]
 */
/**
 * @typedef {Object} VfxFlash          um clarão só de luz (flash): o fogo do cano
 * @property {BABYLON.Vector3} pos
 * @property {boolean} active
 * @property {number} light
 * @property {number} lightRange
 * @property {number} lightTime
 * @property {number} t
 * @property {number} dist
 * @property {number} lit
 * @property {number} lift              0: a luz fica no ponto (a explosão sobe 1,5 m)
 */
/**
 * @typedef {Object} VfxManagerOptions
 * @property {string} [level]           nível gráfico (VfxPresets.BUDGET); padrão Graphics.level
 * @property {boolean} [forceCpu]       usa o ParticleSystem por CPU mesmo com GPU (teste do fallback)
 * @property {boolean} [warm]           compila os shaders já na criação (padrão: sim)
 */
/**
 * @typedef {Object} VfxStats
 * @property {boolean} gpu
 * @property {number} explosions        vagas de explosão no pool
 * @property {number} fires             vagas de fogo no pool
 * @property {number} systems           sistemas de partículas criados (fixo depois da criação)
 * @property {number} activeExplosions
 * @property {number} activeFires
 * @property {number} lights            luzes no pool
 * @property {number} lightsOn          luzes acesas neste quadro
 * @property {number} spawned
 * @property {number} recycled          vagas tomadas de uma explosão ainda viva (pool cheio)
 * @property {number} dropped           explosões descartadas (longe demais ou menos importantes que todas as vivas)
 * @property {boolean} disposed
 */

// Uma camada = um sistema de partículas.
class VfxSystem {
	/**
	 * @param {BABYLON.Scene} scene
	 * @param {string} name
	 * @param {VfxLayer} def
	 * @param {BABYLON.Vector3} at          o emissor (o ponto da vaga)
	 * @param {boolean} gpu
	 * @param {BABYLON.Texture} tex
	 * @param {number} cellPx
	 * @param {BABYLON.Texture | null} noise   o campo de turbulência (só na GPU)
	 */
	constructor(scene, name, def, at, gpu, tex, cellPx, noise) {
		const sheet = def.texture !== 'flare', P = BABYLON.ParticleSystem;
		this.def = def;
		this.gpu = gpu;
		this.cap = gpu ? def.capacity : Math.max(1, Math.round(def.capacity * VfxPresets.LIMITS.cpuScale));
		/** @type {BABYLON.GPUParticleSystem | BABYLON.ParticleSystem} */
		const ps = this.ps = gpu ? new BABYLON.GPUParticleSystem(name, { capacity: this.cap, randomTextureSize: 1024 }, scene, null, sheet)
			: new BABYLON.ParticleSystem(name, this.cap, scene, null, sheet);
		this.avgLife = (def.life[0] + def.life[1]) * 0.5;
		this.live = false;
		this.rid = -1;                                                 // o renderId do disparo: só para depois de um quadro desenhado
		this.scene = scene;
		this.attached = true;                                          // (o Babylon põe o sistema na cena ao criar: detach() logo abaixo)
		ps.emitter = at;
		ps.particleTexture = tex;
		ps.updateSpeed = 1 / 60;
		ps.disposeOnStop = false;
		ps.blendMode = def.blend === 'add' ? P.BLENDMODE_ADD : P.BLENDMODE_STANDARD;
		ps.minLifeTime = def.life[0]; ps.maxLifeTime = def.life[1];
		ps.minSize = 1; ps.maxSize = 1;                                // (o gradiente de tamanho é o tamanho em m; a escala do disparo vai em scaleX/Y)
		ps.gravity = new BABYLON.Vector3(0, def.gravity, 0);
		ps.minInitialRotation = def.rotation[0]; ps.maxInitialRotation = def.rotation[1];
		ps.minAngularSpeed = def.spin[0]; ps.maxAngularSpeed = def.spin[1];
		ps.emitRate = 0;
		for (const s of def.size) ps.addSizeGradient(s[0], s[1], s[2]);
		for (const c of def.color) ps.addColorGradient(c[0], new BABYLON.Color4(c[1], c[2], c[3], c[4]));
		for (const v of def.velocity) ps.addVelocityGradient(v[0], v[1]);
		if (def.stretched) ps.billboardMode = P.BILLBOARDMODE_STRETCHED;
		if (sheet) {
			ps.spriteCellWidth = cellPx; ps.spriteCellHeight = cellPx;
			ps.startSpriteCellID = def.cells[0]; ps.endSpriteCellID = def.cells[1];
			// (loop: o flipbook dá `loop` voltas por vida e cada partícula começa num quadro sorteado — as chamas não pulsam juntas)
			ps.spriteCellChangeSpeed = def.loop > 0 ? def.loop : 1; ps.spriteCellLoop = def.loop > 0; ps.spriteRandomStartCell = def.loop > 0;
		}
		if (noise && def.noise > 0) { ps.noiseTexture = noise; ps.noiseStrength = new BABYLON.Vector3(def.noise, def.noise * 0.5, def.noise); }
		/** @type {BABYLON.SphereParticleEmitter | BABYLON.HemisphericParticleEmitter | BABYLON.CylinderDirectedParticleEmitter | BABYLON.CylinderParticleEmitter} */
		this.emitter = def.shape === 'sphere' ? ps.createSphereEmitter(def.radius, 1)
			: def.shape === 'hemisphere' ? ps.createHemisphericEmitter(def.radius, 1)
				: def.shape === 'ring' ? ps.createCylinderEmitter(def.radius, 0.15, 0.4, 0.08)            // (anel: sai para fora, rente ao chão)
					: ps.createDirectedCylinderEmitter(def.radius, 0.3, 1, new BABYLON.Vector3(-0.25, 1, -0.25), new BABYLON.Vector3(0.25, 1, 0.25));
		this.detach();
	}

	// Na cena (animado e desenhado) ou fora dela (custo zero). Sem alocação: push no fim / troca com o último e pop.
	attach() {
		if (this.attached) return;
		this.scene.particleSystems.push(this.ps);
		this.attached = true;
	}
	detach() {
		if (!this.attached) return;
		const L = this.scene.particleSystems, i = L.indexOf(this.ps);
		if (i >= 0) { L[i] = L[L.length - 1]; L.pop(); }
		this.attached = false;
	}

	// Dispara `count` partículas (burst: todas de uma vez; senão uma população contínua de `count`) com a escala `k`.
	/** @param {number} count @param {number} k @param {boolean} burst */
	fire(count, k, burst) {
		const ps = this.ps, def = this.def, n = Math.min(this.cap, Math.round(count));
		if (n <= 0) { this.stop(); return; }
		ps.minScaleX = ps.minScaleY = k * 0.88; ps.maxScaleX = ps.maxScaleY = k * 1.12;
		ps.minEmitPower = def.speed[0] * k; ps.maxEmitPower = def.speed[1] * k;
		this.emitter.radius = def.radius * k;
		if (this.gpu) {
			/** @type {BABYLON.GPUParticleSystem} */ (ps).activeParticleCount = n;
			ps.emitRate = burst ? 1e5 : n / this.avgLife;
		} else if (burst) { ps.emitRate = 0; ps.manualEmitCount = n; ps.targetStopDuration = VfxPresets.LIMITS.maxWindow; }
		else { ps.manualEmitCount = -1; ps.targetStopDuration = 0; ps.emitRate = n / this.avgLife; }
		ps.start();
		this.live = true;
		this.rid = this.scene.getRenderId();
	}
	// Muda a população de um fogo contínuo (sem recomeçar).
	/** @param {number} count */
	set(count) {
		const n = Math.max(1, Math.min(this.cap, Math.round(count)));
		if (this.gpu) /** @type {BABYLON.GPUParticleSystem} */ (this.ps).activeParticleCount = n;
		this.ps.emitRate = n / this.avgLife;
	}
	stop() { if (this.live) { this.ps.stop(); this.live = false; } }
	// Fecha a rajada só depois de um render: a GPU emite no draw, e um quadro lento (vários updates antes do desenho) a perderia inteira.
	settle() { if (this.live && this.scene.getRenderId() > this.rid) this.stop(); }
	dispose() { this.detach(); this.ps.dispose(false); }             // (a textura é do pool: VfxManager.dispose)
}

// Uma vaga do pool: o ponto emissor e as camadas dele.
class VfxSlot {
	constructor() {
		this.pos = new BABYLON.Vector3(0, -2000, 0);
		/** @type {VfxSystem[]} */
		this.layers = [];
		this.active = false;
		this.draining = false;            // fogo solto (releaseEmitter): as últimas partículas terminam a vida
		this.t = 0;
		this.window = 0;                  // s: quando as camadas param de soltar (explosão)
		this.duration = 0;                // s: quando a vaga fica livre
		this.dist = 0;                    // m da câmera no disparo
		this.light = 0;                   // intensidade do clarão no disparo (0 = sem)
		this.lightRange = 0;
		this.lightTime = 0;
		this.lit = -1;                    // o quadro em que já ganhou uma luz (uma luz por explosão)
		/** @type {string | number | null} */
		this.id = null;                   // fogo: o id de quem pediu
		/** @type {FirePreset | null} */
		this.preset = null;               // fogo: o preset (as partículas com intensidade 1, a luz)
		this.I = 1;                       // fogo: a intensidade de agora (0..1)
		this.seed = 0;                    // fogo: a fase da luz tremulando
	}
	/** @param {number} x @param {number} y @param {number} z */
	place(x, y, z) { this.pos.copyFromFloats(x, y, z); }
	on() { for (let i = 0; i < this.layers.length; i++) this.layers[i].attach(); }
	off() {
		for (let i = 0; i < this.layers.length; i++) { this.layers[i].stop(); this.layers[i].detach(); }
		this.active = false; this.draining = false; this.id = null; this.light = 0;
	}
}

class VfxManager {
	/** @param {BABYLON.Scene} scene @param {VfxManagerOptions} [opts] */
	constructor(scene, opts) {
		const o = opts || VfxManager.NO_OPTS, L = VfxPresets.LIMITS, LY = VfxPresets.LAYERS;
		this.scene = scene;
		this.level = o.level || (typeof Graphics !== 'undefined' ? Graphics.level : 'high');
		/** @type {VfxBudget} */
		this.budget = VfxPresets.BUDGET[this.level] || VfxPresets.BUDGET.high;
		this.gpu = !o.forceCpu && BABYLON.GPUParticleSystem.IsSupported === true;
		this.disposed = false;
		const fb = this.budget.flipbook;
		/** @type {Record<string, BABYLON.Texture>} */
		this.tex = VfxManager._textures(scene, fb);
		this.noise = this.gpu ? VfxManager._noiseTexture(scene) : null;
		const cell = fb / 4, nE = Math.min(L.maxExplosions, this.budget.explosions), nF = Math.min(L.maxFires, this.budget.fires);
		/** @type {VfxSlot[]} */
		this.booms = [];
		for (let i = 0; i < nE; i++) {
			const s = new VfxSlot();
			for (const k of VfxManager.BOOM_LAYERS) s.layers.push(new VfxSystem(scene, 'vfx_' + k + i, LY[k], s.pos, this.gpu, this.tex[LY[k].texture], cell, this.noise));
			this.booms.push(s);
		}
		/** @type {VfxSlot[]} */
		this.fires = [];
		for (let i = 0; i < nF; i++) {
			const s = new VfxSlot();
			s.seed = i * 1.7;
			for (const k of VfxManager.FIRE_LAYERS) s.layers.push(new VfxSystem(scene, 'vfx_' + k + i, LY[k], s.pos, this.gpu, this.tex[LY[k].texture], cell, this.noise));
			this.fires.push(s);
		}
		/** @type {Map<string | number, VfxSlot>} */
		this.byId = new Map();
		/** @type {BABYLON.PointLight[]} */
		this.lights = [];
		for (let i = 0; i < Math.min(L.maxLights, this.budget.lights); i++) {
			const l = new BABYLON.PointLight('vfxLight' + i, new BABYLON.Vector3(0, -1000, 0), scene);
			l.diffuse = new BABYLON.Color3(1, 0.62, 0.3); l.specular = BABYLON.Color3.Black(); l.intensity = 0; l.range = 20;
			this.lights.push(l);
		}
		// CLARÕES avulsos (o fogo do cano: flash): só luz, sem partícula — disputam as mesmas luzes com as explosões, pela força
		/** @type {VfxFlash[]} */
		this.flashes = [];
		for (let i = 0; i < 8; i++) this.flashes.push({ pos: new BABYLON.Vector3(0, -1000, 0), active: false, light: 0, lightRange: 0, lightTime: 1, t: 0, dist: 0, lit: -1, lift: 0 });
		this._flashNext = 0;
		/** @type {VfxStats} */
		this._frame = 0;
		this._time = 0;
		this._worstScore = -1;
		this._stats = { gpu: this.gpu, explosions: nE, fires: nF, systems: nE * VfxManager.BOOM_LAYERS.length + nF * VfxManager.FIRE_LAYERS.length, activeExplosions: 0, activeFires: 0, lights: this.lights.length, lightsOn: 0, spawned: 0, recycled: 0, dropped: 0, disposed: false };
		if (o.warm !== false) this.warm();
	}

	// Um rascunho reusado { x, y, z } para disparar sem criar objeto: vfx.spawnExplosion(VfxManager.at(x, y, z)).
	/** @param {number} x @param {number} y @param {number} z @returns {VfxPoint} */
	static at(x, y, z) { const p = VfxManager._P; p.x = x; p.y = y; p.z = z; return p; }

	// Compila os shaders (atualização e desenho, por camada) já na abertura: uma explosão e um fogo enterrados, que somem sozinhos.
	warm() {
		if (this.booms.length) this.spawnExplosion(VfxManager.at(0, -2000, 0), VfxManager.WARM_OPTS);
		if (this.fires.length && this.spawnFireEmitter('__vfxWarm', VfxManager.at(0, -2000, 0), VfxManager.WARM_FIRE)) this.releaseEmitter('__vfxWarm');
	}

	/** @returns {number} m da câmera */
	_distTo(x, y, z) {
		const c = this.scene.activeCamera;
		if (!c) return 0;
		const p = c.globalPosition, dx = p.x - x, dy = p.y - y, dz = p.z - z;
		return Math.sqrt(dx * dx + dy * dy + dz * dz);
	}

	// O orçamento do nível gráfico de AGORA (ele muda pelo menu em jogo; o pool fica do tamanho da criação).
	/** @returns {VfxBudget} */
	_now() {
		const B = typeof Graphics !== 'undefined' ? VfxPresets.BUDGET[Graphics.level] : null;
		return B || this.budget;
	}

	// A vaga menos importante entre as `n` primeiras do pool (para reciclar): a mais adiantada na vida e a mais longe (fogo já solto
	// primeiro). → o índice (livre, se houver) e a nota em _worstScore.
	/** @param {VfxSlot[]} pool @param {number} n @returns {number} */
	_worst(pool, n) {
		let best = -1, bs = -1;
		for (let i = 0; i < n; i++) {
			const s = pool[i];
			if (!s.active) return i;                                      // (livre: nem precisa reciclar)
			const sc = (s.draining ? 2 : 0) + s.t / Math.max(0.01, s.duration) + s.dist / VfxPresets.LIMITS.farDistance;
			if (sc > bs) { bs = sc; best = i; }
		}
		this._worstScore = bs;
		return best;
	}

	/**
	 * Uma explosão em `pos`. → true se nasceu (false: descartada — longe demais ou menos importante que todas as vivas).
	 * @param {VfxPoint} pos
	 * @param {ExplosionOptions} [opts]
	 * @returns {boolean}
	 */
	spawnExplosion(pos, opts) {
		if (this.disposed || !this.booms.length) return false;
		const o = opts || VfxManager.NO_OPTS, L = VfxPresets.LIMITS, S = this._stats;
		const P = VfxPresets.EXPLOSIONS[o.preset || 'large'] || VfxPresets.EXPLOSIONS.large;
		const d = pos.y < -1000 ? 0 : this._distTo(pos.x, pos.y, pos.z);
		if (d > L.spawnDistance) { S.dropped++; return false; }
		// (o teto segue o nível gráfico de agora: baixando pelo menu, as vagas além dele só terminam o que têm)
		const B = this._now(), cap = Math.max(1, Math.min(this.booms.length, B.explosions));
		this._worstScore = -1;
		const idx = this._worst(this.booms, cap);
		if (idx < 0) return false;
		if (this.booms[idx].active) {
			if (d / L.farDistance > this._worstScore) { S.dropped++; return false; }   // (a nova é a menos importante de todas)
			S.recycled++;
		}
		const s = this.booms[idx], far = d > L.farDistance, dens = B.density * (far ? 0.5 : 1);
		const k = Math.max(L.minScale, Math.min(L.maxScale, P.scale * (o.scale || 1)));
		s.off();
		s.place(pos.x, pos.y, pos.z);
		s.on();
		const C = P.counts, BL = VfxManager.BOOM_LAYERS, LY = VfxPresets.LAYERS;
		let life = 0;
		for (let j = 0; j < BL.length; j++) {
			const key = BL[j], tiny = key === 'sparks' || key === 'embers', n = (far && tiny ? 0 : C[key]) * dens;
			s.layers[j].fire(n, tiny ? Math.sqrt(k) : k, true);                  // (faísca e brasa: a potência as lança mais longe, não as engorda)
			if (n > 0 && LY[key].life[1] > life) life = LY[key].life[1];
		}
		s.active = true; s.t = 0; s.dist = pos.y < -1000 ? 1e4 : d; s.window = Math.min(L.maxWindow, P.window);      // (a de aquecimento, enterrada: a primeira a ceder a vaga)
		s.duration = s.window + Math.min(L.maxLife, life) * 1.05;
		s.light = o.light === false || !this.lights.length ? 0 : P.light * Math.min(1.5, k); s.lightRange = P.lightRange * k; s.lightTime = P.lightTime;
		S.spawned++;
		return true;
	}

	/**
	 * Fogo contínuo com o id `id` em `pos` (chamar de novo com o mesmo id move e muda a intensidade, sem recomeçar). → false se não coube.
	 * @param {string | number} id
	 * @param {VfxPoint} pos
	 * @param {FireOptions} [opts]
	 * @returns {boolean}
	 */
	spawnFireEmitter(id, pos, opts) {
		if (this.disposed || !this.fires.length) return false;
		const o = opts || VfxManager.NO_OPTS, F = VfxPresets.FIRES[o.preset || 'car'] || VfxPresets.FIRES.car;
		const I = Math.max(0.05, Math.min(1, o.intensity === undefined ? 1 : o.intensity)), B = this._now(), dens = B.density;
		const had = this.byId.get(id);
		if (had) {
			had.place(pos.x, pos.y, pos.z); had.dist = this._distTo(pos.x, pos.y, pos.z);
			if (Math.abs(I - had.I) > 0.02) { had.I = I; this._fireCounts(had, I * dens, false, 1); }
			return true;
		}
		const d = pos.y < -1000 ? 0 : this._distTo(pos.x, pos.y, pos.z);
		if (d > VfxPresets.LIMITS.spawnDistance) { this._stats.dropped++; return false; }
		this._worstScore = -1;
		const w = this._worst(this.fires, Math.max(1, Math.min(this.fires.length, B.fires)));
		if (w < 0) return false;
		const s = this.fires[w];
		if (s.active) {
			if (!s.draining && d / VfxPresets.LIMITS.farDistance > this._worstScore) { this._stats.dropped++; return false; }
			if (s.id !== null) this.byId.delete(s.id);
			this._stats.recycled++;
		}
		const k = Math.max(VfxPresets.LIMITS.minScale, Math.min(VfxPresets.LIMITS.maxScale, F.scale * (o.scale || 1)));
		s.off();
		s.place(pos.x, pos.y, pos.z);
		s.on();
		s.preset = F; s.I = I;
		this._fireCounts(s, I * dens, true, k);
		s.light = this.lights.length ? F.light : 0; s.lightRange = F.lightRange * k;
		s.active = true; s.draining = false; s.t = 0; s.dist = pos.y < -1000 ? 1e4 : d; s.id = id; s.duration = 0;
		this.byId.set(id, s);
		return true;
	}

	// As camadas do fogo `s` com `m` × as partículas do preset (start: dispara com a escala k; senão só muda a população).
	/** @param {VfxSlot} s @param {number} m @param {boolean} start @param {number} k */
	_fireCounts(s, m, start, k) {
		const F = s.preset;
		if (!F) return;
		const n0 = F.flame * m, n1 = F.core * m, n2 = F.embers * m, n3 = F.smoke * m, L = s.layers;
		if (start) { L[0].fire(n0, k, false); L[1].fire(n1, k, false); L[2].fire(n2, k, false); L[3].fire(n3, k, false); }
		else { L[0].set(n0); L[1].set(n1); L[2].set(n2); L[3].set(n3); }
	}

	// Apaga o fogo `id`: para de soltar chamas; as que estão no ar terminam a vida e a vaga fica livre. → false se não havia.
	/** @param {string | number} id @returns {boolean} */
	releaseEmitter(id) {
		const s = this.byId.get(id);
		if (!s) return false;
		this.byId.delete(id);
		for (let i = 0; i < s.layers.length; i++) s.layers[i].stop();
		s.draining = true; s.t = 0; s.id = null; s.light = 0;
		s.duration = Math.min(VfxPresets.LIMITS.maxLife, VfxPresets.LAYERS.fireSmoke.life[1]) * 1.05;
		return true;
	}

	// Todo quadro: o fim da janela das explosões, as vagas que terminaram e as luzes. Sem alocação.
	/** @param {number} dt s */
	update(dt) {
		if (this.disposed) return;
		const S = this._stats;
		let nb = 0, nf = 0;
		for (let i = 0; i < this.booms.length; i++) {
			const s = this.booms[i];
			if (!s.active) continue;
			s.t += dt;
			if (s.t >= s.duration) { s.off(); continue; }
			if (s.t >= s.window) for (let j = 0; j < s.layers.length; j++) s.layers[j].settle();
			nb++;
		}
		for (let i = 0; i < this.fires.length; i++) {
			const s = this.fires[i];
			if (!s.active) continue;
			if (s.draining) { s.t += dt; if (s.t >= s.duration) { s.off(); continue; } }
			nf++;
		}
		S.activeExplosions = nb; S.activeFires = nf; S.lightsOn = 0;
		const tm = (this._time += dt);
		for (let i = 0; i < this.flashes.length; i++) { const f = this.flashes[i]; if (f.active && (f.t += dt) >= f.lightTime) f.active = false; }
		// as luzes: os clarões mais fortes (a intensidade que resta ÷ a distância), até o teto; as outras ficam em 0
		for (let l = 0; l < this.lights.length; l++) {
			/** @type {VfxSlot | VfxFlash | null} */
			let best = null, bv = 0;
			for (let i = 0; i < this.booms.length; i++) {
				const s = this.booms[i];
				if (!s.active || s.light <= 0 || s.t >= s.lightTime || s.lit === this._frame) continue;
				const f = 1 - s.t / s.lightTime, v = s.light * f * f / (1 + s.dist / 40);
				if (v > bv) { bv = v; best = s; }
			}
			for (let i = 0; i < this.flashes.length; i++) {
				const s = this.flashes[i];
				if (!s.active || s.lit === this._frame) continue;
				const f = 1 - s.t / s.lightTime, v = s.light * f * f / (1 + s.dist / 40);
				if (v > bv) { bv = v; best = s; }
			}
			// o FOGO: luz baixa que tremula (três senos fora de fase: sem padrão visível); só ganha se nada mais forte pedir a luz
			let fire = null, fv = 0;
			for (let i = 0; i < this.fires.length; i++) {
				const s = this.fires[i];
				if (!s.active || s.draining || s.light <= 0 || s.lit === this._frame) continue;
				const v = s.light * s.I / (1 + s.dist / 40);
				if (v > fv) { fv = v; fire = s; }
			}
			const L = this.lights[l];
			if (fire && fv > bv) {
				const ph = tm + fire.seed, fl = 0.78 + 0.12 * Math.sin(ph * 11.3) + 0.07 * Math.sin(ph * 23.7 + 1.3) + 0.05 * Math.sin(ph * 5.1 + 2.1);
				fire.lit = this._frame;
				L.position.copyFrom(fire.pos); L.position.y += 1.2;
				L.intensity = fire.light * fire.I * fl; L.range = fire.lightRange;
				S.lightsOn++;
			} else if (best) {
				const f = 1 - best.t / best.lightTime;
				best.lit = this._frame;
				L.position.copyFrom(best.pos); L.position.y += best.lift === 0 ? 0 : 1.5;
				L.intensity = best.light * f * f; L.range = best.lightRange;
				S.lightsOn++;
			} else if (L.intensity !== 0) L.intensity = 0;
		}
		this._frame = (this._frame + 1) | 0;
	}

	// Um clarão só de LUZ em (x, y, z) — intensidade `light`, alcance `range` m, apagando em `time` s (queda ao quadrado): o fogo do
	// cano ilumina a parede e quem atira (à noite, o tiroteio pisca). Anel de 8: o mais velho cede. Sem luz no orçamento ou longe
	// demais (LIMITS.farDistance): nada. → true se entrou.
	/** @param {number} x @param {number} y @param {number} z @param {number} light @param {number} range @param {number} time */
	flash(x, y, z, light, range, time) {
		if (this.disposed || !this.lights.length) return false;
		const d = this._distTo(x, y, z);
		if (d > VfxPresets.LIMITS.farDistance) return false;
		const f = this.flashes[this._flashNext];
		this._flashNext = (this._flashNext + 1) % this.flashes.length;
		f.pos.copyFromFloats(x, y, z); f.active = true; f.light = light; f.lightRange = range; f.lightTime = Math.max(0.01, time); f.t = 0; f.dist = d;
		return true;
	}

	/** @returns {VfxStats} (o mesmo objeto sempre: leia na hora) */
	stats() { return this._stats; }

	// Libera tudo (sistemas, nós, luzes, texturas). Depois disso nada mais dispara.
	dispose() {
		if (this.disposed) return;
		this.disposed = true; this._stats.disposed = true;
		const pools = [this.booms, this.fires];
		for (const pool of pools) {
			for (const s of pool) { for (const l of s.layers) l.dispose(); s.layers.length = 0; }
			pool.length = 0;
		}
		for (const l of this.lights) l.dispose();
		this.lights.length = 0; this.flashes.length = 0;
		this.byId.clear();
		for (const k in this.tex) this.tex[k].dispose();
		if (this.noise) this.noise.dispose();
		this._stats.activeExplosions = this._stats.activeFires = this._stats.lightsOn = 0;
	}

	// ---------------------------------------------------------------- texturas (uma vez, na criação)
	// As 4 texturas das camadas: o brilho redondo (flare) e os flipbooks de 4 × 4 células da bola de fogo, da fumaça e da chama.
	/** @param {BABYLON.Scene} scene @param {number} size @returns {Record<string, BABYLON.Texture>} */
	static _textures(scene, size) {
		const N = VfxManager._fbm();
		return {
			flare: VfxManager._flareTexture(scene),
			fire: VfxManager._sheet(scene, 'vfxFireSheet', size, N, VfxManager._fireCell),
			smoke: VfxManager._sheet(scene, 'vfxSmokeSheet', size, N, VfxManager._smokeCell),
			flame: VfxManager._sheet(scene, 'vfxFlameSheet', size, N, VfxManager._flameCell),
		};
	}
	// O brilho redondo (clarão, núcleo, faíscas, brasas): 64 px, branco, alfa caindo do centro.
	/** @param {BABYLON.Scene} scene @returns {BABYLON.DynamicTexture} */
	static _flareTexture(scene) {
		const S = 64, t = new BABYLON.DynamicTexture('vfxFlare', { width: S, height: S }, scene, true), c = /** @type {CanvasRenderingContext2D} */ (t.getContext());
		const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
		g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.85)'); g.addColorStop(0.6, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
		c.clearRect(0, 0, S, S); c.fillStyle = g; c.fillRect(0, 0, S, S);
		t.hasAlpha = true; t.update(false);
		return t;
	}
	// O campo de RUÍDO FRACTAL (fbm, 5 oitavas de ruído de valor suavizado) num quadrado PERIÓDICO de FBM_N × FBM_N (as bordas emendam:
	// a chama rola para cima sem costura e fecha o loop). Semente fixa: igual em toda máquina. → valores 0..1.
	/** @returns {Float32Array} */
	static _fbm() {
		const N = VfxManager.FBM_N, out = new Float32Array(N * N);
		let seed = 1337, amp = 0.5, tot = 0;
		for (let o = 0, g = 4; o < 5; o++, g *= 2, amp *= 0.5) {                  // (g: a grade da oitava — divide N)
			const lat = new Float32Array(g * g);
			for (let i = 0; i < lat.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; lat[i] = seed / 4294967296; }
			const cs = N / g;
			for (let y = 0; y < N; y++) {
				const gy = y / cs, y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy), r0 = (y0 % g) * g, r1 = ((y0 + 1) % g) * g;
				for (let x = 0; x < N; x++) {
					const gx = x / cs, x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx), c0 = x0 % g, c1 = (x0 + 1) % g;
					const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * sx, b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * sx;
					out[y * N + x] += (a + (b - a) * sy) * amp;
				}
			}
			tot += amp;
		}
		for (let i = 0; i < out.length; i++) out[i] /= tot;
		return out;
	}
	// O ruído em (x, y) (em células do campo; periódico), bilinear.
	/** @param {Float32Array} F @param {number} x @param {number} y @returns {number} */
	static _n(F, x, y) {
		const N = VfxManager.FBM_N, xf = Math.floor(x), yf = Math.floor(y), fx = x - xf, fy = y - yf;
		const x0 = ((xf % N) + N) % N, y0 = ((yf % N) + N) % N, x1 = (x0 + 1) % N, y1 = (y0 + 1) % N;
		const a = F[y0 * N + x0] + (F[y0 * N + x1] - F[y0 * N + x0]) * fx, b = F[y1 * N + x0] + (F[y1 * N + x1] - F[y1 * N + x0]) * fx;
		return a + (b - a) * fy;
	}
	/** @param {number} e0 @param {number} e1 @param {number} x @returns {number} */
	static _ss(e0, e1, x) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
	// Um flipbook de 4 × 4: `cellFn(F, f, u, v, out)` dá, para o quadro f (0..15) e o ponto (u, v) da célula (−1..1; v = −1 em cima),
	// out[0] = o brilho (0..1: o desenho no cinza — a cor vem da camada) e out[1] = o alfa. Célula 0 = em cima à esquerda (o shader de
	// partículas conta as linhas de v = 0 e a textura sobe sem inverter).
	/** @param {BABYLON.Scene} scene @param {string} name @param {number} size @param {Float32Array} F @param {(F: Float32Array, f: number, u: number, v: number, out: Float32Array) => void} cellFn @returns {BABYLON.DynamicTexture} */
	static _sheet(scene, name, size, F, cellFn) {
		const t = new BABYLON.DynamicTexture(name, { width: size, height: size }, scene, true), c = /** @type {CanvasRenderingContext2D} */ (t.getContext());
		const img = c.createImageData(size, size), D = img.data, cell = size / 4, out = VfxManager._px;
		for (let f = 0; f < 16; f++) {
			const ox = (f % 4) * cell, oy = Math.floor(f / 4) * cell;
			for (let y = 0; y < cell; y++) {
				const v = (y + 0.5) / cell * 2 - 1;
				for (let x = 0; x < cell; x++) {
					cellFn(F, f, (x + 0.5) / cell * 2 - 1, v, out);
					const i = ((oy + y) * size + ox + x) * 4, L = Math.round(Math.max(0, Math.min(1, out[0])) * 255);
					D[i] = L; D[i + 1] = L; D[i + 2] = L; D[i + 3] = Math.round(Math.max(0, Math.min(1, out[1])) * 255);
				}
			}
		}
		c.putImageData(img, 0, 0);
		t.hasAlpha = true; t.update(false);
		return t;
	}
	// BOLA DE FOGO: uma nuvem de bordas rasgadas e miolo turbulento que cresce e se desfaz (o ruído come mais a cada quadro).
	/** @param {Float32Array} F @param {number} f @param {number} u @param {number} v @param {Float32Array} out */
	static _fireCell(F, f, u, v, out) {
		const t = f / 15, K = VfxManager.FBM_N / 2.2, ox = f * 17.3, oy = f * 9.1;
		const r = Math.sqrt(u * u + v * v), n = VfxManager._n(F, u * K + ox, v * K + oy), m = VfxManager._n(F, u * K * 2.3 + oy, v * K * 2.3 - ox);
		const d = 1 - r / (0.62 + 0.3 * t) + (n - 0.5) * (1.1 + 0.6 * t) - t * 0.25 * m;
		out[1] = VfxManager._ss(0, 0.3, d) * (1 - 0.35 * t);
		out[0] = 0.35 + 0.65 * VfxManager._ss(0.05, 0.8, d * (0.6 + 0.8 * m));
	}
	// FUMAÇA: nuvem macia e cheia (couve-flor), mais clara em cima (a luz do céu) e escura embaixo; abre e afina com o tempo.
	/** @param {Float32Array} F @param {number} f @param {number} u @param {number} v @param {Float32Array} out */
	static _smokeCell(F, f, u, v, out) {
		const t = f / 15, K = VfxManager.FBM_N / 2.6, ox = f * 11.7 + 40, oy = f * 5.3 + 20;
		const r = Math.sqrt(u * u + v * v), n = VfxManager._n(F, u * K + ox, v * K + oy), m = VfxManager._n(F, u * K * 2 - oy, v * K * 2 + ox);
		const d = 1 - r / (0.72 + 0.22 * t) + (n - 0.5) * 0.9;
		out[1] = VfxManager._ss(0, 0.45, d) * (0.92 - 0.3 * t);
		out[0] = Math.max(0, Math.min(1, 0.55 + 0.45 * (m - 0.5) * 2 * 0.6 - 0.22 * v + 0.15 * VfxManager._ss(0.2, 1, d)));
	}
	// CHAMA: a língua de fogo — larga e redonda na base, afinando numa ponta torcida; o ruído ROLA para cima um período inteiro nos
	// 16 quadros (o loop fecha sem salto) e dobra a língua mais quanto mais alto. Miolo claro, borda escura.
	/** @param {Float32Array} F @param {number} f @param {number} u @param {number} v @param {Float32Array} out */
	static _flameCell(F, f, u, v, out) {
		const N = VfxManager.FBM_N, h = (1 - v) * 0.5, scroll = f * N / 16;      // h: 0 na base, 1 na ponta
		const n = VfxManager._n(F, u * N * 0.18 + 7, v * N * 0.35 + scroll), n2 = VfxManager._n(F, u * N * 0.4 + 31, v * N * 0.7 + scroll * 2);
		const x = u + (n - 0.5) * 0.9 * h * h + (n2 - 0.5) * 0.18 * h;
		const w = 0.5 * Math.pow(Math.max(0, 1 - h), 0.75) * (0.8 + 0.4 * n2) + 0.02;
		const base = VfxManager._ss(0, 0.16, h);                                   // (a base arredondada)
		const d = (1 - Math.abs(x) / w) * base - (h > 0.55 ? (n2 - 0.35) * (h - 0.55) * 2.2 : 0);
		out[1] = VfxManager._ss(0, 0.35, d);
		out[0] = 0.45 + 0.55 * VfxManager._ss(0.15, 0.85, d) * (1 - 0.35 * h);
	}
	// A TURBULÊNCIA das partículas na GPU (VfxLayer.noise): um ruído de 128 px desenhado UMA vez (refreshRate 0) — as partículas o
	// atravessam ao se mover, e é isso que as faz ondular; redesenhá-lo todo quadro custaria um passe a mais por nada.
	/** @param {BABYLON.Scene} scene @returns {BABYLON.Texture | null} */
	static _noiseTexture(scene) {
		try {
			const t = new BABYLON.NoiseProceduralTexture('vfxNoise', 128, scene);
			t.animationSpeedFactor = 0; t.brightness = 0.5; t.octaves = 4; t.persistence = 0.8; t.refreshRate = 0;
			return t;
		} catch (e) { return null; }                                               // (sem procedurais: sem turbulência)
	}
}
VfxManager.NO_OPTS = Object.freeze({});
VfxManager.BOOM_LAYERS = Object.freeze(['flash', 'core', 'fire', 'plume', 'smoke', 'sparks', 'embers', 'dust']);
VfxManager.FIRE_LAYERS = Object.freeze(['flame', 'flameCore', 'fireEmbers', 'fireSmoke']);
VfxManager.FBM_N = 128;
VfxManager._px = new Float32Array(2);
VfxManager.WARM_OPTS = Object.freeze({ preset: 'small', light: false });
VfxManager.WARM_FIRE = Object.freeze({ intensity: 0.1 });
/** @type {VfxPoint} */
VfxManager._P = { x: 0, y: 0, z: 0 };
