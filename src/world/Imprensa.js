// ============================================================================
// Imprensa — a LENDA e a REPÓRTER.
//   • FAMA (0..100): cada crime que vira notícia aumenta o seu nome; o tempo apaga (−1 por dia). Do que você mais faz sai o VULGO que os
//     jornais usam ("O Toupeira", "O Fujão"…). Fama abre portas (40+: amigos apresentam mais fácil; os esquemas pagam mais) e te põe na
//     lista (60+: alvo prioritário — a polícia te enxerga de mais longe, a barca passa mais).
//   • LÍGIA MOREIRA, repórter investigativa: a fama e o barulho atraem o interesse dela. Ela procura você: dê a entrevista (fama), pague
//     para esfriar (pode virar a matéria), entregue as provas contra a banda podre (a polícia vira a manchete) ou ignore (ela publica).
// ============================================================================

const Imprensa = Submundo.add('press', {
    tab: 'nome',
    fresh() { return { fame: 0, nick: null, style: {}, int: 0, trust: 0, ask: null, pub: -99, arts: 0, hist: [] }; },
    // acontecimento → [fama, estilo]
    GAIN: { heist: [10, 'joia'], robbery: [3, 'loja'], cop: [4, 'policia'], kill: [2, 'policia'], escape: [2, 'fuga'], boca: [4, 'dono'], fuga: [15, 'fuga'], cartao: [10, 'cavalheiro'], arte: [8, 'cavalheiro'], tunel: [18, 'toupeira'], carga: [5, 'loja'], baile: [3, 'dono'], rebeliao: [6, 'voz'], resgate: [6, 'voz'], morro: [8, 'dono'], samba: [5, 'dono'] },
    NICKS: { joia: 'O Joalheiro', loja: 'O Fantasma do Caixa', policia: 'O Pesadelo da PM', fuga: 'O Fujão', dono: 'O Dono da Rua', cavalheiro: 'O Cavalheiro', toupeira: 'O Toupeira', voz: 'A Voz do Pavilhão' },

    known() { return this.S.fame >= 40; },
    priority() { return this.S.fame >= 60; },
    published() { return Economy.day - this.S.pub <= 6; },
    sightMul() { return this.priority() ? 1.15 : 1; },
    payMul() { return 1 + this.S.fame / 500; },
    interest(n) { this.S.int = Submundo.clamp(this.S.int + n); },
    fameAdd(n, style = null) {
        this.S.fame = Submundo.clamp(this.S.fame + n);
        if (style) this.S.style[style] = (this.S.style[style] || 0) + n;
        const top = Object.entries(this.S.style).sort((a, b) => b[1] - a[1])[0], nick = this.S.fame >= 25 && top ? this.NICKS[top[0]] : this.S.nick;
        if (nick && nick !== this.S.nick) { this.S.nick = nick; Submundo.banner('achievement', nick.toUpperCase(), 'É assim que os jornais te chamam agora'); }
        Bonds.introNeed = this.known() ? 40 : 50;
    },
    onEvent(g, e) {
        const G = this.GAIN[e.kind]; if (!G) return;
        this.fameAdd(G[0], G[1]); this.interest(G[0] * 1.2);
        if (this.S.nick && G[0] >= 3 && Math.random() < 0.5) News.onEvent({ kind: 'lenda', day: Economy.day, hour: g.dayNight.hour, district: e.district, text: Submundo.pick([`“${this.S.nick}” ataca de novo ${News._no(e)}`, `Polícia atribui ação a “${this.S.nick}”`, `Quem é “${this.S.nick}”? O nome que ninguém diz em voz alta`]) });
    },
    onNewDay(g) {
        this.S.fame = Math.max(0, this.S.fame - 1); this.S.int = Math.max(0, this.S.int - 1); this.fameAdd(0);
        if (Cadeia.inside()) return;
        const A = this.S.ask;
        if (A && Economy.day > A.due) { this.S.ask = null; this._publish(g); return; }
        if (!A && this.S.int >= 50) {
            this.S.ask = { due: Economy.day + 2 };
            Phone._msg('reporter', this.S.arts ? 'Sou eu de novo, Lígia Moreira. Estou fechando outra matéria e o seu nome aparece em todas as páginas. Quer falar?' : 'Lígia Moreira, repórter. Estou há semanas atrás de uma história e ela termina em você. Quer me contar a sua versão antes de eu publicar?', this._acts());
        }
    },
    _acts() {
        return [{ label: 'Dar a entrevista', act: 's:jrInt' }, { label: `Pagar para esfriar (${brl(8000)})`, act: 's:jrPay' }, { label: 'Entregar provas da banda podre', act: 's:jrDos' }, { label: 'Não respondo', act: 's:jrNo' }];
    },
    phone(g, a) {
        if (!a.startsWith('jr')) return null;
        if (!this.S.ask) return 'Deixa pra outra hora.';
        const done = () => { this.S.ask = null; this.S.int = 5; };
        if (a === 'jrInt') {
            done(); this.S.trust += 10; this.fameAdd(10, Object.keys(this.S.style)[0] || 'voz'); this.S.arts++;
            if (Math.random() < 0.25) g.heat.fileEvidence('fraud');
            Submundo.news('entrevista', `Exclusivo: “${this.S.nick || 'O homem sem nome'}” fala à repórter Lígia Moreira`);
            Submundo.log(this.S.hist, '🎤 Você deu a entrevista: a cidade leu, a polícia também.');
            return 'Sem foto e sem nome. Pode perguntar.';
        }
        if (a === 'jrPay') {
            if (!Submundo.pay(g, 8000)) { Submundo.flash(g, 'Você não tem R$ 8.000'); return null; }
            done();
            if (Math.random() < 0.55) { Submundo.log(this.S.hist, '💵 Você pagou, e a matéria esfriou.'); return 'Isso fica entre nós. E entre os oito mil.'; }
            Submundo.log(this.S.hist, '💵 Ela gravou a oferta: o suborno virou a matéria.'); this._publish(g, true);
            return 'Isso fica entre nós. E entre os oito mil.';
        }
        if (a === 'jrDos') {
            if (!Corregedoria.S.proofs.length) { Submundo.flash(g, 'Você não tem prova nenhuma contra a polícia (gravador, em Organização › Justiça)'); return null; }
            done(); this.S.trust += 25; this.S.pub = Economy.day; this.S.arts++; Standing.heat = Math.max(0, Standing.heat - 40); this.fameAdd(4, 'voz');
            Submundo.news('dossie', 'Gravações mostram PMs extorquindo na madrugada; comando promete apuração');
            Submundo.log(this.S.hist, '📼 As suas gravações viraram capa: a polícia recuou do morro (pressão −40) e a corregedoria não pode mais arquivar.');
            return 'Ouve isso aqui. E tira o meu nome.';
        }
        done(); this.interest(35);
        return 'Não tenho nada a declarar.';
    },
    _publish(g, bribe = false) {
        this.S.int = 0; this.S.arts++; this.S.trust -= 5; this.fameAdd(12);
        g.heat.fileEvidence('fraud'); Standing.addHeat(20, 'a reportagem');
        Submundo.news('reportagem', bribe ? 'Repórter grava tentativa de suborno e expõe esquema' : `Reportagem especial: a rede por trás de “${this.S.nick || 'um nome sem rosto'}”`);
        Submundo.log(this.S.hist, '📰 A matéria saiu: inquérito aberto, pressão no morro, e o seu nome na boca de todo mundo.');
        Submundo.flash(g, '📰 A matéria da Lígia Moreira saiu: você é a capa');
    },
    onLoad() { this.fameAdd(0); },

    alert() { return !!this.S.ask; },
    html() {
        const S = this.S;
        return `<div class="dm-grid"><div class="dm-card"><h4>📰 ${S.nick || 'Ainda sem vulgo'}<small>fama ${Math.round(S.fame)}</small></h4>${Panel.bar(S.fame / 100, '#fbbf24')}<p>${this.priority() ? '⚠ Alvo prioritário: a polícia te enxerga de mais longe e a barca passa mais. ' : ''}${this.known() ? 'O nome abre portas: amigos apresentam com menos consideração e os esquemas pagam melhor.' : 'Cada crime que vira notícia aumenta o seu nome. Com 40 abre portas; com 60, vira alvo.'}</p></div>`
            + `<div class="dm-card${S.ask ? ' on' : ''}"><h4>🎤 Lígia Moreira<small>repórter</small></h4>${Panel.kv('Interesse em você', Math.round(S.int))}${Panel.bar(S.int / 100, '#a78bfa')}<p>${S.ask ? `Ela espera a sua resposta no celular até o dia ${S.ask.due}. Sem resposta, ela publica.` : 'Quando o interesse passa de 50, ela te procura.'}</p></div></div>${Submundo.logHtml(S.hist, '📰 Na imprensa')}`;
    },
});
