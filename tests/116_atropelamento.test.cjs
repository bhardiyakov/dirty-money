// ATROPELAMENTO EM FAIXAS (vehicle/Collisions.js, Config.crash.hit — como no GTA IV, a reação é a da força do toque):
//   • a força = a velocidade relativa contra a face tocada (+ parte do raspão): de frente, devagar ESBARRA (cambaleia e segue em pé),
//     um pouco mais rápido DERRUBA (cai ali perto, quase sem subir, e levanta), rápido ARREMESSA (voa);
//   • de raspão (o carro passando de lado), a mesma velocidade pesa bem menos: cambaleia para fora e para a frente;
//   • o jogador: esbarrão = cambaleio (Flinch.stagger + deriva), sem ragdoll; queda e arremesso = ragdoll;
//   • o pedestre: esbarrão = cambaleia, é levado uns palmos e continua vivo e em pé; dois esbarrões seguidos derrubam;
//   • carro parado não atropela quem corre contra ele.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'atropelamento',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            const C = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3));
            // o toque de um carro de verdade (o primeiro do trânsito) em `e`, montado no lugar: de frente (o para-choque nele) ou de lado
            // (a porta passando), a `sp` m/s; o carro aponta para +x
            window.__touch = (e, sp, face = 'front', run = null) => {
                const G = game.collisions, car = game.carDamage.allCars().find((k) => !k.controlled && !k.isBike), p = e.position;
                const hl = car.halfLen - 0.15, hw = car.halfW - 0.05, r = e === game.player ? Config.player.radius : 0.4;
                const c = face === 'front' ? { x: p.x - (hl + r - 0.05), z: p.z } : { x: p.x, z: p.z - (hw + r - 0.05) };
                const ctx = { car, c, v: new BABYLON.Vector3(sp, 0, 0), sp, fx: 1, fz: 0, rx: 0, rz: -1, hl, hw, reach2: 400, lv: 0 };
                if (run) { const L = G._local(ctx, e, r); return L ? { ...G._runOver(ctx, L, r, null) } : null; }
                if (e === game.player) G._player(ctx, e); else return G._victim(ctx, e, r, 'npc');
            };
        });
        await gameWait(page, 2, 400000);

        // ------------------------------------------------------------------ as faixas (de frente e de raspão), 200 toques cada
        const T = await page.evaluate(() => {
            const P = game.player, out = {};
            for (const face of ['front', 'side']) for (const sp of [1, 2.5, 4, 7, 12, 18]) {
                const n = [0, 0, 0, 0];
                for (let i = 0; i < 200; i++) n[__touch(P, sp, face, true).band]++;
                out[face + sp] = n;
            }
            const s = __touch(P, 8, 'side', true);
            out.sideDir = [s.dx, s.dz];
            return out;
        });
        const B = ['nada', 'esbarrão', 'queda', 'arremesso'], f = (n) => n.map((k, i) => k ? `${B[i]} ${k}` : '').filter(Boolean).join(' · ');
        for (const k of Object.keys(T)) if (k !== 'sideDir') c.note(`${k} m/s: ${f(T[k])}`);
        c.ok(T.front1[0] === 200, 'de frente a 1 m/s (encostou): nada — só o casco empurra');
        c.ok(T['front2.5'][1] === 200 && T.front4[1] === 200, `de frente a 9–14 km/h: só ESBARRA (2,5: ${f(T['front2.5'])}; 4: ${f(T.front4)})`);
        c.ok(T.front7[2] === 200, `de frente a 25 km/h: DERRUBA (${f(T.front7)})`);
        c.ok(T.front12[3] === 200 && T.front18[3] === 200, 'de frente a 43 km/h ou mais: ARREMESSA');
        c.ok(T.side4[0] + T.side4[1] === 200 && T.side7[1] === 200 && T.side12[2] + T.side12[1] === 200 && T.side18[3] < 10,
            `de raspão pesa menos: 25 km/h cambaleia, 43 km/h no máximo derruba, quase nunca arremessa a 65 km/h (12: ${f(T.side12)}; 18: ${f(T.side18)})`);
        c.ok(T.sideDir[1] > 0.2 && T.sideDir[0] > 0.3, `de raspão vai para fora e junto com o carro (${T.sideDir.map((v) => v.toFixed(2))})`);

        // ------------------------------------------------------------------ o jogador
        const pl = await page.evaluate(async () => {
            const P = game.player, wait = (ms) => new Promise((r) => setTimeout(r, ms));
            P.hp = P.maxHp; P._runCd = 0; P._balV = 0;
            const x0 = P.position.x, hp0 = P.hp;
            __touch(P, 3, 'front');
            const bump = { rag: !!P.rag, stg: !!P._stg, stgPose: !!P.actor._stg, dmg: hp0 - P.hp };
            const t0 = performance.now(); while (P._stg && performance.now() - t0 < 8000) await wait(50);
            bump.moved = P.position.x - x0; bump.ragAfter = !!P.rag;
            P.hp = P.maxHp; P._runCd = 0; P._balV = 0;
            __touch(P, 7, 'front');
            const fall = { rag: !!P.rag };
            let t1 = performance.now(); while (P.rag && performance.now() - t1 < 60000) await wait(100);
            fall.up = !P.rag && P.hp > 0;
            P.hp = P.maxHp; P._runCd = 0; P._balV = 0; P.invulnerable = true;
            __touch(P, 14, 'front');
            const thr = { rag: !!P.rag, x: P.position.x, z: P.position.z };
            t1 = performance.now(); while (P.rag && performance.now() - t1 < 60000) await wait(100);
            thr.d = Math.hypot(P.position.x - thr.x, P.position.z - thr.z);
            // carro PARADO: correr contra ele não atropela
            P._runCd = 0; P._balV = 0; P.velocity.set(-6, 0, 0);
            const car = game.carDamage.allCars().find((k) => !k.controlled && !k.isBike), p = P.position, hl = car.halfLen - 0.15;
            game.collisions._player({ car, c: { x: p.x - (hl + 0.3), z: p.z }, v: new BABYLON.Vector3(0, 0, 0), sp: 0, fx: 1, fz: 0, rx: 0, rz: -1, hl, hw: car.halfW - 0.05, reach2: 400, lv: 0 }, P);
            thr.parked = !P.rag && !P._stg;
            P.velocity.set(0, 0, 0);
            return { bump, fall, thr };
        });
        c.note(`jogador: ${JSON.stringify(pl)}`);
        c.ok(!pl.bump.rag && pl.bump.stg && !pl.bump.ragAfter && pl.bump.dmg < 5, `esbarrão a 11 km/h: cambaleia sem cair (dano ${pl.bump.dmg.toFixed(1)})`);
        c.ok(pl.bump.moved > 0.2 && pl.bump.moved < 1.6, `…e é levado para a frente do carro (${pl.bump.moved.toFixed(2)} m)`);
        c.ok(pl.fall.rag && pl.fall.up, 'a 25 km/h: cai (corpo físico) e levanta');
        c.ok(pl.thr.rag, `a 50 km/h: arremessado (${pl.thr.d.toFixed(1)} m; as distâncias pela física: 130_impactos)`);
        c.ok(pl.thr.parked, 'correndo contra um carro parado: nada (só o casco)');

        // ------------------------------------------------------------------ um pedestre
        const np = await page.evaluate(async () => {
            const P = game.player, wait = (ms) => new Promise((r) => setTimeout(r, ms));
            const N = game.npcManager.npcs.filter((n) => n.alive && !n.rag && n.index >= 0 && !n.free)
                .sort((a, b) => Math.hypot(a.position.x - P.position.x, a.position.z - P.position.z) - Math.hypot(b.position.x - P.position.x, b.position.z - P.position.z))[0];
            if (!N) return null;
            N.hp = 100; N._runUntil = 0; N._balV = 0;
            const x0 = N.position.x, z0 = N.position.z;
            const r1 = __touch(N, 3, 'front');
            const bump = { hit: r1, rag: !!N.rag, alive: N.alive, hp: N.hp, pose: !!N.actor._stg };
            await wait(900);
            bump.moved = Math.hypot(N.position.x - x0, N.position.z - z0); bump.ragAfter = !!N.rag;
            // o segundo esbarrão logo depois: derruba (o desequilíbrio somou)
            N._runUntil = 0;
            const sec = []; for (let i = 0; i < 6 && !N.rag; i++) { N._runUntil = 0; __touch(N, 4.6, 'front'); sec.push(!!N.rag); }
            const twice = !!N.rag;
            const t1 = performance.now(); while (N.rag && performance.now() - t1 < 60000) await wait(100);
            const up = N.alive && !N.rag;
            return { bump, twice, sec, up };
        });
        c.note(`pedestre: ${JSON.stringify(np)}`);
        if (!np) c.ok(false, 'sem pedestre perto');
        else {
            c.ok(np.bump.hit === false && !np.bump.rag && np.bump.alive && !np.bump.ragAfter && np.bump.pose, `pedestre esbarrado a 11 km/h: cambaleia, segue em pé (vida ${np.bump.hp.toFixed(0)})`);
            c.ok(np.bump.moved > 0.15, `…levado uns palmos (${np.bump.moved.toFixed(2)} m)`);
            c.ok(np.twice && np.sec.length <= 2, `esbarrões seguidos (17 km/h) derrubam: caiu no ${np.sec.length}º`);
            c.ok(np.up, 'a queda leve: levanta');
        }
        c.noErrors(errors, 'atropelamento');
        await close();
    },
};
