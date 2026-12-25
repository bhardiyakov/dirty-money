// O MORRO DO VIGIA: o morro em 3D com o Cristo no mirante e os caminhos do chão até o topo, andando de verdade (Walkways):
//   • as escadarias do portão ao mirante, a passarela de madeira até o terraço do café, a escada do terraço e a da estação do alto —
//     sem fresta em nenhum ponto, com a altura subindo; entra-se pelo pé de um lance e, descendo, sai-se no chão pelo pé;
//   • o elevador (do chão ao terraço) e o trem (da estação do pé à do alto), com o E, nos dois sentidos;
//   • a câmera abre lá em cima; o morro é sólido para quem está no chão; o autódromo ainda acha lugar; no mapa, o complexo.
const { boot } = require('./lib.cjs');
const C_FARE = 20;

module.exports = {
    name: 'corcovado',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        const r = await page.evaluate(() => {
            const pl = game.player, C = Corcovado, out = {};
            out.built = C.built && !!C.net && C.net.parts.length > 20;
            out.meshes = ['corcovadoHill', 'cristoRedentor', 'corcovadoLiftCab', 'corcovadoLiftGlass'].filter((n) => game.scene.getMeshByName(n)).length;
            out.train = C._train ? C._train.length : 0;
            out.trees = C.trees;
            // cada caminho, passo a passo (0,3 u): nada segura o jogador e a altura acompanha
            const walk = (P) => {
                const a = C.W(P[0][0], P[0][1]);
                pl.teleport(new BABYLON.Vector3(a[0], 0, a[1])); pl.enterWalk(C.net, a[0], a[1], P[0][2]);
                for (let i = 0; i + 1 < P.length; i++) {
                    const A = P[i], B = P[i + 1], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
                    for (let u = 0; u <= L + 0.29; u += 0.3) {
                        u = Math.min(u, L);                                              // (a última amostra é a ponta)
                        const w = C.W(A[0] + (B[0] - A[0]) * u / L, A[1] + (B[1] - A[1]) * u / L), p = pl.position, h = A[2] + (B[2] - A[2]) * u / L;
                        p.x = w[0]; p.z = w[1]; pl._clampToDeck(p); pl._updateLevel();
                        if (!pl.walk || Math.hypot(p.x - w[0], p.z - w[1]) > 0.05 || Math.abs(pl.deckH - h) > 0.7) return `trecho ${i}, ${u.toFixed(1)} u: altura ${pl.deckH.toFixed(1)} (esperada ${h.toFixed(1)})`;
                        if (u >= L) break;
                    }
                }
                return +pl.deckH.toFixed(1);
            };
            out.routes = {
                escadaria: walk(C.STAIRS),
                madeira: walk(C.WOOD),
                cafe: walk([[24, -39.5, 11], [18, -35, 11], [14, -31, 11]].concat(C.UPPER)),
                ponte: walk([[C.LIFT.stop[0], C.LIFT.stop[1], 11], [25.6, -37.2, 11], [20, -35, 11]]),
                trem: walk([[22, 2.4, 16]].concat(C.TOPSTAIR, [[0, -10, 18]])),
            };
            // entra pelo pé andando para ele; não sobe por baixo nem de lado
            const foot = C.W(-8, -63.6);
            pl.teleport(new BABYLON.Vector3(foot[0], 0, foot[1]));
            pl.velocity.set(0, 0, 3); pl.speed = 3; pl._updateLevel();
            out.entry = !!pl.walk;
            const side = C.W(-12, -58);
            pl.teleport(new BABYLON.Vector3(side[0], 0, side[1]));
            pl.velocity.set(3, 0, 0); pl.speed = 3; pl._updateLevel();
            out.sideEntry = !!pl.walk;
            // descendo a escadaria inteira: sai no chão pelo pé
            const top = C.W(-8, -12);
            pl.teleport(new BABYLON.Vector3(top[0], 0, top[1])); pl.enterWalk(C.net, top[0], top[1], 18);
            const back = C.STAIRS.slice().reverse().concat([[-8, -67, 0]]);
            out.exit = null;
            for (let i = 0; i + 1 < back.length && !out.exit; i++) {
                const A = back[i], B = back[i + 1], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
                for (let u = 0; u <= L; u += 0.3) {
                    const w = C.W(A[0] + (B[0] - A[0]) * u / L, A[1] + (B[1] - A[1]) * u / L), p = pl.position;
                    p.x = w[0]; p.z = w[1]; pl._clampToDeck(p); pl._updateLevel();
                    if (!pl.walk) { out.exit = { z: +C.local(p.x, p.z).z.toFixed(1), h: pl.deckH, deck: pl.onDeck }; break; }
                }
            }
            // a câmera: lá em cima abre e mira o personagem no alto
            pl.teleport(new BABYLON.Vector3(top[0], 0, top[1])); pl.enterWalk(C.net, top[0], top[1], 18);
            out.zoom = C.zoomFor(pl);
            // o morro é sólido para quem está no chão
            const mid = C.W(10, -22);
            out.solid = CityGrid.obstaclesAround(mid[0], mid[1], 2).some((o) => o.x0 < mid[0] && o.x1 > mid[0] && o.z0 < mid[1] && o.z1 > mid[1]);
            out.speedway = !!Speedway.site;
            out.road = RoadPlan.edges.filter((e) => e.name === 'Estrada do Morro do Vigia').length;
            out.forest = WorldMap.biomeAt(C.C.x + 30, C.C.z + 30) === WorldMap.B.FOREST;
            out.poi = CityGrid.pois.some((p) => p.type === 'cristo');
            return out;
        });
        c.ok(r.built && r.meshes === 4 && r.train === 2, `Corcovado montado: morro, Cristo, elevador (cabine e vidro), trem com ${r.train} carros`);
        c.ok(r.trees > 300, `mata no morro (${r.trees} copas)`);
        c.eq(r.routes.escadaria, 18, 'escadaria do portão ao mirante: contínua, sobe até 18 u');
        c.eq(r.routes.madeira, 11, 'passarela de madeira do pé ao terraço do café');
        c.eq(r.routes.cafe, 18, 'do terraço do café ao mirante');
        c.eq(r.routes.ponte, 11, 'ponte do elevador até o terraço');
        c.eq(r.routes.trem, 18, 'da estação do alto ao mirante');
        c.ok(r.entry && !r.sideEntry, 'entra pelo pé da escadaria andando para ela (de lado, não)');
        c.ok(!!r.exit && r.exit.h === 0 && !r.exit.deck && r.exit.z < -63, `descendo, sai no chão pelo pé (${JSON.stringify(r.exit)})`);
        c.ok(r.zoom > 2, `a câmera abre no mirante (${r.zoom.toFixed(2)}×)`);
        c.ok(r.solid, 'o morro é sólido para quem está no chão');
        c.ok(r.speedway && r.road >= 1 && r.forest && r.poi, 'autódromo no lugar, Estrada do Morro do Vigia, mata em volta, ponto no mapa');

        // elevador e trem: E no pé leva ao alto; E lá em cima traz de volta
        const ride = await page.evaluate(() => {
            const pl = game.player, C = Corcovado, g = game, out = {};
            const go = () => { let n = 0; while (C.ride && n < 400) { C.update(0.25); n++; } };
            const at = () => { const q = C.local(pl.position.x, pl.position.z); return { x: +q.x.toFixed(1), z: +q.z.toFixed(1), h: +(pl.deckH || 0).toFixed(1), walk: !!pl.walk, frozen: !!pl.frozen }; };
            let w = C.W(C.LIFT.door[0], C.LIFT.door[1]);
            pl.teleport(new BABYLON.Vector3(w[0], 0, w[1]));
            out.liftPrompt = /Elevador/.test(C.prompt(g));
            C.interact(g); out.liftRiding = !!C.ride && pl.frozen; go(); out.liftTop = at(); out.cab = C._cab.position.y;
            out.liftDownPrompt = /descer/.test(C.prompt(g)); C.interact(g); go(); out.liftBottom = at();
            w = C.W(62, 2.4); pl.teleport(new BABYLON.Vector3(w[0], 0, w[1]));
            out.trainPrompt = /Trem/.test(C.prompt(g));
            g.inventory.cash = 5; C.interact(g); out.trainBroke = !C.ride;              // (sem a passagem, não sobe)
            g.inventory.cash = 100;
            C.interact(g); out.fare = 100 - g.inventory.cash; for (let i = 0; i < 30; i++) C.update(0.25); out.trainMid = at(); go(); out.trainTop = at();
            C.interact(g); go(); out.trainBottom = at();
            // sem passageiro, o trem vai e volta sozinho
            const u0 = C.train.u; for (let i = 0; i < 80; i++) C.update(0.25); out.shuttle = Math.abs(C.train.u - u0);
            return out;
        });
        c.ok(ride.liftPrompt && ride.liftRiding, 'E no elevador: começa a subir (o jogador fica na cabine)');
        c.ok(ride.liftTop.walk && ride.liftTop.h === 11 && !ride.liftTop.frozen && ride.cab > 11, `elevador chega ao terraço (${JSON.stringify(ride.liftTop)})`);
        c.ok(ride.liftDownPrompt && !ride.liftBottom.walk && ride.liftBottom.h === 0, `e desce até o chão (${JSON.stringify(ride.liftBottom)})`);
        c.ok(ride.trainBroke && ride.fare === C_FARE, `o trem cobra a passagem na subida (R$ ${ride.fare})`);
        c.ok(ride.trainPrompt && ride.trainMid.h > 2 && ride.trainMid.h < 14, `trem subindo a encosta (${JSON.stringify(ride.trainMid)})`);
        c.ok(ride.trainTop.walk && ride.trainTop.h === 16, `trem chega à estação do alto (${JSON.stringify(ride.trainTop)})`);
        c.ok(!ride.trainBottom.walk && ride.trainBottom.h === 0, `e desce de volta ao pé (${JSON.stringify(ride.trainBottom)})`);
        c.ok(ride.shuttle > 3, `sem passageiro, o trem vai e volta (${ride.shuttle.toFixed(1)} u)`);

        // CHEGAR LÁ EM CIMA vindo do mundo: a Estrada da Serra (zigue-zague escavado no paredão) sem paredão nem rampa forte, a cidade alcança
        // o platô por estradas transitáveis, e o BONDINHO do pé do morro sobe e desce
        const up = await page.evaluate(() => {
            const C = Corcovado, out = {};
            const stat = (e) => { let maxS = 0, cl = 0; for (let s = 0; s + 4 <= e.len; s += 4) { const a = RoadPlan.at(e, s), b = RoadPlan.at(e, s + 4); maxS = Math.max(maxS, Math.abs(Relief.at(b.x, b.z) - Relief.at(a.x, a.z)) / 4); if (CityGrid.obstaclesAround(a.x, a.z, 1).some((o) => o.cliff && a.x > o.x0 && a.x < o.x1 && a.z > o.z0 && a.z < o.z1)) cl++; } return { maxS, cl }; };
            const serra = RoadPlan.edges.filter((e) => e.name === 'Estrada do Morro do Vigia').map(stat);
            out.serra = { n: serra.length, maxS: +Math.max(...serra.map((q) => q.maxS)).toFixed(2), cliffs: serra.reduce((a, q) => a + q.cl, 0) };
            const P = C.serraPath(); out.foot = Math.round(Relief.at(P[0][0], P[0][1])); out.top = Math.round(Relief.at(...P[P.length - 1]));
            const okE = new Map(); for (const e of RoadPlan.edges) { const q = stat(e); okE.set(e, q.cl === 0 && q.maxS <= 1.05); }
            const start = RoadPlan.nodes.reduce((b, n) => (Math.hypot(n.x, n.z) < Math.hypot(b.x, b.z) ? n : b)), seen = new Set([start]), Q = [start];
            while (Q.length) { const n = Q.shift(); for (const a of n.arms) if (okE.get(a.e) && !seen.has(a.to)) { seen.add(a.to); Q.push(a.to); } }
            out.reach = RoadPlan.nodes.some((n) => seen.has(n) && Math.hypot(n.x - C.C.x, n.z - C.C.z) < 95);
            // bondinho
            const pl = game.player, g = game, A = C.CABLE.a, B = C.CABLE.b, go = () => { let n = 0; while (C.ride && n < 400) { C.update(0.25); n++; } };
            pl.walk = null; pl.onDeck = false; pl.deckH = 0; pl.frozen = false; pl.setVisible(true);
            pl.teleport(new BABYLON.Vector3(A[0] + 5, 0, A[1]));
            out.cablePrompt = /Bondinho/.test(C.prompt(g));
            g.inventory.cash = 100; C.interact(g); out.cableFare = 100 - g.inventory.cash; out.cableRiding = !!C.ride && pl.frozen;
            for (let i = 0; i < 40; i++) C.update(0.25); out.cableMid = Math.round(Relief.at(pl.position.x, pl.position.z) + (pl.deckH || 0));
            go(); out.cableTop = { d: +Math.hypot(pl.position.x - B[0], pl.position.z - B[1]).toFixed(1), h: Math.round(Relief.at(pl.position.x, pl.position.z)), walk: !!pl.walk, frozen: !!pl.frozen };
            out.cableDownPrompt = /descer/.test(C.prompt(g)); C.interact(g); go();
            out.cableBottom = { d: +Math.hypot(pl.position.x - A[0], pl.position.z - A[1]).toFixed(1), h: Math.round(Relief.at(pl.position.x, pl.position.z)) };
            return out;
        });
        c.ok(up.serra.n >= 1 && up.serra.cliffs === 0 && up.serra.maxS < 0.3, `Estrada da Serra com rampa de rua de verdade (máx. ${Math.round(up.serra.maxS * 100)}%; ${up.serra.cliffs} trechos de paredão)`);
        c.ok(up.foot < 20 && up.top > 280, `a serra vai do pé (${up.foot} m) ao platô (${up.top} m)`);
        c.ok(up.reach, 'da cidade ao platô do Cristo por estradas transitáveis (sem paredão, rampa ≤ 1,05)');
        c.ok(up.cablePrompt && up.cableFare === 20 && up.cableRiding, `bondinho no pé do morro: E sobe (R$ ${up.cableFare})`);
        c.ok(up.cableMid > 30 && up.cableTop.d < 10 && up.cableTop.h > 280 && !up.cableTop.walk && !up.cableTop.frozen, `bondinho chega ao platô (a cabine a ${up.cableMid} m de altitude no meio; ${JSON.stringify(up.cableTop)})`);
        c.ok(up.cableDownPrompt && up.cableBottom.d < 10 && up.cableBottom.h < 20, `e desce de volta ao pé (${JSON.stringify(up.cableBottom)})`);

        // no quadro: o mirante com o Cristo; no mapa: o complexo
        const px = await page.evaluate(async () => {
            const pl = game.player, C = Corcovado, top = C.W(2, -12);
            pl.teleport(new BABYLON.Vector3(top[0], 0, top[1])); pl.enterWalk(C.net, top[0], top[1], 18);
            game.dayNight.hour = 12; game.dayNight.apply();
            for (let i = 0; i < 8; i++) await new Promise((res) => setTimeout(res, 150));
            const statue = game.scene.getMeshByName('cristoRedentor');
            const active = game.scene.getActiveMeshes().data.includes(statue);
            const cv = document.createElement('canvas'); cv.width = cv.height = 64;
            const g = cv.getContext('2d');
            MapRenderer.drawView(g, 64, 64, C.C.x, C.C.z - 8, 4, { budget: 1e4 });
            const d = g.getImageData(32, 32, 1, 1).data;
            return { active, map: [d[0], d[1], d[2]], camY: game.camera.focus.z - pl.position.z };
        });
        c.ok(px.active, 'o Cristo está no quadro de quem está no mirante');
        c.ok(px.map[0] > 180 && px.map[1] > 170, `no mapa, o piso claro do mirante (${px.map})`);
        // ligado ao jogo: o café do terraço vende (só lá em cima), turistas no mirante de dia, o Cristo iluminado à noite, turistas no portão
        const life = await page.evaluate(() => {
            const g = game, pl = g.player, C = Corcovado, out = {}, cafe = Stands.list.find((s) => s.id === 'cafe_corcovado');
            g.dayNight.hour = 12; g.dayNight.apply();
            pl.walk = null; pl.onDeck = false; pl.deckH = 0; pl.teleport(new BABYLON.Vector3(cafe.x - 3, 0, cafe.z - 2));
            out.ground = Stands.prompt(g);
            pl.enterWalk(C.net, cafe.x - 3, cafe.z - 2, 11); pl.position.x = cafe.x - 3; pl.position.z = cafe.z - 2;
            out.terrace = /Café do Morro do Vigia/.test(Stands.prompt(g));
            g.inventory.cash = 50; Stands.interact(g); out.bought = Stands.buy(g, 'cafe') && g.inventory.cash === 45;
            if (Stands._p && Stands._p.open && Stands._p.close) Stands._p.close();
            const top = C.W(4, -12); pl.teleport(new BABYLON.Vector3(top[0], 0, top[1])); pl.enterWalk(C.net, top[0], top[1], 18); g.camera.snapTo(pl.position);
            for (let i = 0; i < 3; i++) C.update(0.5);
            out.tourists = C._tour ? C._tour.filter((a) => a.mesh.isEnabled() && Math.abs(a.mesh.position.y - C.H - 0.5) < 0.01).length : 0;
            const em = () => C._wb.mats.cristoRedentor.emissiveColor.r;
            const day = em(); g.dayNight.hour = 22; g.dayNight.apply(); for (let i = 0; i < 3; i++) C.update(0.5);
            out.lit = [day, em()]; out.touristsNight = C._tour ? C._tour.length : 0;
            g.dayNight.hour = 12; g.dayNight.apply();
            const gate = C.W(-8, -71); out.region = RegionMap.classify(gate[0], gate[1]).regionId; out.who = [0, 0.3, 0.6, 0.9].map((r) => Archetypes.pick(out.region, 12, r));
            pl.walk = null; pl.onDeck = false; pl.deckH = 0;
            return out;
        });
        c.ok(!life.ground && life.terrace && life.bought, 'o café do terraço vende (só para quem está no terraço)');
        c.eq(life.tourists, 8, 'turistas no mirante do Cristo, de dia');
        c.ok(life.lit[1] > life.lit[0] + 0.3 && life.touristsNight === 0, `à noite o Cristo é iluminado (${life.lit.map((v) => v.toFixed(2))}) e os turistas vão embora`);
        c.ok(life.region === 18 && life.who.includes('tourist'), `movimento de turistas no portão (região ${life.region}: ${life.who})`);
        c.noErrors(errors, 'Morro do Vigia');
        await close();
    },
};
