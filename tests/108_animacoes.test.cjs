// REVISÃO DE ANIMAÇÕES (src/tools/AnimCatalog.js, src/tools/DevAnim.js, animacoes.html):
//   • a página animacoes.html lista TODAS as animações do gerador (nenhuma fora do catálogo: a categoria "Outros" fica vazia), desenha os
//     quadros-chave numerados de um clipe pelo Worker do gerador e abre direto no clipe do endereço (#tipo/clipe:arma);
//   • a aba ANIMAÇÕES do modo dev toca um clipe no jogador e o PRENDE (o jogo pede outro e nada muda), pausa (o tempo para), anda
//     quadro a quadro (o número da linha de estado = o da página), e solta (o jogo volta a escolher);
//   • o NPC de teste: do tipo escolhido, parado (sem IA), toca o clipe da prévia; sai da lista de pedestres ao soltar.
const { boot } = require('./lib.cjs');

module.exports = {
    name: 'animacoes_catalogo',
    async run(ctx, c) {
        // ---- a página
        const { chromium } = require('playwright');
        const browser = ctx.browser || (ctx.browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }));
        const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
        const perr = [];
        page.on('pageerror', (e) => perr.push('pageerror: ' + e.message));
        page.on('console', (m) => { if (m.type() === 'error') perr.push('console: ' + m.text().slice(0, 300)); });
        await page.goto(ctx.url + '/animacoes.html#protagonista/run:pistol');
        await page.waitForFunction(() => /animações/.test(document.getElementById('status').textContent), null, { timeout: 120000 });
        await page.waitForFunction(() => document.querySelectorAll('.clip.target .fr:not(.live)').length > 0, null, { timeout: 180000 });
        const P = await page.evaluate(() => ({
            cards: document.querySelectorAll('.clip').length,
            outros: [...document.querySelectorAll('h2')].some((h) => /^Outros/.test(h.textContent)),
            target: document.querySelector('.clip.target .key').textContent,
            nums: [...document.querySelectorAll('.clip.target .view')[0].querySelectorAll('.fr:not(.live) span')].map((s) => s.textContent),
            meta: document.querySelector('.clip.target .meta').textContent,
        }));
        c.ok(P.cards >= 120, `página: todas as animações (${P.cards})`);
        c.ok(!P.outros, 'página: todo clipe do gerador tem nome e categoria no catálogo');
        c.eq(P.target, 'run:pistol', 'página: abre no clipe do endereço');
        const n = +P.meta.split(' ')[0];
        c.ok(n > 1 && P.nums.length === n && P.nums[0] === '#0' && P.nums[n - 1] === '#' + (n - 1), `página: os quadros numerados de #0 a #${n - 1} (${P.nums.join(' ')})`);
        c.noErrors(perr, 'página');
        await page.close();

        // ---- a aba do modo dev
        const { page: g, close, errors } = await boot(ctx, {});
        const r = await g.evaluate(async () => {
            const wait = (k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
            const D = game.dev; D.setEnabled(true); D.tab = 'ANIMAÇÕES'; D.toggle();
            for (let i = 0; i < 600 && !DevAnim.cat; i++) await wait(5);
            const o = { cat: DevAnim.cat ? DevAnim.cat.reduce((a, G) => a + G.clips.length, 0) : 0 };
            const a = game.player.actor;
            DevAnim.play('sprint', 'none'); await wait(20);
            o.clip = a.clip && a.clip.name;
            a.play('walk', 'none'); o.held = a.clip.name;                       // (o jogo pedindo outro: continua o da prévia)
            DevAnim.pause(true); const t = a.time; await wait(15); o.still = a.time === t;
            const f0 = DevAnim._frame(a); DevAnim.step(1); o.next = DevAnim._frame(a) === (f0 + 1) % a.clip.frames;
            DevAnim.status(); o.state = document.getElementById('devAnimState').textContent;
            o.stateOk = o.state.includes('sprint:none #' + DevAnim._frame(a));
            DevAnim.setTarget('npc'); await wait(10);
            const npc = DevAnim.npc; o.npc = !!npc && npc.alive && game.npcManager.npcs.includes(npc); o.type = npc && npc.actor.npcType;
            DevAnim.play('dance', 'none'); const p0 = npc.transform.position.clone(); await wait(40);
            o.npcClip = npc.actor.clip && npc.actor.clip.name; o.npcStill = BABYLON.Vector3.Distance(p0, npc.transform.position) < 0.01;
            DevAnim.release(); await wait(5);
            o.released = !game.player.actor.devHold && !DevAnim.npc && !game.npcManager.npcs.includes(npc);
            return o;
        });
        c.ok(r.cat >= 120, `aba: o catálogo do gerador (${r.cat})`);
        c.eq(r.clip, 'sprint', 'aba: toca o clipe no jogador');
        c.eq(r.held, 'sprint', 'aba: o clipe fica preso (o jogo pede outro e nada muda)');
        c.ok(r.still, 'aba: pausado, o tempo do clipe para');
        c.ok(r.next, 'aba: quadro ▶ avança um quadro-chave');
        c.ok(r.stateOk, `aba: a linha de estado mostra "clipe:arma #quadro" (${r.state.replace(/\n/g, ' / ')})`);
        c.ok(r.npc, 'aba: o NPC de teste entra na lista de pedestres');
        c.eq(r.type, 'civil_trabalhador', 'aba: o NPC de teste é do tipo escolhido');
        c.eq(r.npcClip, 'dance', 'aba: o NPC de teste toca o clipe');
        c.ok(r.npcStill, 'aba: o NPC de teste fica parado');
        c.ok(r.released, 'aba: soltar devolve o jogador ao jogo e tira o NPC de teste');
        c.noErrors(errors, 'aba do modo dev');
        await close();
    },
};
