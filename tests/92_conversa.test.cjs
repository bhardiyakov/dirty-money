// CONVERSA (ui/Bubbles: o ouvido do jogador · npc/Dialogues: as conversas da roda · npc/Talk: o pedestre fala com você e você responde):
//   • o balão só aparece se o jogador ouviria: conversa colada inteira, na beirada abafada ("…"), do outro lado da rua nada; grito vai longe;
//   • a roda de conversa fala roteiros (um puxa, o outro responde) — bem mais falas que antes;
//   • o pedestre puxa assunto, a barra de resposta aparece (↑ concordar ↓ discordar ← apreciar → depreciar), e a reação segue o
//     temperamento: bom papo, briga (esquentado) ou fuga (medroso / diante de uma arma).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'conversa',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Weather.cur.set('clear', true, true); game.dayNight.hour = 14; game.player.invulnerable = true; Talk._cool = 1e9;
            if (typeof Bonds !== 'undefined') Bonds.FRIEND_AT = 1e9;      // (os mesmos pedestres conversam várias vezes: sem a oferta de amizade encadeada — teste 121)
            window.__mv = (n, x, z) => { const v = new BABYLON.Vector3(x, 0, z); n.transform.position.copyFrom(v); if (n.index >= 0) n.nav.crowd.agentTeleport(n.index, v); };      // (o pedestre anda pelo crowd)
        });
        await page.waitForTimeout(1500);

        // ------------------------------------------------------------------ o ouvido
        const ear = await page.evaluate(async () => {
            const P = game.player.position, n = game.npcManager.npcs.find((q) => q.alive && !q.rag), out = {};
            n.fsm.setState(new TalkState(n, game.player, 60));
            const at = async (d) => { __mv(n, P.x + d, P.z); await new Promise((r) => setTimeout(r, 150)); };      // (o boneco acompanha no quadro seguinte)
            await at(3); out.near = !!Bubbles.say(n, 'Rapaz, nem te conto o que aconteceu ontem', { key: 'tq' }); out.nearMuf = Bubbles.list.find((b) => b.key === 'tq').muf;
            await at(7.5); out.mid = !!Bubbles.say(n, 'Rapaz, nem te conto o que aconteceu ontem', { key: 'tq' }); const b = Bubbles.list.find((q) => q.key === 'tq'); out.midMuf = b.muf; out.midText = b.el.textContent;
            await at(16); out.far = Bubbles.say(n, 'Viu o jogo ontem?', { key: 'tq2' });
            out.shout = !!Bubbles.say(n, 'SOCORRO!', { tone: 'shout', key: 'tq3' });
            await at(5); out.whisper = Bubbles.say(n, 'psiu…', { tone: 'whisper', key: 'tq4' });
            Bubbles.clear(); n.toWander();
            return out;
        });
        c.ok(ear.near && ear.nearMuf === false, `colado (3 m): a fala inteira`);
        c.ok(ear.mid && ear.midMuf === true && ear.midText.includes('…'), `na beirada (7,5 m): só pedaços — "${ear.midText}"`);
        c.ok(ear.far === null && ear.shout, `do outro lado da rua (16 m) a conversa não aparece; o grito sim`);
        c.ok(ear.whisper === null, `cochicho a 5 m não se ouve`);

        // ------------------------------------------------------------------ a roda de conversa
        await gameWait(page, 0);                                              // (instala o relógio do jogo: window.__gt)
        const chat = await page.evaluate(async () => {
            const P = game.player.position, ns = game.npcManager.npcs.filter((q) => q.alive && !q.rag).slice(0, 2), seen = new Set();
            const all = new Set(Dialogues.SCRIPTS.flatMap((s) => s.lines.map((l) => l[1])));
            const c0 = { x: P.x + 2.5, z: P.z };
            ns.forEach((q, i) => { __mv(q, c0.x + (i ? 0.6 : -0.6), c0.z); q.fsm.setState(new ChatState(q, ns, c0, i, 60)); });
            const r0 = Date.now(); window.__gt = 0;      // (21 s de JOGO — o gancho do gameWait —, não de relógio: no CI lento o jogo anda ~1 s em 10)
            for (let k = 0; (window.__gt < 21 || seen.size < 2) && window.__gt < 45 && Date.now() - r0 < 400000; k++) { await new Promise((r) => setTimeout(r, 300)); for (const b of Bubbles.list) if (ns.includes(b.anchor)) seen.add(b.text); }
            ns.forEach((q) => q.toWander());
            const S = [...seen], one = Dialogues.SCRIPTS.some((sc) => sc.lines.some((l, i) => i + 1 < sc.lines.length && S.some((t, j) => t === l[1] && S[j + 1] === sc.lines[i + 1][1])));      // (duas falas seguidas, na ordem, de uma mesma conversa — em 21 s a roda pode emendar a seguinte, e no CI lento uma amostra pode pegar o fim de uma e o começo de outra)
            return { scripts: Dialogues.SCRIPTS.length, lines: all.size, seen: S, ok: one, who: new Set(Bubbles.list.filter((b) => ns.includes(b.anchor)).map((b) => b.anchor.id)).size };
        });
        c.ok(chat.scripts >= 40 && chat.lines >= 27 * 3, `conversas roteirizadas: ${chat.scripts} conversas, ${chat.lines} falas (antes: 9 frases soltas)`);
        c.ok(chat.seen.length >= 2 && chat.ok, `a roda conversa de verdade: ${chat.seen.slice(0, 4).map((t) => '"' + t + '"').join(' → ')}`);

        // ------------------------------------------------------------------ falando com o jogador
        // (no CI lento o pedestre às vezes sai da conversa logo depois de começar — algo da rua o tira do TALK: tenta com outro, até 4 vezes)
        const setup1 = async (kind) => page.evaluate((kind) => {
            const P = game.player.position;
            const n = game.npcManager.npcs.find((q) => q.alive && !q.rag && !q.free && q.fsm.name === 'WANDER' && !Talk._seen.has(q.id));
            __mv(n, P.x + 1.8, P.z); n.fsm.setState(new TalkState(n, game.player, 60));
            return n.id;
        }, kind).then((id) => page.waitForTimeout(200).then(() => page.evaluate(([id, kind]) => {
            const n = game.npcManager.npcs.find((q) => q.id === id);
            const C = Talk.start(game, n, kind);
            return { ok: !!C, state: n.fsm.name, bar: document.getElementById('talkBar').style.display, btns: document.querySelectorAll('#talkBar button').length, id: n.id, text: C && C.R.t };
        }, [id, kind])));
        const setup = async (kind) => {
            let r = null;
            for (let k = 0; k < 4; k++) {
                r = await setup1(kind);
                await page.waitForTimeout(300);
                if (await page.evaluate((id) => !!(Talk.cur && Talk.cur.n.id === id && Talk.cur.n.fsm.name === 'TALK'), r.id)) return r;
            }
            return r;
        };
        const s1 = await setup('opinion');
        c.ok(s1.ok && s1.state === 'TALK' && s1.bar === 'block' && s1.btns === 4, `o pedestre puxa assunto ("${s1.text}"): para, barra com 4 respostas`);
        await page.keyboard.press('ArrowLeft');
        await page.waitForTimeout(400);
        for (let k = 0; k < 20 && await page.evaluate(() => !!Talk.cur); k++) await page.waitForTimeout(250);      // (CI lento: a tecla é lida no próximo quadro)
        const r1 = await page.evaluate(() => ({ cur: !!Talk.cur, praise: Talk.stats.replies.praise || 0, bar: document.getElementById('talkBar').style.display, me: (Bubbles.list.find((b) => b.key === 'talkme') || {}).text }));
        c.ok(!r1.cur && r1.praise === 1 && r1.bar === 'none' && !!r1.me, `← apreciar pelo teclado: o jogador fala ("${r1.me}") e a barra fecha`);

        const good = await (async () => { await setup('ask'); return page.evaluate(async () => { const n = Talk.cur.n, out = Talk.reply(game, 'agree'); await new Promise((r) => setTimeout(r, 3400)); return { out, st: n.fsm.name }; }); })();
        c.ok(good.out === 'great' && !/^(TALK|FIGHT|FLEE)$/.test(good.st), `ajudar quem pediu: bom papo e ele segue o caminho (${good.out} → ${good.st})`);
        const ign = await (async () => { await setup('nice'); return page.evaluate(async () => { const n = Talk.cur.n; __mv(n, n.position.x + 12, n.position.z); for (let k = 0; k < 24 && ((Talk.cur && Talk.cur.n === n) || n.fsm.name === 'TALK'); k++) await new Promise((r) => setTimeout(r, 250)); return { cur: !!(Talk.cur && Talk.cur.n === n), st: n.fsm.name }; }); })();
        c.ok(!ign.cur && ign.st !== 'TALK', `se afastou sem responder: a conversa acaba (${ign.st})`);

        const fight = await (async () => { await setup('provoke'); return page.evaluate(async () => { const C = Talk.cur; C.ctx.hostil = false; C.ctx.esquentado = true; C.ctx.armado = false; C.ctx.weapon = null; const n = C.n, out = Talk.reply(game, 'mock'); await new Promise((r) => setTimeout(r, 1200)); const st = n.fsm.name; n.toWander(); return { out, st }; }); })();
        c.ok(fight.out === 'fight' && fight.st === 'FIGHT', `depreciar um esquentado que provocou: ele parte pra briga (${fight.out} → ${fight.st})`);
        const flee = await (async () => { await setup('opinion'); return page.evaluate(async () => { const C = Talk.cur; C.ctx.hostil = false; C.ctx.esquentado = false; const n = C.n, out = Talk.reply(game, 'mock'); await new Promise((r) => setTimeout(r, 1200)); return { out, st: n.fsm.name }; }); })();
        c.ok(flee.out === 'flee' && flee.st === 'FLEE', `depreciar um medroso: ele foge (${flee.out} → ${flee.st})`);
        const gun = await (async () => { await setup('provoke'); return page.evaluate(() => { const C = Talk.cur; C.ctx.hostil = false; C.ctx.esquentado = true; C.ctx.armado = true; C.ctx.weapon = null; return Talk.reply(game, 'mock'); }); })();
        c.ok(gun === 'flee', `esquentado, mas você de arma de fogo na mão: ele não encara, foge (${gun})`);
        // ------------------------------------------------------------------ periferia: mais armados e os hostis
        const per = await page.evaluate(() => {
            const T = Temper, keep = T.periphery, ns = game.npcManager.npcs.filter((q) => q.alive), cnt = (on, h) => {
                T.periphery = () => on; game.dayNight.hour = h;
                const o = { n: 0, fighter: 0, armed: 0, hostile: 0, w: {} };
                for (const q of ns) { const P = T.profile(q, game); o.n++; if (P.fighter) o.fighter++; if (P.weapon) { o.armed++; o.w[P.weapon] = (o.w[P.weapon] || 0) + 1; } if (P.hostile) o.hostile++; }
                return o;
            };
            const out = { centro: cnt(false, 14), per: cnt(true, 14), perNoite: cnt(true, 23) };
            T.periphery = keep; game.dayNight.hour = 14;
            return out;
        });
        const fmt = (o) => `${o.fighter}/${o.n} revidam, ${o.armed} armados ${JSON.stringify(o.w)}, ${o.hostile} hostis`;
        c.ok(per.per.fighter >= per.centro.fighter && per.per.armed > per.centro.armed && per.centro.hostile === 0 && per.per.hostile > 0 && per.perNoite.hostile >= per.per.hostile,
            `periferia mais perigosa — centro: ${fmt(per.centro)} · periferia: ${fmt(per.per)} · de noite: ${per.perNoite.hostile} hostis`);
        c.note(`centro: ${fmt(per.centro)} · periferia: ${fmt(per.per)} · periferia de noite: ${per.perNoite.hostile} hostis`);
        const calm = await (async () => { await setup('threat'); return page.evaluate(() => { const C = Talk.cur; Object.assign(C.ctx, { hostil: true, esquentado: true, weapon: 'bat', armado: false }); return Talk.reply(game, 'agree'); }); })();
        c.ok(calm === 'calm', `concordar com o hostil acalma (${calm})`);
        const back = await (async () => { await setup('threat'); return page.evaluate(() => { const C = Talk.cur; Object.assign(C.ctx, { hostil: true, esquentado: true, weapon: 'bat', armado: true }); return Talk.reply(game, 'mock'); }); })();
        c.ok(back === 'backoff' || back === 'armed', `hostil de taco diante da sua arma de fogo: quase sempre recua (${back})`);


        const thr = await (async () => { await setup('threat'); return page.evaluate(async () => {
            const C = Talk.cur; Object.assign(C.ctx, { hostil: true, esquentado: true, weapon: 'knife', armado: false });
            const n = C.n, out = Talk.reply(game, 'mock'); await new Promise((r) => setTimeout(r, 1200));
            const st = n.fsm.name, w = n.fsm.current && n.fsm.current.weapon; n.toWander(); return { out, st, w, text: C.R.t };
        }); })();
        c.ok(thr.out === 'armed' && thr.st === 'FIGHT' && thr.w === 'knife', `hostil intimidando ("${thr.text}") e você deprecia: ele vem de faca na mão (${thr.out} → ${thr.st}, ${thr.w})`);
        c.ok(errors.length === 0, `sem erros no console${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
        await close();
    },
};
