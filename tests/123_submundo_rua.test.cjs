// O SUBMUNDO, parte 2 — a rua: o morro (ascensão, gestão, contrapartida, baile), rixas, equipe e ostentação, cúpula e escola de samba,
// identidades / cartão de visita / troca pelo falso, família; as abas novas da Organização (PC e celular), o celular e o save.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'submundo_rua',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Weather.cur.set('clear', true, true); game.dayNight.hour = 12; game.player.invulnerable = true; Talk._cool = 1e9; Economy.day = 5;
            window.__wait = (ms) => new Promise((r) => setTimeout(r, ms));
            // (anda a lógica do jogo enquanto espera: no CI um quadro leva vários segundos, e 20 s de parede eram menos de 1 s de jogo)
            window.__until = async (f, ms = 20000) => {
                const t = Date.now();
                for (let gt = 0; !f() && (gt < ms || Date.now() - t < ms); gt += 50) { game._update(0.05); await __wait(20); }
                return !!f();
            };
            window.__rnd = (v, f) => { const r = Math.random; Math.random = () => v; try { return f(); } finally { Math.random = r; } };
            game.inventory.cash = 5e6; game.inventory.clean = 5e6; Bonds.load(null); Standing.homeId = 'cv';
        });

        // --------------------------------------------------------------- o morro
        const mo = await page.evaluate(() => {
            const g = game, o = {}, M = Morro; Standing.missionsDone = 0; Standing.traffic = 20; o.l0 = M.level(); Standing.missionsDone = 3; o.l1 = M.level(); Standing.missionsDone = 9; Standing.traffic = 80; o.l2 = M.level();
            Faccao.status = 2; const r0 = Atacado.rate(g); M.act(g, 'turno', 3); M.act(g, 'preco', 'barato'); o.rate = [r0, Atacado.rate(g)];
            M.act(g, 'preco', 'caro'); const k = Atacado.retailKg(); M.act(g, 'preco', 'normal'); o.price = k > Atacado.retailKg();
            const c0 = g.inventory.cash; __rnd(0.9, () => M.onNewDay(g)); o.com = g.inventory.cash - c0; M.S.since = 0; Standing.community = 60;
            for (let i = 0; i < 4; i++) M.act(g, 'soldado'); M.act(g, 'dono'); o.l3 = M.level(); o.inc = M.income(); o.pay = M.payroll(); M.act(g, 'fiado'); const c1 = g.inventory.cash; __rnd(0.9, () => M.onNewDay(g)); o.net = g.inventory.cash - c1; o.deve = M.S.deve;
            M.act(g, 'cobrar'); o.cob = M.S.deve === 0; const cm = Standing.community; M.act(g, 'social', 'gas'); o.soc = Standing.community - cm; const cm2 = Standing.community; M.act(g, 'social', 'gas'); o.cd = Standing.community === cm2;
            M.S.inv = { day: Economy.day, h: 0, n: 3 }; __rnd(0.1, () => M._invasion(g)); o.inv = !M.S.inv;
            Economy.day = 9; g.dayNight.hour = 15; o.no = Baile.scheduled({ dayNight: { hour: 22 } }); M.act(g, 'baile', 'm'); o.yes = Baile.scheduled({ dayNight: { hour: 22 } }); const c2 = g.inventory.cash; Economy.day = 10; g.dayNight.hour = 6; M.update(g); o.bail = g.inventory.cash - c2;
            const c3 = g.inventory.cash; g.inventory.cash = 0; g.inventory.clean = 0; M.S.turnos = 1; M.PRECO.zero = { n: '', p: 0, v: 0 }; M.S.preco = 'zero'; for (let i = 0; i < 3; i++) __rnd(0.9, () => M.onNewDay(g)); o.fall = !M.S.dono; g.inventory.cash = c3; g.inventory.clean = 5e6; delete M.PRECO.zero; M.S = M.fresh();
            return o;
        });
        c.ok(mo.l0 === 0 && mo.l1 === 1 && mo.l2 === 2 && mo.l3 === 3, 'olheiro → vapor → gerente → dono do morro');
        c.ok(mo.rate[1] > mo.rate[0] && mo.price && mo.com > 0 && mo.net > 0 && mo.net < mo.inc && mo.deve > 0 && mo.cob, `gestão: varejo ${mo.rate.join(' → ')} kg/dia, comissão R$ ${mo.com}, dono R$ ${mo.net} líquidos (folha ${mo.pay}), fiado cobrado`);
        c.ok(mo.soc > 0 && mo.cd && mo.inv && !mo.no && mo.yes && mo.bail > 0 && mo.fall, `gás +${mo.soc}; invasão resolvida; baile na segunda rende R$ ${mo.bail}; três folhas sem pagar derrubam o dono`);

        // --------------------------------------------------------------- rixas
        const rx = await page.evaluate(() => {
            const g = game, o = {}; Rixa.S = Rixa.fresh(); __rnd(0.01, () => Bonds.onTalk({ key: 't1' }, 'insult')); const e = Rixa.S.list[0]; o.born = !!e; o.why = e.why;
            for (let i = 0; i < 6; i++) { Economy.day++; __rnd(0.3, () => Rixa.onNewDay(g)); } o.grew = e.n; o.hot = e.hot;
            const nm = e.name; __rnd(0.1, () => Rixa._wiped(g, e.id)); o.heir = e.name !== nm; o.gen = e.gen;
            const t = Rixa.act(g, 'cacar', e.id); o.spot = !!e.spot; Rixa.update(g); o.guard = Bondes.has('x' + e.id); __rnd(0.9, () => Rixa._final(g, e.id)); o.end = !Rixa.S.list.length;
            const f = Rixa.add(null, 'teste', 1, 20); __rnd(0.1, () => Rixa.act(g, 'paz', f.id)); o.paz = !Rixa.S.list.length; __rnd(0.01, () => WorldMemory.crime('kill', 0, 0)); o.kill = Rixa.S.list.length === 1; Rixa.S = Rixa.fresh(); Bondes.clear(null); return o;
        });
        c.ok(rx.born && rx.grew > 1 && rx.hot && rx.heir && rx.gen === 1, `humilhou (“${rx.why}”): juntou ${rx.grew}, veio atrás; caiu e um parente assumiu`);
        c.ok(rx.spot && rx.guard && rx.end && rx.paz && rx.kill, 'esconderijo encerra, as pazes encerram, matar cria outra');

        // --------------------------------------------------------------- equipe e ostentação
        const gp = await page.evaluate(() => {
            const g = game, o = {}, G = Golpes; for (const a of ['comerciante', 'mecanico', 'matuto', 'receptador']) Bonds.add(a, 80); Esquemas.leads = ['tunel', 'carga'];
            G._offers(); for (const m of G.S.offer.slice()) { m.fiel = 95; m.st = 3; G.act(g, 'contratar', m.id); } o.team = G.S.team.length;
            Esquemas.start(g, 'tunel'); const R = Esquemas.active('tunel'); o.left = R.left; o.crew = R.team.length; const r1 = Esquemas.risk(g, R), T = R.team; R.team = []; o.risk = [Esquemas.risk(g, R), r1]; R.team = T;
            const c0 = g.inventory.cash; __rnd(0.5, () => Esquemas._pay(g, R)); o.pay = g.inventory.cash - c0; o.hot = G.hot(); o.news = News.pending.some((e) => e.kind === 'tunel');
            G.onSpend(80000); o.ost = G.S.ost; G.S.ost = 80; o.bote = G.boteChance(); __rnd(0.1, () => G.onNewDay(g)); o.inq = g.heat.record.isDirty; g.heat.record.clear();
            G.act(g, 'guardar', 100000); o.held = G.S.held; G.act(g, 'pegar'); o.back = G.S.held === 0;
            Esquemas.start(g, 'carga'); const Q = Esquemas.active('carga'), n = G.S.team.length; __rnd(0.99, () => Esquemas._fall(g, Q)); o.arrest = n - G.S.team.length; g.heat.record.clear(); G.S.ost = 0; return o;
        });
        c.ok(gp.team === 4 && gp.left === 5 && gp.crew === 2 && gp.risk[1] < gp.risk[0], `equipe de ${gp.team}: túnel em ${gp.left} dias, risco ${gp.risk.map((x) => (x * 100).toFixed(1) + '%').join(' → ')}`);
        c.ok(gp.pay > 300000 && gp.hot && gp.news && gp.ost >= 40 && gp.bote > 0.3 && gp.inq && gp.held === 97000 && gp.back && gp.arrest === 1, `pagou R$ ${gp.pay}; gastar em seguida: ostentação ${Math.round(gp.ost)}, inquérito; tesoureiro guarda; caiu, um foi preso`);

        // --------------------------------------------------------------- cúpula e samba
        const cu = await page.evaluate(() => {
            const g = game, o = {}, C = Contravencao; Bonds.list = []; o.no = C.canJoin(); Bonds.add('bicheiro', 50); C.act(g, 'entrar'); o.in = C.S.in && C.mine().length; C.act(g, 'maq', 'industrial'); C.act(g, 'maq', 'industrial');
            const c0 = g.inventory.cash; __rnd(0.9, () => C.onNewDay(g)); o.inc = g.inventory.cash - c0; C.S.rel.s = 60; C.act(g, 'acordo', 'commercial'); o.deal = C.S.zone.commercial === 'eu'; __rnd(0.1, () => C.act(g, 'trair', 'downtown')); o.took = C.S.zone.downtown === 'eu'; o.rel = C.S.rel.a; o.vol = !!C.S.vol;
            C.S.rel.a = 10; __rnd(0.05, () => C.onNewDay(g)); o.back = C.mine().length < 3; C.S.vol = null;
            C.act(g, 'samba'); C.act(g, 'lavar'); const cl = g.inventory.clean; Economy.day += 3; __rnd(0.9, () => C.onNewDay(g)); o.wash = g.inventory.clean - cl;
            for (const k of ['enredo', 'bateria', 'fantasia']) for (let i = 0; i < 5; i++) C.act(g, 'part', k);
            const E = g.empire; E.season = { idx: 1, day: 13 }; __rnd(0.9, () => C._carnaval(g)); o.champ = C.S.titles; o.imm = C.immune(); g.careers.by.bicho._immunity(); o.car = Careers.immunity; E.season = { idx: 0, day: 0 }; C.S = C.fresh(); C.S.in = false; g.careers.by.bicho._immunity(); g.heat.record.clear(); return o;
        });
        c.ok(!cu.no && cu.in === 1 && cu.inc >= 700 && cu.deal && cu.took && cu.rel <= 0 && cu.vol && cu.back, `cúpula: maquininhas R$ ${cu.inc}/dia, acordo, tomada na marra (relação ${cu.rel}) e a traição de volta`);
        c.ok(cu.wash === 17500 && cu.champ === 1 && cu.imm && cu.car, `escola: barracão devolve R$ ${cu.wash}; campeã do Carnaval dá imunidade política`);

        // --------------------------------------------------------------- identidades, cartão, falso
        const id = await page.evaluate(async () => {
            const g = game, o = {}, I = Identidades; I.S = I.fresh(); for (const k of Object.keys(I.IDS)) I.act(g, 'fazer', k); I.act(g, 'usar', 'marchand'); o.off = I.active();
            Outfit.worn = Object.assign({}, Outfit.worn, { top: 'terno', legs: 'calca_social', shoes: 'sapato_social' }); o.on = I.active();
            I._schedule(g); o.party = !!I.S.party; g.dayNight.hour = 21; I.S.party.day = Economy.day; g.player.teleport(new BABYLON.Vector3(I.S.party.x, 0, I.S.party.z)); await __wait(500); g.wanted.bust(); o.prompt = I.prompt(g); I.interact(g); o.open = I._P.open;
            __rnd(0.1, () => { I._partyAct(g, 'ouvir'); I._partyAct(g, 'prosa'); I._partyAct(g, 'bolso'); }); o.got = I._f && I._f.got.slice(); o.rep = I.rep('marchand'); I._partyAct(g, 'sair'); o.closed = !I._P.open && I.S.party && I.S.party.done;
            const k = 'colar'; I.act(g, 'achar', k); I.act(g, 'copia3', k); o.ready = I.S.copy[k].ready; Economy.day++; I.onNewDay(g); g.dayNight.hour = 24 - 0.5; g.heat.record.clear(); __rnd(0.1, () => I._swap(g, k)); o.loot = I.S.loot.join(); o.clean = !g.heat.record.isDirty;
            const c0 = g.inventory.cash; I.act(g, 'vender', k); o.sold = g.inventory.cash - c0; Economy.day = I.S.per[0].day; I.onNewDay(g); o.late = g.heat.record.isDirty; g.heat.record.clear();
            I.act(g, 'card'); const c1 = g.inventory.cash; Submundo.onScore(g, { id: 'x', name: 'Padaria', style: 'bakery', total: 1000, kind: 'robbery' }); o.card = g.inventory.cash - c1; const d = Interiors._doors.find((q) => q.style === 'bakery'); o.guard = WorldMemory.guarded(d); I.S.alert = null; I.S.card = false;
            I.S.on = 'doutor'; WorldMemory.log('busted', {}); o.burn = I.S.ids.doutor.burned; Phone.toggle(false); return o;
        });
        c.ok(!id.off && id.on === 'marchand' && id.party && /entrar na festa/.test(id.prompt) && id.open && id.got && id.got.length >= 2 && id.rep > 10 && id.closed, `sem o terno não vale; na festa: ${id.got && id.got.join(', ')}`);
        c.ok(!id.ready && id.loot === 'colar' && id.clean && id.sold > 50000 && id.late, `troca pelo falso: vendido por R$ ${id.sold}, e o inquérito só na perícia`);
        c.ok(id.card === 500 && id.guard && id.burn, 'cartão de visita: +50% e PM nas portas do ramo; preso com o documento, a identidade queima');

        // --------------------------------------------------------------- família
        const fa = await page.evaluate(async () => {
            const g = game, o = {}, F = Familia; F.S = F.fresh(); F._poi(); const h = F.house(); g.player.teleport(new BABYLON.Vector3(h.x, 0, h.z)); await __wait(500); g.dayNight.hour = 13; g.wanted.bust(); o.prompt = F.prompt(g); F.interact(g); Needs.energy = 20; F._visitAct(g, 'sentar'); o.en = Needs.energy; o.a = F.S.m.mae.a; F._P.close();
            __rnd(0.1, () => F.onNewDay(g)); o.need = !!F.S.need; const m = F.S.need && F.S.need.v, T = Phone.threads.mae.slice(-1)[0], keep = [g.inventory.cash, g.inventory.clean]; g.inventory.cash = g.inventory.clean = 0; Phone._act(T, 's:famSim'); o.open = !T.done && !!F.S.need; [g.inventory.cash, g.inventory.clean] = keep; const c0 = g.inventory.cash; Phone._act(T, 's:famSim'); o.done = T.done; o.paid = c0 - g.inventory.cash === m;
            __rnd(0.5, () => F.kidnap(g, 'sequestradores', 'teste')); const Q = F.S.seq; o.seq = !!Q; o.vis = F.list().length === 2; Submundo.onPhoneAct('s:seqBus'); F.update(g); o.guard = Bondes.has('cativeiro'); Bondes.groups.find((x) => x.id === 'cativeiro').onWipe(g); o.free = !F.S.seq && F.list().length === 3;
            __rnd(0.5, () => F.kidnap(g, 'x', 'y')); F.S.seq.due = Economy.day - 1; F.onNewDay(g); o.lost = F.list().length === 2; F.S = F.fresh(); F.act(g, 'interior'); o.safe = F.kidnap(g, 'x', 'y') === false && !F.visitor(); F.act(g, 'interior');
            F.S.jr = 'quer'; F._visitAct(g, 'jrSim'); o.jr = Golpes.member('motorista').kin; F._P.close(); F.onKinArrest(g); o.jail = !F.S.m.junior; F.S = F.fresh(); return o;
        });
        c.ok(/visitar/.test(fa.prompt) && fa.en > 20 && fa.a > 60 && fa.need && fa.open && fa.done && fa.paid, 'visita na porta alimenta e aproxima; pedido pelo celular: sem dinheiro continua aberto, com dinheiro é pago');
        c.ok(fa.seq && fa.vis && fa.guard && fa.free && fa.lost && fa.safe && fa.jr && fa.jail, 'sequestro: cativeiro liberta, prazo perdido perde; no interior ninguém acha; Juninho entra na equipe (e pode ser preso)');

        // --------------------------------------------------------------- painel, celular e save
        const ui = await page.evaluate(async () => {
            const g = game, o = { len: {}, bad: [] }; for (const e of Object.values(Submundo.mods)) e.S = e.fresh(); Rixa.add('Dado', 'teste', 2, 60); MegaOperacao.S.op = { day: Economy.day + 1, h: 6, known: true, prep: [], live: false };
            for (const [t] of OrgUI.TABS) { OrgUI.show(g, t); const h = OrgUI._p.$body.innerHTML; o.len[t] = h.length; if (/undefined|NaN|\[object/.test(h)) o.bad.push(t); }
            const b = OrgUI._p.root.querySelector('[data-act="s:familia.gps"]'); b.click(); o.click = OrgUI._p.$msg.textContent; OrgUI.close();
            Phone.toggle(true); Phone.tab = 'contacts'; Phone.thread = null; Phone._render(); const n0 = document.getElementById('phBody').textContent; Phone.tab = 'agenda'; Phone._render(); o.ag = /Operação grande/.test(document.getElementById('phBody').textContent); Phone.toggle(false); o.contacts = /Lourdes/.test(n0);
            Imprensa.S.fame = 33; const s = JSON.parse(JSON.stringify(SaveGame.snapshot(g))); for (const e of Object.values(Submundo.mods)) e.S = e.fresh(); Submundo.load(s.submundo); o.save = Imprensa.S.fame === 33 && Rixa.S.list[0].name === 'Dado' && !!MegaOperacao.S.op; Submundo.load(null); o.old = Imprensa.S.fame === 0 && !Rixa.S.list.length; return o;
        });
        c.ok(Object.values(ui.len).every((n) => n > 400) && !ui.bad.length && /GPS/.test(ui.click), `nove abas desenhadas (${Object.keys(ui.len).join(', ')})${ui.bad.length ? ' — com lixo: ' + ui.bad : ''}; o clique responde: ${ui.click}`);
        c.ok(ui.contacts && ui.ag && ui.save && ui.old, 'contatos, agenda, save e saves antigos');

        // o mundo segue com tudo ligado: três dias virando
        await page.evaluate(async () => { for (let i = 0; i < 4; i++) { game.dayNight.skip(24); await __wait(300); } for (const p of Panel.all) if (p.open) p.close(); });
        await page.waitForTimeout(1500);
        c.ok(errors.length === 0, 'sem erros' + (errors.length ? ': ' + errors.slice(0, 5).join(' || ') : ''));
        await close();
    },
};
