// ============================================================================
// Trees3D — ÁRVORES, PALMEIRAS E ARBUSTOS EM 3D (etapa 5 do upgrade visual; `?arvores=3d`, Config.art.trees3d) no lugar das copas
// desenhadas vistas de cima.
//
// Cada espécie é uma malha low-poly feita aqui (tronco cônico + copa de "bolhas" de icosfera entortadas por ruído, cones empilhados nos
// pinheiros, a umbela da araucária, palmas caídas nas palmeiras e folhas largas na bananeira), com cor por vértice (a copa mais clara
// em cima e escura embaixo: oclusão falsa) e normais "de folhagem" (saindo do centro da copa: luz macia, sem facetas).
// As plantas de uma espécie numa célula de 64 u viram UMA malha com THIN INSTANCES (1 desenho por espécie e célula, também no mapa de
// sombras): cada uma com escala, giro e TOM próprios (o tom sai do lugar dela, no shader). O material é o StandardMaterial do jogo
// (a mesma luz do sol e do céu, a mesma sombra, o mesmo dia e noite) com o BALANÇO DO VENTO no vertex shader (mais no alto da copa,
// mais forte com chuva). As árvores projetam e recebem a sombra do sol e escrevem profundidade: quem passa atrás delas aparece como a
// silhueta dourada (XRaySilhouette), como atrás dos prédios.
// Onde entram: WorldBuilder._spriteQuad (as plantas da cidade, dos parques, do Morro do Vigia, do Colosso e do mundo grande —
// TerrainBuilder._plant) desvia as espécies daqui para batch.trees; quem monta a malha do batch chama build(). TODO tipo do PropSprites
// tem modelo aqui (capim, samambaia, flores, juncos, mato seco, pedras, guarda-sol, lixo, entulho, fardo, silo e a mancha do chão):
// o atlas dos props não é nem montado (PropSprites.lazy).
//   wants(kind)   add(batch, kind, x, y0, z, s)   build(scene, batches, name, shadow, { lod }) → malhas
// NÍVEL DE DETALHE PELA DISTÂNCIA (LOD, _lodTick — `?plantalod=0` desliga para comparar): cada malha ganha a gêmea de LONGE (o modelo
// no detalhe −1: um terço dos cachos da copa, maiores; troncos com metade dos lados; pedras na icosfera simples), trocada além de
// LOD.far (70 u × o preset: Low 0,65, Medium 0,85, HD 1,3; 10% de folga na volta); a rasteira some além de LOD.cover (45 u).
// DETALHE (lod): 2 = todas as bolhas da copa com 2 subdivisões (as árvores da cidade, preset Medium para cima); 1 = só a principal
// (cidade no Low); 0 = todas com 1 (o mapa grande — mata, encostas, campo: milhares de árvores). `casts` = false: não entram no mapa
// de sombras (o mapa grande: numa mata fechada o chão debaixo das copas quase não aparece, e a sombra dobrava os desenhos).
// (Base: a versão do visual moderno revertido no #81/#82, agora sem o PBR nem a maquete.)
// ============================================================================

const Trees3D = {
    get on() {
        const m = typeof location !== 'undefined' && location.search.match(/[?&]arvores=([^&]*)/);
        if (m) return m[1] === '3d';
        return !!(typeof Config !== 'undefined' && Config.art && Config.art.trees3d);
    },
    // espécie do sprite → modelo (altura em u na escala 1)
    // (a remasterização da vegetação — referência: a folha de árvores e arbustos brasileiros: TODA a vegetação viva é 3D — árvores, palmeiras,
    // arbustos, samambaias, capins e flores; as espécies novas — mangueira, flamboyant, jacarandá, quaresmeira, palmeira imperial,
    // eucalipto, espada-de-são-jorge, cacto, bambu e costela-de-adão — saem do sorteio por lugar (variant) ou são postas direto)
    KIND: { oak: 'oak', jungle: 'jungle', juca: 'juca', ipe: 'ipe', orchard: 'orchard', pine: 'pine', cypress: 'cypress', araucaria: 'araucaria',
        palm: 'palm', banana: 'banana', bush: 'bush', fern: 'fern', flowers: 'roadside', reed: 'reed', dry: 'dry', tuft: 'tuft',
        mango: 'mango', flamboyant: 'flamboyant', jacaranda: 'jacaranda', quaresmeira: 'quaresmeira', imperial: 'imperial', eucalyptus: 'eucalyptus',
        sansevieria: 'sansevieria', cactus: 'cactus', bamboo: 'bamboo', monstera: 'monstera',
        capim: 'capim', boulder: 'rock', rock: 'rock', pebbles: 'pebbles',
        // objetos do cenário que eram desenhos chapados (PropSprites): guarda-sol, monte de lixo, entulho, fardo de feno, silo
        umbrella: 'parasol', trash: 'trashpile', debris: 'rubble', hay: 'haybale', silo: 'silo', stain: 'stain' },
    // RÍGIDOS: não balançam com o vento (o alfa da cor = 0,2 — o shader pula o vento e pinta a cor lisa)
    RIGID: new Set(['parasol', 'trashpile', 'rubble', 'haybale', 'silo', 'stain']),
    // altura do modelo na escala 1 (u): quem põe o canteiro e o desvio do vento usam
    TALL: { eucalyptus: 30, imperial: 14, silo: 9 },
    // A espécie de cada planta: algumas viram variações pelo lugar (sorteio estável por posição). Na cidade e nos bairros, o "carvalho"
    // vira a árvore de rua brasileira (mangueira, flamboyant, jacarandá, quaresmeira); a palmeira, a imperial ou o coqueiro.
    variant(kind, x, z, h) {
        const urban = typeof CityGrid !== 'undefined' && CityGrid.inCity && CityGrid.inCity(x, z);
        // APARELHO FRACO (Low; o celular): menos variações por espécie — cada espécie numa célula é uma chamada de desenho a mais
        // (no centro eram ~38 só de árvores). O carvalho da rua fica em mangueira ou carvalho, o arbusto e a pedra em um só.
        if (this.mantoNear) {
            switch (kind) {
                case 'oak': return urban ? (h < 0.55 ? 'mango' : 'oak') : 'oak';
                // (na cidade: um ipê só, o cipreste da praça vira carvalho e a palmeira uma só — no centro eram 6 a 8 espécies por célula)
                case 'ipe': return urban || h < 0.6 ? 'ipe' : 'ipeY';
                case 'cypress': if (urban) return 'oak'; break;
                case 'palm': return 'palm';
                case 'bush': return 'bush';
                case 'rock': case 'boulder': return 'rock';
            }
        }
        switch (kind) {
            case 'ipe': return h < 0.4 ? 'ipe' : h < 0.85 ? 'ipeY' : 'jacaranda';
            case 'oak': return !urban ? (h < 0.6 ? 'oak' : 'mango') : h < 0.38 ? 'mango' : h < 0.78 ? 'oak' : h < 0.86 ? 'flamboyant' : h < 0.93 ? 'jacaranda' : 'quaresmeira';
            case 'palm': return urban && h < 0.55 ? 'imperial' : 'palm';
            // PINHEIRO e CIPRESTE são exóticos: só no Alto da Serra (a araucária, o nativo) e nas praças da cidade; no mato, as nativas
            case 'pine': return typeof Bairros !== 'undefined' && Bairros.zoneAt(x, z) === 'serra' ? (h < 0.6 ? 'araucaria' : 'pine') : h < 0.4 ? 'jungle' : h < 0.7 ? 'juca' : h < 0.85 ? 'mango' : 'oak';
            case 'cypress': return urban || (typeof Bairros !== 'undefined' && Bairros.zoneAt(x, z) === 'serra') ? 'cypress' : 'juca';
            case 'rock': case 'boulder': return h < 0.5 ? 'rock' : 'rockB';
            case 'bush': return h < 0.5 ? 'bush' : h < 0.75 ? 'bushR' : 'bushY';
            default: return this.KIND[kind];
        }
    },
    // RASTEIRAS: tufos, capins, samambaias, cascalho, entulho e lixo. NÃO projetam sombra: a de um tufo de 40 cm não se lê no mapa de
    // sombras, e cada malha delas era desenhada de novo nele (na favela, ~300 mil triângulos por quadro só nisso). No degrau de
    // economia do AutoQuality somem inteiras (setCover) — as árvores, arbustos e pedras ficam.
    COVER: new Set(['tuft', 'pebbles', 'roadside', 'dry', 'reed', 'fern', 'capim', 'rubble', 'trashpile', 'sansevieria', 'monstera', 'stain']),
    get coverOn() { return this._coverOn !== undefined ? this._coverOn : !(typeof Config !== 'undefined' && Config.perf && Config.perf.cover === false); },      // (celular modesto: começa sem as rasteiras)
    set coverOn(v) { this._coverOn = v; },
    _cover: [],
    setCover(on) {
        this.coverOn = !!on;
        this._cover = this._cover.filter((m) => !m.isDisposed());
        for (const m of this._cover) m.isVisible = this.coverOn;                 // (isVisible, não setEnabled: as lojas ligam e desligam as malhas da cidade)
    },
    wants(kind) { return this.on && !!this.KIND[kind]; },
    // As instâncias são agrupadas em células de CELL u (uma malha por modelo e célula): o descarte por frustum e a janela da sombra
    // deixam de fora o que está longe da tela (num pedaço de 128 u de mata são ~1.500 plantas; na tela cabem algumas centenas).
    get CELL() { const P = typeof Config !== 'undefined' && Config.perf; return P && P.vegCell ? P.vegCell : P && P.phone ? 256 : 128; },      // (celular modesto: menos malhas — Graphics.PHONE)
    castShadows: true,

    // Uma planta: (x, z) no chão a y0, escala s (a do sprite).
    add(batch, kind, x, y0, z, s) {
        (batch.trees || (batch.trees = [])).push(kind, x, y0, z, s);
    },

    // As malhas (uma por modelo) das plantas guardadas nos batches. shadow: o gerador de sombras (elas projetam).
    build(scene, batches, name, shadow, opts) {
        const out = [], steps = this.buildSteps(scene, batches, name, shadow, opts, out);
        while (!steps.next().done);
        return out;
    },
    // The same in steps (generator): one mesh group per step, the meshes go into `out` (the terrain streams a chunk over frames).
    // (cell: o lado da célula; Infinity = uma malha por modelo no lote todo — o pedaço do terreno já é uma célula de 128 u, e as
    // células da grade, desalinhadas dele, partiam cada espécie em até 4 malhas: o dobro de desenhos no mapa grande)
    *buildSteps(scene, batches, name, shadow, { lod = this.lod, casts = true, cell = this.CELL } = {}, out = []) {
        const groups = new Map();
        for (const b of batches) {
            const T = b && b.trees;
            if (!T) continue;
            for (let i = 0; i < T.length; i += 5) {
                const kind = T[i], x = T[i + 1], y0 = T[i + 2] + (typeof Relief !== 'undefined' ? Relief.at(T[i + 1], T[i + 3]) : 0), z = T[i + 3], s = T[i + 4];      // (relevo: no chão do morro)
                const h = this._hash(x * 13.1, z * 7.7);
                const model = this.variant(kind, x, z, h);
                const key = model + '@' + (cell === Infinity ? '0,0' : Math.floor(x / cell) + ',' + Math.floor(z / cell));
                let g = groups.get(key);
                if (!g) groups.set(key, g = []);
                g.push(x, y0, z, s, h);
            }
            b.trees = null;
        }
        const M = BABYLON.Matrix, Q = BABYLON.Quaternion, V = BABYLON.Vector3;
        const sc = new V(), tr = new V(), q = new Q(), mtx = new M(), bakes = new Map();
        for (const [key, g] of groups) {
            yield;
            // Geometria PRÓPRIA por malha (não clones dividindo uma): o Babylon guarda o VAO na geometria por shader, gravado com o buffer de
            // instâncias de quem desenhou primeiro — clones que dividem a geometria desenhavam todos as árvores do primeiro (longe da tela).
            // Mas os BUFFERS na placa são os mesmos (_gpu): cada geometria aponta para os vértices e índices do modelo, enviados uma vez só.
            // (Antes cada célula tinha a sua cópia: ~100 a 230 MB de vértices repetidos — na placa e na RAM —, o que derrubava celular de 4 GB.)
            const model = key.slice(0, key.indexOf('@')), n = g.length / 5;
            const mesh = new BABYLON.Mesh(`${name}_${model}${key.slice(key.indexOf('@'))}`, scene);
            mesh._phCat = 2;                                                // (árvore: o teste de desempenho a esconde — render/TestHide.js)
            this._share(mesh, this._gpu(scene, model, lod));
            mesh.material = this.material(scene);
            mesh.useVertexColors = true;
            const mats = new Float32Array(n * 16);
            for (let k = 0; k < n; k++) {
                const x = g[k * 5], y0 = g[k * 5 + 1], z = g[k * 5 + 2], s = g[k * 5 + 3], h = g[k * 5 + 4];
                const h2 = this._hash(z * 3.3 + 1.7, x * 5.9), h3 = this._hash(x * 1.9 - 4.1, z * 2.3 + 8.2);
                const k1 = s * (0.88 + 0.24 * h2), k2 = k1 * (0.9 + 0.2 * h3);          // escala (um pouco mais larga ou mais alta)
                sc.set(k1, k2, k1);
                Q.RotationYawPitchRollToRef(h * Math.PI * 2, (h3 - 0.5) * 0.08, (h2 - 0.5) * 0.08, q);       // giro e uma inclinação leve
                tr.set(x, y0, z);
                M.ComposeToRef(sc, q, tr, mtx);
                mtx.copyToArray(mats, k * 16);
            }
            mesh.thinInstanceSetBuffer('matrix', mats, 16, false);          // (staticBuffer = false, como no resto do jogo: com true as instâncias não eram desenhadas)
            mesh.thinInstanceRefreshBoundingInfo(false);
            mesh.alwaysSelectAsActiveMesh = false;
            mesh.receiveShadows = true;
            mesh.isPickable = false;
            mesh.freezeWorldMatrix();
            const cover = this.COVER.has(model);
            if (cover) { if (this._cover.length > 400) this._cover = this._cover.filter((m) => !m.isDisposed()); this._cover.push(mesh); if (!this.coverOn) mesh.isVisible = false; }
            if (shadow && this.castShadows && casts && !cover) shadow.addShadowCaster(mesh);
            out.push(mesh);
            // NÍVEL DE DETALHE (_lodTick): de longe, a mesma planta num modelo mais leve (menos cachos na copa, troncos com menos lados); a
            // rasteira some de vez além de LOD.cover
            const far = cover || !this.lodOn ? null : this._farMesh(scene, mesh, model, mats, lod);
            if (far) { if (shadow && this.castShadows && casts) shadow.addShadowCaster(far); out.push(far); }
            // e o MANTO DE COPAS (bem longe): a copa numa bolha só, sem tronco nem cachos — a mata vira um manto (não projeta sombra:
            // fica além da janela da sombra)
            // (o terreno monta as plantas no detalhe mais leve, sem a gêmea de longe: no aparelho fraco o manto sai direto dela)
            // (o manto de todas as espécies de uma célula vai numa malha só — _mantoBake, depois do laço)
            const cellKey = key.slice(key.indexOf('@'));
            const manto = far ? this._manto(scene, far, model, mats, -1, cellKey, bakes) : !cover && this.lodOn && this.mantoNear ? this._manto(scene, mesh, model, mats, lod, cellKey, bakes) : null;
            if (manto && !manto._bakeProxy) out.push(manto);
            if (this.lodOn) this._lodAdd(scene, mesh, far, cover, manto, { model, srcLod: far ? -1 : lod, mats });
        }
        for (const [cellKey, c] of bakes) { yield; out.push(this._mantoBake(scene, `${name}_bake${cellKey}_manto`, c)); }
        return out;
    },
    // MANTO ASSADO: de longe (além de LOD.manto) cada espécie de uma célula era uma malha à parte — ~20 triângulos por copa, mas um
    // desenho por espécie e célula (no Alto, ~55 desenhos para ~5 mil triângulos). Aqui as bolhas de todas as espécies da célula vão
    // assadas (já no lugar, na escala e no giro de cada planta) numa malha só, no material irmão sem vento (de longe não se vê) e com o
    // tom de cada planta já na cor do vértice. Cada espécie liga/desliga o manto pelo seu laço do detalhe (um "procurador" com contador:
    // a malha aparece enquanto alguma espécie da célula está no manto). Rocha e planta rígida (sem bolha) seguem no caminho antigo;
    // no Mínimo (filtro de instâncias pela névoa) também.
    get bakeManto() { return this._bakeSet !== undefined ? this._bakeSet : !(typeof Config !== 'undefined' && Config.perf && Config.perf.minimal) && !(typeof location !== 'undefined' && /[?&]mantoassado=0\b/.test(location.search)); },
    _manto(scene, src, model, mats, srcLod, cellKey, bakes) {
        if (this.MANTO_POOR.has(model) && typeof LodLevels !== 'undefined' && LodLevels.on) return null;      // (LOD de 5 níveis: sem manto — _ladderOn)
        const Mv = this._model(scene, model, -2);
        if (!this.bakeManto || Mv === this._model(scene, model, -1)) return this._farMesh(scene, src, model, mats, srcLod, -2);
        if (Mv.indices.length > this._model(scene, model, srcLod).indices.length * 0.75) return null;      // (como no _farMesh: só se for bem mais leve)
        let c = bakes.get(cellKey);
        if (!c) bakes.set(cellKey, c = { parts: [], n: 0, mesh: null });
        c.parts.push({ vd: Mv, mats });
        return {
            _bakeProxy: true, _on: false,
            getTotalIndices() { return Mv.indices.length; },                  // (como a malha instanciada: os índices do modelo de uma planta)
            isDisposed() { return !!(c.mesh && c.mesh.isDisposed()); },
            get isVisible() { return this._on; },
            set isVisible(v) { v = !!v; if (v === this._on) return; this._on = v; c.n += v ? 1 : -1; if (c.mesh) c.mesh.isVisible = c.n > 0; },
            dist(px, py, pz) {
                if (!c.mesh) return 0;
                if (c.r === undefined) { const S = c.mesh.getBoundingInfo().boundingSphere, q = S.centerWorld; c.cx = q.x; c.cy = q.y; c.cz = q.z; c.r = S.radiusWorld; }
                const dx = c.cx - px, dy = c.cy - py, dz = c.cz - pz;
                return Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - c.r);
            },
        };
    },
    _mantoBake(scene, name, c) {
        let nv = 0, ni = 0;
        for (const p of c.parts) { const k = p.mats.length / 16; nv += k * p.vd.positions.length / 3; ni += k * p.vd.indices.length; }
        const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), C = new Float32Array(nv * 4), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
        const m = new BABYLON.Matrix(), v = new BABYLON.Vector3(), o = new BABYLON.Vector3(), fr = (x) => x - Math.floor(x);
        let pv = 0, pi = 0;
        for (const p of c.parts) {
            const vd = p.vd, vp = vd.positions, vn = vd.normals, vc = vd.colors, vi = vd.indices, cnt = vp.length / 3;
            for (let k = 0; k < p.mats.length / 16; k++) {
                BABYLON.Matrix.FromArrayToRef(p.mats, k * 16, m);
                const tx = p.mats[k * 16 + 12], tz = p.mats[k * 16 + 14];
                // (o tom da planta, como no shader — TreeWindPlugin, CUSTOM_FRAGMENT_UPDATE_DIFFUSE —, pela translação dela)
                const t1 = fr(Math.sin(tx * 12.9898 + tz * 78.233) * 43758.5453), t2 = fr(Math.sin(tx * 39.346 + tz * 11.135) * 43758.5453);
                const kk = 0.8 + 0.34 * t1, kr = kk * (1 + (t2 - 0.5) * 0.24), kb = kk * (1 - (t2 - 0.5) * 0.34);
                for (let j = 0; j < cnt; j++) {
                    v.set(vp[j * 3], vp[j * 3 + 1], vp[j * 3 + 2]); BABYLON.Vector3.TransformCoordinatesToRef(v, m, o);
                    P[(pv + j) * 3] = o.x; P[(pv + j) * 3 + 1] = o.y; P[(pv + j) * 3 + 2] = o.z;
                    v.set(vn[j * 3], vn[j * 3 + 1], vn[j * 3 + 2]); BABYLON.Vector3.TransformNormalToRef(v, m, o); o.normalize();
                    N[(pv + j) * 3] = o.x; N[(pv + j) * 3 + 1] = o.y; N[(pv + j) * 3 + 2] = o.z;
                    C[(pv + j) * 4] = vc[j * 4] * kr; C[(pv + j) * 4 + 1] = vc[j * 4 + 1] * kk; C[(pv + j) * 4 + 2] = vc[j * 4 + 2] * kb; C[(pv + j) * 4 + 3] = vc[j * 4 + 3];
                }
                for (let j = 0; j < vi.length; j++) I[pi + j] = vi[j] + pv;
                pv += cnt; pi += vi.length;
            }
        }
        const mesh = new BABYLON.Mesh(name, scene), vd = new BABYLON.VertexData();
        mesh._phCat = 2;
        vd.positions = P; vd.normals = N; vd.colors = C; vd.indices = I;
        vd.applyToMesh(mesh, false);
        mesh.material = this.bakedMaterial(scene); mesh.useVertexColors = true;
        mesh.receiveShadows = true; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = false;
        mesh.freezeWorldMatrix();
        c.mesh = mesh; mesh.isVisible = c.n > 0;
        c.parts = null;
        return mesh;
    },
    // ------------------------------------------------------------------ NÍVEL DE DETALHE pela distância à câmera (como nos motores atuais)
    // A planta de LONGE: o modelo da espécie no detalhe −1 (PARTS.far: menos cachos, troncos com menos lados, a icosfera mais simples),
    // com as mesmas instâncias. Só quando ele é bem mais leve (até 75% dos índices).
    // (far 55: medido na mata — a 70 m, 1138k triângulos no quadro; a 55, 1035k, sem diferença que se veja da câmera do jogo.
    //  Por planta (perPlant): cada árvore troca sozinha pela distância dela, não a célula inteira de 128 m.)
    LOD: { far: 55, cover: 45, manto: 140 },
    get lodOn() { return this._lodSet !== undefined ? this._lodSet : !(typeof location !== 'undefined' && /[?&]plantalod=0\b/.test(location.search)); },      // (?plantalod=0: tudo no detalhe cheio — comparar)
    set lodOn(v) { this._lodSet = !!v; if (this._lod && this._lodScene) this._lodTick(this._lodScene); },      // (desliga/liga na hora: as gêmeas ficam, só escondidas)
    // Aparelho fraco (Low; o celular): o manto de copas entra bem mais perto (na névoa curta dele o manto de 140 m nunca aparecia) — na
    // mata a tela tinha ~650 mil triângulos só de árvores.
    get mantoNear() { return typeof Graphics !== 'undefined' && (Graphics.level === 'low' || Graphics.phoneOn); },
    get mantoDist() { return this.mantoNear ? 38 : this.LOD.manto * this.lodScale; },
    // (Mínimo: 0,35 — com a névoa a 45 m toda árvore à vista ficava no modelo cheio; a partir de ~25 m vai o simples)
    get lodScale() { const L = typeof Graphics !== 'undefined' ? Graphics.level : 'high'; return L === 'low' ? (Graphics.minimal ? 0.35 : 0.65) : L === 'medium' ? 0.85 : L === 'hd' ? 1.3 : 1; },
    _farMesh(scene, mesh, model, mats, lod, level = -1) {
        const F = this._gpu(scene, model, level), N = this._gpu(scene, model, lod);
        if (F.nI > N.nI * 0.75) return null;
        const f = new BABYLON.Mesh(mesh.name + (level < -1 ? '_manto' : '_longe'), scene);
        this._share(f, F);
        f._phCat = 2;
        f.material = mesh.material; f.useVertexColors = true;
        f.thinInstanceSetBuffer('matrix', mats, 16, false);
        f.thinInstanceRefreshBoundingInfo(false);
        f.alwaysSelectAsActiveMesh = false; f.receiveShadows = true; f.isPickable = false; f.freezeWorldMatrix();
        f.isVisible = false;
        return f;
    },
    // Registra a planta (e a de longe) no laço do detalhe, que roda 5 vezes por segundo antes do desenho: perto = o modelo cheio; além de
    // LOD.far (× lodScale; folga de 10% na volta) = o de longe; a rasteira (cascalho, samambaia, capim…) só até LOD.cover.
    // (isVisible, não setEnabled: as lojas desligam e religam as malhas da cidade com setEnabled.)
    _lodAdd(scene, near, far, cover, manto = null, source = null) {
        if (!this._lod) {
            this._lod = []; this._lodScene = scene;
            // (EM FATIAS: um sexto da lista por quadro — cada planta é revista a cada ~200 ms como antes, mas sem o pico de rever as ~4.000
            // de uma vez a cada 6 quadros, que no aparelho fraco era um tranco de ~6 ms ritmado)
            scene.onBeforeRenderObservable.add(() => this._lodTick(scene, 6));
        }
        if (this._lod.length > 4000) this._lodPrune();
        const e = { m: near, far, cover, manto, isFar: false, st: 0 };
        if (source && (far || manto)) this._ladderAdd(scene, e, source);
        this._lod.push(e);
    },
    // Tira da lista as entradas de malhas descartadas (pedaços refeitos pelo streaming) e as delas no banco de impostores. (Antes só saíam
    // da lista: as que o laço ainda não tinha visto ficavam no banco para sempre — impostores fantasmas, duplicados por cima das plantas
    // do pedaço novo: na Lagoa, 13,5 mil em vez de 11 mil, conforme a ordem do streaming.)
    _lodPrune() {
        this._lod = this._lod.filter((e) => {
            if (!e.m.isDisposed()) return true;
            this._banksRemove(e);
            return false;
        });
    },
    _lodTick(scene, slices = 1) {
        const cam = scene.activeCamera;
        if (!cam) return;
        const L = this._lod, n = L.length, per = Math.ceil(n / slices);
        let i0 = slices > 1 ? this._lodI || 0 : 0;      // (uma volta inteira: do começo — ligar/desligar o detalhe, testes)
        if (i0 >= n) i0 = 0;
        const i1 = Math.min(n, i0 + per);
        this._lodI = i1;
        const P = cam.globalPosition || cam.position, k = this.lodScale, on = this.lodOn, FAR = on ? this.LOD.far * k : Infinity, COV = on ? this.LOD.cover * k : Infinity, covOn = this.coverOn;
        const MANTO = on ? this.mantoDist : Infinity;
        // MÍNIMO: só as árvores DENTRO da névoa vão para a placa (_cullInst) — a célula de vegetação tem 256 u e entrava inteira: na
        // mata, ~270 eucaliptos por célula, a maioria além da névoa de 45 m (invisíveis, mas a placa processava todos os vértices)
        // (R = o fim da névoa de agora + 15 u, na horizontal — a folga cobre os 12 u que a câmera anda até o próximo filtro; no voo a
        // névoa vai longe e o raio acompanha)
        const CULL = typeof Config !== 'undefined' && Config.perf.minimal && on, R = CULL ? (scene.fogMode && scene.fogEnd > 0 ? scene.fogEnd : (Config.camera.chase.far || 45)) + 15 : 0;
        let dead = 0;
        const px = P.x, py = P.y, pz = P.z;
        const ladder = this._ladderOn(CULL) ? this._ladderFrame(cam, px, pz, FAR, MANTO, k) : null;
        for (let i = i0; i < i1; i++) {
            const e = L[i], m = e.m;
            if (m.isDisposed()) { dead++; this._banksRemove(e); continue; }
            // (a planta não anda: o centro e o raio da caixa ficam guardados na 1ª volta — antes cada volta lia a caixa de ~4.000 malhas e
            // o laço custava ~15 ms de uma vez, a cada 200 ms: um engasgo no aparelho fraco)
            if (e.cx === undefined) { const S = m.getBoundingInfo().boundingSphere, c = S.centerWorld; e.cx = c.x; e.cy = c.y; e.cz = c.z; e.r = S.radiusWorld; }
            const dx = e.cx - px, dy = e.cy - py, dz = e.cz - pz, d = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - e.r);
            // RASTEIRA (cascalho, samambaia, capim…): POR PLANTA — só as a menos de COV vão para a placa. (Antes a malha do pedaço de 128 u
            // inteira acendia quando a beirada dele chegava a COV: na mata, ~460 montes de cascalho e ~370 samambaias de uma vez.)
            if (e.cover) {
                const v = covOn && d < COV; if (m.isVisible !== v) { m.isVisible = v; e.sx = undefined; }
                if (v && this.perPlant) this._fillAt(e, m, null, px, pz, Math.min(COV, CULL ? R : Infinity), Infinity);
                continue;
            }
            if (!e.far && !e.manto) { if (CULL) this._cullInst(m, d, px, pz, R); continue; }
            // LOD EM 5 NÍVEIS (lod/LodLevels.js): a célula inteira num nível só ou separada planta a planta — com o manto por planta e o
            // impostor (LOD4). Sem ele (`?lodnivel=0`, Mínimo, `?plantalod=0`): a troca de sempre, logo abaixo.
            if (ladder && e.src) { this._ladderEntry(scene, e, m, d, px, pz, ladder); continue; }
            if (e.lstate !== undefined) this._ladderLeave(e);
            // (manto assado: a decisão do manto é pela CÉLULA inteira — a caixa da malha assada, que contém todas as espécies dela —, para
            // todas trocarem juntas: uma espécie espalhada lá longe não acende as bolhas de quem está perto)
            const dm = e.manto && e.manto._bakeProxy ? e.manto.dist(px, py, pz) : d;
            // PERTO E LONGE POR PLANTA (perPlant): o pedaço que fica dos dois lados de FAR desenha as plantas a menos de FAR no modelo
            // cheio e as outras no de longe (st 3). Antes a troca era pelo pedaço inteiro: bastava a beirada dele chegar a FAR para as
            // ~380 árvores dele irem no modelo cheio, até as a 150 u.
            const dFar = d + 2 * e.r;
            const st = e.manto && dm > (e.st === 2 ? MANTO * 0.9 : MANTO) ? 2
                : e.far && d > (e.st === 1 ? FAR * 0.9 : FAR) ? 1
                : e.far && this.perPlant && dFar > FAR ? 3 : 0;
            if (st !== e.st || m.isVisible !== (st === 0 || st === 3)) {
                e.st = st; e.isFar = st === 1 || st === 2; e.sx = undefined;
                m.isVisible = st === 0 || st === 3; if (e.far) e.far.isVisible = st === 1 || st === 3;
                if (e.manto) e.manto.isVisible = st === 2;
            }
            if (st === 3) this._fillAt(e, m, e.far, px, pz, FAR, CULL ? R : Infinity);
            else if (CULL) this._cullInst(st === 0 ? m : st === 1 ? e.far : e.manto, d, px, pz, R);
            else if (st < 2) this._unfill(st === 0 ? m : e.far);      // (saiu do misto: a lista cheia de volta, sem cópia filtrada à toa)
        }
        if (dead > 200 / slices) { this._lodPrune(); this._lodI = 0; }
        const now = performance.now();
        if (this._bank) this._bank.flush(now);
        if (this._mBank) this._mBank.flush(now);
        // (outras malhas de instâncias no mesmo filtro — os postes de cada pedaço do mapa: cullAdd)
        if (CULL && this._extra && this._extra.length) {
            const X = this._extra, per2 = Math.ceil(X.length / slices);
            let j0 = this._extraI || 0; if (j0 >= X.length) j0 = 0;
            const j1 = Math.min(X.length, j0 + per2); this._extraI = j1;
            for (let j = j0; j < Math.min(j1, X.length); j++) {      // (X encolhe ao tirar as descartadas)
                const m = X[j];
                if (m.isDisposed()) { X[j] = X[X.length - 1]; X.pop(); j--; continue; }
                if (m._tcx === undefined) { const S = m.getBoundingInfo().boundingSphere, c = S.centerWorld; m._tcx = c.x; m._tcy = c.y; m._tcz = c.z; m._tcr = S.radiusWorld; }
                const dx = m._tcx - px, dy = m._tcy - py, dz = m._tcz - pz;
                this._cullInst(m, Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - m._tcr), px, pz, R);
            }
        }
    },
    // ------------------------------------------------------------------ LOD EM 5 NÍVEIS (lod/LodLevels.js; Config.lodLevels)
    // Níveis da planta: LOD0 o modelo cheio (m) · LOD1 e LOD2 a gêmea de longe (far: a planta não tem um 3º modelo) · LOD3 o manto de
    // copas (o assado da célula quando ela inteira está nele; o banco do manto — lod/MantoBank.js, 1 desenho no mundo todo — quando a célula é separada planta a
    // planta) · LOD4 o impostor da espécie (lod/ImpostorBank.js: 1 desenho por espécie no mundo todo; sem copa — pedra, planta rígida —
    // nada) · OUT além da névoa (camera.maxZ): nada.
    // A CÉLULA (64–256 m) é decidida pelos dois extremos dela (a beirada mais perto e a mais longe): os dois no mesmo nível → a célula
    // inteira nele, sem separar nada (o caso de longe: 1 malha, o buffer cheio). Níveis diferentes → separada por planta (ThinLodSplitter),
    // refeita só quando a câmera troca de quadrado na grade do LOD (lod/LodChunkGrid.js: 16 m com folga de 3 m) — antes o manto era
    // decidido pela célula inteira, e com a câmera dentro dela (o caso comum na mata) nenhuma planta ia para o manto: na mata do Low,
    // ~2.400 plantas na gêmea de longe (~150 mil triângulos) até o fim da névoa.
    // Espécies em que o manto (uma bolha de copa, sem tronco) não lembra a planta — palmeiras, coníferas, eucalipto, bambu, cacto: com o
    // LOD de 5 níveis ficam sem manto (_manto) e seguem na gêmea de longe até o impostor (que tem a silhueta de verdade, com o tronco).
    MANTO_POOR: new Set(['palm', 'imperial', 'banana', 'eucalyptus', 'araucaria', 'pine', 'cypress', 'bamboo', 'cactus']),
    _ladderOn(minimalCull) {
        return typeof LodLevels !== 'undefined' && LodLevels.on && this.lodOn && this.perPlant && !minimalCull;
    },
    // Uma vez por volta do laço: a grade da câmera e as distâncias de entrada dos níveis (do nível gráfico de agora).
    _ladderFrame(cam, px, pz, FAR, MANTO, k) {
        const C = Config.lodLevels;
        if (!this._lodGrid) { this._lodGrid = new LodChunkGrid(C.chunk, C.chunkMargin); this._bands = new Float32Array(LodLevels.OUT + 1); }
        this._lodGrid.update(px, pz);
        const active = cam.maxZ > 0 ? cam.maxZ : Infinity;
        // (o impostor entra no máximo onde a faixa da vegetação acaba — lod/DetailCuller.js esconde as malhas das plantas dali em diante)
        const vegBand = typeof Horizon !== 'undefined' && Horizon.R && Horizon.R.mid > 0 ? Horizon.R.mid : Infinity;
        const lod3 = Math.max(MANTO, C.lod3 * k);
        LodLevels.bandsInto(this._bands, FAR, Math.min(C.lod2 * k, lod3), lod3, Math.min(C.lod4 * k, vegBand), active);
        // (o nível gráfico ou a névoa mudaram: as faixas são outras — as células separadas refazem a separação já)
        const sig = this._bands[1] + this._bands[3] * 7 + this._bands[4] * 13 + Math.round(this._bands[5]) * 17;
        if (sig !== this._bandSig) { this._bandSig = sig; this._lodGrid.invalidate(); this._lodGrid.update(px, pz); }
        return this._ladderCtx || (this._ladderCtx = { bands: this._bands, grid: this._lodGrid, h: C.hysteresis });
    },
    // Registro de uma entrada no LOD de 5 níveis: as matrizes dela (a lista completa, que não muda) e a espécie do impostor (só quem tem
    // copa: o manto é bem mais leve que a gêmea de longe).
    _ladderAdd(scene, e, source) {
        e.src = source.mats;
        e.model = source.model;
        e.srcLod = source.srcLod;
        const canopy = this._model(scene, source.model, -2) !== this._model(scene, source.model, -1);
        e.impKey = canopy && !this.RIGID.has(source.model) ? source.model : null;
        if (e.impKey && LodLevels.on) {
            const C = Config.lodLevels.impostor;
            if (!this._bank) this._bank = new ImpostorBank(scene, { size: C.size, alphaCutOff: C.alphaCutOff, flushMs: C.flushMs });
            if (!this._bank.has(e.impKey)) this._bank.define(e.impKey, this._model(scene, source.model, -1));
        }
    },
    _ladderEntry(scene, e, m, d, px, pz, L) {
        const lo = LodLevels.pick(d, e.lvLo || 0, L.bands, L.h), hi = LodLevels.pick(d + 2 * e.r, e.lvHi || 0, L.bands, L.h);
        e.lvLo = lo; e.lvHi = hi;
        if (lo === hi) this._ladderWhole(e, m, lo);
        else this._ladderSplit(scene, e, m, px, pz, L);
    },
    // A célula inteira num nível: só a malha dele acesa, com a lista cheia; LOD4 = todas as plantas no impostor.
    _ladderWhole(e, m, level) {
        if (e.lstate === level) return;
        e.lstate = level; e.sx = undefined;
        if (e.split) e.split.setAll(level);
        const target = level === 0 ? m : level <= 2 ? e.far || m : level === 3 ? e.manto || e.far || m : null;
        this._ladderShow(m, target); this._ladderShow(e.far, target); this._ladderShow(e.manto, target);
        e.st = level === 0 ? 0 : level === 3 ? 2 : 1; e.isFar = level > 0;
        if (level === LodLevels.LOD4 && e.impKey) this._bank.set(e, e.impKey, e.src, e.src.length >> 4);
        else if (this._bank) this._bank.remove(e);
        if (this._mBank) this._mBank.remove(e);
    },
    _ladderShow(mesh, target) {
        if (!mesh) return;
        const on = mesh === target;
        if (on && !mesh._bakeProxy) this._unfill(mesh);
        mesh.isVisible = on;
    },
    // A célula separada planta a planta (refeita quando a câmera troca de quadrado na grade do LOD): cada nível no seu buffer.
    _ladderSplit(scene, e, m, px, pz, L) {
        if (e.lstate === 'split' && e.lstamp === L.grid.stamp) return;
        e.lstate = 'split'; e.lstamp = L.grid.stamp; e.st = 3; e.isFar = false;
        if (!e.split) e.split = new ThinLodSplitter(e.src);
        // (o manto por planta: o próprio manto da espécie, quando ele não é assado; senão o banco do manto — lod/MantoBank.js)
        const inst = e.manto && !e.manto._bakeProxy ? e.manto : null, bank = e.manto && !inst ? this._mantoBankFor(scene, e.model) : null;
        if (!e.outs) {
            e.outs = [this._tiBuffer(m), e.far ? this._tiBuffer(e.far) : null, inst ? this._tiBuffer(inst) : bank ? new Float32Array(e.src.length) : null, e.impKey ? new Float32Array(e.src.length) : null];
            const far = e.far ? 1 : 0, manto = inst || bank ? 2 : far;
            e.route = new Int8Array([0, far, far, manto, e.impKey ? 3 : -1, -1]);
        }
        const counts = e.split.split(px, pz, L.bands, L.h, e.route, e.outs);
        this._tiUpload(m, e.outs[0], counts[0]);
        if (e.far) this._tiUpload(e.far, e.outs[1], counts[1]);
        if (inst) this._tiUpload(inst, e.outs[2], counts[2]);
        if (bank) bank.set(e, e.model, e.outs[2], counts[2]);              // (0 plantas: set tira o dono)
        if (e.manto && e.manto !== inst) e.manto.isVisible = false;      // (o manto assado da célula: só com ela inteira no LOD3)
        if (e.impKey && counts[3] > 0) this._bank.set(e, e.impKey, e.outs[3], counts[3]);
        else if (this._bank) this._bank.remove(e);
    },
    _banksRemove(e) {
        if (this._bank) this._bank.remove(e);
        if (this._mBank) this._mBank.remove(e);
    },
    // Saiu do LOD de 5 níveis (desligado na hora): tudo de volta ao estado de partida da troca de sempre.
    _ladderLeave(e) {
        this._banksRemove(e);
        e.lstate = undefined; e.lvLo = 0; e.lvHi = 0; e.st = -1; e.sx = undefined;
        if (e.split) e.split.setAll(ThinLodSplitter.UNSET);
    },
    // O buffer filtrado de uma malha (o mesmo do _fill / _cullInst: m._tiDst, com espaço para a lista inteira).
    _tiBuffer(mesh) {
        const src = mesh._tiSrc || (mesh._tiSrc = mesh._thinInstanceDataStorage.matrixData);
        return mesh._tiDst || (mesh._tiDst = new Float32Array(src.length));
    },
    _tiUpload(mesh, data, count) {
        if (!mesh._tiOn) { mesh._tiOn = true; mesh.thinInstanceSetBuffer('matrix', data, 16, false); }
        else if (count) mesh.thinInstancePartialBufferUpdate('matrix', data.subarray(0, count << 4), 0);
        mesh.thinInstanceCount = count; mesh._tiX = undefined; mesh._tiFull = false;
        mesh.isVisible = count > 0;
    },
    // (Ajustes de teste: `?plantaporplanta=0` volta à troca pelo pedaço inteiro, para comparar)
    get perPlant() { if (this._pp === undefined) this._pp = !(typeof location !== 'undefined' && /[?&]plantaporplanta=0/.test(location.search)); return this._pp; },
    // Filtro por planta de uma entrada do LOD: `a` recebe as instâncias a menos de r (até rMax), `b` (se houver) as entre r e rMax.
    // Refeito quando a câmera anda 12 u ou o estado muda (e.sx zerado).
    _fillAt(e, a, b, px, pz, r, rMax) {
        if (e.sx !== undefined && Math.abs(px - e.sx) < 12 && Math.abs(pz - e.sz) < 12) return;
        e.sx = px; e.sz = pz;
        this._fill(a, px, pz, 0, r);
        if (b) this._fill(b, px, pz, r, rMax);
    },
    // As instâncias de m com a distância (horizontal) entre r0 e r1 vão para a placa (a lista completa fica guardada em m._tiSrc).
    _fill(m, px, pz, r0, r1) {
        if (!m || !m._thinInstanceDataStorage || !m._thinInstanceDataStorage.matrixData) return;
        const src = m._tiSrc || (m._tiSrc = m._thinInstanceDataStorage.matrixData), n = src.length >> 4;
        const dst = m._tiDst || (m._tiDst = new Float32Array(src.length)), A = r0 * r0, B = r1 * r1;
        let k = 0;
        for (let i = 0; i < n; i++) {
            const o = i << 4, dx = src[o + 12] - px, dz = src[o + 14] - pz, q = dx * dx + dz * dz;
            if (q < A || q >= B) continue;
            dst.set(src.subarray(o, o + 16), k << 4); k++;
        }
        if (!m._tiOn) { m._tiOn = true; m.thinInstanceSetBuffer('matrix', dst, 16, false); }
        else if (k) m.thinInstancePartialBufferUpdate('matrix', dst.subarray(0, k << 4), 0);
        m.thinInstanceCount = k; m._tiX = undefined; m._tiFull = false;
        this.culled = (this.culled || 0) + (n - k);
    },
    // Devolve a lista cheia a uma malha que foi filtrada (as que nunca foram seguem no buffer original, sem cópia)
    _unfill(m) {
        if (!m || !m._tiOn || !m._tiSrc || m._tiFull) return;
        const src = m._tiSrc;
        m._tiDst.set(src); m.thinInstancePartialBufferUpdate('matrix', m._tiDst, 0);
        m.thinInstanceCount = src.length >> 4; m._tiFull = true; m._tiX = undefined;
    },
    cullAdd(mesh) { if (mesh) (this._extra || (this._extra = [])).push(mesh); },
    // As instâncias de uma malha de plantas a até R da câmera (as outras ficam fora do buffer da placa): refeito quando a câmera anda
    // 12 u (só a parte usada do buffer sobe para a placa); célula toda além de R (mas ainda no recorte) → nenhuma. A lista completa fica na matriz original (dividida com as gêmeas
    // de longe e o manto: cada uma ganha o seu buffer filtrado).
    _cullInst(m, d, px, pz, R) {
        if (!m || !m.isVisible || !m._thinInstanceDataStorage || !m._thinInstanceDataStorage.matrixData) return;
        if (d > R) { if (m.thinInstanceCount) m.thinInstanceCount = 0; m._tiX = undefined; return; }
        if (m._tiX !== undefined && Math.abs(px - m._tiX) < 12 && Math.abs(pz - m._tiZ) < 12) return;
        m._tiX = px; m._tiZ = pz;
        const src = m._tiSrc || (m._tiSrc = m._thinInstanceDataStorage.matrixData), n = src.length >> 4, R2 = R * R;
        const dst = m._tiDst || (m._tiDst = new Float32Array(src.length));
        let k = 0;
        for (let i = 0; i < n; i++) {
            const o = i << 4, dx = src[o + 12] - px, dz = src[o + 14] - pz;
            if (dx * dx + dz * dz > R2) continue;
            if (k !== i) dst.set(src.subarray(o, o + 16), k << 4); else if (dst !== src) dst.set(src.subarray(o, o + 16), o);
            k++;
        }
        if (!m._tiOn) { m._tiOn = true; m.thinInstanceSetBuffer('matrix', dst, 16, false); }
        else if (k) m.thinInstancePartialBufferUpdate('matrix', dst.subarray(0, k << 4), 0);
        m.thinInstanceCount = k;
        this.culled = (this.culled || 0) + (n - k);
    },
    _hash(x, z) { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); },
    // Os buffers de um modelo na placa (posição, normal, cor e índices), criados UMA vez por modelo e detalhe.
    _gpu(scene, model, lod) {
        const C = this._gpuC || (this._gpuC = {}), key = model + '|' + lod;
        if (C[key]) return C[key];
        const vd = this._model(scene, model, lod), eng = scene.getEngine();
        const vb = [['position', vd.positions, 3], ['normal', vd.normals, 3], ['color', vd.colors, 4]].map(([kind, d, size]) => [kind, new BABYLON.Buffer(eng, d, false, size), size]);
        vb[0][1]._dmKeep = true;                                             // (as posições ficam na RAM: o terreno monta células novas jogando, e o Babylon lê a caixa delas)
        const ib = eng.createIndexBuffer(vd.indices);
        return (C[key] = { vb, ib, i32: vd.indices instanceof Uint32Array, nV: vd.positions.length / 3, nI: vd.indices.length });
    },
    // Liga a malha aos buffers do modelo: uma Geometry dela (o VAO fica nela), os dados na placa compartilhados.
    _share(mesh, S) {
        for (const [kind, buf, size] of S.vb) mesh.setVerticesBuffer(buf.createVertexBuffer(kind, 0, size));
        S.ib.references++;                                                   // (o índice é de todos: descartar uma malha não o apaga)
        S.ib.is32Bits = S.i32;
        mesh.setIndexBuffer(S.ib, S.nV, S.nI);
        S.ib.is32Bits = S.i32;                                               // (o Babylon decide 32 bits pelo nº de ÍNDICES; o buffer é do tipo dos dados)
    },

    // ------------------------------------------------------------------ o material (o do jogo + vento)
    material(scene) {
        if (this._mat) return this._mat;
        const m = new BABYLON.StandardMaterial('trees3d', scene);
        m.specularColor = BABYLON.Color3.Black();
        m.backFaceCulling = false;                 // (as palmas e as folhas são finas: os dois lados)
        // (sem twoSidedLighting: as palmas viradas para baixo ficavam com a normal invertida — pretas; os dois lados usam a normal de cima)
        if (!this._wind) this._wind = this._windClass();
        new this._wind(m);
        return (this._mat = m);
    },
    // (o do manto assado: o mesmo, sem o vento e sem o tom por instância — os vértices já estão no mundo e o tom já está na cor)
    bakedMaterial(scene) {
        if (this._matB) return this._matB;
        const m = new BABYLON.StandardMaterial('trees3dBaked', scene);
        m.specularColor = BABYLON.Color3.Black();
        m.backFaceCulling = false;
        if (!this._wind) this._wind = this._windClass();
        new this._wind(m, true);
        return (this._matB = m);
    },
    _windClass() {
        return class TreeWindPlugin extends BABYLON.MaterialPluginBase {
            constructor(m, baked = false) { super(m, 'TreeWind', 120, { TREEWIND: false, TREEBAKED: false }); this._baked = baked; this._enable(true); }
            getClassName() { return 'TreeWindPlugin'; }
            prepareDefines(d) { d.TREEWIND = true; d.TREEBAKED = !!this._baked; }
            getUniforms() { return { ubo: [{ name: 'trW', size: 4, type: 'vec4' }, { name: 'trP', size: 4, type: 'vec4' }], vertex: 'uniform vec4 trW;', fragment: 'uniform vec4 trW;\nuniform vec4 trP;' }; }
            bindForSubMesh(ub) {
                const t = (performance.now() / 1000) % 1000, w = typeof Weather !== 'undefined' && Weather.cur ? Weather.cur.k : 0;
                ub.updateFloat4('trW', t, 0.05 + 0.13 * w, 0.8, 0.6);
                ub.updateFloat4('trP', 0, 0, 0, 0);      // (desligado: a vegetação não some mais quando a câmera ou o personagem passam perto)
            }
            getCustomCode(shaderType) {
                // (sem ponto e vírgula em comentário GLSL: o Babylon corta a linha ali)
                // O TOM de cada planta (mais clara/escura, mais amarela/azulada) sai do lugar dela (a translação da instância): sem buffer de
                // cor por instância
                if (shaderType === 'fragment') return {
                    CUSTOM_FRAGMENT_DEFINITIONS: `
                        #ifdef TREEWIND
                        varying vec2 trTone;
                        float tfH(vec3 p) { vec3 p3 = fract(p * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
                        float tfN(vec3 p) {
                            vec3 i = floor(p), f = fract(p);
                            f = f * f * (3.0 - 2.0 * f);
                            return mix(mix(mix(tfH(i), tfH(i + vec3(1.0, 0.0, 0.0)), f.x), mix(tfH(i + vec3(0.0, 1.0, 0.0)), tfH(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
                                       mix(mix(tfH(i + vec3(0.0, 0.0, 1.0)), tfH(i + vec3(1.0, 0.0, 1.0)), f.x), mix(tfH(i + vec3(0.0, 1.0, 1.0)), tfH(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
                        }
                        #endif`,
                    // FOLHAGEM (o alfa da cor do vértice: 0 = madeira, 0,5..0,74 = folha, 0,76..1 = flor — PARTS._push): tufos claros e vãos
                    // escuros de um ruído 3D no espaço do mundo (3 escalas), o sombreado da copa decodificado do alfa, as manchas de flor
                    // sobre o verde (ipês) e, no WebGL 2, as normais entortadas pelo mesmo ruído (gradiente de superfície): a luz do sol
                    // pega os tufos — a copa deixa de ser uma bolha lisa.
                    CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
                        #ifdef TREEWIND
                        // (a copa NUNCA some perto da câmera nem do personagem: sem o pontilhado de antes — trP fica zerado)
                        #endif
                        #if defined(TREEWIND) && defined(VERTEXCOLOR)
                        if (vColor.a > 0.25) {
                            // BORDA DA COPA RECORTADA: onde a superfície da bolha fica de lado para a câmera (a silhueta), o ruído das folhas
                            // abre buracos — a copa tem contorno de folhagem, não de bolha lisa
                            {
                                vec3 trV = normalize(vEyePosition.xyz - vPositionW);
                                float trRim = 1.0 - abs(dot(normalize(normalW), trV));
                                float trLf = tfN(vPositionW * 4.2 + 2.7) * 0.62 + tfN(vPositionW * 8.5) * 0.38;
                                if (trRim > 0.3 && trLf < (trRim - 0.3) * 1.75) discard;
                            }
                            float trFl = vColor.a > 0.755 ? 1.0 : 0.0;
                            float trSh = 0.4 + 0.9 * clamp((vColor.a - mix(0.5, 0.76, trFl)) / 0.24, 0.0, 1.0);
                            vec3 trP = vPositionW;
                            float trN = tfN(trP * 1.25) * 0.54 + tfN(trP * 2.9 + 7.1) * 0.26 + tfN(trP * 6.1 + 3.3) * 0.12 + tfN(trP * 9.5) * 0.08;      // (a última: o grão das folhas)
                            if (trFl > 0.5) {
                                float trM = smoothstep(0.3, 0.5, tfN(trP * 1.6 + 11.0) * 0.55 + trN * 0.45);      // (a copa quase toda em flor, com vãos de folha)
                                vec3 trTn = baseColor.rgb / max(vColor.rgb, vec3(0.001));
                                baseColor.rgb = mix(vec3(0.22, 0.3, 0.16) * trTn, baseColor.rgb, trM);
                            }
                            baseColor.rgb *= trSh * (0.74 + 0.48 * trN);
                            #ifdef WEBGL2
                            {
                                vec3 trDx = dFdx(vPositionW), trDy = dFdy(vPositionW), trR1 = cross(trDy, normalW), trR2 = cross(normalW, trDx);
                                float trDet = dot(trDx, trR1);
                                vec3 trG = sign(trDet) * (dFdx(trN) * trR1 + dFdy(trN) * trR2);
                                normalW = normalize(abs(trDet) * normalW - 0.8 * trG);
                            }
                            #endif
                        }
                        #endif`,
                    CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
                        #if defined(TREEWIND) && !defined(TREEBAKED)
                        baseColor.rgb *= mix(0.74, 1.02, trTone.x) * vec3(1.0 + (trTone.y - 0.5) * 0.2, 1.0, 1.0 - (trTone.y - 0.5) * 0.26);
                        #endif`,
                };
                return {
                    // (o banco do manto tem cor por instância: numa compilação sem INSTANCES — isReady(m) sem instâncias — o Babylon
                    // usa instanceColor sem declarar)
                    CUSTOM_VERTEX_DEFINITIONS: `
                        #ifdef TREEWIND
                        varying vec2 trTone;
                        #endif
                        #if defined(INSTANCESCOLOR) && !defined(INSTANCES)
                        attribute vec4 instanceColor;
                        #endif`,
                    CUSTOM_VERTEX_UPDATE_WORLDPOS: `
                        #ifdef TREEBAKED
                        trTone = vec2(0.5);
                        #endif
                        #if defined(TREEWIND) && !defined(TREEBAKED)
                        {
                            vec2 o = finalWorld[3].xz;
                            trTone = fract(sin(vec2(dot(o, vec2(12.9898, 78.233)), dot(o, vec2(39.346, 11.135)))) * 43758.5453);
                            float hy = min(max(positionUpdated.y - 0.8, 0.0), 7.0);
                            #ifdef VERTEXCOLOR
                            if (abs(color.a - 0.2) < 0.04) hy = 0.0;                     // (objeto rígido: guarda-sol, silo, entulho — sem vento)
                            #endif
                            float ph = trW.x * 1.3 + dot(worldPos.xz, vec2(0.11, 0.17));
                            float sw = (sin(ph) * 0.6 + sin(ph * 2.3 + 1.7) * 0.25 + sin(trW.x * 0.37 + worldPos.x * 0.02) * 0.4) * trW.y;
                            worldPos.xz += vec2(trW.z, trW.w) * sw * hy * hy * 0.06;
                        }
                        #endif`,
                };
            }
        };
    },

    // ------------------------------------------------------------------ os modelos (os vértices de cada um, prontos para cada malha)
    // Detalhe das copas: 2 = bolhas de icosfera com 2 subdivisões (copas redondas); 1 (preset Low) = a principal com 2, as outras com 1.
    get lod() { return typeof Graphics !== 'undefined' && (Graphics.level === 'low' || Graphics.phoneOn) ? 1 : 2; },      // (celular modesto: a copa principal)
    _model(scene, model, lod = this.lod) {
        const C = this._models || (this._models = {}), key = model + '|' + lod, sMain = lod >= 1 ? 2 : 1, sAll = lod >= 2 ? 2 : 1;
        if (C[key]) return C[key];
        if (lod < -1) return (C[key] = this._mantoModel(scene, model));      // (−2: o MANTO — a copa numa bolha só)
        this.PARTS.far = lod < 0;                                            // (−1: a planta de LONGE — PARTS corta cachos e lados)
        try { return (C[key] = this._modelBuild(scene, model, sMain, sAll)); } finally { this.PARTS.far = false; }
    },
    // O MANTO DE COPAS: a folhagem da planta de longe (os vértices de folha e flor) numa bolha só, do tamanho dela e na cor média —
    // 20 triângulos. Sem folhagem (pedra, planta rígida): a de longe mesmo (e o manto não é criado: não seria mais leve).
    _mantoModel(scene, model) {
        const M = this._mantoParams(scene, model);
        if (!M) return this._model(scene, model, -1);
        const g = { p: [], n: [], c: [], i: [] };
        this.PARTS.blob(g, M.c, M.r, M.col, this._rng(model.length * 31 + 7), 0.12, 1, 'leaf');
        const vd = new BABYLON.VertexData();
        vd.positions = new Float32Array(g.p); vd.normals = new Float32Array(g.n); vd.colors = new Float32Array(g.c); vd.indices = new Uint16Array(g.i);
        return vd;
    },
    // A bolha do manto de uma espécie: o centro (c) e os raios (r) da folhagem do modelo de longe e a cor média dela (col); null sem
    // folhagem (pedra, planta rígida).
    _mantoParams(scene, model) {
        const C = this._mantoP || (this._mantoP = {});
        if (C[model] !== undefined) return C[model];
        const F = this._model(scene, model, -1), P = F.positions, Co = F.colors;
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, n = 0, r = 0, gg = 0, b = 0;
        for (let v = 0; v < P.length / 3; v++) {
            const a = Co[v * 4 + 3];
            if (a < 0.45) continue;                                          // (madeira e rígida: fora)
            const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
            if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z; if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z;
            r += Co[v * 4]; gg += Co[v * 4 + 1]; b += Co[v * 4 + 2]; n++;
        }
        return (C[model] = n < 12 ? null : { c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], r: [(x1 - x0) * 0.47, (y1 - y0) * 0.47, (z1 - z0) * 0.47], col: [r / n, gg / n, b / n] });
    },
    // A bolha UNITÁRIA do banco do manto (lod/MantoBank.js): raio 1 na origem, branca (a cor vem por instância) com o sombreado no alfa.
    _mantoUnit() {
        const g = { p: [], n: [], c: [], i: [] };
        this.PARTS.blob(g, [0, 0, 0], [1, 1, 1], [1, 1, 1], this._rng(4127), 0.12, 1, 'leaf');
        for (let k = 0; k < g.c.length; k += 4) g.c[k] = g.c[k + 1] = g.c[k + 2] = 1;
        const vd = new BABYLON.VertexData();
        vd.positions = new Float32Array(g.p); vd.normals = new Float32Array(g.n); vd.colors = new Float32Array(g.c); vd.indices = new Uint16Array(g.i);
        return vd;
    },
    // O banco do manto (criado na 1ª vez) com a espécie definida; null se a espécie não tem manto.
    _mantoBankFor(scene, model) {
        const M = this._mantoParams(scene, model);
        if (!M) return null;
        if (!this._mBank) this._mBank = new MantoBank(scene, this._mantoUnit(), this.material(scene), { flushMs: Config.lodLevels.impostor.flushMs, receiveShadows: LodLevels.POLICY[LodLevels.LOD3].receiveShadows });
        if (!this._mBank.has(model)) this._mBank.define(model, { c: M.c, r: M.r, col: this.PARTS._grade(M.col, 0.6) });
        return this._mBank;
    },
    _modelBuild(scene, model, sMain, sAll) {
        const g = { p: [], n: [], c: [], i: [] }, R = this._rng(model.length * 977 + model.charCodeAt(0) * 31);
        const B = this.PARTS, trunk = [0.36, 0.27, 0.19], dark = [0.27, 0.21, 0.15];
        switch (model) {
            case 'oak': case 'juca': case 'orchard': case 'jungle': case 'ipe': case 'ipeY': {
                const P = {
                    oak: { h: 4.8, r: 1.9, c: [0.33, 0.53, 0.2], n: 4 }, juca: { h: 5.4, r: 1.75, c: [0.36, 0.58, 0.26], n: 4 },
                    orchard: { h: 3.2, r: 1.4, c: [0.38, 0.58, 0.23], n: 3 }, jungle: { h: 6.2, r: 2.2, c: [0.24, 0.48, 0.2], n: 5 },
                    ipe: { h: 5.0, r: 1.8, c: [0.94, 0.5, 0.74], n: 4, fl: true }, ipeY: { h: 5.0, r: 1.8, c: [1.0, 0.84, 0.28], n: 4, fl: true },
                }[model];
                const crownY = P.h - P.r * 0.85;
                B.cyl(g, [0, 0, 0], [0.15, crownY, -0.1], 0.24 * P.r / 2, 0.12 * P.r / 2, 6, trunk, dark);
                B.cyl(g, [0.1, crownY * 0.6, -0.05], [P.r * 0.45, crownY + 0.4, 0.3], 0.1, 0.06, 5, trunk, dark);
                // COPA VOLUMOSA: o miolo e uma porção de cachos menores espalhados na casca (folhagem densa em camadas, contorno
                // irregular — não uma bolha só)
                B.blob(g, [0, crownY + 0.3, 0], [P.r * 0.8, P.r * 0.66, P.r * 0.8], P.c, R, 0.18, sMain, P.fl ? 'flower' : 'leaf');
                B.clumps(g, [0, crownY + 0.3, 0], [P.r * 0.78, P.r * 0.62, P.r * 0.78], P.n + 4, P.r * 0.46, P.c, R, sAll, P.fl ? 'flower' : 'leaf');
                if (P.fl) B.blob(g, [0, 0.02, 0], [P.r * 1.3, 0.015, P.r * 1.3], P.c, R, 0.08, 1, 'flower');      // o tapete de flores caídas
                if (model === 'orchard') for (let k = 0; k < 9; k++) { const a = R() * Math.PI * 2, y = crownY - 0.3 + R() * 1.2, r = P.r * 0.85; B.cyl(g, [Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a) * r, y - 0.14, Math.sin(a) * r], 0.08, 0.07, 4, [0.98, 0.6, 0.1], [0.9, 0.5, 0.1]); }
                break;
            }
            case 'bush': case 'bushR': case 'bushY': {                                    // arbustos variados (verde, flor vermelha, flor amarela)
                const fl = model === 'bushR' ? [0.86, 0.14, 0.12] : model === 'bushY' ? [0.98, 0.82, 0.18] : null;
                for (let k = 0; k < 3; k++) {
                    const a = k * 2.1 + R(), d = k === 0 ? 0 : 0.42;
                    B.blob(g, [Math.cos(a) * d, 0.55 - k * 0.08, Math.sin(a) * d], [0.82 - k * 0.14, 0.6 - k * 0.08, 0.82 - k * 0.14], fl || [0.26, 0.46, 0.18], R, 0.24, k === 0 ? sMain : 1, fl ? 'flower' : 'leaf');
                }
                for (let k = 0; k < 4; k++) B.cyl(g, [0, 0, 0], [Math.cos(k * 1.7) * 0.3, 0.45, Math.sin(k * 1.7) * 0.3], 0.04, 0.025, 4, trunk, dark);
                break;
            }
            case 'mango': {                                                                // mangueira: tronco grosso, copa densa e escura, mangas
                B.cyl(g, [0, 0, 0], [0.1, 2.4, 0], 0.36, 0.26, 7, trunk, dark);
                for (const [bx, bz] of [[1.1, 0.4], [-0.9, 0.7], [0.2, -1.1]]) B.cyl(g, [0.05, 2.0, 0], [bx, 3.6, bz], 0.16, 0.08, 5, trunk, dark);
                const cc = [0.17, 0.36, 0.13];
                B.blob(g, [0, 4.6, 0], [2.5, 1.9, 2.5], cc, R, 0.2, sMain);
                B.clumps(g, [0, 4.4, 0], [2.4, 1.8, 2.4], 13, 1.05, cc, R, sAll);
                for (let k = 0; k < 12; k++) {                                              // as mangas (laranja e vermelho) penduradas na borda da copa
                    const a = R() * Math.PI * 2, y = 3.0 + R() * 2.6, r = 2.4 + R() * 0.5;
                    B.cyl(g, [Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a) * r, y - 0.2, Math.sin(a) * r], 0.1, 0.08, 4, R() < 0.5 ? [0.95, 0.55, 0.12] : [0.9, 0.3, 0.12], [0.85, 0.5, 0.1]);
                }
                break;
            }
            case 'flamboyant': {                                                           // flamboyant: galhos abertos e a copa em guarda-chuva vermelha
                B.cyl(g, [0, 0, 0], [0, 2.2, 0], 0.3, 0.22, 7, trunk, dark);
                for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + 0.4; B.cyl(g, [0, 2.0, 0], [Math.cos(a) * 2.4, 3.6, Math.sin(a) * 2.4], 0.14, 0.06, 5, trunk, dark); }
                B.blob(g, [0, 4.0, 0], [3.6, 1.1, 3.6], [0.86, 0.3, 0.12], R, 0.2, sMain, 'flower');
                for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + R(); B.blob(g, [Math.cos(a) * 2.6, 3.7 + R() * 0.5, Math.sin(a) * 2.6], [1.6, 0.8, 1.6], [0.88, 0.36, 0.14], R, 0.22, sAll, 'flower'); }
                break;
            }
            case 'jacaranda': case 'quaresmeira': {                                        // jacarandá (azul-violeta, alto) e quaresmeira (roxa, baixa)
                const J = model === 'jacaranda', H = J ? 5.6 : 3.4, rr = J ? 2.1 : 1.6, col = J ? [0.5, 0.46, 0.8] : [0.6, 0.36, 0.76];
                B.cyl(g, [0, 0, 0], [0.2, H - rr, 0.1], J ? 0.22 : 0.14, 0.1, 6, trunk, dark);
                if (!J) for (let k = 0; k < 3; k++) { const a = k * 2.1; B.cyl(g, [0, 0.3, 0], [Math.cos(a) * 0.9, H - rr, Math.sin(a) * 0.9], 0.08, 0.05, 4, trunk, dark); }
                B.blob(g, [0.2, H - 0.2, 0.1], [rr, rr * 0.8, rr], col, R, 0.22, sMain, 'flower');
                for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + R(); B.blob(g, [Math.cos(a) * rr * 0.75, H - rr * 0.5 + R() * 0.6, Math.sin(a) * rr * 0.75], [rr * 0.65, rr * 0.55, rr * 0.65], col, R, 0.22, sAll, 'flower'); }
                if (J) B.blob(g, [0, 0.02, 0], [2.4, 0.015, 2.4], col, R, 0.05, 1, 'flower');      // flores caídas no chão
                break;
            }
            case 'imperial': {                                                             // palmeira imperial: tronco reto e liso, palmito verde, palmas
                B.cyl(g, [0, 0, 0], [0, 1.0, 0], 0.48, 0.36, 8, [0.72, 0.71, 0.67], [0.6, 0.58, 0.54]);
                B.cyl(g, [0, 1.0, 0], [0, 11.6, 0], 0.36, 0.28, 8, [0.8, 0.79, 0.75], [0.72, 0.71, 0.67]);
                B.cyl(g, [0, 11.6, 0], [0, 13.4, 0], 0.3, 0.24, 8, [0.36, 0.5, 0.24], [0.42, 0.56, 0.28]);
                for (let k = 0; k < 12; k++) B.frond(g, [0, 13.4, 0], k / 12 * Math.PI * 2 + R() * 0.25, 3.6 + R() * 0.6, 0.55 + R() * 0.2, 0.42, [0.28, 0.48, 0.2], [0.2, 0.36, 0.14]);
                break;
            }
            case 'eucalyptus': {                                                           // eucalipto de plantação: tronco branco altíssimo, copa estreita no alto
                const H = 30, FR = this.PARTS.far;                                          // (de LONGE: metade do tronco e dos tufos)
                if (FR) {
                    B.cyl(g, [0, 0, 0], [0, H * 0.84, 0], 0.34, 0.13, 5, [0.8, 0.77, 0.7], [0.74, 0.68, 0.58]);
                    for (let k = 0; k < 3; k++) { const y = H * 0.66 + k * H * 0.11, a = k * 2.4 + R(), d = 0.4 + R() * 0.5; B.blob(g, [Math.cos(a) * d * 1.5, y + 0.4, Math.sin(a) * d * 1.5], [1.3, 2.4, 1.3], [0.36, 0.47, 0.37], R, 0.25, 1); }
                    B.blob(g, [0, H + 0.6, 0], [0.9, 1.6, 0.9], [0.36, 0.47, 0.37], R, 0.25, 1);
                    break;
                }
                for (let s = 0; s < 6; s++) B.cyl(g, [0, s * H * 0.14, 0], [0.04 * Math.sin(s), (s + 1) * H * 0.14, 0.03 * Math.cos(s)], 0.34 - s * 0.035, 0.34 - (s + 1) * 0.035, 6, s % 2 ? [0.86, 0.84, 0.78] : [0.74, 0.68, 0.58], [0.8, 0.77, 0.7]);
                const cc = [0.36, 0.47, 0.37];
                for (let k = 0; k < 6; k++) {
                    const y = H * 0.62 + k * H * 0.065, a = k * 2.4 + R(), d = 0.3 + R() * 0.6;
                    B.cyl(g, [0, y - 0.8, 0], [Math.cos(a) * d * 1.6, y, Math.sin(a) * d * 1.6], 0.06, 0.03, 4, [0.78, 0.74, 0.66], [0.7, 0.66, 0.58]);
                    B.blob(g, [Math.cos(a) * d * 1.7, y + 0.4, Math.sin(a) * d * 1.7], [1.25 - k * 0.08, 1.9, 1.25 - k * 0.08], cc, R, 0.25, k < 2 ? sMain : 1);
                }
                B.blob(g, [0, H + 0.6, 0], [0.9, 1.6, 0.9], cc, R, 0.25, 1);
                break;
            }
            case 'fern': {                                                                 // samambaia: frondes em roseta, arqueadas
                for (let k = 0; k < 14; k++) B.frond(g, [0, 0.12, 0], k / 14 * Math.PI * 2 + R() * 0.3, 1.0 + R() * 0.35, 0.95, 0.2, [0.22, 0.5, 0.18], [0.3, 0.6, 0.22]);
                break;
            }
            case 'roadside': {                                                             // vegetação de beira de estrada: capim com flores miúdas
                B.blades(g, 16, 0.55, 0.7, 0.05, [0.32, 0.5, 0.2], [0.5, 0.62, 0.28], R);
                const F = [[0.98, 0.98, 0.95], [0.98, 0.85, 0.2], [0.95, 0.5, 0.7], [0.65, 0.45, 0.9], [0.98, 0.55, 0.15]];
                for (let k = 0; k < 9; k++) { const a = R() * Math.PI * 2, r = R() * 0.5, y = 0.35 + R() * 0.35; B.cyl(g, [Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(a) * r, y, Math.sin(a) * r], 0.012, 0.012, 3, [0.3, 0.45, 0.2], [0.3, 0.45, 0.2]); B.cyl(g, [Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a) * r, y + 0.06, Math.sin(a) * r], 0.06, 0.05, 5, F[k % F.length], F[k % F.length]); }
                break;
            }
            case 'reed': B.blades(g, 22, 0.6, 1.5, 0.06, [0.4, 0.5, 0.22], [0.66, 0.68, 0.36], R); break;          // capim alto (e junco)
            case 'dry': B.blades(g, 16, 0.5, 0.95, 0.05, [0.56, 0.52, 0.28], [0.8, 0.72, 0.42], R); break;          // capim seco
            case 'tuft': B.blades(g, 16, 0.4, 0.5, 0.04, [0.28, 0.46, 0.16], [0.5, 0.64, 0.28], R); break;          // tufo de grama
            case 'capim': {                                                                // capim-colonião: touceira alta, folhas largas arqueadas, pontas secas
                B.blades(g, 26, 0.55, 1.7, 0.07, [0.3, 0.46, 0.17], [0.7, 0.68, 0.36], R);
                for (let k = 0; k < 7; k++) { const a = R() * Math.PI * 2, r = R() * 0.3, h = 1.5 + R() * 0.6, p = [Math.cos(a) * r, 0, Math.sin(a) * r]; B.blade(g, p, a, h, 0.012, 0.25, [0.5, 0.5, 0.3], [0.82, 0.74, 0.5]); }      // as hastes com a panícula
                break;
            }
            case 'rock': case 'rockB': {                                                   // pedra: bloco de granito meio enterrado, com musgo em cima
                const sq = model === 'rock' ? [1.0, 0.55, 0.8] : [0.8, 0.75, 1.0];
                B.rock(g, [0, 0.12, 0], sq, R, 1.0);
                if (R() < 0.8) B.rock(g, [0.9, 0.0, 0.5], [0.45, 0.3, 0.4], R, 0.9);
                break;
            }
            case 'parasol': {                                                              // guarda-sol de praia: mastro, copa em gomos listrados, a franja
                const C = [[0.92, 0.18, 0.15], [0.12, 0.42, 0.78], [0.98, 0.78, 0.12], [0.1, 0.6, 0.32], [0.95, 0.45, 0.1]][Math.floor(R() * 5)], W = [0.96, 0.95, 0.9];
                B.cyl(g, [0, 0, 0], [0, 2.9, 0], 0.05, 0.04, 6, [0.85, 0.85, 0.82], [0.7, 0.7, 0.68]);
                const n = 10, top = [0, 2.95, 0], rr = 1.75, rim = 2.3;
                for (let k = 0; k < n; k++) {                                              // gomos: o meio do gomo um pouco mais baixo (a lona cede)
                    const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2, am = (a0 + a1) / 2, col = k % 2 ? C : W;
                    const P0 = [Math.cos(a0) * rr, rim, Math.sin(a0) * rr], P1 = [Math.cos(a1) * rr, rim, Math.sin(a1) * rr], PM = [Math.cos(am) * rr * 0.62, rim + 0.32, Math.sin(am) * rr * 0.62];
                    for (const [a, b, c] of [[top, P0, PM], [top, PM, P1], [PM, P0, P1]]) {
                        const base = g.p.length / 3, nx = 0, ny = 1, nz = 0;
                        for (const p of [a, b, c]) B._push(g, p[0], p[1], p[2], p[0] * 0.3 + nx, ny, p[2] * 0.3 + nz, col.map((v) => v * (p === top ? 1.05 : 0.92)));
                        g.i.push(base, base + 1, base + 2);
                    }
                    const F0 = [P0[0], rim - 0.16, P0[2]], F1 = [P1[0], rim - 0.16, P1[2]], base = g.p.length / 3;      // franja
                    for (const p of [P0, P1, F1, F0]) B._push(g, p[0], p[1], p[2], Math.cos(am), 0, Math.sin(am), col.map((v) => v * 0.85));
                    g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
                }
                break;
            }
            case 'trashpile': {                                                            // monte de lixo: sacos pretos, caixas e garrafa
                const bag = [[0.07, 0.07, 0.08], [0.12, 0.13, 0.14], [0.2, 0.28, 0.45], [0.85, 0.85, 0.82]];
                for (let k = 0; k < 6; k++) { const a = R() * 6.28, r = R() * 0.5, s = 0.28 + R() * 0.16; B.blob(g, [Math.cos(a) * r, s * 0.8 + (k > 3 ? 0.25 : 0), Math.sin(a) * r], [s, s * 0.85, s * 1.1], bag[Math.floor(R() * bag.length)], R, 0.18, 1, 'wood'); }
                for (let k = 0; k < 2; k++) { const a = R() * 6.28, r = 0.4 + R() * 0.3; B.cyl(g, [Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(a) * r, 0.3, Math.sin(a) * r], 0.2, 0.2, 4, [0.62, 0.48, 0.3], [0.5, 0.38, 0.24]); }
                B.cyl(g, [0.55, 0.05, -0.2], [0.75, 0.08, -0.35], 0.05, 0.03, 6, [0.2, 0.55, 0.3], [0.2, 0.55, 0.3]);
                break;
            }
            case 'rubble': {                                                               // entulho: cacos de tijolo, blocos, tábuas, areia
                B.blob(g, [0, 0.05, 0], [0.75, 0.16, 0.65], [0.62, 0.56, 0.48], R, 0.25, 1, 'wood');
                for (let k = 0; k < 9; k++) {                                              // cacos: tijolo (vermelho) e bloco (cinza)
                    const a = R() * 6.28, r = R() * 0.6, y = 0.12 + R() * 0.12, brick = R() < 0.5, c0 = g.c.length;
                    B.rock(g, [Math.cos(a) * r, y, Math.sin(a) * r], [0.12 + R() * 0.08, 0.07, 0.1], R, 1);
                    const col = brick ? [0.72, 0.36, 0.22] : [0.62, 0.61, 0.58];
                    for (let q = c0; q < g.c.length; q += 4) { const v = 0.8 + 0.25 * R(); g.c[q] = col[0] * v; g.c[q + 1] = col[1] * v; g.c[q + 2] = col[2] * v; }
                }
                for (let k = 0; k < 2; k++) { const a = R() * 6.28; B.cyl(g, [Math.cos(a) * 0.6, 0.18, Math.sin(a) * 0.6], [-Math.cos(a) * 0.5, 0.3, -Math.sin(a) * 0.5], 0.05, 0.05, 4, [0.5, 0.38, 0.24], [0.42, 0.32, 0.2]); }
                break;
            }
            case 'stain': {                                                                // mancha de lama/óleo no chão: duas poças rasas e restos chatos
                const mud = [0.22 + R() * 0.06, 0.18 + R() * 0.04, 0.14 + R() * 0.03];
                B.blob(g, [0, 0.012, 0], [0.9 + R() * 0.3, 0.012, 0.6 + R() * 0.3], mud, R, 0.3, 1, 'wood');
                B.blob(g, [0.5, 0.016, 0.2], [0.45, 0.012, 0.35], mud.map((v) => v * 0.85), R, 0.3, 1, 'wood');
                for (let k = 0; k < 4; k++) {
                    const c0 = g.c.length;
                    B.rock(g, [(R() - 0.5) * 1.6, 0.025, (R() - 0.5) * 1.1], [0.1, 0.015, 0.08], R, 1);
                    for (let q = c0; q < g.c.length; q += 4) { const v = 0.75 + 0.3 * R(); g.c[q] = 0.6 * v; g.c[q + 1] = 0.56 * v; g.c[q + 2] = 0.5 * v; }
                }
                break;
            }
            case 'haybale': {                                                              // fardo de feno (rolo deitado)
                B.cyl(g, [-0.62, 0.62, 0], [0.62, 0.62, 0], 0.62, 0.62, 12, [0.86, 0.72, 0.38], [0.78, 0.64, 0.32]);      // (o giro vem da instância)
                for (const s of [-1, 1]) B.blob(g, [s * 0.63, 0.62, 0], [0.05, 0.6, 0.6], [0.8, 0.66, 0.34], R, 0.05, 1, 'wood');
                break;
            }
            case 'silo': {                                                                 // silo: cilindro de chapa, o teto cônico e a escada
                B.cyl(g, [0, 0, 0], [0, 7.2, 0], 1.6, 1.6, 14, [0.78, 0.8, 0.82], [0.62, 0.64, 0.66]);
                B.cyl(g, [0, 7.2, 0], [0, 8.6, 0], 1.65, 0.12, 14, [0.7, 0.72, 0.74], [0.7, 0.72, 0.74]);
                for (let k = 1; k < 7; k++) B.cyl(g, [0, k * 1.05, 0], [0, k * 1.05 + 0.06, 0], 1.63, 1.63, 14, [0.55, 0.57, 0.6], [0.55, 0.57, 0.6]);      // os anéis da chapa
                B.cyl(g, [1.68, 0, 0.25], [1.68, 7.4, 0.25], 0.03, 0.03, 4, [0.3, 0.3, 0.32], [0.3, 0.3, 0.32]); B.cyl(g, [1.68, 0, -0.25], [1.68, 7.4, -0.25], 0.03, 0.03, 4, [0.3, 0.3, 0.32], [0.3, 0.3, 0.32]);
                break;
            }
            case 'pebbles': for (let k = 0; k < 9; k++) { const a = R() * Math.PI * 2, r = 0.2 + R() * 0.75, s = 0.08 + R() * 0.16; B.rock(g, [Math.cos(a) * r, 0, Math.sin(a) * r], [s, s * 0.7, s * 0.9], R, 0.6); } break;      // cascalho
            case 'sansevieria': {                                                          // espada-de-são-jorge: lâminas eretas com a borda amarela
                for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + R(), r = 0.12 + R() * 0.1; B.blade(g, [Math.cos(a) * r, 0, Math.sin(a) * r], a, 0.85 + R() * 0.4, 0.09, 0.08, [0.16, 0.36, 0.16], [0.62, 0.62, 0.22]); }
                break;
            }
            case 'cactus': {                                                               // mandacaru: coluna e dois braços
                const cc = [0.3, 0.5, 0.26], cd = [0.22, 0.4, 0.2];
                B.cyl(g, [0, 0, 0], [0, 2.8, 0], 0.22, 0.2, 8, cc, cd); B.blob(g, [0, 2.8, 0], [0.2, 0.12, 0.2], cc, R, 0.02, 1, 'wood');
                for (const [sx, y0, h] of [[1, 0.9, 1.3], [-1, 1.4, 1.0]]) {
                    B.cyl(g, [0, y0, 0], [sx * 0.6, y0 + 0.1, 0], 0.15, 0.15, 6, cc, cd);
                    B.cyl(g, [sx * 0.6, y0 + 0.05, 0], [sx * 0.6, y0 + h, 0], 0.15, 0.14, 6, cc, cd); B.blob(g, [sx * 0.6, y0 + h, 0], [0.14, 0.09, 0.14], cc, R, 0.02, 1, 'wood');
                }
                break;
            }
            case 'bamboo': {                                                               // bambuzal: touceira de colmos finos, arqueados, com folhas no alto
                for (let k = 0; k < 14; k++) {
                    const a = R() * Math.PI * 2, r = R() * 0.7, h = 6 + R() * 3, lean = 0.6 + R() * 1.2, bx = Math.cos(a) * r, bz = Math.sin(a) * r;
                    B.cyl(g, [bx, 0, bz], [bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean], 0.05, 0.035, 4, [0.5, 0.6, 0.24], [0.42, 0.52, 0.2]);
                    B.blob(g, [bx + Math.cos(a) * lean * 1.05, h - 0.6, bz + Math.sin(a) * lean * 1.05], [0.7, 1.1, 0.7], [0.32, 0.52, 0.2], R, 0.3, 1);
                }
                break;
            }
            case 'monstera': {                                                             // folhagens tropicais (costela-de-adão): folhas largas em hastes
                for (let k = 0; k < 8; k++) {
                    const a = k / 8 * Math.PI * 2 + R() * 0.4, l = 0.5 + R() * 0.3, top = [Math.cos(a) * 0.25, 0.5 + R() * 0.35, Math.sin(a) * 0.25];
                    B.cyl(g, [0, 0, 0], top, 0.02, 0.015, 3, [0.3, 0.45, 0.2], [0.3, 0.45, 0.2]);
                    B.frond(g, top, a, l + 0.3, 0.5, 0.42, [0.14, 0.42, 0.16], [0.2, 0.5, 0.2]);
                }
                break;
            }
            case 'pine': case 'cypress': {
                const cy = model === 'cypress';
                B.cyl(g, [0, 0, 0], [0, cy ? 1.2 : 1.6, 0], 0.22, 0.18, 6, trunk, dark);
                if (cy) B.blob(g, [0, 3.6, 0], [0.95, 2.8, 0.95], [0.2, 0.36, 0.2], R, 0.12, sMain);
                else for (let k = 0; k < 4; k++) B.cone(g, [0, 1.3 + k * 1.35, 0], 2.0 - k * 0.42, 2.2 - k * 0.2, 8, [0.17, 0.34, 0.2], R);
                break;
            }
            case 'araucaria': {                                                            // pinheiro-do-paraná: o candelabro — galhos em taça com tufos nas pontas
                B.cyl(g, [0, 0, 0], [0, 8.4, 0], 0.3, 0.14, 6, [0.42, 0.32, 0.24], dark);
                const cc = [0.17, 0.33, 0.16], FR = this.PARTS.far;                         // (de LONGE: um andar de galhos, cada um numa peça só)
                if (FR) {
                    for (let k = 0; k < 7; k++) {
                        const a = k / 7 * Math.PI * 2, tip = [Math.cos(a) * 2.6, 7.1, Math.sin(a) * 2.6];
                        B.cyl(g, [0, 6.6, 0], tip, 0.08, 0.05, 3, [0.4, 0.3, 0.22], dark);
                        B.blob(g, tip, [1.0, 0.4, 1.0], cc, R, 0.22, 1);
                    }
                    B.blob(g, [0, 8.6, 0], [1.1, 0.5, 1.1], cc, R, 0.2, 1);
                    break;
                }
                for (let t = 0; t < 2; t++) for (let k = 0; k < 7; k++) {
                    const a = k / 7 * Math.PI * 2 + t * 0.45, y0 = 6.2 + t * 1.2, r = 2.8 - t * 0.9, tip = [Math.cos(a) * r, y0 + 1.0 - t * 0.2, Math.sin(a) * r];
                    B.cyl(g, [0, y0, 0], [Math.cos(a) * r * 0.6, y0 - 0.1, Math.sin(a) * r * 0.6], 0.08, 0.06, 4, [0.4, 0.3, 0.22], dark);
                    B.cyl(g, [Math.cos(a) * r * 0.6, y0 - 0.1, Math.sin(a) * r * 0.6], tip, 0.06, 0.04, 4, [0.4, 0.3, 0.22], dark);
                    B.blob(g, tip, [0.8, 0.32, 0.8], cc, R, 0.22, t === 0 && k < 2 ? sMain : 1);
                }
                B.blob(g, [0, 8.6, 0], [0.9, 0.4, 0.9], cc, R, 0.2, 1);
                break;
            }
            case 'palm': {
                const top = B.trunkCurve(g, 6.8, 0.22, 0.15, 0.9, [0.52, 0.42, 0.3], [0.36, 0.28, 0.2]);
                for (let k = 0; k < 11; k++) B.frond(g, top, k / 11 * Math.PI * 2 + R() * 0.3, 3.2 + R() * 0.7, 0.62 + R() * 0.2, 0.42 + R() * 0.25, [0.3, 0.52, 0.2], [0.24, 0.4, 0.14]);
                for (let k = 0; k < 5; k++) { const a = k * 1.3; B.blob(g, [top[0] + Math.cos(a) * 0.28, top[1] - 0.35, top[2] + Math.sin(a) * 0.28], [0.2, 0.22, 0.2], [0.42, 0.36, 0.16], R, 0.05, 1, 'wood'); }      // os cocos
                break;
            }
            case 'banana': {
                const top = B.trunkCurve(g, 1.9, 0.2, 0.16, 0.15, [0.46, 0.5, 0.28], [0.34, 0.38, 0.2]);
                for (let k = 0; k < 8; k++) B.frond(g, top, k / 8 * Math.PI * 2 + R() * 0.5, 2.0 + R() * 0.5, 0.7 + R() * 0.3, 0.6 + R() * 0.2, [0.36, 0.6, 0.22], [0.3, 0.5, 0.18]);
                B.cyl(g, [top[0] + 0.25, top[1] - 0.1, top[2]], [top[0] + 0.45, top[1] - 0.9, top[2] + 0.1], 0.16, 0.12, 6, [0.48, 0.62, 0.24], [0.4, 0.54, 0.2]);      // o cacho
                B.blob(g, [top[0] + 0.5, top[1] - 1.15, top[2] + 0.12], [0.12, 0.22, 0.12], [0.5, 0.18, 0.32], R, 0.05, 1, 'wood');                                   // o coração (a flor)
                break;
            }
        }
        if (this.RIGID.has(model)) for (let k = 3; k < g.c.length; k += 4) g.c[k] = 0.2;      // (rígido: sem vento)
        const vd = new BABYLON.VertexData();
        vd.positions = new Float32Array(g.p); vd.normals = new Float32Array(g.n); vd.colors = new Float32Array(g.c);
        vd.indices = g.p.length / 3 > 65535 ? new Uint32Array(g.i) : new Uint16Array(g.i);
        return vd;
    },
    _rng(seed) { let s = seed >>> 0 || 1; return () => { s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917); s >>>= 0; return (s & 0xffffff) / 0x1000000; }; },
};

// Peças de geometria (acrescentam em g = { p, n, c, i }).
Trees3D.PARTS = {
    _ico: {},
    // icosfera unitária: 2 subdivisões (80 triângulos) na bolha principal da copa, 1 (20) nas menores
    ico(sub) {
        if (this._ico[sub]) return this._ico[sub];
        const vd = BABYLON.CreateIcoSphereVertexData({ radius: 1, subdivisions: sub, flat: false });
        return (this._ico[sub] = { p: Array.from(vd.positions), i: Array.from(vd.indices) });
    },
    // a = o ALFA da cor do vértice, que diz ao shader o que é (Trees3D._windClass): 0 = madeira (a cor já sombreada); folha e flor =
    // a cor da espécie SEM sombra e o sombreado (a oclusão falsa) codificado no alfa — leaf(sh) / flower(sh).
    // O TOM DA VEGETAÇÃO (a vibe pesada do jogo: um retrato do mundo do crime, não um cartão-postal): folha e flor (alfa ≥ 0,25) saem
    // dessaturadas, escurecidas e puxadas para o oliva/terra seco — o verde-pasto vivo vira mata suja, a flor vira pétala desbotada.
    // Madeira, pedra, lixo e objetos rígidos (alfa 0) ficam como estão. Todo vértice de folha passa por aqui (_push).
    GRADE: { leaf: { desat: 0.42, mul: [0.86, 0.8, 0.68] }, flower: { desat: 0.66, mul: [0.88, 0.78, 0.72] } },
    _grade(c, a) {
        const G = a > 0.755 ? this.GRADE.flower : this.GRADE.leaf, L = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2], k = 1 - G.desat, m = G.mul;
        return [(L + (c[0] - L) * k) * m[0], (L + (c[1] - L) * k) * m[1], (L + (c[2] - L) * k) * m[2]];
    },
    _push(g, x, y, z, nx, ny, nz, c, a = 0) {
        if (a >= 0.25) c = this._grade(c, a);
        g.p.push(x, y, z);
        const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz || 1);
        g.n.push(nx * l, ny * l, nz * l);
        g.c.push(c[0], c[1], c[2], a);
    },
    leaf(sh) { return 0.5 + 0.24 * Math.max(0, Math.min(1, (sh - 0.4) / 0.9)); },
    flower(sh) { return 0.76 + 0.24 * Math.max(0, Math.min(1, (sh - 0.4) / 0.9)); },
    // Bolha de folhagem: icosfera com raios (rx, ry, rz) entortada por ruído; mais clara em cima, escura embaixo. mode: 'leaf' (folhagem,
    // o shader põe os tufos), 'flower' (a cor da flor, em manchas sobre o verde) ou 'wood' (cor lisa: os cocos).
    blob(g, c, r, col, R, jit, sub = 1, mode = 'leaf') {
        const I = this.ico(sub), base = g.p.length / 3, ph = R() * 10;
        for (let k = 0; k < I.p.length; k += 3) {
            const x = I.p[k], y = I.p[k + 1], z = I.p[k + 2];
            const w = 1 + (Math.sin(x * 3.1 + ph) * Math.sin(y * 2.7 + ph * 1.3) * Math.sin(z * 3.3 - ph) + (R() - 0.5) * 0.25) * jit;      // (ruído suave: a copa ondulada, não facetada)
            const sh = 0.62 + 0.45 * (y * 0.5 + 0.5) + (R() - 0.5) * 0.05;
            const px = c[0] + x * r[0] * w, py = c[1] + y * r[1] * w, pz = c[2] + z * r[2] * w;
            if (mode === 'wood') this._push(g, px, py, pz, x, y + 0.35, z, [col[0] * sh, col[1] * sh, col[2] * sh]);
            else this._push(g, px, py, pz, x, y + 0.35, z, col, mode === 'flower' ? this.flower(sh) : this.leaf(sh));
        }
        for (const i of I.i) g.i.push(base + i);
    },
    // CACHOS de folhagem na casca de um elipsoide (centro c, raios r): `n` bolhas de raio ~`s` espalhadas por igual (espiral de
    // Fibonacci, mais em cima que embaixo) — a copa ganha volume e contorno recortado
    clumps(g, c, r, n, s, col, R, sub = 1, mode = 'leaf') {
        if (this.far) { n = Math.max(2, Math.round(n / 3)); s *= 1.35; }      // (de longe: um terço dos cachos, maiores — o volume da copa fica)
        for (let k = 0; k < n; k++) {
            const y = 1 - (k + 0.5) / n * 1.55, rad = Math.sqrt(Math.max(0, 1 - y * y)), a = k * 2.39996 + R() * 0.6;
            const q = s * (0.75 + 0.5 * R()) * (y < -0.2 ? 0.8 : 1);
            this.blob(g, [c[0] + Math.cos(a) * rad * r[0], c[1] + y * r[1], c[2] + Math.sin(a) * rad * r[2]], [q, q * 0.85, q], col, R, 0.22, sub, mode);
        }
    },
    // Tronco cônico de a até b (raios ra → rb), `n` lados.
    cyl(g, a, b, ra, rb, n, col, colLow) {
        if (this.far) n = Math.max(3, Math.ceil(n / 2));                   // (de longe: metade dos lados)
        const base = g.p.length / 3, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const ax = [dx / L, dy / L, dz / L], t = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const u = [ax[1] * t[2] - ax[2] * t[1], ax[2] * t[0] - ax[0] * t[2], ax[0] * t[1] - ax[1] * t[0]], ul = Math.hypot(...u);
        u[0] /= ul; u[1] /= ul; u[2] /= ul;
        const v = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]];
        for (let s = 0; s <= 1; s++) {
            const P = s ? b : a, r = s ? rb : ra, cc = s ? col : colLow;
            for (let k = 0; k < n; k++) {
                const an = k / n * Math.PI * 2, cx = Math.cos(an), sx = Math.sin(an);
                const nx = u[0] * cx + v[0] * sx, ny = u[1] * cx + v[1] * sx, nz = u[2] * cx + v[2] * sx;
                this._push(g, P[0] + nx * r, P[1] + ny * r, P[2] + nz * r, nx, ny, nz, cc);
            }
        }
        for (let k = 0; k < n; k++) { const k1 = (k + 1) % n; g.i.push(base + k, base + n + k, base + k1, base + k1, base + n + k, base + n + k1); }
    },
    // PEDRA (cor sólida — alfa 0, sem o shader da folhagem): icosfera entortada por ruído, achatada `sq`, granito cinza-quente com o
    // topo esverdeado (musgo) e a base mais escura (terra encostada); `k` = claridade.
    // (pedra PEQUENA — cascalho, caco de tijolo, a pedra menor ao lado do bloco: 20 triângulos em vez de 80; com até meio metro a
    // diferença não se vê, e o cascalho sozinho somava 600 mil triângulos por quadro na mata)
    rock(g, c, sq, R, k = 1) {
        const I = this.ico(this.far || Math.max(sq[0], sq[1], sq[2]) <= 0.5 ? 1 : 2), base = g.p.length / 3, ph = R() * 10, tint = [0.5 + R() * 0.08, 0.48 + R() * 0.06, 0.44 + R() * 0.05];
        for (let i = 0; i < I.p.length; i += 3) {
            const x = I.p[i], y = I.p[i + 1], z = I.p[i + 2];
            const w = 1 + 0.22 * Math.sin(x * 4.1 + ph) * Math.sin(y * 3.3 + ph * 0.7) * Math.sin(z * 3.7 - ph) + (R() - 0.5) * 0.12 + (y > 0.55 ? -0.18 * (y - 0.55) : 0);      // (topo aplainado)
            const px = c[0] + x * sq[0] * w, py = c[1] + y * sq[1] * w, pz = c[2] + z * sq[2] * w;
            const moss = Math.max(0, y - 0.35) * 1.2 * (0.5 + R() * 0.5), sh = (0.62 + 0.4 * (y * 0.5 + 0.5)) * k, low = y < -0.2 ? 0.75 : 1;
            const col = [(tint[0] * (1 - moss) + 0.3 * moss) * sh * low, (tint[1] * (1 - moss) + 0.42 * moss) * sh * low, (tint[2] * (1 - moss) + 0.2 * moss) * sh * low];
            this._push(g, px, py, pz, x * sq[1] * sq[2], y * sq[0] * sq[2] + 0.15, z * sq[0] * sq[1], col);
        }
        for (const i of I.i) g.i.push(base + i);
    },
    // Lâmina (capim, espada-de-são-jorge): sai de p na direção a, sobe `h`, largura w afinando, curvando `bend` para fora.
    blade(g, p, a, h, w, bend, col, colTip) {
        const seg = 3, dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx, base = g.p.length / 3;
        for (let s = 0; s <= seg; s++) {
            const t = s / seg, ww = w * (1 - t * 0.85), c = [col[0] + (colTip[0] - col[0]) * t, col[1] + (colTip[1] - col[1]) * t, col[2] + (colTip[2] - col[2]) * t];
            const x = p[0] + dx * bend * h * t * t, y = p[1] + h * t, z = p[2] + dz * bend * h * t * t;
            this._push(g, x + px * ww, y, z + pz * ww, dx, 0.6, dz, c, this.leaf(0.6 + t * 0.6));
            this._push(g, x - px * ww, y, z - pz * ww, dx, 0.6, dz, c, this.leaf(0.6 + t * 0.6));
        }
        for (let s = 0; s < seg; s++) { const o = base + s * 2; g.i.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    },
    // Moita de n lâminas num raio r, alturas até h.
    blades(g, n, r, h, w, col, colTip, R) {
        if (this.far) n = Math.max(2, Math.round(n / 3));
        for (let k = 0; k < n; k++) { const a = R() * Math.PI * 2, d = Math.sqrt(R()) * r; this.blade(g, [Math.cos(a) * d * 0.5, 0, Math.sin(a) * d * 0.5], a, h * (0.55 + 0.45 * R()), w, 0.25 + R() * 0.35, col, colTip); }
    },
    // Cone de galhos (pinheiro): base de raio r em c, altura h.
    cone(g, c, r, h, n, col, R) {
        if (this.far) n = Math.max(5, Math.ceil(n / 2));
        const base = g.p.length / 3;
        for (let k = 0; k < n; k++) {
            const an = k / n * Math.PI * 2, rr = r * (0.85 + 0.3 * R()), dy = (R() - 0.5) * 0.25;
            const sh = 0.7 + (R() - 0.5) * 0.15;
            this._push(g, c[0] + Math.cos(an) * rr, c[1] + dy, c[2] + Math.sin(an) * rr, Math.cos(an), 0.55, Math.sin(an), col, this.leaf(sh));
        }
        this._push(g, c[0], c[1] + h, c[2], 0, 1, 0, col, this.leaf(1.25));
        this._push(g, c[0], c[1] + 0.25, c[2], 0, -1, 0, col, this.leaf(0.5));
        for (let k = 0; k < n; k++) { const k1 = (k + 1) % n; g.i.push(base + k, base + n, base + k1, base + k1, base + n + 1, base + k); }
    },
    // Tronco curvo (palmeira, bananeira): devolve o topo.
    trunkCurve(g, h, r0, r1, bend, col, colLow) {
        const seg = 6;
        let prev = [0, 0, 0];
        for (let s = 1; s <= seg; s++) {
            const t = s / seg, p = [bend * t * t, h * t, bend * 0.35 * t * t];
            const ra = r0 + (r1 - r0) * (s - 1) / seg, rb = r0 + (r1 - r0) * t;
            this.cyl(g, prev, p, ra, rb, 6, s % 2 ? col : colLow, s % 2 ? colLow : col);
            prev = p;
        }
        return prev;
    },
    // Palma/folha: fita que sai do topo na direção `a`, comprimento L, caindo `droop`, largura w.
    frond(g, top, a, L, droop, w, col, colTip) {
        const seg = 5, dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx, base = g.p.length / 3;
        for (let s = 0; s <= seg; s++) {
            const t = s / seg, x = top[0] + dx * L * t, y = top[1] + 0.35 * L * t - droop * L * t * t * 1.1, z = top[2] + dz * L * t;
            const ww = w * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.08)) * (1 - t * 0.35);
            const c = [col[0] + (colTip[0] - col[0]) * t, col[1] + (colTip[1] - col[1]) * t, col[2] + (colTip[2] - col[2]) * t];
            const ny = 1, nx = dx * (droop * 2 * t - 0.35), nz = dz * (droop * 2 * t - 0.35);
            this._push(g, x + px * ww, y - ww * 0.25, z + pz * ww, nx + px * 0.4, ny, nz + pz * 0.4, c, this.leaf(1));
            this._push(g, x - px * ww, y - ww * 0.25, z - pz * ww, nx - px * 0.4, ny, nz - pz * 0.4, c, this.leaf(1));
        }
        for (let s = 0; s < seg; s++) { const o = base + s * 2; g.i.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    },
};
