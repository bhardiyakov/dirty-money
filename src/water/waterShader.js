// GERADO de src/water/waterShader.ts (sha1 9d7f81c74091052f74f8cc2ea2c482be2c5c6c04) por `npm run build:water`. Não edite: mude o .ts e recompile.
// ============================================================================
// WaterShader: o GLSL da água perto da câmera (a malha do WaterSystem). Mar, orla e água doce no mesmo material.
//
//   vértice   Gerstner (o texto do SeaShading, a mesma conta da CPU) já com a onda baixando no banco de areia (máscara de mar)
//   pixel     1. normal = Gerstner + marolas curtas (que somem quando ficam menores que o pixel)
//             2. o que está embaixo: a cena submersa (cor + profundidade do WaterSystem), deslocada pela normal. O deslocamento
//                encolhe com a coluna d'água, então na beira ele é zero; se a leitura deslocada cair em algo ACIMA da superfície ou na
//                frente dela, vale a leitura reta (sem halo). Sem a cena submersa, ou fora dela, o fundo é o do perfil (areia lisa)
//             3. Beer-Lambert por canal: T = exp(−absorção · (caminho do olho + caminho da luz)); fundo · T + cor da água · (1 − T)
//             4. Fresnel com o céu da hora, brilho do sol e as luzes da noite (NightLights)
//             5. espuma: a arrebentação (surfFoam: a mesma da areia, no WaterPlugin), o contato com quem está na água e, com mar
//                bravo, as cristas
//
// Sem a refração (WATER_RT desligado: aparelho fraco) a água é translúcida: alfa = 1 − T médio, por cima do que já foi desenhado.
// (Nada de ponto e vírgula nos comentários GLSL: o Babylon parte o código por eles.)
// ============================================================================
const WaterShader = {
    UNIFORMS: ['world', 'view', 'viewProjection', 'cameraPosition', 'waves', 'time', 'seaRect', 'bedRect', 'absorb', 'absorbFresh', 'scatterShallow',
        'scatterDeep', 'scatterFresh', 'sandColor', 'optics', 'skyColor', 'specPower', 'sumA', 'seaLight', 'sunDir', 'sunColor', 'surf', 'rtInfo', 'nightP',
        'nightW', 'vFogInfos', 'vFogColor', 'airDir', 'airSun'],
    SAMPLERS: ['seaMaskTex', 'bedTex', 'sceneTex', 'depthTex', 'nightTex'],
    vertex(M) {
        return `
            precision highp float;
            attribute vec3 position;
            uniform mat4 world;
            uniform mat4 view;
            uniform mat4 viewProjection;
            uniform vec4 seaRect;                       // centro (x, z), de onde a onda começa a achatar, onde ela some
            varying vec2 vGrid;
            varying vec3 vPos;
            #include<fogVertexDeclaration>
            ${SeaShading.mask(M)}${SeaShading.waves('uniform', true)}
            void main(void) {
                vec4 worldPos = world * vec4(position, 1.0);
                vec2 p = worldPos.xz, q = abs(p - seaRect.xy);
                float near = 1.0 - smoothstep(seaRect.z, seaRect.w, max(q.x, q.y));
                worldPos.xyz += seaDisp(p, seaMask(p)) * near;
                vGrid = p;
                vPos = worldPos.xyz;
                gl_Position = viewProjection * worldPos;
                #include<fogVertex>
            }`;
    },
    fragment(M) {
        return `
            precision highp float;
            precision highp sampler2D;
            varying vec2 vGrid;
            varying vec3 vPos;
            uniform mat4 view;
            uniform vec3 cameraPosition;
            uniform vec4 bedRect;                       // canto (x, z) e 1 / tamanho da grade do fundo
            uniform vec3 absorb;                        // absorção por metro (RGB): mar e água doce
            uniform vec3 absorbFresh;
            uniform vec3 scatterShallow;                // a cor que a água devolve: rasa, funda, doce
            uniform vec3 scatterDeep;
            uniform vec3 scatterFresh;
            uniform vec3 sandColor;
            uniform vec4 optics;                        // refração, metros até a cor funda, força da espuma, força das marolas
            uniform vec3 skyColor;
            uniform float specPower;
            uniform float sumA;
            uniform vec4 seaLight;                      // luz da hora (RGB) e força do sol (A)
            uniform vec3 sunDir;                        // PARA o sol
            uniform vec3 sunColor;
            uniform vec4 surf;                          // fase da onda na orla (0..1), qual onda é, força do mar
            uniform vec4 rtInfo;                        // 1 / tela (x, y), perto e longe da câmera (longe 0 = cena submersa parada)
            uniform vec4 nightP;                        // o campo de luz da noite (NightLights.P e .W)
            uniform vec4 nightW;
            uniform vec4 airDir;                        // o sol no ar (Atmosphere): a névoa sobre a água acende contra ele
            uniform vec4 airSun;
            uniform sampler2D bedTex;                   // R = distância até a linha d'água, G = água doce
            uniform sampler2D nightTex;
            #ifdef WATER_RT
            uniform sampler2D sceneTex;
            uniform sampler2D depthTex;
            #endif
            #include<fogFragmentDeclaration>
            ${SeaShading.mask(M)}${SeaShading.waves('uniform')}
            ${WaterMath.profileGlsl()}
            ${WaterMath.beyondGlsl()}
            ${typeof Water !== 'undefined' ? Water.surfGlsl() : 'float surfFoam(vec2 q, float s, float ph, float which, float M, float foot) { return 0.0; } float surfBlur(float foot) { return 0.0; } float foamTone(vec2 q, float foot) { return 1.0; }'}
            // marolas curtas: inclinação (x, z) de cinco ondinhas, com o passo entortado por ruído para não virar grade
            vec2 ripples(vec2 p, float fp) {
                vec2 r = vec2(0.0);
                p += vec2(sin(p.y * 0.23 + time * 0.11), sin(p.x * 0.19 - time * 0.13)) * 1.7;
                for (int i = 0; i < 5; i++) {
                    float n = float(i), a = n * 2.4 + 0.7, L = 1.9 - n * 0.33, k = 6.2831853 / L;
                    vec2 d = vec2(cos(a), sin(a));
                    r += d * cos(k * dot(d, p) - sqrt(9.81 * k) * time) * (1.0 - smoothstep(0.15 * L, 0.45 * L, fp));
                }
                return r * 0.034;
            }
            #ifdef WATER_RT
            float viewZ(vec2 uv) {                      // distância da câmera (ao longo do eixo dela) do que está desenhado em uv
                float n = rtInfo.z, f = rtInfo.w, d = texture2D(depthTex, uv).r * 2.0 - 1.0;
                return 2.0 * n * f / (f + n - d * (f - n));
            }
            #endif
            void main(void) {
                vec2 bedUv = (vPos.xz - bedRect.xy) * bedRect.zw, b = texture2D(bedTex, bedUv).rg;
                float s = beyondMap(b.x, bedUv, 1.0 / bedRect.zw), fresh = b.y;
                if (s <= 0.0) discard;                                            // (terra: nem água nem espuma)
                float bed = bedProfile(s), column = max(0.0, vPos.y + bed);
                float fp = seaFootprint(vGrid), m = seaMask(vGrid);
                vec3 afar = seaAfar(vGrid, length(cameraPosition - vPos));
                vec4 nh = seaNormalH(afar.xy, m * afar.z, fp);
                vec2 rp = ripples(vPos.xz, fp) * optics.w * mix(1.0, 0.55, fresh) * smoothstep(0.0, 0.5, column);
                vec3 N = normalize(vec3(nh.x - rp.x, nh.y, nh.z - rp.y)), toCam = cameraPosition - vPos, V = normalize(toCam);

                // o fundo pelo perfil: areia lisa, no raio refratado
                float dv = column, path = column / max(0.45, V.y);
                vec3 bg = sandColor * seaLight.rgb;
                float contact = 0.0;
                #ifdef WATER_RT
                vec2 uv = gl_FragCoord.xy * rtInfo.xy;
                float zw = (view * vec4(vPos, 1.0)).z, z0 = viewZ(uv), far = rtInfo.w * 0.98;
                vec3 P0 = cameraPosition - toCam * (z0 / zw);
                float d0 = vPos.y - P0.y;
                vec2 tilt = (view * vec4(N.x - nh.x * 0.5, 0.0, N.z - nh.z * 0.5, 0.0)).xy;
                vec2 uv1 = clamp(uv + tilt * optics.x * min(column, 1.0) / max(1.0, zw * 0.35), vec2(0.002), vec2(0.998));
                float z1 = viewZ(uv1);
                vec3 P1 = cameraPosition - toCam * (z1 / zw);
                bool bent = z1 > zw && z1 < far && P1.y < vPos.y - 0.02;
                bool film = column < 0.05;                                        // (na linha d'água o fundo já encosta na superfície)
                bool straight = z0 < far && (film ? abs(d0) < 0.08 : z0 > zw && d0 > 0.0);
                if (bent || straight) {
                    vec3 P = bent ? P1 : P0;
                    vec2 seenUv = bent ? uv1 : uv;                             // (fora da leitura: exigência do conversor do WebGPU)
                    vec4 seen = texture2D(sceneTex, seenUv);
                    if (seen.a > 0.05) bg = seen.rgb / seen.a;                    // (na borda do desenho o filtro mistura o vazio, de alfa 0)
                    dv = max(0.0, vPos.y - P.y);
                    path = min(length(P - vPos), dv * 5.0);
                } else if (film && far > 0.0) discard;                            // (a emenda com a areia: aparece a do plano, embaixo)
                // um corpo cortando a superfície: bem mais raso que o fundo dali
                if (straight) contact = (1.0 - smoothstep(0.02, 0.16, d0)) * smoothstep(0.15, 0.35, column - d0);
                #endif

                // Beer-Lambert: ida do olho até lá e a luz que desceu
                vec3 T = exp(-mix(absorb, absorbFresh, fresh) * (path + dv * 0.6));
                vec3 body = mix(mix(scatterShallow, scatterDeep, smoothstep(0.0, optics.y, column)), scatterFresh, fresh);
                body *= seaLight.rgb * (1.0 + 0.22 * clamp(nh.w / sumA, -1.0, 1.0));      // (a crista, fina, deixa passar mais luz)
                float F = 0.02 + 0.6 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
                F *= smoothstep(0.0, 0.25, column);                               // (a película na areia não vira espelho)
                vec3 H = normalize(sunDir + V);
                vec3 glint = sunColor * (pow(max(dot(N, H), 0.0), specPower) * seaLight.a * smoothstep(0.02, 0.3, column));

                // espuma
                float foam = surfFoam(vPos.xz, s, surf.x, surf.y, surf.z, fp) * (1.0 - fresh);
                float crest = smoothstep(0.5, 0.95, nh.w / sumA) * smoothstep(1.1, 2.0, surf.z) * m;
                float froth = max(contact * 0.8, crest * 0.8);
                if (froth > 0.01) foam = max(foam, froth * smoothstep(1.0 - froth, 1.3 - froth, mix(0.6 * wLace(vPos.xz * 2.1, surf.x) + 0.6 * wNoise(vPos.xz * 7.0), 0.56, surfBlur(fp))));
                foam = clamp(foam * optics.z, 0.0, 1.0);
                vec3 foamC = vec3(0.96, 0.98, 0.98) * seaLight.rgb * (foam > 0.0 ? foamTone(vPos.xz, fp) : 1.0);

                vec3 night = vec3(0.0);
                if (nightP.w > 0.0) {                                             // postes, janelas e faróis num rastro para a câmera
                    for (int i = 1; i <= 4; i++) {
                        vec2 q = (vPos.xz + (nightW.xy + rp * 3.0) * float(i) * 2.0 - nightP.xy) * nightP.z + 0.5;
                        if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) night += texture2D(nightTex, q).rgb * (1.0 - float(i) * 0.18);
                    }
                    night = (1.0 - exp(-night * 0.4 * nightP.w)) * 0.6;
                }

                #ifdef WATER_RT
                vec4 color = vec4(mix(mix(bg * T + body * (1.0 - T), skyColor, F) + glint + night, foamC, foam), 1.0);
                #else
                float a0 = 1.0 - dot(T, vec3(0.3333)), a = max(a0, F);
                vec3 lit = mix(body, skyColor, F) + (glint + night) / max(a, 0.05);
                vec4 color = vec4(mix(lit, foamC, foam), max(a, foam));
                #endif
                #ifdef FOG
                atmoSun = atmoGlow(-V, airDir.xyz, airSun.rgb);
                atmoEdge = atmoSea(V.y, length(toCam));
                #endif
                #include<fogFragment>
                gl_FragColor = color;
            }`;
    },
};
