// FÍSICA DOS IMPACTOS (combat/Impact.js, PhysRagdoll — docs/impactos.md): o corpo recebe MOMENTO, não uma velocidade inventada.
//   • bala: Δv do centro de massa = √(2mE) ÷ massa do corpo, por calibre; o corpo morto também leva bala;
//   • golpe: Δv = J ÷ massa; quem cai é o pontapé forte, não o jab;
//   • atropelamento: o carro (Havok) bate no corpo; a distância fica na faixa da fórmula de Searle e o carro segue andando;
//   • moto: o piloto sai com a velocidade que a moto tinha;
//   • nenhum clipe de arremesso (flail, tumble, hurt).
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'impactos',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, { query: 'gfx=low', width: 480, height: 270 });
        page.setDefaultTimeout(0);
        const r = await page.evaluate(async () => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; if (game.autoQuality) game.autoQuality.off = true;
            const pl = game.player, O = { gun: [], blow: [], car: [] }, clips = new Set();
            pl.invulnerable = true;
            game.scene.getEngine().stopRenderLoop();
            let pre = null, pos = null;
            const step = async (n, f) => {
                for (let i = 0; i < n; i++) {
                    game._update(1 / 60); if (pre) pre(); game.scene.render(); if (pos) pos();
                    if (pl.actor.clip) clips.add(pl.actor.clip.name);
                    if (f && f() === false) break;
                    if (i % 8 === 0) await new Promise((q) => setTimeout(q, 2));
                }
            };
            const C = CityGrid.center(); let best = { L: 0 };
            for (let k = 0; k < 600 && best.L < 60; k++) {
                const x = C.x + (Math.random() - 0.5) * 300, z = C.z + (Math.random() - 0.5) * 300; let L = 0;
                while (L < 60 && MapGeo.isLand(x + L, z) && [0, 1.5, -1.5].every((d) => !CityGrid.blockedAt(x + L, z + d))) L++;
                if (L > best.L) best = { x, z, L };
            }
            const X = best.x + 15, Z = best.z;
            const reset = async () => {
                pre = pos = null;
                if (pl.rag) { if (pl.rag.phys) pl.rag.phys.dispose(); pl.rag.phys = null; pl.rag._finish(false); }
                pl._runCd = 0; pl.actor._ragPose = null; pl.teleport(new BABYLON.Vector3(X, 0, Z)); pl.root.rotation.y = 0; pl.actor.play('idle', 'none', { restart: true });
                await step(25);
            };
            const com = (I) => {
                let m = 0; const v = [0, 0, 0], q = [0, 0, 0], l = new BABYLON.Vector3();
                for (const P of I.parts) { const M = P.body.getMassProperties().mass; P.body.getLinearVelocityToRef(l); m += M; v[0] += M * l.x; v[1] += M * l.y; v[2] += M * l.z; const p = P.node.position; q[0] += M * p.x; q[1] += M * p.y; q[2] += M * p.z; }
                return { m, v: v.map((a) => a / m), q: q.map((a) => a / m) };
            };
            const floor = () => Combat.groundOf(pl, pl.position.x, pl.position.z) + Combat.levelOf(pl);
            await reset(); await step(30);
            for (const k of ['pistol', 'revolver', 'rifle']) {
                await reset();
                const J = Impact.bullet(Weapons[k]);
                pl.ragdoll({ dx: 1, dz: 0, power: 0, kind: 'collapse', imp: { J: { x: J, y: 0, z: 0 }, at: { x: X - 0.15, y: floor() + 1.25, z: Z } } });
                const I = pl.actor._ragInst; if (!I) { O.gun.push({ k, none: PhysRagdoll.stats.lastWhy }); continue; }
                const a = com(I);
                O.gun.push({ k, J, want: J / a.m, got: a.v[0] });
            }
            // o corpo morto leva um tiro de verdade
            {
                await step(60);
                const I = pl.actor._ragInst, p = I && I.parts.length ? I.parts[1].node.position : null;
                if (p) {
                    const a = com(I).v[0], W = Weapons.rifle, b = game.combat.bullets[0];
                    Object.assign(b, { on: true, owner: 'police', ref: {}, x: p.x - 0.8, y: p.y, z: p.z, px: p.x - 0.8, py: p.y, pz: p.z, follow: false, rel: 0, vx: 120, vy: 0, vz: 0, dirx: 1, diry: 0, dirz: 0, dmg: 1, left: 50, trav: 0, p: Impact.bullet(W) });
                    const T = game.combat._collectTargets; game.combat._collectTargets = () => [];
                    game.combat.update(1 / 60); game.combat._collectTargets = T;
                    O.corpse = { on: b.on, dv: com(I).v[0] - a, want: Impact.bullet(W) / com(I).m };
                }
            }
            for (const k of ['punchL', 'kick', 'roundhouse']) {
                await reset();
                const B = Impact.strikeAt(Melee[k], 1, 0, pl.position, floor()), J = Math.hypot(B.J.x, B.J.y, B.J.z);
                pl.ragdoll({ dx: 1, dz: 0, power: 2, imp: B, vel: { x: 0, z: 0 } });
                const I = pl.actor._ragInst; if (!I) { O.blow.push({ k, none: PhysRagdoll.stats.lastWhy }); continue; }
                const a = com(I); O.blow.push({ k, J, want: J / a.m, got: Math.hypot(...a.v) });
            }
            // o carro
            const car = game.vehicleManager.vehicles.filter((v) => v.body && v.phys && !v.wrecked && !v.isBike && !v.isBoat && (v.spec.bodyH || 0.8) < 1).sort((a, b) => Math.abs(a.spec.mass - 1100) - Math.abs(b.spec.mass - 1100))[0];
            for (const v of [10, 15]) {
                car.body.position.x = X - 30; car.phys.disablePreStep = false; await step(1);
                await reset();
                const b = car.phys, y = 0.6 + Relief.at(X - 9, Z); let vc = v, after = [];
                b.disablePreStep = false; car.body.position.set(X - 9, y, Z); car.body.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(Math.PI / 2, 0, 0); b.setLinearVelocity(BABYLON.Vector3.Zero()); await step(1); b.disablePreStep = true;
                // (a velocidade do carro é a que o passo da física deixou — a IA do trânsito mexeria nela —, menos o freio de 7 m/s² depois do toque)
                pos = () => { if (!pl.rag) return; const u = b.getLinearVelocity().x; after.push(u); vc = Math.max(0, u - 7 / 60); };
                pre = () => { b.setLinearVelocity(new BABYLON.Vector3(vc, Math.min(0, b.getLinearVelocity().y), 0)); b.setAngularVelocity(BABYLON.Vector3.Zero()); };
                await step(90, () => !pl.rag);
                const I = pl.actor._ragInst;
                if (!I) { O.car.push({ v, none: pl.rag ? PhysRagdoll.stats.lastWhy : 'não pegou' }); continue; }
                const a = com(I); let z = a, top = 0;
                await step(330, () => { const J = pl.actor._ragInst; if (!J || !J.parts.length) return false; z = com(J); top = Math.max(top, Math.hypot(z.v[0], z.v[2])); });
                const mu = Config.ragdoll.phys.friction, s = v * v / (2 * mu * 9.81);
                O.car.push({ v, kg: car.spec.mass, d: Math.hypot(z.q[0] - a.q[0], z.q[2] - a.q[2]), lo: s / (1 + mu * mu), hi: s, top, keep: after[12] });
            }
            pre = pos = null;
            // a moto: o piloto segue com a velocidade de antes
            const bike = game.vehicleManager.vehicles.find((v) => v.isBike && v.riderVariant != null && !v.wrecked);
            if (bike) {
                const n = game.casualties.length; let got = null; const f = Vehicle.onThrow; Vehicle.onThrow = (...a) => { got = a[6]; };
                const u = bike.velocity; bike.throwRider(1, 0, 9, 'crash', { x: u.x + 12, y: 0, z: u.z }); Vehicle.onThrow = f;
                O.bike = { x: got && got.x - u.x };
            }
            // ... e voa de verdade, com o corpo físico, de cima do banco (não basta pedir a velocidade)
            const fly = game.vehicleManager.vehicles.find((v) => v.isBike && v !== bike && v.riderVariant != null && !v.wrecked && v.phys);
            if (fly) {
                await reset(); pl.teleport(new BABYLON.Vector3(X - 5, 0, Z - 6)); game.camera.manual = true; game.camera.manYaw = game.camera.yaw = 0;      // (a moto na frente da câmera: fora dela ninguém tem corpo físico)
                const put = () => { fly.phys.disablePreStep = false; fly.body.position.set(X - 9, 0.6 + Relief.at(X - 9, Z), Z); fly.body.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(Math.PI / 2, 0, 0); fly.phys.setLinearVelocity(BABYLON.Vector3.Zero()); };
                put(); await step(1); fly.phys.disablePreStep = true;
                await step(150, () => fly.riderVariant != null && !(fly.visual.rider && Char3D.shownOf(fly.visual.rider)));
                if (fly.riderVariant != null) {
                    put(); await step(1); const x0 = fly.position.x, n = game.casualties.length, th = RoadRage.onThrow; RoadRage.onThrow = () => false;
                    fly.throwRider(1, 0, 9, 'crash', { x: 12, y: 0, z: 0 }); RoadRage.onThrow = th;
                    const c = game.casualties[n]; let phys = false; await step(150, () => { if (c && c.rag && c.rag.phys) phys = true; });
                    if (c) O.fly = { phys, why: PhysRagdoll.stats.lastWhy, d: c.position.x - x0 };
                }
            }
            O.falls = { jab: Impact.falls(Impact.strike(Melee.punchL)), g9: Impact.dv(Impact.bullet(Weapons.pistol)) };
            O.clips = [...clips].filter((k) => /^(flail|tumble|hurt)/.test(k));
            return O;
        });
        c.note(JSON.stringify(r));
        for (const g of r.gun) c.ok(!g.none && Math.abs(g.got - g.want) < 0.012, `${g.k}: ${g.none || `${g.J.toFixed(2)} N·s → ${(g.got * 100).toFixed(1)} cm/s (esperado ${(g.want * 100).toFixed(1)})`}`);
        c.ok(r.gun[0].J < r.gun[1].J, 'o .357 empurra mais que a 9 mm');
        c.ok(r.corpse && !r.corpse.on && Math.abs(r.corpse.dv - r.corpse.want) < 0.03, `o corpo morto também leva a bala (${JSON.stringify(r.corpse)})`);
        for (const g of r.blow) c.ok(!g.none && Math.abs(g.got - g.want) < 0.06, `${g.k}: ${g.none || `${g.J.toFixed(0)} N·s → ${g.got.toFixed(2)} m/s (esperado ${g.want.toFixed(2)})`}`);
        c.ok(!r.falls.jab && r.falls.g9 < 0.05, 'jab não derruba ninguém e bala não arremessa');
        // (+1,5 m: o trecho em que o corpo vai em cima do capô, junto com o carro — a fórmula conta a partir da projeção. Varia com o modelo que calhou)
        for (const g of r.car) c.ok(!g.none && g.d > g.lo * 0.6 && g.d < g.hi * 1.3 + 1.5 && g.keep > g.v * 0.7, g.none ? `carro a ${g.v}: ${g.none}` : `carro de ${g.kg} kg a ${g.v} m/s: ${g.d.toFixed(1)} m (Searle ${g.lo.toFixed(1)}–${g.hi.toFixed(1)}), pico ${g.top.toFixed(1)} m/s, o carro segue a ${g.keep.toFixed(1)}`);
        if (r.bike) c.ok(Math.abs(r.bike.x - 12) < 0.01, 'o piloto sai com a velocidade que a moto tinha');
        if (r.fly) c.ok(r.fly.phys && r.fly.d > 5 && r.fly.d < 20, `o piloto voa da moto a 12 m/s com o corpo físico (${r.fly.phys}, ${r.fly.why}): ${r.fly.d.toFixed(1)} m`);
        c.eq(r.clips.join(), '', 'nenhum clipe de arremesso ou de golpe');
        c.noErrors(errors, 'impactos');
        await close();
    },
};
