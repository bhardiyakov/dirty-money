// O MAPA DE LONGE (lod/FarProxy.js) e as ÁRVORES PARADAS (render/Trees3D.js): o chão grosso além do terreno carregado encosta no relevo de
// verdade sem passar dele (as árvores de longe não ficam no ar), cada telhado de longe tem a cor do telhado de perto, o impostor tem o
// tom da árvore de malha e nenhuma planta se mexe com a câmera parada.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'longe',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high', width: 640, height: 360 });
        page.setDefaultTimeout(0);
        const r = await page.evaluate(async () => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; Config.time.cycleSeconds = 1e12;
            if (game.autoQuality) game.autoQuality.off = true;
            Weather.cur.set('clear', true, true); Weather.cur.override = 1e9; game.player.invulnerable = true;
            const S = game.scene, E = S.getEngine(), cam = game.camera.camera, out = {};
            E.stopRenderLoop();
            game.dayNight.hour = 10;
            game.player.teleport(new BABYLON.Vector3(-1400, 0, 370));                          // (the woods of the west)
            for (let i = 0; i < 40; i++) { game._update(1 / 30); if (i % 10 === 0) { S.render(); await new Promise((f) => setTimeout(f, 0)); } }
            while (!AirLod.proxy.ready) AirLod.proxy.pump(50);

            // O RELEVO: a altura do chão grosso já erguido contra o de verdade, no meio de cada triângulo de terra
            const K = FarProxy.KIND, M = WorldMap; let above = 0, hills = 0, gapNew = 0, gapOld = 0, n = 0, woods = 0, astray = 0, sea = 0, dry = 0;
            for (const { mesh } of AirLod.proxy.chunks) {
                const P = mesh.getVerticesData('position') || [], A = mesh.getVerticesData('ffA'), I = mesh.getIndices();
                for (let t = 0; t < I.length; t += 3) {
                    const v = [I[t], I[t + 1], I[t + 2]];
                    if (Math.round(A[v[0] * 4 + 3]) !== K.ground) continue;
                    const m = (f) => (f(v[0]) + f(v[1]) + f(v[2])) / 3, h = Relief.at(m((i) => P[i * 3]), m((i) => P[i * 3 + 2]));
                    const low = m((i) => P[i * 3 + 1]), up = low + m((i) => A[i * 4]);
                    n++; if (up > h + 0.3) above++;
                    if (h > 15) { hills++; gapNew += h - up; gapOld += h - low; }
                    // (the woods stand on forest alone, clear of the streets; past the shoreline the ground goes on below the water)
                    const x = m((i) => P[i * 3]), z = m((i) => P[i * 3 + 2]);
                    if (Math.min(...v.map((i) => A[i * 4 + 2])) > 0) { woods++; if (M.biome[M.index(x, z)] !== M.B.FOREST || RoadPlan.onPavement(x, z, 0)) astray++; }
                    if (h < 0.05 && WaterMath.shoreDistance(x, z) > 8) { sea++; if (up > -0.05) dry++; }
                }
            }
            out.woods = { woods, astray }; out.coast = { sea, dry };
            out.relief = { n, above, gapNew: +(gapNew / hills).toFixed(1), gapOld: +(gapOld / hills).toFixed(1) };

            // OS TELHADOS: o mesmo estilo, a mesma cor de Roofs3D
            const styles = [...new Set(CityGrid.blocks.flatMap((b) => (b.lots || []).map((l) => l.roof)))].filter((k) => TileFactory.roofStyles[k]);
            out.roofs = styles.map((k) => { const a = FarProxy.roofLook(k), b = Roofs3D.colorOf(k); return { k, kind: a[1], d: Math.max(...a[0].map((v, i) => Math.abs(v - b[i]))) }; });

            // THE GROUND: each kind of soil has the mean colour of the photo it is drawn with up close, the bare earth of the favelas too
            const near2far = { sand: 'SAND', grass: 'GRASS', rock: 'ROCK', scrub: 'SCRUB', earth: 'FAVELA' }, favela = CityGrid.blocks.find((q) => q.district === 'favela');
            out.soil = TerrainSplat.MEAN ? Object.entries(near2far).filter(([k, id]) => FarProxy.BIOME[WorldMap.B[id]].some((v, i) => Math.abs(v - TerrainSplat.MEAN[k][i]) > 0.01)).map(([k]) => k) : ['sem foto'];
            if (favela && FarProxy.groundColor(favela).some((v, i) => Math.abs(v - TerrainSplat.MEAN.earth[i]) > 0.01)) out.soil.push('quadra da favela');

            // AS ÁRVORES: a mesma vista com 3 s de diferença, e com a malha trocada pelo impostor
            const W = E.getRenderWidth(), H = E.getRenderHeight(), real = performance.now.bind(performance), t0 = real(); let off = 0;
            const at = () => { cam.position.set(-1400, 3 + Relief.at(-1400, 370), 370); cam.setTarget(new BABYLON.Vector3(-1400, 6 + Relief.at(-1400, 462), 462)); };
            const shot = async () => { at(); S.render(); return (await E.readPixels(0, 0, W, H)).slice(); };
            const trees = async (lod4) => { Config.lodLevels.lod4 = lod4; for (let i = 0; i < 3; i++) { Trees3D._lodTick(S); S.render(); await new Promise((f) => setTimeout(f, 260)); } return shot(); };
            if (game.player.root) game.player.root.setEnabled(false);
            const far = await trees(45), near = await trees(1e4);
            performance.now = () => t0 + off;
            const a = await shot(); off = 3000; const b = await shot(); performance.now = real;
            for (const m of S.meshes) if (m._phCat === 2) m.layerMask = 0;
            const none = await shot(), diff = (X, Y, i) => Math.abs(X[i] - Y[i]) + Math.abs(X[i + 1] - Y[i + 1]) + Math.abs(X[i + 2] - Y[i + 2]);
            const mean = (X) => { let s = 0, k = 0; for (let i = 0; i < X.length; i += 4) if (diff(X, none, i) > 30) { s += X[i] * 0.3 + X[i + 1] * 0.59 + X[i + 2] * 0.11; k++; } return { px: k, lum: s / k }; };
            let px = 0, moved = 0;
            for (let i = 0; i < a.length; i += 4) if (diff(a, none, i) > 30) { px++; if (diff(a, b, i) > 18) moved++; }
            out.still = { px, moved }; out.near = mean(near); out.far = mean(far); out.build = AirLod.proxy.stats;

            // AT NIGHT no window is lit on the rock of the hills (a cliff is as steep as the wall of a building): the Corcovado seen from the favela
            game.dayNight.hour = 21; for (let i = 0; i < 10; i++) game._update(1 / 30); game.dayNight.apply();
            const fov = cam.fov; let lit = 0;
            cam.fov = 0.8; cam.position.set(-449, 54.3, 577); cam.setTarget(new BABYLON.Vector3(-500, 46, 577)); S.render();
            const X0 = Math.round(W * 0.42), Y0 = Math.round(H * 0.73), rw = Math.round(W * 0.5), rock = await E.readPixels(X0, Y0, rw, Math.round(H * 0.1));      // (rows from the bottom up)
            for (let i = 0; i < rock.length; i += 4) if (rock[i] + rock[i + 1] + rock[i + 2] > 270) lit++;
            cam.fov = fov; out.rock = { px: rock.length / 4, lit, night: +game.dayNight.night.toFixed(2) };
            return out;
        });
        c.note(JSON.stringify(r));
        c.ok(r.relief.above <= r.relief.n * 0.005, `o chão de longe não passa por cima do relevo (${r.relief.above} de ${r.relief.n} triângulos)`);
        c.ok(r.relief.gapNew < r.relief.gapOld * 0.6, `nos morros ele encosta no relevo: em média ${r.relief.gapNew} m abaixo (sem subir, ${r.relief.gapOld} m)`);
        c.ok(r.woods.woods > 20000 && r.woods.astray === 0, `a mata de longe só cresce onde há floresta, fora das ruas (${r.woods.woods} triângulos, ${r.woods.astray} fora do lugar)`);
        c.ok(r.coast.sea > 100 && r.coast.dry === 0, `depois da linha d'água o chão de longe segue por baixo do mar (${r.coast.sea} triângulos, ${r.coast.dry} à mostra)`);
        c.ok(r.roofs.length > 5 && r.roofs.every((k) => k.d < 0.001) && new Set(r.roofs.map((k) => k.kind)).size >= 3, `telhados de longe na cor dos de perto (${r.roofs.length} estilos)`);
        c.ok(r.rock.night > 0.8 && r.rock.lit < r.rock.px * 0.0005, `no window is lit on the rock of the hills at night (${r.rock.lit} of ${r.rock.px} pixels)`);
        c.ok(!r.soil.length, `o chão de longe tem a cor média da foto do de perto ${r.soil.join(', ')}`);
        c.ok(r.still.px > 2000 && r.still.moved <= r.still.px * 0.002, `árvores paradas: ${r.still.moved} de ${r.still.px} pixels mudaram em 3 s`);
        c.ok(Math.abs(r.near.lum - r.far.lum) < r.near.lum * 0.2, `o impostor tem o tom da árvore de perto (${r.near.lum.toFixed(0)} e ${r.far.lum.toFixed(0)})`);
        c.noErrors(errors, 'mapa de longe');
        await close();
    },
};
