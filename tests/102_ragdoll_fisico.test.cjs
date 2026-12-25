// RAGDOLL FÍSICO (combat/PhysRagdoll.js, combat/Ragdoll.js — o ramo 'phys' —, art/Char3D.js — a escrita nos ossos):
//   • o jogador atropelado num chão plano vira corpo Havok (10 peças), voa, assenta, deita (lie/lie_f) e levanta;
//   • joelhos e cotovelos só dobram para o lado certo (sem hiperextensão) e os ossos continuam rotações puras;
//   • enquanto está deitado a pose da física fica nos ossos; ao levantar ela é largada;
//   • num pedestre atropelado com morte, o corpo assenta e fica com a pose física no clipe 'dead';
//   • morto a tiro (sem arremesso), o pedestre e o jogador DESABAM pela física (Ragdoll 'collapse'); a tela de morte espera assentar;
//   • o orçamento (Config.ragdoll.phys.max) é respeitado e `?ragfisica=0` volta ao arremesso antigo.
const { boot, gameWait } = require('./lib.cjs');

// Goes where people are until `want` of them are drawn in 3D within 30 m (only who is near the camera and in its picture is).
async function meet(page, want = 1) {
    for (let i = 0; i < 14; i++) {
        const there = await page.evaluate(([n, k]) => {
            const P = game.player.position, far = (m) => Math.hypot(m.position.x - P.x, m.position.z - P.z);
            const L = game.npcManager.npcs.filter((m) => m.alive && !m.rag && m.index >= 0).sort((a, b) => far(a) - far(b));
            if (L.filter((m) => far(m) < 30 && Char3D.shownOf(m.actor)).length >= n) return true;
            // (6 m short of one of them, the way the camera looks: the nearest first; for more than one, who has the most company)
            const near = (m) => L.filter((o) => Math.hypot(o.position.x - m.position.x, o.position.z - m.position.z) < 20).length;
            if (n > 1) L.sort((a, b) => near(b) - near(a));
            const to = L[k % L.length], f = game.scene.activeCamera.getDirection(BABYLON.Axis.Z), l = Math.hypot(f.x, f.z) / 6 || 1;
            if (to) game.player.teleport(new BABYLON.Vector3(to.position.x - f.x / l, 0, to.position.z - f.z / l));
            return false;
        }, [want, i]);
        if (there) return true;
        await gameWait(page, 0.5, 100000);
    }
    return false;
}

module.exports = {
    name: 'ragdoll_fisico',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true;
            Interiors.autoEnter = () => {};                                  // (in a shop the street stands still)
            const C = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3));
        });
        await gameWait(page, 2, 400000);

        // ------------------------------------------------------------------ o jogador atropelado
        const s0 = await page.evaluate(() => {
            const P = game.player; P.root.rotation.y = Math.PI / 2; P.actor.setHeading(Math.PI / 2);
            const W = window.__w = { knee: [], elbow: [], side: [], det: true, phases: [], held: false, minGap: 9 };
            const rel = (B, a, b) => {
                const A = (i, j) => B[a * 12 + i * 4 + j], C = (i, j) => B[b * 12 + i * 4 + j];
                const m = (i, j) => A(0, i) * C(0, j) + A(1, i) * C(1, j) + A(2, i) * C(2, j);
                return Math.atan2(m(2, 1), m(1, 1));
            };
            const det = (B, b) => { const d = b * 12, a = B; return a[d] * (a[d + 5] * a[d + 10] - a[d + 6] * a[d + 9]) - a[d + 1] * (a[d + 4] * a[d + 10] - a[d + 6] * a[d + 8]) + a[d + 2] * (a[d + 4] * a[d + 9] - a[d + 5] * a[d + 8]); };
            P.ragdoll({ dx: 1, dz: 0.3, power: 9 }); window.__R = P.rag;
            W.obs = game.scene.onAfterRenderObservable.add(() => {
                const C3 = P.char3d, R = P.rag, ph = R ? (R.phys ? 'phys' : R.phase) : 'fim';
                if (W.phases[W.phases.length - 1] !== ph) W.phases.push(ph);
                const I = P.actor._ragInst;
                if (I) for (const Q of I.parts) { const x = Q.node.position.x, z = Q.node.position.z, e = 0.5; W.minGap = Math.min(W.minGap, Q.node.position.y - Math.min(Relief.floor(x, z), Relief.floor(x + e, z), Relief.floor(x - e, z), Relief.floor(x, z + e), Relief.floor(x, z - e))); }      // (o chão da física tem um ponto a cada 0,5 m: na beira do meio-fio vale o lado baixo)
                if (!C3 || !(I || P.actor._ragPose)) return;
                if (!I && R && R.phase === 'rest') W.held = true;
                const B = C3._B;
                W.knee.push(rel(B, 7, 8), rel(B, 13, 14)); W.elbow.push(rel(B, 4, 5), rel(B, 10, 11));
                for (const [a, b] of [[4, 5], [10, 11], [7, 8], [13, 14]]) W.side.push(Math.acos(Math.min(1, B[a * 12] * B[b * 12] + B[a * 12 + 4] * B[b * 12 + 4] + B[a * 12 + 8] * B[b * 12 + 8])));
                for (let b = 0; b < 16; b++) if (Math.abs(det(B, b) - 1) > 2e-3) W.det = false;
            });
            return { phys: !!(P.rag && P.rag.phys), live: PhysRagdoll.live.size };
        });
        c.ok(s0.phys && s0.live === 1, `atropelado: o corpo vira física Havok (${s0.live} vivo)`);
        let done = false;
        for (let i = 0; i < 40 && !done; i++) {
            await gameWait(page, 0.25, 100000);
            done = await page.evaluate(() => !game.player.rag && game.player.actor.clip && game.player.actor.clip.name === 'idle' || false);
        }
        const r = await page.evaluate(() => {
            const W = window.__w; game.scene.onAfterRenderObservable.remove(W.obs);
            const mm = (a) => [Math.min(...a), Math.max(...a)];
            const back = (W.knee.filter((v) => v > 0.1).length + W.elbow.filter((v) => v < -0.1).length) / (W.knee.length + W.elbow.length || 1);
            return { phases: W.phases.join('>'), knee: mm(W.knee), elbow: mm(W.elbow), back, side: W.side.filter((v) => v > 0.21).length / (W.side.length || 1), det: W.det, held: W.held, minGap: W.minGap,
                pose: !!game.player.actor._ragPose, inst: !!game.player.actor._ragInst, live: PhysRagdoll.live.size, stats: PhysRagdoll.stats };
        });
        c.note(`fases: ${r.phases}  joelho ${r.knee.map((v) => v.toFixed(2))}  cotovelo ${r.elbow.map((v) => v.toFixed(2))}  stats ${JSON.stringify(r.stats)}`);
        c.ok(/^phys>rest>rise/.test(r.phases), `voa pela física, assenta, deita e levanta (${r.phases})`);
        c.ok(done && !r.pose && !r.inst && r.live === 0, 'de pé de novo: a pose física foi largada e o corpo Havok descartado');
        c.ok(r.held, 'deitado, os ossos seguem com a pose em que a física assentou');
        // (the stop gives way for an instant when he lands on his arm; what cannot happen is a limb that stays bent backwards)
        c.ok(r.back < 0.05 && r.knee[1] < 0.3 && r.elbow[0] > -0.3, `joelhos e cotovelos só dobram para o lado natural (além de 6° para trás em ${(r.back * 100).toFixed(1)}% da queda; no máximo ${(Math.max(r.knee[1], -r.elbow[0], 0) * 57.3).toFixed(0)}°)`);
        c.ok(r.side < 0.05, `e não entortam de lado (além de 12° em ${(r.side * 100).toFixed(1)}% da queda)`);
        c.ok(r.det, 'os ossos continuam rotações puras durante a física');
        c.ok(r.minGap > -0.05, `nenhuma peça entra no chão (folga mínima ${r.minGap.toFixed(2)} m)`);

        // ------------------------------------------------------------------ o jogo congela no meio da queda
        // (a pause, another tab, a frame of 2 s: with somebody else hit in it, the body in use was taken for an orphan and every frame after that failed)
        const hang = await page.evaluate(() => {
            const P = game.player, bodyOf = () => (P.rag && P.rag.phys ? P.rag.phys.parts.length : 0);
            P.ragdoll({ dx: 1, dz: 0.3, power: 9 });
            const before = bodyOf(), t0 = performance.now();
            while (performance.now() - t0 < 1700);
            PhysRagdoll.why(P.actor, P.position);
            const after = bodyOf();
            game.menu.open('map');
            for (let i = 0; i < 40; i++) game._update(0.05);                 // (2 s of pause)
            game.menu.close();
            PhysRagdoll.why(P.actor, P.position);
            return { before, after, paused: bodyOf() };
        });
        c.ok(hang.before > 0 && hang.after === hang.before, `um quadro de 1,7 s não tira o corpo de quem está caindo (${hang.before} → ${hang.after} peças)`);
        c.ok(hang.before > 0 && hang.paused === hang.before, `nem 2 s de pausa (${hang.before} → ${hang.paused} peças)`);
        // …and if the body does go away, he falls the rest of the way without one, and gets up
        const lost = await page.evaluate(() => { const R = game.player.rag; if (!R || !R.phys) return false; R.phys.dispose(); return true; });
        let up = false;
        for (let i = 0; i < 40 && !up; i++) { await gameWait(page, 0.25, 100000); up = await page.evaluate(() => !game.player.rag); }
        c.ok(lost && up, 'sem o corpo físico, ele termina a queda e levanta');

        // ------------------------------------------------------------------ um pedestre atropelado e morto
        await meet(page);
        const n0 = await page.evaluate(() => {
            const P = game.player.position;
            const npc = game.npcManager.npcs.filter((n) => n.alive && !n.rag && Char3D.shownOf(n.actor) && Math.hypot(n.position.x - P.x, n.position.z - P.z) < 30)
                .sort((a, b) => Math.hypot(a.position.x - P.x, a.position.z - P.z) - Math.hypot(b.position.x - P.x, b.position.z - P.z))[0];
            if (!npc) return { none: true };
            window.__npc = npc;
            npc.die({ x: npc.position.x - 2, z: npc.position.z }, 'player', { dx: 1, dz: 0, power: 8 }, 'car');
            return { phys: !!(npc.rag && npc.rag.phys) };
        });
        if (n0.none) c.note('sem pedestre 3D por perto: pulei o atropelamento fatal');
        else {
            c.ok(n0.phys, 'pedestre atropelado com morte: também vira corpo físico');
            let end = null;
            for (let i = 0; i < 30 && !end; i++) {
                await gameWait(page, 0.25, 100000);
                end = await page.evaluate(() => { const n = window.__npc; return n.rag && n.rag.phys ? null : { clip: n.actor.clip && n.actor.clip.name, pose: !!n.actor._ragPose, inst: !!n.actor._ragInst }; });
            }
            c.ok(end && !end.inst && end.pose && /^(dead|lie|lie_f)$/.test(end.clip), `morto, fica no chão na pose em que a física assentou (${end && end.clip})`);
        }

        // ------------------------------------------------------------------ morto a tiro: DESABA (Ragdoll 'collapse')
        // (o pedestre na frente da câmera — fora dela não há pose para seguir e ele cai com o clipe 'dead' de sempre)
        await meet(page);
        await page.evaluate(() => {
            const P = game.player, Q = P.position, f = game.scene.activeCamera.getDirection(BABYLON.Axis.Z), l = Math.hypot(f.x, f.z) || 1;
            const n = game.npcManager.npcs.filter((m) => m.alive && !m.rag && m.index >= 0)
                .sort((a, b) => Math.hypot(a.position.x - Q.x, a.position.z - Q.z) - Math.hypot(b.position.x - Q.x, b.position.z - Q.z))[0];
            if (!n) return;
            const q = n.nav.closestPoint(new BABYLON.Vector3(Q.x + f.x / l * 4, 0, Q.z + f.z / l * 4));
            n.nav.crowd.agentTeleport(n.index, q); n.fsm.setState({ name: 'HOLD', update() {} });
            P.teleport(new BABYLON.Vector3(q.x - f.x / l * 3, 0, q.z - f.z / l * 3));
            window.__g = n;
        });
        await gameWait(page, 1, 400000);
        for (let i = 0; i < 12 && await page.evaluate(() => !!window.__g && !!PhysRagdoll.why(window.__g.actor, window.__g.position)); i++) await gameWait(page, 0.25, 100000);
        const g0 = await page.evaluate(() => {
            const n = window.__g; if (!n) return { none: true };
            const why = PhysRagdoll.why(n.actor, n.position);
            if (why) return { why };
            const P = game.player.position;
            n.takeDamage(999, { x: P.x, z: P.z }, 'player', undefined, 'gun');
            return { kind: n.rag && n.rag.kind, phys: !!(n.rag && n.rag.phys), alive: n.alive };
        });
        if (g0.none || g0.why) c.note(`morto a tiro: sem pedestre 3D na frente da câmera (${g0.why || 'nenhum'}) — pulado`);
        else {
            c.ok(g0.kind === 'collapse' && g0.phys && !g0.alive, `morto a tiro, sem arremesso: desaba com o corpo físico (${g0.kind})`);
            let end = null;
            for (let i = 0; i < 30 && !end; i++) {
                await gameWait(page, 0.25, 100000);
                end = await page.evaluate(() => { const n = window.__g; return n.rag ? null : { clip: n.actor.clip && n.actor.clip.name, pose: !!n.actor._ragPose }; });
            }
            c.ok(end && end.pose && end.clip === 'dead', `caiu e ficou: clipe '${end && end.clip}' com a pose da queda`);
            // o corpo sai de vista e volta (ou troca de nível de detalhe): o boneco mostra a parada enquanto o 'dead' chega de novo do
            // gerador — a pose da queda NÃO é largada por isso (antes: perdia a pose e tocava o 'dead' do começo — o "flick")
            const keep = await page.evaluate(() => {
                const n = window.__g, C3 = Char3D.npcs.get(n.actor), M = C3 && C3.model, I = M && M.clips.get('idle:none');
                if (!C3 || !I || typeof I !== 'object') return null;
                const k0 = C3._curK; C3._curK = I;
                const w = PhysRagdoll.write(C3), pose = !!n.actor._ragPose;
                C3._curK = k0;
                return { w, pose };
            });
            if (keep) c.ok(keep.w && keep.pose, 'o morto mostrando a parada de passagem (clipe chegando) continua com a pose da queda');
        }
        // ------------------------------------------------------------------ o orçamento e o desligar
        await meet(page, 2);
        const b = await page.evaluate(() => {
            const C = Config.ragdoll.phys, max = C.max, maxLow = C.maxLow, rad = C.radius, P = game.player.position, s = PhysRagdoll.stats.skipped;
            C.max = 1; C.maxLow = 1; C.radius = 200;
            const npcs = game.npcManager.npcs.filter((n) => n.alive && !n.rag && Char3D.shownOf(n.actor) && Math.hypot(n.position.x - P.x, n.position.z - P.z) < 120).slice(0, 3);
            for (const n of npcs) { n.hp = 999; n.ragdoll({ x: n.position.x - 1, z: n.position.z }, { dx: 1, dz: 0, power: 7 }, false); }
            const live = PhysRagdoll.live.size, phys = npcs.filter((n) => n.rag && n.rag.phys).length;
            C.max = max; C.maxLow = maxLow; C.radius = rad;
            return { n: npcs.length, live, phys, skipped: PhysRagdoll.stats.skipped - s, low: Graphics.minimal || Graphics.level === 'low' };
        });
        if (b.n < 2) c.note(`só ${b.n} pedestre(s) 3D por perto: orçamento não testado`);
        else c.ok(b.live <= 2 && b.phys <= 1 && b.skipped >= b.n - 1, `orçamento: com max=1, ${b.phys} de ${b.n} viram física (os outros voam pelo arremesso antigo)`);

        // ------------------------------------------------------------------ o jogador morto a tiro: desaba e só então "FIM DA LINHA"
        for (let i = 0; i < 40 && await page.evaluate(() => PhysRagdoll.live.size > 0); i++) await gameWait(page, 0.25, 100000);      // (os corpos do orçamento assentam: vaga livre)
        await page.evaluate(() => {
            const P = game.player; P.invulnerable = false; P.armor = 0; P.hp = 5; PhysRagdoll.stats.lastWhy = '';
            P.takeDamage(999, { x: P.position.x - 3, z: P.position.z });
        });
        await gameWait(page, 0.1, 100000);                                   // (Game._startDeath vem no quadro seguinte)
        const pd0 = await page.evaluate(() => { const P = game.player; return { kind: P.rag && P.rag.kind, phys: !!(P.rag && P.rag.phys), death: !!game.death, why: PhysRagdoll.stats.lastWhy || PhysRagdoll.why(P.actor, P.position) }; });
        c.ok(pd0.kind === 'collapse' && pd0.phys && !pd0.death, `o jogador morto a tiro desaba pela física antes da tela de morte (${pd0.kind || pd0.why})`);
        let pd = null;
        for (let i = 0; i < 30 && !pd; i++) {
            await gameWait(page, 0.25, 100000);
            pd = await page.evaluate(() => (game.death ? { clip: game.player.actor.clip && game.player.actor.clip.name, pose: !!game.player.actor._ragPose } : null));
        }
        c.ok(pd && pd.clip === 'dead' && pd.pose, `assentou: a tela de morte vem com o corpo na pose da queda (${pd && pd.clip})`);
        c.ok(errors.length === 0, `sem erros de página (${errors.slice(0, 2).join(' | ')})`);
        await close();

        // ------------------------------------------------------------------ ?ragfisica=0
        const off = await boot(ctx, { query: 'ragfisica=0' });
        off.page.setDefaultTimeout(0);
        await off.page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; const C = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3)); });
        await gameWait(off.page, 1.5, 400000);
        const o = await off.page.evaluate(() => { game.player.ragdoll({ dx: 1, dz: 0, power: 9 }); return { on: PhysRagdoll.on, phys: !!game.player.rag.phys, rag: !!game.player.rag }; });
        c.ok(!o.on && o.rag && !o.phys, '?ragfisica=0: volta ao arremesso antigo (sem corpo Havok)');
        await off.close();
    },
};
