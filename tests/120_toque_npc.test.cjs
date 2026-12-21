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

        // ------------------------------------------------------------------ QUALQUER NPC: o policial (npc/Speakers.js)
        const cop = await page.evaluate(async () => {
            game.player.weapon = 'none';
            const o = game.policeManager.officers.find((q) => q.alive && q.index >= 0); if (!o) return null;
            const P = game.player.position, v = new BABYLON.Vector3(P.x + 2, 0, P.z);
            o.transform.position.copyFrom(v); o.nav.crowd.agentTeleport(o.index, v);
            const S = Speakers.of(o), out = { kind: S.kind, role: S.role, can: Talk.canAsk(game, S) };
            const near = Speakers.around(game, 6).some((q) => q === S);
            out.near = near;
            out.started = !!Talk.ask(game, S);
            out.text = Talk.cur && Talk.cur.text;
            out.roleLine = !!Talk.cur && (Talk.cur.R.tags || []).includes('policial');
            out.reply = Talk.reply(game, 'mock');
            await new Promise((r) => setTimeout(r, 1400));
            out.stars = game.wanted.level;
            return out;
        });
        c.ok(cop && cop.kind === 'cop' && cop.role === 'policial', `o policial vira falante (${JSON.stringify(cop)})`);
        c.ok(cop && cop.near, 'o policial aparece entre os falantes por perto');
        c.ok(cop && cop.can && cop.started, `dá para conversar com o policial ("${cop && cop.text}")`);
        c.ok(cop && cop.reply === 'desacato' && cop.stars === 1, `xingar o policial é desacato: 1 estrela (${cop && cop.reply}, ${cop && cop.stars}★)`);
        const copWanted = await page.evaluate(() => { const o = game.policeManager.officers.find((q) => q.alive); return Talk.canAsk(game, Speakers.of(o)); });
        c.ok(!copWanted, 'procurado, o policial não conversa');
        await page.evaluate(() => { game.wanted.level && game.wanted._set ? game.wanted._set(0, 'test') : null; });

        // ------------------------------------------------------------------ figurante / traficante / motorista: o falante genérico
        const other = await page.evaluate(() => {
            const res = {};
            const by = typeof Bystanders !== 'undefined' && Bystanders.live().find((b) => b.alive);
            if (by) { const S = Speakers._by(by, game); res.by = { role: S.role, ok: !!S.pos() && S.alive() }; }
            const gm = game.gangs && game.gangs.members.find((q) => q.alive);
            if (gm) { const S = Speakers.of(gm); res.gang = { kind: S.kind, role: S.role }; }
            const car = game.vehicleManager.vehicles.find((v) => v.driver !== false && !v.destroyed && !v.isBoat);
            if (car) { const S = Speakers._driver(car); res.driver = { role: S.role, alive: S.alive() }; }
            // o falante genérico conversa e reage sem máquina de estados (o figurante ofendido só reclama)
            const fake = { kind: 'by', role: 'figurante', ref: {}, key: 'fake', label: 'Figurante', sub: '', pos: () => ({ x: game.player.position.x + 1.5, z: game.player.position.z }),
                anchor: () => ({ x: game.player.position.x + 1.5, z: game.player.position.z }), alive: () => true, hold: () => false, held: () => true, release: () => {} };
            res.fake = { started: !!Talk.ask(game, fake), role: Talk.cur && (Talk.cur.R.tags || []).filter((t) => Talk.ROLES.includes(t)).join(',') };
            res.fake.out = Talk.reply(game, 'mock');
            return res;
        });
        c.ok(!other.gang || (other.gang.kind === 'gang' && other.gang.role === 'traficante'), `traficante vira falante (${JSON.stringify(other.gang)})`);
        c.ok(!other.driver || other.driver.role === 'motorista', 'motorista vira falante');
        c.ok(other.fake.started, `o figurante conversa (${JSON.stringify(other.fake)})`);
        c.ok(['offended', 'argue', 'meh'].includes(other.fake.out) || other.fake.out === 'flee' || other.fake.out === 'insult', `o figurante xingado só reclama (${other.fake.out})`);
        await page.waitForTimeout(800);

        // ------------------------------------------------------------------ tocar no vazio fecha
        await page.evaluate(() => { game.player.weapon = 'none'; game.touchNpc.select({ kind: 'npc', n: __pick(1) }); });
        c.ok((await cardActs()).on, 'cartão aberto');
        const empty = await page.evaluate(() => {                            // (um ponto do canvas sem ninguém embaixo)
            const cv = game.gameEngine.canvas;
            for (let y = 40; y < innerHeight - 40; y += 30) for (let x = innerWidth * 0.5; x < innerWidth - 20; x += 30)
                if (document.elementFromPoint(x, y) === cv && !game.touchNpc.pickAt(x, y)) return { x, y };
            return null;
        });
        c.ok(empty, 'achou um ponto vazio');
        if (empty) await page.touchscreen.tap(empty.x, empty.y);
        await page.waitForTimeout(400);
        c.ok(!(await cardActs()).on, 'tocar no vazio fecha o cartão');

        c.noErrors(errors, 'toque nos pedestres');
        await close();
    },
};
