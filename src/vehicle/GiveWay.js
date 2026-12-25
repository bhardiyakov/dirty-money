// ============================================================================
// GiveWay — who goes first at a junction, seen from the wheel of a TrafficCar on its way to the next one of its route (articles of the CTB,
// the Brazilian traffic code):
//   signal          red: waits at the line; yellow: stops, unless it is so close that it gets past the line in time
//   crosswalk       with no signal, whoever is on the painted crosswalk goes first (70); so does whoever crosses the street it turns into (38)
//   stop sign       stops at the line, always, then waits for a gap in the traffic of the other street
//   give way sign   the same gap, without the stop: a needle that joins the expressway, a side street
//   roundabout      whoever is on the ring goes first (29, III, b)
//   left turn, U    after whoever comes from the front (38)
//   no sign         after whoever comes from the right (29, III, c)
//   way out full    does not enter a junction it could not get out of (45)
// The gap is time: how long the nearest car takes to get to the place where the two ways cross. A driver who has waited long takes a shorter one.
// ============================================================================

const GiveWay = {
	BRAKE: 5,            // m/s², on the way to a line: a normal stop
	FAR: 72,             // u of each street that whoever waits can see
	GAP: { right: 2.8, left: 3.8, straight: 3.6, uturn: 4.2, ring: 3.7, hurry: 0.16, least: 0.8, long: 1.4 },      // seconds; `hurry`: how much shorter for each second at the line, down to `least` of it; `long`: a bus or a lorry, times this
	LONG: 3.6,           // half of the length from which a car needs the whole street to turn
	LANE: 1.6,           // half of a lane, in m
	HALT: 0.5,           // seconds of a full stop
	CORNER: 5,           // m/s round a corner, more or less
	ENTERS: 0.8,         // m/s towards the middle of a roundabout: whoever is at its edge comes in
	GAINS: 3,            // m/s that a car on the ring gains while the driver looks at it
	QUEUE: 3,            // seconds of green in which the cars on the other side of the junction get going
	PEOPLE: 5,           // u between somebody on a crosswalk and the car: closer than this, the car waits...
	PATIENCE: 8,         // ...this many seconds (then it is somebody who stands there: an obstacle)

	why: '',             // what the last `limit` is for: 'sinal' | 'preferencial' | 'saida' ('': nothing)
	_near: [], _some: [],

	// The highest speed at which the driver can still wait for whoever goes first, `ahead` u before the junction `jn` of its route begins, or
	// Infinity. vt: the speed it wants (what does not slow it down yet is not looked at).
	limit(car, jn, env, ahead, v, vt, dt) {
		const front = car.halfLen + 0.6, walk = jn.walk === null ? -1 : ahead - jn.walk - front, line = ahead - jn.line - front;
		let lim = Infinity;
		this.why = '';
		if (walk > -0.4 && this.toLine(walk) < vt && this._walker(jn, jn.arm, env)) { lim = this.toLine(walk); this.why = 'preferencial'; }
		if (line > -0.4 && this.toLine(line) < Math.min(vt, lim)) {
			const why = this._wait(car, jn, env, line, v, dt);
			if (why) { lim = why === 'sinal' ? Math.min(this.toLine(line), Math.max(v, 3)) : this.toLine(line); this.why = why; }      // (does not speed up towards a red light)
		}
		if (this.why === 'preferencial' && Math.abs(v) < 0.5) jn.wait += dt;
		return lim;
	},
	// The speed from which the car still stops in `room` u.
	toLine(room) { return room <= 0.25 ? 0 : Math.sqrt(2 * this.BRAKE * (room - 0.25)); },

	_wait(car, jn, env, room, v, dt) {
		const a = jn.arm;
		if (a.give === 'signal') {
			const s = env.signals.vehicle(jn.inter, a.phase);
			if (s.color === 'green') jn.stops = false;
			else if (s.color === 'red') jn.stops = true;
			else if (!jn.stops) jn.stops = room > v * v / (2 * this.BRAKE) + 0.5 || room > (jn.turn === 'straight' ? v : (v + Math.min(v, this.CORNER)) / 2) * s.left;      // (once decided, decided)
			if (jn.stops) return 'sinal';
		}
		if (a.give === 'stop' && jn.halt < this.HALT) {
			if (room < 1.4 && Math.abs(v) < 0.5) jn.halt += dt;
			return 'preferencial';
		}
		jn.look -= dt;                                                      // (five looks a second, like a person)
		if (jn.look <= 0) { jn.look = 0.2; jn.seen = this.busy(car, jn, env) ? 'preferencial' : this.full(car, jn, env) ? 'saida' : ''; }
		return jn.seen;
	},

	// Is there somebody the driver has to let through before it enters the junction?
	busy(car, jn, env) {
		const n = jn.inter, a = jn.arm, out = jn.out, turn = jn.turn;
		if (n.round) return this._ring(car, jn, env);
		if (turn !== 'straight' && !n.signal && this._walker(jn, out, env)) return true;
		const crosses = turn === 'left' || turn === 'uturn', gives = a.give === 'stop' || a.give === 'yield', right = n.ctl === 'right';
		if (!crosses && !gives && !right) return false;
		const near = this._cars(car, n, env), long = car.halfLen > this.LONG, gap = this._gap(car, jn, turn);
		if (!near.length) return false;
		if (gives && this._inside(jn, near)) return true;
		for (const k of n.arms) {
			if (k === a || !Junctions.arrives(n, k)) continue;
			if (crosses && (Junctions.turn(n, a, k) === 'straight' || Junctions.turn(n, k, a) === 'straight')) {
				if ((!n.signal || k.phase === a.phase) && this._comes(n, k, near, gap, -Infinity, Infinity, this._starting(n, a, env))) return true;
				continue;
			}
			if (gives ? k.give !== null : !right || Junctions.turn(n, a, k) !== 'right') continue;
			if (turn === 'right' && k === out) continue;                       // (it comes out of the street the driver turns into, on the other side)
			// of whoever goes on by the street the driver joins, only the lanes it has to cross and the one it ends up in
			const joins = !long && Junctions.turn(n, k, out) === 'straight', left = turn === 'left';
			if (this._comes(n, k, near, gap, joins && !left ? jn.oOut + k.hw - out.hw - this.LANE : -Infinity, joins && left ? jn.oOut + this.LANE : Infinity, false)) return true;
		}
		return false;
	},
	// The gap the driver waits for, in seconds.
	_gap(car, jn, turn) { return Math.max(this.GAP[turn] * this.GAP.least, this.GAP[turn] - jn.wait * this.GAP.hurry) * (car.halfLen > this.LONG ? this.GAP.long : 1); },
	// The light has just turned green: the queue on the other side is about to move.
	_starting(n, a, env) { return n.signal && env.signals.G - env.signals.vehicle(n, a.phase).left < this.QUEUE; },

	// Somebody on the painted crosswalk of an arm (the one the driver comes by, or the one it leaves by), close to where the car goes over it?
	_walker(jn, arm, env) {
		if (!arm.cw || jn.wait > this.PATIENCE) return false;
		const key = arm === jn.arm ? 'walkIn' : 'walkOut', P = jn.plan[key] || (jn.plan[key] = this._over(jn, arm));
		return env.grid.query(P.x, P.z, this.PEOPLE + 1, this._some).some((o) => o.kind === 'ped' && hypot(o.x - P.x, o.z - P.z) < this.PEOPLE && CityGrid.inCw(arm.cw, o.x, o.z, 0.3));
	},
	_over(jn, arm) {
		const t = (arm.cross[0] + arm.cross[1]) / 2;
		return arm === jn.arm ? RoadNet.inLane(jn.inter, arm, t, jn.plan.oIn) : RoadNet.outLane(jn.inter, arm, t, jn.plan.oOut);
	},

	// The other cars within sight of the junction, on the same level (a viaduct is another one).
	_cars(car, n, env) {
		const near = env.grid.query(n.x, n.z, this.FAR, this._near);
		let k = 0;
		for (const o of near) if (o.kind === 'car' && o.ref !== car && (o.layer || 0) === (car.layer || 0) && !(o.ref && o.ref.mode === 'parked')) near[k++] = o;
		near.length = k;
		return near;
	},
	// A car on the move in the middle of the junction, about to go over the way of the driver.
	_inside(jn, near) {
		const n = jn.inter, P = jn.plan.pts, A = P[0], M = P[P.length >> 1], X = jn.plan.exit, box = jn.plan.reach + 3;
		return near.some((o) => {
			const dx = o.x - n.x, dz = o.z - n.z, v = hypot(o.vx, o.vz);
			if (v < 1 || dx * dx + dz * dz > box * box || (o.vx * X.dx + o.vz * X.dz) / v > 0.8) return false;      // (the last one: it leaves ahead of the driver)
			for (let t = 0; t <= 1.5; t += 0.5) {
				const x = o.x + o.vx * t, z = o.z + o.vz * t;
				if (hypot(x - A.x, z - A.z) < 2.4 || hypot(x - M.x, z - M.z) < 3 || hypot(x - X.x, z - X.z) < 3) return true;
			}
			return false;
		});
	},
	// Does a car get to junction n by its arm k in less than `gap` s, in the lanes between o0 and o1 (m to the right of the axis)? queue: the
	// ones that stand at the line count, too.
	_comes(n, k, near, gap, o0, o1, queue) {
		const V = k.view || (k.view = this._view(n, k));
		for (const o of near) {
			const speed = hypot(o.vx, o.vz);
			if (speed < 1 && !queue) continue;
			for (const s of V) {
				const rx = o.x - s.x, rz = o.z - s.z, t = -(rx * s.dx + rz * s.dz), lat = rx * s.dz - rz * s.dx;      // (from the near end; to the right of whoever comes)
				if (t < -1 || t > s.l + 1 || Math.abs(lat) > s.hw + 0.4) continue;
				const away = s.s + t - k.cut, v = o.vx * s.dx + o.vz * s.dz;
				if (speed < 1 ? away < 16 && (lat > 0 || k.e.oneway) : v > 0.7 * speed && lat > o0 && lat < o1 && away - o.half < v * gap) return true;
				break;
			}
		}
		return false;
	},
	// The street seen from junction n along its arm k, through the junctions where it goes straight on: straight pieces, each with its near end
	// (x, z), the way of whoever comes by it (dx, dz), its length l, the u from the node to its near end (s) and half of its width.
	_view(n, k) {
		const out = [];
		for (let at = n, arm = k, s = 0; arm && s < this.FAR;) {
			const e = arm.e, P = e.a === at ? e.pts : e.pts.slice().reverse(), next = arm.to, back = next.arms.find((b) => b.e === e && b !== arm);
			for (let i = 1; i < P.length && s < this.FAR; i++) {
				const dx = P[i - 1][0] - P[i][0], dz = P[i - 1][1] - P[i][1], l = hypot(dx, dz) || 1e-3;
				out.push({ x: P[i - 1][0], z: P[i - 1][1], dx: dx / l, dz: dz / l, l, s, hw: e.w / 2 });
				s += l;
			}
			arm = next.round || !back ? null : next.arms.find((b) => b !== back && Junctions.arrives(next, b) && Junctions.turn(next, b, back) === 'straight');
			at = next;
		}
		return out;
	},

	// ROUNDABOUT: is there a car on the ring that gets to where the driver joins it (jn.th1) before the driver does, or passes by there now? The
	// ones that signal to the right leave by the next arm: by the one the driver comes from, if they are not past it yet. A car on its way in by
	// another arm counts, too. Slow at the mouth of the ring, it gathers speed on it: the gap is for the speed it is about to have.
	_ring(car, jn, env) {
		const D = jn.inter.round, TAU = Math.PI * 2, path = (D.R + D.r) / 2, close = Math.min(0.6, 6 / path), gap = this._gap(car, jn, 'ring'), pace = Math.sqrt(Config.traffic.bendGrip * path);
		let past = (jn.th1 || 0) - Math.atan2(jn.arm.dz, jn.arm.dx);                    // (from that arm to where the driver joins the ring)
		past -= Math.floor(past / TAU) * TAU;
		for (const o of env.grid.query(D.cx, D.cz, D.R + 3, this._near)) {
			if (o.kind !== 'car' || o.ref === car || (o.layer || 0) !== (car.layer || 0)) continue;
			const rx = o.x - D.cx, rz = o.z - D.cz, r = hypot(rx, rz);
			const enters = r > D.R - 0.3;
			if (r < D.r || (enters && (rx * o.vx + rz * o.vz) / r > -this.ENTERS)) continue;      // (waits at an entry, or has left)
			let turn = (jn.th1 || 0) - Math.atan2(rz, rx);                              // how far it still goes round to get here
			turn -= Math.floor(turn / TAU) * TAU;
			if (turn > TAU - 0.4) return true;
			const v = enters ? this.CORNER : (-rz * o.vx + rx * o.vz) / (r || 1), leaves = o.ref && o.ref.signal === 1 && turn > Math.max(close, Math.min(past, 1.2) + 0.3);
			if (turn < close || (v > 0.8 && !leaves && turn * path < Math.max(12, Math.max(v, Math.min(v + this.GAINS, pace)) * gap))) return true;
		}
		return false;
	},

	// The way out is full: a car stands (or nearly) where the driver would not fit behind it yet. In the middle of the junction it would shut
	// the other street.
	full(car, jn, env) {
		const X = jn.plan.exit, room = 2 * car.halfLen + 4;
		for (const o of env.grid.query(X.x + X.dx * room / 2, X.z + X.dz * room / 2, room / 2 + 5, this._near)) {
			if (o.kind !== 'car' || o.ref === car || (o.layer || 0) !== (car.layer || 0)) continue;
			const along = (o.x - X.x) * X.dx + (o.z - X.z) * X.dz, lat = Math.abs((o.x - X.x) * X.dz - (o.z - X.z) * X.dx);
			if (along > -1 && along < room && lat < 1.9 && hypot(o.vx, o.vz) < 3) return true;
		}
		return false;
	},
};
