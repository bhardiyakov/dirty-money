// ============================================================================
// Ambience — o SOM DO LUGAR, que muda com o lugar, a hora e o tempo. O burburinho, o MAR e a buzina ao longe são GRAVADOS (SoundBank:
// crowd_street / crowd_market, sea_surf / sea_open, horn_*); o resto é sintetizado (Web Audio), e o sintetizado cobre também enquanto as gravações carregam. Roda num relógio
// próprio (~8×/s): continua com os mini-jogos abertos (o mundo para; o bar não fica mudo).
//   Camadas contínuas (ganho suave para o alvo): trânsito (ronco grave, mais no rush), multidão (burburinho: na rua comercial de dia;
//   dentro das lojas, cresce com a lotação), ondas (na orla), grilos (à noite, em bairro, parque, favela), zumbido de lâmpada
//   (mercado, farmácia, banco), a chuva abafada no telhado (dentro, chovendo).
//   Música: o RÁDIO DO BAR (pagode de cavaquinho e pandeiro, com som de caixinha), a batida da academia, o funk distante na favela à
//   noite (quando não tem baile).
//   Sons avulsos: buzina, freio de ônibus, cachorro latindo, passarinhos de manhã, gaivotas na praia, copos tilintando no bar e no
//   restaurante, o bipe do caixa.
// DISTÂNCIA: cada som do lugar vem de ONDE ele está, e some com a distância e com a ALTURA de quem ouve (AudioFX.listener.h):
//   • o mar: pelos metros até a linha d'água do MAR de verdade (WorldMap: campo de distância) — na areia, as ondas cheias; a uma
//     quadra, baixinho; no interior, nada. Lago não tem arrebentação. Nadando/no barco longe da costa: o mar aberto.
//   • trânsito, burburinho, grilos, funk: são do chão — no viaduto quase igual, no avião/helicóptero somem (AudioFX.lift).
//   • os avulsos (buzina, latido, gaivota) já contam a altura na distância (AudioFX.dist).
// E o que está mudo NÃO RODA: cada camada (ruído, zumbido, loop gravado) só existe enquanto se ouve; muda por alguns segundos,
// é parada e desligada (_bed) — longe do mar não há loop de mar rodando, no avião não há trânsito nem multidão.
// ============================================================================

const Ambience = {
    started: false, t: 0, oneT: {},

    start() {
        if (this.started) return;
        this.started = true;
        setInterval(() => { try { this._tick(0.12); } catch (e) { /* (áudio não pode derrubar o jogo) */ } }, 120);
    },
    _ok() { return typeof AudioFX !== 'undefined' && AudioFX._ok(); },

    // ------------------------------------------------------------------ camadas
    // Uma camada SOB DEMANDA: v > 0 → existe (criada por make() na hora) e o ganho vai para v; v = 0 → o ganho desce e, depois de
    // `hold` s calada, a fonte é parada e desligada do grafo (não gasta nada). make() devolve { gain, end() } (ou null: não dá agora).
    BEDS: {},
    _bed(key, v, make, tc = 0.6, hold = 4) {
        const B = this.BEDS;
        let b = B[key];
        if (v > 0.0015) {
            if (!b) { const n = make(); if (!n) return null; b = B[key] = { n, quiet: 0 }; }
            b.quiet = 0; this._to(b.n.gain, v, tc);
            return b.n;
        }
        if (!b) return null;
        this._to(b.n.gain, 0, tc);
        if ((b.quiet += this._dt || 0.12) > hold + tc * 4) { try { b.n.end(); } catch (e) { /* (já parada) */ } delete B[key]; }
        return null;
    },
    // Quantas camadas estão vivas agora (testes / depuração).
    get live() { return Object.keys(this.BEDS); },
    _layer(name, { type = 'lowpass', f = 400, q = 0.7, f2 = null, rate = 1 } = {}) {
        const ctx = AudioFX.ctx, src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), gain = ctx.createGain();
        src.buffer = this._brown(); src.loop = true; src.playbackRate.value = rate;
        flt.type = type; flt.frequency.value = f; flt.Q.value = q;
        gain.gain.value = 0;
        src.connect(flt);
        let last = flt;
        if (f2) { const f2n = ctx.createBiquadFilter(); f2n.type = 'highpass'; f2n.frequency.value = f2; flt.connect(f2n); last = f2n; }
        last.connect(gain); gain.connect(AudioFX.master);
        src.start(ctx.currentTime + Math.random() * 0.5);
        return { gain, flt, v: 0, end() { src.stop(); gain.disconnect(); } };
    },
    _hum() {                                                              // o zumbido da lâmpada fluorescente (120 Hz + harmônicos)
        const ctx = AudioFX.ctx, hum = ctx.createGain(), os = [];
        hum.gain.value = 0; hum.connect(AudioFX.master);
        for (const [f, v] of [[120, 1], [240, 0.5], [360, 0.2]]) { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = v; o.connect(g); g.connect(hum); o.start(); os.push(o); }
        return { gain: hum, end() { for (const o of os) o.stop(); hum.disconnect(); } };
    },
    // Loop gravado como camada (null enquanto a gravação não chegou).
    _rec(g) { const L = typeof SoundBank !== 'undefined' && SoundBank.loop(g); return L ? { gain: L.gain, src: L.src, end() { L.src.stop(); L.gain.disconnect(); } } : null; },
    // As camadas sintetizadas vivas agora (compatibilidade: Ambience.L.waves…).
    get L() { const B = this.BEDS, o = {}; for (const k of ['traffic', 'crowd', 'waves', 'roof', 'hum']) o[k] = B[k] ? B[k].n : null; return o; },
    get RC() { const B = this.BEDS; return B.crowd_street || B.crowd_market ? { street: B.crowd_street && B.crowd_street.n, market: B.crowd_market && B.crowd_market.n, party: B.crowd_party && B.crowd_party.n } : null; },
    get SEA() { const B = this.BEDS; return B.sea_surf || B.sea_open ? { surf: B.sea_surf && B.sea_surf.n, open: B.sea_open && B.sea_open.n } : null; },
    // Ruído "marrom" (mais grave que o branco): fundo de trânsito, mar, multidão.
    _brown() {
        if (this._bBuf) return this._bBuf;
        const ctx = AudioFX.ctx, n = ctx.sampleRate * 3, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
        let last = 0;
        for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
        return (this._bBuf = b);
    },
    LAYERS: {
        traffic: { type: 'lowpass', f: 260, q: 0.6 },
        crowd: { type: 'bandpass', f: 650, q: 0.9, rate: 1.6 },
        waves: { type: 'lowpass', f: 900, q: 0.5, rate: 0.9 },
        roof: { type: 'lowpass', f: 700, q: 0.4, rate: 2.2 },
    },
    _synth(k, v, tc) { return this._bed(k, v, () => (k === 'hum' ? this._hum() : this._layer(k, this.LAYERS[k])), tc); },
    _setup() {
        if (this.radio) return;
        const ctx = AudioFX.ctx;
        this.radio = ctx.createGain(); this.radio.gain.value = 0;          // a música passa por um "alto-falante" pequeno
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 0.55;
        this.radio.connect(bp); bp.connect(AudioFX.master);
        this.music = ctx.createGain(); this.music.gain.value = 0; this.music.connect(AudioFX.master);       // (batida sem filtro: academia, funk longe)
        this.funkLp = ctx.createBiquadFilter(); this.funkLp.type = 'lowpass'; this.funkLp.frequency.value = 220;
        this.funk = ctx.createGain(); this.funk.gain.value = 0; this.funk.connect(this.funkLp); this.funkLp.connect(AudioFX.master);
    },
    _to(node, v, tc = 0.6) { if (!node) return; node.gain.setTargetAtTime(v, AudioFX.ctx.currentTime, tc); },

    // ------------------------------------------------------------------ onde estou, que horas são
    _where(g) {
        const P = g.player ? g.player.position : { x: 0, z: 0 }, out = { inside: !!(typeof Interiors !== 'undefined' && Interiors.active), shop: null, biome: null, district: null };
        if (out.inside) { out.shop = Interiors.active.shop; return out; }
        const b = typeof CityGrid !== 'undefined' ? CityGrid._blockAtPoint(P.x, P.z) : null;
        out.biome = b ? b.biome : null; out.district = b ? b.district : null;
        const S = this.seaAt(P.x, P.z, AudioFX.listener.h);
        out.beach = S.surf; out.open = S.open; out.shore = S.shore;
        return out;
    },

    // O MAR daqui: { shore: m até a linha d'água do mar (na água: até a terra), wet: em cima do mar, surf: 0..1 (as ondas quebrando —
    // cheias até ~15 m da areia, somem a ~130 m; a altura conta: do avião não se ouve), open: 0..1 (o mar aberto, de dentro d'água
    // ou do barco, longe da areia) }. Lago: nada (água parada). Fora do mundo: mar aberto.
    SURF_FULL: 15, SURF_GONE: 130,
    seaAt(x, z, h = 0) {
        const M = typeof WorldMap !== 'undefined' && WorldMap._dSea ? WorldMap : null, out = { shore: Infinity, wet: false, surf: 0, open: 0 };
        if (!M) return out;
        const k = M.index(x, z), c = Config.world.cell;
        if (k < 0) { out.wet = true; out.shore = 400; }
        else if (M.land[k]) out.shore = M._dSea[k] * c;
        else if (M.isSea[k]) { out.wet = true; out.shore = M.dist[k]; }
        else return out;                                                                  // (lago)
        const d = Math.hypot(out.shore, h * 1.3), F = this.SURF_FULL, G = this.SURF_GONE;
        out.surf = d <= F ? 1 : Math.pow(Math.max(0, 1 - (d - F) / (G - F)), 1.6);
        if (out.wet) out.open = Math.min(1, Math.max(0, (out.shore - 8) / 40)) * Math.max(0, 1 - h / 45);
        return out;
    },

    _tick(dt) {
        const g = window.game;
        if (!g || !g.dayNight || !this._ok()) return;
        this._setup();
        this.t += dt; this._dt = dt;
        const W = this._where(g), h = g.dayNight.hour, night = h >= 20 || h < 5, rain = typeof Weather !== 'undefined' && Weather.cur ? Weather.cur.k : 0;
        const dens = typeof StreetLife !== 'undefined' ? StreetLife.density(h, rain) : 1;
        const mini = (typeof Pool !== 'undefined' && Pool.active) || (typeof Truco !== 'undefined' && Truco.active) || (typeof Porrinha !== 'undefined' && Porrinha.active) || (typeof Domino !== 'undefined' && Domino.active);
        const duck = mini ? 0.55 : 1;                                     // (no mini-jogo o bar fica de fundo)
        let traffic = 0, crowd = 0, waves = 0, roof = 0, hum = 0, radio = 0, music = 0, funk = 0;
        const up = W.inside ? 1 : AudioFX.lift(150), upCrowd = W.inside ? 1 : AudioFX.lift(45);         // (lá de cima, a rua não chega)
        const CW = this.crowdNow = upCrowd > 0.02 ? this._crowdNow(g, W) : { k: 0, party: 0, n: 0 };     // (no avião nem conta o povo lá embaixo)
        if (W.inside) {
            const st = W.shop.style;
            traffic = 0.012;
            crowd = st === 'stadium' ? 0.11 : 0.075 * CW.k;                         // (lotação do salão: _crowdNow; o Colosso: a torcida)
            hum = ['mart', 'pharmacy', 'bank_branch', 'bank_hq', 'guns', 'clothes', 'jewelry'].includes(st) ? 0.006 : 0;
            radio = st === 'bar' ? 0.09 : ['burger', 'bakery', 'pizza'].includes(st) ? 0.045 : 0;
            music = st === 'gym' ? 0.08 : 0;
            roof = rain > 0.05 ? 0.05 * rain : 0;
            this._ones(g, W, h, night, true);
        } else {
            const city = W.biome && ['downtown', 'commercial', 'port', 'plaza', 'residential', 'industrial'].includes(W.biome);
            traffic = (city ? 0.07 : W.district === 'favela' ? 0.03 : W.biome ? 0.035 : 0.012) * Math.min(1.4, dens) * (night ? 0.6 : 1) * up;      // (fora da cidade: a estrada, baixinho)
            crowd = 0.065 * CW.k;                                                    // (quem está perto de verdade: _crowdNow — rua vazia, silêncio)
            if (typeof Landmarks !== 'undefined') crowd = Math.max(crowd, Landmarks.crowdSound(g.player.position.x, g.player.position.z, h));      // a torcida em volta do Colosso aberto
            if (typeof StandCrowd !== 'undefined') { const P = g.activeCar ? g.activeCar.position : g.player.position; crowd = Math.max(crowd, StandCrowd.sound(P.x, P.z)); }      // a arquibancada do autódromo na corrida
            crowd *= upCrowd;
            if (crowd > 0.065 * CW.k + 0.01) CW.party = Math.max(CW.party, Math.min(0.85, crowd * 8));          // (torcida: a gritaria por cima)
            waves = 0.11 * (W.beach || 0) * (0.75 + 0.25 * Math.sin(this.t * 0.9));
            funk = W.district === 'favela' && (h >= 21 || h < 4) && !(typeof Baile !== 'undefined' && Baile.on) ? 0.12 * AudioFX.lift(220) : 0;
            if (night && !mini && AudioFX.listener.h < 12) this._crickets(W);
            this._ones(g, W, h, night, false);
        }
        const real = this._realCrowd(crowd * duck, W, CW.party * duck * upCrowd, CW.n), sea = this._realSea(W.inside ? 0 : duck, W, g, rain);
        this._synth('traffic', traffic * duck); this._synth('crowd', real ? 0 : crowd * duck); this._synth('waves', sea ? 0 : waves * duck, 0.3);
        this._synth('roof', roof * duck); this._synth('hum', hum * duck); this._to(this.radio, radio * duck, 0.4); this._to(this.music, music * duck, 0.4); this._to(this.funk, funk * duck, 1.2);
        // chuva: dentro, o som da rua some quase todo (o telhado é a camada `roof`)
        if (AudioFX._rain) { AudioFX._rain.lp.frequency.setTargetAtTime(W.inside ? 650 : 5200 + 2600 * rain, AudioFX.ctx.currentTime, 0.3); if (W.inside) AudioFX._rain.gain.gain.setTargetAtTime(rain * 0.04, AudioFX.ctx.currentTime, 0.3); }
        if (radio > 0) this._pagode(dt);
        if (music > 0) this._gymBeat(dt);
        if (funk > 0) this._funkBeat(dt);
    },

    // LOTAÇÃO de agora em volta de quem ouve → o burburinho. { k: 0..1+ (quanta gente), party: 0..1 (festa), n: pessoas }:
    //   rua: quem está a até 28 m (os de perto valem 1, os do anel de fora menos) — com 2 ou menos é silêncio, com ~22 é cheio;
    //   dentro: a ocupação do salão (clientes ÷ capacidade, ShopLife) × 1,25 (fechado, as vozes batem nas paredes e somam);
    //   festa: o baile funk no morro, o bloco de carnaval / a festa junina / o réveillon (Calendar.fest), a roda de samba (StreetLife),
    //   a torcida do Colosso e da arquibancada — e qualquer aglomeração grande (mais de 18 pessoas em volta) também vira festa.
    _crowdNow(g, W) {
        const out = { k: 0, party: 0, n: 0 }, P = AudioFX.listener;
        if (W.inside) {
            const S = typeof ShopLife !== 'undefined' && ShopLife.active ? ShopLife : null;
            const n = S ? S.agents.filter((a) => a.role === 'customer').length : 0, cap = S && S.capacity ? Math.max(4, S.capacity()) : 12;
            out.n = n; out.k = Math.min(1.25, (n / cap) * 1.25);
            if (W.shop && W.shop.style === 'stadium') { out.k = 1; out.party = 0.9; }
            else if (n >= 8 && n / cap > 0.7) out.party = Math.min(0.5, (n / cap - 0.7) * 1.5);       // (bar lotado: vira festa)
            return out;
        }
        let n = 0;
        if (g.npcManager) for (const q of g.npcManager.npcs) {
            if (!q.alive || q.rag) continue;
            const d = hypot(q.position.x - P.x, q.position.z - P.z);
            if (d < 28) n += d < 12 ? 1 : (28 - d) / 16;
        }
        const near = (x, z, r) => hypot(x - P.x, z - P.z) < r;
        const F = typeof Calendar !== 'undefined' && Calendar.fest, E = typeof StreetLife !== 'undefined' && StreetLife.ev;
        let party = 0;
        if (F && near(F.x, F.z, 70)) { party = Math.max(party, 0.85); n += (F.actors ? F.actors.length : 10) * 0.6; }                      // (bloco, junina, réveillon)
        if (E && E.kind === 'samba' && near(E.x, E.z, 45)) { party = Math.max(party, 0.65); n += (E.actors ? E.actors.length : 6) * 0.6; }    // (roda de samba)
        if (typeof Baile !== 'undefined' && Baile.on && Baile.c && near(Baile.c.x, Baile.c.z, (Baile.radius || 60) + 30)) party = Math.max(party, 0.9);
        if (n > 18) party = Math.max(party, Math.min(0.6, (n - 18) / 20));                                                                     // (aglomeração)
        out.n = Math.round(n * 10) / 10; out.k = Math.max(0, Math.min(1, (n - 2) / 20)); out.party = party;
        return out;
    },

    // Burburinho gravado: a rua (vozes, passos, trânsito leve), o mercado/salão (vozes mais perto) e a FESTA (vozes altas, gritaria
    // boa: crowd_party). Dentro e na rua cheia, mais o de mercado; vazio, nada. Devolve se assumiu (o sintetizado fica mudo).
    _realCrowd(v, W, party = 0, n = 0) {
        if (typeof SoundBank === 'undefined' || !SoundBank.has('crowd_street') || !SoundBank.has('crowd_market')) return false;
        const k = Math.min(0.6, v * 8.5), mk = W.inside ? 0.8 : n > 10 ? 0.6 : 0.15, pk = Math.min(0.5, party * 0.5);
        this._bed('crowd_market', k * mk, () => this._rec('crowd_market'), 0.8);
        this._bed('crowd_street', k * (1 - mk), () => this._rec('crowd_street'), 0.8);
        this._bed('crowd_party', SoundBank.has('crowd_party') ? pk : 0, () => this._rec('crowd_party'), 1.2);
        this.crowdGain = { k, party: pk };
        return true;
    },

    // Mar gravado: as ondas quebrando na areia (W.beach: perto da linha d'água) e o mar aberto (W.open: dentro d'água, no barco, longe da
    // areia); com chuva, mais forte. duck: 0 dentro de casa (o mar some), 0,55 no mini-jogo. Devolve se assumiu (o sintetizado fica mudo).
    _realSea(duck, W, g, rain) {
        if (typeof SoundBank === 'undefined' || !SoundBank.has('sea_surf') || !SoundBank.has('sea_open')) return false;
        const pl = g.player, boat = g.mode === 'car' && g.activeCar && g.activeCar.spec && g.activeCar.spec.boat, wet = boat || (pl && (pl.swimming || (pl.depth || 0) > 0.5));
        const r = 1 + 0.4 * (rain || 0), surf = W.beach || 0, open = Math.max(W.open || 0, wet ? 0.6 * Math.max(0.3, surf) : 0);
        const ks = Math.min(0.6, 0.374 * surf * (1 - 0.6 * Math.min(1, open))) * r * duck, ko = Math.min(0.5, 0.3 * open) * r * duck;
        this._bed('sea_surf', ks, () => this._rec('sea_surf'), 0.6);
        this._bed('sea_open', ko, () => this._rec('sea_open'), 0.6);
        this.seaK = ks + ko;
        return true;
    },

    // ------------------------------------------------------------------ música
    // Pagode no rádio do bar (~96 bpm em 16 avos): acordes de cavaquinho (I–vi–ii–V), surdo no 2, pandeiro em todas.
    _pagode(dt) {
        const ctx = AudioFX.ctx, S = 60 / 96 / 4;
        this._pq = (this._pq || 0) + dt;
        if (this._pNext == null || this._pNext < ctx.currentTime) this._pNext = ctx.currentTime + 0.05;
        while (this._pNext < ctx.currentTime + 0.3) {                      // agenda um pouco à frente (o relógio é grosso)
            const i = (this._pStep = ((this._pStep || 0) + 1)) % 16, bar = Math.floor(this._pStep / 16) % 4, t = this._pNext;
            const CH = [[60, 64, 67], [57, 60, 64], [62, 65, 69], [55, 59, 62]][bar];
            if ([0, 3, 6, 8, 10, 14].includes(i)) for (const n of CH) this._pluck(this.radio, 440 * Math.pow(2, (n + 12 - 69) / 12), t, 0.06, 0.16);
            if (i === 4 || i === 12) this._drum(this.radio, 90, t, 0.5, 0.3);
            this._hat(this.radio, t, i % 4 === 2 ? 0.07 : 0.03);
            this._pNext += S;
        }
    },
    _gymBeat(dt) {
        const ctx = AudioFX.ctx, S = 60 / 124 / 4;
        if (this._gNext == null || this._gNext < ctx.currentTime) this._gNext = ctx.currentTime + 0.05;
        while (this._gNext < ctx.currentTime + 0.3) {
            const i = (this._gStep = ((this._gStep || 0) + 1)) % 16, t = this._gNext;
            if (i % 4 === 0) this._drum(this.music, 60, t, 0.9, 0.25);
            if (i % 4 === 2) this._hat(this.music, t, 0.08);
            if (i === 4 || i === 12) this._snare(this.music, t, 0.25);
            this._gNext += S;
        }
    },
    _funkBeat(dt) {                                                       // tamborzão longe (abafado pelo lowpass)
        const ctx = AudioFX.ctx, S = 60 / 130 / 4;
        if (this._fNext == null || this._fNext < ctx.currentTime) this._fNext = ctx.currentTime + 0.05;
        while (this._fNext < ctx.currentTime + 0.3) {
            const i = (this._fStep = ((this._fStep || 0) + 1)) % 16, t = this._fNext;
            if ([0, 3, 6, 10, 12].includes(i)) this._drum(this.funk, 55, t, 1, 0.3);
            this._fNext += S;
        }
    },
    _pluck(dest, f, t, vol, dur) {
        const ctx = AudioFX.ctx, o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle'; o.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
    },
    _drum(dest, f, t, vol, dur) {
        const ctx = AudioFX.ctx, o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(f * 2.2, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
    },
    _hat(dest, t, vol) {
        const ctx = AudioFX.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = AudioFX._noise(); f.type = 'highpass'; f.frequency.value = 6500;
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + 0.07);
    },
    _snare(dest, t, vol) {
        const ctx = AudioFX.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = AudioFX._noise(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8;
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
        s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + 0.16);
    },

    // ------------------------------------------------------------------ sons avulsos
    _every(key, min, max) { const now = this.t; if (this.oneT[key] == null) this.oneT[key] = now + min + Math.random() * (max - min); if (now < this.oneT[key]) return false; this.oneT[key] = now + min + Math.random() * (max - min); return true; },
    _around(r0, r1) { const L = AudioFX.listener, a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0); return { x: L.x + Math.cos(a) * r, z: L.z + Math.sin(a) * r }; },
    _ones(g, W, h, night, inside) {
        const ctx = AudioFX.ctx;
        if (inside) {
            const st = W.shop.style;
            if (['bar', 'italian', 'japanese', 'pizza'].includes(st) && this._every('clink', 2.5, 7)) { const t = ctx.currentTime; for (const [f, d] of [[2400 + Math.random() * 600, 0], [3300, 0.04]]) this._ping(f, t + d, 0.035); }
            if (['mart', 'pharmacy', 'burger', 'bakery'].includes(st) && this._every('beep', 6, 14)) { const t = ctx.currentTime; this._beep(1800, t, 0.04); this._beep(1800, t + 0.12, 0.04); }
            return;
        }
        const city = W.biome && ['downtown', 'commercial', 'port', 'plaza'].includes(W.biome);
        if (city && !night && this._every('honk', 9, 22)) { const p = this._around(25, 70); this._honk(p.x, p.z); }
        if (city && this._every('bus', 25, 60)) { const p = this._around(20, 60); this._busBrake(p.x, p.z); }
        if ((night || W.district === 'favela') && this._every('dog', 14, 40)) { const p = this._around(25, 80); this._bark(p.x, p.z); }
        if (h >= 5 && h < 9 && (W.biome === 'park' || W.biome === 'residential' || W.biome === 'forest' || W.biome === 'plaza') && this._every('bird', 2, 6)) { const p = this._around(8, 30); this._bird(p.x, p.z); }
        if (W.beach > 0.3 && !night && this._every('gull', 6, 16)) { const p = this._around(15, 50); this._gull(p.x, p.z); }
    },
    _out(x, z, maxD, vol) { const s = AudioFX.ctx && AudioFX._spatial(x, z, maxD, vol); if (!s) return null; const ctx = AudioFX.ctx, g = ctx.createGain(); g.gain.value = s.g; if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = s.pan; g.connect(p); p.connect(AudioFX.master); } else g.connect(AudioFX.master); return g; },
    _ping(f, t, vol) { const ctx = AudioFX.ctx, o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35); o.connect(g); g.connect(AudioFX.master); o.start(t); o.stop(t + 0.4); },
    _beep(f, t, vol) { const ctx = AudioFX.ctx, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(0.0001, t + 0.08); o.connect(g); g.connect(AudioFX.master); o.start(t); o.stop(t + 0.1); },
    _honk(x, z) {
        if (typeof SoundBank !== 'undefined' && SoundBank.play(['horn_bus', 'horn_moto', 'horn_car', 'horn_car', 'horn_car', 'horn_old'][Math.floor(Math.random() * 6)], x, z, { vol: 0.2, maxDist: 90, dur: 0.2 + Math.random() * 0.4, fo: 0.05, rate: 0.9 + Math.random() * 0.25, dark: 1.4 })) return;
        const out = this._out(x, z, 90, 0.16); if (!out) return;
        const ctx = AudioFX.ctx, t = ctx.currentTime, d = 0.18 + Math.random() * 0.3, lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.connect(out);
        for (const f of [392, 494]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.setValueAtTime(0.5, t + d); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.05); o.connect(g); g.connect(lp); o.start(t); o.stop(t + d + 0.08); }
    },
    _busBrake(x, z) {
        const out = this._out(x, z, 80, 0.12); if (!out) return;
        const ctx = AudioFX.ctx, t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = AudioFX._noise(); s.loop = true; f.type = 'bandpass'; f.Q.value = 6; f.frequency.setValueAtTime(3800, t); f.frequency.exponentialRampToValueAtTime(2400, t + 0.9);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.8, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
        s.connect(f); f.connect(g); g.connect(out); s.start(t); s.stop(t + 1.2);
    },
    _bark(x, z) {
        const out = this._out(x, z, 100, 0.2); if (!out) return;
        const ctx = AudioFX.ctx, n = 2 + Math.floor(Math.random() * 3);
        for (let k = 0; k < n; k++) {
            const t = ctx.currentTime + k * (0.22 + Math.random() * 0.12), o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
            o.type = 'sawtooth'; o.frequency.setValueAtTime(520 + Math.random() * 120, t); o.frequency.exponentialRampToValueAtTime(260, t + 0.12);
            f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.4;
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
            o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + 0.17);
        }
    },
    _bird(x, z) {
        const out = this._out(x, z, 40, 0.07); if (!out) return;
        const ctx = AudioFX.ctx, n = 2 + Math.floor(Math.random() * 4), base = 2600 + Math.random() * 1600;
        for (let k = 0; k < n; k++) {
            const t = ctx.currentTime + k * 0.11, o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.4), t + 0.06);
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
            o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.1);
        }
    },
    _gull(x, z) {
        const out = this._out(x, z, 70, 0.09); if (!out) return;
        const ctx = AudioFX.ctx;
        for (let k = 0; k < 2; k++) {
            const t = ctx.currentTime + k * 0.32, o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'triangle'; o.frequency.setValueAtTime(1350, t); o.frequency.exponentialRampToValueAtTime(820, t + 0.26);
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
            o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3);
        }
    },
    // Grilos: trinados curtos e agudos, em vários pontos à volta.
    _crickets(W) {
        if (!['residential', 'park', 'forest', 'favela', 'plaza', 'beach'].includes(W.biome) && W.district !== 'favela') return;
        if (!this._every('cricket', 0.4, 1.4)) return;
        const p = this._around(6, 25), out = this._out(p.x, p.z, 30, 0.035); if (!out) return;
        const ctx = AudioFX.ctx, f = 4200 + Math.random() * 900;
        for (let k = 0; k < 3; k++) {
            const t = ctx.currentTime + k * 0.06, o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
            o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.05);
        }
    },
};
