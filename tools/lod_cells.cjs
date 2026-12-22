// Gera src/art/LodCells.js: o tamanho de célula da malha reduzida (HeroGLB.reducedSteps) de cada modelo de NPC e alvo de triângulos, para
// o jogo não procurar durante a partida. Rodar de novo quando um modelo de assets/personagens ou NpcGLB.LOD_TRIS mudar:
//   node tools/lod_cells.cjs
const fs = require('fs'), path = require('path');
const L = require('../tests/lib.cjs');
(async () => {
    const s = await L.serve(), { page } = await L.boot({ url: s.url }, { query: 'gfx=low' });
    page.setDefaultTimeout(0);
    const cells = await page.evaluate(async () => {
        game.scene.getEngine().stopRenderLoop();
        HeroGLB.CELLS = {}; HeroGLB.cellsFound = {};
        for (const [id, m] of Object.entries(NpcGLB.MODELS)) {
            const D = HeroGLB.lite(await HeroGLB.load(m.url));
            if (!D) continue;
            D._model = id;
            const base = D._npcBase;
            if (!base && D.color) {                                    // (as regiões da textura separam as peças: a célula muda com elas)
                const img = new Image(); img.src = URL.createObjectURL(new Blob([D.color.bytes], { type: D.color.mime })); await img.decode();
                D._npcBase = NpcGLB._regions(D, img);
            }
            const full = D._npcBase;
            for (const b of [null, full]) for (const n of NpcGLB.LOD_TRIS) { D._npcBase = b; D._dec = null; HeroGLB.reduced(game.scene, D, n); }
            D._npcBase = full;
        }
        return HeroGLB.cellsFound;
    });
    const out = Object.keys(cells).sort().map((k) => `\t'${k}': ${+cells[k].toFixed(6)},\n`).join('');
    fs.writeFileSync(path.join(__dirname, '../src/art/LodCells.js'), `// GERADO por tools/lod_cells.cjs — não editar: modelo | triângulos dele | alvo (r = com as regiões da textura) → célula (m).\nObject.assign(HeroGLB.CELLS, {\n${out}});\n`);
    console.log(Object.keys(cells).length, 'células gravadas');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
