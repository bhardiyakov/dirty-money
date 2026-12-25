// ============================================================================
// Landmarks — os MARCOS do mapa (estrutura do mapa de referência), com os nomes do jogo mantidos:
//   • CRISTO no alto do MORRO DO VIGIA (a serra no lugar do antigo lago do norte): o complexo inteiro — morro, escadarias, elevador, trem —
//     fica em Corcovado.js;
//   • PEDRA DO FAROL: o penedo na ponta leste da praia do sul, com o BONDINHO subindo da areia;
//   • a PRAIA DO SUL: o CALÇADÃO de ondas pretas e brancas ao longo da Av. Marítima, quiosques, postos de salva-vidas, coqueiros e
//     guarda-sóis na areia;
//   • as PONTES ESTAIADAS: pilones e estais nas pontes norte e do meio;
//   • PÍERES com barcos atracados no canal (anda-se neles como em terra: MapGeo.onDock) — barcos de verdade, roubáveis (BoatManager).
//   build()         (CityGrid.finish, antes do campo) lugares, sólidos, POIs e os props da praia
//   covers(x, z, m) o ponto é terreno de um marco? (nada de mato ou casinha em cima)
//   onPier(x, z)    em cima de um píer
//   meshes(wb)      (WorldBuilder) a geometria
//   update(dt)      o bondinho indo e vindo (e o passeio: E na estação da praia, paga ida e volta, desce no alto da pedra e volta quando quiser)
//   prompt(g) / interact(g) / zoomFor(pl)   o passeio de bondinho (Game)
// ============================================================================

const Landmarks = {
    BONDE: { a: [214, -1012, 5], b: [323, -1059.5, 46] },                    // (a estação do alto fica na beira do cume, do lado do cabo: ele passa por cima do ombro da pedra)
    BONDE_EXIT: { a: [210, -1007], b: [331.5, -1062] },                         // where one gets out: on the beach, on the bare rock
    BONDE_FARE: 30,                                                              // a passagem do bondinho (ida e volta)
    BONDE_T: [22, 6, 22],                                                        // o passeio: subida, lá em cima, descida (s)
    PIERS_CITY: [392, -214, -812],
    PIERS_ISLAND: [452, -318],

    cristo: null, beach: null, piers: [], boats: [], pylons: [], kiosks: [], towers: [],
    built: false,

    // ---------------------------------------------------------------- lugares
    build() {
        if (this.built) return;
        this.built = true;
        this._cristo();
        this._beach();
        this._pylons();
        if (typeof Lagoa !== 'undefined') Lagoa.build();                          // a Lagoa: orla, avenida, prédios de luxo (Lagoa.js)
        if (typeof Airport !== 'undefined') Airport.build();                      // o Aeroporto do Industriário (Airport.js)
        console.log(`[MARCOS] Cristo, calçadão (${this.beach ? this.beach.strips.length : 0} trechos, ${this.kiosks.length} quiosques), ${this.piers.length} píeres, ${this.pylons.length} pilones`);
    },


    _cristo() {
        Corcovado.build();                                                       // o Corcovado: morro, mirante, escadarias, elevador, trem
        this.cristo = Corcovado.C;
        const B = this.BONDE, P = WorldMap.PAO;
        CityGrid.addPoi({ type: 'bondinho', name: 'Bondinho da Pedra do Farol', x: B.a[0] - 6, z: B.a[1] + 4 });
        // the rock is ground (WorldMap.rock): one walks on its top and falls off its walls. In the flat world (`?relevo=0`) it is a solid block
        if (typeof Relief !== 'undefined' && Relief.on) CityGrid.addObstacles([{ x0: B.b[0] - 4, z0: B.b[1] - 3, x1: B.b[0] + 4, z1: B.b[1] + 3, h: 12 }]);
        else CityGrid.addObstacles([{ x0: P.x - 50, z0: P.z - 33, x1: P.x + 50, z1: P.z + 33, h: 30 }, { x0: P.x - 33, z0: P.z - 42, x1: P.x + 33, z1: P.z + 42, h: 30 }]);
    },

    // O calçadão: do lado da areia da Av. Marítima, depois da calçada de borda — 9 u de largura.
    _beach() {
        const BE = WorldMap.BEACH, W = 9, strips = [], Q = {}, rng = Pixel.rng(4242);
        for (const e of RoadPlan.edges) {
            if (e.street !== 'am') continue;                                      // (a Av. Marítima: a orla em diagonal, da Enseada à Costa Azul, e a praia do sul)
            const hw = e.w / 2, SW = 4, s0 = 0, s1 = e.len;                       // (do lado da areia não entra rua: o calçadão segue pelos cruzamentos)
            let run = null;
            const flush = () => { if (run && run.inner.length >= 3) strips.push(run); run = null; };
            for (let s = s0; ; s = Math.min(s1, s + 2.5)) {
                RoadPlan.at(e, s, Q);
                // lado de fora: o que não é cidade
                let nx = -Q.tz, nz = Q.tx;
                if (CityGrid.inCity(Q.x + nx * (hw + 3), Q.z + nz * (hw + 3))) { nx = -nx; nz = -nz; }
                const ix = Q.x + nx * (hw + SW), iz = Q.z + nz * (hw + SW), ox = ix + nx * W, oz = iz + nz * W;
                const inBeach = WorldMap.isLand(ox, oz) && (ZonaSul.coastSand(ox, oz) || (ix > BE.x0 && ix < BE.x1 && iz < BE.z1 + 30 && nz < -0.35));
                if (inBeach) {
                    if (!run) run = { inner: [], outer: [], n: [], s: [] };
                    run.inner.push([ix, iz]); run.outer.push([ox, oz]); run.n.push([nx, nz]); run.s.push(s);
                } else flush();
                if (s >= s1) break;
            }
            flush();
        }
        if (!strips.length) return;
        this.beach = { strips, W };
        // quiosques e postos de salva-vidas na areia, logo depois do calçadão; coqueiros na beira; guarda-sóis espalhados na areia
        const props = CityGrid.coastProps;
        for (const st of strips) {
            let since = 30, sinceT = 70, sinceP = 0;
            for (let i = 1; i < st.outer.length; i++) {
                const p = st.outer[i], q = st.outer[i - 1], n = st.n[i], d = hypot(p[0] - q[0], p[1] - q[1]);
                since += d; sinceT += d; sinceP += d;
                if (sinceP >= 14) { sinceP = 0; props.push({ type: 'tree', kind: 'palm', x: p[0] + n[0] * 2.2, z: p[1] + n[1] * 2.2, s: 0.95 + rng() * 0.25, seed: Math.floor(rng() * 1000) }); }
                if (since >= 64) {
                    since = 0;
                    const k = { x: p[0] + n[0] * 7, z: p[1] + n[1] * 7, a: Math.atan2(n[0], n[1]), c: ['#2e8b57', '#d9482b', '#1f6fb5', '#e8a33a'][this.kiosks.length % 4] };
                    this.kiosks.push(k);
                    if (typeof Stands !== 'undefined') Stands.add({ id: 'kiosk' + this.kiosks.length, name: 'Quiosque da praia', emo: '🥥', x: k.x, z: k.z, r: 3.8, hours: [8, 23], items: Stands.MENUS.kiosk, sub: 'Coco gelado, mate e biscoito — é praia!',      // (vende de verdade, com o quiosqueiro)
                        vendor: { x: k.x + n[1] * 2.6, z: k.z - n[0] * 2.6, h: Math.atan2(-n[0], -n[1]), type: 'civil_ambulante' } });      // (ao lado do balcão)
                    CityGrid.addObstacles([{ x0: k.x - 1.8, z0: k.z - 1.8, x1: k.x + 1.8, z1: k.z + 1.8, h: 2.6 }]);
                    for (let t = 0; t < 4; t++) props.push({ type: 'prop', kind: 'umbrella', x: k.x + (t % 2 ? 4 : -4) + (rng() - 0.5), z: k.z + n[1] * (t < 2 ? 4 : 8) + (rng() - 0.5), s: 0.75, seed: Math.floor(rng() * 1000) });
                } else if (sinceT >= 150) {
                    sinceT = 0;
                    const t = { x: p[0] + n[0] * 26, z: p[1] + n[1] * 26 };
                    if (WorldMap.isLand(t.x, t.z) && MapGeo.waterDepth(t.x, t.z) <= 0) { this.towers.push(t); CityGrid.addObstacles([{ x0: t.x - 1.2, z0: t.z - 1.2, x1: t.x + 1.2, z1: t.z + 1.2, h: 4 }]); }
                }
            }
        }
        // guarda-sóis em grupos na areia (entre o calçadão e a água) — na praia do sul e, com Costa Azul, na areia da ilha
        const copaN = typeof ZonaSul !== 'undefined' && ZonaSul.coast ? 90 : 0, CF = copaN ? ZonaSul.coast.F : null;
        for (let tries = 0, n = 0; tries < 1800 && n < 70 + copaN; tries++) {
            const inCopa = copaN && tries % 2 === 1, Cp = inCopa ? CF.at(CF.L * (0.12 + rng() * 0.55)) : null, dd = 24 + rng() * 50;      // (na areia, para o lado do mar)
            const x = inCopa ? Cp.x - Cp.nx * dd : BE.x0 + 20 + rng() * (BE.x1 - BE.x0 - 70), z = inCopa ? Cp.z - Cp.nz * dd : BE.z1 - 40 - rng() * 170;
            if (!WorldMap.isLand(x, z) || WorldMap.biomeAt(x, z) !== WorldMap.B.SAND || WorldMap.waterDist(x, z) < 8 || this._nearBeachStrip(x, z, 14) || CityGrid.inCity(x, z)) continue;
            props.push({ type: 'prop', kind: 'umbrella', x, z, s: 0.75 + rng() * 0.2, seed: Math.floor(rng() * 1000) });
            n++;
        }
    },
    _nearBeachStrip(x, z, m) {
        if (!this.beach) return false;
        const bb = this.beach.box || (this.beach.box = this.beach.strips.reduce((b, st) => { for (const p of st.inner.concat(st.outer)) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); } return b; }, [1e9, 1e9, -1e9, -1e9]));
        if (x < bb[0] - m - 9 || x > bb[2] + m + 9 || z < bb[1] - m - 9 || z > bb[3] + m + 9) return false;
        for (const st of this.beach.strips) for (let i = 0; i < st.outer.length; i += 2) { const p = st.outer[i]; if (Math.abs(p[0] - x) < m + 9 && Math.abs(p[1] - z) < m + 9) return true; }
        return false;
    },

    // (depois da marina: os píeres ficam longe dela)
    buildPiers() { if (!this.piers.length) this._piers(); },

    // Píeres: do primeiro ponto de água a leste da cidade (ou a oeste da ilha), 34 u canal adentro; barcos atracados dos dois lados.
    _piers() {
        const add = (z, dir, x0, x1) => {
            let xs = null;
            for (let x = x0; dir > 0 ? x < x1 : x > x1; x += dir) if (MapGeo.waterDepth(x, z) > 0.5) { xs = x - dir * 3; break; }
            if (xs === null) return;
            if (typeof Marina !== 'undefined' && Marina.box && z > Marina.box[1] - 30 && z < Marina.box[3] + 30) return;
            for (const b of [714, 0, -630]) if (Math.abs(z - b) < 40) return;
            const L = 34, w = 2.2, xa = Math.min(xs, xs + dir * L), xb = Math.max(xs, xs + dir * L);
            const P = { x0: xa, x1: xb, z0: z - w, z1: z + w, dir, head: [Math.min(xs + dir * (L - 6), xs + dir * L), z - 7, Math.max(xs + dir * (L - 6), xs + dir * L), z + 7] };
            this.piers.push(P);
            const tip = xs + dir * (L - 14);
            const h = dir > 0 ? Math.PI / 2 : -Math.PI / 2;                                // (a proa para o canal)
            this.boats.push({ kind: 'barco', x: tip, z: z + 5.6, h }, { kind: 'lancha', x: tip - dir * 12, z: z - 5.2, h });      // barcos de verdade (BoatManager.spawn)
        };
        for (const z of this.PIERS_CITY) add(z, 1, 150, 340);
        for (const z of this.PIERS_ISLAND) add(z, -1, 470, 300);
    },
    onPier(x, z) {
        for (const p of this.piers) {
            if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return true;
            const h = p.head; if (x > h[0] && x < h[2] && z > h[1] && z < h[3]) return true;
        }
        return false;
    },

    // Pontes estaiadas: dois pilones (pernas fora do tabuleiro, na água) nas pontes norte e do meio.
    _pylons() {
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'bridge' || e.v) continue;
            const zm = e.a.z;
            if (Math.abs(zm - 714) > 4 && Math.abs(zm) > 4) continue;
            const hw = e.w / 2, SW = 3, x0 = e.a.x + e.cutA, x1 = e.b.x - e.cutB;
            for (const t of [0.34, 0.66]) {
                const x = x0 + (x1 - x0) * t, off = hw + SW + 2.4;
                this.pylons.push({ x, zm, off, hw, SW, span: (x1 - x0) * 0.16 });
                for (const s of [-1, 1]) CityGrid.addObstacles([{ x0: x - 1.2, z0: zm + s * off - 1.2, x1: x + 1.2, z1: zm + s * off + 1.2, h: 30 }]);
            }
        }
    },

    covers(x, z, m = 0) {
        if (typeof Airport !== 'undefined' && Airport.covers(x, z, m)) return true;
        if (this.cristo && Corcovado.covers(x, z, m)) return true;
        const P = WorldMap.PAO;
        if (hypot(x - P.x, z - P.z) < 50 + m) return true;
        for (const k of this.kiosks) if (Math.abs(x - k.x) < 4 + m && Math.abs(z - k.z) < 4 + m) return true;
        return false;
    },

    // ---------------------------------------------------------------- mapa (MapRenderer.drawView)
    // Os marcos vistos de cima, no mapa da pausa e no GPS: X/Y do mundo para o canvas, k px por u, vis(x0, z0, x1, z1) na tela?
    drawMap(ctx, X, Y, k, vis) {
        const rect = (x0, z0, x1, z1, c) => { ctx.fillStyle = c; ctx.fillRect(X(x0), Y(z1), (x1 - x0) * k, (z1 - z0) * k); };
        const shadow = (fn) => { ctx.save(); ctx.globalAlpha = 0.3; ctx.translate(1.6 * k, 1.6 * k); fn('#0a0e14'); ctx.restore(); };
        // o calçadão (ondas pretas e brancas) e, na areia, quiosques e postos de salva-vidas
        if (this.beach) for (const st of this.beach.strips) {
            const bx = st.box || (st.box = st.inner.concat(st.outer).reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [1e9, 1e9, -1e9, -1e9]));
            if (!vis(bx[0], bx[1], bx[2], bx[3])) continue;
            ctx.beginPath();
            st.inner.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
            for (let i = st.outer.length - 1; i >= 0; i--) ctx.lineTo(X(st.outer[i][0]), Y(st.outer[i][1]));
            ctx.closePath();
            ctx.fillStyle = k >= 1.4 ? this._wavePattern(ctx, k) : '#dedad0'; ctx.fill();
        }
        if (k >= 0.9) {
            for (const q of this.kiosks) if (vis(q.x - 3, q.z - 3, q.x + 3, q.z + 3)) { shadow((c) => rect(q.x - 1.9, q.z - 1.9, q.x + 1.9, q.z + 1.9, c)); rect(q.x - 1.9, q.z - 1.9, q.x + 1.9, q.z + 1.9, q.c); rect(q.x - 0.9, q.z - 0.9, q.x + 0.9, q.z + 0.9, '#f4efe2'); }
            for (const t of this.towers) if (vis(t.x - 2, t.z - 2, t.x + 2, t.z + 2)) { rect(t.x - 1.2, t.z - 1.2, t.x + 1.2, t.z + 1.2, '#d8402f'); rect(t.x - 0.5, t.z - 0.5, t.x + 0.5, t.z + 0.5, '#f4f4f4'); }
        }
        if (typeof Airport !== 'undefined') Airport.drawMap(ctx, X, Y, k, vis);       // o aeroporto
        if (typeof Lagoa !== 'undefined') Lagoa.drawMap(ctx, X, Y, k, vis);           // a orla da Lagoa
        if (this.cristo) Corcovado.drawMap(ctx, X, Y, k, vis);                     // o Corcovado (escadarias, terraço, elevador, trem, mirante)
        // o BONDINHO da Pedra do Farol: o cabo, as estações e as cabines
        const Bd = this.BONDE;
        if (vis(Math.min(Bd.a[0], Bd.b[0]) - 8, Math.min(Bd.a[1], Bd.b[1]) - 8, Math.max(Bd.a[0], Bd.b[0]) + 8, Math.max(Bd.a[1], Bd.b[1]) + 8)) {
            ctx.save(); ctx.strokeStyle = '#2b2f36'; ctx.lineWidth = Math.max(1, 0.4 * k); ctx.setLineDash([Math.max(2, 2 * k), Math.max(2, 1.4 * k)]);
            ctx.beginPath(); ctx.moveTo(X(Bd.a[0]), Y(Bd.a[1])); ctx.lineTo(X(Bd.b[0]), Y(Bd.b[1])); ctx.stroke(); ctx.restore();
            for (const [p, w, d] of [[Bd.a, 5.4, 3.9], [Bd.b, 4.4, 3.4]]) { shadow((c) => rect(p[0] - w, p[1] - d, p[0] + w, p[1] + d, c)); rect(p[0] - w, p[1] - d, p[0] + w, p[1] + d, '#9a3b2c'); }
            if (k >= 1.2) for (const cb of this._cabins || []) { const q = cb.mesh.position; rect(q.x - 1.2, q.z - 1.2, q.x + 1.2, q.z + 1.2, '#d1291f'); }
        }
        // PÍERES de madeira e os barcos atracados
        for (const P of this.piers) {
            if (!vis(P.x0 - 4, P.head[1] - 6, P.x1 + 4, P.head[3] + 6)) continue;
            shadow((c) => { rect(P.x0, P.z0, P.x1, P.z1, c); rect(P.head[0], P.head[1], P.head[2], P.head[3], c); });
            rect(P.x0, P.z0, P.x1, P.z1, '#9b7550'); rect(P.head[0], P.head[1], P.head[2], P.head[3], '#a47c55');
            if (k >= 2) { ctx.fillStyle = 'rgba(60,40,24,0.45)'; for (let x = P.x0; x < P.x1; x += 1.2) ctx.fillRect(X(x), Y(P.z1), Math.max(1, 0.12 * k), (P.z1 - P.z0) * k); }
        }
        // PONTES ESTAIADAS: os pilones (fora do tabuleiro) e o leque de estais
        for (const p of this.pylons) {
            if (!vis(p.x - p.span - 4, p.zm - p.off - 4, p.x + p.span + 4, p.zm + p.off + 4)) continue;
            if (k >= 0.9) {
                ctx.strokeStyle = 'rgba(236,240,245,0.85)'; ctx.lineWidth = Math.max(0.6, 0.15 * k); ctx.beginPath();
                for (const s of [-1, 1]) for (let j = 1; j <= 4; j++) for (const d of [-1, 1]) { ctx.moveTo(X(p.x), Y(p.zm + s * p.off)); ctx.lineTo(X(p.x + d * p.span * j / 4), Y(p.zm + s * (p.hw + p.SW * 0.5))); }
                ctx.stroke();
            }
            for (const s of [-1, 1]) rect(p.x - 1.3, p.zm + s * p.off - 1.3, p.x + 1.3, p.zm + s * p.off + 1.3, '#e9ebee');
            rect(p.x - 0.5, p.zm - p.off, p.x + 0.5, p.zm + p.off, 'rgba(233,235,238,0.7)');
        }
    },
    // A textura do calçadão no mapa: ondas pretas sobre o branco (um período = 6 u).
    _wavePattern(ctx, k) {
        if (!this._waveCv) {
            const cv = document.createElement('canvas'); cv.width = 64; cv.height = 32;
            const g = cv.getContext('2d'); g.fillStyle = '#f1efe8'; g.fillRect(0, 0, 64, 32);
            g.fillStyle = '#22252a'; g.beginPath();
            for (let x = 0; x <= 64; x++) g.lineTo(x, 16 + Math.sin((x / 64) * Math.PI * 2) * 7 - 4);
            for (let x = 64; x >= 0; x--) g.lineTo(x, 16 + Math.sin((x / 64) * Math.PI * 2) * 7 + 4);
            g.closePath(); g.fill();
            this._waveCv = cv;
        }
        const pat = ctx.createPattern(this._waveCv, 'repeat'), s = (6 * k) / 64;
        if (pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0]));
        return pat;
    },

    // ---------------------------------------------------------------- geometria
    meshes(wb) {
        if (!this.built) return;
        this._wb = wb;
        const t0 = performance.now();
        if (typeof Airport !== 'undefined') Airport.meshes(wb);
        if (this.cristo) Corcovado.meshes(wb);
        if (typeof Lagoa !== 'undefined') Lagoa.meshes(wb);
        this._meshPao(wb);
        if (this.beach) this._meshBeach(wb);
        this._meshPiers(wb);
        this._meshPylons(wb);
        console.log(`[MARCOS] geometria em ${(performance.now() - t0).toFixed(0)} ms`);
    },

    // Cor de vértice a partir de '#rrggbb' (ou [r, g, b]) com um fator.
    _c(c, k = 1) { if (Array.isArray(c)) return [c[0] * k, c[1] * k, c[2] * k]; const p = Pixel.hex(c); return [p[0] / 255 * k, p[1] / 255 * k, p[2] / 255 * k]; },
    // Viga entre dois pontos 3D (seção quadrada t), cor col, no lote bt.
    _beam(bt, a, b, t, col) {
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1, d = [dx / L, dy / L, dz / L];
        let u = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        let s = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
        const sl = Math.hypot(...s); s = s.map((v) => v / sl * t / 2);
        u = [d[1] * s[2] - d[2] * s[1], d[2] * s[0] - d[0] * s[2], d[0] * s[1] - d[1] * s[0]].map((v) => v / (t / 2) * t / 2);
        const P = (p, i, j) => [p[0] + s[0] * i + u[0] * j, p[1] + s[1] * i + u[1] * j, p[2] + s[2] * i + u[2] * j];
        const A = [P(a, -1, -1), P(a, 1, -1), P(a, 1, 1), P(a, -1, 1)], B = [P(b, -1, -1), P(b, 1, -1), P(b, 1, 1), P(b, -1, 1)], z3 = [[0, 0], [0, 0], [0, 0]];
        for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4, c = [(A[i][0] + A[j][0]) / 2 - a[0], (A[i][1] + A[j][1]) / 2 - a[1], (A[i][2] + A[j][2]) / 2 - a[2]], cl = Math.hypot(...c) || 1, n = c.map((v) => v / cl);
            bt.tri(A[i], A[j], B[j], n, z3, col); bt.tri(A[i], B[j], B[i], n, z3, col);
        }
        bt.tri(B[0], B[1], B[2], d, z3, col); bt.tri(B[0], B[2], B[3], d, z3, col);
    },
    // Anel elíptico (cx, cz, rx, rz) entre as razões k0 → k1 nas alturas y0 → y1 (inclinado se y0 ≠ y1), n gomos; colFn(i) → cor.
    // tex > 0: lote texturizado (piso de praça...), UV no plano do mundo com um ladrilho a cada `tex` u.
    _ring(bt, cx, cz, rx, rz, k0, k1, y0, y1, n, colFn, up = true, tex = 0) {
        const P = (a, k, y) => [cx + Math.cos(a) * rx * k, y, cz + Math.sin(a) * rz * k], z3 = [[0, 0], [0, 0], [0, 0]];
        const uv = (...p) => (tex ? p.map((q) => [q[0] / tex, -q[2] / tex]) : z3);
        for (let i = 0; i < n; i++) {
            const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, col = colFn(i);
            const A = P(a0, k0, y0), B = P(a1, k0, y0), C = P(a1, k1, y1), D = P(a0, k1, y1);
            const nn = up ? [0, 1, 0] : [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)];
            bt.tri(A, B, C, nn, uv(A, B, C), col); bt.tri(A, C, D, nn, uv(A, C, D), col);
        }
    },
    // Parede da elipse (razão k) de y0 a y1, normal para fora (out = 1) ou para dentro (−1).
    _wall(bt, cx, cz, rx, rz, k, y0, y1, n, colFn, out = 1) {
        const P = (a, y) => [cx + Math.cos(a) * rx * k, y, cz + Math.sin(a) * rz * k], z3 = [[0, 0], [0, 0], [0, 0]];
        for (let i = 0; i < n; i++) {
            const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2, col = colFn(i);
            if (!col) continue;
            const nn = [Math.cos(am) / rx * out, 0, Math.sin(am) / rz * out], l = Math.hypot(nn[0], nn[2]);
            bt.tri(P(a0, y0), P(a1, y0), P(a1, y1), [nn[0] / l, 0, nn[2] / l], z3, col); bt.tri(P(a0, y0), P(a1, y1), P(a0, y1), [nn[0] / l, 0, nn[2] / l], z3, col);
        }
    },

    // The shape of the Pedra do Farol: a monolith of granite, rings of vertices round the summit. The picture (_meshPao) and the ground one
    // stands on (WorldMap.rock) are this same surface. { pos, idx }
    rock() {
        if (this._rock) return this._rock;
        const P = WorldMap.PAO, R = 30, A = 96, rx = 58, rz = 46, H = typeof Relief !== 'undefined' && Relief.on ? Config.relief.pao : 36, pos = [], idx = [];
        for (let i = 0; i <= R; i++) {
            const r = (i / R) * 1.12, rough = WorldMap._ss(0.12, 0.6, r);                       // (the summit is even: one walks on it)
            for (let j = 0; j < A; j++) {
                const a = (j / A) * Math.PI * 2, n = WorldMap._fbm(Math.cos(a) * 3 + 11, Math.sin(a) * 3 + r * 2, 3, 81), rr = r * (0.92 + 0.16 * n);
                pos.push(P.x + Math.cos(a) * rx * rr, (r < 1 ? H * Math.pow(Math.max(0, 1 - Math.pow(r, 2.6)), 0.55) * (1 + 0.12 * (n - 0.5) * rough) : 0) - 0.6, P.z + Math.sin(a) * rz * rr);
            }
        }
        for (let i = 0; i < R; i++) for (let j = 0; j < A; j++) {
            const a = i * A + j, b = i * A + (j + 1) % A, c = (i + 1) * A + j, d = (i + 1) * A + (j + 1) % A;
            idx.push(a, d, b, a, c, d);
        }
        return (this._rock = { pos, idx });
    },
    // The rock itself (painted by the ground's material, TerrainSplat: granite, its water stains, the forest at the foot) and the cable car
    // from the station on the beach to the top (dois cabos, duas cabines indo e vindo).
    _meshPao(wb) {
        const RL = typeof Relief !== 'undefined' && Relief.on, scene = wb.scene, { pos, idx } = this.rock();
        if (RL) this.BONDE.b[2] = Config.relief.pao + 7;                                    // (a estação do alto sobe junto)
        const mesh = new BABYLON.Mesh('paoDeAcucar', scene), vd = new BABYLON.VertexData(), nor = [];
        BABYLON.VertexData.ComputeNormals(pos, idx, nor);
        vd.positions = pos; vd.indices = idx; vd.normals = nor;
        vd.applyToMesh(mesh);
        mesh.isPickable = false; mesh.receiveShadows = true; mesh.freezeWorldMatrix();      // (o material: TerrainBuilder)
        if (wb.shadow) wb.shadow.addShadowCaster(mesh);
        wb.meshes.push(mesh); this.rockMesh = mesh;
        // bondinho: estações, cabos e as cabines (que andam: update)
        const B = this.BONDE, bt = wb._batch('trim', B.a[0], B.a[1]), c = this._c.bind(this);
        bt.solid(B.a[0] - 5, B.a[1] - 3.5, B.a[0] + 5, B.a[1] + 3.5, 0.2, 5.2, c('#e9e4d6'));
        bt.solid(B.a[0] - 5.4, B.a[1] - 3.9, B.a[0] + 5.4, B.a[1] + 3.9, 5.2, 5.8, c('#9a3b2c'));
        MeshBatch.anchor = RL ? { h: 0 } : null;                                           // (a estação do alto e os cabos: alturas absolutas)
        bt.solid(B.b[0] - 4, B.b[1] - 3, B.b[0] + 4, B.b[1] + 3, 30, B.b[2] + 0.6, c('#e9e4d6'));
        bt.solid(B.b[0] - 4.4, B.b[1] - 3.4, B.b[0] + 4.4, B.b[1] + 3.4, B.b[2] + 0.6, B.b[2] + 1.1, c('#9a3b2c'));
        const dx = B.b[0] - B.a[0], dz = B.b[1] - B.a[1], L = Math.hypot(dx, dz), px = -dz / L, pz = dx / L;
        this._cable = [];
        for (const s of [-1.3, 1.3]) {
            const a = [B.a[0] + px * s, B.a[2] + 0.4, B.a[1] + pz * s], b = [B.b[0] + px * s, B.b[2] + 0.4, B.b[1] + pz * s];
            this._beam(bt, a, b, 0.14, c('#3b3f46'));
            this._cable.push([a, b]);
        }
        MeshBatch.anchor = null;
        const cabins = [];
        for (let k = 0; k < 2; k++) {
            const box = BABYLON.MeshBuilder.CreateBox('bondinho' + k, { width: 2.4, height: 2.2, depth: 2.4 }, scene), bm = new BABYLON.StandardMaterial('bondinho' + k, scene);
            bm.diffuseColor = new BABYLON.Color3(0.82, 0.16, 0.12); bm.specularColor = new BABYLON.Color3(0.25, 0.25, 0.25); bm.emissiveColor = new BABYLON.Color3(0.08, 0.02, 0.02);
            box.material = bm; box.isPickable = false;
            const win = BABYLON.MeshBuilder.CreateBox('bondinhoV' + k, { width: 2.5, height: 0.7, depth: 2.5 }, scene), wm = new BABYLON.StandardMaterial('bondinhoV' + k, scene);
            wm.diffuseColor = new BABYLON.Color3(0.55, 0.75, 0.86); wm.specularColor = new BABYLON.Color3(0.5, 0.5, 0.5);
            win.material = wm; win.parent = box; win.position.y = 0.35; win.isPickable = false;
            cabins.push({ mesh: box, t: k ? 0.85 : 0.15, dir: k ? -1 : 1, cable: this._cable[k] });
            wb.meshes.push(box, win);
        }
        this._cabins = cabins;
        this.update(0);
    },
    // ---------------------------------------------------------------- the ride
    // The fare is for both ways: at the top one gets out on the bare rock and takes the car down when one wants (in the flat world there is no
    // top to walk on: the car waits a little and comes back).
    // The station the player is at: 'a' (beach), 'b' (top) or null.
    _bondeSpot(g) {
        if (!this._cabins || this.ride || g.mode !== 'player') return null;
        const pl = g.player, p = pl.position;
        if (pl.onDeck || pl.underBridge || pl.busy || pl.frozen) return null;
        const near = (k, r) => hypot(p.x - this.BONDE[k][0], p.z - this.BONDE[k][1]) < r;
        return near('a', 7.5) ? 'a' : near('b', 10) && Relief.at(p.x, p.z) > Config.relief.pao * 0.8 ? 'b' : null;
    },
    prompt(g) {
        const at = this._bondeSpot(g);
        return !at ? '' : at === 'a' ? `<b>E</b> Bondinho da Pedra do Farol — ${brl(this.BONDE_FARE)}<small>ida e volta, até o alto do penedo</small>` : '<b>E</b> Bondinho da Pedra do Farol<small>descer até a praia (já está pago)</small>';
    },
    interact(g) {
        const at = this._bondeSpot(g);
        if (!at) return false;
        const pl = g.player, inv = g.inventory;
        if (at === 'a') {
            if (inv.cash < this.BONDE_FARE) { g._flash(`Bondinho: ${brl(this.BONDE_FARE)} — dinheiro insuficiente`); return true; }
            inv.cash -= this.BONDE_FARE;
        }
        pl.cancelSequence(); pl.action = null; pl.velocity.setAll(0);
        pl.setVisible(false); pl.frozen = true; pl.invulnerable = true;
        this._net = this._net || { name: 'Bondinho', parts: [] };                  // (lá em cima a câmera mira a cabine: Game, pl.walk/deckH)
        pl.walk = this._net; pl.onDeck = true; pl.roof = null;
        this.ride = { g, t: 0, up: at === 'a' };
        g._flash(at === 'a' ? `🚡 Bondinho da Pedra do Farol (−${brl(this.BONDE_FARE)}): subindo…` : '🚡 Bondinho da Pedra do Farol: descendo…');
        return true;
    },
    // Multiplicador do zoom automático no passeio: abre com a altura da cabine.
    zoomFor(pl) { return this.ride && pl.walk === this._net ? 1 + 1.25 * Math.min(1, (pl.deckH || 0) / 30) : 1; },
    _rideStep(dt) {
        const R = this.ride, g = R.g, pl = g.player, [tu, tw, td] = this.BONDE_T, C = this._cabins, T = R.up ? tu : td, real = Relief.on;
        R.t += dt;
        const e = Math.min(1, R.t / T), k = R.up ? e * e * (3 - 2 * e) : 1 - e * e * (3 - 2 * e);
        C[0].t = k; C[0].dir = 0; C[1].t = 1 - k; C[1].dir = 0;                      // (as duas cabines se cruzam no meio, como o de verdade)
        if (pl.alive && R.up && !real && R.t >= T + tw) { this.ride = { g, t: 0, up: false }; return; }
        if (!pl.alive || (R.t >= T && (real || !R.up))) {
            const [x, z] = this.BONDE_EXIT[R.up && pl.alive ? 'b' : 'a'];
            pl.frozen = false; pl.invulnerable = false; pl.setVisible(true);
            pl.position.x = x; pl.position.z = z;
            pl.walk = null; pl.onDeck = false; pl.deckH = 0; pl.actor.mesh.position.y = pl.baseY;
            C[0].dir = R.up ? -1 : 1; C[1].dir = -C[0].dir;
            this.ride = null;
            g._flash(R.up ? '🚡 Alto da Pedra do Farol — a baía inteira lá embaixo. Cuidado com a beirada' : 'De volta à estação da praia');
            return;
        }
        const q = C[0].mesh.position;
        const rl = typeof Relief !== 'undefined' ? Relief.at(q.x, q.z) : 0;                 // (relevo: a cabine é absoluta; o personagem já sobe o chão dali)
        pl.position.x = q.x; pl.position.z = q.z; pl.deckH = Math.max(0, q.y - 0.5 - rl); pl._walkSt = { x: q.x, z: q.z, h: pl.deckH };
    },

    update(dt) {
        if (this.cristo) Corcovado.update(dt);                                  // (o elevador, o trem e as viagens)
        if (!this._cabins) return;
        if (this.ride) this._rideStep(dt);
        for (const C of this._cabins) {
            C.t += C.dir * dt / 70;                                                             // ~70 s de uma estação à outra
            if (C.t > 1) { C.t = 1; C.dir = -1; } else if (C.t < 0) { C.t = 0; C.dir = 1; }
            const [a, b] = C.cable, t = C.t, sag = Math.sin(t * Math.PI) * 1.4;
            C.mesh.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 1.6 - sag, a[2] + (b[2] - a[2]) * t);
        }
    },

    _meshBeach(wb) {
        const B = this.beach, h = Config.city.curbHeight, from = CityGrid.WALK_W;
        // the promenade: waves of black and white stone, going on from the walk of the avenue (CityGrid._edgeWalks)
        for (const st of B.strips) {
            const rows = [];
            let s = 0;
            st.inner.forEach((a, i) => {
                if (i) s += hypot(a[0] - st.inner[i - 1][0], a[1] - st.inner[i - 1][1]);
                const p = st.inner[Math.max(0, i - 1)], q = st.inner[Math.min(st.inner.length - 1, i + 1)], sea = st.n[i][1] * (q[0] - p[0]) - st.n[i][0] * (q[1] - p[1]) > 0;      // (is the sea on the left?)
                const row = [{ p: [a[0], h, a[1]], uv: [s / 4, from / 4], tone: 1 }, { p: [st.outer[i][0], h, st.outer[i][1]], uv: [s / 4, (from + B.W) / 4], tone: 1 }];
                rows.push(sea ? row.reverse() : row);
            });
            wb._rows('sidewalk_ondas', rows);
        }
        // meio-fio do lado da areia; quiosques e postos de salva-vidas
        const c = this._c.bind(this);
        for (const st of B.strips) for (let i = 1; i < st.outer.length; i++) {
            const p = st.outer[i - 1], q = st.outer[i], bt = wb._batch('trim', p[0], p[1]);
            this._beam(bt, [p[0], 0.1, p[1]], [q[0], 0.1, q[1]], 0.26, c('#d6d3cb'));
        }
        for (const k of this.kiosks) this._kiosk(wb._batch('trim', k.x, k.z), k.x, k.z, SunFade.hex(k.c, SunFade.SIGN));
        for (const t of this.towers) this._lifeguardPost(wb._batch('trim', t.x, t.z), t.x, t.z);
    },

    // A KIOSK of the sea front: open on its four sides, a counter of wooden slats around the kitchen, slim posts and a flat white roof much
    // wider than the counter, with the band of the brand on its edge.
    _kiosk(b, x, z, brand) {
        const c = this._c.bind(this), box = (r, y0, y1, colour) => b.solid(x - r, z - r, x + r, z + r, y0, y1, colour), wood = c('#8d7356'), slat = c('#7a6249'), steel = c('#a9adaf');
        box(2.1, 0, 0.12, c('#a39f96'));
        for (const [w, d, ox, oz] of [[1.5, 0.22, 0, -1.28], [1.5, 0.22, 0, 1.28], [0.22, 1.06, -1.28, 0], [0.22, 1.06, 1.28, 0]]) {      // (the counter: a ring, one walks around it)
            b.solid(x + ox - w, z + oz - d, x + ox + w, z + oz + d, 0.12, 1.04, wood);
            for (const y of [0.32, 0.56, 0.8]) b.solid(x + ox - w - 0.02, z + oz - d - 0.02, x + ox + w + 0.02, z + oz + d + 0.02, y, y + 0.05, slat);
            b.solid(x + ox - w - 0.1, z + oz - d - 0.1, x + ox + w + 0.1, z + oz + d + 0.1, 1.04, 1.1, c('#d8d3c7'));
        }
        b.solid(x - 0.62, z - 0.5, x + 0.62, z + 0.5, 0.12, 2.5, c('#cfcbc0'));                    // (the kitchen, the fridges and the shelf of bottles)
        for (const s of [-1, 1]) {
            b.solid(x - 0.5, z + s * 0.52 - 0.02, x + 0.5, z + s * 0.52 + 0.02, 0.2, 1.9, c('#2f3436'));
            b.solid(x - 0.56, z + s * 0.58 - 0.06, x + 0.56, z + s * 0.58 + 0.06, 1.98, 2.3, brand);
        }
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cyl(x + sx * 1.62, z + sz * 1.62, 0.05, 0.12, 2.5, steel, 6);
        box(2.3, 2.5, 2.54, c('#8b8a84'));
        box(2.42, 2.54, 2.8, brand);
        box(2.46, 2.8, 2.88, c('#e6e3da'));
    },

    // A LIFEGUARD POST: the concrete ones of Copacabana, a closed base with the showers and the glazed look-out leaning over the sand.
    _lifeguardPost(b, x, z) {
        const c = this._c.bind(this), box = (rx, rz, y0, y1, colour) => b.solid(x - rx, z - rz, x + rx, z + rz, y0, y1, colour), wall = c('#dcd7ca');
        box(1.2, 1.2, 0, 2.5, wall);
        b.solid(x - 0.42, z - 1.23, x + 0.42, z + 1.23, 0.05, 2.05, c('#6f7477'));                   // (a door on two sides)
        box(1.22, 1.22, 0, 0.35, c('#8f8b82'));
        box(1.5, 1.5, 2.5, 2.72, c('#c9c4b7'));
        box(1.3, 1.3, 2.72, 3.4, wall);
        box(1.24, 1.24, 3.4, 4.2, c('#3b464c'));                                             // (the glass of the look-out)
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.solid(x + sx * 1.22 - 0.09, z + sz * 1.22 - 0.09, x + sx * 1.22 + 0.09, z + sz * 1.22 + 0.09, 3.4, 4.2, wall);
        box(1.55, 1.55, 4.2, 4.42, wall);
        box(1.33, 1.33, 2.9, 3.12, SunFade.hex('#d9482b', SunFade.SIGN));                    // (the red band of the fire brigade)
        b.cyl(x + 0.9, z + 0.9, 0.03, 4.42, 6.4, c('#9a9da0'), 5);
    },

    _meshPiers(wb) {
        const c = this._c.bind(this), wood = c('#9a7448'), woodD = c('#6e5233'), post = c('#4a3a28');
        for (const p of this.piers) {
            const bt = wb._batch('trim', p.x0, p.z0);
            bt.solid(p.x0, p.z0, p.x1, p.z1, 0.25, 0.5, wood);
            const h = p.head; bt.solid(h[0], h[1], h[2], h[3], 0.25, 0.5, wood);
            for (let x = p.x0 + 1; x < p.x1; x += 4) for (const z of [p.z0 + 0.2, p.z1 - 0.2]) bt.solid(x - 0.2, z - 0.2, x + 0.2, z + 0.2, -1.5, 0.75, post);
            for (const z of [h[1] + 0.3, h[3] - 0.3]) bt.solid(h[0], z - 0.12, h[2], z + 0.12, 0.5, 1.4, woodD);
        }
    },

    _meshPylons(wb) {
        const c = this._c.bind(this), white = c('#eef0f2'), cable = c('#b8bcc2');
        for (const P of this.pylons) {
            const bt = wb._batch('btrim', P.x, P.zm), top = 31;
            const legs = [-1, 1].map((s) => ({ b: [P.x, -1.5, P.zm + s * P.off], t: [P.x, top, P.zm + s * (P.off - 3.2)] }));
            for (const L of legs) this._beam(bt, L.b, L.t, 1.9, white);
            this._beam(bt, [P.x, 22, P.zm - P.off + 1.2], [P.x, 22, P.zm + P.off - 1.2], 1.4, white);
            this._beam(bt, [P.x, top - 0.6, P.zm - P.off + 3.2], [P.x, top - 0.6, P.zm + P.off - 3.2], 1.2, white);
            // estais: leque dos dois lados (ao longo da ponte), do alto de cada perna até a borda do tabuleiro
            for (const L of legs) for (const d of [-1, 1]) for (let k = 0; k < 7; k++) {
                const dx = 8 + k * (P.span / 7), y = top - 1 - k * 0.7, zEdge = P.zm + Math.sign(L.b[2] - P.zm) * (P.hw + P.SW + 0.2);
                const ex = P.x + d * dx;
                this._beam(bt, [L.t[0], y, L.t[2]], [ex, (typeof Relief !== 'undefined' ? Relief.deck(ex, P.zm) : 0) + 1.15, zEdge], 0.16, cable);
            }
            for (const L of legs) wb._collider('pylon', L.b[0] - 1.1, L.b[2] - 1.1, L.b[0] + 1.1, L.b[2] + 1.1, 30);
        }
    },
};
