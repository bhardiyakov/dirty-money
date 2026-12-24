// DINÂMICA DO CARRO (vehicle/CarDynamics.js, Vehicle, Game._frontalCrash/_startDeath, CarDamage):
//   • ARQUÉTIPO: van/SUV com centro de massa alto capotam com menos força e perdem mais direção em alta que um esportivo;
//   • EMBALO: soltando o acelerador o carro do jogador perde velocidade pelo freio-motor + rolamento + ar (não mais 8 m/s² fixos);
//   • PULAR DO CARRO andando: a velocidade e o giro ficam — o carro embala até parar (antes freava a 16 m/s² na hora);
//   • BATIDA FRONTAL: raspada/encostão não fazem nada; frontal forte machuca proporcional e trinca o vidro; fortíssima mata e o corpo
//     FICA no banco; forte e sobrevivendo acima de windshieldDv, voa pelo para-brisa; de lado não conta como frontal;
//   • MORTE AO VOLANTE (bala, fogo, explosão): o corpo fica no carro;
//   • CAPOTADO: OPERATIONAL → INVERTED_LEAKING (poça) → ON_FIRE → TOTAL_LOSS (não deixa entrar);
//   • NO AR: crista rápida tira as rodas do chão (0 rodas), o acelerador gira o carro no ar, pousa; pousar de cabeça para baixo capota.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'dinamica_carro',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Interiors.autoEnter = () => {};
            Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            if (game.autoQuality) game.autoQuality.off = true;
            game.player.teleport(new BABYLON.Vector3(-300, 0, 60)); game.camera.snapTo(game.player.position);      // (flat, and 90 m free to each side: the jumps need it)
        });
        await gameWait(page, 2, 120000);
        // um sedã novo no lugar, apontando para +x, com o jogador ao volante
        await page.evaluate(() => {
            const T = game.traffic, P = game.player.position;
            window.__clear = () => { for (const v of game.vehicleManager.vehicles.slice()) if (Math.hypot(v.position.x - P.x, v.position.z - P.z) < 100 && !v.controlled) v.teleport(v.position.x + 400, v.position.z + 400, 0); };
            __clear();
            window.__mk = (model, dx = 0) => {
                const car = new TrafficCar(T.scene, T.physics, new BABYLON.Vector3(P.x + dx, 0, P.z), 93000 + Math.floor(Math.random() * 999), T.carLib.sheet(model), 0, Math.PI / 2, T);
                game.vehicleManager.vehicles.push(car); car.teleport(P.x + dx, P.z, Math.PI / 2); car.park();
                return car;
            };
            window.__drive = (car) => { car.setControlled(true); car.parkBrake = false; car.engineDead = false; car.hotwire = 0; game.activeCar = car; game.mode = 'car'; game.player.setVisible(false); };
            window.__speed = (car, v) => car.phys.setLinearVelocity(new BABYLON.Vector3(v, 0, 0));
            // espera `sec` s de tempo de JOGO (window.__gt: lib.gameWait), no máximo `wall` ms de parede
            window.__noRag = async () => { for (let i = 0; i < 60 && game.player.rag; i++) await __gw(0.25); };
            window.__gw = (sec, wall = 120000) => new Promise((res) => { const t0 = window.__gt, w0 = performance.now(); const iv = setInterval(() => { if (window.__gt - t0 >= sec || performance.now() - w0 > wall) { clearInterval(iv); res(window.__gt - t0); } }, 20); });
        });
        await gameWait(page, 0.1, 60000);
        const wait = (ms) => page.waitForTimeout(ms);

        // ------------------------------------------------------------------ arquétipos
        const A = await page.evaluate(() => {
            const S = CarSheet.MODELS, a = (id) => { const s = S[id]; return { ...CarDynamics.arch(s), mass: s.mass }; };
            const k = (id) => CarDynamics.rollK({ arch: CarDynamics.arch(S[id]) });
            const cd = (id, v) => CarDynamics.coastDrag({ arch: CarDynamics.arch(S[id]), spec: S[id] }, v);
            return { van: a('van_furgao'), sp: a('esportivo'), rkVan: k('van_furgao'), rkSp: k('esportivo'), rkSed: k('sedan_medio'), cdSed25: cd('sedan_medio', 25), cdSed5: cd('sedan_medio', 5), cdVan25: cd('van_furgao', 25) };
        });
        c.ok(A.rkVan < A.rkSed && A.rkSed < A.rkSp, `centro de massa: a van capota com menos força (× ${A.rkVan.toFixed(2)}), o sedã × ${A.rkSed.toFixed(2)}, o esportivo precisa de mais (× ${A.rkSp.toFixed(2)})`);
        c.ok(A.van.usK > A.sp.usK && A.van.mass > A.sp.mass, `a van perde mais direção em alta (subesterço ${A.van.usK} contra ${A.sp.usK}) e pesa mais (${A.van.mass} kg)`);
        c.ok(A.cdSed25 > 2.5 && A.cdSed25 < 6 && A.cdSed5 < A.cdSed25 && A.cdVan25 > A.cdSed25 - 0.5, `embalo do sedã: ${A.cdSed25.toFixed(2)} m/s² a 90 km/h, ${A.cdSed5.toFixed(2)} a 18 km/h (antes 8 fixos)`);

        // ------------------------------------------------------------------ embalo dirigindo e pular do carro
        // (passo a passo, sem o Havok no meio: o Chromium por software tem quadros longos e o atrito do chassi por passo distorce a medida)
        const co = await page.evaluate(() => {
            const car = __mk('sedan_medio'); __drive(car); __speed(car, 20); car._cmd = null;
            const v0 = car.speed;
            for (let i = 0; i < 20; i++) car.drive(0, 0, 0.05);
            window.__c1 = car;
            return { v0, dec: v0 - car.speed };
        });
        c.ok(co.dec > 1 && co.dec < 7, `soltou o acelerador a ${(co.v0 * 3.6).toFixed(0)} km/h: perde ${co.dec.toFixed(2)} m/s² — o peso segue embalado`);
        const bail = await page.evaluate(async () => {
            const car = __c1; __speed(car, 18); car._cmd = null; car._yaw = 0.4;
            const v0 = car.speed;
            game._bail(car, v0);
            const r = { coast: !!car._coast, mode: game.mode, yaw0: car._coastYaw };
            for (let i = 0; i < 20; i++) car._coastTick(0.05);                 // 1 s de embalo, passo a passo
            r.v0 = v0; r.v1 = car.speed; r.yaw1 = car._coastYaw;
            const t0 = window.__gt, w0 = performance.now(); while (car._coast && window.__gt - t0 < 40 && performance.now() - w0 < 240000) await __gw(0.5);
            r.stopped = !car._coast && car.speed < 0.6;
            game.player.hp = game.player.maxHp;
            return r;
        });
        c.ok(bail.coast && bail.mode === 'player', 'pulou do carro andando: o jogador sai e o carro fica embalando');
        c.ok(bail.v1 > bail.v0 - 2.5 && bail.v1 < bail.v0 - 0.3, `um segundo depois o carro ainda vai a ${(bail.v1 * 3.6).toFixed(0)} km/h (saiu a ${(bail.v0 * 3.6).toFixed(0)}) — antes freava a 16 m/s²`);
        c.ok(bail.yaw0 > 0.3 && bail.yaw1 > 0.02 && bail.yaw1 < bail.yaw0, `o giro que ele tinha continua e some aos poucos (${bail.yaw0.toFixed(2)} → ${bail.yaw1.toFixed(2)} rad/s)`);
        c.ok(bail.stopped, 'e para sozinho, aos poucos');
        await gameWait(page, 2, 120000);

        // ------------------------------------------------------------------ batida frontal
        const fr = await page.evaluate(async () => {
            const P = game.player, out = {};
            const hit = async (dv, side = false) => {
                await __noRag();
                const car = __mk('sedan_medio', 12); __drive(car); P.invulnerable = false; P.hp = P.maxHp;
                const f = car.fwdToRef(new BABYLON.Vector3()), dvx = side ? -f.z * dv : -f.x * dv, dvz = side ? f.x * dv : -f.z * dv;
                game._onCarImpact(car, dv, 0, dvx, dvz);
                await __gw(0.2);
                const res = { hp: P.hp, mode: game.mode, inCar: game.activeCar === car, glass: !!(car.glass && car.glass[0]) || !!(car.visual && car.visual.glassBits & 1), rag: !!P.rag, vis: P.actor.mesh.isEnabled() };
                if (game.mode === 'car') { car.setControlled(false); game.activeCar = null; game.mode = 'player'; P.setVisible(true); }
                P.hp = P.maxHp; P.invulnerable = true;
                return res;
            };
            out.minor = await hit(6);
            out.side = await hit(14, true);
            out.mid = await hit(13);
            out.eject = await hit(17);
            await __gw(2.5);
            return out;
        });
        c.ok(fr.minor.hp === 100 && fr.minor.inCar, 'encostão de frente (22 km/h): nada no motorista');
        c.ok(fr.side.hp > 70 && fr.side.inCar && !fr.side.rag, `pancada de lado a 50 km/h: não é frontal — sem para-brisa (vida ${fr.side.hp.toFixed(0)})`);
        c.ok(fr.mid.inCar && fr.mid.hp < 95 && fr.mid.hp > 60, `frontal a 47 km/h: vai contra o para-brisa e fica no banco (vida ${fr.mid.hp.toFixed(0)})`);
        c.ok(!fr.eject.inCar && fr.eject.mode === 'player' && fr.eject.rag && fr.eject.hp < 70, `frontal a 61 km/h, sobrevivendo: voa pelo para-brisa (vida ${fr.eject.hp.toFixed(0)})`);

        // fortíssima: morre e o corpo fica no banco (não cai no chão)
        const dead = await page.evaluate(async () => {
            await __noRag();
            const P = game.player, car = __mk('sedan_medio', -12); __drive(car); P.invulnerable = false; P.hp = P.maxHp;
            const f = car.fwdToRef(new BABYLON.Vector3());
            game._onCarImpact(car, 25, 0, -f.x * 25, -f.z * 25);
            await __gw(0.8);
            return { death: !!game.death, mode: game.mode, inCar: game.activeCar === car, vis: P.actor.mesh.isEnabled(), rag: !!P.rag, hp: P.hp };
        });
        c.ok(dead.death && dead.hp <= 0, 'frontal a 90 km/h: o motorista morre');
        c.ok(dead.inCar && dead.mode === 'car' && !dead.vis && !dead.rag, 'morto, o corpo fica no banco — não sai do carro nem cai no chão');
        // (a tela de morte → hospital)
        await page.waitForFunction(() => game.death && game.death.phase === 'screen', null, { timeout: 30000 }).catch(() => {});
        await page.evaluate(() => { game.death = null; game.endScreen.hide(); game._wasted(0, 1); game.player.invulnerable = true; });
        await gameWait(page, 2, 120000);
        // bala ao volante: o mesmo
        const shot = await page.evaluate(async () => {
            await __noRag();
            const P = game.player, car = __mk('sedan_medio');
            P.teleport(new BABYLON.Vector3(car.position.x, 0, car.position.z - 4));
            __drive(car); P.invulnerable = false; P.hp = 5;
            P.takeDamage(40);
            await __gw(0.6);
            return { death: !!game.death, inCar: game.activeCar === car && game.mode === 'car', vis: P.actor.mesh.isEnabled() };
        });
        c.ok(shot.death && shot.inCar && !shot.vis, 'baleado ao volante: morre sentado (fica no carro)');
        await page.waitForFunction(() => game.death && game.death.phase === 'screen', null, { timeout: 30000 }).catch(() => {});
        await page.evaluate(() => { game.death = null; game.endScreen.hide(); game._wasted(0, 1); game.player.invulnerable = true; });
        await gameWait(page, 2, 120000);

        // ------------------------------------------------------------------ capotado: vaza, pega fogo, perda total
        const hz = await page.evaluate(async () => {
            const P = game.player, car = __mk('sedan_medio', 20), S = CarDynamics.STATE, seen = [];
            P.teleport(new BABYLON.Vector3(car.position.x - 25, 0, car.position.z));
            car.capsized = true; car.engineDead = true; if (car.visual && 'tRoll' in car.visual) car.visual.tRoll = Math.PI;
            const t0 = window.__gt, w0 = performance.now();
            let puddle = 0;
            while (window.__gt - t0 < 25 && performance.now() - w0 < 400000) {
                const s = car.hz && car.hz.s;
                if (s && seen[seen.length - 1] !== s) seen.push(s);
                if (car.hz && car.hz.puddle) puddle = Math.max(puddle, car.hz.r);
                if (s === S.LOSS) break;
                await __gw(0.1);
            }
            return { seen, puddle, destroyed: car.destroyed, wrecked: car.wrecked, dot: CarDynamics.upDot(car) };
        });
        c.note(`estados: ${hz.seen.join(' → ')}`);
        c.ok(hz.seen.join(',') === 'OPERATIONAL,INVERTED_LEAKING,ON_FIRE,TOTAL_LOSS', 'capotado: OPERATIONAL → INVERTED_LEAKING → ON_FIRE → TOTAL_LOSS');
        c.ok(hz.puddle > 0.8, `vazando, a poça cresce no chão (${hz.puddle.toFixed(2)} m)`);
        c.ok(hz.wrecked && hz.destroyed, 'perda total: carcaça (não dá para entrar)');
        const hz2 = await page.evaluate(async () => {
            const car = __mk('sedan_medio', 30);
            car.capsized = true; if (car.visual && 'tRoll' in car.visual) car.visual.tRoll = Math.PI;
            await __gw(0.9);
            car.capsized = false; if (car.visual) car.visual.tRoll = 0;
            await __gw(3);
            return { s: car.hz && car.hz.s, burning: car.burning > 0 };
        });
        c.ok(hz2.s === 'OPERATIONAL' && !hz2.burning, 'virado por menos que a carência e desvirado: nada acontece');

        // ------------------------------------------------------------------ no ar (uma crista de mentira no relevo)
        // (the death above took the player to the hospital, among buildings: back to the open land)
        await page.evaluate(() => { game.player.teleport(new BABYLON.Vector3(-300, 0, 60)); game.camera.snapTo(game.player.position); });
        await gameWait(page, 1, 120000);
        await page.evaluate(() => __clear());
        const air = await page.evaluate(async () => {
            const P = game.player, car = __mk('sedan_medio', -30), x0 = car.position.x + 4;
            const at0 = Relief.at, on0 = Object.getOwnPropertyDescriptor(Relief, 'on');
            const ramp = (x) => (x < x0 ? 0 : x < x0 + 12 ? (x - x0) * 0.3 : 0);         // rampa de 12 m a 30%, depois o chão cai 3,6 m
            Relief.at = (x, z) => ramp(x);
            Object.defineProperty(Relief, 'on', { get: () => true, configurable: true });
            __drive(car); P.invulnerable = true; __speed(car, 20);
            const r = { took: false, minWheels: 4, pitchW: null, landed: false };
            let p0 = null;
            const t0 = window.__gt, w0 = performance.now();
            while (window.__gt - t0 < 4 && performance.now() - w0 < 200000) {
                const A = car.air;
                if (A && A.on) {
                    r.took = true; r.minWheels = Math.min(r.minWheels, A.wheels);
                    if (p0 === null) { p0 = A.pr; game.input.keys['w'] = true; }
                    else if (r.pitchW === null) r.pitchW = A.pr - p0;
                } else if (r.took) { r.landed = true; break; }
                await __gw(0.02);
            }
            game.input.keys['w'] = false;
            r.capsizedAfter = !!car.capsized; r.maxLift = 0;
            car.setControlled(false); car.teleport(car.position.x + 300, car.position.z + 300, 0);      // (fora do caminho do segundo salto)
            // de cabeça para baixo no ar: capota ao pousar
            const car2 = __mk('sedan_medio', -60), x1 = car2.position.x + 4;
            Relief.at = (x, z) => (x < x1 ? 0 : x < x1 + 12 ? (x - x1) * 0.3 : 0);
            __drive(car2); __speed(car2, 20);
            const t1 = window.__gt, w1 = performance.now();
            let flipped = false;      // (sem acelerador: no ar ele giraria o nariz e o carro desviraria de novo)
            while (window.__gt - t1 < 4 && performance.now() - w1 < 200000) {
                if (car2.air && car2.air.on && !flipped) { car2.air.roll = Math.PI; flipped = true; }
                if (flipped && !(car2.air && car2.air.on)) break;
                await __gw(0.02);
            }
            game.input.keys['w'] = false;
            r.upside = !!car2.capsized;
            Relief.at = at0; Object.defineProperty(Relief, 'on', on0);
            car2.setControlled(false); game.activeCar = null; game.mode = 'player'; P.setVisible(true);
            return r;
        });
        c.ok(air.took && air.minWheels === 0, 'crista rápida: as rodas saem do chão (0 rodas encostadas)');
        c.ok(air.pitchW !== null && air.pitchW > 0, `no ar, o acelerador gira o nariz para baixo (${air.pitchW && air.pitchW.toFixed(2)} rad/s)`);
        c.ok(air.landed && !air.capsizedAfter, 'pousa de rodas no chão');
        c.ok(air.upside, 'de cabeça para baixo no ar: pousa capotado');

        c.eq(errors.length, 0, `sem erros no console (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
