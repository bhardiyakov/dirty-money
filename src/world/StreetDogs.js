// ============================================================================
// StreetDogs — os VIRA-LATAS: nas ruas de terra da favela e nas calçadas dos bairros a oeste (Suburbios). Cada um anda ao longo da sua
// rua, fareja, deita e foge do jogador e do carro; atropelado em velocidade, fica no chão. Modelo e animação: art/Animals3D.js.
// Só existem perto da câmera (as ruas longe custam uma conta de distância a cada meio segundo). Uma malha só.
// ============================================================================

class StreetDogs {
    static get V() { return 0.9; }              // passo (u/s)
    static get RUN() { return 4.4; }            // multiplicador na fuga
    static get FEAR() { return 2.6; }           // raio de susto
    static get STRIDE() { return 0.85; }        // metros por ciclo do passo
    static get CAP() { return 40; }

    constructor(game) {
        this.g = game;
        this.dogs = []; this.enabled = true; this._t = 0; this._sp = {};
        this.streets = Animals3D.on ? this._streets() : [];
        if (Animals3D.on && !Animals3D._scene) { const w = game.gameEngine.world; Animals3D.init(game.scene, w && w.shadow); }
    }

    _streets() {
        const out = [];
        let kf = 0;
        RoadPlan.edges.forEach((e, i) => {
            if (e.layer || !e.pts || e.len < 14) return;
            const fav = e.cls === 'fav', m = RoadPlan.at(e, e.len / 2, {});
            if (!fav && !(e.cls === 'city' && Suburbios.zoneAt(m.x, m.z) && !Suburbios.isLake(m.x, m.z))) return;
            const k = fav ? kf++ : i;                                                 // (as da favela contadas à parte: o sorteio não muda com o resto da malha)
            if (Pixel.hash(k, 7, 913) > (fav ? 0.32 : 0.14)) return;
            const n = fav && Pixel.hash(k, 3, 917) < 0.35 ? 2 : 1;
            out.push({ e, id: i, n, x: m.x, z: m.z, r: e.len / 2, fav, live: false });      // (na favela pela rua; no bairro pela calçada)
        });
        return out;
    }

    _spawn(S) {
        const rng = Pixel.rng(1000 + S.id * 7), vars = Animals3D.VAR.cachorro.length;
        for (let k = 0; k < S.n && this.dogs.length < StreetDogs.CAP; k++) {
            const rest = rng() < 0.3, a = { S, sp: 'cachorro', vr: Math.floor(rng() * vars), x: 0, z: 0, h: rng() * Math.PI * 2, s: rng() * S.e.len, dir: rng() < 0.5 ? -1 : 1, goal: 0,
                side: (rng() < 0.5 ? -1 : 1) * (S.fav ? S.e.w / 2 - 0.6 - rng() * 1.2 : S.e.w / 2 + 0.8 + rng() * 0.8),
                state: rest ? 'rest' : 'graze', t: 2 + rng() * 12, flee: 0, ph: rng() * 6.28, mv: 0, run: 0, gz: 0, rs: rest ? 1 : 0, dead: false, seed: rng() };
            this._pos(a);
            this.dogs.push(a);
        }
        S.live = true;
    }
    _pos(a) {
        const e = a.S.e, P = RoadPlan.at(e, Math.max(0, Math.min(e.len, a.s)), this._sp);
        a.x = P.x - P.tz * a.side; a.z = P.z + P.tx * a.side;
        return P;
    }

    update(dt) {
        if (!this.enabled || !this.streets.length) return;
        const g = this.g, T = g.camera.target;
        this._t -= dt;
        if (this._t <= 0) {
            this._t = 0.5;
            for (const S of this.streets) {
                const d = hypot(S.x - T.x, S.z - T.z) - S.r;
                if (!S.live && d < 110) this._spawn(S);
                else if (S.live && d > 150) { this.dogs = this.dogs.filter((a) => a.S !== S); S.live = false; }
            }
        }
        if (!this.dogs.length) { if (this._drawn) { Animals3D.clear(); this._drawn = false; } return; }
        const car = g.mode === 'car' && g.activeCar, th = car ? car.position : g.player.position;
        const reach = StreetDogs.FEAR * (car ? 9 : g.player.speed > 3 ? 1.6 : 1), v = car ? Math.abs(car.speed || 0) : 0;
        for (const a of this.dogs) this._step(a, dt, th, reach, v);
        Animals3D.draw(this.dogs);
        this._drawn = true;
    }

    _step(a, dt, th, reach, carV) {
        if (a.dead) { a.mv = a.run = a.gz = a.rs = 0; return; }
        const e = a.S.e, dx = a.x - th.x, dz = a.z - th.z, d = hypot(dx, dz);
        if (carV > 5 && d < 1.5) { a.dead = true; return; }
        if (d < reach) {                                                                  // susto: corre pela rua, no sentido que se afasta
            const P = RoadPlan.at(e, a.s, this._sp);
            a.flee = 1.2 + Math.random() * 0.8; a.state = 'walk'; a.t = 0; a.dir = Math.sign(dx * P.tx + dz * P.tz) || a.dir;
        }
        let v = 0;
        if (a.flee > 0) { a.flee -= dt; v = StreetDogs.V * StreetDogs.RUN; }
        else {
            a.t -= dt;
            if (a.t <= 0) {
                const r = Math.random();
                if (r < 0.3) { a.state = 'rest'; a.t = 8 + Math.random() * 18; }
                else if (r < 0.5) { a.state = 'graze'; a.t = 2 + Math.random() * 6; }
                else if (r < 0.65) { a.state = 'idle'; a.t = 1 + Math.random() * 3; a.h += (Math.random() - 0.5) * 1.2; }
                else { a.state = 'walk'; a.t = 5 + Math.random() * 12; a.dir = Math.random() < 0.5 ? -1 : 1; a.goal = a.s + a.dir * (4 + Math.random() * 14); }
            }
            if (a.state === 'walk') { if ((a.goal - a.s) * a.dir <= 0) { a.state = 'graze'; a.t = 1 + Math.random() * 3; } else v = StreetDogs.V; }
        }
        if (v > 0) {
            a.s += a.dir * v * dt;
            if (a.s < 0.5 || a.s > e.len - 0.5) { a.s = Math.max(0.5, Math.min(e.len - 0.5, a.s)); a.dir = -a.dir; if (a.flee <= 0) a.t = 0; }
            const P = this._pos(a), to = Math.atan2(P.tx * a.dir, P.tz * a.dir) - a.h, da = Math.atan2(Math.sin(to), Math.cos(to));
            a.h += Math.max(-6 * dt, Math.min(6 * dt, da));
        }
        // POSE: a fase do passo anda com a distância; andar, correr, farejar e deitar entram aos poucos
        const k = (x, to, r) => x + (to - x) * Math.min(1, dt * r);
        a.run = k(a.run, a.flee > 0 ? 1 : 0, 4); a.mv = k(a.mv, v > 0 ? 1 : 0, 6);
        a.gz = k(a.gz, a.state === 'graze' && !v ? 1 : 0, 2.5); a.rs = k(a.rs, a.state === 'rest' && !v ? 1 : 0, 1.6);
        a.ph = (a.ph + dt * v / (StreetDogs.STRIDE * (1 + 0.7 * a.run)) * Math.PI * 2) % (Math.PI * 200);
    }
}
