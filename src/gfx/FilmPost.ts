// ============================================================================
// FilmPost: a curva de filme e a COR DE FOTO da passada final (render/Lighting.js, 'luzCor') e a versão em WGSL nativo dessa passada.
//
// A curva não é o ACES: a arte do jogo é pintada já em cor de tela, e o ACES lavava as copas e escurecia o asfalto. Aqui o meio fica
// como está e só o ALTO se dobra — do ombro até `white` (sol no capô, lâmpada, céu na poça), em vez de cortar em 1. A razão entre os
// canais é preservada até perto do branco: a luz forte não muda de matiz antes de estourar.
//
// THE COLOURS OF A PHOTO (Config.light.photo; measured in street photos of Rio, docs/filtro-rio.md; `?filtro=0` or the graphics menu turn it
// off). A real street has little colour: its greys are neutral, its greens dull, and only what shines is vivid. For every pixel, after the curve:
//   balance   the white of the midday sun is white (r, g, b multipliers)
//   cut       how much the channel that stands out over the other two gives up (r, g, b): the green of the leaves
//   fill      how much of what the channel that is behind lacks comes back (r: cyan, g: magenta, b: yellow): sand, stone, the walls in cream
//   squeeze   the stronger the colour the more it gives in; from there up to the pure colours (a lamp, a traffic light, a taxi) it lets go again
// Some twenty sums and no texture read: the same in every preset, phones too.
//
// O WebGL2 usa o GLSL de Lighting.GRADE_FS com `GLSL_CURVE`. O WebGPU usa `WGSL` inteiro, sem passar pelo conversor.
// ============================================================================

interface PhotoConfig {
    balance: number[];
    cut: number[];
    fill: number[];
    squeeze: number;
    saturation: number;         // of the weak colours (the strong ones: × 1 ÷ (1 + squeeze × how strong))
    night: number;              // how much of all this is left at night, when the lamps are the colour there is (0..1)
}

const FilmPost = {
    // `?filtro=0`: the colours as the scene has them.
    photoOff: typeof location !== 'undefined' && /[?&]filtro=0\b/.test(location.search),

    // How much of the photo colours applies at this hour (1 by day).
    photoWeight(night: number): number {
        return this.photoOff || Config.perf.photo === false ? 0 : 1 + (Config.light.photo.night - 1) * Math.max(0, Math.min(1, night));
    },

    // The uniforms of the photo colours; returns what the saturation of the pass is multiplied by.
    applyPhoto(effect: BABYLON.Effect, night: number): number {
        const P = Config.light.photo, k = this.photoWeight(night), B = P.balance, C = P.cut, F = P.fill;
        effect.setFloat3('balance', 1 + (B[0] - 1) * k, 1 + (B[1] - 1) * k, 1 + (B[2] - 1) * k);
        effect.setFloat3('cut', C[0] * k, C[1] * k, C[2] * k);
        effect.setFloat3('fill', F[0] * k, F[1] * k, F[2] * k);
        effect.setFloat('squeeze', P.squeeze * k);
        return 1 + (P.saturation - 1) * k;
    },

    // Exposição da hora: de dia o sol abre a cena, de noite ela fica como estava (o breu é da direção de arte).
    exposure(night: number): number {
        const F = Config.light.film, k = Math.max(0, Math.min(1, night));
        return F.exposureDay + (F.exposureNight - F.exposureDay) * k;
    },

    // film = (exposição, ombro, branco, -)
    apply(effect: BABYLON.Effect, night: number): void {
        const F = Config.light.film;
        effect.setFloat4('film', this.exposure(night), F.shoulder, F.white, 0);
    },

    GLSL_CURVE: `
        uniform vec4 film;
        vec3 filmCurve(vec3 c) {
            c *= film.x;
            float peak = max(max(c.r, c.g), max(c.b, 1e-4));
            float over = max(peak - film.y, 0.0), room = 1.0 - film.y, reach = max(film.z - film.y, 1e-3);
            float bent = over * (1.0 + over * (room / (reach * reach))) / (1.0 + over / room);     // Reinhard com branco: 0 em 0, room em reach
            float top = min(peak, film.y) + min(bent, room);
            vec3 kept = c * (top / peak);
            return mix(kept, vec3(top), 0.35 * smoothstep(1.15, film.z, peak));                   // só o que estoura perde a cor
        }`,

    // photoTint: balance, cut and fill. photoKeep: how much of its saturation a colour keeps.
    GLSL_PHOTO: `
        uniform vec3 balance, cut, fill;
        uniform float squeeze;
        vec3 photoTint(vec3 c) {
            c *= balance;
            vec3 a = c.gbr, b = c.brg;
            return c + max(min(a, b) - c, 0.0) * fill - max(c - max(a, b), 0.0) * cut;
        }
        float photoKeep(vec3 c) {
            float span = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
            return 1.0 / (1.0 + squeeze * span * (1.0 - smoothstep(0.45, 0.9, span)));
        }
        // half a level of noise that stays where it is: the even sky does not show the steps of 8 bits
        float dither(vec2 px) {
            return (fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
        }`,

    WGSL: `
        varying vUV: vec2<f32>;
        var textureSamplerSampler: sampler;
        var textureSampler: texture_2d<f32>;
        var bloomSamplerSampler: sampler;
        var bloomSampler: texture_2d<f32>;
        uniform film: vec4<f32>;
        uniform crt: vec4<f32>;
        uniform fx: vec4<f32>;
        uniform balance: vec3<f32>;
        uniform squeeze: f32;
        uniform cut: vec3<f32>;
        uniform fill: vec3<f32>;
        uniform hiT: vec3<f32>;
        uniform contrast: f32;
        uniform loT: vec3<f32>;
        uniform saturation: f32;
        uniform texel: vec2<f32>;
        uniform screen: vec2<f32>;
        uniform darkSat: f32;
        uniform soften: f32;
        uniform bloom: f32;
        uniform bloomK: f32;
        uniform lift: f32;
        uniform roll: f32;
        uniform vig: f32;
        uniform crtAb: f32;

        const LUMA = vec3<f32>(0.2126, 0.7152, 0.0722);

        // LOD explícito: a cena não tem mipmap, e assim a leitura pode ficar dentro de desvio
        fn scene(uv: vec2<f32>) -> vec3<f32> {
            return textureSampleLevel(textureSampler, textureSamplerSampler, uv, 0.0).rgb;
        }

        fn filmCurve(color: vec3<f32>) -> vec3<f32> {
            let c = color * uniforms.film.x;
            let shoulder = uniforms.film.y;
            let peak = max(max(c.r, c.g), max(c.b, 1e-4));
            let over = max(peak - shoulder, 0.0);
            let room = 1.0 - shoulder;
            let reach = max(uniforms.film.z - shoulder, 1e-3);
            let bent = over * (1.0 + over * (room / (reach * reach))) / (1.0 + over / room);
            let top = min(peak, shoulder) + min(bent, room);
            return mix(c * (top / peak), vec3<f32>(top), 0.35 * smoothstep(1.15, uniforms.film.z, peak));
        }

        fn photoTint(color: vec3<f32>) -> vec3<f32> {
            let c = color * uniforms.balance;
            let a = c.gbr;
            let b = c.brg;
            return c + max(min(a, b) - c, vec3<f32>(0.0)) * uniforms.fill - max(c - max(a, b), vec3<f32>(0.0)) * uniforms.cut;
        }

        fn photoKeep(c: vec3<f32>) -> f32 {
            let span = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
            return 1.0 / (1.0 + uniforms.squeeze * span * (1.0 - smoothstep(0.45, 0.9, span)));
        }

        fn dither(px: vec2<f32>) -> f32 {
            return (fract(52.9829189 * fract(dot(px, vec2<f32>(0.06711056, 0.00583715)))) - 0.5) / 255.0;
        }

        @fragment
        fn main(input: FragmentInputs) -> FragmentOutputs {
            var uv = input.vUV;
            var inside = 1.0;
            if (uniforms.crt.x >= 0.0) {
                var bc = uv * 2.0 - 1.0;
                bc = bc * (1.0 + uniforms.crt.x * dot(bc, bc));
                uv = bc * 0.5 + 0.5;
                inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
                uv = clamp(uv, vec2<f32>(0.0), vec2<f32>(1.0));
            }
            let base = textureSampleLevel(textureSampler, textureSamplerSampler, uv, 0.0);
            var c = base.rgb;
            let q = uv - 0.5;
            let rr = dot(q, q);
            if (uniforms.soften > 0.0) {
                let t = uniforms.texel * 0.7;
                let s = scene(uv + vec2<f32>(t.x, t.y * 0.4)) + scene(uv - vec2<f32>(t.x, t.y * 0.4))
                      + scene(uv + vec2<f32>(-t.x * 0.4, t.y)) + scene(uv + vec2<f32>(t.x * 0.4, -t.y));
                c = mix(c, s * 0.25, min(uniforms.soften, 1.0));
            }
            c = c + textureSampleLevel(bloomSampler, bloomSamplerSampler, uv, 0.0).rgb * uniforms.bloomK;
            if (uniforms.crtAb > 0.0 && uniforms.crt.x >= 0.0) {
                let sh = q * uniforms.crtAb * rr * 4.0;
                c.r = mix(c.r, scene(uv + sh).r, 0.8);
                c.b = mix(c.b, scene(uv - sh).b, 0.8);
            }
            if (uniforms.fx.x > 0.003) {
                let edge = smoothstep(0.03, 0.4, rr);
                var a = c;
                for (var i = 1; i <= 5; i++) { a = a + scene(uv - q * uniforms.fx.x * edge * 0.01 * f32(i)); }
                c = mix(c, a / 6.0, clamp(uniforms.fx.x * 1.1, 0.0, 0.85) * edge);
            }
            if (uniforms.fx.y > 0.003) {
                let o = q * uniforms.fx.y * 0.035;
                c.r = mix(c.r, scene(uv + o).r, 0.85);
                c.b = mix(c.b, scene(uv - o).b, 0.85);
            }
            c = photoTint(filmCurve(c));
            let l = dot(c, LUMA);
            let lk = smoothstep(0.04, 0.6, l);
            c = mix(vec3<f32>(l), c, uniforms.saturation * photoKeep(c) * mix(uniforms.darkSat, 1.0, lk));
            c = (c - 0.5) * uniforms.contrast + 0.5;
            c = c * mix(uniforms.loT, uniforms.hiT, lk);
            c = c + uniforms.lift * (1.0 - c);
            let hi = max(c - 0.55, vec3<f32>(0.0));
            c = c - hi * hi / 0.9 * uniforms.roll;
            c = c * (1.0 - uniforms.vig * smoothstep(0.25, 0.75, rr * 2.0));
            if (uniforms.fx.z > 0.003) {
                let pulse = 0.62 + 0.38 * sin(uniforms.fx.w * 6.6);
                let rim = smoothstep(0.1, 0.62, rr * 2.0);
                c = mix(c, vec3<f32>(dot(c, LUMA)) * vec3<f32>(1.05, 0.93, 0.9), uniforms.fx.z * 0.62);
                c = c * (1.0 - uniforms.fx.z * pulse * 0.5 * rim);
                c.r = c.r + uniforms.fx.z * pulse * 0.09 * rim;
            }
            if (uniforms.crt.x >= 0.0) {
                let line = 0.5 + 0.5 * cos(uv.y * uniforms.screen.y * uniforms.crt.z * 6.2831853);
                c = c * (1.0 - uniforms.crt.y * (1.0 - line)) * (1.0 - uniforms.crt.w * smoothstep(0.35, 1.25, rr * 4.0));
            }
            c = c + dither(input.vUV * uniforms.screen);
            fragmentOutputs.color = vec4<f32>(clamp(c, vec3<f32>(0.0), vec3<f32>(1.0)) * inside, base.a);
        }`,
};
