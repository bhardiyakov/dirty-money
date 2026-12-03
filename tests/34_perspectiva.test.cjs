// A CÂMERA DE 3ª PESSOA OFICIAL e o HORIZONTE (core/camera.js, lod/Horizon.js, lod/AirLod.js, core/Spatial.js): lá fora a única câmera
// é a de 3ª pessoa em perspectiva, baixa o bastante para o horizonte aparecer na tela. A névoa termina no horizonte do aparelho (o do
// nível gráfico; o regulador só mexe com placa de vídeo de verdade) e o recorte da câmera logo depois; o raio da VIDA (pessoas,
// trânsito — Config.camera.chase.far) fica menor que ele. Além dele o detalhe sai por faixas (DetailCuller), o mapa de longe (FarProxy)
// cobre até o horizonte e o render busca as malhas com faixa num anel até a faixa das grandes (RenderCuller.ringR). A câmera não
// atravessa parede (colisão: CompassCamera._collide) e a mira acha o chão — acima do horizonte, um ponto a Aim.FAR m do jogador.
// Os parâmetros da câmera alta de antes (?cam=ortho, ?ape=alto, ?persegue=0) não existem mais; nos interiores pintados, a de cima.
const { boot, gameWait, leave } = require('./lib.cjs');

module.exports = {
    name: 'perspectiva',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { outside: false, query: 'cam=ortho&ape=alto&persegue=0' });
        const inside = await page.evaluate(() => ({ flat: game.camera.flat, i3d: Interiors.is3d, chase: game.camera.chase }));
        c.ok(inside.i3d ? !inside.flat : inside.flat && inside.chase === 0, `nos interiores: ${inside.i3d ? 'a sala 3D com a de 3ª pessoa' : 'a câmera de cima'} (${JSON.stringify(inside)})`);
        await leave(page);
        await page.evaluate(() => { Tutorial.skip(); game.gps = null; game.player.invulnerable = true; game.player.weapon = 'none'; });
        // (o mapa de longe é montado em fatias logo depois da carga: o horizonte inteiro vale quando ele fica pronto)
        await page.waitForFunction(() => Horizon.proxyReady && AirLod._groundOn, null, { timeout: 120000 }).catch(() => {});
        await gameWait(page, 1);
        const r = await page.evaluate(() => {
            const C = game.camera, cam = C.camera, sc = game.scene, eng = game.gameEngine.engine, W = eng.getRenderWidth(), H = eng.getRenderHeight();
            // o horizonte na tela: o ponto de fuga do chão à frente (1 km adiante, na altura do olho)
            const e = cam.globalPosition, d = cam.getDirection(BABYLON.Axis.Z), l = Math.hypot(d.x, d.z) || 1;
            const hp = BABYLON.Vector3.Project(new BABYLON.Vector3(e.x + d.x / l * 1000, e.y, e.z + d.z / l * 1000), BABYLON.Matrix.IdentityReadOnly, cam.getTransformationMatrix(), new BABYLON.Viewport(0, 0, W, H));
            const g = C.groundHalf();
            return { mode: cam.mode, chase: C.chase, tilted: C.tilted, persp: C.persp, flat: C.flat, tilt: C.tiltDeg, hy: hp.y / H, hz: hp.z,
                fogMode: sc.fogMode, fogD: sc.fogDensity, fogStart: sc.fogStart, fogEnd: sc.fogEnd, maxZ: cam.maxZ, life: Config.camera.chase.far, g,
                hz0: { cur: Horizon.cur, start: Horizon.start, eff: Horizon.effective(), adaptive: Horizon.adaptive, ready: Horizon.proxyReady, R: Object.assign({}, Horizon.R) },
                lod: { ground: AirLod._groundOn, hidden: AirLod.stats.hidden, items: AirLod.stats.items, proxyOn: AirLod.stats.proxyOn, ring: RenderCuller.ringR(cam) } };
        });
        c.ok(r.mode === 0 && r.chase === 1 && r.tilted && r.persp && !r.flat, `lá fora, a câmera de 3ª pessoa em perspectiva — os parâmetros da câmera alta não existem mais (${JSON.stringify({ mode: r.mode, chase: r.chase })})`);
        c.ok(r.tilt < 30 && r.hy > 0.03 && r.hy < 0.6, `o horizonte aparece na tela: a ${(r.hy * 100).toFixed(0)}% do alto (olhar ${r.tilt.toFixed(1)}° abaixo dele)`);
        // (densidade −1000 − n: névoa medida do olho, que para em (100 − n)% — o teto do céu limpo, CompassCamera.haze)
        c.ok(r.fogMode === 3 && r.fogD <= -1000 && r.fogD > -1100 && Math.abs(r.fogEnd / r.hz0.eff - 1) < 0.03 && r.maxZ >= r.fogEnd && r.fogStart < r.fogEnd,
            `a névoa (do olho) termina no horizonte do aparelho: ${r.fogStart.toFixed(0)} → ${r.fogEnd.toFixed(0)} m (Horizon ${r.hz0.eff.toFixed(0)} m, teto ${(100 + r.fogD + 1000).toFixed(0)}%), recorte em ${r.maxZ.toFixed(0)} m`);
        c.ok(!r.hz0.adaptive && r.hz0.cur === r.hz0.start, `no desenho por software o regulador fica parado no começo do nível (${r.hz0.start} m)`);
        c.ok(r.hz0.ready && r.fogEnd > r.life + 40, `o horizonte (${r.fogEnd.toFixed(0)} m) vai além do raio da vida (${r.life} m: pessoas e trânsito)`);
        c.ok(r.g.x === r.g.z && r.g.x <= r.life && r.g.x >= 24, `o chão "vivo" (groundHalf: ${r.g.x.toFixed(0)} m) fica no raio da vida`);
        c.ok(r.hz0.R.fine < r.hz0.R.mid && r.hz0.R.mid <= r.hz0.R.big && r.hz0.R.big <= r.hz0.R.far, `faixas do detalhe crescentes: ${['fine', 'mid', 'big', 'far'].map((k) => k + ' ' + Math.round(r.hz0.R[k])).join(', ')} m`);
        c.ok(r.lod.ground && r.lod.hidden > 0 && r.lod.proxyOn > 0, `no chão, o LOD por distância vale: ${r.lod.hidden} de ${r.lod.items} malhas fora da faixa, ${r.lod.proxyOn} pedaços do mapa de longe`);
        c.ok(r.lod.ring >= Math.min(r.hz0.R.big, r.maxZ) - 1, `o render busca as malhas com faixa até ${r.lod.ring} m (a faixa das grandes: ${Math.round(r.hz0.R.big)} m)`);
        // uma malha grande do anel (além do raio da vida e dentro da faixa dela) entra nas candidatas do render; uma miúda lá longe, não
        const ring = await page.evaluate(() => {
            const cam = game.scene.activeCamera, E = cam.globalPosition, F = Config.camera.chase.far, R = AirLod.R, C = game.renderCuller;
            const dist = (m) => { const b = m.getBoundingInfo().boundingBox, a = b.minimumWorld, z = b.maximumWorld; return Math.hypot(Math.max(a.x - E.x, 0, E.x - z.x), Math.max(a.z - E.z, 0, E.z - z.z)); };
            game.scene.getActiveMeshCandidates(); game.scene.getActiveMeshCandidates(); game.scene.getActiveMeshCandidates();      // (o quadro que varre a área toda)
            const cand = new Set(C.cand.data.slice(0, C.cand.length));
            const big = game.scene.meshes.find((m) => m._lodBand === 'big' && m.layerMask !== 0 && m.isEnabled() && m.isVisible && C.staticSet.has(m) && dist(m) > F + 90 && dist(m) < R.big * 0.85);
            const fine = game.scene.meshes.find((m) => m._lodBand === 'fine' && C.staticSet.has(m) && dist(m) > R.fine * 1.2);
            return { big: big ? { n: big.name, d: Math.round(dist(big)), in: cand.has(big) } : null, fine: fine ? { n: fine.name, d: Math.round(dist(fine)), in: cand.has(fine), mask: fine.layerMask } : null };
        });
        if (ring.big) c.ok(ring.big.in, `malha grande do anel do horizonte entre as candidatas do render (${JSON.stringify(ring.big)})`);
        else c.ok(true, '(nenhuma malha grande entre o raio da vida e a faixa dela aqui)');
        if (ring.fine) c.ok(!ring.fine.in && ring.fine.mask === 0, `detalhe miúdo além da faixa dele fica fora (${JSON.stringify(ring.fine)})`);

        // a mira: o chão sob o mouse volta ao mesmo pixel; apontando para o céu, o ponto fica a Aim.FAR m do jogador, na direção do olhar
        const aim = await page.evaluate(() => {
            const C = game.camera, cam = C.camera, eng = game.gameEngine.engine, W = eng.getRenderWidth(), H = eng.getRenderHeight();
            const cv = eng.getRenderingCanvas(), r = cv.getBoundingClientRect(), cw = cv.clientWidth, ch = cv.clientHeight, y0 = C.lift || 0;
            const ray = game.scene.createPickingRay(cw * 0.8, ch * 0.85, BABYLON.Matrix.Identity(), cam), t = (y0 - ray.origin.y) / ray.direction.y;
            const x = ray.origin.x + ray.direction.x * t, z = ray.origin.z + ray.direction.z * t;
            const p = BABYLON.Vector3.Project(new BABYLON.Vector3(x, y0, z), BABYLON.Matrix.IdentityReadOnly, cam.getTransformationMatrix(), new BABYLON.Viewport(0, 0, W, H));
            const sky = game.aim._groundAt(r.left + cw * 0.5, r.top + 2), P = game.player.position, d = cam.getDirection(BABYLON.Axis.Z);
            const sd = sky ? Math.hypot(sky.x - P.x, sky.z - P.z) : -1, dot = sky ? ((sky.x - P.x) * d.x + (sky.z - P.z) * d.z) / (sd * Math.hypot(d.x, d.z)) : 0;
            return { dx: p.x - W * 0.8, dy: p.y - H * 0.85, sky: sd, dot, FAR: Aim.FAR, ppm: game.aim._pxPerM(), ppmFar: game.aim._pxPerM(sky || P) };
        });
        c.ok(Math.hypot(aim.dx, aim.dy) < 1.5, `o chão sob o mouse volta ao mesmo pixel (${aim.dx.toFixed(2)}, ${aim.dy.toFixed(2)})`);
        c.ok(Math.abs(aim.sky - aim.FAR) < 1 && aim.dot > 0.95, `mira no céu: o ponto a ${aim.sky.toFixed(1)} m do jogador, para onde a câmera olha (${aim.dot.toFixed(2)})`);
        c.ok(aim.ppm > aim.ppmFar * 3, `pixels por metro caem com a distância (perspectiva): ${aim.ppm.toFixed(0)} no jogador, ${aim.ppmFar.toFixed(1)} a ${aim.FAR} m`);

        // COLISÃO: de costas para um prédio, a câmera não entra nele — encosta antes da parede
        const col = await page.evaluate(() => {
            const P = game.player.position;
            const os = CityGrid.obstaclesAround(P.x, P.z, 300).filter((o) => !o.cliff && !o.bridgeRail && o.h > 6 && o.x1 - o.x0 > 8 && o.z1 - o.z0 > 12);
            const free = (x, z) => !CityGrid.obstaclesAround(x, z, 4).some((q) => x > q.x0 - 0.8 && x < q.x1 + 0.8 && z > q.z0 - 0.8 && z < q.z1 + 0.8);
            const o = os.find((q) => free((q.x0 + q.x1) / 2, q.z1 + 1.6) && free((q.x0 + q.x1) / 2, q.z1 + 4));
            if (!o) return null;
            const x = (o.x0 + o.x1) / 2, z = o.z1 + 1.6;
            game.player.teleport(new BABYLON.Vector3(x, 0, z));
            const C = game.camera; FootCamera.yaw = 0; C.userYaw = 0; C.yaw = 0; C.snapTo(game.player.position);      // (olhando para o norte: a câmera fica ao sul dele — dentro do prédio)
            return { o: { x0: o.x0, z0: o.z0, x1: o.x1, z1: o.z1, h: o.h }, x, z };
        });
        if (c.ok(!!col, 'achou um prédio para encostar')) {
            await gameWait(page, 0.8);
            const cr = await page.evaluate((o) => {
                const C = game.camera, p = C.camera.position, top = (typeof Relief !== 'undefined' ? Relief.at((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2) : 0) + o.h;
                return { x: p.x, y: p.y, z: p.z, top, coll: C._coll, inside: p.x > o.x0 && p.x < o.x1 && p.z > o.z0 && p.z < o.z1 && p.y < top, minZ: C.camera.minZ };
            }, col.o);
            c.ok(!cr.inside && cr.coll < 1 && cr.z > col.o.z1 - 0.05, `de costas para a parede, a câmera encosta antes dela (encurtada a ${(cr.coll * 100).toFixed(0)}%, a ${(cr.z - col.o.z1).toFixed(2)} m da parede; recorte perto ${cr.minZ.toFixed(2)} m)`);
        }
        c.noErrors(errors, 'perspectiva');
        await close();
    },
};
