// TODO NPC É ALVO (combat/Ragdoll.js Casualty, npc/Bystanders.js, Combat, vehicle/Collisions):
//   • quem caiu da moto / desceu do carro (Casualty) leva tiro, apanha, é esbarrado ou atropelado e morre (homicídio — onKill);
//   • os NPCs de cenário (StreetLife, baile, alvos de trabalho, devedor, mototáxis) entram nas listas de tiro, golpe e atropelamento:
//     no primeiro dano o ator some e no lugar dele nasce uma Casualty com o mesmo desenho, que leva o golpe;
//   • o piloto de moto do trânsito leva o tiro: cai da moto (Casualty) e a bala é dele;
//   • o piloto do mototáxi: o tiro o derruba da moto.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'todos_npcs',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            game.player.invulnerable = true;
            const C = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3));
            window.__inT = (ref) => game.combat._collectTargets().some((t) => t.ref === ref || t.ref.actor === ref);
            window.__inM = (ref) => game.combat._meleeTargets('player', []).some((t) => t === ref || t.actor === ref);
            // o toque de um carro de verdade em `e` (como no teste do atropelamento): de frente, a `sp` m/s
            window.__touch = (e, sp) => {
                const G = game.collisions, car = game.carDamage.allCars().find((k) => !k.controlled && !k.isBike), p = e.position;
                const hl = car.halfLen - 0.15, hw = car.halfW - 0.05;
                const ctx = { car, c: { x: p.x - (hl + 0.35), z: p.z }, v: new BABYLON.Vector3(sp, 0, 0), sp, fx: 1, fz: 0, rx: 0, rz: -1, hl, hw, reach2: 400, lv: 0 };
                return G._victim(ctx, e, 0.4, 'npc');
            };
        });
        await gameWait(page, 2, 400000);
        await page.evaluate(() => {
            window.__kills = [];
            const ev = game.npcCtx.events, ok = ev.onKill;
            ev.onKill = (n, s, k) => { __kills.push(n.id); return ok.call(ev, n, s, k); };
        });
        const wait = (ms) => page.waitForTimeout(ms);

        // ------------------------------------------------------------------ Casualty: tiro, esbarrão, atropelamento, morte
        const cas = await page.evaluate(() => {
            const P = game.player.position, mk = (dx) => { const k = new Casualty(game, { x: P.x + dx, z: P.z + 4 }, { walkOut: true, threat: { x: P.x, z: P.z } }); game.casualties.push(k); return k; };
            const a = mk(2), b = mk(-2), d = mk(5);
            const r = { inT: __inT(a), inM: __inM(a) };
            a.takeDamage(20, P, 'player', { dx: 0, dz: 1, power: 0 });
            r.hit = { alive: a.alive, hp: a.hp, st: a.state };
            a.takeDamage(500, P, 'player', { dx: 0, dz: 1, power: 4 });
            r.kill = { alive: a.alive };
            const hp0 = b.hp, x0 = b.pos.x; __touch(b, 3);
            r.bump = { st: b.state, rag: !!b.rag, dmg: hp0 - b.hp, alive: b.alive };
            __touch(d, 14);
            r.run = { rag: !!d.rag };
            window.__cas = [a, b, d];
            return r;
        });
        await page.waitForFunction(() => __cas[0].state === 'dead', null, { timeout: 120000 }).catch(() => {});
        const cas2 = await page.evaluate(() => ({ dead: __cas[0].dead || __cas[0].state === 'dead', kill: __kills.includes(__cas[0].id), targetDead: __inT(__cas[0]), st: __cas[0].state + '/' + (__cas[0]._rag && __cas[0]._rag.phase) + ' k' + __kills.length + ' in' + game.casualties.includes(__cas[0]) }));
        c.ok(cas.inT && cas.inM, 'quem caiu da moto/desceu do carro está nas listas de tiro e de golpe');
        c.ok(cas.hit.alive && cas.hit.hp === 80, `um tiro de raspão: ferido e vivo (hp ${cas.hit.hp}, ${cas.hit.st})`);
        c.ok(!cas.kill.alive && cas2.kill, `tiro letal: morre e conta como homicídio do jogador (onKill: ${cas2.kill}, ${cas2.st})`);
        c.ok(!cas2.targetDead, 'o morto sai da lista de alvos');
        c.ok(!cas.bump.rag && cas.bump.alive && cas.bump.dmg > 0, `esbarrão a 11 km/h: cambaleia, fica em pé (−${cas.bump.dmg.toFixed(1)} de vida)`);
        c.ok(cas.run.rag, 'atropelado a 50 km/h: voa (ragdoll)');

        // ------------------------------------------------------------------ NPC de cenário (StreetLife): vira Casualty no primeiro dano
        const by = await page.evaluate(() => {
            const P = game.player.position, a = StreetLife._actor(game, 'civil_senhor', P.x + 3, P.z - 3, 0), r = { inT: __inT(a), inM: __inM(a) };
            const B = Bystanders.live().find((b) => b.actor === a);
            B.takeDamage(25, P, 'player', { dx: 1, dz: 0, power: 0 });
            const k = a._taken;
            r.took = !!k; r.hidden = !a.mesh.isEnabled(); r.cas = !!k && game.casualties.includes(k); r.hp = k && k.hp; r.st = k && k.state;
            r.same = !!k && k.actor.sheet === a.sheet;
            r.gone = !Bystanders.live().includes(B);
            a.setVisible(true); r.stillHidden = !a.mesh.isEnabled();         // (o dono não o mostra de novo)
            // um segundo, atropelado
            const a2 = StreetLife._actor(game, 'civil_vovo', P.x - 3, P.z - 3, 0), B2 = Bystanders.live().find((b) => b.actor === a2);
            __touch(B2, 14);
            r.run = !!a2._taken && !!a2._taken.rag;
            a2._taken.takeDamage(500, P, 'player', { dx: 1, dz: 0, power: 3 });
            window.__by = a2._taken;
            a.dispose(); a2.dispose();
            return r;
        });
        await page.waitForFunction(() => __by.state === 'dead', null, { timeout: 120000 }).catch(() => {});
        const by2 = await page.evaluate(() => ({ kill: __kills.includes(__by.id), st: __by.state }));
        c.ok(by.inT && by.inM, 'o NPC de cenário (StreetLife) está nas listas de tiro e de golpe');
        c.ok(by.took && by.hidden && by.cas && by.same, 'no primeiro tiro: o ator some e no lugar dele fica uma Casualty com o mesmo desenho');
        c.ok(by.hp === 75, `a Casualty levou o dano daquele tiro (hp ${by.hp}, ${by.st})`);
        c.ok(by.gone && by.stillHidden, 'o ator tomado sai da lista e não volta a aparecer');
        c.ok(by.run && by2.kill, `atropelado, voa (${by.run}); morto, é homicídio do jogador (${by2.kill}, ${by2.st})`);

        // ------------------------------------------------------------------ o piloto de moto do trânsito leva o tiro
        let bike = null;
        for (let i = 0; i < 30 && !bike; i++) {
            bike = await page.evaluate(() => {
                const b = game.carDamage.allCars().find((k) => k.isBike && k.riderVariant != null && !k.controlled && !k.wrecked);
                if (!b) return null;
                const n = game.casualties.length, rc = game.combat._riderShot(b, { dirx: 1, dirz: 0 }, 1.2);
                const low = game.combat._riderShot(b, { dirx: 1, dirz: 0 }, 0.3);
                return { rc: !!rc, isNew: game.casualties.length === n + 1 && game.casualties[n] === rc, off: b.riderVariant == null, low: !low };
            });
            if (!bike) await wait(1000);
        }
        if (bike) c.ok(bike.rc && bike.isNew && bike.off, 'tiro no piloto da moto: ele cai (Casualty) e a bala é dele; a moto fica sem piloto');
        else c.note('nenhuma moto com piloto no trânsito por perto — pulado');

        // ------------------------------------------------------------------ mototáxi: o piloto é alvo e cai com o tiro
        const mt = await page.evaluate(async () => {
            const M = game.motoTaxis, b = Standing._bounds(), x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2;
            game.player.teleport(new BABYLON.Vector3(x, 0, z));
            const t0 = performance.now(); while (!FavelaPlan.built && performance.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 200));
            const m = M._spawn({ x, z });
            if (!m) return null;
            const B = Bystanders.live().find((q) => q.actor === m.actor), n = game.casualties.length;
            const r = { reg: !!B, inT: __inT(m.actor) };
            B.takeDamage(30, { x: m.x - 3, z: m.z }, 'player', { dx: 1, dz: 0, power: 3 });
            const k = game.casualties.length > n ? game.casualties[game.casualties.length - 1] : null;
            r.down = !!m.down; r.cas = !!k; r.hp = k && k.hp; r.noRemount = k && !k.remount; r.targetNow = __inT(m.actor);
            return r;
        });
        if (mt) {
            c.ok(mt.reg && mt.inT, 'o piloto do mototáxi está na lista de alvos');
            c.ok(mt.down && mt.cas && mt.hp === 70 && mt.noRemount, `o tiro o derruba da moto (Casualty, hp ${mt.hp}) e ele foge — não volta para a moto`);
            c.ok(!mt.targetNow, 'a moto caída não é mais alvo (o alvo agora é a Casualty)');
        } else c.note('nenhum beco para o mototáxi — pulado');

        c.eq(errors.length, 0, `sem erros no console (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
