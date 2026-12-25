// MAR 3D (src/water/*.ts → .js): ondas de Gerstner no vértice (a malha que segue a câmera) e a MESMA conta na CPU para o empuxo
// por probes no Havok. Confere: o estado do laboratório e a validação (soma de steepness < 1), a inversão do deslocamento (3 iterações
// de ponto fixo), a paridade CPU × GPU (o GLSL gerado roda num WebGL à parte e é lido de volta — só no teste), o relógio único
// (o passo da física anda o tempo do shader e do empuxo), os barcos boiando no calado da massa e do volume reais, as caixas do
// laboratório (`?caixas=1`), a malha sempre ativa e sem espelho/render target, o laço do empuxo sem alocação e os .js gerados em dia
// com os .ts. `?mar=0`: o mar antigo.
const path = require('path'), fs = require('fs'), os = require('os'), { execFileSync } = require('child_process');
const { boot, gameWait, ROOT } = require('./lib.cjs');

// O laço do empuxo não aloca: 50 corpos (com o teste "há água?" e o arrasto completo/vertical) num mar com máscara, 4 milhões de
// probes no Node com o rastro do coletor de lixo; conta as coletas depois do aquecimento (o otimizador já rodou). O corpo é de mentira
// (o applyForce/getLinearVelocityToRef do Babylon + Havok alocam por dentro — fora do nosso alcance; ver docs/agua-3d.md).
function allocationCheck() {
    const src = ['seaState', 'waves', 'buoyancy'].map((n) => fs.readFileSync(path.join(ROOT, 'src/water', n + '.js'), 'utf8')).join('\n;\n');
    const script = `
        class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
        class Q { constructor() { this.x = 0.02; this.y = 0.3; this.z = -0.01; this.w = Math.sqrt(1 - 0.0905); } }
        globalThis.BABYLON = { Vector3: V3, Quaternion: { FromEulerVector: () => new Q() } };
        ${src}
        ;const SINK = { v: 0.5 };
        const M = new Uint8Array(64 * 64);
        for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) M[j * 64 + i] = Math.min(255, Math.max(0, (i - 8) * 20));    // (a orla e o mar aberto)
        SeaWaves.mask = { data: M, nx: 64, nz: 64, x0: -128, z0: -128, cell: 4 };
        for (let i = 0; i < 50; i++) {
            const node = { position: new V3(-90 + i * 4.1, -0.05, -100 + i * 3.7), rotationQuaternion: new Q() };
            const body = { transformNode: node, getMassProperties: () => ({ mass: 300 }),
                getLinearVelocityToRef(v) { v.x = 0.1; v.y = -0.2; v.z = 0.05; }, getAngularVelocityToRef(v) { v.x = 0.01; v.y = 0.2; v.z = -0.02; },
                applyForce(F, P) { SINK.v += F.y + P.x * 1e-9; } };
            Buoyancy.register({ body, shape: { filterCollideMask: -1 } }, { width: 1.5, height: 0.5, depth: 3.5 },
                { volume: 1.2, dragMode: i % 2 ? 'vertical' : 'full', isWater: (p) => p.x > -120 });
        }
        const tick = () => { SeaWaves.advance(1 / 60); Buoyancy.step(); };
        for (let s = 0; s < 4000; s++) tick();
        console.log('#mark');
        for (let s = 0; s < 20000; s++) tick();
        console.log('#end ' + (SINK.v > 1 ? 'ok' : 'zero'));`;
    const file = path.join(os.tmpdir(), `agua3d_alloc_${process.pid}.cjs`);
    fs.writeFileSync(file, script);
    try {
        const out = execFileSync(process.execPath, ['--trace-gc', file], { encoding: 'utf8', maxBuffer: 1 << 26 });
        const after = out.split('#mark')[1] || '';
        return { gcs: (after.match(/Scavenge|Mark-Compact|Mark-sweep|Minor/gi) || []).length, ran: /#end ok/.test(after) };
    } finally { fs.unlinkSync(file); }
}

module.exports = {
    name: 'agua3d',
    async run(ctx, c) {
        const okn = (cond, msg) => { c.ok(cond, msg); if (cond) c.note(msg); };      // (as medidas aparecem no relatório)
        // ---------------------------------------------------------------- fora do navegador
        let stale = '';
        try { execFileSync(process.execPath, [path.join(ROOT, 'tools/water_build/build.cjs'), '--check'], { encoding: 'utf8', stdio: 'pipe' }); }
        catch (e) { stale = String(e.stderr || e.message).trim(); }
        c.ok(!stale, `os .js de src/water em dia com os .ts (npm run build:water) ${stale}`);
        const tsIndent = fs.readdirSync(path.join(ROOT, 'src/water')).filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts')).map((f) => f.slice(0, -3)).every((n) => !/^\t/m.test(fs.readFileSync(path.join(ROOT, 'src/water', n + '.ts'), 'utf8')));
        c.ok(tsIndent, 'os .ts com indentação de 4 espaços');
        const al = allocationCheck();
        // (um número só posto em caixa por probe já são 64 MB = várias coletas; a versão que alocava dava ~560. 1 ou 2 coletas é o ruído
        // do próprio Node — o compilador em segundo plano — e não o laço)
        okn(al.ran && al.gcs <= 2, `o laço do empuxo não aloca: 4 M de probes, ${al.gcs} coleta(s) de lixo depois do aquecimento`);

        // ---------------------------------------------------------------- o jogo
        const a = await boot(ctx, { query: 'caixas=1' });
        const page = a.page;
        const s0 = await page.evaluate(() => {
            Tutorial.skip(); game.gps = null; game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 14; game.dayNight.apply();
            const S = SeaWaves, st = S.state, bad = S.validate({ ...st, waves: [{ directionDeg: 0, steepness: 0.6, wavelength: 10 }, { directionDeg: 90, steepness: 0.5, wavelength: 6 }] });
            return {
                on: Sea.on, version: st.version, n: S.waves.length, cpu: S.cpuCount, sum: S.sumSteepness, warn: S.warnings.length, bad,
                gpu: Array.from(S.gpuWaves), dirs: st.waves.map((w) => [Math.cos(w.directionDeg * Math.PI / 180), Math.sin(w.directionDeg * Math.PI / 180), w.steepness, w.wavelength]),
                mesh: !!WaterSystem.mesh, always: WaterSystem.mesh && WaterSystem.mesh.alwaysSelectAsActiveMesh, half: WaterSystem.half, verts: WaterSystem.mesh && WaterSystem.mesh.getTotalVertices(),
                mirror: !!Water.mirror, mirrors: game.scene.textures.filter((t) => t instanceof BABYLON.MirrorTexture).length + game.scene.customRenderTargets.filter((t) => t instanceof BABYLON.MirrorTexture).length,
                menuWater: GraphicsMenu.OPTS.some((o) => o.k === 'water'), floor: game.physics.staticBodies[0].shape.filterMembershipMask, FLOOR: Physics.FLOOR, BF: Buoyancy.FLOOR,
                obs: game.scene.onBeforePhysicsObservable.observers.length,
            };
        });
        c.ok(s0.on && s0.mesh && s0.version === 1, 'o mar 3D liga por padrão (a malha de Gerstner existe)');
        c.ok(s0.n === 4 && s0.cpu === 4 && Math.abs(s0.sum - 0.18) < 1e-9 && s0.warn === 0, `o estado do laboratório: 4 ondas, a física com ${s0.cpu}, soma de steepness ${s0.sum.toFixed(2)} < 1, sem avisos`);
        c.ok(s0.bad.some((w) => /soma de steepness/.test(w)), `a validação recusa soma de steepness ≥ 1 (${s0.bad.join('; ')})`);
        const gpuOk = s0.dirs.every((d) => { for (let i = 0; i < 4; i++) { const g = s0.gpu.slice(i * 4, i * 4 + 4); if (d.every((v, k) => Math.abs(v - g[k]) < 1e-6)) return true; } return false; });
        c.ok(gpuOk, 'uniform vec4 waves[4] = (cos θ, sin θ, steepness, wavelength) de cada onda do estado');
        c.ok(s0.always === true && s0.half === 1024 && s0.verts < 25000, `a malha em anéis: até ${s0.half} u, ${s0.verts} vértices, sempre ativa (alwaysSelectAsActiveMesh — o deslocamento sai da caixa)`);
        c.ok(!s0.mirror && s0.mirrors === 0 && s0.menuWater, 'sem MirrorTexture (no menu, a opção da água é a refração)');
        c.ok(s0.floor === s0.FLOOR && s0.BF === s0.FLOOR && s0.obs >= 1, `o chão da física no grupo FLOOR (${s0.floor}) e o empuxo no onBeforePhysicsObservable`);

        // ---- a inversão do deslocamento (CPU): o ponto da grade deslocado cai no ponto pedido, e a altura é a dele
        const inv = await page.evaluate(() => {
            const S = SeaWaves, out = { maxRes: 0, maxH: 0, n: 0 }, P = { x: 0, y: 0, z: 0 }, D = { x: 0, y: 0, z: 0 };
            S.time = 777.25;
            for (let i = 0; i < 200; i++) {
                const x = 200 + (i * 37.3) % 180, z = -900 + (i * 91.7) % 1800;
                if (S.maskAt(x, z) < 0.9) continue;
                out.n++;
                S.gridPoint(x, z, S.cpuCount, P); S.displacement(P.x, P.z, S.cpuCount, D);
                out.maxRes = Math.max(out.maxRes, Math.hypot(P.x + D.x - x, P.z + D.z - z));
                let px = x, pz = z;                                      // (a resposta "exata": 40 iterações)
                for (let k = 0; k < 40; k++) { S.displacement(px, pz, S.cpuCount, D); px = x - D.x; pz = z - D.z; }
                out.maxH = Math.max(out.maxH, Math.abs(S.heightAt(x, z) - S.displacement(px, pz, S.cpuCount, D).y));
            }
            return out;
        });
        okn(inv.n > 50 && inv.maxRes < 2e-3 && inv.maxH < 2e-3, `inversão com 3 iterações: o ponto volta a ${(inv.maxRes * 1000).toFixed(2)} mm, a altura a ${(inv.maxH * 1000).toFixed(2)} mm da exata (${inv.n} pontos)`);

        // ---- paridade CPU × GPU: o MESMO GLSL do jogo (vértice da malha e o plano antigo) num WebGL à parte, lido de volta
        const par = await page.evaluate(() => {
            const S = SeaWaves, M = S.mask, N = 64, pts = [];
            for (let i = 0; pts.length < N && i < 4000; i++) {
                const x = 150 + (i * 13.7) % 300, z = -950 + (i * 57.1) % 1900, m = S.maskAt(x, z);
                if ((pts.length % 4 === 0 && m > 0.3 && m < 0.8) || (pts.length % 4 !== 0 && m > 0.95) || (pts.length === 7 && m === 0)) pts.push([x, z]);
            }
            const cv = document.createElement('canvas'); cv.width = N; cv.height = 1;
            const gl = cv.getContext('webgl', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
            if (!gl) return { err: 'sem WebGL' };
            const tex = (data, w, h, fmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, fmt, gl.UNSIGNED_BYTE, data);
                for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
            const run = (mode, comp, time) => {
                const vs = `precision highp float;
                    attribute vec2 pt; attribute float idx; varying float vOut;
                    ${SeaShading.mask(M)}${SeaShading.waves(mode, true)}
                    void main(void) { vec3 D = seaDisp(pt, seaMask(pt)); vOut = D[${comp}]; gl_PointSize = 1.0; gl_Position = vec4((idx + 0.5) / ${N}.0 * 2.0 - 1.0, 0.0, 0.0, 1.0); }`;
                const fs = `precision highp float; varying float vOut;
                    void main(void) { float u = clamp(vOut * 0.5 + 0.5, 0.0, 1.0) * 65535.0; float hi = floor(u / 256.0); gl_FragColor = vec4(hi / 255.0, (u - hi * 256.0) / 255.0, 0.0, 1.0); }`;
                const sh = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
                const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
                if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
                gl.useProgram(pr);
                const buf = gl.createBuffer(), data = new Float32Array(N * 3);
                pts.forEach((p, i) => { data[i * 3] = p[0]; data[i * 3 + 1] = p[1]; data[i * 3 + 2] = i; });
                gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
                const lp = gl.getAttribLocation(pr, 'pt'), li = gl.getAttribLocation(pr, 'idx');
                gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 12, 0);
                gl.enableVertexAttribArray(li); gl.vertexAttribPointer(li, 1, gl.FLOAT, false, 12, 8);
                gl.activeTexture(gl.TEXTURE0); tex(M.data, M.nx, M.nz, gl.LUMINANCE); gl.uniform1i(gl.getUniformLocation(pr, 'seaMaskTex'), 0);
                if (mode === 'uniform') { gl.uniform4fv(gl.getUniformLocation(pr, 'waves'), S.gpuWaves); gl.uniform1f(gl.getUniformLocation(pr, 'time'), time); }
                else { gl.activeTexture(gl.TEXTURE1); tex(SeaClock.data, 8, 1, gl.RGBA); gl.uniform1i(gl.getUniformLocation(pr, 'seaClock'), 1); }
                gl.viewport(0, 0, N, 1); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.POINTS, 0, pts.length);
                const px = new Uint8Array(N * 4); gl.readPixels(0, 0, N, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
                return pts.map((p, i) => ((px[i * 4] * 256 + px[i * 4 + 1]) / 65535 - 0.5) * 2);
            };
            const out = { n: pts.length, uni: 0, baked: 0, maxA: 0 };
            const D = { x: 0, y: 0, z: 0 }, T = 1234.567;
            for (let comp = 0; comp < 3; comp++) {
                S.time = T;
                const g = run('uniform', comp, T);
                pts.forEach((p, i) => { S.displacement(p[0], p[1], 4, D); const v = comp === 0 ? D.x : comp === 1 ? D.y : D.z; out.uni = Math.max(out.uni, Math.abs(v - g[i])); out.maxA = Math.max(out.maxA, Math.abs(v)); });
                S.time = T + 0.371; Sea._writeClock();                       // (o plano antigo: as fases pela textura do relógio)
                const b = run('baked', comp, 0);
                pts.forEach((p, i) => { S.displacement(p[0], p[1], 4, D); const v = comp === 0 ? D.x : comp === 1 ? D.y : D.z; out.baked = Math.max(out.baked, Math.abs(v - b[i])); });
            }
            return out;
        });
        c.ok(!par.err && par.n >= 48 && par.maxA > 0.1, `paridade: ${par.n} pontos (máscara cheia, na rampa da beira e em terra), deslocamento de até ${(par.maxA * 100).toFixed(0)} cm ${par.err || ''}`);
        okn(par.uni < 2e-3, `GPU (malha, uniformes) = CPU: diferença máxima ${(par.uni * 1000).toFixed(2)} mm`);
        okn(par.baked < 2e-3, `GPU (plano antigo, fases do relógio) = CPU: diferença máxima ${(par.baked * 1000).toFixed(2)} mm`);

        // ---- o relógio único: anda no passo da física (o shader e o empuxo leem o mesmo)
        const k0 = await page.evaluate(() => ({ t: SeaWaves.time, s: Buoyancy.steps }));
        await gameWait(page, 1.5);
        const k1 = await page.evaluate(() => {
            Sea._frame();
            const ph = [0, 1, 2, 3].map((i) => { const D = SeaClock.data, v = (D[i * 4] * 256 + D[i * 4 + 1]) / 65536, p = SeaWaves.phase(i); return Math.min(Math.abs(v - p), 1 - Math.abs(v - p)); });
            return { t: SeaWaves.time, s: Buoyancy.steps, shader: WaterSystem.mat._floats.time, ph: Math.max(...ph), dt: game.physics.plugin.getTimeStep() };
        });
        const steps = k1.s - k0.s;
        okn(steps > 20 && Math.abs((k1.t - k0.t) - steps * k1.dt) < 1e-6, `o relógio do mar anda no passo da física: ${steps} passos = ${(k1.t - k0.t).toFixed(3)} s`);
        c.ok(k1.shader === k1.t && k1.ph < 2 / 65536, 'o shader da malha e o relógio do plano antigo recebem o mesmo tempo do empuxo');

        // ---- as caixas do laboratório e os barcos, em mar parado: cada um no calado da sua massa e do seu volume
        const crates = await page.evaluate(() => {
            const s = JSON.parse(JSON.stringify(SeaWaves.state));
            for (const w of s.waves) w.steepness = 0;
            window.__sea0 = SeaWaves.state;
            Sea.setState(s);
            const c0 = Sea.crateList[0].mesh.position;
            game.player.teleport(new BABYLON.Vector3(c0.x - 3, 0, c0.z - 3)); game.camera.snapTo(game.player.position);
            return { n: Sea.crateList.length };
        });
        await gameWait(page, 8);                                         // (ζ = 0,0485 e período de 0,63 s: o balanço da troca leva ~6 s para sumir)
        for (let k = 0; k < 6 && await page.evaluate(() => Sea.crateList.some((c) => Math.abs(c.mesh.position.y - Sea.restY(c.floater)) > 0.01)); k++) await gameWait(page, 4);      // (CI lento: mais tempo de jogo até assentar)
        const fl = await page.evaluate(() => {
            const P = SeaWaves.state.physics, out = { crates: [], boats: {} };
            // (caixa EMPILHADA — caiu em cima de outra e ficou lá: meia altura de caixa acima do calado, com outra logo embaixo — não é
            //  erro do empuxo; no CI lento a física às vezes junta duas ao cair)
            const L = Sea.crateList, H = P.crateSize * 0.5;
            out.stacked = 0;
            for (const c of L) {
                const e = c.mesh.position.y - Sea.restY(c.floater), p = c.mesh.position;
                const on = Math.abs(e - H) < 0.03 && L.some((o) => o !== c && Math.hypot(o.mesh.position.x - p.x, o.mesh.position.z - p.z) < P.crateSize * 1.5 && o.mesh.position.y < p.y - H * 0.6);      // (girada, apoia pela diagonal: até ~1,4 lado)
                if (on) { out.stacked++; continue; }
                out.crates.push(+e.toFixed(4));
                if (Math.abs(e) > 0.01) (out.off || (out.off = [])).push(`${c.mesh.name} e=${e.toFixed(2)} (${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)}) água=${Sea.isWater(p.x, p.z)} perto=${L.filter((o) => o !== c).map((o) => Math.hypot(o.mesh.position.x - p.x, o.mesh.position.z - p.z).toFixed(1) + '@' + o.mesh.position.y.toFixed(2)).join('/')}`);
            }
            out.crateRest = +Sea.restY(Sea.crateList[0].floater).toFixed(4);
            out.crateDrag = Sea.crateList[0].floater.drag;
            out.labDrag = P.dragPerProbe;
            for (const b of game.boats.boats) {
                const f = b._float;
                if (!f || out.boats[b.spec.id]) continue;
                out.boats[b.spec.id] = { draft: +Buoyancy.draft(f.mass, f.volume, f.height).toFixed(3), mass: f.mass, V: +f.volume.toFixed(2), zeta: +Buoyancy.damping(f.mass, f.volume, f.height, f.drag).toFixed(4), vertical: f.vertical };
            }
            out.zetaLab = +Buoyancy.damping(P.crateMass, P.crateSize * 0.5 * P.crateSize * P.crateSize, 0.5 * P.crateSize, P.dragPerProbe).toFixed(4);
            return out;
        });
        const crateErr = Math.max(...fl.crates.map(Math.abs));
        // ---- caixa DE CABEÇA PARA BAIXO: boia no mesmo calado (as probes vão para a face de baixo — Buoyancy.step)
        await page.evaluate(() => {
            const c = Sea.crateList[0], b = c.aggregate.body, m = c.mesh;
            b.disablePreStep = false;
            m.position.y = 0.8;
            m.rotationQuaternion = BABYLON.Quaternion.RotationAxis(BABYLON.Axis.X, Math.PI);
            b.setLinearVelocity(BABYLON.Vector3.Zero()); b.setAngularVelocity(BABYLON.Vector3.Zero());
            setTimeout(() => { b.disablePreStep = true; }, 300);
        });
        await gameWait(page, 8);
        for (let k = 0; k < 4 && await page.evaluate(() => { const c = Sea.crateList[0]; return Math.abs(c.mesh.position.y - Sea.restY(c.floater)) > 0.01; }); k++) await gameWait(page, 4);
        const virada = await page.evaluate(() => { const c = Sea.crateList[0], q = c.mesh.rotationQuaternion; return { e: c.mesh.position.y - Sea.restY(c.floater), up: 1 - 2 * (q.x * q.x + q.z * q.z) }; });
        c.ok(virada.up < -0.5 && Math.abs(virada.e) < 0.02, `caixa de cabeça para baixo boia no mesmo calado (erro ${(virada.e * 100).toFixed(1)} cm, eixo y ${virada.up.toFixed(2)})`);
        okn(crates.n === 8 && fl.crates.length >= 6 && crateErr < 0.01, `?caixas=1: 8 caixas de 100 kg (1 × 0,5 × 1 m) boiando no calado de 10 cm (erro ${(crateErr * 100).toFixed(2)} cm${fl.stacked ? `; ${fl.stacked} empilhada(s) em outra` : ''}${fl.off ? '; fora: ' + fl.off.join(' | ') : ''})`);
        c.ok(fl.crateDrag === fl.labDrag, `as caixas usam o dragPerProbe do laboratório (${fl.crateDrag})`);
        const kinds = Object.keys(fl.boats);
        c.ok(['jetski', 'lancha', 'barco'].every((k) => kinds.includes(k)), `jet ski, lancha e barco boiam (${kinds.join(', ')})`);
        okn(kinds.every((k) => Math.abs(fl.boats[k].zeta - fl.zetaLab) < 1e-3 && fl.boats[k].vertical), `todos com o amortecimento das caixas (ζ = ${fl.zetaLab}) e arrasto só vertical: ${JSON.stringify(fl.boats)}`);
        // perto da câmera, acordados: no calado de equilíbrio
        await page.evaluate(() => {
            const b = game.boats.boats.find((q) => q.spec.id === 'lancha' && q.mode === 'parked' && SeaWaves.maskAt(q.position.x, q.position.z) > 0.9) || game.boats.boats.find((q) => q.spec.id === 'lancha');
            window.__lb = b; game.player.teleport(new BABYLON.Vector3(b.position.x - 8, 0, b.position.z - 8)); game.camera.snapTo(game.player.position);
        });
        await gameWait(page, 4);
        const lb = await page.evaluate(() => {
            const b = __lb, f = b._float, w = new BABYLON.Vector3(); b.phys.getAngularVelocityToRef(w);
            return { dy: b.position.y - Sea.restY(f), active: f.active, inW: f.inWater, w: Math.hypot(w.x, w.z), sub: f.submerged, vis: b.visual && b.visual.body ? b.visual.body.waveOn : null };
        });
        okn(lb.active && lb.inW && Math.abs(lb.dy) < 0.02 && lb.w < 0.05, `a lancha parada boia no calado (erro ${(lb.dy * 100).toFixed(1)} cm, giro ${lb.w.toFixed(3)} rad/s)`);
        // com ondas: sobe e desce com a água que as 4 probes veem (a média sob elas: num casco de 8 m as ondas curtas se anulam)
        await page.evaluate(() => { Sea.setState(window.__sea0); window.__wv = []; });
        await gameWait(page, 3);
        for (let i = 0; i < 16; i++) {
            await gameWait(page, 0.25);
            await page.evaluate(() => {
                const f = __lb._float, c = f.node.position, q = f.node.rotationQuaternion, M = new BABYLON.Matrix(), r = new BABYLON.Vector3(), Pr = f.probes;
                q.toRotationMatrix(M);
                let h = 0;
                for (let k = 0; k < 12; k += 3) { BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(Pr[k], Pr[k + 1], Pr[k + 2], M, r); h += SeaWaves.heightAt(c.x + r.x, c.z + r.z) / 4; }
                __wv.push([c.y - Sea.restY(f), h, SeaWaves.heightAt(c.x, c.z)]);
            });
        }
        const wv = await page.evaluate(() => __wv);
        const span = (v) => Math.max(...v) - Math.min(...v), ys = wv.map((r) => r[0]), hs = wv.map((r) => r[1]);
        const corr = (a, b) => { const n = a.length, ma = a.reduce((x, y) => x + y) / n, mb = b.reduce((x, y) => x + y) / n; let ab = 0, aa = 0, bb = 0;
            for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; } return ab / Math.sqrt(aa * bb); };
        const rho = corr(ys, hs), dev = Math.max(...ys.map((y, i) => Math.abs(y - hs[i])));
        okn(span(hs) > 0.1 && span(ys) > 0.1 && rho > 0.95 && dev < 0.04, `com ondas a lancha sobe e desce com a água sob as probes (água ${(span(hs) * 100).toFixed(0)} cm, casco ${(span(ys) * 100).toFixed(0)} cm, correlação ${rho.toFixed(3)}, desvio ≤ ${(dev * 100).toFixed(1)} cm)`);
        const near = await page.evaluate(() => ({ cx: WaterSystem.cx, cz: WaterSystem.cz, fx: game.camera.focus.x, fz: game.camera.focus.z, cell: WaterSystem.STEP, vis: WaterSystem.visible }));
        c.ok(near.vis && near.cx === Math.round(near.fx / near.cell) * near.cell && near.cz === Math.round(near.fz / near.cell) * near.cell, 'a malha segue o centro da tela com passo de 4 u');
        // The sand the water's materials draw (the strip under the seam and the bed) takes the direct sun the terrain beside it has from SurfaceLook
        // (without it the beach went darker in one step where the terrain ends)
        const lit = await page.evaluate(() => {
            const has = (test, define) => { const m = game.gameEngine.scene.meshes.find((q) => q.subMeshes && q.subMeshes[0] && q.subMeshes[0].materialDefines && test(q)); return m ? !!m.subMeshes[0].materialDefines[define] : null; };
            return { on: SurfaceLook.on, land: has((q) => q.material && q.material.name === 'terrain', 'SURFLOOK'), plane: has((q) => q.name === 'water', 'SAND_KEY'), bed: has((q) => q.name === 'waterBed', 'SAND_KEY') };
        });
        c.ok(lit.land === lit.on && lit.plane === lit.on && lit.bed === lit.on, `a areia da faixa e do fundo do mar com a mesma luz direta do terreno (${JSON.stringify(lit)})`);
        // longe do mar (no meio da cidade) a malha não desenha
        const city = await page.evaluate(() => {
            const W = Config.world;
            for (let x = W.minX + 200; x < W.maxX - 200; x += 40) for (let z = W.minZ + 200; z < W.maxZ - 200; z += 40) {
                if (!WorldMap.isLand(x, z) || WaterSystem.waterNear(x, z, WaterSystem.SIGHT + 16, 12)) continue;
                game.player.teleport(new BABYLON.Vector3(x, 0, z)); game.camera.snapTo(game.player.position);
                return true;
            }
            return false;
        });
        await gameWait(page, 1);
        const off = await page.evaluate(() => ({ vis: WaterSystem.visible, active: Sea.active, rt: WaterSystem.rtOn }));
        c.ok(city && !off.vis && !off.active && !off.rt, 'sem água por perto, nem a malha nem a cena submersa desenham');
        c.noErrors(a.errors, 'mar 3D');
        await a.close();

        // ---------------------------------------------------------------- ?mar=0
        const b = await boot(ctx, { query: 'mar=0' });
        const o = await b.page.evaluate(() => ({ on: Sea.on, mesh: !!WaterSystem.mesh, floaters: Buoyancy.floaters.length, mirror: !!Water.mirror }));
        c.ok(!o.on && !o.mesh && o.floaters === 0 && o.mirror, '?mar=0: o mar antigo (sem malha, sem empuxo, com o espelho)');
        c.noErrors(b.errors, 'mar antigo');
        await b.close();
    },
};
