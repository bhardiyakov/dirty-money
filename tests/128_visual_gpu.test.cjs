// CAMADA GRÁFICA (src/gfx/*.ts): o brilho do sol e do céu nas superfícies (SurfaceLook), a curva de filme (FilmPost) e as duas APIs
// (GfxBackend): WebGL2, o padrão, e WebGPU (`?gpu=webgpu`), que tem de desenhar o mesmo jogo sem nenhum erro de validação e cair para o
// WebGL2 quando não há adaptador.
const { boot } = require('./lib.cjs');
const { chromium } = require('playwright');

const WEBGPU = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=vulkan', '--ignore-gpu-blocklist'];

// Meio-dia limpo no Centro, a câmera parada de frente para o sol.
const street = (page) => page.evaluate(async () => {
    Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12;
    if (game.autoQuality) game.autoQuality.off = true;
    Weather.cur.set('clear', true, true); Weather.cur.override = 1e9;
    const rp = RoadNet.nearestRoadPoint(-30, -560), at = rp.point || rp;
    game.dayNight.hour = 16.5; game.dayNight.apply();
    game.player.teleport(new BABYLON.Vector3(at.x, 0, at.z));
    for (let i = 0; i < 20; i++) game._update(1 / 15);
    // (olho e alvo fixos em cada quadro: o balanço da câmera parada mudaria a comparação)
    const eye = new BABYLON.Vector3(at.x + 6, game.player.position.y + 3, at.z - 6), aim = new BABYLON.Vector3(at.x - 20, eye.y - 1.5, at.z + 14);
    game.scene.onBeforeRenderObservable.add(() => { const c = game.scene.activeCamera; c.position.copyFrom(eye); c.setTarget(aim); });
    // (o mesmo estado nas duas APIs: com o mapa de longe por montar o horizonte é curto e a névoa fecha; as árvores trocam de LOD em fatias)
    const until = performance.now() + 60000;
    while (!Horizon.proxyReady && performance.now() < until) await new Promise((r) => setTimeout(r, 200));
    await new Promise((r) => setTimeout(r, 3000));
    for (let i = 0; i < 12; i++) { Trees3D._lodTick(game.scene); await new Promise((r) => setTimeout(r, 100)); }
    await new Promise((r) => setTimeout(r, 1500));
    return `horizonte ${Math.round(game.scene.fogEnd)} m, mapa de longe ${Horizon.proxyReady}`;
});

// Média e desvio da imagem na tela (print do navegador: vale para as duas APIs).
const picture = async (page, name) => {
    const png = (await page.screenshot({ timeout: 90000, path: process.env.VISUAL_DIR ? `${process.env.VISUAL_DIR}/${name}.png` : undefined })).toString('base64');
    return page.evaluate(async (b64) => {
        const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
        // (células de 20 px: a respiração do personagem e uma folha não contam como diferença)
        const c = document.createElement('canvas'), W = c.width = 32, H = c.height = 18, x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, W, H);
        const d = x.getImageData(0, 0, W, H).data, L = [];
        for (let i = 0; i < d.length; i += 4) L.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
        const m = L.reduce((a, v) => a + v, 0) / L.length;
        return { mean: m, dev: Math.sqrt(L.reduce((a, v) => a + (v - m) ** 2, 0) / L.length), cells: L };
    }, png);
};

async function webgl(ctx, c) {
    const { page, errors, close } = await boot(ctx, { query: 'gfx=medium&gpu=webgpu', width: 640, height: 360 });      // (este Chromium não tem adaptador: cai)
    page.setDefaultTimeout(0);
    const api = await page.evaluate(() => ({ api: GfxBackend.api, why: GfxBackend.reason, gl: !!game.gameEngine.engine._gl }));
    c.ok(api.api === 'webgl2' && api.why && api.gl, `sem adaptador, o jogo abre em WebGL2 (${api.why})`);
    c.note('WebGL2: ' + await street(page));
    const s = await page.evaluate(() => {
        const std = game.scene.materials.filter((m) => m.getClassName() === 'StandardMaterial');
        const without = std.filter((m) => !m.pluginManager || !m.pluginManager.getPlugin('SurfaceLook')).length;
        const F = SurfaceLook.frame, on = [], W = (n) => SurfaceLook.family(n);
        for (const n of ['asphalt', 'blend_asphalt', 'terrain', 'blend_earth', 'earth']) on.push([n, W(n).gloss]);
        return { n: std.length, without, sun: F.sunColor.x, sky: F.sunColor.w, wet: F.zenith.w, on, night: FilmPost.exposure(1), day: FilmPost.exposure(0) };
    });
    c.ok(s.without === 0, `todo material padrão tem o mesmo bloco de uniforms (${s.n} materiais)`);
    c.ok(s.sun > 0.2 && s.sky > 0 && s.wet === 0, `sol ${s.sun.toFixed(2)} e céu ${s.sky.toFixed(2)} no brilho, chão seco`);
    c.ok(s.on[0][1] === s.on[1][1] && s.on[2][1] === s.on[3][1], 'a faixa de divisa brilha como o piso dela (sem emenda)');
    c.ok(s.day > s.night && s.night === 1, `exposição: ${s.day} de dia, ${s.night} de noite`);
    const pic = await picture(page, 'webgl2');
    const rain = await page.evaluate(() => { Weather.cur.set('storm', true, true); SurfaceLook.update(game); return SurfaceLook.frame.zenith.w; });
    c.ok(rain > 0.9, `na tempestade o chão fica molhado (${rain.toFixed(2)})`);
    const inside = await page.evaluate(() => { const a = Interiors.active; Interiors.active = { shop: {} }; SurfaceLook.update(game); const f = SurfaceLook.frame.sunColor, r = [f.x, f.w]; Interiors.active = a; return r; });
    c.ok(inside[0] === 0 && inside[1] === 0, 'dentro dos interiores não entra sol nem céu');
    c.ok(errors.length === 0, `sem erro no WebGL2 ${errors.slice(0, 2)}`);
    await close();
    return pic;
}

async function webgpu(ctx, c) {
    const browser = await chromium.launch({ args: WEBGPU });
    const open = browser.newContext.bind(browser);
    browser.newContext = async (o) => {                                        // (antes da página: conta os erros de validação da placa)
        const b = await open(o);
        await b.addInitScript(() => {
            window.__gpuErrors = {};
            if (!window.GPUAdapter) return;
            const ask = GPUAdapter.prototype.requestDevice;
            GPUAdapter.prototype.requestDevice = async function (d) {
                const dev = await ask.call(this, d);
                dev.addEventListener('uncapturederror', (e) => { const k = e.error.message.slice(0, 160); window.__gpuErrors[k] = (window.__gpuErrors[k] || 0) + 1; });
                return dev;
            };
        });
        return b;
    };
    const { page, errors } = await boot({ url: ctx.url, browser }, { query: 'gfx=medium&gpu=webgpu', width: 640, height: 360 });
    page.setDefaultTimeout(0);
    c.note('WebGPU: ' + await street(page));
    const s = await page.evaluate(() => ({ api: GfxBackend.api, gpu: !!game.gameEngine.engine.isWebGPU, bad: window.__gpuErrors }));
    c.ok(s.api === 'webgpu' && s.gpu, 'com adaptador, o jogo inteiro roda em WebGPU');
    const bad = Object.keys(s.bad).filter((k) => !/Destroyed texture/.test(k));      // (um quadro na troca de tamanho do alvo)
    c.ok(bad.length === 0, `nenhum shader nem desenho recusado pela placa ${bad.slice(0, 2)}`);
    const pic = await picture(page, 'webgpu');
    c.ok(errors.length === 0, `sem erro no WebGPU ${errors.slice(0, 2)}`);
    await browser.close();
    return pic;
}

module.exports = {
    name: 'visual_gpu',
    async run(ctx, c) {
        const [a, b] = await Promise.all([webgl(ctx, c), webgpu(ctx, c)]);
        const diff = a.cells.reduce((s, v, i) => s + Math.abs(v - b.cells[i]), 0) / a.cells.length;
        c.note(`WebGL2: média ${a.mean.toFixed(1)}, contraste ${a.dev.toFixed(1)}; WebGPU: ${b.mean.toFixed(1)}, ${b.dev.toFixed(1)}; diferença média ${diff.toFixed(1)}`);
        c.ok(b.dev > 20 && b.mean > 30, 'a imagem do WebGPU não é uma tela lisa');
        c.ok(diff < 8, `as duas APIs desenham a mesma cena (diferença média ${diff.toFixed(1)} de 255)`);
    },
};
