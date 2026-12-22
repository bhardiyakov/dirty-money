// ============================================================================
// Bairros — o bairro do interior montado à mão (os do oeste, com ruas e quarteirões, são o Suburbios; o resto é o RuralPlan, espalhado):
//   • ALTO DA SERRA (o planalto a noroeste, entre a Serra do Norte e a do Oeste, de frente para o mar — um Campos do Jordão): rico e
//     calmo. Estradas de asfalto estreitas e sinuosas (classe 'serra'), a VILA (largo de pedra com chalés enxaimel: fondue, chocolate,
//     boutique, café, bar), MANSÕES muradas (casarão de pedra ou chalé grande, piscina, deck, jardim de hortênsias, portão com
//     luminária) ao longo das estradas, chalés soltos na mata, araucárias por toda parte.
// O Morro do Mirante (a favela do C.P.C) fica no FavelaPlan (FavelaSul); aqui só entra no `zoneAt`/rótulos.
// Peças soltas (`pieces` dos quarteirões: piscina, varanda, horta, poço, cruz, traves, postes...) são desenhadas no WorldBuilder._pieces.
// Roda dentro do RuralPlan.build (depois do relevo), antes das cabanas genéricas (que ficam fora do bairro). Determinístico.
// ============================================================================

const Bairros = {
    // Contornos (laços [x, z]) e onde vai o nome no mapa.
    ZONES: [
        { id: 'serra', name: 'Alto da Serra', label: 'ALTO DA SERRA', lx: -1320, lz: 760,
            poly: [[-1458, 908], [-1300, 916], [-1200, 914], [-1100, 950], [-950, 966], [-876, 952], [-876, 902], [-1186, 892], [-1190, 780], [-1202, 618], [-1300, 596], [-1446, 588]] },
    ],
    stats: null,
    reserved: [],                 // áreas já ocupadas por uma mansão/vila (nada mais entra nelas)
    villages: [],                 // { id, zone, name, x, z } (largos das vilas)

    _inPoly(P, x, z) {
        let c = false;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < P[j][0] + (P[i][0] - P[j][0]) * (z - P[j][1]) / (P[i][1] - P[j][1])) c = !c;
        return c;
    },
    // 'serra' | null
    zoneAt(x, z) {
        if (x > -790 || x < -1460 || z < -270 || z > 970 || (z > 150 && z < 585)) return null;      // (fora das duas caixas: rápido)
        if (typeof Airport !== 'undefined' && Airport.covers(x, z, 4)) return null;      // (o aeroporto)
        for (const Z of this.ZONES) if (this._inPoly(Z.poly, x, z)) return Z.id;
        return null;
    },
    zone(id) { return this.ZONES.find((z) => z.id === id) || null; },

    // ================================================================= construção
    build(R) {
        const t0 = performance.now();
        this.R = R; this.rng = Pixel.rng(70707); this.villages = []; this.reserved = []; this.stats = { mansoes: 0, chales: 0 };
        R.blk.pieces = R.blk.pieces || [];
        R.inZone = true;
        this._serra();
        R.inZone = false;
        console.log(`[BAIRROS] Alto da Serra: ${this.stats.mansoes} mansões, ${this.stats.chales} chalés em ${(performance.now() - t0).toFixed(0)} ms`);
    },

    // ---------------------------------------------------------------- utilidades
    get B() { return WorldMap.B; },
    _pick(a) { return a[Math.floor(this.rng() * a.length)]; },
    // Lote com colisão (no quarteirão `blk`, padrão: o virtual do campo) — entra na grade de sólidos na hora (as próximas checagens o veem).
    _lot(x0, z0, x1, z1, floors, facade, roof, blk = this.R.blk) {
        CityGrid._addLot(blk, x0, z0, x1, z1, floors, facade, roof);
        const l = blk.lots[blk.lots.length - 1];
        CityGrid._gridInsert(l.obs);
        return l;
    },
    _piece(p, blk = this.R.blk) { (blk.pieces || (blk.pieces = [])).push(p); return p; },
    _solid(x0, z0, x1, z1, h) { CityGrid.addObstacles([{ x0, z0, x1, z1, h }]); },
    // Muro/cerca pulável (como RuralPlan.fenceLine), com cor e altura próprias.
    _wall(alongX, fixed, a0, a1, gap, opts = {}) {
        const parts = [], gw = opts.gw || 5;
        if (gap === null || gap === undefined || gap < a0 + 2 || gap > a1 - gw - 2) parts.push([a0, a1]); else parts.push([a0, gap], [gap + gw, a1]);
        for (const [s, e] of parts) {
            const th = opts.th || 0.3, f = alongX ? { x0: s, z0: fixed, x1: e, z1: fixed + th } : { x0: fixed, z0: s, x1: fixed + th, z1: e };
            Object.assign(f, { h: opts.h || 1.4, vault: true, kind: opts.kind || 'fence', color: opts.color, cap: opts.cap });
            this.R.blk.fences.push(f); CityGrid.obstacles.push(f); CityGrid.vaultables.push(f); CityGrid._gridInsert(f);
        }
    },
    _box(x0, z0, x1, z1, gap, gapSide, opts) {          // cercado retangular com um portão (gapSide: 'S'|'N'|'W'|'E')
        const g = (s, a0, a1) => (gapSide === s ? (gap !== undefined ? gap : (a0 + a1) / 2 - 2.5) : null);
        this._wall(true, z0, x0, x1, g('S', x0, x1), opts); this._wall(true, z1 - (opts && opts.th || 0.3), x0, x1, g('N', x0, x1), opts);
        this._wall(false, x0, z0, z1, g('W', z0, z1), opts); this._wall(false, x1 - (opts && opts.th || 0.3), z0, z1, g('E', z0, z1), opts);
    },
    _free(x0, z0, x1, z1, ok, roadMargin = 5) {
        if (this.reserved.some((r) => x1 > r[0] && x0 < r[2] && z1 > r[1] && z0 < r[3])) return false;
        if (!this.R.free(x0, z0, x1, z1, ok, roadMargin)) return false;
        this.reserved.push([x0, z0, x1, z1]);                              // (livre: já fica reservado para quem perguntou)
        return true;
    },
    _isReserved(x, z, m = 0) { return this.reserved.some((r) => x > r[0] - m && x < r[2] + m && z > r[1] - m && z < r[3] + m); },
    // Pontos sorteados dentro do bairro `zid` com um dos biomas, afastados entre si.
    _cells(zid, biomes, n, minGap, trials = 6000) {
        const Z = this.zone(zid), out = [];
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (const p of Z.poly) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
        for (let t = 0; t < trials && out.length < n; t++) {
            const x = x0 + this.rng() * (x1 - x0), z = z0 + this.rng() * (z1 - z0);
            if (!this._inPoly(Z.poly, x, z) || !biomes.includes(WorldMap.biomeAt(x, z))) continue;
            if (out.some((o) => hypot(o.x - x, o.z - z) < minGap)) continue;
            out.push({ x, z });
        }
        return out;
    },
    // Varre o bairro numa grade de `step` u (ordem sorteada) e chama try(x, z) em cada ponto até `max` sucessos.
    _scan(zid, step, max, tryAt) {
        const Z = this.zone(zid), pts = [];
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (const p of Z.poly) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
        for (let z = z0; z <= z1; z += step) for (let x = x0; x <= x1; x += step) if (this._inPoly(Z.poly, x, z)) pts.push([x, z, this.rng()]);
        pts.sort((a, b) => a[2] - b[2]);
        let n = 0;
        for (const [x, z] of pts) { if (n >= max) break; if (tryAt(x, z)) n++; }
        return n;
    },
    // Quarteirão "de verdade" (CityGrid.blocks: chão desenhado, andável, lojas com interior, gente) para o largo de uma vila.
    _villageBlock(id, zone, x0, z0, x1, z1, ground, biome) {
        const b = { id: 'bairro:' + id, district: zone, i: 9100 + this.villages.length, j: 9100, biome, open: true, ground, slab: [x0, z0, x1, z1], foot: [x0, z0, x1, z1], sw: 0, r: 0, lots: [], props: [], fences: [], pieces: [] };
        CityGrid.blocks.push(b);
        return b;
    },
    // Loja de frente para `side` no lote (vitrine de 6 u centrada na parede) e o vão da porta.
    _shop(lot, side, kind) {
        const len = (side === 'S' || side === 'N') ? lot.x1 - lot.x0 : lot.z1 - lot.z0, a0 = (side === 'S' || side === 'N') ? lot.x0 : lot.z0;
        lot.shops = lot.shops || [];
        lot.shops.push({ side, a: a0 + (len - 6) / 2, kind });
        CityGrid._carveDoors(lot);
    },
    // Ponto e direção da via chamada `name` mais perto de (x, z).
    _roadPoint(name, x, z) {
        let best = null, bd = Infinity;
        for (const e of RoadPlan.edges) {
            if (e.name !== name) continue;
            for (let s = 0; s <= e.len; s += 4) { const p = RoadPlan.at(e, s), d = hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = { x: p.x, z: p.z, tx: p.tx, tz: p.tz, e, s }; } }
        }
        return best;
    },

    // ================================================================= ALTO DA SERRA
    _serra() {
        const B = this.B, rng = this.rng, ok = [B.GRASS, B.FOREST, B.SCRUB];
        // ---- a vila (largo de pedra com chalés e lojas) perto da entrada, na Estrada do Alto da Serra
        const q = this._roadPoint('Estrada do Alto da Serra', -1258, 858);
        if (q) {
            const W = 60, D = 40;
            outer: for (const [ox, oz] of [[0, -10 - D], [0, 10], [-30, -10 - D], [30, -10 - D], [-30, 10], [30, 10]]) {
                const x0 = Math.round(q.x - W / 2 + ox), z0 = Math.round(q.z + oz);
                if (!this._free(x0, z0, x0 + W, z0 + D, ok, 3)) continue;
                this._serraVillage(x0, z0, x0 + W, z0 + D, oz > 0 ? 'S' : 'N');
                break outer;
            }
        }
        // ---- mansões ao longo das estradas da serra, alternando os lados
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'serra') continue;
            let sd = rng() < 0.5 ? 1 : -1;
            for (let s = 18; s < e.len - 18; s += 8) {
                const p = RoadPlan.at(e, s);
                let done = false;
                for (const side of [sd, -sd]) {
                    const nx = -p.tz * side, nz = p.tx * side, ax = Math.abs(nx) > Math.abs(nz);
                    for (const extra of [0, 4, 9]) {
                        const W = 30 + Math.floor(rng() * 8), D = 28 + Math.floor(rng() * 6), off = e.w / 2 + 3 + extra;
                        // o terreno encosta na estrada pelo lado (nx, nz): caixa alinhada aos eixos que começa a `off` da pista
                        const cx = p.x + nx * (off + (ax ? W / 2 : D / 2)), cz = p.z + nz * (off + (ax ? W / 2 : D / 2));
                        const x0 = Math.round(cx - W / 2), z0 = Math.round(cz - D / 2);
                        if (!this._free(x0, z0, x0 + W, z0 + D, ok, 2.5)) continue;
                        const face = ax ? (nx > 0 ? 'W' : 'E') : (nz > 0 ? 'S' : 'N');      // portão do lado da estrada
                        this._mansao(x0, z0, x0 + W, z0 + D, face);
                        this.stats.mansoes++;
                        done = true; break;
                    }
                    if (done) break;
                }
                if (done) { s += 34 + rng() * 20; sd = -sd; }
            }
        }
        // ---- chalés soltos na mata e no campo
        for (const c of this._cells('serra', [B.FOREST, B.GRASS, B.SCRUB], 40, 46)) {
            if (this.stats.chales >= 18) break;
            const w = 9 + Math.floor(rng() * 3), d = 8 + Math.floor(rng() * 2), x0 = Math.round(c.x - w / 2), z0 = Math.round(c.z - d / 2);
            if (!this._free(x0 - 4, z0 - 4, x0 + w + 4, z0 + d + 4, ok, 7)) continue;
            this._lot(x0, z0, x0 + w, z0 + d, 2, this._pick(['chalet0', 'chalet1']), this._pick(['slate0', 'cedar0', 'cedar0']));
            this._piece({ kind: 'deck', x0: x0 - 0.5, z0: z0 - 3, x1: x0 + w + 0.5, z1: z0, color: '#7a5236' });
            this._piece({ kind: 'lamp', x: x0 - 1.5, z: z0 - 3.5, style: 'iron' });
            for (let k = 0; k < 3; k++) this.R.tree(rng() < 0.7 ? 'araucaria' : 'pine', x0 - 4 + rng() * (w + 8), z0 + d + 3 + rng() * 4, 1 + rng() * 0.3);
            this.R.tree('flowers', x0 + w + 2, z0 - 1, 0.8);
            this.stats.chales++;
        }
        // ---- araucárias e hortênsias espalhadas pelo planalto (a cara da serra)
        let n = 0;
        for (const c of this._cells('serra', [B.GRASS, B.FOREST, B.SCRUB], 260, 9, 9000)) {
            if (RoadPlan.onPavement(c.x, c.z, 3) || CityGrid.blockedAt(c.x, c.z, 2.5) || this._isReserved(c.x, c.z, 2)) continue;
            this.R.tree(rng() < 0.8 ? 'araucaria' : 'cypress', c.x, c.z, 0.95 + rng() * 0.45);
            if (rng() < 0.25) this.R.tree('flowers', c.x + 2.5, c.z - 1.5, 0.75);
            n++;
        }
    },

    _serraVillage(x0, z0, x1, z1, roadSide) {
        const rng = this.rng, blk = this._villageBlock('serra', 'serra', x0, z0, x1, z1, 'plaza', 'plaza'), W = x1 - x0, cx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        // chalés-loja nos três lados longe da estrada, vitrines para o largo: fondue (ristorante), chocolate (padaria), boutique, café, bar
        const kinds = [12, 6, 3, 0, 5, 13], back = roadSide === 'S' ? 'N' : 'S';
        const bz0 = back === 'N' ? z1 - 11 : z0 + 1, bz1 = bz0 + 10;
        let k = 0;
        for (let x = x0 + 2; x + 12 <= x1 - 2 && k < 4; x += 14) { const l = this._lot(x, bz0, x + 12, bz1, 2, this._pick(['chalet0', 'chalet1']), this._pick(['slate0', 'cedar0']), blk); this._shop(l, roadSide, kinds[k++]); }
        const sz0 = z0 + 12, sz1 = z1 - 12;
        if (sz1 - sz0 >= 12) {
            const l1 = this._lot(x0 + 1, sz0, x0 + 11, sz1, 2, 'chalet1', 'slate0', blk); this._shop(l1, 'E', kinds[k++ % kinds.length]);
            const l2 = this._lot(x1 - 11, sz0, x1 - 1, sz1, 2, 'chalet0', 'cedar0', blk); this._shop(l2, 'W', kinds[k++ % kinds.length]);
        }
        // chafariz no meio, canteiros de hortênsia, bancos e postes de ferro
        this._piece({ kind: 'fountain', x: cx, z: mz }, blk);
        this._solid(cx - 2.2, mz - 2.2, cx + 2.2, mz + 2.2, 0.9);
        for (const [dx, dz] of [[-9, -6], [9, -6], [-9, 6], [9, 6]]) { blk.props.push({ type: 'tree', kind: 'flowers', x: cx + dx, z: mz + dz, s: 0.9, seed: Math.floor(rng() * 1000) }); this._piece({ kind: 'bench', x: cx + dx * 0.6, z: mz + dz, alongX: true }, blk); }
        for (const [dx, dz] of [[-W / 2 + 2, -6], [W / 2 - 2, -6], [-W / 2 + 2, 6], [W / 2 - 2, 6], [-14, 0], [14, 0]]) this._piece({ kind: 'lamp', x: cx + dx, z: mz + dz, style: 'iron' }, blk);
        for (const dx of [-20, 20]) blk.props.push({ type: 'tree', kind: 'araucaria', x: cx + dx, z: roadSide === 'S' ? z0 + 3 : z1 - 3, s: 1.2, seed: Math.floor(rng() * 1000) });
        this.villages.push({ id: 'serra', zone: 'serra', name: 'Vila do Alto', x: cx, z: mz });
        CityGrid.addPoi({ type: 'village', name: 'Vila do Alto da Serra', x: cx, z: mz });
    },

    // Mansão murada: casa grande (pedra ou chalé) no fundo, piscina e deck no meio, jardim, portão do lado da estrada (`face`).
    _mansao(x0, z0, x1, z1, face) {
        const rng = this.rng, W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const stone = rng() < 0.55, facade = stone ? this._pick(['stone0', 'stone1']) : this._pick(['chalet0', 'chalet1']), roof = stone ? this._pick(['slate0', 'tile1']) : this._pick(['slate0', 'cedar0']);
        // casa: do lado oposto ao portão
        const hw = 15 + Math.floor(rng() * 4), hd = 11 + Math.floor(rng() * 3), floors = 2 + (rng() < 0.35 ? 1 : 0);
        let h;
        if (face === 'S') h = [cx - hw / 2, z1 - 3 - hd, cx + hw / 2, z1 - 3];
        else if (face === 'N') h = [cx - hw / 2, z0 + 3, cx + hw / 2, z0 + 3 + hd];
        else if (face === 'W') h = [x1 - 3 - hd, cz - hw / 2, x1 - 3, cz + hw / 2];
        else h = [x0 + 3, cz - hw / 2, x0 + 3 + hd, cz + hw / 2];
        h = h.map(Math.round);
        this._lot(h[0], h[1], h[2], h[3], floors, facade, roof);
        // piscina com borda de pedra e deck de madeira, entre a casa e o portão
        const alongX = face === 'S' || face === 'N', pw = alongX ? 10 : 5, pd = alongX ? 5 : 10;
        const px = face === 'W' ? h[0] - 4 - pw : face === 'E' ? h[2] + 4 : cx - pw / 2, pz = face === 'S' ? h[1] - 4 - pd : face === 'N' ? h[3] + 4 : cz - pd / 2;
        this._piece({ kind: 'deck', x0: px - 2, z0: pz - 2, x1: px + pw + 2, z1: pz + pd + 2, color: '#9a6a44' });
        this._piece({ kind: 'pool', x0: px, z0: pz, x1: px + pw, z1: pz + pd });
        for (let k = 0; k < 2; k++) this._piece({ kind: 'lounger', x: px + (alongX ? 2 + k * 3 : -1.2), z: pz + (alongX ? -1.2 : 2 + k * 3), alongX: !alongX });
        // muro de pedra em volta, portão de 6 u com pilares e luminárias
        const gate = alongX ? Math.round(cx - 3) : Math.round(cz - 3), wopt = { h: 1.6, th: 0.45, kind: 'wall', color: [0.62, 0.6, 0.56], cap: [0.84, 0.82, 0.78], gw: 6 };
        this._box(x0, z0, x1, z1, gate, face, wopt);
        const g = face === 'S' ? [[gate - 0.4, z0], [gate + 6.4, z0]] : face === 'N' ? [[gate - 0.4, z1], [gate + 6.4, z1]] : face === 'W' ? [[x0, gate - 0.4], [x0, gate + 6.4]] : [[x1, gate - 0.4], [x1, gate + 6.4]];
        for (const [gx, gz] of g) this._piece({ kind: 'pillar', x: gx, z: gz });
        // jardim: hortênsias na beira do muro, araucárias e ciprestes, gramado
        for (let k = 0; k < 6; k++) {
            const t = rng(), side = Math.floor(rng() * 4), m = 2;
            const x = side < 2 ? x0 + m + t * (W - 2 * m) : (side === 2 ? x0 + m : x1 - m), z = side >= 2 ? z0 + m + t * (D - 2 * m) : (side === 0 ? z0 + m : z1 - m);
            if (x > h[0] - 2 && x < h[2] + 2 && z > h[1] - 2 && z < h[3] + 2) continue;
            this.R.tree(rng() < 0.6 ? 'flowers' : 'cypress', x, z, 0.8 + rng() * 0.3);
        }
        for (const [dx, dz] of [[-W / 2 - 3, -D / 2 - 3], [W / 2 + 3, D / 2 + 3], [W / 2 + 3, -D / 2 - 3]]) if (rng() < 0.7) this.R.tree('araucaria', cx + dx, cz + dz, 1.1 + rng() * 0.3);
    },
};
