// ============================================================================
// Material do mar 3D.
//
//   SeaShading   o GLSL comum: máscara de mar aberto, envelope, Gerstner (deslocamento e normal analítica pela tangente e pela
//                binormal) e a cor (deepColor → shallowColor pela altura, Fresnel de Schlick com F0 = 0,02 misturando a água com o
//                céu, brilho Blinn-Phong com specularPower). Sai em dois sabores com O MESMO texto de conta:
//                  'uniform'  a malha perto da câmera: as 4 ondas chegam em `uniform vec4 waves[4]` = (dirX, dirZ, steepness,
//                             wavelength) e o relógio em `uniform float time`; por onda k = 2π/λ, c = √(9,81/k),
//                             f = k·(dir·xz − c·time), a = steepness/k;
//                  'baked'    o plano d'água antigo (material do mundo, CONGELADO: um uniforme poderia não ser reenviado): as ondas
//                             viram constantes no texto e a fase de cada uma (ω·t, o mesmo relógio) chega pela textura SeaClock.
//   SeaClock     textura 8 × 1 com o que muda a cada quadro para o plano antigo: fases, luz do dia, sol e onde a malha está. A malha
//                recebe os mesmos valores, já quantizados, por uniforme: as duas desenham igual na emenda.
//   SeaSurface   a malha (mesh.size × mesh.size, mesh.subdivisions) que segue a câmera com passo de uma célula. O shader usa a
//                posição em MUNDO, então andar com a malha não muda a onda. Sem MirrorTexture e sem render target: o céu do reflexo
//                é uma cor (skyColor) e o sol é um brilho.
//
// A normal é calculada por PIXEL, no ponto da grade (vGrid), com as 4 ondas: a malha tem células de 4 u e as ondas curtas (2 e 4 m)
// só existem nela como luz. Ao longe (o pixel cobre mais de ~1/5 da onda) a onda curta sai da normal, para não piscar (WebGL2).
// Na borda da malha o DESLOCAMENTO vai a zero (a malha encosta no plano antigo, que é plano), mas a normal e a cor não: o plano
// antigo desenha o resto do mar com a mesma luz e a emenda não aparece.
// ============================================================================

const SEA_CLOCK_W = 8;

const SeaClock = {
    data: new Uint8Array(SEA_CLOCK_W * 4),
    tex: null as BABYLON.RawTexture | null,
    // o que a GPU lê (já quantizado): a malha recebe exatamente isto
    tint: [1, 1, 1] as number[],
    spec: 1,
    sunDir: [0, 1, 0] as number[],
    sunColor: [1, 1, 1] as number[],

    create(scene: BABYLON.Scene): BABYLON.RawTexture {
        if (this.tex) return this.tex;
        const t = BABYLON.RawTexture.CreateRGBATexture(this.data, SEA_CLOCK_W, 1, scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
        t.wrapU = t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        t.name = 'seaClock';
        this.tex = t;
        return t;
    },

    _q(v: number): number { return Math.round(Math.min(1, Math.max(0, v)) * 255); },

    // px 0–3: fase da onda i (voltas, 16 bits: R alto, G baixo) · px 4: luz do dia (RGB / 2) e força do sol (A)
    // px 5: direção PARA o sol (RGB · 0,5 + 0,5) e malha ligada (A) · px 6: cor do sol (RGB) e meia largura da malha / 2 (A)
    // px 7: centro da malha em 1/4 u + 32768 (x em RG, z em BA)
    write(tint: number[], spec: number, sunDir: number[], sunColor: number[], active: boolean, cx: number, cz: number, half: number): void {
        const D = this.data, q = this._q;
        for (let i = 0; i < SEA_MAX_WAVES; i++) {
            const v = Math.floor(SeaWaves.phase(i) * 65536) & 65535, o = i * 4;
            D[o] = v >> 8; D[o + 1] = v & 255; D[o + 2] = 0; D[o + 3] = 255;
        }
        const l = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
        for (let c = 0; c < 3; c++) {
            D[16 + c] = q(tint[c] / 2);
            D[20 + c] = q(sunDir[c] / l * 0.5 + 0.5);
            D[24 + c] = q(sunColor[c]);
        }
        D[19] = q(spec);
        D[23] = active ? 255 : 0;
        D[27] = Math.max(0, Math.min(255, Math.round(half / 2)));
        const ex = Math.max(0, Math.min(65535, Math.round(cx * 4) + 32768)), ez = Math.max(0, Math.min(65535, Math.round(cz * 4) + 32768));
        D[28] = ex >> 8; D[29] = ex & 255; D[30] = ez >> 8; D[31] = ez & 255;
        // (a mesma decodificação do shader)
        for (let c = 0; c < 3; c++) { this.tint[c] = D[16 + c] / 255 * 2; this.sunDir[c] = D[20 + c] / 255 * 2 - 1; this.sunColor[c] = D[24 + c] / 255; }
        const n = Math.hypot(this.sunDir[0], this.sunDir[1], this.sunDir[2]) || 1;
        for (let c = 0; c < 3; c++) this.sunDir[c] /= n;
        this.spec = D[19] / 255;
        if (this.tex) this.tex.update(D);
    },
};

const SeaShading = {
    // número GLSL (sempre com ponto decimal)
    n(v: number): string { return v.toFixed(7); },
    v3(c: number[]): string { return `vec3(${this.n(c[0])}, ${this.n(c[1])}, ${this.n(c[2])})`; },

    // Máscara de mar aberto e envelope. A grade (tamanho, canto, célula) entra no texto; a textura é NEAREST e a interpolação é feita
    // aqui, com a mesma conta da CPU (SeaWaves.maskAt). Sem grade (página de teste sem mapa): tudo mar aberto, como na CPU.
    mask(M: SeaMask | null): string {
        const n = (v: number): string => this.n(v), E1 = n(SeaWaves.ENV_START), E2 = n(SeaWaves.ENV_FULL);
        const env = `
            float seaEnv(float m) { float t = clamp((m - ${E1}) / (${E2} - ${E1}), 0.0, 1.0); return m * t * t * (3.0 - 2.0 * t); }`;
        if (!M) return `
            float seaMask(vec2 p) { return 1.0; }${env}`;
        return `
            uniform sampler2D seaMaskTex;
            float seaTexel(vec2 ij) { return texture2D(seaMaskTex, (ij + 0.5) / vec2(${n(M.nx)}, ${n(M.nz)})).r; }
            float seaMask(vec2 p) {
                vec2 f = (p - vec2(${n(M.x0)}, ${n(M.z0)})) / ${n(M.cell)} - 0.5;
                vec2 i = floor(f), t = f - i, hi = vec2(${n(M.nx - 1)}, ${n(M.nz - 1)});
                vec2 i0 = clamp(i, vec2(0.0), hi), i1 = clamp(i + 1.0, vec2(0.0), hi);
                float a = mix(seaTexel(i0), seaTexel(vec2(i1.x, i0.y)), t.x);
                float b = mix(seaTexel(vec2(i0.x, i1.y)), seaTexel(i1), t.x);
                return mix(a, b, t.y);
            }${env}`;
    },

    // As ondas de Gerstner, uma a uma (desenroladas). `body` usa d (direção), f (fase), a (amplitude × envelope), s (steepness ×
    // envelope) e L (comprimento de onda).
    _waves(mode: 'uniform' | 'baked', body: string): string {
        let out = '';
        if (mode === 'uniform') {
            for (let i = 0; i < SEA_MAX_WAVES; i++) out += `
                {   vec4 w = waves[${i}];
                    float k = 6.2831853 / w.w, c = sqrt(9.81 / k), f = k * (dot(w.xy, p) - c * time), a = w.z / k * e, s = w.z * e, L = w.w;
                    vec2 d = w.xy;${body} }`;
            return out;
        }
        SeaWaves.waves.forEach((w, i) => {
            const n = (v: number): string => this.n(v);
            out += `
                {   vec2 d = vec2(${n(w.dirX)}, ${n(w.dirZ)});
                    float f = dot(vec2(${n(w.k * w.dirX)}, ${n(w.k * w.dirZ)}), p) - seaPhase(${n(i)}), a = ${n(w.a)} * e, s = ${n(w.steepness)} * e, L = ${n(w.wavelength)};${body} }`;
        });
        return out;
    },

    // Deslocamento (vértice), normal + altura (pixel) e a cor. Em 'uniform' as ondas e o relógio são uniformes; em 'baked', constantes
    // e a textura do relógio. vertexOnly: só o deslocamento (fwidth não existe no vértice).
    // (Nada de ponto e vírgula nos comentários GLSL: o Babylon parte o código injetado nos materiais por eles.)
    waves(mode: 'uniform' | 'baked', vertexOnly = false): string {
        const head = mode === 'uniform' ? `
            uniform vec4 waves[${SEA_MAX_WAVES}];
            uniform float time;` : `
            uniform sampler2D seaClock;
            vec4 seaPx(float i) { return texture2D(seaClock, vec2((i + 0.5) / ${this.n(SEA_CLOCK_W)}, 0.5)); }
            float seaPhase(float i) { vec4 t = seaPx(i); return (t.r * 65280.0 + t.g * 255.0) / 65536.0 * 6.2831853; }`;
        return `${head}
            vec3 seaDisp(vec2 p, float e) {
                vec3 D = vec3(0.0);${this._waves(mode, `
                    float cf = cos(f);
                    D += vec3(d.x * a * cf, a * sin(f), d.y * a * cf);`)}
                return D;
            }${vertexOnly ? '' : this._fragment(mode)}`;
    },

    _fragment(mode: 'uniform' | 'baked'): string {
        return `
            // pegada do pixel no chão (u): a onda que cabe em poucos pixels sai da normal (senão o brilho pisca)
            float seaFootprint(vec2 p) {
            #ifdef WEBGL2
                return length(fwidth(p));
            #else
                return 0.0;
            #endif
            }
            float seaFade(float L, float fp) { return 1.0 - smoothstep(0.2 * L, 0.5 * L, fp); }
            // normal analítica (T = ∂P/∂x, B = ∂P/∂z, N = B × T) e a altura, no ponto da GRADE p
            vec4 seaNormalH(vec2 p, float e, float fp) {
                vec3 T = vec3(1.0, 0.0, 0.0), B = vec3(0.0, 0.0, 1.0);
                float h = 0.0;${this._waves(mode, `
                    float sf = sin(f), cf = cos(f), g = s * seaFade(L, fp);
                    h += a * sf;
                    T += vec3(-d.x * d.x * g * sf, d.x * g * cf, -d.x * d.y * g * sf);
                    B += vec3(-d.x * d.y * g * sf, d.y * g * cf, -d.y * d.y * g * sf);`)}
                return vec4(normalize(cross(B, T)), h);
            }
            // a cor: água pela altura, Fresnel de Schlick (F0 = 0,02) para o céu, Blinn-Phong do sol, tint = luz da hora
            vec3 seaShade(vec3 N, vec3 V, float h, vec3 deep, vec3 shallow, vec3 sky, float specPow, float sumA, vec3 tint, float spec, vec3 sunD, vec3 sunC) {
                vec3 water = mix(deep, shallow, clamp(0.5 + 0.5 * h / sumA, 0.0, 1.0));
                float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
                vec3 H = normalize(sunD + V);
                return mix(water, sky, F) * tint + sunC * (pow(max(dot(N, H), 0.0), specPow) * spec);
            }`;
    },

    // Para o plano antigo (WaterPlugin, sabor 'baked'): as cores e o brilho do estado de agora, a luz do relógio e onde a malha está.
    baked(M: SeaMask | null): string {
        const L = SeaWaves.state.look, n = (v: number): string => this.n(v);
        return `${this.mask(M)}${this.waves('baked')}
            vec3 seaColorAt(vec3 N, vec3 V, float h) {
                vec4 l = seaPx(4.0), sd = seaPx(5.0), sc = seaPx(6.0);
                return seaShade(N, V, h, ${this.v3(SeaWaves.deep)}, ${this.v3(SeaWaves.shallow)}, ${this.v3(SeaWaves.sky)}, ${n(L.specularPower)},
                    ${n(Math.max(1e-4, SeaWaves.sumAmplitude))}, l.rgb * 2.0, l.a, normalize(sd.rgb * 2.0 - 1.0), sc.rgb);
            }
            // a malha do mar 3D cobre este ponto? (ligada, dentro do quadrado dela, já fora da faixa da beira)
            bool seaCovered(vec2 p, float m) {
                if (m < ${n(SeaWaves.ENV_START)} || seaPx(5.0).a < 0.5) return false;
                vec4 c = seaPx(7.0);
                vec2 ctr = (floor(vec2(c.r * 65280.0 + c.g * 255.0, c.b * 65280.0 + c.a * 255.0) + 0.5) - 32768.0) * 0.25;
                vec2 q = abs(p - ctr);
                return max(q.x, q.y) < floor(seaPx(6.0).a * 255.0 + 0.5) * 2.0 - 0.5;
            }`;
    },
};

// ---------------------------------------------------------------------------------------------------------------- a malha
const SeaSurface = {
    mesh: null as BABYLON.Mesh | null,
    mat: null as BABYLON.ShaderMaterial | null,
    size: 0,
    subdivisions: 0,
    cell: 4,
    half: 64,
    cx: 0,
    cz: 0,
    EDGE_CELLS: 4,                                  // células da borda onde o deslocamento vai a zero
    // uniformes mexidos no lugar (sem alocar por quadro)
    _rect: null as BABYLON.Vector4 | null,
    _light: null as BABYLON.Vector4 | null,
    _sunDir: null as BABYLON.Vector3 | null,
    _sunColor: null as BABYLON.Color3 | null,
    _deep: null as BABYLON.Color3 | null,
    _shallow: null as BABYLON.Color3 | null,
    _sky: null as BABYLON.Color3 | null,
    _fogInfo: null as BABYLON.Vector4 | null,
    _waves: [] as number[],

    shaders(M: SeaMask | null): { vertex: string; fragment: string } {
        const common = `${SeaShading.mask(M)}${SeaShading.waves('uniform')}`, vcommon = `${SeaShading.mask(M)}${SeaShading.waves('uniform', true)}`;
        const vertex = `
            precision highp float;
            attribute vec3 position;
            uniform mat4 world;
            uniform mat4 view;
            uniform mat4 viewProjection;
            uniform vec4 seaRect;                       // centro (x, z), meia largura, largura da borda que achata
            varying vec2 vGrid;
            varying vec3 vPos;
            #include<fogVertexDeclaration>
            ${vcommon}
            void main(void) {
                vec4 worldPos = world * vec4(position, 1.0);
                vec2 p = worldPos.xz;
                vec2 q = abs(p - seaRect.xy);
                float edge = 1.0 - smoothstep(seaRect.z - seaRect.w, seaRect.z, max(q.x, q.y));
                worldPos.xyz += seaDisp(p, seaEnv(seaMask(p))) * edge;
                vGrid = p;
                vPos = worldPos.xyz;
                gl_Position = viewProjection * worldPos;
                #include<fogVertex>
            }`;
        const fragment = `
            precision highp float;
            varying vec2 vGrid;
            varying vec3 vPos;
            uniform vec3 cameraPosition;
            uniform vec3 deepColor;
            uniform vec3 shallowColor;
            uniform vec3 skyColor;
            uniform float specPower;
            uniform float sumA;
            uniform vec4 seaLight;                      // luz da hora (RGB) e força do sol (A)
            uniform vec3 sunDir;                        // PARA o sol
            uniform vec3 sunColor;
            #include<fogFragmentDeclaration>
            ${common}
            void main(void) {
                float m = seaMask(vGrid);
                if (m < ${SeaShading.n(SeaWaves.ENV_START)}) discard;            // (a faixa da beira é do plano antigo: a orla)
                vec4 nh = seaNormalH(vGrid, seaEnv(m), seaFootprint(vGrid));
                vec3 V = normalize(cameraPosition - vPos);
                vec4 color = vec4(seaShade(nh.xyz, V, nh.w, deepColor, shallowColor, skyColor, specPower, sumA, seaLight.rgb, seaLight.a, sunDir, sunColor), 1.0);
                #include<fogFragment>
                gl_FragColor = color;
            }`;
        return { vertex, fragment };
    },

    build(scene: BABYLON.Scene, maskTex: BABYLON.BaseTexture | null): BABYLON.Mesh {
        this.dispose();
        const S = SeaWaves.state.mesh, M = maskTex ? SeaWaves.mask : null;
        this.size = S.size; this.subdivisions = Math.max(1, Math.round(S.subdivisions));
        this.cell = this.size / this.subdivisions; this.half = this.size / 2;
        const src = this.shaders(M), key = 'sea3d' + (++SeaSurface._ver);
        BABYLON.Effect.ShadersStore[key + 'VertexShader'] = src.vertex;
        BABYLON.Effect.ShadersStore[key + 'FragmentShader'] = src.fragment;
        const mesh = BABYLON.MeshBuilder.CreateGround('sea3d', { width: this.size, height: this.size, subdivisions: this.subdivisions }, scene);
        mesh.isPickable = false;
        mesh.receiveShadows = false;
        mesh.alwaysSelectAsActiveMesh = true;           // o deslocamento sai da caixa da malha: nunca descartar pelo frustum
        mesh.doNotSyncBoundingInfo = true;
        const mat = new BABYLON.ShaderMaterial('sea3dMat', scene, { vertex: key, fragment: key }, {
            attributes: ['position'],
            uniforms: ['world', 'view', 'viewProjection', 'cameraPosition', 'waves', 'time', 'seaRect', 'deepColor', 'shallowColor', 'skyColor',
                'specPower', 'sumA', 'seaLight', 'sunDir', 'sunColor', 'vFogInfos', 'vFogColor'],
            samplers: M ? ['seaMaskTex'] : [],
            defines: ['#define FOG'],
        });
        if (M && maskTex) mat.setTexture('seaMaskTex', maskTex);
        this._rect = new BABYLON.Vector4(0, 0, this.half, this.cell * this.EDGE_CELLS);
        this._light = new BABYLON.Vector4(1, 1, 1, 1);
        this._sunDir = new BABYLON.Vector3(0, 1, 0);
        this._sunColor = new BABYLON.Color3(1, 1, 1);
        this._deep = new BABYLON.Color3(); this._shallow = new BABYLON.Color3(); this._sky = new BABYLON.Color3();
        this._fogInfo = new BABYLON.Vector4(0, 0, 0, 0);
        mat.setVector4('seaRect', this._rect);
        mat.setVector4('seaLight', this._light);
        mat.setVector3('sunDir', this._sunDir);
        mat.setColor3('sunColor', this._sunColor);
        mat.setColor3('deepColor', this._deep); mat.setColor3('shallowColor', this._shallow); mat.setColor3('skyColor', this._sky);
        mat.setVector4('vFogInfos', this._fogInfo);
        mat.setColor3('vFogColor', scene.fogColor);
        mat.setFloat('time', 0);
        mesh.material = mat;
        this.mesh = mesh; this.mat = mat;
        this.applyState();
        return mesh;
    },
    _ver: 0,

    // Cores, brilho e ondas do estado de agora (SeaWaves.setState).
    applyState(): void {
        const m = this.mat;
        if (!m || !this._deep || !this._shallow || !this._sky) return;
        const W = SeaWaves;
        this._deep.copyFromFloats(W.deep[0], W.deep[1], W.deep[2]);
        this._shallow.copyFromFloats(W.shallow[0], W.shallow[1], W.shallow[2]);
        this._sky.copyFromFloats(W.sky[0], W.sky[1], W.sky[2]);
        m.setFloat('specPower', W.state.look.specularPower);
        m.setFloat('sumA', Math.max(1e-4, W.sumAmplitude));
        this._waves.length = 0;
        for (let i = 0; i < W.gpuWaves.length; i++) this._waves.push(W.gpuWaves[i]);
        m.setArray4('waves', this._waves);
    },

    // Leva a malha para (x, z), com passo de uma célula (a grade fica parada no mundo: a onda não "escorrega").
    follow(x: number, z: number): void {
        if (!this.mesh || !this._rect) return;
        const c = this.cell, cx = Math.round(x / c) * c, cz = Math.round(z / c) * c;
        if (cx !== this.cx || cz !== this.cz || this.mesh.position.x !== cx || this.mesh.position.z !== cz) {
            this.cx = cx; this.cz = cz;
            this.mesh.position.set(cx, 0, cz);
            this._rect.x = cx; this._rect.y = cz;
        }
    },

    // Uniformes do quadro: relógio, luz (os valores já quantizados do SeaClock) e a névoa da cena.
    frame(scene: BABYLON.Scene): void {
        const m = this.mat;
        if (!m || !this._light || !this._sunDir || !this._sunColor || !this._fogInfo) return;
        m.setFloat('time', SeaWaves.time);
        const K = SeaClock;
        this._light.set(K.tint[0], K.tint[1], K.tint[2], K.spec);
        this._sunDir.set(K.sunDir[0], K.sunDir[1], K.sunDir[2]);
        this._sunColor.copyFromFloats(K.sunColor[0], K.sunColor[1], K.sunColor[2]);
        const fogOn = scene.fogEnabled && scene.fogMode !== BABYLON.Scene.FOGMODE_NONE;
        this._fogInfo.set(fogOn ? scene.fogMode : 0, scene.fogStart, scene.fogEnd, scene.fogDensity);
    },

    setVisible(v: boolean): void {
        if (this.mesh && this.mesh.isEnabled() !== v) this.mesh.setEnabled(v);
    },

    get visible(): boolean { return !!this.mesh && this.mesh.isEnabled(); },

    dispose(): void {
        if (this.mesh) this.mesh.dispose(false, false);
        if (this.mat) this.mat.dispose(true, false);
        this.mesh = null; this.mat = null;
    },
};
