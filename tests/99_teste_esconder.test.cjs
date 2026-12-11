// TESTE DE DESEMPENHO "esconder prédios / árvores / postes" (render/TestHide.js; Configurações → Gráficos): ligado, nenhuma malha de prédio
// (ou de árvore) é desenhada — nem na câmera nem no mapa de sombra —, os triângulos e desenhos do quadro caem; desligado, tudo volta.
// Imprime quanto cada grupo pesa no quadro (a base para a conversa sobre o orçamento de triângulos dos modelos).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'teste_esconder',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            game.player.teleport(game.nav.closestPoint(new BABYLON.Vector3(-60, 0, 0), 40)); game.camera.snapTo(game.player.position);
        });
        await gameWait(page, 6, 400000);
        const snap = () => page.evaluate(() => {
            const sc = game.scene, A = sc.getActiveMeshes(), sm = game.gameEngine.shadowGenerator && game.gameEngine.shadowGenerator.getShadowMap();
            let b = 0, t = 0;
            for (let i = 0; i < A.length; i++) { const m = A.data[i], k = TestHide.cat(m); if (k === 1) b++; else if (k === 2) t++; }
            let sb = 0, st = 0;
            const L = sm && sm.getCustomRenderList ? sm.getCustomRenderList(0, sm.renderList, sm.renderList.length) : null;
            if (L) for (const m of L) { const k = TestHide.cat(m); if (k === 1) sb++; else if (k === 2) st++; }
            return { act: A.length, b, t, sb, st, tris: Math.round(sc.getActiveIndices() / 3), draws: game.gameEngine.engine._drawCalls ? game.gameEngine.engine._drawCalls.current : -1 };
        });
        const set = (k, v) => page.evaluate(([k, v]) => GraphicsMenu.set(k, v, game), [k, v]);
        const base = await snap();
        c.ok(base.b > 0 && base.t > 0, `normal: ${base.act} malhas no quadro (${base.b} de prédio, ${base.t} de árvore), ${base.tris} triângulos`);
        await set('hideB', true); await gameWait(page, 1.5, 200000);
        const nb = await snap();
        c.ok(nb.b === 0 && nb.sb === 0, `prédios escondidos: nenhum na câmera (${nb.b}) nem na sombra (${nb.sb})`);
        c.ok(nb.tris < base.tris, `sem prédios: ${nb.tris} triângulos (−${base.tris - nb.tris}), ${nb.act} malhas (−${base.act - nb.act})`);
        await set('hideT', true); await gameWait(page, 1.5, 200000);
        const nt = await snap();
        c.ok(nt.t === 0 && nt.st === 0 && nt.b === 0, `prédios e árvores escondidos: ${nt.tris} triângulos, ${nt.act} malhas`);
        await set('hideL', true); await gameWait(page, 1, 200000);
        const nl = await page.evaluate(() => { const A = game.scene.getActiveMeshes(); let n = 0; for (let i = 0; i < A.length; i++) if (TestHide.cat(A.data[i]) === 4) n++; return n; });
        c.ok(nl === 0, `postes escondidos: nenhum no quadro (${nl})`);
        await set('hideL', false);
        const saved = await page.evaluate(() => ({ ...(game.menu.settings.gfx || {}) }));
        c.ok(saved.hideB === true && saved.hideT === true, 'a escolha fica guardada nas configurações');
        await set('hideB', false); await set('hideT', false); await gameWait(page, 1.5, 200000);
        const back = await snap();
        c.ok(back.b > 0 && back.t > 0 && back.sb > 0, `desligado: tudo volta (${back.b} de prédio, ${back.t} de árvore, ${back.sb} na sombra)`);
        console.log(`\n   [peso no quadro] normal ${base.tris} tri / ${base.act} malhas · sem prédios ${nb.tris} / ${nb.act} · sem prédios nem árvores ${nt.tris} / ${nt.act}`);
        console.log('   [carregado na cena]', JSON.stringify(await page.evaluate(() => TestHide.stats(game.scene))));
        c.ok(errors.length === 0, `sem erros (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
