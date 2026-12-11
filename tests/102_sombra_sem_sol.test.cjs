// SEM SOL, SEM LEITURA DA SOMBRA (GameEngine.setShadowSampling, DayNight): à noite, com o céu fechado ou com as sombras desligadas
// (Ajustes, aparelho fraco) os materiais trocam para o shader SEM a leitura do mapa de sombra e o mapa nem é desenhado — antes só o
// mapa congelava e cada pixel aceso continuava lendo a sombra (30 a 46% do quadro no benchmark por software). A troca usa o shader
// montado na abertura (sem travar), e de dia a sombra volta.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'sombra_sem_sol',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { width: 640, height: 360, query: 'gfx=high' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; if (game.autoQuality) game.autoQuality.off = true; game.dayNight.forceNoShadows = false; game.weather.set('clear', true, true); game.weather.override = 1e9; });
        const state = () => page.evaluate(() => {
            const ge = game.gameEngine, sc = game.scene, A = sc.getActiveMeshes();
            // quantos materiais à vista têm o shader com a sombra (define SHADOWn)
            let withSh = 0, n = 0;
            for (let i = 0; i < A.length; i++) {
                const m = A.data[i], sm = m.subMeshes && m.subMeshes[0], eff = sm && (sm.effect || (sm._drawWrapper && sm._drawWrapper.effect));
                if (!m.receiveShadows || !eff || !eff.defines) continue;
                n++; if (/#define SHADOW\d\b/.test(eff.defines)) withSh++;
            }
            return { sampling: ge.shadowSampling, sun: ge.sun.shadowEnabled, withSh, n, rate: ge.shadowGenerator.getShadowMap().refreshRate };
        });
        const at = async (h) => { await page.evaluate((h) => { game.dayNight.hour = h; game.dayNight.apply(); }, h); await gameWait(page, 1.5, 100000); return state(); };
        const day = await at(13);
        c.ok(day.sampling && day.sun && day.n > 10 && day.withSh > day.n * 0.5, `de dia a sombra lida nos materiais: ${day.withSh} de ${day.n} à vista`);
        // a troca ao anoitecer: o quadro da troca não trava (o shader sem sombra foi montado na abertura)
        const sw = await page.evaluate(async () => {
            const t0 = performance.now(); game.dayNight.hour = 22; game.dayNight.apply(); game.scene.render(); return performance.now() - t0;
        });
        c.note(`quadro da troca para a noite: ${Math.round(sw)} ms`);
        const night = await at(22);
        c.ok(!night.sampling && !night.sun && night.withSh === 0 && night.n > 10, `à noite nenhum material lê a sombra: ${night.withSh} de ${night.n} (o quadro da troca: ${Math.round(sw)} ms)`);
        const day2 = await at(12);
        c.ok(day2.sampling && day2.withSh > day2.n * 0.5, `de volta de dia a sombra volta: ${day2.withSh} de ${day2.n}`);
        // Ajustes › sombras desligadas: sem leitura de dia também
        const off = await page.evaluate(() => { const g = game, dn = g.dayNight; dn.forceNoShadows = true; dn.apply(); return g.gameEngine.shadowSampling; });
        await gameWait(page, 1, 100000);
        const offS = await state();
        c.ok(!off && offS.withSh === 0, `sombras desligadas nos Ajustes: nenhum material lê a sombra (${offS.withSh} de ${offS.n})`);
        await page.evaluate(() => { game.dayNight.forceNoShadows = false; game.dayNight.apply(); });
        c.ok(errors.length === 0, `sem erros (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
