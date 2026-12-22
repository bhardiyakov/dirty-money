// ============================================================================
// Esquemas — os NEGÓCIOS DO CRIME que a sua REDE (npc/Bonds.js) abre. Cada esquema pede certos ofícios entre os seus amigos, um
// investimento e dias de trabalho; todo dia corre o RISCO de cair (polícia investigando, amigo com pouca consideração que abre a boca,
// amigo X9 envolvido). Caiu: perde o investido e a polícia abre inquérito — e, se foi o rato, ele aparece.
//   Com prazo (pagam no fim):   O TÚNEL (a casa de fachada colada no cofre, dias cavando) · ROUBO DE CARGA (a dica do matuto e o
//                               receptador que compra) · AGIOTAGEM (empresta a juros; sem cobrador, parte dá calote) · CELULAR NA
//                               CADEIA (o jumbo da visita, pelo advogado: dinheiro e conceito na facção).
//   Contínuos (todo dia):       LARANJA (empresa no nome do comerciante: lava um tanto por dia) · PONTO DO BICHO (sócio do bicheiro:
//                               renda diária) · ARREGO (o PM recebe por dia e a polícia não abre inquérito do que não viu ao vivo).
//   O BOTE: dinheiro demais na mão (ou o dinheiro quente do túnel) atrai policial corrupto — eles mandam recado pelo Sargento Brito:
//   paga, ou eles vêm te buscar (3 ★). Com um advogado amigo de peso, dá para mandar eles passearem.
// Algumas pistas (o túnel, a carga) só aparecem depois de uma conversa — o papo de 'negócio' na rua (Talk) ou o matuto amigo.
// Painel: Organização (U) → aba 🗝️ Esquemas. Guardado no save.
// ============================================================================

const Esquemas = {
    DEFS: {
        tunel: { emo: '🕳️', name: 'O Túnel', lead: true, need: ['comerciante', 'mecanico', 'matuto'], cost: 60000, days: 6, pay: [380000, 720000], risk: 0.045, crime: 'burglary', hot: true,
            about: 'Aluga a casa colada no cofre, abre uma empresa de fachada e cava por baixo, à noite, com caminhão levando a terra. O maior golpe da cidade.' },
        carga: { emo: '🚛', name: 'Roubo de carga', lead: true, need: ['matuto', 'receptador'], cost: 12000, days: 2, pay: [45000, 95000], risk: 0.07, crime: 'robbery',
            about: 'O matuto sabe o caminhão e a hora; o receptador já tem comprador antes da carga sumir.' },
        agiota: { emo: '💸', name: 'Agiotagem', need: [], cost: 10000, days: 5, mul: 1.45, risk: 0.03, crime: 'extortion',
            about: 'Empresta para quem o banco não empresta, a 45%. Sem um cobrador (PM ou olheiro amigo), parte dá calote.' },
        jumbo: { emo: '📱', name: 'Celular na cadeia', need: ['advogado'], cost: 6000, days: 2, pay: [14000, 22000], risk: 0.09, crime: 'possession',
            about: 'Os aparelhos entram na visita (o "jumbo"). Quem está preso paga bem para falar com a rua — e a facção não esquece.' },
        laranja: { emo: '🍊', name: 'Laranja', need: ['comerciante'], cost: 8000, daily: true, risk: 0.02, crime: 'fraud',
            about: 'Uma empresa no nome do comerciante: todo dia lava até R$ 6 mil do seu dinheiro sujo (taxa de 12%).' },
        ponto: { emo: '🦁', name: 'Sócio no ponto do bicho', need: ['bicheiro'], cost: 15000, daily: true, risk: 0.035, crime: 'fraud',
            about: 'Metade de um ponto do bicho: rende todo dia. Batida da polícia fecha o ponto.' },
        arrego: { emo: '🤝', name: 'Arrego', need: ['pm'], cost: 0, fee: 1500, daily: true, risk: 0, crime: null,
            about: 'R$ 1.500 por dia para o batalhão. Enquanto pago, crime que a polícia não viu ao vivo não vira inquérito. Atrasou, o morro esquenta.' },
    },
    run: [], leads: [], log: [], bote: null, hotUntil: -1,

    day() { return typeof Economy !== 'undefined' ? Economy.day : 0; },
    _r(a, b) { return Math.round((a + Math.random() * (b - a)) / 100) * 100; },
    flash(g, t) { if (g && g._flash) g._flash(t); },
    note(t) { this.log.push({ d: this.day(), t }); if (this.log.length > 12) this.log.shift(); },
    active(id) { return this.run.find((r) => r.id === id) || null; },
    arrego() { return !!this.active('arrego'); },
    known(id) { return !this.DEFS[id].lead || this.leads.includes(id); },
    lead(id, why) { if (!this.DEFS[id] || this.leads.includes(id)) return false; this.leads.push(id); this.note(`🔑 Pista: ${this.DEFS[id].name}${why ? ` (${why})` : ''}.`); return true; },
    // O papo de negócio na rua (Talk 'deal'): a pessoa solta uma pista que você ainda não tinha.
    dealTip() {
        const ids = Object.keys(this.DEFS).filter((id) => this.DEFS[id].lead && !this.leads.includes(id));
        if (!ids.length) return null;
        const id = ids[Math.floor(Math.random() * ids.length)];
        this.lead(id, 'papo de rua');
        return id === 'tunel' ? 'Tem uma casa pra alugar colada no banco… quem tem cabeça faz um túnel, hein. Fica a dica.' : 'Passa um caminhão de eletrônico toda terça na estrada. Só tô falando.';
    },
    // quem da rede entra (o de maior consideração de cada ofício)
    crew(id) { return this.DEFS[id].need.map((a) => typeof Bonds !== 'undefined' ? Bonds.best(a) : null); },
    reqs(g, id) {
        const D = this.DEFS[id], C = this.crew(id);
        const r = D.need.map((a, i) => [!!C[i], `Amigo ${typeof Bonds !== 'undefined' ? Bonds.ARCH[a].label.toLowerCase() : a}`]);
        if (D.cost) r.push([g.inventory.cash >= D.cost, `${brl(D.cost)} em dinheiro vivo`]);
        return r;
    },
    can(g, id) { return this.known(id) && !this.active(id) && this.reqs(g, id).every((x) => x[0]); },
    start(g, id) {
        const D = this.DEFS[id]; if (!D) return null;
        if (!this.known(id)) return 'Você não tem a pista desse esquema.';
        if (this.active(id)) return 'Esse esquema já está rodando.';
        if (!this.can(g, id)) return 'Faltam requisitos.';
        g.inventory.cash -= D.cost || 0;
        const R = { id, day: this.day(), left: D.days || 0, crew: this.crew(id).map((f) => f.id) };
        Golpes.onStart(R, D);                                                   // (a equipe de especialistas — crime/Golpes.js)
        this.run.push(R);
        this.note(`${D.emo} ${D.name}: começou.`);
        return `${D.emo} ${D.name} começou${D.days ? ` — ${R.left} dia(s) até o resultado` : ' — roda todo dia'}.`;
    },
    stop(g, id) {
        const i = this.run.findIndex((r) => r.id === id); if (i < 0) return null;
        const D = this.DEFS[id]; if (!D.daily) return 'Esquema com prazo não se desfaz no meio.';
        this.run.splice(i, 1); this.note(`${D.emo} ${D.name}: encerrado.`);
        return `${D.name} encerrado.`;
    },
    // risco do dia: a base + polícia investigando + o amigo envolvido com pouca consideração (ou o X9)
    risk(g, R) {
        const D = this.DEFS[R.id]; if (!D.risk) return 0;
        let p = D.risk;
        if (g.heat && g.heat.state === HeatState.INVESTIGATION) p += 0.04;
        for (const id of R.crew) { const f = typeof Bonds !== 'undefined' && Bonds.get(id); if (!f) { p += 0.08; continue; } if (f.x9) p += 0.15; else if (f.aff < 30) p += (30 - f.aff) / 300; }
        return Submundo.clamp(p + Golpes.riskAdd(R), 0.005, 0.6);
    },
    _fall(g, R) {
        const D = this.DEFS[R.id];
        this.run.splice(this.run.indexOf(R), 1);
        if (g.heat && D.crime) g.heat.fileEvidence(D.crime);
        Golpes.onFall(g, R);
        const rat = typeof Bonds !== 'undefined' ? R.crew.map((id) => Bonds.get(id)).filter(Boolean).find((f) => f.x9) : null;
        if (rat) rat.known = true;
        const t = `🚨 ${D.emo} ${D.name} CAIU: a polícia chegou${D.cost ? `, o investimento (${brl(D.cost)}) foi junto` : ''} e abriu inquérito${rat ? ` — quem abriu a boca foi ${rat.name} 🐀` : ''}.`;
        this.note(t); this.flash(g, t);
    },
    _pay(g, R) {
        const D = this.DEFS[R.id], inv = g.inventory;
        this.run.splice(this.run.indexOf(R), 1);
        let v = 0, extra = '';
        if (R.id === 'agiota') {
            const cobrador = typeof Bonds !== 'undefined' && ['pm', 'olheiro'].some((a) => { const f = Bonds.best(a); return f && f.aff >= 40; });
            const calote = cobrador ? 0.08 : 0.25 + Math.random() * 0.15;
            v = Math.round(D.cost * D.mul * (1 - calote)); extra = calote > 0.1 ? ` (${Math.round(calote * 100)}% deu calote)` : ' (o cobrador garantiu)';
        } else v = this._r(D.pay[0], D.pay[1]);
        v = Math.round(v * Golpes.payMul(R));
        const cut = Golpes.onPay(g, R, v);
        v -= cut; if (cut) extra = ` (a equipe levou ${brl(cut)})`;
        inv.cash += v;
        if (R.id === 'jumbo' && typeof Faccao !== 'undefined' && Faccao.status >= 1) { Faccao.addC(4, 'celulares na cadeia'); extra = ' e +4 de conceito na facção'; }
        if (D.hot) this.hotUntil = this.day() + 5;
        for (const id of R.crew) { const f = typeof Bonds !== 'undefined' && Bonds.get(id); if (f) Bonds._aff(f, 6); }        // (deu certo: a equipe te considera mais)
        const t = `💰 ${D.emo} ${D.name} deu certo: ${brl(v)} em dinheiro vivo${extra}.`;
        this.note(t); this.flash(g, t);
        if (Golpes.BIG.includes(R.id)) {
            Submundo.news(R.id, R.id === 'tunel' ? `Túnel até o cofre: quadrilha leva ${brl(v)} e some por baixo da rua` : 'Carga de eletrônicos some na estrada; motorista não viu nada');
            Submundo.onScore(g, { id: R.id, name: D.name, total: v, kind: 'esquema' });
        }
    },
    _daily(g, R) {
        const D = this.DEFS[R.id], inv = g.inventory;
        if (R.id === 'laranja') { const v = Math.min(6000, inv.cash); if (v > 0) { inv.cash -= v; inv.clean += Math.round(v * 0.88); } return; }
        if (R.id === 'ponto') { inv.cash += this._r(900, 2400); return; }
        if (R.id === 'arrego') {
            const fee = D.fee, f = typeof Bonds !== 'undefined' && Bonds.get(R.crew[0]);
            if (!f || inv.cash < fee) {
                this.run.splice(this.run.indexOf(R), 1);
                if (f) Bonds._aff(f, -20);
                if (typeof Standing !== 'undefined') Standing.heat = Math.min(100, (Standing.heat || 0) + 40);
                const t = '🤝 O ARREGO atrasou: o batalhão cortou o acordo e a pressão no morro subiu.'; this.note(t); this.flash(g, t);
                return;
            }
            inv.cash -= fee;
            if (Corregedoria.S.proofs.length < 2) Corregedoria.record(g, 'o arrego do batalhão');
            if (typeof Standing !== 'undefined') Standing.heat = Math.max(0, (Standing.heat || 0) - 5);
        }
    },
    onNewDay(g) {
        if (!g || !g.inventory) return;
        for (const R of this.run.slice()) {
            if (Math.random() < this.risk(g, R)) { this._fall(g, R); continue; }
            if (this.DEFS[R.id].daily) { this._daily(g, R); continue; }
            if (--R.left <= 0) this._pay(g, R);
        }
        // o BOTE: polícia corrupta atrás do dinheiro grande
        const rich = g.inventory.cash >= 150000 || this.hotUntil >= this.day();
        const show = Golpes.boteChance() + (Imprensa.priority() ? 0.08 : 0);                 // (ostentação e fama também atraem)
        if (!this.bote && !Corregedoria.shielded() && !Cadeia.inside() && Math.random() < Math.max(rich ? 0.3 : 0, show) && typeof Phone !== 'undefined') {
            const v = Math.round(Math.max(20000, g.inventory.cash * 0.3) / 1000) * 1000;
            this.bote = { v, due: this.day() + 1 };
            Phone._msg('brito', `Uns colegas meus estão sabendo do teu dinheiro… e não são gente boa. ${brl(v)} e eles esquecem teu endereço.`,
                [{ label: `Pagar ${brl(v)}`, act: 'boteYes' }, { label: 'Não pago nada', act: 'boteNo' }]);
        } else if (this.bote && !Cadeia.inside() && this.day() > this.bote.due) { this.bote = null; this._raid(g); }
    },
    _raid(g) { if (g.wanted) g.wanted.ensureLevel(3, 'bote'); this.flash(g, '🚔 Os policiais do bote vieram te buscar!'); this.note('🚔 O bote: você não pagou e eles vieram.'); },
    // Phone (Phone._act default): a resposta ao bote
    onPhoneAct(act) {
        const g = window.game, B = this.bote;
        if (act !== 'boteYes' && act !== 'boteNo') return false;
        if (!B) return 'Esquece, já era.';
        if (act === 'boteYes') {
            const inv = g.inventory;
            if (inv.cash + inv.clean < B.v) { this.flash(g, `O bote é de ${brl(B.v)} — você não tem tudo isso`); return null; }
            const a = Math.min(inv.cash, B.v); inv.cash -= a; inv.clean -= B.v - a;
            Corregedoria.record(g, 'o bote cobrou para esquecer o seu endereço');
            this.bote = null; this.note(`🚔 Pagou o bote: ${brl(B.v)}.`);
            return 'Tá pago. Some da minha vida.';
        }
        this.bote = null;
        const adv = typeof Bonds !== 'undefined' && Bonds.best('advogado');
        if (adv && adv.aff >= 40) { Bonds._aff(adv, -10); this.note(`⚖️ ${adv.name} ameaçou denunciar os policiais do bote: eles recuaram.`); this.flash(g, `⚖️ ${adv.name} ameaçou denunciar na corregedoria — o bote recuou`); return 'Fala com o meu advogado.'; }
        this._raid(g);
        return 'Não pago nada.';
    },

    serialize() { return { run: this.run, leads: this.leads, log: this.log, bote: this.bote, hotUntil: this.hotUntil }; },
    load(s) { s = s || {}; this.run = s.run || []; this.leads = s.leads || []; this.log = s.log || []; this.bote = s.bote || null; this.hotUntil = s.hotUntil != null ? s.hotUntil : -1; },
};

if (typeof Economy !== 'undefined' && Economy.onDay) Economy.onDay(() => Esquemas.onNewDay(window.game));
