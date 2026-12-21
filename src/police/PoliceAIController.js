// ============================================================================
// PoliceAIController — what each police unit DECIDES to do, given what it knows (PoliceManager keeps perception, dispatch and the
// unit bodies; PoliceCar / PoliceOfficer keep the locomotion: patrol vs. chase).
//
// Per-unit FSM (unit.aiState), decided every frame from the unit's mind and the star state (WantedSystem):
//   IDLE         nothing to go on: ordinary patrol.
//   INVESTIGATE  a reported crime (HOLLOW star) or something heard: go to the spot and look around it — no shooting (the suspect is
//                unknown). A unit that spots the player without recognizing them walks up for a closer look.
//   CHASE        the unit sees the IDENTIFIED suspect: pursue (and shoot, with weapons free).
//   SEARCH       line of sight lost a moment ago (FLASHING_WHITE): the last known position first, then the probable escape routes
//                (points ahead along the heading the suspect had, snapped to the roads).
//   PATROL_ZONE  the trail went cold (RED): sweep random points of the heat zone. At 6★ (mapWide) every unit is on it, map-wide.
//
// Identification: perceive() turns "a unit sees someone" into "a unit sees the suspect" (EvidenceManager.identifySighting): only then
// does a unit note the position, chase and shoot. Escalation by level: forcesFor() (1–2★ cars and foot patrols, 3★ air unit,
// 4★+ roadblocks and tactical/armored teams). Companions: two allies in one chase who split up cost the police a star.
// ============================================================================

class PoliceAIController {
    static STATE = Object.freeze({
        IDLE: 'IDLE',
        INVESTIGATE: 'INVESTIGATE',
        CHASE: 'CHASE',
        SEARCH: 'SEARCH',
        PATROL_ZONE: 'PATROL_ZONE',
    });

    static LOOK_AROUND_RADIUS = 14;      // m around an investigated spot
    static ARRIVED = 9;                  // m: close enough to a waypoint
    static MAP_WIDE_RADIUS = 380;        // m of the alert zone at 6★ (around the last report)

    constructor(manager) {
        this.manager = manager;
        this.companions = [];            // { entity, together }
        this._splitUsed = false;         // one star per chase
        this._goal = { x: 0, z: 0, alert: false, state: PoliceAIController.STATE.IDLE };
        this._zone = { x: 0, z: 0, r: 0, age: 0 };
    }

    get game() { return this.manager.game; }

    // ------------------------------------------------------------------ escalation

    // The forces a wanted level unlocks (Config.wanted.levels holds the counts; the thresholds are the escalation rule).
    forcesFor(level) {
        const L = Config.wanted.levels[level] || null;
        if (!L) return { patrolCars: 0, foot: false, air: false, roadblocks: 0, tactical: 0, army: 0, mapWide: false };
        return {
            patrolCars: L.cars,
            foot: true,
            air: level >= 3 && !!L.heli,
            roadblocks: level >= 4 ? L.blocks : 0,
            tactical: level >= 4 ? L.swat : 0,
            army: level >= 4 ? L.army : 0,
            mapWide: !!L.mapWide,
        };
    }

    // ------------------------------------------------------------------ perception → identification

    // Called by PoliceManager after every unit looked. `seen`: someone sees the player; `nearest`: distance of the closest viewer.
    // Units that see an UNRECOGNIZED player keep `spotted` (they come closer) but not `sees` (no chase, no shot, no radio).
    perceive(dt, seen, nearest) {
        const evidence = this.game.evidence;
        const identified = evidence ? evidence.identifySighting(dt, seen, nearest) : seen;
        for (const unit of this.manager.units) {
            const mind = unit.mind;
            if (!mind) continue;
            mind.spotted = mind.sees && !identified;
            if (mind.spotted) { mind.sees = false; mind.near = true; }
        }
        return identified;
    }

    // ------------------------------------------------------------------ per-unit decision

    // The state and the goal of one unit this frame. `fresh`: the unit has a recent lead (m.x, m.z). Returns a reused object.
    decide(unit, mind, fresh, level) {
        const S = PoliceAIController.STATE, wanted = this.game.wanted, goal = this._goal, manager = this.manager;
        const L = Config.wanted.levels[level] || null;
        let state = S.IDLE, x = mind.x, z = mind.z;
        if (mind.sees && L) {
            state = S.CHASE;
        } else if (mind.spotted && L) {
            state = S.INVESTIGATE;
            x = manager.playerPos.x; z = manager.playerPos.z;
        } else if (fresh && (!L || wanted.hollow)) {
            state = S.INVESTIGATE;
            const p = this._lookAround(unit, mind);
            x = p.x; z = p.z;
        } else if (fresh && !unit.guard) {
            const zone = this._heatZone(L);
            const lost = manager.time - mind.t;
            if (wanted.state === WantedSystem.STATE.RED && zone) {
                state = S.PATROL_ZONE;
                const p = manager._searchPoint(unit, mind, zone);
                x = p.x; z = p.z;
            } else {
                state = S.SEARCH;
                if (zone && lost > 2.5) { const p = this._escapeRoute(unit, mind, zone); x = p.x; z = p.z; }
            }
        } else if (L && L.mapWide && !unit.guard) {
            state = S.PATROL_ZONE;
            const p = manager._searchPoint(unit, mind, this._heatZone(L));
            x = p.x; z = p.z;
        } else if (fresh) {
            state = S.SEARCH;                                        // (roadblock guards: hold the post, alert)
        }
        unit.aiState = state;
        goal.state = state;
        goal.x = x; goal.z = z;
        goal.alert = state !== S.IDLE;
        return goal;
    }

    // The heat zone the units sweep: the radio's search area; at 6★, a map-wide circle around the last known position.
    _heatZone(L) {
        const manager = this.manager, search = manager.search;
        if (!L || !L.mapWide) return search;
        const known = manager.known || search || manager.playerPos;
        const zone = this._zone;
        zone.x = known.x; zone.z = known.z; zone.r = PoliceAIController.MAP_WIDE_RADIUS; zone.age = search ? search.age : 0;
        return zone;
    }

    // At the reported spot: look around it (a new point every few seconds or on arrival).
    _lookAround(unit, mind) {
        const p = unit.position, time = this.manager.time;
        if (hypot(p.x - mind.x, p.z - mind.z) > PoliceAIController.LOOK_AROUND_RADIUS * 1.5) return mind;
        if (!mind.look || time > mind.lookT || hypot(p.x - mind.look.x, p.z - mind.look.z) < 3) {
            const a = Math.random() * Math.PI * 2, r = PoliceAIController.LOOK_AROUND_RADIUS * (0.3 + 0.7 * Math.random());
            mind.look = { x: mind.x + Math.sin(a) * r, z: mind.z + Math.cos(a) * r };
            mind.lookT = time + 5 + Math.random() * 4;
        }
        return mind.look;
    }

    // A probable escape route: ahead of where the suspect was last seen, along the heading they had (±35°), on a road.
    _escapeRoute(unit, mind, zone) {
        const manager = this.manager, time = manager.time, p = unit.position;
        const wp = mind.route;
        if (wp && time < mind.routeT && hypot(p.x - wp.x, p.z - wp.z) > PoliceAIController.ARRIVED) return wp;
        const known = manager.known || mind, speed = hypot(known.vx || 0, known.vz || 0);
        if (speed < 1.5) return manager._searchPoint(unit, mind, zone);
        const heading = Math.atan2(known.vx, known.vz) + (Math.random() - 0.5) * 1.2;
        const dist = zone.r * (0.35 + 0.55 * Math.random());
        let x = known.x + Math.sin(heading) * dist, z = known.z + Math.cos(heading) * dist;
        if (typeof RoadPlan !== 'undefined' && RoadPlan.nearestRoadPoint) {
            const road = RoadPlan.nearestRoadPoint(x, z, 40);
            if (road) { x = road.x; z = road.z; }
        }
        mind.route = { x, z };
        mind.routeT = time + 6 + Math.random() * 5;
        return mind.route;
    }

    // ------------------------------------------------------------------ companions

    // An ally on the run with the player (anything with a `position`; `alive === false` drops it).
    addCompanion(entity) {
        if (!entity || this.companions.some((c) => c.entity === entity)) return;
        this.companions.push({ entity, together: false });
    }

    removeCompanion(entity) {
        this.companions = this.companions.filter((c) => c.entity !== entity);
    }

    update() {
        const wanted = this.game.wanted;
        this.companions = this.companions.filter((c) => c.entity.alive !== false && c.entity.position);
        if (wanted.level <= 0) { this._splitUsed = false; for (const c of this.companions) c.together = false; return; }
        if (this._splitUsed || !this.companions.length) return;
        const C = Config.wanted.companions, pos = this.game._playerState().pos;
        for (const c of this.companions) {
            const d = hypot(c.entity.position.x - pos.x, c.entity.position.z - pos.z);
            if (d < C.together) c.together = true;
            else if (c.together && d > C.apart) { this.onCompanionsSeparated(c.entity); return; }
        }
    }

    // The two split up: the police cannot follow both — one star less (once per chase).
    onCompanionsSeparated(entity = null) {
        const wanted = this.game.wanted;
        if (this._splitUsed || wanted.level <= 0) return false;
        this._splitUsed = true;
        for (const c of this.companions) if (!entity || c.entity === entity) c.together = false;
        wanted.dropStar('split');
        this.game._flash('🔀 Vocês se separaram: a polícia não consegue seguir os dois (−1★)');
        return true;
    }
}
