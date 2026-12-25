// AS REGRAS DO TRÂNSITO (vehicle/GiveWay.js, vehicle/TrafficCar.js, world/RoadNet.js, world/TrafficSignals.js): the whole city, with 240 cars,
// motorbikes and buses on the move and 500 cars parked, driven by the code of the game itself for a minute of traffic, in Node (nodeworld.cjs):
// only the body of the car is simple (a flat one that follows the wheel and the pedals). Nobody runs a red light or passes a PARE sign without
// stopping, nobody leaves the asphalt, goes the wrong way, sits on another car or stays stuck.
const { load } = require('./nodeworld.cjs');

const CARS = 240, PARKED = 500, SECONDS = 60, DT = 1 / 20, SEED = 7;
const KINDS = [
	{ kind: 'car', half: 2.2, wide: 0.92, turn: 2.1, cruise: 1, share: 0.5 }, { kind: 'long car', half: 2.4, wide: 0.95, turn: 2.0, cruise: 1, share: 0.24 },
	{ kind: 'motorbike', half: 1.4, wide: 0.45, turn: 2.8, cruise: 1.2, share: 0.22 }, { kind: 'bus', half: 5.6, wide: 1.25, turn: 1.2, cruise: 0.8, share: 0.04 },
];

// The driver of the game on a body without physics: the simple model of Vehicle._applyMotion.
const SIM_CAR = `(class SimCar extends TrafficCar {
	get position() { return this.at || SimCar.ORIGIN; }
	get velocity() { return this.move || SimCar.ORIGIN; }
	get forwardSpeed() { return this.v || 0; }
	fwdToRef(out) { out.x = Math.sin(this.h); out.y = 0; out.z = Math.cos(this.h); return out; }
	honk() { this.honkCd = 3; this.honked = (this.honked || 0) + 1; }
	driveTo(target, steer, dt, accel = 6, brake = 12) {
		this.v = this.v < target ? Math.min(target, this.v + accel * dt) : Math.max(target, this.v - brake * dt);
		this.h += steer * this.spec.turn * Math.min(1, Math.abs(this.v) / Config.vehicle.turnSpeedRef) * Math.sign(this.v) * dt;
		this.move.x = Math.sin(this.h) * this.v; this.move.z = Math.cos(this.h) * this.v;
		this.at.x += this.move.x * dt; this.at.z += this.move.z * dt;
	}
	static ORIGIN = { x: 0, y: 0, z: 0 };
})`;

class City {
	constructor(world, moving, parked) {
		Object.assign(this, world.eval('({ RoadPlan, RoadNet, RoadWorks, RioTraffic, CityGrid, Config, TrafficSignals, SpatialHash, Route })'), { SimCar: world.eval(SIM_CAR), random: world.eval('Math').random });
		const S = this.Config.signals;
		this.signals = Object.assign(Object.create(this.TrafficSignals.prototype), { G: S.green, Y: S.yellow, A: S.allRed, half: S.green + S.yellow + S.allRed, time: 0 });
		this.env = { obstacles: [], signals: this.signals, grid: new this.SpatialHash(16) };
		this.signals.grid = this.env.grid;
		this.RioTraffic.budget = () => true;								// (the game spreads the planning of routes over the frames)
		this.cars = []; this.parked = this.park(parked);
		for (let i = 0; i < moving; i++) { const lane = this.freeLane(); if (lane) this.cars.push(this.driver(i, lane)); }
	}
	pickKind() { let r = this.random(); return KINDS.find((k) => (r -= k.share) <= 0) || KINDS[0]; }
	freeLane() {
		for (let i = 0; i < 80; i++) {
			const lane = this.RoadNet.randomLanePoint(14);
			if (lane && lane.e.cls !== 'dirt' && this.cars.every((c) => Math.hypot(c.at.x - lane.point.x, c.at.z - lane.point.z) > 11)) return lane;
		}
		return null;
	}
	driver(id, lane) {
		const K = this.pickKind(), car = new this.SimCar({}, {}, lane.point, id, null, 0, 0, { onHonk() {} }), T = this.Config.traffic;
		Object.assign(car, { kind: K.kind, halfLen: K.half, halfW: K.wide, at: { ...lane.point, y: 0 }, move: { x: 0, y: 0, z: 0 }, v: 0, h: Math.atan2(lane.d.dx, lane.d.dz), stopped: 0 });
		car.spec = { ...car.spec, turn: K.turn, cruise: K.cruise };
		car.cruise = (T.cruiseMin + this.random() * (T.cruiseMax - T.cruiseMin)) * K.cruise;
		if (K.kind === 'bus') car.startRoute = (x, z, d, lp) => { car.route = new this.Route(x, z, d, lp, true); car.route.trips = true; car.route.ensure(2); };
		car.startRoute(lane.point.x, lane.point.z, lane.d, lane);
		return car;
	}
	// Cars left where the streets have room for them (RoadNet.stands).
	park(count) {
		const out = [], E = this.RoadPlan.edges.filter((e) => e.len > 40 && !e.layer && e.cls !== 'trail' && this.RoadNet.stands(e).length);
		for (let i = 0; i < count * 4 && out.length < count; i++) {
			const e = E[Math.floor(this.random() * E.length)], L = this.RoadNet.stands(e), b = L[Math.floor(this.random() * L.length)];
			const lo = Math.max(17, e.cutA + 8), hi = e.len - Math.max(17, e.cutB + 8), q = this.RoadPlan.at(e, lo + this.random() * (hi - lo)), x = q.x + q.tz * b.r, z = q.z - q.tx * b.r;
			if (hi < lo || this.CityGrid.intersectionNear(x, z, 17) || out.some((o) => Math.hypot(o.x - x, o.z - z) < 5.5)) continue;
			const ref = { id: 1e6 + i, mode: 'parked', position: { x, y: 0, z }, at: { x, z }, h: Math.atan2(q.tx * b.way, q.tz * b.way), halfLen: 2.3, halfW: 0.95, layer: 0 };
			out.push({ kind: 'car', ref, x, z, vx: 0, vz: 0, half: 2.3, hw: 0.95, layer: 0 });
		}
		return out;
	}
	step() {
		this.signals.time += DT;
		const G = this.env.grid;
		G.clear();
		for (const c of this.cars) {
			c.layer = c._on.e && c._on.e.layer ? 1 : 0;
			G.insert({ kind: 'car', ref: c, x: c.at.x, z: c.at.z, vx: c.move.x, vz: c.move.z, half: c.halfLen, hw: c.halfW, layer: c.layer }, c.at.x, c.at.z);
		}
		for (const o of this.parked) if (o.ref.obs) this.RoadWorks.into(G, o); else G.insert(o, o.x, o.z);
		for (const c of this.cars) c.aiUpdate(DT, this.env);
	}
}

// What the traffic police would write down.
class Inspector {
	constructor(city) { Object.assign(this, { city, reds: [], stops: [], off: [], wrongWay: [], fast: [], hits: new Map(), stuck: new Set(), samples: 0, moving: 0, metres: 0, sideways: [] }); }
	// Metres from the front of the car to the line of the next junction (null: none ahead).
	lineOf(c) {
		const R = c.route, j = R && R.junctions.find((q) => q.exitIdx > R.seg);
		return j ? { j, room: R.cum[j.entryIdx] - R.progress(c.at.x, c.at.z) - j.line - c.halfLen } : null;
	}
	// Has the light of a junction been red for `s` seconds? (Whoever went for it on the yellow and lost a moment behind another car is not a red light run.)
	redFor(s, j) {
		const S = this.city.signals, now = S.time;
		S.time = now - s;
		const red = S.vehicle(j.inter, j.arm.phase).color === 'red';
		S.time = now;
		return red && S.vehicle(j.inter, j.arm.phase).color === 'red';
	}
	watch(frame) {
		const { city } = this, before = city.cars.map((c) => this.lineOf(c));
		city.step();
		city.cars.forEach((c, i) => {
			const was = before[i];
			if (frame * DT < 1 || !was || was.room <= 0 || !c.route || c.route.cum[was.j.entryIdx] - c.route.progress(c.at.x, c.at.z) - was.j.line - c.halfLen > 0) return;	// (the draw may put a car on the line itself: the first second does not count)
			if (was.j.arm.give === 'signal' && this.redFor(0.5, was.j)) this.reds.push(this.place(c));
			if (was.j.arm.give === 'stop' && !(was.j.halt >= 0.5)) this.stops.push(this.place(c));
		});
		for (const c of city.cars) {
			this.metres += Math.abs(c.v) * DT; this.samples++; if (Math.abs(c.v) > 0.5) this.moving++;
			c.stopped = Math.abs(c.v) < 0.3 ? c.stopped + DT : 0;
			if (c.stopped > 45) this.stuck.add(this.place(c));
		}
		if (frame % 4 === 0) for (const c of city.cars) this.look(c);
	}
	look(c) {
		const { RoadPlan, RoadNet, env, Config } = this.city, { e, fwd } = c._on, at = c.route.pointAt(c.route.progress(c.at.x, c.at.z), {});
		this.sideways.push(Math.abs(Math.hypot(at.x - c.at.x, at.z - c.at.z) - Math.abs(c.lat)));
		if (!RoadPlan.onAsphalt(c.at.x, c.at.z, 0.1)) this.off.push(this.place(c));
		if (e && !c._inRound) {
			const q = RoadPlan.project(e, c.at.x, c.at.z), along = (Math.sin(c.h) * q.tx + Math.cos(c.h) * q.tz) * (fwd ? 1 : -1), mid = q.s > e.cutA + 3 && q.s < e.len - e.cutB - 3;
			if (mid && q.d < e.w / 2 && e.oneway && (e.oneway > 0) !== fwd && along > 0.5) this.wrongWay.push(this.place(c));
			if (mid && e.kmh && c.v > e.kmh / 3.6 * Config.traffic.overspeed + 3) this.fast.push(this.place(c));
		}
		for (const o of env.grid.query(c.at.x, c.at.z, 12, [])) {
			const d = o.ref;
			if (d === c || d.layer !== c.layer || (d.route && d.id < c.id) || !overlap(box(c, 0.05), box(d, 0.05))) continue;
			const key = `${c.id}:${d.id}`; this.hits.set(key, (this.hits.get(key) || 0) + 1);
		}
	}
	place(c) { return `${c.kind}@${Math.round(c.at.x)},${Math.round(c.at.z)}`; }
}
const box = (c, slack) => {
	const s = Math.sin(c.h), k = Math.cos(c.h), a = c.halfLen - slack, b = c.halfW - slack;
	return [[a, b], [a, -b], [-a, -b], [-a, b]].map(([l, w]) => [c.at.x + s * l + k * w, c.at.z + k * l - s * w]);
};
const overlap = (P, Q) => ![[P, Q], [Q, P]].some(([R]) => R.some((a, i) => {
	const b = R[(i + 1) % 4], nx = b[1] - a[1], nz = a[0] - b[0], span = (S) => { const D = S.map(([x, z]) => x * nx + z * nz); return [Math.min(...D), Math.max(...D)]; }, [l0, h0] = span(P), [l1, h1] = span(Q);
	return h0 < l1 || h1 < l0;
}));

// One car (`kind`: of any kind, if none is given) behind a closed lane, on up to `count` streets of all kinds: how many get past it within
// 16 s, and where one did not.
function roadWorks(world, city, count, kind = null) {
	const { RoadWorks, RoadPlan, RoadNet } = world.eval('({ RoadWorks, RoadPlan, RoadNet })'), any = world.eval('document'), stuck = [], cars = city.cars, parked = city.parked, pickKind = city.pickKind;
	if (kind) city.pickKind = () => kind;
	world.eval('RoadArt.DECAL = new Proxy({}, { get: () => [0, 0, 1, 1] }); RoadArt.sign = () => {}');			// (painted by the browser)
	const streets = RoadPlan.edges.filter((e) => ['city', 'isl', 'ave'].includes(e.cls) && e.len / 2 - e.cutB > 34 && !e.layer && e.oneway >= 0 && RoadWorks.passable(e, true) && RoadWorks.straight(e, e.len / 2 + 12));
	const chosen = streets.filter((_, i) => i % Math.ceil(streets.length / count) === 0);
	chosen.forEach((e, i) => {
		const w = RoadWorks.spawn(e, e.len / 2 + 12, 1, { scene: any, mats: any }), p = RoadPlan.at(e, Math.max(e.cutA + 4, e.len / 2 - 30)), o = RoadNet.lane(e, true), along = () => (car.at.x - w.x) * w.tx + (car.at.z - w.z) * w.tz;
		const car = city.driver(1e4 + i, { point: { x: p.x + p.tz * o, z: p.z - p.tx * o }, d: { dx: p.tx, dz: p.tz }, e, fwd: true, o });
		city.cars = [car]; city.parked = [{ kind: 'car', ref: w, x: w.obs.x, z: w.obs.z, vx: 0, vz: 0, half: w.obs.half, hw: w.obs.hw, layer: 0 }];
		let inside = false, passed = false;
		for (let t = 0; t < 16 && !passed; t += DT) {
			city.step();
			inside = inside || (Math.abs(along()) < w.L / 2 && Math.abs((car.at.x - w.x) * w.tz - (car.at.z - w.z) * w.tx) < car.halfW + w.obs.hw - 0.3);
			passed = along() > w.L / 2;
		}
		if (!passed || inside) stuck.push(`${e.sec.id}@${Math.round(w.x)},${Math.round(w.z)}${inside ? ' (dentro)' : ''}`);
	});
	Object.assign(city, { cars, parked, pickKind }); RoadWorks.list.length = 0;
	return { count: chosen.length, stuck };
}

module.exports = {
	name: 'transito_regras', City,
	async run(ctx, c) {
		const world = load();
		let seed = SEED;
		world.eval('Math').random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;		// (the same traffic in every run; the globals of this realm are not touched)
		world.plan({ quick: true });
		const city = new City(world, CARS, PARKED), I = new Inspector(city), few = (L) => [...L].slice(0, 4).join(' ');
		for (let frame = 0; frame < SECONDS / DT; frame++) I.watch(frame);
		const looks = I.sideways.length, side = I.sideways.sort((a, b) => a - b)[Math.floor(looks * 0.95)], kmh = I.metres / (I.samples * DT) * 3.6, crashes = [...I.hits.values()].filter((n) => n > 3).length;
		c.ok(city.cars.length === CARS && city.parked.length === PARKED, `${city.cars.length} veículos andando e ${city.parked.length} estacionados na cidade inteira, ${SECONDS} s`);
		c.ok(I.reds.length === 0, `ninguém fura o sinal vermelho (${I.reds.length}) ${few(I.reds)}`);
		c.ok(I.stops.length === 0, `ninguém passa pela placa PARE sem parar (${I.stops.length}) ${few(I.stops)}`);
		c.ok(I.wrongWay.length === 0, `ninguém na contramão (${I.wrongWay.length}) ${few(I.wrongWay)}`);
		c.ok(I.fast.length === 0, `ninguém muito acima da velocidade da placa (${I.fast.length}) ${few(I.fast)}`);
		c.ok(I.off.length < looks * 0.001, `todos na pista (${I.off.length} de ${looks} amostras fora do asfalto) ${few(I.off)}`);
		c.ok(side < 0.6, `cada um na linha da sua faixa (95% a menos de ${side.toFixed(2)} m dela)`);
		c.ok(crashes <= 3, `quase nenhum carro em cima de outro (${crashes} pares por mais de meio segundo)`);
		c.ok(I.stuck.size === 0, `ninguém parado por mais de 45 s (${I.stuck.size}) ${few(I.stuck)}`);
		const works = roadWorks(world, city, 40);
		c.ok(works.count >= 25 && works.stuck.length === 0, `obra na pista: ${works.count - works.stuck.length} de ${works.count} carros passam ao lado da faixa fechada ${few(works.stuck)}`);
		const buses = roadWorks(world, city, 1e3, KINDS.find((k) => k.kind === 'bus'));					// (the widest one, on every street: it fits to the centimetre)
		c.ok(buses.count >= 60 && buses.stuck.length === 0, `e ${buses.count - buses.stuck.length} de ${buses.count} ônibus também ${few(buses.stuck)}`);
		c.ok(kmh > 20 && I.moving > I.samples * 0.7, `o trânsito flui: ${kmh.toFixed(1)} km/h em média, ${(I.moving / I.samples * 100).toFixed(0)}% andando`);
	},
};
