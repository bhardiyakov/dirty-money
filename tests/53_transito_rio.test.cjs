// TRÂNSITO DO RIO (world/RioTraffic.js — estudo em docs/transito-rio.md e docs/atlas-viario.md): os binários de mão única do atlas, as
// conversões proibidas, viagens com destino (rota de menor tempo, pelas avenidas) e o pico pendular. Confere a malha (ninguém isolado), as rotas,
// que o trânsito não anda na contramão, que o GPS respeita a mão e a sinalização (tracejado branco, setas, sentido proibido).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'transito_rio',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        const st = await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12;
            const E = RoadPlan.edges, ow = E.filter((e) => e.oneway);
            const base = RioTraffic._scc(false), iso = RioTraffic._isolated(base).size;
            const twoWayAve = E.filter((e) => (e.cls === 'ave' || e.cls === 'hwy' || e.cls === 'fav') && e.oneway).length;
            // binário (as seções binary* do atlas): no Centro, os vizinhos paralelos correm em sentidos opostos
            const C = CityGrid.CENTRO, inC = (n) => n.x > C.x0 - 5 && n.x < C.x1 + 5 && n.z > C.z0 - 5 && n.z < C.z1 + 5, lines = { v: new Map(), h: new Map() };
            let mixed = 0;
            for (const e of ow) {
                const dx = Math.abs(e.b.x - e.a.x), dz = Math.abs(e.b.z - e.a.z);
                if (!inC(e.a) || !inC(e.b) || !/^binary/.test(e.sec.id) || Math.min(dx, dz) > 1.5) continue;
                const v = dx < dz, at = Math.round(v ? e.a.x : e.a.z), way = Math.sign(e.oneway * (v ? e.b.z - e.a.z : e.b.x - e.a.x)), M = lines[v ? 'v' : 'h'];
                if (M.has(at) && M.get(at) !== way) mixed++;
                M.set(at, way);
            }
            let pairs = 0, opp = 0;
            for (const M of Object.values(lines)) { const at = [...M.keys()].sort((p, q) => p - q); for (let i = 0; i + 1 < at.length; i++) { pairs++; if (M.get(at[i]) !== M.get(at[i + 1])) opp++; } }
            // viagens
            let ok = 0, n = 0, aveShare = 0;
            for (let i = 0; i < 120; i++) {
                const l = RoadNet.randomLanePoint(14); if (!l || l.e.cls === 'trail') continue; n++;
                const t = RioTraffic.trip(l.e, l.fwd, l.point.x, l.point.z); if (!t) continue; ok++;
                const L = t.reduce((s, e) => s + e.len, 0), A = t.reduce((s, e) => s + (e.kmh >= 50 ? e.len : 0), 0); aveShare += A / (L || 1);
            }
            // nenhuma manobra de rota sai pela contramão nem faz uma conversão proibida
            let bad = 0;
            for (let i = 0; i < 60; i++) {
                const l = RoadNet.randomLanePoint(14); if (!l) continue;
                const t = RioTraffic.trip(l.e, l.fwd, l.point.x, l.point.z); if (!t) continue;
                let e = l.e, fwd = l.fwd;
                for (const nx of t) { const node = fwd ? e.b : e.a; const from = node.arms && node.arms.find((q) => q.e === e), to = node.arms && node.arms.find((q) => q.e === nx); if (!RioTraffic.canLeave(nx, node) || (from && to && RoadAtlas.banned(node, from, to))) bad++; fwd = nx.a === node; e = nx; }
            }
            // GPS: anda só a favor da mão
            let gpsBad = 0;
            for (let i = 0; i < 20; i++) {
                const a = RoadNet.randomLanePoint(14), b = RoadNet.randomLanePoint(14); if (!a || !b) continue;
                const r = Gps.route(a.point, b.point);
                for (let k = 2; k + 2 < r.pts.length; k++) {
                    const p = r.pts[k], q = r.pts[k + 1], mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2, d = Math.hypot(q.x - p.x, q.z - p.z);
                    if (d < 6) continue;
                    const np = RoadPlan.nearestRoadPoint(mx, mz, 2); if (!np || !np.edge.oneway) continue;
                    const dot = ((q.x - p.x) * np.tx + (q.z - p.z) * np.tz) / d;
                    if (Math.abs(dot) > 0.9 && (dot > 0) !== (np.edge.oneway > 0)) gpsBad++;
                }
            }
            game.dayNight.hour = 8; const pkM = RioTraffic.peak(); game.dayNight.hour = 18; const pkT = RioTraffic.peak(); game.dayNight.hour = 3; const night = RioTraffic.densityMul();
            game.dayNight.hour = 13; game.dayNight.apply();
            return { stats: RioTraffic.stats, ow: ow.length, iso, twoWayAve, pairs, opp, mixed, trips: ok / (n || 1), aveShare: aveShare / (ok || 1), bad, gpsBad, pkM, pkT, night, deco: { noEntry: StreetDetail.stats.noEntry || 0, yellow: ow.filter((e) => RoadMarks.lines(e).some((L) => L.ink === 'lineY')).length, lanes: ow.filter((e) => RoadNet.lanes(e, e.oneway > 0).length > 1).length, white: ow.filter((e) => RoadMarks.lines(e).some((L) => L.kind === 'lane' && L.ink === 'lineW')).length } };
        });
        c.ok(st.ow > 240 && st.stats.onewayLen > 10000, `${st.ow} trechos de rua local em mão única (${st.stats.onewayLen} u)`);
        c.ok(st.iso === 0, `nenhum trecho isolado pela mão única (${st.iso})`);
        c.ok(st.twoWayAve === 0, 'avenidas, rodovias e a favela seguem de mão dupla');
        c.ok(st.pairs >= 4 && st.opp === st.pairs && st.mixed === 0, `binários: ruas paralelas vizinhas em sentidos opostos (${st.opp}/${st.pairs}), cada uma com um sentido só`);
        c.ok(st.trips > 0.97, `viagens com rota: ${(st.trips * 100).toFixed(0)}%`);
        c.ok(st.aveShare > 0.25, `as rotas usam as vias principais (${(st.aveShare * 100).toFixed(0)}% do caminho em vias de 50 km/h ou mais)`);
        c.ok(st.bad === 0, `nenhuma rota pela contramão nem por conversão proibida (${st.bad})`);
        c.ok(st.gpsBad === 0, `o GPS respeita a mão (${st.gpsBad} trechos contra)`);
        c.ok(st.pkM === 'centro' && st.pkT === 'bairros' && st.night < 0.5, `pico pendular: 8h → ${st.pkM}, 18h → ${st.pkT}; madrugada ${st.night}× o trânsito`);
        c.ok(st.deco.noEntry > 50 && st.deco.yellow === 0 && st.deco.white === st.deco.lanes, `sinalização: ${st.deco.noEntry} placas de sentido proibido, linha branca entre as faixas dos ${st.deco.lanes} trechos de mão única com mais de uma, nenhuma amarela`);

        // o trânsito rodando: ninguém na contramão (no Centro, em grade de binários: mão única por todo lado)
        await page.evaluate(() => {
            game.player.teleport(new BABYLON.Vector3(63, 0, 30)); game.camera.snapTo(game.player.position);
            window.__wrong = 0; window.__checks = 0;
            window.__iv = setInterval(() => {
                for (const car of game.vehicleManager.vehicles) {
                    if (car.mode !== 'drive' || car.controlled || !car.route || car.route.goal || car.ignoreSignals) continue;
                    const v = car.phys && car.phys.getLinearVelocity(); if (!v) continue;
                    const sp = Math.hypot(v.x, v.z); if (sp < 2) continue;
                    // (de ré para se soltar — TrafficCar.reverseT — ou ainda rodando para trás: o carro aponta no sentido certo, não é contramão)
                    if (car.reverseT > 0) continue;
                    const f = car.fwdToRef ? car.fwdToRef(new BABYLON.Vector3()) : null; if (f && f.x * v.x + f.z * v.z < 0) continue;
                    const q = RoadPlan.nearestRoadPoint(car.position.x, car.position.z, 3.5); if (!q || !q.edge.oneway) continue;
                    const e = q.edge, L = e.free ? e.cum[e.cum.length - 1] : (e.v ? e.b.z - e.a.z : e.b.x - e.a.x);
                    if (q.s < 8 || q.s > L - 8) continue;                    // (no miolo do cruzamento a rua mais perto pode ser a transversal: só conta o meio da quadra)
                    const dot = (v.x * q.tx + v.z * q.tz) / sp; if (Math.abs(dot) < 0.85) continue;
                    window.__checks++; if ((q.edge.oneway > 0) !== (dot > 0)) window.__wrong++;
                }
            }, 400);
        });
        await gameWait(page, ctx.quick ? 20 : 45, 600000);
        const run = await page.evaluate(() => { clearInterval(window.__iv); return { wrong: window.__wrong, checks: window.__checks, trips: game.vehicleManager.vehicles.filter((q) => q.mode === 'drive' && q.route && q.route.trips).length }; });
        c.ok(run.checks > 20 && run.wrong === 0, `trânsito sem contramão: ${run.wrong} de ${run.checks} amostras em ruas de mão única`);
        c.note(`${run.trips} carros em viagem; mão única em ${st.stats.ms} ms`);
        c.noErrors(errors, 'transito_rio');
        await close();
    },
};
