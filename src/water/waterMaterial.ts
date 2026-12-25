// ============================================================================
// O mar 3D na GPU: o que a malha perto da câmera (WaterShader) e o plano distante (WaterPlugin) têm em comum.
//
//   SeaShading   o GLSL comum: máscara de mar, Gerstner (deslocamento e normal analítica pela tangente e pela
//                binormal) e a cor (deepColor → shallowColor pela altura, Fresnel de Schlick com F0 = 0,02 misturando a água com o
//                céu, brilho Blinn-Phong com specularPower). Sai em dois sabores com O MESMO texto de conta:
//                  'uniform'  a malha perto da câmera: as 4 ondas chegam em `uniform vec4 waves[4]` = (dirX, dirZ, steepness,
//                             wavelength) e o relógio em `uniform float time`; por onda k = 2π/λ, c = √(9,81/k),
//                             f = k·(dir·xz − c·time), a = steepness/k;
//                  'baked'    o plano d'água antigo (material do mundo, CONGELADO: um uniforme poderia não ser reenviado): as ondas
//                             viram constantes no texto e a fase de cada uma (ω·t, o mesmo relógio) chega pela textura SeaClock.
//   SeaClock     textura 8 × 1 com o que muda a cada quadro para o plano antigo: fases, luz do dia, sol e onde a malha está. A malha
//                recebe os mesmos valores, já quantizados, por uniforme: as duas desenham igual na emenda.
//
// A normal é calculada por PIXEL, no ponto da grade (vGrid), com as 4 ondas. Ao longe (o pixel cobre mais de ~1/5 da onda) a onda curta
// sai da normal, para não piscar (WebGL2).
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
    sky: [0.5, 0.65, 0.8] as number[],

    create(scene: BABYLON.Scene): BABYLON.RawTexture {
        if (this.tex) return this.tex;
        const t = BABYLON.RawTexture.CreateRGBATexture(this.data, SEA_CLOCK_W, 1, scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
        t.wrapU = t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        t.name = 'seaClock';
        this.tex = t;
        return t;
    },

    _q(v: number): number { return Math.round(Math.min(1, Math.max(0, v)) * 255); },

    // px 0–3: fase da onda i (voltas, 16 bits: R alto, G baixo) e, no B dos três primeiros, a cor do céu · px 4: luz do dia (RGB / 2) e força do sol (A)
    // px 5: direção PARA o sol (RGB · 0,5 + 0,5) e malha ligada (A) · px 6: cor do sol (RGB) e meia largura da malha / 8 (A)
    // px 7: centro da malha em 1/4 u + 32768 (x em RG, z em BA)
    write(tint: number[], spec: number, sunDir: number[], sunColor: number[], active: boolean, cx: number, cz: number, half: number, sky: ArrayLike<number>): void {
        const D = this.data, q = this._q;
        for (let i = 0; i < SEA_MAX_WAVES; i++) {
            const v = Math.floor(SeaWaves.phase(i) * 65536) & 65535, o = i * 4;
            D[o] = v >> 8; D[o + 1] = v & 255; D[o + 2] = i < 3 ? q(sky[i]) : 0; D[o + 3] = 255;
        }
        const l = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
        for (let c = 0; c < 3; c++) {
            D[16 + c] = q(tint[c] / 2);
            D[20 + c] = q(sunDir[c] / l * 0.5 + 0.5);
            D[24 + c] = q(sunColor[c]);
        }
        D[19] = q(spec);
        D[23] = active ? 255 : 0;
        D[27] = Math.max(0, Math.min(255, Math.round(half / 8)));
        const ex = Math.max(0, Math.min(65535, Math.round(cx * 4) + 32768)), ez = Math.max(0, Math.min(65535, Math.round(cz * 4) + 32768));
        D[28] = ex >> 8; D[29] = ex & 255; D[30] = ez >> 8; D[31] = ez & 255;
        // (a mesma decodificação do shader)
        for (let c = 0; c < 3; c++) { this.tint[c] = D[16 + c] / 255 * 2; this.sunDir[c] = D[20 + c] / 255 * 2 - 1; this.sunColor[c] = D[24 + c] / 255; this.sky[c] = D[c * 4 + 2] / 255; }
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

    // Máscara de mar. A grade (tamanho, canto, célula) entra no texto; a textura é NEAREST e a interpolação é feita
    // aqui, com a mesma conta da CPU (SeaWaves.maskAt). Sem grade (página de teste sem mapa): tudo mar aberto, como na CPU.
    mask(M: SeaMask | null): string {
        const n = (v: number): string => this.n(v);
        if (!M) return `
            float seaMask(vec2 p) { return 1.0; }`;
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
            }`;
    },

    // As ondas de Gerstner, uma a uma (desenroladas). `body` usa d (direção), f (fase), a (amplitude × máscara), s (steepness ×
    // máscara) e L (comprimento de onda).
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
            uniform float time;` : `${this.clock()}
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
            #if defined(WEBGL2) || defined(WEBGPU)
                return length(fwidth(p));
            #else
                return 0.0;
            #endif
            }
            float seaFade(float L, float fp) { return 1.0 - smoothstep(0.2 * L, 0.5 * L, fp); }
            vec3 seaHash(vec2 p) {
                vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
                q += dot(q, q.yxz + 33.33);
                return fract((q.xxy + q.yzz) * q.zyx);
            }
            vec3 seaNoise(vec2 p) {
                vec2 i = floor(p), t = fract(p);
                t = t * t * (3.0 - 2.0 * t);
                return mix(mix(seaHash(i), seaHash(i + vec2(1.0, 0.0)), t.x), mix(seaHash(i + vec2(0.0, 1.0)), seaHash(i + 1.0), t.x), t.y);
            }
            // From afar the swell comes in groups, its crests wander and the ripples no pixel resolves blur what it mirrors. Without this the
            // sum of a few waves is a cloth of straight ridges up to the horizon. Returns the point to read the waves at and how much is left of them.
            vec3 seaAfar(vec2 p, float dist) {
                float far = smoothstep(110.0, 420.0, dist);
                vec3 a = seaNoise(p * 0.0095), b = seaNoise(p * 0.027 + 19.0);
                return vec3(p + ((a.xy - 0.5) * 30.0 + (b.xy - 0.5) * 9.0) * far, mix(1.0, 0.12 + 0.5 * a.z + 0.25 * b.z, far));
            }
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
                float F = 0.02 + 0.6 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
                vec3 H = normalize(sunD + V);
                return mix(water * tint, sky, F) + sunC * (pow(max(dot(N, H), 0.0), specPow) * spec);
            }`;
    },

    // Para o plano antigo (WaterPlugin, sabor 'baked'): as cores e o brilho do estado de agora, a luz do relógio e onde a malha está.
    baked(M: SeaMask | null): string {
        const L = SeaWaves.state.look, n = (v: number): string => this.n(v);
        return `${this.mask(M)}${this.waves('baked')}
            vec3 seaColorAt(vec3 N, vec3 V, float h) {
                vec4 l = seaPx(4.0), sd = seaPx(5.0), sc = seaPx(6.0);
                return seaShade(N, V, h, ${this.v3(SeaWaves.deep)}, ${this.v3(SeaWaves.shallow)}, vec3(seaPx(0.0).b, seaPx(1.0).b, seaPx(2.0).b), ${n(L.specularPower)},
                    ${n(Math.max(1e-4, SeaWaves.sumAmplitude))}, l.rgb * 2.0, l.a, normalize(sd.rgb * 2.0 - 1.0), sc.rgb);
            }`;
    },

    // A malha perto da câmera cobre este ponto? (ligada, dentro do quadrado dela.) Pede o seaPx: o do `waves('baked')` ou o de `clock`.
    clock(): string {
        return `
            uniform sampler2D seaClock;
            vec4 seaPx(float i) { return texture2D(seaClock, vec2((i + 0.5) / ${this.n(SEA_CLOCK_W)}, 0.5)); }`;
    },
    covered(): string {
        return `
            bool seaCovered(vec2 p) {
                if (seaPx(5.0).a < 0.5) return false;
                vec4 c = seaPx(7.0);
                vec2 ctr = (floor(vec2(c.r * 65280.0 + c.g * 255.0, c.b * 65280.0 + c.a * 255.0) + 0.5) - 32768.0) * 0.25;
                vec2 q = abs(p - ctr);
                return max(q.x, q.y) < floor(seaPx(6.0).a * 255.0 + 0.5) * 8.0 - 0.5;
            }`;
    },
};
