// ============================================================================
// Archetypes — WHO the pedestrian is, by region and time band: body (NpcArt type), clothes group for the legacy sheets, height, habit.
// Weights are relative inside a row, one column per band (0-5h, 6-9h, 10-16h, 17-20h, 21-23h). The counts are not here: PedestrianBudget.
//
// NOT AVAILABLE in the art, said here instead of faked: children (families are adults together) and luggage in the hand (passengers walk
// without it). Both need new models.
// ============================================================================

type ArchetypeId =
	| 'executive' | 'shop_worker' | 'delivery' | 'customer' | 'coffee_break' | 'resident' | 'family' | 'service_worker' | 'student' | 'elder'
	| 'factory_worker' | 'domestic_staff' | 'security' | 'corner_trader' | 'bather' | 'runner' | 'walker' | 'couple' | 'tourist'
	| 'passenger' | 'airport_staff' | 'companion' | 'health_staff' | 'boat_crew' | 'race_fan' | 'rural_worker' | 'hiker';
type ClothesGroup = 'casual' | 'biz' | 'poor' | 'beach' | 'sport' | 'tourist';
type Habit = 'none' | 'phone' | 'coffee' | 'watch';

interface Archetype {
	readonly bodies: readonly string[];
	readonly clothes: ClothesGroup;
	readonly habit: Habit;
}
type ArchetypeWeights = Readonly<Partial<Record<ArchetypeId, BandCounts>>>;

interface Outfit { readonly archetype: ArchetypeId; readonly body: string; readonly variant: number; readonly bodyScale: number }

const always = (w: number): BandCounts => [w, w, w, w, w];
const daytime = (w: number): BandCounts => [0, w, w, w, 0];

const Archetypes = {
	SCALE_MIN: 0.95,				// height: ±5 % around the model
	SCALE_MAX: 1.05,

	ALL: {
		executive: { bodies: ['civil_executivo', 'civil_executiva', 'loja_executivo', 'loja_executiva'], clothes: 'biz', habit: 'phone' },
		shop_worker: { bodies: ['loja_atendente', 'loja_atendente_f', 'loja_homem', 'loja_mulher'], clothes: 'casual', habit: 'none' },
		delivery: { bodies: ['civil_entregador', 'civil_motoboy'], clothes: 'casual', habit: 'phone' },
		customer: { bodies: ['civil_chanel', 'civil_repartido', 'loja_jovem', 'civil_trancas', 'civil_topete', 'civil_black_power'], clothes: 'casual', habit: 'none' },
		coffee_break: { bodies: ['civil_executivo', 'civil_executiva', 'loja_atendente', 'civil_repartido'], clothes: 'biz', habit: 'coffee' },
		resident: { bodies: ['civil_chanel', 'civil_repartido', 'civil_black_power', 'civil_trancas', 'loja_homem', 'loja_mulher'], clothes: 'casual', habit: 'none' },
		family: { bodies: ['civil_chanel', 'civil_senhor', 'civil_vovo', 'loja_mulher', 'loja_homem', 'civil_estudante'], clothes: 'casual', habit: 'none' },
		service_worker: { bodies: ['civil_trabalhador', 'loja_atendente', 'loja_atendente_f', 'civil_entregador'], clothes: 'casual', habit: 'none' },
		student: { bodies: ['civil_estudante', 'civil_skatista', 'loja_jovem'], clothes: 'casual', habit: 'phone' },
		elder: { bodies: ['civil_senhor', 'civil_vovo', 'loja_senhor'], clothes: 'casual', habit: 'watch' },
		factory_worker: { bodies: ['civil_trabalhador', 'loja_homem', 'civil_motoboy'], clothes: 'poor', habit: 'none' },
		domestic_staff: { bodies: ['loja_mulher', 'loja_atendente_f', 'civil_trabalhador'], clothes: 'poor', habit: 'none' },
		security: { bodies: ['loja_homem', 'loja_executivo'], clothes: 'biz', habit: 'watch' },
		corner_trader: { bodies: ['civil_ambulante', 'civil_mano', 'loja_mulher'], clothes: 'poor', habit: 'watch' },
		bather: { bodies: ['civil_banhista', 'civil_praia'], clothes: 'beach', habit: 'none' },
		runner: { bodies: ['civil_corredora', 'academia_m', 'academia_f'], clothes: 'sport', habit: 'none' },
		walker: { bodies: ['civil_praia', 'civil_corredora', 'civil_senhor', 'civil_chanel'], clothes: 'sport', habit: 'none' },
		couple: { bodies: ['civil_repartido', 'civil_chanel', 'civil_trancas', 'civil_topete'], clothes: 'casual', habit: 'none' },
		tourist: { bodies: ['civil_turista', 'civil_praia', 'civil_repartido'], clothes: 'tourist', habit: 'phone' },
		passenger: { bodies: ['civil_turista', 'civil_executivo', 'civil_executiva', 'civil_repartido', 'civil_chanel'], clothes: 'tourist', habit: 'phone' },
		airport_staff: { bodies: ['loja_executivo', 'loja_executiva', 'civil_trabalhador'], clothes: 'biz', habit: 'none' },
		companion: { bodies: ['civil_chanel', 'civil_senhor', 'civil_vovo', 'civil_repartido'], clothes: 'casual', habit: 'phone' },
		health_staff: { bodies: ['socorrista'], clothes: 'casual', habit: 'coffee' },
		boat_crew: { bodies: ['civil_praia', 'civil_trabalhador', 'loja_homem'], clothes: 'casual', habit: 'watch' },
		race_fan: { bodies: ['civil_torcedor', 'civil_topete', 'civil_mano', 'civil_estudante'], clothes: 'casual', habit: 'none' },
		rural_worker: { bodies: ['civil_trabalhador', 'civil_senhor'], clothes: 'poor', habit: 'none' },
		hiker: { bodies: ['civil_turista', 'civil_corredora', 'academia_m'], clothes: 'sport', habit: 'none' },
	} as Readonly<Record<ArchetypeId, Archetype>>,

	WEIGHTS: buildArchetypeWeights(),

	pick(regionId: RegionId, hour: number, random: number): ArchetypeId {
		const row = this.WEIGHTS[regionId], band = RegionRegistry.bandOf(hour), ids = Object.keys(row) as ArchetypeId[];
		const weight = (id: ArchetypeId): number => (row[id] ?? always(0))[band];
		let left = random * ids.reduce((sum, id) => sum + weight(id), 0);
		for (const id of ids) if ((left -= weight(id)) < 0) return id;
		return ids[0];
	},

	// A body, a colour variant and a height unlike anybody in `neighbours` (body#variant): after `tries` it accepts a repeat.
	dress(archetype: ArchetypeId, neighbours: ReadonlySet<string>, variantsOf: (body: string) => number, random: () => number, tries = 10): Outfit | null {
		const bodies = this.ALL[archetype].bodies.filter((b) => variantsOf(b) > 0);
		if (!bodies.length) return null;
		let body = bodies[0], variant = 0;
		for (let k = 0; k < tries; k++) {
			body = bodies[Math.floor(random() * bodies.length)];
			variant = Math.floor(random() * variantsOf(body));
			if (!neighbours.has(`${body}#${variant}`)) break;
		}
		return { archetype, body, variant, bodyScale: this.SCALE_MIN + (this.SCALE_MAX - this.SCALE_MIN) * random() };
	},
};

function buildArchetypeWeights(): Readonly<Record<RegionId, ArchetypeWeights>> {
	const neighbourhood: ArchetypeWeights = {
		resident: [4, 3, 4, 4, 5], family: [0, 2, 3, 4, 2], service_worker: [2, 4, 2, 3, 1], student: [0, 3, 2, 3, 1], elder: [0, 2, 2, 1, 0], delivery: [1, 1, 1, 2, 1],
	};
	const westSuburb: ArchetypeWeights = {
		resident: [4, 3, 4, 4, 5], domestic_staff: [0, 3, 2, 3, 0], security: [3, 1, 1, 1, 3], student: [0, 2, 1, 2, 1], elder: [0, 1, 2, 1, 0], family: [0, 1, 2, 3, 1],
	};
	const favela: ArchetypeWeights = {
		resident: always(5), corner_trader: [2, 2, 2, 4, 4], service_worker: [1, 4, 1, 3, 1], student: [0, 2, 2, 3, 2], family: [0, 1, 2, 3, 2], elder: [0, 1, 2, 1, 0], delivery: [1, 1, 1, 1, 1],
	};
	const lookout: ArchetypeWeights = { tourist: always(6), couple: daytime(2), family: daytime(2), security: always(1) };
	const roadside: ArchetypeWeights = { rural_worker: always(3), service_worker: daytime(1) };
	return {
		[RegionId.Downtown]: { executive: [1, 6, 5, 6, 2], shop_worker: [1, 2, 2, 2, 1], delivery: [1, 2, 3, 2, 1], customer: [0, 1, 3, 2, 1], coffee_break: [0, 1, 3, 1, 0], security: [3, 1, 1, 1, 3] },
		[RegionId.ShoppingStreets]: { customer: [0, 2, 6, 6, 3], shop_worker: [1, 4, 3, 3, 2], delivery: [2, 2, 2, 2, 2], executive: [0, 2, 1, 2, 0], coffee_break: [0, 1, 2, 1, 0], elder: [0, 1, 2, 1, 0], security: [2, 0, 1, 1, 2] },
		[RegionId.VilaImperialSantaHelena]: neighbourhood,
		[RegionId.SouthCoastStreets]: { ...neighbourhood, tourist: [1, 1, 3, 3, 3], walker: [0, 2, 1, 2, 0] },
		[RegionId.AdmiralIsland]: { ...neighbourhood, tourist: [0, 1, 2, 2, 1] },
		[RegionId.VilaColosso]: neighbourhood,
		[RegionId.LagoaDaPrata]: { ...neighbourhood, runner: [0, 4, 1, 4, 1], walker: [0, 3, 2, 3, 0] },
		[RegionId.JardimPalmeiras]: westSuburb,
		[RegionId.ParqueIndustriario]: { factory_worker: [2, 8, 5, 8, 1], delivery: [1, 1, 2, 1, 0], resident: [1, 1, 1, 2, 2], security: [3, 1, 1, 1, 3] },
		[RegionId.LagoAzul]: westSuburb,
		[RegionId.ValeDasAcacias]: westSuburb,
		[RegionId.AltoDaSerra]: { ...westSuburb, tourist: [0, 1, 3, 3, 1] },
		[RegionId.FavelaDoMorro]: favela,
		[RegionId.MorroDoMirante]: favela,
		[RegionId.BeachSand]: { bather: [0, 6, 10, 6, 0], tourist: [1, 1, 2, 2, 1], couple: [2, 0, 1, 3, 3] },
		[RegionId.Promenade]: { runner: [1, 6, 2, 5, 1], walker: [1, 5, 3, 5, 2], couple: [3, 1, 2, 5, 6], tourist: [1, 1, 4, 3, 3], elder: [0, 2, 1, 1, 0] },
		[RegionId.SquaresAndParks]: { family: [0, 2, 4, 4, 1], elder: [0, 3, 3, 2, 0], couple: [2, 1, 2, 4, 4], student: [1, 2, 2, 3, 2], walker: [0, 3, 1, 2, 0], resident: always(2) },
		[RegionId.MorroDoVigia]: lookout,
		[RegionId.PedraDoFarol]: lookout,
		[RegionId.Airport]: { passenger: always(6), airport_staff: always(2), service_worker: always(1), security: [2, 1, 1, 1, 2] },
		[RegionId.HospitalAndPolice]: { companion: always(5), health_staff: always(3), service_worker: daytime(1), security: always(1) },
		[RegionId.Marina]: { boat_crew: [1, 4, 3, 2, 1], tourist: [0, 1, 3, 3, 1], couple: [0, 0, 1, 3, 2] },
		[RegionId.Speedway]: { race_fan: [0, 1, 5, 6, 4], service_worker: [1, 3, 2, 1, 1], security: always(1) },
		[RegionId.HighwaysAndBridges]: roadside,
		[RegionId.CountryRoadside]: roadside,
		[RegionId.Wilderness]: { hiker: always(1) },
	};
}
