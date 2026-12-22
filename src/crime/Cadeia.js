// ============================================================================
// Cadeia — o PRESÍDIO JOGÁVEL. Condenado (crime/Processo.js), você cumpre a pena em turnos: manhã, tarde e noite — uma coisa por turno
// (cada turno são 8 horas de verdade: lá fora o mundo continua, os esquemas correm, o dia vira).
//   • PAVILHÃO COMUM × SEGURO: no comum vale a regra do COLETIVO (respeito, faxina, caixinha, ninguém levanta a mão para preso); no
//     seguro ficam os marcados (X9, excluído da facção): ninguém te pega, mas não há caixinha, visita boa nem túnel.
//   • RESPEITO (0..100) sobe sendo útil: faxina, caixinha, repartir o jumbo, mediar briga. Vira conceito na facção quando você sai.
//   • VISITA E JUMBO: família e amigos com consideração trazem comida, dinheiro e, os mais chegados, um celular. Sem visita você
//     depende do coletivo — que só reparte com quem tem respeito.
//   • REMIÇÃO: trabalho e estudo — três turnos tiram um dia da pena.
//   • FUGA: o túnel (noites cavando, com risco de revista), o resgate (celular, dois amigos de peso e dinheiro) e a transferência
//     (o PM amigo, ou a sorte). Fugiu: FORAGIDO — a ficha não limpa e a pena que faltava espera por você.
//   • REBELIÃO: a tensão sobe com o tempo e a revista. Liderar a pauta, mediar, ficar quieto ou aproveitar a confusão.
// Painel próprio (não fecha: é a cela). Guardado no save — recarregar volta para a cela.
// ============================================================================

const Cadeia = Submundo.add('cadeia', {
    tab: 'justica',
    fresh() { return { in: null, fug: null, passes: 0, escapes: 0, hist: [] }; },
    PER: ['Manhã', 'Tarde', 'Noite'],
    FUG_DAYS: 15, RESCUE: 30000, REVIEW: 40000,

    inside() { return !!this.S.in; },
    fugitive() { return !!this.S.fug; },

    // ------------------------------------------------------------------ entrar e sair
    enter(g, days) {
        const x9 = Processo.isX9() || (Processo.S.x9 && !Processo.S.x9.known && Math.random() < 0.3), marked = x9 || Faccao.excluded != null && Economy.day - Faccao.excluded < 14;
        this.S.in = { left: days, total: days, per: 0, pav: marked ? 'seguro' : 'comum', marked: !!marked, resp: Faccao.member() ? 45 : 25, fome: 70, saude: 100, tensao: 20, cel: !!Esquemas.active('jumbo'), caixa: -1, turnos: 0, tun: 0, risco: 0, res: null, dias: 0, evt: null, log: [] };
        this.say(marked ? 'Seu nome chegou antes de você. Te botaram direto no SEGURO.' : Faccao.member() ? 'A família já sabia: tem um colchão guardado para você no comum.' : 'O faxina da cela explica as regras: respeito, limpeza e ninguém levanta a mão para preso.');
        this._shield(2);
        g.player.invulnerable = true;
        this.render(g);
    },
    say(t) { Submundo.log(this.S.in.log, t); },
    // Preso é dispensado das obrigações da rua: os prazos da facção e dos amigos andam junto com a pena.
    _shield(n) {
        if (Faccao.salve) Faccao.salve.due += n;
        for (const s of Faccao.sits) s.due += n;
        if (Faccao.loan) Faccao.loan.due += n;
        if (Faccao.cebolaDue != null) Faccao.cebolaDue += n;
        for (const f of Bonds.list) { if (f.ask) f.ask.due += n; f.last += n; }
    },
    _leave(g) { this.S.in = null; g.player.invulnerable = false; this._P.close(); },
    _release(g) {
        const P = this.S.in, c = Math.round(P.resp / 12);
        this._leave(g); this.S.passes++;
        g.player.hp = Math.max(30, Math.round(g.player.maxHp * P.saude / 100));
        if (Faccao.status >= 1 && P.pav === 'comum') Faccao.addC(c, 'respeito no coletivo');
        Submundo.log(this.S.hist, `Cumpriu ${P.dias} dia(s) no ${P.pav}: respeito ${Math.round(P.resp)}.`);
        let extra = '';
        if (P.resp >= 60 && !Bonds.full()) { const f = Bonds.add(Submundo.pick(['receptador', 'matuto', 'olheiro', 'mecanico', 'despachante']), 45); if (f) extra = ` ${f.name}, da cela, entrou na sua rede.`; }
        Submundo.banner('escape', 'LIBERDADE', `Portão da rua. ${Faccao.status >= 1 && P.pav === 'comum' ? `Conceito +${c}.` : ''}${extra}`);
    },
    // Fugiu: longe da delegacia, procurado, a pena que faltava guardada.
    _escape(g, how, stars, text) {
        const left = this.S.in.left;
        this._leave(g); this.S.escapes++;
        this.S.fug = { left, until: Economy.day + this.FUG_DAYS };
        const p = Submundo.spot(g, 140, 220, CityGrid.landmarkSpawn('station'));
        if (p) { g.player.teleport(new BABYLON.Vector3(p.x, 0, p.z)); g.camera.snapTo(g.player.position); }
        g.heat.paroleUntil = -1e9; this._warrant(g);
        g.wanted.ensureLevel(stars, 'fuga');
        if (Faccao.status >= 1) Faccao.addC(6, 'fuga do presídio');
        Submundo.log(this.S.hist, `🏃 Fugiu: ${how}. Faltavam ${left} dia(s).`);
        Submundo.news('fuga', `Preso foge do presídio ${how}; polícia faz buscas`);
        Submundo.banner('escape', 'FORAGIDO', text);
    },
    // Foragido tem sempre mandado: gaveta, hacker e álibi não apagam (volta no dia seguinte).
    _warrant(g) { if (!g.heat.hasWarrant) g.heat.record.crimes.push({ type: 'prison_break', severity: 4, timestamp: g.heat.now() }, { type: 'prison_break', severity: 4, timestamp: g.heat.now() }); if (g.heat.state !== HeatState.WANTED) g.heat._settle(); },

    onNewDay(g) {
        if (this.S.in) { this._shield(1); return; }
        const F = this.S.fug; if (!F) return;
        if (Economy.day > F.until) { this.S.fug = null; g.heat.record.crimes = g.heat.record.crimes.filter((c) => c.type !== 'prison_break'); if (g.heat.state !== HeatState.WANTED) g.heat._settle(); Submundo.flash(g, '🏃 A polícia parou de te caçar: a fuga virou pasta velha'); return; }
        this._warrant(g);
    },
    onRespawn(g) { if (this.S.in) g.player.invulnerable = true; },
    onLoad() { if (this._P) this._P.close(); },
    update(g) {
        if (!this.S.in || !g._loadingHidden || (this._P && this._P.open) || Panel.anyOpen()) return;
        g.player.invulnerable = true;                                           // (save carregado, ou outra janela fechou: volta para a cela)
        this.render(g);
    },

    // ------------------------------------------------------------------ o que dá para fazer num turno
    ACTS: {
        faxina: { emo: '🧹', n: 'Faxina e boia', d: 'Respeito +6. O básico do proceder.', pav: 'comum', run(g, P, C) { C.resp(6); return 'Você lavou a cela e serviu a boia. Ninguém reclamou.'; } },
        trabalho: { emo: '🧵', n: 'Oficina e escola', d: 'A cada 3 turnos, um dia a menos.', night: false, run(g, P, C) {
            P.turnos++; if (P.turnos % 3) return `Costurou bola e copiou lição (${P.turnos % 3}/3 para a remição).`;
            P.left--; return 'Remição: um dia a menos na pena.';
        } },
        caixinha: { emo: '🪙', n: 'Caixinha do coletivo (R$ 300)', d: 'Respeito +8 e o coletivo reparte a boia. Uma vez por dia.', pav: 'comum', can: (g, P) => P.caixa !== P.dias && Submundo.has(g, 300), run(g, P, C) { Submundo.pay(g, 300); P.caixa = P.dias; C.resp(8); P.fome = Math.min(100, P.fome + 15); return 'Você pôs na caixinha: remédio, sabonete e passagem para as famílias.'; } },
        repartir: { emo: '🍲', n: 'Repartir a comida', d: 'Respeito +10, fome −20.', pav: 'comum', can: (g, P) => P.fome >= 50, run(g, P, C) { P.fome -= 20; C.resp(10); return 'Você repartiu. Quem não tem visita não esquece.'; } },
        mediar: { emo: '🕊️', n: 'Mediar uma ideia', d: 'Respeito +12 ou −6: pesa o respeito que você já tem.', pav: 'comum', run(g, P, C) { if (Math.random() < 0.4 + P.resp / 200) { C.resp(12); P.tensao = Math.max(0, P.tensao - 10); return 'Os dois apertaram a mão. Palavra vale mais que faca.'; } C.resp(-6); P.tensao += 6; return 'Acharam que você tomou partido.'; } },
        diretor: { emo: '🗣️', n: 'Comissão com o diretor', d: 'Precisa de respeito 60. Pode tirar um dia e baixar a tensão.', pav: 'comum', night: false, can: (g, P) => P.resp >= 60, run(g, P, C) { P.tensao = Math.max(0, P.tensao - 20); if (Math.random() < 0.5) { P.left--; return 'A comissão conseguiu: revisão de pena, um dia a menos, e banho de sol maior.'; } C.resp(4); return 'O diretor ouviu, anotou e não prometeu nada. O pavilhão viu você falando por todos.'; } },
        celular: { emo: '📱', n: 'Arrumar um celular (R$ 1.500)', d: 'Para falar com a rua. Revista leva, e pesa.', pav: 'comum', can: (g, P) => !P.cel && Submundo.has(g, 1500), run(g, P) { Submundo.pay(g, 1500); P.cel = true; return 'O aparelho veio dentro de um pão. Esconde bem.'; } },
        ligar: { emo: '☎️', n: 'Ligar para a rua', d: 'Pede uma visita com jumbo para hoje.', can: (g, P) => P.cel, run(g, P, C) { P.risco += 8; return C.visit(g, true) || 'Ninguém atendeu.'; } },
        tunel: { emo: '🕳️', n: 'Cavar o túnel', d: 'De noite, com respeito 45. Cada noite avança, e a revista fica mais perigosa.', pav: 'comum', night: true, can: (g, P) => P.resp >= 45, run(g, P, C) { P.tun += Submundo.int(18, 28); P.risco += 9; if (P.tun < 100) return `A turma cavou em silêncio (${Math.min(99, P.tun)}%). A terra sai no bolso da calça.`; C._escape(g, 'por um túnel', 2, 'Vocês saíram do outro lado do muro. A sirene tocou agora.'); return null; } },
        resgate: { emo: '🚁', n: 'Armar o resgate (R$ 30 mil)', d: 'Celular e dois amigos com 50+. Eles vêm em dois dias.', can: (g, P, C) => P.cel && !P.res && C._crew().length >= 2 && Submundo.has(g, C.RESCUE), run(g, P, C) { Submundo.pay(g, C.RESCUE); P.res = { day: P.dias + 2, crew: C._crew().slice(0, 2).map((f) => f.id) }; P.risco += 6; return `${C._crew().slice(0, 2).map((f) => f.name).join(' e ')} toparam. Dois dias.`; } },
        descanso: { emo: '🛏️', n: 'Ficar na sua', d: 'Saúde +12.', run(g, P) { P.saude = Math.min(100, P.saude + 12); return 'Você dormiu de costas para a parede.'; } },
        pavilhao: { emo: '🚪', n: 'Trocar de pavilhão', d: 'Comum ⇄ seguro. Quem pede seguro perde o respeito.', run(g, P, C) { if (P.pav === 'comum') { P.pav = 'seguro'; P.resp = 10; return 'Você pediu seguro. O corredor inteiro ouviu.'; } P.pav = 'comum'; return P.marked ? 'Você voltou para o comum com o nome sujo. Todo mundo parou de falar.' : 'O comum te recebeu desconfiado.'; } },
    },
    resp(n) { const P = this.S.in; P.resp = Submundo.clamp(P.resp + n); },
    _crew() { return Bonds.list.filter((f) => f.aff >= 50 && !f.x9).sort((a, b) => b.aff - a.aff); },
    can(g, id) { const P = this.S.in, A = this.ACTS[id]; return !P.evt && (!A.pav || A.pav === P.pav) && (A.night == null || A.night === (P.per === 2)) && (!A.can || A.can(g, P, this)); },

    turn(g, id) {
        const P = this.S.in; if (!P || !this.can(g, id)) return;
        const t = this.ACTS[id].run(g, P, this);
        if (!this.S.in) return;                                                 // (fugiu)
        if (t) this.say(t);
        this._advance(g);
    },
    // Deixar o dia passar: descansa até de noite ou até acontecer alguma coisa.
    rest(g) { do this.turn(g, 'descanso'); while (this.S.in && !this.S.in.evt && this.S.in.per > 0); },
    _advance(g) {
        const P = this.S.in;
        g.dayNight.skip(8);
        if (++P.per >= 3) { P.per = 0; this._night(g); }
        if (this.S.in && this.S.in.left <= 0 && !this.S.in.evt) this._release(g);
    },
    // O dia da cadeia acabou: fome, saúde, o resgate, e o que o pavilhão reservou.
    _night(g) {
        const P = this.S.in;
        P.dias++; P.left--;
        P.tensao = Submundo.clamp(P.tensao + Submundo.int(2, 9));
        P.fome = Submundo.clamp(P.fome - 30 + (P.pav === 'seguro' ? 14 : P.resp >= 40 ? 18 : 6));
        if (P.fome < 20) P.saude -= 15;
        if (P.saude <= 0) { P.saude = 45; P.left += 1; this.resp(-8); this.say('Você apagou de fraqueza: enfermaria, um dia a mais.'); }
        if (P.res && P.dias >= P.res.day) { this._rescue(g); if (!this.S.in) return; }
        if (P.left <= 0) return;
        const r = Math.random();
        if (P.marked && P.pav === 'comum' && r < 0.6) { P.evt = { k: 'acerto' }; return; }
        if (P.tensao >= 60 && r < P.tensao / 180) { P.evt = { k: 'rebeliao' }; return; }
        if (r < 0.2 + P.risco / 150) { this._search(); return; }
        if (r < 0.4 && P.pav === 'comum') { P.evt = { k: 'briga' }; return; }
        if (r < 0.5 && P.left >= 3) { P.evt = { k: 'transf' }; return; }
        if (P.dias % 3 === 0 || r > 0.8) this.say(this.visit(g) || 'Dia de visita. Ninguém veio te ver.');
    },
    // A revista ("o choque"): acha o celular, o túnel e o plano.
    _search() {
        const P = this.S.in, found = [];
        P.tensao = Submundo.clamp(P.tensao + 15);
        if (P.cel && Math.random() < 0.5) { P.cel = false; found.push('o celular'); }
        if (P.tun > 0 && Math.random() < 0.2 + P.risco / 200) { P.tun = 0; P.left += 2; found.push('o túnel (+2 dias)'); }
        P.risco = Math.max(0, P.risco - 12);
        this.say(found.length ? `🚨 Revista às cinco da manhã: acharam ${found.join(' e ')}.` : '🚨 Revista às cinco da manhã. Reviraram tudo e não acharam nada seu.');
    },
    // Quem vem: a família e os amigos com consideração. `called`: você ligou pedindo.
    visit(g, called = false) {
        const P = this.S.in, fam = Familia.visitor(), am = Bonds.list.filter((f) => f.aff >= (called ? 25 : 35) && !f.x9), who = fam && Math.random() < 0.6 ? fam : am.length ? Submundo.pick(am) : fam;
        if (!who || P.pav === 'seguro' && who !== fam) return null;
        const v = Submundo.money(200, 900, 50);
        P.fome = Math.min(100, P.fome + 45); P.saude = Math.min(100, P.saude + 10); g.inventory.addCash(v);
        let t = `🧺 Visita: ${who.name} trouxe o jumbo — comida, cigarro e ${brl(v)}.`;
        if (who.arch) { Bonds._aff(who, 2); if (who.aff >= 60 && !P.cel && Math.random() < 0.4) { P.cel = true; P.risco += 4; t += ' E um celular no fundo da marmita.'; } }
        return t;
    },
    _rescue(g) {
        const P = this.S.in, F = P.res.crew.map((id) => Bonds.get(id)).filter(Boolean); P.res = null;
        const p = F.length < 2 ? 0 : 0.3 + (F[0].aff + F[1].aff) / 500 + (F.some((f) => ['mecanico', 'matuto', 'pm'].includes(f.arch)) ? 0.12 : 0) + (Golpes.member('motorista') ? 0.12 : 0);
        if (Math.random() < p) { this._escape(g, 'em um resgate armado', 4, `${F.map((f) => f.name).join(' e ')} derrubaram o portão. Corre!`); return; }
        for (const f of F) Bonds._aff(f, -15);
        P.left += 4; P.tensao += 15;
        this.say(F.length < 2 ? 'O resgate não veio: alguém da equipe saiu da sua rede.' : `O resgate deu errado: tiroteio no portão, ${F.map((f) => f.name).join(' e ')} recuaram. +4 dias.`);
    },

    // ------------------------------------------------------------------ os acontecimentos (interrompem o dia; a resposta não gasta turno)
    EVTS: {
        briga: { t: '🥊 Estouraram uma discussão por causa de um colchão. O pavilhão olha para você.', o: [
            ['Separar os dois no papo', (g, P, C) => { if (Math.random() < 0.45 + P.resp / 220) { C.resp(10); return 'Você separou. “Preso não bate em preso.”'; } P.saude -= 15; C.resp(3); return 'Sobrou um soco para você. Mas te viram tentar.'; }],
            ['Escolher um lado', (g, P, C) => { if (Math.random() < 0.5) { C.resp(6); return 'O seu lado estava certo. Desta vez.'; } C.resp(-10); P.tensao += 10; return 'O outro era afilhado de alguém. Ficou um clima.'; }],
            ['Não ver nada', (g, P, C) => { C.resp(-4); return 'Você virou para a parede. Notaram.'; }]] },
        transf: { t: '🚐 Te chamaram às quatro da manhã: transferência para outra unidade, de camburão, por estrada vazia.', o: [
            ['Ir quieto', () => 'Curva atrás de curva, algemado. Mesma cela, outro cheiro.'],
            ['Tentar escapar na parada', (g, P, C) => { const pm = Bonds.best('pm'), ok = pm && pm.aff >= 40; if (ok) Bonds._aff(pm, -25); if (Math.random() < (ok ? 0.7 : 0.25)) { C._escape(g, 'durante uma transferência', 3, ok ? `${pm.name} esqueceu de travar a porta. Corre!` : 'A porta não travou. Você nem pensou.'); return null; } P.left += 3; P.saude -= 20; return 'Te pegaram a dez passos do camburão. +3 dias.'; }]] },
        acerto: { t: '🔪 No banho, a conversa parou. Três homens fecharam a saída: “Então é tu o cagueta?”', o: [
            ['Encarar', (g, P, C) => { if (Math.random() < 0.3) { C.resp(15); return 'Você não baixou o olho. Um deles riu: “Tem peito.” Deixaram passar.'; } P.saude -= 60; return 'Te deixaram no chão do banheiro.'; }],
            ['Gritar o carcereiro e pedir seguro', (g, P) => { P.pav = 'seguro'; P.resp = 5; P.saude -= 15; return 'O carcereiro veio devagar, mas veio. Você está no seguro.'; }],
            ['Pagar o acerto (R$ 5.000)', (g, P) => { if (!Submundo.pay(g, 5000)) { P.saude -= 50; return 'Você não tinha o dinheiro. Eles tinham tempo.'; } P.marked = false; return 'O dinheiro passou de mão em mão. Seu nome foi “conversado”.'; }]] },
        rebeliao: { t: '🔥 REBELIÃO. Colchões queimando, faixa na janela, o choque do lado de fora. O pavilhão quer uma voz.', o: [
            ['Assumir a frente e ler a pauta', (g, P, C) => { P.tensao = 10; if (Math.random() < 0.25 + P.resp / 140) { C.resp(25); P.left -= 1; if (Faccao.status >= 1) Faccao.addC(8, 'liderou a pauta na rebelião'); Submundo.news('rebeliao', 'Rebelião termina com acordo: comissão de presos negocia visita e comida'); return 'A imprensa leu a pauta ao vivo. Visita, comida e revisão de pena: levaram a sério.'; } P.left += 4; P.saude -= 30; C.resp(12); Submundo.news('rebeliao', 'Choque invade presídio e encerra rebelião'); return 'O choque entrou antes do acordo. Te marcaram como cabeça: +4 dias.'; }],
            ['Mediar com o diretor', (g, P, C) => { P.tensao = 15; if (Math.random() < 0.35 + P.resp / 160) { P.left -= 2; C.resp(8); return 'Você levou e trouxe recado até o amanhecer. Ninguém morreu. −2 dias.'; } C.resp(-8); return 'Os dois lados acharam que você era do outro.'; }],
            ['Ficar no fundo da cela', (g, P, C) => { P.tensao = 25; C.resp(-6); P.saude -= 8; return 'Fumaça e grito até de manhã. Você só respirou pelo pano molhado.'; }],
            ['Fugir na confusão', (g, P, C) => { if (Math.random() < 0.3) { C._escape(g, 'durante uma rebelião', 3, 'O muro estava sem ninguém. Você pulou.'); return null; } P.tensao = 20; P.left += 3; P.saude -= 25; return 'O muro tinha gente, sim. +3 dias.'; }]] },
    },
    answer(g, i) {
        const P = this.S.in, E = P && P.evt && this.EVTS[P.evt.k]; if (!E || !E.o[i]) return;
        P.evt = null;
        const t = E.o[i][1](g, P, this);
        if (!this.S.in) return;
        if (t) this.say(t);
        if (P.left <= 0) this._release(g);
    },

    // ------------------------------------------------------------------ lá fora: o foragido se acerta com a Justiça
    act(g, a) {
        if (a !== 'rever' || !this.S.fug) return null;
        const f = Bonds.best('advogado');
        if (!f || f.aff < 50) return 'Precisa de um advogado amigo com 50 de consideração.';
        if (!Submundo.pay(g, this.REVIEW, true)) return `A revisão custa ${brl(this.REVIEW)} em dinheiro limpo.`;
        Bonds._aff(f, -20); this.S.fug = null; g.heat.record.clear(); if (g.heat.state !== HeatState.WANTED) g.heat._settle();
        Submundo.log(this.S.hist, `⚖️ ${f.name} conseguiu a revisão: você não é mais foragido.`);
        return `${f.name} apresentou você ao juiz de manhã e te levou para casa à tarde. Ficha limpa.`;
    },

    // ------------------------------------------------------------------ telas
    panel() { return this._P || (this._P = new Panel('cadeiaBox', { width: 820, closable: false, onAct: (a, arg) => { const g = window.game; if (a === 'turn') this.turn(g, arg); else if (a === 'dia') this.rest(g); else if (a === 'salvar') { this._P.msg(SaveGame.write(g) ? 'Jogo salvo.' : 'Não deu para salvar.'); return; } else if (a === 'evt') this.answer(g, +arg); if (this.S.in) this.render(g); } })); },
    render(g) {
        const P = this.S.in, B = Panel.btn, E = P.evt && this.EVTS[P.evt.k];
        const bars = `<div class="dm-grid"><div class="dm-card">${Panel.kv('Respeito', Math.round(P.resp))}${Panel.bar(P.resp / 100, '#fbbf24')}${Panel.kv('Comida', Math.round(P.fome))}${Panel.bar(P.fome / 100, '#fb923c')}${Panel.kv('Saúde', Math.round(P.saude))}${Panel.bar(P.saude / 100, '#22c55e')}</div>`
            + `<div class="dm-card">${Panel.kv('Pavilhão', P.pav === 'comum' ? 'comum' : 'seguro')}${Panel.kv('Tensão', Math.round(P.tensao))}${Panel.bar(P.tensao / 100, '#ef4444')}${Panel.kv('Dinheiro', brl(g.inventory.cash + g.inventory.clean))}${Panel.kv('Na mão', [P.cel ? '📱' : '', P.tun ? `🕳️ ${P.tun}%` : '', P.res ? `🚁 em ${P.res.day - P.dias} dia(s)` : ''].filter(Boolean).join(' · ') || 'nada')}</div></div>`;
        const body = E ? `<div class="dm-card on"><h4>${E.t}</h4></div><div class="fx-opts">${E.o.map((o, i) => `<button class="btn fx-o" data-act="evt" data-arg="${i}"><b>${o[0]}</b></button>`).join('')}</div>`
            : `<div class="dm-grid">${Object.entries(this.ACTS).filter(([, A]) => (!A.pav || A.pav === P.pav) && (A.night == null || A.night === (P.per === 2))).map(([id, A]) => `<button class="btn fx-o" data-act="turn" data-arg="${id}"${this.can(g, id) ? '' : ' disabled'}><b>${A.emo} ${A.n}</b><small>${A.d}</small></button>`).join('')}</div><div class="dm-btns">${B('dia', '⏩ Deixar o dia passar')}${B('salvar', '💾 Salvar')}</div>`;
        this.panel().show('🔒 PRESÍDIO', `Dia ${P.dias + 1} · <b>${this.PER[P.per]}</b> · faltam <b>${P.left}</b> dia(s)`, `${P.log.length ? `<div class="dm-card"><p>${P.log.slice(-2).map((x) => x.t).join('<br>')}</p></div>` : ''}${body}${bars}`);
    },
    alert() { return this.fugitive(); },
    html(g) {
        const S = this.S, F = S.fug;
        return `<div class="dm-grid">${F ? `<div class="dm-card bad"><h4>🏃 Foragido<small>até o dia ${F.until}</small></h4><p>Faltavam ${F.left} dia(s) de pena: se te pegarem, eles voltam na conta. Mandado aberto todo dia, e apagar a ficha não resolve.</p><div class="dm-btns">${Submundo.btn('cadeia', 'rever', `Revisão judicial (${brl(this.REVIEW)} limpo, advogado 50)`, { on: Submundo.has(g, this.REVIEW, true) })}</div></div>` : ''}`
            + `<div class="dm-card"><h4>🔒 Cadeia<small>${S.passes} pena(s) cumprida(s) · ${S.escapes} fuga(s)</small></h4><p>Lá dentro: respeito vale mais que dinheiro. Faça amigos aqui fora — são eles que levam o jumbo, e o resgate.</p></div></div>${Submundo.logHtml(S.hist, '🔒 Passagens')}`;
    },
});
