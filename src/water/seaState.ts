// ============================================================================
// Estado do mar 3D: os parâmetros ajustados no laboratório, no MESMO formato do JSON que ele exporta.
//
// Para trocar o mar: cole o JSON novo no lugar do objeto abaixo (de `{"version"` até a `}` final) e rode `npm run build:water`
// (regera os .js que o index.html carrega). No console do jogo dá para testar sem recompilar: `Sea.setState({...})` (o mar
// perto da câmera e o empuxo mudam na hora; o mar distante, que é compilado no material do mundo, muda ao recarregar a página).
//
//   waves[]   até 4 ondas de Gerstner: directionDeg (0 = +X, 90 = +Z), steepness (a soma tem de ficar abaixo de 1) e wavelength (m)
//   physics   waterDensity (kg/m³), dragPerProbe (N·s/m por probe na caixa do laboratório: os corpos do jogo usam o valor escalado
//             para o mesmo amortecimento), crateMass/crateSize/crateCount (as caixas de teste, `?caixas=1`; altura = 0,5 × tamanho)
//             e cpuWaveCount (quantas ondas, das maiores, a física usa)
//   look      cores (deepColor/shallowColor pela altura, skyColor no Fresnel), sol (azimute como directionDeg, elevação) e o
//             expoente do brilho (Blinn-Phong)
//   mesh      a malha do laboratório (size e subdivisions). No jogo a malha é em anéis: Config.sea3d.mesh
// ============================================================================

interface SeaWaveState {
    directionDeg: number;
    steepness: number;
    wavelength: number;
}

interface SeaPhysicsState {
    waterDensity: number;
    dragPerProbe: number;
    crateMass: number;
    crateSize: number;
    crateCount: number;
    cpuWaveCount: number;
}

interface SeaLookState {
    deepColor: string;
    shallowColor: string;
    skyColor: string;
    sunAzimuthDeg: number;
    sunElevationDeg: number;
    specularPower: number;
}

interface SeaMeshState {
    size: number;
    subdivisions: number;
}

interface SeaState {
    version: number;
    waves: SeaWaveState[];
    physics: SeaPhysicsState;
    look: SeaLookState;
    mesh: SeaMeshState;
}

const SEA_STATE: SeaState = {"version":1,"waves":[{"directionDeg":10,"steepness":0.06,"wavelength":18},{"directionDeg":70,"steepness":0.05,"wavelength":9},{"directionDeg":130,"steepness":0.04,"wavelength":4},{"directionDeg":-50,"steepness":0.03,"wavelength":2}],"physics":{"waterDensity":1000,"dragPerProbe":120,"crateMass":100,"crateSize":1,"crateCount":8,"cpuWaveCount":4},"look":{"deepColor":"#14303f","shallowColor":"#2b5560","skyColor":"#6e7c86","sunAzimuthDeg":35,"sunElevationDeg":35,"specularPower":256},"mesh":{"size":128,"subdivisions":32}};
