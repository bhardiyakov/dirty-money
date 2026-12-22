// O SUBMUNDO, parte 1 — justiça e polícia (crime/Submundo.js e módulos): a prisão de verdade (Game._busted) → audiência → presídio →
// liberdade / fuga; delação e X9; foragido; corregedoria e a barca; escuta em código; megaoperação; imprensa; os bondes; o save.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'submundo_justica',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Weather.cur.set('clear', true, true); game.dayNight.hour = 12; game.player.invulnerable = true; Talk._cool = 1e9; Economy.day = 5;
            Rookie.on = () => false; Imprensa.S.int = 0;
            window.__wait = (ms) => new Promise((r) => setTimeout(r, ms));
            // (anda a lógica do jogo enquanto espera: no CI um quadro leva vários segundos, e 20 s de parede eram menos de 1 s de jogo)
            window.__until = async (f, ms = 20000) => {
                const t = Date.now();
                for (let gt = 0; !f() && (gt < ms || Date.now() - t < ms); gt += 50) { game._update(0.05); await __wait(20); }
                return !!f();
            };
            window.__rnd = (v, f) => { const r = Math.random; Math.random = () => v; try { return f(); } finally { Math.random = r; } };
            game.inventory.cash = 200000; game.inventory.clean = 200000;
        });

        // --------------------------------------------------------------- prisão → audiência
        const tr = await page.evaluate(async () => {
            const g = game; Bonds.load(null); Bonds.add('advogado', 70); Bonds.add('escrivao', 60); Bonds.add('comerciante', 50);
            g.heat.record.register('homicide', 5, g.heat.now()); g.heat.record.register('robbery', 3, g.heat.now() + 1);
            g.wanted.ensureLevel(4, 'crime'); g.evidence.playerProfile.isIdentifiedByFace = true;
            g._busted(null, 1, 4);
            const has = !!Processo.S.caso, open = await __until(() => Processo._P && Processo._P.open), C = Processo.S.caso;
            const f0 = Processo.force(), n = C.ev.length, kinds = [...new Set(C.ev.map((e) => e.k))];
            Processo.move(g, 'gaveta'); Processo.move(g, 'alibi');
            const i = C.ev.findIndex((e) => !e.out && e.k !== 'flagrante'); if (i >= 0) __rnd(0.01, () => Processo.move(g, 'contestar', i));
            const f1 = Processo.force(), moves = C.moves;
            Processo.move(g, 'contestar', 0); const f2 = Processo.force();
            __rnd(0.0001, () => Processo.move(g, 'ouvir'));
            return { has, open, f0, f1, f2, n, kinds, moves, res: C.res, dela: !!Faccao.delacao };
        });
        c.ok(tr.has && tr.open && tr.n >= 4, `preso com 4 ★ abre a audiência: ${tr.n} provas (${tr.kinds.join(', ')})`);
        c.ok(tr.f1 < tr.f0 && tr.moves === 0 && tr.f2 === tr.f1, `a defesa derruba provas (${tr.f0} → ${tr.f1}) e as jogadas acabam`);
        c.ok(tr.res && tr.res.guilty && tr.res.d >= 1 && !tr.dela, `condenado: ${tr.res && tr.res.d} dia(s); a delação antiga da delegacia não abre junto`);

        // --------------------------------------------------------------- o presídio
        const jail = await page.evaluate(async () => {
            const g = game, day0 = Economy.day; Processo.move(g, 'fim');
            const P = Cadeia.S.in, out = { inside: !!P, open: Cadeia._P.open, inv: g.player.invulnerable, pav: P.pav };
            P.left = P.total = 6; P.pav = 'comum'; P.marked = false; const r0 = P.resp;
            __rnd(0.75, () => { Cadeia.turn(g, 'faxina'); Cadeia.turn(g, 'caixinha'); Cadeia.turn(g, 'tunel'); });      // (sem respeito 45: não cava)
            out.resp = [r0, P.resp]; out.per = P.per; out.noDig = P.tun === 0;
            __rnd(0.75, () => Cadeia.turn(g, 'descanso')); out.day = Economy.day - day0; out.left = P.left;
            P.resp = 70; for (const [k, i] of [['briga', 0], ['transf', 0], ['acerto', 2], ['rebeliao', 1]]) { P.evt = { k }; Cadeia.render(g); __rnd(0.1, () => Cadeia.answer(g, i)); }
            out.evtOk = !P.evt; P.per = 0; P.cel = true; Bonds.list.forEach((f) => { f.aff = 80; });
            out.visit = Cadeia.visit(g, true);
            P.left = 5; P.turnos = 2; const l0 = P.left; __rnd(0.75, () => Cadeia.turn(g, 'trabalho')); out.remi = l0 - P.left;
            // o save dentro da cela
            const s = Submundo.serialize(); Submundo.load(s); out.saved = !!Cadeia.S.in && Cadeia.S.in.left === P.left; out.reopen = await __until(() => Cadeia._P.open, 8000);
            Cadeia.S.in.left = 1; Cadeia.S.in.per = 2; Cadeia.S.in.evt = null; __rnd(0.75, () => Cadeia.turn(g, 'descanso'));
            out.free = !Cadeia.S.in && !Cadeia._P.open && !g.player.invulnerable; out.passes = Cadeia.S.passes;
            return out;
        });
        c.ok(jail.inside && jail.open && jail.inv && jail.resp[1] > jail.resp[0] && jail.noDig, `cela aberta (${jail.pav}); faxina e caixinha: respeito ${jail.resp.join(' → ')}; sem respeito não cava`);
        c.ok(jail.day >= 1 && jail.left === 5 && jail.evtOk && /jumbo/.test(jail.visit || '') && jail.remi === 1, `três turnos = um dia; eventos respondidos; visita: “${(jail.visit || '').slice(0, 50)}…”; remição −${jail.remi}`);
        c.ok(jail.saved && jail.reopen && jail.free && jail.passes === 1, 'o save guarda a cela e reabre; cumpriu, saiu');

        const esc = await page.evaluate(() => {
            const g = game; Cadeia.enter(g, 6); const P = Cadeia.S.in; Object.assign(P, { pav: 'comum', marked: false, resp: 80, tun: 90, per: 2 });
            __rnd(0.6, () => Cadeia.turn(g, 'tunel'));
            const o = { fug: Cadeia.S.fug && Cadeia.S.fug.left, stars: g.wanted.level, warrant: g.heat.hasWarrant, inside: !!Cadeia.S.in };
            g.wanted.bust(); g.heat.record.clear(); Cadeia.onNewDay(g); o.again = g.heat.hasWarrant;      // (apagar a ficha não resolve)
            // recapturado com 1 ★: a pena volta
            g._busted(null, 1, 1); o.caso = !!Processo.S.caso; o.plus = Processo.S.caso && Processo.S.caso.plus; Processo.S.caso = null; if (Processo._P) Processo._P.close();
            Cadeia.S.fug = { left: 3, until: Economy.day + 9 }; Bonds.best('advogado').aff = 80; g.inventory.clean = 100000; o.rev = Cadeia.act(g, 'rever'); o.clean = !Cadeia.S.fug && !g.heat.hasWarrant;
            return o;
        });
        c.ok(esc.fug >= 5 && esc.stars >= 2 && esc.warrant && !esc.inside && esc.again, `túnel: foragido (${esc.fug} dias guardados), ${esc.stars} ★ e mandado que volta`);
        c.ok(esc.caso && esc.plus >= 5 && esc.clean, `recapturado responde pela pena antiga (+${esc.plus}); a revisão judicial encerra: ${esc.rev}`);

        // --------------------------------------------------------------- delação
        const x9 = await page.evaluate(() => {
            const g = game, f = Bonds.add('pm', 40), n = Bonds.list.length, a0 = Bonds.best('advogado').aff; Rixa.S.list = [];
            Processo.S.caso = Processo._autos({ stars: 4, crimes: [{ type: 'robbery', severity: 3 }], profile: {} }, 4, null);
            const d0 = Processo.days(); __rnd(0.0001, () => Processo.move(g, 'delatar', f.id)); const d1 = Processo.S.caso.res.d; Processo.S.caso = null; Processo._P && Processo._P.close();
            const o = { d0, d1, gone: Bonds.list.length === n - 1, quiet: !Processo.isX9() };
            Processo.S.x9.due = Economy.day; Processo.onNewDay(g);
            o.x9 = Processo.isX9(); o.aff = Bonds.best('advogado').aff - a0; o.enemy = Rixa.S.list.map((e) => e.name); o.name = f.name; o.intro = Bonds.introCan(Bonds.best('advogado'));
            Processo.S.x9 = null; Rixa.S.list = []; return o;
        });
        c.ok(x9.d1 < x9.d0 && x9.gone && x9.quiet, `delatar corta a pena (${x9.d0} → ${x9.d1} dias) e o amigo sai da rede`);
        c.ok(x9.x9 && x9.aff <= -15 && x9.enemy[0] === x9.name && !x9.intro, `a rua descobre: X9, rede ${x9.aff}, ${x9.name} vira inimigo e ninguém te apresenta mais ninguém`);

        // --------------------------------------------------------------- corregedoria, barca, escuta
        const pol = await page.evaluate(() => {
            const g = game, o = {}; g.inventory.cash = 50000; Phone.trust.brito = 0;
            Corregedoria.act(g, 'rec'); Corregedoria.barca(g); o.panel = Corregedoria._P.open; const c0 = g.inventory.cash; Corregedoria._P.close(); Corregedoria.answer(g, 'parede'); o.lost = c0 - g.inventory.cash;
            Esquemas.bote = { v: 1000, due: Economy.day + 1 }; Esquemas.onPhoneAct('boteYes'); o.proofs = Corregedoria.S.proofs.length;
            Corregedoria.act(g, 'denunciar'); o.caso = !!Corregedoria.S.caso; Corregedoria.S.caso.due = Economy.day; __rnd(0.01, () => Corregedoria.onNewDay(g));
            o.shield = Corregedoria.shielded(); o.rev = !!Corregedoria.S.rev; Corregedoria.S.rev = null;
            Esquemas.bote = null; g.inventory.cash = 900000; __rnd(0.01, () => Esquemas.onNewDay(g)); o.noBote = !Esquemas.bote;
            // a escuta
            const st = Object.getOwnPropertyDescriptor(Escuta, 'risky'); Escuta.risky = () => true; let called = 0;
            Phone.open = false; o.tap = Escuta.tap(g, 'cida', () => called++); const C = Escuta._c, good = C.opts.findIndex((x) => x[1]), bad = C.opts.findIndex((x) => !x[1]);
            Escuta.answer(g, 'cod', good); o.good = called; const t0 = Phone.trust.cida || 0;
            Escuta.tap(g, 'cida', () => called++); Escuta.answer(g, 'cod', Escuta._c.opts.findIndex((x) => !x[1])); o.bad = called; o.t = (Phone.trust.cida || 0) - t0;
            Object.defineProperty(Escuta, 'risky', st); o.words = Object.keys(Escuta.book()).length; return o;
        });
        c.ok(pol.panel && pol.lost > 0 && pol.proofs === 2, `a barca levou R$ ${pol.lost}; barca e bote gravados: ${pol.proofs} provas`);
        c.ok(pol.caso && pol.shield && pol.rev && pol.noBote, 'denúncia aceita: sem bote por 20 dias, e os colegas vêm atrás');
        c.ok(pol.tap && pol.good === 1 && pol.bad === 1 && pol.t < 0 && pol.words === 6, `escuta: o código certo completa a ligação, o errado se perde (confiança ${pol.t})`);

        // --------------------------------------------------------------- megaoperação, imprensa
        const op = await page.evaluate(() => {
            const g = game, o = {}; g.player.invulnerable = true; g.inventory.cash = 100000; Standing.homeId = 'cv'; Standing.community = 80; Atacado.stock = 20;
            Bonds.add('olheiro', 50); MegaOperacao.S = MegaOperacao.fresh(); const O = MegaOperacao.schedule(g); o.known = O.known; o.agenda = Calendar.eventsOn(O.day).some((e) => e.id === 'megaop');
            for (const k of ['fog', 'hide', 'evac', 'resist']) MegaOperacao.act(g, 'prep', k); o.prep = O.prep.slice();
            __rnd(0.3, () => MegaOperacao._outcome(g, false, 0)); o.stock = Atacado.stock; o.done = !MegaOperacao.S.op;
            Atacado.stock = 20; MegaOperacao.schedule(g); __rnd(0.3, () => MegaOperacao._outcome(g, false, 0)); o.bare = Atacado.stock;
            Imprensa.S = Imprensa.fresh(); for (let i = 0; i < 5; i++) WorldMemory.crime('heist', 0, 0, { place: 'Joalheria', value: 1e5 });
            o.fame = Imprensa.S.fame; o.nick = Imprensa.S.nick; o.need = Bonds.introNeed; Imprensa.S.int = 80; Imprensa.onNewDay(g); o.ask = !!Imprensa.S.ask; o.msg = !!(Phone.threads.reporter || []).length;
            const f0 = Imprensa.S.fame; o.rep = Submundo.onPhoneAct('s:jrInt'); o.f = Imprensa.S.fame - f0; o.closed = !Imprensa.S.ask;
            const pay = Submundo.onPhoneAct('s:jrPay'); o.late = pay; Imprensa.S = Imprensa.fresh(); Imprensa.onLoad(); return o;
        });
        c.ok(op.known && op.agenda && op.prep.join() === 'fog,hide,evac' && op.stock === 20 && op.done && op.bare < 20, `megaoperação avisada e na agenda; preparado perde nada (20 → ${op.stock} kg), sem preparo perde (20 → ${op.bare} kg)`);
        c.ok(op.fame >= 45 && op.nick === 'O Joalheiro' && op.need === 40 && op.ask && op.msg && op.f > 0 && op.closed, `imprensa: fama ${op.fame}, vulgo ${op.nick}, a repórter procura e a entrevista dá fama`);

        // a operação grande AO VIVO, com você no morro
        const live = await page.evaluate(async () => {
            const g = game, o = {}, h = SafeHouse.spawnWorld(); g.player.teleport(new BABYLON.Vector3(h.x, 0, h.z)); await __wait(800); g.wanted.bust(); if (Phone.open) Phone.toggle(false);
            MegaOperacao.schedule(g); MegaOperacao.S.op.day = Economy.day; g.dayNight.hour = 6.2; o.on = await __until(() => MegaOperacao.S.op && MegaOperacao.S.op.live, 15000);
            o.state = g.op.state; o.cops = g.op.cops.length; o.dur = g.op.duration; o.heli = !!g.policeManager.heli;
            g.op.stop(); o.end = await __until(() => !MegaOperacao.S.op, 15000); o.back = g.op.duration; g.policeManager.removeHeli(); return o;
        });
        c.ok(live.on && live.cops >= 10 && live.dur === 240 && live.heli && live.end && live.back === 150, `ao vivo: ${live.cops} policiais, helicóptero, ${live.dur} s; terminou e fez a conta`);

        // --------------------------------------------------------------- os bondes
        const bd = await page.evaluate(async () => {
            const g = game; const p = Submundo.spot(g, 150, 300) || g.player.position; g.player.teleport(new BABYLON.Vector3(p.x, 0, p.z)); await __wait(600);
            let wiped = 0, left = 0; const ok = Bondes.chase(g, { id: 'teste', n: 2, kind: 'gang2', onWipe: () => wiped++, onLeave: () => left++ });
            const n = Bondes.members.length; await __wait(2500); const moved = Bondes.members.every((o) => o.alert || o.alive);
            for (const o of Bondes.members.slice()) o.takeDamage ? o.takeDamage(9999, 'player') : o.kill && o.kill('player');
            await __until(() => wiped, 8000);
            Bondes.chase(g, { id: 'teste2', n: 2, onLeave: () => left++ }); Submundo.onRespawn(g);
            return { ok, n, moved, wiped, left, rest: Bondes.members.filter((o) => o.alive).length, groups: Bondes.groups.length };
        });
        c.ok(bd.ok && bd.n === 2 && bd.wiped === 1 && bd.left === 1 && bd.rest === 0, `bonde: ${bd.n} atrás de você, derrubado avisa (${bd.wiped}); preso ou morto, desiste (${bd.left})`);

        c.ok(errors.length === 0, 'sem erros' + (errors.length ? ': ' + errors.slice(0, 5).join(' || ') : ''));
        await close();
    },
};
