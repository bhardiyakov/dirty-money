// Deterministic validator of the road atlas: `node validate.ts atlas.json [--json report.json]`. Exit code 1 when any rule fails.
// It trusts nothing from the compiler: it reads the JSON, measures the geometry again and drives the graph state by state.
import { readFileSync, writeFileSync } from 'node:fs';
import { bendAround, dist, lengthOf, nearestOn, placeAt, turnDeg } from './geometry.ts';
import { OPPOSITE, type AtlasNode, type CrossSection, type CtbClass, type Edge, type RoadAtlas, type RoadClass, type Side, type Socket, type Strip, type StripKind, type TileId } from './types.ts';

export interface Violation { readonly where: string; readonly message: string }
export interface RuleResult { readonly id: string; readonly title: string; readonly checked: number; readonly violations: readonly Violation[] }
export interface TileMetrics {
	readonly km: number; readonly kmByClass: Readonly<Partial<Record<RoadClass, number>>>; readonly oneWayPct: number; readonly dualPct: number;
	readonly singlePerDual: number | null; readonly xPct: number; readonly junctions: number; readonly crossings: number;
}
export interface Report { readonly ok: boolean; readonly rules: readonly RuleResult[]; readonly metrics: Readonly<Record<string, TileMetrics>> }

export const LIMITS = {
	socketGapM: 0.5,                // two mates face each other
	borderClearM: 12,               // no junction, crossing or change of class this close to a border
	maxXPct: 25,                    // share of 4-leg junctions (OpenStreetMap: Botafogo 17, Tijuca 24, Centro 35, Copacabana 42)
	maxDualPct: 25,
	minSinglePerDual: 3,            // km of single carriageway for each km of dual carriageway
	minAngleDeg: 45,                // at grade, between two legs
	maxRampAngleDeg: 25,
	minRampM: 40,
	crossingBendDeg: 12,            // turn of the road within 9 m of the stripes
	bridgeClearM: 25,               // from the bridge head to the next junction
	returnToCrossingM: 12,
	laneM: [2.7, 3.9],              // moving lane
	busLaneM: 3.2,
	parkingM: 2.1,
	cyclewayM: 2.5,                 // both ways
	sidewalkM: 1.5,
} as const;
const SPEED: Readonly<Record<CtbClass, number>> = { transito_rapido: 80, arterial: 60, coletora: 40, local: 30 };       // CTB art. 61, par. 1
const DUAL_ALLOWED = new Set<RoadClass>(['expressway', 'coastal_arterial', 'bridge_approach']);
const MIN_TURNING_RADIUS = 6.5;                 // metres to the kerb: the turning circle of a car, with half a metre to spare
const SIDES = ['N', 'S', 'L', 'O'] as const satisfies readonly Side[];

const isDual = (e: Edge): boolean => e.median === 'planted_median' || e.median === 'jersey_barrier';
const isStructural = (e: Edge): boolean => e.class === 'coastal_arterial' || e.class === 'bridge_approach' || (e.class === 'binary_oneway' && e.lanes >= 3);

interface Leg { readonly edge: Edge; readonly ux: number; readonly uz: number }                                           // direction away from the node
interface State { readonly edge: Edge; readonly forward: boolean }

class Atlas {
	readonly raw: RoadAtlas;
	readonly nodes: ReadonlyMap<string, AtlasNode>;
	readonly edges: ReadonlyMap<string, Edge>;
	readonly sockets: ReadonlyMap<string, Socket>;
	readonly socketAt: ReadonlyMap<string, Socket>;
	readonly ramps: ReadonlySet<string>;
	readonly rings: ReadonlySet<string>;
	readonly returns: ReadonlySet<string>;
	private readonly byNode = new Map<string, Edge[]>();
	private readonly banned: ReadonlySet<string>;

	constructor(raw: RoadAtlas) {
		this.raw = raw;
		this.nodes = new Map(raw.nodes.map((n) => [n.id, n]));
		this.edges = new Map(raw.edges.map((e) => [e.id, e]));
		const all = raw.tiles.flatMap((t) => SIDES.flatMap((s) => t.sockets[s] ?? []));
		this.sockets = new Map(all.map((s) => [s.id, s]));
		this.socketAt = new Map(all.map((s) => [s.nodeId, s]));
		this.ramps = new Set(raw.edges.filter((e) => e.median === 'painted_gore').map((e) => e.id));
		this.rings = new Set(raw.roundabouts.flatMap((r) => r.ringEdges));
		this.returns = new Set(raw.uTurns.filter((u) => u.kind === 'median_needle' || u.kind === 'cul_de_sac').map((u) => u.nodeId));
		this.banned = new Set(raw.turnRestrictions.map((r) => `${r.nodeId}|${r.fromEdge}|${r.toEdge}`));
		for (const e of raw.edges) for (const id of [e.fromNode, e.toNode]) { const list = this.byNode.get(id); if (list) list.push(e); else this.byNode.set(id, [e]); }
	}

	at(node: string): readonly Edge[] { return this.byNode.get(node) ?? []; }
	legs(node: string): Leg[] {
		return this.at(node).map((edge) => {
			const start = edge.fromNode === node, reach = Math.min(9, edge.lengthM * 0.4), L = lengthOf(edge.points);
			const o = placeAt(edge.points, start ? 0 : L), p = placeAt(edge.points, start ? reach : L - reach), l = Math.hypot(p.x - o.x, p.z - o.z) || 1;
			return { edge, ux: (p.x - o.x) / l, uz: (p.z - o.z) / l };
		});
	}
	states(): State[] { return this.raw.edges.flatMap((edge) => (edge.oneWay ? [{ edge, forward: true }] : [{ edge, forward: true }, { edge, forward: false }])); }
	static key(s: State): string { return `${s.edge.id}${s.forward ? '+' : '-'}`; }
	static head(s: State): string { return s.forward ? s.edge.toNode : s.edge.fromNode; }

	// Legal moves after driving one edge: no listed ban, no U-turn out of a listed return.
	next(s: State): State[] {
		const node = Atlas.head(s), out: State[] = [];
		for (const edge of this.at(node)) {
			const forward = edge.fromNode === node;
			if (edge === s.edge ? !this.returns.has(node) : this.banned.has(`${node}|${s.edge.id}|${edge.id}`)) continue;
			if (forward || !edge.oneWay) out.push({ edge, forward });
		}
		return out;
	}
	across(s: State): State | null {                                     // the same street in the next tile
		const socket = this.socketAt.get(Atlas.head(s)), mate = socket && this.sockets.get(socket.mate), edge = mate && this.edges.get(mate.edgeId);
		if (!mate || !edge) return null;
		const forward = edge.fromNode === mate.nodeId;
		return forward || !edge.oneWay ? { edge, forward } : null;
	}
}

class Rule {
	readonly id: string;
	readonly title: string;
	private readonly found: Violation[] = [];
	private count = 0;
	constructor(id: string, title: string) { this.id = id; this.title = title; }
	check(ok: boolean, where: string, message: string): void { this.count++; if (!ok) this.found.push({ where, message }); }
	result(): RuleResult { return { id: this.id, title: this.title, checked: this.count, violations: this.found }; }
}

// ---- 1. the contract itself -------------------------------------------------------------------------------------------------------

function checkContract(A: Atlas): RuleResult {
	const R = new Rule('contract', 'Contrato: ids únicos, referências existentes, geometria presa aos nós');
	const unique = (kind: string, ids: readonly string[]): void => R.check(new Set(ids).size === ids.length, kind, 'id repetido');
	unique('nodes', A.raw.nodes.map((n) => n.id)); unique('edges', A.raw.edges.map((e) => e.id)); unique('intersections', A.raw.intersections.map((i) => i.id));
	unique('pedestrianCrossings', A.raw.pedestrianCrossings.map((c) => c.id)); unique('uTurns', A.raw.uTurns.map((u) => u.id));
	R.check(A.raw.tiles.length === A.raw.grid.rows * A.raw.grid.cols, 'tiles', 'faltam setores');
	for (const e of A.raw.edges) {
		const a = A.nodes.get(e.fromNode), b = A.nodes.get(e.toNode);
		R.check(!!a && !!b, e.id, 'nó inexistente');
		if (!a || !b) continue;
		R.check(a.tileId === e.tileId && b.tileId === e.tileId, e.id, 'aresta e nós em setores diferentes');
		R.check(dist(e.points[0], [a.x, a.z]) < 0.05 && dist(e.points[e.points.length - 1], [b.x, b.z]) < 0.05, e.id, 'o traçado não começa e termina nos nós');
		R.check(Math.abs(lengthOf(e.points) - e.lengthM) < 0.1, e.id, 'comprimento diferente do traçado');
		R.check(e.lanes >= 1 && e.widthM >= e.lanes * 2.7, e.id, `${e.lanes} faixas não cabem em ${e.widthM} m`);
		R.check(!(e.oneWay && isDual(e)), e.id, 'mão única com canteiro central');
	}
	const known = (id: string, where: string): void => R.check(A.edges.has(id), where, `aresta ${id} inexistente`);
	for (const i of A.raw.intersections) i.legs.forEach((l) => known(l, i.id));
	for (const t of A.raw.turnRestrictions) { known(t.fromEdge, t.id); known(t.toEdge, t.id); }
	for (const u of A.raw.uTurns) { R.check(A.nodes.has(u.nodeId), u.id, 'nó inexistente'); u.path.forEach((p) => known(p, u.id)); }
	for (const r of A.raw.ramps) known(r.edgeId, r.id);
	return R.result();
}

// Strip by strip: what the edge says about itself is what its cross-section draws.
function checkSections(A: Atlas): RuleResult {
	const R = new Rule('sections', 'Seção transversal: faixas, canteiro, baias, ciclovia e calçadas somam a largura da via'), byId = new Map(A.raw.crossSections.map((c) => [c.id, c]));
	const has = (S: readonly Strip[], ...kinds: readonly StripKind[]): boolean => S.some((s) => kinds.includes(s.kind)), wide = (s: Strip, m: number): boolean => s.widthM !== null && s.widthM >= m - 1e-9;
	for (const c of A.raw.crossSections) {
		const moving = c.carriageway.filter((s) => s.flow !== 0), outside = [...c.left, ...c.right], order = moving.map((s) => s.flow);
		R.check(moving.length > 0 && moving.every((s) => s.kind === 'lane' || s.kind === 'bus_lane') && [...c.carriageway, ...outside].every((s) => s.flow !== 0 || (s.kind !== 'lane' && s.kind !== 'bus_lane')), c.id, 'sentido fora de uma faixa de rolamento');
		R.check(order.every((f, i) => i === 0 || f >= order[i - 1]), c.id, 'mão inglesa: quem vem do outro lado tem de estar à esquerda');
		R.check(moving.every((s) => wide(s, s.kind === 'bus_lane' ? LIMITS.busLaneM : LIMITS.laneM[0]) && (s.widthM as number) <= LIMITS.laneM[1]), c.id, 'largura de faixa fora do padrão');
		R.check(c.carriageway.every((s) => s.widthM !== null), c.id, 'pista sem largura definida');
		R.check(!has(c.carriageway, 'sand', 'verge', 'promenade', 'cycleway', 'sidewalk', 'bay') && !has(outside, 'edge', 'shoulder', 'parking', 'lane', 'bus_lane', 'median', 'barrier'), c.id, 'calçada, ciclovia ou baia no meio da pista');
		const split = c.carriageway.findIndex((s) => s.kind === 'median' || s.kind === 'barrier');
		R.check(split < 0 || (c.carriageway.slice(0, split).every((s) => s.flow !== 1) && c.carriageway.slice(split).every((s) => s.flow !== -1)), c.id, 'separador fora do meio dos dois sentidos');
		for (const s of [...c.carriageway, ...outside]) {
			if (s.kind === 'parking') R.check(wide(s, LIMITS.parkingM) && besideKerb(c, s), c.id, 'estacionamento estreito ou longe do meio-fio');
			if (s.kind === 'cycleway') R.check(wide(s, LIMITS.cyclewayM), c.id, 'ciclovia estreita');
			if (s.kind === 'sidewalk' || s.kind === 'promenade') R.check(wide(s, LIMITS.sidewalkM), c.id, 'calçada estreita');
		}
	}
	for (const e of A.raw.edges) {
		const c = byId.get(e.profile);
		R.check(!!c, e.id, `seção ${e.profile} inexistente`);
		if (!c) continue;
		const moving = c.carriageway.filter((s) => s.flow !== 0), width = c.carriageway.reduce((w, s) => w + (s.widthM ?? 0), 0);
		R.check(Math.abs(width - e.widthM) < 0.05, e.id, `a seção soma ${width.toFixed(2)} m e a via tem ${e.widthM} m`);
		R.check(moving.length === e.lanes, e.id, `${moving.length} faixas na seção e ${e.lanes} na via`);
		R.check(e.oneWay ? moving.every((s) => s.flow === 1) : moving.some((s) => s.flow === 1) && moving.some((s) => s.flow === -1), e.id, 'o sentido das faixas não é o da via');
		R.check(has(c.carriageway, 'median') === (e.median === 'planted_median') && has(c.carriageway, 'barrier') === (e.median === 'jersey_barrier'), e.id, 'canteiro diferente do declarado');
		R.check(has(c.carriageway, 'bus_lane') === e.hasBusLane, e.id, 'faixa de ônibus diferente da declarada');
		R.check(has(c.carriageway, 'parking') === (e.shoulderType === 'parking_lane') && has([...c.left, ...c.right], 'bay') === (e.shoulderType === 'bus_bay') && has(c.carriageway, 'shoulder') === (e.shoulderType === 'paved_shoulder'), e.id, `lateral diferente de ${e.shoulderType}`);
		const l = has(c.left, 'sidewalk', 'promenade'), r = has(c.right, 'sidewalk', 'promenade');
		R.check(e.sidewalks === (l && r ? 'both' : l ? 'left' : r ? 'right' : 'none'), e.id, 'calçadas diferentes das declaradas');
		if (e.class === 'expressway') R.check(!has([...c.left, ...c.carriageway, ...c.right], 'sidewalk', 'promenade', 'cycleway', 'bay', 'parking'), e.id, 'via expressa com acesso a pé ou parada');
	}
	return R.result();
}
function besideKerb(c: CrossSection, s: Strip): boolean {
	const inner = c.carriageway.filter((q) => q.kind !== 'edge');
	return inner[0] === s || inner[inner.length - 1] === s;
}

// ---- 2. sockets -------------------------------------------------------------------------------------------------------------------

function checkSockets(A: Atlas): RuleResult {
	const R = new Rule('sockets', 'Compatibilidade de sockets: 100% das bordas compartilhadas batem'), at = new Map(A.raw.tiles.map((t) => [`${t.row},${t.col}`, t]));
	for (const t of A.raw.tiles) for (const side of SIDES) {
		const n = side === 'N' ? [t.row - 1, t.col] : side === 'S' ? [t.row + 1, t.col] : side === 'L' ? [t.row, t.col + 1] : [t.row, t.col - 1], other = at.get(n.join(','));
		const mine = t.sockets[side], theirs = other ? other.sockets[OPPOSITE[side]] : [];
		R.check(mine.length === theirs.length, `${t.id}.${side}`, `${mine.length} conectores contra ${theirs.length} no vizinho`);
		for (const s of mine) {
			const m = A.sockets.get(s.mate);
			R.check(!!m && m.mate === s.id && !!other && m.tileId === other.id && m.side === OPPOSITE[side], s.id, 'sem par no setor vizinho');
			if (!m) continue;
			const line = side === 'N' ? t.bounds.maxZ : side === 'S' ? t.bounds.minZ : side === 'L' ? t.bounds.maxX : t.bounds.minX, node = A.nodes.get(s.nodeId);
			R.check(!!node && Math.abs((side === 'N' || side === 'S' ? node.z : node.x) - line) < 0.1, s.id, 'o nó não está na borda');
			R.check(Math.abs(s.at - m.at) <= LIMITS.socketGapM, s.id, `deslocado ${Math.abs(s.at - m.at).toFixed(1)} m do par`);
			R.check(s.roadClass === m.roadClass, s.id, `classe ${s.roadClass} contra ${m.roadClass}`);
			R.check(s.lanes === m.lanes && s.widthM === m.widthM, s.id, `${s.lanes} faixas/${s.widthM} m contra ${m.lanes}/${m.widthM} m`);
			R.check(s.median === m.median && s.speedLimitKmh === m.speedLimitKmh, s.id, 'canteiro ou velocidade diferente');
			R.check(s.direction === 'IN' ? m.direction === 'OUT' : s.direction === 'OUT' ? m.direction === 'IN' : m.direction === 'BIDIRECTIONAL', s.id, `sentido ${s.direction} contra ${m.direction}`);
			const e = A.edges.get(s.edgeId);
			R.check(!!e && e.class === s.roadClass && e.lanes === s.lanes && (e.oneWay ? s.direction === (e.fromNode === s.nodeId ? 'IN' : 'OUT') : s.direction === 'BIDIRECTIONAL'), s.id, 'o conector não descreve a sua aresta');
		}
	}
	return R.result();
}

function toBorder(A: Atlas, x: number, z: number, tile: TileId): number {                                                  // to the borders shared with a neighbour
	const t = A.raw.tiles.find((q) => q.id === tile), g = A.raw.grid;
	if (!t) return Infinity;
	const b = t.bounds, d: number[] = [];
	if (t.col > 0) d.push(x - b.minX); if (t.col < g.cols - 1) d.push(b.maxX - x); if (t.row > 0) d.push(b.maxZ - z); if (t.row < g.rows - 1) d.push(z - b.minZ);
	return Math.min(...d.map(Math.abs));
}

function checkBorders(A: Atlas): RuleResult {
	const R = new Rule('borders', 'Transição de classe, cruzamento e travessia ficam dentro do setor, nunca na borda');
	for (const n of A.raw.nodes) if (n.kind !== 'socket') R.check(toBorder(A, n.x, n.z, n.tileId) >= LIMITS.borderClearM, n.id, `${n.kind} a ${toBorder(A, n.x, n.z, n.tileId).toFixed(1)} m da borda`);
	for (const c of A.raw.pedestrianCrossings) R.check(toBorder(A, c.x, c.z, c.tileId) >= LIMITS.borderClearM, c.id, 'faixa de pedestres na borda');
	return R.result();
}

// ---- 3. dual carriageways, grid, geometry -----------------------------------------------------------------------------------------

function checkMedians(A: Atlas): RuleResult {
	const R = new Rule('medians', 'Zero pista dupla injustificada');
	for (const e of A.raw.edges) {
		R.check(!isDual(e) || DUAL_ALLOWED.has(e.class), e.id, `${e.class} com ${e.median}`);
		R.check(e.median !== 'painted_gore' || e.class === 'expressway', e.id, 'zebrado de agulha fora de via expressa');
		R.check(e.class !== 'binary_oneway' || e.oneWay, e.id, 'binário com mão dupla');
	}
	const all = metricsOf(A, A.raw.edges.map((e) => e.id), null);
	R.check(all.dualPct <= LIMITS.maxDualPct, 'atlas', `${all.dualPct}% da malha em pista dupla`);
	R.check(all.singlePerDual === null || all.singlePerDual >= LIMITS.minSinglePerDual, 'atlas', `só ${all.singlePerDual} km de pista única por km de pista dupla`);
	return R.result();
}

function checkGrid(A: Atlas): RuleResult {
	const R = new Rule('grid', 'Zero grade excessiva: poucos X, todo X estrutural com semáforo');
	for (const i of A.raw.intersections) {
		const legs = i.legs.map((l) => A.edges.get(l)).filter((e): e is Edge => !!e);
		R.check(legs.length === A.at(i.nodeId).length, i.id, 'as pernas declaradas não são as do grafo');
		R.check(legs.length <= 4, i.id, `${legs.length} pernas`);
		R.check(i.shape !== 'X' || !legs.some(isStructural) || i.control === 'signal', i.id, 'X em avenida estrutural sem semáforo');
		R.check((legs.length === 4) === (i.shape === 'X') || i.shape === 'roundabout_entry', i.id, `forma ${i.shape} com ${legs.length} pernas`);
	}
	const x = metricsOf(A, A.raw.edges.map((e) => e.id), null).xPct;
	R.check(x <= LIMITS.maxXPct, 'atlas', `${x}% dos cruzamentos são X`);
	return R.result();
}

function checkAngles(A: Atlas): RuleResult {
	const R = new Rule('angles', 'Interseções canalizadas: sem encontro em ângulo agudo fora de agulha');
	for (const i of A.raw.intersections) {
		if (i.shape === 'merge' || i.shape === 'diverge') { R.check(i.channelization.includes('painted_gore'), i.id, 'agulha sem zebrado'); continue; }
		const L = A.legs(i.nodeId);
		let min = 180;
		for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) min = Math.min(min, Math.abs(turnDeg(L[a].ux, L[a].uz, L[b].ux, L[b].uz)));
		R.check(min >= LIMITS.minAngleDeg, i.id, `${min.toFixed(0)} graus entre ${i.legs.join(' e ')}`);
		R.check(i.channelization.length > 0 || i.shape === 'T' || i.shape === 'X', i.id, `${i.shape} sem canalização`);
	}
	return R.result();
}

function checkRamps(A: Atlas): RuleResult {
	const R = new Rule('ramps', 'Via expressa: entradas e saídas só por agulha, sem conversão a 90 graus');
	const listed = new Set(A.raw.ramps.map((r) => r.edgeId));
	for (const n of A.raw.nodes) {
		const fast = A.at(n.id).filter((e) => e.ctbClass === 'transito_rapido' && !A.ramps.has(e.id));
		if (fast.length) R.check(['transition', 'merge', 'diverge', 'socket'].includes(n.kind), n.id, `via de trânsito rápido num nó ${n.kind}`);
	}
	for (const r of A.raw.ramps) {
		const e = A.edges.get(r.edgeId);
		R.check(!!e && A.ramps.has(e.id) && e.oneWay, r.id, 'a agulha não é uma faixa de mão única com zebrado');
		R.check(r.angleDeg <= LIMITS.maxRampAngleDeg, r.id, `${r.angleDeg} graus com a pista principal`);
		R.check(r.taperM >= LIMITS.minRampM, r.id, `só ${r.taperM} m de agulha`);
	}
	for (const id of A.ramps) { const e = A.edges.get(id) as Edge; R.check(listed.has(id) || A.raw.ramps.some((r) => A.edges.get(r.edgeId)?.street === e.street), id, 'agulha fora da lista de rampas'); }
	return R.result();
}

function checkRoundabouts(A: Atlas): RuleResult {
	const R = new Rule('roundabouts', 'Rotatórias: anel anti-horário fechado, nada corta o anel');
	for (const r of A.raw.roundabouts) {
		const ring = r.ringEdges.map((id) => A.edges.get(id)).filter((e): e is Edge => !!e);
		let area = 0;
		for (const e of ring) for (let i = 1; i < e.points.length; i++) { const a = e.points[i - 1], b = e.points[i]; area += (a[0] - r.center[0]) * (b[1] - r.center[1]) - (b[0] - r.center[0]) * (a[1] - r.center[1]); }
		R.check(area > 0, r.id, 'anel no sentido horário');
		R.check(ring.every((e) => e.oneWay), r.id, 'anel com mão dupla');
		const from = new Map(ring.map((e) => [e.fromNode, e]));
		let e: Edge | undefined = ring[0], steps = 0;
		do { e = e && from.get(e.toNode); steps++; } while (e && e !== ring[0] && steps <= ring.length);
		R.check(e === ring[0] && steps === ring.length, r.id, 'o anel não fecha');
		for (const n of r.entries) R.check(A.at(n).filter((q) => !A.rings.has(q.id)).length <= 1, r.id, `duas vias na mesma entrada ${n}`);
		const [ax, az] = r.islandRadiusM;
		for (const q of A.raw.edges) {
			if (q.layer === 1 || A.rings.has(q.id)) continue;
			const inIsland = q.points.some((p) => ((p[0] - r.center[0]) / ax) ** 2 + ((p[1] - r.center[1]) / az) ** 2 < 0.95);
			R.check(!inIsland || [q.fromNode, q.toNode].some((k) => A.nodes.get(k)?.kind === 'dead_end'), r.id, `${q.id} corta a ilha`);
		}
	}
	return R.result();
}

// ---- 4. bridges, crossings, speeds, returns ---------------------------------------------------------------------------------------

function checkBridges(A: Atlas): RuleResult {
	const R = new Rule('bridges', 'Zero conflito de ponte: cabeceira em via de distribuição, com espaço de manobra');
	for (const e of A.raw.edges) {
		if (e.class !== 'bridge_approach') continue;
		for (const id of [e.fromNode, e.toNode]) {
			const n = A.nodes.get(id) as AtlasNode;
			if (n.kind === 'socket') continue;
			R.check(n.kind === 'bridge_head' || n.kind === 'roundabout', id, `cabeceira num nó ${n.kind}`);
			const legs = A.at(id).filter((q) => q !== e);
			R.check(legs.length >= 2 && legs.every((q) => q.class !== 'local'), id, 'cabeceira ligada a rua local');
			if (n.kind === 'bridge_head') {
				R.check(n.control === 'signal', id, 'cabeceira em T sem semáforo');
				for (const q of legs) R.check(q.lengthM >= LIMITS.bridgeClearM, id, `cruzamento a ${q.lengthM} m da cabeceira`);
			}
		}
	}
	return R.result();
}

function checkCrossings(A: Atlas): RuleResult {
	const R = new Rule('crossings', 'Zero faixa de pedestre inválida');
	const returns = A.raw.uTurns.filter((u) => u.kind === 'median_needle').map((u) => A.nodes.get(u.nodeId)).filter((n): n is AtlasNode => !!n);
	for (const c of A.raw.pedestrianCrossings) {
		const e = A.edges.get(c.edgeId);
		if (!e) { R.check(false, c.id, 'aresta inexistente'); continue; }
		const foot = nearestOn(e.points, [c.x, c.z]), n = c.nodeId ? A.nodes.get(c.nodeId) : null;
		R.check(foot.d < 0.5 && Math.abs(foot.s - c.offsetM) < 1, c.id, 'fora do eixo da via');
		R.check(e.sidewalks === 'both', c.id, 'sem calçada nos dois lados');
		R.check(!A.ramps.has(e.id) && e.class !== 'expressway' && e.layer === 0, c.id, 'sobre agulha, via expressa ou viaduto');
		R.check(e.class !== 'bridge_approach', c.id, 'sobre a ponte');
		R.check(!A.rings.has(e.id), c.id, 'sobre o anel da rotatória');
		R.check(bendAround(e.points, c.offsetM, 9) <= LIMITS.crossingBendDeg + 0.5, c.id, `em curva de ${bendAround(e.points, c.offsetM, 9).toFixed(0)} graus`);
		R.check(!n || (n.kind !== 'merge' && n.kind !== 'diverge' && n.kind !== 'socket'), c.id, 'num nó de agulha ou de borda');
		R.check(!isDual(e) || c.refuge, c.id, 'pista dupla sem ilha refúgio');
		R.check(!isStructural(e) || c.signalized || n?.kind === 'roundabout', c.id, 'avenida estrutural sem semáforo');
		for (const u of returns) R.check(Math.hypot(u.x - c.x, u.z - c.z) >= LIMITS.returnToCrossingM, c.id, 'em cima de um retorno');
		for (const id of [e.fromNode, e.toNode]) {                                                                          // clear of the carriageway it runs beside
			const q = A.nodes.get(id) as AtlasNode, side = A.legs(id).filter((l) => l.edge !== e);
			const me = A.legs(id).find((l) => l.edge === e), d = Math.hypot(q.x - c.x, q.z - c.z);
			for (const l of side) {
				const s = me ? Math.abs(me.ux * l.uz - me.uz * l.ux) : 0;
				if (s > 0.6) R.check(d * s >= l.edge.widthM / 2, c.id, `dentro do cruzamento ${id}`);
			}
		}
	}
	return R.result();
}

function checkSpeeds(A: Atlas): RuleResult {
	const R = new Rule('speeds', 'Velocidades do CTB (art. 61); acima da padrão só rodovia de pista simples com acostamento');
	for (const e of A.raw.edges) {
		const rural = e.ctbClass === 'coletora' && e.shoulderType === 'paved_shoulder' && e.sidewalks === 'none';
		R.check(e.speedLimitKmh <= (rural ? 60 : SPEED[e.ctbClass]), e.id, `${e.speedLimitKmh} km/h em via ${e.ctbClass}`);
		R.check(!e.hasBusLane || e.ctbClass === 'arterial', e.id, 'faixa de ônibus fora de via arterial');
	}
	return R.result();
}

function checkReturns(A: Atlas): RuleResult {
	const R = new Rule('returns', 'Retornos: agulha só em canteiro, laço de quadra dirigível');
	for (const u of A.raw.uTurns) {
		const legs = A.at(u.nodeId), n = A.nodes.get(u.nodeId);
		if (u.kind === 'median_needle') {
			R.check(legs.length === 2 && legs.every((e) => e.median === 'planted_median'), u.id, 'agulha de retorno sem canteiro');
			R.check(u.storageM >= 15, u.id, `só ${u.storageM} m de espera`);
			R.check(legs.every((e) => e.lengthM >= u.storageM * 0.75 + 8), u.id, 'a espera do retorno invade o cruzamento vizinho');
		}
		if (u.kind === 'cul_de_sac') {
			R.check(legs.length === 1 && n?.kind === 'dead_end' && !legs[0].oneWay, u.id, 'praça de retorno fora de uma ponta de rua');
			R.check((u.radiusM ?? 0) >= MIN_TURNING_RADIUS, u.id, `praça de retorno com raio de ${u.radiusM ?? 0} m`);
		}
		if (u.kind === 'block_loop') {
			let ok = u.path.length >= 3, state: State | null = null;
			for (const id of u.path) {
				const edge = A.edges.get(id);
				if (!edge) { ok = false; break; }
				const go: State | undefined = state ? A.next(state).find((s) => s.edge === edge) : { edge, forward: true };
				if (!go) { ok = false; break; }
				state = go;
			}
			R.check(ok, u.id, 'o contorno da quadra faz um movimento proibido');
		}
	}
	return R.result();
}

// ---- 5. driving the graph ---------------------------------------------------------------------------------------------------------

function flood(A: Atlas, from: State): Map<string, State> {                                                                // inside one tile
	const seen = new Map([[Atlas.key(from), from]]), queue = [from];
	for (let s = queue.pop(); s; s = queue.pop()) for (const n of A.next(s)) if (!seen.has(Atlas.key(n))) { seen.set(Atlas.key(n), n); queue.push(n); }
	return seen;
}

function checkFlow(A: Atlas): RuleResult {
	const R = new Rule('flow', 'Zero gargalo: toda entrada chega a uma saída; nenhum trecho sem volta');
	const reached = new Set<string>();
	for (const s of A.sockets.values()) {
		const edge = A.edges.get(s.edgeId);
		if (!edge || s.direction === 'OUT') continue;
		const start: State = { edge, forward: edge.fromNode === s.nodeId }, seen = flood(A, start);
		// Coming back out of the same socket counts: a U-turn is only legal at a listed return.
		const exit = [...seen.values()].some((q) => { const out = A.socketAt.get(Atlas.head(q)); return !!out && out.direction !== 'IN'; });
		R.check(exit, s.id, 'entrada sem saída nem retorno no setor');
		seen.forEach((_, k) => reached.add(`${edge.tileId}/${k}`));
	}
	for (const s of A.states()) R.check(reached.has(`${s.edge.tileId}/${Atlas.key(s)}`), Atlas.key(s), 'trecho que nenhuma entrada do setor alcança');
	const parts = components(A);
	R.check(parts.length === 1, 'atlas', `${parts.length} partes sem ligação de ida e volta: ${parts.slice(1, 6).map((p) => p.slice(0, 3).join(' ')).join(' | ')}`);
	return R.result();
}

// Tarjan over (edge, direction) states, across the sockets: one component means that every address can be reached from every other.
function components(A: Atlas): string[][] {
	const S = A.states(), num = new Map(S.map((s, i) => [Atlas.key(s), i])), next = S.map((s) => { const over = A.across(s), n = over ? [over] : A.next(s); return n.map((q) => num.get(Atlas.key(q)) as number); });
	const index = new Int32Array(S.length).fill(-1), low = new Int32Array(S.length), on = new Uint8Array(S.length), stack: number[] = [], out: string[][] = [];
	let time = 0;
	for (let root = 0; root < S.length; root++) {
		if (index[root] >= 0) continue;
		const work: { v: number; i: number }[] = [{ v: root, i: 0 }];
		while (work.length) {
			const f = work[work.length - 1], v = f.v;
			if (f.i === 0) { index[v] = low[v] = time++; stack.push(v); on[v] = 1; }
			if (f.i < next[v].length) {
				const w = next[v][f.i++];
				if (index[w] < 0) work.push({ v: w, i: 0 }); else if (on[w]) low[v] = Math.min(low[v], index[w]);
				if (f.i === 0) f.i = 1;
				continue;
			}
			work.pop();
			if (work.length) { const p = work[work.length - 1].v; low[p] = Math.min(low[p], low[v]); }
			if (low[v] === index[v]) { const part: string[] = []; let w: number; do { w = stack.pop() as number; on[w] = 0; part.push(Atlas.key(S[w])); } while (w !== v); out.push(part); }
		}
	}
	return out.sort((a, b) => b.length - a.length);
}

// ---- metrics ----------------------------------------------------------------------------------------------------------------------

function metricsOf(A: Atlas, ids: readonly string[], tile: TileId | null): TileMetrics {
	const E = ids.map((id) => A.edges.get(id)).filter((e): e is Edge => !!e), km = (L: readonly Edge[]): number => L.reduce((s, e) => s + e.lengthM, 0) / 1000, all = km(E) || 1, r1 = (v: number): number => Math.round(v * 10) / 10;
	const by: Partial<Record<RoadClass, number>> = {};
	for (const e of E) by[e.class] = (by[e.class] ?? 0) + e.lengthM / 1000;
	for (const k of Object.keys(by) as RoadClass[]) by[k] = Math.round((by[k] as number) * 100) / 100;
	const dual = km(E.filter(isDual)), I = A.raw.intersections.filter((i) => !tile || i.tileId === tile);
	return {
		km: Math.round(km(E) * 100) / 100, kmByClass: by, oneWayPct: r1(km(E.filter((e) => e.oneWay)) / all * 100), dualPct: r1(dual / all * 100), singlePerDual: dual ? r1((km(E) - dual) / dual) : null,
		xPct: r1(I.filter((i) => i.shape === 'X').length / (I.length || 1) * 100), junctions: I.length, crossings: A.raw.pedestrianCrossings.filter((c) => !tile || c.tileId === tile).length,
	};
}

export function validate(raw: RoadAtlas): Report {
	const A = new Atlas(raw);
	const rules = [checkContract, checkSections, checkSockets, checkBorders, checkMedians, checkGrid, checkAngles, checkRamps, checkRoundabouts, checkBridges, checkCrossings, checkSpeeds, checkReturns, checkFlow].map((f) => f(A));
	const metrics: Record<string, TileMetrics> = { atlas: metricsOf(A, raw.edges.map((e) => e.id), null) };
	for (const t of raw.tiles) metrics[t.id] = metricsOf(A, raw.edges.filter((e) => e.tileId === t.id).map((e) => e.id), t.id);
	return { ok: rules.every((r) => r.violations.length === 0), rules, metrics };
}

export function printReport(report: Report): string {
	const lines = report.rules.map((r) => `${r.violations.length ? 'FALHA' : 'ok   '} ${r.id.padEnd(12)} ${String(r.checked).padStart(6)} verificações  ${r.title}${r.violations.slice(0, 12).map((v) => `\n        ${v.where}: ${v.message}`).join('')}${r.violations.length > 12 ? `\n        ... mais ${r.violations.length - 12}` : ''}`);
	lines.push('', 'setor         km   mão única  pista dupla  pista única por km de dupla  X    cruzamentos  faixas');
	for (const [id, m] of Object.entries(report.metrics)) lines.push(`${id.padEnd(10)} ${m.km.toFixed(1).padStart(5)}  ${`${m.oneWayPct}%`.padStart(8)}  ${`${m.dualPct}%`.padStart(11)}  ${String(m.singlePerDual ?? 'sem pista dupla').padStart(27)}  ${`${m.xPct}%`.padStart(5)}  ${String(m.junctions).padStart(8)}  ${String(m.crossings).padStart(6)}`);
	return `${lines.join('\n')}\n\n${report.ok ? 'ATLAS VÁLIDO' : 'ATLAS REJEITADO'}`;
}

function main(argv: readonly string[]): void {
	const file = argv[0], out = argv.indexOf('--json');
	if (!file) { console.error('usage: node validate.ts atlas.json [--json report.json]'); process.exit(2); }
	const report = validate(JSON.parse(readFileSync(file, 'utf8')) as RoadAtlas);
	if (out >= 0 && argv[out + 1]) writeFileSync(argv[out + 1], `${JSON.stringify(report, null, '\t')}\n`);
	console.log(printReport(report));
	process.exit(report.ok ? 0 : 1);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop() as string)) main(process.argv.slice(2));
