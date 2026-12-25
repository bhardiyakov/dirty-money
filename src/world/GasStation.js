// ============================================================================
// GasStation — a VIDA DOS POSTOS DE GASOLINA (a planta: CityGrid.stationPlan; a cobertura e o chão: WorldBuilder._stationCanopy/_stationGround).
//
//   BOMBAS      o modelo assets/props/bomba.glb (tools/prop_glb/reduz.py): instâncias finas por posto — de perto, corpo + painel (nas
//               duas faces) + os 4 bicos; de longe, a versão de 546 triângulos. O bico em uso sai da bomba e vai para a mão do frentista
//               (ou para o tanque), com a mangueira esticada até ele; o visor da bomba do jogador conta os litros.
//   FRENTISTAS  um por bomba, com o uniforme da cor do posto. Cada um roda um roteiro (generator): recebe o carro, tira o bico, abastece,
//               lava o para-brisa, devolve o bico, cobra na maquininha e se despede (clipes fr_*: NpcGenAnims).
//   JOGADOR     parou ao lado de uma bomba → o frentista vem; E abre o painel (valor ou litros); E de novo para antes. Arrancar sem pagar
//               é calote (furto). Sem frentista (fugiu ou morreu): o autosserviço de antes, segurando E (Game._fuelUpdate).
//   MOVIMENTO   carros e motos do trânsito entram pela rua, param na bomba, abastecem e voltam para a via (TrafficCar.visit); carros
//               parados nas vagas da loja; gente entrando e saindo da conveniência — inclusive o passageiro de quem está abastecendo.
//   TIRO        todo mundo foge: frentistas e clientes correm, quem abastecia arranca. O posto fica sem gente por um tempo.
//
// DESEMPENHO: só o posto mais perto (ON u) tem vida, com 4 frentistas e até 3 clientes; os carros são os do próprio trânsito (nenhum a
// mais). Os outros postos à vista são 1 a 3 desenhos cada.
// ============================================================================

// Um carro em visita: a polilinha rua → bomba → rua e em que ponto dela ele está (quem dirige é drive()).
class StationVisit {
    constructor(st, car, slot, pts, stopU) {
        this.st = st; this.car = car; this.slot = slot; this.pts = pts; this.stopU = stopU;
        this.cum = [0];
        for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
        this.len = this.cum[this.cum.length - 1];
        this.state = 'in'; this.i = 0; this.u = 0; this.wait = 0; this.pax = 0; this.panic = false;
    }
    at(u, out) {
        const C = this.cum, P = this.pts;
        let i = this.i;
        while (i < C.length - 2 && C[i + 1] < u) i++;
        while (i > 0 && C[i] > u) i--;
        const k = Math.max(0, Math.min(1, (u - C[i]) / ((C[i + 1] - C[i]) || 1)));
        out.x = P[i].x + (P[i + 1].x - P[i].x) * k; out.z = P[i].z + (P[i + 1].z - P[i].z) * k;
        return out;
    }
    _progress(p) {
        const P = this.pts;
        let best = Infinity;
        for (let k = this.i; k < Math.min(P.length - 1, this.i + 9); k++) {
            const dx = P[k + 1].x - P[k].x, dz = P[k + 1].z - P[k].z, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((p.x - P[k].x) * dx + (p.z - P[k].z) * dz) / l2));
            const d = hypot(P[k].x + dx * t - p.x, P[k].z + dz * t - p.z);
            if (d < best - 0.01) { best = d; this.i = k; this.u = Math.max(this.u, this.cum[k] + Math.sqrt(l2) * t); }
        }
    }
    // Chamado pelo TrafficCar.update no lugar da IA de trânsito.
    drive(dt, env) {
        const car = this.car, p = car.position, T = this._t || (this._t = { x: 0, z: 0 }), v = car.forwardSpeed, f = car._fdir || (car._fdir = new BABYLON.Vector3());
        this._progress(p);
        car.signal = this.state === 'in' && this.u < this.turnU ? 1 : 0;
        if (this.state === 'stop') { if (!car._resting()) car.driveTo(0, 0, dt, 6, 14); return; }
        this.at(this.u + 2.6 + Math.abs(v) * 0.4, T);
        car.fwdToRef(f);
        let d = Math.atan2(T.x - p.x, T.z - p.z) - Math.atan2(f.x, f.z);
        d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
        const C = Config.gasStation, inLot = this.u > this.turnU && this.u < this.outU;
        let vt = (inLot ? C.carSpeed : C.laneSpeed) * (this.panic ? 2 : 1);
        if (Math.abs(d) > 0.35) vt = Math.min(vt, this.panic ? 6 : 3.4);
        if (this.state === 'in') vt = Math.min(vt, Math.sqrt(2 * 2.6 * Math.max(0, this.stopU - this.u - 0.05)));
        // quem está no caminho: carros, pedestres e a gente do posto
        const look = car.halfLen + 3 + Math.abs(v) * 1.1, near = env.grid.query(p.x, p.z, look + 5, TrafficCar._q1), S = GasStation, serving = this.slot.G;
        const hit = (x, z, r) => {
            for (let s = car.halfLen + 0.4; s < look; s += 1) { this.at(this.u + s, T); if ((T.x - x) ** 2 + (T.z - z) ** 2 < r * r) return s; }
            return 0;
        };
        let gap = Infinity;
        for (const o of near) {
            if (o.ref === car || (o.layer || 0) !== (car.layer || 0)) continue;
            const r = o.kind === 'car' ? (car.halfW + o.hw) * 0.95 : car.halfW + 0.55, s = hit(o.x, o.z, r);
            if (s) gap = Math.min(gap, s - car.halfLen - (o.kind === 'car' ? Math.min(o.half, 2.6) : 0.4) - 0.9);
        }
        if (S.st === this.st) for (const G of S.people) if (G !== serving && !G.inside && !G.a._taken) { const s = hit(G.x, G.z, car.halfW + (G.pump ? 0.05 : 0.45)); if (s) gap = Math.min(gap, s - car.halfLen - 1); }
        // na saída: espera a brecha no trânsito da rua
        if (this.state === 'out' && !this.panic && this.u < this.outU && this.outU - this.u < 5 && this.hold < 9) {
            const M = this.merge;
            for (const o of env.grid.query(M.x, M.z, 20, TrafficCar._q1)) {
                if (o.ref === car || o.kind !== 'car') continue;
                const al = (o.x - M.x) * M.dx, ac = Math.abs(o.z - M.z);
                if (ac < 2 && al > -18 && al < 3 && o.vx * M.dx > 1.2) { gap = Math.min(gap, this.outU - this.u - 1.6); this.hold += dt; break; }
            }
        }
        if (gap < Infinity) vt = Math.min(vt, gap <= 0 ? 0 : Math.sqrt(2 * 3 * gap));
        this.wait = vt < 0.3 && this.stopU - this.u > 0.3 ? this.wait + dt : 0;
        if (this.wait > 9 && !this._honk) { this._honk = true; car.honk && car.honk('posto', {}); }
        car.driveTo(vt, Math.max(-1, Math.min(1, d / 0.5)), dt, this.panic ? 9 : 4, 12);
        if (this.state === 'in' && this.stopU - this.u < 0.35 && Math.abs(v) < 0.5) { this.state = 'stop'; S.onArrive(this); }
        else if (this.state === 'out' && this.u > this.len - 2.5) S.release(this, true);
    }
}

const GasStation = {
    st: null, people: [], visits: [], parked: [], jobs: [], draws: new Map(), _shut: 0, _nextT: 3, _bayT: 0,
    BICOS: [[1, -1], [-1, -1], [1, 1], [-1, 1]],          // (os 4 bicos da bomba: lado em x, face em z)
    BICO: { x: 0.455, y: 0.9, z: 0.244 },                  // (a empunhadura no modelo; a mangueira pendurada termina em HOSE)
    HOSE: { x: 0.466, y: 0.76, z: 0.27 },
    get on() { return !/[?&]posto=0\b/.test(location.search); },

    y(x, z) { return (typeof Relief !== 'undefined' && Relief.on ? Relief.at(x, z) : 0) + Config.city.curbHeight; },
    price() { return Config.fuel.price; },

    // ------------------------------------------------------------------------------------------------ quadro
    update(dt, g, pos) {
        const L = CityGrid.stations;
        if (!L || !L.length) return;
        this.g = g;
        this._burning(dt, pos);
        if (!this.on) return;
        const C = Config.gasStation;
        let best = null, bd = Infinity;
        for (const s of L) {
            const d = hypot(s.x - pos.x, s.z - pos.z);
            this._stream(g, s, d);
            if (d < bd) { bd = d; best = s; }
        }
        if (this._shut > 0) this._shut -= dt;
        if (this.st && (best !== this.st || bd > C.off)) this._leave();
        if (!this.st && bd < C.on && !g.inside) this._enter(best);
        if (this._mat) { const n = g.dayNight ? g.dayNight.night : 0; if (n !== this._n) { this._n = n; for (const D of this.draws.values()) D.pool.isVisible = n > 0.02; this._mat.pool.emissiveColor.set(0.05 * n, 0.053 * n, 0.055 * n); this._mat.lamp.emissiveColor.set(0.42 + 0.58 * n, 0.42 + 0.58 * n, 0.42 + 0.54 * n); for (const m of this._mat.signs) m.emissiveColor.set(0.7 * n + 0.1, 0.7 * n + 0.1, 0.7 * n + 0.1); } }
        if (!this.st) return;
        this._fill(dt);
        this._traffic(dt, g);
        this._staff(dt, g);
        for (let i = this.people.length - 1; i >= 0; i--) this._person(this.people[i], dt, g);
        for (const G of this.people) if (G.noz) this._nozzle(G);
        this._display(dt);
    },

    // ------------------------------------------------------------------------------------------------ o que se vê do posto
    // Bombas, painéis de luz da cobertura e letreiros: criados na primeira vez que se chega perto, depois só ligados e desligados.
    _signs: new Map(),
    _stream(g, s, d) {
        let D = this.draws.get(s);
        const vis = Config.gasStation.view;
        if (!D && d < vis + 120 && !this._signs.has(s)) this._signs.set(s, this._signTex(g.scene, s));      // (o letreiro, metade do custo, um pouco antes: não cai no quadro do resto)
        if (!D) { if (d > vis) return; this.draws.set(s, (D = this._build(g, s))); }
        const lod = d > vis ? 0 : d > Config.gasStation.near ? 1 : 2;
        if (lod === D.lod) return;
        D.lod = lod;
        for (const m of D.near) m.setEnabled(lod === 2);
        for (const m of D.far) m.setEnabled(lod === 1);
        for (const m of D.all) m.setEnabled(lod > 0);
        if (s.closed > 0) this._dark(D);
    },
    _build(g, s) {
        const sc = g.scene, D = { near: [], far: [], all: [], lod: -1 }, up = 0.13;
        const list = (fn) => s.pumps.flatMap((p) => { const y = this.y(p.x, p.z) + up; return fn.map(([ax, fz]) => ({ x: p.x, y, z: p.z, ax, az: 0, fx: 0, fz })); });
        if (typeof PropGLB !== 'undefined' && PropGLB.on && PropGLB.has('bomba')) {
            const one = [[1, -1]], two = [[1, -1], [-1, 1]];
            D.near.push(PropGLB.thin(sc, 'bomba', 'corpo', list(one), 'bombas'), PropGLB.thin(sc, 'bomba', 'painel', list(two), 'bombasPainel'), (D.bico = PropGLB.thin(sc, 'bomba', 'bico', list(this.BICOS), 'bombasBico')));
            D.far.push(PropGLB.thin(sc, 'bomba', 'longe', list(one), 'bombasLonge'));
        } else for (const p of s.pumps) {                                  // (sem o modelo: uma bomba de caixa)
            const m = BABYLON.MeshBuilder.CreateBox('bomba', { width: 1, height: 1.7, depth: 0.6 }, sc);
            m.position.set(p.x, this.y(p.x, p.z) + up + 0.85, p.z); m.material = FlatMat.get(sc, '#2d6b4a'); m.isPickable = false; D.all.push(m);
        }
        const M = this._mats(sc), tex = this._signs.get(s) || this._signTex(sc, s), sign = new BABYLON.StandardMaterial('postoLetras', sc);
        sign.diffuseTexture = tex; sign.specularColor = BABYLON.Color3.Black(); M.signs.push(sign); this._n = -1;
        sign.zOffset = -2.5; sign.zOffsetUnits = -8;                                     // (in front of the board it lies on, which has an offset of its own: from afar the board covered the prices)
        // letreiros: o totem (nome + preços, nas duas faces) e a testeira da cobertura (nas duas faces compridas)
        const quads = [], q = (x, z, w, h, y, f, uv, across = false) => quads.push({ x, z, w, h, y, f, uv, across }), T = s.sign, yT = this.y(T.x, T.z) - Config.city.curbHeight, yC = this.y(s.x, s.z) - Config.city.curbHeight;
        const c = (this._canopyOf(s) || { x0: s.x - 9, x1: s.x + 9, z0: s.z - 7, z1: s.z + 7, h: 4.8 });
        for (const f of [-1, 1]) {
            const face = (out, w, h, y, uv) => q(T.x + (T.across ? f * out : 0), T.z + (T.across ? 0 : f * out), w, h, yT + y, f, uv, T.across);
            face(0.28, 2.3, 1.32, 6.18, [0, 0, 512, 294]); face(0.215, 2.1, 2.68, 4, [512, 0, 912, 510]);
            q(s.x, (f < 0 ? c.z0 : c.z1) + f * 0.05, 5.4, 0.66, yC + c.h + 0.5, f, [0, 330, 512, 393]);
        }
        D.all.push(this._quads(sc, quads, sign));
        const lamps = [];
        for (const dx of [-6, -2, 2, 6]) for (const p of [s.pumps[0], s.pumps[2]]) lamps.push([s.x + dx, p.z - 2.15], [s.x + dx, p.z + 2.15]);
        D.all.push(D.lamp = this._lamps(sc, lamps, yC + c.h - 0.02, M.lamp, c), (D.pool = this._pool(sc, c, M.pool)));
        for (const m of [...D.near, ...D.far, ...D.all]) { m.isPickable = false; m.doNotSyncBoundingInfo = true; m.freezeWorldMatrix(); }
        s.pumps.forEach((p, i) => { if (p.dead) this._ruin(D, s, i); });
        return D;
    },
    _canopyOf(s) {
        for (const b of CityGrid.blocks) if (b.stationPlans && b.stationPlans.includes(s)) return b.canopies.find((c) => c.piers && s.x > c.x0 && s.x < c.x1);
        return null;
    },
    _mats(sc) {
        if (this._mat) return this._mat;
        const lamp = new BABYLON.StandardMaterial('postoLuz', sc);
        lamp.diffuseColor = new BABYLON.Color3(0.95, 0.95, 0.92); lamp.specularColor = BABYLON.Color3.Black(); lamp.backFaceCulling = false;
        const hose = new BABYLON.StandardMaterial('mangueira', sc);
        hose.diffuseColor = new BABYLON.Color3(0.07, 0.07, 0.08); hose.specularColor = new BABYLON.Color3(0.15, 0.15, 0.15); hose.backFaceCulling = false;
        // (a poça de luz no piso: o asfalto é escuro demais para o campo de luz, que só multiplica a cor dele)
        const pool = new BABYLON.StandardMaterial('postoPoca', sc);
        pool.disableLighting = true; pool.emissiveColor = BABYLON.Color3.Black(); pool.alpha = 0.99; pool.alphaMode = BABYLON.Constants.ALPHA_ADD; pool.disableDepthWrite = true; pool.backFaceCulling = false;
        return (this._mat = { lamp, hose, pool, signs: [] });
    },
    // Quadros em pé virados para −Z (f = −1) ou +Z (f = +1), numa malha só; uv = o retângulo do quadro na folha de 1024×512. across: towards −X or +X.
    _quads(sc, list, mat) {
        const P = [], U = [], N = [], I = [];
        for (const { x, z, w, h, y, f, uv, across } of list) {
            const b = P.length / 3, half = (f * w) / 2, [lx, lz, rx, rz] = across ? [x, z - half, x, z + half] : [x + half, z, x - half, z];          // (a esquerda e a direita de quem olha de frente)
            P.push(lx, y + h / 2, lz, rx, y + h / 2, rz, rx, y - h / 2, rz, lx, y - h / 2, lz);
            const u0 = uv[0] / 1024, u1 = uv[2] / 1024, v0 = 1 - uv[1] / 512, v1 = 1 - uv[3] / 512;
            U.push(u0, v0, u1, v0, u1, v1, u0, v1);
            for (let k = 0; k < 4; k++) N.push(across ? f : 0, 0, across ? 0 : f);
            I.push(b, b + 2, b + 1, b, b + 3, b + 2);
        }
        const m = new BABYLON.Mesh('postoLetras', sc), v = new BABYLON.VertexData();
        v.positions = P; v.uvs = U; v.normals = N; v.indices = I; v.applyToMesh(m);
        m.material = mat;
        return m;
    },
    // O forro da cobertura (cinza claro) e os painéis de luz dele, um pouco abaixo.
    _lamps(sc, list, y, mat, c) {
        const P = [], N = [], I = [], K = [];
        const quad = (x, z, hx, hz, y, k) => { const b = P.length / 3; for (const [a, d] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(x + a * hx, y, z + d * hz); N.push(0, -1, 0); K.push(k, k, k, 1); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
        quad((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2, (c.x1 - c.x0) / 2, (c.z1 - c.z0) / 2, y, 0.62);
        for (const [x, z] of list) quad(x, z, 0.55, 0.35, y - 0.03, 1);
        const m = new BABYLON.Mesh('postoLuz', sc), v = new BABYLON.VertexData();
        v.positions = P; v.normals = N; v.colors = K; v.indices = I; v.applyToMesh(m); m.material = mat;
        return m;
    },
    // A poça de luz no piso debaixo da cobertura (soma; apaga na borda pelas cores dos vértices).
    _pool(sc, c, mat) {
        const P = [], K = [], N = [], I = [], n = 10, hx = (c.x1 - c.x0) / 2 + 4, hz = (c.z1 - c.z0) / 2 + 4, cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
        for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
            const u = (2 * i) / n - 1, w = (2 * j) / n - 1, k = Math.max(0, 1 - u ** 4) * Math.max(0, 1 - w ** 4), x = cx + u * hx, z = cz + w * hz;
            P.push(x, this.y(x, z) + 0.03, z); N.push(0, 1, 0); K.push(k, k, k, 1);
            if (i < n && j < n) { const b = j * (n + 1) + i; I.push(b, b + 1, b + n + 2, b, b + n + 2, b + n + 1); }
        }
        const m = new BABYLON.Mesh('postoPoca', sc), v = new BABYLON.VertexData();
        v.positions = P; v.normals = N; v.colors = K; v.indices = I; v.applyToMesh(m); m.material = mat;
        return m;
    },
    _signTex(sc, s) {
        const tex = new BABYLON.DynamicTexture('postoLetras', { width: 1024, height: 512 }, sc, true), c = tex.getContext(), col = `rgb(${s.color.map((v) => Math.round(v * 255)).join()})`;
        const name = s.name.replace(/^Posto (da )?/, '').toUpperCase(), t = (txt, x, y, px, fill, al = 'center', w = 480) => { c.font = `bold ${px}px Impact, "Arial Narrow", sans-serif`; c.textAlign = al; c.textBaseline = 'middle'; c.fillStyle = fill; c.fillText(txt, x, y, w); };
        c.fillStyle = col; c.fillRect(0, 0, 1024, 512);
        t('POSTO', 256, 74, 84, '#ffffff'); t(name, 256, 196, 128, '#ffffff', 'center', 470);
        t('POSTO ' + name, 256, 363, 58, '#ffffff');
        c.fillStyle = '#101418'; c.fillRect(512, 0, 400, 512);
        const F = this.price(), row = [['GASOLINA', F], ['ADITIVADA', F * 1.06], ['ETANOL', F * 0.7], ['DIESEL', F * 0.95]];
        row.forEach(([n, v], i) => { t(n, 530, 40 + i * 128, 40, '#dfe6ec', 'left', 360); t(v.toFixed(2).replace('.', ',') + '⁹', 896, 92 + i * 128, 62, '#ffd23a', 'right', 330); });
        tex.update();
        return tex;
    },
    // Fontes do campo de luz da noite (render/NightLights): o clarão branco debaixo da cobertura.
    lights() {
        const out = [];
        for (const s of CityGrid.stations || []) for (const dx of [-4.5, 4.5]) out.push({ x: s.x + dx, z: s.z, ax: 1, az: 0, ra: 9.5, rb: 12, c: [0.95, 0.97, 1], k: 0.9 });
        return out;
    },

    // ------------------------------------------------------------------------------------------------ entrar e sair de cena
    _enter(st) {
        this.st = st; this._nextT = 1.5; this._bayT = 0; this._first = 2;
        this._roads(st);
    },
    _leave() {
        for (const V of this.visits.slice()) this.release(V);
        for (const c of this.parked) if (c._posto) { c._posto = false; if (!c.controlled && !c.ownedRec) c.keep = false; }
        for (const J of this.jobs) J.lost = true;
        for (const G of this.people) this._drop(G);
        this.parked.length = this.people.length = this.jobs.length = 0;
        this._display(0);
        this.st = null;
    },
    _drop(G) {
        this._hang(G);
        if (G.by) Bystanders.drop(G.by);
        G.a.dispose();
        if (G.J) G.J.lost = true;
    },

    // A pista da rua da frente que passa pelo posto e as duas entradas (colunas livres de poste, árvore e muro). Uma vez por posto.
    _roads(st) {
        if (st.way !== undefined) return;
        st.way = null;
        const dir = st.front, Z = (d) => (st.front < 0 ? st.rect[1] + d : st.rect[3] - d), half = (st.rect[2] - st.rect[0]) / 2, W = this.g.gameEngine.world;
        for (let d = 2; d <= 24 && !st.way; d += 2) {
            const m = RoadNet.snapToLane(st.x, Z(-d), dir, 0);
            if (!m || m.d.dx * dir < 0.9) continue;
            const col = (s) => {
                for (let c = Math.min(half - 1.2, 15); c >= 9; c -= 0.5) {
                    const x = st.x + s * c, L = RoadNet.snapToLane(x, m.point.z, dir, 0);
                    if (!L || L.d.dx * dir < 0.9 || Math.abs(L.point.z - m.point.z) > 4) continue;
                    const z0 = Math.min(L.point.z, Z(15)), z1 = Math.max(L.point.z, Z(15));
                    if ((W.streetLamps || []).some((l) => Math.abs(l.x - x) < 1.4 && l.z > z0 && l.z < z1)) continue;
                    let ok = true;
                    for (let z = z0; z <= z1 && ok; z += 1) ok = !CityGrid.obstaclesAround(x, z, 1.3).some((o) => x > o.x0 - 1.25 && x < o.x1 + 1.25 && z > o.z0 - 0.3 && z < o.z1 + 0.3);
                    if (ok) return { x, z: L.point.z };
                }
                return null;
            };
            const a = col(-dir), b = col(dir);
            if (a && b) st.way = { a, b, dir };
        }
        st.slots = [];
        for (const p of st.pumps) for (const s of [-1, 1]) st.slots.push({ p, z: p.z + s * CityGrid.PUMP_LANE, x: p.x, G: null });
    },

    // O caminho rua → vaga da bomba → rua, com os cantos arredondados. from: de onde o carro vem (na faixa, antes da entrada).
    _path(st, slot, from) {
        const { a, b, dir } = st.way, end = b.x + dir * 14, eL = RoadNet.snapToLane(end, b.z, dir, 0), ez = eL && eL.d.dx * dir > 0.9 && Math.abs(eL.point.z - b.z) < 3 ? eL.point.z : b.z;
        const C = [from, { x: a.x, z: a.z }, { x: a.x, z: slot.z }, { x: b.x, z: slot.z }, { x: b.x, z: b.z }, { x: end, z: ez }], out = [C[0]];
        for (let i = 1; i < C.length - 1; i++) {
            const p = C[i], q = C[i - 1], n = C[i + 1], l0 = hypot(p.x - q.x, p.z - q.z) || 1, l1 = hypot(n.x - p.x, n.z - p.z) || 1, r = Math.min(4.4, l0 * 0.48, l1 * 0.48);
            const s = { x: p.x + ((q.x - p.x) / l0) * r, z: p.z + ((q.z - p.z) / l0) * r }, e = { x: p.x + ((n.x - p.x) / l1) * r, z: p.z + ((n.z - p.z) / l1) * r };
            for (let k = 0; k <= 6; k++) { const t = k / 6, m = 1 - t; out.push({ x: m * m * s.x + 2 * m * t * p.x + t * t * e.x, z: m * m * s.z + 2 * m * t * p.z + t * t * e.z }); }
        }
        out.push(C[C.length - 1]);
        const V = new StationVisit(st, null, slot, out, 0), near = (x, z) => { let bu = 0, bd = Infinity; for (let u = 0; u <= V.len; u += 0.25) { const q = V.at(u, {}), d = hypot(q.x - x, q.z - z); if (d < bd) { bd = d; bu = u; } } return bu; };
        V.turnU = near(a.x, a.z); V.outU = near(b.x, b.z); V.stopU = near(slot.x, slot.z);
        V.merge = { x: b.x, z: b.z, dx: dir }; V.hold = 0;
        return V;
    },

    // ------------------------------------------------------------------------------------------------ carros
    // Muda um carro de lugar (acordado antes: o corpo dormindo no Havok ignora o salto).
    _move(c, x, z, h) { if (this.g.doors) this.g.doors.reset(c); if (c._asleep) c.wake(); c._budgetSleep = false; c.teleport(x, z, h); },
    _eligible(c) {
        return c instanceof TrafficCar && c.constructor === TrafficCar && c.mode === 'drive' && !c.visit && !c.controlled && !c.hold && !c.keep && !c.role && !c.courier && !c.cutoff && !c.wrecked && !c.tumble
            && !(c.burning > 0) && !c.ignoreSignals && !c.electric && c.tank > 0 && c.driver !== false && c.halfLen < 2.9 && !c._scared;
    },
    // A vaga livre mais à frente (a da frente primeiro: a de trás não a tranca). Nada perto do jogador ou de alguém já atendido.
    _slot(st) {
        const V = this.g.traffic.vm.vehicles, dir = st.way.dir, free = (s) => !this.visits.some((v) => v.slot === s) && !this.jobs.some((J) => J.pump === s.p) && !V.some((c) => Math.abs(c.position.x - s.x) < 5.5 && Math.abs(c.position.z - s.z) < 2.2) && this._man(s.p);
        const L = st.slots.filter((s) => free(s) && !this.visits.some((v) => v.slot.p === s.p || (v.slot.z === s.z && (v.slot.x - s.x) * dir < 0)));
        return L.length ? L[Math.floor(Math.random() * L.length)] : null;
    },
    _man(p) { return this.people.find((G) => G.pump === p && !G.a._taken) || null; },

    _traffic(dt, g) {
        const st = this.st, T = g.traffic, C = Config.gasStation;
        for (const V of this.visits.slice()) {
            const c = V.car;
            if (c.controlled || c.mode !== 'drive' || c.wrecked || c.burning > 0 || c.tumble || c.destroyed) { this.release(V); continue; }
            if (V.wait > 30 && Zones.hidden(c.position.x, c.position.z, 4)) { this.release(V); T._relocate(c, 'drive'); }
            if (V.state === 'stop' && V.done && !(V.pax > 0)) { V.state = 'out'; V.hold = 0; }
        }
        // carros nas vagas da loja (os estacionados que já existem na rua, trocados de lugar sem ninguém ver)
        this._bayT -= dt;
        if (this._bayT <= 0) {
            this._bayT = 0.4;
            for (let i = this.parked.length - 1; i >= 0; i--) { const c = this.parked[i]; if (c.controlled || c.wrecked || c.destroyed || c.mode !== 'parked') { c._posto = false; this.parked.splice(i, 1); } }
            const want = Math.min(C.parked, Math.ceil(st.bays.length * 0.65)), k = this.parked.length;
            if (k < want) {
                const b = st.bays[(k * 2 + Math.abs(Math.round(st.x))) % st.bays.length], near = hypot(b.x - Zones.cx, b.z - Zones.cz) < 75;
                const c = (!near || Zones.hidden(b.x, b.z, 3)) && T._clear(b.x, b.z, 2.4) && T.vm.vehicles.find((q) => q.mode === 'parked' && !q.keep && !q.controlled && !q.hold && !q.isBike && !q.ownedRec && !q.personal && !q.wrecked && q.halfLen < 2.8 && Zones.hidden(q.position.x, q.position.z, 4));
                if (c) { this._move(c, b.x, b.z, b.h + (Math.random() - 0.5) * 0.06); c.keep = true; c._posto = true; this.parked.push(c); }
            }
        }
        // quem vem abastecer
        this._nextT -= dt;
        if (!st.way || st.closed > 0 || this._shut > 0 || this._nextT > 0 || this.visits.length >= C.cars) return;
        this._nextT = 0.5;
        const slot = this._slot(st), { a, dir } = st.way;
        if (!slot) return;
        // recém-chegado ao bairro: um ou dois já estão na bomba (se ninguém está vendo)
        if (this._first > 0) {
            this._first--;
            const far = hypot(slot.x - Zones.cx, slot.z - Zones.cz) > 75 || Zones.hidden(slot.x, slot.z, 4), c = far && T.vm.vehicles.find((q) => this._eligible(q) && Zones.hidden(q.position.x, q.position.z, 4));
            if (c) { this._move(c, slot.x, slot.z, (dir * Math.PI) / 2); this._visit(c, slot, this._path(st, slot, { x: a.x - dir * 12, z: a.z }), true); }
            return;
        }
        // da rua: quem está passando na faixa, antes da entrada
        const up = (c) => (a.x - c.position.x) * dir;
        let c = T.vm.vehicles.find((q) => this._eligible(q) && up(q) > 9 && up(q) < 45 && Math.abs(q.position.z - a.z) < 1.6 && q.velocity.x * dir > 1);
        this._lull = (this._lull || 0) + 0.5;
        if (!c && this._lull > 6) {                                            // (rua parada: um carro longe da vista vem para cá)
            const L = RoadNet.snapToLane(a.x - dir * (26 + Math.random() * 16), a.z, dir, 0), p = L && L.d.dx * dir > 0.9 && Math.abs(L.point.z - a.z) < 3 ? L.point : null;
            if (p && Zones.hidden(p.x, p.z, 3) && T._clear(p.x, p.z, 9)) c = T.vm.vehicles.find((q) => this._eligible(q) && Zones.hidden(q.position.x, q.position.z, 4) && hypot(q.position.x - st.x, q.position.z - st.z) > 60);
            if (c) this._move(c, p.x, p.z, Math.atan2(L.d.dx, L.d.dz));
        }
        if (!c) return;
        const from = { x: c.position.x, z: c.position.z };
        this._visit(c, slot, this._path(st, slot, from), false);
    },
    _visit(car, slot, V, there) {
        const C = Config.gasStation, h = this.g.dayNight ? this.g.dayNight.hour : 12, busy = h < 6 ? 2.4 : (h > 7 && h < 9) || (h > 17 && h < 20) ? 0.7 : 1;
        V.car = car; car.visit = V; car.keep = true; car.route = null; car.detour = null; car.lat = car.latTarget = 0;
        this.visits.push(V);
        this._lull = 0; this._nextT = (C.every[0] + Math.random() * (C.every[1] - C.every[0])) * busy;
        if (there) { V.u = V.stopU; while (V.i < V.cum.length - 2 && V.cum[V.i + 1] < V.u) V.i++; V.state = 'stop'; this.onArrive(V); }
    },
    // Fim da visita (ou o carro mudou de mãos): volta a ser do trânsito.
    release(V, onRoad = false) {
        const i = this.visits.indexOf(V), c = V.car;
        if (i >= 0) this.visits.splice(i, 1);
        if (V.job) V.job.lost = true;
        if (c.visit === V) c.visit = null;
        if (c.controlled || c.ownedRec) return;
        c.keep = false; c.signal = 0;
        if (c.mode === 'drive' && !c.reroute() && !onRoad && this.g) this.g.traffic._relocate(c, 'drive');
    },
    onArrive(V) {
        const G = this._man(V.slot.p);
        V.slot.G = G;
        if (!G || G.J) { V.done = true; return; }
        V.job = this._job(G, V.car, false);
        V.job.V = V;
        V.job.order = { liters: 16 + Math.random() * 22, wipe: Math.random() < 0.55 && !V.car.isBike };
        // o passageiro (ou quem vai no volante, se for sozinho) aproveita e passa na conveniência
        const free = !V.car.isBike && Math.random() < 0.5 && this.people.find((q) => !q.pump && q.inside && !q.trip);
        if (free) { free.trip = V; V.pax = 1; }
    },

    // ------------------------------------------------------------------------------------------------ gente
    // Um por quadro (montar um boneco custa): os 4 frentistas, depois os clientes.
    _staff(dt, g) {
        const st = this.st, C = Config.gasStation;
        if (this._shut > 0 || st.closed > 0) return;
        const p = st.pumps.find((q) => !this.people.some((G) => G.pump === q));
        if (p && (hypot(p.x - Zones.cx, p.z - Zones.cz) > 45 || Zones.hidden(p.x, p.z, 1.5) || this.people.length < 4 && !this._seen)) { this.people.push(this._hire(g, st, p)); if (this.people.length >= 4) this._seen = true; return; }
        if (!p && this.people.filter((G) => !G.pump).length < (Config.perf.halfFar ? 2 : C.customers)) this.people.push(this._customer(g, st));
    },
    _new(g, type, x, z, h, clip, uni) {
        const a = StreetLife._actor(g, type, x, z, h, clip);
        if (uni) a._uniforme = uni;
        a._posto = true;                                                         // (Collisions: o carro da visita não atropela a gente do posto)
        return { a, by: Bystanders.list[Bystanders.list.length - 1], x, z, h, th: h, v: 0, noz: null, J: null, gen: null };
    },
    _hire(g, st, p) {
        const k = st.pumps.indexOf(p), fem = (k + Math.abs(Math.round(st.x))) % 3 === 1, out = p.row ? 1 : -1, c = st.color.map((v) => Math.round(v * 235));
        const post = { x: p.x + (p.x < st.x ? 1.7 : -1.7), z: p.z + out * st.front * -0.2, h: out * st.front * -1 < 0 ? Math.PI : 0 };
        const G = this._new(g, fem ? 'loja_atendente_f' : 'loja_atendente', post.x, post.z, post.h, 'fr_idle', { model: fem ? 'mulher' : 'homem_magro', cloth: c, bottom: [44, 48, 60], hatC: c, shoe: [30, 30, 32] });
        G.pump = p; G.post = post;
        G.gen = this._idle(G);
        return G;
    },
    _customer(g, st) {
        const G = this._new(g, StreetLife._pick(this.CIV), st.store.x, st.store.z, 0, 'idle');
        G.inside = true; G.a.setVisible(false);
        G.gen = this._shopper(G);
        return G;
    },
    CIV: ['civil_trabalhador', 'civil_senhor', 'civil_estudante', 'civil_mano', 'civil_chanel', 'civil_topete', 'civil_executiva', 'civil_repartido', 'civil_trancas'],

    _person(G, dt, g) {
        const a = G.a;
        if (a._taken || a.mesh.isDisposed()) {                                 // virou corpo de verdade (tiro, soco, atropelado, fugiu)
            this._hang(G);
            if (G.J) { G.J.lost = true; G.J.gone = true; }
            if (G.trip) G.trip.pax = 0;
            this.people.splice(this.people.indexOf(G), 1);
            if (G.pump && this._shut <= 0) this._shut = Config.gasStation.shut;
            a.dispose();
            return;
        }
        G.dt = dt;
        if (G.J && G.J.lost && !G.quit) { G.quit = true; G.gen = this._lost(G, G.J); }
        // rendido: alguém apontando uma arma para ele de perto
        const P = g.player, aim = g.mode === 'player' && P.aimHeading != null && Weapons[P.weapon] && !Weapons[P.weapon].melee && !G.inside ? hypot(P.position.x - G.x, P.position.z - G.z) : 99;
        const scared = aim < 9 && Math.abs(Math.atan2(Math.sin(P.aimHeading - Math.atan2(G.x - P.position.x, G.z - P.position.z)), Math.cos(P.aimHeading - Math.atan2(G.x - P.position.x, G.z - P.position.z)))) < 0.35;
        G.v = 0;
        if (scared) { a.play('handsup', 'none') || a.play('idle', 'none'); G.th = Math.atan2(P.position.x - G.x, P.position.z - G.z); }
        else if (G.gen.next().done) G.gen = G.pump ? this._idle(G) : this._shopper(G);
        if (G.inside) return;
        let d = G.th - G.h; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
        G.h += d * Math.min(1, dt * 9);
        a.setPosition(G.x, G.z); a.setHeading(G.h);
        a.update(dt, G.v ? G.v / Config.anim[G.v > 2.5 ? 'run' : 'walk'] : 1);
    },

    // --- passos dos roteiros
    *_walk(G, x, z, v = G.J && G.J.player ? 2.1 : Config.gasStation.walk) {      // (para o jogador, passo apertado)
        let t = 0;
        const lim = hypot(x - G.x, z - G.z) / v + 4;
        for (;;) {
            const dx = x - G.x, dz = z - G.z, d = hypot(dx, dz);
            if (d < 0.07) return;
            if (this._crossing(G, dx / d, dz / d)) { G.th = Math.atan2(dx, dz); G.a.play('idle', 'none'); yield; continue; }
            if ((t += G.dt) > lim) return;
            const s = Math.min(d, v * G.dt);
            G.x += (dx / d) * s; G.z += (dz / d) * s; G.v = v; G.th = Math.atan2(dx, dz);
            this._around(G, dx / d, dz / d, s);
            G.a.play(v > 2.5 ? 'run' : 'walk', 'none');
            yield;
        }
    },
    // Carro do posto andando e prestes a passar onde ela ia pisar: espera (e quem já está na frente dele segue: quem espera é o carro).
    _crossing(G, ux, uz) {
        for (const V of this.visits) {
            const c = V.car, p = c.position, v = c.speed;
            if (V.state === 'stop' || v < 0.4 || Math.abs(p.x - G.x) > 9 || Math.abs(p.z - G.z) > 9) continue;
            const A = CarDoors.axes(c), hw = c.halfW + 0.45, at = (k) => { const dx = G.x + ux * k - p.x, dz = G.z + uz * k - p.z, l = dx * A.fx + dz * A.fz; return Math.abs(dx * A.fz - dz * A.fx) < hw && l > -c.halfLen - 0.4 && l < c.halfLen + 0.6 + v * 1.1; };
            if (!at(0) && (at(0.5) || at(1))) return true;
        }
        return false;
    },
    // Contorna o carro atendido e as bombas: sai pela face mais perto e escorrega ao longo dela.
    _around(G, ux, uz, s) {
        const box = (cx, cz, fx, fz, hl, hw) => {
            const dx = G.x - cx, dz = G.z - cz, l = dx * fx + dz * fz, r = dx * fz - dz * fx, pl = hl - Math.abs(l), pr = hw - Math.abs(r);
            if (pl <= 0 || pr <= 0) return;
            if (pr < pl) { const o = Math.sign(r || 1) * pr, t = Math.sign(ux * fx + uz * fz || 1) * s * 0.7; G.x += fz * o + fx * t; G.z += -fx * o + fz * t; }
            else { const o = Math.sign(l || 1) * pl, t = Math.sign(ux * fz - uz * fx || 1) * s * 0.7; G.x += fx * o + fz * t; G.z += fz * o - fx * t; }
        };
        for (const p of this.st.pumps) box(p.x, p.z, 1, 0, 0.72, 0.55);
        for (const c of this._cars()) { const p = c.position; if (Math.abs(p.x - G.x) > 5 || Math.abs(p.z - G.z) > 5) continue; const A = CarDoors.axes(c); box(p.x, p.z, A.fx, A.fz, c.halfLen + 0.22, c.halfW + 0.22); }
    },
    _cars() { const L = this._cl || (this._cl = []); L.length = 0; for (const J of this.jobs) L.push(J.car); return L; },
    *_face(G, h) { G.th = h; for (let t = 0; t < 0.25; t += G.dt) yield; },
    *_clip(G, clip, secs) {
        G.a.play(clip, 'none', { restart: true }) || G.a.play('idle', 'none');
        for (let t = 0; t < secs; t += G.dt) yield;
    },
    *_idle(G) {
        yield* this._walk(G, G.post.x, G.post.z);
        yield* this._face(G, G.post.h);
        for (;;) {
            // carro chegando para esta bomba (ou o jogador dentro do posto): "pode vir"
            const V = this.visits.find((v) => v.slot.p === G.pump && v.state === 'in'), car = V ? V.car : this._incoming(G);
            if (car) { G.th = Math.atan2(car.position.x - G.x, car.position.z - G.z); G.a.play('fr_wave', 'none') || G.a.play('idle', 'none'); }
            else { G.th = G.post.h; G.a.play('fr_idle', 'none') || G.a.play('idle', 'none'); }
            yield;
        }
    },
    // O jogador entrou no posto dirigindo: o frentista da bomba livre mais perto chama.
    _incoming(G) {
        const g = this.g, c = g.mode === 'car' ? g.activeCar : null;
        if (!c || !(c.tank > 0) || c.electric || c.fuel > c.tank - 1 || this.jobs.some((J) => J.player)) return null;
        const Z = this.st.zone, p = c.position;
        if (p.x < Z[0] - 3 || p.x > Z[2] + 3 || p.z < Z[1] - 3 || p.z > Z[3] + 3) return null;
        return this._near(p, true) === G.pump ? c : null;
    },
    // A bomba mais perto (free: só as que têm frentista sem serviço).
    _near(p, free) {
        let b = null, bd = Infinity;
        for (const q of this.st.pumps) { const G = free ? this._man(q) : null; if (free && (!G || G.J)) continue; const d = hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; b = q; } }
        return b;
    },

    // Os pontos do atendimento, no lado do carro virado para a bomba: a janela, o bocal do tanque, o para-brisa e o bico da bomba.
    _spots(car, pump) {
        const A = CarDoors.axes(car), p = car.position, sg = Math.sign((pump.x - p.x) * A.rx + (pump.z - p.z) * A.rz) || 1, hw = car.halfW, bike = car.isBike;
        const at = (l, o) => ({ x: p.x + A.fx * l + A.rx * sg * o, z: p.z + A.fz * l + A.rz * sg * o }), face = Math.atan2(-sg * A.rx, -sg * A.rz);
        const l = bike ? 0.15 : -car.halfLen * 0.58, tank = at(l, bike ? 0.12 : hw - 0.04), sx = Math.sign(tank.x - pump.x) || 1, sz = Math.sign(p.z - pump.z) || 1;
        return {
            face, win: at(bike ? 0.5 : car.halfLen * 0.12, hw + 0.48), tank: { x: tank.x, y: this.y(tank.x, tank.z) + (bike ? 0.86 : 0.82), z: tank.z }, stand: at(l, hw + 0.62),
            glass: at(car.halfLen * 0.42, hw + 0.42), glassH: Math.atan2(-sg * A.rx - A.fx * 0.25, -sg * A.rz - A.fz * 0.25), into: { x: -sg * A.rx, z: -sg * A.rz },
            corner: { x: pump.x + sx * 0.62, z: pump.z + sz * 0.78, h: Math.atan2(-sx * 0.15, -sz) }, sx, sz,
        };
    },

    // ------------------------------------------------------------------------------------------------ o atendimento
    _job(G, car, player) {
        const p = car.position, J = { G, car, player, pump: G.pump, order: null, filled: 0, paid: false, pumping: false, x: p.x, z: p.z, S: this._spots(car, G.pump) };
        G.J = J; G.quit = false; G.gen = this._serve(G, J);
        this.jobs.push(J);
        return J;
    },
    _end(J) { const i = this.jobs.indexOf(J); if (i >= 0) this.jobs.splice(i, 1); if (J.G.J === J) J.G.J = null; J.G.quit = false; if (J.V) { J.V.done = true; J.V.job = null; } },
    _say(G, list, tone) { if (typeof Bubbles !== 'undefined') Bubbles.say(G.by, StreetLife._pick(list), { ms: 2200, tone: tone || 'talk', key: 'frentista' + this.st.pumps.indexOf(G.pump) }); },

    *_serve(G, J) {
        const S = J.S, take = 1.0;
        yield* this._walk(G, S.win.x, S.win.z); yield* this._face(G, S.face);
        const h = this.g.dayNight ? this.g.dayNight.hour : 12;
        this._say(G, [`${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}! Completa?`, 'Opa, chefia! Vai quanto?', 'E aí, comum ou aditivada?', 'Pode desligar o motor. Quanto vai?']);
        if (J.player) { J.ready = true; while (!J.order) { G.a.play('fr_idle', 'none') || G.a.play('idle', 'none'); yield; } }
        else yield* this._clip(G, 'idle_look', 1.4);
        yield* this._walk(G, S.corner.x, S.corner.z); yield* this._face(G, S.corner.h);
        yield* this._clip(G, 'fr_take', take * 0.45); this._grab(G, S);
        for (let t = 0; t < take * 0.55; t += G.dt) yield;
        yield* this._walk(G, S.stand.x, S.stand.z); yield* this._face(G, S.face);
        G.a.play('fr_pump', 'none'); G.noz.at = S; J.pumping = true;
        const rate = this._rate(J), left = () => (J.order.liters - J.filled) / rate;
        for (let t = 0; t < 0.9; t += G.dt) yield;
        if (J.order.wipe && !J.car.isBike) {                                    // o bico travado no tanque, ele lava o para-brisa
            yield* this._walk(G, S.glass.x, S.glass.z); yield* this._face(G, S.glassH);
            G.a.play('fr_wipe', 'none') || G.a.play('idle', 'none');
            for (let t = 0; t < 3.2 || (left() > 1.6 && t < 9); t += G.dt) yield;
            yield* this._walk(G, S.stand.x, S.stand.z); yield* this._face(G, S.face);
            G.a.play('fr_pump', 'none');
        }
        while (J.pumping) yield;
        for (let t = 0; t < 0.35; t += G.dt) yield;
        G.noz.at = null;
        yield* this._walk(G, S.corner.x, S.corner.z); yield* this._face(G, S.corner.h);
        yield* this._clip(G, 'fr_take', take * 0.45); this._hang(G);
        for (let t = 0; t < take * 0.55; t += G.dt) yield;
        yield* this._walk(G, S.win.x, S.win.z); yield* this._face(G, S.face);
        yield* this._clip(G, 'fr_card', J.player ? 1.5 : 2.4);
        this._pay(G, J);
        this._say(G, ['Valeu, volte sempre!', 'Vai com Deus!', 'Prontinho, chefia. Boa viagem!', 'Obrigado! Bom trabalho aí.']);
        yield* this._clip(G, 'fr_joia', 1.15);
        if (J.V && !J.lost) yield* this._walk(G, G.post.x, G.post.z);              // (só libera o carro depois de sair da frente dele)
        this._end(J);
    },
    // O carro saiu antes da hora: devolve o bico; se ficou devendo, reclama (e, se foi o jogador, é furto).
    *_lost(G, J) {
        J.pumping = false;
        if (G.noz) G.noz.at = null;
        const g = this.g, debt = J.player && !J.paid && J.filled > 0.5;
        if (debt) {
            const c = J.car.position;
            G.th = Math.atan2(c.x - G.x, c.z - G.z);
            this._say(G, ['Ô! Volta aqui! Não pagou!', 'Ladrão! Pega ele! Fugiu sem pagar!', 'Anotei a placa, seu caloteiro!'], 'angry');
            g._flash(`⛽ Você saiu sem pagar ${brl(Math.ceil(J.filled * this.price()))} — calote no posto!`);
            g.heat.commit('theft');
            if (typeof WorldMemory !== 'undefined') WorldMemory.crime('theft', J.x, J.z, { place: this.st.name });
            yield* this._clip(G, 'fr_brabo', 2.6);
        }
        if (G.noz) {
            yield* this._walk(G, J.S.corner.x, J.S.corner.z); yield* this._face(G, J.S.corner.h);
            yield* this._clip(G, 'fr_take', 0.45); this._hang(G);
            yield* this._clip(G, 'idle', 0.5);
        }
        this._end(J);
    },
    _rate(J) { return J.player ? Config.fuel.fillRate : Config.gasStation.npcRate; },

    // Todo quadro: os litros correndo e quem arrancou com o serviço pela metade.
    _fill(dt) {
        for (const J of this.jobs) {
            const c = J.car, moved = hypot(c.position.x - J.x, c.position.z - J.z);
            if (!J.lost && (c.wrecked || c.burning > 0 || moved > (J.G.noz ? 1.1 : 2.2) || (J.player && !J.order && c.speed > 4))) { J.lost = true; continue; }
            if (!J.pumping || J.lost) continue;
            const q = Math.min(this._rate(J) * dt, J.order.liters - J.filled, J.player ? c.tank - c.fuel : Infinity);
            if (q > 0) { J.filled += q; c.fuel = Math.min(c.tank, c.fuel + q); }
            if (J.player && (J.tick = (J.tick || 0) - dt) <= 0) { J.tick = 0.22; AudioFX.blip(300 + (c.fuel / c.tank) * 500, 0.05, 0.08); }
            if (J.stop || J.order.liters - J.filled < 0.01 || (J.player && c.tank - c.fuel < 0.01)) {
                J.pumping = false;
                if (J.player) { AudioFX.blip(980, 0.18, 0.12); this.g._flash(c.fuel >= c.tank - 0.05 ? `⛽ Tanque cheio — ${this.st.name}` : `⛽ ${J.filled.toFixed(1).replace('.', ',')} L no tanque`); }
            }
        }
    },
    _pay(G, J) {
        J.paid = true;
        if (!J.player) return;
        const inv = this.g.inventory, due = Math.round(J.filled * this.price()) + (J.order.wipe ? Config.gasStation.tip : 0), cash = Math.min(inv.cash, due);
        inv.cash -= cash; inv.clean = Math.max(0, inv.clean - (due - cash));
        AudioFX.blip(1180, 0.09, 0.1);
        this.g._flash(`💳 ${this.st.name}: ${brl(due)} pagos`);
    },

    // ------------------------------------------------------------------------------------------------ o bico e a mangueira
    _grab(G, S) {
        const sc = this.g.scene, D = this.draws.get(this.st), k = this.st.pumps.indexOf(G.pump) * 4 + this.BICOS.findIndex((b) => b[0] === S.sx && b[1] === S.sz);
        const N = { k, S, at: null, pts: Array.from({ length: 9 }, () => new BABYLON.Vector3()) };
        if (D && D.bico) {
            const M = D.bico._thinInstanceDataStorage.matrixData, o = k * 16;
            N.was = M.slice(o, o + 16); M.fill(0, o, o + 15); D.bico.thinInstanceBufferUpdated('matrix');
            N.mesh = PropGLB.mesh(sc, 'bomba', 'bico', 'bicoMao');
            N.mesh.bakeTransformIntoVertices(BABYLON.Matrix.Translation(-this.BICO.x, -this.BICO.y, this.BICO.z));
            N.mesh.rotationQuaternion = new BABYLON.Quaternion();
        }
        G.noz = N;
        AudioFX.blip(210, 0.05, 0.06);
    },
    _hang(G) {
        const N = G.noz;
        if (!N) return;
        G.noz = null;
        const D = this.draws.get(this.st);
        if (N.was && D && D.bico) { D.bico._thinInstanceDataStorage.matrixData.set(N.was, N.k * 16); D.bico.thinInstanceBufferUpdated('matrix'); }
        if (N.mesh) N.mesh.dispose();
        if (N.hose) N.hose.dispose();
    },
    // O bico na mão (ou preso no bocal do tanque) e a mangueira, da bomba até ele, com a barriga encostando no chão.
    _nozzle(G) {
        const N = G.noz, S = N.S, V = this._v || (this._v = [0, 1, 2, 3].map(() => new BABYLON.Vector3())), pump = G.pump, gy = this.y(pump.x, pump.z);
        if (hypot(G.x - Zones.cx, G.z - Zones.cz) > 60) { if (N.mesh) N.mesh.setEnabled(false); if (N.hose) N.hose.setEnabled(false); return; }
        const P = V[0], F = V[1], Up = V[2], R = V[3];
        if (N.at) { P.set(S.tank.x - S.into.x * 0.17, S.tank.y + 0.06, S.tank.z - S.into.z * 0.17); F.set(S.into.x, -0.35, S.into.z); }
        else {
            const C3 = typeof Char3D !== 'undefined' ? Char3D.shownOf(G.a) : null;
            if (!C3 || !C3.bonePt(Char3D.BONE.hand_R, Char3D.FIST, P)) P.set(G.x + Math.sin(G.h) * 0.4, gy + 0.95, G.z + Math.cos(G.h) * 0.4);
            F.set(Math.sin(G.h), -0.3, Math.cos(G.h));
        }
        F.normalize();
        Up.set(0, 1, 0).subtractInPlace(R.copyFrom(F).scaleInPlace(F.y)).normalize();
        if (N.mesh) {
            N.mesh.setEnabled(true); N.mesh.position.copyFrom(P);
            const Zd = Up.scale(-1), Xd = BABYLON.Vector3.Cross(F, Zd);                       // (Y do bico = para onde ele aponta; a empunhadura para baixo)
            BABYLON.Quaternion.RotationQuaternionFromAxisToRef(Xd, F, Zd, N.mesh.rotationQuaternion);
        }
        const ax = pump.x + S.sx * this.HOSE.x, ay = gy + 0.13 + this.HOSE.y, az = pump.z + S.sz * this.HOSE.z, bx = P.x - F.x * 0.13, by = P.y - 0.05, bz = P.z - F.z * 0.13;
        if (N.last && Math.abs(N.last.x - bx) + Math.abs(N.last.y - by) + Math.abs(N.last.z - bz) < 0.008) return;
        (N.last || (N.last = new BABYLON.Vector3())).set(bx, by, bz);
        const L = hypot(bx - ax, bz - az), low = Math.max(gy + 0.05, Math.min(ay, by) - Math.max(0.12, 1.15 - L * 0.4)), n = N.pts.length - 1;
        for (let i = 0; i <= n; i++) {
            const t = i / n, m = 1 - t, sag = 4 * t * m, mid = (ay * m + by * t);
            N.pts[i].set(ax * m + bx * t, Math.max(gy + 0.04, mid + (low - (ay + by) / 2) * sag), az * m + bz * t);
        }
        if (!N.hose) {
            N.hose = BABYLON.MeshBuilder.CreateTube('mangueira', { path: N.pts, radius: 0.021, tessellation: 6, updatable: true }, this.g.scene);
            N.hose.material = this._mats(this.g.scene).hose; N.hose.isPickable = false;
        } else { N.hose.setEnabled(true); BABYLON.MeshBuilder.CreateTube('mangueira', { path: N.pts, radius: 0.021, instance: N.hose }); N.hose.refreshBoundingInfo(); }
    },
    // O visor da bomba do jogador: litros e reais correndo, nas duas faces.
    _display(dt) {
        const J = this.st && this.jobs.find((j) => j.player && j.order && !j.lost), D = this._disp;
        if (!J) { if (D && D.m.isEnabled()) D.m.setEnabled(false); return; }
        const sc = this.g.scene;
        let d = D;
        if (!d) {
            const tex = new BABYLON.DynamicTexture('visorBomba', { width: 256, height: 128 }, sc, false), mat = new BABYLON.StandardMaterial('visorBomba', sc);
            mat.emissiveTexture = tex; mat.disableLighting = true; mat.diffuseColor = mat.specularColor = BABYLON.Color3.Black();
            const uv = [0, 0, 1024, 512], m = this._quads(sc, [{ x: 0, z: -0.226, w: 0.45, h: 0.2, y: 1.555, f: -1, uv }, { x: 0, z: 0.226, w: 0.45, h: 0.2, y: 1.555, f: 1, uv }], mat);
            m.isPickable = false;
            d = this._disp = { tex, m, t: 0 };
        }
        d.m.setEnabled(true); d.m.position.set(J.pump.x, this.y(J.pump.x, J.pump.z) + 0.13, J.pump.z);
        if ((d.t -= dt) > 0) return;
        d.t = 0.12;
        const c = d.tex.getContext(), t = (s, x, y, px, col, al) => { c.font = `bold ${px}px "Courier New", monospace`; c.textAlign = al; c.fillStyle = col; c.fillText(s, x, y); };
        c.fillStyle = '#0a1410'; c.fillRect(0, 0, 256, 128);
        t('R$', 8, 48, 24, '#8fb8a0', 'left'); t((J.filled * this.price()).toFixed(2).replace('.', ','), 248, 52, 46, '#7dffa8', 'right');
        t('L', 8, 108, 24, '#8fb8a0', 'left'); t(J.filled.toFixed(2).replace('.', ','), 248, 112, 46, '#7dffa8', 'right');
        d.tex.update();
    },

    // ------------------------------------------------------------------------------------------------ clientes da conveniência
    *_shopper(G) {
        const st = this.st, S = st.store, dir = st.front, Z = (d) => (dir < 0 ? st.rect[1] + d : st.rect[3] - d), half = (st.rect[2] - st.rect[0]) / 2, R = Math.random;
        const enter = function* (T) { yield* T._walk(G, S.x + (R() - 0.5), S.z); yield* T._walk(G, S.x, S.front - dir * -0.15); G.inside = true; G.a.setVisible(false); };
        const leave = () => { G.inside = false; G.x = S.x; G.z = S.front + dir * 0.2; G.h = G.th = dir < 0 ? Math.PI : 0; G.a.setPosition(G.x, G.z); G.a.setVisible(true); };
        if (!G.inside) yield* enter(this);
        for (let t = 0, w = 2 + R() * 14; t < w && !G.trip; t += G.dt) yield;
        if (G.trip) {                                                            // sai do carro que está abastecendo, compra e volta
            const V = G.trip, car = V.car, A = CarDoors.axes(car), sg = -Math.sign((V.slot.p.x - car.position.x) * A.rx + (V.slot.p.z - car.position.z) * A.rz) || 1;
            const L = car.halfLen * 0.05, o = car.halfW + 0.55, D = { x: car.position.x + A.fx * L + A.rx * sg * o, z: car.position.z + A.fz * L + A.rz * sg * o }, doors = this.g.doors, ok = () => V.state === 'stop' && !V.panic && car.visit === V;
            for (let t = 0; t < 1.5; t += G.dt) yield;
            if (ok()) {
                doors.set(car, sg, true);
                for (let t = 0; t < 0.6; t += G.dt) yield;
                G.inside = false; G.x = D.x; G.z = D.z; G.h = G.th = Math.atan2(A.rx * sg, A.rz * sg); G.a.setPosition(G.x, G.z); G.a.setVisible(true);
                yield* this._clip(G, 'idle', 0.5); doors.close(car);
                const mid = st.x + (R() - 0.5) * 1.2, side = D.z + (D.z < V.slot.p.z ? -0.5 : 0.5);
                yield* this._walk(G, mid, side); yield* this._walk(G, mid, S.z); yield* enter(this);
                for (let t = 0; t < 3 + R() * 4; t += G.dt) yield;
                leave();
                yield* this._walk(G, S.x, S.z); yield* this._walk(G, mid, S.z);
                if (ok()) {
                    yield* this._walk(G, mid, side); yield* this._walk(G, D.x, D.z); yield* this._face(G, Math.atan2(-A.rx * sg, -A.rz * sg));
                    if (ok()) { doors.set(car, sg, true); yield* this._clip(G, 'idle', 0.7); G.inside = true; G.a.setVisible(false); doors.close(car); }
                }
            }
            V.pax = 0; G.trip = null;
            return;
        }
        leave();
        yield* this._walk(G, S.x, S.z);
        if (R() < 0.5) {                                                         // encosta na parede da loja: um gole, o celular
            const x = Math.max(S.x0 + 0.6, Math.min(S.x1 - 0.6, S.x + (R() < 0.5 ? -1 : 1) * (2.6 + R() * 2.5)));
            yield* this._walk(G, x, S.front + dir * 0.55); yield* this._face(G, dir < 0 ? Math.PI : 0);
            yield* this._clip(G, StreetLife._pick(['drink', 'phone', 'idle_look']), 9 + R() * 12);
        } else {                                                                 // vai até a calçada e volta
            const x = st.x + (R() < 0.5 ? -1 : 1) * Math.min(half - 1.6, 9.4);
            yield* this._walk(G, x, S.z); yield* this._walk(G, x, Z(0.4)); yield* this._face(G, dir < 0 ? Math.PI : 0);
            yield* this._clip(G, StreetLife._pick(['phone', 'idle_watch', 'idle_look']), 6 + R() * 10);
            yield* this._walk(G, x, S.z);
        }
        yield* enter(this);
    },

    // ------------------------------------------------------------------------------------------------ tiro no posto
    onShot(pos) {
        const st = this.st;
        if (!st || hypot(pos.x - st.x, pos.z - st.z) > Config.gasStation.hear) return;
        this._shut = Config.gasStation.shut; this._seen = false;
        for (const G of this.people) if (G.inside && !G.trip) continue; else this._hang(G);
        Bystanders.scatter(this.people.filter((G) => !G.inside).map((G) => G.a), pos);
        for (const V of this.visits) { V.panic = true; V.done = true; V.pax = 0; }
    },

    // ------------------------------------------------------------------------------------------------ a bomba explode
    // Bala, fogo, batida e explosão chegam aqui (Combat, Throwables, Game._onCarImpact, CarDamage._blast). Uma bomba leva as outras.
    hit(p, dmg, owner, x, y, z) {
        if (p.dead) return;
        p.hp = (p.hp === undefined ? Config.gasStation.pumpHp : p.hp) - dmg;
        const g = this.g;
        if (p.hp <= 0) this._queue(p, 0.05, owner === 'player' ? 'player' : 'env');
        else if (g && x !== undefined) for (let i = 0; i < 5; i++) g.combat.spark(x + (Math.random() - 0.5) * 0.4, y + Math.random() * 0.5, z + (Math.random() - 0.5) * 0.4, [1, 0.7, 0.2]);
    },
    onFire(inside, dmg) { for (const s of CityGrid.stations || []) for (const p of s.pumps) if (!p.dead && inside(p.x, p.z)) this.hit(p, dmg, 'player'); },
    onCrash(car, dv, dvx, dvz, src) {
        if (dv < Config.gasStation.crashDv || car.isBoat || !CityGrid.stations) return;
        const c = car.position, f = car.fwdToRef(this._cf || (this._cf = new BABYLON.Vector3())), k = hypot(f.x, f.z) || 1, fx = f.x / k, fz = f.z / k, l = hypot(dvx, dvz) || 1;
        for (const s of CityGrid.stations) for (const p of s.pumps) {
            const dx = p.x - c.x, dz = p.z - c.z;
            if (p.dead || Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
            // a bomba encostada na lataria (com a folga da ilha e do balizador), do lado para onde ele ia
            if (Math.abs(dx * fx + dz * fz) < car.halfLen + 1.5 && Math.abs(dx * fz - dz * fx) < car.halfW + 0.9 && -(dx * dvx + dz * dvz) / l > 0.2) this._queue(p, 0.06, src === 'player' ? 'player' : 'env');
        }
    },
    onBlast(x, z, R, src) {
        for (const s of CityGrid.stations || []) {
            if (Math.abs(s.x - x) > R + 12 || Math.abs(s.z - z) > R + 12) continue;
            for (const p of s.pumps) { const d = hypot(p.x - x, p.z - z); if (!p.dead && d < R * 0.8) this._queue(p, 0.18 + d * 0.035 + Math.random() * 0.2, src === 'player' ? 'player' : 'env'); }
        }
    },
    _queue(p, t, src) { if (!p.dead && !this._fuses.some((f) => f.p === p)) this._fuses.push({ p, t, src }); },
    _fuses: [], _ruins: [], _rise: [],
    _burning(dt, pos) {
        for (let i = this._fuses.length - 1; i >= 0; i--) { const f = this._fuses[i]; if ((f.t -= dt) <= 0) { this._fuses.splice(i, 1); this._explode(f.p, f.src); } }
        for (let i = this._rise.length - 1; i >= 0; i--) { const r = this._rise[i]; if ((r.t -= dt) <= 0) { this._rise.splice(i, 1); this.g.carDamage._vfxBoom(r.x, r.y, r.z, r.k, 2); } }
        for (let i = this._ruins.length - 1; i >= 0; i--) {                    // reabre: passou o tempo e o jogador está longe
            const s = this._ruins[i];
            s.closed -= dt;
            if (s.closed <= 0 && hypot(s.x - pos.x, s.z - pos.z) > Config.gasStation.view) { this._ruins.splice(i, 1); this._rebuild(s); }
        }
    },
    _explode(p, src) {
        const g = this.g, s = CityGrid.stations.find((q) => q.pumps.includes(p)), C = Config.gasStation;
        if (p.dead || !s) return;
        const first = !(s.closed > 0), D = this.draws.get(s);
        p.dead = true;
        if (first) {
            s.closed = C.closed; this._ruins.push(s);
            for (const G of this.people) this._hang(G);                          // (antes de sumir com as bombas: o bico volta para a matriz dele)
            for (let k = 0; k < 4; k++) { const a = k * 1.57 + Math.random(); this._rise.push({ x: p.x + Math.sin(a) * 5.5, y: 1, z: p.z + Math.cos(a) * 5.5, t: 0.05 + k * 0.05, k: 'large' }); }      // a gasolina espalhada pega fogo em volta
            this._rise.push({ x: p.x, y: 7, z: p.z, t: 0.12, k: 'large' });
            if (D) this._dark(D);
        }
        this._rise.push({ x: p.x, y: 12, z: p.z, t: 0.3, k: 'air' });               // a coluna de fogo passando da cobertura
        if (D) this._ruin(D, s, s.pumps.indexOf(p));
        g.carDamage.boomAt(p.x, p.z, src, C.blast, true);
        if (src === 'player' && typeof Throwables !== 'undefined') Throwables._ignite(p.x, p.z);      // (a gasolina espalhada queima quem pisa)
        if (s === this.st) this.onShot({ x: p.x, z: p.z });
    },
    _dark(D) { D.pool.setEnabled(false); D.lamp.setEnabled(false); },            // (sem energia: a cobertura apaga)
    // A bomba i some das instâncias e fica o toco queimado no lugar.
    _ruin(D, s, i) {
        const sc = this.g.scene, p = s.pumps[i], K = D.ruin || (D.ruin = []), y = this.y(p.x, p.z) + 0.13;
        for (const [m, n] of [[D.near[0], 1], [D.near[1], 2], [D.near[2], this.BICOS.length], [D.far[0], 1]]) {
            if (!m) continue;
            const M = m._thinInstanceDataStorage.matrixData, o = i * n * 16, was = M.slice(o, o + n * 16);
            for (let k = 0; k < n; k++) M.fill(0, o + k * 16, o + k * 16 + 15);
            m.thinInstanceBufferUpdated('matrix'); K.push(() => { M.set(was, o); m.thinInstanceBufferUpdated('matrix'); });
        }
        const mat = FlatMat.get(sc, '#15120f'), part = (w, h, d, x, yy, z, rx, rz) => {
            const b = BABYLON.MeshBuilder.CreateBox('bombaQueimada', { width: w, height: h, depth: d }, sc);
            b.position.set(p.x + x, y + yy, p.z + z); b.rotation.set(rx, 0, rz); b.material = mat; b.isPickable = false; b.setEnabled(D.lod !== 0); D.all.push(b);
            K.push(() => { D.all.splice(D.all.indexOf(b), 1); b.dispose(); });
        };
        part(1.1, 0.55, 0.6, 0, 0.27, 0, 0, 0.05); part(0.13, 1.5, 0.13, -0.42, 0.85, 0.05, 0.2, 0.28); part(0.13, 1.1, 0.13, 0.4, 0.7, -0.05, -0.25, -0.4); part(0.8, 0.1, 0.5, 0.35, 0.1, 0.62, 0.3, 0.2);
    },
    _rebuild(s) {
        const D = this.draws.get(s);
        s.closed = 0;
        for (const p of s.pumps) { p.dead = false; p.hp = undefined; }
        if (D) { for (const f of D.ruin || []) f(); D.ruin = null; for (const m of [D.pool, D.lamp]) m.setEnabled(D.lod > 0); }
    },

    // ------------------------------------------------------------------------------------------------ o jogador na bomba
    // Chamado por Game._fuelUpdate com o carro (a combustão) perto de uma bomba. true = o frentista cuida (o aviso vai em g._fuelPrompt).
    fuelUI(g, car, st) {
        if (st.closed > 0) { g._fuelPrompt = `<b>${st.name}</b><small>🔥 destruído pela explosão — procure outro posto</small>`; return true; }
        if (!this.on || st !== this.st) return false;
        const J = this.jobs.find((j) => j.player && j.car === car);
        const E = () => !Panel.anyOpen() && !Panel.anyCool() && g.input.consumePress('e');
        if (J && !J.lost) {
            if (!J.order) {
                g._fuelPrompt = `<b>E</b> falar com o frentista<small>${st.name} · ${brl(this.price() * 100).replace(/,00$/, '')} a cada 100 L · ${Math.round(car.fuel)}/${car.tank} L</small>`.replace(/R\$[^·]*L ·/, `R$ ${this.price().toFixed(2).replace('.', ',')}/L ·`);
                if (E()) this.open(g, car, J);
            } else if (J.pumping || !J.filled) {
                const n = 10, on = Math.round((car.fuel / car.tank) * n), run = J.pumping;
                g._fuelPrompt = `${run ? '<b>E</b> parar aqui' : '<b>⛽ Pedido anotado</b>'}<small>${'▮'.repeat(on)}${'▯'.repeat(n - on)} ${run ? `${J.filled.toFixed(1).replace('.', ',')} L · ${brl(Math.round(J.filled * this.price()))}` : 'o frentista está pegando a mangueira'}</small>`;
                if (run && E()) J.stop = true;
            } else g._fuelPrompt = `<b>⛽ ${J.paid ? 'Tudo certo, boa viagem!' : 'Espere para pagar'}</b><small>${J.paid ? st.name : `${brl(Math.round(J.filled * this.price()))} · sair agora é calote`}</small>`;
            return true;
        }
        const pump = this._near(car.position, true);
        if (!pump || hypot(pump.x - car.position.x, pump.z - car.position.z) > 7) return false;      // (sem frentista: o autosserviço)
        if (car.speed > 1.2) { g._fuelPrompt = `<b>${st.name}</b><small>encoste ao lado de uma bomba — o frentista vem até você</small>`; return true; }
        if (car.fuel > car.tank - 0.5) { g._fuelPrompt = `<b>${st.name}</b><small>tanque cheio</small>`; return true; }
        this._job(this._man(pump), car, true);
        g._fuelPrompt = `<b>${st.name}</b><small>o frentista já vem</small>`;
        return true;
    },

    // O painel do pedido: por valor, por litros ou completar.
    open(g, car, J) {
        const self = this;
        if (!this.panel) this.panel = new Panel('postoPanel', { width: 520, onAct: (a, v) => self._act(a, v) });
        this._ask = { g, car, J, liters: 0, wipe: false };
        const max = this._max();
        this._ask.liters = Math.min(max, 20);
        this._draw();
    },
    _money() { const I = this._ask.g.inventory; return I.cash + I.clean; },
    // O que cabe no tanque e no bolso (com a gorjeta, se ela foi pedida).
    _max() { const { car, wipe } = this._ask; return Math.max(0, Math.min(car.tank - car.fuel, (this._money() - (wipe ? Config.gasStation.tip : 0)) / this.price())); },
    _draw() {
        const Q = this._ask, { car } = Q, P = this.price(), max = this._max(), B = Panel.btn, L = (Q.liters = Math.max(0, Math.min(max, Q.liters))), tip = Q.wipe ? Config.gasStation.tip : 0, full = car.tank - car.fuel;
        const f = (x, d = 1) => x.toFixed(d).replace('.', ','), is = (l) => Math.abs(l - L) < 0.05;
        const body = `<div class="dm-card">${Panel.kv('Tanque agora', `${f(car.fuel)} de ${car.tank} L`)}${Panel.bar(car.fuel / car.tank)}${Panel.kv('Depois', `${f(car.fuel + L)} L (${Math.round(((car.fuel + L) / car.tank) * 100)}%)`)}${Panel.bar((car.fuel + L) / car.tank, 'var(--gold)')}</div>
            <div class="dm-sec">Quanto vai?</div>
            <div class="dm-btns">${[10, 20, 50, 100].filter((r) => r / P < full).map((r) => B('l', brl(r), { arg: r / P, on: r / P <= max + 0.01, pri: is(r / P) })).join('')}${B('l', `Completar — ${brl(Math.round(full * P))}`, { arg: full, on: max > full - 0.01, pri: is(full) })}</div>
            <div class="dm-btns">${B('d', '− 5 L', { arg: -5, on: L > 0.1 })}${B('d', '− 1 L', { arg: -1, on: L > 0.1 })}<span class="dm-tag">${f(L)} L</span>${B('d', '+ 1 L', { arg: 1, on: L < max - 0.05 })}${B('d', '+ 5 L', { arg: 5, on: L < max - 0.05 })}</div>
            ${car.isBike ? '' : `<div class="dm-btns">${B('w', `${Q.wipe ? '☑' : '☐'} Lavar o para-brisa — gorjeta ${brl(Config.gasStation.tip)}`, { pri: Q.wipe })}</div>`}
            <div class="dm-card">${Panel.kv('Total', brl(Math.round(L * P) + tip))}${Panel.kv('Você tem', brl(this._money()))}</div>
            <div class="dm-btns">${B('go', '⛽ Pode abastecer', { on: L > 0.2, pri: true })}</div>`;
        this.panel.show(this.st.name, `Gasolina comum · R$ ${f(P, 2)} o litro`, body);
    },
    _act(a, v) {
        const Q = this._ask;
        if (!Q || Q.J.lost || Q.J.order) { this.panel.close(); return; }
        if (a === 'l') Q.liters = +v;
        else if (a === 'd') Q.liters += +v;
        else if (a === 'w') Q.wipe = !Q.wipe;
        else if (a === 'go') { Q.J.order = { liters: Q.liters, wipe: Q.wipe }; this.panel.close(); return; }
        this._draw();
    },
};
if (typeof window !== 'undefined') window.GasStation = GasStation;
