// CAMBALEIO NA CORRIDA E TIRO NA PERNA (art/Flinch.js — stagger —, player.takeDamage, NPC._shotReact, Ragdoll 'trip'):
//   • o jogador correndo leva um tiro: NÃO para no clipe 'hurt' — segue correndo, o corpo balança (a mola do cambaleio) e o passo
//     falha um instante; a pose continua lisa (sem salto entre quadros além do da própria corrida) e o balanço some sozinho;
//   • parado, o corpo balança do mesmo jeito;
//   • o NPC fugindo leva um tiro no peito: cambaleia e continua fugindo (sem o estado HURT);
//   • o NPC correndo leva um tiro na PERNA: cai pelo corpo físico (Ragdoll 'trip'), fica no chão, levanta e volta a fugir correndo;
//   • parado, o tiro na perna também derruba;
//   • o POLICIAL correndo: cambaleia sem parar no 'hurt' (tiro no peito) e cai pelo tiro na perna, levanta e volta à ronda/perseguição.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'cambaleio',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = false; game.player.hp = game.player.maxHp = 5000;
            const C = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3));
            const M = game.player.char3d && game.player.char3d.model;
            if (M && M.clip) for (const k of ['idle', 'walk', 'run', 'sprint', 'lie', 'lie_f', 'getup', 'getup_f']) M.clip(k + ':none');
        });
        await gameWait(page, 2, 400000);

        // ------------------------------------------------------------------ o jogador correndo
        await page.evaluate(() => {
            const P = game.player, W = window.__w = { frames: [], hit: false };
            game.input.keys.w = true; game.input.keys.shift = true;
            W.obs = game.scene.onAfterRenderObservable.add(() => {
                const C3 = P.char3d; if (!C3 || !C3._B) return;
                const B = C3._B, u = C3.model ? C3.model.unit * (C3._sc || 1) : 0.02;
                W.frames.push({ hit: W.hit, clip: P.actor.clip && P.actor.clip.name, act: P.action ? P.action.name : null, sp: P.speed,
                    hx: B[3 * 12 + 3] * u, hy: B[3 * 12 + 7] * u, hz: B[3 * 12 + 11] * u, stg: P.actor._stg ? Math.hypot(P.actor._stg.x, P.actor._stg.y) : 0 });
            });
        });
        await gameWait(page, 1.6, 200000);
        await page.evaluate(() => {
            const P = game.player, p = P.position, h = P.root.rotation.y, fx = Math.sin(h), fz = Math.cos(h);
            window.__w.sp0 = P.speed;
            // (um tiro de trás e de lado, no peito — como o Combat faz: o tranco, onde pegou, o dano)
            const from = { x: p.x - fx * 8 + fz * 3, z: p.z - fz * 8 - fx * 3 }, dx = p.x - from.x, dz = p.z - from.z;
            Flinch.hit(P, { dx, dz, y: 1.2, ox: fz * 0.15, oz: -fx * 0.15, power: 0.9, kind: 'gun' });
            P._shot = { y: 1.2, ox: fz * 0.15, oz: -fx * 0.15, dx, dz, power: 0.9 };
            P.takeDamage(10, from); P._shot = null;
            window.__w.hit = true;
        });
        await gameWait(page, 1.6, 200000);
        const pr = await page.evaluate(() => {
            const W = window.__w, P = game.player; game.scene.onAfterRenderObservable.remove(W.obs);
            game.input.keys.w = false; game.input.keys.shift = false;
            const jump = (F) => { let m = 0; for (let i = 1; i < F.length; i++) m = Math.max(m, Math.hypot(F[i].hx - F[i - 1].hx, F[i].hy - F[i - 1].hy, F[i].hz - F[i - 1].hz)); return m * 100; };
            const before = W.frames.filter((f) => !f.hit).slice(-50), after = W.frames.filter((f) => f.hit);
            const clips = [...new Set(after.map((f) => f.clip))].join(','), acts = [...new Set(after.map((f) => f.act).filter(Boolean))].join(',');
            return { sp0: W.sp0, minSp: Math.min(...after.slice(0, 40).map((f) => f.sp)), clips, acts, jB: jump(before), jA: jump(after.slice(0, 60)),
                maxStg: Math.max(...after.map((f) => f.stg)), stgEnd: !P.actor._stg, n: after.length, staggers: Flinch.stats.staggers || 0 };
        });
        c.note(`jogador: ${pr.sp0.toFixed(1)} m/s → mínimo ${pr.minSp.toFixed(1)} · clipes ${pr.clips} · ações ${pr.acts || '—'} · balanço máx ${(pr.maxStg * 57.3).toFixed(1)}° · salto da cabeça ${pr.jB.toFixed(1)} → ${pr.jA.toFixed(1)} cm/quadro`);
        c.ok(pr.sp0 > 3.2, `o jogador estava correndo (${pr.sp0.toFixed(1)} m/s)`);
        c.ok(!/hurt/.test(pr.clips) && !/hurt/.test(pr.acts), `correndo, o tiro não toca o 'hurt' (clipes depois: ${pr.clips})`);
        c.ok(pr.minSp > pr.sp0 * 0.45 && pr.minSp < pr.sp0 * 0.95, `segue correndo, com o passo falhando um instante (${pr.sp0.toFixed(1)} → ${pr.minSp.toFixed(1)} m/s)`);
        c.ok(pr.maxStg > 0.06 && pr.stgEnd, `o corpo balança (${(pr.maxStg * 57.3).toFixed(1)}°) e o balanço some sozinho`);
        c.ok(pr.jA < pr.jB + 4, `a pose segue lisa (cabeça ${pr.jA.toFixed(1)} cm/quadro, a corrida sozinha ${pr.jB.toFixed(1)})`);

        // ------------------------------------------------------------------ parado
        await gameWait(page, 1.2, 200000);
        const still = await page.evaluate(() => {
            const P = game.player, p = P.position;
            P._shot = { y: 1.2, ox: 0, oz: 0, dx: 1, dz: 0, power: 0.9 };
            P.takeDamage(10, { x: p.x - 6, z: p.z }); P._shot = null;
            return { sp: P.speed, act: P.action ? P.action.name : null, stg: !!P.actor._stg };
        });
        c.ok(still.sp < 1 && !still.act && still.stg, 'parado, o corpo também balança (sem clipe de golpe)');

        // ------------------------------------------------------------------ NPCs (perto de um pedestre 3D)
        const pick = async (tries = 4) => {
            // (o pedestre mais perto — de preferência já em 3D; senão o mais perto de todos: chegando perto dele, ele vira 3D)
            await page.evaluate(() => {
                const P = game.player.position, ok = (m) => m.alive && !m.rag && !m.free && m.index >= 0 && m.fsm.name !== 'SWIM';
                const by = (a, b) => Math.hypot(a.position.x - P.x, a.position.z - P.z) - Math.hypot(b.position.x - P.x, b.position.z - P.z);
                const L = game.npcManager.npcs.filter(ok), n = L.filter((m) => Char3D.shownOf(m.actor)).sort(by)[0] || L.sort(by)[0];
                if (!n) return;
                // (at their side, where it is open: four metres off a narrow sidewalk may be inside a building)
                const {x, z} = n.position, open = ([a, b]) => !CityGrid.obstaclesNear(x + a, z + b).some((o) => x + a > o.x0 - 0.6 && x + a < o.x1 + 0.6 && z + b > o.z0 - 0.6 && z + b < o.z1 + 0.6);
                const [a, b] = [[4, 4], [-4, 4], [4, -4], [-4, -4], [0, 4], [4, 0], [0, -4], [-4, 0]].find(open) || [4, 4];
                game.player.teleport(new BABYLON.Vector3(x + a, 0, z + b));
            });
            await gameWait(page, 1, 400000);
            const got = await page.evaluate(() => {
                const P = game.player.position;
                const npc = game.npcManager.npcs.filter((n) => n.alive && !n.rag && !n.free && n.index >= 0 && n.fsm.name !== 'SWIM' && Char3D.shownOf(n.actor) && Math.hypot(n.position.x - P.x, n.position.z - P.z) < 30)
                    .sort((a, b) => Math.hypot(a.position.x - P.x, a.position.z - P.z) - Math.hypot(b.position.x - P.x, b.position.z - P.z))[0];
                if (!npc) return false;
                window.__npc = npc; npc.hp = npc.maxHp = 5000;
                npc.panic(game.player.position.clone(), true);
                // (a câmera de cima segue o jogador: ele acompanha o NPC de lado — fugindo, o NPC sairia do quadro e viraria 2,5D)
                if (!window.__fol) window.__fol = game.scene.onBeforeRenderObservable.add(() => {
                    const n = window.__npc; if (!n) return;
                    const h = n.heading || 0, R = game.player.root.position;
                    R.x = n.position.x + Math.cos(h) * 3.5; R.z = n.position.z - Math.sin(h) * 3.5;
                });
                return true;
            });
            return got || (tries > 1 && pick(tries - 1));
        };
        // (espera o NPC correndo e à mostra em 3D; parado num canto, foge para outro lado)
        const ready = async () => {
            for (let i = 0; i < 16; i++) {
                const r = await page.evaluate(() => {
                    const n = window.__npc, v = n._runVel();
                    if (v && v.s > 3.4 && Char3D.shownOf(n.actor)) return true;
                    if (!v || v.s < 1) { const a = Math.random() * 6.28; n.panic(new BABYLON.Vector3(n.position.x + Math.sin(a) * 6, 0, n.position.z + Math.cos(a) * 6), true); }
                    return false;
                });
                if (r) return true;
                await gameWait(page, 0.25, 100000);
            }
            return false;
        };
        const shoot = (y) => page.evaluate((y) => {
            const n = window.__npc, p = n.position, h = n.heading || 0, fx = Math.sin(h), fz = Math.cos(h);
            const v = n._runVel(), from = { x: p.x - fx * 8, z: p.z - fz * 8 }, dx = p.x - from.x, dz = p.z - from.z;
            Flinch.hit(n, { dx, dz, y, ox: fz * 0.12, oz: -fx * 0.12, power: 0.9, kind: 'gun' });
            n._shot = { y, ox: fz * 0.12, oz: -fx * 0.12, dx, dz, power: 0.9 };
            n.takeDamage(5, from, 'player', undefined, 'gun'); n._shot = null;
            return { sp: v ? v.s : 0, st: n.fsm.name, rag: !!n.rag, kind: n.rag && n.rag.kind, phys: !!(n.rag && n.rag.phys), stg: !!n.actor._stg };
        }, y);

        if (!(await pick())) c.ok(false, 'sem pedestre 3D por perto');
        else {
            await gameWait(page, 1.2, 200000);
            await ready();
            const s1 = await shoot(1.2);
            await gameWait(page, 0.4, 200000);
            const s1b = await page.evaluate(() => { const n = window.__npc, v = n._runVel(); return { st: n.fsm.name, sp: v ? v.s : 0, clip: n.actor.clip && n.actor.clip.name }; });
            c.note(`NPC no peito: ${s1.sp.toFixed(1)} m/s ${s1.st} → ${s1b.st} ${s1b.sp.toFixed(1)} m/s (${s1b.clip})`);
            c.ok(s1.sp > 3.2 && s1.stg && !s1.rag && s1.st !== 'HURT', `o NPC fugindo leva tiro no peito e cambaleia sem parar (${s1.st})`);
            c.ok(s1b.st === 'FLEE' && s1b.sp > 2.5 && !/hurt/.test(s1b.clip || ''), `e continua fugindo correndo (${s1b.sp.toFixed(1)} m/s, ${s1b.clip})`);

            // tiro na perna, correndo
            await gameWait(page, 0.6, 200000);
            await ready();
            const s2 = await shoot(0.45);
            c.note(`NPC na perna: ${s2.sp.toFixed(1)} m/s → ${s2.kind} ${s2.phys ? 'físico' : 'encenado'}`);
            c.ok(s2.rag && s2.kind === 'trip' && s2.phys, `correndo, o tiro na perna derruba pelo corpo físico (${s2.kind}, ${s2.phys ? 'Havok' : 'sem física'})`);
            await page.evaluate(() => {
                const n = window.__npc, W = window.__t = { phases: [], prone: null, x0: n.position.x, z0: n.position.z };
                W.obs = game.scene.onAfterRenderObservable.add(() => { const R = n.rag, ph = R ? (R.phys ? 'phys' : R.phase) : 'fim'; if (W.phases[W.phases.length - 1] !== ph) W.phases.push(ph); if (R && W.prone === null && !R.phys && R.phase === 'rest') W.prone = R.prone; });
            });
            let up = false;
            for (let i = 0; i < 40 && !up; i++) { await gameWait(page, 0.25, 100000); up = await page.evaluate(() => !window.__npc.rag); }
            await gameWait(page, 0.8, 200000);
            const s2b = await page.evaluate(() => {
                const n = window.__npc, W = window.__t, v = n._runVel(); game.scene.onAfterRenderObservable.remove(W.obs);
                return { phases: W.phases.join('>'), prone: W.prone, fwd: Math.hypot(n.position.x - W.x0, n.position.z - W.z0), st: n.fsm.name, sp: v ? v.s : 0, alive: n.alive };
            });
            c.note(`queda: ${s2b.phases} · ${s2b.prone ? 'de bruços' : 'de costas'} · depois ${s2b.st} a ${s2b.sp.toFixed(1)} m/s`);
            c.ok(up && /phys>rest>rise/.test(s2b.phases), `cai, fica no chão e levanta (${s2b.phases})`);
            c.ok(s2b.alive && s2b.st === 'FLEE' && s2b.sp > 2.5, `levantou e voltou a fugir correndo (${s2b.st}, ${s2b.sp.toFixed(1)} m/s)`);

            // parado: o tiro na perna também derruba
            await page.evaluate(() => { const n = window.__npc; n.fsm.setState(new IdleState(n)); n.setSpeed(0); });
            await gameWait(page, 0.6, 200000);
            const s3 = await shoot(0.45);
            c.ok(s3.rag && (s3.kind === 'trip' || s3.kind === 'hit'), `parado, o tiro na perna também derruba (${s3.sp.toFixed(1)} m/s, ${s3.kind === 'trip' ? 'corpo físico' : 'tombo encenado: fora do 3D'})`);
        }

        // ------------------------------------------------------------------ o policial correndo
        await page.evaluate(() => { window.__npc = null; });
        const cop = await page.evaluate(() => {
            const g = game, pm = g.policeManager, P = g.player.position;
            g.wanted.level = 0;
            const o = pm.officers.filter((u) => u.alive && !u.rag && u.index >= 0 && !u.guard && !u.arrest && !u.free)
                .sort((a, b) => Math.hypot(a.position.x - P.x, a.position.z - P.z) - Math.hypot(b.position.x - P.x, b.position.z - P.z))[0];
            if (!o) return false;
            window.__cop = o; o.hp = 5000;
            // (corre em linha: o estado de teste re-mira um ponto 25 m à frente a cada meio segundo; a câmera — o jogador — vai do lado)
            const run = { name: 'TEST', t: 0, update(dt) { o._setSpeed(6); this.t -= dt; if (this.t > 0) return; this.t = 0.5; const h = this.a; o.nav.crowd.agentGoto(o.index, o.nav.closestPoint(new BABYLON.Vector3(o.position.x + Math.sin(h) * 25, 0, o.position.z + Math.cos(h) * 25))); } };
            o.fsm.setState(run); o._setSpeed(6);
            const go = () => { let best = 0, bd = -1; for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, q = o.nav.closestPoint(new BABYLON.Vector3(o.position.x + Math.sin(a) * 25, 0, o.position.z + Math.cos(a) * 25)), d = Math.hypot(q.x - o.position.x, q.z - o.position.z); if (d > bd) { bd = d; best = a; } } run.a = best; run.t = 0; };
            window.__copGo = go; go();
            if (!window.__fol2) window.__fol2 = g.scene.onBeforeRenderObservable.add(() => {
                const u = window.__cop; if (!u || !u.alive) return;
                const h = u.heading || 0, R = g.player.root.position;
                R.x = u.position.x + Math.cos(h) * 3.5; R.z = u.position.z - Math.sin(h) * 3.5;
            });
            return true;
        });
        if (!cop) c.note('policial: nenhum por perto — pulado');
        else {
            const copReady = async () => {
                for (let i = 0; i < 20; i++) {
                    const r = await page.evaluate(() => {
                        const o = window.__cop, v = o.nav.crowd.getAgentVelocity(o.index), s = v ? Math.hypot(v.x, v.z) : 0;
                        if (s > 3.4 && Char3D.shownOf(o.actor)) return true;
                        if (s < 1) window.__copGo();
                        return false;
                    });
                    if (r) return true;
                    await gameWait(page, 0.25, 100000);
                }
                return false;
            };
            const copShot = (y) => page.evaluate((y) => {
                const o = window.__cop, p = o.position, h = o.heading || 0, fx = Math.sin(h), fz = Math.cos(h);
                const v = o.nav.crowd.getAgentVelocity(o.index), from = { x: p.x - fx * 8, z: p.z - fz * 8 }, dx = p.x - from.x, dz = p.z - from.z;
                Flinch.hit(o, { dx, dz, y, ox: fz * 0.12, oz: -fx * 0.12, power: 0.9, kind: 'gun' });
                o._shot = { y, ox: fz * 0.12, oz: -fx * 0.12, dx, dz, power: 0.9 };
                o.takeDamage(5, from, 'player', undefined, 'gun'); o._shot = null;
                game.wanted.level = 0;
                return { sp: v ? Math.hypot(v.x, v.z) : 0, hurt: o.hurtTimer, rag: !!o.rag, kind: o.rag && o.rag.kind, phys: !!(o.rag && o.rag.phys), stg: !!o.actor._stg };
            }, y);
            await gameWait(page, 0.8, 200000);
            await copReady();
            const k1 = await copShot(1.2);
            await gameWait(page, 0.4, 200000);
            const k1b = await page.evaluate(() => { const o = window.__cop, v = o.nav.crowd.getAgentVelocity(o.index); return { sp: v ? Math.hypot(v.x, v.z) : 0, clip: o.actor.clip && o.actor.clip.name }; });
            c.note(`policial no peito: ${k1.sp.toFixed(1)} m/s → ${k1b.sp.toFixed(1)} m/s (${k1b.clip})`);
            c.ok(k1.sp > 3.2 && k1.stg && !k1.rag && k1.hurt <= 0, `o policial correndo leva tiro no peito e cambaleia (sem o 'hurt')`);
            c.ok(k1b.sp > 2.5 && !/hurt/.test(k1b.clip || ''), `e segue correndo (${k1b.sp.toFixed(1)} m/s, ${k1b.clip})`);
            await gameWait(page, 0.4, 200000);
            await copReady();
            const k2 = await copShot(0.45);
            c.note(`policial na perna: ${k2.sp.toFixed(1)} m/s → ${k2.kind} ${k2.phys ? 'físico' : 'encenado'}`);
            c.ok(k2.rag && k2.kind === 'trip' && k2.phys, `correndo, o tiro na perna derruba o policial pelo corpo físico (${k2.kind})`);
            let up = false;
            for (let i = 0; i < 40 && !up; i++) { await gameWait(page, 0.25, 100000); up = await page.evaluate(() => !window.__cop.rag); }
            const k2b = await page.evaluate(() => { const o = window.__cop; return { alive: o.alive, idx: o.index, st: o.fsm.name }; });
            c.ok(up && k2b.alive && k2b.idx >= 0 && /PATROL|CHASE/.test(k2b.st), `levanta e volta à ronda/perseguição (${k2b.st})`);
        }

        c.ok(errors.length === 0, `sem erros no console${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
        await close();
    },
};
