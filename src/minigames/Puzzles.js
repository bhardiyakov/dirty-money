// ============================================================================
// Puzzles — desafios de RACIOCÍNIO dentro do crime (o resto dos mini-jogos é reflexo: a fechadura do carro, o soco). Feitos a partir de
// "Fundamentals of Puzzle and Casual Game Design" (Ernest Adams) e dos OITO PASSOS de Scott Kim que o livro resume:
//   1. INSPIRAÇÃO no próprio tema: o arrombador ouvindo o segredo do cofre; o eletricista desviando a energia da caixa de força.
//   2. SIMPLIFICAR: dígitos sem repetição; peças de fio iguais numa grade; um clique = um giro. Nada de destreza nem de pressa.
//   4. REGRAS: tabuleiro, peças, jogadas e condição de vitória curtas o bastante para caber numa linha da tela.
//   5. CONSTRUIR (gerado, mas SEMPRE solúvel): o circuito nasce da solução (árvore geradora a partir do painel) e só depois é
//      embaralhado; o segredo do cofre é sorteado e as pistas são exatas.
//   7. SEQUÊNCIA EM DENTE DE SERRA: cada vitória sobe um degrau e, a cada 4, vem um mais fácil para respirar (Puzzles.saw).
//   • VITÓRIA PELO ESTADO, não pelo caminho: o cofre abre com o segredo certo; o circuito vale quando TUDO está energizado, por
//     qualquer combinação de giros (o livro: "check the victory condition, not the way she achieved it").
//   • O COMPUTADOR AJUDA: o circuito acende na hora o que já tem energia; o cofre guarda as tentativas e as pistas e deixa marcar os
//     dígitos descartados (bloco de notas); o circuito tem DESFAZER ilimitado.
//   • DICAS sem travar o jogador (casual: "don't let the player get completely stuck"): estetoscópio no cofre, uma peça certa no
//     circuito — custam uma estrela, nunca a vitória.
//   • ESTRELAS por eficiência (★ a ★★★, como Angry Birds): vencer é fácil de alcançar; vencer BEM pede o "aha!".
//   • FIM COM RECOMPENSA: faixa, fanfarra e XP pelas estrelas.
// Contrato igual ao da fechadura (ui/Lockpick.js): Puzzles.start('safe' | 'wires', { difficulty, onEnd(res, info) }), res = 'ok' |
// 'alarm' | 'cancel'. Esgotar as tentativas do cofre ou os giros do circuito = 'alarm' (quem chamou decide o castigo).
// Onde: o cofre de casas e lojas arrombadas (crime/StoreBurglary.js) e as caixas de força do Grande Assalto e da sede do banco.
// Recordes por tipo no save (`puzzles`) e no Menu › STATUS.
// ============================================================================

const Puzzles = {
    active: null, stats: { safe: { n: 0, stars: 0, best: 0, fails: 0 }, wires: { n: 0, stars: 0, best: 0, fails: 0 } },
    NAMES: { safe: 'Cofre', wires: 'Caixa de força' },
    _panel: null, _css: false,

    // Degrau da sequência em dente de serra: sobe a cada vitória e cai a cada 4 (o "respiro").
    saw(kind) { const n = this.stats[kind].n; return [0, 0.15, 0.3, -0.2][n % 4] + Math.min(0.3, Math.floor(n / 4) * 0.06); },

    start(kind, { difficulty = 1, onEnd = null } = {}) {
        if (this.active) return false;
        const d = Math.max(0.6, Math.min(1.8, difficulty + this.saw(kind)));
        this.active = kind === 'safe' ? this._safeNew(d) : this._wiresNew(d);
        this.active.kind = kind; this.active.onEnd = onEnd; this.active.hint = false; this.active.d = d;
        this._open();
        return true;
    },
    _end(res) {
        const P = this.active;
        if (!P) return;
        this.active = null;
        if (this._panel) this._panel.close();
        const S = this.stats[P.kind];
        let stars = 0;
        if (res === 'ok') {
            stars = P.kind === 'safe' ? this._safeStars(P) : this._wiresStars(P);
            S.n++; S.stars += stars; S.best = Math.max(S.best, stars);
            const g = window.game, xp = Math.round(15 * stars * (1 + P.d));
            if (g && g.skills) g.skills.addXp(xp);
            if (typeof Juice !== 'undefined') Juice.banner('puzzle', `${P.kind === 'safe' ? 'Cofre aberto' : 'Circuito desviado'} ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`, `+${xp} XP${stars < 3 ? (P.kind === 'safe' ? ' · ★★★: acerte com menos tentativas, sem dica' : ` · ★★★: no máximo ${P.par} giros, sem dica`) : ' · trabalho limpo'}`);
        } else if (res === 'alarm') S.fails++;
        if (P.onEnd) P.onEnd(res, { stars });
    },

    // ================================================================== COFRE — ouvir o segredo (dedução: ● certo no lugar · ○ certo fora)
    _safeNew(d) {
        const D = d < 0.9 ? 3 : d < 1.4 ? 4 : 5, pool = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
        for (let i = 9; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
        const tries = Math.max(6, Math.min(10, Math.round(10.5 - 2 * (d - 0.8)))) + (D === 5 ? 1 : 0);
        return { code: pool.slice(0, D), D, tries, log: [], cur: [], notes: {} };
    },
    score(code, guess) {
        let hit = 0, near = 0;
        guess.forEach((x, i) => { if (code[i] === x) hit++; else if (code.includes(x)) near++; });
        return { hit, near };
    },
    safeGuess(guess) {
        const P = this.active;
        if (!P || P.kind !== 'safe' || guess.length !== P.D || new Set(guess).size !== P.D) return null;
        const r = this.score(P.code, guess);
        P.log.push({ g: guess.slice(), ...r });
        P.cur = [];
        AudioFX.blip(r.hit === P.D ? 1320 : 380 + 120 * r.hit, 0.06, 0.12);
        if (r.hit === P.D) { this._render(); setTimeout(() => this._end('ok'), 650); return r; }
        if (P.log.length >= P.tries) { this._render(); setTimeout(() => this._end('alarm'), 900); return r; }
        this._render();
        return r;
    },
    _safeHint() {
        const P = this.active;
        if (P.hint || P.log.length + 2 >= P.tries) return;
        P.hint = true; P.tries -= 2;                                     // (o estetoscópio custa duas tentativas)
        const i = Math.floor(Math.random() * P.D);
        P.reveal = { i, v: P.code[i] };
        AudioFX.blip(700, 0.12, 0.1);
    },
    _safeStars(P) { const n = P.log.length; return P.hint ? (n <= P.tries * 0.8 ? 2 : 1) : n <= Math.ceil(P.tries * 0.5) ? 3 : n <= Math.ceil(P.tries * 0.8) ? 2 : 1; },
    _safeHtml(P) {
        const slots = Array.from({ length: P.D }, (_, i) => `<span class="pz-slot${P.reveal && P.reveal.i === i ? ' rv' : ''}">${P.cur[i] != null ? P.cur[i] : P.reveal && P.reveal.i === i ? `<small>${P.reveal.v}</small>` : ''}</span>`).join('');
        const log = P.log.map((e, k) => `<div class="pz-row"><em>${k + 1}</em>${e.g.map((x) => `<b>${x}</b>`).join('')}<span class="pz-fb">${'<i class="h"></i>'.repeat(e.hit)}${'<i class="n"></i>'.repeat(e.near)}${'<i></i>'.repeat(P.D - e.hit - e.near)}</span></div>`).join('')
            || '<div class="pz-empty">Gire o segredo: ● dígito certo no lugar certo · ○ dígito certo no lugar errado</div>';
        const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((k) => `<button class="pz-k n${P.notes[k] || 0}" data-act="dig" data-arg="${k}"${P.cur.includes(k) ? ' disabled' : ''}>${k}</button>`).join('');
        return `<div class="pz-safe"><div class="pz-dial">${slots}</div><div class="pz-left">Tentativas: <b>${P.log.length}/${P.tries}</b> · segredo de ${P.D} dígitos diferentes</div>`
            + `<div class="pz-log">${log}</div><div class="pz-pad">${keys}<button class="pz-k" data-act="del">⌫</button><button class="pz-k ok" data-act="try"${P.cur.length === P.D ? '' : ' disabled'}>✔</button></div>`
            + `<div class="pz-tools"><label class="pz-note"><input type="checkbox" data-act="notes"${P.noteMode ? ' checked' : ''}> bloco de notas (toque num dígito para marcar ✗ / ✓)</label>`
            + `${Panel.btn('hint', '🩺 Estetoscópio (−2 tentativas, até ★★)', { on: !P.hint && P.log.length + 2 < P.tries })}${Panel.btn('quit', 'Desistir')}</div></div>`;
    },

    // ================================================================== CAIXA DE FORÇA — religar o circuito (girar as peças de fio)
    // Bits das pontas: N=1 L=2 S=4 O=8. Girar no sentido horário: N→L→S→O.
    _rot(m) { return ((m << 1) | (m >> 3)) & 15; },
    _wiresNew(d) {
        const W = d < 0.9 ? 4 : d < 1.3 ? 5 : 6, H = W - (d < 1.1 ? 0 : 1), N = W * H, sx = 0, sy = Math.floor(H / 2);
        const sol = new Array(N).fill(0), seen = new Array(N).fill(false), front = [];
        const id = (x, y) => y * W + x, DIRS = [[0, -1, 1, 4], [1, 0, 2, 8], [0, 1, 4, 1], [-1, 0, 8, 2]];
        const push = (x, y) => { for (const [dx, dy, a, b] of DIRS) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[id(nx, ny)]) front.push([x, y, nx, ny, a, b]); } };
        seen[id(sx, sy)] = true; push(sx, sy);
        while (front.length) {                                                // árvore geradora aleatória (Prim): sempre solúvel
            const [x, y, nx, ny, a, b] = front.splice(Math.floor(Math.random() * front.length), 1)[0];
            if (seen[id(nx, ny)]) continue;
            sol[id(x, y)] |= a; sol[id(nx, ny)] |= b; seen[id(nx, ny)] = true; push(nx, ny);
        }
        // embaralha (o painel não gira) e calcula o "par": o menor nº de giros horários até a solução, peça por peça
        const cur = sol.slice();
        let par = 0;
        for (let i = 0; i < N; i++) {
            if (i === id(sx, sy)) continue;
            const r = Math.floor(Math.random() * 4);
            for (let k = 0; k < r; k++) cur[i] = this._rot(cur[i]);
            let m = cur[i], k = 0; while (m !== sol[i] && k < 4) { m = this._rot(m); k++; }
            par += k;
        }
        if (par < Math.ceil(N * 0.35)) return this._wiresNew(d);           // (embaralhou pouco: sorteia de novo)
        return { W, H, sx, sy, sol, cur, par, moves: 0, limit: par * 2 + 6 + W, undo: [], cx: 1, cy: sy, lock: {} };
    },
    _powered(P) {
        const { W, H, cur } = P, on = new Array(W * H).fill(false), st = [P.sy * W + P.sx];
        on[st[0]] = true;
        while (st.length) {
            const i = st.pop(), x = i % W, y = (i / W) | 0, m = cur[i];
            for (const [dx, dy, a, b] of [[0, -1, 1, 4], [1, 0, 2, 8], [0, 1, 4, 1], [-1, 0, 8, 2]]) {
                const nx = x + dx, ny = y + dy, j = ny * W + nx;
                if ((m & a) && nx >= 0 && ny >= 0 && nx < W && ny < H && !on[j] && (cur[j] & b)) { on[j] = true; st.push(j); }
            }
        }
        return on;
    },
    // Vitória pelo ESTADO: todas as peças energizadas e nenhuma ponta solta (qualquer combinação que feche o circuito vale).
    wiresSolved(P = this.active) {
        const on = this._powered(P), { W, H, cur } = P;
        for (let i = 0; i < W * H; i++) {
            if (!on[i]) return false;
            const x = i % W, y = (i / W) | 0;
            for (const [dx, dy, a, b] of [[0, -1, 1, 4], [1, 0, 2, 8], [0, 1, 4, 1], [-1, 0, 8, 2]]) {
                if (!(cur[i] & a)) continue;
                const nx = x + dx, ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= W || ny >= H || !(cur[ny * W + nx] & b)) return false;
            }
        }
        return true;
    },
    wiresTurn(i, ccw = false) {
        const P = this.active;
        if (!P || P.kind !== 'wires' || P.done || i === P.sy * P.W + P.sx || P.lock[i]) return false;
        P.undo.push([i, P.cur[i]]);
        P.cur[i] = ccw ? this._rot(this._rot(this._rot(P.cur[i]))) : this._rot(P.cur[i]);
        P.moves++;
        AudioFX.blip(520 + 60 * (P.moves % 4), 0.03, 0.06);
        if (this.wiresSolved(P)) { P.done = true; this._render(); setTimeout(() => this._end('ok'), 650); return true; }
        if (P.moves >= P.limit) { P.done = true; this._render(); setTimeout(() => this._end('alarm'), 800); return true; }
        this._render();
        return true;
    },
    _wiresUndo() { const P = this.active, u = P.undo.pop(); if (!u) return; P.cur[u[0]] = u[1]; P.moves = Math.max(0, P.moves - 1); this._render(); },
    _wiresHint() {
        const P = this.active;
        if (P.hint) return;
        const wrong = [];
        for (let i = 0; i < P.cur.length; i++) if (P.cur[i] !== P.sol[i] && !P.lock[i] && i !== P.sy * P.W + P.sx) wrong.push(i);
        if (!wrong.length) return;
        const i = wrong[Math.floor(Math.random() * wrong.length)];
        P.hint = true; P.cur[i] = P.sol[i]; P.lock[i] = true;
        AudioFX.blip(700, 0.12, 0.1);
        if (this.wiresSolved(P)) { P.done = true; setTimeout(() => this._end('ok'), 650); }
        this._render();
    },
    _wiresStars(P) { const s = P.moves <= P.par ? 3 : P.moves <= Math.ceil(P.par * 1.5) ? 2 : 1; return P.hint ? Math.min(2, s) : s; },
    _tileSvg(m, on, src, leaf) {
        const c = on ? '#fbbf24' : '#5b6474', w = on ? 7 : 6, seg = [];
        if (m & 1) seg.push('M30 30V0'); if (m & 2) seg.push('M30 30H60'); if (m & 4) seg.push('M30 30V60'); if (m & 8) seg.push('M30 30H0');
        const node = src ? `<rect x="16" y="16" width="28" height="28" rx="6" fill="#f59e0b"/><text x="30" y="37" font-size="18" text-anchor="middle">⚡</text>`
            : leaf ? `<circle cx="30" cy="30" r="11" fill="${on ? '#22c55e' : '#7f1d1d'}" stroke="${c}" stroke-width="3"/>` : `<circle cx="30" cy="30" r="${w / 1.6}" fill="${c}"/>`;
        return `<svg viewBox="0 0 60 60"><path d="${seg.join('')}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" fill="none"${on ? ' filter="url(#pzg)"' : ''}/>${node}</svg>`;
    },
    _wiresHtml(P) {
        const on = this._powered(P), src = P.sy * P.W + P.sx;
        const bits = (m) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
        let n = 0, lit = 0;
        const cells = P.cur.map((m, i) => { const leaf = bits(m) === 1 && i !== src; if (leaf) { n++; if (on[i]) lit++; } return `<button class="pz-t${on[i] ? ' on' : ''}${P.lock[i] ? ' lk' : ''}${i === P.cy * P.W + P.cx ? ' cur' : ''}" data-act="turn" data-arg="${i}">${this._tileSvg(m, on[i], i === src, leaf)}</button>`; }).join('');
        return `<svg width="0" height="0" style="position:absolute"><filter id="pzg"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></svg>`
            + `<div class="pz-wires"><div class="pz-left">Sensores desviados: <b>${lit}/${n}</b> · giros <b>${P.moves}</b> (par ${P.par} · curto em ${P.limit})</div>`
            + `<div class="pz-grid" style="grid-template-columns:repeat(${P.W},1fr);width:min(${P.W * 64}px,86vw,calc((100vh - 200px) * ${(P.W / P.H).toFixed(3)}))">${cells}</div>`
            + `<div class="pz-tools"><span class="pz-help">Clique gira ↻ · botão direito ↺ · setas + Espaço · Z desfaz</span>${Panel.btn('undo', '↶ Desfazer', { on: P.undo.length > 0 })}${Panel.btn('hint', '💡 Uma peça certa (até ★★)', { on: !P.hint })}${Panel.btn('quit', 'Desistir')}</div></div>`;
    },

    // ================================================================== janela
    _open() {
        if (!this._panel) {
            this._panel = new Panel('puzzleBox', { width: 640, closable: false, onAct: (a, arg, el) => this._act(a, arg, el) });
            this._panel.root.addEventListener('contextmenu', (e) => {
                const b = e.target.closest('[data-act="turn"]'); if (!b) return;
                e.preventDefault(); this.wiresTurn(+b.dataset.arg, true);
            });
            window.addEventListener('keydown', (e) => this._key(e), true);
            this._style();
        }
        const P = this.active;
        const title = P.kind === 'safe' ? '🔐 COFRE — OUVIR O SEGREDO' : '⚡ CAIXA DE FORÇA — DESVIAR A ENERGIA';
        const sub = P.kind === 'safe' ? 'Descubra o segredo pelas pistas do mecanismo. Errar todas as tentativas trava o cofre.'
            : 'Gire os fios até TODOS os sensores (●) ficarem verdes, ligados ao painel ⚡ sem ponta solta. Giros demais dão curto.';
        this._panel.show(title, sub, '');
        this._render();
    },
    _render() {
        const P = this.active;
        if (!P || !this._panel) return;
        this._panel.set(P.kind === 'safe' ? this._safeHtml(P) : this._wiresHtml(P));
    },
    _act(a, arg, el) {
        const P = this.active;
        if (!P) return;
        if (a === 'quit') return this._end('cancel');
        if (a === 'hint') { P.kind === 'safe' ? this._safeHint() : this._wiresHint(); return this._render(); }
        if (P.kind === 'wires') { if (a === 'turn') this.wiresTurn(+arg); else if (a === 'undo') this._wiresUndo(); return; }
        if (a === 'notes') { P.noteMode = !!(el && el.checked); return; }
        if (a === 'dig') {
            const k = +arg;
            if (P.noteMode) { P.notes[k] = ((P.notes[k] || 0) + 1) % 3; return this._render(); }
            if (P.cur.length < P.D && !P.cur.includes(k)) P.cur.push(k);
        } else if (a === 'del') P.cur.pop();
        else if (a === 'try') return this.safeGuess(P.cur);
        this._render();
    },
    _key(e) {
        const P = this.active;
        if (!P) return;
        const k = e.key;
        let used = true;
        if (k === 'Escape') this._end('cancel');
        else if (P.kind === 'safe') {
            if (k >= '0' && k <= '9') this._act('dig', k);
            else if (k === 'Backspace') this._act('del');
            else if (k === 'Enter') { if (P.cur.length === P.D) this.safeGuess(P.cur); }
            else used = false;
        } else {
            const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
            if (mv) { P.cx = Math.max(0, Math.min(P.W - 1, P.cx + mv[0])); P.cy = Math.max(0, Math.min(P.H - 1, P.cy + mv[1])); this._render(); }
            else if (k === ' ' || k === 'Enter') this.wiresTurn(P.cy * P.W + P.cx, e.shiftKey);
            else if (k === 'z' || k === 'Z') this._wiresUndo();
            else used = false;
        }
        if (used) { e.preventDefault(); e.stopPropagation(); }
    },
    _style() {
        const st = document.createElement('style');
        st.textContent = `
            #puzzleBox .pz-left { font-size: 13px; margin: 4px 0 10px; opacity: .9; } #puzzleBox .pz-left b { color: #fbbf24; }
            #puzzleBox .pz-dial { display: flex; gap: 10px; justify-content: center; margin: 6px 0 2px; }
            #puzzleBox .pz-slot { width: 52px; height: 64px; border-radius: 12px; display: grid; place-items: center; font: 800 32px var(--font-d); color: #fef3c7;
                background: radial-gradient(circle at 50% 35%, #3f3f46, #18181b); border: 2px solid #a1a1aa; box-shadow: inset 0 -6px 12px rgba(0,0,0,.6); }
            #puzzleBox .pz-slot.rv { border-color: #22d3ee; } #puzzleBox .pz-slot small { font-size: 20px; color: #67e8f9; }
            #puzzleBox .pz-safe .pz-left { text-align: center; }
            #puzzleBox .pz-log { max-height: 190px; overflow: auto; display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
            #puzzleBox .pz-row { display: flex; gap: 8px; align-items: center; justify-content: center; font: 700 16px var(--font-d); }
            #puzzleBox .pz-row em { width: 22px; opacity: .5; font-style: normal; font-size: 12px; text-align: right; }
            #puzzleBox .pz-row b { width: 26px; text-align: center; }
            #puzzleBox .pz-fb { display: flex; gap: 4px; margin-left: 10px; } #puzzleBox .pz-fb i { width: 12px; height: 12px; border-radius: 50%; border: 2px solid #52525b; }
            #puzzleBox .pz-fb i.h { background: #22c55e; border-color: #22c55e; } #puzzleBox .pz-fb i.n { border-color: #fbbf24; }
            #puzzleBox .pz-empty { text-align: center; opacity: .65; font-size: 12.5px; padding: 8px; }
            #puzzleBox .pz-pad { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; max-width: 380px; margin: 0 auto; }
            #puzzleBox .pz-k { padding: 10px 0; border-radius: 10px; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.06); color: inherit; font: 800 18px var(--font-d); cursor: pointer; }
            #puzzleBox .pz-k:disabled { opacity: .3; cursor: default; } #puzzleBox .pz-k.ok { background: #166534; } #puzzleBox .pz-k.n1 { text-decoration: line-through; opacity: .45; } #puzzleBox .pz-k.n2 { border-color: #22c55e; color: #86efac; }
            #puzzleBox .pz-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; margin-top: 12px; font-size: 12px; }
            #puzzleBox .pz-note { opacity: .8; width: 100%; text-align: center; } #puzzleBox .pz-help { opacity: .7; }
            #puzzleBox .pz-grid { display: grid; gap: 3px; margin: 0 auto; padding: 8px; border-radius: 12px; background: #0b1220; border: 1px solid #334155; }
            #puzzleBox .pz-t { aspect-ratio: 1; padding: 0; border: 1px solid #1e293b; border-radius: 6px; background: #111827; cursor: pointer; transition: transform .08s; }
            #puzzleBox .pz-t:active { transform: scale(.94); } #puzzleBox .pz-t.on { background: #1c1917; } #puzzleBox .pz-t.lk { border-color: #22d3ee; } #puzzleBox .pz-t.cur { outline: 2px solid #93c5fd; }
            @media (max-height: 520px) { #puzzleBox .pz-slot { width: 40px; height: 46px; font-size: 24px; } #puzzleBox .pz-k { padding: 6px 0; font-size: 15px; }
                #puzzleBox .pz-log { max-height: 96px; } #puzzleBox .pz-dial { margin: 2px 0; } #puzzleBox .pz-tools { margin-top: 6px; } }
            #puzzleBox .pz-t svg { width: 100%; height: 100%; display: block; }`;
        document.head.appendChild(st);
    },

    // Menu › STATUS
    statusHtml(row) {
        return Object.keys(this.stats).map((k) => { const S = this.stats[k]; return row(this.NAMES[k], S.n ? `${S.n} resolvido${S.n > 1 ? 's' : ''} · ${S.stars} ★ · melhor ${'★'.repeat(S.best)}${S.fails ? ` · ${S.fails} travado${S.fails > 1 ? 's' : ''}` : ''}` : 'nenhum ainda'); }).join('')
            + '<div class="sr" style="opacity:.75"><span>Cofres das casas e lojas arrombadas; caixas de força do Grande Assalto e da sede do banco. A cada 4 vitórias vem um mais fácil.</span></div>';
    },
    statusSum() { const n = this.stats.safe.n + this.stats.wires.n, s = this.stats.safe.stars + this.stats.wires.stars; return n ? `🧩 ${n} resolvidos · ${s} ★` : ''; },

    serialize() { return JSON.parse(JSON.stringify(this.stats)); },
    load(s) {
        const z = () => ({ n: 0, stars: 0, best: 0, fails: 0 });
        this.stats = { safe: Object.assign(z(), s && s.safe), wires: Object.assign(z(), s && s.wires) };
        if (this.active) { this.active = null; if (this._panel) this._panel.close(); }
    },
};
