// ============================================================================
// DevAnim — a aba ANIMAÇÕES do modo dev (src/tools/DevMode.js): TODAS as animações dos personagens (o catálogo: src/tools/AnimCatalog.js),
// tocadas ao vivo no jogo, para ver o que precisa de ajuste.
//
//   ALVO      o jogador, ou um NPC DE TESTE de qualquer tipo, parado ao lado do jogador, de frente para a câmera (sem IA: só o clipe).
//   CLIPE     um clique toca o clipe (com a arma escolhida, quando o clipe tem variantes) e o PRENDE no alvo (SpriteActor.devHold):
//             o jogo pede outros clipes e nada muda até SOLTAR.
//   CONTROLE  pausar/continuar, quadro anterior/próximo (os quadros-chave do gerador: o mesmo número da página animacoes.html),
//             velocidade (×0,1 … ×2) e reiniciar. A linha de estado mostra "clipe:arma #quadro/total".
//   REAÇÕES   as camadas procedurais por cima do clipe (art/Flinch.js): o tranco por região do corpo e o cambaleio.
//   SPRITES   abre a página animacoes.html no clipe atual (todos os quadros numerados, de frente, de lado e de costas).
// ============================================================================

const DevAnim = {
    target: 'player', npcType: null, weapon: 'none', key: null, speed: 1, paused: false, filter: '',
    cat: null, npc: null,

    // O catálogo (uma vez: a lista de clipes vem do Worker do gerador)
    load(dev) {
        if (this.cat || this._loading) return;
        this._loading = true;
        AnimCatalog.names().then((names) => {
            this.cat = AnimCatalog.build(names, NpcData.ok ? NpcData.d : null);
            this._loading = false;
            if (dev.open && dev.tab === 'ANIMAÇÕES') dev._render();
        });
    },

    actor() { return this.target === 'npc' ? (this.npc && this.npc.alive ? this.npc.actor : null) : this._g.player.actor; },
    entity() { return this.target === 'npc' ? this.npc : this._g.player; },

    // ------------------------------------------------------------------ a aba
    render(dev, H, B, g) {
        this._g = g; this._dev = dev;
        this.load(dev);
        const body = dev.body;
        H('ALVO');
        B('Jogador', () => this.setTarget('player'), this.target === 'player');
        B('NPC de teste', () => this.setTarget('npc'), this.target === 'npc');
        if (this.target === 'npc') {
            const sel = document.createElement('select');
            const types = NpcData.ok ? Object.keys(NpcData.TYPES) : [];
            for (const id of types) { const o = document.createElement('option'); o.value = id; o.textContent = NpcData.TYPES[id].label + ' (' + id + ')'; if (id === this.npcType) o.selected = true; sel.appendChild(o); }
            sel.addEventListener('change', () => { this.npcType = sel.value; this.spawnNpc(); dev._render(); });
            sel.style.width = '100%';
            dev._row.appendChild(sel);
            B(this.npc ? 'Gerar de novo (ao lado)' : 'Gerar ao lado do jogador', () => this.spawnNpc());
        }
        H('CONTROLE');
        const st = document.createElement('pre'); st.id = 'devAnimState'; body.appendChild(st); this.status();
        H('');
        B(this.paused ? '▶ Continuar' : '❚❚ Pausar', () => this.pause(!this.paused));
        B('◀ quadro', () => this.step(-1)); B('quadro ▶', () => this.step(1)); B('⟲ Reiniciar', () => this.replay());
        B('Soltar (volta ao jogo)', () => this.release());
        H('VELOCIDADE');
        for (const v of [0.1, 0.25, 0.5, 1, 2]) B('×' + v, () => this.setSpeed(v), this.speed === v);
        H('SPRITES (quadros numerados)');
        B('Abrir a página de sprites' + (this.key ? ' deste clipe' : ''), () => this.openSheet());
        H('REAÇÕES POR CIMA DO CLIPE (Flinch)');
        for (const [r, t] of [['head', 'Cabeça'], ['chest', 'Peito'], ['shoulder', 'Ombro'], ['belly', 'Barriga'], ['leg', 'Perna']]) B('Tranco: ' + t, () => this.flinch(r));
        B('Cambaleio', () => this.stagger(false)); B('Cambaleio (perna)', () => this.stagger(true));
        if (!this.cat) { H('CLIPES'); B('Carregando a lista do gerador…', () => {}); return; }
        H('CLIPES — ' + this.cat.reduce((a, G) => a + G.clips.length, 0) + ' animações');
        const q = document.createElement('input'); q.type = 'text'; q.placeholder = 'filtrar (nome ou chave)…'; q.value = this.filter; q.style.width = '100%';
        dev._row.appendChild(q);
        const all = [];
        for (const G of this.cat) {
            H(G.group.toUpperCase());
            const h = dev._row.previousSibling, row = dev._row;
            for (const c of G.clips) {
                const ws = c.weapons, w = ws.includes(this.weapon) ? this.weapon : ws[0], key = c.name + ':' + w;
                const b = B(c.label + (ws.length > 1 ? ' ▾' : ''), () => this.play(c.name, w), this.key && this.key.split(':')[0] === c.name);
                b.title = key + (c.meta && c.meta.n ? ` · ${c.meta.n} quadros · ${c.meta.fps} qps${c.meta.loop ? ' · loop' : ''}` : '');
                b.dataset.k = (c.label + ' ' + c.name + ' ' + ws.join(' ')).toLowerCase();
                all.push([b, h, row]);
                if (ws.length > 1 && this.key && this.key.split(':')[0] === c.name) {        // (o clipe tocando: as variantes de arma dele)
                    for (const v of ws) B('· ' + AnimCatalog.weaponLabel(v), () => { this.weapon = v; this.play(c.name, v); }, this.key === c.name + ':' + v);
                }
            }
        }
        const apply = () => {
            const s = this.filter.trim().toLowerCase(), seen = new Map();
            for (const [b, h, row] of all) { const on = !s || b.dataset.k.includes(s); b.style.display = on ? '' : 'none'; if (on) seen.set(row, true); else if (!seen.has(row)) seen.set(row, false); }
            for (const [b, h, row] of all) { h.style.display = seen.get(row) ? '' : 'none'; row.style.display = seen.get(row) ? '' : 'none'; }
        };
        q.addEventListener('input', () => { this.filter = q.value; apply(); });
        if (this.filter) apply();
    },

    // A linha de estado (ao vivo: DevMode.update)
    status() {
        const el = document.getElementById('devAnimState');
        if (!el) return;
        const a = this.actor(), c = a && a.clip;
        if (!this.key || !a || !a.devHold || !c) { el.textContent = this.target === 'npc' && !this.npc ? 'Gere o NPC de teste e escolha um clipe.' : 'Escolha um clipe abaixo.'; return; }
        const n = c.frames, f = this._frame(a);
        el.textContent = `${AnimCatalog.label(this.key.split(':')[0])}\n${this.key} #${f}  (quadro ${f + 1} de ${n})\n${c.fps} qps · ${c.loop ? 'em loop' : 'uma vez'}${!c.loop && a.done ? ' · terminou' : ''} · ×${this.speed}${this.paused ? ' · PAUSADO' : ''}`;
    },

    // ------------------------------------------------------------------ ações
    setTarget(t) {
        if (t === this.target) return;
        this.release(false);
        this.target = t;
        if (t === 'npc' && !this.npc) this.spawnNpc();
    },
    spawnNpc() {
        const g = this._g, M = g.npcManager, dev = this._dev;
        if (!M || !NpcData.ok) return;
        if (!NpcData.type(this.npcType)) this.npcType = NpcData.type('civil_trabalhador') ? 'civil_trabalhador' : Object.keys(NpcData.TYPES)[0];
        this._dropNpc();
        // ao lado do jogador NA VISTA DA CÂMERA (à direita dele na tela), de frente para a câmera
        const me = g.player.position, cam = g.scene.activeCamera ? g.scene.activeCamera.globalPosition : me;
        let vx = cam.x - me.x, vz = cam.z - me.z; const l = Math.hypot(vx, vz) || 1; vx /= l; vz /= l;
        const p = { x: me.x - vz * 1.6 - vx * 0.6, z: me.z + vx * 1.6 - vz * 0.6 }, pos = new BABYLON.Vector3(p.x, 0, p.z);
        const npc = new NPC(M.scene, M.nav, pos, 90000 + (this._id = (this._id || 0) + 1), M.sprites, M.ctx, 'wander');
        if (npc.index >= 0) { M.nav.crowd.removeAgent(npc.index); npc.index = -1; }
        npc.transform.position.set(p.x, 0, p.z);
        npc.devPreview = true;
        npc.heading = Math.atan2(vx, vz);
        npc.wearLook(NpcArt.sheet(this.npcType), NpcArt.row(this.npcType, 0));
        npc.actor.npcType = this.npcType; npc.actor._glbOut = null;      // (o boneco 3D e o traje do GLB seguem o tipo: como o _adopt)
        M.npcs.push(npc);
        this.npc = npc;
        if (this.key) { const [n, w] = this.key.split(':'); this.play(n, w); }
    },
    _dropNpc() {
        if (!this.npc) return;
        try { this._g.npcManager.removeNpc(this.npc); } catch (e) { /* já saiu */ }
        this.npc = null;
    },
    play(name, w) {
        const a = this.actor();
        if (!a) { this._g._flash('Gere o NPC de teste primeiro'); return; }
        a.devHold = a.devHold || { rate: 0 };
        a.devHold.rate = this.paused ? 0 : this.speed;
        if (!a.play(name, w, { restart: true, dev: true })) { this._g._flash(`Este personagem não tem ${name}:${w}`); return; }
        this.key = name + ':' + w;
    },
    replay() { if (this.key) { const [n, w] = this.key.split(':'); this.play(n, w); } },
    pause(on) { this.paused = on; const a = this.actor(); if (a && a.devHold) a.devHold.rate = on ? 0 : this.speed; },
    setSpeed(v) { this.speed = v; this.pause(this.paused); },
    // o quadro-chave em que o clipe está (o mesmo número da página animacoes.html)
    _frame(a) { const c = a.clip, n = c.frames, f = Math.floor(a.time + 1e-4); return c.loop ? ((f % n) + n) % n : Math.max(0, Math.min(n - 1, f)); },
    // um quadro-chave para trás/frente (pausa)
    step(d) {
        const a = this.actor(), c = a && a.clip;
        if (!c || !a.devHold) return;
        this.pause(true);
        const n = c.frames, f = c.loop ? (((this._frame(a) + d) % n) + n) % n : Math.max(0, Math.min(n - 1, this._frame(a) + d));
        a.setPhase(f / n + 1e-6, true);
        a.done = false;
    },
    // solta o alvo: o jogo volta a escolher os clipes (e o NPC de teste sai)
    release(render = true) {
        const pl = this._g && this._g.player;
        if (pl && pl.actor) { delete pl.actor.devHold; pl.actor.play('idle', 'none', { restart: true }); }
        this._dropNpc();
        this.key = null; this.paused = false;
        if (render && this._dev) this._dev._render();
    },
    openSheet() {
        const type = this.target === 'npc' ? this.npcType : 'protagonista';
        window.open('./animacoes.html#' + encodeURIComponent(type) + (this.key ? '/' + encodeURIComponent(this.key) : ''), '_blank');
    },
    // o tranco e o cambaleio vêm DE FRENTE (o empurrão para trás do corpo)
    _push() { const a = this.actor(), h = (a && a.heading) || 0; return { dx: -Math.sin(h), dz: -Math.cos(h) }; },
    flinch(region) {
        const e = this.entity();
        if (!e || typeof Flinch === 'undefined') return;
        const p = this._push(), side = region === 'shoulder' || region === 'leg' ? 0.15 : 0;
        Flinch.hit(e, { region, dx: p.dx, dz: p.dz, ox: side, oz: 0, power: 0.9 });
    },
    stagger(leg) {
        const e = this.entity();
        if (!e || typeof Flinch === 'undefined') return;
        const p = this._push();
        Flinch.stagger(e, { dx: p.dx, dz: p.dz, power: 1, leg, ox: 0.15, oz: 0 });
    },
};
