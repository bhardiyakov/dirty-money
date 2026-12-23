// SOMBRA DO SOL (src/gfx/SunShadow.ts) E O AR (src/gfx/Atmosphere.ts): a janela anda de texel em texel e cresce com a altitude, fora dela
// não há sombra (o risco escuro que atravessava as quadras na vista aérea), o mapa parado não é refeito, e o céu, a névoa e o mar ao
// longe chegam à mesma cor no horizonte.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'sombra_ar',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=medium', width: 640, height: 360 });
        page.setDefaultTimeout(0);
        const r = await page.evaluate(async () => {
            Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; if (game.autoQuality) game.autoQuality.off = true;
            const ge = game.gameEngine, sg = ge.shadowGenerator, S = SunShadow, sc = game.scene, eng = sc.getEngine(), next = () => new Promise((f) => setTimeout(f, 0));
            game.dayNight.hour = 10; game.player.teleport(new BABYLON.Vector3(-150, 0, -60)); game.camera.snapTo(game.player.position);
            for (let i = 0; i < 20; i++) { game._dt = 1 / 30; game._update(1 / 30); sc.render(); await next(); }
            eng.stopRenderLoop();
            const cam = new BABYLON.FreeCamera('t', new BABYLON.Vector3(-150, 3, -90), sc), out = {};
            cam.minZ = 0.5; cam.maxZ = 2500; sc.activeCamera = cam;
            const F = new BABYLON.Vector3(-150, 0, -60), G = { x: 64, z: 64 }, sm = sg.getShadowMap();
            const fit = (x, y) => { cam.position.y = y; cam.computeWorldMatrix(true); F.x = x; S.fit(ge.sun, sg, F, 80, cam); };

            // 1) texel: andando 3 m em passos de 7 cm, o centro (nos eixos da luz) só cai em múltiplos do texel
            let off = 0, steps = new Set();
            for (let i = 0; i < 43; i++) {
                fit(-150 + i * 0.07, 3);
                const t = 2 * S.half / sg.mapSize, u = BABYLON.Vector3.Dot(S._center, S._right) / t, v = BABYLON.Vector3.Dot(S._center, S._up) / t;
                off = Math.max(off, Math.abs(u - Math.round(u)), Math.abs(v - Math.round(v))); steps.add(Math.round(u) + ',' + Math.round(v));
            }
            out.snap = { off, steps: steps.size };
            // 2) janela pela altitude, sem ficar trocando na mesma altura; a torre mais alta e o chão da borda cabem no fundo, com qualquer sol
            S.half = 0; fit(-150, 3); out.street = S.half; fit(-150, 110); out.air = S.half;
            const seen = new Set(); for (let i = 0; i < 40; i++) { fit(-150, 110 + Math.sin(i) * 4); seen.add(S.half); } out.sizes = seen.size;
            out.depth = [[0.6, -0.5, -0.45], [0.6, -2.2, -0.45]].map((d) => {
                const keep = S.dir.clone(); S.dir.copyFromFloats(...d).normalize(); fit(-150, 3);
                const at = (x, y, z) => { const p = BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(x, y, z), sg.getTransformMatrix()); return p; }, C = S._center, h = S.half * 0.95, L = Math.hypot(S.dir.x, S.dir.z);
                sg._currentRenderId = -1; ge.sun.forceProjectionMatrixCompute();
                const far = at(C.x + S.dir.x / L * h, C.y, C.z + S.dir.z / L * h), top = at(C.x, C.y + 190, C.z);
                const ok = Math.abs(far.z) < 1 && Math.abs(top.z) < 1, bias = sg.bias * (ge.sun.shadowMaxZ - ge.sun.shadowMinZ);
                S.dir.copyFrom(keep); return { ok, bias: +bias.toFixed(3) };
            });
            // 3) mapa parado: com tudo quieto o alvo não é redesenhado; mexeu a janela, é na hora
            game.vehicleManager.vehicles.forEach((v) => v.phys && v.phys.setLinearVelocity(BABYLON.Vector3.Zero()));
            let n = 0; const o = sm.onBeforeRenderObservable.add(() => n++), T = new BABYLON.Vector3(-150, 0, -60);
            const frame = async () => { ge.update(0, T, G, T); sc.render(); await next(); };
            for (let i = 0; i < 6; i++) await frame();
            n = 0; for (let i = 0; i < 12; i++) await frame(); out.still = n;
            n = 0; for (let i = 0; i < 6; i++) { T.x += 3; await frame(); } out.moving = n; out.every = sm.refreshRate;
            sm.onBeforeRenderObservable.remove(o);

            // 4) a foto: do alto, sombra preta e sem sombra só podem diferir DENTRO da janela
            const shot = async (d) => { sg.setDarkness(d); for (let i = 0; i < 3; i++) { ge.update(0, F, G, F); SurfaceLook.update(game); sc.render(); if (i < 2) await next(); } return eng.readPixels(0, 0, eng.getRenderWidth(), eng.getRenderHeight()); };      // (lê antes de devolver o quadro: depois o navegador limpa a tela)
            F.x = -150; cam.position.set(-150, 330, -61); cam.setTarget(new BABYLON.Vector3(-150, 0, -60)); cam.computeWorldMatrix(true); S.half = 0;
            const W = eng.getRenderWidth(), H = eng.getRenderHeight(), a = await shot(0), b = await shot(1), M = BABYLON.Matrix.Identity(), VP = new BABYLON.Viewport(0, 0, W, H), P = cam.getTransformationMatrix();
            let inside = 0, outside = 0;
            for (let y = 2; y < H; y += 5) for (let x = 2; x < W; x += 5) {
                const k = (y * W + x) * 4, d = Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]);
                if (d < 24) continue;
                const p0 = BABYLON.Vector3.Unproject(new BABYLON.Vector3(x, H - y, 0), W, H, M, cam.getViewMatrix(), cam.getProjectionMatrix()), p1 = BABYLON.Vector3.Unproject(new BABYLON.Vector3(x, H - y, 1), W, H, M, cam.getViewMatrix(), cam.getProjectionMatrix());
                const g = p0.add(p1.subtract(p0).scale(p0.y / (p0.y - p1.y))).subtract(S._center), u = BABYLON.Vector3.Dot(g, S._right), v = BABYLON.Vector3.Dot(g, S._up);
                if (Math.hypot(u, v) < S.half * 1.15) inside++; else outside++;
            }
            out.mask = { inside, outside, half: S.half };
            sg.setDarkness(0.4);

            // 5) horizonte: céu → névoa → mar sem degrau (à beira d'água, olhando para o mar aberto)
            const sky = SkyDome.frame; SkyDome.frame = (g, q) => sky.call(SkyDome, g, sc.activeCamera === cam ? cam : q);
            cam.position.set(300, 4, -1000); cam.setTarget(new BABYLON.Vector3(300, 4, -2000)); cam.fov = 0.3;
            game.camera._applyFog(); for (let i = 0; i < 3; i++) { SurfaceLook.update(game); sc.render(); if (i < 2) await next(); }
            const px = await eng.readPixels(0, 0, W, H), col = (y) => { let s = 0; for (let x = 0; x < W; x += 8) { const k = (y * W + x) * 4; s += px[k] * 0.3 + px[k + 1] * 0.59 + px[k + 2] * 0.11; } return s / Math.ceil(W / 8); };
            let jump = 0; for (let y = 1; y < H; y++) jump = Math.max(jump, Math.abs(col(y) - col(y - 1)));
            out.sea = { jump: +jump.toFixed(1), sky: +col(H - 5).toFixed(0), low: +col(5).toFixed(0) };
            out.fog = { d: sc.fogDensity, same: SkyDome.hor.every((v, i) => Math.abs(v - [sc.fogColor.r, sc.fogColor.g, sc.fogColor.b][i]) < 0.01) };
            return out;
        });
        c.note(JSON.stringify(r));
        c.ok(r.snap.off < 0.01 && r.snap.steps > 5, `a janela anda de texel em texel (${r.snap.steps} posições, resto ${r.snap.off.toFixed(4)})`);
        c.ok(r.street < 100 && r.air > r.street * 1.5 && r.sizes === 1, `janela de ${r.street} m na rua e ${r.air.toFixed(0)} m a 110 m de altura, estável`);
        c.ok(r.depth.every((d) => d.ok && d.bias > 0.08 && d.bias < 0.4), `topo das torres e chão da borda cabem no fundo, com sol baixo e alto (folga ${r.depth.map((d) => d.bias).join(' / ')} m)`);
        c.ok(r.still <= 2 && r.moving >= Math.floor(6 / r.every) - 1 && r.moving > 0, `mapa parado não é refeito (${r.still} em 12 quadros), andando é (${r.moving} em 6)`);
        c.ok(r.mask.inside > 20 && r.mask.outside === 0, `sombra só dentro da janela: ${r.mask.inside} amostras dentro, ${r.mask.outside} riscos fora`);
        c.ok(r.sea.jump < 14 && r.sea.sky > r.sea.low, `o mar encontra o céu sem linha: maior degrau ${r.sea.jump}/255`);
        c.ok(r.fog.same && r.fog.d <= -1000 && r.fog.d > -1100, 'a base do céu tem a cor da névoa');
        c.noErrors(errors, 'sombra_ar');
        await close();
    },
};
