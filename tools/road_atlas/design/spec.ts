// The language of the design: streets as centre lines with a section, plus the devices that are not a plain junction.
import type { CtbClass, Median, Point, RoadClass, ShoulderType } from '../types.ts';

export interface Section {
	readonly class: RoadClass;
	readonly ctbClass: CtbClass;
	readonly lanes: number;
	readonly widthM: number;
	readonly median: Median;
	readonly speedLimitKmh: number;
	readonly hasBusLane: boolean;
	readonly shoulderType: ShoulderType;
	readonly sidewalks: 'both' | 'none';
	readonly layer: 0 | 1;
	readonly radiusM: number;            // default radius of the bends
}

const section = (cls: RoadClass, ctbClass: CtbClass, lanes: number, widthM: number, speedLimitKmh: number, more: Partial<Section> = {}): Section => ({
	class: cls, ctbClass, lanes, widthM, speedLimitKmh, median: 'none', hasBusLane: false, shoulderType: 'curb_gutter', sidewalks: 'both', layer: 0, radiusM: 30, ...more,
});

// Speeds: CTB art. 61 (80 / 60 / 40 / 30); lower where the geometry asks for it, higher only on the undivided rural collectors.
export const SECTIONS = {
	// 2 x (2 x 3.3) + barrier 0.8 + 4 edge strips
	expressway: section('expressway', 'transito_rapido', 4, 16, 80, { median: 'jersey_barrier', shoulderType: 'paved_shoulder', sidewalks: 'none', radiusM: 120 }),
	viaduct: section('expressway', 'transito_rapido', 4, 12, 70, { median: 'jersey_barrier', shoulderType: 'none', sidewalks: 'none', layer: 1, radiusM: 120 }),
	// last metres of an expressway, already at the speed of the roundabout it ends in
	expressway_end: section('expressway', 'arterial', 4, 16, 50, { median: 'jersey_barrier', shoulderType: 'paved_shoulder', sidewalks: 'none', radiusM: 80 }),
	needle: section('expressway', 'transito_rapido', 1, 5.5, 50, { median: 'painted_gore', shoulderType: 'paved_shoulder', sidewalks: 'none', radiusM: 60 }),
	coastal: section('coastal_arterial', 'arterial', 4, 16, 60, { median: 'planted_median', radiusM: 90 }),
	// inland corridors with a median: the central axis (to the bridge) and the BRT avenue
	axis: section('coastal_arterial', 'arterial', 4, 16, 60, { median: 'planted_median', hasBusLane: true, shoulderType: 'bus_bay' }),
	brt: section('coastal_arterial', 'arterial', 4, 16, 60, { median: 'planted_median', hasBusLane: true, radiusM: 120 }),
	bridge: section('bridge_approach', 'arterial', 4, 12, 60, { median: 'jersey_barrier', shoulderType: 'none' }),
	binary3: section('binary_oneway', 'arterial', 3, 10, 50, { hasBusLane: true, shoulderType: 'bus_bay', radiusM: 45 }),
	binary2: section('binary_oneway', 'coletora', 2, 9, 40, { shoulderType: 'parking_lane', radiusM: 40 }),
	frontage: section('binary_oneway', 'coletora', 2, 8, 40, { shoulderType: 'curb_gutter', radiusM: 40 }),
	collector: section('collector', 'coletora', 2, 10, 40, { shoulderType: 'parking_lane', radiusM: 45 }),
	rural: section('collector', 'coletora', 2, 12, 60, { shoulderType: 'paved_shoulder', sidewalks: 'none', radiusM: 90 }),
	local1: section('local', 'local', 1, 7, 30, { shoulderType: 'parking_lane', radiusM: 14 }),
	local2: section('local', 'local', 2, 8, 30, { shoulderType: 'parking_lane', radiusM: 16 }),
	hill: section('local', 'local', 2, 7, 30, { shoulderType: 'none', sidewalks: 'none', radiusM: 12 }),
	ring: section('collector', 'coletora', 2, 9, 30, { shoulderType: 'curb_gutter', radiusM: 30 }),
} as const;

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
	readonly sidewalks?: 'both' | 'left' | 'right' | 'none';     // default: the one of the section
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
