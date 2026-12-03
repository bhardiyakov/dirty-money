// ============================================================================
// Fechada — o "freio" do mundo quando o jogador corre mais do que ele consegue acompanhar.
//
// A vida (pessoas, trânsito, detalhe do chão) existe num raio em volta da câmera (Zones.lifeB, ~120 m no High) e entra e sai esmaecendo
// na borda dele (Char3D, CarArt3D). Em alta velocidade o jogador atravessa esse raio em 2–3 s: a rua à frente chega antes de o mundo
// terminar de aparecer. Quando isso não dá mais para disfarçar — o raio passa em menos de edgeTime s (e acima de minSpeed m/s), por hold
// s seguidos —, um motorista à frente FECHA o jogador (como nos jogos da Rockstar): vem para a frente dele, mete o pé no freio, pisca o
// alerta e buzina. Ou o jogador freia, ou bate — e o mundo se recompõe enquanto ele se recupera.
//
//   1. ESCOLHE um carro do trânsito à frente, no mesmo sentido, perto da linha do jogador (até lifeB + 20 m); não tendo, PLANTA um:
//      um carro do trânsito longe da tela (Zones.hidden) vai para a faixa da via à frente, além do esmaecer (entra pontilhado, ao longe).
//   2. CHEGA: o carro segue a rota devagar (approach m/s) — o jogador o alcança depressa.
//   3. FECHA: a react s do jogador, o carro vai para a linha dele (TrafficCar.lat: a mesma faixa, ou a contrária se ele estiver
//      ultrapassando) e freia até parar (TrafficCar.cutoff.vt = 0), com o pisca-alerta e a buzina.
//   4. ACABA quando o jogador fica abaixo de stopSpeed m/s por 1 s (parou ou bateu), passa do carro, troca de veículo ou em hold+8 s;
//      depois, cooldown s sem outra. Nunca em corrida (StreetRacing), de barco, avião ou helicóptero, nem em interiores.
//
// Config.traffic.cutoff; ?fechada=0 desliga. Fechada.stats para o painel e os testes.
// ============================================================================

const Fechada = {
    off: typeof location !== 'undefined' && /[?&]fechada=0\b/.test(location.search),
    cur: null,                     // { car, phase: 'chega' | 'fecha', t, slow }
    stats: { tries: 0, picked: 0, planted: 0, cuts: 0, stopped: 0, passed: 0, aborted: 0, last: null },
    _fast: 0,
    _cd: 0,
    _f: { x: 0, z: 1 },

    get C() { return (Config.traffic && Config.traffic.cutoff) || {}; },
    // A velocidade a partir da qual o raio da vida não acompanha (m/s).
    limit() {
        const C = this.C, B = typeof Zones !== 'undefined' ? Zones.lifeB : 1e9;
        return Math.max(C.minSpeed || 30, B / (C.edgeTime || 3.4));
    },

    update(dt, game) {
        const C = this.C;
        if (this.off || C.on === false) return;
        this._cd = Math.max(0, this._cd - dt);
        const car = game && game.mode === 'car' ? game.activeCar : null;
        const ok = !!car && !car.isBoat && !car.isPlane && !car.isChopper && !car.destroyed && Zones.lifeB < 1e8
            && !(typeof StreetRacing !== 'undefined' && StreetRacing.racing) && !(typeof Interiors !== 'undefined' && Interiors.active);
        if (!ok) { this._fast = 0; if (this.cur) this._end('aborted'); return; }
        const v = car.velocity, sp = Math.hypot(v.x, v.z);
        if (sp > 3) { this._f.x = v.x / sp; this._f.z = v.z / sp; }
        if (this.cur) { if (game.traffic) this._tick(dt, car, sp, game.traffic); else this._end('aborted'); return; }
        this._fast = sp >= this.limit() ? this._fast + dt : 0;
        if (this._fast < (C.hold || 2) || this._cd > 0 || !game.traffic) return;
        this._fast = 0;
        this.stats.tries++;
        const c = this._pick(game.traffic, car) || this._plant(game.traffic, car);
        if (!c) { this._cd = 2; return; }                               // (nada à frente nem para plantar: tenta de novo daqui a pouco)
        this.cur = { car: c, phase: 'chega', t: 0, slow: 0 };
        c.cutoff = { vt: C.approach || 9 };
        this.stats.last = { id: c.id, at: [Math.round(c.position.x), Math.round(c.position.z)], speed: +sp.toFixed(1), t: performance.now() };
    },

    // Um carro do trânsito que pode fechar: dirigindo pela IA, inteiro, nem seu, nem ônibus/entregador/moto, nem viatura.
    _able(c) {
        return c instanceof TrafficCar && c.mode === 'drive' && !c.controlled && !c.hold && !c.keep && !c.courier && !c.isBike && !c.wrecked
            && !(c.burning > 0) && !c.ignoreSignals && !c.stopAhead && !c.cutoff && !c.destroyed && !c.tumble;
    },
    // À frente, no mesmo sentido, perto da linha do jogador: o mais perto do ponto ideal (o jogador chega nele em ~react + 1 s).
    _pick(T, car) {
        const p = car.position, f = this._f, B = Zones.lifeB, C = this.C, sp = Math.max(10, Math.hypot(car.velocity.x, car.velocity.z));
        const ideal = sp * ((C.react || 2.3) + 1), g = this._g || (this._g = new BABYLON.Vector3());
        let best = null, bs = Infinity;
        for (const c of T.vm.vehicles) {
            if (!this._able(c) || c._asleep) continue;
            const dx = c.position.x - p.x, dz = c.position.z - p.z, along = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x);
            if (along < 30 || along > B + 20 || side > 9) continue;
            c.fwdToRef(g);
            if (g.x * f.x + g.z * f.z < 0.6) continue;
            const s = Math.abs(along - ideal) + side * 3;
            if (s < bs) { bs = s; best = c; }
        }
        if (best) this.stats.picked++;
        return best;
    },
    // Ninguém à frente: um carro do trânsito longe da tela vai para a faixa da via à frente, além do esmaecer da vida.
    _plant(T, car) {
        const p = car.position, f = this._f, B = Zones.lifeB;
        let lane = null;
        for (const k of [12, 24, 4]) {
            const x = p.x + f.x * (B + k), z = p.z + f.z * (B + k), s = RoadNet.snapToLane(x, z, f.x, f.z);
            if (!s || s.d.dx * f.x + s.d.dz * f.z < 0.6 || !T._clear(s.point.x, s.point.z, 9)) continue;
            if ((s.point.x - p.x) * f.x + (s.point.z - p.z) * f.z < B - 6) continue;
            lane = s; break;
        }
        if (!lane) return null;
        let c = null, far = -1;
        for (const q of T.vm.vehicles) {
            if (!this._able(q) || !Zones.hidden(q.position.x, q.position.z, 4)) continue;
            const d = Math.hypot(q.position.x - p.x, q.position.z - p.z);
            if (d > 40 && d > far) { far = d; c = q; }
        }
        if (!c) return null;
        if (c._asleep) c.wake();                 // (adormecido longe: acorda antes do salto — o reciclador leva quem dorme)
        c.teleport(lane.point.x, lane.point.z, Math.atan2(lane.d.dx, lane.d.dz));
        c.stuck = 0; c.blocked = 0; c.detour = null; c.lat = c.latTarget = 0;
        c.mode = 'drive'; c.startRoute(lane.point.x, lane.point.z, lane.d, lane);
        this.stats.planted++;
        return c;
    },

    _tick(dt, car, sp, T) {
        const S = this.cur, c = S.car, C = this.C;
        S.t += dt;
        // o carro ainda é da fechada? (batido, largado, reciclado ou tomado pelo jogador: não)
        const live = !!c && !c.destroyed && !c.controlled && !c.wrecked && c.mode === 'drive' && !!c.cutoff && T.vm.vehicles.indexOf(c) >= 0;
        const p = car.position, f = this._f;
        if (S.phase === 'chega') {
            if (!live) { this._end('aborted', !c || c.destroyed ? 'sumiu' : c.controlled ? 'tomado' : c.wrecked ? 'batido' : T.vm.vehicles.indexOf(c) < 0 ? 'reciclado' : 'modo ' + c.mode); return; }
            const dx = c.position.x - p.x, dz = c.position.z - p.z, along = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x);
            if (this._passed(c, p)) { this._end('passed'); return; }
            // (o jogador virou para outro lado: o carro saiu do cone à frente dele — 16 m ou ~19° do eixo; a 100 m, 7° de volante já dão 12 m)
            const wide = side > Math.max(16, along * 0.35);
            if (S.t > 14 || wide) { this._end('aborted', S.t > 14 ? 'demorou' : 'saiu da linha ' + side.toFixed(0) + ' m'); return; }
            if (along < sp * (C.react || 2.3) + 10) this._cut(c, p);
            return;
        }
        // FECHOU: daqui em diante quem decide é o jogador. Se ele bateu no carro (batido, o motorista desceu, o trânsito o levou),
        // o carro volta a ser do trânsito — e a fechada segue até o jogador parar.
        if (!live && !S.hit) { S.hit = true; this._release(c); }
        if (!S.hit && this._passed(c, p)) { this._end('passed'); return; }
        S.slow = sp < (C.stopSpeed || 8) ? S.slow + dt : 0;
        if (S.slow > 1) { this._end('stopped'); return; }
        if (S.t > 8) this._end('aborted', 'não parou');
    },
    // O jogador passou do carro: está à frente dele no sentido em que O CARRO anda (o rumo do jogador muda — desviando, rodando,
    // virando a esquina — e, medido por ele, um carro 60 m à frente parecia ter ficado para trás).
    _passed(c, p) {
        const g = this._g || (this._g = new BABYLON.Vector3());
        c.fwdToRef(g);
        return (p.x - c.position.x) * g.x + (p.z - c.position.z) * g.z > (c.halfLen || 2) + 6;
    },
    // FECHA: para a linha do jogador (TrafficCar.lat, + = esquerda da rota), freando até parar, com o alerta e a buzina.
    _cut(c, p) {
        const S = this.cur, g = this._g || (this._g = new BABYLON.Vector3());
        c.fwdToRef(g);
        const lat = (p.x - c.position.x) * -g.z + (p.z - c.position.z) * g.x;      // (o jogador à esquerda da rota do carro: +)
        c.detour = null;
        c.latTarget = Math.max(-1.6, Math.min(3.6, lat)); c.latRate = 3.5;
        c.cutoff.vt = 0;
        c.hazard = true;
        c.honkCd = 0; c.honks = 0;
        if (c.honk) c.honk('fechada', { lat: +lat.toFixed(1) });
        S.phase = 'fecha'; S.t = 0;
        this.stats.cuts++;
    },
    _end(why, detail) {
        const S = this.cur;
        this.cur = null;
        this.stats[why] = (this.stats[why] || 0) + 1;
        if (this.stats.last) { this.stats.last.end = why; if (detail) this.stats.last.why = detail; }
        this._cd = this.C.cooldown || 15;
        if (S && !S.hit) this._release(S.car);
    },
    // Devolve o carro ao trânsito (sem a fechada, de volta ao meio da faixa, sem o alerta).
    _release(c) {
        if (!c || !c.cutoff) return;
        c.cutoff = null; c.latTarget = 0; c.latRate = 1.6; c.hazard = false;
    },
};
