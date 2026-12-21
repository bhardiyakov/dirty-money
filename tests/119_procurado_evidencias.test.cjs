// WANTED / EVIDENCE / POLICE AI (police/WantedSystem.js, EvidenceManager.js, PoliceAIController.js, FocusAbility.js):
//   • star states: HOLLOW (reported, nobody identified) → SOLID_WHITE (seen and recognized) → FLASHING_WHITE (sight lost) → RED;
//     6★ is map-wide (no search radius);
//   • a HOLLOW star: no shooting, no arrest; an officer who sees the player recognizes them only by the description or suspicious
//     behavior; a mismatched suspect in a chase needs a close, continuous look;
//   • evidence: changing outfit/vehicle out of sight invalidates the description; discarding the crime weapon cuts the link;
//     camera footage waits for review — shooting the camera first stops the alert;
//   • per-unit FSM (INVESTIGATE / CHASE / SEARCH / PATROL_ZONE), escalation by level, allies splitting up (−1★);
//   • the minimap gets no police positions; Focus outlines them through walls, with a cooldown.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'procurado_evidencias',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Interiors.autoEnter = () => {};
            Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            Weather.cur.set('clear', true, true);
            game.player.invulnerable = true;
        });
        await gameWait(page, 2, 120000);
        await page.evaluate(() => {
            const pm = game.policeManager, P = game.player.position, v0 = new BABYLON.Vector3();
            // one officer frozen in place; every other unit far away
            window.__cop = pm.officers.find((o) => o.alive && !o.guard);
            window.__isolate = () => {
                const o = window.__cop;
                o.fsm.setState({ name: 'TEST', update() {} });
                for (const u of pm.units) {
                    if (u === o) continue;
                    if (u.body && u.teleport) u.teleport(P.x + 600, P.z + 600, 0);
                    else if (u.nav) { const far = new BABYLON.Vector3(P.x + 600, 0, P.z + 600); u.transform.position.copyFrom(far); if (u.index >= 0) u.nav.crowd.agentTeleport(u.index, far); }
                    if (u.mind) { u.mind.sees = false; u.mind.t = -1e9; }
                }
                if (pm.heli) pm.removeHeli();
            };
            window.__put = (dist) => {
                const o = window.__cop;
                for (let k = 0; k < 16; k++) {
                    const a = k * Math.PI / 8, x = P.x + Math.sin(a) * dist, z = P.z + Math.cos(a) * dist;
                    if (!MapGeo.hasLineOfSight(P.x, P.z, x, z)) continue;
                    o.transform.position.set(x, 0, z); o.nav.crowd.agentTeleport(o.index, new BABYLON.Vector3(x, 0, z));
                    o.heading = Math.atan2(P.x - x, P.z - z);
                    return true;
                }
                return false;
            };
            // out of sight range (and not inside a favela, where the police lose the trail by design)
            window.__hide = () => {
                const o = window.__cop;
                for (let k = 0; k < 16; k++) {
                    const a = k * Math.PI / 8, x = P.x + Math.sin(a) * 120, z = P.z + Math.cos(a) * 120;
                    if (Standing.policeBanned(x, z)) continue;
                    o.transform.position.set(x, 0, z); o.nav.crowd.agentTeleport(o.index, new BABYLON.Vector3(x, 0, z));
                    return true;
                }
                return false;
            };
            window.__away = () => { const o = window.__cop, far = new BABYLON.Vector3(P.x + 300, 0, P.z + 300); o.transform.position.copyFrom(far); o.nav.crowd.agentTeleport(o.index, far); };
            // one synchronous police + wanted tick (the real loop does not run inside one evaluate)
            window.__tick = (dt, n = 1) => {
                for (let i = 0; i < n; i++) {
                    const h = window.__cop.heading;
                    pm.update(dt, P, v0, game.wanted.level);
                    window.__cop.heading = h;
                    game.wanted.update(dt, pm.suspectSeen, false, 1);
                }
                return game.wanted.state;
            };
            window.__reset = () => {
                game.wanted.bust(); game.evidence.clear(); Traces.desc = null; Traces.pend = []; Traces.search = null;
                pm.weaponsFreeUntil = -1; game.player.weapon = 'none';
                if (Traces.masked()) Outfit.wear(Traces.masked());
                window.__isolate();
            };
        });

        // ------------------------------------------------------------------ the state machine on its own
        const pure = await page.evaluate(() => {
            const w = new WantedSystem(), S = WantedSystem.STATE, out = {};
            out.max = Config.wanted.maxLevel;
            w.report(); out.hollow = w.state;
            w.update(0.1, false); out.hollowNeed = w.need;
            w.identify(); w.ensureLevel(3); w.update(0.1, true); out.solid = w.state;      // (3★: lasts longer than the flash window)
            w.update(1, false); out.flash = w.state;
            w.update(Config.wanted.display.flashFor, false); out.red = w.state;
            w.ensureLevel(6); w.update(0.1, false, false, 1.8); out.mapWide = w.mapWide; out.rate6 = w.rate;
            w.dropStar(); out.dropped = w.level;
            out.reportBusy = w.report();                         // (an active chase is not downgraded to HOLLOW)
            out.S = S;
            return out;
        });
        c.ok(pure.max === 6, `maximum level is 6 (${pure.max})`);
        c.ok(pure.hollow === 'HOLLOW' && pure.hollowNeed >= 45, `report: HOLLOW star, lasts ${pure.hollowNeed}s unseen`);
        c.ok(pure.solid === 'SOLID_WHITE' && pure.flash === 'FLASHING_WHITE' && pure.red === 'RED', `identified and seen: SOLID_WHITE → lost: FLASHING_WHITE → later: RED (${pure.solid}, ${pure.flash}, ${pure.red})`);
        c.ok(pure.mapWide && pure.rate6 === 1, '6★: map-wide alert, no faster escape "outside the zone"');
        c.ok(pure.dropped === 5 && pure.reportBusy === false, `dropStar: −1★ (${pure.dropped}); a report does not touch an active chase`);

        // ------------------------------------------------------------------ HOLLOW: investigation, identification
        const hol = await page.evaluate(() => {
            const pm = game.policeManager, o = window.__cop, out = {};
            window.__reset();
            game.wanted.report('test');
            out.st = game.wanted.state; out.heat = game.heat.state; out.free = pm.weaponsFree;
            window.__put(8);
            out.noProfile = window.__tick(0.1, 15); out.spotted = !!o.mind.spotted; out.ai = o.aiState;
            game.player.weapon = 'pistol';                                                  // suspicious: a gun in hand
            out.gun = window.__tick(0.1, 2); out.gunAi = o.aiState;
            game.player.weapon = 'none';
            window.__reset();
            game.evidence.onCrime(CrimeExposure.CAMERA);                                     // footage: outfit and face on file
            out.profile = Object.assign({}, game.evidence.playerProfile);
            game.wanted.report('test');
            window.__put(8);
            out.match = window.__tick(0.1, 3); out.matchHeat = game.heat.state; out.matchAi = o.aiState;
            return out;
        });
        c.ok(hol.st === 'HOLLOW' && hol.heat !== 'WANTED' && !hol.free, `reported: HOLLOW, no chase in the record machine (${hol.heat}), weapons not free`);
        c.ok(hol.noProfile === 'HOLLOW' && hol.spotted && hol.ai === 'INVESTIGATE', `seen with no description and nothing suspicious: still HOLLOW, the officer only investigates (${hol.ai})`);
        c.ok(hol.gun === 'SOLID_WHITE' && hol.gunAi === 'CHASE', `a gun in hand in front of him: identified, chase (${hol.gun}, ${hol.gunAi})`);
        c.ok(hol.profile.outfitId && hol.profile.isIdentifiedByFace, `camera evidence: outfit and face on file (${JSON.stringify(hol.profile)})`);
        c.ok(hol.match === 'SOLID_WHITE' && hol.matchHeat === 'WANTED' && hol.matchAi === 'CHASE', `matching the description: recognized → SOLID_WHITE, record machine WANTED (${hol.match}, ${hol.matchHeat})`);

        // ------------------------------------------------------------------ chase: lost, search, heat zone, reacquire a changed suspect
        const ch = await page.evaluate(() => {
            const o = window.__cop, out = {};
            window.__reset();
            game.evidence.onCrime(CrimeExposure.POLICE);
            game.wanted.ensureLevel(3, 'test');
            window.__put(10); out.seen = window.__tick(0.1, 2);
            window.__hide(); out.flash = window.__tick(0.5, 2); out.flashAi = o.aiState;
            out.red = window.__tick(0.5, 14); out.redAi = o.aiState;
            // the description no longer matches (another outfit on file, face unknown)
            game.evidence.playerProfile.isIdentifiedByFace = false; game.evidence.playerProfile.outfitId = 'other';
            Traces.desc = { top: 'x|x', legs: 'y|y', head: 'z|z', until: Traces.now() + 48 };
            window.__put(26); out.far = window.__tick(0.1, 40);
            window.__put(10); out.first = window.__tick(0.1, 1); out.firstAi = o.aiState;
            out.late = window.__tick(0.1, 30);
            return out;
        });
        c.ok(ch.seen === 'SOLID_WHITE', `3★ chase, seen: SOLID_WHITE (${ch.seen})`);
        c.ok(ch.flash === 'FLASHING_WHITE' && ch.flashAi === 'SEARCH', `sight lost: FLASHING_WHITE, the officer searches (${ch.flashAi})`);
        c.ok(ch.red === 'RED' && ch.redAi === 'PATROL_ZONE', `trail cold: RED, the officer patrols the heat zone (${ch.redAi})`);
        c.ok(ch.far !== 'SOLID_WHITE', `outfit changed, seen from 26 m for 4 s: not recognized (${ch.far})`);
        c.ok(ch.first !== 'SOLID_WHITE' && ch.firstAi === 'INVESTIGATE', `up close, first glance: no instant escalation (${ch.first}, ${ch.firstAi})`);
        c.ok(ch.late === 'SOLID_WHITE', `a close, continuous look (2.5 s): recognized (${ch.late})`);

        // ------------------------------------------------------------------ evidence API
        const ev = await page.evaluate(() => {
            const E = game.evidence, out = {};
            window.__reset(); window.__away(); window.__tick(0.1, 1);
            E.onCrime(CrimeExposure.WITNESS);
            E.playerProfile.vehicleId = 'car:1'; E.playerProfile.weaponId = 'pistol';
            out.outfit = E.changeOutfit('new/outfit/id');
            out.vehicle = E.switchVehicle('car:2'); out.vehicleKept = E.playerProfile.vehicleId;
            out.weapon = E.discardWeapon('pistol'); out.weaponAfter = E.playerProfile.weaponId;
            window.__put(8); window.__tick(0.1, 2);                                      // an officer watching (no stars)
            out.vehicleSeen = E.switchVehicle('car:3'); out.vehicleNow = E.playerProfile.vehicleId;
            return out;
        });
        c.ok(ev.outfit === 'invalidated', `changeOutfit out of sight: the description stops matching (${ev.outfit})`);
        c.ok(ev.vehicle === 'invalidated' && ev.vehicleKept === 'car:1', 'switchVehicle out of sight: the wanted vehicle is still the old one');
        c.ok(ev.weapon && ev.weaponAfter === null, 'discardWeapon: no link to the crime weapon');
        c.ok(ev.vehicleSeen === 'updated' && ev.vehicleNow === 'car:3', 'switching cars in front of an officer: the new one becomes the wanted vehicle');

        // ------------------------------------------------------------------ cameras
        await page.waitForFunction(() => game.evidence.cameraCount > 2, null, { timeout: 60000 }).catch(() => {});
        const cam = await page.evaluate(() => {
            const E = game.evidence, out = { n: E.cameraCount };
            if (out.n < 3) return out;
            window.__reset();
            E.queueFootage(0, 0, 0);
            out.pending = E.hasPendingFootage(0);
            out.destroy = E.destroyCamera(0);
            out.off = CrimeExposure.disabledCameras.has(0) && E.isCameraDestroyed(0);
            out.noCall = Traces.pend.length === 0;
            out.again = E.queueFootage(0, 0, 0);
            const p = E.cameraPosition(1);
            E.queueFootage(1, p.x, p.z);
            E.update(Config.wanted.evidence.cameraReview + 0.1);
            out.call = Traces.pend.length;
            Traces.update(0.016, game);
            out.after = game.wanted.state;
            return out;
        });
        if (c.ok(cam.n >= 3, `CCTV props on the facades (${cam.n})`)) {
            c.ok(cam.pending && cam.destroy === 'prevented' && cam.off && cam.noCall && cam.again === false, `camera shot during review: footage never sent, camera out (${cam.destroy})`);
            c.ok(cam.call === 1 && cam.after === 'HOLLOW', `footage reviewed: the alert goes out → HOLLOW star (${cam.after})`);
        }
        // a bullet through a camera destroys it
        const shot = await page.evaluate(() => {
            const E = game.evidence, Z = CrimeExposure._zones;
            window.__reset();
            for (let id = 2; id < E.cameraCount; id++) {
                if (E.isCameraDestroyed(id)) continue;
                const p = E.cameraPosition(id), fx = Z[id * 4 + 2], fz = Z[id * 4 + 3], sx = p.x + fx * 6, sz = p.z + fz * 6;
                if (!MapGeo.hasLineOfSight(sx, sz, p.x, p.z)) continue;
                game.player.teleport(new BABYLON.Vector3(sx, 0, sz));
                E._nearTick = 0;
                game.combat.fire({ x: sx, z: sz, angle: Math.atan2(p.x - sx, p.z - sz), owner: 'player', ref: game.player, spreadMul: 0, aim3: { x: p.x, y: p.y, z: p.z } }, 'pistol');      // (aimed at it)
                window.__shotCam = id;
                return { id };
            }
            return null;
        });
        if (shot) {
            await gameWait(page, 1.2, 60000);
            const hit = await page.evaluate(() => game.evidence.isCameraDestroyed(window.__shotCam));
            c.ok(hit, `a bullet through the camera (#${shot.id}) destroys it`);
        }

        // ------------------------------------------------------------------ escalation, companions
        const esc = await page.evaluate(() => {
            const ai = game.policeManager.ai, f = (n) => ai.forcesFor(n), out = {};
            out.f1 = f(1); out.f2 = f(2); out.f3 = f(3); out.f4 = f(4); out.f6 = f(6);
            window.__reset();
            game.wanted.ensureLevel(3, 'test');
            const P = game.player.position, mate = { position: new BABYLON.Vector3(P.x + 5, 0, P.z), alive: true };
            ai.addCompanion(mate); ai.update();
            mate.position.x += 90; ai.update(); out.split = game.wanted.level;
            ai.update(); out.once = game.wanted.level;
            ai.removeCompanion(mate);
            return out;
        });
        c.ok(!esc.f1.air && !esc.f2.air && esc.f1.foot && esc.f2.patrolCars > 0, '1–2★: cars and foot patrols, no air unit');
        c.ok(esc.f3.air && !esc.f3.tactical && !esc.f3.roadblocks, '3★: helicopter (no roadblocks or tactical teams yet)');
        c.ok(esc.f4.roadblocks > 0 && esc.f4.tactical > 0 && esc.f6.mapWide, '4★+: roadblocks and tactical units; 6★ map-wide');
        c.ok(esc.split === 2 && esc.once === 2, `allies split up: −1★ once (${esc.split}, ${esc.once})`);

        // ------------------------------------------------------------------ minimap and Focus
        const ui = await page.evaluate(async () => {
            const out = {}, mm = game.minimap, orig = mm.update.bind(mm);
            window.__reset();
            window.__put(10);
            game.wanted.ensureLevel(2, 'test');
            let blips = null;
            mm.update = (...a) => { blips = a[2]; return orig(...a); };
            await new Promise((r) => setTimeout(r, 4000));
            mm.update = orig;
            out.blips = blips ? blips.length : -1;
            out.police = blips ? blips.filter((b) => b.cone || ['#3a7bff', '#c9b8ff', '#7fe04a', '#ff5a4d'].includes(b.color)).length : -1;
            out.units = game.policeManager.units.length;
            window.__put(10);
            out.on = game.focus.activate();
            game.focus.update(0.05);
            const shown = game.focus._markers.filter((m) => m.mesh.isEnabled());
            out.shown = shown.length; out.group = shown[0] && shown[0].mesh.renderingGroupId;
            out.again = game.focus.activate();
            game.focus.update(Config.wanted.focus.duration + 0.1);
            out.hidden = game.focus._markers.every((m) => !m.mesh.isEnabled());
            game.wanted.ensureLevel(6, 'test');
            out.zone6 = game._pursuit(game.player.position);
            out.stars = game.ui.stars.length;
            window.__reset();
            return out;
        });
        c.ok(ui.blips >= 0 && ui.police === 0 && ui.units > 0, `minimap: no police positions (${ui.police} of ${ui.units} units)`);
        c.ok(ui.on && ui.shown >= 1 && ui.group === 3, `Focus: nearby police outlined through walls (${ui.shown}, group ${ui.group})`);
        c.ok(ui.again === false && ui.hidden, 'Focus: one use, then a cooldown; the outline ends with it');
        c.ok(ui.zone6 === null && ui.stars === 6, '6★: no search circle on the radar; the HUD has 6 stars');

        c.eq(errors.length, 0, `no console errors (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
