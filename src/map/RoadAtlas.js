// ============================================================================
// RoadAtlas: the streets of the game come from the road atlas (contract and design: tools/road_atlas; document: docs/atlas-viario.md).
// This file reads the generated data (RoadAtlasData) and hands it to the rest of the game:
//   graph(edges, node)      (RoadPlan.build) one node per junction and one edge per piece of street
//   dress(e, src)           writes on an edge of the plan what the atlas says about its piece (also on the halves when a dirt road cuts it)
//   profile(id, flip)       a cross-section as the game uses it: width, lanes of each direction, median, parking, sidewalks
//   control(n)              who goes first at a node: n.ctl and, on each arm, `wait` (stop, give way, merge) and the stage of the signal
//   banned / crossings      movements the atlas forbids; where the pedestrian crossings of an arm are
//   line(...ids)            the axis of one or more streets in a row, as a polyline (outline of the city, suburbs, favelas)
// Right-hand traffic. Offsets are in metres to the RIGHT of the axis, looking from the start (a) to the end (b) of the edge.
// ============================================================================

const RoadAtlas = {
	// Class of RoadPlan for each cross-section. The ones not listed are city streets ('city', or 'isl' on the island).
	CLASS: {
		expressway: 'exp', expressway_end: 'exp', needle: 'ramp', viaduct: 'via', bridge: 'bridge',
		coastal: 'ave', lagoon: 'ave', axis: 'ave', brt: 'ave', rural: 'hwy', hill: 'fav',
	},
	SERRA: new Set(['s_1', 's_2', 's_3']),          // hill streets of the rich quarter on the plateau: asphalt; the others climb the favelas
	// Local streets paved with granite setts: the alleys, the steep ones, the villas and the old streets of the Centro. The atlas has no
	// field for the surface: this is a choice of the game.
	SETTS: { name: /^(Beco|Travessa|Ladeira|Vila) /, streets: new Set(['c_1', 'c_2', 'c_7']) },
	ISLAND_X: 300,                                  // the island is to the east of the channel
	VIADUCT: { ramp: 55, elev: 6.2 },
	UTURN_GAP: 14,                                  // opening of the median at a return (metres along the avenue)
	// Rank of a street where the atlas says nothing (a dirt road or a trail that meets another street).
	RANK: { exp: 6, via: 6, ramp: 5, bridge: 5, ave: 5, hwy: 4, city: 3, isl: 3, serra: 3, fav: 2, dirt: 1, trail: 0 },

	classOf(src) {
		const D = RoadAtlasData, d = D.edges[src], cls = this.CLASS[d.sec];
		if (cls === 'fav') return this.SERRA.has(d.st) ? 'serra' : 'fav';
		return cls || (D.nodes[d.a].x > this.ISLAND_X ? 'isl' : 'city');
	},

	// ------------------------------------------------------------------ cross-sections
	_profiles: new Map(),
	profile(id, flip = false) {
		const key = (flip ? '<' : '>') + id;
		let p = this._profiles.get(key);
		if (!p) this._profiles.set(key, p = this._profile(RoadAtlasData.sections[id], id, flip));
		return p;
	},
	// A street outside the atlas: one lane each way, side by side.
	plain(cls) {
		const key = '=' + cls, w = RoadPlan.CLASS[cls].w;
		let p = this._profiles.get(key);
		if (!p) this._profiles.set(key, p = this._profile({ road: [['lane', w / 2, -1], ['lane', w / 2, 1]], left: [], right: [] }, cls, false));
		return p;
	},
	// strips: kerb to kerb, from left to right, each with its limits r0 < r1. fwd / back: the lanes of a → b and of b → a, from the inside to
	// the kerb; `o` = metres from the axis to the centre of the lane, to the right of who drives in it. mid: what splits the two ways.
	_profile(S, id, flip) {
		const turned = (list) => list.map(([kind, w, flow]) => [kind, w, 0 - flow]).reverse(), r2 = (v) => Math.round(v * 100) / 100;
		const road = flip ? turned(S.road) : S.road, w = r2(road.reduce((sum, s) => sum + s[1], 0)), strips = [];
		let r = -w / 2;
		for (const [kind, width, flow] of road) { strips.push({ kind, flow, w: width, r0: r2(r), r1: r2(r + width) }); r += width; }
		const lanes = (dir) => strips.filter((s) => s.flow === dir).map((s) => ({ o: r2(dir * (s.r0 + s.r1) / 2), w: s.w, bus: s.kind === 'bus_lane' })).sort((a, b) => a.o - b.o);
		const fwd = lanes(1), back = lanes(-1);
		return {
			id, w, strips, fwd, back,
			left: flip ? turned(S.right) : S.left, right: flip ? turned(S.left) : S.right,
			oneway: !back.length ? 1 : !fwd.length ? -1 : 0,
			mid: strips.find((s) => s.kind === 'median' || s.kind === 'barrier') || null,
		};
	},

	// ------------------------------------------------------------------ the graph
	dress(e, src) {
		const D = RoadAtlasData, d = D.edges[src], S = D.sections[d.sec], sec = this.profile(d.sec, !!d.flip);
		return Object.assign(e, {
			src, street: d.st, name: D.streets[d.st], sec, w: sec.w, kmh: d.kmh || S.kmh, oneway: sec.oneway,
			setts: S.class === 'local' && d.sec !== 'hill' && (this.SETTS.name.test(D.streets[d.st]) || this.SETTS.streets.has(d.st)),
			express: S.class === 'expressway', layer: S.layer, ramp: S.layer ? this.VIADUCT.ramp : 0, elev: S.layer ? this.VIADUCT.elev : 0,
		});
	},
	// A straight piece along an axis is a grid edge (the exporter makes it run to the north or to the east); the others are free edges.
	graph(edges, node) {
		const D = RoadAtlasData, nodes = D.nodes.map((d, i) => {
			const n = Object.assign(node(d.x, d.z), { src: i, head: d.dead || 0, mid: d.mid || 0, name: d.name || null });
			if (d.ring) n.round = { R: d.ring[0], r: d.ring[1] };
			if (d.uturn) n.uturn = { gap: this.UTURN_GAP, wait: d.uturn };
			return n;
		});
		D.edges.forEach((d, i) => {
			const a = nodes[d.a], b = nodes[d.b], cls = this.classOf(i), v = a.x === b.x;
			if (d.via || (!v && a.z !== b.z)) { edges.push(RoadPlan._freeEdge(a, b, [[a.x, a.z], ...(d.via || []), [b.x, b.z]], cls, { src: i })); return; }
			const k = v ? 0 : 2, e = this.dress({ a, b, v, cls, len: v ? b.z - a.z : b.x - a.x }, i);
			a.nbr[k] = b; a.edge[k] = e; b.nbr[k + 1] = a; b.edge[k + 1] = e;
			edges.push(e);
		});
	},

	// n.ctl: 'signal' | 'stop' | 'yield' | 'merge' | 'diverge' | 'right' | null. Where the atlas says nothing, the street of lower rank
	// stops; between equals ('right') whoever comes from the right goes first (CTB, art. 29, III, c).
	control(n) {
		const d = n.src === undefined ? {} : RoadAtlasData.nodes[n.src], rank = n.arms.map((a) => this.RANK[a.e.cls]), top = Math.max(...rank);
		const planned = n.src !== undefined && (d.ctl || n.arms.every((a) => a.e.src !== undefined));
		n.ctl = planned ? d.ctl || null : n.arms.length < 3 ? null : rank.every((r) => r === top) ? 'right' : 'stop';
		n.arms.forEach((a, i) => {
			a.wait = planned && a.e.src !== undefined ? !!d.minor && d.minor.includes(a.e.src) : !!n.ctl && n.ctl !== 'signal' && rank[i] < top;
			if (d.stages > 2) a.phase = i;                                     // (three stages: each street has its own turn, nobody crosses the others)
		});
		if (d.stages > 2) n.phases = n.arms.length;
	},
	banned(n, from, to) {
		const d = n.src === undefined ? null : RoadAtlasData.nodes[n.src];
		return !!(d && d.bans && d.bans.some(([a, b]) => a === from.e.src && b === to.e.src));
	},
	// Crossings of the arm `a` of node n: [{ c0, c1 }], metres from the node.
	crossings(n, a) {
		const d = a.e.src === undefined || n.src === undefined ? null : RoadAtlasData.edges[a.e.src];
		if (!d || !d.cw) return [];
		const end = d.a === n.src ? 0 : 1;
		return d.cw.filter((c) => c[0] === end).map(([, s, w]) => ({ c0: s - w / 2, c1: s + w / 2 }));
	},

	// ------------------------------------------------------------------ streets as polylines
	// Each street goes on from where the one before it ends, whichever way it was drawn.
	line(...ids) {
		const far = (p, q) => hypot(p[0] - q[0], p[1] - q[1]);
		return ids.map((id) => this._street(id)).reduce((out, P) => this._joined(out, P, far));
	},
	_street(id) {
		const D = RoadAtlasData, far = (p, q) => hypot(p[0] - q[0], p[1] - q[1]);
		const list = D.edges.filter((e) => e.st === id).map((e) => { const a = D.nodes[e.a], b = D.nodes[e.b]; return [[a.x, a.z], ...(e.via || []).map((p) => p.slice()), [b.x, b.z]]; });
		if (!list.length) throw new Error(`RoadAtlas: no street called ${id}`);
		return list.reduce((out, P) => this._joined(out, P, far));
	},
	_joined(A, B, far) {
		const last = (P) => P[P.length - 1];
		const fits = [[A, B], [A, B.slice().reverse()], [A.slice().reverse(), B], [A.slice().reverse(), B.slice().reverse()]];
		const [P, Q] = fits.reduce((best, f) => (far(last(f[0]), f[1][0]) < far(last(best[0]), best[1][0]) - 1e-6 ? f : best));
		return P.concat(far(last(P), Q[0]) < 0.05 ? Q.slice(1) : Q);
	},
};
