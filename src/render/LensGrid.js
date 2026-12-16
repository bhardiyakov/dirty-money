// ============================================================================
// LensGrid — LENTES ACESAS EM 3D (semáforo): uma cúpula achatada que sai da frente da caixa, na cor do sinal, sem luz da cena
// (brilha igual de dia e de noite). Uma malha por região de 128 m com instâncias (matriz + cor), como a GlowGrid: só as regiões
// à vista vão para a GPU. Substitui o brilho chapado (um quadrado de luz em pé), que de lado virava um risco.
// A mesma interface da GlowGrid que TrafficSignals usa: alloc(x, z) → h, place(h, ...), color(h, r, g, b, a), flush(), seal().
// ============================================================================

class LensGrid {
    static template(scene) {
        if (LensGrid._vd) return LensGrid._vd;
        // cúpula LEVE virada para +Z (a frente), raio 1 e profundidade 0,55: 12 lados, um anel no meio e a ponta — 36 triângulos (as
        // ~1.200 lentes à vista no centro: uma esfera da Babylon, ~85 triângulos, somava 100 mil triângulos no quadro)
        const S = 12, P = [], Nn = [], I = [], C = [], ring = [[1, 0], [0.72, 0.38]];
        const put = (x, y, z, nx, ny, nz) => { P.push(x, y, z); const l = Math.hypot(nx, ny, nz) || 1; Nn.push(nx / l, ny / l, nz / l); const k = 0.45 + 0.55 * Math.pow(Math.max(0, nz / l), 1.5); C.push(k, k, k, 1); };
        for (const [r, z] of ring) for (let i = 0; i < S; i++) { const a = (i / S) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); put(c * r, s * r, z * 0.55, c * (1 - z), s * (1 - z), z + 0.2); }
        put(0, 0, 0.55, 0, 0, 1);
        for (let i = 0; i < S; i++) { const j = (i + 1) % S; I.push(i, j, S + i, j, S + j, S + i, S + i, S + j, 2 * S); }
        const vd = new BABYLON.VertexData();
        vd.positions = P; vd.normals = Nn; vd.indices = I; vd.colors = C;
        LensGrid._vd = vd;
        return LensGrid._vd;
    }

    constructor(scene, name, xzs, cell = Config.world.detailChunk) {
        this.cell = cell;
        const count = new Map();
        for (const [x, z] of xzs) { const k = this._key(x, z); count.set(k, (count.get(k) || 0) + 1); }
        const mat = new BABYLON.StandardMaterial(name + 'Mat', scene);
        mat.disableLighting = true;                       // (a cor da instância, pura: a lente acesa não escurece à noite nem na sombra)
        mat.emissiveColor = new BABYLON.Color3(1, 1, 1);
        mat.diffuseColor = new BABYLON.Color3(0, 0, 0);
        mat.specularColor = new BABYLON.Color3(0, 0, 0);
        mat.backFaceCulling = false;                      // (a cúpula é aberta atrás — encostada na caixa)
        LensGrid._cutPlugin(mat);
        this.material = mat;
        const vd = LensGrid.template(scene);
        this.batches = [];
        this._byKey = new Map();
        for (const [k, n] of count) {
            const m = new BABYLON.Mesh(`${name}@${k}`, scene);
            vd.applyToMesh(m);
            m.material = mat;
            m.isPickable = false;
            m.receiveShadows = false;
            const b = { mesh: m, n: 0, M: new Float32Array(n * 16), C: new Float32Array(n * 4), box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] };
            m.thinInstanceSetBuffer('matrix', b.M, 16, false);
            m.thinInstanceSetBuffer('color', b.C, 4, false);
            this._byKey.set(k, this.batches.length);
            this.batches.push(b);
        }
        this._b = new Int32Array(Math.max(1, xzs.length));
        this._i = new Int32Array(Math.max(1, xzs.length));
        this.count = 0;
        this._dirty = new Set();
        this._q = new BABYLON.Quaternion(); this._s = new BABYLON.Vector3(); this._p = new BABYLON.Vector3(); this._m = new BABYLON.Matrix();
    }

    // CORTE PELA DISTÂNCIA (o LOD4 dos semáforos — world/SignalProps.js): a lente cujo centro está a `r` m ou mais do ponto (x, z) não
    // é desenhada (no vértice: a cúpula vai para fora do recorte). O mesmo ponto e a mesma conta da separação dos postes, para a lente
    // sumir junto com a caixa — sem lente acesa no ar. Sem quem corte: r infinito.
    static cut = { x: 0, z: 0, r: Infinity };
    static setCut(x, z, r) { LensGrid.cut.x = x; LensGrid.cut.z = z; LensGrid.cut.r = r; }
    static _cutPlugin(material) {
        class LensCutPlugin extends BABYLON.MaterialPluginBase {
            constructor(m) { super(m, 'LensCut', 130, { LENSCUT: false }); this._enable(true); }
            getClassName() { return 'LensCutPlugin'; }
            prepareDefines(defines) { defines.LENSCUT = true; }
            getUniforms() { return { ubo: [{ name: 'lgCut', size: 4, type: 'vec4' }], vertex: 'uniform vec4 lgCut;' }; }
            bindForSubMesh(ubo) {
                const C = LensGrid.cut, r = Number.isFinite(C.r) ? C.r : 1e7;
                ubo.updateFloat4('lgCut', C.x, C.z, r * r, 0);
            }
            getCustomCode(shaderType) {
                if (shaderType !== 'vertex') return null;
                return {
                    CUSTOM_VERTEX_MAIN_END: `
                        #if defined(LENSCUT) && defined(INSTANCES)
                        vec2 lgD = finalWorld[3].xz - lgCut.xy;
                        if (dot(lgD, lgD) >= lgCut.z) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
                        #endif`,
                };
            }
        }
        new LensCutPlugin(material);
    }

    _key(x, z) { return Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell); }

    alloc(x, z) {
        const bi = this._byKey.get(this._key(x, z));
        if (bi === undefined) throw new Error('LensGrid: posição fora das previstas');
        const h = this.count++, b = this.batches[bi];
        this._b[h] = bi; this._i[h] = b.n++;
        return h;
    }

    // A cúpula com a base em (x, y, z) — y ABSOLUTO —, virada para (fx, fz), raio r.
    place(h, x, y, z, fx, fz, r) {
        const b = this.batches[this._b[h]], i = this._i[h];
        BABYLON.Quaternion.RotationYawPitchRollToRef(Math.atan2(fx, fz), 0, 0, this._q);
        this._s.set(r, r, r); this._p.set(x, y, z);
        BABYLON.Matrix.ComposeToRef(this._s, this._q, this._p, this._m);
        this._m.copyToArray(b.M, i * 16);
        const B = b.box;
        if (x - r < B[0]) B[0] = x - r; if (y - r < B[1]) B[1] = y - r; if (z - r < B[2]) B[2] = z - r;
        if (x + r > B[3]) B[3] = x + r; if (y + r > B[4]) B[4] = y + r; if (z + r > B[5]) B[5] = z + r;
        b.dm = true; this._dirty.add(b);
    }

    // Cor da lente acesa: a cor pura (o canal mais forte vai a 1 — as cores do TrafficSignals passam de 1 para o brilho aditivo de
    // antes). Apagada (a = 0): quase preta, a lente de vidro escuro.
    color(h, r, g, b, a = 1) {
        const B = this.batches[this._b[h]], o = this._i[h] * 4, C = B.C;
        if (a <= 0 || r + g + b <= 0) { C[o] = 0.06; C[o + 1] = 0.06; C[o + 2] = 0.06; C[o + 3] = 1; }
        else { const k = 1 / Math.max(r, g, b); C[o] = r * k; C[o + 1] = g * k; C[o + 2] = b * k; C[o + 3] = 1; }
        B.dc = true; this._dirty.add(B);
    }
    off(h) { this.color(h, 0, 0, 0, 0); }

    flush() {
        for (const b of this._dirty) {
            if (b.dm) { b.mesh.thinInstanceBufferUpdated('matrix'); b.dm = false; }
            if (b.dc) { b.mesh.thinInstanceBufferUpdated('color'); b.dc = false; }
        }
        this._dirty.clear();
    }

    // Fecha a montagem: caixa envolvente (com folga em y: a lente acesa sobe e desce entre o vermelho e o verde) e matriz congelada.
    seal() {
        this.flush();
        for (const b of this.batches) {
            const B = b.box;
            if (B[0] > B[3]) continue;
            b.mesh.setBoundingInfo(new BABYLON.BoundingInfo(new BABYLON.Vector3(B[0], B[1] - 1.2, B[2]), new BABYLON.Vector3(B[3], B[4] + 1.2, B[5])));
            b.mesh.doNotSyncBoundingInfo = true;
            b.mesh.freezeWorldMatrix();
        }
    }
}
