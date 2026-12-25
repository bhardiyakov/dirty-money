// ============================================================================
// RuralPlan — o que fica fora da cidade: casas de beira de estrada, cabanas na mata, postos de
// gasolina nas rodovias, torres (caixa-d'água, rádio, eólicas) e alamedas de árvores ao longo das estradas.
// Roda DEPOIS do relevo (CityGrid.finish) e produz um "quarteirão virtual" (CityGrid.extraBlocks) com lotes (prédios com
// colisão), props (árvores, lenha), cercas puláveis e peças soltas (torres, coberturas de posto, docas) que o
// WorldBuilder desenha. Determinístico (seed fixa).
// ============================================================================

const RuralPlan = {
    build() {
        const G = CityGrid, B = WorldMap.B, rng = Pixel.rng(31337);
        const blk = { id: 'rural', district: 'rural', i: 9000, j: 9000, biome: 'rural', open: true, virtual: true, slab: [0, 0, 0, 0], foot: [0, 0, 0, 0], lots: [], props: [], fences: [], towers: [], canopies: [], docks: [] };
        G.extraBlocks = [blk];
        this.blk = blk; this.rng = rng;
        this.forecourts = [];                                                          // (the slabs of the filling stations: nothing else goes there)
        const t0 = performance.now();
        if (typeof Bairros !== 'undefined') Bairros.build(this);                       // o Alto da Serra antes do resto
        this._gas(); this._roadside(); this._cabins(); this._towers(); this._alleys();
        // Estatística (debug).
        this.stats = { lots: blk.lots.length, props: blk.props.length, fences: blk.fences.length, towers: blk.towers.length, ms: +(performance.now() - t0).toFixed(0) };
        console.log(`[CAMPO] ${blk.lots.length} construções, ${blk.props.length} props, ${blk.fences.length} cercas, ${blk.towers.length} torres em ${this.stats.ms} ms`);
    },

    // ------------------------------------------------------------------ utilidades
    // O retângulo está livre para construir? Terra firme sem paredão, bioma permitido, longe de rua e de outros sólidos.
    free(x0, z0, x1, z1, ok = null, roadMargin = 5) {
        const B = WorldMap.B, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const pts = [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [cx, cz], [cx, z0], [cx, z1], [x0, cz], [x1, cz]];
        for (const [x, z] of pts) {
            const k = WorldMap.index(x, z);
            if (k < 0 || !WorldMap.land[k] || (WorldMap.flags[k] & 1) || WorldMap.waterDist(x, z) < 5) return false;
            const b = WorldMap.biome[k];
            if (b === B.CITY || b === B.SEA || b === B.FAVELA || (ok && !ok.includes(b))) return false;
            if (!this.inZone && typeof Bairros !== 'undefined' && Bairros.zoneAt(x, z)) return false;      // (os bairros são montados à mão: Bairros.js)
            if (typeof Landmarks !== 'undefined' && Landmarks.covers(x, z, 6)) return false;                 // (os marcos: estádio, Cristo, Pedra do Farol)
            if (Suburbios.zoneAt(x, z)) return false;                                                        // (os bairros a oeste)
            if (typeof Lagoa !== 'undefined' && Lagoa.covers(x, z, 6)) return false;                        // (a Lagoa)
            if (typeof Speedway !== 'undefined' && Speedway.covers(x, z, 6)) return false;                  // (o autódromo)
        }
        // (the roads: a point every 6 u or less, or one could cross a large site between two corners)
        const nx = Math.ceil((x1 - x0) / 6), nz = Math.ceil((z1 - z0) / 6);
        for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) if (RoadPlan.onPavement(x0 + (x1 - x0) * i / nx, z0 + (z1 - z0) * j / nz, roadMargin)) return false;
        if (this.forecourts.some((s) => x1 > s[0] - 2 && x0 < s[2] + 2 && z1 > s[1] - 2 && z0 < s[3] + 2)) return false;
        const r = hypot(x1 - x0, z1 - z0) / 2 + 2;
        for (const o of CityGrid.obstaclesAround(cx, cz, r)) if (o.x1 > x0 - 1.5 && o.x0 < x1 + 1.5 && o.z1 > z0 - 1.5 && o.z0 < z1 + 1.5) return false;
        return !Config.relief.on || Landform.site(WorldMap.H, [x0, z0, x1, z1]).fits;                     // (the ground under it is levelled: Landform.pads)
    },

    lot(x0, z0, x1, z1, floors, facade, roof) { CityGrid._addLot(this.blk, x0, z0, x1, z1, floors, facade, roof); },
    tree(kind, x, z, s = 1) { this.blk.props.push({ type: 'tree', kind, x, z, s, seed: Math.floor(this.rng() * 1000) }); },
    prop(kind, x, z, s = 1) { this.blk.props.push({ type: 'prop', kind, x, z, s, seed: Math.floor(this.rng() * 1000) }); },
    solid(x0, z0, x1, z1, h) { CityGrid.addObstacles([{ x0, z0, x1, z1, h }]); },

    pickCells(biomes, n, minGap, trials = 1500) {
        const out = [], W = Config.world;
        for (let t = 0; t < trials && out.length < n; t++) {
            const x = W.minX + this.rng() * (W.maxX - W.minX), z = W.minZ + this.rng() * (W.maxZ - W.minZ);
            if (!biomes.includes(WorldMap.biomeAt(x, z))) continue;
            if (out.some((o) => hypot(o.x - x, o.z - z) < minGap)) continue;
            out.push({ x, z });
        }
        return out;
    },

    // ---------------------------------------------------------- casas de beira de estrada
    _roadside() {
        const B = WorldMap.B, rng = this.rng;
        let n = 0;
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'hwy' && e.cls !== 'dirt') continue;
            for (let s = 40 + rng() * 80; s < e.len - 40; s += 90 + rng() * 140) {
                const side = rng() < 0.5 ? 1 : -1, off = e.w / 2 + 12 + rng() * 10;
                const q = e.free ? RoadPlan.at(e, s) : null;                            // (via livre: ao lado da polilinha)
                const cx = q ? q.x + q.tz * side * off : (e.v ? e.a.x + side * off : e.a.x + s), cz = q ? q.z - q.tx * side * off : (e.v ? e.a.z + s : e.a.z + side * off);
                const w = 8 + Math.floor(rng() * 4), d = 6 + Math.floor(rng() * 3), x0 = Math.round(cx - w / 2), z0 = Math.round(cz - d / 2);
                if (!this.free(x0, z0, x0 + w, z0 + d, [B.GRASS, B.FOREST, B.SCRUB], 7)) continue;
                this.lot(x0, z0, x0 + w, z0 + d, 1 + Math.floor(rng() * 2), ['house0', 'house1', 'house2', 'house3', 'brick2'][Math.floor(rng() * 5)], ['tile0', 'tile1', 'tile0'][Math.floor(rng() * 3)]);
                this.tree('oak', x0 - 3, z0 + 2, 1); this.tree('bush', x0 + w + 2, z0 + d - 1, 1); this.tree('bush', x0 + w / 2, z0 - 2, 1);
                n++;
            }
        }
        this.roadsideCount = n;
    },

    // ---------------------------------------------------------------- cabanas na mata
    _cabins() {
        const B = WorldMap.B, rng = this.rng;
        let n = 0;
        for (const c of this.pickCells([B.FOREST], 30, 70, 4000)) {
            if (n >= 22) break;
            const x0 = Math.round(c.x - 3), z0 = Math.round(c.z - 2.5);
            if (!this.free(x0, z0, x0 + 6, z0 + 5, [B.FOREST], 14)) continue;
            this.lot(x0, z0, x0 + 6, z0 + 5, 1, rng() < 0.5 ? 'wood0' : 'wood1', 'tile1');
            this.prop('hay', x0 + 7.5, z0 + 1, 0.55);                                      // lenha empilhada
            n++;
        }
    },

    // ------------------------------------------------------------ postos de gasolina
    // The filling stations of the highways. Each one needs a stretch of road that is level, and nearly straight, along its whole front, so that the
    // forecourt ends at the asphalt: at the corners of the junctions they stood on a bank, up to 24 u from the road, and no car could drive in.
    // In u: the station (w along the road, d deep); from the road to it, at least (gap); how far the road may bend away (bend) and climb (rise) along
    // the front; half of the lawn between the two mouths, how much wider than the station they open, and their ramp up to the height of the forecourt;
    // apart: between two stations.
    FRONT: { w: 32, d: 24, gap: 5, bend: 4, rise: 1.2, lawn: 8.5, flare: 2.5, ramp: 1.2, apart: 230, max: 5 },
    _gas() {
        const B = WorldMap.B, F = this.FRONT, G = CityGrid;
        let n = 0;
        for (const at of this._fronts()) {
            if (n >= F.max) break;
            const { x, z, rect, slab, front } = at;
            if (G.stations.some((s) => hypot(s.x - x, s.z - z) < F.apart) || !this.free(...rect, [B.GRASS, B.SCRUB, B.FOREST], 3) || !G.stationStreet(rect, front)) continue;
            if (Config.relief.on && !Landform.site(WorldMap.H, [...slab, 0]).fits) continue;
            // um quarteirão de verdade (chão, lojas com interior, gente), a frente para a rodovia (CityGrid.stationPlan)
            const blk = { id: 'posto:' + n, district: 'rural', i: 9200 + n, j: 9200, biome: 'commercial', open: true, ground: 'asphalt', slab, foot: rect, poly: at.poly, kerb: at.kerb, mouths: at.mouths, sw: 0, r: 0, lots: [], props: [], fences: [], pieces: [], station: true };
            G.blocks.push(blk); G.medians.push(at.lawn); this.forecourts.push(slab);
            const n0 = G.obstacles.length, p = G.stationPlan(blk, rect, front, [0.85, 0.2, 0.18], 'Posto da Estrada ' + (G.stations.length + 1), [2 - F.lawn, -F.gap / 2]), st = p.station;
            G._carveDoors(p.lot);
            for (const o of G.obstacles.slice(n0)) G._gridInsert(o);                    // (a grade de sólidos já está montada: a loja entra nela com o vão da porta)
            G.addObstacles(p.solids);
            G.addPoi({ type: 'gas', name: st.name, x: st.x, z: st.z });
            n++;
        }
    },
    // The stretches of highway a station fits beside, the most level first, each with its forecourt (_forecourt).
    _fronts() {
        const F = this.FRONT, half = F.w / 2 + F.flare, out = [];
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'hwy' || e.layer) continue;
            for (const side of [1, -1]) {                                                // (1: the left of who goes from a to b)
                const L = [];                                                            // the side of the road
                for (let s = 0; s <= e.len; s += 2) { const p = RoadPlan.at(e, s), k = side * e.w / 2, x = p.x - p.tz * k, z = p.z + p.tx * k; L.push({ x, z, s, tx: p.tx, h: WorldMap.heightAt(x, z) }); }
                for (let i = 4; i < L.length - 4; i += 3) {
                    let j = i;
                    while (j < L.length - 4 && Math.abs(L[j].x - L[i].x) < 2 * half + 2 && L[j].tx * L[i].tx > 0 && Math.abs(L[j].tx) > 0.93) j++;
                    if (Math.abs(L[j].x - L[i].x) < 2 * half + 2) continue;
                    const W = L.slice(i, j + 1), zs = W.map((q) => q.z), hs = W.map((q) => q.h), low = Math.min(...zs), high = Math.max(...zs), rise = Math.max(...hs) - Math.min(...hs);
                    if (high - low > F.bend || rise > F.rise) continue;
                    const front = L[i].tx * side > 0 ? -1 : 1, x0 = Math.round((L[i].x + L[j].x - F.w) / 2), zf = front < 0 ? Math.ceil(high + F.gap) : Math.floor(low - F.gap);
                    out.push({ e, side, front, W: W[0].x < W[1].x ? W : W.reverse(), rect: [x0, front < 0 ? zf : zf - F.d, x0 + F.w, front < 0 ? zf + F.d : zf], cost: rise + 0.15 * (high - low) });
                }
            }
        }
        return out.sort((a, b) => a.cost - b.cost).map((o) => this._forecourt(o));
    },
    // The ground of a station, up to the road (W: its side, from west to east): the outline (poly) and the part of it at the height of the kerb (kerb),
    // the two mouths (stretch s0–s1 of the edge e where the line at the side of the road opens; rows: the ramp, [x, z at the top, z at the road])
    // and the lawn between them, with its price board (foot: the side of it that has the road at its foot, the lawn on the left).
    _forecourt({ e, side, front, W, rect }) {
        const F = this.FRONT, [x0, z0, x1, z1] = rect, cx = (x0 + x1) / 2, zf = front < 0 ? z0 : z1, zb = front < 0 ? z1 : z0;
        const on = (x, key) => { const i = Math.max(1, W.findIndex((q) => q.x >= x)), a = W[i - 1], b = W[i]; return a[key] + (b[key] - a[key]) * (x - a.x) / (b.x - a.x); };
        const road = (a, b, up = 0) => { const n = Math.ceil((b - a) / 3); return Array.from({ length: n + 1 }, (_, k) => { const x = a + (b - a) * k / n; return [x, on(x, 'z') - front * up]; }); };
        const L = [x0 - F.flare, cx - F.lawn], R = [cx + F.lawn, x1 + F.flare];
        const outline = (up) => PolyKit.fillet([[x1, zb], [x0, zb], [x0, zf], ...road(...L, up), [L[1], zf], [R[0], zf], ...road(...R, up), [x1, zf]], 0, F.ramp);
        const mouth = (a, b, a1, b1) => ({ edge: e, side: -side, s0: Math.min(on(a, 's'), on(b, 's')), s1: Math.max(on(a, 's'), on(b, 's')), rows: road(a1, b1).map(([x, z]) => [x, z - front * F.ramp, z]) });
        const foot = road(L[1] + F.ramp, R[0] - F.ramp), poly = outline(0), xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
        return {
            x: cx, z: (z0 + z1) / 2, rect, front, poly, kerb: outline(F.ramp), slab: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)],
            mouths: [mouth(...L, L[0], L[1] + F.ramp), mouth(...R, R[0] - F.ramp, R[1])],                    // (the ramps end under the round corners of the lawn)
            lawn: { axis: [[L[1], zf], [R[0], zf]], foot: front < 0 ? foot : foot.reverse(), poly: PolyKit.fillet([...road(L[1], R[0]), [R[0], zf], [L[1], zf]], F.ramp) },
        };
    },

    // ------------------------------------------------------------------------ torres
    _towers() {
        const B = WorldMap.B, rng = this.rng;
        const spots = (kind, count, biomes, minGap, size) => {
            let n = 0;
            for (const c of this.pickCells(biomes, count * 4, minGap, 5000)) {
                if (n >= count) break;
                if (!this.free(c.x - size, c.z - size, c.x + size, c.z + size, biomes, 12)) continue;
                this.blk.towers.push({ kind, x: c.x, z: c.z });
                this.solid(c.x - 1.3, c.z - 1.3, c.x + 1.3, c.z + 1.3, kind === 'turbine' ? 40 : 20);
                n++;
            }
        };
        spots('water', 4, [B.GRASS, B.SCRUB], 240, 5);
        spots('mast', 4, [B.GRASS, B.FOREST, B.SCRUB], 260, 4);
        spots('turbine', 9, [B.GRASS, B.SCRUB], 90, 6);
    },

    // ------------------------------------------------------- alamedas ao longo das estradas
    _alleys() {
        const B = WorldMap.B, rng = this.rng;
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'hwy' && e.cls !== 'dirt' && e.cls !== 'serra') continue;
            const step = e.cls === 'hwy' ? 18 : 13, off = e.w / 2 + 3.2;
            for (let s = 22; s < e.len - 22; s += step) {
                for (const side of [-1, 1]) {
                    if (rng() < 0.3) continue;
                    const q = e.free ? RoadPlan.at(e, s) : null;
                    const x = q ? q.x + q.tz * side * off : (e.v ? e.a.x + side * off : e.a.x + s), z = q ? q.z - q.tx * side * off : (e.v ? e.a.z + s : e.a.z + side * off);
                    const b = WorldMap.biomeAt(x, z);
                    if (b === B.SEA || b === B.CITY || b === B.ROCK || WorldMap.waterDist(x, z) < 4) continue;
                    if (RoadPlan.onBridge(x, z) || CityGrid.blockedAt(x, z, 1.2) || this.forecourts.some((r) => x > r[0] - 3 && x < r[2] + 3 && z > r[1] - 3 && z < r[3] + 3)) continue;
                    const zone = typeof Bairros !== 'undefined' ? Bairros.zoneAt(x, z) : null;          // (Alto da Serra: alameda de araucárias e ciprestes)
                    this.tree(zone === 'serra' ? (rng() < 0.65 ? 'araucaria' : 'cypress') : (b === B.FOREST ? 'pine' : (b === B.SCRUB || b === B.SAND ? 'dry' : 'oak')), x, z, 0.9 + rng() * 0.3);
                }
            }
        }
    },
};
