// REDE DE CONSIDERAÇÃO e ESQUEMAS (npc/Bonds.js, npc/TalkLines.js, crime/Esquemas.js):
//   • o triplo de falas (assuntos novos: fofoca, negócio, proceder, mágoa, amizade);
//   • a rua lembra: bem tratada, a pessoa oferece o contato (o assunto 'bond' encadeado) e vira amiga; destratada, cobra (mágoa) — e
//     o pedido de desculpa zera;
//   • as habilidades dos amigos mexem no jogo (inquérito, advogado, estrela, lavagem), a apresentação (padrinho) e o teto de 10;
//   • o X9 (caguetagem) e a fofoca que entrega o rato; o grampo e o chip bucha;
//   • esquemas: pista, requisitos, pagamento, arrego (a polícia não abre inquérito), o bote e o advogado; save; o painel.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'rede_esquemas',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Weather.cur.set('clear', true, true); game.dayNight.hour = 14; game.player.invulnerable = true; Talk._cool = 1e9;
            window.__mv = (n, x, z) => { const v = new BABYLON.Vector3(x, 0, z); n.transform.position.copyFrom(v); if (n.index >= 0) n.nav.crowd.agentTeleport(n.index, v); };
            window.__ped = () => { const P = game.player.position; const n = game.npcManager.npcs.find((q) => q.alive && !q.rag && !q.free && !q.party && q.fsm.name === 'WANDER' && !q._used);
                n._used = true; __mv(n, P.x + 1.6, P.z); n.toWander(); n.setSpeed(0); return n; };
            window.__wait = (ms) => new Promise((r) => setTimeout(r, ms));
        });
        await page.waitForTimeout(1500);

        // ------------------------------------------------------------------ o triplo de falas
        const n0 = await page.evaluate(() => {
            const R = Talk.REMARKS, kinds = {}; R.forEach((r) => kinds[r.k] = (kinds[r.k] || 0) + 1);
            let lines = 0, combos = 0; for (const o of Talk.ORDER) for (const k in Talk.REPLIES[o]) if (Array.isArray(Talk.REPLIES[o][k])) lines += Talk.REPLIES[o][k].length;
            for (const r of R) for (const o of Talk.ORDER) combos += (Talk.REPLIES[o][r.k] || Talk.REPLIES[o].opinion).length;
            const okOut = Object.keys(kinds).every((k) => Talk.OUTCOME[k] && Talk.ORDER.every((o) => Talk.REPLIES[o][k]));
            return { remarks: R.length, paths: R.length * 4, lines, combos, kinds, okOut };
        });
        c.ok(n0.paths >= 3 * 472 && n0.combos >= 3 * 1246 && n0.lines >= 3 * 64, `falas: ${n0.remarks} assuntos × 4 respostas = ${n0.paths} caminhos (antes 472), ${n0.lines} respostas (antes 64), ${n0.combos} combinações (antes 1246)`);
        c.ok(n0.okOut && ['gossip', 'deal', 'proceder', 'grudge', 'bond'].every((k) => n0.kinds[k] > 0), `assuntos novos com resposta e desfecho: ${JSON.stringify(n0.kinds)}`);

        // ------------------------------------------------------------------ a rua lembra: amizade encadeada
        const fr = await page.evaluate(async () => {
            Bonds.load(null); Esquemas.load(null);
            const n = __ped(), S = Speakers.of(n, game);
            Bonds._met.set(S.key, { aff: 30, n: 1 });
            const rnd = Math.random; Math.random = () => 0.1;                  // (bem lembrada, metade das vezes ela puxa um dos assuntos de quem gosta)
            let C; try { C = Talk.ask(game, n); } finally { Math.random = rnd; }
            if (!C) return { err: 'ask' };
            const k1 = C.R.k, out = Talk.reply(game, 'praise');
            for (let i = 0; i < 40 && !(Talk.cur && Talk.cur.R.k === 'bond'); i++) await __wait(150);
            const k2 = Talk.cur && Talk.cur.R.k;
            const out2 = k2 === 'bond' ? Talk.reply(game, 'agree') : null;
            await __wait(1200);
            return { k1, out, k2, out2, n: Bonds.list.length, f: Bonds.list[0] ? `${Bonds.list[0].name} (${Bonds.ARCH[Bonds.list[0].arch].label})` : null, stat: Talk.stats.bonds };
        });
        c.ok(['gossip', 'deal', 'proceder'].includes(fr.k1), `quem gosta de você puxa fofoca/negócio/proceder: '${fr.k1}' → ${fr.out}`);
        c.ok(fr.k2 === 'bond' && fr.out2 === 'bond' && fr.n === 1, `passou do ponto, ela oferece o contato e vira amiga: ${fr.f}`);

        const gr = await page.evaluate(async () => {
            const n = __ped(), S = Speakers.of(n, game);
            Bonds._met.set(S.key, { aff: -30, n: 2 });
            const C = Talk.ask(game, n); if (!C) return { err: 'ask' };
            const k = C.R.k, out = Talk.reply(game, 'agree');
            await __wait(900);
            return { k, out, aff: Bonds.mem(S).aff };
        });
        c.ok(gr.k === 'grudge' && gr.out === 'sorry' && gr.aff === 0, `destratada, a pessoa lembra (“${gr.k}”) — pedir desculpa zera a conta (${gr.out}, ${gr.aff})`);

        // ------------------------------------------------------------------ habilidades, apresentação e o teto
        const ab = await page.evaluate(() => {
            const g = game, o = {}, H = g.heat;
            Bonds.load(null);
            const esc = Bonds.add('escrivao', 90), adv = Bonds.add('advogado', 80), pm = Bonds.add('pm', 80), dol = Bonds.add('doleiro', 40);
            H.fileEvidence('theft'); o.dirty = H.record.isDirty;
            o.gaveta = Bonds.use(g, esc.id); o.clean = !H.record.isDirty; o.escAff = esc.aff;
            o.again = Bonds.use(g, esc.id);
            o.lawyer0 = H.hasLawyer; o.law = Bonds.use(g, adv.id); o.lawyer1 = H.hasLawyer;
            g.wanted._set(2); o.alivio = Bonds.use(g, pm.id); o.lvl = g.wanted.level; g.wanted._set(0);
            g.inventory.cash = 10000; const c0 = g.inventory.clean; o.lavar = Bonds.use(g, dol.id); o.washed = g.inventory.clean - c0;
            o.intro = Bonds.intro(g, adv.id); const nw = Bonds.list[Bonds.list.length - 1]; o.by = nw.by === adv.id; o.n = Bonds.list.length;
            while (!Bonds.full()) Bonds.add('enfermeira', 30);
            o.full = Bonds.list.length; o.more = Bonds.add('matuto', 30);
            return o;
        });
        c.ok(ab.dirty && ab.clean && ab.escAff === 65 && /dia/.test(ab.again), `escrivão some com o inquérito (−25 de consideração, espera dias): ${ab.gaveta}`);
        c.ok(!ab.lawyer0 && ab.lawyer1, `advogado amigo pega o caso: ${ab.law}`);
        c.ok(ab.lvl === 1, `PM amigo alivia a barra (2 ★ → ${ab.lvl} ★)`);
        c.ok(ab.washed === 8200, `doleiro lava R$ 10 mil → R$ ${ab.washed} limpos`);
        c.ok(ab.by && ab.n === 5, `apresentação com padrinho: ${ab.intro}`);
        c.ok(ab.full === 10 && ab.more === null, `no máximo 10 amigos (${ab.full}; o 11º não entra)`);

        // ------------------------------------------------------------------ X9, fofoca, grampo
        const x9 = await page.evaluate(() => {
            const g = game, H = g.heat, rnd = Math.random, o = {};
            Bonds.load(null);
            const p = Bonds.add('advogado', 70), r = Bonds.add('receptador', 2, p.id);
            H.fileEvidence('theft');
            Math.random = () => 0.01;
            try { Bonds.onNewDay(g); o.x9 = r.x9; o.padrinho = p.aff; o.line = Bonds.gossip(); o.known = r.known;
                o.inv = H.state; o.tapped = Bonds.onCall(g); Bonds.burnerUntil = Bonds.day() + 3; o.burner = Bonds.onCall(g); }
            finally { Math.random = rnd; }
            H.record.clear(); H._settle && H._settle();
            return o;
        });
        c.ok(x9.x9 && x9.padrinho === 50, `amigo com pouca consideração e ficha suja cagueta; o padrinho responde (70 → ${x9.padrinho})`);
        c.ok(x9.known && /papinho com a polícia/.test(x9.line), `a fofoca da rua entrega o rato: “${x9.line}”`);
        c.ok(x9.tapped && !x9.burner, `grampo com a polícia investigando (${x9.inv}); o chip bucha protege`);

        // ------------------------------------------------------------------ esquemas
        const es = await page.evaluate(() => {
            const g = game, inv = g.inventory, o = {}, H = g.heat;
            Bonds.load(null); Esquemas.load(null);
            o.tunelKnown = Esquemas.known('tunel'); o.tip = Esquemas.dealTip(); o.after = Esquemas.leads.length;
            inv.cash = 20000;
            o.start = Esquemas.start(g, 'agiota'); o.cash1 = inv.cash;
            const risk = Esquemas.DEFS.agiota.risk; Esquemas.DEFS.agiota.risk = 0;
            for (let i = 0; i < 5; i++) Esquemas.onNewDay(g);
            Esquemas.DEFS.agiota.risk = risk;
            o.cash2 = inv.cash; o.running = Esquemas.run.length;
            o.noPm = Esquemas.can(g, 'arrego');
            Bonds.add('pm', 60); inv.cash = 5000;
            o.corrupt0 = H.isCorruptZone(); Esquemas.start(g, 'arrego'); o.corrupt1 = H.isCorruptZone();
            Esquemas.onNewDay(g); o.fee = inv.cash;
            Esquemas.stop(g, 'arrego'); o.corrupt2 = H.isCorruptZone();
            // o bote: com advogado de peso, eles recuam
            Bonds.add('advogado', 60); Esquemas.bote = { v: 30000, due: Esquemas.day() + 1 };
            o.bote = Esquemas.onPhoneAct('boteNo'); o.lvl = g.wanted.level;
            o.ser = JSON.stringify({ b: Bonds.serialize(), e: Esquemas.serialize() }).length;
            const b = Bonds.serialize(); Bonds.load(JSON.parse(JSON.stringify(b))); o.reload = Bonds.list.length;
            return o;
        });
        c.ok(!es.tunelKnown && es.tip && es.after === 1, `pista de esquema vem do papo de negócio: “${es.tip}”`);
        c.ok(es.cash1 === 10000 && es.cash2 > es.cash1 && es.running === 0, `agiotagem: investiu R$ 10 mil, 5 dias depois voltou R$ ${es.cash2 - es.cash1}`);
        c.ok(!es.noPm && !es.corrupt0 && es.corrupt1 && !es.corrupt2 && es.fee === 3500, `arrego (precisa do PM amigo): pago, a polícia não abre inquérito do que não viu; R$ 1.500/dia`);
        c.ok(es.bote === 'Fala com o meu advogado.' && es.lvl === 0, `o bote da polícia: com advogado de peso, eles recuam (0 ★)`);
        c.ok(es.reload === 2 && es.ser > 50, `rede e esquemas vão para o save`);

        // ------------------------------------------------------------------ o painel
        const ui = await page.evaluate(() => {
            OrgUI.show(game, 'rede'); const r = document.getElementById('orgBox').textContent;
            OrgUI.show(game, 'esquemas'); const e = document.getElementById('orgBox').textContent;
            const b = document.querySelector('#orgBox [data-act="e:start"]'); OrgUI.close();
            return { rede: r.includes(Bonds.list[0].name) && r.includes('Consideração'), esq: e.includes('Agiotagem') && e.includes(Esquemas.DEFS[Esquemas.leads[0]].name), btn: !!b };
        });
        c.ok(ui.rede && ui.esq && ui.btn, 'Organização → abas 🤝 Rede e 🗝️ Esquemas');

        c.ok(!errors.length, `sem erros de página${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
        await close();
    },
};
