// ============================================================================
// WantedSystem — wanted level (0..6★), the STAR STATE and EVASION. HeatStateMachine (police/HeatStateMachine.js) decides WHEN a crime
// is a flagrant (CrimeExposure, at the exact moment of the crime); this class only keeps the stars, their state and the escape timer.
//
// Raising the level:
//   - ensureLevel(n): at least n stars (a flagrant, a recognized face, a scripted alarm).
//   - bump(): +1★ only every `escalateEvery` s (a shootout escalates over time, not in 2 seconds).
//   - addStars(): immediate stars for the gravest acts.
//   - report(): a crime REPORTED (witness call, camera footage) with nobody identified yet: one HOLLOW star (EvidenceManager).
// Lowering it: dropStar() (allies splitting up — PoliceAIController), escape, arrest, death.
//
// Star states (Config.wanted.display):
//   HOLLOW          reported, no suspect: the police investigate the spot and do not attack (identify() turns it into a chase).
//   SOLID_WHITE     a unit sees the identified suspect right now.
//   FLASHING_WHITE  line of sight lost for less than `flashFor` s: units converge on the last known position.
//   RED             out of the immediate chase, still inside the heat zone (at 6★, `mapWide`, the whole map is the zone).
//
// Escaping: update(dt, seen, hold, rate) — every second WITHOUT a unit seeing the identified suspect counts (× rate: faster outside the
// heat zone). After the level's `lose` (Config.wanted.levels[n].lose; HOLLOW: display.hollowLose) the stars drop to 0 ('escape').
// Being seen resets the count; an officer right next to the player without seeing them (hold) only pauses it.
// `onChange(level, previous, reason)` tells the game (messages, reinforcements, HeatStateMachine); identify() reports reason 'identified'.
// ============================================================================

class WantedSystem {
    static STATE = Object.freeze({
        NONE: 'NONE',
        HOLLOW: 'HOLLOW',
        SOLID_WHITE: 'SOLID_WHITE',
        FLASHING_WHITE: 'FLASHING_WHITE',
        RED: 'RED',
    });

    constructor() {
        this.level = 0;
        this.lose = 0;           // consecutive seconds nobody saw the suspect (escape in progress)
        this.heatCd = 0;         // time until the next ★ for a common crime
        this.rate = 1;           // current escape pace (the HUD shows the time left at this pace)
        this.hold = false;       // police right next to the player: the count is paused
        this.hollow = false;     // reported crime, nobody identified yet (HOLLOW)
        this.sinceSeen = 0;      // s since a unit last saw the identified suspect
        this.state = WantedSystem.STATE.NONE;
        this.onChange = null;
    }

    // Current level config (null without ★).
    get cfg() { return Config.wanted.levels[this.level] || null; }

    // 6★: the whole map is the heat zone (no fixed search radius).
    get mapWide() { return !!(this.cfg && this.cfg.mapWide); }

    // Seconds unseen needed to escape at the current level (notoriety and skills change it; a HOLLOW star lasts as long as the inquiry).
    get need() {
        if (!this.cfg) return 0;
        const base = this.hollow ? Math.max(this.cfg.lose, Config.wanted.display.hollowLose) : this.cfg.lose;
        return base * (this.loseMul || 1);
    }

    // Escape progress (0..1) and seconds left at the current pace.
    get escape() { return this.cfg ? Math.min(1, this.lose / this.need) : 0; }
    get left() { return this.cfg ? Math.max(0, (this.need - this.lose) / Math.max(0.2, this.rate)) : 0; }

    _set(n, why) {
        n = Math.max(0, Math.min(Config.wanted.maxLevel, n));
        if (n === this.level) return;
        const prev = this.level;
        this.level = n;
        this.lose = 0;
        if (n === 0) { this.hollow = false; this.sinceSeen = 0; }
        if (n > prev) this.heatCd = Config.wanted.escalateEvery * (this.escalateMul || 1);      // allied police chief: stars rise slower
        this._refreshState(false);
        if (this.onChange) this.onChange(n, prev, why);
    }

    // +1★ respecting the interval between stars (assaults and repeated crimes).
    bump(why = 'crime') {
        this.hollow = false;
        if (this.level === 0) { this._set(1, why); return; }
        if (this.heatCd <= 0) this._set(this.level + 1, why);
    }

    // A reported crime with no suspect identified: one HOLLOW star (only from a clean slate — an active chase stays as it is).
    report(why = 'report') {
        if (this.level > 0) return false;
        this.hollow = true;
        this._set(1, why);
        return true;
    }

    // A unit confirmed who the suspect is: the HOLLOW star becomes an active chase.
    identify(why = 'identified') {
        if (!this.hollow || this.level <= 0) return;
        this.hollow = false;
        this.lose = 0;
        this.sinceSeen = 0;
        this._refreshState(true);
        if (this.onChange) this.onChange(this.level, this.level, why);
    }

    // -1★ (allies splitting up, evidence destroyed). Reaching 0 ends the chase like an escape.
    dropStar(why = 'drop') {
        if (this.level > 0) this._set(this.level - 1, why);
    }

    // seen: a unit (or the helicopter) sees the IDENTIFIED suspect now | hold: someone right next to the player | rate: escape pace.
    update(dt, seen, hold = false, rate = 1) {
        this.hold = !!hold && !seen;
        this.rate = this.mapWide ? 1 : rate;                  // (6★: there is no "outside the zone")
        if (this.heatCd > 0) this.heatCd -= dt;
        if (this.level <= 0) { this._refreshState(false); return; }
        this.sinceSeen = seen ? 0 : this.sinceSeen + dt;
        this._refreshState(seen);
        if (seen) { this.lose = 0; return; }
        if (this.hold) return;
        this.lose += dt * this.rate;
        if (this.lose >= this.need) this._set(0, 'escape');      // loseMul: notoriety (+) and escape skills (−)
    }

    _refreshState(seen) {
        const S = WantedSystem.STATE;
        if (this.level <= 0) this.state = S.NONE;
        else if (this.hollow) this.state = S.HOLLOW;
        else if (seen) this.state = S.SOLID_WHITE;
        else if (this.sinceSeen < Config.wanted.display.flashFor) this.state = S.FLASHING_WHITE;
        else this.state = S.RED;
    }

    // At least `n` stars (e.g. seen with a firearm in hand). The police saw it: not HOLLOW any more.
    ensureLevel(n, why = 'weapon') {
        const wasHollow = this.hollow;
        this.hollow = false;
        if (this.level < n) this._set(n, why);
        else if (wasHollow && this.onChange) this.onChange(this.level, this.level, why);
        this.lose = 0;
        this.sinceSeen = 0;
    }

    // Stars right away (gravest crime: killing an officer), without waiting to be seen or the interval.
    addStars(n, why = 'kill') {
        this.hollow = false;
        this._set(this.level + n, why);
        this.lose = 0;
        this.sinceSeen = 0;
    }

    bust() {
        this._set(0, 'bust');
    }
}
