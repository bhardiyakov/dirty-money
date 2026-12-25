// ÁGUA, PROFUNDIDADE E NADO (src/water: WaterMath, WaterSystem, AquaticLocomotionController). Confere os critérios do pedido:
//   1. da areia seca ao fundo: WALK_NORMAL → WADE → SWIM em 0,70 do corpo, e a volta em 0,62, sem piscar no limite, com a onda passando
//   2. vadeando a velocidade cai aos poucos até ~45% e o corpo fica inteiro (sem corte, sem escala)
//   3. nadando a mola segue a onda sem tremer, igual a 20, 60 ou 144 quadros por segundo, e o corpo inclina sem mexer nos ossos
//   4. a onda perde altura onde há menos de 0,8 m de água e não passa para a areia
// e mais: o fundo da CPU é o da textura da GPU, a cena submersa só leva o que está na água, o NPC de longe faz menos contas, nenhuma
// leitura da GPU no quadro e o dispose limpo.
const { boot, stepUntil, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'agua_nado',
    async run(ctx, c) {
        const a = await boot(ctx, { query: 'refracao=1&agua_debug=1' });
        const page = a.page;
        // uma praia de mar (a reta da orla de Copacabana do mapa), com a direção que leva para o fundo
        const beach = await page.evaluate(() => {
            Tutorial.skip(); game.gps = null; game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 14; game.dayNight.apply();
            const S = (x, z) => WaterMath.shoreDistance(x, z);
            let x = 205, z = 467;
            for (let i = 0; i < 300 && Math.abs(S(x, z)) > 0.05; i++) x -= S(x, z) * 0.5;
            window.__b = { x, z };
            return { x, z, s: S(x, z), sea: S(x + 30, z), land: S(x - 6, z) };
        });
        c.ok(Math.abs(beach.s) < 0.1 && beach.sea > 20 && beach.land < -3, `a praia do teste (linha d'água em x = ${beach.x.toFixed(1)}, 30 u adiante s = ${beach.sea.toFixed(1)})`);

        // ---- past the edge of the map it is open sea: a beach that meets the edge ends there, for the swimmer and for the shader alike
        const edge = await page.evaluate(() => {
            const W = Config.world, S = (x, z) => WaterMath.shoreDistance(x, z), rows = [];
            for (let z = W.minZ + 4; z < W.maxZ - 4; z += 8) if (S(W.minX + 2, z) < 0) rows.push([S(W.minX - 6, z), S(W.minX - 40, z)]);
            for (let x = W.minX + 4; x < W.maxX - 4; x += 8) if (S(x, W.minZ + 2) < 0) rows.push([S(x, W.minZ - 6), S(x, W.minZ - 40)]);
            return { n: rows.length, near: Math.min(...rows.map((r) => r[0])), grows: rows.every((r) => r[1] > r[0]), glsl: /beyondMap/.test(WaterMath.beyondGlsl()) };
        });
        c.ok(edge.n > 5 && edge.near >= 5 && edge.grows && edge.glsl, `além da borda do mapa é mar aberto (${edge.n} pontos de terra na borda; a 6 m dela já são ${edge.near.toFixed(1)} m de mar)`);

        // ---- 1 e 2: o controlador, atravessando a praia a 1,2 m/s com o mar andando
        const walk = await page.evaluate(() => {
            const { x: X, z: Z } = __b, C = new AquaticLocomotionController(), log = [], mul = [], t0 = SeaWaves.time;
            const cross = (from, to) => {
                const n = Math.ceil(Math.abs(to - from) / (1.2 / 60));
                for (let i = 0; i <= n; i++) {
                    SeaWaves.advance(1 / 60);
                    const was = C.state;
                    C.update(1 / 60, X + from + (to - from) * i / n, Z, { speed: 1.2, heading: Math.PI / 2 });
                    if (C.state !== was) log.push([WaterMath.STATES[was], WaterMath.STATES[C.state], +C.ratio.toFixed(3)]);
                    if (C.state === 1 && to > from) mul.push([C.ratio, C.speedMul]);
                }
            };
            cross(-5, 25); const into = log.splice(0); cross(25, -5);
            const out = log.splice(0);
            // parado bem no limite de entrar e no de sair do nado, por 60 s de mar
            const edge = (ratio) => {
                let s = 0; while (WaterMath.profile(s) < ratio * Config.water.height) s += 0.01;
                let flips = 0; C.reset();
                for (let i = 0; i < 3600; i++) { SeaWaves.advance(1 / 60); const was = C.state; C.update(1 / 60, X + s, Z, { speed: 0, heading: 0 }); if (i && C.state !== was) flips++; }
                return flips;
            };
            const r = { into, out, mul: mul.filter((_, i) => i % 40 === 0), last: mul[mul.length - 1], edge70: edge(0.70), edge62: edge(0.62), edge66: edge(0.66) };
            SeaWaves.time = t0;
            return r;
        });
        const st = (L) => L.map((e) => e[1]).join(' → ');
        c.ok(st(walk.into) === 'WADE → SWIM', `entrando: WALK_NORMAL → ${st(walk.into)} (${JSON.stringify(walk.into)})`);
        c.ok(st(walk.out) === 'WADE → WALK_NORMAL', `saindo: SWIM → ${st(walk.out)} (${JSON.stringify(walk.out)})`);
        c.ok(Math.abs(walk.into[1][2] - 0.7) < 0.02 && Math.abs(walk.out[0][2] - 0.62) < 0.02, `nada a partir de ${walk.into[1][2]} e fica de pé abaixo de ${walk.out[0][2]}`);
        c.ok(walk.edge70 <= 1 && walk.edge62 <= 1 && walk.edge66 <= 1, `60 s parado em 0,70 / 0,66 / 0,62 do corpo, com ondas: ${walk.edge70} / ${walk.edge66} / ${walk.edge62} trocas (nunca pisca)`);
        const tidy = walk.mul.every((m, i) => i === 0 || m[0] < walk.mul[i - 1][0] - 0.03 || m[1] <= walk.mul[i - 1][1] + 0.05);
        c.ok(tidy && walk.mul[0][1] > 0.9 && walk.last[1] > 0.44 && walk.last[1] < 0.5, `vadeando a velocidade cai de ${walk.mul[0][1].toFixed(2)} a ${walk.last[1].toFixed(2)} da normal`);

        // ---- 3: a mola: segue a onda, sem tremer, e não depende do tamanho do quadro
        const spring = await page.evaluate(() => {
            const { x: X, z: Z } = __b, run = (dt, sec) => {
                const C = new AquaticLocomotionController(), Y = []; SeaWaves.time = 500;
                let err = 0, jerk = 0, v0 = null, tilt = 0;
                for (let t = 0; t < sec; t += dt) {
                    SeaWaves.advance(dt); const y0 = C.surfaceY;
                    C.update(dt, X + 40, Z, { speed: 1, heading: 0 });
                    const v = (C.surfaceY - y0) / dt;
                    if (t > 1) { err = Math.max(err, Math.abs(C.surfaceY - C.contact.waterY)); if (dt < 0.02 && v0 !== null) jerk = Math.max(jerk, Math.abs(v - v0) / dt); tilt = Math.max(tilt, Math.abs(C.pitch)); }
                    v0 = v; Y.push(C.surfaceY);
                }
                return { err, jerk, tilt, end: Y[Y.length - 1], span: Math.max(...Y) - Math.min(...Y) };
            };
            const t0 = SeaWaves.time, r = { a: run(1 / 60, 20), b: run(1 / 20, 20), c: run(1 / 120, 20) };
            SeaWaves.time = t0;
            return r;
        });
        c.ok(spring.a.span > 0.1 && spring.a.err < 0.12 && spring.a.jerk < 6, `nadando no mar: sobe e desce ${(spring.a.span * 100).toFixed(0)} cm, a até ${(spring.a.err * 100).toFixed(1)} cm da superfície, aceleração máxima ${spring.a.jerk.toFixed(1)} m/s²`);
        c.ok(Math.abs(spring.a.span - spring.b.span) < 0.03 && Math.abs(spring.a.span - spring.c.span) < 0.03, `o mesmo balanço a 20, 60 e 120 quadros/s (${[spring.b, spring.a, spring.c].map((s) => (s.span * 100).toFixed(1)).join(' / ')} cm)`);
        c.ok(spring.a.tilt > 0.02 && spring.a.tilt < 0.4, `o corpo inclina até ${(spring.a.tilt * 57.3).toFixed(0)}° com o embalo e a onda`);

        // ---- 4: a onda no banco de areia
        const surf = await page.evaluate(() => {
            const { x: X, z: Z } = __b, amp = (s) => { let m = 0; const t0 = SeaWaves.time; for (let i = 0; i < 400; i++) { SeaWaves.time = 100 + i * 0.13; m = Math.max(m, Math.abs(SeaWaves.heightAt(X + s, Z))); } SeaWaves.time = t0; return m; };
            const at = (d) => { let s = 0; while (WaterMath.profile(s) < d) s += 0.05; return s; };
            return { dry: Math.max(amp(-0.5), amp(-2), amp(-4)), d2: amp(at(0.2)), d4: amp(at(0.4)), d8: amp(at(0.9)), deep: amp(60), wet: [-0.5, -2, -4].some((s) => WaterMath.computeWaterContact(X + s, Z, {}).inWater) };
        });
        c.ok(!surf.wet && surf.dry < 0.03 && surf.d2 < surf.d4 && surf.d4 < surf.d8 && surf.d2 < surf.deep * 0.4 && surf.d8 > surf.deep * 0.75,
            `a onda morre no raso: ${['dry', 'd2', 'd4', 'd8', 'deep'].map((k) => (surf[k] * 100).toFixed(1)).join(' / ')} cm na areia, em 0,2 m, 0,4 m, 0,9 m e no mar aberto`);
        const bed = await page.evaluate(() => {
            const W = WaterMath; let e = 0;
            for (let k = 0; k < W.shore.length; k += 997) if (Math.abs(W.shore[k]) < 40) e = Math.max(e, Math.abs(BABYLON.FromHalfFloat(BABYLON.ToHalfFloat(W.shore[k])) - W.shore[k]));
            return { e, y0: W.sampleGroundHeight(__b.x + 5, __b.z), y1: -W.profile(W.shoreDistance(__b.x + 5, __b.z)) };
        });
        c.ok(bed.e < 0.03 && bed.y0 === bed.y1 && bed.y0 < -0.5, `o fundo cabe na textura de 16 bits da GPU (a até ${(bed.e * 100).toFixed(1)} cm na distância) e a 5 u da beira está a ${bed.y0.toFixed(2)} m`);

        // ---- o jogador de verdade: entra andando (tecla W com a câmera para o mar), nada, e o boneco acompanha
        await page.evaluate(() => {
            const P = game.player; P.teleport(new BABYLON.Vector3(__b.x - 4, 0, __b.z)); game.camera.snapTo(P.position);
            window.__reads = 0; const gl = game.scene.getEngine()._gl, o = gl.readPixels.bind(gl); gl.readPixels = (...q) => { __reads++; return o(...q); };
            const L = window.__log = { states: [], v: [], part: 0, scale: 0, head: 9, kSwim: null, foot: 0, tilt: 0 }, u = P.update.bind(P);
            P.update = (m, s, dt, w) => {
                const r = u(new BABYLON.Vector3(window.__dir || 0, 0, 0), s, dt, w), A = P.aqua, n = WaterMath.STATES[A.state];
                if (L.states[L.states.length - 1] !== n) L.states.push(n);
                if (A.state === 1) L.v.push([+A.ratio.toFixed(2), +P.speed.toFixed(2)]);
                return r;
            };
            window.__dir = 1;
        });
        const swam = await stepUntil(page, () => game.player.swimming, null, 40);
        c.ok(swam, 'o jogador entra no mar andando e começa a nadar');
        const wade = await page.evaluate(() => { const v = __log.v, m = (lo, hi) => { const q = v.filter((e) => e[0] >= lo && e[0] < hi).map((e) => e[1]); return q.length ? q.reduce((a, b) => a + b) / q.length : null; }; return [m(0.2, 0.35), m(0.35, 0.5), m(0.55, 0.7)]; });
        c.ok(wade.every((v) => v) && wade[0] > wade[1] && wade[1] > wade[2], `vadeando cada vez mais devagar: ${wade.map((v) => v && v.toFixed(2)).join(' → ')} m/s`);
        await stepUntil(page, () => WaterMath.shoreDistance(game.player.position.x, game.player.position.z) > 18, null, 30);
        await gameWait(page, 1.5);
        const swim = await page.evaluate(() => {
            const P = game.player, C = P.char3d, R = C.root, h = C.bonePt(Char3D.BONE.head, [0, 0, 0]), sc = [], M = C._B;
            for (let i = 0; i < Char3D.BONES; i++) for (let r = 0; r < 3; r++) sc.push(Math.hypot(M[i * 12 + r], M[i * 12 + 4 + r], M[i * 12 + 8 + r]));
            const near = [...document.querySelectorAll('#water-debug')].map((e) => e.textContent)[0] || '';
            return { states: __log.states, clip: P.actor.clipName, k: C._k, y: R.position.y, water: P.aqua.contact.waterY, lift: C.model.lift || 0, head: h.y, pitch: R.rotation.x, root: R.scaling.asArray(), sc: [Math.min(...sc), Math.max(...sc)],
                clipPlane: !!(game.scene.clipPlane || (WaterSystem.mat && WaterSystem.mat.clipPlane)), debug: near, rt: WaterSystem.rtOn, size: WaterSystem.rt.getSize(), eng: [game.scene.getEngine().getRenderWidth(), game.scene.getEngine().getRenderHeight()],
                list: WaterSystem.rt.renderList.map((m) => m.name), all: game.scene.meshes.length };
        });
        c.ok(swim.states.join(' → ') === 'WALK_NORMAL → WADE → SWIM', `os estados do jogador: ${swim.states.join(' → ')}`);
        c.ok(/^(swim|wade_dive)/.test(swim.clip) && swim.k > 0.9 && Math.abs(swim.y - swim.lift - swim.water) < 0.15 && swim.head > swim.water, `nadando (${swim.clip}): o corpo na linha d'água (${(swim.y - swim.lift).toFixed(2)} × ${swim.water.toFixed(2)} m), a cabeça ${((swim.head - swim.water) * 100).toFixed(0)} cm acima`);
        c.ok(swim.root.every((v) => v === 1 || v === swim.root[0]) && swim.sc[0] > 0.9 && swim.sc[1] < 1.1 && !swim.clipPlane, `sem corte e sem deformar: escala dos ossos entre ${swim.sc.map((v) => v.toFixed(3)).join(' e ')}`);
        c.ok(swim.rt && Math.abs(swim.size.width / swim.eng[0] - 0.5) < 0.01 && swim.list[0] === 'waterBed' && swim.list.length > 1 && swim.list.length < 80, `a cena submersa em meia resolução, com o fundo e quem está na água (${swim.list.length} de ${swim.all} malhas)`);
        c.ok(/SWIM/.test(swim.debug) && /submersionRatio/.test(swim.debug), 'o painel ?agua_debug=1 mostra o estado');
        // a volta
        await page.evaluate(() => { __log.states.length = 0; window.__dir = -1; });
        const back = await stepUntil(page, () => game.player.aqua.state === 0 && WaterMath.shoreDistance(game.player.position.x, game.player.position.z) < -1, null, 60);
        const dry = await page.evaluate(() => { window.__dir = 0; return { s: __log.states, reads: __reads }; });
        c.ok(back && dry.s.join(' → ') === 'SWIM → WADE → WALK_NORMAL', `a volta para a areia: ${dry.s.join(' → ')}`);
        await gameWait(page, 1.5);
        const land = await page.evaluate(() => { const C = game.player.char3d; return { y: C.root.position.y - (C.model.lift || 0), wet: C.wet, rx: C.root.rotation.x, s: WaterMath.shoreDistance(game.player.position.x, game.player.position.z), reads: __reads }; });
        c.ok(!land.wet && Math.abs(land.y) < 0.4 && land.rx === 0, `na areia o pé volta ao chão (${land.y.toFixed(2)} m a ${land.s.toFixed(2)} u da água, molhado: ${land.wet}, inclinação ${land.rx})`);
        c.ok(land.reads === 0, `nenhum readPixels durante o jogo (${land.reads})`);

        // ---- NPC: nada e vadeia com o mesmo controlador; longe da câmera, poucas contas e uma onda só
        const npc = await page.evaluate(() => {
            const n = game.npcManager.npcs.find((q) => q.alive !== false && q.freeMove && q.aqua), P = n.position, x0 = P.x, z0 = P.z, S = [], X = __b.x;
            const run = (far) => {
                const o = Zones.near, cw = WaterMath.computeWaterContact; let calls = 0, waves = new Set();
                Zones.near = () => !far; WaterMath.computeWaterContact = function (x, z, out, count, b) { calls++; waves.add(count); return cw.call(this, x, z, out, count, b); };
                P.x = X - 3; P.z = __b.z; n.aqua.reset(); n._wasDeep = undefined; S.length = 0;
                let k = 0; for (; k < 6000 && P.x < X + 22; k++) { n.freeMove(X + 24, __b.z, 1 / 60, 1.2); const s = WaterMath.STATES[n.aqua.state]; if (S[S.length - 1] !== s) S.push(s); }
                Zones.near = o; WaterMath.computeWaterContact = cw;
                return { path: S.join(' → '), steps: k, calls, waves: [...waves] };
            };
            const r = { near: run(false), far: run(true) };
            P.x = x0; P.z = z0; n.aqua.reset();
            return r;
        });
        c.ok(npc.near.path === 'WALK_NORMAL → WADE → SWIM' && npc.far.path === npc.near.path, `o NPC também: ${npc.near.path} (de longe: ${npc.far.path})`);
        c.ok(npc.near.calls === npc.near.steps && npc.far.calls < npc.far.steps / 10 && npc.far.waves.join() === '1', `NPC longe: ${npc.far.calls} contas em ${npc.far.steps} passos, com 1 onda (perto: ${npc.near.calls})`);

        // ---- dispose: some tudo, e monta de novo
        const disp = await page.evaluate(() => {
            const s = game.scene, n = () => [s.meshes.length, s.materials.length, s.textures.length, s.customRenderTargets.length];
            const a = n(); WaterSystem.dispose(); const b = n(), left = s.meshes.filter((m) => /^water(3d|Bed)$/.test(m.name)).length + s.textures.filter((t) => /^water(Bed|Scene)$/.test(t.name)).length;
            WaterSystem.build(s, Sea.maskTex); WaterSystem.build(s, Sea.maskTex); Sea.update(1);
            return { a, b, left, c: n() };
        });
        c.ok(disp.left === 0 && disp.b[0] === disp.a[0] - 2 && disp.b[1] === disp.a[1] - 2 && disp.c[0] === disp.a[0] && disp.c[1] === disp.a[1] && disp.c[2] === disp.a[2], `dispose() tira malhas, materiais e texturas (${disp.a} → ${disp.b}) e refazer duas vezes não acumula (${disp.c})`);
        await gameWait(page, 1);
        c.noErrors(a.errors, 'água e nado');
        await a.close();

        // ---- sem a refração (celular, placa fraca): a água translúcida, sem render target
        const b = await boot(ctx, { query: 'gfx=low' });
        const lo = await b.page.evaluate(() => ({ rt: !!WaterSystem.rt, mesh: !!WaterSystem.mesh, blend: WaterSystem.mat.needAlphaBlending(), ready: WaterSystem.mat.isReady(WaterSystem.mesh) }));
        c.ok(!lo.rt && lo.mesh && lo.blend && lo.ready, 'no Baixo: sem render target, a água é translúcida');
        c.noErrors(b.errors, 'água no Baixo');
        await b.close();
    },
};
