// CRIME ORGANIZADO (crime/Faccao.js, crime/Atacado.js, careers/BichoDraw.js, CareerScam, ui/OrgUI.js):
//   • família: companheiro pelos serviços, padrinhos, batismo no morro, cebola em dia, advogado na prisão;
//   • disciplina: assalto a morador na quebrada abre situação; a ideia (3 rodadas) dá o veredito; faltar dá gancho;
//   • atacado: encomenda, chegada, a oferta "Carga" no quadro de corres, mineral, varejo diário e calote por apreensão;
//   • bicho: grupos e dezenas, pule paga o escrito; golpes: idoso sempre representa e conta em dobro no inquérito do bairro;
//   • painel U com as três abas, sem erros; save das três partes.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'crime_organizado',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        await gameWait(page, 2);
        const r = await page.evaluate(() => {
            const g = game, out = {}, F = Faccao, A = Atacado, D = BichoDraw, rnd = Math.random;
            F.load(null); A.load(null); D.load(null);
            const door = SafeHouse.doorWorld(), home = () => g.player.teleport(new BABYLON.Vector3(door.x, 0, door.z - 2));
            home();
            out.inHome = F.inHome(g);

            // ---- família
            Standing.missionsDone = 6; Standing.traffic = 70;
            F._t = 0; F.update(g, 0.3);
            out.comp = F.status === 1;
            out.pad1 = F.padrinhos.length;
            F.salvesDone = 2; F.conceito = 60; F._t = 0; F.update(g, 0.3);
            out.pad2 = F.padrinhos.length;
            out.canBap = F.canBaptize(g);
            F.act(g, 'batizar');
            out.irmao = F.status === 2 && F.cebolaDue === Economy.day + 7;
            g.inventory.cash = 50000;
            F.cebolaDue = Economy.day; F.onNewDay(g);
            out.cebola = F.cebolaDue === Economy.day + 7 && F.cebolaLate === 0;
            out.arrest = F.onArrest(g, {});

            // ---- disciplina: assalto a morador abre situação, a ideia resolve
            const p = g.player.position;
            WorldMemory.crime('holdup', p.x, p.z);
            F._t = 0; F.update(g, 0.3);
            out.sit = F.sits.length === 1 && F.sits[0].grav === 2;
            F.openDebate(g, F.sits[0].id);
            out.deb = !!F.deb && document.querySelector('#debateBox') && document.querySelector('#debateBox').style.display === 'flex';
            F.debAct(g, 'assumir'); F.debAct(g, 'padrinho'); F.debAct(g, 'reparar');
            out.verdict = F.deb && F.deb.done && F.sits.length === 0;
            out.verdictTxt = document.querySelector('#debateBox .fx-ver') ? document.querySelector('#debateBox .fx-ver').textContent : '';
            F.deb = null; F._dpanel.close();
            // faltar à ideia: gancho
            F._sit(g, 'vacilo', 1, 'teste', 0);
            const day0 = Economy.day; Economy.day += 2; F.onNewDay(g);
            out.gancho = F.suspended() && F.sits.length === 0;
            F.gancho = null;

            // ---- atacado
            A.route = 'estrada'; A.kg = 10; A.cons = false;
            const c0 = g.inventory.cash;
            A.buy(g);
            out.buy = A.ship.length === 1 && c0 - g.inventory.cash === A.quote('estrada', 10, false).now;
            const rk = A.risk; A.risk = () => 0;                                  // (sem apreensão neste teste)
            Economy.day += 1; A.onNewDay(g);
            out.pick = !!A.pick && Corres.offers[0] && Corres.offers[0].verb === 'carga';
            Corres.cur = null; Corres.take(g, 0);
            const J = Corres.cur;
            g.player.teleport(new BABYLON.Vector3(J.A.x, 0, J.A.z)); Corres._t = 0; Corres.update(g, 0.05);
            g.player.teleport(new BABYLON.Vector3(J.B.x, 0, J.B.z)); Corres._t = 0; Corres.update(g, 0.05);
            out.stored = A.stock === 10 && !A.pick && A.moved === 10;
            const c1 = g.inventory.cash; Economy.day += 1; A.onNewDay(g);
            out.retail = A.stock < 10 && g.inventory.cash > c1;
            // consignado que caiu na polícia vira calote circunstancial
            A.debts.push({ id: 99, v: 5000, kg: 4, due: Economy.day - 1, ap: true });
            F.sits = []; A.onNewDay(g);
            out.calote = F.sits.some((s) => s.kind === 'calote' && s.apreensao && s.grav === 1);
            A.risk = rk;

            // ---- bicho
            out.groups = [D.groupOf(1), D.groupOf(4), D.groupOf(5), D.groupOf(97), D.groupOf(100), D.groupOf(1234)];
            D._drawnDay = -1; g.dayNight.hour = 9;
            D.form = { mod: 'grupo', val: D.groupOf(4321), amt: 100, cerc: false };
            D.bet(g);
            out.pule = D.pules.length === 1;
            const c2 = g.inventory.cash;
            let k = 0; const seq = [0.4321, 0.1, 0.2, 0.3, 0.4];
            Math.random = () => seq[k++ % seq.length] + 1e-9;
            D.draw(g);
            Math.random = rnd;
            out.won = g.inventory.cash - c2;
            out.drawn = D.last && D.last.prizes[0] === 4321 && D.pules.length === 0;

            // ---- golpes: idoso conta em dobro no inquérito do bairro dele
            const sc = g.careers.list.find((x) => x.id === 'scam');
            sc.xp = 1500; sc.data.data = 5; sc.data.leads = []; sc.data.inq = {}; sc.data.bos = [];
            sc._leadsDay();
            out.leads = sc.data.leads.length;
            const L = { id: 777, pf: 'idoso', dist: 'orla', age: 80, vuln: true, name: 'Dona Teste', rich: 1 };
            sc.data.leads.push(L);
            home();
            Math.random = () => 0.01;
            out.scam = sc.action('scam', '777:parente');
            Math.random = rnd;
            out.inq = sc.data.inq.orla;
            out.bo = sc.data.bos.length === 1 && sc.data.bos[0].w === Math.round((10 + sc.data.bos[0].v / 250) * 2);
            const B = sc.data.bos[0];
            sc.action('repair', B.id);
            out.repair = sc.data.bos.length === 0 && (sc.data.inq.orla || 0) === 0;
            out.leadsHtml = /VÍTIMAS EM VISTA/.test(sc.panel());

            // ---- painel
            g.inventory.cash = 50000;
            OrgUI.show(g, 'faccao'); out.tabF = document.querySelectorAll('#orgBox .dm-card').length;
            OrgUI.show(g, 'atacado'); out.tabA = /Encomendar carga/.test(document.querySelector('#orgBox').textContent);
            OrgUI.show(g, 'bicho'); out.tabB = /Fazer a pule/.test(document.querySelector('#orgBox').textContent);
            OrgUI.close();
            out.guide = typeof GuideUI !== 'undefined' && GuideUI.prototype && true;

            // ---- save
            const s = JSON.parse(JSON.stringify({ f: F.serialize(), a: A.serialize(), d: D.serialize() }));
            F.load(null); A.load(null); D.load(null);
            const z = F.status;
            F.load(s.f); A.load(s.a); D.load(s.d);
            out.save = z === 0 && F.status === 2 && A.moved === 10 && D.hist.length === 1;
            Economy.day = day0;
            return out;
        });
        c.ok(r.inHome, 'a porta da casa fica no morro da família');
        c.ok(r.comp, 'serviços na boca: companheiro');
        c.ok(r.pad1 >= 1 && r.pad2 >= 2, `padrinhos chegam (${r.pad1} → ${r.pad2})`);
        c.ok(r.canBap && r.irmao, 'batismo: vira irmão com a cebola marcada');
        c.ok(r.cebola, 'cebola paga no vencimento (débito)');
        c.ok(r.arrest && r.arrest.keep && r.arrest.bailMul < 1, 'irmão preso: advogado da família');
        c.ok(r.sit, 'assalto a morador na quebrada abre situação');
        c.ok(r.deb, 'a ideia abre o painel do debate');
        c.ok(r.verdict && r.verdictTxt, `debate dá veredito (${r.verdictTxt})`);
        c.ok(r.gancho, 'faltar à ideia: gancho');
        c.ok(r.buy, 'encomenda de carga cobra frete + mercadoria');
        c.ok(r.pick, 'carga chegou: oferta "Carga" no quadro de corres');
        c.ok(r.stored, 'corre da carga leva o estoque ao mineral');
        c.ok(r.retail, 'varejo diário escoa e paga');
        c.ok(r.calote, 'consignado apreendido vira calote circunstancial (gravidade 1)');
        c.eq(r.groups.join(','), '1,1,2,25,25,9', 'grupos do bicho (00 é a vaca)');
        c.ok(r.pule && r.drawn, 'pule anotada e extração corre');
        c.eq(r.won, 1800, 'grupo na cabeça paga 18×');
        c.ok(r.leads >= 4, `vítimas em vista (${r.leads})`);
        c.ok(r.bo && r.inq > 0, `idoso sempre representa e conta em dobro (${r.scam})`);
        c.ok(r.repair, 'reparação do dano tira o B.O. do inquérito');
        c.ok(r.leadsHtml, 'central mostra as vítimas');
        c.ok(r.tabF >= 3 && r.tabA && r.tabB, `painel U com as três abas (${r.tabF} cartões na facção)`);
        c.ok(r.save, 'save guarda família, atacado e bicho');
        c.eq(errors.length, 0, `sem erros (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
