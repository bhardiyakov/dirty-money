// MESMA PESSOA (npc/NpcArt.NpcSheet._subst · npc/StreetCrime · npc/StreetLife): um pedestre não troca de "skin" no meio de uma ação.
//   • todo clipe que um NPC pode tocar sai do atlas DELE (ou de um parecido do mesmo atlas) — nunca da folha antiga, que desenhava
//     outra roupa e outra pele (pegar do chão, pular muro, taco, metralhadora…);
//   • o assaltante de rua e o pivete são o próprio pedestre, com a mesma cara do começo ao fim.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'mesma_pessoa',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; });
        await gameWait(page, 2);
        // ------------------------------------------------------------------ clipes: nenhum cai na folha antiga
        const cl = await page.evaluate(() => {
            const bad = [], seen = new Set();
            for (const id of Object.keys(NpcArt.atlases)) {
                if (/#d/.test(id) || !NpcArt.atlases[id] || seen.has(id)) continue;
                const S = NpcArt.sheet(id);
                if (S === NpcArt._lib.sheets.hero || id === 'protagonista') continue;      // (o jogador: outra folha, outra regra)
                seen.add(id);
                for (const [nm, def] of Object.entries(CharacterRig.CLIPS)) for (const w of def.weapons || ['none']) {
                    const k = S.getClip(nm, w);
                    if (k && !k.npc) bad.push(id + ' ' + nm + ':' + w);
                }
            }
            return { n: seen.size, bad };
        });
        c.ok(cl.n > 20 && cl.bad.length === 0, `${cl.n} tipos de NPC: todo clipe sai do atlas da própria pessoa${cl.bad.length ? ' — folha antiga em ' + cl.bad.slice(0, 6).join(', ') : ''}`);
        // ------------------------------------------------------------------ assaltante de rua e pivete: a mesma cara
        const look = (n) => n.actor.npcType + ':' + n.actor.npcRow;
        let mug = null;
        for (let t = 0; t < 6 && !mug; t++) {
            mug = await page.evaluate(() => {
                // (vítima a ~12 m do jogador e o assaltante a ~6 m dela, os dois andando: teleporte no crowd, sem relocate)
                const P = game.player.position, cand = game.npcManager.npcs.filter((n) => n.alive && !n.rag && !n.free && !n.party && !n.mugger && n.index >= 0 && n.actor && n.actor.sheet && n.actor.sheet.isNpc).slice(0, 2);
                // (ground for people `far` metres from `o`, in the first direction that has it: a fixed offset may be inside a building)
                const spot = (o, far, ok) => { for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, q = game.nav.closestPoint(new BABYLON.Vector3(o.x + Math.sin(a) * far, 0, o.z + Math.cos(a) * far), 3); if (q && ok(q)) return q; } return null; };
                const from = (o, q) => Math.hypot(q.x - o.x, q.z - o.z);
                const v = spot(P, 13, (q) => from(P, q) > 10 && from(P, q) < 20), m = v && spot(v, 8, (q) => from(v, q) > 5.5 && from(v, q) < 14);
                cand.forEach((n, i) => {
                    const q = [v, m][i];
                    if (!q) return;
                    game.nav.crowd.agentTeleport(n.index, q); n.transform.position.copyFrom(q);
                    if (n.fsm.name !== 'WANDER' && n.toWander) n.toWander();
                });
                const ok = StreetCrime.start(game);
                if (!ok) return null;
                const n = StreetCrime.active.npc; window.__m = { n, a: n.actor.npcType + ':' + n.actor.npcRow };
                return true;
            });
            if (!mug) { await page.evaluate(() => game.npcManager.npcs.forEach((n) => { if (n.alive && n.fsm.name !== 'WANDER' && n.toWander) n.toWander(); })); await gameWait(page, 3); }
        }
        if (mug) {
            await gameWait(page, 3);
            const r = await page.evaluate(() => { const n = window.__m.n, b = n.actor.npcType + ':' + n.actor.npcRow; if (StreetCrime.active && StreetCrime.active.state) n.fsm.setState(new IdleState(n)); return { a: window.__m.a, b, c: n.actor.npcType + ':' + n.actor.npcRow, legacy: !!(n.actor.clip && !n.actor.clip.npc) }; });
            c.ok(r.a === r.b && r.b === r.c && !r.legacy, `assaltante de rua: a mesma pessoa antes, durante e depois (${r.a} → ${r.b} → ${r.c})`);
        } else c.ok(false, 'assaltante de rua: não começou');
        let pv = null;
        for (let t = 0; t < 8 && !pv; t++) {
            pv = await page.evaluate(() => {
                const SL = StreetLife; if (SL.ev) SL._end(game);
                const before = new Map(game.npcManager.npcs.map((n) => [n, n.actor ? n.actor.npcType + ':' + n.actor.npcRow : '']));
                // (dois pedestres calmos a 10–13 m do jogador: teleporte no crowd, sem relocate — que veste outra pessoa)
                const P = game.player.position, cand = game.npcManager.npcs.filter((n) => n.alive && !n.rag && !n.free && !n.party && n.index >= 0 && n.actor).slice(0, 2);
                cand.forEach((n, i) => {
                    const q = game.nav.closestPoint(new BABYLON.Vector3(P.x + 10 + i * 3, 0, P.z + 2), 8);
                    if (!q) return;
                    game.nav.crowd.agentTeleport(n.index, q); n.transform.position.copyFrom(q);
                    if (n.fsm.name !== 'WANDER' && n.toWander) n.toWander();
                });
                SL._start_pivete(game);
                const E = SL.ev; if (!E || E.kind !== 'pivete') return null;
                return { a: before.get(E.thief), b: E.thief.actor.npcType + ':' + E.thief.actor.npcRow };
            });
            if (!pv) { await page.evaluate(() => game.npcManager.npcs.forEach((n) => { if (n.alive && !n.rag && n.fsm.name !== 'WANDER' && n.toWander) n.toWander(); })); await gameWait(page, 3); }
        }
        if (pv) c.ok(pv.a === pv.b, `pivete: a mesma roupa de quando era pedestre (${pv.a} → ${pv.b})`);
        else c.ok(false, 'pivete: não começou');
        c.noErrors(errors);
        await close();
    },
};
