// ============================================================================
// Morro — a BOCA que você sobe até comandar, o que o morro recebe de volta e o BAILE como negócio.
//   • ASCENSÃO: olheiro → vapor (3 serviços) → gerente (a patente de Gerente de Frente, player/Missions.js) → DONO DO MORRO (dias de
//     gerência, tráfico, comunidade, soldados, irmão batizado e R$ 80 mil). Gerente leva comissão; dono fica com o movimento — e com a
//     folha dos soldados, o fiado, o ataque do rival e a operação da polícia.
//   • A GESTÃO: turnos (mais venda, mais pressão), preço, fiado (vende mais, parte não paga) e soldados. Mexe também no varejo do ATACADO
//     (crime/Atacado.js): Morro.rateMul() e priceMul().
//   • CONTRAPARTIDA: gás, remédio, creche, obra. A comunidade do seu lado esconde você e a mercadoria (Standing.cover, MegaOperacao).
//   • O BAILE: você banca (três tamanhos); a noite acontece na quadra (npc/Baile.js) e de manhã vem o apurado — com fama, gente nova,
//     pressão da polícia e, na guerra, visita do rival.
// ============================================================================

const Morro = Submundo.add('morro', {
    tab: 'morro',
    fresh() { return { dono: false, turnos: 2, preco: 'normal', fiado: false, deve: 0, sold: 2, since: null, closed: -1, debt: 0, social: {}, baile: null, inv: null, hist: [] }; },
    LEVELS: ['Olheiro', 'Vapor', 'Gerente da boca', 'Dono do morro'],
    PRECO: { barato: { n: 'Barato', p: 0.8, v: 1.35 }, normal: { n: 'Normal', p: 1, v: 1 }, caro: { n: 'Caro', p: 1.3, v: 0.65 } },
    SOCIAL: {
        gas: { emo: '🛢️', n: 'Botijão de gás para vinte casas', v: 1200, c: 4, cd: 3 },
        remedio: { emo: '💊', n: 'Remédio do posto', v: 2500, c: 7, cd: 4 },
        creche: { emo: '🧸', n: 'Conta da creche', v: 6000, c: 12, cd: 7 },
        obra: { emo: '🧱', n: 'Obra: escada e esgoto da viela', v: 20000, c: 25, cd: 14 },
    },
    BAILES: { p: { n: 'Paredão', v: 3000, r: [2500, 6000], fama: 1, heat: 6 }, m: { n: 'Baile de equipe', v: 9000, r: [8000, 20000], fama: 3, heat: 15 }, g: { n: 'Baile com atração', v: 28000, r: [26000, 68000], fama: 6, heat: 30 } },
    SOLD: 180, HIRE: 1500, BUY: 80000, MAX_SOLD: 16,

    home() { return Standing.homeId === 'cv'; },
    level() { if (!this.home()) return 0; if (this.S.dono) return 3; return Missions.rank >= 2 ? 2 : (Standing.missionsDone || 0) >= 3 ? 1 : 0; },
    open() { return Economy.day > this.S.closed; },
    runs() { return this.level() >= 2 && this.open(); },
    // o varejo do atacado segue a gestão da boca
    rateMul() { return this.level() < 2 ? 1 : this.open() ? this.PRECO[this.S.preco].v * (0.6 + 0.2 * this.S.turnos) * (this.S.fiado ? 1.15 : 1) : 0.3; },
    priceMul() { return this.level() < 2 ? 1 : this.PRECO[this.S.preco].p; },
    close(days, lost = 0) { if (this.level() < 2) return; this.S.closed = Math.max(this.S.closed, Economy.day + days - 1); this.S.sold = Math.max(0, this.S.sold - lost); },
    note(g, t) { Submundo.log(this.S.hist, t); Submundo.flash(g, t); },

    donoReqs(g) {
        const S = this.S;
        return [[this.level() >= 2, 'Ser gerente da boca'], [S.since != null && Economy.day - S.since >= 4, '4 dias de gerência'], [Standing.traffic >= 75, `Tráfico 75+ (tem ${Math.round(Standing.traffic)})`], [Standing.community >= 55, `Comunidade 55+ (tem ${Math.round(Standing.community)})`],
            [S.sold >= 5, `5 soldados (tem ${S.sold})`], [Faccao.status >= 2, 'Irmão batizado na facção'], [Submundo.has(g, this.BUY), `${brl(this.BUY)} para acertar com o dono antigo`]];
    },

    // ------------------------------------------------------------------ o movimento do dia
    income() {
        const S = this.S, P = this.PRECO[S.preco], full = 2400 * P.p * P.v * (0.5 + 0.25 * S.turnos) * (S.fiado ? 1.25 : 1) * (Atacado.stock > 0 ? 1.25 : 1) * (0.7 + Standing.traffic / 300);
        return Math.round((this.level() >= 3 ? full : full * 0.25) / 10) * 10;
    },
    payroll() { return this.level() >= 3 ? this.S.sold * this.SOLD : 0; },
    onNewDay(g) {
        const S = this.S;
        if (this.level() >= 2 && S.since == null) S.since = Economy.day;
        if (this.level() < 2) S.since = null;
        if (S.baile && Economy.day > S.baile.day + 1) this._apurado(g);
        if (S.dono && Processo.isX9()) { this._fall(g, 'ninguém obedece a X9'); return; }
        if (!this.runs()) return;
        const inv = g.inventory, v = this.income() * (Cadeia.inside() ? 0.6 : 1), fi = S.fiado ? Math.round(v * 0.22) : 0;
        S.deve += fi; inv.addCash(Math.round(v - fi));
        Standing.addHeat(S.turnos * (this.level() >= 3 ? 2.5 : 1), 'o movimento da boca');
        const pay = this.payroll();
        if (pay) {
            if (Submundo.pay(g, pay)) S.debt = 0;
            else if (++S.debt >= 3) { this._fall(g, 'três dias sem pagar os soldados'); return; }
            else { S.sold = Math.max(0, S.sold - 1); this.note(g, `💸 A folha dos soldados atrasou (${S.debt}/3): um deles largou o posto`); }
        }
        if (S.dono && Standing.community < 15) { this._fall(g, 'o morro inteiro virou a cara'); return; }
        const w = Faccao.war.state, p = 0.03 + (w === 'guerra' ? 0.14 : w === 'tensao' ? 0.05 : 0) - S.sold * 0.006;
        if (!S.inv && Math.random() < p) S.inv = { day: Economy.day, h: 15 + Math.random() * 7, n: Submundo.int(3, 5) };
    },
    _fall(g, why) {
        this.S.dono = false; this.S.since = null; this.S.sold = 2; this.S.debt = 0; Standing.add('traffic', -20);
        this.note(g, `👑 Tomaram o morro de você: ${why}`);
        Submundo.banner('corrfail', 'GOLPE NA BOCA', `Você não é mais o dono: ${why}`);
    },
    // O bonde do rival sobe para tomar a boca: com você no morro é tiro; longe, decidem os soldados.
    _invasion(g) {
        const S = this.S, I = S.inv, P = g.player.position, R = Faccao.rival(); S.inv = null;
        const lose = () => { this.close(2, 1); Atacado.stock = Math.round(Atacado.stock * 0.7 * 10) / 10; this.note(g, '⚔️ O bonde rival tomou o movimento por dois dias e levou mercadoria'); };
        const win = () => { Standing.add('traffic', 5); Faccao.onGangKill(R ? R.id : 'cpc'); this.note(g, '⚔️ A boca segurou: o bonde rival desceu correndo'); };
        if (Standing.inFavela(P.x, P.z) && Submundo.free(g) && Bondes.chase(g, { id: 'invasao', n: I.n, kind: 'gang2', lead: 'gang3', onWipe: win, onLeave: lose })) Submundo.flash(g, `⚔️ INVASÃO: o bonde do ${R ? R.sigla : 'rival'} subiu para tomar a boca!`);
        else if (Math.random() < S.sold / (S.sold + 4)) win(); else lose();
    },

    // ------------------------------------------------------------------ o baile
    baileOn(night) { return !!this.S.baile && this.S.baile.day === night; },
    _apurado(g) {
        const S = this.S, B = this.BAILES[S.baile.k]; S.baile = null;
        const v = Math.round((B.r[0] + Math.random() * (B.r[1] - B.r[0])) * (0.6 + Standing.community / 150) / 50) * 50;
        g.inventory.addCash(v); Standing.add('community', B.fama); Standing.addHeat(B.heat, 'o baile');
        Submundo.news('baile', `Baile na Favela do Morro reúne multidão até o amanhecer`, { district: 'favela' });
        let t = `🔊 ${B.n}: ${brl(v)} de apurado (bar, portaria e estacionamento)`;
        if (!Bonds.full() && !Processo.isX9() && Math.random() < 0.15 + B.fama * 0.06) { const f = Bonds.add(Submundo.pick(Object.keys(Bonds.ARCH)), 38); if (f) t += ` — e ${f.name} colou em você a noite toda (amigo novo)`; }
        this.note(g, t);
        if (Faccao.war.state === 'guerra' && this.level() >= 2 && !S.inv && Math.random() < 0.4) S.inv = { day: Economy.day, h: g.dayNight.hour, n: 4 };
    },
    update(g) {
        const S = this.S, h = g.dayNight.hour;
        if (Cadeia.inside()) return;
        if (S.baile && Economy.day === S.baile.day + 1 && h >= 5) this._apurado(g);
        if (S.inv && (Economy.day > S.inv.day || h >= S.inv.h)) this._invasion(g);
    },

    act(g, a, arg) {
        const S = this.S;
        if (a === 'social') {
            const D = this.SOCIAL[arg]; if (!D) return null;
            if ((S.social[arg] || -99) > Economy.day) return `De novo só no dia ${S.social[arg]}.`;
            if (!Submundo.pay(g, D.v)) return `Precisa de ${brl(D.v)}.`;
            S.social[arg] = Economy.day + D.cd; Standing.add('community', D.c);
            const home = SafeHouse.spawnWorld(); if (home) WorldMemory.good(home.x, home.z, D.c / 2, D.n);
            return `${D.emo} ${D.n}: comunidade +${D.c}.`;
        }
        if (a === 'baile') {
            const B = this.BAILES[arg]; if (!B || S.baile) return null;
            if (!this.home() || (this.level() < 1 && Standing.community < 50)) return 'Para bancar baile, só vapor da boca ou gente que o morro respeita (comunidade 50).';
            if (g.dayNight.hour >= 21) return 'Hoje já ficou tarde: fecha antes das 21h.';
            if (!Submundo.pay(g, B.v)) return `Precisa de ${brl(B.v)}.`;
            S.baile = { day: Economy.day, k: arg };
            return `🔊 ${B.n} marcado para hoje, das 21h às 5h, na quadra. O apurado vem de manhã.`;
        }
        if (this.level() < 2) return 'Só o gerente mexe nisso.';
        if (a === 'preco' && this.PRECO[arg]) { S.preco = arg; return `Preço: ${this.PRECO[arg].n.toLowerCase()}.`; }
        if (a === 'turno') { S.turnos = Submundo.clamp(+arg, 1, 3); return `${S.turnos} turno(s) por dia.`; }
        if (a === 'fiado') { S.fiado = !S.fiado; return S.fiado ? 'Fiado liberado: vende mais, e parte fica no caderninho.' : 'Fiado cortado.'; }
        if (a === 'cobrar') { const v = Math.round(S.deve * 0.8); S.deve = 0; g.inventory.addCash(v); Standing.add('community', -4); return `Cobrança na porta: ${brl(v)}. A viela não gostou (comunidade −4).`; }
        if (a === 'perdoar') { S.deve = 0; Standing.add('community', 5); return 'Caderninho rasgado: comunidade +5.'; }
        if (a === 'soldado') { if (S.sold >= this.MAX_SOLD) return 'Já tem soldado demais.'; if (!Submundo.pay(g, this.HIRE)) return `Precisa de ${brl(this.HIRE)}.`; S.sold++; return 'Mais um na contenção.'; }
        if (a === 'dono') {
            if (S.dono || !this.donoReqs(g).every((r) => r[0])) return 'Ainda falta requisito.';
            Submundo.pay(g, this.BUY); S.dono = true; S.debt = 0;
            Submundo.news('morro', 'Moradores falam em novo comando na Favela do Morro', { district: 'favela' });
            Submundo.banner('rank', 'DONO DO MORRO', 'O movimento é seu. A folha, o fiado, a guerra e a polícia também');
            return 'O morro é seu.';
        }
        return null;
    },

    alert() { return this.level() >= 3 && this.S.debt > 0; },
    html(g) {
        const S = this.S, L = this.level(), B = (a, l, o) => Submundo.btn('morro', a, l, o);
        if (!this.home()) return '<div class="dm-card"><h4>🏘 O morro</h4><p>Você mora fora da Favela do Morro: lá você é visita. A boca, o baile e as obras são de quem é de casa.</p></div>';
        let h = '<div class="dm-grid">';
        h += `<div class="dm-card${L >= 3 ? ' on' : ''}"><h4>👑 ${this.LEVELS[L]}<small>${this.open() ? 'boca aberta' : `fechada até o dia ${S.closed}`}</small></h4>`;
        if (L === 0) h += '<p>Comece pela boca de fumo: peça serviço e entregue. Com três serviços você vira vapor; com oito e moral no tráfico, gerente.</p>';
        if (L === 1) h += '<p>Vapor já banca baile e conhece todo mundo. Oito serviços e tráfico 65+ te fazem gerente da boca.</p>';
        if (L >= 2) h += `${Panel.kv(L >= 3 ? 'Movimento por dia' : 'Sua comissão por dia', brl(this.income()))}${L >= 3 ? Panel.kv('Folha dos soldados', `−${brl(this.payroll())}${S.debt ? ` · <span style="color:#fda4af">${S.debt} dia(s) sem pagar</span>` : ''}`) : ''}${Panel.kv('Soldados', S.sold)}${Panel.kv('No caderninho (fiado)', brl(S.deve))}`
            + `<div class="dm-btns">${Object.entries(this.PRECO).map(([k, P]) => B('preco', P.n, { arg: k, pri: S.preco === k })).join('')}</div><div class="dm-btns">${[1, 2, 3].map((n) => B('turno', `${n} turno${n > 1 ? 's' : ''}`, { arg: n, pri: S.turnos === n })).join('')}</div>`
            + `<div class="dm-btns">${B('fiado', S.fiado ? '✔ Fiado' : 'Liberar fiado')}${B('cobrar', 'Cobrar', { on: S.deve > 0 })}${B('perdoar', 'Perdoar', { on: S.deve > 0 })}${B('soldado', `Soldado (${brl(this.HIRE)})`, { on: Submundo.has(g, this.HIRE) && S.sold < this.MAX_SOLD })}</div>`;
        if (L === 2) h += `<p style="margin-top:4px">Para virar <b>dono do morro</b>:</p>${OrgUI._reqs(this.donoReqs(g))}<div class="dm-btns">${B('dono', 'ASSUMIR O MORRO', { pri: true, on: this.donoReqs(g).every((r) => r[0]) })}</div>`;
        h += '</div>';
        h += `<div class="dm-card"><h4>🤲 O que o morro recebe<small>comunidade ${Math.round(Standing.community)}</small></h4>${Panel.bar(Standing.community / 100, '#22c55e')}<p>${Standing.community >= 60 ? 'Os moradores te escondem da polícia.' : 'Com 60, os moradores te escondem. Com menos de 25, te entregam.'}</p>${Object.entries(this.SOCIAL).map(([k, D]) => { const cd = (S.social[k] || -99) > Economy.day; return `<div class="dm-row"><span class="ic">${D.emo}</span><div class="t">${D.n}<small>comunidade +${D.c}${cd ? ` · de novo no dia ${S.social[k]}` : ''}</small></div>${B('social', brl(D.v), { arg: k, on: !cd && Submundo.has(g, D.v) })}</div>`; }).join('')}</div>`;
        h += `<div class="dm-card${S.baile ? ' on' : ''}"><h4>🔊 Bancar um baile<small>${S.baile ? 'marcado: 21h às 5h' : 'na quadra, hoje'}</small></h4><p>Bar, portaria, estacionamento e a sua fama. Quanto maior, mais a polícia olha.</p>${Object.entries(this.BAILES).map(([k, D]) => `<div class="dm-row"><div class="t">${D.n}<small>rende ${brl(D.r[0])}–${brl(D.r[1])} · pressão +${D.heat}</small></div>${B('baile', brl(D.v), { arg: k, on: !S.baile && Submundo.has(g, D.v) })}</div>`).join('')}</div>`;
        return h + '</div>' + Submundo.logHtml(S.hist, '🏘 No morro');
    },
});
