// COMBATE ARCADE (combat/Combat.js — Weapons e Gunplay —, Config.gunplay, docs/combate-arcade.md):
//   • o dano de cada arma segue a fórmula do calibre: 24 · √(E / 500 J) · classe (semi 1, auto 0,75, bago 0,6, minigun 0,5);
//   • a região pela altura do ponto atingido: cabeça, peito, barriga, perna, raspão — e os multiplicadores dela;
//   • com balas de verdade: o pedestre cai com 4 tiros de pistola no peito, o PM com 6; um tiro na cabeça mata na hora (e não deixa
//     o pedestre só desacordado);
//   • o jogador: a cabeça não mata na hora (× playerHead); o tiro na perna o derruba (corpo físico) e, depois de levantar, uma nova
//     bala na perna no intervalo de proteção não o derruba de novo.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'dano_arcade',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx, {});
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true; game.player.hp = game.player.maxHp = 100;
            const C = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3));
        });
        await gameWait(page, 2, 400000);

        // ------------------------------------------------------------------ a fórmula do calibre
        const f = await page.evaluate(() => {
            const K = { semi: 1, auto: 0.75, pellet: 0.6, minigun: 0.5 }, bad = [];
            for (const [k, W] of Object.entries(Weapons)) {
                if (!W.E) continue;
                const want = 24 * Math.sqrt(W.E / 500) * K[W.cls];
                if (Math.abs(W.dmg - want) > 0.5) bad.push(`${k}: ${W.dmg} ≠ ${want.toFixed(1)}`);
            }
            const order = ['pistol_sil', 'pistol', 'revolver', 'rifle', 'ak47'].map((k) => Weapons[k].dmg);
            return { bad, n: Object.values(Weapons).filter((W) => W.E).length, heavier: order.every((v, i) => !i || v >= order[i - 1]) };
        });
        c.ok(f.n >= 8 && !f.bad.length, `o dano de cada arma segue o calibre (${f.n} armas${f.bad.length ? ': ' + f.bad.join(', ') : ''})`);
        c.ok(f.heavier, 'calibre mais pesado tira mais por tiro (silenciada < pistola < revólver < fuzil < AK; a submetralhadora, automática, menos que a pistola)');

        // ------------------------------------------------------------------ as regiões
        const r = await page.evaluate(() => {
            const n = game.npcManager.npcs.find((m) => m.alive && !m.rag), p = n.position, g = Combat.ground(p.x, p.z), hp0 = n.hp;
            const at = (y, side = 0) => { const s = {}; const d = Gunplay.damage(24, n, 'npc', g + y, p.x + side, p.z, 0, 1, s); return { d, reg: s.region }; };
            return { head: at(1.7), chest: at(1.3), belly: at(0.95), leg: at(0.4), graze: at(1.3, 0.4), hp0,
                pl: (() => { const P = game.player, q = P.position, s = {}; return { head: Gunplay.damage(24, P, 'player', Combat.ground(q.x, q.z) + 1.7, q.x, q.z, 0, 1, s), chest: Gunplay.damage(24, P, 'player', Combat.ground(q.x, q.z) + 1.3, q.x, q.z, 0, 1, {}) }; })() };
        });
        c.note(`pistola no pedestre: cabeça ${r.head.d.toFixed(0)} · peito ${r.chest.d.toFixed(1)} · barriga ${r.belly.d.toFixed(1)} · perna ${r.leg.d.toFixed(1)} · raspão ${r.graze.d.toFixed(1)} · jogador: cabeça ${r.pl.head.toFixed(1)} / peito ${r.pl.chest.toFixed(1)}`);
        c.ok(r.head.reg === 'head' && r.chest.reg === 'chest' && r.belly.reg === 'belly' && r.leg.reg === 'leg' && r.graze.reg === 'graze', `a região pela altura e pelo raspão (${[r.head, r.chest, r.belly, r.leg, r.graze].map((x) => x.reg).join(', ')})`);
        c.ok(r.head.d > r.hp0 && Math.abs(r.chest.d - 8) < 0.01 && r.leg.d < r.belly.d && r.belly.d < r.chest.d && r.graze.d < r.chest.d, 'cabeça mata; peito > barriga > perna; raspão < peito');
        c.ok(r.pl.head < 100 && Math.abs(r.pl.head / r.pl.chest - 2) < 0.01, `no jogador a cabeça não mata na hora (${r.pl.head.toFixed(1)} = 2 × o peito)`);

        // ------------------------------------------------------------------ balas de verdade
        // (o alvo parado na frente do jogador, a 6 m; tiros sem dispersão, mirando no peito ou na cabeça)
        const shootUntil = (who, y, max) => page.evaluate(async ({ who, y, max }) => {
            const g = game, P = g.player, pm = g.policeManager;
            const L = who === 'cop' ? pm.officers.filter((u) => u.alive && !u.rag && u.index >= 0 && !u.guard && !u.arrest && !u.free) : g.npcManager.npcs.filter((m) => m.alive && !m.rag && !m.free && m.index >= 0 && m.fsm.name !== 'SWIM');
            const t = L.sort((a, b) => Math.hypot(a.position.x - P.position.x, a.position.z - P.position.z) - Math.hypot(b.position.x - P.position.x, b.position.z - P.position.z))[0];
            if (!t) return null;
            t.hp = t.maxHp;
            t.fsm.setState({ name: 'TEST', update() {} });
            if (t.nav && t.index >= 0) t.nav.crowd.agentGoto(t.index, t.nav.closestPoint(t.position));
            // o jogador a 6 m dele, numa direção com linha de visada
            let ok = false;
            for (let k = 0; k < 16 && !ok; k++) {
                const a = k * Math.PI / 8, x = t.position.x + Math.sin(a) * 6, z = t.position.z + Math.cos(a) * 6;
                if (!MapGeo.hasLineOfSight(x, z, t.position.x, t.position.z) || !MapGeo.isLand(x, z)) continue;
                P.teleport(new BABYLON.Vector3(x, 0, z)); ok = true;
            }
            if (!ok) return null;
            // (conta só as balas que pegaram NELE — outro pedestre pode entrar na frente — e em que região)
            const regs = [], td = t.takeDamage;
            t.takeDamage = function (...A) { if (this._shot && this._shot.region) regs.push(this._shot.region); return td.apply(this, A); };
            let shots = 0;
            for (; shots < max * 3 && t.alive && regs.length < max; shots++) {
                const q = t.position, gy = Combat.ground(q.x, q.z), p = P.position, n0 = regs.length;
                g.combat.fire({ x: p.x, z: p.z, angle: Math.atan2(q.x - p.x, q.z - p.z), owner: 'player', ref: P, aim3: { x: q.x, y: gy + y, z: q.z }, spreadMul: 0 }, 'pistol');
                for (let i = 0; i < 30 && regs.length === n0; i++) await new Promise((r) => setTimeout(r, 30));
                if (t.rag) { for (let i = 0; i < 80 && t.rag && t.alive; i++) await new Promise((r) => setTimeout(r, 50)); }
            }
            delete t.takeDamage;
            return { hits: regs.length, alive: t.alive, downed: !!t.downed, hp: t.maxHp, regs: regs.join(',') };
        }, { who, y, max });

        const npcChest = await shootUntil('npc', 1.3, 12);
        if (!npcChest) c.note('sem pedestre com linha de visada — pulado');
        else {
            c.note(`pedestre (${npcChest.hp} de vida): ${npcChest.hits} tiros de pistola (${npcChest.regs})`);
            c.ok(!npcChest.alive && npcChest.hits === 4, `o pedestre cai com 4 tiros de pistola no peito (${npcChest.hits}; antes eram 2)`);
        }
        const npcHead = await shootUntil('npc', 1.72, 3);
        if (npcHead) c.ok(!npcHead.alive && npcHead.hits === 1 && !npcHead.downed, `um tiro na cabeça mata na hora (${npcHead.hits} tiro: ${npcHead.regs}, ${npcHead.alive ? 'vivo' : npcHead.downed ? 'só desacordado' : 'morto'})`);
        const cop = await shootUntil('cop', 1.3, 14);
        if (!cop) c.note('sem policial por perto — pulado');
        else c.note(`PM: ${cop.hits} tiros (${cop.regs})`), c.ok(!cop.alive && cop.hits === 6, `o PM cai com 6 tiros de pistola no peito (${cop.hits}; antes eram 3)`);
        const copHead = await shootUntil('cop', 1.72, 3);
        if (copHead) c.ok(!copHead.alive && copHead.hits === 1, `o PM: um tiro na cabeça mata (${copHead.hits}: ${copHead.regs})`);

        // ------------------------------------------------------------------ o jogador: tiro na perna derruba
        await page.evaluate(() => { const P = game.player; P.invulnerable = false; P.hp = P.maxHp = 5000; P._legFallCd = 0; const C = CityGrid.center(); P.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3)); });
        await gameWait(page, 1.2, 200000);
        const legShot = () => page.evaluate(() => {
            const P = game.player, p = P.position, h = P.root.rotation.y, from = { x: p.x - Math.sin(h) * 8, z: p.z - Math.cos(h) * 8 };
            P._shot = { y: 0.4, region: 'leg', ox: Math.cos(h) * 0.12, oz: -Math.sin(h) * 0.12, dx: p.x - from.x, dz: p.z - from.z, power: 0.9 };
            P.takeDamage(5, from); P._shot = null;
            return { rag: !!P.rag, kind: P.rag && P.rag.kind, phys: !!(P.rag && P.rag.phys) };
        });
        const l1 = await legShot();
        c.ok(l1.rag && l1.kind === 'trip', `o tiro na perna derruba o jogador (${l1.kind}, ${l1.phys ? 'corpo físico' : 'encenado'})`);
        let up = false;
        for (let i = 0; i < 40 && !up; i++) { await gameWait(page, 0.25, 100000); up = await page.evaluate(() => !game.player.rag && !game.player.busy); }
        c.ok(up, 'e levanta');
        await gameWait(page, 0.6, 200000);
        c.note('proteção: ' + JSON.stringify(await page.evaluate(() => ({ cd: game.player._legFallCd }))));
        const l2 = await legShot();
        c.ok(!l2.rag, 'logo depois de levantar, outra bala na perna não o derruba de novo (proteção)');

        c.ok(errors.length === 0, `sem erros no console${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
        await close();
    },
};
