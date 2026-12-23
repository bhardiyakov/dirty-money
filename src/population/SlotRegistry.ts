// ============================================================================
// SlotRegistry — the typed places a pedestrian may appear at, stand on or walk to. Nobody is ever placed anywhere else.
// Anchored slots come from what the map already has (benches, shop doors, bus stops, crosswalks, awnings, beach towels); sidewalk slots are
// a jittered grid (blue-noise-like: one per 4.8 m tile). Built per 48 m chunk, on demand and inside a time budget.
//
// A slot is an exclusive resource: claim() / release() with `occupiedBy` and `releaseAt`. bench_slot is a whole BENCH, not a seat.
// ============================================================================

type SlotKind =
	| 'sidewalk_path' | 'bench_slot' | 'social_cluster' | 'queue_spot' | 'sand_towel_spot'
	| 'viewpoint_spot' | 'transit_stop' | 'service_point' | 'shelter_slot';
type SlotSemantic = 'path' | 'corner' | 'building_entrance' | 'bus_stop' | 'seat' | 'gathering' | 'view' | 'beach' | 'roof';

interface PedestrianSlot {
	readonly id: number;
	readonly kind: SlotKind;
	readonly semantic: SlotSemantic;
	readonly x: number;
	readonly z: number;
	readonly heading: number;
	readonly regionId: RegionId;
	readonly subZoneType: SubZoneType;
	readonly weatherExposure: WeatherExposure;
	readonly capacity: number;			// people at once (a gathering: its size; a bus stop, a roof: a few)
	readonly occupiedBy: number[];		// pedestrian ids
	releaseAt: number;					// s (performance clock): latest moment its holders should leave
	readonly seats?: readonly StreetSeat[];
	readonly stop?: BusStopPlace;
	readonly beachSpot?: BeachSpot;
}

interface RawAnchor { kind: SlotKind; semantic: SlotSemantic; x: number; z: number; heading: number; capacity: number; seats?: StreetSeat[]; stop?: BusStopPlace; beachSpot?: BeachSpot }
interface SlotChunk { readonly slots: PedestrianSlot[] }

const SLOT_CHUNK = 48;
const SLOT_TILE = 4.8;

const SlotRegistry = {
	CLUSTER_RADIUS: 0.9,			// m: where the people of a gathering stand around its centre
	WALKWAY_CLEARANCE: 1.2,			// m always left free beside a gathering
	SEARCH: 4,						// m looked at to each side when measuring a walkway
	BEACH_DEPTH: 45,				// m from the water where a towel makes sense

	nav: null as Navigation | null,
	anchors: new Map<number, RawAnchor[]>(),
	anchorsBuilt: false,
	chunks: new Map<number, SlotChunk>(),
	nextId: 1,
	stats: { chunks: 0, slots: 0, buildMs: 0, maxChunkMs: 0 },

	attach(nav: Navigation): void { this.nav = nav; },
	chunkKey(x: number, z: number): number { return RegionMap.key(x, z, SLOT_CHUNK); },

	// ------------------------------------------------------------------ queries
	// Slots of the chunks touching the circle; builds missing chunks (nearest first) for at most `budgetMs`. `complete` = nothing missing.
	around(x: number, z: number, radius: number, budgetMs: number): { slots: PedestrianSlot[]; complete: boolean } {
		const t0 = performance.now(), cells: { cx: number; cz: number; d: number }[] = [], slots: PedestrianSlot[] = [];
		for (let i = Math.floor((x - radius) / SLOT_CHUNK); i <= Math.floor((x + radius) / SLOT_CHUNK); i++) for (let j = Math.floor((z - radius) / SLOT_CHUNK); j <= Math.floor((z + radius) / SLOT_CHUNK); j++) {
			const cx = (i + 0.5) * SLOT_CHUNK, cz = (j + 0.5) * SLOT_CHUNK, d = Math.hypot(cx - x, cz - z);
			if (d < radius + SLOT_CHUNK * 0.71) cells.push({ cx, cz, d });
		}
		cells.sort((a, b) => a.d - b.d);
		let complete = true;
		for (const c of cells) {
			let chunk = this.chunks.get(this.chunkKey(c.cx, c.cz));
			if (!chunk) {
				if (performance.now() - t0 > budgetMs) { complete = false; continue; }
				chunk = this.buildChunk(c.cx - SLOT_CHUNK / 2, c.cz - SLOT_CHUNK / 2);
			}
			for (const s of chunk.slots) if (Math.hypot(s.x - x, s.z - z) < radius) slots.push(s);
		}
		return { slots, complete };
	},

	// ------------------------------------------------------------------ exclusive use
	isFree(slot: PedestrianSlot, need = 1): boolean {
		if (slot.occupiedBy.length + need > slot.capacity) return false;
		if (slot.seats) return slot.seats.every((s) => !s.by);
		if (slot.beachSpot) return !slot.beachSpot.taken;
		return true;
	},
	claim(slot: PedestrianSlot, pedestrianId: number, ttlSeconds: number): boolean {
		if (slot.occupiedBy.includes(pedestrianId)) return true;
		if (!this.isFree(slot)) return false;
		slot.occupiedBy.push(pedestrianId);
		slot.releaseAt = performance.now() / 1000 + ttlSeconds;
		return true;
	},
	release(slot: PedestrianSlot, pedestrianId: number): void {
		const i = slot.occupiedBy.indexOf(pedestrianId);
		if (i >= 0) slot.occupiedBy.splice(i, 1);
		if (!slot.occupiedBy.length) slot.releaseAt = 0;
	},

	// ------------------------------------------------------------------ is this ground for people?
	// Walkable in the navmesh, off the carriageway and the crosswalks, in a zone that is not closed (woods, slopes without a trail, runway).
	allowedZone(x: number, z: number): NavigationZone | null {
		const nav = this.nav;
		if (!nav || !nav.walk(x, z)) return null;
		const zone = RegionMap.classify(x, z);
		if (!zone || zone.weatherExposure === 'restricted') return null;
		if (zone.weatherExposure === 'trail') return zone;						// (the trail itself is the walkway)
		return NPC.offRoad(x, z) ? zone : null;
	},

	// ------------------------------------------------------------------ building
	anchor(raw: RawAnchor): void {
		const key = this.chunkKey(raw.x, raw.z), list = this.anchors.get(key);
		if (list) list.push(raw); else this.anchors.set(key, [raw]);
	},

	buildAnchors(): void {
		if (this.anchorsBuilt) return;
		this.anchorsBuilt = true;
		this.benchAnchors(StreetIdle._seatsBuild());
		for (const stop of Buses.stops) this.anchor({ kind: 'transit_stop', semantic: 'bus_stop', x: stop.x, z: stop.z, heading: stop.h, capacity: 4, stop });
		Interiors.index();
		for (const door of Interiors._doors) this.doorAnchors(door);
		Weather.shelterNear(0, 0);
		for (const s of Weather._shelters) this.anchor({ kind: 'shelter_slot', semantic: 'roof', x: s.x, z: s.z, heading: 0, capacity: 3 });
		for (const spot of CityGrid.beachSpots) this.anchor({ kind: 'sand_towel_spot', semantic: 'beach', x: spot.x, z: spot.z, heading: spot.h, capacity: 1, beachSpot: spot });
		for (const cw of CityGrid.crosswalks) this.crosswalkAnchors(cw);
	},

	// Two neighbouring seats are the same bench: one slot, so two strangers never share it.
	benchAnchors(seats: readonly StreetSeat[]): void {
		const benches = seats.filter((s) => s.kind === 'bench');
		for (let i = 0; i < benches.length; i++) {
			const a = benches[i], b = benches[i + 1], pair = b && Math.hypot(b.x - a.x, b.z - a.z) < 1.1;
			this.anchor({ kind: 'bench_slot', semantic: 'seat', x: a.x, z: a.z, heading: a.h, capacity: 1, seats: pair ? [a, b] : [a] });
			if (pair) i++;
		}
	},

	// In front of a shop: whoever leans by the door on one side, a short line along the façade on the other. The doorway stays free.
	doorAnchors(door: ShopDoor): void {
		const ax = Math.cos(door.face), az = -Math.sin(door.face), out = door.face;
		this.anchor({ kind: 'service_point', semantic: 'building_entrance', x: door.x + ax * 1.8, z: door.z + az * 1.8, heading: out, capacity: 1 });
		for (let k = 0; k < 3; k++) {
			const d = 1.7 + k * 1.1;
			this.anchor({ kind: 'queue_spot', semantic: 'building_entrance', x: door.x - ax * d, z: door.z - az * d, heading: Math.atan2(ax, az), capacity: 1 });
		}
	},

	// Both ends of a crosswalk, 1.6 m back on the sidewalk: the corners people walk to.
	crosswalkAnchors(cw: Crosswalk): void {
		const oblique = cw.axis === 'o', alongX = oblique ? cw.ux : cw.axis === 'x' ? 1 : 0, alongZ = oblique ? cw.uz : cw.axis === 'x' ? 0 : 1;
		const cx = oblique ? cw.cx : (cw.x0 + cw.x1) / 2, cz = oblique ? cw.cz : (cw.z0 + cw.z1) / 2;
		const half = (oblique ? cw.hl : (cw.axis === 'x' ? cw.x1 - cw.x0 : cw.z1 - cw.z0) / 2) + 1.6;
		for (const side of [-1, 1]) this.anchor({ kind: 'sidewalk_path', semantic: 'corner', x: cx + alongX * half * side, z: cz + alongZ * half * side, heading: Math.atan2(alongX * side, alongZ * side), capacity: 1 });
	},

	buildChunk(x0: number, z0: number): SlotChunk {
		this.buildAnchors();
		const t0 = performance.now(), slots: PedestrianSlot[] = [];
		for (const raw of this.anchors.get(this.chunkKey(x0 + 1, z0 + 1)) ?? []) this.addAnchored(slots, raw);
		for (let i = 0; i < SLOT_CHUNK / SLOT_TILE; i++) for (let j = 0; j < SLOT_CHUNK / SLOT_TILE; j++) {
			const seed = hash2(Math.round(x0 / SLOT_TILE) + i, Math.round(z0 / SLOT_TILE) + j);
			this.addSampled(slots, x0 + (i + 0.15 + 0.7 * unit(seed)) * SLOT_TILE, z0 + (j + 0.15 + 0.7 * unit(seed >>> 9)) * SLOT_TILE, seed);
		}
		const chunk: SlotChunk = { slots }, ms = performance.now() - t0, S = this.stats;
		this.chunks.set(this.chunkKey(x0 + 1, z0 + 1), chunk);
		S.chunks++; S.slots += slots.length; S.buildMs += ms; S.maxChunkMs = Math.max(S.maxChunkMs, ms);
		return chunk;
	},

	push(out: PedestrianSlot[], raw: RawAnchor, zone: NavigationZone, exposure: WeatherExposure = zone.weatherExposure): void {
		out.push({
			id: this.nextId++, kind: raw.kind, semantic: raw.semantic, x: raw.x, z: raw.z, heading: raw.heading, regionId: zone.regionId, subZoneType: zone.subZoneType,
			weatherExposure: exposure, capacity: raw.capacity, occupiedBy: [], releaseAt: 0, seats: raw.seats, stop: raw.stop, beachSpot: raw.beachSpot,
		});
	},

	// An anchor stays only if there is ground for people right there (a bench may stand on a blocked cell: 1.5 m around is enough).
	addAnchored(out: PedestrianSlot[], raw: RawAnchor): void {
		const nav = this.nav;
		if (!nav) return;
		const onFurniture = raw.kind === 'bench_slot' || raw.kind === 'transit_stop' || raw.kind === 'shelter_slot';
		const ground = nav.closestPoint(new BABYLON.Vector3(raw.x, 0, raw.z), onFurniture ? 2 : 0.8), zone = this.allowedZone(ground.x, ground.z);
		if (!zone || Math.hypot(ground.x - raw.x, ground.z - raw.z) > (onFurniture ? 2.2 : 1)) return;
		if (raw.kind !== 'bench_slot') { raw.x = ground.x; raw.z = ground.z; }
		this.push(out, raw, zone, raw.kind === 'shelter_slot' ? 'covered' : zone.weatherExposure);
	},

	addSampled(out: PedestrianSlot[], x: number, z: number, seed: number): void {
		const zone = this.allowedZone(x, z);
		if (!zone) return;
		const heading = unit(seed >>> 4) * Math.PI * 2, at = { x, z, heading, capacity: 1 };
		if (zone.weatherExposure === 'beach_sand') {
			if (WorldMap.waterDist(x, z) > this.BEACH_DEPTH) return;
			this.push(out, { ...at, kind: 'sand_towel_spot', semantic: 'beach', beachSpot: { x, z, h: heading, taken: false } }, zone);
			if (seed % 4 === 0) this.push(out, { ...at, kind: 'social_cluster', semantic: 'gathering', capacity: 4 }, zone);
			if (seed % 3 === 0) this.push(out, { ...at, kind: 'sidewalk_path', semantic: 'path' }, zone);
			return;
		}
		this.push(out, { ...at, kind: 'sidewalk_path', semantic: 'path' }, zone);
		const view = this.viewHeading(zone.regionId, x, z);
		if (view !== null) this.push(out, { ...at, heading: view, kind: 'viewpoint_spot', semantic: 'view' }, zone);
		const gathering = this.gatheringAt(x, z);
		if (gathering) this.push(out, { ...at, ...gathering, kind: 'social_cluster', semantic: 'gathering' }, zone);
	},

	// What is worth looking at from here: the sea from the promenade and the marina, the statue, the rock.
	viewHeading(regionId: RegionId, x: number, z: number): number | null {
		if (regionId === RegionId.MorroDoVigia) return Math.atan2(Corcovado.C.x - x, Corcovado.C.z - z);
		if (regionId === RegionId.PedraDoFarol && WorldMap.PAO) return Math.atan2(WorldMap.PAO.x - x, WorldMap.PAO.z - z);
		if (regionId !== RegionId.Promenade && regionId !== RegionId.Marina && regionId !== RegionId.LagoaDaPrata) return null;
		for (let r = 8; r <= 40; r += 8) for (let k = 0; k < 8; k++) {
			const a = k * Math.PI / 4;
			if (!WorldMap.isLand(x + Math.sin(a) * r, z + Math.cos(a) * r)) return a;
		}
		return null;
	},

	// Room for a small group here without closing the walkway? Measures the free width along both axes; in the narrower one the group
	// stands against one edge and at least WALKWAY_CLEARANCE stays open on the other side. Null: too narrow.
	gatheringAt(x: number, z: number): { x: number; z: number; capacity: number } | null {
		const span = (dx: number, dz: number): number => {
			let d = 0;
			while (d < this.SEARCH && this.nav && this.nav.walk(x + dx * (d + 0.5), z + dz * (d + 0.5)) && NPC.offRoad(x + dx * (d + 0.5), z + dz * (d + 0.5))) d += 0.5;
			return d;
		};
		const e = span(1, 0), w = span(-1, 0), n = span(0, 1), s = span(0, -1), acrossX = e + w <= n + s;
		const plus = acrossX ? e : n, minus = acrossX ? w : s, width = plus + minus, R = this.CLUSTER_RADIUS;
		if (width < 2 * R + this.WALKWAY_CLEARANCE) return null;
		const wide = plus >= this.SEARCH && minus >= this.SEARCH;				// (open ground: right here)
		const shift = wide ? 0 : plus < minus ? plus - R : R - minus;
		const capacity = width >= 2 * R + this.WALKWAY_CLEARANCE + 1.2 ? 4 : width >= 2 * R + this.WALKWAY_CLEARANCE + 0.5 ? 3 : 2;
		return { x: x + (acrossX ? shift : 0), z: z + (acrossX ? 0 : shift), capacity };
	},
};

function hash2(i: number, j: number): number {
	let h = Math.imul(i, 73856093) ^ Math.imul(j, 19349663);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return (h ^ (h >>> 16)) >>> 0;
}
function unit(seed: number): number { return (seed % 9973) / 9973; }
