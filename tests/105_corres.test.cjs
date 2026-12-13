// CORRES (player/Corres.js) — o ciclo central:
//   • o quadro (J) abre com 3 ofertas de verbos diferentes; a primeira da vida é uma entrega rara e folgada;
//   • aceitar marca o GPS e põe o corre na linha de objetivo; a entrega anda em dois passos (pegar → entregar) e paga com nota;
//   • a moral sobe a cada corre feito em seguida e multiplica o prêmio; falhar (prazo) zera a moral e baixa o ritmo;
//   • a raridade sai variada, o "pity" garante um épico; modificador "sem alarde" falha com estrela; o save guarda a moral.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'corres',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        await gameWait(page, 2);
        const r = await page.evaluate(() => {
            const g = game, out = {};
            Corres.load(null);
            Corres.open(g);
            out.open = Corres._panel && Corres._panel.open;
            out.n = Corres.offers.length;
            out.verbs = new Set(Corres.offers.map((o) => o.verb)).size;
            out.first = Corres.offers[0] && Corres.offers[0].first && Corres.offers[0].verb === 'entrega' && Corres.offers[0].rar === 'raro';
            out.cards = document.querySelectorAll('#corresBoard .cc').length;

            // aceita a entrega e cumpre os dois passos
            const cash0 = g.inventory.cash;
            out.took = Corres.take(g, 0);
            out.closed = !Corres._panel.open;
            const J = Corres.cur;
            out.gps = !!(g.gps && g.gps.corre && Math.hypot(g.gps.x - J.A.x, g.gps.z - J.A.z) < 1);
            out.hud = Objective.pick(g);
            g.player.teleport(new BABYLON.Vector3(J.A.x, 0, J.A.z));
            Corres._t = 0; Corres.update(g, 0.05);
            out.stage = J.stage;
            out.gpsB = !!(g.gps && Math.hypot(g.gps.x - J.B.x, g.gps.z - J.B.z) < 1);
            g.player.teleport(new BABYLON.Vector3(J.B.x, 0, J.B.z));
            Corres._t = 0; Corres.update(g, 0.05);
            out.done = Corres.done === 1 && !Corres.cur && Corres.streak === 1;
            out.paid = g.inventory.cash - cash0;
            out.grade = Corres.grades.S;
            out.offersAfter = Corres.offers.length;

            // a moral multiplica: o mesmo corre vale mais com a sequência
            const mul1 = Corres.mul;
            Corres.streak = 4;
            out.mul = [mul1, Corres.mul];

            // prazo estourado: falha, zera a moral e baixa o ritmo
            const sk0 = Corres.sk;
            Corres.offers = []; Corres._fill(g);
            Corres.take(g, 0);
            Corres.cur.t = Corres.cur.T + 1; Corres._t = 0; Corres.update(g, 0.05);
            out.fail = !Corres.cur && Corres.streak === 0 && Corres.failed === 1 && Corres.sk < sk0;

            // "sem alarde": uma estrela derruba o corre
            const L = Corres._make(g, 'limpa', 'raro'); L.mods = ['limpo'];
            Corres.offers = [L]; Corres.take(g, 0);
            g.wanted.ensureLevel(1, 'teste'); Corres._t = 0; Corres.update(g, 0.05);
            out.limpo = !Corres.cur && Corres.failed === 2;
            g.wanted.bust && g.wanted.bust();

            // limpa: furtos contam pelo que o mundo registra
            const M = Corres._make(g, 'limpa', 'comum'); M.mods = [];
            Corres.offers = [M]; Corres.take(g, 0);
            const p = g.player.position;
            for (let i = 0; i < M.n; i++) WorldMemory.crime('theft', p.x, p.z);
            Corres._t = 0; Corres.update(g, 0.05);
            out.limpa = !Corres.cur && Corres.done === 2;

            // raridade variada e pity
            const R = { comum: 0, raro: 0, epico: 0, lendario: 0 };
            Corres.pity = 0;
            for (let i = 0; i < 400; i++) R[Corres._rarity()]++;
            out.rar = R;
            Corres.pity = 6; out.pity = Corres._rarity();

            // save
            Corres.streak = 3; Corres.best = 5;
            const s = JSON.parse(JSON.stringify(Corres.serialize()));
            Corres.load(null); const z = Corres.streak;
            Corres.load(s);
            out.save = z === 0 && Corres.streak === 3 && Corres.best === 5 && Corres.done === 2;
            return out;
        });
        c.ok(r.open && r.n === 3 && r.cards === 3, `quadro abre com 3 ofertas (${r.n}, ${r.cards} cartões)`);
        c.eq(r.verbs, 3, 'três verbos diferentes no quadro');
        c.ok(r.first, 'primeira oferta: entrega rara');
        c.ok(r.took && r.closed && r.gps, 'aceitar fecha o quadro e marca o GPS na coleta');
        c.ok(r.hud && /Entrega/.test(r.hud.title) && r.hud.at, `linha de objetivo mostra o corre (${r.hud && r.hud.title})`);
        c.ok(r.stage === 1 && r.gpsB, 'pegou a encomenda: o GPS vai para a entrega');
        c.ok(r.done && r.paid > 0 && r.grade === 1, `entregue na hora: pago ${r.paid} com nota S`);
        c.eq(r.offersAfter, 3, 'o quadro volta a ter 3 ofertas');
        c.ok(r.mul[1] > r.mul[0], `moral multiplica (${r.mul.join(' → ')})`);
        c.ok(r.fail, 'prazo estourado: falha, zera a moral, ritmo baixa');
        c.ok(r.limpo, '"sem alarde" falha com estrela');
        c.ok(r.limpa, 'limpa conta os furtos do mundo');
        c.ok(r.rar.comum > r.rar.raro && r.rar.raro > r.rar.epico && r.rar.epico > 0, `raridade variada (${JSON.stringify(r.rar)})`);
        c.eq(r.pity, 'epico', 'pity garante épico');
        c.ok(r.save, 'save guarda a moral e as contagens');
        c.eq(errors.length, 0, `sem erros (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
