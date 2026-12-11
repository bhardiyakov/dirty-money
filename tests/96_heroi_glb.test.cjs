// O PERSONAGEM PRINCIPAL EM GLB (art/HeroGLB.js — assets/personagens/heroi.glb): o modelo com textura no lugar do boneco do gerador,
// animado pela pose do gerador (retarget dos 16 ossos para o esqueleto dele). Confere: o GLB lido e à mostra, o corpo do gerador
// escondido, o modelo em pé no chão (a altura de gente), andar mexe as pernas, a pistola no pulso do GLB com a mão fechada, e o
// ?heroi=gerador de volta ao boneco antigo.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'heroi_glb',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            if (SafeMode._obs) { game.scene.onAfterRenderObservable.remove(SafeMode._obs); SafeMode._obs = null; }
            game.player.teleport(new BABYLON.Vector3(63, 0, 30)); game.camera.snapTo(game.player.position);
        });
        await gameWait(page, 6, 400000);
        for (let k = 0; k < 10; k++) {
            if (await page.evaluate(() => !!(game.player.char3d && game.player.char3d.glb && game.player.char3d.glb._on))) break;
            await gameWait(page, 2, 120000);
        }
        // a pose do jogador forçada (o jogo escolhe o clipe a cada quadro)
        const force = (n, w) => page.evaluate(([n, w]) => {
            const A = game.player.actor;
            if (!A.__p0) A.__p0 = A.play;
            A.play = n ? function (a, b, o) { return A.__p0.call(this, n, w || 'none', o); } : A.__p0;
            A.play(n || 'idle', w || 'none');
        }, [n, w]);
        const st = await page.evaluate(() => {
            const C = game.player.char3d, g = C && C.glb;
            if (!g) return null;
            g.mesh.computeWorldMatrix(true);
            g.mesh.refreshBoundingInfo(true);
            const bb = g.mesh.getBoundingInfo().boundingBox, gy = C.root.position.y - (C.model.lift || 0);
            return {
                on: g._on, joints: g.D.joints.length, verts: g.mesh.getTotalVertices(), tex: !!(g.material.diffuseTexture && g.material.diffuseTexture.isReady()),
                body: [C.body, C.polyMesh].filter((m) => m && m.isEnabled()).length, top: +(bb.maximumWorld.y - gy).toFixed(2), foot: +(bb.minimumWorld.y - gy).toFixed(2),
            };
        });
        c.ok(st && st.on && st.joints > 16 && st.verts > 1000, `o GLB do jogador à mostra (${st && st.joints} ossos, ${st && st.verts} vértices)`);
        c.ok(st && st.tex, 'a textura do GLB carregada');
        c.ok(st && st.body === 0, `o corpo do gerador escondido (${st && st.body} malhas ligadas)`);
        c.ok(st && st.top > 1.5 && st.top < 2.1 && Math.abs(st.foot) < 0.12, `em pé no chão, altura de gente (topo ${st && st.top} m, pés ${st && st.foot} m)`);

        // andar: as coxas mudam de rotação ao longo do passo
        await force('walk');
        await gameWait(page, 2, 120000);
        const legs = [];
        for (let i = 0; i < 4; i++) {
            legs.push(await page.evaluate(() => { const g = game.player.char3d.glb, k = g.D.joints.findIndex((j) => j.name === 'R_Thigh'); return Array.from(g.W[k]); }));
            await gameWait(page, 0.25, 60000);
        }
        let moved = 0;
        for (let i = 1; i < legs.length; i++) moved = Math.max(moved, ...legs[i].map((v, j) => Math.abs(v - legs[0][j])));
        c.ok(moved > 0.05, `andando, a perna do GLB se mexe (variação ${moved.toFixed(2)})`);

        // pistola: no pulso do GLB, mão fechada
        await page.evaluate(() => { game.player.weapon = 'pistol'; });
        await force('aim', 'pistol');
        await gameWait(page, 3, 120000);
        const gun = await page.evaluate(() => {
            const C = game.player.char3d, g = C.glb, P = C.props.get('pistol');
            if (!P || !P.mesh.isEnabled()) return { prop: false };
            const S = g.scale * (C._sc || 1), u = C.model.unit * (C._sc || 1), w = g.Pc[g.wrist.R];
            const wx = (-w[0] * S) / u, wy = (w[2] * S) / u, wz = (w[1] * S - (C.model.lift || 0)) / u;
            return { prop: true, d: +(Math.hypot(P.B[3] - wx, P.B[7] - wy, P.B[11] - wz) * u).toFixed(3), curl: +g.curl.R.toFixed(2) };
        });
        c.ok(gun.prop && gun.d < 0.2, `a pistola na mão do GLB (a ${gun.d} m do pulso)`);
        c.ok(gun.curl > 0.8, `a mão da arma fechada (${gun.curl})`);
        await force(null);
        await page.evaluate(() => { game.player.weapon = 'none'; });
        // ESTAMPAS e ESTILOS da blusa (NpcGLBPrint): cada camiseta estampada pinta a estampa (parte do pano na cor de destaque, não tudo)
        const prints = await page.evaluate(async () => {
            const out = {};
            for (const id of ['camiseta_listrada', 'camiseta_riscada', 'camisa_xadrez', 'camisa_florida', 'camiseta_camuflada', 'camiseta_tiedye', 'camisa_time', 'regata_basquete', 'camiseta_raglan', 'camiseta_gola', 'camisa_polo', 'camiseta_estampa']) {
                Outfit.owned.add(id); Outfit.wear(id);
                const spec = Outfit.lookSpec(), mid = HeroBust.bodyOf(spec), L = HeroBust.lookOf(spec, mid), D = await HeroGLB.load(NpcGLB.MODELS[mid].url);
                for (let t = 0; t < 100 && !D._npcBase; t++) { NpcGLB._base(game.scene, D); await new Promise((r) => setTimeout(r, 50)); }
                const B = D._npcBase, Q = L.pattern && NpcGLBPrint.prep(B, L);
                let n = 0, m = 0;
                if (Q) for (let i = 0; i < B.S * B.S; i++) { if (B.cls[i] !== 3) continue; n++; const c = NpcGLBPrint.at(Q, i, B.part[i]); if (Math.abs(c[0] - Q.C[0]) + Math.abs(c[1] - Q.C[1]) + Math.abs(c[2] - Q.C[2]) > 0.05) m++; }
                out[id] = { p: L.pattern || null, f: n ? +(m / n).toFixed(3) : 0, key: L.key.includes(L.pattern) };
            }
            return out;
        });
        for (const [id, r] of Object.entries(prints)) c.ok(r.p && r.key && r.f > 0.004 && r.f < 0.97, `estampa ${id}: ${r.p}, ${(r.f * 100).toFixed(1)}% do pano na cor de destaque`);
        c.noErrors(errors, 'heroi_glb');
        await close();

        // ?heroi=gerador: o boneco antigo
        const B = await boot(ctx, { query: 'heroi=gerador' });
        B.page.setDefaultTimeout(0);
        await gameWait(B.page, 4, 400000);
        const old = await B.page.evaluate(() => { const C = game.player.char3d; return { glb: !!(C && C.glb), body: !!(C && ((C.polyMesh && C.polyMesh.isEnabled()) || (C.body && C.body.isEnabled()))) }; });
        c.ok(!old.glb && old.body, `?heroi=gerador volta ao boneco do gerador (${JSON.stringify(old)})`);
        c.noErrors(B.errors, 'heroi_glb gerador');
        await B.close();
    },
};
