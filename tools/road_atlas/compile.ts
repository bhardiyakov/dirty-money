// Turns the design (streets as centre lines) into the atlas graph: junctions, tiles, sockets, controls, ramps, returns and crossings.
import { bendAround, crossingsOf, dist, fillet, lengthOf, nearestOn, placeAt, round2, slice, turnDeg } from './geometry.ts';
import { hasBusLane, lanesOf, SECTIONS, sidewalksOf, widthOf, type Design, type RoundaboutSpec, type Section, type SectionId, type StreetSpec } from './design/spec.ts';
import {
	GRID, OPPOSITE, type AtlasNode, type Bounds, type Channelization, type Control, type CrossSection, type Direction, type Edge, type Intersection, type JunctionShape, type NodeKind,
	type PedestrianCrossing, type Point, type Ramp, type RestrictionKind, type RoadAtlas, type Roundabout, type Side, type Socket, type Tile, type TileId, type TurnRestriction, type UTurn,
} from './types.ts';

const TURNING_RADIUS = 7.5;                     // dead end: a car (turning circle of 11 to 12 m) comes round in one go
const SNAP = 30, LEAD = 8, SHARP = 50, JOIN = 1.2, ARTERIAL = new Set(['coastal_arterial', 'bridge_approach']);
const ROLES: Readonly<Record<TileId, string>> = {
	tile_0_0: 'Serra, aeroporto (lado norte) e autódromo: rodovias de pista simples e estradas de encosta',
	tile_0_1: 'Zona Norte entre o morro e a Beira-Mar: binários leste-oeste e norte-sul, cabeceira da Ponte Norte',
	tile_0_2: 'Canal e norte da ilha: orla, binário da Estrada do Almirante e praça da Ponte Norte',
	tile_1_0: 'Subúrbios do oeste: avenida do BRT, parques ovais como rotatórias alongadas e ruas sem saída',
	tile_1_1: 'Centro, Zona Sul e Lagoa: eixo central, binário da orla, Elevado e Via Expressa da Lagoa',
	tile_1_2: 'Canal e sul da ilha: pontes do Centro e do Sul, orla e ruas locais',
};

interface Line { readonly id: string; readonly spec: StreetSpec; readonly sec: Section; pts: Point[]; readonly loop: boolean; readonly ringOf: string | null; readonly fixed: { start: boolean; end: boolean } }
interface Cut { readonly s: number; readonly x: number; readonly z: number; readonly border: Side | null; readonly uTurn: number }
interface RawNode { x: number; z: number; border: boolean; uTurn: number; id: string; tile: TileId }
interface Leg { readonly edge: Edge; readonly out: boolean; readonly ux: number; readonly uz: number; readonly canLeave: boolean; readonly canArrive: boolean }

export interface CompileReport { readonly atlas: RoadAtlas; readonly problems: readonly string[] }

export const tileBounds = (row: number, col: number): Bounds => {
	const minX = GRID.originX + col * GRID.tileWidth, maxZ = GRID.originZ + (GRID.rows - row) * GRID.tileHeight;
	return { minX, minZ: maxZ - GRID.tileHeight, maxX: minX + GRID.tileWidth, maxZ };
};

function tileAt(x: number, z: number): TileId {
	const col = Math.max(0, Math.min(2, Math.floor((x - GRID.originX) / GRID.tileWidth))), south = Math.floor((z - GRID.originZ) / GRID.tileHeight) < 1;
	return `tile_${south ? 1 : 0}_${col}` as TileId;
}

// ---- lines ------------------------------------------------------------------------------------------------------------------------

function toLine(spec: StreetSpec): Line {
	const sec: Section = SECTIONS[spec.section], radius = spec.radiusM ?? sec.radiusM;
	let pts: Point[];
	if (spec.loop) {
		const P = spec.points, a = P[P.length - 1], b = P[0], mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
		pts = fillet([mid, ...P, mid], radius);
	} else pts = fillet(spec.points, radius);
	return { id: spec.id, spec, sec, pts, loop: !!spec.loop, ringOf: null, fixed: { start: spec.dead === 'start', end: spec.dead === 'end' } };
}

function ringLine(r: RoundaboutSpec): Line {
	const pts: Point[] = [], n = 48;
	for (let k = 0; k <= n; k++) { const t = (k + 0.37) / n * 2 * Math.PI; pts.push([r.at[0] + Math.cos(t) * r.ringM, r.at[1] + Math.sin(t) * r.ringM]); }
	const spec: StreetSpec = { id: r.id, name: r.name, section: 'ring', flow: '>', points: pts, loop: true, exact: true };
	return { id: r.id, spec, sec: SECTIONS.ring, pts, loop: true, ringOf: r.id, fixed: { start: true, end: true } };
}

// A street that ends at the centre of a roundabout stops at the ring.
function trimAtRings(lines: readonly Line[], rings: readonly RoundaboutSpec[]): void {
	for (const l of lines) for (const r of rings) for (const end of ['start', 'end'] as const) {
		const P = l.pts, tip = end === 'start' ? P[0] : P[P.length - 1];
		if (l.loop || dist(tip, r.at) > 2) continue;
		const L = lengthOf(P), step = 0.25;
		let s = 0;
		while (s < L && dist([placeAt(P, end === 'start' ? s : L - s).x, placeAt(P, end === 'start' ? s : L - s).z], r.at) < r.ringM) s += step;
		const q = placeAt(P, end === 'start' ? s : L - s), d = dist([q.x, q.z], r.at), on: Point = [r.at[0] + (q.x - r.at[0]) / d * r.ringM, r.at[1] + (q.z - r.at[1]) / d * r.ringM];
		l.pts = end === 'start' ? [on, ...slice(P, s + 0.5, L).slice(0)] : [...slice(P, 0, L - s - 0.5), on];
		l.fixed[end] = true;
	}
}

// Where a street meets the line `on` when its last metres go straight on: null when that is not close to `foot`, the nearest point of the
// line, or when the two would meet at a sharp angle.
function meeting(P: readonly Point[], end: 'start' | 'end', on: readonly Point[], foot: Point): Point | null {
	const L = lengthOf(P), lead = Math.min(LEAD, L / 3), a = placeAt(P, end === 'start' ? lead : L - lead), tip = end === 'start' ? P[0] : P[P.length - 1];
	const from: Point = [a.x, a.z], d = dist(from, tip) || 1, reach = (d + SNAP) / d, to: Point = [a.x + (tip[0] - a.x) * reach, a.z + (tip[1] - a.z) * reach];
	const square = (sb: number): boolean => { const o = placeAt(on, sb), t = Math.abs(turnDeg(to[0] - from[0], to[1] - from[1], o.ux, o.uz)); return t > SHARP && t < 180 - SHARP; };
	const hits = crossingsOf([from, to], on).filter((h) => dist([h.x, h.z], foot) < 12 && square(h.sb)).sort((p, q) => p.sa - q.sa);
	return hits.length ? [hits[0].x, hits[0].z] : null;
}

// Every other end is moved to the nearest street: a T, a joint, or a problem. The last metres are one straight piece: no bend right at the
// junction.
function snapEnds(lines: readonly Line[], problems: string[]): void {
	for (let pass = 0; pass < 2; pass++) for (const l of lines) for (const end of ['start', 'end'] as const) {
		if (l.loop || l.fixed[end]) continue;
		const P = l.pts, tip = end === 'start' ? P[0] : P[P.length - 1];
		let best: { d: number; x: number; z: number; on: Line | null } = { d: SNAP, x: 0, z: 0, on: null };
		for (const o of lines) {
			if (o === l) continue;
			const tips: Point[] = o.loop ? [] : [o.pts[0], o.pts[o.pts.length - 1]];
			const joint = tips.find((t) => dist(t, tip) < 3);
			if (joint) { const d = dist(joint, tip) * 0.2; if (d < best.d) best = { d, x: joint[0], z: joint[1], on: null }; continue; }
			if (o.sec.layer !== l.sec.layer || l.sec.layer === 1) continue;             // a viaduct only joins at its feet
			const f = nearestOn(o.pts, tip);
			if (f.d < best.d) best = { d: f.d, x: f.x, z: f.z, on: o };
		}
		if (best.d >= SNAP) { if (pass) problems.push(`${l.id}: the ${end} (${tip.map(Math.round)}) meets no street`); continue; }
		const foot: Point = [best.x, best.z], hit = (best.on && meeting(P, end, best.on.pts, foot)) ?? foot, L = lengthOf(P), f = nearestOn(P, hit), lead = Math.min(LEAD, L / 3);
		const body = end === 'start' ? slice(P, Math.min(L - 2, f.s + lead), L) : slice(P, 0, Math.max(2, f.s - lead));
		l.pts = end === 'start' ? [hit, ...body] : [...body, hit];
	}
}

// ---- cuts -------------------------------------------------------------------------------------------------------------------------

const box = (P: readonly Point[]): Bounds => ({ minX: Math.min(...P.map((p) => p[0])), maxX: Math.max(...P.map((p) => p[0])), minZ: Math.min(...P.map((p) => p[1])), maxZ: Math.max(...P.map((p) => p[1])) });

function findCuts(lines: readonly Line[], design: Design, problems: string[]): Map<Line, Cut[]> {
	const cuts = new Map<Line, Cut[]>(lines.map((l) => [l, []])), boxes = new Map(lines.map((l) => [l, box(l.pts)]));
	const add = (l: Line, s: number, x: number, z: number, border: Side | null = null, uTurn = 0): void => { (cuts.get(l) as Cut[]).push({ s, x, z, border, uTurn }); };
	const tipsOf = (l: Line): { p: Point; s: number }[] => (l.loop ? [] : [{ p: l.pts[0], s: 0 }, { p: l.pts[l.pts.length - 1], s: lengthOf(l.pts) }]);
	for (const l of lines) for (const t of tipsOf(l)) add(l, t.s, t.p[0], t.p[1]);
	for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
		const a = lines[i], b = lines[j], A = boxes.get(a) as Bounds, B = boxes.get(b) as Bounds;
		if (A.minX > B.maxX + 2 || B.minX > A.maxX + 2 || A.minZ > B.maxZ + 2 || B.minZ > A.maxZ + 2) continue;
		const hits: { sa: number; sb: number; x: number; z: number }[] = [];
		for (const t of tipsOf(a)) for (const u of tipsOf(b)) if (dist(t.p, u.p) < JOIN) hits.push({ sa: t.s, sb: u.s, x: t.p[0], z: t.p[1] });
		if (a.sec.layer === b.sec.layer) {
			for (const t of tipsOf(a)) { const f = nearestOn(b.pts, t.p); if (f.d < JOIN) hits.push({ sa: t.s, sb: f.s, x: t.p[0], z: t.p[1] }); }
			for (const t of tipsOf(b)) { const f = nearestOn(a.pts, t.p); if (f.d < JOIN) hits.push({ sa: f.s, sb: t.s, x: t.p[0], z: t.p[1] }); }
			hits.push(...crossingsOf(a.pts, b.pts));
		}
		const kept: typeof hits = [];
		for (const h of hits) if (!kept.some((k) => dist([k.x, k.z], [h.x, h.z]) < 3)) { kept.push(h); add(a, h.sa, h.x, h.z); add(b, h.sb, h.x, h.z); }
	}
	// tile borders
	const B1 = GRID.originX + GRID.tileWidth, B2 = B1 + GRID.tileWidth, BZ = GRID.originZ + GRID.tileHeight, far = 5000;
	const borders: { side: Side; line: Point[] }[] = [
		{ side: 'L', line: [[B1, -far], [B1, far]] }, { side: 'L', line: [[B2, -far], [B2, far]] }, { side: 'N', line: [[-far, BZ], [far, BZ]] },
	];
	for (const l of lines) for (const b of borders) for (const c of crossingsOf(l.pts, b.line)) add(l, c.sa, c.x, c.z, b.side);
	design.uTurns.forEach((u, k) => {
		const l = lines.find((q) => q.id === u.street);
		if (!l) { problems.push(`return on an unknown street ${u.street}`); return; }
		const f = nearestOn(l.pts, u.at);
		add(l, f.s, f.x, f.z, null, k + 1);
	});
	return cuts;
}

// ---- graph ------------------------------------------------------------------------------------------------------------------------

export function compile(design: Design): CompileReport {
	const problems: string[] = [], ids = new Set<string>();
	for (const s of design.streets) { if (ids.has(s.id)) problems.push(`duplicate street id ${s.id}`); ids.add(s.id); }
	const lines = design.streets.map(toLine);
	trimAtRings(lines, design.roundabouts);
	lines.push(...design.roundabouts.map(ringLine));
	snapEnds(lines, problems);
	const cuts = findCuts(lines, design, problems);

	const raw: RawNode[] = [];
	const nodeAt = (x: number, z: number, tile: TileId, border: boolean, uTurn: number): RawNode => {
		let n = raw.find((q) => q.tile === tile && Math.hypot(q.x - x, q.z - z) < JOIN);
		if (!n) { n = { x: round2(x), z: round2(z), border, uTurn, id: '', tile }; raw.push(n); }
		if (uTurn) n.uTurn = uTurn;
		return n;
	};
	interface RawEdge { line: Line; a: RawNode; b: RawNode; pts: Point[]; tile: TileId }
	const pieces: RawEdge[] = [];
	for (const l of lines) {
		const P = l.pts, L = lengthOf(P), list = (cuts.get(l) as Cut[]).slice().sort((p, q) => p.s - q.s).filter((c, i, all) => i === 0 || c.s - all[i - 1].s > 0.6 || c.border !== null);
		if (l.loop && !list.length) { problems.push(`${l.id}: closed street without junctions`); continue; }
		const spans: { a: Cut; b: Cut; pts: Point[] }[] = [];
		for (let i = 0; i + 1 < list.length; i++) spans.push({ a: list[i], b: list[i + 1], pts: slice(P, list[i].s, list[i + 1].s) });
		if (l.loop) {
			const last = list[list.length - 1], first = list[0];
			spans.push({ a: last, b: first, pts: [...slice(P, last.s, L), ...slice(P, 0, first.s).slice(1)] });
		}
		for (const s of spans) {
			if (lengthOf(s.pts) < 1) continue;
			const m = placeAt(s.pts, lengthOf(s.pts) / 2), tile = tileAt(m.x, m.z);
			const a = nodeAt(s.a.x, s.a.z, tile, s.a.border !== null, s.a.uTurn), b = nodeAt(s.b.x, s.b.z, tile, s.b.border !== null, s.b.uTurn);
			const pts: Point[] = [[a.x, a.z], ...s.pts.slice(1, -1).map((p): Point => [round2(p[0]), round2(p[1])]), [b.x, b.z]];
			pieces.push({ line: l, a, b, pts, tile });
		}
	}
	// ids: per tile, from the north-west
	const order = raw.slice().sort((p, q) => (p.tile < q.tile ? -1 : p.tile > q.tile ? 1 : q.z - p.z || p.x - q.x)), count = new Map<TileId, number>();
	for (const n of order) { const k = (count.get(n.tile) ?? 0) + 1; count.set(n.tile, k); n.id = `n${n.tile.slice(5).replace('_', '')}_${String(k).padStart(3, '0')}`; }
	const seq = new Map<string, number>();
	const edges: Edge[] = pieces.map((p): Edge => {
		const k = (seq.get(p.line.id) ?? 0) + 1, { spec, sec } = p.line; seq.set(p.line.id, k);
		return {
			id: `${p.line.id}.${k}`, tileId: p.tile, street: p.line.id, name: spec.name, class: sec.class, ctbClass: sec.ctbClass, profile: spec.section, oneWay: spec.flow === '>', lanes: lanesOf(sec),
			speedLimitKmh: spec.speedLimitKmh ?? sec.speedLimitKmh, hasBusLane: hasBusLane(sec), shoulderType: sec.shoulderType, fromNode: p.a.id, toNode: p.b.id, median: sec.median,
			widthM: widthOf(sec), sidewalks: sidewalksOf(sec), layer: sec.layer, lengthM: round2(lengthOf(p.pts)), points: p.pts,
		};
	});
	return assemble(design, lines, order, edges, problems);
}

const legsOf = (id: string, edges: readonly Edge[]): Leg[] => {
	const out: Leg[] = [];
	for (const e of edges) {
		if (e.fromNode === id) { const p = placeAt(e.points, Math.min(9, e.lengthM * 0.4)), o = e.points[0], l = Math.hypot(p.x - o[0], p.z - o[1]) || 1; out.push({ edge: e, out: true, ux: (p.x - o[0]) / l, uz: (p.z - o[1]) / l, canLeave: true, canArrive: !e.oneWay }); }
		if (e.toNode === id) { const q = e.points[e.points.length - 1], p = placeAt(e.points, e.lengthM - Math.min(9, e.lengthM * 0.4)), l = Math.hypot(p.x - q[0], p.z - q[1]) || 1; out.push({ edge: e, out: false, ux: (p.x - q[0]) / l, uz: (p.z - q[1]) / l, canLeave: !e.oneWay, canArrive: true }); }
	}
	return out;
};
const between = (a: Leg, b: Leg): number => Math.abs(turnDeg(a.ux, a.uz, b.ux, b.uz));
const isNeedle = (e: Edge): boolean => e.median === 'painted_gore';
const isDual = (e: Edge): boolean => ARTERIAL.has(e.class);
const structural = (e: Edge): boolean => isDual(e) || (e.class === 'binary_oneway' && e.lanes >= 3);

interface Junction { readonly node: AtlasNode; readonly legs: Leg[]; readonly shape: JunctionShape; readonly closedMedian: boolean; readonly minAngle: number }

function classify(n: RawNode, legs: Leg[], ringNodes: ReadonlySet<string>, dead: boolean, problems: string[]): Junction {
	let kind: NodeKind = 'junction', control: Control = 'none', shape: JunctionShape = 'T', closed = false, minAngle = 180;
	for (let i = 0; i < legs.length; i++) for (let j = i + 1; j < legs.length; j++) minAngle = Math.min(minAngle, between(legs[i], legs[j]));
	const needle = legs.some((l) => isNeedle(l.edge)), on = legs.length;
	if (n.border) kind = 'socket';
	else if (on === 1) { kind = dead ? 'dead_end' : 'junction'; if (!dead) problems.push(`${legs[0].edge.id}: loose end at ${n.x},${n.z}`); }
	else if (n.uTurn && on === 2) kind = 'u_turn';
	else if (on === 2) kind = 'transition';
	else if (ringNodes.has(n.id)) { kind = 'roundabout'; control = 'roundabout'; shape = 'roundabout_entry'; }
	else if (needle && !legs.some((l) => !isNeedle(l.edge) && isDual(l.edge))) {
		const leaves = legs.some((l) => isNeedle(l.edge) && l.canLeave);
		kind = leaves ? 'diverge' : 'merge'; control = kind; shape = kind;
	} else {
		if (on > 4) problems.push(`${on} legs at ${n.x},${n.z}: ${legs.map((l) => l.edge.id)}`);
		const through = legs.some((a, i) => legs.some((b, j) => j > i && between(a, b) > 155));
		shape = on === 4 ? 'X' : through && minAngle > 52 ? 'T' : 'Y';
		const dual = legs.filter((l) => isDual(l.edge)), side = legs.filter((l) => !isDual(l.edge)), minor = side.every((l) => l.edge.class === 'local');
		const strong = legs.filter((l) => structural(l.edge)).length, mid = new Set(legs.filter((l) => l.edge.class !== 'local').map((l) => l.edge.street)).size;
		if (legs.some((l) => l.edge.class === 'bridge_approach')) kind = 'bridge_head';
		if (dual.length >= 2 && side.length === 1 && minor) { control = 'yield'; closed = true; }
		else if ((strong > 0 && mid > 1) || (on === 4 && mid > 1) || (on === 4 && strong > 0)) control = 'signal';
		else control = 'stop';
	}
	return { node: { id: n.id, tileId: n.tile, x: n.x, z: n.z, kind, control }, legs, shape, closedMedian: closed, minAngle: Math.round(minAngle) };
}

function assemble(design: Design, lines: readonly Line[], order: readonly RawNode[], edges: readonly Edge[], problems: string[]): CompileReport {
	const deadTips = lines.filter((l) => l.spec.dead).map((l) => (l.spec.dead === 'end' ? l.pts[l.pts.length - 1] : l.pts[0]));
	const ovalIds = new Set(design.ovals.map((o) => o.street)), ringIds = new Set([...design.roundabouts.map((r) => r.id), ...ovalIds]);
	const ringNodes = new Set(edges.filter((e) => ringIds.has(e.street)).flatMap((e) => [e.fromNode, e.toNode]));
	const byNode = new Map(order.map((n) => [n.id, legsOf(n.id, edges)]));
	const J = order.map((n) => classify(n, byNode.get(n.id) as Leg[], ringNodes, deadTips.some((t) => dist(t, [n.x, n.z]) < 1.5), problems));
	const nodes = J.map((j) => j.node), nodeById = new Map(nodes.map((n) => [n.id, n]));

	const turnRestrictions = restrictions(J);
	const intersections = J.filter((j) => j.legs.length > 2 && j.node.kind !== 'socket').map((j, i): Intersection => ({
		id: `x${String(i + 1).padStart(3, '0')}`, tileId: j.node.tileId, nodeId: j.node.id, shape: j.shape, control: j.node.control, signalPhases: phases(j),
		legs: j.legs.map((l) => l.edge.id), minAngleDeg: j.minAngle, channelization: channels(j),
	}));
	const roundabouts = rings(design, edges, ringNodes);
	const ramps = needles(design, edges, nodeById, byNode, problems);
	const uTurns = returns(design, order, J, edges, roundabouts, byNode, turnRestrictions);
	const pedestrianCrossings = crossings(J, edges);
	const tiles = makeTiles(edges, nodeById);
	const atlas: RoadAtlas = {
		schema: 'dirty-money/road-atlas@1',
		units: { distance: 'm', speed: 'km/h', axes: 'x = leste, z = norte; 1 m = 1 unidade do jogo' },
		grid: { ...GRID },
		defaults: { uTurnAtNodes: 'prohibited_unless_listed', drivingSide: 'right' },
		notes: [
			'coastal_arterial também recebe o eixo central e o corredor do BRT: o enum do contrato não tem arterial interna, e ctbClass guarda a classe do CTB.',
			'Estradas de terra e trilhas (CTB, Anexo I: ESTRADA = via rural não pavimentada) ficam fora do atlas; onde uma via pavimentada continua em terra o nó é dead_end.',
			'Os últimos metros de cada via expressa, antes da rotatória, têm ctbClass arterial e 50 km/h: a definição de trânsito rápido não admite interseção em nível.',
		],
		crossSections: sectionsOf(edges), tiles, nodes, edges, intersections, turnRestrictions, uTurns, roundabouts, ramps, pedestrianCrossings,
	};
	return { atlas, problems };
}

function sectionsOf(edges: readonly Edge[]): CrossSection[] {
	const used = new Set(edges.map((e) => e.profile));
	return (Object.keys(SECTIONS) as SectionId[]).filter((id) => used.has(id)).map((id) => ({ id, ...SECTIONS[id].profile }));
}

function phases(j: Junction): number {
	if (j.node.control !== 'signal') return 0;
	const twoWay = new Set(j.legs.filter((l) => !l.edge.oneWay).map((l) => l.edge.street)).size;
	return twoWay >= 2 && j.shape !== 'X' ? 3 : 2;                          // X: left turns are banned, two stages are enough
}

function channels(j: Junction): Channelization[] {
	const out: Channelization[] = [];
	if (j.node.kind === 'roundabout') out.push('splitter_island');
	if (j.node.kind === 'merge' || j.node.kind === 'diverge') out.push('painted_gore');
	if (j.closedMedian) out.push('closed_median');
	else if (j.legs.some((l) => isDual(l.edge)) && j.node.kind !== 'roundabout') out.push('median_opening', 'refuge_island');
	if (j.shape === 'Y' && !out.includes('painted_gore')) out.push('painted_gore');
	if (!out.length && j.legs.some((l) => l.edge.class === 'local')) out.push('curb_extension');
	return out;
}

// ---- movements --------------------------------------------------------------------------------------------------------------------

function restrictions(J: readonly Junction[]): TurnRestriction[] {
	const out: TurnRestriction[] = [];
	for (const j of J) {
		if (j.legs.length < 3 || j.node.kind === 'roundabout' || j.node.kind === 'socket') continue;
		for (const a of j.legs) for (const b of j.legs) {
			if (a === b || !a.canArrive || !b.canLeave) continue;
			const turn = turnDeg(-a.ux, -a.uz, b.ux, b.uz), left = turn > 20;
			let kind: RestrictionKind | null = null, reason = '';
			if (j.shape === 'merge' || j.shape === 'diverge') { if (Math.abs(turn) > 60) { kind = left ? 'no_left_turn' : 'no_right_turn'; reason = 'defensa entre as pistas: só o movimento da agulha, no sentido do fluxo'; } }
			else if (j.closedMedian && left) { kind = 'no_left_turn'; reason = 'canteiro central fechado: entra e sai pela direita; use o retorno'; }
			else if (j.shape === 'X' && left && isDual(a.edge)) { kind = 'no_left_turn'; reason = 'conversão à esquerda proibida na avenida: use a alça de quadra ou o retorno'; }
			else if (Math.abs(turn) > 142) { kind = left ? 'no_left_turn' : 'no_right_turn'; reason = 'conversão fechada, sem raio de giro'; }
			if (kind) out.push({ id: `r${String(out.length + 1).padStart(3, '0')}`, tileId: j.node.tileId, nodeId: j.node.id, fromEdge: a.edge.id, toEdge: b.edge.id, kind, reason });
		}
	}
	return out;
}

function rings(design: Design, edges: readonly Edge[], ringNodes: ReadonlySet<string>): Roundabout[] {
	const make = (street: string): { ringEdges: string[]; entries: string[]; tileId: TileId } => {
		const E = edges.filter((e) => e.street === street);
		return { ringEdges: E.map((e) => e.id), entries: E.map((e) => e.fromNode).filter((n) => ringNodes.has(n)), tileId: E[0].tileId };
	};
	const round = design.roundabouts.map((r): Roundabout => ({ id: r.id, name: r.name, shape: 'circular', center: r.at, ringRadiusM: [r.ringM, r.ringM], islandRadiusM: [r.islandM, r.islandM], island: r.island, ...make(r.id) }));
	const long = design.ovals.map((o): Roundabout => ({ id: o.street, name: o.name, shape: 'elongated', center: o.center, ringRadiusM: [o.half[0], o.half[1]], islandRadiusM: [o.half[0] - 4.5, o.half[1] - 4.5], island: 'park', ...make(o.street) }));
	return [...round, ...long];
}

function needles(design: Design, edges: readonly Edge[], nodes: ReadonlyMap<string, AtlasNode>, byNode: ReadonlyMap<string, Leg[]>, problems: string[]): Ramp[] {
	return design.needles.map((n, i): Ramp => {
		const own = edges.filter((e) => e.street === n.street), main = new Set([n.mainline]);
		const touch = own.flatMap((e) => [e.fromNode, e.toNode]).find((id) => (byNode.get(id) as Leg[]).some((l) => main.has(l.edge.street)));
		const edge = own.find((e) => e.fromNode === touch || e.toNode === touch) ?? own[0];
		if (!touch) problems.push(`needle ${n.street} does not touch ${n.mainline}`);
		const legs = byNode.get(touch ?? edge.fromNode) as Leg[], me = legs.find((l) => l.edge === edge), angle = me ? Math.min(...legs.filter((l) => l !== me && !isNeedle(l.edge)).map((l) => between(l, me)), 90) : 90;
		return { id: `ramp${String(i + 1).padStart(2, '0')}`, tileId: (nodes.get(touch ?? edge.fromNode) as AtlasNode).tileId, edgeId: edge.id, kind: n.kind, mainline: n.mainline, nodeId: touch ?? edge.fromNode, angleDeg: Math.round(angle), taperM: round2(own.reduce((s, e) => s + e.lengthM, 0)) };
	});
}

// ---- returns ----------------------------------------------------------------------------------------------------------------------

function returns(design: Design, order: readonly RawNode[], J: readonly Junction[], edges: readonly Edge[], rounds: readonly Roundabout[], byNode: ReadonlyMap<string, Leg[]>, banned: readonly TurnRestriction[]): UTurn[] {
	const out: UTurn[] = [], add = (u: Omit<UTurn, 'id'>): void => { out.push({ id: `u${String(out.length + 1).padStart(2, '0')}`, ...u }); };
	for (const n of order) if (n.uTurn && !n.border) { const u = design.uTurns[n.uTurn - 1]; add({ tileId: n.tile, nodeId: n.id, kind: 'median_needle', street: u.street, storageM: u.storageM, path: [] }); }
	for (const r of rounds) add({ tileId: r.tileId, nodeId: r.entries[0], kind: 'roundabout', street: r.id, storageM: 0, path: [...r.ringEdges] });
	for (const j of J) if (j.node.kind === 'dead_end') add({ tileId: j.node.tileId, nodeId: j.node.id, kind: 'cul_de_sac', street: j.legs[0].edge.street, storageM: 0, path: [], radiusM: TURNING_RADIUS });
	// one-way streets: the shortest loop around the block that comes back in the opposite direction
	const no = new Set(banned.map((b) => `${b.fromEdge}>${b.toEdge}`)), heading = (e: Edge): Point => { const a = e.points[0], b = e.points[e.points.length - 1], l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
	const pairs = edges.filter((e) => e.class === 'binary_oneway' && e.lengthM > 30), streets = new Set(pairs.map((e) => e.street));
	for (const st of streets) {
		let best: { path: Edge[]; len: number } | null = null;
		for (const e of pairs) {
			if (e.street !== st) continue;
			const h = heading(e), seen = new Set<string>([e.id]), queue: { e: Edge; dir: 1 | -1; path: Edge[]; len: number }[] = [{ e, dir: 1, path: [e], len: 0 }];
			while (queue.length) {
				queue.sort((p, q) => p.len - q.len);
				const c = queue.shift() as { e: Edge; dir: 1 | -1; path: Edge[]; len: number };
				if (c.len > (best ? best.len : 620)) break;
				const g = heading(c.e);
				if (c.path.length > 2 && c.e.street !== st && (g[0] * h[0] + g[1] * h[1]) * c.dir < -0.8 && c.e.class !== 'local' && c.e.tileId === e.tileId) { best = { path: c.path, len: c.len }; break; }
				const at = c.dir === 1 ? c.e.toNode : c.e.fromNode;
				for (const l of byNode.get(at) as Leg[]) {
					if (l.edge === c.e || !l.canLeave || seen.has(l.edge.id) || isNeedle(l.edge) || no.has(`${c.e.id}>${l.edge.id}`)) continue;
					seen.add(l.edge.id); queue.push({ e: l.edge, dir: l.out ? 1 : -1, path: [...c.path, l.edge], len: c.len + l.edge.lengthM });
				}
			}
		}
		if (best) add({ tileId: best.path[0].tileId, nodeId: best.path[0].toNode, kind: 'block_loop', street: st, storageM: 0, path: best.path.map((e) => e.id) });
	}
	return out;
}

// ---- crossings on foot ------------------------------------------------------------------------------------------------------------

// Where the kerb of the crossed streets ends, along the leg (distance from the node).
function mouth(leg: Leg, legs: readonly Leg[]): number {
	let d = 0;
	for (const o of legs) {
		if (o === leg) continue;
		const a = between(leg, o) / 180 * Math.PI, s = Math.sin(a);
		if (s < 0.35) continue;
		d = Math.max(d, (o.edge.widthM / 2 + leg.edge.widthM / 2 * Math.abs(Math.cos(a))) / s);
	}
	return d;
}

function crossings(J: readonly Junction[], edges: readonly Edge[]): PedestrianCrossing[] {
	const out: PedestrianCrossing[] = [], BX = [GRID.originX + GRID.tileWidth, GRID.originX + 2 * GRID.tileWidth], BZ = GRID.originZ + GRID.tileHeight;
	const clearOfBorder = (x: number, z: number): boolean => Math.abs(z - BZ) >= 12 && BX.every((b) => Math.abs(x - b) >= 12);
	const fits = (e: Edge, s: number): boolean => e.sidewalks === 'both' && e.layer === 0 && !isNeedle(e) && e.class !== 'expressway' && e.class !== 'bridge_approach' && bendAround(e.points, s, 9) <= 12;
	const put = (e: Edge, s: number, node: string | null, signalized: boolean): void => {
		const p = placeAt(e.points, s);
		if (!fits(e, s) || !clearOfBorder(p.x, p.z)) return;
		out.push({ id: `f${String(out.length + 1).padStart(3, '0')}`, tileId: e.tileId, edgeId: e.id, nodeId: node, x: round2(p.x), z: round2(p.z), offsetM: round2(s), widthM: structural(e) ? 4 : 3, signalized, refuge: isDual(e) });
	};
	for (const j of J) {
		const { control } = j.node, ring = j.node.kind === 'roundabout';
		if (control !== 'signal' && !ring && !(control === 'stop' && j.legs.every((l) => l.edge.class !== 'local'))) continue;
		for (const l of j.legs) {
			if (ring && l.edge.class === 'collector' && l.edge.speedLimitKmh === 30) continue;                     // never on the ring
			const d = mouth(l, j.legs) + (ring ? 7 : 3.4), e = l.edge;
			if (d + 10 > e.lengthM / 2 && d + 24 > e.lengthM) continue;
			put(e, l.out ? d : e.lengthM - d, j.node.id, control === 'signal');
		}
	}
	// mid-block, with a signal, where a wide street would run too long without one (CTB art. 69: up to 50 m of detour)
	for (const e of edges) if (structural(e) && e.lengthM > 120 && !out.some((c) => c.edgeId === e.id && Math.abs(c.offsetM - e.lengthM / 2) < 55)) put(e, e.lengthM / 2, null, true);
	return out;
}

// ---- tiles ------------------------------------------------------------------------------------------------------------------------

function makeTiles(edges: readonly Edge[], nodes: ReadonlyMap<string, AtlasNode>): Tile[] {
	interface Draft { tile: TileId; side: Side; at: number; edge: Edge; node: string; direction: Direction }
	const drafts: Draft[] = [];
	for (const e of edges) for (const [id, starts] of [[e.fromNode, true], [e.toNode, false]] as const) {
		const n = nodes.get(id) as AtlasNode;
		if (n.kind !== 'socket') continue;
		const row = Number(e.tileId[5]), col = Number(e.tileId[7]), b = tileBounds(row, col), near = (v: number, w: number): boolean => Math.abs(v - w) < 0.6;
		const side: Side = near(n.x, b.minX) ? 'O' : near(n.x, b.maxX) ? 'L' : near(n.z, b.maxZ) ? 'N' : 'S';
		drafts.push({ tile: e.tileId, side, at: side === 'N' || side === 'S' ? n.x : n.z, edge: e, node: id, direction: !e.oneWay ? 'BIDIRECTIONAL' : starts ? 'IN' : 'OUT' });
	}
	const nameOf = new Map<Draft, string>();
	const group = (tile: TileId, side: Side): Draft[] => drafts.filter((d) => d.tile === tile && d.side === side).sort((p, q) => p.at - q.at);
	const all: { tile: TileId; row: number; col: number }[] = [];
	for (let row = 0; row < GRID.rows; row++) for (let col = 0; col < GRID.cols; col++) all.push({ tile: `tile_${row}_${col}` as TileId, row, col });
	for (const t of all) for (const side of ['N', 'S', 'L', 'O'] as const) group(t.tile, side).forEach((d, i) => nameOf.set(d, `${t.tile}.${side}.${i + 1}`));
	const mate = (d: Draft): string => { const o = drafts.find((q) => q !== d && q.tile !== d.tile && q.side === OPPOSITE[d.side] && Math.abs(q.at - d.at) < 0.6 && q.edge.street === d.edge.street); return o ? nameOf.get(o) as string : ''; };
	const toSocket = (d: Draft): Socket => ({ id: nameOf.get(d) as string, tileId: d.tile, side: d.side, at: d.at, roadClass: d.edge.class, lanes: d.edge.lanes, direction: d.direction, median: d.edge.median, widthM: d.edge.widthM, speedLimitKmh: d.edge.speedLimitKmh, edgeId: d.edge.id, nodeId: d.node, mate: mate(d), street: d.edge.name });
	return all.map(({ tile, row, col }): Tile => ({ id: tile, row, col, bounds: tileBounds(row, col), role: ROLES[tile], sockets: { N: group(tile, 'N').map(toSocket), S: group(tile, 'S').map(toSocket), L: group(tile, 'L').map(toSocket), O: group(tile, 'O').map(toSocket) } }));
}
