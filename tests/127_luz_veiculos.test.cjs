// LUZ DOS VEÍCULOS (vehicle/CarLights.js, render/LampFlares.js, HeadBeams.js, NightLights.js): sem nenhuma luz da Babylon,
//   • cada lâmpada acesa é um clarão (instância de um lote só) — moto com um farol no meio, carro com dois;
//   • a luz cai na rua pelo campo de luz: farol (marcado no alfa), lanterna/freio vermelhos, seta âmbar, ré, giroflex girando e neon;
//   • farol quebrado não acende; o freio cresce em ~0,1 s; de dia nada disso é desenhado; longe só os clarões;
//   • três lotes, um desenho cada, para qualquer número de carros.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'luz_veiculos',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true;
            Config.time.cycleSeconds = 1e12; game.dayNight.hour = 22; game.dayNight.apply();
            game.player.teleport(new BABYLON.Vector3(-145.35, 0, -634.18)); game.camera.snapTo(game.player.position);
        });
        await gameWait(page, 1, 120000);
        const r = await page.evaluate(async () => {
            game.scene.getEngine().stopRenderLoop();
            const CL = game.carLights, T = game.traffic, P = game.player.position, F = CL.flares, out = {}, f = { x: P.x, z: P.z };
            const mk = (model, dx, dz) => {
                const car = new TrafficCar(T.scene, T.physics, new BABYLON.Vector3(P.x + dx, 0, P.z + dz), 94000, T.carLib.sheet(model), 0, 0, T);
                car.teleport(P.x + dx, P.z + dz, 0); car.mode = 'drive'; car.driver = true; car.hold = true;
                return car;
            };
            const run = (cars, night = 1, n = 40) => { for (let i = 0; i < n; i++) CL.update(1 / 30, night, f, cars); return { n: F.n, src: CL.lightSrc.map((s) => ({ ...s })), beams: CL.beams.n }; };
            const red = (s) => s.k > 0 && s.r > 0.9 && s.g < 0.2, amber = (s) => s.k > 0 && s.g > 0.5 && s.g < 0.6, head = (s) => s.k < 0;
            const car = mk('sedan_medio', 0, 8);
            out.field = NightLights.P.w;
            const a = run([car]); out.base = { n: a.n, head: a.src.filter(head).length, red: a.src.filter(red).length };
            const h = a.src.find(head); out.ahead = h.z - car.position.z;
            // freio: sobe aos poucos e fica mais forte
            const k0 = a.src.find(red).k; car.braking = true;
            const b1 = run([car], 1, 1).src.find(red).k, b2 = run([car]).src.find(red).k; car.braking = false; out.brake = [k0, b1, b2];
            // seta, farol quebrado
            car.signal = 1; let am = 0; for (let i = 0; i < 40; i++) am = Math.max(am, run([car], 1, 1).src.filter(amber).length); car.signal = 0; out.amber = am;
            car.visual.lampBits = 32768; const q = run([car]); out.broken = { n: q.n, k: q.src.find(head).k, k0: h.k };
            car.visual.lampBits = 32768 + 65536; out.dead = run([car]).src.filter(head).length; car.visual.lampBits = 0;
            // giroflex: gira
            car.sirenOn = true; const s1 = run([car], 1, 1).src.filter((s) => s.b > 0.9 && s.k > 1)[0], s2 = run([car], 1, 4).src.filter((s) => s.b > 0.9 && s.k > 1)[0]; car.sirenOn = false;
            out.siren = [s1.fx, s1.fz, s2.fx, s2.fz];
            // de dia: nenhum clarão de farol
            out.day = run([car], 0).src.filter(head).length;
            // longe: só os clarões, nada no chão nem no ar
            const far = mk('sedan_medio', 0, 120), g = run([far]); out.far = { n: g.n, src: g.src.length, beams: g.beams };
            // quarenta carros: os mesmos três lotes
            const m0 = game.scene.meshes.length, many = []; for (let i = 0; i < 40; i++) many.push(car);
            const y = run(many, 1, 2); out.many = { n: y.n, meshes: game.scene.meshes.length - m0, lights: game.scene.lights.length };
            const N = 300, t0 = performance.now(); for (let i = 0; i < N; i++) CL.update(1 / 60, 1, f, many); out.ms = (performance.now() - t0) / N;
            // a parte dos faróis chega ao alfa do campo de luz
            CL.update(1 / 30, 1, f, [car]); game._update(1 / 30); CL.update(1 / 30, 1, f, [car]); NightLights.update(game); game.scene.render();
            const S = NightLights.tex.getSize().width, px = await NightLights.tex.readPixels(), NP = NightLights.P;
            const u = Math.floor(((h.x - NP.x) * NP.z + 0.5) * S), v = Math.floor(((h.z - NP.y) * NP.z + 0.5) * S);
            out.alpha = px[(v * S + u) * 4 + 3];
            out.car = !!CarArt3D.material.getEffect().isReady();
            return out;
        });
        c.note(JSON.stringify(r));
        c.ok(r.field > 0, 'o campo de luz está aceso à noite');
        c.ok(r.base.n === 4 && r.base.head === 1 && r.base.red === 1, `carro: dois faróis e duas lanternas num lote só, um facho e um vermelho na rua (${JSON.stringify(r.base)})`);
        c.ok(r.ahead > 10, `o facho cai à frente do carro (${r.ahead.toFixed(1)} m)`);
        c.ok(r.brake[1] > r.brake[0] && r.brake[1] < r.brake[2] && r.brake[2] > r.brake[0] * 1.6, `o freio acende crescendo (${r.brake.map((x) => x.toFixed(2)).join(' → ')})`);
        c.ok(r.amber === 1, `a seta pinta a rua de âmbar de um lado (${r.amber})`);
        c.ok(r.broken.n === 3 && Math.abs(r.broken.k) < Math.abs(r.broken.k0) && r.dead === 0, 'farol quebrado não acende; sem os dois, nenhum facho');
        c.ok(Math.hypot(r.siren[0] - r.siren[2], r.siren[1] - r.siren[3]) > 0.3, 'o giroflex gira na rua');
        c.ok(r.day === 0, 'de dia, nenhum facho');
        c.ok(r.far.n === 4 && r.far.src === 0 && r.far.beams === 0, `a 120 m: só os clarões (${JSON.stringify(r.far)})`);
        c.ok(r.many.n === 160 && r.many.meshes === 0, `40 carros: nenhum desenho a mais (${r.many.n} clarões)`);
        c.ok(r.ms < 4, `CPU: ${r.ms.toFixed(2)} ms com 40 carros`);
        c.ok(r.alpha > 0.1, `a luz do farol vai marcada no alfa do campo (${r.alpha.toFixed(2)})`);
        c.ok(r.car, 'o shader da lataria compila com o campo de luz');
        c.ok(errors.length === 0, `sem erros de JS (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
