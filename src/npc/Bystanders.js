// ============================================================================
// Bystanders — os NPCs que NÃO são pedestres do NPCManager (o ambulante, a roda de samba e a pregação — StreetLife —, os dançarinos
// do baile, os turistas no Cristo, os alvos de trabalho e o devedor, os pilotos dos mototáxis) como ALVOS de verdade: levam tiro,
// apanham, são atropelados ou esbarrados e morrem, como qualquer pedestre.
//
// Cada um é um ator desenhado pelo dono (que o move e anima). No PRIMEIRO dano o ator é TOMADO: some (SpriteActor._taken — o dono não
// o mostra mais) e, no lugar dele, nasce uma Casualty com o mesmo desenho (combat/Ragdoll.js) — o corpo que leva o dano daquele golpe
// em diante: cai, foge, morre (homicídio do jogador, se foi ele). O dono só precisa registrar o ator (add) e, se quiser reagir (o alvo
// do trabalho morreu, o evento acabou), olhar `actor._taken` (a Casualty).
//
//   add(actor, opts)  registra; opts: { take(from, dir) → Casualty (o piloto: derruba da moto — a moto fica), pos() → {x, z},
//                     alive() → bool (agora vale como alvo?), gone() → bool (saiu de cena: sai da lista) }
//   Combat (tiros, golpes) e vehicle/Collisions (atropelamento) varrem `list`; um ator descartado (dispose) sai sozinho.
// ============================================================================

class Bystander {
    constructor(game, actor, opts = {}) {
        this.g = game; this.actor = actor; this.o = opts;
        this.hp = opts.hp || 100;
    }
    get position() { return this.o.pos ? this.o.pos() : this.actor.mesh.position; }
    get alive() { return !this.actor._taken && (!this.o.alive || this.o.alive()); }
    get rag() { return null; }
    get gone() { return this.o.gone ? this.o.gone() : !!this.actor._taken || !this.actor.mesh || this.actor.mesh.isDisposed(); }

    // O corpo de verdade: a Casualty com o desenho dele, no lugar dele (de pé, virada para onde ele olhava).
    take(from) {
        const a = this.actor;
        if (a._taken) return a._taken;
        const p = this.position, dx = from ? p.x - from.x : 0, dz = from ? p.z - from.z : 0;
        if (this.o.take) return this.o.take(from, { dx, dz });             // (o piloto: cai da moto — a moto fica, e ele volta a valer quando subir)
        const sh = a.sheet, look = { sheet: sh, row: sh && sh.isNpc ? a.npcRow : a.variant };
        const c = new Casualty(this.g, { x: p.x, z: p.z }, { look, walkOut: true, face: a.heading || 0, threat: from || { x: p.x, z: p.z }, hp: this.hp });
        this.g.casualties.push(c);
        a._taken = c;
        a.setVisible(false);
        return c;
    }
    takeDamage(amount, from, source, impact, kind) { const c = this.take(from); if (c) c.takeDamage(amount, from, source, impact, kind); }
    takeBump(R, from) { const c = this.take(from); if (c) c.takeBump(R, from); }
}

const Bystanders = {
    list: [],
    add(game, actor, opts) {
        if (!actor || !game) return null;
        const b = new Bystander(game, actor, opts);
        this.list.push(b);
        return b;
    },
    drop(b) { const i = this.list.indexOf(b); if (i >= 0) this.list.splice(i, 1); },
    // os que ainda valem (descartados e tomados saem da lista)
    live() {
        const L = this.list;
        for (let i = L.length - 1; i >= 0; i--) if (L[i].gone) L.splice(i, 1);
        return L;
    },
    // Um deles caiu: os outros do MESMO grupo (a roda de samba, a pregação) saem correndo — viram Casualty fugindo de `from`.
    scatter(actors, from) {
        for (const a of actors || []) {
            if (!a || a._taken || !a.mesh || a.mesh.isDisposed()) continue;
            const b = this.list.find((x) => x.actor === a);
            if (b) b.take(from);
        }
    },
};
