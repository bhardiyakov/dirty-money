// ============================================================================
// GunFeel — o "game feel" do tiro de quem mira (combat/Aim.js): o retorno que faz o tiro de 3ª pessoa parecer o de um FPS.
//   • FOV      mirando (botão direito / LT) o campo de visão fecha um pouco; cada tiro dá um "soco" de FOV (por arma) que volta por uma
//              mola amortecida — a câmera fica no lugar, só a lente respira (nunca briga com o analógico/mouse do jogador);
//   • MARCADOR acerto (X branco), derrubou (X vermelho maior) e crítico (X dourado) no centro do retículo, com um estalo de escala;
//   • HITSTOP  micro-pausa (poucos ms) só em abate e crítico: escala o tempo do jogo (GunFeel.scale → game.js), nunca congela timers
//              por completo e termina sozinha mesmo se o quadro demorar;
//   • ALVO     o retículo ganha a classe `lock` (borda laranja) quando há alguém na mira (Aim.target).
// Os números ficam em Config.aim.feel (e Ajustes › Efeitos de tela desliga o hitstop e o soco de FOV: settings.screenFx === false).
// Sem alocação por quadro: um estado numérico e três elementos DOM criados uma vez.
// ============================================================================

const GunFeel = {
    fov: 0,                    // soco de FOV atual (fração do campo de visão; + abre, − fecha)
    _v: 0,                     // velocidade da mola
    _aim: 0,                   // 0..1: quanto já fechou por estar mirando
    _stop: 0,                  // s restantes de hitstop
    _el: null,
    _cx: 0, _cy: 0,            // centro do retículo (px), posto por Aim._draw
    _t: 0,

    get cfg() { return (Config.aim && Config.aim.feel) || GunFeel.DEFAULT; },
    DEFAULT: { aimFov: 0.045, fovKick: 0.02, spring: 150, damping: 15, hitstop: { kill: 0.06, crit: 0.05 }, mark: 0.22 },
    _fxOn() { const g = window.game, s = g && g.menu && g.menu.settings; return !s || s.screenFx !== false; },

    // Multiplicador do FOV da câmera (camera._applyFov): mirando fecha, o soco do tiro soma.
    fovMul() { return 1 - this.cfg.aimFov * this._aim + this.fov; },

    // Multiplicador do tempo do jogo neste quadro (hitstop): 1 normal, ~0,08 durante a micro-pausa.
    scale() { return this._stop > 0 ? 0.08 : 1; },

    // Um tiro do jogador: soco de FOV (fecha — "o cano deu um coice"), proporcional ao tranco da arma.
    shot(weaponKey) {
        if (!this._fxOn()) return;
        const k = (Config.aim.kick[weaponKey] || 0.05) / 0.07;
        this._v -= this.cfg.fovKick * Math.min(2.2, k) * 14;
    },

    // A bala do jogador pegou em alguém: `kill` = derrubou, `crit` = crítico.
    hit(kill, crit) {
        this._build();
        const el = this._el, c = this.cfg;
        el.className = 'on ' + (kill ? 'kill' : crit ? 'crit' : 'hit');
        el.style.left = this._cx + 'px'; el.style.top = this._cy + 'px';
        void el.offsetWidth;                                    // (reinicia a animação do estalo)
        el.className += ' pop';
        this._t = c.mark;
        if (this._fxOn() && (kill || crit)) this._stop = Math.max(this._stop, kill ? c.hitstop.kill : c.hitstop.crit);
    },

    // Chamado por Aim._draw: onde está o retículo e se há alguém nele.
    reticle(x, y, locked, aiming) {
        this._cx = x; this._cy = y;
        if (this._el && this._t > 0) { this._el.style.left = x + 'px'; this._el.style.top = y + 'px'; }
        this._aimWant = aiming ? 1 : 0;
    },

    update(dt) {
        const c = this.cfg, w = this._aimWant === undefined ? 0 : this._aimWant;
        this._aim += (w - this._aim) * Math.min(1, dt * 9);
        // mola amortecida do soco de FOV
        this._v += (-c.spring * this.fov - c.damping * this._v) * dt;
        this.fov += this._v * dt;
        if (Math.abs(this.fov) < 1e-5 && Math.abs(this._v) < 1e-4) this.fov = this._v = 0;
        if (this._stop > 0) this._stop -= dt / 0.08;           // (o dt já vem escalado: contado em tempo real)
        if (this._t > 0) { this._t -= dt; if (this._t <= 0 && this._el) this._el.className = ''; }
    },

    _build() {
        if (this._el) return;
        const css = document.createElement('style');
        css.textContent = `
            #gunMark { position: fixed; z-index: 6; width: 0; height: 0; pointer-events: none; opacity: 0; }
            #gunMark.on { opacity: 1; }
            #gunMark::before, #gunMark::after { content: ''; position: absolute; left: -11px; top: -1.5px; width: 22px; height: 3px; border-radius: 2px;
                background: #fff; box-shadow: 0 0 0 1px rgba(0,0,0,0.6); transform: rotate(45deg); }
            #gunMark::after { transform: rotate(-45deg); }
            #gunMark.kill::before, #gunMark.kill::after { background: #ef4444; left: -15px; width: 30px; height: 4px; top: -2px; }
            #gunMark.crit::before, #gunMark.crit::after { background: #fbbf24; }
            #gunMark.pop { animation: gunMarkPop .22s ease-out; }
            @keyframes gunMarkPop { from { transform: scale(1.7); } to { transform: scale(1); } }
            #aimRet.lock { border-color: rgba(251,146,60,0.95); }`;
        document.head.appendChild(css);
        this._el = document.createElement('div');
        this._el.id = 'gunMark';
        document.body.appendChild(this._el);
    },
};
if (typeof window !== 'undefined') window.GunFeel = GunFeel;
