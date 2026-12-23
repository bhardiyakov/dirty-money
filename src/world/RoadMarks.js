// ============================================================================
// RoadMarks — the PAINT on the asphalt, in the Brazilian pattern (CONTRAN manual, vol. IV) and the way the streets of Rio wear it:
//   two-way street   one yellow line in the middle, broken along the block and unbroken on the way to a junction
//   one-way street   one white line between the two lanes, the same way
//   avenue           on each side of the median, a white line along it and one between the two lanes
//   road             two yellow lines and a white one along each edge
//   junction         crosswalk of white bars over the whole street (Junctions: arm.cross), the stop line 1.6 m before it, an arrow per lane
//                    and, where two avenues meet, the yellow box nobody may stop in
// Lines stop where the junction starts (Junctions: arm.stop) and go on through a bend. All of it goes into the `decal` batch of StreetDetail,
// blended over the asphalt in the order it is laid: one mark never fights another for the same depth, and the wear laid before stays under.
// ============================================================================

const RoadMarks = {
	W: 0.12,                  // line
	STOP: 0.4,                // stop line
	BAR: [0.4, 0.5],          // crosswalk: bar, gap (RoadArt draws four of them in the cell `zebra`)
	BROKEN: [2, 4],           // broken line below 60 km/h: mark, gap
	SOLID: 15,                // unbroken stretch before a stop line
	Y: 0.036,

	build(D) {
		this.D = D;
		this.stats = { lines: 0, crosswalks: 0, stops: 0, arrows: 0, boxes: 0 };
		for (const e of RoadPlan.edges) if (D._asphalt(e)) this._street(e);
		for (const cw of CityGrid.crosswalks) this._crosswalk(cw);
		for (const n of CityGrid.intersections) {
			if (n.round) { this._giveWay(n); continue; }
			if (!n.visible) continue;
			if (n.arms.filter((a) => a.e.cls === 'ave').length > 2) this._box(n);
			for (const a of n.arms) if (a.stop && D._urban(a.e)) this._approach(n, a);
		}
	},

	// ------------------------------------------------------------------ lines along a street
	// The lines of a street: `off` = u to the left of its axis; `edge` = never broken.
	lines(e) {
		const hw = e.w / 2, m = (RoadPlan.CLASS[e.cls].median || 0) / 2;
		if (e.cls === 'ave') return [1, -1].flatMap((s) => [{ off: s * (m + 0.3), ink: 'lineW', edge: true }, { off: s * (m + hw) / 2, ink: 'lineW' }]);
		if (e.cls === 'hwy' || e.cls === 'serra') return [{ off: 0.12, ink: 'lineY', edge: true }, { off: -0.12, ink: 'lineY', edge: true }, { off: hw - 0.6, ink: 'lineW', edge: true }, { off: 0.6 - hw, ink: 'lineW', edge: true }];
		return [{ off: 0, ink: e.oneway ? 'lineW' : 'lineY' }];
	},
	_street(e) {
		const armA = this._arm(e, e.a), armB = this._arm(e, e.b), s0 = this._start(e.a, armA), s1 = e.len - this._start(e.b, armB);
		// (a link between two junctions that work as one: its crosswalk cuts the lines)
		const cw = armA && armA.inner ? armA.cross : null, spans = cw ? [[s0, cw[0] - 0.6], [cw[1] + 0.6, s1]] : [[s0, s1]];
		for (const L of this.lines(e)) for (const [a, b] of spans) {
			if (b - a < 1.5 || RoadPlan.inTunnel(e, (a + b) / 2, 0)) continue;
			this.stats.lines++;
			if (L.edge || cw) { this.line(e, L.off, a, b, L.ink); continue; }
			// unbroken for whoever arrives (on a one-way street, only at its end)
			const m0 = a + (armA && armA.stop && e.oneway <= 0 ? this.SOLID : 0), m1 = b - (armB && armB.stop && e.oneway >= 0 ? this.SOLID : 0);
			if (m1 - m0 < 8 && (m0 > a || m1 < b)) { this.line(e, L.off, a, b, L.ink); continue; }
			if (m0 > a) this.line(e, L.off, a, m0, L.ink);
			if (m1 < b) this.line(e, L.off, m1, b, L.ink);
			const [on, gap] = this.BROKEN, n = Math.floor((m1 - m0 - gap + 0.01) / (on + gap)), pad = (m1 - m0 - n * (on + gap) + gap) / 2;
			for (let i = 0; i < n; i++) this.line(e, L.off, m0 + pad + i * (on + gap), m0 + pad + i * (on + gap) + on, L.ink);
		}
	},
	_arm(e, n) { return n.arms ? n.arms.find((a) => a.e === e) : null; },
	// Where the lines of an arm start, in u from the node: behind the stop line; at the node itself on a bend; off the junction elsewhere.
	_start(n, a) {
		if (!a) return 0;
		if (a.stop) return a.stop + this.STOP / 2 + 0.1;
		if (n.arms.length === 2 && !n.round) return 0;
		return a.cut + (n.round ? 9.5 : 0.6);
	},
	// Point of a street and the direction to its left there, mitred where the street bends (at a node of two arms too: the lines of the two
	// streets meet).
	_frame(e, s) {
		const P = RoadPlan.at(e, s), H = 0.05;
		const over = (n) => { const o = n.arms && n.arms.length === 2 && !n.round ? n.arms.find((a) => a.e !== e) : null; return o || null; };
		let p = RoadPlan.at(e, Math.max(0, s - H)), q = RoadPlan.at(e, Math.min(e.len, s + H)), ptx = p.tx, ptz = p.tz, qtx = q.tx, qtz = q.tz;
		if (s < H) { const o = over(e.a); if (o) { ptx = -o.dx; ptz = -o.dz; } }
		if (s > e.len - H) { const o = over(e.b); if (o) { qtx = o.dx; qtz = o.dz; } }
		let tx = ptx + qtx, tz = ptz + qtz;
		const l = Math.hypot(tx, tz);
		if (l < 0.2) { tx = ptx; tz = ptz; } else { tx /= l; tz /= l; }
		const k = 1 / Math.max(0.5, tx * ptx + tz * ptz);
		return { x: P.x, z: P.z, lx: -tz * k, lz: tx * k };
	},
	// Unbroken line at `off` u to the left of the axis, from s0 to s1.
	line(e, off, s0, s1, ink) {
		const S = [s0], to = (s) => { const a = S[S.length - 1], n = Math.max(1, Math.ceil((s - a) / 8)); for (let k = 1; k <= n; k++) S.push(a + (s - a) * k / n); };
		for (let i = 1; i + 1 < e.pts.length; i++) if (e.cum[i] > s0 + 0.2 && e.cum[i] < s1 - 0.2) to(e.cum[i]);
		to(s1);
		const F = S.map((s) => this._frame(e, s)), hw = this.W, at = (f, d) => [f.x + f.lx * (off + d), this.Y, f.z + f.lz * (off + d)];      // (the cell of a line is half paint, half margin)
		for (let i = 0; i + 1 < F.length; i++) this._quad(ink, at(F[i + 1], hw), at(F[i + 1], -hw), at(F[i], hw), at(F[i], -hw), (S[i + 1] - S[i]) / 8, S[i]);
	},
	// Four corners seen from above with the way of the line upwards: far left, far right, near left, near right.
	_quad(name, a, b, c, d, part = 1, at = 0) {
		const [u0, v0, u1, v1] = RoadArt.DECAL[name], h = (v1 - v0) * Math.min(1, part), v = v0 + (v1 - v0 - h) * ((at * 0.37) % 1);
		this.D.W._batch('decal', c[0], c[2]).quad(a, b, c, d, [0, 1, 0], [[u0, v], [u1, v], [u0, v + h], [u1, v + h]]);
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
	// Stop line and arrows of who arrives by an arm.
	_approach(n, a) {
		const D = this.D, e = a.e, RT = typeof RioTraffic !== 'undefined' ? RioTraffic : null, one = !!e.oneway;
		if (RT && one && !RT.canLeave(e, a.to)) return;                          // (one-way street that leaves from here: nobody arrives)
		const tx = -a.dx, tz = -a.dz, rx = tz, rz = -tx, hw = e.w / 2, m = (RoadPlan.CLASS[e.cls].median || 0) / 2, at = (s, l) => { const q = RoadPlan.at(e, e.a === n ? s : e.len - s), k = e.a === n ? -1 : 1; return [q.x + q.tz * k * l, q.z - q.tx * k * l, q.tx * k, q.tz * k]; };
		const in0 = one ? 0.5 - hw : m ? m + 0.45 : 0.15, in1 = hw - 0.5;        // (from the middle, or the median, to the gutter)
		D.decal('paint', ...at(a.stop, (in0 + in1) / 2), (in1 - in0) / 2, this.STOP / 2);
		this.stats.stops++;
		// where one may go from here (what the rules of the traffic let)
		let S = false, R = false, L = false;
		for (const b of n.arms) {
			if (b === a) continue;
			const cr = tx * b.dz - tz * b.dx, dt = tx * b.dx + tz * b.dz, turn = dt > 0.7 ? 'straight' : cr < -0.3 ? 'right' : cr > 0.3 ? 'left' : null;
			if (!turn || (RT && !RT.allowed(n, a, b, turn))) continue;
			if (turn === 'straight') S = true; else if (turn === 'right') R = true; else L = true;
		}
		const free = e.len - a.stop - this._start(a.to, this._arm(e, a.to));
		if (free < 16) return;
		// (two lanes: the right one goes straight on and to the right, the left one straight on and to the left)
		const right = S && R ? 'SR' : S ? 'S' : R ? 'R' : L ? 'L' : null, left = S && L ? 'SL' : S ? 'S' : L ? 'L' : R ? 'R' : null, mid = m ? [(3 * m + hw) / 4, (m + 3 * hw) / 4] : null;
		const lanes = one ? [[hw / 2, right], [-hw / 2, left]] : mid ? [[mid[1], right], [mid[0], left]] : [[hw / 2, S && L && R ? 'S' : S && L ? 'SL' : right]];
		for (const [l, k] of lanes) if (k) { D.decal('arrow' + k, ...at(a.stop + 7, l), 0.75, 2.5); this.stats.arrows++; }
	},
	// Yellow box: crossed lines over the area two avenues share.
	_box(n) {
		if (n.gen) return;
		const x0 = n.x - n.hwNS + 0.6, x1 = n.x + n.hwNS - 0.6, z0 = n.z - n.hwEW + 0.6, z1 = n.z + n.hwEW - 0.6;
		const seg = (p, q) => {
			const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz), k = Math.max(1, Math.ceil(l / 8)), w = this.W, nx = -dz / l * w, nz = dx / l * w, y = this.Y;
			for (let i = 0; i < k; i++) {
				const a = [p[0] + dx * i / k, p[1] + dz * i / k], b = [p[0] + dx * (i + 1) / k, p[1] + dz * (i + 1) / k];
				this._quad('lineY', [b[0] + nx, y, b[1] + nz], [b[0] - nx, y, b[1] - nz], [a[0] + nx, y, a[1] + nz], [a[0] - nx, y, a[1] - nz], l / k / 8, i * 3 + p[0]);
			}
		};
		const C = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], step = 2.6;
		C.forEach((p, i) => seg(p, C[(i + 1) % 4]));
		for (const s of [1, -1]) {                                              // (z = s x + c, inside the box)
			const c0 = s > 0 ? z0 - x1 : z0 + x0, c1 = s > 0 ? z1 - x0 : z1 + x1, k = Math.floor((c1 - c0) / (step * Math.SQRT2));
			for (let i = 0; i < k; i++) {
				const c = c0 + (c1 - c0) * (i + 0.5) / k, xa = Math.max(x0, Math.min((z0 - c) / s, (z1 - c) / s)), xb = Math.min(x1, Math.max((z0 - c) / s, (z1 - c) / s));
				if (xb - xa > 0.6) seg([xa, s * xa + c], [xb, s * xb + c]);
			}
		}
		this.stats.boxes++;
	},
	// Roundabout: broken white line on the edge of the disc, on the half of each arm by which one enters (to the right of who arrives).
	_giveWay(n) {
		const R = n.round, r = R.R - 0.45;
		for (const arm of n.arms) {
			const e = arm.e, m = (RoadPlan.CLASS[e.cls].median || 0) / 2, lx = -arm.dz, lz = arm.dx;
			// angle, on the disc, where the line of the arm at `s` u to the left (the side of who arrives) crosses the circle r
			const ang = (s) => {
				const qx = n.x + lx * s - R.cx, qz = n.z + lz * s - R.cz, b = qx * arm.dx + qz * arm.dz, c = qx * qx + qz * qz - r * r, disc = b * b - c;
				if (disc < 0) return null;
				const t = -b + Math.sqrt(disc);
				return Math.atan2(qz + arm.dz * t, qx + arm.dx * t);
			};
			const t0 = ang(m + 0.05), t1 = ang(e.w / 2 - 0.05);
			if (t0 === null || t1 === null) continue;
			let dt = t1 - t0;
			while (dt > Math.PI) dt -= Math.PI * 2;
			while (dt < -Math.PI) dt += Math.PI * 2;
			const N = Math.max(1, Math.floor(Math.abs(dt) * r));
			for (let k = 0; k < N; k++) { const t = t0 + dt * (k + 0.5) / N, c = Math.cos(t), s = Math.sin(t); this.D.decal('paint', R.cx + r * c, R.cz + r * s, c, s, 0.25, 0.17); }
		}
	},
};
