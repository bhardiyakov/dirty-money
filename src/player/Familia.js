// ============================================================================
// Familia — a SUA família: Dona Lourdes (mãe), Juninho (irmão) e Bia (filha). Moram numa casa da cidade (E na porta para visitar).
//   • LAÇO (0..100): sobe com visita e ajuda, cai com o abandono e com a polícia batendo na porta. Visitar mata a fome e o cansaço.
//   • PEDIDOS: remédio, material de escola, aluguel… chegam pelo celular, com prazo.
//   • ALVO: um inimigo com muita raiva (crime/Rixa.js) ou sequestradores (a ostentação) levam alguém: pague o resgate ou vá buscar no
//     cativeiro. Mandar a família para o interior protege, mas afasta.
//   • JUNINHO quer entrar no crime: deixar (vira o motorista da equipe) ou cortar o assunto.
//   • Na cadeia, são eles que levam o jumbo (crime/Cadeia.js).
// ============================================================================

const Familia = Submundo.add('familia', {
    tab: 'familia',
    fresh() {
        return { m: { mae: { a: 60 }, junior: { a: 55 }, bia: { a: 65 } }, need: null, seq: null, away: false, back: -1, seen: 0, jr: 'fora', hist: [] };
    },
    WHO: { mae: { name: 'Dona Lourdes', emo: '👩‍🦳', rel: 'sua mãe' }, junior: { name: 'Juninho', emo: '🧢', rel: 'seu irmão' }, bia: { name: 'Bia', emo: '🎒', rel: 'sua filha' } },
    NEEDS: [
        ['mae', 'Meu filho, o remédio da pressão acabou e o posto não tem. Você consegue {v}?', [200, 700]], ['mae', 'O aluguel subiu de novo, filho. Falta {v} pra fechar o mês.', [900, 2200]],
        ['bia', 'Pai, a escola pediu o material e o uniforme novo. Deu {v}. A vó falou pra te pedir.', [300, 900]], ['bia', 'Pai, tem excursão da turma! É {v}. Deixa?', [250, 600]],
        ['junior', 'Mano, entrei numa dívida besta com uns caras aí. Me salva com {v}?', [800, 3000]], ['junior', 'Quero fazer o curso de mecânica, sério mesmo. A matrícula é {v}.', [600, 1500]],
    ],
    VAN: 3000,

    alive(id) { return !!this.S.m[id] && !(this.S.seq && this.S.seq.who === id); },
    list() { return Object.keys(this.S.m).filter((id) => this.alive(id)); },
    add(id, n) { const M = this.S.m[id]; if (M) M.a = Submundo.clamp(M.a + n); },
    avg() { const L = Object.values(this.S.m); return L.length ? L.reduce((s, m) => s + m.a, 0) / L.length : 0; },
    // Quem vai à visita na cadeia: o de laço mais forte (30+); no interior, ninguém.
    visitor() { if (this.S.away) return null; const L = this.list().filter((id) => this.S.m[id].a >= 30).sort((a, b) => this.S.m[b].a - this.S.m[a].a); return L.length ? this.WHO[L[0]] : null; },

    house() {
        if (this._h) return this._h;
        Interiors.index();
        const L = Interiors._doors.filter((d) => d.biome === 'residential' && d.district !== 'favela').sort((a, b) => (a.id < b.id ? -1 : 1)), d = L[Math.floor(L.length * 0.31)] || Interiors._doors[0];
        const p = CityGrid.landmarkSpawn && window.game.nav.map.closestPoint(d.x + 7, d.z + 2, 14) || d;
        return (this._h = { x: p.x, z: p.z });
    },
    _poi(on = !this.S.away) {
        if (on && !this._pin) this._pin = CityGrid.addPoi({ type: 'familia', name: 'Casa da sua mãe', x: this.house().x, z: this.house().z });
        else if (!on && this._pin) { const i = CityGrid.pois.indexOf(this._pin); if (i >= 0) CityGrid.pois.splice(i, 1); this._pin = null; }
    },

    // ------------------------------------------------------------------ a visita
    prompt(g) { return !this.S.away && this._pin && Submundo.near(g, this.house()) ? '<b>E</b> visitar a sua família<small>café, conversa e um prato de comida</small>' : ''; },
    interact(g) { if (!this.prompt(g)) return false; if (g.wanted.level > 0) { Submundo.flash(g, '👩‍🦳 Com a polícia atrás de você, não. Não traz isso pra cá'); return true; } this._visit(g); return true; },
    _visit(g, said = '') {
        const S = this.S, B = Panel.btn, today = S.seen === Economy.day;
        this._P = this._P || new Panel('familiaBox', { width: 620, onAct: (a, arg) => this._visitAct(window.game, a, arg) });
        this._P.show('🏠 A CASA DA SUA MÃE', 'Café passado agora. A televisão está ligada e ninguém está vendo.', `${said ? `<div class="dm-card on"><p>${said}</p></div>` : ''}<div class="dm-grid">${this.list().map((id) => `<div class="dm-card"><h4>${this.WHO[id].emo} ${this.WHO[id].name}<small>${this.WHO[id].rel}</small></h4>${Panel.bar(S.m[id].a / 100, '#f472b6')}</div>`).join('')}</div>`
            + `<div class="dm-btns">${B('sentar', today ? 'Vocês já almoçaram juntos hoje' : 'Sentar à mesa (2 h)', { pri: true, on: !today })}${B('dar', `Deixar ${brl(1000)} na lata do café`, { on: Submundo.has(g, 1000) && S.gave !== Economy.day })}</div>`
            + (S.jr === 'quer' && this.alive('junior') ? `<div class="dm-card on"><h4>🧢 Juninho te chama no quintal</h4><p>“Eu sei o que você faz. Eu dirijo bem. Me leva.”</p><div class="dm-btns">${B('jrNao', 'Cortar: “Você vai estudar.”')}${B('jrSim', 'Deixar: motorista da equipe')}</div></div>` : ''));
    },
    _visitAct(g, a) {
        const S = this.S; let t = '';
        if (a === 'sentar' && S.seen !== Economy.day) {
            g.dayNight.skip(2); S.seen = Economy.day; for (const id of this.list()) this.add(id, 7);
            Physique.fed = Math.max(Physique.fed, 95); Needs.energy = Math.min(100, Needs.energy + 25); g.player.hp = Math.min(g.player.maxHp, g.player.hp + 25);
            t = Submundo.pick(['“Come mais um pouco. Você está magro.” Ninguém perguntou do que você vive.', 'A Bia mostrou o caderno. Você assinou onde era para assinar.', 'O Juninho contou a mesma piada. Todo mundo riu de novo.', '“Fecha a porta direito quando sair”, disse a sua mãe. É o jeito dela de pedir para você voltar.']);
        } else if (a === 'dar' && S.gave !== Economy.day && Submundo.pay(g, 1000)) { S.gave = Economy.day; this.add('mae', 5); t = 'Você deixou na lata. Ela vai fingir que não viu.'; }
        else if (a === 'jrNao' && S.jr === 'quer') { S.jr = 'fora'; S.jrDay = Economy.day; this.add('junior', -8); this.add('mae', 8); t = 'Ele bateu a porta do quarto. A sua mãe pôs a mão no seu ombro.'; }
        else if (a === 'jrSim' && S.jr === 'quer') { S.jr = 'dentro'; this.add('junior', 15); this.add('mae', -20); Golpes.addKin('Juninho'); t = 'Ele sorriu como quando era pequeno. A sua mãe parou de lavar a louça.'; }
        else return;
        this._visit(g, t);
    },

    // ------------------------------------------------------------------ o dia
    onNewDay(g) {
        const S = this.S;
        if (Cadeia.inside()) return;
        for (const id of this.list()) this.add(id, S.away ? -1.5 : Economy.day - S.seen > 5 ? -1.5 : 0);
        if (S.need && Economy.day > S.need.due) { this.add(S.need.who, -12); Submundo.log(S.hist, `${this.WHO[S.need.who].name} se virou sem você.`); S.need = null; }
        if (S.seq && Economy.day > S.seq.due) this._lost(g);
        if (S.away) return;
        if (!S.need && !S.seq && Economy.day >= 1 && Math.random() < 0.22) {
            const N = Submundo.pick(this.NEEDS.filter((n) => this.alive(n[0]))); if (!N) return;
            const v = Submundo.money(N[2][0], N[2][1], 50); S.need = { who: N[0], v, due: Economy.day + 2 };
            Phone._msg('mae', (N[0] === 'mae' ? '' : `(${this.WHO[N[0]].name} no celular da sua mãe) `) + N[1].replace('{v}', brl(v)), [{ label: `Mandar ${brl(v)}`, act: 's:famSim' }, { label: 'Agora não posso', act: 's:famNao' }]);
        }
        if (S.jr === 'fora' && this.alive('junior') && Economy.day - (S.jrDay || 0) > 10 && Imprensa.S.fame >= 20 && Math.random() < 0.2) { S.jr = 'quer'; Phone._msg('mae', 'Filho, passa aqui em casa. O Juninho anda com umas ideias… ele só escuta você.'); }
    },
    // A polícia revirou a sua vida (busca na casa, prisão): a família sente.
    onEvent(g, e) { if (e.kind === 'busted' || e.kind === 'raid') for (const id of this.list()) this.add(id, -3); },
    onKinArrest(g) { this.S.jr = 'preso'; delete this.S.m.junior; this.add('mae', -40); Phone._msg('mae', 'Levaram o meu menino. O outro. Você prometeu que cuidava dele.'); Submundo.log(this.S.hist, '🧢 Juninho foi preso no seu golpe.'); },

    // ------------------------------------------------------------------ sequestro
    threat(g, name, why) { return this.kidnap(g, name, why); },
    kidnap(g, by, why) {
        const S = this.S, L = this.list(); if (S.seq || S.away || !L.length || Cadeia.inside() || Economy.day < 2) return false;
        const d = Submundo.door(g, (x) => ['industrial', 'periferia', 'comercio'].includes(x.district), 150) || Submundo.door(g); if (!d) return false;
        const who = Submundo.pick(L), v = Math.round(Submundo.clamp((g.inventory.cash + g.inventory.clean) * 0.35, 8000, 250000) / 1000) * 1000;
        S.seq = { who, by, v, due: Economy.day + 2, x: d.x, z: d.z, found: false };
        Phone._msg('mae', `LEVARAM ${who === 'mae' ? 'A SUA MÃE' : who === 'bia' ? 'A BIA' : 'O JUNINHO'}. Foi ${by}. Querem ${brl(v)} em dois dias. Pelo amor de Deus.`, [{ label: `Pagar ${brl(v)}`, act: 's:seqPag' }, { label: 'Descobrir onde estão', act: 's:seqBus' }]);
        Submundo.banner('corrfail', 'SEQUESTRO', `${this.WHO[who].name}, ${this.WHO[who].rel}: ${why}`);
        return true;
    },
    phone(g, a) {
        const S = this.S;
        if (a === 'famSim') { const N = S.need; if (!N) return 'Já passou, né?'; if (!Submundo.pay(g, N.v)) { Submundo.flash(g, `Você não tem ${brl(N.v)}`); return null; } S.need = null; this.add(N.who, 12); return 'Tá mandado. Se cuida.'; }
        if (a === 'famNao') { const N = S.need; S.need = null; if (N) this.add(N.who, -6); return 'Agora não dá. Desculpa.'; }
        if (a === 'seqPag') {
            const Q = S.seq; if (!Q) return 'Já acabou.';
            if (!Submundo.pay(g, Q.v)) { Submundo.flash(g, `Você não tem ${brl(Q.v)}`); return null; }
            this._free(g, `Você pagou ${brl(Q.v)}. ${this.WHO[Q.who].name} voltou de táxi, sem dizer uma palavra.`, 4); return 'O dinheiro está onde vocês pediram.';
        }
        if (a === 'seqBus') { const Q = S.seq; if (!Q) return 'Já acabou.'; Q.found = true; g.setGps(Q.x, Q.z, 'O cativeiro'); return 'Me dá cinco minutos. Eu vou buscar.'; }
        return null;
    },
    _free(g, t, n) { const Q = this.S.seq; this.S.seq = null; Bondes.remove('cativeiro'); this.add(Q.who, n); this.add('mae', n); Submundo.log(this.S.hist, t); Submundo.flash(g, `🏠 ${t}`); },
    _lost(g) {
        const Q = this.S.seq; this.S.seq = null; Bondes.remove('cativeiro');
        const W = this.WHO[Q.who]; delete this.S.m[Q.who]; for (const id of this.list()) this.add(id, -35);
        Submundo.log(this.S.hist, `🖤 O prazo passou. ${W.name} não voltou para casa.`); Submundo.news('sequestro', 'Família procura por pessoa levada de casa; polícia não tem pistas');
        Submundo.banner('corrfail', W.name.toUpperCase(), 'O prazo passou. A sua família nunca mais foi a mesma');
        if (Q.who === 'junior') this.S.jr = 'fora';
    },
    update(g) {
        const S = this.S, Q = S.seq;
        this._poi();
        if (Q && Q.found && !Bondes.has('cativeiro')) Bondes.guard({ id: 'cativeiro', x: Q.x, z: Q.z, n: 4, kind: 'gang2', lead: 'gang3', onWipe: (g2) => { Submundo.news('resgate', 'Refém é libertado depois de tiroteio; sequestradores morrem'); this._free(g2, `Você tirou ${this.WHO[Q.who].name} do cativeiro.`, 20); Submundo.banner('goal', 'EM CASA', `${this.WHO[Q.who].name} está a salvo`); } });
    },
    onLoad() { this._poi(false); if (this._P) this._P.close(); },

    act(g, a) {
        const S = this.S;
        if (a === 'gps') { const h = this.house(); g.setGps(h.x, h.z, 'Casa da sua mãe'); return 'Casa da sua mãe marcada no GPS.'; }
        if (a === 'interior') {
            if (S.seq) return 'Não agora, com um deles nas mãos dos outros.';
            if (S.away) { S.away = false; S.seen = Economy.day; return 'Eles voltaram. A casa ainda cheira a fechado.'; }
            if (!Submundo.pay(g, this.VAN)) return `A mudança custa ${brl(this.VAN)}.`;
            S.away = true; return 'De madrugada, com duas malas, para a casa da tia no interior. Ninguém acha — nem você, direito.';
        }
        return null;
    },
    agenda(day) { const Q = this.S.seq, N = this.S.need; return [Q && Q.due === day && { id: 'resgate', h0: 0, h1: 24, icon: '🚨', name: 'Prazo do sequestro', where: `resgate de ${brl(Q.v)}` }, N && N.due === day && { id: 'pedido', h0: 0, h1: 24, icon: '👩‍🦳', name: 'Pedido da família', where: brl(N.v) }].filter(Boolean); },
    alert() { return !!this.S.seq; },
    html(g) {
        const S = this.S, B = (a, l, o) => Submundo.btn('familia', a, l, o), Q = S.seq;
        return `${Q ? `<div class="dm-card bad"><h4>🚨 ${this.WHO[Q.who].name} foi levado(a)<small>até o dia ${Q.due}</small></h4><p>${Q.by}: ${brl(Q.v)}. Responda no celular — pagar, ou descobrir o cativeiro e ir buscar.</p></div>` : ''}<div class="dm-grid"><div class="dm-card"><h4>🏠 Sua família<small>${S.away ? 'no interior, em segurança' : 'na cidade'}</small></h4>`
            + `${Object.keys(S.m).map((id) => `${Panel.kv(`${this.WHO[id].emo} ${this.WHO[id].name}`, this.WHO[id].rel)}${Panel.bar(S.m[id].a / 100, '#f472b6')}`).join('') || '<p>Não sobrou ninguém.</p>'}<p>Visite (E na porta), atenda os pedidos. São eles que aparecem quando você cai. E é por eles que seus inimigos perguntam.</p>`
            + `<div class="dm-btns">${B('gps', 'Ir até lá', { on: !S.away })}${B('interior', S.away ? 'Trazer de volta' : `Mandar para o interior (${brl(this.VAN)})`, { on: !Q && (S.away || Submundo.has(g, this.VAN)) })}</div></div></div>${Submundo.logHtml(S.hist, '🏠 Da família')}`;
    },
});
