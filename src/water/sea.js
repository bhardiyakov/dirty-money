// GERADO de src/water/sea.ts (sha1 98482fb94f9f0c9c59a02023d4c2c0a9f5d65975) por `npm run build:water`. Não edite: mude o .ts e recompile.
// ============================================================================
// Sea: liga o mar 3D ao jogo.
//
//   Sea.on            Config.sea3d.on (padrão: ligado); `?mar=0` na URL desliga (volta o mar antigo, com o espelho), `?mar=1` liga
//   Sea.textures      (Water.init) a máscara de mar aberto e o relógio SeaClock: o plano antigo compila com eles
//   Sea.planeGlsl     (WaterPlugin) o GLSL 'baked' para o plano antigo
//   Sea.init          (Game, com a câmera pronta) a malha perto da câmera
//   Sea.attachPhysics (Game._initPhysics) o chão da física ganha o bit FLOOR; a cada passo da física (onBeforePhysicsObservable) o
//                     empuxo e o relógio do mar andam juntos — o MESMO `time` vai para o shader
//   Sea.update        (a cada quadro) a malha segue a câmera e liga só com mar aberto no quadrado dela; logo antes de desenhar
//                     (onBeforeRenderObservable, depois do passo da física do quadro) o relógio, a luz e o lugar da malha vão para o
//                     shader e para o SeaClock — a água desenhada é a do mesmo instante dos corpos
//   Sea.setDaylight   (DayNight.apply) a luz da hora: tint (a mesma dos sprites), sol (direção, força, cor)
//   Sea.setState      troca os parâmetros na hora (o formato do laboratório; o mar distante só muda ao recarregar)
//   Sea.floatBoat     registra um barco no empuxo (massa real, volume = caixa do corpo × Config.sea3d.hullBlock)
//   Sea.crates        caixas de teste (`?caixas=1` na URL, ou Sea.crates() no console): as do laboratório
// ============================================================================
const Sea = {
    get on() {
        const m = typeof location !== 'undefined' && location.search ? location.search.match(/[?&]mar=([^&]*)/) : null;
        if (m)
            return m[1] !== '0';
        return !(typeof Config !== 'undefined' && Config.sea3d && Config.sea3d.on === false);
    },
    scene: null,
    game: null,
    maskTex: null,
    active: false, // a malha está desenhando (tem mar aberto no quadrado dela)
    tint: [1, 1, 1],
    sunDir: [0, 1, 0],
    sunStrength: 1,
    sunColor: [1, 1, 1],
    crateList: [],
    _observer: null,
    _drawObserver: null,
    _cx: NaN,
    _cz: NaN,
    // Texturas que o plano antigo usa (chamado pelo Water.init, com o mapa pronto). A luz começa com o sol do laboratório.
    textures(scene) {
        if (!this.on || this.scene)
            return;
        this.scene = scene;
        const M = SeaWaves.ensureMask();
        if (M) {
            const t = new BABYLON.RawTexture(M.data, M.nx, M.nz, BABYLON.Constants.TEXTUREFORMAT_LUMINANCE, scene, false, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
            t.wrapU = t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
            t.name = 'seaMask';
            this.maskTex = t;
        }
        SeaClock.create(scene);
        this.sunDir = SeaWaves.sunDir.slice();
        this._writeClock();
    },
    planeGlsl() { return SeaShading.baked(this.maskTex ? SeaWaves.mask : null); },
    // A malha perto da câmera (com a câmera pronta).
    init(game) {
        if (!this.on)
            return;
        this.game = game;
        this.textures(game.scene);
        SeaSurface.build(game.scene, this.maskTex);
        this._cx = NaN;
        if (!this._drawObserver)
            this._drawObserver = game.scene.onBeforeRenderObservable.add(() => this._frame());
        this.update(0);
    },
    // Física pronta: o chão (o plano d'água, y = 0) vira o bit FLOOR — quem boia o ignora — e o empuxo entra no passo da física.
    attachPhysics(game, ground) {
        if (!this.on)
            return;
        this.game = game;
        if (ground && ground.shape)
            ground.shape.filterMembershipMask = Buoyancy.FLOOR;
        const scene = game.scene, plugin = game.physics && game.physics.plugin;
        if (this._observer)
            scene.onBeforePhysicsObservable.remove(this._observer);
        this._observer = scene.onBeforePhysicsObservable.add(() => {
            Buoyancy.step();
            SeaWaves.advance(plugin ? plugin.getTimeStep() : 1 / 60);
        });
        if (typeof location !== 'undefined' && /[?&]caixas=1/.test(location.search))
            this.crates();
    },
    // A cada quadro: a malha segue o centro da tela, liga só com mar aberto no quadrado dela (e fora dos interiores). Sem a física
    // (o Havok não carregou) o relógio anda aqui.
    update(dt) {
        const g = this.game;
        if (!g || !SeaSurface.mesh)
            return;
        if (!this._observer)
            SeaWaves.advance(dt);
        const f = g.camera.focus;
        SeaSurface.follow(f.x, f.z);
        const inside = typeof Interiors !== 'undefined' && !!Interiors && !!Interiors.active;
        if (SeaSurface.cx !== this._cx || SeaSurface.cz !== this._cz || this._inside !== inside) {
            this._cx = SeaSurface.cx;
            this._cz = SeaSurface.cz;
            this._inside = inside;
            const h = SeaSurface.half;
            this.active = !inside && SeaWaves.openIn(this._cx - h, this._cz - h, this._cx + h, this._cz + h);
            SeaSurface.setVisible(this.active);
        }
    },
    _inside: false,
    // Logo antes de desenhar: o relógio e a luz para o shader da malha e para o plano antigo.
    _frame() {
        if (!this.game)
            return;
        this._writeClock();
        SeaSurface.frame(this.game.scene);
    },
    _writeClock() {
        SeaClock.write(this.tint, this.sunStrength, this.sunDir, this.sunColor, this.active, SeaSurface.cx, SeaSurface.cz, SeaSurface.half);
    },
    // Luz da hora (DayNight.apply): tint = a cor da luz (1, 1, 1 ao meio-dia = as cores do laboratório), sol = direção PARA ele,
    // força do brilho (0 à noite) e cor.
    setDaylight(tint, sunTo, strength, sunColor) {
        for (let i = 0; i < 3; i++) {
            this.tint[i] = tint[i];
            this.sunDir[i] = sunTo[i];
            this.sunColor[i] = sunColor[i];
        }
        this.sunStrength = strength;
    },
    // Troca o estado na hora (o JSON do laboratório). Devolve os avisos da validação (vazio = tudo certo).
    setState(s) {
        const size0 = SeaWaves.state.mesh.size, sub0 = SeaWaves.state.mesh.subdivisions;
        SeaWaves.setState(s);
        if (SeaSurface.mesh && this.scene && (s.mesh.size !== size0 || s.mesh.subdivisions !== sub0)) {
            SeaSurface.build(this.scene, this.maskTex);
            this._cx = NaN;
        }
        SeaSurface.applyState();
        Buoyancy.retune();
        return SeaWaves.warnings;
    },
    // Há água sob (x, z)? (mar, Lagoa, rio, sob a ponte: o que não é terra)
    isWater(x, z) {
        return typeof WorldMap === 'undefined' || !WorldMap.isLand(x, z);
    },
    // ----------------------------------------------------------------------------------------------------------- barcos
    // A caixa física do barco (a do Vehicle) e o volume deslocado: a caixa × o coeficiente de bloco do casco (o casco não é um tijolo).
    boatBox(spec) {
        const width = spec.wid - 0.1, height = spec.bodyH || 0.8, depth = spec.len - 0.3;
        const block = Config.sea3d && Config.sea3d.hullBlock ? Config.sea3d.hullBlock : 0.5;
        return { width, height, depth, volume: width * height * depth * block };
    },
    // Altura do centro do corpo boiando parado (água lisa): meia altura − calado.
    boatRestY(spec) {
        const B = this.boatBox(spec);
        return B.height / 2 - Buoyancy.draft(spec.mass, B.volume, B.height);
    },
    restY(f) { return f.height / 2 - Buoyancy.draft(f.mass, f.volume, f.height); },
    floatBoat(v) {
        if (!this.on || !v.aggregate)
            return null;
        const B = this.boatBox(v.spec);
        return Buoyancy.register(v.aggregate, B, { mass: v.spec.mass, volume: B.volume, dragMode: 'vertical', isWater: (p) => this.isWater(p.x, p.z) });
    },
    // ----------------------------------------------------------------------------------------------------------- caixas
    // As caixas do laboratório (crateCount × crateSize, altura = 0,5 × tamanho, crateMass) em volta de (x, z) — ou do centro da tela; se
    // ali não for mar aberto, no mar aberto mais perto. Devolve onde caíram.
    crates(x, z) {
        const g = this.game;
        if (!g || !g.physics || !g.physics.plugin)
            return null;
        const scene = g.scene, P = SeaWaves.state.physics, s = P.crateSize, h = 0.5 * s;
        let cx = x !== undefined ? x : g.camera.focus.x, cz = z !== undefined ? z : g.camera.focus.z;
        if (SeaWaves.maskAt(cx, cz) < 0.95) {
            const found = this._openNear(cx, cz);
            if (!found) {
                console.warn('[MAR] caixas: nenhum mar aberto por perto');
                return null;
            }
            cx = found.x;
            cz = found.z;
        }
        for (const c of this.crateList)
            this._dropCrate(c);
        this.crateList.length = 0;
        let mat = scene.getMaterialByName('seaCrateMat');
        if (!mat) {
            mat = new BABYLON.StandardMaterial('seaCrateMat', scene);
            mat.diffuseColor = new BABYLON.Color3(0.62, 0.45, 0.26);
            mat.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05);
        }
        const n = Math.max(0, Math.round(P.crateCount)), sg = g.gameEngine && g.gameEngine.shadowGenerator;
        for (let i = 0; i < n; i++) {
            const a = i / Math.max(1, n) * Math.PI * 2, r = 2.5 + s * 1.6 * (i % 2 ? 1.6 : 1);
            const mesh = BABYLON.MeshBuilder.CreateBox('seaCrate' + i, { width: s, height: h, depth: s }, scene);
            mesh.position.set(cx + Math.cos(a) * r, 0.6 + (i % 3) * 0.35, cz + Math.sin(a) * r);
            mesh.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(a * 1.7, (i % 3) * 0.2, (i % 2) * 0.25);
            mesh.material = mat;
            mesh.isPickable = false;
            if (sg)
                sg.addShadowCaster(mesh);
            const aggregate = new BABYLON.PhysicsAggregate(mesh, BABYLON.PhysicsShapeType.BOX, { mass: P.crateMass, friction: 0.5, restitution: 0.1 }, scene);
            const floater = Buoyancy.register(aggregate, { width: s, height: h, depth: s }, { drag: P.dragPerProbe, dragMode: 'full', isWater: (p) => this.isWater(p.x, p.z) });
            this.crateList.push({ mesh, aggregate, floater });
        }
        console.log(`[MAR] ${n} caixas em (${cx.toFixed(0)}, ${cz.toFixed(0)})`);
        return { x: cx, z: cz };
    },
    _dropCrate(c) {
        Buoyancy.unregister(c.floater);
        c.aggregate.dispose();
        c.mesh.dispose();
    },
    // Ponto de mar aberto (máscara ≥ 0,95) mais perto de (x, z), em anéis de 8 u até 800 u.
    _openNear(x, z) {
        for (let r = 8; r <= 800; r += 8) {
            const n = Math.max(8, Math.round(r * 0.8));
            for (let k = 0; k < n; k++) {
                const a = k / n * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
                if (SeaWaves.maskAt(px, pz) >= 0.95)
                    return { x: px, z: pz };
            }
        }
        return null;
    },
};
