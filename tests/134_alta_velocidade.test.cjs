// ALTA VELOCIDADE: o que montava pedestres e rotas na linha principal. O pintor no Worker (art/npcPaintWorker.js) faz os mesmos pixels da
// página; mudar um material só mexe em quem o usa (render/MaterialStore.js); o NPC de GLB não monta o corpo escondido do gerador; a rota
// com os custos guardados é a de sempre (world/RioTraffic.js).
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'alta_velocidade',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=medium', width: 320, height: 180 });
        page.setDefaultTimeout(0);
        await page.evaluate(() => { Tutorial.skip(); Interiors.autoEnter = () => {}; if (game.autoQuality) game.autoQuality.off = true; game.player.invulnerable = true; game.scene.getEngine().stopRenderLoop(); game.dayNight.hour = 12; });
        for (let t = 0; t < 50; t++) { await page.evaluate(() => { for (let i = 0; i < 3; i++) game._update(1 / 30); game.scene.render(); }); await page.waitForTimeout(30); }

        const p = await page.evaluate(async () => {
            const out = { worker: !!NpcGLB._wk, n: 0, dif: 0, nulo: 0 };
            for (const e of [...NpcGLB._mats.values()].filter((q) => q.D._npcBase && q.D._npcBase.id).slice(0, 6)) {
                const B = e.D._npcBase, it = NpcGLB._ask({ id: B.id, look: e.look });
                let r = it.next();
                while (!r.done) { await new Promise((q) => setTimeout(q, 2)); r = it.next(); }
                const here = NpcGLB._run(NpcGLB._paintPixels(B, e.look));
                out.n++;
                if (!r.value) out.nulo++; else for (let i = 0; i < here.length; i++) if (here[i] !== r.value[i]) out.dif++;
            }
            return out;
        });
        c.ok(p.worker && p.n > 2 && !p.nulo && p.dif === 0, `o pintor no Worker faz os mesmos pixels da página (${p.n} roupas, ${p.dif} diferentes)`);

        const m = await page.evaluate(() => {
            const S = game.scene, mk = (n) => { const a = BABYLON.MeshBuilder.CreateBox(n, { size: 1 }, S); a.material = new BABYLON.StandardMaterial(n, S); a.material.isReadyForSubMesh(a, a.subMeshes[0], false); return a; };
            const a = mk('t_a'), b = mk('t_b'), d = (q) => q.subMeshes[0].materialDefines;
            const prep = () => { for (const q of [a, b]) { const M = q.subMeshes[0].getMaterial(); M.isReadyForSubMesh(q, q.subMeshes[0], false); d(q).markAsProcessed(); } };
            prep(); a.material.diffuseTexture = new BABYLON.Texture(null, S);
            const own = d(a).isDirty, other = d(b).isDirty;
            prep(); b.material = a.material; a.material.isReadyForSubMesh(b, b.subMeshes[0], false); prep(); a.material.backFaceCulling = !a.material.backFaceCulling;
            const both = d(a).isDirty && d(b).isDirty;
            const multi = new BABYLON.MultiMaterial('t_m', S); multi.subMaterials.push(a.material); a.material = multi;
            prep(); multi.subMaterials[0].diffuseTexture = null;
            const inMulti = d(a).isDirty;
            const t = performance.now(); for (let i = 0; i < 200; i++) { const x = new BABYLON.StandardMaterial('t_x', S); x.backFaceCulling = false; x.dispose(); }
            const ms = (performance.now() - t) / 200;
            a.dispose(); b.dispose(); multi.dispose();
            return { own, other, both, inMulti, ms, malhas: S.meshes.length };
        });
        c.ok(m.own && !m.other && m.both && m.inMulti, `mudar um material marca quem o usa, e só (inclusive dentro de um MultiMaterial): ${JSON.stringify(m)}`);

        const b = await page.evaluate(() => {
            let glb = 0, sobra = 0, sem = 0, falta = 0;
            for (const C of Char3D.npcs.values()) {
                if (!C._built || !C.pal) continue;
                const has = !!(C.body || C.polyMesh);
                if (C._dressed()) { glb++; if (has) sobra++; } else { sem++; if (!has) falta++; }
            }
            return { glb, sobra, sem, falta };
        });
        c.ok(b.glb > 5 && b.sobra === 0 && b.falta === 0, `NPC de GLB sem o corpo escondido do gerador; quem não tem GLB tem o corpo: ${JSON.stringify(b)}`);

        const r = await page.evaluate(() => {
            const R = RioTraffic, E = RoadPlan.edges, D = R._dests().all, buf = [];
            const cost = (s0, L) => { let s = s0, t = 0; for (const e of L) { const o = R._next(s, true, buf).slice(); let k = 0; while (k < o.length && E[o[k] >> 1] !== e) k += 3; if (k >= o.length) return NaN; t += e.len / (R.SPEED[e.cls] || 1) + R.TURN_COST[o[k + 1]] + (R._head(o[k]).signal ? 2 : 0); s = o[k]; } return t; };
            let n = 0, bad = 0, ms = 0;
            for (let i = 0; i < 40; i++) {
                const s = ((i * 37) % E.length) * 2, d = D[(i * 53) % D.length];
                if (!R._valid(s, true)) continue;
                R._links = null; const a = R.path(s, d), t = performance.now(), b = R.path(s, d); ms += performance.now() - t; n++;
                if (!a !== !b || (a && !(Math.abs(cost(s, a) - cost(s, b)) < 1e-6 && b.length))) bad++;
            }
            return { n, bad, ms: +(ms / n).toFixed(2) };
        });
        c.ok(r.n > 20 && r.bad === 0, `rota válida e igual com os custos guardados (${r.n} rotas, ${r.ms} ms cada)`);

        // a busca dirigida ao destino (A*) acha o MENOR custo: comparada com um Dijkstra simples, sem estimativa
        const o = await page.evaluate(() => {
            const R = RioTraffic, N = RoadPlan.edges.length * 2, D = R._dests().all, buf = [], out = { n: 0, pior: 0, falta: 0 };
            const links = Array.from({ length: N }, (_, s) => R._costs(s, buf));
            const spent = (s0, L) => { let s = s0, t = 0; for (const e of L) { const K = links[s]; let k = 0; while (k < K.length && RoadPlan.edges[K[k] >> 1] !== e) k += 2; if (k >= K.length) return Infinity; t += K[k + 1]; s = K[k]; } return t; };
            for (let i = 0; i < 25; i++) {
                const s0 = ((i * 61) % RoadPlan.edges.length) * 2, dest = D[(i * 29) % D.length];
                if (!R._valid(s0, true)) continue;
                const dist = new Float64Array(N).fill(Infinity), fila = [s0]; dist[s0] = 0;
                while (fila.length) { const s = fila.shift(); for (let k = 0; k < links[s].length; k += 2) { const t = links[s][k], d = dist[s] + links[s][k + 1]; if (d < dist[t] - 1e-9) { dist[t] = d; fila.push(t); } } }
                let best = Infinity;
                for (let s = 0; s < N; s++) if (s !== s0 && R._head(s) === dest) best = Math.min(best, dist[s]);
                const L = R.path(s0, dest);
                if (!L !== !(best < Infinity)) { out.falta++; continue; }
                out.n++; if (L) out.pior = Math.max(out.pior, spent(s0, L) - best);
            }
            return out;
        });
        c.ok(o.n > 15 && o.falta === 0 && o.pior < 1e-6, `a rota dirigida ao destino é a de menor custo: ${JSON.stringify(o)}`);

        // quadros do meio do culling: malha criada entra na hora, destruída sai na hora, e um salto da câmera varre tudo
        const q = await page.evaluate(() => {
            const C = game.renderCuller, S = game.scene, has = (m) => { const L = C._candidates(); return L.data.slice(0, L.length).includes(m); };
            while (C._tick % 3 !== 0) C._candidates();
            const m = BABYLON.MeshBuilder.CreateBox('t_nova', { size: 1 }, S); m.position.set(Zones.cx, 1, Zones.cz);
            const nova = has(m), meio = C._tick % 3 !== 0;
            m.dispose();
            const morta = has(m);
            while (C._tick % 3 !== 0) C._candidates();
            C._lx += 50; C._full = true;
            const d = BABYLON.MeshBuilder.CreateBox('t_off', { size: 1 }, S); d.position.set(Zones.cx, 1, Zones.cz); d.setEnabled(false); C._candidates();
            while (C._tick % 3 !== 0) C._candidates();
            d.setEnabled(true); C._lx += 50;
            const salto = has(d); d.dispose();
            return { nova, meio, morta, salto };
        });
        c.ok(q.nova && q.meio && !q.morta && q.salto, `culling entre varreduras: ${JSON.stringify(q)}`);

        // a cabine do atropelamento: a mesma forma serve de novo, e as em uso não são destruídas ao passar do limite
        const k = await page.evaluate(() => {
            const P = PhysRagdoll, S = game.scene, prof = [[-1, 0.5], [0, 1], [1, 0.5]], a = P.cabShape(S, 't0', prof, 0.8, 0.3, 0.4), same = P.cabShape(S, 't0', prof, 0.8, 0.3, 0.4) === a;
            const uso = { cab: { shape: a.shape } }; P.live.add(uso);
            for (let i = 1; i <= P.CABS + 5; i++) P.cabShape(S, 't' + i, prof, 0.8, 0.3, 0.4);
            const fica = P._cabs.get('t0') === a, n = P._cabs.size; P.live.delete(uso);
            const perfis = Object.entries(CarArt3D._defs).filter(([id]) => !id.endsWith('@hd')).map((e) => e[1]), prontos = perfis.filter((D) => D._prof).length;
            return { same, fica, n, max: P.CABS, fatias: a.kids.length, prontos, perfis: perfis.length, hd: Object.keys(CarArt3D._defs).filter((id) => !id.includes('@')).every((id) => CarArt3D.profileOf(id + '@hd') === CarArt3D.profileOf(id)) };
        });
        c.ok(k.same && k.fica && k.n <= k.max && k.fatias === 2 && k.prontos === k.perfis && k.hd, `forma da cabine guardada e perfis dos carros prontos na carga: ${JSON.stringify(k)}`);
        c.noErrors(errors, 'alta velocidade');
        await close();
    },
};
