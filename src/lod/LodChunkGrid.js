// ============================================================================
// LodChunkGrid — a GRADE DA CÂMERA para o LOD: diz QUANDO vale reavaliar. A câmera fica num quadrado de `size` m (a chave espacial); só
// troca de quadrado quando sai `margin` m além da borda dele (histerese: andar em cima da linha não dispara a troca a cada passo). Cada
// troca aumenta `stamp` — quem guarda o stamp da última avaliação sabe se precisa refazer (sem refazer nada com a câmera parada no
// mesmo quadrado). Sem alocação por quadro.
//
//   const grid = new LodChunkGrid(16, 3);
//   grid.update(x, z)          → true quando a câmera trocou de quadrado (e o stamp subiu)
//   grid.stamp                 contador de trocas · grid.key: a chave do quadrado atual · LodChunkGrid.key(i, j)
//   (o raio ativo — fora da névoa = fora da placa — é o nível OUT do LodLevels.pick, com a mesma histerese)
// ============================================================================
class LodChunkGrid {
    constructor(size, margin) {
        this.size = size;
        this.margin = margin;
        this.cellI = 0;
        this.cellJ = 0;
        this.stamp = 0;
        this.placed = false;
    }

    static key(i, j) { return (i + 32768) * 65536 + (j + 32768); }

    get key() { return LodChunkGrid.key(this.cellI, this.cellJ); }

    update(x, z) {
        if (this.placed && this._insideCurrent(x, z)) return false;
        this.cellI = Math.floor(x / this.size);
        this.cellJ = Math.floor(z / this.size);
        this.placed = true;
        this.stamp++;
        return true;
    }

    // Força a próxima avaliação (troca de nível gráfico, liga/desliga do LOD).
    invalidate() { this.placed = false; }

    _insideCurrent(x, z) {
        const s = this.size, m = this.margin;
        const x0 = this.cellI * s - m, z0 = this.cellJ * s - m;
        return x >= x0 && x < x0 + s + 2 * m && z >= z0 && z < z0 + s + 2 * m;
    }
}
