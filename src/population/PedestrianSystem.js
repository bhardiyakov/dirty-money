// GERADO de src/population/PedestrianSystem.ts (sha1 feb51256a79a4b1bea5eea344c76b5ad6bfc1412) por `npm run build:water`. Não edite: mude o .ts e recompile.
// ============================================================================
// PedestrianSystem — keeps the 130 m around the player populated as the design table says. It decides how many (PedestrianBudget), where
// (SlotRegistry), who (Archetypes) and doing what (PedestrianStates); NPCManager only owns the pool: recruit() takes a person out of
// it, park() puts one back.
//
//   every REFRESH_S     region presence, slots in range, budget, head count
//   every BALANCE_S     leave: beyond the radius, over the budget — never in sight. Arrive: on a free slot of the region that lacks most
//                       people, for the activity that lacks most, out of sight and away from everybody else
//
// OUTSIDE THE BUDGET (their own hours, pools and limits): flanelinhas and parking guards, baile, pelada, gas-station attendants. isIsolated().
// Everybody else in npcManager.npcs counts, dead or down included: that is what keeps the cap true in any state.
// ============================================================================
const PedestrianSystem = {
    REFRESH_S: 0.5,
    BALANCE_S: 0.25,
    NEAR_SHARE: 0.65, // share of arrivals within NEAR_M: people live where the player can see them
    NEAR_M: 70,
    MIN_ARRIVAL_M: 12,
    COLD_S: 4, // after loading or a teleport: repopulates fast, and may fade in at a distance if nowhere is hidden
    COLD_BATCH: 6,
    QUALITY_PER_S: 0.03, // 2 people per second
    REST_COOLDOWN_S: [35, 80],
    SEPARATION: { sidewalk_path: MIN_SPAWN_SEPARATION_M, bench_slot: 1.5, social_cluster: 4.5, queue_spot: 0.9, sand_towel_spot: 3, viewpoint_spot: MIN_SPAWN_SEPARATION_M, transit_stop: 0, service_point: 2, shelter_slot: 0 },
    SLOT_OF: { commute: 'sidewalk_path', sit: 'bench_slot', social: 'social_cluster', view: 'viewpoint_spot', serve: 'service_point', queue: 'queue_spot', transit: 'transit_stop', jog: 'viewpoint_spot', sun: 'sand_towel_spot', swim: 'sand_towel_spot', roof: 'shelter_slot' },
    LEGACY_BEHAVIOR: { SIT: 'SIT_BENCH', CHAT: 'IDLE_SOCIAL', JOG: 'LEISURE_STATIC', SUN: 'LEISURE_STATIC', SWIM: 'LEISURE_STATIC', SHELTER: 'WEATHER_SHELTER', BUSWAIT: 'TRANSIT_WAIT', WANDER: 'WALK_COMMUTE' },
    CALM: /^(WANDER|IDLE|JOG|SIT|CHAT|SUN|SWIM|SHELTER|BUSWAIT)$/,
    manager: null,
    budget: null,
    presence: new Map(),
    slotsByRegion: new Map(),
    nodes: [],
    slotsComplete: false,
    regionCount: new Map(),
    activityCount: new Map(),
    quality: 1, // manager.qualityScale(), eased: the automatic quality never makes a crowd vanish at once
    refreshIn: 0,
    balanceIn: 0,
    coldFor: 0,
    lastFocus: null,
    motion: { x: 0, z: 0, speed: 0 },
    raining: false,
    ticks: [],
    spawnLog: [],
    spawnCount: 0,
    attach(manager) {
        this.manager = manager;
        SlotRegistry.attach(manager.nav);
        RegionMap.build();
        this.coldFor = this.COLD_S;
        this.quality = manager.qualityScale();
    },
    // ------------------------------------------------------------------ who counts
    // (offBudget, devPreview: the load test and the model preview of the developer menu)
    isIsolated(npc) { return !!npc.party || !!npc.flanelinha || !!npc.actor._flanelinha || !!npc.offBudget || !!npc.devPreview; },
    budgeted() { return this.manager ? this.manager.npcs.filter((n) => !this.isIsolated(n)) : []; },
    get activeCount() { return this.budgeted().length; },
    get graphicsScale() { return Config.npc.graphicsScale * this.quality; },
    get maxActive() { return PedestrianBudget.maxActive(this.graphicsScale); },
    isRaining() { return this.raining; },
    hour() { const g = window.game; return g && g.dayNight ? g.dayNight.hour : 12; },
    behaviorOf(npc) {
        const state = npc.fsm.current;
        return (state && state.behavior) || this.LEGACY_BEHAVIOR[npc.fsm.name] || 'OTHER';
    },
    activityOf(npc) {
        if (npc.role && npc.fsm.name === npc.role.toUpperCase())
            return npc.role;
        const state = npc.fsm.current;
        if (state instanceof LingerState)
            return state.slot.kind === 'queue_spot' ? 'queue' : state.slot.kind === 'service_point' ? 'serve' : 'view';
        switch (this.behaviorOf(npc)) {
            case 'SIT_BENCH': return 'sit';
            case 'IDLE_SOCIAL': return 'social';
            case 'TRANSIT_WAIT': return 'transit';
            case 'WEATHER_SHELTER': return 'roof';
            default: return 'commute';
        }
    },
    // ------------------------------------------------------------------ what people do in each place
    // Relative weights; an activity with no slot around simply does not happen. Not in the design document: this is the tuning table.
    mixOf(regionId, hour, raining) {
        const band = RegionRegistry.bandOf(hour), peak = band === 1 || band === 3, open = band === 2 || peak, sunny = hour >= 8 && hour < 17.5;
        let mix;
        switch (regionId) {
            case RegionId.Downtown:
            case RegionId.ShoppingStreets:
                mix = { commute: peak ? 50 : 42, social: 22, sit: 10, transit: peak ? 14 : 8, serve: open ? 8 : 0, queue: open ? 7 : 0 };
                break;
            case RegionId.FavelaDoMorro:
            case RegionId.MorroDoMirante:
                mix = { commute: 40, social: band >= 3 ? 46 : 34, sit: 8, serve: open ? 10 : 4 };
                break;
            case RegionId.BeachSand:
                mix = sunny ? { sun: 60, swim: 18, social: 12, commute: 10 } : { social: 45, commute: 55 };
                break;
            case RegionId.Promenade:
                mix = { commute: 30, view: 20, jog: peak ? 26 : 10, social: 16, sit: 14 };
                break;
            case RegionId.SquaresAndParks:
                mix = { sit: 34, social: 30, commute: 32, transit: 4 };
                break;
            case RegionId.LagoaDaPrata:
                mix = { commute: 38, jog: peak ? 18 : 6, social: 20, sit: 16, view: 8, transit: peak ? 8 : 4 };
                break;
            case RegionId.MorroDoVigia:
            case RegionId.PedraDoFarol:
                mix = { view: 45, social: 25, commute: 25, sit: 5 };
                break;
            case RegionId.Marina:
                mix = { view: 30, social: 30, commute: 40 };
                break;
            case RegionId.HighwaysAndBridges:
            case RegionId.CountryRoadside:
            case RegionId.Wilderness:
                mix = { commute: 100, transit: 20 };
                break;
            default:
                mix = { commute: 46, social: peak ? 28 : 22, sit: 14, transit: peak ? 14 : 7, serve: open ? 6 : 0 };
        }
        if (raining)
            mix = { commute: 45, roof: 45, transit: mix.transit ?? 0, serve: mix.serve ?? 0 };
        return mix;
    },
    // ------------------------------------------------------------------ frame
    update(dt) {
        const manager = this.manager;
        if (!manager || (typeof Interiors !== 'undefined' && Interiors.active))
            return;
        const t0 = performance.now(), worked = this.step(dt, manager);
        if (!worked)
            return;
        this.ticks.push(performance.now() - t0);
        if (this.ticks.length > 400)
            this.ticks.shift();
    },
    step(dt, manager) {
        const f = manager.nav.focus, last = this.lastFocus;
        if (last && dt > 0) {
            const dx = f.x - last.x, dz = f.z - last.z, moved = Math.hypot(dx, dz), k = Math.min(1, dt * 2);
            if (moved > 40) {
                this.coldFor = this.COLD_S;
                this.refreshIn = 0;
                this.motion = { x: 0, z: 0, speed: 0 };
            }
            else if (moved > 0.01) {
                this.motion.x += (dx / moved - this.motion.x) * k;
                this.motion.z += (dz / moved - this.motion.z) * k;
            }
            if (moved <= 40)
                this.motion.speed += (moved / dt - this.motion.speed) * k;
        }
        this.lastFocus = { x: f.x, z: f.z };
        this.easeQuality(manager, dt);
        this.coldFor -= dt;
        this.refreshIn -= dt;
        this.balanceIn -= dt;
        const refresh = this.refreshIn <= 0, balance = this.balanceIn <= 0;
        if (refresh) {
            this.refreshIn = this.REFRESH_S;
            this.refresh(this.coldFor > 0 ? 5 : 1.5);
        }
        if (balance) {
            this.balanceIn = this.coldFor > 0 ? 0.1 : this.BALANCE_S;
            this.balance(manager);
        }
        return refresh || balance;
    },
    // The cap follows the automatic quality little by little, and waits while everybody who could leave is in sight.
    easeQuality(manager, dt) {
        const step = this.QUALITY_PER_S * dt, next = this.quality + Math.max(-step, Math.min(step, manager.qualityScale() - this.quality));
        if (next < this.quality) {
            const people = this.budgeted();
            if (people.length > PedestrianBudget.maxActive(Config.npc.graphicsScale * next) && !people.some((n) => this.canLeave(n) && !manager._inView(n.position.x, n.position.z)))
                return;
        }
        this.quality = next;
    },
    // Loading screen: everything at once, already in place.
    fill() {
        const manager = this.manager;
        if (!manager)
            return;
        this.coldFor = this.COLD_S;
        this.lastFocus = { x: manager.nav.focus.x, z: manager.nav.focus.z };
        this.refresh(400);
        for (let k = 0; k < PEDESTRIAN_HARD_CAP && this.arrive(manager, true); k++)
            ;
    },
    refresh(slotBudgetMs) {
        const manager = this.manager;
        if (!manager)
            return;
        const f = manager.nav.focus, rain = typeof Weather !== 'undefined' && Weather.cur ? Weather.cur.k : 0;
        this.raining = rain >= 0.2 || (this.raining && rain >= 0.08);
        this.presence = RegionMap.presence(f.x, f.z);
        const around = SlotRegistry.around(f.x, f.z, PEDESTRIAN_RADIUS_M, slotBudgetMs);
        this.slotsComplete = around.complete;
        this.slotsByRegion.clear();
        for (const s of around.slots) {
            let kinds = this.slotsByRegion.get(s.regionId);
            if (!kinds)
                this.slotsByRegion.set(s.regionId, kinds = new Map());
            const list = kinds.get(s.kind);
            if (list)
                list.push(s);
            else
                kinds.set(s.kind, [s]);
        }
        this.nodes = around.slots.filter((s) => s.kind === 'sidewalk_path' || s.kind === 'service_point' || s.kind === 'transit_stop');
        this.budget = PedestrianBudget.compute({
            hour: this.hour(), isWeekend: StreetLife.weekend(), isRaining: this.raining, graphicsScale: this.graphicsScale,
            regions: [...this.presence].sort((a, b) => a[0] - b[0]).map(([regionId, presence]) => ({
                regionId, presence, localSlotCap: this.localCapacity(regionId), shelterSlots: this.capacityOf(regionId, 'shelter_slot'),
            })),
        });
        this.census();
    },
    capacityOf(regionId, kind) {
        return (this.slotsByRegion.get(regionId)?.get(kind) ?? []).reduce((n, s) => n + s.capacity, 0);
    },
    // People who fit in the region here. Queue places and roofs are not somewhere to live, so they do not count.
    localCapacity(regionId) {
        const kinds = ['sidewalk_path', 'bench_slot', 'sand_towel_spot'];
        return kinds.reduce((n, kind) => n + this.capacityOf(regionId, kind), 0);
    },
    census() {
        this.regionCount.clear();
        this.activityCount.clear();
        const allocated = new Set((this.budget?.regions ?? []).filter((r) => r.allocated > 0).map((r) => r.regionId));
        for (const npc of this.budgeted()) {
            const zone = RegionMap.zoneAt(npc.position.x, npc.position.z);
            // (crossing a corner of a region that asks for nobody does not move the person there)
            if (npc.homeRegion === undefined || (zone && zone.regionId !== npc.homeRegion && allocated.has(zone.regionId)))
                npc.homeRegion = zone ? zone.regionId : npc.homeRegion ?? RegionId.CountryRoadside;
            this.count(npc.homeRegion, this.activityOf(npc), 1);
        }
    },
    count(regionId, activity, n) {
        const key = `${regionId}|${activity}`;
        this.regionCount.set(regionId, (this.regionCount.get(regionId) ?? 0) + n);
        this.activityCount.set(key, (this.activityCount.get(key) ?? 0) + n);
    },
    // ------------------------------------------------------------------ balance
    balance(manager) {
        const budget = this.budget, f = manager.nav.focus, people = this.budgeted();
        if (!budget)
            return;
        const distance = (n) => Math.hypot(n.position.x - f.x, n.position.z - f.z);
        const hidden = (n) => !manager._inView(n.position.x, n.position.z);
        const leave = (n) => { people.splice(people.indexOf(n), 1); this.count(n.homeRegion ?? RegionId.CountryRoadside, this.activityOf(n), -1); manager.park(n); };
        // The cap is a hard limit (it moves with the graphics preset and the automatic quality): out of sight first, then the farthest.
        while (people.length > this.maxActive) {
            const pool = people.filter((n) => this.canLeave(n)), choice = farthest(pool.filter(hidden), distance) ?? farthest(pool, distance) ?? farthest(people.filter((n) => !n.alive && !n.rag && !n.persist), distance);
            if (!choice)
                break;
            leave(choice);
        }
        let quota = this.coldFor > 0 ? 12 : 3;
        for (const n of people.slice())
            if (quota > 0 && distance(n) > PEDESTRIAN_RADIUS_M && this.canLeave(n, true) && hidden(n)) {
                leave(n);
                quota--;
            }
        this.retireFlanelinhas(manager, distance, hidden);
        const surplus = (n) => {
            const region = budget.regions.find((r) => r.regionId === n.homeRegion), have = this.regionCount.get(n.homeRegion ?? RegionId.CountryRoadside) ?? 0, want = region ? region.allocated : 0;
            return have > want + Math.max(2, want * 0.15);
        };
        const over = people.length - budget.total;
        if (over > 0 || people.some(surplus)) {
            const gone = farthest(people.filter((n) => (over > 0 || surplus(n)) && this.canLeave(n) && hidden(n)), (n) => distance(n) + (surplus(n) ? 1000 : 0));
            if (gone)
                leave(gone);
        }
        const missing = budget.total - people.length;
        if (missing <= 0)
            return;
        const batch = Math.min(missing, this.coldFor > 0 ? (Config.perf.halfFar ? 3 : this.COLD_BATCH) : 1);
        for (let k = 0, left = batch; k < batch && left > 0; k++)
            left -= this.arrive(manager, false) || 1;
    },
    canLeave(npc, beyond = false) {
        if (!npc.alive || npc.rag || npc._rage || npc.beggar || npc.mugger || npc.thief || npc.witness || npc.downed || npc.ko || npc.surrendered)
            return false;
        if (this.manager && this.manager.focus === npc)
            return false;
        return this.CALM.test(npc.fsm.name) || (beyond && npc.fsm.name === 'FLEE');
    },
    // Off duty and out of sight: the vest goes back to the pool (it is out of the budget, so nobody else would take it away).
    retireFlanelinhas(manager, distance, hidden) {
        const idle = manager.npcs.find((n) => !!n.pool && !!n.actor._flanelinha && !n.flanelinha && this.canLeave(n) && (distance(n) > PEDESTRIAN_RADIUS_M || n.fsm.name === 'WANDER') && hidden(n));
        if (idle)
            manager.park(idle);
    },
    // One arrival (a group counts as its size). Returns how many people came; 0 = no region lacks people or no slot was free and hidden.
    arrive(manager, anywhere) {
        const budget = this.budget;
        if (!budget || this.activeCount >= Math.min(budget.total, this.maxActive))
            return 0;
        const lacking = budget.regions.map((r) => ({ id: r.regionId, want: r.allocated, missing: r.allocated - (this.regionCount.get(r.regionId) ?? 0) })).filter((r) => r.missing > 0).sort((a, b) => b.missing / b.want - a.missing / a.want || a.id - b.id);
        const room = Math.min(budget.total, this.maxActive) - this.activeCount;
        for (const region of lacking) {
            const mix = this.mixOf(region.id, this.hour(), this.raining), names = Object.keys(mix), sum = names.reduce((s, a) => s + (mix[a] ?? 0), 0);
            const need = (a) => (mix[a] ?? 0) / sum * region.want - (this.activityCount.get(`${region.id}|${a}`) ?? 0);
            const order = names.filter((a) => (mix[a] ?? 0) > 0).map((a) => ({ a, n: need(a) + Math.random() * 0.6 })).sort((p, q) => q.n - p.n);
            for (const { a } of order) {
                if (a === 'social' && Math.min(room, region.missing + 1) < 2)
                    continue;
                const slot = this.pickSlot(manager, region.id, a, anywhere);
                if (slot)
                    return this.place(manager, slot, a, a === 'social' ? Math.min(slot.capacity, room, 2 + Math.floor(Math.random() * 3)) : 1);
            }
        }
        return 0;
    },
    pickSlot(manager, regionId, activity, anywhere) {
        const kind = this.SLOT_OF[activity], list = this.slotsByRegion.get(regionId)?.get(kind);
        if (!list || !list.length)
            return null;
        const f = manager.nav.focus, wantNear = Math.random() < this.NEAR_SHARE, driving = this.motion.speed > 6;
        let seen = null;
        for (let k = 0; k < 28; k++) {
            const s = list[Math.floor(Math.random() * list.length)], dx = s.x - f.x, dz = s.z - f.z, d = Math.hypot(dx, dz);
            if (d < this.MIN_ARRIVAL_M || d > PEDESTRIAN_RADIUS_M - 4)
                continue;
            if (k < 16 && (driving ? d < this.NEAR_M || dx * this.motion.x + dz * this.motion.z < 0 : (d < this.NEAR_M) !== wantNear))
                continue;
            if (!SlotRegistry.isFree(s, activity === 'social' ? 2 : 1) || (activity === 'jog' && !CityGrid.jogNear(s.x, s.z, 30)) || (activity === 'swim' && !CityGrid.shorePoints.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 60)))
                continue;
            if (this.nearestPerson(manager, s.x, s.z) < this.SEPARATION[kind])
                continue;
            if (anywhere || !manager._inView(s.x, s.z))
                return s;
            if (d > 30)
                seen = s;
        }
        return this.coldFor > 0 ? seen : null;
    },
    nearestPerson(manager, x, z) {
        let best = Infinity;
        for (const n of manager.npcs)
            best = Math.min(best, Math.hypot(n.position.x - x, n.position.z - z));
        return best;
    },
    // ------------------------------------------------------------------ arriving
    place(manager, slot, activity, size) {
        const nearest = this.nearestPerson(manager, slot.x, slot.z), group = [], archetype = Archetypes.pick(slot.regionId, this.hour(), Math.random());
        for (let i = 0; i < size; i++) {
            const npc = manager.recruit();
            if (!npc)
                break;
            const at = activity === 'social' ? GatheringState.standingPoint(slot, i, size) : slot;
            const role = activity === 'jog' || activity === 'sun' || activity === 'swim' ? activity : null;
            npc.homeRegion = slot.regionId;
            npc.visited = [slot.id];
            npc.assignedBeachSpot = role === 'sun' ? slot.beachSpot ?? null : null;
            npc.relocate(new BABYLON.Vector3(at.x, 0, at.z), role);
            this.dress(npc, activity === 'jog' ? 'runner' : role ? 'bather' : i > 0 && Math.random() < 0.5 ? Archetypes.pick(slot.regionId, this.hour(), Math.random()) : archetype);
            group.push(npc);
        }
        if (!group.length)
            return 0;
        const npc = group[0];
        if (activity === 'sit')
            npc.fsm.setState(new BenchState(npc, slot));
        else if (activity === 'social')
            this.gather(group, slot);
        else if (activity === 'view' || activity === 'serve' || activity === 'queue')
            npc.fsm.setState(new LingerState(npc, slot));
        else if (activity === 'transit' && slot.stop)
            npc.fsm.setState(new BusWaitState(npc, slot.stop));
        else if (activity === 'roof')
            npc.fsm.setState(new RoofState(npc, slot));
        for (const n of group)
            this.count(slot.regionId, activity, 1), n._fresh = 3;
        this.spawnCount += group.length;
        this.spawnLog.push({ kind: slot.kind, regionId: slot.regionId, x: slot.x, z: slot.z, nearest, forbidden: SlotRegistry.allowedZone(slot.x, slot.z) === null && slot.kind !== 'bench_slot', visible: manager._inView(slot.x, slot.z), arriving: this.coldFor > 0, distance: Math.hypot(slot.x - manager.nav.focus.x, slot.z - manager.nav.focus.z) });
        if (this.spawnLog.length > 400)
            this.spawnLog.shift();
        return group.length;
    },
    gather(group, slot) {
        if (group.length < 2) {
            group[0].toWander();
            return;
        }
        const life = randomBetween(35, 90);
        group.forEach((n, i) => n.fsm.setState(new GatheringState(n, group, slot, i, life + randomBetween(0, 4))));
        StreetIdle.stats.chat++;
    },
    // Body, colours and height, never the same as somebody within 16 m.
    dress(npc, archetype) {
        const manager = this.manager, neighbours = new Set();
        if (manager)
            for (const n of manager.npcs)
                if (n !== npc && n.outfitKey && Math.hypot(n.position.x - npc.position.x, n.position.z - npc.position.z) < 16)
                    neighbours.add(n.outfitKey);
        const outfit = Archetypes.dress(archetype, neighbours, (body) => (NpcArt.atlases[body] ? NpcData.nvar(body) : 0), Math.random);
        npc.archetype = archetype;
        npc.habit = Archetypes.ALL[archetype].habit;
        if (!outfit) {
            npc.setStyle(Archetypes.ALL[archetype].clothes);
            npc.outfitKey = null;
            return;
        }
        npc.wearBody(outfit.body, outfit.variant, outfit.bodyScale);
        npc.outfitKey = `${outfit.body}#${outfit.variant}`;
    },
    // ------------------------------------------------------------------ what next
    rested(npc) { npc.restAfter = performance.now() / 1000 + randomBetween(this.REST_COOLDOWN_S[0], this.REST_COOLDOWN_S[1]); },
    // The pedestrian reached `slot` or got tired of it. Resting is followed by walking; walking may lead to a rest nearby.
    finish(npc, slot) {
        if (slot)
            npc.visited = [...(npc.visited ?? []), slot.id].slice(-6);
        const now = performance.now() / 1000;
        if (!(npc.fsm.current instanceof CommuteState) || this.raining || this.isIsolated(npc) || now < (npc.restAfter ?? 0)) {
            npc.toWander();
            return;
        }
        if (npc.role && this.backToRole(npc))
            return;
        const regionId = npc.homeRegion ?? RegionId.CountryRoadside, mix = this.mixOf(regionId, this.hour(), false), want = this.budget?.regions.find((r) => r.regionId === regionId)?.allocated ?? 0;
        const names = Object.keys(mix).filter((a) => a !== 'commute' && a !== 'jog' && a !== 'sun' && a !== 'swim'), sum = Object.values(mix).reduce((s, w) => s + (w ?? 0), 0);
        const lacking = names.map((a) => ({ a, n: (mix[a] ?? 0) / sum * want - (this.activityCount.get(`${regionId}|${a}`) ?? 0) })).filter((q) => q.n > 0.3).sort((p, q) => q.n - p.n);
        for (const { a } of lacking)
            if (this.settle(npc, a, regionId)) {
                this.count(regionId, 'commute', -1);
                this.count(regionId, a, 1);
                return;
            }
        npc.toWander();
    },
    // Bathers and runners go back to the sand, the sea or the lane while the hour is right; after that they are passers-by.
    backToRole(npc) {
        const role = npc.role, mix = this.mixOf(npc.homeRegion ?? RegionId.CountryRoadside, this.hour(), false), p = npc.position;
        if (!role || !mix[role]) {
            npc.role = null;
            return false;
        }
        if (role === 'sun') {
            const spot = (this.slotsByRegion.get(RegionId.BeachSand)?.get('sand_towel_spot') ?? []).find((s) => SlotRegistry.isFree(s) && Math.hypot(s.x - p.x, s.z - p.z) < 40);
            if (!spot)
                return false;
            npc.assignedBeachSpot = spot.beachSpot ?? null;
        }
        npc.fsm.setState(npc._roleState());
        return true;
    },
    settle(npc, activity, regionId) {
        const p = npc.position, reach = activity === 'social' ? 14 : 40;
        const near = (this.slotsByRegion.get(regionId)?.get(this.SLOT_OF[activity]) ?? []).filter((s) => Math.hypot(s.x - p.x, s.z - p.z) < reach && SlotRegistry.isFree(s, activity === 'social' ? 2 : 1) && !(npc.visited ?? []).includes(s.id));
        const slot = near[Math.floor(Math.random() * near.length)];
        if (!slot)
            return false;
        if (activity === 'social') {
            const now = performance.now() / 1000;
            const mates = this.budgeted().filter((n) => n !== npc && n.fsm.current instanceof CommuteState && !n.crossing && !n.waiting && !n.beggar && now >= (n.restAfter ?? 0) && Math.hypot(n.position.x - p.x, n.position.z - p.z) < 12).slice(0, slot.capacity - 1);
            if (!mates.length)
                return false;
            this.gather([npc, ...mates], slot);
            return true;
        }
        if (activity === 'sit')
            npc.fsm.setState(new BenchState(npc, slot));
        else if (activity === 'transit' && slot.stop)
            npc.fsm.setState(new BusWaitState(npc, slot.stop));
        else if (activity === 'view' || activity === 'serve' || activity === 'queue')
            npc.fsm.setState(new LingerState(npc, slot));
        else
            return false;
        return true;
    },
    // Where to walk: a corner, a shop door or a bus stop 25–95 m away, preferably onwards and in the same region; never a recent place.
    destinationFor(npc) {
        const manager = this.manager, p = npc.position, visited = npc.visited ?? [];
        if (!manager || !this.nodes.length)
            return null;
        const f = manager.nav.focus, h = npc.heading;
        let best = null, bestScore = -Infinity;
        for (let k = 0; k < 18; k++) {
            const s = this.nodes[Math.floor(Math.random() * this.nodes.length)], dx = s.x - p.x, dz = s.z - p.z, d = Math.hypot(dx, dz);
            if (d < 12 || visited.includes(s.id) || s.occupiedBy.length || s.regionId === RegionId.BeachSand && npc.homeRegion !== RegionId.BeachSand)
                continue;
            const onwards = (dx * Math.sin(h) + dz * Math.cos(h)) / d;
            const score = (s.semantic === 'path' ? 0 : 30) + (s.regionId === npc.homeRegion ? 20 : 0) + onwards * 18 - (d < 25 ? 25 : d > 95 ? d - 95 : 0) - (Math.hypot(s.x - f.x, s.z - f.z) > PEDESTRIAN_RADIUS_M - 8 ? 60 : 0) + Math.random() * 15;
            if (score > bestScore) {
                bestScore = score;
                best = s;
            }
        }
        if (best)
            npc.visited = [...visited, best.id].slice(-6);
        return best;
    },
    // Rain began for this person: a free roof within 60 m, or (null) the umbrella right there.
    roofFor(npc) {
        const p = npc.position;
        let best = null, bestD = 60;
        for (const kinds of this.slotsByRegion.values())
            for (const s of kinds.get('shelter_slot') ?? []) {
                const d = Math.hypot(s.x - p.x, s.z - p.z);
                if (d < bestD && SlotRegistry.isFree(s)) {
                    bestD = d;
                    best = s;
                }
            }
        return best ? new RoofState(npc, best) : null;
    },
    // ------------------------------------------------------------------ telemetry
    telemetry() {
        const people = this.budgeted(), perRegion = {}, behaviors = {};
        for (const r of this.budget?.regions ?? [])
            if (r.allocated || this.regionCount.get(r.regionId))
                perRegion[r.regionId] = {
                    name: RegionRegistry.get(r.regionId).name, active: people.filter((n) => n.homeRegion === r.regionId).length, allocated: r.allocated,
                    presence: +(this.presence.get(r.regionId) ?? 0).toFixed(2), slots: this.localCapacity(r.regionId),
                };
        for (const n of people) {
            const b = this.behaviorOf(n);
            behaviors[b] = (behaviors[b] ?? 0) + 1;
        }
        const benches = new Set(), seated = people.map((n) => n.fsm.current).filter((s) => s instanceof BenchState && s.phase === 'sit');
        let sharedBenches = 0;
        for (const s of seated)
            for (const seat of s.slot.seats ?? []) {
                if (benches.has(seat))
                    sharedBenches++;
                benches.add(seat);
            }
        const sorted = this.ticks.slice().sort((a, b) => a - b), share = (n) => people.length ? +(n / people.length).toFixed(2) : 0;
        const spawnGaps = this.spawnLog.filter((s) => s.kind !== 'queue_spot' && s.kind !== 'transit_stop' && s.kind !== 'shelter_slot').map((s) => s.nearest);
        return {
            active: people.length, max: this.maxActive, target: this.budget?.total ?? 0, isolated: (this.manager?.npcs.length ?? 0) - people.length, parked: this.manager?.parked.length ?? 0, scale: this.graphicsScale,
            perRegion, behaviors, walkingShare: share(behaviors.WALK_COMMUTE ?? 0), restingShare: share((behaviors.SIT_BENCH ?? 0) + (behaviors.IDLE_SOCIAL ?? 0)),
            minSeparation: spawnGaps.length ? +Math.min(...spawnGaps).toFixed(2) : Infinity, sharedBenches,
            onForbiddenGround: people.filter((n) => RegionMap.classify(n.position.x, n.position.z)?.weatherExposure === 'restricted').length,
            spawns: this.spawnCount, forbiddenSpawns: this.spawnLog.filter((s) => s.forbidden).length, visibleSpawns: this.spawnLog.filter((s) => s.visible).length,
            tickMs: { avg: +(sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length)).toFixed(3), p95: +(sorted[Math.floor(sorted.length * 0.95)] ?? 0).toFixed(3), max: +(sorted[sorted.length - 1] ?? 0).toFixed(3) },
            slots: SlotRegistry.stats, regionMapMs: Math.round(RegionMap.buildMs),
        };
    },
};
function farthest(list, key) {
    let best = null, bestKey = -Infinity;
    for (const item of list) {
        const k = key(item);
        if (k > bestKey) {
            bestKey = k;
            best = item;
        }
    }
    return best;
}
