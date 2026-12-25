// SOM E DISTÂNCIA (Ambience.seaAt / _bed, AudioFX.dist / lift): o mar se ouve pela distância real até a linha d'água do MAR — cheio
// na areia, baixo a uma quadra, nada no interior —, a ALTURA de quem ouve conta (do avião não se ouve a rua: nem trânsito, nem
// burburinho, nem buzina) e as camadas caladas são DESLIGADAS (longe do mar não fica loop de mar rodando).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'som_distancia',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        await page.evaluate(() => { Tutorial.skip(); Weather.cur.set('clear', true, true); AudioFX.init(); game.dayNight.hour = 14; game.player.invulnerable = true; });
        for (let i = 0; i < 240; i++) { if (await page.evaluate(() => SoundBank.has('sea_surf') && SoundBank.has('sea_open') && SoundBank.has('crowd_street') && SoundBank.has('crowd_market'))) break; await page.waitForTimeout(500); }

        // ------------------------------------------------------------------ o campo do mar
        const pts = await page.evaluate(() => {
            const M = WorldMap, W = Config.world, cell = W.cell, want = { beach: [2, 8], block: [55, 75], inland: [350, 2000] }, out = {};
            for (let k = 0; k < M.nx * M.nz && Object.keys(out).length < 3; k += 7) {
                if (!M.land[k]) continue;
                const d = M._dSea[k] * cell, i = k % M.nx, j = (k / M.nx) | 0, x = W.minX + (i + 0.5) * cell, z = W.minZ + (j + 0.5) * cell;
                for (const [n, [a, b]] of Object.entries(want)) if (!out[n] && d >= a && d <= b && M.lakeDist(x, z) > 150) out[n] = { x, z, d };
            }
            const r = {};
            for (const [n, p] of Object.entries(out)) r[n] = Object.assign(p, { s0: Ambience.seaAt(p.x, p.z, 0), s300: Ambience.seaAt(p.x, p.z, 300) });
            return r;
        });
        const B = pts.beach, K = pts.block, I = pts.inland;
        c.ok(B && K && I, `pontos achados: areia ${B && B.d.toFixed(0)} m do mar, uma quadra ${K && K.d.toFixed(0)} m, interior ${I && I.d.toFixed(0)} m`);
        if (!(B && K && I)) { await close(); return; }
        c.ok(B.s0.surf > 0.95 && K.s0.surf > 0.05 && K.s0.surf < 0.7 && I.s0.surf === 0, `ondas pela distância: areia ${B.s0.surf.toFixed(2)} > uma quadra ${K.s0.surf.toFixed(2)} > interior ${I.s0.surf.toFixed(2)}`);
        c.ok(B.s300.surf === 0, `a 300 m de altura em cima da praia, a arrebentação não chega (${B.s300.surf.toFixed(3)})`);

        // ------------------------------------------------------------------ no lugar: na areia o loop toca; no interior ele é desligado
        const go = (p) => page.evaluate((p) => { game.player.teleport(new BABYLON.Vector3(p.x, 0, p.z)); game.camera.snapTo(game.player.position); }, p);
        const beds = () => page.evaluate(() => { const o = {}; for (const [k, b] of Object.entries(Ambience.BEDS)) o[k] = +b.n.gain.gain.value.toFixed(4); return o; });
        await go(B); await page.waitForTimeout(2500);
        const atB = await beds();
        c.ok((atB.sea_surf || 0) > 0.1, `na areia: ondas gravadas ${atB.sea_surf} (camadas: ${Object.keys(atB).join(', ')})`);
        await go(K); await page.waitForTimeout(2500);
        const atK = await beds();
        c.ok((atK.sea_surf || 0) > 0.005 && atK.sea_surf < atB.sea_surf * 0.7, `uma quadra para dentro: mais baixo ${atK.sea_surf} < ${atB.sea_surf}`);
        await go(I);
        let atI; for (let i = 0; i < 20; i++) { await gameWait(page, 1); atI = await beds(); if (i > 3 && atI.sea_surf == null && atI.sea_open == null) break; }      // (a silent layer stops after 6.4 s of the clock of the game)
        c.ok(atI.sea_surf == null && atI.sea_open == null && atI.waves == null, `no interior o mar não roda (camadas vivas: ${JSON.stringify(atI)})`);

        // ------------------------------------------------------------------ no ar: a rua some
        const city = await page.evaluate(() => {
            const bl = CityGrid.blocks.find((b) => ['downtown', 'commercial'].includes(b.biome) && b.slab[2] - b.slab[0] > 20);
            return bl ? { x: bl.slab[0] + 1, z: (bl.slab[1] + bl.slab[3]) / 2 } : null;
        });
        c.ok(!!city, 'quadra do centro achada');
        if (city) {
            await go(city); await page.waitForTimeout(2500);
            const gnd = await beds();
            const hear = await page.evaluate(() => { const L = AudioFX.listener; return { near: !!AudioFX._spatial(L.x + 20, L.z, 90, 0.3), lift: AudioFX.lift(150) }; });
            await page.evaluate(() => { const A = AudioFX; A.__sl = A.setListener; A.setListener = function (x, z) { A.__sl.call(A, x, z, 300); }; });
            let air; for (let i = 0; i < 40; i++) { await page.waitForTimeout(500); air = await beds(); if (i > 12 && air.traffic == null && air.crowd_street == null && air.crowd_market == null) break; }
            const aHear = await page.evaluate(() => { const L = AudioFX.listener, n0 = AudioFX.honkCount; return { h: L.h, near: !!AudioFX._spatial(L.x + 20, L.z, 90, 0.3), lift: AudioFX.lift(150), eng: EngineAudio.ambient.length }; });
            await page.evaluate(() => { AudioFX.setListener = AudioFX.__sl; });
            c.ok((gnd.traffic || 0) > 0.02, `no chão do centro: trânsito ${gnd.traffic} (camadas: ${Object.keys(gnd).join(', ')}); buzina a 20 m se ouve (${hear.near})`);
            c.ok(hear.near && !aHear.near, `a ${aHear.h} m de altura uma buzina na rua não chega (${aHear.near})`);
            c.ok(air.traffic == null && air.crowd == null && air.crowd_street == null && air.crowd_market == null, `no avião: trânsito e burburinho desligados (camadas vivas: ${JSON.stringify(air)})`);
            c.ok(aHear.eng === 0, `no avião nenhum motor do trânsito tocando (${aHear.eng})`);
        }
        c.ok(errors.length === 0, `sem erros no console${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
        await close();
    },
};
