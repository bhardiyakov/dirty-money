// ============================================================================
// PolyKit — plane geometry of the ground plan: insets that never cross themselves, rounded corners, and triangulation that never
// leaves the outline. A polygon is an array of [x, z] without repeating the first point; counter-clockwise = positive area.
// (Offsetting each side and joining the corners is not enough: in a narrow or notched block the moved sides cross, and filling that
// tangled outline painted the plaza over the street next to it — 126 of the 458 polygon blocks had one.)
// ============================================================================
const PolyKit = {
	EPS: 1e-9,

	area(P) {
		let s = 0;
		for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; }
		return s / 2;
	},
	// The same outline, counter-clockwise.
	ccw(P) { return this.area(P) < 0 ? P.slice().reverse() : P; },
	box(P) {
		let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
		for (const [x, z] of P) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
		return [x0, z0, x1, z1];
	},
	contains(P, x, z) {
		let inside = false;
		for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
			const [xi, zi] = P[i], [xj, zj] = P[j];
			if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
		}
		return inside;
	},
	// Distance from (x, z) to the segment ab.
	segDist(a, b, x, z) {
		const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz, t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
		return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
	},
	// Distance from (x, z) to the outline.
	edgeDist(P, x, z) {
		let best = Infinity;
		for (let i = 0; i < P.length; i++) best = Math.min(best, this.segDist(P[i], P[(i + 1) % P.length], x, z));
		return best;
	},
	// Crossing point of segments pq and ab as { t, u, x, z }, or null (parallel, or apart).
	cross(p, q, a, b) {
		const rx = q[0] - p[0], rz = q[1] - p[1], sx = b[0] - a[0], sz = b[1] - a[1], den = rx * sz - rz * sx;
		if (Math.abs(den) < 1e-12) return null;
		const t = ((a[0] - p[0]) * sz - (a[1] - p[1]) * sx) / den, u = ((a[0] - p[0]) * rz - (a[1] - p[1]) * rx) / den;
		return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u, x: p[0] + rx * t, z: p[1] + rz * t } : null;
	},
	isSimple(P) {
		const n = P.length;
		for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
			if (i === 0 && j === n - 1) continue;
			if (this.cross(P[i], P[(i + 1) % n], P[j], P[(j + 1) % n])) return false;
		}
		return true;
	},
	// Without points closer than `minEdge` to the previous one nor points that bend less than `flat` u off the line of their neighbours.
	tidy(P, minEdge = 0.05, flat = 0.004) {
		const Q = [];
		for (const p of P) { const q = Q[Q.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) >= minEdge) Q.push(p); }
		while (Q.length > 3 && Math.hypot(Q[0][0] - Q[Q.length - 1][0], Q[0][1] - Q[Q.length - 1][1]) < minEdge) Q.pop();
		for (let i = 0; i < Q.length && Q.length > 3; i++) {
			const a = Q[(i + Q.length - 1) % Q.length], b = Q[i], c = Q[(i + 1) % Q.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
			const off = l < 1e-6 ? 0 : Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / l;
			if (off < flat) { Q.splice(i, 1); i = Math.max(-1, i - 2); }
		}
		return Q;
	},

	length(line) { let l = 0; for (let i = 0; i + 1 < line.length; i++) l += Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]); return l; },
	// The open line without its first `a` and its last `b` u (empty when nothing is left).
	cut(line, a, b) {
		const end = this.length(line) - b, out = [];
		if (end <= a) return out;
		let s = 0;
		for (let i = 0; i + 1 < line.length; i++) {
			const p = line[i], q = line[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]), at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
			if (l > 0 && s <= a && s + l > a) out.push(at((a - s) / l));
			if (l > 0 && s + l > a && s < end) out.push(s + l >= end ? at((end - s) / l) : q);
			s += l;
		}
		return out;
	},

	// An open line without folds. A street drawn parallel to a curving shore folds back on itself where the curve is tighter than its
	// distance to the shore: the small loops are cut where they cross, and points that make it turn back within `reach` u go.
	unfold(S, maxTurn = 1.1, reach = 9) {
		const P = S.slice(), len = (i) => Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
		for (let i = 0; i + 2 < P.length; i++) for (let j = Math.min(P.length - 2, i + 10); j > i + 1; j--) {
			const X = this.cross(P[i], P[i + 1], P[j], P[j + 1]);
			if (X) { P.splice(i + 1, j - i, [X.x, X.z]); break; }
		}
		const turn = (i) => {
			if (i < 1 || i > P.length - 2) return 0;
			const a = P[i - 1], b = P[i], c = P[i + 1], ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1];
			return Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
		};
		for (let guard = 0; guard < 200 && P.length > 2; guard++) {
			let at = -1, worst = maxTurn;
			for (let i = 1; i < P.length - 1; i++) { const t = turn(i); if (t > worst && Math.min(len(i - 1), len(i)) < reach) { worst = t; at = i; } }
			if (at < 0) break;
			// of the point and its two neighbours, the one whose absence leaves the straightest line
			let drop = at, best = Infinity;
			for (const k of [at - 1, at, at + 1]) {
				if (k < 1 || k > P.length - 2) continue;
				const [p] = P.splice(k, 1);
				let total = 0;
				for (let i = at - 3; i <= at + 2; i++) total += turn(i);
				P.splice(k, 0, p);
				if (total < best) { best = total; drop = k; }
			}
			P.splice(drop, 1);
		}
		return P;
	},

	// ------------------------------------------------------------------ inset
	// What is left of the polygon after moving every side `d` u inwards: simple, counter-clockwise loops, the largest first (a block with
	// a narrow waist gives two; one thinner than 2 d gives none). Every point of a loop is at least `d` from the outline.
	// d: a number, or (a, b) => the distance of the side from a to b.
	inset(P, d, minArea = 1) {
		const S = this.tidy(this.ccw(P)), n = S.length, D = S.map((a, i) => (typeof d === 'function' ? d(a, S[(i + 1) % n]) : d)), raw = this._offset(S, D);
		if (raw.length < 3) return [];
		return this.untangle(raw).filter((Q) => {
			if (Q.length < 3 || this.area(Q) < minArea) return false;
			const m = this.innerPoint(Q);
			return m && this.contains(S, m[0], m[1]) && S.every((a, i) => this.segDist(a, S[(i + 1) % n], m[0], m[1]) >= D[i] * 0.98);
		});
	},
	// The raw offset of a counter-clockwise outline, D[i] u to the left of side i. Where the outline folds in, a mitre (cut in two on a
	// hairpin; a step where two almost straight sides have different distances); where it points out, the line goes back through the corner
	// itself: the two moved sides cross at the right place, or, when they are too short to meet, leave a tangle that winds the wrong way and
	// drops out (`untangle`).
	_offset(P, D) {
		const n = P.length, out = [], N = [];
		for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; N.push([-(b[1] - a[1]) / l, (b[0] - a[0]) / l]); }
		for (let i = 0; i < n; i++) {
			const h = (i + n - 1) % n, p = P[i], u = N[h], v = N[i], du = D[h], dv = D[i], cos = u[0] * v[0] + u[1] * v[1], left = u[0] * v[1] - u[1] * v[0] > 0;
			const pu = [p[0] + u[0] * du, p[1] + u[1] * du], pv = [p[0] + v[0] * dv, p[1] + v[1] * dv];
			if (cos > 0.9998) out.push(...(du === dv ? [pv] : [pu, pv]));
			else if (left) out.push(pu, p, pv);
			else if (cos > -0.5) {
				const q = 1 - cos * cos, ku = (du - dv * cos) / q, kv = (dv - du * cos) / q, x = u[0] * ku + v[0] * kv, z = u[1] * ku + v[1] * kv;
				out.push(...(Math.hypot(x, z) < 2.2 * Math.max(du, dv) ? [[p[0] + x, p[1] + z]] : [pu, pv]));
			}
			else out.push([pu[0] + u[1] * 0.577 * du, pu[1] - u[0] * 0.577 * du], [pv[0] - v[1] * 0.577 * dv, pv[1] + v[0] * 0.577 * dv]);
		}
		return out;
	},
	// The border of the area a closed line winds around (a line that crosses itself: the tangles wind the other way and drop out), as
	// simple loops with that area on their left. The line is cut at every crossing; of the pieces, those with the area on the left and
	// none on the right are the border, and are chained turning as far left as possible.
	untangle(P) {
		return this._border(P).map((L) => this.tidy(L)).filter((L) => L.length > 2).sort((a, b) => this.area(b) - this.area(a));
	},
	_border(line) {
		const P = line.filter((p, i) => { const q = line[(i + line.length - 1) % line.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4; });
		const n = P.length, cuts = P.map(() => []), pts = P.slice();
		// (two points in the same place are one, or the border would break there)
		const point = (x, z) => { const at = pts.findIndex((p) => Math.abs(p[0] - x) < 1e-4 && Math.abs(p[1] - z) < 1e-4); return at < 0 ? pts.push([x, z]) - 1 : at; };
		for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
			if (i === 0 && j === n - 1) continue;
			const X = this.cross(P[i], P[(i + 1) % n], P[j], P[(j + 1) % n]);
			if (!X) continue;
			const id = point(X.x, X.z);
			cuts[i].push([X.t, id]); cuts[j].push([X.u, id]);
		}
		if (!cuts.some((c) => c.length)) return this.area(P) > 0 ? [P] : [];
		const from = new Map(), H = 1e-4;
		const edge = (a, b) => {
			if (a === b) return;
			const p = pts[a], q = pts[b], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz);
			if (l < 1e-7) return;
			const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, h = Math.min(H, l / 4), nx = -dz / l * h, nz = dx / l * h;
			if (this._winding(P, mx + nx, mz + nz) < 1 || this._winding(P, mx - nx, mz - nz) > 0) return;
			if (!from.has(a)) from.set(a, []);
			from.get(a).push({ b, ang: Math.atan2(dz, dx), used: false });
		};
		for (let i = 0; i < n; i++) {
			let at = point(...P[i]);
			cuts[i].sort((a, b) => a[0] - b[0]);
			for (const [, id] of cuts[i]) { edge(at, id); at = id; }
			edge(at, point(...P[(i + 1) % n]));
		}
		const out = [];
		for (const [start, list] of from) for (const first of list) {
			if (first.used) continue;
			const loop = [pts[start]];
			let e = first, at = start;
			for (let guard = 0; e && guard < pts.length * 4; guard++) {
				e.used = true; at = e.b;
				if (at === start) break;
				loop.push(pts[at]);
				const back = e.ang + Math.PI;
				let best = null, turn = Infinity;
				for (const q of from.get(at) || []) {                          // (clockwise from the way back = the leftmost way on)
					if (q.used) continue;
					let g = back - q.ang; while (g <= 1e-9) g += Math.PI * 2; while (g > Math.PI * 2) g -= Math.PI * 2;
					if (g < turn) { turn = g; best = q; }
				}
				e = best;
			}
			if (at === start && loop.length > 2) out.push(loop);
		}
		return out;
	},
	_winding(P, x, z) {
		let w = 0;
		for (let i = 0; i < P.length; i++) {
			const a = P[i], b = P[(i + 1) % P.length], side = (b[0] - a[0]) * (z - a[1]) - (x - a[0]) * (b[1] - a[1]);
			if (a[1] <= z) { if (b[1] > z && side > 0) w++; } else if (b[1] <= z && side < 0) w--;
		}
		return w;
	},
	// A point well inside: the centre of the largest triangle.
	innerPoint(P) {
		let best = null, area = 0;
		for (const [a, b, c] of this.triangulate(P)) {
			const s = Math.abs((P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]));
			if (s > area) { area = s; best = [(P[a][0] + P[b][0] + P[c][0]) / 3, (P[a][1] + P[b][1] + P[c][1]) / 3]; }
		}
		return best;
	},

	// ------------------------------------------------------------------ discs
	// A line with the disc on its right goes round it instead of through it: the stretch inside becomes an arc, clockwise about the centre.
	// closed: an outline. An open line that starts or ends inside the disc starts or ends on its edge.
	aroundDisc(P, cx, cz, R, closed) {
		const inside = (p) => Math.hypot(p[0] - cx, p[1] - cz) < R - 1e-6, ang = (p) => Math.atan2(p[1] - cz, p[0] - cx), first = closed ? P.findIndex((p) => !inside(p)) : 0;
		if (first < 0) return [];
		const S = P.slice(first).concat(P.slice(0, first)), out = [];
		if (closed) S.push(S[0]);
		let from = null;                                                       // angle where the line went in
		if (!inside(S[0])) out.push(S[0]);
		for (let i = 0; i + 1 < S.length; i++) {
			const a = S[i], b = S[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], fx = a[0] - cx, fz = a[1] - cz, A = dx * dx + dz * dz, B = fx * dx + fz * dz, disc = B * B - A * (fx * fx + fz * fz - R * R);
			if (A > 1e-12 && disc > 0) for (const sign of [-1, 1]) {
				const t = (-B + sign * Math.sqrt(disc)) / A, p = [a[0] + dx * t, a[1] + dz * t];
				if (t <= 1e-9 || t > 1) continue;
				if (sign < 0) { out.push(p); from = ang(p); continue; }
				if (from !== null) {
					let sweep = from - ang(p); while (sweep < 0) sweep += Math.PI * 2;
					const k = Math.ceil(sweep * R / 1.5);
					for (let j = 1; j < k; j++) { const g = from - sweep * j / k; out.push([cx + Math.cos(g) * R, cz + Math.sin(g) * R]); }
				}
				out.push(p); from = null;
			}
			if (!inside(b)) out.push(b);
		}
		if (closed) out.pop();
		return out;
	},

	// ------------------------------------------------------------------ corners
	// The outline with its corners rounded: radius `r` where the block points outwards, `rIn` where it folds in (0: left sharp). `cuts`, a
	// list, receives the pieces taken off the corners that point outwards (between the sharp corner and the arc).
	fillet(P, r, rIn = r, cuts = null) { return this.round(this.ccw(P), r, rIn, true, cuts); },
	// A line (closed: an outline) with its corners rounded: radius `rLeft` where it turns left, `rRight` where it turns right. Takes at
	// most 45 % of each side, so that two corners never meet. Bends under `minTurn` rad stay: they belong to a curve.
	round(S, rLeft, rRight = rLeft, closed = false, cuts = null, minTurn = 0.3, step = 0.32) {
		const n = S.length, out = [];
		for (let i = 0; i < n; i++) {
			const p = S[i];
			if (!closed && (i === 0 || i === n - 1)) { out.push(p); continue; }
			const a = S[(i + n - 1) % n], b = S[(i + 1) % n], la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
			if (la < 1e-6 || lb < 1e-6) { out.push(p); continue; }
			const ux = (p[0] - a[0]) / la, uz = (p[1] - a[1]) / la, vx = (b[0] - p[0]) / lb, vz = (b[1] - p[1]) / lb;
			const turn = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz), rad = turn > 0 ? rLeft : rRight;
			if (Math.abs(turn) < minTurn || Math.abs(turn) > 2.9 || rad < 0.2) { out.push(p); continue; }
			const tan = Math.tan(Math.abs(turn) / 2), t = Math.min(rad * tan, la * 0.45, lb * 0.45), R = t / tan, s = Math.sign(turn);
			const x0 = p[0] - ux * t, z0 = p[1] - uz * t, cx = x0 - uz * R * s, cz = z0 + ux * R * s, a0 = Math.atan2(z0 - cz, x0 - cx), k = Math.max(2, Math.ceil(Math.abs(turn) / step));
			const arc = Array.from({ length: k + 1 }, (_, j) => [cx + Math.cos(a0 + turn * j / k) * R, cz + Math.sin(a0 + turn * j / k) * R]);
			if (cuts && turn > 0) cuts.push([p, ...arc.slice().reverse()]);
			out.push(...arc);
		}
		return out;
	},
	// The line with a point at least every `max` u (its own points stay), as { x, z, nx, nz }: the normal points to the left, longer at the
	// bends so that a line `d` u away stays parallel.
	sample(S, max, closed = false) {
		const P = [];
		for (let i = 0; i < S.length; i++) {
			const a = S[i], b = S[(i + 1) % S.length];
			if (!closed && i === S.length - 1) { P.push(a); break; }
			const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / max));
			for (let j = 0; j < k; j++) P.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]);
		}
		const n = P.length, left = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; };
		return P.map((p, i) => {
			const u = closed || i ? left(P[(i + n - 1) % n], p) : left(p, P[i + 1]), v = closed || i < n - 1 ? left(p, P[(i + 1) % n]) : u;
			const k = 1 / Math.max(0.6, 1 + u[0] * v[0] + u[1] * v[1]);
			return { x: p[0], z: p[1], nx: (u[0] + v[0]) * k, nz: (u[1] + v[1]) * k };
		});
	},

	// ------------------------------------------------------------------ triangles
	// Triangles (indices into P) of a simple polygon, by cutting ears, the fattest first (slivers are left for last). A polygon may touch
	// itself along a cut (see `ring`). Each corner keeps its score until one of its neighbours goes, or the point that blocked it does.
	triangulate(P) {
		const n = P.length, out = [], EPS = this.EPS;
		if (n < 3) return out;
		const ccw = this.area(P) > 0, prev = new Int32Array(n), next = new Int32Array(n), score = new Float64Array(n).fill(-1), by = new Int32Array(n).fill(-1), dent = new Uint8Array(n), gone = new Uint8Array(n);
		for (let i = 0; i < n; i++) { next[i] = (i + (ccw ? 1 : n - 1)) % n; prev[i] = (i + (ccw ? n - 1 : 1)) % n; }
		const turn = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]);
		const same = (a, b) => Math.abs(P[a][0] - P[b][0]) < 1e-7 && Math.abs(P[a][1] - P[b][1]) < 1e-7;
		const side = (a, b) => Math.hypot(P[b][0] - P[a][0], P[b][1] - P[a][1]);
		let dents = [];                                                        // the points that may lie inside an ear: those that fold in
		for (let i = 0; i < n; i++) if (turn(prev[i], i, next[i]) <= EPS) { dent[i] = 1; dents.push(i); }
		// smallest height of the triangle at b (0: not an ear)
		const ear = (b) => {
			const a = prev[b], c = next[b], s = turn(a, b, c);
			by[b] = -1;
			if (s <= EPS) return 0;
			const x0 = Math.min(P[a][0], P[b][0], P[c][0]), x1 = Math.max(P[a][0], P[b][0], P[c][0]), z0 = Math.min(P[a][1], P[b][1], P[c][1]), z1 = Math.max(P[a][1], P[b][1], P[c][1]);
			for (const q of dents) {
				const x = P[q][0], z = P[q][1];
				if (x < x0 || x > x1 || z < z0 || z > z1 || !dent[q] || q === a || q === b || q === c) continue;
				if (turn(a, b, q) >= 0 && turn(b, c, q) >= 0 && turn(c, a, q) >= 0 && !same(q, a) && !same(q, b) && !same(q, c)) { by[b] = q; return 0; }
			}
			return s / Math.max(side(a, b), side(b, c), side(c, a));
		};
		let left = n, at = 0;
		while (left > 3) {
			let best = -1, top = 0, k = at;
			for (let i = 0; i < left; i++, k = next[k]) {
				if (score[k] < 0 || (score[k] === 0 && by[k] >= 0 && !dent[by[k]])) score[k] = ear(k);
				if (score[k] > top) { top = score[k]; best = k; if (top > 1.5) break; }
			}
			if (best < 0) {                                                    // (only points on a line are left on this side: drop one, it covers nothing)
				k = at;
				for (let i = 0; i < left && best < 0; i++, k = next[k]) if (Math.abs(turn(prev[k], k, next[k])) <= 1e-6) best = k;
				if (best < 0) return out;                                      // (a tangled outline: better a gap than a triangle over the street)
			} else out.push([prev[best], best, next[best]]);
			const a = prev[best], c = next[best];
			next[a] = c; prev[c] = a; gone[best] = 1; dent[best] = 0; left--; at = a;
			for (const q of [a, c]) { score[q] = -1; if (dent[q] && turn(prev[q], q, next[q]) > EPS) dent[q] = 0; else if (!dent[q] && turn(prev[q], q, next[q]) <= EPS) { dent[q] = 1; dents.push(q); } }
			if (dents.length > 64 && left % 32 === 0) dents = dents.filter((q) => dent[q]);
		}
		if (turn(prev[at], at, next[at]) > EPS) out.push([prev[at], at, next[at]]);
		return out;
	},
	// The band between the outline P and one or more loops inside it, as one polygon that reaches each loop through a cut.
	ring(P, holes) {
		let out = this.ccw(P).slice();
		for (const H of holes.slice().sort((a, b) => this.box(b)[2] - this.box(a)[2])) {
			const h = this.ccw(H).slice().reverse(), pairs = [];
			// (for each point of the loop, the nearest of the outline)
			h.forEach((q, j) => { let d = Infinity, at = 0; out.forEach((p, i) => { const e = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (e < d) { d = e; at = i; } }); pairs.push([d, at, j]); });
			pairs.sort((a, b) => a[0] - b[0]);
			const free = ([, i, j]) => [out, ...holes].every((L) => L.every((a, k) => { const X = this.cross(out[i], h[j], a, L[(k + 1) % L.length]); return !X || X.t < 1e-6 || X.t > 1 - 1e-6; }));
			const [, i, j] = pairs.find(free) || pairs[0];
			out = [...out.slice(0, i + 1), ...h.slice(j), ...h.slice(0, j + 1), ...out.slice(i)];
		}
		return out;
	},
};
