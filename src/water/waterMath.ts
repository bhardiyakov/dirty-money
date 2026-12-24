// ============================================================================
// WaterMath: a conta da água que todo mundo divide. Sem GPU e sem estado de personagem: dado (x, z) e o relógio do mar, a resposta é
// sempre a mesma.
//
//   sampleGroundHeight(x, z)     onde se pisa: na água, o FUNDO (negativo: a superfície parada é y = 0); em terra, Relief.floor
//   sampleWaveHeight(x, z, n)    a onda de Gerstner (SeaWaves) com as n maiores ondas
//   computeWaterContact(...)     os dois juntos: superfície, fundo e a coluna d'água
//   computeSubmersionState(...)  WALK_NORMAL / WADE / SWIM pela fração do corpo na água, com histerese
//
// O FUNDO: o mapa não tem batimetria, só a distância até a beira. O Water._makeField já calcula essa distância com sinal (+ mar, − terra,
// 1 texel = 2 u, desfocada para a escada das células virar curva); aqui ela ganha a ondulação da praia (a mesma do WaterPlugin) e vira
// profundidade pelo perfil Config.water.bed: um banco de areia de rampa suave que afunda cada vez mais. A GPU lê a MESMA grade
// (bedTex: R = distância, G = água doce) e aplica o MESMO perfil (profileGlsl), então o pé e o desenho do fundo batem.
// ============================================================================

interface WaterContact {
    inWater: boolean;
    waterY: number;         // superfície agora (com a onda)
    groundY: number;        // o fundo
    depth: number;          // coluna d'água agora: max(0, waterY − groundY)
    level: number;          // coluna que conta para o estado (a onda pesa só Config.water.waveWeight)
}

type AquaticState = 0 | 1 | 2;

const AQUATIC = { WALK_NORMAL: 0, WADE: 1, SWIM: 2 } as const;

const WaterMath = {
    STATES: ['WALK_NORMAL', 'WADE', 'SWIM'],
    SHORE_MAX: 160,                         // u: daqui para fora o fundo já está no máximo
    shore: null as Float32Array | null,     // distância com sinal até a linha d'água
    fresh: null as Float32Array | null,     // 0 mar … 1 água doce
    nx: 0,
    nz: 0,
    cell: 2,
    x0: 0,
    z0: 0,

    // A grade, a partir do campo do WaterPlugin (`dist` em u, `lake` 0..1).
    setShore(dist: Float32Array, lake: Float32Array, nx: number, nz: number, cell: number): void {
        const W = Config.world, S = new Float32Array(nx * nz);
        this.nx = nx; this.nz = nz; this.cell = cell; this.x0 = W.minX; this.z0 = W.minZ;
        const at = (i: number, j: number): number => dist[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
            const k = j * nx + i, s = dist[k];
            S[k] = s < -8 ? -8 : s > 12 ? Math.min(this.SHORE_MAX, s)
                : s + this._wobble(W.minX + (i + 0.5) * cell, W.minZ + (j + 0.5) * cell, s, at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1));
        }
        this.shore = S; this.fresh = lake;
    },

    // A ondulação da beira ao longo da praia (shoreWobble do WaterPlugin): (gx, gz) = para onde a distância cresce.
    _wobble(x: number, z: number, s: number, gx: number, gz: number): number {
        const l = Math.hypot(gx, gz);
        if (l < 0.1) return 0;
        const px = x - gx / l * s, pz = z - gz / l * s;
        return 0.3 * Math.sin(px * 0.43 + pz * 0.31 + 1.3) + 0.16 * Math.sin(px * -0.52 + pz * 0.61 + 4.1);
    },

    _bilinear(D: Float32Array, x: number, z: number): number {
        const nx = this.nx, nz = this.nz, fx = (x - this.x0) / this.cell - 0.5, fz = (z - this.z0) / this.cell - 0.5;
        const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
        const i0 = i < 0 ? 0 : i >= nx ? nx - 1 : i, i1 = i + 1 < 0 ? 0 : i + 1 >= nx ? nx - 1 : i + 1;
        const j0 = (j < 0 ? 0 : j >= nz ? nz - 1 : j) * nx, j1 = (j + 1 < 0 ? 0 : j + 1 >= nz ? nz - 1 : j + 1) * nx;
        const a = D[j0 + i0] + (D[j0 + i1] - D[j0 + i0]) * tx, b = D[j1 + i0] + (D[j1 + i1] - D[j1 + i0]) * tx;
        return a + (b - a) * tz;
    },

    // Distância até a linha d'água (+ dentro d'água). Fora do mapa: mar aberto (beyondGlsl).
    shoreDistance(x: number, z: number): number {
        if (!this.shore) return typeof WorldMap === 'undefined' ? this.SHORE_MAX : WorldMap.waterDepth(x, z) || -1;
        const s = this._bilinear(this.shore, x, z), x1 = this.x0 + this.nx * this.cell, z1 = this.z0 + this.nz * this.cell;
        const past = Math.max(0, this.x0 - x, x - x1) + Math.max(0, this.z0 - z, z - z1);
        return past > 0 ? Math.min(this.SHORE_MAX, Math.max(0, s) + past) : s;
    },

    // PAST THE EDGE OF THE MAP it is open sea, farther from the shore at every metre. The textures repeat their last texel there: a beach that meets the
    // edge ran on to the horizon as a stripe of foam. s = the distance read at uv, size = metres of the whole grid.
    beyondGlsl(): string {
        return `
            float beyondMap(float s, vec2 uv, vec2 size) {
                vec2 o = max(abs(uv - 0.5) - 0.5, 0.0) * size;
                float past = o.x + o.y;
                return past > 0.0 ? max(s, 0.0) + past : s;
            }`;
    },

    // Profundidade (m, água parada) a `s` u da linha d'água.
    profile(s: number): number {
        if (!(s > 0)) return 0;
        const B = Config.water.bed, q = B.slope * s + B.curve * Math.max(0, s - B.shelf) ** 2;
        return B.max * (1 - Math.exp(-q / B.max));
    },

    profileGlsl(): string {
        const B = Config.water.bed, n = (v: number): string => v.toFixed(7);
        return `
            float bedProfile(float s) {
                float o = max(0.0, s - ${n(B.shelf)}), q = ${n(B.slope)} * max(s, 0.0) + ${n(B.curve)} * o * o;
                return ${n(B.max)} * (1.0 - exp(-q / ${n(B.max)}));
            }`;
    },

    // Há água aqui para quem está neste nível? Em cima de ponte e de píer, não; `below` = embaixo da ponte.
    isWet(x: number, z: number, below = false): boolean {
        if (typeof MapGeo === 'undefined') return this.shoreDistance(x, z) > 0;
        if (typeof Interiors !== 'undefined' && Interiors && Interiors.active) return false;
        if (!(this.shoreDistance(x, z) > 0) || MapGeo.onDock(x, z)) return false;
        return below || !RoadPlan.onBridge(x, z);
    },

    sampleGroundHeight(x: number, z: number, below = false): number {
        if (this.isWet(x, z, below)) return -this.profile(this.shoreDistance(x, z));
        return typeof Relief !== 'undefined' ? Relief.floor(x, z) : 0;
    },

    // Altura da onda. count: quantas ondas, das maiores (1 = só a dominante, para quem está longe); sem ele, as da física.
    sampleWaveHeight(x: number, z: number, count?: number): number {
        return Sea.on ? SeaWaves.heightAt(x, z, count) : 0;
    },

    computeWaterContact(x: number, z: number, out: WaterContact, count?: number, below = false): WaterContact {
        out.inWater = this.isWet(x, z, below);
        if (!out.inWater) {
            out.waterY = 0; out.groundY = this.sampleGroundHeight(x, z, below); out.depth = 0; out.level = 0;
            return out;
        }
        out.groundY = -this.profile(this.shoreDistance(x, z));
        out.waterY = this.sampleWaveHeight(x, z, count);
        out.depth = Math.max(0, out.waterY - out.groundY);
        out.level = Math.max(0, out.waterY * Config.water.waveWeight - out.groundY);
        return out;
    },

    // O estado pela fração do corpo na água. Entra no nado em `swimIn` e só sai abaixo de `swimOut`: entre os dois, fica como está.
    computeSubmersionState(prev: AquaticState, ratio: number): AquaticState {
        const T = Config.water.submersion;
        if (ratio >= T.swimIn || (prev === AQUATIC.SWIM && ratio >= T.swimOut)) return AQUATIC.SWIM;
        return ratio >= T.wade ? AQUATIC.WADE : AQUATIC.WALK_NORMAL;
    },

    // Fração da velocidade em terra: 1 até `wade`, cai em linha reta até `wadeSpeed` em `swimIn`.
    wadeSpeed(ratio: number): number {
        const T = Config.water.submersion, t = Math.min(1, Math.max(0, (ratio - T.wade) / (T.swimIn - T.wade)));
        return 1 - (1 - Config.water.wadeSpeed) * t;
    },
};
