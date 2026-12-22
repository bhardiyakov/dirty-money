// GERADO de src/gfx/FilmPost.ts (sha1 7f0bbb2c885adadc77eade115c7fd9670194a69b) por `npm run build:water`. Não edite: mude o .ts e recompile.
// ============================================================================
// FilmPost: a curva de filme da passada final (render/Lighting.js, 'luzCor') e a versão em WGSL nativo dessa passada.
//
// A curva não é o ACES: a arte do jogo é pintada já em cor de tela, e o ACES lavava as copas e escurecia o asfalto. Aqui o meio fica
// como está e só o ALTO se dobra — do ombro até `white` (sol no capô, lâmpada, céu na poça), em vez de cortar em 1. A razão entre os
// canais é preservada até perto do branco: a luz forte não muda de matiz antes de estourar.
//
// O WebGL2 usa o GLSL de Lighting.GRADE_FS com `GLSL_CURVE`. O WebGPU usa `WGSL` inteiro, sem passar pelo conversor.
// ============================================================================
const FilmPost = {
    // Exposição da hora: de dia o sol abre a cena, de noite ela fica como estava (o breu é da direção de arte).
    exposure(night) {
        const F = Config.light.film, k = Math.max(0, Math.min(1, night));
        return F.exposureDay + (F.exposureNight - F.exposureDay) * k;
    },
    // film = (exposição, ombro, branco, -)
    apply(effect, night) {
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
    WGSL: `
        varying vUV: vec2<f32>;
        var textureSamplerSampler: sampler;
        var textureSampler: texture_2d<f32>;
        var bloomSamplerSampler: sampler;
        var bloomSampler: texture_2d<f32>;
        uniform film: vec4<f32>;
        uniform crt: vec4<f32>;
        uniform fx: vec4<f32>;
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
        uniform warm: f32;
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
            c = filmCurve(c);
            c = (c - 0.5) * uniforms.contrast + 0.5;
            let l = dot(c, LUMA);
            let lk = smoothstep(0.04, 0.6, l);
            c = mix(vec3<f32>(l), c, uniforms.saturation * mix(uniforms.darkSat, 1.0, lk));
            c = c * mix(uniforms.loT, uniforms.hiT, lk);
            c = c + uniforms.lift * (1.0 - c);
            let hi = max(c - 0.55, vec3<f32>(0.0));
            c = c - hi * hi / 0.9 * uniforms.roll;
            c = c * vec3<f32>(1.0 + uniforms.warm, 1.0 + uniforms.warm * 0.35, 1.0 - uniforms.warm * 0.6);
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
            fragmentOutputs.color = vec4<f32>(clamp(c, vec3<f32>(0.0), vec3<f32>(1.0)) * inside, base.a);
        }`,
};
