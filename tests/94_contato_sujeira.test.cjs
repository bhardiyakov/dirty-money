// CONTATO E SUJEIRA (world/ContactShadows · world/WallGrime):
//   • a sombra de contato sai sob o jogador e sob o carro perto, e fica mais forte sem sol;
//   • a sujeira das paredes é montada só na periferia (umidade, escorrido, pichação) e liga só perto da câmera.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'contato_sujeira',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=medium' });      // (o Baixo — padrão dos testes — fica sem a sujeira das paredes)
        page.setDefaultTimeout(0);
        const r = await page.evaluate(async () => {
            Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; Weather.cur.set('clear', true, true);
            const wait = (ms) => new Promise((q) => setTimeout(q, ms));
            for (let i = 0; i < 40 && !WallGrime.built; i++) await wait(250);
            const P = game.player.position, out = {};
            // um carro estacionado ao lado do jogador
            const car = game.vehicleManager.vehicles.find((v) => !v.isBoat && v.mode === 'parked') || game.vehicleManager.vehicles.find((v) => !v.isBoat);
            car.teleport(P.x + 3, P.z, 0); if (car.mode !== undefined) car.mode = 'parked';
            const k = () => { const C = ContactShadows, ks = []; for (let i = 0; i < C.n; i++) ks.push(C.col[i * 16]); return ks; };
            // (CI lento: um quadro pode levar mais de 0,6 s — espera o quadro que já usou a hora nova: a força de base muda)
            const settle = async (h) => { game.dayNight.hour = h; game.dayNight.apply(); const b0 = ContactShadows._base; for (let i = 0; i < 60; i++) { await wait(250); if (ContactShadows._base !== b0 && i >= 2) break; } await wait(500); };
            await settle(13);
            out.day = { n: ContactShadows.n, k: Math.max(...k()) };
            const near = (x, z) => { const C = ContactShadows; for (let i = 0; i < C.n; i++) { const o = i * 12, cx = (C.pos[o] + C.pos[o + 9]) / 2, cz = (C.pos[o + 2] + C.pos[o + 11]) / 2; if (Math.hypot(cx - x, cz - z) < 0.3) return true; } return false; };
            out.player = near(P.x, P.z); out.car = near(car.position.x, car.position.z);
            await settle(23);
            out.night = { n: ContactShadows.n, k: Math.max(...k()) };
            // sujeira: só nas paredes da periferia; liga perto da câmera
            const ms = WallGrime.meshes;
            out.grime = { faces: WallGrime.stats.faces, meshes: ms.length };
            let bad = 0, tot = 0;
            for (const m of ms) { const pos = m.getVerticesData(BABYLON.VertexBuffer.PositionKind); for (let i = 0; i < pos.length; i += 12 * 25) { tot++; if (!Temper.periphery(game, pos[i] + (pos[i] > 0 ? -0.5 : 0.5), pos[i + 2]) && !Temper.periphery(game, pos[i], pos[i + 2])) bad++; } }
            out.grime.outside = bad / Math.max(1, tot);
            const fl = FavelaPlan.lots[0];
            game.player.teleport(new BABYLON.Vector3((fl.x0 + fl.x1) / 2, 0, fl.z0 - 3)); game.camera.snapTo(game.player.position);
            WallGrime._chk = 0; await wait(800);
            out.grime.onNear = ms.filter((m) => m.isEnabled()).length;
            game.player.teleport(new BABYLON.Vector3(car.position.x, 0, car.position.z));
            return out;
        });
        c.ok(r.player && r.car, `a sombra de contato sai sob o jogador e sob o carro (${r.day.n} manchas)`);
        c.ok(r.night.k > r.day.k * 1.4, `mais forte sem sol (dia ${r.day.k.toFixed(2)} → noite ${r.night.k.toFixed(2)})`);
        c.ok(r.grime.faces > 1000 && r.grime.meshes > 5, `sujeira nas paredes da periferia: ${r.grime.faces} paredes em ${r.grime.meshes} pedaços`);
        c.ok(r.grime.outside < 0.1, `quase tudo na periferia (${(r.grime.outside * 100).toFixed(1)}% fora, pela borda dos bairros)`);
        c.ok(r.grime.onNear >= 1 && r.grime.onNear < r.grime.meshes / 2, `liga só perto da câmera (${r.grime.onNear} de ${r.grime.meshes} pedaços)`);
        c.ok(!errors.length, `sem erros (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
