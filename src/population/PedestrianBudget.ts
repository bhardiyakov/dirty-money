// ============================================================================
// PedestrianBudget — how many pedestrians the 130 m around the player should hold, and how many belong to each region in there.
// PURE and deterministic: same input, same answer; no clock, no randomness, no game globals.
//
//   base table → weekend → rain → presence and local slots → graphicsScale on the TOTAL → largest remainder split by weight → clamp
//
// APPROXIMATIONS (the design gives the rule but not the number; change them here and nowhere else):
//   NIGHT_BOOST_LATE / NIGHT_BOOST_EVENING   weekend reinforcement of 13, 14 and 16
//   BEACH_RAIN_REDISTRIBUTION                share of the beach crowd that looks for a roof nearby when it rains
//   presence                                 how much of the region is around the player (RegionMap): 1 = as much as it ever gets
// ============================================================================

const PEDESTRIAN_RADIUS_M = 130;
const PEDESTRIAN_HARD_CAP = 70;

interface BudgetRegionInput {
	readonly regionId: RegionId;
	readonly presence?: number;			// 0..1; default 1 (the player stands in the middle of it)
	readonly localSlotCap?: number;		// people that physically fit in the region's slots; default: no local limit
	readonly shelterSlots?: number;		// free covered places in the region; default 0
}

interface BudgetInput {
	readonly hour: number;
	readonly isWeekend: boolean;
	readonly isRaining: boolean;
	readonly graphicsScale: number;
	readonly regions: readonly BudgetRegionInput[];
}

interface RegionBudget {
	readonly regionId: RegionId;
	readonly baseCount: number;
	readonly effectiveCount: number;	// after calendar, weather, presence and slots; before graphicsScale
	readonly allocated: number;
}

interface BudgetResult {
	readonly band: TimeBand;
	readonly maxActivePedestrians: number;
	readonly total: number;
	readonly regions: readonly RegionBudget[];
}

const PedestrianBudget = {
	WEEKEND_LEISURE: 2,
	WEEKEND_DOWNTOWN: 0.3,
	NIGHT_BOOST_LATE: 1.25,
	NIGHT_BOOST_EVENING: 1.1,
	RAIN_OUTDOOR: 0.5,
	BEACH_RAIN_REDISTRIBUTION: 0.5,

	maxActive(graphicsScale: number): number {
		return Math.min(PEDESTRIAN_HARD_CAP, Math.round(PEDESTRIAN_HARD_CAP * clampUnit(graphicsScale)));
	},

	weekendFactor(id: RegionId, band: TimeBand): number {
		switch (id) {
			case RegionId.BeachSand:
			case RegionId.SquaresAndParks:
				return this.WEEKEND_LEISURE;
			case RegionId.Downtown:
				return band === 0 ? 1 : this.WEEKEND_DOWNTOWN;		// (the dawn is already empty: neither cut nor inflated)
			case RegionId.Promenade:
			case RegionId.FavelaDoMorro:
			case RegionId.MorroDoMirante:
				return band === 4 ? this.NIGHT_BOOST_LATE : band === 3 ? this.NIGHT_BOOST_EVENING : 1;
			default:
				return 1;
		}
	},

	rainFactor(id: RegionId): number { return id === RegionId.BeachSand ? 0 : this.RAIN_OUTDOOR; },

	compute(input: BudgetInput): BudgetResult {
		const band = RegionRegistry.bandOf(input.hour), scale = clampUnit(input.graphicsScale), maxActive = this.maxActive(input.graphicsScale);
		const entries = input.regions.map((region) => {
			const base = RegionRegistry.get(region.regionId).baseCounts[band];
			const dry = base * (input.isWeekend ? this.weekendFactor(region.regionId, band) : 1) * clampUnit(region.presence ?? 1);
			return { region, base, dry, effective: dry * (input.isRaining ? this.rainFactor(region.regionId) : 1) };
		});
		if (input.isRaining) this.shelterBeachCrowd(entries);
		for (const e of entries) e.effective = Math.min(e.effective, Math.max(0, e.region.localSlotCap ?? Infinity));

		const wanted = entries.reduce((sum, e) => sum + e.effective, 0);
		const total = Math.min(maxActive, Math.round(wanted * scale));
		const shares = largestRemainder(entries.map((e) => e.effective * RegionRegistry.get(e.region.regionId).priority), total, entries.map((e) => e.region.localSlotCap ?? Infinity));
		return {
			band, maxActivePedestrians: maxActive, total,
			regions: entries.map((e, i) => ({ regionId: e.region.regionId, baseCount: e.base, effectiveCount: e.effective, allocated: shares[i] })),
		};
	},

	// Rain empties the sand; part of that crowd stands under the roofs of the NEIGHBOURING regions, never more than fit there.
	shelterBeachCrowd(entries: { region: BudgetRegionInput; dry: number; effective: number }[]): void {
		const beach = entries.find((e) => e.region.regionId === RegionId.BeachSand);
		if (!beach || beach.dry <= 0) return;
		const roofs = entries.filter((e) => e !== beach && (e.region.shelterSlots ?? 0) > 0);
		const capacity = roofs.reduce((sum, e) => sum + (e.region.shelterSlots ?? 0), 0);
		if (capacity <= 0) return;
		const moved = Math.min(capacity, beach.dry * this.BEACH_RAIN_REDISTRIBUTION);
		for (const e of roofs) e.effective += moved * (e.region.shelterSlots ?? 0) / capacity;
	},
};

function clampUnit(value: number): number { return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0; }

// Hamilton: integer shares of `total` proportional to `weights`, adding up to `total` (less only when every
// region is at its `limit`). Ties go to the earlier entry.
function largestRemainder(weights: readonly number[], total: number, limits: readonly number[]): number[] {
	const sum = weights.reduce((a, b) => a + b, 0);
	if (!(sum > 0) || total <= 0) return weights.map(() => 0);
	const quotas = weights.map((w) => w * total / sum), shares = quotas.map(Math.floor);
	const byRemainder = quotas.map((q, i) => ({ i, rest: q - Math.floor(q) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
	let left = total - shares.reduce((a, b) => a + b, 0);
	for (const { i } of byRemainder) {
		if (left <= 0) break;
		if (weights[i] > 0 && shares[i] + 1 <= limits[i]) { shares[i]++; left--; }
	}
	return shares;
}
