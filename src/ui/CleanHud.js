// ============================================================================
// CleanHud — TELA LIMPA: o mínimo por cima do jogo (Ajustes › Tela limpa; ligada por padrão, `?hud=cheio` desliga para testes).
//
// FICA:    a vida e o fôlego (barras finas), o minimapa, o procurado, a arma na mão, o dinheiro quando muda, a UMA linha do que fazer
//          agora (Objective — sem o título da missão; sem destino nem missão, nada) e a tecla de agir (Game._showPrompt — só a tecla e o
//          verbo, sem a explicação embaixo; o rótulo de lugar sem tecla — "SEU ESCONDERIJO" — sai).
// SAI:     as faixas grandes no meio (MISSÃO CUMPRIDA, META BATIDA…: o som fica), a pílula de XP, o cartão do veículo ao entrar, o
//          cartão do tutorial (o passo vai na linha do objetivo), as dicas de primeira vez (Hints), os desafios do dia, a fila de
//          metas, o nome do bairro ao chegar e o selo do celular sem mensagem nova.
// AVISOS:  a mensagem curta (Hud.toast) só aparece como RESPOSTA a algo que o jogador acabou de fazer (tecla, toque, botão do
//          controle nos últimos REPLY_MS) — "Sem dinheiro", "Pegou: AK-47". O que o mundo avisa sozinho (modo econômico, fogos no
//          morro, marcado no mapa…) e o óbvio da animação ("Roubando o carro…", "Carro roubado! (F pra sair)") não.
// ============================================================================

const CleanHud = {
    REPLY_MS: 3000,
    // ditas mesmo depois de uma ação, mas óbvias pelo que acontece na tela
    ROUTINE: /\(F pra sair\)|^(Entrando no carro|Roubando o carro|Quebrando o vidro|Arrombando a fechadura)|Marcado no mapa/i,
    _act: -1e9,
    _built: false,

    get on() {
        if (typeof location !== 'undefined' && /[?&]hud=cheio\b/.test(location.search)) return false;
        const g = typeof window !== 'undefined' && window.game, s = g && g.menu && g.menu.settings;
        return !s || s.cleanHud !== false;
    },

    // Liga/desliga pelo Ajuste (PauseMenu.applySettings) — a classe no <body> esconde o que sai.
    apply() {
        this._build();
        if (document.body) document.body.classList.toggle('hud-min', this.on);
    },

    // O jogador acabou de agir: a mensagem que vier logo depois é resposta a ele.
    acted() { this._act = performance.now(); },
    // Hud.update, todo quadro: o controle (Xbox) não passa pelos eventos do navegador — uma tecla que baixou neste quadro conta.
    poll(input) {
        if (!input || !input.justPressed) return;
        for (const k in input.justPressed) { if (input.justPressed[k]) { this.acted(); return; } }
    },

    // A mensagem curta pode ir para a tela?
    allowToast(msg) {
        if (!this.on) return true;
        if (this.ROUTINE.test(msg)) return false;
        return performance.now() - this._act < this.REPLY_MS;
    },

    // O texto do objetivo sem o título na frente ("Primeiros passos: Fale com a Dona Rosa" → "Fale com a Dona Rosa").
    bare(text) { return this.on ? String(text || '').replace(/^[^:]{2,28}:\s+/, '') : text; },

    _build() {
        if (this._built || typeof document === 'undefined' || !document.head) return;
        this._built = true;
        const st = document.createElement('style');
        st.textContent = `
            body.hud-min #jBanner, body.hud-min #jXp, body.hud-min #vehPop, body.hud-min #tutCard, body.hud-min #hintCard,
            body.hud-min #dailyBox, body.hud-min #goalBox, body.hud-min #arrive { display: none !important; }
            body.hud-min #jBanner[data-keep="1"] { display: block !important; top: 12%; }
            body.hud-min #jBanner[data-keep="1"] .t { font-size: clamp(22px, 3.4vw, 40px); padding: 2px 24px 4px; }
            body.hud-min #jBanner[data-keep="1"] .k { font-size: 11px; } body.hud-min #jBanner[data-keep="1"] .s { font-size: 13px; margin-top: 4px; }
            body.hud-min #phoneBadge:not(:has(b)) { display: none !important; }
            body.hud-min #prompt small { display: none !important; }
            body.hud-min #prompt { padding: 6px 14px !important; font-size: 14px !important; }
            body.hud-min #toast { font-size: 13px; padding: 6px 14px; max-width: min(460px, 60vw); }
            body.hud-min #objChip .ot b { display: none; }`;
        document.head.appendChild(st);
        const mark = (e) => { if (e.isTrusted) this.acted(); };
        window.addEventListener('keydown', mark, true);
        window.addEventListener('pointerdown', mark, true);
    },
};
