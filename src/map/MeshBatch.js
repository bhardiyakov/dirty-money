// ============================================================================
// MeshBatch — acumula quads no espaço de mundo e gera UMA malha mesclada.
// Cidade inteira = poucas malhas (1 por material) => poucos draw calls.
//
// Convenção dos cantos de um quad: A=TL, B=TR, C=BL, D=BR como vistos DE FORA
// da face (mesma ordem de índices do CreateGround do Babylon).
// UVs são calculadas em coordenadas de mundo pelo chamador (texturas contínuas).
// ============================================================================

class MeshBatch {
    constructor() {
        this.pos = [];
        this.nor = [];
        this.uv = [];
        this.col = [];
        this.idx = [];
    }

    get empty() { return !this.idx || (this.idx.length === 0 && !this._seg); }

    // DESPEJO (memória da carga): o lote empilha em arrays comuns (rápidos de empilhar, mas 8 bytes por número e folga de crescimento)
    // e o mundo inteiro fica nos lotes até o _flush — ~6 milhões de vértices vivos ao mesmo tempo, ~600 MB de arrays no pico da carga
    // (o celular de 4 GB morria na tela de carregamento). A cada SPILL vértices o que já foi empilhado vira pedaços Float32/Uint32
    // (menos da metade) e o empilhar recomeça; o build (ou quem precisa ler o lote inteiro: _unspill) emenda tudo, um lote por vez.
    static SPILL = 2048;                                                 // (a maioria dos ~1.100 lotes do mundo tem poucos milhares de vértices)
    _nv() { return (this._nv0 || 0) + this.pos.length / 3; }
    _spill() {
        const S = this._seg || (this._seg = { pos: [], nor: [], uv: [], col: [], idx: [], anc: [], nv: [] }), nv = this.pos.length / 3;
        S.pos.push(new Float32Array(this.pos)); S.nor.push(new Float32Array(this.nor)); S.uv.push(new Float32Array(this.uv)); S.col.push(new Float32Array(this.col));
        S.idx.push(new Uint32Array(this.idx));                              // (índices absolutos: contam os vértices dos pedaços anteriores)
        S.anc.push(this.anc ? new Float32Array(this.anc) : null);
        S.nv.push(nv);
        this._nv0 = (this._nv0 || 0) + nv;
        this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; if (this.anc) this.anc = [];
    }
    // Volta a arrays comuns com tudo (pedaços + o que está empilhando): o build e quem lê o lote inteiro (Speedway._split).
    _unspill() {
        const S = this._seg;
        if (!S) return;
        const cat = (k) => { const out = []; for (const a of S[k]) for (let i = 0; i < a.length; i++) out.push(a[i]); const t = this[k]; for (let i = 0; i < t.length; i++) out.push(t[i]); return out; };
        let anc = null;
        if (this.anc || S.anc.some(Boolean)) {
            anc = [];
            S.anc.forEach((a, i) => { if (a) for (let j = 0; j < a.length; j++) anc.push(a[j]); else for (let j = 0; j < S.nv[i]; j++) anc.push(NaN); });
            const tn = this.pos.length / 3;
            if (this.anc) for (let j = 0; j < this.anc.length; j++) anc.push(this.anc[j]); else for (let j = 0; j < tn; j++) anc.push(NaN);
        }
        this.pos = cat('pos'); this.nor = cat('nor'); this.uv = cat('uv'); this.col = cat('col'); this.idx = cat('idx'); this.anc = anc;
        this._seg = null; this._nv0 = 0;
    }

    // RELEVO (map/Relief.js): enquanto MeshBatch.anchor = { h } estiver posto, o que os construtores empilham é uma CONSTRUÇÃO — no build,
    // ela sobe `h` INTEIRA, rígida (nenhuma parede estica: a casa tem as proporções de sempre; o pé dela é resolvido por quem a constrói —
    // pilares e viga de borda, WorldBuilder._footing). Sem âncora, cada vértice sobe a altura do chão embaixo dele.
    static anchor = null;
    static _BARY = [[0.5, 0.5], [0, 0.5], [0.5, 0], [1 / 3, 1 / 3], [2 / 3, 1 / 6], [1 / 6, 2 / 3], [1 / 6, 1 / 6], [0.25, 0.75], [0.75, 0], [0, 0.25]];
    _anc(n) {
        const A = MeshBatch.anchor;
        if (!A && !this.anc) return;
        if (!this.anc) this.anc = new Array(this.pos.length / 3 - n).fill(NaN);
        for (let k = 0; k < n; k++) this.anc.push(A ? A.h : NaN);
    }

    // a,b,c,d: [x,y,z] | n: normal | uvs: [[u,v] x4] | color: [r,g,b] opcional (vertex color).
    // color: [r,g,b] para os 4 cantos, ou [[r,g,b] x4] (um por canto A,B,C,D) para degradês (sombreado do relevo).
    quad(a, b, c, d, n, uvs, color = [1, 1, 1]) {
        if (this.pos.length >= MeshBatch.SPILL * 3) this._spill();
        const base = this._nv();
        const per = Array.isArray(color[0]);
        // (sem `for (const p of [a, b, c, d])`: o array e o iterador eram lixo a cada quad — milhares por pedaço de terreno)
        this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
        this._anc(4);
        for (let k = 0; k < 4; k++) {
            this.nor.push(n[0], n[1], n[2]);
            const c4 = per ? color[k] : color;
            this.col.push(c4[0], c4[1], c4[2], c4.length > 3 ? c4[3] : 1);
            this.uv.push(uvs[k][0], uvs[k][1]);
        }
        this.idx.push(base + 3, base + 1, base, base + 2, base + 3, base);
    }

    // Triângulo orientado: a face visível aponta para `n` (troca b/c se preciso). uvs: [[u,v] x3]. color: [r,g,b(,a)] ou uma por vértice.
    tri(a, b, c, n, uvs, color = [1, 1, 1]) {
        const cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
        const cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
        const cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        const facing = -(cx * n[0] + cy * n[1] + cz * n[2]);          // a face visível tem normal = -cross(b-a, c-a)
        const per = Array.isArray(color[0]);
        if (facing < 0) { [b, c] = [c, b]; uvs = [uvs[0], uvs[2], uvs[1]]; if (per) color = [color[0], color[2], color[1]]; }
        if (this.pos.length >= MeshBatch.SPILL * 3) this._spill();
        const base = this._nv();
        this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        this._anc(3);
        for (let k = 0; k < 3; k++) {
            const ck = per ? color[k] : color;
            this.nor.push(n[0], n[1], n[2]);
            this.col.push(ck[0], ck[1], ck[2], ck.length > 3 ? ck[3] : 1);
            this.uv.push(uvs[k][0], uvs[k][1]);
        }
        this.idx.push(base, base + 1, base + 2);
    }

    // A strip of ground: rows of points { p: [x, y, z], uv, tone (grey vertex colour) }, from left to right, each row joined to the next one.
    sheet(rows) {
        if (this.pos.length >= MeshBatch.SPILL * 3) this._spill();
        const base = this._nv(), m = rows[0].length;
        for (const row of rows) for (const { p, uv, tone, alpha = 1 } of row) { this.pos.push(p[0], p[1], p[2]); this.nor.push(0, 1, 0); this.col.push(tone, tone, tone, alpha); this.uv.push(uv[0], uv[1]); }
        this._anc(rows.length * m);
        for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i + 1 < m; i++) { const a = base + k * m + i; this.idx.push(a, a + 1, a + m + 1, a, a + m + 1, a + m); }
    }

    // Face de cima. uvFn(x, z) -> [u, v] (em unidades de tile).
    // turned: split from (x0, z0) to (x1, z1) instead of from (x0, z1) to (x1, z0).
    top(x0, z0, x1, z1, y, uvFn, color, turned = false) {
        if (turned) {
            const c = color && Array.isArray(color[0]) ? [color[1], color[3], color[0], color[2]] : color;
            this.quad([x1, y, z1], [x1, y, z0], [x0, y, z1], [x0, y, z0], [0, 1, 0], [uvFn(x1, z1), uvFn(x1, z0), uvFn(x0, z1), uvFn(x0, z0)], c);
            return;
        }
        this.quad(
            [x0, y, z1], [x1, y, z1], [x0, y, z0], [x1, y, z0], [0, 1, 0],
            [uvFn(x0, z1), uvFn(x1, z1), uvFn(x0, z0), uvFn(x1, z0)], color
        );
    }

    // Quatro paredes de um prisma de y0 a y1. uvFn(s, y, face) -> [u, v],
    // onde s = distância ao longo da parede, crescendo para a direita de quem olha de fora. skip: as faces que ninguém vê ('nsew').
    walls(x0, z0, x1, z1, y0, y1, uvFn, color, skip = '') {
        // Norte (z = z1, normal +z): a direita de quem olha é -x.
        if (!skip.includes('n')) this.quad([x1, y1, z1], [x0, y1, z1], [x1, y0, z1], [x0, y0, z1], [0, 0, 1],
            [uvFn(0, y1, 'n'), uvFn(x1 - x0, y1, 'n'), uvFn(0, y0, 'n'), uvFn(x1 - x0, y0, 'n')], color);
        // Sul (z = z0, normal -z): direita = +x.
        if (!skip.includes('s')) this.quad([x0, y1, z0], [x1, y1, z0], [x0, y0, z0], [x1, y0, z0], [0, 0, -1],
            [uvFn(0, y1, 's'), uvFn(x1 - x0, y1, 's'), uvFn(0, y0, 's'), uvFn(x1 - x0, y0, 's')], color);
        // Leste (x = x1, normal +x): direita = +z.
        if (!skip.includes('e')) this.quad([x1, y1, z0], [x1, y1, z1], [x1, y0, z0], [x1, y0, z1], [1, 0, 0],
            [uvFn(0, y1, 'e'), uvFn(z1 - z0, y1, 'e'), uvFn(0, y0, 'e'), uvFn(z1 - z0, y0, 'e')], color);
        // Oeste (x = x0, normal -x): direita = -z.
        if (!skip.includes('w')) this.quad([x0, y1, z1], [x0, y1, z0], [x0, y0, z1], [x0, y0, z0], [-1, 0, 0],
            [uvFn(0, y1, 'w'), uvFn(z1 - z0, y1, 'w'), uvFn(0, y0, 'w'), uvFn(z1 - z0, y0, 'w')], color);
    }

    // Caixa (topo + paredes) com UVs triviais — para peças de cor sólida. skip: as faces encostadas em outra peça ('t' = topo, 'nsew').
    solid(x0, z0, x1, z1, y0, y1, color, skip = '') {
        const uv0 = () => [0, 0];
        if (!skip.includes('t')) this.top(x0, z0, x1, z1, y1, uv0, color);
        this.walls(x0, z0, x1, z1, y0, y1, uv0, color, skip);
    }

    // Cilindro em pé (caixa-d'água, tambor): `seg` faces laterais com a normal de cada uma e a tampa em leque. UVs triviais.
    cyl(cx, cz, r, y0, y1, color, seg = 8) {
        const uv = [[0, 0], [0, 0], [0, 0], [0, 0]], P = [], rim = [];
        for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; P.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r, a]); }
        for (let i = 0; i < seg; i++) {
            const [ax, az] = P[i], [bx, bz] = P[i + 1], m = (P[i][2] + P[i + 1][2]) / 2, n = [Math.cos(m), 0, Math.sin(m)];
            // (de fora: A = P[i], B = P[i + 1] — a ordem do quad que a face de fora mostra)
            this.quad([ax, y1, az], [bx, y1, bz], [ax, y0, az], [bx, y0, bz], n, uv, color);
            rim.push([ax, y1, az]);
        }
        this._cap(rim, [0, 1, 0], color);
    }

    // Tampa: um polígono convexo em leque a partir do 1º canto — um vértice por canto (triângulos soltos do centro eram três).
    _cap(P, n, color) {
        if (this.pos.length >= MeshBatch.SPILL * 3) this._spill();
        const base = this._nv(), [a, b, c] = P;
        const cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        const keep = -(cx * n[0] + cy * n[1] + cz * n[2]) >= 0;
        for (const p of P) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(color[0], color[1], color[2], color.length > 3 ? color[3] : 1); this.uv.push(0, 0); }
        this._anc(P.length);
        for (let i = 1; i < P.length - 1; i++) if (keep) this.idx.push(base, base + i, base + i + 1); else this.idx.push(base, base + i + 1, base + i);
    }

    // Polygon of ground at height y: the points P ([x, z]) once each and its triangles T (PolyKit.triangulate: all the same way round).
    // tone: vertex colour (grey).
    ground(P, T, y, uv, tone = 1) {
        if (!T.length) return;
        if (this.pos.length >= MeshBatch.SPILL * 3) this._spill();
        const base = this._nv(), [a, b, c] = T[0].map((i) => P[i]), up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) <= 0;
        for (const p of P) { const t = uv(p[0], p[1]); this.pos.push(p[0], y, p[1]); this.nor.push(0, 1, 0); this.col.push(tone, tone, tone, 1); this.uv.push(t[0], t[1]); }
        this._anc(P.length);
        for (const [i, j, k] of T) if (up) this.idx.push(base + i, base + j, base + k); else this.idx.push(base + i, base + k, base + j);
    }

    // Tubo (tronco de cone) de `a` a `b` ([x, y, z]), raio r0 → r1, `seg` faces (sem tampas): poste, braço curvo, haste.
    tube(a, b, r0, r1, color, seg = 6) {
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1, d = [dx / L, dy / L, dz / L];
        const h = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        let u = [d[1] * h[2] - d[2] * h[1], d[2] * h[0] - d[0] * h[2], d[0] * h[1] - d[1] * h[0]];
        const ul = Math.hypot(u[0], u[1], u[2]); u = [u[0] / ul, u[1] / ul, u[2] / ul];
        const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], uv3 = [[0, 0], [0, 0], [0, 0]];
        const ring = (c, r, t) => [c[0] + (u[0] * Math.cos(t) + v[0] * Math.sin(t)) * r, c[1] + (u[1] * Math.cos(t) + v[1] * Math.sin(t)) * r, c[2] + (u[2] * Math.cos(t) + v[2] * Math.sin(t)) * r];
        for (let i = 0; i < seg; i++) {
            const t0 = i / seg * Math.PI * 2, t1 = (i + 1) / seg * Math.PI * 2, tm = (t0 + t1) / 2;
            const n = [u[0] * Math.cos(tm) + v[0] * Math.sin(tm), u[1] * Math.cos(tm) + v[1] * Math.sin(tm), u[2] * Math.cos(tm) + v[2] * Math.sin(tm)];
            const A = ring(a, r0, t0), B = ring(a, r0, t1), C = ring(b, r1, t1), D = ring(b, r1, t0);
            this._side(A, B, C, D, n, color);
        }
    }

    // Um lado do tubo: o quadrilátero A-B-C-D (dois triângulos A-B-C e A-C-D) com 4 vértices — a diagonal A-C compartilhada. Antes eram
    // dois tri() soltos (6 vértices): o mesmo desenho com um terço a menos de vértices na placa. Virado para `n`, como o tri().
    _side(A, B, C, D, n, color) {
        const cx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]);
        const cy = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
        const cz = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
        if (this.pos.length >= MeshBatch.SPILL * 3) this._spill();
        const keep = -(cx * n[0] + cy * n[1] + cz * n[2]) >= 0, base = this._nv();
        this.pos.push(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2], D[0], D[1], D[2]);
        this._anc(4);
        for (let k = 0; k < 4; k++) { this.nor.push(n[0], n[1], n[2]); this.col.push(color[0], color[1], color[2], color.length > 3 ? color[3] : 1); this.uv.push(0, 0); }
        if (keep) this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        else this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }

    // Caixa girada no chão: centro (cx, cz), eixo (ux, uz) unitário, meio-comprimento hl e meia-largura hw na base (y0) e
    // hl1/hw1 no topo (y1) — o topo menor faz o chanfro (cabeçote de luminária, caixa de semáforo). bottom: desenha a face de baixo.
    obox(cx, cz, ux, uz, hl, hw, y0, y1, color, hl1 = hl, hw1 = hw, bottom = false) {
        const px = -uz, pz = ux;
        const P = (l, w, y) => [cx + ux * l + px * w, y, cz + uz * l + pz * w];
        const b = [P(-hl, -hw, y0), P(hl, -hw, y0), P(hl, hw, y0), P(-hl, hw, y0)], t = [P(-hl1, -hw1, y1), P(hl1, -hw1, y1), P(hl1, hw1, y1), P(-hl1, hw1, y1)];
        const face = (q, n) => this._side(q[0], q[1], q[2], q[3], n, color);
        face(t, [0, 1, 0]);
        if (bottom) face(b, [0, -1, 0]);
        const N = [[-px, 0, -pz], [ux, 0, uz], [px, 0, pz], [-ux, 0, -uz]];      // lados: -w, +l, +w, -l
        face([b[0], b[1], t[1], t[0]], N[0]); face([b[1], b[2], t[2], t[1]], N[1]); face([b[2], b[3], t[3], t[2]], N[2]); face([b[3], b[0], t[0], t[3]], N[3]);
    }

    // Cria a malha no Babylon (já em coordenadas de mundo; transform congelado).
    // alwaysActive: false para malhas por pedaço (o frustum descarta as que estão fora da tela).
    // Subdivide os triângulos de CHÃO (deitados, sem âncora) maiores que `max` m onde o relevo varia: o piso passa a seguir a encosta.
    // A decisão é POR ARESTA (só dos dois vértices dela): a aresta maior que `max` em que o relevo foge da reta (amostras a 1/4, 1/2 e 3/4)
    // é partida ao meio — e o vizinho que divide a mesma aresta decide igual: sem "T" (o vértice novo de um lado e a aresta reta do
    // outro abriam frestas no chão, por onde aparecia o mar). Relevo que foge só no MIOLO (arestas retas): leque no centro, que não
    // mexe nas arestas. Antes eram 4 amostras por triângulo e a divisão em 4 — triângulo grande liso por cima de estrada cortada no
    // morro, e frestas entre os vizinhos.
    // fine: chão rente a outro (a pista em cima do terreno) — a aresta curta também segue o relevo de perto (5 cm).
    _tessellate(max, fine = false) {
        const P = this.pos, N = this.nor, U = this.uv, C = this.col, A = this.anc, I = this.idx, out = [], R = Relief;
        const mids = new Map();
        const mid = (a, b) => {
            const key = a < b ? a * 4194304 + b : b * 4194304 + a;
            let v = mids.get(key);
            if (v !== undefined) return v;
            v = P.length / 3;
            for (let k = 0; k < 3; k++) { P.push((P[a * 3 + k] + P[b * 3 + k]) / 2); N.push(N[a * 3 + k]); }
            U.push((U[a * 2] + U[b * 2]) / 2, (U[a * 2 + 1] + U[b * 2 + 1]) / 2);
            for (let k = 0; k < 4; k++) C.push((C[a * 4 + k] + C[b * 4 + k]) / 2);
            if (A) A.push(NaN);
            mids.set(key, v);
            return v;
        };
        const cen = (a, b, c) => {
            const v = P.length / 3;
            for (let k = 0; k < 3; k++) { P.push((P[a * 3 + k] + P[b * 3 + k] + P[c * 3 + k]) / 3); N.push(N[a * 3 + k]); }
            U.push((U[a * 2] + U[b * 2] + U[c * 2]) / 3, (U[a * 2 + 1] + U[b * 2 + 1] + U[c * 2 + 1]) / 3);
            for (let k = 0; k < 4; k++) C.push((C[a * 4 + k] + C[b * 4 + k] + C[c * 4 + k]) / 3);
            if (A) A.push(NaN);
            return v;
        };
        // a aresta (a, b) precisa ser partida? (só depende dela: comprimento e o relevo ao longo)
        const ecache = new Map();
        const split = (a, b) => {
            const key = a < b ? a * 4194304 + b : b * 4194304 + a;
            let r = ecache.get(key);
            if (r !== undefined) return r;
            const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2];
            r = false;
            // (na encosta íngreme — serra, morro da favela — a aresta curta ainda cortava o relevo em até ~1 m: o chão desenhado ficava
            // acima dos pés de quem anda nele, e as pessoas pareciam afundadas. Aresta de até max/3 também parte se ela foge mais de 0,2 m.)
            const len = Math.hypot(bx - ax, bz - az), tol = len > max ? 0.05 : len > max / 3 ? (fine ? 0.05 : 0.2) : Infinity;
            if (tol < Infinity) {
                const ha = R.at(ax, az), hb = R.at(bx, bz);
                for (const t of [0.25, 0.5, 0.75]) if (Math.abs(R.at(ax + (bx - ax) * t, az + (bz - az) * t) - (ha + (hb - ha) * t)) > tol) { r = true; break; }
            }
            ecache.set(key, r);
            return r;
        };
        const stack = [];
        for (let t = 0; t < I.length; t += 3) stack.push(I[t], I[t + 1], I[t + 2], 0);
        while (stack.length) {
            const d = stack.pop(), c = stack.pop(), b = stack.pop(), a = stack.pop();
            const ay = P[a * 3 + 1], by = P[b * 3 + 1], cy = P[c * 3 + 1];
            const flat = Math.abs(ay - by) < 0.3 && Math.abs(ay - cy) < 0.3 && N[a * 3 + 1] > 0.85 && !(A && (A[a] === A[a] || A[b] === A[b] || A[c] === A[c]));
            if (!flat || d > 10) { out.push(a, b, c); continue; }
            const sab = split(a, b), sbc = split(b, c), sca = split(c, a), n = sab + sbc + sca;
            if (n === 3) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); stack.push(a, ab, ca, d + 1, ab, b, bc, d + 1, ca, bc, c, d + 1, ab, bc, ca, d + 1); continue; }
            if (n === 2) {                                                    // duas arestas: o canto entre elas fica num triângulo; o resto, dois
                const [p, q, r] = !sab ? [c, a, b] : !sbc ? [a, b, c] : [b, c, a];      // (q-r: a aresta que NÃO parte; p: o vértice oposto)
                const m1 = mid(r, p), m2 = mid(p, q);
                stack.push(p, m2, m1, d + 1, m2, q, r, d + 1, m2, r, m1, d + 1);
                continue;
            }
            if (n === 1) {                                                    // uma aresta: dois triângulos a partir do meio dela
                const [p, q, r] = sab ? [a, b, c] : sbc ? [b, c, a] : [c, a, b];       // (p-q parte; r: o oposto)
                const m = mid(p, q);
                stack.push(p, m, r, d + 1, m, q, r, d + 1);
                continue;
            }
            // nenhuma aresta parte: relevo fugindo no miolo de um triângulo grande → leque no centro
            const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2], cx = P[c * 3], cz = P[c * 3 + 2];
            const e = Math.max(Math.hypot(bx - ax, bz - az), Math.hypot(cx - bx, cz - bz), Math.hypot(ax - cx, az - cz));
            if (e > max * 1.5) {
                const ha = R.at(ax, az), hb = R.at(bx, bz), hc = R.at(cx, cz);
                let dev = 0;
                for (const [wa, wb] of MeshBatch._BARY) { const wc = 1 - wa - wb; dev = Math.max(dev, Math.abs(R.at(ax * wa + bx * wb + cx * wc, az * wa + bz * wb + cz * wc) - (ha * wa + hb * wb + hc * wc))); }
                if (dev > 0.05) { const g = cen(a, b, c); stack.push(a, b, g, d + 1, b, c, g, d + 1, c, a, g, d + 1); continue; }
            }
            out.push(a, b, c);
        }
        this.idx = out;
    }
    // Sobe cada vértice a altura do chão (ou, numa construção ancorada, toda ela por igual — ver anchor).
    // clamp(x, z, h) → h: ajusta a altura de cada vértice (o terreno, embaixo das pistas: TerrainBuilder.underPavement)
    _relief(clamp = null, fine = false) {
        const steps = this._reliefSteps(clamp, Infinity, fine);
        while (!steps.next().done);
    }
    // The same in steps (generator, `per` vertices a step): the terrain lays a chunk's ground over frames, then build(…, { relief: false }).
    *reliefSteps(clamp = null, per = 1500) {
        if (this.empty || typeof Relief === 'undefined' || !Relief.on) return;
        this._unspill();
        yield;
        yield* this._reliefSteps(clamp, per);
    }
    *_reliefSteps(clamp, per, fine = false) {
        const R = Relief, P = this.pos, A = this.anc, N = this.nor;
        this._tessellate(Config.relief.tess, fine);
        yield;
        for (let v = 0, n = P.length / 3; v < n; v++) {
            if (v && v % per === 0) yield;
            const fixed = A && A[v] === A[v];
            let h = fixed ? A[v] : R.ground(P[v * 3], P[v * 3 + 2]);      // (só o terreno: o tabuleiro das pontes é construído na altura dele)
            if (!fixed && N[v * 3 + 1] > 0.85) R.tilt(N, v * 3, P[v * 3], P[v * 3 + 2]);      // (what lies on the slope faces the sun as the slope does)
            if (clamp) h = clamp(P[v * 3], P[v * 3 + 2], h);
            P[v * 3 + 1] += h;
        }
    }

    // uvs = false: sem coordenada de textura (os materiais de cor sólida — acabamentos, postes, plantas — não usam: 8 dos 48 bytes de cada
    // vértice a menos na placa de vídeo).
    build(name, scene, material, { vertexColors = false, receiveShadows = true, alwaysActive = true, relief = false, clamp = null, uvs = true, fine = false } = {}) {
        if (this.empty) return null;
        this._unspill();
        if (relief && typeof Relief !== 'undefined' && Relief.on) this._relief(clamp, fine);
        this.anc = null;
        if (typeof GroundLift !== 'undefined' && name.startsWith('world_')) GroundLift.stamp(name, this.pos, this.idx);      // (a altura do chão desenhado: Relief.floor)
        const mesh = new BABYLON.Mesh(name, scene);
        const vd = new BABYLON.VertexData();
        // Arrays tipados (Float32/Uint16|32): metade da memória dos arrays comuns de doubles, e a malha guarda ESTA cópia (o batch
        // passa a apontar para ela — nada duplicado). O que não é usado (cor) é descartado.
        this.pos = new Float32Array(this.pos); this.nor = new Float32Array(this.nor); this.uv = new Float32Array(this.uv);
        this.idx = this.pos.length / 3 > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx);
        if (vertexColors) this.col = new Float32Array(this.col); else this.col = null;
        if (!uvs) this.uv = null;
        // MUNDO ESTÁTICO ('world_…' e o autódromo): normal e cor em 8 bits normalizados (4 + 4 bytes em vez de 12 + 16 — o vértice cai de 40 para
        // 20 bytes na placa e na RAM; no celular a placa É a RAM). A diferença não aparece: 1/127 na normal, 1/255 na cor. Só o mundo:
        // quem reescreve vértices na CPU (bichos, pássaros, poças) continua em float.
        if (MeshBatch.compact && /^(world|speedway)_/.test(name) && this._compactTo(mesh)) return this._finish(mesh, material, vertexColors, receiveShadows, alwaysActive);
        vd.positions = this.pos;
        vd.indices = this.idx;
        vd.normals = this.nor;
        if (this.uv) vd.uvs = this.uv;
        if (this.col) vd.colors = this.col;
        vd.applyToMesh(mesh);
        return this._finish(mesh, material, vertexColors, receiveShadows, alwaysActive);
    }
    _finish(mesh, material, vertexColors, receiveShadows, alwaysActive) {
        mesh.material = material;
        mesh.useVertexColors = vertexColors;
        mesh.receiveShadows = receiveShadows;
        mesh.isPickable = false;
        mesh.alwaysSelectAsActiveMesh = alwaysActive;   // malha gigante: dispensa culling por frame.
        mesh.freezeWorldMatrix();
        return mesh;
    }
    // Normal e cor (RGBA) de uma malha parada em 8 bits normalizados: 8 bytes por vértice em vez de 28 (Wires e FarProxy também usam).
    static fits(C) { for (let i = 0; i < C.length; i++) if (!(C[i] >= 0 && C[i] <= 1.0001)) return false; return true; }
    static pack(mesh, N, C) {
        const eng = mesh.getScene().getEngine(), VB = BABYLON.VertexBuffer, n = N.length / 3, nb = new Int8Array(n * 4);
        for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) nb[v * 4 + k] = Math.round(Math.max(-1, Math.min(1, N[v * 3 + k])) * 127);
        mesh.setVerticesBuffer(new VB(eng, nb, VB.NormalKind, false, false, 4, false, 0, 3, VB.BYTE, true, true));
        if (!C) return;
        const cb = new Uint8Array(n * 4);
        for (let i = 0; i < cb.length; i++) cb[i] = Math.round(Math.min(1, C[i]) * 255);
        mesh.setVerticesBuffer(new VB(eng, cb, VB.ColorKind, false, false, 4, false, 0, 4, VB.UNSIGNED_BYTE, true, true));
    }
    // Vértices compactos (ver build). false = alguma cor fora de 0..1 (não cabe em 8 bits): fica em float.
    _compactTo(mesh) {
        const C = this.col;
        if (C && !MeshBatch.fits(C)) return false;
        const eng = mesh.getScene().getEngine(), VB = BABYLON.VertexBuffer, n = this.pos.length / 3;
        // POSIÇÃO em 16 bits (acabamentos e lojas: peças soltas, sem emenda com o vizinho): o pedaço guarda o centro e a meia-extensão
        // na matriz da malha e o vértice vai como inteiro normalizado (−1..1 — a placa converte sozinha, nenhum shader muda): 8 bytes em
        // vez de 12, erro ≤ 2,4 mm com meia-extensão até 80 u (o pedaço de 64/128 u). Fora disso, float.
        if (!this._quantTo(mesh, eng, n)) mesh.setVerticesData(VB.PositionKind, this.pos, false, 3);
        MeshBatch.pack(mesh, this.nor, C);
        if (this.uv) mesh.setVerticesData(VB.UVKind, this.uv, false, 2);
        mesh.setIndices(this.idx, n);
        return true;
    }
    _quantTo(mesh, eng, n) {
        if (!MeshBatch.quantize || !/^world_(trim|shop)/.test(mesh.name) || !n) return false;
        const P = this.pos, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) { const x = P[v * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
        const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2), h = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 0.002) / 2;
        if (h > 80) return false;      // (escala UNIFORME: a normal não muda e o shader não precisa da inversa-transposta)
        const q = new Int16Array(n * 4);
        for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) q[v * 4 + k] = Math.round((P[v * 3 + k] - c[k]) / h * 32767);
        const VB = BABYLON.VertexBuffer;
        mesh.setVerticesBuffer(new VB(eng, q, VB.PositionKind, false, false, 8, false, 0, 3, VB.SHORT, true, true));
        mesh.position.set(c[0], c[1], c[2]); mesh.scaling.set(h, h, h);
        return true;
    }
    // Depois da carga (Game._releaseStatic): o mundo estático já está na placa — a cópia dos vértices e índices na RAM (a do Babylon e a
    // deste lote) sai. Só malhas paradas (matriz congelada, sem esqueleto) cujos buffers não são atualizáveis; a geometria inteira, só se
    // TODAS as malhas que a usam são assim. Devolve os bytes soltos.
    static releaseStatic(scene) {
        const uses = new Map();
        for (const m of scene.meshes) {
            const g = m.geometry;
            if (!g) continue;
            const ok = m.isWorldMatrixFrozen && !m.skeleton && !m.morphTargetManager && !m._dmKeepData;
            uses.set(g, (uses.get(g) !== false) && ok);
        }
        let bytes = 0;
        for (const [g, ok] of uses) {
            if (!ok || g._dmReleased) continue;
            // (os buffers de instâncias — as matrizes das árvores e das peças repetidas — e os atualizáveis ficam: o Babylon os reescreve)
            const bufs = g.getVerticesDataKinds().map((k) => g.getVertexBuffer(k)).filter((vb) => vb && !vb.isUpdatable() && !vb.getIsInstanced());
            for (const vb of bufs) { const B = vb._buffer; if (B && B._data && !B._dmKeep && !B.isUpdatable()) { bytes += B._data.byteLength || B._data.length * 8; B._data = null; } }
            if (g._indices && g._indices.length && g._indexBuffer) {
                bytes += g._indices.byteLength || g._indices.length * 8;
                g._totalIndices = g._indices.length;                                  // (getTotalIndices continua certo sem o array)
                g._indices = [];
            }
            g._dmReleased = true;
        }
        return bytes;
    }
}
MeshBatch.quantize = !(typeof location !== 'undefined' && /[?&]quant=0\b/.test(location.search));      // `?quant=0`: posição em float
MeshBatch.compact = !(typeof location !== 'undefined' && /[?&]compacto=0\b/.test(location.search));      // `?compacto=0`: vértices em float, para comparar

// ============================================================================
// PropInstances — peças REPETIDAS (antenas, ar-condicionados…) como INSTÂNCIAS: cada tipo é montado UMA vez num MeshBatch, na origem
// (make(b)), e cada cópia é só uma matriz (64 bytes) — giro em Y, escala e posição. build() faz uma malha por tipo × pedaço do mapa
// (Config.world.trimChunk: o recorte por câmera continua valendo), com o material de cor sólida e projetando sombra.
//   const I = new PropInstances(); I.add('ac', (b) => …, x, y, z, giro, escala); …; I.build(W, 'favela');
// ============================================================================
class PropInstances {
    constructor() { this.kinds = new Map(); }
    add(key, make, x, y, z, yaw = 0, s = 1) {
        let K = this.kinds.get(key);
        if (!K) this.kinds.set(key, K = { make, list: [] });
        K.list.push(x, y, z, yaw, s);
    }
    get count() { let n = 0; for (const K of this.kinds.values()) n += K.list.length / 5; return n; }
    build(W, name, material = W.mats.solid) {
        const C = Config.world.trimChunk || 64;
        let meshes = 0;
        for (const [key, K] of this.kinds) {
            const L = K.list, cells = new Map();
            for (let i = 0; i < L.length; i += 5) {
                const c = Math.floor(L[i] / C) + ',' + Math.floor(L[i + 2] / C);
                let g = cells.get(c);
                if (!g) cells.set(c, g = []);
                g.push(i);
            }
            for (const [c, ids] of cells) {
                const tb = new MeshBatch();
                K.make(tb);
                const mesh = tb.build(`world_${name}_${key}@${c}`, W.scene, material, { vertexColors: true, relief: false, alwaysActive: false, receiveShadows: true, uvs: false });
                if (!mesh) continue;
                const M = new Float32Array(ids.length * 16);
                ids.forEach((i, j) => {
                    const cy = Math.cos(L[i + 3]) * L[i + 4], sy = Math.sin(L[i + 3]) * L[i + 4], o = j * 16;
                    M[o] = cy; M[o + 2] = -sy; M[o + 5] = L[i + 4]; M[o + 8] = sy; M[o + 10] = cy;      // (+Z do modelo vira (sen giro, cos giro))
                    M[o + 12] = L[i]; M[o + 13] = L[i + 1]; M[o + 14] = L[i + 2]; M[o + 15] = 1;
                });
                mesh.thinInstanceSetBuffer('matrix', M, 16, true);
                mesh.thinInstanceRefreshBoundingInfo(false);
                mesh.unfreezeWorldMatrix(); mesh.freezeWorldMatrix();
                W.meshes.push(mesh);
                if (W.shadow && Config.perf.trimShadow !== false) W.shadow.addShadowCaster(mesh);
                meshes++;
            }
        }
        this.kinds.clear();
        return meshes;
    }
    // ASSADAS no lote `key` do pedaço (W._batch: o acabamento — mesmo material sólido de cor por vértice): cada peça entra já girada,
    // escalada e no lugar, na malha que o pedaço já desenha. Antes cada tipo era uma malha instanciada por pedaço (na favela: antenas
    // brancas, azuis, de parede e ar-condicionados — 4 desenhos por pedaço, ~32 na tela, e mais 4 no mapa de sombras). A altura já
    // vem pronta (y de quem chamou): âncora 0, o relevo não soma de novo.
    bake(W, key = 'trim') {
        let n = 0;
        for (const [, K] of this.kinds) {
            const tb = new MeshBatch();
            K.make(tb);
            tb._unspill();
            const P = tb.pos, N = tb.nor, Co = tb.col, I = tb.idx, nv = P.length / 3, L = K.list, hasCol = Co.length >= nv * 4;
            for (let i = 0; i < L.length; i += 5) {
                const x = L[i], y = L[i + 1], z = L[i + 2], cy = Math.cos(L[i + 3]), sy = Math.sin(L[i + 3]), s = L[i + 4];
                const b = W._batch(key, x, z);
                if (b.pos.length >= MeshBatch.SPILL * 3) b._spill();
                const base = b._nv(), prev = MeshBatch.anchor;
                for (let v = 0; v < nv; v++) {
                    const px = P[v * 3] * s, py = P[v * 3 + 1] * s, pz = P[v * 3 + 2] * s, nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
                    // (a mesma matriz do build: +Z do modelo vira (sen giro, cos giro))
                    b.pos.push(x + px * cy + pz * sy, y + py, z - px * sy + pz * cy);
                    b.nor.push(nx * cy + nz * sy, ny, -nx * sy + nz * cy);
                    b.uv.push(0, 0);
                    if (hasCol) b.col.push(Co[v * 4], Co[v * 4 + 1], Co[v * 4 + 2], Co[v * 4 + 3]); else b.col.push(1, 1, 1, 1);
                }
                for (let j = 0; j < I.length; j++) b.idx.push(I[j] + base);
                MeshBatch.anchor = { h: 0 }; b._anc(nv); MeshBatch.anchor = prev;
                n++;
            }
        }
        this.kinds.clear();
        return n;
    }
}
