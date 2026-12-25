// LOD EM 5 NÍVEIS (lod/LodLevels.js, lod/LodChunkGrid.js, lod/ThinLodSplitter.js, lod/ImpostorBank.js, render/Trees3D.js):
//   • a escolha do nível com histerese (sobe no limite, só volta 10% antes dele) e a grade da câmera (troca de quadrado só passando a folga);
//   • na Lagoa: as plantas além da faixa da vegetação viram IMPOSTORES (1 malha por espécie, corte por alfa, a foto com cor e com vãos);
//   • as células separadas planta a planta: cada planta em um nível só (as contas fecham) e, com a câmera parada, nada é refeito;
//   • os semáforos por poste: só os perto vão para a placa, e a lente acesa é cortada no mesmo raio;
//   • no voo à noite: nenhuma poça de poste acendendo por pedaço e o campo de luz do chão desligado — os pontos do CityLights seguram a cidade.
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
                // (a casa da espécie no atlas: GRID × GRID fotos de B.size px)
                const px = await palm.texture.readPixels(), G = ImpostorBank.GRID, S = B.size * G, x0 = (palm.slot % G) * B.size, y0 = Math.floor(palm.slot / G) * B.size;
                let opaque = 0, lum = 0;
                for (let y = y0; y < y0 + B.size; y++) for (let x = x0; x < x0 + B.size; x++) { const i = (y * S + x) * 4; if (px[i + 3] > 127) { opaque++; lum += px[i] + px[i + 1] + px[i + 2]; } }
                tex = { fill: opaque / (B.size * B.size), lum: opaque ? lum / opaque / 3 : 0 };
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
            const m = palm && palm.mesh, kind = palm && [...B.types.entries()].find(([, t]) => t === palm)[0];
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
        // ------------------------------------------------------------------ semáforos no Centro
        await page.evaluate(() => { const p = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(p.x, 0, p.z)); game.camera.snapTo(game.player.position); });
        await gameWait(page, 2, 200000);
        const sg = await page.evaluate(() => {
            const SP = game.gameEngine.world.signalProps;
            if (!SP || !SP._lod) return null;
            let total = 0, drawn = 0, far = 0;
            const cam = game.scene.activeCamera.globalPosition, cut = LensGrid.cut.r;
            for (const e of SP._lod) {
                total += e.src.length >> 4;
                drawn += e.mesh.isVisible ? e.mesh.thinInstanceCount : 0;
                const buf = e.mesh._thinInstanceDataStorage.matrixData;
                if (e.mesh.isVisible) for (let i = 0; i < e.mesh.thinInstanceCount; i++) if (Math.hypot(buf[i * 16 + 12] - LensGrid.cut.x, buf[i * 16 + 14] - LensGrid.cut.z) > cut + 0.01) far++;
            }
            return { total, drawn, far, cut: Math.round(cut) };
        });
        c.ok(sg && sg.drawn < sg.total * 0.5 && sg.far === 0 && sg.cut > 20,
            `semáforos por poste: ${sg && sg.drawn} de ${sg && sg.total} peças na placa, nenhuma além do LOD4 (${sg && sg.cut} m, o mesmo corte das lentes): ${sg && sg.far}`);

        // ------------------------------------------------------------------ voo à noite: as luzes do chão saem todas, os pontos seguram a cidade
        await page.evaluate(() => {
            game.dayNight.hour = 21.5; game.dayNight.apply();
            const p = game.choppers.find((q) => q.isPlane && q.M.id === 'jato');
            p.home = { x: Airport.RUNWAY.x0 + 8, z: Airport.RUNWAY.z, heading: Math.PI / 2, model: 'jato' }; p.revive(); p.rented = true;
            game.player.teleport(new BABYLON.Vector3(p.position.x, 0, p.position.z + 4)); game.player.action = null; game._boardChopper(p);
            const c = CityGrid.center(); window.__p = p;
            p.position.x = c.x - 300; p.position.z = c.z; p.heading = Math.PI / 2; p.onGround = false; p.state = 'flying'; p.vy = 0; p.v = 50;
        });
        for (let i = 0; i < 3; i++) {
            await page.evaluate(() => { const q = window.__p; q.y = Relief.at(q.position.x, q.position.z) + 160; q.vy = 0; q.pitch = 0; q.v = 50; });
            await gameWait(page, 1, 100000);
        }
        const fl = await page.evaluate(() => {
            const pools = game.scene.meshes.filter((m) => /^(lampGlow|bairroGlow)/.test(m.name));
            return { air: AirLod.active, glow: AirLod.R.glow, pools: pools.length, lit: pools.filter((m) => m.layerMask !== 0 && m.isEnabled() && m.isVisible).length,
                field: NightLights.P ? NightLights.P.w : 0, points: !!(CityLights.mesh && CityLights.on) };
        });
        c.ok(fl.air && fl.glow < 0 && fl.pools > 0 && fl.lit === 0, `no voo, nenhuma poça de poste acesa por pedaço: ${fl.lit} de ${fl.pools} (faixa glow ${fl.glow})`);
        c.ok(fl.field === 0 && fl.points, `no voo, o campo de luz do chão sai (força ${fl.field}) e os pontos de luz de todos os postes seguram a cidade (${fl.points})`);
        const wl = await page.evaluate(() => {
            const L = Array.from(WindowLights.lod), C = Config.light.windowsLod;
            const eff = (name) => game.scene.materials.filter((m) => m.getEffect && m.getEffect() && m.getEffect().isReady()
                && m.getEffect().getUniformNames && m.getEffect().getUniformNames().includes(name)).length;
            // (the walls and the shops have shaders of their own, with the same curve written into them: WindowLights.fallGlsl)
            const curve = WindowLights.fallGlsl().trim(), near = game.scene.materials.filter((m) => m.getEffect && m.getEffect() && m.getEffect().isReady() && (m.getEffect().fragmentSourceCode || '').includes('winFall('));
            return { L, C, near: near.length, walls: near.filter((m) => !/^shop/.test(m.name)).length, curve, far: eff('fwL') };
        });
        c.ok([wl.C.near, wl.C.far, wl.C.dim, wl.C.blur].every((v, i) => Math.abs(wl.L[i] - v) < 1e-4) && wl.L[2] < 1 && wl.L[3] > 0,
            `janelas apagam e desfocam com a distância (de ${wl.L[0]} a ${wl.L[1]} m, brilho ×${wl.L[2]}, desfoque ${wl.L[3]})`);
        c.ok(wl.walls > 0 && wl.near > wl.walls && wl.far > 0 && wl.curve.includes(`mix(1.0, ${wl.C.dim.toFixed(3)}, smoothstep(${wl.C.near.toFixed(3)}, ${wl.C.far.toFixed(3)}, d))`),
            `a mesma curva nas janelas de perto (${wl.walls} materiais), nas lojas (${wl.near - wl.walls}) e nos prédios distantes (${wl.far})`);
        c.ok(errors.length === 0, `sem erros (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
