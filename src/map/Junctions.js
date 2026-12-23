// ============================================================================
// Junctions — where streets meet: the crosswalk, the stop line and the signal pole of each arm (RoadPlan: node.arms).
//
// Two junctions with no room between them for two crosswalks and a waiting car work as ONE: the link between them has no stop line and no
// signal (who is on it clears the junction), at most one crosswalk, in its middle, and both run on the same cycle, the link in the same phase
// at both ends. Before, each end painted its own crosswalk and stop line, one over the other.
//   arm.inner    the arm is such a link
//   arm.cross    [from, to]: its crosswalk, in u from the node along the arm (null: none)
//   arm.stop     u from the node to the middle of its stop line (null: nobody stops on this arm)
// Measures in metres, from the Brazilian traffic manual (CONTRAN, vol. IV): crosswalk 3.0 or wider, stop line 1.6 or more before it.
// ============================================================================
const Junctions = {
	GAP: 1.4,          // corner of the kerbs → crosswalk (the kerb is still turning there)
	WIDTH: 3,          // crosswalk
	LINE: 1.8,         // crosswalk → middle of the stop line
	CAR: 4.6,
	POLE: 0.6,         // kerb → middle of a pole

	get reach() { return this.GAP + this.WIDTH + this.LINE + 0.4; },         // corner → back edge of the stop line
	// Streets of the city and the asphalt roads that end in them; a favela alley, a dirt road or a viaduct has no crosswalk.
	_paved(e) { return RoadPlan.CLASS[e.cls].surface === 'asphalt' && e.cls !== 'fav' && !e.layer; },
	_cutAt(e, n) { return e.a === n ? e.cutA : e.cutB; },

	// Fills arm.inner / cross / stop. `lit(node)`: the node has signals (3 arms or more, in the city).
	build(nodes, lit) {
		for (const n of nodes) for (const a of n.arms) { a.inner = false; a.cross = null; a.stop = null; }
		for (const n of nodes) {
			if (!lit(n) || n.round) continue;
			for (const a of n.arms) {
				const e = a.e, far = a.to, free = e.len - this._cutAt(e, n) - this._cutAt(e, far);
				if (!this._paved(e)) continue;
				if (lit(far) && !far.round && free < 2 * this.reach + this.CAR) {
					a.inner = true;
					const mid = a.cut + free / 2;
					if (e.a === n && free >= this.WIDTH + 2 * this.GAP) a.cross = [mid - this.WIDTH / 2, mid + this.WIDTH / 2];      // (one for the link: the arm at its `a` end has it)
					continue;
				}
				const c0 = a.cut + this.GAP, c1 = c0 + this.WIDTH;
				if (e.len < c1 + this.LINE + 1) { a.stop = Math.min(a.cut + 0.4, e.len); continue; }      // (a stub: room for the line only)
				a.cross = [c0, c1];
				a.stop = c1 + this.LINE;
			}
		}
		this._pair(nodes);
	},

	// Junctions joined by links share the cycle, with the link in the same phase at both ends.
	_pair(nodes) {
		const seen = new Set();
		// (from the nodes of the grid: their phases are fixed, north-south 0 and east-west 1)
		for (const first of nodes.filter((n) => !n.gen).concat(nodes.filter((n) => n.gen))) {
			if (seen.has(first) || !first.arms.some((a) => a.inner)) continue;
			const group = [first];
			seen.add(first);
			for (let k = 0; k < group.length; k++) for (const a of group[k].arms) {
				if (!a.inner || seen.has(a.to)) continue;
				seen.add(a.to); group.push(a.to);
				if (a.to.gen) this._relabel(a.to, a.to.arms.find((b) => b.e === a.e), a.phase);
			}
			const phases = Math.max(...group.map((n) => n.phases));
			for (const n of group) { n.offset = first.offset; n.phases = phases; }
		}
	},
	// Swaps phase numbers in the node so that the arm gets `phase`.
	_relabel(n, arm, phase) {
		const was = arm.phase;
		if (was === phase) return;
		for (const a of n.arms) if (a.phase === was) a.phase = phase; else if (a.phase === phase) a.phase = was;
	},

	// The raised strips in the middle of the avenues, from crosswalk to crosswalk and through the bends (nodes of two arms), as closed
	// outlines with round noses. None where fewer than `min` u are left.
	medians(min = 6) {
		const out = [], seen = new Set(), hw = RoadPlan.CLASS.ave.median / 2;
		const wide = (e) => e.cls === 'ave' && !e.layer, bend = (n) => n.arms.length === 2 && !n.round && !n.uturn && n.arms.every((a) => wide(a.e));
		const nose = (n, a) => (n.uturn ? n.uturn.gap / 2 : n.round ? a.cut + 9.5 : a.cross ? a.cross[1] + 0.6 : a.cut + 1.5) + hw;
		for (const e0 of RoadPlan.edges) {
			if (!wide(e0) || seen.has(e0)) continue;
			// (back to where the strip starts, then forward)
			let n = e0.a, e = e0;
			const other = (m, f) => m.arms.find((a) => a.e !== f).e;
			while (bend(n) && other(n, e) !== e0) { e = other(n, e); n = e.a === n ? e.b : e.a; }
			const start = n, line = [], first = e;
			let link = false;
			for (;;) {
				seen.add(e);
				const P = e.a === n ? e.pts : e.pts.slice().reverse(), far = e.a === n ? e.b : e.a;
				line.push(...(line.length ? P.slice(1) : P));
				link = link || e.a.arms.concat(e.b.arms).some((a) => a.e === e && a.inner && a.cross);      // (the crosswalk of a short link is in the middle of it)
				n = far;
				if (!bend(n) || seen.has(other(n, e))) break;
				e = other(n, e);
			}
			if (link) continue;
			const axis = PolyKit.cut(line, nose(start, start.arms.find((a) => a.e === first)), nose(n, n.arms.find((a) => a.e === e)));
			if (PolyKit.length(axis) < min) continue;
			const Q = PolyKit.sample(axis, Infinity), side = (k) => Q.map((q) => [q.x + q.nx * hw * k, q.z + q.nz * hw * k]);
			const cap = (q, dir) => [-60, -30, 0, 30, 60].map((g) => { const a = Math.atan2(q.nz, q.nx) - Math.PI / 2 * dir + g * Math.PI / 180 * dir; return [q.x + Math.cos(a) * hw, q.z + Math.sin(a) * hw]; });
			out.push({ axis, poly: PolyKit.ccw([...side(-1), ...cap(Q[Q.length - 1], 1), ...side(1).reverse(), ...cap(Q[0], -1).reverse()]) });
		}
		return out;
	},

	// Point of an arm at s u from its node, along the street, and the way out of the junction there.
	at(n, a, s) {
		const e = a.e, out = e.a === n, p = RoadPlan.at(e, out ? s : e.len - s), k = out ? 1 : -1;
		return { x: p.x, z: p.z, dx: p.tx * k, dz: p.tz * k };
	},
	// Where the pole of an arm stands: on the sidewalk to the right of who arrives, between the crosswalk and the stop line. Null where even
	// there is asphalt.
	pole(n, a) {
		if (a.stop === null) return null;
		const base = a.cross ? a.cross[1] : a.cut;
		for (const s of [base + 0.7, base + 2.2]) {
			const p = this.at(n, a, s), x = p.x - p.dz * (a.hw + this.POLE), z = p.z + p.dx * (a.hw + this.POLE);
			if (!RoadPlan.onAsphalt(x, z, 0.3)) return { x, z, dx: p.dx, dz: p.dz };
		}
		return null;
	},
};
