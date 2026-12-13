// PUZZLES (minigames/Puzzles.js) — raciocínio dentro do crime:
//   • o circuito gerado é SEMPRE solúvel (a solução energiza tudo; o embaralhado não) e a vitória vale pelo estado;
//   • girar até a solução pelo mínimo de giros dá ★★★; desfazer volta a peça; giros demais = curto ('alarm');
//   • o cofre dá as pistas exatas (● e ○), abre com o segredo e trava quando as tentativas acabam;
//   • a sequência é dente de serra; o cofre do arrombamento abre o puzzle e, resolvido, saqueia na hora; o save guarda os recordes.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
    name: 'puzzles',
    async run(ctx, c) {
        const { page, errors, close } = await boot(ctx);
        await gameWait(page, 2);
        const r = await page.evaluate(async () => {
            const out = {}, wait = (ms) => new Promise((res) => setTimeout(res, ms));
            Puzzles.load(null);

            // circuito: 60 gerados, todos solúveis pela solução e nenhum já resolvido
            let solv = 0, pre = 0;
            for (let i = 0; i < 60; i++) {
                const P = Puzzles._wiresNew(0.6 + (i % 6) * 0.2);
                if (Puzzles.wiresSolved(Object.assign({}, P, { cur: P.sol }))) solv++;
                if (Puzzles.wiresSolved(P)) pre++;
            }
            out.gen = [solv, pre];

            // jogar um circuito: desfazer, depois girar cada peça o mínimo até a solução
            let res = null, info = null;
            Puzzles.start('wires', { difficulty: 0.7, onEnd: (a, b) => { res = a; info = b; } });
            const P = Puzzles.active;
            out.open = !!document.querySelector('#puzzleBox .pz-grid') && document.querySelectorAll('#puzzleBox .pz-t').length === P.W * P.H;
            const src = P.sy * P.W + P.sx, i0 = P.cur.findIndex((m, i) => i !== src && m !== P.sol[i]);
            const m0 = P.cur[i0];
            Puzzles.wiresTurn(i0); Puzzles._wiresUndo();
            out.undo = P.cur[i0] === m0 && P.moves === 0;
            out.srcFixed = Puzzles.wiresTurn(src) === false;
            for (let i = 0; i < P.cur.length; i++) { let k = 0; while (P.cur[i] !== P.sol[i] && k < 4 && i !== src) { Puzzles.wiresTurn(i); k++; } }
            await wait(800);
            out.wires = { res, stars: info && info.stars, moves: P.moves, par: P.par, closed: !Puzzles.active };

            // curto: giros demais
            res = null;
            Puzzles.start('wires', { difficulty: 0.7, onEnd: (a) => { res = a; } });
            const Q = Puzzles.active, j = Q.cur.findIndex((m, i) => i !== Q.sy * Q.W + Q.sx && m !== 15 && m !== 5 && m !== 10);
            for (let k = 0; k < Q.limit + 2 && Puzzles.active === Q && !Q.done; k++) Puzzles.wiresTurn(j);
            await wait(1000);
            out.short = res;

            // cofre: pistas exatas, trava sem tentativas, abre com o segredo
            out.score = [Puzzles.score([1, 2, 3], [1, 3, 9]), Puzzles.score([4, 5, 6, 7], [7, 6, 5, 4])];
            res = null;
            Puzzles.start('safe', { difficulty: 0.7, onEnd: (a) => { res = a; } });
            const S = Puzzles.active, wrong = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !S.code.includes(d)).slice(0, S.D);
            for (let k = 0; k < S.tries; k++) Puzzles.safeGuess(wrong);
            await wait(1100);
            out.locked = res;
            let st = null;
            Puzzles.start('safe', { difficulty: 0.7, onEnd: (a, b) => { res = a; st = b.stars; } });
            const S2 = Puzzles.active;
            for (const d of S2.code) window.dispatchEvent(new KeyboardEvent('keydown', { key: String(d) }));
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
            await wait(900);
            out.safe = { res, st, keys: S2.log.length === 1 };

            // dente de serra
            const n0 = Puzzles.stats.safe.n;
            out.saw = [0, 1, 2, 3, 4].map((k) => { Puzzles.stats.safe.n = k; return Puzzles.saw('safe'); });
            Puzzles.stats.safe.n = n0;

            // save
            const sv = JSON.parse(JSON.stringify(Puzzles.serialize()));
            Puzzles.load(null); const z = Puzzles.stats.wires.n;
            Puzzles.load(sv);
            out.save = z === 0 && Puzzles.stats.wires.n === 1 && Puzzles.stats.safe.n === 1 && Puzzles.stats.safe.fails === 1 && Puzzles.stats.wires.fails === 1;
            out.status = /Cofre/.test(Puzzles.statusHtml((a, b) => `${a}: ${b}`));
            return out;
        });
        c.ok(r.gen[0] === 60 && r.gen[1] === 0, `circuitos gerados solúveis (${r.gen[0]}/60) e embaralhados (${r.gen[1]} já resolvidos)`);
        c.ok(r.open, 'a caixa de força abre com a grade');
        c.ok(r.undo, 'desfazer volta a peça e o giro');
        c.ok(r.srcFixed, 'o painel não gira');
        c.ok(r.wires.res === 'ok' && r.wires.stars === 3 && r.wires.moves === r.wires.par && r.wires.closed, `circuito pelo mínimo de giros: ★★★ (${JSON.stringify(r.wires)})`);
        c.eq(r.short, 'alarm', 'giros demais: curto');
        c.ok(r.score[0].hit === 1 && r.score[0].near === 1 && r.score[1].hit === 0 && r.score[1].near === 4, 'pistas do cofre exatas');
        c.eq(r.locked, 'alarm', 'cofre trava quando acabam as tentativas');
        c.ok(r.safe.res === 'ok' && r.safe.st === 3 && r.safe.keys, `cofre abre pelo teclado na 1ª tentativa: ★★★ (${JSON.stringify(r.safe)})`);
        c.ok(r.saw[3] < r.saw[2] && r.saw[1] > r.saw[0], `dente de serra (${r.saw.map((x) => x.toFixed(2)).join(' ')})`);
        c.ok(r.save && r.status, 'save e Status guardam os recordes');
        c.eq(errors.length, 0, `sem erros (${errors.slice(0, 3).join(' | ')})`);
        await close();
    },
};
