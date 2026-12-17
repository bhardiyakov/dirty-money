// ============================================================================
// VehicleBudget — caps how many traffic vehicles keep a LIVE rigid body (Havok) at once, and separates the SIMULATION radius from the
// VISUAL one (core/Graphics.js: `vehicles` and the near ring of each preset — Config.perf.vehicleBudget / vehicleSimR).
//   visual radius   Zones.lifeB: where vehicles fade out of the picture (unchanged)
//   sim radius      Config.perf.vehicleSimR (the near ring): only calm vehicles inside it may keep a live body
//   budget          Config.perf.vehicleBudget: the closest N moving vehicles keep it; the rest are "over budget"
// An over-budget calm vehicle is put to sleep by TrafficManager ONLY while it is hidden from the camera (Zones.hidden): its body goes
// inactive in Havok (no rigid-body simulation) and it holds still; it wakes, with its old velocity, as soon as it is back in budget or
// on screen — nothing ever freezes in front of the player. Vehicles that matter (driven, chasing, burning, wrecked, held) always count
// against the budget first and are never put to sleep here.
// Lifecycle: plan(cars, x, z, dt) once per traffic frame (TrafficManager.update) · overBudget(car) inside its per-car loop.
// ============================================================================

const VehicleBudget = {
	REPLAN_S: 0.5,                     // seconds between rankings (the sort is cheap, but there is no need to redo it every frame)
	stats: { live: 0, over: 0, max: 0 },
	_t: 0,
	_rank: [],                         // reused between plans: no allocation in the frame loop

	get max() { return (typeof Config !== 'undefined' && Config.perf.vehicleBudget) || 0; },
	get simR() { return (typeof Config !== 'undefined' && Config.perf.vehicleSimR) || 0; },

	// Ranks the vehicles by distance to (x, z) and flags the ones past the budget or the sim radius (car._overBudget).
	plan(cars, x, z, dt) {
		this._t -= dt;
		if (this._t > 0) return;
		this._t = this.REPLAN_S;
		const max = this.max, simR = this.simR, simR2 = simR > 0 ? simR * simR : Infinity, rank = this._rank;
		rank.length = 0;
		let pinned = 0;
		for (let i = 0; i < cars.length; i++) {
			const car = cars[i], dx = car.position.x - x, dz = car.position.z - z;
			car._budgetD2 = dx * dx + dz * dz;
			car._overBudget = false;
			if (car.mode === 'parked' && !car.controlled) continue;      // (parked bodies rest in Havok: they cost no simulation)
			if (this._pinned(car)) pinned++;
			else rank.push(car);
		}
		rank.sort(VehicleBudget._byDistance);
		const room = max > 0 ? Math.max(0, max - pinned) : Infinity;
		let over = 0;
		for (let i = 0; i < rank.length; i++) {
			const car = rank[i];
			if (i >= room || car._budgetD2 > simR2) { car._overBudget = true; over++; }
		}
		rank.length = 0;
		this.stats.live = cars.length - over; this.stats.over = over; this.stats.max = max;
	},
	// Should this calm vehicle sleep now? Over budget AND out of sight (a 4 m sphere against the camera frustum and the life fade).
	overBudget(car) {
		return !!car._overBudget && Zones.hidden(car.position.x, car.position.z, 4);
	},
	// Vehicles the budget never puts to sleep (they still take a slot).
	_pinned(car) {
		return car.controlled || car.hold || car.keep || car.wrecked || car.burning > 0 || car.tumble || car.ignoreSignals || car.mode === 'abandoned';
	},
	_byDistance(a, b) { return a._budgetD2 - b._budgetD2; },
};
