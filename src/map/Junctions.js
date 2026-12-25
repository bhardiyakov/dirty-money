// ============================================================================
// Junctions — where streets meet: the crosswalk, the stop line and the signal poles of each arm (RoadPlan: node.arms). Who goes first and
// where people cross come from the road atlas (RoadAtlas.control, RoadAtlas.crossings); here they get their place on the asphalt.
//   arm.cross    [from, to]: its crosswalk, in u from the node along the arm (null: none)
//   arm.give     what whoever arrives by it finds: 'signal' | 'stop' | 'yield' (null: goes first, or nobody arrives)
//   arm.stop     u from the node to the middle of its stop line or "give way" line (null: none)
// Measures in metres, from the Brazilian traffic manual (CONTRAN, vol. IV): crosswalk 3.0 or wider, stop line 1.6 or more before it; without
// a crosswalk, 1.0 or more before the street that crosses.
// ============================================================================
const Junctions = {
	GAP: 1.4,          // corner of the kerbs → crosswalk (the kerb is still turning there)
	LINE: 1.8,         // crosswalk → middle of the stop line
	EDGE: 1.2,         // street that crosses → middle of the stop line, where there is no crosswalk
	LINK: 30,          // two signals with less street than this between them run on the same cycle

	// Does somebody arrive at (or leave from) node n by its arm a?
	arrives(n, a) { const w = a.e.oneway; return !w || (w > 0 ? a.e.b === n : a.e.a === n); },
	leaves(n, a) { const w = a.e.oneway; return !w || (w > 0 ? a.e.a === n : a.e.b === n); },
	// Which way is arm b for whoever arrives by arm a: 'straight' | 'right' | 'left'? Straight on is the street that turns the least of the
	// ones that cars leave by (less than 46°: at the end of a street there is none); the others are to its right or to its left.
	turn(n, a, b) {
		const ways = a.ways || (a.ways = this._ways(n, a));
		return ways[b.idx];
	},
	_ways(n, a) {
		// (+ to the left)
		const angle = (b) => (b === a ? Math.PI : Math.atan2(a.dz * b.dx - a.dx * b.dz, -(a.dx * b.dx + a.dz * b.dz))), A = n.arms.map(angle);
		let on = -1;
		n.arms.forEach((b, i) => { if (b !== a && Math.abs(A[i]) < 0.8 && this.leaves(n, b) && !RoadAtlas.banned(n, a, b) && (on < 0 || Math.abs(A[i]) < Math.abs(A[on]))) on = i; });
		const base = on < 0 ? 0 : A[on];
		return A.map((g, i) => (i === on ? 'straight' : on < 0 && Math.abs(g) < 0.6 ? 'straight' : g > base ? 'left' : 'right'));
	},

	build(nodes) {
		for (const n of nodes) for (const a of n.arms) {
			const far = a.to.arms.find((b) => b.e === a.e), room = a.e.len - far.cut - 0.6;
			a.cross = this._crossing(n, a);
			a.give = this._give(n, a);
			a.stop = a.give && !n.round ? Math.max(a.cut + 0.3, Math.min(a.cross ? a.cross[1] + this.LINE : a.cut + this.EDGE, room)) : null;
			a.cw = null;                                                       // (its crosswalk: CityGrid._buildIntersections)
		}
		this._coordinate(nodes);
	},
	_crossing(n, a) {
		if (n.mid) return [-n.mid / 2, n.mid / 2];                             // (between two junctions: the node is the middle of the crosswalk)
		const C = RoadAtlas.crossings(n, a)[0];
		if (!C) return null;
		const c0 = Math.max(C.c0, a.cut + this.GAP);
		return [c0, c0 + C.c1 - C.c0];
	},
	_give(n, a) {
		if (!this.arrives(n, a)) return null;
		if (n.round) return 'yield';
		if (n.ctl === 'signal') return 'signal';
		return a.wait ? (n.ctl === 'stop' ? 'stop' : 'yield') : null;
	},

	// Stages of the signal in which cars drive over the crosswalk of an arm: its own, and the ones of whoever comes out of the junction
	// straight on by it (who turns into it gives way to people: CTB, art. 38).
	stages(n, a) {
		const S = new Set([a.phase]);
		for (const i of n.arms) if (i !== a && -(i.dx * a.dx + i.dz * a.dz) > 0.82 && this.arrives(n, i) && this.leaves(n, a) && !RoadAtlas.banned(n, i, a)) S.add(i.phase);
		return [...S];
	},

	// Signals next to each other run on the same cycle, with the street between them in the same stage at both ends: who gets through the
	// first one finds the second one open.
	_coordinate(nodes) {
		const seen = new Set(), lit = nodes.filter((n) => n.ctl === 'signal');
		// (from the nodes of the grid: their stages are fixed, north-south 0 and east-west 1)
		for (const first of lit.filter((n) => !n.gen).concat(lit.filter((n) => n.gen))) {
			if (seen.has(first)) continue;
			seen.add(first);
			const group = [first];
			for (let k = 0; k < group.length; k++) for (const a of group[k].arms) {
				const n = a.to, b = n.arms.find((o) => o.e === a.e);
				if (seen.has(n) || n.ctl !== 'signal' || n.phases !== first.phases || a.e.len - a.cut - b.cut > this.LINK) continue;
				seen.add(n); group.push(n);
				n.offset = first.offset;
				if (n.gen) this._relabel(n, b, a.phase);
			}
		}
	},
	// Swaps stage numbers in the node so that the arm gets `phase`.
	_relabel(n, arm, phase) {
		const was = arm.phase;
		if (was === phase) return;
		for (const a of n.arms) if (a.phase === was) a.phase = phase; else if (a.phase === phase) a.phase = was;
	},

	// Where the median of an avenue ends on the way to node n by its arm a, in u from the node.
	nose(n, a) { return n.uturn ? n.uturn.gap / 2 : n.round ? a.cut + 9.5 : a.cross ? a.cross[1] + 0.6 : a.cut + 1.5; },
	// The raised strips in the middle of the avenues, as closed outlines with round noses: from crosswalk to crosswalk, through the bends
	// and past the side streets that only take right turns (`through`). None where fewer than `min` u are left.
	medians(min = 6) {
		const out = [], seen = new Set(), hw = RoadPlan.CLASS.ave.median / 2, end = (n, e) => this.nose(n, n.arms.find((a) => a.e === e)) + hw;
		for (const e0 of RoadPlan.edges) {
			if (!this._wide(e0) || seen.has(e0)) continue;
			// (back to where the strip starts, then forward)
			let n = e0.a, e = e0;
			for (let next = this.through(n, e); next && next !== e0; next = this.through(n, e)) { e = next; n = e.a === n ? e.b : e.a; }
			const start = n, line = [], first = e;
			for (;;) {
				seen.add(e);
				const P = e.a === n ? e.pts : e.pts.slice().reverse();
				line.push(...(line.length ? P.slice(1) : P));
				n = e.a === n ? e.b : e.a;
				const next = this.through(n, e);
				if (!next || seen.has(next)) break;
				e = next;
			}
			const axis = PolyKit.cut(line, end(start, first), end(n, e));
			if (PolyKit.length(axis) < min) continue;
			const Q = PolyKit.sample(axis, Infinity), side = (k) => Q.map((q) => [q.x + q.nx * hw * k, q.z + q.nz * hw * k]);
			const cap = (q, dir) => [-60, -30, 0, 30, 60].map((g) => { const a = Math.atan2(q.nz, q.nx) - Math.PI / 2 * dir + g * Math.PI / 180 * dir; return [q.x + Math.cos(a) * hw, q.z + Math.sin(a) * hw]; });
			out.push({ axis, poly: PolyKit.ccw([...side(-1), ...cap(Q[Q.length - 1], 1), ...side(1).reverse(), ...cap(Q[0], -1).reverse()]) });
		}
		return out;
	},
	_wide(e) { return e.cls === 'ave' && !e.layer; },
	// The street by which the median of `e` goes on past node n (null: it ends there): the other half of the avenue, when no movement that
	// the atlas allows gets across.
	through(n, e) {
		const W = n.arms.filter((a) => this._wide(a.e));
		if (W.length !== 2 || n.round || n.uturn || n.mid || n.ctl === 'signal') return null;
		const [a, b] = W, ax = b.dx - a.dx, az = b.dz - a.dz, left = (o) => ax * o.dz - az * o.dx > 0;      // (looking from a to b)
		for (const i of n.arms) for (const o of n.arms) {
			if (i === o || (W.includes(i) && W.includes(o)) || !this.arrives(n, i) || !this.leaves(n, o) || RoadAtlas.banned(n, i, o)) continue;
			// (whoever goes from a to b has the streets on the right at hand, and from b to a the ones on the left)
			const near = i === a ? !left(o) : i === b ? left(o) : o === b ? !left(i) : o === a ? left(i) : left(i) === left(o);
			if (!near) return null;
		}
		return a.e === e ? b.e : a.e;
	},

	// Point of an arm at s u from its node, along the street, and the way out of the junction there.
	at(n, a, s) {
		const e = a.e, out = e.a === n, p = RoadPlan.at(e, out ? s : e.len - s), k = out ? 1 : -1;
		return { x: p.x, z: p.z, dx: p.tx * k, dz: p.tz * k };
	},

	// THE SIGNAL POLES, one per corner. Corner i, between arm i and the next one counter-clockwise, is on the right of whoever arrives by
	// arm i: the pole there has the signal of that arm over its lanes (nothing when nobody arrives by it) and the pedestrian signals of the
	// crosswalks that start at the corner, each one facing whoever waits on the other side.
	//   { x, z, phase (null: no vehicle signal), fx, fz (where it faces), reach (pole → over the lanes), peds: [{ cw, fx, fz }], sx, sz }
	// places: the tests a place has to pass, (x, z) → boolean, the best one first.
	poles(n, places) {
		const across = (a, k) => ({ cw: a.cw, fx: a.dz * k, fz: -a.dx * k });      // (1: from the left side of the arm to the right one)
		return n.arms.map((a, i) => {
			const b = n.arms[(i + 1) % n.arms.length], peds = [...(a.cw ? [across(a, 1)] : []), ...(b.cw ? [across(b, -1)] : [])], cars = a.give === 'signal';
			if (!cars && !peds.length) return null;
			const p = cars || a.cw ? this._spot(n, a, 1, places) : this._spot(n, b, -1, places);
			return p && { x: p.x, z: p.z, phase: cars ? a.phase : null, fx: p.dx, fz: p.dz, reach: p.off + (cars ? this._over(n, a) : 0), peds, sx: Math.sign(p.x - n.x) || 1, sz: Math.sign(p.z - n.z) || 1 };
		}).filter(Boolean);
	},
	// Beside an arm (side 1: on its left, −1: on its right): past the crosswalk of whoever waits at the stop line, else before it.
	_spot(n, a, side, places) {
		const C = a.cross, along = n.mid ? [C[1] + 0.7] : C ? [C[0] - 0.7, C[1] + 0.7, C[1] + 2.2] : [a.cut + 1, a.cut + 2.4, a.cut + 4];
		for (const fits of places) for (const s of along) for (const off of [0.6, 1.1, 1.7, 2.4, 3.1]) {
			const p = this.at(n, a, s), d = (a.hw + off) * side, x = p.x - p.dz * d, z = p.z + p.dx * d;
			if (fits(x, z)) return { x, z, off, dx: p.dx, dz: p.dz };
		}
		return null;
	},
	// Kerb → the middle of the two lanes next to it by which cars arrive.
	_over(n, a) {
		const lanes = (a.e.b === n ? a.e.sec.fwd : a.e.sec.back).slice(-2);
		return Math.min(4.5, a.hw - lanes.reduce((sum, l) => sum + l.o, 0) / lanes.length);
	},
};
