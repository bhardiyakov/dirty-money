// Interiores com ALTURA e ANDARES (art/InteriorLevels.js) e a câmera TRAVADA lá dentro:
//   • todas as salas 3D montam sem erro; o pé-direito é alto (≥ 4,4 m; o barraco e a boca ≥ 3,5) e tem teto;
//   • as salas grandes têm mezanino com escada num núcleo anexo; as que têm elevador, terraço;
//   • andando para a escada o jogador SOBE ao mezanino (Walkways) e a câmera sobe junto; o elevador leva ao terraço e traz de volta;
//   • lá dentro a câmera não dá zoom nem sobe/desce o olhar (só gira); fora, tudo volta.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'andares_interiores',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        const r = await page.evaluate(() => {
            const styles = ['burger', 'mart', 'pharmacy', 'clothes', 'bakery', 'gym', 'bar', 'pizza', 'fit', 'italian', 'japanese', 'guns', 'drugs',
                'home_simple', 'home_apto', 'home_cobertura', 'home_mansion', 'bank_branch', 'bank_hq', 'jewelry'];
            const out = { n: 0, low: [], mz: 0, roof: 0, errs: [] };
            for (const st of styles) for (const v of [0, 1]) {
                try {
                    const d = ShopStyles.get(st, v), R = Interior3D.build(game.scene, d, { x: 6000, z: 0 });
                    if (!R) continue;
                    out.n++;
                    if (R.H < (/^(home_simple|drugs)$/.test(st) ? 3.5 : 4.4) || !R.meshes.some((m) => m.name === 'sala3d_teto')) out.low.push(st + v + ' ' + R.H);
                    if (R.levels) { out.mz++; if (R.levels.roofNet) out.roof++; }
                    R.dispose();
                } catch (e) { out.errs.push(st + v + ': ' + e.message); }
            }
            return out;
        });
        c.eq(r.errs.length, 0, `salas 3D montam sem erro (${r.errs.slice(0, 3).join('; ')})`);
        c.ok(r.n >= 30 && r.low.length === 0, `pé-direito alto e teto em todas as ${r.n} salas (${r.low.slice(0, 4).join(', ')})`);
        c.ok(r.mz >= 12, `mezanino com escada em ${r.mz} salas`);
        c.ok(r.roof >= 4, `terraço com elevador em ${r.roof} salas`);

        // o bar (variação 1): sobe a escada andando, depois o elevador
        const s = await page.evaluate(() => {
            Interiors.debugEnter('bar', 1);
            const R = Interiors.active.room.i3d, lv = R.levels, c = R.lv.core, o = Interiors.STAGE, W = Interiors.active.data.W;
            const x = c.side === 'w' ? -c.AW / 2 : W + c.AW / 2;
            game.player.teleport(new BABYLON.Vector3(o.x + x, 0, o.z + c.zd + 0.3));
            FootCamera.yaw = 0; game.camera.userYaw = 0; game.player.root.rotation.y = 0;
            const v0 = game.camera.viewHalf, p0 = FootCamera.pitchDeg;
            game.camera.zoom(5); FootCamera.tilt(20); game.camera.pitchBy(10);
            return { H: R.H, ceil: !!R.meshes.find((m) => m.name === 'sala3d_teto'), hasLv: !!lv, roof: !!(lv && lv.roofNet), zoomKept: game.camera.viewHalf === v0, pitchKept: FootCamera.pitchDeg === p0, locked: CompassCamera.locked() };
        });
        c.ok(s.hasLv && s.roof && s.H >= 5, `bar: mezanino e terraço, pé-direito ${s.H} m`);
        c.ok(s.locked && s.zoomKept && s.pitchKept, `câmera travada no interior: sem zoom nem olhar para cima/baixo (${JSON.stringify(s)})`);
        await page.evaluate(() => { game.input.keys['w'] = true; });
        await gameWait(page, 5);
        await page.evaluate(() => { game.input.keys['w'] = false; });
        await gameWait(page, 0.5);
        const up = await page.evaluate(() => ({ walk: game.player.walk && game.player.walk.name, h: game.player.deckH, lift: game.camera.lift, cy: game.camera.camera.position.y, ceil: game.camera.ceil }));
        c.ok(up.walk === 'mezanino' && up.h > 2.5, `subiu a escada até o mezanino (${JSON.stringify(up)})`);
        c.ok(up.lift > 2 && up.cy < up.ceil + 0.01, `a câmera sobe junto, embaixo do teto (lift ${up.lift.toFixed(2)}, y ${up.cy.toFixed(2)} ≤ ${up.ceil})`);
        const rd = await page.evaluate(async () => {
            const lv = Interiors.active.room.i3d.levels, q = lv.groundCall;
            game.player.teleport(new BABYLON.Vector3(q.x, 0, q.z));
            const p1 = Interiors.prompt(game);
            Interiors.interact(game);
            return { p1 };
        });
        c.ok(/elevador/.test(rd.p1), `perto do elevador: "${rd.p1.replace(/<[^>]+>/g, ' ')}"`);
        await gameWait(page, 2.5);
        const top = await page.evaluate(() => ({ walk: game.player.walk && game.player.walk.name, h: game.player.deckH, roof: Interiors.active.room.i3d.levels.onRoof, ceil: game.camera.ceil, city: game.scene.getMeshByName('terraco_cidade').isEnabled() }));
        c.ok(top.walk === 'terraco' && top.roof && top.h > 5 && top.ceil === null && top.city, `o elevador leva ao terraço (${JSON.stringify(top)})`);
        await page.evaluate(() => Interiors.interact(game));
        await gameWait(page, 2.5);
        const down = await page.evaluate(() => ({ deck: game.player.onDeck, roof: Interiors.active.room.i3d.levels.onRoof }));
        c.ok(!down.deck && !down.roof, `e traz de volta ao salão (${JSON.stringify(down)})`);
        await page.evaluate(() => Interiors.leave(game));
        await page.waitForFunction(() => !Interiors.active && !Interiors.busy, null, { timeout: 60000 });
        const out = await page.evaluate(() => ({ locked: CompassCamera.locked(), ceil: game.camera.ceil, nets: Walkways.nets.filter((n) => /mezanino|terraco/.test(n.name)).length }));
        c.ok(!out.locked && out.ceil == null && out.nets === 0, `na rua a câmera volta ao normal e as redes da sala saem (${JSON.stringify(out)})`);
        c.noErrors(errors, 'andares dos interiores');
        await close();
    },
};
