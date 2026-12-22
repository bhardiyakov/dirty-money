// ============================================================================
// Submundo — a CASA dos módulos do submundo (processo, cadeia, morro, rixas, imprensa, cúpula do bicho, disfarces, golpes, família…).
// Cada módulo se registra com Submundo.add(id, modulo) e o jogo só conhece este objeto: update, prompt/E, celular, dia novo, save,
// acontecimentos (WorldMemory), golpes feitos e o HTML das abas da Organização (ui/OrgUI.js) passam por aqui.
//   Um módulo é um objeto com:  fresh() → estado inicial (vai inteiro para o save, em M.S)  ·  tab (a aba da Organização)
//   e, se quiser:  html(g) · act(g, ação, arg) → texto · update(g, dt) · onNewDay(g) · prompt(g) · interact(g) · phone(g, ação) → texto
//                  onEvent(g, e) · onScore(g, golpe) · onRespawn(g) · onLoad()
// Bondes — GRUPOS ARMADOS genéricos que vêm atrás de você (perseguição) ou guardam um ponto (cativeiro, esconderijo): a mesma
// máquina dos capangas do Dentinho (world/RivalArc.js), com aviso de fim (onWipe: caíram todos · onLeave: você escapou).
// ============================================================================

const Submundo = {
    mods: {}, _t: 0,

    add(id, M) { M.id = id; M.S = M.fresh(); this.mods[id] = M; return M; },
    each(fn, ...args) { for (const M of Object.values(this.mods)) if (M[fn]) M[fn](...args); },
    first(fn, ...args) { for (const M of Object.values(this.mods)) if (M[fn]) { const r = M[fn](...args); if (r) return r; } return null; },

    // ------------------------------------------------------------------ utilidades dos módulos
    day() { return Economy.day; },
    pick(a) { return a[Math.floor(Math.random() * a.length)]; },
    int(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); },
    money(a, b, step = 100) { return Math.round((a + Math.random() * (b - a)) / step) * step; },
    clamp(v, a = 0, b = 100) { return Math.max(a, Math.min(b, v)); },
    flash(g, t) { if (g && g._flash) g._flash(t); },
    banner(kind, title, sub) { if (typeof Juice !== 'undefined') Juice.banner(kind, title, sub); },
    news(kind, text, extra = {}) { WorldMemory.log(kind, Object.assign({ text }, extra)); },
    // Paga do dinheiro vivo e completa com o limpo (`clean`: só do limpo). Devolve se deu.
    pay(g, v, clean = false) {
        const inv = g.inventory;
        if (clean ? inv.clean < v : inv.cash + inv.clean < v) return false;
        const vivo = clean ? 0 : Math.min(inv.cash, v);
        inv.cash -= vivo; inv.clean -= v - vivo;
        return true;
    },
    has(g, v, clean = false) { return clean ? g.inventory.clean >= v : g.inventory.cash + g.inventory.clean >= v; },
    btn(id, a, label, o = {}) { return Panel.btn(`s:${id}.${a}`, label, o); },
    log(L, t) { L.push({ d: this.day(), t }); if (L.length > 12) L.shift(); },
    logHtml(L, title = '📝 Histórico') { return L.length ? `<div class="dm-card"><h4>${title}</h4>${L.slice(-6).reverse().map((x) => `<p><small>dia ${x.d}</small> ${x.t}</p>`).join('')}</div>` : ''; },
    // Livre para um acontecimento novo: na rua, vivo, sem janela aberta.
    free(g) {
        return !!(g && g.player && g._loadingHidden && g.player.alive && !g.death && !g.arrest && !g.sleeping && !g.menu.isOpen && !g.hiding
            && !Interiors.active && !Interiors.busy && !g._modalUiOpen() && !Panel.anyOpen() && !Phone.open);
    },
    onFoot(g) { return this.free(g) && g.mode === 'player' && !g.player.busy && !g.player.swimming; },
    // Um ponto andável a [r0, r1] u do jogador (ou de `from`).
    spot(g, r0, r1, from = g.player.position) {
        const M = g.nav.map;
        for (let t = 0; t < 40; t++) {
            const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0), q = M.closestPoint(from.x + Math.cos(a) * r, from.z + Math.sin(a) * r, 8);
            if (q && M.walk(q.x, q.z) && hypot(q.x - from.x, q.z - from.z) > r0 * 0.7) return { x: q.x, z: q.z };
        }
        return null;
    },
    // Uma porta de comércio da cidade (fora da favela), longe do jogador: cativeiros, esconderijos, festas.
    door(g, ok = () => true, min = 0) {
        Interiors.index();
        const P = g.player.position, L = Interiors._doors.filter((d) => d.district !== 'favela' && hypot(d.x - P.x, d.z - P.z) > min && ok(d));
        return L.length ? this.pick(L) : null;
    },
    near(g, p, r = 3.2) { const P = g.player.position; return !!p && hypot(p.x - P.x, p.z - P.z) < r; },

    // ------------------------------------------------------------------ o que o jogo chama
    update(g, dt) {
        Bondes.update(g, dt);
        this._t -= dt; if (this._t > 0) return; this._t = 0.25;
        this.each('update', g, 0.25);
    },
    prompt(g) { return g.mode === 'player' ? this.first('prompt', g) || '' : ''; },
    interact(g) { return g.mode === 'player' && !Panel.anyOpen() && !Panel.anyCool() ? !!this.first('interact', g) : false; },
    onPhoneAct(act) { return act.startsWith('s:') ? this.first('phone', window.game, act.slice(2)) : null; },
    onNewDay(g) {
        if (!g || !g.inventory) return;
        if (typeof Ledger !== 'undefined') Ledger.hold('Submundo (boca, cúpula, equipe)', 1.5);
        this.each('onNewDay', g);
    },
    onEvent(e) { if (window.game && window.game.inventory) this.each('onEvent', window.game, e); },
    // Um golpe terminou com dinheiro: { id (loja), name, x, z, total, kind }.
    onScore(g, G) { if (G.total > 0) this.each('onScore', g, G); },
    onRespawn(g) { Bondes.clear(g); this.each('onRespawn', g); },

    // O que os módulos põem na agenda do celular (world/Calendar.js).
    agenda(day) { return Object.values(this.mods).flatMap((M) => (M.agenda ? M.agenda(day) : [])); },
    html(g, tab) { return Object.values(this.mods).filter((M) => M.tab === tab && M.html).map((M) => M.html(g)).join(''); },
    badge(g, tab) { return Object.values(this.mods).some((M) => M.tab === tab && M.alert && M.alert(g)); },
    act(g, a, arg) { const i = a.indexOf('.'), M = this.mods[a.slice(0, i)]; return M ? M.act(g, a.slice(i + 1), arg) : null; },

    serialize() { const o = {}; for (const [k, M] of Object.entries(this.mods)) o[k] = M.S; return JSON.parse(JSON.stringify(o)); },
    load(s) {
        Bondes.clear(null);
        for (const [k, M] of Object.entries(this.mods)) { M.S = Object.assign(M.fresh(), JSON.parse(JSON.stringify((s && s[k]) || {}))); if (M.onLoad) M.onLoad(); }
    },
};

const Bondes = {
    groups: [], members: [], time: 0, _nid: 19000, _st: 0, TIME: 150,

    // ------------------------------------------------------------------ interface do PoliceOfficer (como o GangManager)
    get game() { return window.game; },
    get nav() { return window.game.nav; },
    get combat() { return window.game.combat; },
    get weaponsFree() { return true; },
    moveSpread: 1,
    get events() {
        return this._events || (this._events = {
            onOfficerHit: (o, source) => { if (source !== 'player') return; o.group.provoked = 60; if (o.group.cop) this.game.heat.commit('cop_assault', CrimeExposure.POLICE); },
            onOfficerKilled: (o, source) => {
                const g = this.game;
                if (source !== 'police' && source !== 'gang') g.pickups.dropLoot(o.position, o.group.cop ? 'cop' : 'gang');
                if (source === 'player' && o.group.cop) { WorldMemory.crime('cop', o.position.x, o.position.z); g.heat.commit('cop_killed'); }
            },
        });
    },
    groupDest(o) {
        const G = o.group, a = (o.slot / Math.max(1, G.n)) * Math.PI * 2 + this.time * 0.04;
        o.dest = this.nav.closestPoint(new BABYLON.Vector3(G.x + Math.cos(a) * 3.5, 0, G.z + Math.sin(a) * 3.5));
        this.nav.crowd.agentGoto(o.index, o.dest);
        o._wanderTimer = 4 + Math.random() * 3;
    },

    // ------------------------------------------------------------------ API
    has(id) { return this.groups.some((G) => G.id === id); },
    chasing() { return this.groups.some((G) => G.chase); },
    // Um bonde que vem ATRÁS de você. o: { id, n, kind, cop, onWipe(g), onLeave(g) }
    chase(g, o) {
        if (this.has(o.id)) return false;
        const p = Submundo.spot(g, 42, 58); if (!p) return false;
        this._add(Object.assign({ chase: true, x: p.x, z: p.z }, o));
        this._spawn(this.groups[this.groups.length - 1]);
        return true;
    },
    // Um grupo que GUARDA um ponto (nasce quando você chega perto). o: { id, x, z, n, kind, onWipe }
    guard(o) { if (!this.has(o.id)) this._add(Object.assign({ chase: false }, o)); },
    _add(o) { this.groups.push(Object.assign({ n: 3, kind: 'gang2', cop: false, left: o.n || 3, members: [], active: false, provoked: 0, t: 0 }, o)); },
    remove(id) { const G = this.groups.find((x) => x.id === id); if (G) { this._despawn(G); this.groups.splice(this.groups.indexOf(G), 1); } },
    // Você foi preso, morreu ou carregou um save: quem perseguia desiste.
    clear(g) {
        for (const G of this.groups.slice()) {
            if (g && !G.chase) { this._despawn(G); continue; }
            this.remove(G.id);
            if (g && G.onLeave) G.onLeave(g);
        }
    },

    _spawn(G) {
        const g = this.game;
        for (let i = 0; i < G.left; i++) {
            const a = i / G.left * Math.PI * 2, p = g.nav.closestPoint(new BABYLON.Vector3(G.x + Math.cos(a) * 2.5, 0, G.z + Math.sin(a) * 2.5));
            const o = new PoliceOfficer(g.scene, g.nav, p, this._nid++, g.sprites, this, true, i === 0 && G.lead ? G.lead : G.kind);
            o.crew = true; o.drawn = true; o.group = G; o.slot = i;
            G.members.push(o); this.members.push(o); g.gangs.members.push(o);
        }
        G.active = true;
    },
    _drop(o) {
        for (const L of [this.members, this.game.gangs ? this.game.gangs.members : [], o.group.members]) { const i = L.indexOf(o); if (i >= 0) L.splice(i, 1); }
    },
    _despawn(G) {
        G.left = G.active ? G.members.filter((o) => o.alive).length : G.left;
        for (const o of G.members.slice()) { this._drop(o); if (o.alive || o.deadTimer > 0) o.dispose(); }
        G.active = false;
    },

    update(g, dt) {
        this.time += dt;
        if (!this.groups.length && !this.members.length) return;
        if (!g.gangs || !g.aiReady || Interiors.active || !g.player) return;
        const S = g._playerState(), pos = S.pos, vel = S.vel, hidden = !!(g.hiding && !g.hiding.seen) || g.mode === 'heli';
        for (const G of this.groups.slice()) {
            G.t += dt; if (G.provoked > 0) G.provoked -= dt;
            const d = hypot(G.x - pos.x, G.z - pos.z);
            if (!G.active && d < 130 && !G.chase) this._spawn(G);
            else if (G.active && !G.members.some((o) => o.alive)) {                       // caíram todos
                this.groups.splice(this.groups.indexOf(G), 1);
                if (G.onWipe) G.onWipe(g);
            } else if (G.active && !G.chase && d > 170) this._despawn(G);
            else if (G.chase && (G.t > this.TIME || G.members.every((o) => !o.alive || hypot(o.position.x - pos.x, o.position.z - pos.z) > 150))) {      // despistou
                this.remove(G.id);
                if (G.onLeave) G.onLeave(g);
            }
        }
        for (const u of this.members.slice()) {
            const G = u.group;
            if (!u.alive) { u.update(dt); if (u.deadTimer <= 0) { this._drop(u); u.dispose(); } continue; }
            if (u.rag) { u.update(dt); continue; }
            const m = u.mind || (u.mind = { sees: false, x: 0, z: 0, vx: 0, vz: 0, t: -1e9 }), p = u.position, dist = hypot(p.x - pos.x, p.z - pos.z);
            const hostile = G.chase || G.provoked > 0 || dist < 20;
            m.sees = hostile && !hidden && g.player.alive && dist < 32 && MapGeo.hasLineOfSight(p.x, p.z, pos.x, pos.z) && !Cover.hiddenFrom(g, p.x, p.z);
            if (m.sees) { Object.assign(m, { x: pos.x, z: pos.z, vx: vel ? vel.x : 0, vz: vel ? vel.z : 0, t: this.time }); G.provoked = Math.max(G.provoked, 8); }
            if (G.chase && !hidden) { G.x = pos.x; G.z = pos.z; if (!m.sees && this.time - m.t > 2) { m.x = pos.x; m.z = pos.z; } }      // (o bonde vai atrás)
            u.setTarget(new BABYLON.Vector3(m.x, 0, m.z), new BABYLON.Vector3(m.sees ? m.vx : 0, 0, m.sees ? m.vz : 0));
            u.setAlert(hostile && (m.sees || G.chase || this.time - m.t < 6));
            u.update(dt);
        }
    },
};

Economy.onDay(() => Submundo.onNewDay(window.game));
