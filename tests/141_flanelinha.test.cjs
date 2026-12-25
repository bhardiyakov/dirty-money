// O FLANELINHA DAS VAGAS DE RUA (world/ParkingZones.js, npc/ParkingGuards.js): os estacionamentos pintados nas ruas desertas, com muitos
// carros; ele no meio da rua, chamando e orientando; a cobrança de quem estacionou (até onde ele não estava à vista); pagar; não pagar e
// ter o carro da garagem riscado (à vista, salvo, e a funilaria tira); o bando que extorque; a briga; e ele saindo da frente do carro.
// SHOTS=<pasta> guarda fotos.
const { boot, gameWait, stepUntil } = require('./lib.cjs');

module.exports = {
    name: 'flanelinha',
    async run(ctx, c) {
        const { page, close, errors } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        const shot = async (name, view) => {
            if (!process.env.SHOTS) return;
            await page.evaluate((v) => { window.__view = v; }, view);
            await page.waitForTimeout(3500);
            await page.screenshot({ path: `${process.env.SHOTS}/flanelinha_${name}.png` });
            await page.evaluate(() => { window.__view = null; });
        };
        await page.evaluate((shots) => {
            Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 14; game.dayNight.apply();
            const L = ParkingZones.list, Z = (window.__Z = L.find((q) => /residencial|suburbio/.test(Population.kindAt(q.x, q.z)) && q.slots.length > 7));
            window.__at = (x, z) => { game.player.teleport(new BABYLON.Vector3(x, 0, z)); game.camera.snapTo(game.player.position); };
            window.__guard = () => ParkingGuards.crew.get(Z.id);
            window.__in = (car) => { car.setControlled(true); car.parkBrake = false; car.engineDead = false; car.hotwire = 0; game.activeCar = car; game.mode = 'car'; game.player.setVisible(false); };
            window.__out = () => { const c = game.activeCar; c.body.physicsBody && c.body.physicsBody.setLinearVelocity(BABYLON.Vector3.Zero()); game._leaveVehicle(); };
            window.__free = () => ParkingZones.freeSlots(game, Z)[0];
            window.__own = () => {                                               // um carro da garagem, parado na vaga livre
                const S = __free(), G = Garage.byId('safehouse'), rec = Garage.add({ model: 'sedan_medio', paint: 4, hp: 1, fuel: 1, mods: {}, bought: true, paid: 100 }, G);
                const car = Garage.spawnCar(game, 'sedan_medio', 4, S.x, S.z, S.h);
                car.ownedRec = rec; rec._car = car; return (window.__car = car);
            };
            __at(Z.ox - Z.tx * 12, Z.oz - Z.tz * 12);
            if (!shots) return;
            const cam = game.scene.activeCamera, k = new BABYLON.FreeCamera('shot', cam.position.clone(), game.scene); k.fov = 0.9; k.minZ = 0.1; k.layerMask = cam.layerMask;
            game.scene.onBeforeRenderObservable.add(() => {
                const v = typeof window.__view === 'string' ? new Function('return ' + window.__view)() : window.__view; if (!v) return;
                const y = Relief.at(v[3], v[5]); game.scene.activeCamera = k; k.position.set(v[0], v[1] + y, v[2]); k.setTarget(new BABYLON.Vector3(v[3], v[4] + y, v[5]));
            });
        }, !!process.env.SHOTS);

        // ---------------------------------------------------------------- os estacionamentos
        const Z = await page.evaluate(() => {
            const L = ParkingZones.list, quiet = L.filter((q) => /residencial|suburbio|industrial/.test(Population.kindAt(q.x, q.z))).length;
            const bad = L.flatMap((q) => q.slots).filter((s) => { const q = L.find((o) => o.slots.includes(s)), v = q && Math.abs(ParkingZones.local(q, s.x, s.z).v); return !q || !RoadNet.stands(q.e).some((b) => Math.abs(Math.abs(b.r) - v) < 0.3); }).length;
            return { n: L.length, quiet, bad, free: Math.min(...L.map((q) => q.slots.filter((s) => !s.busy).length)), signs: StreetDetail.signs.filter((s) => s.kind === 'estac').length, poi: CityGrid.pois.filter((p) => p.type === 'parking').length };
        });
        c.ok(Z.n >= 20 && Z.quiet >= Z.n * 0.5 && Z.poi === Z.n && Z.signs >= Z.n, `estacionamentos de rua, a maioria em rua deserta, com placa e no mapa (${JSON.stringify(Z)})`);
        c.ok(Z.bad === 0 && Z.free >= 2, `todas as vagas na faixa de estacionamento da rua, e sempre sobra vaga (${Z.bad} fora)`);
        await gameWait(page, 3, 60000);                                         // (quadros de verdade: a câmera decide o que está fora da tela)
        c.ok(await stepUntil(page, () => __guard() && ParkingZones.cars.length > 3, null, 20), 'os carros parados e o flanelinha aparecem');
        const G = await page.evaluate(() => { const S = __guard(), p = S.npc.position, r = RoadPlan.nearestRoadPoint(p.x, p.z, 12), busy = __Z.slots.filter((s) => s.busy).length, full = __Z.slots.filter((s) => ParkingZones.taken(game, s)).length; return { d: r.d, w: r.edge.w, vest: !!S.npc.actor._flanelinha, clip: S.anim(0).clip, busy, full }; });
        c.ok(G.d < 1.2 && G.vest && G.clip === 'fl_chama', `no meio da rua, de colete, chamando com os braços (${JSON.stringify(G)})`);
        c.ok(G.full >= Math.min(G.busy, 5), `muitos carros parados (${G.full}/${G.busy} das vagas ocupáveis)`);
        await page.evaluate(() => { const p = __guard().npc.position; if (Math.hypot(p.x - game.player.position.x, p.z - game.player.position.z) > 30) __at(p.x - __Z.tx * 18, p.z - __Z.tz * 18); });      // (a vaga sorteada pode ser a última do trecho; ele grita para quem está a menos de 40 m)
        await page.evaluate(() => { window.__said = []; const o = Bubbles.say.bind(Bubbles); Bubbles.say = (a, t, k) => { __said.push(t); return o(a, t, k); }; });
        c.ok(await stepUntil(page, () => __said.some((t) => /TEM VAGA|ENCOSTA AQUI/.test(t)), null, 30), 'grita que tem vaga');
        await shot('chama', '(() => { const S = __guard(), p = S.npc.position; return [p.x - __Z.tx * 6, 2, p.z - __Z.tz * 6, p.x, 1.1, p.z]; })()');

        // ---------------------------------------------------------------- orienta quem vem dirigindo
        await page.evaluate(() => {
            const car = __own(), S = window.__S = __free() || __guard().slot; window.__slot0 = { x: car.position.x, z: car.position.z, h: Math.atan2(car.fwd ? car.fwd.x : 0, 1) };
            const q = { ...ParkingZones.taken && __Z.slots.find((s) => ParkingZones.taken(game, s) === car) }; window.__S = q;
            const u = 12; car.teleport(q.x - q.dx * u - q.dz * 3.2, q.z - q.dz * u + q.dx * 3.2, q.h); __in(car); car.parkBrake = true;
        });
        c.ok(await stepUntil(page, () => { const S = __guard(); return S && S.guiding && S.npc._freeV === 0 && S.anim(0).clip === 'fl_vem'; }, null, 15), 'orienta a manobra com as mãos');
        const near = await page.evaluate(() => { const S = __guard(), p = S.npc.position, C = __car.position, g = ParkingGuards._glow; return { ahead: (p.x - C.x) * S.slot.dx + (p.z - C.z) * S.slot.dz, mark: !!(g && g._on) }; });
        c.ok(near.ahead > 4 && near.mark, `à frente do carro, com a vaga marcada no chão (${JSON.stringify(near)})`);
        await shot('orienta', '(() => { const p = __car.position, S = __S; return [p.x - S.dx * 6.5 - S.dz * 1.5, 3.4, p.z - S.dz * 6.5 + S.dx * 1.5, S.x + S.dx * 4 - S.dz * 2, 0.6, S.z + S.dz * 4 + S.dx * 2]; })()');

        // ---------------------------------------------------------------- estacionou: cobra; pagar resolve
        const park = () => page.evaluate(() => { const S = __S, c = __car; if (game.mode !== 'car') __in(c); c._vaga = null; c.teleport(S.x, S.z, S.h); for (let i = 0; i < 4; i++) game._update(0.05); });      // (the game has to see you at the wheel first: on a busy machine no frame runs between two evaluates)
        await park();
        await stepUntil(page, () => __car.speed < 0.3, null, 3);
        await page.evaluate(() => { game.inventory.cash = 100; __out(); });
        c.ok(await stepUntil(page, () => ParkingGuards.bill && ParkingGuards.bill.phase === 'ask' && !!ParkingGuards.asking(game) && /pagar/.test(game._promptHtml), null, 20), 'desceu do carro: ele vem cobrar');
        await shot('cobra', '(() => { const p = ParkingGuards.bill.guard.npc.position, P = game.player.position, c = __car.position, S = __S, k = (P.x - c.x) * S.dz - (P.z - c.z) * S.dx > 0 ? 1 : -1, x = (P.x + p.x) / 2, z = (P.z + p.z) / 2; return [x + S.dz * k * 3.4 - S.dx * 1.6, 1.8, z - S.dx * k * 3.4 - S.dz * 1.6, x, 1.1, z]; })()');
        const ask = await page.evaluate(() => { const h = game._promptHtml, a = TouchControls._parse(h).map((q) => q.key + ':' + q.label), v = ParkingGuards.bill.price; game._interact(); return { a, v, cash: game.inventory.cash, bill: !!ParkingGuards.bill, paid: __car._vaga.paid }; });
        c.ok(ask.cash === 100 - ask.v && !ask.bill && ask.paid && ask.a.length === 2, `paga com E e acabou; no celular viram dois botões (${JSON.stringify(ask)})`);

        // ---------------------------------------------------------------- não pagou: o carro da garagem fica riscado
        await stepUntil(page, () => __guard() && __guard().phase === 'guard', null, 20);
        await page.evaluate(() => { ParkingGuards.force = 'scratch'; });
        await park(); await stepUntil(page, () => __car.speed < 0.3, null, 3);
        await page.evaluate(() => __out());
        await stepUntil(page, () => ParkingGuards.asking(game), null, 26);
        const no = await page.evaluate(() => { game.input.consumePress('c'); ParkingGuards.refuse(game); const S = __guard(); __at(__car.position.x - __Z.tx * 26, __car.position.z - __Z.tz * 26); return { ph: S && S.phase, keyed: !!__car.keyed }; });
        c.ok(no.ph === 'wait' && !no.keyed, `recusou: ele disfarça, ainda não fez nada (${JSON.stringify(no)})`);
        c.ok(await stepUntil(page, () => __car.keyed, null, 45), 'virou as costas: risca a lataria');
        const kept = await page.evaluate(() => { const s = Garage.serialize(), r = s.cars.find((q) => q.uid === __car.ownedRec.uid); __car._refreshLook(); return { rec: r && r.keyed, vis: __car.visual.keyed, hp: +__car.hpFrac.toFixed(2) }; });
        c.ok(kept.rec && kept.vis && kept.hp >= 0.9, `o arranhão aparece e vai no jogo salvo (${JSON.stringify(kept)})`);
        await page.evaluate(() => { const p = __car.position; __at(p.x + __S.dz * -2.6, p.z + __S.dx * 2.6); });
        await stepUntil(page, () => !__car._keyNote, null, 5);
        await shot('riscado', '(() => { const p = __car.position, S = __S; return [p.x - S.dz * 3.6 - S.dx * 1.4, 1.7, p.z + S.dx * 3.6 - S.dz * 1.4, p.x, 0.75, p.z]; })()');
        c.ok(await page.evaluate(() => { CarCare.fix(__car, 'body'); __car._refreshLook(); return !__car.keyed && !__car.visual.keyed; }), 'a funilaria tira o arranhão');

        // ---------------------------------------------------------------- numa rua da área, sem ele à vista
        const area = await page.evaluate(() => {
            ParkingGuards.force = 'none'; ParkingGuards.stats.asked = 0;
            for (const Z of ParkingZones.list) for (let a = 0; a < 6.28; a += 0.2) for (const r of [35, 45, 55]) {
                const n = RoadPlan.nearestRoadPoint(Z.x + Math.sin(a) * r, Z.z + Math.cos(a) * r, 12);
                if (!n || n.edge === Z.e || !/city|isl/.test(n.edge.cls)) continue;
                const b = RoadNet.stands(n.edge)[0]; if (!b) continue;
                const x = n.x + n.tz * b.r, z = n.z - n.tx * b.r;
                if (ParkingZones.areaAt(x, z) !== Z || CityGrid.intersectionNear(x, z, 12) || !game.traffic._clear(x, z, 5)) continue;
                __in(__car); __car._vaga = null; Z.cool = 99; window.__Z2 = Z; __car.teleport(x, z, Math.atan2(n.tx, n.tz)); game.camera.snapTo(__car.position); return { id: Z.id, x: x | 0, z: z | 0 };
            }
            return null;
        });
        await stepUntil(page, () => __car.speed < 0.3, null, 4);
        await page.evaluate(() => { window.__none = !ParkingGuards.crew.get(__Z2.id); __out(); });
        c.ok(area && await stepUntil(page, () => ParkingGuards.stats.asked === 1, null, 28) && await page.evaluate(() => __none), `estacionou na área sem ninguém à vista: um aparece e cobra (${JSON.stringify(area)})`);
        await page.evaluate(() => { ParkingGuards.refuse(game); });

        // ---------------------------------------------------------------- sai da frente do carro que não freia (com a física de verdade)
        await page.evaluate(() => { const Z = __Z; Z.cool = 0; __at(Z.ox - Z.tx * 12, Z.oz - Z.tz * 12); });
        await stepUntil(page, () => __guard() && __guard().phase === 'guard' && __guard().npc._freeV === 0, null, 20);
        await page.evaluate(() => { const n = __guard().npc, p = n.position, Z = __Z; window.__hp = n.hp; window.__n = n; window.__car = Garage.spawnCar(game, 'sedan_medio', 2, p.x - Z.tx * 16, p.z - Z.tz * 16, Math.atan2(Z.tx, Z.tz)); __in(__car); __car.teleport(p.x - Z.tx * 16, p.z - Z.tz * 16, Math.atan2(Z.tx, Z.tz)); window.__push = 40; const o = game._update.bind(game); game._update = (dt) => { if (__push-- > 0) __car.body.physicsBody.setLinearVelocity(new BABYLON.Vector3(Z.tx * 11, 0, Z.tz * 11)); return o(dt); }; });
        await gameWait(page, 2.2, 60000);
        const dg = await page.evaluate(() => ({ hp: __n.hp === __hp, alive: __n.alive, rag: !!__n.rag, past: (__car.position.x - __n.position.x) * __Z.tx + (__car.position.z - __n.position.z) * __Z.tz }));
        c.ok(dg.hp && dg.alive && !dg.rag && dg.past > -4, `pula para fora da frente do carro (${JSON.stringify(dg)})`);

        // ---------------------------------------------------------------- o bando: extorque, e recusar vira briga
        const gang = async () => {
            await stepUntil(page, () => __guard() && __guard().phase === 'guard' && ParkingGuards.all.size === 1, null, 40);
            await page.evaluate(() => { ParkingGuards.force = 'gang'; });
            await park(); await stepUntil(page, () => __car.speed < 0.3, null, 3);
            await page.evaluate(() => __out());
            await stepUntil(page, () => ParkingGuards.asking(game), null, 20);
            await page.evaluate(() => ParkingGuards.refuse(game));
            return stepUntil(page, () => ParkingGuards.bill && ParkingGuards.bill.phase === 'gang' && ParkingGuards.bill.round, null, 30);
        };
        c.ok(await gang(), 'recusou: o bando vem e cerca você');
        await stepUntil(page, () => [...ParkingGuards.all].every((S) => Math.hypot(S.npc.position.x - game.player.position.x, S.npc.position.z - game.player.position.z) < 3), null, 8);
        await shot('bando', '(() => { const P = game.player.position; return [P.x - __Z.tx * 5.5, 3.2, P.z - __Z.tz * 5.5, P.x, 0.9, P.z]; })()');
        const ex = await page.evaluate(() => { const B = ParkingGuards.bill, v = B.price, n = ParkingGuards.all.size; game.inventory.cash = 1000; ParkingGuards.interact(game); return { v, n, cash: game.inventory.cash, bill: !!ParkingGuards.bill }; });
        c.ok(ex.n === 3 && ex.v >= 60 && ex.cash === 1000 - ex.v && !ex.bill, `três deles pedem muito mais; pagou, abrem caminho (${JSON.stringify(ex)})`);
        c.ok(await gang(), 'de novo o bando');
        await page.evaluate(() => { game.player.invulnerable = false; game.player.hp = game.player.maxHp = 1000; ParkingGuards.refuse(game); });
        c.ok(await stepUntil(page, () => game.player.hp < 1000, null, 25), 'recusou o bando: apanha');
        await page.evaluate(() => { game.player.invulnerable = true; for (const S of [...ParkingGuards.all]) S.npc.takeDamage(S.npc.hp * 0.8, game.player.position, 'player', null, 'punch'); });
        c.ok(await stepUntil(page, () => !ParkingGuards.bill && ParkingGuards.all.size === 0, null, 40), 'bateu neles: levam a pior e fogem, e voltam a ser pedestres');

        await page.evaluate(() => { game.dayNight.hour = 3; });
        c.ok(await stepUntil(page, () => ParkingGuards.all.size === 0, null, 25), 'de madrugada vai para casa');
        c.noErrors(errors, 'flanelinha');
        await close();
    },
};
