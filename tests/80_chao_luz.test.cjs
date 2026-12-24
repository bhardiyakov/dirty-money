// O CHÃO DO RIO (CityGrid.pavingOf, RoadAtlas.SETTS, render/GroundVariety.js) e a LUZ mais realista (sombra de contato assada, a cor da
// lâmpada pelo bairro, a luz das portas e portarias no chão). Confere: cada quadra tem um piso só e o mapa tem os quatro pisos do dia a
// dia, a orla tem o dela com a ciclovia, e há ruas de paralelepípedo; o mapa de desgaste varia (idade e sujeira), o plugin está nos
// materiais do chão e o shader fica pronto; a faixa de contato em volta dos
// prédios (alfa no vértice, sem luz e sem sombra em tempo real); postes de sódio e de LED; as lâmpadas de porta e as portarias no
// campo de luz da noite; e que o chão variado de fato muda o quadro (o mesmo quadro com e sem o desenho).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'chao_luz',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 11; game.dayNight.apply(); game.weather.set('clear', true, true); game.weather.override = 1e9; });
        await gameWait(page, 2, 200000);
        const a = await page.evaluate(() => {
            const GV = GroundVariety, D = GV._data, N = GV.N, M = game.gameEngine.world.mats;
            const thirds = (channel) => { const n = [0, 0, 0]; for (let k = 0; k < N * N; k++) n[Math.min(2, Math.floor(D[k * 4 + channel] / 256 * 3))]++; return n; }, ages = thirds(0), dirt = thirds(3);
            const count = (list) => list.reduce((m, k) => { m[k] = (m[k] || 0) + 1; return m; }, {});
            const pavings = count(CityGrid.blocks.map((b) => CityGrid.pavingOf(b))), strips = count(CityGrid.perimeterStrips.flatMap((s) => s.paving)), bike = CityGrid.perimeterStrips.reduce((n, s) => n + s.bike.filter(Boolean).length, 0);
            const setts = count(RoadPlan.edges.filter((e) => e.setts).map((e) => e.name)), floors = game.scene.meshes.map((m) => (m.name.match(/^world_(sidewalk_\w+|sett)@/) || [])[1]).filter(Boolean);
            const mats = ['asphalt', 'sett', 'sidewalk', ...GroundPhotos.SIDEWALKS.map((k) => 'sidewalk_' + k), 'plaza', 'earth', 'dirt', 'concrete', 'sand', 'grass'];
            const plug = mats.filter((k) => M[k] && !(M[k].pluginManager && M[k].pluginManager.getPlugin('GroundVariety')));
            const ground = game.scene.meshes.filter((m) => /^world_(sett|sidewalk|asphalt|open_)/.test(m.name) && m.isVisible && m.material);
            const notReady = ground.filter((m) => !m.material.isReady(m)).length;
            const ao = game.scene.meshes.filter((m) => /^world_ao/.test(m.name));
            const lamps = game.gameEngine.world.streetLamps || [];
            const sod = lamps.filter((l) => l.tint && l.tint[2] < 0.4).length, led = lamps.filter((l) => l.tint && l.tint[2] >= 0.4).length;
            NightLights._buildGrid(game.gameEngine.world);
            let doorL = 0; for (const L of NightLights._grid.G.values()) for (const o of L) if (o.t === 3) doorL++;
            return {
                on: GV.on, n: N, ages, dirt, pavings, strips, bike, setts: Object.keys(setts), floors: count(floors), plug, ground: ground.length, notReady,
                ao: ao.length, aoAlpha: ao.every((m) => m.hasVertexAlpha && !m.receiveShadows && m.material.name === 'contactAO'),
                sod, led, lamps: lamps.length, doorL, wl: (Walls3D.lamps || []).length, posto: GasStation.lights().length,
            };
        });
        c.ok(a.on && a.n === 256, `desgaste do chão ligado (mapa ${a.n}×${a.n})`);
        c.ok(a.ages.every((n) => n > 500) && a.dirt[0] > 500 && a.dirt[1] > 500, `o desgaste varia pelo mapa (idade novo/médio/velho: ${a.ages.join('/')}; sujeira: ${a.dirt.join('/')})`);
        c.ok(['portuguesa', 'losango', 'cimento', 'cimento_velho'].every((k) => a.pavings[k] > 5 && a.floors['sidewalk_' + k] > 0), `um piso por quadra, dos quatro do dia a dia (${JSON.stringify(a.pavings)})`);
        c.ok(a.strips.sidewalk_ipanema > 100 && a.bike > 200 && a.floors.sidewalk_ipanema > 0 && a.floors.sidewalk_ondas > 0 && a.floors.sidewalk_cycle > 0, `a orla com o calçadão, as ondas e a ciclovia (${JSON.stringify(a.strips)}, ${a.bike} pontos de ciclovia)`);
        c.ok(a.setts.length >= 10 && a.floors.sett > 0, `ruas de paralelepípedo (${a.setts.join(', ')})`);
        c.ok(!a.plug.length && a.ground > 0 && a.notReady === 0, `o desenho do chão nos materiais (sem: ${a.plug.join(', ') || 'nenhum'}), shader pronto em ${a.ground} malhas`);
        c.ok(a.ao > 0 && a.aoAlpha, `sombra de contato assada em volta dos prédios (${a.ao} malhas, alfa no vértice, sem sombra em tempo real)`);
        c.ok(a.sod > 20 && a.led > 20, `postes de sódio (${a.sod}) e de LED (${a.led}) pelo bairro, de ${a.lamps}`);
        c.ok(a.wl > 100 && a.doorL === a.wl + a.posto, `lâmpadas de porta, portarias e postos no campo de luz da noite (${a.doorL} de ${a.wl} + ${a.posto})`);

        // o desenho do chão muda o quadro: a câmera olhando a rua, com e sem o desenho
        const d = await page.evaluate(() => {
            const sc = game.scene, eng = game.gameEngine.engine, gl = eng._gl, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = new Uint8Array(W * H * 4);
            const shot = () => { sc.render(); sc.render(); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px.slice(); };
            const A = shot(); GroundVariety.shade = 0; const B = shot(); GroundVariety.shade = 1;
            let diff = 0, n = 0;
            for (let i = 0; i < A.length; i += 64) { diff += Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]); n++; }
            return diff / n;
        });
        c.ok(d > 1.5, `o desenho do chão muda o quadro (diferença média ${d.toFixed(1)} por pixel)`);

        // à noite, sem erro
        await page.evaluate(() => { game.dayNight.hour = 22; game.dayNight.apply(); });
        await gameWait(page, 1.5, 120000);
        c.noErrors(errors, 'chão e luz');
        await close();
    },
};
