// ============================================================================
// BichoDraw — a EXTRAÇÃO do jogo do bicho e a PULE (a aposta). Baseado em "Ganhou leva… do vale o impresso ao vale o escrito",
// a tese de Felipe Magalhães sobre a história social do bicho no Rio: 25 bichos, cada um com 4 dezenas; o resultado são 5 milhares
// (do 1º ao 5º prêmio); quem aposta escolhe a modalidade e se joga "na cabeça" (só o 1º prêmio) ou "do 1º ao 5º" (paga 1/5).
// O jogo se sustenta na CONFIANÇA: "vale o escrito" — o que está na pule é pago, sempre. Banqueiro que dá calote ou mexe no
// resultado perde o ponto (e os jornais de palpite viviam acusando os banqueiros de fraude).
//   • APOSTADOR   qualquer um faz a pule até as 14h (a extração é às 14h). Palpites do sonho e do jornal: folclore, sem vantagem.
//   • BANQUEIRO   (carreira Bicho, patente Banqueiro) as bancas recolhem as apostas da cidade, e a extração pode ESTOURAR a banca
//                 (milhar cercada por muita gente). DESCARGA: repassar parte do risco a um banqueiro maior (custa 10% do
//                 movimento e limita o prejuízo). MEXER NO RESULTADO: +25% no dia, mas a desconfiança sobe — e um dia vira escândalo.
// A tela é a aba BICHO do painel de Organização (ui/OrgUI.js). Salvo no save (SaveGame: bichoDraw).
// ============================================================================

const BichoDraw = {
    ANIMALS: ['Avestruz', 'Águia', 'Burro', 'Borboleta', 'Cachorro', 'Cabra', 'Carneiro', 'Camelo', 'Cobra', 'Coelho', 'Cavalo', 'Elefante', 'Galo', 'Gato', 'Jacaré', 'Leão', 'Macaco', 'Porco', 'Pavão', 'Peru', 'Touro', 'Tigre', 'Urso', 'Veado', 'Vaca'],
    ICONS: ['🦤', '🦅', '🫏', '🦋', '🐕', '🐐', '🐏', '🐫', '🐍', '🐇', '🐎', '🐘', '🐓', '🐈', '🐊', '🦁', '🐒', '🐖', '🦚', '🦃', '🐂', '🐅', '🐻', '🦌', '🐄'],
    MODS: { grupo: { name: 'Grupo (bicho)', pay: 18, digits: 0 }, dezena: { name: 'Dezena', pay: 60, digits: 2 }, centena: { name: 'Centena', pay: 600, digits: 3 }, milhar: { name: 'Milhar', pay: 4000, digits: 4 } },
    DREAMS: [['água', 15], ['defunto', 25], ['dinheiro', 17], ['mulher bonita', 19], ['briga', 16], ['criança', 3], ['casamento', 4], ['fogo', 22], ['viagem', 8], ['polícia', 9], ['santo', 2], ['festa', 13]],
    HOUR: 14, MAXBET: 1000,

    pules: [], last: null, hist: [], won: 0, lost: 0, played: 0, best: 0,
    form: { mod: 'grupo', val: 1, amt: 50, cerc: false },
    bank: { descarga: false, rig: false, suspicion: 0, estouros: 0, calotes: 0, net: 0 },
    _drawnDay: -1,

    day() { return typeof Economy !== 'undefined' ? Economy.day : 0; },
    hour(g) { return g && g.dayNight ? g.dayNight.hour : 12; },
    groupOf(n) { const dz = n % 100; return dz === 0 ? 25 : Math.ceil(dz / 4); },             // dezena 00 é a vaca
    label(gp) { return `${this.ICONS[gp - 1]} ${this.ANIMALS[gp - 1]} (${String(gp).padStart(2, '0')})`; },
    dezenas(gp) { const a = []; for (let k = 3; k >= 0; k--) a.push(String((gp * 4 - k) % 100).padStart(2, '0')); return a.join(' · '); },
    open(g) { return this.hour(g) < this.HOUR && this._drawnDay !== this.day(); },
    career(g) { return g && g.careers ? g.careers.list.find((c) => c.id === 'bicho') : null; },
    banker(g) { const c = this.career(g); return !!c && c.rank >= 2 && c.totalPts() > 0; },

    // Palpite do dia: o sonho (sorteado com a data — todo mundo sonha igual no mesmo dia) e o do jornal.
    dream() { const d = this.day(), D = this.DREAMS[(d * 7 + 3) % this.DREAMS.length]; return { what: D[0], gp: D[1] }; },
    paper() { return 1 + ((this.day() * 11 + 5) % 25); },

    // Pule: o que está escrito vale.
    bet(g) {
        const F = this.form, M = this.MODS[F.mod];
        if (!this.open(g)) return this._m(`A extração já correu: as pules reabrem amanhã (até as ${this.HOUR}h)`, false);
        const amt = Math.max(5, Math.min(this.MAXBET, Math.round(F.amt)));
        if (g.inventory.cash < amt) return this._m(`Faltam ${brl(amt - g.inventory.cash)}`, false);
        if (this.pules.length >= 6) return this._m('Seis pules por extração: o apontador não anota mais', false);
        const val = F.mod === 'grupo' ? Math.max(1, Math.min(25, F.val)) : Math.max(0, Math.min(10 ** M.digits - 1, F.val));
        g.inventory.cash -= amt; this.played++;
        this.pules.push({ mod: F.mod, val, amt, cerc: F.cerc, day: this.day() });
        return this._m(`Pule anotada: ${this.puleText(this.pules[this.pules.length - 1])}. Vale o escrito.`);
    },
    puleText(P) {
        const M = this.MODS[P.mod], v = P.mod === 'grupo' ? this.label(P.val) : String(P.val).padStart(M.digits, '0');
        return `${M.name} ${v} · ${brl(P.amt)} ${P.cerc ? 'do 1º ao 5º' : 'na cabeça'} (paga ${brl(this.payOf(P))})`;
    },
    payOf(P) { return Math.round(P.amt * this.MODS[P.mod].pay / (P.cerc ? 5 : 1)); },
    hits(P, prizes) {
        const M = this.MODS[P.mod], list = P.cerc ? prizes : prizes.slice(0, 1);
        return list.some((n) => (P.mod === 'grupo' ? this.groupOf(n) === P.val : n % 10 ** M.digits === P.val));
    },

    // ------------------------------------------------------------------ a extração
    draw(g) {
        const prizes = []; for (let i = 0; i < 5; i++) prizes.push(Math.floor(Math.random() * 10000));
        this.last = { day: this.day(), prizes };
        this.hist.unshift(this.last); if (this.hist.length > 7) this.hist.length = 7;
        this._drawnDay = this.day();
        let win = 0; const lines = [];
        for (const P of this.pules) if (this.hits(P, prizes)) { const v = this.payOf(P); win += v; lines.push(this.puleText(P)); }
        const staked = this.pules.reduce((s, P) => s + P.amt, 0);
        if (this.pules.length) {
            if (win) { g.inventory.addCash(win); this.won += win; this.best = Math.max(this.best, win); if (typeof Juice !== 'undefined') Juice.banner('corre', 'GANHOU, LEVA!', `${lines[0]}${lines.length > 1 ? ` (+${lines.length - 1})` : ''} · +${brl(win)}`); }
            else { this.lost += staked; g._flash(`🦁 Deu ${this.label(this.groupOf(prizes[0]))} na cabeça (${String(prizes[0]).padStart(4, '0')}). Suas pules não deram.`); }
        }
        this.pules = [];
        if (this.banker(g)) this._bank(g);
    },
    // O banqueiro: a variância do dia (o movimento base das bancas já entra na virada do dia, em CareerBicho).
    _bank(g) {
        const c = this.career(g), B = this.bank, base = c.dayIncome(), d = c.data;
        let delta, why;
        const r = Math.random();
        if (r < 0.08) { B.estouros++; delta = -base * (1.5 + Math.random() * 2.5); why = 'ESTOUROU A BANCA: uma milhar cercada saiu na cabeça'; }
        else if (r < 0.3) { delta = -base * (0.1 + Math.random() * 0.3); why = 'dia ruim: muita gente acertou o bicho'; }
        else { delta = base * (0.05 + Math.random() * 0.3); why = 'dia bom: a banca segurou'; }
        if (B.descarga) { delta -= base * 0.1; if (delta < -base * 0.3) { delta = -base * 0.3; why += ' (a descarga segurou o prejuízo)'; } }
        if (B.rig) {
            delta += base * 0.25; B.suspicion = Math.min(100, B.suspicion + 12 + Math.random() * 10);
            if (B.suspicion > 60 && Math.random() < (B.suspicion - 50) / 120) {
                B.rig = false; B.suspicion = 20; d.opinion = Math.max(0, d.opinion - 30);
                for (const z of Object.keys(d.zones)) d.zones[z] = Math.floor(d.zones[z] / 2);
                if (typeof Juice !== 'undefined') Juice.banner('corrfail', 'ESCÂNDALO NO BICHO', 'O jornal provou que o resultado era de mentira: os apontadores largaram metade dos seus pontos');
                return;
            }
        } else B.suspicion = Math.max(0, B.suspicion - 4);
        delta = Math.round(delta / 10) * 10;
        if (delta < 0 && g.inventory.cash < -delta) {
            B.calotes++; d.opinion = Math.max(0, d.opinion - 20);
            for (const z of Object.keys(d.zones)) if (d.zones[z] > 0) d.zones[z]--;
            g.inventory.cash = 0;
            if (typeof Juice !== 'undefined') Juice.banner('corrfail', 'CALOTE NO BICHO', `Faltou ${brl(-delta)} para pagar os ganhadores. Vale o escrito: a praça não perdoa — perdeu um ponto em cada zona`);
            return;
        }
        if (typeof Ledger !== 'undefined') Ledger.hold('Carreira: JOGO DO BICHO', 1);
        g.inventory.cash += delta; B.net += delta;
        g._flash(`🦁 Extração das ${this.HOUR}h na sua banca: ${why} · ${delta >= 0 ? '+' : '−'}${brl(Math.abs(delta))}`);
    },

    act(g, a, arg) {
        const F = this.form;
        if (a === 'mod') { F.mod = arg; F.val = arg === 'grupo' ? Math.max(1, Math.min(25, F.val)) : F.val % 10 ** this.MODS[arg].digits; return; }
        if (a === 'val') { const M = this.MODS[F.mod]; const top = F.mod === 'grupo' ? 25 : 10 ** M.digits; F.val = F.mod === 'grupo' ? ((F.val - 1 + +arg + 25 * 40) % 25) + 1 : (F.val + +arg + top * 40) % top; return; }
        if (a === 'pick') { F.mod = 'grupo'; F.val = +arg; return; }
        if (a === 'rand') { const M = this.MODS[F.mod]; F.val = F.mod === 'grupo' ? 1 + Math.floor(Math.random() * 25) : Math.floor(Math.random() * 10 ** M.digits); return; }
        if (a === 'amt') { F.amt = Math.max(5, Math.min(this.MAXBET, F.amt + +arg)); return; }
        if (a === 'cerc') { F.cerc = !F.cerc; return; }
        if (a === 'bet') return this.bet(g);
        if (a === 'descarga') { this.bank.descarga = !this.bank.descarga; return this._m(this.bank.descarga ? 'Descarga contratada: o prejuízo de um dia fica limitado (custa 10% do movimento)' : 'Sem descarga: o risco é todo seu'); }
        if (a === 'rig') { this.bank.rig = !this.bank.rig; return this._m(this.bank.rig ? 'Você combinou o resultado com o pessoal da extração… até alguém desconfiar' : 'Resultado honesto de novo', !this.bank.rig); }
    },
    _m(t, ok = true) { if (typeof OrgUI !== 'undefined') OrgUI.msg(t, ok); return t; },

    update(g) {
        if (!g || !g._loadingHidden || !g.dayNight) return;
        if (this._drawnDay !== this.day() && this.hour(g) >= this.HOUR) this.draw(g);
    },
    statusSum() { return `${this.played} pules · ganhou ${brl(this.won)} · perdeu ${brl(this.lost)}${this.best ? ` · maior prêmio ${brl(this.best)}` : ''}`; },
    serialize() { return JSON.parse(JSON.stringify({ pules: this.pules, last: this.last, hist: this.hist, won: this.won, lost: this.lost, played: this.played, best: this.best, form: this.form, bank: this.bank, d: this._drawnDay })); },
    load(s) {
        Object.assign(this, { pules: [], last: null, hist: [], won: 0, lost: 0, played: 0, best: 0, form: { mod: 'grupo', val: 1, amt: 50, cerc: false }, bank: { descarga: false, rig: false, suspicion: 0, estouros: 0, calotes: 0, net: 0 }, _drawnDay: -1 });
        if (s) { Object.assign(this, JSON.parse(JSON.stringify(s))); this._drawnDay = s.d != null ? s.d : -1; }
    },
};
