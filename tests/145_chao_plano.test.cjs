// THE GROUND HAS ONE SURFACE AT A TIME (map/WorldBuilder.js, map/CityGrid.js, map/RoadPlan.js), in Node (nodeworld.cjs), over the whole map: the
// triangles that are really drawn are painted on a grid of half a metre and compared. No sidewalk, square or lawn lies on the asphalt, no two
// pavements on each other, no crosswalk on another one or off the street, and there is no hole between a street and its sidewalk.
const { load } = require('./nodeworld.cjs');

const CELL = 0.5;
const KIND = { road: 1, junction: 2, bridge: 4, kerb: 8, sidewalk: 16, plaza: 32, grass: 64, sand: 128, concrete: 256, lot: 512, earth: 1024, crosswalk: 2048 };
const ROAD = KIND.road | KIND.junction, PAVED = [KIND.sidewalk, KIND.plaza, KIND.grass, KIND.sand], ON_BLOCK = PAVED.reduce((a, b) => a | b) | KIND.lot;
const ANY = ROAD | ON_BLOCK | KIND.bridge | KIND.kerb | KIND.concrete | KIND.earth;
// Which surface a batch of the WorldBuilder is, by its key.
const BATCHES = [[/^sett@/, 'road'], [/^(curb|gutter)@/, 'kerb'], [/^asphalt(_low)?@/, 'junction'], [/^(broad|xroad)/, 'bridge'], [/^[bx]?sidewalk/, 'sidewalk'], [/^(open|yard)_plaza/, 'plaza'],
	[/^(open|yard)_grass/, 'grass'], [/^(open|yard)_sand/, 'sand'], [/^(open|yard)_concrete/, 'concrete'], [/^open_asphalt/, 'lot'], [/^(road|open|yard)_/, 'earth']];
const kindOf = (key) => { const found = BATCHES.find(([test]) => test.test(key)); return found ? KIND[found[1]] : 0; };

class Grid {
	constructor({ minX, minZ, maxX, maxZ }) {
		Object.assign(this, { x0: minX, z0: minZ, nx: Math.round((maxX - minX) / CELL), nz: Math.round((maxZ - minZ) / CELL) });
		this.kinds = new Uint16Array(this.nx * this.nz); this.crosswalks = new Uint8Array(this.nx * this.nz);
	}
	// Calls visit(cell, x, z) for the middle of each cell in the box.
	each(xa, za, xb, zb, visit) {
		const { nx, x0, z0 } = this, first = (v, o) => Math.max(0, Math.ceil((v - o) / CELL - 0.5)), last = (v, o, n) => Math.min(n - 1, Math.floor((v - o) / CELL - 0.5));
		for (let j = first(za, z0), jn = last(zb, z0, this.nz); j <= jn; j++) for (let i = first(xa, x0), im = last(xb, x0, nx); i <= im; i++) visit(j * nx + i, x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL);
	}
	paint(kind, P, I) {
		for (let t = 0; t + 2 < I.length; t += 3) {
			const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], ax = P[a], az = P[a + 2], bx = P[b], bz = P[b + 2], cx = P[c], cz = P[c + 2], area = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
			if (Math.abs(area) < 1e-6 || Math.min(P[a + 1], P[b + 1], P[c + 1]) > 0.6) continue;			// (a viaduct passes over: only what lies on the ground)
			this.each(Math.min(ax, bx, cx), Math.min(az, bz, cz), Math.max(ax, bx, cx), Math.max(az, bz, cz), (k, x, z) => {
				const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / area, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / area;
				if (u >= 0 && v >= 0 && u + v <= 1) this.kinds[k] |= kind;
			});
		}
	}
	// The crosswalks of the plan (their paint is in the decals); `walk` = the record of CityGrid.crosswalks.
	crosswalk(walk) {
		const free = walk.axis === 'o', alongX = walk.axis === 'x', cx = free ? walk.cx : (walk.x0 + walk.x1) / 2, cz = free ? walk.cz : (walk.z0 + walk.z1) / 2, ux = free ? walk.ux : +alongX, uz = free ? walk.uz : +!alongX;
		const [lx, lz] = [(walk.x1 - walk.x0) / 2, (walk.z1 - walk.z0) / 2], long = (free ? walk.hl : alongX ? lx : lz) - 1, wide = free ? walk.hd : alongX ? lz : lx, r = Math.hypot(long, wide);
		this.each(cx - r, cz - r, cx + r, cz + r, (k, x, z) => {
			if (Math.abs((x - cx) * ux + (z - cz) * uz) < long && Math.abs((z - cz) * ux - (x - cx) * uz) < wide) { this.kinds[k] |= KIND.crosswalk; this.crosswalks[k]++; }
		});
	}
	// A raised island (median, roundabout) is meant to stand on the asphalt: only the asphalt stays there.
	island(poly, inside) {
		const X = poly.map((p) => p[0]), Z = poly.map((p) => p[1]);
		this.each(Math.min(...X) - 1, Math.min(...Z) - 1, Math.max(...X) + 1, Math.max(...Z) + 1, (k, x, z) => { if (inside(poly, x, z)) this.kinds[k] &= ~ON_BLOCK; });
	}
	// Whether there is a cell of `mask` within r metres of each cell.
	near(mask, r) {
		const { nx, nz, kinds } = this, n = Math.round(r / CELL), out = new Uint8Array(nx * nz);
		for (let k = 0; k < kinds.length; k++) {
			if (!(kinds[k] & mask)) continue;
			const i = k % nx, j = (k - i) / nx;
			for (let b = Math.max(0, j - n); b <= Math.min(nz - 1, j + n); b++) for (let a = Math.max(0, i - n); a <= Math.min(nx - 1, i + n); a++) out[b * nx + a] = 1;
		}
		return out;
	}
	// The places (groups of neighbouring cells) where `wrong(kinds, cell)` is true, at least `min` m² each, the largest first.
	places(wrong, min = 1) {
		const { nx, nz, kinds } = this, seen = new Uint8Array(nx * nz), out = [];
		for (let k = 0; k < kinds.length; k++) {
			if (seen[k] || !wrong(kinds[k], k)) continue;
			const stack = [k]; let n = 0, sx = 0, sz = 0; seen[k] = 1;
			while (stack.length) {
				const q = stack.pop(), i = q % nx, j = (q - i) / nx; n++; sx += i; sz += j;
				for (let b = Math.max(0, j - 2); b <= Math.min(nz - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(nx - 1, i + 2); a++) { const m = b * nx + a; if (!seen[m] && wrong(kinds[m], m)) { seen[m] = 1; stack.push(m); } }
			}
			if (n * CELL * CELL >= min) out.push({ area: n * CELL * CELL, x: Math.round(this.x0 + (sx / n + 0.5) * CELL), z: Math.round(this.z0 + (sz / n + 0.5) * CELL) });
		}
		return out.sort((a, b) => b.area - a.area);
	}
}

// The map of the game (pause menu, minimap) drawn around a few places into a canvas that refuses numbers that are not finite: what fails.
function mapFaults(world, places) {
	const map = world.eval('MapRenderer'), faults = [];
	let calls = 0;
	const canvas = new Proxy({}, {
		get: (own, key) => (key in own ? own[key] : (...args) => {
			calls++;
			if (args.some((v) => typeof v === 'number' && !Number.isFinite(v))) throw new Error(`${String(key)}(${args.join(', ')})`);
			return canvas;
		}),
		set: (own, key, value) => { own[key] = value; return true; },
	});
	for (const [x, z, scale] of places) {
		calls = 0;
		try { map.drawView(canvas, 1200, 1200, x, z, scale, {}); } catch (e) { faults.push(`${x},${z}: ${e.message}`); }
		if (calls < 500) faults.push(`${x},${z}: só ${calls} traços`);
	}
	return faults;
}

// The earth along the highways lies over the side of the asphalt (WorldBuilder._verge). On a slope each surface is cut where its own points are: how
// many places of the side of the road come out through the earth, and in how many it was looked at.
function buried(world) {
	const CUT = 4, cell = (x, z) => `${Math.floor(x / CUT)}|${Math.floor(z / CUT)}`, layers = { asphalt: new Map(), blend_earth: new Map() };
	const batches = world.eval(`(() => {
		const W = Object.assign(Object.create(WorldBuilder.prototype), { scene: null, mats: {}, batches: {}, meshes: [], colliders: [], navTargets: [] });
		W._roads(); W._groundBlend();
		return Object.entries(W.batches).filter(([key, b]) => !b.empty && /^(asphalt|blend_earth)@/.test(key)).map(([key, b]) => { b._unspill(); b._relief(null, true); return [key.split('@')[0], b.pos, b.idx]; });
	})()`);
	for (const [key, P, I] of batches) for (let t = 0; t < I.length; t += 3) {
		const T = [I[t], I[t + 1], I[t + 2]].map((v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]), X = T.map((p) => p[0]), Z = T.map((p) => p[2]);
		for (let x = Math.floor(Math.min(...X) / CUT) * CUT; x <= Math.max(...X); x += CUT) for (let z = Math.floor(Math.min(...Z) / CUT) * CUT; z <= Math.max(...Z); z += CUT) {
			const k = cell(x, z), layer = layers[key]; if (!layer.has(k)) layer.set(k, []); layer.get(k).push(T);
		}
	}
	const height = (layer, x, z) => (layer.get(cell(x, z)) || []).reduce((top, [a, b, c]) => {
		const area = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]), u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / area, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / area;
		return u >= 0 && v >= 0 && u + v <= 1 ? Math.max(top, u * a[1] + v * b[1] + (1 - u - v) * c[1]) : top;
	}, -Infinity);
	const places = world.eval(`RoadPlan.edges.filter((e) => WorldBuilder.prototype._verged(e)).flatMap((e) => {
		const L = [], l = e.w / 2 - WorldBuilder.VERGE.dust / 2;
		for (let s = e.cutA + 1; s < e.len - e.cutB - 1; s++) { const p = RoadPlan.at(e, s, {}); for (const k of [l, -l]) L.push([p.x - p.tz * k, p.z + p.tx * k]); }
		return L;
	})`);
	let looked = 0, under = 0;
	for (const [x, z] of places) {
		const road = height(layers.asphalt, x, z), earth = height(layers.blend_earth, x, z);
		if (road === -Infinity || earth === -Infinity) continue;
		looked++; if (earth <= road) under++;
	}
	return { looked, under };
}

module.exports = {
	name: 'chao_plano',
	async run(ctx, c) {
		const world = load();
		world.plan();
		const { CityGrid, RoadPlan, PolyKit, Config } = world.eval('({ CityGrid, RoadPlan, PolyKit, Config })'), grid = new Grid(Config.world);
		for (const [key, P, I] of world.ground()) { const kind = kindOf(key); if (kind) grid.paint(kind, P, I); }
		for (const walk of CityGrid.crosswalks) if (!walk.bare) grid.crosswalk(walk);
		const inside = (P, x, z) => PolyKit.contains(P, x, z) || PolyKit.edgeDist(P, x, z) < 1, ring = (n) => Array.from({ length: 24 }, (_, i) => [n.round.cx + Math.cos(i / 24 * 2 * Math.PI) * n.round.r, n.round.cz + Math.sin(i / 24 * 2 * Math.PI) * n.round.r]);
		for (const P of [...CityGrid.medians.map((m) => m.poly), ...RoadPlan.nodes.filter((n) => n.round).map(ring)]) grid.island(P, inside);
		const byRoad = grid.near(ROAD | KIND.bridge, 1.5), byWalk = grid.near(KIND.sidewalk | KIND.plaza, 1.5), total = (L) => L.reduce((sum, p) => sum + p.area, 0);
		const check = (name, L, most) => c.ok(total(L) <= most, `${name}: ${L.length} lugares, ${total(L).toFixed(0)} m² (até ${most}) ${L.slice(0, 5).map((p) => `${p.area.toFixed(0)} m² em ${p.x},${p.z}`).join(' · ')}`);
		check('calçada, praça ou grama em cima do asfalto', grid.places((v) => (v & ROAD) && (v & ON_BLOCK)), 80);
		check('dois pavimentos no mesmo lugar', grid.places((v) => PAVED.filter((b) => v & b).length > 1), 20);
		check('faixa de pedestres em cima de outra', grid.places((v, k) => grid.crosswalks[k] > 1), 2);
		check('faixa de pedestres fora da pista', grid.places((v) => (v & KIND.crosswalk) && !(v & (ROAD | KIND.bridge))), 6);
		check('buracos entre a rua e a calçada', grid.places((v, k) => !(v & ANY) && byRoad[k] && byWalk[k]), 160);
		// (a railing closes a yard: it does not stand on the pavement before the doors of the building right behind it)
		const rails = CityGrid.blocks.flatMap((b) => (b.fences || []).filter((f) => f.kind === 'fence').map((f) => ({ f, lots: b.lots })));
		const shut = rails.filter(({ f, lots }) => {
			const alongX = f.x1 - f.x0 > f.z1 - f.z0, len = Math.max(f.x1 - f.x0, f.z1 - f.z0);
			const wall = lots.filter((l) => f.x1 > l.x0 - 2.4 && f.x0 < l.x1 + 2.4 && f.z1 > l.z0 - 2.4 && f.z0 < l.z1 + 2.4).reduce((s, l) => s + Math.max(0, alongX ? Math.min(f.x1, l.x1) - Math.max(f.x0, l.x0) : Math.min(f.z1, l.z1) - Math.max(f.z0, l.z0)), 0);
			return wall > len * 0.5;
		});
		c.ok(rails.length > 5 && !shut.length, `grade de quintal na frente de parede: ${shut.length} de ${rails.length}`);
		const verge = buried(world);
		c.ok(verge.looked > 5000 && !verge.under, `a terra do acostamento por cima da beira do asfalto: por baixo em ${verge.under} de ${verge.looked} pontos`);
		const faults = mapFaults(world, [[-250, 0, 0.5], [-267, -75, 2.2], [0, 0, 2.2], [-535, -770, 3], [600, 0, 1]]);
		c.ok(!faults.length, `o mapa é desenhado em todo lugar ${faults.join(' · ')}`);
	},
};
