// ============================================================================
// ImpostorBank — o LOD4: IMPOSTORES ESTÁTICOS por TIPO de asset (uma espécie de planta, por exemplo), todos num DESENHO SÓ:
//   • UMA foto por tipo (RenderTargetTexture de `size` px, tirada UMA vez, de lado, em projeção ortográfica, com a cor pura do modelo —
//     sem luz, sem névoa, sem o tom da tela: a luz e a névoa do jogo entram depois, no material do impostor), copiada para a sua casa
//     num ATLAS (GRID × GRID casas; a foto temporária é descartada). A foto tem uma margem transparente (MARGIN) em volta: nos mipmaps
//     de longe a casa vizinha não vaza para a borda do quad;
//   • UM material para todos (StandardMaterial, corte por ALFA — alphaCutOff, sem mistura: sem ordenar nem pintar duas vezes o mesmo
//     pixel —, sem projetar nem receber sombra, normais para cima: o impostor acende e escurece com o sol e o céu, no ciclo dia-noite);
//   • UMA malha de 2 quads cruzados (4 triângulos, unitária) com THIN INSTANCES — todas as plantas de todos os tipos no LOD4, no mundo
//     inteiro. Cada instância leva a matriz da planta já com a caixa do tipo (largura, altura e base) e a casa do atlas (`impSlot`).
//     (Antes: uma malha, um material e uma textura por tipo — ~17 desenhos por quadro em qualquer lugar do mapa.)
//   Cada tipo tem uma faixa fixa no buffer, com folga: um flush remonta e envia só as faixas dos tipos que mudaram.
//
// Quem tem instâncias no LOD4 (um "dono": a entrada do LOD de uma célula) avisa com set(dono, tipo, matrizes, quantas); o lote é
// remontado no máximo a cada `flushMs` (flush, todo quadro) e só se algo mudou.
//
//   const bank = new ImpostorBank(scene, { size, alphaCutOff, flushMs });
//   bank.define(tipo, vertexData)            a foto e a casa do tipo (vertexData: positions, colors, indices — o modelo na origem)
//   bank.set(dono, tipo, matrizes, n) · bank.remove(dono) · bank.flush(agoraMs) · bank.dispose()
// ============================================================================
class ImpostorBank {
    static CAPTURE_LAYER = 0x10000000;      // (a câmera do jogo não vê esta camada: o modelo da foto nunca aparece na tela)
    static FLOATS_PER_MATRIX = 16;
    static GRID = 8;                        // casas por lado do atlas (até 64 tipos)
    static MARGIN = 0.06;                   // margem transparente da foto, em fração da caixa (de cada lado)

    constructor(scene, { size = 128, alphaCutOff = 0.5, flushMs = 200 } = {}) {
        this.scene = scene;
        this.size = size;
        this.alphaCutOff = alphaCutOff;
        this.flushMs = flushMs;
        this.types = new Map();             // tipo → { slot, box, total, start, dirty, mesh, material, texture } (mesh/material/texture: os de todos)
        this.order = [];                    // os tipos na ordem das faixas do buffer
        this.owners = [];                   // donos com instâncias (owner._impSlot = índice aqui)
        this.dirty = false;
        this.lastFlush = 0;
        this.data = null; this.slots = null; this.capacity = 0;
        this.stats = { types: 0, instances: 0, flushes: 0 };
    }

    has(typeKey) { return this.types.has(typeKey); }

    define(typeKey, vertexData) {
        if (this.types.has(typeKey) || this.order.length >= ImpostorBank.GRID * ImpostorBank.GRID) return;
        if (!this.mesh) this._shared();
        const box = this._bounds(vertexData.positions), slot = this.order.length;
        const type = { slot, box, total: 0, start: 0, cap: 0, fill: 0, dirty: false, mesh: this.mesh, material: this.material, texture: this.atlas };
        this.types.set(typeKey, type);
        this.order.push(type);
        this._capture(typeKey, vertexData, box, slot);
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

    // Remonta o lote (todo quadro; só trabalha se algo mudou e já passou flushMs desde a última vez). Cada tipo tem a sua faixa fixa no
    // buffer, com folga (cap ≥ 1,25 × o que usa; o resto da faixa fica com matrizes zeradas — quads de tamanho zero): só os tipos que
    // mudaram são remontados e enviados. Um tipo que passa da faixa refaz a divisão toda (raro: a folga cresce junto).
    flush(nowMs) {
        if (!this.dirty || nowMs - this.lastFlush < this.flushMs) return false;
        this.dirty = false;
        this.lastFlush = nowMs;
        const O = this.order;
        const count = () => {
            for (const t of O) if (t.dirty) t.total = 0;
            for (const o of this.owners) { const t = this.types.get(o._impKey); if (t.dirty) t.total += o._impCount; }
        };
        count();
        if (O.some((t) => t.dirty && t.total > t.cap)) { for (const t of O) t.dirty = true; count(); this._layout(); }
        for (const t of O) if (t.dirty) t.fill = t.start;
        for (const o of this.owners) { const t = this.types.get(o._impKey); if (t.dirty) this._append(t, o); }
        const F = ImpostorBank.FLOATS_PER_MATRIX, m = this.mesh;
        let instances = 0;
        for (const t of O) {
            instances += t.total;
            if (!t.dirty || !t.cap) continue;
            t.dirty = false;
            const a = t.start * F, b = (t.start + t.cap) * F;
            this.data.fill(0, (t.start + t.total) * F, b);
            m.thinInstancePartialBufferUpdate('matrix', this.data.subarray(a, b), a);
        }
        m.isVisible = instances > 0;
        this.stats.instances = instances;
        this.stats.flushes++;
        return true;
    }

    dispose() {
        if (this.mesh) { this.mesh.dispose(); this.material.dispose(); this.atlas.dispose(); this.mesh = null; }
        this.types.clear(); this.order.length = 0;
        for (const owner of this.owners) owner._impSlot = undefined;
        this.owners.length = 0;
    }

    // ---- lote ------------------------------------------------------------------------------------------------------------------

    // A divisão do buffer em faixas (uma por tipo, na ordem das casas), com folga; o buffer cresce se precisar.
    _layout() {
        let at = 0;
        for (const t of this.order) { t.start = at; t.cap = t.total ? Math.max(32, Math.ceil(t.total * 1.25)) : 0; at += t.cap; }
        const F = ImpostorBank.FLOATS_PER_MATRIX;
        if (at * F > this.capacity) {
            this.data = new Float32Array(Math.ceil(at * 1.25) * F); this.slots = new Float32Array(this.data.length / F); this.capacity = this.data.length;
            this.mesh.thinInstanceSetBuffer('matrix', this.data, F, false);
            this.mesh.thinInstanceSetBuffer('impSlot', this.slots, 1, false);
        }
        for (const t of this.order) this.slots.fill(t.slot, t.start, t.start + t.cap);
        this.mesh.thinInstancePartialBufferUpdate('impSlot', this.slots.subarray(0, at), 0);
        this.mesh.thinInstanceCount = at;
    }

    // As matrizes do dono com a caixa do tipo na frente (o quad unitário vira o do tipo: largura w, altura h, base y0):
    // L × M, com L = escala (w, h, w) e a base em y — a linha 0 e a 2 de M vezes w, a 1 vezes h, a translação + y0 × a linha 1.
    _append(type, owner) {
        const src = owner._impData, dst = this.data, F = ImpostorBank.FLOATS_PER_MATRIX, b = type.box;
        const w = b.halfWidth, h = b.maxY - b.minY, y0 = b.minY;
        let o = type.fill * F;
        for (let i = 0; i < owner._impCount; i++, o += F) {
            const s = i * F;
            for (let k = 0; k < 4; k++) {
                dst[o + k] = src[s + k] * w; dst[o + 4 + k] = src[s + 4 + k] * h; dst[o + 8 + k] = src[s + 8 + k] * w;
                dst[o + 12 + k] = src[s + 12 + k] + y0 * src[s + 4 + k];
            }
        }
        type.fill += owner._impCount;
    }

    // ---- atlas, material e malha (de todos os tipos) -------------------------------------------------------------------------------

    // A caixa do modelo com a margem (a mesma na foto e no quad: a planta fica do tamanho certo).
    _bounds(positions) {
        let minY = Infinity, maxY = -Infinity, halfWidth = 0;
        for (let i = 0; i < positions.length; i += 3) {
            const x = positions[i], y = positions[i + 1], z = positions[i + 2];
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            halfWidth = Math.max(halfWidth, Math.abs(x), Math.abs(z));
        }
        const m = ImpostorBank.MARGIN, w = Math.max(halfWidth, 0.05), h = maxY - minY;
        return { minY: minY - h * m, maxY: maxY + h * m, halfWidth: w * (1 + 2 * m) };
    }

    _shared() {
        const scene = this.scene, S = this.size * ImpostorBank.GRID;
        this.atlas = new BABYLON.RawTexture(new Uint8Array(S * S * 4), S, S, BABYLON.Constants.TEXTUREFORMAT_RGBA, scene, true, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
        this.atlas.name = 'lodImpostorAtlas';
        this.atlas.hasAlpha = true;
        this.atlas.wrapU = this.atlas.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        this.material = this._material(this.atlas);
        this.mesh = this._crossedQuads(this.material);
    }

    // A foto de lado: o modelo numa malha temporária (camada só da foto), a câmera ortográfica enquadrando a caixa dele, a textura
    // renderizada UMA vez quando o material está pronto (RENDER_ONCE); os pixels vão para a casa do tipo no atlas e tudo o que era
    // temporário é descartado em seguida.
    _capture(typeKey, vertexData, box, slot) {
        const scene = this.scene, size = this.size;
        const texture = new BABYLON.RenderTargetTexture(`lodImpostorTex_${typeKey}`, { width: size, height: size }, scene, false);
        texture.clearColor = new BABYLON.Color4(0, 0, 0, 0);
        texture.refreshRate = BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;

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
            texture.readPixels().then((px) => {
                const G = ImpostorBank.GRID, x = (slot % G) * size, y = Math.floor(slot / G) * size;
                if (this.atlas) scene.getEngine().updateTextureData(this.atlas.getInternalTexture(), new Uint8Array(px.buffer, px.byteOffset, px.byteLength), x, y, size, size, 0, 0, true);
                texture.dispose();
            }, () => texture.dispose());
        };
        model.material.forceCompilation(model, () => {
            scene.customRenderTargets.push(texture);
            texture.onAfterRenderObservable.addOnce(() => scene.onAfterRenderObservable.addOnce(release));
        });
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

    // O material de todos: a textura é o atlas; a casa de cada instância (impSlot) leva a UV do quad para a foto do tipo dela.
    _material(texture) {
        const material = new BABYLON.StandardMaterial('lodImpostorMat', this.scene);
        material.diffuseTexture = texture;
        // (no Babylon 6 o corte é feito DEPOIS da conta do alfa — ALPHATEST_AFTERALLALPHACOMPUTATIONS —, e o alfa só lê a textura com
        // useAlphaFromDiffuseTexture; o modo ALPHATEST explícito impede a mistura)
        material.useAlphaFromDiffuseTexture = true;
        material.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
        material.alphaCutOff = this.alphaCutOff;
        material.specularColor = BABYLON.Color3.Black();
        material.backFaceCulling = false;
        new (ImpostorBank._atlasPlugin())(material);
        return Smooth.coverage(material);
    }

    static _atlasPlugin() {
        if (ImpostorBank._Plugin) return ImpostorBank._Plugin;
        const G = ImpostorBank.GRID.toFixed(1);
        return (ImpostorBank._Plugin = class ImpostorAtlasPlugin extends BABYLON.MaterialPluginBase {
            constructor(m) { super(m, 'ImpostorAtlas', 130, { IMPATLAS: false }); this._enable(true); }
            getClassName() { return 'ImpostorAtlasPlugin'; }
            prepareDefines(d) { d.IMPATLAS = true; }
            getAttributes(attributes) { attributes.push('impSlot'); }
            getCustomCode(shaderType) {
                if (shaderType !== 'vertex') return null;
                return {
                    CUSTOM_VERTEX_DEFINITIONS: `
                        #ifdef IMPATLAS
                        attribute float impSlot;
                        #endif`,
                    CUSTOM_VERTEX_MAIN_END: `
                        #if defined(IMPATLAS) && defined(DIFFUSE)
                        {
                            float impS = floor(impSlot + 0.5);
                            vec2 impO = vec2(mod(impS, ${G}), floor(impS / ${G}));
                            #if DIFFUSEDIRECTUV == 0
                            vDiffuseUV = (vDiffuseUV + impO) / ${G};
                            #else
                            vMainUV1 = (vMainUV1 + impO) / ${G};      // (a UV direta, sem matriz: só a textura do atlas a usa)
                            #endif
                        }
                        #endif`,
                };
            }
        });
    }

    // Dois quads verticais cruzados (0° e 90°), unitários (largura 2, altura 1, a base em 0: a caixa de cada tipo vem na matriz da
    // instância), com a normal para cima: a luz do sol e do céu é a de um topo de copa, igual dos dois lados e de qualquer ângulo (sem
    // faces pretas de costas para o sol).
    _crossedQuads(material) {
        const positions = [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0, 0, 0, -1, 0, 0, 1, 0, 1, 1, 0, 1, -1];
        const normals = [];
        for (let i = 0; i < 8; i++) normals.push(0, 1, 0);
        const uvs = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
        const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
        const mesh = new BABYLON.Mesh('lodImpostor', this.scene);
        const data = new BABYLON.VertexData();
        data.positions = positions; data.normals = normals; data.uvs = uvs; data.indices = indices;
        data.applyToMesh(mesh, false);
        mesh.material = material;
        mesh.isPickable = false;
        mesh.receiveShadows = false;
        mesh.alwaysSelectAsActiveMesh = true;      // (um desenho no mundo todo: a caixa cobriria o mapa — sem teste de frustum)
        mesh.doNotSyncBoundingInfo = true;
        mesh._phCat = 2;                           // (planta: o teste de desempenho a esconde junto — render/TestHide.js)
        mesh.isVisible = false;
        mesh.freezeWorldMatrix();
        return mesh;
    }
}
