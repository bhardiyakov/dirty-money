// CIDADE CHEIA E LEVE: quanta gente e quantos carros por distrito e hora (npc/Population.js); o que os prédios tapam não é desenhado e
// nada do que se vê some (render/Occlusion.js: a mesma cena com e sem, pixel a pixel); fora da vista a lógica espera (Zones.tierSeen).
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'cidade_cheia',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=medium', width: 640, height: 360 });
        page.setDefaultTimeout(0);
        const s = await page.evaluate(() => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; Config.time.cycleSeconds = 1e12; if (game.autoQuality) game.autoQuality.off = true;
            game.player.invulnerable = true; game.scene.getEngine().stopRenderLoop(); game.dayNight.hour = 12;
            const mid = (q) => [(q.slab[0] + q.slab[2]) / 2, (q.slab[1] + q.slab[3]) / 2];
            const inside = (q, [x, z]) => [-12, 0, 12].every((a) => [-12, 0, 12].every((b) => CityGrid._blockAtPoint(x + a, z + b) === q));      // (the middle of the box of a bent block may be on the street, or beside the next one)
            const at = (k) => mid(CityGrid.blocks.find((q) => !q.virtual && Population._kindOf(q) === k && inside(q, mid(q))));
            const P = {}; for (const k of ['centro', 'orla', 'residencial', 'suburbio']) { const [x, z] = at(k); P[k] = { tipo: Population.kindAt(x, z), gente: [3, 8, 12, 18].map((h) => +(Population.people(x, z, h) * StreetLife.density(h, 0, 1)).toFixed(2)), carros: [3, 8, 12, 18].map((h) => +(Population.cars(x, z, h) * RioTraffic.densityMul(h)).toFixed(2)) }; }
            return P;
        });
        c.ok(Object.entries(s).every(([k, v]) => v.tipo === k), 'cada lugar no seu tipo de distrito');
        c.ok(Object.values(s).every((v) => v.gente[0] < 0.5 * Math.min(v.gente[1], v.gente[3]) && v.carros[0] < 0.5 * Math.min(v.carros[1], v.carros[3])), `madrugada vazia, manhã e tarde cheias [3h, 8h, 12h, 18h]: ${JSON.stringify(s)}`);
        c.ok(s.centro.gente[2] > 1.5 * s.residencial.gente[2] && s.orla.gente[3] > s.residencial.gente[3] && s.residencial.gente[2] > s.suburbio.gente[2], 'Centro e orla mais cheios que o bairro; o subúrbio, o mais calmo');

        for (const [n, x, z] of [['Centro', 54, 118], ['Lagoa', -402, -390], ['Vila Colosso', -400, 95]]) {
            await page.evaluate(([x, z]) => { const q = RoadPlan.nearestRoadPoint(x, z, 80), p = game.nav.closestPoint(new BABYLON.Vector3(q.x + 6, 0, q.z + 6), 30); game.player.teleport(new BABYLON.Vector3(p.x, 0, p.z)); game.camera.snapTo(game.player.position); }, [x, z]);
            for (let t = 0; t < 14; t++) { await page.evaluate(() => { for (let i = 0; i < 8; i++) { game._dt = 1 / 30; game._update(1 / 30); } game.scene.render(); }); await page.waitForTimeout(10); }
            const r = await page.evaluate(() => {
                const S = game.scene, cv = S.getEngine().getRenderingCanvas(), g = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }).getContext('2d', { willReadFrequently: true });
                S.physicsEnabled = false;
                const shot = (on) => { Occlusion.on = on; for (let i = 0; i < 4; i++) S.render(); g.drawImage(cv, 0, 0, 640, 360); return { px: g.getImageData(0, 0, 640, 360).data, act: S.getActiveMeshes().length, hid: Occlusion.stats.hidden }; };
                const dif = (a, b) => { let d = 0; for (let i = 0; i < a.px.length; i += 4) if (Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) > 24) d++; return d; };
                const a = shot(false), b = shot(true), e = shot(false); Occlusion.on = true; S.physicsEnabled = true;
                return { sem: e.act, com: b.act, hid: b.hid, dif: dif(b, e), ruido: dif(a, e) };
            });
            c.ok(r.dif <= r.ruido + 60, `${n}: nada do que se vê some (${r.dif} pixels diferentes; duas fotos sem oclusão: ${r.ruido})`);
            c.ok(r.hid > 5 && r.com < r.sem, `${n}: ${r.hid} malhas atrás dos prédios fora do desenho (${r.sem} → ${r.com})`);
        }
        const z = await page.evaluate(() => { const E = game.scene.activeCamera, f = E.getForwardRay().direction, P = game.player.position, b = [P.x - f.x * 30, P.z - f.z * 30], a = [P.x + f.x * 12, P.z + f.z * 12]; return { tras: Zones.tierSeen(b[0], b[1], P.x, P.z), frente: Zones.tierSeen(a[0], a[1], P.x, P.z) }; });
        c.ok(z.tras >= 1 && z.frente === 0, `atrás da câmera a lógica espera (zona ${z.tras}); na frente, todo quadro (zona ${z.frente})`);
        c.noErrors(errors, 'cidade cheia');
        await close();
    },
};
