// BICHOS EM 3D (art/Animals3D.js + world/StreetDogs.js; referência: a folha de animais — boi, porco, cachorro, cabra, ovelha, galo):
// as espécies viram malhas 3D com instâncias, o material compila (animação e acabamento no shader), as pelagens existem, os bichos
// VIRA-LATAS da favela e dos bairros andam (a fase do passo anda com a distância), fogem correndo, e o atropelado fica no chão.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'bichos3d',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        const s = await page.evaluate(() => {
            Tutorial.skip();
            const S = game.dogs.streets;
            return { on: Animals3D.on, fav: S.filter((s) => s.fav).length, bairro: S.filter((s) => !s.fav).length };
        });
        c.ok(s.on, 'bichos em 3D por padrão');
        c.ok(s.fav >= 3 && s.bairro >= 5, `vira-latas: ${s.fav} ruas da favela, ${s.bairro} dos bairros do oeste`);
        // todas as espécies e pelagens montam e desenham (o shader compila)
        const m = await page.evaluate(() => {
            const P = game.dogs.streets.find((q) => !q.fav), cx = P.x, cz = P.z;
            game.player.teleport(new BABYLON.Vector3(cx, 0, cz - 8)); game.camera.snapTo(game.player.position);
            game.dogs.enabled = false;
            if (game.birds) { game.birds.enabled = false; Animals3D.clear('ave'); }      // (os pássaros vivos desenham nas mesmas malhas das aves: contariam junto)
            const list = []; let i = 0;
            for (const [sp, V] of Object.entries(Animals3D.VAR)) V.forEach((_, vr) => list.push({ sp, vr, x: cx - 10 + (i % 8) * 2.5, z: cz + Math.floor(i++ / 8) * 2.5, h: 0, ph: i, mv: i % 2, run: i % 3 === 0 ? 1 : 0, gz: 0, rs: i % 5 === 0 ? 1 : 0, dead: i % 7 === 0, seed: 0.3 }));
            window.__all = list;
            return { n: list.length };
        });
        await page.evaluate(() => { Animals3D.draw(window.__all); });
        await gameWait(page, 2, 120000);
        const r = await page.evaluate(() => {
            Animals3D.clear('ave');                    // (as malhas das aves que os pássaros criaram são do grupo 'ave': o desenho do teste não as zera)
            Animals3D.draw(window.__all);
            const E = [...Animals3D._meshes.values()];
            const ready = E.every((e) => e.mesh.material.isReadyForSubMesh(e.mesh, e.mesh.subMeshes[0], true) || e.mesh.material.isReady(e.mesh, true));
            return { meshes: E.length, inst: E.reduce((s, e) => s + e.n, 0), ready, tris: Math.round(E.reduce((s, e) => s + e.mesh.getTotalIndices() / 3, 0) / E.length) };
        });
        c.ok(r.meshes === m.n && r.inst === m.n, `${r.meshes} malhas (espécie × pelagem), ${r.inst} instâncias desenhadas, ~${r.tris} triângulos por modelo`);
        c.ok(r.ready, 'material dos bichos (animação + pelo/lã/penas) compilado');
        c.ok(r.tris > 800 && r.tris < 12000, 'modelo detalhado e leve');
        // comportamento: andando a fase do passo avança; foge correndo do jogador; na frente do carro em velocidade fica no chão
        const b = await page.evaluate(() => {
            const D = game.dogs, S = D.streets.find((q) => q.fav), far = { x: 1e4, z: 1e4 };
            D.dogs = []; D._spawn(S);
            const a = D.dogs[0], out = {}, run = (n, th, reach, v) => { for (let k = 0; k < n; k++) D._step(a, 1 / 30, th, reach, v); };
            a.state = 'walk'; a.t = 9; a.s = S.e.len / 2; a.dir = 1; a.goal = a.s + 6;
            const ph0 = a.ph, x0 = a.x, z0 = a.z; run(60, far, 2.6, 0);
            out.walked = a.ph !== ph0 && Math.hypot(a.x - x0, a.z - z0) > 0.5; out.onRoad = RoadPlan.onPavement(a.x, a.z, 0.5);
            run(30, { x: a.x + 0.5, z: a.z + 0.5 }, 2.6, 0); out.fled = a.run > 0.5;
            run(1, { x: a.x + 0.3, z: a.z }, 24, 12); out.dead = a.dead;
            return out;
        });
        c.ok(b.walked && b.onRoad, 'andando: a fase do passo avança e ele fica na rua dele');
        c.ok(b.fled, 'foge correndo do jogador');
        c.ok(b.dead, 'atropelado pelo carro do jogador: fica deitado de lado');
        c.noErrors(errors, 'bichos3d');
        await close();
    },
};
