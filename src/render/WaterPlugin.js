// ============================================================================
// WaterPlugin — a orla: a passagem do mar para a areia em DEGRADÊ, com a quebra da onda subindo e descendo na areia.
//
// O mar continua em pixel art (TileFactory.water, 4 quadros). Antes a orla era uma faixa de espuma por célula costeira, com alfa
// pontilhado, e a beira da areia era a RETA das células de 4 u. Agora:
//   • Water.field: distância COM SINAL até a linha d'água em todo o mapa (+ mar, − terra; 1 texel = 2 u, lida com filtro bilinear,
//     então a costa em escada de células vira uma curva suave);
//   • o mesmo cálculo roda em dois plugins de material (StandardMaterial: luz, sombra e noite continuam do Babylon):
//       sea  (o plano d'água)   raso turquesa em faixas que somem mar adentro e a ARREBENTAÇÃO: vagas de água branca chegando;
//       land (areia, grama e chão do terreno)   a lâmina d'água TRANSLÚCIDA que sobe e desce por cima do chão, com a espuma na ponta
//            e a areia molhada (mais escura) atrás;
//     dos dois lados a cor é a mesma função da distância, então onde as malhas se encontram (a escada) não aparece emenda;
//   • a beira ondula suave ao longo da praia (shoreWobble) e todas as linhas da orla acompanham, paralelas;
//   • a espuma fica na grade de pixels do mundo (20 px/u), em pixel art, e é RENDADA (bolhas: células de Voronoi que fervem): cheia na
//     frente de cada vaga e na ponta da água que sobe, esgarçada atrás; o degradê do raso (turquesa até o azul, e a lâmina d'água na
//     areia) é suave e sem faixas, calculado fora da grade.
//   • uma onda a cada 7,4 s: as vagas chegam, a da frente sobe na areia rápido e desce devagar, deixando um fio de espuma no ponto mais
//     alto que vai sumindo; cada onda tem o seu alcance (o mesmo em toda a praia: as linhas continuam alinhadas).
// O tempo vem de uma textura de 5 px (Water.clock, Water.tick a cada quadro): os materiais do mundo são congelados
// (Game._freezeStaticMaterials) e um uniforme poderia não ser reenviado; o conteúdo de uma textura sempre vale.
//   px 0: a fase da onda na orla (R) e qual onda é esta (B) · px 1–4: a fase de cada ondulação do mar aberto (16 bits)
//   e, no px 1, a força do mar (Waves).
// Mar aberto (o plano d'água longe da beira): as ondulações de Waves — a mesma conta da física — clareiam a face das cristas virada
// para o sol e escurecem os cavados, andando; com mar agitado, carneirinhos (espuma no alto das cristas).
//
// MAR 3D (src/water, Sea.on — o padrão; `?mar=0` volta ao de antes): o mar aberto passa a ser o de Gerstner. Perto da câmera quem
// desenha é o WaterSystem: a água (mar, orla, lago, Lagoa, rios) e o fundo; o terreno daqui para na linha d'água e guarda a lâmina que
// sobe na areia. Este plano continua sendo a água DISTANTE, pintada com o mesmo GLSL (SeaShading 'baked': ondas em constantes, a fase e a luz pela textura SeaClock). Dentro da malha ele se
// descarta. Sem o espelho (MirrorTexture) e sem as ondulações antigas.
// ============================================================================

const Water = {
    // REFLEXO (etapa 7, `?agua=reflexo`, Config.light.waterReflect): sol (direção PARA o sol, força) e céu (cor) — DayNight.apply
    get reflect() {
        const m = typeof location !== 'undefined' && location.search.match(/[?&]agua=([^&]*)/);
        if (m) return m[1] !== '0';
        return !!(typeof Config !== 'undefined' && Config.light && Config.light.waterReflect);
    },
    sun: [0, 1, 0, 0],
    sky: [0.5, 0.65, 0.8],

    // ESPELHO (com o reflexo ligado): prédios, telhados e acabamentos, árvores 3D e carros 3D refletidos na água (MirrorTexture no
    // plano y = 0, o do mar e da Lagoa), com Fresnel. Os personagens 2,5D ficam de fora (são desenhos de um ângulo só). Resolução e
    // ritmo pelo preset (Low: 256 px, a cada 2 quadros); só é redesenhado com água na tela (update, conferido a cada ~0,5 s).
    mirror: null,
    NEAR: 60,                            // u: até onde da água visível o que está em pé entra no espelho
    initMirror(game) {
        if (!this.reflect || !game.gameEngine.world) return;
        if (typeof Sea !== 'undefined' && Sea.on) return;                    // (mar 3D: sem render target — o céu e o sol vêm do shader dele)
        if (Config.perf.waterMirror === false) return;                       // (celular modesto: céu e sol na água, sem o espelho — Graphics.PHONE)
        const sc = game.scene, lvl = typeof Graphics !== 'undefined' ? Graphics.level : 'high';
        const size = { low: 256, medium: 384, high: 512, hd: 768 }[lvl] || 512;
        const mt = this.mirror = new BABYLON.MirrorTexture('waterMirror', size, sc, true);
        mt.mirrorPlane = new BABYLON.Plane(0, -1, 0, 0);
        mt.level = 0.6;
        this._rate = lvl === 'low' ? 2 : 1;
        mt.refreshRate = this._rate;
        mt.renderList = [];                                                  // (montada em updateMirror: só o que está perto da câmera)
        mt.clearColor = new BABYLON.Color4(0, 0, 0, 0);                      // (alfa 0 onde não há nada: só o que foi desenhado reflete)
        sc.customRenderTargets.push(mt);                                     // (lido pelo próprio shader da água: só na água aberta, distorcido)
        this._g = game; this._chk = 0; this._seen = true;
    },
    _noMirror(scene) { return this._nm || (this._nm = new BABYLON.RawTexture(new Uint8Array(4), 1, 1, BABYLON.Constants.TEXTUREFORMAT_RGBA, scene, false)); },
    // Tem água perto da câmera? (9 pontos do chão visto; a Lagoa também) — senão o espelho para.
    updateMirror(dt) {
        const mt = this.mirror, g = this._g;
        if (!mt || !g) return;
        // (desligado em Ajustes › Gráficos avançados: o espelho para e a água volta ao céu e ao sol do shader)
        if (this.off) { if (this._seen) { this._seen = false; mt.refreshRate = 0; mt.renderList.length = 0; } this._chk = 0; return; }
        if ((this._chk -= dt) > 0) return;
        this._chk = 0.5;
        // (perseguição: o chão visto vai até a névoa — o espelho só vale para a água PERTO, à frente do veículo; a do horizonte some na névoa)
        const C = g.camera, f = C.focus, gh = C.chase >= 0.5 ? { x: 34, z: 34 } : C.groundHalf();
        let seen = false;
        for (let i = -1; i <= 1 && !seen; i++) for (let j = -1; j <= 1 && !seen; j++) {
            const x = f.x + i * gh.x, z = f.z + j * gh.z;
            if (WorldMap.waterDepth(x, z) > 0.2 || (typeof Lagoa !== 'undefined' && Lagoa.built && Lagoa.water(x, z, 1))) seen = true;
        }
        // Sem água à vista o espelho para. refreshRate 0 no Babylon é "desenhe UMA vez mais" (RENDER_ONCE), e esse último desenho faz a
        // checagem completa (mesh.isReady(true)) de toda a lista — então ela vai VAZIA (a lista é refeita logo abaixo quando a água volta).
        // Com a lista velha, os telhados (Roofs3D: thin instances com cor) cuja faixa de detalhe acabou de zerar compilavam uma variante
        // quebrada (o Babylon 6.40 guarda INSTANCESCOLOR de quando havia instâncias e recalcula INSTANCES = falso: 'instanceColor'
        // não declarado) — 84 erros de shader a cada vez que a água saía da tela.
        if (seen !== this._seen) { this._seen = seen; mt.refreshRate = seen ? this._rate : 0; if (!seen) mt.renderList.length = 0; }
        if (!seen) return;
        // a lista do espelho: prédios, acabamentos, árvores 3D e carros 3D cuja caixa toca o chão visto (+ a altura do prédio mais alto,
        // que reflete mais longe) — o mapa inteiro eram ~1.500 malhas a cada quadro
        // REFLEXO SÓ DE PERTO DA ÁGUA: só entra quem está a até NEAR u de um ponto de água visto (grade 7 × 7 do chão na tela) — o que fica
        // longe da beira não aparece no espelho (a água ali reflete o céu, pelo shader); as peças miúdas das fachadas ficam de fora.
        const R = Math.hypot(gh.x, gh.z) + 30, L = mt.renderList, isWorld = /^(facade_|roof_|mach|trees3d|car3d)/, W = [], NEAR = this.NEAR;
        for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
            const x = f.x + i * gh.x / 3, z = f.z + j * gh.z / 3;
            if (WorldMap.waterDepth(x, z) > 0.2 || (typeof Lagoa !== 'undefined' && Lagoa.built && Lagoa.water(x, z, 1))) W.push(x, z);
        }
        L.length = 0;
        for (const m of g.scene.meshes) {
            if (!m.material || !m.isEnabled() || !(isWorld.test(m.material.name) || m.name.startsWith('world_trim'))) continue;
            const b = m.getBoundingInfo().boundingSphere, c = b.centerWorld, r = b.radiusWorld;
            if (Math.abs(c.x - f.x) >= R + r || Math.abs(c.z - f.z) >= R + r) continue;
            let near = !W.length;
            for (let k = 0; k < W.length && !near; k += 2) near = Math.abs(c.x - W[k]) < NEAR + r && Math.abs(c.z - W[k + 1]) < NEAR + r;
            if (near) L.push(m);
        }
    },
    field: null,
    clock: null,
    _fieldK: null,                       // [minX, minZ, 1/largura, 1/altura]: u → coordenada da textura do campo
    RANGE: 8,                            // o campo guarda −8…+8 u

    init(scene) {
        this._makeField(scene);
        if (typeof Sea !== 'undefined') Sea.textures(scene);               // (mar 3D: a máscara de mar aberto e o relógio dele, antes do shader)
        this.clock = BABYLON.RawTexture.CreateRGBATexture(new Uint8Array(20), 5, 1, scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
        this._clk = new Uint8Array(20);
    },
    sea(material) { return this._apply(material, 'sea'); },
    land(material) { return this._apply(material, 'land'); },
    _apply(material, mode) {
        if (!this.field) return material;
        if (!Water._cls) Water._cls = Water._makeClass();
        new Water._cls(material, mode);
        return material;
    },

    // px 0: R = a fase da onda na orla (0–1 em 7,4 s: as vagas chegando, a água subindo e descendo na areia), B = qual onda é esta
    // (cada uma do seu tamanho); px 1–4: as ondulações do mar aberto (Waves: fase em 16 bits, R alto, G baixo) e, no px 1, B = a força
    // do mar (M / 2,5).
    tick(t) {
        if (!this.clock) return;
        const c = this._clk;
        c[0] = Math.floor((t / 7.4 % 1) * 256) & 255; c[2] = Math.floor(t / 7.4) & 255;
        if (typeof Waves !== 'undefined') {
            Waves.setTime(t);
            for (let i = 0; i < 4; i++) { const v = Math.floor(Waves.phase(i) * 65536) & 65535, o = (i + 1) * 4; c[o] = v >> 8; c[o + 1] = v & 255; }
            c[6] = Math.max(0, Math.min(255, Math.round(Waves.M / 2.5 * 255)));
        }
        this.clock.update(c);
    },

    // Distância com sinal até a linha d'água, por texel de 2 u, a partir das células do WorldMap (tudo que não é mar é terra:
    // continente, ilhas, cidade). Chanfro 1/√2 em 2 passadas, para o mar e para a terra.
    _makeField(scene) {
        const M = WorldMap, W = Config.world, B = M.B, S = 2, c = W.cell / S, nx = M.nx * S, nz = M.nz * S, N = nx * nz, R2 = Math.SQRT2, BIG = 1e6;
        const isSea = new Uint8Array(N);
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) isSea[j * nx + i] = M.biome[(j / S | 0) * M.nx + (i / S | 0)] === B.SEA ? 1 : 0;
        const dist = (target) => {                  // distância (texels) até o texel mais perto que NÃO é `target`
            const D = new Float32Array(N);
            for (let k = 0; k < N; k++) D[k] = isSea[k] === target ? BIG : 0;
            for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
                const k = j * nx + i; let d = D[k];
                if (!d) continue;
                if (i > 0) d = Math.min(d, D[k - 1] + 1);
                if (j > 0) { d = Math.min(d, D[k - nx] + 1); if (i > 0) d = Math.min(d, D[k - nx - 1] + R2); if (i < nx - 1) d = Math.min(d, D[k - nx + 1] + R2); }
                D[k] = d;
            }
            for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
                const k = j * nx + i; let d = D[k];
                if (!d) continue;
                if (i < nx - 1) d = Math.min(d, D[k + 1] + 1);
                if (j < nz - 1) { d = Math.min(d, D[k + nx] + 1); if (i < nx - 1) d = Math.min(d, D[k + nx + 1] + R2); if (i > 0) d = Math.min(d, D[k + nx - 1] + R2); }
                D[k] = d;
            }
            return D;
        };
        const DS = dist(1), DL = dist(0), data = new Uint8Array(N * 4), R = this.RANGE, F = new Float32Array(N);
        for (let k = 0; k < N; k++) F[k] = isSea[k] ? (DS[k] - 0.5) * c : -(DL[k] - 0.5) * c;          // do centro do texel até a borda (a linha d'água)
        // ÁGUA DOCE: o lago (água fechada, WorldMap.isSea = 0) e a terra que dá para ele (o lago mais perto que o mar) — sem arrebentação,
        // espuma nem areia molhada; e o ATERRO (a Lagoa: a beira é a mureta, map/Lagoa.js). Desfocados para a transição não ter degrau.
        const LK = new Float32Array(N), AT = new Float32Array(N), ocean = M.isSea, dSea = M._dSea, dLake = M._dLake;
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
            const k = j * nx + i, kc = (j / S | 0) * M.nx + (i / S | 0);
            LK[k] = isSea[k] ? (ocean && ocean[kc] ? 0 : 1) : (dLake && dSea && dLake[kc] < dSea[kc] ? 1 : 0);
            if (typeof Lagoa !== 'undefined') { const x = W.minX + (i + 0.5) * c, z = W.minZ + (j + 0.5) * c; AT[k] = Lagoa.zone(x, z, 2) ? 1 : 0; }
        }
        this._blur(LK, nx, nz, 2, 2); this._blur(AT, nx, nz, 2, 2);
        // A costa do mapa é uma ESCADA de células de 4 u: perto da beira as curvas do campo seguiam os degraus (a espuma na areia e a
        // linha d'água faziam quinas). Desfoque do campo (caixa de 3 texels, 3 passadas ≈ gaussiana de 2,8 u): numa costa reta nada
        // muda (a distância é linear); nos degraus a quina vira curva.
        this._blur(F, nx, nz, 1, 3);
        for (let k = 0; k < N; k++) {
            data[k * 4] = Math.round((Math.max(-R, Math.min(R, F[k])) / R * 0.5 + 0.5) * 255);
            data[k * 4 + 1] = Math.round(Math.max(0, Math.min(1, LK[k])) * 255); data[k * 4 + 2] = Math.round(Math.max(0, Math.min(1, AT[k])) * 255); data[k * 4 + 3] = 255;
        }
        if (typeof WaterMath !== 'undefined') WaterMath.setShore(F, LK, nx, nz, c);           // (a mesma distância vira o fundo: src/water)
        const tex = BABYLON.RawTexture.CreateRGBATexture(data, nx, nz, scene, false, false, BABYLON.Texture.BILINEAR_SAMPLINGMODE);
        tex.wrapU = tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        this._fieldK = [W.minX, W.minZ, 1 / (nx * c), 1 / (nz * c)];
        return (this.field = tex);
    },

    // Desfoque de caixa separável (raio r texels, `passes` vezes) num campo nx × nz, com a borda repetida. Laços diretos (soma
    // corrida): ~1,5 M texels em dezenas de ms.
    _blur(F, nx, nz, r, passes) {
        const tmp = new Float32Array(Math.max(nx, nz)), w = 2 * r + 1;
        const line = (o, st, len) => {                                     // uma linha (st = 1) ou coluna (st = nx) a partir de o
            let acc = 0;
            for (let i = -r; i <= r; i++) acc += F[o + (i < 0 ? 0 : i >= len ? len - 1 : i) * st];
            for (let i = 0; i < len; i++) {
                tmp[i] = acc / w;
                const ia = i + r + 1, ib = i - r;
                acc += F[o + (ia < len ? ia : len - 1) * st] - F[o + (ib > 0 ? ib : 0) * st];
            }
            for (let i = 0, k = o; i < len; i++, k += st) F[k] = tmp[i];
        };
        for (let p = 0; p < passes; p++) {
            for (let j = 0; j < nz; j++) line(j * nx, 1, nx);
            for (let i = 0; i < nx; i++) line(i, nx, nz);
        }
    },

    // A espuma da orla, a MESMA dos dois lados da linha d'água: aqui (areia e plano distante) e na água perto da câmera (WaterShader).
    //   surfWave  a onda de agora: até onde sobe na areia, onde está a ponta, a força da subida
    //   surfRho   quanto há de espuma a s u da beira, mar adentro: as três vagas chegando, o rabo da subida, a que boia entre elas
    _foamGlsl() {
        return `
            float wHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
            float wNoise(vec2 p) {
                vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
                return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
            }
            // RENDA da espuma: a rede de bordas entre bolhas (células de Voronoi, F2 − F1) que ferve devagar com a onda; 1 no fio, 0 no
            // miolo da bolha.
            vec2 wHash2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
            float wLace(vec2 p, float ph) {
                vec2 i = floor(p), f = fract(p);
                float d1 = 8.0, d2 = 8.0;
                for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
                    vec2 g = vec2(float(x), float(y)), h = wHash2(i + g);
                    vec2 r = g + 0.5 + 0.38 * sin(6.2832 * (ph + h)) - f;
                    float d = dot(r, r);
                    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
                }
                return 1.0 - smoothstep(0.0, 0.42, sqrt(d2) - sqrt(d1));
            }
            // 1: the lace is smaller than the pixel, one sees its mean instead of a sparkle
            float surfBlur(float foot) { return smoothstep(0.2, 0.9, foot); }
            // The lace of the foam, 0..1 (mean FOAM_MEAN): bent strands made of smaller bubbles.
            const float FOAM_MEAN = 0.35;
            float foamTex(vec2 q, float ph) {
                vec2 bend = vec2(wNoise(q * 1.7), wNoise(q * 1.7 + 19.0)) * 0.7;
                float fine = wLace(q * 3.1 + 7.3, ph + 0.37);
                return wLace(q * 0.85 + bend, ph) * (0.5 + 0.35 * fine) + 0.15 * fine;
            }
            // How much of the water a foam of density rho hides: thin, soft strands one sees through, which grow until they close into a white
            // mass. pw: how soft their edge is.
            float foamVeil(float rho, float tex, float pw) { return smoothstep(1.0 - pw - rho, 1.0 + pw - rho, tex) * mix(0.35, 1.0, smoothstep(0.1, 1.0, rho)); }
            // The bubbles of the mass: how light it is at q.
            float foamTone(vec2 q, float foot) { return 1.0 - 0.3 * mix(wNoise(q * 9.0) * wNoise(q * 3.7 + 5.0), 0.25, surfBlur(foot * 3.0)); }
            // The torn edge of a front: how far (m) it runs ahead or stays behind at q.
            float surfRag(vec2 q, float foot) { return ((wNoise(q * 2.1) - 0.5) * 0.36 + (wNoise(q * 6.3) - 0.5) * 0.14) * (1.0 - surfBlur(foot)); }
            vec3 surfWave(float ph, float which, float M) {
                float Rm = (1.5 + 0.8 * min(M, 2.0)) * (0.78 + 0.42 * wHash(vec2(which, 3.1))), up = 0.3;
                return vec3(Rm, ph < up ? Rm * (1.0 - (1.0 - ph / up) * (1.0 - ph / up)) : Rm * (1.0 - smoothstep(0.0, 1.0, (ph - up) / (1.0 - up))), 1.0 - smoothstep(up, up + 0.28, ph));
            }
            // foot: metres per pixel. A front thinner than the pixel is drawn as wide as it and that much paler, or seen from high up it broke into dots.
            float surfRho(vec2 q, float s, float ph, vec3 w, float M, float foot) {
                float brk = 0.68 + 0.32 * wNoise(q * 0.09 + 3.0), rho = 0.0, e = 0.7 * foot, rag = surfRag(q, foot);
                for (int n = 0; n < 3; n++) {                                                     // as vagas da arrebentação
                    float fn = float(n), pos = (fn + 1.0 - ph) * 2.4, xk = s - pos + rag;
                    float b = smoothstep(-0.07 - e, 0.03 + e, xk) * exp(-max(xk, 0.0) / (0.8 + 0.3 * fn));
                    float edge = smoothstep(-0.08 - e, e, xk) * (1.0 - smoothstep(0.1, 0.24 + e, xk)) * smoothstep(0.7, 0.84, brk) * 0.2 / (0.2 + e);      // frente da vaga: branca e cheia
                    rho = max(rho, (b * (1.15 - 0.2 * fn) + 1.6 * edge) * (1.0 - smoothstep(4.4, 7.3, pos)));
                }
                rho = max(rho, exp(-(s + w.y) / 0.55) * (0.3 + 0.95 * w.z));                   // o rabo da subida (a ponta já está na areia)
                rho = max(rho, 0.2 * (1.0 - smoothstep(0.8, 6.5, s)));                            // espuma boiando entre as vagas
                rho *= brk * min(1.0, 0.75 + M * 0.3);
                return rho;
            }`;
    },
    // Para o shader da água: a espuma (0..1) a s u da beira.
    surfGlsl() {
        return `${this._foamGlsl()}
            float surfFoam(vec2 q, float s, float ph, float which, float M, float foot) {
                if (s > 14.0) return 0.0;                                       // (além da última vaga)
                float rho = surfRho(q, s, ph, surfWave(ph, which, M), M, foot), blur = surfBlur(foot);
                return rho > 0.004 ? foamVeil(rho, mix(foamTex(q, ph), FOAM_MEAN, blur), mix(0.2, 0.5, blur)) : 0.0;
            }`;
    },

    // THE DIRECT SUN ON THE SAND these materials draw (the strip under the seam and the bed). SurfaceLook leaves the water out, and its key
    // light is on the terrain beside them: without it the beach went darker in one step where the terrain ends. `share` = how much of the
    // pixel is sand (GLSL); the uniforms sl* are in every StandardMaterial.
    _sandKey() { return typeof SurfaceLook !== 'undefined' && SurfaceLook.on; },
    _sandLight(share) {
        const wet = typeof SurfaceLook !== 'undefined' ? SurfaceLook.family('terrain').wet.toFixed(3) : '0.0';
        return `
            #ifdef SAND_KEY
            {
                float sandK = ${share}, sandLit = slSunDir.w > 0.985 ? 1.0 : clamp((shadow - slSunDir.w) / max(1.0 - slSunDir.w, 0.02), 0.0, 1.0);
                color.rgb *= 1.0 - slHorizon.w * slZenith.w * ${wet} * sandK;                      // (rain darkens it as it does the terrain)
                color.rgb += baseColor.rgb * slKey.rgb * (max(dot(normalW, slSunDir.xyz), 0.0) * sandLit * sandK);
            }
            #endif`;
    },

    // O FUNDO (a malha waterBed do WaterSystem): o vértice desce até o perfil do WaterMath e a cor é a do terreno na beira, areia mais
    // para dentro (lodo na água doce), molhada, com a luz que as ondas juntam (cáusticas) no raso.
    bed(material, bedTex) {
        const n = (v) => v.toFixed(9), W = WaterMath, T = typeof TerrainSplat !== 'undefined' && TerrainSplat.glsl ? TerrainSplat : null;
        const HEAD = `
            uniform sampler2D bedTex;
            ${W.beyondGlsl()}
            vec2 bedAt(vec2 p) {
                vec2 size = vec2(${n(W.nx * W.cell)}, ${n(W.nz * W.cell)}), uv = (p - vec2(${n(W.x0)}, ${n(W.z0)})) / size, b = texture2D(bedTex, uv).rg;
                return vec2(beyondMap(b.r, uv, size), b.g);
            }`;
        if (!this._bedCls) this._bedCls = class WaterBedPlugin extends BABYLON.MaterialPluginBase {
            constructor(m) { super(m, 'WaterBed', 310, { WATER_BED: false, SAND_KEY: false }); this._enable(true); }
            getClassName() { return 'WaterBedPlugin'; }
            prepareDefines(defines) { defines.WATER_BED = true; defines.SAND_KEY = Water._sandKey(); }
            getSamplers(samplers) {
                samplers.push('bedTex', 'shoreClock');
                if (T) { samplers.push('splatMap', 'splatAtlas', 'splatAtlas2'); if (T.tex.arr) samplers.push('splatArr'); }
            }
            bindForSubMesh(ub) {
                ub.setTexture('bedTex', this.tex); ub.setTexture('shoreClock', Water.clock);
                if (!T) return;
                ub.setTexture('splatMap', T.tex.map); ub.setTexture('splatAtlas', T.tex.atlas); ub.setTexture('splatAtlas2', T.tex.atlas2 || T.tex.atlas);
                if (T.tex.arr) ub.setTexture('splatArr', T.tex.arr);
            }
            getCustomCode(shaderType) {
                if (shaderType === 'vertex') return {
                    CUSTOM_VERTEX_DEFINITIONS: `${HEAD}${W.profileGlsl()}`,
                    CUSTOM_VERTEX_UPDATE_WORLDPOS: 'worldPos.y = -bedProfile(bedAt(worldPos.xz).x);',
                };
                return {
                    CUSTOM_FRAGMENT_DEFINITIONS: `${HEAD}
                        uniform sampler2D shoreClock;
                        ${Water._foamGlsl()}
                        #define tSmooth 1.0
                        ${T ? T.glsl : 'vec3 tTex(float id, vec2 p) { return vec3(0.76, 0.68, 0.49); } vec3 terrainColor(vec2 p) { return tTex(0.0, p); }'}`,
                    CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
                        {
                            vec2 p = vPositionW.xz, b = bedAt(p);
                            if (b.x <= 0.0) discard;
                            float deep = smoothstep(5.0, 6.5, -vPositionW.y);                   // (tão fundo a água esconde o grão: cor lisa)
                            vec3 sand = vec3(0.76, 0.68, 0.49);
                            if (deep < 1.0) sand = mix(tTex(0.0, p), sand, deep);
                            sand = mix(sand, vec3(0.30, 0.29, 0.19), b.y * 0.75);
                            tNone = 0.0;
                            if (b.x < 3.0) sand = mix(terrainColor(p), sand, smoothstep(0.0, 3.0, b.x));
                            float depth = -vPositionW.y, light = (1.0 - b.y) * smoothstep(0.1, 0.6, depth) * (1.0 - smoothstep(2.0, 5.0, depth));
                            if (light > 0.0) {
                                vec4 k = texture2D(shoreClock, vec2(0.1, 0.5));
                                float t = k.r + k.b * 255.0, l = wLace(p * 1.15 + vec2(sin(p.y * 1.3 + t * 5.0), cos(p.x * 1.1 - t * 4.0)) * 0.3, t * 2.0);
                                light *= l * l * 0.24 - 0.05;
                            }
                            baseColor.rgb = sand * (0.82 + light)                               // (0,82: a areia molhada da orla)
                                * mix(vec3(0.95, 0.985, 0.975), vec3(1.0), smoothstep(0.0, 4.0, b.x));      // (and the tone of the thin sheet of water on it, as in shoreColor)
                        }`,
                    CUSTOM_FRAGMENT_BEFORE_FOG: Water._sandLight('1.0 - smoothstep(0.0, 1.5, -vPositionW.y)'),      // (deeper, the water's own colours were fitted without it)
                };
            }
        };
        new this._bedCls(material).tex = bedTex;
        return material;
    },

    // ------------------------------------------------------------------ shader
    _makeClass() {
        const K = this._fieldK.map((v) => v.toFixed(9)), R = this.RANGE.toFixed(1);
        const S3 = typeof Sea !== 'undefined' && Sea.on && !!Sea.scene, SEA = S3 ? Sea.planeGlsl() : '';
        // ondulações de Waves (constantes no shader; a fase de cada uma vem do relógio): h normalizado (soma das amplitudes = 1) e a
        // inclinação normalizada (soma de A·k = 1)
        const WC = Waves._init(), f = (v) => v.toFixed(6);
        const swellTerms = WC.map((c, i) => `
                {   vec4 t = texture2D(shoreClock, vec2(${f((i + 1.5) / 5)}, 0.5));
                    float th = dot(p, vec2(${f(c.k * c.dx)}, ${f(c.k * c.dz)})) - (t.r * 65280.0 + t.g * 255.0) / 65536.0 * 6.2831853 + ${f(c.ph)};
                    float co = cos(th);
                    r.x += ${f(c.A / Waves.sumA)} * sin(th); r.y += ${f(c.A * c.k * c.dx / Waves.sumAk)} * co; r.z += ${f(c.A * c.k * c.dz / Waves.sumAk)} * co; }`).join('');
        // Cor da orla. q = ponto na grade de pixels; s = distância com sinal (+ mar); sea/ground = cor do mar e do chão nesse ponto.
        const GLSL = `
            uniform sampler2D shoreField;
            uniform sampler2D shoreClock;
            float wFoam = 0.0;                                      // (espuma da orla neste pixel: o mar 3D entra por baixo dela)
            ${this._foamGlsl()}
            // limiar: degrau duro (pixel art) ou, no gráfico suave (wSmooth), uma transição de largura w (~1–2 px da tela)
            float wStep(float e, float x, float w) { return wSmooth > 0.5 ? smoothstep(e - w, e + w, x) : step(e, x); }
            // mar aberto: (altura, inclinação x, inclinação z), normalizados, no ponto p — a mesma soma de Waves.sample
            vec3 swell(vec2 p) {
                vec3 r = vec3(0.0);${swellTerms}
                return r;
            }
            // cristas e cavados passando (luz do sol na face virada para ele) e, com mar agitado, carneirinhos: riscos de espuma no alto
            // das cristas, compridos ao longo delas, que andam junto com a ondulação maior (miolo cheio, franja salpicada)
            vec3 swellColor(vec3 col, vec2 q, float sw) {
                vec4 c1 = texture2D(shoreClock, vec2(0.3, 0.5));
                float M = c1.b * 2.5;
                vec3 r = swell(q);
                float lit = dot(r.yz, vec2(0.8, -0.6));                                          // (o sol vem do noroeste: Config.light.sunDir)
                float sh = (lit * 0.24 + r.x * 0.09) * sw * min(1.3, 0.6 + M * 0.35);
                if (wSmooth < 0.5) sh = floor(sh * 16.0 + 0.5) / 16.0;                            // pixel art: em degraus
                col *= 1.0 + sh;
                float cap = smoothstep(0.64, 0.9, r.x) * smoothstep(1.0, 1.9, M) * sw;
                if (cap <= 0.0) return col;
                vec2 adv = vec2(${f(WC[0].dx)}, ${f(WC[0].dz)}) * ((c1.r * 65280.0 + c1.g * 255.0) / 65536.0 * ${f(Waves.COMP[0].L)});   // (andam com a ondulação 1)
                vec2 d0 = vec2(${f(WC[0].dx)}, ${f(WC[0].dz)}), q2 = q - adv;
                float patchN = wNoise(vec2(dot(q2, d0) * 1.5, dot(q2, vec2(-d0.y, d0.x)) * 0.3));   // (fino na direção da onda, comprido ao longo da crista)
                float speck = wSmooth > 0.5 ? wNoise(q * 6.0) : wHash(floor(q * 20.0));
                float on = wStep(0.8 - cap * 0.32, patchN, 0.03) * (0.6 + 0.4 * wStep(0.3, speck, 0.05));
                return mix(col, vec3(0.92, 0.97, 0.98), cap * on * 0.9);
            }
            ${WaterMath.beyondGlsl()}
            float shoreDist(vec2 q) {
                vec2 k = vec2(${K[2]}, ${K[3]}), uv = (q - vec2(${K[0]}, ${K[1]})) * k;
                return beyondMap((texture2D(shoreField, uv).r - 0.5) * 2.0 * ${R}, uv, 1.0 / k);
            }
            // a pegada do pixel no chão (m)
            float wFoot(vec2 p) {
            #if defined(WEBGL2) || defined(WEBGPU)
                return length(fwidth(p));
            #else
                return 0.0;
            #endif
            }
            // água doce (lago) e aterro (a Lagoa), 0..1
            vec2 shoreLake(vec2 q) { return texture2D(shoreField, (q - vec2(${K[0]}, ${K[1]})) * vec2(${K[2]}, ${K[3]})).gb; }
            // A água do LAGO: verde-azulada, parada (sem ondulação nem espuma), mais clara e esverdeada no raso. No lago natural a beira
            // é de lama (barrenta), na Lagoa a beira é a mureta do aterro (a água chega funda até ela). Uns reflexos de sol bem leves.
            vec3 lakeColor(vec3 base, vec2 q, float sb, float at) {
                vec4 clk = texture2D(shoreClock, vec2(0.1, 0.5));
                vec3 deep = vec3(0.17, 0.32, 0.34), mid = vec3(0.24, 0.42, 0.42), near = vec3(0.34, 0.51, 0.45);
                float t = smoothstep(0.5, 10.0, sb);
                vec3 col = mix(mix(near, mid, smoothstep(0.0, 0.4, t)), deep, smoothstep(0.35, 1.0, t));
                col = mix(near * 0.9, col, max(at, smoothstep(0.0, 3.0, sb)));
                float pat = dot(base, vec3(0.299, 0.587, 0.114)) / 0.36;                          // (a textura de pixel da água: o desenho fica, a cor é outra)
                col *= mix(1.0, clamp(pat, 0.82, 1.18), 0.55);
                col = mix(col, vec3(0.42, 0.46, 0.32), (1.0 - at) * (1.0 - smoothstep(0.0, 1.6, sb)) * 0.45);      // (lago natural: a beira barrenta)
                float ph = (clk.r + clk.b * 255.0) * 0.8;
                float gl = wNoise(q * 0.9 + vec2(ph * 0.6, ph * 0.25)) * wNoise(q * 2.3 - vec2(ph * 0.3, -ph * 0.5));
                col += vec3(0.85, 0.9, 0.85) * smoothstep(0.42, 0.62, gl) * 0.09;
                return col;
            }
            // Ondulação suave da praia: a beira — e com ela todas as linhas da orla (espuma na areia, lâmina d'água, linha de onda, raso) —
            // entra e sai devagar ao longo da praia (ondas de ~8 e ~12 u, até ~0,45 u). O deslocamento é o do ponto da BEIRA mais perto
            // (q − n·s, n = para onde o mar fica), então tudo que está na mesma perpendicular à beira anda junto: as linhas continuam
            // paralelas entre si, só a praia deixa de ser régua.
            float shoreWobble(vec2 q, float s) {
                vec2 g = vec2(shoreDist(q + vec2(1.0, 0.0)) - shoreDist(q - vec2(1.0, 0.0)), shoreDist(q + vec2(0.0, 1.0)) - shoreDist(q - vec2(0.0, 1.0)));
                float l = length(g);
                if (l < 0.05) return 0.0;
                vec2 p = q - g / l * s;
                return 0.3 * sin(dot(p, vec2(0.43, 0.31)) + 1.3) + 0.16 * sin(dot(p, vec2(-0.52, 0.61)) + 4.1);
            }
            // s = distância na grade de pixels (espuma, pixel art) | sb = distância sem grade (degradê suave, "borrado")
            // A onda (7,4 s): três vagas de água branca chegam pela arrebentação (frente nítida para a praia, rabo esgarçado para o mar),
            // a da frente sobe na areia (rápido) e desce (devagar) — a espuma da ponta vai se desfazendo e o ponto mais alto fica marcado
            // por um fio que some enquanto a água volta. Cada onda tem o seu alcance (o mesmo em toda a praia: as linhas continuam
            // paralelas e juntas); a renda e a força (mais cheia aqui, mais rala ali) é que variam de lugar para lugar.
            vec3 shoreColor(vec3 sea, vec3 ground, vec2 q, float s, float sb) {
                vec4 clk = texture2D(shoreClock, vec2(0.1, 0.5)), c1 = texture2D(shoreClock, vec2(0.3, 0.5));
                vec3 shallow = vec3(0.37, 0.62, 0.60), mid = vec3(0.25, 0.51, 0.57), foamC = vec3(0.98, 0.995, 1.0);
                float M = c1.b * 2.5, ph = clk.r;
                vec3 w = surfWave(ph, floor(clk.b * 255.0 + 0.5), M);
                float Rm = w.x, reach = w.y, upk = w.z, up = 0.3;
                float brk = 0.68 + 0.32 * wNoise(q * 0.09 + 3.0);
                float foot = wSmooth > 0.5 ? wFoot(q) : 0.0, blur = surfBlur(foot);
                float rho = 0.0;
                vec3 col;
                if (sb <= 0.0) {
                    float L = -s, Lb = -sb;
                    float wet = 1.0 - smoothstep(0.0, Rm + 1.0, Lb);                                  // areia molhada até onde a onda vai
                    vec3 g = ground * (1.0 - ${S3 ? '0.18' : '0.25'} * wet * wet);
                    float a = 1.0 - smoothstep(reach - 0.6, reach + 0.04, Lb);                        // lâmina d'água: some (transparente) na ponta
                    col = mix(g, ${S3 ? 'g * vec3(0.90, 0.97, 0.95) + 0.01' : 'shallow'}, min(1.0, a * (1.0 - 0.38 * smoothstep(0.0, Rm, Lb)) + 0.15 * (1.0 - smoothstep(0.0, 0.8, Lb))));    // (= o lado do mar em s = 0)
                    float x = reach - L + surfRag(q, foot) * 0.5;                                     // > 0: atrás da ponta, dentro d'água
                    rho = smoothstep(-0.06, 0.04, x) * exp(-max(x, 0.0) / 0.55) * (0.3 + 0.95 * upk);
                    rho += 1.6 * upk * smoothstep(-0.06, 0.0, x) * (1.0 - smoothstep(0.08, 0.2, x)) * smoothstep(0.7, 0.84, brk);      // a borda da ponta, cheia (com falhas)
                    float pk = 1.0 - smoothstep(0.0, 0.17, abs(L - Rm * 0.97));                       // o fio do ponto mais alto
                    rho = max(rho, pk * smoothstep(up - 0.02, up + 0.06, ph) * (1.0 - smoothstep(up + 0.04, 0.95, ph)) * 0.8);
                    rho = max(rho, a * 0.3 * smoothstep(up, up + 0.2, ph));                           // espuma solta na água que desce
                    rho *= brk;
                } else {
                    float k = 1.0 - smoothstep(-0.5, 8.0, sb); k = k * k * (3.0 - 2.0 * k);           // raso: some mar adentro em degradê suave
                    vec3 sh = mix(shallow, mid, smoothstep(0.5, 4.5, sb));
                    col = mix(sea, sh, min(1.0, k * 0.85 + 0.15 * (1.0 - smoothstep(0.0, 0.8, sb))));
                    rho = surfRho(q, s, ph, w, M, foot);
                }
                float tex = rho > 0.004 ? mix(foamTex(q, ph), FOAM_MEAN, blur) : 0.0;
                wFoam = foamVeil(rho, tex, wSmooth > 0.5 ? mix(0.2, 0.5, blur) : 0.001) * 0.97;       // rala = só os fios mais fortes da renda
                return mix(col, foamC * (wFoam > 0.0 ? foamTone(q, foot) : 1.0), wFoam);
            }`;
        return class WaterPlugin extends BABYLON.MaterialPluginBase {
            constructor(material, mode) {
                super(material, 'Water', 310, { SHORE_SEA: false, SHORE_LAND: false, SHORE_GROUND: false, SEA3D: false, SEA3D_LAND: false, SAND_KEY: false });
                this._mode = mode;
                this._enable(true);
            }
            getClassName() { return 'WaterPlugin'; }
            // SHORE_GROUND (só o mar): onde a beira suavizada entra numa célula de mar, o chão é o mesmo do terreno (TerrainSplat), não
            // uma cor lisa de areia
            _ground() { return this._mode === 'sea' && typeof TerrainSplat !== 'undefined' && !!TerrainSplat.glsl; }
            prepareDefines(defines) { defines.SHORE_SEA = this._mode === 'sea'; defines.SHORE_LAND = this._mode === 'land'; defines.SHORE_GROUND = this._ground(); defines.SEA3D = this._mode === 'sea' && S3; defines.SEA3D_LAND = this._mode === 'land' && S3; defines.SAND_KEY = this._mode === 'sea' && Water._sandKey(); }
            getSamplers(samplers) {
                samplers.push('shoreField', 'shoreClock', 'wMirror');
                if (this._ground()) { samplers.push('splatMap', 'splatAtlas', 'splatAtlas2'); if (TerrainSplat.tex.arr) samplers.push('splatArr'); }
                if (S3) { samplers.push('seaClock'); if (this._mode === 'sea' && Sea.maskTex) samplers.push('seaMaskTex'); }
            }
            getUniforms() { return { ubo: [{ name: 'wSmooth', size: 1, type: 'float' }, { name: 'wSun', size: 4, type: 'vec4' }, { name: 'wSky', size: 4, type: 'vec4' }, { name: 'wScr', size: 4, type: 'vec4' }], fragment: 'uniform float wSmooth;\nuniform vec4 wSun;\nuniform vec4 wSky;\nuniform vec4 wScr;' }; }
            bindForSubMesh(ub) {
                ub.setTexture('shoreField', Water.field); ub.setTexture('shoreClock', Water.clock); ub.updateFloat('wSmooth', typeof Smooth !== 'undefined' && Smooth.on ? 1 : 0);
                const S = Water.sun, K = Water.sky;
                ub.updateFloat4('wSun', S[0], S[1], S[2], Water.reflect ? S[3] : 0); ub.updateFloat4('wSky', K[0], K[1], K[2], Water.reflect ? 1 : 0);
                const eng = this._material.getScene().getEngine(), mt = Water.mirror;
                ub.updateFloat4('wScr', 1 / eng.getRenderWidth(), 1 / eng.getRenderHeight(), mt && Water._seen ? 1 : 0, 0);
                ub.setTexture('wMirror', mt || Water._noMirror(this._material.getScene()));
                if (this._ground()) { ub.setTexture('splatMap', TerrainSplat.tex.map); ub.setTexture('splatAtlas', TerrainSplat.tex.atlas); ub.setTexture('splatAtlas2', TerrainSplat.tex.atlas2 || TerrainSplat.tex.atlas); if (TerrainSplat.tex.arr) ub.setTexture('splatArr', TerrainSplat.tex.arr); }
                if (S3) { ub.setTexture('seaClock', SeaClock.tex); if (this._mode === 'sea' && Sea.maskTex) ub.setTexture('seaMaskTex', Sea.maskTex); }
            }
            getCustomCode(shaderType) {
                if (shaderType !== 'fragment') return null;
                return {
                    CUSTOM_FRAGMENT_DEFINITIONS: `
                        #if defined(SHORE_SEA) || defined(SHORE_LAND)
                        ${GLSL}
                        #endif
                        #ifdef SHORE_SEA
                        float wWater = 0.0;
                        float wSand = 0.0;                                                          // (how much of the pixel is sand)
                        uniform sampler2D wMirror;
                        #endif
                        #ifdef SHORE_GROUND
                        #define tSmooth wSmooth
                        ${this._ground() ? TerrainSplat.glsl : ''}
                        #endif
                        #ifdef SEA3D
                        ${SEA}
                        #endif
                        #ifdef SEA3D_LAND
                        ${S3 ? SeaShading.clock() : ''}
                        #endif
                        #if defined(SEA3D) || defined(SEA3D_LAND)
                        ${S3 ? SeaShading.covered() : ''}
                        #endif`,
                    // MAR 3D: dentro da malha perto da câmera quem desenha a água e o fundo é o WaterSystem. O terreno para na linha d'água
                    // (menos no aterro, que é a mureta) e este plano fica só com um palmo de areia molhada embaixo da emenda
                    CUSTOM_FRAGMENT_MAIN_BEGIN: `
                        #if defined(SEA3D) || defined(SEA3D_LAND)
                        bool near3d = seaCovered(vPositionW.xz);
                        if (near3d && vPositionW.y < 0.4) {
                            float s3 = shoreDist(vPositionW.xz);
                            s3 += shoreWobble(vPositionW.xz, s3);
                            #ifdef SEA3D
                            if (s3 > 0.8) discard;                                                 // (wider than the film the mesh withdraws from where it finds no bed, 0.54 m: with less, a dark crack from afar)
                            #else
                            if (s3 > 0.0 && shoreLake(vPositionW.xz).y < 0.5) discard;
                            #endif
                        }
                        #endif
                        #ifdef SEA3D
                        float seaM = seaMask(vPositionW.xz);
                        #endif`,
                    CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
                        #if defined(SHORE_SEA) || defined(SHORE_LAND)
                        {
                            vec2 q = wSmooth > 0.5 ? vPositionW.xz : (floor(vPositionW.xz * 20.0) + 0.5) / 20.0;     // grade de pixels do mundo (pixel art)
                            float s = shoreDist(q), sb = shoreDist(vPositionW.xz);
                            vec2 lk = shoreLake(vPositionW.xz);
                            #ifdef SHORE_SEA
                            vec3 water0 = baseColor.rgb;
                            float sw = smoothstep(0.8, 7.0, sb) * (1.0 - lk.x);                    // (na beira a ondulação vira a orla, e o lago é parado)
                            #ifndef SEA3D
                            if (sw > 0.0) baseColor.rgb = swellColor(baseColor.rgb, q, sw);
                            #endif
                            if (s < ${R} - 0.5 && lk.x < 0.999) {
                                float wob = shoreWobble(q, s);
                                vec3 gr = vec3(0.80, 0.70, 0.49);
                                #ifdef SHORE_GROUND
                                #ifdef SEA3D
                                bool onLand = near3d || sb + wob <= 0.0;                           // (near the camera the strip under the seam too: it is the sand of the place)
                                #else
                                bool onLand = sb + wob <= 0.0;
                                #endif
                                if (onLand) { tNone = 0.0; gr = terrainColor(q); wSand = 1.0 - lk.x; }      // (o chão de verdade, como no terreno ao lado, ou areia sem terra em volta)
                                #endif
                                float s1 = s + wob, s2 = sb + wob;
                                #ifdef SEA3D
                                if (near3d) { s1 = min(s1, 0.0); s2 = min(s2, 0.0); }
                                #endif
                                baseColor.rgb = shoreColor(baseColor.rgb, gr, q, s1, s2);
                            }
                            if (lk.x > 0.001) baseColor.rgb = mix(baseColor.rgb, lakeColor(water0, q, sb, lk.y), lk.x);
                            wWater = smoothstep(0.2, 2.5, sb);                                     // (água aberta: o reflexo — na espuma e na areia, não)
                            #else
                            vec3 ground0 = baseColor.rgb;
                            if (s > -5.0 && vPositionW.y < 0.4 && lk.x < 0.999) {                 // (up a slope the wet sand fades out: it used to end in a line at 0.4 m)
                                float wob = shoreWobble(q, s);
                                if (s + wob > -4.5) baseColor.rgb = mix(shoreColor(vec3(0.17, 0.41, 0.54), baseColor.rgb, q, s + wob, sb + wob), baseColor.rgb, smoothstep(0.12, 0.4, vPositionW.y));
                            }
                            if (lk.x > 0.001 && s > -4.0 && vPositionW.y < 0.4) {                 // a beira do lago: terra molhada e, depois da linha d'água, a água doce
                                float wet = 1.0 - smoothstep(0.0, 2.2, -sb);
                                vec3 g = ground0 * (1.0 - 0.22 * wet * (1.0 - lk.y));
                                g = mix(g, lakeColor(vec3(0.17, 0.41, 0.54), q, max(sb, 0.0), lk.y), smoothstep(-0.15, 0.35, sb));
                                baseColor.rgb = mix(baseColor.rgb, g, lk.x);
                            }
                            #endif
                        }
                        #endif`,
                    // REFLEXO (etapa 7, Water.reflect): o céu da hora (Fresnel: mais de lado, mais céu) e o brilho do sol nas ondulações —
                    // a normal vem da ondulação do mar aberto (swell) e de uma ondulação fina que anda com o vento (ruído animado); o sol
                    // vira cintilas que piscam nas cristas. Some na beira (espuma, lâmina d'água) e de noite (o reflexo das luzes é do
                    // NightLights).
                    CUSTOM_FRAGMENT_BEFORE_FOG: `
                        #ifdef SHORE_SEA
                        ${Water._sandLight('wSand')}
                        #endif
                        #ifdef SEA3D
                        {   // o mar 3D (o mesmo GLSL da malha): entra da beira para fora, por baixo da espuma. O reflexo antigo fica só no lago
                            float wN = smoothstep(0.05, 0.45, seaM) * (1.0 - wFoam);
                            if (wN > 0.0) {
                                vec2 sp = vPositionW.xz;
                                vec3 afar = seaAfar(sp, length(vEyePosition.xyz - vPositionW));
                                vec4 nh = seaNormalH(afar.xy, seaM * afar.z, seaFootprint(sp));
                                color.rgb = mix(color.rgb, seaColorAt(nh.xyz, normalize(vEyePosition.xyz - vPositionW), nh.w), wN);
                            }
                            wWater *= 1.0 - smoothstep(0.0, 0.05, seaM);
                        }
                        #endif
                        #ifdef SHORE_SEA
                        if (wSky.w > 0.0 && wWater > 0.0) {
                            vec4 wClk = texture2D(shoreClock, vec2(0.1, 0.5));
                            float wT = (wClk.r + wClk.b * 255.0) * 7.4;
                            vec2 wq = vPositionW.xz;
                            vec3 wsw = swell(wq);
                            #ifdef SEA3D
                            wsw = vec3(0.0);                                                       // (as ondulações antigas saíram)
                            #endif
                            vec2 wa = wq * 1.9 + vec2(wT * 0.42, wT * 0.27), wb = wq * 4.3 - vec2(wT * 0.31, -wT * 0.55);
                            float e = 0.08;
                            vec2 wr = vec2(wNoise(wa + vec2(e, 0.0)) - wNoise(wa - vec2(e, 0.0)), wNoise(wa + vec2(0.0, e)) - wNoise(wa - vec2(0.0, e))) * 0.9
                                    + vec2(wNoise(wb + vec2(e, 0.0)) - wNoise(wb - vec2(e, 0.0)), wNoise(wb + vec2(0.0, e)) - wNoise(wb - vec2(0.0, e))) * 0.5;
                            vec3 wN = normalize(vec3(-wsw.y * 0.12 - wr.x * 0.7, 1.0, -wsw.z * 0.12 - wr.y * 0.7));
                            vec3 wV = normalize(vEyePosition.xyz - vPositionW);
                            float wF = 0.05 + 0.45 * pow(1.0 - clamp(dot(wN, wV), 0.0, 1.0), 3.0);
                            color.rgb = mix(color.rgb, wSky.rgb, wF * wWater);
                            if (wScr.z > 0.0) {                                                    // o espelho: prédios, árvores e carros (alfa = onde há algo)
                                vec4 wM = texture2D(wMirror, gl_FragCoord.xy * wScr.xy + wN.xz * 0.035);
                                color.rgb = mix(color.rgb, wM.rgb * 0.85, wM.a * (0.22 + wF) * wWater);
                            }
                            vec3 wH = normalize(wSun.xyz + wV);
                            float wS = pow(max(dot(wN, wH), 0.0), 900.0) * 2.2 + pow(max(dot(wN, wH), 0.0), 60.0) * 0.06;
                            color.rgb += vec3(1.0, 0.95, 0.85) * wS * wSun.w * wWater;
                        }
                        #ifdef FOG
                        {   // o mar ao longe se dissolve no horizonte (gfx/Atmosphere.ts). O sol no ar é o do SurfaceLook, em todo StandardMaterial
                            vec3 wE = vEyePosition.xyz - vPositionW;
                            float wD = length(wE);
                            atmoEdge = atmoSea(wE.y / wD, wD);
                            atmoSun = atmoGlow(-wE / wD, slAirDir.xyz, slAirSun.rgb);
                        }
                        #endif
                        #endif`,
                };
            }
        };
    },
};
