// PONTE: O DE CIMA E O DE BAIXO INDEPENDENTES (Vehicle.medium / canTouch, Boat._setLayer): o barco que passa sob a ponte não atropela
// o pedestre nem empurra o carro que estão em cima dela — nem na borda do tabuleiro, onde o nível dele ainda era o do chão — e quem nada
// por baixo não esbarra em quem anda lá em cima.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'ponte_niveis',
    async run(ctx, c) {
        const a = await boot(ctx, { query: 'debug=1' });
        const r = await a.page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true;
            const s = RoadPlan.bridgeSpans()[0], x = (s.w0 + s.w1) / 2, zm = s.zm, dbg = window.dbg;
            game.player.teleport(new BABYLON.Vector3(x - 15, 0, zm)); game.camera.snapTo(game.player.position);
            dbg.step(10, 1 / 30);
            const idle = (n) => { n.setSpeed && n.setSpeed(0); n.fsm && n.fsm.setState({ name: 'IDLE', update() {} }); };
            const n = game.npcManager.npcs.find((q) => q.alive);
            n.position.x = x; n.position.z = zm - 1; idle(n);
            const car = dbg.car(0); car.mode = 'abandoned'; car.setControlled(true); car.teleport(x + 6, zm - 3.3, Math.PI / 2);
            const boats = game.boats.boats.filter((b) => b.spec && b.spec.id !== 'jetski');
            const out = { boats: [] };
            for (const [k, bx] of [[0, x + 0.3], [1, x + 6]]) {
                const boat = boats[k] || boats[0];
                boat.setControlled && boat.setControlled(true); boat.mode = 'abandoned';
                boat.teleport(bx, zm - 30, 0);
                dbg.step(5, 1 / 30);
                const hp0 = n.hp, c0 = { x: car.position.x, z: car.position.z };
                for (let i = 0; i < 170; i++) { boat.phys.setLinearVelocity(new BABYLON.Vector3(0, boat.phys.getLinearVelocity().y, 9)); dbg.step(1, 1 / 30); }
                out.boats.push({ passed: boat.position.z > zm + 10, hp0, hp: n.hp, rag: !!n.rag, carMoved: +Math.hypot(car.position.x - c0.x, car.position.z - c0.z).toFixed(3) });
            }
            const n2 = game.npcManager.npcs.find((q) => q.alive && q !== n);
            n2.position.x = x - 8; n2.position.z = zm + 2; idle(n2);
            const pl = game.player; pl.teleport(new BABYLON.Vector3(x - 8, 0, zm - 25)); dbg.step(5, 1 / 30);
            const p0 = [n2.position.x, n2.position.z]; let under = false;
            for (let i = 0; i < 90; i++) { pl.position.z += 0.5; pl.position.x = x - 8; dbg.step(1, 1 / 30); under = under || pl.underBridge; }
            out.swim = { under, moved: +Math.hypot(n2.position.x - p0[0], n2.position.z - p0[1]).toFixed(3), hit: !!n2.rag };
            return out;
        });
        for (const [i, b] of r.boats.entries()) {
            c.ok(b.passed, `barco ${i + 1} passou por baixo da ponte`);
            c.ok(b.hp === b.hp0 && !b.rag, `barco ${i + 1}: o pedestre em cima não foi atropelado (vida ${b.hp0} → ${b.hp})`);
            c.ok(b.carMoved < 0.05, `barco ${i + 1}: o carro em cima não foi empurrado (${b.carMoved} m)`);
        }
        c.ok(r.swim.under && r.swim.moved < 0.05 && !r.swim.hit, `nadando sob a ponte: não esbarra em quem está em cima — ${JSON.stringify(r.swim)}`);
        await a.close();
    },
};
