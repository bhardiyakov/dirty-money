// DESFECHOS (combat/Injury.js, NPC._survives/_knockOut/hitDown, Config.injury.outcome; docs/combate-arcade.md, "Desfechos"):
//   • pela causa, quem zera a vida APAGA (ko), fica AGONIZANDO (agony) ou MORRE NA HORA (dead): cabeça, muitos tiros, atropelamento
//     forte, batida fatal → morre; soco/paulada → apaga; tiro na perna/raspão → agoniza (nunca morre na hora); atropelamento leve → apaga
//     ou agoniza;
//   • APAGADO não sangra e ACORDA sozinho (levanta, volta à navegação e foge); AGONIZANDO sangra (Resgate), se contorce (Flinch.writhe);
//   • CAÍDO E VIVO é alvo: a bala pega o corpo deitado (o tranco físico — Ragdoll 'jolt'), mais tiros matam (onKill, sem soltar o
//     dinheiro de novo); o golpe de mãos perto de alguém caído vira CHUTE, que empurra o corpo e acaba de matar.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'desfechos',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            game.player.invulnerable = true;
            const C = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3));
        });
        await gameWait(page, 2, 400000);

        // ------------------------------------------------------------------ a tabela, pela causa
        const t = await page.evaluate(() => {
            const N = 400, run = (kind, impact, shot, hp = -5, gun = 0) => {
                const o = { dead: 0, ko: 0, agony: 0 };
                for (let i = 0; i < N; i++) o[Injury.outcome({ hp, _shot: shot, _gunHits: gun ? { n: gun, left: 5 } : null }, kind, impact)]++;
                return o;
            };
            return {
                head: run('gun', null, { head: true, region: 'head' }),
                many: run('gun', null, { region: 'chest' }, -5, 4),
                leg: run('gun', null, { region: 'leg' }),
                chest: run('gun', null, { region: 'chest' }),
                punch: run('punch', null, null),
                bat: run('swing', null, null),
                stab: run('stab', null, null),
                runL: run(null, { power: 4.5 }, null),
                runM: run(null, { power: 9 }, null),
                runH: run(null, { power: 14 }, null),
                crash: run(null, { power: 10, kind: 'eject' }, null),
                crashH: run(null, { power: 17, kind: 'eject' }, null),
                over: run('punch', null, null, -60),
                knockL: (() => { let k = 0; for (let i = 0; i < N; i++) if (Injury.knock({ power: 10 })) k++; return k / N; })(),
                knockS: (() => { let k = 0; for (let i = 0; i < N; i++) if (Injury.knock({ power: 6 })) k++; return k / N; })(),
            };
        });
        const f = (o) => `morre ${o.dead} · apaga ${o.ko} · agoniza ${o.agony}`;
        for (const k of Object.keys(t)) if (typeof t[k] === 'object') c.note(`${k}: ${f(t[k])}`);
        c.ok(t.head.dead === 400 && t.many.dead === 400 && t.runH.dead === 400 && t.crashH.dead === 400 && t.over.dead === 400,
            'morre na hora: tiro na cabeça, muitos tiros em seguida, atropelamento forte, batida fatal, muito abaixo de zero');
        c.ok(t.punch.ko > 300 && t.punch.dead === 0 && t.bat.ko > 300 && t.bat.dead === 0, `soco e paulada APAGAM (soco: ${f(t.punch)})`);
        c.ok(t.leg.dead === 0 && t.leg.agony > 250, `tiro na perna: agonizando, nunca morre na hora (${f(t.leg)})`);
        c.ok(t.chest.dead > 50 && t.chest.ko > 50 && t.chest.agony > 50, `tiro no peito: os três (${f(t.chest)})`);
        c.ok(t.runL.dead === 0 && t.runL.ko > 100 && t.runL.agony > 100, `atropelamento leve: apaga ou agoniza (${f(t.runL)})`);
        c.ok(t.runM.agony > t.runM.dead && t.runM.agony > 100 && t.crash.ko + t.crash.agony > 300, `atropelamento e batida moderados: mais agonizando/apagado que morto (${f(t.runM)}; batida ${f(t.crash)})`);
        c.ok(t.knockL > 0.3 && t.knockS === 0, `pancada que não zerou a vida: o arremesso (10 m/s) às vezes derruba de vez (${(t.knockL * 100).toFixed(0)}%), a queda (6 m/s) nunca`);

        // ------------------------------------------------------------------ cenas de verdade
        // (um pedestre parado a 6 m do jogador, com linha de visada; a câmera nele)
        const pick = () => page.evaluate(() => {
            const g = game, P = g.player;
            const L = g.npcManager.npcs.filter((m) => m.alive && !m.rag && !m.free && m.index >= 0 && m.fsm.name !== 'SWIM' && !m.__used && !m.mugger)
                .sort((a, b) => (Char3D.shownOf(b.actor) ? 1 : 0) - (Char3D.shownOf(a.actor) ? 1 : 0) || Math.hypot(a.position.x - P.position.x, a.position.z - P.position.z) - Math.hypot(b.position.x - P.position.x, b.position.z - P.position.z));      // (com o boneco 3D à mostra primeiro)
            for (const t of L.slice(0, 12)) {
                for (let k = 0; k < 16; k++) {
                    const a = k * Math.PI / 8, x = t.position.x + Math.sin(a) * 6, z = t.position.z + Math.cos(a) * 6;
                    if (!MapGeo.hasLineOfSight(x, z, t.position.x, t.position.z) || !MapGeo.isLand(x, z)) continue;
                    t.__used = true; t.hp = t.maxHp;
                    t.fsm.setState({ name: 'TEST', update() {} });
                    if (t.nav && t.index >= 0) t.nav.crowd.agentGoto(t.index, t.nav.closestPoint(t.position));
                    P.teleport(new BABYLON.Vector3(x, 0, z));
                    P.root.rotation.y = Math.atan2(t.position.x - x, t.position.z - z);
                    window._t = t;
                    return t.id;
                }
            }
            return null;
        });
        const force = (o) => page.evaluate((o) => { window.__out = JSON.stringify(Config.injury.outcome); for (const k of Object.keys(Config.injury.outcome)) Config.injury.outcome[k] = o; }, o);
        const restore = () => page.evaluate(() => { Object.assign(Config.injury.outcome, JSON.parse(window.__out)); });

        // 1) APAGOU (soco): não sangra, não entra no Resgate e acorda sozinho
        let id = await pick();
        c.ok(id !== null, 'achou um pedestre com linha de visada');
        await gameWait(page, 0.4, 100000);
        const ko = await page.evaluate(() => {
            const t = window._t, P = game.player.position;
            t.takeDamage(t.hp + 1, { x: P.x, z: P.z }, 'player', null, 'punch');
            return { alive: t.alive, mode: t.downed && t.downed.mode, rescue: Rescue.list.has(t), writhe: !!t.actor._writhe, hp: t.hp, rag: !!t.rag };
        });
        // (pode estar desabando com o corpo físico: espera assentar)
        for (let i = 0; i < 30 && (await page.evaluate(() => !!window._t.rag)); i++) await gameWait(page, 0.2, 100000);
        const ko2 = await page.evaluate(() => { const t = window._t; return { mode: t.downed && t.downed.mode, rescue: Rescue.list.has(t), writhe: !!t.actor._writhe }; });
        c.ok(!ko.alive && ko2.mode === 'ko' && !ko2.rescue && !ko2.writhe, `o soco que zerou a vida APAGA: no chão, sem sangrar, fora do Resgate, parado (${ko2.mode})`);
        await page.evaluate(() => { window._t.downed.t = 0.3; });
        let woke = null;
        for (let i = 0; i < 40 && !woke; i++) {
            await gameWait(page, 0.25, 100000);
            woke = await page.evaluate(() => { const t = window._t; return t.alive ? { downed: !!t.downed, index: t.index, hp: t.hp, max: t.maxHp, st: t.fsm.name } : null; });
        }
        c.ok(woke && !woke.downed && woke.index >= 0 && woke.hp > 0 && woke.hp < woke.max, `e ACORDA sozinho: levanta, volta à navegação com parte da vida e foge (${woke ? `${woke.hp}/${woke.max}, ${woke.st}` : 'não acordou'})`);

        // 2) AGONIZANDO (tiro na perna): sangra (Resgate), se contorce; mais tiros (balas de verdade no corpo deitado) acabam de matar
        await force({ agony: 1 });
        id = await pick();
        await gameWait(page, 0.4, 100000);
        await page.evaluate(() => {
            const t = window._t, P = game.player.position;
            window.__kills = 0; window.__loot = 0;
            const ev = t.ctx.events, ok = ev.onKill, dl = game.pickups.dropLoot.bind(game.pickups);
            if (!ev.__w) { ev.__w = true; ev.onKill = (n, ...a) => { if (n === window._t) window.__kills++; return ok(n, ...a); }; game.pickups.dropLoot = (...a) => { window.__loot++; return dl(...a); }; }
            t._shot = { y: 0.4, region: 'leg', ox: 0.1, oz: 0, dx: t.position.x - P.x, dz: t.position.z - P.z, power: 0.8 };
            t.takeDamage(t.hp + 1, { x: P.x, z: P.z }, 'player', null, 'gun');
            t._shot = null;
        });
        await restore();
        for (let i = 0; i < 30 && (await page.evaluate(() => !!window._t.rag)); i++) await gameWait(page, 0.2, 100000);
        await gameWait(page, 1.5, 200000);
        // (o boneco 3D chegando — fora do quadro da câmera ele é 2,5D: dá a volta nele, a 4 m, até aparecer)
        for (let i = 0; i < 16 && !(await page.evaluate(() => !!Char3D.shownOf(window._t.actor))); i++) {
            await page.evaluate((i) => {
                const t = window._t, P = game.player, a = i * Math.PI / 4, x = t.position.x + Math.sin(a) * 4, z = t.position.z + Math.cos(a) * 4;
                if (MapGeo.hasLineOfSight(x, z, t.position.x, t.position.z) && MapGeo.isLand(x, z)) P.teleport(new BABYLON.Vector3(x, 0, z));
            }, i);
            await gameWait(page, 0.35, 100000);
        }
        await page.evaluate(() => { window.__w0 = Flinch.stats.writhe || 0; });
        await gameWait(page, 1, 100000);
        const ag = await page.evaluate(() => { const t = window._t; return { mode: t.downed && t.downed.mode, rescue: Rescue.list.has(t), writhe: !!t.actor._writhe, w: (Flinch.stats.writhe || 0) - window.__w0, shown: !!Char3D.shownOf(t.actor), hp: t.hp, loot: window.__loot }; });
        c.ok(ag.mode === 'agony' && ag.rescue && ag.writhe, `o tiro na perna deixa AGONIZANDO: sangrando (no Resgate), se contorcendo (${ag.mode}, vida ${ag.hp})`);
        if (ag.shown) c.ok(ag.w > 10, `o contorcer nos ossos do boneco 3D (${ag.w} quadros)`);
        else c.note('boneco 3D não à mostra — contorcer não medido');
        // balas de verdade no corpo deitado
        const shots = await page.evaluate(async () => {
            const g = game, t = window._t, P = g.player, out = [];
            for (let k = 0; k < 6 && t.downed; k++) {
                const q = t.position, gy = Combat.ground(q.x, q.z), p = P.position, hp0 = t.hp, j0 = t.jolts || 0;
                g.combat.fire({ x: p.x, z: p.z, angle: Math.atan2(q.x - p.x, q.z - p.z), owner: 'player', ref: P, aim3: { x: q.x, y: gy + 0.25, z: q.z }, spreadMul: 0 }, 'pistol');
                for (let i = 0; i < 30 && t.hp === hp0 && t.downed; i++) await new Promise((r) => setTimeout(r, 30));
                out.push({ hp: +t.hp.toFixed(1), jolt: (t.jolts || 0) > j0, down: !!t.downed });
                for (let i = 0; i < 60 && t.rag; i++) await new Promise((r) => setTimeout(r, 50));
            }
            return { out, alive: t.alive, downed: !!t.downed, st: t.fsm.name, kills: window.__kills, loot: window.__loot, rescue: Rescue.list.has(t) };
        });
        c.note('tiros no caído: ' + shots.out.map((s) => `${s.hp}${s.jolt ? '↯' : ''}`).join(' → '));
        c.ok(shots.out.length >= 1 && shots.out[0].hp < ag.hp, 'a bala pega o corpo DEITADO (o alvo baixo, comprido)');
        if (ag.shown) c.ok(shots.out.some((s) => s.jolt), 'e o corpo pula com a física (Ragdoll jolt)');
        c.ok(!shots.alive && !shots.downed && shots.st === 'DEAD' && shots.kills === 1 && !shots.rescue, `mais tiros MATAM quem estava no chão (${shots.out.length} tiros; morte contada ${shots.kills}×, fora do Resgate)`);
        c.ok(shots.loot === ag.loot, `o dinheiro não cai de novo ao acabar de matar (${ag.loot} → ${shots.loot})`);

        // 3) O CHUTE em quem está no chão (apagado): o golpe de mãos vira chute, empurra o corpo e mata
        await force({ ko: 1 });
        id = await pick();
        await gameWait(page, 0.4, 100000);
        await page.evaluate(() => { const t = window._t, P = game.player.position; t.takeDamage(t.hp + 1, { x: P.x, z: P.z }, 'player', null, 'punch'); });
        await restore();
        for (let i = 0; i < 30 && (await page.evaluate(() => !!window._t.rag)); i++) await gameWait(page, 0.2, 100000);
        await page.evaluate(() => {
            const t = window._t, P = game.player; game.inventory && (P.weapon = 'none');
            t.downed.t = 999;
            const h = Math.random() * 6.28;
            P.teleport(new BABYLON.Vector3(t.position.x - Math.sin(h) * 1.2, 0, t.position.z - Math.cos(h) * 1.2));
            P.root.rotation.y = h;
        });
        await gameWait(page, 0.3, 100000);
        const kicks = [];
        for (let k = 0; k < 6; k++) {
            const r = await page.evaluate(() => {
                const t = window._t, P = game.player;
                if (!t.downed) return null;
                P.root.rotation.y = Math.atan2(t.position.x - P.position.x, t.position.z - P.position.z);
                const ahead = !!game.combat.downedAhead(P.position.x, P.position.z, P.root.rotation.y);
                window.__j0 = t.jolts || 0; window.__h0 = t.hp;
                game._tryPrimary();
                return { ahead, act: P.action && P.action.name };
            });
            if (!r) break;
            for (let i = 0; i < 10; i++) { await gameWait(page, 0.2, 100000); if (await page.evaluate(() => window._t.hp < window.__h0 || !window._t.downed)) break; }
            const s = await page.evaluate(() => ({ hp: +window._t.hp.toFixed(1), jolt: (window._t.jolts || 0) > window.__j0, down: !!window._t.downed }));
            kicks.push(Object.assign(r, s));
            for (let i = 0; i < 20 && (await page.evaluate(() => !!window._t.rag || game.player.busy)); i++) await gameWait(page, 0.2, 100000);
            // (o chute empurra: chega perto de novo)
            await page.evaluate(() => { const t = window._t, P = game.player; if (!t.downed) return; const d = Math.hypot(t.position.x - P.position.x, t.position.z - P.position.z); if (d > 1.4) { const k = (d - 1.1) / d; P.teleport(new BABYLON.Vector3(P.position.x + (t.position.x - P.position.x) * k, 0, P.position.z + (t.position.z - P.position.z) * k)); } });
        }
        c.note('chutes: ' + kicks.map((k) => `${k.act || '-'}${k.ahead ? '' : '(fora)'} ${k.hp}${k.jolt ? '↯' : ''}`).join(' → '));
        const fin = await page.evaluate(() => ({ alive: window._t.alive, downed: !!window._t.downed, st: window._t.fsm.name }));
        c.ok(kicks.length && kicks[0].ahead && kicks[0].act === 'kick', 'perto de alguém caído o golpe de mãos vira CHUTE');
        c.ok(kicks.some((k) => k.hp < 12) , 'o chute pega quem está no chão');
        if (kicks.some((k) => k.jolt)) c.note('o chute empurra o corpo com a física (jolt)');
        c.ok(!fin.alive && !fin.downed && fin.st === 'DEAD', `chutes acabam de matar quem estava apagado (${kicks.length} chutes)`);

        c.ok(errors.length === 0, `sem erros no console${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
        await close();
    },
};
