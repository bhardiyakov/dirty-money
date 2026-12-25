#!/usr/bin/env node
// ============================================================================
// tests/run.cjs — roda os testes do jogo no Chromium (sem placa de vídeo, como no CI).
//   node tests/run.cjs              todos (o teste de longa duração com SOAK_SECONDS, padrão 240 s de jogo por cenário)
//   node tests/run.cjs --quick      versão curta (CI): longa duração de 60 s por cenário
//   node tests/run.cjs smoke doors  só os que têm esses nomes
//   node tests/run.cjs --shard=2/8  só a parte 2 de 8 (o CI roda as 8 em paralelo: a suíte inteira não cabe em 60 min num job só).
//                                   As partes são repartidas pelo TEMPO de cada teste (PESO, segundos no CI): o mais lento vai para a
//                                   parte mais vazia, e as partes terminam juntas. Teste novo sem peso conta PESO_PADRAO.
// Cada arquivo tests/NN_nome.test.cjs exporta { name, run(ctx, check) }. Sai com código 1 se algum falhar.
// ============================================================================
const fs = require('fs'), path = require('path');
const { serve, Check } = require('./lib.cjs');

// Tempo de cada teste no CI (s, --quick), para repartir as partes. (Medido no runner do GitHub em dezembro/2026; os que faltam contam
// PESO_PADRAO.)
const PESO = {
    soak: 1657, personagens3d: 1138, telhados: 987, low_poly: 940, poligonos: 654, predios: 652, pelada: 487, camera: 481, bichos3d: 466,
    sprites_hd: 464, modelo_base: 460, doors: 426, mapa_marcos: 398, lojas: 361, camera3p: 337, fachadas: 315, poligonos_resto: 295,
    aggression: 288, visual_ps3: 265, caos: 250, racha: 249, chao_luz: 239, corrida: 237, ceu_clima_voo: 233, transito: 231,
    desempenho: 226, suco_desafios: 203, transito_rio: 200, agua3d: 200, minimo: 182, postura: 178, dano_carros: 150, modo_seguro: 132,
    luz: 125, graficos_menu: 120, flanelinha: 200, pedestres_regioes: 150, atlas_viario: 5, transito_regras: 35, chao_plano: 60, ponte_niveis: 113, celular: 112, veiculos_vida: 111, relevo: 101, luta: 96, favela_detalhe: 95, chuva: 93,
    bairros: 91, assalto: 88, noite: 85, teste_desenho: 81, chao: 80, conversa: 80, agua: 77, graphics: 76, som_distancia: 75,
    aeroporto: 72, moto: 70, teto_divisas: 67, postes: 66, fumaca: 63, arvores: 61, sons: 60, armas: 60, variedade: 53,
    autodromo_torcida: 52, tutorial: 48, animacoes: 48, lagoa: 47, interiores: 47, barraco: 46, perspectiva: 45, bicicleta: 44, icones: 44,
    populacao: 43, corcovado: 43, roubo_furtivo: 43, flagrante: 42, inquerito_furtividade: 42, smoke: 40, invasao_casa: 40, mobile: 38,
    direcao: 38, rua_calma: 38, roupa: 37, controles: 36, systems: 36, perseguicao_furtividade: 36, medicao: 35, camera_ape: 33,
    rua_reage: 33, pe_combate: 32, hud: 29, cidade_hd: 23, quedas: 190, filtro_rio: 90,
};
const PESO_PADRAO = 120;
// Parte k de n: o mais lento primeiro, sempre na parte com menos tempo somado (empate: a de menor número) — determinístico.
function shard(tests, k, n) {
    const parts = Array.from({ length: n }, () => ({ t: 0, names: new Set() }));
    const order = tests.slice().sort((a, b) => ((PESO[b.name] || PESO_PADRAO) - (PESO[a.name] || PESO_PADRAO)) || a.name.localeCompare(b.name));
    for (const t of order) {
        let best = parts[0];
        for (const p of parts) if (p.t < best.t) best = p;
        best.t += PESO[t.name] || PESO_PADRAO; best.names.add(t.name);
    }
    const mine = parts[k - 1];
    return { list: tests.filter((t) => mine.names.has(t.name)), secs: mine.t };
}

(async () => {
    const args = process.argv.slice(2), quick = args.includes('--quick'), only = args.filter((a) => !a.startsWith('--'));
    if (quick && !process.env.SOAK_SECONDS) process.env.SOAK_SECONDS = '60';
    const files = fs.readdirSync(__dirname).filter((f) => /^\d+_.+\.test\.cjs$/.test(f)).sort();
    let tests = files.map((f) => require(path.join(__dirname, f))).filter((t) => !only.length || only.some((o) => t.name.includes(o)));
    for (const o of only) if (!tests.some((t) => t.name.includes(o))) { console.log(`✗ nenhum teste se chama "${o}" (vale o nome dentro do arquivo, sem o número)`); process.exit(2); }
    const sh = (args.find((a) => a.startsWith('--shard=')) || '').match(/^--shard=(\d+)\/(\d+)$/);
    if (sh) {
        const k = +sh[1], n = +sh[2], r = shard(tests, k, n);
        tests = r.list;
        console.log(`parte ${k}/${n}: ${tests.map((t) => t.name).join(', ')} (~${Math.round(r.secs / 60)} min estimados)`);
    }
    const { srv, url } = await serve();
    const ctx = { url, quick };
    // SEGUNDA TENTATIVA: o Chromium por software no runner às vezes leva segundos por quadro e um teste de tempo de jogo/física/sorteio
    // falha por azar. Quem falhou roda de novo UMA vez, num navegador novo; passou na 2ª = INSTÁVEL (aparece no relatório, não derruba a
    // parte); falhou de novo = vermelho. Só tenta de novo com tempo sobrando (o job do CI morre em 60 min). RETRY=0 desliga.
    const retry = process.env.RETRY !== '0', budget = +(process.env.RETRY_BUDGET_MIN || 45) * 60000, tStart = Date.now();
    const runOnce = async (t) => {
        const c = new Check(t.name), t0 = Date.now();
        try { await t.run(ctx, c); } catch (e) { c.fails.push('exceção: ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e)); }
        return { c, s: ((Date.now() - t0) / 1000).toFixed(0) };
    };
    const show = (c) => { for (const n of c.notes) console.log(`    · ${n}`); for (const f of c.fails) console.log(`    ✗ ${f}`); };
    const results = [], flaky = [];
    for (const t of tests) {
        process.stdout.write(`▶ ${t.name} … `);
        let { c, s } = await runOnce(t);
        console.log(c.fails.length ? `✗ (${s}s)` : `✓ (${s}s)`);
        show(c);
        const est = (PESO[t.name] || PESO_PADRAO) * 1000;
        if (c.fails.length && retry && Date.now() - tStart + est < budget) {
            if (ctx.browser) { try { await ctx.browser.close(); } catch (e) { /* já fechado */ } ctx.browser = null; }      // (navegador novo)
            process.stdout.write(`  ↻ ${t.name} (2ª tentativa) … `);
            const r2 = await runOnce(t);
            console.log(r2.c.fails.length ? `✗ (${r2.s}s)` : `✓ (${r2.s}s) — INSTÁVEL: falhou na 1ª e passou na 2ª`);
            if (r2.c.fails.length) show(r2.c);
            else flaky.push({ name: t.name, fails: c.fails });
            c = r2.c;
        }
        results.push(c);
    }
    if (ctx.browser) await ctx.browser.close();
    srv.close();
    const bad = results.filter((r) => r.fails.length);
    if (flaky.length) {
        console.log(`\nINSTÁVEIS (passaram na 2ª tentativa — consertar a causa): ${flaky.map((f) => f.name).join(', ')}`);
        for (const f of flaky) for (const m of f.fails.slice(0, 3)) console.log(`    ${f.name}: ${m}`);
    }
    console.log(`\n${results.length - bad.length}/${results.length} testes passaram${bad.length ? ' — falharam: ' + bad.map((b) => b.name).join(', ') : ''}${flaky.length ? ` (${flaky.length} instável(is))` : ''}`);
    process.exit(bad.length ? 1 : 0);
})();
