// ============================================================================
// Atmosphere: o ar entre o olho e as coisas. Uma conta só (HAZE) para prédios, chão, água, carros, gente e a base do céu.
//
//   distância  a névoa linear da cena (começo e fim no horizonte do aparelho, da cor do horizonte)
//   altura     o ar baixo é mais denso: a base dos quarteirões distantes some antes dos topos, e já a meia distância há um véu rente ao chão
//   cor        o longe perde saturação e o branco não fura a névoa; contra o sol ela acende no mesmo tom do céu (o lobo do SkyDome)
//
// O que a névoa precisa já vai em todo material no vFogInfos do Babylon (modo, começo, fim, densidade): nenhum uniform, #define ou
// textura a mais. A densidade guarda dois números: −(1000 + % da cor que sobra no fim) − véu baixo (fração, 0..0,99).
// GLSL no WebGL2; no WebGPU o mesmo texto passa pelo conversor do GfxBackend.
// ============================================================================

interface AtmosphereConfig {
    baseY: number;              // cota da água (m): onde o ar é mais denso
    falloff: number;            // 1/m: a densidade cai à metade a cada 1 ÷ falloff metros de altura
    low: number;                // véu rente ao chão, no máximo (0..0,99)
    lowRange: number;           // distância (m) em que o véu chega à metade
    desaturate: number;         // quanto o longe perde de cor (0..1)
    sunScatter: number;         // força do lobo do sol, no céu e na névoa
}

const Atmosphere = {
    // O sol visto no ar, para quem soma o lobo à névoa: direção (xyz) e cor × força. A mesma referência o tempo todo: nada é alocado.
    sunDir: new BABYLON.Vector4(0, 1, 0, 0),
    sunColor: new BABYLON.Vector4(0, 0, 0, 0),
    // Os includes originais do Babylon, com o que os nossos shaders esperam: o modo compatível do GpuCheck volta a eles.
    plain: '',

    update(): void {
        const S = typeof SkyDome !== 'undefined' ? SkyDome : null, inside = typeof Interiors !== 'undefined' && !!Interiors.active;
        const d = S && S.sunDir, c = S && S.sunCol, k = inside || !S ? 0 : (S.sunVis || 0) * Config.light.air.sunScatter;
        if (d) this.sunDir.set(d[0], d[1], d[2], 0);
        if (c) this.sunColor.set(c[0] * k, c[1] * k, c[2] * k, 0);
    },

    // A densidade que vai na cena (CompassCamera._applyFog). haze = o teto da névoa com o tempo de agora: fechou, o véu engrossa junto.
    get low(): number { return Math.min(0.99, Config.light.air.low); },
    density(haze: number): number { return -1000 - Math.round((1 - haze) * 100) - this.low; },

    // atmoHaze: quanto do ar cobre um ponto a d metros do olho, na altura y. F = começo, fim, teto dos topos, véu baixo.
    // atmoSea: a água vista rasante (rise = quanto o raio desce por metro) se dissolve antes de virar uma linha no horizonte.
    // atmoGlow: o lobo do sol na direção v. atmoSky: o que o céu soma à cor do horizonte nessa direção — a torre alta some na cor do
    // céu que está atrás dela, não na da base. atmoTint: a cor vista através do ar.
    glsl(): string {
        const A = Config.light.air, f = (v: number): string => v.toFixed(8);
        return `
        float atmoHaze(float d, float y, vec4 F) {
            float far = clamp((d - F.x) / max(F.y - F.x, 1.0), 0.0, 1.0);
            float dense = exp2(-max(y - ${f(A.baseY)}, 0.0) * ${f(A.falloff)});
            float veil = F.w * dense * (1.0 - exp2(-d * d * ${f(1 / (A.lowRange * A.lowRange))}));
            return min(1.0 - (1.0 - far * mix(far, 1.0, dense)) * (1.0 - veil), mix(F.z, 1.0, dense * far));
        }
        vec3 atmoGlow(vec3 v, vec3 sun, vec3 light) {
            float s = max(dot(v, sun), 0.0);
            return light * (s * s * s * s);
        }
        vec3 atmoSky(vec3 v, vec3 hor, vec3 zen, vec3 sun, vec3 light) {
            float up = clamp(v.y, 0.0, 1.0), t = 1.08 * (1.0 - exp2(-3.7 * up * smoothstep(-0.02, 0.14, up)));
            return (zen - hor) * t + atmoGlow(v, sun, light) * ((1.0 - up) * (1.0 - up) * (1.0 - up));
        }
        float atmoSea(float rise, float d) {
            return exp2(-rise * rise * 2500.0) * smoothstep(20.0, 260.0, d);
        }
        vec3 atmoTint(vec3 c, vec3 air, float k) {
            c = mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), k * ${f(A.desaturate)});
            return mix(min(c, vec3(mix(4.0, 0.9, k))), air, k);
        }`;
    },

    // Os includes de névoa do Babylon (StandardMaterial, água, sprites): a altura do ponto entra num varying ao lado da distância.
    // atmoSun (o que somar à cor da névoa naquele pixel: atmoSky ou atmoGlow) e atmoEdge (o atmoSea dele): quem tem o sol à mão e quem é água escreve antes da névoa.
    install(): void {
        const I = BABYLON.Effect.IncludesShadersStore, S = BABYLON.Effect.ShadersStore;
        this.plain = I.fogFragmentDeclaration + `#ifdef FOG
        vec3 atmoSun = vec3(0.0);
        float atmoEdge = 0.0;
        float atmoSea(float rise, float d) { return 0.0; }
        vec3 atmoGlow(vec3 v, vec3 sun, vec3 light) { return vec3(0.0); }
        vec3 atmoSky(vec3 v, vec3 hor, vec3 zen, vec3 sun, vec3 light) { return vec3(0.0); }
        vec3 atmoTint(vec3 c, vec3 air, float k) { return mix(c, air, k); }
        #endif\n`;
        I.fogVertexDeclaration = '#ifdef FOG\nvarying vec3 vFogDistance;\nvarying float vFogY;\n#endif\n';
        I.fogVertex = '#ifdef FOG\nvFogDistance=(view*worldPos).xyz;\nvFogY=worldPos.y;\n#endif\n';
        S.spritesVertexShader = S.spritesVertexShader.replace('vFogDistance=viewPos;', 'vFogDistance=viewPos;vFogY=position.y;');
        I.fogFragmentDeclaration = `#ifdef FOG
        uniform vec4 vFogInfos;
        uniform vec3 vFogColor;
        varying vec3 vFogDistance;
        varying float vFogY;
        vec3 atmoSun = vec3(0.0);
        float atmoEdge = 0.0;
        ${this.glsl()}
        float CalcFogFactor() {
            float d = length(vFogDistance), a = -vFogInfos.w - 1000.0;
            float air = a < 0.0 ? clamp((d - vFogInfos.y) / (vFogInfos.z - vFogInfos.y), 0.0, 1.0)
                : atmoHaze(d, vFogY, vec4(vFogInfos.yz, 1.0 - floor(a) * 0.01, fract(a)));
            return vFogInfos.x == 0.0 ? 1.0 : 1.0 - air;
        }
        #endif\n`;
        I.fogFragment = `#ifdef FOG
        color.rgb = atmoTint(color.rgb, vFogColor + atmoSun, max(1.0 - CalcFogFactor(), atmoEdge));
        #endif\n`;
    },
};

Atmosphere.install();
