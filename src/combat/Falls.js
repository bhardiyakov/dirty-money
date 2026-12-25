// ============================================================================
// Falls — THE GROUND DECIDES WHO STAYS ON HIS FEET, and what it costs to leave it (Config.falls; docs/quedas.md). The relief of the map is real
// ground: the same physics for the player, the pedestrians, the police and whoever was thrown off a vehicle.
//   • FOOTING (step): up to `walk` (42°) one walks; up to `climb` (50°) one goes on all fours, slowly; steeper than that nobody stands. From below
//     such ground is a wall: one goes along its foot. From above it is an edge: one step beyond it and the body falls (combat/Ragdoll.js, on the
//     Havok) with the speed it had. Who is careful — the player crouched, an NPC who saw it — stops before it. Running down between 42° and 50°,
//     the feet slip.
//   • THE BLOWS (Ragdoll → onFall): whenever the body hits something below where it started, what counts is the speed it lost there (m/s, of the whole
//     body, in any direction): a cliff straight down is one blow, a hillside is many small ones, and the friction of a slope is none.
//   • THE COST (cost, toll): v = √(2·g·h) as a fraction of the whole life, after what is known of real falls (half of the people who fall 12 m die;
//     3 m is a sprain). No vest helps. Sand and earth take a part of it; deep water nearly all of it, up to 15 m.
// The mass point of a Ragdoll without a physical body, the jump out of an aircraft (Game.heliFall) and the parachute use the same numbers.
// `?quedas=0` turns the footing off (the slopes of before: anybody climbs anything, nobody falls).
// ============================================================================

const Falls = {
	G: 9.81,
	OK: 0, HELD: 1, FALL: 2,                                  // (what came of a step)
	_S: { x: 0, z: 0, s: 0 },
	stats: { started: 0, blows: 0, worst: 0, water: 0 },

	get C() { return Config.falls; },
	get on() {
		if (this._q === undefined) this._q = /[?&]quedas=0\b/.test(typeof location !== 'undefined' ? location.search : '');
		return !this._q && this.C.on !== false && Relief.on;
	},

	// ---------------------------------------------------------------- the ground under the feet
	// The slope at (x, z): S = { x, z } points uphill, in metres up per metre; s is its size.
	slope(x, z, S = this._S) {
		const d = this.C.ruler, r = d / 2;
		S.x = (Relief.ground(x + r, z) - Relief.ground(x - r, z)) / d;
		S.z = (Relief.ground(x, z + r) - Relief.ground(x, z - r)) / d;
		S.s = Math.hypot(S.x, S.z);
		return S;
	},
	// How far down the ground goes within `reach` m of (x, z), along the line of fall of the slope S.
	drop(x, z, S) {
		const k = S.s > 0 ? this.C.reach / S.s : 0;
		return Relief.ground(x, z) - Relief.ground(x - S.x * k, z - S.z * k);
	},
	// What is there to hold a body up at (x, z), other than the ground, in metres above it (0: nothing): the hill of the Cristo and its stairs, the
	// viaducts, the roofs. y = how high the body is: of what is there, the highest thing under it.
	deck(x, z, y) {
		let best = Corcovado.hmWorld(x, z);
		const put = (h) => { if (h > best && h < y + 1) best = h; };
		put(RoadPlan.elevAt(x, z));
		for (const p of Rooftops.pads) put(Rooftops.over(p, x, z));
		for (const net of Walkways.nets) put(Walkways.at(net, x, z, y) || 0);
		for (const o of CityGrid.obstaclesNear(x, z)) if (o.h >= 2.2 && !o.cliff && o.x1 - o.x0 > 1 && o.z1 - o.z0 > 1 && x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1) put(o.h);
		return best;
	},
	// Nobody stands at (x, z), and there is somewhere to fall to.
	edge(x, z, S = this.slope(x, z)) { return S.s > this.C.climb && this.drop(x, z, S) > this.C.drop; },

	// A step on foot from (x0, z0) to p — corrected here — at the velocity (vx, vz): OK, HELD (a wall of ground ahead, or the careful one at the
	// edge) or FALL.
	step(x0, z0, p, vx, vz, careful) {
		const C = this.C, S = this.slope(p.x, p.z);
		if (S.s <= C.walk) return this.OK;
		if (S.s <= C.climb) return !careful && -(vx * S.x + vz * S.z) > C.slip && this.drop(p.x, p.z, S) > C.reach * C.walk * 0.85 ? this.FALL : this.OK;
		const up = (p.x - x0) * S.x + (p.z - z0) * S.z;
		let held = false;
		if (up > 0) {                                                                  // (from below: what the step had uphill is gone, the rest goes along the foot of the wall)
			held = true;
			p.x -= S.x * up / (S.s * S.s); p.z -= S.z * up / (S.s * S.s);
			this.slope(p.x, p.z, S);
			if (S.s > C.climb && Relief.ground(p.x, p.z) > Relief.ground(x0, z0) + 0.02) { p.x = x0; p.z = z0; this.slope(x0, z0, S); }
		}
		if (!this.edge(p.x, p.z, S)) return held ? this.HELD : this.OK;
		if (!careful) return this.FALL;
		p.x = x0; p.z = z0;
		return this.HELD;
	},

	// WHERE A FOOT HOLDS over the whole map, for who plans ways (Navigation): two bits per cell of the terrain, one for each of the triangles it is drawn
	// with (1: the one on its side z0; 2: the one on its side z1), where the land is no steeper than `walk`. Ledges and tops smaller than
	// `pocket` m² which no such ground joins to the rest are left out, and the Pedra do Farol, where only the cable car goes.
	footing() {
		const M = WorldMap, W = Config.world, c = W.cell, nx = M.nx, nz = M.nz, w = nx + 1, H = M.H, R = M.rock, max = (this.C.walk * c / Config.relief.scale) ** 2, T = new Uint8Array(nx * nz);
		for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
			if (!M.land[k]) continue;
			const q = j * w + i, a = H[q], b = H[q + 1], d = H[q + w], e = H[q + w + 1], x = W.minX + (i + 0.5) * c, z = W.minZ + (j + 0.5) * c;
			if (R && x > R.x0 + 1 && x < R.x1 - 1 && z > R.z0 + 1 && z < R.z1 - 1 && Landform.onRaster(R, x, z) > M.gridAt(x, z)) continue;
			T[k] = M.turned[k] ? ((b - a) ** 2 + (e - b) ** 2 <= max ? 1 : 0) | ((e - d) ** 2 + (d - a) ** 2 <= max ? 2 : 0) : ((b - a) ** 2 + (d - a) ** 2 <= max ? 1 : 0) | ((e - d) ** 2 + (e - b) ** 2 <= max ? 2 : 0);
		}
		const seen = new Uint8Array(nx * nz), Q = new Int32Array(2 * nx * nz), small = this.C.pocket / (c * c / 2);
		let n = 0, m = 0;
		const go = (k, bit) => { if (T[k] & bit && !(seen[k] & bit)) { seen[k] |= bit; Q[n++] = 2 * k + bit - 1; } };
		// (the triangle of a cell on its side x0 and the one on its side x1: a turned cell has them the other way round)
		const west = (k) => (M.turned[k] ? 2 : 1), east = (k) => (M.turned[k] ? 1 : 2);
		for (let k0 = 0; k0 < T.length; k0++) for (let bit = 1; bit <= 2; bit++) {
			if (!(T[k0] & bit) || seen[k0] & bit) continue;
			const from = n;
			for (go(k0, bit); m < n; m++) {
				const k = Q[m] >> 1, i = k % nx, bit = (Q[m] & 1) + 1;
				go(k, 3 - bit);
				if (bit === 2) { if (k + nx < T.length) go(k + nx, 1); } else if (k >= nx) go(k - nx, 2);
				if (bit === east(k) && i < nx - 1) go(k + 1, west(k + 1));
				if (bit === west(k) && i > 0) go(k - 1, east(k - 1));
			}
			if (n - from < small) for (let q = from; q < n; q++) T[Q[q] >> 1] &= ~((Q[q] & 1) + 1);
		}
		return T;
	},

	// The body of who lost the ground at (x, z) with the velocity (vx, vz): the options of its Ragdoll.
	body(x, z, vx, vz) {
		const S = this.slope(x, z), k = S.s > 0 ? this.C.nudge / S.s : 0;
		vx -= S.x * k; vz -= S.z * k;
		const v = Math.hypot(vx, vz);
		return { kind: 'fall', dx: vx, dz: vz, power: v, vel: { x: vx, y: 0, z: vz } };
	},

	// ---------------------------------------------------------------- what a blow costs
	// Losing v m/s at once, as a fraction of the whole life (1 = the whole of it), on ground that takes (1 − soft) of it.
	cost(v, soft = 1) {
		const K = this.C.cost, graze = K.grazeK * Math.max(0, Math.min(1, (v - K.graze) / (K.from - K.graze)));
		return (graze + (v > K.from ? Math.pow((v - K.from) / (K.dead - K.from), K.pow) : 0)) * soft;
	},
	softness(x, z) {
		if (RoadPlan.onPavement(x, z)) return 1;
		const b = WorldMap.biomeAt(x, z), B = WorldMap.B, S = this.C.soft;
		return b === B.SAND ? S.sand : b === B.GRASS || b === B.FOREST || b === B.SCRUB ? S.soil : 1;
	},
	// The depth of the water at (x, z), in metres (0 on land).
	depth(x, z) { return WaterMath.isWet(x, z) ? WaterMath.profile(WaterMath.shoreDistance(x, z)) : 0; },
	// The cost of the blow B = { v (m/s lost), drop (m below where the body started), x, z, water }, chance included.
	toll(B) {
		const C = this.C, W = C.water, deep = B.water ? Math.min(1, this.depth(B.x, B.z) / W.deep) : 0;
		const ground = deep < 1 ? this.cost(B.v, B.water ? C.soft.sand : this.softness(B.x, B.z)) : 0;      // (shallow water: the bottom, which is sand)
		const water = Math.max(0, (B.v - W.from) / (W.dead - W.from));
		return (ground * (1 - deep) + water * deep) * (1 + (Math.random() * 2 - 1) * C.cost.spread);
	},
	// The speed after dt s in the air, starting at vy (m/s, down < 0): gravity and the resistance of the air.
	fly(vy, dt) { return vy + (this.C.air.drag * vy * vy * (vy < 0 ? 1 : -1) - this.G) * dt; },

	// ---------------------------------------------------------------- the player
	// Once a frame, wherever his feet are — he walked there, rolled, was pushed or got out of something. True: he fell (the Ragdoll has him now).
	player(pl, dt) {
		const p = pl.root.position, F = pl._foot || (pl._foot = { x: p.x, z: p.z, lie: null });
		const off = !this.on || pl.onDeck || pl.underBridge || pl.walk || pl.depth > 0 || pl.frozen || pl._glide || Interiors.active || (typeof HouseView !== 'undefined' && HouseView.inside);
		if (off || Math.hypot(p.x - F.x, p.z - F.z) > 4) { F.x = p.x; F.z = p.z; F.lie = null; return false; }      // (or he was put somewhere else)
		const V = pl.velocity, r = this.step(F.x, F.z, p, V.x, V.z, pl.crouched);
		if (r === this.HELD) {                                                         // (his speed is what is left of the step)
			const mx = p.x - F.x, mz = p.z - F.z, m = Math.hypot(mx, mz), v = Math.min(Math.hypot(V.x, V.z), dt > 0 ? m / dt : 0);
			V.x = m > 1e-5 ? mx / m * v : 0; V.z = m > 1e-5 ? mz / m * v : 0;
		}
		F.x = p.x; F.z = p.z;
		if (F.lie && Math.hypot(p.x - F.lie.x, p.z - F.lie.z) > 1.2) F.lie = null;
		if (r !== this.FALL || F.lie) return false;                                    // (he has just got up on a ledge: it holds him until he moves)
		pl.ragdoll(this.body(p.x, p.z, V.x, V.z));
		this.stats.started++;
		return true;
	},
	// A blow of the player's body: it takes life (no vest helps), shakes the view and is told at the end (tell).
	onPlayer(pl, B) {
		const g = Char3D._game, f = this.toll(B), T = pl._fall || (pl._fall = { cost: 0, drop: 0, water: false });
		this._note(B, f);
		T.cost += f; T.drop = Math.max(T.drop, B.drop); T.water = T.water || !!B.water;
		if (g && g.camera) g.camera.shake(Math.min(1, B.v / 14));
		if (f <= 0) return;
		pl.takeDamage(f * pl.maxHp, true, true);
		if (f > 0.1 && typeof Blood !== 'undefined') Blood.beat(pl, f * 60);
	},
	// He stopped falling: how far it was, if it was something.
	tell(pl, dead) {
		const T = pl._fall, g = Char3D._game, p = pl.root.position;
		pl._fall = null;
		(pl._foot || (pl._foot = { x: p.x, z: p.z })).lie = { x: p.x, z: p.z };
		if (!T || !g || !(T.drop >= 3)) return;
		const m = Math.round(T.drop), pct = Math.round(Math.min(1, T.cost) * 100);
		g._flash(dead ? `Você despencou ${m} m…` : T.water ? `Você caiu ${m} m e a água amorteceu${pct > 0 ? ` (−${pct}% de vida)` : ''}` : `Você despencou ${m} m (−${pct}% de vida)`);
	},
	// Every frame (Game): the wind in the ears of who falls.
	update(g) {
		const rag = g.player.rag, v = rag && rag.falling ? rag.speed : 0;
		if (v > 6) { this._wind = true; AudioFX.wind(Math.min(1, (v - 6) / 30)); }
		else if (this._wind) { this._wind = false; AudioFX.wind(0); }
	},

	// ---------------------------------------------------------------- everybody else
	// Did this NPC see the edge in time? One answer for a while, and not one per step.
	heeds(ent, running, dt) {
		const H = this.C.heed, q = ent._heed;
		if (q && (q.t -= dt) > 0) return q.yes;
		const g = Char3D._game, night = g && g.dayNight ? g.dayNight.night : 0;
		ent._heed = { t: H.every, yes: Math.random() < (running ? H.run : H.walk) * (1 - night * (1 - H.night)) };
		return ent._heed.yes;
	},
	// A step of somebody who walks outside the NavMesh (which keeps to the slopes one can walk): the same footing as the player's.
	walker(ent, x0, z0, p, vx, vz, dt) {
		if (!this.on || (vx === 0 && vz === 0)) return this.OK;
		const S = this.slope(p.x, p.z);
		if (S.s <= this.C.walk) return this.OK;                                        // (nearly always)
		return this.step(x0, z0, p, vx, vz, this.heeds(ent, Math.hypot(vx, vz) > 3, dt));
	},
	// The place p, where an NPC got up, is not one from which he just steps back to q, the nearest of the NavMesh: far, in the water or at another level.
	astray(p, q) { return this.on && (Math.hypot(p.x - q.x, p.z - q.z) > 5 || this.depth(p.x, p.z) > 0.8 || Math.abs(Relief.ground(p.x, p.z) - Relief.ground(q.x, q.z)) > 2.5); },
	// He screams, going down (once per fall: `rag` is his Ragdoll).
	cry(ent, rag) {
		if (rag.cried || !rag.falling || rag.lethal || !(rag.speed > this.C.cry)) return;
		rag.cried = true;
		AudioFX.scream(ent, 0.8);
	},
	// Who answers for this fall: whoever pushed; nobody, if he ran over the edge by himself.
	blame(ent, impact) { return impact && impact.kind !== 'fall' ? impact.by || ent._hitBy || 'env' : 'env'; },

	// A blow of a pedestrian's body (NPC.ragdoll): dead, he ends as his Injury says; alive but broken, he stays on the ground.
	onNpc(npc, B, impact) {
		const f = this.toll(B);
		this._note(B, f);
		if (!npc.alive || f <= 0) return;
		npc.hp -= f * npc.maxHp;
		if (typeof Blood !== 'undefined') Blood.beat(npc, f * 60);
		if (npc.hp <= 0) {
			npc._downed();
			npc.alive = false;
			npc._killSource = this.blame(npc, impact);
			npc._knock = null;
			npc._downPending = npc._survives(null, { kind: 'fall', power: B.v });
			if (npc.rag) npc.rag.lethal = true;
			return;
		}
		const K = this.C.knock, r = Math.random();
		if (f < K.min || npc._knock || !npc.rag || r >= K.ko + K.agony) return;
		npc._knock = r < K.ko ? 'ko' : 'agony';
		npc.rag.stay = true;
	},
	// The same for the police.
	onOfficer(of, B, source) {
		const f = this.toll(B);
		this._note(B, f);
		if (!of.alive || f <= 0) return;
		of.hp -= f * of.maxHp;
		if (typeof Blood !== 'undefined') Blood.beat(of, f * 60);
		if (of.hp > 0) return;
		of.alive = false;
		of._killSource = source || 'env';
		if (of.rag) of.rag.lethal = true;
	},
	// And for who was thrown off a vehicle (Ragdoll.js, Casualty).
	onCasualty(c, B) {
		const f = this.toll(B);
		this._note(B, f);
		if (!c.alive || f <= 0) return;
		c.hp -= f * 100;
		if (c.hp <= 0) { c.alive = false; if (c._rag) c._rag.lethal = true; return; }
		if (f >= this.C.knock.min && !c._knock && c._rag) { c._knock = 'agony'; c._rag.stay = true; }
	},

	_note(B, f) {
		const N = this.stats;
		N.blows++; N.worst = Math.max(N.worst, B.v);
		if (B.water) { N.water++; this.splash(B.x, B.z, B.v); }
		else if (B.v > 4) AudioFX.thud(B.x, B.z);
		N.last = { v: +B.v.toFixed(2), drop: +B.drop.toFixed(2), cost: +f.toFixed(3), water: !!B.water };
	},
	// Somebody falls into the water at v m/s: the rings, the spray and the noise.
	splash(x, z, v) {
		const g = Char3D._game, k = Math.max(0.5, Math.min(1.6, v / 10));
		if (!g) return;
		const near = (a) => a + (Math.random() - 0.5) * 2;
		if (g.waterFx) for (let i = 0; i < 4; i++) g.waterFx.ripple(near(x), near(z), 0.8 * k, 5 * k, 1.4, 0.8);
		if (g.carLights) for (let i = 0; i < 12 * k; i++) g.carLights.puffs.emit(x, 0.4, z, (Math.random() - 0.5) * 4 * k, (2 + Math.random() * 4) * k, (Math.random() - 0.5) * 4 * k, 0.4, 1.5, 0.9, 0.6, [0.93, 0.97, 1]);
		AudioFX.splash(x, z, v > 5);
	},
};

// ============================================================================
// WayBack — back to the streets (the NavMesh) for who got up away from them after a fall. While he comes to himself, a flood goes out over the ground
// round him, by where one can walk — or swim, if he is in the water or there is no dry way —, until the first place of the NavMesh; `BATCH` cells a
// frame. Then he goes by the way it came, cut straight wherever nothing is in between.
// ============================================================================
class WayBack {
	static CELL = 2;                                              // m
	static REACH = 120;                                           // cells each way
	static BATCH = 300;
	static _at = { x: 0, z: 0 };

	constructor(nav, p) { this.map = nav.map; this.t = 0; this._from(p, MapGeo.waterDepth(p.x, p.z) > 0); }

	_from(p, wet) {
		const R = WayBack.REACH, N = 2 * R + 1, k = R * N + R;
		this.wet = wet; this.path = null; this.lost = false; this.i = 0; this.held = 0;
		this.x0 = p.x - R * WayBack.CELL; this.z0 = p.z - R * WayBack.CELL;
		this.prev = new Int32Array(N * N).fill(-1); this.queue = new Int32Array(N * N);
		this.prev[k] = k; this.queue[0] = k; this.a = 0; this.b = 1;
	}
	// Nobody goes through (x, z): a wall, ground too steep, the end of the world, or the water for who looks for a dry way.
	_shut(x, z) {
		if (!WorldMap.inWorld(x, z)) return true;
		if (!MapGeo.isLand(x, z) ? !this.wet : Falls.slope(x, z).s > Falls.C.climb) return true;
		const q = WayBack._at;
		q.x = x; q.z = z;
		return MapGeo.resolveCircle(q, 0.5);
	}
	// One frame of the flood. True: it is over (this.path, or this.lost).
	search() {
		if (this.path || this.lost) return true;
		const S = WayBack.CELL, N = 2 * WayBack.REACH + 1, P = this.prev, Q = this.queue, at = (k) => ({ x: this.x0 + (k % N) * S, z: this.z0 + Math.floor(k / N) * S });
		for (let n = WayBack.BATCH; n > 0 && this.a < this.b; n--) {
			let k = Q[this.a++];
			const c = at(k), i = k % N, j = (k - i) / N, y = Relief.ground(c.x, c.z);
			if (this.map.walk(c.x, c.z)) {
				const way = [c];
				while (P[k] !== k) { k = P[k]; way.push(at(k)); }
				this.path = way.reverse(); this.prev = this.queue = null;
				return true;
			}
			if (i === 0 || j === 0 || i === N - 1 || j === N - 1) continue;
			for (const d of [1, -1, N, -N]) {
				if (P[k + d] >= 0) continue;
				const q = at(k + d);
				if (this._shut(q.x, q.z) || this._shut((c.x + q.x) / 2, (c.z + q.z) / 2) || Math.abs(Relief.ground(q.x, q.z) - y) > Falls.C.climb * S) continue;
				P[k + d] = k; Q[this.b++] = k + d;
			}
		}
		if (this.a < this.b) return false;
		if (!this.wet) { const c = at(WayBack.REACH * N + WayBack.REACH); this._from(c, true); return false; }
		this.lost = true; this.prev = this.queue = null;
		return true;
	}
	_clear(p, q) {
		const d = Math.hypot(q.x - p.x, q.z - p.z), n = Math.ceil(d);
		for (let k = 1; k <= n; k++) if (this._shut(p.x + (q.x - p.x) * k / n, p.z + (q.z - p.z) * k / n)) return false;
		return true;
	}
	// Where to go now, from p; null while he looks round, or when there is no way.
	aim(p, dt) {
		this.t += dt;
		if (!this.search() || this.lost) return null;
		while (this.i < this.path.length - 1 && this._clear(p, this.path[this.i + 1])) this.i++;
		return this.path[this.i];
	}
	// After the step from (x, z) to p: is he there? (Held by something for a while: he looks for another way.)
	there(p, x, z, dt) {
		if (!this.path) return false;
		const G = this.path[this.path.length - 1];
		if (Math.hypot(G.x - p.x, G.z - p.z) < 1.2) return true;
		this.held = Math.hypot(p.x - x, p.z - z) < 0.25 * Config.npc.swimSpeed * dt ? this.held + dt : Math.max(0, this.held - dt);
		if (this.held > 1.5) this._from(p, this.wet);
		return false;
	}
	// Nobody is looking and he has had time enough, or there is no way: somebody else takes his place in the city.
	gone(p) { return (this.lost || this.t > 60) && !Zones.near(p.x, p.z, 6); }
}

// The pedestrian on it (the police: PoliceOfficer._backStep; who was thrown off a vehicle: Casualty._step).
class WayBackState {
	constructor(npc) { this.npc = npc; this.name = 'WAYBACK'; this.way = null; }

	enter() { this.npc.enterFree(); this.way = new WayBack(this.npc.nav, this.npc.position); }
	onPanic() { return true; }                                   // (he already goes as fast as he can)

	update(dt) {
		const npc = this.npc, W = this.way, p = npc.position, x = p.x, z = p.z, to = W.aim(p, dt);
		if (to) npc.freeMove(to.x, to.z, dt, Config.npc.swimSpeed);
		else npc.freeMove(x, z, dt, Config.npc.swimSpeed);
		if (npc.rag) return;                                      // (fell again)
		if (!to && !npc.aqua.swimming) npc.freeAnim = { clip: 'idle', rate: 1 };
		if (W.there(p, x, z, dt)) { npc.leaveFree(); npc.afterPanic(); }
		else if (W.gone(p)) npc.respawn();
	}

	exit() { if (this.npc.free) this.npc.leaveFree(); }
}
