// OS NPCs EM GLB (art/NpcGLB.js — assets/personagens/*.glb): os modelos de verdade (mulher, idosa, homem magro, gordo, idoso) no
// lugar do boneco do gerador, com as cores da ficha e o traje do tipo. Confere: os NPCs por perto viram GLB (o corpo do gerador
// escondido), em pé e na altura de gente; mais de um modelo na rua; fardas, capacete e máscara ficam no gerador; o traje escolhido é
// fixo pela variante (e as peças de malha — saia, chapéu — aparecem); a mesma pessoa mantém as cores; os homens magros JÁ VESTIDOS
// (trabalho, regata, casaco, sem camisa, sunga) e as mulheres já vestidas (biquíni, vestido, casaco, shorts; e o manequim careca) montam em pé, com a textura pintada, e o traje segue o contexto (praia, corrida, frio,
// ida ao trabalho) e não muda depois de sorteado; ?npcglb=0 desliga.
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
            // + um homem magro em cada traje modelado (o traje forçado no ator: NpcGLB.dressFor guarda o sorteio em a._glbOut)
            const DR = Object.keys(NpcGLB.MODELS).filter((m) => NpcGLB.MODELS[m].dressed);
            for (const m of DR) {
                const base = /^(mulher|pm_mulher)/.test(m) ? 'mulher' : 'homem_magro';
                const n = game.npcManager.npcs.find((n) => { if (!n.alive || n.isCop || !n.actor || L.includes(n)) return false; const I = NpcGLB.identOf(n.actor), K = I && NpcGLB.pick(I.type, I.v); return K && K.model === base; });
                if (!n) continue;
                const I = NpcGLB.identOf(n.actor), D = NpcGLB.MODELS[m].dressed;
                n.actor._glbOut = new Map([[I.type + '#' + I.v, { model: m, top: D.top, legs: D.legs, hat: null, w: 1, uniform: !!NpcGLB.MODELS[m].uniform, band: NpcGLB.MODELS[m].band ? [46, 160, 67] : null }]]);
                const C = Char3D.npcs.get(n.actor); if (C) C._glbKey = null;
                L.push(n);
            }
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
                const I = NpcGLB.identOf(a), id = a.npcType + ':' + a.npcRow + ':' + (a._born || 0);      // (_born: quem reaparece é outra pessoa)
                if (I && /^(pm_|bope_|exercito|socorrista|civil_motoboy|trafic_mascarado)/.test(I.type) && !NpcGLB._forced(a, I)) { uni++; if (C.glb) uniGlb++; }      // (_forced: the uniforms with their own GLB — NpcGLB.FORCE)
                if (!C.glb || !C.glb._on || Math.hypot(C.root.position.x - P.x, C.root.position.z - P.z) > 25) continue;
                const g = C.glb, staged = window.__st.some((n) => n.actor === a);
                g.mesh.computeWorldMatrix(true); g.mesh.refreshBoundingInfo(true);
                const bb = g.mesh.getBoundingInfo().boundingBox, gy = C.root.position.y - (C.model.lift || 0);
                out.push({
                    id, staged, model: g.modelId, key: g.look && g.look.key, hat: g.look && g.look.hat, dress: !!(g.look && g.look.skirt), extras: (g.extras || []).length,
                    tex: !!(g.material && g.material.diffuseTexture && g.material.diffuseTexture.isReady()),
                    body: [C.body, C.polyMesh].filter((m) => m && m.isEnabled()).length, top: +(bb.maximumWorld.y - gy).toFixed(2), foot: +(bb.minimumWorld.y - gy).toFixed(2),
                });
            }
            return { out, uni, uniGlb };
        });
        let A = null, prev = -1;
        for (let k = 0; k < 12; k++) {                                     // (the builds are streamed — NpcGLB.pump: wait until the count stops growing)
            await gameWait(page, 2, 120000);
            A = await look();
            const ns = A.out.filter((o) => o.staged).length;
            if (ns >= Math.min(3, staged.n) && ns === prev && A.out.every((o) => o.tex)) break;
            prev = ns;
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
        // o esqueleto enxuto (HeroGLB.lite: 50 ossos) deforma igual ao inteiro (78): mesma pose, mão abrindo e fechando
        const lite = await page.evaluate(() => {
            for (const [, C] of Char3D.npcs) {
                const R = C.glb;
                if (!R || !R._on || !R.D._full) continue;
                const F = new HeroGLBRig(C.scene, C, R.D._full, { name: 'cmp', material: R.material });
                F.style = R.style; F.headK = R.headK; F._rest(C.model);      // (headK: a cabeça em escala do modelo — NpcGLB.MODELS[].head)
                for (const cv of [0, 0, 0.6, 0.6, 0, 0]) for (const X of [R, F]) { X.curl = { R: cv, L: 0.3 - cv / 2 }; X._apply(C._B); X.skel.prepare(true); }      // (true: o Babylon só prepara uma vez por quadro — sem isso valem as matrizes do último quadro desenhado)
                const a = (R.mesh0 ? R.mesh0() : R.mesh).getPositionData(true), b = F.mesh.getPositionData(true);      // (a malha inteira: de longe o NPC mostra a reduzida)
                let mx = 0;
                for (let i = 0; i < a.length; i++) mx = Math.max(mx, Math.abs(a[i] - b[i]));
                const r = { bones: R.skel.bones.length, full: F.skel.bones.length, cm: mx * 100 };
                F.dispose(); R._show(true);
                return r;
            }
            return null;
        });
        c.ok(lite && lite.bones < lite.full && lite.cm < 0.01, `esqueleto enxuto deforma igual (${lite ? lite.bones + ' de ' + lite.full + ' ossos, diferença ' + lite.cm.toFixed(4) + ' cm' : 'sem NPC'})`);
        const dr = st.filter((o) => /^(homem_magro_|mulher_(bikini|vestido|casaco|shorts|careca)|soldado_|pm_|mototaxi|bandido_|socorrista|flanelinha|motoboy)/.test(o.model));
        c.ok(dr.length >= 16, `homens e mulheres já vestidos em pé e pintados (${dr.map((o) => o.model).join(', ')})`);
        // o traje pelo contexto: quem nada vai de sunga ou sem camisa, quem corre de regata, no frio de casaco, indo trabalhar de bermuda
        // e camiseta; o sorteio fica guardado (a mesma pessoa não troca de roupa)
        const ctxR = await page.evaluate(() => {
            const share = (type, npc, set, N = 200, model = 'homem_magro') => {
                let k = 0;
                for (let i = 0; i < N; i++) { const a = { _npc: npc, mesh: null }; const P = NpcGLB.dressFor({ model, top: 'tee', legs: 'pants', hat: null, w: 1 }, { type, v: i % 4 }, a); if (set.includes(P.model)) k++; }
                return k / N;
            };
            const g = game.dayNight, h0 = g.hour, n0 = g.night, W = Weather.cur, k0 = W && W.k, pos = new BABYLON.Vector3(1e6, 0, 1e6);
            if (W) W.k = 0;      // (tempo seco: o clima é sorteado e a chuva veste casaco em quem vai trabalhar)
            const r = { swim: share('civil_banhista', { role: 'swim', position: pos }, ['homem_magro_sunga', 'homem_magro_semcamisa']), jog: share('civil_skatista', { role: 'jog', position: pos }, ['homem_magro_regata']) };
            r.bikini = share('civil_praia', { role: 'swim', position: pos }, ['mulher_bikini'], 200, 'mulher');
            r.run = share('civil_corredora', { role: 'jog', position: pos }, ['mulher_shorts'], 200, 'mulher');
            g.hour = 8; g.night = 0; r.work = share('civil_trabalhador', { role: null, position: pos }, ['homem_magro_trabalho']);
            g.hour = 23; g.night = 1; r.cold = share('civil_estudante', { role: null, position: pos }, ['homem_magro_casaco']);
            g.hour = h0; g.night = n0; if (W) W.k = k0;
            const a = { _npc: { role: 'swim', position: pos } }, I = { type: 'civil_banhista', v: 1 }, p1 = NpcGLB.dressFor({ model: 'homem_magro' }, I, a).model;
            a._npc.role = null; r.keep = NpcGLB.dressFor({ model: 'homem_magro' }, I, a).model === p1;
            // NA AREIA (sem papel de praia: só o chão): 90% dos homens de banho, toda mulher de biquíni, o gordo de sunga pintada
            let sp = null;
            for (let x = -1500; x < 1500 && !sp; x += 6) for (let z = -1500; z < 1500 && !sp; z += 6) if (Footprints.isSand(x, z)) sp = new BABYLON.Vector3(x, 0, z);
            if (sp) {
                r.sandM = share('civil_trabalhador', { role: null, position: sp }, ['homem_magro_sunga', 'homem_magro_semcamisa']);
                r.sandF = share('civil_executiva', { role: null, position: sp }, ['mulher_bikini'], 200, 'mulher');
                let k = 0;
                for (let i = 0; i < 200; i++) if (NpcGLB.dressFor({ model: 'homem_gordo', top: 'tee', legs: 'pants', hat: null, w: 1 }, { type: 'civil_torcedor', v: i % 4 }, { _npc: { role: null, position: sp } }).legs === 'swim') k++;
                r.sandG = k / 200;
            }
            // FARDAS: o tipo → o modelo; na operação metade de balaclava; o mototaxista de colete
            const f = (a, type) => { const P = NpcGLB._forced(a, { type, v: 0 }); return P && P.model; };
            r.farda = [f({}, 'exercito'), f({}, 'bope_capacete'), f({}, 'bope_touca'), f({}, 'pm_policial_f'), f({}, 'pm_policial'), f({ _mototaxi: true }, 'civil_mano'), f({}, 'socorrista'), f({}, 'civil_motoboy'), f({ _flanelinha: true }, 'civil_ambulante')];
            let b = 0;
            for (let i = 0; i < 200; i++) if (f({ _op: true }, 'pm_policial') === 'pm_balaclava') b++;
            r.op = b / 200;
            // BANDIDOS: no fundo da favela quase todos de camisa de time; na borda metade playboy; o pano da cabeça na cor da facção
            const gang = (gf, d) => { const n = {}; let cv = 0, nb = 0; for (let i = 0; i < 400; i++) { const P = NpcGLB._forced({ _gang: { f: gf, d } }, { type: 'trafic_fuzil', v: i % 8 }); n[P.model] = (n[P.model] || 0) + 1; if (P.band) { nb++; if (P.band[1] > P.band[0]) cv++; } } return { n, green: nb ? cv / nb : -1 }; };      // (verde entre os que usam o pano: o playboy não usa)
            r.gIn = gang('cv', 0.8); r.gEdge = gang('cpc', 0.1);
            return r;
        });
        c.ok(ctxR.sandM >= 0.8 && ctxR.sandF === 1 && ctxR.sandG >= 0.8, `na areia: homens ${Math.round(ctxR.sandM * 100)}% de sunga/sem camisa · mulheres ${Math.round(ctxR.sandF * 100)}% de biquíni · gordo ${Math.round(ctxR.sandG * 100)}% de sunga`);
        c.ok(ctxR.farda.join() === 'soldado_exercito,pm_bope,pm_balaclava,pm_mulher,pm_homem,mototaxi,socorrista,motoboy,flanelinha' && ctxR.op > 0.35 && ctxR.op < 0.65, `fardas (${ctxR.farda.join(', ')}) · operação ${Math.round(ctxR.op * 100)}% de balaclava`);
        const NpcFavela = ['bandido_flamengo', 'bandido_vasco', 'bandido_01', 'bandido_02'];
        const gi = ctxR.gIn.n, ge = ctxR.gEdge.n, pIn = (gi.bandido_playboy || 0) / 400, pEdge = (ge.bandido_playboy || 0) / 400;
        c.ok(pIn < 0.3 && pEdge > 0.35 && pEdge < 0.65 && NpcFavela.every((m) => gi[m] > 50) && ctxR.gIn.green === 1 && ctxR.gEdge.green === 0, `bandidos: no fundo ${Math.round(pIn * 100)}% playboy (${NpcFavela.map((m) => m + ' ' + gi[m]).join(', ')}) · na borda ${Math.round(pEdge * 100)}% playboy · pano verde no C.V ${Math.round(ctxR.gIn.green * 100)}%, no C.P.C ${Math.round(ctxR.gEdge.green * 100)}%`);
        c.ok(ctxR.bikini > 0.7 && ctxR.run > 0.7, `mulheres: nadando ${Math.round(ctxR.bikini * 100)}% de biquíni · correndo ${Math.round(ctxR.run * 100)}% de shorts`);
        c.ok(ctxR.swim > 0.8 && ctxR.jog > 0.5 && ctxR.work > 0.45 && ctxR.cold > 0.3 && ctxR.keep, `traje pelo contexto (nadando ${Math.round(ctxR.swim * 100)}% praia · correndo ${Math.round(ctxR.jog * 100)}% regata · 8h ${Math.round(ctxR.work * 100)}% bermuda e camiseta · noite ${Math.round(ctxR.cold * 100)}% casaco) e guardado na pessoa`);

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
