// THE RELIEF IS REAL GROUND (combat/Falls.js, vehicle/CarDynamics.js — bank —; docs/quedas.md).
//   In Node, over the whole map: whatever the streets stand on can be walked and driven; there is no way up the Pedra do Farol on foot; what a fall costs,
//   by its height.
//   In the game, frame by frame, at cliffs the test looks for itself: from below nobody goes up, the careful one stops at the edge, who runs over it
//   falls with the physical body and pays by the height; deep water takes the blow; a pedestrian pushed over falls too and finds his way back;
//   a car goes over the edge, falls and gets hurt with who is inside, and from below it crashes into the hill.
const { boot } = require('./lib.cjs');
const { load } = require('./nodeworld.cjs');

const speedOf = (height) => Math.sqrt(2 * 9.81 * height);

function plan(c) {
	const world = load();
	world.plan();
	const streets = world.eval(`(() => {
		const out = { samples: 0, steep: 0, worst: 0, footless: 0 }, T = Falls.footing(), W = Config.world, S = { x: 0, z: 0, s: 0 };
		for (const e of RoadPlan.edges) {
			if (e.layer || /bridge|via|ramp/.test(e.cls)) continue;
			// (its middle and a metre from each side; of a mountain trail, the middle: its shoulder crumbles)
			for (let s = 2; s < e.len - 2; s += 4) for (const side of e.cls === 'trail' ? [0] : [-1, 0, 1]) {
				const q = RoadPlan.at(e, s), x = q.x - q.tz * side * (e.w / 2 - 1), z = q.z + q.tx * side * (e.w / 2 - 1);
				if (!MapGeo.isLand(x, z)) continue;
				Falls.slope(x, z, S);
				out.samples++; out.worst = Math.max(out.worst, S.s);
				if (S.s > Config.falls.walk) out.steep++;
				if (!T[Math.floor((z - W.minZ) / W.cell) * WorldMap.nx + Math.floor((x - W.minX) / W.cell)]) out.footless++;
			}
		}
		return out;
	})()`);
	c.ok(streets.samples > 30000 && streets.steep === 0 && streets.footless === 0,
		`nenhuma rua em chão onde não se anda (${streets.samples} pontos, a ladeira mais forte ${streets.worst.toFixed(2)} m/m, ${streets.steep} íngremes, ${streets.footless} sem apoio)`);
	const top = world.eval(`(() => {
		const way = new WayBack({ map: { walk: (x, z) => Math.hypot(x - WorldMap.PAO.x, z - WorldMap.PAO.z) > 100 } }, { x: 331.5, z: -1062 });
		for (let i = 0; i < 1000 && !way.search(); i++);
		return { height: Relief.ground(331.5, -1062), lost: way.lost };
	})()`);
	c.ok(top.height > 90 && top.lost, `a Pedra do Farol (${top.height.toFixed(0)} m): não há caminho a pé entre o alto e o resto do mundo`);
	const cost = [2, 3, 5, 8, 12, 40].map((height) => world.eval(`Falls.cost(${speedOf(height)})`)), limits = [[0, 0.05], [0.08, 0.2], [0.28, 0.42], [0.55, 0.72], [0.85, 1.05], [2, 9]];
	c.ok(cost.every((f, i) => f >= limits[i][0] && f <= limits[i][1]), `o preço da queda na vida: 2 m ${pct(cost[0])}, 3 m ${pct(cost[1])}, 5 m ${pct(cost[2])}, 8 m ${pct(cost[3])}, 12 m ${pct(cost[4])}, 40 m fatal`);
	c.ok(world.eval(`Falls.toll({ v: ${speedOf(12)}, water: true, x: 460, z: -1060 })`) === 0 && world.eval(`Falls.toll({ v: ${speedOf(80)}, water: true, x: 460, z: -1060 })`) > 1,
		'no mar fundo, 12 m não machucam; 80 m matam');
}
const pct = (f) => `${Math.round(f * 100)}%`;

// What the scenarios use, put in the page.
function helpers() {
	const pl = game.player, H = window.__H = { move: null, sprint: 0 }, update = pl.update.bind(pl);
	pl.update = (move, sprint, dt, walk) => (H.move ? update(new BABYLON.Vector3(H.move[0], 0, H.move[1]), H.sprint, dt, false) : update(move, sprint, dt, walk));
	// n frames of the game and its physics, without the drawing; each(i) === false stops
	H.frames = async (n, each) => {
		const gl = game.scene.getEngine()._gl, calls = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'];
		for (const k of calls) gl[k] = () => {};
		let i = 0;
		for (; i < n; i++) {
			game._dt = 1 / 60; game._update(1 / 60); game._render(1 / 60);
			if (each && each(i) === false) break;
			if (i % 20 === 19) await new Promise((next) => setTimeout(next, 0));
		}
		for (const k of calls) delete gl[k];
		return i;
	};
	// (yaw: where the camera looks — it stays behind him; who is out of the picture falls without the physical body)
	H.place = async (x, z, yaw) => {
		if (pl.rag) pl.rag._finish(false);
		if (game.activeCar) { game.activeCar.setControlled(false); game.activeCar = null; game.mode = 'player'; }
		game.death = null; pl._collapsed = false; pl.frozen = false; pl.hp = pl.maxHp; pl.armor = 0; pl.invulnerable = false; pl.setCrouch(false); pl.setVisible(true); H.move = null;
		pl.teleport(new BABYLON.Vector3(x, 0, z)); if (yaw !== undefined) game.camera.yaw = game.camera.userYaw = FootCamera.yaw = yaw;
		game.camera.snapTo(pl.position);
		await H.frames(30);
	};
	// An edge with between `lo` and `hi` metres under it and level ground on top: where to stand 5 m before it, which way to go, how high it is.
	H.edge = (lo, hi, [x0, z0, x1, z1]) => {
		const S = { x: 0, z: 0, s: 0 }, ground = (x, z) => Relief.ground(x, z);
		for (let x = x0; x <= x1; x += 3) for (let z = z0; z <= z1; z += 3) {
			if (!MapGeo.isLand(x, z) || RoadPlan.nearestRoadPoint(x, z, 4)) continue;
			for (let a = 0; a < 8; a++) {
				const dx = Math.sin(a * Math.PI / 4), dz = Math.cos(a * Math.PI / 4), X = x + dx * 6.5, Z = z + dz * 6.5;
				if ([-6, -3, 0, 3].some((s) => Falls.slope(x + dx * s, z + dz * s, S).s > 0.45 || CityGrid.obstaclesNear(x + dx * s, z + dz * s).some((o) => !o.cliff && o.x1 > x - 9 && o.x0 < x + 9 && o.z1 > z - 9 && o.z0 < z + 9))) continue;
				Falls.slope(X, Z, S);
				if (S.s < 1.8 || S.x * dx + S.z * dz > -0.85 * S.s) continue;
				let s = 6.5;
				while (s < 60 && Falls.slope(x + dx * s, z + dz * s, S).s > 0.7) s += 0.5;
				const h = ground(x + dx * 3, z + dz * 3) - ground(x + dx * s, z + dz * s);
				if (h >= lo && h <= hi && MapGeo.isLand(x + dx * s, z + dz * s)) return { x, z, dx, dz, h, foot: { x: x + dx * (s + 2), z: z + dz * (s + 2) } };
			}
		}
		return null;
	};
	// Who falls awake moves in the air: how far each arm and thigh turns against the trunk (rad, the least of the four) and how far the trunk tips over.
	const up = (part) => BABYLON.Vector3.Up().applyRotationQuaternion(part.node.rotationQuaternion), angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, BABYLON.Vector3.Dot(a, b))));
	H.flail = () => {
		const seen = { uarmR: [9, 0], uarmL: [9, 0], thighR: [9, 0], thighL: [9, 0] }, tip = [9, 0];
		const note = (range, v) => { range[0] = Math.min(range[0], v); range[1] = Math.max(range[1], v); };
		return {
			look(body) {
				if (!body || body.profile !== 'air') return;
				const trunk = up(body.parts.find((part) => part.name === 'torso'));
				for (const name in seen) note(seen[name], angle(up(body.parts.find((part) => part.name === name)), trunk));
				note(tip, angle(trunk, BABYLON.Vector3.Up()));
			},
			get swing() { return Math.min(...Object.values(seen).map(([lo, hi]) => Math.max(0, hi - lo))); },
			get tip() { return Math.max(0, tip[1] - tip[0]); },
		};
	};
	// The player goes from E towards the edge until he is still again (up to `sec` s).
	H.walk = async (E, sprint, sec = 14) => {
		const y0 = Relief.ground(E.x, E.z), hp = pl.hp, air = H.flail(), r = { fell: false, body: false, speed: 0 };
		H.move = [E.dx, E.dz]; H.sprint = sprint;
		await H.frames(sec * 60, (i) => {
			if (pl.rag) { r.fell = true; r.body = r.body || !!pl.rag.phys; r.speed = Math.max(r.speed, pl.rag.speed); H.move = null; air.look(pl.rag.phys); }
			return !(game.death || (r.fell && !pl.rag) || (!r.fell && i > 240));
		});
		H.move = null;
		return { ...r, swing: air.swing, tip: air.tip, down: y0 - Relief.ground(pl.position.x, pl.position.z), lost: (hp - pl.hp) / pl.maxHp, alive: pl.alive && !game.death, up: Relief.ground(pl.position.x, pl.position.z) - y0 };
	};
	H.car = async (x, z, dx, dz, v, sec) => {
		const T = game.traffic, heading = Math.atan2(dx, dz), car = new TrafficCar(T.scene, T.physics, new BABYLON.Vector3(x, 0, z), 93000 + Math.floor(Math.random() * 999), T.carLib.sheet('sedan_medio'), 0, heading, T);
		game.vehicleManager.vehicles.push(car); car.teleport(x, z, heading); car.park();
		await H.frames(4);
		car.setControlled(true); car.engineDead = false; car.hotwire = 0; car.parkBrake = false; game.activeCar = car; game.mode = 'car'; pl.setVisible(false);
		car.phys.setLinearVelocity(new BABYLON.Vector3(dx * v, 0, dz * v)); car._cmd = null;
		const drive = car.drive.bind(car), impact = car._impact.bind(car), y0 = Relief.ground(x, z), r = { air: 0, blow: 0, top: -99 };
		car.drive = (throttle, steer, dt) => drive(0.4, 0, dt);
		car._impact = (dv, a, b, k) => { r.blow = Math.max(r.blow, dv); return impact(dv, a, b, k); };
		await H.frames(sec * 60, () => {
			const p = car.position, y = Relief.ground(p.x, p.z);
			if (car.air && car.air.on) r.air = Math.max(r.air, car.air.y - y);
			r.top = Math.max(r.top, y - y0);
		});
		Object.assign(r, { down: y0 - Relief.ground(car.position.x, car.position.z), carLost: 1 - car.hp / car.maxHp, lost: 1 - pl.hp / pl.maxHp });
		car.setControlled(false); game.activeCar = null; game.mode = 'player';
		game.vehicleManager.vehicles.splice(game.vehicleManager.vehicles.indexOf(car), 1); car.dispose();
		return r;
	};
}

module.exports = {
	name: 'quedas',
	async run(ctx, c) {
		plan(c);
		const { page, errors, close } = await boot(ctx, {});
		page.setDefaultTimeout(0);
		await page.evaluate(() => {
			Tutorial.skip(); Interiors.autoEnter = () => {};
			Config.time.cycleSeconds = 1e12; game.dayNight.hour = 12;
			if (game.autoQuality) game.autoQuality.off = true;
			Weather.cur.set('clear', true, true);
			game.scene.getEngine().stopRenderLoop();
			// (the scenarios run without drawing: whoever watches that the image reaches the screen would say it does not)
			if (SafeMode._obs) game.scene.onAfterRenderObservable.remove(SafeMode._obs);
		});
		await page.evaluate(helpers);

		const HILLS = [-1400, 960, -400, 1160], VIGIA = [-1200, 130, -760, 330];
		const E = await page.evaluate(([hills, vigia]) => {
			const low = __H.edge(6.5, 10, vigia) || __H.edge(6.5, 10, hills), high = __H.edge(45, 95, hills);
			return window.__E = { low, high };
		}, [HILLS, VIGIA]);
		c.ok(E.low && E.high, `penhascos para o teste: ${E.low && E.low.h.toFixed(1)} m e ${E.high && E.high.h.toFixed(1)} m`);

		// ------------------------------------------------------------------ the player
		const P = await page.evaluate(async () => {
			const { low, high } = __E, out = {}, pl = game.player;
			await __H.place(low.foot.x, low.foot.z);
			out.below = await __H.walk({ x: low.foot.x, z: low.foot.z, dx: -low.dx, dz: -low.dz }, 1, 4);
			await __H.place(low.x, low.z); pl.setCrouch(true);
			out.careful = await __H.walk(low, 0, 4);
			await __H.place(low.x, low.z);
			out.low = await __H.walk(low, 1);
			await __H.frames(90);
			out.again = { rag: !!pl.rag, frozen: !!pl.frozen };
			await __H.place(high.x, high.z);
			out.high = await __H.walk(high, 1);
			return out;
		});
		c.ok(!P.below.fell && P.below.up < 2.5, `de baixo, o penhasco é parede (subiu ${P.below.up.toFixed(1)} m)`);
		c.ok(!P.careful.fell && P.careful.down < 3, `agachado, ele para na beira (desceu ${P.careful.down.toFixed(1)} m)`);
		c.ok(P.low.fell && P.low.body && P.low.alive, `correndo, ele passa da beira e cai com o corpo físico (${P.low.down.toFixed(1)} m, até ${P.low.speed.toFixed(1)} m/s)`);
		c.ok([P.low, P.high].every((f) => f.swing > 0.5 && f.tip > 0.3), `no ar ele se debate: braços e pernas giram ${[P.low, P.high].map((f) => `${Math.round(f.swing * 57.3)}°`).join(' e ')}, e o corpo tomba ${[P.low, P.high].map((f) => `${Math.round(f.tip * 57.3)}°`).join(' e ')}`);
		c.ok(P.low.lost > 0.15 && P.low.lost < 0.9 && !P.again.rag, `a queda custa vida (−${pct(P.low.lost)}) e ele se levanta`);
		c.ok(P.high.fell && !P.high.alive, `do alto (${E.high.h.toFixed(0)} m), a queda mata (−${pct(P.high.lost)}, até ${P.high.speed.toFixed(0)} m/s)`);

		// ------------------------------------------------------------------ the sea
		const S = await page.evaluate(async () => {
			const pl = game.player, out = {};
			await __H.place(400, -1060);
			pl.frozen = true; game._fallFrom(455, -1060, 12, { vx: 3, vy: 0, vz: 0, heading: 0 }, 1);			// (out of a helicopter)
			let speed = 0;
			await __H.frames(600, () => { speed = Math.max(speed, game.heliFall ? -game.heliFall.vy : 0); return !!(game.heliFall || pl.rag); });
			await __H.frames(30);
			return { speed, lost: 1 - pl.hp / pl.maxHp, rag: !!pl.rag, depth: Falls.depth(pl.position.x, pl.position.z), swim: !!pl.swimming || !!pl.diving };
		});
		c.ok(S.speed > 12 && S.lost < 0.02 && !S.rag && S.swim, `12 m no mar fundo (${S.speed.toFixed(1)} m/s em ${S.depth.toFixed(1)} m de água): ileso, e sai nadando`);

		// ------------------------------------------------------------------ a pedestrian
		const N = await page.evaluate(async () => {
			const { low } = __E, pl = game.player;
			await __H.place(low.x - low.dx * 4, low.z - low.dz * 4, Math.atan2(low.dx, low.dz));
			pl.invulnerable = true;
			const crowd = game.npcManager, people = crowd.npcs.filter((n) => n.alive && n.actor && !n.rag && !n.downed), at = { x: low.x + low.dx * 4.5, z: low.z + low.dz * 4.5 };
			// (the one chosen — crowd.focus — is not taken back to the pool)
			const put = (n) => { crowd.focus = n; n.enterFree(); n.freeAnim = 'idle'; n.transform.position.set(at.x, 0, at.z); n.actor.setPosition(at.x, at.z); n.actor.play('idle', 'none'); Char3D._pick = 0; };
			for (let i = 0; i < 4; i++) { const n = crowd.recruit(); if (n) people.unshift(n); }			// (hardly anybody walks up here)
			// (whose 3D model is there and in sight: it is built bit by bit)
			const ready = (n) => !!Char3D.shownOf(n.actor);
			let npc = null;
			for (let i = 0; i < 80 && !npc; i++) {
				const n = people[Math.floor(i / 8) % people.length];
				if (!crowd.npcs.includes(n)) continue;
				put(n); await __H.frames(10); await new Promise((next) => setTimeout(next, 30));
				if (ready(n)) npc = n;
			}
			if (!npc) return { fell: false, states: 'nenhum pedestre com modelo 3D' };
			put(npc);
			const y0 = Relief.ground(at.x, at.z), hp = npc.hp, states = [], air = __H.flail(), r = { fell: false, body: false }, screams = AudioFX.screams;
			npc.ragdoll({ x: low.x, z: low.z }, { kind: 'hit', dx: low.dx, dz: low.dz, power: 5 }, false);
			await __H.frames(14 * 60, () => {
				if (npc.rag) { r.fell = true; r.body = r.body || !!npc.rag.phys; air.look(npc.rag.phys); }
				if (states[states.length - 1] !== npc.fsm.name) states.push(npc.fsm.name);
			});
			const p = npc.transform.position;
			crowd.focus = null;
			r.screams = AudioFX.screams - screams;
			return { ...r, swing: air.swing, lost: (hp - npc.hp) / npc.maxHp, alive: npc.alive, down: y0 - Relief.ground(p.x, p.z), states: states.join(' > '), downed: !!npc.downed };
		});
		c.ok(N.fell && N.body && N.lost > 0.1, `o pedestre empurrado cai de verdade${N.screams ? ', gritando' : ''} (−${pct(N.lost)} de vida; ${N.states})`);
		c.ok(N.swing > 0.3, `e também se debate no ar (braços e pernas giram ${Math.round(N.swing * 57.3)}°)`);

		// ------------------------------------------------------------------ vehicles
		const V = await page.evaluate(async () => {
			const { low, high } = __E;
			await __H.place(high.x - high.dx * 8, high.z - high.dz * 8);
			const over = await __H.car(high.x, high.z, high.dx, high.dz, 12, 7);
			await __H.place(low.foot.x + low.dx * 10, low.foot.z + low.dz * 10);
			const into = await __H.car(low.foot.x + low.dx * 6, low.foot.z + low.dz * 6, -low.dx, -low.dz, 13, 3);
			return { over, into };
		});
		c.ok(V.over.air > 5 && V.over.down > 15, `o carro passa da beira e cai (${V.over.air.toFixed(1)} m acima do chão no meio do voo, ${V.over.down.toFixed(0)} m abaixo de onde estava)`);
		c.ok(V.over.blow > 10 && V.over.carLost > 0.15 && V.over.lost > 0.2, `a pancada (${V.over.blow.toFixed(0)} m/s) estraga o carro (−${pct(V.over.carLost)}) e fere quem está dentro (−${pct(V.over.lost)})`);
		c.ok(V.into.blow > 6 && V.into.top < 3, `de baixo, o carro bate no morro (${V.into.blow.toFixed(0)} m/s) e não sobe (${V.into.top.toFixed(1)} m)`);
		c.noErrors(errors, 'quedas');
		await close();
	},
};
