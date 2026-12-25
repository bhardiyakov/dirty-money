// ============================================================================
// RoadMarks — the PAINT on the asphalt, read from the cross-section the road atlas gives each street (RoadAtlas.profile: e.sec.strips), in
// the Brazilian pattern (CONTRAN manual, vol. IV) and the way the streets of Rio wear it:
//   same way         white broken line between two lanes, unbroken for the last 15 m before a signal
//   opposite ways    yellow line, broken along the block and unbroken on the way to a junction; double and unbroken on roads and hills
//   bus lane         unbroken white line with a blue one beside it, on the side of the buses (the BRS corridors); short marks for the last
//                    30 m of the block, where whoever turns right may enter
//   edge             unbroken white line along shoulders, medians, barriers and parked cars; none along the kerb of a street
//   needle           the edge line of the expressway goes on in short marks across its mouth; the wedge between the two roads is hatched
//   filling station  so does the edge line of a highway across the two mouths of its forecourt
//   roundabout       broken circle between its two lanes, the "give way" line at each entry, a hatched wedge between who enters and who leaves
//   junction         what the arm finds there (Junctions: arm.cross, arm.give, arm.stop): crosswalk, stop line with PARE, "give way" line with
//                    its triangle, an arrow per lane at the signals and, where two avenues meet, the yellow box nobody may stop in
// All of it goes into the `decal` batch of StreetDetail, blended over the asphalt in the order it is laid: one mark never fights another for
// the same depth, and the wear laid before stays under. The bridges and the viaducts get theirs at the height of the deck.
// ============================================================================

const RoadMarks = {
	STOP: 0.4,                // stop line
	BAR: [0.4, 0.5],          // crosswalk: bar, gap (RoadArt draws four of them in the cell `zebra`)
	SOLID: 15,                // unbroken stretch before a junction
	ENTER: 30,                // stretch of the bus lane where whoever turns right may enter
	HATCH: [0.45, 1.6],       // hatched area: bar, gap
	Y: 0.036,

	// Broken lines by the speed of the street: [mark, gap].
	dash(kmh) { return kmh < 60 ? [2, 4] : kmh < 80 ? [3, 6] : [3, 9]; },

	build(D) {
		this.D = D;
		this.stats = { lines: 0, crosswalks: 0, stops: 0, gives: 0, arrows: 0, words: 0, boxes: 0, gores: 0 };
		this._mouths = new Map();
		for (const n of CityGrid.intersections) this._needles(n);
		for (const b of CityGrid.blocks) for (const m of b.mouths || []) this._mouths.set(m.edge, (this._mouths.get(m.edge) || []).concat(m));
		for (const e of RoadPlan.edges) if (this.painted(e)) this._street(e);
		for (const cw of CityGrid.crosswalks) if (!cw.bare) this._crosswalk(cw);
		for (const n of CityGrid.intersections) {
			if (n.round) this._roundabout(n);
			if (n.signal && !n.gen && n.arms.filter((a) => a.e.cls === 'ave').length > 2) this._box(n);
			for (const a of n.arms) if (a.stop !== null && this.painted(a.e)) this._approach(n, a);
		}
	},
	painted(e) { return RoadPlan.CLASS[e.cls].surface === 'asphalt' || e.cls === 'bridge' || e.cls === 'via'; },

	// ------------------------------------------------------------------ lines along a street
	// The lines of a street, from its left to its right:
	//   r      metres to the right of its axis (a → b)
	//   kind   'lane' | 'bus' | 'opposite' | 'edge'
	//   flow   whom it serves: 1 who goes from a to b, -1 from b to a, 0 both
	//   dash   [mark, gap] (null: unbroken); enter: short marks at the end of the block
	lines(e) {
		const S = e.sec.strips, w = e.kmh < 80 ? 0.12 : 0.16, dash = this.dash(e.kmh), out = [];
		const runs = (s) => s.kind === 'lane' || s.kind === 'bus_lane', add = (r, kind, flow, more = {}) => out.push({ r, kind, flow, ink: 'lineW', w, dash: null, enter: false, ...more });
		for (let i = 0; i + 1 < S.length; i++) {
			const p = S[i], q = S[i + 1], r = p.r1;
			if (runs(p) && runs(q)) {
				if (p.flow !== q.flow) {
					if (e.sec.id === 'rural' || e.sec.id === 'hill') for (const k of [-0.11, 0.11]) add(r + k, 'opposite', 0, { ink: 'lineY' });
					else add(r, 'opposite', 0, { ink: 'lineY', dash });
				} else if (p.kind !== q.kind) {
					const k = q.kind === 'bus_lane' ? 1 : -1, lanes = p.flow > 0 ? e.sec.fwd : e.sec.back, enter = lanes[lanes.length - 1].bus;
					add(r - k * 0.1, 'bus', p.flow, { w: 0.2, enter });
					add(r + k * 0.13, 'bus', p.flow, { w: 0.22, ink: 'lineB', enter });
				} else add(r, 'lane', p.flow, { dash });
			} else if (runs(p) !== runs(q)) {
				const lane = runs(p) ? p : q, side = runs(p) ? q : p, k = runs(p) ? 1 : -1, next = S[runs(p) ? i + 2 : i - 1];
				if (side.kind === 'median' || side.kind === 'barrier') add(r - k * (side.kind === 'median' ? 0.25 : 0.15), 'edge', lane.flow, { middle: true });
				else if (side.kind === 'edge' && next && next.kind === 'barrier') add(r, 'edge', lane.flow, { middle: true });
				else if (side.kind === 'shoulder' || (side.kind === 'edge' && e.layer) || (side.kind === 'parking' && e.kmh > 30)) add(r, 'edge', lane.flow);
			}
		}
		return out;
	},
	_street(e) {
		const A = this._arm(e, e.a), B = this._arm(e, e.b), mouth = this._mouths.get(e);
		for (const L of this.lines(e)) {
			const s0 = this._start(e.a, A, L, L.flow <= 0), s1 = e.len - this._start(e.b, B, L, L.flow >= 0);
			if (s1 - s0 < 1.5) continue;
			this.stats.lines++;
			// the mouth of a needle or of a forecourt: the edge line on that side goes on in short marks
			const gaps = L.kind === 'edge' && !L.middle && mouth ? mouth.filter((m) => Math.sign(m.side) === Math.sign(L.r)).sort((a, b) => a.s0 - b.s0) : [];
			if (gaps.length) {
				let from = s0;
				for (const g of gaps) { this.line(e, L, from, g.s0); this._broken(e, L, g.s0, g.s1, [2, 2]); from = g.s1; }
				this.line(e, L, from, s1);
				continue;
			}
			// what changes on the way to a junction: only for who arrives there
			const near = (arm, arrives) => (!arrives || arm.stop === null ? 0 : L.enter ? (this._turns(arm).R ? this.ENTER : 0) : L.dash && (L.kind === 'opposite' || arm.give === 'signal') ? this.SOLID : 0);
			const a = Math.min(s1, s0 + near(A, L.flow <= 0)), b = Math.max(a, s1 - near(B, L.flow >= 0));
			const ends = L.enter ? (p, q) => this._broken(e, L, p, q, [1, 1]) : (p, q) => this.line(e, L, p, q);
			if (L.dash && b - a < 8 && (a > s0 || b < s1)) { this.line(e, L, s0, s1); continue; }
			if (a > s0) ends(s0, a);
			if (b < s1) ends(b, s1);
			if (L.dash) this._broken(e, L, a, b, L.dash); else this.line(e, L, a, b);
		}
		this._busWords(e);
	},
	_arm(e, n) { return n.arms.find((a) => a.e === e); },
	// Where a line of the arm starts, in u from the node: at the stop line for the ones of who arrives, past the crosswalk for the others, off
	// the junction where there is neither; at the node itself where the street just goes on.
	_start(n, a, L, arrives) {
		if (n.arms.length === 1) return (n.head || 0) + 0.6;
		if (L.middle && a.e.cls === 'ave') return this._goesOn(n, a, L) ? 0 : Junctions.nose(n, a) + 0.4;
		if (a.e.cls === 'ramp') { const m = this._mouths.get(a); return m ? m[L.r < 0 ? 0 : 1] : a.cut + 0.6; }
		if (this._goesOn(n, a, L)) return 0;
		if (n.round) return a.cut + (L.kind === 'opposite' ? this.WEDGE + 0.6 : 1.2);
		if (arrives && a.stop !== null) return a.stop + this.STOP / 2 + 0.1;
		return (a.cross ? a.cross[1] : a.cut) + 0.6;
	},
	// Does the line go on past the node? On a bend, always; past a side street, the ones between lanes, and the edges where nobody comes in.
	_goesOn(n, a, L) {
		if (n.round || n.mid || n.signal) return false;
		if (n.uturn) return !L.middle;
		if (n.arms.length === 2) return true;
		const b = this._ahead(n, a);
		if (!b || a.cross || a.give || b.give || L.kind === 'opposite') return false;
		if (L.middle && a.e.cls === 'ave') return Junctions.through(n, a.e) !== null;
		if (L.kind !== 'edge' || L.middle) return true;
		const right = (a.e.a === n ? L.r : -L.r) > 0;                          // (of who leaves by the arm)
		return !n.arms.some((o) => o !== a && o !== b && (o.dx * a.dz - o.dz * a.dx > 0) === right) || a.e.cls === 'exp';
	},
	// The arm by which the street of `a` goes on past the node: on a bend the other one, at a junction the one straight ahead that is alike.
	_ahead(n, a) {
		if (n.arms.length === 2) return n.arms.find((o) => o !== a);
		return n.arms.find((o) => o !== a && o.e.cls === a.e.cls && o.e.w === a.e.w && !o.e.oneway === !a.e.oneway && o.dx * a.dx + o.dz * a.dz < -0.9) || null;
	},
	// Point of a street and the direction to its right there, mitred where the street bends (at a node it goes on past, too: the lines of the
	// two streets meet).
	_frame(e, s) {
		const P = RoadPlan.at(e, s), H = 0.05, over = (n) => (n.round ? null : this._ahead(n, this._arm(e, n)));
		const p = RoadPlan.at(e, Math.max(0, s - H)), q = RoadPlan.at(e, Math.min(e.len, s + H));
		let ptx = p.tx, ptz = p.tz, qtx = q.tx, qtz = q.tz;
		if (s < H) { const o = over(e.a); if (o) { ptx = -o.dx; ptz = -o.dz; } }
		if (s > e.len - H) { const o = over(e.b); if (o) { qtx = o.dx; qtz = o.dz; } }
		let tx = ptx + qtx, tz = ptz + qtz;
		const l = Math.hypot(tx, tz);
		if (l < 0.2) { tx = ptx; tz = ptz; } else { tx /= l; tz /= l; }
		const k = 1 / Math.max(0.5, tx * ptx + tz * ptz);
		return { x: P.x, z: P.z, rx: tz * k, rz: -tx * k, s };
	},
	// Height of the paint at s u along a street: on the ground, on the deck of a bridge or of a viaduct (WorldBuilder._bridges, _viaducts).
	_y(e, x, z, s) { return e.cls === 'bridge' ? Relief.deck(x, z) + 0.235 : e.cls === 'via' ? RoadPlan.rampH(e, s) + 0.035 : this.Y; },
	// Unbroken line from s0 to s1 (L: r, w, ink).
	line(e, L, s0, s1) {
		if (s1 - s0 < 0.05) return;
		// (in pieces: at the bends of the street, where the ramp of a deck changes, and never so long that a slope shows)
		const deck = e.cls === 'bridge', S = [s0], cuts = Array.from(e.cum).slice(1, -1);
		if (e.cls === 'via') cuts.push(e.ramp, e.len - e.ramp);
		if (deck) for (let s = e.cutA + 4; s < e.len; s += 4) cuts.push(s);
		const to = (s) => { const a = S[S.length - 1], n = Math.max(1, Math.ceil((s - a) / 8)); for (let k = 1; k <= n; k++) S.push(a + (s - a) * k / n); };
		for (const s of cuts.sort((p, q) => p - q)) if (s > S[S.length - 1] + 0.2 && s < s1 - 0.2) to(s);
		to(s1);
		const F = S.map((s) => this._frame(e, s)), at = (f, d) => { const r = L.r + d, x = f.x + f.rx * r, z = f.z + f.rz * r; return [x, this._y(e, x, z, f.s), z]; };
		// (the cell of a line is half paint, half margin)
		for (let i = 0; i + 1 < F.length; i++) this._quad(L.ink, at(F[i + 1], -L.w), at(F[i + 1], L.w), at(F[i], -L.w), at(F[i], L.w), (S[i + 1] - S[i]) / 8, S[i], e.cls === 'via');
	},
	// Broken line from s0 to s1, with the same rest at both ends.
	_broken(e, L, s0, s1, [on, gap]) {
		const n = Math.floor((s1 - s0 - gap + 0.01) / (on + gap)), pad = (s1 - s0 - n * (on + gap) + gap) / 2;
		for (let i = 0; i < n; i++) { const s = s0 + pad + i * (on + gap); this.line(e, L, s, s + on); }
	},
	// Four corners seen from above with the way of the line upwards: far left, far right, near left, near right.
	_quad(name, a, b, c, d, part = 1, at = 0, high = false) {
		const [u0, v0, u1, v1] = RoadArt.DECAL[name], h = (v1 - v0) * Math.min(1, part), v = v0 + (v1 - v0 - h) * ((at * 0.37) % 1);
		this.D.W._batch(high ? 'xdecal' : 'decal', c[0], c[2]).quad(a, b, c, d, [0, 1, 0], [[u0, v], [u1, v], [u0, v + h], [u1, v + h]]);
	},
	// A mark at s u from the node along the arm and o u to the right of who arrives by it, read by them.
	_mark(n, a, name, s, o, hw, hl) {
		const p = Junctions.at(n, a, s), x = p.x - p.dz * o, z = p.z + p.dx * o;
		this.D.decal(name, x, z, -p.dx, -p.dz, hw, hl, this._y(a.e, x, z, a.e.a === n ? s : a.e.len - s));
	},

	// ------------------------------------------------------------------ junctions
	// White bars along the traffic, over the whole width of the street.
	_crosswalk(cw) {
		const o = cw.axis === 'o', x = cw.axis === 'x', [on, gap] = this.BAR, step = on + gap;
		const cx = o ? cw.cx : (cw.x0 + cw.x1) / 2, cz = o ? cw.cz : (cw.z0 + cw.z1) / 2, ux = o ? cw.ux : x ? 1 : 0, uz = o ? cw.uz : x ? 0 : 1;
		const hl = o ? cw.hl : (x ? cw.x1 - cw.x0 : cw.z1 - cw.z0) / 2, hd = o ? cw.hd : (x ? cw.z1 - cw.z0 : cw.x1 - cw.x0) / 2, n = Math.floor((2 * hl - 0.2) / step);
		const [u0, v0, u1, v1] = RoadArt.DECAL.zebra, y = this.Y, P = (a, b) => [cx + ux * a - uz * b, y, cz + uz * a + ux * b];
		for (let k = 0; k < n; k += 4) {
			const m = Math.min(4, n - k), a = (k - n / 2) * step, b = a + m * step, u = u0 + (u1 - u0) * m / 4;
			this.D.W._batch('decal', cx, cz).quad(P(a, hd), P(b, hd), P(a, -hd), P(b, -hd), [0, 1, 0], [[u0, v0], [u, v0], [u0, v1], [u, v1]]);
		}
		this.stats.crosswalks++;
	},
	// The lanes by which cars arrive at the node by the arm, and the stretch they take across the street: [from, to] to the right of who drives.
	_lanes(n, a) { return a.e.b === n ? a.e.sec.fwd : a.e.sec.back; },
	_half(n, a) { const L = this._lanes(n, a); return [a.e.oneway ? 0.3 - a.hw : L[0].o - L[0].w / 2 + 0.1, a.hw - 0.3]; },
	// Where whoever arrives by the arm may go: straight on, to the right, to the left.
	_turns(a) {
		const n = a.e.a === a.to ? a.e.b : a.e.a, T = { S: false, R: false, L: false };
		for (const b of n.arms) if (b !== a && Junctions.leaves(n, b) && !RoadAtlas.banned(n, a, b)) T[{ straight: 'S', right: 'R', left: 'L' }[Junctions.turn(n, a, b)]] = true;
		return T;
	},
	// What is painted for who arrives by an arm.
	_approach(n, a) {
		const lanes = this._lanes(n, a), [o0, o1] = this._half(n, a), wide = o1 - o0;
		if (a.give === 'yield') {                                              // the "give way" line, and its triangle on the ground
			const k = Math.max(1, Math.floor((wide + 0.5) / 1)), pad = (wide - k + 0.5) / 2;
			for (let i = 0; i < k; i++) this._mark(n, a, 'paint', a.stop, o0 + pad + i + 0.25, 0.25, 0.15);
			for (const l of lanes) if (this._room(n, a) > 9) this._mark(n, a, 'give', a.stop + 4.2, l.o, 0.8, 1.8);
			this.stats.gives++;
			return;
		}
		this._mark(n, a, 'paint', a.stop, (o0 + o1) / 2, wide / 2, this.STOP / 2);
		this.stats.stops++;
		if (n.mid) return;
		if (a.give === 'stop') {
			if (this._room(n, a) > 6) for (const l of lanes) { this._mark(n, a, 'pare', a.stop + 3.2, l.o, Math.min(1.15, l.w / 2 - 0.3), 1.3); this.stats.words++; }
			return;
		}
		// an arrow per lane: straight on from all of them, to the right from the last one, to the left from the first one
		const T = this._turns(a), N = lanes.length;
		if (this._room(n, a) < 14 || (N < 2 && T.S && T.R && T.L)) return;
		lanes.forEach((l, i) => {
			const left = T.L && (T.S ? i === 0 : i < N / 2 || !T.R), right = T.R && (T.S ? i === N - 1 : i >= N / 2 || N === 1 || !T.L), k = (T.S ? 'S' : '') + (right ? 'R' : '') + (left ? 'L' : '');
			if (k) { this._mark(n, a, 'arrow' + k, a.stop + 7, l.o, 0.75, 2.5); this.stats.arrows++; }
		});
	},
	// Street left behind the stop line of the arm, up to what the other end has there.
	_room(n, a) { const b = this._arm(a.e, a.to); return a.e.len - a.stop - Math.max(b.cut, b.stop || 0, b.cross ? b.cross[1] : 0); },
	// ÔNIBUS in the bus lanes: where the block starts and every 90 m.
	_busWords(e) {
		for (const [lanes, k] of [[e.sec.fwd, 1], [e.sec.back, -1]]) for (const l of lanes) {
			if (!l.bus) continue;
			const [from, to] = k > 0 ? [e.a, e.b] : [e.b, e.a], A = this._arm(e, from), B = this._arm(e, to), s0 = (A.cross ? A.cross[1] : A.cut) + 9, s1 = e.len - (B.stop || B.cut) - this.ENTER / 2;
			for (let s = s0; s < Math.max(s1, s0 + 1) && s < e.len - B.cut - 8; s += 90) {
				const f = this._frame(e, k > 0 ? s : e.len - s), x = f.x + f.rx * l.o * k, z = f.z + f.rz * l.o * k, L = Math.hypot(f.rx, f.rz);
				this.D.decal('onibusW', x, z, -f.rz / L * k, f.rx / L * k, 1.25, 1.3, this._y(e, x, z, f.s)); this.stats.words++;
			}
		}
	},
	// Yellow box: crossed lines over the area two avenues share.
	_box(n) {
		const x0 = n.x - n.hwNS + 0.6, x1 = n.x + n.hwNS - 0.6, z0 = n.z - n.hwEW + 0.6, z1 = n.z + n.hwEW - 0.6;
		const C = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], step = 2.6;
		C.forEach((p, i) => this._segment(p, C[(i + 1) % 4], 'lineY'));
		for (const s of [1, -1]) {                                              // (z = s x + c, inside the box)
			const c0 = s > 0 ? z0 - x1 : z0 + x0, c1 = s > 0 ? z1 - x0 : z1 + x1, k = Math.floor((c1 - c0) / (step * Math.SQRT2));
			for (let i = 0; i < k; i++) {
				const c = c0 + (c1 - c0) * (i + 0.5) / k, xa = Math.max(x0, Math.min((z0 - c) / s, (z1 - c) / s)), xb = Math.min(x1, Math.max((z0 - c) / s, (z1 - c) / s));
				if (xb - xa > 0.6) this._segment([xa, s * xa + c], [xb, s * xb + c], 'lineY');
			}
		}
		this.stats.boxes++;
	},
	// Straight line on the ground, from p to q.
	_segment(p, q, ink, w = 0.12) {
		const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz), k = Math.max(1, Math.ceil(l / 8)), nx = -dz / l * w, nz = dx / l * w, y = this.Y;
		for (let i = 0; i < k; i++) {
			const a = [p[0] + dx * i / k, p[1] + dz * i / k], b = [p[0] + dx * (i + 1) / k, p[1] + dz * (i + 1) / k];
			this._quad(ink, [b[0] + nx, y, b[1] + nz], [b[0] - nx, y, b[1] - nz], [a[0] + nx, y, a[1] + nz], [a[0] - nx, y, a[1] - nz], l / k / 8, i * 3 + p[0]);
		}
	},
	// Hatched area between two lines given point by point (P[i] faces Q[i], about 0.5 u apart along them): bars at 45°, white or yellow.
	_hatch(P, Q, ink) {
		const y = this.Y, [on, gap] = this.HATCH, len = P.reduce((L, p, i) => L.concat(i ? L[i - 1] + (Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1])) / 2 : 0), []), total = len[len.length - 1];
		const on1 = (L, s) => { let i = 1; while (i < len.length - 1 && len[i] < s) i++; const t = Math.max(0, Math.min(1, (s - len[i - 1]) / (len[i] - len[i - 1] || 1))); return [L[i - 1][0] + (L[i][0] - L[i - 1][0]) * t, L[i - 1][1] + (L[i][1] - L[i - 1][1]) * t]; };
		for (let s = 0.3; s < total - 0.3; s += on + gap) {
			const p = on1(P, s), wide = Math.hypot(p[0] - on1(Q, s)[0], p[1] - on1(Q, s)[1]), t = Math.min(total, s + wide);
			if (wide < 0.35 || t + on > total) continue;
			const a = on1(P, s), b = on1(P, s + on), c = on1(Q, t), d = on1(Q, t + on), up = (v) => [v[0], y, v[1]];
			this._quad(ink, up(b), up(d), up(a), up(c), 0.2, s);
		}
		this.stats.gores++;
	},

	// ------------------------------------------------------------------ needles
	// Where a needle leaves an expressway: how far from the node each of its edge lines comes out past the edge line of the expressway, the
	// stretch of that line the cars cross, and the wedge between the two roads, hatched up to where they part.
	_needles(n) {
		const main = n.arms.filter((a) => a.e.cls === 'exp');
		if (main.length < 2) return;
		for (const r of n.arms) {
			if (r.e.cls !== 'ramp') continue;
			const m = main.reduce((best, a) => (a.dx * r.dx + a.dz * r.dz > best.dx * r.dx + best.dz * r.dz ? a : best)), road = this._onward(n, m, r.e.len);
			const side = Math.sign(m.dx * r.dz - m.dz * r.dx) || 1, border = m.hw - 0.9;                    // (1: the needle is on the left of who leaves by m)
			const axis = (s) => { const q = road.find((o) => s < o.from + o.arm.e.len) || road[road.length - 1]; return Junctions.at(q.node, q.arm, Math.max(0, s - q.from)); };
			// of a point beside the needle: along the expressway and across it, towards the needle
			const local = (p) => {
				let s = 0, near = Infinity;
				for (const { arm: { e }, node, from } of road) { const q = RoadPlan.project(e, p[0], p[1]); if (q.d < near) { near = q.d; s = from + (e.a === node ? q.s : e.len - q.s); } }
				const o = axis(s);
				return [s, ((p[0] - o.x) * -o.dz + (p[1] - o.z) * o.dx) * side];
			};
			const beside = (s, o) => { const p = Junctions.at(n, r, s); return [p.x - p.dz * o, p.z + p.dx * o]; };      // (o: to the left of who leaves by the needle)
			const edge = r.e.sec.fwd[0].w / 2, out = (o) => { for (let s = 0; s < r.e.len; s += 0.5) if (local(beside(s, o))[1] > border + 0.15) return s; return r.e.len; };
			const near = -side * edge, far = side * edge, sn = out(near), sf = out(far);                      // (near: its edge line on the side of the expressway)
			const leftOfNeedle = r.e.a === n ? 1 : -1;                                                        // (its axis runs away from the node: its left is the left of who leaves)
			this._mouths.set(r, leftOfNeedle * near > 0 ? [sn, sf] : [sf, sn]);
			const from = local(beside(sf, far))[0], to = local(beside(sn, near))[0];
			for (const { arm: { e }, node, from: at } of road) {
				const a = Math.max(0, from - at), b = Math.min(e.len, to - at), ahead = e.a === node;
				if (b - a < 0.5) continue;
				if (!this._mouths.has(e)) this._mouths.set(e, []);
				this._mouths.get(e).push({ side: ahead ? -side : side, s0: ahead ? a : e.len - b, s1: ahead ? b : e.len - a });
			}
			const P = [], Q = [], part = (s) => local(beside(s, -side * r.hw))[1] > m.hw + 0.4;              // (the kerbs part: the wedge is raised from here on)
			for (let s = sn + 1; s < r.e.len && !part(s); s += 0.5) {
				const q = beside(s, near), o = axis(local(q)[0]);
				Q.push([q[0], q[1]]); P.push([o.x - o.dz * border * side, o.z + o.dx * border * side]);
			}
			if (P.length > 4) this._hatch(P, Q, 'lineW');
		}
	},
	// The street that leaves node n by an arm, block after block for about `reach` u: [{ node, arm, from }], `from` in u from n.
	_onward(n, arm, reach) {
		const out = [];
		for (let from = 0; arm && from < reach; from += out[out.length - 1].arm.e.len) {
			out.push({ node: n, arm, from });
			n = arm.to;
			arm = this._ahead(n, this._arm(arm.e, n));
		}
		return out;
	},

	// ------------------------------------------------------------------ roundabouts
	WEDGE: 8,                 // length of the hatched wedge between who enters and who leaves
	_roundabout(n) {
		const R = n.round, mid = (R.R + R.r) / 2, y = this.Y, [on, gap] = this.dash(30);
		for (let k = 0, N = Math.round(2 * Math.PI * mid / (on + gap)); k < N; k++) {
			const p = (t, r) => [R.cx + r * Math.cos(t), y, R.cz + r * Math.sin(t)], t0 = k / N * 2 * Math.PI, t1 = t0 + on / mid;
			this._quad('lineW', p(t1, mid - 0.12), p(t1, mid + 0.12), p(t0, mid - 0.12), p(t0, mid + 0.12), on / 8, k);
		}
		for (const a of n.arms) {
			if (!this.painted(a.e)) continue;
			if (a.give) this._ringLine(n, a);
			if (!a.e.oneway) this._wedge(n, a);
		}
	},
	// Broken white line on the edge of the disc, along the lanes of who enters by the arm.
	_ringLine(n, a) {
		const R = n.round, r = R.R - 0.3, lx = -a.dz, lz = a.dx, [o0, o1] = this._half(n, a);
		// angle, on the disc, where the line of the arm at `s` u to its left (the side of who arrives) crosses the circle r
		const ang = (s) => {
			const qx = n.x + lx * s - R.cx, qz = n.z + lz * s - R.cz, b = qx * a.dx + qz * a.dz, c = qx * qx + qz * qz - r * r, disc = b * b - c;
			if (disc < 0) return null;
			const t = -b + Math.sqrt(disc);
			return Math.atan2(qz + a.dz * t, qx + a.dx * t);
		};
		const t0 = ang(o0), t1 = ang(o1);
		if (t0 === null || t1 === null) return;
		let dt = t1 - t0;
		while (dt > Math.PI) dt -= Math.PI * 2;
		while (dt < -Math.PI) dt += Math.PI * 2;
		const N = Math.max(1, Math.floor(Math.abs(dt) * r));
		for (let k = 0; k < N; k++) { const t = t0 + dt * (k + 0.5) / N, c = Math.cos(t), s = Math.sin(t); this.D.decal('paint', R.cx + r * c, R.cz + r * s, c, s, 0.25, 0.15); }
		this.stats.gives++;
	},
	// Between who enters and who leaves: a hatched wedge, up to the tip of the median on an avenue.
	_wedge(n, a) {
		const tip = a.e.cls === 'ave' ? Junctions.nose(n, a) - 0.3 : a.cut + this.WEDGE, s0 = (a.cross ? a.cross[1] : a.cut) + 0.8, w0 = a.e.cls === 'ave' ? 1.25 : 0.9 * (tip - s0) / this.WEDGE, w1 = a.e.cls === 'ave' ? 1.25 : 0.05;
		if (tip - s0 < 2) return;
		const P = [], Q = [];
		for (let k = 0, N = Math.ceil((tip - s0) / 0.5); k <= N; k++) {
			const p = Junctions.at(n, a, s0 + (tip - s0) * k / N), w = w0 + (w1 - w0) * k / N;
			P.push([p.x - p.dz * w, p.z + p.dx * w]); Q.push([p.x + p.dz * w, p.z - p.dx * w]);
		}
		for (const L of [P, Q]) for (let i = 0; i + 4 < L.length; i += 4) this._segment(L[i], L[Math.min(L.length - 1, i + 4)], 'lineY');
		this._segment(P[0], Q[0], 'lineY');
		this._hatch(P, Q, 'lineY');
	},
};
