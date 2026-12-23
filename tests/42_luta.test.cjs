// LUTA (combat/Combat.js, Game._onAttack, Config.melee): o golpe AVANÇA até o alvo (a 2,4 m o soco acerta), TRAVA nele e o chute de
// um pedestre não derruba o jogador com a vida cheia. `?luta=0`: a luta de antes (o soco no ar).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'luta',
    async run(ctx, c) {
        const setup = (d) => {
            Tutorial.skip(); Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            const p = game.player.position, n = game.npcManager.npcs.filter((m) => m.alive && !m.rag && !m.free && m.index >= 0 && m.state === 'WANDER' && !m.__lutaUsed)
                .sort((a, b) => Math.hypot(a.position.x - p.x, a.position.z - p.z) - Math.hypot(b.position.x - p.x, b.position.z - p.z))[0];
            n.setSpeed(0); n.fsm.setState({ name: 'IDLE', update() {} });         // (parado: o teste mede o avanço do jogador)
            game.player.teleport(new BABYLON.Vector3(n.position.x - d, 0, n.position.z));
            game.player.root.rotation.y = Math.PI / 2;
            window._foe = n;
            return n.hp;
        };
        const punch = () => { game._tryPrimary(); };
        const hp = () => { const n = window._foe; return { hp: n.hp, d: Math.hypot(n.position.x - game.player.position.x, n.position.z - game.player.position.z) }; };
        const a = await boot(ctx);
        let h0, r;
        // (a cena é a rua de verdade: outro pedestre ou um bicho no caminho do punho leva o soco no lugar — o golpe acerta só o 1º.
        // Até 3 tentativas, cada uma com um pedestre novo, e cada repetição fica anotada)
        for (let tries = 0; tries < 3; tries++) {
            h0 = await a.page.evaluate(setup, 2.4);
            await gameWait(a.page, 0.4);
            await a.page.evaluate(punch);
            for (let k = 0; k < 6; k++) { await gameWait(a.page, 0.4); r = await a.page.evaluate(hp); if (r.hp < h0) break; }      // (CI lento: o golpe sai em até ~2 s de jogo)
            if (r.hp < h0) break;
            c.note(`soco ${tries + 1} não acertou o alvo (distância ${r.d.toFixed(2)} m): outra cena`);
            await a.page.evaluate(() => { window._foe.__lutaUsed = true; window._foe.toWander(); });
            await gameWait(a.page, 1.5);
        }
        c.ok(r.hp < h0, `a 2,4 m o soco avança e acerta (vida ${h0} → ${r.hp}, distância ${r.d.toFixed(2)} m)`);
        const k = await a.page.evaluate(() => {
            const p = game.player; p.hp = p.maxHp;
            const f = window._foe.position, who = { position: f, heading: () => Math.atan2(p.position.x - f.x, p.position.z - f.z) };      // (o golpe tem direção: o momento sai dela)
            game.combat._land({ who, M: Melee.kick, kind: 'kick', dmgMul: 0.75, source: 'npc', onHit: null }, p, p.position.x, p.position.z);
            return { rag: !!p.rag, hp: p.hp };
        });
        c.ok(!k.rag && k.hp < 100, `o chute de um pedestre machuca (vida ${Math.round(k.hp)}) mas não derruba com a vida cheia`);
        c.noErrors(a.errors, 'luta');
        await a.close();
        const b = await boot(ctx, { query: 'luta=0' });
        const h1 = await b.page.evaluate(setup, 2.4);
        // (só conta o golpe DO JOGADOR: na rua de verdade outro pedestre — uma briga do caos — pode bater no mesmo alvo)
        await b.page.evaluate(() => { const C = game.combat, o = C._land.bind(C); window.__byPlayer = 0; C._land = (s, t, ...a) => { if (s && s.source === 'player' && t === window._foe) window.__byPlayer++; return o(s, t, ...a); }; });
        await gameWait(b.page, 0.2);
        await b.page.evaluate(punch);
        await gameWait(b.page, 0.6);
        const o = await b.page.evaluate(() => Object.assign({ by: window.__byPlayer }, { hp: window._foe.hp }));
        c.ok(o.by === 0, `?luta=0: a luta de antes (a 2,4 m o soco não chega: ${o.by} golpe(s) do jogador, vida ${o.hp}${o.hp !== h1 && !o.by ? ' — outro pedestre bateu' : ''})`);
        c.noErrors(b.errors, 'luta de antes');
        await b.close();
    },
};
