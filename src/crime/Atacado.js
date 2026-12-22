// ============================================================================
// Atacado — o PROGRESSO da família: comprar carga no atacado da fronteira e vender no varejo das bocas. Baseado na cadeia descrita
// em "A Guerra" (Manso & Dias): o atacado é a parte mais rentável e menos exposta; o varejo concentra a violência; a CONSIGNAÇÃO
// (o atacadista adianta a mercadoria e recebe depois de vendida) fez o mercado girar, e prazo e dívida têm de ser respeitados.
//   • ROTAS       Estrada (caminhão com fundo falso), Rota caipira (bimotor em pista clandestina: precisa ser irmão) e Contêiner
//                 no porto (só Sintonia do Progresso ou geral). Cada uma com capacidade, frete, prazo e risco de APREENSÃO.
//   • RISCO       base da rota × guerra entre facções × estação (a Intervenção Federal fecha o cerco) × acerto com a polícia do porto
//                 (Influência do delegado do Porto e indústria) × quem traz a última milha (você no corre ou uma mula).
//   • PAGAMENTO   à vista ou CONSIGNADO (25% mais caro, 5 dias de prazo, limite pelo seu lugar na família). Apreensão não apaga a
//                 dívida: vira calote, e a família avalia — apreensão é circunstancial, irresponsabilidade não.
//   • RETIRADA    a carga chega num ponto de retirada: o quadro de corres (J) ganha a oferta "Carga" (você busca e leva para o
//                 mineral). Ignorou por um dia: uma mula traz, com 12% a mais de risco e 8% de taxa.
//   • MINERAL     o estoque fica em casas alugadas ("minerais"): capacidade de 30 kg, mais 40 kg por mineral extra.
//   • VAREJO      todo dia o estoque escoa pelas bocas: a do morro (companheiro em diante), os soldados do Império nas ruas e as
//                 bocas do Dentinho que viraram sócias. Guerra encarece o varejo (falta mercadoria).
// A tela é a aba ATACADO do painel de Organização (ui/OrgUI.js). Salvo no save (SaveGame: atacado).
// ============================================================================

const Atacado = {
    PRICE: 1200, RETAIL: 2600, CONS: 1.25, CAP0: 30, MINERAL: 40, MINERAL_PRICE: 8000,
    ROUTES: {
        estrada: { name: 'Estrada (fundo falso)', icon: '🚚', cap: 25, frete: 2500, risk: 0.14, days: 1, need: 1, desc: 'Caminhão de frutas com fundo falso. Pouca carga, chega amanhã.' },
        aviao: { name: 'Rota caipira (bimotor)', icon: '🛩', cap: 80, frete: 9000, risk: 0.2, days: 1, need: 2, desc: 'Piloto e pista clandestina no interior. Rápido e arriscado.' },
        porto: { name: 'Contêiner no porto', icon: '🚢', cap: 200, frete: 15000, risk: 0.12, days: 3, need: 3, desc: 'Escondido no meio da carga legal. Muito volume, demora 3 dias.' },
    },
    stock: 0, minerals: 0, moved: 0, sold: 0, earned: 0, seized: 0, ship: [], debts: [], pick: null, last: null, _sid: 1,
    route: 'estrada', kg: 10, cons: false,

    day() { return typeof Economy !== 'undefined' ? Economy.day : 0; },
    cap() { return this.CAP0 + this.minerals * this.MINERAL; },
    incoming() { return this.ship.reduce((s, x) => s + x.kg, 0) + (this.pick ? this.pick.kg : 0); },
    room() { return Math.max(0, this.cap() - this.stock - this.incoming()); },
    level() { return typeof Faccao !== 'undefined' ? (Faccao.member() ? Faccao.status : Math.min(1, Faccao.status)) : 1; },
    priceKg() { return Math.round(this.PRICE * (typeof Faccao !== 'undefined' && Faccao.role === 'progresso' && Faccao.member() ? 0.85 : 1) * (typeof Faccao !== 'undefined' ? Faccao.warMul() : 1) * (this._fx('guns') > 1 ? 1.3 : 1)); },
    consLimit() { if (typeof Faccao === 'undefined' || !Faccao.member()) return 0; return (Faccao.status >= 4 ? 60 : Faccao.status >= 3 ? 30 : 12) * (Faccao.role === 'progresso' ? 2 : 1); },
    owed() { return this.debts.reduce((s, d) => s + d.v, 0); },
    owedKg() { return this.debts.reduce((s, d) => s + d.kg, 0); },
    _fx(k) { const g = window.game; return g && g.empire ? g.empire.fx(k) : 1; },

    // Chance de apreensão da rota agora (0..1).
    risk(rid, mula = false) {
        const R = this.ROUTES[rid], g = window.game;
        let r = R.risk * (typeof Faccao !== 'undefined' ? Faccao.warMul() : 1);
        if (g && g.empire) {
            if (g.empire.seasonId === 'intervencao') r *= 1.8;
            else if (g.empire.seasonId === 'carnaval') r *= 0.85;
            r *= Math.max(0.5, 1 - 0.05 * g.empire.influence.hearts('del_industrial'));
        }
        if (mula) r += 0.12;
        return Math.max(0.02, Math.min(0.75, r));
    },

    // ------------------------------------------------------------------ comprar
    canRoute(rid) { const R = this.ROUTES[rid]; return !!R && this.level() >= R.need; },
    quote(rid = this.route, kg = this.kg, cons = this.cons) {
        const R = this.ROUTES[rid], unit = this.priceKg(), goods = Math.round(unit * kg * (cons ? this.CONS : 1));
        return { R, unit, goods, frete: R.frete, now: (cons ? 0 : goods) + R.frete, later: cons ? goods : 0 };
    },
    buy(g) {
        const rid = this.route, R = this.ROUTES[rid], kg = Math.max(1, Math.min(R.cap, Math.round(this.kg))), cons = this.cons;
        if (!this.canRoute(rid)) return this._m(R.need >= 3 ? 'Essa rota é da Sintonia do Progresso (ou do geral)' : 'Essa rota é só para irmão batizado', false);
        if (typeof Faccao !== 'undefined' && Faccao.status < 1) return this._m('O atacado só vende para quem é da família (companheiro em diante)', false);
        if (typeof Faccao !== 'undefined' && Faccao.suspended()) return this._m('De gancho: o atacado não te atende', false);
        if (kg > this.room()) return this._m(`Sem espaço no mineral: cabem mais ${this.room()} kg (compre outro mineral)`, false);
        if (cons && this.owedKg() + kg > this.consLimit()) return this._m(`Seu limite no consignado é ${this.consLimit()} kg (já deve ${this.owedKg()} kg)`, false);
        const Q = this.quote(rid, kg, cons);
        if (g.inventory.cash < Q.now) return this._m(`Precisa de ${brl(Q.now)} em dinheiro sujo (faltam ${brl(Q.now - g.inventory.cash)})`, false);
        g.inventory.cash -= Q.now;
        const S = { id: this._sid++, rid, kg, eta: this.day() + R.days, cons, cost: Q.goods };
        this.ship.push(S);
        if (cons) this.debts.push({ id: S.id, v: Q.goods, kg, due: this.day() + 5, ap: false });
        this.last = `${R.icon} ${kg} kg pela ${R.name.toLowerCase()} — chega no dia ${S.eta}${cons ? ` · consignado: ${brl(Q.goods)} até o dia ${this.day() + 5}` : ''}`;
        return this._m(`Carga encomendada: ${this.last}`);
    },
    pay(g, id) {
        const D = this.debts.find((d) => d.id === id); if (!D) return;
        if (g.inventory.cash < D.v) return this._m(`Faltam ${brl(D.v - g.inventory.cash)}`, false);
        g.inventory.cash -= D.v; this.debts = this.debts.filter((d) => d !== D);
        if (typeof Faccao !== 'undefined') Faccao.addC(2, 'quitou o consignado');
        return this._m(`Consignado quitado: ${brl(D.v)}`);
    },
    buyMineral(g) {
        if (this.minerals >= 4) return this._m('Quatro minerais já bastam: mais que isso chama atenção', false);
        if (g.inventory.cash < this.MINERAL_PRICE) return this._m(`Um mineral (casa alugada) custa ${brl(this.MINERAL_PRICE)}`, false);
        g.inventory.cash -= this.MINERAL_PRICE; this.minerals++;
        return this._m(`Mineral alugado: capacidade ${this.cap()} kg`);
    },
    act(g, a, arg) {
        if (a === 'route') { if (this.ROUTES[arg]) { this.route = arg; this.kg = Math.min(this.kg, this.ROUTES[arg].cap); } return; }
        if (a === 'kg') { this.kg = Math.max(1, Math.min(this.ROUTES[this.route].cap, this.kg + +arg)); return; }
        if (a === 'cons') { this.cons = !this.cons; return; }
        if (a === 'buy') return this.buy(g);
        if (a === 'pay') return this.pay(g, +arg);
        if (a === 'mineral') return this.buyMineral(g);
    },
    _m(t, ok = true) { if (typeof OrgUI !== 'undefined') OrgUI.msg(t, ok); return t; },

    // ------------------------------------------------------------------ chegada, retirada e apreensão
    _seize(g, kg, why, debtId) {
        this.seized += kg;
        const D = this.debts.find((d) => d.id === debtId); if (D) D.ap = true;
        if (typeof Juice !== 'undefined') Juice.banner('corrfail', 'CARGA APREENDIDA', `${kg} kg ${why}${D ? ' · a dívida do consignado continua' : ''}`);
        else if (g) g._flash(`🚔 Carga apreendida: ${kg} kg ${why}`);
        if (typeof News !== 'undefined' && News.onEvent) News.onEvent({ kind: 'agenda', day: this.day(), text: `Polícia apreende ${kg} kg de droga ${why}` });
    },
    _arrive(g, S) {
        if (Math.random() < this.risk(S.rid)) return this._seize(g, S.kg, S.rid === 'porto' ? 'no porto' : 'no caminho', S.id);
        this.pick = { id: S.id, kg: S.kg, rid: S.rid, day: this.day() };
        if (typeof Corres !== 'undefined') Corres.pushCarga && Corres.pushCarga(g);
        if (g) g._flash(`📦 Sua carga (${S.kg} kg) chegou ao ponto de retirada: busque pelo quadro de corres (J) ou uma mula traz amanhã`);
    },
    // A carga foi levada ao mineral (pelo corre "Carga" ou pela mula).
    store(g, mula) {
        const P = this.pick; if (!P) return;
        this.pick = null;
        if (mula) {
            if (Math.random() < 0.16) return this._seize(g, P.kg, 'com a mula, numa blitz', P.id);
            const fee = Math.round(P.kg * 0.08); P.kg -= fee;
        }
        this.stock += P.kg; this.moved += P.kg;
        if (g && !mula) g._flash(`📦 ${P.kg} kg no mineral. O varejo escoa todo dia (U › Atacado)`);
        if (g && mula) g._flash(`📦 A mula trouxe a carga: ${P.kg} kg no mineral (8% ficou com ela)`);
    },

    // ------------------------------------------------------------------ varejo diário
    rate(g) {
        let r = 0;
        if (typeof Faccao !== 'undefined' && Faccao.status >= 1 && !Faccao.suspended()) r += 3;
        if (g && g.empire && g.empire.biz) r += 0.6 * g.empire.biz.active().length;
        if (typeof RivalArc !== 'undefined' && RivalArc.outcome === 'partner') r += 2;
        if (typeof Faccao !== 'undefined' && Faccao.status >= 4) r += 3;
        return Math.round(r * Morro.rateMul() * 10) / 10;                       // (a gestão da boca — crime/Morro.js)
    },
    retailKg() { return Math.round(this.RETAIL * Morro.priceMul() * (typeof Faccao !== 'undefined' && Faccao.war.state === 'guerra' ? 1.15 : 1) * (this._fx('guns') > 1 ? 1.2 : 1)); },
    onNewDay(g) {
        if (!g || !g.inventory) return;
        const today = this.day();
        for (const S of this.ship.slice()) if (today >= S.eta) { this.ship = this.ship.filter((x) => x !== S); this._arrive(g, S); }
        if (this.pick && today > this.pick.day) this.store(g, true);
        const kg = Math.min(this.stock, this.rate(g));
        if (kg > 0) {
            const v = Math.round(kg * this.retailKg() / 10) * 10;
            this.stock = Math.round((this.stock - kg) * 10) / 10; this.sold += kg; this.earned += v;
            if (typeof Ledger !== 'undefined') Ledger.hold('Atacado (varejo das bocas)', 1);
            g.inventory.addCash(v);
            g._flash(`🏚 O varejo escoou ${kg} kg: +${brl(v)}${this.stock > 0 ? ` · ${this.stock} kg no mineral` : ' · mineral vazio'}`);
        }
        for (const D of this.debts) if (today > D.due && !D.late) {
            D.late = true;
            if (typeof Faccao !== 'undefined') Faccao._sit(g, 'calote', D.ap ? 1 : 2, D.ap ? `deve ${brl(D.v)} de uma carga que caiu na polícia` : `deu calote de ${brl(D.v)} no consignado`, D.v, { apreensao: D.ap });
        }
    },

    statusSum() { return `${this.stock} kg no mineral · ${this.sold} kg vendidos · ${brl(this.earned)} no varejo`; },
    serialize() { return JSON.parse(JSON.stringify({ stock: this.stock, minerals: this.minerals, moved: this.moved, sold: this.sold, earned: this.earned, seized: this.seized, ship: this.ship, debts: this.debts, pick: this.pick, last: this.last, _sid: this._sid, route: this.route, kg: this.kg, cons: this.cons })); },
    load(s) {
        Object.assign(this, { stock: 0, minerals: 0, moved: 0, sold: 0, earned: 0, seized: 0, ship: [], debts: [], pick: null, last: null, _sid: 1, route: 'estrada', kg: 10, cons: false });
        if (s) Object.assign(this, JSON.parse(JSON.stringify(s)));
    },
};

if (typeof Economy !== 'undefined' && Economy.onDay) Economy.onDay(() => Atacado.onNewDay(window.game));
