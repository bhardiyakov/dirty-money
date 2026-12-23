// A bomba de gasolina explode (world/GasStation.js): tiro, batida de carro, granada e fogo. Uma leva as outras, quem está perto morre, o
// posto fecha e, com o jogador longe, reabre inteiro. Pancada fraca e tiro de leve não estouram.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'posto_explode',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        try {
            const R = await page.evaluate(() => {
                Tutorial.skip(); Interiors.autoEnter = () => {}; Daily._complete = () => {}; game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 14;
                game.scene.getEngine().stopRenderLoop();
                const G = GasStation, C = Config.gasStation; C.cars = 0;      // (sem visita na frente da mira e da batida)
                const out = {}, V = game.vehicleManager.vehicles;
                const step = (n, f) => { for (let i = 0; i < n * 20; i++) { if (f && f()) return true; game._update(0.05); game.scene._advancePhysicsEngineStep(50); } return f ? !!f() : true; };
                const go = (s, d = 9, dx = -12) => { const p = game.player; if (game.mode === 'car') { game.activeCar.setControlled(false); game.activeCar = null; game.mode = 'player'; p.setVisible(true); } p.teleport(new BABYLON.Vector3(s.x + dx, 0, s.z + s.front * d)); game.camera.snapTo(p.position); step(1); };
                const dead = (s) => s.pumps.filter((p) => p.dead).length, zero = (s) => { const M = G.draws.get(s).near[0]._thinInstanceDataStorage.matrixData; return s.pumps.filter((p, i) => M[i * 16] === 0).length; };
                const crimes = [], co = game.heat.commit; game.heat.commit = function (k, ...a) { crimes.push(k); return co.call(this, k, ...a); };
                const booms = []; const bo = game.carDamage.boomAt; game.carDamage.boomAt = function (x, z, src, bl, f) { booms.push({ src, bl }); return bo.call(this, x, z, src, bl, f); };

                // 1) tiros de verdade na bomba
                const A = CityGrid.stations[1]; go(A); step(12); out.people0 = G.people.filter((q) => q.pump).length;
                const p = A.pumps[0], fire = () => game.combat.fire({ x: p.x, z: p.z + A.front * 2.6, angle: A.front > 0 ? Math.PI : 0, owner: 'player', ref: game.player, dmgMul: 1 }, 'pistol');
                game.player.weapon = 'pistol';
                fire(); step(0.5); out.hp1 = p.hp === undefined ? C.pumpHp : p.hp; out.alive1 = !p.dead;
                let n = 1; while (!p.dead && n < 12) { fire(); n++; step(0.5); }
                out.shots = n; step(3); out.chain = dead(A); out.booms = booms.length; out.src = booms.every((b) => b.src === 'player'); out.big = booms[0] && booms[0].bl;
                step(4); out.gone = zero(A); out.staff = G.people.filter((q) => q.pump && !q.a._taken).length; out.fires = game.carDamage.groundFires.length; out.crime = crimes.includes('explosion');

                // 2) reabre com o jogador longe
                go(CityGrid.stations[4]); game.wanted.level = 0; A.closed = 0.1; step(1); out.back = dead(A); out.zeroBack = zero(A);

                // 3) batida
                const B = CityGrid.stations[4], q = B.pumps[0], car = V.find((v) => !v.visit && !v.isBike && !v.isBoat && !v.wrecked && v.halfLen < 3);
                if (car.wake) car.wake();
                car.setControlled(true); car.parkBrake = false; game.activeCar = car; game.mode = 'car'; game.player.setVisible(false);
                const ram = (v) => { car.teleport(q.x, q.z + B.front * (car.halfLen + 4), B.front > 0 ? Math.PI : 0); step(0.3); car.phys.setLinearVelocity(new BABYLON.Vector3(0, 0, -B.front * v)); car._cmd = null; car._crashCd = 0; step(3.5, () => dead(B) > 0); };
                car.hp = car.maxHp || car.hp; ram(3); out.soft = dead(B);
                ram(16); step(3); out.ram = dead(B); out.carHp = car.hp; out.wrecked = !!car.wrecked;

                // 4) granada perto, em outro posto; e o fogo do molotov
                const D = CityGrid.stations[2]; go(D, 25, 0); step(1); game.carDamage.boomAt(D.pumps[1].x + 3, D.pumps[1].z, 'player', Throwables.BLAST_BL, false); step(3); out.gren = dead(D);
                const E = CityGrid.stations[7]; go(E, 25, 0); step(1); Throwables._ignite(E.pumps[2].x + 0.5, E.pumps[2].z); step(8); out.fire = dead(E);
                out.prompt = (() => { game._fuelPrompt = ''; G.fuelUI(game, { position: { x: E.x, z: E.z } }, E); return game._fuelPrompt; })();
                return out;
            });
            c.note(JSON.stringify(R));
            c.ok(R.alive1 && R.hp1 < 45, `o primeiro tiro de pistola machuca a bomba sem explodir (${R.hp1})`);
            c.ok(R.shots >= 2 && R.shots <= 6, `poucos tiros estouram (${R.shots})`);
            c.ok(R.chain === 4 && R.booms === 4 && R.big > 2, `as 4 bombas vão em cadeia, com força de gasolina (${R.chain} bombas, ${R.booms} explosões, ×${R.big})`);
            c.ok(R.src && R.crime, 'a culpa é do jogador (crime de explosão)');
            c.ok(R.gone === 4 && R.fires > 0, `as bombas somem do desenho e o chão queima (${R.gone}, ${R.fires} focos)`);
            c.ok(R.people0 >= 3 && R.staff === 0, `o posto fica sem ninguém (${R.people0} → ${R.staff})`);
            c.ok(R.back === 0 && R.zeroBack === 0, 'longe do jogador, o posto reabre com as bombas de volta');
            c.ok(R.soft === 0, `encostar devagar não explode (${R.soft})`);
            c.ok(R.ram === 4, `bater forte numa bomba explode tudo (${R.ram})`);
            c.ok(R.gren === 4, `explosão ao lado leva as bombas (${R.gren})`);
            c.ok(R.fire === 4, `fogo na bomba também (${R.fire})`);
            c.ok(/destru/.test(R.prompt), 'o aviso diz que o posto foi destruído');
            c.noErrors(errors, 'posto_explode');
        } finally { await close(); }
    },
};
