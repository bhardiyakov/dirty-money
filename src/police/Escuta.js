// ============================================================================
// Escuta — o GRAMPO e a conversa em CÓDIGO. Com a polícia investigando (e sem o chip bucha do despachante), toda ligação do celular pode
// estar sendo ouvida. Antes de falar, você escolhe:
//   • EM CÓDIGO: a frase certa usa o COMBINADO da semana (seis palavras que mudam a cada 7 dias — Organização › Rede). Certa: a ligação
//     acontece sem risco. Errada: a polícia não entende… e o seu amigo também não (a ligação se perde e a confiança cai).
//   • FALAR CLARO: a ligação acontece, com metade de chance de virar prova no inquérito.
//   • DESLIGAR.
// ============================================================================

const Escuta = Submundo.add('escuta', {
    tab: 'rede',
    fresh() { return { week: -1, book: {}, ok: 0, bad: 0 }; },
    WORDS: { dinheiro: ['pão', 'cimento', 'remédio'], polícia: ['a sogra', 'o fiscal', 'a chuva'], arma: ['guarda-chuva', 'furadeira', 'violão'], encontro: ['churrasco', 'missa', 'futebol'], casa: ['oficina', 'padaria', 'igreja'], amanhã: ['no feriado', 'depois da novela', 'no aniversário'] },
    // o que você precisa dizer: [frase com as duas ideias, quem]
    SAY: [['Leva o {0} que a {1} vem aí', 'dinheiro', 'polícia'], ['Esconde a {0}, tem {1} na rua', 'arma', 'polícia'], ['{0} marcado para {1}', 'encontro', 'amanhã'], ['O {0} está na {1}', 'dinheiro', 'casa'], ['Traz a {0} no {1}', 'arma', 'encontro'], ['A {0} vai na {1}', 'polícia', 'casa']],

    book() {
        const w = Math.floor(Economy.day / 7);
        if (this.S.week !== w) { this.S.week = w; this.S.book = {}; for (const [k, L] of Object.entries(this.WORDS)) this.S.book[k] = Submundo.pick(L.filter((x) => x !== this.S.book[k])); }
        return this.S.book;
    },
    risky(g) { return g.heat.state === HeatState.INVESTIGATION && Economy.day > Bonds.burnerUntil; },
    // Phone._contactAct: true = a conversa ficou para o painel (go() continua a ligação).
    tap(g, who, go) {
        if (!this.risky(g)) return false;
        const S = Submundo.pick(this.SAY), K = this.book(), a = S[1], b = S[2], wrong = (k) => Submundo.pick(this.WORDS[k].filter((x) => x !== K[k]));
        const line = (x, y) => `“Então… ${x}, viu? E ${y}.”`;
        const opts = [[line(K[a], K[b]), true], [line(wrong(a), K[b]), false], [line(K[a], wrong(b)), false]].sort(() => Math.random() - 0.5);
        this._c = { who, go, opts };
        this._P = this._P || new Panel('escutaBox', { width: 560, onClose: () => { this._c = null; }, onAct: (act, arg) => this.answer(window.game, act, arg) });
        Phone.toggle(false);
        this._P.show('📞 TEM UM CLIQUE NA LINHA', `Falando com <b>${Phone.CONTACTS[who].name}</b>. A polícia está investigando você.`,
            `<div class="dm-card on"><p>O que você precisa dizer: <b>${S[0].replace('{0}', a.toUpperCase()).replace('{1}', b.toUpperCase())}</b>.</p><p><small>O combinado da semana está em Organização › Rede.</small></p></div><div class="fx-opts">`
            + opts.map((o, i) => `<button class="btn fx-o" data-act="cod" data-arg="${i}"><b>${o[0]}</b></button>`).join('')
            + '<button class="btn fx-o" data-act="claro"><b>Falar claro</b><small>A ligação vale, mas metade das vezes vira prova.</small></button><button class="btn fx-o" data-act="off"><b>Desligar</b></button></div>');
        return true;
    },
    answer(g, act, arg) {
        const C = this._c; if (!C) return;
        this._c = null; this._P.close();
        if (act === 'cod') {
            if (C.opts[+arg][1]) { this.S.ok++; Submundo.flash(g, '📞 Falou em código: quem ouviu anotou uma lista de compras'); C.go(); }
            else { this.S.bad++; Phone._t(C.who, -4); Phone._msg(C.who, 'Oi? Não entendi nada. Me liga direito depois.', null, true); Submundo.flash(g, `📞 ${Phone.CONTACTS[C.who].name} não entendeu o código: a ligação se perdeu`); }
        } else if (act === 'claro') { Bonds.onCall(g, 0.5); C.go(); }
    },
    onLoad() { if (this._P) this._P.close(); },

    html(g) {
        const K = this.book();
        return `<div class="dm-card${this.risky(g) ? ' on' : ''}"><h4>📞 O combinado da semana<small>muda no dia ${(Math.floor(Economy.day / 7) + 1) * 7}</small></h4><p>Polícia investigando = linha grampeada. Fale em código e a ligação não vira prova (o chip bucha do despachante também resolve).</p><div class="mc-grid dm-grid">${Object.entries(K).map(([k, v]) => Panel.kv(k, `“${v}”`)).join('')}</div></div>`;
    },
});
