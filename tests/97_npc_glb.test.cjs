// OS NPCs EM GLB (art/NpcGLB.js — assets/personagens/*.glb): os modelos de verdade (mulher, idosa, homem magro, gordo, idoso) no
// lugar do boneco do gerador, com as cores da ficha e o traje do tipo. Confere: os NPCs por perto viram GLB (o corpo do gerador
// escondido), em pé e na altura de gente; mais de um modelo na rua; fardas, capacete e máscara ficam no gerador; o traje escolhido é
// fixo pela variante (e as peças de malha — saia, chapéu — aparecem); a mesma pessoa mantém as cores; ?npcglb=0 desliga.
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
        // NPCs de modelos diferentes perto do jogador, parados (de pé: a altura medida é a da pose de parado)
        const staged = await page.evaluate(() => {
            const P = game.player.position, by = new Map();
            for (const n of game.npcManager.npcs) {
                if (!n.alive || n.isCop || !n.actor) continue;
                const I = NpcGLB.identOf(n.actor), K = I && NpcGLB.pick(I.type, I.v);
                if (K && (by.get(K.model) || []).length < 2) by.set(K.model, [...(by.get(K.model) || []), n]);
            }
            const L = [...by.values()].flat().slice(0, 8);
            window.__st = [];
            L.forEach((n, i) => {
                const q = game.nav.closestPoint(new BABYLON.Vector3(P.x - 3 + (i % 4) * 2.5, 0, P.z + 4 + Math.floor(i / 4) * 3), 8);
                if (!q) return;
                n.__q = q; window.__st.push(n);
                const A = n.actor; A.__p0 = A.play; A.play = function (a, b, o) { return A.__p0.call(this, 'idle', 'none', o); };
            });
            game.scene.onBeforeRenderObservable.add(() => { for (const n of window.__st) if (n.alive) { n.setSpeed(0); n.nav.crowd.agentTeleport(n.index, n.__q); n.transform.position.copyFrom(n.__q); } });
            return { n: window.__st.length, models: by.size };
        });
        c.ok(staged.n > 0 && staged.models >= 2, `NPCs de ${staged.models} modelos GLB na cidade (${staged.n} postos perto)`);
        const look = () => page.evaluate(() => {
            const P = game.player.position, out = [];
            let uni = 0, uniGlb = 0;
            for (const [a, C] of Char3D.npcs) {
                const I = NpcGLB.identOf(a), id = a.npcType + ':' + a.npcRow;
                if (I && /^(pm_|bope_|exercito|socorrista|civil_motoboy|trafic_mascarado)/.test(I.type)) { uni++; if (C.glb) uniGlb++; }
                if (!C.glb || !C.glb._on || Math.hypot(C.root.position.x - P.x, C.root.position.z - P.z) > 25) continue;
                const g = C.glb, staged = window.__st.some((n) => n.actor === a);
                g.mesh.computeWorldMatrix(true); g.mesh.refreshBoundingInfo(true);
                const bb = g.mesh.getBoundingInfo().boundingBox, gy = C.root.position.y - (C.model.lift || 0);
                out.push({
                    id, staged, model: g.modelId, key: g.look && g.look.key, hat: g.look && g.look.hat, dress: g.look && g.look.legs === 'dress', extras: (g.extras || []).length,
                    tex: !!(g.material && g.material.diffuseTexture && g.material.diffuseTexture.isReady()),
                    body: [C.body, C.polyMesh].filter((m) => m && m.isEnabled()).length, top: +(bb.maximumWorld.y - gy).toFixed(2), foot: +(bb.minimumWorld.y - gy).toFixed(2),
                });
            }
            return { out, uni, uniGlb };
        });
        let A = null;
        for (let k = 0; k < 12; k++) {
            await gameWait(page, 2, 120000);
            A = await look();
            if (A.out.filter((o) => o.staged).length >= Math.min(3, staged.n) && A.out.every((o) => o.tex)) break;
        }
        const n = A.out.length, st = A.out.filter((o) => o.staged);
        c.ok(n > 0, `NPCs por perto em GLB (${n}: ${[...new Set(A.out.map((o) => o.model))].join(', ')})`);
        c.ok(n && A.out.every((o) => o.tex), 'a textura pintada pronta em todos');
        c.ok(n && A.out.every((o) => o.body === 0), 'o corpo do gerador escondido neles');
        c.ok(st.length && st.every((o) => o.top > 1.3 && o.top < 2.2 && Math.abs(o.foot) < 0.15), `parados em pé, altura de gente (${st.map((o) => o.model + ' ' + o.top + '/' + o.foot).join(' · ')})`);
        c.ok(A.uniGlb === 0, `fardas, capacete e máscara ficam no gerador (${A.uniGlb} de ${A.uni} em GLB)`);
        c.ok(A.out.every((o) => o.extras === (o.hat ? 1 : 0) + (o.dress ? 1 : 0)), `chapéu e saia como peças de malha (${A.out.filter((o) => o.extras).length} com peça)`);
        const keys = new Set(A.out.map((o) => o.key));
        c.ok(n < 2 || keys.size > 1, `cores e trajes variados (${keys.size} combinações em ${n})`);
        // o traje é fixo pela variante (o mesmo sorteio sempre)
        const fixed = await page.evaluate(() => Object.keys(NpcGLB.TYPES).every((t) => [0, 1, 2, 3].every((v) => JSON.stringify(NpcGLB.pick(t, v)) === JSON.stringify(NpcGLB.pick(t, v)))));
        c.ok(fixed, 'o modelo e o traje de cada variante são sempre os mesmos');

        // a mesma pessoa, as mesmas cores (depois de um tempo)
        await gameWait(page, 6, 200000);
        const B = await look(), before = new Map(A.out.map((o) => [o.id, o.key]));
        const same = B.out.filter((o) => before.has(o.id));
        c.ok(same.every((o) => o.key === before.get(o.id)), `cada NPC mantém as cores (${same.length} conferidos)`);
        c.noErrors(errors, 'npc_glb');
        await close();

        // ?npcglb=0: todos no gerador
        const O = await boot(ctx, { query: 'npcglb=0' });
        O.page.setDefaultTimeout(0);
        await gameWait(O.page, 4, 400000);
        const off = await O.page.evaluate(() => [...Char3D.npcs].filter(([, C]) => C.glb).length);
        c.ok(off === 0, `?npcglb=0 deixa todos no gerador (${off} em GLB)`);
        await O.close();
    },
};
