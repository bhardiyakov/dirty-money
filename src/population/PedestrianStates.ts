// ============================================================================
// PedestrianStates — what a pedestrian of the budget is DOING. Light FSM states (ai/StateMachine.js) with a time to live; when it runs out
// PedestrianSystem.finish() chooses the next one, with a cooldown before anybody rests or chats again.
//
//   SIT_BENCH        BenchState       one person per bench, facing as the seat does, small changes of posture
//   IDLE_SOCIAL      GatheringState   2–4 people; whoever listens looks at whoever speaks, short gestures, pauses
//   WALK_COMMUTE     CommuteState     a route on the navmesh to somewhere that means something, never back to a recent place
//   LEISURE_STATIC   LingerState      a view, the shop front, a queue; the sand and the jogging lane keep Sun/Swim/JogState
//   WEATHER_SHELTER  RoofState        under an awning until the rain passes
//
// FSM NAMES ARE A CONTRACT: some twenty systems ask for 'WANDER', 'SIT', 'CHAT', 'JOG', 'SHELTER' by name (street crime, chaos, talk,
// road rage, police). The new states keep them, and publish what they are in `behavior`.
// ============================================================================

type PedestrianBehavior = 'SIT_BENCH' | 'IDLE_SOCIAL' | 'WALK_COMMUTE' | 'LEISURE_STATIC' | 'WEATHER_SHELTER' | 'TRANSIT_WAIT' | 'OTHER';

const randomBetween = (min: number, max: number): number => min + Math.random() * (max - min);

const walkPose = (speed: number): ActorPose => ({ clip: 'walk', rate: Math.max(0.5, speed / Config.anim.walk), fb: 'walk' });

// ---------------------------------------------------------------- WALK_COMMUTE
class CommuteState extends WanderState {
	static readonly STUCK_S = 5;
	static readonly DWELL: Readonly<Record<SlotSemantic, readonly [number, number]>> = {
		path: [0.5, 2], corner: [0, 0.8], building_entrance: [2, 6], bus_stop: [1, 4], seat: [0.5, 2], gathering: [0.5, 2], view: [2, 6], beach: [1, 3], roof: [0.5, 2],
	};
	readonly behavior: PedestrianBehavior = 'WALK_COMMUTE';
	destination: PedestrianSlot | null = null;
	private dwell = -1;
	private stuckFor = 0;
	private last = { x: 0, z: 0 };

	enter(): void { this.npc.setSpeed(Config.npc.wanderSpeed); this.depart(); }

	update(dt: number): void {
		const npc = this.npc;
		if (npc.waiting) { this.holdAtCrossing(dt); return; }
		if (npc.signalGate()) return;
		if (this.dwell >= 0) {
			if ((this.dwell -= dt) < 0) PedestrianSystem.finish(npc, this.destination);
			return;
		}
		const arrived = npc.distanceToTarget() < Config.npc.reachDist;
		if (npc.crossing) { if (arrived) this.depart(); return; }				// (never stops in the middle of the street)
		if (arrived) { this.arrive(); return; }
		this.timer -= dt;
		if (this.timer <= 0 || this.isStuck(dt)) this.depart();
	}

	// Red light: waits at the kerb; after 25 s gives up on that way.
	private holdAtCrossing(dt: number): void {
		const npc = this.npc;
		npc.waitTime += dt;
		if (npc.waiting && npc.ctx.signals.ped(npc.waiting).state === 'walk') npc.release();
		else if (npc.waitTime > 25) { npc.waiting = null; npc.setSpeed(Config.npc.wanderSpeed); this.depart(); }
	}

	private depart(): void {
		const npc = this.npc, from = npc.position;
		this.dwell = -1; this.stuckFor = 0;
		this.destination = PedestrianSystem.destinationFor(npc);
		// (no slot near enough — somebody chased into the woods: a plain walkable point, back towards the player)
		const to = this.destination ?? npc.nav.randomPoint(from, Config.npc.wanderRadius);
		npc.setSpeed(Config.npc.wanderSpeed);
		npc.gotoTarget(new BABYLON.Vector3(to.x, 0, to.z));
		this.timer = 12 + Math.hypot(to.x - from.x, to.z - from.z) / Config.npc.wanderSpeed * 2.2;
	}

	private arrive(): void {
		const [min, max] = CommuteState.DWELL[this.destination ? this.destination.semantic : 'path'];
		this.npc.setSpeed(0);
		this.dwell = randomBetween(min, max);
	}

	private isStuck(dt: number): boolean {
		const p = this.npc.position;
		if (Math.hypot(p.x - this.last.x, p.z - this.last.z) > 0.8) { this.last = { x: p.x, z: p.z }; this.stuckFor = 0; return false; }
		return (this.stuckFor += dt) > CommuteState.STUCK_S;
	}
}

// ---------------------------------------------------------------- SIT_BENCH
class BenchState extends SitState {
	readonly behavior: PedestrianBehavior = 'SIT_BENCH';
	private posture = 'sit';
	private postureFor = 0;
	private claimed = false;

	constructor(npc: Pedestrian, readonly slot: PedestrianSlot) {
		super(npc, (slot.seats ?? [])[Math.floor(Math.random() * (slot.seats ?? []).length)]);
		this.life = randomBetween(30, 90);
	}
	enter(): void {
		this.claimed = SlotRegistry.claim(this.slot, this.npc.id, this.life + 40);
		if (!this.claimed) { this.npc.toWander(); return; }
		super.enter();
	}
	update(dt: number): void {
		super.update(dt);
		if (this.phase !== 'sit' || (this.postureFor -= dt) > 0) return;
		this.postureFor = randomBetween(6, 14);
		this.posture = Math.random() < 0.3 ? 'sit_drink' : 'sit';
		this.npc.heading = this.seat.h + randomBetween(-0.14, 0.14);
	}
	anim(): ActorPose { return { clip: this.posture, rate: 1, fb: 'sit' }; }
	exit(): void {
		if (!this.claimed) return;
		super.exit();
		SlotRegistry.release(this.slot, this.npc.id);
		PedestrianSystem.rested(this.npc);
	}
}

// ---------------------------------------------------------------- IDLE_SOCIAL
class GatheringState extends ChatState {
	readonly behavior: PedestrianBehavior = 'IDLE_SOCIAL';
	private gazeAt = 0;
	private gazeFor = 0;
	private gesture = 'idle';
	private gestureFor = 0;

	constructor(npc: Pedestrian, group: Pedestrian[], readonly slot: PedestrianSlot, index: number, life: number) {
		super(npc, group, { x: slot.x, z: slot.z }, index, life);
	}
	static standingPoint(slot: PedestrianSlot, index: number, size: number): MapPoint {
		const a = index / size * Math.PI * 2 + slot.heading, r = size > 2 ? SlotRegistry.CLUSTER_RADIUS : 0.6;
		return { x: slot.x + Math.cos(a) * r, z: slot.z + Math.sin(a) * r };
	}
	enter(): void {
		SlotRegistry.claim(this.slot, this.npc.id, this.life + 10);
		const p = GatheringState.standingPoint(this.slot, this.i, this.group.length);
		this.npc.setSpeed(Config.npc.wanderSpeed * 0.7);
		this.npc.gotoTarget(new BABYLON.Vector3(p.x, 0, p.z));
	}
	update(dt: number): void {
		if ((this.gazeFor -= dt) <= 0) { this.gazeFor = randomBetween(1.5, 4.5); this.gazeAt = Math.floor(Math.random() * this.group.length); }
		if ((this.gestureFor -= dt) <= 0) {
			const r = Math.random();									// (talk is mostly standing still: a gesture, then a pause)
			this.gesture = r < 0.55 ? 'idle' : r < 0.75 ? 'idle_look' : r < 0.88 ? 'fr_joia' : this.npc.habit === 'coffee' ? 'drink' : 'phone';
			this.gestureFor = this.gesture === 'idle' ? randomBetween(3, 7) : randomBetween(1.5, 3);
		}
		super.update(dt);
	}
	faceTo(): MapPoint {
		const other = this.group[this.gazeAt];
		return other && other !== this.npc && other.alive ? other.position : this.c;
	}
	pose(speed: number): ActorPose { return speed >= 0.5 ? walkPose(speed) : { clip: this.gesture, fb: 'idle' }; }
	exit(): void { SlotRegistry.release(this.slot, this.npc.id); PedestrianSystem.rested(this.npc); }
}

// ---------------------------------------------------------------- LEISURE_STATIC (view), shop front, queue
class LingerState {
	readonly name = 'IDLE';
	readonly behavior: PedestrianBehavior = 'LEISURE_STATIC';
	private t = 0;
	private there = false;
	private readonly life = randomBetween(20, 60);
	private clip = 'idle';
	private clipFor = 0;

	constructor(readonly npc: Pedestrian, readonly slot: PedestrianSlot) {}
	enter(): void {
		SlotRegistry.claim(this.slot, this.npc.id, this.life + 40);
		this.npc.setSpeed(Config.npc.wanderSpeed);
		this.npc.gotoTarget(new BABYLON.Vector3(this.slot.x, 0, this.slot.z));
	}
	update(dt: number): void {
		this.t += dt;
		if (!this.there) {
			if (this.npc.trafficWait(dt)) return;
			if (this.npc.distanceToTarget() < 0.7) { this.there = true; this.t = 0; this.npc.setSpeed(0); } else if (this.t > 40) this.npc.toWander();
			return;
		}
		if (this.t > this.life) { PedestrianSystem.finish(this.npc, this.slot); return; }
		if ((this.clipFor -= dt) > 0) return;
		const habit = this.npc.habit, r = Math.random();
		this.clip = r < 0.5 ? 'idle' : r < 0.7 ? 'idle_look' : habit === 'phone' ? 'phone' : habit === 'coffee' ? 'drink' : 'idle_watch';
		this.clipFor = this.clip === 'idle' ? randomBetween(4, 9) : randomBetween(2.5, 6);
	}
	faceTo(): MapPoint { return { x: this.slot.x + Math.sin(this.slot.heading) * 6, z: this.slot.z + Math.cos(this.slot.heading) * 6 }; }
	pose(speed: number): ActorPose { return speed >= 0.5 ? walkPose(speed) : { clip: this.clip, fb: 'idle' }; }
	exit(): void { SlotRegistry.release(this.slot, this.npc.id); PedestrianSystem.rested(this.npc); }
}

// ---------------------------------------------------------------- WEATHER_SHELTER
class RoofState {
	readonly name = 'SHELTER';
	readonly behavior: PedestrianBehavior = 'WEATHER_SHELTER';
	private t = 0;
	private there = false;
	private readonly patience = randomBetween(60, 150);

	constructor(readonly npc: Pedestrian, readonly slot: PedestrianSlot) {}
	enter(): void {
		SlotRegistry.claim(this.slot, this.npc.id, this.patience + 30);
		const spread = (this.slot.occupiedBy.length - 2) * 0.8;				// (up to three side by side)
		this.npc.setSpeed(Config.npc.fleeSpeed * 0.78);
		this.npc.gotoTarget(this.npc.nav.closestPoint(new BABYLON.Vector3(this.slot.x + spread, 0, this.slot.z), 3));
	}
	update(dt: number): void {
		this.t += dt;
		if (!this.there) {
			if (this.npc.distanceToTarget() < 1.2 || this.t > 16) { this.there = true; this.t = 0; this.npc.setSpeed(0); }
			return;
		}
		if (!PedestrianSystem.isRaining()) { this.npc.toWander(); return; }
		if (this.t > this.patience) { this.npc.umbrella = true; this.npc.toWander(); }		// (tired of waiting: opens the umbrella and goes)
	}
	exit(): void { SlotRegistry.release(this.slot, this.npc.id); }
}
