// PAVING PAINTER: the pavements of Rio, computed from nothing (no photograph is copied). Every pavement is a square tile of SIZE metres that
// repeats without a seam, given as a colour map and a height map (the relief of the stones: build.cjs turns it into a normal map).
//   portuguesa    small limestone cubes laid by hand, with a few dark ones: the everyday sidewalk of the Zona Sul
//   losango       slabs in diamonds between bands of dark stone: the sidewalks of the Centro
//   ondas         the waves of Copacabana, along the tile's x (the promenade runs that way)
//   ipanema       black and white interlocked shapes, each a metre wide
//   cimento       slabs of cement of one metre with their joints: the suburbs
//   cimento_velho the same slabs years later: patched, stained, cracked, earth in the joints
//   patio         yards of concrete: panels of two metres, trowelled, with old stains
//   granito       the kerb: blocks of granite a metre long (x along the kerb)
//   asfalto       asphalt: the grain of the gravel and nothing else (what is worn, patched or painted comes on top, in the world)
//   ciclovia      the red asphalt of the cycleways, faded by the sun
//   paralelepipedo   setts of granite in rows across the street (y along the street)
const PX = 512, SIZE = 4, TAU = Math.PI * 2;

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (i, n) => ((i % n) + n) % n;
function hash(x, y, seed) {
	let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647 / 3 | 0);
	h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}
// Smooth noise 0..1 that repeats every `cells` cells: (u, v) are fractions of the tile.
function noise(u, v, cells, seed) {
	const x = u * cells, y = v * cells, i = Math.floor(x), j = Math.floor(y), fx = smooth(0, 1, x - i), fy = smooth(0, 1, y - j);
	const at = (a, b) => hash(wrap(a, cells), wrap(b, cells), seed);
	return mix(mix(at(i, j), at(i + 1, j), fx), mix(at(i, j + 1), at(i + 1, j + 1), fx), fy);
}
const fbm = (u, v, cells, seed, octaves = 4) => { let sum = 0, amp = 1, all = 0; for (let k = 0; k < octaves; k++) { sum += noise(u, v, cells << k, seed + k * 17) * amp; all += amp; amp *= 0.55; } return sum / all; };

// Cubes of stone laid by hand: a grid of `count` × `count` with every stone a little out of its place, rows out of step.
class Stones {
	constructor(count, seed, jitter = 0.32) { this.count = count; this.seed = seed; this.jitter = jitter; this.step = SIZE / count; }
	// The stone under (x, z) metres: `id`, its middle (mx, mz) and `gap`, how far the point is from the joint (0 in the joint, in stones).
	at(x, z) {
		const { count: n, seed, jitter, step } = this, X = x / step, Z = z / step, i0 = Math.floor(X), j0 = Math.floor(Z);
		let d1 = Infinity, d2 = Infinity, best = null;
		for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
			const a = wrap(i, n), b = wrap(j, n), sx = i + 0.5 + (b & 1 ? 0.25 : -0.25) + (hash(a, b, seed) - 0.5) * jitter * 2, sz = j + 0.5 + (hash(a, b, seed + 1) - 0.5) * jitter * 2;
			const dx = Math.abs(X - sx), dz = Math.abs(Z - sz), d = Math.max(dx, dz) * 0.62 + Math.hypot(dx, dz) * 0.38;
			if (d < d1) { d2 = d1; d1 = d; best = [a * n + b, sx * step, sz * step]; } else if (d < d2) d2 = d;
		}
		return { id: best[0], mx: best[1], mz: best[2], gap: d2 - d1 };
	}
}

const LIGHT = [188, 178, 164], DARK = [78, 78, 80], SAND = [122, 112, 98], CEMENT = [158, 152, 143], EARTH = [112, 96, 78];
const scale = (c, k) => c.map((v) => v * k);
const blend = (a, b, t) => a.map((v, k) => mix(v, b[k], t));

// Pavement of cubes: `dark(mx, mz)` says which stones are black (asked at the middle of each stone: the drawing follows the stones).
function cubes(x, z, stones, dark, seed) {
	const s = stones.at(x, z), black = dark(s.mx, s.mz) || hash(s.id, 3, seed) < 0.012, tone = 0.86 + 0.28 * hash(s.id, 1, seed), warm = (hash(s.id, 2, seed) - 0.5) * 0.09;
	const face = black ? scale(DARK, 0.82 + 0.36 * hash(s.id, 1, seed)) : [LIGHT[0] * tone * (1 + warm), LIGHT[1] * tone, LIGHT[2] * tone * (1 - warm)];
	const top = smooth(0.05, 0.2, s.gap);
	return { color: blend(scale(SAND, black ? 0.62 : 0.86), face, top), height: top * 0.8 + 0.2 * hash(s.id, 5, 0) };      // (the relief does not depend on the drawing: one normal map for all)
}

// Slabs of cement: joints every metre, each slab with its own tone.
function slabs(x, z, seed, old) {
	const u = x / SIZE, v = z / SIZE, i = Math.floor(x), j = Math.floor(z), near = Math.min(x - i, i + 1 - x, z - j, j + 1 - z), id = hash(wrap(i, SIZE), wrap(j, SIZE), seed);
	const wander = old ? (fbm(u, v, 24, seed + 9, 2) - 0.5) * 0.03 : 0, joint = 1 - smooth(0.004, old ? 0.02 : 0.013, near + wander);
	let tone = (old ? 0.86 : 0.95) + (old ? 0.2 : 0.09) * id + (fbm(u, v, 6, seed + 1) - 0.5) * (old ? 0.22 : 0.1) + (hash(x * 128, z * 128, seed + 2) - 0.5) * 0.07, height = 0.7 + fbm(u, v, 40, seed + 3, 3) * 0.3 - joint * 0.7;
	let color = scale(CEMENT, tone);
	if (old) {
		const crack = Math.abs(fbm(u, v, 5, seed + 5, 5) - 0.5), open = (1 - smooth(0.001, 0.005, crack)) * smooth(0.55, 0.7, fbm(u, v, 3, seed + 6, 2)), dirt = smooth(0.5, 0.85, fbm(u, v, 4, seed + 7, 5));
		color = blend(color, EARTH, dirt * 0.3);
		color = blend(color, scale(EARTH, 0.6), open * 0.45);
		height -= open * 0.6;
	}
	return { color: blend(color, scale(old ? EARTH : CEMENT, old ? 0.7 : 0.56), joint * 0.8), height };
}

// Setts: rows of 1/8 m across x, every stone with its own length and a rounded back.
const ROWS = 32, PER_ROW = 21;
function setts(x, z, seed) {
	const v = z / SIZE * ROWS, row = Math.floor(v), j = wrap(row, ROWS), shift = hash(j, 0, seed), end = (i) => i + (hash(wrap(i, PER_ROW), j, seed + 1) - 0.5) * 0.42;
	const u = x / SIZE * PER_ROW + shift;
	let i = Math.floor(u);
	if (u < end(i)) i--; else if (u >= end(i + 1)) i++;
	const a = end(i), b = end(i + 1), id = wrap(i, PER_ROW), w = SIZE / PER_ROW, wob = (fbm(x / SIZE, z / SIZE, 48, seed + 2, 2) - 0.5) * 0.02;
	const edge = Math.min((u - a) * w, (b - u) * w, (v - row) * SIZE / ROWS, (row + 1 - v) * SIZE / ROWS) + wob, top = smooth(0.004, 0.03, edge);
	const tone = 0.74 + 0.42 * hash(id, j, seed + 3), pink = Math.max(0, hash(id, j, seed + 4) - 0.72) * 0.22, grain = (hash(x * 128, z * 128, seed + 5) - 0.5) * 0.12;
	return { color: blend([64, 58, 48], [122 * (1 + pink), 117, 109].map((c) => c * (tone + grain)), smooth(0.002, 0.016, edge)), height: top * (0.86 + 0.14 * hash(id, j, seed + 6)) };
}

const LOZENGE = SIZE / 3, BAND = 0.1;                                             // a diamond every 1.33 m; half of the width of a band
// Asphalt: gravel in a binder of `color`.
function asphalt(x, z, color) {
	const u = x / SIZE, v = z / SIZE, stone = hash(x * 128, z * 128, 61), fine = noise(u, v, 256, 62), tone = 1 + (stone - 0.5) * 0.34 + (stone > 0.94 ? 0.24 : stone < 0.06 ? -0.16 : 0) + (fine - 0.5) * 0.2 + (fbm(u, v, 12, 63, 3) - 0.5) * 0.08;
	return { color: scale(color, tone), height: 0.35 + 0.5 * stone + 0.3 * fine };
}

const PAINT = {
	portuguesa(x, z) { return cubes(x, z, this.stones, () => false, 11); },
	ondas(x, z) { return cubes(x, z, this.stones, (mx, mz) => wrap(Math.floor(mz + 0.62 * Math.sin(mx / SIZE * TAU)), 2) === 1, 12); },
	ipanema(x, z) {
		const wave = (v) => Math.sin(v * Math.PI), swell = (a, b) => 0.24 * Math.cos(a * Math.PI) * wave(b);      // (the black ones swell to the sides, the white ones up and down)
		return cubes(x, z, this.stones, (mx, mz) => wave(mx + swell(mx, mz)) * wave(mz - swell(mz, mx)) > 0, 13);
	},
	losango(x, z) {
		const line = (px, pz) => { const a = (px + pz) / LOZENGE, b = (px - pz) / LOZENGE, off = (q) => Math.abs(q - Math.round(q)) * LOZENGE * Math.SQRT1_2; return Math.min(off(a), off(b)); };
		const d = line(x, z);
		if (d < BAND) return cubes(x, z, this.stones, () => true, 14);
		const a = Math.floor((x + z) / LOZENGE), b = Math.floor((x - z) / LOZENGE), slab = [wrap(a + b + 1, 6), wrap(a - b, 6)];      // (its middle, in half diamonds: the same slab across the seam)
		if (hash(slab[0], slab[1], 15) < 0.12) return cubes(x, z, this.stones, () => false, 14);
		const u = x / SIZE, v = z / SIZE, edge = 1 - smooth(0.004, 0.012, d - BAND);
		const tone = 1.0 + 0.09 * (hash(slab[0], slab[1], 16) - 0.5) + (fbm(u, v, 7, 17) - 0.5) * 0.09 + (hash(x * 128, z * 128, 18) - 0.5) * 0.13;
		return { color: blend(scale(LIGHT, tone * 0.93), scale(SAND, 0.6), edge * 0.7), height: 0.9 - edge * 0.5 };
	},
	cimento(x, z) { return slabs(x, z, 21, false); },
	cimento_velho(x, z) { return slabs(x, z, 31, true); },
	patio(x, z) {
		const u = x / SIZE, v = z / SIZE, i = Math.floor(x / 2), j = Math.floor(z / 2), near = Math.min(x - i * 2, i * 2 + 2 - x, z - j * 2, j * 2 + 2 - z), joint = 1 - smooth(0.006, 0.02, near);
		const tone = 0.9 + 0.08 * hash(wrap(i, 2), wrap(j, 2), 51) + (fbm(u, v, 5, 52) - 0.5) * 0.2 + (fbm(u, v, 64, 53, 2) - 0.5) * 0.05 + (hash(x * 128, z * 128, 54) - 0.5) * 0.06, stain = smooth(0.58, 0.8, fbm(u, v, 3, 55, 4));
		return { color: blend(blend(scale(CEMENT, tone), scale(EARTH, 0.8), stain * 0.22), scale(CEMENT, 0.45), joint * 0.85), height: 0.8 + 0.1 * fbm(u, v, 50, 56, 2) - joint * 0.7 };
	},
	asfalto(x, z) { return asphalt(x, z, [87, 88, 88]); },
	ciclovia(x, z) { return asphalt(x, z, [134, 86, 74]); },
	paralelepipedo(x, z) { return setts(x, z, 71); },
	granito(x, z) {
		const i = Math.floor(x), joint = 1 - smooth(0.006, 0.02, Math.min(x - i, i + 1 - x)), u = x / SIZE, v = z / SIZE, fleck = hash(x * 100, z * 100, 41);
		const tone = 0.95 + 0.1 * hash(i, 0, 42) + (fbm(u, v, 9, 43) - 0.5) * 0.14 + (fleck < 0.16 ? -0.2 : fleck > 0.9 ? 0.12 : 0);
		return { color: blend(scale([146, 142, 136], tone), [62, 58, 52], joint * 0.85), height: 0.8 + 0.1 * fleck - joint * 0.6 };
	},
};

const PLAIN = new Set(['asfalto', 'ciclovia', 'paralelepipedo']);                             // (no large stains: whole streets of it would show the tile)
// The tile `kind`: { rgb, height }, PX × PX.
function paint(kind) {
	const rgb = new Float32Array(PX * PX * 3), height = new Float32Array(PX * PX), painter = { stones: new Stones(64, 7), at: PAINT[kind] };
	for (let j = 0; j < PX; j++) for (let i = 0; i < PX; i++) {
		const u = (i + 0.5) / PX, v = (j + 0.5) / PX, p = painter.at(u * SIZE, v * SIZE), grime = PLAIN.has(kind) ? 1 : 1 + (fbm(u, v, 3, 91) - 0.5) * 0.12, k = j * PX + i;
		for (let c = 0; c < 3; c++) rgb[k * 3 + c] = clamp(p.color[c] * grime, 0, 255);
		height[k] = p.height;
	}
	return { rgb, height };
}

module.exports = { PX, SIZE, KINDS: Object.keys(PAINT), paint, wrap };
