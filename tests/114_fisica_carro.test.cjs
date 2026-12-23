// FÍSICA DO CARRO, parte 2 (CarArt3D weigh/jolt/setOccupants, Vehicle parkBrake/shove/takeDamage, Combat._tireShot, Game._carFocus):
//   • PESO: quem senta afunda a carroceria daquele lado (motorista: esquerda) e ela assenta balançando um pouco mais baixa;
//   • EMPURRAR: com o freio de estacionamento puxado o carro não sai do lugar; solto (Q dentro do carro), andando contra a traseira
//     o jogador o empurra devagar — e sair do carro deixa o freio como o jogador escolheu;
//   • VIDA: bala amassa e faz fumaça mas, sozinha, não leva o carro abaixo do piso (não explode); batida feia, sim;
//   • PNEU: bala na roda estoura o pneu — o canto cai com um tranco;
//   • FOCO: o carro ao alcance do roubo mostra quem vai dentro nítido (bit de foco), os outros não.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'fisica_carro',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; game.player.invulnerable = true;
            Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            if (game.autoQuality) game.autoQuality.off = true;
            game.player.teleport(new BABYLON.Vector3(-145.35, 0, -634.18)); game.camera.snapTo(game.player.position);
        });
        await gameWait(page, 2, 120000);
        // um carro estacionado, vazio, logo à frente do jogador (na direção da câmera), de costas para ele
        await page.evaluate(() => {
            const T = game.traffic, P = game.player.position, cam = game.scene.activeCamera, f = cam.getDirection(BABYLON.Axis.Z), l = Math.hypot(f.x, f.z);
            const fx = f.x / l, fz = f.z / l;
            for (const v of game.vehicleManager.vehicles.slice()) if (Math.hypot(v.position.x - P.x, v.position.z - P.z) < 30 && !v.controlled) v.teleport(v.position.x + 400, v.position.z + 400, 0);
            const car = new TrafficCar(T.scene, T.physics, new BABYLON.Vector3(P.x + fx * 6, 0, P.z + fz * 6), 92000, T.carLib.sheet('sedan_medio'), 0, Math.atan2(fx, fz), T);
            game.vehicleManager.vehicles.push(car); car.teleport(P.x + fx * 6, P.z + fz * 6, Math.atan2(fx, fz)); car.park();
            window._t = { car, fx, fz };
        });
        await gameWait(page, 1, 120000);
        const sample = (fn, secs) => page.evaluate(([fn, secs]) => new Promise((res) => {
            const f = new Function('v', 'return ' + fn), out = [], t0 = performance.now();
            const iv = setInterval(() => { out.push(f(window._t.car.visual)); if (performance.now() - t0 > secs * 1000) { clearInterval(iv); res(out); } }, 30);
        }), [fn, secs]);

        // 1) peso: o motorista senta — a carroceria afunda (e pende para a esquerda) e assenta mais baixa
        const h0 = await page.evaluate(() => { const v = window._t.car.visual; return { h: v.heave, r: v.roll }; });
        await page.evaluate(() => { const v = window._t.car.visual; v.weigh(-1, 1); v.setOccupants(true, false); });
        const S = await sample('[v.heave, v.roll]', 1.6);
        const minH = Math.min(...S.map((s) => s[0])), maxR = Math.max(...S.map((s) => s[1])), end = S[S.length - 1];
        c.ok(minH < h0.h - 0.015 && maxR > h0.r + 0.01, `sentou: a carroceria afunda ${((h0.h - minH) * 100).toFixed(1)} cm e pende para o lado do motorista (${maxR.toFixed(3)} rad)`);
        c.ok(Math.abs(end[0] - (-0.012)) < 0.006 && end[1] > 0.002, `e assenta no peso novo, um tico mais baixa (${(end[0] * 100).toFixed(1)} cm, rolagem ${end[1].toFixed(3)})`);
        await page.evaluate(() => window._t.car.visual.setOccupants(false, false));

        // 2) empurrar: freio puxado (estacionado) — andando contra a traseira, nada; solto — ele anda
        const walk = async (secs) => {
            await page.evaluate(() => { const { car, fx, fz } = window._t, p = car.position, b = car.halfLen + 0.55; game.player.teleport(new BABYLON.Vector3(p.x - fx * b, 0, p.z - fz * b)); });
            const p0 = await page.evaluate(() => ({ x: window._t.car.position.x, z: window._t.car.position.z }));
            await page.keyboard.down('w'); await gameWait(page, secs, 120000); await page.keyboard.up('w');
            return page.evaluate((p0) => { const { car, fx, fz } = window._t; return { d: (car.position.x - p0.x) * fx + (car.position.z - p0.z) * fz, v: car.speed, pt: game.player._pushT }; }, p0);
        };
        const W0 = await walk(2);
        c.ok(Math.abs(W0.d) < 0.15, `freio de estacionamento puxado: o carro não sai do lugar (${W0.d.toFixed(2)} m)`);
        // dentro do carro, com o freio puxado: acelerar não tira o carro do lugar (e o freio continua puxado)
        const P0 = await page.evaluate(() => { const { car } = window._t; car.setControlled(true); car.engineDead = false; car.hotwire = 0; game.activeCar = car; game.mode = 'car'; game.player.setVisible(false); return { x: car.position.x, z: car.position.z }; });
        await page.keyboard.down('w'); await gameWait(page, 2, 120000); await page.keyboard.up('w');
        const PB = await page.evaluate((p0) => { const { car } = window._t; return { d: Math.hypot(car.position.x - p0.x, car.position.z - p0.z), pb: car.parkBrake }; }, P0);
        c.ok(PB.d < 0.1 && PB.pb, `freio de mão puxado: acelerando, o carro não anda (${PB.d.toFixed(2)} m) e o freio continua puxado`);
        // o freio de mão (Espaço) solta; saindo, ele fica solto
        const Q = await page.evaluate(async () => {
            const { car } = window._t;
            game.input.setVirtual(' ', true);
            await new Promise((r) => setTimeout(r, 400));
            game.input.setVirtual(' ', false);
            const solto = !car.parkBrake;
            car.setControlled(false); game.activeCar = null; game.mode = 'player'; game.player.setVisible(true);
            return { solto, after: car.parkBrake, pushable: car.pushable };
        });
        c.ok(Q.solto && !Q.after && Q.pushable, `o freio de mão (Espaço) dentro do carro solta o freio e ele fica solto ao sair (empurrável: ${Q.pushable})`);
        const W1 = await walk(3);
        c.ok(W1.d > 0.8, `freio solto: andando contra a traseira, o jogador empurra o carro ${W1.d.toFixed(2)} m para a frente`);
        await gameWait(page, 3, 120000);
        const stop = await page.evaluate(() => window._t.car.speed);
        c.ok(stop < 0.2, `largado, o carro rola e para sozinho (${stop.toFixed(2)} m/s)`);

        // 3) vida: 200 tiros de pistola não explodem o carro (fica no piso, fumaçando); uma batida feia, sim
        const H = await page.evaluate(() => {
            const { car } = window._t, rnd = Math.random; Math.random = () => 0.99;
            let n = 0; const floor = car.maxHp * Config.crash.shotFloor;
            for (let i = 0; i < 200; i++) { car.takeDamage(24 * Config.crash.bulletMul, 'player', 'shot'); if (car.hp > floor + 0.5) n = i + 1; }
            const shot = { hp: car.hp / car.maxHp, burning: car.burning, n };
            Math.random = () => 0; car.takeDamage(24 * Config.crash.bulletMul, 'player', 'shot'); const ignite = car.burning > 0;
            Math.random = rnd; car.burning = 0; car.engineDead = false; car.hp = car.maxHp; car.dent = 0;
            car.takeDamage(car.maxHp * 1.2, 'crash'); const crash = car.burning > 0;
            car.burning = 0; car.engineDead = false; car.hp = car.maxHp; car.dent = 0;
            return { shot, ignite, crash };
        });
        c.ok(H.shot.burning === 0 && H.shot.hp > 0.1 && H.shot.n > 25, `bala sozinha não explode: ${H.shot.n} tiros de pistola até o piso, e lá fica (${(H.shot.hp * 100).toFixed(0)}% de vida, sem fogo)`);
        c.ok(H.ignite && H.crash, `no piso, um tiro no tanque pode pegar fogo (${H.ignite}); batida feia explode como antes (${H.crash})`);

        // 4) pneu: bala baixa na roda traseira direita estoura — o canto cai com um tranco
        const T0 = await page.evaluate(() => {
            const { car } = window._t, w = car.wheelWorld(3), rnd = Math.random; Math.random = () => 0;
            car.visual._vh = 0; car.visual._vr = 0;
            game.combat._tireShot(car, w.x, w.z, 0.4);
            Math.random = rnd;
            return { flat: car.flat ? car.flat[3] : 0, vh: car.visual._vh, vr: car.visual._vr };
        });
        c.ok(T0.flat === 1 && T0.vh < -0.3 && T0.vr < -0.3, `tiro na roda: o pneu estoura e a carroceria dá o tranco para aquele canto (vh ${T0.vh.toFixed(2)}, vr ${T0.vr.toFixed(2)})`);
        const T1 = await page.evaluate(() => { const { car } = window._t, w = car.wheelWorld(0), p = car.position, rnd = Math.random; Math.random = () => 0.5;
            game.combat._tireShot(car, p.x + (w.x - p.x) * 0.1, p.z + (w.z - p.z) * 0.1, 1.2); Math.random = rnd; return car.flat[0]; });
        c.ok(T1 === 0, 'bala no meio da porta (longe das rodas, fora de perseguição) não fura pneu');

        // 5) foco do roubo: com motorista, perto da porta → nítido; longe → não
        await page.evaluate(() => {
            const { car } = window._t, d = game.doors.doorPoint(car, -1);
            car.mode = 'drive'; car.route = null; car.hold = true; car.driver = true; window._d = d;
            game.player.teleport(new BABYLON.Vector3(d.x, 0, d.z));
        });
        await gameWait(page, 0.8, 120000);
        const near = await page.evaluate(() => { const v = window._t.car.visual; const o = { focus: v.focus, x: v.occX }; game.player.teleport(new BABYLON.Vector3(window._d.x + 40, 0, window._d.z + 40)); return o; });
        await gameWait(page, 0.8, 120000);
        const F = await page.evaluate((near) => ({ near, far: window._t.car.visual.focus, shader: CarArt3D.material.getEffect().isReady() }), near);
        c.ok(F.near.focus && (F.near.x & 2097152) && !F.far, `foco do roubo: ao alcance da porta quem vai dentro fica nítido (bits ${F.near.x}); longe, não`);
        c.ok(F.shader, 'o shader dos carros compila com as silhuetas novas');
        c.ok(errors.length === 0, `sem erros de JS (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
