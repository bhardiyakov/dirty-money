// ============================================================================
// RuralPlan — o que fica fora da cidade: casas de beira de estrada, cabanas na mata, trailer park, postos de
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
        const t0 = performance.now();
        if (typeof Bairros !== 'undefined') Bairros.build(this);                       // o Alto da Serra antes do resto
        this._roadside(); this._cabins(); this._trailers(); this._gas(); this._towers(); this._alleys();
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
        const r = hypot(x1 - x0, z1 - z0) / 2 + 2;
        for (const o of CityGrid.obstaclesAround(cx, cz, r)) if (o.x1 > x0 - 1.5 && o.x0 < x1 + 1.5 && o.z1 > z0 - 1.5 && o.z0 < z1 + 1.5) return false;
        return true;
    },

    lot(x0, z0, x1, z1, floors, facade, roof) { CityGrid._addLot(this.blk, x0, z0, x1, z1, floors, facade, roof); },
    tree(kind, x, z, s = 1) { this.blk.props.push({ type: 'tree', kind, x, z, s, seed: Math.floor(this.rng() * 1000) }); },
    prop(kind, x, z, s = 1) { this.blk.props.push({ type: 'prop', kind, x, z, s, seed: Math.floor(this.rng() * 1000) }); },
    solid(x0, z0, x1, z1, h) { CityGrid.addObstacles([{ x0, z0, x1, z1, h }]); },

    // Cerca/grade pulável ao longo de um lado, com um vão de passagem (portão) em `gap` (posição ao longo, comprimento 5).
    fenceLine(alongX, fixed, a0, a1, gap = null) {
        const parts = [];
        if (gap === null || gap < a0 + 3 || gap > a1 - 8) parts.push([a0, a1]); else parts.push([a0, gap], [gap + 5, a1]);
        for (const [s, e] of parts) {
            const th = 0.3, f = alongX ? { x0: s, z0: fixed, x1: e, z1: fixed + th } : { x0: fixed, z0: s, x1: fixed + th, z1: e };
            Object.assign(f, { h: 1.4, vault: true, kind: 'fence' });
            this.blk.fences.push(f); CityGrid.obstacles.push(f); CityGrid.vaultables.push(f); CityGrid._gridInsert(f);
        }
    },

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
                this.lot(x0, z0, x0 + w, z0 + d, 1 + Math.floor(rng() * 2), ['house0', 'house1', 'house2', 'house3', 'brick2'][Math.floor(rng() * 5)], ['tile0', 'tile1', 'shingle'][Math.floor(rng() * 3)]);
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
            this.lot(x0, z0, x0 + 6, z0 + 5, 1, rng() < 0.5 ? 'wood0' : 'wood1', 'shingle');
            this.prop('hay', x0 + 7.5, z0 + 1, 0.55);                                      // lenha empilhada
            n++;
        }
    },

    // ------------------------------------------------------------------ trailer park
    _trailers() {
        const B = WorldMap.B, rng = this.rng;
        for (const c of this.pickCells([B.SCRUB, B.GRASS], 12, 200, 6000)) {
            const x0 = Math.round(c.x - 34), z0 = Math.round(c.z - 22), x1 = x0 + 68, z1 = z0 + 44;
            if (!this.free(x0, z0, x1, z1, [B.SCRUB, B.GRASS], 14)) continue;
            for (let row = 0; row < 2; row++) for (let k = 0; k < 5; k++) {
                if (rng() < 0.12) continue;
                const tx = x0 + 3 + k * 13, tz = z0 + 4 + row * 22;
                this.lot(tx, tz, tx + 9, tz + 3.6, 1, rng() < 0.5 ? 'concrete1' : 'metal0', 'metal1');
                this.prop('dry', tx + 10.5, tz + 1.5, 0.7);
            }
            this.fenceLine(true, z0, x0, x1, x0 + 30); this.fenceLine(true, z1, x0, x1); this.fenceLine(false, x0, z0, z1); this.fenceLine(false, x1 - 0.3, z0, z1);
            this.trailerPark = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, yard: [x0, z0, x1, z1] };
            break;
        }
    },

    // ------------------------------------------------------------ postos de gasolina
    _gas() {
        const B = WorldMap.B, rng = this.rng;
        let n = 0;
        for (const nd of RoadPlan.nodes) {
            if (n >= 5 || nd.legs < 3 || nd.kinds.has('urban') || nd.kinds.has('favela') || !nd.kinds.has('rural')) continue;
            for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
                const gx = nd.x + sx * (nd.hwNS + 8), gz = nd.z + sz * (nd.hwEW + 6);
                const x0 = sx > 0 ? gx : gx - 32, z0 = sz > 0 ? gz : gz - 24, x1 = x0 + 32, z1 = z0 + 24;
                if (!this.free(x0, z0, x1, z1, [B.GRASS, B.SCRUB, B.FOREST], 3) || !CityGrid.stationStreet([x0, z0, x1, z1], -sz)) continue;
                // um quarteirão de verdade (chão, lojas com interior, gente), a frente para a rodovia (CityGrid.stationPlan)
                const blk = { id: 'posto:' + n, district: 'rural', i: 9200 + n, j: 9200, biome: 'commercial', open: true, ground: 'plaza', slab: [x0, z0, x1, z1], foot: [x0, z0, x1, z1], sw: 0, r: 0, lots: [], props: [], fences: [], pieces: [], station: true };
                CityGrid.blocks.push(blk);
                const n0 = CityGrid.obstacles.length, p = CityGrid.stationPlan(blk, [x0, z0, x1, z1], sz > 0 ? -1 : 1, [0.85, 0.2, 0.18], 'Posto da Estrada ' + (CityGrid.stations.length + 1)), st = p.station;
                CityGrid._carveDoors(p.lot);
                for (const o of CityGrid.obstacles.slice(n0)) CityGrid._gridInsert(o);      // (a grade de sólidos já está montada: a loja entra nela com o vão da porta)
                CityGrid.addObstacles(p.solids);
                CityGrid.addPoi({ type: 'gas', name: st.name, x: st.x, z: st.z });
                n++;
                break;
            }
        }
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
                    if (RoadPlan.onBridge(x, z) || CityGrid.blockedAt(x, z, 1.2)) continue;
                    const zone = typeof Bairros !== 'undefined' ? Bairros.zoneAt(x, z) : null;          // (Alto da Serra: alameda de araucárias e ciprestes)
                    this.tree(zone === 'serra' ? (rng() < 0.65 ? 'araucaria' : 'cypress') : (b === B.FOREST ? 'pine' : (b === B.SCRUB || b === B.SAND ? 'dry' : 'oak')), x, z, 0.9 + rng() * 0.3);
                }
            }
        }
    },
};
