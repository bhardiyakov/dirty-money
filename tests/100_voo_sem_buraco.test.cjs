// O MAPA INTEIRO SEMPRE, SEM BURACO (lod/FarProxy.js + map/TerrainBuilder.covers): voando baixo e alto sobre os morros, nenhum
// pedaço do mapa de longe some onde o chão de verdade ainda não foi montado (antes: 8 a 25 pedaços de 128 m de buraco por vez no voo,
// porque o longe sumia até ~700 m e o terreno carrega num raio de 150 a 230 m). E a sombra dos postes vem do poste simplificado
// (StreetFurniture.lampShadow: ~30 triângulos em vez de 134).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'voo_sem_buraco',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { width: 640, height: 360 });
        page.setDefaultTimeout(0);
        await page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply(); if (game.autoQuality) game.autoQuality.off = true; });
        await gameWait(page, 2, 400000);
        // sombra dos postes: só os fantasmas simplificados projetam
        const sh = await page.evaluate(() => {
            const sg = game.gameEngine.shadowGenerator, L = sg.getShadowMap().renderList || [];
            const full = L.filter((m) => /^lamps_/.test(m.name)).length, ghost = L.filter((m) => /^lampsSh_/.test(m.name));
            return { full, ghost: ghost.length, tris: ghost.length ? ghost[0].getTotalIndices() / 3 : 0, cam: ghost.length ? ghost[0].layerMask : 0 };
        });
        c.ok(sh.full === 0 && sh.ghost > 0 && sh.tris <= 40 && (sh.cam & 0x0FFFFFFF) === 0, `sombra dos postes pelo poste simplificado: ${sh.ghost} malhas de ${sh.tris} triângulos por poste, fora da câmera (o poste cheio fora da sombra: ${sh.full})`);
        await page.evaluate(() => {
            window.__board = () => {
                let p = window.__p;
                if (p && p.alive && game.chopper === p) return p;
                p = game.choppers.find((q) => q.isPlane && q.M.id === 'jato');
                p.home = { x: Airport.RUNWAY.x0 + 8, z: Airport.RUNWAY.z, heading: Math.PI / 2, model: 'jato' }; p.revive(); p.rented = true;
                game.player.teleport(new BABYLON.Vector3(p.position.x, 0, p.position.z + 4)); game.player.action = null; game._boardChopper(p);
                return (window.__p = p);
            };
            window.__gaps = () => {
                const T = game.gameEngine.world.terrain, P = AirLod.proxy;
                if (!P || !P.ready) return -1;
                let holes = 0;
                for (const ch of P.chunks) if (!ch.on && !T.covers(ch.x0, ch.z0, ch.x1, ch.z1)) holes++;
                return holes;
            };
        });
        let worst = 0, n = 0, act = 0;
        for (const alt of [200, 90]) for (const [x, z] of [[-1060, 710], [-1300, 400], [600, 900]]) {
            await page.evaluate(([x, z, alt]) => { const p = window.__board(); p.position.x = x; p.position.z = z; p.heading = 0.7; p.onGround = false; p.state = 'flying'; p.y = Relief.at(x, z) + alt; p.vy = 0; p.v = 60; window.__alt = alt; }, [x, z, alt]);
            for (let i = 0; i < 5; i++) {
                await page.evaluate(() => { const q = window.__p; q.y = Relief.at(q.position.x, q.position.z) + window.__alt; q.vy = 0; q.pitch = 0; q.v = 60; game.input.keys.w = true; });
                await gameWait(page, 0.5, 100000);
                const g = await page.evaluate(() => [window.__gaps(), AirLod.active]);
                if (g[0] >= 0) { n++; worst = Math.max(worst, g[0]); if (g[1]) act++; }
            }
        }
        c.ok(n >= 20 && act >= 10, `voo medido em ${n} momentos (${act} com o LOD do voo ligado)`);
        c.ok(worst === 0, `nenhum buraco: pedaço do mapa de longe escondido sem o chão de verdade montado (pior momento: ${worst})`);
        c.ok(errors.length === 0, `sem erros (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
