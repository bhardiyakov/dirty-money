// ANIMAÇÕES DE TRANSIÇÃO (polimento): clipes novos do gerador (NpcGenAnims — leap, limp) que os atlas 2,5D ainda
// não têm: a folha (NpcSheet.ONLY3D) entrega o clipe com o nome e o tempo do novo, desenhado em 2,5D pelo parecido; o boneco 3D pede o de
// verdade ao Worker do gerador. Golpe e tiro não têm clipe: o corpo reage (Flinch) ou cai (PhysRagdoll — 130_impactos). O pedestre que sai da frente do carro usa o pulo; o jogador muito ferido anda mancando.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'animacoes',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        const sh = await page.evaluate(() => {
            Tutorial.skip(); Config.time.cycleSeconds = 1e12; game.player.invulnerable = false;
            const out = {}, P = game.player, S = P.actor.sheet;
            for (const k of ['leap', 'limp']) { const x = S.getClip(k, 'none'); out[k] = x ? { name: x.name, npc: !!x.npc, as: x.only3d, loop: x.loop, dur: +(x.frames / x.fps).toFixed(2) } : null; }
            const n = game.npcManager.npcs.find((m) => m.alive && m.actor && m.actor.sheet && m.actor.sheet.isNpc);
            const nl = n && n.actor.sheet.getClip('leap', 'none');
            out.npc = n ? !!(nl && nl.npc && nl.name === 'leap') : null;
            return out;
        });
        c.ok(['leap', 'limp'].every((k) => sh[k] && sh[k].name === k && sh[k].as) && ['limp'].every((k) => sh[k].npc), `a folha entrega os 2 clipes novos (2,5D pelo parecido: ${['hurt_b', 'leap', 'limp'].map((k) => `${k}→${sh[k] && sh[k].as}`).join(', ')})`);
        c.ok(sh.leap.dur === 0.64 && sh.limp.loop, `no tempo dos novos (pulo ${sh.leap.dur} s, mancar em loop)`);
        c.ok(sh.npc === true, 'pedestres também (o pulo no desenho dos pedestres, para o boneco 3D)');

        // --- o boneco 3D do jogador recebe o clipe novo do gerador (Worker) e o mostra
        const r3 = await page.evaluate(async () => {
            const P = game.player, A = P.char3d;
            if (!A || !A.model) return { skip: true };
            let K;
            for (let i = 0; i < 100; i++) { K = A.model.clip('limp:none'); if (K && K !== 'wait') break; await new Promise((r) => setTimeout(r, 200)); }
            return { k: K && typeof K === 'object' ? K.n : K };
        });
        if (!r3.skip) c.ok(r3.k >= 6, `o boneco 3D recebeu o "mancar" do gerador (${r3.k} quadros)`);

        // --- pedestre: golpe pelo lado; pulando da frente do carro
        const np = await page.evaluate(() => {
            const P = game.player.position, out = {};
            const L = game.npcManager.npcs.filter((m) => m.alive && !m.rag && !m.free && m.index >= 0 && !m._rage).sort((a, b) => Math.hypot(a.position.x - P.x, a.position.z - P.z) - Math.hypot(b.position.x - P.x, b.position.z - P.z));
            const n = L[0], m = L[1] || L[0];
            n.heading = n.transform.rotation.y = 0;
            n.hurt(new BABYLON.Vector3(n.position.x + 3, 0, n.position.z));      // pela direita dele
            n.update(1 / 30);
            out.side = n.actor.clip && n.actor.clip.name; out.st = n.state;
            m.dodge(1, 0, { x: m.position.x - 5, z: m.position.z }, 2.2);
            m.update(1 / 30);
            out.leap = m.actor.clip && m.actor.clip.name;
            return out;
        });
        c.ok(np.st === 'HURT' && !/hurt/.test(np.side), `pedestre atingido: reage com o corpo (Flinch), sem clipe de golpe (${np.side})`);
        c.ok(np.leap === 'leap', `pedestre saindo da frente do carro: o pulo de lado (${np.leap})`);

        // --- o jogador muito ferido anda mancando; com vida, anda normal
        const lp = await page.evaluate(() => {
            const P = game.player, inp = game.input, keep = inp.getMoveAxis;
            P.action = null; P.weapon = 'none'; game.player.invulnerable = true;
            inp.getMoveAxis = () => ({ x: 0, z: 0.4 });                         // analógico pouco inclinado: anda
            inp.analog.x = 0; inp.analog.z = 0.4;
            // (o clipe enquanto ele anda de fato: uma parede no caminho o para)
            const walk = (hp) => { P.hp = P.maxHp * hp; const seen = {}; for (let i = 0; i < 24; i++) { game._update(1 / 30); if (P.speed > 0.5 && P.actor.clip) seen[P.actor.clip.name] = (seen[P.actor.clip.name] || 0) + 1; } return Object.keys(seen).sort((a, b) => seen[b] - seen[a])[0]; };
            const out = { hurt: walk(0.2), ok: walk(1) };
            inp.analog.z = 0;
            inp.getMoveAxis = keep;
            return out;
        });
        c.ok(lp.hurt === 'limp' && (lp.ok === 'walk' || lp.ok === 'walk_up'), `muito ferido manca (${lp.hurt}); com vida, anda (${lp.ok}: walk_up = o mesmo andar numa subida)`);
        c.noErrors(errors, 'animacoes');
        await close();
    },
};
