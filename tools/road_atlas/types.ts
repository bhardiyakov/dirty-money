// Contract of the road atlas: a 3 x 2 grid of tiles, each one a directed street graph closed by edge sockets.
// Distances in metres (1 game unit = 1 m), x grows to the east, z grows to the north, speeds in km/h.

export type Point = readonly [number, number];

export type RoadClass = 'expressway' | 'coastal_arterial' | 'binary_oneway' | 'collector' | 'local' | 'bridge_approach';
export type CtbClass = 'transito_rapido' | 'arterial' | 'coletora' | 'local';          // CTB, art. 60 and Annex I
export type Direction = 'IN' | 'OUT' | 'BIDIRECTIONAL';
export type Median = 'none' | 'jersey_barrier' | 'planted_median' | 'painted_gore';
export type Side = 'N' | 'S' | 'L' | 'O';                                              // L = leste (east), O = oeste (west)
export type TileId = 'tile_0_0' | 'tile_0_1' | 'tile_0_2' | 'tile_1_0' | 'tile_1_1' | 'tile_1_2';
export type ShoulderType = 'none' | 'curb_gutter' | 'paved_shoulder' | 'unpaved_shoulder' | 'bus_bay' | 'parking_lane';
export type Control = 'signal' | 'stop' | 'yield' | 'roundabout' | 'merge' | 'diverge' | 'none';
export type NodeKind = 'socket' | 'junction' | 'merge' | 'diverge' | 'roundabout' | 'transition' | 'u_turn' | 'bridge_head' | 'dead_end';
export type JunctionShape = 'T' | 'Y' | 'X' | 'roundabout_entry' | 'merge' | 'diverge';
export type Channelization = 'refuge_island' | 'painted_gore' | 'closed_median' | 'median_opening' | 'splitter_island' | 'curb_extension';
export type RampKind = 'deceleration' | 'acceleration' | 'terminal';
export type UTurnKind = 'median_needle' | 'roundabout' | 'block_loop' | 'cul_de_sac';
export type RestrictionKind = 'no_left_turn' | 'no_right_turn' | 'no_straight_on' | 'no_u_turn';
export type StripKind =
	| 'sand' | 'verge' | 'promenade' | 'cycleway' | 'sidewalk' | 'bay'                                  // outside the kerbs
	| 'edge' | 'shoulder' | 'parking' | 'lane' | 'bus_lane' | 'median' | 'barrier';                     // between the kerbs

export interface Bounds { readonly minX: number; readonly minZ: number; readonly maxX: number; readonly maxZ: number }

export interface Strip {
	readonly kind: StripKind;
	readonly widthM: number | null;      // null: open strip, up to the water (sand, lawn of the Lagoa)
	readonly flow: -1 | 0 | 1;           // 1: from fromNode to toNode, -1: the other way, 0: nobody drives on it
}

// Cross-section of a street, looking from fromNode to toNode. Each list goes from left to right.
export interface CrossSection {
	readonly id: string;
	readonly label: string;
	readonly left: readonly Strip[];             // from the lots (or the water) to the left kerb
	readonly carriageway: readonly Strip[];      // from kerb to kerb: adds up to widthM
	readonly right: readonly Strip[];            // from the right kerb to the lots
}

export interface Socket {
	readonly id: string;                 // <tile>.<side>.<n>, n counted from the west (N, S) or from the south (L, O)
	readonly tileId: TileId;
	readonly side: Side;
	readonly at: number;                 // position along the border: x for N and S, z for L and O
	readonly roadClass: RoadClass;
	readonly lanes: number;              // moving lanes, both ways together
	readonly direction: Direction;
	readonly median: Median;
	readonly widthM: number;
	readonly speedLimitKmh: number;
	readonly edgeId: string;
	readonly nodeId: string;
	readonly mate: string;               // the socket of the neighbour
	readonly street: string;
}

export interface Tile {
	readonly id: TileId;
	readonly row: number;
	readonly col: number;
	readonly bounds: Bounds;
	readonly role: string;
	readonly sockets: Readonly<Record<Side, readonly Socket[]>>;
}

export interface AtlasNode {
	readonly id: string;
	readonly tileId: TileId;
	readonly x: number;
	readonly z: number;
	readonly kind: NodeKind;
	readonly control: Control;
}

export interface Edge {
	readonly id: string;
	readonly tileId: TileId;
	readonly street: string;
	readonly name: string;
	readonly class: RoadClass;
	readonly ctbClass: CtbClass;
	readonly profile: string;            // CrossSection.id
	readonly oneWay: boolean;            // true: from fromNode to toNode only
	readonly lanes: number;              // moving lanes, both ways together
	readonly speedLimitKmh: number;
	readonly hasBusLane: boolean;
	readonly shoulderType: ShoulderType;
	readonly fromNode: string;
	readonly toNode: string;
	readonly median: Median;
	readonly widthM: number;             // kerb to kerb
	readonly sidewalks: 'both' | 'left' | 'right' | 'none';
	readonly layer: 0 | 1;               // 1: viaduct over the streets
	readonly lengthM: number;
	readonly points: readonly Point[];   // centre line, from fromNode to toNode
}

export interface Intersection {
	readonly id: string;
	readonly tileId: TileId;
	readonly nodeId: string;
	readonly shape: JunctionShape;
	readonly control: Control;
	readonly signalPhases: number;       // 0 without a signal
	readonly legs: readonly string[];    // edge ids
	readonly minAngleDeg: number;        // sharpest angle between two legs
	readonly channelization: readonly Channelization[];
}

export interface TurnRestriction {
	readonly id: string;
	readonly tileId: TileId;
	readonly nodeId: string;
	readonly fromEdge: string;
	readonly toEdge: string;
	readonly kind: RestrictionKind;
	readonly reason: string;
}

export interface UTurn {
	readonly id: string;
	readonly tileId: TileId;
	readonly nodeId: string;
	readonly kind: UTurnKind;
	readonly street: string;
	readonly storageM: number;           // waiting lane (needles) or 0
	readonly path: readonly string[];    // edges of the block loop, in driving order
	readonly radiusM?: number;           // turning place of a dead end: from its centre to the kerb
}

export interface Roundabout {
	readonly id: string;
	readonly tileId: TileId;
	readonly name: string;
	readonly shape: 'circular' | 'elongated';
	readonly center: Point;
	readonly ringRadiusM: readonly [number, number];      // half axes of the centre line of the ring
	readonly islandRadiusM: readonly [number, number];
	readonly island: 'planted' | 'mountable' | 'park';
	readonly ringEdges: readonly string[];                // anticlockwise (traffic on the right)
	readonly entries: readonly string[];                  // nodes
}

export interface Ramp {
	readonly id: string;
	readonly tileId: TileId;
	readonly edgeId: string;
	readonly kind: RampKind;
	readonly mainline: string;           // street id
	readonly nodeId: string;             // where the needle leaves or joins the main flow
	readonly angleDeg: number;
	readonly taperM: number;
}

export interface PedestrianCrossing {
	readonly id: string;
	readonly tileId: TileId;
	readonly edgeId: string;
	readonly nodeId: string | null;      // null: mid-block
	readonly x: number;
	readonly z: number;
	readonly offsetM: number;            // along the edge, from fromNode
	readonly widthM: number;             // of the stripes, along the road
	readonly signalized: boolean;
	readonly refuge: boolean;
}

export interface RoadAtlas {
	readonly schema: 'dirty-money/road-atlas@1';
	readonly units: { readonly distance: 'm'; readonly speed: 'km/h'; readonly axes: string };
	readonly grid: { readonly rows: 2; readonly cols: 3; readonly originX: number; readonly originZ: number; readonly tileWidth: number; readonly tileHeight: number };
	readonly defaults: { readonly uTurnAtNodes: 'prohibited_unless_listed'; readonly drivingSide: 'right' };
	readonly notes: readonly string[];
	readonly crossSections: readonly CrossSection[];
	readonly tiles: readonly Tile[];
	readonly nodes: readonly AtlasNode[];
	readonly edges: readonly Edge[];
	readonly intersections: readonly Intersection[];
	readonly turnRestrictions: readonly TurnRestriction[];
	readonly uTurns: readonly UTurn[];
	readonly roundabouts: readonly Roundabout[];
	readonly ramps: readonly Ramp[];
	readonly pedestrianCrossings: readonly PedestrianCrossing[];
}

export const GRID = { rows: 2, cols: 3, originX: -1420, originZ: -1133, tileWidth: 850, tileHeight: 1250 } as const;
export const OPPOSITE: Readonly<Record<Side, Side>> = { N: 'S', S: 'N', L: 'O', O: 'L' };
