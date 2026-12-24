// FOLIAGE PAINTER: the atlas of cut-out branches the trees of the game wear (src/render/Trees3D.js, near models). Every cell is the tip of a
// branch as seen from outside the crown, put together leaf by leaf: the ones behind first, darker, each one shading what lies under it.
//   source   the strip of single leaves (leaves.webp: colour above, opacity below), CC0 photographs of ambientCG
//   drawn    what no photograph gives: the fronds of the palms, the blade of the banana, the feathery leaves, the blossoms
// The atlas has no colour of its own: every cell is brought to a middle grey, and the model gives the green of its species. The colour runs
// under the empty pixels too, so that no mipmap brings a dark rim.
//
//   paint(leaves) → { colour: Float32Array(rgb), alpha: Float32Array }, SIZE × SIZE, 0..1      (the cells: src/art/Foliage.js)
const fs = require('fs'), path = require('path');
const { SIZE, CORNER, CELLS } = new Function(`${fs.readFileSync(path.join(__dirname, '../../src/art/Foliage.js'), 'utf8')}; return Foliage;`)();
const CELL = 256, SS = 3, TAU = Math.PI * 2;
// Leaves of the strip (LEAF.w × LEAF.h each, the foot at the bottom, in the middle), by kind.
const LEAF = { w: 160, h: 320, broad: [0, 1, 2, 3], smooth: [4, 5, 6], twig: [7, 8, 9, 10], heart: [11, 12], saw: [13], count: 14 };

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
function random(seed) { let s = seed >>> 0 || 1; return () => { s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917); s >>>= 0; return (s & 0xffffff) / 0x1000000; }; }

// A sheet to draw on, SS times finer than the atlas.
class Sheet {
	constructor(w, h) { this.w = w * SS; this.h = h * SS; this.rgb = new Float32Array(this.w * this.h * 3); this.a = new Float32Array(this.w * this.h); }

	// Every pixel of the box: `at(x, y)` in pixels of the atlas → [r, g, b, opacity] or null.
	draw(x0, y0, x1, y1, at) {
		const { w, h, rgb, a } = this;
		for (let j = Math.max(0, Math.floor(y0 * SS)); j < Math.min(h, Math.ceil(y1 * SS)); j++) for (let i = Math.max(0, Math.floor(x0 * SS)); i < Math.min(w, Math.ceil(x1 * SS)); i++) {
			const c = at((i + 0.5) / SS, (j + 0.5) / SS);
			if (!c || c[3] <= 0) continue;
			const k = j * w + i, o = c[3];
			for (let q = 0; q < 3; q++) rgb[k * 3 + q] = rgb[k * 3 + q] * (1 - o) + c[q] * o;
			a[k] = 1 - (1 - a[k]) * (1 - o);
		}
	}

	// Darkens what is already there: `at(x, y)` → how much (0..1).
	shade(x0, y0, x1, y1, at) {
		const { w, h, rgb } = this;
		for (let j = Math.max(0, Math.floor(y0 * SS)); j < Math.min(h, Math.ceil(y1 * SS)); j++) for (let i = Math.max(0, Math.floor(x0 * SS)); i < Math.min(w, Math.ceil(x1 * SS)); i++) {
			const s = at((i + 0.5) / SS, (j + 0.5) / SS), k = (j * w + i) * 3;
			if (s > 0) for (let q = 0; q < 3; q++) rgb[k + q] *= 1 - s;
		}
	}
}

// One leaf of the strip: its colour around 1 and its opacity, read at (across −0.5..0.5, along 0..1 from the foot).
class Leaf {
	constructor(strip, index) {
		const { w, h } = LEAF, W = w * LEAF.count, px = strip.data, sum = [0, 0, 0]; let n = 0;
		this.c = new Float32Array(w * h * 3); this.o = new Float32Array(w * h);
		for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
			const k = j * w + i, s = (j * W + index * w + i) * 4, o = ((j + h) * W + index * w + i) * 4;
			this.o[k] = px[o] / 255;
			for (let q = 0; q < 3; q++) this.c[k * 3 + q] = px[s + q];
			if (this.o[k] > 0.9) { n++; for (let q = 0; q < 3; q++) sum[q] += px[s + q]; }
		}
		for (let k = 0; k < this.c.length; k++) this.c[k] /= sum[k % 3] / n;
	}
	read(u, v, out) {
		const { w, h } = LEAF, x = clamp((u + 0.5) * w - 0.5, 0, w - 1.001), y = clamp((1 - v) * h - 0.5, 0, h - 1.001), i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
		const k = j * w + i, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
		for (let q = 0; q < 3; q++) out[q] = this.c[k * 3 + q] * a + this.c[(k + 1) * 3 + q] * b + this.c[(k + w) * 3 + q] * c + this.c[(k + w + 1) * 3 + q] * d;
		out[3] = this.o[k] * a + this.o[k + 1] * b + this.o[k + w] * c + this.o[k + w + 1] * d;
		return out;
	}
}

// Puts a leaf on the sheet with its foot at (x, y), pointing to `angle` (0 = right, a quarter turn = down), `length` × `width` pixels, curved to
// one side (`bend`, a fraction of the length at the tip). `light`: its brightness; one half of the blade takes the sun and the other does not.
function putLeaf(sheet, leaf, { x, y, angle, length, width, bend = 0, light = 1, tint = [1, 1, 1], fold = 0.16 }) {
	const dx = Math.cos(angle), dy = Math.sin(angle), buf = [0, 0, 0, 0], side = dx * 0.5 - dy * 0.85 > 0 ? 1 : -1;      // (the light comes from above, a little to the right)
	const reach = width * 0.75 + Math.abs(bend) * length + 4, x1 = x + dx * length * 1.1, y1 = y + dy * length * 1.1;
	const box = [Math.min(x, x1) - reach, Math.min(y, y1) - reach, Math.max(x, x1) + reach, Math.max(y, y1) + reach];
	const local = (px, py) => { const ex = px - x, ey = py - y, v = (ex * dx + ey * dy) / length, u = (-ex * dy + ey * dx) / width - bend * v * v * length / width; return [u, v]; };
	sheet.shade(...box, (px, py) => {
		const [u, v] = local(px - 1.6, py - 2.6);
		if (v < -0.08 || v > 1.1 || Math.abs(u) > 0.72) return 0;
		return 0.34 * smooth(0.72, 0.34, Math.abs(u)) * smooth(-0.08, 0.1, v) * smooth(1.1, 0.86, v);
	});
	sheet.draw(...box, (px, py) => {
		const [u, v] = local(px, py);
		if (v < 0 || v > 1 || Math.abs(u) > 0.5) return null;
		leaf.read(u, v, buf);
		const half = 1 + fold * side * clamp(u * -14, -1, 1), k = light * half * (0.78 + 0.26 * smooth(0, 0.45, v));
		for (let q = 0; q < 3; q++) buf[q] *= k * tint[q];
		return buf;
	});
}

// A straight twig from a to b, thinner at the end.
function putTwig(sheet, ax, ay, bx, by, thick, light) {
	const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
	sheet.draw(Math.min(ax, bx) - 3, Math.min(ay, by) - 3, Math.max(ax, bx) + 3, Math.max(ay, by) + 3, (px, py) => {
		const t = clamp(((px - ax) * dx + (py - ay) * dy) / l / l), d = Math.hypot(px - ax - dx * t, py - ay - dy * t), r = thick * (1 - 0.6 * t);
		return d > r + 0.4 ? null : [light * 0.86, light * 0.72, light * 0.62, smooth(r + 0.4, r - 0.3, d)];
	});
}

const TINTS = [[1.04, 1, 0.9], [0.94, 1, 1], [1.1, 1.03, 0.84], [0.9, 0.98, 1.04], [1, 1, 1]];
// The layers of a branch tip: behind (dark, wide), middle, in front (light).
const LAYERS = [{ light: 0.5, reach: 1 }, { light: 0.78, reach: 0.97 }, { light: 1.04, reach: 0.9 }];

// The feet of `count` twigs over the disc of the cell, in no order (a piece of the skin of the crown, not a rosette with a middle).
// `reach`: how far a twig goes; none leaves the cell.
function feet(R, count, reach, layer) {
	const M = CELL / 2, room = (M - 7) * layer - reach, list = [];
	for (let k = 0; k < count; k++) {
		const a = k * 2.39996 + layer * 7 + R() * 0.5, d = Math.sqrt((k + 0.4) / count) * room, inner = k < count * 0.3;
		const angle = a + (R() - 0.5) * (inner ? 2.4 : 0.9), back = inner ? reach * 0.55 : 0;      // (the inner ones cross the middle: no hole there)
		list.push({ x: M + Math.cos(a) * d - Math.cos(angle) * back, y: M + Math.sin(a) * d - Math.sin(angle) * back, angle, order: R() });
	}
	return list.sort((p, q) => p.order - q.order);
}

// Twigs with leaves on both sides and one at the tip (the oiti, the jungle).
function sprays(sheet, leaves, R, { twigs, perTwig, twig, length, ratio, bend }) {
	for (const L of LAYERS) for (const F of feet(R, twigs, twig + length * 0.6, L.reach)) {
		const dx = Math.cos(F.angle), dy = Math.sin(F.angle), glow = L.light * (0.84 + R() * 0.34), tint = TINTS[Math.floor(R() * TINTS.length)];
		putTwig(sheet, F.x, F.y, F.x + dx * twig, F.y + dy * twig, 1.1, glow * 0.8);
		for (let k = 0; k <= perTwig; k++) {
			const tip = k === perTwig, f = tip ? 1 : 0.06 + 0.9 * k / perTwig, s = k & 1 ? 1 : -1, l = length * (0.78 + R() * 0.4);
			putLeaf(sheet, leaves[Math.floor(R() * leaves.length)], { x: F.x + dx * twig * f, y: F.y + dy * twig * f, angle: F.angle + (tip ? (R() - 0.5) * 0.4 : s * (0.6 + R() * 0.6)), length: l, width: l * ratio * (0.6 + R() * 0.5), bend: (R() - 0.5) * bend, light: glow * (0.84 + R() * 0.32), tint });
		}
	}
}

// Leaves in a wheel around the tip of each twig (the almond tree of the beaches, the mango). `old`: how many are about to fall (they turn red).
function rosettes(sheet, leaves, R, { wheels, perWheel, length, ratio, bend, old = 0 }) {
	const M = CELL / 2;
	for (const L of LAYERS) for (const F of feet(R, wheels, length * 0.96, L.reach)) {
		const glow = L.light * (0.86 + R() * 0.3), tint = TINTS[Math.floor(R() * TINTS.length)];
		putTwig(sheet, F.x + (M - F.x) * 0.3, F.y + (M - F.y) * 0.3, F.x, F.y, 1.4, glow * 0.7);
		for (let k = 0; k < perWheel; k++) {
			const inner = k % 3 === 2, l = length * (inner ? 0.62 : 0.85 + R() * 0.2), red = R() < old;
			putLeaf(sheet, leaves[Math.floor(R() * leaves.length)], { x: F.x, y: F.y, angle: F.angle + k * 2.39996 + R() * 0.3, length: l, width: l * ratio * (0.7 + R() * 0.45), bend: (R() - 0.5) * bend, light: glow * (inner ? 1.12 : 0.84 + R() * 0.3), tint: red ? [1.7, 0.72, 0.42] : tint });
		}
	}
}

// Whole twigs with their small leaves (the hedges and bushes).
function tufts(sheet, twigs, R, { count, length }) {
	for (const L of LAYERS) for (const F of feet(R, count, length, L.reach)) {
		const l = length * (0.85 + R() * 0.25);
		putLeaf(sheet, twigs[Math.floor(R() * twigs.length)], { x: F.x, y: F.y, angle: F.angle, length: l, width: l * 0.44, bend: (R() - 0.5) * 0.3, light: L.light * (0.86 + R() * 0.3), tint: TINTS[Math.floor(R() * TINTS.length)] });
	}
}

// A small leaflet drawn as an almond shape (for the leaves made of many).
function putLeaflet(sheet, x, y, angle, length, width, light, tint) {
	const dx = Math.cos(angle), dy = Math.sin(angle), x1 = x + dx * length, y1 = y + dy * length;
	sheet.draw(Math.min(x, x1) - width, Math.min(y, y1) - width, Math.max(x, x1) + width, Math.max(y, y1) + width, (px, py) => {
		const ex = px - x, ey = py - y, v = (ex * dx + ey * dy) / length, u = (-ex * dy + ey * dx) / width;
		if (v < 0 || v > 1) return null;
		const half = 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.8)), 0.75), d = half - Math.abs(u);
		if (d <= 0) return null;
		const k = light * (0.86 + 0.24 * v) * (u < 0 ? 1.08 : 0.92);
		return [k * tint[0], k * tint[1], k * tint[2], smooth(0, 0.6 / width, d)];
	});
}

// Leaves made of pairs of small feathers (flamboyant, sibipiruna, jacarandá).
function feathers(sheet, R, { leaves, pairs, length }) {
	for (const L of LAYERS) for (const F of feet(R, leaves, length, L.reach)) {
		const curve = (R() - 0.5) * 0.5, light = L.light * (0.86 + R() * 0.3), tint = TINTS[Math.floor(R() * TINTS.length)];
		for (let k = 1; k <= pairs; k++) {
			const t = k / pairs, a = F.angle + curve * t, x = F.x + Math.cos(a) * length * t, y = F.y + Math.sin(a) * length * t, reach = length * 0.3 * Math.sin(Math.PI * (0.16 + t * 0.72)) + 3;
			for (const s of [-1, 1]) {
				const b = a + s * (1.02 - t * 0.35);
				for (let q = 1; q <= 4; q++) for (const w of [-1, 1]) putLeaflet(sheet, x + Math.cos(b) * reach * q / 4.4, y + Math.sin(b) * reach * q / 4.4, b + w * 0.95, 6.2, 3.4, light * (0.86 + R() * 0.28), tint);
			}
		}
	}
}

// Balls of small blossoms of five petals among a few leaves (the ipê, the flamboyant).
function blossoms(sheet, leaves, R) {
	for (const L of LAYERS) for (const F of feet(R, 15, 26, L.reach)) {
		if (L === LAYERS[0]) for (let k = 0; k < 3; k++) { const l = 24 + R() * 8; putLeaf(sheet, leaves[Math.floor(R() * leaves.length)], { x: F.x, y: F.y, angle: F.angle + (k - 1) * 0.9, length: l, width: l * 0.5, light: 0.5, tint: [0.6, 0.8, 0.45] }); }
		const glow = L.light * (0.86 + R() * 0.28);
		for (let k = 13; k >= 0; k--) {                                          // (a ball: the ones at the rim are turned away, darker)
			const f = Math.sqrt((k + 0.4) / 14), a = k * 2.39996 + R() * 0.6, x = F.x + Math.cos(a) * 19 * f, y = F.y + Math.sin(a) * 19 * f, r = 6 + R() * 2.4, turn = R() * TAU, squash = 1 - 0.4 * f, light = glow * (1.08 - 0.26 * f) * (0.9 + R() * 0.2);
			sheet.shade(x - r * 1.5, y - r * 1.5, x + r * 1.5, y + r * 1.5, (px, py) => 0.26 * smooth(1.4, 0.7, Math.hypot(px - x - 0.8, (py - y - 1.2) / squash) / r));
			sheet.draw(x - r, y - r, x + r, y + r, (px, py) => {
				const ex = px - x, ey = (py - y) / squash, q = Math.hypot(ex, ey) / r, b = Math.atan2(ey, ex) + turn, petal = 0.78 + 0.22 * Math.cos(b * 5);
				if (q > petal) return null;
				const deep = smooth(0.42, 0.08, q), c = light * (0.8 + 0.34 * q);
				return [c * (1 - 0.1 * deep), c * (1 - 0.4 * deep), c * (1 - 0.3 * deep), smooth(0, 0.12, petal - q)];
			});
		}
	}
}

// The frond of a palm: the stalk along x and narrow leaflets on both sides, longest near the middle.
function frond(sheet, R, [, , w, h]) {
	const M = h / 2, x0 = CORNER + 8, L = w - x0 - 6;
	for (const s of [-1, 1]) for (const back of [true, false]) for (let k = 0; k < 74; k++) {
		const t = (k + (back ? 0.5 : 0) + R() * 0.3) / 74, len = (M - 8) * Math.min(1, 0.42 + 2.6 * t) * Math.pow(1 - Math.pow(t, 3.4), 0.5) * (0.88 + R() * 0.12), x = x0 + 26 + (L - 40) * t;
		if (len < 8) continue;
		putLeaflet(sheet, x, M + s * 1.5, s * (1.12 - t * 0.62 + (R() - 0.5) * 0.12), len, 11 * (0.8 + R() * 0.3), (back ? 0.6 : 0.95) * (0.86 + R() * 0.3), TINTS[Math.floor(R() * TINTS.length)]);
	}
	sheet.draw(x0, 0, w, h, (px, py) => { const t = (px - x0) / L, r = 4.4 * (1 - t) + 0.8, d = Math.abs(py - M); return d > r ? null : [1.2, 1.12, 0.84, smooth(r, r - 0.8, d)]; });
}

// The blade of the banana: ribs across, the pale stalk in the middle, torn by the wind.
function banana(sheet, R, [, , w, h]) {
	const M = h / 2, x0 = 8, L = w - 16, tears = [];
	for (const s of [-1, 1]) for (let k = 0; k < 9; k++) tears.push([s, 0.1 + 0.86 * (k + R() * 0.8) / 9, 0.012 + R() * 0.02, 0.15 + R() * 0.45]);
	sheet.draw(0, 0, w, h, (px, py) => {
		const t = (px - x0) / L; if (t <= 0 || t >= 1) return null;
		const s = Math.sign(py - M) || 1, half = (M - 6) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.98)), 0.42), u = Math.abs(py - M) / half;
		if (u >= 1) return null;
		const slant = t - u * 0.05;                                             // (the ribs lean towards the tip)
		for (const [side, at, wide, deep] of tears) if (side === s && u > deep && Math.abs(slant - at) < wide * (u - deep) / (1 - deep)) return null;
		const rib = 0.5 + 0.5 * Math.cos(slant * L / 5.5 * TAU / 2), stalk = smooth(0.05, 0.02, u), dry = smooth(0.86, 1, u) * 0.5;
		const k = (s < 0 ? 1.08 : 0.9) * (0.92 + 0.12 * rib) * (1 - 0.18 * u);
		return [k * (1 + stalk * 0.5 + dry * 0.5), k * (1 + stalk * 0.4 - dry * 0.05), k * (1 + stalk * 0.35 - dry * 0.25), smooth(0, 0.02, 1 - u)];
	});
}

const PAINT = {
	frond: (S, L, R, box) => frond(S, R, box), banana: (S, L, R, box) => banana(S, R, box),
	feather0: (S, L, R) => feathers(S, R, { leaves: 19, pairs: 9, length: 66 }), feather1: (S, L, R) => feathers(S, R, { leaves: 21, pairs: 8, length: 58 }),
	oiti0: (S, L, R) => sprays(S, L.smooth.concat(L.broad), R, { twigs: 26, perTwig: 8, twig: 40, length: 25, ratio: 0.6, bend: 0.35 }), oiti1: (S, L, R) => sprays(S, L.smooth.concat(L.broad), R, { twigs: 22, perTwig: 9, twig: 48, length: 27, ratio: 0.56, bend: 0.35 }),
	amendoeira0: (S, L, R) => rosettes(S, L.broad, R, { wheels: 19, perWheel: 9, length: 37, ratio: 0.62, bend: 0.25, old: 0.02 }), amendoeira1: (S, L, R) => rosettes(S, L.broad, R, { wheels: 22, perWheel: 8, length: 34, ratio: 0.64, bend: 0.25 }),
	mango: (S, L, R) => rosettes(S, L.broad.concat(L.smooth), R, { wheels: 22, perWheel: 11, length: 40, ratio: 0.33, bend: 0.5 }),
	bush0: (S, L, R) => tufts(S, L.twig, R, { count: 21, length: 72 }), bush1: (S, L, R) => tufts(S, L.twig, R, { count: 26, length: 62 }),
	flower: (S, L, R) => blossoms(S, L.smooth, R),
};

// Fills the empty pixels of a cell with the colour around them: coarser and coarser averages, read back where there is nothing.
function bleed(rgb, a, w, h) {
	if (w < 2 || h < 2) return;
	const W = w >> 1, H = h >> 1, c = new Float32Array(W * H * 3), b = new Float32Array(W * H);
	for (let j = 0; j < H * 2; j++) for (let i = 0; i < W * 2; i++) { const k = j * w + i, q = (j >> 1) * W + (i >> 1); b[q] += a[k] / 4; for (let n = 0; n < 3; n++) c[q * 3 + n] += rgb[k * 3 + n] * a[k] / 4; }
	for (let q = 0; q < W * H; q++) if (b[q] > 0) { for (let n = 0; n < 3; n++) c[q * 3 + n] /= b[q]; b[q] = 1; }
	bleed(c, b, W, H);
	for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
		const k = j * w + i, q = Math.min(H - 1, j >> 1) * W + Math.min(W - 1, i >> 1);
		if (a[k] < 1) for (let n = 0; n < 3; n++) rgb[k * 3 + n] = rgb[k * 3 + n] * a[k] + c[q * 3 + n] * (1 - a[k]);
	}
}

function paint(strip) {
	const all = Array.from({ length: LEAF.count }, (_, k) => new Leaf(strip, k)), leaves = {};
	for (const kind of ['broad', 'smooth', 'twig', 'heart', 'saw']) leaves[kind] = LEAF[kind].map((k) => all[k]);
	const colour = new Float32Array(SIZE * SIZE * 3).fill(0.5), alpha = new Float32Array(SIZE * SIZE);
	Object.entries(CELLS).forEach(([name, box], n) => {
		const [x0, y0, w, h] = box, sheet = new Sheet(w, h), rgb = new Float32Array(w * h * 3), a = new Float32Array(w * h), sum = [0, 0, 0]; let all = 0;
		PAINT[name](sheet, leaves, random(977 + n * 131), box);
		for (let j = 0; j < sheet.h; j++) for (let i = 0; i < sheet.w; i++) { const k = j * sheet.w + i, q = Math.floor(j / SS) * w + Math.floor(i / SS), o = sheet.a[k]; a[q] += o; for (let c = 0; c < 3; c++) rgb[q * 3 + c] += sheet.rgb[k * 3 + c]; }
		for (let q = 0; q < w * h; q++) { const o = a[q]; for (let c = 0; c < 3; c++) { if (o > 0) rgb[q * 3 + c] /= o; sum[c] += rgb[q * 3 + c] * o; } all += o; a[q] = o / SS / SS; }
		for (let k = 0; k < rgb.length; k++) rgb[k] *= 0.5 / (sum[k % 3] / all);
		bleed(rgb, a, w, h);
		for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const q = j * w + i, k = (y0 + j) * SIZE + x0 + i; alpha[k] = a[q]; for (let c = 0; c < 3; c++) colour[k * 3 + c] = clamp(rgb[q * 3 + c]); }
	});
	for (let j = 0; j < CORNER; j++) for (let i = 0; i < CORNER; i++) alpha[j * SIZE + i] = 1;      // (the full corner: Foliage.SOLID)
	return { colour, alpha };
}

module.exports = { SIZE, LEAF, paint };
