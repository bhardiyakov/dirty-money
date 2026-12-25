// The atlas as the game loads it (src/map/RoadAtlasData.js): the tile borders are sewn, a circular roundabout is one node, and every
// street piece runs from junction to junction. Nothing is decided here: each value comes from the atlas.
import { dist, lengthOf, round2, slice } from './geometry.ts';
import type { AtlasNode, Edge, PedestrianCrossing, Point, RoadAtlas, RoadClass, Strip } from './types.ts';

export interface GameNode {
	readonly x: number;
	readonly z: number;
	readonly ctl?: 'signal' | 'stop' | 'yield' | 'merge' | 'diverge';
	readonly minor?: readonly number[];                         // the pieces that wait (stop, yield, merge)
	readonly bans?: readonly (readonly [number, number])[];     // [from, to]: movements the atlas forbids
	readonly ring?: readonly [number, number];                  // circular roundabout: kerb of the ring, radius of the island
	readonly name?: string;
	readonly uturn?: number;                                    // return in the median: metres of waiting lane
	readonly dead?: number;                                     // dead end: radius of its turning place
	readonly mid?: number;                                      // crossing with a signal between two junctions: its width
	readonly stages?: number;                                   // stages of the signal, when they are not two
}

export interface GameEdge {
	readonly a: number;
	readonly b: number;
	readonly st: string;                                        // street id
	readonly sec: string;                                       // cross-section id
	readonly flip?: 1;                                          // the section is seen from b to a
	readonly kmh?: number;                                      // only when it is not the one of the section
	readonly via?: readonly Point[];
	readonly cw?: readonly (readonly [0 | 1, number, number])[];// crossings: [end (0: a, 1: b), metres from that node, width]
}

type GameStrip = readonly [Strip['kind'], number | null, -1 | 0 | 1];
export interface GameSection {
	readonly label: string;
	readonly class: RoadClass;
	readonly ctb: Edge['ctbClass'];
	readonly kmh: number;
	readonly layer: 0 | 1;
	readonly road: readonly GameStrip[];                        // from the left kerb to the right one, looking from a to b
	readonly left: readonly GameStrip[];
	readonly right: readonly GameStrip[];
}

export interface GameAtlas {
	readonly streets: Readonly<Record<string, string>>;
	readonly sections: Readonly<Record<string, GameSection>>;
	readonly nodes: readonly GameNode[];
	readonly edges: readonly GameEdge[];
}

interface Foot { readonly s: number; readonly crossing: PedestrianCrossing }
interface MidBlock { readonly at: Point; readonly widthM: number }
interface Piece { a: string; b: string; pts: Point[]; readonly first: Edge; readonly ids: string[]; feet: Foot[]; flip: boolean }          // flip: drawn against the order of the atlas

// Rank of a street where nobody has a signal: the higher one goes first.
const RANK: Readonly<Record<RoadClass, number>> = { expressway: 6, bridge_approach: 5, coastal_arterial: 5, binary_oneway: 3, collector: 2, local: 1 };
const RING_HALF = 4.5;                                          // half the carriageway of a ring

const strips = (list: readonly Strip[]): GameStrip[] => list.map((s): GameStrip => [s.kind, s.widthM, s.flow]);
const heading = (p: Piece, from: string): Point => {
	const [u, v] = p.a === from ? [p.pts[0], p.pts[1]] : [p.pts[p.pts.length - 1], p.pts[p.pts.length - 2]], l = dist(u, v) || 1;
	return [(v[0] - u[0]) / l, (v[1] - u[1]) / l];
};

export function toGame(A: RoadAtlas): GameAtlas {
	const byId = new Map(A.nodes.map((n) => [n.id, n])), rounds = A.roundabouts.filter((r) => r.shape === 'circular'), ovals = new Set(A.roundabouts.filter((r) => r.shape === 'elongated').map((r) => r.id));
	const rings = new Set(rounds.map((r) => r.id)), home = canonical(A, rounds.map((r) => ({ id: r.id, entries: r.entries })));
	const centre = new Map(rounds.map((r) => [r.id, r]));
	const at = (id: string): Point => { const r = centre.get(id), n = byId.get(id); return r ? r.center : [(n as AtlasNode).x, (n as AtlasNode).z]; };

	// ---- one piece per atlas edge, prolonged to the centre of the roundabouts
	let pieces: Piece[] = A.edges.filter((e) => !rings.has(e.street)).map((e): Piece => {
		const a = home.get(e.fromNode) as string, b = home.get(e.toNode) as string, pts = [...e.points];
		const lead = centre.has(a) ? dist(at(a), pts[0]) : 0;
		if (centre.has(a)) pts.unshift(at(a));
		if (centre.has(b)) pts.push(at(b));
		return { a, b, pts, first: e, ids: [e.id], flip: false, feet: A.pedestrianCrossings.filter((c) => c.edgeId === e.id).map((c) => ({ s: c.offsetM + lead, crossing: c })) };
	});
	pieces = sew(pieces, (id) => { const n = byId.get(id); return !!n && (n.kind === 'socket' || n.kind === 'transition'); });
	const middle = new Map<string, MidBlock>();
	pieces = pieces.flatMap((p) => splitAtMidBlock(p, middle));
	for (const p of pieces) p.pts = withoutFlatPoints(p.pts);
	for (const p of pieces) if (alongAxis(p.pts) && (p.pts[1][0] < p.pts[0][0] || p.pts[1][1] < p.pts[0][1])) { [p.a, p.b] = [p.b, p.a]; p.pts.reverse(); p.flip = true; }      // (the grid of the game runs to the north and to the east)

	// ---- numbers
	const order: string[] = [], index = new Map<string, number>();
	for (const p of pieces) for (const id of [p.a, p.b]) if (!index.has(id)) { index.set(id, order.length); order.push(id); }
	const pieceOf = new Map<string, number>();
	pieces.forEach((p, i) => { for (const id of p.ids) for (const end of [p.a, p.b]) pieceOf.set(`${id}@${end}`, i); });
	const bans = new Map<string, [number, number][]>();
	for (const r of A.turnRestrictions) {
		const node = home.get(r.nodeId) as string, from = pieceOf.get(`${r.fromEdge}@${node}`), to = pieceOf.get(`${r.toEdge}@${node}`);
		if (from === undefined || to === undefined) throw new Error(`${r.id}: a banned movement lost its street`);
		(bans.get(node) ?? bans.set(node, []).get(node) as [number, number][]).push([from, to]);
	}

	const nodes = order.map((id): GameNode => {
		const m = middle.get(id), p = m?.at ?? at(id), r = centre.get(id), n = byId.get(id), base = { x: round2(p[0]), z: round2(p[1]) };
		if (m) return { ...base, ctl: 'signal', mid: m.widthM };
		if (r) return { ...base, ring: [r.ringRadiusM[0] + RING_HALF, r.islandRadiusM[0]], name: r.name };
		const node = n as AtlasNode, legs = pieces.map((q, i) => ({ q, i })).filter(({ q }) => q.a === id || q.b === id), list = bans.get(id);
		if (node.kind === 'dead_end') return { ...base, dead: A.uTurns.find((u) => u.nodeId === id)?.radiusM ?? 0 };
		if (node.kind === 'u_turn') return { ...base, uturn: A.uTurns.find((u) => u.nodeId === id)?.storageM ?? 0 };
		const ctl = node.control === 'roundabout' ? 'yield' : node.control === 'none' ? undefined : node.control;
		const minor = ctl === 'signal' || ctl === 'diverge' || !ctl ? [] : waits(legs, id, ovals, ctl === 'merge');
		const stages = A.intersections.find((x) => x.nodeId === id)?.signalPhases ?? 2;
		return { ...base, ...(ctl && { ctl }), ...(ctl === 'signal' && stages > 2 && { stages }), ...(minor.length && { minor }), ...(list && { bans: list }) };
	});
	const used = new Set(pieces.map((p) => p.first.profile));
	return {
		streets: Object.fromEntries(pieces.map((p) => [p.first.street, p.first.name])),
		sections: Object.fromEntries(A.crossSections.filter((s) => used.has(s.id)).map((s) => {
			const e = pieces.find((p) => p.first.profile === s.id)?.first as Edge;
			return [s.id, { label: s.label, class: e.class, ctb: e.ctbClass, kmh: usualSpeed(pieces, s.id), layer: e.layer, road: strips(s.carriageway), left: strips(s.left), right: strips(s.right) }];
		})),
		nodes,
		edges: pieces.map((p): GameEdge => {
			const L = lengthOf(p.pts), via = p.pts.slice(1, -1).map((q): Point => [round2(q[0]), round2(q[1])]), kmh = p.first.speedLimitKmh;
			const cw = p.feet.map((f) => { const s = p.flip ? L - f.s : f.s, end = home.get(f.crossing.nodeId as string) === p.a ? 0 : 1; return [end, round2(end ? L - s : s), f.crossing.widthM] as const; });
			return { a: index.get(p.a) as number, b: index.get(p.b) as number, st: p.first.street, sec: p.first.profile, ...(p.flip && { flip: 1 as const }), ...(kmh !== usualSpeed(pieces, p.first.profile) && { kmh }), ...(via.length && { via }), ...(cw.length && { cw }) };
		}),
	};
}

// Each atlas node → the node of the game: the two sockets of a border are one, and so are all the entries of a circular roundabout.
function canonical(A: RoadAtlas, rounds: readonly { id: string; entries: readonly string[] }[]): Map<string, string> {
	const home = new Map(A.nodes.map((n) => [n.id, n.id])), sockets = A.nodes.filter((n) => n.kind === 'socket');
	for (const n of sockets) { const m = sockets.find((q) => Math.hypot(q.x - n.x, q.z - n.z) < 0.05) as AtlasNode; home.set(n.id, m.id); }
	for (const r of rounds) for (const e of r.entries) home.set(e, r.id);
	return home;
}

const alongAxis = (P: readonly Point[]): boolean => P.length === 2 && (P[0][0] === P[1][0] || P[0][1] === P[1][1]);

// Without the points that lie on the line of their neighbours: a straight street keeps only its ends.
function withoutFlatPoints(P: readonly Point[], tolerance = 0.02): Point[] {
	const out: Point[] = [P[0]];
	for (let i = 1; i + 1 < P.length; i++) {
		const a = out[out.length - 1], b = P[i], c = P[i + 1], l = dist(a, c);
		if (l < 1e-6 || Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / l > tolerance) out.push(b);
	}
	out.push(P[P.length - 1]);
	return out;
}

// Joins the pieces of one street wherever nothing but a tile border (or the seam of a closed street) separates them.
function sew(pieces: Piece[], seam: (id: string) => boolean): Piece[] {
	const legs = new Map<string, Piece[]>(), gone = new Set<Piece>();
	for (const p of pieces) for (const id of [p.a, p.b]) (legs.get(id) ?? legs.set(id, []).get(id) as Piece[]).push(p);
	for (const [id, list] of legs) {
		if (list.length !== 2 || !seam(id)) continue;
		const p = list.find((q) => q.b === id), q = list.find((o) => o.a === id);
		if (!p || !q || p === q || p.first.street !== q.first.street || p.first.profile !== q.first.profile) continue;
		const L = lengthOf(p.pts);
		p.pts.push(...q.pts.slice(1)); p.ids.push(...q.ids); p.feet.push(...q.feet.map((f) => ({ ...f, s: f.s + L })));
		p.b = q.b; gone.add(q);
		const far = legs.get(q.b) as Piece[];
		far[far.indexOf(q)] = p;
	}
	return pieces.filter((p) => !gone.has(p));
}

// A crossing with its own signal, away from the junctions, is a node of two legs.
function splitAtMidBlock(p: Piece, middle: Map<string, MidBlock>): Piece[] {
	const f = p.feet.find((q) => q.crossing.nodeId === null);
	if (!f) return [p];
	const id = `mid:${f.crossing.id}`, L = lengthOf(p.pts), rest = p.feet.filter((q) => q !== f), head = slice(p.pts, 0, f.s), tail = slice(p.pts, f.s, L);
	middle.set(id, { at: head[head.length - 1], widthM: f.crossing.widthM });
	return [
		{ ...p, b: id, pts: head, feet: rest.filter((q) => q.s < f.s) },
		...splitAtMidBlock({ ...p, a: id, pts: tail, feet: rest.filter((q) => q.s > f.s).map((q) => ({ ...q, s: q.s - f.s })) }, middle),
	];
}

// Who waits: every leg that arrives, but for the two that carry the main street (the ring of an elongated roundabout, else the pair of
// the highest class, the straightest one first). At a merge, the needle.
function waits(legs: readonly { q: Piece; i: number }[], id: string, ovals: ReadonlySet<string>, merge: boolean): number[] {
	const arrives = ({ q }: { q: Piece }): boolean => !q.first.oneWay || (q.b === id) !== q.flip;
	if (merge) return legs.filter((l) => l.q.first.profile === 'needle' && arrives(l)).map((l) => l.i);
	const ring = legs.filter((l) => ovals.has(l.q.first.street));
	if (ring.length === 2) return legs.filter((l) => !ring.includes(l) && arrives(l)).map((l) => l.i);
	let best = -Infinity, main: readonly { q: Piece; i: number }[] = [];
	for (let i = 0; i < legs.length; i++) for (let j = i + 1; j < legs.length; j++) {
		const u = heading(legs[i].q, id), v = heading(legs[j].q, id), score = Math.min(RANK[legs[i].q.first.class], RANK[legs[j].q.first.class]) * 10 - (u[0] * v[0] + u[1] * v[1]);
		if (score > best) { best = score; main = [legs[i], legs[j]]; }
	}
	return legs.filter((l) => !main.includes(l) && arrives(l)).map((l) => l.i);
}

function usualSpeed(pieces: readonly Piece[], profile: string): number {
	const count = new Map<number, number>();
	for (const p of pieces) if (p.first.profile === profile) count.set(p.first.speedLimitKmh, (count.get(p.first.speedLimitKmh) ?? 0) + 1);
	return [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

// One item per line, like atlas.json.
export function gameFile(A: RoadAtlas): string {
	const G = toGame(A), row = (v: unknown): string => JSON.stringify(v);
	const map = (o: Readonly<Record<string, unknown>>): string => `{\n${Object.entries(o).map(([k, v]) => `\t\t${row(k)}: ${row(v)},`).join('\n')}\n\t}`;
	const list = (a: readonly unknown[]): string => `[\n${a.map((v) => `\t\t${row(v)},`).join('\n')}\n\t]`;
	return `// GENERATED by tools/road_atlas/build.ts from tools/road_atlas/design. Do not edit: change the design and run \`node tools/road_atlas/build.ts\`.
// Streets of the 3 x 2 atlas (docs/atlas-viario.md) with the tile borders sewn. Metres; x = east, z = north; read by src/map/RoadAtlas.js.
const RoadAtlasData = {
	streets: ${map(G.streets)},
	sections: ${map(G.sections)},
	nodes: ${list(G.nodes)},
	edges: ${list(G.edges)},
};
`;
}
