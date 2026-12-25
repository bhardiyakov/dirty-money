// Bairros novos: o MORRO DO MIRANTE (favela do C.P.C, rival do C.V — hostil de dia, trégua na festa da madrugada), e o ALTO DA SERRA
// (vila de chalés com lojas, mansões muradas). Distritos e território no mapa. (Os bairros do oeste: 132_mapa_novo.)
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'bairros',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        await gameWait(page, 1);
        const s = await page.evaluate(() => {
            // how much the ground rises under a rectangle, and the wild plants of the terrain that would stand inside a list of them
            const rise = ([x0, z0, x1, z1]) => { const h = []; for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) h.push(Relief.at(x0 + (x1 - x0) * i / 12, z0 + (z1 - z0) * j / 12)); return Math.max(...h) - Math.min(...h); };
            const wild = (rects, inside = (x, z) => rects.some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3])) => {
                const G = game.gameEngine.world.terrain, W = Config.world, M = WorldMap, q = W.cell, add = Trees3D.add, sprite = G.wb._spriteQuad, got = [];
                Trees3D.add = (b, kind, x, y, z) => { got.push([x, z]); }; G.wb._spriteQuad = (b, i, r, x, z) => { got.push([x, z]); };
                try {
                    for (const [x0, z0, x1, z1] of rects) for (let j = Math.floor((z0 - W.minZ) / q); j <= (z1 - W.minZ) / q; j++) for (let i = Math.floor((x0 - W.minX) / q); i <= (x1 - W.minX) / q; i++) {
                        const k = j * M.nx + i; if (M.biome[k] !== M.B.SEA && M.biome[k] !== M.B.CITY) G._plant({}, {}, M.biome[k], i, j, W.minX + (i + 0.5) * q, W.minZ + (j + 0.5) * q, M.h[k], 1);
                    }
                } finally { Trees3D.add = add; G.wb._spriteQuad = sprite; }
                return got.filter(([x, z]) => inside(x, z)).length;
            };
            // the paving of the sea front: the walks that border no block and the promenade of the beach
            const front = CityGrid.perimeterStrips.concat(Landmarks.beach.strips).flatMap(({ inner, outer }) => inner.slice(1).map((p, k) => [inner[k], p, outer[k + 1], outer[k]]));
            const E = game.empire, T = Standing.territories.find((t) => t.id === 'cpc'), mid = FavelaSul.squares.find((q) => q.kind === 'quadra');
            const shops = (zone) => Interiors._doors.filter((d) => d.district === zone).length;
            return {
                cpc: FavelaSul.built, lots: FavelaSul.lots.length, alleys: FavelaSul.alleys.length, cv: FavelaPlan.lots.length,
                colors: FavelaSul.lots.filter((l) => l.facade.startsWith('vid')).length, tall: FavelaSul.lots.filter((l) => l.floors >= 3).length,
                outline: !!(T && T.poly() && T.poly().length > 10), rival: T && T.rival,
                roads: RoadPlan.edges.filter((e) => /Mirante|Rua da Laje/.test(e.name || '')).length,
                dMir: E.districtAt(mid.x0, mid.z0), dSerra: E.districtAt(Bairros.villages[0].x, Bairros.villages[0].z),
                dCv: E.districtAt(SafeHouse.spawnWorld().x, SafeHouse.spawnWorld().z),
                stats: Bairros.stats, villages: Bairros.villages.map((v) => v.id).join(','),
                rise: rise(Bairros.VILLAGE.slab), houses: RuralPlan.blk.lots.map((l) => rise([l.x0, l.z0, l.x1, l.z1])).sort((a, b) => b - a),
                yards: Bairros.reserved.map(rise).sort((a, b) => b - a), fuel: CityGrid.blocks.filter((q) => q.mouths).map((q) => {
                    // the forecourt; from it to the road: how steep the ways in are, whether they end at the asphalt with nothing in between, and whether the traffic finds them
                    const st = q.stationPlans[0], front = st.front < 0 ? q.foot[1] : q.foot[3], ways = q.mouths.flatMap((m) => m.rows);
                    GasStation._roads(st);
                    return {
                        rise: rise(q.foot), steep: Math.max(...ways.map(([x, , road]) => Math.abs(Relief.at(x, front) - Relief.at(x, road)) / Math.abs(front - road))), way: !!st.way,
                        open: q.mouths.length === 2 && ways.every(([x, , road]) => RoadPlan.onPavement(x, road + st.front * 0.1) && !RoadPlan.onPavement(x, road - st.front * 0.1) && !CityGrid.blockedAt(x, (road + front) / 2, 0.8)),
                    };
                }),
                shut: CityGrid.stations.filter((st) => { GasStation._roads(st); return !st.way; }).map((st) => `${st.name} ${Math.round(st.x)},${Math.round(st.z)}`),
                wild: wild(Bairros.reserved.concat(RuralPlan.blk.lots.map((l) => [l.x0, l.z0, l.x1, l.z1]), CityGrid.blocks.filter((q) => q.mouths).map((q) => q.slab))),
                front: front.length, tufts: wild(front.map((P) => PolyKit.box(P)), (x, z) => front.some((P) => PolyKit.contains(P, x, z))),
                shopsSerra: shops('serra'), labels: WorldMap.regions.map((r) => r.name).filter((n) => /^(MORRO DO MIRANTE|ALTO DA SERRA)$/.test(n)).length,
                cpcGroups: game.gangs.groups ? game.gangs.groups.filter((g) => g.t.id === 'cpc').length : -1,
            };
        });
        c.ok(s.cpc && s.lots > 300 && s.alleys > 50, `Morro do Mirante construído (${s.lots} casas, ${s.alleys} becos; C.V: ${s.cv})`);
        c.ok(s.colors > s.lots * 0.25 && s.colors < s.lots * 0.5 && s.tall > s.lots * 0.4, `Mirante empilhado, casas pintadas no meio do tijolo (${s.colors} pintadas, ${s.tall} com 3+ andares)`);
        c.ok(s.outline && s.rival === 'cv', 'território do C.P.C com contorno no mapa e rival do C.V');
        c.ok(s.roads >= 3, `ruas do Mirante ligadas à cidade e à rodovia (${s.roads} trechos)`);
        c.eq(s.dMir + '|' + s.dSerra + '|' + s.dCv, 'mirante|serra|favela', 'distritos dos bairros novos');
        c.ok(s.stats.mansoes >= 6 && s.stats.chales >= 3, `Alto da Serra povoado (${JSON.stringify(s.stats)})`);
        c.eq(s.villages, 'serra', 'a Vila do Alto');
        c.ok(s.rise < 0.05, `o largo da vila é plano (desnível de ${s.rise.toFixed(2)} m; antes, 53 m em 60)`);
        c.ok(s.houses.length > 40 && s.houses[0] < 1, `casa fora da cidade em chão nivelado: ${s.houses.length}, a pior com ${s.houses[0].toFixed(1)} m de desnível (antes, 7,6)`);
        c.ok(s.yards[0] < 5 && s.yards[s.yards.length >> 1] < 1.6, `quintais da serra em platô: pior ${s.yards[0].toFixed(1)} m, o do meio ${s.yards[s.yards.length >> 1].toFixed(1)} m (antes, 15,6 e 8,2)`);
        const worst = (k) => Math.max(...s.fuel.map((f) => f[k]));
        c.ok(s.fuel.length >= 3 && worst('rise') < 0.3, `pátio dos ${s.fuel.length} postos de estrada: pior com ${worst('rise').toFixed(2)} m de desnível (antes, 7,2)`);
        c.ok(s.fuel.every((f) => f.open && f.way) && worst('steep') < 0.2, `as duas entradas de cada posto terminam no asfalto, sem nada na frente (rampa de ${(worst('steep') * 100).toFixed(0)} % no pior; antes, barranco de até 24 m)`);
        c.eq(s.shut.join(' · '), '', 'todo posto, da cidade ou da estrada, tem uma rua por onde os carros entram e saem');
        c.eq(s.wild, 0, 'nenhuma planta do mato dentro de casa, quintal ou posto (antes, 4.200)');
        c.ok(s.front > 100 && s.tufts === 0, `nenhuma planta do mato no calçadão da praia nem nas calçadas da orla: ${s.tufts} em ${s.front} trechos (antes, 37)`);
        c.ok(s.shopsSerra >= 4, `lojas com interior na vila (${s.shopsSerra})`);
        c.eq(s.labels, 2, 'nomes dos bairros no mapa');
        c.ok(s.cpcGroups >= 8, `bondes do C.P.C no Mirante (${s.cpcGroups} grupos)`);

        // de dia, no Mirante: território inimigo (C.P.C hostil ao morador do C.V) e a polícia não sobe
        const day = await page.evaluate(() => {
            const q = FavelaSul.squares.find((s) => s.kind === 'quadra'), p = FavelaSul.nodeNear(q.x0 - 20, q.z0, true);
            game.dayNight.hour = 13; game.player.teleport(new BABYLON.Vector3(p.x, 0, p.z));
            return { banned: Standing.policeBanned(p.x, p.z), here: Standing.territoryAt(p.x, p.z) && Standing.territoryAt(p.x, p.z).id };
        });
        await gameWait(page, 2);
        const d2 = await page.evaluate(() => ({ hostile: game.gangs._hostile.cpc, cv: game.gangs._hostile.cv, active: game.gangs.members.filter((m) => m.faction === 'cpc').length, district: game.empire.here }));
        c.ok(day.here === 'cpc' && day.banned, 'Mirante é território do C.P.C, sem polícia');
        c.ok(d2.hostile && !d2.cv, `de dia o C.P.C é hostil ao morador do C.V (e o C.V não: ${d2.cv})`);
        c.ok(d2.active > 0, `traficantes do C.P.C em ronda perto do jogador (${d2.active})`);
        c.eq(d2.district, 'mirante', 'HUD: distrito Morro do Mirante');

        // de madrugada, na festa: trégua (o visitante curte em paz)
        const night = await page.evaluate(() => { game.dayNight.hour = 23.5; game.player.health = game.player.maxHealth || 100; NightLife.site(); game.player.teleport(new BABYLON.Vector3(NightLife.c.x, 0, NightLife.c.z - 4)); return true; });
        await gameWait(page, 2.5);
        const n2 = await page.evaluate(() => ({ on: NightLife.on, angry: game.gangs._angry.cpc, poi: CityGrid.pois.some((p) => p.name === NightLife.poiName), party: NightLife._partyList.length, dancers: NightLife._dancers.length }));
        c.ok(night && n2.on && n2.poi, 'a festa do Mirante rola de madrugada (e aparece no mapa)');
        c.ok(!n2.angry, 'na festa o C.P.C tolera o visitante');
        c.ok(n2.dancers > 5, `gente dançando no baile do Mirante (${n2.dancers})`);
        c.noErrors(errors, 'bairros');
        await close();
    },
};
