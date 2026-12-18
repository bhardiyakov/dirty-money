// ============================================================================
// ImpostorBank — o LOD4: IMPOSTORES ESTÁTICOS por TIPO de asset (uma espécie de planta, por exemplo). Cada tipo tem:
//   • UMA foto (RenderTargetTexture de `size` px, tirada UMA vez, de lado, em projeção ortográfica, com a cor pura do modelo — sem luz,
//     sem névoa, sem o tom da tela: a luz e a névoa do jogo entram depois, no material do impostor);
//   • UM material (StandardMaterial, corte por ALFA — alphaCutOff, sem mistura: sem ordenar nem pintar duas vezes o mesmo pixel —,
//     sem projetar nem receber sombra, normais para cima: o impostor acende e escurece com o sol e o céu, no ciclo dia-noite);
//   • UMA malha de 2 quads cruzados (4 triângulos) com THIN INSTANCES — todas as plantas daquele tipo no LOD4, no mundo inteiro, num
//     desenho só. O buffer de matrizes é reaproveitado (cresce ×1,5 quando falta espaço, nunca encolhe).
//
// Quem tem instâncias no LOD4 (um "dono": a entrada do LOD de uma célula) avisa com set(dono, tipo, matrizes, quantas); o lote é
// remontado no máximo a cada `flushMs` (flush, todo quadro) e só se algo mudou. A cópia é das matrizes já prontas (sem alocação).
//
//   const bank = new ImpostorBank(scene, { size, alphaCutOff, flushMs, layerMask });
//   bank.define(tipo, vertexData)            a foto e a malha do tipo (vertexData: positions, colors, indices — o modelo na origem)
//   bank.set(dono, tipo, matrizes, n) · bank.remove(dono) · bank.flush(agoraMs) · bank.dispose()
// ============================================================================
class ImpostorBank {
    static CAPTURE_LAYER = 0x10000000;      // (a câmera do jogo não vê esta camada: o modelo da foto nunca aparece na tela)
    static FLOATS_PER_MATRIX = 16;

    constructor(scene, { size = 128, alphaCutOff = 0.5, flushMs = 200 } = {}) {
        this.scene = scene;
        this.size = size;
        this.alphaCutOff = alphaCutOff;
        this.flushMs = flushMs;
        this.types = new Map();             // tipo → { mesh, material, texture, data, capacity, total }
        this.owners = [];                   // donos com instâncias (owner._impSlot = índice aqui)
        this.dirty = false;
        this.lastFlush = 0;
        this.stats = { types: 0, instances: 0, flushes: 0 };
    }

    has(typeKey) { return this.types.has(typeKey); }

    define(typeKey, vertexData) {
        if (this.types.has(typeKey)) return;
        const box = this._bounds(vertexData.positions);
        const texture = this._captureTexture(typeKey, vertexData, box);
        const material = this._material(typeKey, texture);
        const mesh = this._crossedQuads(typeKey, box, material);
        this.types.set(typeKey, { mesh, material, texture, data: null, capacity: 0, total: 0, dirty: false });
        this.stats.types++;
    }

    set(owner, typeKey, matrices, count) {
        if (count <= 0 || !this.types.has(typeKey)) { this.remove(owner); return; }
        if (owner._impSlot === undefined) { owner._impSlot = this.owners.length; this.owners.push(owner); }
        else if (owner._impKey !== typeKey) this._mark(owner._impKey);
        this._mark(typeKey);
        owner._impKey = typeKey;
        owner._impData = matrices;
        owner._impCount = count;
        this.dirty = true;
    }

    remove(owner) {
        const slot = owner._impSlot;
        if (slot === undefined) return;
        this._mark(owner._impKey);
        const last = this.owners.pop();
        if (last !== owner) { this.owners[slot] = last; last._impSlot = slot; }
        owner._impSlot = undefined;
        owner._impCount = 0;
        owner._impData = null;
        this.dirty = true;
    }

    _mark(typeKey) { const t = this.types.get(typeKey); if (t) t.dirty = true; }

    // Remonta os lotes (todo quadro; só trabalha se algo mudou e já passou flushMs desde a última vez). Only the types that changed
    // are rebuilt and sent, and only their used part (not the whole capacity): ~300 KB a flush less near the forest.
    flush(nowMs) {
        if (!this.dirty || nowMs - this.lastFlush < this.flushMs) return false;
        this.dirty = false;
        this.lastFlush = nowMs;
        for (const type of this.types.values()) if (type.dirty) type.total = 0;
        for (let i = 0; i < this.owners.length; i++) { const t = this.types.get(this.owners[i]._impKey); if (t.dirty) t.total += this.owners[i]._impCount; }
        for (const type of this.types.values()) if (type.dirty) { this._reserve(type); type.total = 0; }
        for (let i = 0; i < this.owners.length; i++) if (this.types.get(this.owners[i]._impKey).dirty) this._append(this.owners[i]);
        let instances = 0;
        for (const type of this.types.values()) { if (type.dirty) { this._upload(type); type.dirty = false; } instances += type.total; }
        this.stats.instances = instances;
        this.stats.flushes++;
        return true;
    }

    dispose() {
        for (const type of this.types.values()) { type.mesh.dispose(); type.material.dispose(); type.texture.dispose(); }
        this.types.clear();
        for (const owner of this.owners) owner._impSlot = undefined;
        this.owners.length = 0;
    }

    // ---- lote ------------------------------------------------------------------------------------------------------------------

    _reserve(type) {
        const needed = type.total * ImpostorBank.FLOATS_PER_MATRIX;
        if (needed <= type.capacity) return;
        type.capacity = Math.max(needed, Math.ceil(type.capacity * 1.5), 64 * ImpostorBank.FLOATS_PER_MATRIX);
        type.data = new Float32Array(type.capacity);
        type.mesh.thinInstanceSetBuffer('matrix', type.data, ImpostorBank.FLOATS_PER_MATRIX, false);
    }

    _append(owner) {
        const type = this.types.get(owner._impKey), floats = owner._impCount * ImpostorBank.FLOATS_PER_MATRIX;
        const src = owner._impData, dst = type.data, base = type.total * ImpostorBank.FLOATS_PER_MATRIX;
        for (let k = 0; k < floats; k++) dst[base + k] = src[k];
        type.total += owner._impCount;
    }

    _upload(type) {
        const mesh = type.mesh;
        if (type.total > 0) mesh.thinInstancePartialBufferUpdate('matrix', type.data.subarray(0, type.total * ImpostorBank.FLOATS_PER_MATRIX), 0);
        mesh.thinInstanceCount = type.total;
        mesh.isVisible = type.total > 0;
        return type.total;
    }

    // ---- foto, material e malha de um tipo ---------------------------------------------------------------------------------------

    _bounds(positions) {
        let minY = Infinity, maxY = -Infinity, halfWidth = 0;
        for (let i = 0; i < positions.length; i += 3) {
            const x = positions[i], y = positions[i + 1], z = positions[i + 2];
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            halfWidth = Math.max(halfWidth, Math.abs(x), Math.abs(z));
        }
        return { minY, maxY, halfWidth: Math.max(halfWidth, 0.05) };
    }

    // A foto de lado: o modelo numa malha temporária (camada só da foto), a câmera ortográfica enquadrando a caixa dele, a textura
    // renderizada UMA vez quando o material está pronto (RENDER_ONCE) e tudo o que era temporário descartado em seguida.
    _captureTexture(typeKey, vertexData, box) {
        const scene = this.scene, size = this.size;
        const texture = new BABYLON.RenderTargetTexture(`lodImpostorTex_${typeKey}`, { width: size, height: size }, scene, true);
        texture.clearColor = new BABYLON.Color4(0, 0, 0, 0);
        texture.hasAlpha = true;
        texture.refreshRate = BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
        texture.wrapU = texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

        const model = new BABYLON.Mesh(`lodImpostorCapture_${typeKey}`, scene);
        const data = new BABYLON.VertexData();
        data.positions = vertexData.positions;
        data.indices = vertexData.indices;
        if (vertexData.colors) data.colors = vertexData.colors;
        data.applyToMesh(model, false);
        model.layerMask = ImpostorBank.CAPTURE_LAYER;
        model.isPickable = false;
        model.alwaysSelectAsActiveMesh = true;
        model.material = this._captureMaterial();
        model.useVertexColors = !!vertexData.colors;
        model.hasVertexAlpha = false;

        const camera = new BABYLON.FreeCamera(`lodImpostorCam_${typeKey}`, new BABYLON.Vector3(0, 0, -500), scene);
        camera.setTarget(new BABYLON.Vector3(0, 0, 0));
        camera.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
        camera.orthoLeft = -box.halfWidth;
        camera.orthoRight = box.halfWidth;
        camera.orthoBottom = box.minY;
        camera.orthoTop = box.maxY;
        camera.minZ = 1;
        camera.maxZ = 1000;
        camera.layerMask = ImpostorBank.CAPTURE_LAYER;
        if (scene.activeCamera === camera) scene.activeCamera = null;      // (só se a cena ainda não tinha câmera: a da foto não é a do jogo)

        texture.activeCamera = camera;
        texture.renderList = [model];
        const release = () => {
            const i = scene.customRenderTargets.indexOf(texture);
            if (i >= 0) scene.customRenderTargets.splice(i, 1);
            model.dispose();
            camera.dispose();
        };
        model.material.forceCompilation(model, () => {
            scene.customRenderTargets.push(texture);
            texture.onAfterRenderObservable.addOnce(() => scene.onAfterRenderObservable.addOnce(release));
        });
        return texture;
    }

    // Só a cor do vértice (sem luz, névoa nem o tom da tela: o tom entra uma vez só, no desenho do impostor).
    _captureMaterial() {
        if (this._capMat) return this._capMat;
        const material = new BABYLON.StandardMaterial('lodImpostorCaptureMat', this.scene);
        material.disableLighting = true;
        material.diffuseColor = BABYLON.Color3.Black();
        material.emissiveColor = BABYLON.Color3.White();      // (cor final = emissiva × cor do vértice: a cor pura do modelo)
        material.specularColor = BABYLON.Color3.Black();
        material.backFaceCulling = false;
        material.fogEnabled = false;
        const processing = new BABYLON.ImageProcessingConfiguration();
        processing.isEnabled = false;
        material.imageProcessingConfiguration = processing;
        return (this._capMat = material);
    }

    _material(typeKey, texture) {
        const material = new BABYLON.StandardMaterial(`lodImpostorMat_${typeKey}`, this.scene);
        material.diffuseTexture = texture;
        // (no Babylon 6 o corte é feito DEPOIS da conta do alfa — ALPHATEST_AFTERALLALPHACOMPUTATIONS —, e o alfa só lê a textura com
        // useAlphaFromDiffuseTexture; o modo ALPHATEST explícito impede a mistura)
        material.useAlphaFromDiffuseTexture = true;
        material.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
        material.alphaCutOff = this.alphaCutOff;
        material.specularColor = BABYLON.Color3.Black();
        material.backFaceCulling = false;
        return Smooth.coverage(material);
    }

    // Dois quads verticais cruzados (0° e 90°), da largura e da altura da caixa do modelo, com a normal para cima: a luz do sol e do
    // céu é a de um topo de copa, igual dos dois lados e de qualquer ângulo (sem faces pretas de costas para o sol).
    _crossedQuads(typeKey, box, material) {
        const w = box.halfWidth, y0 = box.minY, y1 = box.maxY;
        const positions = [-w, y0, 0, w, y0, 0, w, y1, 0, -w, y1, 0, 0, y0, -w, 0, y0, w, 0, y1, w, 0, y1, -w];
        const normals = [];
        for (let i = 0; i < 8; i++) normals.push(0, 1, 0);
        const uvs = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
        const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
        const mesh = new BABYLON.Mesh(`lodImpostor_${typeKey}`, this.scene);
        const data = new BABYLON.VertexData();
        data.positions = positions; data.normals = normals; data.uvs = uvs; data.indices = indices;
        data.applyToMesh(mesh, false);
        mesh.material = material;
        mesh.isPickable = false;
        mesh.receiveShadows = false;
        mesh.alwaysSelectAsActiveMesh = true;      // (um desenho por tipo no mundo todo: a caixa cobriria o mapa — sem teste de frustum)
        mesh.doNotSyncBoundingInfo = true;
        mesh._phCat = 2;                           // (planta: o teste de desempenho a esconde junto — render/TestHide.js)
        mesh.isVisible = false;
        mesh.freezeWorldMatrix();
        return mesh;
    }
}
