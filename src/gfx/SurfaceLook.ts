// ============================================================================
// SurfaceLook: a resposta das superfícies ao sol e ao céu, em todo StandardMaterial do mundo (padrão dos consoles de 2008–2013).
//
//   chave  o sol pesa mais que o céu: o StandardMaterial corta a luz em 1, e aqui o que passa disso continua (HDR no alvo da cena)
//   sol    Blinn-Phong normalizado com Fresnel, só onde o sol bate (o mapa de sombra corta o brilho)
//   céu    ambiente analítico em dois tons (horizonte e zênite) com Fresnel de rasante: custa uma mistura, sem cubemap nem leitura de textura
//   chuva  o que é chão escurece e fica liso
//
// Uma família (FAMILIES) por tipo de superfície, escolhida pelo nome do material. Nenhuma textura a mais e um só #define: não multiplica
// as variantes de shader. `?superficie=0` desliga, `=1` força. No Baixo e no Mínimo só entra
// quando o detalhe barato veio do Automático e a placa aguenta (Config.perf.surfaceLook, core/Graphics.js).
// ============================================================================

interface SurfaceFamily {
    match: RegExp;
    spec: number;           // força do brilho do sol
    gloss: number;          // expoente do Blinn-Phong
    f0: number;             // reflexão de frente (0,04 = dielétrico comum)
    wet: number;            // quanto a chuva muda a superfície (0–1)
}

// Uniforms do quadro, os mesmos para todos os materiais. Cada um é um vec4 (16 bytes): sem preenchimento no UBO.
interface SurfaceFrame {
    sunDir: BABYLON.Vector4;        // xyz = direção PARA o sol, w = escuridão da sombra (0 = preta, 1 = sem sombra)
    sunColor: BABYLON.Vector4;      // rgb = cor × força, w = ganho do reflexo do céu
    zenith: BABYLON.Vector4;        // rgb, w = molhado (0–1)
    horizon: BABYLON.Vector4;       // rgb, w = quanto o molhado escurece
    key: BABYLON.Vector4;           // rgb = luz direta a mais (acima de 1: a curva de filme e o brilho cuidam do alto), w livre
    airDir: BABYLON.Vector4;        // o sol no ar (Atmosphere): direção e cor × força, para a névoa acender contra ele
    airSun: BABYLON.Vector4;
}

const SurfaceLook = {
    // A primeira que casa vale. As faixas de divisa (blend_*) ficam na família do piso delas: a emenda não pode brilhar diferente.
    FAMILIES: [
        { match: /glass|vidro/i, spec: 1.0, gloss: 160, f0: 0.08, wet: 0 },
        { match: /^(blend_)?(road|asphalt|sett)/, spec: 0.20, gloss: 20, f0: 0.04, wet: 1 },
        { match: /^roadDecals/, spec: 0.28, gloss: 30, f0: 0.04, wet: 1 },
        { match: /^(blend_)?([bx]?sidewalk|[bx]?curb|gutter|plaza|concrete)/, spec: 0.14, gloss: 16, f0: 0.035, wet: 0.8 },
        { match: /^(blend_)?(terrain|earth|dirt|grass|sand|forest)|Hill$|paoDeAcucar/i, spec: 0.04, gloss: 8, f0: 0.01, wet: 0.35 },
        { match: /^trees/, spec: 0.12, gloss: 12, f0: 0.015, wet: 0.15 },
        { match: /zinc|Steel|semaforo|poste|bomba|cctv/i, spec: 0.5, gloss: 44, f0: 0.10, wet: 0.2 },
        { match: /^roof_|Roof/, spec: 0.12, gloss: 16, f0: 0.03, wet: 0.5 },
        { match: /^shop|^pontoOnibus/, spec: 0.30, gloss: 36, f0: 0.05, wet: 0.1 },
        { match: /^facade|^walls|^farProxy/, spec: 0.08, gloss: 14, f0: 0.02, wet: 0.2 },
    ] as SurfaceFamily[],
    OTHER: { match: /./, spec: 0.16, gloss: 22, f0: 0.03, wet: 0.2 } as SurfaceFamily,
    // Água, impostores e o que é pintura ou luz pura já têm o próprio shader, ou não têm normal que preste.
    SKIP: /^water|lodImpostor|contactAO|Shadow|Blur|Glow|sala3d|celular|gpuCheck/,

    // A hora do jogo muda a luz um fio por quadro, e qualquer mudança aqui faz cada material reenviar o bloco inteiro de uniforms (~1,3 KB):
    // os valores só trocam quando algum andou mais que isto (metade de um tom de 8 bits).
    STEP: 0.002,

    frame: null as SurfaceFrame | null,
    _next: null as SurfaceFrame | null,
    _registered: false,

    // (lido uma vez: `on` é perguntado por material, em todo quadro)
    forced: ((): boolean | null => {
        const m = typeof location !== 'undefined' ? /[?&]superficie=([01])\b/.exec(location.search) : null;
        return m ? m[1] === '1' : null;
    })(),

    get on(): boolean {
        return this.forced ?? (Config.light.surface.on && Config.perf.surfaceLook !== false);
    },

    family(name: string): SurfaceFamily {
        return this.FAMILIES.find((f) => f.match.test(name)) || this.OTHER;
    },

    register(): void {
        if (this._registered || typeof BABYLON === 'undefined') return;
        this._registered = true;
        const zero = (): BABYLON.Vector4 => new BABYLON.Vector4(0, 0, 0, 0);
        const blank = (): SurfaceFrame => ({ sunDir: new BABYLON.Vector4(0, 1, 0, 1), sunColor: zero(), zenith: zero(), horizon: zero(), key: zero(), airDir: zero(), airSun: zero() });
        this.frame = blank();
        this._next = blank();
        // Em TODO StandardMaterial, mesmo nos que ficam de fora (SKIP, com o #define desligado): o shader compilado é dividido entre
        // materiais de mesmos defines, e o bloco de uniforms tem de ter o mesmo tamanho em todos.
        BABYLON.RegisterMaterialPlugin('SurfaceLook', (m) => {
            const plain = m instanceof BABYLON.StandardMaterial && m.getClassName() === 'StandardMaterial';
            return plain ? new SurfaceLookPlugin(m) : null;
        });
    },

    // Todo quadro, depois da hora e do tempo. Dentro dos interiores o sol e o céu não entram.
    update(game: GfxGame): void {
        const now = this.frame, f = this._next, ge = game.gameEngine;
        if (!now || !f) return;
        const S = Config.light.surface, sun = ge.sun, d = ge.sunDir, inside = typeof Interiors !== 'undefined' && !!Interiors.active;
        const force = inside ? 0 : Math.max(0, sun.intensity - 0.2) * S.sun, c = sun.diffuse;
        f.sunDir.set(-d.x, -d.y, -d.z, ge.shadowGenerator.getDarkness());
        f.sunColor.set(c.r * force, c.g * force, c.b * force, inside ? 0 : S.sky);
        f.key.set(c.r * force * S.key, c.g * force * S.key, c.b * force * S.key, 0);
        const zen = (typeof SkyDome !== 'undefined' && SkyDome.zen) || [0.2, 0.4, 0.8], fog = game.scene.fogColor;
        const wet = !inside && typeof Weather !== 'undefined' && Weather.cur ? Math.min(1, Weather.cur.k * 1.2) : 0;
        f.zenith.set(zen[0], zen[1], zen[2], wet);
        f.horizon.set(fog.r, fog.g, fog.b, S.wetDark);
        Atmosphere.update();
        f.airDir.copyFrom(Atmosphere.sunDir);
        f.airSun.copyFrom(Atmosphere.sunColor);
        const keys = Object.keys(now) as (keyof SurfaceFrame)[];
        if (keys.some((k) => !now[k].equalsWithEpsilon(f[k], this.STEP))) for (const k of keys) now[k].copyFrom(f[k]);
    },

    DEFINITIONS: `
        #ifdef SURFLOOK
        float slNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            vec4 h = fract(sin(vec4(dot(i, vec2(12.9, 78.2)), dot(i + vec2(1.0, 0.0), vec2(12.9, 78.2)),
                dot(i + vec2(0.0, 1.0), vec2(12.9, 78.2)), dot(i + vec2(1.0), vec2(12.9, 78.2)))) * 4375.85);
            return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
        }
        // rgb = luz somada, a = quanto da cor de baixo sobra (o que o céu reflete não vem do difuso)
        vec4 surfaceLook(vec3 P, vec3 N, vec3 V, vec3 albedo, float sunLit) {
            float ground = smoothstep(0.6, 0.95, N.y);
            float wet = slZenith.w * slMat.w * mix(0.35, 1.0, ground);
            // a água não cobre tudo por igual: a lâmina das poças espelha, o resto só escurece e ganha um pouco de brilho
            float pool = wet > 0.0 ? wet * ground * smoothstep(0.46, 0.62, slNoise(P.xz * 0.31) * 0.7 + slNoise(P.xz * 1.3) * 0.3) : 0.0;
            float gloss = mix(mix(slMat.y, 60.0, wet), 220.0, pool);
            float spec = mix(slMat.x, 0.55, wet);
            float grain = 0.45 + 1.1 * dot(albedo, vec3(0.299, 0.587, 0.114));     // o grão da foto vira grão no brilho
            vec3 L = slSunDir.xyz;
            vec3 H = normalize(V + L);
            float NoH = max(dot(N, H), 0.0);
            float lambert = max(dot(N, L), 0.0);
            float NoL = min(lambert * 4.0, 1.0);
            float VoH = max(dot(V, H), 0.0);
            N = normalize(mix(N, vec3(0.0, 1.0, 0.0), pool));                      // (a poça é plana: o relevo do asfalto some)
            float NoV = clamp(dot(N, V), 0.0, 1.0);
            float lobe = exp2(gloss * 1.4427 * (NoH - 1.0)) * (gloss + 8.0) * 0.0398;
            float fs = slMat.z + (1.0 - slMat.z) * exp2(-9.28 * VoH);
            vec3 sun = slSunColor.rgb * (min(lobe, 6.0) * spec * (0.35 + 4.0 * fs) * grain * NoL * sunLit);
            float R = clamp(2.0 * NoV * N.y - V.y, 0.0, 1.0);                      // altura do raio refletido
            vec3 sky = mix(slHorizon.rgb, slZenith.rgb, sqrt(R));
            float smoothness = clamp(gloss * 0.0055, 0.05, 1.0);
            float fr = (slMat.z + (1.0 - slMat.z) * exp2(-7.5 * NoV)) * smoothness;
            fr = max(fr, pool * (0.08 + 0.7 * exp2(-5.5 * NoV)));
            fr = clamp(fr * slSunColor.w * mix(0.55, 1.0, sunLit), 0.0, 0.85);
            vec3 key = albedo * slKey.rgb * (lambert * sunLit);
            return vec4(sun + key + sky * fr, (1.0 - fr) * (1.0 - slHorizon.w * wet) * (1.0 - 0.3 * pool));
        }
        #endif`,
    // (`shadow` é a do sol: ele é a última luz com sombra. Sem mapa de sombra ela vale 1)
    APPLY: `
        #ifdef SURFLOOK
        float slLit = clamp((shadow - slSunDir.w) / max(1.0 - slSunDir.w, 0.02), 0.0, 1.0);
        vec4 slOut = surfaceLook(vPositionW, normalW, viewDirectionW, baseColor.rgb, slSunDir.w > 0.985 ? 1.0 : slLit);
        color.rgb = color.rgb * slOut.a + slOut.rgb;
        #ifdef FOG
        atmoSun = atmoSky(-viewDirectionW, slHorizon.rgb, slZenith.rgb, slAirDir.xyz, slAirSun.rgb);
        #endif
        #endif`,
};

class SurfaceLookPlugin extends BABYLON.MaterialPluginBase {
    private readonly _family: SurfaceFamily;

    constructor(material: BABYLON.Material) {
        super(material, 'SurfaceLook', 260, { SURFLOOK: false });        // (antes do NightLight, 270: o céu não cobre a luz do poste)
        this._family = SurfaceLook.family(material.name);
        this._enable(true);
    }

    getClassName(): string { return 'SurfaceLookPlugin'; }

    prepareDefines(defines: BABYLON.MaterialDefines & { SURFLOOK?: boolean }): void {
        const m = this._material as BABYLON.StandardMaterial;            // (RegisterMaterialPlugin acima só entrega StandardMaterial)
        defines.SURFLOOK = SurfaceLook.on && !m.disableLighting && !SurfaceLook.SKIP.test(m.name);
    }

    getUniforms(): { ubo: { name: string; size: number; type: string }[]; fragment: string } {
        const names = ['slSunDir', 'slSunColor', 'slZenith', 'slHorizon', 'slKey', 'slAirDir', 'slAirSun', 'slMat'];
        return { ubo: names.map((name) => ({ name, size: 4, type: 'vec4' })), fragment: names.map((n) => `uniform vec4 ${n};`).join('\n') };
    }

    bindForSubMesh(ubo: BABYLON.UniformBuffer): void {
        const f = SurfaceLook.frame, m = this._family;
        if (!f) return;
        ubo.updateVector4('slSunDir', f.sunDir);
        ubo.updateVector4('slSunColor', f.sunColor);
        ubo.updateVector4('slZenith', f.zenith);
        ubo.updateVector4('slHorizon', f.horizon);
        ubo.updateVector4('slKey', f.key);
        ubo.updateVector4('slAirDir', f.airDir);
        ubo.updateVector4('slAirSun', f.airSun);
        ubo.updateFloat4('slMat', m.spec, m.gloss, m.f0, m.wet);
    }

    getCustomCode(shaderType: string): { [point: string]: string } | null {
        if (shaderType !== 'fragment') return null;
        return { CUSTOM_FRAGMENT_DEFINITIONS: SurfaceLook.DEFINITIONS, CUSTOM_FRAGMENT_BEFORE_FOG: SurfaceLook.APPLY };
    }
}

SurfaceLook.register();
