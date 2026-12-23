// Posto de gasolina (world/GasStation.js): todo posto com 4+ bombas e lojas; um frentista por bomba; o jogador encosta, escolhe no
// painel quanto quer, é atendido e paga; E para no meio; sair devendo é furto; carros do trânsito entram, abastecem e vão embora sem
// criar carro novo; tiro esvazia o posto e sobra o autosserviço.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'posto',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        try {
            const L = await page.evaluate(() => {
                Tutorial.skip(); game.player.invulnerable = true; Daily._complete = () => {};      // (o prêmio de um desafio do dia cairia no meio da conta)
                Config.time.cycleSeconds = 1e12; game.dayNight.hour = 14;
                const S = CityGrid.stations, hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
                return {
                    n: S.length, min: Math.min(...S.map((s) => s.pumps.length)), noStore: S.filter((s) => !s.store).length, noBay: S.filter((s) => !s.bays.length).length,
                    bad: S.filter((s) => s.pumps.some((p) => hit([p.x - 1, p.z - 0.6, p.x + 1, p.z + 0.6], [s.store.x0, s.store.z0, s.store.x1, s.store.z1]))).length,
                    clips: ['fr_idle', 'fr_wave', 'fr_take', 'fr_pump', 'fr_wipe', 'fr_card', 'fr_joia', 'fr_brabo'].filter((k) => !NpcSheet.ONLY3D[k]),
                    glb: PropGLB.has('bomba'),
                };
            });
            c.note(`${L.n} postos`);
            c.ok(L.n >= 4 && L.min >= 4, `todo posto tem 4 bombas ou mais (${L.n} postos, mínimo ${L.min})`);
            c.ok(L.noStore === 0 && L.bad === 0, `todo posto tem loja, longe das bombas (${L.noStore} sem, ${L.bad} em cima)`);
            c.ok(!L.clips.length && L.glb, `os clipes do frentista e o modelo da bomba existem (${L.clips} ${L.glb})`);

            // sem desenhar: a lógica e a física em passos de 1/20 s
            await page.evaluate(() => {
                const st = CityGrid.stations.find((q) => q.bays.length >= 3 && q.pumps.length === 4) || CityGrid.stations[1], V = game.vehicleManager.vehicles;
                game.scene.getEngine().stopRenderLoop();
                window.P = { st, step: (n, f) => { for (let i = 0; i < n * 20; i++) { if (f && f()) return true; game._update(0.05); game.scene._advancePhysicsEngineStep(50); } return f ? !!f() : true; } };
                P.made = 0; const put = V.push; V.push = function (...a) { if (/GasStation|StationVisit/.test(new Error().stack)) P.made += a.length; return put.apply(this, a); };
                const per = GasStation._person; P.hurt = 0; GasStation._person = function (G, ...a) { if (G.a._taken && !P.shot) P.hurt++; return per.call(this, G, ...a); };
                game.player.teleport(new BABYLON.Vector3(st.x - 12, 0, st.z + st.front * 9)); game.camera.snapTo(game.player.position);
            });
            const visit = await page.evaluate(() => {
                const G = GasStation, r = { max: 0, done: 0, filled: 0, wrong: 0 }, seen = new Set();
                P.step(150, () => {
                    r.max = Math.max(r.max, G.people.filter((q) => q.pump).length);
                    for (const J of G.jobs) if (!J.player && J.filled > 10) seen.add(J);
                    r.filled = seen.size; r.done = [...seen].filter((J) => J.paid && !G.jobs.includes(J) && J.V && J.V.state === 'out').length;
                    return r.done >= 2 && r.max >= 4;
                });
                return { ...r, st: G.st === P.st, pumps: P.st.pumps.length, per: P.st.pumps.every((p) => G.people.filter((q) => q.pump === p).length === 1), parked: G.parked.length, people: G.people.length, made: P.made, hurt: P.hurt };
            });
            c.ok(visit.st && visit.per, `uma pessoa em cada bomba (${visit.max} de ${visit.pumps})`);
            c.ok(visit.done >= 2, `carros do trânsito entram, abastecem, pagam e saem (${visit.filled} atendidos, ${visit.done} de volta à rua)`);
            c.ok(visit.parked > 0 && visit.people > visit.pumps, `carros nas vagas e clientes a pé (${visit.parked} e ${visit.people - visit.pumps})`);
            c.ok(visit.made === 0, `nenhum carro criado para o posto (${visit.made})`);
            c.ok(visit.hurt === 0, `os carros não atropelam a gente do posto (${visit.hurt})`);

            // o jogador: um carro ao lado de uma bomba
            await page.evaluate(() => {
                P.park = () => {
                    const G = GasStation, V = game.vehicleManager.vehicles, slot = () => G._slot(P.st);
                    P.step(90, () => { const s = slot(); return s && G._man(s.p) && !G._man(s.p).J; });
                    const s = slot(); if (!s) return null;
                    const car = P.car || (P.car = V.find((q) => !q.visit && !q.keep && !q.isBike && !q.electric && !q.ownedRec && !q.wrecked && q.tank > 30 && q.halfLen < 2.6));
                    if (car.wake) car.wake();
                    car.setControlled(true); car.parkBrake = false; car.engineDead = false; car.hotwire = 0; car.locked = false; car.fuel = 5;
                    game.activeCar = car; game.mode = 'car'; game.player.setVisible(false);
                    car.teleport(s.x, s.z, P.st.way ? (P.st.way.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : Math.PI / 2);
                    P.step(1);
                    return s;
                };
                P.job = () => GasStation.jobs.find((j) => j.player && !j.lost);
                P.ask = () => P.step(40, () => P.job() && P.job().ready);
                P.key = (k) => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: 'Key' + k.toUpperCase() })); P.step(0.05); window.dispatchEvent(new KeyboardEvent('keyup', { key: k, code: 'Key' + k.toUpperCase() })); P.step(0.05); };
                P.act = (a, v) => GasStation._act(a, v);
            });
            const buy = await page.evaluate(() => {
                if (!P.park()) return { err: 'sem vaga' };
                const r = { ready: P.ask(), prompt: game._fuelPrompt }, car = P.car, f0 = car.fuel;
                P.key('e'); r.open = Panel.anyOpen(); r.html = document.getElementById('postoPanel') ? document.getElementById('postoPanel').textContent.replace(/\s+/g, ' ').slice(0, 400) : '';
                game.inventory.cash = 500; P.act('l', 12); P.act('w'); P.act('go'); r.closed = !Panel.anyOpen();
                const J = P.job(), G = J.G;
                r.wiped = 0; r.noz = 0; r.took = P.step(70, () => { if (G.noz) r.noz = 1; if (G.a.clip && G.a.clip.name === 'fr_wipe') r.wiped = 1; return !GasStation.jobs.includes(J); });
                r.got = +(car.fuel - f0).toFixed(2); r.cash = game.inventory.cash; r.due = Math.round(12 * GasStation.price()) + Config.gasStation.tip; r.paid = J.paid; r.hung = !G.noz;
                return r;
            });
            c.note(`painel: ${buy.html}`);
            c.ok(buy.ready && /frentista/.test(buy.prompt || ''), `o frentista vem até a janela (${buy.err || buy.prompt})`);
            c.ok(buy.open && buy.closed, `E abre o painel do pedido (${buy.open}) e "Pode abastecer" fecha`);
            c.ok(buy.took && Math.abs(buy.got - 12) < 0.4, `entram os 12 L pedidos (${buy.got})`);
            c.ok(buy.paid && buy.cash === 500 - buy.due, `cobra o combinado (R$ ${buy.due}; sobrou ${buy.cash} de 500)`);
            c.ok(buy.noz && buy.wiped && buy.hung, `bico na mão, para-brisa lavado, bico de volta (${buy.noz} ${buy.wiped} ${buy.hung})`);

            const stop = await page.evaluate(() => {
                P.car.teleport(P.st.x, P.st.z + 60, 0); P.step(2);
                if (!P.park()) return { err: 'sem vaga' };
                const r = { ready: P.ask() }; GasStation.open(game, P.car, P.job()); P.act('l', 40); P.act('go');
                const J = P.job(); P.step(40, () => J.filled > 5); P.key('e'); P.step(1); r.filled = J.filled; r.pumping = J.pumping;
                // arranca antes de pagar
                const h0 = game.heat ? JSON.stringify(game.heat.value === undefined ? 0 : game.heat.value) : 0, C = game.heat.commit; r.crime = [];
                game.heat.commit = function (k, ...a) { r.crime.push(k); return C.call(this, k, ...a); };
                P.car.teleport(P.st.x, P.st.z + 60, 0); P.step(1); r.lost = J.lost; r.paid = J.paid; game.heat.commit = C; P.step(12); r.hung = !J.G.noz;
                return r;
            });
            c.ok(stop.ready && !stop.pumping && stop.filled > 5 && stop.filled < 20, `E para o abastecimento no meio (${JSON.stringify(stop)})`);
            c.ok(stop.lost && !stop.paid && stop.crime.includes('theft'), `sair devendo é furto (${stop.crime})`);
            c.ok(stop.hung, 'o frentista devolve o bico à bomba');

            const shot = await page.evaluate(() => {
                P.shot = true; GasStation.onShot(new BABYLON.Vector3(P.st.x, 1, P.st.z)); P.step(20);
                const r = { staff: GasStation.people.filter((q) => q.pump && !q.a._taken).length, noz: GasStation.people.filter((q) => q.noz).length }, p = P.st.pumps[0];
                P.car.teleport(p.x, p.z + 2.4, Math.PI / 2); P.step(0.5); game.wanted.level = 0; P.car.fuel = 5; game.inventory.cash = 200;
                game.input.keys.e = true; P.step(1); r.fuel = P.car.fuel; game.input.keys.e = false;
                P.step(100, () => GasStation.people.filter((q) => q.pump).length >= 4); r.back = GasStation.people.filter((q) => q.pump).length;
                // longe: tudo desmontado
                P.car.teleport(P.st.x, P.st.z + 260, 0); P.step(3); r.away = GasStation.st === P.st ? GasStation.people.length : 0; r.keep = game.vehicleManager.vehicles.filter((q) => q._posto).length;
                return r;
            });
            c.ok(shot.staff === 0 && shot.noz === 0, `tiro: os frentistas fogem e largam os bicos (${JSON.stringify(shot)})`);
            c.ok(shot.fuel > 8, `sem frentista, segurar E abastece (${shot.fuel})`);
            c.ok(shot.back >= 4, `eles voltam depois (${shot.back})`);
            c.ok(shot.away === 0, `longe, ninguém sobra (${shot.away})`);
            c.noErrors(errors, 'posto');
        } finally { await close(); }
    },
};
