// ============================================================================
// ImpostorBank — o LOD4: IMPOSTORES ESTÁTICOS por TIPO de asset (uma espécie de planta, por exemplo), todos num DESENHO SÓ:
//   • UMA foto por tipo (RenderTargetTexture de `size` px, tirada UMA vez, de lado, em projeção ortográfica, com a cor pura do modelo —
//     sem luz, sem névoa, sem o tom da tela: a luz e a névoa do jogo entram depois, no material do impostor), copiada para a sua casa
//     num ATLAS (GRID × GRID casas; a foto temporária é descartada). A foto tem uma margem transparente (MARGIN) em volta: nos mipmaps
//     de longe a casa vizinha não vaza para a borda do quad, e a cor média da planta por baixo do vazio (sem contorno preto nos
//     mipmaps). Com `look` (o plugin de folhagem de quem usa: Trees3D), a foto sai com os tufos, os vãos escuros e a borda recortada;
//   • o TOM de cada planta (mais clara, mais seca) sai do lugar dela, como na árvore de perto (Trees3D, trTone);
//   • UM material para todos (StandardMaterial, corte por ALFA — alphaCutOff, sem mistura: sem ordenar nem pintar duas vezes o mesmo
//     pixel —, sem projetar nem receber sombra, normais para cima: o impostor acende e escurece com o sol e o céu, no ciclo dia-noite);
//   • UMA malha de 2 quads cruzados (4 triângulos, unitária) com THIN INSTANCES — todas as plantas de todos os tipos no LOD4, no mundo
//     inteiro. Cada instância leva a matriz da planta já com a caixa do tipo (largura, altura e base) e a casa do atlas (`impSlot`).
//     (Antes: uma malha, um material e uma textura por tipo — ~17 desenhos por quadro em qualquer lugar do mapa.)
//   O lote (uma faixa fixa por tipo no buffer; set/remove/flush pelos donos — as entradas do LOD) é o do lod/ThinTypeBank.js.
//
//   const bank = new ImpostorBank(scene, { size, alphaCutOff, flushMs });
//   bank.define(tipo, vertexData)            a foto e a casa do tipo (vertexData: positions, colors, indices — o modelo na origem)
//   bank.set(dono, tipo, matrizes, n) · bank.remove(dono) · bank.flush(agoraMs) · bank.dispose()
// ============================================================================
class ImpostorBank extends ThinTypeBank {
    static CAPTURE_LAYER = 0x10000000;      // (a câmera do jogo não vê esta camada: o modelo da foto nunca aparece na tela)
    static GRID = 8;                        // casas por lado do atlas (até 64 tipos)
    static MARGIN = 0.06;                   // margem transparente da foto, em fração da caixa (de cada lado)

    constructor(scene, { size = 128, alphaCutOff = 0.5, flushMs = 200, look = null } = {}) {
        super(scene, { flushMs, attr: { kind: 'impSlot', size: 1 } });
        this.size = size;
        this.alphaCutOff = alphaCutOff;
        this.look = look;                    // (material) => liga o plugin de folhagem na foto
    }

    define(typeKey, vertexData) {
        if (this.types.has(typeKey) || this.order.length >= ImpostorBank.GRID * ImpostorBank.GRID) return;
        if (!this.mesh) this._shared();
        const b = this._bounds(vertexData.positions), slot = this.order.length;
        // (o quad unitário: largura 2, altura 1, base em 0 — a caixa do tipo: meia largura, altura e base)
        const type = this._addType(typeKey, { sx: b.halfWidth, sy: b.maxY - b.minY, sz: b.halfWidth, tx: 0, ty: b.minY, tz: 0 }, [slot]);
        type.slot = slot; type.material = this.material; type.texture = this.atlas;
        this._capture(typeKey, vertexData, b, slot);
    }

    dispose() {
        if (this.mesh) { this.material.dispose(); this.atlas.dispose(); }
        super.dispose();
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
        if (vertexData.uvs) data.uvs = vertexData.uvs;                        // (the cut-out branches: src/art/Foliage.js)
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
                this._bleed(px);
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

    // O vazio da foto (alfa 0) leva a cor média da planta: os mipmaps misturam cor de folha na borda, e não preto.
    _bleed(px) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 127) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }
        if (!n) return;
        for (let i = 0; i < px.length; i += 4) if (px[i + 3] === 0) { px[i] = r / n; px[i + 1] = g / n; px[i + 2] = b / n; }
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
        if (this.look) this.look(material);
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
                if (shaderType !== 'vertex') return {
                    CUSTOM_FRAGMENT_DEFINITIONS: `
                        #ifdef IMPATLAS
                        varying vec2 impTone;
                        #endif`,
                    CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
                        #ifdef IMPATLAS
                        baseColor.rgb *= mix(0.74, 1.02, impTone.x) * vec3(1.0 + (impTone.y - 0.5) * 0.2, 1.0, 1.0 - (impTone.y - 0.5) * 0.26);
                        #endif`,
                };
                return {
                    CUSTOM_VERTEX_DEFINITIONS: `
                        #ifdef IMPATLAS
                        attribute float impSlot;
                        varying vec2 impTone;
                        #endif`,
                    CUSTOM_VERTEX_UPDATE_WORLDPOS: `
                        #ifdef IMPATLAS
                        impTone = fract(sin(vec2(dot(finalWorld[3].xz, vec2(12.9898, 78.233)), dot(finalWorld[3].xz, vec2(39.346, 11.135)))) * 43758.5453);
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
