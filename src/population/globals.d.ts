// Game globals (plain scripts loaded by index.html) the pedestrian system reads. Only what is used here, typed as narrowly as possible.

declare function inWorld(x: number, z: number): boolean;

declare const Config: {
	world: { minX: number; maxX: number; minZ: number; maxZ: number };
	npc: { graphicsScale: number; wanderSpeed: number; fleeSpeed: number; reachDist: number; wanderRadius: number };
	anim: { walk: number };
	perf: { halfFar?: boolean };
};

// ---------------------------------------------------------------- map
interface CityBlock { district: string; biome: string; faction?: string; sub?: string | null; landmark?: { kind: string } | null }
interface Crosswalk { axis: 'x' | 'z' | 'o'; x0: number; z0: number; x1: number; z1: number; cx: number; cz: number; ux: number; uz: number; hl: number }
interface JogPath { len: number; lagoa?: boolean }
interface BeachSpot { x: number; z: number; h: number; taken: boolean }
interface RoadPoint { x: number; z: number; d: number; edge: { cls: string; w: number } }
type Rect = readonly number[];

declare const CityGrid: {
	_blockAtPoint(x: number, z: number): CityBlock | null;
	jogPaths: JogPath[];
	jogAt(path: JogPath, u: number): { x: number; z: number };
	jogNear(x: number, z: number, max: number): { path: JogPath; u: number } | null;
	beachSpots: BeachSpot[];
	shorePoints: { x: number; z: number }[];
	crosswalks: Crosswalk[];
};
declare const WorldMap: {
	B: { SAND: number; GRASS: number };
	PAO?: { x: number; z: number; r: number };
	isLand(x: number, z: number): boolean;
	biomeAt(x: number, z: number): number;
	waterDist(x: number, z: number): number;
};
declare const RoadPlan: { nearestRoadPoint(x: number, z: number, max: number): RoadPoint | null };
declare const Airport: { PARK: Rect; FORE: Rect; covers(x: number, z: number, margin: number): boolean };
declare const Speedway: { site: { box: { x0: number; z0: number; x1: number; z1: number }; gate: { x: number; z: number } } | null };
declare const Marina: { xe?: number; ZC: number };
declare const Corcovado: { C: { x: number; z: number }; CABLE: { a: Rect }; W(x: number, z: number): [number, number] };
declare const Landmarks: { BONDE: { a: Rect }; kiosks: { x: number; z: number }[]; beach?: { strips: { inner: Rect[]; outer: Rect[] }[] } | null };
declare const Standing: { inFavela(x: number, z: number): boolean; territoryAt(x: number, z: number): { id: string } | null };
declare const Bairros: { zoneAt(x: number, z: number): string | null };
declare const Suburbios: { zoneAt(x: number, z: number): { id: string } | null; isWoods(x: number, z: number): boolean };

// ---------------------------------------------------------------- city life
interface StreetSeat { x: number; z: number; h: number; kind: string; by: Pedestrian | null }
interface BusStopPlace { x: number; z: number; h: number }
interface ShopDoor { x: number; z: number; face: number }

declare const Buses: { stops: BusStopPlace[] };
declare const Interiors: { active: unknown; _doors: ShopDoor[]; index(): void };
declare class Weather { static cur: { k: number } | null; static _shelters: { x: number; z: number }[]; static shelterNear(x: number, z: number): unknown }
declare const StreetLife: { weekend(): boolean };
declare const StreetIdle: { stats: { sit: number; chat: number }; _seatsBuild(): StreetSeat[] };
declare const NpcArt: { atlases: Record<string, unknown> };
declare const NpcData: { nvar(body: string): number };

interface Navigation {
	focus: { x: number; z: number };
	walk(x: number, z: number): boolean;
	closestPoint(p: BABYLON.Vector3, max?: number): BABYLON.Vector3;
	randomPoint(center: BABYLON.Vector3, radius: number): BABYLON.Vector3;
}

// ---------------------------------------------------------------- pedestrians
interface ActorPose { clip: string; rate?: number; fb?: string }
interface PedestrianFsmState { readonly name: string; readonly behavior?: PedestrianBehavior; enter?(): void; update?(dt: number): void; exit?(): void }

declare class NPC {
	static offRoad(x: number, z: number): boolean;
	readonly id: number;
	readonly nav: Navigation;
	readonly position: BABYLON.Vector3;
	readonly actor: { _flanelinha?: boolean };
	readonly fsm: { readonly name: string; readonly current: PedestrianFsmState | null; setState(state: PedestrianFsmState): void };
	readonly ctx: { signals: { ped(crosswalk: Crosswalk): { state: string } } };
	readonly surrendered: boolean;
	readonly pool?: PedestrianPool;		// only the people NPCManager owns; an event or a test brings its own
	alive: boolean;
	role: 'jog' | 'sun' | 'swim' | null;
	heading: number;
	umbrella: boolean;
	waiting: Crosswalk | null;
	waitTime: number;
	crossing: Crosswalk | null;
	party?: boolean; offBudget?: boolean; devPreview?: boolean; persist?: boolean; flanelinha?: unknown; beggar?: boolean; mugger?: boolean; thief?: boolean; witness?: unknown; rag?: unknown; downed?: unknown; ko?: unknown; _rage?: unknown; _fresh?: number;
	// written by the pedestrian system
	homeRegion?: RegionId; visited?: number[]; restAfter?: number; archetype?: ArchetypeId; habit?: Habit; outfitKey?: string | null; assignedBeachSpot?: BeachSpot | null;
	setSpeed(speed: number): void;
	gotoTarget(to: BABYLON.Vector3): void;
	distanceToTarget(): number;
	signalGate(): boolean;
	trafficWait(dt: number): boolean;
	release(): void;
	toWander(): void;
	_roleState(): PedestrianFsmState;
	relocate(at: BABYLON.Vector3, role: string | null, style?: string | null): boolean;
	setStyle(group: string): void;
	wearBody(body: string, variant: number, scale: number): void;
}
type Pedestrian = NPC;

interface PedestrianPool {
	readonly npcs: Pedestrian[];
	readonly parked: Pedestrian[];
	readonly nav: Navigation;
	readonly focus: Pedestrian | null;
	recruit(): Pedestrian | null;
	park(npc: Pedestrian): void;
	qualityScale(): number;
	_inView(x: number, z: number): boolean;
}

declare class WanderState implements PedestrianFsmState { constructor(npc: Pedestrian); readonly name: string; readonly npc: Pedestrian; timer: number; enter(): void; update(dt: number): void }
declare class SitState implements PedestrianFsmState { constructor(npc: Pedestrian, seat: StreetSeat); readonly name: string; readonly npc: Pedestrian; readonly seat: StreetSeat; phase: string; life: number; enter(): void; update(dt: number): void; anim(): ActorPose; exit(): void }
declare class ChatState implements PedestrianFsmState { constructor(npc: Pedestrian, group: Pedestrian[], centre: { x: number; z: number }, index: number, life: number); readonly name: string; readonly npc: Pedestrian; readonly group: Pedestrian[]; readonly c: { x: number; z: number }; readonly i: number; readonly life: number; enter(): void; update(dt: number): void; faceTo(): { x: number; z: number }; pose(speed: number): ActorPose; exit(): void }
declare class BusWaitState implements PedestrianFsmState { constructor(npc: Pedestrian, stop: BusStopPlace); readonly name: string }

interface Window { game?: { dayNight?: { hour: number } } }
