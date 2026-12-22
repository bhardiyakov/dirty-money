// FAVELA DA REFERÊNCIA (world/FavelaDetail.js, CityHD._fac_fav): os barracos de tijolo baiano e reboco
// descascado, as ruas e becos de terra, gatonet, ar-condicionado, ferros de laje, varais, a fiação do gato puxada para as casas,
// pedras com mato e lixo.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'favela_detalhe',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        const r = await page.evaluate(() => {
            Tutorial.skip();
            const lots = []; for (const b of CityGrid.blocks) if (b.district === 'favela' && b.id && b.id.startsWith('favela:')) for (const l of b.lots) if (!l.safehouse) lots.push(l);
            const sc = game.gameEngine.scene;
            return {
                st: FavelaDetail.stats, lots: lots.length, fav: lots.filter((l) => /^fav\d/.test(l.facade)).length,
                favSurf: RoadPlan.CLASS.fav.surface, dirtTex: GroundPhotos.SET.dirt.id,
                favFacade: !!(game.gameEngine.world.mats.facades.fav1),
                caipira: TileFactory.facadeStyles.caipira0.kind,
            };
        });
        const S = r.st;
        c.ok(r.lots > 100 && r.fav / r.lots > 0.9, `barracos de tijolo e reboco: ${r.fav} de ${r.lots} com a fachada da favela`);
        c.ok(r.favFacade, 'a fachada da favela foi gerada (tijolo baiano + reboco pintado)');
        c.ok(r.favSurf === 'earth', 'as ruas da favela são de terra batida (sem asfalto nem cimento)');
        c.ok(S.dishes > 200 && S.acs > 100 && S.rebar > 50 && S.lines > 30, `gatonet e lajes: ${S.dishes} antenas, ${S.acs} ar-condicionados, ${S.rebar} lajes com ferro, ${S.lines} varais`);
        c.ok(S.drops > 200 && S.across > 100, `fiação embolada: ${S.drops} fios do gato até as casas, ${S.across} cruzando os becos`);
        c.ok(S.stones > 500 && S.tufts > 500 && S.bags > 200 && S.debris > 20, `chão: ${S.stones} pedras, ${S.tufts} tufos de mato, ${S.bags} sacos de lixo, ${S.debris} montes de entulho`);
        c.ok(/red/.test(r.dirtTex) && r.caipira === 'fav', `terra vermelha nas estradas (${r.dirtTex}) e casa humilde de reboco gasto`);
        // a vista da favela renderiza sem erro
        await page.evaluate(() => { const a = FavelaPlan.alleys[3].pts[0]; game.player.teleport(new BABYLON.Vector3(a[0], 0, a[1])); game.camera.snapTo(game.player.position); });
        await gameWait(page, 2, 60000);
        c.noErrors(errors, 'favela_detalhe');
        await close();
    },
};
