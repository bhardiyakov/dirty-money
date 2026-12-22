// DESENHO JUNTO (render/ThinMerge.js, gfx/SurfaceLook.ts, render/WindowLights.js):
//   • plantas do mesmo modelo em células diferentes saem num desenho só, com a mesma imagem e as mesmas instâncias;
//   • parado, o lote não sobe de novo para a placa; quando uma malha muda, sobe;
//   • a luz das superfícies e das janelas não muda de valor a cada quadro (senão todo material reenvia o bloco de uniforms).
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'desenho_junto',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { width: 480, height: 270, query: 'gfx=medium' });
        page.setDefaultTimeout(0);
        const r = await page.evaluate(async () => {
            Tutorial.skip(); game.player.invulnerable = true;
            if (game.autoQuality) game.autoQuality.off = true;
            const E = game.scene.getEngine(); E.stopRenderLoop();
            for (let i = 0; i < 60; i++) { game._update(1 / 30); if (i % 6 === 0) { game.scene.render(); await new Promise((f) => setTimeout(f, 4)); } }
            const cv = document.createElement('canvas'); cv.width = 480; cv.height = 270;
            const x = cv.getContext('2d', { willReadFrequently: true });
            const shot = (on) => {
                ThinMerge.on = on;
                for (let i = 0; i < 3; i++) game.scene.render();
                x.drawImage(E.getRenderingCanvas(), 0, 0, 480, 270);
                const act = game.scene.getActiveMeshes(), L = act.data.slice(0, act.length).filter((m) => m._tiSource || m._tiBatch);
                return { px: x.getImageData(0, 0, 480, 270).data, draws: L.filter((m) => m.thinInstanceCount).length, inst: L.reduce((s, m) => s + m.thinInstanceCount, 0) };
            };
            ThinMerge.on = false;
            for (let i = 0; i < 30; i++) game.scene.render();                    // (o nível de detalhe das células assenta)
            const off = shot(false), on = shot(true), again = shot(false);
            ThinMerge.on = true; game.scene.render();
            let big = 0;
            for (let i = 0; i < off.px.length; i += 4) if (Math.abs(off.px[i] - on.px[i]) + Math.abs(off.px[i + 1] - on.px[i + 1]) + Math.abs(off.px[i + 2] - on.px[i + 2]) > 60) big++;
            const up0 = ThinMerge.stats.uploads;
            for (let i = 0; i < 6; i++) game.scene.render();
            const still = ThinMerge.stats.uploads - up0;
            const batch = game.scene.getActiveMeshes().data.find((m) => m && m._tiBatch), src = batch && game.scene.meshes.find((m) => m._tiSource && m._tiSource.batch && m._tiSource.batch.mesh === batch && m._tiSource.batch.who.includes(m.uniqueId));
            if (src) ThinMerge.touch(src);
            game.scene.render();
            const touched = ThinMerge.stats.uploads - up0 - still;
            let light = 0, win = 0, l0 = '', w0 = '';
            for (let i = 0; i < 60; i++) {
                game._update(1 / 60);
                const l = Object.values(SurfaceLook.frame).map((v) => [v.x, v.y, v.z, v.w].join()).join('|'), s = WindowLights.state, w = [s[0], s[1], s[3]].join();
                if (i && l !== l0) light++;
                if (i && w !== w0) win++;
                l0 = l; w0 = w;
            }
            return { off: [off.draws, off.inst], on: [on.draws, on.inst], again: [again.draws, again.inst], big, still, touched, light, win };
        });
        c.note(JSON.stringify(r));
        c.ok(r.on[0] < r.off[0], `menos desenhos de planta (${r.off[0]} → ${r.on[0]})`);
        c.ok(r.on[1] === r.off[1] && r.again[1] === r.off[1], `as mesmas instâncias (${r.off[1]} → ${r.on[1]})`);
        c.ok(r.big < 60, `a mesma imagem (${r.big} pixels diferentes)`);
        c.ok(r.still === 0 && r.touched === 1, `o lote só sobe quando muda (${r.still} parado, ${r.touched} depois de mudar)`);
        c.ok(r.light < 20 && r.win < 20, `a luz não muda todo quadro (superfícies ${r.light}/59, janelas ${r.win}/59)`);
        c.ok(!errors.length, 'sem erros no console: ' + errors.slice(0, 3).join(' | '));
        await close();
    },
};
