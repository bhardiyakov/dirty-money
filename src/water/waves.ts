// ============================================================================
// SeaWaves: as ondas de Gerstner do mar 3D. É a FONTE DE VERDADE: os parâmetros (SEA_STATE) entram aqui uma vez e daqui saem o
// uniforme da GPU (`uniform vec4 waves[4]`), o relógio e a altura da água na CPU, que o empuxo (buoyancy.ts), quem nada e o
// balanço dos barcos usam. Não há leitura de volta da GPU: a CPU refaz a mesma conta.
//
// Por onda (direção d = (cos θ, sin θ), k = 2π/λ, c = √(g/k), a = steepness/k), num ponto (x, z) da GRADE (a posição de repouso):
//     f = k · (d · (x, z) − c · t)
//     deslocamento = (d.x · a · cos f,  a · sin f,  d.z · a · cos f)
// O ponto da grade anda (as cristas se juntam, os cavados se abrem); para saber a altura da água num ponto do MUNDO a CPU inverte
// o deslocamento horizontal com 3 iterações de ponto fixo e só então lê y. A física usa só as `cpuWaveCount` ondas maiores
// (as curtas ficam só no desenho: mexem quase nada num casco).
//
// MÁSCARA DE MAR ABERTO (m, 0..1, grade de 4 u feita uma vez a partir do WorldMap): 0 em terra, no lago e nos rios; no mar sobe da
// beira (2 u) até 1 (14 u), a mesma regra do Waves.open de antes. A onda inteira é multiplicada pelo envelope
// env(m) = m · smoothstep(ENV_START, ENV_FULL, m): na faixa da beira (m < ENV_START, até ~7,5 u da areia, onde a arrebentação acaba) a
// água é parada e quem desenha é o plano antigo (a orla: espuma, raso, a água subindo na areia). A GPU lê a mesma grade (textura
// NEAREST) e interpola do mesmo jeito.
// ============================================================================

interface SeaWave {
    dirX: number;
    dirZ: number;
    steepness: number;
    wavelength: number;
    k: number;              // número de onda (rad/m)
    c: number;              // velocidade de fase (m/s)
    omega: number;          // frequência (rad/s) = k · c
    a: number;              // amplitude (m) = steepness / k
}

interface SeaVec3 {
    x: number;
    y: number;
    z: number;
}

// Superfície num ponto do mundo: altura, inclinação (∂h/∂x, ∂h/∂z) e a velocidade horizontal da água (m/s).
interface SeaSample {
    h: number;
    gx: number;
    gz: number;
    vx: number;
    vz: number;
}

interface SeaMask {
    data: Uint8Array;       // 0..255, com uma borda de 1 texel de mar aberto (255)
    nx: number;
    nz: number;
    x0: number;             // canto (x, z) do texel (0, 0)
    z0: number;
    cell: number;
}

const SEA_G = 9.81;
const SEA_MAX_WAVES = 4;

const SeaWaves = {
    state: SEA_STATE,
    waves: [] as SeaWave[],                 // da maior amplitude para a menor (no máximo 4)
    cpuCount: 0,
    sumAmplitude: 0,                        // Σ a de todas as ondas (altura máxima da crista no mar aberto)
    sumSteepness: 0,
    time: 0,                                // s: o MESMO relógio do shader e do empuxo (anda no passo da física)
    gpuWaves: new Float32Array(SEA_MAX_WAVES * 4),
    deep: [0, 0, 0] as number[],
    shallow: [0, 0, 0] as number[],
    sky: [0, 0, 0] as number[],
    sunDir: [0, 1, 0] as number[],
    warnings: [] as string[],

    MASK_CELL: 4,
    ENV_START: 0.44,                        // m na linha onde a arrebentação da orla termina (~7,5 u da areia): ali a onda começa
    ENV_FULL: 0.7,                          // (~9,6 u) daqui em diante a onda acompanha m até o mar aberto
    mask: null as SeaMask | null,

    _d: { x: 0, y: 0, z: 0 } as SeaVec3,
    // O caminho quente (o laço do empuxo) passa os números por Float64Arrays fixas, nunca por argumento ou retorno: o V8 põe numa caixa
    // nova (lixo) cada número que atravessa uma chamada que ele não embutiu, e qual ele embute muda com o tamanho do código em volta.
    // Só o `count` (inteiro, que não vai para caixa) atravessa. As funções públicas (maskAt, envelope, displacement, heightAt) são
    // invólucros das internas.
    probe: new Float64Array(5),             // entrada/saída do probeHeight: [0, 1] x, z do mundo → [2] altura, [3, 4] ponto da grade
    _g: new Float64Array(7),                // [0, 1] ponto da grade · [2] máscara m · [3] envelope · [4, 5, 6] deslocamento

    // Problemas do estado (vazio = válido). A soma de steepness tem de ficar abaixo de 1 (senão as cristas se dobram em laço).
    validate(s: SeaState): string[] {
        const out: string[] = [];
        if (!s || !Array.isArray(s.waves) || !s.waves.length) out.push('sem ondas');
        else {
            if (s.waves.length > SEA_MAX_WAVES) out.push(`${s.waves.length} ondas: o shader usa só ${SEA_MAX_WAVES}`);
            let sum = 0;
            for (const w of s.waves) {
                if (!(w.wavelength > 0)) out.push(`comprimento de onda inválido (${w.wavelength})`);
                if (!(w.steepness >= 0)) out.push(`steepness inválido (${w.steepness})`);
                sum += w.steepness || 0;
            }
            if (!(sum < 1)) out.push(`soma de steepness = ${sum.toFixed(3)} (tem de ficar abaixo de 1)`);
        }
        if (!s || !s.physics || !(s.physics.waterDensity > 0)) out.push('densidade da água inválida');
        if (!s || !s.mesh || !(s.mesh.size > 0) || !(s.mesh.subdivisions >= 1)) out.push('malha inválida');
        return out;
    },

    // Lê um estado (formato do laboratório). Estado inválido: avisa no console e corrige o que der (soma de steepness → 0,99).
    setState(s: SeaState): void {
        this.warnings = this.validate(s);
        for (const w of this.warnings) console.warn(`[MAR] ${w}`);
        this.state = s;
        const list = s.waves.filter((w) => w.wavelength > 0 && w.steepness >= 0).map((w): SeaWave => {
            const r = w.directionDeg * Math.PI / 180, k = 2 * Math.PI / w.wavelength, c = Math.sqrt(SEA_G / k);
            return { dirX: Math.cos(r), dirZ: Math.sin(r), steepness: w.steepness, wavelength: w.wavelength, k, c, omega: k * c, a: w.steepness / k };
        });
        list.sort((p, q) => q.a - p.a);
        list.length = Math.min(list.length, SEA_MAX_WAVES);
        let sum = 0;
        for (const w of list) sum += w.steepness;
        if (sum >= 1) {
            const f = 0.99 / sum;
            for (const w of list) { w.steepness *= f; w.a = w.steepness / w.k; }
            sum = 0.99;
        }
        this.waves = list;
        this.sumSteepness = sum;
        this.sumAmplitude = list.reduce((t, w) => t + w.a, 0);
        this.cpuCount = Math.max(0, Math.min(list.length, Math.round(s.physics.cpuWaveCount)));
        const G = this.gpuWaves;
        for (let i = 0; i < SEA_MAX_WAVES; i++) {
            const w = list[i];
            G[i * 4] = w ? w.dirX : 1; G[i * 4 + 1] = w ? w.dirZ : 0; G[i * 4 + 2] = w ? w.steepness : 0; G[i * 4 + 3] = w ? w.wavelength : 1;
        }
        const L = s.look;
        this.deep = SeaWaves.hex(L.deepColor); this.shallow = SeaWaves.hex(L.shallowColor); this.sky = SeaWaves.hex(L.skyColor);
        const az = L.sunAzimuthDeg * Math.PI / 180, el = L.sunElevationDeg * Math.PI / 180;
        this.sunDir = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
    },

    hex(c: string): number[] {
        const v = parseInt(c.replace('#', ''), 16);
        return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255];
    },

    advance(dt: number): void { this.time += dt; },

    // Fase de cada onda agora (ω·t, em voltas 0..1): o plano antigo (material congelado) a recebe por textura.
    phase(i: number): number {
        const w = this.waves[i];
        if (!w) return 0;
        const p = w.omega * this.time / (Math.PI * 2);
        return p - Math.floor(p);
    },

    // ----------------------------------------------------------------- máscara
    // Valor da máscara num ponto do mundo (a regra do Waves.open): fora do mapa é mar aberto.
    _openAt(x: number, z: number): number {
        const W = WorldMap, i = W.index(x, z);
        if (i < 0) return 1;
        const depth = W.waterDepth(x, z);
        if (!(depth > 0)) return 0;
        if (W.isSea && W.isSea[i] !== 1) return 0;
        const s = Math.min(1, Math.max(0, (depth - 2) / 12));
        return s * s * (3 - 2 * s);
    },

    // Monta a grade (uma vez, com o mapa pronto). Sem o WorldMap (página de teste): tudo mar aberto.
    ensureMask(): SeaMask | null {
        if (this.mask) return this.mask;
        if (typeof WorldMap === 'undefined' || !WorldMap.dist || typeof Config === 'undefined') return null;
        const W = Config.world, c = this.MASK_CELL;
        // (largura múltipla de 4: a linha da textura de 1 byte por texel fica alinhada para o upload)
        const nx = Math.ceil((Math.ceil((W.maxX - W.minX) / c) + 2) / 4) * 4, nz = Math.ceil((W.maxZ - W.minZ) / c) + 2;
        const x0 = W.minX - c, z0 = W.minZ - c, data = new Uint8Array(nx * nz);
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
            const x = x0 + (i + 0.5) * c, border = i === 0 || j === 0 || j === nz - 1 || x > W.maxX;
            data[j * nx + i] = border ? 255 : Math.round(this._openAt(x, z0 + (j + 0.5) * c) * 255);
        }
        this.mask = { data, nx, nz, x0, z0, cell: c };
        return this.mask;
    },

    // m em (x, z): bilinear entre os centros dos texels, com a borda repetida (a textura usa CLAMP e a mesma conta).
    maskAt(x: number, z: number): number {
        const G = this._g;
        G[0] = x; G[1] = z;
        this._maskG();
        return G[2];
    },

    // (a conta: _g[0], _g[1] → _g[2])
    _maskG(): void {
        const G = this._g, M = this.mask || this.ensureMask();
        if (!M) { G[2] = 1; return; }
        const fx = (G[0] - M.x0) / M.cell - 0.5, fz = (G[1] - M.z0) / M.cell - 0.5;
        const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, nx = M.nx, nz = M.nz, D = M.data;
        const i0 = i < 0 ? 0 : i >= nx ? nx - 1 : i, i1 = i + 1 < 0 ? 0 : i + 1 >= nx ? nx - 1 : i + 1;
        const j0 = j < 0 ? 0 : j >= nz ? nz - 1 : j, j1 = j + 1 < 0 ? 0 : j + 1 >= nz ? nz - 1 : j + 1;
        const a = D[j0 * nx + i0] + (D[j0 * nx + i1] - D[j0 * nx + i0]) * tx;
        const b = D[j1 * nx + i0] + (D[j1 * nx + i1] - D[j1 * nx + i0]) * tx;
        G[2] = (a + (b - a) * tz) / 255;
    },

    // Algum ponto com onda (m ≥ ENV_START) no retângulo [x0, x1] × [z0, z1]? (a malha perto da câmera só se desenha se houver)
    openIn(x0: number, z0: number, x1: number, z1: number): boolean {
        const M = this.mask || this.ensureMask();
        if (!M) return true;
        const lim = Math.floor(this.ENV_START * 255), c = M.cell;
        const i0 = Math.max(0, Math.floor((x0 - M.x0) / c)), i1 = Math.min(M.nx - 1, Math.floor((x1 - M.x0) / c));
        const j0 = Math.max(0, Math.floor((z0 - M.z0) / c)), j1 = Math.min(M.nz - 1, Math.floor((z1 - M.z0) / c));
        if (i0 > i1 || j0 > j1) return x1 < M.x0 || z1 < M.z0 || x0 > M.x0 + M.nx * c || z0 > M.z0 + M.nz * c;     // (fora da grade: mar aberto)
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (M.data[j * M.nx + i] >= lim) return true;
        return false;
    },

    // Envelope da onda para um valor de máscara: 0 na faixa da beira, sobe entre ENV_START e ENV_FULL e acompanha m no mar aberto.
    envelope(m: number): number {
        const G = this._g;
        G[2] = m;
        this._envG();
        return G[3];
    },

    // (a conta: _g[2] → _g[3])
    _envG(): void {
        const G = this._g, m = G[2], t = Math.min(1, Math.max(0, (m - this.ENV_START) / (this.ENV_FULL - this.ENV_START)));
        G[3] = m * t * t * (3 - 2 * t);
    },

    // ------------------------------------------------------------------- ondas
    // Deslocamento do ponto da GRADE (px, pz) com as `count` primeiras ondas (as maiores), já com o envelope.
    displacement(px: number, pz: number, count: number, out: SeaVec3): SeaVec3 {
        const G = this._g;
        G[0] = px; G[1] = pz;
        this._dispG(count);
        out.x = G[4]; out.y = G[5]; out.z = G[6];
        return out;
    },

    // (a conta: o ponto da grade em _g[0], _g[1] → máscara, envelope e o deslocamento em _g[4..6])
    _dispG(count: number): void {
        this._maskG();
        this._envG();
        const G = this._g, px = G[0], pz = G[1], e = G[3];
        let dx = 0, dy = 0, dz = 0;
        if (e > 0) {
            const W = this.waves, t = this.time, n = count < W.length ? count : W.length;
            for (let i = 0; i < n; i++) {
                const w = W[i], f = w.k * (w.dirX * px + w.dirZ * pz - w.c * t), a = w.a * e, cf = Math.cos(f);
                dx += w.dirX * a * cf;
                dy += a * Math.sin(f);
                dz += w.dirZ * a * cf;
            }
        }
        G[4] = dx; G[5] = dy; G[6] = dz;
    },

    // Altura da água no ponto do MUNDO (probe[0], probe[1]): inverte o deslocamento horizontal com 3 iterações de ponto fixo
    // p ← (x, z) − D(p) e lê y no p final. Saída: probe[2] = altura, probe[3], probe[4] = o ponto da grade. É o caminho do laço do
    // empuxo (sem alocação: ver `probe`).
    probeHeight(count: number): void {
        const io = this.probe, G = this._g, x = io[0], z = io[1];
        G[0] = x; G[1] = z;
        for (let it = 0; ; it++) {
            this._dispG(count);
            if (it === 3) break;
            G[0] = x - G[4]; G[1] = z - G[6];
        }
        io[2] = G[5]; io[3] = G[0]; io[4] = G[1];
    },

    // Ponto da grade que, deslocado, cai em (x, z) do mundo. Devolve em out.x/out.z.
    gridPoint(x: number, z: number, count: number, out: SeaVec3): SeaVec3 {
        const io = this.probe;
        io[0] = x; io[1] = z;
        this.probeHeight(count);
        out.x = io[3]; out.y = 0; out.z = io[4];
        return out;
    },

    // Altura da água (m) num ponto do mundo, como a física a vê (cpuWaveCount ondas).
    heightAt(x: number, z: number, count?: number): number {
        const io = this.probe;
        io[0] = x; io[1] = z;
        this.probeHeight(count === undefined ? this.cpuCount : count);
        return io[2];
    },

    // Superfície num ponto do mundo para quem só quer saber "como está a água aqui" (quem nada, o empurrão nos barcos): altura,
    // inclinação pela normal analítica e a velocidade horizontal da água (Gerstner: d · a · ω · sin f — na crista ela anda junto).
    sample(x: number, z: number, out: SeaSample, count?: number): SeaSample {
        if (count === undefined) count = this.cpuCount;
        const P = this.gridPoint(x, z, count, this._d), px = P.x, pz = P.z;
        const e = this.envelope(this.maskAt(px, pz));
        let h = 0, vx = 0, vz = 0, tx = 1, ty = 0, tz = 0, bx = 0, by = 0, bz = 1;
        if (e > 0) {
            const W = this.waves, t = this.time, n = count < W.length ? count : W.length;
            for (let i = 0; i < n; i++) {
                const w = W[i], f = w.k * (w.dirX * px + w.dirZ * pz - w.c * t), a = w.a * e, s = w.steepness * e;
                const sf = Math.sin(f), cf = Math.cos(f);
                h += a * sf;
                vx += w.dirX * a * w.omega * sf; vz += w.dirZ * a * w.omega * sf;
                tx -= w.dirX * w.dirX * s * sf; ty += w.dirX * s * cf; tz -= w.dirX * w.dirZ * s * sf;
                bx -= w.dirX * w.dirZ * s * sf; by += w.dirZ * s * cf; bz -= w.dirZ * w.dirZ * s * sf;
            }
        }
        // normal = B × T (para cima): a inclinação é −N.xz / N.y
        const nx = by * tz - bz * ty, ny = bz * tx - bx * tz, nz = bx * ty - by * tx;
        out.h = h; out.vx = vx; out.vz = vz;
        out.gx = ny > 1e-6 ? -nx / ny : 0; out.gz = ny > 1e-6 ? -nz / ny : 0;
        return out;
    },
};

SeaWaves.setState(SEA_STATE);
