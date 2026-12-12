// OS POSTES E SEMÁFOROS EM GLB (art/PropGLB.js, world/SignalProps.js — assets/props/poste.glb e semaforo.glb): na cidade o poste
// de luz é o modelo novo (lampsG_*, uma malha por pedaço de 128 m com instâncias) e a luz da noite sai da luminária dele; na favela
// fica o poste de antes. Os semáforos são o modelo novo, juntados por pedaço (signalsG_*), e as lâmpadas acesas (vermelho, amarelo,
// verde e o bonequinho) ficam em cima das lentes da caixa do modelo. Derrubar um poste GLB tomba o modelo.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'postes_semaforos_glb',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { width: 640, height: 360 });
        page.setDefaultTimeout(0);
        await page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 22; game.dayNight.apply(); if (game.autoQuality) game.autoQuality.off = true; });
        await gameWait(page, 2, 400000);
        const r = await page.evaluate(() => {
            const W = game.gameEngine.world, S = W.street, L = S.lamps, sc = game.gameEngine.scene;
            const fav = L.filter((l) => { const b = CityGrid._blockAtPoint(l.x, l.z); return b && b.district === 'favela'; });
            const city = L.filter((l) => CityGrid.inCity(l.x, l.z) && !fav.includes(l));
            const lampsG = sc.meshes.filter((m) => /^lampsG_/.test(m.name));
            const inst = lampsG.reduce((a, m) => a + (m.thinInstanceCount || 0), 0);
            const sigG = sc.meshes.filter((m) => /^signalsG_/.test(m.name));
            const vy = StreetFurniture.LENS_Y, pedY = StreetFurniture.pedY('p');
            return {
                on: PropGLB.on, has: PropGLB.has('poste') && PropGLB.has('semaforo'),
                city: city.length, cityGlb: city.filter((l) => l.glb).length, fav: fav.length, favGlb: fav.filter((l) => l.glb).length,
                lampsG: lampsG.length, inst, sigG: sigG.length, sigShared: sigG.filter((m) => m.geometry && m.geometry.meshes.length > 1).length, sigTris: sigG.reduce((a, m) => a + m.getTotalIndices() / 3, 0),
                lens: [vy.red, vy.yellow, vy.green], pedY,
                lens3d: sc.meshes.filter((m) => /^signalGlow@/.test(m.name)).map((m) => [m.thinInstanceCount || 0, m.getTotalIndices() / 3]),
                built: W.signalProps ? W.signalProps.built : false, glbMeshes: W.signalProps ? W.signalProps.meshes.length : 0,
            };
        });
        c.ok(r.on && r.has, 'os dois modelos (poste.glb e semaforo.glb) carregados antes do primeiro quadro');
        c.ok(r.city > 1000 && r.cityGlb === r.city, `postes da cidade em GLB: ${r.cityGlb} de ${r.city}`);
        c.ok(r.fav > 0 && r.favGlb === 0, `postes da favela com o desenho de antes: ${r.fav} (nenhum em GLB)`);
        c.ok(r.lampsG > 0 && r.inst > 0, `malhas do poste GLB por pedaço: ${r.lampsG} (${r.inst} postes montados agora)`);
        c.ok(r.built && r.sigG > 0 && r.sigG === r.glbMeshes, `semáforos GLB juntados por pedaço: ${r.sigG} malhas, ${r.sigTris} triângulos`);
        // (instâncias finas guardam as matrizes na geometria: pedaços dividindo uma só desenhavam todos no lugar do último — semáforos sumiam)
        c.ok(r.sigShared === 0, `cada pedaço de semáforo com a sua geometria (${r.sigShared} dividindo)`);
        const l3 = r.lens3d.filter((q) => q[0] > 0);
        c.ok(l3.length > 0 && l3.every((q) => q[1] >= 20), `lentes acesas em 3D (cúpulas com instâncias, não quadrados chapados): ${l3.length} malhas, ${l3[0] ? l3[0][1] : 0} triângulos por lente`);
        c.ok(r.lens[0] > r.lens[1] && r.lens[1] > r.lens[2] && r.lens[2] > 4.44 && r.lens[0] < 5.87, `lentes na caixa do modelo (4,44 a 5,87 m): ${r.lens.join(' / ')}`);
        c.ok(r.pedY > 1.5 && r.pedY < 3, `lâmpada do pedestre na altura da caixinha: ${r.pedY.toFixed(2)} m`);
        // derrubar um poste GLB: tomba o modelo
        const br = await page.evaluate(() => {
            const S = game.gameEngine.world.street, i = S.lamps.findIndex((l) => l.glb && l.alive);
            const before = game.gameEngine.scene.meshes.length;
            S.breakLamp(i, 1, 0);
            const node = game.gameEngine.scene.transformNodes.filter((n) => n.name === 'pole_fall').pop();
            const kids = node ? node.getChildMeshes().map((m) => m.name) : [];
            return { dead: !S.lamps[i].alive, kids, grew: game.gameEngine.scene.meshes.length - before };
        });
        c.ok(br.dead && br.kids.length > 0, `poste GLB derrubado tomba o modelo (${br.kids.join(', ')})`);
        await gameWait(page, 1, 100000);
        c.ok(errors.length === 0, `sem erros (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
