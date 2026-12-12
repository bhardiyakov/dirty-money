// ============================================================================
// WallGrime — A SUJEIRA DAS PAREDES DA PERIFERIA (Temper.periphery: favela, mirante, periferia, industrial, roça): em cada face livre das
// casas e prédios (os lotes do CityGrid e do FavelaPlan), decalques procedurais rentes à parede:
//   • UMIDADE subindo do pé da parede: faixa escura, esverdeada, de borda irregular (0,8–1,5 m);
//   • ESCORRIDO: riscos verticais de sujeira descendo do alto (da laje, da calha), de comprimentos variados;
//   • PICHAÇÃO: em parte das paredes, um rabisco de spray (traços em onda, com contorno) numa cor sorteada.
// Determinístico (semente pela posição do lote): a mesma parede é sempre igual. Montado UMA vez (build, depois do mundo), em pedaços
// de CHUNK m (cada um uma malha congelada, descartada pelo frustum); só os pedaços perto da câmera ficam ligados e o shader apaga a
// marca com a distância (o material de shader não tem a névoa da cena). A cor segue a luz do dia (SpriteMaterial.sharedTint).
// API: build(game) · update(dt, game).
// ============================================================================

const WallGrime = {
    CHUNK: 64,          // (pedaços menores: o que fica ligado acompanha o alcance da marca — com 128 m iam ~4× mais quadros desenhados à toa)
    SHOW: 95,           // m: um pedaço fica ligado se o centro estiver até SHOW + meia diagonal (o fim do FADE: além dele a marca já sumiu)
    FADE: [55, 95],     // m: a marca some entre estas distâncias do olho
    GRAFFITI: 0.28,     // fração das faces (com mais de 3 m) que levam pichação
    meshes: [],
    built: false,

    _hash(a, b, c) { const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return s - Math.floor(s); },

    build(game) {
        if (this.built) return;
        this.built = true;
        const scene = game.scene, lots = [];
        for (const b of CityGrid.blocks || []) for (const l of b.lots || []) lots.push(l);
        if (typeof FavelaPlan !== 'undefined' && FavelaPlan.lots) for (const l of FavelaPlan.lots) lots.push(l);
        const per = (x, z) => typeof Temper !== 'undefined' && Temper.periphery(game, x, z);
        const chunks = new Map();
        const chunk = (x, z) => {
            const k = Math.floor(x / this.CHUNK) + ',' + Math.floor(z / this.CHUNK);
            let c = chunks.get(k);
            if (!c) chunks.set(k, c = { pos: [], col: [], uv: [], idx: [], cx: (Math.floor(x / this.CHUNK) + 0.5) * this.CHUNK, cz: (Math.floor(z / this.CHUNK) + 0.5) * this.CHUNK });
            return c;
        };
        // um quad vertical na face: de (ax, az) a (bx, bz) no chão, altura y0..y1, saindo `off` m pela normal (nx, nz)
        const quad = (c, ax, az, bx, bz, nx, nz, y0, y1, kind, seed) => {
            const o = 0.03 + kind * 0.008, b = c.pos.length / 3, W = Math.hypot(bx - ax, bz - az), H = y1 - y0;
            c.pos.push(ax + nx * o, y0, az + nz * o, bx + nx * o, y0, bz + nz * o, ax + nx * o, y1, az + nz * o, bx + nx * o, y1, bz + nz * o);
            for (let v = 0; v < 4; v++) c.col.push(kind, seed, W, H);
            c.uv.push(0, 0, 1, 0, 0, 1, 1, 1);
            c.idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
        };
        let faces = 0;
        for (const l of lots) {
            const obs = l.obs, h = l.height || (obs && obs.h) || 0;
            if (h < 2.2) continue;
            const cx = (l.x0 + l.x1) / 2, cz = (l.z0 + l.z1) / 2;
            if (!per(cx, cz)) continue;
            const A = typeof WorldBuilder !== 'undefined' && WorldBuilder.lotAnchor ? WorldBuilder.lotAnchor(l) : null, base = A ? A.h : 0;
            const F = [[l.x0, l.z0, l.x1, l.z0, 0, -1], [l.x1, l.z1, l.x0, l.z1, 0, 1], [l.x0, l.z1, l.x0, l.z0, -1, 0], [l.x1, l.z0, l.x1, l.z1, 1, 0]];
            for (let f = 0; f < 4; f++) {
                const [ax, az, bx, bz, nx, nz] = F[f], W = Math.hypot(bx - ax, bz - az);
                if (W < 1.6) continue;
                const mx = (ax + bx) / 2 + nx * 0.35, mz = (az + bz) / 2 + nz * 0.35;
                if (CityGrid.obstaclesAround(mx, mz, 1).some((o) => o !== obs && o.h > 2 && mx > o.x0 && mx < o.x1 && mz > o.z0 && mz < o.z1)) continue;      // (colada no vizinho)
                const r = (k) => this._hash(cx + f * 3.1, cz, k), c = chunk(mx, mz);
                // pé da parede: no morro, o chão mais baixo da face (a faixa desce até ele); com pilares (WorldBuilder._footing), a laje
                const g0 = !A ? -0.02 : A.h - A.lo >= 0.2 ? base - 0.05 : Math.min(base, Relief.at(ax, az), Relief.at(bx, bz)) - 0.05;      // (sobre pilares: começa na laje, não no vão)
                quad(c, ax, az, bx, bz, nx, nz, g0, base + 0.8 + r(1) * 0.7, 0, Math.floor(r(2) * 97));
                const ns = 1 + Math.floor(r(3) * Math.min(4, W / 2.5));
                for (let s = 0; s < ns; s++) {                                          // escorridos do alto
                    const w = 0.5 + r(10 + s) * 0.9, t = Math.max(0, Math.min(1 - w / W, r(20 + s) * (1 - w / W))), u0 = t, u1 = t + w / W;
                    const top = base + h - 0.05, len = Math.min(h - 0.3, 1.4 + r(30 + s) * 2.4);
                    quad(c, ax + (bx - ax) * u0, az + (bz - az) * u0, ax + (bx - ax) * u1, az + (bz - az) * u1, nx, nz, top - len, top, 1, Math.floor(r(40 + s) * 97));
                }
                const side = 'SNWE'[f], shop = (l.shops && l.shops.some((q) => q.side === side)) || l.front === side || l.landmark;
                if (W > 3 && !shop && r(5) < this.GRAFFITI) {                           // pichação (não na vitrine nem na fachada da porta)
                    const w = Math.min(W - 0.6, 1.6 + r(6) * 1.4), t = 0.3 / W + r(7) * (1 - (w + 0.6) / W), y = base + 0.45 + r(8) * 0.5;
                    quad(c, ax + (bx - ax) * t, az + (bz - az) * t, ax + (bx - ax) * (t + w / W), az + (bz - az) * (t + w / W), nx, nz, y, y + 0.7 + r(9) * 0.5, 2, Math.floor(r(11) * 97));
                }
                faces++;
            }
        }
        this._material(scene);
        for (const c of chunks.values()) {
            if (!c.idx.length) continue;
            const m = new BABYLON.Mesh('wallGrime', scene), vd = new BABYLON.VertexData();
            vd.positions = c.pos; vd.colors = c.col; vd.uvs = c.uv; vd.indices = c.idx;
            vd.applyToMesh(m, false);
            m.material = this.mat;
            m.isPickable = false;
            m.alphaIndex = -96;
            m.freezeWorldMatrix();
            m.setEnabled(false);
            m._gx = c.cx; m._gz = c.cz;
            this.meshes.push(m);
        }
        this.stats = { faces, meshes: this.meshes.length };
        console.log(`[SUJEIRA] ${faces} paredes da periferia em ${this.meshes.length} pedaços`);
    },

    _material(scene) {
        if (!BABYLON.Effect.ShadersStore.wallGrimeVertexShader) {
            BABYLON.Effect.ShadersStore.wallGrimeVertexShader = `
                precision highp float;
                attribute vec3 position;
                attribute vec4 color;            // r = tipo (0 umidade, 1 escorrido, 2 pichação), g = semente, b = largura (m), a = altura (m)
                attribute vec2 uv;
                uniform mat4 worldViewProjection;
                uniform vec3 eye;
                uniform vec2 fade;
                varying vec4 vI;
                varying vec2 vUV;
                varying float vFar;
                void main(void) {
                    vI = color; vUV = uv;
                    vFar = 1.0 - smoothstep(fade.x, fade.y, distance(position, eye));
                    gl_Position = worldViewProjection * vec4(position, 1.0);
                }`;
            BABYLON.Effect.ShadersStore.wallGrimeFragmentShader = `
                precision highp float;
                varying vec4 vI;
                varying vec2 vUV;
                varying float vFar;
                uniform vec3 tint;
                float h1(float n) { n = fract(n * 0.1031); n *= n + 33.33; n *= n + n; return fract(n); }
                float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
                float nz(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
                    return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
                void main(void) {
                    float kind = floor(vI.r + 0.5), s = floor(vI.g + 0.5);                // (inteiros: a interpolação não pode mexer no sorteio)
                    vec2 m = vUV * vI.ba;                                          // em metros na parede
                    vec3 c = vec3(0.0); float a = 0.0;
                    if (kind < 0.5) {                                              // UMIDADE: do pé para cima, borda irregular, manchas
                        float edge = vI.a * (0.62 + 0.22 * nz(vec2(m.x * 0.9 + s, s)) + 0.12 * nz(vec2(m.x * 3.1, s * 2.0)));
                        float k = 1.0 - smoothstep(edge - 0.35, edge, m.y);
                        float blot = 0.55 + 0.45 * nz(m * vec2(1.6, 2.2) + s);
                        a = k * (0.35 + 0.65 * blot) * 0.55 + (1.0 - smoothstep(0.0, 0.25, m.y)) * 0.2;
                        c = mix(vec3(0.17, 0.16, 0.1), vec3(0.1, 0.12, 0.08), nz(m * 0.7 + s * 3.0));
                    } else if (kind < 1.5) {                                       // ESCORRIDO: riscos que descem do alto
                        float col = floor(m.x * 7.0), fx = fract(m.x * 7.0);
                        float len = 0.25 + 0.75 * h1(col + s), on = step(0.3, h1(col * 1.7 + s));
                        float fromTop = 1.0 - vUV.y;
                        float line = 1.0 - smoothstep(0.25, 0.5, abs(fx - 0.5));
                        a = on * line * (1.0 - smoothstep(len * 0.5, len, fromTop)) * 0.45;
                        a += (1.0 - smoothstep(0.0, 0.18, fromTop)) * 0.22;      // a borda de cima toda encardida
                        a *= 0.7 + 0.3 * nz(vec2(m.x * 2.0, m.y * 0.6) + s);
                        float ex = min(vUV.x, 1.0 - vUV.x); a *= smoothstep(0.0, 0.15, ex);
                        c = vec3(0.11, 0.1, 0.09);
                    } else {                                                       // PICHAÇÃO: traços de spray em onda, com contorno
                        vec3 P[6]; P[0] = vec3(0.85, 0.2, 0.45); P[1] = vec3(0.2, 0.65, 0.3); P[2] = vec3(0.2, 0.4, 0.85);
                        P[3] = vec3(0.95, 0.8, 0.2); P[4] = vec3(0.08, 0.08, 0.08); P[5] = vec3(0.92, 0.92, 0.9);
                        int ci = int(floor(h1(s) * 6.0));
                        vec3 ink = P[0];
                        for (int i = 1; i < 6; i++) if (i == ci) ink = P[i];
                        float best = 9.0;
                        for (int k = 0; k < 3; k++) {
                            float fk = float(k), fr = 3.0 + 5.0 * h1(s + fk * 7.0), ph = h1(s * 3.0 + fk) * 6.28;
                            float y = 0.5 + 0.28 * sin(vUV.x * fr + ph) + 0.12 * sin(vUV.x * fr * 2.7 + ph * 1.3) + (fk - 1.0) * 0.08;
                            float on = step(0.25, h1(floor(vUV.x * (4.0 + fk)) + s + fk * 13.0));      // (letras: o traço interrompe)
                            best = min(best, abs(vUV.y - y) * vI.a * mix(40.0, 1.0, on));      // (no vão entre as letras o traço some)
                        }
                        float w = 0.05 + 0.03 * h1(s * 5.0);
                        float fill = 1.0 - smoothstep(w - 0.01, w + 0.01, best);
                        float line = 1.0 - smoothstep(w + 0.02, w + 0.045, best);
                        float ex = min(vUV.x, 1.0 - vUV.x) * vI.b; float win = smoothstep(0.02, 0.25, ex);
                        c = mix(ink * 0.25, ink, fill);
                        a = max(fill * 0.88, line * 0.7) * win * (0.8 + 0.2 * nz(m * 4.0));
                    }
                    a *= vFar;
                    if (a < 0.01) discard;
                    gl_FragColor = vec4(c * tint, a);
                }`;
        }
        const m = this.mat = new BABYLON.ShaderMaterial('wallGrimeMat', scene, { vertex: 'wallGrime', fragment: 'wallGrime' }, {
            attributes: ['position', 'color', 'uv'], uniforms: ['worldViewProjection', 'eye', 'fade', 'tint'], needAlphaBlending: true,
        });
        m.setVector2('fade', new BABYLON.Vector2(this.FADE[0], this.FADE[1]));
        m.setColor3('tint', SpriteMaterial.sharedTint());
        m.disableDepthWrite = true;
        m.backFaceCulling = false;
        m.zOffset = -1; m.zOffsetUnits = -2;
    },

    update(dt, game) {
        if (!this.built) { if (game && game._loadingHidden && game.empire && Config.light.wallGrime !== false) this.build(game); return; }
        if (!this.mat) return;
        const cam = game.camera.camera, e = cam.position, f = game.camera.target || e;
        this.mat.setVector3('eye', e);
        this.mat.setColor3('tint', SpriteMaterial.sharedTint());
        if ((this._chk = (this._chk || 0) - dt) > 0) return;
        this._chk = 0.5;
        const off = (typeof Interiors !== 'undefined' && Interiors.active) || (game.camera.airK || 0) > 0.3, R = this.SHOW + this.CHUNK * 0.7;
        for (const m of this.meshes) {
            const on = !off && Math.abs(m._gx - f.x) < R && Math.abs(m._gz - f.z) < R && Math.hypot(m._gx - f.x, m._gz - f.z) < R;
            if (m.isEnabled() !== on) m.setEnabled(on);
        }
    },
};
