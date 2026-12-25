// ============================================================================
// WorldBuilder — constrói Liberty City em 3D a partir do CityGrid.
// Tudo é geometria MESCLADA (1 malha por material) com UVs em coordenadas de
// mundo e texturas pixel art tileáveis (TileFactory):
//   mar animado + orla | ruas, cruzamentos e faixas de pedestres |
//   calçadas, parques, praias e pátios | prédios (fachada, telhado, platibanda)
// Devolve o que o resto do jogo precisa: piso de física, colisores e malhas
// andáveis para o NavMesh.
// ============================================================================

class WorldBuilder {
    // Height of the lamps' light pools on the ground: above every walking surface (bridge sidewalks are at 0.24 — a pool at the same
    // height fought them for the depth and shimmered).
    static get POOL_Y() { return 0.3; }

    constructor(scene, shadowGenerator) {
        this.scene = scene;
        this.shadow = shadowGenerator;
        this.T = null;
        this.mats = {};
        this.batches = {};
        this.meshes = [];
        this.colliders = [];
        this.navTargets = [];
        this.ground = null;

        this._waterTime = 0;
        this._waterFrame = 0;
    }

    build() {
        const t0 = performance.now();
        RoofCut.reset();                      // (as peças que somem com o jogador embaixo: registradas pelos construtores abaixo)
        if (typeof Wires !== 'undefined') Wires.begin();      // (a fiação vira fitas na tela — render/Wires.js; montada antes do _flush)
        this.T = TileFactory.create(this.scene);
        this.props = PropSprites.create(this.scene);
        this._createMaterials();
        this._water();
        this._shore();
        this._roads();
        this._bridges();
        this.bridgeShadows = new BridgeShadows(this.scene, this.shadow);       // sombra "do alto" das pontes sobre a água
        this.bridgeShadows.build();
        this._medians();
        this._barriers();
        this._tunnels();
        this._viaducts();
        this._blocks();
        this._groundBlend();
        this._favela();
        Rooftops.build();                     // helipontos no telhado (antes dos prédios: marca lot.helipad)
        const poly = typeof Roofs3D !== 'undefined' && Roofs3D.on, wpoly = typeof Walls3D !== 'undefined' && Walls3D.on;
        if (poly) Roofs3D.reset();
        if (wpoly) Walls3D.reset();
        this._buildings();
        this._shops();
        this._rural();
        if (typeof Landmarks !== 'undefined') Landmarks.meshes(this);     // marcos: Cristo, Pedra do Farol, calçadão, estais, píeres
        this._pieces();
        this._marina();
        this._signalPoles();
        this._streetLamps();
        this._chargers();
        this._favelaPoles();
        this._shopGlow();
        this._helipads();
        this._props();
        StreetDetail.build(this);             // asfalto gasto, pintura do chão, placas, lombadas, pontos de ônibus, defensas, fiação (world/StreetDetail.js)
        FavelaDetail.build(this);             // gatonet, ar-condicionado, ferros de laje, varais, fiação embolada, pedras com mato, lixo (world/FavelaDetail.js)
        if (typeof Wires !== 'undefined') Wires.build(this);
        if (poly) for (const m of Roofs3D.build(this.scene)) this.meshes.push(m);      // telhados em polígonos (render/Roofs3D.js)
        if (wpoly) for (const m of Walls3D.build(this.scene, this.shadow)) this.meshes.push(m);      // fachadas: janelas, sacadas, toldos, ar em 3D (render/Walls3D.js)
        this._flush();
        HouseView.build(this);                // a safe house do protagonista (paredes, telhado, porta e o corte do interior)
        this.street.addSigns(StreetDetail.signs);
        this.street.build();
        // Terreno do mundo grande: pedaços construídos ao redor do foco (já os do ponto de partida, sem pop-in).
        this.terrain = new TerrainBuilder(this);
        this.terrain.prebuild(CityGrid.startPos());
        console.log(`[MUNDO] construído em ${(performance.now() - t0).toFixed(0)} ms (terreno: ${JSON.stringify(this.terrain.info)})`);
        return { ground: this.ground, colliders: this.colliders, navTargets: this.navTargets };
    }

    // ---------------------------------------------------------------- materiais
    _mat(name, tex, opts = {}) {
        const m = new BABYLON.StandardMaterial(name, this.scene);
        if (tex) m.diffuseTexture = tex;
        if (tex && tex._dmBump) m.bumpTexture = tex._dmBump;            // relevo do chão de foto (GroundPhotos, etapa 3)
        m.specularColor = BABYLON.Color3.Black();
        if (opts.alphaTest) {
            tex.hasAlpha = true;
            m.useAlphaFromDiffuseTexture = true;
            m.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
            m.alphaCutOff = 0.5;
            Smooth.coverage(m);
        }
        if (opts.color) m.diffuseColor = BABYLON.Color3.FromHexString(opts.color);
        return m;
    }

    _createMaterials() {
        const T = this.T, M = this.mats;
        // Orla (src/render/WaterPlugin.js): o mar (pixel art) ganha o raso e a espuma pela distância até a terra, e o chão da costa
        // (abaixo: areia, grama e os do terreno) recebe a água que sobe e desce por cima dele — degradê translúcido, sem a reta das células.
        Water.init(this.scene);
        M.water = Water.sea(this._mat('water', T.water[0]));
        // O PLANO D'ÁGUA (y = 0, o mundo inteiro) um pouco para TRÁS na profundidade: o asfalto e o chão da cidade ficam a 2 cm dele —
        // com a profundidade de 16 bits de muitos celulares, a água "brigava" com a rua e o asfalto inteiro piscava verde-água.
        // O deslocamento é de poucos degraus de profundidade: o chão de verdade abaixo da água (fundo da Lagoa, praia) segue escondido.
        // (de trás para a frente: este plano, o mar 3D — src/water, 2/12 —, o chão do terreno — TerrainBuilder, 1/4 — e a pista.)
        M.water.zOffset = 3; M.water.zOffsetUnits = 24;
        M.asphalt = this._mat('asphalt', T.asphalt);
        M.sett = this._mat('sett', T.pave.paralelepipedo || T.asphalt);
        // (pintura no chão a 1–2 cm do asfalto: DESLOCAMENTO DE PROFUNDIDADE (WorldBuilder.LAYER), não altura — com
        //  a câmera inclinada e a profundidade de 16 bits de muitos celulares, 1 cm não separa as superfícies e a faixa piscava)
        // SIDEWALKS: one material per pavement (CityGrid.pavingOf gives each block its own); `sidewalk`, the plain cement, where there is no
        // block (medians, heads of the bridges), and the red asphalt of the cycleways.
        const tinted = (m, c) => { m.diffuseColor = BABYLON.Color3.FromHexString(c); return m; };
        M.sidewalk = this._mat('sidewalk', T.sidewalk);
        for (const k of GroundPhotos.SIDEWALKS) M['sidewalk_' + k] = this._mat('sidewalk_' + k, T.pave[k] || T.sidewalk);
        M.sidewalk_cycle = this._mat('sidewalk_cycle', T.pave.ciclovia || T.asphalt);
        M.grass = this._mat('grass', T.grass);
        M.sand = Water.land(this._mat('sand', T.sand));
        Water.land(M.grass);
        M.concrete = this._mat('concrete', T.concrete);
        M.dirt = this._mat('dirt', T.dirt);
        M.rock = this._mat('rock', T.rock);
        if (typeof Shops3D !== 'undefined' && Shops3D.on) {               // vitrines em polígonos (render/Shops3D.js): sem o atlas pintado
            const SM = Shops3D.materials(this.scene);
            M.shop3 = SM.solid; M.shopglass = SM.glass; M.shoptext = SM.text; M.shoproom = SM.room;
        } else {
            M.shop = this._mat('shop', T.shops.diffuse);
            WindowLights.apply(M.shop, T.shops.emissive, [0, 0], 'shop');  // letreiro e vitrine acendem à noite (render/WindowLights.js)
        }
        M.earth = this._mat('earth', T.earth);
        M.plaza = this._mat('plaza', T.plaza);
        const kerb = (name) => this._mat(name, T.pave.granito, { color: T.pave.granito ? '#ffffff' : '#a4a9b0' });
        M.curb = kerb('curb');
        M.gutter = tinted(this._mat('gutter', T.sidewalk), '#80878d');
        M.decal = RoadArt.decals(this.scene);          // marcas no asfalto: rachaduras, buracos, tinta gasta (StreetDetail)
        M.signs = RoadArt.signs(this.scene);           // faces das placas de trânsito e de nome de rua
        // SOMBRA DE CONTATO assada (Config.light.contactAO): a faixa escura e macia no chão em volta do pé de cada prédio (_contactAO) —
        // preto com o alfa no vértice, sem luz nem névoa (a névoa clarearia a faixa longe), um pouco à frente na profundidade.
        M.ao = this._mat('contactAO', null);
        M.ao.diffuseColor = BABYLON.Color3.Black(); M.ao.disableLighting = true; M.ao.fogEnabled = false;
        M.ao.zOffset = -2; M.ao.zOffsetUnits = -4;
        M.solid = this._mat('solid', null);            // peças de cor sólida (vertex colors).
        M.solid.diffuseColor = BABYLON.Color3.White();
        M.trimpaint = this._mat('trimpaint', null);    // pintura sobre as peças de cor (linhas das quadras, da ciclovia, a água das piscinas)
        M.trimpaint.diffuseColor = BABYLON.Color3.White();
        for (const k of ['asphalt', 'concrete', 'dirt', 'earth']) M[k + '_over'] = this._mat(k + '_over', T[k]);      // (piso sobre piso: chaves 'open_*_over' e as vias)
        if (!(typeof ProcSurf !== 'undefined' && ProcSurf.on)) M.hide = HideSprites.create(this.scene);       // topo dos esconderijos (caçamba, caixotes, latão) — em polígonos: _hide3d

        // Estruturas que podem ficar ACIMA do jogador/veículo (viaduto, túnel, cobertura de posto): mesmos materiais, mas com o corte
        // do teto (render/RoofCut.js: o trecho em cima dele some inteiro). Chaves de batch 'x…'.
        M.xroad = RoofCut.apply(this._mat('xroad', T.asphalt));
        M.xsidewalk = RoofCut.apply(this._mat('xsidewalk', T.sidewalk));
        M.xcurb = RoofCut.apply(kerb('xcurb'));
        M.xrock = RoofCut.apply(this._mat('xrock', T.rock));
        M.xsolid = RoofCut.apply(this._mat('xsolid', null));
        M.xsolid.diffuseColor = BABYLON.Color3.White();
        for (const k of ['xroad', 'xsidewalk', 'xcurb', 'xrock', 'xsolid']) { M[k].alpha = 0.999; M[k].forceDepthWrite = true; }      // (na fila dos transparentes, para a ordem da camada 1: ver _flush)
        // PONTES (cidade ↔ ilha): mesmas texturas das ruas, no chão (camada 0, por baixo de quem anda nelas), mas com o corte: quem
        // NADA ou NAVEGA por baixo do tabuleiro vê aquele vão sumir. Quem anda em cima está acima do tabuleiro e não corta nada.
        M.broad = RoofCut.apply(this._mat('broad', T.asphalt));
        M.bsidewalk = RoofCut.apply(this._mat('bsidewalk', T.sidewalk));
        M.bcurb = RoofCut.apply(kerb('bcurb'));
        M.bsolid = RoofCut.apply(this._mat('bsolid', null));
        M.bsolid.diffuseColor = BABYLON.Color3.White();
        // O CHÃO USADO (render/GroundVariety.js): as manchas largas do asfalto e das calçadas, a terra batida com brita, a areia e a grama.
        if (typeof GroundVariety !== 'undefined' && GroundVariety.on) {
            const kinds = { asphalt: ['asphalt', 'asphalt_over', 'sett', 'xroad', 'broad'], earth: ['earth', 'dirt', 'dirt_over', 'earth_over'], sand: ['sand'], grass: ['grass'] };
            kinds.paving = ['plaza', 'concrete', 'concrete_over', 'gutter', ...Object.keys(M).filter((k) => /^[bx]?(sidewalk|curb)/.test(k))];
            for (const [kind, keys] of Object.entries(kinds)) for (const k of keys) GroundVariety.apply(M[k], kind);
        }

        // Divisas em degradê (render/GroundBlend.js): o piso de um lado espalhando por cima do outro, com a borda recortada por ruído.
        // (soft = a largura do DEGRADÊ: na terra, na areia e na terra vermelha ele é largo — o chão de um tipo vai rareando sobre o
        // outro, em manchas — e não uma linha recortada)
        M.blend_sand = GroundBlend.apply(this._mat('blend_sand', T.sand), { freq: 0.55, amp: 0.9, soft: 0.32, soil: [0.9, 0.85, 0.76, 0.4] });
        M.blend_dirt = GroundBlend.apply(this._mat('blend_dirt', T.dirt), { freq: 0.7, amp: 1.0, soft: 0.34, soil: [0.86, 0.78, 0.68, 0.3] });
        M.blend_earth = GroundBlend.apply(this._mat('blend_earth', T.earth), { freq: 0.8, amp: 1.0, soft: 0.34, soil: [0.86, 0.78, 0.68, 0.3] });
        // (With the stains of the ground they come out of: without them a trail and its verge met in a straight line.)
        if (typeof GroundVariety !== 'undefined' && GroundVariety.on) for (const [k, kind] of [['sand', 'sand'], ['dirt', 'earth'], ['earth', 'earth']]) GroundVariety.apply(M['blend_' + k], kind);
        // AS CAMADAS DO CHÃO: a superfície de baixo de tudo, a que cobre cada uma e a pintura ficam a 0–2 cm (muitas na MESMA altura: a
        // calçada que avança na praça, o cruzamento sobre o trecho) e piscavam. Quem ganha é a ordem daqui, por deslocamento de
        // profundidade, nunca os milímetros. (test 137: nenhum par de superfícies rentes sem ordem)
        const layer = (k, [f, u]) => { M[k].zOffset = f; M[k].zOffsetUnits = u; };
        for (const [k, L] of Object.entries(WorldBuilder.LAYER)) layer(k, L);
        for (const k of Object.keys(M)) if (k.startsWith('sidewalk_')) layer(k, WorldBuilder.LAYER.sidewalk);

        M.roofs = {};
        for (const k of Object.keys(T.roofs)) M.roofs[k] = this._mat('roof_' + k, T.roofs[k]);
        M.roofs.clay = this._mat('roof_clay', GroundPhotos.clay(this.scene));                 // the houses (_hip): the tone is the vertex colour
        if (T.machine) { M.machtop = this._mat('machtop', T.machine.top); M.machside = this._mat('machside', T.machine.side); }      // casas de máquinas (HD)

        M.facades = {};
        if (typeof Walls3D !== 'undefined' && Walls3D.on) {                // fachadas em polígonos: o material pintado no shader, sem textura (render/Walls3D.js)
            for (const k of new Set([...Object.keys(TileFactory.facadeStyles), ...Object.keys(Walls3D.STYLES)])) M.facades[k] = Walls3D.material(this.scene, k);
        } else for (const k of Object.keys(T.facades)) {
            const F = T.facades[k], m = this._mat('facade_' + k, F.diffuse);
            WindowLights.apply(m, F.emissive, F.grid, F.occ);      // janelas acesas à noite, uma a uma, pela hora (render/WindowLights.js)
            Facades3D.apply(m, F.relief);                          // janelas em relevo / recuadas (etapa 4: art/Facades3D.js)
            M.facades[k] = m;
        }
    }

    // Garante um batch com chave (e o material por chave).
    // Com (x, z): a peça vai para o pedaço de 512 u que contém esse ponto (uma malha por material E pedaço (512 u): o frustum descarta
    // o que está longe da tela; sem pedaços, a cidade inteira seria desenhada a cada frame).
    // As camadas DENSAS em vértices (acabamentos: platibandas, fios do "gato", postes de madeira, casas de máquina; meio-fio) usam
    // pedaços menores (Config.world.detailChunk): com 512 u, cada uma tinha até 150 mil vértices por pedaço, e a GPU processava a
    // vizinhança inteira (tela + sombra: ~1 milhão de vértices por quadro) para mostrar uma janela de ~70 u. As demais (ruas, paredes,
    // telhados, chão: muitos materiais, poucos vértices) ficam em pedaços grandes — pedaço menor nelas só multiplicaria draw calls.
    _batch(key, x = null, z = null) {
        if (x !== null) {
            const dense = WorldBuilder.DENSE.has(key), W = Config.world;
            const C = dense ? (WorldBuilder.TRIM.has(key) && W.trimChunk) || W.detailChunk : W.meshChunk, o = dense ? 0 : W.meshChunkOffset;
            key += '@' + Math.floor((x + o) / C) + ',' + Math.floor((z + o) / C);
        }
        return this.batches[key] || (this.batches[key] = new MeshBatch());
    }

    // -------------------------------------------------------------------- mar
    _water() {
        // O plano d'água cobre o mundo inteiro (e uma margem de mar): é também o piso da física.
        const W = Config.world, size = Math.max(W.maxX - W.minX, W.maxZ - W.minZ) + Config.city.waterMargin * 2;
        // (em 64 × 64 pedaços: com 2 triângulos de quilômetros a profundidade interpolada perdia a precisão perto da câmera e, conforme o
        // ângulo, a água passava por cima da estrada)
        this.ground = BABYLON.MeshBuilder.CreateGround('water', { width: size, height: size, subdivisions: 64 }, this.scene);
        // (5 cm abaixo do zero, só no desenho: com a câmera a pé baixa, o deslocamento de profundidade do material — _createMaterials —
        // não bastava e a água, pintada de chão na terra, cobria o asfalto colado ao jogador; a física segue no zero)
        this.ground.position.set((W.minX + W.maxX) / 2, -0.05, (W.minZ + W.maxZ) / 2);
        this.ground.material = this.mats.water;
        this.ground.receiveShadows = true;
        this.ground.isPickable = false;
        // 1 tile de água = 4u.
        for (const t of this.T.water) { t.uScale = size / 4; t.vScale = size / 4; }
    }

    // (O raso, a espuma e a água subindo na areia são pintados nos shaders do mar e do chão: src/render/WaterPlugin.js.)
    _shore() {}

    // ------------------------------------------------------------------ ruas
    // Every ASPHALT street is one plain surface with the texture laid in the world: the stretches run from node to node and the junctions
    // only fill the corners, so where two of them share the ground there is nothing to see. The paint is apart (world/RoadMarks.js): baked
    // in the texture of each stretch, its lines ran into the crosswalks and over one another at every junction.
    // Terra e chão batido: faixas entre os cruzamentos; cada NÓ, um quadrado liso.
    // Peças longas são partidas em ≤ 96 u (cada uma vai para o seu pedaço de 256 u: o frustum descarta o que está longe).
    _roads() {
        const y = 0.02, MAXP = 96;
        const KEY = { asphalt: 'asphalt', dirt: 'road_dirt', earth: 'road_earth', concrete: 'road_concrete' };
        const cs = (x, z) => { const s = WorldMap.shadeAt(x, z); return [s, s, s]; };
        const SH = { road_earth: 1, road_concrete: 0.86 };                             // chão tingido pelo relevo (terra, cimento do morro — um pouco mais escuro que os becos)
        const uvW = (s, l, x, z) => [x / 4, -z / 4];
        const piece = (x0, z0, x1, z1, key, uvFn, shade = false) => {
            const alongX = (x1 - x0) >= (z1 - z0), len = alongX ? x1 - x0 : z1 - z0, n = Math.max(1, Math.ceil(len / MAXP));
            for (let k = 0; k < n; k++) {
                const a = (alongX ? x0 : z0) + len * k / n, b = (alongX ? x0 : z0) + len * (k + 1) / n;
                const r = alongX ? [a, z0, b, z1] : [x0, a, x1, b];
                this._batch(shade ? key + '$' : key, r[0], r[1]).top(r[0], r[1], r[2], r[3], y, uvFn, shade ? [cs(r[0], r[3]), cs(r[2], r[3]), cs(r[0], r[1]), cs(r[2], r[1])] : undefined);
            }
        };

        for (const e of RoadPlan.edges) {
            const S = RoadPlan.CLASS[e.cls].surface, key = KEY[S], hw = e.w / 2;
            if (e.cls === 'bridge' && !e.free && !e.v) continue;                        // (o tabuleiro é das pontes: _bridges — embaixo dele, a água)
            if (e.layer) continue;                                                      // (the viaduct is up there: _viaducts; a copy of its road used to cross the blocks below)
            if (S === 'asphalt') { this._street(e, y, uvW, MAXP); continue; }
            if (e.free) {                                                               // via livre: faixa ao longo da polilinha
                if (SH[key]) this._shadedRibbon(e, e.cutA, e.len - e.cutB, hw, y, key, SH[key]);
                else this._ribbon(e, e.cutA, e.len - e.cutB, [[hw], [-hw]], y, key, (s, l, x, z) => [x / 4, z / 4]);
                continue;
            }
            if (e.v) {
                const xk = e.a.x, za = e.a.z + e.cutA, zb = e.b.z - e.cutB;
                if (zb <= za + 0.01) continue;
                piece(xk - hw, za, xk + hw, zb, key, (x, z) => [x / 4, z / 4], e.cls === 'fav');
            } else {
                const zm = e.a.z, xa = e.a.x + e.cutA, xb = e.b.x - e.cutB;
                if (xb <= xa + 0.01) continue;
                piece(xa, zm - hw, xb, zm + hw, key, (x, z) => [x / 4, z / 4], e.cls === 'fav');
            }
        }

        // Cruzamentos e curvas: quadrado liso (asfalto, chão batido ou terra, pela via mais larga que chega).
        for (const n of RoadPlan.nodes) {
            let best = null;
            for (const a of n.arms) if (!best || a.e.w > best.w) best = a.e;
            const S = RoadPlan.CLASS[best.cls].surface;
            const key = KEY[S] || 'road_earth';
            if (n.round) { this._roundabout(n, y); continue; }
            if (n.uturn) continue;                                                     // retorno: o asfalto dos trechos segue direto
            if (n.arms.length === 2 && n.arms.some((a) => a.e.layer)) {                 // the foot of a viaduct: the deck starts right here, over what the bend leaves at its sides
                if (n.poly) this._fill('asphalt_low', n.poly, 0.012, (x, z) => [x / 4, -z / 4], WorldBuilder.WORN.plain);
                continue;
            }
            if (RoadPlan.headOf(n)) { this._disc(key, n.x, n.z, n.head, y, 32); continue; }      // praça de retorno da rua sem saída
            if (n.poly) {                                                              // nó com perna livre: o polígono do cruzamento
                const P = n.poly, uv = (p) => [p[0] / 4, -p[1] / 4];
                if (!SH[key]) { this._fill(key, P, y, (x, z) => [x / 4, -z / 4], key === 'asphalt' ? WorldBuilder.WORN.plain : 1); continue; }
                const bt = this._batch(key + '$', n.x, n.z), C = [n.x, n.z], col = cs(n.x, n.z).map((v) => v * SH[key]);
                for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length]; bt.tri([C[0], y, C[1]], [a[0], y, a[1]], [b[0], y, b[1]], [0, 1, 0], [uv(C), uv(a), uv(b)], col); }
                continue;
            }
            if (n.turnR) { this._turn(n, key, y); continue; }
            const shd = !!SH[key];                                                     // favela: o chão segue o morro (tingido pelo relevo)
            this._batch(shd ? key + '$' : key, n.x, n.z).top(n.x - n.hwNS, n.z - n.hwEW, n.x + n.hwNS, n.z + n.hwEW, y, (x, z) => [x / 4, -z / 4], shd ? [cs(n.x - n.hwNS, n.z + n.hwEW), cs(n.x + n.hwNS, n.z + n.hwEW), cs(n.x - n.hwNS, n.z - n.hwEW), cs(n.x + n.hwNS, n.z - n.hwEW)] : undefined);
        }
    }

    // A round piece of ground (drawn a little larger, so that its chords leave no opening at the kerb).
    _disc(key, x, z, R, y, N) { this._fill(key, WorldBuilder.ring(x, z, R / Math.cos(Math.PI / N), N), y, (u, v) => [u / 4, -v / 4], key === 'asphalt' ? WorldBuilder.WORN.plain : 1); }
    static ring(x, z, r, N) { return Array.from({ length: N }, (_, k) => [x + r * Math.cos(k / N * Math.PI * 2), z + r * Math.sin(k / N * Math.PI * 2)]); }

    // ROTATÓRIA (RoadPlan: n.round): braços de asfalto liso do centro até onde os trechos começam, o disco de asfalto (raio R, centro
    // cx/cz) e a ilha de grama com meio-fio. Braços e disco usam o mesmo material com UV de mundo: onde se sobrepõem, não há o que ver.
    _roundabout(n, y) {
        const R = n.round, up = [0, 1, 0], uv = (p) => [p[0] / 4, -p[1] / 4], t = WorldBuilder.WORN.plain, tone = [t, t, t];
        const asph = this._batch('asphalt', n.x, n.z);
        for (const a of n.arms) {                                                       // braço: do centro até o corte, com a largura da via
            const lx = -a.dz * a.hw, lz = a.dx * a.hw, fx = a.dx * a.cut, fz = a.dz * a.cut;
            const p0 = [n.x + lx, n.z + lz], p1 = [n.x - lx, n.z - lz], p2 = [n.x - lx + fx, n.z - lz + fz], p3 = [n.x + lx + fx, n.z + lz + fz];
            asph.tri([p0[0], y, p0[1]], [p1[0], y, p1[1]], [p2[0], y, p2[1]], up, [uv(p0), uv(p1), uv(p2)], tone);
            asph.tri([p0[0], y, p0[1]], [p2[0], y, p2[1]], [p3[0], y, p3[1]], up, [uv(p0), uv(p2), uv(p3)], tone);
        }
        this._disc('asphalt', R.cx, R.cz, R.R, y, 64);
        for (const T of this._kerb(WorldBuilder.ring(R.cx, R.cz, R.r, 48))) this._fill('open_grass', T, Config.city.curbHeight, (x, z) => [x / 4, -z / 4]);
    }

    // Faixa (ribbon) ao longo do trecho e, de s0 a s1 (u desde o nó a), entre os deslocamentos laterais l0 e l1 (+ = à esquerda de
    // quem anda de a para b), na altura y, no lote `key`. uvFn(s, l, x, z) -> [u, v]. Cada pedaço vai para o lote da sua posição.
    // Faixa de chão tingida pelo relevo (batch key + '$'): um tom por triângulo, multiplicado por k. UV no mundo (ladrilho de 4 u).
    _shadedRibbon(e, s0, s1, hw, y, key, k = 1) {
        if (s1 <= s0 + 0.01) return;
        const up = [0, 1, 0], uv = (p) => [p[0] / 4, p[2] / 4], S = this._stations(e, s0, s1), side = (P, l) => [P.x + P.lx * l, y, P.z + P.lz * l];
        for (let i = 0; i + 1 < S.length; i++) {
            const a0 = side(S[i], hw), a1 = side(S[i], -hw), b0 = side(S[i + 1], hw), b1 = side(S[i + 1], -hw);
            const c = (p) => { const s = WorldMap.shadeAt(p[0], p[2]) * k; return [s, s, s]; }, bt = this._batch(key + '$', S[i].x, S[i].z);
            const ca0 = c(a0), ca1 = c(a1), cb0 = c(b0), cb1 = c(b1);
            bt.tri(a0, a1, b1, up, [uv(a0), uv(a1), uv(b1)], [ca0, ca1, cb1]);
            bt.tri(a0, b1, b0, up, [uv(a0), uv(b1), uv(b0)], [ca0, cb1, cb0]);
        }
    }

    // Where a stretch is cut, from s0 to s1 (u from node a), in pieces of at most `max`: [{ s, x, z, lx, lz }], (lx, lz) pointing to its left.
    // stops: places where it must be cut as well.
    _stations(e, s0, s1, max = Infinity, stops = []) {
        const S = [s0], to = (s) => { const a = S[S.length - 1], n = Math.max(1, Math.ceil((s - a) / max)); for (let k = 1; k <= n; k++) S.push(a + (s - a) * k / n); };
        for (const s of e.cum.slice(1, -1).concat(stops).sort((a, b) => a - b)) if (s > S[S.length - 1] + 0.01 && s < s1 - 0.01) to(s);
        to(s1);
        return S.map((s) => {
            const p = RoadPlan.at(e, s), q = RoadPlan.at(e, Math.max(0, s - 0.05)), r = RoadPlan.at(e, Math.min(e.len, s + 0.05));
            let tx = r.x - q.x, tz = r.z - q.z; const l = hypot(tx, tz) || 1; tx /= l; tz /= l;                   // tangente média no vértice
            return { s, x: p.x, z: p.z, lx: -tz, lz: tx };
        });
    }
    // L: the lateral lines, from left to right, each with its tone [l, tone] (1 when left out): the strip between two of them goes from one tone
    // to the other. fade(s) (0–1): how much of the tones there is at s; 0 = the plain tone. stops: places where the strips must be cut as well.
    _ribbon(e, s0, s1, L, y, key, uvFn, max = Infinity, fade = null, stops = []) {
        if (s1 <= s0 + 0.01) return;
        const plain = WorldBuilder.WORN.plain, row = (Q) => {
            const k = fade ? fade(Q.s) : 1;
            return L.map(([l, tone = 1]) => { const x = Q.x + Q.lx * l, z = Q.z + Q.lz * l; return { p: [x, y, z], uv: uvFn(Q.s, l, x, z), tone: plain + (tone - plain) * k }; });
        };
        this._rows(key, this._stations(e, s0, s1, max, stops).map(row));
    }
    // Rows of points (MeshBatch.sheet), each piece in the batch of the chunk where it starts; pieces that stay in the same one share their rows.
    _rows(key, rows) {
        let bt = null, run = null;
        for (let k = 0; k + 1 < rows.length; k++) {
            const [x, , z] = rows[k][0].p, to = this._batch(key, x, z);
            if (to !== bt) { if (bt) bt.sheet(run); bt = to; run = [rows[k]]; }
            run.push(rows[k + 1]);
        }
        if (bt) bt.sheet(run);
    }

    // A STREET OF ASPHALT, with the wear of its lanes (vertex colours, on the plain texture): the oil that drips down the middle of each one,
    // between the wheels that keep the sides clean, and the dirt along the kerb; and the age of the street, from the black of the new asphalt to the grey of the
    // old one. At the junctions, where other streets lie over it, all of them have the same plain tone. The alleys and the steep streets of the
    // old quarters (RoadAtlas: e.setts) are paved with granite setts between one junction and the next, in rows across the street.
    static WORN = {
        plain: 0.88, fade: 8, kerb: 0.86,
        tones: { lane: [1, 0.84], bus_lane: [1, 0.78], parking: [0.93], bay: [0.93] },      // [where the wheels run, the middle]
        ages: [0.8, 1],
    };
    _street(e, y, uv, max) {
        const W = WorldBuilder.WORN, hw = e.w / 2, [a, b, reach] = this._worn(e), age = W.ages[0] + (W.ages[1] - W.ages[0]) * CityGrid.textRand(e.street || '');
        const mouth = Config.city.cornerRadius;                                         // (the setts start where the rounded corners end)
        if (e.setts && b - a > 3 * mouth) {
            for (const [s0, s1] of [[0, a + mouth], [b - mouth, e.len]]) this._ribbon(e, s0, s1, [[hw, W.plain], [-hw, W.plain]], y, 'asphalt', uv, max);
            this._ribbon(e, a + mouth, b - mouth, [[hw, W.kerb], [hw - 0.6, 1], [0.6 - hw, 1], [-hw, W.kerb]], y, 'sett', (s, l) => [l / 4, s / 4], max);
            return;
        }
        const V = WorldBuilder.VERGE, edge = this._verged(e) ? V.dust : 0, L = [[hw, W.kerb * age]];
        if (edge) L.push([hw - edge, W.kerb * age]);
        for (const s of e.sec.strips) {
            const T = W.tones[s.kind];
            if (!T) continue;
            for (const [r, tone] of [[s.r0, T[0]], ...(T.length > 1 ? [[(s.r0 + s.r1) / 2, T[1]]] : []), [s.r1, T[0]]]) if (-r < L[L.length - 1][0] - 0.12 && r < hw - edge - 0.12) L.push([-r, tone * age]);
        }
        if (edge) L.push([edge - hw, W.kerb * age]);
        L.push([-hw, W.kerb * age]);
        const fade = (s) => Math.max(0, Math.min(1, (s - a) / reach, (b - s) / reach));
        this._ribbon(e, 0, e.len, L, y, 'asphalt', uv, edge ? V.step : max, fade, edge || reach > 0.5 ? [a, a + reach, b - reach, b] : []);
    }
    // Where the wear of a street starts and ends (past its junctions), and the metres it takes to come in.
    _worn(e) {
        const whole = this._verged(e), a = whole ? e.cutA : Math.min(e.cutA, e.len / 2), b = whole ? e.len - e.cutB : Math.max(e.len - e.cutB, e.len / 2);
        return [a, b, Math.min(WorldBuilder.WORN.fade, (b - a) / 3)];
    }

    // THE EARTH ALONG AN ASPHALT ROAD OF THE COUNTRY: full at the edge of the road, it thins out to both sides, over the grass (`reach` m) and over the
    // side of the road (`dust` m), where the wheels do not sweep it. The road has a row of points every `step` m and a column at `dust` from its sides,
    // and the earth has the same ones: laid on the slope, both are cut at the same places and one never comes out through the other.
    static VERGE = { reach: 1.1, dust: 0.4, step: 4 };
    _verged(e) { const C = RoadPlan.CLASS[e.cls]; return C.kind === 'rural' && C.surface === 'asphalt' && !e.layer && e.len - e.cutB > e.cutA + 1; }

    // Along both sides of `e`; a piece whose outer side falls on what `skip` says is left out.
    _verge(e, uv, skip) {
        const V = WorldBuilder.VERGE, hw = e.w / 2, [s0, s1, fade] = this._worn(e), P = this._stations(e, s0, s1, V.step, [s0 + fade, s1 - fade]);
        for (const k of [1, -1]) {
            const L = [[hw + V.reach, 0], [hw, 1], [hw - V.dust, 0]].map(([l, alpha]) => [l * k, alpha]).sort((a, b) => b[0] - a[0]), out = (hw + V.reach) * k;
            const row = (Q) => L.map(([l, alpha]) => { const x = Q.x + Q.lx * l, z = Q.z + Q.lz * l; return { p: [x, 0.03, z], uv: uv(x, z), tone: 1, alpha }; });
            let run = [];
            for (let i = 0; i + 1 < P.length; i++) {
                const [a, b] = [P[i], P[i + 1]];
                if (skip((a.x + a.lx * out + b.x + b.lx * out) / 2, (a.z + a.lz * out + b.z + b.lz * out) / 2)) { this._rows('blend_earth', run); run = []; continue; }
                if (!run.length) run.push(row(a));
                run.push(row(b));
            }
            this._rows('blend_earth', run);
        }
    }

    // ------------------------------------------------------------------ divisas em degradê
    // Faixas de transição (render/GroundBlend.js) ao longo das divisas dos pisos: o de um lado espalha por cima do outro, opaco na divisa e
    // sumindo para fora, com a borda recortada por ruído. Areia da praia sobre o asfalto da orla, grama do parque sobre o pé do meio-fio e
    // a do quintal sobre a calçada; por dentro dos gramados, a beirada gasta de terra batida; nas estradas do interior, o acostamento de
    // terra entrando no mato.
    _groundBlend() {
        const h = Config.city.curbHeight, up = [0, 1, 0];
        const uvC = (x, z) => [x / 4, -z / 4], uvR = (x, z) => [x / 4, z / 4];
        // Faixa ao longo da linha P ([x, z]; closed = polígono): da linha (alfa 1) até w para o lado `side` (+1 = à esquerda de quem anda
        // de P[i] para P[i+1]), na altura y. Normais dos vértices em esquadria: as faixas de dois lados se encontram nas quinas.
        // skip(x, z): pula o trecho cuja ponta cai ali (água, outra via). shade(x, z): tom do relevo (o mesmo do piso de baixo).
        // g0: o degradê na própria linha (< 1: nem ali é cheio — só manchas, onde o ruído ajuda); g1: na ponta.
        const strip = (key, P, closed, side, w, y, uv, skip = null, shade = null, g0 = 1, g1 = 0) => {
            const n = P.length, E = closed ? n : n - 1;
            if (E < 1) return;
            const en = [];
            for (let i = 0; i < E; i++) { const a = P[i], b = P[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = hypot(dx, dz) || 1; en.push([-dz / l * side, dx / l * side]); }
            const vn = P.map((p, i) => {
                const A = closed ? en[(i - 1 + E) % E] : en[Math.max(0, i - 1)], B = closed ? en[i % E] : en[Math.min(E - 1, i)];
                let x = A[0] + B[0], z = A[1] + B[1]; const l = hypot(x, z);
                if (l < 1e-4) return B;
                x /= l; z /= l;
                const k = 1 / Math.max(0.5, x * B[0] + z * B[1]);                          // esquadria (até 2×)
                return [x * k, z * k];
            });
            const col = (p, g) => { const t = shade ? shade(p[0], p[2]) : 1; return [t, t, t, g]; }, U = (p) => uv(p[0], p[2]);
            for (let i = 0; i < E; i++) {
                const j = (i + 1) % n, a = P[i], b = P[j], na = vn[i], nb = vn[j];
                const A = [a[0], y, a[1]], B = [b[0], y, b[1]], A2 = [a[0] + na[0] * w, y, a[1] + na[1] * w], B2 = [b[0] + nb[0] * w, y, b[1] + nb[1] * w];
                if (skip && skip((A2[0] + B2[0]) / 2, (A2[2] + B2[2]) / 2)) continue;
                const bt = this._batch(key, a[0], a[1]);
                bt.tri(A, B, B2, up, [U(A), U(B), U(B2)], [col(A, g0), col(B, g0), col(B2, g1)]);
                bt.tri(A, B2, A2, up, [U(A), U(B2), U(A2)], [col(A, g0), col(B2, g1), col(A2, g1)]);
            }
        };
        const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
        const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
        const wet = (x, z) => MapGeo.waterDepth(x, z) > 0;

        // City blocks: only beach sand spills over the sidewalk around it (grass is held by its kerb).
        for (const blk of CityGrid.blocks) {
            if (blk.ground !== 'sand' || blk.organic) continue;
            for (const R of CityGrid.groundOf(blk).rooms) strip('blend_sand', R, true, -1, 1.4, h + 0.012, uvC, wet);
        }

        // ESTRADAS DO INTERIOR E RUAS DE TERRA DA FAVELA: o acostamento (terra batida; na trilha, a terra dela) entra no mato dos dois
        // lados num degradê largo (a terra rareando sobre a grama). (A do asfalto, mais estreita: _verge.)
        // (The verge is cut wherever the road is and comes in over its side by `lap`: on a slope or in a bend, two edges cut at different places left slits between them.)
        const SH = { dirt: ['blend_dirt', 2.6, false, 0.3], earth: ['blend_earth', 2.2, true, 0.3] };
        const shade = (x, z) => WorldMap.shadeAt(x, z);
        const bare = new Uint8Array(WorldMap.nx * WorldMap.nz), onBare = (x, z) => bare[WorldMap.index(x, z)] === 1;                      // (the ground of the favelas: Favelas.groundBoxes)
        for (const F of typeof Favelas === 'undefined' ? [] : Favelas.built) for (const b of F.groundBoxes) for (let x = b[0] + 2; x < b[2]; x += Config.world.cell) bare[WorldMap.index(x, (b[1] + b[3]) / 2)] = 1;
        // (The blocks of a favela, 'organic', cover the whole hill, woods and all: earth does spread there. Only the real city holds it.)
        const yard = (x, z) => (RuralPlan.forecourts || []).some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3]);      // (a filling station, with the lawn in front of it)
        const paved = (x, z) => { const b = CityGrid._blockAtPoint(x, z); return WorldMap.biomeAt(x, z) === WorldMap.B.CITY || (!!b && !b.organic) || yard(x, z); };
        const city = (x, z) => wet(x, z) || RoadPlan.onPavement(x, z) || (!onBare(x, z) && paved(x, z)), cityF = (x, z) => wet(x, z) || RoadPlan.onPavement(x, z) || paved(x, z);
        for (const e of RoadPlan.edges) {
            const C = RoadPlan.CLASS[e.cls];
            if (!C || (C.kind !== 'rural' && C.kind !== 'favela') || e.layer) continue;
            if (this._verged(e)) this._verge(e, uvR, city);
            const S = SH[C.surface];
            if (!S) continue;
            const [key, reach, tinted, lap] = S, l = e.w / 2 - lap, s0 = e.cutA, s1 = e.len - e.cutB;
            if (s1 <= s0 + 1) continue;
            const P = this._stations(e, s0, s1, 3), side = (k) => P.map((p) => [p.x + p.lx * l * k, p.z + p.lz * l * k]);
            const sk = C.kind === 'favela' ? cityF : city;
            for (const k of [1, -1]) strip(key, side(k), false, k, reach + lap, 0.03, uvR, sk, tinted ? shade : null);
        }
        // The bare ground of the favelas ends in the grass as trodden earth does, not along the sides of its cells: a strip all round it, by the
        // middle of each side (that cuts the corners of the steps), full on the inside and thinning out over the grass.
        for (const P of this._outline(bare)) { strip('blend_earth', P, true, 1, 1.5, 0.026, uvC, null, shade, 1, 1); strip('blend_earth', P, true, -1, 3.4, 0.026, uvC, cityF, shade); }
    }

    // The outlines of the cells marked in `mask` (a cell of the map each), as closed lines [x, z] through the middle of every side, the marked
    // ground on the left.
    _outline(mask) {
        const { nx, nz } = WorldMap, W = Config.world, c = W.cell, w = nx + 1, next = new Map(), out = [], at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : mask[j * nx + i]);
        const side = (a, b) => { if (next.has(a)) next.get(a).push(b); else next.set(a, [b]); };
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
            if (!at(i, j)) continue;
            const k = j * w + i;
            if (!at(i, j - 1)) side(k, k + 1);
            if (!at(i + 1, j)) side(k + 1, k + 1 + w);
            if (!at(i, j + 1)) side(k + 1 + w, k + w);
            if (!at(i - 1, j)) side(k + w, k);
        }
        const X = (k) => W.minX + (k % w) * c, Z = (k) => W.minZ + Math.floor(k / w) * c;
        for (const [first, L] of next) while (L.length) {
            const P = [];
            for (let a = first; next.get(a).length;) { const b = next.get(a).pop(); P.push([(X(a) + X(b)) / 2, (Z(a) + Z(b)) / 2]); a = b; }
            out.push(P);
        }
        return out;
    }

    // Curva larga de uma estrada (nó de 2 pernas com raio): faixa de asfalto em arco (quarto de coroa) entre a entrada e a saída.
    _turn(n, key, y) {
        const sv = n.nbr[0] ? 1 : -1, sh = n.nbr[2] ? 1 : -1, R = n.turnR, w = Math.max(n.wNS, n.wEW);
        const C = { x: n.x + sh * R, z: n.z + sv * R };
        const a0 = Math.atan2(0, -sh), a1 = Math.atan2(-sv, 0);
        let d = a1 - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        const N = 14, pt = (k, r) => { const t = a0 + d * k / N; return [C.x + r * Math.cos(t), C.z + r * Math.sin(t)]; };
        const ro = R + w / 2, ri = R - w / 2;
        for (let k = 0; k < N; k++) {
            let a = pt(k, ro), b = pt(k + 1, ro), c = pt(k, ri), e = pt(k + 1, ri);
            const cross = (e[0] - b[0]) * (a[1] - b[1]) - (e[1] - b[1]) * (a[0] - b[0]);       // orientação de (d,b,a) vista de cima
            if (cross < 0) { [a, b] = [b, a]; [c, e] = [e, c]; }
            const uv = (p) => [p[0] / 4, -p[1] / 4];
            this._batch(key, n.x, n.z).quad([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [e[0], y, e[1]], [0, 1, 0], [uv(a), uv(b), uv(c), uv(e)]);
        }
    }

    // The strips in the middle of the avenues: granite kerb and grass (paved when short).
    _medians() {
        for (const M of CityGrid.medians) for (const T of this._kerb(M.poly, M.foot)) {
            const paved = PolyKit.length(M.axis) < 14;
            this._fill(paved ? 'sidewalk' : 'open_grass', T, Config.city.curbHeight, paved ? this._uvAlong(M.poly) : (x, z) => [x / 4, -z / 4]);
        }
    }

    // CONCRETE BARRIER between the two ways of an expressway (RoadAtlas: the `barrier` strip of its section), in modules of 4 u, from one
    // end of the street to the other. The viaducts and the bridges, up in the air, have theirs in _viaducts and _bridges.
    static BARRIER = { h: 0.82, half: 0.3, module: 4 };
    _barriers() {
        const B = WorldBuilder.BARRIER, P = {}, Q = {};
        for (const e of RoadPlan.edges) {
            if (!e.express || e.layer || !e.sec.mid || e.sec.mid.kind !== 'barrier') continue;
            const end = (n) => (n.round ? n.round.R + 2 : 0), s0 = end(e.a), s1 = e.len - end(e.b), n = Math.max(1, Math.round((s1 - s0) / B.module)), L = (s1 - s0) / n;
            for (let k = 0; k < n; k++) {
                RoadPlan.at(e, s0 + k * L, P); RoadPlan.at(e, s0 + (k + 1) * L, Q);
                const x = (P.x + Q.x) / 2, z = (P.z + Q.z) / 2, len = hypot(Q.x - P.x, Q.z - P.z), tx = (Q.x - P.x) / len, tz = (Q.z - P.z) / len;
                RoadArt.jersey(this._batch('trim', x, z), x, z, tx, tz, len - 0.04);
                this._colliderRot(`barreira_${Math.round(x)}_${Math.round(z)}`, x, z, B.half * 2, len, B.h, Math.atan2(tx, tz));
                const ex = Math.abs(tx) * len / 2 + Math.abs(tz) * B.half, ez = Math.abs(tz) * len / 2 + Math.abs(tx) * B.half;
                CityGrid.addObstacles([{ x0: x - ex, z0: z - ez, x1: x + ex, z1: z + ez, h: B.h, vault: true }]);
            }
        }
    }

    // Túneis (CityGrid._planTunnels): maciço de pedra sobre a pista, com portais de concreto nas duas bocas.
    _tunnels() {
        const rock = [0.42, 0.4, 0.37], rockD = [0.3, 0.28, 0.26], conc = [0.62, 0.61, 0.58], dark = [0.05, 0.05, 0.07], H = 7;
        for (const t of RoadPlan.tunnels || []) {
            if (t.free) { this._tunnelFree(t, H, rock, rockD, conc, dark); continue; }
            const hw = t.w / 2, m = 6.5, v = t.v, cx = v ? t.x0 : (t.x0 + t.x1) / 2, cz = v ? (t.z0 + t.z1) / 2 : t.z0;      // centro da via
            const bx0 = v ? cx - hw - m : t.x0, bx1 = v ? cx + hw + m : t.x1, bz0 = v ? t.z0 : cz - hw - m, bz1 = v ? t.z1 : cz + hw + m;
            const tr = this._batch('xtrim', bx0, bz0), tp = this._batch('open_xrock', bx0, bz0);
            // dentro dele, o maciço some (as paredes ficam com 1 m): vê-se a pista, como uma loja sem o telhado
            RoofCut.add([bx0 - 0.1, bz0 - 0.1, bx1 + 0.1, bz1 + 0.1], [bx0, bz0, bx1, bz1], 1.0, 4.6);
            // dois "ombros" de pedra (laterais da pista) e a laje do teto
            if (v) { tr.solid(bx0, bz0, cx - hw, bz1, 0.1, H, rock); tr.solid(cx + hw, bz0, bx1, bz1, 0.1, H, rock); }
            else { tr.solid(bx0, bz0, bx1, cz - hw, 0.1, H, rock); tr.solid(bx0, cz + hw, bx1, bz1, 0.1, H, rock); }
            tr.solid(bx0, bz0, bx1, bz1, 4.6, H + 0.4, rockD);
            tp.top(bx0, bz0, bx1, bz1, H + 0.42, (x, z) => [x / 4, -z / 4]);                                                   // textura de pedra no topo
            // portais: pilares + viga de concreto e faixa escura (a boca)
            for (const end of [0, 1]) {
                if (v) { const z = end ? bz1 - 1.6 : bz0, z2 = z + 1.6; tr.solid(bx0, z, bx1, z2, 0.1, H + 0.5, conc); tr.solid(cx - hw, z - (end ? 0 : 0), cx + hw, z2, 0.1, 4.6, dark); }
                else { const x = end ? bx1 - 1.6 : bx0, x2 = x + 1.6; tr.solid(x, bz0, x2, bz1, 0.1, H + 0.5, conc); tr.solid(x, cz - hw, x2, cz + hw, 0.1, 4.6, dark); }
            }
            // sólidos a pé: as laterais de pedra (a pista continua passável)
            if (v) { CityGrid.addObstacles([{ x0: bx0, z0: bz0, x1: cx - hw, z1: bz1, h: H }, { x0: cx + hw, z0: bz0, x1: bx1, z1: bz1, h: H }]); }
            else { CityGrid.addObstacles([{ x0: bx0, z0: bz0, x1: bx1, z1: cz - hw, h: H }, { x0: bx0, z0: cz + hw, x1: bx1, z1: bz1, h: H }]); }
            // colisão dos carros: as duas paredes laterais (a física não vê as obstacles)
            if (v) { this._collider('tun_l', bx0, bz0, cx - hw, bz1, 6); this._collider('tun_r', cx + hw, bz0, bx1, bz1, 6); }
            else { this._collider('tun_l', bx0, bz0, bx1, cz - hw, 6); this._collider('tun_r', bx0, cz + hw, bx1, bz1, 6); }
        }
    }

    // Túnel numa via livre (curva): o maciço vai em gomos de ~4 u ao longo do eixo — ombros de pedra dos dois lados, laje do teto com
    // a textura de pedra por cima, portais nas bocas; sólidos a pé (caixas por gomo) e paredes para os carros (colisores girados).
    _tunnelFree(t, H, rock, rockD, conc, dark) {
        const hw = t.w / 2, m = 6.5, P = t.pts, n = P.length, x0 = t.x0, z0 = t.z0;
        const tr = this._batch('xtrim', x0, z0), tp = this._batch('open_xrock', x0, z0), up = [0, 1, 0], uv = (p) => [p[0] / 4, -p[2] / 4];
        const obs = [], y = H + 0.42, W2 = hw + m;
        const xs = P.map((p) => p[0]), zs = P.map((p) => p[1]);
        RoofCut.add([Math.min(...xs) - W2 - 0.2, Math.min(...zs) - W2 - 0.2, Math.max(...xs) + W2 + 0.2, Math.max(...zs) + W2 + 0.2], { pts: P, r: hw + 0.6 }, 1.0, 4.6);
        const NRM = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });      // normal média no vértice (sem fresta nas curvas)
        for (let i = 0; i + 1 < n; i++) {
            const p = P[i], q = P[i + 1];
            this._obox(tr, p, q, hw, hw + m, 0.1, H, rock); this._obox(tr, p, q, -hw - m, -hw, 0.1, H, rock);
            this._obox(tr, p, q, -hw - m, hw + m, 4.6, H + 0.4, rockD);
            const dx = q[0] - p[0], dz = q[1] - p[1], L = hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L, [an, az] = NRM[i], [bn, bz] = NRM[i + 1];
            const A = [p[0] - an * W2, y, p[1] - az * W2], B = [p[0] + an * W2, y, p[1] + az * W2], Cq = [q[0] + bn * W2, y, q[1] + bz * W2], D = [q[0] - bn * W2, y, q[1] - bz * W2];
            tp.tri(A, B, Cq, up, [uv(A), uv(B), uv(Cq)]); tp.tri(A, Cq, D, up, [uv(A), uv(Cq), uv(D)]);
            for (const s of [1, -1]) {                                                 // ombros: caixa a pé e parede para os carros
                const l = s * (hw + m / 2), cx = (p[0] + q[0]) / 2 + nx * l, cz = (p[1] + q[1]) / 2 + nz * l, r = m / 2;
                obs.push({ x0: Math.min(p[0], q[0]) + nx * l - r, z0: Math.min(p[1], q[1]) + nz * l - r, x1: Math.max(p[0], q[0]) + nx * l + r, z1: Math.max(p[1], q[1]) + nz * l + r, h: H });
                this._colliderRot('tun_' + (s > 0 ? 'l' : 'r'), cx, cz, m, L + 0.6, 6, Math.atan2(dx / L, dz / L));
            }
        }
        CityGrid.addObstacles(obs);
        // portais: viga de concreto atravessada e a boca escura, nas duas pontas
        for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
            const p = P[i], q = P[j], dx = q[0] - p[0], dz = q[1] - p[1], L = hypot(dx, dz) || 1, e = [p[0] + dx / L * 1.6, p[1] + dz / L * 1.6];
            this._obox(tr, p, e, -hw - m, hw + m, 0.1, H + 0.5, conc);
            this._obox(tr, p, e, -hw, hw, 0.1, 4.6, dark);
        }
    }

    // Caixa orientada ao longo de p→q ([x, z]), entre as distâncias laterais l0..l1 (pela normal à esquerda), de y0 a y1, cor sólida.
    _obox(bt, p, q, l0, l1, y0, y1, col) {
        const dx = q[0] - p[0], dz = q[1] - p[1], L = hypot(dx, dz) || 1, ux = dx / L, uz = dz / L, nx = -uz, nz = ux, z3 = [[0, 0], [0, 0], [0, 0]];
        const V = (b, l, y) => [b[0] + nx * l, y, b[1] + nz * l];
        const A0 = V(p, l0, y1), A1 = V(p, l1, y1), B0 = V(q, l0, y1), B1 = V(q, l1, y1), a0 = V(p, l0, y0), a1 = V(p, l1, y0), b0 = V(q, l0, y0), b1 = V(q, l1, y0);
        const face = (a, b, c, d, n) => { bt.tri(a, b, c, n, z3, col); bt.tri(a, c, d, n, z3, col); };
        face(A0, A1, B1, B0, [0, 1, 0]);
        face(A0, B0, b0, a0, [-nx, 0, -nz]); face(A1, B1, b1, a1, [nx, 0, nz]);
        face(A0, A1, a1, a0, [-ux, 0, -uz]); face(B0, B1, b1, b0, [ux, 0, uz]);
    }

    // Colisor estático girado (rotY em torno de y; sx = largura no x local, sz = comprimento no z local).
    _colliderRot(name, cx, cz, sx, sz, h, rotY, mask = 0) {
        this.colliders.push({ name, x: cx, z: cz, rotY, sx, sy: h, sz, mask });
    }

    // THE VIADUCTS: deck, parapets, the barrier in the middle, pillars. The deck starts where the street ends and climbs (RoadPlan.elevAt);
    // while there is no room to walk under it (RoadPlan.deckFoot), the ramp is solid, with walls on the sides. The physics is flat: from
    // 2.2 u of height on, the cars up there are on layer 1 (Vehicle) and only see the parapets of that layer.
    _viaducts() {
        const conc = [0.6, 0.6, 0.58], rail = [0.68, 0.68, 0.66], dark = [0.25, 0.26, 0.29], STEP = 4, { slab: SLAB, clear: CLEAR } = RoadPlan.DECK;
        for (const e of RoadPlan.viaducts || []) {
            if (!e.v) continue;
            const { foot, side: out } = RoadPlan.deckFoot(e), hw = e.w / 2, xk = e.a.x, z0 = e.a.z, z1 = e.b.z, fa = z0 + foot, fb = z1 - foot;
            const elev = (z) => RoadPlan.rampH(e, z - z0), yAt = (z) => elev(z) + 0.02;
            // Quem passa por baixo vê sumir o trecho do tabuleiro em cima dele (trechos de 12 u, ativados a até 9 u): pista, viga,
            // muretas e cabeçote do pilar; o pilar fica. Nas rampas, baixas demais para passar por baixo, nada some.
            for (let zs = z0; zs < z1 - 0.01; zs += 12) {
                const ze = Math.min(z1, zs + 12), yc = Math.min(yAt(zs), yAt(ze)) - 1.6;
                if (yc > CLEAR) RoofCut.add([xk - out - 0.2, zs, xk + out + 0.2, ze], [xk - out - 1.2, zs - 9, xk + out + 1.2, ze + 9], yc, yc);
            }
            for (let z = z0; z < z1 - 0.01;) {
                let zb = Math.min(z1, z + STEP, ...[fa, fb].filter((f) => f > z + 0.01));
                while (zb < z1 - 0.01 && elev(z) === e.elev && elev(Math.min(z1, zb + STEP)) === e.elev && zb - z < 48) zb = Math.min(z1, zb + STEP);      // (the level part: longer pieces)
                const ya = yAt(z), yb = yAt(zb), tr = this._batch('xtrim', xk, z), solid = zb < fa + 0.01 || z > fb - 0.01;
                this._batch('xroad', xk, z).quad([xk - hw, yb, zb], [xk + hw, yb, zb], [xk - hw, ya, z], [xk + hw, ya, z], [0, 1, 0], [[(xk - hw) / 4, -zb / 4], [(xk + hw) / 4, -zb / 4], [(xk - hw) / 4, -z / 4], [(xk + hw) / 4, -z / 4]]);
                this._beam(tr, true, z, zb, xk - out, xk + out, solid ? 0 : ya - SLAB, ya - 0.05, solid ? 0 : yb - SLAB, yb - 0.05, conc);
                for (const s of [-1, 1]) this._beam(tr, true, z, zb, xk + (s < 0 ? -out : hw), xk + (s < 0 ? -hw : out), ya - 0.06, ya + 0.9, yb - 0.06, yb + 0.9, rail);
                this._deckBarrier(tr, [xk, ya, z], [xk, yb, zb], rail);
                z = zb;
            }
            // Pilares a cada 28 u onde o tabuleiro já está alto.
            for (let zp = z0 + 14; zp < z1 - 8; zp += 28) {
                const z = [0, 4, -4, 8, -8, 12].map((d) => zp + d).find((q) => !RoadPlan.onAsphalt(xk + 7, q, 1.2) && !RoadPlan.onAsphalt(xk - 7, q, 1.2)) || zp, y = yAt(z) - SLAB;      // (fora da rua que passa por baixo)
                if (y < CLEAR + 0.4) continue;
                const tr = this._batch('xtrim', xk, z);
                tr.solid(xk - 0.9, z - 0.9, xk + 0.9, z + 0.9, 0, y - 0.6, dark);
                tr.solid(xk - hw + 0.6, z - 0.9, xk + hw - 0.6, z + 0.9, y - 0.6, y, conc);                                   // cabeçote do pilar
                CityGrid.addObstacles([{ x0: xk - 0.9, z0: z - 0.9, x1: xk + 0.9, z1: z + 0.9, h: y }]);
                this._collider('via_pil', xk - 0.9, z - 0.9, xk + 0.9, z + 0.9, y);
            }
            // The walls of the solid foot stand on the ground: one on each side, the barrier, and one across, under the deck. From where
            // the cars change layer on, the parapets and the barrier are only for who is up there.
            const high = 2.2 / e.elev * e.ramp - 2.5;
            for (const [za, zb, across] of [[z0, fa, fa - 0.3], [fb, z1, fb]]) {
                const W = [[xk - out, za, xk - hw, zb], [xk + hw, za, xk + out, zb], [xk - 0.3, za, xk + 0.3, zb], [xk - out, across, xk + out, across + 0.3]];
                for (const [x0, a, x1, b] of W) { CityGrid.addObstacles([{ x0, z0: a, x1, z1: b, h: 1.2 }]); this._collider('via_foot', x0, a, x1, b, 1.2); }
            }
            for (const [x0, x1] of [[xk - out, xk - hw], [xk - 0.3, xk + 0.3], [xk + hw, xk + out]]) this._collider('via_rail', x0, z0 + high, x1, z1 - high, 1.0, 2);
        }
    }

    // A box along the x axis (alongZ: the z axis) from a to b, between `lo` and `hi` across it, with the bottom and the top inclined: heights
    // A0 to A1 at a, B0 to B1 at b.
    _beam(bt, alongZ, a, b, lo, hi, A0, A1, B0, B1, col) {
        const uv = [[0, 0], [0, 0], [0, 0], [0, 0]];
        const face = (A, B, C, D, n) => {
            if (!alongZ) { bt.quad(A, B, C, D, n, uv, col); return; }
            const T = ([l, y, c]) => [c, y, l];                                              // (the mirror image: left and right change places)
            bt.quad(T(B), T(A), T(D), T(C), T(n), uv, col);
        };
        face([a, A1, hi], [b, B1, hi], [a, A1, lo], [b, B1, lo], [0, 1, 0]);
        face([a, A0, lo], [b, B0, lo], [a, A0, hi], [b, B0, hi], [0, -1, 0]);
        face([b, B1, hi], [a, A1, hi], [b, B0, hi], [a, A0, hi], [0, 0, 1]);
        face([a, A1, lo], [b, B1, lo], [a, A0, lo], [b, B0, lo], [0, 0, -1]);
        face([b, B1, lo], [b, B1, hi], [b, B0, lo], [b, B0, hi], [1, 0, 0]);
        face([a, A1, hi], [a, A1, lo], [a, A0, hi], [a, A0, lo], [-1, 0, 0]);
    }

    // One module of the concrete barrier on a deck, from p to q ([x, y, z], along x or z): the foot and the narrow top follow the ramp.
    _deckBarrier(bt, p, q, col) {
        const alongX = Math.abs(q[0] - p[0]) > Math.abs(q[2] - p[2]), at = (o, l, h) => (alongX ? [o[0], o[1] + h, o[2] + l] : [o[0] + l, o[1] + h, o[2]]), z3 = [[0, 0], [0, 0], [0, 0]];
        const shape = [[-0.3, 0], [-0.3, 0.09], [-0.13, 0.34], [-0.09, 0.82], [0.09, 0.82], [0.13, 0.34], [0.3, 0.09], [0.3, 0]];
        for (let k = 0; k + 1 < shape.length; k++) {
            const [l0, h0] = shape[k], [l1, h1] = shape[k + 1], d = hypot(l1 - l0, h1 - h0), side = -(h1 - h0) / d, up = (l1 - l0) / d, N = alongX ? [0, up, side] : [side, up, 0];
            const a = at(p, l0, h0), b = at(q, l0, h0), c = at(q, l1, h1), e = at(p, l1, h1);
            bt.tri(a, b, c, N, z3, col); bt.tri(a, c, e, N, z3, col);
        }
    }

    // As PONTES: tabuleiro de asfalto com calçada de 3 u de cada lado, mureta de concreto e pilares na água. O tabuleiro fica NO ALTO
    // (Relief.deck / RoadPlan.bridgeH): rente ao chão na cabeceira em terra, sobe em rampa a partir de onde a água começa e fica a
    // BRIDGE_H u no vão — barcos e quem nada passam por baixo. A física segue plana: quem anda em cima é desenhado na altura do tabuleiro
    // pelo relevo (Relief.at soma o tabuleiro); quem está embaixo (Player.underBridge, barco) fica no terreno (Relief.ground).
    // Por baixo: a laje (viga de 1,1 m) e as muretas descendo até o fundo dela (a borda do tabuleiro vista de lado), pilares na água.
    // Quem nada ou navega por baixo vê sumir o vão em cima dele (RoofCut nos 'b…').
    // Mureta: obstáculo pulável (cai na água) que quem está na água atravessa por baixo; na física, camada 8 (barco não bate).
    _bridges() {
        const h = 0.22, SLAB = 1.1, END = 3;                                               // END: the barrier in the middle stops short of the junctions
        const conc = [0.62, 0.62, 0.6], under = [0.42, 0.42, 0.41], dark = [0.2, 0.22, 0.26], paint = [0.78, 0.62, 0.18];
        const uv0 = [[0, 0], [0, 0], [0, 0], [0, 0]];
        // caixa com o fundo e o topo inclinados ao longo de x (A0/A1 em x = a; B0/B1 em x = b)
        const sbox = (bt, a, b, z0, z1, A0, A1, B0, B1, col) => {
            bt.quad([a, A1, z1], [b, B1, z1], [a, A1, z0], [b, B1, z0], [0, 1, 0], uv0, col);
            bt.quad([a, A0, z0], [b, B0, z0], [a, A0, z1], [b, B0, z1], [0, -1, 0], uv0, col);
            bt.quad([b, B1, z1], [a, A1, z1], [b, B0, z1], [a, A0, z1], [0, 0, 1], uv0, col);
            bt.quad([a, A1, z0], [b, B1, z0], [a, A0, z0], [b, B0, z0], [0, 0, -1], uv0, col);
            bt.quad([b, B1, z0], [b, B1, z1], [b, B0, z0], [b, B0, z1], [1, 0, 0], uv0, col);
            bt.quad([a, A1, z1], [a, A1, z0], [a, A0, z1], [a, A0, z0], [-1, 0, 0], uv0, col);
        };
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'bridge') continue;
            const hw = e.w / 2, SW = CityGrid.BRIDGE_WALK;
            if (e.v) continue;                                                            // (as pontes do plano são todas L-O)
            const x0 = e.a.x + e.cutA, x1 = e.b.x - e.cutB;
            const from = (s) => e.a.x + e.walk[0][s > 0 ? 0 : 1], to = (s) => e.b.x - e.walk[1][s > 0 ? 0 : 1];      // (the sidewalks and their parapets, on the side s: north 1, south -1)
            const zm = e.a.z, yAt = (x) => (typeof Relief !== 'undefined' ? Relief.deck(x, zm) : 0) + h;
            const zw = hw + SW + 0.6;
            for (let xs = x0; xs < x1 - 0.01; xs += 12) {
                const xe = Math.min(x1, xs + 12);
                RoofCut.add([xs, zm - zw, xe, zm + zw], [xs - 9, zm - zw - 0.5, xe + 9, zm + zw + 0.5], h - 0.06, h - 0.06);
            }
            // em pedaços de 4 u (as rampas inclinadas; no vão, retos) — pista, calçadas, laje e muretas
            const flat = (p, q) => Math.abs(yAt(p) - yAt(q)) < 1e-4 && Math.abs(yAt((p + q) / 2) - yAt(p)) < 1e-4;
            for (let a = x0; a < x1 - 0.01;) {
                let b = Math.min(x1, a + 4);
                while (b < x1 - 0.01 && flat(a, Math.min(x1, b + 4)) && b - a < 48) b = Math.min(x1, b + 4);      // (trecho plano: peças maiores)
                const ya = yAt(a), yb = yAt(b);
                const road = this._batch('broad', a, zm), uvR = (x, z) => [x / 4, -z / 4];
                road.quad([a, ya, zm + hw], [b, yb, zm + hw], [a, ya, zm - hw], [b, yb, zm - hw], [0, 1, 0], [uvR(a, zm + hw), uvR(b, zm + hw), uvR(a, zm - hw), uvR(b, zm - hw)]);
                for (const s of [-1, 1]) {
                    const za = s < 0 ? zm - hw - SW : zm + hw, zb = s < 0 ? zm - hw : zm + hw + SW, uvS = (x, z) => [x / 4, z / 4], p = Math.max(a, from(s)), q = Math.min(b, to(s)), yp = yAt(p) + 0.02, yq = yAt(q) + 0.02;
                    if (q > p + 0.01) this._batch('bsidewalk', a, zm).quad([p, yp, zb], [q, yq, zb], [p, yp, za], [q, yq, za], [0, 1, 0], [uvS(p, zb), uvS(q, zb), uvS(p, za), uvS(q, za)]);
                }
                const tr = this._batch('btrim', a, zm);
                sbox(tr, a, b, zm - hw - SW, zm + hw + SW, ya - SLAB, ya - 0.04, yb - SLAB, yb - 0.04, under);                  // laje
                for (const s of [-1, 1]) {
                    const zc = zm + s * (hw + SW + 0.2), p = Math.max(a, from(s)), q = Math.min(b, to(s)), yp = yAt(p), yq = yAt(q);
                    if (q < p + 0.01) continue;
                    sbox(tr, p, q, zc - 0.2, zc + 0.2, yp - SLAB - 0.05, yp + 1.0, yq - SLAB - 0.05, yq + 1.0, conc);          // mureta (e a borda da laje)
                    sbox(tr, p, q, zc - 0.21, zc + 0.21, yp + 0.95, yp + 1.02, yq + 0.95, yq + 1.02, paint);
                }
                const p = Math.max(a, x0 + END), q = Math.min(b, x1 - END);
                if (q > p + 0.01) this._deckBarrier(tr, [p, yAt(p), zm], [q, yAt(q), zm], conc);
                a = b;
            }
            // Pilares (escuros) saindo da água, a cada 40 u, até o fundo da laje (com o cabeçote atravessado sob ela).
            for (let x = x0 + 20; x < x1 - 10; x += 40) {
                const y = yAt(x) - SLAB;
                if (y < -0.5) continue;
                const tr = this._batch('btrim', x, zm);
                for (const s of [-1, 1]) tr.solid(x - 1.2, zm + s * (hw + SW - 1) - 1.2, x + 1.2, zm + s * (hw + SW - 1) + 1.2, -2, y, dark);
                if (y > 1.2) tr.solid(x - 1.0, zm - hw - SW + 0.3, x + 1.0, zm + hw + SW - 0.3, y - 0.8, y, dark);              // cabeçote
            }
            // Colisão: muretas viram sólidos (a pé e de carro).
            for (const s of [-1, 0, 1]) {                                                 // (0: a barreira do meio)
                const zc = zm + s * (hw + SW + 0.2), xa = s ? from(s) : x0 + END, xb = s ? to(s) : x1 - END;
                // vault: dá para pular na água (Game._tryVault). bridgeRail: quem está NA ÁGUA passa por baixo (MapGeo.resolveCircle).
                const r = { x0: xa, z0: zc - 0.25, x1: xb, z1: zc + 0.25, h: 1.0, vault: true, kind: 'bridgeRail', bridgeRail: true };
                CityGrid.addObstacles([r]);
                this._collider(`bridge_${zm}_${s}`, r.x0, r.z0, r.x1, r.z1, 1.2, 8);      // (camada 8: carro bate, barco passa por baixo — Boat._setLayer)
            }
        }
    }

    // Postes de semáforo nas esquinas de cada cruzamento com sinal (as luzes são brilhos do TrafficSignals).
    _signalPoles() {
        // (o semáforo em GLB: SignalProps monta quando o modelo chegar — game._preload; sem ele, o desenho de antes nas mesmas malhas)
        if (typeof PropGLB !== 'undefined' && PropGLB.on && typeof SignalProps !== 'undefined') {
            this.signalProps = new SignalProps(this);
            for (const inter of CityGrid.intersections) for (const p of inter.poles) this.signalProps.add(p);
            if (PropGLB.has('semaforo')) this.signalProps.build();
            return;
        }
        for (const inter of CityGrid.intersections) {
            const trim = this._batch('trim', inter.x, inter.z);
            for (const p of inter.poles) {                                                // (poste, braço projetado, caixas: art/StreetFurniture)
                // relevo: o poste inteiro RÍGIDO na altura do pé (o braço de ~5 m entortava acompanhando a ladeira e a caixa da lente saía
                // torta e solta das luzes — TrafficSignals corrige a altura dos brilhos pela mesma conta)
                MeshBatch.anchor = typeof Relief !== 'undefined' && Relief.on ? { h: Relief.at(p.x, p.z) } : null;
                StreetFurniture.signal(trim, p);
            }
            MeshBatch.anchor = null;
        }
    }

    // ------------------------------------------------------------- quarteirões
    // THE GROUND OF THE CITY, one material per place: every block is a kerb (granite, with a concrete gutter at its foot), the sidewalk
    // and what is inside it (CityGrid.groundOf); streets that border no block get a strip of sidewalk (CityGrid._edgeWalks). Nothing lies
    // over anything else, except the asphalt of `_kerbFoot`, under the streets, where a rounded corner leaves an opening.
    static KERB = { top: 0.17, gutter: 0.34, reach: 3.4 };
    _blocks() {
        const h = Config.city.curbHeight, plain = WorldBuilder.WORN.plain, uvW = (x, z) => [x / 4, -z / 4];
        for (const st of CityGrid.perimeterStrips) this._edgeWalk(st, h);
        for (const P of CityGrid.slivers) for (const T of this._kerb(P)) this._fill('sidewalk', T, h, this._uvAlong(P));
        for (const C of CityGrid.bridgeCorners) { this._kerbFoot(C.kerb, false); this._kerbFace(C.poly, true); this._fill('sidewalk', C.poly, h, uvW); }
        for (const P of CityGrid.gaps) this._fill('asphalt', P, 0.012, uvW, plain);
        for (const P of CityGrid.cornerCuts) this._fill('asphalt_low', P, 0.012, uvW, plain);
        for (const blk of CityGrid.blocks) {
            if (blk.organic) continue;                                                 // favela: chão e becos à parte (_favela)
            const G = CityGrid.groundOf(blk), uv = this._uvAlong(G.kerb);
            if (!blk.sw) { this._kerbFace(G.kerb, true); this._fill(G.inside, G.kerb, h, uv); continue; }
            for (const T of this._kerb(G.kerb)) {
                const rooms = G.rooms.filter((R) => PolyKit.contains(T, R[0][0], R[0][1]));
                this._fill(G.walk, PolyKit.ring(T, rooms), h, uv);
                for (const R of rooms) this._fill(G.inside, R, h, uv);
            }
        }
    }

    // The sidewalk of a street that borders no block, in bands along the kerb: the granite, on the sea front the service strip and the
    // cycleway (red asphalt between two thin kerbs, with its broken line), and the pavement.
    static CYCLE = { rim: 0.12, line: 0.05, dash: [1, 2] };
    _edgeWalk(st, h) {
        const top = WorldBuilder.KERB.top, B = WorldBuilder.CYCLE, Q = PolyKit.sample(st.inner, Infinity, false), n = Q.length, S = [0];
        for (let i = 1; i < n; i++) S.push(S[i - 1] + hypot(Q[i].x - Q[i - 1].x, Q[i].z - Q[i - 1].z));
        const wide = st.outer.map((p, i) => hypot(p[0] - st.inner[i][0], p[1] - st.inner[i][1])), at = (i, d) => [st.inner[i][0] + (st.outer[i][0] - st.inner[i][0]) * d / wide[i], st.inner[i][1] + (st.outer[i][1] - st.inner[i][1]) * d / wide[i]];
        // one band from d0 to d1 u from the kerb (each one a width, or one per end of the stretch)
        const band = (key, i, d0, d1) => {
            const [a0, b0] = [].concat(d0, d0), [a1, b1] = [].concat(d1, d1).slice(-2);
            this._quad(key, at(i, a0), at(i + 1, b0), at(i + 1, b1), at(i, a1), h, [[S[i] / 4, a0 / 4], [S[i + 1] / 4, b0 / 4], [S[i + 1] / 4, b1 / 4], [S[i] / 4, a1 / 4]]);
        };
        this._kerbFoot(st.inner, false); this._kerbFace(st.inner);
        for (let i = 0; i + 1 < n; i++) {
            const bike = st.bike[i] && st.bike[i + 1], far = [wide[i], wide[i + 1]];
            band('curb', i, 0, top);
            if (!bike) { band(st.paving[i], i, top, far); continue; }
            band('sidewalk_portuguesa', i, top, bike[0] - B.rim);
            band('curb', i, bike[0] - B.rim, bike[0]);
            band('sidewalk_cycle', i, ...bike);
            band('curb', i, bike[1], bike[1] + B.rim);
            band(st.paving[i], i, bike[1] + B.rim, far);
        }
        this._cycleLine(st, S, at, h);
        for (const L of [st.outer.slice().reverse(), [st.outer[0], st.inner[0]], [st.inner[n - 1], st.outer[n - 1]]]) this._kerbFace(L);      // (the other three sides, down to the open ground)
    }
    // The broken yellow line down the middle of a cycleway.
    _cycleLine(st, S, at, h) {
        const { line, dash: [mark, gap] } = WorldBuilder.CYCLE, yellow = [0.72, 0.58, 0.26], y = h + 0.012, uv = [[0, 0], [0, 0], [0, 0], [0, 0]];
        for (let i = 0; i + 1 < S.length; i++) {
            const bike = st.bike[i] && st.bike[i + 1], len = S[i + 1] - S[i];
            if (!bike || len < 1e-3) continue;
            const m = (bike[0] + bike[1]) / 2, p = [at(i, m - line), at(i, m + line)], q = [at(i + 1, m - line), at(i + 1, m + line)], on = (k, t) => [p[k][0] + (q[k][0] - p[k][0]) * t, p[k][1] + (q[k][1] - p[k][1]) * t];
            for (let s = Math.floor(S[i] / (mark + gap)) * (mark + gap); s < S[i + 1]; s += mark + gap) {
                const a = Math.max(0, (s - S[i]) / len), b = Math.min(1, (s + mark - S[i]) / len);
                if (b > a) this._quad('trimpaint', on(0, a), on(0, b), on(1, b), on(1, a), y, uv, yellow);
            }
        }
    }

    // A polygon of ground at height y, in the batch of its centre; `tone`: how much of the colour of the material (the asphalt: WORN).
    _fill(key, P, y, uv, tone = 1) {
        const [cx, cz] = CityGrid._areaCentroid(P);
        this._batch(key, cx, cz).ground(P, PolyKit.triangulate(P), y, uv, tone);
    }
    _quad(key, a, b, c, d, y, uv, col) {
        const [A, B, C, D] = [a, b, c, d].map((p) => [p[0], y, p[1]]), up = [0, 1, 0];
        // (seen from above: the first two corners from left to right, then the two below them)
        if (PolyKit.area([a, b, c, d]) < 0) this._batch(key, a[0], a[1]).quad(A, B, D, C, up, [uv[0], uv[1], uv[3], uv[2]], col);
        else this._batch(key, a[0], a[1]).quad(B, A, C, D, up, [uv[1], uv[0], uv[2], uv[3]], col);
    }
    // Ground texture (4 u tile) laid square to the longest side of the outline: the joints of the paving follow the street.
    _uvAlong(P) {
        let best = 0, c = 1, s = 0;
        P.forEach((a, i) => { const b = P[(i + 1) % P.length], l = hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; c = (b[0] - a[0]) / l; s = (b[1] - a[1]) / l; } });
        return (x, z) => [(x * c + z * s) / 4, (z * c - x * s) / 4];
    }

    // Kerb around a block: foot, face and granite top. Returns what is left inside it (one outline; more in a block with a narrow waist).
    // `foot`: the only side with a road at its foot (the rest of the block is up against another one).
    _kerb(P, foot = null) {
        this._kerbFoot(foot || P, !foot);
        this._kerbFace(P, true);
        const top = WorldBuilder.KERB.top, uv = (s, d) => [s / 4, d / 4], h = Config.city.curbHeight;
        // (a finger under the sidewalk: LAYER draws the sidewalk over it, and no gap shows where the two are cut in different places)
        this._rows('curb', this._along(P, true).map(({ q, s }) => [{ p: [q.x + q.nx * (top + 0.02), h, q.z + q.nz * (top + 0.02)], uv: uv(s, top), tone: 1 }, { p: [q.x, h, q.z], uv: uv(s, 0), tone: 1 }]));
        return PolyKit.inset(P, top);
    }
    // The points of a line, each with its distance from the start; closed: back to the first one.
    _along(L, closed) {
        const Q = PolyKit.sample(L, Infinity, closed), out = [{ q: Q[0], s: 0 }];
        for (let i = 1; i < Q.length + (closed ? 1 : 0); i++) { const q = Q[i % Q.length], a = out[out.length - 1], l = hypot(q.x - a.q.x, q.z - a.q.z); if (l > 1e-4) out.push({ q, s: a.s + l }); }
        return out;
    }
    // At the foot of a kerb (a line with the block on its left): the concrete gutter and, where the streets do not reach it (rounded corners,
    // the outside of a bend), asphalt out to `reach`, under them.
    _kerbFoot(L, closed) {
        const K = WorldBuilder.KERB, plain = WorldBuilder.WORN.plain, Q = this._along(L, closed), at = (q, d) => [q.x - q.nx * d, q.z - q.nz * d];
        const open = (q) => [0.35, 1.3, 2.3, 3.1].some((d) => { const [x, z] = at(q, d); return !RoadPlan.onAsphalt(x, z, 0.02); });
        const gutter = ({ q, s }) => [0, K.gutter].map((d) => { const [x, z] = at(q, d); return { p: [x, 0.026, z], uv: [s / 4, 0.02 + (K.gutter - d) / 4], tone: 1 }; });
        const street = ({ q }) => [0, K.reach].map((d) => { const [x, z] = at(q, d); return { p: [x, 0.012, z], uv: [x / 4, -z / 4], tone: plain }; });
        this._rows('gutter', Q.map(gutter));
        const bare = Q.map(({ q }) => open(q)), half = (a, b) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, nx: (a.nx + b.nx) / 2, nz: (a.nz + b.nz) / 2 });
        let run = [];
        for (let i = 0; i + 1 < Q.length; i++) {
            if (bare[i] || bare[i + 1] || open(half(Q[i].q, Q[i + 1].q))) { if (!run.length) run.push(street(Q[i])); run.push(street(Q[i + 1])); }
            else { this._rows('asphalt_low', run); run = []; }
        }
        this._rows('asphalt_low', run);
    }
    // The upright face of a kerb: one wall per segment of the line, looking away from the block (on its left).
    _kerbFace(L, closed = false) {
        const h = Config.city.curbHeight, n = L.length;
        let s = 0;
        for (let i = 0; i < (closed ? n : n - 1); i++) {
            const p = L[i], q = L[(i + 1) % n], dx = q[0] - p[0], dz = q[1] - p[1], l = hypot(dx, dz);
            if (l < 1e-3) continue;
            this._batch('curb', p[0], p[1]).quad([p[0], h, p[1]], [q[0], h, q[1]], [p[0], 0, p[1]], [q[0], 0, q[1]], [dz / l, 0, -dx / l], [[s / 4, h / 4], [(s + l) / 4, h / 4], [s / 4, 0], [(s + l) / 4, 0]]);
            s += l;
        }
    }

    // ----------------------------------------------------------------- prédios
    _buildings() {
        const hexTrim = [0.66, 0.64, 0.61];
        const hvac = [0.62, 0.65, 0.68];
        const rng = Pixel.rng(2024);

        for (const blk of CityGrid.blocks.concat(CityGrid.extraBlocks || [])) {
            for (const lot of blk.lots) {
                if (lot.safehouse) continue;           // a safe house tem construção própria (world/HouseView.js)
                const { x0, z0, x1, z1, height: H } = lot;
                MeshBatch.anchor = WorldBuilder.lotAnchor(lot);       // (relevo: o prédio fica NIVELADO no morro, rígido — MeshBatch)
                this._footing(x0, z0, x1, z1, MeshBatch.anchor, this._batch('trim', x0, z0));      // (e, do lado de baixo, sobre pilares)
                const so = rng() * 6, ro = rng();     // desloca padrões p/ quebrar repetição.
                const trim = this._batch('trim', x0, z0);

                // Paredes: u = distância/6 (2 baias), v = (H - y)/6 (2 andares). Mais um deslocamento INTEIRO por prédio e por lado (o
                // desenho é o mesmo, o ladrilho repete): a célula de cada janela na UV vira o sorteio da luz dela à noite (WindowLights).
                // Em polígonos (render/Walls3D.js): a UV é a grade das janelas (baia e andar) e a cor do vértice, a tinta do prédio.
                const ku = Math.floor(Pixel.hash(Math.round(x0 * 4), Math.round(z0 * 4), 911) * 509), kv = Math.floor(Pixel.hash(Math.round(z0 * 4), Math.round(x0 * 4), 913) * 251);
                if (typeof Walls3D !== 'undefined' && Walls3D.on) {
                    this._batch('walls_' + (Config.perf.minimal ? Walls3D.minKey(lot.facade) : lot.facade), x0, z0).walls(x0, z0, x1, z1, 0, H, Walls3D.uv(lot), Walls3D.colorOf(lot));      // (Mínimo: estilos irmãos num material só)
                    Walls3D.add(lot, MeshBatch.anchor ? MeshBatch.anchor.h : 0);
                } else this._batch('walls_' + lot.facade, x0, z0).walls(x0, z0, x1, z1, 0, H,
                    (s, y, f) => [(s + so) / 6 + ku + WorldBuilder.FACE_U[f], (H - y) / 6 + kv]);
                if (Config.light.contactAO !== false) this._contactAO(lot, blk);

                // Telhado: em polígonos (render/Roofs3D.js — o relevo, as peças e o nível de detalhe) ou o ladrilho de 8 u da textura.
                if (lot.casa) this._hip(lot, H, trim, this._batch('roof_clay', x0, z0));      // CASA do bairro: telhado de 4 águas de telha
                else if (typeof Roofs3D !== 'undefined' && Roofs3D.on) Roofs3D.add(lot, H + (MeshBatch.anchor ? MeshBatch.anchor.h : 0), blk.district === 'favela');
                else this._batch('roof_' + lot.roof, x0, z0).top(x0, z0, x1, z1, H,
                    (x, z) => [x / 8 + ro, -z / 8 + ro]);

                // Platibanda (parapeito de 0,5u). Na favela: só nas lajes de concreto (e mais baixa); zinco e lona não têm.
                const fav = blk.district === 'favela', pitched = (TileFactory.roofStyles[lot.roof] || {}).kind === 'tile' && (blk.virtual || blk.district === 'serra');      // (casa de telha no campo e nos bairros: sem platibanda nem máquinas)
                const t = fav ? 0.3 : 0.45, ph = fav ? 0.35 : 0.5;
                if (lot.casa) { /* (o telhado de 4 águas cobre o topo: sem platibanda) */ }
                else if ((!fav && !pitched) || lot.roof.startsWith('slab') || lot.roof.startsWith('laje')) {
                    const pc = fav ? [0.58, 0.55, 0.5] : hexTrim, L = lot.helipad && lot.helipad.land;
                    const seg = (a0, b0, a1, b1) => {                                   // (heliponto: vão no patamar da escada)
                        if (!L || a1 <= L[0] || a0 >= L[2] || b1 <= L[1] || b0 >= L[3]) { trim.solid(a0, b0, a1, b1, H, H + ph, pc); return; }
                        if (a1 - a0 > b1 - b0) { if (L[0] > a0) trim.solid(a0, b0, L[0], b1, H, H + ph, pc); if (L[2] < a1) trim.solid(L[2], b0, a1, b1, H, H + ph, pc); }
                        else { if (L[1] > b0) trim.solid(a0, b0, a1, L[1], H, H + ph, pc); if (L[3] < b1) trim.solid(a0, L[3], a1, b1, H, H + ph, pc); }
                    };
                    seg(x0, z0, x1, z0 + t);
                    seg(x0, z1 - t, x1, z1);
                    seg(x0, z0 + t, x0 + t, z1 - t);
                    seg(x1 - t, z0 + t, x1, z1 - t);
                }

                if (Facades3D.roofs && !lot.casa) this._roof3d(lot, blk, H, fav, pitched, trim, rng);      // (etapa 4: cornija e equipamentos em 3D)
                const tower = lot.floors >= 20 && !fav && !lot.helipad && !lot.landmark && Math.min(x1 - x0, z1 - z0) >= 12;
                if (tower) this._crown(lot, H, trim);                                       // ARRANHA-CÉU: o recuo, a casa de máquinas e o mastro

                // Hospital / delegacia: letreiro e emblema pintados no telhado (sem caixas de ar-condicionado).
                if (lot.landmark) { this._landmarkRoof(lot); this._collider(`bld_${blk.i}_${blk.j}_${lot.x0.toFixed(0)}`, x0, z0, x1, z1, H); continue; }

                // Caixas no telhado (casa de máquinas / ar-condicionado): só nos prédios de verdade.
                const w = x1 - x0, d = z1 - z0;
                const n = fav || pitched || blk.virtual || lot.marina || lot.helipad || tower || lot.casa ? 0 : (w * d > 200 ? 2 : 1);      // (marina: letreiro; heliponto: H no meio; torre: o coroamento)
                for (let k = 0; k < n; k++) {
                    const bw = 1.6 + rng() * 2.2, bd = 1.6 + rng() * 2.2, bh = 0.9 + rng() * 1.2;
                    const bx = x0 + 1.5 + rng() * Math.max(0.1, w - 3 - bw);
                    const bz = z0 + 1.5 + rng() * Math.max(0.1, d - 3 - bd);
                    if (typeof ProcSurf !== 'undefined' && ProcSurf.on) { this._machine3d(trim, bx, bz, bw, bd, H, bh, k); continue; }      // (em polígonos)
                    if (!this.T.machine) { trim.solid(bx, bz, bx + bw, bz + bd, H, H + bh, hvac); continue; }
                    // HD: tampa de chapa (a textura inteira esticada na tampa) e laterais de veneziana (2 u por painel, altura toda)
                    this._batch('machtop', x0, z0).top(bx, bz, bx + bw, bz + bd, H + bh, (x, z) => [(x - bx) / bw, (bz + bd - z) / bd]);
                    this._batch('machside', x0, z0).walls(bx, bz, bx + bw, bz + bd, H, H + bh, (s, y) => [s / 2 + k * 0.37, (H + bh - y) / bh]);
                }

                this._collider(`bld_${blk.i}_${blk.j}_${lot.x0.toFixed(0)}`, x0, z0, x1, z1, H);
            }
        }
        MeshBatch.anchor = null;
    }

    // O COROAMENTO DO ARRANHA-CÉU (lot.floors ≥ 20): um RECUO de 2–4 andares com a mesma fachada (a UV continua os andares de baixo —
    // Walls3D.uv usa a altura do mundo), o telhado dele com platibanda, a casa de máquinas e um MASTRO com a luz vermelha de balizamento.
    // Tudo caixa no lote de 'trim' e uma parede a mais: alguns triângulos por torre, e a silhueta da cidade grande muda de longe.
    _crown(lot, H, trim) {
        const { x0, z0, x1, z1 } = lot, h = (k) => Pixel.hash(Math.round(x0 * 7), Math.round(z0 * 7), k);
        const w = x1 - x0, d = z1 - z0, ix = w * (0.14 + 0.1 * h(1)), iz = d * (0.14 + 0.1 * h(2));
        const cx0 = x0 + ix, cx1 = x1 - ix, cz0 = z0 + iz, cz1 = z1 - iz, ch = Config.city.floorH * (2 + Math.floor(h(3) * 3)), top = H + ch;
        const crown = { x0: cx0, z0: cz0, x1: cx1, z1: cz1, height: ch, floors: ch / Config.city.floorH, facade: lot.facade, roof: lot.roof };
        if (typeof Walls3D !== 'undefined' && Walls3D.on) this._batch('walls_' + (Config.perf.minimal ? Walls3D.minKey(lot.facade) : lot.facade), x0, z0).walls(cx0, cz0, cx1, cz1, H, top, Walls3D.uv(crown), Walls3D.colorOf(lot));
        else this._batch('walls_' + lot.facade, x0, z0).walls(cx0, cz0, cx1, cz1, H, top, (s, y, f) => [s / 6 + WorldBuilder.FACE_U[f], (top - y) / 6]);
        const slab = [0.62, 0.62, 0.6], cap = [0.8, 0.79, 0.76], dark = [0.22, 0.23, 0.25], red = [0.95, 0.12, 0.08];
        trim.solid(cx0, cz0, cx1, cz1, top - 0.02, top + 0.12, slab);                                                   // laje do recuo
        const t = 0.4;
        trim.solid(cx0, cz0, cx1, cz0 + t, top, top + 0.7, cap); trim.solid(cx0, cz1 - t, cx1, cz1, top, top + 0.7, cap);
        trim.solid(cx0, cz0 + t, cx0 + t, cz1 - t, top, top + 0.7, cap); trim.solid(cx1 - t, cz0 + t, cx1, cz1 - t, top, top + 0.7, cap);
        // casa de máquinas (com veneziana escura) e o mastro
        const mx = (cx0 + cx1) / 2, mz = (cz0 + cz1) / 2, mw = Math.min(5, (cx1 - cx0) * 0.35), md = Math.min(4, (cz1 - cz0) * 0.35);
        trim.solid(mx - mw, mz - md, mx + mw, mz + md, top, top + 3.2, cap);
        trim.solid(mx - mw - 0.02, mz - md - 0.02, mx + mw + 0.02, mz + md + 0.02, top + 2.2, top + 2.9, dark);
        const mh = 6 + 10 * h(4), r = 0.18;
        trim.solid(mx - r, mz - r, mx + r, mz + r, top + 3.2, top + 3.2 + mh, [0.7, 0.72, 0.74]);
        trim.solid(mx - 0.32, mz - 0.32, mx + 0.32, mz + 0.32, top + 3.2 + mh, top + 3.6 + mh, red);
        if (typeof NightLights !== 'undefined' && NightLights.beacon) NightLights.beacon(mx, top + 3.4 + mh, mz);
    }

    // THE ROOF OF A HOUSE (lot.casa): four slopes of clay tiles, from the eaves (`out` m past the walls) to a ridge along the longer side.
    // → { eaves: [x0, z0, x1, z1], ridge: [a, b], rise, tone, faces: [{ p, n }] }: p = the corners seen from outside, the eave from left to
    // right and then the top from right to left (one point in the triangles), as [x, height over the walls, z]. The one near by (_hip) and
    // the one of the distance (lod/FarProxy.js) are the same roof.
    static hip(lot, out = 0.55) {
        const x0 = lot.x0 - out, z0 = lot.z0 - out, x1 = lot.x1 + out, z1 = lot.z1 + out, long = x1 - x0 >= z1 - z0;
        const half = Math.min(x1 - x0, z1 - z0) / 2, rise = half * 0.4, s = Math.hypot(rise, half), up = half / s, lean = rise / s, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const a = long ? [x0 + half, rise, cz] : [cx, rise, z0 + half], b = long ? [x1 - half, rise, cz] : [cx, rise, z1 - half];
        const [sw, se, ne, nw] = [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]];
        const south = [0, up, -lean], east = [lean, up, 0], north = [0, up, lean], west = [-lean, up, 0];
        const faces = long ? [{ p: [sw, se, b, a], n: south }, { p: [se, ne, b], n: east }, { p: [ne, nw, a, b], n: north }, { p: [nw, sw, a], n: west }]
            : [{ p: [sw, se, a], n: south }, { p: [se, ne, b, a], n: east }, { p: [ne, nw, b], n: north }, { p: [nw, sw, a, b], n: west }];
        const T = WorldBuilder.CLAY, tone = T[Math.floor(Pixel.hash(Math.round(lot.x0 * 5), Math.round(lot.z0 * 5), 77) * T.length)];
        return { eaves: [x0, z0, x1, z1], ridge: [a, b], rise, tone, faces };
    }

    _hip(lot, H, trim, clay) {
        const { eaves: [x0, z0, x1, z1], ridge: [a, b], rise, tone, faces } = WorldBuilder.hip(lot), y = H, up = (p) => [p[0], p[1] + H, p[2]];
        const textured = !!this.mats.roofs.clay.diffuseTexture, m = GroundPhotos.ROOF.m, k = tone.map((c) => (textured ? c / GroundPhotos.ROOF.mean : c));
        const du = Pixel.hash(Math.round(lot.x0 * 5), Math.round(lot.z0 * 5), 78);
        for (const { p, n } of faces) {
            const [l, r] = p, len = Math.hypot(r[0] - l[0], r[2] - l[2]), ex = (r[0] - l[0]) / len, ez = (r[2] - l[2]) / len;
            // (metres along the eave and up the slope: the rows of tiles run level and end at the eave)
            const uv = (q) => { const dx = q[0] - l[0], dz = q[2] - l[2], along = dx * ex + dz * ez; return [along / m + du, -Math.hypot(dx - along * ex, dz - along * ez, q[1]) / m]; };
            for (let i = 1; i + 1 < p.length; i++) clay.tri(up(p[0]), up(p[i]), up(p[i + 1]), n, [uv(p[0]), uv(p[i]), uv(p[i + 1])], k);
        }
        trim.solid(a[0] - 0.09, a[2] - 0.09, b[0] + 0.09, b[2] + 0.09, H + rise - 0.06, H + rise + 0.09, tone.map((c) => c * 0.86));      // (the cap of the ridge)
        // the lining under the eaves and their edge
        trim.quad([x0, y - 0.02, z0], [x0, y - 0.02, z1], [x1, y - 0.02, z1], [x1, y - 0.02, z0], [0, -1, 0], [[0, 0], [0, 0], [0, 0], [0, 0]], [0.86, 0.84, 0.8]);
        trim.walls(x0, z0, x1, z1, y - 0.18, y, () => [0, 0], [0.9, 0.88, 0.84]);
    }

    // SOMBRA DE CONTATO (Config.light.contactAO): o céu não chega no pé da parede — uma faixa de 1,1 u no chão em volta do prédio, do
    // escuro (alfa 0,42, encostado na parede) ao nada, com os cantos em leque. Assada na geometria: zero custo de luz por quadro, e o
    // prédio "senta" no chão (antes parecia pousado em cima dele). A altura é a do chão em volta: a calçada (0,18), o pátio da quadra
    // (0,1) ou, na favela e no relevo, rente ao terreno (cada vértice sobe a altura do morro).
    _contactAO(lot, blk) {
        const { x0, z0, x1, z1 } = lot, W = 1.1, A = 0.42, keep = MeshBatch.anchor;
        const F = blk.foot, inFoot = (x, z) => F && x > F[0] && x < F[2] && z > F[1] && z < F[3];
        const yAt = (x, z) => blk.organic || blk.open || blk.district === 'favela' ? 0.025 : (inFoot(x, z) ? 0.115 : Config.city.curbHeight + 0.012);
        const bt = this._batch('ao', x0, z0), up = [0, 1, 0], z4 = [[0, 0], [0, 0], [0, 0], [0, 0]], k = (a) => [0, 0, 0, a];
        MeshBatch.anchor = null;                                                     // (rente ao chão, não à laje do prédio)
        const rect = (ax, az, bx, bz, c) => { const y = yAt((ax + bx) / 2, (az + bz) / 2); bt.quad([ax, y, bz], [bx, y, bz], [ax, y, az], [bx, y, az], up, z4, c); };
        // (quad: cantos (x0, z1), (x1, z1), (x0, z0), (x1, z0) — as cores na mesma ordem)
        rect(x0, z0 - W, x1, z0, [k(A), k(A), k(0), k(0)]);                       // sul
        rect(x0, z1, x1, z1 + W, [k(0), k(0), k(A), k(A)]);                       // norte
        rect(x0 - W, z0, x0, z1, [k(0), k(A), k(0), k(A)]);                       // oeste
        rect(x1, z0, x1 + W, z1, [k(A), k(0), k(A), k(0)]);                       // leste
        rect(x0 - W, z0 - W, x0, z0, [k(0), k(A), k(0), k(0)]);                   // cantos: o escuro só no canto do prédio
        rect(x1, z0 - W, x1 + W, z0, [k(A), k(0), k(0), k(0)]);
        rect(x0 - W, z1, x0, z1 + W, [k(0), k(0), k(0), k(A)]);
        rect(x1, z1, x1 + W, z1 + W, [k(0), k(0), k(A), k(0)]);
        MeshBatch.anchor = keep;
    }

    // TELHADOS COM VOLUME (etapa 4, Facades3D.roofs): o que a câmera alta vê de um prédio é sobretudo o telhado — as peças em 3D
    // projetam sombra nele. Prédio da cidade (laje): cornija saltada logo abaixo da platibanda, caixa-d'água de fibra num suporte, 1 a 4
    // condensadoras de ar-condicionado e, às vezes, uma antena. Barraco: a caixa-d'água azul (ou cinza) em cima da laje ou da telha,
    // em ~60% deles (a pintada na textura sai: CityHDRoofs._tank).
    _roof3d(lot, blk, H, fav, pitched, trim, rng) {
        const { x0, z0, x1, z1 } = lot, w = x1 - x0, d = z1 - z0;
        if (lot.landmark || lot.helipad || lot.marina || blk.virtual) return;
        const pick = (lo, hi) => lo + rng() * Math.max(0, hi - lo);
        if (fav) {
            if (w < 2.2 || d < 2.2 || rng() > 0.6) return;
            const r = 0.55 + rng() * 0.25, cx = pick(x0 + r + 0.35, x1 - r - 0.35), cz = pick(z0 + r + 0.35, z1 - r - 0.35), blue = rng() < 0.65;
            trim.cyl(cx, cz, r, H, H + 0.75 + rng() * 0.25, blue ? [0.25, 0.47, 0.71] : [0.79, 0.8, 0.82]);
            trim.cyl(cx, cz, r * 0.92, H + 0.7, H + 1.05, blue ? [0.3, 0.55, 0.8] : [0.86, 0.87, 0.89]);       // (tampa)
            return;
        }
        if (pitched) return;
        // (the cornice: above the windows of the last floor, with their frame and lintel — the tall ones of the old houses go almost to the roof)
        const cor = [0.66, 0.64, 0.6], o = 0.32, st = typeof Walls3D !== 'undefined' && Walls3D.style(lot.facade);
        const cy = st ? Math.max(H - 0.62, H - Walls3D.FH * (1 - st.w[3]) + (st.lintel ? 0.23 : 0.09)) : H - 0.62;
        // (a RING, never a slab from wall to wall: it would lie just under the roof, or over it — and from afar the two fight for the same depth.
        // The parapet hides the inner edge)
        const ct = cy + 0.32, e = 0.2, uv = () => [0, 0];
        trim.solid(x0 - o, z0 - o, x1 + o, z1 + o, cy, ct, cor, 't');                       // cornija
        for (const [a0, b0, a1, b1] of [[x0 - o, z0 - o, x1 + o, z0 + e], [x0 - o, z1 - e, x1 + o, z1 + o], [x0 - o, z0 + e, x0 + e, z1 - e], [x1 - e, z0 + e, x1 + o, z1 - e]]) trim.top(a0, b0, a1, b1, ct, uv, cor);
        if (w < 6 || d < 6) return;
        // caixa-d'água num suporte de concreto
        const tx = pick(x0 + 2, x1 - 2), tz = pick(z0 + 2, z1 - 2);
        trim.solid(tx - 1.1, tz - 1.1, tx + 1.1, tz + 1.1, H, H + 0.6, [0.55, 0.55, 0.56]);
        const tank = WorldBuilder.TANKS[lot.floors >= 8 ? 1 : Math.floor(Pixel.hash(Math.round(x0 * 7), Math.round(z0 * 7), 41) * 2.6)];
        trim.cyl(tx, tz, 0.95, H + 0.6, H + 2.0, tank, 10);
        trim.cyl(tx, tz, 0.85, H + 2.0, H + 2.2, tank.map((v) => v * 0.9), 10);
        // condensadoras de ar-condicionado em fila
        const n = 1 + Math.floor(rng() * 4), ax = pick(x0 + 1.2, x1 - 1.2 - n * 1.1), az = pick(z0 + 1.2, z1 - 2);
        for (let k = 0; k < n; k++) trim.solid(ax + k * 1.1, az, ax + k * 1.1 + 0.9, az + 0.6, H, H + 0.7, [0.6, 0.6, 0.57]);
        // antena (mastro e a parabólica)
        if (rng() < 0.4) {
            const mx = pick(x0 + 1, x1 - 1), mz = pick(z0 + 1, z1 - 1);
            trim.solid(mx - 0.05, mz - 0.05, mx + 0.05, mz + 0.05, H, H + 3.2, [0.3, 0.31, 0.33]);
            trim.cyl(mx + 0.35, mz, 0.4, H + 1.6, H + 1.7, [0.85, 0.85, 0.86], 8);
        }
    }

    // Vitrines e toldos das lojas (CityGrid._addShops): um quad vertical por loja, com o UV do atlas, e o toldo listrado.
    _shops() {
        const SH = TileFactory.SHOPS, T = this.T.shops, eps = 0.03, y0 = 0.2, y1 = 3.0, AW = CityGrid.AWNING;
        const poly = typeof Shops3D !== 'undefined' && Shops3D.on;
        if (poly) Shops3D.stats = { shops: 0 };
        for (const blk of CityGrid.blocks) for (const l of blk.lots) {
            MeshBatch.anchor = l.shops && l.shops.length ? WorldBuilder.lotAnchor(l) : null;
            for (const s of l.shops || []) {
                const trim = this._batch('trim', l.x0, l.z0);
                const uv = poly ? null : (() => { const u0 = (s.kind % T.cols) / T.cols, v0 = Math.floor(s.kind / T.cols) / T.rows, u1 = u0 + 1 / T.cols, v1 = v0 + 1 / T.rows; return [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]; })();
                const a = s.a, b = s.a + 6, batch = poly ? null : this._batch('shop', l.x0, l.z0);
                if (poly) Shops3D.add(l, s, this._batch('shop3', l.x0, l.z0), this._batch('shopglass', l.x0, l.z0), this._batch('shoptext', l.x0, l.z0), this._batch('shoproom', l.x0, l.z0));
                else if (s.side === 'S') { const z = l.z0 - eps; batch.quad([a, y1, z], [b, y1, z], [a, y0, z], [b, y0, z], [0, 0, -1], uv); }
                else if (s.side === 'N') { const z = l.z1 + eps; batch.quad([b, y1, z], [a, y1, z], [b, y0, z], [a, y0, z], [0, 0, 1], uv); }
                else if (s.side === 'W') { const x = l.x0 - eps; batch.quad([x, y1, b], [x, y1, a], [x, y0, b], [x, y0, a], [-1, 0, 0], uv); }
                else { const x = l.x1 + eps; batch.quad([x, y1, a], [x, y1, b], [x, y0, a], [x, y0, b], [1, 0, 0], uv); }
                this._shopCover(trim, l, s, CityGrid.awningRect(l, s), AW);
            }
        }
        MeshBatch.anchor = null;
    }

    // What keeps the rain off the front of a shop (CityGrid.awningRect): the concrete MARQUEE of most commercial buildings of Rio, one slab
    // over all the shops of the building, or a canvas awning of one worn colour stretched from the wall. One kind per building.
    _shopCover(b, l, s, [x0, z0, x1, z1], AW) {
        const h = Walls3D._hf(l.x0, l.z1, 21);
        if (h < 0.62 || Walls3D.style(l.facade).balc > 0) { b.solid(x0, z0, x1, z1, AW.y0, AW.y1, WorldBuilder.MARQUEE[Math.floor(h * 50) % 3]); return; }      // (a canvas would go through the balconies)
        const C = Walls3D.AWN, col = C[Math.floor(Walls3D._hf(l.x1, l.z0, 23) * C.length)], under = col.map((v) => v * 0.55), top = 3.25, low = 2.65, hem = 0.22;
        const X = s.side === 'W' ? [x1, x0] : s.side === 'E' ? [x0, x1] : null, Z = s.side === 'S' ? [z1, z0] : [z0, z1];      // (from the wall to the edge over the pavement)
        const at = (t, out, y) => (X ? [X[out], y, z0 + (z1 - z0) * t] : [x0 + (x1 - x0) * t, y, Z[out]]);
        const n = { S: [0, 0, -1], N: [0, 0, 1], W: [-1, 0, 0], E: [1, 0, 0] }[s.side], k = 0.4, up = [n[0] * k, 0.92, n[2] * k];
        b._side(at(0, 0, top), at(1, 0, top), at(1, 1, low), at(0, 1, low), up, col);
        b._side(at(0, 0, top), at(1, 0, top), at(1, 1, low), at(0, 1, low), up.map((v) => -v), under);
        b._side(at(0, 1, low), at(1, 1, low), at(1, 1, low - hem), at(0, 1, low - hem), n, col);
        b._side(at(0, 1, low), at(1, 1, low), at(1, 1, low - hem), at(0, 1, low - hem), n.map((v) => -v), under);
    }

    // RELEVO (Relief): a altura em que uma construção fica NIVELADA no morro — rígida, com as proporções de sempre. Fica a `fit` (Config.relief)
    // do caminho entre o ponto mais baixo e o mais alto do chão embaixo dela: do lado de cima ela entra um pouco no morro (encaixada), do
    // lado de baixo fica sobre PILARES (_footing). { h, lo, hi } ou null (relevo desligado / chão plano).
    static lotAnchor(l) { return WorldBuilder.rectAnchor(l.x0, l.z0, l.x1, l.z1); }
    static rectAnchor(x0, z0, x1, z1) {
        if (typeof Relief === 'undefined' || !Relief.on) return null;
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) { const h = Relief.at(x0 + (x1 - x0) * i / 2, z0 + (z1 - z0) * j / 2); if (h < lo) lo = h; if (h > hi) hi = h; }
        if (hi < 0.02) return null;
        return { h: lo + (hi - lo) * Config.relief.fit, lo, hi };
    }

    // O PÉ de uma construção nivelada no morro (rectAnchor): onde o chão fica abaixo da laje, PILARES de concreto (nos cantos e a cada
    // ~3 u na borda) do chão até ela e uma VIGA de borda logo abaixo — a casa de encosta da favela, sem esticar parede nenhuma.
    _footing(x0, z0, x1, z1, A, b) {
        if (!A || A.h - A.lo < 0.2) return;
        const keep = MeshBatch.anchor, conc = [0.6, 0.58, 0.54], beam = [0.55, 0.53, 0.5], r = 0.17, I = 0.18;
        MeshBatch.anchor = null;                                                  // (pilar: o pé segue o chão, o topo vai até a laje)
        const col = (x, z) => { const g = Relief.at(x, z); if (A.h - g > 0.12) b.solid(x - r, z - r, x + r, z + r, -0.05, A.h - g, conc, 't'); };      // (o topo entra na laje)
        const along = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 3.2)); for (let k = 0; k <= n; k++) col(ax + (bx - ax) * k / n, az + (bz - az) * k / n); };
        const X0 = x0 + I, X1 = x1 - I, Z0 = z0 + I, Z1 = z1 - I;
        along(X0, Z0, X1, Z0); along(X0, Z1, X1, Z1); along(X0, Z0, X0, Z1); along(X1, Z0, X1, Z1);
        MeshBatch.anchor = A;                                                     // (viga: rígida, junto da casa)
        const t = 0.22, y0 = -0.35, y1 = 0.02;
        b.solid(x0, z0, x1, z0 + t, y0, y1, beam, 't'); b.solid(x0, z1 - t, x1, z1, y0, y1, beam, 't');      // (topo debaixo da parede; as pontas dos lados, uma na outra)
        b.solid(x0, z0 + t, x0 + t, z1 - t, y0, y1, beam, 'tns'); b.solid(x1 - t, z0 + t, x1, z1 - t, y0, y1, beam, 'tns');
        // (LAJE vista de baixo: sem ela a casa em cima de pilares altos era oca — por entre eles se via o céu)
        if (A.h - A.lo > 0.9) b._side([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], beam);
        MeshBatch.anchor = keep;
    }

    // Peças soltas do campo (RuralPlan): coberturas e bombas de posto, placase torres (água, rádio, eólicas).
    _rural() {
        const col = (h) => { const c = Pixel.hex(h); return [c[0] / 255, c[1] / 255, c[2] / 255]; };
        const steel = [0.55, 0.58, 0.62], white = [0.92, 0.93, 0.95], red = [0.85, 0.2, 0.18], wood = [0.46, 0.34, 0.21], dark = [0.2, 0.22, 0.25];
        for (const blk of CityGrid.blocks.concat(CityGrid.extraBlocks || [])) {
            for (const c of blk.canopies || []) {
                const t = this._batch('xtrim', c.x0, c.z0);
                RoofCut.add([c.x0 - 0.05, c.z0 - 0.05, c.x1 + 0.05, c.z1 + 0.05], [c.x0, c.z0, c.x1, c.z1], c.h - 0.05, c.h);      // a laje some; os pilares ficam
                if (c.piers) { this._stationCanopy(c, t); continue; }
                for (const [px, pz] of [[c.x0 + 0.6, c.z0 + 0.6], [c.x1 - 0.6, c.z0 + 0.6], [c.x0 + 0.6, c.z1 - 0.6], [c.x1 - 0.6, c.z1 - 0.6]]) t.solid(px - 0.3, pz - 0.3, px + 0.3, pz + 0.3, 0, c.h, white);
                t.solid(c.x0, c.z0, c.x1, c.z1, c.h, c.h + 0.5, c.color);
                t.solid(c.x0, c.z0, c.x1, c.z0 + 0.7, c.h + 0.5, c.h + 0.56, white); t.solid(c.x0, c.z1 - 0.7, c.x1, c.z1, c.h + 0.5, c.h + 0.56, white);        // frisos brancos (a cor do posto aparece no resto)
            }
            for (const s of blk.stationPlans || []) this._stationGround(s, blk);
            for (const d of blk.docks || []) {
                const t = this._batch('trim', d.x0, d.z0);
                t.solid(d.x0, d.z0, d.x1, d.z1, 0.18, 0.3, wood);
                const alongX = (d.x1 - d.x0) > (d.z1 - d.z0);
                for (let s = 2; s < (alongX ? d.x1 - d.x0 : d.z1 - d.z0); s += 3) { const px = alongX ? d.x0 + s : (d.x0 + d.x1) / 2, pz = alongX ? (d.z0 + d.z1) / 2 : d.z0 + s; t.solid(px - 0.2, pz - 0.2, px + 0.2, pz + 0.2, 0, 0.9, dark); }
            }
            for (const w of blk.towers || []) {
                const t = this._batch('trim', w.x, w.z), x = w.x, z = w.z;
                if (w.station) {                                                                     // totem do posto: dois pés, a cor da marca no alto e o quadro de preços (as letras: GasStation)
                    const slab = (at, half, deep, y0, y1, c) => (w.across ? t.solid(x - deep, z + at - half, x + deep, z + at + half, y0, y1, c) : t.solid(x + at - half, z - deep, x + at + half, z + deep, y0, y1, c));
                    for (const s of [-0.85, 0.85]) slab(s, 0.12, 0.12, 0, 6.9, steel);
                    slab(0, 1.1, 0.2, 2.6, 5.4, dark); slab(0, 1.25, 0.26, 5.4, 6.9, w.color); slab(0, 1.25, 0.27, 5.34, 5.46, white);
                } else if (w.kind === 'sign') { t.solid(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 0, 8, steel); t.solid(x - 1.8, z - 0.3, x + 1.8, z + 0.3, 6.4, 8.2, red); t.solid(x - 1.5, z - 0.35, x + 1.5, z + 0.35, 7.0, 7.6, white); }
                else if (w.kind === 'water') {                                                       // caixa-d'água elevada: 4 pernas, tanque e tampa
                    for (const [a, b] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) t.solid(x + a - 0.35, z + b - 0.35, x + a + 0.35, z + b + 0.35, 0, 13, steel);
                    t.solid(x - 3, z - 3, x + 3, z + 3, 13, 14, dark); t.solid(x - 3.6, z - 3.6, x + 3.6, z + 3.6, 14, 19, [0.7, 0.75, 0.8]); t.solid(x - 2.4, z - 2.4, x + 2.4, z + 2.4, 19, 20.2, [0.55, 0.6, 0.66]);
                    t.solid(x - 3.7, z - 3.7, x + 3.7, z + 3.7, 16, 16.6, red);
                } else if (w.kind === 'mast') {                                                       // mastro de rádio listrado de branco e vermelho
                    for (let h = 0; h < 40; h += 4) t.solid(x - 0.4, z - 0.4, x + 0.4, z + 0.4, h, h + 4, (h / 4) % 2 ? white : red);
                    t.solid(x - 1.4, z - 1.4, x + 1.4, z + 1.4, 0, 0.8, dark);
                } else if (w.kind === 'turbine') {                                                    // eólica: torre, cabine e pás em cruz
                    t.solid(x - 0.7, z - 0.7, x + 0.7, z + 0.7, 0, 30, white);
                    t.solid(x - 1.2, z - 2.2, x + 1.2, z + 1.8, 30, 32, [0.85, 0.87, 0.9]);
                    t.solid(x - 7, z + 1.8, x + 7, z + 2.2, 31, 31.4, [0.95, 0.95, 0.97]); t.solid(x - 0.2, z + 1.8, x + 0.2, z + 2.2, 24, 38, [0.95, 0.95, 0.97]);
                }
            }
        }
    }

    // POSTO (CityGrid.stationPlan): a cobertura — testeira na cor da marca com friso branco, forro branco com painéis de luz (acesos à noite:
    // _stationGlow e GasStation), pilares revestidos na linha das ilhas —, e as ilhas de concreto com balizador amarelo nas pontas. As bombas
    // são o modelo em GLB (assets/props/bomba.glb), desenhadas pelo GasStation.
    _stationCanopy(c, t) {
        // (sólidos para os carros: as bombas, os balizadores e os pilares)
        for (const [L, hx, hz, h] of [[c.islands, 0.6, 0.36, 2.3], [c.bol, 0.09, 0.09, 0.9], [c.piers, 0.24, 0.24, 4.8]]) for (const q of L) this._collider(`posto_${Math.round(q.x * 10)}_${Math.round(q.z * 10)}`, q.x - hx, q.z - hz, q.x + hx, q.z + hz, h);
        const white = [0.92, 0.93, 0.95], conc = [0.62, 0.61, 0.58], yel = [0.92, 0.74, 0.1], blk = [0.12, 0.12, 0.13], y = Config.city.curbHeight, k = c.color.map((v) => v * 0.62);
        for (const p of c.piers) { t.solid(p.x - 0.2, p.z - 0.2, p.x + 0.2, p.z + 0.2, 0, c.h, white); t.solid(p.x - 0.24, p.z - 0.24, p.x + 0.24, p.z + 0.24, y, 1.1, c.color); }
        t.solid(c.x0 + 0.1, c.z0 + 0.1, c.x1 - 0.1, c.z1 - 0.1, c.h, c.h + 0.12, white);                                   // forro
        t.quad([c.x0, c.h, c.z0], [c.x1, c.h, c.z0], [c.x0, c.h, c.z1], [c.x1, c.h, c.z1], [0, -1, 0], [[0, 0], [0, 0], [0, 0], [0, 0]], white);      // (visto de baixo)
        t.solid(c.x0, c.z0, c.x1, c.z1, c.h + 0.12, c.h + 0.85, c.color);                                                  // testeira
        t.solid(c.x0 - 0.03, c.z0 - 0.03, c.x1 + 0.03, c.z1 + 0.03, c.h + 0.3, c.h + 0.42, white);                          // friso
        t.solid(c.x0 + 0.35, c.z0 + 0.35, c.x1 - 0.35, c.z1 - 0.35, c.h + 0.85, c.h + 0.88, k);                             // laje de cima, rebaixada na cor
        for (const i of c.islands) { t.solid(i.x - i.hx, i.z - i.hz, i.x + i.hx, i.z + i.hz, 0, y + 0.13, conc); t.solid(i.x - i.hx - 0.03, i.z - i.hz - 0.03, i.x + i.hx + 0.03, i.z + i.hz + 0.03, y, y + 0.07, yel); }
        for (const b of c.bol) for (let n = 0; n < 4; n++) t.solid(b.x - 0.07, b.z - 0.07, b.x + 0.07, b.z + 0.07, y + 0.12 + n * 0.19, y + 0.31 + n * 0.19, n % 2 ? blk : yel);
    }
    // O chão do posto: o pátio de asfalto sob a cobertura, as setas das pistas (o sentido da rua da frente) e as faixas das vagas.
    // (On a highway the whole block is asphalt, and goes down to the road by a ramp at each mouth: RuralPlan._forecourt.)
    _stationGround(s, blk) {
        const y = Config.city.curbHeight, w = [0.86, 0.86, 0.82], yel = [0.88, 0.7, 0.12], L = CityGrid.PUMP_LANE, [ax0, az0, ax1, az1] = s.apron;
        if (blk.mouths) {
            const uv = this._uvAlong(CityGrid.kerbOf(blk)), up = (r) => (s.front < 0 ? r : r.slice().reverse());      // (the station on the left)
            for (const m of blk.mouths) this._rows('open_asphalt', up(m.rows).map(([x, top, road]) => [[top, y], [road, 0.014]].map(([z, h]) => ({ p: [x, h, z], uv: uv(x, z), tone: 1 }))));
        } else this._batch('open_asphalt_over', s.x, s.z).top(ax0, az0, ax1, az1, y + 0.015, (x, z) => [x / 4, -z / 4]);
        const t = this._batch('trim', s.x, s.z), line = (x0, z0, x1, z1, c) => t.solid(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), y, y + 0.03, c);
        const dir = s.front;                                                             // (mão direita: a pista encostada no posto corre para −X com a rua ao sul, +X ao norte)
        for (const p of s.pumps) for (const sd of [-1, 1]) {
            const z = p.z + sd * L;
            line(p.x - 2.5, z + sd * 1.05, p.x + 2.5, z + sd * 1.05 + 0.1, yel);        // o limite da vaga da bomba
            const x = p.x + dir * 4.1;
            line(x - 0.7, z - 0.07, x + 0.7, z + 0.07, w);                               // seta
            for (let k = 0; k < 4; k++) line(x + dir * (0.7 - k * 0.12), z - 0.08 - k * 0.09, x + dir * (0.58 - k * 0.12), z + 0.08 + k * 0.09, w);
        }
        const zs = (d) => (s.front < 0 ? s.rect[1] + d : s.rect[3] - d);
        for (const b of s.bays) for (const e of [-1.35, 1.35]) line(b.x + e - 0.05, zs(s.sd), b.x + e + 0.05, zs(s.sd + 4.9), w);
    }

    // Peças soltas dos bairros (map/Bairros.js: `pieces` dos quarteirões): piscina, deck, postes, bancos, mesas,
    // chafariz, espreguiçadeira, pilares de portão.
    _pieces() {
        const C = (h) => { const c = Pixel.hex(h); return [c[0] / 255, c[1] / 255, c[2] / 255]; };
        const wood = [0.46, 0.32, 0.2], woodD = [0.32, 0.22, 0.14], white = [0.94, 0.94, 0.92], stone = [0.7, 0.68, 0.63], iron = [0.16, 0.17, 0.19], lampC = [1, 0.92, 0.7];
        const rng = Pixel.rng(9393);
        for (const blk of CityGrid.blocks.concat(CityGrid.extraBlocks || [])) for (const p of blk.pieces || []) {
            const t = this._batch('trim', p.x0 !== undefined ? p.x0 : p.x, p.z0 !== undefined ? p.z0 : p.z), x = p.x, z = p.z;
            switch (p.kind) {
                case 'pool': {                                                       // borda de pedra clara e água azul-turquesa
                    t.solid(p.x0 - 0.5, p.z0 - 0.5, p.x1 + 0.5, p.z1 + 0.5, 0, 0.16, [0.88, 0.86, 0.8]);
                    const pt = this._batch('trimpaint', p.x0, p.z0); pt.solid(p.x0, p.z0, p.x1, p.z1, 0.16, 0.18, [0.2, 0.62, 0.82]);
                    for (let k = 0; k < 3; k++) { const wx = p.x0 + 0.6 + rng() * (p.x1 - p.x0 - 1.2), wz = p.z0 + 0.6 + rng() * (p.z1 - p.z0 - 1.2); pt.solid(wx - 0.5, wz - 0.06, wx + 0.5, wz + 0.06, 0.18, 0.19, [0.55, 0.85, 0.95]); }
                    break;
                }
                case 'deck': {
                    const c = p.color ? C(p.color) : wood, alongX = (p.x1 - p.x0) >= (p.z1 - p.z0);
                    t.solid(p.x0, p.z0, p.x1, p.z1, 0, 0.12, c);
                    if (alongX) for (let s = p.z0 + 0.5; s < p.z1; s += 0.7) t.solid(p.x0, s, p.x1, s + 0.05, 0.12, 0.125, woodD);
                    else for (let s = p.x0 + 0.5; s < p.x1; s += 0.7) t.solid(s, p.z0, s + 0.05, p.z1, 0.12, 0.125, woodD);
                    break;
                }
                case 'lamp': {                                                       // poste: de madeira (roça) ou de ferro com lanterna (serra)
                    if (p.style === 'iron') { t.solid(x - 0.1, z - 0.1, x + 0.1, z + 0.1, 0, 3.2, iron); t.solid(x - 0.28, z - 0.28, x + 0.28, z + 0.28, 3.2, 3.75, lampC); t.solid(x - 0.34, z - 0.34, x + 0.34, z + 0.34, 3.75, 3.9, iron); }
                    else { t.solid(x - 0.12, z - 0.12, x + 0.12, z + 0.12, 0, 4.2, woodD); t.solid(x - 0.08, z - 0.6, x + 0.08, z + 0.1, 4.0, 4.12, woodD); t.solid(x - 0.16, z - 0.7, x + 0.16, z - 0.4, 3.75, 3.95, lampC); }
                    (this.bairroLamps || (this.bairroLamps = [])).push({ x, z, y: p.style === 'iron' ? 3.5 : 3.85 });
                    break;
                }
                case 'bench': { const ax = p.alongX; ax ? t.solid(x - 1, z - 0.25, x + 1, z + 0.25, 0.4, 0.5, wood) : t.solid(x - 0.25, z - 1, x + 0.25, z + 1, 0.4, 0.5, wood); for (const s of [-0.8, 0.8]) ax ? t.solid(x + s - 0.06, z - 0.2, x + s + 0.06, z + 0.2, 0, 0.4, iron) : t.solid(x - 0.2, z + s - 0.06, x + 0.2, z + s + 0.06, 0, 0.4, iron); break; }
                case 'table': { t.solid(x - 0.06, z - 0.06, x + 0.06, z + 0.06, 0, 0.75, iron); t.solid(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 0.75, 0.8, [0.85, 0.2, 0.18]); for (const [dx, dz] of [[-0.8, 0], [0.8, 0]]) t.solid(x + dx - 0.22, z + dz - 0.22, x + dx + 0.22, z + dz + 0.22, 0, 0.45, [0.92, 0.9, 0.86]); break; }
                case 'fountain': { t.solid(x - 2.2, z - 2.2, x + 2.2, z + 2.2, 0, 0.6, stone); t.solid(x - 1.8, z - 1.8, x + 1.8, z + 1.8, 0.6, 0.62, [0.3, 0.6, 0.78]); t.solid(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 0.6, 1.8, stone); t.solid(x - 0.8, z - 0.8, x + 0.8, z + 0.8, 1.8, 1.95, stone); t.solid(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 1.95, 1.97, [0.4, 0.7, 0.88]); break; }
                case 'lounger': { const ax = p.alongX; ax ? t.solid(x - 0.9, z - 0.35, x + 0.9, z + 0.35, 0.12, 0.4, white) : t.solid(x - 0.35, z - 0.9, x + 0.35, z + 0.9, 0.12, 0.4, white); break; }
                case 'pillar': { t.solid(x - 0.45, z - 0.45, x + 0.45, z + 0.45, 0, 2.1, [0.6, 0.58, 0.54]); t.solid(x - 0.55, z - 0.55, x + 0.55, z + 0.55, 2.1, 2.25, [0.84, 0.82, 0.78]); t.solid(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 2.25, 2.7, lampC); this._collider('pilar_' + x.toFixed(1) + '_' + z.toFixed(1), x - 0.45, z - 0.45, x + 0.45, z + 0.45, 2.1); (this.bairroLamps || (this.bairroLamps = [])).push({ x, z, y: 2.5 }); break; }
            }
        }
        // luz dos postes e das luminárias dos portões (acende à noite com os postes de rua: setNight)
        const L = this.bairroLamps || [];
        if (!L.length) return;
        this.bairroGlow = new GlowGrid(this.scene, 'bairroGlow', L.flatMap((l) => [[l.x, l.z], [l.x, l.z]])).under();
        for (const l of L) {
            const a = this.bairroGlow.alloc(l.x, l.z), b = this.bairroGlow.alloc(l.x, l.z);
            this.bairroGlow.place(a, l.x, l.y + 0.2, l.z, 1.8); this.bairroGlow.color(a, 1.0, 0.86, 0.55, 0.9);
            this.bairroGlow.place(b, l.x, WorldBuilder.POOL_Y, l.z, 9); this.bairroGlow.color(b, 1.0, 0.78, 0.42, 0.4);
        }
        this.bairroGlow.seal();
        this.bairroGlow.setLevel(0);
    }

    // A MARINA (src/map/Marina.js): cais de madeira, píeres com cabeços e estacas, paredões de concreto nas pontas e "MARINA" no telhado da sede.
    // Os píeres são sólidos só para a física dos barcos (colliders); a pé dá para andar (MapGeo.onDock).
    _marina() {
        if (typeof Marina === 'undefined' || !Marina.docks) return;
        const wood = [0.52, 0.38, 0.23], woodD = [0.36, 0.26, 0.16], conc = [0.66, 0.66, 0.64], pile = [0.17, 0.15, 0.13], bol = [0.82, 0.78, 0.2], pole = [0.22, 0.23, 0.26], head = [0.9, 0.86, 0.7];
        const Y = 0.32;
        for (const d of Marina.docks) {
            const tr = this._batch('trim', d.x0, d.z0), alongX = (d.x1 - d.x0) >= (d.z1 - d.z0);
            if (d.kind === 'wall') {                                                  // paredão de concreto da ponta (quebra-mar)
                tr.solid(d.x0, d.z0, d.x1, d.z1, -0.3, Y + 0.9, [0.5, 0.52, 0.54]);
                tr.solid(d.x0 - 0.05, d.z0 - 0.05, d.x1 + 0.05, d.z1 + 0.05, Y + 0.82, Y + 0.95, [0.68, 0.69, 0.7]);
                for (let x = d.x0 + 3; x < d.x1; x += 6) tr.solid(x, d.z0 + 0.35, x + 0.5, d.z1 - 0.35, Y + 0.95, Y + 1.0, [0.9, 0.78, 0.2]);                // faixas de sinalização
                this._collider('marina_wall', d.x0, d.z0, d.x1, d.z1, 1.6);
                continue;
            }
            tr.solid(d.x0, d.z0, d.x1, d.z1, -0.3, Y, wood);                          // tabuleiro
            if (alongX) for (let x = d.x0 + 1.2; x < d.x1; x += 1.6) tr.solid(x, d.z0, x + 0.07, d.z1, Y, Y + 0.012, woodD);        // tábuas
            else for (let z = d.z0 + 1.2; z < d.z1; z += 1.6) tr.solid(d.x0, z, d.x1, z + 0.07, Y, Y + 0.012, woodD);
            if (d.kind === 'finger') {
                this._collider('marina_pier', d.x0, d.z0, d.x1, d.z1, 1.0);
                for (let x = d.x0 + 3; x <= d.x1 - 0.5; x += 6) for (const z of [d.z0 + 0.12, d.z1 - 0.12]) tr.solid(x - 0.13, z - 0.13, x + 0.13, z + 0.13, Y, Y + 0.34, bol);     // cabeços
                tr.solid(d.x1 - 0.3, d.z0 - 0.1, d.x1 + 0.1, d.z1 + 0.1, -1.2, Y + 0.7, pile);                                                                       // estaca da ponta
            } else {                                                                  // cais principal: estacas na borda do mar e postes de luz
                for (let z = d.z0 + 2; z < d.z1; z += 6) tr.solid(d.x1 - 0.25, z - 0.2, d.x1 + 0.15, z + 0.2, -1.2, Y + 0.5, pile);
                for (let z = d.z0 + 6; z < d.z1 - 3; z += 16) {
                    const px = d.x0 + 3.5;
                    tr.solid(px - 0.13, z - 0.13, px + 0.13, z + 0.13, Y, 5.4, pole);
                    tr.solid(px - 0.3, z - 0.2, px + 0.5, z + 0.2, 5.25, 5.45, head);
                }
            }
        }
        const lot = Marina.lot;
        if (lot) {
            const cx = (lot.x0 + lot.x1) / 2, cell = 0.5;
            this._roofText('MARINA', cx, lot.z1 - 3.2, lot.height + 0.03, cell, [0.9, 0.93, 0.98]);
            const tr = this._batch('trim', lot.x0, lot.z0);                                      // faixa azul do telhado
            tr.solid(lot.x0 + 1.5, lot.z0 + 3, lot.x1 - 1.5, lot.z0 + 4.6, lot.height + 0.03, lot.height + 0.06, [0.2, 0.45, 0.75]);
        }
        const N = Marina.nautica && Marina.nautica.lot;                                          // loja náutica: letreiro, toldo e vitrine
        if (N) {
            const cx = (N.x0 + N.x1) / 2, tr = this._batch('trim', N.x0, N.z0), H = N.height;
            this._roofText('NAUTICA', cx, N.z1 - 2.6, H + 0.03, 0.36, [0.95, 0.97, 1]);
            tr.solid(N.x0 + 1.2, N.z0 + 2, N.x1 - 1.2, N.z0 + 3.4, H + 0.03, H + 0.06, [0.95, 0.55, 0.12]);
            tr.solid(N.x1, N.z0 + 2, N.x1 + 1.6, N.z1 - 2, H - 0.6, H - 0.45, [0.12, 0.42, 0.78]);                 // toldo azul sobre a porta
            tr.solid(N.x1 + 0.01, N.z0 + 2.5, N.x1 + 0.05, N.z1 - 2.5, 0.4, H - 0.9, [0.55, 0.72, 0.85]);         // vitrine
        }
    }

    // Letras 5×7 (colunas × linhas) para pintar letreiros no telhado com blocos.
    static get GLYPHS() {
        return {
            M: ['X...X', 'XX.XX', 'X.X.X', 'X.X.X', 'X...X', 'X...X', 'X...X'],
            R: ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X.X..', 'X..X.', 'X...X'],
            N: ['X...X', 'XX..X', 'X.X.X', 'X..XX', 'X...X', 'X...X', 'X...X'],
            H: ['X...X', 'X...X', 'X...X', 'XXXXX', 'X...X', 'X...X', 'X...X'],
            O: ['.XXX.', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.XXX.'],
            S: ['.XXXX', 'X....', 'X....', '.XXX.', '....X', '....X', 'XXXX.'],
            P: ['XXXX.', 'X...X', 'X...X', 'XXXX.', 'X....', 'X....', 'X....'],
            I: ['XXXXX', '..X..', '..X..', '..X..', '..X..', '..X..', 'XXXXX'],
            T: ['XXXXX', '..X..', '..X..', '..X..', '..X..', '..X..', '..X..'],
            A: ['.XXX.', 'X...X', 'X...X', 'XXXXX', 'X...X', 'X...X', 'X...X'],
            L: ['X....', 'X....', 'X....', 'X....', 'X....', 'X....', 'XXXXX'],
            C: ['.XXXX', 'X....', 'X....', 'X....', 'X....', 'X....', '.XXXX'],
            U: ['X...X', 'X...X', 'X...X', 'X...X', 'X...X', 'X...X', '.XXX.'],
        };
    }

    // Pinta `text` no telhado (y), centrado em cx, com a linha de cima em z = zTop (norte), em blocos de `cell` u.
    _roofText(text, cx, zTop, y, cell, color) {
        const trim = this._batch('trim', cx, zTop), G = WorldBuilder.GLYPHS;
        const cols = text.length * 6 - 1, x0 = cx - (cols * cell) / 2;
        let col = 0;
        for (const ch of text) {
            const g = G[ch];
            if (g) for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
                if (g[r][c] !== 'X') continue;
                const x = x0 + (col + c) * cell, z = zTop - r * cell;
                trim.solid(x, z - cell, x + cell, z, y, y + 0.05, color);
            }
            col += 6;
        }
    }

    // Emblema do prédio especial no telhado: hospital = nome + cruz vermelha com heliponto; delegacia = nome + distintivo.
    _landmarkRoof(lot) {
        const trim = this._batch('trim', lot.x0, lot.z0), H = lot.height, y = H + 0.03;
        const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2, w = lot.x1 - lot.x0;
        const hosp = lot.landmark === 'hospital';
        const text = hosp ? 'HOSPITAL' : 'POLICIA';
        const cells = text.length * 6 - 1, cell = Math.min(0.46, (w - 4) / cells);
        const textTop = lot.z1 - 2.2;
        if (hosp) {
            const red = [0.82, 0.12, 0.14], white = [0.96, 0.97, 0.98];
            this._roofText(text, cx, textTop, y, cell, [0.78, 0.1, 0.12]);
            const my = cz - 1.6, s = 3.4;                                    // cruz grande
            trim.solid(cx - 4.3, my - 4.3, cx + 4.3, my + 4.3, y, y + 0.04, white);
            trim.solid(cx - s / 2 * 0.62, my - s, cx + s / 2 * 0.62, my + s, y + 0.04, y + 0.08, red);
            trim.solid(cx - s, my - s / 2 * 0.62, cx + s, my + s / 2 * 0.62, y + 0.04, y + 0.08, red);
        } else {
            const navy = [0.1, 0.16, 0.34], gold = [0.9, 0.74, 0.25], white = [0.95, 0.96, 0.98];
            this._roofText(text, cx, textTop, y, cell, white);
            const my = cz - 1.6;                                              // distintivo: ouro, miolo azul e estrela
            trim.solid(cx - 3.8, my - 3.8, cx + 3.8, my + 3.8, y, y + 0.04, gold);
            trim.solid(cx - 3.0, my - 3.0, cx + 3.0, my + 3.0, y + 0.04, y + 0.08, navy);
            trim.solid(cx - 0.55, my - 2.4, cx + 0.55, my + 2.4, y + 0.08, y + 0.12, gold);
            trim.solid(cx - 2.4, my - 0.55, cx + 2.4, my + 0.55, y + 0.08, y + 0.12, gold);
            trim.solid(cx - 1.6, my - 1.6, cx + 1.6, my + 1.6, y + 0.08, y + 0.1, gold);
            trim.solid(cx - 1.1, my - 1.1, cx + 1.1, my + 1.1, y + 0.1, y + 0.14, navy);
        }
    }

    // Quad de sprite achatado (visto de cima) com o frame `idx` do atlas de props.
    _spriteQuad(batch, idx, row, x, z, size, y) {
        const kind = PropSprites.FRAMES[idx].kind;
        if (Trees3D.wants(kind)) { Trees3D.add(batch, kind, x, y - PropSprites.HEIGHT[kind], z, size / (PropSprites.FRAME / Config.art.ppu)); return; }      // (etapa 5: a árvore em 3D)
        const [u0, v0, u1, v1] = this.props.rect(idx), h = size / 2;
        batch.quad([x - h, y, z + h], [x + h, y, z + h], [x - h, y, z - h], [x + h, y, z - h], [0, 1, 0],
            [[u0, v0], [u1, v0], [u0, v1], [u1, v1]], [row, 1, 0, 1]);
    }

    // Postes de iluminação ao longo das calçadas (2 por trecho de rua e por lado, alternados).
    // A lâmpada acende à noite: brilho no cabeçote + poça de luz no chão (GlowBatch).
    _streetLamps() {
        const pole = [0.22, 0.23, 0.26], head = [0.9, 0.86, 0.7];
        const lamps = [];           // { hx, hz } posição do cabeçote
        // Onde o poste NÃO pode ficar: no asfalto (uma diagonal ou rotatória que cruza a calçada da rua), colado num semáforo ou
        // noutro poste. O poste anda pela calçada (até 5 u para cada lado) até achar lugar; sem lugar, a rua fica sem esse poste.
        const G = new Map(), gk = (x, z) => Math.floor(x / 8) * 65536 + Math.floor(z / 8);
        const put = (x, z, r = 3) => { const k = gk(x, z); (G.get(k) || G.set(k, []).get(k)).push([x, z, r]); };
        const crowded = (x, z) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const L = G.get(gk(x + i * 8, z + j * 8)); if (L) for (const q of L) if (Math.abs(q[0] - x) < q[2] && Math.abs(q[1] - z) < q[2]) return true; } return false; };
        for (const n of CityGrid.intersections) for (const p of n.poles || []) put(p.x, p.z);
        for (const b of CityGrid.blocks) for (const p of b.props) if (p.kind === 'umbrella') put(p.x, p.z, 1.7);      // (the tables of a snack bar: a lamp stands beside the parasol, not through it)
        const add = (px, pz, tx, tz) => {                       // (px,pz) = pé do poste; (tx,tz) = direção p/ a rua
            for (const d of [0, 2.5, -2.5, 5, -5]) {
                const x = px - tz * d, z = pz + tx * d;             // (ao longo da calçada: perpendicular à direção da rua)
                if (RoadPlan.onAsphalt(x, z, 0.4) || crowded(x, z)) continue;
                put(x, z);
                lamps.push({ x, z, hx: x + tx * 1.8, hz: z + tz * 1.8, alive: true });      // a geometria (poste, braço e cabeçote) é montada por StreetProps: postes quebram
                return;
            }
        };

        // Em cada trecho urbano: 2 lâmpadas por lado, alternadas (14 e 26 u de um lado; 20 e 32 u do outro) a partir do cruzamento
        // de origem, repetindo a cada 12 u nos trechos longos. Vias rurais e vielas não têm poste de rua.
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'city' && e.cls !== 'isl' && e.cls !== 'bridge' && e.cls !== 'ave' && e.cls !== 'exp') continue;
            const hw = e.w / 2 + 0.9, L = e.len, step = e.cls === 'exp' ? 24 : 12;           // (via expressa: atrás da defensa, postes mais afastados)
            if (e.free) {                                                               // via livre: dos dois lados, voltados para a pista
                for (const [s0, sg] of [[14, -1], [14 + step / 2, 1]]) for (let s = Math.max(s0, e.cutA + 6); s <= L - Math.max(8, e.cutB + 4); s += step) {
                    const p = RoadPlan.at(e, s), lx = -p.tz * sg, lz = p.tx * sg;
                    add(p.x + lx * hw, p.z + lz * hw, -lx, -lz);
                }
                continue;
            }
            if (e.v) {
                for (let s = 14; s <= L - 8; s += 12) add(e.a.x + hw, e.a.z + s, -1, 0);        // lado leste, aponta p/ oeste
                for (let s = 20; s <= L - 8; s += 12) add(e.a.x - hw, e.a.z + s, 1, 0);         // lado oeste, aponta p/ leste
            } else {
                for (let s = 14; s <= L - 8; s += 12) add(e.a.x + s, e.a.z + hw, 0, -1);        // lado norte
                for (let s = 20; s <= L - 8; s += 12) add(e.a.x + s, e.a.z - hw, 0, 1);         // lado sul
            }
        }

        // O POSTE EM GLB (art/PropGLB.js — assets/props/poste.glb) na cidade: o braço dele é mais comprido (a luminária a 2,1 m da coluna)
        // e a luz sai da luminária do modelo. Na FAVELA fica o desenho de antes (o modelo de lá ainda não existe).
        if (typeof PropGLB !== 'undefined' && PropGLB.on) for (const l of lamps) {
            const bk = CityGrid._blockAtPoint(l.x, l.z) || CityGrid._blockAtPoint(l.hx, l.hz);
            if (bk && bk.district === 'favela') continue;
            const tx = (l.hx - l.x) / 1.8, tz = (l.hz - l.z) / 1.8, A = PropGLB.LAMP.arm;
            l.glb = true; l.hx = l.x + tx * A; l.hz = l.z + tz * A;
        }
        const LY = (l) => (l.glb ? PropGLB.LAMP.lightY : StreetFurniture.LAMP_Y - 0.12);         // (a altura da luz: a luminária de cada modelo)
        this.perches = lamps.map((l) => ({ x: l.hx, z: l.hz, y: l.glb ? PropGLB.LAMP.top : 5.78 }));          // poleiros das aves (Birds): o topo da luminária
        this.streetLamps = lamps;                                                     // (as fontes do campo de luz da noite: NightLights)
        // The COLOUR OF THE LAMP by district, as in Rio today: the city changed its lamps to white LED (about 525 thousand by July 2026, whole
        // favela complexes included); what is left of the orange sodium vapour is in the industrial area, the port, the hills and the country.
        // It is the colour of the lamp's glow and of its light on the ground (NightLights).
        const SOD = [1.0, 0.6, 0.27], LED = [0.88, 0.94, 1.0], WARM = [1.0, 0.85, 0.64];
        for (const l of lamps) {
            const bk = CityGrid._blockAtPoint(l.x, l.z) || CityGrid._blockAtPoint(l.hx, l.hz), d = bk ? bk.district : '';
            const h = Pixel.hash(Math.round(l.x * 3), Math.round(l.z * 3), 517), h2 = Pixel.hash(Math.round(l.z * 3), Math.round(l.x * 3), 519);
            const pLed = /^(downtown|commercial|resort|plaza|beach|lagoa|zonasul)$/.test(d) ? 0.98 : /^(industrial|port|forest|roca|serra|rural)$/.test(d) ? 0.6 : 0.9;
            l.tint = h < pLed ? (h2 < 0.35 ? WARM : LED) : SOD;
        }

        // Brilhos: cabeçote (alto) + poça no chão, por poste.
        // Cores fixas (acesas); quem acende/apaga é a intensidade global do lote (setNight → setLevel). Poste quebrado = quad apagado.
        this.lampGlow = new GlowGrid(this.scene, 'lampGlow', lamps.flatMap((l) => [[l.hx, l.hz], [l.hx, l.hz]])).under();
        this._lampIds = lamps.map((l) => {
            const a = this.lampGlow.alloc(l.hx, l.hz), b = this.lampGlow.alloc(l.hx, l.hz);
            // (relevo: o poste é rígido na altura do PÉ — StreetProps; o brilho soma o chão sob a luminária: corrige pela diferença)
            const ax = l.glb ? l.hx : l.hx + (l.hx - l.x) * 0.07, az = l.glb ? l.hz : l.hz + (l.hz - l.z) * 0.07, dy = typeof Relief !== 'undefined' && Relief.on ? Relief.at(l.x, l.z) - Relief.at(ax, az) : 0;
            this.lampGlow.place(a, ax, LY(l) + dy, az, 2.4);      // (no difusor da luminária)
            this.lampGlow.place(b, l.hx, WorldBuilder.POOL_Y, l.hz, 14);
            const t = l.tint || [1.0, 0.8, 0.5];
            this.lampGlow.color(a, 0.35 + t[0] * 0.65, 0.35 + t[1] * 0.65, 0.35 + t[2] * 0.65, 0.9);      // (o difusor: a cor da lâmpada, quase branco no miolo)
            if (NightLights.on) this.lampGlow.off(b); else this.lampGlow.color(b, 1.0, 0.78, 0.42, 0.45);      // (luz de verdade: sem a poça pintada)
            l.glow = [a, b];
            return [a, b];
        });
        this.lampGlow.seal();
        this.lampGlow.setLevel(0);
        this.street = new StreetProps(this, lamps);
    }

    // ELETROPOSTOS (carros elétricos: Vehicle.electric — Game._chargeUpdate): carregadores na calçada, ao lado de um poste de rua, espalhados
    // pela cidade (um a cada ~240 u, até Config.charge.max). Coluna branca com faixa e tela verdes, o cabo enrolado e uma luz verde que fica
    // acesa dia e noite; no mapa e no radar, o ponto 'charge'. CityGrid.chargers = [{ x, z, rx, rz, name }] (rx, rz: do carregador para a rua).
    _chargers() {
        const C = Config.charge, lamps = (this.streetLamps || []).filter((l) => CityGrid.inCity(l.x, l.z)), out = [];
        const h = (x, z) => { const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return v - Math.floor(v); };
        lamps.sort((a, b) => h(a.x, a.z) - h(b.x, b.z));
        for (const l of lamps) {
            if (out.length >= C.max) break;
            if (out.some((q) => Math.hypot(q.x - l.x, q.z - l.z) < C.spacing)) continue;
            const L = Math.hypot(l.hx - l.x, l.hz - l.z) || 1, rx = (l.hx - l.x) / L, rz = (l.hz - l.z) / L;      // (do poste para a rua)
            const x = l.x - rz * 1.7, z = l.z + rx * 1.7;                                                          // (1,7 u ao lado do poste, na calçada)
            if (RoadPlan.onAsphalt(x, z, 0.3)) continue;
            out.push({ x, z, rx, rz, name: 'Eletroposto ' + ['Volt', 'Faísca', 'Raio', 'Watt', 'Ampère', 'Tesla', 'Dínamo', 'Corrente', 'Pulso', 'Ohm', 'Plug', 'Bateria'][out.length % 12] });
        }
        CityGrid.chargers = out;
        if (!out.length) return;
        const white = [0.9, 0.92, 0.93], green = [0.16, 0.78, 0.42], dark = [0.08, 0.09, 0.1], cable = [0.05, 0.05, 0.06];
        this.chargeGlow = new GlowGrid(this.scene, 'chargeGlow', out.flatMap((c) => [[c.x, c.z], [c.x, c.z]])).under();
        for (const c of out) {
            CityGrid.addPoi({ type: 'charge', name: c.name, x: c.x, z: c.z });
            const b = this._batch('trim', c.x, c.z), ux = -c.rz, uz = c.rx;                                       // (u: ao longo da calçada)
            b.obox(c.x, c.z, ux, uz, 0.42, 0.34, 0.18, 0.3, [0.55, 0.57, 0.6]);                                   // base de concreto
            b.obox(c.x, c.z, ux, uz, 0.3, 0.22, 0.3, 1.7, white, 0.27, 0.2);                                      // coluna
            b.obox(c.x, c.z, ux, uz, 0.31, 0.23, 1.25, 1.42, green);                                              // faixa verde
            b.obox(c.x, c.z, ux, uz, 0.33, 0.25, 1.7, 1.78, green, 0.3, 0.22);                                    // tampa
            b.obox(c.x + c.rx * 0.22, c.z + c.rz * 0.22, ux, uz, 0.16, 0.03, 0.95, 1.18, dark);                   // tela (virada para a rua)
            b.obox(c.x - ux * 0.33, c.z - uz * 0.33, c.rx, c.rz, 0.08, 0.07, 0.55, 1.05, cable);                  // cabo enrolado no lado
            b.obox(c.x - ux * 0.33 + c.rx * 0.12, c.z - uz * 0.33 + c.rz * 0.12, ux, uz, 0.06, 0.06, 0.5, 0.62, cable);    // conector
            const g1 = this.chargeGlow.alloc(c.x, c.z), g2 = this.chargeGlow.alloc(c.x, c.z);
            this.chargeGlow.place(g1, c.x + c.rx * 0.26, 1.07, c.z + c.rz * 0.26, 0.5);                           // a tela acesa
            this.chargeGlow.color(g1, 0.3, 1.0, 0.55, 0.9);
            this.chargeGlow.place(g2, c.x + c.rx * 1.6, WorldBuilder.POOL_Y, c.z + c.rz * 1.6, 5.5);              // a vaga, pintada de verde no chão
            this.chargeGlow.color(g2, 0.2, 0.9, 0.45, 0.32);
        }
        this.chargeGlow.seal();
        this.chargeGlow.setLevel(1);
    }

    // FAVELA (FavelaPlan): o chão de terra que o terreno não desenha (células de 4 u, tingidas pelo relevo), os becos cimentados
    // (por baixo das ruas), a quadra do baile e o campinho, e os FRADES (postes de concreto) nas bocas onde um carro caberia.
    _favela() {
        if (typeof Favelas === 'undefined') return;
        for (const F of Favelas.built) this._favelaGround(F);
    }
    _favelaGround(F) {
        const up = [0, 1, 0], uv4 = (x, z) => [x / 4, -z / 4];
        const cs = (x, z) => { const s = WorldMap.shadeAt(x, z); return [s, s, s]; };
        const c = Config.world.cell;
        for (const b of F.groundBoxes) for (let x = b[0]; x < b[2] - 0.01; x += c) {
            this._batch('open_earth$', x, b[1]).top(x, b[1], x + c, b[3], 0.012, uv4, [cs(x, b[3]), cs(x + c, b[3]), cs(x, b[1]), cs(x + c, b[1])]);
        }
        // becos: faixa ao longo da polilinha (juntas redondas: um leque em cada canto)
        for (const a of F.alleys) {
            const P = a.pts, hw = Math.max(a.w / 2, 0.72), y = 0.016;
            for (let k = 0; k + 1 < P.length; k++) {
                const p = P[k], q = P[k + 1], L = hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = -(q[1] - p[1]) / L * hw, nz = (q[0] - p[0]) / L * hw;
                const bt = this._batch('open_earth$', p[0], p[1]), col = cs((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);      // (beco de terra batida: a referência da favela)
                const A = [p[0] + nx, y, p[1] + nz], B = [p[0] - nx, y, p[1] - nz], C2 = [q[0] - nx, y, q[1] - nz], D = [q[0] + nx, y, q[1] + nz];
                bt.tri(A, B, C2, up, [uv4(A[0], A[2]), uv4(B[0], B[2]), uv4(C2[0], C2[2])], col);
                bt.tri(A, C2, D, up, [uv4(A[0], A[2]), uv4(C2[0], C2[2]), uv4(D[0], D[2])], col);
                for (let t = 0; t < 8; t++) {                                       // tampa redonda na junta (sem fresta nas curvas)
                    const a0 = t / 8 * Math.PI * 2, a1 = (t + 1) / 8 * Math.PI * 2, Q0 = [q[0] + Math.cos(a0) * hw, y, q[1] + Math.sin(a0) * hw], Q1 = [q[0] + Math.cos(a1) * hw, y, q[1] + Math.sin(a1) * hw];
                    bt.tri([q[0], y, q[1]], Q0, Q1, up, [uv4(q[0], q[1]), uv4(Q0[0], Q0[2]), uv4(Q1[0], Q1[2])], col);
                }
            }
        }
        // quadra (cimento, linhas brancas, traves de futsal) e campinho (terra batida, linhas de cal, traves de madeira)
        const W1 = [0.93, 0.93, 0.9], POST = [0.85, 0.85, 0.82], WOOD = [0.42, 0.3, 0.18];
        for (const q of F.squares) {
            const quadra = q.kind === 'quadra', key = quadra ? 'open_concrete_over$' : 'open_dirt_over$', y = 0.018;
            this._batch(key, q.x0, q.z0).top(q.x0, q.z0, q.x1, q.z1, y, uv4, [cs(q.x0, q.z1), cs(q.x1, q.z1), cs(q.x0, q.z0), cs(q.x1, q.z0)]);
            const t = this._batch('trim', q.x0, q.z0), m = 1.2, lx0 = q.x0 + m, lz0 = q.z0 + m, lx1 = q.x1 - m, lz1 = q.z1 - m, lw = 0.12, ly = 0.022, mx = (q.x0 + q.x1) / 2, mz = (q.z0 + q.z1) / 2;
            const paint = this._batch('trimpaint', q.x0, q.z0), line = (x0, z0, x1, z1) => paint.solid(x0, z0, x1, z1, ly, ly + 0.01, W1);
            line(lx0, lz0, lx1, lz0 + lw); line(lx0, lz1 - lw, lx1, lz1); line(lx0, lz0, lx0 + lw, lz1); line(lx1 - lw, lz0, lx1, lz1); line(mx - lw / 2, lz0, mx + lw / 2, lz1);
            for (let k = 0; k < 16; k++) { const a0 = k / 16 * Math.PI * 2, r = Math.min(3, (lz1 - lz0) / 4); line(mx + Math.cos(a0) * r - lw, mz + Math.sin(a0) * r - lw, mx + Math.cos(a0) * r + lw, mz + Math.sin(a0) * r + lw); }
            const gw = quadra ? 1.6 : 2.4, gh = quadra ? 2.0 : 2.2, col = quadra ? POST : WOOD;
            for (const gx of [lx0, lx1]) {                                          // traves nas pontas (no sentido de x)
                t.solid(gx - 0.08, mz - gw - 0.08, gx + 0.08, mz - gw + 0.08, 0, gh, col);
                t.solid(gx - 0.08, mz + gw - 0.08, gx + 0.08, mz + gw + 0.08, 0, gh, col);
                t.solid(gx - 0.08, mz - gw - 0.08, gx + 0.08, mz + gw + 0.08, gh - 0.16, gh, col);
            }
        }
        // frades: concreto com a faixa amarela e preta no alto (sólidos para os carros também)
        F.bollards.forEach((b, i) => {
            const t = this._batch('trim', b.x, b.z), r = F.POST_R;
            t.solid(b.x - r, b.z - r, b.x + r, b.z + r, 0, 0.5, [0.62, 0.6, 0.56]);
            t.solid(b.x - r - 0.01, b.z - r - 0.01, b.x + r + 0.01, b.z + r + 0.01, 0.5, 0.62, [0.9, 0.74, 0.12]);
            t.solid(b.x - r - 0.01, b.z - r - 0.01, b.x + r + 0.01, b.z + r + 0.01, 0.62, 0.72, [0.14, 0.14, 0.14]);
            t.solid(b.x - r, b.z - r, b.x + r, b.z + r, 0.72, 0.9, [0.72, 0.7, 0.66]);
            this._collider('frade_' + F.id + '_' + i, b.x - r, b.z - r, b.x + r, b.z + r, 0.9);
        });
    }

    // FAVELA: postes de madeira com 'gato' (ligação clandestina): fiação embolada, fios cruzando a viela, caixas de emenda,
    // transformador remendado e luz fraca que pisca (algumas lâmpadas já queimaram). Mais lixo e entulho nas bordas das ruas de terra.
    _favelaPoles() {
        const rng = Pixel.rng(4242);
        const poles = [];                                              // { x, z, arm: 'x'|'z' }
        const trashKinds = ['trash', 'trash', 'trash', 'debris'];      // (sem a 'mancha': o disco escuro no chão de terra parecia um buraco)
        const dirt = (x, z, s = 0.8 + rng() * 0.5) => {                // sujeira num ponto (sprite baixo, sem balanço)
            const kind = trashKinds[Math.floor(rng() * trashKinds.length)], fr = this.props.pick(kind, rng());
            this._spriteQuad(this._batch('veg_lo', x, z), fr.index, fr.row, x, z, (PropSprites.FRAME / Config.art.ppu) * s, PropSprites.HEIGHT[kind], 0);
        };

        // Postes ao longo das ruas de terra da favela (alternando os lados) e sujeira nas bordas.
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'fav') continue;
            const hw = e.w / 2 + 1.4, L = e.len, P = {};
            const side = (s, o) => { RoadPlan.at(e, s, P); return [P.x - P.tz * o, P.z + P.tx * o, Math.abs(P.tz) > Math.abs(P.tx)]; };      // (normal à esquerda; true: rua no sentido de z)
            let sd = rng() < 0.5 ? 1 : -1;
            for (let s = 6 + rng() * 6; s < L - 4; s += 15 + rng() * 9) {
                const [px, pz, alongZ] = side(s, sd * hw);
                if (Favelas.walkable(px, pz)) poles.push({ x: px, z: pz, arm: alongZ ? 'x' : 'z', dir: alongZ ? Math.sign(P.tz * sd) || 1 : -Math.sign(P.tx * sd) || 1 });
                sd = -sd;
            }
            for (let s = 3 + rng() * 5; s < L - 2; s += 7 + rng() * 9) {
                if (rng() < 0.5) continue;
                const [dx, dz] = side(s, (rng() < 0.5 ? 1 : -1) * (hw + 0.5 + rng() * 0.8));
                if (Favelas.walkable(dx, dz)) dirt(dx, dz);
            }
        }
        // Postes dentro dos quarteirões da favela (vielas): dados vindos de CityGrid (props type 'pole').
        for (const blk of CityGrid.blocks) {
            if (blk.biome !== 'favela') continue;
            for (const p of blk.props) if (p.type === 'pole') poles.push({ x: p.x, z: p.z, arm: rng() < 0.5 ? 'x' : 'z', dir: rng() < 0.5 ? 1 : -1 });
        }

        const WOOD = [0.3, 0.2, 0.12], WOOD2 = [0.24, 0.16, 0.1];
        const WIRE = [[0.05, 0.05, 0.06], [0.08, 0.08, 0.09], [0.16, 0.16, 0.18], [0.5, 0.1, 0.09], [0.12, 0.2, 0.45], [0.75, 0.74, 0.68]];
        const wire = (x0, z0, x1, z1, y, c) => {                       // fio fino alinhado a um eixo, com barriga (3 trechos) no meio
            const trim = this._batch('trim', x0, z0), t = 0.03;
            if (Math.abs(x1 - x0) < 0.01 && Math.abs(z1 - z0) < 0.01) return;
            const n = Math.max(1, Math.round(hypot(x1 - x0, z1 - z0) / 5));
            for (let i = 0; i < n; i++) {
                const a = i / n, b = (i + 1) / n, mid = 1 - Math.abs((a + b) - 1);        // 0 nas pontas, 1 no centro
                const xa = x0 + (x1 - x0) * a, xb = x0 + (x1 - x0) * b, za = z0 + (z1 - z0) * a, zb = z0 + (z1 - z0) * b;
                const yy = y - 0.5 * mid * Math.min(1, hypot(x1 - x0, z1 - z0) / 12);
                trim.solid(Math.min(xa, xb) - t, Math.min(za, zb) - t, Math.max(xa, xb) + t, Math.max(za, zb) + t, yy, yy + 0.05, c);
            }
        };

        this._favLamps = [];
        this._favPoleList = poles;                                     // (FavelaDetail: os fios do gato para as casas)
        this.perches = this.perches || [];
        for (const p of poles) {
            this.perches.push({ x: p.x, z: p.z, y: 6.0 });                         // (o topo do poste de madeira)
            const trim = this._batch('trim', p.x, p.z), ax = p.arm === 'x';
            // Poste de madeira torto (dois troncos emendados), travessa e remendos.
            trim.solid(p.x - 0.15, p.z - 0.15, p.x + 0.15, p.z + 0.15, 0, 6.0, WOOD);
            trim.solid(p.x - 0.12, p.z - 0.12, p.x + 0.18, p.z + 0.18, 3.0, 3.6, WOOD2);
            trim.solid(ax ? p.x - 1.1 : p.x - 0.1, ax ? p.z - 0.1 : p.z - 1.1, ax ? p.x + 1.1 : p.x + 0.1, ax ? p.z + 0.1 : p.z + 1.1, 5.5, 5.65, WOOD2);
            // Gato: emboladão de fios no topo (cada fio com cor/altura/eixo/comprimento diferentes) + caixas de emenda + laços pendurados.
            const n = 7 + Math.floor(rng() * 5);
            for (let k = 0; k < n; k++) {
                const len = 0.8 + rng() * 2.4, y = 4.5 + rng() * 1.1, c = WIRE[Math.floor(rng() * WIRE.length)];
                const o = (rng() - 0.5) * 0.7, along = rng() < 0.5;
                const x0 = p.x + (along ? -len * rng() : o), z0 = p.z + (along ? o : -len * rng());
                trim.solid(x0, z0, x0 + (along ? len : 0.05), z0 + (along ? 0.05 : len), y, y + 0.05, c);
            }
            for (let k = 0; k < 3; k++) {
                const bx = p.x + (rng() - 0.5) * 1.1, bz = p.z + (rng() - 0.5) * 1.1, y = 4.6 + rng() * 0.8;
                trim.solid(bx - 0.14, bz - 0.12, bx + 0.14, bz + 0.12, y, y + 0.26, k === 0 ? [0.55, 0.52, 0.45] : [0.12, 0.12, 0.14]);
            }
            for (let k = 0; k < 2; k++) {
                const lx = p.x + (rng() - 0.5) * 1.6, lz = p.z + (rng() - 0.5) * 1.6;
                trim.solid(lx - 0.02, lz - 0.02, lx + 0.02, lz + 0.02, 3.9 + rng() * 0.5, 5.1, WIRE[Math.floor(rng() * 3)]);
            }
            if (rng() < 0.4) trim.solid(p.x + 0.3, p.z - 0.3, p.x + 1.0, p.z + 0.4, 4.9, 5.7, [0.34, 0.38, 0.34]);        // transformador remendado
            // Lâmpada fraca presa na travessa: tipo 0 = fraca e estável, 1 = pisca, 2 = quase morta, 3 = queimada.
            if (rng() < 0.7) {
                const hx = p.x + (ax ? p.dir : 0) * 1.0, hz = p.z + (ax ? 0 : p.dir) * 1.0;
                trim.solid(hx - 0.18, hz - 0.18, hx + 0.18, hz + 0.18, 5.15, 5.5, [0.7, 0.68, 0.55]);
                const r = rng(), type = r < 0.28 ? 0 : (r < 0.62 ? 1 : (r < 0.82 ? 2 : 3));
                this._favLamps.push({ x: hx, z: hz, type, ph: rng() * 6.28, timer: rng() * 2, on: rng() < 0.6 });
            }
        }
        // Fios ligando cada poste ao mais próximo (em "L": um trecho ao longo de X e outro ao longo de Z), em duas alturas — cruzam as vielas.
        for (let i = 0; i < poles.length; i++) {
            const a = poles[i];
            const near = [];
            for (let j = 0; j < poles.length; j++) {
                if (j === i) continue;
                const d = hypot(poles[j].x - a.x, poles[j].z - a.z);
                if (d < 34) near.push([d, j]);
            }
            near.sort((u, v) => u[0] - v[0]);
            for (const [, j] of near.slice(0, 2)) {
                if (j < i && near.length > 1 && rng() < 0.5) continue;                 // evita dobrar tudo
                const b = poles[j];
                for (let k = 0; k < 2; k++) {
                    const y = 5.45 - k * 0.3 - rng() * 0.15, c = WIRE[Math.floor(rng() * 4)], jx = (rng() - 0.5) * 0.4, jz = (rng() - 0.5) * 0.4;
                    wire(a.x + jx, a.z + jz, b.x + jx, a.z + jz, y, c);
                    wire(b.x + jx, a.z + jz, b.x + jx, b.z + jz, y - 0.05, c);
                }
            }
        }

        // Luz precária: 2 brilhos por lâmpada (cabeça pequena + poça fraca no chão), amarelo-esverdeado doente.
        this.favGlow = new GlowGrid(this.scene, 'favGlow', this._favLamps.flatMap((l) => [[l.x, l.z], [l.x, l.z]])).under();
        this._favLamps.forEach((l) => {
            l.a = this.favGlow.alloc(l.x, l.z); l.b = this.favGlow.alloc(l.x, l.z);
            this.favGlow.place(l.a, l.x, 5.5, l.z, 1.8);
            this.favGlow.place(l.b, l.x, WorldBuilder.POOL_Y, l.z, 9);
        });
        this.favGlow.seal();
        this._favT = 0;
    }

    // Pisca-pisca da iluminação da favela (só à noite). Só a LÂMPADA pisca: a poça de luz no chão fica no brilho médio do tipo
    // (uma lâmpada falhando não apaga e acende o chão inteiro a cada fração de segundo — aquilo lia como o chão piscando).
    static get POOL_STEADY() { return [0.6, 0.5, 0.08]; }
    _favFlicker(dt) {
        const g = this.favGlow, list = this._favLamps;
        if (!g || !list || !list.length) return;
        const q = this._lampLevel || 0;
        if (q <= 0) {
            if (this._favOn) { for (const l of list) { g.off(l.a); g.off(l.b); } g.flush(); this._favOn = false; }
            return;
        }
        this._favOn = true;
        this._favT += dt;
        for (const l of list) {
            if (!Zones.near(l.x, l.z, 12)) continue;               // fora da tela: o pisca-pisca não aparece — não reenvia esses quads
            let f = 0;
            if (l.type === 0) f = 0.6 + 0.1 * Math.sin(this._favT * 3.1 + l.ph) + 0.05 * Math.sin(this._favT * 11 + l.ph);
            else if (l.type === 1) {
                l.timer -= dt;
                if (l.timer <= 0) { l.on = Math.random() < 0.65; l.timer = l.on ? 0.3 + Math.random() * 2.2 : 0.04 + Math.random() * 0.2; }
                f = l.on ? 0.7 : 0;
            } else if (l.type === 2) {
                l.timer -= dt;
                if (l.timer <= 0) { l.on = Math.random() < 0.22; l.timer = l.on ? 0.05 + Math.random() * 0.15 : 0.6 + Math.random() * 3.5; }
                f = l.on ? 0.9 : 0.04;
            }
            const a = f * q, pool = WorldBuilder.POOL_STEADY[l.type] * q;
            if (a > 0.01) g.color(l.a, 0.95, 0.88, 0.5, 0.75 * a); else g.off(l.a);
            l.cur = a;                                                                  // (a força da lâmpada agora: o campo de luz da noite)
            if (pool > 0.01 && !NightLights.on) g.color(l.b, 0.9, 0.8, 0.4, 0.3 * pool); else g.off(l.b);
        }
        g.flush();
    }

    // Brilho das lojas à noite: uma poça de luz colorida (cor do letreiro) na calçada em frente a cada loja.
    _shopGlow() {
        const list = [];
        for (const blk of CityGrid.blocks) for (const l of blk.lots) for (const s of l.shops || []) {
            const c = Pixel.hex(TileFactory.SHOPS[s.kind].sign), m = s.a + 3, o = 2.6;
            list.push({ x: s.side === 'W' ? l.x0 - o : (s.side === 'E' ? l.x1 + o : m), z: s.side === 'S' ? l.z0 - o : (s.side === 'N' ? l.z1 + o : m), c: [c[0] / 255, c[1] / 255, c[2] / 255] });
        }
        this.shopGlow = new GlowGrid(this.scene, 'shopGlow', list.map((s) => [s.x, s.z])).under();
        this._shopIds = list.map((s) => { const i = this.shopGlow.alloc(s.x, s.z); this.shopGlow.place(i, s.x, 0.26, s.z, 9); this.shopGlow.color(i, s.c[0], s.c[1], s.c[2], 0.42); s.id = i; return s; });
        this.shopGlow.seal();
        this.shopGlow.setLevel(0);
        this.shopList = list;
        if (NightLights.on) for (const b of this.shopGlow.batches) b.mesh.layerMask = 0;      // (as poças das lojas viram luz de verdade: nenhuma câmera as desenha)
    }

    // Helipontos NO TELHADO (Rooftops): laje de concreto com anel e H amarelos sobre o telhado, e a escada externa de metal (lance de
    // degraus com corrimão, pilares até o chão e o patamar que passa pelo vão da platibanda). Os helicópteros: Game._spawnChoppers.
    _helipads() {
        const slab = [0.46, 0.48, 0.5], yel = [0.95, 0.8, 0.15], iron = [0.32, 0.34, 0.37], tread = [0.5, 0.52, 0.55], red = [0.75, 0.16, 0.12];
        for (const pad of Rooftops.pads) {
            const { x: cx, z: cz, H, P } = pad, t = this._batch('trim', cx, cz), y = H + 0.02;
            t.solid(cx - P, cz - P, cx + P, cz + P, y, y + 0.08, slab);
            const w = 0.32, e = P - 0.7, yy = y + 0.08, yt = yy + 0.03;                    // anel amarelo
            t.solid(cx - e, cz - e, cx + e, cz - e + w, yy, yt, yel); t.solid(cx - e, cz + e - w, cx + e, cz + e, yy, yt, yel);
            t.solid(cx - e, cz - e, cx - e + w, cz + e, yy, yt, yel); t.solid(cx + e - w, cz - e, cx + e, cz + e, yy, yt, yel);
            const k = P / 7;                                                               // o "H"
            t.solid(cx - 2.6 * k, cz - 3.2 * k, cx - 1.8 * k, cz + 3.2 * k, yy, yt, yel);
            t.solid(cx + 1.8 * k, cz - 3.2 * k, cx + 2.6 * k, cz + 3.2 * k, yy, yt, yel);
            t.solid(cx - 1.8 * k, cz - 0.4 * k, cx + 1.8 * k, cz + 0.4 * k, yy, yt, yel);
            for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) t.solid(cx + sx * (P - 0.25) - 0.15, cz + sz * (P - 0.25) - 0.15, cx + sx * (P - 0.25) + 0.15, cz + sz * (P - 0.25) + 0.15, yy, yy + 0.25, red);   // luzes

            // Escada: (u ao longo do lance, w para fora da parede) → retângulo no mundo.
            const { o, a, n, Lr, Ld } = pad, W = Rooftops.W;
            const R = (u0, w0, u1, w1, y0, y1, c) => {
                const p = [o.x + a.x * u0 + n.x * w0, o.z + a.z * u0 + n.z * w0], q = [o.x + a.x * u1 + n.x * w1, o.z + a.z * u1 + n.z * w1];
                this._batch('trim', p[0], p[1]).solid(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]), y0, y1, c);
            };
            const steps = Math.max(4, Math.round(H / 0.32)), du = Lr / steps;
            for (let i = 0; i < steps; i++) {
                const yh = H * (i + 1) / steps;
                R(i * du, 0.1, (i + 1) * du + 0.02, W - 0.1, yh - 0.1, yh, tread);
            }
            const rail = 0.95, segs = Math.ceil(Lr / 1.2);                               // longarinas e corrimão (dos dois lados)
            for (let i = 0; i < segs; i++) {
                const u0 = (Lr * i) / segs, u1 = (Lr * (i + 1)) / segs, h0 = (H * i) / segs, h1 = (H * (i + 1)) / segs;
                for (const [w0, w1] of [[0, 0.1], [W - 0.1, W]]) {
                    R(u0, w0, u1, w1, Math.max(0, h0 - 0.35), h1, iron);
                    R(u0, w0, u1, w1, h0 + rail - 0.06, h1 + rail, iron);
                    R(u0, w0, u0 + 0.08, w1, h0, h0 + rail, iron);
                }
            }
            R(Lr, 0, Lr + Ld, W, H - 0.15, H, tread);                                       // patamar (por cima da platibanda aberta)
            R(Lr, -0.6, Lr + Ld, 0, H - 0.15, H + 0.01, tread);
            R(Lr, W - 0.1, Lr + Ld, W, H, H + rail, iron); R(Lr + Ld - 0.1, 0, Lr + Ld, W, H, H + rail, iron);
            for (let u = Lr * 0.5; u <= Lr + Ld; u += Lr * 0.5) for (const w0 of [0, W - 0.18]) R(u - 0.18, w0, u, w0 + 0.18, 0, H * Math.min(1, u / Lr) - 0.12, iron);   // pilares
            const [x0, z0, x1, z1] = pad.solid;
            this._collider(`stair_${cx.toFixed(0)}`, x0, z0, x1, z1, 2);
        }
    }

    // Contêineres e vegetação vindos de CityGrid.blocks[].props.
    _props() {
        const trimAt = (x, z) => this._batch('trim', x, z), hideAt = (x, z) => this._batch('hide_top', x, z);
        const rng = Pixel.rng(77);
        const base = PropSprites.FRAME / Config.art.ppu;

        const SIDE = { dumpster: [0.16, 0.32, 0.21], crate_big: [0.5, 0.33, 0.16], crate: [0.5, 0.33, 0.16], barrel: [0.32, 0.35, 0.4] };
        const ironC = [[0.12, 0.13, 0.14], [0.13, 0.2, 0.17], [0.66, 0.66, 0.63]], postC = [0.28, 0.3, 0.34], wallC = [0.74, 0.71, 0.66], capC = [0.86, 0.84, 0.8];

        // Grades e muros dos quintais: grade = gradil de ferro sobre uma mureta (o da frente dos prédios do Rio); muro = concreto com capa clara.
        for (const blk of CityGrid.blocks.concat(CityGrid.extraBlocks || [])) {
            for (const f of blk.fences || []) {
                const trim = trimAt(f.x0, f.z0);
                if (f.kind === 'wall') {
                    trim.solid(f.x0, f.z0, f.x1, f.z1, 0.18, f.h - 0.12, f.color || wallC);
                    trim.solid(f.x0 - 0.04, f.z0 - 0.04, f.x1 + 0.04, f.z1 + 0.04, f.h - 0.12, f.h, f.cap || capC);
                    if (f.grade) {                                                  // grade de lanças por cima do muro (frente da casa)
                        const alongX = (f.x1 - f.x0) >= (f.z1 - f.z0), len = alongX ? f.x1 - f.x0 : f.z1 - f.z0, my = (f.z0 + f.z1) / 2, mx = (f.x0 + f.x1) / 2, t = 0.025, gy = f.h + 0.55;
                        alongX ? trim.solid(f.x0, my - t, f.x1, my + t, gy - 0.05, gy, postC) : trim.solid(mx - t, f.z0, mx + t, f.z1, gy - 0.05, gy, postC);
                        for (let s = 0.2; s < len - 0.1; s += 0.6) { const px = alongX ? f.x0 + s : mx, pz = alongX ? my : f.z0 + s; trim.solid(px - t, pz - t, px + t, pz + t, f.h, gy + 0.12, postC); }
                    }
                } else if (f.kind === 'gate') {                                     // portão de garagem: chapa com quadro e friso
                    const alongX = (f.x1 - f.x0) >= (f.z1 - f.z0), my = (f.z0 + f.z1) / 2, mx = (f.x0 + f.x1) / 2, c = f.color, dk = c.map((v) => v * 0.7);
                    alongX ? trim.solid(f.x0, my - 0.05, f.x1, my + 0.05, 0.05, f.h, c) : trim.solid(mx - 0.05, f.z0, mx + 0.05, f.z1, 0.05, f.h, c);
                    alongX ? trim.solid(f.x0, my - 0.08, f.x1, my + 0.08, f.h * 0.62, f.h * 0.62 + 0.08, dk) : trim.solid(mx - 0.08, f.z0, mx + 0.08, f.z1, f.h * 0.62, f.h * 0.62 + 0.08, dk);
                    for (const e of [0, 1]) { const px = alongX ? (e ? f.x1 : f.x0) : mx, pz = alongX ? my : (e ? f.z1 : f.z0); trim.solid(px - 0.16, pz - 0.16, px + 0.16, pz + 0.16, 0, f.h + 0.15, capC); }
                } else if (f.kind === 'wood') {                                    // cerca de roça: mourões de madeira e duas réguas
                    const alongX = (f.x1 - f.x0) >= (f.z1 - f.z0), len = alongX ? f.x1 - f.x0 : f.z1 - f.z0, my = (f.z0 + f.z1) / 2, mx = (f.x0 + f.x1) / 2, t = 0.06;
                    for (const y of [f.h * 0.45, f.h * 0.85]) alongX ? trim.solid(f.x0, my - t, f.x1, my + t, y - 0.07, y + 0.07, [0.5, 0.36, 0.22]) : trim.solid(mx - t, f.z0, mx + t, f.z1, y - 0.07, y + 0.07, [0.5, 0.36, 0.22]);
                    for (let s = 0; s <= len + 0.01; s += 2.2) { const px = alongX ? f.x0 + Math.min(s, len) : mx, pz = alongX ? my : f.z0 + Math.min(s, len); trim.solid(px - 0.12, pz - 0.12, px + 0.12, pz + 0.12, 0, f.h + 0.1, [0.38, 0.27, 0.16]); }
                } else {
                    const alongX = (f.x1 - f.x0) >= (f.z1 - f.z0), len = alongX ? f.x1 - f.x0 : f.z1 - f.z0, my = (f.z0 + f.z1) / 2, mx = (f.x0 + f.x1) / 2, low = 0.62;
                    const iron = ironC[Math.floor(Pixel.hash(Math.round(f.x0 * 5), Math.round(f.z0 * 5), 61) * 3)];
                    // (from s to s + l along the railing, t to each side of its middle)
                    const bar = (s, l, t, y0, y1, skip = '') => (alongX ? trim.solid(f.x0 + s, my - t, f.x0 + s + l, my + t, y0, y1, iron, skip) : trim.solid(mx - t, f.z0 + s, mx + t, f.z0 + s + l, y0, y1, iron, skip));
                    trim.solid(f.x0, f.z0, f.x1, f.z1, 0.18, low - 0.06, wallC);
                    trim.solid(f.x0 - 0.03, f.z0 - 0.03, f.x1 + 0.03, f.z1 + 0.03, low - 0.06, low, capC);
                    for (const y of [low + 0.1, f.h - 0.12]) bar(0, len, 0.02, y, y + 0.04);
                    const posts = Math.max(1, Math.round(len / 2.2)), bars = Math.max(1, Math.round(len / 0.16));
                    for (let i = 0; i <= posts; i++) bar((len - 0.07) * i / posts, 0.07, 0.035, low, f.h + 0.04);
                    for (let i = 1; i < bars; i++) bar(len * i / bars - 0.011, 0.022, 0.011, low, f.h, 't');
                }
            }
        }

        // CANTEIRO: árvore ou arbusto que cai em calçada, praça ou pátio de piso ganha o canteirinho (meio-fio de concreto e a terra); no
        // asfalto, nada nasce. Em gramado, terra e areia, a planta fica direto no chão.
        const groundOf = (blk, x, z) => {
            if (RoadPlan.onAsphalt(x, z, 0.4)) return 'road';
            if (!blk || blk.virtual || blk.biome === 'favela' || blk.district === 'favela') return 'soil';
            const paved = blk.ground === 'plaza' || blk.ground === 'concrete';
            if (blk.open) return paved ? 'paved' : 'soil';
            const F = blk.footPoly, inFoot = F ? RoadPlan.inPoly(F, x, z) : (blk.foot && x > blk.foot[0] && x < blk.foot[2] && z > blk.foot[1] && z < blk.foot[3]);
            return !inFoot || paved ? 'paved' : 'soil';
        };
        this._canteiro = (x, z, r) => {
            const t = trimAt(x, z), w = 0.1, curb = [0.6, 0.59, 0.57], soil = [0.24, 0.19, 0.14];
            // (acima do piso da calçada, que é elevada: Config.city.curbHeight; the "gola" of the sidewalks of Rio: a square of earth nearly flush
            // with the pavement inside a thin border, not a box)
            const y1 = Config.city.curbHeight + 0.05, ys = Config.city.curbHeight + 0.03;
            t.solid(x - r, z - r, x + r, z - r + w, 0, y1, curb); t.solid(x - r, z + r - w, x + r, z + r, 0, y1, curb);
            t.solid(x - r, z - r + w, x - r + w, z + r - w, 0, y1, curb); t.solid(x + r - w, z - r + w, x + r, z + r - w, 0, y1, curb);
            t.solid(x - r + w, z - r + w, x + r - w, z + r - w, 0, ys, soil);
        };
        const plants = { oak: 1.0, ipe: 1.0, jungle: 1.0, juca: 0.9, orchard: 0.8, palm: 0.75, banana: 0.75, cypress: 0.7, pine: 0.9, araucaria: 0.9, bush: 0.75, flowers: 0.6, fern: 0.6 };
        for (const [blk, props] of CityGrid.blocks.concat(CityGrid.extraBlocks || []).map((b) => [b, b.props]).concat([[null, CityGrid.coastProps]])) {
            for (const p of props) {
                if ((p.type === 'tree' || p.type === 'prop') && plants[p.kind]) {
                    const gnd = groundOf(blk, p.x, p.z);
                    if (gnd === 'road') continue;
                    if (gnd === 'paved') this._canteiro(p.x, p.z, plants[p.kind]);
                }
                if (p.type === 'hide') {
                    const x0 = p.x - p.w / 2, x1 = p.x + p.w / 2, z0 = p.z - p.d / 2, z1 = p.z + p.d / 2;
                    if (typeof ProcSurf !== 'undefined' && ProcSurf.on) { this._hide3d(trimAt(x0, z0), p, x0, z0, x1, z1); continue; }      // (em polígonos: sem o atlas do topo)
                    trimAt(x0, z0).walls(x0, z0, x1, z1, 0.18, p.h, () => [0, 0], SIDE[p.kind]);
                    const [u0, v0, u1, v1] = HideSprites.rects[p.kind];
                    hideAt(x0, z0).top(x0, z0, x1, z1, p.h + 0.01, (x, z) => [u0 + ((x - x0) / (x1 - x0)) * (u1 - u0), v0 + ((z1 - z) / (z1 - z0)) * (v1 - v0)]);
                    continue;
                }
                if (p.type === 'tree' || p.type === 'prop' || p.type === 'tuft') {
                    const fr = this.props.pick(p.kind, rng());
                    const high = PropSprites.HEIGHT[p.kind] > 2;
                    this._spriteQuad(this._batch(high ? 'veg_hi' : 'veg_lo', p.x, p.z), fr.index, fr.row, p.x, p.z, base * p.s, PropSprites.HEIGHT[p.kind]);
                    continue;
                }
                if (p.type !== 'container') continue;
                const c = BABYLON.Color3.FromHexString(p.color);
                const col = [c.r, c.g, c.b], trim = trimAt(p.x, p.z);
                const x0 = p.x - p.w / 2, z0 = p.z - p.d / 2;
                trim.solid(x0, z0, x0 + p.w, z0 + p.d, 0.18, 0.18 + p.h, col);
                // Nervuras escuras no topo (leitura de "contêiner").
                const dark = [c.r * 0.55, c.g * 0.55, c.b * 0.55];
                const alongX = p.w > p.d;
                const n = 5;
                for (let k = 1; k < n; k++) {
                    const f = k / n;
                    if (alongX) trim.solid(x0 + p.w * f - 0.07, z0 + 0.1, x0 + p.w * f + 0.07, z0 + p.d - 0.1, 0.18 + p.h, 0.18 + p.h + 0.04, dark);
                    else trim.solid(x0 + 0.1, z0 + p.d * f - 0.07, x0 + p.d - 0.1, z0 + p.d * f + 0.07, 0.18 + p.h, 0.18 + p.h + 0.04, dark);
                }
                this._collider(`cnt_${p.x.toFixed(0)}_${p.z.toFixed(0)}`, x0, z0, x0 + p.w, z0 + p.d, p.h);
            }
        }
    }

    // CASA DE MÁQUINAS em polígonos (no lugar das texturas machtop/machside): a caixa de chapa, os MONTANTES a cada ~1 u, o rufo claro
    // em cima e a tampa com a aba, uma VENEZIANA (lâminas em degrau) e a PORTINHOLA de inspeção num lado, e a GRELHA de exaustão na tampa.
    _machine3d(t, bx, bz, bw, bd, H, bh, k) {
        const x1 = bx + bw, z1 = bz + bd, sheet = [0.56, 0.56, 0.55], post = [0.4, 0.42, 0.44], cap = [0.62, 0.62, 0.61], dark = [0.2, 0.21, 0.23];
        t.solid(bx, bz, x1, z1, H, H + bh, sheet);
        t.solid(bx - 0.06, bz - 0.06, x1 + 0.06, z1 + 0.06, H + bh, H + bh + 0.06, cap);                                   // a tampa com a aba
        t.solid(bx - 0.02, bz - 0.02, x1 + 0.02, z1 + 0.02, H, H + 0.12, [0.5, 0.48, 0.44]);                              // a sujeira embaixo
        for (const [ax, az, L, along] of [[bx, bz, bw, 'x'], [bx, z1, bw, 'x'], [bx, bz, bd, 'z'], [x1, bz, bd, 'z']]) {
            const n = Math.max(1, Math.round(L));
            for (let i = 1; i < n; i++) {
                const c = (along === 'x' ? ax : az) + L * i / n;
                if (along === 'x') t.solid(c - 0.03, az - 0.025, c + 0.03, az + 0.025, H + 0.12, H + bh, post);
                else t.solid(ax - 0.025, c - 0.03, ax + 0.025, c + 0.03, H + 0.12, H + bh, post);
            }
        }
        // a veneziana e a portinhola no lado sul (z = bz), a grelha na tampa
        const lw = Math.min(0.9, bw * 0.35), lx = bx + 0.25, ly0 = H + bh * 0.25, ly1 = H + bh * 0.85;
        t.solid(lx, bz - 0.03, lx + lw, bz, ly0, ly1, dark);
        for (let y = ly0 + 0.05; y < ly1 - 0.03; y += 0.09) t.solid(lx + 0.03, bz - 0.06, lx + lw - 0.03, bz - 0.03, y, y + 0.04, [0.62, 0.65, 0.69], 'new');      // (as costas na chapa; as pontas têm 3 cm)
        if (bw > 1.9) { const dx = x1 - 0.85; t.solid(dx, bz - 0.025, dx + 0.6, bz, H + 0.2, H + Math.min(bh - 0.1, 1.5), [0.66, 0.68, 0.71]); t.solid(dx + 0.48, bz - 0.05, dx + 0.53, bz - 0.025, H + 0.7, H + 0.85, dark); }
        const gx = bx + bw * 0.33, gz = bz + bd * 0.3, gw = bw * 0.37, gd = bd * 0.27, gy = H + bh + 0.06;
        t.solid(gx, gz, gx + gw, gz + gd, gy, gy + 0.05, dark);
        for (let z = gz + 0.05; z < gz + gd - 0.03; z += 0.08) t.solid(gx + 0.03, z, gx + gw - 0.03, z + 0.035, gy + 0.05, gy + 0.08, [0.55, 0.58, 0.62], 'ew');
    }

    // ESCONDERIJO EM POLÍGONOS (no lugar das laterais lisas + o topo pintado do atlas HideSprites): a CAÇAMBA de lixo (o corpo verde, a base,
    // as rodinhas, as duas tampas com nervuras, o puxador e o lixo aparecendo pela fresta), os CAIXOTES de madeira (tábuas em relevo nos
    // lados, a moldura e a travessa em X em cima, as quinas de metal) e o LATÃO (o tambor com os aros, a tampa e o bocal).
    _hide3d(t, p, x0, z0, x1, z1) {
        const y0 = 0.18, h = p.h, alongX = x1 - x0 >= z1 - z0;
        if (p.kind === 'dumpster') {
            const g = [0.16, 0.33, 0.21], gD = [0.11, 0.22, 0.15], lid = [0.22, 0.45, 0.3], dark = [0.07, 0.08, 0.09];
            t.solid(x0 + 0.06, z0 + 0.06, x1 - 0.06, z1 - 0.06, y0 + 0.14, h - 0.1, g);
            t.solid(x0 + 0.02, z0 + 0.02, x1 - 0.02, z1 - 0.02, y0 + 0.1, y0 + 0.2, gD);                      // a base
            t.solid(x0, z0, x1, z1, h - 0.12, h - 0.04, [0.2, 0.39, 0.26]);                                       // a borda de cima
            for (const [cx, cz] of [[x0 + 0.18, z0 + 0.18], [x1 - 0.18, z0 + 0.18], [x0 + 0.18, z1 - 0.18], [x1 - 0.18, z1 - 0.18]]) t.solid(cx - 0.08, cz - 0.08, cx + 0.08, cz + 0.08, y0, y0 + 0.12, dark);
            const half = (a0, a1) => {                                                                         // uma tampa (a0..a1 ao longo do lado comprido)
                const r = alongX ? [a0, z0 + 0.05, a1, z1 - 0.05] : [x0 + 0.05, a0, x1 - 0.05, a1];
                t.solid(r[0], r[1], r[2], r[3], h - 0.04, h + 0.03, lid);
                for (let k = 1; k <= 3; k++) {
                    const f = k / 4;
                    if (alongX) { const z = r[1] + (r[3] - r[1]) * f; t.solid(r[0] + 0.08, z - 0.025, r[2] - 0.08, z + 0.025, h + 0.03, h + 0.055, [0.3, 0.58, 0.39]); }
                    else { const x = r[0] + (r[2] - r[0]) * f; t.solid(x - 0.025, r[1] + 0.08, x + 0.025, r[3] - 0.08, h + 0.03, h + 0.055, [0.3, 0.58, 0.39]); }
                }
            };
            const a0 = alongX ? x0 : z0, a1 = alongX ? x1 : z1, am = (a0 + a1) / 2;
            half(a0 + 0.04, am - 0.03); half(am + 0.03, a1 - 0.04);
            // o lixo aparecendo pela fresta do meio e o puxador na frente
            if (alongX) { t.solid(am - 0.12, p.z - 0.25, am + 0.1, p.z - 0.05, h - 0.02, h + 0.06, [0.85, 0.82, 0.74]); t.solid(am - 0.06, p.z + 0.1, am + 0.12, p.z + 0.3, h - 0.02, h + 0.05, [0.78, 0.35, 0.24]); t.solid(am - 0.15, z0 - 0.04, am + 0.15, z0 + 0.02, h - 0.4, h - 0.3, dark); }
            else { t.solid(p.x - 0.25, am - 0.12, p.x - 0.05, am + 0.1, h - 0.02, h + 0.06, [0.85, 0.82, 0.74]); t.solid(p.x + 0.1, am - 0.06, p.x + 0.3, am + 0.12, h - 0.02, h + 0.05, [0.78, 0.35, 0.24]); t.solid(x0 - 0.04, am - 0.15, x0 + 0.02, am + 0.15, h - 0.4, h - 0.3, dark); }
        } else if (p.kind === 'crate' || p.kind === 'crate_big') {
            const wood = [0.66, 0.46, 0.25], slat = [0.55, 0.37, 0.19], metal = [0.78, 0.8, 0.83];
            t.solid(x0 + 0.03, z0 + 0.03, x1 - 0.03, z1 - 0.03, y0, h, wood);
            const n = 3, H = h - y0;
            for (let k = 0; k < n; k++) {                                                                     // as tábuas dos lados, em relevo
                const ya = y0 + H * (k + 0.12) / n, yb = y0 + H * (k + 0.88) / n;
                t.solid(x0, z0, x1, z0 + 0.03, ya, yb, slat); t.solid(x0, z1 - 0.03, x1, z1, ya, yb, slat);
                t.solid(x0, z0 + 0.03, x0 + 0.03, z1 - 0.03, ya, yb, slat); t.solid(x1 - 0.03, z0 + 0.03, x1, z1 - 0.03, ya, yb, slat);
            }
            const b = 0.07;                                                                                    // a moldura de cima e a travessa em X
            t.solid(x0, z0, x1, z0 + b, h, h + 0.03, slat); t.solid(x0, z1 - b, x1, z1, h, h + 0.03, slat);
            t.solid(x0, z0 + b, x0 + b, z1 - b, h, h + 0.03, slat); t.solid(x1 - b, z0 + b, x1, z1 - b, h, h + 0.03, slat);
            const hd = Math.hypot(x1 - x0, z1 - z0) / 2 - 0.08;
            const q = Math.SQRT1_2;
            t.obox(p.x, p.z, q, q, hd, 0.035, h, h + 0.028, slat); t.obox(p.x, p.z, q, -q, hd, 0.035, h, h + 0.028, slat);
            for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) t.solid(cx - 0.04, cz - 0.04, cx + 0.04, cz + 0.04, h - 0.06, h + 0.035, metal);
        } else {
            const r = Math.min(x1 - x0, z1 - z0) / 2, body = [0.36, 0.41, 0.47], rim = [0.28, 0.32, 0.37];
            t.cyl(p.x, p.z, r * 0.94, y0, h, body, 14);
            for (const f of [0.28, 0.72]) { const y = y0 + (h - y0) * f; t.cyl(p.x, p.z, r, y - 0.03, y + 0.03, rim, 14); }
            t.cyl(p.x, p.z, r, h - 0.03, h + 0.01, rim, 14);
            t.cyl(p.x, p.z, r * 0.78, h + 0.01, h + 0.02, [0.3, 0.34, 0.4], 14);
            t.cyl(p.x - r * 0.45, p.z, 0.05, h + 0.01, h + 0.05, [0.22, 0.25, 0.29], 6);
        }
    }

    // Colisor só para a física: aqui é só a medida da caixa; o nó e o corpo nascem quando ele chega perto (core/ColliderStreamer.js).
    _collider(name, x0, z0, x1, z1, h, mask = 0) {
        this.colliders.push({ name, x: (x0 + x1) / 2, z: (z0 + z1) / 2, rotY: 0, sx: x1 - x0, sy: h, sz: z1 - z0, mask });
    }

    // ---------------------------------------------------------- malhas finais
    _flush() {
        const M = this.mats;
        const matFor = (key) => {
            if (key === 'veg_hi') return this.props.hiMaterial;
            if (key === 'veg_lo') return this.props.loMaterial;
            if (key === 'broad') return M.broad;
            if (key === 'bsidewalk') return M.bsidewalk;
            if (key === 'bcurb') return M.bcurb;
            if (key === 'btrim') return M.bsolid;
            if (key === 'xroad') return M.xroad;
            if (key === 'xsidewalk') return M.xsidewalk;
            if (key === 'xcurb') return M.xcurb;
            if (key === 'xtrim') return M.xsolid;
            if (key === 'shop') return M.shop;
            if (key === 'shop3') return M.shop3;
            if (key === 'shopglass') return M.shopglass;
            if (key === 'shoptext') return M.shoptext;
            if (key === 'shoproom') return M.shoproom;
            if (key === 'road_dirt') return M.dirt_over;                            // (a via de terra a 8 mm do chão de terra da favela)
            if (key === 'road_earth') return M.earth_over;
            if (key === 'road_concrete') return M.concrete_over;
            if (key === 'asphalt_low') return M.asphalt;                           // (under the streets, at the corners: _kerb)
            if (key === 'gutter') return M.gutter;
            if (key === 'asphalt') return M.asphalt_over;
            if (key === 'sett' || key.startsWith('sidewalk')) return M[key];
            if (key === 'curb') return M.curb;
            if (key === 'trim') return M.solid;
            if (key === 'trimpaint') return M.trimpaint;
            if (key === 'hide_top') return M.hide;
            if (key === 'ao') return M.ao;
            if (key === 'decal' || key === 'xdecal') return M.decal;                // ('xdecal': on the deck of the viaducts)
            if (key === 'signs') return M.signs;
            if (key === 'machtop' || key === 'machside') return M[key];
            if (key.startsWith('open_') || key.startsWith('yard_')) return M[key.slice(key.indexOf('_') + 1)];
            if (key.startsWith('blend_')) return M[key];
            if (key.startsWith('walls_')) return M.facades[key.slice(6)];
            if (key.startsWith('roof_')) return M.roofs[key.slice(5)];
            throw new Error('batch sem material: ' + key);
        };

        // Sombras: as malhas por material NÃO projetam sombra (seriam dezenas de draws no mapa de sombra). Em vez disso, cada
        // pedaço ganha UMA malha "fantasma" (só posições, material sem cor nem profundidade) com a geometria de todos os
        // casters dele: 1 draw por pedaço no mapa de sombra.
        const proxies = new Map();
        for (const full of Object.keys(this.batches)) {
            const batch = this.batches[full];
            if (batch.trees) for (const m of Trees3D.build(this.scene, [batch], 'world_' + full, this.shadow)) this.meshes.push(m);      // árvores 3D (render/Trees3D.js)
            if (batch.empty) continue;
            const at = full.indexOf('@'), key0 = at < 0 ? full : full.slice(0, at);       // 'walls_brick0@1,-2' -> 'walls_brick0'
            const shaded = key0.endsWith('$'), key = shaded ? key0.slice(0, -1) : key0;      // 'sidewalk$' = chão tingido pelo relevo (vertex colors)
            const isTrim = key === 'trim' || key === 'trimpaint' || key === 'xtrim' || key === 'btrim', isClay = key === 'roof_clay';
            const isVeg = key.startsWith('veg_'), isBlend = key.startsWith('blend_') || key === 'ao', isWall3 = key.startsWith('walls_') && typeof Walls3D !== 'undefined' && Walls3D.on;
            const isShop3 = key === 'shop3' || key === 'shopglass' || key === 'shoptext' || key === 'shoproom', isStreet = key === 'asphalt' || key === 'asphalt_low' || key === 'sett';
            const mesh = batch.build('world_' + full, this.scene, matFor(key), { vertexColors: isTrim || isClay || isVeg || shaded || isBlend || isWall3 || isShop3 || isStreet, receiveShadows: !isVeg && key !== 'ao', alwaysActive: at < 0, relief: true, uvs: !isTrim && key !== 'shop3', fine: isBlend || /^(road|asphalt|broad|zebra|decal)/.test(key) });
            this.meshes.push(mesh);
            if (key === 'decal') mesh.alphaIndex = -120;                                     // (blended marks of the asphalt: under tyre tracks, −110, blood…)
            if (isBlend || key === 'shopglass') mesh.hasVertexAlpha = true;                  // (o alfa por vértice é o degradê da faixa: GroundBlend; e o vidro das vitrines)
            if (key === 'veg_hi') {                                                          // copas: desenham DEPOIS de pedestres, carros e sprites do chao (que nao escrevem profundidade), sempre por cima
                mesh.renderingGroupId = 1; mesh.alphaIndex = -1;
            }
            // Estruturas ACIMA de quem passa (viaduto, coberturas): camada 1, por cima de pedestres e do jogador.
            // Desenham ANTES dos carros (lote de carros: alphaIndex -3) e gravam profundidade: carro EM CIMA do viaduto passa no teste e
            // aparece; carro EMBAIXO fica escondido pelo tabuleiro (antes o tabuleiro vinha depois e cobria até quem estava em cima). O
            // trecho em cima do jogador some inteiro (RoofCut: sem profundidade), então quem está embaixo, perto dele, continua à vista.
            if (key0.startsWith('x') || key0.startsWith('open_x')) { mesh.renderingGroupId = 1; mesh.alphaIndex = key === 'xdecal' ? -4 : -5; }      // (the paint over the deck, under the cars)

            if (isTrim) { if (this.shadow && key !== 'trimpaint' && Config.perf.trimShadow !== false) this.shadow.addShadowCaster(mesh); continue; }       // acabamentos (pedaços pequenos) projetam a própria sombra
            const caster = key.startsWith('walls_') || key.startsWith('roof_') || key === 'hide_top' || key === 'machside' || key === 'machtop';
            if (!caster || !this.shadow) continue;
            const pk = at < 0 ? '' : full.slice(at);
            let px = proxies.get(pk);
            if (!px) proxies.set(pk, px = { parts: [], nv: 0, ni: 0 });
            px.parts.push([batch.pos, batch.idx]); px.nv += batch.pos.length / 3; px.ni += batch.idx.length;      // (emendados já tipados, abaixo)
        }
        if (this.shadow) {
            if (!this._ghost) { this._ghost = new BABYLON.StandardMaterial('shadowGhost', this.scene); this._ghost.disableColorWrite = true; this._ghost.disableDepthWrite = true; }
            for (const [pk, px] of proxies) {
                const m = new BABYLON.Mesh('shadow' + pk, this.scene), vd = new BABYLON.VertexData();
                // (direto em arrays tipados do tamanho certo: antes as posições de todas as paredes e telhados passavam por arrays comuns)
                const P = new Float32Array(px.nv * 3), I = px.nv > 65535 ? new Uint32Array(px.ni) : new Uint16Array(px.ni);
                let vo = 0, io = 0;
                for (const [bp, bi] of px.parts) { P.set(bp, vo * 3); for (let i = 0; i < bi.length; i++) I[io + i] = bi[i] + vo; vo += bp.length / 3; io += bi.length; }
                px.parts = null;
                vd.positions = P; vd.indices = I;
                vd.applyToMesh(m);
                m.material = this._ghost; m.isPickable = false; m.receiveShadows = false; m.alwaysSelectAsActiveMesh = false; m.layerMask = 0x10000000;   // só sombra: fora da câmera
                m.freezeWorldMatrix();
                this.shadow.addShadowCaster(m);
                this.meshes.push(m);
            }
        }
        this.batches = {};      // os arrays de vértices já estão nas malhas (GPU): os construtores seguravam ~50 MB à toa
    }

    // ------------------------------------------------------------------ runtime
    // Anima a água (troca de frame + deriva lenta) e acende/apaga as janelas.
    update(dt, focus) {
        if (this.bridgeShadows) this.bridgeShadows.update();
        if (typeof Landmarks !== 'undefined') Landmarks.update(dt);       // (o bondinho)
        this._favFlicker(dt);
        if (focus && this.terrain && !Interiors.active) this.terrain.update(dt, focus);      // (dentro de uma loja: Interiors.streamOutside carrega em volta da porta)
        this._waterTime += dt;
        Water.tick(this._waterTime);                     // relógio da orla (onda subindo na areia, espuma): textura de 1 px, ver WaterPlugin
        // Animação (4 quadros, 3/s) + deriva lenta (1 texel por vez; com amostragem NEAREST menos que isso nem aparece). Antes: trocar a
        // diffuseTexture e mexer em uOffset/vOffset, e cada mudança fazia o Babylon recalcular a matriz da textura e VARRER TODOS OS
        // MATERIAIS da cena (todo quadro). Agora os pixels do quadro são copiados já deslocados (o ladrilho é contínuo: deslocar em
        // círculo = mudar o offset) para a mesma textura — 25 KB, ~4 vezes por segundo, nenhum material é tocado.
        const frame = Math.floor(this._waterTime * 3) % 4, off = this._waterTime * 0.012;
        const du = Math.round(off * 80) % 80, dv = Math.round(off * 0.6 * 80) % 80;
        if (frame !== this._waterFrame || du !== this._waterU || dv !== this._waterV) {
            this._waterFrame = frame; this._waterU = du; this._waterV = dv;
            const src = this.T.waterFrames[frame], out = this._waterBuf || (this._waterBuf = new Uint8Array(src.length)), N = 80;
            for (let y = 0; y < N; y++) {
                const sy = (y + dv) % N;
                for (let x = 0; x < N; x++) {
                    const o = (y * N + x) * 4, i = (sy * N + (x + du) % N) * 4;
                    out[o] = src[i]; out[o + 1] = src[i + 1]; out[o + 2] = src[i + 2]; out[o + 3] = src[i + 3];
                }
            }
            this.T.water[0].update(out);
        }
    }

    // 0 = dia, 1 = noite: liga os postes de rua. (As janelas e as lojas acendem pelo render/WindowLights.js, a cada quadro.)
    setNight(f) {
        const on = Math.max(0, (f - 0.25) / 0.6);              // postes acendem no começo da noite
        const q = Math.round(Math.min(1, on) * 30) / 30;
        if (q === this._lampLevel) return;
        this._lampLevel = q;
        // Postes e poças coloridas das lojas: só a intensidade global muda (um uniform; os postes quebrados já estão apagados no buffer).
        this.lampGlow.setLevel(q);
        this.shopGlow.setLevel(q);
        if (this.bairroGlow) this.bairroGlow.setLevel(q);
    }
}
memoStatics(WorldBuilder, 'GLYPHS');
WorldBuilder.FACE_U = { n: 0, s: 127, e: 263, w: 389 };          // deslocamento inteiro da UV de cada lado do prédio (ver _buildings)
// [inclinação, degraus] do deslocamento de profundidade, de trás para a frente (o que não está aqui: 0; a água e o terreno, mais atrás).
WorldBuilder.LAYER = {
    sidewalk: [-0.25, -1], concrete: [-0.25, -1],
    dirt_over: [-0.4, -2], earth_over: [-0.4, -2], concrete_over: [-0.4, -2], asphalt_over: [-0.5, -2], sett: [-0.5, -2], broad: [-0.5, -2],
    blend_earth: [-1, -1], blend_dirt: [-1, -2], blend_sand: [-1, -3],
    gutter: [-0.75, -3], solid: [-1.25, -4], trimpaint: [-2, -8],
};
// The clay of the roofs (hip), around the mean of the photo of old tiles (0.53, 0.45, 0.38 — GroundPhotos.ROOF): fresh from the kiln it is orange,
// after some years of sun, rain and lichen it is not.
WorldBuilder.CLAY = [[0.49, 0.395, 0.325], [0.55, 0.4, 0.315], [0.42, 0.345, 0.29], [0.57, 0.44, 0.355], [0.51, 0.385, 0.31]];
WorldBuilder.MARQUEE = [[0.74, 0.72, 0.68], [0.66, 0.65, 0.62], [0.8, 0.77, 0.71]];      // (concrete under old paint)
WorldBuilder.TANKS = [[0.25, 0.42, 0.58], [0.58, 0.57, 0.54], [0.7, 0.71, 0.7]];      // (water tanks: blue plastic under the sun, fibre cement, white fibreglass gone grey)
WorldBuilder.DENSE = new Set(['trim', 'trimpaint', 'xtrim', 'btrim', 'curb', 'xcurb', 'bcurb', 'shop3', 'shopglass', 'shoptext', 'shoproom']);
WorldBuilder.TRIM = new Set(['trim', 'trimpaint', 'xtrim', 'btrim', 'shop3', 'shopglass', 'shoptext', 'shoproom']);         // (os acabamentos: pedaços ainda menores — Config.world.trimChunk)
