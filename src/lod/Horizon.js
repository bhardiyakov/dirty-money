// ============================================================================
// Horizon — ATÉ ONDE SE VÊ com a câmera de 3ª pessoa: o horizonte da paisagem pela capacidade do aparelho.
//   far    o fim da névoa (m do olho, no chão; o voo soma a altitude — CompassCamera._horizon). Além dele tudo é a cor do céu, e o
//          recorte da câmera (maxZ) termina logo depois: o que passa dali nem é desenhado.
//   R      as faixas do detalhe (lod/DetailCuller.js, aplicadas por lod/AirLod.js — no chão e no voo):
//            fine  o miúdo (acabamento, meio-fio, fios, postes, placas, vitrines, brilhos)
//            mid   vegetação, pátios e degradês do chão
//            big   paredes, telhados, ruas, calçadas e o chão do terreno
//          além de big entra o MAPA DE LONGE (lod/FarProxy.js: o relevo, as quadras e cada prédio numa caixa — 77 mil triângulos para o
//          mapa inteiro), até o fim da névoa. Os marcos (Cristo, Pão de Açúcar, o morro) ficam até o fim dela (faixa far).
//   (à parte) Config.camera.chase.far — o raio da VIDA: pessoas, trânsito e a lógica deles. Não cresce com o horizonte: lá longe é
//          paisagem (como no GTA: o trânsito nasce a ~100 m).
// O nível gráfico (core/Graphics.js: horizon [começo, mínimo, máximo] e lod [fine, mid, big]) dá o começo e os limites; as faixas
// acompanham o horizonte (× horizonte ÷ começo, entre 0,6× e 1,5×). O REGULADOR (tick) SOBE o horizonte aos poucos enquanto o aparelho
// tem folga (nenhum quadro atrasado e o trabalho do quadro abaixo de 55% do tempo dele) e DESCE quando os quadros começam a atrasar —
// lembrando onde atrasou (ceil: só volta a passar dali depois de um tempo). A qualidade automática (core/AutoQuality.js) pede o
// horizonte de volta (giveBack) antes de tirar qualquer coisa da imagem. O horizonte alcançado fica guardado (por nível e placa): a
// sessão seguinte começa nele. Só com placa de vídeo de verdade: no rasterizador por software (os testes) fica no começo do nível.
// Ajustes › Gráficos avançados › Distância de visão (ou `?horizonte=N`) fixa um valor: o regulador para.
// A névoa muda devagar (cur anda até far a ~15%/s): o horizonte nunca "pula" na tela.
// Ciclo de vida: configure(preset) na carga (Graphics.apply) · tick(dtReal, paused) todo quadro (Game) · giveBack() · capMax(k).
// ============================================================================

const Horizon = {
	far: 400,                          // alvo (m)
	cur: 400,                          // o de agora (anda até far)
	start: 400, min: 250, max: 600,    // do nível gráfico
	base: { fine: 110, mid: 200, big: 360 },
	R: { fine: 110, mid: 200, big: 360, far: 400 },
	detailK: 1,                        // Ajustes › Distância dos detalhes (× as faixas fine e mid; 0 = até as paredes)
	fixed: false,                      // escolhido à mão (Ajustes, ?horizonte=N): o regulador não mexe
	adaptive: false,                   // o regulador está valendo (placa de vídeo de verdade, nada fixo)
	ceil: Infinity,                    // onde os quadros atrasaram da última vez (só volta a passar dali com o tempo)
	proxyReady: false,                 // o mapa de longe está montado (lod/AirLod.js): até lá, o horizonte não passa do terreno carregado
	stats: { grows: 0, shrinks: 0, gives: 0 },
	// STREAMING RINGS (Config.perf.rings — core/Graphics.js): with them the horizon is pinned to the far ring (>= Graphics.MIN_VIEW) and
	// the regulator moves `bandK` instead — the scale of the detail bands (near/mid rings) between BAND_MIN and bandMax.
	rings: null,
	bandK: 1, bandMax: 1.25, BAND_MIN: 0.6,
	_w: { t: 0, n: 0, late: 0 }, _good: 0, _bad: 0, _cool: 4, _ceilT: 0, _saveT: 0,

	// Do nível gráfico (Graphics.apply): p.horizon = [começo, mínimo, máximo], p.lod = [fine, mid, big] (m).
	configure(p) {
		const r = p.rings, h = r ? [r[2], r[2], r[2]] : p.horizon || [400, 250, 600], l = p.lod || [110, 200, 360];
		this.rings = r ? { near: r[0], mid: r[1], far: r[2] } : null;
		this.bandK = 1; this.bandMax = 1.25;
		this.start = h[0]; this.min = Math.min(h[1], h[0]); this.max = Math.max(h[2], h[0]);
		this.base = { fine: l[0], mid: l[1], big: l[2] };
		this.fixed = false; this.ceil = Infinity;
		this.far = this.cur = this.start;
		this._radii();
	},
	// Fixa o horizonte (Ajustes › Distância de visão; null = volta ao regulador, no começo do nível).
	setFixed(v) {
		if (v) { this.fixed = true; this.far = this.cur = Math.max(this.rings ? this.rings.far : 60, +v); }
		else { this.fixed = false; this.far = this.cur = this.start; }
		this.ceil = Infinity;
		this._radii();
	},
	// O horizonte que vale agora: o de agora (cur) ou, antes de o mapa de longe ficar pronto (~1 s depois da carga), no máximo o raio do
	// terreno em pedaços (Config.world.loadRadius) — além dele, na mata, ainda não haveria chão.
	effective() {
		if (this.proxyReady || typeof Config === 'undefined') return this.cur;
		return Math.min(this.cur, Math.max(Config.camera.chase.far || 80, (Config.world.loadRadius || 230) - 10));
	},
	setDetail(k) { this.detailK = k === undefined || k === null ? 1 : +k; this._radii(); },

	// Liga o regulador (Game, depois da carga): só com placa de vídeo de verdade e sem valor fixo. Retoma o horizonte guardado.
	init() {
		const q = typeof location !== 'undefined' ? location.search : '', m = q.match(/[?&]horizonte=(\d+)/);
		if (m) this.setFixed(+m[1]);
		const soft = typeof Graphics !== 'undefined' && Graphics.software;
		this.adaptive = !this.fixed && !soft && !/[?&]full\b/.test(q);
		if (!this.adaptive || typeof Store === 'undefined') return;
		const s = Store.getJSON('horizon', null);
		if (s && s.sig === this._sig() && s.far > 0) { this.far = this.cur = Math.max(this.min, Math.min(this.max, s.far)); if (this.rings && s.bandK > 0) this._setLevel(s.bandK); this._radii(); }
	},
	_sig() { return (typeof Graphics !== 'undefined' ? Graphics.level + (Graphics.phoneOn ? '+cel' : '') + (Graphics.minimal ? '+min' : '') + '|' + Graphics.gpu().renderer : '?').slice(0, 160); },

	// As faixas pelo horizonte de agora: as do nível × horizonte ÷ começo (0,6× a 1,5×), nunca além do horizonte.
	_radii() {
		const B = this.base, F = this.cur, k = this.rings ? this.bandK : Math.max(0.6, Math.min(1.5, F / this.start)), d = this.detailK * (typeof Rush !== 'undefined' ? Rush.bandK() : 1), R = this.R;
		R.big = Math.min(F, B.big * k);
		R.mid = Math.min(R.big, d > 0 ? B.mid * k * d : R.big);
		R.fine = Math.min(R.mid, d > 0 ? B.fine * k * d : R.big);
		R.far = F;
		this.ver = (this.ver | 0) + 1;
	},

	// Todo quadro (Game._loop, com o dt REAL): a névoa anda até o alvo e, com o regulador ligado, mede o ritmo dos quadros.
	tick(dt, paused) {
		if (this.cur !== this.far) {
			const s = Math.min(1, dt * 0.15 * Math.max(1, Math.abs(this.far - this.cur) / this.cur * 4));      // (~15%/s; longe do alvo, mais)
			this.cur += (this.far - this.cur) * s;
			if (Math.abs(this.far - this.cur) < 0.5) this.cur = this.far;
			this._radii();
		}
		if (!this.adaptive || paused || !(dt > 0) || dt > 0.5) return;
		if (typeof Interiors !== 'undefined' && Interiors.active) return;
		if (this._cool > 0) { this._cool -= dt; return; }
		const cap = (typeof Config !== 'undefined' && Config.perf.fpsCap) || 60, budget = 1 / cap, W = this._w;
		W.t += dt; W.n++; if (dt > budget * 1.25) W.late++;
		if (W.t < 1) return;
		const late = W.late / W.n, work = typeof Perf !== 'undefined' && Perf.frameAvg ? Perf.frameAvg / (budget * 1000) : 1;
		W.t = 0; W.n = 0; W.late = 0;
		if (late >= 0.2) { this._good = 0; if (++this._bad >= 2) { this._bad = 0; this._shrink(0.85); } return; }
		this._bad = Math.max(0, this._bad - 1);
		this._good = late < 0.03 && work < 0.55 ? this._good + 1 : 0;
		// (o teto aprendido sobe devagar: 5% a cada 30 s sem atraso)
		if (this.ceil < Infinity && (this._ceilT += 1) >= 30) { this._ceilT = 0; this.ceil *= 1.05; if (this.ceil >= this._levelMax()) this.ceil = Infinity; }
		if (this._good >= 4) {
			this._good = 0;
			const top = Math.min(this._levelMax(), this.ceil), lv = this._level();
			if (lv < top * 0.995) { this._setLevel(Math.min(top, lv * 1.08)); this.stats.grows++; this._radii(); this._save(); }
		}
	},
	// What the regulator moves: the horizon (legacy presets) or, with streaming rings, the detail-band scale (the horizon stays put).
	_level() { return this.rings ? this.bandK : this.far; },
	_levelMin() { return this.rings ? this.BAND_MIN : this.min; },
	_levelMax() { return this.rings ? this.bandMax : this.max; },
	_setLevel(v) { if (this.rings) this.bandK = Math.max(this.BAND_MIN, Math.min(this.bandMax, v)); else this.far = v; },
	_shrink(k) {
		const lv = this._level(), lo = this._levelMin();
		if (lv <= lo * 1.005) return false;
		this.ceil = Math.min(this.ceil, lv * 0.97); this._ceilT = 0;
		this._setLevel(Math.max(lo, lv * k)); this.stats.shrinks++; this._cool = 2.5;
		this._radii(); this._save();
		console.log(this.rings ? `[HORIZON] late frames: detail bands x${this.bandK.toFixed(2)}` : `[HORIZONTE] quadros atrasando: ${Math.round(this.far)} m`);
		return true;
	},
	// A qualidade automática ia descer um degrau: antes, o horizonte encolhe (true = encolheu, o degrau fica para depois).
	giveBack() { if (!this.adaptive) return false; const ok = this._shrink(0.82); if (ok) this.stats.gives++; return ok; },
	// Escada de processador da qualidade automática (distância de visão menor): baixa o teto do horizonte junto.
	capMax(k) {
		if (this.rings) { this.bandMax = Math.max(this.BAND_MIN, this.bandMax * k); if (this.bandK > this.bandMax) { this.bandK = this.bandMax; this._radii(); } return; }
		this.max = Math.max(this.min, Math.round(this.max * k)); if (this.far > this.max) { this.far = this.max; this._radii(); }
	},
	_save() {
		if (!this.adaptive || typeof Store === 'undefined') return;
		const t = performance.now();
		if (t - this._saveT < 5000) return;
		this._saveT = t;
		Store.setJSON('horizon', { sig: this._sig(), far: Math.round(this.far), bandK: +this.bandK.toFixed(3) });
	},
};
// (Graphics já rodou — ele vem antes no index.html: o nível escolhido deixou horizon, lod, horizonFixed e detailK em Config.perf)
if (typeof Config !== 'undefined' && Config.perf) {
	Horizon.configure(Config.perf);
	if (Config.perf.horizonFixed) Horizon.setFixed(Config.perf.horizonFixed);
	if (Config.perf.detailK !== undefined && Config.perf.detailK !== 1) Horizon.setDetail(Config.perf.detailK);
}
