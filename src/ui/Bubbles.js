// ============================================================================
// Bubbles — balões de fala presos a um ponto do mundo (a cabeça de um NPC, do atendente, de quem passa na rua). DOM por cima do
// canvas, reposicionado todo quadro (projeção da câmera, antes do desenho). Somem com o tempo, longe do jogador ou fora da tela.
//   Bubbles.say(anchor, text, { ms, tone, y, key })
//     anchor: { x, z } fixo · um SpriteActor / NPC (usa .mesh.position ou .position) · ou função () => { x, z }
//     tone: 'talk' (branco) · 'shout' (amarelo, grito) · 'whisper' (cochicho, cinza) · 'hint' (dica, borda dourada) · 'angry' (vermelho)
//     key: um balão por chave (falar de novo troca o texto em vez de empilhar)
//
// NA CÂMERA DE 3ª PESSOA (o jogo de hoje), como nos jogos de mundo aberto:
//   • ACIMA DA CABEÇA DE VERDADE: o boneco 3D (Char3D) tem ~1,8 m — a ponta do rabicho fica logo acima dela (HEAD_3D), e não na altura
//     do desenho 2,5D esticado (SpriteActor.STAND_SCALE: só quando quem fala está desenhado em 2D);
//   • DO TAMANHO DA DISTÂNCIA: perto, inteiro; longe, menor (até MIN_SCALE) e mais apagado (FADE_FROM..RANGE m) — um balão gigante
//     sobre um bonequinho lá no fundo não polui a tela;
//   • SEM EMPILHAR: no máximo SHOW de uma vez (os mais perto) e, se dois se cruzam na tela, o de trás sobe acima do da frente; nunca
//     sai da borda da tela;
//   • SOME COM QUEM FALA: o NPC esmaecendo na borda do raio da vida (Char3D: o pontilhado) leva o balão junto.
// O OUVIDO DO JOGADOR: o balão só aparece se o jogador OUVIRIA aquilo dali (a distância de quem fala até ELE, não até a câmera):
//   cochicho ~4 m · conversa ~9 m · bronca ~15 m · grito ~30 m (HEAR; 'hint' é aviso do jogo: sem limite além de RANGE). Na beirada
//   do alcance (de MUFFLE do alcance em diante) só se pegam pedaços — "…tá caro… …semana…" em cinza (a fala abafada). Mais longe
//   que isso, nada: do outro lado da rua não se escuta conversa. Dentro do carro, o vidro corta o alcance (CAR_EAR).
//   Fala longe demais nem vira balão (say devolve null).
// Na câmera de cima (interiores pintados) a cabeça do personagem deitado fica para o "cima" da tela (NORTH_PER_METRE): o balão é
// empurrado nessa direção (LIFT).
// ============================================================================

const Bubbles = {
    list: [],
    MAX: 7,
    SHOW: 4,                        // balões visíveis de uma vez (os mais perto da câmera)
    RANGE: 26,                      // m do jogador: mais longe, ninguém "ouve"
    FADE_FROM: 16,                  // m: daqui até RANGE o balão vai apagando
    NEAR: 5,                        // m além do jogador (a câmera fica ~7 m atrás dele): até aqui, o balão em tamanho cheio
    MIN_SCALE: 0.62,                // o menor (lá no fundo)
    HEAD_3D: 2.0,                   // m: a ponta do rabicho sobre o boneco 3D (a cabeça fica em ~1,8 m)
    LIFT: 0.95,                     // câmera de cima: o quanto o balão sobe acima da cabeça (m para o "cima" da tela)
    LIFT_Y: 0.45,                   // desenho 2,5D em pé: o mesmo, em altura (acima da cabeça já esticada pelo SpriteActor.STAND_SCALE)
    TAIL: 9,                        // px do rabicho (a ponta dele fica no ponto acima da cabeça)
    EDGE: 8,                        // px de folga da borda da tela
    HEAR: { whisper: 4, talk: 9, angry: 15, shout: 30, hint: 26 },       // m: até onde o jogador ouve cada tom
    MUFFLE: 0.62,                   // fração do alcance a partir da qual só se pegam pedaços da fala
    CAR_EAR: 0.6,                   // dentro de um veículo fechado: o alcance × isto

    _init(scene) {
        if (this.root && this.scene === scene) return;
        this.scene = scene;
        if (!this.root) {
            const st = document.createElement('style');
            st.textContent = `
                #bubbles { position: fixed; inset: 0; pointer-events: none; z-index: 40; overflow: hidden; }
                #bubbles .bb { --bg: rgba(255,253,246,0.97); --bd: #1d140b; position: absolute; left: 0; top: 0; transform-origin: 50% 100%;
                    max-width: 210px; padding: 5px 11px 6px; border-radius: 14px; border: 1.5px solid var(--bd); background: var(--bg);
                    font: 600 12.5px var(--font, system-ui); line-height: 1.28; color: #1d140b; box-shadow: 0 2px 7px rgba(0,0,0,0.26);
                    white-space: normal; text-align: center; transition: opacity .2s; will-change: transform, opacity; }
                /* rabicho: um triângulo curto com contorno (o de baixo é o contorno, o de cima o preenchimento) */
                #bubbles .bb::before, #bubbles .bb::after { content: ''; position: absolute; left: 50%; width: 0; height: 0; border-style: solid; }
                #bubbles .bb::before { bottom: -9px; margin-left: -7px; border-width: 9px 2px 0 8px; border-color: var(--bd) transparent transparent transparent; }
                #bubbles .bb::after { bottom: -6px; margin-left: -5px; border-width: 6.5px 1.5px 0 5.5px; border-color: var(--bg) transparent transparent transparent; }
                #bubbles .bb.shout { --bg: #fde047; --bd: #3b2400; font-weight: 800; color: #2a1600; border-width: 2px; }
                #bubbles .bb.whisper { --bg: rgba(250,250,252,0.9); --bd: #6b7280; border-style: dashed; color: #4b5563; font-style: italic; font-weight: 500; }
                #bubbles .bb.hint { --bg: #1d1a12; --bd: #fbbf24; color: #fde68a; }
                #bubbles .bb.angry { --bg: #fee2e2; --bd: #7f1d1d; color: #7f1d1d; font-weight: 700; }
                #bubbles .bb.far { --bg: rgba(250,250,252,0.78); --bd: rgba(60,60,70,0.55); color: #6b7280; font-weight: 500; font-style: italic; }
                #bubbles .bb small { display: block; font-weight: 500; font-size: 10.5px; opacity: 0.7; margin-top: 1px; }
                body.mobile #bubbles .bb { max-width: 170px; font-size: 11px; padding: 4px 9px 5px; border-radius: 12px; }`;
            document.head.appendChild(st);
            this.root = document.createElement('div'); this.root.id = 'bubbles';
            document.body.appendChild(this.root);
            this._v = new BABYLON.Vector3(); this._I = BABYLON.Matrix.Identity();
        }
        if (this._obs && this._obsScene) this._obsScene.onBeforeRenderObservable.remove(this._obs);
        this._obsScene = scene;
        this._obs = scene.onBeforeRenderObservable.add(() => this._frame());
    },

    say(anchor, text, opt = {}) {
        const g = window.game; if (!g || !g.scene || !text) return null;
        this._init(g.scene);
        const { ms = 2800, tone = 'talk', y = 2.15, key = null, who = '' } = opt;
        const range = opt.range || this.HEAR[tone] || this.HEAR.talk;
        const d = this.earDist(anchor);
        if (d > range * 1.15) return null;                                  // (longe demais: o jogador não ouviu — nem cria o balão)
        let b = key ? this.list.find((q) => q.key === key) : null;
        if (!b) {
            if (this.list.length >= this.MAX) this._drop(this.list[0]);
            b = { el: document.createElement('div'), key };
            this.root.appendChild(b.el);
            this.list.push(b);
        }
        b.anchor = anchor; b.y = y; b.t0 = performance.now(); b.ms = ms; b.range = range; b.tone = tone;
        b.text = String(text); b.who = who; b.muf = null;
        this._paint(b, d > range * this.MUFFLE && tone !== 'hint');
        b.el.style.opacity = '0'; b._op = '0'; b._tf = null;
        return b;
    },
    clear() { for (const b of this.list.slice()) this._drop(b); },
    // Onde está o ouvido do jogador (no carro: o carro) e o quanto o vidro corta.
    _ear() {
        const g = window.game; if (!g || !g.player) return null;
        const car = g.mode === 'car' && g.activeCar && !g.activeCar.isBike && !(g.activeCar.spec && g.activeCar.spec.boat) ? g.activeCar : null;
        const p = car ? car.position : g.player.position;
        const room = typeof Interiors !== 'undefined' && Interiors.active;      // (sala fechada: a voz bate nas paredes e chega inteira)
        return { x: p.x, z: p.z, k: car ? this.CAR_EAR : room ? 1.8 : 1 };
    },
    // Distância de quem fala até o ouvido do jogador, já contando o vidro do carro (m "efetivos"). Sem posição: 0.
    earDist(anchor) {
        const E = this._ear(), p = E && this._pos(anchor);
        return p ? Math.hypot(p.x - E.x, p.z - E.z) / E.k : 0;
    },
    // A fala inteira ou abafada (pedaços soltos): troca o texto só quando muda.
    _paint(b, muf) {
        if (b.muf === muf) return;
        b.muf = muf;
        b.el.className = 'bb ' + (muf ? (b.tone === 'whisper' ? 'whisper far' : 'far') : b.tone);
        b.el.innerHTML = this._esc(muf ? this.muffle(b.text) : b.text) + (!muf && b.who ? `<small>${this._esc(b.who)}</small>` : '');
        b.w = 0; b.h = 0;                                   // (o tamanho é medido no primeiro quadro em que ele aparece)
    },
    // Fala ouvida de longe: sobram umas palavras (as mais longas, que se destacam), o resto vira reticências.
    muffle(text) {
        const w = String(text).split(/\s+/).filter(Boolean);
        if (w.length <= 2) return '…' + (w.length ? w[w.length - 1].replace(/[!?.,]+$/, '') : '') + '…';
        let h = 0; for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
        const out = []; let gap = false;
        w.forEach((x, i) => { const keep = x.length >= 4 && ((h >> (i % 24)) & 1); if (keep) { out.push((gap || !out.length ? '…' : '') + x.replace(/[!?.,]+$/, '')); gap = false; } else gap = true; });
        if (!out.length) out.push('…' + w[0]);
        return out.join(' ') + '…';
    },
    _drop(b) { b.el.remove(); this.list.splice(this.list.indexOf(b), 1); },
    _op(b, o) { if (b._op !== o) { b._op = o; b.el.style.opacity = o; } },          // (só escreve o estilo quando muda)
    _esc(s) { return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]); },

    // Onde está quem fala, se está desenhado em 3D e quanto dele se vê (o esmaecer do Char3D).
    _pos(a) {
        if (!a) return null;
        if (typeof a === 'function') return a();
        const act = a.mesh && a.mesh.position ? a : a.actor && a.actor.mesh ? a.actor : null;
        const C = act && typeof Char3D !== 'undefined' ? (Char3D.npcs && Char3D.npcs.get(act)) || (window.game && window.game.player && window.game.player.actor === act ? window.game.player.char3d : null) : null;
        const is3d = !!(C && C._built), k = is3d && C._alpha !== undefined ? C._alpha : 1;
        if (act) return act.mesh.isDisposed && act.mesh.isDisposed() ? null : { x: act.mesh.position.x, z: act.mesh.position.z, hidden: (act.mesh.isEnabled && !act.mesh.isEnabled()) || k < 0.3, is3d, k };
        if (a.position) return { x: a.position.x, z: a.position.z };
        return a;
    },

    _frame() {
        if (!this.list.length) return;
        const g = window.game, sc = this.scene; if (!g || !sc || !sc.activeCamera) return;
        const now = performance.now(), eng = sc.getEngine(), cam = sc.activeCamera, cv = eng.getRenderingCanvas();
        const w = eng.getRenderWidth(), h = eng.getRenderHeight(), M = sc.getTransformMatrix(), vp = cam.viewport.toGlobal(w, h);
        // (a caixa da tela é guardada e refeita só a cada 1 s ou quando a tela muda de tamanho: getBoundingClientRect em todo quadro,
        // logo depois de mexer no estilo dos balões, obrigava o navegador a refazer o layout da página a cada quadro — caro no celular)
        if (!this._rect || now - this._rectT > 1000 || this._rectW !== w || this._rectH !== h) { this._rect = cv.getBoundingClientRect(); this._rectT = now; this._rectW = w; this._rectH = h; }
        const r = this._rect, E = cam.globalPosition || cam.position;
        const P = g.player && g.player.position, EAR = this._ear(), ref = this.NEAR + (P && E ? Math.hypot(P.x - E.x, P.z - E.z) : 0), paused = (typeof Pool !== 'undefined' && Pool.active) || (typeof Truco !== 'undefined' && Truco.active);
        const U = typeof CompassCamera !== 'undefined' ? CompassCamera.NORTH_PER_METRE : 0, yaw = U && typeof CompassCamera !== 'undefined' ? CompassCamera.yaw || 0 : 0;
        const vis = this._vis || (this._vis = []);
        vis.length = 0;
        // 1) onde cada um cai na tela (e quem fica de fora)
        for (const b of this.list.slice()) {
            const age = now - b.t0;
            if (age > b.ms) { this._drop(b); continue; }
            const p = this._pos(b.anchor);
            const pd = p && P ? Math.hypot(p.x - P.x, p.z - P.z) : 0, eard = p && EAR ? Math.hypot(p.x - EAR.x, p.z - EAR.z) / EAR.k : 0, rg = b.range || this.RANGE;
            if (!p || p.hidden || pd > this.RANGE || eard > rg || paused) { this._op(b, '0'); continue; }      // (fora do ouvido: some)
            this._paint(b, b.tone !== 'hint' && eard > rg * this.MUFFLE);
            // acima da cabeça: na câmera de cima, para o "cima" da tela (onde o desenho põe a cabeça); na 3ª pessoa, em altura — a de
            // verdade no boneco 3D, a do desenho esticado no 2D
            const up = U ? (b.y * U + this.LIFT) : 0;
            // (um ponto fixo ou uma função — o atendente, o ambulante — conta como gente em 3D)
            const flat2d = !U && p.is3d === false, stand = flat2d && typeof SpriteActor !== 'undefined' ? SpriteActor.STAND_SCALE : 1;
            const hy = U ? b.y : flat2d ? b.y * stand + this.LIFT_Y : Math.min(b.y, this.HEAD_3D);
            const rl = typeof Relief !== 'undefined' ? Relief.at(p.x, p.z) : 0;      // (relevo: a cabeça na altura do chão dali)
            const wx = p.x + Math.sin(yaw) * up, wy = hy + rl, wz = p.z + Math.cos(yaw) * up;
            const v = BABYLON.Vector3.Project(this._v.set(wx, wy, wz), this._I, M, vp);
            if (v.z < 0 || v.z > 1) { this._op(b, '0'); continue; }
            const cd = E ? Math.hypot(wx - E.x, wy - E.y, wz - E.z) : ref;
            if (!b.w) { b.w = b.el.offsetWidth || 120; b.h = b.el.offsetHeight || 28; }      // (uma vez por fala: ler o tamanho força o layout)
            const s = U ? 1 : Math.max(this.MIN_SCALE, Math.min(1, ref / Math.max(0.1, cd)));
            const f0 = Math.min(this.FADE_FROM, rg * 0.7), far = Math.max(0, Math.min(1, (eard - f0) / Math.max(0.5, rg - f0)));
            const fadeIn = Math.min(1, age / 160), fadeOut = Math.min(1, (b.ms - age) / 300);
            vis.push({ b, cd, s, x: r.left + v.x * r.width / w, y: r.top + v.y * r.height / h - this.TAIL * s, op: Math.min(fadeIn, fadeOut) * (1 - far * 0.65) * (p.k === undefined ? 1 : Math.min(1, p.k * 1.4)) });
        }
        // 2) só os SHOW mais perto; os outros esperam (sem empilhar balão em cima de balão)
        vis.sort((A, B) => A.cd - B.cd);
        for (let i = this.SHOW; i < vis.length; i++) this._op(vis[i].b, '0');
        if (vis.length > this.SHOW) vis.length = this.SHOW;
        // 3) o de trás que cruza com um da frente sobe acima dele; tudo dentro da tela
        const W = r.left + r.width, ed = this.EDGE;
        for (let i = 0; i < vis.length; i++) {
            const o = vis[i], bw = o.b.w * o.s, bh = o.b.h * o.s;
            o.x = Math.max(r.left + ed + bw / 2, Math.min(W - ed - bw / 2, o.x));
            for (let j = 0; j < i; j++) {
                const q = vis[j], qw = q.b.w * q.s, qh = q.b.h * q.s;
                if (Math.abs(o.x - q.x) < (bw + qw) / 2 + 4 && o.y > q.y - qh - 4 && o.y - bh < q.y + 4) o.y = q.y - qh - 6;
            }
            o.y = Math.max(r.top + ed + bh, o.y);
            const tf = `translate(${o.x.toFixed(1)}px, ${o.y.toFixed(1)}px) translate(-50%, -100%) scale(${o.s.toFixed(3)})`;
            if (tf !== o.b._tf) { o.b._tf = tf; o.b.el.style.transform = tf; }
            this._op(o.b, o.op.toFixed(2));
        }
    },
};
