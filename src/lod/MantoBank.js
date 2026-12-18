// ============================================================================
// MantoBank — o MANTO DE COPAS (LOD3, a copa numa bolha só, sem tronco) das plantas que estão nele POR PLANTA (a célula separada
// planta a planta: Trees3D._ladderSplit), de todas as espécies e células, num DESENHO SÓ. Antes cada espécie de cada célula separada
// ganhava a sua malha de manto instanciada (4 a 17 desenhos por quadro).
//   • A peça é UMA bolha unitária (raio 1, na origem, cor branca com o sombreado no alfa — Trees3D._mantoUnit);
//   • cada espécie entra com a sua caixa (o centro e os raios da folhagem do modelo de longe — Trees3D._mantoParams), aplicada na
//     matriz de cada instância, e a sua cor (a média da folhagem, já no tom da vegetação), no atributo de cor por instância;
//   • o material é o das árvores (a mesma luz, sombra recebida pela política do LOD3, vento e tom por planta).
// O manto da célula INTEIRA (o assado: Trees3D._mantoBake) continua à parte — uma malha por célula, sem instâncias.
//   const bank = new MantoBank(scene, vertexData, material, { flushMs });
//   bank.define(tipo, { c, r, col }) · bank.set(dono, tipo, matrizes, n) · bank.remove(dono) · bank.flush(agoraMs)
// ============================================================================
class MantoBank extends ThinTypeBank {
    constructor(scene, vertexData, material, { flushMs = 200, receiveShadows = false } = {}) {
        super(scene, { flushMs, attr: { kind: 'color', size: 4 } });
        const mesh = this.mesh = new BABYLON.Mesh('lodMantoBank', scene);
        vertexData.applyToMesh(mesh, false);
        mesh.material = material;
        mesh.useVertexColors = true;
        mesh.isPickable = false;
        mesh.receiveShadows = receiveShadows;
        mesh.alwaysSelectAsActiveMesh = true;      // (um desenho no mundo todo: a caixa cobriria o mapa — sem teste de frustum)
        mesh.doNotSyncBoundingInfo = true;
        mesh._phCat = 2;                           // (planta: o teste de desempenho a esconde junto — render/TestHide.js)
        mesh.isVisible = false;
        mesh.freezeWorldMatrix();
    }

    // c: o centro da bolha, r: os raios, col: a cor (rgb) — da espécie.
    define(typeKey, { c, r, col }) {
        if (this.types.has(typeKey)) return;
        this._addType(typeKey, { sx: r[0], sy: r[1], sz: r[2], tx: c[0], ty: c[1], tz: c[2] }, [col[0], col[1], col[2], 1]);
    }
}
