// ============================================================================
// MegaOperacao — a OPERAÇÃO GRANDE no morro (a Favela, onde você mora): com dia marcado, blindado, helicóptero e tropa dobrada. É a operação de
// rotina (police/PoliceOperation.js) em escala, com dois dias para se preparar — se alguém te avisar.
//   • O AVISO vem de quem gosta de você: o PM amigo, o olheiro, o Brito (confiança) ou a Dona Cida. Sem ninguém, você descobre pelos fogos.
//   • PREPARO: fogueteiros (aviso mais cedo), esconder a mercadoria e as armas na casa dos moradores (só com a comunidade do seu lado),
//     tirar o pessoal do morro, ou resistir (munição para a tropa).
//   • O DIA: às seis da manhã. Quem está no morro vive a operação; longe, ela acontece sem você. No fim, a conta: mercadoria do atacado, a
//     boca fechada, a sua casa revirada, a comunidade.
// ============================================================================

const MegaOperacao = Submundo.add('mega', {
    tab: 'morro',
    fresh() { return { op: null, last: -10, hist: [] }; },
    PREP: {
        fog: { n: 'Pagar os fogueteiros', d: 'Rojão na primeira viatura: perdas −15%.', v: 1500 },
        hide: { n: 'Esconder tudo com os moradores', d: 'Comunidade 50+. A mercadoria e o seu baú não ficam no caminho.', v: 0, com: 50 },
        evac: { n: 'Tirar o pessoal do morro', d: 'Ninguém preso, ninguém morto: perdas −25%, a boca para um dia.', v: 0 },
        resist: { n: 'Resistir', d: 'Munição e barricada. Perde menos se segurarem; a comunidade paga o preço.', v: 8000 },
    },

    schedule(g, why = 'a Secretaria marcou') {
        if (this.S.op || Standing.homeId !== 'cv') return null;
        const o = this.S.op = { day: Economy.day + 2, h: 6, why, known: false, prep: [], live: false };
        const T = Phone.trust, pm = Bonds.best('pm'), ol = Bonds.best('olheiro');
        const who = pm && pm.aff >= 20 ? pm.name : ol && ol.aff >= 20 ? ol.name : (T.brito || 0) >= 10 ? 'O Sargento Brito' : Standing.community >= 60 ? 'Dona Cida' : null;
        if (who) { o.known = true; Phone._msg((T.brito || 0) >= 10 && who === 'O Sargento Brito' ? 'brito' : 'cida', `${who === 'Dona Cida' ? 'Meu filho' : who + ' mandou avisar'}: vem operação GRANDE no morro, dia ${o.day}, seis da manhã. Blindado e helicóptero.`); }
        return o;
    },
    onNewDay(g) {
        if (Cadeia.inside() || this.S.op || Economy.day - this.S.last < 7 || Economy.day < 4) return;
        const p = 0.02 + Math.max(0, Standing.heat - 35) / 250 + (Morro.level() >= 3 ? 0.05 : 0);
        if (Math.random() < p) this.schedule(g);
    },
    update(g) {
        const o = this.S.op; if (!o) return;
        const h = g.dayNight.hour, P = g.player.position;
        if (o.live) {
            if (g.op && g.op.state !== 'idle') return;
            g.op.duration = 150;
            this._outcome(g, true, (g.playerKills || 0) - this._k0);
            return;
        }
        if (Economy.day < o.day || (Economy.day === o.day && h < o.h)) return;
        const here = !Interiors.active && !Cadeia.inside() && g.op && g.op.state === 'idle' && Standing.nearFavela(P.x, P.z, 20) && Economy.day === o.day && h < o.h + 4;
        if (!here || !g.op.start('MEGAOPERAÇÃO', true)) { this._outcome(g, false, 0); return; }
        o.live = true; this._k0 = g.playerKills || 0;
        g.op.duration = 240; g.op._spawnSquad(6);
        const pm = g.policeManager; if (!pm.heli) pm._spawnHeli(P);
        Submundo.banner('corrfail', 'MEGAOPERAÇÃO', 'Blindado na entrada, helicóptero em cima: resista, esconda-se ou saia do morro');
    },
    _outcome(g, live, kills) {
        const o = this.S.op, has = (k) => o.prep.includes(k); this.S.op = null; this.S.last = Economy.day;
        let loss = 0.65 - (has('fog') ? 0.15 : 0) - (has('evac') ? 0.25 : 0) - (has('resist') ? (live ? Math.min(0.4, kills * 0.1) : Math.random() < 0.5 ? 0.25 : -0.1) : 0);
        loss = Submundo.clamp(loss, 0.05, 0.9);
        const hid = has('hide') && Math.random() < 0.5 + Standing.community / 200, kg = hid ? 0 : Math.round(Atacado.stock * loss * 10) / 10;
        Atacado.stock = Math.round((Atacado.stock - kg) * 10) / 10; Atacado.seized += kg;
        Morro.close(has('evac') ? 1 : Math.max(1, Math.round(3 * loss)), has('evac') ? 0 : Math.round(3 * loss));
        if (has('resist')) Standing.add('community', -6); else if (has('evac')) Standing.add('community', 3);
        if (!hid && !Witnesses.raid && RealEstate.homeId === 'safehouse' && Math.random() < loss) Witnesses.raid = { day: Economy.day, h: Math.min(23.5, g.dayNight.hour + 0.5) };      // (reviram a sua casa)
        const t = `Operação grande: ${kg ? `${kg} kg apreendidos` : hid ? 'nada achado (os moradores esconderam)' : 'nada apreendido'}${has('evac') ? ', ninguém preso' : ''}${kills ? `, ${kills} policial(is) abatido(s)` : ''}.`;
        Submundo.log(this.S.hist, t); Submundo.flash(g, `🚁 ${t}`);
        Submundo.news('megaop', kg ? `Megaoperação na Favela do Morro apreende ${kg} kg de drogas` : 'Megaoperação na Favela do Morro termina sem apreensões; moradores reclamam de casas reviradas', { district: 'favela' });
    },
    onLoad() { if (this.S.op) this.S.op.live = false; },                       // (salvou no meio: a operação recomeça ou se resolve de longe)
    act(g, a, arg) {
        const o = this.S.op, D = this.PREP[arg]; if (a !== 'prep' || !o || !D || o.prep.includes(arg)) return null;
        if (D.com && Standing.community < D.com) return `Os moradores ainda não confiam em você (comunidade ${D.com}).`;
        if ((arg === 'evac' && o.prep.includes('resist')) || (arg === 'resist' && o.prep.includes('evac'))) return 'Ou o pessoal sai, ou resiste.';
        if (!Submundo.pay(g, D.v)) return `Precisa de ${brl(D.v)}.`;
        o.prep.push(arg);
        return `${D.n}: feito.`;
    },
    agenda(day) { const o = this.S.op; return o && o.known && o.day === day ? [{ id: 'megaop', h0: 6, h1: 10, icon: '🚁', name: 'Operação grande', where: 'no morro (prepare-se em Organização › Morro)' }] : []; },
    alert() { return !!this.S.op && this.S.op.known; },
    html(g) {
        const o = this.S.op;
        if (!o || !o.known) return `<div class="dm-card"><h4>🚁 Operação grande</h4><p>Quando a pressão sobe, a polícia marca dia para subir com tudo. Quem tem PM, olheiro ou vizinha amiga fica sabendo antes.</p>${Panel.kv('Pressão no morro', Math.round(Standing.heat))}${Panel.bar(Standing.heat / 100, '#ef4444')}</div>${Submundo.logHtml(this.S.hist, '🚁 Operações')}`;
        return `<div class="dm-card bad"><h4>🚁 OPERAÇÃO GRANDE<small>dia ${o.day}, 6h</small></h4><p>Blindado, helicóptero e tropa dobrada. Prepare o morro — ou esteja longe.</p>${Object.entries(this.PREP).map(([k, D]) => `<div class="dm-row"><div class="t">${D.n}<small>${D.d}</small></div>${o.prep.includes(k) ? '<b>✔</b>' : Submundo.btn('mega', 'prep', D.v ? brl(D.v) : 'Combinar', { arg: k, on: Submundo.has(g, D.v) && !(D.com && Standing.community < D.com) })}</div>`).join('')}</div>`;
    },
});
