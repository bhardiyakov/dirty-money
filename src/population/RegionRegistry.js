// GERADO de src/population/RegionRegistry.ts (sha1 9ef8c39bcf425f72b0bc78f64ca053cb5fe2c8a4) por `npm run build:water`. Não edite: mude o .ts e recompile.
// ============================================================================
// RegionRegistry — the 26 pedestrian regions of the map and how many people each one holds (weekday, no rain, 130 m around the player).
// Pure data: no game globals, so the budget can be tested alone.
//
// The table is the design document's. Two fields the document asks for but does not value are derived, never guessed silently:
//   regionPriority  1 for every region (REGION_PRIORITY_FALLBACK): no region is favoured until the design says so
//   maxLocalSlots   per zone, from its area and the minimum separation (RegionMap); per disc, the slots really found (SlotRegistry)
// ============================================================================
var RegionId;
(function (RegionId) {
    RegionId[RegionId["Downtown"] = 1] = "Downtown";
    RegionId[RegionId["ShoppingStreets"] = 2] = "ShoppingStreets";
    RegionId[RegionId["VilaImperialSantaHelena"] = 3] = "VilaImperialSantaHelena";
    RegionId[RegionId["SouthCoastStreets"] = 4] = "SouthCoastStreets";
    RegionId[RegionId["AdmiralIsland"] = 5] = "AdmiralIsland";
    RegionId[RegionId["VilaColosso"] = 6] = "VilaColosso";
    RegionId[RegionId["LagoaDaPrata"] = 7] = "LagoaDaPrata";
    RegionId[RegionId["JardimPalmeiras"] = 8] = "JardimPalmeiras";
    RegionId[RegionId["ParqueIndustriario"] = 9] = "ParqueIndustriario";
    RegionId[RegionId["LagoAzul"] = 10] = "LagoAzul";
    RegionId[RegionId["ValeDasAcacias"] = 11] = "ValeDasAcacias";
    RegionId[RegionId["AltoDaSerra"] = 12] = "AltoDaSerra";
    RegionId[RegionId["FavelaDoMorro"] = 13] = "FavelaDoMorro";
    RegionId[RegionId["MorroDoMirante"] = 14] = "MorroDoMirante";
    RegionId[RegionId["BeachSand"] = 15] = "BeachSand";
    RegionId[RegionId["Promenade"] = 16] = "Promenade";
    RegionId[RegionId["SquaresAndParks"] = 17] = "SquaresAndParks";
    RegionId[RegionId["MorroDoVigia"] = 18] = "MorroDoVigia";
    RegionId[RegionId["PedraDoFarol"] = 19] = "PedraDoFarol";
    RegionId[RegionId["Airport"] = 20] = "Airport";
    RegionId[RegionId["HospitalAndPolice"] = 21] = "HospitalAndPolice";
    RegionId[RegionId["Marina"] = 22] = "Marina";
    RegionId[RegionId["Speedway"] = 23] = "Speedway";
    RegionId[RegionId["HighwaysAndBridges"] = 24] = "HighwaysAndBridges";
    RegionId[RegionId["CountryRoadside"] = 25] = "CountryRoadside";
    RegionId[RegionId["Wilderness"] = 26] = "Wilderness";
})(RegionId || (RegionId = {}));
const REGION_PRIORITY_FALLBACK = 1;
const RegionRegistry = {
    COUNT: 26,
    SPECS: buildRegionSpecs(),
    get(id) {
        const spec = this.SPECS[id - 1];
        if (!spec)
            throw new RangeError(`unknown region ${id}`);
        return spec;
    },
    // Hour of the day (0..24, wraps) → band. Minutes belong to their hour: 5h59 is still the night band.
    bandOf(hour) {
        const h = Math.floor(((hour % 24) + 24) % 24);
        if (h < 6)
            return 0;
        if (h < 10)
            return 1;
        if (h < 17)
            return 2;
        if (h < 21)
            return 3;
        return 4;
    },
    baseCount(id, hour) { return this.get(id).baseCounts[this.bandOf(hour)]; },
    // Reverse compatibility: the 8 kinds older systems speak (traffic, street parking) from a region, and the regions behind a kind.
    legacyKindOf(id) { return this.get(id).legacyKind; },
    regionsOfLegacyKind(kind) { return this.SPECS.filter((s) => s.legacyKind === kind).map((s) => s.id); },
};
function buildRegionSpecs() {
    const spec = (id, name, group, legacyKind, ...baseCounts) => ({ id, name, group, baseCounts, priority: REGION_PRIORITY_FALLBACK, legacyKind });
    return [
        spec(RegionId.Downtown, 'Centro (escritórios)', 'city', 'centro', 4, 60, 70, 65, 12),
        spec(RegionId.ShoppingStreets, 'Ruas de comércio', 'city', 'comercio', 4, 35, 60, 55, 15),
        spec(RegionId.VilaImperialSantaHelena, 'Vila Imperial e Santa Helena', 'city', 'residencial', 3, 30, 30, 40, 15),
        spec(RegionId.SouthCoastStreets, 'Enseada, Costa Azul, Praia Bonita e Recanto', 'city', 'orla', 8, 35, 40, 50, 35),
        spec(RegionId.AdmiralIsland, 'Ilha do Almirante', 'city', 'residencial', 4, 25, 35, 40, 25),
        spec(RegionId.VilaColosso, 'Vila Colosso', 'west', 'comercio', 4, 35, 40, 45, 18),
        spec(RegionId.LagoaDaPrata, 'Lagoa da Prata', 'west', 'orla', 4, 35, 25, 45, 18),
        spec(RegionId.JardimPalmeiras, 'Jardim Palmeiras', 'west', 'suburbio', 2, 22, 15, 28, 10),
        spec(RegionId.ParqueIndustriario, 'Parque Industriário', 'west', 'industrial', 1, 30, 25, 28, 3),
        spec(RegionId.LagoAzul, 'Lago Azul', 'west', 'suburbio', 1, 14, 10, 18, 6),
        spec(RegionId.ValeDasAcacias, 'Vale das Acácias', 'west', 'suburbio', 1, 14, 10, 18, 6),
        spec(RegionId.AltoDaSerra, 'Alto da Serra', 'west', 'residencial', 0, 8, 15, 15, 8),
        spec(RegionId.FavelaDoMorro, 'Favela do Morro', 'favela', 'favela', 12, 40, 40, 55, 40),
        spec(RegionId.MorroDoMirante, 'Morro do Mirante', 'favela', 'favela', 12, 30, 35, 50, 45),
        spec(RegionId.BeachSand, 'Areia da praia', 'leisure', 'orla', 1, 12, 60, 25, 4),
        spec(RegionId.Promenade, 'Calçadão da orla', 'leisure', 'orla', 5, 35, 35, 50, 30),
        spec(RegionId.SquaresAndParks, 'Praças e parques', 'leisure', 'comercio', 2, 18, 25, 30, 6),
        spec(RegionId.MorroDoVigia, 'Morro do Vigia (Cristo)', 'leisure', 'campo', 0, 6, 35, 15, 0),
        spec(RegionId.PedraDoFarol, 'Pedra do Farol (bondinho)', 'leisure', 'orla', 0, 6, 30, 20, 0),
        spec(RegionId.Airport, 'Aeroporto', 'special', 'industrial', 5, 25, 25, 25, 12),
        spec(RegionId.HospitalAndPolice, 'Hospital e delegacia', 'special', 'centro', 5, 15, 20, 15, 8),
        spec(RegionId.Marina, 'Marina', 'special', 'orla', 0, 8, 15, 12, 3),
        spec(RegionId.Speedway, 'Autódromo', 'special', 'campo', 0, 2, 10, 10, 5),
        spec(RegionId.HighwaysAndBridges, 'Rodovias e pontes', 'outskirts', 'campo', 0, 1, 2, 1, 0),
        spec(RegionId.CountryRoadside, 'Campo e beira de estrada', 'outskirts', 'campo', 0, 2, 3, 2, 0),
        spec(RegionId.Wilderness, 'Mato e serras', 'outskirts', 'campo', 0, 0, 1, 0, 0),
    ];
}
