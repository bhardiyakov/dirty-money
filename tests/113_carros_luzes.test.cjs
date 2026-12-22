// LÂMPADAS, VIDROS, INTERIOR E PASSAGEIRO dos carros 3D (art/CarArt3D.js, vehicle/CarLights.js, Game._passengerTick):
//   • cada modelo sabe onde ficam as PRÓPRIAS lentes (farol na frente, lanterna atrás, nas alturas e afastamentos do modelo) e o
//     clarão aceso sai da lente (render/LampFlares.js: a placa o vira para a câmera);
//   • a cabine (pelos vidros) dá o lugar da cabeça de quem vai sentado e a caixa escura que aparece com a porta aberta; o forro e
//     os bancos viram o tipo "interior" (escuro e borrado);
//   • as silhuetas: motorista e passageiro vão nos bits da instância (estacionado = ninguém);
//   • o passageiro: sem motorista (roubo), ele desce e foge — saem DOIS; com o jogador ao volante andando, ele espera o carro parar.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'carros_luzes',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; game.player.invulnerable = true;
            Config.time.cycleSeconds = 1e12; game.dayNight.hour = 21; game.dayNight.apply();
            if (game.autoQuality) game.autoQuality.off = true;
        });
        // (num trecho PLANO de avenida, livre: com relevo, o carro posto à mão no y da pista de baixo cairia)
        await page.evaluate(() => { game.player.teleport(new BABYLON.Vector3(-145.35, 0, -634.18)); game.camera.snapTo(game.player.position); });
        await gameWait(page, 2, 120000);

        // 1) as lentes de cada modelo, tiradas da malha
        const A = await page.evaluate(() => {
            const bad = [], ids = Object.keys(CAR3D.models);
            for (const id of ids) {
                const D = CAR3D.models[id], L = CarArt3D.lampsOf(id), hl = D.len / 2, hw = D.wid / 2;
                const ok = L && L.head && L.tail && L.head.z > hl * 0.75 && L.tail.z < -hl * 0.75 && L.head.x > 0.15 && L.head.x < hw && L.tail.x > 0.1 && L.tail.x < hw
                    && L.head.y > 0.3 && L.head.y < D.h * 0.8 && L.tail.y > 0.3 && L.tail.y < D.h * 0.9;
                if (!ok) bad.push(id);
            }
            const H = CarArt3D.lampsOf('hatch_moderno'), S = CarArt3D.lampsOf('sedan_70');
            return { n: ids.length, bad, differ: Math.abs(H.head.z - S.head.z) > 0.2 && Math.abs(H.tail.y - H.head.y) > 0.05 };
        });
        c.ok(A.bad.length === 0, `os ${A.n} modelos têm farol e lanterna nas próprias lentes (${A.bad.slice(0, 4).join(', ') || 'todos ok'})`);
        c.ok(A.differ, 'cada modelo com a sua geometria: pontas diferentes entre modelos, farol e lanterna em alturas diferentes');

        // 2) cabine: a cabeça do motorista dentro do vidro, a caixa escura e o interior na malha
        const B = await page.evaluate(() => {
            const out = [];
            for (const id of ['hatch_moderno', 'sedan_medio', 'suv_grande', 'picape_media']) {
                const C = CarArt3D.cabinOf(id), m = CarArt3D._model(id), col = m.mesh.getVerticesData('color');
                let k13 = 0, k14 = 0;
                for (let i = 3; i < col.length; i += 4) { if (col[i] === 13) k13++; else if (col[i] === 14) k14++; }
                const s = C && C.seat;
                out.push({ id, ok: !!s && s[1] > C.y0 && s[1] < C.y1 && s[2] > C.hi.z0 && s[2] < C.hi.z1 && s[0] > 0.15 && s[0] < C.hi.hw, k13, k14 });
            }
            return out;
        });
        c.ok(B.every((b) => b.ok), `a cabeça de quem senta fica dentro da cabine, entre os vidros (${B.map((b) => b.id + (b.ok ? '' : ' ✗')).join(', ')})`);
        c.ok(B.every((b) => b.k13 > 20 && b.k14 === 20), `interior (forro e bancos) e a caixa escura da porta aberta na malha (${B.map((b) => b.k13 + '/' + b.k14).join(', ')})`);

        // 3) um carro circulando à noite, com motorista e passageiro, de frente para a câmera
        await page.evaluate(() => {
            const T = game.traffic, P = game.player.position, cam = game.scene.activeCamera, f = cam.getDirection(BABYLON.Axis.Z), l = Math.hypot(f.x, f.z);
            const fx = f.x / l, fz = f.z / l, model = 'sedan_medio';
            const car = new TrafficCar(T.scene, T.physics, new BABYLON.Vector3(P.x + fx * 12, 0, P.z + fz * 12), 91000, T.carLib.sheet(model), 0, Math.atan2(-fx, -fz), T);
            game.vehicleManager.vehicles.push(car); car.teleport(P.x + fx * 12, P.z + fz * 12, Math.atan2(-fx, -fz));      // (na altura do chão dali)
            car.mode = 'drive'; car.route = null; car.hold = true; car.driver = true; car.passenger = true;
            const P2 = { x: P.x + fx * 12 + fz * 7, z: P.z + fz * 12 - fx * 7 };
            const park = new TrafficCar(T.scene, T.physics, new BABYLON.Vector3(P2.x, 0, P2.z), 91001, T.carLib.sheet(model), 0, 0, T);
            game.vehicleManager.vehicles.push(park); park.teleport(P2.x, P2.z, 0); park.park();
            window._t = { car, park };
        });
        await gameWait(page, 1.5, 200000);
        const C = await page.evaluate(() => {
            const { car, park } = window._t, CL = game.carLights, v = car.visual, G = v.lampGeom, F = CL.flares, D = F.data;
            // o clarão do farol esquerdo: a instância mais perto da lente do modelo
            const h = v.heading, fx = Math.sin(h), fz = Math.cos(h), gw = v._gw || [0, 0, 0, 0], base = (gw[0] + gw[1]) / 2;
            const lamp = { x: car.position.x - fz * G.x + fx * G.zFm, y: base + G.y, z: car.position.z + fx * G.x + fz * G.zFm };
            let off = 9, tall = 0, along = 0;
            for (let i = 0; i < F.n; i++) {
                const o = i * 16, d = Math.hypot(D[o] - lamp.x, D[o + 1] - lamp.y, D[o + 2] - lamp.z);
                if (d < off) { off = d; tall = D[o + 3]; along = D[o + 4] * fx + D[o + 6] * fz; }
            }
            const lit = car.visual.lamps.head;
            return { real: G.real, off, along, tall, lit, occ: car.visual.occ, occP: park.visual.occ, shader: CarArt3D.material.getEffect().isReady() };
        });
        c.ok(C.real && C.lit > 0.3 && C.off < 0.08 && C.along > 0.98, `o clarão do farol aceso sai da lente do modelo e aponta para a frente do carro (desvio ${C.off.toFixed(3)} m)`);
        c.ok(C.tall > 0.1, `o clarão tem tamanho (${C.tall.toFixed(2)} m)`);
        c.ok(C.occ === 524288 + 1048576 && C.occP === 0, `silhuetas: motorista + passageiro no carro circulando (${C.occ}), ninguém no estacionado (${C.occP})`);
        c.ok(C.shader, 'o shader dos carros compila com o interior, as silhuetas e a luz das lâmpadas');

        // 4) roubo: o motorista é arrancado e o passageiro desce também — dois NPCs saem
        const D0 = await page.evaluate(() => { const { car } = window._t; window._cas0 = game.casualties.length; window._pax0 = game.paxOut || 0; game._yankDriver(car, -1); return game.casualties.length - window._cas0; });
        await gameWait(page, 2.5, 200000);
        const D = await page.evaluate(() => ({ cas: game.casualties.length - window._cas0, pax: (game.paxOut || 0) - window._pax0, still: window._t.car.passenger }));
        c.ok(D0 === 1 && D.pax === 1 && !D.still && D.cas >= 2, `roubo: o motorista e o passageiro saem (${D.cas} pessoas fora do carro, passageiro desceu: ${D.pax})`);

        // 5) o jogador ao volante com o passageiro ainda dentro: andando, ele espera; parado, desce
        const E = await page.evaluate(async () => {
            const { car } = window._t, wait = (s) => new Promise((r) => { const t0 = game.time || 0, iv = setInterval(() => { if ((game.time || 0) - t0 >= s) { clearInterval(iv); r(); } }, 50); });
            car.passenger = true; car._paxT = undefined; car.driver = false; car.controlled = true;
            Object.defineProperty(car, 'speed', { value: 9, configurable: true, writable: true });
            for (let i = 0; i < 60; i++) game._passengerTick(1 / 20);
            const rolling = car.passenger;
            car.speed = 0;
            for (let i = 0; i < 40; i++) game._passengerTick(1 / 20);
            const out = !car.passenger;
            delete car.speed; car.controlled = false;
            return { rolling, out };
        });
        c.ok(E.rolling && E.out, `com o jogador ao volante: andando ele fica (${E.rolling}), na primeira parada ele desce (${E.out})`);

        c.ok(errors.length === 0, `sem erros de JS (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
