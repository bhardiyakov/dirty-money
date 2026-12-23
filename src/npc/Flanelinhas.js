// ============================================================================
// Flanelinhas — os guardadores de carro da rua: colete, flanela na mão, na calçada ao lado dos carros estacionados do centro, do
// comércio, das praças e da orla, de dia e no começo da noite. Anda de um carro para outro, chama quem passa dirigindo e fala com você.
// Um pedestre comum, longe da vista, vira flanelinha (como o mendigo — StreetIdle); com susto ele foge como qualquer um, ainda de
// colete, e só deixa de ser flanelinha quando reaparece em outro lugar (NPC.relocate). O corpo é o modelo `flanelinha` (NpcGLB).
//
// Para a funcionalidade dele: `Flanelinhas.near(game, r)` dá o flanelinha a postos mais perto do jogador, e `npc.flanelinha.car`, o carro
// que ele está guardando. O das vagas pintadas (no meio da rua, que cobra) é o npc/ParkingGuards.js.
// ============================================================================

const Flanelinhas = {
    MAX: 2, HOURS: [7, 22], GAP: 30,             // quantos por perto · horário · distância entre dois (m)
    BIOMES: /^(downtown|commercial|plaza|beach|resort)$/,
    list: [], _t: 0,

    update(game, dt) {
        this._t -= dt;
        if (this._t > 0 || !game.npcManager || !game.aiReady || (typeof Interiors !== 'undefined' && Interiors.active)) return;
        this._t = 3;
        const M = game.npcManager, P = game.player.position;
        this.list = this.list.filter((n) => n.alive && n.flanelinha && n.fsm.name === 'FLANELINHA');
        for (const n of this.list) if (!this._open(game)) n.toWander();
        if (this.list.length >= this.want(game, P.x, P.z)) return;
        const spare = M.npcs.find((n) => StreetIdle._free(n) && !n.beggar && !(M._inView && M._inView(n.position.x, n.position.z)));
        const post = this._post(game, P), npc = post && (spare || M.recruit());      // (nobody around: from the pool)
        if (npc) this.make(game, npc, post);
    },
    _open(game) { const h = game.dayNight.hour; return h >= this.HOURS[0] && h < this.HOURS[1]; },
    want(game, x, z) {
        const b = this._block(x, z), rain = typeof Weather !== 'undefined' && Weather.cur ? Weather.cur.k : 0;
        if (!this._open(game) || rain > 0.4 || !b || !this.BIOMES.test(b.biome) || b.district === 'favela') return 0;
        return this.MAX;
    },

    // O quarteirão do ponto; no asfalto, o mais perto (até a outra beira de uma avenida).
    _block(x, z) {
        for (const r of [0, 9, 18]) for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) { const b = CityGrid._blockAtPoint(x + dx, z + dz); if (b) return b; }
        return null;
    },

    // Um carro estacionado na calçada, fora da tela, a 15–75 m, longe dos outros flanelinhas: { car, x, z }.
    _post(game, P) {
        const M = game.npcManager, L = game.traffic.vm.vehicles, k0 = Math.floor(Math.random() * L.length);
        for (let k = 0; k < L.length; k++) {
            const c = L[(k0 + k) % L.length], p = c.position, d = hypot(p.x - P.x, p.z - P.z);
            if (d < 15 || d > 75 || !this._parked(c) || (M._inView && M._inView(p.x, p.z))) continue;
            const b = this._block(p.x, p.z);
            if (!b || !this.BIOMES.test(b.biome) || b.district === 'favela' || this.list.some((n) => hypot(n.position.x - p.x, n.position.z - p.z) < this.GAP)) continue;
            const s = this.curb(game, c);
            if (s) return s;
        }
        return null;
    },
    _parked(c) { return c.mode === 'parked' && !c.isBike && !c.controlled && !c.wrecked; },
    // O lugar dele na calçada, ao lado do carro (`along`: metros para a frente ou para trás); null = não cabe.
    curb(game, car, along = 0) {
        const f = car.fwdToRef(this._f || (this._f = new BABYLON.Vector3())), p = car.position;
        for (const side of [1, -1]) for (const o of [2.2, 2.8, 3.4]) {
            const x = p.x + f.z * o * side + f.x * along, z = p.z - f.x * o * side + f.z * along;
            if (game.nav.walk(x, z) && NPC.offRoad(x, z)) return { car, x, z };
        }
        return null;
    },

    // `npc` vira flanelinha no posto `s` (= curb()).
    make(game, npc, s) {
        if (!npc.relocate(new BABYLON.Vector3(s.x, 0, s.z), null)) return false;
        this.dress(npc);
        npc.flanelinha = s;
        npc.fsm.setState(new FlanelinhaState(npc, s));
        this.list.push(npc);
        return true;
    },
    // O corpo e o colete (o modelo `flanelinha`): também os do estacionamento de rua (npc/ParkingGuards.js).
    dress(npc) {
        const type = 'civil_ambulante';                                          // (o corpo do gerador por baixo do modelo: homem, com as animações de civil)
        if (typeof NpcArt !== 'undefined' && NpcArt.atlases && NpcArt.atlases[type]) npc.wearLook(NpcArt.sheet(type), NpcArt.row(type, Math.floor(Math.random() * NpcData.nvar(type))));
        npc.actor._flanelinha = true;
    },
    near(game, r = 3) {
        const P = game.player.position;
        let best = null, bd = r;
        for (const n of this.list) { const d = hypot(n.position.x - P.x, n.position.z - P.z); if (d < bd && n.alive && n.fsm.name === 'FLANELINHA') { bd = d; best = n; } }
        return best;
    },
};

// --- FLANELINHA: na calçada, ao lado dos carros parados; troca de lugar de vez em quando e acena para quem vem dirigindo. ---------
class FlanelinhaState {
    constructor(npc, post) { this.npc = npc; this.name = 'FLANELINHA'; this.post = post; this.stayT = 0; this.waveT = 0; this.lookT = 0; this.sayT = 3; }
    enter() { this._go(this.post); }
    _go(s) {
        const n = this.npc;
        this.post = n.flanelinha = s; this.there = false; this.goT = 12; this.stayT = 8 + Math.random() * 14;
        n.setSpeed(Config.npc.wanderSpeed);
        n.gotoTarget(n.nav.closestPoint(new BABYLON.Vector3(s.x, 0, s.z), 3));
    }
    update(dt) {
        const n = this.npc, g = window.game;
        if (!this.there) {                                                       // (andando até o posto; não chegou em 12 s: fica onde está)
            if ((this.goT -= dt) > 0 && n.distanceToTarget() > 0.6) return;
            this.there = true; n.setSpeed(0);
        }
        this.waveT -= dt; this.sayT -= dt;
        if ((this.lookT -= dt) <= 0) { this.lookT = 0.7; this._watch(g); }
        if ((this.stayT -= dt) <= 0) this._next(g);
    }
    // Um carro vindo devagar ou o jogador por perto: acena e fala.
    _watch(g) {
        const p = this.npc.position, near = (q, r) => hypot(q.x - p.x, q.z - p.z) < r, mine = g.mode === 'car' && g.activeCar && near(g.activeCar.position, 18);
        if (mine || g.traffic.vm.vehicles.some((c) => c.mode === 'drive' && !c.isBike && near(c.position, 14))) this.waveT = 2.2;
        if (this.sayT > 0 || !(mine || near(g.player.position, 6)) || typeof Bubbles === 'undefined') return;
        this.sayT = 14 + Math.random() * 10;
        const L = mine ? FlanelinhaState.DRIVER : FlanelinhaState.WALKER;
        Bubbles.say(this.npc, L[Math.floor(Math.random() * L.length)], { ms: 2400, key: 'flanelinha' + this.npc.id });
    }
    // Outro lugar: um carro parado aqui perto, ou o mesmo, um pouco mais para a frente ou para trás. O carro saiu e não sobrou nenhum: vai embora.
    _next(g) {
        const p = this.npc.position, L = g.traffic.vm.vehicles.filter((c) => Flanelinhas._parked(c) && hypot(c.position.x - p.x, c.position.z - p.z) < 16);
        const car = L[Math.floor(Math.random() * L.length)], s = car && (Flanelinhas.curb(g, car, (Math.random() - 0.5) * 3) || Flanelinhas.curb(g, car));
        if (s) this._go(s); else if (car) this.stayT = 6; else this.npc.toWander();
    }
    faceTo() { return this.post.car.position; }
    pose(speed) {
        if (speed >= 0.5) return { clip: 'walk', rate: Math.max(0.5, speed / Config.anim.walk) };
        return this.waveT > 0 ? { clip: 'fr_wave', fb: 'idle' } : { clip: this.stayT % 9 < 3 ? 'idle_look' : 'idle', fb: 'idle' };
    }
    exit() { this.npc.flanelinha = null; }
}
FlanelinhaState.DRIVER = ['Vem, vem, vem… aí, tá bom!', 'Tem vaga aqui, chefe!', 'Pode encostar que eu olho!'];
FlanelinhaState.WALKER = ['Tá bem guardado, patrão!', 'Opa, chefe! Carro aqui comigo é seguro.', 'Fica tranquilo que eu tô de olho.'];
