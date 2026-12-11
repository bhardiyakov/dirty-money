// Mototáxi: a corrida (MotoRide) leva o jogador NA GARUPA — o protagonista sentado atrás do piloto, na pose ride_pillion do 3D — pelas
// RUAS (a rota é a do GPS, com os pontos no eixo da rua: não corta barraco nem muro), na mão direita, freando atrás dos carros e
// desviando de quem está a pé: nunca passa por dentro de ninguém. Parada, a moto fica em pé (sem a inclinação de curva).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'mototaxi',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        try {
            await page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; game.inventory.cash = 5000; });
            await gameWait(page, 4, 300000);
            const pick = await page.evaluate(() => {
                const s = MotoStands.stands[0];
                game.player.teleport(new BABYLON.Vector3(s.x + 0.5, 0, s.z + 0.5)); game.camera.snapTo(game.player.position);
                const D = MotoStands.destinations(game, s).filter((d) => d.ok && d.len > 100);
                const d = D.sort((a, b) => a.len - b.len)[0];
                // a rota pelas ruas: os pontos (menos o 1º, o ponto na calçada) no eixo de uma rua, nenhum dentro de barraco
                const P = MotoStands.path(s, d), F = FavelaPlan;
                let off = 0, bld = 0;
                for (const p of P.pts.slice(1)) { if (Math.hypot(p.x - s.x, p.z - s.z) < 6) continue;      // (a saída da calçada para a pista)
                    const q = RoadPlan.nearestRoadPoint(p.x, p.z, 20); if (!q || q.d > 0.5) off++; if (F.built && F.cellAt && F.cellAt(p.x, p.z) === F.BLD) bld++; }
                window.__dlen = d.len; return { si: 0, label: d.label, len: Math.round(P.len), n: P.pts.length, off, bld };
            });
            c.note(`corrida até "${pick.label}": ${pick.len} m, ${pick.n} pontos`);
            c.ok(pick.off === 0 && pick.bld === 0, `a rota passa pelas ruas (${pick.off} ponto(s) fora do eixo, ${pick.bld} dentro de barraco)`);
            await gameWait(page, 2, 200000);
            await page.evaluate(() => { const s = MotoStands.stands[0]; game.motoUI.show(s); game.motoUI.sel = game.motoUI.opts.findIndex((d) => d.ok && Math.abs(d.len - window.__dlen) < 0.01); game.motoUI.choose(); });
            c.ok(await page.evaluate(() => !!game.motoRide), 'a corrida começa');
            // o garupa: o protagonista em 3D, no banco de trás, na pose de garupa
            await gameWait(page, 2, 300000);
            const g = await page.evaluate(() => {
                const R = game.motoRide, P = R && R.actor.pass, C = P && Char3D.npcs.get(P);
                if (!C) return null;
                const rd = Char3D.npcs.get(R.actor.rider), a = C.root.getAbsolutePosition(), b = rd ? rd.root.getAbsolutePosition() : a, ux = Math.sin(R.heading), uz = Math.cos(R.heading);
                return { shown: C.shown, key: C._curK && C._curK.key, glb: !!(C.glb && C.glb._on), behind: +((b.x - a.x) * ux + (b.z - a.z) * uz).toFixed(2), player: game.player.actor.mesh.isEnabled() };
            });
            c.ok(g && g.shown && g.key === 'ride_pillion:none', `o jogador aparece na garupa, na pose de garupa (${JSON.stringify(g)})`);
            c.ok(g && g.behind > 0.25 && g.behind < 0.6, `sentado atrás do piloto (${g && g.behind} m)`);
            // a viagem (lógica em passos de 1/20 s): na pista, sem encostar em carro nem em pessoa
            const run = await page.evaluate(() => {
                const st = { n: 0, off: 0, car: 99, ped: 99, still: 0, leanStill: 0, done: false };
                for (let i = 0; i < 20 * 120 && game.motoRide; i++) {
                    game._update(0.05);
                    const R = game.motoRide; if (!R) break;
                    st.n++;
                    if (R.i > 2) { const q = RoadPlan.nearestRoadPoint(R.hx, R.hz, 30); if (!q || q.d > q.edge.w / 2 + 0.3) st.off++; }
                    for (const v of game.vehicleManager.vehicles) {           // (a caixa do carro, no referencial dele)
                        const f = v.body ? v.body.getDirection(BABYLON.Axis.Z) : { x: 0, z: 1 }, dx = R.hx - v.position.x, dz = R.hz - v.position.z;
                        const al = Math.abs(dx * f.x + dz * f.z) - v.halfLen, si = Math.abs(dx * f.z - dz * f.x) - v.halfW;
                        st.car = Math.min(st.car, Math.max(al, si));
                    }
                    for (const n of game.npcManager.npcs) if (n.alive) st.ped = Math.min(st.ped, Math.hypot(n.position.x - R.hx, n.position.z - R.hz));
                    if (R.v < 0.3) { st.still++; st.leanStill = Math.max(st.leanStill, Math.abs(R.actor._leanV || 0)); }
                }
                st.done = !game.motoRide;
                return st;
            });
            c.note(`viagem: ${run.n} passos, ${run.still} parado; mais perto de um carro ${run.car.toFixed(2)} m, de uma pessoa ${run.ped.toFixed(2)} m`);
            c.ok(run.done, 'chega ao destino em até 2 min de jogo');
            c.ok(run.off <= run.n * 0.02, `fica na pista (${run.off} de ${run.n} passos fora dela)`);
            c.ok(run.car > 0.15, `não entra em carro (${run.car.toFixed(2)} m da lataria)`);
            c.ok(run.ped > 0.6, `não passa por dentro de pessoa (${run.ped.toFixed(2)} m)`);
            c.ok(run.leanStill < 0.2, `parada, a moto fica em pé (inclinação ${run.leanStill.toFixed(2)})`);
            const after = await page.evaluate(() => ({ vis: game.player.actor.mesh.isEnabled(), inv: game.player.invulnerable }));
            c.ok(after.vis, 'desce da moto e aparece a pé');
            c.noErrors(errors, 'mototáxi');
        } finally { await close(); }
    },
};
