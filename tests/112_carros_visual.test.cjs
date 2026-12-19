// ACABAMENTO DOS CARROS 3D (render/CarLook.js + art/CarArt3D.js): materiais e texturas COMPARTILHADOS, LOD por distância, sombra de
// contato com os pneus e a telemetria.
//   • uma textura de ambiente (cubo) e uma de detalhe para todos os carros, assadas na abertura; nada é criado durante o jogo;
//   • poucos materiais e um desenho por modelo, por mais carros que entrem (instâncias);
//   • LOD: o carro do jogador é sempre 0; perto 0, meia distância 1, longe 2 — o nível vai na instância e o carro longe anima a
//     suspensão a cada 3 quadros;
//   • o cubo está de pé (o +Y é só céu, o −Y só chão) e a conta do relevo aponta o normal para fora do morro;
//   • a sombra de contato leva os pneus de cada carro; a telemetria fecha com as contagens.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'carros_visual',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; game.player.invulnerable = true;
            Config.time.cycleSeconds = 1e12; game.dayNight.hour = 15; game.dayNight.apply();
            if (game.autoQuality) game.autoQuality.off = true;
        });
        await gameWait(page, 1, 120000);

        // 1) o que é compartilhado, com o trânsito de sempre e depois com +30 carros
        const A = await page.evaluate(() => {
            const sc = game.scene, T = game.traffic;
            const before = { tex: sc.textures.length, mats: sc.materials.length };
            for (let i = 0; i < 30; i++) T._spawnCar('drive', null, T.ring(15, 80));
            return { before, faces: CarLook.envFaces ? CarLook.envFaces.length : 0, bump: CarLook.checkBump(), bakeMs: CarLook.bakeMs };
        });
        await gameWait(page, 1.5, 200000);
        const B = await page.evaluate(() => {
            const sc = game.scene, c = CarArt3D.count();
            const envs = sc.textures.filter((t) => /^carEnv(Cube|Blur)$/.test(t.name)).length, det = sc.textures.filter((t) => t.name === 'carDetail').length;
            const carMeshes = sc.meshes.filter((m) => /^car3d_/.test(m.name) && m.isVisible);
            const mats = new Set(carMeshes.map((m) => m.material && m.material.uniqueId));
            const eff = CarArt3D.material.getEffect();
            // (só o que é dos carros: o resto do mundo carrega e descarrega pedaços enquanto o jogo anda)
            const tex0 = sc.textures.filter((t) => /^car/i.test(t.name)).length, mat0 = sc.materials.filter((m) => /^car/i.test(m.name)).length;
            return { c, envs, det, carMats: mats.size, meshes: carMeshes.length, ready: !!(eff && eff.isReady()), tex0, mat0,
                sameEnv: CarArt3D.material._textures.envMap === CarLook.env && CarArt3D.materialAir._textures.envMap === CarLook.env && CarArt3D.material._textures.envBlur === CarLook.envBlur };
        });
        c.ok(B.envs === 2 && B.det === 1 && B.sameEnv, `ambiente (nítido + pré-filtrado) e detalhe, os mesmos para todos (${B.envs} + ${B.det}), assados em ${Math.round(A.bakeMs)} ms`);
        c.ok(B.ready, 'o shader dos carros compila com o acabamento novo');
        c.ok(B.c.cars >= 10 && B.carMats === 1 && B.c.calls <= B.meshes && B.c.calls < B.c.cars,
            `${B.c.cars} carros na tela em ${B.c.calls} desenhos (um por modelo) e ${B.carMats} material`);

        // 2) nada nasce no quadro: texturas e materiais estáveis enquanto o trânsito anda
        await gameWait(page, 2, 200000);
        const C = await page.evaluate(() => ({ tex: game.scene.textures.filter((t) => /^car/i.test(t.name)).length, mats: game.scene.materials.filter((m) => /^car/i.test(m.name)).length }));
        c.ok(C.tex === B.tex0 && C.mats === B.mat0, `os carros não criam textura nem material durante o jogo (texturas ${B.tex0} → ${C.tex}, materiais ${B.mat0} → ${C.mats})`);

        // 3) orientação: o cubo de pé e o relevo para fora
        const D = await page.evaluate(() => {
            const F = CarLook.envFaces, all = (f, fn) => { for (let i = 0; i < F[f].length; i += 4) if (!fn(F[f], i)) return false; return true; };
            return { upSky: all(2, (d, i) => d[i] === 0 && d[i + 2] === 0), downGround: all(3, (d, i) => d[i + 2] === 255),
                sideBld: F[4].some((v, i) => i % 4 === 0 && v > 0) };
        });
        c.ok(A.faces === 6 && D.upSky && D.downGround && D.sideBld, 'cubo de ambiente de pé: o +Y só céu, o −Y só chão, prédios no horizonte');
        c.ok(A.bump, 'relevo por gradiente de superfície: o normal aponta para fora do morro (sem mapa invertido)');

        // 4) LOD: limiares, o jogador sempre 0, o nível gravado na instância e o carro longe animando a cada 3 quadros
        const E = await page.evaluate(() => {
            const L = CarLook, sav = [L.LOD_NEAR, L.LOD_MID];
            const near = L.lodOf(10 * 10, false), mid = L.lodOf(50 * 50, false), far = L.lodOf(200 * 200, false), hero = L.lodOf(500 * 500, true);
            // todos longe: só o carro do jogador fica no 0
            const P = game.player.position, d = (v) => Math.hypot(v.position.x - P.x, v.position.z - P.z);
            const car = game.vehicleManager.vehicles.filter((v) => v.visual && v.visual.kind === 'car' && !v.isBike && v.visual.visible).sort((a, b) => d(a) - d(b))[0];
            game.player.setVisible(false); car.setControlled(true); game.activeCar = car; game.mode = 'car';
            L.LOD_NEAR = 0; L.LOD_MID = 0;
            CarArt3D.flush();
            const counts = L.counts.slice(), heroLod = car.visual._lod;
            let tagged = 0;
            for (const id in CarArt3D._models) { const m = CarArt3D._models[id]; for (let i = 0; i < m.n; i++) if (m.inst[i * CarArt3D.STRIDE + 6] >= 2048) tagged++; }
            L.LOD_NEAR = sav[0]; L.LOD_MID = sav[1];
            const other = [...CarArt3D.live].find((a) => a.kind === 'car' && a._lod === 2);
            let skips = 0;
            if (other) {
                const s0 = other._skip || 0;
                other._skip = 0; other._accDt = 0; other._px = other.x; other._pz = other.z;
                const p0 = other.pitch, v0 = other._vp; other._vp = 1;
                other.animate(1 / 60, -20, 0, 0); const a1 = other._vp;
                other.animate(1 / 60, -20, 0, 0); const a2 = other._vp;
                other.animate(1 / 60, -20, 0, 0); const a3 = other._vp;
                skips = (a1 === 1 && a2 === 1 && a3 !== 1) ? 1 : 0;
                other.pitch = p0; other._vp = v0; other._skip = s0;
            }
            car.setControlled(false); game.activeCar = null; game.mode = 'player'; game.player.setVisible(true);
            return { near, mid, far, hero, counts, heroLod, tagged, skips, sum: counts[0] + counts[1] + counts[2], cars: CarArt3D.count().cars };
        });
        c.ok(E.near === 0 && E.mid === 1 && E.far === 2 && E.hero === 0, `limiares do LOD: 10 m → ${E.near}, 50 m → ${E.mid}, 200 m → ${E.far}, o jogador a 500 m → ${E.hero}`);
        c.ok(E.heroLod === 0 && E.counts[0] >= 1 && E.counts[2] >= 1 && E.tagged >= E.counts[2],
            `tudo longe: o carro do jogador fica no LOD 0, ${E.counts[2]} no 2 (${E.tagged} instâncias marcadas)`);
        c.ok(E.skips === 1, 'o carro longe (LOD 2) integra a suspensão só no 3º quadro, com o tempo somado');

        // 5) sombra de contato com os pneus e a telemetria
        await gameWait(page, 0.5, 100000);
        const F = await page.evaluate(() => {
            const C = CarArt3D._ct, M = C ? C.mat : null, ok = [];
            for (let i = 0; C && i < C.n; i++) { const o = i * 16; ok.push(M[o + 4] >= 0 && M[o + 4] < 1 && M[o + 6] > 0 && M[o + 6] < 1 && M[o + 5] > 0 && M[o + 7] > 0); }
            const t = CarLook.telemetry();
            return { n: C ? C.n : 0, good: ok.filter(Boolean).length, t, line: CarLook.hudLine() };
        });
        c.ok(F.n >= 5 && F.good === F.n, `sombra de contato: ${F.n} carros, todos com os pneus no lugar (${F.good})`);
        const t = F.t;
        c.ok(t.cars >= 5 && t.lod.length === 3 && t.carDraws >= 1 && t.carMaterials <= 3 && t.sharedTextures === 3 && t.sharedKB > 0 && /LOD/.test(F.line),
            `telemetria: ${F.line}`);
        c.ok(errors.length === 0, `sem erros de JS (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
