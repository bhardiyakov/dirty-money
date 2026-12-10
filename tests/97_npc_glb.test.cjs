// AS NPCs MULHERES EM GLB (art/NpcGLB.js — assets/personagens/mulher_base.glb): o modelo feminino no lugar do boneco do gerador,
// pintado com as cores da ficha de cada NPC. Confere: as mulheres por perto viram GLB (o corpo do gerador escondido), em pé e na altura
// de gente; homens e fardadas ficam no gerador; a mesma NPC tem sempre a mesma combinação de cores; e ?npcglb=0 desliga.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'npc_glb',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            if (SafeMode._obs) { game.scene.onAfterRenderObservable.remove(SafeMode._obs); SafeMode._obs = null; }
            game.player.teleport(new BABYLON.Vector3(63, 0, 30)); game.camera.snapTo(game.player.position);
        });
        await gameWait(page, 6, 400000);
        // as mulheres do gerador perto do jogador (perto = nível de detalhe alto, o GLB vale)
        const staged = await page.evaluate(() => {
            const P = game.player.position, cand = game.npcManager.npcs.filter((n) => n.alive && !n.isCop && n.actor && NpcGLB.wants(NpcGLB.specOf(n.actor))).slice(0, 6);
            cand.forEach((n, i) => { const q = game.nav.closestPoint(new BABYLON.Vector3(P.x + 4 + (i % 3) * 4, 0, P.z + 3 + Math.floor(i / 3) * 5), 8); if (!q) return; game.nav.crowd.agentTeleport(n.index, q); n.transform.position.copyFrom(q); });
            return cand.length;
        });
        c.ok(staged > 0, `há NPCs mulheres sem farda na cidade (${staged})`);
        const look = () => page.evaluate(() => {
            const P = game.player.position, out = [];
            let men = 0, menGlb = 0, uni = 0, uniGlb = 0;
            for (const [a, C] of Char3D.npcs) {
                const sp = NpcGLB.specOf(a), id = a.npcType + ':' + a.npcRow;
                if (sp && sp.gender === 'm') { men++; if (C.glb) menGlb++; }
                if (sp && sp.gender === 'f' && !NpcGLB.wants(sp)) { uni++; if (C.glb) uniGlb++; }
                if (!C.glb || !C.glb._on || Math.hypot(C.root.position.x - P.x, C.root.position.z - P.z) > 25) continue;
                const g = C.glb;
                g.mesh.computeWorldMatrix(true); g.mesh.refreshBoundingInfo(true);
                const bb = g.mesh.getBoundingInfo().boundingBox, gy = C.root.position.y - (C.model.lift || 0);
                out.push({
                    id, key: g.look && g.look.key, tex: !!(g.material && g.material.diffuseTexture && g.material.diffuseTexture.isReady()),
                    body: [C.body, C.polyMesh].filter((m) => m && m.isEnabled()).length, top: +(bb.maximumWorld.y - gy).toFixed(2), foot: +(bb.minimumWorld.y - gy).toFixed(2),
                });
            }
            return { out, men, menGlb, uni, uniGlb };
        });
        let A = null;
        for (let k = 0; k < 10; k++) {
            await gameWait(page, 2, 120000);
            A = await look();
            if (A.out.length && A.out.every((o) => o.tex)) break;
        }
        const n = A.out.length;
        c.ok(n > 0, `NPCs mulheres por perto em GLB (${n})`);
        c.ok(n && A.out.every((o) => o.tex), 'a textura pintada pronta em todas');
        c.ok(n && A.out.every((o) => o.body === 0), 'o corpo do gerador escondido nelas');
        c.ok(n && A.out.every((o) => o.top > 1.35 && o.top < 2.1 && Math.abs(o.foot) < 0.15), `em pé, altura de gente (${A.out.map((o) => o.top + '/' + o.foot).join(' ')})`);
        c.ok(A.men > 0 && A.menGlb === 0, `homens ficam no gerador (${A.menGlb} de ${A.men} em GLB)`);
        c.ok(A.uniGlb === 0, `fardadas, capacete e colete ficam no gerador (${A.uniGlb} de ${A.uni})`);
        const keys = new Set(A.out.map((o) => o.key));
        c.ok(n < 2 || keys.size > 1, `cores variadas entre elas (${keys.size} combinações em ${n})`);

        // a mesma NPC, as mesmas cores (depois de andar um tempo)
        await gameWait(page, 6, 200000);
        const B = await look(), before = new Map(A.out.map((o) => [o.id, o.key]));
        const same = B.out.filter((o) => before.has(o.id));
        c.ok(same.every((o) => o.key === before.get(o.id)), `a mesma NPC mantém as cores (${same.length} conferidas)`);
        c.noErrors(errors, 'npc_glb');
        await close();

        // ?npcglb=0: todas no gerador
        const O = await boot(ctx, { query: 'npcglb=0' });
        O.page.setDefaultTimeout(0);
        await gameWait(O.page, 4, 400000);
        const off = await O.page.evaluate(() => [...Char3D.npcs].filter(([, C]) => C.glb).length);
        c.ok(off === 0, `?npcglb=0 deixa todas no gerador (${off} em GLB)`);
        await O.close();
    },
};
