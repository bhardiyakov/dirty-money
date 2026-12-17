// REAÇÕES PARCIAIS E LEVANTAR (art/Flinch.js, combat/Ragdoll.js, art/Char3D.js — a transição —, o gerador: lie_f/getup_f):
//   • o tranco no ombro leva a mão PARA ONDE o tiro empurra, o tronco gira, os ossos continuam rotações puras, e tudo some sozinho;
//   • a altura do impacto escolhe a região (cabeça, peito, barriga, perna) e o tipo do golpe, quando não há altura;
//   • uma bala de verdade (Combat) num pedestre dá o tranco nele, sem parar a animação;
//   • arremessado de frente para onde voa: deita DE BRUÇOS ('lie_f') e levanta com o 'getup_f'; de costas: 'lie' e 'getup';
//     o boneco 3D recebe os clipes novos do gerador e a troca para deitar/levantar usa a mistura mais longa.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'reacoes',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true;
            const C = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3));
        });
        await gameWait(page, 2, 400000);

        // ------------------------------------------------------------------ o tranco nos ossos (o jogador)
        const f = await page.evaluate(() => {
            const C = game.player.char3d, B = C && C._B;
            if (!B) return { no3d: true };
            const pos = (b) => [B[b * 12 + 3], B[b * 12 + 7], B[b * 12 + 11]];
            const det = (b) => { const d = b * 12, a = B; return a[d] * (a[d + 5] * a[d + 10] - a[d + 6] * a[d + 9]) - a[d + 1] * (a[d + 4] * a[d + 10] - a[d + 6] * a[d + 8]) + a[d + 2] * (a[d + 4] * a[d + 9] - a[d + 5] * a[d + 8]); };
            const save = B.slice(), h = C.actor.heading || 0, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
            const h0 = pos(6), s0 = pos(4);
            // tiro pela frente no ombro direito, no pico
            C.actor._flinch = [{ t0: Flinch.now() - Config.art.flinch.peak, region: 'chest', dx: -fx, dz: -fz, ox: rx * 0.2, oz: rz * 0.2, p: 1 }];
            Flinch.apply(C);
            const h1 = pos(6), s1 = pos(4), dets = Array.from({ length: 16 }, (_, i) => det(i));
            B.set(save);
            // fora da vida: some
            C.actor._flinch = [{ t0: Flinch.now() - 5, region: 'head', dx: 1, dz: 0, ox: 0, oz: 0, p: 1 }];
            Flinch.apply(C);
            const gone = C.actor._flinch === null && B.every((v, i) => v === save[i]);
            // a região pela altura e pelo golpe
            const reg = (o) => { const a = { actor: { heading: 0 } }; Flinch.hit(a, Object.assign({ dx: 1, dz: 0 }, o)); return a.actor._flinch[0].region; };
            return {
                handBack: h0[1] - h1[1], shBack: s0[1] - s1[1], detOk: dets.every((d) => Math.abs(d - 1) < 1e-3), gone,
                regions: [reg({ y: 1.7 }), reg({ y: 1.3 }), reg({ y: 0.9 }), reg({ y: 0.4 }), reg({ kind: 'punch' }), reg({ kind: 'kick' })].join(','),
            };
        });
        c.ok(!f.no3d, 'o jogador é 3D (os ossos estão lá)');
        c.ok(f.handBack > 8 && f.shBack > 3, `tiro pela frente no ombro: a mão vai ${f.handBack.toFixed(1)} u e o ombro ${f.shBack.toFixed(1)} u para trás (para onde a bala empurra)`);
        c.ok(f.detOk, 'os ossos continuam rotações puras (sem esticar a malha)');
        c.ok(f.gone, 'passado o tempo do tranco, ele some e os ossos ficam como a animação deixou');
        c.ok(f.regions === 'head,chest,belly,leg,head,belly', `a região pela altura do impacto e pelo golpe: ${f.regions}`);

        // ------------------------------------------------------------------ uma bala de verdade num pedestre
        // (os pedestres 3D ficam a ~75 m do centro, onde o boneco atualiza devagar: o jogador vai até perto do mais próximo)
        await page.evaluate(() => {
            const P = game.player.position;
            const n = game.npcManager.npcs.filter((m) => m.alive && !m.rag && Char3D.shownOf(m.actor))
                .sort((a, b) => Math.hypot(a.position.x - P.x, a.position.z - P.z) - Math.hypot(b.position.x - P.x, b.position.z - P.z))[0];
            if (n) game.player.teleport(new BABYLON.Vector3(n.position.x + 5, 0, n.position.z + 5));
        });
        await gameWait(page, 1, 400000);
        const shot = await page.evaluate(async () => {
            const P = game.player.position;
            const npc = game.npcManager.npcs.filter((n) => n.alive && !n.rag && Char3D.shownOf(n.actor)).sort((a, b) => Math.hypot(a.position.x - P.x, a.position.z - P.z) - Math.hypot(b.position.x - P.x, b.position.z - P.z))[0];
            if (!npc) return { none: true };
            const n = npc.position, ang = Math.atan2(n.x - P.x, n.z - P.z) + Math.PI;
            // o atirador logo à frente do pedestre, mirando nele
            const sx = n.x + Math.sin(ang) * 4, sz = n.z + Math.cos(ang) * 4;
            npc.hp = 999;
            // (parado: andando, a bala às vezes passava pelo lugar onde ele estava — até 5 tiros)
            if (npc.index >= 0) { npc.fsm.setState({ name: 'HOLD', update() {} }); npc.nav.crowd.agentGoto(npc.index, npc.nav.closestPoint(npc.position)); }
            const h0 = Flinch.stats.hits, a0 = Flinch.stats.applied, lf = Config.npc.legShotFall;
            Config.npc.legShotFall = false;          // (aqui só o tranco: a bala na perna derrubaria — NPC._shotReact, testado em 104_cambaleio)
            for (let k = 0; k < 5 && Flinch.stats.hits === h0; k++) {
                const m = npc.position, a2 = Math.atan2(m.x - sx, m.z - sz);
                game.combat.fire({ x: sx, z: sz, angle: a2, owner: 'player', ref: game.player, at: npc }, 'pistol');
                for (let i = 0; i < 20 && Flinch.stats.hits === h0; i++) await new Promise((r) => setTimeout(r, 50));
            }
            for (let i = 0; i < 20 && Flinch.stats.applied === a0; i++) await new Promise((r) => setTimeout(r, 50));
            Config.npc.legShotFall = lf;
            return { hit: Flinch.stats.hits - h0, applied: Flinch.stats.applied - a0, alive: npc.alive };
        });
        if (shot.none) c.note('bala num pedestre: nenhum pedestre 3D por perto — pulado');
        else c.note(`bala num pedestre: ${shot.hit} impacto, ${shot.applied} quadros com o tranco`);
        c.ok(shot.none || (shot.hit >= 1 && shot.applied >= 1), shot.none ? 'sem pedestre 3D por perto (pulado)' : `a bala no pedestre deu o tranco nele (${shot.hit} impacto, ${shot.applied} quadros aplicados)`);

        // ------------------------------------------------------------------ arremessado: de bruços e de costas
        // (o arremesso calculado: com o corpo físico — tests/102_ragdoll_fisico — quem decide o lado é a queda)
        await page.evaluate(() => { Config.ragdoll.phys.on = false; });
        const seq = async (rnd) => page.evaluate(async (rnd) => {
            const P = game.player, h = P.actor.heading || 0, r = Math.random;
            Math.random = () => rnd; P.ragdoll({ dx: Math.sin(h), dz: Math.cos(h), power: 6 }); Math.random = r;
            const R = P.rag, log = [], seen = new Set();
            const obs = game.scene.onBeforeRenderObservable.add(() => {
                const k = R.done ? 'fim' : P.actor.clip && P.actor.clip.name;
                if (k && !seen.has(k)) { seen.add(k); log.push(k); }
                const C3 = P.char3d; if (C3 && C3._fadeT >= 0 && C3._fadeDur > 0) seen.add('fadeFall');
            });
            for (let i = 0; i < 400 && !R.done; i++) await new Promise((res) => setTimeout(res, 50));
            game.scene.onBeforeRenderObservable.remove(obs);
            const K = P.char3d && P.char3d.model && P.char3d.model.clips;
            return { prone: R.prone, log: log.join('>'), done: R.done, fadeFall: seen.has('fadeFall'), got3d: !!(K && K.get && ['lie_f:none', 'getup_f:none'].every((k) => K.has(k))) };
        }, rnd);
        const fr = await seq(0.1), bk = await seq(0.9);
        c.ok(fr.prone && /lie_f>getup_f/.test(fr.log) && fr.done, `de frente para onde voa: de bruços e levanta empurrando o chão (${fr.log})`);
        c.ok(fr.got3d, 'o boneco 3D recebeu do gerador os clipes de bruços (lie_f, getup_f)');
        c.ok(fr.fadeFall, 'deitar e levantar usam a mistura mais longa (Config.art.char3d.fadeFall)');
        c.ok(!bk.prone && /lie>getup/.test(bk.log) && !/lie_f|getup_f/.test(bk.log) && bk.done, `de costas para onde voa: de costas e senta para levantar (${bk.log})`);
        c.ok(errors.length === 0, `sem erros (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
