// TOQUE NOS PEDESTRES (ui/TouchNpc.js) — no celular dá para interagir com os NPCs:
//   • tocar num pedestre abre o cartão dele (CONVERSAR, ASSALTAR, FURTAR…), com o que está longe apagado;
//   • CONVERSAR: o jogador puxa assunto (Talk.ask) e as respostas viram uma cruz de botões grandes (os botões de ação somem);
//   • o chip 👤 PESSOA abre o cartão de quem está colado;
//   • ASSALTAR mira na pessoa ESCOLHIDA, mesmo com outra mais perto (NPCManager.focus), e o cartão vira BAIXAR ARMA;
//   • tocar no vazio fecha o cartão.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'toque_npc',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { touch: true, width: 844, height: 390 });
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Weather.cur.set('clear', true, true); game.dayNight.hour = 14; game.player.invulnerable = true; Talk._cool = 1e9;
            if (game.wanted.level) game.wanted.clear && game.wanted.clear();
            window.__mv = (n, x, z) => { const v = new BABYLON.Vector3(x, 0, z); n.transform.position.copyFrom(v); if (n.index >= 0) n.nav.crowd.agentTeleport(n.index, v); };
            window.__hold = (n) => { n.toWander(); n.setSpeed(0); };
            // um ponto a `d` m do jogador que aparece no canvas (no lado direito da tela, fora dos botões)
            window.__spot = (d) => {
                const P = game.player.position, T = game.touchNpc, cv = game.gameEngine.canvas;
                for (let i = 0; i < 48; i++) {
                    const a = (i / 48) * Math.PI * 2, x = P.x + Math.sin(a) * d, z = P.z + Math.cos(a) * d;
                    const s = T._screen({ x, y: P.y, z }, 1.1); if (!s) continue;
                    if (s.x < innerWidth * 0.55 || s.x > innerWidth * 0.8 || s.y < 120 || s.y > innerHeight - 40) continue;
                    if (document.elementFromPoint(s.x, s.y) !== cv) continue;
                    return { x, z };
                }
                return null;
            };
            window.__pick = (k = 0) => game.npcManager.npcs.filter((q) => q.alive && !q.rag && !q.free && q.index >= 0 && !q.beggar)[k];
        });
        await page.waitForTimeout(1500);
        const tapAt = async (n) => {
            const s = await page.evaluate((k) => { const n = __pick(k); return game.touchNpc._screen(n.position, 1.1); }, n);
            if (s) await page.touchscreen.tap(s.x, s.y);
            await page.waitForTimeout(500);
            return s;
        };
        const cardActs = () => page.evaluate(() => ({ on: document.getElementById('tnCard').classList.contains('on'),
            acts: [...document.querySelectorAll('#tnCard .tna')].map((b) => ({ t: b.textContent, ok: b.classList.contains('on') })) }));
        const tapEl = async (sel) => {
            const b = await page.evaluate((sel) => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
            if (b) await page.touchscreen.tap(b.x, b.y);
            await page.waitForTimeout(400);
            return !!b;
        };

        // ------------------------------------------------------------------ tocar no pedestre abre o cartão
        const at = await page.evaluate(() => { const s = __spot(2.4); if (!s) return null; const n = __pick(0); __mv(n, s.x, s.z); __hold(n); return s; });
        c.ok(at, 'achou um ponto do canvas para o pedestre');
        await page.waitForTimeout(600);
        await page.evaluate(() => __hold(__pick(0)));
        const s1 = await tapAt(0);
        c.ok(s1, 'o pedestre aparece na tela');
        let C = await cardActs();
        c.ok(C.on, 'tocar no pedestre abre o cartão');
        const byName = (C, k) => C.acts.find((a) => a.t.includes(k));
        c.ok(byName(C, 'CONVERSAR') && byName(C, 'CONVERSAR').ok, `CONVERSAR disponível (${JSON.stringify(C.acts)})`);
        c.ok(byName(C, 'ASSALTAR') && !byName(C, 'ASSALTAR').ok, 'ASSALTAR apagado sem arma');
        c.ok(byName(C, 'FURTAR'), 'FURTAR aparece');
        c.ok(await page.evaluate(() => game.npcManager.focus === __pick(0)), 'o escolhido vira o foco do NPCManager');

        // ------------------------------------------------------------------ CONVERSAR → a cruz de respostas
        await tapEl('#tnCard .tna');                                         // (CONVERSAR é o primeiro para um pedestre comum)
        const T = await page.evaluate(() => {
            const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
            return { cur: !!Talk.cur, asks: Talk.stats.asks || 0, cross: document.querySelectorAll('#tnReply.on [data-r]').length, actBtns: [...document.querySelectorAll('#touchUI .tcb')].some(vis),
                barBtns: [...document.querySelectorAll('#talkBar .to button')].some(vis), card: document.getElementById('tnCard').classList.contains('on') };
        });
        c.ok(T.cur && T.asks === 1, `CONVERSAR puxa assunto (Talk.cur ${T.cur}, asks ${T.asks})`);
        c.eq(T.cross, 4, 'as 4 respostas viram botões grandes');
        c.ok(!T.actBtns && !T.barBtns, 'os botões de ação e os da barra somem enquanto conversa');
        c.ok(!T.card, 'o cartão fecha depois da ação');
        await tapEl('#tnReply [data-r=agree]');
        const R = await page.evaluate(() => ({ cur: !!Talk.cur, agree: Talk.stats.replies.agree || 0, cross: document.getElementById('tnReply').classList.contains('on') }));
        c.ok(!R.cur && R.agree === 1, `tocar em CONCORDAR responde (${JSON.stringify(R)})`);
        await page.waitForTimeout(300);
        c.ok(await page.evaluate(() => !document.getElementById('tnReply').classList.contains('on') && !document.body.classList.contains('tn-talk')), 'a cruz some e os botões voltam');

        // ------------------------------------------------------------------ chip 👤 PESSOA
        await page.evaluate(() => { const n = __pick(0), P = game.player.position; __mv(n, P.x + 1.6, P.z); __hold(n); });
        await page.waitForTimeout(500);
        c.ok(await page.evaluate(() => document.getElementById('tnNear').classList.contains('on')), 'chip 👤 PESSOA com alguém colado');
        await tapEl('#tnNear');
        C = await cardActs();
        c.ok(C.on && C.acts.length >= 2, 'o chip abre o cartão de quem está perto');
        await page.evaluate(() => game.touchNpc.close());

        // ------------------------------------------------------------------ ASSALTAR mira no escolhido (outro mais perto)
        const two = await page.evaluate(() => {
            const s = __spot(3.2); if (!s) return null;
            const a = __pick(0), b = __pick(1), P = game.player.position;
            __mv(a, s.x, s.z); __hold(a);
            __mv(b, P.x + (s.x - P.x) * 0.4 + 0.6, P.z + (s.z - P.z) * 0.4); __hold(b);         // o outro, mais perto
            game.player.weapon = 'pistol';
            return { da: Math.hypot(a.position.x - P.x, a.position.z - P.z), db: Math.hypot(b.position.x - P.x, b.position.z - P.z) };
        });
        c.ok(two && two.db < two.da, `há outro pedestre mais perto (${two && two.db.toFixed(1)} < ${two && two.da.toFixed(1)} m)`);
        await page.waitForTimeout(600);
        await page.evaluate(() => { __hold(__pick(0)); __hold(__pick(1)); });
        await tapAt(0);
        C = await cardActs();
        const rob = byName(C, 'ASSALTAR');
        c.ok(C.on && rob && rob.ok, `ASSALTAR disponível com arma (${JSON.stringify(C.acts)})`);
        const sel = await page.evaluate(() => game.touchNpc.sel && game.touchNpc.sel.n === __pick(0));
        if (!sel) await page.evaluate(() => game.touchNpc.select({ kind: 'npc', n: __pick(0) }));      // (o toque caiu no outro: escolhe pelo código)
        c.ok(sel, 'o toque escolheu quem estava embaixo do dedo');
        await page.evaluate(() => { game.touchNpc._refresh = 0; game.touchNpc.update(0); });
        const i = await page.evaluate(() => game.touchNpc._acts.findIndex((a) => a.label === 'ASSALTAR'));
        await tapEl(`#tnCard .tna[data-i="${i}"]`);
        const H = await page.evaluate(() => ({ on: !!game.holdup, right: !!game.holdup && game.holdup.victim === __pick(0) }));
        c.ok(H.on && H.right, `o assalto rende o ESCOLHIDO, não o mais perto (${JSON.stringify(H)})`);
        await tapAt(0);
        C = await cardActs();
        c.ok(C.on && C.acts.length === 1 && C.acts[0].t.includes('BAIXAR'), `no assalto o cartão dela vira BAIXAR ARMA (${JSON.stringify(C.acts)})`);
        await tapEl('#tnCard .tna');
        c.ok(await page.evaluate(() => !game.holdup), 'BAIXAR ARMA encerra o assalto');

        // ------------------------------------------------------------------ tocar no vazio fecha
        await page.evaluate(() => { game.player.weapon = 'none'; game.touchNpc.select({ kind: 'npc', n: __pick(1) }); });
        c.ok((await cardActs()).on, 'cartão aberto');
        await page.touchscreen.tap(844 * 0.7, 60);                           // (o céu)
        await page.waitForTimeout(400);
        c.ok(!(await cardActs()).on, 'tocar no vazio fecha o cartão');

        await page.screenshot({ path: require('path').join(__dirname, '..', 'tests', 'out', 'toque_npc.png') }).catch(() => {});
        c.noErrors(errors, 'toque nos pedestres');
        await close();
    },
};
