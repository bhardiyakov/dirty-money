// ============================================================================
// ZonaSul: the two shores that are not straight (the streets come from the road atlas, map/RoadAtlas.js).
//   • The SOUTH of the city (Enseada, Costa Azul, Praia Bonita): the coast runs in a diagonal, from the Beira-Mar to the beach of the
//     south; the Av. Marítima follows it, with the promenade and the wide sand between it and the sea.
//       coastDist(x, z)   signed distance to the coast line (+ = city side)     coastSand(x, z)   the wide sand     inSouth(x, z)
//   • The ILHA DO ALMIRANTE: its spine runs from south to north through the middle of the island.
//       isleDepth(x, z)   distance to the spine
// ============================================================================

const ZonaSul = {
	coast: null,          // { F } the coast line of the south of the city
	isle: null,           // { F } the spine of the island

	_smooth(A, r, n = 2) {
		let a = A;
		for (let k = 0; k < n; k++) a = a.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - r); j <= Math.min(a.length - 1, i + r); j++) { s += a[j]; c++; } return s / c; });
		return a;
	},
	// Espinha: polilinha [[x, z]...] reamostrada a cada 4 u; side = +1 → v positivo à esquerda de quem anda nela.
	frame(pts, side = 1) {
		const P = RuralRoads._resample(pts, 4), cum = [0];
		for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
		const L = cum[cum.length - 1];
		const at = (u) => {
			let i;
			if (u <= 0) i = 0; else if (u >= L) i = P.length - 2; else { let lo = 0, hi = P.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= u) lo = m; else hi = m; } i = lo; }
			const a = P[i], b = P[i + 1], l = (cum[i + 1] - cum[i]) || 1, t = (u - cum[i]) / l, tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l;
			return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, tx, tz, nx: -tz * side, nz: tx * side };
		};
		// (x, z) → { u, v } (projeção na espinha; v com o sinal do lado)
		const uv = (x, z) => {
			let bd = Infinity, bu = 0, bv = 0;
			for (let i = 0; i + 1 < P.length; i++) {
				const a = P[i], b = P[i + 1], sx = b[0] - a[0], sz = b[1] - a[1], l2 = sx * sx + sz * sz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (z - a[1]) * sz) / l2));
				const qx = a[0] + sx * t, qz = a[1] + sz * t, d = hypot(x - qx, z - qz);
				if (d < bd) { bd = d; bu = cum[i] + t * Math.sqrt(l2); const l = Math.sqrt(l2); bv = ((x - qx) * (-sz / l) + (z - qz) * (sx / l)) * side; }
			}
			return { u: bu, v: bv };
		};
		return { P, cum, L, at, uv, side };
	},

	// ------------------------------------------------------------------ south of the city
	COAST: [[205, -100], [181, -213], [170, -385], [127, -535], [73, -685], [-2, -814], [-120, -921], [-271, -936], [-420, -940]],
	_coastFrame() {
		if (this.coast) return this.coast;
		let pts = this.COAST.map((p) => p.slice());
		for (let k = 0; k < 3; k++) pts = CG_chaikin(pts);
		return (this.coast = { F: this.frame(pts, -1) });                             // anda para o sul: para dentro (oeste/norte) é a direita
	},
	// Distância à orla com sinal (+ para dentro da cidade, − para o mar), só no sul (fora: grande).
	coastDist(x, z) {
		if (z > -120 || x > 320 || x < -440) return 999;
		return this._coastFrame().F.uv(x, z).v;
	},
	// Areia larga entre a Av. Marítima e o mar
	coastSand(x, z) { return z < -150 && z > -950 && x > -140 && x < 300 && this.coastDist(x, z) < -9; },
	inSouth(x, z) { return z < -210 && x > -198 && this.coastDist(x, z) > -4; },

	// ------------------------------------------------------------------ island
	// O: o contorno da Av. Litorânea (CityGrid.islandO).
	isleSpine(O) {
		const zs = [], xs = [];
		for (let z = -880; z <= 960; z += 12) {
			let a = null, b = null;
			for (let x = 340; x < 900; x += 4) if (CityGrid._oIn(O, x, z)) { if (a === null) a = x; b = x; }
			if (a !== null) { zs.push(z); xs.push((a + b) / 2); }
		}
		const sx = this._smooth(xs, 8, 3);
		this.isle = { F: this.frame(zs.map((z, i) => [sx[i], z]), 1) };
	},
	isleDepth(x, z) { return Math.abs(this.isle.F.uv(x, z).v); },
};

function CG_chaikin(P) {
	const out = [P[0]];
	for (let i = 0; i + 1 < P.length; i++) { const a = P[i], b = P[i + 1]; out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
	out.push(P[P.length - 1]);
	return out;
}
