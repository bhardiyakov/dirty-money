// ============================================================================
// WaterSystem: a água que se vê perto da câmera e o que ela precisa.
//
//   mesh      UMA malha em anéis (Config.sea3d.mesh): célula de 1 u no meio, dobrando a cada anel até 1 km. Entre um anel e o próximo a
//             célula grossa é triangulada com os vértices da fina, então não há fresta. Segue a câmera com passo de 4 u: as células que
//             ondulam (até `flat[1]`) ficam paradas no mundo e a onda não escorrega; mais longe a água é lisa e só a normal ondula
//   bed       o FUNDO: a mesma ideia, com a altura vinda do perfil (WaterMath) no vértice. É um StandardMaterial com a cor do terreno,
//             igual à areia seca ao lado. Só aparece na cena submersa — ou na tela, quando não há refração
//   rt        a CENA SUBMERSA (cor + profundidade, Config.sea3d.refraction.scale da tela): o fundo e o que está dentro d'água, nada mais.
//             A cidade não é redesenhada, e nada de fora da água pode vazar para a refração. Longe d'água sai da fila de desenho
//
// A profundidade da água vem da textura de profundidade desse alvo, lida no shader. Nada volta da GPU para a CPU.
// ============================================================================

interface WaterRing {
    cell: number;           // lado da célula (u)
    half: number;           // até onde vai (meia largura, u)
}

const WaterSystem = {
    STEP: 4,                                // passo da malha atrás da câmera: múltiplo de toda célula que ondula
    LEVEL: -0.02,                           // y da água parada: 2 cm abaixo do chão, que na mureta e no píer encosta nela
    SIGHT: 352,                             // u: sem água até aqui a malha não desenha (a de mais longe é a do plano do mundo)
    REACH: 90,                              // u: até onde quem está na água entra na cena submersa
    scene: null as BABYLON.Scene | null,
    mesh: null as BABYLON.Mesh | null,
    mat: null as BABYLON.ShaderMaterial | null,
    bed: null as BABYLON.Mesh | null,
    bedMat: null as BABYLON.StandardMaterial | null,
    bedTex: null as BABYLON.RawTexture | null,
    rt: null as BABYLON.RenderTargetTexture | null,
    rtOn: false,                            // a cena submersa está na fila (tem água por perto)
    rtMs: 0,                                // CPU do último desenho dela (waterDebug)
    half: 0,
    cx: 0,
    cz: 0,
    _scan: 0,
    _any: true,
    _ver: 0,
    _u: null as { rect: BABYLON.Vector4; light: BABYLON.Vector4; surf: BABYLON.Vector4; rt: BABYLON.Vector4; fog: BABYLON.Vector4; sun: BABYLON.Vector3;
        sunC: BABYLON.Color3; sky: BABYLON.Color3; night: BABYLON.Vector4 } | null,

    // Refração ligada? `?refracao=0/1`, o ajuste do menu (Config.perf.waterRefract) ou o aparelho: fora em celular e em placa fraca.
    get refraction(): boolean {
        const m = typeof location !== 'undefined' ? /[?&]refracao=([01])/.exec(location.search) : null;
        if (m) return m[1] === '1';
        return Config.perf.waterRefract !== undefined ? !!Config.perf.waterRefract : Config.sea3d.refraction.on !== false;
    },

    // --------------------------------------------------------------------------------------------------------------- malha
    // Anéis encaixados num quadrado só. Vértice repetido entre anéis é o mesmo vértice.
    rings(R: WaterRing[]): { positions: number[]; indices: number[] } {
        const positions: number[] = [], indices: number[] = [], seen = new Map<number, number>();
        const v = (x: number, z: number): number => {
            const key = (x + 4096) * 8192 + z + 4096;
            let i = seen.get(key);
            if (i === undefined) { i = positions.length / 3; positions.push(x, 0, z); seen.set(key, i); }
            return i;
        };
        R.forEach((r, n) => {
            const inner = n ? R[n - 1].half : 0, fine = n ? R[n - 1].cell : r.cell, c = r.cell;
            for (let x = -r.half; x < r.half; x += c) for (let z = -r.half; z < r.half; z += c) {
                if (x >= -inner && x + c <= inner && z >= -inner && z + c <= inner) continue;
                // o contorno da célula; o lado que encosta no anel de dentro leva os vértices finos
                const inX = x >= -inner && x + c <= inner, inZ = z >= -inner && z + c <= inner;
                const P: number[][] = [], side = (x0: number, z0: number, x1: number, z1: number, split: boolean): void => {
                    const k = split ? c / fine : 1;
                    for (let i = 0; i < k; i++) P.push([x0 + (x1 - x0) * i / k, z0 + (z1 - z0) * i / k]);
                };
                const west = inZ && x === inner, east = inZ && x + c === -inner, south = inX && z === inner, north = inX && z + c === -inner;
                side(x, z, x, z + c, west); side(x, z + c, x + c, z + c, north); side(x + c, z + c, x + c, z, east); side(x + c, z, x, z, south);
                // leque a partir do canto oposto ao lado dividido
                const far = west || south ? [x + c, z + c] : [x, z], o = P.findIndex((p) => p[0] === far[0] && p[1] === far[1]);
                const id = P.map((p) => v(p[0], p[1]));
                for (let i = 1; i < P.length - 1; i++) indices.push(id[o], id[(o + i + 1) % P.length], id[(o + i) % P.length]);
            }
        });
        return { positions, indices };
    },

    _grid(name: string, R: WaterRing[], scene: BABYLON.Scene): BABYLON.Mesh {
        const G = this.rings(R), mesh = new BABYLON.Mesh(name, scene), D = new BABYLON.VertexData();
        D.positions = G.positions; D.indices = G.indices;
        D.normals = G.positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
        D.applyToMesh(mesh);
        mesh.isPickable = false;
        mesh.alwaysSelectAsActiveMesh = true;           // o deslocamento sai da caixa da malha: nunca descartar pelo frustum
        mesh.doNotSyncBoundingInfo = true;
        return mesh;
    },

    // ----------------------------------------------------------------------------------------------------------- montagem
    build(scene: BABYLON.Scene, maskTex: BABYLON.BaseTexture | null): void {
        this.dispose();
        this.scene = scene;
        const rings: WaterRing[] = Config.sea3d.mesh.rings, flat: number[] = Config.sea3d.mesh.flat, M = maskTex ? SeaWaves.mask : null, rtOn = this.refraction;
        this.half = rings[rings.length - 1].half;
        this._bed(scene);
        const key = 'water' + (++this._ver);
        BABYLON.Effect.ShadersStore[key + 'VertexShader'] = WaterShader.vertex(M);
        BABYLON.Effect.ShadersStore[key + 'FragmentShader'] = WaterShader.fragment(M);
        const mat = new BABYLON.ShaderMaterial('waterMat', scene, { vertex: key, fragment: key }, {
            attributes: ['position'], uniforms: WaterShader.UNIFORMS, samplers: WaterShader.SAMPLERS,
            defines: rtOn ? ['#define FOG', '#define WATER_RT'] : ['#define FOG'], needAlphaBlending: !rtOn,
        });
        mat.backFaceCulling = false;
        mat.zOffset = 2; mat.zOffsetUnits = 12;          // a 2–4 cm do chão e do plano d'água: a ordem é da profundidade recuada (WorldBuilder)
        this.mat = mat;
        this._u = { rect: new BABYLON.Vector4(0, 0, flat[0], flat[1]), light: new BABYLON.Vector4(1, 1, 1, 1), surf: new BABYLON.Vector4(0, 0, 1, 0),
            rt: new BABYLON.Vector4(1, 1, 1, 1), fog: new BABYLON.Vector4(0, 0, 0, 0), sun: new BABYLON.Vector3(0, 1, 0), sunC: new BABYLON.Color3(1, 1, 1),
            sky: new BABYLON.Color3(0.5, 0.65, 0.8), night: new BABYLON.Vector4(0, 0, 0, 0) };
        const U = this._u, W = WaterMath;
        if (maskTex) mat.setTexture('seaMaskTex', maskTex);
        if (this.bedTex) mat.setTexture('bedTex', this.bedTex);
        mat.setVector4('bedRect', new BABYLON.Vector4(W.x0, W.z0, 1 / (W.nx * W.cell), 1 / (W.nz * W.cell)));
        mat.setVector4('seaRect', U.rect); mat.setVector4('seaLight', U.light); mat.setVector4('surf', U.surf); mat.setVector4('rtInfo', U.rt);
        mat.setVector4('vFogInfos', U.fog); mat.setColor3('vFogColor', scene.fogColor);
        mat.setVector4('airDir', Atmosphere.sunDir); mat.setVector4('airSun', Atmosphere.sunColor);
        mat.setVector3('sunDir', U.sun); mat.setColor3('sunColor', U.sunC); mat.setColor3('skyColor', U.sky);
        this.applyState();
        if (rtOn) {
            this._target(scene, mat);
            mat.onBindObservable.add(() => { const e = mat.getEffect(); if (e && this.rt) e.setDepthStencilTexture('depthTex', this.rt); });
        }

        const mesh = this._grid('water3d', rings, scene);
        mesh.material = mat;
        if (!rtOn) {                                    // translúcida: depois de quem está dentro dela (grupo 1), antes dos respingos
            mesh.renderingGroupId = 1; mesh.alphaIndex = -1000; mat.forceDepthWrite = true;
            scene.setRenderingAutoClearDepthStencil(1, false);
        }
        this.mesh = mesh;
    },

    // O fundo: a grade de distância numa textura de 16 bits (R = distância, G = água doce) e a malha que se molda a ela.
    _bed(scene: BABYLON.Scene): void {
        const W = WaterMath, S = W.shore, L = W.fresh;
        if (!S || !L) return;
        const D = new Uint16Array(S.length * 2), H = BABYLON.ToHalfFloat;
        for (let k = 0; k < S.length; k++) { D[k * 2] = H(S[k]); D[k * 2 + 1] = L[k] > 0 ? H(L[k]) : 0; }
        const C = BABYLON.Constants, tex = new BABYLON.RawTexture(D, W.nx, W.nz, C.TEXTUREFORMAT_RG, scene, false, false,
            BABYLON.Texture.BILINEAR_SAMPLINGMODE, C.TEXTURETYPE_HALF_FLOAT);
        tex.wrapU = tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        tex.name = 'waterBed';
        this.bedTex = tex;
        const mat = new BABYLON.StandardMaterial('waterBedMat', scene);
        mat.specularColor = BABYLON.Color3.Black();
        this.bedMat = Water.bed(mat, tex);
        const bed = this._grid('waterBed', Config.sea3d.mesh.bed, scene);
        bed.material = this.bedMat;
        bed.receiveShadows = true;
        this.bed = bed;
    },

    _target(scene: BABYLON.Scene, mat: BABYLON.ShaderMaterial): void {
        this._dropTarget();
        const C = BABYLON.Constants, size = this._size(scene), rt = new BABYLON.RenderTargetTexture('waterScene', size, scene, false, true,
            C.TEXTURETYPE_UNSIGNED_BYTE, false, BABYLON.Texture.BILINEAR_SAMPLINGMODE, true, false);
        rt.createDepthStencilTexture(0, false, false, 1, C.TEXTUREFORMAT_DEPTH24);
        rt.clearColor = new BABYLON.Color4(0, 0, 0, 0);
        rt.renderParticles = false; rt.renderSprites = false;
        rt.wrapU = rt.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        rt.renderList = [];
        let t0 = 0;
        // O fundo só entra aqui: na tela a água, opaca, o cobriria inteiro (e ele é o material mais caro dela).
        const bed = this.bed, only = (on: boolean): void => { if (bed) bed.layerMask = on ? 0x0FFFFFFF : 0; };
        only(false);
        rt.onBeforeBindObservable.add(() => only(true));
        rt.onAfterUnbindObservable.add(() => only(false));
        rt.onBeforeRenderObservable.add(() => { t0 = performance.now(); });
        rt.onAfterRenderObservable.add(() => { this.rtMs = performance.now() - t0; });
        mat.setTexture('sceneTex', rt);
        this.rt = rt;
    },

    // (o { ratio } do Babylon arredonda para potência de 2: o alvo sairia quadrado, com a cor e a profundidade borradas de um lado só)
    _size(scene: BABYLON.Scene): { width: number; height: number } {
        const e = scene.getEngine(), k = Config.sea3d.refraction.scale;
        return { width: Math.max(1, Math.round(e.getRenderWidth() * k)), height: Math.max(1, Math.round(e.getRenderHeight() * k)) };
    },

    // ------------------------------------------------------------------------------------------------------------- estado
    // As cores (Config.sea3d.optics), o brilho e as ondas de agora. Mudou no console: chame de novo.
    applyState(): void {
        const m = this.mat;
        if (!m) return;
        const O = Config.sea3d.optics, v3 = (n: string, c: number[]): void => { m.setVector3(n, new BABYLON.Vector3(c[0], c[1], c[2])); };
        v3('absorb', O.absorb); v3('absorbFresh', O.absorbFresh); v3('scatterShallow', O.shallow); v3('scatterDeep', O.deep); v3('scatterFresh', O.fresh);
        v3('sandColor', O.sand);
        m.setVector4('optics', new BABYLON.Vector4(Config.sea3d.refraction.strength, O.deepAt, O.foam, O.ripples));
        m.setFloat('specPower', SeaWaves.state.look.specularPower);
        m.setFloat('sumA', Math.max(1e-4, SeaWaves.sumAmplitude));
        m.setArray4('waves', Array.from(SeaWaves.gpuWaves));
    },

    // Leva as malhas para (x, z) e, de tempos em tempos, refaz a lista de quem está na água.
    follow(x: number, z: number, dt: number, inside: boolean): void {
        if (!this.mesh || !this._u) return;
        const c = this.STEP, cx = Math.round(x / c) * c, cz = Math.round(z / c) * c;
        this.cx = cx; this.cz = cz;
        this.mesh.position.set(cx, this.LEVEL, cz);
        if (this.bed) this.bed.position.set(cx, 0, cz);
        this._u.rect.x = cx; this._u.rect.y = cz;
        const scan = (this._scan -= dt) <= 0;
        if (scan) { this._scan = 0.25; this._any = this.waterNear(x, z, this.SIGHT, 16); }
        const on = !inside && this._any;
        for (const m of [this.mesh, this.bed]) if (m && m.isEnabled() !== on) m.setEnabled(on);
        if (!scan || !this.rt || !this.scene) return;
        const want = this._size(this.scene), has = this.rt.getSize();
        if (want.width !== has.width || want.height !== has.height) { this._target(this.scene, this.mat!); return; }          // (a janela ou a resolução mudou)
        const near = on && this.waterNear(x, z, this.REACH, 6), Q = this.scene.customRenderTargets, at = Q.indexOf(this.rt);
        if (near !== at >= 0) { if (near) Q.push(this.rt); else Q.splice(at, 1); }
        this.rtOn = near;
        if (near) this._submerged(x, z);
    },

    // Há água a até r de (x, z)? (um ponto a cada `step` u)
    waterNear(x: number, z: number, r: number, step: number): boolean {
        for (let i = -r; i <= r; i += step) for (let j = -r; j <= r; j += step) if (WaterMath.shoreDistance(x + i, z + j) > 0) return true;
        return false;
    },

    // Quem entra na cena submersa: o fundo, as pessoas com o pé na água e os barcos por perto.
    _submerged(x: number, z: number): void {
        const L: BABYLON.AbstractMesh[] = [], g = window.game;
        if (this.bed) L.push(this.bed);
        const people = typeof Char3D !== 'undefined' && Char3D.npcs ? [...Char3D.npcs.values()] : [];
        if (g && g.player.char3d) people.push(g.player.char3d);
        for (const C of people) {
            if (!C.wet || !C.shown || Math.hypot(C.root.position.x - x, C.root.position.z - z) > this.REACH) continue;
            for (const m of C.root.getChildMeshes()) L.push(m);
        }
        for (const b of g && g.boats ? g.boats.boats : []) {
            const v = b.visual && b.visual.body;
            if (!v || !v.root || Math.hypot(b.position.x - x, b.position.z - z) > this.REACH) continue;
            for (const m of v.root.getChildMeshes()) L.push(m);
        }
        if (this.rt) this.rt.renderList = L;
    },

    // Uniformes do quadro: relógio, luz (os valores já quantizados do SeaClock), a onda da orla, a câmera e a névoa.
    frame(scene: BABYLON.Scene): void {
        const m = this.mat, U = this._u, K = SeaClock, cam = scene.activeCamera;
        if (!m || !U) return;
        m.setFloat('time', SeaWaves.time);
        U.light.set(K.tint[0], K.tint[1], K.tint[2], K.spec);
        U.sun.set(K.sunDir[0], K.sunDir[1], K.sunDir[2]);
        U.sunC.copyFromFloats(K.sunColor[0], K.sunColor[1], K.sunColor[2]);
        U.sky.copyFromFloats(K.sky[0], K.sky[1], K.sky[2]);
        if (typeof Waves !== 'undefined') { const t = Waves.t / 7.4; U.surf.set(t % 1, Math.floor(t) & 255, Waves.M, 0); }
        if (this.rt) this.rt.activeCamera = cam;          // (sem câmera própria o alvo herdaria a do alvo desenhado antes dele: o da luz da noite é visto de cima)
        if (cam) { const e = scene.getEngine(); U.rt.set(1 / e.getRenderWidth(), 1 / e.getRenderHeight(), cam.minZ, this.rtOn ? cam.maxZ : 0); }
        if (typeof NightLights !== 'undefined' && NightLights.P) {
            m.setVector4('nightP', NightLights.off ? U.night : NightLights.P); m.setVector4('nightW', NightLights.W);
            m.setTexture('nightTex', NightLights.tex || NightLights._emptyTex());
        }
        const fog = scene.fogEnabled && scene.fogMode !== BABYLON.Scene.FOGMODE_NONE;
        U.fog.set(fog ? scene.fogMode : 0, scene.fogStart, scene.fogEnd, scene.fogDensity);
    },

    _dropTarget(): void {
        if (!this.rt) return;
        const Q = this.scene ? this.scene.customRenderTargets : [], i = Q.indexOf(this.rt);
        if (i >= 0) Q.splice(i, 1);
        this.rt.dispose();
        this.rt = null; this.rtOn = false;
    },

    get visible(): boolean { return !!this.mesh && this.mesh.isEnabled(); },

    dispose(): void {
        this._dropTarget();
        for (const o of [this.mesh, this.bed]) if (o) o.dispose(false, false);
        if (this.mat) this.mat.dispose(true, false);
        if (this.bedMat) this.bedMat.dispose(true, false);
        if (this.bedTex) this.bedTex.dispose();
        this.mesh = null; this.bed = null; this.mat = null; this.bedMat = null; this.bedTex = null; this._u = null;
    },
};
