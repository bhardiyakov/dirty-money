// GOLPES COM O CORPO TODO (docs/golpes.md): jab, direto, gancho, uppercut, cotovelada, joelhada, chute, giratório, SOCO FORTE (segurar o
// ataque) e VOADORA (correndo + ataque).
//   • o boneco 3D recebe cada clipe em ~30 quadros por segundo, no tempo do Melee.dur, e a mão/o pé está no ponto mais à frente DENTRO da
//     janela do acerto (t0..t1) — o que se vê é o que acerta;
//   • a ordem do movimento: no direto, o quadril chega ao pico do giro antes do tronco, e o tronco antes do punho;
//   • jogo: o combo emenda na volta do braço; segurar solta o soco forte; no pique, o ataque é a voadora, que leva o jogador no ar com a
//     velocidade da corrida e derruba pela física.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'golpes',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=low', width: 480, height: 270 });
        page.setDefaultTimeout(0);
        const clips = await page.evaluate(async () => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; Config.time.cycleSeconds = 1e12; if (game.autoQuality) game.autoQuality.off = true;
            const P = game.player, out = {}; P.invulnerable = true; P.weapon = 'none';
            const END = { punchL: 12, punch: 6, hook: 6, uppercut: 12, elbow: 5, knee: 8, roundhouse: 9, kick: 9, power: 6, flykick: 9 };
            for (let i = 0; i < 300 && !(P.char3d && P.char3d.model && P.char3d.model.ready); i++) await new Promise((r) => setTimeout(r, 100));
            const M = P.char3d.model;
            for (const k of Object.keys(END)) M.clip(k + ':none');
            for (const k of Object.keys(END)) {
                let K; for (let i = 0; i < 200; i++) { K = M.clip(k + ':none'); if (K && K !== 'wait') break; await new Promise((r) => setTimeout(r, 100)); }
                const s = P.actor.sheet.getClip(k, 'none'), W = Melee[k];
                if (!K || typeof K !== 'object') { out[k] = { fail: String(K) }; continue; }
                const at = (f, b, i) => K.B[(f * 16 + b) * 12 + i], n = K.n, D = W.dur, b = END[k];
                // o quanto a ponta está longe do quadril para a frente (y) — e, no uppercut, para cima
                const S = []; for (let f = 0; f < n; f++) S.push(k === 'uppercut' || k === 'knee' ? at(f, b, 11) : at(f, b, 10));
                const best = S.indexOf(Math.max(...S)), t = best * D / n, u = Math.max(...S);
                const inside = S.filter((v, f) => f * D / n >= W.t0 - 0.02 && f * D / n <= W.t1 + 0.02), reach = Math.max(...inside);
                out[k] = { n, qps: n / D, sheet: s && s.frames / s.fps, dur: D, t, t0: W.t0, t1: W.t1, ok: reach > u - 0.06 * (u - Math.min(...S)) };
                if (k === 'punch') {
                    // quando cada um passa de 80% do próprio pico
                    const first = (g) => { const v = []; for (let f = 0; f < n; f++) v.push(g(f)); const lo = v[0], hi = Math.max(...v); return v.findIndex((q) => q > lo + 0.8 * (hi - lo)) / n * D; };
                    out.ordem = { quadril: first((f) => Math.atan2(at(f, 1, 3), at(f, 1, 0))), tronco: first((f) => Math.atan2(at(f, 2, 3), at(f, 2, 0))), punho: first((f) => at(f, 6, 10)) };
                }
            }
            return out;
        });
        c.note(JSON.stringify(clips));
        for (const [k, v] of Object.entries(clips)) {
            if (k === 'ordem') continue;
            c.ok(!v.fail && v.qps > 27 && Math.abs(v.sheet - v.dur) < 0.02 && v.ok, v.fail ? `${k}: ${v.fail}` : `${k}: ${v.n} quadros em ${v.dur} s, ponta no máximo em ${v.t.toFixed(2)} s (acerto ${v.t0}–${v.t1})`);
        }
        const o = clips.ordem;
        c.ok(o.quadril <= o.tronco && o.tronco <= o.punho && o.quadril < o.punho, `direto: quadril ${o.quadril.toFixed(2)} s → tronco ${o.tronco.toFixed(2)} → punho ${o.punho.toFixed(2)}`);

        const g = await page.evaluate(async () => {
            const P = game.player, I = game.input, O = {}; P.invulnerable = true;
            game.scene.getEngine().stopRenderLoop();
            const C = CityGrid.center(); let best = { L: 0 };
            for (let k = 0; k < 600 && best.L < 30; k++) { const x = C.x + (Math.random() - 0.5) * 300, z = C.z + (Math.random() - 0.5) * 300; let L = 0; while (L < 30 && MapGeo.isLand(x, z + L) && !CityGrid.blockedAt(x, z + L)) L++; if (L > best.L) best = { x, z, L }; }
            const step = async (n, f) => { for (let i = 0; i < n; i++) { game._dt = 1 / 60; game._update(1 / 60); game.scene.render(); if (f && f() === false) return; if (i % 8 === 0) await new Promise((r) => setTimeout(r, 2)); } };
            const put = () => { P.teleport(new BABYLON.Vector3(best.x, 0, best.z)); P.root.rotation.y = 0; P.velocity.setAll(0); P.action = null; P._combo = 0; };
            const names = (n, before) => { const L = []; return step(n, () => { if (before) before(); const a = P.action && P.action.name; if (a && L[L.length - 1] !== a) L.push(a); }).then(() => L); };
            put(); game._camY = 0; await step(20);
            // dois apertos: o segundo emenda antes de o clipe do primeiro acabar
            let t = 0, t2 = 0; I.justPressed.mouse0 = true; await step(1); I.justPressed.mouse0 = true;
            await step(60, () => { t++; if (P.action && P.action.name === 'punch') { t2 = t / 60; return false; } });
            O.chain = t2; await step(60);
            // segurar: o jab e depois o soco forte, uma vez só
            put(); await step(10); I.justPressed.mouse0 = true; I.mouseDown = true; O.hold = await names(150); I.mouseDown = false; await step(10);
            // no pique: a voadora
            put(); await step(5);
            const mv = I.getMoveAxis; P.velocity.set(0, 0, 8.5); P.speed = 8.5;
            const n = game.npcManager.npcs.find((m) => m.alive && !m.rag && !m.free && m.index >= 0);
            if (n) { n.hp = 500; n.fsm.setState({ name: 'HOLD', update() {} }); n.nav.crowd.agentTeleport(n.index, new BABYLON.Vector3(best.x, 0, best.z + 5.2)); await step(1); P.velocity.set(0, 0, 8.5); P.speed = 8.5; O.d0 = Math.hypot(n.position.x - P.position.x, n.position.z - P.position.z); }
            const z0 = P.position.z; I.justPressed.mouse0 = true; await step(1); O.fly = P.action && P.action.name; O.v0 = P.action && P.action.fly && Math.hypot(P.action.fly.x, P.action.fly.z);
            let air = 0; await step(70, () => { if (P.action && P.action.name === 'flykick' && P.actor.phase * 1.1 < 0.35) air = P.speed; if (n && n.rag && !O.hit) O.hit = { phys: !!n.rag.phys, v: P.action && P.action.fly && Math.hypot(P.action.fly.x, P.action.fly.z) }; });
            O.air = air; O.dist = P.position.z - z0; O.after = P.action && P.action.name; O.npc = !!n; I.getMoveAxis = mv;
            return O;
        });
        c.note(JSON.stringify(g));
        c.ok(g.chain > 0.2 && g.chain < 0.46, `o combo emenda na volta do braço (direto ${g.chain.toFixed(2)} s depois do jab, que dura 0,46)`);
        c.ok(g.hold[0] === 'punchL' && g.hold.filter((k) => k === 'power').length === 1, `segurar o ataque: ${g.hold.join(' → ')}`);
        c.ok(g.fly === 'flykick' && g.air > g.v0 * 0.98, `correndo, o ataque é a voadora; no ar segue a ${g.air.toFixed(1)} m/s`);
        c.ok(g.dist > 2.5 && g.dist < 9, `e o salto anda ${g.dist.toFixed(1)} m`);
        if (g.npc) c.ok(g.hit && g.hit.v < g.v0 * 0.8, `quem leva cai (${JSON.stringify(g.hit)}) e quem saltou perde parte da velocidade`);
        c.noErrors(errors, 'golpes');
        await close();
    },
};
