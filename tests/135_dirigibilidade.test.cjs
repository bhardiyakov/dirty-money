// Dirigibilidade do carro do jogador (vehicle/CarDynamics.handle + vehicle/Gearbox): dois eixos com carga e aderência próprias, câmbio que
// empurra (0–100 da ficha), frente que mergulha na freada, traseira que só sai quando o jogador provoca — e volta quando ele alivia. E o
// FREIO DE MÃO, um controle só: parado, um toque puxa e outro solta; andando, segurar trava a traseira.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'dirigibilidade',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        const r = await page.evaluate(() => {
            Tutorial.skip(); Weather.cur.set('clear', true, true);
            game.gameEngine.engine.stopRenderLoop();
            const out = {}, dt = 1 / 60;
            // --- a física pura, sem mapa: o carro de cada modelo num chão infinito
            const mk = (id) => { const spec = Object.assign({ id }, CarSheet.MODELS[id]); return { spec, arch: CarDynamics.arch(spec), halfLen: 2.8, slide: 0, u: 0, v: 0, h: 0, z: 0, yr: 0 }; };
            const step = (k, th, st, hb = false) => {
                k._hb = hb; k.braking = th < 0 && k.u > 0.5; th = CarDynamics.pedal(k, th, k.braking, dt);
                const H = { fwd: k.u, lat: k.v, yaw: 0, eng: 0, brk: 0 }, e = Gearbox.drive(k, k.braking ? 0 : th, k.u, k.spec.maxSpeed, dt);
                if (k.braking) H.brk = -th * CarDynamics.brakeA(k); else H.eng = e * (hb ? Config.vehicle.hbThrottle : 1);
                CarDynamics.handle(k, H, st, dt, 1);
                const p = H.yaw * dt, f = H.fwd, l = H.lat;
                k.u = f * Math.cos(p) + l * Math.sin(p); k.v = -f * Math.sin(p) + l * Math.cos(p); k.z += Math.cos(k.h) * f * dt; k.h += p; k.yr = H.yaw;
                k.beta = Math.abs(Math.atan2(k.v, Math.max(0.5, k.u)));
            };
            const run = (k, s, th, st, hb) => { let m = 0; for (let i = 0; i < s * 60; i++) { step(k, th, st, hb); m = Math.max(m, k.beta); } return m; };
            out.models = {};
            for (const id of ['hatch_moderno', 'sedan_medio', 'esportivo', 'suv_grande', 'onibus']) {
                const o = out.models[id] = {};
                let k = mk(id), t = 0; const v1 = Math.min(27.78, k.spec.maxSpeed * 0.9);
                while (k.u < v1 && t < 40) { step(k, 1, 0); t += dt; }
                o.t = t / (k.spec.t100 * v1 / 27.78); o.gears = k.box.g;
                k = mk(id); k.u = 15; o.full = run(k, 2, 1, 1); o.g = k.yr * k.u / 9.81;                    // pé embaixo e volante todo
                k = mk(id); k.u = 22; step(k, 1, 0); const a0 = k._ax; for (let i = 0; i < 30; i++) step(k, -1, 0); o.dive = k._ax - a0;
            }
            let k = mk('esportivo'); k.u = 20; run(k, 0.9, 0, 1, true); out.hbBeta = k.beta; run(k, 2, 0.3, 0); out.back = k.beta;
            k = mk('esportivo'); k.u = 18; run(k, 0.75, 1, 1, true); let on = 0; for (let i = 0; i < 90; i++) { step(k, 1, 1); if (k.beta > 0.2) on++; } out.drift = on / 90;
            // --- o freio de mão no jogo, pelas teclas
            const car = game.vehicleManager.vehicles.find((v) => !v.isBike && !v.spec.boat && !v.isChopper && !v.controlled && !v.destroyed && !v.spec.armored);
            const S = Speedway.at(20);
            game.player.teleport(new BABYLON.Vector3(S.x, 0, S.z)); car.teleport(S.x, S.z, Math.atan2(S.tx, S.tz)); car.mode = 'parked'; car.route = null;
            car.parkBrake = true; game.player.setVisible(false); car.setControlled(true); game.activeCar = car; game.mode = 'car';
            car.hp = car.maxHp; car.fuel = car.tank; car.engineDead = false; car.hotwire = 0;
            const go = (s, keys = []) => { const K = game.input; for (const q of ['w', ' ']) K.setVirtual(q, keys.includes(q)); for (let i = 0; i < s * 60; i++) { game._update(dt); game.scene.getPhysicsEngine()._step(dt); Vehicle.physFrame++; } };
            const snap = () => ({ pb: car.parkBrake, v: car.speed, hud: game._gearText(car) });
            go(2.5); go(1, ['w']); out.locked = snap();
            go(0.2, [' ']); go(0.1); out.lifted = snap();
            go(2.5, ['w']); out.moving = snap();
            go(0.5, [' ']); out.held = Object.assign(snap(), { hb: car.handbrake }); go(0.1); out.free = snap();
            for (let i = 0; i < 20 && car.speed > 0.2; i++) go(0.5, []);
            go(0.2, [' ']); go(0.1); out.pulled = snap(); go(1, ['w']); out.pulledGo = snap();
            // no celular: o botão da tela é este mesmo, e o de ESTACIONAMENTO saiu do menu
            const T = game.touch || game.touchControls || Object.create(TouchControls.prototype, { g: { value: game }, input: { value: game.input } });
            const lab = () => T._slotsFor('car').find((s) => s && s.key === ' ').label;
            out.touch = [lab()]; car.parkBrake = false; out.touch.push(lab()); out.more = TouchControls.MORE.some((m) => m[0] === 'ESTACIONAMENTO');
            return out;
        });
        for (const [id, m] of Object.entries(r.models)) {
            c.ok(m.t > 0.9 && m.t < 1.2, `${id}: arrancada pelas marchas bate com a ficha (× ${m.t.toFixed(2)}, chegou na ${m.gears}ª)`);
            c.ok(m.full < 0.25 && m.g > 0.4 && m.g < 1.7, `${id}: pé embaixo e volante todo não roda (deriva ${(m.full * 57.3).toFixed(0)}°, ${m.g.toFixed(2)} g)`);
            c.ok(m.dive < -4, `${id}: freando, o peso vai para a frente (${m.dive.toFixed(1)} m/s²)`);
        }
        c.ok(r.hbBeta > 0.3 && r.back < 0.08, `freio de mão + volante solta a traseira (${(r.hbBeta * 57.3).toFixed(0)}°) e, aliviando, ela volta (${(r.back * 57.3).toFixed(0)}°)`);
        c.ok(r.drift > 0.6, `tração traseira: acelerando com o volante para dentro, o drift se mantém (${Math.round(r.drift * 100)}% do tempo)`);
        c.ok(r.locked.pb && r.locked.v < 0.2 && r.locked.hud.includes('P'), `puxado: acelerar não anda (${JSON.stringify(r.locked)})`);
        c.ok(!r.lifted.pb && r.moving.v > 2, `um toque solta e o carro anda (${JSON.stringify(r.moving)})`);
        c.ok(!r.held.pb && r.held.hb && r.held.v < r.moving.v && !r.free.pb, `andando, segurar trava a traseira e largar solta (${JSON.stringify(r.held)})`);
        c.ok(r.pulled.pb && r.pulledGo.pb && r.pulledGo.v < 0.3, `parado, um toque puxa e o carro fica (${JSON.stringify(r.pulledGo)})`);
        c.ok(r.touch[0] === 'SOLTAR FREIO' && r.touch[1] === 'FREIO DE MÃO' && !r.more, `celular: um botão só (${r.touch.join(' / ')})`);
        c.ok(errors.length === 0, `sem erros no console (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
