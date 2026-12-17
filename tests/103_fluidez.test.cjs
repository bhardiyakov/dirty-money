// FLUIDEZ DAS TRANSIÇÕES (art/Char3D.js — _pose, _fadeStart/_fadeApply —, art/SpriteActor.js — GAIT —, combat/PhysRagdoll.js — write):
// o jogo anda em passo fixo de 1/60 s (Perf.fixedDt) e, a cada quadro, a posição no mundo da bacia, da cabeça, das mãos e dos pés do
// jogador é gravada. O DESVIO de um quadro é quanto a articulação fugiu do movimento que vinha (a aceleração × 1/60², em cm): um estalo
// é um pico. Mede:
//   • as trocas de clipe (parado → andar → correr → sprint → parar, meia-volta, agachar, soco, reação a tiro): nenhuma passa de 8 cm
//     (antes: 12,8 cm ao parar de correr — a mistura partia de uma pose CONGELADA —, 8,5 entre corrida e sprint — fora da lista GAIT);
//   • o corpo físico assentado → levantar: sem o estalo de quase 1 m (a pose física largada antes de o clipe novo chegar);
//   • a corrida sem o "dente" a cada quadro-chave (Catmull-Rom entre os quadros do clipe, em vez da mistura linear);
//   • o relógio das transições é o do jogo (Char3D.time anda com o passo fixo, não com o relógio real).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'fluidez',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); const P = game.player; P.invulnerable = true; Config.time.cycleSeconds = 1e12;
            const C = CityGrid.center(); P.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3));
        });
        await gameWait(page, 2, 400000);
        // (os clipes já no boneco: a 1ª vez que um clipe chega do gerador não é o que se mede aqui)
        await page.evaluate(async () => {
            const M = game.player.char3d.model;
            for (const k of ['idle', 'walk', 'run', 'sprint', 'crouch', 'punchL', 'punchR', 'hurt', 'hurt_l', 'hurt_r', 'hurt_b', 'flail', 'tumble', 'lie', 'lie_f', 'getup', 'getup_f']) M.clip(k + ':none');
            await new Promise((r) => setTimeout(r, 3000));
        });
        const t0 = await page.evaluate(() => {
            Perf.fixedDt = 1 / 60;
            const P = game.player, J = [1, 3, 6, 12, 9, 15];
            window.__rec = []; window.__lab = 'parado';
            window.__obs = game.scene.onAfterRenderObservable.add(() => {
                const C = P.char3d; if (!C || !C._B) return;
                const B = C._B, R = P.rag, row = { dt: game._dt, lab: window.__lab, clip: P.actor.clip && P.actor.clip.name, fade: C._fadeT >= 0, phys: !!(R && R.phys), rag: !!R, p: [] };
                for (const b of J) { const w = C.bodyPt(B[b * 12 + 3], B[b * 12 + 7], B[b * 12 + 11]); row.p.push(w.x, w.y, w.z); }
                window.__rec.push(row);
            });
            return Char3D.time;
        });
        const step = async (lab, fn, secs) => { await page.evaluate((a) => { window.__lab = a.lab; (0, eval)(a.fn)(); }, { lab, fn: `(${fn.toString()})` }); await gameWait(page, secs, 400000); };
        await step('parado', () => {}, 0.5);
        await step('anda', () => { game.input.keys.w = true; }, 1.0);
        await step('corre', () => { game.input.keys.shift = true; }, 1.2);
        await step('para de correr', () => { game.input.keys.w = false; game.input.keys.shift = false; }, 1.0);
        await step('anda de novo', () => { game.input.keys.w = true; }, 0.8);
        await step('meia-volta', () => { game.input.keys.w = false; game.input.keys.s = true; }, 0.8);
        await step('para', () => { game.input.keys.s = false; }, 0.8);
        await step('agacha', () => { game.player.setCrouch(true); }, 0.7);
        await step('levanta', () => { game.player.setCrouch(false); }, 0.7);
        await step('soco', () => { game._tryPrimary(); }, 0.9);
        await step('levou tiro', () => { const P = game.player; P.invulnerable = false; P.hp = 9999; P.maxHp = Math.max(P.maxHp, 9999); P.takeDamage(1, { x: P.position.x + 3, z: P.position.z }); P.invulnerable = true; }, 0.9);
        await step('atropelado', () => { const P = game.player; P.ragdoll({ dx: Math.sin(P.root.rotation.y), dz: Math.cos(P.root.rotation.y), power: 8 }); }, 0.1);
        for (let i = 0; i < 40 && await page.evaluate(() => !!game.player.rag); i++) await gameWait(page, 0.25, 100000);
        await step('de pé', () => {}, 0.5);
        const r = await page.evaluate((t0) => {
            game.scene.onAfterRenderObservable.remove(window.__obs); Perf.fixedDt = 0;
            const R = window.__rec, F = 1 / 60, dev = [];
            for (let i = 2; i < R.length; i++) {
                const a = R[i - 2], b = R[i - 1], q = R[i], d1 = b.dt || F, d2 = q.dt || F;
                let w = 0;
                for (let j = 0; j < 6; j++) {
                    let s = 0;
                    for (let k = 0; k < 3; k++) { const o = j * 3 + k, v1 = (b.p[o] - a.p[o]) / d1, v2 = (q.p[o] - b.p[o]) / d2; s += (v2 - v1) * (v2 - v1); }
                    w = Math.max(w, Math.sqrt(s) / ((d1 + d2) / 2) * F * F * 100);
                }
                dev[i] = w;
            }
            // as trocas de clipe: o quadro da troca, os 3 seguintes e os da mistura (fora do voo físico — o impacto do carro é um tranco de verdade)
            const trans = {}; let maxT = 0, where = '';
            let last = -99;
            for (let i = 2; i < R.length; i++) {
                if (R[i].clip !== R[i - 1].clip) last = i;
                if (R[i].phys || R[i - 1].phys || R[i - 2].phys || /^(flail|tumble)$/.test(R[i].clip)) continue;
                if (i - last > 3 && !R[i].fade) continue;
                const k = R[i].lab; trans[k] = Math.max(trans[k] || 0, dev[i]);
                if (dev[i] > maxT) { maxT = dev[i]; where = `${R[i].lab}: ${R[i - 1].clip}→${R[i].clip}`; }
            }
            // do chão ao de pé (o corpo físico já parado): deitado, levantando
            let maxG = 0;
            for (let i = 2; i < R.length; i++) if (R[i].rag && !R[i].phys && !R[i - 1].phys && !R[i - 2].phys && /^(lie|lie_f|getup|getup_f)$/.test(R[i].clip)) maxG = Math.max(maxG, dev[i]);
            const clips = R.map((x) => x.clip).filter((x, i, A) => x !== A[i - 1]).join('>');
            // o "dente" da corrida: a mão D no meio do clipe 'run' (fora das trocas) — a alternância do desvio de um quadro para o outro
            const mid = [];
            for (let i = 6; i < R.length; i++) if (R.slice(i - 6, i + 1).every((x) => x.clip === 'run' && !x.fade)) {
                const a = R[i - 2], b = R[i - 1], q = R[i]; let s = 0;
                for (let k = 0; k < 3; k++) { const o = 2 * 3 + k, v1 = (b.p[o] - a.p[o]) / F, v2 = (q.p[o] - b.p[o]) / F; s += (v2 - v1) * (v2 - v1); }
                mid.push(Math.sqrt(s) * F * 100);
            }
            let alt = 0, avg = 0;
            for (let i = 1; i < mid.length; i++) alt += Math.abs(mid[i] - mid[i - 1]);
            for (const x of mid) avg += x;
            return { trans, maxT, where, maxG, clips, saw: clips.includes('getup'), teeth: mid.length > 10 ? alt / (mid.length - 1) / (avg / mid.length) : -1, n: mid.length, clock: Char3D.time - t0 };
        }, t0);
        c.note(`trocas (pior desvio, cm): ${Object.entries(r.trans).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' · ')}`);
        c.note(`clipes: ${r.clips}`);
        c.ok(r.maxT < 8, `nenhuma troca de clipe com estalo: o pior desvio é ${r.maxT.toFixed(1)} cm (${r.where})`);
        c.ok(r.saw && r.maxG < 10, `do corpo físico no chão até de pé: pior desvio ${r.maxG.toFixed(1)} cm (antes, ~87 cm num quadro ao começar a levantar)`);
        c.ok(r.teeth >= 0 && r.teeth < 0.3, `a corrida sem o dente a cada quadro-chave (alternância ${r.teeth.toFixed(2)} do desvio médio, em ${r.n} quadros; linear dava ~0,6)`);
        c.ok(r.clock > 5 && r.clock < 30, `o relógio das transições anda com o jogo (passo fixo): ${r.clock.toFixed(1)} s de jogo`);
        c.ok(errors.length === 0, `sem erros de página (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
