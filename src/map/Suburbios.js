// ============================================================================
// Suburbios — os BAIRROS a oeste do Centro. As ruas deles vêm do atlas viário (map/RoadAtlas.js); aqui ficam os limites de cada bairro (o
// próprio eixo das rodovias e avenidas em volta) e o que se constrói nele.
//   • VILA COLOSSO   (Rodovia Central ↔ Av. das Palmeiras): quarteirões compactos, prédios médios com comércio no térreo, praças.
//   • JARDIM PALMEIRAS (Av. das Palmeiras ↔ Av. dos Lagos): prédios baixos e sobrados.
//   • PARQUE INDUSTRIÁRIO (ao sul do aeroporto): prédios baixos → casas geminadas.
//   • LAGO AZUL      (a oeste, em volta do lago): casas geminadas e casas soltas.
//   • LAGOA DA PRATA (em volta da Lagoa): arranha-céus residenciais de alto padrão (os lotes: LOTS.lagoa).
//   • VALE DAS ACÁCIAS (o sudoeste): ruas curvas, um condomínio e um bosque com anel de casas; a altura cai de leste para oeste (ALT).
//   plan()   (CityGrid._makePlan, depois das estradas)     zoneAt(x, z) → bairro ou null     pick(x, z, r) → { biome, sub }
//   isLake(x, z)  o oval com água (não vira quarteirão)   isWoods(x, z)  o anel com um bosque no meio (parque)
// ============================================================================

const Suburbios = {
    // borda: as vias em ordem (RuralRoads.routes; 'CITY' = a Av. do Contorno).
    ZONES: [
        { id: 'colosso', name: 'Vila Colosso', lx: -410, lz: 95, borda: ['R7', 'R4', 'CITY', 'PALM'] },
        { id: 'palmeiras', name: 'Jardim Palmeiras', lx: -420, lz: -140, borda: ['R7', 'PALM', 'CITY', 'R5'] },
        { id: 'industriario', name: 'Parque Industriário', lx: -665, lz: -140, borda: ['R7', 'AERO', 'R6S', 'R5'] },
        { id: 'lagoazul', name: 'Lago Azul', lx: -1000, lz: -215, borda: ['AERO', 'R2', 'R5', 'R6S'] },
        { id: 'lagoa', name: 'Lagoa da Prata', lx: -402, lz: -560, borda: ['R7', 'R5', 'CITY', 'R3'] },
        { id: 'acacias', name: 'Vale das Acácias', lx: -860, lz: -560, borda: ['R5', 'R2', 'R3', 'R7'] },
    ],
    // Ruas em anel com alguma coisa no meio: um lago ou um bosque.
    ANEIS: [{ street: 'o_azul', dentro: 'lago' }, { street: 'o_jatobas', dentro: 'bosque' }],
    zonas: [],                    // { Z, loop, box } depois do plan
    aneis: [],                    // { pts, dentro } depois do plan

    plan() {
        this.zonas = [];
        for (const Z of this.ZONES) {
            const loop = this._borda(Z.borda);
            if (!loop) { console.warn('[SUBÚRBIOS] sem borda: ' + Z.name); continue; }
            this.zonas.push({ Z, loop, box: PolyKit.box(loop) });
        }
        this.aneis = this.ANEIS.map((A) => ({ pts: RoadAtlas.line(A.street), dentro: A.dentro }));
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

    // ------------------------------------------------------------------ consultas
    zoneAt(x, z) {
        for (const q of this.zonas) { const b = q.box; if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && RoadPlan.inPoly(q.loop, x, z)) return q.Z; }
        return null;
    },
    _dentro(o, x, z) { return this.aneis.some((r) => r.dentro === o && RoadPlan.inPoly(r.pts, x, z)); },
    isLake(x, z) { return this._dentro('lago', x, z); },
    isWoods(x, z) { return this._dentro('bosque', x, z); },
    // Altura: 1 no leste (perto da Lagoa e do Centro) → 0 no oeste.
    alt(x) { return Math.max(0, Math.min(1, (x + 1150) / 650)); },
    // Bioma e estilo de lote (`sub`: CityGrid.LOTS) de um quarteirão no ponto (x, z); r = sorteio 0..1.
    pick(x, z, r) {
        const Z = this.zoneAt(x, z);
        if (!Z) return null;
        if (this.isWoods(x, z)) return { biome: 'park' };
        if (Z.id === 'lagoa') return Lagoa.zone(x, z, 0) || r > 0.05 ? { biome: 'lagoa' } : { biome: r < 0.03 ? 'plaza' : 'park' };
        if (Z.id === 'colosso') return r < 0.06 ? { biome: 'plaza' } : r < 0.11 ? { biome: 'park' } : r < 0.72 ? { biome: 'commercial', sub: 'bairro' } : { biome: 'residential', sub: 'bairro' };
        if (r < 0.06) return { biome: r < 0.025 ? 'plaza' : 'park' };
        const h = this.alt(x), q = (r - 0.06) / 0.94;
        if (Z.id === 'industriario' && q > 0.65) return { biome: 'industrial' };                  // (galpões e oficinas)
        if (h > 0.45 && q < 0.12) return { biome: 'commercial', sub: 'bairrinho' };
        return { biome: 'residential', sub: q < (h - 0.45) * 1.5 ? 'predinhos' : q < h * 1.35 ? 'geminadas' : 'casas' };
    },
};
