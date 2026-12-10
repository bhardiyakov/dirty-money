// MODELO BASE DOS PERSONAGENS (docs/personagens-3d.md, "Modelo base"): o 'motor' (tools/asset_baker/personagem_base/
// build_character.py) gera o corpo, o cabelo e a mochila em peças arredondadas de poucos lados (o visual dos personagens de GTA San
// Andreas: normais suaves, pesos de 2 ossos, oclusão assada), por nível de detalhe, e o gerador encaixa essa malha nos ossos dele —
// todos os clipes, roupas, paletas, níveis e expressões continuam.
// Confere: no Node, o jogador (nível hero) com ~50% mais triângulos que o NPC mais detalhado (L0 = npc) e o rosto modelado (olhos,
// íris, sobrancelhas, boca: o shader não pinta o rosto por cima); cada nível mais leve que o anterior; o corpo feminino; as peças de
// cada roupa (bermuda, bota, paletó, regata); os membros com as proporções do modelo; a oclusão assada; a mochila do modelo;
// G.MODELO = 'realista' volta à malha antiga. No jogo: o jogador e os NPCs no modelo base, nos níveis certos.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { boot, gameWait } = require('./lib.cjs');

const ROOT = path.join(__dirname, '..');
// (contexto próprio: o modelo_base.js declara uma const global, e os outros testes carregam o gerador sem ele no mesmo processo)
function gen() {
    const D = path.join(ROOT, 'tools', 'asset_baker', 'generator'), cx = vm.createContext({ console, atob, Math, JSON });
    for (const f of ['NpcGenCore.js', 'NpcGenChar.js', 'NpcGenRender.js', 'NpcGenAnims.js', 'NpcGenTypes.js', 'NpcGenBuild.js', 'malha3d.js', 'malha3d_low.js', 'modelo_base.js', 'NpcGenMesh.js']) vm.runInContext(fs.readFileSync(path.join(D, f), 'utf8'), cx, { filename: f });
    return vm.runInContext('(() => { const G = {}; NpcGenCore(G); NpcGenChar(G); NpcGenRender(G); NpcGenAnims(G); NpcGenTypes(G); NpcGenBuild(G); NpcGenMesh(G); return G; })()', cx);
}

module.exports = {
    name: 'modelo_base',
    async run(ctx, c) {
        // ---- os arquivos do modelo
        const glb = (f) => { const p = path.join(ROOT, 'assets', 'personagens', f); return fs.existsSync(p) && fs.readFileSync(p).subarray(0, 4).toString() === 'glTF'; };
        c.ok(glb('character_base.glb') && glb('character_hero.glb'), 'assets/personagens: character_base.glb (NPC) e character_hero.glb (jogador) em glTF binário');
        const worker = fs.readFileSync(path.join(ROOT, 'assets', 'baked', 'wardrobe.worker.js'), 'utf8');
        c.ok(/NPC_MESH_BASE/.test(worker), 'o worker do gerador leva o modelo base (bake.cjs inclui modelo_base.js)');

        // ---- o gerador (Node)
        const G = gen(), B = G.MESH_BASE;
        c.ok(B && G.meshBaseOn(), 'gerador no modelo base por padrão');
        for (const g of ['m', 'f']) {
            const T = B.tris, h = T.hero[g].corpo + T.hero[g].cabelo, n = T.npc[g].corpo + T.npc[g].cabelo, r = h / n;
            c.ok(r >= 1.45 && r <= 1.6, `${g === 'm' ? 'homem' : 'mulher'}: jogador com ${h} triângulos de corpo + cabelo × ${n} do NPC mais detalhado (+${Math.round(r * 100 - 100)}%)`);
            const lv = ['hero', 'npc', 'mid', 'far', 'tiny'].map((l) => T[l][g].corpo);
            c.ok(lv.every((v, i) => i === 0 || v < lv[i - 1]), `${g}: cada nível mais leve que o anterior (${lv.join(' > ')})`);
        }
        const spec = Object.assign({}, G.variantSpec('civil_trabalhador', 0), { hair: 'short', head: null });
        const body = (s, lod) => G.lowBody(s, undefined, false, lod), mats = (L) => new Set(L.mt);
        const H = body(spec, 'hero'), N = body(spec, 'npc'), mh = mats(H), mn = mats(N);
        c.ok(H.tris / N.tris >= 1.4 && H.tris / N.tris <= 1.65, `mesmo personagem no jogo: jogador ${H.tris} × NPC ${N.tris} triângulos (+${Math.round(H.tris / N.tris * 100 - 100)}%)`);
        const rosto = ['eyew', 'eye', 'mouth', 'brow'].filter((k) => mh.has(G.M[k]));
        c.ok(rosto.length === 4 && !mn.has(G.M.eyew), `rosto do jogador modelado: ${rosto.join(', ')} (o NPC tem o rosto pintado pelo shader)`);
        c.ok(H.face[H.face.length - 1] === 1 && N.face[N.face.length - 1] === 0, 'a ficha do rosto avisa o shader: no jogador não pinta olhos, sobrancelhas nem boca por cima');
        let head = 0, hand = 0;
        for (let t = 0; t < H.tris; t++) { const b = H.bones[H.sk[t * 9]]; if (b === 'head') head++; else if (/^hand/.test(b)) hand++; }
        let headN = 0, handN = 0;
        for (let t = 0; t < N.tris; t++) { const b = N.bones[N.sk[t * 9]]; if (b === 'head') headN++; else if (/^hand/.test(b)) handN++; }
        c.ok(head > headN * 1.5 && hand > handN, `detalhe vai para a cabeça (${head} × ${headN}: olhos, sobrancelhas, boca) e as mãos (${hand} × ${handN})`);
        const mid = body(spec, 'mid'), far = body(spec, 'far'), tiny = body(spec, 'tiny');
        c.ok(N.tris > mid.tris && mid.tris > far.tris && far.tris > tiny.tris, `níveis dos NPCs: ${N.tris} > ${mid.tris} > ${far.tris} > ${tiny.tris}`);
        // corpo feminino: o mesmo número de faces, outra forma (quadril mais largo que os ombros; no homem, o contrário)
        const fem = body(Object.assign({}, spec, { gender: 'f' }), 'npc');
        const wid = (L, bone) => { let w = 0; for (let i = 0; i < L.n; i++) if (L.bones[L.sk[i * 3]] === bone) w = Math.max(w, Math.abs(L.p1[i * 3])); return w; };
        const hm = wid(N, 'pelvis') / wid(N, 'chest'), hf = wid(fem, 'pelvis') / wid(fem, 'chest');
        c.ok(hf > hm + 0.05, `corpo feminino do modelo: quadril/ombros ${hf.toFixed(2)} × ${hm.toFixed(2)} no masculino`);
        // as peças de cada roupa (e.only): bermuda = perna de fora, bota = cano na canela, paletó = colete e camisa por dentro, regata = sem manga
        const on = (L, re, mat) => { let k = 0; for (let i = 0; i < L.n; i += 3) if (re.test(L.bones[L.sk[i * 3]]) && L.mt[i] === mat) k++; return k; };
        const sh = body(Object.assign({}, spec, { bottom: 'shorts', shoes: 'sneaker' }), 'npc'), ja = body(Object.assign({}, spec, { top: 'jacket' }), 'npc'), tk = body(Object.assign({}, spec, { top: 'tank' }), 'npc');
        c.ok(on(sh, /^shin/, G.M.jeans) === 0 && on(sh, /^shin/, G.M.skin) > 50 && on(N, /^shin/, G.M.jeans) > 50, `bermuda: a canela de fora (${on(sh, /^shin/, G.M.skin)} faces de pele; de calça, ${on(N, /^shin/, G.M.jeans)} de jeans)`);
        c.ok(on(N, /^shin/, G.M.shoe) > 30 && on(sh, /^shin/, G.M.shoe) === 0, `bota com cano na canela (${on(N, /^shin/, G.M.shoe)} faces), tênis sem`);
        c.ok(on(ja, /^chest/, G.M.accent) > 20 && on(N, /^chest/, G.M.accent) === 0, `paletó aberto: colete e camisa por dentro na cor de destaque (${on(ja, /^chest/, G.M.accent)} faces)`);
        // (na regata, só a borda do ombro do tronco — que segue o braço — fica no osso do braço; a manga desce)
        const sleeve = (L) => { let k = 0, low = 0; for (let i = 0; i < L.n; i += 3) if (/^uarm/.test(L.bones[L.sk[i * 3]]) && L.mt[i] === G.M.shirt) { k++; low = Math.min(low, L.p1[i * 3 + 2], L.p1[i * 3 + 5], L.p1[i * 3 + 8]); } return { k, low }; };
        const sk = sleeve(tk), sn = sleeve(N);
        c.ok(sk.low > -2 && sn.k > 20 && sn.low < -5, `regata sem manga (pano no braço só na borda do ombro: ${sk.k} faces até ${sk.low.toFixed(1)}); camiseta com manga curta (${sn.k} faces até ${sn.low.toFixed(1)})`);
        // proporções do modelo nos membros (seção na escala do comprimento: braço, canela e mão não engrossam até a caixa das formas)
        const F = G.meshFit('m', 'base'), near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
        const prop = ['uarm_R', 'farm_R', 'thigh_R', 'shin_R'].every((b) => near(F[b].s[0], F[b].s[2] * G.shapeFor(b)[2]) && near(F[b].s[1], F[b].s[2] * G.shapeFor(b)[2]));
        c.ok(prop && near(F.hand_R.s[0], F.hand_R.s[2]) && near(F.foot_R.s[0], F.foot_R.s[1]), 'braços, pernas, mãos e pés com as proporções do modelo (escala única por osso)');
        let ao = 0; for (let i = 0; i < N.n; i++) ao += N.ao[i];
        c.ok(ao / N.n > 0.05 && ao / N.n < 0.5, `oclusão assada do modelo por vértice (média ${(ao / N.n).toFixed(2)})`);
        const bag = G.lowBody(Object.assign({}, spec, { bag: 'backpack' }), undefined, true, 'npc'), sem = G.lowBody(spec, undefined, true, 'npc');
        c.ok(mats(bag).has(G.M.bag) && bag.tris - sem.tris >= 100, `mochila do modelo (+${bag.tris - sem.tris} triângulos)`);
        G.MODELO = 'realista';
        const R = body(spec, 'npc');
        c.ok(!G.meshBaseOn() && R.tris !== N.tris, `G.MODELO = 'realista' volta à malha antiga (${R.tris} triângulos)`);
        G.MODELO = undefined;

        // ---- no jogo
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high&poly=1' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            if (game.autoQuality) game.autoQuality.off = true;
            // (no CI o Chromium por software pode levar segundos por quadro e a vigia do modo seguro achar a tela "em branco": desligada
            // aqui — no modo simples todos os bonecos ficam no nível mais leve e o teste de níveis não teria o L0)
            if (SafeMode._obs) { game.scene.onAfterRenderObservable.remove(SafeMode._obs); SafeMode._obs = null; }
            if (Char3D.safe) { Char3D.safe = false; Char3D.lodBias = (Config.perf && Config.perf.lodBias) || 1; }
            game.player.teleport(new BABYLON.Vector3(63, 0, 30)); game.camera.snapTo(game.player.position);
        });
        await gameWait(page, 8, 400000);
        let st = null;
        for (let k = 0; k < 10; k++) {
            st = await page.evaluate(() => {
                const P = game.player.char3d, M = P && P.model, npc = {};
                for (const [k, T] of Char3D._types) if (T.ready && T.tris) (npc[k.slice(-1)] || (npc[k.slice(-1)] = [])).push({ tris: T.tris, modelo: T.modelo, nivel: T.nivel });
                return { modelo: Char3D.modelo, p: M && M.ready ? { tris: M.tris, modelo: M.modelo, nivel: M.nivel, clips: ['idle:none', 'walk:none', 'run:none'].map((c) => typeof M.clips.get(c)) } : null, npc };
            });
            if (st.p && st.npc[0] && st.p.clips.every((t) => t === 'object')) break;
            await gameWait(page, 3, 120000);
        }
        const p = st.p || {}, L0 = st.npc[0] || [], all = Object.values(st.npc).flat();
        c.ok(st.modelo === 'base' && p.modelo === 'base' && p.nivel === 'hero', `jogador no modelo base, nível hero (${p.tris} triângulos com os acessórios)`);
        c.ok(p.clips && p.clips.every((t) => t === 'object'), `clipes do jogador prontos no modelo novo (parado, andando, correndo: ${p.clips})`);
        c.ok(all.length > 0 && all.every((x) => x.modelo === 'base'), `NPCs no modelo base: ${all.length} modelos (${Object.keys(st.npc).map((l) => 'L' + l + ' ' + st.npc[l].map((x) => x.nivel)[0]).join(', ')})`);
        const avg0 = L0.length ? L0.reduce((a, x) => a + x.tris, 0) / L0.length : 0;
        c.ok(L0.length && L0.every((x) => x.nivel === 'npc') && p.tris > avg0, `jogador (${p.tris}) acima do NPC L0 médio (${Math.round(avg0)})`);
        c.noErrors(errors, 'modelo base');
        await close();
    },
};
