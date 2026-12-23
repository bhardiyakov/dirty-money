// GERADO de src/population/RegionMap.ts (sha1 848bd9ce4fabcae3a9743908f75d6f1b691cd251) por `npm run build:water`. Não edite: mude o .ts e recompile.
// ============================================================================
// RegionMap — which of the 26 regions a point of the world belongs to, read from what the map generator already knows (blocks, suburb
// outlines, favela territories, beaches, landmarks, roads). Every 12 u cell is a navigation zone that declares regionId, subZoneType,
// weatherExposure and maxLocalSlots.
//
//   RegionMap.classify(x, z)     exact point (slots)            RegionMap.zoneAt(x, z)     its cell, cached (null: water)
//   RegionMap.presence(x, z)     share of each region around the player, 0..1, for the budget
//
// PRESENCE: the table says how many people the player sees standing IN a region. A disc that only grazes a region must hold less, and a
// thin region (the promenade) never fills a disc. So presence = cells of the region around the player ÷ the 90th percentile of that same
// count over all of the region's own cells: 1 in its middle, whatever its shape. Measured from the map, not tuned by hand.
// ============================================================================
const REGION_CELL = 12;
const MIN_SPAWN_SEPARATION_M = 3.5;
const BEACH_MAX_WATER_M = 60; // sand farther than this from the water is open ground, not a beach
const ZONE_SLOTS = Math.floor(REGION_CELL * REGION_CELL / (MIN_SPAWN_SEPARATION_M * MIN_SPAWN_SEPARATION_M));
const RegionMap = {
    // Square with the area of the 130 m disc, in cells from its centre.
    HALF_CELLS: Math.round(PEDESTRIAN_RADIUS_M * Math.sqrt(Math.PI) / 2 / REGION_CELL),
    SUBURBS: {
        colosso: RegionId.VilaColosso, lagoa: RegionId.LagoaDaPrata, palmeiras: RegionId.JardimPalmeiras,
        industriario: RegionId.ParqueIndustriario, lagoazul: RegionId.LagoAzul, acacias: RegionId.ValeDasAcacias,
    },
    cells: new Map(),
    reference: null,
    buildMs: 0,
    zones: new Map(),
    promenade: new Set(),
    servedBeach: new Set(),
    marked: false,
    key(x, z, cell) { return (Math.floor(x / cell) + 4096) * 8192 + Math.floor(z / cell) + 4096; },
    zone(regionId, subZoneType, weatherExposure = 'outdoor') {
        const key = `${regionId}|${subZoneType}|${weatherExposure}`;
        let zone = this.zones.get(key);
        if (!zone)
            this.zones.set(key, zone = { regionId, subZoneType, weatherExposure, maxLocalSlots: weatherExposure === 'restricted' ? 0 : ZONE_SLOTS });
        return zone;
    },
    zoneAt(x, z) {
        const key = this.key(x, z, REGION_CELL), hit = this.cells.get(key);
        if (hit !== undefined)
            return hit;
        const zone = this.classify((Math.floor(x / REGION_CELL) + 0.5) * REGION_CELL, (Math.floor(z / REGION_CELL) + 0.5) * REGION_CELL);
        this.cells.set(key, zone);
        return zone;
    },
    classify(x, z) {
        if (!inWorld(x, z))
            return null;
        this.markShore();
        const road = RoadPlan.nearestRoadPoint(x, z, 34);
        if (!WorldMap.isLand(x, z)) {
            return road && road.edge.cls === 'bridge' && road.d < road.edge.w / 2 + 3 ? this.zone(RegionId.HighwaysAndBridges, 'roadside') : null;
        }
        return this.specialPlace(x, z) ?? this.favela(x, z) ?? this.serra(x, z) ?? this.shore(x, z) ?? this.urban(x, z) ?? this.outskirts(x, z, road);
    },
    // ------------------------------------------------------------------ one rule per kind of place
    specialPlace(x, z) {
        if (Airport.covers(x, z, 6)) {
            const onForecourt = [Airport.PARK, Airport.FORE].some((r) => x > r[0] - 2 && x < r[2] + 2 && z > r[1] - 2 && z < r[3] + 2);
            return this.zone(RegionId.Airport, 'terminal', onForecourt ? 'outdoor' : 'restricted');
        }
        const site = Speedway.site;
        if (site && (inBox(x, z, site.box.x0, site.box.z0, site.box.x1, site.box.z1, 10) || Math.hypot(x - site.gate.x, z - site.gate.z) < 25))
            return this.zone(RegionId.Speedway, 'grandstand');
        if (Marina.xe && inBox(x, z, Marina.xe - 26, Marina.ZC - 38, Marina.xe + 60, Marina.ZC + 38, 0))
            return this.zone(RegionId.Marina, 'pier');
        const block = CityGrid._blockAtPoint(x, z);
        if (block && block.landmark && /^(hospital|station)$/.test(block.landmark.kind))
            return this.zone(RegionId.HospitalAndPolice, 'civic');
        const gate = Corcovado.W(-8, -71), summit = Corcovado.C, cable = Corcovado.CABLE.a;
        if (near(x, z, gate[0], gate[1], 60) || near(x, z, summit.x, summit.z, 90) || near(x, z, cable[0], cable[1], 25))
            return this.zone(RegionId.MorroDoVigia, 'viewpoint');
        const station = Landmarks.BONDE.a, rock = WorldMap.PAO;
        if (near(x, z, station[0], station[1], 45) || (rock && near(x, z, rock.x, rock.z, rock.r + 10)))
            return this.zone(RegionId.PedraDoFarol, 'viewpoint');
        return null;
    },
    favela(x, z) {
        if (Standing.inFavela(x, z))
            return this.zone(RegionId.FavelaDoMorro, 'alley');
        const territory = Standing.territoryAt(x, z);
        return territory && territory.id === 'cpc' ? this.zone(RegionId.MorroDoMirante, 'alley') : null;
    },
    serra(x, z) {
        return Bairros.zoneAt(x, z) === 'serra' ? this.zone(RegionId.AltoDaSerra, 'residential') : null;
    },
    shore(x, z) {
        if (this.promenade.has(this.key(x, z, 4)))
            return this.zone(RegionId.Promenade, 'promenade');
        if (!this.servedBeach.has(this.key(x, z, REGION_CELL)) || WorldMap.waterDist(x, z) > BEACH_MAX_WATER_M)
            return null;
        const block = CityGrid._blockAtPoint(x, z);
        const sand = WorldMap.biomeAt(x, z) === WorldMap.B.SAND || (block !== null && block.biome === 'beach');
        return sand ? this.zone(RegionId.BeachSand, 'sand', 'beach_sand') : null;
    },
    // On a street, the block beside it decides; between two at the same distance, the one the design wants busier (never the square).
    urban(x, z) {
        const own = CityGrid._blockAtPoint(x, z);
        if (own)
            return this.blockZone(own, x, z);
        for (const r of [10, 20, 30]) {
            let best = null;
            for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
                const block = CityGrid._blockAtPoint(x + dx, z + dz), zone = block && this.blockZone(block, x + dx, z + dz);
                if (zone && (!best || this.streetRank(zone) > this.streetRank(best)))
                    best = zone;
            }
            if (best)
                return best;
        }
        return null;
    },
    streetRank(zone) { return zone.regionId === RegionId.SquaresAndParks ? -1 : RegionRegistry.get(zone.regionId).baseCounts[2]; },
    blockZone(block, x, z) {
        if (block.district === 'rural')
            return null;
        if (block.district === 'favela')
            return this.zone(block.faction === 'cpc' ? RegionId.MorroDoMirante : RegionId.FavelaDoMorro, 'alley'); // (the skirts, outside the territory line)
        const suburb = Suburbios.zoneAt(x, z), suburbId = suburb ? this.SUBURBS[suburb.id] : undefined;
        if (Suburbios._bosque(x, z))
            return this.zone(suburbId ?? RegionId.SquaresAndParks, 'wild', 'restricted'); // (the woods inside a suburb ring)
        if (block.district === 'lagoa' || suburbId === RegionId.LagoaDaPrata)
            return this.zone(RegionId.LagoaDaPrata, 'lakeside');
        if (block.biome === 'plaza' || block.biome === 'park')
            return this.zone(RegionId.SquaresAndParks, block.biome === 'plaza' ? 'square' : 'park');
        if (suburbId !== undefined)
            return this.zone(suburbId, block.biome === 'industrial' ? 'industrial' : block.biome === 'commercial' ? 'retail' : 'suburb');
        if (block.district === 'island')
            return this.zone(RegionId.AdmiralIsland, block.biome === 'commercial' ? 'retail' : 'residential');
        const downtownBand = z >= -210 && z <= 210;
        if (block.biome === 'downtown' && downtownBand)
            return this.zone(RegionId.Downtown, 'office');
        if (block.biome === 'commercial')
            return this.zone(RegionId.ShoppingStreets, 'retail');
        // APPROXIMATION: the few homes and hotels beside the Centro have no row of their own in the table; they follow the nearer coast.
        return this.zone(z >= 0 ? RegionId.VilaImperialSantaHelena : RegionId.SouthCoastStreets, 'residential');
    },
    outskirts(x, z, road) {
        if (road && road.edge.cls === 'trail') {
            if (road.d < road.edge.w / 2 + 1)
                return this.zone(RegionId.Wilderness, 'trail', 'trail');
        }
        else if (road) {
            if (road.edge.cls !== 'dirt' && road.d < road.edge.w / 2 + 8)
                return this.zone(RegionId.HighwaysAndBridges, 'roadside');
            return this.zone(RegionId.CountryRoadside, 'field', road.d < road.edge.w / 2 + 6 ? 'outdoor' : 'restricted');
        }
        return WorldMap.biomeAt(x, z) === WorldMap.B.GRASS ? this.zone(RegionId.CountryRoadside, 'field', 'restricted') : this.zone(RegionId.Wilderness, 'wild', 'restricted');
    },
    // The promenade (jogging lane by the sea and the beach walkway) and the sand people really use, rasterised once.
    markShore() {
        if (this.marked)
            return;
        this.marked = true;
        const paint = (set, x, z, r, cell) => {
            for (let dx = -r; dx <= r; dx += cell / 2)
                for (let dz = -r; dz <= r; dz += cell / 2)
                    set.add(this.key(x + dx, z + dz, cell));
        };
        for (const path of CityGrid.jogPaths) {
            if (path.lagoa || Suburbios.zoneAt(CityGrid.jogAt(path, path.len / 2).x, CityGrid.jogAt(path, path.len / 2).z))
                continue; // (lakes: part of their own suburb)
            for (let u = 0; u <= path.len; u += 3) {
                const p = CityGrid.jogAt(path, u);
                paint(this.promenade, p.x, p.z, 4, 4);
                paint(this.servedBeach, p.x, p.z, 36, REGION_CELL);
            }
        }
        const beach = Landmarks.beach;
        if (beach)
            for (const strip of beach.strips)
                strip.inner.forEach((a, i) => {
                    const b = strip.outer[Math.min(i, strip.outer.length - 1)], x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
                    paint(this.promenade, x, z, 4, 4);
                    paint(this.servedBeach, x, z, 48, REGION_CELL);
                });
        for (const kiosk of Landmarks.kiosks)
            paint(this.promenade, kiosk.x, kiosk.z, 6, 4); // (they stand on the sand, but belong to the walkway)
        for (const s of CityGrid.beachSpots)
            paint(this.servedBeach, s.x, s.z, 14, REGION_CELL);
    },
    // ------------------------------------------------------------------ presence
    // Classifies the whole map and measures, for each region, how many of its cells a player inside it has around. Loading time only.
    build() {
        if (this.reference)
            return;
        const t0 = performance.now(), W = Config.world, nx = Math.ceil((W.maxX - W.minX) / REGION_CELL), nz = Math.ceil((W.maxZ - W.minZ) / REGION_CELL);
        const ids = new Uint8Array(nx * nz);
        for (let j = 0; j < nz; j++)
            for (let i = 0; i < nx; i++) {
                const zone = this.zoneAt(W.minX + (i + 0.5) * REGION_CELL, W.minZ + (j + 0.5) * REGION_CELL);
                if (zone)
                    ids[j * nx + i] = zone.regionId;
            }
        const reference = new Float32Array(RegionRegistry.COUNT + 1), sums = new Uint32Array((nx + 1) * (nz + 1)), H = this.HALF_CELLS;
        for (const spec of RegionRegistry.SPECS) {
            for (let j = 0; j < nz; j++)
                for (let i = 0, row = 0; i < nx; i++) {
                    if (ids[j * nx + i] === spec.id)
                        row++;
                    sums[(j + 1) * (nx + 1) + i + 1] = sums[j * (nx + 1) + i + 1] + row;
                }
            const counts = [];
            for (let j = 0; j < nz; j++)
                for (let i = 0; i < nx; i++) {
                    if (ids[j * nx + i] !== spec.id)
                        continue;
                    const i0 = Math.max(0, i - H), i1 = Math.min(nx, i + H + 1), j0 = Math.max(0, j - H), j1 = Math.min(nz, j + H + 1);
                    counts.push(sums[j1 * (nx + 1) + i1] - sums[j0 * (nx + 1) + i1] - sums[j1 * (nx + 1) + i0] + sums[j0 * (nx + 1) + i0]);
                }
            counts.sort((a, b) => a - b);
            reference[spec.id] = counts.length ? counts[Math.floor((counts.length - 1) * 0.9)] : 0;
        }
        this.reference = reference;
        this.buildMs = performance.now() - t0;
    },
    presence(x, z) {
        this.build();
        const counts = new Map(), H = this.HALF_CELLS;
        for (let j = -H; j <= H; j++)
            for (let i = -H; i <= H; i++) {
                const zone = this.zoneAt(x + i * REGION_CELL, z + j * REGION_CELL);
                if (zone)
                    counts.set(zone.regionId, (counts.get(zone.regionId) ?? 0) + 1);
            }
        for (const [id, n] of counts)
            counts.set(id, Math.min(1, n / Math.max(1, this.reference ? this.reference[id] : 1)));
        return counts;
    },
};
function inBox(x, z, x0, z0, x1, z1, margin) {
    return x > x0 - margin && x < x1 + margin && z > z0 - margin && z < z1 + margin;
}
function near(x, z, cx, cz, r) { return Math.hypot(x - cx, z - cz) < r; }
