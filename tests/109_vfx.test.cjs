// FOGO E EXPLOSÕES NA GPU (render/VfxManager.js, render/VfxPresets.js):
//   • os presets dentro dos limites (VfxPresets.validate);
//   • o POOL é reusado: 30 explosões seguidas não criam nem destroem sistema de partículas (os mesmos uniqueId antes e depois);
//   • o TETO: nunca mais explosões vivas que o orçamento do nível; cheio, recicla a menos importante; longe demais, descarta;
//   • ocioso = custo zero: terminadas as explosões, nenhum sistema do pool é animado/desenhado pela cena;
//   • fogo por id: teto de focos, o mesmo id só move, releaseEmitter solta a vaga depois que as últimas chamas terminam;
//   • as luzes: nunca mais acesas que o teto; o FALLBACK por CPU (ParticleSystem) e o dispose() limpam tudo da cena.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'vfx',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; game.player.invulnerable = true; game.gps = null;
            Config.time.cycleSeconds = 1e12; game.dayNight.hour = 15; game.dayNight.apply();
            if (game.autoQuality) game.autoQuality.off = true;
        });
        await gameWait(page, 1, 120000);

        const a = await page.evaluate(() => {
            const V = game.vfx, S = V.stats(), sc = game.scene;
            const mine = () => V.booms.concat(V.fires).map((s) => s.layers.map((l) => l.ps.uniqueId).join(',')).join(';');
            const all = () => sc.particleSystems.length + V.booms.concat(V.fires).reduce((n, s) => n + s.layers.filter((l) => !l.attached).length, 0);
            const before = mine(), nBefore = all();
            const p = game.player.position;
            let ok = 0;
            for (let i = 0; i < 30; i++) if (V.spawnExplosion(VfxManager.at(p.x + 6 + (i % 5), 1, p.z + 6 + Math.floor(i / 5)), { scale: 1 })) ok++;
            const dropNear = S.dropped;
            const far = V.spawnExplosion(VfxManager.at(p.x + 3000, 1, p.z), { scale: 1 });
            V.update(0.001);
            return {
                errs: VfxPresets.validate(), gpu: S.gpu, pool: S.explosions, cap: VfxPresets.BUDGET.high.explosions, systems: S.systems,
                same: mine() === before, nSame: all() === nBefore, ok, dropNear, active: S.activeExplosions, recycled: S.recycled, far, dropped: S.dropped,
                lights: S.lights, lightsOn: S.lightsOn, budgetLights: VfxPresets.BUDGET.high.lights, fires: VfxPresets.BUDGET.high.fires, sysClass: V.booms[0].layers[1].ps.getClassName(),
            };
        });
        c.ok(a.errs.length === 0, `presets dentro dos limites (${a.errs.join(' | ')})`);
        c.ok(a.gpu && a.sysClass === 'GPUParticleSystem', `partículas na GPU (${a.sysClass})`);
        c.ok(a.pool === a.cap && a.systems === a.cap * 8 + a.fires * 4, `pool do High: ${a.pool} explosões × 8 camadas + fogos × 4 = ${a.systems} sistemas`);
        c.ok(a.same && a.nSame, 'o pool é REUSADO: 30 explosões seguidas, nenhum sistema criado nem destruído (os mesmos uniqueId)');
        c.ok(a.active <= a.cap && a.ok >= a.cap && a.recycled >= 1 && a.ok + a.dropNear === 30,
            `teto: ${a.active} vivas de no máximo ${a.cap} (${a.ok} nasceram, ${a.recycled} reciclaram vagas, ${a.dropNear} descartadas por serem as menos importantes)`);
        c.ok(a.far === false && a.dropped >= 1, `a 3 km da câmera a explosão é descartada (descartadas: ${a.dropped})`);
        c.ok(a.lightsOn <= a.lights && a.lights === a.budgetLights, `luzes: ${a.lightsOn} acesas de no máximo ${a.lights}`);

        // um quadro com a explosão na tela (para conferir a olho com SHOT=1)
        if (process.env.SHOT) {
            await gameWait(page, 0.25, 120000);
            await page.screenshot({ path: process.env.SHOT });
        }

        // tudo terminou: nada do pool animado nem desenhado
        await gameWait(page, 7, 600000);
        const b = await page.evaluate(() => {
            const sc = game.scene, act = sc._activeParticleSystems, n = act ? act.length : 0;
            let vfx = 0;
            for (let i = 0; i < n; i++) if (/^vfx/.test(act.data[i].name)) vfx++;
            vfx += sc.particleSystems.filter((q) => /^vfx/.test(q.name)).length;      // (parado, nem está na lista da cena)
            return { active: game.vfx.stats().activeExplosions, vfx, lightsOn: game.vfx.stats().lightsOn, lit: game.vfx.lights.filter((l) => l.intensity > 0).length };
        });
        c.ok(b.active === 0 && b.vfx === 0, `ocioso: ${b.active} explosões vivas, ${b.vfx} sistemas do pool na cena`);
        c.ok(b.lightsOn === 0 && b.lit === 0, 'ocioso: as luzes apagadas (intensidade 0, sem tirar da cena)');

        // fogo por id
        const f = await page.evaluate(() => {
            const V = game.vfx, S = V.stats(), p = game.player.position, cap = VfxPresets.BUDGET.high.fires;
            let ok = 0;
            for (let i = 0; i < cap + 4; i++) if (V.spawnFireEmitter('t' + i, VfxManager.at(p.x - 8 - i, 0.2, p.z - 8), { preset: 'ground', intensity: 0.8 })) ok++;
            const again = V.spawnFireEmitter('t' + (cap + 3), VfxManager.at(p.x - 5, 0.2, p.z - 5), { intensity: 0.4 });
            V.update(0.001);
            const live = S.activeFires;
            let rel = 0;
            for (let i = 0; i < cap + 4; i++) if (V.releaseEmitter('t' + i)) rel++;
            const relAgain = V.releaseEmitter('t0');
            return { cap, ok, again, live, rel, relAgain, ids: V.byId.size };
        });
        c.ok(f.live <= f.cap && f.again && f.ids === 0, `fogo: ${f.live} focos de no máximo ${f.cap}; o mesmo id só move; soltos ${f.rel} (de novo: ${f.relAgain})`);
        await gameWait(page, 5.5, 600000);
        const f2 = await page.evaluate(() => game.vfx.stats().activeFires);
        c.ok(f2 === 0, `soltos, os focos terminam as últimas chamas e liberam a vaga (${f2} vivos)`);

        // fallback por CPU e dispose: a cena volta ao que era
        const d = await page.evaluate(() => {
            const sc = game.scene, n0 = sc.particleSystems.length, l0 = sc.lights.length, t0 = sc.textures.length;
            const m = new VfxManager(sc, { forceCpu: true, level: 'low', warm: false });
            const cls = m.booms[0].layers[1].ps.getClassName(), grew = sc.particleSystems.length - n0;
            const p = game.player.position;
            const okSpawn = m.spawnExplosion(VfxManager.at(p.x + 5, 1, p.z + 5), { preset: 'small' });
            const inScene = sc.particleSystems.length - n0;
            m.update(0.016);
            m.dispose();
            const after = { n: sc.particleSystems.length - n0, l: sc.lights.length - l0, t: sc.textures.length - t0, spawn: m.spawnExplosion(VfxManager.at(p.x, 1, p.z)) };
            // o do jogo também
            const nv = game.vfx.stats().systems;
            game.vfx.dispose();
            const nv2 = sc.particleSystems.filter((q) => /^vfx/.test(q.name)).length, lv = sc.lights.filter((q) => /^vfxLight/.test(q.name)).length;
            const nodes = sc.transformNodes.filter((q) => /^vfx/.test(q.name)).length, tx = sc.textures.filter((q) => /^vfx/.test(q.name)).length;
            return { cls, grew, okSpawn, inScene, after, nv, nv2, lv, nodes, tx, pools: game.vfx.booms.length + game.vfx.fires.length };
        });
        c.ok(d.cls === 'ParticleSystem' && d.grew === 0 && d.okSpawn && d.inScene === 8, `fallback por CPU (ParticleSystem): parado, ${d.grew} sistemas na cena; a explosão nasce e põe as ${d.inScene} camadas dela`);
        c.ok(d.after.n === 0 && d.after.l === 0 && d.after.t === 0 && d.after.spawn === false, `dispose do fallback: sistemas ${d.after.n}, luzes ${d.after.l}, texturas ${d.after.t} a mais; depois dele nada nasce`);
        c.ok(d.nv > 0 && d.nv2 === 0 && d.lv === 0 && d.nodes === 0 && d.tx === 0 && d.pools === 0, `dispose do jogo: ${d.nv} sistemas → ${d.nv2} na cena, ${d.lv} luzes, ${d.tx} texturas, pool vazio`);
        c.ok(errors.length === 0, `sem erros (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
