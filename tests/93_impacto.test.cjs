// IMPACTO (combat/Combat._mark · world/BulletHoles · audio/AudioFX.setEar):
//   • o tiro que para na parede deixa a MARCA na face por onde entrou (rente a ela, na altura do tiro); o que vai no chão, no chão;
//   • as marcas somem com o tempo (anel: um tiroteio não acumula);
//   • vida baixa abafa o som do mundo (passa-baixa no fim da cadeia) e volta ao normal com a vida cheia.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'impacto',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        const place = await page.evaluate(async () => {
            Tutorial.skip(); AudioFX.init(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply(); Weather.cur.set('clear', true, true);
            // uma fachada alta com uma face livre: o jogador a 6 m dela, de frente
            const P = game.player.position;
            const L = CityGrid.obstaclesAround(P.x, P.z, 220).filter((o) => o.h > 5 && o.x1 - o.x0 > 6 && o.z1 - o.z0 > 6);
            for (const o of L) {
                const cx = (o.x0 + o.x1) / 2, sx = o.z0 - 6;                         // diante da face sul (z = z0)
                // o corredor até a face (1,6 m de largura) livre de qualquer outra caixa
                const blocked = CityGrid.obstaclesAround(cx, (sx + o.z0) / 2, 8).some((q) => q !== o && q.h > 0.3 && q.x1 > cx - 1.6 && q.x0 < cx + 1.6 && q.z1 > sx - 0.8 && q.z0 < o.z0 - 0.02);
                if (!MapGeo.isLand(cx, sx) || blocked || MapGeo.waterDepth(cx, sx) > 0) continue;
                game.player.teleport(new BABYLON.Vector3(cx, 0, sx)); game.player.root.rotation.y = 0;
                FootCamera.reset(0); game.camera.snapTo(game.player.position);
                const base = typeof Relief !== 'undefined' && Relief.on ? Relief.at(cx, sx) : 0;      // (o chão do lugar: no morro, o relevo)
                return { cx, sx, z0: o.z0, h: o.h, base };
            }
            return null;
        });
        c.ok(!!place, `achou uma parede para o teste`);
        if (!place) { await close(); return; }
        await page.waitForTimeout(2500);

        const wall = await page.evaluate(async (W) => {
            const p = game.player, n0 = BulletHoles.count;
            for (let i = 0; i < 5; i++) {
                game.combat.fire({ x: p.position.x, z: p.position.z, angle: 0, owner: 'player', ref: p, aim3: { x: W.cx + (i - 2) * 0.6, y: W.base + 1.4, z: W.z0 } }, 'pistol');
                await new Promise((r) => setTimeout(r, 120));
            }
            await new Promise((r) => setTimeout(r, 1200));
            const B = BulletHoles, out = [];
            for (let k = n0; k < B.count; k++) {
                const i = k % B.N, o = i * 12, ps = B.pos;
                out.push({ z: (ps[o + 2] + ps[o + 5] + ps[o + 8] + ps[o + 11]) / 4, y: (ps[o + 1] + ps[o + 4] + ps[o + 7] + ps[o + 10]) / 4, g: B.col[i * 16 + 3] });
            }
            return { n: B.count - n0, marks: out };
        }, place);
        const onFace = wall.marks.filter((m) => m.g === 0 && Math.abs(m.z - (place.z0 - 0.015)) < 0.06 && m.y - place.base > 0.6 && m.y - place.base < 2.4);
        c.ok(wall.n >= 4 && onFace.length >= 4, `tiros na parede: ${wall.n} marcas, ${onFace.length} rentes à face, na altura do tiro (${wall.marks.map((m) => (m.y - place.base).toFixed(2)).join(', ')} m do chão)`);

        const gnd = await page.evaluate(async (W) => {
            const p = game.player, n0 = BulletHoles.count, g = typeof Relief !== 'undefined' && Relief.on ? Relief.at(p.position.x, p.position.z + 3) : 0;
            game.combat.fire({ x: p.position.x, z: p.position.z, angle: 0, owner: 'player', ref: p, aim3: { x: p.position.x, y: g, z: p.position.z + 3 } }, 'pistol');
            await new Promise((r) => setTimeout(r, 900));
            const B = BulletHoles, i = (B.count - 1) % B.N;
            return { n: B.count - n0, ground: B.col[i * 16 + 3], y: B.pos[i * 12 + 1] - g };
        }, place);
        c.ok(gnd.n === 1 && gnd.ground === 1 && gnd.y < 0.3, `tiro no chão: a marca fica no chão (${gnd.y.toFixed(2)} m acima dele)`);

        const life = await page.evaluate(() => ({ life: BulletHoles.LIFE, N: BulletHoles.N }));
        c.ok(life.life <= 60 && life.N <= 128, `as marcas somem em ${life.life} s e o anel tem ${life.N} (não acumula)`);

        const ear = await page.evaluate(async () => {
            const p = game.player, f = () => AudioFX._ear ? AudioFX._ear.frequency.value : -1;
            const full = f();
            p.hp = p.maxHp * 0.08;
            await new Promise((r) => setTimeout(r, 1500));
            const low = f(), k = AudioFX._earK;
            p.hp = p.maxHp;
            await new Promise((r) => setTimeout(r, 1500));
            return { full, low, k, back: f() };
        });
        c.ok(ear.low > 0 && ear.low < ear.full * 0.3 && ear.back > ear.full * 0.8, `vida baixa abafa o som (${Math.round(ear.full)} → ${Math.round(ear.low)} Hz) e a vida cheia devolve (${Math.round(ear.back)} Hz)`);

        c.ok(!errors.length, `sem erros (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
