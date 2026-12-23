// ============================================================================
// TouchNpc — INTERAGIR COM OS PEDESTRES NO CELULAR (só com os controles de toque na tela: TouchControls).
//
//   TOCAR NUM PEDESTRE       um toque rápido no jogo (sem arrastar) em cima de alguém a até PICK_RANGE m escolhe a pessoa: um CARTÃO
//                            flutua sobre a cabeça dela com o que dá para fazer com ELA — e só com ela (NPCManager.focus: o assalto,
//                            o furto e a ajuda miram nela, mesmo com outro mais perto):
//                              💬 CONVERSAR   você puxa assunto (Talk.ask) e responde pelos botões grandes (abaixo)
//                              🔫 ASSALTAR    com arma na mão (Game._tryRob)          🫳 FURTAR    discreto (Game._tryPickpocket)
//                              🤝 AJUDAR      morador da favela, desarmado (Aid)        🪙 DAR MOEDA  ao morador de rua (StreetIdle)
//                              🔇 INTIMIDAR / 💵 SUBORNAR  a testemunha que vai ligar (Witnesses)
//                              ✋ BAIXAR ARMA  no meio do assalto a ela
//                            e os personagens fixos (Seu Zé, Tia Nena…: 🗨️ FALAR — Personas). QUALQUER outro NPC (policial,
//                            traficante, atendente e cliente da loja, motorista com o carro parado, figurante, gente de evento —
//                            npc/Speakers.js) tem 💬 CONVERSAR. Ação longe demais fica apagada com a
//                            distância ("chegue mais perto"). O cartão fecha no ✕, tocando no vazio, se a pessoa some/morre/se afasta
//                            ou depois da ação.
//   👤 PESSOA (chip)         aparece quando há alguém colado em você (NEAR m) e nenhum cartão aberto: abre o cartão do mais próximo —
//                            para quem não sabe que dá para tocar no pedestre.
//   RESPOSTAS DA CONVERSA    quando alguém fala com você (Talk), as 4 respostas viram uma CRUZ de botões grandes no lugar dos botões
//                            de ação (↑ concordar · ↓ discordar · ← apreciar · → depreciar, como as setas do teclado); a barra do
//                            Talk fica só com a fala e o tempo.
// ============================================================================

class TouchNpc {
    static get PICK_RANGE() { return 14; }        // m: até onde dá para escolher alguém tocando
    static get DROP_RANGE() { return 18; }        // m: passou disso, o cartão fecha
    static get NEAR() { return 3.2; }             // m: o chip 👤 PESSOA aparece
    static get TALK_RANGE() { return 4; }         // m: para puxar assunto
    static get TAP_MS() { return 320; }           // um toque é rápido…
    static get TAP_PX() { return 14; }            // …e quase parado
    static get REPLY_ICON() { return { agree: '👍', disagree: '👎', praise: '😊', mock: '😏' }; }
    static get REPLY_COLOR() { return { agree: 'c-green', disagree: 'c-amber', praise: 'c-blue', mock: 'c-red' }; }

    constructor(game) {
        this.g = game;
        this.sel = null;                          // { kind: 'npc', n } | { kind: 'persona', id } | { kind: 'spk', S } (qualquer outro NPC: npc/Speakers.js)
        this._sig = '';
        this._acts = [];
        this._refresh = 0;
        this._talkOn = false;
        this._build();
        this._bindTap();
    }

    get active() { const t = this.g.touch; return !!(t && t.shown && !this.g.menu.isOpen); }

    _build() {
        const css = document.createElement('style');
        css.textContent = `
            #tnCard { position: fixed; z-index: 24; display: none; transform: translate(-50%, -100%); min-width: 168px; max-width: min(300px, 70vw);
                padding: 8px; border-radius: 16px; background: rgba(14,17,26,0.9); border: 1px solid rgba(255,255,255,0.18); box-shadow: 0 10px 26px rgba(0,0,0,0.45);
                font-family: var(--font); color: #fff; pointer-events: auto; touch-action: none; -webkit-user-select: none; user-select: none; }
            #tnCard.on { display: block; }
            #tnCard::after { content: ''; position: absolute; left: var(--ax, 50%); bottom: -7px; margin-left: -7px; border: 7px solid transparent; border-bottom: 0;
                border-top-color: rgba(14,17,26,0.9); }
            #tnCard .tnh { display: flex; align-items: center; gap: 8px; margin: 0 2px 6px; font-size: 13px; font-weight: 800; }
            #tnCard .tnh span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            #tnCard .tnh small { display: block; font-size: 10.5px; font-weight: 600; color: var(--gold); }
            #tnCard .tnx { width: 30px; height: 30px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.25); background: rgba(255,255,255,0.08); color: #fff; font-size: 15px; }
            #tnCard .tnl { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
            #tnCard .tna { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 52px; padding: 4px 6px; border-radius: 12px;
                border: 1.5px solid rgba(255,255,255,0.24); color: #fff; font: 800 11.5px var(--font); letter-spacing: 0.02em; text-align: center; line-height: 1.1; }
            #tnCard .tna i { font-style: normal; font-family: var(--emoji); font-size: 21px; line-height: 1; margin-bottom: 3px; }
            #tnCard .tna small { font-size: 9.5px; font-weight: 600; color: rgba(255,255,255,0.75); margin-top: 2px; }
            #tnCard .tna.on { background: linear-gradient(180deg, rgba(96,165,250,0.8), rgba(37,99,235,0.8)); }
            #tnCard .tna.off { background: rgba(255,255,255,0.06); }
            #tnCard .tna.off { filter: grayscale(0.85) brightness(0.65); }
            #tnCard .tna.down { transform: scale(0.94); filter: brightness(1.3); }
            #tnNear { position: fixed; z-index: 21; display: none; right: calc(env(safe-area-inset-right, 0px) + var(--u) * 3.35); bottom: calc(env(safe-area-inset-bottom, 0px) + var(--u) * 3.62);
                --u: clamp(44px, 11vmin, 76px); align-items: center; gap: 6px; padding: 0 12px; height: calc(var(--u) * 0.62); border-radius: 12px; font: 700 calc(var(--u) * 0.2) var(--font);
                color: #fff; background: rgba(37,99,235,0.72); border: 1.5px solid rgba(255,255,255,0.24); pointer-events: auto; touch-action: none; white-space: nowrap; }
            #tnNear.on { display: flex; }
            #tnReply { position: fixed; z-index: 46; display: none; --u: clamp(44px, 11vmin, 76px); --s: calc(var(--u) * 1.3);
                right: calc(env(safe-area-inset-right, 0px) + var(--u) * 0.35); bottom: calc(env(safe-area-inset-bottom, 0px) + var(--u) * 0.3);
                grid-template-columns: repeat(3, var(--s)); grid-template-rows: repeat(3, var(--s)); gap: calc(var(--u) * 0.08); pointer-events: none; touch-action: none; }
            #tnReply.on { display: grid; }
            #tnReply .tcb { position: static; pointer-events: auto; width: var(--s); height: var(--s); font-size: calc(var(--u) * 0.17); }
            #tnReply .tcb i { font-size: calc(var(--u) * 0.42); }
            #tnReply [data-r=agree] { grid-area: 1 / 2; } #tnReply [data-r=praise] { grid-area: 2 / 1; }
            #tnReply [data-r=mock] { grid-area: 2 / 3; } #tnReply [data-r=disagree] { grid-area: 3 / 2; }
            body.tn-talk #touchUI .tcb, body.tn-talk #tnNear, body.tn-talk #tnCard { visibility: hidden; }
            body.tn-talk #talkBar .to { display: none; }
            body.tn-talk #talkBar { bottom: auto; top: 18%; }`;
        document.head.appendChild(css);
        const el = (id, cls = '') => { const e = document.createElement('div'); e.id = id; if (cls) e.className = cls; document.body.appendChild(e); return e; };
        this.card = el('tnCard');
        this.card.innerHTML = '<div class="tnh"><span></span><button class="tnx">✕</button></div><div class="tnl"></div>';
        this.near = el('tnNear');
        this.near.innerHTML = '👤 PESSOA';
        this.reply = el('tnReply');
        this.card.addEventListener('pointerdown', (e) => {
            e.preventDefault(); e.stopPropagation();
            if (e.target.closest('.tnx')) { this.close(); return; }
            const b = e.target.closest('.tna'); if (!b) return;
            b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 140);
            this._run(this._acts[+b.dataset.i]);
        });
        this.near.addEventListener('pointerdown', (e) => {
            e.preventDefault(); e.stopPropagation();
            const S = this._nearest(TouchNpc.NEAR); if (S) this.select(this._selFor(S));
        });
        this.reply.addEventListener('pointerdown', (e) => {
            const b = e.target.closest('[data-r]'); if (!b || typeof Talk === 'undefined' || !Talk.cur) return;
            e.preventDefault(); e.stopPropagation();
            Talk.reply(this.g, b.dataset.r);
        });
    }

    // Toque rápido no canvas (o dedo que começa num botão não chega aqui): escolhe quem está embaixo do dedo — ou fecha o cartão.
    _bindTap() {
        const cv = this.g.gameEngine && this.g.gameEngine.canvas; if (!cv) return;
        const down = new Map();
        cv.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') down.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() }); });
        cv.addEventListener('pointercancel', (e) => down.delete(e.pointerId));
        cv.addEventListener('pointerup', (e) => {
            const d = down.get(e.pointerId); down.delete(e.pointerId);
            if (!d || down.size || !this.active) return;
            if (performance.now() - d.t > TouchNpc.TAP_MS || hypot(e.clientX - d.x, e.clientY - d.y) > TouchNpc.TAP_PX) return;
            this.tap(e.clientX, e.clientY);
        });
    }

    // Quem está sob o ponto (x, y) da tela — a pessoa cujo tronco projetado fica mais perto do dedo, dentro de um raio que cresce com a
    // proximidade (perto, o corpo ocupa mais tela). Devolve a escolha (também para os testes) ou null (e fecha o cartão).
    tap(x, y) {
        if (!this._can()) { this.close(); return null; }
        const best = this.pickAt(x, y);
        if (best) this.select(best); else this.close();
        return best;
    }
    // (só a busca, sem escolher)
    pickAt(x, y) {
        const P = this.g.player.position, R = TouchNpc.PICK_RANGE;
        let best = null, bd = Infinity;
        for (const S of Speakers.around(this.g, R)) {                                     // (qualquer NPC: npc/Speakers.js)
            const pos = S.pos(); if (!pos) continue;
            const d = hypot(pos.x - P.x, pos.z - P.z);
            const s = this._screen(pos, S.kind === 'driver' ? 1.3 : 1.1); if (!s) continue;
            const r = Math.max(36, Math.min(110, 900 / Math.max(2, d))), k = hypot(s.x - x, (s.y - y) * 0.6);
            if (k < r && k < bd) { bd = k; best = this._selFor(S); }
        }
        return best;
    }

    // o falante vira a escolha: o pedestre e os personagens têm cartão próprio (assaltar, furtar… / FALAR); os outros, conversar
    _selFor(S) { return S.kind === 'ped' ? { kind: 'npc', n: S.ref } : S.kind === 'persona' ? { kind: 'persona', id: S.ref } : { kind: 'spk', S }; }

    select(sel) {
        this.sel = sel;
        this.g.npcManager.focus = sel.kind === 'npc' ? sel.n : null;
        this._sig = ''; this._refresh = 0;
        this.card.classList.add('on');
        this.update(0);
    }

    close() {
        this.sel = null;
        if (this.g.npcManager) this.g.npcManager.focus = null;
        this.card.classList.remove('on');
    }

    _can() {
        const g = this.g, p = g.player;
        return this.active && g.mode === 'player' && p && p.alive && !p.rag && !g.hiding && !g.arrest && !g.death && !g.sleeping && !!g.npcManager;      // (dentro da loja: quem está lá — Speakers.around)
    }

    // A posição da pessoa (os pés) → o ponto da tela a `h` m acima do chão dali (o relevo: Relief), ou null se está atrás da câmera.
    // (como os balões — ui/Bubbles: a matriz é a da câmera do jogo, não a do último desenho, que pode ser do minimapa)
    _screen(pos, h) {
        const cam = this.g.camera && this.g.camera.camera, eng = this.g.gameEngine.engine, cv = this.g.gameEngine.canvas; if (!cam || !eng) return null;
        const w = eng.getRenderWidth(), hh = eng.getRenderHeight();
        this._vp = this._vp || new BABYLON.Matrix();
        cam.getViewMatrix().multiplyToRef(cam.getProjectionMatrix(), this._vp);
        const y = (typeof Relief !== 'undefined' ? Relief.at(pos.x, pos.z) : 0) + h;
        const v = BABYLON.Vector3.Project(new BABYLON.Vector3(pos.x, y, pos.z), BABYLON.Matrix.IdentityReadOnly, this._vp, cam.viewport.toGlobal(w, hh));
        if (v.z < 0 || v.z > 1) return null;
        const r = cv.getBoundingClientRect();
        return { x: r.left + v.x * r.width / w, y: r.top + v.y * r.height / hh };
    }

    // o falante mais perto (qualquer NPC: npc/Speakers.js), até `range` m
    _nearest(range) {
        const g = this.g, P = g.player.position;
        let best = null, bd = range;
        for (const S of Speakers.around(g, range)) { const q = S.pos(), d = q ? hypot(q.x - P.x, q.z - P.z) : Infinity; if (d < bd) { bd = d; best = S; } }
        return best;
    }

    _pos(sel) { return sel.kind === 'spk' ? sel.S.pos() : sel.kind === 'npc' ? sel.n.position : Personas.actors[sel.id] && Personas.actors[sel.id].actor.mesh.position; }
    _alive(sel) { return sel.kind === 'spk' ? sel.S.alive() : sel.kind === 'npc' ? sel.n.alive && !sel.n.rag && !sel.n.free : !!(Personas.actors && Personas.actors[sel.id]); }

    // ------------------------------------------------------------------ o que dá para fazer com a pessoa escolhida
    // [{ icon, label, sub, ok, why, run }] — `ok` falso deixa o botão apagado e `why` vira o aviso ao tocar nele.
    actions(sel = this.sel) {
        if (!sel) return [];
        const g = this.g, P = g.player.position, pos = this._pos(sel); if (!pos) return [];
        const d = hypot(pos.x - P.x, pos.z - P.z), far = (r) => `chegue mais perto (${Math.max(1, Math.round(d - r + 0.5))} m)`;
        const A = (icon, label, ok, why, run, sub = '') => ({ icon, label, sub, ok: !!ok, why, run });
        if (sel.kind === 'persona') return [A('🗨️', 'FALAR', Personas.near(g) === sel.id, far(2.4), () => Personas.interact(g))];
        if (sel.kind === 'spk') {
            const S = sel.S, can = typeof Talk !== 'undefined' && Talk.canAsk(g, S);
            return [A('💬', 'CONVERSAR', can && d <= TouchNpc.TALK_RANGE, can ? far(TouchNpc.TALK_RANGE) : S.kind === 'cop' && g.wanted.level > 0 ? 'Procurado, ele não conversa: prende' : 'Agora não dá pra puxar papo', () => Talk.ask(g, S))];
        }
        const n = sel.n, R = Config.robbery, gun = g.player.weapon !== 'none', out = [];
        if (g.holdup) return g.holdup.victim === n ? [A('✋', 'BAIXAR ARMA', true, '', () => g._cancelHoldup('Você baixou a arma — a vítima fugiu'))] : [];
        const W = typeof Witnesses !== 'undefined' && Witnesses.list.find((q) => !q.done && q.npc === n);
        if (W) {
            const ok = Witnesses.near(g) === W, run = () => Witnesses.interact(g);
            out.push(gun ? A('🔇', 'INTIMIDAR', ok, far(2.4), run, `liga em ${Math.ceil(W.t)}s`) : A('💵', 'SUBORNAR', ok, far(2.4), run, brl(Witnesses.COST[W.kind])));
        }
        if (n.beggar && !n._given && typeof StreetIdle !== 'undefined') out.push(A('🪙', 'DAR MOEDA', StreetIdle._beggarNear(g) === n, far(1.9), () => StreetIdle.interact(g), brl(5)));
        if (typeof Talk !== 'undefined' && !W) {
            const can = Talk.canAsk(g, n);
            out.push(A('💬', 'CONVERSAR', can && d <= TouchNpc.TALK_RANGE, can ? far(TouchNpc.TALK_RANGE) : 'Agora não dá pra puxar papo', () => Talk.ask(g, n)));
        }
        if (typeof Aid !== 'undefined' && !gun && !n.aided && Standing.inFavela(P.x, P.z)) out.push(A('🤝', 'AJUDAR', Aid.target(g) === n, far(2.4), () => Aid.interact(g)));
        if (!n.surrendered) out.push(A('🔫', 'ASSALTAR', gun && d < R.holdRange, gun ? far(R.holdRange) : 'Saque uma arma pra assaltar', () => g._tryRob(), gun ? '' : 'precisa de arma'));
        if (!n.surrendered && !n.pickpocketed) out.push(A('🫳', 'FURTAR', d < R.theftRange, far(R.theftRange), () => g._tryPickpocket()));
        return out;
    }

    _run(a) {
        if (!a) return;
        if (!a.ok) { if (a.why) this.g._flash(a.why); return; }
        a.run();
        this.close();
    }

    _title(sel) {
        if (sel.kind === 'persona') { const D = Personas.DEFS[sel.id], r = Personas.R(sel.id); return [r.talks ? D.name : `${D.art} ${D.role.toLowerCase()}`, D.role]; }
        if (sel.kind === 'spk') return [sel.S.label, sel.S.sub || ''];
        const n = sel.n, g = this.g;
        if (typeof Witnesses !== 'undefined' && Witnesses.list.some((q) => !q.done && q.npc === n)) return ['Testemunha', 'viu o que você fez'];
        if (n.beggar) return ['Morador de rua', ''];
        if (n.flanelinha) return ['Flanelinha', 'guarda os carros da rua'];
        if (g.holdup && g.holdup.victim === n) return ['Vítima', 'rendida'];
        const T = typeof Temper !== 'undefined' ? Temper.profile(n, g) : null;
        return ['Pedestre', T && T.hostile ? 'cara de poucos amigos' : T && T.fighter ? 'parece esquentado' : ''];
    }

    // ------------------------------------------------------------------ por quadro (Game, logo depois dos controles de toque)
    update(dt) {
        const on = this._can();
        // a cruz de respostas
        const talk = on && typeof Talk !== 'undefined' && !!Talk.cur;
        if (talk !== this._talkOn) {
            this._talkOn = talk;
            document.body.classList.toggle('tn-talk', talk);
            this.reply.classList.toggle('on', talk);
            if (talk) this.reply.innerHTML = Talk.ORDER.map((r) => `<button class="tcb ${TouchNpc.REPLY_COLOR[r]}" data-r="${r}"><i>${TouchNpc.REPLY_ICON[r]}</i>${Talk.REPLIES[r].label.toUpperCase()}</button>`).join('');
        }
        // o cartão
        const S = this.sel;
        if (S && (!on || !this._alive(S) || (() => { const p = this._pos(S), P = this.g.player.position; return !p || hypot(p.x - P.x, p.z - P.z) > TouchNpc.DROP_RANGE; })())) this.close();
        if (this.sel) this._place(dt);
        // o chip 👤 PESSOA
        if ((this._chipT = (this._chipT || 0) - dt) <= 0 || !on) { this._chipT = 0.25; this._chipNear = on && !this.sel && !talk && !this.g.holdup && !this.g.player.busy && !!this._nearest(TouchNpc.NEAR); }      // (a busca em todos os NPCs: 4× por segundo)
        const chip = on && !this.sel && !talk && this._chipNear;
        if (chip !== this._chip) { this._chip = chip; this.near.classList.toggle('on', chip); }
    }

    _place(dt) {
        if ((this._refresh -= dt) <= 0) {
            this._refresh = 0.2;
            this._acts = this.actions();
            if (!this._acts.length && !this.g.holdup) { this.close(); return; }
            const [t, s] = this._title(this.sel);
            const sig = t + s + this._acts.map((a) => a.icon + a.label + a.sub + a.ok).join('|');
            if (sig !== this._sig) {
                this._sig = sig;
                this.card.querySelector('.tnh span').innerHTML = `${t}${s ? `<small>${s}</small>` : ''}`;
                this.card.querySelector('.tnl').innerHTML = this._acts.map((a, i) => `<button class="tna ${a.ok ? 'on' : 'off'}" data-i="${i}"><i>${a.icon}</i>${a.label}${a.sub || !a.ok ? `<small>${a.ok ? a.sub : a.why}</small>` : ''}</button>`).join('');
            }
        }
        const s = this._screen(this._pos(this.sel), 2.05);
        if (!s) { this.card.style.visibility = 'hidden'; return; }
        this.card.style.visibility = '';
        const w = this.card.offsetWidth, h = this.card.offsetHeight, m = 8;
        const x = Math.max(w / 2 + m, Math.min(innerWidth - w / 2 - m, s.x)), y = Math.max(h + m, Math.min(innerHeight - m, s.y - 6));
        this.card.style.left = x + 'px'; this.card.style.top = y + 'px';
        this.card.style.setProperty('--ax', Math.max(14, Math.min(w - 14, s.x - (x - w / 2))) + 'px');
    }
}
