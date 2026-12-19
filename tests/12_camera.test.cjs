// Câmera 360° (CompassCamera.turn, Game._look): o botão direito do mouse arrastando (com arma de fogo na mão ele é a mira — aí o do meio
// arrastando gira), o analógico direito (a não ser mirando com LT) e dois dedos torcidos no celular. A pé ela fica
// para onde foi girada e o andar segue a tela; dirigindo, girar toma a câmera (o giro do veículo não soma) e ela volta para trás dele
// depois de um tempo sem mexer; nos interiores, norte.
const { boot, gameWait, leave } = require('./lib.cjs');

module.exports = {
    name: 'camera',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { outside: false });      // (a câmera de 3ª pessoa: a única lá fora — 34_perspectiva, 43_camera3p)
        // lat: distância (m) do centro da tela ao eixo do veículo dirigido — olhando em volta, ele não sai do meio
        const cam = () => page.evaluate(() => {
            const C = game.camera, v = game.mode === 'car' && game.activeCar, f = v && v.fwdToRef(new BABYLON.Vector3());
            const lat = v ? Math.abs((C.target.x - v.position.x) * f.z - (C.target.z - v.position.z) * f.x) / (Math.hypot(f.x, f.z) || 1) : 0;
            return { yaw: C.yaw, user: C.userYaw, look: C.lookYaw, cy: CompassCamera.yaw, flat: C.flat, lat };
        });
        const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
        const K = await page.evaluate(() => ({ mouse: Config.camera.lookMouse, pad: Config.camera.lookPad }));
        // arrasto do mouse com um botão (o centro da tela é o jogo)
        const drag = async (button, dx) => {
            await page.mouse.move(640, 300); await page.mouse.down({ button });
            for (let i = 1; i <= 8; i++) await page.mouse.move(640 + (dx * i) / 8, 300);
            await page.mouse.up({ button });
            await gameWait(page, 0.15);
        };
        await page.evaluate(() => { Tutorial.skip(); game.gps = null; game.player.invulnerable = true; game.player.weapon = 'none'; });

        // 1) dentro da safe house: na sala 3D (art/Interior3D.js) a câmera gira como na rua; na sala pintada, norte em cima
        const in0 = await cam(), i3 = await page.evaluate(() => Interiors.is3d);
        await drag('right', 200);
        const in1 = await cam();
        if (i3) c.ok(!in0.flat && Math.abs(wrap(in1.yaw - in0.yaw) - 200 * K.mouse) < 0.08, `na sala 3D, a câmera gira (${(wrap(in1.yaw - in0.yaw) * 57.3).toFixed(0)}°)`);
        else c.ok(in0.flat && Math.abs(in1.yaw) < 1e-6 && Math.abs(in1.user) < 1e-6, `nos interiores, norte em cima (giro ${in1.yaw.toFixed(3)})`);
        await leave(page);
        await gameWait(page, 0.5);

        // 2) a pé: botão direito arrastando gira (+ = para a direita) e fica; o do meio também
        const a0 = await cam();
        await drag('right', 200);
        const a1 = await cam();
        c.ok(Math.abs(wrap(a1.yaw - a0.yaw) - 200 * K.mouse) < 0.05 && Math.abs(a1.cy - a1.yaw) < 1e-6, `botão direito arrastando 200 px gira ${(wrap(a1.yaw - a0.yaw) * 57.3).toFixed(0)}° (esperado ${(200 * K.mouse * 57.3).toFixed(0)}°)`);
        await gameWait(page, 1);
        const a2 = await cam();
        c.ok(Math.abs(wrap(a2.yaw - a1.yaw)) < 0.01, 'a pé, a câmera fica para onde foi girada');
        await drag('middle', -100);
        const a3 = await cam();
        c.ok(Math.abs(wrap(a3.yaw - a2.yaw) + 100 * K.mouse) < 0.05, `botão do meio arrastando também gira (${(wrap(a3.yaw - a2.yaw) * 57.3).toFixed(0)}°)`);

        // 3) andar segue o MAPA (Config.camera.worldMove): W leva para o norte, mesmo com a câmera girada (numa rua que corre de norte a sul o
        // bastante: nada no caminho)
        const mv = await page.evaluate(() => {
            const P = game.player.position; let s = null;
            for (let i = 0; i < 60 && !(s && Math.abs(s.d.dz) > 0.9); i++) s = RoadNet.randomLanePoint(30, { x: P.x, z: P.z, rMin: 0, rMax: 150 });
            if (s) { game.player.teleport(new BABYLON.Vector3(s.point.x, 0, s.point.z)); game.camera.snapTo(game.player.position); game.camera.turn(Math.atan2(s.d.dx, s.d.dz) - game.camera.userYaw); }
            const p = game.player.position, f = game.camera.inputBasis().forward;
            return { x0: p.x, z0: p.z, f: { x: f.x, z: f.z }, yaw: game.camera.yaw };
        });
        // (prazos reais folgados: no Chromium por software esta cena roda a ~2 quadros/s — o prazo padrão, 6 s reais por segundo de
        // jogo, acabava antes dos 0,8 s de jogo e ele mal saía do lugar)
        await gameWait(page, 0.3, 60000);
        await page.keyboard.down('w'); await gameWait(page, 0.8, 120000); await page.keyboard.up('w');
        const mv1 = await page.evaluate(() => ({ x: game.player.position.x, z: game.player.position.z }));
        const dx = mv1.x - mv.x0, dz = mv1.z - mv.z0, dl = Math.hypot(dx, dz) || 1, dot = (dx * mv.f.x + dz * mv.f.z) / dl;
        c.ok(dl > 1 && dot > 0.85, `W anda para onde a câmera olha (3ª pessoa: relativo à câmera), girada a ${(mv.yaw * 57.3).toFixed(0)}° (${dl.toFixed(1)} m, alinhado ${dot.toFixed(2)})`);

        // 4) com arma de fogo na mão (câmera de ombro, como nos jogos de tiro): o 1º clique no jogo TRAVA o mouse (pointer lock — não
        //    atira) e daí em diante mexer o mouse gira a câmera, sem botão nenhum. (Sem o navegador travar — algum headless —, o do meio
        //    arrastando ainda gira.)
        await page.evaluate(() => { game.player.weapon = 'pistol'; });
        await gameWait(page, 0.2);
        const g0 = await cam();
        await drag('right', 150);
        const lk = await page.evaluate(() => ({ want: game.input.wantLock, locked: game.input.locked, shots: game.aim.hits, k: Config.camera.shoulder.lockMouse * (game.input.lookSens || 1) }));
        const g1 = await cam();
        c.ok(lk.want, 'com arma de fogo no PC, o jogo pede o mouse travado (pointer lock)');
        if (lk.locked) {
            await page.mouse.move(640, 300); for (let i = 1; i <= 8; i++) await page.mouse.move(640 + 150 * i / 8, 300);
            await gameWait(page, 0.15);
            const g2 = await cam();
            c.ok(Math.abs(wrap(g2.yaw - g1.yaw)) > 0.05, `mouse travado: mexer (sem botão) gira a câmera (${(wrap(g2.yaw - g1.yaw) * 57.3).toFixed(0)}°)`);
        } else {
            await drag('middle', 150);
            const g2 = await cam();
            c.ok(Math.abs(wrap(g1.yaw - g0.yaw)) < 0.01 && Math.abs(wrap(g2.yaw - g1.yaw) - 150 * K.mouse) < 0.05, 'sem travar o mouse: o direito é a mira, o do meio arrastando gira');
        }
        await page.evaluate(() => { game.player.weapon = 'none'; });
        await gameWait(page, 0.2);
        c.ok(await page.evaluate(() => !game.input.wantLock && !game.input.locked), 'guardou a arma: o mouse é solto');
        await page.evaluate(() => { game.player.weapon = 'pistol'; });

        // 5) controle: o analógico direito gira; mirando (LT com a arma) ele aponta e a câmera fica
        await page.evaluate(() => {
            window.__pad = { b: {}, ax: [0, 0, 0, 0] };
            const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', connected: true, mapping: 'standard', index: 0,
                get axes() { return window.__pad.ax; }, get buttons() { return Array.from({ length: 17 }, (_, i) => ({ pressed: !!window.__pad.b[i], value: window.__pad.b[i] ? 1 : 0 })); } };
            window.__padGet = navigator.getGamepads; navigator.getGamepads = () => [pad];
            game.input._lastPadCheck = 0;
        });
        await gameWait(page, 0.2);
        const p0 = await cam();
        await page.evaluate(() => { window.__pad.ax[2] = 1; });
        const tp = await gameWait(page, 0.5);
        await page.evaluate(() => { window.__pad.ax[2] = 0; });
        const p1 = await cam();
        const want = K.pad * tp;
        c.ok(wrap(p1.yaw - p0.yaw) > want * 0.6, `controle: analógico direito → gira ${(wrap(p1.yaw - p0.yaw) * 57.3).toFixed(0)}° em ${tp.toFixed(2)} s`);
        await page.evaluate(() => { window.__pad.b[6] = true; window.__pad.ax[2] = 1; });      // LT + analógico direito
        await gameWait(page, 0.5);
        const p2 = await cam();
        const aim = await page.evaluate(() => ({ src: game.aim.source, stick: game.input.stickAim, sh: game.aim.shoulder, ads: game.camera.ads }));
        const tq = await gameWait(page, 0.3);
        const p3 = await cam();
        await page.evaluate(() => { window.__pad.b = {}; window.__pad.ax = [0, 0, 0, 0]; });
        await gameWait(page, 0.3);
        await page.evaluate(() => { navigator.getGamepads = () => []; game.input._lastPadCheck = 0; });
        await gameWait(page, 0.2);
        await page.evaluate(() => { navigator.getGamepads = window.__padGet; game.player.weapon = 'none'; });
        // (câmera de ombro, como nos jogos de tiro: o retículo fica no centro e o analógico direito segue girando a câmera — mirando, mais devagar)
        const rate = wrap(p3.yaw - p2.yaw) / tq;
        c.ok(!aim.stick && aim.sh && aim.ads && aim.src === 'stick' && rate > 0.05 && rate < K.pad * 0.8, `controle: mirando com LT, o analógico direito gira a câmera mais devagar (${(rate * 57.3).toFixed(0)}°/s, ${JSON.stringify(aim)})`);

        // 6) de moto: a olhada em volta volta para trás dela; ao descer, a câmera fica de onde estava
        const rode = await page.evaluate(() => {
            const vm = game.vehicleManager, P = game.player.position;
            const b = vm.vehicles.find((v) => v.isBike && v.spec.bike === 'moto' && !v.controlled && v.visual && v.visual.body && v.visual.body.seat);
            const s = b && RoadNet.randomLanePoint(30, { x: P.x, z: P.z, rMin: 0, rMax: 150 });
            if (!s) return null;
            game.player.teleport(new BABYLON.Vector3(s.point.x, 0, s.point.z));
            b.teleport(s.point.x, s.point.z, Math.atan2(s.d.dx, s.d.dz));
            b.riderVariant = null; b.mode = 'parked'; b.route = null;
            b.setRider(0); game.player.setVisible(false); b.setControlled(true); game.activeCar = b; game.mode = 'car';
            game.camera.snapTo(b.position);
            return { h: Math.atan2(s.d.dx, s.d.dz) };
        });
        if (c.ok(!!rode, 'achou uma moto')) {
            // Esperas por TEMPO DE JOGO com teto folgado: com a máquina ocupada (o Chromium por software chega a ~0,1× do relógio), o
            // teto padrão do gameWait (6 s reais por s de jogo) estourava antes — a câmera ainda estava no meio da volta.
            const wait = (s) => gameWait(page, s, s * 25000);
            await wait(2.5);                                                 // (a câmera vai para trás dela)
            const m0 = await cam();
            c.ok(Math.abs(wrap(m0.yaw - rode.h)) < 0.15, `na moto, a câmera vai para trás dela (${(wrap(m0.yaw - rode.h) * 57.3).toFixed(0)}°)`);
            await drag('right', 200);
            const m1 = await cam();
            c.ok(Math.abs(wrap(m1.yaw - m0.yaw) - 200 * K.mouse) < 0.08 && Math.abs(m1.look) > 0.8, `olhada em volta na moto (${(wrap(m1.yaw - m0.yaw) * 57.3).toFixed(0)}°)`);
            c.ok(m1.lat < 0.5, `olhando em volta, a câmera gira em torno da moto: ela não vai para a borda da tela (${m1.lat.toFixed(1)} m fora do eixo)`);
            // segurando o botão parado: a olhada fica onde está (só volta depois de soltar)
            await page.mouse.move(640, 300); await page.mouse.down({ button: 'right' });
            for (let i = 1; i <= 8; i++) await page.mouse.move(640 + (120 * i) / 8, 300);
            await wait(0.3);                                                  // (o último passo do arrasto entra no quadro seguinte)
            const h0 = await cam();
            // o veículo "vira" 70° no meio da olhada: a câmera é do jogador agora — fica parada no mundo, sem somar o giro automático
            await page.evaluate(() => { const C = game.camera; C._carYaw = CompassCamera.wrap(C._carYaw + 1.2); });
            await wait(1.5);
            const hv = await cam();
            await page.evaluate(() => { const C = game.camera; C._carYaw = CompassCamera.wrap(C._carYaw - 1.2); });
            await wait(1.5);
            const h1 = await cam();
            await page.mouse.up({ button: 'right' });
            c.ok(Math.abs(wrap(hv.yaw - h0.yaw)) < 0.02, `girada pelo jogador, a câmera não soma o giro do veículo virando (${(wrap(hv.yaw - h0.yaw) * 57.3).toFixed(0)}° com a moto virando 70°)`);
            c.ok(Math.abs(wrap(h1.yaw - h0.yaw)) < 0.02 && Math.abs(h1.look) > 1, `segurando o giro parado, ela não volta sozinha (${(wrap(h1.yaw - h0.yaw) * 57.3).toFixed(0)}°)`);
            const tw = await wait(5);                                         // (soltou: espera lookHold e volta suave — a olhada era maior)
            const m2 = await cam();
            const st = await page.evaluate(() => { const C = game.camera, b = game.activeCar, f = b.fwdToRef(new BABYLON.Vector3()); return { h: +Math.atan2(f.x, f.z).toFixed(3), manual: C.manual, idle: +C._lookIdle.toFixed(2) }; });
            c.ok(tw >= 4.9 && Math.abs(wrap(m2.yaw - rode.h)) < 0.2, `sem mexer, a câmera volta para trás da moto (${(wrap(m2.yaw - rode.h) * 57.3).toFixed(0)}° depois de ${tw.toFixed(1)} s de jogo; ${JSON.stringify(st)})`);
            await drag('right', -150);
            const m3 = await cam();
            await page.evaluate(() => { game._leaveVehicle(); });
            await wait(1);
            const m4 = await cam();
            // (ficou a pé: a câmera é ZERADA como no começo do jogo — CompassCamera.resetFoot: norte em cima, suave; antes ela continuava no
            // rumo do veículo e, com o "para cima" preso do balanço, a imagem ficava torta — teste 66_camera_ape)
            c.ok(Math.abs(m4.user) < 1e-6 && Math.abs(wrap(m4.yaw)) < Math.abs(wrap(m3.yaw)) + 1e-3, `desceu: a pé, a câmera volta ao norte em cima, como no começo (${(m3.yaw * 57.3).toFixed(0)}° → ${(m4.yaw * 57.3).toFixed(0)}°, indo a ${(m4.user * 57.3).toFixed(0)}°)`);
        }

        // 7) entrar numa loja: norte em cima; sair: a direção de antes
        const before = await cam();
        await page.evaluate(() => { Interiors.index(); const d = Interiors._doors.find((s) => s.style === 'bar') || Interiors._doors[0]; game.player.teleport(new BABYLON.Vector3(d.x, 0, d.z)); Interiors.enter(game, d); });
        await page.waitForFunction(() => Interiors.active && !Interiors.busy, null, { timeout: 60000 }).catch(() => {});
        await gameWait(page, 0.3);
        const shop = await cam(), i3d = await page.evaluate(() => Interiors.is3d);
        await leave(page);
        await gameWait(page, 0.3);
        const after = await cam();
        c.ok(i3d ? !shop.flat : shop.flat && Math.abs(shop.yaw) < 1e-6, i3d ? 'na loja em 3D, a câmera de 3ª pessoa' : 'na loja, norte em cima');
        // (compara com o giro do jogador — userYaw —, para onde a câmera ia: logo depois de descer da moto ela ainda está chegando ao norte)
        c.ok(Math.abs(wrap(after.yaw - before.user)) < 0.05, `saiu da loja: a câmera volta para onde estava (${(before.user * 57.3).toFixed(0)}° → ${(after.yaw * 57.3).toFixed(0)}°)`);
        c.noErrors(errors, 'câmera');
        await close();

        // 8) celular: UM DEDO no lado direito (no jogo, fora dos botões) gira a câmera em todas as direções, como nos jogos 3D de celular —
        // → ← gira, ↑ ↓ sobe e desce o olhar; no lado esquerdo (joystick) não gira; dois dedos: pinça = zoom, torcer = gira; o botão de
        // bússola ao lado do radar volta o norte para cima
        const M = await boot(ctx, { touch: true, width: 844, height: 390 });
        const tp2 = M.page;
        // (os gestos: o giro automático para as costas de quem anda — Config.camera.foot3p.followRate — fica de fora, o joystick anda um pouco)
        await tp2.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; Config.camera.foot3p.followRate = 0; });
        // (os créditos de abertura — #studio — ainda podem estar por cima, pegando o toque, logo depois de carregar)
        await tp2.waitForFunction(() => { const s = document.getElementById('studio'); return !s || s.classList.contains('out') || getComputedStyle(s).display === 'none'; }, null, { timeout: 30000 }).catch(() => {});
        const cdp = await tp2.context().newCDPSession(tp2);
        const touch = async (fingers) => {                                   // fingers: [[x0, y0, x1, y1], ...]
            const at = (k) => fingers.map((f, i) => ({ x: f[0] + (f[2] - f[0]) * k, y: f[1] + (f[3] - f[1]) * k, id: i + 1 }));
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
            for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 8) });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await gameWait(tp2, 0.2);
        };
        const tcam = () => tp2.evaluate(() => ({ yaw: game.camera.yaw, view: game.camera.viewHalf, pitch: FootCamera.pitchDeg, lt: Config.camera.lookTouch }));
        const t0 = await tcam();
        await touch([[560, 120, 680, 120]]);                                 // um dedo no lado direito, longe dos botões: → gira para a direita
        const t1 = await tcam();
        c.ok(Math.abs(wrap(t1.yaw - t0.yaw) - 120 * t0.lt) < 0.08, `celular: um dedo arrastado no lado direito gira a câmera (${(wrap(t1.yaw - t0.yaw) * 57.3).toFixed(0)}° para 120 px; esperado ${(120 * t0.lt * 57.3).toFixed(0)}°)`);
        await touch([[620, 110, 620, 200]]);                                 // ↓: olha mais de cima
        const t1b = await tcam();
        c.ok(t1b.pitch > t1.pitch + 8 && Math.abs(wrap(t1b.yaw - t1.yaw)) < 0.02, `celular: arrastar para baixo sobe o olhar (${t1.pitch.toFixed(0)}° → ${t1b.pitch.toFixed(0)}°), sem girar`);
        await touch([[150, 300, 250, 300]]);                                 // lado esquerdo: o joystick
        const t2 = await tcam();
        c.ok(Math.abs(wrap(t2.yaw - t1b.yaw)) < 0.01, 'celular: no lado esquerdo (joystick) não gira');
        await touch([[520, 150, 470, 150], [640, 150, 700, 150]]);           // pinça abrindo
        const t3 = await tcam();
        c.ok(Math.abs(wrap(t3.yaw - t2.yaw)) < 0.01 && t3.view < t2.view, `celular: a pinça dá zoom e não gira (meia-altura ${t2.view.toFixed(1)} → ${t3.view.toFixed(1)})`);
        // torcer 50° no sentido do relógio (dois dedos girando em volta de um ponto): o mundo gira junto, descontada a folga de 12°
        const twist = (deg) => { const cx = 560, cy = 200, R = 90, p = (a) => [cx + R * Math.cos(a), cy + R * Math.sin(a)], A = (deg * Math.PI) / 180;
            return [[...p(0), ...p(A)], [...p(Math.PI), ...p(Math.PI + A)]]; };
        await touch(twist(50));
        const t4 = await tcam(), turned = wrap(t4.yaw - t3.yaw);
        c.ok(Math.abs(turned + (38 * Math.PI) / 180) < 0.12, `celular: torcer dois dedos 50° gira a câmera ${(turned * 57.3).toFixed(0)}° (esperado −38°: o mundo no sentido do relógio)`);
        const nb = await tp2.evaluate(() => { const b = document.getElementById('camNorth'); return !!b && b.style.display !== 'none'; });
        c.ok(nb, 'com a câmera girada aparece o botão de bússola ao lado do radar');
        if (nb) {
            await tp2.evaluate(() => document.getElementById('camNorth').click());
            await gameWait(tp2, 1.5);
            const t5 = await tcam();
            c.ok(Math.abs(wrap(t5.yaw)) < 0.03, `o botão de bússola volta o norte para cima (${(wrap(t5.yaw) * 57.3).toFixed(0)}°)`);
        }
        c.noErrors(M.errors, 'câmera no celular');
        await M.close();
    },
};
