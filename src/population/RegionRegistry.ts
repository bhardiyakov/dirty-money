// ============================================================================
// RegionRegistry — the 26 pedestrian regions of the map and how many people each one holds (weekday, no rain, 130 m around the player).
// Pure data: no game globals, so the budget can be tested alone.
//
// The table is the design document's. Two fields the document asks for but does not value are derived, never guessed silently:
//   regionPriority  1 for every region (REGION_PRIORITY_FALLBACK): no region is favoured until the design says so
//   maxLocalSlots   per zone, from its area and the minimum separation (RegionMap); per disc, the slots really found (SlotRegistry)
// ============================================================================

enum RegionId {
	Downtown = 1,
	ShoppingStreets = 2,
	VilaImperialSantaHelena = 3,
	SouthCoastStreets = 4,
	AdmiralIsland = 5,
	VilaColosso = 6,
	LagoaDaPrata = 7,
	JardimPalmeiras = 8,
	ParqueIndustriario = 9,
	LagoAzul = 10,
	ValeDasAcacias = 11,
	AltoDaSerra = 12,
	FavelaDoMorro = 13,
	MorroDoMirante = 14,
	BeachSand = 15,
	Promenade = 16,
	SquaresAndParks = 17,
	MorroDoVigia = 18,
	PedraDoFarol = 19,
	Airport = 20,
	HospitalAndPolice = 21,
	Marina = 22,
	Speedway = 23,
	HighwaysAndBridges = 24,
	CountryRoadside = 25,
	Wilderness = 26,
}

type RegionGroup = 'city' | 'west' | 'favela' | 'leisure' | 'special' | 'outskirts';
type WeatherExposure = 'outdoor' | 'covered' | 'beach_sand' | 'trail' | 'restricted';
type SubZoneType =
	| 'office' | 'retail' | 'residential' | 'suburb' | 'industrial' | 'alley' | 'square' | 'park' | 'lakeside'
	| 'sand' | 'promenade' | 'viewpoint' | 'terminal' | 'civic' | 'pier' | 'grandstand' | 'roadside' | 'field' | 'trail' | 'wild';
type LegacyKind = 'centro' | 'comercio' | 'orla' | 'residencial' | 'suburbio' | 'industrial' | 'favela' | 'campo';

// Time bands: 0h-5h, 6h-9h, 10h-16h, 17h-20h, 21h-23h.
type TimeBand = 0 | 1 | 2 | 3 | 4;
type BandCounts = readonly [number, number, number, number, number];

interface RegionSpec {
	readonly id: RegionId;
	readonly name: string;
	readonly group: RegionGroup;
	readonly baseCounts: BandCounts;
	readonly priority: number;
	readonly legacyKind: LegacyKind;
}

const REGION_PRIORITY_FALLBACK = 1;

const RegionRegistry = {
	COUNT: 26,
	SPECS: buildRegionSpecs(),

	get(id: RegionId): RegionSpec {
		const spec = this.SPECS[id - 1];
		if (!spec) throw new RangeError(`unknown region ${id}`);
		return spec;
	},

	// Hour of the day (0..24, wraps) → band. Minutes belong to their hour: 5h59 is still the night band.
	bandOf(hour: number): TimeBand {
		const h = Math.floor(((hour % 24) + 24) % 24);
		if (h < 6) return 0;
		if (h < 10) return 1;
		if (h < 17) return 2;
		if (h < 21) return 3;
		return 4;
	},

	baseCount(id: RegionId, hour: number): number { return this.get(id).baseCounts[this.bandOf(hour)]; },

	// Reverse compatibility: the 8 kinds older systems speak (traffic, street parking) from a region, and the regions behind a kind.
	legacyKindOf(id: RegionId): LegacyKind { return this.get(id).legacyKind; },
	regionsOfLegacyKind(kind: LegacyKind): RegionId[] { return this.SPECS.filter((s) => s.legacyKind === kind).map((s) => s.id); },
};

function buildRegionSpecs(): readonly RegionSpec[] {
	const spec = (id: RegionId, name: string, group: RegionGroup, legacyKind: LegacyKind, ...baseCounts: [number, number, number, number, number]): RegionSpec =>
		({ id, name, group, baseCounts, priority: REGION_PRIORITY_FALLBACK, legacyKind });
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
