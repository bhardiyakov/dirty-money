#!/usr/bin/env node
// ============================================================================
// tools/glb_rig/rig.cjs — põe ESQUELETO num modelo GLB sem ossos (ex.: um personagem gerado no Tripo sem rig), copiando o esqueleto e a
// pele de um modelo de referência que já tem (assets/personagens/heroi.glb: 78 ossos). Assim todo personagem GLB do jogo tem o mesmo
// esqueleto e é animado pelo mesmo retarget (src/art/HeroGLB.js).
//
//   node tools/glb_rig/rig.cjs <entrada.glb> <saída.glb> [--ref assets/personagens/heroi.glb] [--preview prévia.json]
//        [--cargo yMin,yMax,zMax]   a CARGA nas costas (o baú do entregador): a malha nessa faixa de altura e atrás de zMax fica fora do
//                                   ajuste e vai inteira, rígida, para o osso do peito (Spine02); um tubo escuro
//                                   fecha o tronco atrás dela
//        [--hair 0]                 não procura cabelo comprido (boné, capacete, cabelo raspado): o colete ou o capuz escuro perto do
//                                   ombro não é preso à cabeça
//        [--params prévia.json]     pula o ajuste e usa o de uma prévia já feita (só refaz a pele)
//
// Como funciona:
//   1. AJUSTE: o esqueleto da referência é deformado até a malha dela vestir a malha nova — cada osso principal (quadril, coluna, cabeça,
//      clavícula, braço, antebraço, mão, coxa, canela, pé) ganha giro e escala (comprimento e grossura; no tronco, largura, altura e
//      profundidade), os dois lados espelhados. O critério é a distância de chamfer entre as duas superfícies (pontos sorteados nos
//      triângulos), minimizada por descida coordenada com passo que encolhe.
//   2. PELE: cada vértice novo copia os pesos do vértice mais perto da referência JÁ deformada (com a normal no mesmo sentido); depois os
//      pesos são suavizados pelos vizinhos da malha. O CABELO (textura escura acima dos ombros) vai inteiro para a cabeça e o pescoço —
//      cabelo comprido não estica com o braço.
//   3. SAÍDA: o GLB novo com o esqueleto ajustado (as posições das juntas na malha nova), os pesos, as matrizes de bind e a textura.
// Sem dependências (Node puro). A textura é lida só para achar o cabelo (JPEG/PNG decodificado pelo navegador não está disponível aqui:
// usa-se a cor média por triângulo vinda de uma decodificação mínima — ver hairMask).
// ============================================================================
'use strict';
const fs = require('fs'), path = require('path');

// ---------------------------------------------------------------- GLB
function readGLB(file) {
    const b = fs.readFileSync(file);
    if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(file + ': não é GLB');
    const jl = b.readUInt32LE(12), J = JSON.parse(b.slice(20, 20 + jl).toString('utf8')), bin = b.slice(20 + jl + 8);
    const T = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
    const W = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
    const acc = (i) => {
        const a = J.accessors[i], v = J.bufferViews[a.bufferView], C = T[a.componentType], n = a.count * W[a.type];
        const o = (v.byteOffset || 0) + (a.byteOffset || 0);
        if (v.byteStride && v.byteStride !== C.BYTES_PER_ELEMENT * W[a.type]) throw new Error('dados intercalados não suportados');
        return new C(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + n * C.BYTES_PER_ELEMENT));
    };
    const view = (i) => { const v = J.bufferViews[i]; return bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); };
    return { J, acc, view };
}

// ---------------------------------------------------------------- matemática (3×3 em linhas, vetores [x,y,z])
const M3 = {
    I: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
    mul: (a, b) => { const r = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return r; },
    T: (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]],
    mv: (a, v) => [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2]],
    ofQ: ([x, y, z, w]) => [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    toQ(m) {
        const t = m[0] + m[4] + m[8];
        let x, y, z, w;
        if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); w = 0.25 / s; x = (m[7] - m[5]) * s; y = (m[2] - m[6]) * s; z = (m[3] - m[1]) * s; }
        else if (m[0] > m[4] && m[0] > m[8]) { const s = 2 * Math.sqrt(1 + m[0] - m[4] - m[8]); w = (m[7] - m[5]) / s; x = 0.25 * s; y = (m[1] + m[3]) / s; z = (m[2] + m[6]) / s; }
        else if (m[4] > m[8]) { const s = 2 * Math.sqrt(1 + m[4] - m[0] - m[8]); w = (m[2] - m[6]) / s; x = (m[1] + m[3]) / s; y = 0.25 * s; z = (m[5] + m[7]) / s; }
        else { const s = 2 * Math.sqrt(1 + m[8] - m[0] - m[4]); w = (m[3] - m[1]) / s; x = (m[2] + m[6]) / s; y = (m[5] + m[7]) / s; z = 0.25 * s; }
        const n = Math.hypot(x, y, z, w);
        return [x / n, y / n, z / n, w / n];
    },
    rotX: (t) => { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, c, -s, 0, s, c]; },
    rotZ: (t) => { const c = Math.cos(t), s = Math.sin(t); return [c, -s, 0, s, c, 0, 0, 0, 1]; },
    rotY: (t) => { const c = Math.cos(t), s = Math.sin(t); return [c, 0, s, 0, 1, 0, -s, 0, c]; },
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---------------------------------------------------------------- a referência (com esqueleto)
function loadRef(file) {
    const { J, acc } = readGLB(file);
    const nodes = J.nodes, par = {};
    nodes.forEach((n, i) => (n.children || []).forEach((c) => { par[c] = i; }));
    const skin = J.skins[0], jidx = new Map(skin.joints.map((n, k) => [n, k]));
    const joints = skin.joints.map((n) => {
        const N = nodes[n];
        let p = par[n];
        while (p !== undefined && !jidx.has(p)) p = par[p];
        return { name: N.name, parent: p === undefined ? -1 : jidx.get(p), t: N.translation || [0, 0, 0], q: N.rotation || [0, 0, 0, 1] };
    });
    const order = [], seen = new Set(), visit = (k) => { if (seen.has(k)) return; if (joints[k].parent >= 0) visit(joints[k].parent); seen.add(k); order.push(k); };
    joints.forEach((_, k) => visit(k));
    // mundo de bind (rotação e posição; as escalas do arquivo são 1)
    for (const k of order) {
        const j = joints[k], L = M3.ofQ(j.q);
        if (j.parent < 0) { j.R = L; j.p = j.t.slice(); }
        else { const P = joints[j.parent]; j.R = M3.mul(P.R, L); j.p = add(P.p, M3.mv(P.R, j.t)); }
    }
    const mesh = nodes.find((n) => n.mesh !== undefined && n.skin !== undefined), prim = J.meshes[mesh.mesh].primitives[0], A = prim.attributes;
    return { joints, order, byName: new Map(joints.map((j, k) => [j.name, k])), pos: acc(A.POSITION), nrm: acc(A.NORMAL), idx: acc(prim.indices), ji: acc(A.JOINTS_0), jw: acc(A.WEIGHTS_0) };
}

// ---------------------------------------------------------------- pontos sorteados na superfície (por área)
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function samples(pos, idx, n, seed) {
    const tri = idx.length / 3, area = new Float64Array(tri);
    let tot = 0;
    for (let t = 0; t < tri; t++) {
        const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
        const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
        tot += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
        area[t] = tot;
    }
    const R = rng(seed), out = [];
    for (let i = 0; i < n; i++) {
        const x = R() * tot;
        let lo = 0, hi = tri - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (area[m] < x) lo = m + 1; else hi = m; }
        let r1 = R(), r2 = R();
        if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
        out.push({ v: [idx[lo * 3], idx[lo * 3 + 1], idx[lo * 3 + 2]], w: [1 - r1 - r2, r1, r2] });
    }
    return out;
}

// ---------------------------------------------------------------- vizinho mais perto (grade)
class Grid {
    constructor(pts, cell) {
        this.c = cell; this.m = new Map(); this.pts = pts;
        for (let i = 0; i < pts.length; i += 3) { const k = this.key(pts[i], pts[i + 1], pts[i + 2]); let L = this.m.get(k); if (!L) this.m.set(k, (L = [])); L.push(i / 3); }
    }
    key(x, y, z) { return Math.floor(x / this.c) + ',' + Math.floor(y / this.c) + ',' + Math.floor(z / this.c); }
    // o mais perto (raio de busca crescente); filtro opcional
    near(x, y, z, ok) {
        const c = this.c, X = Math.floor(x / c), Y = Math.floor(y / c), Z = Math.floor(z / c), P = this.pts;
        let best = -1, bd = Infinity;
        for (let r = 1; r <= 6; r++) {
            for (let i = X - r; i <= X + r; i++) for (let j = Y - r; j <= Y + r; j++) for (let k = Z - r; k <= Z + r; k++) {
                if (Math.max(Math.abs(i - X), Math.abs(j - Y), Math.abs(k - Z)) !== r && r > 1) continue;
                const L = this.m.get(i + ',' + j + ',' + k);
                if (!L) continue;
                for (const q of L) {
                    const d = (P[q * 3] - x) ** 2 + (P[q * 3 + 1] - y) ** 2 + (P[q * 3 + 2] - z) ** 2;
                    if (d < bd && (!ok || ok(q))) { bd = d; best = q; }
                }
            }
            if (best >= 0 && Math.sqrt(bd) < (r - 1) * c) break;
        }
        return [best, bd];
    }
}

// ---------------------------------------------------------------- o esqueleto deformável
// Parâmetros por osso (os do lado L espelham os do R: giro em Z com o sinal trocado). Tipos:
//   'box'  escala [sx, sy, sz] no espaço do mundo (tronco, cabeça)
//   'limb' giro [rz, rx] na junta + escala [comprimento, grossura] ao longo do osso
const PARAMS = [
    ['Hip', 'box'], ['Pelvis', 'box'], ['Waist', 'box'], ['Spine01', 'box'], ['Spine02', 'box'], ['NeckTwist01', 'box'], ['Head', 'box'],
    ['R_Clavicle', 'limb'], ['R_Upperarm', 'limb'], ['R_Forearm', 'limb'], ['R_Hand', 'limb'],
    ['R_Thigh', 'limb'], ['R_Calf', 'limb'], ['R_Foot', 'limb'],
];
const CHILD = { R_Clavicle: 'R_Upperarm', R_Upperarm: 'R_Forearm', R_Forearm: 'R_Hand', R_Hand: 'R_Mid1', R_Thigh: 'R_Calf', R_Calf: 'R_Foot', R_Foot: 'R_ToeBase' };

class Rig {
    constructor(ref) {
        this.ref = ref;
        const J = ref.joints;
        this.spec = J.map(() => null);
        this.vars = [];          // [{ bone (lado R ou do meio), slot, step, min, max }]
        this.x = [];
        for (const [name, kind] of PARAMS) {
            const k = ref.byName.get(name);
            if (k === undefined) continue;
            const S = { kind, at: this.x.length };
            if (kind === 'box') { this.x.push(1, 1, 1); for (let i = 0; i < 3; i++) this.vars.push({ i: S.at + i, step: 0.08, min: 0.6, max: 1.5 }); }
            else {
                const c = ref.byName.get(CHILD[name]);
                S.axis = c !== undefined ? norm(sub(J[c].p, J[k].p)) : [0, -1, 0];
                this.x.push(0, 0, 1, 1);
                this.vars.push({ i: S.at, step: 0.12, min: -0.8, max: 0.8 }, { i: S.at + 1, step: 0.12, min: -0.8, max: 0.8 }, { i: S.at + 2, step: 0.08, min: 0.6, max: 1.5 }, { i: S.at + 3, step: 0.08, min: 0.6, max: 1.5 });
            }
            this.spec[k] = S;
            if (name.startsWith('R_')) {
                const L = ref.byName.get('L_' + name.slice(2));
                if (L !== undefined) {
                    const cL = ref.byName.get('L_' + CHILD[name].slice(2));
                    this.spec[L] = { kind, at: S.at, mirror: true, axis: cL !== undefined ? norm(sub(J[cL].p, J[L].p)) : [0, -1, 0] };
                }
            }
        }
    }
    // poses: Q (rotação no mundo em relação ao bind), S (escala 3×3 no mundo) e p' (posição da junta) de cada osso
    pose(x = this.x) {
        const J = this.ref.joints, n = J.length, Q = new Array(n), S = new Array(n), P = new Array(n);
        for (const k of this.ref.order) {
            const j = J[k], sp = this.spec[k];
            let dR = null, Sk = M3.I();
            if (sp && sp.kind === 'box') { const a = sp.at; Sk = [x[a], 0, 0, 0, x[a + 1], 0, 0, 0, x[a + 2]]; }
            else if (sp) {
                const a = sp.at, m = sp.mirror ? -1 : 1, l = x[a + 2], g = x[a + 3], d = sp.axis;
                dR = M3.mul(M3.rotZ(x[a] * m), M3.rotX(x[a + 1]));
                for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) Sk[r * 3 + c] = (r === c ? g : 0) + (l - g) * d[r] * d[c];
            }
            if (j.parent < 0) { Q[k] = dR || M3.I(); P[k] = j.p.slice(); }
            else {
                const p = j.parent;
                P[k] = add(P[p], M3.mv(Q[p], M3.mv(S[p], sub(j.p, J[p].p))));
                Q[k] = dR ? M3.mul(dR, Q[p]) : Q[p];
            }
            S[k] = Sk;
        }
        return { Q, S, P };
    }
    // um ponto preso aos ossos [(k, w, local = v − p_bind)] na pose
    static skin(pose, inf, out, o) {
        let x = 0, y = 0, z = 0;
        for (const [k, w, L] of inf) { const v = M3.mv(pose.Q[k], M3.mv(pose.S[k], L)), p = pose.P[k]; x += w * (p[0] + v[0]); y += w * (p[1] + v[1]); z += w * (p[2] + v[2]); }
        out[o] = x; out[o + 1] = y; out[o + 2] = z;
    }
}

// as influências de cada vértice da referência: até 4 ossos, com o deslocamento ao osso no bind
function influences(ref) {
    const n = ref.pos.length / 3, out = new Array(n), J = ref.joints;
    for (let i = 0; i < n; i++) {
        const L = [];
        for (let c = 0; c < 4; c++) {
            const w = ref.jw[i * 4 + c];
            if (w > 1e-4) { const k = ref.ji[i * 4 + c]; L.push([k, w, sub([ref.pos[i * 3], ref.pos[i * 3 + 1], ref.pos[i * 3 + 2]], J[k].p)]); }
        }
        out[i] = L;
    }
    return out;
}

// ---------------------------------------------------------------- a textura: cor média por vértice (para achar o cabelo)
// Decodifica a textura com o Chromium do Playwright (já instalado para os testes) — o Node não lê JPEG sozinho.
async function textureColors(img, uv) {
    if (!img) return null;
    let pw;
    try { pw = require(path.resolve(__dirname, '../../tests/lib.cjs')).playwright(); } catch (e) { return null; }
    const b = await pw.chromium.launch({ args: ['--use-angle=swiftshader'] });
    try {
        const p = await b.newPage();
        const px = await p.evaluate(async ([b64, mime]) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const bm = await createImageBitmap(new Blob([bytes], { type: mime }));
            const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d');
            g.drawImage(bm, 0, 0);
            return { w: bm.width, h: bm.height, d: Array.from(g.getImageData(0, 0, bm.width, bm.height).data) };
        }, [Buffer.from(img.bytes).toString('base64'), img.mime]);
        const n = uv.length / 2, out = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            const x = Math.min(px.w - 1, Math.max(0, Math.floor((uv[i * 2] % 1) * px.w))), y = Math.min(px.h - 1, Math.max(0, Math.floor((uv[i * 2 + 1] % 1) * px.h))), o = (y * px.w + x) * 4;
            out[i * 3] = px.d[o] / 255; out[i * 3 + 1] = px.d[o + 1] / 255; out[i * 3 + 2] = px.d[o + 2] / 255;
        }
        return out;
    } finally { await b.close(); }
}

// ---------------------------------------------------------------- principal
async function main() {
    const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
    const refFile = opt('--ref', path.resolve(__dirname, '../../assets/personagens/heroi.glb')), previewFile = opt('--preview', null);
    const cargo = (opt('--cargo', '') || '').split(',').filter(Boolean).map(Number);
    const wantHair = opt('--hair', '1') !== '0', paramsFile = opt('--params', null);
    const [inFile, outFile] = args;
    if (!inFile || !outFile) { console.log('uso: node tools/glb_rig/rig.cjs <entrada.glb> <saída.glb> [--ref heroi.glb] [--preview prévia.json]'); process.exit(1); }
    const ref = loadRef(refFile), G = readGLB(inFile), J = G.J;
    const mi = J.nodes.findIndex((n) => n.mesh !== undefined), prim = J.meshes[J.nodes[mi].mesh].primitives[0], A = prim.attributes;
    let pos = G.acc(A.POSITION), nrm = G.acc(A.NORMAL), uv = A.TEXCOORD_0 !== undefined ? G.acc(A.TEXCOORD_0) : null, idx = G.acc(prim.indices);
    const nv = pos.length / 3;
    console.log(`referência: ${ref.joints.length} ossos, ${ref.pos.length / 3} vértices · modelo: ${nv} vértices, ${idx.length / 3} triângulos`);

    const isCargo = (i) => cargo.length === 3 && pos[i * 3 + 1] > cargo[0] && pos[i * 3 + 1] < cargo[1] && pos[i * 3 + 2] < cargo[2];
    const bodyIdx = cargo.length ? idx.filter((_, k) => { const t = k - (k % 3); return !(isCargo(idx[t]) && isCargo(idx[t + 1]) && isCargo(idx[t + 2])); }) : idx;

    // alturas iguais: o modelo novo é medido em relação à referência (o esqueleto acompanha)
    let topR = -1e9, botR = 1e9, topM = -1e9, botM = 1e9;
    for (let i = 1; i < ref.pos.length; i += 3) { topR = Math.max(topR, ref.pos[i]); botR = Math.min(botR, ref.pos[i]); }
    for (let i = 1; i < pos.length; i += 3) { topM = Math.max(topM, pos[i]); botM = Math.min(botM, pos[i]); }

    // 1. AJUSTE
    const rig = new Rig(ref), inf = influences(ref);
    const sR = samples(ref.pos, ref.idx, 2500, 1).map((s) => {           // pontos da referência: as influências misturadas dos 3 vértices
        const m = new Map();
        s.v.forEach((v, c) => { for (const [k, w, L] of inf[v]) { const e = m.get(k); const ww = w * s.w[c]; if (e) { e[1] += ww; for (let d = 0; d < 3; d++) e[2][d] += L[d] * ww; } else m.set(k, [k, ww, L.map((x) => x * ww)]); } });
        return [...m.values()].map(([k, w, L]) => [k, w, L.map((x) => x / w)]);
    });
    const sM = samples(pos, bodyIdx, 4000, 2), mPts = new Float32Array(sM.length * 3);
    sM.forEach((s, i) => { for (let d = 0; d < 3; d++) mPts[i * 3 + d] = s.w[0] * pos[s.v[0] * 3 + d] + s.w[1] * pos[s.v[1] * 3 + d] + s.w[2] * pos[s.v[2] * 3 + d]; });
    const gM = new Grid(mPts, 0.03), rPts = new Float32Array(sR.length * 3);
    // escala inicial: a altura (o quadril fica no lugar, a escala do tronco sobe/desce o resto)
    const kH = (topM - botM) / (topR - botR);
    for (const sp of rig.spec) if (sp && sp.kind === 'box' && !sp.mirror) { rig.x[sp.at] = rig.x[sp.at + 1] = rig.x[sp.at + 2] = 1; }
    const cost = (x) => {
        const P = rig.pose(x);
        for (let i = 0; i < sR.length; i++) Rig.skin(P, sR[i], rPts, i * 3);
        for (let i = 0; i < rPts.length; i += 3) { rPts[i + 1] = botM + (rPts[i + 1] - botR) * kH; }
        const gR = new Grid(rPts, 0.03);
        let a = 0, b = 0;
        const cap = 0.05 * 0.05;
        for (let i = 0; i < rPts.length; i += 3) a += Math.min(cap, gM.near(rPts[i], rPts[i + 1], rPts[i + 2])[1]);
        for (let i = 0; i < mPts.length; i += 3) b += Math.min(cap, gR.near(mPts[i], mPts[i + 1], mPts[i + 2])[1]);
        return a / (rPts.length / 3) + b / (mPts.length / 3);
    };
    let x = paramsFile ? JSON.parse(fs.readFileSync(paramsFile, 'utf8')).params : rig.x.slice(), best = cost(x);
    console.log(`ajuste: erro inicial ${(Math.sqrt(best) * 100).toFixed(2)} cm`);
    const vars = rig.vars;
    for (let pass = 0; pass < (paramsFile ? 0 : 30); pass++) {
        let moved = false;
        for (const v of vars) {
            for (const dir of [1, -1]) {
                const y = x.slice();
                y[v.i] = Math.max(v.min, Math.min(v.max, y[v.i] + dir * v.step));
                const c = cost(y);
                if (c < best - 1e-9) { best = c; x = y; moved = true; break; }
            }
        }
        if (!moved) { let any = false; for (const v of vars) { if (v.step > 0.004) { v.step *= 0.5; any = true; } } if (!any) break; }
        if (pass % 5 === 0) console.log(`  passo ${pass}: ${(Math.sqrt(best) * 100).toFixed(2)} cm`);
    }
    rig.x = x;
    console.log(`ajuste: erro final ${(Math.sqrt(best) * 100).toFixed(2)} cm`);

    // a pose ajustada, já na altura do modelo
    const pose = rig.pose(x), Jr = ref.joints, nj = Jr.length;
    const fitP = (p) => [p[0], botM + (p[1] - botR) * kH, p[2]];
    const jointsP = pose.P.map(fitP);

    // 2. PELE: o vértice mais perto da referência deformada, com a normal no mesmo sentido
    const nr = ref.pos.length / 3, rv = new Float32Array(nr * 3), rn = new Float32Array(nr * 3);
    for (let i = 0; i < nr; i++) {
        Rig.skin(pose, inf[i], rv, i * 3);
        rv[i * 3 + 1] = botM + (rv[i * 3 + 1] - botR) * kH;
        let n = [0, 0, 0];
        for (const [k, w] of inf[i]) n = add(n, M3.mv(pose.Q[k], [ref.nrm[i * 3] * w, ref.nrm[i * 3 + 1] * w, ref.nrm[i * 3 + 2] * w]));
        n = norm(n); rn[i * 3] = n[0]; rn[i * 3 + 1] = n[1]; rn[i * 3 + 2] = n[2];
    }
    const gV = new Grid(rv, 0.02);
    let W = new Float32Array(nv * nj);
    for (let i = 0; i < nv; i++) {
        const x0 = pos[i * 3], y0 = pos[i * 3 + 1], z0 = pos[i * 3 + 2], n0 = [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]];
        let [q] = gV.near(x0, y0, z0, (q) => rn[q * 3] * n0[0] + rn[q * 3 + 1] * n0[1] + rn[q * 3 + 2] * n0[2] > 0.2);
        if (q < 0) q = gV.near(x0, y0, z0)[0];
        for (let c = 0; c < 4; c++) { const w = ref.jw[q * 4 + c]; if (w > 0) W[i * nj + ref.ji[q * 4 + c]] += w; }
    }
    // CABELO: textura escura acima dos ombros → cabeça (no alto) e pescoço/peito (as pontas)
    const img = (() => {
        const pbr = (J.materials && J.materials[prim.material] && J.materials[prim.material].pbrMetallicRoughness) || {};
        if (!pbr.baseColorTexture) return null;
        const im = J.images[J.textures[pbr.baseColorTexture.index].source];
        return { mime: im.mimeType, bytes: G.view(im.bufferView) };
    })();
    const col = uv && wantHair ? await textureColors(img, uv) : null;
    const head = ref.byName.get('Head'), neck = ref.byName.get('NeckTwist01'), sp2 = ref.byName.get('Spine02');
    const hy = jointsP[head][1], ny = jointsP[neck][1], shoulderY = jointsP[ref.byName.get('R_Upperarm')][1];
    let hair = 0;
    const isHair = new Uint8Array(nv);
    if (col) for (let i = 0; i < nv; i++) {
        const r = col[i * 3], g = col[i * 3 + 1], b = col[i * 3 + 2], lum = 0.3 * r + 0.59 * g + 0.11 * b, y = pos[i * 3 + 1];
        // (escuro, pouco saturado, e acima da linha do ombro menos um palmo; não no rosto: a frente da cabeça é pele)
        if (lum < 0.2 && y > shoulderY - 0.12 * (topM - botM) && Math.max(r, g, b) - Math.min(r, g, b) < 0.18) isHair[i] = 1;
    }
    // COSTURAS: o mesmo ponto repetido (UV diferente de cada lado da costura) tem de ter os MESMOS pesos — senão a malha abre uma
    // fresta ao mexer. Os vizinhos de um vértice são os de todas as cópias dele.
    const grp = new Int32Array(nv), gmap = new Map(), members = [];
    for (let i = 0; i < nv; i++) {
        const k = Math.round(pos[i * 3] * 1e5) + ',' + Math.round(pos[i * 3 + 1] * 1e5) + ',' + Math.round(pos[i * 3 + 2] * 1e5);
        let g = gmap.get(k);
        if (g === undefined) { g = members.length; gmap.set(k, g); members.push([]); }
        grp[i] = g; members[g].push(i);
    }
    const weld = () => {
        for (const L of members) {
            if (L.length < 2) continue;
            for (let k = 0; k < nj; k++) { let s = 0; for (const i of L) s += W[i * nj + k]; s /= L.length; for (const i of L) W[i * nj + k] = s; }
        }
    };
    weld();
    // (o cabelo é uma peça contínua: só vale o vértice com a maioria dos vizinhos também "cabelo")
    const gadj = members.map(() => new Set());
    for (let t = 0; t < idx.length; t += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) gadj[grp[idx[t + a]]].add(members[grp[idx[t + b]]][0]);
    const adj = Array.from({ length: nv }, (_, i) => gadj[grp[i]]);
    for (let i = 0; i < nv; i++) {
        if (!isHair[i]) continue;
        let c = 0; for (const j of adj[i]) c += isHair[j];
        if (c < adj[i].size * 0.5) continue;
        const y = pos[i * 3 + 1];
        for (let k = 0; k < nj; k++) W[i * nj + k] = 0;
        if (y >= ny) W[i * nj + head] = 1;
        else { const f = Math.max(0, Math.min(1, (y - (ny - 0.15 * (topM - botM))) / (ny - (ny - 0.15 * (topM - botM))))); W[i * nj + head] = 0.35 + 0.65 * f; W[i * nj + neck] = (1 - f) * 0.4; W[i * nj + sp2] = (1 - f) * 0.25; }
        hair++;
    }
    console.log(`pele: ${hair} vértices de cabelo presos à cabeça (${col ? 'pela textura' : 'sem textura: nenhum'}) · altura das juntas: cabeça ${hy.toFixed(3)}`);
    // suavização: 2 passadas, metade do vértice + metade da média dos vizinhos
    for (let it = 0; it < 2; it++) {
        const N = new Float32Array(W.length);
        for (let i = 0; i < nv; i++) {
            const o = i * nj, nb = adj[i];
            if (!nb.size) { for (let k = 0; k < nj; k++) N[o + k] = W[o + k]; continue; }
            for (let k = 0; k < nj; k++) { let s = 0; for (const j of nb) s += W[j * nj + k]; N[o + k] = 0.5 * W[o + k] + 0.5 * s / nb.size; }
        }
        W = N;
        weld();
    }
    for (let i = 0; i < nv; i++) if (isCargo(i)) { W.fill(0, i * nj, (i + 1) * nj); W[i * nj + sp2] = 1; }
    // MÃO ou QUADRIL, nunca os dois: o pano pendurado no cinto e a barra da bermuda ficam a um dedo da mão, e esticavam quando o braço sobe.
    // Vale o que estiver mais perto ANDANDO PELA MALHA: o braço ou o quadril/a coxa.
    const side = Jr.map((j) => (/Forearm|Hand|Thumb|Index|Mid|Ring|Pinky/.test(j.name) ? 1 : /Hip|Pelvis|Waist|Thigh|Knee|Calf/.test(j.name) ? -1 : 0));
    const sum = (i, f) => { let s = 0; for (let k = 0; k < nj; k++) if (f(k)) s += W[i * nj + k]; return s; };
    const walk = (seed) => {
        const D = new Float32Array(nv).fill(1e9), Q = [];
        for (let i = 0; i < nv; i++) if (seed(i)) { D[i] = 0; Q.push(i); }
        for (let q = 0; q < Q.length; q++) for (const j of [...adj[Q[q]], ...members[grp[Q[q]]]]) {
            const i = Q[q], d = D[i] + Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]);
            if (d < D[j] - 1e-6) { D[j] = d; Q.push(j); }
        }
        return D;
    };
    const toArm = walk((i) => sum(i, (k) => /Upperarm|Elbow/.test(Jr[k].name)) > 0.4), toHip = walk((i) => sum(i, (k) => side[k] < 0) > 0.95);
    let split = 0;
    for (let i = 0; i < nv; i++) {
        if (sum(i, (k) => side[k] > 0) < 0.02 || !(toHip[i] < 1e9 && toArm[i] < 1e9)) continue;
        const lose = toArm[i] < toHip[i] ? -1 : 1, left = sum(i, (k) => side[k] !== lose);
        if (left > 0.999) continue;
        side.forEach((q, k) => { if (q === lose) W[i * nj + k] = 0; });
        if (left < 0.02) W[i * nj + (lose > 0 ? ref.byName.get('Hip') : ref.byName.get(pos[i * 3] > 0 ? 'L_Hand' : 'R_Hand'))] = 1;
        split++;
    }
    console.log(`mão × quadril: ${split} vértices separados`);
    // os 4 maiores, normalizados
    let ji = new Uint8Array(nv * 4), jw = new Float32Array(nv * 4);
    for (let i = 0; i < nv; i++) {
        const o = i * nj, top = [];
        for (let k = 0; k < nj; k++) if (W[o + k] > 1e-4) top.push([W[o + k], k]);
        top.sort((a, b) => b[0] - a[0]);
        const T = top.slice(0, 4), s = T.reduce((a, t) => a + t[0], 0) || 1;
        T.forEach(([w, k], c) => { ji[i * 4 + c] = k; jw[i * 4 + c] = w / s; });
        if (!T.length) { ji[i * 4] = ref.byName.get('Hip'); jw[i * 4] = 1; }
    }

    // AS COSTURAS coladas: o antebraço no tronco. O triângulo que liga os dois lados fica inteiro no tronco: não estica quando o braço
    // sobe. Com carga há o miolo por trás: o que estica com o braço à frente (a pose de quem pilota) sai de vez.
    {
        const share = (re) => { const on = Jr.map((j) => re.test(j.name)); return (i) => { let s = 0; for (let c = 0; c < 4; c++) if (on[ji[i * 4 + c]]) s += jw[i * 4 + c]; return s; }; };
        const armOf = share(/Upperarm|Elbow|Forearm|Hand|Thumb|Index|Mid|Ring|Pinky/), foreOf = share(/Forearm|Hand|Thumb|Index|Mid|Ring|Pinky/), trunkOf = share(/Hip|Pelvis|Waist|Spine|Thigh/);
        const inA = (i) => trunkOf(i) > 0.5, inB = (i) => foreOf(i) > 0.4;
        const ahead = (i) => {                                               // (o vértice com o braço inteiro girado para a frente, no ombro)
            const J0 = jointsP[ref.byName.get(pos[i * 3] > 0 ? 'L_Upperarm' : 'R_Upperarm')], w = armOf(i), y = pos[i * 3 + 1] - J0[1], z = pos[i * 3 + 2] - J0[2], a = -1.2, c = Math.cos(a), s = Math.sin(a);
            return [pos[i * 3], pos[i * 3 + 1] + w * (y * c - z * s - y), pos[i * 3 + 2] + w * (y * s + z * c - z)];
        };
        const grows = (T) => T.some((i, c) => { const k = T[(c + 1) % 3], A = ahead(i), B = ahead(k); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) > Math.hypot(pos[i * 3] - pos[k * 3], pos[i * 3 + 1] - pos[k * 3 + 1], pos[i * 3 + 2] - pos[k * 3 + 2]) + 0.03; });
        const from = Array.from({ length: nv }, (_, i) => i), bind = from.slice(), out = Array.from(idx), copy = new Map();
        const dup = (i, w) => { const k = i + ':' + w; if (!copy.has(k)) { copy.set(k, from.length); from.push(i); bind.push(w); } return copy.get(k); };
        let cut = 0;
        for (let t = 0; t < idx.length; t += 3) {
            const T = [idx[t], idx[t + 1], idx[t + 2]];
            if (cargo.length) { if (grows(T)) { out[t] = out[t + 1] = out[t + 2] = -1; cut++; } continue; }
            if (!T.some(inA) || !T.some(inB)) continue;
            const a = T.find(inA);
            T.forEach((i, c) => { out[t + c] = inA(i) ? i : dup(i, a); });
            cut++;
        }
        const grow = (a, n, by) => { const r = new a.constructor(by.length * n); by.forEach((v, i) => { for (let c = 0; c < n; c++) r[i * n + c] = a[v * n + c]; }); return r; };
        const join = (a, b) => { const r = new a.constructor(a.length + b.length); r.set(a); r.set(b, a.length); return r; };
        // O MIOLO: atrás da carga o modelo é oco (via-se a rua entre ela e a roupa). Um tubo escuro fecha o tronco por dentro.
        const core = { pos: [], nrm: [], uv: [], ji: [], jw: [], idx: [] };
        if (cargo.length && uv) {
            const rgb = await textureColors(img, uv), front = [], N = 10, base = from.length;
            for (let i = 0; i < nv; i++) if (!isCargo(i) && trunkOf(i) > 0.6 && pos[i * 3 + 2] > 0) front.push(i);
            const dark = front.reduce((a, b) => (rgb[a * 3] + rgb[a * 3 + 1] + rgb[a * 3 + 2] <= rgb[b * 3] + rgb[b * 3 + 1] + rgb[b * 3 + 2] ? a : b));
            const y0 = cargo[0] - 0.02, y1 = cargo[1] - 0.06, R = 6;
            for (let r = 0; r < R; r++) {
                const y = y0 + (y1 - y0) * r / (R - 1), L = front.slice().sort((a, b) => Math.abs(pos[a * 3 + 1] - y) - Math.abs(pos[b * 3 + 1] - y)).slice(0, 12);
                const zf = Math.min(...L.map((i) => pos[i * 3 + 2]).sort((a, b) => b - a).slice(0, 6)) - 0.012, zb = cargo[2] - 0.02, w = new Map();
                for (const i of L) for (let c = 0; c < 4; c++) if (/Hip|Pelvis|Waist|Spine/.test(Jr[ji[i * 4 + c]].name)) w.set(ji[i * 4 + c], (w.get(ji[i * 4 + c]) || 0) + jw[i * 4 + c]);
                const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), sw = top.reduce((a, t) => a + t[1], 0);
                for (let q = 0; q < N; q++) {
                    const a = q / N * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a), sq = (v) => Math.sign(v) * Math.sqrt(Math.abs(v));      // (seção de cantos redondos)
                    core.pos.push(sq(cx) * 0.092, y, (zf + zb) / 2 + sq(cz) * (zf - zb) / 2); core.nrm.push(cx, 0, cz); core.uv.push(uv[dark * 2], uv[dark * 2 + 1]);
                    for (let c = 0; c < 4; c++) { core.ji.push(top[c] ? top[c][0] : 0); core.jw.push(top[c] ? top[c][1] / sw : 0); }
                    if (r) { const p = base + r * N + q, n = base + r * N + (q + 1) % N; core.idx.push(p, p - N, n, n, p - N, n - N); }
                }
            }
        }
        pos = join(grow(pos, 3, from), core.pos); nrm = join(grow(nrm, 3, from), core.nrm); if (uv) uv = join(grow(uv, 2, from), core.uv);
        ji = join(grow(ji, 4, bind), core.ji); jw = join(grow(jw, 4, bind), core.jw); idx = new idx.constructor(out.filter((i) => i >= 0).concat(core.idx));
        console.log(`costuras: ${cut} triângulos soltos · miolo: ${core.idx.length / 3} triângulos`);
    }

    // 3. SAÍDA: o esqueleto ajustado (rotação de bind = a da referência girada pelo ajuste; posição = a junta na malha nova)
    const R = Jr.map((j, k) => M3.mul(pose.Q[k], j.R));
    const out = { asset: { version: '2.0', generator: 'dirty-money tools/glb_rig' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [], meshes: [], skins: [], accessors: [], bufferViews: [], buffers: [], materials: J.materials, textures: J.textures, images: [], samplers: J.samplers };
    const chunks = [];
    let off = 0;
    const pushView = (buf, target) => {
        const pad = (4 - (off % 4)) % 4;
        if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; }
        const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
        chunks.push(b);
        out.bufferViews.push(Object.assign({ buffer: 0, byteOffset: off, byteLength: b.length }, target ? { target } : {}));
        off += b.length;
        return out.bufferViews.length - 1;
    };
    const pushAcc = (arr, type, ct, target, extra = {}) => {
        const bv = pushView(arr, target), n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
        out.accessors.push(Object.assign({ bufferView: bv, componentType: ct, count: arr.length / n, type }, extra));
        return out.accessors.length - 1;
    };
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < nv; i++) for (let d = 0; d < 3; d++) { mn[d] = Math.min(mn[d], pos[i * 3 + d]); mx[d] = Math.max(mx[d], pos[i * 3 + d]); }
    const attrs = { POSITION: pushAcc(pos, 'VEC3', 5126, 34962, { min: mn, max: mx }), NORMAL: pushAcc(nrm, 'VEC3', 5126, 34962) };
    if (uv) attrs.TEXCOORD_0 = pushAcc(uv, 'VEC2', 5126, 34962);
    attrs.JOINTS_0 = pushAcc(ji, 'VEC4', 5121, 34962);
    attrs.WEIGHTS_0 = pushAcc(jw, 'VEC4', 5126, 34962);
    const ia = pushAcc(idx, 'SCALAR', idx instanceof Uint32Array ? 5125 : 5123, 34963);
    // nós: 0 = Armature (raiz), 1 = a malha, 2.. = as juntas (na ordem da referência)
    out.nodes.push({ name: 'Armature', children: [] }, { name: 'personagem', mesh: 0, skin: 0 });
    const nodeOf = (k) => 2 + k;
    Jr.forEach((j, k) => {
        const p = j.parent;
        let Rl, tl;
        if (p < 0) { Rl = R[k]; tl = jointsP[k]; }
        else { const Rp = R[p]; Rl = M3.mul(M3.T(Rp), R[k]); tl = M3.mv(M3.T(Rp), sub(jointsP[k], jointsP[p])); }
        out.nodes.push({ name: j.name, rotation: M3.toQ(Rl), translation: tl });
    });
    Jr.forEach((j, k) => {
        const kids = Jr.map((c, i) => (c.parent === k ? nodeOf(i) : -1)).filter((i) => i >= 0);
        if (kids.length) out.nodes[nodeOf(k)].children = kids;
        if (j.parent < 0) out.nodes[0].children.push(nodeOf(k));
    });
    out.nodes[0].children.push(1);
    const ibm = new Float32Array(nj * 16);
    Jr.forEach((j, k) => {          // inversa de [R | p] (coluna principal)
        const Rt = M3.T(R[k]), t = M3.mv(Rt, jointsP[k]).map((v) => -v), o = k * 16;
        for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) ibm[o + c * 4 + r] = Rt[r * 3 + c];
        ibm[o + 12] = t[0]; ibm[o + 13] = t[1]; ibm[o + 14] = t[2]; ibm[o + 15] = 1;
    });
    out.skins.push({ joints: Jr.map((_, k) => nodeOf(k)), inverseBindMatrices: pushAcc(ibm, 'MAT4', 5126), skeleton: 0 });
    out.meshes.push({ name: 'personagem', primitives: [{ attributes: attrs, indices: ia, material: prim.material || 0 }] });
    (J.images || []).forEach((im) => { const bytes = G.view(im.bufferView); const bv = pushView(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length)); out.images.push({ bufferView: bv, mimeType: im.mimeType, name: im.name }); });
    for (const k of Object.keys(out)) if (Array.isArray(out[k]) && !out[k].length) delete out[k];
    const bin = Buffer.concat(chunks), binPad = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
    out.buffers = [{ byteLength: binPad.length }];
    let js = Buffer.from(JSON.stringify(out), 'utf8');
    js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
    const head12 = Buffer.alloc(12); head12.writeUInt32LE(0x46546c67, 0); head12.writeUInt32LE(2, 4); head12.writeUInt32LE(12 + 8 + js.length + 8 + binPad.length, 8);
    const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
    const bh = Buffer.alloc(8); bh.writeUInt32LE(binPad.length, 0); bh.writeUInt32LE(0x004e4942, 4);
    fs.writeFileSync(outFile, Buffer.concat([head12, jh, js, bh, binPad]));
    console.log(`escrito: ${outFile} (${(fs.statSync(outFile).size / 1024).toFixed(0)} KB)`);
    if (previewFile) fs.writeFileSync(previewFile, JSON.stringify({ params: x, joints: Jr.map((j, k) => ({ name: j.name, p: jointsP[k] })) }));
}
main().catch((e) => { console.error(e); process.exit(1); });
