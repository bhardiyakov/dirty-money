// ============================================================================
// GroundVariety: the ground IN USE (Config.art.groundVariety; `?chao=0` turns it off). The textures of the streets, the sidewalks and the open
// ground repeat every few metres; this draws over them, in the shader, what does not repeat: the wide stains of a surface people have used for
// years. Nothing here has an outline: patches, stones, slabs and lanes come from the textures and from the mesh, so that a shape on the ground
// always means something (a pavement of the block, a lane, a pothole).
//
// MAP OF WEAR (a texture of 256 × 256 over the whole world, ~10 u per texel, made while loading): R = age, A = dirt, by the district of the
// nearest block and a slow noise.
// SHADER (a plugin on the materials of the ground), by kind:
//   asphalt   wide stains, the greyer tone of the old one, dust where there is dirt
//   paving    the same, softer: sidewalks, squares, yards of concrete, kerbs
//   earth     damp patches, loose gravel, small stones      sand   the ripples of the wind      grass   dry patches
// The fine detail fades with the distance (no shimmer). It costs one read of the map and two or three noises per pixel.
//   GroundVariety.on    build() (after CityGrid)    apply(material, kind)    zoneAt(x, z)
// ============================================================================

const GroundVariety = {
    get on() {
        if (typeof location !== 'undefined' && /[?&]chao=0\b/.test(location.search)) return false;
        return !!(typeof Config !== 'undefined' && Config.art && Config.art.groundVariety !== false);
    },
    N: 256,
    KIND: { asphalt: 1, paving: 2, earth: 3, sand: 4, grass: 5 },
    tex: null,
    // [age, dirt] by district
    DISTRICT: {
        downtown: [0.45, 0.3], commercial: [0.55, 0.35], residential: [0.5, 0.3], industrial: [0.85, 0.65], port: [0.9, 0.7], park: [0.4, 0.3], forest: [0.75, 0.6],
        beach: [0.25, 0.35], plaza: [0.35, 0.25], resort: [0.2, 0.15], favela: [0.95, 0.85], lagoa: [0.15, 0.12], zonasul: [0.2, 0.15],
    },
    DEF: [0.6, 0.4],

    build() {
        if (!this.on || typeof CityGrid === 'undefined') return null;
        const t0 = performance.now(), W = Config.world, N = this.N, sx = (W.maxX - W.minX) / N, sz = (W.maxZ - W.minZ) / N;
        const val = new Array(N * N).fill(null);
        const H = (x, z, s) => { let h = (Math.round(x) * 73856093) ^ (Math.round(z) * 19349663) ^ (s * 83492791); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
        const noise = (x, z, s) => {
            const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
            const a = H(i, j, s), b = H(i + 1, j, s), c = H(i, j + 1, s), d = H(i + 1, j + 1, s);
            return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
        };
        // 1) the texels inside a block: its district
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
            const b = CityGrid._blockAtPoint(W.minX + (i + 0.5) * sx, W.minZ + (j + 0.5) * sz);
            if (b) val[j * N + i] = this.DISTRICT[b.district] || this.DEF;
        }
        // 2) the streets between the blocks: the one of the neighbour, a few steps away
        for (let pass = 0; pass < 4; pass++) {
            const next = val.slice();
            for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
                if (val[j * N + i]) continue;
                for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
                    const a = i + di, b = j + dj;
                    if (a >= 0 && b >= 0 && a < N && b < N && val[b * N + a]) { next[j * N + i] = val[b * N + a]; break; }
                }
            }
            for (let k = 0; k < val.length; k++) val[k] = next[k];
        }
        // 3) the numbers, with the noise
        const D = new Uint8Array(N * N * 4), byte = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
            const [age, dirt] = val[j * N + i] || this.DEF, k = (j * N + i) * 4;
            D[k] = byte(age + (noise(i / 6, j / 6, 11) - 0.5) * 0.7 + (noise(i / 2, j / 2, 12) - 0.5) * 0.25);
            D[k + 3] = byte(dirt + (noise(i / 3, j / 3, 16) - 0.5) * 0.5);
        }
        this._data = D;
        const sc = BABYLON.Engine.LastCreatedScene;
        const tex = this.tex = new BABYLON.RawTexture(D, N, N, BABYLON.Constants.TEXTUREFORMAT_RGBA, sc, false, false, BABYLON.Texture.BILINEAR_SAMPLINGMODE);
        tex.wrapU = tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        tex.name = 'groundZones';
        this.P = [W.minX, W.minZ, 1 / (W.maxX - W.minX), 1 / (W.maxZ - W.minZ)];
        console.log(`[CHÃO] mapa de desgaste ${N}×${N} em ${Math.round(performance.now() - t0)} ms`);
        return tex;
    },
    // The wear at a point of the world: { age, dirt } (0–1).
    zoneAt(x, z) {
        const D = this._data, W = Config.world, N = this.N;
        if (!D) return null;
        const i = Math.max(0, Math.min(N - 1, Math.floor((x - W.minX) / (W.maxX - W.minX) * N))), j = Math.max(0, Math.min(N - 1, Math.floor((z - W.minZ) / (W.maxZ - W.minZ) * N))), k = (j * N + i) * 4;
        return { age: D[k] / 255, dirt: D[k + 3] / 255 };
    },

    apply(m, kind) {
        if (!this.on || !m) return m;
        if (!this.tex) this.build();
        if (!this.tex) return m;
        if (!this._cls) this._cls = this._plugin();
        new this._cls(m, this.KIND[kind] || 0);
        return m;
    },

    _plugin() {
        const GV = this;
        return class GroundVarietyPlugin extends BABYLON.MaterialPluginBase {
            constructor(m, kind) { super(m, 'GroundVariety', 128, { GROUNDVAR: false, GVKIND: 0 }); this.kind = kind; this._enable(true); }
            getClassName() { return 'GroundVarietyPlugin'; }
            prepareDefines(d) { d.GROUNDVAR = !GroundVariety._lite; d.GVKIND = this.kind; }      // (each kind compiles only its own drawing; _lite: to measure without it)
            getSamplers(s) { s.push('gvTex'); }
            getUniforms() { return { ubo: [{ name: 'gvP', size: 4, type: 'vec4' }, { name: 'gvK', size: 4, type: 'vec4' }], fragment: 'uniform vec4 gvP;\nuniform vec4 gvK;' }; }
            bindForSubMesh(ub) {
                const P = GV.P;
                ub.updateFloat4('gvP', P[0], P[1], P[2], P[3]);
                ub.updateFloat4('gvK', this.kind, GV.shade, 0, 0);
                ub.setTexture('gvTex', GV.tex);
            }
            getCustomCode(type) {
                if (type !== 'fragment') return null;
                return { CUSTOM_FRAGMENT_DEFINITIONS: GroundVariety.GLSL_DEFS, CUSTOM_FRAGMENT_BEFORE_LIGHTS: GroundVariety.GLSL_MAIN };
            }
        };
    },
    shade: 1,
};

// (no semicolon in a GLSL comment: Babylon cuts the line there, so the comments stay out of the strings)
GroundVariety.GLSL_DEFS = `
#ifdef GROUNDVAR
uniform sampler2D gvTex;
float gvh(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gvn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gvh(i), gvh(i + vec2(1.0, 0.0)), f.x), mix(gvh(i + vec2(0.0, 1.0)), gvh(i + vec2(1.0, 1.0)), f.x), f.y); }
float gvdet(float size, float fw) { return 1.0 - smoothstep(size * 0.1, size * 0.45, fw); }
#endif`;

GroundVariety.GLSL_MAIN = `
#ifdef GROUNDVAR
if (gvK.y > 0.5 && normalW.y > 0.6) {
    vec2 W = vPositionW.xz;
    vec4 Z = texture2D(gvTex, (W - gvP.xy) * gvP.zw);
    #if defined(WEBGL2) || defined(WEBGPU)
    float fw = max(length(fwidth(W)), 0.0005);
    #else
    float fw = 0.03;
    #endif
    vec3 c = baseColor.rgb;
    float big = gvn(W * 0.11);
#if GVKIND == 1
    float mid = gvn(W * 0.43 + 17.0);
    c *= 1.0 + (big - 0.5) * 0.12 + (mid - 0.5) * 0.08;
    c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(1.13, 1.11, 1.07), Z.r * 0.5);
    c = mix(c, c * vec3(1.06, 1.0, 0.92), smoothstep(0.45, 0.8, mid) * Z.a * 0.5);
#endif
#if GVKIND == 2
    float mid = gvn(W * 0.37 + 5.0);
    c *= 1.0 + (big - 0.5) * 0.1 + (mid - 0.5) * 0.06;
    c = mix(c, c * vec3(0.86, 0.83, 0.78), smoothstep(0.42, 0.85, big * 0.6 + mid * 0.4) * (0.2 + Z.a * 0.8));
#endif
#if GVKIND == 3
    float wet = smoothstep(0.6, 0.85, big);
    c = mix(c, c * vec3(0.66, 0.62, 0.58), wet * 0.6);
    vec2 gp = W * 22.0, gi = floor(gp), go = fract(gp) - 0.5 - (vec2(gvh(gi + 7.0), gvh(gi + 9.0)) - 0.5) * 0.4;
    float gr = 1.0 - smoothstep(0.2, 0.34, length(go * vec2(1.0, 0.8 + 0.6 * gvh(gi + 5.0)))), dg = gvdet(0.04, fw);
    c = mix(c, mix(vec3(0.55, 0.54, 0.52), vec3(0.35, 0.33, 0.3), gvh(gi + 3.0)), step(0.9, gvh(gi)) * gr * dg * (0.4 + Z.a * 0.5));
    vec2 sp = fract(W / 0.7) - 0.5, si = floor(W / 0.7);
    float hs = gvh(si);
    if (hs > 0.82) c = mix(c, vec3(0.5, 0.48, 0.45) * (0.8 + 0.4 * gvh(si + 2.0)), (1.0 - smoothstep(0.06, 0.09, length(sp - (vec2(gvh(si + 4.0), gvh(si + 5.0)) - 0.5) * 0.6))) * gvdet(0.08, fw));
    c *= 0.9 + 0.18 * gvn(W * 3.0);
#endif
#if GVKIND == 4
    float rp = sin(W.x * 4.2 + W.y * 1.3 + gvn(W * 0.5) * 6.0);
    c *= 1.0 + 0.05 * rp * gvdet(0.4, fw);
    c *= 0.94 + 0.1 * gvn(W * 0.6);
    c = mix(c, c * vec3(0.86, 0.84, 0.8), smoothstep(0.7, 0.9, big) * 0.5);
#endif
#if GVKIND == 5
    float dry = smoothstep(0.62, 0.82, big);
    c = mix(c, c * vec3(1.18, 1.08, 0.72), dry * 0.45);
    c *= 0.9 + 0.16 * gvn(W * 1.3);
#endif
    baseColor.rgb = c;
}
#endif`;
