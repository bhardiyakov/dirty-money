// Compila o mar 3D (src/water/*.ts) para os .js que o index.html carrega, cada um com um cabeçalho que guarda o sha1 do .ts de
// origem. `node build.cjs --check` não compila: só confere se cada .js corresponde ao .ts atual (o teste 87_agua3d faz a mesma conta).
//   npm run water:install   (uma vez: TypeScript + os tipos do Babylon 6.40)
//   npm run build:water
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');

const DIR = path.join(__dirname, '..', '..', 'src', 'water');
const SOURCES = ['seaState', 'waterMath', 'waves', 'waterMaterial', 'waterShader', 'WaterSystem', 'AquaticLocomotionController', 'buoyancy', 'waterDebug', 'sea'];
const sha1 = (s) => crypto.createHash('sha1').update(s.replace(/\r\n/g, '\n')).digest('hex');
const header = (name, hash) => `// GERADO de src/water/${name}.ts (sha1 ${hash}) por \`npm run build:water\`. Não edite: mude o .ts e recompile.\n`;

function check() {
    let bad = 0;
    for (const n of SOURCES) {
        const ts = fs.readFileSync(path.join(DIR, n + '.ts'), 'utf8'), js = path.join(DIR, n + '.js');
        const want = header(n, sha1(ts)), got = fs.existsSync(js) ? fs.readFileSync(js, 'utf8').split(/\r?\n/)[0] + '\n' : '';
        if (got !== want) { console.error(`[água] src/water/${n}.js está desatualizado: rode npm run build:water`); bad++; }
    }
    if (!bad) console.log(`[água] ${SOURCES.length} arquivos .js em dia com os .ts`);
    return bad ? 1 : 0;
}

function build() {
    const tsc = path.join(__dirname, 'node_modules', 'typescript', 'bin', 'tsc');
    if (!fs.existsSync(tsc)) { console.error('[água] falta o TypeScript: rode npm run water:install'); return 1; }
    try { execFileSync(process.execPath, [tsc, '-p', path.join(DIR, 'tsconfig.json')], { stdio: 'inherit' }); }
    catch (e) { return 1; }
    for (const n of SOURCES) {
        const ts = fs.readFileSync(path.join(DIR, n + '.ts'), 'utf8'), js = path.join(DIR, n + '.js');
        fs.writeFileSync(js, header(n, sha1(ts)) + fs.readFileSync(js, 'utf8').replace(/^﻿/, ''));
    }
    console.log(`[água] ${SOURCES.length} arquivos compilados em src/water/`);
    return 0;
}

process.exit(process.argv.includes('--check') ? check() : build());
