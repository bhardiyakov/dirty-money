// Tiro estilo FPS / 3ª pessoa (combat/Aim.js, core/camera.js ombro, core/FootCamera.js, input/inputManager.js, ui/TouchControls.js):
//   • arma de fogo na mão = câmera de OMBRO: o retículo fica fixo no CENTRO da tela e o tiro vai aonde o centro aponta;
//   • o mouse travado (pointer lock) gira e sobe/desce o olhar; o botão direito / LT / MIRA do celular MIRA (ADS): a câmera chega
//     perto, o campo de visão fecha, o giro fica mais fino e a dispersão cai;
//   • o coice SOBE a mira (spray para segurar puxando para baixo);
//   • celular: o botão ATIRAR atira e, arrastado, gira a câmera — encostado na borda, segue girando;
//   • guardou a arma: a câmera volta à órbita de sempre e o mouse é solto.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'mira_fps',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'touch' });
        await page.evaluate(() => { Tutorial.skip(); Interiors.autoEnter = () => {}; game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 15; game.dayNight.apply(); });
        await gameWait(page, 1);
        await page.evaluate(() => { game.player.weapon = 'pistol'; });
        await gameWait(page, 1.2);

        // 1) ombro ligado e o retículo no centro; o centro da tela aponta para o ponto mirado
        const A = await page.evaluate(() => {
            const a = game.aim, cam = game.scene.activeCamera, cv = game.scene.getEngine().getRenderingCanvas().getBoundingClientRect();
            const tf = a.ret.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/), rad = parseFloat(a.ret.style.width) / 2;
            const at = tf ? Math.hypot(+tf[1] + rad - (cv.left + cv.width / 2), +tf[2] + rad - (cv.top + cv.height / 2)) : 99;
            const f = cam.getDirection(BABYLON.Axis.Z), e = cam.globalPosition, q = a.point3;
            const d = q ? Math.hypot(q.x - e.x, q.y - e.y, q.z - e.z) : 1, dot = q ? ((q.x - e.x) * f.x + (q.y - e.y) * f.y + (q.z - e.z) * f.z) / d : 0;
            const pe = FootCamera.aimPitch * Math.PI / 180;
            return { sh: a.shoulder, fa: FootCamera.aim, k: game.camera._sh, at, dot, pitch: cam.rotation.x - (game.camera._rk || 0), pe };
        });
        c.ok(A.sh && A.fa && A.k > 0.98, `arma na mão: câmera de ombro (${A.k.toFixed(2)})`);
        c.ok(A.at < 1, `retículo fixo no centro da tela (${A.at.toFixed(1)} px)`);
        c.ok(A.dot > 0.995, `o ponto mirado está no raio do centro da tela (${A.dot.toFixed(4)})`);
        c.ok(Math.abs(A.pitch - A.pe) < 0.02, `a câmera olha com o pitch do ombro (${(A.pitch * 57.3).toFixed(1)}° × ${(A.pe * 57.3).toFixed(1)}°)`);

        // 2) mouse travado: o movimento gira e sobe/desce o olhar
        const M = await page.evaluate(() => ({ yaw: game.camera.yaw, pitch: FootCamera.aimPitch, k: Config.camera.shoulder.lockMouse }));
        await page.evaluate(() => { game.input._lockX += 100; game.input._lockY += 40; });
        await gameWait(page, 0.2);
        const M1 = await page.evaluate(() => ({ yaw: game.camera.yaw, pitch: FootCamera.aimPitch }));
        const dyaw = Math.atan2(Math.sin(M1.yaw - M.yaw), Math.cos(M1.yaw - M.yaw)), S = await page.evaluate(() => game.input.lookSens || 1);
        c.ok(Math.abs(dyaw - 100 * M.k * S) < 0.01, `mouse travado: 100 px → giro de ${(dyaw * 57.3).toFixed(1)}° (esperado ${(100 * M.k * S * 57.3).toFixed(1)}°)`);
        c.ok(Math.abs(M1.pitch - M.pitch - 40 * M.k * S * 57.2958) < 0.3, `mouse travado: 40 px para baixo → olha ${(M1.pitch - M.pitch).toFixed(1)}° mais para baixo`);

        // 3) MIRA (ADS): mais perto, campo de visão fechado, giro mais fino, dispersão menor com o tempo
        const H = await page.evaluate(() => {
            const cam = game.scene.activeCamera, P = game.player.position, e = cam.globalPosition;
            return { fov: cam.fov, d: Math.hypot(e.x - P.x, e.z - P.z), spread: game.aim.spreadMul(), look: game.aim.lookMul() };
        });
        await page.evaluate(() => { game.input.mouseAim = true; });
        await gameWait(page, 1.4);
        const D = await page.evaluate(() => {
            const cam = game.scene.activeCamera, P = game.player.position, e = cam.globalPosition;
            return { ads: game.camera.ads, fov: cam.fov, d: Math.hypot(e.x - P.x, e.z - P.z), spread: game.aim.spreadMul(), look: game.aim.lookMul(), heading: game.player.aimHeading != null };
        });
        c.ok(D.ads && D.fov < H.fov * 0.85, `mirando: o campo de visão fecha (${(H.fov * 57.3).toFixed(0)}° → ${(D.fov * 57.3).toFixed(0)}°)`);
        c.ok(D.d < H.d - 0.5, `mirando: a câmera chega perto do ombro (${H.d.toFixed(2)} → ${D.d.toFixed(2)} m)`);
        c.ok(D.look < H.look && D.spread < H.spread * 0.6, `mirando: giro mais fino (${D.look}) e tiro firme (dispersão ×${(D.spread / H.spread).toFixed(2)})`);
        c.ok(D.heading, 'mirando: o corpo vira para a mira');

        // 4) o coice sobe a mira (spray)
        const R = await page.evaluate(async () => {
            const p0 = FootCamera.aimPitch;
            for (let i = 0; i < 10; i++) game.aim.onShot('smg');
            await new Promise((r) => setTimeout(r, 600));
            return { p0, p1: FootCamera.aimPitch };
        });
        await gameWait(page, 0.5);
        const R1 = await page.evaluate(() => FootCamera.aimPitch);
        c.ok(R1 < R.p0 - 1.5, `rajada de 10 tiros: a mira sobe ${(R.p0 - R1).toFixed(1)}°`);
        await page.evaluate(() => { game.input.mouseAim = false; });

        // 5) celular: ATIRAR arrastado gira a câmera; na borda, segue girando
        const T = await page.evaluate(() => {
            const sl = game.touch._slotsFor('foot'), i = sl.findIndex((s) => s && s.type === 'fire');
            const el = game.touch.btns[i], r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            const y0 = game.camera.yaw;
            game.touch._fireStart(el, { clientX: cx, clientY: cy });
            game.touch._fireMove({ clientX: cx + 30, clientY: cy });
            return { i, y0, cx, cy, R: game.touch._fire.R, shown: game.touch.shown };
        });
        await gameWait(page, 0.2);
        const T1 = await page.evaluate(() => game.camera.yaw);
        await page.evaluate((t) => { game.touch._fireMove({ clientX: t.cx + t.R * 2.2, clientY: t.cy }); }, T);
        await gameWait(page, 0.6);
        const T2 = await page.evaluate(() => game.camera.yaw);
        await gameWait(page, 0.4);
        const T3 = await page.evaluate(() => { const y = game.camera.yaw; game.touch._fireEnd(game.touch.btns[0]); return { y, space: game.input.keys[' '] }; });
        const w = (a) => Math.atan2(Math.sin(a), Math.cos(a));
        c.ok(T.i === 0, `celular: ATIRAR é o botão principal analógico (slot ${T.i})`);
        c.ok(w(T1 - T.y0) > 0.1, `celular: arrastar o dedo no ATIRAR gira a câmera (${(w(T1 - T.y0) * 57.3).toFixed(1)}°)`);
        c.ok(w(T3.y - T2) > 0.1, `celular: o dedo além da borda do ATIRAR segue girando (${(w(T3.y - T2) * 57.3).toFixed(1)}° em 0,4 s)`);

        // 5b) atirando, o corpo NUNCA vira para trás: alguém atrás da câmera (a projeção o espelha no meio da tela) não é alvo, o tiro
        //     sai para onde a câmera olha e o corpo fica de frente para ela — mesmo girando a câmera 180°
        const B = await page.evaluate(async () => {
            const p = game.player, P = p.position, cy = game.camera.yaw, w = (a) => Math.atan2(Math.sin(a), Math.cos(a));
            const n = game.npcManager.npcs.find((q) => q.alive && q.position);
            const keep = n ? { x: n.position.x, z: n.position.z } : null;
            if (n) { n.position.x = P.x - Math.sin(cy) * 7; n.position.z = P.z - Math.cos(cy) * 7; }      // 7 m atrás, na linha da câmera
            await new Promise((r) => setTimeout(r, 300));
            const tgt = game.aim.target === n;
            const out = { tgt, shots: [] };
            for (let i = 0; i < 6; i++) {
                game._fireCd = 0; game.reloading = 0;
                game._onAttack('shoot');
                out.shots.push(Math.abs(w(p.root.rotation.y - game.camera.yaw)));
                await new Promise((r) => setTimeout(r, 60));
            }
            // o ponto mirado colado ao lado/atrás dele (parede rente, embaixo de uma palafita): o tiro sai reto para a frente
            const A = game.aim, cyy = game.camera.yaw;
            A.point3 = { x: P.x - Math.sin(cyy) * 0.6, y: 1, z: P.z - Math.cos(cyy) * 0.6 };
            out.back = Math.abs(w(A.shotAngle(P.x, P.z, p.root.rotation.y) - cyy));
            game.camera.turn(Math.PI);
            await new Promise((r) => setTimeout(r, 900));
            out.turned = Math.abs(w(p.root.rotation.y - game.camera.yaw));
            out.aimRun = p.aimRun;
            if (n && keep) { n.position.x = keep.x; n.position.z = keep.z; }
            return out;
        });
        c.ok(!B.tgt, 'quem está atrás da câmera não vira alvo (não é espelhado no centro da tela)');
        c.ok(Math.max(...B.shots) < 0.65, `atirando: o corpo fica para onde a câmera olha (desvio máx. ${(Math.max(...B.shots) * 57.3).toFixed(0)}°)`);
        c.ok(B.back < 0.01, `ponto mirado atrás dele: o tiro sai para onde a câmera olha (${(B.back * 57.3).toFixed(0)}°)`);
        c.ok(B.turned < 0.2 && B.aimRun, `câmera girada 180°: o corpo vira junto, de frente para ela (${(B.turned * 57.3).toFixed(0)}°), e ainda corre do quadril`);

        // 6) guardou a arma: volta a órbita e o mouse é solto
        await page.evaluate(() => { game.player.weapon = 'none'; });
        await gameWait(page, 1.2);
        const O = await page.evaluate(() => ({ sh: game.aim.shoulder, fa: FootCamera.aim, k: game.camera._sh, lock: game.input.wantLock }));
        c.ok(!O.sh && !O.fa && O.k < 0.02 && !O.lock, `sem arma: a câmera volta à órbita (${O.k.toFixed(3)}) e o mouse fica solto`);

        c.noErrors(errors, 'mira_fps');
        await close();
    },
};
