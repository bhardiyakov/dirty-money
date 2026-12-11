#!/usr/bin/env node
// ============================================================================
// tools/prop_glb/bake.cjs — prepara um OBJETO DE CENÁRIO em GLB (poste, semáforo… gerados no Tripo) para o jogo:
//   • JUNTA as peças numa malha só, com as transformações dos nós aplicadas (o Tripo entrega 6 a 16 peças, cada uma com o seu
//     material e a sua textura: seriam 6 a 16 desenhos por cópia);
//   • ATLAS: as texturas das peças vão para uma folha só (JPEG), cada uma numa célula com margem, e os UVs são remapeados → um
//     material, um desenho por pedaço da cidade (com as cópias por instância);
//   • NORMALIZA: base no chão (y = 0), centro da coluna em x = z = 0, altura em metros (--height), e gira em Y (--yaw graus) para o
//     braço apontar para +X (a convenção do jogo: StreetFurniture.lamp);
//   • a SAÍDA é um GLB enxuto (posição, normal, UV, índices, uma imagem) + um .json com a caixa e as peças (para achar a luminária e
//     as lentes do semáforo — a iluminação sai daí).
//
//   node tools/prop_glb/bake.cjs <entrada.glb> <saída.glb> --height 6.0 [--yaw 90] [--cell 256] [--spec spec.json] [--preview prévia.png]
//
// --spec (opcional): { "drop": [peças a jogar fora], "backBlack": [peças com as costas pintadas de preto], "box": { troca uma peça por uma caixa — ver main }, "unlit": [peças com lâmpada pintada acesa: apagada], "scale": { "peça": [sx, sz] }, "groups": { "nome": { "parts": [peças], "rot": graus, "recenter": true } } } — a
// saída ganha UMA MALHA POR GRUPO (o mesmo atlas e material), cada uma girada em Y (rot, depois da normalização) e, com recenter, com o
// meio dela em x = z = 0. Serve para montar o objeto no jogo por partes (o semáforo: poste, braço, caixa e caixinha do pedestre, cada
// uma posta e virada pelo cruzamento). Peça fora de todos os grupos vai para o grupo "resto".
//
// As texturas são decodificadas e desenhadas pelo Chromium (Playwright, já instalado na máquina dos testes).
// ============================================================================
'use strict';
const fs = require('fs'), path = require('path');

function readGLB(file) {
    const b = fs.readFileSync(file);
    if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(file + ': não é GLB');
    const jl = b.readUInt32LE(12), J = JSON.parse(b.slice(20, 20 + jl).toString('utf8')), bin = b.slice(20 + jl + 8);
    const T = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
    const W = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
    const acc = (i) => {
        const a = J.accessors[i], v = J.bufferViews[a.bufferView], C = T[a.componentType], n = a.count * W[a.type];
        const o = (v.byteOffset || 0) + (a.byteOffset || 0);
        return new C(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + n * C.BYTES_PER_ELEMENT));
    };
    const view = (i) => { const v = J.bufferViews[i]; return bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); };
    return { J, acc, view };
}

// matriz 4×4 (coluna maior, como o glTF)
const M = {
    id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; },
    trs(n) {
        if (n.matrix) return n.matrix.slice();
        const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
        return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
            2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
            2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, t[0], t[1], t[2], 1];
    },
    pt(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; },
    dir(m, p) { const v = [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]], l = Math.hypot(...v) || 1; return v.map((x) => x / l); },
};

function merge(G) {
    const { J, acc } = G, parts = [];
    const walk = (ni, parent) => {
        const n = J.nodes[ni], m = M.mul(parent, M.trs(n));
        if (n.mesh !== undefined) for (const p of J.meshes[n.mesh].primitives) {
            const P = acc(p.attributes.POSITION), N = p.attributes.NORMAL !== undefined ? acc(p.attributes.NORMAL) : null, U = p.attributes.TEXCOORD_0 !== undefined ? acc(p.attributes.TEXCOORD_0) : null;
            const I = p.indices !== undefined ? acc(p.indices) : Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
            const mat = J.materials[p.material] || {}, pbr = mat.pbrMetallicRoughness || {}, tex = pbr.baseColorTexture ? J.textures[pbr.baseColorTexture.index].source : -1;
            const pos = [], nrm = [];
            for (let i = 0; i < P.length; i += 3) pos.push(...M.pt(m, [P[i], P[i + 1], P[i + 2]]));
            for (let i = 0; N && i < N.length; i += 3) nrm.push(...M.dir(m, [N[i], N[i + 1], N[i + 2]]));
            parts.push({ name: n.name, pos, nrm, uv: U ? Array.from(U) : null, idx: Array.from(I), img: tex, color: pbr.baseColorFactor || [1, 1, 1, 1] });
        }
        for (const c of n.children || []) walk(c, m);
    };
    const roots = J.scenes ? J.scenes[J.scene || 0].nodes : J.nodes.map((_, i) => i).filter((i) => !J.nodes.some((n) => (n.children || []).includes(i)));
    for (const r of roots) walk(r, M.id());
    return parts;
}

async function main() {
    const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
    const [inp, out] = a;
    if (!inp || !out) { console.log('uso: bake.cjs <entrada.glb> <saída.glb> --height 6 [--yaw 0] [--cell 256] [--preview p.png]'); process.exit(1); }
    const G = readGLB(inp), spec = opt('spec', null) ? JSON.parse(fs.readFileSync(opt('spec'), 'utf8')) : null;
    const parts = merge(G).filter((p) => !(spec && (spec.drop || []).includes(p.name)));
    const H = +opt('height', 0), yaw = +opt('yaw', 0) * Math.PI / 180, CELL = +opt('cell', 256);
    // caixa → normaliza (base no chão, coluna no centro, altura H, giro em Y)
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const p of parts) for (let i = 0; i < p.pos.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p.pos[i + c]); mx[c] = Math.max(mx[c], p.pos[i + c]); }
    // centro da coluna: o meio da caixa dos vértices do quinto de baixo (a base), não o da caixa toda (o braço puxaria)
    let bx = 0, bz = 0, bn = 0; const yb = mn[1] + (mx[1] - mn[1]) * 0.2;
    for (const p of parts) for (let i = 0; i < p.pos.length; i += 3) if (p.pos[i + 1] < yb) { bx += p.pos[i]; bz += p.pos[i + 2]; bn++; }
    bx /= bn || 1; bz /= bn || 1;
    const s = H > 0 ? H / (mx[1] - mn[1]) : 1, cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (const p of parts) {
        for (let i = 0; i < p.pos.length; i += 3) { const x = (p.pos[i] - bx) * s, y = (p.pos[i + 1] - mn[1]) * s, z = (p.pos[i + 2] - bz) * s; p.pos[i] = x * cy + z * sy; p.pos[i + 1] = y; p.pos[i + 2] = -x * sy + z * cy; }
        for (let i = 0; i < p.nrm.length; i += 3) { const x = p.nrm[i], z = p.nrm[i + 2]; p.nrm[i] = x * cy + z * sy; p.nrm[i + 2] = -x * sy + z * cy; }
    }
    // escala de peça em X/Z em volta do meio dela (spec.scale: { "peça": [sx, sz] } — a laje da base grande demais, p. ex.)
    for (const p of parts) {
        const k = spec && spec.scale && spec.scale[p.name]; if (!k) continue;
        let a = [1e9, 1e9], b = [-1e9, -1e9];
        for (let i = 0; i < p.pos.length; i += 3) { a[0] = Math.min(a[0], p.pos[i]); b[0] = Math.max(b[0], p.pos[i]); a[1] = Math.min(a[1], p.pos[i + 2]); b[1] = Math.max(b[1], p.pos[i + 2]); }
        const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2;
        for (let i = 0; i < p.pos.length; i += 3) { p.pos[i] = cx + (p.pos[i] - cx) * k[0]; p.pos[i + 2] = cz + (p.pos[i + 2] - cz) * k[1]; }
    }
    // grupos (spec): cada peça ganha o seu; giro e recentragem por grupo
    const groupOf = (p) => { if (!spec) return 'prop'; for (const [g, d] of Object.entries(spec.groups || {})) if (d.parts.includes(p.name)) return g; return 'resto'; };
    for (const p of parts) p.group = groupOf(p);
    for (const [g, d] of Object.entries((spec && spec.groups) || {})) {
        const P = parts.filter((p) => p.group === g);
        if (d.recenter) {
            let a = [1e9, 1e9], b = [-1e9, -1e9];
            for (const p of P) for (let i = 0; i < p.pos.length; i += 3) { a[0] = Math.min(a[0], p.pos[i]); b[0] = Math.max(b[0], p.pos[i]); a[1] = Math.min(a[1], p.pos[i + 2]); b[1] = Math.max(b[1], p.pos[i + 2]); }
            const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2;
            for (const p of P) for (let i = 0; i < p.pos.length; i += 3) { p.pos[i] -= cx; p.pos[i + 2] -= cz; }
        }
        if (d.rot) {
            const r = d.rot * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
            for (const p of P) {
                for (let i = 0; i < p.pos.length; i += 3) { const x = p.pos[i], z = p.pos[i + 2]; p.pos[i] = x * c + z * sn; p.pos[i + 2] = -x * sn + z * c; }
                for (let i = 0; i < p.nrm.length; i += 3) { const x = p.nrm[i], z = p.nrm[i + 2]; p.nrm[i] = x * c + z * sn; p.nrm[i + 2] = -x * sn + z * c; }
            }
        }
    }
    // spec.backBlack: as faces de TRÁS (normal para −Z do glTF; a frente é +Z) dessas peças viram preto liso (célula 'K' do atlas)
    for (const name of (spec && spec.backBlack) || []) {
        const p = parts.find((q) => q.name === name); if (!p) continue;
        const back = { ...p, name: p.name + '_costas', img: 'K', pos: [], nrm: [], uv: null, idx: [] }, keep = [];
        for (let t = 0; t < p.idx.length; t += 3) {
            const ii = p.idx.slice(t, t + 3), nz = ii.reduce((a, i) => a + (p.nrm[i * 3 + 2] || 0), 0) / 3;
            if (nz < -0.5) for (const i of ii) { back.idx.push(back.pos.length / 3); back.pos.push(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]); back.nrm.push(p.nrm[i * 3], p.nrm[i * 3 + 1], p.nrm[i * 3 + 2]); }
            else keep.push(...ii);
        }
        p.idx = keep; if (back.idx.length) parts.push(back);
    }
    // spec.box: troca uma peça por uma CAIXA de verdade (a caixa das lentes do semáforo do Tripo é uma placa fina com a mesma textura
    // dos dois lados: de trás se viam as lentes). A frente (+Z) ganha as lentes desenhadas (célula 'F'); as outras 5 faces, preto ('K').
    // { "replace": peça, "w": largura, "z0": trás, "z1": frente, "lenses": [alturas], "r": raio da lente }
    let boxFace = null;
    if (spec && spec.box) {
        const B = spec.box, k = parts.findIndex((q) => q.name === B.replace);
        if (k >= 0) {
            const old = parts[k]; let y0 = 1e9, y1 = -1e9;
            for (let i = 1; i < old.pos.length; i += 3) { y0 = Math.min(y0, old.pos[i]); y1 = Math.max(y1, old.pos[i]); }
            if (B.y0 !== undefined) y0 = B.y0;                                      // (a altura da caixa: justa nas lentes, sem sobra preta)
            if (B.y1 !== undefined) y1 = B.y1;
            parts.splice(k, 1);
            const w = B.w / 2, z0 = B.z0, z1 = B.z1, F = { name: B.replace + '_frente', group: old.group, img: 'F', pos: [], nrm: [], uv: [], idx: [] }, K = { name: B.replace + '_caixa', group: old.group, img: 'K', pos: [], nrm: [], uv: null, idx: [] };
            const quad = (P, c, n, uv) => { const b = P.pos.length / 3; for (const v of c) P.pos.push(...v); for (let i = 0; i < 4; i++) P.nrm.push(...n); if (uv) P.uv.push(...uv); P.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
            quad(F, [[-w, y0, z1], [w, y0, z1], [w, y1, z1], [-w, y1, z1]], [0, 0, 1], [0, 1, 1, 1, 1, 0, 0, 0]);
            quad(K, [[w, y0, z0], [-w, y0, z0], [-w, y1, z0], [w, y1, z0]], [0, 0, -1]);
            quad(K, [[w, y0, z1], [w, y0, z0], [w, y1, z0], [w, y1, z1]], [1, 0, 0]);
            quad(K, [[-w, y0, z0], [-w, y0, z1], [-w, y1, z1], [-w, y1, z0]], [-1, 0, 0]);
            quad(K, [[-w, y1, z1], [w, y1, z1], [w, y1, z0], [-w, y1, z0]], [0, 1, 0]);
            quad(K, [[-w, y0, z0], [w, y0, z0], [w, y0, z1], [-w, y0, z1]], [0, -1, 0]);
            // (o glTF gira no sentido anti-horário visto de fora: as faces acima estão nessa ordem)
            // PALAS (B.visor = comprimento): meia casca de cilindro em cima de cada lente, saindo da frente — a lente fica funda, em 3D
            if (B.visor) for (const ly of B.lenses || []) {
                const rv = B.r + 0.035, S = 5, base = K.pos.length / 3;
                for (let i = 0; i <= S; i++) {
                    const a = Math.PI * i / S, x = Math.cos(a) * rv, y = ly + Math.sin(a) * rv;
                    K.pos.push(x, y, z1, x, y, z1 + B.visor); K.nrm.push(Math.cos(a), Math.sin(a), 0, Math.cos(a), Math.sin(a), 0);
                }
                for (let i = 0; i < S; i++) { const q = base + i * 2; K.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
            }
            parts.push(F, K);
            boxFace = { lenses: (B.lenses || []).map((y) => (y1 - y) / (y1 - y0)), r: B.r / (y1 - y0), aspect: B.w / (y1 - y0) };
        }
    }
    // atlas: uma célula por imagem usada (grade quase quadrada), margem de 8 px (os mipmaps não puxam a vizinha)
    const imgs = [...new Set(parts.map((p) => p.img).filter((i) => i === 'F' || i === 'K' || i >= 0))], n = imgs.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), PAD = 8;
    const W = cols * CELL, Hh = rows * CELL, cellOf = new Map(imgs.map((im, k) => [im, { x: (k % cols) * CELL, y: Math.floor(k / cols) * CELL }]));
    const srcs = imgs.map((im) => { if (typeof im === 'string') return im; const I = G.J.images[im]; return 'data:' + (I.mimeType || 'image/jpeg') + ';base64,' + G.view(I.bufferView).toString('base64'); });
    const { chromium } = require('playwright');
    const br = await chromium.launch(), pg = await br.newPage();
    // spec.unlit: peças cujas LÂMPADAS PINTADAS acesas na textura são apagadas (pixel saturado e claro → escuro): quem acende é o jogo
    const unlitImg = new Set(parts.filter((p) => spec && (spec.unlit || []).includes(p.name)).map((p) => p.img));
    const jpeg = await pg.evaluate(async ({ srcs, cells, W, H, CELL, PAD, unlit, face }) => {
        const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
        for (let k = 0; k < srcs.length; k++) {
            const { x: cx, y: cy } = cells[k], inner = CELL - PAD * 2;
            if (srcs[k] === 'K') { x.fillStyle = '#0c0c0d'; x.fillRect(cx, cy, CELL, CELL); continue; }      // preto liso (costas)
            if (srcs[k] === 'F') {                                                    // a frente da caixa: placa preta e as lentes apagadas
                x.fillStyle = '#121213'; x.fillRect(cx, cy, CELL, CELL);
                const ix = cx + PAD, iy = cy + PAD;
                const cols = [[60, 14, 12], [62, 46, 10], [12, 44, 22]];
                // (a célula é quadrada e a face é alta: a textura é esticada em X por 1/aspect — os círculos são desenhados achatados)
                face.lenses.forEach((v, i) => {
                    const yy = iy + v * inner, rx = face.r * inner / face.aspect, ry = face.r * inner, X = ix + inner / 2;
                    x.save(); x.translate(X, yy); x.scale(rx / ry, 1);
                    x.fillStyle = '#050505'; x.beginPath(); x.arc(0, 0, ry * 1.18, 0, Math.PI * 2); x.fill();
                    const [r, g, b] = cols[i] || cols[0], gr = x.createRadialGradient(-ry * 0.3, -ry * 0.3, ry * 0.1, 0, 0, ry);
                    gr.addColorStop(0, `rgb(${r * 1.4},${g * 1.4},${b * 1.4})`); gr.addColorStop(1, `rgb(${r * 0.5},${g * 0.5},${b * 0.5})`);
                    x.fillStyle = gr; x.beginPath(); x.arc(0, 0, ry, 0, Math.PI * 2); x.fill();
                    x.restore();
                });
                x.strokeStyle = '#2a2a2c'; x.lineWidth = 3; x.strokeRect(ix + 2, iy + 2, inner - 4, inner - 4);
                continue;
            }
            const im = new Image(); im.src = srcs[k]; await im.decode();
            x.drawImage(im, cx, cy, CELL, CELL);                                   // (a margem: a própria imagem esticada por baixo)
            x.drawImage(im, cx + PAD, cy + PAD, inner, inner);
            if (unlit[k]) {
                const D = x.getImageData(cx, cy, CELL, CELL), d = D.data;
                for (let i = 0; i < d.length; i += 4) {
                    const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
                    if (mx > 70 && mx - mn > 45) { const k2 = 0.22; d[i] = 20 + d[i] * k2; d[i + 1] = 20 + d[i + 1] * k2; d[i + 2] = 20 + d[i + 2] * k2; }
                }
                x.putImageData(D, cx, cy);
            }
        }
        return c.toDataURL('image/jpeg', 0.88).split(',')[1];
    }, { srcs, cells: imgs.map((im) => cellOf.get(im)), W, H: Hh, CELL, PAD, unlit: imgs.map((im) => unlitImg.has(im)), face: boxFace });
    await br.close();
    // geometria única com os UVs na célula de cada peça
    const groups = new Map(), info = [];
    for (const p of parts) {
        if (!groups.has(p.group)) groups.set(p.group, { name: p.group, pos: [], nrm: [], uv: [], idx: [] });
        const { pos, nrm, uv, idx } = groups.get(p.group);
        const base = pos.length / 3, c = cellOf.get(p.img);
        let pm = [1e9, 1e9, 1e9], px = [-1e9, -1e9, -1e9];
        for (let i = 0; i < p.pos.length; i += 3) { pos.push(p.pos[i], p.pos[i + 1], p.pos[i + 2]); for (let k = 0; k < 3; k++) { pm[k] = Math.min(pm[k], p.pos[i + k]); px[k] = Math.max(px[k], p.pos[i + k]); } }
        for (let i = 0; i < p.pos.length / 3; i++) nrm.push(p.nrm[i * 3] || 0, p.nrm[i * 3 + 1] || 1, p.nrm[i * 3 + 2] || 0);
        for (let i = 0; i < p.pos.length / 3; i++) {
            const u = p.uv ? p.uv[i * 2] : 0.5, v = p.uv ? p.uv[i * 2 + 1] : 0.5, inner = (CELL - PAD * 2) / CELL;
            uv.push(c ? (c.x + PAD + u * CELL * inner) / W : 0.5, c ? (c.y + PAD + v * CELL * inner) / Hh : 0.5);
        }
        for (const i of p.idx) idx.push(base + i);
        info.push({ name: p.name, group: p.group, min: pm.map((v) => +v.toFixed(3)), max: px.map((v) => +v.toFixed(3)), tris: p.idx.length / 3, img: p.img });
    }
    const GL = [...groups.values()];
    writeGLB(out, GL, Buffer.from(jpeg, 'base64'));
    const box = (g) => { let a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]; for (let i = 0; i < g.pos.length; i += 3) for (let c = 0; c < 3; c++) { a[c] = Math.min(a[c], g.pos[i + c]); b[c] = Math.max(b[c], g.pos[i + c]); } return { min: a.map((v) => +v.toFixed(3)), max: b.map((v) => +v.toFixed(3)), tris: g.idx.length / 3 }; };
    const meta = { source: path.basename(inp), tris: GL.reduce((a, g) => a + g.idx.length / 3, 0), atlas: [W, Hh], height: H, groups: Object.fromEntries(GL.map((g) => [g.name, box(g)])), parts: info };
    fs.writeFileSync(out.replace(/\.glb$/, '.json'), JSON.stringify(meta, null, 1));
    console.log(`${path.basename(out)}: ${parts.length} peças → ${GL.length} malha(s) (${GL.map((g) => g.name + ' ' + g.idx.length / 3).join(', ')}), ${meta.tris} triângulos, atlas ${W}×${Hh}, ${fs.statSync(out).size} bytes`);
    const prev = opt('preview', null);
    if (prev) await preview(out, prev);
}

function writeGLB(file, groups, jpeg) {
    const pad4 = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b), views = [], bin = [], accessors = [], meshes = [], nodes = [];
    let off = 0;
    const put = (buf) => { views.push({ buffer: 0, byteOffset: off, byteLength: buf.length }); const p = pad4(buf); bin.push(p); off += p.length; return views.length - 1; };
    for (const g of groups) {
        let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
        for (let i = 0; i < g.pos.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], g.pos[i + c]); mx[c] = Math.max(mx[c], g.pos[i + c]); }
        const a0 = accessors.length;
        accessors.push({ bufferView: put(Buffer.from(new Float32Array(g.pos).buffer)), componentType: 5126, count: g.pos.length / 3, type: 'VEC3', min: mn, max: mx });
        accessors.push({ bufferView: put(Buffer.from(new Float32Array(g.nrm).buffer)), componentType: 5126, count: g.nrm.length / 3, type: 'VEC3' });
        accessors.push({ bufferView: put(Buffer.from(new Float32Array(g.uv).buffer)), componentType: 5126, count: g.uv.length / 2, type: 'VEC2' });
        accessors.push({ bufferView: put(Buffer.from(new Uint32Array(g.idx).buffer)), componentType: 5125, count: g.idx.length, type: 'SCALAR' });
        meshes.push({ name: g.name, primitives: [{ attributes: { POSITION: a0, NORMAL: a0 + 1, TEXCOORD_0: a0 + 2 }, indices: a0 + 3, material: 0 }] });
        nodes.push({ name: g.name, mesh: meshes.length - 1 });
    }
    const imgView = put(jpeg);
    const J = {
        asset: { version: '2.0', generator: 'dirty-money tools/prop_glb' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes,
        materials: [{ name: 'atlas', doubleSided: true, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.6 } }],
        textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987 }], images: [{ bufferView: imgView, mimeType: 'image/jpeg' }],
        accessors, bufferViews: views, buffers: [{ byteLength: off }],
    };
    const js0 = JSON.stringify(J), js = Buffer.from(js0.padEnd(Math.ceil(js0.length / 4) * 4, ' ')), B = Buffer.concat(bin);
    const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + B.length, 8);
    const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
    const bh = Buffer.alloc(8); bh.writeUInt32LE(B.length, 0); bh.writeUInt32LE(0x004e4942, 4);
    fs.writeFileSync(file, Buffer.concat([head, jh, js, bh, B]));
}

// Prévia: o GLB de saída em 4 vistas (frente, lado, 3/4, de cima), pelo Babylon do jogo.
async function preview(glb, png) {
    const { chromium } = require('playwright'), root = path.resolve(__dirname, '../..');
    const br = await chromium.launch(), pg = await br.newPage({ viewport: { width: 1200, height: 600 } });
    await pg.setContent('<canvas id="c" style="width:1200px;height:600px"></canvas>');
    await pg.addScriptTag({ path: path.join(root, 'vendor/babylon.min.js') });
    const b64 = fs.readFileSync(glb).toString('base64');
    await pg.evaluate(async (b64) => {
        const b = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), dv = new DataView(b.buffer), jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(b.slice(20, 20 + jl))), o = 20 + jl + 8;
        const v = (i, T) => { const V = J.bufferViews[i]; return new T(b.buffer.slice(o + V.byteOffset, o + V.byteOffset + V.byteLength)); };
        const eng = new BABYLON.Engine(document.getElementById('c'), true), sc = new BABYLON.Scene(eng); sc.clearColor = new BABYLON.Color4(0.75, 0.82, 0.9, 1);
        new BABYLON.HemisphericLight('h', new BABYLON.Vector3(0.3, 1, 0.2), sc).intensity = 1.1;
        const acc = (i, T) => { const A = J.accessors[i]; return v(A.bufferView, T); };
        const mat = new BABYLON.StandardMaterial('m', sc), blob = new Blob([v(J.images[0].bufferView, Uint8Array)], { type: 'image/jpeg' });
        mat.diffuseTexture = new BABYLON.Texture(URL.createObjectURL(blob), sc, false, false); mat.backFaceCulling = false; mat.specularColor = new BABYLON.Color3(0.1, 0.1, 0.1);
        const m = new BABYLON.Mesh('p', sc);
        for (const me of J.meshes) {
            const q = me.primitives[0], mm = new BABYLON.Mesh(me.name, sc), vd = new BABYLON.VertexData();
            vd.positions = acc(q.attributes.POSITION, Float32Array); vd.normals = acc(q.attributes.NORMAL, Float32Array); vd.uvs = acc(q.attributes.TEXCOORD_0, Float32Array); vd.indices = acc(q.indices, Uint32Array); vd.applyToMesh(mm);
            mm.material = mat; mm.parent = m;
        }
        m.scaling.z = -1;                                  // (Babylon é canhoto: o glTF destro, espelhado em Z como no jogo)
        m.refreshBoundingInfo = () => {};
        const g = BABYLON.MeshBuilder.CreateGround('g', { width: 20, height: 20 }, sc); const gm = new BABYLON.StandardMaterial('gm', sc); gm.diffuseColor = new BABYLON.Color3(0.5, 0.5, 0.5); g.material = gm;
        const ax = BABYLON.MeshBuilder.CreateBox('x', { width: 2, height: 0.05, depth: 0.05 }, sc); ax.position.set(1, 0.03, 0); const am = new BABYLON.StandardMaterial('am', sc); am.emissiveColor = new BABYLON.Color3(1, 0, 0); ax.material = am;
        const h = Math.max(...J.accessors.filter((a) => a.max).map((a) => a.max[1])), cams = [];
        const views = [[-Math.PI / 2, 1.45], [0, 1.45], [-Math.PI / 4, 1.2], [-Math.PI / 2, 0.01]];
        views.forEach(([a, bt], k) => { const c = new BABYLON.ArcRotateCamera('c' + k, a, bt, h * 1.6, new BABYLON.Vector3(0, h / 2, 0), sc); c.viewport = new BABYLON.Viewport(k * 0.25, 0, 0.25, 1); cams.push(c); });
        sc.activeCameras = cams;
        await new Promise((r) => sc.executeWhenReady(r)); await new Promise((r) => setTimeout(r, 300)); sc.render(); sc.render();
    }, b64);
    await pg.screenshot({ path: png }); await br.close();
    console.log('prévia:', png);
}

main().catch((e) => { console.error(e); process.exit(1); });
