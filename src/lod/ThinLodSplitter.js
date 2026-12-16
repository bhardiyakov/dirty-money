// ============================================================================
// ThinLodSplitter — separa as THIN INSTANCES de UM grupo (as plantas de uma espécie numa célula, por exemplo) pelos 6 níveis do
// LodLevels, POR INSTÂNCIA: cada uma vai para o buffer de saída do seu nível (a malha cheia, a de longe, o manto, o impostor) ou para
// nenhum (escondida). O nível anterior de cada instância fica guardado (Uint8Array) para a histerese do LodLevels.pick.
//
// Os buffers de saída são do CHAMADOR (Float32Array com espaço para todas as instâncias), reaproveitados a cada separação: nada é
// alocado no laço — o coletor de lixo não entra no quadro. A posição de cada instância (x, z: a translação da matriz, floats 12 e 14)
// é lida da matriz de origem, que não muda.
//
//   const split = new ThinLodSplitter(matrizes);          // Float32Array de 16 floats por instância
//   split.split(cx, cz, bands, histerese, rota, saidas);  // rota[nível] = índice em saidas (−1 = escondida)
//   split.counts[k]                                       // quantas instâncias foram para saidas[k]
// ============================================================================
class ThinLodSplitter {
    static FLOATS_PER_MATRIX = 16;
    static UNSET = 255;

    constructor(sourceMatrices) {
        this.source = sourceMatrices;
        this.count = sourceMatrices.length / ThinLodSplitter.FLOATS_PER_MATRIX;
        this.levels = new Uint8Array(this.count).fill(ThinLodSplitter.UNSET);
        this.counts = new Int32Array(LodLevels.OUT + 1);
    }

    // Cada instância: a distância horizontal ao ponto (cameraX, cameraZ) → o nível (com histerese) → o buffer da rota dele.
    split(cameraX, cameraZ, bands, hysteresis, route, outputs) {
        const src = this.source, levels = this.levels, counts = this.counts, stride = ThinLodSplitter.FLOATS_PER_MATRIX;
        counts.fill(0);
        for (let i = 0; i < this.count; i++) {
            const offset = i * stride;
            const dx = src[offset + 12] - cameraX, dz = src[offset + 14] - cameraZ;
            const previous = levels[i] === ThinLodSplitter.UNSET ? 0 : levels[i];
            const level = LodLevels.pick(Math.sqrt(dx * dx + dz * dz), previous, bands, hysteresis);
            levels[i] = level;
            const target = route[level];
            if (target < 0) continue;
            const out = outputs[target], base = counts[target] * stride;
            for (let k = 0; k < stride; k++) out[base + k] = src[offset + k];      // (sem subarray: cada view seria um objeto novo)
            counts[target]++;
        }
        return counts;
    }

    // A célula inteira mudou de nível de uma vez (longe da câmera): o nível guardado de cada instância acompanha, para a histerese
    // continuar valendo quando ela voltar a ser separada planta a planta.
    setAll(level) { this.levels.fill(level); }
}
