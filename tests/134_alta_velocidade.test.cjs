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
        c.noErrors(errors, 'alta velocidade');
        await close();
    },
};
