// MAPA NOVO (map/Suburbios.js, CityGrid.CENTRO, Lagoa): o Centro em avenidas retas (sem diagonal nem rotatória), os bairros a oeste no
// lugar do estádio, das fazendas e do pântano (a altura cai de leste a oeste), o anel de torres da Lagoa. Toda a malha é uma só (dá para
// dirigir de qualquer rua da cidade a qualquer outra) e nenhum prédio fica em cima de uma rua.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'mapa_novo',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        const s = await page.evaluate(() => {
            const E = RoadPlan.edges, C = CityGrid.CENTRO, inC = (x, z) => x > C.xs[0] - 5 && x < C.xs[C.xs.length - 1] + 5 && z > C.zs[0] - 5 && z < C.zs[C.zs.length - 1] + 5;
            const mean = (L) => L.reduce((a, b) => a + b, 0) / Math.max(1, L.length);
            const zone = {}, lots = [];
            for (const b of CityGrid.blocks) for (const l of b.lots) {
                const x = (l.x0 + l.x1) / 2, z = (l.z0 + l.z1) / 2, Z = Suburbios.zoneAt(x, z); lots.push([x, z, l]);
                if (Z && Z.id) (zone[Z.id] || (zone[Z.id] = [])).push(l.height);
            }
            // a malha: quantos cruzamentos da cidade se alcançam a partir do Centro
            const adj = new Map(); for (const e of E) { for (const [a, b] of [[e.a, e.b], [e.b, e.a]]) { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b); } }
            const st = RoadPlan.nodes.find((n) => inC(n.x, n.z)), seen = new Set([st]), q = [st]; while (q.length) for (const m of adj.get(q.pop()) || []) if (!seen.has(m)) { seen.add(m); q.push(m); }
            const sub = RoadPlan.nodes.filter((n) => Suburbios.zoneAt(n.x, n.z));
            return {
                torto: E.filter((e) => inC(e.a.x, e.a.z) && inC(e.b.x, e.b.z) && Math.min(Math.abs(e.a.x - e.b.x), Math.abs(e.a.z - e.b.z)) > 2 && e.cls !== 'hwy').length,
                rotatorias: RoadPlan.nodes.filter((n) => n.round && inC(n.x, n.z) && n.x < C.xs[C.xs.length - 1] - 1).length,
                zonas: Object.fromEntries(Object.entries(zone).map(([k, v]) => [k, [v.length, +mean(v).toFixed(1)]])),
                alcanca: seen.size, nos: RoadPlan.nodes.length, sub: sub.length, subLigado: sub.filter((n) => seen.has(n)).length,
                naRua: lots.filter(([x, z, l]) => !l.landmark && RoadPlan.onAsphalt(x, z, 0)).length, lots: lots.length,
                blocos: CityGrid.blocks.length, fora: typeof Maracana === 'undefined' && typeof Livestock === 'undefined' && !WorldMap.B.FARM,
                aero: Airport.built,
            };
        });
        c.ok(s.torto === 0 && s.rotatorias === 0, `Centro em avenidas retas (${s.torto} ruas tortas, ${s.rotatorias} rotatórias; as das pontes ficam na beira-mar)`);
        c.ok(s.fora, 'sem estádio, fazenda nem pântano');
        const Z = s.zonas;
        c.ok(['colosso', 'palmeiras', 'industriario', 'lagoazul', 'acacias', 'lagoa'].every((k) => Z[k] && Z[k][0] >= 40), `bairros povoados [prédios, altura média]: ${JSON.stringify(Z)}`);
        c.ok(Z.lagoa[1] > 2 * Z.colosso[1] && Z.colosso[1] > Z.palmeiras[1] && Z.palmeiras[1] > Z.lagoazul[1], 'a altura cai: torres da Lagoa > Vila Colosso > Jardim Palmeiras > Lago Azul');
        c.ok(s.subLigado === s.sub && s.sub > 100, `todas as ruas dos bairros ligadas ao Centro (${s.subLigado} de ${s.sub} cruzamentos)`);
        c.ok(s.naRua === 0, `nenhum prédio no meio da rua (${s.naRua} de ${s.lots})`);
        c.note(`${s.blocos} quarteirões, ${s.nos} cruzamentos, ${s.alcanca} alcançados do Centro`);
        await page.evaluate(() => { Tutorial.skip(); const Z = Suburbios.zonas.find((q) => q.Z.id === 'acacias').Z, p = RoadPlan.nearestRoadPoint(Z.lx, Z.lz, 60); game.player.teleport(new BABYLON.Vector3(p.x, 0, p.z)); game.camera.snapTo(game.player.position); });
        await gameWait(page, 3, 120000);
        c.noErrors(errors, 'mapa novo');
        await close();
    },
};
