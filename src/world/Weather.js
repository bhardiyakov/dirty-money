// ============================================================================
// Weather — o clima da cidade. Cinco estados que se alternam sozinhos (e se misturam suavemente):
//   clear    céu limpo
//   cloudy   nublado       — céu fechado SEM chuva: luz difusa, sombras fracas (somem), nuvens baixas na faixa de voo
//   drizzle  chuva fraca   — garoa fina, céu fechando, pouco vento
//   rain     chuva forte   — pancadas, vento, pista molhada, visibilidade menor
//   storm    tempestade    — chuva torrencial, vento forte, RELÂMPAGOS (clarão que ilumina tudo) e TROVÕES (som atrasado pela distância)
//
// `k` (0..1) é a intensidade da CHUVA, suavizada (engrossa e some devagar); `cover` (0..1) é a COBERTURA de nuvens, também suavizada
// (o nublado tem cobertura alta e chuva zero). Derivados (lidos por quem desenha, uma conta só aqui):
//   gloom   o quanto o céu fechado apaga o sol (DayNight: luz, cor, sombra; SkyDome: o azul vira cinza) — max(chuva, cobertura)
//   fogMul  quanto da distância de visão sobra (CompassCamera: a névoa da perseguição e do voo encurta na chuva)
// O que a chuva muda:
//   • visual: a chuva caindo na cena 3D (render/RainFx: riscos com MSAA, inclinados pelo vento, atrás dos prédios) e, na chuva forte,
//     pingos batendo no chão (anel + coroa de gotinhas); no canvas por cima, só o céu fechando nas bordas e o clarão dos raios;
//   • luz: DayNight escurece o sol, esfria a cor e, com tempo fechado, acende postes, janelas e faróis mais cedo;
//   • som: chuva contínua e trovões (AudioFX.rain / AudioFX.thunder);
//   • jogo: pista molhada (carros derrapam mais), trânsito mais cauteloso, a polícia enxerga menos longe, barcos balançam mais.
// O CALENDÁRIO (dezembro/2026): cada dia do jogo tem um TIPO, sorteado à meia-noite (Config.weather.days):
//   ensolarado  céu aberto o dia todo, com cúmulos de tempo bom (a cobertura `fair` do dia, que cresce à tarde)
//   nublado     o céu fecha de manhã e fica cinza até a noite (às vezes uma garoa)
//   chuvoso     nublado o dia todo, com 1–2 episódios de chuva (garoa ou chuva forte)
//   tempestade  manhã aberta e abafada, as nuvens crescem depois do almoço e o temporal desaba no fim da tarde (como no verão do Rio)
// O céu (render/SkyDome.js) mostra cada um: cúmulos com volume, o cinza fechado, a chuva com nuvens baixas correndo e o RAIO de
// verdade riscando o céu (Weather.bolt: a direção, de preferência na frente da câmera, e a semente do zigue-zague).
// Tecla Y troca de clima na mão; `dbg.weather('storm')` nos testes.
// ============================================================================

class Weather {
	static get STATES() {
		return {
			clear:   { k: 0,    cover: 0.12, label: 'Céu limpo',     msg: 'O céu abriu' },          // (a cobertura de verdade é a `fair` do dia)
			cloudy:  { k: 0,    cover: 0.84, label: 'Nublado',       msg: 'O céu fechou' },
			drizzle: { k: 0.34, cover: 0.9,  label: 'Chuva fraca',   msg: 'Começou a garoar' },
			rain:    { k: 0.7,  cover: 0.97, label: 'Chuva forte',   msg: 'Chuva forte! A pista está escorregadia' },
			storm:   { k: 1,    cover: 1,    label: 'Tempestade',    msg: '⚡ Tempestade! Raios e trovões, visibilidade ruim' },
		};
	}

	constructor(game) {
		this.g = game;
		Weather.cur = this;
		const C = Config.weather;
		this.state = C.start;
		this.k = Weather.STATES[this.state].k;          // intensidade da chuva, suavizada
		this.target = this.k;
		this.cover = Weather.STATES[this.state].cover;  // cobertura de nuvens, suavizada
		this.coverT = this.cover;
		this.fogMul = 1;
		this.override = 0; this.plan = null; this.rainyDay = false; this._lastHour = 0;
		this.dayType = 'sunny';                         // o tipo do dia: sunny | cloudy | rainy | storm (Config.weather.days)
		this.fair = 0.12;                               // a cobertura de cúmulos do céu aberto, sorteada por dia (Config.weather.fairCover)
		this.bolt = { x: 0, z: 1, seed: 1, vis: false }; // o último raio: direção (azimute), semente do zigue-zague, se aparece riscando o céu
		this.flash = 0;                                 // clarão de relâmpago (0..1)
		this._boltT = 6; this._pulses = []; this._rumble = [];
		this.wind = 0.2; this._windT = 0;               // inclinação da chuva (positivo = vem da esquerda)
		this.gripMul = 1; this.brakeMul = 1; this.sightMul = 1; this.trafficMul = 1;
		this.fx = null;                                 // the rain itself: render/RainFx.js (in the 3D scene, with the MSAA)
		this._makeOverlay();
	}

	// Abrigo mais perto de (x, z) até `maxD`: debaixo de um toldo de loja ou de uma cobertura de posto. { x, z } ou null.
	static shelterNear(x, z, maxD = 80) {
		if (!Weather._shelters) {
			const S = Weather._shelters = [];
			for (const b of CityGrid.blocks) for (const l of b.lots) for (const s of l.shops || []) {
				const m = s.a + 3, o = 0.9;
				S.push({ x: s.side === 'W' ? l.x0 - o : (s.side === 'E' ? l.x1 + o : m), z: s.side === 'S' ? l.z0 - o : (s.side === 'N' ? l.z1 + o : m) });
			}
			for (const b of CityGrid.blocks.concat(CityGrid.extraBlocks || [])) for (const c of b.canopies || []) S.push({ x: (c.x0 + c.x1) / 2, z: (c.z0 + c.z1) / 2 });
		}
		let best = null, bd = maxD * maxD;
		for (const s of Weather._shelters) {
			const dx = s.x - x, dz = s.z - z, d = dx * dx + dz * dz;
			if (d < bd) { bd = d; best = s; }
		}
		return best ? { x: best.x + (Math.random() - 0.5) * 3, z: best.z + (Math.random() - 0.5) * 3 } : null;
	}

	_rand([a, b]) { return a + Math.random() * (b - a); }
	get label() { return Weather.STATES[this.state].label; }
	get raining() { return this.k > 0.03; }
	// O céu fechado apagando o sol: a chuva, ou a cobertura (nublado ~0,4; a cobertura de céu limpo não conta).
	// (os cúmulos de um dia aberto — cobertura até ~0,45 — não apagam o sol; o nublado, 0,84, dá ~0,57)
	get gloom() { return Math.max(this.k, Math.max(0, (this.cover - 0.42) / 0.58) * 0.78); }
	// A cobertura do céu aberto agora: a do dia, crescendo à tarde (os cúmulos sobem com o calor) e menor de madrugada.
	fairNow() {
		const h = this.g.dayNight ? this.g.dayNight.hour : 12, bump = Math.exp(-Math.pow((h - 15) / 3.4, 2));
		return Math.min(0.5, this.fair * (0.6 + 0.65 * bump));
	}

	// Efeitos de jogo derivados de k (lidos por Vehicle, TrafficCar, PoliceManager, Helicopter, Boat).
	_derive() {
		const k = this.k;
		this.gripMul = 1 - 0.55 * k;         // pista molhada: derrapa bem mais (tempestade = metade da aderência)
		this.brakeMul = 1 - 0.4 * k;         // freia pior: a distância de parada cresce
		this.sightMul = 1 - 0.3 * k;         // chuva e névoa: a polícia enxerga menos longe
		this.trafficMul = 1 - 0.2 * k;       // motoristas mais cautelosos
		this.fogMul = 1 - 0.5 * k - 0.12 * Math.max(0, this.cover - 0.3);     // visibilidade: tempestade ~0,44, nublado ~0,95
	}

	// Troca de estado (instant: sem suavizar). manual: troca pedida à mão (tecla Y / debug) — o calendário só volta a mandar 60 s depois.
	set(state, instant = false, manual = false) {
		if (!Weather.STATES[state]) return this.state;
		const changed = state !== this.state;
		this.state = state;
		this.target = Weather.STATES[state].k;
		this.coverT = state === 'clear' ? this.fairNow() : Weather.STATES[state].cover;
		if (manual) this.override = 60;
		if (instant) { this.k = this.target; this.cover = this.coverT; this._derive(); }
		if (state === 'storm') this._boltT = 2 + Math.random() * 3;
		if (changed && this.g.ui && this.g._flash) this.g._flash(Weather.STATES[state].msg);
		return state;
	}

	// Y: próximo clima da lista (para demonstrar).
	cycle() {
		const order = ['clear', 'cloudy', 'drizzle', 'rain', 'storm'];
		return this.set(order[(order.indexOf(this.state) + 1) % order.length], false, true);
	}

	// ----------------------------------------------------------- calendário
	// Cada dia tem um TIPO (Config.weather.days). `plan` = [{ s, e, peak }] em horas do jogo, em ordem de prioridade (o primeiro que
	// cobre a hora manda): os episódios de chuva primeiro, o "fundo" nublado do dia depois. Episódio de chuva: o céu fecha (nublado),
	// garoa, sobe até o pico (garoa, chuva forte ou tempestade), volta a garoar e fica nublado antes de abrir.
	// O 1º dia do jogo: chuvoso com chance firstDayChance (o primeiro episódio começa logo, para o jogador ver); senão, ensolarado.
	_planDay(first) {
		const C = Config.weather, hour = this.g.dayNight ? this.g.dayNight.hour : 0;
		this.plan = [];
		const D = C.days || { sunny: 0.42, cloudy: 0.24, rainy: 0.22, storm: 0.12 };
		let type = 'sunny';
		if (first) type = Math.random() < C.firstDayChance ? 'rainy' : 'sunny';
		else {
			const tot = Object.values(D).reduce((a, v) => a + v, 0);
			let r = Math.random() * tot;
			for (const [k, w] of Object.entries(D)) { r -= w; if (r <= 0) { type = k; break; } }
		}
		this.dayType = type;
		this.rainyDay = type === 'rainy' || type === 'storm';
		this.fair = this._rand(C.fairCover || [0.08, 0.4]) * (type === 'storm' ? 1.3 : 1);       // (dia de temporal: manhã abafada, mais cúmulos)
		const free = (s, e) => !this.plan.some((p) => p.peak !== 'cloudy' && s < p.e + 1.5 && e > p.s - 1.5);
		if (type === 'cloudy') {
			const s = this._rand([4, 9]), e = this._rand([17, 23]);
			if (Math.random() < (C.cloudyDrizzle || 0.35)) { const len = this._rand([0.8, 2]), d = this._rand([s + 1, e - len - 1]); this.plan.push({ s: d, e: d + len, peak: 'drizzle' }); }
			this.plan.push({ s, e, peak: 'cloudy' });
		} else if (type === 'rainy') {
			const n = Math.random() < 0.4 ? C.episodesPerRainyDay[1] : C.episodesPerRainyDay[0];
			const W = Object.assign({}, C.peakWeights); delete W.storm;
			const total = Object.values(W).reduce((a, v) => a + v, 0);
			for (let i = 0; i < n; i++) {
				const len = this._rand(C.episodeHours);
				// 1º dia: o primeiro episódio começa logo (1–4 h de jogo); nos outros, qualquer hora do dia
				const s = first && i === 0 ? hour + 1 + Math.random() * 3 : Math.random() * (24 - len), e = Math.min(24, s + len);
				if (!free(s, e)) continue;                                                       // episódios nunca colam um no outro
				let r = Math.random() * total, peak = 'rain';
				for (const [k, w] of Object.entries(W)) { r -= w; if (r <= 0) { peak = k; break; } }
				this.plan.push({ s, e, peak });
			}
			if (!first) this.plan.push({ s: this._rand([3, 7]), e: this._rand([19, 24]), peak: 'cloudy' });      // (fechado entre um e outro)
		} else if (type === 'storm') {
			const s = this._rand([14, 17.5]), e = Math.min(24, s + this._rand([1.8, 3.2]));
			this.plan.push({ s, e, peak: 'storm' });
			this.plan.push({ s: s - this._rand([1.5, 3]), e: Math.min(24, e + this._rand([1, 2.5])), peak: 'cloudy' });   // (as nuvens crescem antes e ficam depois)
		}
	}

	// Que clima o calendário manda agora (hora do jogo)?
	_planned() {
		const h = this.g.dayNight.hour;
		for (const p of this.plan) {
			if (h < p.s || h >= p.e) continue;
			const u = (h - p.s) / (p.e - p.s);
			if (p.peak === 'cloudy') return 'cloudy';
			return u < 0.08 || u > 0.92 ? 'cloudy' : u < 0.22 || u > 0.78 ? 'drizzle' : p.peak;
		}
		return 'clear';
	}

	// ------------------------------------------------------------------ frame
	update(dt) {
		if (this.override > 0) this.override -= dt;
		else if (this.g.dayNight) {
			const h = this.g.dayNight.hour;
			if (!this.plan || h < this._lastHour - 1) this._planDay(!this.plan);            // virou o dia (ou 1ª vez): sorteia o dia
			this._lastHour = h;
			const want = this._planned();
			if (want !== this.state) this.set(want);
		}
		if (this.state === 'clear') this.coverT = this.fairNow();
		this.k += (this.target - this.k) * Math.min(1, dt * 0.45);
		if (Math.abs(this.target - this.k) < 0.002) this.k = this.target;
		this.cover += (this.coverT - this.cover) * Math.min(1, dt * 0.3);          // (as nuvens chegam um pouco antes e vão embora depois da chuva)
		if (Math.abs(this.coverT - this.cover) < 0.002) this.cover = this.coverT;
		this._derive();
		// Vento: vai e volta devagar; mais forte com a intensidade.
		this._windT += dt;
		this.wind = (0.12 + 0.34 * this.k) * (0.75 + 0.25 * Math.sin(this._windT * 0.23)) + 0.05 * Math.sin(this._windT * 1.7) * this.k;

		this._lightning(dt);
		this._draw(dt);
		AudioFX.rain(this.k);
	}

	// ------------------------------------------------------------ relâmpagos
	// Só com tempestade (e bem de longe, raros, na chuva forte): clarão em 2 pulsos + trovão atrasado (som viaja devagar).
	_lightning(dt) {
		const k = this.k, C = Config.weather;
		if (k > 0.6) {
			this._boltT -= dt;
			if (this._boltT <= 0) {
				const storm = k > 0.88;
				this._boltT = storm ? this._rand(C.boltEvery) : this._rand([16, 34]);
				this._bolt(storm ? 0.75 + Math.random() * 0.25 : 0.3 + Math.random() * 0.25, storm);
			}
		}
		// pulsos agendados -> flash
		let f = 0;
		for (let i = this._pulses.length - 1; i >= 0; i--) {
			const p = this._pulses[i];
			p.t += dt;
			const u = (p.t - p.at) / p.len;
			if (u < 0) continue;
			if (u >= 1) { this._pulses.splice(i, 1); continue; }
			f = Math.max(f, p.a * (u < 0.15 ? u / 0.15 : Math.pow(1 - (u - 0.15) / 0.85, 2)));
		}
		this.flash = f;
		for (let i = this._rumble.length - 1; i >= 0; i--) {
			const r = this._rumble[i];
			r.t -= dt;
			if (r.t <= 0) { AudioFX.thunder(r.power); this._rumble.splice(i, 1); }
		}
	}

	// Um raio: 2 a 3 piscadas; o trovão chega 0,3–2,6 s depois (quanto mais fraco o clarão, mais longe e mais tarde).
	_bolt(power, close) {
		// o risco no céu (SkyDome): perto, quase sempre à frente da câmera (±45°); longe, em qualquer direção, só o clarão nas nuvens
		const cam = this.g.scene && this.g.scene.activeCamera, f = cam && cam.getDirection ? cam.getDirection(BABYLON.Axis.Z) : null;
		const a = (f && Math.random() < 0.8 ? Math.atan2(f.x, f.z) : Math.random() * Math.PI * 2) + (Math.random() - 0.5) * 1.6;
		this.bolt.x = Math.sin(a); this.bolt.z = Math.cos(a); this.bolt.seed = 1 + Math.random() * 97; this.bolt.vis = close || Math.random() < 0.5;
		const n = 2 + (Math.random() < 0.4 ? 1 : 0);
		let at = 0;
		for (let i = 0; i < n; i++) { this._pulses.push({ t: 0, at, len: 0.12 + Math.random() * 0.22, a: power * (i === 0 ? 1 : 0.55 + Math.random() * 0.4) }); at += 0.09 + Math.random() * 0.16; }
		const delay = close ? 0.25 + Math.random() * 1.1 : 1.4 + Math.random() * 2.2;
		this._rumble.push({ t: delay, power: power * (close ? 1 : 0.55) });
	}

	// ------------------------------------------------------------- chuva na tela
	// Canvas 2D sobre o jogo, na MESMA resolução interna do render (pixels grandes, como a arte). Fica abaixo do HUD.
	_makeOverlay() {
		const c = this.canvas = document.createElement('canvas');
		c.id = 'weatherFx';
		c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:5;image-rendering:pixelated;display:none;';
		document.body.appendChild(c);
		this.ctx = c.getContext('2d');
	}

	_fit() {
		const e = this.g.gameEngine.engine, w = e.getRenderWidth(), h = e.getRenderHeight();
		if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
	}

	_draw(dt) {
		const k = this.k, cv = this.canvas, ctx = this.ctx, g = this.g, indoors = !!Interiors.active;
		if (!this.fx && g.scene && g.camera && typeof RainFx !== 'undefined') this.fx = new RainFx(g.scene);
		if (this.fx) this.fx.update(dt, k, this.flash, g.camera, SpriteMaterial.sharedTint(), indoors);
		const on = (k > 0.2 || this.flash > 0.01) && !indoors;
		if (!on) { if (cv.style.display !== 'none') { cv.style.display = 'none'; ctx.clearRect(0, 0, cv.width, cv.height); } return; }
		if (cv.style.display === 'none') cv.style.display = 'block';
		this._fit();
		const W = cv.width, H = cv.height;
		ctx.clearRect(0, 0, W, H);

		// Escurecimento fechado do céu (além da luz do mundo): vinheta azul-acinzentada nas bordas.
		if (k > 0.2) {
			const gr = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
			gr.addColorStop(0, 'rgba(10,18,34,0)'); gr.addColorStop(1, `rgba(10,18,34,${0.42 * (k - 0.2)})`);
			ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
		}

		// Clarão do relâmpago.
		if (this.flash > 0.01) { ctx.fillStyle = `rgba(225,232,255,${Math.min(0.2, this.flash * 0.18)})`; ctx.fillRect(0, 0, W, H); }      // (de leve: o raio no céu e a luz do mundo já clareiam)
	}
}
Weather.cur = null;
memoStatics(Weather, 'STATES');
