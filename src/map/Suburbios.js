// ============================================================================
// Suburbios — os BAIRROS a oeste do Centro, no lugar do estádio, das fazendas e do pântano. Cada bairro ocupa o miolo entre vias que já
// existem (rodovias, avenidas, a Av. do Contorno): a borda dele é o próprio eixo dessas vias, então toda rua de dentro termina nelas em T.
//   • VILA COLOSSO   (Rodovia Central ↔ Av. das Palmeiras): quarteirões compactos, prédios médios com comércio no térreo, praças.
//   • JARDIM PALMEIRAS (Av. das Palmeiras ↔ Rodovia dos Lagos): prédios baixos e sobrados.
//   • PARQUE INDUSTRIÁRIO (ao sul do aeroporto): prédios baixos → casas geminadas.
//   • LAGO AZUL      (a oeste, em volta do lago): casas geminadas e casas soltas.
//   • LAGOA DA PRATA (em volta da Lagoa): anéis e ruas radiais, arranha-céus residenciais de alto padrão (os lotes: LOTS.lagoa).
//   • VALE DAS ACÁCIAS (o sudoeste): ruas curvas, dois bosques ovais com anel de casas; a altura cai de leste para oeste (ALT).
// Malha: duas famílias de linhas num lençol suave (_grid), recortadas pelo contorno (CityGrid._clipLine: chegada em T de frente, nada de
// quarteirão-fiapo). Os anéis (OVAIS) são furos do contorno: as ruas chegam neles como na borda.
//   plan(P)   (CityGrid._makePlan, depois das estradas)     zoneAt(x, z) → bairro ou null     pick(x, z, r, area) → { biome, sub }
//   isLake(x, z)  o oval com água (não vira quarteirão)
// ============================================================================

const Suburbios = {
    // borda: as vias em ordem (RuralRoads.routes; 'CITY' = a Av. do Contorno). du/dv: distância entre as ruas N-S / L-O; warp: o lençol.
    ZONES: [
        { id: 'colosso', name: 'Vila Colosso', lx: -410, lz: 95, borda: ['R7', 'R4', 'CITY', 'PALM'], du: [46, 58, 52, 66], dv: [44, 56, 50], warp: 5, wl: 120 },
        { id: 'palmeiras', name: 'Jardim Palmeiras', lx: -420, lz: -140, borda: ['R7', 'PALM', 'CITY', 'R5'], du: [58, 70, 64], dv: [48, 60, 54], warp: 11, wl: 150 },
        { id: 'industriario', name: 'Parque Industriário', lx: -665, lz: -140, borda: ['R7', 'AERO', 'R6S', 'R5'], du: [66, 80, 72], dv: [50, 58], warp: 14, wl: 140 },
        { id: 'lagoazul', name: 'Lago Azul', lx: -1000, lz: -215, borda: ['AERO', 'R2', 'R5', 'R6S'], du: [70, 88, 78], dv: [50, 60], warp: 20, wl: 150 },
        { id: 'lagoa', name: 'Lagoa da Prata', lx: -402, lz: -560, borda: ['R7', 'R5', 'CITY', 'R3'], aneis: [50, 98, 148, 200, 256], passo: 50 },
        { id: 'acacias', name: 'Vale das Acácias', lx: -860, lz: -560, borda: ['R5', 'R2', 'R3', 'R7'], du: [76, 96, 84], dv: [54, 64, 58], warp: 26, wl: 170 },
    ],
    // Anéis ovais: rua em volta; `nucleo` = um segundo anel por dentro (o bosque) com `raios` ruas ligando os dois; `lago` = água dentro.
    OVAIS: [
        { zona: 'lagoazul', x: -1003, z: -138, rx: 98, rz: 70, lago: true, name: 'Rua do Lago Azul' },
        { zona: 'acacias', x: -838, z: -420, rx: 142, rz: 92, nucleo: [80, 34], raios: 6, name: 'Alameda das Acácias' },
        { zona: 'acacias', x: -690, z: -652, rx: 98, rz: 78, nucleo: [42, 24], raios: 4, name: 'Alameda dos Jatobás' },
    ],
    NOMES: {
        v: ['Rua das Mangueiras', 'Rua Dr. Anísio', 'Rua Sete Quedas', 'Rua Professor Lemos', 'Rua do Sabiá', 'Rua Coronel Batista', 'Rua das Violetas', 'Rua Santa Rita', 'Rua dos Ferroviários', 'Rua Dona Zélia', 'Rua do Cruzeiro', 'Rua Maestro Tavares'],
        h: ['Rua das Orquídeas', 'Rua Padre Honório', 'Rua Nova Esperança', 'Rua do Coreto', 'Rua Tenente Moura', 'Rua dos Cravos', 'Rua Bela Vista', 'Rua São Benedito', 'Rua da Padaria', 'Rua Capitão Lira', 'Rua dos Operários', 'Rua Boa Morada'],
    },
    zonas: [],                    // { Z, loop, O } depois do plan
    aneis: [],                    // { C, pts, nucleo } depois do plan

    plan(P) {
        const t0 = performance.now();
        this.zonas = []; this.aneis = [];
        let n = 0;
        for (const Z of this.ZONES) {
            const loop = this._borda(Z.borda);
            if (!loop) { console.warn('[SUBÚRBIOS] sem borda: ' + Z.name); continue; }
            const rings = this.OVAIS.filter((C) => C.zona === Z.id).map((C) => this._anel(P, C));
            const O = CityGrid._outlineObj(loop.concat([loop[0]]), loop);
            for (const r of rings) CityGrid._outlineHole(O, r.pts);
            if (Z.aneis) CityGrid._outlineHole(O, RuralRoads.routes.LG.slice(0, -1));
            this.zonas.push({ Z, loop, O });
            n += Z.aneis ? this._radial(P, Z, O) : this._grid(P, Z, O);
        }
        console.log(`[SUBÚRBIOS] ${this.zonas.length} bairros, ${n} ruas, ${this.aneis.length} anéis em ${(performance.now() - t0).toFixed(0)} ms`);
    },

    // ------------------------------------------------------------------ borda
    _rota(id) { return id === 'CITY' ? CityGrid.cityPath : RuralRoads.routes[id]; },
    // Onde a rota A toca a rota B: { s (índice fracionário em A), p } ou null.
    _toque(A, B) {
        let best = null, bd = Infinity;
        for (const s of [0, A.length - 1]) for (let j = 0; j + 1 < B.length; j++) { const d = WorldMap._segDist(A[s][0], A[s][1], B[j][0], B[j][1], B[j + 1][0], B[j + 1][1]); if (d < bd) { bd = d; best = { s, p: A[s] }; } }
        if (bd < 1) return best;
        for (let i = 0; i + 1 < A.length; i++) {
            const a = A[i], b = A[i + 1], sx = b[0] - a[0], sz = b[1] - a[1], l2 = sx * sx + sz * sz || 1;
            const test = (q) => { const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * sx + (q[1] - a[1]) * sz) / l2)), x = a[0] + sx * t, z = a[1] + sz * t, d = hypot(q[0] - x, q[1] - z); if (d < bd) { bd = d; best = { s: i + t, p: [x, z] }; } };
            for (const q of B) test(q);
            for (let j = 0; j + 1 < B.length; j++) { const X = CityGrid._segX(a, b, B[j], B[j + 1]); if (X) test(X); }
        }
        return bd < 6 ? best : null;
    },
    // Laço fechado (anti-horário) pelos eixos das vias, na ordem dada.
    _borda(ids) {
        const R = ids.map((id) => this._rota(id)), N = R.length, out = [];
        if (R.some((r) => !r)) return null;
        for (let k = 0; k < N; k++) {
            const A = R[k], a = this._toque(A, R[(k + N - 1) % N]), b = this._toque(A, R[(k + 1) % N]);
            if (!a || !b) return null;
            out.push(a.p);
            if (a.s <= b.s) for (let i = Math.floor(a.s) + 1; i <= Math.floor(b.s); i++) out.push(A[i]);
            else for (let i = Math.floor(a.s); i > b.s; i--) out.push(A[i]);
        }
        const L = out.filter((p, i) => { const q = out[(i + 1) % out.length]; return hypot(p[0] - q[0], p[1] - q[1]) > 0.5; });
        return CityGrid._polyArea(L) < 0 ? L.reverse() : L;
    },

    // ------------------------------------------------------------------ anéis
    _oval(x, z, rx, rz, step = 6) {
        const n = Math.max(24, Math.round(Math.PI * (rx + rz) / step)), P = [];
        for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, k = 1 + 0.05 * Math.sin(2 * a + x) + 0.035 * Math.cos(3 * a + z); P.push([x + Math.cos(a) * rx * k, z + Math.sin(a) * rz * k]); }
        return P;
    },
    // (o laço em duas metades: um laço sozinho começaria e acabaria no mesmo nó)
    _laco(P, L, name) { const h = L.length >> 1; P.addPath(L.slice(0, h + 1), 'city', { name }); P.addPath(L.slice(h).concat([L[0]]), 'city', { name }); },
    _anel(P, C) {
        const pts = this._oval(C.x, C.z, C.rx, C.rz), r = { C, pts, nucleo: null };
        this._laco(P, pts, C.name);
        if (C.nucleo) {
            const In = r.nucleo = this._oval(C.x, C.z, C.nucleo[0], C.nucleo[1]);
            this._laco(P, In, 'Rua do Bosque');
            for (let k = 0; k < C.raios; k++) {
                const f = (k + 0.35) / C.raios, q = pts[Math.round(f * pts.length) % pts.length];
                let p = In[0]; for (const v of In) if (hypot(v[0] - q[0], v[1] - q[1]) < hypot(p[0] - q[0], p[1] - q[1])) p = v;
                P.addPath([p, q], 'city', { name: `Travessa ${'ABCDEFGH'[k]}` });
            }
        }
        this.aneis.push(r);
        return r;
    },

    // ------------------------------------------------------------------ malha
    _grid(P, Z, O) {
        const [x0, z0, x1, z1] = O.box, rng = Pixel.rng(4000 + Math.round(Math.abs(x0 + z0))), pad = 40;
        const linhas = (a, b, S) => { const L = []; for (let v = a + S[0] * (0.35 + rng() * 0.3); v < b; v += S[Math.floor(rng() * S.length)]) L.push(v); return L; };
        const xs = linhas(x0, x1, Z.du), zs = linhas(z0, z1, Z.dv), n2 = (a, b, s) => WorldMap._fbm(a, b, 2, s) * 2 - 1;
        const M = (u, v) => [u + Z.warp * 1.6 * n2(u / Z.wl, v / Z.wl, 811), v + Z.warp * 1.6 * n2(u / Z.wl + 5.1, v / Z.wl + 8.7, 812)];
        const linha = (vert, c, a, b, at) => {
            const vs = new Set(at), L = [], cross = new Set(), X = new Set(at);
            for (let v = a - pad; v <= b + pad; v += 6) vs.add(v);
            [...vs].sort((p, q) => p - q).forEach((v, i) => { L.push(vert ? M(c, v) : M(v, c)); if (X.has(v)) cross.add(i); });
            return CityGrid._clipLine(L, cross, O);
        };
        let n = 0;
        const add = (list, vert, c, k) => { for (const q of list) { P.addPath(q, 'city', { name: this.NOMES[vert ? 'v' : 'h'][(k + Z.id.length * 3) % 12], line: { v: vert, at: c, d: 'suburbio' } }); n++; } };
        xs.forEach((x, k) => add(linha(true, x, z0, z1, zs), true, x, k));
        zs.forEach((z, k) => add(linha(false, z, x0, x1, xs), false, z, k));
        return n;
    },

    // Em volta da Lagoa: ruas paralelas à avenida dela (a `aneis` u do eixo) e radiais a cada ~`passo` u (da avenida até a borda).
    _radial(P, Z, O) {
        const N = Lagoa.N, R0 = Lagoa.RING, L0 = Lagoa.loop(R0), k = Math.round(L0.len / Z.passo / 2) * 2, D = Z.aneis, S = Lagoa._shore();
        const idx = Array.from({ length: k }, (_, j) => { const s = (j + 0.5) / k * L0.len, q = Lagoa.loopAt(L0, s); let b = 0, bd = Infinity; for (let i = 0; i < N; i++) { const d = hypot(S[i].x + S[i].nx * R0 - q.x, S[i].z + S[i].nz * R0 - q.z); if (d < bd) { bd = d; b = i; } } return b; });
        let n = 0;
        const add = (L, cross, name, v) => { for (const q of CityGrid._clipLine(L, cross, O)) { P.addPath(q, 'city', { name, line: { v, at: 0, d: 'suburbio' } }); n++; } };
        idx.forEach((i, j) => {
            const cross = new Set(), fim = D[D.length - 1] + 60, ds = [...new Set([-8, ...Array.from({ length: Math.ceil(fim / 6) }, (_, q) => q * 6 + 3), ...D])].filter((d) => d <= fim).sort((a, b) => a - b);
            const pts = ds.map((d, m) => { if (D.includes(d)) cross.add(m); return Lagoa.at(i, R0 + d); });
            add(pts, cross, this.NOMES.h[(j * 5) % 12], false);
        });
        const oeste = S.reduce((b, p, i) => (p.x < S[b].x ? i : b), 0);                       // (cada anel começa a oeste, onde a rodovia passa rente: ali ele se abre)
        D.forEach((d, m) => {
            const pts = [], cross = new Set();
            for (let t = 0; t <= N; t++) { const i = (oeste + t) % N; if (idx.includes(i)) cross.add(pts.length); pts.push(Lagoa.at(i, R0 + d)); }
            add(pts, cross, this.NOMES.v[(m * 7 + 2) % 12], true);
        });
        return n;
    },

    // ------------------------------------------------------------------ consultas
    zoneAt(x, z) {
        for (const q of this.zonas) { const b = q.O.box; if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && RoadPlan.inPoly(q.loop, x, z)) return q.Z; }
        return null;
    },
    isLake(x, z) { return this.aneis.some((r) => r.C.lago && RoadPlan.inPoly(r.pts, x, z)); },
    _bosque(x, z) { return this.aneis.some((r) => r.nucleo && RoadPlan.inPoly(r.nucleo, x, z)); },
    // Altura: 1 no leste (perto da Lagoa e do Centro) → 0 no oeste.
    alt(x) { return Math.max(0, Math.min(1, (x + 1150) / 650)); },
    // Bioma e estilo de lote (`sub`: CityGrid.LOTS) de um quarteirão no ponto (x, z); r = sorteio 0..1.
    pick(x, z, r, area) {
        const Z = this.zoneAt(x, z);
        if (!Z) return null;
        if (this._bosque(x, z)) return { biome: 'park' };
        if (Z.id === 'lagoa') return Lagoa.zone(x, z, 0) || r > 0.05 ? { biome: 'lagoa' } : { biome: r < 0.03 ? 'plaza' : 'park' };
        if (Z.id === 'colosso') return r < 0.06 ? { biome: 'plaza' } : r < 0.11 ? { biome: 'park' } : r < 0.72 ? { biome: 'commercial', sub: 'bairro' } : { biome: 'residential', sub: 'bairro' };
        if (r < 0.06) return { biome: r < 0.025 ? 'plaza' : 'park' };
        const h = this.alt(x), q = (r - 0.06) / 0.94;
        if (Z.id === 'industriario' && q > 0.65) return { biome: 'industrial' };                  // (galpões e oficinas)
        if (h > 0.45 && q < 0.12) return { biome: 'commercial', sub: 'bairrinho' };
        return { biome: 'residential', sub: q < (h - 0.45) * 1.5 ? 'predinhos' : q < h * 1.35 ? 'geminadas' : 'casas' };
    },
};
