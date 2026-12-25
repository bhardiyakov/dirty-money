// ============================================================================
// Landform — the shape of the hills (Config.relief.on). WorldMap.buildTerrain hands over the land, the water and the streets; this works out
// one height per CORNER of the 4 u cells: the same corners and the same triangles the ground is drawn with (TerrainBuilder, MeshBatch.top),
// so what one sees is what one stands on (WorldMap.heightAt).
//   1. natural    the hills as rain leaves them: ranges, domes, islets of bare rock and the skirt of the big massif. Soil is never steeper
//                 than SOIL (one still walks on it); only bare rock (_steepest) stands as a cliff
//   2. profiles   the height along every way that climbs: never steeper than GRADE lets its class be, equal on all sides of a junction
//   3. sheet      the ground in between: level across a way and its shoulders, flat where there are houses, runways or a racetrack, and from
//                 there back to the natural hill like a stretched sheet (a screened membrane) — cuttings and embankments without steps
// Inside the ring of highways round the massif of the Cristo there is no natural hill to go back to: the sheet hangs from the summit to the
// ring, walls of granite with a single road climbing them (Corcovado.serraPath).
//   build(WM, {urban}) → Float32Array of (nx + 1) × (nz + 1) heights       stats: what came out (steepest way of each class, ms)
// ============================================================================

const Landform = {
	SOIL: 0.78,                                 // rise per u: ~38°, where loose earth still holds and one still walks
	ROCK: 2.3,                                  // ~66°: bare rock
	GRADE: { hwy: 0.11, serra: 0.18, dirt: 0.18, trail: 0.32, fav: 0.22, city: 0.12 },
	CLIMB: 0.25,                                // the road to the Cristo: steeper than any other, like the ladeiras of Santa Teresa
	// How far past the edge of the pavement the ground stays level. A triangle that touches the pavement has its corners within 5.7 u of it.
	SHOULDER: { trail: 2.5, fav: 3.5, dirt: 4.5 }, SHOULDER_PAVED: 5.7,
	REACH: 36,                                  // u for a cutting or an embankment to fade into the natural hill
	STEP: 4,                                    // between two samples of a way
	STEP_UP: 1.5,                               // from the road to the yard of a house beside it, at most
	BANK: 40,                                   // u round a levelled site for its cutting and its embankment
	// The massif: the flat top (radius by bearing, narrower to the north and the west, where the road climbs), and its skirt outside the ring
	SUMMIT: [[0, 86], [45, 74], [90, 68], [135, 74], [180, 84], [215, 90], [253, 87], [276, 84], [292, 82], [320, 94], [360, 86]],
	BROW: { reach: 24, r: 14 },                 // round the flat top the ground curves down into the wall: over how many u, and the radius of the curve
	SKIRT: { from: 205, to: 515, foot: 216, low: 12, rise: 0.105, high: 84 },
	RING: [-1230, 296, -745, 915],              // the ring of highways round it lies in this box (x0, z0, x1, z1)
	FOOT: 17,                                   // the terrace of the racetrack and of the cable car, at the foot of the south wall
	ISLET: 0.62,                                // height of a rocky islet, in radii
	stats: null,

	build(WM, { urban, distance }) {
		const t0 = performance.now(), G = this.grid = this._grid(WM);
		const F = this._fixed(WM, G, urban), N = this._natural(WM, G, F, distance), P = this.profiles = this._profiles(G, N, F);
		this._pave(G, F, P);
		const film = this._insideRing(G, F), H = this._sheet(G, F, N, film);
		this._weather(G, F, H, film);
		this.held = Uint8Array.from(F, (f, k) => (film[k] ? 2 : f === f ? 1 : 0));                       // (1: a way, or level already; 2: the massif)
		this.stats = Object.assign(P.stats, { ringOpen: this.open, ms: Math.round(performance.now() - t0) });
		return H;
	},

	// ---------------------------------------------------------------- the grid of corners
	_grid(WM) {
		const W = Config.world, w = WM.nx + 1, h = WM.nz + 1;
		return { w, h, n: w * h, c: W.cell, x0: W.minX, z0: W.minZ, X: (i) => W.minX + i * W.cell, Z: (j) => W.minZ + j * W.cell };
	},
	// The smallest value of the (up to four) cells round each corner.
	_corners(WM, G, cells) {
		const out = new Float32Array(G.n).fill(Infinity), nx = WM.nx, nz = WM.nz;
		for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
			const v = cells[j * nx + i], k = j * G.w + i;
			for (const q of [k, k + 1, k + G.w, k + G.w + 1]) if (v < out[q]) out[q] = v;
		}
		return out;
	},
	// Calls fn(k, x, z) for the corners in a box.
	_box(G, x0, z0, x1, z1, fn) {
		const i0 = Math.max(0, Math.ceil((x0 - G.x0) / G.c)), i1 = Math.min(G.w - 1, Math.floor((x1 - G.x0) / G.c));
		const j0 = Math.max(0, Math.ceil((z0 - G.z0) / G.c)), j1 = Math.min(G.h - 1, Math.floor((z1 - G.z0) / G.c));
		for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * G.w + i, G.X(i), G.Z(j));
	},

	// ---------------------------------------------------------------- what is flat already
	// NaN = free. The sea, the city, the shore of the Lagoa, the airport, the racetrack, the summit.
	_fixed(WM, G, urban) {
		const F = new Float32Array(G.n).fill(NaN), nx = WM.nx, nz = WM.nz, w = G.w;
		for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
			const c = j * nx + i;
			if (WM.land[c] && !urban[c]) continue;
			const k = j * w + i; F[k] = F[k + 1] = F[k + w] = F[k + w + 1] = 0;
		}
		if (typeof Lagoa !== 'undefined') this._box(G, Lagoa.C.x - 400, Lagoa.C.z - 400, Lagoa.C.x + 400, Lagoa.C.z + 400, (k, x, z) => { if (Lagoa.zone(x, z, Lagoa.OUT2 + 8)) F[k] = 0; });
		if (typeof Airport !== 'undefined') this._box(G, -1300, -100, -450, 300, (k, x, z) => { if (Airport.dist(x, z) <= 0) F[k] = Airport.H0; });
		for (const [x0, z0, x1, z1, h] of this.terraces()) this._box(G, x0, z0, x1, z1, (k) => { F[k] = h; });
		const C = Corcovado.C, top = Config.relief.corcovado;
		this._box(G, C.x - 100, C.z - 100, C.x + 100, C.z + 100, (k, x, z) => { if (hypot(x - C.x, z - C.z) <= this.summitR(Math.atan2(z - C.z, x - C.x))) F[k] = top; });
		return F;
	},
	// [x0, z0, x1, z1, height]: the racetrack with the road along its west side, the lower station of the cable car, and the square of the village
	// of the Alto da Serra (a road this near takes the height of the terrace: the two that meet at its corner run level past it).
	terraces() {
		const S = Speedway.SITES.map((q) => Speedway.footprint(q)), [ax, az] = Corcovado.CABLE.a, { slab: [vx0, vz0, vx1, vz1], h } = Bairros.VILLAGE;
		return [[-1012, 328, Math.max(...S.map((b) => b[2])) + 4, Math.max(...S.map((b) => b[3])) + 4, this.FOOT], [ax - 12, az - 12, ax + 12, az + 12, this.FOOT], [vx0 - 4, vz0 - 4, vx1 + 4, vz1 + 4, h]];
	},
	// Radius of the flat top towards the bearing a (radians, counter-clockwise from the east).
	summitR(a) {
		const T = this.SUMMIT, d = ((a * 180 / Math.PI) % 360 + 360) % 360;
		let i = 0; while (T[i + 1][0] < d) i++;
		const t = (d - T[i][0]) / (T[i + 1][0] - T[i][0]), e = t * t * (3 - 2 * t);
		return T[i][1] + (T[i + 1][1] - T[i][1]) * e;
	},

	// ---------------------------------------------------------------- 1. the natural hills
	_natural(WM, G, F, distance) {
		const N = new Float32Array(G.n), steep = new Float32Array(G.n).fill(this.SOIL), ss = WM._ss, c = G.c, fbm = (scale, octaves, seed) => (x, z) => WM._fbm(x / scale, z / scale, octaves, seed);
		const dU = this._corners(WM, G, distance.urban), dW = this._corners(WM, G, distance.water), V = Bairros.VILLAGE.slab;
		// (smooth fields: worked out every 8 or 16 u, in between a straight line)
		const raw = this._coarse(G, 2, (x, z) => Math.max(0, WM._rawHeight(x, z, false))), bare = this._coarse(G, 4, fbm(105, 3, 95)), shore = this._coarse(G, 4, fbm(140, 2, 98)), spur = this._coarse(G, 4, fbm(70, 2, 94));
		for (let j = 0; j < G.h; j++) for (let i = 0; i < G.w; i++) {
			const k = j * G.w + i;
			if (F[k] === F[k]) { N[k] = F[k]; continue; }
			const x = G.X(i), z = G.Z(j), d = dW[k] * c, rock = hypot(x - WM.PAO.x, z - WM.PAO.z) < WM.PAO.r + 60;
			const crag = rock ? 1 : 1 - ss(0.4, 0.52, shore(i, j));                                            // (the shore: here a cliff, there a long slope)
			let v = this._skirt(WM, x, z, raw(i, j), spur(i, j)) * ss(10, 140, dU[k] * c);
			if (x > 300 && !rock) v = Math.min(v, 1.5) * 0.5;                                                   // (the big island is a beach)
			v *= ss(0, 14 + 120 * (1 - crag), d);
			if (typeof Airport !== 'undefined') { const da = Airport.dist(x, z); if (da < 120) v = Airport.H0 + (v - Airport.H0) * ss(10, 120, da); }
			const dv = hypot(Math.max(V[0] - x, 0, x - V[2]), Math.max(V[1] - z, 0, z - V[3]));                 // (the square of the village: a hollow in the hill, not a quarry)
			if (dv < 56) v = Bairros.VILLAGE.h + (v - Bairros.VILLAGE.h) * ss(4, 56, dv);
			N[k] = v;
			// earth, or bare rock in patches of the ranges, on the cliffs of the shore and round the Pedra do Farol
			steep[k] += (this.ROCK - this.SOIL) * (rock ? 1 : Math.max(ss(0.56, 0.64, bare(i, j)), crag * (1 - ss(40, 90, d))));
		}
		this._islets(WM, G, F, N, steep, dW);
		this._erode(G, N, steep);
		return N;
	},
	// A smooth field f(x, z), evaluated (once, when asked for) on every s-th corner and interpolated: (i, j) → value.
	_coarse(G, s, f) {
		const w = Math.floor(G.w / s) + 2, V = new Float32Array(w * (Math.floor(G.h / s) + 2)).fill(NaN);
		const at = (a, b) => { const k = b * w + a; let v = V[k]; if (v !== v) v = V[k] = f(G.X(a * s), G.Z(b * s)); return v; };
		return (i, j) => {
			const a = Math.floor(i / s), b = Math.floor(j / s), u = i / s - a, v = j / s - b;
			if (u === 0 && v === 0) return at(a, b);
			return (at(a, b) * (1 - u) + (u ? at(a + 1, b) * u : 0)) * (1 - v) + (v ? (at(a, b + 1) * (1 - u) + (u ? at(a + 1, b + 1) * u : 0)) * v : 0);
		};
	},
	// The wooded foot of the massif: as high as the ring of highways next to it, down to nothing 300 u further out.
	_skirt(WM, x, z, raw, spur) {
		const S = this.SKIRT, C = Corcovado.C, d = hypot(x - C.x, z - C.z);
		if (d >= S.to) return raw;
		const ring = Math.max(0, Math.min(S.high, S.low + (z - S.foot) * S.rise)), t = Math.max(0, (d - S.from) / (S.to - S.from));
		const s = ring * Math.pow(1 - t, 1.15) * (1 + 0.5 * (spur - 0.5) * WM._ss(S.from, S.from + 60, d)), k = 14, h = Math.max(0, Math.min(1, 0.5 + 0.5 * (s - raw) / k));
		return raw + (s - raw) * h + k * h * (1 - h) * Math.min(1, s / 10);                                 // (the higher of the two, the crease rounded)
	},
	// The islets: humps of granite in the sea, like the Cagarras.
	_islets(WM, G, F, N, steep, dW) {
		for (const I of WM.ISLETS) this._box(G, I.x - I.r * 1.2, I.z - I.r * 1.2, I.x + I.r * 1.2, I.z + I.r * 1.2, (k, x, z) => {
			const u = hypot(x - I.x, z - I.z) / I.r;
			if (u >= 1.2 || F[k] === F[k]) return;
			N[k] = I.r * this.ISLET * Math.pow(1 - u * u / 1.44, 0.8) * (0.7 + 0.6 * WM._fbm(x / 22, z / 22, 2, 96)) * WM._ss(0, 22, dW[k] * G.c); steep[k] = this.ROCK;
		});
	},
	// What stands steeper than it can comes down: sweeps over the grid, each corner no higher than a neighbour plus the slope it may have.
	_erode(G, N, steep) {
		const { w, h, c } = G, D = c * Math.SQRT2;
		for (let pass = 0; pass < 2; pass++) {
			for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
				const k = j * w + i; let v = N[k]; if (v <= 0) continue;
				const a = steep[k] * c, b = steep[k] * D;
				if (i > 0) v = Math.min(v, N[k - 1] + a);
				if (j > 0) { v = Math.min(v, N[k - w] + a); if (i > 0) v = Math.min(v, N[k - w - 1] + b); if (i < w - 1) v = Math.min(v, N[k - w + 1] + b); }
				N[k] = v;
			}
			for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) {
				const k = j * w + i; let v = N[k]; if (v <= 0) continue;
				const a = steep[k] * c, b = steep[k] * D;
				if (i < w - 1) v = Math.min(v, N[k + 1] + a);
				if (j < h - 1) { v = Math.min(v, N[k + w] + a); if (i < w - 1) v = Math.min(v, N[k + w + 1] + b); if (i > 0) v = Math.min(v, N[k + w - 1] + b); }
				N[k] = v;
			}
		}
	},

	// ---------------------------------------------------------------- 2. the ways
	_at(G, A, x, z) {
		const fx = Math.max(0, Math.min(G.w - 1.001, (x - G.x0) / G.c)), fz = Math.max(0, Math.min(G.h - 1.001, (z - G.z0) / G.c)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * G.w + i;
		return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + G.w] * (1 - u) + A[k + G.w + 1] * u) * v;
	},
	// The height of the ground within r of (x, z) that is flat already; NaN if none is.
	_flatNear(G, F, x, z, r) {
		let sum = 0, n = 0;
		this._box(G, x - r, z - r, x + r, z + r, (k, a, b) => { if (F[k] === F[k] && hypot(a - x, b - z) <= r) { sum += F[k]; n++; } });
		return n ? sum / n : NaN;
	},
	// Half the width of the level strip a way lies on.
	_band(e) { return e.w / 2 + (this.SHOULDER[e.cls] || this.SHOULDER_PAVED); },
	_grade(e) { return e.name === Corcovado.ROAD ? this.CLIMB : this.GRADE[e.cls] || this.GRADE.city; },
	// Samples along every way that is not flat from end to end; `ways`: per way, its samples in order.
	_profiles(G, N, F) {
		const S = { x: [], z: [], want: [], pin: [], next: [], line: [], way: [], s: [], g: [], band: [] }, ways = [], ends = new Map(), climb = Corcovado.serraPath(), cum = [0];
		for (let i = 1; i < climb.length; i++) cum.push(cum[i - 1] + hypot(climb[i][0] - climb[i - 1][0], climb[i][1] - climb[i - 1][1]));
		const low = this._at(G, N, ...climb[0]), top = Config.relief.corcovado, P = {};
		const add = (x, z, way, s, e) => {
			const pin = this._flatNear(G, F, x, z, this._band(e));
			S.x.push(x); S.z.push(z); S.want.push(0); S.pin.push(pin); S.next.push([]); S.line.push([]); S.way.push(way); S.s.push(s); S.g.push(this._grade(e)); S.band.push(this._band(e));
			return S.x.length - 1;
		};
		const node = (n, e) => { let i = ends.get(n); if (i === undefined) ends.set(n, i = add(n.x, n.z, -1, 0, e)); return i; };
		for (const e of RoadPlan.edges) {
			if (e.layer || e.cls === 'bridge') continue;
			const n = Math.max(1, Math.round(e.len / this.STEP)), way = ways.length, r = this._band(e);
			let hill = false;
			for (let i = 0; i <= n && !hill; i++) { RoadPlan.at(e, e.len * i / n, P); hill = !(this._flatNear(G, F, P.x, P.z, r) === 0); }
			if (!hill) continue;
			const ids = [node(e.a, e)];
			for (let i = 1; i < n; i++) { RoadPlan.at(e, e.len * i / n, P); ids.push(add(P.x, P.z, way, e.len * i / n, e)); }
			ids.push(node(e.b, e));
			for (let i = 0; i < n; i++) { const a = ids[i], b = ids[i + 1], d = e.len / n * this._grade(e); S.next[a].push([b, d]); S.next[b].push([a, d]); S.line[a].push(b); S.line[b].push(a); }
			ways.push({ e, ids });
		}
		const reach = this._entry(S, ways, climb, cum, top);
		for (let i = 0; i < S.x.length; i++) S.want[i] = S.pin[i] === S.pin[i] ? S.pin[i] : this._at(G, N, S.x[i], S.z[i]);
		for (const { e, ids } of ways) if (e.name === Corcovado.ROAD) for (const i of ids) if (S.pin[i] !== S.pin[i]) S.want[i] = low + (top - low) * Math.min(1, RoadPlan._projPts(climb, cum, S.x[i], S.z[i]).s / reach);
		this._sideBySide(S);
		// the closest profile to the natural ground that never climbs more than it may: halfway between the highest ground that lies below
		// all the cones and the lowest that lies above them; the same cones from the flat places keep it on them
		const up = this._cones(S, S.want, 1), down = this._cones(S, S.want, -1), pinUp = this._cones(S, S.pin, 1), pinDown = this._cones(S, S.pin, -1), H = new Float32Array(S.x.length);
		for (let i = 0; i < H.length; i++) {
			const lo = pinDown[i], hi = pinUp[i];
			H[i] = S.pin[i] === S.pin[i] ? S.pin[i] : lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, (up[i] + down[i]) / 2));
		}
		for (let pass = 0; pass < 14; pass++) for (let i = 0; i < H.length; i++) {                            // (dips and crests rounded off)
			const A = S.line[i]; if (S.pin[i] === S.pin[i] || A.length < 2) continue;
			let sum = 0; for (const q of A) sum += H[q];
			H[i] = H[i] * 0.4 + 0.6 * sum / A.length;
		}
		return { S, H, ways, stats: this._report(S, H, ways) };
	},
	// How far along the climb to the Cristo the summit begins.
	_entry(S, ways, climb, cum, top) {
		let reach = cum[cum.length - 1];
		for (const { e, ids } of ways) if (e.name === Corcovado.ROAD) for (const i of ids) if (S.pin[i] === top) reach = Math.min(reach, RoadPlan._projPts(climb, cum, S.x[i], S.z[i]).s);
		return reach;
	},
	// Two ways whose strips overlap (side by side, or where one leaves the other) cannot differ more in height than the flatter of the two climbs.
	_sideBySide(S) {
		const C = 24, H = new Map(), n = S.x.length, key = (i, j) => i * 4096 + j;
		for (let a = 0; a < n; a++) {
			const ci = Math.floor(S.x[a] / C) + 2048, cj = Math.floor(S.z[a] / C) + 2048;
			for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const b of H.get(key(i, j)) || []) {
				const d = hypot(S.x[a] - S.x[b], S.z[a] - S.z[b]);
				if (d > S.band[a] + S.band[b] || (S.way[a] === S.way[b] && Math.abs(S.s[a] - S.s[b]) < 2.2 * d)) continue;
				const c = Math.min(S.g[a], S.g[b]) * d; S.next[a].push([b, c]); S.next[b].push([a, c]);
			}
			const k = key(ci, cj); if (H.has(k)) H.get(k).push(a); else H.set(k, [a]);
		}
	},
	// Upper (+1) or lower (−1) envelope of cones standing on every sample that has a value: Dijkstra over the streets.
	_cones(S, values, sign) {
		const n = S.x.length, D = new Float64Array(n), heap = [], pos = new Int32Array(n).fill(-1);
		for (let i = 0; i < n; i++) { const v = values[i] * sign; D[i] = v === v ? v : Infinity; }
		const less = (a, b) => D[a] < D[b], put = (i, a) => { heap[i] = a; pos[a] = i; };
		const lift = (i) => { const a = heap[i]; while (i > 0) { const p = (i - 1) >> 1; if (!less(a, heap[p])) break; put(i, heap[p]); i = p; } put(i, a); };
		const sink = (i) => { const a = heap[i], m = heap.length; for (;;) { let q = 2 * i + 1; if (q >= m) break; if (q + 1 < m && less(heap[q + 1], heap[q])) q++; if (!less(heap[q], a)) break; put(i, heap[q]); i = q; } put(i, a); };
		for (let i = 0; i < n; i++) if (D[i] < Infinity) { put(heap.length, i); }
		for (let i = (heap.length >> 1) - 1; i >= 0; i--) sink(i);
		while (heap.length) {
			const a = heap[0], last = heap.pop(); pos[a] = -2;
			if (heap.length) { put(0, last); sink(0); }
			for (const [b, d] of S.next[a]) {
				const v = D[a] + d;
				if (pos[b] === -2 || v >= D[b]) continue;
				D[b] = v;
				if (pos[b] < 0) put(heap.length, b);
				lift(pos[b]);
			}
		}
		for (let i = 0; i < n; i++) D[i] *= sign;
		return D;
	},
	_report(S, H, ways) {
		const steepest = {}, highest = {};
		for (const { e, ids } of ways) {
			const key = e.name === Corcovado.ROAD ? 'cristo' : e.cls, d = e.len / (ids.length - 1);
			for (let i = 0; i + 1 < ids.length; i++) { steepest[key] = Math.max(steepest[key] || 0, Math.abs(H[ids[i + 1]] - H[ids[i]]) / d); highest[key] = Math.max(highest[key] || 0, H[ids[i]]); }
		}
		for (const k in steepest) { steepest[k] = +steepest[k].toFixed(3); highest[k] = Math.round(highest[k]); }
		return { steepest, highest };
	},
	// The corners under each way and its shoulders take the height of the nearest point of its axis.
	_pave(G, F, { S, H, ways }) {
		const near = new Float32Array(G.n).fill(Infinity), road = this.road = new Uint8Array(G.n), was = F.slice();
		for (const { e, ids } of ways) {
			const r = this._band(e);
			for (let i = 0; i + 1 < ids.length; i++) {
				const a = ids[i], b = ids[i + 1], ax = S.x[a], az = S.z[a], sx = S.x[b] - ax, sz = S.z[b] - az, L2 = sx * sx + sz * sz || 1;
				this._box(G, Math.min(ax, ax + sx) - r, Math.min(az, az + sz) - r, Math.max(ax, ax + sx) + r, Math.max(az, az + sz) + r, (k, x, z) => {
					const t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / L2)), d = hypot(x - ax - sx * t, z - az - sz * t);
					if (d > r || d >= near[k]) return;
					near[k] = d; road[k] = e.cls === 'hwy' ? 2 : 1;
					if (was[k] !== was[k]) F[k] = H[a] + (H[b] - H[a]) * t;                                    // (what was flat stays as it was)
				});
			}
		}
	},

	// ---------------------------------------------------------------- 3. the sheet
	// 1 where the ground hangs from the summit and the ring alone: what the highways round the massif enclose, north of the racetrack's gate.
	_insideRing(G, F) {
		const film = new Float32Array(G.n), seen = new Uint8Array(G.n), C = Corcovado.C, w = G.w, start = Math.round((C.z - G.z0) / G.c) * w + Math.round((C.x - G.x0) / G.c), stack = [start];
		seen[start] = 1; this.open = false;
		while (stack.length) {
			const k = stack.pop(), x = G.X(k % w), z = G.Z((k / w) | 0);
			if (z < this.RING[1]) continue;
			if (x < this.RING[0] || x > this.RING[2] || z > this.RING[3]) { this.open = true; continue; }         // (a gap in the ring of highways)
			film[k] = WorldMap._ss(300, 356, z);
			for (const q of [k - 1, k + 1, k - w, k + w]) if (!seen[q] && this.road[q] !== 2) { seen[q] = 1; stack.push(q); }
		}
		return film;
	},
	// The sheet hangs from the edge of the flat top like a cloth from a table, steepest right at the edge. A rounded brow holds it up there: the least
	// height of the corners round that edge (NaN: none), from where the ground curves down into the wall, as on the granite domes of Rio.
	// Beside the road, which has its own banks, there is none.
	_brow(G, F) {
		const floor = new Float32Array(G.n).fill(NaN), C = Corcovado.C, top = Config.relief.corcovado, { reach, r } = this.BROW, R = Math.max(...this.SUMMIT.map((s) => s[1])) + reach;
		this._box(G, C.x - R, C.z - R, C.x + R, C.z + R, (k, x, z) => {
			const d = hypot(x - C.x, z - C.z) - this.summitR(Math.atan2(z - C.z, x - C.x));
			if (d <= 0 || d >= reach || F[k] === F[k]) return;
			for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const q = k + b * G.w + a; if (this.road[q] && F[q] < top - 1) return; }
			floor[k] = top - d * d / (2 * r);
		});
		return floor;
	},
	// The correction c = height − natural height obeys Laplace, pulled back to zero with the reach REACH outside the ring; coarse grids first.
	// Inside the ring (film) it is the height itself that obeys it: there is no natural hill there, while the highways round it lie on one.
	_sheet(G, F, N, film) {
		const { w, h, c } = G, C = new Float32Array(G.n), base = new Float32Array(G.n), pull = new Float32Array(G.n), m0 = (c / this.REACH) ** 2, floor = this._brow(G, F);
		for (let k = 0; k < G.n; k++) { const f = 1 - film[k]; base[k] = N[k] * f; pull[k] = m0 * f * f; C[k] = F[k] === F[k] ? F[k] - base[k] : 0; }
		for (const [s, sweeps, over] of [[4, 90, 1.75], [2, 40, 1.7], [1, 36, 1.6]]) {
			const free = [];
			for (let j = s; j < h - s; j += s) for (let i = s; i < w - s; i += s) { const k = j * w + i; if (F[k] !== F[k]) free.push(k); }
			const A = Int32Array.from(free), sw = s * w, s2 = s * s, red = A.filter((k) => (((k / w) | 0) / s + (k % w) / s) % 2 === 0), black = A.filter((k) => (((k / w) | 0) / s + (k % w) / s) % 2 !== 0);
			for (let it = 0; it < sweeps; it++) for (const L of [red, black]) for (let q = 0; q < L.length; q++) {
				const k = L[q], f = film[k], hill = f ? f * (base[k - s] + base[k + s] + base[k - sw] + base[k + sw] - 4 * base[k]) : 0;
				const t = (C[k - s] + C[k + s] + C[k - sw] + C[k + sw] + hill) / (4 + pull[k] * s2);
				C[k] += (t - C[k]) * over;
				if (base[k] + C[k] < floor[k]) C[k] = floor[k] - base[k];
			}
			if (s > 1) this._refine(G, F, C, s);
		}
		const H = new Float32Array(G.n);
		for (let k = 0; k < G.n; k++) H[k] = Math.max(0, F[k] === F[k] ? F[k] : base[k] + C[k]);
		return H;
	},
	// The values of the grid of step s, spread over the one of half the step.
	_refine(G, F, C, s) {
		const { w, h } = G, t = s / 2;
		for (let j = 0; j + s < h; j += s) for (let i = 0; i + s < w; i += s) {
			const k = j * w + i, a = C[k], b = C[k + s], c = C[k + s * w], d = C[k + s * w + s];
			for (const [q, v] of [[k + t, (a + b) / 2], [k + t * w, (a + c) / 2], [k + t * w + t, (a + b + c + d) / 4]]) if (F[q] !== F[q]) C[q] = v;
		}
	},

	// ---------------------------------------------------------------- level ground under what is built outside the city
	// The level a site [x0, z0, x1, z1, step] takes, out to the corners of the cells it touches: that of the ground there, within `step` of the road
	// at its gate (0: the level of the road) and never so far from a way near it, or from a site levelled before (done: corner → height), that the bank between the two would be
	// steeper than loose earth holds (SOIL). fits: false where no level does that, or where the bank would not meet the hill within BANK.
	site(H, [x0, z0, x1, z1, step = this.STEP_UP], done = null) {
		const G = this.grid, held = this.held, S = this.SOIL, B = this.BANK, c = G.c, low = (v, o) => Math.floor((v - o) / c) * c + o, high = (v, o) => Math.ceil((v - o) / c) * c + o;
		const a0 = low(x0, G.x0), b0 = low(z0, G.z0), a1 = high(x1, G.x0), b1 = high(z1, G.z0), far = (x, z) => hypot(Math.max(a0 - x, 0, x - a1), Math.max(b0 - z, 0, z - b1));
		let sum = 0, n = 0, gate = 0, m = 0, lo = -Infinity, hi = Infinity, least = Infinity, most = -Infinity, wall = false;
		this._box(G, a0 - B, b0 - B, a1 + B, b1 + B, (k, x, z) => {
			const d = far(x, z);
			if (d > B) return;
			if (!d) { sum += H[k]; n++; wall = wall || held[k] === 2; }
			if (held[k] === 0 && d > B - 1.5 * c) { least = Math.min(least, H[k]); most = Math.max(most, H[k]); }
			if (held[k] !== 1 && !(done && done.has(k))) return;
			const v = held[k] === 1 ? H[k] : done.get(k), bank = S * (held[k] === 1 ? Math.max(d, c) : d);          // (two sites that touch: one level)
			if (held[k] === 1 && d <= 12) { const w = 1 / (4 + d * d); gate += v * w; m += w; }
			lo = Math.max(lo, v - bank); hi = Math.min(hi, v + bank);
		});
		const ground = m ? Math.max(gate / m - step, Math.min(gate / m + step, sum / n)) : sum / n, h = lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, ground)), end = S * (B - 1.5 * c);
		return { a0, b0, a1, b1, far, h, fits: !wall && lo <= hi && most <= h + end && least >= h - end };
	},
	// Cuts and fills the ground to the level of each site; from there it goes back to the hill as steep as loose earth holds, a cutting above and an
	// embankment below. The ways and the massif of the Cristo stay as they are. Returns the corners it moved.
	pads(H, sites) {
		const G = this.grid, S = this.SOIL, B = this.BANK, up = new Map(), down = new Map(), done = new Map(), moved = [];
		for (const r of sites) {
			const { a0, b0, a1, b1, far, h } = this.site(H, r, done);
			this._box(G, a0 - B, b0 - B, a1 + B, b1 + B, (k, x, z) => {
				const d = far(x, z);
				if (this.held[k] || d > B) return;
				if (!d && !done.has(k)) done.set(k, h);
				up.set(k, Math.min(up.has(k) ? up.get(k) : Infinity, h + S * d)); down.set(k, Math.max(down.has(k) ? down.get(k) : -Infinity, h - S * d));
			});
		}
		for (const [k, u] of up) {
			const d = down.get(k), v = done.has(k) ? done.get(k) : Math.max(0, d > u ? (d + u) / 2 : Math.max(d, Math.min(u, H[k])));
			if (v !== H[k]) { H[k] = v; moved.push(k); }
		}
		return moved;
	},

	// ---------------------------------------------------------------- a mesh over the ground
	// The top surface of a mesh { pos, idx } as heights every `step` u (0 where it is not): { x0, z0, x1, z1, w, step, h }.
	raster({ pos, idx }, step = 1) {
		let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
		for (let i = 0; i < pos.length; i += 3) { x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]); z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]); }
		x0 = Math.floor(x0 / step) * step; z0 = Math.floor(z0 / step) * step;
		const w = Math.ceil((x1 - x0) / step) + 2, n = Math.ceil((z1 - z0) / step) + 2, h = new Float32Array(w * n);
		for (let t = 0; t < idx.length; t += 3) {
			const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3], ax = pos[a], az = pos[a + 2], bx = pos[b], bz = pos[b + 2], cx = pos[c], cz = pos[c + 2], den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
			if (Math.abs(den) < 1e-9) continue;
			const i0 = Math.ceil((Math.min(ax, bx, cx) - x0) / step), i1 = Math.floor((Math.max(ax, bx, cx) - x0) / step), j0 = Math.ceil((Math.min(az, bz, cz) - z0) / step), j1 = Math.floor((Math.max(az, bz, cz) - z0) / step);
			for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
				const px = x0 + i * step - cx, pz = z0 + j * step - cz, u = ((bz - cz) * px + (cx - bx) * pz) / den, v = ((cz - az) * px + (ax - cx) * pz) / den;
				if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
				const y = pos[a + 1] * u + pos[b + 1] * v + pos[c + 1] * (1 - u - v), k = j * w + i;
				if (y > h[k]) h[k] = y;
			}
		}
		return { x0, z0, x1: x0 + (w - 1) * step, z1: z0 + (n - 1) * step, w, step, h };
	},
	onRaster(R, x, z) {
		const fx = (x - R.x0) / R.step, fz = (z - R.z0) / R.step, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * R.w + i, h = R.h;
		return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + R.w] * (1 - u) + h[k + R.w + 1] * u) * v;
	},

	// Gullies and ribs down the walls of the massif (the water runs from the summit): nothing next to what is level, up to 9 u on the walls.
	_weather(G, F, H, film) {
		const w = G.w, d = new Float32Array(G.n), C = Corcovado.C;
		for (let k = 0; k < G.n; k++) d[k] = F[k] === F[k] ? 0 : 1e3;
		for (let j = 1; j < G.h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; d[k] = Math.min(d[k], d[k - 1] + 1, d[k - w] + 1, d[k - w - 1] + 1.41, d[k - w + 1] + 1.41); }
		for (let j = G.h - 2; j > 0; j--) for (let i = w - 2; i > 0; i--) { const k = j * w + i; d[k] = Math.min(d[k], d[k + 1] + 1, d[k + w] + 1, d[k + w + 1] + 1.41, d[k + w - 1] + 1.41); }
		for (let j = 1; j < G.h - 1; j++) for (let i = 1; i < w - 1; i++) {
			const k = j * w + i; if (!film[k] || !d[k]) continue;
			const x = G.X(i) - C.x, z = G.Z(j) - C.z, a = Math.atan2(z, x), r = hypot(x, z), slope = Math.min(2.5, hypot(H[k + 1] - H[k - 1], H[k + w] - H[k - w]) / (2 * G.c));
			const rib = WorldMap._fbm(a * 9.5 + 40, r / 90, 3, 97) - 0.5;
			H[k] += film[k] * rib * 7.5 * slope * WorldMap._ss(0.5, 5, d[k]);
		}
	},
};
