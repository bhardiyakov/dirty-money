// TELHADOS EM POLÍGONOS (render/Roofs3D.js): as 27 texturas hd_roof saem; cada telhado vira painéis instanciados (telha colonial em
// fiadas, zinco ondulado, lona com rugas, chapa com nervuras, laje…) com as peças em cima, e o detalhe cai com a distância POR PAINEL
// (perto: o relevo inteiro; meio: o simples; longe: a placa lisa). Confere: nenhuma textura de telhado, os números (telhados, painéis,
// peças, triângulos, desenhos), as faixas de detalhe pela distância (e que mudam quando a câmera anda) e que o painel de perto é
// desenhado de verdade com a câmera em cima de um telhado depois de andar pelo mapa (antes o RenderCuller o arquivava pela caixa da carga).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'telhados',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 11; game.dayNight.apply(); });
        await gameWait(page, 2, 200000);
        const a = await page.evaluate(() => ({ on: Roofs3D.on, st: Roofs3D.stats(), tex: game.scene.textures.filter((t) => t.name === 'hd_roof').length, kinds: Roofs3D._built.kinds.map((k) => k.kind) }));
        c.ok(a.on && a.st && a.st.roofs > 1000 && a.st.panels > a.st.roofs && a.st.props > 500, `telhados em polígonos: ${a.st.roofs} telhados, ${a.st.panels} painéis, ${a.st.props} peças (${a.st.ms} ms)`);
        c.ok(a.tex === 0, `nenhuma textura de telhado (hd_roof: ${a.tex})`);
        c.ok(a.st.tris < 260000 && a.st.draws < 40, `custo na favela: ${a.st.tris} triângulos e ${a.st.draws} desenhos de telhado`);
        c.note(`tipos: ${a.kinds.join(', ')}`);

        // the houses: four slopes of clay that close over the walls, with the tiles of the photo, and the same roof on the map of the distance
        const h = await page.evaluate(() => {
            const houses = CityGrid.blocks.flatMap((b) => (b.lots || []).filter((l) => l.casa)), V = (a, b) => b.map((v, i) => v - a[i]), out = { n: houses.length, bad: 0, tones: new Set() };
            for (const l of houses) {
                const H = WorldBuilder.hip(l), w = Math.min(l.x1 - l.x0, l.z1 - l.z0) + 1.1; out.tones.add(H.tone.join());
                // (no hole between the slopes: what they cover, seen from above, is the rectangle of the eaves. Each one looks up and out)
                let area = 0;
                for (const { p, n } of H.faces) {
                    for (let i = 1; i + 1 < p.length; i++) {
                        const a = V(p[0], p[i]), b = V(p[0], p[i + 1]), c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = Math.hypot(...c);
                        area += Math.abs(c[1]) / 2;
                        // (a square house has no ridge: one of the triangles of the slope is a point, with no side to look at)
                        if (!(n[1] > 0) || (len > 1e-6 && Math.abs(Math.abs(c[0] * n[0] + c[1] * n[1] + c[2] * n[2]) / len - 1) > 1e-6)) out.bad++;
                    }
                }
                const [x0, z0, x1, z1] = H.eaves;
                if (Math.abs(area - (x1 - x0) * (z1 - z0)) > 0.01 || Math.abs(H.rise - w * 0.2) > 0.01) out.bad++;
            }
            const near = game.scene.meshes.filter((m) => m.name.startsWith('world_roof_clay')), M = near[0] && near[0].material;
            while (!AirLod.proxy.ready) AirLod.proxy.pump(50);
            let far = 0;
            for (const { mesh } of AirLod.proxy.chunks) { const A = mesh.getVerticesData('ffA') || []; for (let i = 0; i < A.length; i += 4) if (Math.round(A[i + 3]) === FarProxy.KIND.tile && A[i + 2] === 0) far++; }
            return { n: out.n, bad: out.bad, tones: out.tones.size, near: near.length, tinted: near.every((m) => m.isVerticesDataPresent('color')), photo: !!(M && M.diffuseTexture), relief: !!(M && M.bumpTexture), far };
        });
        c.ok(h.n > 500 && h.bad === 0 && h.tones >= 3, `casas com telhado de quatro águas fechado sobre as paredes: ${h.n} (${h.bad} com defeito, ${h.tones} tons de barro)`);
        c.ok(h.near > 0 && h.tinted && h.photo && h.relief, `a telha é a da foto, com relevo e o tom de cada casa (${h.near} pedaços)`);
        c.ok(h.far === h.n * 16, `no mapa de longe a casa tem o mesmo telhado (${h.far / 16} de ${h.n})`);

        // the cornice goes around the building: a slab from wall to wall lay over the clay of the old houses, and just under the roof of the
        // others, where from afar the two fought for the same depth. And flat roofs are not all of one colour, near or far
        const flat = await page.evaluate(() => {
            const out = { n: 0, slabs: 0, tones: new Set(), pale: 0, city: 0 }, tops = [];
            const rec = { solid: (x0, z0, x1, z1, y0, y1, c, skip = '') => { if (!skip.includes('t')) tops.push([x0, z0, x1, z1]); }, top: (x0, z0, x1, z1) => tops.push([x0, z0, x1, z1]), cyl() {} };
            for (const blk of CityGrid.blocks) for (const l of blk.lots) {
                if (l.casa || blk.district === 'favela') continue;
                tops.length = 0; WorldBuilder.prototype._roof3d.call(null, l, blk, l.height, false, false, rec, () => 0.5);
                out.n++; if (tops.some((r) => (r[2] - r[0]) * (r[3] - r[1]) > (l.x1 - l.x0) * (l.z1 - l.z0) * 0.6)) out.slabs++;
                if (!/^conc/.test(l.roof)) continue;
                const [r, g, b] = Roofs3D.toneOf(l.roof, l.x0, l.z0), far = FarProxy.roofLook(l.roof, l)[0];
                out.city++; out.tones.add([r, g, b].map((v) => Math.round(v * 8)).join()); if (Math.min(r, g, b) > 0.62 || far.some((v, i) => Math.abs(v - [r, g, b][i]) > 1e-9)) out.pale++;
            }
            return { ...out, tones: out.tones.size };
        });
        c.ok(flat.n > 1000 && flat.slabs === 0, `a cornija é um anel em volta do prédio: ${flat.slabs} placas por cima ou por baixo do telhado em ${flat.n} prédios`);
        c.ok(flat.city > 300 && flat.tones >= 8 && flat.pale === 0, `lajes em ${flat.tones} tons, os mesmos de longe, nenhuma clara demais (${flat.pale} de ${flat.city})`);

        // as faixas: perto = relevo inteiro, longe = placa; quem está perto da câmera fica na faixa 0 e quem está longe na 2
        const bands = () => page.evaluate(() => {
            const cam = game.scene.activeCamera, P = cam.globalPosition, k = Roofs3D.lodScale, R = Roofs3D.BUCKET * 0.72;
            // (além do plano de corte da câmera — ou da faixa das grandes do LOD do horizonte, AirLod.bigCut: dali em diante, o mapa de longe —
            // o balde sai de todas as faixas — band 3; com folga de 3 u: a faixa é revista a cada 2,5 u)
            const cut = Math.min(cam.maxZ > 0 ? cam.maxZ : Infinity, AirLod.bigCut()) + 6;
            const out = { nearOk: 0, nearBad: 0, farOk: 0, farBad: 0, cutOk: 0 };
            for (const K of Roofs3D._built.kinds) {
                if (!K.meshes[0] || !K.meshes[1] || !K.meshes[2]) continue;          // (só os tipos com as três faixas)
                for (const b of K.D.buckets) {
                    const d = Math.max(0, Math.hypot(b.cx - P.x, b.y - P.y, b.cz - P.z) - R);
                    if (d > cut + 3) b.band === 3 ? out.cutOk++ : out.farBad++;
                    else if (d < Roofs3D.LOD.near * k * 0.9) b.band === 0 ? out.nearOk++ : out.nearBad++;
                    else if (d > Roofs3D.LOD.mid * k * 1.15 && d < cut - 3) b.band === 2 ? out.farOk++ : out.farBad++;
                }
            }
            return out;
        });
        const b1 = await bands();
        c.ok(b1.nearOk > 0 && b1.nearBad === 0 && b1.farOk + b1.cutOk > 0 && b1.farBad === 0, `faixas pela distância: ${b1.nearOk} baldes perto com o relevo inteiro, ${b1.farOk} longe na placa, ${b1.cutOk} além do corte da câmera, fora (${b1.nearBad + b1.farBad} errados)`);

        // anda para o centro: as faixas acompanham a câmera
        await page.evaluate(() => { const S = Bench.SCENES.find((s) => s.id === 'centro'), p = S.at(); game.player.teleport(new BABYLON.Vector3(p.x, 0, p.z)); game.camera.snapTo(game.player.position); });
        await gameWait(page, 3, 200000);
        const b2 = await bands();
        c.ok(b2.nearBad === 0 && b2.farBad === 0 && b2.farOk + b2.cutOk > 0, `depois de andar, as faixas acompanham (${b2.nearOk} perto, ${b2.farOk} longe, ${b2.cutOk} fora, ${b2.nearBad + b2.farBad} errados)`);

        // a câmera em cima de um telhado de zinco e de um de lona da favela (depois de ir ao centro): o painel de perto é DESENHADO
        for (const kind of ['zinc', 'tarp', 'tile']) {
            const r = await page.evaluate((kind) => {
                let best = null;
                for (const blk of CityGrid.blocks) for (const l of blk.lots) { if (l.safehouse || Roofs3D.kindOf(l.roof) !== kind || blk.district !== 'favela') continue; best = l; break; }
                if (!best) return null;
                const l = best, A = WorldBuilder.lotAnchor(l), x = (l.x0 + l.x1) / 2, z = (l.z0 + l.z1) / 2, y = l.height + (A ? A.h : 0), sc = game.scene;
                game.player.teleport(new BABYLON.Vector3(x + 6, 0, z + 6));
                let cam = window.__tc; if (!cam) { cam = window.__tc = new BABYLON.FreeCamera('tc', new BABYLON.Vector3(0, 0, 0), sc); cam.minZ = 0.05; }
                cam.position.set(x - 0.4, y + 3, z - 2.4); cam.setTarget(new BABYLON.Vector3(x, y, z + 0.6)); sc.activeCamera = cam;
                return { roof: l.roof };
            }, kind);
            if (!r) { c.note(`sem telhado de ${kind} na favela`); continue; }
            await gameWait(page, 2, 120000);
            const s = await page.evaluate((kind) => {
                const K = Roofs3D._built.kinds.find((k) => k.kind === kind), m = K.meshes[0], act = new Set(game.scene.getActiveMeshes().data);
                return { n: m.thinInstanceCount, vis: m.isVisible, act: act.has(m), ready: m.material.isReady(m, true) };
            }, kind);
            c.ok(s.n > 0 && s.vis && s.act && s.ready, `${kind} (${r.roof}) com a câmera em cima: o painel de perto é desenhado (${JSON.stringify(s)})`);
        }
        await page.evaluate(() => { game.scene.activeCamera = game.camera.camera || game.scene.cameras[0]; });
        c.noErrors(errors, 'telhados');
        await close();
    },
};
