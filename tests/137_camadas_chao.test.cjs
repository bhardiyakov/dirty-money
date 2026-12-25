// Texturas piscando: no mapa INTEIRO, duas superfícies do chão a até 2 cm uma da outra (ou na mesma altura) têm de ter ordem de
// profundidade (WorldBuilder.LAYER) — sem ordem, a placa escolhe uma a cada pixel e elas piscam com a câmera andando. E as peças finas
// das fachadas: a grade de ferro (barras de 2 cm) só existe de perto.
const http = require('http');
const { boot } = require('./lib.cjs');

// Roda na página, no fim do WorldBuilder.js: antes de o mundo virar malha, anota as duas superfícies de cima em cada m² e soma as rentes.
const HOOK = `;(() => {
    const flush = WorldBuilder.prototype._flush, X0 = Config.world.minX, Z0 = Config.world.minZ, NX = Config.world.maxX - X0, NZ = Config.world.maxZ - Z0;
    const GROUND = /^(road|asphalt|sett|sidewalk|open_|yard_|blend_|trim|broad|bsidewalk)/, matOf = { asphalt: 'asphalt_over', trim: 'solid', road_dirt: 'dirt_over', road_earth: 'earth_over', road_concrete: 'concrete_over' };
    WorldBuilder.prototype._flush = function () {
        const N = NX * NZ, y1 = new Float32Array(N).fill(-99), y2 = new Float32Array(N).fill(-99), k1 = new Uint8Array(N), k2 = new Uint8Array(N), names = [''];
        for (const full of Object.keys(this.batches)) {
            const key = full.split('@')[0].replace('$', '');
            if (!GROUND.test(key)) continue;
            const mat = matOf[key] || key.replace(/^(open|yard)_/, ''), b = this.batches[full];
            let k = names.indexOf(mat); if (k < 0) k = names.push(mat) - 1;
            const parts = b._seg ? b._seg.pos.map((p, i) => [p, b._seg.idx[i], b._seg.anc[i], b._seg.nor[i]]) : [];
            parts.push([b.pos, b.idx, b.anc, b.nor]);
            let base = 0;
            for (const [P, I, A, N3] of parts) {
                for (let t = 0; t < I.length; t += 3) {
                    const a = (I[t] - base) * 3, c = (I[t + 1] - base) * 3, d = (I[t + 2] - base) * 3, y = P[a + 1];
                    if (N3[a + 1] < 0) continue;                                   // (laje vista só de baixo: de cima a placa a descarta)
                    if (Math.abs(y - P[c + 1]) > 0.01 || Math.abs(y - P[d + 1]) > 0.01 || y > 1.2) continue;
                    const ax = P[a], az = P[a + 2], bx = P[c], bz = P[c + 2], cx = P[d], cz = P[d + 2], D = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
                    if (Math.abs(D) < 1e-6) continue;
                    const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - X0 - 0.37)), i1 = Math.min(NX - 1, Math.floor(Math.max(ax, bx, cx) - X0 - 0.37));
                    const j0 = Math.max(0, Math.ceil(Math.min(az, bz, cz) - Z0 - 0.41)), j1 = Math.min(NZ - 1, Math.floor(Math.max(az, bz, cz) - Z0 - 0.41)), an = A ? A[a / 3] : NaN;
                    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
                        const x = X0 + i + 0.37, z = Z0 + j + 0.41, u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / D, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / D;
                        if (u < 0 || v < 0 || u + v > 1) continue;
                        const h = an === an && an !== undefined ? y + an - Relief.at(x, z) : y, q = j * NX + i;
                        if (k === k1[q]) { if (h > y1[q]) y1[q] = h; } else if (h > y1[q]) { y2[q] = y1[q]; k2[q] = k1[q]; y1[q] = h; k1[q] = k; } else if (h > y2[q]) { y2[q] = h; k2[q] = k; }
                    }
                }
                base += P.length / 3;
            }
        }
        const pairs = {};
        let area = 0;
        for (let q = 0; q < N; q++) {
            if (!k1[q]) continue;
            area++;
            if (!k2[q] || y1[q] - y2[q] > 0.0205) continue;
            const id = names[k1[q]] + '>' + names[k2[q]] + (y1[q] - y2[q] < 0.002 ? '=' : ''), e = pairs[id] || (pairs[id] = { n: 0, at: [X0 + q % NX, Z0 + Math.floor(q / NX)] });
            e.n++;
        }
        window.CHAO = { area, pairs };
        return flush.apply(this, arguments);
    };
})();`;

// O servidor do teste, com o gancho no fim do WorldBuilder.js.
function hooked(url) {
    return new Promise((resolve) => {
        const srv = http.createServer((req, res) => {
            http.get(url + req.url, (up) => {
                const h = Object.assign({}, up.headers);
                if (!/WorldBuilder\.js/.test(req.url)) { res.writeHead(up.statusCode, h); up.pipe(res); return; }
                delete h['content-length'];
                res.writeHead(up.statusCode, h);
                up.on('end', () => res.end('\n' + HOOK));
                up.pipe(res, { end: false });
            });
        });
        srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` }));
    });
}

module.exports = {
    name: 'camadas_chao',
    async run(ctx, c) {
        const px = await hooked(ctx.url), own = { url: px.url, browser: ctx.browser };
        const { page, errors, close } = await boot(own, { query: 'gfx=low', width: 320, height: 180 });
        ctx.browser = own.browser;
        const r = await page.evaluate(() => {
            const M = game.gameEngine.world.mats, bad = [];
            const lay = (k) => { const m = M[k]; return m ? [m.zOffset || 0, m.zOffsetUnits || 0] : [0, 0]; };
            for (const [id, e] of Object.entries(CHAO.pairs)) {
                const same = id.endsWith('='), [a, b] = id.replace('=', '').split('>'), A = lay(a), B = lay(b), d = (A[0] - B[0]) || (A[1] - B[1]);
                if (same ? d === 0 : d >= 0) bad.push([id, e.n, e.at]);
            }
            let iron = [];                                                     // um prédio com guarda-corpo de ferro: as peças em cada faixa de detalhe
            for (const b of Walls3D._built.buckets) if (b.faces.some((F) => F.st.rail === 'iron' && F.st.balc > 0)) { iron = [0, 1, 2].map((band) => (Walls3D._gen(b, band).grid || { n: 0 }).n); if (iron[0]) break; }
            return { area: CHAO.area, pairs: Object.keys(CHAO.pairs).length, bad: bad.sort((x, y) => y[1] - x[1]), iron };
        });
        c.note(`${r.area} m² de chão, ${r.pairs} pares de superfícies rentes; sem ordem: ${JSON.stringify(r.bad.slice(0, 6))}; grade de ferro por faixa: ${r.iron}`);
        c.ok(r.area > 1e6 && r.pairs > 10, `o mapa inteiro foi medido (${r.area} m²)`);
        c.ok(r.bad.reduce((t, e) => t + e[1], 0) < 200, `superfícies do chão que brigam com a de baixo (até 200 m² no mapa todo): ${JSON.stringify(r.bad.slice(0, 8))}`);
        c.ok(r.iron.length === 3 && r.iron[0] > 0 && !r.iron[1] && !r.iron[2], `a grade de ferro das sacadas só de perto (${r.iron})`);
        c.noErrors(errors, 'camadas do chão');
        await close(); px.srv.close();
    },
};
