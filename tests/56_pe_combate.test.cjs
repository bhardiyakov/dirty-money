// A PÉ E COMBATE (item 2): o personagem ARRANCA até o trote em ~0,25 s e dá MEIA-VOLTA parado em ~0,17 s (Player._landVelocity,
// Config.player.startAccel/turnRateStand); a MIRA é sempre MANUAL (arma em punho = retículo na tela; nada o puxa nem trava no alvo; o
// tiro vai aonde ele aponta — cabeça ou perna —, sem marcador vermelho, e só sai no botão; no celular, ATIRAR e MIRA separados); o tiro
// dá o TRANCO da câmera contra ele; a ESQUIVA PERFEITA (rolar e o golpe passar por dentro)
// desacelera o tempo e o próximo golpe é CONTRA-ATAQUE (× dano). A lógica anda em passos fixos (o Chromium por software desenha devagar).
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'pe_combate',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);

        // --- arrancada e meia-volta (a locomoção de terra, sozinha)
        const mv = await page.evaluate(() => {
            Tutorial.skip(); Config.time.cycleSeconds = 1e12; game.player.invulnerable = true;
            const p = game.player, P = Config.player, dt = 1 / 60, dir = new BABYLON.Vector3(0, 0, 1);
            p.velocity.setAll(0); p.root.rotation.y = 0; p.skidding = false;
            let t = 0;
            while (Math.hypot(p.velocity.x, p.velocity.z) < P.jogSpeed * 0.95 && t < 3) { p._landVelocity(dir, P.jogSpeed, dt, false); t += dt; }
            const start = t;
            p.velocity.setAll(0); p.root.rotation.y = 0;
            const back = new BABYLON.Vector3(0, 0, -1);
            t = 0;
            while (Math.abs(CompassCamera.wrap(p.root.rotation.y - Math.PI)) > 0.1 && t < 3) { p._landVelocity(back, P.jogSpeed, dt, false); t += dt; }
            const turn = t;
            // correndo e invertendo: ainda derrapa (o pique continua pesado)
            p.velocity.set(0, 0, 12); p.root.rotation.y = 0; p.skidding = false;
            p._landVelocity(back, P.sprintSpeed, dt, false);
            const skid = p.skidding;
            p.velocity.setAll(0); p.skidding = false;
            return { start, turn, skid };
        });
        c.ok(mv.start <= 0.35, `arranca até o trote em ${mv.start.toFixed(2)} s`);
        c.ok(mv.turn <= 0.22, `meia-volta parado em ${mv.turn.toFixed(2)} s`);
        c.ok(mv.skid, 'correndo forte e invertendo, ainda derrapa');

        // --- um pedestre parado à frente, a pistola na mão (render parado: a câmera e a tela ficam fixas)
        // (CI lento: depois dos quadros de ajuste a linha de visão pode fechar — tenta com outro pedestre, até 4 vezes)
        let ok = null;
        for (let t = 0; t < 4 && !(ok && ok.los); t++) ok = await page.evaluate(() => {
            const p = game.player, P = p.position;
            const L = game.npcManager.npcs.filter((m) => m.alive && !m.rag && !m.free && m.index >= 0 && m.state === 'WANDER' && !m.__peTried)
                .sort((a, b) => Math.hypot(a.position.x - P.x, a.position.z - P.z) - Math.hypot(b.position.x - P.x, b.position.z - P.z));
            // um pedestre com um lugar aberto a 7 m dele (à vista, em terra, sem carro parado na linha de tiro — a bala pararia na lataria),
            // de onde o jogador olha para ele
            const cars = game.combat._collectTargets().filter((t) => t.kind === 'car');
            const clear = (x0, z0, x1, z1) => cars.every((t) => {
                const p = t.ref.position, sx = x1 - x0, sz = z1 - z0, u = Math.max(0, Math.min(1, ((p.x - x0) * sx + (p.z - z0) * sz) / (sx * sx + sz * sz)));
                return Math.hypot(x0 + sx * u - p.x, z0 + sz * u - p.z) > t.r + 0.8;
            });
            let n = null, at = null;
            for (const m of L.slice(0, 12)) {
                for (let k = 0; k < 8 && !at; k++) {
                    const a = k * Math.PI / 4, x = m.position.x - Math.sin(a) * 7, z = m.position.z - Math.cos(a) * 7;
                    if (MapGeo.isLand(x, z) && MapGeo.canWade(x, z) && MapGeo.hasLineOfSight(x, z, m.position.x, m.position.z) && clear(x, z, m.position.x, m.position.z)) at = { x, z, a };
                }
                if (at) { n = m; break; }
            }
            if (!n) return null;
            n.__peTried = true;
            n.setSpeed(0); n.fsm.setState({ name: 'IDLE', update() {} });
            game.player.teleport(new BABYLON.Vector3(at.x, 0, at.z));
            p.root.rotation.y = at.a;                                         // (de frente para ele)
            game.inventory.give && game.inventory.give('pistol', 60);
            if (!game.inventory.owned('pistol')) return 'sem pistola';
            game.equipWeapon('pistol'); p.action = null;
            game.gameEngine.engine.stopRenderLoop();
            game.camera.snapTo(p.position);
            for (let i = 0; i < 4; i++) game._update(1 / 30);
            // a câmera olhando para ele (o personagem já está de frente; a câmera fica para onde estava — o pedestre podia ficar atrás dela)
            for (let k = 0; k < 3; k++) {
                const f = game.scene.activeCamera.getDirection(BABYLON.Axis.Z), want = Math.atan2(n.position.x - P.x, n.position.z - P.z);
                let d = want - Math.atan2(f.x, f.z); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
                if (Math.abs(d) < 0.05) break;
                game.camera.turn(d); for (let i = 0; i < 20; i++) game._update(1 / 30);
            }
            game.scene.activeCamera.getViewMatrix(true); game.scene.updateTransformMatrix(true);
            window._foe = n;
            return { los: MapGeo.hasLineOfSight(P.x, P.z, n.position.x, n.position.z) };
        });
        if (!c.ok(ok && ok.los, `pedestre à frente, à vista, com a pistola (${JSON.stringify(ok)})`)) { await close(); return; }

        const am = await page.evaluate(() => {
            const A = game.aim, n = window._foe, inp = game.input, out = {};
            const keep = { pad: inp.usingPad, touch: inp.touchAim, mx: inp.mouseX, my: inp.mouseY };
            out.noAssist = typeof A._assist !== 'function' && typeof A._lockOn !== 'function' && A.autoFire === undefined;
            // controle sem LT: o retículo aparece sozinho, à frente do personagem
            inp.usingPad = true; inp.touchAim = null;
            A.update(1 / 30);
            out.pad = { src: A.source, shown: A.ret.style.display === 'block' };
            inp.usingPad = false;
            // câmera de ombro: o retículo fica FIXO no centro da tela — o cursor ao lado do alvo não o move (quem mira é a câmera)
            const y0 = Math.max(0, n.actor && n.actor.mesh ? n.actor.mesh.position.y - 0.5 : 0), g = Combat.ground(n.position.x, n.position.z);
            const head = A._screen(n.position.x, y0 + 1.65, n.position.z), legs = A._screen(n.position.x, y0 + 0.45, n.position.z);
            inp.mouseX = head.x + 6; inp.mouseY = head.y; A.update(1 / 30);
            const tf = A.ret.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/), rad = parseFloat(A.ret.style.width) / 2;
            const cv = game.scene.getEngine().getRenderingCanvas().getBoundingClientRect();
            out.mouse = { at: tf ? Math.hypot(+tf[1] + rad - (cv.left + cv.width / 2), +tf[2] + rad - (cv.top + cv.height / 2)) : 99, sh: A.shoulder };
            // o tiro vai aonde o retículo aponta: na cabeça alto, na perna baixo
            // (direto no raio da mira × o pedestre: o que estiver entre a câmera e ele não entra na conta)
            const H = A._onTarget(head.x, head.y, n), L = A._onTarget(legs.x, legs.y, n);
            out.hy = H ? +(H.y - g).toFixed(2) : null; out.ly = L ? +(L.y - g).toFixed(2) : null;
            // celular: ATIRAR (atira e, arrastado, é o analógico da câmera) e MIRA (liga/desliga a mira) são botões diferentes
            const sl = game.touch ? game.touch._slotsFor('foot') : null;
            out.touch = sl ? { fire: sl.some((x) => x && x.key === ' ' && x.type === 'fire' && x.label === 'ATIRAR'), aim: sl.some((x) => x && x.type === 'ads' && !x.key) } : null;
            Object.assign(inp, { usingPad: keep.pad, touchAim: keep.touch, mouseX: keep.mx, mouseY: keep.my });
            out.row = PauseMenu.SET_KEYS.includes('aimHelp');
            return out;
        });
        c.ok(am.noAssist, 'mira manual: sem ímã, sem trava, nada atira sozinho');
        c.ok(am.pad.shown && am.pad.src === 'stick', `arma em punho no controle: o retículo aparece sozinho (${JSON.stringify(am.pad)})`);
        c.ok(am.mouse.sh && am.mouse.at < 1, `câmera de ombro: o retículo fica no centro da tela, o cursor não o move (${am.mouse.at.toFixed(1)} px)`);
        c.ok(am.hy != null && am.ly != null && am.hy > 1.2 && am.ly < 0.9, `o tiro vai aonde a mira aponta: cabeça ${am.hy} m, perna ${am.ly} m`);
        if (am.touch) c.ok(am.touch.fire && am.touch.aim, `celular: ATIRAR (analógico) e MIRA (liga/desliga) separados (${JSON.stringify(am.touch)})`);
        c.ok(!am.row, 'Ajustes: sem a "Ajuda de mira"');

        // --- tranco da câmera no tiro e o marcador de acerto
        const hk = await page.evaluate(() => {
            const p = game.player, n = window._foe, P = p.position, A = game.aim, cam = game.camera, out = {};
            n.hp = n.maxHp = 400;
            const ang = Math.atan2(n.position.x - P.x, n.position.z - P.z);
            p.root.rotation.y = ang;
            cam.turn(Math.atan2(Math.sin(ang - cam.yaw), Math.cos(ang - cam.yaw)));      // (arma na mão: quem dá a direção do tiro é a câmera)
            cam._kvx = 0; cam._kvz = 0; cam._shake = 0;
            game._fireCd = 0; game.reloading = 0;
            A.point3 = A.point = null;                                      // (sem retículo na tela: o tiro vai reto no peito de quem está à frente)
            game._onAttack('shoot');
            out.kick = { shake: cam._shake, back: -(cam._kvx * Math.sin(ang) + cam._kvz * Math.cos(ang)) };
            const h0 = A.hits, k0 = A.kills;
            for (let i = 0; i < 40 && A.hits === h0; i++) game.combat.update(1 / 60);
            out.hit = A.hits > h0; out.mark = !!document.getElementById('hitMark');
            // derrubou: o marcador vermelho
            n.hp = 1;
            const injury = Config.injury.on; Config.injury.on = false;        // (a shot in the body kills on the spot 3 times in 10; here it has to)
            A._markT = 0;
            game.combat.fire({ x: P.x, z: P.z, angle: ang, owner: 'player', ref: p }, 'pistol');
            for (let i = 0; i < 40 && A.kills === k0; i++) game.combat.update(1 / 60);
            Config.injury.on = injury;
            out.kill = A.kills > k0;
            return out;
        });
        c.ok(hk.kick.shake > 0 && hk.kick.back > 0, `o tiro dá o tranco da câmera para trás (${hk.kick.shake.toFixed(3)}, ${hk.kick.back.toFixed(2)})`);
        c.ok(hk.hit && !hk.mark, 'acertou: conta o acerto, sem marcador na mira');
        c.ok(hk.kill, 'derrubou: conta a derrubada');

        // --- esquiva perfeita e o contra-ataque
        const pd = await page.evaluate(() => {
            const p = game.player, out = {};
            const n = game.npcManager.npcs.filter((m) => m.alive && !m.rag && !m.free && m.index >= 0 && m !== window._foe)
                .sort((a, b) => Math.hypot(a.position.x - p.position.x, a.position.z - p.position.z) - Math.hypot(b.position.x - p.position.x, b.position.z - p.position.z))[0];
            n.setSpeed(0); n.fsm.setState({ name: 'IDLE', update() {} });
            p.teleport(new BABYLON.Vector3(n.position.x - 0.9, 0, n.position.z));
            p.action = null; p._rollCd = 0; p.stamina = 999; p.hp = p.maxHp;
            game.timeScale = 1; game._slowUntil = 0; game._counterUntil = 0; game._pdCool = 0;
            const hp0 = p.hp, d0 = game.perfectDodges || 0;
            // o golpe dele, mirado no jogador; o jogador rola para trás no mesmo instante
            const P = p.position, N = n.position;
            game.combat.strike({ position: N, heading: () => Math.atan2(P.x - N.x, P.z - N.z), ok: () => true }, 'punch', { source: 'npc', ref: n, foe: p });
            out.rolled = p.startRoll(-1, 0);
            const T = Config.tactics.rollIframes;
            for (let t = 0; t < T[0] + 0.01; t += 1 / 120) p._updateRoll(1 / 120);
            for (let i = 0; i < 30; i++) game.combat._updateStrikes(1 / 60);
            out.dodges = (game.perfectDodges || 0) - d0;
            out.slow = game.timeScale < 1;
            out.window = game._counterUntil > performance.now() / 1000;
            out.hurt = p.hp < hp0;
            // o próximo golpe do jogador sai como contra-ataque
            p.roll = null; p.action = null;
            game._onAttack('punch');
            const L = game.combat.strikes || [];
            out.counter = !!(L.length && L[L.length - 1].counter);
            // contra-ataque × golpe normal: o dano
            const M = Melee.punch, hit = (counter) => { n.hp = n.maxHp = 500; game.combat._land({ who: { position: P, heading: () => Math.atan2(n.position.x - P.x, n.position.z - P.z) }, M, kind: 'punch', dmgMul: 1, source: 'player', counter, onHit: null }, n, N.x, N.z); return 500 - n.hp; };
            out.dmg = { normal: hit(false), counter: hit(true) };
            game.timeScale = 1; game._slowUntil = 0;
            return out;
        });
        c.ok(pd.rolled && pd.dodges === 1 && !pd.hurt, `rolou na hora do soco: esquiva perfeita, sem apanhar (${JSON.stringify({ d: pd.dodges, hurt: pd.hurt })})`);
        c.ok(pd.slow && pd.window, 'a esquiva perfeita desacelera o tempo e abre o contra-ataque');
        c.ok(pd.counter, 'o golpe seguinte sai como contra-ataque');
        c.ok(pd.dmg.counter > pd.dmg.normal * 1.3, `contra-ataque dói mais (${pd.dmg.counter.toFixed(1)} × ${pd.dmg.normal.toFixed(1)})`);
        c.noErrors(errors, 'pe_combate');
        await close();
    },
};
