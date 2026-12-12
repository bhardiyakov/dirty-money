// ============================================================================
// BulletHoles — MARCA DE BALA onde o tiro parou: na face da parede, do muro ou do contêiner que ele acertou (Combat.update, item 2 —
// a face vem do lado por onde a bala entrou na caixa do obstáculo) e no chão. Furo escuro no meio, reboco lascado em volta e um
// halo de pó claro; dura LIFE s e some esmaecendo (um tiroteio deixa a parede marcada por um tempo, sem acumular para sempre).
//
// Um lote único (uma malha, um desenho), como o sangue (Blood) e as marcas de pneu: anel de N quads — a mais antiga é reaproveitada.
// Cada vértice guarda a hora em que nasceu e uma semente: o shader desenha a marca (forma, lascas) e a apaga com o tempo.
// API: wall(x, y, z, nx, nz) · ground(x, y, z) · update(dt, game).
// ============================================================================

const BulletHoles = {
    N: 96,              // marcas no anel
    LIFE: 30,           // segundos até sumir (~24 s inteira e ~6 s esmaecendo)
    SIZE: 0.13,         // meia-largura do quad (m): o furo + as lascas + o pó

    init(scene) {
        if (this.mesh && this.scene === scene) return;
        this.scene = scene;
        const N = this.N;
        this.pos = new Float32Array(N * 12);
        this.col = new Float32Array(N * 16);
        this.uv = new Float32Array(N * 8);
        for (let i = 0; i < N; i++) {
            for (let k = 0; k < 4; k++) this.col[i * 16 + k * 4] = -1e4;      // nascidas "há muito tempo": invisíveis
            this.uv.set([-1, -1, 1, -1, -1, 1, 1, 1], i * 8);
        }
        const idx = new Uint32Array(N * 6);
        for (let i = 0; i < N; i++) { const b = i * 4, o = i * 6; idx[o] = b; idx[o + 1] = b + 1; idx[o + 2] = b + 2; idx[o + 3] = b + 2; idx[o + 4] = b + 1; idx[o + 5] = b + 3; }
        const mesh = new BABYLON.Mesh('bulletHoles', scene), vd = new BABYLON.VertexData();
        vd.positions = this.pos; vd.colors = this.col; vd.uvs = this.uv; vd.indices = idx;
        vd.applyToMesh(mesh, true);
        if (!BABYLON.Effect.ShadersStore.bulletHoleVertexShader) {
            BABYLON.Effect.ShadersStore.bulletHoleVertexShader = `
                precision highp float;
                attribute vec3 position;
                attribute vec4 color;            // r = nascimento (s), g = força (0..1), b = semente, a = 1 no chão (0 na parede)
                attribute vec2 uv;
                uniform mat4 worldViewProjection;
                uniform float time;
                uniform float life;
                varying float vA;
                varying float vSeed;
                varying float vGround;
                varying float vDust;
                varying vec2 vUV;
                void main(void) {
                    float age = time - color.r;
                    float lf = life * (color.b >= 1000.0 && color.b < 2000.0 ? 2.2 : 1.0);                     // (o sangue dura mais que o furo)
                    vA = color.g * (1.0 - smoothstep(lf * 0.8, lf, age)) * step(0.0, age);
                    vDust = 1.0 - smoothstep(0.0, 1.6, age);                       // o pó claro em volta assenta em ~1,5 s
                    vSeed = floor(color.b + 0.5); vGround = color.a; vUV = uv;
                    gl_Position = worldViewProjection * vec4(position, 1.0);
                }`;
            BABYLON.Effect.ShadersStore.bulletHoleFragmentShader = `
                precision highp float;
                varying float vA;
                varying float vSeed;
                varying float vGround;
                varying float vDust;
                varying vec2 vUV;
                uniform vec3 tint;
                float h(float n) { n = fract(n * 0.1031); n *= n + 33.33; n *= n + n; return fract(n); }
                void main(void) {
                    vec2 p = vUV;
                    float kind = floor(vSeed / 1000.0 + 0.5);
                    float r = length(p), a = atan(p.y, p.x), s = vSeed - kind * 1000.0;
                    if (kind > 0.5) {
                        // SANGUE (kind 1): mancha escura e úmida com borda irregular, gotas respingadas em volta e um ESCORRIDO que desce (na parede).
                        float core = 1.0 - smoothstep(0.2 + 0.07 * sin(a * 3.0 + s), 0.38 + 0.1 * sin(a * 5.0 + s * 2.0), r);
                        float drops = 0.0;
                        for (int i = 0; i < 6; i++) {
                            float fi = float(i), an = h(s * 7.0 + fi) * 6.2832, d = 0.45 + 0.4 * h(s * 3.0 + fi * 1.7), sz = 0.03 + 0.06 * h(s + fi * 5.0);
                            drops = max(drops, 1.0 - smoothstep(sz * 0.6, sz, length(p - vec2(cos(an), sin(an)) * d)));
                        }
                        float runX = (h(s * 1.7) - 0.5) * 0.5, run = (1.0 - smoothstep(0.03, 0.06, abs(p.x - runX))) * step(p.y, 0.05) * (1.0 - smoothstep(-0.2 - 0.7 * h(s * 2.3), -0.1, p.y)) * (1.0 - vGround) * step(0.0, 0.3 - r);
                        float run2 = (1.0 - smoothstep(0.03, 0.06, abs(p.x - runX))) * step(p.y, 0.0) * step(-0.2 - 0.7 * h(s * 2.3), p.y) * (1.0 - vGround);
                        float m = max(max(core, drops * 0.9), run2 * 0.85);
                        vec3 bc = mix(vec3(0.24, 0.015, 0.02), vec3(0.45, 0.04, 0.04), h(s * 9.0) * 0.5);
                        bc = mix(bc, vec3(0.1, 0.01, 0.015), core * 0.6);
                        float ba = m * vA;
                        if (ba < 0.02) discard;
                        gl_FragColor = vec4(bc * tint, ba * 0.92);
                        return;
                    }
                    if (kind > 1.5) {
                        // FURO DE BALA NO CARRO (kind 2): buraco escuro com a chapa rasgada para dentro (borda prateada, tinta lascada em volta).
                        float hole = 1.0 - smoothstep(0.13, 0.19, r + 0.03 * sin(a * 6.0 + s * 5.0));
                        float rim = (1.0 - smoothstep(0.19, 0.3, r + 0.04 * sin(a * 4.0 + s))) * (1.0 - hole);
                        float flake = (1.0 - smoothstep(0.34 + 0.12 * sin(a * 5.0 + s * 3.0), 0.5 + 0.12 * sin(a * 7.0 + s * 2.0), r)) * (1.0 - hole) * (1.0 - rim);
                        float rust = smoothstep(0.35, 0.9, r) * 0.0;
                        vec3 cc = vec3(0.03, 0.03, 0.035);
                        float ca = hole;
                        cc = mix(cc, vec3(0.78, 0.8, 0.82), rim * 0.9); ca = max(ca, rim * 0.95);
                        cc = mix(cc, vec3(0.16, 0.15, 0.14), flake * (1.0 - rim) * (1.0 - hole)); ca = max(ca, flake * 0.45);
                        ca *= vA;
                        if (ca < 0.02) discard;
                        gl_FragColor = vec4(cc * tint, ca);
                        return;
                    }
                    // o furo: pequeno, escuro, borda um pouco irregular
                    float hole = 1.0 - smoothstep(0.17, 0.23, r + 0.03 * sin(a * 5.0 + s * 7.0));
                    // as lascas do reboco: pétalas irregulares em volta (mais claras que a parede, sombra no pé)
                    float pet = 0.42 + 0.16 * sin(a * 4.0 + s * 3.1) + 0.1 * sin(a * 9.0 + s * 11.3);
                    float chip = (1.0 - smoothstep(pet - 0.05, pet + 0.02, r)) * (1.0 - hole);
                    // trincas finas saindo do furo
                    float crack = 0.0;
                    for (int i = 0; i < 4; i++) {
                        float fi = float(i), an = h(s * 13.0 + fi) * 6.2832, len = 0.55 + 0.4 * h(s * 5.0 + fi);
                        vec2 d = vec2(cos(an), sin(an));
                        float along = dot(p, d), off = abs(dot(p, vec2(-d.y, d.x)) + 0.04 * sin(along * 20.0 + fi));
                        crack = max(crack, (1.0 - smoothstep(0.012, 0.03, off)) * step(0.15, along) * (1.0 - smoothstep(len - 0.15, len, along)));
                    }
                    crack *= 1.0 - vGround * 0.6;                                     // (no chão, quase sem trinca)
                    float dust = (1.0 - smoothstep(0.5, 1.0, r)) * vDust;
                    vec3 c = vec3(0.07, 0.065, 0.06);
                    float al = hole;
                    c = mix(c, vec3(0.72, 0.69, 0.64), chip * (1.0 - hole) * 0.85); al = max(al, chip * 0.55);
                    c = mix(c, vec3(0.12, 0.11, 0.1), crack * (1.0 - hole)); al = max(al, crack * 0.75);
                    c = mix(c, vec3(0.8, 0.77, 0.72), dust * (1.0 - al)); al = max(al, dust * 0.4);
                    al *= vA;
                    if (al < 0.02) discard;
                    gl_FragColor = vec4(c * tint, al);
                }`;
        }
        const m = new BABYLON.ShaderMaterial('bulletHoleMat', scene, { vertex: 'bulletHole', fragment: 'bulletHole' }, {
            attributes: ['position', 'color', 'uv'], uniforms: ['worldViewProjection', 'time', 'life', 'tint'], needAlphaBlending: true,
        });
        m.setFloat('life', this.LIFE);
        m.setColor3('tint', SpriteMaterial.sharedTint());              // (dia/noite: a mesma cor ambiente dos sprites)
        m.disableDepthWrite = true;
        m.backFaceCulling = false;
        m.zOffset = -2; m.zOffsetUnits = -4;                           // (rente à parede e ao chão, sem brigar pela profundidade)
        mesh.material = m;
        mesh.isPickable = false;
        mesh.alwaysSelectAsActiveMesh = true;
        mesh.doNotSyncBoundingInfo = true;
        mesh.alphaIndex = -98;
        mesh.isVisible = false;                                   // (aparece com a 1ª marca)
        this.mesh = mesh; this.mat = m;
        this._vbP = mesh.getVertexBuffer(BABYLON.VertexBuffer.PositionKind);
        this._vbC = mesh.getVertexBuffer(BABYLON.VertexBuffer.ColorKind);
        this.next = 0; this._a = Infinity; this._b = -1; this._wrap = false;
        this.time = 0; this.count = 0;
    },

    // Um quad com centro c, eixos u (meia-largura) e v (meia-altura) já em metros.
    _put(cx, cy, cz, ux, uy, uz, vx, vy, vz, ground, kind = 0) {
        if (!this.mesh) return;
        const i = this.next, p = this.pos, c = this.col, o = i * 12, q = i * 16, t = this.time, s = Math.floor(Math.random() * 97) + (kind | 0) * 1000, k = 0.85 + Math.random() * 0.15;
        p[o] = cx - ux - vx; p[o + 1] = cy - uy - vy; p[o + 2] = cz - uz - vz;
        p[o + 3] = cx + ux - vx; p[o + 4] = cy + uy - vy; p[o + 5] = cz + uz - vz;
        p[o + 6] = cx - ux + vx; p[o + 7] = cy - uy + vy; p[o + 8] = cz - uz + vz;
        p[o + 9] = cx + ux + vx; p[o + 10] = cy + uy + vy; p[o + 11] = cz + uz + vz;
        for (let v = 0; v < 4; v++) { c[q + v * 4] = t; c[q + v * 4 + 1] = k; c[q + v * 4 + 2] = s; c[q + v * 4 + 3] = ground ? 1 : 0; }
        if (i < this._a) this._a = i;
        if (i > this._b) this._b = i;
        this.mesh.isVisible = true;
        this.count++;
        this.next = (i + 1) % this.N;
        if (this.next === 0) this._wrap = true;
    },

    // Na face de uma parede: (x, y, z) no mundo, (nx, nz) a normal da face (para fora). Um pouco à frente dela e girada ao acaso.
    // kind: 0 furo de bala · 1 sangue (escorrido que desce; scale maior = mancha maior) · 2 furo no carro.
    wall(x, y, z, nx, nz, kind = 0, scale = 1) {
        const S = this.SIZE * scale * (kind === 1 ? 1.5 : 1) * (0.8 + Math.random() * 0.4), r = kind === 1 ? 0 : Math.random() * Math.PI, cr = Math.cos(r) * S, sr = Math.sin(r) * S;
        const tx = -nz, tz = nx;                                                 // tangente horizontal da face
        this._put(x + nx * 0.015, y, z + nz * 0.015, tx * cr, sr, tz * cr, -tx * sr, cr, -tz * sr, false, kind);
    },

    // No chão (y já com o relevo).
    ground(x, y, z, kind = 0, scale = 1) {
        if (MapGeo.waterDepth(x, z) > 0) return;
        const S = this.SIZE * scale * (kind === 1 ? 1.7 : 1) * (0.7 + Math.random() * 0.3), r = Math.random() * Math.PI, cr = Math.cos(r) * S, sr = Math.sin(r) * S;
        this._put(x, y + 0.03, z, cr, 0, sr, -sr, 0, cr, true, kind);
    },

    update(dt, game) {
        if (!this.mesh) return;
        this.time += dt;
        this.mat.setFloat('time', this.time);
        if (typeof SpriteMaterial !== 'undefined') this.mat.setColor3('tint', SpriteMaterial.sharedTint());
        if (this._b < 0) return;
        let a = this._a, b = this._b + 1;
        if (this._wrap) { a = 0; b = this.N; this._wrap = false; }
        this._vbP.updateDirectly(this.pos.subarray(a * 12, b * 12), a * 12);
        this._vbC.updateDirectly(this.col.subarray(a * 16, b * 16), a * 16);
        this._a = Infinity; this._b = -1;
    },
};
