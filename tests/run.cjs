#!/usr/bin/env node
// ============================================================================
// tests/run.cjs — roda os testes do jogo no Chromium (sem placa de vídeo, como no CI).
//   node tests/run.cjs              todos (o teste de longa duração com SOAK_SECONDS, padrão 240 s de jogo por cenário)
//   node tests/run.cjs --quick      versão curta (CI): longa duração de 60 s por cenário
//   node tests/run.cjs smoke doors  só os que têm esses nomes
//   node tests/run.cjs --shard=2/20 só a parte 2 de 20 (o CI roda as 20 em paralelo: a suíte inteira não cabe em 60 min num job só).
//                                   As partes são repartidas pelo TEMPO de cada teste (PESO, segundos no CI): o mais lento vai para a
//                                   parte mais vazia, e as partes terminam juntas. Teste novo sem peso conta PESO_PADRAO.
// Cada arquivo tests/NN_nome.test.cjs exporta { name, run(ctx, check) }. Sai com código 1 se algum falhar.
// ============================================================================
const fs = require('fs'), path = require('path');
const { serve, Check } = require('./lib.cjs');

// Tempo de cada teste no CI (s, --quick), para repartir as partes. (Medido no runner do GitHub em dezembro/2026; os que faltam contam
// PESO_PADRAO. The ones that were always cut there by the limit of the job: the time on another machine of the same speed.)
const PESO = {
    soak: 1682, horizonte_vida: 1601, fluidez: 1506, low_poly: 1474, vfx: 1316, fisica_carro: 909, dinamica_carro: 896,
    arrastar_carregar: 807, doors: 796, carros_visual: 751, aggression: 714, telhados: 693, poligonos: 680, transito_rio: 679,
    cambaleio: 651, camera3p: 616, carros_luzes: 614, pelada: 612, ragdoll_fisico: 560, skins_npc: 559, personagens3d: 525, fachadas: 505,
    racha: 416, chao_luz: 400, sombra_sem_sol: 384, lod_niveis: 357, portas_carro: 340, desfechos: 337, todos_npcs: 329, lojas: 325,
    camera: 315, corrida: 312, modelo_base: 310, agua3d: 308, dano_arcade: 305, caos: 292, atropelamento: 272, teste_desenho: 269,
    npc_glb: 267, desempenho: 258, heroi_glb: 249, teste_esconder: 238, voo_sem_buraco: 235, ceu_clima_voo: 234, reacoes: 206, chao: 205,
    mototaxi: 201, graficos_menu: 200, postura: 200, relevo: 200, luz: 198, impactos: 197, longe: 192, minimo: 192, suco_desafios: 191,
    agua_nado: 190, cidade_cheia: 189, tela_limpa_camera: 189, modo_seguro: 186, procurado_evidencias: 185, arvores: 184, flanelinha: 181,
    graphics: 179, transito: 173, dano_carros: 172, poligonos_resto: 171, visual_ps3: 171, animacoes_catalogo: 171, postes: 170,
    veiculos_vida: 165, ponte_niveis: 164, chuva: 163, conversa: 163, agua: 155, visual_gpu: 149, perspectiva: 148, desenho_junto: 146, mira_fps: 146,
    armas: 140, lote_other: 139, mesma_pessoa: 138, som_distancia: 136, luta: 134, pedestres_regioes: 134, celular: 133, golpes: 132,
    alta_velocidade: 131, moto: 131, noite: 131, predios: 128, luz_veiculos: 126, favela_detalhe: 123, interiores: 118, tiros: 117,
    sombra_ar: 114, sons: 113, fumaca: 112, submundo_justica: 112, quedas: 111, teto_divisas: 109, animacoes: 107, bairros: 107, populacao: 105,
    andares_interiores: 104, sprites_hd: 104, pe_combate: 103, assalto: 102, roubo_furtivo: 101, contato_sujeira: 98, mapa_marcos: 96,
    mapa_novo: 96, bicicleta: 93, impacto: 93, autodromo_torcida: 92, hud: 91, posto: 91, puzzles: 91, bichos3d: 90, barraco: 89,
    rua_reage: 89, toque_npc: 88, crime_organizado: 87, dirigibilidade: 86, filtro_rio: 86, postes_semaforos_glb: 84, controles: 83,
    medicao: 83, icones: 82, mobile: 82, submundo_rua: 82, corres: 81, perseguicao_furtividade: 80, rede_esquemas: 78, rua_calma: 77,
    inquerito_furtividade: 75, smoke: 75, direcao: 72, lagoa: 71, variedade: 71, cidade_hd: 70, corcovado: 70, aeroporto: 69, flagrante: 68,
    invasao_casa: 67, posto_explode: 65, camera_ape: 63, tutorial: 60, systems: 57, camadas_chao: 52, chao_plano: 50, roupa: 46,
    transito_regras: 21, atlas_viario: 2,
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
