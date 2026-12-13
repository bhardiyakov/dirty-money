// ============================================================================
// Faccao — a vida ORGÂNICA dentro da facção do seu morro (Standing.homeId). Inspirado no funcionamento descrito em "A Guerra: a
// ascensão do PCC e o mundo do crime no Brasil" (Manso & Dias): a facção é menos um exército e mais uma burocracia com regras.
//   • FILIAÇÃO       Morador → Companheiro (simpatizante: já responde à disciplina) → Irmão batizado (precisa de CONCEITO e de
//                    PADRINHOS, fiadores que respondem pelos seus deslizes) → Sintonia (uma função) → Geral da quebrada.
//   • CONCEITO       a reputação "no crime" (0..100): sobe com salves cumpridos, contas em dia e proceder; cai com vacilo.
//   • CEBOLA         a mensalidade do irmão que está na rua, a cada 7 dias. Atrasou: gancho (suspensão); não pagou: exclusão.
//                    Preso não paga; em guerra a cebola é suspensa (como na expansão para estados conflagrados).
//   • RIFA           a cada 14 dias cada irmão recebe bilhetes para vender na quebrada; o que não vender, paga do bolso.
//   • SALVES         ordens com prazo (2 dias) lidas do que o jogo registra (serviços, corres, carga, rifa, ajuda, guerra).
//   • DISCIPLINA     regras escritas (o "certo"): roubar ou agredir morador, matar sem aval na quebrada, atacar irmão, caguetar,
//                    dar calote, mexer no caixa. Quebrou: SITUAÇÃO — você é chamado para uma IDEIA (debate) no morro, com prazo.
//                    No debate você responde à acusação em 3 rodadas; o resultado vai de "conscientizou" à cobrança.
//                    O calote por apreensão da polícia é circunstancial e pesa menos que o por irresponsabilidade.
//   • BANCO DE APOIO empréstimo ao irmão (microcrédito do crime): 10% em 7 dias.
//   • GRAVATAS       preso sendo irmão: o advogado da facção paga parte da fiança e você não perde as armas. O delegado pode
//                    oferecer DELAÇÃO — a fiança volta, mas se a facção descobrir é caguetagem.
//   • SINTONIAS      funções com salário semanal e um bônus: Progresso (atacado), Rifa, Cebola (tesouraria), Disciplina (você
//                    julga casos de outros), Gravatas, Ajuda (famílias dos presos).
//   • GUERRA         a relação com a facção rival: paz → tensão → guerra → trégua. Matar rivais, bondes e o tempo mexem nela.
// A tela é a aba FACÇÃO do painel de Organização (ui/OrgUI.js, tecla U). Salvo no save (SaveGame: faccao).
// ============================================================================

const Faccao = {
    STATUS: ['Morador', 'Companheiro', 'Irmão batizado', 'Sintonia', 'Geral da quebrada'],
    RULES: [
        ['🏘', 'Não roubar, assaltar nem agredir morador da quebrada'],
        ['🩸', 'Não matar sem aval dentro da quebrada'],
        ['🤝', 'Não levantar a mão para irmão'],
        ['🤐', 'Não caguetar'],
        ['💸', 'Pagar o que deve no prazo: cebola, consignado, empréstimo'],
        ['🔐', 'Não mexer no caixa da família'],
        ['📢', 'Atender aos salves'],
    ],
    ROLES: {
        progresso: { name: 'Sintonia do Progresso', icon: '📦', pay: 1500, desc: 'Cuida do atacado: carga 15% mais barata e o dobro de limite no consignado.' },
        rifa: { name: 'Sintonia da Rifa', icon: '🎟', pay: 800, desc: 'Recebe 20 bilhetes por rifa e fica com 15% do que vender.' },
        cebola: { name: 'Sintonia da Cebola', icon: '🧅', pay: 1200, desc: 'Fecha o caixa das mensalidades. Dá para desviar… e a família confere a planilha.' },
        disciplina: { name: 'Disciplina', icon: '⚖️', pay: 1000, desc: 'Media as ideias da quebrada: você julga os casos dos outros. Proporção é tudo.' },
        gravatas: { name: 'Sintonia dos Gravatas', icon: '👔', pay: 1000, desc: 'Contrata os advogados: preso, você paga só 40% da fiança e nunca perde as armas.' },
        ajuda: { name: 'Sintonia da Ajuda', icon: '🧺', pay: 600, desc: 'Leva cesta e auxílio às famílias dos presos: a comunidade te ama.' },
    },
    WAR: { paz: ['PAZ', '#86efac'], tensao: ['TENSÃO', '#fbbf24'], guerra: ['GUERRA', '#fb7185'], tregua: ['TRÉGUA', '#67e8f9'] },
    NAMES: ['Magrão', 'Tio Zé', 'Negão do Beco', 'Baixinho', 'Russo', 'Dona Cida', 'Paraíba', 'Cabeça', 'Juninho Doze', 'Véio Lima', 'Neguinho da Laje', 'Toddy', 'Chiclete', 'Bigode', 'Dona Neide'],
    CEBOLA: 700, RIFA_N: 10, RIFA_P: 50,

    status: 0, conceito: 30, padrinhos: [], since: null, role: null, roleSince: null, roleDay: null,
    cebolaDue: null, cebolaLate: 0, gancho: null, ganchoWhy: null, excluded: null, autoPay: true,
    rifa: null, salve: null, salvesDone: 0, salvesFailed: 0, sits: [], loan: null, desvio: 0, cases: [], judged: 0,
    war: { state: 'paz', t: 22, since: 0, truce: 0 }, kills: 0, delacao: null, history: [],
    _seq: 0, _mDone: 0, _prov: false, _t: 0, _rifaCd: 0, _panel: null, deb: null, _id: 1,

    // ------------------------------------------------------------------ utilidades
    day() { return typeof Economy !== 'undefined' ? Economy.day : 0; },
    home() { return typeof Standing !== 'undefined' ? Standing.territories.find((t) => t.id === Standing.homeId) || null : null; },
    rival() { const h = this.home(); return h ? Standing.territories.find((t) => t.id === h.rival) || null : null; },
    sigla() { const h = this.home(); return h ? h.sigla : 'a facção'; },
    inHome(g) { const p = g.player.position, t = Standing.territoryAt(p.x, p.z); return !!t && Standing.isResident(t); },
    member() { return this.status >= 2 && !this.suspended(); },
    suspended() { return this.gancho != null && this.day() < this.gancho; },
    addC(n, why) { this.conceito = Math.max(0, Math.min(100, this.conceito + n)); if (why) this._log(`${n >= 0 ? '+' : ''}${n} conceito · ${why}`); },
    _log(t) { this.history.unshift(`D${this.day()} · ${t}`); if (this.history.length > 14) this.history.length = 14; },
    _name() { const used = new Set(this.padrinhos.map((p) => p.n)); const free = this.NAMES.filter((n) => !used.has(n)); return free[Math.floor(Math.random() * free.length)] || 'Fiel'; },
    flash(g, t) { if (g && g._flash) g._flash(t); },
    padrinhosNeed() { return this.war.state === 'guerra' ? 1 : 2; },

    // ------------------------------------------------------------------ requisitos e marcos
    batismoReqs(g) {
        const mr = typeof Missions !== 'undefined' ? Missions.rank : 0;
        return [
            [this.status >= 1, 'Ser companheiro da família'],
            [mr >= 1, 'Patente de Soldado no morro (serviços na boca)'],
            [this.conceito >= 55, `Conceito 55+ (tem ${Math.round(this.conceito)})`],
            [this.padrinhos.length >= this.padrinhosNeed(), `${this.padrinhosNeed()} padrinho${this.padrinhosNeed() > 1 ? 's' : ''} (tem ${this.padrinhos.length})${this.war.state === 'guerra' ? ' — em guerra a família batiza com um só' : ''}`],
            [!(this.excluded != null && this.day() - this.excluded < 14), 'Não ter sido excluído nos últimos 14 dias'],
        ];
    },
    canBaptize(g) { return this.status === 1 && this.batismoReqs(g).every((r) => r[0]); },
    roleReqs() { return [[this.status >= 2, 'Ser irmão'], [this.since != null && this.day() - this.since >= 4, 'Ter 4 dias de batismo'], [this.conceito >= 70, `Conceito 70+ (tem ${Math.round(this.conceito)})`]]; },
    geralReqs() { return [[this.status === 3, 'Ocupar uma sintonia'], [this.roleSince != null && this.day() - this.roleSince >= 6, '6 dias na sintonia'], [this.conceito >= 88, `Conceito 88+ (tem ${Math.round(this.conceito)})`], [this.salvesDone >= 6, `6 salves cumpridos (tem ${this.salvesDone})`]]; },

    _padrinho(g, from, why) {
        if (this.status >= 2 || this.padrinhos.some((p) => p.from === from) || this.padrinhos.length >= 3) return;
        const n = this._name();
        this.padrinhos.push({ n, from });
        this._log(`${n} topou ser seu padrinho (${why})`);
        if (typeof Juice !== 'undefined') Juice.banner('rank', 'NOVO PADRINHO', `${n} responde por você na família (${why})`);
        else this.flash(g, `🤝 ${n} vai ser seu padrinho na família (${why})`);
    },

    _milestones(g) {
        const mr = typeof Missions !== 'undefined' ? Missions.rank : 0;
        if (this.status === 0 && Standing.homeId && (mr >= 1 || (this.conceito >= 45 && Standing.traffic >= 55)) && !(this.excluded != null && this.day() - this.excluded < 14)) {
            this.status = 1;
            this._log('virou companheiro da família');
            if (typeof Juice !== 'undefined') Juice.banner('rank', 'COMPANHEIRO', `A ${this.sigla()} te reconhece. Agora você também responde à disciplina (U)`);
        }
        if (this.status === 1) {
            if (mr >= 2 || (Standing.missionsDone || 0) >= 6) this._padrinho(g, 'boca', 'o gerente da boca viu seu trampo');
            if (Standing.community >= 70) this._padrinho(g, 'morro', 'a comunidade fala bem de você');
            if (this.salvesDone >= 2) this._padrinho(g, 'disciplina', 'cumpriu os salves');
        }
    },

    // ------------------------------------------------------------------ ações do jogador (aba FACÇÃO)
    act(g, a, arg) {
        const inv = g.inventory;
        switch (a) {
            case 'batizar': {
                if (!this.canBaptize(g)) return this._m('Ainda falta requisito para o batismo', false);
                if (!this.inHome(g)) return this._m('O batismo é na quebrada: vá até o seu morro', false);
                this.status = 2; this.since = this.day(); this.cebolaDue = this.day() + 7; this.addC(6, 'batismo');
                this._log('BATIZADO — passou a ser irmão');
                if (typeof Juice !== 'undefined') Juice.banner('rank', 'BATIZADO', `Agora você é irmão da ${this.sigla()}: proteção, advogado e atacado — e a cebola todo domingo`);
                if (g.skills) g.skills.addXp(300);
                return this._m('Batismo feito. Leia o estatuto: a partir de hoje ele vale para você.');
            }
            case 'cebola': return this.payCebola(g, true);
            case 'auto': this.autoPay = !this.autoPay; return this._m(this.autoPay ? 'A cebola sai do seu bolso no vencimento' : 'Você paga a cebola na mão');
            case 'rifa': return this.sellRifa(g);
            case 'rifaPay': return this.closeRifa(g, true);
            case 'role': {
                if (!this.roleReqs().every((r) => r[0])) return this._m('Ainda não dá para assumir uma sintonia', false);
                if (this.roleDay != null && this.day() - this.roleDay < 7 && this.role) return this._m('Só dá para trocar de sintonia a cada 7 dias', false);
                if (!this.ROLES[arg]) return;
                this.role = arg; this.roleDay = this.day(); if (this.status < 3) { this.status = 3; this.roleSince = this.day(); }
                this._log(`assumiu a ${this.ROLES[arg].name}`);
                if (typeof Juice !== 'undefined') Juice.banner('rank', this.ROLES[arg].name.toUpperCase(), this.ROLES[arg].desc);
                return this._m(`Você agora é da ${this.ROLES[arg].name}`);
            }
            case 'geral': {
                if (!this.geralReqs().every((r) => r[0])) return this._m('A família ainda não te vê como geral', false);
                this.status = 4; this._log('virou GERAL DA QUEBRADA');
                if (typeof Juice !== 'undefined') Juice.banner('rank', 'GERAL DA QUEBRADA', 'O morro é seu: 10% do movimento das bocas e a palavra final na guerra');
                return this._m('Você é o geral da quebrada.');
            }
            case 'loan': {
                if (!this.member()) return this._m('O banco de apoio é para irmão em dia', false);
                if (this.loan) return this._m('Quite o empréstimo atual antes', false);
                const v = this.loanMax();
                this.loan = { v: Math.round(v * 1.1), due: this.day() + 7 }; inv.addCash(v);
                this._log(`pegou ${brl(v)} no banco de apoio`);
                return this._m(`+${brl(v)} do banco de apoio. Devolva ${brl(this.loan.v)} em 7 dias.`);
            }
            case 'loanPay': {
                if (!this.loan) return;
                if (inv.cash < this.loan.v) return this._m(`Faltam ${brl(this.loan.v - inv.cash)}`, false);
                inv.cash -= this.loan.v; this.loan = null; this.addC(3, 'quitou o banco de apoio');
                return this._m('Empréstimo quitado. Nome limpo na família.');
            }
            case 'salvePay': {
                const S = this.salve; if (!S || S.kind !== 'ajuda') return;
                if (inv.cash < S.v) return this._m(`Faltam ${brl(S.v - inv.cash)}`, false);
                inv.cash -= S.v; S.have = 1; Standing.add('community', 3); return this._m('A ajuda chegou nas famílias');
            }
            case 'ideia': return this.openDebate(g, +arg);
            case 'judge': return this.judge(g, +arg.split(':')[0], +arg.split(':')[1]);
            case 'desvio': {
                if (this.role !== 'cebola' || !this.member()) return;
                const v = 6000 + Math.round(Math.random() * 4000);
                inv.addCash(v); this.desvio++;
                this._log(`desviou ${brl(v)} do caixa`);
                return this._m(`Você "esqueceu" ${brl(v)} na planilha… a família confere tudo no dia 28`, false);
            }
            case 'ajudaWeek': {
                if (this.role !== 'ajuda') return;
                if (inv.cash < 1500) return this._m('Faltam ' + brl(1500 - inv.cash), false);
                if (this._ajudaDay === this.day()) return this._m('A cesta de hoje já foi entregue', false);
                inv.cash -= 1500; this._ajudaDay = this.day(); Standing.add('community', 8); this.addC(2, 'ajuda às famílias');
                return this._m('Cestas entregues: a comunidade lembra de quem ajuda');
            }
            case 'tregua': return this.truce(g);
        }
    },
    _m(t, ok = true) { if (typeof OrgUI !== 'undefined') OrgUI.msg(t, ok); return t; },
    loanMax() { return 2000 + 1500 * Math.max(0, this.status - 2) + (this.conceito >= 80 ? 1500 : 0); },

    // ------------------------------------------------------------------ cebola e rifa
    cebolaValue() { return this.status >= 3 ? 1000 : this.CEBOLA; },
    payCebola(g, manual) {
        if (this.status < 2 || this.cebolaDue == null) return;
        const v = this.cebolaValue();
        if (g.inventory.cash < v) return manual ? this._m(`A cebola é ${brl(v)}: faltam ${brl(v - g.inventory.cash)}`, false) : null;
        g.inventory.cash -= v;
        const late = this.cebolaLate > 0;
        this.cebolaDue = Math.max(this.cebolaDue, this.day()) + 7; this.cebolaLate = 0;
        if (this.gancho != null && this.ganchoWhy === 'cebola') { this.gancho = null; this.ganchoWhy = null; }
        this.addC(late ? 0 : 2, late ? '' : 'cebola em dia');
        this._log(`pagou a cebola (${brl(v)})`);
        return manual ? this._m(`Cebola paga: ${brl(v)}. Próxima no dia ${this.cebolaDue}.`) : v;
    },
    newRifa() { const n = this.role === 'rifa' ? 20 : this.RIFA_N; this.rifa = { n, sold: 0, due: this.day() + 5, total: n }; },
    sellRifa(g) {
        const R = this.rifa;
        if (!R || R.sold >= R.n) return this._m('Sem bilhete para vender', false);
        if (!this.inHome(g)) return this._m('Rifa se vende na quebrada', false);
        if (this._rifaCd > 0) return this._m(`Calma: o próximo comprador aparece em ${Math.ceil(this._rifaCd)} s`, false);
        R.sold++; this._rifaCd = 6; g.inventory.addCash(this.RIFA_P); Standing.add('community', 0.4);
        return this._m(`Bilhete vendido (+${brl(this.RIFA_P)}). ${R.n - R.sold} restante(s).`);
    },
    closeRifa(g, manual) {
        const R = this.rifa; if (!R) return;
        const owe = R.n * this.RIFA_P * (this.role === 'rifa' ? 0.85 : 1);
        if (g.inventory.cash < owe) { if (manual) return this._m(`Repasse da rifa: ${brl(owe)} — faltam ${brl(owe - g.inventory.cash)}`, false); this._sit(g, 'calote', 1, `não repassou a rifa (${brl(owe)})`, owe); this.rifa = null; return; }
        g.inventory.cash -= owe; this.rifa = null;
        this.addC(R.sold >= R.n ? 2 : 0, R.sold >= R.n ? 'vendeu a rifa toda' : '');
        this._log(`repassou a rifa (${brl(owe)})`);
        if (manual) return this._m(`Rifa repassada: ${brl(owe)}`);
    },

    // ------------------------------------------------------------------ salves
    SALVES: {
        servico: { icon: '🏚', ok: () => true, make: () => ({ n: 2, base: () => Standing.missionsDone || 0, text: 'Fazer 2 serviços na boca', reward: 600 }) },
        corre: { icon: '📲', ok: () => typeof Corres !== 'undefined', make: () => ({ n: 2, base: () => Corres.done || 0, text: 'Fazer 2 corres do quadro (J)', reward: 700 }) },
        rifa: { icon: '🎟', ok: () => !!Faccao.rifa && Faccao.rifa.n - Faccao.rifa.sold >= 4, make: () => ({ n: 4, base: () => Faccao.rifa ? Faccao.rifa.sold : 0, text: 'Vender 4 bilhetes da rifa na quebrada', reward: 400 }) },
        ajuda: { icon: '🧺', ok: () => true, make: () => ({ n: 1, v: 800, text: 'Levar R$ 800 para a ajuda das famílias dos presos', reward: 0, pay: true }) },
        carga: { icon: '📦', ok: () => Faccao.status >= 2 && typeof Atacado !== 'undefined', make: () => ({ n: 5, base: () => Atacado.moved || 0, text: 'Botar 5 kg na quebrada pelo atacado', reward: 1200 }) },
        guerra: { icon: '⚔️', ok: () => Faccao.war.state === 'guerra', make: () => ({ n: 3, base: () => Faccao.kills, text: `Derrubar 3 do bonde do ${Faccao.rival() ? Faccao.rival().sigla : 'rival'}`, reward: 1500 }) },
    },
    _newSalve(g) {
        const keys = Object.keys(this.SALVES).filter((k) => { try { return this.SALVES[k].ok(); } catch (e) { return false; } });
        const k = this.war.state === 'guerra' && Math.random() < 0.5 ? 'guerra' : keys[Math.floor(Math.random() * keys.length)];
        const S = this.SALVES[k].make();
        this.salve = { kind: k, icon: this.SALVES[k].icon, text: S.text, n: S.n, v: S.v || 0, reward: S.reward, pay: !!S.pay, b0: S.base ? S.base() : 0, have: 0, due: this.day() + 2 };
        if (typeof AudioFX !== 'undefined') AudioFX.blip(700, 0.08, 0.1);
        this.flash(g, `📢 SALVE da ${this.sigla()}: ${this.salve.text} (prazo: 2 dias · U)`);
    },
    _salveProgress() {
        const S = this.salve; if (!S || S.pay) return;
        const make = this.SALVES[S.kind].make();
        try { S.have = Math.max(0, make.base() - S.b0); } catch (e) { /* (sistema ausente) */ }
    },
    _salveDone(g) {
        const S = this.salve; this.salve = null; this.salvesDone++; this.salvesFailed = 0;
        if (S.reward) g.inventory.addCash(S.reward);
        this.addC(5, 'salve cumprido');
        if (g.skills) g.skills.addXp(120);
        if (typeof Juice !== 'undefined') Juice.banner('job', 'SALVE CUMPRIDO', `${S.text}${S.reward ? ` · +${brl(S.reward)}` : ''} · +5 conceito`);
    },
    _salveFail(g) {
        const S = this.salve; this.salve = null; this.salvesFailed++;
        this.addC(-6, 'salve ignorado');
        this.flash(g, `📢 Salve vencido: "${S.text}" — a família anotou (−6 conceito)`);
        if (this.salvesFailed >= 2) { this._sit(g, 'vacilo', 1, 'ignorou dois salves seguidos', 0); this.salvesFailed = 0; }
    },

    // ------------------------------------------------------------------ disciplina: situações e debate
    _sit(g, kind, grav, text, value = 0, extra = {}) {
        if (this.status < 1) return null;
        const today = this.day(), open = this.sits.find((s) => s.day === today && s.kind === kind);
        if (open) { open.grav = Math.min(3, open.grav + (grav >= 2 ? 1 : 0)); open.value += value; open.n++; open.text = text + (open.n > 1 ? ` (+${open.n - 1})` : ''); Object.assign(open, extra); return open; }
        const S = Object.assign({ id: this._id++, kind, grav, text, value, day: today, due: today + 1, n: 1, wit: Math.random() < 0.45 + 0.15 * grav }, extra);
        this.sits.push(S);
        this._log(`situação: ${text}`);
        if (typeof Juice !== 'undefined') Juice.banner('corrfail', 'SITUAÇÃO', `${text}. Você foi chamado para uma ideia no morro (prazo: amanhã · U)`);
        else this.flash(g, `⚖️ Situação: ${text}`);
        return S;
    },
    RANK_V: ['conscientizou', 'reparação', 'gancho', 'exclusão', 'cobrança'],

    openDebate(g, id) {
        const S = this.sits.find((s) => s.id === id);
        if (!S) return;
        if (!this.inHome(g)) return this._m('A ideia é no morro: vá até a quebrada', false);
        if (typeof OrgUI !== 'undefined') OrgUI.close();
        const pad = this.padrinhos.length;
        this.deb = { S, r: 0, score: 50 + (this.conceito - 50) * 0.45 - S.grav * 14 - (S.wit ? 12 : 0), lie: false, lines: [] };
        this.deb.lines.push(`<b>Disciplina:</b> "Chegou pra família que ${S.text}.${S.wit ? ' Tem gente que viu.' : ' Ninguém viu direito, mas a ideia chegou.'}"`);
        if (pad) this.deb.lines.push(`<i>${this.padrinhos.map((p) => p.n).join(' e ')} ${pad > 1 ? 'estão' : 'está'} na roda: padrinho responde junto.</i>`);
        this._debRender();
    },
    _debOpts() {
        const D = this.deb, S = D.S, inv = window.game.inventory, rep = Math.max(300, Math.round(S.value * 2 || S.grav * 900));
        if (D.r === 0) return [
            ['assumir', 'Assumir: "Errei, vim de frente pra resolver"', 'Proceder conta. A família respeita quem não foge.'],
            ['negar', 'Negar tudo', S.wit ? 'Arriscado: tem testemunha. Mentir na ideia é pior que o erro.' : 'Sem testemunha, pode colar.'],
            ['explicar', S.kind === 'calote' ? 'Mostrar que a carga caiu na mão da polícia' : 'Explicar o contexto', S.kind === 'calote' && S.apreensao ? 'Apreensão é circunstancial: a família entende.' : 'Ajuda em coisa leve; em coisa grave, soa como desculpa.'],
        ];
        if (D.r === 1) return [
            ['padrinho', `Chamar o padrinho${this.padrinhos.length ? '' : ' (você não tem)'}`, this.padrinhos.length ? 'Ele responde por você e divide o peso.' : '—', this.padrinhos.length > 0],
            ['historico', 'Lembrar o que já fez pela quebrada', `${this.salvesDone} salves, ${Standing.missionsDone || 0} serviços.`],
            ['calar', 'Ficar quieto e ouvir', 'Nem ganha nem perde.'],
        ];
        return [
            ['reparar', `Reparar o dano: ${brl(rep)}`, 'A vítima decide a pena — e dinheiro na mão costuma bastar.', inv.cash >= rep, rep],
            ['ajuda', `Colaborar com a ajuda das famílias: ${brl(Math.round(rep / 2))}`, 'Mostra que entende o coletivo.', inv.cash >= Math.round(rep / 2), Math.round(rep / 2)],
            ['aceitar', 'Aceitar o que a família decidir', 'Humildade. Mas sem garantia.'],
        ];
    },
    debAct(g, a) {
        const D = this.deb; if (!D) return;
        const S = D.S, inv = g.inventory, opt = this._debOpts().find((o) => o[0] === a);
        if (!opt || opt[3] === false) return;
        let d = 0, say = '';
        switch (a) {
            case 'assumir': d = 12 - S.grav * 2; say = 'Você assumiu. Um silêncio, e alguém balança a cabeça.'; break;
            case 'negar': if (S.wit) { d = -26; D.lie = true; say = 'A testemunha fala de novo, olhando para você. Pegou mal.'; } else { d = 9; say = 'Sem ninguém para confirmar, a dúvida fica a seu favor.'; } break;
            case 'explicar': d = S.kind === 'calote' && S.apreensao ? 26 : S.grav <= 1 ? 7 : S.grav === 2 ? 1 : -8; say = d > 10 ? '"Apreensão é do jogo." A roda entende.' : d > 0 ? 'Fizeram cara de que entenderam.' : '"Isso é desculpa, irmão."'; break;
            case 'padrinho': d = Math.min(20, 9 * this.padrinhos.length); say = `${this.padrinhos[0].n} fala por você: "Eu respondo por ele."`; break;
            case 'historico': d = Math.min(15, this.salvesDone * 2 + Math.floor((Standing.missionsDone || 0) / 2)); say = d > 6 ? 'Lembraram do que você já fez. Conta.' : 'Pouca coisa para lembrar.'; break;
            case 'calar': d = 0; say = 'Você só ouviu.'; break;
            case 'reparar': inv.cash -= opt[4]; d = 22; say = 'A vítima aceitou o dinheiro e pediu para encerrar.'; break;
            case 'ajuda': inv.cash -= opt[4]; d = 10; Standing.add('community', 2); say = 'O dinheiro vai para as famílias dos presos.'; break;
            case 'aceitar': d = 5; say = '"Tá na mão da família."'; break;
        }
        D.score += d; D.lines.push(`<span style="color:${d > 0 ? '#86efac' : d < 0 ? '#fda4af' : 'inherit'}">› ${opt[1]}</span> — ${say}`);
        D.r++;
        if (D.r >= 3) return this._verdict(g);
        this._debRender();
    },
    _verdict(g) {
        const D = this.deb, S = D.S, inv = g.inventory;
        let s = D.score; if (D.lie && S.grav >= 3) s = Math.min(s, 20);
        const v = s >= 68 ? 0 : s >= 50 ? 1 : s >= 32 ? 2 : s >= 16 ? 3 : 4;
        this.sits = this.sits.filter((x) => x !== S);
        let txt = '';
        if (v === 0) { this.addC(-2, 'conscientizou'); txt = 'CONSCIENTIZOU. Advertência dada, assunto encerrado.'; }
        else if (v === 1) { const r = Math.max(300, Math.round(S.value || S.grav * 700)); const pay = Math.min(inv.cash, r); inv.cash -= pay; this.addC(-6, 'reparação'); txt = `REPARAÇÃO: ${brl(pay)} para a vítima. E o conceito anotado.`; }
        else if (v === 2) { this.gancho = this.day() + 4; this.addC(-12, 'gancho'); txt = 'GANCHO: 4 dias suspenso. Sem banco, sem atacado, sem proteção.'; }
        else if (v === 3) { this._exclude(g, 'excluído no debate'); txt = 'EXCLUSÃO. Seu nome fica sujo na praça.'; }
        else { this._exclude(g, 'cobrado no debate'); g.player.hp = Math.max(1, Math.round(g.player.maxHp * 0.15)); inv.confiscateWeapons(); txt = 'COBRANÇA. Te deixaram vivo para servir de exemplo — sem as armas e sem a família.'; }
        if (v >= 2 && this.padrinhos.length && this.status >= 1) this._log('o padrinho respondeu junto');
        this._log(`debate (${S.text}): ${this.RANK_V[v]}`);
        D.lines.push(`<div class="fx-ver v${v}">${txt}</div>`);
        D.done = true;
        if (typeof Juice !== 'undefined') Juice.banner(v <= 1 ? 'escape' : 'corrfail', v <= 1 ? 'IDEIA RESOLVIDA' : 'DEBATE PERDIDO', txt);
        this._debRender();
    },
    _exclude(g, why) {
        this.status = 0; this.role = null; this.padrinhos = []; this.since = null; this.cebolaDue = null; this.gancho = null; this.loan = null; this.rifa = null; this.salve = null;
        this.excluded = this.day(); this.addC(-30, why);
        Standing.add('traffic', -35);
    },
    _debRender() {
        const D = this.deb; if (!D) return;
        const P = this._dpanel || (this._dpanel = new Panel('debateBox', { width: 640, closable: false, onAct: (a) => { if (a === 'fim') { this.deb = null; this._dpanel.close(); } else this.debAct(window.game, a); } }));
        const opts = D.done ? Panel.btn('fim', 'SAIR DA IDEIA', { pri: true }) : this._debOpts().map((o) => `<button class="btn fx-o" data-act="${o[0]}"${o[3] === false ? ' disabled' : ''}><b>${o[1]}</b><small>${o[2]}</small></button>`).join('');
        const R = ['A ACUSAÇÃO', 'QUEM FALA POR VOCÊ', 'A PROPOSTA'][Math.min(2, D.r)];
        P.show('⚖️ IDEIA NA QUEBRADA', `Situação: <b>${D.S.text}</b> · gravidade ${'●'.repeat(D.S.grav)}${'○'.repeat(3 - D.S.grav)} · ${D.S.wit ? 'com testemunha' : 'sem testemunha'}`,
            `<div class="fx-log">${D.lines.map((l) => `<p>${l}</p>`).join('')}</div>${D.done ? '' : `<div class="dm-sec">Rodada ${D.r + 1}/3 · ${R}</div>`}<div class="fx-opts">${opts}</div>`);
    },

    // ------------------------------------------------------------------ sintonia da disciplina: julgar os outros
    CASE_FACTS: [
        [1, 'deu um tapa no vizinho que reclamou do som'], [1, 'pegou fiado no bar e sumiu'], [2, 'furtou a bicicleta de um morador'],
        [2, 'deu calote de R$ 2 mil no consignado'], [1, 'xingou a mãe de um irmão no baile'], [3, 'assaltou uma senhora na descida do morro'],
        [2, 'vendeu mercadoria batizada demais na boca'], [3, 'atirou para cima na festa e acertou uma criança de raspão'], [2, 'roubou o celular de um mototaxista do morro'],
    ],
    CASE_CTX: [['primeira vez, chegou chorando', -1], ['é reincidente', 1], ['a carga dele caiu na mão da polícia', -1], ['ninguém viu direito', -1], ['tem três testemunhas', 0], ['o pai é irmão antigo', 0]],
    _newCase() {
        const F = this.CASE_FACTS[Math.floor(Math.random() * this.CASE_FACTS.length)], C = this.CASE_CTX[Math.floor(Math.random() * this.CASE_CTX.length)];
        const ideal = Math.max(0, Math.min(4, F[0] - 1 + C[1] + (F[0] >= 3 ? 1 : 0)));
        this.cases.push({ who: this.NAMES[Math.floor(Math.random() * this.NAMES.length)], fact: F[1], ctx: C[0], grav: F[0], ideal });
        if (this.cases.length > 3) this.cases.shift();
    },
    judge(g, i, v) {
        const C = this.cases[i]; if (!C || this.role !== 'disciplina') return;
        this.cases.splice(i, 1); this.judged++;
        const diff = v - C.ideal;
        let t;
        if (diff === 0) { this.addC(3, 'julgou com proporção'); Standing.add('community', 1.5); t = 'A quebrada achou justo. Conceito +3.'; }
        else if (Math.abs(diff) === 1) { this.addC(1, ''); t = diff > 0 ? 'Um pouco pesado, mas passou.' : 'Um pouco mole, mas passou.'; }
        else if (diff > 0) { this.addC(-3, 'pena pesada demais'); Standing.add('community', -3); t = 'Pesado demais: o morro comentou. Conceito −3, comunidade −3.'; }
        else { this.addC(-3, 'passou pano'); Standing.add('traffic', -3); t = 'Mole demais: a família achou que você passou pano. Conceito −3.'; }
        if (g.skills) g.skills.addXp(60);
        return this._m(`${C.who}: ${this.RANK_V[v]}. ${t}`, diff === 0 || Math.abs(diff) === 1);
    },

    // ------------------------------------------------------------------ prisão: gravatas e delação
    onArrest(g, report) {
        const out = { bailMul: 1, keep: false };
        if (this.status >= 1 && this.status < 2) this._padrinho(g, 'cela', 'viu seu proceder na cela');
        if (this.member()) { out.bailMul = this.role === 'gravatas' ? 0.4 : 0.6; out.keep = true; if (this.cebolaDue != null) this.cebolaDue = Math.max(this.cebolaDue, this.day() + 7); }
        this._arrested = this.status >= 1;
        return out;
    },
    afterArrest(g, report) {
        if (!this._arrested) return;
        this._arrested = false;
        if (!report || !(report.bail > 300) || Math.random() > 0.55) return;
        this.delacao = { bail: report.bail };
        setTimeout(() => this._offerDelacao(g), 900);
    },
    _offerDelacao(g) {
        const D = this.delacao; if (!D) return;
        const P = this._pdel || (this._pdel = new Panel('delacaoBox', { width: 520, closable: false, onAct: (a) => {
            if (a === 'delatar') { g.inventory.addCash(D.bail); this.delacao = null; this._caguete = { day: this.day() + 1 + Math.floor(Math.random() * 2), found: Math.random() < 0.6 }; this._log('fez delação na delegacia'); P.close(); this.flash(g, `🤐 Você falou. A fiança voltou (${brl(D.bail)})… e agora é torcer para ninguém saber`); }
            else { this.delacao = null; if (this.status >= 1) this.addC(3, 'segurou a língua na delegacia'); P.close(); this.flash(g, '🤐 Você ficou calado. Na quebrada isso conta'); }
        } }));
        P.show('🕵️ O DELEGADO QUER CONVERSAR', 'Antes de você sair, o delegado fecha a porta.',
            `<p class="dm-note">"Me dá os nomes da ${this.sigla()} e eu devolvo a sua fiança. Ninguém fica sabendo."</p>`
            + `<div class="fx-opts"><button class="btn fx-o" data-act="calar"><b>Ficar calado</b><small>Sem acordo. Conceito +3 na família.</small></button>`
            + `<button class="btn fx-o" data-act="delatar"><b>Delatar — ${brl(D.bail)} de volta</b><small>Caguetagem. Se a família descobrir, é a regra mais grave do estatuto.</small></button></div>`);
    },

    // ------------------------------------------------------------------ guerra
    onGangKill(faction) {
        const h = this.home(); if (!h) return;
        if (faction === h.rival) { this.kills++; this.war.t = Math.min(100, this.war.t + 3.5); }
    },
    truce(g) {
        if (this.status < 4 || this.war.state !== 'guerra') return this._m('Só o geral negocia trégua, e só em guerra', false);
        const v = 25000;
        if (g.inventory.cash < v) return this._m(`A trégua custa ${brl(v)} em acerto com a outra família`, false);
        g.inventory.cash -= v; this._setWar(g, 'tregua'); this.war.t = 30; this.war.truce = this.day() + 10;
        return this._m('Trégua fechada por 10 dias.');
    },
    _setWar(g, st) {
        if (this.war.state === st) return;
        this.war.state = st; this.war.since = this.day();
        const r = this.rival(), L = this.WAR[st];
        this._log(`relação com ${r ? r.sigla : 'o rival'}: ${L[0]}`);
        if (typeof Juice !== 'undefined' && this.status >= 1) Juice.banner(st === 'guerra' ? 'corrfail' : 'goal', st === 'guerra' ? 'GUERRA DECLARADA' : L[0], st === 'guerra' ? `${this.sigla()} × ${r ? r.sigla : 'rival'}: cebola suspensa, batismo com um padrinho, rotas mais perigosas` : st === 'tregua' ? 'As famílias sentaram para conversar' : 'O clima esfria entre as famílias');
        if (typeof News !== 'undefined' && News.onEvent) News.onEvent({ kind: 'agenda', day: this.day(), text: st === 'guerra' ? `Guerra entre facções: ${this.sigla()} e ${r ? r.sigla : 'rivais'} trocam ataques` : st === 'tregua' ? 'Facções rivais fecham acordo e a violência cai' : 'Tensão entre facções preocupa moradores' });
    },
    _warDay(g) {
        const W = this.war;
        if (W.state === 'tregua') { if (this.day() >= W.truce) this._setWar(g, 'paz'); return; }
        W.t = Math.max(0, Math.min(100, W.t + (Math.random() * 6 - 2.2) + (W.state === 'guerra' ? -2.5 : 0)));
        if (W.state !== 'guerra' && W.t >= 70) this._setWar(g, 'guerra');
        else if (W.state === 'guerra' && W.t < 35) { this._setWar(g, 'tregua'); W.truce = this.day() + 6; }
        else if (W.state === 'paz' && W.t >= 42) this._setWar(g, 'tensao');
        else if (W.state === 'tensao' && W.t < 30) this._setWar(g, 'paz');
        if (W.state === 'guerra' && Math.random() < 0.45) {
            Standing.add('community', -2);
            if (this.status >= 1) this.flash(g, `⚔️ O bonde do ${this.rival() ? this.rival().sigla : 'rival'} atacou uma boca nossa de madrugada`);
        }
    },
    warMul() { return { paz: 1, tensao: 1.1, guerra: 1.3, tregua: 0.95 }[this.war.state] || 1; },

    // ------------------------------------------------------------------ dia novo
    onNewDay(g) {
        if (!g || !g.inventory) return;
        const today = this.day();
        this._warDay(g);
        if (this.status >= 1 && !this.sits.length && this.conceito < 60) this.addC(0.5);
        // cebola
        if (this.status >= 2 && this.cebolaDue != null) {
            if (this.war.state === 'guerra') { if (today >= this.cebolaDue) this.cebolaDue = today + 7; }
            else if (today >= this.cebolaDue) {
                if (this.autoPay && this.payCebola(g, false)) this.flash(g, `🧅 Cebola paga: ${brl(this.cebolaValue())}`);
                else {
                    this.cebolaLate = today - this.cebolaDue + 1; this.addC(-3, 'cebola atrasada');
                    if (this.cebolaLate === 3) { this.gancho = today + 6; this.ganchoWhy = 'cebola'; this.flash(g, '🧅 Cebola com 3 dias de atraso: GANCHO de 6 dias. Pague ou é exclusão'); }
                    else if (this.cebolaLate >= 9) { this._exclude(g, 'cebola não paga'); this.flash(g, '🧅 Cebola nunca paga: EXCLUÍDO da família'); }
                    else this.flash(g, `🧅 A cebola está atrasada (${this.cebolaLate} dia${this.cebolaLate > 1 ? 's' : ''}) — U para pagar`);
                }
            }
        }
        // rifa
        if (this.status >= 2) {
            if (this.rifa && today >= this.rifa.due) this.closeRifa(g, false);
            if (!this.rifa && today % 14 === 3) { this.newRifa(); this.flash(g, `🎟 Rifa nova da família: ${this.rifa.n} bilhetes para vender na quebrada até o dia ${this.rifa.due}`); }
        }
        // salve
        if (this.salve && today > this.salve.due) this._salveFail(g);
        if (!this.salve && this.status >= 1 && !this.suspended() && (today % 2 === 0 || this.status >= 3)) this._newSalve(g);
        // empréstimo
        if (this.loan && today > this.loan.due) { this._sit(g, 'calote', 2, `não devolveu ${brl(this.loan.v)} do banco de apoio`, this.loan.v); this.loan.due = today + 3; }
        // situações sem resposta
        for (const S of this.sits.slice()) if (today > S.due) {
            this.sits = this.sits.filter((x) => x !== S);
            this._log(`faltou à ideia (${S.text})`);
            if (S.grav >= 3) { this._exclude(g, 'fugiu da ideia'); this.flash(g, '⚖️ Você não foi à ideia: a família decidiu sem você — EXCLUÍDO e com cobrança na rua'); if (g.gangs) g.gangs.provoked[Standing.homeId] = 120; }
            else { this.gancho = today + 5; this.addC(-15, 'faltou à ideia'); this.flash(g, '⚖️ Você não foi à ideia: GANCHO de 5 dias e conceito −15'); }
        }
        // sintonia: salário e deveres
        if (this.status >= 3 && this.role && (today - this.roleSince) % 7 === 0 && today !== this.roleSince && this.member()) {
            const R = this.ROLES[this.role], extra = this.status >= 4 ? 2500 : 0;
            g.inventory.addCash(R.pay + extra);
            this.flash(g, `${R.icon} Salário da ${R.name}${extra ? ' + parte do geral' : ''}: +${brl(R.pay + extra)}`);
        }
        if (this.status >= 4 && this.member()) { g.inventory.addCash(1200); }
        if (this.role === 'disciplina' && this.member() && this.cases.length < 3) this._newCase();
        if (this.role === 'cebola' && this.desvio > 0 && Math.random() < 0.3 + 0.1 * this.desvio) { this._sit(g, 'caixa', 3, 'a planilha da cebola não fecha: tem dinheiro sumido', 8000 * this.desvio); this.desvio = 0; }
        // delação descoberta
        if (this._caguete && today >= this._caguete.day) { const c = this._caguete; this._caguete = null; if (c.found && this.status >= 1) this._sit(g, 'caguete', 3, 'o seu nome apareceu num depoimento na delegacia', 0, { wit: true }); }
        if (this.gancho != null && today >= this.gancho) { this.gancho = null; if (this.status >= 2) this.flash(g, '⏳ O gancho acabou: você voltou a ser irmão em dia'); }
    },

    // ------------------------------------------------------------------ a cada quadro (barato: 4×/s)
    update(g, dt) {
        if (!g || !g._loadingHidden || !g.player) return;
        if (this._rifaCd > 0) this._rifaCd -= dt;
        this._t -= dt; if (this._t > 0) return; this._t = 0.25;
        this._milestones(g);
        if (this.salve) { this._salveProgress(); if (this.salve.have >= this.salve.n) this._salveDone(g); }
        const md = Standing.missionsDone || 0;
        if (md > this._mDone) { if (this.status >= 1) this.addC(1.5 * (md - this._mDone)); this._mDone = md; }
        if (this.status < 1 || typeof WorldMemory === 'undefined') { this._seq = typeof WorldMemory !== 'undefined' ? WorldMemory.seq : 0; return; }
        // regras quebradas, lidas do que o mundo registrou
        if (WorldMemory.seq > this._seq) {
            for (const e of WorldMemory.events) {
                if (e.n <= this._seq || e.x == null) continue;
                const t = Standing.territoryAt(e.x, e.z);
                if (!t || !Standing.isResident(t)) continue;
                const W = { theft: [1, 150, 'furtou um morador'], holdup: [2, 400, 'assaltou um morador'], carjack: [2, 1500, 'tomou o carro de um morador'], robbery: [2, e.value || 2000, 'assaltou um comércio da quebrada'], fight: [1, 0, 'saiu na mão com morador'], kill: [3, 0, 'matou sem aval dentro da quebrada'] }[e.kind];
                if (W) this._sit(g, 'morador', W[0], W[2], W[1]);
            }
            this._seq = WorldMemory.seq;
        }
        const prov = !!(g.gangs && g.gangs.provoked && g.gangs.provoked[Standing.homeId] > 0);
        if (prov && !this._prov) this._sit(g, 'irmao', 3, 'levantou a mão para irmão da família', 0, { wit: true });
        this._prov = prov;
    },

    // ------------------------------------------------------------------ resumo (status, objetivo)
    hud() {
        if (this.sits.length) return { icon: '⚖️', title: 'Situação na família', text: `Vá à ideia no morro (U): ${this.sits[0].text}`, low: true };
        if (this.salve && !this.salve.pay) return { icon: this.salve.icon, title: `Salve da ${this.sigla()}`, text: `${this.salve.text} · ${this.salve.have}/${this.salve.n}` };
        return null;
    },
    statusSum() { return `${this.STATUS[this.status]}${this.suspended() ? ' (gancho)' : ''} · conceito ${Math.round(this.conceito)} · ${this.WAR[this.war.state][0].toLowerCase()}`; },

    serialize() {
        const k = ['status', 'conceito', 'padrinhos', 'since', 'role', 'roleSince', 'roleDay', 'cebolaDue', 'cebolaLate', 'gancho', 'ganchoWhy', 'excluded', 'autoPay', 'rifa', 'salve', 'salvesDone', 'salvesFailed', 'sits', 'loan', 'desvio', 'cases', 'judged', 'war', 'kills', 'history', '_id', '_caguete'];
        const o = {}; for (const x of k) o[x] = this[x]; return JSON.parse(JSON.stringify(o));
    },
    load(s) {
        Object.assign(this, { status: 0, conceito: 30, padrinhos: [], since: null, role: null, roleSince: null, roleDay: null, cebolaDue: null, cebolaLate: 0, gancho: null, ganchoWhy: null, excluded: null, autoPay: true, rifa: null, salve: null, salvesDone: 0, salvesFailed: 0, sits: [], loan: null, desvio: 0, cases: [], judged: 0, war: { state: 'paz', t: 22, since: 0, truce: 0 }, kills: 0, history: [], _id: 1, _caguete: null, deb: null });
        if (s) Object.assign(this, JSON.parse(JSON.stringify(s)));
        this._seq = typeof WorldMemory !== 'undefined' ? WorldMemory.seq : 0;
        this._mDone = typeof Standing !== 'undefined' ? Standing.missionsDone || 0 : 0;
    },
};

if (typeof Economy !== 'undefined' && Economy.onDay) Economy.onDay(() => Faccao.onNewDay(window.game));
