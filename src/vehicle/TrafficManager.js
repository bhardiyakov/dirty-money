// ============================================================================
// TrafficManager — o trânsito da cidade.
//   - cria carros em circulação (IA em faixas, mão direita) e carros estacionados;
//   - monta, a cada frame, a lista de OBSTÁCULOS que a IA enxerga (carros, policiais,
//     pedestres e o jogador a pé);
//   - remove da pista carros abandonados quando o jogador se afasta;
//   - conta/registra buzinas (HUD e testes).
// Todos os carros civis (circulando, estacionados, abandonados) ficam em
// vehicleManager.vehicles: qualquer um pode ser roubado.
// ============================================================================

class TrafficManager {
    constructor(scene, physics, vehicleManager, carLib, signals, shadowGenerator) {
        this.scene = scene;
        this.physics = physics;
        this.vm = vehicleManager;
        this.carLib = carLib;
        this.signals = signals;
        this.shadow = shadowGenerator;

        this.env = { obstacles: [], signals, grid: new SpatialHash(16) };       // grid: obstáculos por célula (a IA só olha a vizinhança)
        signals.grid = this.env.grid;                                            // (o pedestre também: a brecha para atravessar onde não há semáforo)
        this._pool = [];          // objetos de obstáculo reaproveitados (sem lixo por frame)
        this.honks = 0;
        this.lastHonk = null;
        this._nextId = 100;
    }

    // ------------------------------------------------------------------- spawn
    // O mundo é grande: o trânsito só existe na BOLHA ACORDADA em volta da câmera (Zones.ar). Carro novo/reciclado nasce numa rua entre a
    // borda da tela no zoom máximo (Zones.sr) e a borda da bolha — fora da tela, já acordado, entrando na cena; quem sai da bolha
    // dorme e é reciclado para essa faixa (_recycle).
    focus() { return this.game ? this.game.camera.target : { x: 0, z: 0 }; }
    ring(min = Zones.sr, max = Zones.ar - 6) { const f = this.focus(); return { x: f.x, z: f.z, rMin: Math.min(min, max - 10), rMax: max }; }
    // Quantidades do Config valiam para o raio antigo (recycleDist ~205 u); na bolha menor, escala pela área para manter a densidade na tela.
    static scaled(n) { return n > 0 ? Math.max(1, Math.round(n * Math.min(1, (Zones.ar / Config.traffic.recycleDist) ** 2))) : 0; }

    // Quão "movimentado" é o lugar (0..1): aceita o ponto com essa probabilidade. Cidade cheia; favela e estradas vazias.
    _density(x, z) {
        const n = RoadPlan.nearestRoadPoint(x, z, 30);
        if (!n) return 0.2;
        switch (n.edge.cls) { case 'city': case 'ave': case 'exp': return 1; case 'isl': case 'via': return 0.8; case 'bridge': return 0.7; case 'ramp': case 'fav': return 0.5; case 'hwy': return 0.45; case 'trail': return 0.1; default: return 0.25; }
    }

    // Que carro aparece aqui: centro e ilha = carros de todo tipo (esportivos, SUVs, táxis); favela e estradas de terra =
    // carros velhos e populares (compactos, picapes, vans) de tinta desbotada; campo = picapes e utilitários.
    _carMix(p) {
        const n = RoadPlan.nearestRoadPoint(p.x, p.z, 30), cls = n ? n.edge.cls : 'city', r = Math.random();
        const W = (table) => { let t = Math.random() * table.reduce((s, e) => s + e[1], 0); for (const [k, w] of table) { t -= w; if (t <= 0) return k; } return table[0][0]; };
        const civil = [0, 1, 3, 4, 5, 7, 8, 9], old = [13, 14, 15, 16, 17, 18];
        const lux = () => ({ model: W([['sports', 34], ['super', 14], ['suv', 34], ['sedan', 18]]), paint: civil[Math.floor(Math.random() * civil.length)], old: false });
        if (cls === 'fav' && typeof NightLife !== 'undefined' && NightLife.on && NightLife.near(p.x, p.z, 30) && r < 0.6) return lux();      // a festa do Mirante: carrão de playboy
        if (typeof Bairros !== 'undefined' && Bairros.zoneAt(p.x, p.z) === 'serra' && r < 0.75) return lux();                             // Alto da Serra: carro de rico
        if (cls === 'fav') return { model: W([['old', 34], ['hatch', 22], ['sedan', 12], ['pickup', 16], ['van', 11], ['suv', 3], ['taxi', 5]]), paint: r < 0.85 ? old[Math.floor(Math.random() * old.length)] : civil[Math.floor(Math.random() * civil.length)], old: r < 0.85 };
        if (cls === 'dirt' || cls === 'trail') return { model: W([['pickup', 36], ['old', 24], ['hatch', 12], ['van', 12], ['sedan', 7], ['suv', 9]]), paint: r < 0.6 ? old[Math.floor(Math.random() * old.length)] : civil[Math.floor(Math.random() * civil.length)], old: r < 0.6 };
        if (cls === 'hwy') return { model: W([['pickup', 24], ['suv', 20], ['sedan', 19], ['van', 14], ['hatch', 10], ['old', 6], ['sports', 6], ['taxi', 4]]), paint: r < 0.2 ? old[Math.floor(Math.random() * old.length)] : civil[Math.floor(Math.random() * civil.length)], old: r < 0.2 };
        if (cls === 'isl' || cls === 'bridge') return { model: W([['suv', 25], ['sports', 20], ['super', 6], ['sedan', 18], ['taxi', 12], ['hatch', 8], ['pickup', 6], ['van', 6]]), paint: civil[Math.floor(Math.random() * civil.length)], old: false };
        // cidade: o coração do centro tem mais táxis, sedãs e esportivos; os bairros, mais populares
        const downtown = Math.abs(p.x) < 200 && p.z > -300 && p.z < 420;
        const model = downtown ? W([['sedan', 24], ['taxi', 22], ['suv', 14], ['sports', 12], ['super', 3], ['hatch', 12], ['van', 8], ['pickup', 5], ['old', 3]]) : W([['sedan', 24], ['hatch', 24], ['suv', 14], ['pickup', 12], ['van', 10], ['old', 12], ['taxi', 8], ['sports', 4], ['super', 1]]);
        return { model, paint: model === 'taxi' ? 2 : (r < 0.1 && !downtown ? old[Math.floor(Math.random() * old.length)] : civil[Math.floor(Math.random() * civil.length)]), old: false };
    }

    // avoid: { x, z, r } — não nascer a menos de r desse ponto (carro novo no lugar de uma carcaça, fora da tela).
    // near: { x, z, rMin, rMax } (padrão: o anel em volta do foco). at: { point, d } — num lugar certo (world/ParkingZones.js).
    _spawnCar(mode, avoid = null, near = this.ring(), at = null) {
        const id = this._nextId++;
        let place = at;
        for (let tries = 0; tries < 60 && !place; tries++) {
            const cand = mode === 'drive' ? RoadNet.randomLanePoint(14, near) : this._randomCurbSlot(near);
            if (!cand || !this._clear(cand.point.x, cand.point.z, mode === 'drive' ? 10 : 7)) continue;
            if (avoid && hypot(cand.point.x - avoid.x, cand.point.z - avoid.z) < avoid.r) continue;
            if (Math.random() > this._density(cand.point.x, cand.point.z)) continue;
            place = cand;
        }
        if (!place) return null;
        const d = place.d;
        const mix = this._carMix(place.point), old = mix.old;
        const model = this.carLib.variantOf(mix.model);                                              // classe -> modelo especifico (6 compactos, 7 antigos, 5 SUVs...)
        const sheet = this.carLib.sheet(model);                                                       // (atlas: todos prontos)
        const paint = (old || mix.model === 'taxi') ? mix.paint : this.carLib.randomPaint(model);     // cor de fabrica sorteada do modelo
        const car = new TrafficCar(this.scene, this.physics, place.point, id, sheet, paint, Math.atan2(d.dx, d.dz), this);
        if (old) { car.hp = Math.round(car.hp * 0.7); car.old = true; }                        // carro velho: já nasce judiado
        if (this.shadow) this.shadow.addShadowCaster(car.body);
        this.vm.vehicles.push(car);
        car.baseMode = mode;
        if (mode === 'drive') { car.startRoute(place.point.x, place.point.z, d, place); car.rollPassenger(); }
        else car.park();
        return car;
    }

    // Bicicleta ('bicycle') ou moto (Bikes.MOTOS): circulando (com piloto, pela IA de trânsito) ou estacionada no meio-fio
    // (sem piloto, só o veículo). avoid/near: como em _spawnCar.
    _spawnBike(kind, mode, avoid = null, near = this.ring(), courier = false) {
        const id = this._nextId++;
        let place = null;
        for (let tries = 0; tries < 60 && !place; tries++) {
            const cand = mode === 'drive' ? RoadNet.randomLanePoint(14, near) : this._randomCurbSlot(near);
            if (!cand || !this._clear(cand.point.x, cand.point.z, mode === 'drive' ? 8 : 5)) continue;
            if (avoid && hypot(cand.point.x - avoid.x, cand.point.z - avoid.z) < avoid.r) continue;
            if (Math.random() > this._density(cand.point.x, cand.point.z)) continue;
            place = cand;
        }
        if (!place) return null;
        const d = place.d, civ = this.sprites.civilianVariants;
        // paint 4 só dá a cor do corpo 3D (embaixo do sprite); a cor do quadro/roupa vem da variante de paleta.
        const bike = new TrafficCar(this.scene, this.physics, place.point, id, Bikes.sheet(this.sprites, kind, mode === 'drive' ? 'ride' : 'park', courier ? 'courier' : 'rider'), 4, Math.atan2(d.dx, d.dz), this);
        bike.baseMode = mode;
        bike.frameVariant = 2 + (id * 5) % civ;
        bike.setRider(mode === 'drive' ? 2 + (id * 7) % civ : null);
        if (this.shadow) this.shadow.addShadowCaster(bike.body);
        this.vm.vehicles.push(bike);
        if (mode === 'drive') bike.startRoute(place.point.x, place.point.z, d, place); else bike.park();
        return bike;
    }

    // Entregador de aplicativo: moto circulando com piloto de baú vermelho, guiada por Couriers (restaurante → cliente).
    _spawnCourier(avoid = null, near = this.ring()) {
        const bike = this._spawnBike('moto', 'drive', avoid, near, true);              // (a moto de rua com o baú)
        if (!bike) return null;
        Couriers.make(bike);
        return bike;
    }

    // Carcaça que cumpriu o papel (fora da tela): some, e entra outro veículo no lugar, longe do jogador.
    removeWreck(car) {
        const i = this.vm.vehicles.indexOf(car);
        if (i < 0) return;
        this.vm.vehicles.splice(i, 1);
        if (car.clearDeadDriver) car.clearDeadDriver();
        if (this.game && this.game.doors) this.game.doors.reset(car);
        if (this.game) this.game.carLights.release(car);
        car.dispose(this.shadow);
        const f = this.focus();
        const avoid = { x: f.x, z: f.z, r: 90 };
        if (car.courier) this._spawnCourier(avoid);
        else if (car.isBike) this._spawnBike(car.spec.id, car.baseMode || 'drive', avoid);
        else this._spawnCar(car.baseMode || 'drive', avoid);
    }

    spawn(count = Config.traffic.count, parked = Config.traffic.parked) {
        const T = Config.traffic, S = TrafficManager.scaled, r = this.ring(40);
        for (let i = 0; i < S(count); i++) this._spawnCar('drive', null, r);
        for (let i = 0; i < S(parked); i++) this._spawnCar('parked', null, r);
        if (this.sprites) {
            for (let i = 0; i < S(T.motos); i++) this._spawnBike(Bikes.pickMoto(), 'drive', null, r);
            for (let i = 0; i < S(T.motosParked); i++) this._spawnBike(Bikes.pickMoto(), 'parked', null, r);
            for (let i = 0; i < S(T.bicycles); i++) this._spawnBike('bicycle', 'drive', null, r);
            for (let i = 0; i < S(T.bicyclesParked); i++) this._spawnBike('bicycle', 'parked', null, r);
            for (let i = 0; i < S(T.couriers || 0); i++) this._spawnCourier(null, r);
        }
    }

    // Nenhum carro/sólido num raio r do ponto?
    _clear(x, z, r) {
        for (const c of this.vm.vehicles) {
            const p = c.position;
            if (hypot(p.x - x, p.z - z) < r) return false;
        }
        return true;
    }

    // Vaga na rua, onde a seção da via tem lugar para carro parado (RoadNet.stands), longe de cruzamentos e de pontos de ônibus.
    _randomCurbSlot(near = null) {
        const P = RoadPlan;
        let e;
        if (near) {
            const S = P.CELL, i = Math.floor((near.x - near.rMax) / S) + Math.floor(Math.random() * (Math.floor((near.x + near.rMax) / S) - Math.floor((near.x - near.rMax) / S) + 1));
            const j = Math.floor((near.z - near.rMax) / S) + Math.floor(Math.random() * (Math.floor((near.z + near.rMax) / S) - Math.floor((near.z - near.rMax) / S) + 1));
            const c = P._eg.get(P._key(i, j));
            if (!c || !c.length) return null;
            e = c[Math.floor(Math.random() * c.length)];
        } else e = P.randomEdge();
        if (!e || e.len < 36 || e.cls === 'trail') return null;
        const stands = RoadNet.stands(e), b = stands[Math.floor(Math.random() * stands.length)];
        if (!b) return null;                                                           // (via onde não se estaciona)
        const lo = Math.max(17, e.cutA + 8), t = lo + Math.random() * (e.len - Math.max(17, e.cutB + 8) - lo), p = P.at(e, t);
        if (t < lo || P.inTunnel(e, t)) return null;                                             // (no túnel o meio-fio é a parede)
        const d = { dx: p.tx * b.way, dz: p.tz * b.way }, x = p.x + p.tz * b.r, z = p.z - p.tx * b.r;                        // na faixa de estacionamento (rua do morro: fora da pista estreita)
        if (e.cls === 'fav' && !Favelas.roomForCar(x, z, d.dx, d.dz)) return null;
        if (StreetDetail.busStops && StreetDetail.busStops.some((s) => hypot(s.x - x, s.z - z) < 12)) return null;          // (CTB, art. 181, XIII: a 10 m do ponto de ônibus)
        if (ParkingZones.near(x, z, 30)) return null;                                 // (as vagas pintadas têm os carros delas)
        if (near) { const r = hypot(x - near.x, z - near.z); if (r < near.rMin || r > near.rMax) return null; }
        if (CityGrid.intersectionNear(x, z, 17)) return null;
        return { point: { x, z }, d };
    }

    // ---------------------------------------------------------------- obstáculos
    _push(i, kind, x, z, vx, vz, ref, half, hw) {
        let o = this._pool[i];
        if (!o) o = this._pool[i] = {};
        o.kind = kind; o.x = x; o.z = z; o.vx = vx; o.vz = vz; o.ref = ref; o.half = half; o.hw = hw; o.layer = (ref && ref.layer) || 0;
        return o;
    }

    // Grade de obstáculos (carros e pedestres) que a IA consulta. Refeita a cada quadro, sem closures nem objetos novos (pool), e
    // sem ler a velocidade no Havok de quem está estacionado (é zero) — com ~140 carros era ~0,8 ms por quadro.
    _buildObstacles(game) {
        const out = this.env.obstacles, G = this.env.grid;
        G.clear();
        let n = 0;
        const car = (c) => {
            const p = c.position, still = (c.mode === 'parked' && !c.controlled) || c._asleep;
            // Velocidade: ler no Havok custa ~2 µs (e cria um array); longe da tela a IA é grosseira (roda a cada 5 quadros), então
            // vale a última lida (c._vel) — perto da tela, a de agora.
            const v = still ? null : (Zones.near(p.x, p.z, 60) ? c.velocity : c._vel);
            const o = this._push(n, 'car', p.x, p.z, v ? v.x : 0, v ? v.z : 0, c, c.halfLen, c.halfW);
            out[n++] = o; G.insert(o, o.x, o.z);
        };
        const ped = (e) => {
            const p = e.position, o = this._push(n, 'ped', p.x, p.z, 0, 0, e, 0.4, 0.4);
            o.layer = Vehicle.layerOfLevel(Vehicle.levelOf(e));          // (no viaduto: camada 1 | nadando sob a ponte: -1, ninguém da pista o vê)
            out[n++] = o; G.insert(o, o.x, o.z);
        };
        for (const c of this.vm.vehicles) car(c);
        if (game.policeManager) {
            for (const c of game.policeManager.cars) car(c);
            for (const o of game.policeManager.officers) ped(o);
        }
        if (game.npcManager) for (const npc of game.npcManager.npcs) if (npc.alive) ped(npc);
        if (game.mode !== 'car' && !game.motoRide) ped(game.player);
        // as motos fora da física (a corrida do mototáxi, com o jogador na garupa, e os mototáxis do morro): os carros freiam atrás delas
        // e não as atravessam
        const moto = (x, z, h, v, ref) => { const o = this._push(n, 'car', x, z, Math.sin(h) * v, Math.cos(h) * v, ref, 1.0, 0.45); out[n++] = o; G.insert(o, o.x, o.z); };
        if (game.motoRide && game.motoRide.hx !== undefined) moto(game.motoRide.hx, game.motoRide.hz, game.motoRide.heading, game.motoRide.v, game.motoRide);
        if (game.motoTaxis) for (const m of game.motoTaxis.list) if (m.hx !== undefined && !m.down) moto(m.hx, m.hz, m.heading, m.v, m);
        // obras na pista (RoadWorks): a faixa fechada é um "carro parado" comprido — a IA reduz, buzina e passa pela faixa ao lado
        if (typeof RoadWorks !== 'undefined') for (const w of RoadWorks.list) if (w.obs) { const o = this._push(n, 'car', w.obs.x, w.obs.z, 0, 0, w, w.obs.half, w.obs.hw); out[n++] = o; G.insert(o, o.x, o.z); }
        out.length = n;
    }

    // ------------------------------------------------------------------- frame
    update(dt, game) {
        this.game = game;
        this._buildObstacles(game);
        const env = this.env;
        const pp = game.mode === 'car' && game.activeCar ? game.activeCar.position : game.player.position;

        // Zonas (ver core/Spatial.js): carro comum na tela roda a IA todo quadro; perto da tela, a cada 2; longe ("dormindo"), a cada 5,
        // com o dt somado. A física do Havok continua andando todo quadro com a velocidade que a IA deixou. Fora da bolha: dorme (abaixo).
        let asleepN = 0;
        // Vehicle budget (vehicle/VehicleBudget.js): only the closest N inside the sim radius keep a live rigid body.
        if (typeof VehicleBudget !== 'undefined') VehicleBudget.plan(this.vm.vehicles, pp.x, pp.z, dt);
        for (const car of this.vm.vehicles) {
            const calm = !car.controlled && !car.hold && !car.wrecked && !(car.burning > 0) && !car.tumble && car.mode !== 'abandoned' && !car.ignoreSignals;
            // Fora da BOLHA ACORDADA (2× a visão máxima): dorme — sem IA, sem física, sem sprite. Acorda ao entrar nela (fora da tela).
            if (calm && Zones.asleep(car.position.x, car.position.z)) { car._budgetSleep = false; if (car._asleep) car.sleepTick(); else car.sleep(); asleepN++; continue; }
            // Over budget and out of sight: no rigid-body simulation (the body goes inactive), and it is not recycled for this.
            if (calm && typeof VehicleBudget !== 'undefined' && VehicleBudget.overBudget(car)) { car._budgetSleep = true; if (car._asleep) car.sleepTick(); else car.sleep(); continue; }
            car._budgetSleep = false;
            if (car._asleep) car.wake();
            if (calm) {
                const tier = Zones.tierSeen(car.position.x, car.position.z, pp.x, pp.z, 35);
                if (tier > 0) {
                    car._lodDt = (car._lodDt || 0) + dt;
                    if (!Zones.every(car.id, tier, car.mode === 'parked' ? 6 : 2, car.mode === 'parked' ? 15 : 5)) continue;      // estacionado: quase nada a fazer
                    const d = Math.min(car._lodDt, car.mode === 'parked' ? 0.5 : 0.2);
                    if (car.courier) Couriers.update(car, d);
                    car.update(d, env); car._lodDt = 0;
                    continue;
                }
                // NA TELA mas longe do jogador (aparelho fraco — Config.perf.halfFar): a IA a cada 2 quadros, com o dt somado; o desenho
                // segue o corpo do Havok todo quadro (syncVisual), então o carro anda liso — só a decisão de volante/freio é a 15 Hz.
                if (Config.perf.halfFar && car.mode === 'drive' && !car.courier) {
                    const dx = car.position.x - pp.x, dz = car.position.z - pp.z;
                    const hR = (Config.perf.halfFarR || 22) + 3;
                    if (dx * dx + dz * dz > hR * hR && ((Zones.frame + (car.id | 0)) & 1)) { car._lodDt = (car._lodDt || 0) + dt; car.syncVisual(dt); continue; }
                }
                const d0 = dt + (car._lodDt || 0);
                car._lodDt = 0;
                if (car.courier) Couriers.update(car, Math.min(d0, 0.1));
                car.update(Math.min(d0, 0.1), env);
                if (car.mode === 'drive' && !car.keep && car.stuck > 25 && hypot(car.position.x - pp.x, car.position.z - pp.z) > 30 && Zones.hidden(car.position.x, car.position.z, 4)) this._relocate(car, 'drive');
                if (car.mode === 'abandoned' && !car.keep && hypot(car.position.x - pp.x, car.position.z - pp.z) > Config.traffic.abandonDist && Zones.hidden(car.position.x, car.position.z, 4)) this._relocate(car, 'parked');
                continue;
            }
            if (car.courier) Couriers.update(car, dt);
            car.update(dt, env);

            // Carro largado na pista: some (vira estacionado em outra vaga) quando o jogador se afasta.
            // (só some fora da tela ou além do esmaecer da vida — Zones.hidden: nunca na frente de quem olha)
            if (car.mode === 'abandoned' && !car.keep && hypot(car.position.x - pp.x, car.position.z - pp.z) > Config.traffic.abandonDist && Zones.hidden(car.position.x, car.position.z, 4)) {      // (seus carros e os de vitrine: Garage/Dealers cuidam)
                this._relocate(car, 'parked');
            }
            // Preso por tempo demais sem motivo: reposiciona longe do jogador.
            if (car.mode === 'drive' && !car.keep && car.stuck > 25 && hypot(car.position.x - pp.x, car.position.z - pp.z) > 30 && Zones.hidden(car.position.x, car.position.z, 4)) {
                this._relocate(car, 'drive');
            }
        }
        this._asleepN = asleepN;
        this._recycle(dt, pp);
        this._rainCars(dt);
        this._thin(dt);
    }

    // MENOS CARROS (qualidade automática com o processador no limite — AutoQuality 'carros'): os carros circulando do trânsito ficam em
    // thinK do normal; os que sobram saem um por segundo, sempre longe da tela (adormecidos ou fora da bolha acordada), como os extras
    // da chuva. Nunca: o que você dirige ou mexe, os seus e os de vitrine (keep), ônibus, ambulância, motoboys, motos e bicicletas.
    _thin(dt) {
        const K = Math.min(this.thinK === undefined ? 1 : this.thinK, typeof Life !== 'undefined' ? Life.thinK() : 1);      // (e a vida da cidade)
        if (!(K < 1) && !(this._cut > 0)) return;
        this._thT = (this._thT || 0) - dt;
        if (this._thT > 0) return;
        this._thT = 1;
        const L = this.vm.vehicles.filter((c) => c.baseMode === 'drive' && !c.keep && !c.courier && !c.isBike && !c._rainExtra && c instanceof TrafficCar);
        const want = Math.round(TrafficManager.scaled(Config.traffic.count) * K);
        if (L.length < want && this._cut > 0) {                           // (a vida subiu de novo: os que saíram voltam, um por segundo, fora da tela)
            if (this._spawnCar('drive')) { this._cut--; this.regrown = (this.regrown || 0) + 1; }
            return;
        }
        if (L.length <= want) return;
        const pp = this.focus();
        const c = L.find((q) => !q.controlled && !q.hold && !q.cutoff && !q.wrecked && !(q.burning > 0) && (q._asleep || hypot(q.position.x - pp.x, q.position.z - pp.z) > Zones.sr + 15));
        if (!c) return;
        const i = this.vm.vehicles.indexOf(c);
        if (i >= 0) this.vm.vehicles.splice(i, 1);
        if (this.game && this.game.doors) this.game.doors.reset(c);
        if (this.game) this.game.carLights.release(c);
        c.dispose(this.shadow);
        this.thinned = (this.thinned || 0) + 1;
        this._cut = (this._cut || 0) + 1;
    }

    // CHUVA e HORA DO RUSH = TRÂNSITO PESADO: na chuva, quem andaria a pé vai de carro; no rush, o Centro e o comércio enchem
    // (Population.cars acima de 1, conforme a vida da cidade) — entram carros a mais (até rainExtra × a frota, conforme a força da chuva),
    // um por segundo, nas vias fora da tela; e os motoristas andam mais devagar (Weather.trafficMul). A chuva passou: os extras saem
    // aos poucos, sempre longe da tela (fora da bolha acordada ou dormindo).
    _rainCars(dt) {
        this._rcT = (this._rcT || 0) - dt;
        if (this._rcT > 0) return;
        this._rcT = 1;
        const W = typeof Weather !== 'undefined' && Weather.cur, rain = W ? W.k : 0, base = TrafficManager.scaled(Config.traffic.count);
        const F = this.focus(), rush = Math.max(0, Population.cars(F.x, F.z) * RioTraffic.densityMul() - 1) * Life.mul() * Math.min(1, this.thinK === undefined ? 1 : this.thinK);
        const want = Math.round(base * Math.max(rain > 0.2 ? (Config.traffic.rainExtra || 0.5) * Math.min(1, rain / 0.7) : 0, rush));
        const L = (this.rainList = (this.rainList || []).filter((c) => this.vm.vehicles.includes(c) && !c.destroyed));
        this.rainWant = want;
        if (L.length < want) {
            const c = this._spawnCar('drive');
            if (c) { c._rainExtra = true; L.push(c); }
            return;
        }
        if (L.length > want) {
            const pp = this.focus();
            const c = L.find((q) => !q.controlled && !q.hold && !q.keep && !q.cutoff && (q._asleep || hypot(q.position.x - pp.x, q.position.z - pp.z) > Zones.sr + 15));
            if (!c) return;
            L.splice(L.indexOf(c), 1);
            const i = this.vm.vehicles.indexOf(c);
            if (i >= 0) this.vm.vehicles.splice(i, 1);
            if (this.game && this.game.doors) this.game.doors.reset(c);
            if (this.game) this.game.carLights.release(c);
            c.dispose(this.shadow);
        }
    }

    // Reposiciona o veículo numa via/vaga do anel em volta do foco (fora da tela). Devolve true se achou lugar.
    _relocate(car, mode, near = this.ring()) {
        for (let tries = 0; tries < 40; tries++) {
            const cand = mode === 'drive' ? RoadNet.randomLanePoint(14, near) : this._randomCurbSlot(near);
            if (!cand || !this._clear(cand.point.x, cand.point.z, 9)) continue;
            if (Math.random() > this._density(cand.point.x, cand.point.z) * Math.min(1, Population.cars(cand.point.x, cand.point.z))) continue;
            car.teleport(cand.point.x, cand.point.z, Math.atan2(cand.d.dx, cand.d.dz));
            car.stuck = 0; car.blocked = 0;
            if (car.clearDeadDriver) car.clearDeadDriver();                     // (outro carro, outro motorista: sem corpo nem buzina presa)
            car.fixGlass();
            if (this.game && this.game.doors) this.game.doors.reset(car);        // (porta aberta/alarme não vão junto)
            if (mode === 'drive') { car.mode = 'drive'; car.startRoute(cand.point.x, cand.point.z, cand.d, cand); if (car.rollPassenger) car.rollPassenger(); }
            else car.park();
            return true;
        }
        return false;
    }

    // Quantos carros ainda cabem rodando em volta do jogador NESTA hora e NESTE distrito (Population.cars). Os que passam disso não são
    // descartados: ficam dormindo fora da bolha, prontos para quando o movimento subir.
    _quota(pp) {
        let on = 0, all = 0;
        for (const c of this.vm.vehicles) if (c.baseMode === 'drive' && !c.controlled && !c.keep && !c._rainExtra) { all++; if (!c._asleep) on++; }
        return Math.ceil(all * Math.min(1, Population.cars(pp.x, pp.z) * RioTraffic.densityMul())) - on;
    }

    // Recicla o trânsito: quem ficou para trás (> recycleDist do jogador) é trocado por OUTRO veículo, do tipo certo para o
    // lugar onde aparece (carro de luxo no centro, calhambeque na favela), numa via perto do jogador, fora da tela.
    _recycle(dt, pp) {
        this._recT = (this._recT || 0) - dt;
        if (this._recT > 0) return;
        this._recT = 1 / Config.traffic.relocPerSec / ((this._asleepN || 0) > 6 ? 4 : 1);      // muitos adormecidos (teleporte, respawn): repovoa 4× mais rápido, 1 por vez
        const quota = this._quota(pp);
        const far = Zones.ar + 10, far2 = far * far;                         // saiu da bolha acordada (e um pouco mais): recicla
        for (const car of this.vm.vehicles) {
            if (car.controlled || car.hold || car.keep || car.cutoff || car.wrecked || car.burning > 0 || car.mode === 'abandoned') continue;      // (keep: seus carros e os de vitrine; cutoff: o da fechada)
            if (!car._asleep || car._budgetSleep) {                             // adormecido = saiu da bolha (fica parado na borda): recicla já (budget sleep: only by distance)
                const dx = car.position.x - pp.x, dz = car.position.z - pp.z;
                if (dx * dx + dz * dz < far2) continue;
            }
            const mode = car.baseMode === 'parked' ? 'parked' : 'drive';
            if (mode === 'drive' && quota <= 0) continue;                        // (a rua já tem os carros desta hora: ele espera dormindo)
            // (aparelho fraco: 3 de cada 4 vezes o MESMO veículo vai para o anel — teleporte, quase de graça; criar um novo é montar corpo do
            // Havok e modelo 3D, ~15 ms de uma vez no ×2. O tipo do lugar ainda vem a cada 4ª troca.)
            // (em alta velocidade — core/Rush.js — o mesmo, em qualquer aparelho e com os motoboys)
            if (Rush.on) { if (this._relocate(car, mode) && car.courier) Couriers._next(car); return; }
            if (Config.perf.halfFar && !car.courier && ((this._recN = (this._recN | 0) + 1) & 3) !== 0) { this._relocate(car, mode); return; }
            const fresh = car.courier ? this._spawnCourier() : car.isBike ? this._spawnBike(car.spec.id, mode) : this._spawnCar(mode);
            if (!fresh) { this._relocate(car, mode); return; }                 // sem lugar para o novo: ao menos reposiciona este
            const i = this.vm.vehicles.indexOf(car);
            if (i >= 0) this.vm.vehicles.splice(i, 1);
            if (this.game && this.game.doors) this.game.doors.reset(car);
            if (this.game) this.game.carLights.release(car);
            car.dispose(this.shadow);
            return;                                                             // um por vez (sem engasgo)
        }
    }

    onHonk(car, why, info) {
        this.honks++;
        const p = car.position;
        this.lastHonk = { id: car.id, why, reason: car.reason, at: [+p.x.toFixed(0), +p.z.toFixed(0)], info, t: performance.now() };
        (this.honkLog || (this.honkLog = [])).push(this.lastHonk);
        if (this.honkLog.length > 60) this.honkLog.shift();
    }
}
