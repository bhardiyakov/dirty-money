// The language of the design: streets as centre lines with a section, plus the devices that are not a plain junction.
import type { CrossSection, CtbClass, Median, Point, RoadClass, ShoulderType, Strip, StripKind } from '../types.ts';

export interface Section {
	readonly class: RoadClass;
	readonly ctbClass: CtbClass;
	readonly median: Median;
	readonly speedLimitKmh: number;
	readonly shoulderType: ShoulderType;
	readonly layer: 0 | 1;
	readonly radiusM: number;                    // default radius of the bends
	readonly profile: Omit<CrossSection, 'id'>;
}

// ---- strips of a cross-section
const strip = (kind: StripKind, widthM: number | null, flow: -1 | 0 | 1 = 0): Strip => ({ kind, widthM, flow });
const LANE = (w: number, flow: -1 | 1 = 1): Strip => strip('lane', w, flow);
const BUS = (w: number, flow: -1 | 1 = 1): Strip => strip('bus_lane', w, flow);
const WALK = (w: number): Strip => strip('sidewalk', w);
const EDGE = (w: number): Strip => strip('edge', w);                                // gutter and edge line
const PARK = (w: number): Strip => strip('parking', w);
const SHOULDER = (w: number): Strip => strip('shoulder', w);
const BAY = strip('bay', 2.3);                                                      // cut into the sidewalk between two corners: bus stop, boarding, loading
const PLANTED = strip('median', 3), CYCLE = strip('cycleway', 2.6);
const BARRIER = (w: number): Strip => strip('barrier', w);

const section = (cls: RoadClass, ctbClass: CtbClass, speedLimitKmh: number, label: string, left: readonly Strip[], carriageway: readonly Strip[], right: readonly Strip[], more: Partial<Omit<Section, 'profile'>> = {}): Section => ({
	class: cls, ctbClass, speedLimitKmh, median: 'none', shoulderType: 'curb_gutter', layer: 0, radiusM: 30, profile: { label, left, carriageway, right }, ...more,
});

const FAST = [SHOULDER(0.9), LANE(3.2, -1), LANE(3.2, -1), EDGE(0.3), BARRIER(0.8), EDGE(0.3), LANE(3.2), LANE(3.2), SHOULDER(0.9)];
const DECK = [EDGE(0.2), LANE(3, -1), LANE(3, -1), BARRIER(0.6), LANE(3), LANE(3), EDGE(0.2)];
const SHORE = [EDGE(0.3), LANE(3.1, -1), LANE(3.1, -1), PLANTED, LANE(3.1), LANE(3.1), EDGE(0.3)];

// Speeds: CTB art. 61 (80 / 60 / 40 / 30); lower where the geometry asks for it, higher only on the undivided rural collectors.
// The shore streets are drawn with the water on their left.
export const SECTIONS = {
	expressway: section('expressway', 'transito_rapido', 80, 'Via expressa com barreira rígida', [], FAST, [], { median: 'jersey_barrier', shoulderType: 'paved_shoulder', radiusM: 120 }),
	viaduct: section('expressway', 'transito_rapido', 70, 'Elevado', [], DECK, [], { median: 'jersey_barrier', shoulderType: 'none', layer: 1, radiusM: 120 }),
	// last metres of an expressway, already at the speed of the roundabout it ends in
	expressway_end: section('expressway', 'arterial', 50, 'Fim da via expressa, antes da rotatória', [], FAST, [], { median: 'jersey_barrier', shoulderType: 'paved_shoulder', radiusM: 80 }),
	needle: section('expressway', 'transito_rapido', 50, 'Agulha de entrada ou saída', [], [SHOULDER(0.9), LANE(3.7), SHOULDER(0.9)], [], { median: 'painted_gore', shoulderType: 'paved_shoulder', radiusM: 60 }),
	coastal: section('coastal_arterial', 'arterial', 60, 'Avenida da orla', [strip('sand', null), strip('promenade', 5.4), CYCLE], SHORE, [BAY, WALK(3.6)], { median: 'planted_median', shoulderType: 'bus_bay', radiusM: 90 }),
	lagoon: section('coastal_arterial', 'arterial', 60, 'Avenida da Lagoa', [strip('verge', null), strip('promenade', 3), CYCLE], SHORE, [BAY, WALK(3.6)], { median: 'planted_median', shoulderType: 'bus_bay', radiusM: 90 }),
	// inland corridors with a median: the central axis (to the bridge) and the BRT avenue
	axis: section('coastal_arterial', 'arterial', 60, 'Eixo central com faixa de ônibus à direita', [WALK(4), BAY], [EDGE(0.3), BUS(3.3, -1), LANE(2.9, -1), PLANTED, LANE(2.9), BUS(3.3), EDGE(0.3)], [BAY, WALK(4)], { median: 'planted_median', shoulderType: 'bus_bay' }),
	brt: section('coastal_arterial', 'arterial', 60, 'Corredor BRT junto ao canteiro', [WALK(3)], [EDGE(0.3), LANE(2.9, -1), BUS(3.3, -1), PLANTED, BUS(3.3), LANE(2.9), EDGE(0.3)], [WALK(3)], { median: 'planted_median', radiusM: 120 }),
	bridge: section('bridge_approach', 'arterial', 60, 'Ponte', [WALK(1.5)], DECK, [WALK(1.5)], { median: 'jersey_barrier', shoulderType: 'none' }),
	binary3: section('binary_oneway', 'arterial', 50, 'Binário de 3 faixas com faixa de ônibus', [WALK(3.5)], [EDGE(0.3), LANE(3.1), LANE(3.1), BUS(3.2), EDGE(0.3)], [BAY, WALK(3.5)], { shoulderType: 'bus_bay', radiusM: 45 }),
	binary2: section('binary_oneway', 'coletora', 40, 'Binário de 2 faixas com estacionamento', [WALK(3)], [EDGE(0.3), LANE(3.2), LANE(3.1), PARK(2.2), EDGE(0.2)], [WALK(3)], { shoulderType: 'parking_lane', radiusM: 40 }),
	frontage: section('binary_oneway', 'coletora', 40, 'Marginal ao lado do elevado', [WALK(2)], [EDGE(0.4), LANE(3.6), LANE(3.6), EDGE(0.4)], [WALK(3)], { radiusM: 40 }),
	frontage_wall: section('binary_oneway', 'coletora', 40, 'Marginal ao lado da pista expressa', [], [EDGE(0.4), LANE(3.6), LANE(3.6), EDGE(0.4)], [WALK(3)], { radiusM: 40 }),
	collector: section('collector', 'coletora', 40, 'Coletora com estacionamento', [WALK(3)], [PARK(2.1), LANE(2.9, -1), LANE(2.9), PARK(2.1)], [WALK(3)], { shoulderType: 'parking_lane', radiusM: 45 }),
	rural: section('collector', 'coletora', 60, 'Rodovia de pista simples', [], [SHOULDER(2.5), LANE(3.5, -1), LANE(3.5), SHOULDER(2.5)], [], { shoulderType: 'paved_shoulder', radiusM: 90 }),
	local1: section('local', 'local', 30, 'Rua local de mão única', [WALK(2.5)], [PARK(2.1), LANE(2.8), PARK(2.1)], [WALK(2.5)], { shoulderType: 'parking_lane', radiusM: 14 }),
	local2: section('local', 'local', 30, 'Rua local de mão dupla', [WALK(2.5)], [EDGE(0.2), LANE(2.8, -1), LANE(2.8), PARK(2.2)], [WALK(2.5)], { shoulderType: 'parking_lane', radiusM: 16 }),
	hill: section('local', 'local', 30, 'Rua de encosta', [], [EDGE(0.3), LANE(3.2, -1), LANE(3.2), EDGE(0.3)], [], { shoulderType: 'none', radiusM: 12 }),
	ring: section('collector', 'coletora', 30, 'Anel de rotatória', [WALK(3)], [EDGE(0.6), LANE(3.9), LANE(3.9), EDGE(0.6)], [WALK(3)]),
} as const;

const isWalk = (s: Strip): boolean => s.kind === 'sidewalk' || s.kind === 'promenade';
export const widthOf = (s: Section): number => Math.round(s.profile.carriageway.reduce((w, q) => w + (q.widthM ?? 0), 0) * 100) / 100;
export const lanesOf = (s: Section): number => s.profile.carriageway.filter((q) => q.flow !== 0).length;
export const hasBusLane = (s: Section): boolean => s.profile.carriageway.some((q) => q.kind === 'bus_lane');
export function sidewalksOf(s: Section): 'both' | 'left' | 'right' | 'none' {
	const l = s.profile.left.some(isWalk), r = s.profile.right.some(isWalk);
	return l && r ? 'both' : l ? 'left' : r ? 'right' : 'none';
}

export type SectionId = keyof typeof SECTIONS;
export type Flow = '>' | '<>';                                   // one way in the order of the points, or both ways

export interface StreetSpec {
	readonly id: string;
	readonly name: string;
	readonly section: SectionId;
	readonly flow: Flow;
	readonly points: readonly Point[];
	readonly radiusM?: number;
	readonly dead?: 'start' | 'end';                             // cul-de-sac with a turning head
	readonly loop?: boolean;                                     // closed line (elongated roundabouts)
	readonly speedLimitKmh?: number;
	readonly exact?: boolean;                                    // points of a curve already sampled: no fillets
}

export interface RoundaboutSpec {
	readonly id: string;
	readonly name: string;
	readonly at: Point;                                          // the legs end here; the compiler trims them at the ring
	readonly ringM: number;                                      // radius of the centre line of the ring
	readonly islandM: number;
	readonly island: 'planted' | 'mountable';
}

export interface OvalSpec { readonly street: string; readonly name: string; readonly center: Point; readonly half: Point }
export interface UTurnSpec { readonly street: string; readonly at: Point; readonly storageM: number }
export interface NeedleSpec { readonly street: string; readonly kind: 'deceleration' | 'acceleration'; readonly mainline: string }

export interface Design {
	readonly streets: readonly StreetSpec[];
	readonly roundabouts: readonly RoundaboutSpec[];
	readonly ovals: readonly OvalSpec[];
	readonly uTurns: readonly UTurnSpec[];
	readonly needles: readonly NeedleSpec[];
}

export const street = (id: string, name: string, sectionId: SectionId, flow: Flow, points: readonly Point[], more: Partial<StreetSpec> = {}): StreetSpec => ({ id, name, section: sectionId, flow, points, ...more });
