// LOD EM 5 NÍVEIS (lod/LodLevels.js, lod/LodChunkGrid.js, lod/ThinLodSplitter.js, lod/ImpostorBank.js, render/Trees3D.js):
//   • a escolha do nível com histerese (sobe no limite, só volta 10% antes dele) e a grade da câmera (troca de quadrado só passando a folga);
//   • na Lagoa: as plantas além da faixa da vegetação viram IMPOSTORES (1 malha por espécie, corte por alfa, a foto com cor e com vãos);
//   • as células separadas planta a planta: cada planta em um nível só (as contas fecham) e, com a câmera parada, nada é refeito.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'lod_niveis',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=low' });
        page.setDefaultTimeout(0);

        const unit = await page.evaluate(() => {
            const bands = LodLevels.bandsInto(new Float32Array(6), 40, 60, 80, 120, 200), h = 0.1;
            const grid = new LodChunkGrid(16, 3);
            grid.update(8, 8);
            const s0 = grid.stamp;
            grid.update(17.5, 8);                 // (passou da borda, mas não da folga de 3 m)
            const s1 = grid.stamp;
            grid.update(19.5, 8);
            return {
                up: LodLevels.pick(41, 0, bands, h), stay: LodLevels.pick(37, 1, bands, h), back: LodLevels.pick(35, 1, bands, h),
                imp: LodLevels.pick(130, 3, bands, h), out: LodLevels.pick(210, 4, bands, h), keepOut: LodLevels.pick(190, 5, bands, h),
                monotonic: LodLevels.bandsInto(new Float32Array(6), 50, 30, 20, 10, 5).every((v, i, a) => i === 0 || v >= a[i - 1]),
                gridSame: s1 === s0, gridMoved: grid.stamp === s0 + 1,
            };
        });
        c.ok(unit.up === 1 && unit.stay === 1 && unit.back === 0 && unit.imp === 4 && unit.out === 5 && unit.keepOut === 5,
            `nível com histerese: 41 m → ${unit.up}, volta a 37 m fica ${unit.stay}, a 35 m ${unit.back}; 130 m → ${unit.imp}; além do raio ${unit.out}, 190 m fora segue ${unit.keepOut}`);
        c.ok(unit.monotonic, 'as faixas sempre crescem (um nível nunca começa antes do anterior)');
        c.ok(unit.gridSame && unit.gridMoved, 'a grade da câmera só troca de quadrado depois da folga');

        await page.evaluate(() => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; game.player.invulnerable = true; game.gps = null;
            Config.time.cycleSeconds = 1e12; game.dayNight.hour = 15; game.dayNight.apply();
            if (game.autoQuality) game.autoQuality.off = true;
            game.player.teleport(new BABYLON.Vector3(-330, 0, -560)); game.camera.snapTo(game.player.position);
        });
        await gameWait(page, 3, 200000);

        const r = await page.evaluate(async () => {
            // (a espécie com mais impostores agora)
            const B = Trees3D._bank;
            let palm = null;
            if (B) for (const t of B.types.values()) if (!palm || t.total > palm.total) palm = t;
            let tex = null;
            if (palm) {
                const px = await palm.texture.readPixels();
                let opaque = 0, lum = 0;
                for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 127) { opaque++; lum += px[i] + px[i + 1] + px[i + 2]; }
                tex = { fill: opaque / (px.length / 4), lum: opaque ? lum / opaque / 3 : 0 };
            }
            let split = 0, bad = 0;
            for (const e of Trees3D._lod) {
                if (e.lstate !== 'split' || !e.split) continue;
                split++;
                const k = e.split.counts, total = k[0] + k[1] + k[2] + k[3];
                if (total > e.split.count) bad++;
            }
            const stamp = Trees3D._lodGrid.stamp;
            for (let i = 0; i < 20; i++) await new Promise((res) => requestAnimationFrame(res));
            const m = palm && palm.mesh, kind = palm && palm.mesh.name;
            return {
                stats: B && B.stats, kind, tex, split, bad, still: Trees3D._lodGrid.stamp === stamp,
                mat: m ? { at: m.material.needAlphaTesting(), blend: m.material.needAlphaBlending(), cast: game.gameEngine.shadowGenerator.getShadowMap().renderList.includes(m), recv: m.receiveShadows } : null,
            };
        });
        c.ok(r.stats && r.stats.types >= 5 && r.stats.instances > 200, `impostores por espécie na Lagoa: ${JSON.stringify(r.stats)} (a com mais: ${r.kind})`);
        c.ok(r.tex && r.tex.fill > 0.02 && r.tex.fill < 0.8 && r.tex.lum > 20, `a foto da espécie tem a planta (${r.tex && (r.tex.fill * 100).toFixed(0)}% do quadro, brilho ${r.tex && r.tex.lum.toFixed(0)}) e vãos transparentes`);
        c.ok(r.mat && r.mat.at && !r.mat.blend && !r.mat.cast && !r.mat.recv, `impostor com corte por alfa, sem mistura e sem sombra: ${JSON.stringify(r.mat)}`);
        c.ok(r.split > 0 && r.bad === 0, `células separadas planta a planta: ${r.split}, com as contas fechando (${r.bad} erradas)`);
        c.ok(r.still, 'com a câmera parada, a separação não é refeita');
        c.ok(errors.length === 0, `sem erros (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
