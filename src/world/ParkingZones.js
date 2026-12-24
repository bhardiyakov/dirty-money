// ============================================================================
// ParkingZones — os ESTACIONAMENTOS PÚBLICOS NA RUA: trechos da faixa de estacionamento (a da seção da via: RoadNet.stands) com as vagas
// pintadas, a placa de "estacionamento permitido" e muitos carros parados — quase todos em ruas DESERTAS (residencial, subúrbio, galpões),
// um ou outro numa travessa do Centro. É o ponto do flanelinha (npc/ParkingGuards.js). Determinístico: os mesmos trechos em todo jogo.
//   build(W)          (StreetDetail.build) escolhe os trechos, pinta as vagas, põe as placas e o ponto do mapa ('parking')
//   update(game, dt)  perto do jogador, enche as vagas `busy` com carros estacionados (Config.flanelinha.cars no máximo; fora da tela);
//                     longe, os mesmos carros vão para o próximo trecho — nada é criado de novo
//   near(x, z, r) · areaAt(x, z) · freeSlots(game, Z)
// Trecho Z = { id, e, x, z (o meio), ox, oz (o começo do eixo), tx, tz (direção), len, hw (meia largura da rua), slots }; vaga = { x, z, h
// (rumo do carro), dx, dz (o mesmo, em vetor), u (posição ao longo do eixo), side (1 = à direita do eixo), line (do eixo à linha de fora da
// vaga, em m), busy }.
// ============================================================================

const ParkingZones = {
    MAX: 40, GAP: 170,                 // trechos no mapa · distância mínima entre dois (m)
    PITCH: 6.6, SIDE: 6, ONE: 9,       // comprimento da vaga · vagas de cada lado, no máximo (e na rua com faixa de um lado só)
    AREA: 60,                          // a "área deles": as ruas em volta do trecho (m)
    list: [], cars: [], lost: [], _t: 0,

    // ------------------------------------------------------------------ montagem
    build(W) {
        this.list = []; this.cars = []; this.lost = [];
        const rng = Pixel.rng(70531), cand = [];
        for (const e of RoadPlan.edges) {
            if ((e.cls !== 'city' && e.cls !== 'isl') || e.layer || !RoadNet.stands(e).length || !this._straight(e)) continue;
            const m = RoadPlan.at(e, e.len / 2), kind = Population.kindAt(m.x, m.z);
            if (kind === 'favela' || kind === 'campo') continue;
            cand.push({ e, k: Population.people(m.x, m.z, 14) + rng() * 0.3 });          // (a rua mais vazia primeiro)
        }
        cand.sort((a, b) => a.k - b.k);
        for (const { e } of cand) {
            if (this.list.length >= this.MAX) break;
            const m = RoadPlan.at(e, e.len / 2);
            if (this.list.some((Z) => hypot(Z.x - m.x, Z.z - m.z) < this.GAP)) continue;
            const Z = this._zone(e, rng);
            if (Z.slots.length < 6) continue;
            Z.id = this.list.length;
            this.list.push(Z);
            this._paint(Z);
            CityGrid.addPoi({ type: 'parking', name: 'Estacionamento na rua', x: Z.x, z: Z.z });
        }
        console.log(`[VAGAS] ${this.list.length} estacionamentos de rua, ${this.list.reduce((n, Z) => n + Z.slots.length, 0)} vagas`);
    },
    // Comprida o bastante (3 vagas de cada lado) e reta de ponta a ponta.
    _straight(e) {
        const a = Math.max(0, e.cutA || 0) + 13, b = e.len - Math.max(0, e.cutB || 0) - 13, p = RoadPlan.at(e, a);
        if (b - a < this.PITCH * 3) return false;
        for (let s = a; s <= b; s += 4) { const q = RoadPlan.at(e, s); if (q.tx * p.tx + q.tz * p.tz < 0.9995) return false; }
        return true;
    },
    _zone(e, rng) {
        const B = RoadNet.stands(e), lo = Math.max(0, e.cutA || 0) + 13, hi = e.len - Math.max(0, e.cutB || 0) - 13, n = Math.min(B.length > 1 ? this.SIDE : this.ONE, Math.floor((hi - lo) / this.PITCH)), len = n * this.PITCH, s0 = (lo + hi - len) / 2;
        const o = RoadPlan.at(e, s0), tx = o.tx, tz = o.tz, ox = o.x, oz = o.z, hw = e.w / 2;
        const Z = { e, x: ox + tx * len / 2, z: oz + tz * len / 2, ox, oz, tx, tz, len, hw, slots: [] };
        for (const { r, w, way } of B) for (let k = 0; k < n; k++) {
            const u = (k + 0.5) * this.PITCH, x = ox + tx * u + tz * r, z = oz + tz * u - tx * r;
            if (!this._fits(e, s0 + u, x, z)) continue;
            Z.slots.push({ x, z, u, side: Math.sign(r), line: Math.abs(r) - w / 2, dx: tx * way, dz: tz * way, h: Math.atan2(tx * way, tz * way), busy: rng() < 0.75 });
        }
        for (const S of [...Z.slots].sort(() => rng() - 0.5)) if (Z.slots.filter((q) => !q.busy).length < 2) S.busy = false;      // (sempre sobra vaga)
        return Z;
    },
    _fits(e, s, x, z) {
        const far = (L, r) => !L || !L.some((q) => hypot(q.x - x, q.z - z) < r);
        return !RoadPlan.inTunnel(e, s) && !CityGrid.intersectionNear(x, z, 14) && far(StreetDetail.busStops, 12) && far(CityGrid.stations, 26) && far(CityGrid.chargers, 6)
            && far(StreetDetail.bumps, 3) && MapGeo.isLand(x, z);
    },
    // A linha de fora (ao longo da pista; onde RoadMarks já traça a da faixa de estacionamento, é ela) e as divisas de cada vaga; a placa nas
    // duas pontas de cada lado.
    _paint(Z) {
        const D = StreetDetail, seen = new Set(), traced = RoadMarks.lines(Z.e).filter((L) => L.kind === 'edge').map((L) => L.r);
        for (const S of Z.slots) {
            const rx = Z.tz * S.side, rz = -Z.tx * S.side, at = (u, o) => [Z.ox + Z.tx * u + rx * o, Z.oz + Z.tz * u + rz * o], B = Z.hw - S.line;
            if (!traced.some((r) => Math.abs(r - S.side * S.line) < 0.1)) D.decal('paint', ...at(S.u, S.line), Z.tx, Z.tz, 0.06, this.PITCH / 2);
            for (const u of [S.u - this.PITCH / 2, S.u + this.PITCH / 2]) {
                const k = S.side + '|' + u.toFixed(1);
                if (seen.has(k)) continue;
                seen.add(k);
                D.decal('paint', ...at(u, Z.hw - B / 2 - 0.1), rx, rz, 0.06, B / 2 - 0.1);
            }
        }
        for (const side of [1, -1]) {
            const L = Z.slots.filter((S) => S.side === side);
            if (!L.length) continue;
            const S = L.reduce((a, b) => ((b.u - a.u) * (a.dx * Z.tx + a.dz * Z.tz) < 0 ? b : a)), o = Z.hw + 0.9, u = S.u - (S.dx * Z.tx + S.dz * Z.tz) * this.PITCH / 2;      // (no começo do trecho, para quem chega)
            D.addSign(Z.ox + Z.tx * u + Z.tz * side * o, Z.oz + Z.tz * u - Z.tx * side * o, -S.dx, -S.dz, 'estac');
        }
    },

    // ------------------------------------------------------------------ consultas
    near(x, z, r) {
        let best = null, bd = r;
        for (const Z of this.list) { const d = hypot(Z.x - x, Z.z - z); if (d < bd) { bd = d; best = Z; } }
        return best;
    },
    // (x, z) no eixo do trecho: ao longo (u) e para o lado (v)
    local(Z, x, z) { const dx = x - Z.ox, dz = z - Z.oz; return { u: dx * Z.tx + dz * Z.tz, v: dx * Z.tz - dz * Z.tx }; },
    // O trecho que "manda" em quem estaciona em (x, z): dentro dele, ou encostado no meio-fio de uma rua comum a até AREA m.
    areaAt(x, z) {
        const Z = this.near(x, z, this.AREA + 24);
        if (!Z) return null;
        const { u, v } = this.local(Z, x, z);
        if (u > -4 && u < Z.len + 4 && Math.abs(v) < Z.hw + 2.5) return Z;
        const r = hypot(Z.x - x, Z.z - z) < this.AREA && RoadPlan.nearestRoadPoint(x, z, 12), e = r && r.edge;
        return e && (e.cls === 'city' || e.cls === 'isl') && r.d > e.w / 2 - 2.6 && r.d < e.w / 2 + 2.5 ? Z : null;
    },
    taken(game, S) {
        for (const c of game.traffic.vm.vehicles) {
            const dx = c.position.x - S.x, dz = c.position.z - S.z;
            if (Math.abs(dx * S.dx + dz * S.dz) < 3.6 && Math.abs(dx * S.dz - dz * S.dx) < 1.9) return c;
        }
        return null;
    },
    freeSlots(game, Z) { return Z.slots.filter((S) => !this.taken(game, S)); },

    // ------------------------------------------------------------------ os carros parados
    update(game, dt) {
        this._t -= dt;
        if (this._t > 0 || !this.list.length || !game.traffic || !game.physicsReady) return;
        this._t = 0.25;
        const F = game.camera.target, C = Config.flanelinha, L = this._last, jump = !L || hypot(F.x - L.x, F.z - L.z) > 60, far = (c, r) => hypot(c.position.x - F.x, c.position.z - F.z) > r;
        // roubado, batido ou guardado na garagem: deixa de ser daqui (e some quando ficar para trás, se não for do jogador)
        for (let i = this.cars.length - 1; i >= 0; i--) {
            const c = this.cars[i];
            if (c.mode === 'parked' && !c.controlled && !c.wrecked && !c.destroyed && !c.ownedRec && !c.hold) continue;
            this.cars.splice(i, 1); this.lost.push(c);
            if (!c.ownedRec) c.keep = false;
        }
        for (let i = this.lost.length - 1; i >= 0; i--) {
            const c = this.lost[i];
            if (c.ownedRec) this.lost.splice(i, 1);
            else if (!c.controlled && !c.hold && c !== game._lastCar && far(c, 170)) { this.lost.splice(i, 1); if (game.vehicleManager.vehicles.includes(c)) Garage.despawn(game, c); }
        }
        this._last = { x: F.x, z: F.z };
        this.fresh = jump ? 4 : Math.max(0, (this.fresh || 0) - 0.25);             // (s: ele acabou de aparecer aqui — o flanelinha também já está a postos)
        for (const Z of this.list) {
            if (hypot(Z.x - F.x, Z.z - F.z) > C.on) continue;
            for (const S of Z.slots) {
                if (!S.busy || this.taken(game, S)) continue;
                const d = hypot(S.x - F.x, S.z - F.z);
                if (jump ? d < 6 : d < 9 || (d < 70 && !Zones.hidden(S.x, S.z, 3))) continue;
                if (this._put(game, S, F) && !jump) return;                            // (um por vez: sem pico — menos quando o jogador acabou de aparecer ali: tudo de uma vez)
            }
        }
    },
    _put(game, S, F) {
        const C = Config.flanelinha;
        let c = null;
        if (this.cars.length >= C.cars) {
            c = this.cars.find((q) => hypot(q.position.x - F.x, q.position.z - F.z) > C.on + 25 && Zones.hidden(q.position.x, q.position.z, 3));
            if (!c) return false;
            game.doors.reset(c);
            if (c._asleep) c.wake();
            c.teleport(S.x, S.z, S.h);
        } else {
            c = game.traffic._spawnCar('parked', null, null, { point: new BABYLON.Vector3(S.x, 0, S.z), d: { dx: S.dx, dz: S.dz } });
            if (!c) return false;
            c.keep = true;
            this.cars.push(c);
        }
        return true;
    },
};
