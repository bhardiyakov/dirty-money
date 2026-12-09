// ============================================================================
// ContactShadows — SOMBRA DE CONTATO: a mancha escura e macia no chão logo embaixo de quem está de pé e de cada carro. É a luz do céu
// que não chega ali (oclusão de ambiente), não a sombra do sol: existe SEMPRE — de noite, no nublado, na sombra de um prédio, dentro
// do túnel —, quando a sombra projetada (o mapa de sombras, Char3D._shadowBuild, ShadowBoxBatch) some ou fica longe dos pés. Sem ela,
// gente e carro parecem flutuar. Mais forte quanto menos sol (DayNight.sunI); de dia ela só "assenta" o pé.
//
// Um lote único (uma malha, um desenho), como o sangue e as marcas de bala: N quads reescritos a cada quadro para quem está perto da
// câmera (pessoas até PERSON_R m, carros até CAR_R m); o shader desenha a elipse com borda macia. Custo: um desenho e ~2 KB por quadro.
// API: init(scene) · update(dt, game).
// ============================================================================

const ContactShadows = {
    N: 160,
    PERSON_R: 42,       // m da câmera: pessoas
    CAR_R: 70,          // m da câmera: carros
    DAY: 0.26,          // força ao sol pleno
    DARK: 0.5,          // força sem sol (noite, tempo fechado)

    init(scene) {
        if (this.mesh && this.scene === scene) return;
        this.scene = scene;
        const N = this.N;
        this.pos = new Float32Array(N * 12).fill(0);
        this.col = new Float32Array(N * 4 * 4).fill(0);                       // por vértice: r = força (0 = sem mancha)
        this.uv = new Float32Array(N * 8);
        for (let i = 0; i < N; i++) this.uv.set([-1, -1, 1, -1, -1, 1, 1, 1], i * 8);
        const idx = new Uint32Array(N * 6);
        for (let i = 0; i < N; i++) { const b = i * 4, o = i * 6; idx[o] = b; idx[o + 1] = b + 1; idx[o + 2] = b + 2; idx[o + 3] = b + 2; idx[o + 4] = b + 1; idx[o + 5] = b + 3; }
        const mesh = new BABYLON.Mesh('contactShadows', scene), vd = new BABYLON.VertexData();
        vd.positions = this.pos; vd.colors = this.col; vd.uvs = this.uv; vd.indices = idx;
        vd.applyToMesh(mesh, true);
        if (!BABYLON.Effect.ShadersStore.contactShVertexShader) {
            BABYLON.Effect.ShadersStore.contactShVertexShader = `
                precision highp float;
                attribute vec3 position;
                attribute vec4 color;
                attribute vec2 uv;
                uniform mat4 worldViewProjection;
                varying float vK;
                varying vec2 vUV;
                void main(void) { vK = color.r; vUV = uv; gl_Position = worldViewProjection * vec4(position, 1.0); }`;
            BABYLON.Effect.ShadersStore.contactShFragmentShader = `
                precision highp float;
                varying float vK;
                varying vec2 vUV;
                void main(void) {
                    float r = length(vUV);
                    float a = 1.0 - smoothstep(0.15, 1.0, r);
                    a = a * a * vK;                                            // (miolo escuro, borda que some aos poucos)
                    if (a < 0.01) discard;
                    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
                }`;
        }
        const m = new BABYLON.ShaderMaterial('contactShMat', scene, { vertex: 'contactSh', fragment: 'contactSh' }, {
            attributes: ['position', 'color', 'uv'], uniforms: ['worldViewProjection'], needAlphaBlending: true,
        });
        m.disableDepthWrite = true;
        m.backFaceCulling = false;
        m.zOffset = -2; m.zOffsetUnits = -4;
        mesh.material = m;
        mesh.isPickable = false;
        mesh.alwaysSelectAsActiveMesh = true;
        mesh.doNotSyncBoundingInfo = true;
        mesh.alphaIndex = -100;                                   // antes do sangue e das marcas de pneu (embaixo de tudo)
        this.mesh = mesh; this.mat = m;
        this._vbP = mesh.getVertexBuffer(BABYLON.VertexBuffer.PositionKind);
        this._vbC = mesh.getVertexBuffer(BABYLON.VertexBuffer.ColorKind);
        this.n = 0; this._prev = 0;
    },

    // Uma elipse em (x, y, z): meio-eixo a ao longo de (fx, fz) e b de lado, força k.
    _put(x, y, z, fx, fz, a, b, k) {
        if (this.n >= this.N) return;
        const i = this.n++, p = this.pos, o = i * 12, ax = fx * a, az = fz * a, bx = -fz * b, bz = fx * b;
        p[o] = x - bx - ax; p[o + 1] = y; p[o + 2] = z - bz - az;
        p[o + 3] = x + bx - ax; p[o + 4] = y; p[o + 5] = z + bz - az;
        p[o + 6] = x - bx + ax; p[o + 7] = y; p[o + 8] = z - bz + az;
        p[o + 9] = x + bx + ax; p[o + 10] = y; p[o + 11] = z + bz + az;
        const c = this.col, q = i * 16;
        for (let v = 0; v < 4; v++) c[q + v * 4] = k;
    },

    // A força da mancha: mais sol = mais fraca (a sombra do sol já assenta); some de longe.
    _k(d, R) { return this._base * (1 - Math.max(0, (d - R * 0.7) / (R * 0.3))); },

    _person(e, f) {
        const P = e.position;
        if (!P || e.alive === false || e.rag || e.swimming || e.hiding) return;
        if (e.actor && e.actor.mesh && e.actor.mesh.isVisible === false) return;
        const d = Math.hypot(P.x - f.x, P.z - f.z);
        if (d > this.PERSON_R) return;
        const y = Combat.groundOf(e, P.x, P.z) + Combat.levelOf(e) + 0.03;
        this._put(P.x, y, P.z, 1, 0, 0.42, 0.42, this._k(d, this.PERSON_R));
    },

    _car(c, f) {
        if (!c || c.isBoat || c.destroyed || c.disposed || !c.body || c.body.isDisposed()) return;
        const P = c.position, d = Math.hypot(P.x - f.x, P.z - f.z);
        if (d > this.CAR_R || (c.tumble && c.tumble > 0)) return;
        const q = c.body.rotationQuaternion, h = q ? Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x)) : c.body.rotation.y;
        const S = c.spec || {}, two = c.kind === 'moto' || c.kind === 'bike' || c.isBike;
        const len = two ? 1.9 : S.len || 4.2, wid = two ? 0.6 : S.wid || 1.8;
        const y = Combat.groundOf(c, P.x, P.z) + Combat.levelOf(c) + 0.03;
        this._put(P.x, y, P.z, Math.sin(h), Math.cos(h), len * 0.56, wid * 0.62, this._k(d, this.CAR_R) * (two ? 0.8 : 1.15));
    },

    update(dt, g) {
        if (!this.mesh || !g) return;
        this.n = 0;
        const on = Config.light.contactShadows !== false && !(typeof Interiors !== 'undefined' && Interiors.active && !Interiors.is3d) && !(g.camera && g.camera.airK > 0.5);
        if (on) {
            const sun = Math.max(0, Math.min(1, ((g.dayNight && g.dayNight.sunI) || 0) / 0.9));
            this._base = this.DARK + (this.DAY - this.DARK) * sun;
            const f = g.camera.target || g.player.position;
            if (g.mode === 'player' && g.player) this._person(g.player, f);
            if (g.npcManager) for (const n of g.npcManager.npcs) this._person(n, f);
            if (g.policeManager) for (const o of g.policeManager.officers) this._person(o, f);
            if (g.carDamage) for (const c of g.carDamage.allCars()) this._car(c, f);
        }
        // o que sobrou do quadro anterior: força zero (o shader descarta)
        for (let i = this.n; i < this._prev; i++) { const q = i * 16; for (let v = 0; v < 4; v++) this.col[q + v * 4] = 0; }
        const top = Math.max(this.n, this._prev);
        this._prev = this.n;
        this.mesh.isVisible = this.n > 0;
        if (!top) return;
        this._vbP.updateDirectly(this.pos.subarray(0, top * 12), 0);
        this._vbC.updateDirectly(this.col.subarray(0, top * 16), 0);
    },
};
