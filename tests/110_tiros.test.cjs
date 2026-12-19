// Efeitos do tiro (world/SparkFx.js, combat/Combat.js, render/VfxManager.js flash, core/camera.js recoil):
//   • a faísca de impacto sai pelo MATERIAL: metal ~60% dos tiros, concreto ~30%, terra/grama/areia nunca (sorteio medido);
//   • o material: contêiner/bomba (mat), grade, portão e o que é fino são metal; prédio e muro, concreto; o chão pelo Footsteps;
//   • uma bala de verdade no asfalto e num prédio passa pelo SparkFx.hit (com o sorteio forçado: faísca ou só pó e lascas);
//   • fita do traçante e faísca viradas para a câmera (não deitadas no chão: a fita tem altura na tela);
//   • o clarão do cano acende uma luz da pirotecnia (VfxManager.flash) e o coice da câmera sobe e volta a zero.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'tiros',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
        await page.evaluate(() => { Tutorial.skip(); Interiors.autoEnter = () => {}; game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 15; game.dayNight.apply(); if (game.autoQuality) game.autoQuality.off = true; });
        await gameWait(page, 2);

        // 1) as chances: 4000 sorteios por material
        const P = await page.evaluate(() => {
            const n = 4000, out = {}, p = game.player.position;
            SparkFx.rng = Math.random;
            for (const m of ['metal', 'concrete', 'dirt', 'grass']) {
                let k = 0;
                for (let i = 0; i < n; i++) if (SparkFx.hit(game, m, p.x, -50, p.z, 0, 0, 1)) k++;
                out[m] = k / n;
            }
            return { out, cfg: SparkFx.SPARK_CHANCE };
        });
        c.ok(P.cfg.metal === 0.6 && P.cfg.concrete === 0.3, `chances configuradas: metal ${P.cfg.metal}, concreto ${P.cfg.concrete}`);
        c.ok(Math.abs(P.out.metal - 0.6) < 0.04, `metal faísca em ~60% dos tiros (${(P.out.metal * 100).toFixed(1)}%)`);
        c.ok(Math.abs(P.out.concrete - 0.3) < 0.04, `concreto faísca em ~30% dos tiros (${(P.out.concrete * 100).toFixed(1)}%)`);
        c.ok(P.out.dirt === 0 && P.out.grass === 0, `terra e grama nunca faíscam (${P.out.dirt}, ${P.out.grass})`);

        // 2) o material
        const M = await page.evaluate(() => {
            const om = (o) => SparkFx.obstacleMat(o);
            const big = CityGrid.obstacles.find((o) => o.h > 6 && o.x1 - o.x0 > 6 && !o.mat), cont = CityGrid.obstacles.find((o) => o.mat === 'metal');
            return {
                pole: om({ x0: 0, z0: 0, x1: 0.36, z1: 0.36, h: 5.2 }), fence: om({ x0: 0, z0: 0, x1: 5, z1: 0.3, h: 1.5, kind: 'fence' }),
                gate: om({ x0: 0, z0: 0, x1: 2.8, z1: 0.3, h: 1.8, kind: 'gate' }), wall: om({ x0: 0, z0: 0, x1: 5, z1: 0.5, h: 1.7, kind: 'wall' }),
                building: big ? om(big) : null, container: cont ? om(cont) : 'sem contêiner no mapa',
                road: SparkFx.groundMat(0, 0), interior: (() => { const a = Interiors.active; Interiors.active = true; const r = SparkFx.groundMat(0, 0); Interiors.active = a; return r; })(),
            };
        });
        c.ok(M.pole === 'metal' && M.fence === 'metal' && M.gate === 'metal', `poste, grade e portão são metal (${M.pole}, ${M.fence}, ${M.gate})`);
        c.ok(M.wall === 'concrete' && M.building === 'concrete', `muro e prédio são concreto (${M.wall}, ${M.building})`);
        c.ok(M.container === 'metal' || /sem/.test(M.container), `contêiner é metal (${M.container})`);
        c.ok(['concrete', 'grass', 'dirt', 'sand'].includes(M.road) && M.interior === 'concrete', `chão pelo Footsteps (${M.road}); dentro de interior, concreto`);

        // 3) balas de verdade: num prédio, com o sorteio em 0 (faísca) e em 0,99 (só pó e lascas)
        const B = await page.evaluate(async () => {
            const P0 = game.player.position;
            let o = null, od = 1e9;
            for (const q of CityGrid.obstacles) { if (q.h < 6 || q.mat || q.x1 - q.x0 < 4 || q.z1 - q.z0 < 4) continue; const d = Math.hypot((q.x0 + q.x1) / 2 - P0.x, (q.z0 + q.z1) / 2 - P0.z); if (d < od) { od = d; o = q; } }
            const cz = (o.z0 + o.z1) / 2, sx = o.x0 - 1.6, sz = cz;                   // atira de 1,6 m da face oeste (nada no meio)
            game.player.teleport(new BABYLON.Vector3(o.x1 + 25, 0, cz)); game.camera.snapTo(game.player.position);      // (o jogador fora da linha do tiro)
            const shoot = () => game.combat.fire({ x: sx, z: sz, angle: Math.PI / 2, owner: 'npc', ref: null, aim3: { x: o.x0 + 1, y: Combat.ground(o.x0 + 1, cz) + 1.3, z: cz } }, 'pistol');
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            const calls = []; const orig = SparkFx.hit.bind(SparkFx);
            SparkFx.hit = (g, m, ...a) => { const r = orig(g, m, ...a); calls.push([m, r]); return r; };
            const sp0 = SparkFx.sparks.next, ch0 = SparkFx.chunks.next;
            SparkFx.rng = () => 0; shoot();
            for (let i = 0; i < 60 && calls.length < 1; i++) await wait(100);
            const sp1 = SparkFx.sparks.next, ch1 = SparkFx.chunks.next;
            SparkFx.rng = () => 0.99; shoot();
            for (let i = 0; i < 60 && calls.length < 2; i++) await wait(100);
            const sp2 = SparkFx.sparks.next, ch2 = SparkFx.chunks.next;
            SparkFx.hit = orig; SparkFx.rng = Math.random;
            return { calls, sparks1: (sp1 - sp0 + 420) % 420, sparks2: (sp2 - sp1 + 420) % 420, chips: (ch2 - ch1 + 90) % 90, chips1: (ch1 - ch0 + 90) % 90 };
        });
        c.ok(B.calls.length >= 2 && B.calls[0][0] === 'concrete' && B.calls[0][1] === true, `bala no prédio: concreto, faiscou com o sorteio em 0 (${JSON.stringify(B.calls)})`);
        c.ok(B.sparks1 >= 3 && B.chips1 >= 2, `faíscas e lascas no 1º tiro (${B.sparks1} faíscas, ${B.chips1} lascas)`);
        c.ok(B.calls[1] && B.calls[1][1] === false && B.chips >= 2, `2º tiro (sorteio 0,99): sem faísca, só pó e ${B.chips} lascas (faíscas do cano: ${B.sparks2})`);

        // 4) viradas para a câmera, a luz do cano e o coice
        const V = await page.evaluate(async () => {
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            const p = game.player, P0 = p.position, cam = game.scene.activeCamera;
            // uma faísca horizontal na frente da câmera: a fita tem extensão VERTICAL (de frente), não fica deitada
            const S = SparkFx.sparks, i = S.next, fw = cam.getForwardRay(1).direction;
            S.emit(P0.x + fw.x * 5, 1.2, P0.z + fw.z * 5, -fw.z * 6, fw.x * 6, 0.5, 0.6, 0.08);
            SparkFx.update(1 / 60);
            const ys = [1, 4, 7, 10].map((k) => S.pos[i * 12 + k]), dy = Math.max(...ys) - Math.min(...ys);
            // o tiro do jogador: luz do clarão e coice
            game.inventory.give('ak47', 30); p.action = null; game.equipWeapon('ak47');
            const V = game.vfx, before = V.flashes.filter((f) => f.active).length;
            game.combat.fire({ x: P0.x, z: P0.z, angle: 0, owner: 'player', ref: p }, 'ak47');
            const lit = V.flashes.filter((f) => f.active).length - before;
            game.camera.recoil(0.2);
            const v0 = game.camera._rkv;
            let peak = 0;
            for (let k = 0; k < 20; k++) { await wait(50); peak = Math.min(peak, game.camera._rk); }
            await wait(1500);
            return { dy, lit, lights: V.lights.length, v0, peak, end: game.camera._rk };
        });
        c.ok(V.dy > 0.02, `faísca de frente para a câmera (altura da fita na tela: ${V.dy.toFixed(3)} m)`);
        c.ok(V.lights === 0 || V.lit === 1, `o clarão do cano acende uma luz da pirotecnia (${V.lit} de ${V.lights})`);
        c.ok(V.v0 < 0 && V.peak < -0.01 && Math.abs(V.end) < 1e-3, `coice: o cano sobe (${(V.peak * 57.3).toFixed(1)}°) e volta a zero (${V.end.toFixed(4)})`);

        c.noErrors(errors, 'tiros');
        await close();
    },
};
