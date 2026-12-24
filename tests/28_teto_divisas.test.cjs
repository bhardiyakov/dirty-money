// O personagem nunca fica "transparente" com o mundo: nada mais se esburaca em volta dele.
//   • a silhueta dourada saiu do jogo (sem XRaySilhouette, sem cópias _xray nem máscaras das copas) e o corte de viaduto, ponte, túnel e cobertura de posto (RoofCut,
//     Config.art.roofCut) vêm DESLIGADOS: o jogo é 3D de ponta a ponta e nada some quando o personagem passa por perto ou por baixo;
//   • a mecânica do RoofCut continua testada (ligada só aqui): o trecho em cima dele SOME inteiro e volta quando ele sai; quem está
//     EM CIMA (no tabuleiro) não corta nada;
//   • as divisas dos pisos em degradê (GroundBlend): faixas com a borda recortada por ruído na areia que avança sobre a calçada e no
//     acostamento das estradas de terra; a grama, não: quem a segura é o meio-fio (nenhuma faixa dela por cima do passeio);
//   • o assador HD não deixa mais a faixa reta de sombra em cima e embaixo dos sprites.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'teto_divisas',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        const r = await page.evaluate(() => {
            const w = game.gameEngine.world, P = w.props, out = {};
            out.off = { roofCut: Config.art.roofCut };                             // (o padrão: desligado)
            Config.art.roofCut = true;                                              // (ligado só para testar a mecânica)
            out.noFade = ![P.hiMaterial, P.loMaterial].some((m) => m.options && m.options.uniforms.includes('useFade'));
            out.noXray = typeof XRaySilhouette === 'undefined' && !('xray' in Config.art) && !game.xray;
            out.xrayMeshes = game.scene.meshes.filter((m) => /_xray|_mask$/.test(m.name)).map((m) => m.name).slice(0, 5);
            out.reveal = typeof Reveal === 'undefined';
            // peças do teto
            const U = RoofCut.units;
            out.units = U.length;
            const v = (RoadPlan.viaducts || []).find((e) => e.v && e.elev > 4);
            const test = (x, z, y) => { RoofCut._live.clear(); for (const u of U) u.k = 1; RoofCut.update(1, x, z, y); return U.filter((u) => u.on).length; };
            if (v) {
                const z = (v.a.z + v.b.z) / 2;
                out.via = { under: test(v.a.x + 2, z, 1.7), deck: test(v.a.x + 2, z, v.elev + 1.7), away: test(v.a.x + 60, z, 1.7) };
            }
            let can = null;
            for (const b of CityGrid.blocks.concat(CityGrid.extraBlocks || [])) if (b.canopies && b.canopies.length) { can = b.canopies[0]; break; }
            if (can) out.can = test((can.x0 + can.x1) / 2, (can.z0 + can.z1) / 2, 1.7);
            const br = RoadPlan.edges.find((e) => e.cls === 'bridge' && !e.v);
            if (br) { const x = (br.a.x + br.b.x) / 2; out.bridge = { under: test(x, br.a.z, 0.1), over: test(x, br.a.z, 1.7) }; }
            RoofCut._live.clear(); for (const u of U) { u.k = 1; u.on = false; }
            // divisas
            const M = w.mats;
            out.blend = ['blend_sand', 'blend_dirt', 'blend_earth'].map((k) => game.scene.meshes.filter((m) => m.material === M[k] && m.hasVertexAlpha).length);
            out.grass = 'blend_grass' in M || game.scene.meshes.some((m) => /blend_grass/.test(m.name));
            // assador: a sombra de um quadradinho no chão (rascunho com a oclusão = 1 em volta, como no assado) não vaza para a quina
            // da caixa dela — antes o borrão lia esse 1 fora da caixa e fazia uma faixa reta em cima e embaixo do sprite
            SpriteHD.bake(PropSprites.modelHD('boulder', 1), { size: 64, q: 1, shadowLen: 0.5 });
            const sc = SpriteHD._scratch, N = sc.N;
            sc.mat.fill(0); sc.hgt.fill(0); sc.tmp.fill(1);
            for (let y = 28; y < 36; y++) for (let x = 28; x < 36; x++) sc.mat[y * N + x] = 1;
            SpriteHD._castShadow(N, Config.art.ppu, SpriteBaker.LIGHT, 0.5, 0, null);
            const bx = sc.sbox;
            out.stale = bx ? Math.max(sc.sh[bx[1] * N + bx[0]], sc.sh[bx[3] * N + bx[2]]) : -1;
            return out;
        });
        c.ok(r.noFade && r.reveal, 'copas e estruturas sem o furo/fade em volta do jogador (RevealPlugin e useFade fora)');
        c.ok(r.noXray && r.xrayMeshes.length === 0, `sem silhueta dourada: nem o sistema nem cópias/máscaras na cena (${JSON.stringify(r.xrayMeshes)})`);
        c.ok(r.units > 10, `peças de teto registradas (viaduto, ponte, túnel, cobertura): ${r.units}`);
        c.ok(r.off && r.off.roofCut === false, `corte de estruturas vem desligado (${JSON.stringify(r.off)})`);
        c.ok(!!r.via && r.via.under >= 1 && r.via.deck === 0 && r.via.away === 0, `viaduto: some em cima de quem passa por baixo, nada para quem está no tabuleiro ou longe (${JSON.stringify(r.via)})`);
        c.eq(r.can, 1, 'cobertura do posto some com o jogador embaixo');
        c.ok(!!r.bridge && r.bridge.under >= 1 && r.bridge.over === 0, `ponte: o vão some para quem nada embaixo, não para quem anda em cima (${JSON.stringify(r.bridge)})`);
        c.ok(r.blend.every((n) => n > 0), `faixas de degradê nas divisas (areia ${r.blend[0]}, estrada de terra ${r.blend[1]}, trilha e favela ${r.blend[2]} malhas)`);
        c.ok(!r.grass, 'a grama fica atrás do meio-fio: nenhuma faixa dela por cima da calçada');
        c.ok(r.stale >= 0 && r.stale < 0.05, `assador HD: a sombra não vaza para a quina da caixa — sem a faixa reta em cima e embaixo dos sprites (${r.stale.toFixed(3)})`);

        // no quadro: o trecho do viaduto em cima do jogador some; a divisa muda o chão
        const px = await page.evaluate(async () => {
            if (Interiors.active) Interiors.leave(game);
            if (Weather.cur) Weather.cur.set('clear', true, true);
            game.dayNight.hour = 12; game.dayNight.apply();
            game.player.invulnerable = true;
            const eng = game.gameEngine.engine, W = eng.getRenderWidth(), H = eng.getRenderHeight();
            const grab = async () => { game.scene.render(); return eng.readPixels(0, 0, W, H); };
            const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++; return n; };
            const go = async (x, z) => { game.player.teleport(new BABYLON.Vector3(x, 0, z)); game.camera.snapTo(game.player.position); for (let i = 0; i < 8; i++) await new Promise((res) => setTimeout(res, 120)); };
            const out = {}, st = game.player.position;
            let best = Infinity;
            // viaduto: com e sem o corte
            const v = (RoadPlan.viaducts || []).find((e) => e.v && e.elev > 4);
            if (v) {
                await go(v.a.x + 3, (v.a.z + v.b.z) / 2 + 2);
                for (let i = 0; i < 10; i++) RoofCut.update(0.1, game.player.position.x, game.player.position.z, game.player.revealY);
                const a = await grab();
                const keep = RoofCut.units.map((u) => u.under);
                for (const u of RoofCut.units) u.under = -1;
                for (let i = 0; i < 10; i++) RoofCut.update(0.1, game.player.position.x, game.player.position.z, game.player.revealY);
                const b = await grab();
                RoofCut.units.forEach((u, i) => { u.under = keep[i]; });
                out.via = diff(a, b);
            }
            // divisa: o acostamento da estrada de terra mais perto (longe das pontas, onde há cruzamento)
            let road = null;
            for (const e of RoadPlan.edges) if (e.cls === 'dirt' && !e.layer && e.len > 40) { const p = RoadPlan.at(e, e.len / 2, {}), d = Math.hypot(p.x - st.x, p.z - st.z); if (d < best) { best = d; road = { x: p.x - p.tz * (e.w / 2 - 1), z: p.z + p.tx * (e.w / 2 - 1) }; } }
            if (road) {
                await go(road.x, road.z);
                const ms = game.scene.meshes.filter((m) => m.material && /^blend_/.test(m.material.name));
                const a = await grab();
                for (const m of ms) m.isVisible = false;
                const b = await grab();
                for (const m of ms) m.isVisible = true;
                out.blend = diff(a, b);
            }
            out.px = W * H;
            return out;
        });
        c.ok(px.via > px.px * 0.02, `o trecho do viaduto em cima do jogador some (${(px.via / px.px * 100).toFixed(1)}% do quadro muda)`);
        c.ok(px.blend > 200, `acostamento da estrada de terra em degradê (${px.blend} px)`);
        c.note(`viaduto ${(px.via / px.px * 100).toFixed(1)}% do quadro, divisa ${px.blend} px`);
        c.noErrors(errors, 'teto e divisas');
        await close();
    },
};
