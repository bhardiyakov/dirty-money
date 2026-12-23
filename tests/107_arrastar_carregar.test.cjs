// ARRASTAR E CARREGAR CORPOS (crime/Stealth.js, PhysRagdoll.hold/pin; docs/arrastar-carregar.md):
//   • ARRASTAR PELOS PÉS (agachado, E): o clipe de agarrar (drag_grab) e os tornozelos do ragdoll FÍSICO colados nos punhos do jogador; o
//     jogador anda de costas, de frente para o corpo (drag_idle/drag_walk), o corpo vem pelo chão; quem sangra deixa o RASTRO;
//   • NO OMBRO (de pé, E): carry_pick — a bacia dele sobe para o ombro, as pernas à frente; andando, vai junto; o clique ARREMESSA
//     (carry_throw) e o corpo cai e assenta pela física (fica deitado como caiu);
//   • LIXEIRA: no ombro perto de uma caçamba/latão, E joga dentro (carry_dump): some, e E de novo tira; o "escolhido" não some
//     (persist), no máximo Config.stealth.keepMax (5) — o 6º libera o mais antigo;
//   • o ferido AGONIZANDO sai do Resgate enquanto está nas mãos (e volta ao ser solto).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'arrastar_carregar',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            game.player.invulnerable = true;
            CrimeExposure.__keep = CrimeExposure.evaluate; CrimeExposure.evaluate = () => 0;         // (ninguém olhando: só a mecânica)
            const C = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3));
        });
        await gameWait(page, 2, 400000);

        // um pedestre a 3 m, com linha de visada — morto (tiro no peito, sem arremesso) e com o boneco 3D à mostra
        const pick = () => page.evaluate(() => {
            const g = game, P = g.player;
            const L = g.npcManager.npcs.filter((m) => m.alive && !m.rag && !m.free && m.index >= 0 && m.fsm.name !== 'SWIM' && !m.__used && !m.mugger)
                .sort((a, b) => (Char3D.shownOf(b.actor) ? 1 : 0) - (Char3D.shownOf(a.actor) ? 1 : 0) || Math.hypot(a.position.x - P.position.x, a.position.z - P.position.z) - Math.hypot(b.position.x - P.position.x, b.position.z - P.position.z));
            for (const t of L.slice(0, 12)) {
                for (let k = 0; k < 16; k++) {
                    const a = k * Math.PI / 8, x = t.position.x + Math.sin(a) * 3, z = t.position.z + Math.cos(a) * 3;
                    if (!MapGeo.hasLineOfSight(x, z, t.position.x, t.position.z) || !MapGeo.isLand(x, z)) continue;
                    t.__used = true;
                    t.fsm.setState({ name: 'TEST', update() {} });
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
        const settle = async () => { for (let i = 0; i < 40 && (await page.evaluate(() => !!window._t.rag || Stealth.settling.length > 0)); i++) await gameWait(page, 0.2, 100000); };
        const show = async () => {
            for (let i = 0; i < 16 && !(await page.evaluate(() => !!Char3D.shownOf(window._t.actor))); i++) {
                await page.evaluate((i) => {
                    const t = window._t, P = game.player, a = i * Math.PI / 4, x = t.position.x + Math.sin(a) * 2.5, z = t.position.z + Math.cos(a) * 2.5;
                    if (MapGeo.hasLineOfSight(x, z, t.position.x, t.position.z) && MapGeo.isLand(x, z)) P.teleport(new BABYLON.Vector3(x, 0, z));
                }, i);
                await gameWait(page, 0.35, 100000);
            }
            return page.evaluate(() => !!Char3D.shownOf(window._t.actor));
        };
        // chega a 1 m do corpo (de onde está)
        const near = () => page.evaluate(() => {
            const p = game.player, t = window._t, d = Math.hypot(t.position.x - p.position.x, t.position.z - p.position.z);
            if (d > 1.15) { const k = (d - 1.0) / d; p.teleport(new BABYLON.Vector3(p.position.x + (t.position.x - p.position.x) * k, 0, p.position.z + (t.position.z - p.position.z) * k)); }
            p.root.rotation.y = Math.atan2(t.position.x - p.position.x, t.position.z - p.position.z);
        });
        // anda `m` metros (em `s` s) na direção mais livre, com o direcional de verdade (Input.getMoveAxis)
        const walk = async (dir, s) => {
            await page.evaluate((dir) => {
                const g = game, inp = g.input, yaw = CompassCamera.yaw || 0, a = dir - yaw;
                inp.__keep = inp.getMoveAxis; inp.getMoveAxis = () => ({ x: Math.sin(a), z: Math.cos(a) });
                window.__w0 = { x: g.player.position.x, z: g.player.position.z };
            }, dir);
            await gameWait(page, s, 200000);
            return page.evaluate(() => { const g = game, inp = g.input; inp.getMoveAxis = inp.__keep; return +Math.hypot(g.player.position.x - window.__w0.x, g.player.position.z - window.__w0.z).toFixed(2); });
        };
        const freeDir = (away) => page.evaluate((away) => {
            const p = game.player, t = window._t, base = away ? Math.atan2(p.position.x - t.position.x, p.position.z - t.position.z) : p.root.rotation.y;
            const free = (a) => { for (let d = 0.5; d <= 4; d += 0.5) { const q = new BABYLON.Vector3(p.position.x + Math.sin(a) * d, 0, p.position.z + Math.cos(a) * d), x = q.x, z = q.z; MapGeo.resolveCircle(q, 0.5); if (Math.hypot(q.x - x, q.z - z) > 0.01) return false; } return true; };
            for (const k of [0, 1, -1, 2, -2]) { const a = base + k * Math.PI / 5; if (free(a)) return a; }
            return base;
        }, away);

        // ------------------------------------------------------------------ 1) ARRASTAR pelos pés
        await force({ dead: 1 });
        let id = await pick();
        c.ok(id !== null, 'achou um pedestre');
        await gameWait(page, 0.3, 100000);
        await page.evaluate(() => { const t = window._t, P = game.player.position; t._shot = { y: 1.1, region: 'chest', ox: 0, oz: 0, dx: t.position.x - P.x, dz: t.position.z - P.z, power: 0.5 }; t.takeDamage(t.hp + 1, { x: P.x, z: P.z }, 'player', null, 'gun'); t._shot = null; });
        await restore();
        await settle();
        await gameWait(page, 1, 100000);
        const shown = await show();
        c.note(`boneco 3D do corpo à mostra: ${shown}`);
        await near();
        const g0 = await page.evaluate(() => {
            const g = game, p = g.player, t = window._t;
            p.action = null; p.setCrouch(true);
            const near = Stealth.bodyNear(g) === t, prompt = Stealth.prompt(g).replace(/<[^>]+>/g, ' ');
            window.__tr0 = Stealth.trail || 0;
            Stealth.interact(g);
            const D = Stealth.drag;
            return { near, prompt, grabbed: !!D && D.b === t, mode: D && D.mode, inst: !!(D && D.inst), act: p.action && p.action.name, crouched: p.crouched, persist: !!t.persist };
        });
        c.ok(g0.near && /arrastar/.test(g0.prompt), `agachado perto do corpo: "${g0.prompt.trim().slice(0, 40)}"`);
        c.ok(g0.grabbed && g0.mode === 'drag' && g0.act === 'drag_grab' && !g0.crouched, `E: agarra os pés (clipe ${g0.act}; levanta do agachado)`);
        c.ok(g0.inst, 'o corpo vira o ragdoll FÍSICO segurado (PhysRagdoll.hold)');
        c.ok(g0.persist, 'o corpo pego vira "escolhido" (persist: não some)');
        await gameWait(page, 1.4, 100000);
        const g1 = await page.evaluate(() => {
            const g = game, p = g.player, D = Stealth.drag, I = D && D.inst;
            if (!I) return null;
            const hR = Stealth._handPt(p, D.swap ? 'L' : 'R', new BABYLON.Vector3()), fR = I.bonePt(9), hL = Stealth._handPt(p, D.swap ? 'R' : 'L', new BABYLON.Vector3()), fL = I.bonePt(15);
            const pin = I.pins.get('fR');
            return { dbg: pin && { k: +pin.k.toFixed(2), node: +BABYLON.Vector3.Distance(pin.node.position, pin.target).toFixed(2), shown: !!(p.char3d && p.char3d.shown), stuck: +D.stuck.toFixed(2), part: +BABYLON.Vector3.Distance(pin.node.position, fR).toFixed(2) }, pins: [...I.pins.keys()], dR: +BABYLON.Vector3.Distance(hR, fR).toFixed(2), dL: +BABYLON.Vector3.Distance(hL, fL).toFixed(2), anim: !!D.anim, clip: p.actor.clip && p.actor.clip.name, face: p.dragFace != null, footY: +(fR.y - Relief.floor(fR.x, fR.z)).toFixed(2) };
        });
        if (c.ok(!!g1, 'segurando com o corpo físico')) {
            c.ok(g1.pins.includes('fR') && g1.pins.includes('fL'), `os dois tornozelos presos às mãos (${g1.pins.join(', ')})`);
            c.ok(g1.dR < 0.3 && g1.dL < 0.3, `o pé dele na mão do jogador (${g1.dR} m / ${g1.dL} m${g1.dR < 0.3 ? '' : ' ' + JSON.stringify(g1.dbg)})`);
            c.ok(g1.footY > 0.25, `os pés erguidos do chão (${g1.footY} m)`);
            c.ok(!g1.anim && /^drag_(idle|walk)$/.test(g1.clip || '') && g1.face, `parado segurando: ${g1.clip}, de frente para o corpo`);
        }
        const p0 = await page.evaluate(() => { const t = window._t; return { x: t.position.x, z: t.position.z }; });
        const wd = await walk(await freeDir(true), 3);
        const g2 = await page.evaluate((p0) => {
            const g = game, p = g.player, t = window._t, D = Stealth.drag, I = D && D.inst;
            return {
                held: !!D, moved: +Math.hypot(t.position.x - p0.x, t.position.z - p0.z).toFixed(2), clip: p.actor.clip && p.actor.clip.name,
                gap: I ? +BABYLON.Vector3.Distance(Stealth._handPt(p, D.swap ? 'L' : 'R', new BABYLON.Vector3()), I.bonePt(9)).toFixed(2) : -1,
                trail: (Stealth.trail || 0) - window.__tr0, face: p.dragFace != null && Math.abs(Math.atan2(Math.sin(p.root.rotation.y - p.dragFace), Math.cos(p.root.rotation.y - p.dragFace))) < 0.5,
            };
        }, p0);
        c.ok(g2.held && g2.moved > 1.2, `andando, o corpo vem arrastado (${g2.moved} m; o jogador andou ${wd} m)`);
        c.ok(g2.gap >= 0 && g2.gap < 0.45, `os pés continuam na mão andando (${g2.gap} m)`);
        c.ok(g2.face, 'o jogador anda de costas, virado para o corpo');
        c.ok(g2.trail >= 3, `quem sangra deixa o rastro no chão (${g2.trail} pedaços)`);
        // solta: o corpo assenta pela física e fica deitado como caiu
        await page.evaluate(() => { Stealth.interact(game); });
        const r0 = await page.evaluate(() => ({ held: !!Stealth.drag, settling: Stealth.settling.length, carried: !!window._t._carried }));
        c.ok(!r0.held && r0.settling === 1 && !r0.carried, 'E: solta os pés (o corpo assenta pela física)');
        await settle();
        const r1 = await page.evaluate(() => { const t = window._t; return { clip: t.actor.clip && t.actor.clip.name, pose: !!t.actor._ragPose, inst: !!t.actor._ragInst, alive: t.alive, dt: t.deadTimer }; });
        c.ok(/^(lie|lie_f)$/.test(r1.clip || '') && r1.pose && !r1.inst, `assentou: deitado como caiu (${r1.clip}, pose física congelada)`);
        const dt0 = r1.dt;
        await gameWait(page, 1.5, 100000);
        const dt1 = await page.evaluate(() => window._t.deadTimer);
        c.ok(dt1 === dt0, `"escolhido": o tempo para sumir não corre (${dt0} → ${dt1})`);

        // ------------------------------------------------------------------ 2) NO OMBRO, andar e ARREMESSAR
        await show();
        await near();
        const k0 = await page.evaluate(() => {
            const g = game, p = g.player, t = window._t;
            p.action = null; p.setCrouch(false);
            const d = Math.hypot(t.position.x - p.position.x, t.position.z - p.position.z);
            if (d > 1.3) { const k = (d - 1.0) / d; p.teleport(new BABYLON.Vector3(p.position.x + (t.position.x - p.position.x) * k, 0, p.position.z + (t.position.z - p.position.z) * k)); }
            const prompt = Stealth.prompt(g).replace(/<[^>]+>/g, ' ');
            Stealth.interact(g);
            const D = Stealth.drag;
            return { prompt, mode: D && D.mode, act: p.action && p.action.name, inst: !!(D && D.inst) };
        });
        c.ok(/ombro/.test(k0.prompt) && k0.mode === 'carry' && k0.act === 'carry_pick', `de pé: "${k0.prompt.trim().slice(0, 30)}" — pega e põe no ombro (${k0.act})`);
        await gameWait(page, 1.9, 100000);
        const k1 = await page.evaluate(() => {
            const p = game.player, D = Stealth.drag, I = D && D.inst;
            if (!I) return null;
            const pel = I.pelvis(), gy = Relief.floor(p.position.x, p.position.z);
            const nb = (P) => (P.shape.filterCollideMask & 128) === 0;
            const h = p.root.rotation.y, fx = Math.sin(h), fz = Math.cos(h), fw = (v) => (v.x - p.position.x) * fx + (v.z - p.position.z) * fz;
            I.write(I.C3);
            const W = I.W, bf = { x: W[30] - W[24], y: W[31] - W[25], z: W[32] - W[26] }, bl = Math.hypot(bf.x, bf.y, bf.z) || 1, w = I.pins.get('pel');
            const pose = { weld: !!(w && w.weld), head: +fw(I.parts[2].node.position).toFixed(2), headDrop: +(pel.y - I.parts[2].node.position.y).toFixed(2), knee: +fw(I.bonePt(8)).toFixed(2),
                kneeDrop: +(pel.y - I.bonePt(8).y).toFixed(2), belly: +((bf.x * fx + bf.z * fz) / bl).toFixed(2) };
            return { pins: [...I.pins.keys()], y: +(pel.y - gy).toFixed(2), off: +Math.hypot(pel.x - p.position.x, pel.z - p.position.z).toFixed(2), clip: p.actor.clip && p.actor.clip.name, block: !!I.block,
                profile: I.profile, motors: I.jinfo.filter((J) => J.motor).length, noBlock: I.parts.filter(nb).map((P) => P.name).join(','), pose };
        });
        if (c.ok(!!k1, 'no ombro com o corpo físico')) {
            c.ok(k1.pins.includes('pel') && k1.pins.includes('kR'), `a bacia no ombro e os joelhos à frente (${k1.pins.join(', ')})`);
            c.ok(k1.y > 1.2 && k1.off < 0.5, `o corpo em cima do ombro (bacia a ${k1.y} m do chão, ${k1.off} m do eixo)`);
            c.ok(/^carry(_idle)?$/.test(k1.clip || '') && k1.block, `segurando o peso (${k1.clip}); a cápsula do tronco não deixa o corpo atravessar as costas`);
            // o tônus (Config.ragdoll.phys.tone): morto = perfil 'dead', o angular drive ligado nas 10 juntas; a bacia e as coxas (apoiadas
            // no ombro) fora da cápsula — sem a briga pino × cápsula
            c.ok(k1.profile === 'dead' && k1.motors === 10, `tônus do morto: perfil ${k1.profile}, motor em ${k1.motors}/10 juntas`);
            c.ok(k1.noBlock === 'pelvis,torso,thighR,thighL', `bacia, tronco e coxas (presos) não colidem com a cápsula (${k1.noBlock})`);
            // a POSE FIXA do ombro: o tronco soldado; a barriga no ombro (virada para a frente), a cabeça descendo pelas costas, as pernas à frente
            const P = k1.pose;
            c.ok(P.weld && P.belly > 0.5, `tronco soldado, a barriga virada para a frente/para o ombro (${P.belly})`);
            c.ok(P.head < -0.1 && P.headDrop > 0.4, `a cabeça atrás, nas costas do jogador (${P.head} m), ${P.headDrop} m abaixo da bacia`);
            c.ok(P.knee > 0.05 && P.kneeDrop > 0.15, `as pernas à frente (joelho a ${P.knee} m, ${P.kneeDrop} m abaixo da bacia)`);
        }
        await walk(await freeDir(false), 1.5);
        const k2 = await page.evaluate(() => {
            const p = game.player, D = Stealth.drag, I = D && D.inst;
            if (!I) return null;
            const pel = I.pelvis();
            return { off: +Math.hypot(pel.x - p.position.x, pel.z - p.position.z).toFixed(2), clip: p.actor.clip && p.actor.clip.name, speed: +p.speed.toFixed(2) };
        });
        c.ok(k2 && k2.off < 0.6, `andando, o corpo vai junto no ombro (${k2 && k2.off} m; ${k2 && k2.clip})`);
        // arremessa à frente
        const th = await page.evaluate(() => { const p = game.player; window.__th0 = { x: p.position.x, z: p.position.z, h: p.root.rotation.y }; game._tryPrimary(); return p.action && p.action.name; });
        c.ok(th === 'carry_throw', `clique com o corpo no ombro: arremessa (${th})`);
        await gameWait(page, 0.8, 100000);
        const th1 = await page.evaluate(() => ({ held: !!Stealth.drag, settling: Stealth.settling.length, thrown: Stealth.thrown || 0 }));
        c.ok(!th1.held && th1.thrown >= 1, 'soltou no arremesso');
        await settle();
        const th2 = await page.evaluate(() => {
            const t = window._t, o = window.__th0, dx = t.position.x - o.x, dz = t.position.z - o.z;
            return { fwd: +(dx * Math.sin(o.h) + dz * Math.cos(o.h)).toFixed(2), clip: t.actor.clip && t.actor.clip.name };
        });
        c.ok(th2.fwd > 0.6 && /^(lie|lie_f)$/.test(th2.clip || ''), `o corpo voou à frente e caiu (${th2.fwd} m; ${th2.clip})`);

        // ------------------------------------------------------------------ 3) LIXEIRA: jogar dentro e tirar
        const bin = await page.evaluate(() => {
            const t = window._t, P = game.player.position;
            const L = CityGrid.hideSpots.filter((h) => h.kind === 'dumpster' || h.kind === 'barrel').map((h) => ({ h, d: Math.hypot(h.x - P.x, h.z - P.z) })).sort((a, b) => a.d - b.d);
            for (const { h } of L.slice(0, 30)) {
                for (let k = 0; k < 8; k++) {
                    const a = k * Math.PI / 4, r = Math.max(h.w, h.d) / 2 + 1.0, x = h.x + Math.sin(a) * r, z = h.z + Math.cos(a) * r;
                    const q = new BABYLON.Vector3(x, 0, z); MapGeo.resolveCircle(q, 0.5);
                    if (Math.hypot(q.x - x, q.z - z) > 0.01 || !MapGeo.isLand(x, z)) continue;
                    if (CityGrid.hideSpots.some((o) => o !== h && Math.hypot(o.x - h.x, o.z - h.z) < 9)) continue;      // (outra lixeira perto: o E iria para ela)
                    // o corpo deitado ao lado da lixeira (a pose congelada no lugar antigo sai), o jogador junto
                    const bx = x + Math.sin(a) * 0.9, bz = z + Math.cos(a) * 0.9;
                    t.actor._ragPose = null; t.transform.position.x = bx; t.transform.position.z = bz; t.actor.setPosition(bx, bz); t.actor.play('lie', 'none', { restart: true });
                    game.player.teleport(new BABYLON.Vector3(x, 0, z));
                    window.__bin = h;
                    return { kind: h.kind, x: h.x, z: h.z };
                }
            }
            return null;
        });
        if (c.ok(!!bin, `achou uma lixeira (${bin && bin.kind})`)) {
            await gameWait(page, 0.5, 100000);
            await show();
            await page.evaluate(() => { const h = window.__bin, x = h.x + (window._t.position.x - h.x) * 0.55, z = h.z + (window._t.position.z - h.z) * 0.55; game.player.teleport(new BABYLON.Vector3(x, 0, z)); });
            await near();
            await page.evaluate(() => { const g = game, p = g.player; p.action = null; p.setCrouch(false); const h = window.__bin, t = window._t; p.root.rotation.y = Math.atan2(t.position.x - p.position.x, t.position.z - p.position.z); Stealth.interact(g); });
            await gameWait(page, 1.9, 100000);
            const b0 = await page.evaluate(() => { const g = game, p = g.player, h = window.__bin; p.root.rotation.y = Math.atan2(h.x - p.position.x, h.z - p.position.z); return { held: !!Stealth.drag, mode: Stealth.drag && Stealth.drag.mode, prompt: Stealth.prompt(g).replace(/<[^>]+>/g, ' '), spot: game._nearHideSpot(2.0) === h }; });
            c.ok(b0.held && b0.mode === 'carry' && b0.spot && /jogar o corpo/.test(b0.prompt), `no ombro, perto da lixeira: "${b0.prompt.trim().slice(0, 40)}"`);
            const b1 = await page.evaluate(() => { Stealth.interact(game); return game.player.action && game.player.action.name; });
            c.ok(b1 === 'carry_dump', `E: joga dentro (${b1})`);
            await gameWait(page, 1.3, 100000);
            const b2 = await page.evaluate(() => { const t = window._t, h = window.__bin; return { inBin: t._inBin === h, hidden: !t.actor.mesh.isEnabled() || t.actor.visible === false, held: !!Stealth.drag, list: (Stealth.bins.get(h) || []).length, inst: !!t.actor._ragInst, persist: !!t.persist }; });
            c.ok(b2.inBin && b2.hidden && !b2.held && b2.list === 1 && !b2.inst, `o corpo some dentro da lixeira (${JSON.stringify(b2)})`);
            c.ok(b2.persist, 'escondido, continua "escolhido" (não some)');
            const b3 = await page.evaluate(() => { const g = game, p = g.player; p.action = null; const pr = Stealth.prompt(g).replace(/<[^>]+>/g, ' '); Stealth.interact(g); const t = window._t; return { pr, held: !!(Stealth.drag && Stealth.drag.b === t), inBin: !!t._inBin, vis: t.actor.visible !== false }; });
            c.ok(/tirar o corpo da lixeira/.test(b3.pr) && b3.held && !b3.inBin && b3.vis, `E de novo: "${b3.pr.trim()}" — vai para o ombro`);
            await gameWait(page, 1.9, 100000);
            // longe da lixeira, até o aviso virar "pôr no chão": reto para longe dela; se um muro segura, para os lados
            for (const k of [0, 0, 0.25, -0.5, 0.5, -0.25]) {
                await walk(await page.evaluate((k) => { const p = game.player.position, h = window.__bin; return Math.atan2(p.x - h.x, p.z - h.z) + k * Math.PI; }, k), 1.2);
                if (await page.evaluate(() => /pôr no chão/.test(Stealth.prompt(game)))) break;
            }
            const pd = await page.evaluate(() => { const D = Stealth.drag; const o = { anim: D && D.anim && D.anim.name, mode: D && D.mode, inst: !!(D && D.inst), act: game.player.action && game.player.action.name }; Stealth.interact(game); o.after = game.player.action && game.player.action.name; return o; });          // (põe no chão: carry_drop)
            await gameWait(page, 1.6, 100000);
            await settle();
            const b4 = await page.evaluate(() => ({ held: !!Stealth.drag, drops: Stealth.drops || 0, clip: window._t.actor.clip && window._t.actor.clip.name }));
            c.ok(!b4.held && b4.drops >= 1, `E no ombro: põe no chão com o clipe (carry_drop; ${b4.clip}; ${JSON.stringify(pd)})`);
        }

        // ------------------------------------------------------------------ 4) até 5 "escolhidos"
        const kp = await page.evaluate(() => {
            const keep = Stealth.kept.slice(), fake = Array.from({ length: 7 }, (_, i) => ({ alive: false, deadTimer: 9, id: 'f' + i }));
            for (const f of fake) Stealth.keep(f);
            const out = { n: Stealth.kept.length, first: fake.slice(0, 2).map((f) => f.persist), last: fake.slice(2).every((f) => f.persist), real: keep.length && !window._t.persist };
            for (const f of fake) { const i = Stealth.kept.indexOf(f); if (i >= 0) Stealth.kept.splice(i, 1); }
            return out;
        });
        c.ok(kp.n === 5 && kp.first.every((x) => !x) && kp.last, `no máximo ${5} corpos "escolhidos": o 6º libera o mais antigo (${JSON.stringify(kp)})`);

        // ------------------------------------------------------------------ 5) o ferido AGONIZANDO nas mãos sai do Resgate
        await force({ agony: 1 });
        id = await pick();
        await gameWait(page, 0.3, 100000);
        await page.evaluate(() => { const t = window._t, P = game.player.position; t._shot = { y: 0.4, region: 'leg', ox: 0.1, oz: 0, dx: t.position.x - P.x, dz: t.position.z - P.z, power: 0.5 }; t.takeDamage(t.hp + 1, { x: P.x, z: P.z }, 'player', null, 'gun'); t._shot = null; });
        await restore();
        await settle();
        await show();
        for (let i = 0; i < 6; i++) {                                    // (o corpo pode ainda estar escorregando: até ficar ao alcance)
            await near();
            if (await page.evaluate(() => { game.player.setCrouch(true); return Stealth.bodyNear(game) === window._t; })) break;
            await gameWait(page, 0.4, 100000);
        }
        const ag = await page.evaluate(() => {
            const g = game, p = g.player, t = window._t;
            p.action = null; p.setCrouch(true);
            const d = Math.hypot(t.position.x - p.position.x, t.position.z - p.position.z);
            if (d > 1.3) { const k = (d - 1.0) / d; p.teleport(new BABYLON.Vector3(p.position.x + (t.position.x - p.position.x) * k, 0, p.position.z + (t.position.z - p.position.z) * k)); }
            p.setCrouch(true);                                                                 // (o teleport levanta do agachado)
            const r0 = Rescue.list.has(t), pr = Stealth.prompt(g).replace(/<[^>]+>/g, ' ');
            Stealth.interact(g);
            const dbg = Stealth.drag && Stealth.drag.b === t ? '' : JSON.stringify({ d: +Math.hypot(t.position.x - p.position.x, t.position.z - p.position.z).toFixed(2), rag: !!t.rag, alive: t.alive, rise: !!(t.downed && t.downed.rise), shown: Stealth._shown(t.actor), can: Stealth._canAct(g), busy: p.busy, grab: Stealth._grabbable(g, t), lvl: Vehicle.sameLevel(t, p) });
            return { mode: t.downed && t.downed.mode, r0, pr, held: !!(Stealth.drag && Stealth.drag.b === t), r1: Rescue.list.has(t), dbg };
        });
        c.ok(ag.mode === 'agony' && ag.r0 && /arrastar o ferido/.test(ag.pr) && ag.held && !ag.r1, `agonizando: agachado, E arrasta o ferido ("${ag.pr.trim().slice(0, 30)}") — sai do Resgate ${ag.dbg}`);
        await gameWait(page, 1.3, 100000);
        const agP = await page.evaluate(() => { const I = Stealth.drag && Stealth.drag.inst; return I ? I.profile + ' ' + I.jinfo.filter((J) => J.motor).length : 'sem corpo físico'; });
        c.ok(/^unconscious 10$/.test(agP) || agP === 'sem corpo físico', `ferido vivo nas mãos: tônus de desacordado (${agP})`);
        await page.evaluate(() => Stealth.interact(game));
        const ag2 = await page.evaluate(() => ({ held: !!Stealth.drag, r: Rescue.list.has(window._t), downed: !!window._t.downed }));
        c.ok(!ag2.held && ag2.r && ag2.downed, 'solto, volta para a lista do Resgate (continua sangrando)');
        await settle();

        await page.evaluate(() => { CrimeExposure.evaluate = CrimeExposure.__keep; });
        c.ok(errors.length === 0, `sem erros no console${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
        await close();
    },
};
