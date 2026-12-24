// ============================================================================
// Graphics — the GRAPHICS QUALITY presets (Settings › Gráficos): Low, Medium, High and HD, or Automatic (the default), which picks one
// from what the device tells about itself. Applied once, on page load, right after config.js and before anything reads Config — a change
// in the settings is saved (dm_settings.graphics) and takes effect the next time the game opens.
//
//   level    resolution                     anti-aliasing    sun shadows   2.5D characters                    people / traffic   frame cap
//   low      75% of the window's pixels     off              off           8 directions, 160 MB, no AA        ½ / ½             30
//   medium   the screen's density (up to 1.5×) MSAA 4×        1024          8 directions, 256 MB, 4× SSAA      the light profile 30
//   high     the screen's density (up to 2×) MSAA 4×          2048          16 directions, 640 MB, 16× SSAA    full               30 (60 in the PC app)
//   hd       the screen's density (up to 3×) MSAA 8×          4096          16 directions, 1 GB, 16× SSAA      full               60
// (MSAA = the scene's geometry edges, render/Smooth.js — 8× only while the frame is ≤ 4 Mpx; SSAA = up to that many samples per pixel
// inside the characters' own shader, NpcArt: MSAA cannot smooth the inside of a sprite.)
// VIEW DISTANCE (lod/Horizon.js): every preset sees at least MIN_VIEW (1.6 km) through three streaming rings [near, mid, far]:
// Minimum 100/250/1600 m · Low 150/300/1600 · Medium 200/550/1600 · High 250/700/1600 · HD 300/900/2000 · modest phone 130/350 and
// 110/250. Near = full detail, colliders and live vehicles (at most `vehicles` rigid bodies); mid = merged walls/roofs, no physics;
// far = the FarProxy silhouettes. The frame-time regulator scales the detail bands, never the horizon.
//
// Automatic: a weak GPU (software renderers, old Mali / Adreno / PowerVR / Intel HD), very little memory or very few cores = low; a phone
// or tablet, ≤ 4 GB, ≤ 4 cores or integrated graphics (Intel UHD / Iris, AMD Radeon Graphics / Vega) = medium; anything else = high (HD is
// only ever chosen by hand). Each preset also has a pixel budget (maxPx: 1.5 / 2.4 / 4.2 Mpx, none at HD): past it — a 4K monitor — the
// picture is drawn smaller and scaled up (GameEngine._applyScale). The AutoQuality still steps the
// shadows down during play when the device cannot keep up. URL overrides for testing: `?gfx=low|medium|high|hd`; the old `?lite` =
// medium and `?full` = high.
// AJUSTES › GRÁFICOS AVANÇADOS (ui/GraphicsMenu.js): resolução, distância de visão, sombras, antisserrilhado, brilho, reflexo da água,
// relevo das fachadas, vegetação, detalhes, pessoas, nuvens — cada um por cima do nível (settings.gfx, aplicados por último: _custom).
// ============================================================================

const Graphics = {
	LEVELS: ['low', 'medium', 'high', 'hd'],
	MIN_VIEW: 1600,      // minimum view distance (m) of every preset: the far ring always reaches it
	CHOICES: ['auto', 'min', 'low', 'medium', 'high', 'hd'],
	LABEL: { auto: 'Automático', min: 'Mínimo', low: 'Low', medium: 'Medium', high: 'High', hd: 'HD' },
	// MÍNIMO (celular de entrada — o Low com os cortes de processador já ligados; Graphics.level continua 'low'): metade da gente e do
	// trânsito do Low, a névoa a 50 m, fachadas só com molduras e ar-condicionado, sem peças nos telhados nem pássaros, 3D das pessoas só
	// até 32 m (além disso já é névoa), terreno num raio de 130 m. Escolhido sozinho em aparelho muito fraco (detect) ou quando a
	// qualidade automática esgotou a escada de processador na sessão anterior (gfxMinNext).
	MIN: { renderScale: 0.5, crowd: 0.25, chaseFar: 45, rings: [100, 250, 1600], lod: [40, 100, 250], vehicles: 8, npc3dPolyR: 32, vegDensity: 0.4, colliderRadius: 140, vramMB: 48, lodBias: 2.2, npcNear: 6 },
	// (Low: 0,56 = os 75% de antes × os 75% que a TV de tubo tirava por cima, quando ela vinha ligada por padrão — o aparelho fraco
	// continua desenhando a mesma quantidade de pixels com a imagem limpa.)
	PRESETS: {
		low: { renderScale: 0.56, smooth: false, shadows: false, shadowSize: 512, npcDirs: 8, npcNear: 8, npcAA: 1, npcHalf: true, vramMB: 160, uploadMB: 1, crowd: 0.5, colliderRadius: 160, fps: 30, chaseFar: 80, rings: [150, 300, 1600], lod: [60, 150, 300], vehicles: 12, maxPx: 1.5e6, npc3d: 0, npc3dR: 0, npc3dPoly: 12, npc3dPolyR: 40, lodBias: 1.7, pom: false, pcf: 'low', trimChunk: 128, vegCell: 256, shadowEvery: 1, tightFar: true, vegDensity: 0.6 },
		medium: { renderScale: 1, dprCap: 1.5, smooth: true, msaa: 2, bloom: true, shadows: true, shadowSize: 1024, npcDirs: 8, npcNear: 12, npcAA: 2, vramMB: 256, uploadMB: 1, crowd: 0.7, colliderRadius: 190, fps: 30, chaseFar: 95, rings: [200, 550, 1600], lod: [100, 200, 550], vehicles: 18, maxPx: 1.8e6, npc3d: 6, npc3dR: 26, npc3dPoly: 999, npc3dPolyR: 70, lodBias: 1.25, pom: false, pcf: 'low', trimChunk: 128, vegCell: 256, shadowEvery: 2 },
		high: { renderScale: 1, dprCap: 2, smooth: true, msaa: 4, bloom: true, shadows: true, shadowSize: 2048, npcDirs: 16, npcNear: 17, npcAA: 3, vramMB: 640, uploadMB: 3, crowd: 1, colliderRadius: 220, fps: 60, chaseFar: 110, rings: [250, 700, 1600], lod: [150, 250, 700], vehicles: 28, hdCar: true, maxPx: 4.2e6, npc3d: 12, npc3dR: 36, npc3dPoly: 999, npc3dPolyR: 100, pom: true, pcf: 'medium', trimChunk: 64, vegCell: 256, shadowEvery: 1 },
		hd: { renderScale: 1, dprCap: 3, smooth: true, msaa: 8, bloom: true, shadows: true, shadowSize: 4096, npcDirs: 16, npcNear: 22, npcAA: 4, vramMB: 1024, uploadMB: 4, crowd: 1, colliderRadius: 220, fps: 60, chaseFar: 125, rings: [300, 900, 2000], lod: [200, 300, 900], vehicles: 40, hdCar: true, npc3d: 24, npc3dR: 50, npc3dPoly: 999, npc3dPolyR: 130, lodBias: 0.85, pom: true, pcf: 'high', trimChunk: 64, vegCell: 256, shadowEvery: 1 },
	},
	// GPUs that cannot carry the high preset (WEBGL_debug_renderer_info): software rasterisers and old mobile/integrated chips.
	// ("Microsoft Basic Render Driver" / WARP: o Windows sem driver de vídeo ou com a aceleração do navegador desligada — desenha na CPU)
	WEAK_GPU: /swiftshader|llvmpipe|software|basic render|\bwarp\b|mali-[2-4]\d\d|mali-t|adreno \(tm\) [2-5]\d\d|powervr sgx|powervr rogue g[e6]|intel.*hd graphics [2-5]\d{2,3}\b|gma/i,
	// Integrated graphics that draw the game but not at the high preset (shared memory, a fraction of a card's fill rate): Intel HD / UHD /
	// Iris (the old HD 2000–5000 are WEAK above) and the AMD APUs (Radeon Graphics, Vega, R5/R7). Automatic starts them at medium; the
	// AutoQuality steps down from there if needed. (Intel Arc and Apple's chips are not in the list: they carry the high preset.)
	MID_GPU: /intel\(r\) (u?hd|iris)|iris\(r\)|iris (xe|plus|pro)|radeon\(tm\) (vega|graphics|r[3-7] graphics)|radeon (vega|graphics)\b|vega \d+ graphics/i,
	// Software rasterisers (the test browser, a PC with no driver): no quality step makes them playable, so the AutoQuality's GPU steps
	// stay out of the way there (and the automated tests keep one, predictable configuration).
	SOFT_GPU: /swiftshader|llvmpipe|software|basic render|\bwarp\b/i,
	// ANTISSERRILHADO (AA) QUE DITA O NÍVEL DE DETALHE (nível gráfico em Automático): o jogo é desenhado com o detalhe barato do Mínimo
	// — o visual que ficou perfeito com o antisserrilhado 8× — e o AA escolhido sobe o detalhe só quando a pessoa pede mais. Os valores
	// acima de 8× não existem como MSAA na placa (o teto dela é 4× ou 8×): vêm do SUPERSAMPLING (desenha maior e reduz — Smooth.superK),
	// com o MSAA da placa por cima, até o total de amostras por pixel que o número diz.
	//   Desligado, 2×, 4×, 8×  → detalhe Mínimo (o padrão)     16× → Low     20× → Medium     30× → High
	AA_TIERS: [0, 2, 4, 8, 16, 20, 30],
	AA_LEVEL: { 0: 'min', 2: 'min', 4: 'min', 8: 'min', 16: 'low', 20: 'medium', 30: 'high' },
	aaTier: null,          // o tier que dita o nível nesta sessão (null: o nível gráfico foi escolhido à mão, ou é desenho por software)
	aaAutoTier: 8,         // o tier do "Automático" desta máquina
	// O tier padrão da máquina: 8× onde cabe; o aparelho fraco e o celular modesto começam abaixo.
	aaAuto(dev) {
		if (this.phone) return dev === 'high' || dev === 'medium' ? 4 : 2;
		return dev === 'min' ? 2 : dev === 'low' ? 4 : 8;
	},
	// O tier guardado (Ajustes › Gráficos avançados › Antisserrilhado), `?aa=N` (testes) ou null.
	aaSaved() {
		const q = typeof location !== 'undefined' ? location.search : '', m = /[?&]aa=(\d+)\b/.exec(q);
		if (m && this.AA_TIERS.includes(+m[1])) return +m[1];
		const v = this.custom().aa;
		return v !== undefined && v !== null && v !== 'auto' && this.AA_TIERS.includes(+v) ? +v : null;
	},
	choice: 'auto',
	level: 'high',

	// The saved choice (or the URL override), the level it resolves to, and the preset written into Config.
	init() {
		const q = typeof location !== 'undefined' ? location.search : '';
		this.choice = this._saved();
		const forced = /[?&]gfx=(min|low|medium|high|hd)\b/.exec(q);
		let lv = forced ? forced[1] : q.includes('lite') ? 'medium' : q.includes('full') ? 'high' : this.choice === 'auto' ? this.detect() : this.choice;
		// O AA DITA O NÍVEL: só com o nível em Automático (à mão ou `?gfx=` valem como sempre) e com placa de vídeo de verdade (o desenho por
		// software e os testes seguem a escada antiga; `?aa=N` liga o modo ali para teste).
		this.aaTier = null;
		if (!forced && this.choice === 'auto' && !q.includes('lite') && !q.includes('full') && (!this.software || /[?&]aa=\d+\b/.test(q))) {
			this.aaAutoTier = this.aaAuto(lv);
			const saved = this.aaSaved();
			this.aaTier = saved !== null ? saved : this.aaAutoTier;
			lv = this.AA_LEVEL[this.aaTier];
		}
		// (automático no Low e a sessão anterior esgotou a escada de processador: abre já no Mínimo)
		if (lv === 'low' && !forced && this.choice === 'auto' && this.aaTier === null && typeof Store !== 'undefined' && Store.getJSON('gfxMinNext', null)) lv = 'min';
		this.minimal = lv === 'min';
		this.level = this.minimal ? 'low' : lv;
		// Desenho na CPU (SOFT_GPU) num navegador de gente (não o dos testes): o Low mesmo se outro foi escolhido à mão — High ali dá ~1 FPS.
		// O aviso (softwareNotice) explica como ligar a placa de vídeo. `?gfx=` ainda força.
		this.softCapped = !forced && this.level !== 'low' && this.realSoftware;
		if (this.softCapped) this.level = 'low';
		// CELULAR MODESTO (até 4 GB): o Low e o Medium ganham os cortes de PHONE (a escolha à mão de High/HD é respeitada)
		this.phoneOn = this.phone && (this.level === 'low' || this.level === 'medium');
		let p = this.phoneOn ? Object.assign({}, this.PRESETS[this.level], this.PHONE[this.level]) : this.PRESETS[this.level];
		if (this.minimal) p = Object.assign({}, p, this.MIN);
		if (this.aaTier !== null) p = Object.assign({}, p, { smooth: true, msaa: Math.min(8, this.aaTier) });      // (o visual suave e o MSAA do tier; acima de 8×, Smooth.superK soma o supersampling)
		this.apply(p);
		if (this.aaTier !== null && this.base) this.base.msaa = this.aaAutoTier;      // (o "Automático" da linha Antisserrilhado: o tier padrão da máquina)
		console.log(`[GRÁFICOS] ${this.minimal ? 'Mínimo' : this.LABEL[this.level]}${this.aaTier !== null ? ' · AA ' + (this.aaTier ? this.aaTier + '×' : 'desligado') : ''}${this.phoneOn ? ' · celular' : ''}${this.choice === 'auto' && !forced ? ' (automático)' : ''}`);
	},
	// CELULAR MODESTO: tela de toque com até 4 GB de RAM (navigator.deviceMemory: Chrome/Android; o Safari não informa). Num aparelho assim
	// o navegador mata a aba bem antes de 1,5 GB e a placa de vídeo divide a memória com o resto: o Medium (2,2 GB no navegador dos
	// testes) não cabia. `?celular` força, `?celular=0` desliga. O S25 Ultra e afins (8 GB) seguem no Medium normal.
	get phone() {
		const q = typeof location !== 'undefined' ? location.search : '';
		if (/[?&]celular=0\b/.test(q)) return false;
		if (/[?&]celular\b/.test(q)) return true;
		const nav = typeof navigator !== 'undefined' ? navigator : {}, mem = nav.deviceMemory;
		const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
		return touch && typeof mem === 'number' && mem <= 4;
	},
	phoneOn: false,
	// O que muda no celular modesto, por cima do preset: 30 FPS (metade do trabalho e da bateria), tela a até 1,25× (a tela é pequena),
	// sem sombras nem brilho de verdade (cada um dobra desenhos ou passadas), MSAA 2×, menos gente na rua, a névoa mais perto (menos
	// cidade desenhada), atlas dos personagens 2,5D em meia resolução (um quarto da memória) e orçamento de 64 MB. Mais (Graphics.apply): personagens 3D só os mais perto, sem
	// espelho na água, fachadas sem a paralaxe de ~15 leituras por pixel, árvores com menos detalhe, sem a vegetação rasteira.
	PHONE: {
		medium: { dprCap: 1.25, maxPx: 0.85e6, msaa: 2, bloom: false, shadows: false, npcDirs: 8, npcNear: 10, npcAA: 2, npcHalf: true, vramMB: 64, crowd: 0.5, fps: 30, chaseFar: 75, rings: [130, 350, 1600], lod: [80, 130, 350], vehicles: 10, tightFar: true, vegDensity: 0.75 },
		low: { vramMB: 48, chaseFar: 70, rings: [110, 250, 1600], lod: [55, 110, 250], vehicles: 8, npcNear: 8 },
	},
	// Ajustes › Taxa de quadros: 'auto' (o do preset), 30 ou 60.
	FPS_CHOICES: ['auto', 30, 60],
	fpsChoice() {
		const f = (typeof Store !== 'undefined' && (Store.getJSON('settings', null) || {}).fps);
		return f === 30 || f === 60 ? f : 'auto';
	},
	_saved() {
		const g = (Store.getJSON('settings', null) || {}).graphics;
		return this.CHOICES.includes(g) ? g : 'auto';
	},
	// The choice after `choice` in the settings button's cycle, and how the button names a choice (Automatic shows what it picks here).
	next(choice) { return this.CHOICES[(this.CHOICES.indexOf(choice) + 1) % this.CHOICES.length]; },
	levelName() { return this.minimal ? this.LABEL.min : this.LABEL[this.level]; },
	label(choice) {
		const c = this.CHOICES.includes(choice) ? choice : 'auto';
		if (c !== 'auto') return this.LABEL[c];
		return `${I18n.t('graphics.auto')} (${this.LABEL[this._auto || (this._auto = this.detect())]})`;
	},

	// Automatic level from the device: the GPU first (a weak one decides alone), then touch, memory and cores.
	detect() {
		const nav = typeof navigator !== 'undefined' ? navigator : {}, mem = nav.deviceMemory || 8, cores = nav.hardwareConcurrency || 8;
		const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
		const gpu = this.gpu();
		if (touch && mem <= 2) return 'min';                                       // (celular de entrada: 2–3 GB — o navegador arredonda para 2)
		if (this.WEAK_GPU.test(gpu.renderer) || gpu.maxTexture < 4096 || mem <= 2 || cores <= 2) return 'low';
		if (touch || !gpu.webgl2 || mem <= 4 || cores <= 4 || this.MID_GPU.test(gpu.renderer)) return 'medium';
		return 'high';
	},
	// Is the picture drawn by the CPU? (see SOFT_GPU)
	get software() { return this.SOFT_GPU.test(this.gpu().renderer); },
	// ...on a player's browser, not the automated tests' one (Playwright sets navigator.webdriver).
	get realSoftware() { return this.software && !(typeof navigator !== 'undefined' && navigator.webdriver); },

	// Aviso na tela quando o navegador desenha na CPU: o jogo não tem como ficar fluido assim (nenhum preset resolve) — o jogador precisa
	// ligar a aceleração de hardware / o driver de vídeo. Uma vez por sessão; "Não mostrar de novo" guarda em dm_softGpuHide (fora de
	// dm_settings: o menu de pausa regrava aquele objeto inteiro).
	softwareNotice() {
		if (!this.realSoftware || typeof document === 'undefined') return;
		if (Store.get('softGpuHide')) return;
		const t = (k, v) => (typeof I18n !== 'undefined' ? I18n.t(k, v) : k), esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
		const el = document.createElement('div');
		el.id = 'soft-gpu-notice';
		el.setAttribute('role', 'alert');
		el.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:100000;max-width:min(560px,calc(100vw - 32px));box-sizing:border-box;'
			+ 'background:#1d1a17;color:#f3ece2;border:1px solid #e0a43a;border-radius:10px;padding:14px 16px;font:14px/1.45 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5)';
		const steps = ['gpu.soft.step1', 'gpu.soft.step2', 'gpu.soft.step3', 'gpu.soft.step4'].map((k) => `<li>${esc(t(k))}</li>`).join('');
		el.innerHTML = `<b style="color:#e0a43a">${esc(t('gpu.soft.title'))}</b><div style="margin:6px 0">${esc(t('gpu.soft.body', { gpu: this.gpu().renderer }))}</div>`
			+ `<ol style="margin:6px 0 10px 18px;padding:0">${steps}</ol>`
			+ `<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button data-k="hide">${esc(t('gpu.soft.hide'))}</button><button data-k="ok">${esc(t('gpu.soft.ok'))}</button></div>`;
		for (const b of el.querySelectorAll('button')) {
			b.style.cssText = 'font:inherit;padding:6px 12px;border-radius:6px;cursor:pointer;border:1px solid #e0a43a;' + (b.dataset.k === 'ok' ? 'background:#e0a43a;color:#1d1a17' : 'background:transparent;color:#f3ece2');
			b.addEventListener('click', (e) => {
				e.stopPropagation();
				if (b.dataset.k === 'hide') Store.set('softGpuHide', '1');
				el.remove();
			});
		}
		document.body.appendChild(el);
		console.warn(`[GRÁFICOS] desenho por software (${this.gpu().renderer})${this.softCapped ? ' — limitado ao Low' : ''}`);
	},
	// What a throwaway WebGL context tells about the GPU (renderer name, WebGL 2, largest texture).
	gpu() {
		if (this._gpu) return this._gpu;                                // (asked once: the answer does not change)
		const out = this._gpu = { renderer: '', webgl2: false, maxTexture: 8192 };
		try {
			const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
			if (!gl) return Object.assign(out, { maxTexture: 0 });
			out.webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
			out.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
			const dbg = gl.getExtension('WEBGL_debug_renderer_info');
			out.renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
			const lose = gl.getExtension('WEBGL_lose_context');
			if (lose) lose.loseContext();
		} catch (e) { /* keep the defaults */ }
		return out;
	},

	// Writes a preset into Config (before the game reads it).
	apply(p) {
		const P = Config.perf, A = Config.art, desktopApp = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
		P.renderScale = p.renderScale; P.bloom = !!p.bloom; P.dprCap = p.dprCap || 1; P.maxPixels = p.maxPx || 0; P.autoScale = 1; P.shadows = p.shadows; P.shadowSize = p.shadowSize; P.colliderRadius = p.colliderRadius;
		const fps60 = desktopApp || (typeof location !== 'undefined' && location.search.includes('fps60'));      // (PC app, or `?fps60` to test)
		// TETO DE FPS: o do preset (Medium e celular: 30 estáveis — 60 deixava notebook e celular no limite o tempo todo, quente e
		// oscilando; High/HD: 60) ou a escolha em Ajustes › Taxa de quadros (settings.fps: 'auto' | 30 | 60).
		const fpsPick = this.fpsChoice();
		P.fpsCap = fpsPick === 30 ? 30 : fpsPick === 60 ? 60 : p.fps > 30 || (fps60 && this.level === 'high') ? 60 : 30;
		P.lite = this.level === 'low' || this.level === 'medium';
		// (Medium — notebook com vídeo integrado e celular: MSAA 2×, sombra com PCF baixo e fachadas sem a paralaxe de oclusão, que custa ~15
		// leituras de textura por pixel de parede; High e HD mantêm)
		P.noPom = !p.pom; A.pcf = p.pcf || 'medium';
		A.smooth = p.smooth; A.msaa = p.msaa || 0; A.npcDirs = p.npcDirs; A.npcAA = p.npcAA || 1; A.vramMB = p.vramMB; A.uploadMB = p.uploadMB; A.npcHalf = !!p.npcHalf;
		this._crowd(p.crowd);
		if (A.char3d && A.char3d.npc) A.char3d.npc.nearDist = p.npcNear || 17;
		// NPCs EM 3D (bonecos de pontos — art/Char3D.js): só os mais perto. Cada um são milhares de quadradinhos com esqueleto no vertex
		// shader; sem limite (antes: 999 num raio de 400 m) o centro tinha 84 deles e eles eram 57% do quadro. Os outros seguem no 2,5D
		// (a arte de sempre: de longe não se vê a diferença). `?npc3d=N` troca o limite (para medir).
		// LOW POLY (o padrão desde nov/2026: ~2,5 mil triângulos perto, ~1 mil longe — cerca de 5× mais barato na placa que os pontos):
		// TODOS os NPCs à vista em 3D, até npc3dPolyR m; o desenho 2,5D fica só de reserva (o instante antes do modelo chegar, e além disso).
		const poly = typeof Char3D !== 'undefined' ? Char3D.polyOn : !!(A.char3d && A.char3d.poly);
		if (A.char3d && A.char3d.npc && p.npc3d !== undefined) {
			const nq = typeof location !== 'undefined' && location.search.match(/[?&]npc3d=(\d+)/);
			const n3 = poly && p.npc3dPoly !== undefined ? p.npc3dPoly : p.npc3d, r3 = poly && p.npc3dPolyR ? p.npc3dPolyR : p.npc3dR;
			A.char3d.npc.max = nq ? +nq[1] : n3; A.char3d.npc.radius = r3 || 30;
			A.char3d.npc.midDist = Math.min(A.char3d.npc.midDist || 32, Math.max(14, Math.round((r3 || 30) * 0.75)));
			// (o nível de detalhe dos NPCs 3D pelo tamanho na tela: no Low ele baixa mais cedo, no HD mais tarde — Char3D.lodBias)
			if (typeof Char3D !== 'undefined') Char3D.lodBias = p.lodBias || 1;
			P.lodBias = p.lodBias || 1;                          // (Char3D lê este na carga: na abertura ele ainda não existe aqui)
		}      // (TODOS os NPCs em 3D — art/Char3D.js; o nível gráfico decide até onde vai o modelo cheio)
		// (personagens em 3D: as folhas 2,5D só servem a quem ainda é desenhado nelas — pilotos de moto, o instante antes do modelo 3D
		// chegar —, então o orçamento delas na placa cai para no máximo 128 MB; antes elas ocupavam ~630 MB no High sem ninguém ver)
		if (A.char3d && A.char3d.on !== false) A.vramMB = Math.min(A.vramMB, 128);
		A.hdCar = !!p.hdCar;                                       // (o carro dirigido em alta definição: ~50 mil triângulos — Game._hdDrive)
		// O RAIO DA VIDA (chaseFar: pessoas, trânsito e a lógica deles em volta da câmera) e, à parte, o HORIZONTE da paisagem pelo aparelho
		// (lod/Horizon.js: [começo, mínimo, máximo] do fim da névoa e as faixas do detalhe [fine, mid, big] — além de big, o mapa de longe).
		if (p.chaseFar && Config.camera.chase) { Config.camera.chase.far = p.chaseFar; Config.camera.chase.near = Math.round(p.chaseFar * 0.45); }
		P.horizon = (p.horizon || [400, 250, 600]).slice(); P.lod = (p.lod || [110, 200, 360]).slice(); P.horizonFixed = 0; P.detailK = 1;
		// WORLD STREAMING RINGS [near, mid, far] (m): near = full detail and physics, mid = merged/simplified meshes without physics,
		// far = the FarProxy silhouettes up to the horizon (never below Graphics.MIN_VIEW). Horizon.configure reads P.rings; the
		// colliders never stream past the near ring, and the vehicle budget caps the live rigid bodies (vehicle/VehicleBudget.js).
		P.rings = p.rings ? [p.rings[0], p.rings[1], Math.max(p.rings[2], this.MIN_VIEW)] : null;
		if (P.rings) { P.horizon = [P.rings[2], P.rings[2], P.rings[2]]; P.colliderRadius = Math.min(P.colliderRadius, P.rings[0]); }
		P.vehicleBudget = p.vehicles || 0; P.vehicleSimR = P.rings ? P.rings[0] : 0;
		// MENOS MALHAS no Low e no Medium (notebook, celular): acabamentos em pedaços de 128 u e vegetação em células de 256 u — medido, a
		// CPU do render cai de 9,2 para 7,0 ms no centro e de 8,4 para 4,6 ms na favela (5.700 → 3.800 malhas; cada malha custa avaliar,
		// ligar o material e desenhar). High/HD (placa dedicada: triângulo é barato) ficam nos pedaços menores. E a SOMBRA do Medium é
		// redesenhada a cada 2 quadros (GameEngine.update: o sol só acompanha a câmera nesses quadros — sem desalinhar).
		if (Config.world && p.trimChunk) Config.world.trimChunk = p.trimChunk;
		P.vegCell = p.vegCell || 0; P.shadowEvery = p.shadowEvery || 1;
		// APARELHO FRACO (Low; o celular modesto, abaixo): os itens do chão só até perto do fim da vida (tightFar — world/Pickups) e a mata do
		// terreno é menos densa (vegDensity)
		P.tightFar = !!p.tightFar; P.vegDensity = p.vegDensity || 1;
		// (aparelho fraco: pedestres e carros NA TELA mas longe do jogador com a lógica a cada 2 quadros — NPCManager/TrafficManager)
		P.halfFar = this.level === 'low' || !!this.phoneOn;
		// (aparelho fraco desde a abertura: a pose de quem está de meia distância para longe a cada 2, 3 e 4 quadros — Char3D.LOD_EVERY — e a
		// lógica de longe a partir de 15 m; no Mínimo, 12 m e as peças miúdas fora — Walls3D, Roofs3D, Birds)
		P.minimal = !!this.minimal;
		// (ANIMAÇÃO por distância — de perto todo quadro; L1, L2, L3 a cada N quadros: Char3D.LOD_EVERY. Corte aceito em troca de fps: o
		// Medium também espaça a pose de quem está a meia distância, e o aparelho fraco espaça mais)
		// (pose de quem está longe a cada N quadros: a 30 FPS, 2 já é animação a 15 qps — dá para ver o "travado". Médio e acima: todo quadro
		// até o nível 2 e o bem longe a cada 2; o aparelho fraco ainda economiza)
		P.lodEvery = P.minimal ? [1, 3, 5, 8] : P.halfFar ? [1, 2, 3, 4] : this.level === 'medium' ? [1, 1, 2, 2] : [1, 1, 1, 2];
		// (SOMBRA no Medium — notebook de vídeo integrado: os acabamentos miúdos — antenas, ar-condicionado, caixas-d'água — saem do mapa
		// de sombra, que só desenha prédios, carros, árvores e gente: o mapa era quase metade vértices de acabamento)
		P.trimShadow = this.level !== 'medium';
		// (PÓS no Medium e no Low: sem o desfoque leve da gradação — 8 leituras a mais por pixel da tela inteira, Lighting; o brilho das luzes fica)
		P.gradeLite = this.level === 'medium' || this.level === 'low';
		P.halfFarR = P.minimal ? 8 : P.halfFar ? 15 : 22;
		if (P.minimal) { P.cover = false; P.waterMirror = false; if (Config.light) Config.light.contactAO = false; }
		// (Baixo: sem a vegetação rasteira — tufos, cascalho, capim, entulho: ~130 mil triângulos perto da câmera na rua, que as faixas
		// de distância não cortam — e sem a sujeira das paredes da periferia; Gráficos avançados › Vegetação rasteira ainda liga)
		if (this.level === 'low' || P.minimal) { P.cover = false; if (Config.light) Config.light.wallGrime = false; }      // (Mínimo: sem a faixa de sombra no pé dos prédios — 1 desenho)
		P.halfLogic = P.minimal;                                                          // (cenário e gestão em quadros alternados — Game._update)
		// (e o terreno que chega com a distância: em fatias menores por quadro e carregado num raio menor — a câmera do Low vê ~70 m, o
		// raio de 230 m montava pedaços que ninguém via, cada um um tranco de vários ms dirigindo)
		if (P.halfFar && Config.world) { Config.world.buildBudgetMs = 3; Config.world.loadRadius = Math.min(Config.world.loadRadius, P.minimal ? 130 : 170); }
		// (para medir: `?trim=N` pedaço dos acabamentos, `?celula=N` célula da vegetação 3D — em u)
		const qs = typeof location !== 'undefined' ? location.search : '', num = (k) => { const m = qs.match(new RegExp('[?&]' + k + '=(\\d+)')); return m ? +m[1] : 0; };
		if (num('trim') && Config.world) Config.world.trimChunk = num('trim');
		if (num('celula')) P.vegCell = num('celula');
		// celular modesto (PHONE): os cortes que não são números do preset
		P.phone = !!this.phoneOn;
		P.anisoMax = P.phone || P.minimal || this.level === 'low' ? 2 : this.level === 'medium' ? 4 : 0;      // (teto da filtragem anisotrópica: Lighting.init)
		if (P.phone) {
			const N = A.char3d && A.char3d.npc;
			if (N) Object.assign(N, { max: 4, radius: 22, midDist: 16, farThin: 0.5, veryFarThin: 0.15 });      // (bonecos de pontos: só os 4 mais perto)
			P.waterMirror = false;                                   // (o espelho redesenha prédios e árvores perto da água todo quadro)
			P.noPom = true;                                          // (fachadas: a paralaxe de oclusão custa ~15 leituras de textura por pixel de parede)
			P.cover = false;                                         // (vegetação rasteira: muitos desenhos pequenos)
			// MENOS MALHAS: cada malha do Babylon custa ~10 KB de JavaScript (matrizes, caixa, defines do material); o mundo tinha ~6.100.
			// Acabamentos em pedaços de 128 u (701 → ~200 malhas) e vegetação em células de 256 u (1.639 → ~500): um pouco mais de
			// vértice fora da tela, bem menos malhas e desenhos — no celular a névoa já corta o longe.
			// Postes, placas, brilhos e meio-fio (leves em vértices) em pedaços de 256 u: três a quatro malhas por pedaço.
			if (Config.world) { Config.world.trimChunk = 128; Config.world.detailChunk = 256; }      // (a célula da vegetação lê P.phone: Trees3D.CELL)
			// POR PIXEL (o chão é quase a tela inteira na câmera a 45°): sem o mapa de normais do chão, sem o desfoque da gradação (8
			// leituras a mais por pixel — Lighting) e sem o borrão do horizonte/velocidade (Trails: até 2 passadas de tela cheia).
			A.groundBump = false;
			if (A.trails) A.trails.on = false;
		}
		// A REFRAÇÃO da água (src/water: o fundo e quem está na água desenhados à parte, em meia resolução): fora em celular modesto e em placa
		// fraca. (com o antisserrilhado ditando o nível, o Mínimo é o padrão até em placa boa: aí quem decide é a máquina)
		const weak = (l) => l === 'low' || l === 'min';
		// (brilho do sol e do céu nas superfícies, gfx/SurfaceLook: também no detalhe barato do Automático, se a placa aguenta)
		P.surfaceLook = !(weak(this.level) || P.minimal) || (!P.phone && this.aaTier !== null && !weak(this.detect()));
		P.waterRefract = !P.phone && !(weak(this.level) || P.minimal ? this.aaTier === null || weak(this.detect()) : false);
		if (P.lite && typeof document !== 'undefined') document.documentElement.classList.add('no-blur');      // (no frosted-glass panels: ver Theme)
		// O NÍVEL como ficou (antes dos ajustes avançados): é o "Automático" de cada linha de Ajustes › Gráficos avançados
		this.base = { renderScale: P.renderScale, chaseFar: Config.camera.chase ? Config.camera.chase.far : 80, horizon: P.horizon[0], shadows: !!P.shadows, shadowSize: P.shadowSize,
			msaa: A.smooth ? A.msaa || 0 : 0, smooth: A.smooth !== false, bloom: !!P.bloom, waterMirror: P.waterMirror !== false, waterRefract: P.waterRefract, pom: !P.noPom, cover: P.cover !== false,
			vegDensity: P.vegDensity, detailK: 1, lodBias: P.lodBias || 1, clouds: true, photo: true };
		this._custom(P, A);
	},
	// AJUSTES › GRÁFICOS AVANÇADOS (ui/GraphicsMenu.js): o que a pessoa trocou por cima do nível — settings.gfx { chave: valor }; sem a
	// chave (ou 'auto') vale o do nível. Aplicados aqui, por último, na abertura; os que valem na hora o menu aplica também na hora.
	custom() { const g = typeof Store !== 'undefined' ? (Store.getJSON('settings', null) || {}).gfx : null; return g && typeof g === 'object' ? g : {}; },
	_custom(P, A) {
		const c = this.custom(), has = (k) => c[k] !== undefined && c[k] !== 'auto' && c[k] !== null;
		this.bootCustom = Object.assign({}, c);
		if (has('scale')) P.renderScale = Math.max(0.3, Math.min(1, +c.scale || 1));
		if (has('dist')) P.horizonFixed = Math.max(60, +c.dist || 0);                // (o horizonte fixo: o regulador do lod/Horizon.js para)
		if (has('shadows')) { P.shadows = c.shadows !== 'off'; if (c.shadows === 'low') P.shadowSize = 1024; else if (c.shadows === 'high') P.shadowSize = 2048; }
		A.aaOff = false;
		if (has('aa')) { const n = +c.aa || 0; A.aaOff = n === 0; if (n > 0) { A.msaa = Math.min(8, n); A.smooth = true; } }      // (0 = sem antisserrilhado, o resto do visual suave fica; acima de 8×: o resto vem do supersampling)
		A.aaTarget = A.aaOff ? 0 : (has('aa') ? +c.aa : this.aaTier !== null ? this.aaTier : (A.smooth ? A.msaa || 0 : 0));      // (as amostras por pixel que valem no total: Smooth.superK)
		if (has('bloom')) P.bloom = !!c.bloom;
		if (has('water')) P.waterMirror = P.waterRefract = !!c.water;
		if (has('pom')) P.noPom = !c.pom;
		if (has('cover')) P.cover = !!c.cover;
		if (has('veg')) P.vegDensity = +c.veg;
		if (has('detail')) P.detailK = +c.detail;
		if (has('npc')) P.lodBias = +c.npc;
		P.clouds = has('clouds') ? !!c.clouds : true;
		P.photo = has('photo') ? !!c.photo : true;                                   // (the colours of a photo: gfx/FilmPost.ts)
	},
	// People and traffic in the living world: the light profile at medium, half of it at low.
	_crowd(k) {
		if (k >= 1) return;
		const T = Config.traffic, cut = (n) => Math.max(1, Math.round(n * k));
		Config.npc.count = cut(Config.npc.count);
		Config.npc.graphicsScale = k;      // (population/PedestrianBudget: the cap of 70 follows the preset; the radius does not)
		// (os CARROS cortam menos — a raiz de k: rua vazia era o que mais se notava no celular; os longe da tela dormem, o desenho tem
		// recorte e a qualidade automática ainda tira carros com o processador no limite — TrafficManager._thin)
		const kc = Math.sqrt(k), cutC = (n) => Math.max(1, Math.round(n * kc));
		for (const key of ['count', 'parked']) T[key] = cutC(T[key]);
		for (const key of ['motos', 'motosParked', 'bicycles', 'bicyclesParked', 'couriers']) T[key] = cut(T[key]);
		T.spawnMax = Math.round(T.spawnMax * (0.5 + k / 2)); T.recycleDist = Math.round(T.recycleDist * (0.85 + k * 0.15));
	},
};

Graphics.init();          // (before the rest of the game reads Config)
