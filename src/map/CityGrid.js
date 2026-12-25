// ============================================================================
// CityGrid — a CIDADE e tudo o que é construído, gerado a partir do plano de ruas (RoadPlan). FONTE ÚNICA: o WorldBuilder
// constrói o 3D a partir daqui e o MapRenderer desenha o mesmo nos mapas.
//
// DISTRITOS (no mesmo grafo; as ruas vêm do atlas viário, map/RoadAtlas.js):
//   CIDADE  — a faixa urbana ao longo do canal, entre a Av. Beira-Mar (leste), a Av. do Contorno (norte e oeste) e a Av. Marítima (sul):
//             centro, comércio, residencial, industrial, porto, parques; a oeste dela, os bairros (Suburbios) e a Lagoa;
//   ILHA    — dentro da Av. Litorânea, a uma faixa de praia da água;
//   FAVELA  — FavelaPlan: a mancha do morro, becos e barracos.
// Fora deles: rodovias e estradas de terra pelo continente e as 3 pontes entre a cidade e a ilha (ver _makePlan).
//
// Quarteirões = FACES do grafo de ruas (_faces). A face entre quatro ruas retas vira um quarteirão retangular; as outras viram
// quarteirões em POLÍGONO (`poly` = laje, `footPoly` = pegada; slab/foot são as caixas deles), com os prédios (sempre alinhados aos
// eixos) empacotados na pegada (_packLots).
//
// Por quarteirão (cell) entre quatro ruas:
//   slab = área do quarteirão (do meio-fio até o meio-fio)
//   foot = pegada construível (slab recuado pela largura da calçada)
//   a "calçada" é o anel entre `slab` e `foot` (onde os pedestres andam).
// Cada quarteirão tem um BIOMA que define chão, prédios e vegetação:
//   downtown | commercial | residential | industrial | port | park | forest | beach | resort | favela
// ============================================================================

const CityGrid = {
    BIOMES: {
        downtown:    { open: false, ground: 'plaza',    label: 'Centro' },
        commercial:  { open: false, ground: 'plaza',    label: 'Comércio' },
        residential: { open: false, ground: 'grass',    label: 'Residencial' },
        industrial:  { open: false, ground: 'concrete', label: 'Industrial' },
        port:        { open: false, ground: 'concrete', label: 'Porto' },
        park:        { open: true,  ground: 'grass',    label: 'Parque' },
        forest:      { open: true,  ground: 'grass',    label: 'Mata' },
        beach:       { open: true,  ground: 'sand',     label: 'Praia' },
        plaza:       { open: true,  ground: 'plaza',    label: 'Praça' },
        resort:      { open: false, ground: 'plaza',    label: 'Resort' },
        lagoa:       { open: false, ground: 'grass',    label: 'Lagoa' },
        favela:      { open: false, ground: 'earth',    label: 'Favela' },
        underpass:   { open: true,  ground: 'concrete', label: 'Viaduto' },      // (the paved floor under an elevated road)
        verge:       { open: true,  ground: 'grass',    label: 'Canteiro' },     // (between an expressway and its ramps or marginals: nobody walks there)
    },

    CENTRO: { x0: -198, z0: -210, x1: 168, z1: 212 },      // o centro da cidade (entre os eixos das ruas em volta)

    // A geração do mundo em PASSOS ({ label, run }), na ordem: continente → ruas → quarteirões → favela → cruzamentos → relevo → orla.
    // Na página do jogo (window.DEFER_WORLD) o main.js roda um por vez durante a tela do estúdio, com um quadro de respiro entre eles
    // (a tela anda e mostra o passo); fora dela, o fim deste arquivo roda todos de uma vez, como antes.
    steps() {
        const S = [];
        if (!WorldMap.land) S.push({ label: 'Desenhando o continente…', run: () => WorldMap.buildLand() });
        S.push(
            { label: 'Traçando as ruas e estradas…', run: () => { this._t0 = performance.now(); this._reset(); this._makePlan(); } },
            { label: 'Erguendo os quarteirões…', run: () => this._buildBlocks(false) },
            { label: 'Subindo o morro da favela…', run: () => { if (this._favela) FavelaPlan.build(this); } },
            { label: 'Empilhando as casas do Mirante…', run: () => { if (this._favela) FavelaSul.build(this); } },
            { label: 'Ligando os cruzamentos…', run: () => this._buildRest(this._t0) },
            { label: 'Esculpindo o relevo…', run: () => WorldMap.buildTerrain() },
            { label: 'Plantando a orla e as matas…', run: () => this.finish() },
        );
        return S;
    },

    build() {
        const t0 = performance.now();
        this._reset();
        this._makePlan();
        this._buildBlocks();
        this._buildRest(t0);
    },
    _reset() {
        this.obstacles = [];   // retângulos sólidos { x0, z0, x1, z1, h } (prédios, contêineres).
        this.vaultables = [];  // grades e muros: sólidos que dá para PULAR (jogador e polícia) — também estão em `obstacles`
        this.hideSpots = [];   // esconderijos (caçambas, caixotes, latões): { x, z, w, d, h, kind }
        this.blocks = [];
        this.urbanBoxes = [];  // retângulos [x0,z0,x1,z1] cobertos por quarteirão+ruas (o terreno por baixo some; a nav só anda no declarado)
        this.urbanPolys = [];  // o mesmo para os quarteirões em polígono: a face inteira (até o eixo das ruas em volta)
        this.roadRects = [];   // um retângulo por trecho de rua (achata o relevo)
        this.cornerCuts = [];  // what the rounded corners of the blocks leave to the street (outlines)
        this.slivers = [];     // traffic islands: kerb outlines too small for a block (between two streets that meet at a sharp angle)
        this.gaps = [];        // faces narrower than the streets around them: all asphalt
        this.navBlocks = [];   // áreas proibidas SÓ para a navegação a pé (interior da safe house: pedestres e policiais não entram; o jogador sim)
    },
    _buildRest(t0) {
        this.perimeterStrips = this._edgeWalks();                        // (antes dos cruzamentos: os postes ficam nas calçadas)
        this._bridgeHeads();
        this._buildIntersections();
        this._planTunnels();
        this._buildObstacleGrid();
        this._buildPois();
        this.buildMs = performance.now() - t0;
        console.log(`[CIDADE] ${RoadPlan.nodes.length} cruzamentos, ${RoadPlan.edges.length} trechos, ${this.blocks.length} quarteirões, ${this.obstacles.length} sólidos em ${this.buildMs.toFixed(0)} ms`);
    },

    // Depois do relevo (WorldMap.buildTerrain): orla e o que é andável a pé.
    finish() {
        this._fillCoast();
        if (typeof Landmarks !== "undefined") Landmarks.build();         // marcos: Cristo, Pedra do Farol, calçadão, pontes estaiadas
        if (typeof Speedway !== "undefined") Speedway.build();           // autódromo (oval) no campo a oeste: corridas de estádio (StreetRacing) — antes do campo
        if (typeof RuralPlan !== "undefined") RuralPlan.build();         // fora da cidade: cabanas, postos, torres, alamedas
        if (typeof Marina !== "undefined") Marina.build();               // marina na orla leste: píeres, vagas e clube náutico
        if (typeof Landmarks !== "undefined") Landmarks.buildPiers();    // píeres com barcos no canal (longe da marina)
        this._tendGround();
        this._purgeVegetation();
        this._roundIslands();
        this._collectWalk();
    },

    // The ground outside the city that somebody tends: made level, and cleared of what grows wild. The hills and the forest knew nothing of what is
    // built on them: a swimming pool lay on a slope of one in two, a filling station climbed 7 u from end to end, trees came out of the roofs.
    _tendGround() {
        if (typeof RuralPlan === 'undefined') return;
        const { lots, towers } = RuralPlan.blk, wide = (r, m) => [r[0] - m, r[1] - m, r[2] + m, r[3] + m];
        const yards = Bairros.reserved.concat(this.blocks.filter((b) => b.open && !b.organic).map((b) => (b.mouths ? [...b.slab, 0] : b.slab)));      // (a forecourt: at the level of its road)
        const alone = lots.map((l) => [l.x0, l.z0, l.x1, l.z1]).concat(towers.map((t) => [t.x, t.z, t.x, t.z])).filter((r) => !yards.some((y) => r[0] >= y[0] && r[2] <= y[2] && r[1] >= y[1] && r[3] <= y[3]));
        WorldMap.level(yards.concat(alone.map((r) => wide(r, 1.5))));
        for (const r of yards.concat(alone.map((q) => wide(q, 3)))) WorldMap.tend(...r);
        const { slab: V, front } = Bairros.VILLAGE;
        WorldMap.tend(V[0], V[3], V[2], V[3] + front);                                                    // (the village opens onto its road)
    },

    // Ilha das rotatórias: um grupo de palmeiras no meio e arbustos em volta (depois da limpeza de vegetação em vias: a ilha não é pista).
    // Baixo perto da borda: quem chega enxerga quem já está no anel.
    _roundIslands() {
        const rng = Pixel.rng(5150);
        const plant = (R, kind, r, t, s) => this.coastProps.push({ type: 'tree', kind, x: R.cx + Math.cos(t) * r, z: R.cz + Math.sin(t) * r, s, seed: Math.floor(rng() * 1000) });
        for (const n of RoadPlan.nodes) {
            const R = n.round;
            if (!R) continue;
            for (let k = 0; k < 3; k++) plant(R, 'palm', R.r * 0.16, k * Math.PI * 2 / 3 + rng() * 0.6, 1.1 + rng() * 0.3);
            const N = Math.round(R.r * 0.9);
            for (let k = 0; k < N; k++) plant(R, k % 3 ? 'bush' : 'flowers', R.r * (0.4 + rng() * 0.32), (k + rng() * 0.5) / N * Math.PI * 2, 0.5 + rng() * 0.25);
        }
    },

    // REGRA: vegetação só FORA das vias (ruas, estradas, rodovias, pontes, viadutos e os cantos de asfalto dos quarteirões).
    // Tira das listas de props qualquer árvore/arbusto/pomar cuja copa encoste na pista. (O terreno e os canteiros usam a mesma
    // regra: TerrainBuilder._plant e WorldBuilder._medians.)
    _purgeVegetation() {
        const CROWN = PropSprites.CROWN, isPlant = (p) => p.type === 'tree' || p.kind === 'orchard';
        let removed = 0;
        const keep = (p, blk) => {
            if (!isPlant(p)) return true;
            const m = (CROWN[p.kind] || 1.5) * (p.s || 1);
            if (RoadPlan.onPavement(p.x, p.z, m)) return false;
            if (typeof Speedway !== 'undefined' && Speedway.covers(p.x, p.z, m)) return false;          // (o autódromo: pista e arquibancada)
            if (typeof Landmarks !== 'undefined' && p.kind !== 'umbrella' && Landmarks.covers(p.x, p.z, m)) return false;      // (os marcos)
            if (blk && !blk.virtual && blk.r > 0.5 && !this._inRoundRect(blk.slab, blk.r, p.x, p.z, m)) return false;      // canto arredondado: o que sobra é asfalto
            return true;
        };
        for (const blk of this.blocks.concat(this.extraBlocks || [])) {
            const n = blk.props.length;
            blk.props = blk.props.filter((p) => keep(p, blk));
            removed += n - blk.props.length;
        }
        const n = this.coastProps.length;
        this.coastProps = this.coastProps.filter((p) => keep(p, null));
        removed += n - this.coastProps.length;
        console.log(`[VEGETAÇÃO] ${removed} plantas removidas de cima de vias`);
    },

    // (x, z) dentro do retângulo `s` de cantos arredondados (raio r), recuado de m?
    _inRoundRect(s, r, x, z, m) {
        if (x < s[0] + m || x > s[2] - m || z < s[1] + m || z > s[3] - m) return false;
        if (r - m <= 0.01) return true;
        const cx = x < s[0] + r ? s[0] + r : (x > s[2] - r ? s[2] - r : x), cz = z < s[1] + r ? s[1] + r : (z > s[3] - r ? s[3] - r : z);
        return hypot(x - cx, z - cz) <= r - m;
    },

    // ================================================================= plano de ruas
    // As ruas, avenidas, rodovias, pontes e elevados são os do atlas (RoadAtlas); por cima dele, as estradas de terra e as trilhas do
    // interior (RuralRoads).
    _makePlan() {
        const P = RoadPlan, D = this.districts = { city: { id: 'city', sw: 4 }, island: { id: 'island', sw: 4 } };
        P.paths = [];
        // CIDADE: o que a Av. do Contorno, a Av. Marítima e a Beira-Mar cercam (cityPath: da Beira-Mar no norte, pelo oeste, até ela no sul).
        this.cityPath = RoadAtlas.line('ct_n', 'ct_sb', 'ct_s', 'am');
        const north = this.cityPath[0], south = this.cityPath[this.cityPath.length - 1];
        this.cityO = this._outlineObj(this.cityPath, this.cityPath.concat([[this.SHORE_X, south[1]], [this.SHORE_X, north[1]]]));
        // ILHA: dentro da Av. Litorânea.
        this.islandPath = RoadAtlas.line('lt_a', 'lt_b', 'lt_c');
        this.islandO = this._outlineObj(this.islandPath, this.islandPath.slice(0, -1));
        ZonaSul.isleSpine(this.islandO);
        this._favela = true;
        RuralRoads.plan(P);
        Suburbios.plan();
        P.build();
        D.viaducts = this._decks(P.viaducts);
        RioTraffic.check();                                                   // (ninguém fica preso num beco de mão única)
    },
    SHORE_X: 240,                       // a leste da Beira-Mar: o canal
    // The stretches of an elevated road in a row are one deck: [{ x, z0, z1, w }].
    _decks(edges) {
        const out = [];
        for (const e of edges.slice().sort((a, b) => a.a.x - b.a.x || a.a.z - b.a.z)) {
            const last = out[out.length - 1];
            if (last && last.x === e.a.x && last.z1 === e.a.z) last.z1 = e.b.z; else out.push({ x: e.a.x, z0: e.a.z, z1: e.b.z, w: e.w });
        }
        return out;
    },

    // ============================================================ contorno da cidade
    // Contorno: a avenida (path, polilinha) e o laço que diz o que é dentro (loop), com a caixa dele.
    _outlineObj(path, loop) { return { path, loop, box: PolyKit.box(loop) }; },
    _oIn(O, x, z) { const b = O.box; return x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && RoadPlan.inPoly(O.loop, x, z); },
    // Onde uma via que chega do oeste na altura z encontra a Av. do Contorno: [x, z, nx, nz] (n = normal para fora da cidade). A 1ª
    // interseção da reta z para leste, se ela chega de frente na avenida; senão (borda norte/sul, rasante), o ponto da avenida mais
    // perto de (-294, z) — a via chega na perpendicular. Para as estradas do interior e as ruas da favela. (Arrays, não { x, z }: roda
    // no meio do traçado das estradas, e um objeto { x, z, ... } novo ali muda a forma interna que WorldMap._rawHeight usa e o desotimiza.)
    cityEdgeAt(z) {
        const P = this.cityPath;
        if (!P) return [-294, z, -1, 0];
        const nrm = (i) => { const a = P[i], b = P[i + 1], l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
        let bx = Infinity, bi = -1;
        for (let i = 0; i + 1 < P.length; i++) {
            const a = P[i], b = P[i + 1];
            if ((a[1] < z) === (b[1] < z)) continue;
            const x = a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]);
            if (x > -300 && x < bx) { bx = x; bi = i; }
        }
        if (bi >= 0) { const n = nrm(bi); if (-n[0] > 0.7) return [bx, z, n[0], n[1]]; }
        let best = null, bd = Infinity;
        for (let i = 0; i + 1 < P.length; i++) {
            const a = P[i], b = P[i + 1], sx = b[0] - a[0], sz = b[1] - a[1], L2 = sx * sx + sz * sz || 1, t = Math.max(0, Math.min(1, ((-294 - a[0]) * sx + (z - a[1]) * sz) / L2));
            const x = a[0] + sx * t, zz = a[1] + sz * t, d = hypot(x + 294, zz - z);
            if (d < bd) { bd = d; const n = nrm(i); best = [x, zz, n[0], n[1]]; }
        }
        return best;
    },
    // Pontos de chegada de uma via na Av. do Contorno: [o ponto na avenida, 22 u para fora na perpendicular].
    cityLink(z) { const c = this.cityEdgeAt(z); return [[c[0], c[1]], [c[0] + c[2] * 22, c[1] + c[3] * 22]]; },
    // (x, z) dentro da mancha urbana?
    inCity(x, z) { return !this.cityO || this._oIn(this.cityO, x, z); },

    // ================================================================== túneis
    // Onde uma rodovia atravessa uma serra alta (relevo CRU > 24 u por 70+ u), o trecho vira TÚNEL: o relevo não é achatado
    // ali, os paredões saem do corredor e o WorldBuilder cobre a pista com um maciço de pedra com portais (os carros somem lá dentro).
    // Only in the flat world (`?relevo=0`): in the real one the road goes over the hill, or through it in a cut (Landform), under the open sky.
    _planTunnels() {
        const T = RoadPlan.tunnels = [], Q = {};
        if (Config.relief.on) return;
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'hwy' || T.length >= 8) continue;
            const pt = (s) => { RoadPlan.at(e, s, Q); return [Q.x, Q.z]; };
            let s = 0;
            while (s < e.len) {
                const [x, z] = pt(s);
                if (WorldMap._rawHeight(x, z) <= 26) { s += 8; continue; }
                let e1 = s; while (e1 < e.len && WorldMap._rawHeight(...pt(e1)) > 22) e1 += 8;
                const a = Math.max(s + 14, (e.cutA || 0) + 35), b = Math.min(e1 - 14, a + 170, e.len - (e.cutB || 0) - 35);      // (boca longe dos cruzamentos: quem vira não raspa no paredão)
                if (b - a >= 70 && !T.some((q) => q.edge === e && Math.abs(q.a - a) < 60)) {
                    const pts = [];                                                      // eixo do túnel (via livre: segue a curva)
                    for (let q = a; q < b; q += 4) pts.push(pt(q));
                    pts.push(pt(b));
                    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
                    T.push({ edge: e, v: e.v, free: !!e.free, a, b, pts, x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs), w: e.w });
                }
                s = e1 + 40;
            }
        }
        // Retângulos de via (relevo): o trecho do túnel não achata a serra.
        for (const t of T) {
            if (t.free) { for (const r of this.roadRects) if (r.edge === t.edge && r.s1 > t.a && r.s0 < t.b) { r.flat = false; r.tunnel = true; } continue; }
            const r = this.roadRects.find((q) => q.edge === t.edge);
            if (!r) continue;
            const hw = t.w / 2, split = (x0, z0, x1, z1, flat) => this.roadRects.push({ x0, z0, x1, z1, cls: 'hwy', flat, edge: t.edge, tunnel: !flat });
            this.roadRects.splice(this.roadRects.indexOf(r), 1);
            if (t.v) { split(r.x0, r.z0, r.x1, t.z0, true); split(r.x0, t.z0, r.x1, t.z1, false); split(r.x0, t.z1, r.x1, r.z1, true); }
            else { split(r.x0, r.z0, t.x0, r.z1, true); split(t.x0, r.z0, t.x1, r.z1, false); split(t.x1, r.z0, r.x1, r.z1, true); }
        }
    },

    // ================================================================= quarteirões
    // Pseudo-aleatório determinístico (0..1) — layout estável entre reloads.
    _rand(i, j) {
        const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
        return n - Math.floor(n);
    },

    // O CENTRO: torres no miolo, comércio denso em volta, algumas praças.
    _biomeCentro(x, z, r) {
        const C = this.CENTRO, u = (x - C.x0) / (C.x1 - C.x0) * 2 - 1, v = (z - C.z0) / (C.z1 - C.z0) * 2 - 1;
        if (r < 0.1) return r < 0.06 ? 'plaza' : 'park';
        return hypot(u, v * 0.8) < 0.95 || r > 0.7 ? 'downtown' : 'commercial';
    },
    _inCentro(x, z) { const C = this.CENTRO; return x > C.x0 && x < C.x1 && z > C.z0 && z < C.z1; },

    // Bioma de um quarteirão da cidade fora do Centro, pela posição (x, z) e um sorteio r.
    _biomeCity(x, z, r) {
        const d = hypot((x - 0) / 230, (z - 40) / 360);                // distância ao coração do centro
        if (d < 0.9) return r < 0.08 ? 'park' : 'downtown';
        if (d < 1.9) return r < 0.07 ? 'park' : (r < 0.62 ? 'commercial' : 'residential');
        if (z < -560 && x > -140) return r < 0.1 ? 'forest' : (r < 0.55 ? 'industrial' : 'port');          // zona industrial/portuária ao sul
        if (r < 0.07) return r < 0.03 ? 'plaza' : 'park';
        return r < 0.45 ? 'commercial' : 'residential';
    },

    // Bioma (e semente) do quarteirão da cidade na caixa [x0,z0,x1,z1] (entre os eixos das ruas em volta).
    _pickCity(x0, z0, x1, z1) {
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, si = Math.round(x0) + 3000, sj = Math.round(z0) + 3000, r = this._rand(si, sj);
        const shore = x1 > 167.9 && cz > -370;                                                  // (de frente para o mar: a Beira-Mar)
        const pick = (biome) => ({ biome, si, sj });
        if (this._inCentro(cx, cz)) return pick(shore ? (r < 0.12 ? 'beach' : r < 0.24 ? 'plaza' : 'resort') : this._biomeCentro(cx, cz, r));
        // BOTAFOGO / COPACABANA / IPANEMA (a orla em diagonal): prédios altos e hotéis de frente para o mar, comércio e residencial atrás
        if (ZonaSul.inSouth(cx, cz)) {
            const dv = ZonaSul.coastDist(cx, cz), big = (x1 - x0) * (z1 - z0) > 3000;
            return pick(r < (big ? 0.1 : 0.05) ? (r < 0.03 ? 'plaza' : 'park') : dv < 60 ? (r < 0.35 ? 'resort' : 'downtown') : dv < 170 ? (r < 0.6 ? 'commercial' : 'downtown') : (r < 0.7 ? 'residential' : 'commercial'));
        }
        return pick(shore ? (r < 0.35 ? 'beach' : r < 0.55 ? 'port' : 'resort') : this._biomeCity(cx, cz, r));
    },
    // ILHA DO ALMIRANTE: bairro residencial, comércio ao longo da avenida central, pracinhas.
    _pickIsland(x0, z0, x1, z1) {
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, si = Math.round(cx) + 400, sj = Math.round(cz) + 400, r = this._rand(si, sj);
        const dv = ZonaSul.isleDepth(cx, cz), big = (x1 - x0) * (z1 - z0) > 3400;
        return { biome: r < (big ? 0.1 : 0.06) ? 'park' : dv < 40 ? (r < 0.6 ? 'commercial' : 'residential') : (r < 0.8 ? 'residential' : 'commercial'), si, sj };
    },

    // Quarteirão entre quatro ruas retas: `rect` = os eixos delas [x0, z0, x1, z1].
    _makeBlock(d, rect, pick) {
        const P = RoadPlan, [x0, z0, x1, z1] = rect;
        const wl = P.roadSpan('v', x0, z0, z1), wr = P.roadSpan('v', x1, z0, z1), wb = P.roadSpan('h', z0, x0, x1), wt = P.roadSpan('h', z1, x0, x1);
        const def = this.BIOMES[pick.biome], sw = d.sw;
        const s = [x0 + wl / 2, z0 + wb / 2, x1 - wr / 2, z1 - wt / 2];
        const block = {
            id: d.id + ':' + Math.round((x0 + x1) / 2) + ',' + Math.round((z0 + z1) / 2), district: d.id, i: pick.si, j: pick.sj, biome: pick.biome, sub: pick.sub, open: def.open, ground: def.ground,
            slab: s, foot: [s[0] + sw, s[1] + sw, s[2] - sw, s[3] - sw], ins: [wl, wb, wr, wt], sw,
            lots: [], props: [],
        };
        block.r = Math.max(0, Math.min(Config.city.cornerRadius, (s[2] - s[0]) / 4, (s[3] - s[1]) / 4));          // raio dos cantos (meio-fio arredondado)
        this.urbanBoxes.push([x0 - wl / 2, z0 - wb / 2, x1 + wr / 2, z1 + wt / 2, true]);      // [4] = achata o relevo?
        return block;
    },

    _buildBlocks(favela = true) {
        const cells = [];
        const rngFor = (i, j) => Pixel.rng(Math.floor(this._rand(i + 3, j + 11) * 1e9));
        this._faceBlocks(this._faces(), cells);

        this._pickLandmarks(cells);
        this._pickStations(cells);
        for (const block of cells) {
            const rng = rngFor(block.i, block.j);
            if (block.station) { this._station(block, rng); this._fillProps(block, rng); block.props = []; this.blocks.push(block); continue; }       // posto: sem lotes comuns, árvores nem quintal
            if (block.poly) {                                                        // quarteirão em polígono: lotes empacotados na pegada
                if (!block.open) this._packLots(block, rng);
                if (!block.open) this._addShops(block, Pixel.rng(Math.floor(this._rand(block.i + 55, block.j + 77) * 1e9)));
                this._fillProps(block, rng);
                if (!block.open) this._muros(block, Pixel.rng(Math.floor(this._rand(block.i + 13, block.j + 71) * 1e9)));
                this.blocks.push(block);
                continue;
            }
            if (block.id === SafeHouse.blockId) {                                  // a safe house do protagonista: uma casa só, com interior (ver SafeHouse.js)
                SafeHouse.plan(block, this);
                this._fillProps(block, rng);
                block.props = block.props.filter((p) => !SafeHouse.crowds(p));          // sem árvore/lixo/poste em cima do corte da casa
                this._fillYard(block, Pixel.rng(Math.floor(this._rand(block.i + 91, block.j + 37) * 1e9)));
                this.blocks.push(block);
                continue;
            }
            if (!block.open) { this._fillLots(block, rng); this._addShops(block, Pixel.rng(Math.floor(this._rand(block.i + 55, block.j + 77) * 1e9))); }
            this._fillProps(block, rng);
            if (!block.open) this._muros(block, Pixel.rng(Math.floor(this._rand(block.i + 13, block.j + 71) * 1e9)));
            if (!block.open) this._fillYard(block, Pixel.rng(Math.floor(this._rand(block.i + 91, block.j + 37) * 1e9)));
            this.blocks.push(block);
        }
        if (favela && this._favela) for (const f of Favelas.list) f.build(this);                         // FAVELA: becos, barracos e a safe house (quarteirões 'organic'; nos passos, à parte)
    },

    // ============================================================ postos de gasolina
    // Alguns quarteirões comerciais/residenciais/industriais grandes viram POSTO (espaçados ≥ 300 u): conveniência ao fundo (norte),
    // cobertura com 4 bombas na frente (stationPlan). `CityGrid.stations` = { x, z, pumps: [{ x, z, row }], zone: [x0, z0, x1, z1], name, … }
    // (o RuralPlan acrescenta os das rodovias). Quem enche o tanque é o frentista (world/GasStation.js).
    _pickStations(cells) {
        this.stations = [];
        // (quarteirão em polígono: o maior retângulo que cabe na pegada, se for grande o bastante)
        const room = (b) => { if (!b.poly) return b.foot[2] - b.foot[0] >= 20 && b.foot[3] - b.foot[1] >= 26; const r = b.footPoly && this._footRect(b); if (!r || r[2] - r[0] < 22 || r[3] - r[1] < 28) return false; b._stationRect = r; return true; };
        const ok = cells.filter((b) => !b.open && !b.landmark && !this.landmarkCells[b.id] && (b.district === 'city' || b.district === 'island')
            && ['commercial', 'residential', 'industrial', 'resort'].includes(b.biome) && room(b));
        ok.sort((a, b) => this._rand(a.i + 21, a.j + 5) - this._rand(b.i + 21, b.j + 5));
        const picked = [];
        for (const b of ok) {
            const x = (b.slab[0] + b.slab[2]) / 2, z = (b.slab[1] + b.slab[3]) / 2;
            if (picked.length >= 24 || picked.some((p) => hypot(p.x - x, p.z - z) < 230)) continue;
            if (![-1, 1].some((front) => this.stationStreet(b._stationRect || b.foot, front))) continue;                 // (no street the cars can come in from)
            picked.push({ x, z }); b.station = true;
        }
    },

    // Maior retângulo (alinhado aos eixos, grade de 1 u) dentro da pegada de um quarteirão em polígono: [x0, z0, x1, z1] ou null.
    _footRect(b) {
        const F = b.footPoly, [fx0, fz0, fx1, fz1] = b.foot, W = Math.floor(fx1 - fx0), H = Math.floor(fz1 - fz0);
        if (W < 4 || H < 4) return null;
        const r = this._maxRect(this._rasterPoly(F, fx0, fz0, W, H), W, H);
        return r ? [fx0 + r.i, fz0 + r.j, fx0 + r.i + r.w, fz0 + r.j + r.h] : null;
    },

    _station(block, rng) {
        const colors = [[0.85, 0.2, 0.18], [0.18, 0.5, 0.82], [0.9, 0.7, 0.12], [0.2, 0.62, 0.38]], color = colors[Math.floor(rng() * colors.length)];
        const rect = block._stationRect || block.foot, cx = (rect[0] + rect[2]) / 2, cz = rect[1] + 10.5;
        const name = 'Posto ' + ['Rápido', 'Sol', 'Central', 'Estrela', 'Brasa', 'Litoral', 'Ponte', 'Norte', 'Veloz', 'Tigre', 'Alvorada', 'Pioneiro'][Math.abs(Math.round(cx / 7 + cz)) % 12];
        const p = this.stationPlan(block, rect, !this.stationStreet(rect, -1) && this.stationStreet(rect, 1) ? 1 : -1, color, name);
        this.obstacles.push(...p.solids);
        this._carveDoors(p.lot);
        block.stationName = name;
    },

    // PLANTA DO POSTO (cidade e rodovia — RuralPlan._gas) num retângulo livre [x0, z0, x1, z1]; front = −1 (a rua fica do lado z0) ou +1 (z1).
    // Da rua para o fundo (d): duas FILEIRAS de bombas (2 + 2, cada uma na sua ilha), com pista dos dois lados de cada uma — os carros param
    // ao longo de X, a LANE u da bomba —, a cobertura sobre elas e a loja (conveniência e lanchonete) no fundo, com VAGAS dos lados.
    // Quem dá vida a isto é o world/GasStation.js. Devolve { station, lot, solids (obstáculos a pôr no mapa) }.
    // board: [x from the middle, d] of the price board, where the front corner is not its place.
    PUMP_LANE: 2.15,
    // A faixa da rua que passa na frente do retângulo (front: −1 = lado z0, +1 = z1) no sentido da mão direita: os carros entram por ela.
    stationStreet(rect, front) {
        const cx = (rect[0] + rect[2]) / 2, z = (d) => (front < 0 ? rect[1] - d : rect[3] + d);
        for (let d = 3; d <= 24; d += 3) if ([-10, 0, 10].every((k) => { const l = RoadNet.snapToLane(cx + k, z(d), front, 0); return l && l.d.dx * front > 0.9 && (l.point.z - z(0)) * front > 0; })) return true;
        return false;
    },
    stationPlan(block, rect, front, color, name, board = null) {
        const [x0, z0, x1, z1] = rect, W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, big = D >= 28, Z = (d) => (front < 0 ? z0 + d : z1 - d);
        const r1 = big ? 6 : 4.8, r2 = big ? 13 : 11.2, dep = big ? 8 : 7, back = big ? 2 : 0.5, hw = Math.min(9, W / 2 - 1), solids = [];
        const box = (x, d, hx, hz, h, extra) => solids.push(Object.assign({ x0: x - hx, z0: Z(d) - hz, x1: x + hx, z1: Z(d) + hz, h }, extra));
        // a loja: a vitrine virada para as bombas
        const sd = D - back - dep, za = Math.min(Z(sd), Z(sd + dep)), zb = Math.max(Z(sd), Z(sd + dep)), side = front < 0 ? 'S' : 'N';
        this._addLot(block, cx - hw, za, cx + hw, zb, 1, 'concrete1', 'conc1');
        const lot = block.lots[block.lots.length - 1];
        lot.shops = hw >= 9 ? [{ side, a: lot.x0 + 2, kind: 1 }, { side, a: lot.x0 + 9, kind: 0 }] : [{ side, a: cx - 3, kind: 1 }];
        const store = { x: lot.shops[0].a + 3, z: Z(sd - 1.3), front: Z(sd), x0: lot.x0, x1: lot.x1 };
        // bombas, ilhas (com balizador nas pontas) e os pilares da cobertura, na linha das ilhas (fora das pistas)
        const pumps = [], islands = [], bol = [], piers = [];
        for (const d of [r1, r2]) {
            for (const dx of [-4, 4]) {
                const x = cx + dx;
                pumps.push({ x, z: Z(d), row: d === r1 ? 0 : 1 }); islands.push({ x, z: Z(d), hx: 0.95, hz: 0.52 });
                box(x, d, 0.6, 0.36, 2.3, { mat: 'metal', pump: pumps[pumps.length - 1] });      // (pump: a bala avisa o GasStation)
                for (const s of [-1.15, 1.15]) { bol.push({ x: x + s, z: Z(d) }); box(x + s, d, 0.09, 0.09, 0.9, { mat: 'metal' }); }
            }
            for (const dx of [-7.6, 7.6]) { piers.push({ x: cx + dx, z: Z(d) }); box(cx + dx, d, 0.24, 0.24, 4.8); }
        }
        const cz0 = Math.min(Z(r1 - 3.6), Z(r2 + 3.3)), cz1 = Math.max(Z(r1 - 3.6), Z(r2 + 3.3));
        (block.canopies || (block.canopies = [])).push({ x0: cx - 9, z0: cz0, x1: cx + 9, z1: cz1, h: 4.8, color, piers, islands, bol });
        // vagas dos lados da loja, de frente para o muro do fundo (2,7 u cada; as que couberem no terreno)
        const bays = [];
        for (const s of [-1, 1]) for (let x = hw + 2.2; x + 1.35 <= W / 2 && bays.length < 6; x += 2.7) bays.push({ x: cx + s * x, z: Z(sd + 2.4), h: front < 0 ? 0 : Math.PI });
        // o totem de preços na frente, no canto. It stands across the street, as the real ones do: who drives along reads it from afar
        // (terreno estreito: no meio, as entradas ficam nos cantos, e de frente para a rua)
        const narrow = !board && W < 32, [bx, bd] = board || (narrow ? [0, 0.45] : [1.4 - W / 2, 1.4]), sign = { kind: 'sign', x: cx + bx, z: Z(bd), color, station: true, across: !narrow };
        (block.towers || (block.towers = [])).push(sign);
        box(sign.x, bd, narrow ? 1.1 : 0.25, narrow ? 0.25 : 1.1, 7);
        const st = {
            x: cx, z: (Z(r1) + Z(r2)) / 2, pumps, name, color, front, rect, store, bays, sign, sd,
            zone: [cx - Math.min(W / 2, 13), Math.min(Z(0.5), Z(sd)), cx + Math.min(W / 2, 13), Math.max(Z(0.5), Z(sd))],
            apron: [x0, Math.min(Z(0), Z(sd + 5.2)), x1, Math.max(Z(0), Z(sd + 5.2))],
        };
        (block.stationPlans || (block.stationPlans = [])).push(st);
        this.stations.push(st);
        return { station: st, lot, solids };
    },

    // ============================================================ lojas
    // Toldo das lojas: sai 1,5 u da parede, de y0 a y1. Alto o bastante para um adulto passar por baixo (MapGeo.coverAt esconde quem
    // está debaixo dele inteiro, sem a cabeça furar o toldo).
    AWNING: { depth: 1.5, y0: 2.82, y1: 3.0 },      // (above the sign of the shop, under the balconies of the first floor)
    // Retângulo [x0, z0, x1, z1] coberto pelo toldo da loja `s` do lote `l`.
    awningRect(l, s) {
        const D = this.AWNING.depth, a = s.a, b = s.a + 6;
        if (s.side === 'S') return [a, l.z0 - D, b, l.z0];
        if (s.side === 'N') return [a, l.z1, b, l.z1 + D];
        if (s.side === 'W') return [l.x0 - D, a, l.x0, b];
        return [l.x1, a, l.x1 + D, b];
    },

    // Lados do lote num quarteirão em polígono, com a "distância até a calçada" de cada um (o lado inteiro tem de estar a ≤ 2,5 u dela:
    // pontas e meio da parede, 2,5 u para fora, já fora da pegada).
    _polySides(block, l) {
        const F = block.footPoly, out = (x, z) => !RoadPlan.inPoly(F, x, z) && !this._onBare(block, x, z, block.sw);
        const g = (pts) => (pts.every((p) => out(p[0], p[1])) ? 0 : 99);
        const xm = (l.x0 + l.x1) / 2, zm = (l.z0 + l.z1) / 2, o = 2.5;
        return [['S', g([[l.x0 + 1, l.z0 - o], [xm, l.z0 - o], [l.x1 - 1, l.z0 - o]]), l.x0, l.x1], ['N', g([[l.x0 + 1, l.z1 + o], [xm, l.z1 + o], [l.x1 - 1, l.z1 + o]]), l.x0, l.x1],
            ['W', g([[l.x0 - o, l.z0 + 1], [l.x0 - o, zm], [l.x0 - o, l.z1 - 1]]), l.z0, l.z1], ['E', g([[l.x1 + o, l.z0 + 1], [l.x1 + o, zm], [l.x1 + o, l.z1 - 1]]), l.z0, l.z1]];
    },
    // Porta de um lote na calçada: { x, z, side, face } (face = para onde olha quem sai) ou null se o lote não encosta na calçada.
    lotDoor(b, l) {
        const f = b.foot, s = b.slab, cx = (l.x0 + l.x1) / 2, cz = (l.z0 + l.z1) / 2, F = { W: -Math.PI / 2, E: Math.PI / 2, S: Math.PI, N: 0 };
        if (b.footPoly) {
            const sd = this._polySides(b, l).filter((q) => q[1] === 0);
            if (!sd.length) return null;
            const side = sd.sort((p, q) => (q[3] - q[2]) - (p[3] - p[2]))[0][0], n = { W: [-1, 0], E: [1, 0], S: [0, -1], N: [0, 1] }[side];
            const wx = side === 'W' ? l.x0 : side === 'E' ? l.x1 : cx, wz = side === 'S' ? l.z0 : side === 'N' ? l.z1 : cz;
            let t = 1; while (t < 8 && RoadPlan.inPoly(b.footPoly, wx + n[0] * t, wz + n[1] * t)) t += 0.5;
            const x = wx + n[0] * (t + b.sw / 2), z = wz + n[1] * (t + b.sw / 2);
            return RoadPlan.inPoly(b.poly, x, z) ? { x, z, side, face: F[side] } : { x: wx + n[0] * (t + 0.6), z: wz + n[1] * (t + 0.6), side, face: F[side] };
        }
        if (Math.min(l.x0 - f[0], f[2] - l.x1, l.z0 - f[1], f[3] - l.z1) > 2.5) return null;     // só lotes na beira da quadra (porta na calçada)
        const side = [[cx - f[0], 'W'], [f[2] - cx, 'E'], [cz - f[1], 'S'], [f[3] - cz, 'N']].sort((a, c) => a[0] - c[0])[0][1];
        const d = side === 'W' ? { x: (s[0] + f[0]) / 2, z: cz } : side === 'E' ? { x: (s[2] + f[2]) / 2, z: cz } : side === 'S' ? { x: cx, z: (s[1] + f[1]) / 2 } : { x: cx, z: (s[3] + f[3]) / 2 };
        return Object.assign(d, { side, face: F[side] });
    },

    _gymKind() { return this._gk != null ? this._gk : (this._gk = TileFactory.SHOPS.findIndex((s) => s.id === 'academia')); },

    // Térreo comercial: nas paredes do prédio voltadas para a calçada, vitrines de 6 u (letreiro, vitrine, porta) com toldo.
    // `lot.shops` = [{ side:'S'|'N'|'W'|'E', a: início ao longo da parede, kind: índice em TileFactory.SHOPS }]. As lojas de
    // alguns tipos viram pontos de interesse no mapa (lanchonete, conveniência, Pay n Pay).
    _addShops(block, rng) {
        const P = { commercial: 1.0, downtown: 0.55, resort: 0.5, residential: 0.1, industrial: 0.35, port: 0.0, favela: 0.45 }[block.biome] || 0;
        if (!P) return;
        const SH = TileFactory.SHOPS, [fx0, fz0, fx1, fz1] = block.foot;
        const kinds = {
            commercial: [0, 1, 2, 3, 4, 5, 6, 7, 1, 0, 6, 9, 10, 11, 10, 12], downtown: [4, 2, 3, 7, 0, 1, 5, 12, 13, 12, 9, 13], resort: [0, 5, 6, 3, 7, 0, 12, 13, 11, 13], residential: [1, 6, 0, 2, 10, 11], industrial: [8, 8, 1, 9], favela: [5, 0, 1, 6, 14, 14, 5, 2, 2],
        }[block.biome];
        for (const lot of block.lots) {
            if (lot.landmark) continue;
            const sides = block.footPoly ? this._polySides(block, lot) : [['S', lot.z0 - fz0, lot.x0, lot.x1], ['N', fz1 - lot.z1, lot.x0, lot.x1], ['W', lot.x0 - fx0, lot.z0, lot.z1], ['E', fx1 - lot.x1, lot.z0, lot.z1]];
            lot.shops = [];
            for (const [side, gap, a0, a1] of sides) {
                if (gap > 2.5 || rng() > P) continue;                                    // só as paredes encostadas na calçada
                const n = Math.min(3, Math.floor((a1 - a0 - 0.6) / 6.2));
                const start = a0 + ((a1 - a0) - n * 6) / 2;
                for (let k = 0; k < n; k++) {
                    if (rng() > 0.85) continue;
                    let kind = kinds[Math.floor(rng() * kinds.length)];
                    const a = start + k * 6;
                    // ACADEMIAS: ~1% das lojas (umas 20 na cidade) (sorteio pela posição — não mexe no rng: o resto da cidade fica igual)
                    if (block.biome !== 'industrial' && Pixel.hash(Math.round(a * 10), Math.round(lot.z0 * 10) + (side.charCodeAt(0) << 8), 77) < 0.012) kind = this._gymKind();
                    lot.shops.push({ side, a, kind });
                    if ((kind === 0 || kind === 5 || kind === 6 || kind === 10) && block.biome !== 'favela' && rng() < 0.6) {                     // mesas com guarda-sol na calçada (lanchonete, bar, padaria)
                        const m = a + 3, o = 2.7;
                        block.props.push({ type: 'prop', kind: 'umbrella', x: side === 'W' ? lot.x0 - o : (side === 'E' ? lot.x1 + o : m), z: side === 'S' ? lot.z0 - o : (side === 'N' ? lot.z1 + o : m), s: 0.8, seed: Math.floor(rng() * 1000) });
                    }
                }
            }
            if (lot.shops.length) this._carveDoors(lot);
        }
    },

    // ============================================================ prédios especiais
    // Hospital (onde você acorda depois de morrer) e delegacia (depois de ser preso): cada um ocupa um quarteirão urbano perto
    // do centro, com a fachada para o SUL e a calçada da frente como ponto de nascimento.
    _pickLandmarks(cells) {
        const cand = cells.filter((b) => b.district === 'city' && !b.open && !b.poly && b.foot[2] - b.foot[0] >= 22 && b.foot[3] - b.foot[1] >= 24 && this._inCentro((b.slab[0] + b.slab[2]) / 2, (b.slab[1] + b.slab[3]) / 2));
        const near = (tx, tz, skip) => cand.filter((k) => k !== skip)
            .sort((a, b) => hypot((a.slab[0] + a.slab[2]) / 2 - tx, (a.slab[1] + a.slab[3]) / 2 - tz) - hypot((b.slab[0] + b.slab[2]) / 2 - tx, (b.slab[1] + b.slab[3]) / 2 - tz))[0];
        const h = near(-21, -21), s = near(21, 21, h);
        this.landmarkCells = {};
        this.landmarkCells[h.id] = 'hospital';
        this.landmarkCells[s.id] = 'station';
    },

    // Prédio especial `kind` ocupando o fundo do quarteirão (a frente, ao sul, fica um pátio de 6u).
    _landmark(block, kind) {
        const [fx0, fz0, fx1, fz1] = block.foot, [sx0, sz0, sx1] = block.slab;
        const hosp = kind === 'hospital';
        this._addLot(block, fx0 + 1, fz0 + 6, fx1 - 1, fz1 - 1, hosp ? 6 : 4, hosp ? 'hospital' : 'station', hosp ? 'hosp' : 'police');
        block.lots[block.lots.length - 1].landmark = kind;
        block.landmark = { kind, spawn: { x: (sx0 + sx1) / 2, z: sz0 + 2.2 }, face: 0 };    // calçada da frente, olhando p/ o prédio (norte)
    },

    // Ponto de nascimento (calçada em frente) do prédio especial `kind`.
    landmarkSpawn(kind) {
        const b = this.blocks.find((k) => k.landmark && k.landmark.kind === kind);
        const s = b.landmark.spawn;
        return new BABYLON.Vector3(s.x, 0, s.z);
    },

    // ================================================================= cruzamentos
    // Cada cruzamento é um NÓ do RoadPlan. O que há em cada braço (semáforo, PARE, dê a preferência, faixa de pedestres) vem do atlas
    // viário (Junctions). Fonte única: o mundo 3D, a navegação, os semáforos e os pedestres leem isto.
    //   inter.signal      tem semáforo
    //   inter.crosswalks  onde se atravessa. `cw.bare`: esquina sem faixa pintada — o pedestre passa quando não vem carro (CTB, art. 69)
    //   inter.poles       os postes do semáforo (Junctions.poles)
    //
    // Faixa de um braço N/S: pedestre anda em X atravessando a rua N-S ('ns').
    // Faixa de um braço L/O: pedestre anda em Z atravessando a rua L-O ('ew').
    _buildIntersections() {
        const rng = Pixel.rng(4242);
        this.intersections = RoadPlan.nodes;
        this.crosswalks = [];
        for (const e of RoadPlan.edges) {
            const hw = e.w / 2;
            if (e.free) {                                                        // via livre: retângulos curtos ao longo da polilinha
                for (let s = 0; s < e.len; s += 12) {
                    const p = RoadPlan.at(e, s), q = RoadPlan.at(e, Math.min(e.len, s + 12));
                    this.roadRects.push({ x0: Math.min(p.x, q.x) - hw, x1: Math.max(p.x, q.x) + hw, z0: Math.min(p.z, q.z) - hw, z1: Math.max(p.z, q.z) + hw, cls: e.cls, flat: e.cls !== 'fav', edge: e, s0: s, s1: Math.min(e.len, s + 12) });
                }
                continue;
            }
            const x0 = Math.min(e.a.x, e.b.x), x1 = Math.max(e.a.x, e.b.x), z0 = Math.min(e.a.z, e.b.z), z1 = Math.max(e.a.z, e.b.z);
            this.roadRects.push({ x0: e.v ? x0 - hw : x0, x1: e.v ? x1 + hw : x1, z0: e.v ? z0 : z0 - hw, z1: e.v ? z1 : z1 + hw, cls: e.cls, flat: e.cls !== 'fav', edge: e });
        }
        for (const inter of this.intersections) {
            inter.offset = rng() * 60;
            inter.crosswalks = []; inter.poles = [];
            inter.signal = inter.ctl === 'signal';
            const R = inter.round;                                               // rotatória: o disco achata o relevo
            if (R) this.roadRects.push({ x0: R.cx - R.R - 2, z0: R.cz - R.R - 2, x1: R.cx + R.R + 2, z1: R.cz + R.R + 2, cls: 'ave', flat: true, edge: null });
        }
        Junctions.build(this.intersections);
        this.medians = Junctions.medians();
        for (const inter of this.intersections) {
            for (const a of inter.arms) {
                if (a.cross && !(inter.mid && a.idx)) { a.cw = this._armCrosswalk(inter, a, a.cross[0], a.cross[1]); a.cw.phases = Junctions.stages(inter, a); }
                else if (this._footCorner(inter, a)) this._armCrosswalk(inter, a, a.cut + 1, a.cut + 4).bare = true;
            }
            if (!inter.signal) continue;
            // (na calçada, longe do meio-fio; onde não há calçada, fora da pista)
            for (const p of Junctions.poles(inter, [(x, z) => this._kerbInset(x, z) >= 0.5, (x, z) => !RoadPlan.onAsphalt(x, z, 0.5)])) {
                inter.poles.push(p);
                this.obstacles.push({ x0: p.x - 0.18, z0: p.z - 0.18, x1: p.x + 0.18, z1: p.z + 0.18, h: 5.2 });
            }
        }
        this._indexCrosswalks();
    },
    // Quantos u para dentro do meio-fio está (x, z), na calçada de um quarteirão, da borda, de uma ilha ou da cabeceira de uma ponte (-1: em nenhuma).
    _kerbInset(x, z) {
        const inside = (P) => PolyKit.contains(P, x, z), away = (L) => { let d = Infinity; for (let i = 0; i + 1 < L.length; i++) d = Math.min(d, PolyKit.segDist(L[i], L[i + 1], x, z)); return d; };
        for (const b of this._blocksNear(x, z)) { const K = this.groundOf(b).kerb; if (inside(K)) return PolyKit.edgeDist(K, x, z); }
        for (const st of this.perimeterStrips) if (inside(st.poly)) return away(st.inner);
        for (const C of this.bridgeCorners) if (inside(C.poly)) return away(C.kerb);
        for (const P of this.slivers) if (inside(P)) return PolyKit.edgeDist(P, x, z);
        return -1;
    },
    // Esquina sem faixa pintada por onde se atravessa a perna `a`, no prolongamento da calçada: rua de bairro (pista simples), sem semáforo.
    _footCorner(inter, a) {
        return !inter.signal && !inter.round && inter.arms.length > 2 && (a.e.cls === 'city' || a.e.cls === 'isl') && !a.e.layer && a.e.len > a.cut + 5;
    },

    // Faixa de pedestres atravessando a perna `a` entre c0 e c1 u do nó (perna de grade: retângulo comum; diagonal: girada, axis 'o').
    _armCrosswalk(inter, a, c0, c1) {
        let cw;
        if (a.q >= 0) {
            const p0 = [inter.x + a.dx * c0, inter.z + a.dz * c0], p1 = [inter.x + a.dx * c1, inter.z + a.dz * c1], v = a.q < 2;
            const rect = v ? [inter.x - a.hw, Math.min(p0[1], p1[1]), inter.x + a.hw, Math.max(p0[1], p1[1])] : [Math.min(p0[0], p1[0]), inter.z - a.hw, Math.max(p0[0], p1[0]), inter.z + a.hw];
            cw = { arm: ['N', 'S', 'E', 'W'][a.q], leg: a.q, rect, axis: v ? 'x' : 'z', crosses: v ? 'ns' : 'ew', x0: rect[0], z0: rect[1], x1: rect[2], z1: rect[3] };
        } else {
            const p = Junctions.at(inter, a, (c0 + c1) / 2), hl = a.hw, hd = (c1 - c0) / 2, ex = Math.abs(p.dz) * hl + Math.abs(p.dx) * hd, ez = Math.abs(p.dx) * hl + Math.abs(p.dz) * hd;
            cw = { arm: 'D', leg: -1, axis: 'o', cx: p.x, cz: p.z, ux: -p.dz, uz: p.dx, dx: p.dx, dz: p.dz, hl, hd, x0: p.x - ex, z0: p.z - ez, x1: p.x + ex, z1: p.z + ez };
        }
        Object.assign(cw, { id: this.crosswalks.length, inter, armIdx: a.idx });
        this.crosswalks.push(cw); inter.crosswalks.push(cw);
        return cw;
    },

    // (x, z) dentro da faixa `cw` (com folga m)? (faixa girada: no referencial dela)
    inCw(cw, x, z, m = 0) {
        if (cw.axis !== 'o') return x > cw.x0 - m && x < cw.x1 + m && z > cw.z0 - m && z < cw.z1 + m;
        const rx = x - cw.cx, rz = z - cw.cz;
        return Math.abs(rx * cw.ux + rz * cw.uz) <= cw.hl + m && Math.abs(rx * cw.dx + rz * cw.dz) <= cw.hd + m;
    },

    // As travessias a até 3 u de (x, z), por células de 32 u.
    _indexCrosswalks() {
        const S = 32, G = this._cwCells = new Map();
        for (const cw of this.crosswalks) for (let i = Math.floor((cw.x0 - 3) / S); i <= Math.floor((cw.x1 + 3) / S); i++) for (let j = Math.floor((cw.z0 - 3) / S); j <= Math.floor((cw.z1 + 3) / S); j++) {
            const k = i * 4096 + j, L = G.get(k);
            if (L) L.push(cw); else G.set(k, [cw]);
        }
    },
    crosswalksNear(x, z) { return this._cwCells.get(Math.floor(x / 32) * 4096 + Math.floor(z / 32)) || CityGrid.NO_CROSSWALK; },
    NO_CROSSWALK: [],

    // (x, z) dentro de alguma travessia (com folga `m`)?
    inCrosswalk(x, z, m = 0.4) {
        for (const cw of m > 3 ? this.crosswalks : this.crosswalksNear(x, z)) if (this.inCw(cw, x, z, m)) return true;
        return false;
    },

    // Cruzamento cujo centro está a menos de `maxDist` (distância de xadrez) de (x, z), ou null.
    intersectionNear(x, z, maxDist = 13) {
        return RoadPlan.nodeNear(x, z, maxDist);
    },

    _snap(v) { return Math.max(6, Math.floor(v / 3) * 3); },

    // As portas das lojas são VÃOS no sólido do prédio (2,3 u de largura, 1,3 u de fundo): o jogador entra andando, sem encostar na parede.
    _carveDoors(lot) {
        const i = this.obstacles.findIndex((o) => o.x0 === lot.x0 && o.z0 === lot.z0 && o.x1 === lot.x1 && o.z1 === lot.z1);
        if (i < 0) return;
        const h = this.obstacles[i].h;
        let rects = [[lot.x0, lot.z0, lot.x1, lot.z1]];
        for (const s of lot.shops) {
            if (!Economy.KIND_STYLE[TileFactory.SHOPS[s.kind].id]) continue;                      // (lojas sem interior ficam com parede cheia)
            const m = s.a + 3, w = 1.15, d = 1.3;
            const g = s.side === 'S' ? [m - w, lot.z0, m + w, lot.z0 + d] : s.side === 'N' ? [m - w, lot.z1 - d, m + w, lot.z1] : s.side === 'W' ? [lot.x0, m - w, lot.x0 + d, m + w] : [lot.x1 - d, m - w, lot.x1, m + w];
            const out = [];
            for (const r of rects) {
                if (g[2] <= r[0] || g[0] >= r[2] || g[3] <= r[1] || g[1] >= r[3]) { out.push(r); continue; }
                if (g[0] > r[0]) out.push([r[0], r[1], g[0], r[3]]);
                if (g[2] < r[2]) out.push([g[2], r[1], r[2], r[3]]);
                const x0 = Math.max(r[0], g[0]), x1 = Math.min(r[2], g[2]);
                if (g[1] > r[1]) out.push([x0, r[1], x1, g[1]]);
                if (g[3] < r[3]) out.push([x0, g[3], x1, r[3]]);
            }
            rects = out;
        }
        this.obstacles.splice(i, 1, ...rects.map((r) => ({ x0: r[0], z0: r[1], x1: r[2], z1: r[3], h })));
    },

    _addLot(block, x0, z0, x1, z1, floors, facade, roof) {
        const h = floors * Config.city.floorH, obs = { x0, z0, x1, z1, h };
        block.lots.push({ x0, z0, x1, z1, floors, height: h, facade, roof, obs });
        this.obstacles.push(obs);
    },

    // ================================================================= quarteirões em polígono
    // FACES do grafo de ruas (é planar: o viaduto passa por cima e fica de fora). Cada meia-aresta é percorrida com a face à ESQUERDA:
    // no nó de chegada segue pela perna vizinha no sentido horário. Faces limitadas saem anti-horárias (área > 0); a de fora e as do
    // campo (grandes) ficam de fora. Cada face: { half: [{ e, fwd, n }], pts (eixo das ruas, anti-horário), area, urban, rect }.
    // urban = só ruas de cidade/ilha em volta; rect = os eixos das quatro ruas retas em volta [x0, z0, x1, z1], ou null.
    URBAN_CLS: new Set(['city', 'ave', 'isl', 'exp', 'ramp']),
    // The loops that hold no block (the outside of the city, the countryside, the sea front) go to `openFaces`: the sidewalk of the
    // streets on their border comes from them (_edgeWalks).
    _faces(maxA = 60000) {
        const P = RoadPlan, seen = new Set(), out = [];
        this.openFaces = [];
        const armsOf = (n) => n._farms || (n._farms = n.arms.map((a) => (a.e.layer ? this._abutment(a, n) : a)));
        for (const n0 of P.nodes) for (const a0 of armsOf(n0)) {
            if (seen.has(a0.e.id * 2 + (a0.e.a === n0 ? 0 : 1))) continue;
            const half = [], pts = [];
            let n = n0, a = a0, closed = false;
            for (let guard = 0; guard < 2000; guard++) {
                const e = a.e, fwd = e.a === n, k = e.id * 2 + (fwd ? 0 : 1);
                if (seen.has(k)) { closed = n === n0 && a === a0; break; }
                seen.add(k);
                half.push({ e, fwd, n });
                const E = e.pts;
                if (fwd) for (let i = 0; i + 1 < E.length; i++) pts.push(E[i]); else for (let i = E.length - 1; i > 0; i--) pts.push(E[i]);
                const m = a.to, A = armsOf(m), bi = A.findIndex((q) => q.e === e && q.to === n);
                if (bi < 0) break;
                n = m; a = A[(bi - 1 + A.length) % A.length];
            }
            if (!closed || half.length < 2) continue;
            const area = this._polyArea(pts);
            if (area <= 1 || area > maxA) { this.openFaces.push({ half, pts, area }); continue; }
            const urban = half.every((h) => this.URBAN_CLS.has(h.e.cls)) || (half.every((h) => this.URBAN_CLS.has(h.e.cls) || h.e.cls === 'hwy') && !!Suburbios.zoneAt(...this._areaCentroid(pts)));      // (nos subúrbios a rodovia também é borda de quarteirão)
            let rect = null;
            if (urban && half.every((h) => !h.e.free && !h.n.round)) {                      // quatro ruas retas? (tira os vértices colineares)
                const Q = pts.filter((p, i) => { const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-6; });
                if (Q.length === 4) {
                    const xs = Q.map((p) => p[0]), zs = Q.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
                    if (Math.abs((x1 - x0) * (z1 - z0) - area) < 1) rect = [x0, z0, x1, z1];
                }
            }
            out.push({ half, pts, area, urban, rect });
        }
        return out;
    },

    // The foot of a viaduct, for the blocks around it: a dead-end street as long as the solid part of the ramp and as wide as the deck.
    _abutment(arm, n) {
        const { foot, side } = RoadPlan.deckFoot(arm.e), end = { x: n.x + arm.dx * foot, z: n.z + arm.dz * foot };
        const e = { id: RoadPlan.edges.length + arm.e.id * 2 + (arm.e.a === n ? 0 : 1), a: n, b: end, pts: [[n.x, n.z], [end.x, end.z]], len: foot, w: side * 2,
            cls: 'exp', express: true, free: true, abutment: true, street: arm.e.street, sec: { id: 'abutment', left: [], right: [] } };
        end.arms = [{ e, to: n, dx: -arm.dx, dz: -arm.dz }];
        end._farms = end.arms;
        return { e, to: end, dx: arm.dx, dz: arm.dz };
    },

    // Distrito de um ponto (para as faces): a ilha fica a leste do canal.
    _districtAt(x, z) { return x > 300 ? this.districts.island : this.districts.city; },

    // Um quarteirão por face: entre quatro ruas retas, o retângulo; senão, a laje (meio-fio) é a face recuada pela meia-largura de cada
    // rua, com chanfro nas rotatórias. O bioma vem da posição.
    _faceBlocks(faces, cells) {
        let made = 0, bad = 0;
        for (const f of faces) {
            this.openFaces.push(f);
            if (!f.urban) continue;
            const c = this._areaCentroid(f.pts), d = this._districtAt(c[0], c[1]), bb = PolyKit.box(f.pts), sub = d.id === 'city' && Suburbios.zoneAt(c[0], c[1]);
            if (Suburbios.isLake(c[0], c[1])) continue;                                                            // (o lago dentro do anel: parque natural)
            const gi = Math.round(c[0]) + 3000, gj = Math.round(c[1]) + 3000;
            const pick = () => (sub ? Object.assign({ si: gi, sj: gj }, Suburbios.pick(c[0], c[1], this._rand(gi, gj))) : d.id === 'island' ? this._pickIsland(...bb) : this._pickCity(...bb));
            const strip = this._stripKind(f, c), bare = f.half.filter((h) => !this._hasWalk(h)).map((h) => h.e);
            if (f.rect && !strip && !bare.length) { this.openFaces.pop(); cells.push(this._makeBlock(d, f.rect, pick())); continue; }
            const slabs = this._faceSlabs(f);
            this.openFaces.pop();                                                                                  // (from here on the face has its own ground)
            this.slivers.push(...slabs.filter((Q) => PolyKit.area(Q) < 60));                                       // (too small for a block: a paved traffic island)
            const slab = slabs[0];
            if (!slab || PolyKit.area(slab) < 60) { bad++; if (!slab) this.gaps.push(f.pts); continue; }
            if (Lagoa.reserve(f.pts, slab)) { this.urbanPolys.push(f.pts); made++; continue; }                      // (the club and the courts: Lagoa builds them)
            const p = strip ? { biome: strip, si: gi, sj: gj } : pick(), def = this.BIOMES[p.biome];
            const base = { id: d.id + ':f' + Math.round(c[0]) + ',' + Math.round(c[1]), district: d.id, i: p.si, j: p.sj, biome: p.biome, sub: p.sub, open: def.open, ground: def.ground,
                slab: PolyKit.box(slab), foot: null, ins: [0, 0, 0, 0], sw: !strip ? d.sw : bare.length < f.half.length ? this.STRIP_WALK : 0, bare, lots: [], props: [], r: 0 };
            slabs.forEach((Q, k) => { if (PolyKit.area(Q) >= 60) cells.push(this._polyBlock(k ? Object.assign({}, base) : base, Q, k)); });
            this.urbanPolys.push(f.pts);
            made++;
        }
        console.log(`[CIDADE] ${made} quarteirões em polígono (faces)` + (bad ? `, ${bad} faces sem laje válida` : ''));
    },

    // Land that holds no lots: under a viaduct, along an expressway and its ramps, between two frontage roads (a linear park).
    STRIP_WALK: 2,
    _stripKind(f, c) {
        if (this.districts.viaducts.some((V) => Math.abs(c[0] - V.x) < 6 && c[1] > V.z0 && c[1] < V.z1)) return 'underpass';
        const len = (list) => list.reduce((sum, h) => sum + h.e.len, 0);
        if (len(f.half.filter((h) => h.e.express)) > 0.45 * len(f.half)) return 'verge';
        return new Set(f.half.filter((h) => h.e.sec.id.startsWith('frontage')).map((h) => h.e.street)).size > 1 ? 'park' : null;
    },
    // Does the street have a sidewalk on the side of the face (to the left of who goes along the half-edge)?
    _hasWalk(h) { return (h.fwd ? h.e.sec.left : h.e.sec.right).some(([kind]) => kind === 'sidewalk' || kind === 'promenade'); },
    BARE: 0.6,                          // the strip at the kerb of a side without sidewalk (an expressway, a road)
    // Is (x, z) in front of a block on a side without sidewalk (up to m u from the kerb)?
    _onBare(block, x, z, m) { return !!block.bare && block.bare.some((e) => RoadPlan._ptsWithin(e.pts, x, z, e.w / 2 + m)); },

    // The kerb along consecutive street sides (each street moved half its width to the left): two kerbs are trimmed where they cross at
    // the corner; at a fold, prolonged until they meet; in a straight run, joined end to end. closed: the sides go all the way round.
    _kerbLine(H, closed) {
        const N = H.length, L = H.map((h) => this._offsetLine(h.fwd ? h.e.pts : h.e.pts.slice().reverse(), h.e.w / 2));
        const len = (Q, i) => hypot(Q[i + 1][0] - Q[i][0], Q[i + 1][1] - Q[i][1]), joints = [];
        for (let i = 0; i < (closed ? N : N - 1); i++) {
            const A = L[i], B = L[(i + 1) % N], node = H[(i + 1) % N].n, hwM = Math.max(H[i].e.w, H[(i + 1) % N].e.w) / 2;
            const deckA = !!H[i].e.abutment, deckB = !!H[(i + 1) % N].e.abutment;
            if (node.fork && deckA !== deckB) { joints.push(this._forkJoint(A, B, node.fork, deckB)); continue; }
            let best = null;
            for (let a = A.length - 2, la = 0; a >= 0 && la < 70; la += len(A, a), a--) {
                for (let b = 0, lb = 0; b + 1 < B.length && lb < 70; lb += len(B, b), b++) {
                    if (best && la + lb >= best.score) break;
                    const X = this._segX(A[a], A[a + 1], B[b], B[b + 1]);
                    if (X) best = { s: a, t: b, X, score: la + lb };
                }
            }
            if (!best) {
                const a = A.length - 2, X = this._lineX(A[a], A[a + 1], B[0], B[1]);
                if (X && hypot(X[0] - node.x, X[1] - node.z) < hwM * 3 + 2) best = { s: a, t: 0, X };
            }
            joints.push(best || { s: A.length - 2, t: 0, X: null, A1: A[A.length - 1], B0: B[0] });
        }
        const out = [];
        for (let i = 0; i < N; i++) {
            const A = L[i], from = closed || i ? joints[(i - 1 + N) % N] : null, to = closed || i < N - 1 ? joints[i] : null;
            out.push(from ? from.X || from.B0 : A[0]);
            for (let k = from ? from.t + 1 : 1; k <= (to ? to.s : A.length - 1); k++) out.push(A[k]);
            if (to && !to.X) out.push(to.A1);
        }
        return out;
    },

    // From the side of the deck of a viaduct straight to the kerb of the needle, `m` u away from the node (RoadPlan._deckEnd).
    _forkJoint(A, B, m, needleFirst) {
        const P = needleFirst ? A.slice().reverse() : B, len = (k) => hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]);
        let k = 0, left = m;
        while (k < P.length - 2 && left > len(k)) left -= len(k++);
        const t = Math.min(1, left / len(k)), q = [P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t];
        return needleFirst ? { s: A.length - 2 - k, t: 0, X: null, A1: q, B0: B[0] } : { s: A.length - 2, t: k, X: null, A1: A[A.length - 1], B0: q };
    },

    // Kerb outlines (counter-clockwise, the largest first) of what the streets around a face leave free. A face with a narrow waist gives
    // two; one narrower than its streets, none.
    _faceSlabs(f) {
        const H = f.half, out = this._roundEnds(this._kerbLine(H, true), H, true);
        // (a face narrower than its streets: their kerbs, crossed over, still close a loop — on the asphalt)
        const onStreet = (x, z) => H.some((h) => { const p = h.e.pts; for (let i = 0; i + 1 < p.length; i++) if (PolyKit.segDist(p[i], p[i + 1], x, z) < h.e.w / 2 - 0.3) return true; return false; });
        return PolyKit.untangle(out).filter((Q) => { const m = PolyKit.area(Q) >= 6 && PolyKit.innerPoint(Q); return m && !onStreet(m[0], m[1]); });
    },
    // The kerb goes round the roundabouts and the turning places of the dead ends.
    _roundEnds(line, H, closed) {
        for (const { n } of H) {
            const R = n.round ? n.round.R : n.arms.length === 1 ? n.head : 0;
            if (R) line = PolyKit.aroundDisc(line, n.x, n.z, R, closed);
        }
        return line;
    },
    // Polilinha deslocada d u para a ESQUERDA (no sentido dela): esquadro nos vértices (bissetriz), limitado nas quinas fechadas.
    _offsetLine(E, d) {
        const n = E.length, out = [];
        const nrm = (a, b) => { const dx = E[b][0] - E[a][0], dz = E[b][1] - E[a][1], l = hypot(dx, dz) || 1; return [-dz / l, dx / l]; };
        for (let i = 0; i < n; i++) {
            let v;
            if (i === 0) v = nrm(0, 1);
            else if (i === n - 1) v = nrm(n - 2, n - 1);
            else {
                const a = nrm(i - 1, i), b = nrm(i, i + 1); let mx = a[0] + b[0], mz = a[1] + b[1]; const ml = hypot(mx, mz);
                if (ml < 1e-6) v = a; else { mx /= ml; mz /= ml; const c = Math.max(0.5, mx * a[0] + mz * a[1]); v = [mx / c, mz / c]; }
            }
            out.push([E[i][0] + v[0] * d, E[i][1] + v[1] * d]);
        }
        return out;
    },
    // Interseção própria dos segmentos pq e ab | das retas pq e ab (null se paralelas).
    _segX(p, q, a, b) {
        const rx = q[0] - p[0], rz = q[1] - p[1], sx = b[0] - a[0], sz = b[1] - a[1], den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-9) return null;
        const t = ((a[0] - p[0]) * sz - (a[1] - p[1]) * sx) / den, u = ((a[0] - p[0]) * rz - (a[1] - p[1]) * rx) / den;
        return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [p[0] + rx * t, p[1] + rz * t] : null;
    },
    _lineX(p, q, a, b) {
        const rx = q[0] - p[0], rz = q[1] - p[1], sx = b[0] - a[0], sz = b[1] - a[1], den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-6 * hypot(rx, rz) * hypot(sx, sz)) return null;
        const t = ((a[0] - p[0]) * sz - (a[1] - p[1]) * sx) / den;
        return [p[0] + rx * t, p[1] + rz * t];
    },
    // Centróide de área de um polígono (o da média dos vértices puxa para o lado curvo, cheio de pontos).
    _areaCentroid(P) {
        let A = 0, x = 0, z = 0;
        for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], c = p[0] * q[1] - q[0] * p[1]; A += c; x += (p[0] + q[0]) * c; z += (p[1] + q[1]) * c; }
        return Math.abs(A) < 1e-9 ? this._centroid(P) : [x / (3 * A), z / (3 * A)];
    },
    // Lotes (prédios alinhados aos eixos) empacotados na pegada de um quarteirão em polígono: o maior retângulo livre (grade de 1 u)
    // de cada vez, encostado na calçada, no tamanho e altura do bioma, com uma folga entre eles. Nenhum coube: pracinha.
    LOTS: {
        // What each kind of block is built of, after the streets of Rio (108 photographs and the map): plaster, small mosaic and concrete are
        // the rule, facing brick is rare, glass towers belong to the Centro only. `share` = how often one option comes (1 when absent);
        // gap 1 = buildings side by side, as on any shopping street.
        // Centro: towers of 22–44 floors (concrete with fins, granite, some glass; the top gets its setback and mast: WorldBuilder._crown),
        // blocks of 10–20 and, here and there, the two-storey houses of the old town in a row
        downtown:    [{ share: 2, min: 16, max: 30, gap: 4, fl: [22, 44], n: 4, fac: ['torre0', 'office0', 'torre1', 'granito0', 'office2', 'torre0', 'office1'], roof: ['conc0', 'conc1', 'metal1'] },
                      { share: 2, min: 12, max: 26, gap: 3, fl: [10, 20], n: 6, fac: ['concrete0', 'concrete1', 'granito0', 'torre0', 'torre1', 'cobogo0', 'reboco2', 'pastilha0', 'office0', 'concrete0', 'reboco3'], roof: ['conc0', 'conc1', 'tar0', 'metal1'] },
                      { min: 7, max: 14, gap: 1, fl: [2, 3], n: 10, fac: ['colonial0', 'colonial1', 'colonial2', 'azulejo0', 'comercio1', 'reboco0', 'colonial1', 'colonial0'], roof: ['tile0', 'tile1', 'tile1'] }],
        commercial:  [{ min: 9, max: 34, gap: 3, fl: [4, 9], n: 5, fac: ['reboco0', 'reboco2', 'pastilha1', 'comercio0', 'comercio1', 'concrete0', 'concrete1', 'brick1', 'reboco0', 'reboco3', 'pastilha2'], roof: ['tar0', 'tar1', 'conc0', 'conc1'] },
                      { min: 9, max: 18, gap: 1, fl: [3, 7], n: 8, fac: ['comercio0', 'comercio1', 'reboco0', 'reboco2', 'colonial1', 'colonial2', 'azulejo0', 'pastilha1', 'brick1', 'concrete0'], roof: ['tar0', 'tar1', 'conc0', 'conc1'] }],
        residential: [{ min: 7, max: 10, gap: 3, fl: [1, 2], n: 12, fac: ['house0', 'house1', 'house2', 'house3', 'reboco3', 'modern0', 'modern1', 'colonial0', 'reboco1', 'house1', 'azulejo0'], roof: ['tile0', 'tile1', 'tar1'] },
                      { min: 11, max: 30, gap: 3, fl: [6, 12], n: 3, fac: ['reboco3', 'pastilha2', 'pastilha1', 'reboco1', 'brick2', 'pastilha0', 'reboco3', 'brick0'], roof: ['tar0', 'tar1', 'conc1', 'conc0', 'tar1', 'conc1', 'tar0', 'garden0'] }],
        // the sea front: the wall of Copacabana, ten to thirteen floors shoulder to shoulder
        resort:      [{ share: 2, min: 12, max: 24, gap: 1, fl: [10, 13], n: 9, fac: ['orla0', 'orla1', 'orla2', 'orla0', 'orla1', 'pastilha0'], roof: ['conc0', 'conc1'] },
                      { min: 12, max: 20, gap: 2, fl: [8, 12], n: 8, fac: ['orla0', 'orla1', 'orla2', 'reboco3', 'granito0', 'concrete1'], roof: ['conc0', 'conc1', 'conc0', 'tar1', 'conc1', 'conc0', 'garden0'] }],
        industrial:  [{ min: 12, max: 40, gap: 4, fl: [3, 4], n: 3, fac: ['metal0', 'metal1', 'concrete0', 'galpao0', 'galpao0'], roof: ['metal0', 'metal1', 'tar0'] }],
        port:        [{ min: 12, max: 40, gap: 5, fl: [2, 3], n: 3, fac: ['armazem0', 'armazem0', 'galpao0', 'armazem0', 'metal1'], roof: ['metal0', 'metal1', 'tile1'] }],
        // os bairros a oeste (map/Suburbios.js), do Centro para o campo: prédio médio com loja → predinho → casa geminada → casa solta
        bairro:      [{ min: 10, max: 24, gap: 2, fl: [5, 11], n: 8, fac: ['reboco0', 'reboco2', 'reboco3', 'pastilha0', 'pastilha1', 'pastilha2', 'comercio0', 'comercio1', 'cobogo0', 'brick1', 'brick2', 'concrete1'], roof: ['tar0', 'tar1', 'conc0', 'conc1', 'tar1', 'conc1', 'conc0', 'garden0'] }],
        bairrinho:   [{ min: 8, max: 18, gap: 1, fl: [1, 3], n: 9, fac: ['reboco0', 'reboco2', 'comercio0', 'comercio1', 'colonial1', 'azulejo0', 'colonial2'], roof: ['tar0', 'tar1', 'conc1', 'tile0'] }],
        predinhos:   [{ min: 9, max: 20, gap: 4, fl: [3, 6], n: 7, fac: ['reboco1', 'reboco3', 'pastilha1', 'pastilha2', 'brick2', 'cobogo0', 'reboco0'], roof: ['tar0', 'tar1', 'conc1', 'conc0', 'tar1', 'conc1', 'tar0', 'garden0'] }],
        geminadas:   [{ min: 7, max: 9, gap: 1, fl: [2, 2], n: 20, fac: ['house0', 'house1', 'house2', 'house3', 'colonial0', 'reboco1', 'azulejo0'], roof: ['tile0', 'tile1'] }],
        casas:       [{ min: 9, max: 12, gap: 7, fl: [1, 2], n: 14, fac: ['house0', 'house1', 'house2', 'house3', 'modern0', 'modern1', 'colonial0', 'reboco1'], roof: ['tile0', 'tile1'] }],
        // a Lagoa (map/Lagoa.js): torres residenciais de luxo, afastadas, com jardim em volta
        lagoa:       [{ min: 9, max: 18, gap: 3, fl: [16, 28], n: 6, fac: ['lux0', 'lux1', 'lux2', 'lux3'], roof: ['conc1', 'conc0'] },
                      { min: 10, max: 22, gap: 4, fl: [20, 38], n: 5, fac: ['lux0', 'lux1', 'lux2', 'lux3'], roof: ['conc1', 'conc0'] }],
    },
    // One of the ways a block may be built, drawn by its share (r: 0..1).
    _lotSpec(specs, r) {
        let t = r * specs.reduce((sum, spec) => sum + (spec.share || 1), 0);
        return specs.find((spec) => (t -= spec.share || 1) < 0) || specs[specs.length - 1];
    },
    _packLots(block, rng) {
        const F = block.footPoly, specs = this.LOTS[block.sub || block.biome];
        if (!F || !specs) return;
        const S = this._lotSpec(specs, rng()), [fx0, fz0, fx1, fz1] = block.foot;
        const W = Math.floor(fx1 - fx0), H = Math.floor(fz1 - fz0), ox = fx0 + (fx1 - fx0 - W) / 2, oz = fz0 + (fz1 - fz0 - H) / 2;
        if (W < S.min || H < S.min) { this._greenPiece(block, 3); return; }
        const G = this._rasterPoly(F, ox, oz, W, H);
        for (const V of this.districts.viaducts) if (ox < V.x + 9 && ox + W > V.x - 9 && oz < V.z1 && oz + H > V.z0) for (let i = Math.max(0, Math.floor(V.x - 9 - ox)); i < Math.min(W, V.x + 9 - ox); i++) for (let j = 0; j < H; j++) G[j * W + i] = 0;      // (embaixo do viaduto não se constrói)
        const pick = (L) => L[Math.floor(rng() * L.length)];
        const edgeD = (x, z) => (RoadPlan.inPoly(F, x, z) ? RoadPlan.polyDist(F, x, z) : 0);
        const n = Math.ceil(S.n * Math.max(1, this._polyArea(F) / 2200));                 // (quarteirão grande: mais prédios, não mais vazio)
        // O lado de um prédio num vão livre de v: o vão inteiro, ou uma parte igual às outras que cabem nele (nada de sobra vazia ao lado).
        const part = (v) => {
            if (v <= S.max) return v;
            const q = Math.floor((v + S.gap) / Math.ceil((v + S.gap) / (S.max + S.gap))) - S.gap;
            return q >= S.min ? q : S.max;
        };
        let placed = 0;
        for (let k = 0; k < n; k++) {
            const r = this._maxRect(G, W, H);
            if (!r || r.w < S.min || r.h < S.min) break;
            const w = part(r.w), h = part(r.h);
            // encosta na calçada: o lado do retângulo livre mais perto da borda da pegada
            const i0 = r.w > w && edgeD(ox + r.i + r.w - 0.5, oz + r.j + r.h / 2) < edgeD(ox + r.i + 0.5, oz + r.j + r.h / 2) ? r.i + r.w - w : r.i;
            const j0 = r.h > h && edgeD(ox + r.i + r.w / 2, oz + r.j + r.h - 0.5) < edgeD(ox + r.i + r.w / 2, oz + r.j + 0.5) ? r.j + r.h - h : r.j;
            const fl = S.fl[0] + Math.floor(rng() * (S.fl[1] - S.fl[0] + 1));
            this._addLot(block, ox + i0, oz + j0, ox + i0 + w, oz + j0 + h, fl, pick(S.fac), pick(S.roof));
            placed++;
            for (let j = Math.max(0, j0 - S.gap); j < Math.min(H, j0 + h + S.gap); j++) for (let i = Math.max(0, i0 - S.gap); i < Math.min(W, i0 + w + S.gap); i++) G[j * W + i] = 0;
        }
        if (!placed) this._greenPiece(block, 3);
    },
    // Células de 1 u (origem ox, oz; W×H) com o centro dentro do polígono F e as 4 vizinhas também (folga de ~0,5 u da borda) —
    // por varredura de linhas (sem ponto-no-polígono por célula).
    _rasterPoly(F, ox, oz, W, H) {
        const A = new Uint8Array(W * H), xs = [];
        for (let j = 0; j < H; j++) {
            const z = oz + j + 0.5; xs.length = 0;
            for (let i = 0, k = F.length - 1; i < F.length; k = i++) { const a = F[k], b = F[i]; if ((a[1] > z) !== (b[1] > z)) xs.push(a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1])); }
            xs.sort((p, q) => p - q);
            for (let t = 0; t + 1 < xs.length; t += 2) for (let i = Math.max(0, Math.ceil(xs[t] - ox - 0.5)); i <= Math.min(W - 1, Math.floor(xs[t + 1] - ox - 0.5)); i++) A[j * W + i] = 1;
        }
        const G = new Uint8Array(W * H);
        for (let j = 1; j + 1 < H; j++) for (let i = 1; i + 1 < W; i++) { const k = j * W + i; if (A[k] && A[k - 1] && A[k + 1] && A[k - W] && A[k + W]) G[k] = 1; }
        return G;
    },
    // Maior retângulo de 1s numa grade W×H (histograma por linha): { i, j, w, h } ou null.
    _maxRect(G, W, H) {
        const hgt = new Int32Array(W), st = new Int32Array(W + 1);
        let best = null, ba = 0;
        for (let j = 0; j < H; j++) {
            for (let i = 0; i < W; i++) hgt[i] = G[j * W + i] ? hgt[i] + 1 : 0;
            let sp = 0;
            for (let i = 0; i <= W; i++) {
                const hh = i < W ? hgt[i] : 0;
                while (sp > 0 && hgt[st[sp - 1]] >= hh) {
                    const top = st[--sp], h = hgt[top], left = sp > 0 ? st[sp - 1] + 1 : 0, w = i - left;
                    const a = Math.min(w, 40) * Math.min(h, 40) + Math.min(w, h) * 0.5;          // (prefere quadrados até ~40 u)
                    if (h > 0 && a > ba) { ba = a; best = { i: left, j: j - h + 1, w, h }; }
                }
                st[sp++] = i;
            }
        }
        return best;
    },

    // Block of one piece: `poly` = the kerb, with rounded corners; `rooms` = what is left inside the sidewalk (more than one when the
    // block has a narrow waist; the sides without sidewalk have only a narrow strip) and `footPoly` = where the buildings go, a sidewalk's
    // width from every kerb; slab/foot become their boxes. Too small for a building: a little square.
    _polyBlock(block, poly, k) {
        const r = Config.city.cornerRadius, P = PolyKit.tidy(PolyKit.fillet(poly, r, r, this.cornerCuts)), foot = PolyKit.inset(P, block.sw, 12)[0] || null;
        const width = (a, b) => (this._onBare(block, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1) ? this.BARE : block.sw), rooms = PolyKit.inset(P, width, 12);
        const b = Object.assign({}, block, { id: block.id + '/' + k, poly: P, footPoly: foot, rooms, lots: [], props: [], r: 0, slab: PolyKit.box(P) });
        b.foot = foot ? PolyKit.box(foot) : b.slab.slice();
        if (!b.open && (!foot || PolyKit.area(foot) < 140)) this._greenPiece(b, k);
        return b;
    },
    // THE PAVEMENT OF A BLOCK: one for its whole sidewalk, drawn among the usual ones of its region ([kind of GroundPhotos.PAVING, weight]).
    PAVING: {
        downtown: [['portuguesa', 5], ['losango', 3], ['cimento', 2]], commercial: [['portuguesa', 5], ['cimento', 3], ['losango', 2]],
        residential: [['cimento', 4], ['cimento_velho', 3], ['portuguesa', 3]], lagoa: [['portuguesa', 3], ['cimento', 1]], resort: [['portuguesa', 1]],
        industrial: [['cimento_velho', 1]], port: [['cimento_velho', 1]], underpass: [['cimento_velho', 1]], verge: [['cimento', 1]],
        park: [['portuguesa', 1]], plaza: [['portuguesa', 1]], beach: [['portuguesa', 1]],
    },
    pavingOf(blk) {
        const list = this.PAVING[blk.biome] || [['cimento', 1]];
        let x = this.textRand(String(blk.id)) * list.reduce((sum, [, weight]) => sum + weight, 0);
        return list.find(([, weight]) => (x -= weight) < 0)[0];
    },
    // A number from 0 to 1 that is always the same for the same text.
    textRand(text) { return Pixel.hash([...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7), 17, 5); },

    // The ground of a block: `kerb` = its outline, counter-clockwise, with rounded corners; `rooms` = what is inside the sidewalk (batch
    // `walk`), filled with the batch `inside`. Shops and offices have no yard: the sidewalk goes up to their walls.
    groundOf(blk) {
        if (blk._ground) return blk._ground;
        const paved = blk.ground === 'plaza' && !blk.open, bare = !(blk.sw > 0);
        return (blk._ground = { kerb: this.kerbOf(blk), rooms: paved || bare ? [] : this.roomsOf(blk), inside: 'open_' + blk.ground, walk: 'sidewalk_' + this.pavingOf(blk) });
    },
    kerbOf(blk) {
        if (blk.kerb) return blk.kerb;                                                                   // (a forecourt: RuralPlan._forecourt)
        const [x0, z0, x1, z1] = blk.slab;
        return blk.poly ? PolyKit.ccw(blk.poly) : PolyKit.fillet([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], blk.r || 0);
    },
    roomsOf(blk) { const kerb = this.kerbOf(blk); return blk.sw > 0 ? blk.rooms || PolyKit.inset(kerb, blk.sw, 12) : [kerb]; },
    // Pedaço sem prédio: pracinha (piso, ipês e flores) ou parquinho (grama e árvores), alternando.
    _greenPiece(b, k) {
        const kind = this._rand(b.i + k * 7, b.j + 13) < 0.5 ? 'plaza' : 'park', def = this.BIOMES[kind];
        b.biome = kind; b.open = def.open; b.ground = def.ground;
    },

    // Polígonos: área (+ = anti-horário) | centróide.
    _polyArea(P) { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; },
    _centroid(P) { let x = 0, z = 0; for (const p of P) { x += p[0]; z += p[1]; } return [x / P.length, z / P.length]; },
    _fillLots(block, rng) {
        const [fx0, fz0, fx1, fz1] = block.foot;
        const w = fx1 - fx0, d = fz1 - fz0;
        const pick = (list) => list[Math.floor(rng() * list.length)];
        const between = (a, b) => a + Math.floor(rng() * (b - a + 1));

        const lm = this.landmarkCells[block.id];
        if (lm) { this._landmark(block, lm); return; }

        // Quarteirão grande (o Centro em avenidas): vários prédios, como nos quarteirões em polígono — não um só do tamanho da quadra.
        if (Math.min(w, d) > 30 && this.LOTS[block.biome]) {
            block.footPoly = [[fx0, fz0], [fx1, fz0], [fx1, fz1], [fx0, fz1]];
            this._packLots(block, rng);
            delete block.footPoly;
            return;
        }

        if (block.biome === 'downtown') {
            const facades = ['concrete0', 'concrete1', 'granito0', 'torre0', 'torre1', 'cobogo0', 'reboco2', 'pastilha0', 'office0', 'concrete0', 'reboco3'];
            const roofs = ['conc0', 'conc1', 'tar0', 'metal1'];
            if (rng() < 0.5) {
                const lw = this._snap(w), ld = this._snap(d);
                const x0 = fx0 + (w - lw) / 2, z0 = fz0 + (d - ld) / 2;
                const tower = Math.min(lw, ld) >= 16 && rng() < 0.55;                  // (arranha-céu: pele de vidro, 24–44 andares)
                this._addLot(block, x0, z0, x0 + lw, z0 + ld, tower ? between(24, 44) : between(10, 16), tower ? pick(['torre0', 'office0', 'torre1', 'granito0', 'office2']) : pick(facades), pick(roofs));
            } else {
                // Dois arranha-céus lado a lado, com um beco de 3u entre eles.
                const alongX = w >= d;
                const total = alongX ? w : d;
                const a = this._snap(total * 0.55);
                const b = this._snap(total - a - 3);
                const cross = this._snap(alongX ? d : w);
                const cOff = ((alongX ? d : w) - cross) / 2;
                const o = alongX ? fx0 : fz0;
                const c0 = (alongX ? fz0 : fx0) + cOff;
                if (alongX) {
                    this._addLot(block, o, c0, o + a, c0 + cross, between(14, 30), pick(facades), pick(roofs));
                    this._addLot(block, o + a + 3, c0, o + a + 3 + b, c0 + cross, between(9, 18), pick(facades), pick(roofs));
                } else {
                    this._addLot(block, c0, o, c0 + cross, o + a, between(14, 30), pick(facades), pick(roofs));
                    this._addLot(block, c0, o + a + 3, c0 + cross, o + a + 3 + b, between(9, 18), pick(facades), pick(roofs));
                }
            }
        } else if (block.biome === 'residential') {
            const r = rng();
            if (r < 0.55) {
                // RUA DE CASAS (o bairro brasileiro): duas fileiras de casas térreas e sobrados, cada uma no seu terreno murado com
                // portão para a rua (CityGrid._muros) e telhado de 4 águas de telha cerâmica (WorldBuilder._hip).
                const s = 8, sd = 9, gap = 3, nx = Math.max(2, Math.min(5, Math.floor((w - 2 + gap) / (s + gap)))), nz = d >= 2 * sd + gap + 2 ? 2 : 1;
                const ox = fx0 + (w - (nx * s + (nx - 1) * gap)) / 2, oz = fz0 + (d - (nz * sd + (nz - 1) * gap)) / 2;
                const facades = ['house0', 'house1', 'house2', 'house3', 'modern0', 'modern1', 'colonial0', 'reboco1', 'house1', 'azulejo0', 'reboco0'];
                for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
                    const x0 = ox + a * (s + gap), z0 = oz + b * (sd + gap);
                    this._addLot(block, x0, z0, x0 + s, z0 + sd, rng() < 0.6 ? 1 : 2, pick(facades), pick(['tile0', 'tile1']));
                }
            } else if (r < 0.8) {
                // Um prédio de apartamentos.
                const lw = this._snap(w - 3), ld = this._snap(d - 3);
                const x0 = fx0 + (w - lw) / 2, z0 = fz0 + (d - ld) / 2;
                this._addLot(block, x0, z0, x0 + lw, z0 + ld, between(6, 12),
                    pick(['reboco3', 'pastilha0', 'brick2', 'reboco1', 'pastilha1', 'pastilha2']), pick(['tar0', 'tar1', 'conc1', 'conc0', 'tar1', 'conc1', 'tar0', 'garden0']));
            } else {
                // Duas fileiras longas (sobrados geminados).
                const ld = this._snap((d - 3) / 2);
                const lw = this._snap(w);
                const x0 = fx0 + (w - lw) / 2;
                const z0 = fz0 + (d - (2 * ld + 3)) / 2;
                for (let b = 0; b < 2; b++) {
                    const z = z0 + b * (ld + 3);
                    this._addLot(block, x0, z, x0 + lw, z + ld, between(3, 4), pick(['reboco0', 'reboco2', 'colonial2', 'house0']), pick(['tile0', 'tile1', 'tar0']));
                }
            }
        } else if (block.biome === 'commercial') {
            // Comércio: prédios de 3–6 andares (lojas embaixo), um ou dois por quarteirão, sem recuo.
            const facades = ['reboco0', 'reboco2', 'comercio0', 'concrete0', 'concrete1', 'brick1', 'reboco0', 'reboco1', 'reboco2', 'reboco3', 'pastilha1', 'pastilha2', 'comercio1', 'colonial1'];
            const roofs = ['tar0', 'tar1', 'conc0', 'conc1'];
            if (rng() < 0.45) {
                const lw = this._snap(w - 1), ld = this._snap(d - 1);
                this._addLot(block, fx0 + (w - lw) / 2, fz0 + (d - ld) / 2, fx0 + (w - lw) / 2 + lw, fz0 + (d - ld) / 2 + ld, between(4, 9), pick(facades), pick(roofs));
            } else {
                const alongX = w >= d, total = alongX ? w : d, a = this._snap(total * 0.5), b = this._snap(total - a - 3), cross = this._snap(alongX ? d : w);
                const cOff = ((alongX ? d : w) - cross) / 2, o = alongX ? fx0 : fz0, c0 = (alongX ? fz0 : fx0) + cOff;
                if (alongX) {
                    this._addLot(block, o, c0, o + a, c0 + cross, between(3, 6), pick(facades), pick(roofs));
                    this._addLot(block, o + a + 3, c0, o + a + 3 + b, c0 + cross, between(2, 5), pick(facades), pick(roofs));
                } else {
                    this._addLot(block, c0, o, c0 + cross, o + a, between(3, 6), pick(facades), pick(roofs));
                    this._addLot(block, c0, o + a + 3, c0 + cross, o + a + 3 + b, between(2, 5), pick(facades), pick(roofs));
                }
            }
        } else if (block.biome === 'resort') {
            // Sea front: one tall block, or four around a courtyard, in the pale plaster and mosaic of the promenade.
            if (rng() < 0.5) {
                const lw = this._snap(w - 8), ld = this._snap(d - 8);
                this._addLot(block, fx0 + (w - lw) / 2, fz0 + (d - ld) / 2, fx0 + (w - lw) / 2 + lw, fz0 + (d - ld) / 2 + ld, between(8, 12), pick(['orla0', 'orla1', 'orla2', 'concrete1']), pick(['conc0', 'conc1']));
            } else {
                const s = Math.max(9, Math.floor((Math.min(w, d) - 9) / 2 / 3) * 3), gap = 4;
                const ox = fx0 + (w - (2 * s + gap)) / 2, oz = fz0 + (d - (2 * s + gap)) / 2;
                for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
                    this._addLot(block, ox + a * (s + gap), oz + b * (s + gap), ox + a * (s + gap) + s, oz + b * (s + gap) + s, between(5, 9), pick(['orla0', 'orla1', 'orla2', 'reboco3']), pick(['conc0', 'conc1', 'conc0', 'tar1', 'conc1', 'conc0', 'garden0']));
                }
            }
        } else if (block.biome === 'favela') {
            // Favela: casinhas coladas umas nas outras (1–3 andares, tijolo aparente e reboco), em fileiras irregulares.
            const facades = ['fav0', 'fav6', 'fav5', 'fav7', 'house0', 'house1', 'house2', 'house3', 'concrete0', 'reboco2', 'colonial2', 'azulejo0', 'comercio0', 'reboco0'];
            const roofs = ['zinc0', 'zinc1', 'zinc0', 'tarp0', 'tarp1', 'tarp2', 'slab0', 'slab1', 'slab0', 'tile1', 'tile0'];
            // Fileiras de casas coladas (largura 4–8 u, vão de 0,5–1,6 u) separadas por vielas de 1,2–2,6 u; alguns lotes vazios (quintal/terreno).
            let z = fz0 + rng() * 0.8;
            while (z < fz1 - 4) {
                const rowD = between(5, 8);
                let x = fx0 + rng() * 1.2;
                while (x < fx1 - 4) {
                    const sw = between(4, 8);
                    if (x + sw > fx1 + 0.01) break;
                    if (rng() < 0.9) {
                        const sd = Math.min(rowD, fz1 - z), zz = z + (rowD - sd) * rng(), f = rng();         // a maioria é térrea ou sobrado; poucos 3–4 andares
                        if (sd >= 4) this._addLot(block, x, zz, x + sw, zz + Math.min(sd, rowD), f < 0.4 ? 1 : (f < 0.75 ? 2 : (f < 0.95 ? 3 : 4)), pick(facades), pick(roofs));
                    }
                    x += sw + 0.5 + rng() * 1.1;
                }
                z += rowD + 1.2 + rng() * 1.4;
            }
        } else {
            // industrial / port: galpões baixos + pátio de contêineres.
            const facades = block.biome === 'port' ? ['armazem0', 'metal1', 'galpao0'] : ['metal0', 'metal1', 'concrete0', 'galpao0', 'galpao0'];
            const roofs = ['metal0', 'metal1', 'tar0'];
            const lw = this._snap(w);
            const ld = this._snap(block.biome === 'port' ? d * 0.4 : d * 0.55);
            const x0 = fx0 + (w - lw) / 2;
            const z0 = rng() < 0.5 ? fz0 : fz1 - ld;
            this._addLot(block, x0, z0, x0 + lw, z0 + ld, between(3, 4), pick(facades), pick(roofs));
        }
    },

    // ------------------------------------------------------------------ props
    // Props são só dados (o WorldBuilder decide como desenhar). Árvores e
    // contêineres evitam os lotes de prédios.
    _fillProps(block, rng) {
        const [x0, z0, x1, z1] = block.slab;
        const [fx0, fz0, fx1, fz1] = block.foot;
        const props = block.props;

        const within = (P, x, z, m) => RoadPlan.inPoly(P, x, z) && RoadPlan.polyDist(P, x, z) >= m;
        const areas = block.open ? this.roomsOf(block) : block.poly ? [block.footPoly || block.poly] : null;      // (praça e parque: dentro da calçada, nunca em cima dela)
        const free = (x, z, margin) => {
            if (areas && !areas.some((P) => within(P, x, z, Math.max(1.2, margin)))) return false;                  // quarteirão em polígono: dentro dele (da pegada)
            for (const l of block.lots) {
                if (x > l.x0 - margin && x < l.x1 + margin && z > l.z0 - margin && z < l.z1 + margin) return false;
            }
            return true;
        };
        const spaced = (x, z, minDist) => {
            for (const p of props) if (hypot(p.x - x, p.z - z) < minDist) return false;
            return true;
        };
        const scatter = (type, kind, n, rect, minDist, margin, extra = {}) => {
            for (let t = 0; t < n * 12 && n > 0; t++) {
                const x = rect[0] + rng() * (rect[2] - rect[0]);
                const z = rect[1] + rng() * (rect[3] - rect[1]);
                if (!free(x, z, margin) || !spaced(x, z, minDist)) continue;
                props.push(Object.assign({ type, kind, x, z, s: 0.85 + rng() * 0.4, seed: Math.floor(rng() * 1000) }, extra));
                n--;
            }
        };

        // Bancos da praça e do parque (map → WorldBuilder._pieces desenha; npc/StreetIdle senta gente neles): nos meios das bordas de
        // dentro, virados para o centro. Posições fixas (sem o sorteio do mapa: o resto da cidade não muda).
        const benches = (rect) => {
            const cx = (rect[0] + rect[2]) / 2, cz = (rect[1] + rect[3]) / 2, P = block.pieces || (block.pieces = []), L = [];
            if (block.poly) {                                                        // (contorno livre: um banco no meio de cada lado comprido, a 2,5 u da borda)
                const Q = this._polyArea(block.poly) < 0 ? block.poly.slice().reverse() : block.poly;
                for (let i = 0; i < Q.length; i++) {
                    const a = Q[i], b = Q[(i + 1) % Q.length], dx = b[0] - a[0], dz = b[1] - a[1], l = hypot(dx, dz);
                    for (let s = l / Math.ceil(l / 14) / 2; l > 6 && s < l; s += l / Math.ceil(l / 14)) L.push([a[0] + dx * s / l - dz / l * 2.5, a[1] + dz * s / l + dx / l * 2.5, Math.abs(dx) > Math.abs(dz)]);
                }
            } else {
                const nx = Math.max(2, Math.round((rect[2] - rect[0]) / 14)), nz = Math.max(1, Math.round((rect[3] - rect[1]) / 14));
                for (let i = 0; i < nx; i++) { const x = rect[0] + (i + 0.5) / nx * (rect[2] - rect[0]); L.push([x, rect[3] - 0.6, true], [x, rect[1] + 0.6, true]); }
                for (let i = 0; i < nz; i++) { const z = rect[1] + (i + 0.5) / nz * (rect[3] - rect[1]); L.push([rect[0] + 0.6, z, false], [rect[2] - 0.6, z, false]); }
            }
            for (const [bx, bz, ax] of L) {
                if (block.poly && !within(block.poly, bx, bz, 1.2) || !spaced(bx, bz, 3)) continue;
                P.push({ kind: 'bench', x: bx, z: bz, alongX: ax, fx: ax ? 0 : Math.sign(cx - bx), fz: ax ? Math.sign(cz - bz) : 0, seat: true });
            }
        };
        // (as quantidades são de uma quadra de ~40 × 40 u: praça e parque maiores ganham na proporção)
        const K = Math.max(1, Math.min(4, Math.round((x1 - x0) * (z1 - z0) / 1500)));
        switch (block.biome) {
            case 'park': {
                const inner = [x0 + 3, z0 + 3, x1 - 3, z1 - 3];
                scatter('tree', 'oak', 18 * K, inner, 4.0, 0);
                scatter('tree', 'ipe', 6 * K, inner, 4.5, 0);
                scatter('tree', 'jungle', 4 * K, inner, 5.0, 0);
                scatter('tree', 'bush', 14 * K, inner, 2.2, 0);
                scatter('tree', 'flowers', 10 * K, inner, 2.4, 0);
                scatter('tree', 'fern', 6 * K, inner, 2.0, 0);
                benches(inner);
                break;
            }
            case 'plaza': {                                                          // pracinha (quarteirão cortado por diagonal)
                const inner = [x0 + 2, z0 + 2, x1 - 2, z1 - 2];
                scatter('tree', 'ipe', 2 * K, inner, 6.0, 0);
                scatter('tree', 'cypress', 3 * K, inner, 3.5, 0);
                scatter('tree', 'palm', 1 * K, inner, 5.0, 0);
                scatter('tree', 'flowers', 8 * K, inner, 2.2, 0);
                benches(inner);
                break;
            }
            case 'forest': {
                const inner = [x0 + 2, z0 + 2, x1 - 2, z1 - 2];
                scatter('tree', 'jungle', 18, inner, 3.8, 0);
                scatter('tree', 'pine', 12, inner, 3.0, 0);
                scatter('tree', 'araucaria', 6, inner, 4.0, 0);
                scatter('tree', 'oak', 10, inner, 3.6, 0);
                scatter('tree', 'juca', 10, inner, 3.0, 0);
                scatter('tree', 'ipe', 4, inner, 4.0, 0);
                scatter('tree', 'banana', 6, inner, 2.6, 0);
                scatter('tree', 'fern', 20, inner, 1.8, 0);
                scatter('tree', 'bush', 14, inner, 2.0, 0);
                break;
            }
            case 'beach': {
                const inner = [x0 + 3, z0 + 3, x1 - 3, z1 - 3];
                scatter('tree', 'palm', 10, inner, 4.5, 0);
                scatter('tree', 'juca', 3, inner, 5.0, 0);
                scatter('tree', 'bush', 6, inner, 3.0, 0);
                scatter('prop', 'umbrella', 5, inner, 5.5, 0);
                break;
            }
            case 'residential':
                scatter('tree', 'oak', 6, [fx0, fz0, fx1, fz1], 5, 2.2);
                scatter('tree', 'ipe', 2, [fx0, fz0, fx1, fz1], 6, 2.4);
                scatter('tree', 'bush', 7, [fx0, fz0, fx1, fz1], 3, 1.2);
                scatter('tree', 'flowers', 5, [fx0, fz0, fx1, fz1], 2.5, 1.0);
                break;
            case 'downtown':
            case 'commercial':
                scatter('tree', 'bush', 4, [fx0, fz0, fx1, fz1], 4, 1.6);
                scatter('tree', 'flowers', 3, [fx0, fz0, fx1, fz1], 3, 1.4);
                break;
            case 'lagoa':
            case 'resort':
                scatter('tree', 'palm', 8, [fx0, fz0, fx1, fz1], 5, 3);
                scatter('tree', 'juca', 3, [fx0, fz0, fx1, fz1], 5, 3);
                scatter('tree', 'bush', 8, [fx0, fz0, fx1, fz1], 3, 1.5);
                scatter('tree', 'flowers', 8, [fx0, fz0, fx1, fz1], 2.5, 1.3);
                break;
            case 'favela': {
                // Sujeira nos cantos das casas e vielas: sacos de lixo, entulho, manchas de lama/esgoto; bananeiras e mato; postes com 'gato' (ver WorldBuilder._favelaPoles).
                const area = Math.max(1, (fx1 - fx0) * (fz1 - fz0)), k = area / 1000;
                scatter('prop', 'trash', Math.round(10 * k + 3), [fx0, fz0, fx1, fz1], 2.2, 0.3);
                scatter('prop', 'debris', Math.round(5 * k + 2), [fx0, fz0, fx1, fz1], 2.8, 0.3);
                scatter('tree', 'banana', Math.round(2 * k + 1), [fx0, fz0, fx1, fz1], 3, 0.5);
                scatter('tree', 'bush', Math.round(2 * k + 1), [fx0, fz0, fx1, fz1], 3, 0.5);
                scatter('pole', 'gato', Math.round(3 * k + 1), [fx0, fz0, fx1, fz1], 16, 0.4);
                break;
            }
            case 'industrial':
            case 'port': {
                const n = block.biome === 'port' ? 9 : 5;
                const colors = ['#c0392b', '#2c6db0', '#d98c1f', '#2f8f5b', '#8e8e94', '#7a3b8f'];
                for (let t = 0, placed = 0; t < 80 && placed < n; t++) {
                    const alongX = rng() < 0.5;
                    const w = alongX ? 6 : 2.6, d = alongX ? 2.6 : 6;
                    const x = fx0 + 1.5 + rng() * (fx1 - fx0 - 3 - w);
                    const z = fz0 + 1.5 + rng() * (fz1 - fz0 - 3 - d);
                    if (!free(x + w / 2, z + d / 2, 2.4 + Math.max(w, d) / 2)) continue;
                    let ok = true;
                    for (const p of props) if (p.type === 'container' && Math.abs(p.x - x) < (w + p.w) / 2 + 1 && Math.abs(p.z - z) < (d + p.d) / 2 + 1) ok = false;
                    if (!ok) continue;
                    const stack = rng() < 0.4 ? 2 : 1;
                    props.push({
                        type: 'container', kind: 'box', x: x + w / 2, z: z + d / 2, w, d,
                        h: 2.6 * stack, color: colors[Math.floor(rng() * colors.length)],
                    });
                    this.obstacles.push({ x0: x, z0: z, x1: x + w, z1: z + d, h: 2.6 * stack, mat: 'metal' });      // (a bala faísca: SparkFx.obstacleMat)
                    placed++;
                }
                break;
            }
        }
        // Tufos de grama nos gramados (parque, mata, quintais), só com os sprites em alta definição (art/SpriteHD.js): o relevo do
        // gramado. Sorteio próprio do quarteirão, para não mexer em nada do que já foi sorteado acima.
        if (typeof SpriteHD !== 'undefined' && SpriteHD.on && (this.BIOMES[block.biome] || {}).ground === 'grass') {
            const r2 = Pixel.rng(String(block.id).split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 977));
            const R = block.open ? [x0 + 1.4, z0 + 1.4, x1 - 1.4, z1 - 1.4] : [fx0, fz0, fx1, fz1], n = Math.round((R[2] - R[0]) * (R[3] - R[1]) / 20);
            for (let t = 0, k = 0; t < n * 3 && k < n; t++) {
                const x = R[0] + r2() * (R[2] - R[0]), z = R[1] + r2() * (R[3] - R[1]), s = 0.75 + r2() * 0.6;
                if (!free(x, z, block.open ? 0 : 0.6)) continue;
                props.push({ type: 'tuft', kind: 'tuft', x, z, s, seed: 0 });
                k++;
            }
        }
    },

    // ------------------------------------------------------------------ muros das casas
    // O BAIRRO BRASILEIRO: cada casa (residencial, 1–2 andares, sem loja) fica no seu terreno com MURO de reboco colorido (capa clara,
    // às vezes grade por cima), e na frente — o lado que dá para a rua — o PORTÃO de garagem de chapa e um vão de pedestre. Os muros
    // de casas vizinhas se fundem num só (o 2º é recusado por sobrepor o 1º). Tudo é cerca comum (block.fences): colide, dá para pular,
    // e o WorldBuilder desenha no lote 'trim' — algumas caixas por casa. A casa ganha lot.casa (o telhado de 4 águas: WorldBuilder._hip).
    MURO: { h: 1.85, th: 0.3, m: 1.35, gate: 2.8, door: 1.0,
        COLORS: [[0.93, 0.86, 0.72], [0.84, 0.9, 0.8], [0.95, 0.8, 0.7], [0.82, 0.86, 0.93], [0.96, 0.91, 0.74], [0.92, 0.91, 0.88], [0.72, 0.7, 0.66], [0.9, 0.76, 0.8]],
        GATES: [[0.2, 0.21, 0.23], [0.16, 0.32, 0.22], [0.42, 0.22, 0.12], [0.86, 0.86, 0.83], [0.22, 0.28, 0.42]] },
    isCasa(block, l) { return block.biome === 'residential' && l.floors <= 2 && Math.max(l.x1 - l.x0, l.z1 - l.z0) <= 12 && !(l.shops && l.shops.length); },
    _muros(block, rng) {
        if (block.biome !== 'residential' || !block.lots.length) return;
        const M = this.MURO, [fx0, fz0, fx1, fz1] = block.foot, F = block.footPoly;
        const inFoot = (x, z) => (F ? RoadPlan.inPoly(F, x, z) : x > fx0 && x < fx1 && z > fz0 && z < fz1);
        const hit = (r, a, m) => r.x1 > a.x0 - m && r.x0 < a.x1 + m && r.z1 > a.z0 - m && r.z0 < a.z1 + m;
        const foot = { x0: fx0, z0: fz0, x1: fx1, z1: fz1 }, near = this.obstacles.filter((o) => hit(o, foot, 1.5));
        block.fences = block.fences || [];
        const put = (r, o) => {
            // (muro de vizinho: só a duplicata é recusada — o mesmo muro dos dois lados; a ponta que encosta no outro fica)
            const ov = (q) => (Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0)) * (Math.min(r.z1, q.z1) - Math.max(r.z0, q.z0));
            if (block.lots.some((l) => hit(r, l, 0.15)) || near.some((q) => hit(r, q, -0.02) && (!q.muro && q.kind !== 'gate' || ov(q) > 0.5 * (r.x1 - r.x0) * (r.z1 - r.z0)))) return false;
            const f = Object.assign(r, o, { vault: true });
            block.fences.push(f); this.obstacles.push(f); this.vaultables.push(f); near.push(f);
            return true;
        };
        let n = 0;
        for (const l of block.lots) {
            if (!this.isCasa(block, l)) continue;
            l.casa = true; n++;
            const col = M.COLORS[Math.floor(rng() * M.COLORS.length)], cap = col.map((c) => Math.min(1, c * 0.9 + 0.12)), grade = rng() < 0.35;
            const gc = M.GATES[Math.floor(rng() * M.GATES.length)];
            const cx = (l.x0 + l.x1) / 2, cz = (l.z0 + l.z1) / 2;
            // os 4 lados: [alongX, fixo (linha do muro), sentido para fora, início, fim] — e a distância até a rua (sonda para fora)
            const sides = [];
            for (const [ax, sgn] of [[true, -1], [true, 1], [false, -1], [false, 1]]) {
                let m = M.m;
                const edge = ax ? (sgn < 0 ? l.z0 : l.z1) : (sgn < 0 ? l.x0 : l.x1);
                const ok = (mm) => { const p = edge + sgn * (mm + M.th); return ax ? inFoot(l.x0 - mm, p) && inFoot(l.x1 + mm, p) : inFoot(p, l.z0 - mm) && inFoot(p, l.z1 + mm); };
                if (!ok(m)) m = 0.6;
                if (!ok(m)) continue;
                let street = 99;
                for (let k = 1; k <= 12; k++) { const p = edge + sgn * k; if (!(ax ? inFoot(cx, p) : inFoot(p, cz))) { street = k; break; } }
                sides.push({ ax, sgn, m, edge, street });
            }
            if (!sides.length) continue;
            const front = sides.reduce((a, b) => (b.street < a.street ? b : a));
            for (const S of sides) {
                const lo = S.sgn < 0 ? S.edge - S.m - M.th : S.edge + S.m, hi = lo + M.th;
                const a0 = (S.ax ? l.x0 : l.z0) - S.m - (S.ax ? 0 : M.th), a1 = (S.ax ? l.x1 : l.z1) + S.m + (S.ax ? 0 : M.th);
                const seg = (s, e, o) => { if (e - s > 0.2) put(S.ax ? { x0: s, z0: lo, x1: e, z1: hi } : { x0: lo, z0: s, x1: hi, z1: e }, o); };
                const wall = { h: M.h, kind: 'wall', color: col, cap, muro: true };
                if (S !== front || S.street > 10) { seg(a0, a1, wall); continue; }
                // a frente: muro | portão de garagem | muro | vão de pedestre | muro
                const mid = (a0 + a1) / 2, g0 = a0 + 0.9, g1 = g0 + M.gate, d0 = Math.min(a1 - 1.6, g1 + 1.1), d1 = d0 + M.door;
                seg(a0, g0, Object.assign({ grade }, wall));
                seg(g0, g1, { h: M.h - 0.05, kind: 'gate', color: gc, ax: S.ax });
                seg(g1, d0, Object.assign({ grade }, wall));
                seg(d1, a1, Object.assign({ grade }, wall));
                l.front = { ax: S.ax, sgn: S.sgn, a: (g0 + g1) / 2, mid };
            }
        }
        block.muros = n;
    },

    // ------------------------------------------------------------------ quintais
    // Nos quintais e vielas entre os prédios: grades e muros baixos (dá para PULAR) com vãos, e esconderijos —
    // caçambas, caixotes e latões encostados nas paredes (o jogador entra neles para despistar a polícia).
    _fillYard(block, rng) {
        const [fx0, fz0, fx1, fz1] = block.foot, lots = block.lots;
        const hit = (r, a, m) => r.x1 > a.x0 - m && r.x0 < a.x1 + m && r.z1 > a.z0 - m && r.z0 < a.z1 + m;
        const overlapsLot = (r, m) => lots.some((l) => hit(r, l, m));
        // Só sólidos perto do quarteirão podem colidir com o que nasce dentro dele (cercas na borda, caçambas a ≥ 0,8 u da borda; folga
        // máx. 0,5): filtra UMA vez em vez de varrer todos os sólidos do mundo a cada candidato (era O(n²) na carga).
        const foot = { x0: fx0, z0: fz0, x1: fx1, z1: fz1 }, near = this.obstacles.filter((o) => hit(o, foot, 1.5));
        const overlapsObs = (r, m) => near.some((o) => hit(r, o, m));
        // Em frente a cada loja o caminho até a porta fica LIVRE (sem grade, muro nem caçamba): zona de 3,2 u entre a calçada e a fachada.
        const zones = [];
        for (const l of lots) for (const s of l.shops || []) zones.push(s.side === 'S' ? { x0: s.a - 0.6, z0: l.z0 - 3.4, x1: s.a + 6.6, z1: l.z0 } : s.side === 'N' ? { x0: s.a - 0.6, z0: l.z1, x1: s.a + 6.6, z1: l.z1 + 3.4 } : s.side === 'W' ? { x0: l.x0 - 3.4, z0: s.a - 0.6, x1: l.x0, z1: s.a + 6.6 } : { x0: l.x1, z0: s.a - 0.6, x1: l.x1 + 3.4, z1: s.a + 6.6 });
        const inShop = (r) => zones.some((z) => hit(r, z, 0));
        block.fences = block.fences || [];
        // (a railing closes a yard. With a building right behind it there is no yard: it would only stand before the doors, on the pavement.
        // How many metres of `r` have a wall closer than `d`)
        const walled = (r, alongX, d = 2.4) => lots.reduce((s, l) => s + (hit(r, l, d) ? Math.max(0, alongX ? Math.min(r.x1, l.x1) - Math.max(r.x0, l.x0) : Math.min(r.z1, l.z1) - Math.max(r.z0, l.z0)) : 0), 0);

        // Grades (70%) e muros (30%) ao longo da borda do quintal, com vãos de passagem.
        const edge = (alongX, fixed, inward, a0, a1) => {
            for (let s = a0 + 1.5; s < a1 - 4; ) {
                const len = 5 + rng() * 4, wall = rng() < 0.3, th = wall ? 0.5 : 0.3;
                const e = Math.min(s + len, a1 - 1.5);
                const lo = fixed + (inward > 0 ? 0 : -th), hi = lo + th;
                const r = alongX ? { x0: s, z0: lo, x1: e, z1: hi } : { x0: lo, z0: s, x1: hi, z1: e };
                if (rng() < 0.82 && !overlapsLot(r, 0.35) && !overlapsObs(r, 0.1) && !inShop(r) && walled(r, alongX) < (e - s) * 0.4) {
                    const f = Object.assign({}, r, { h: wall ? 1.7 : 1.5, vault: true, kind: wall ? 'wall' : 'fence' });
                    block.fences.push(f); this.obstacles.push(f); this.vaultables.push(f); near.push(f);
                }
                s = e + 3.5 + rng() * 2;
            }
        };
        const fences = block.biome !== 'favela' && !block.muros;      // (a favela é aberta: vielas sem grades; rua de casas: já tem os muros)
        if (fences) edge(true, fz0, 1, fx0, fx1);          // sul
        if (fences) edge(true, fz1, -1, fx0, fx1);         // norte
        if (fences) edge(false, fx0, 1, fz0, fz1);         // oeste
        if (fences) edge(false, fx1, -1, fz0, fz1);        // leste

        // Esconderijos: encostados nas paredes dos prédios (ou soltos, se não há prédio).
        const KINDS = { dumpster: [2.6, 1.3, 1.4], crate_big: [1.6, 1.6, 1.6], crate: [1.2, 1.2, 1.2], barrel: [1.0, 1.0, 1.1] };
        const order = ['dumpster', 'crate_big', 'barrel', 'crate'];
        const n = block.biome === 'industrial' ? 4 : (block.biome === 'residential' ? 3 : 2);
        for (let k = 0, placed = 0; k < 60 && placed < n; k++) {
            const kind = order[(placed + (rng() < 0.4 ? 1 : 0)) % order.length];
            let [w, d, h] = KINDS[kind];
            let x, z;
            if (lots.length) {
                const l = lots[Math.floor(rng() * lots.length)], side = Math.floor(rng() * 4);
                if (side >= 2) { const t = w; w = d; d = t; }                          // junto às paredes leste/oeste: no sentido da parede
                if (side === 0) { x = l.x0 + 1.5 + rng() * Math.max(0.1, l.x1 - l.x0 - 3); z = l.z0 - 0.7 - d / 2; }
                else if (side === 1) { x = l.x0 + 1.5 + rng() * Math.max(0.1, l.x1 - l.x0 - 3); z = l.z1 + 0.7 + d / 2; }
                else if (side === 2) { z = l.z0 + 1.5 + rng() * Math.max(0.1, l.z1 - l.z0 - 3); x = l.x0 - 0.7 - w / 2; }
                else { z = l.z0 + 1.5 + rng() * Math.max(0.1, l.z1 - l.z0 - 3); x = l.x1 + 0.7 + w / 2; }
            } else { x = fx0 + 2 + rng() * (fx1 - fx0 - 4); z = fz0 + 2 + rng() * (fz1 - fz0 - 4); }
            const r = { x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2 };
            if (r.x0 < fx0 + 0.8 || r.x1 > fx1 - 0.8 || r.z0 < fz0 + 0.8 || r.z1 > fz1 - 0.8) continue;
            if (overlapsLot(r, 0.45) || overlapsObs(r, 0.5) || inShop(r)) continue;
            const ob = Object.assign({}, r, { h, hide: true });
            this.obstacles.push(ob); near.push(ob);
            const spot = { x, z, w, d, h, kind };
            block.props.push(Object.assign({ type: 'hide' }, spot));
            this.hideSpots.push(spot);
            placed++;
        }
    },

    // Há algum sólido (círculo de raio r em x,z)? Usado para escolher onde pousar depois de um pulo.
    blockedAt(x, z, r = 0.45) {
        for (const o of this.obstaclesAround(x, z, r)) {
            const cx = Math.max(o.x0, Math.min(x, o.x1)), cz = Math.max(o.z0, Math.min(z, o.z1));
            if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r) return true;
        }
        return false;
    },

    // Grade/muro pulável mais próximo de (x, z) a menos de maxD (distância até o retângulo), ou null.
    // Todo pulável (vault: true) também é obstáculo: a busca usa a grade dos sólidos em vez de varrer todos os muros do mundo a cada
    // quadro (a dica de interação pergunta isto o tempo todo).
    nearestVault(x, z, maxD = 1.6) {
        if (!inWorld(x, z)) return null;
        let best = null, bd2 = maxD * maxD;
        for (const o of this.obstaclesAround(x, z, maxD)) {
            if (!o.vault) continue;
            const cx = Math.max(o.x0, Math.min(x, o.x1)), cz = Math.max(o.z0, Math.min(z, o.z1));
            const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
            if (d2 < bd2) { bd2 = d2; best = o; }
        }
        return best;
    },

    // Esconderijo (caçamba, caixote, latão) mais próximo de (x, z) a menos de maxD (distância até o retângulo), ou null. Os esconderijos
    // não mudam depois da construção: grade própria montada na 1ª consulta.
    nearestHideSpot(x, z, maxD = 2.3) {
        const S = this.CELL;
        if (!this._hideGrid) {
            this._hideGrid = new Map();
            for (const h of this.hideSpots) {
                for (let i = Math.floor((h.x - h.w / 2) / S); i <= Math.floor((h.x + h.w / 2) / S); i++) for (let j = Math.floor((h.z - h.d / 2) / S); j <= Math.floor((h.z + h.d / 2) / S); j++) {
                    const k = this._gridKey(i, j);
                    let c = this._hideGrid.get(k); if (!c) this._hideGrid.set(k, c = []); c.push(h);
                }
            }
        }
        if (!inWorld(x, z)) return null;
        let best = null, bd2 = maxD * maxD;
        for (let i = Math.floor((x - maxD) / S); i <= Math.floor((x + maxD) / S); i++) for (let j = Math.floor((z - maxD) / S); j <= Math.floor((z + maxD) / S); j++) {
            const c = this._hideGrid.get(this._gridKey(i, j)); if (!c) continue;
            for (const s of c) {
                const dx = Math.max(Math.abs(x - s.x) - s.w / 2, 0), dz = Math.max(Math.abs(z - s.z) - s.d / 2, 0), d2 = dx * dx + dz * dz;
                if (d2 < bd2) { bd2 = d2; best = s; }
            }
        }
        return best;
    },

    // Ponto de pouso do outro lado de `o` para quem está em (x, z), ou null se não há espaço livre.
    // allowWater: mureta de PONTE — o "outro lado" é o mar, alguns metros abaixo (só o jogador pula; a polícia não segue).
    vaultLanding(o, x, z, allowWater = false) {
        const thinX = (o.x1 - o.x0) <= (o.z1 - o.z0), off = o.bridgeRail ? 2.5 : 1.0;
        let lx, lz;
        if (thinX) { lz = Math.max(o.z0 + 0.3, Math.min(z, o.z1 - 0.3)); lx = x < (o.x0 + o.x1) / 2 ? o.x1 + off : o.x0 - off; }
        else { lx = Math.max(o.x0 + 0.3, Math.min(x, o.x1 - 0.3)); lz = z < (o.z0 + o.z1) / 2 ? o.z1 + off : o.z0 - off; }
        if (o.bridgeRail) return allowWater && !RoadPlan.onBridge(lx, lz) && MapGeo.waterDepthBelow(lx, lz) > 0 ? { x: lx, z: lz, water: true } : null;
        if (!this.isInside(lx, lz) || this.blockedAt(lx, lz, 0.5)) return null;
        return { x: lx, z: lz };
    },

    // Grade espacial dos sólidos (células de 24u) para consultas rápidas (sombra, colisão).
    _buildObstacleGrid() {
        this.CELL = 24;
        this._grid = new Map();
        // (i, j) podem ser negativos (o mundo grande se estende para os dois lados): chave sem colisão.
        this._gridKey = (i, j) => (i + 2048) * 4096 + (j + 2048);
        for (const o of this.obstacles) this._gridInsert(o);
    },

    _gridInsert(o) {
        const S = this.CELL;
        const i0 = Math.floor(o.x0 / S), i1 = Math.floor(o.x1 / S);
        const j0 = Math.floor(o.z0 / S), j1 = Math.floor(o.z1 / S);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
            const k = this._gridKey(i, j);
            let cell = this._grid.get(k);
            if (!cell) this._grid.set(k, cell = []);
            cell.push(o);
        }
    },

    // Acrescenta sólidos depois da construção (paredões do relevo, prédios de outros distritos...).
    addObstacles(list) {
        for (const o of list) { this.obstacles.push(o); this._gridInsert(o); }
    },

    // Sólidos na célula do ponto (x, z).
    obstaclesNear(x, z) {
        return this._grid.get(this._gridKey(Math.floor(x / this.CELL), Math.floor(z / this.CELL))) || [];
    },

    // Sólidos que podem tocar um círculo (x, z, r): as células que ele cobre.
    obstaclesAround(x, z, r) {
        if (!inWorld(x, z)) return [];
        const S = this.CELL, i0 = Math.floor((x - r) / S), i1 = Math.floor((x + r) / S), j0 = Math.floor((z - r) / S), j1 = Math.floor((z + r) / S);
        if (i0 === i1 && j0 === j1) return this._grid.get(this._gridKey(i0, j0)) || [];
        const out = [];
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const c = this._grid.get(this._gridKey(i, j)); if (c) for (const o of c) out.push(o); }
        return out;
    },

    // ----------------------------------------------------------------- nomes de rua
    // Nome de uma via: `edge` do RoadPlan.
    streetName(edge) { return edge.name || RoadPlan.CLASS[edge.cls].label; },

    // Cada POI: { type, name, x, z }. `type` é uma chave de PauseMenu.POI_TYPES (lanchonete, conveniencia, paynspray,
    // hospital, station…). Lojas futuras só chamam CityGrid.addPoi(...) e aparecem no mapa e na legenda.
    addPoi(poi) { this.pois.push(poi); return poi; },

    _buildPois() {
        this.pois = [];
        for (const b of this.blocks) {
            if (!b.landmark) continue;
            const l = b.lots.find((k) => k.landmark);
            const x = (l.x0 + l.x1) / 2, z = (l.z0 + l.z1) / 2;
            this.addPoi(b.landmark.kind === 'hospital' ? { type: 'hospital', name: 'Hospital Central', x, z } : { type: 'station', name: 'Delegacia Central', x, z });
        }
        for (const s of this.stations || []) this.addPoi({ type: 'gas', name: s.name, x: s.x, z: s.z });
        if (SafeHouse.placed) { const d = SafeHouse.doorWorld(); this.addPoi({ type: 'home', name: 'Safe house', x: d.x, z: d.z - 1.2 }); }
        // Lojas que aparecem no mapa (uma parte das lanchonetes, conveniências, boutiques e oficinas Pay n Pay).
        const count = {};
        for (const b of this.blocks) for (const l of b.lots) for (const s of l.shops || []) {
            const S = TileFactory.SHOPS[s.kind];
            if (!S.poi || (S.poi !== 'academia' && Pixel.hash(Math.round(l.x0), Math.round(l.z0), s.kind + 9) > 0.4)) continue;      // (academias: todas no mapa)
            const x = s.side === 'W' ? l.x0 - 0.5 : (s.side === 'E' ? l.x1 + 0.5 : s.a + 3), z = s.side === 'S' ? l.z0 - 0.5 : (s.side === 'N' ? l.z1 + 0.5 : s.a + 3);
            count[S.id] = (count[S.id] || 0) + 1;
            this.addPoi({ type: S.poi, name: S.name + ' ' + count[S.id], x, z });
        }
    },

    // ================================================================== orla
    // Calçadas de BORDA (lados de uma rua urbana sem quarteirão), calçadão/areia junto ao mar, guarda-sóis e palmeiras
    // (coastProps), lugares para deitar (beachSpots), entradas na água (shorePoints) e trilhas de corrida (jogPaths).
    // Vira dados para o mundo 3D e para quem se exercita na orla.
    _blocksNear(x, z) {
        if (!this._bh) {
            this._bh = new Map();
            const S = 64;
            for (const b of this.blocks) {
                const [x0, z0, x1, z1] = b.slab;
                for (let i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++) for (let j = Math.floor(z0 / S); j <= Math.floor(z1 / S); j++) {
                    const k = i * 4096 + j; let c = this._bh.get(k); if (!c) this._bh.set(k, c = []); c.push(b);
                }
            }
        }
        return this._bh.get(Math.floor(x / 64) * 4096 + Math.floor(z / 64)) || [];
    },
    _blockAtPoint(x, z) {
        for (const b of this._blocksNear(x, z)) {
            const s = b.slab;
            if (!(x >= s[0] - 4.5 && x <= s[2] + 4.5 && z >= s[1] - 4.5 && z <= s[3] + 4.5)) continue;
            if (b.poly && !RoadPlan.inPoly(b.poly, x, z) && RoadPlan.polyDist(b.poly, x, z) > 4.5) continue;
            return b;
        }
        return null;
    },

    // Sidewalk of the streets that border no block (the sea front, the end of the city, the countryside): one strip per stretch of urban
    // streets, continuous around the corners. A strip = { inner (the kerb), outer, n (away from the street), poly }, same indices.
    WALK_W: 4,
    // What there is beyond the kerb on a side of a street that borders no block (fwd: on the left of who goes from e.a to e.b): { w: width,
    // bike: [from, to] of the cycleway, in u from the kerb, or null, paving }. The avenue of the sea front has the cycleway and the promenade
    // of its section (road atlas); the Av. Marítima only the first, since its promenade is the one of the beach (Landmarks._beach); round
    // the Lagoa both are in the park (Lagoa.js). Posts, signs and bins stand in the SERVICE strip between the kerb and the cycleway, and
    // what does not fit in it, past the cycleway (besideKerb).
    SERVICE: 1.2,
    _walkOf({ e, fwd }) {
        const S = fwd ? e.sec.left : e.sec.right, wide = (kind) => (S.find((s) => s[0] === kind) || [kind, 0])[1], w = this.WALK_W;
        if (e.sec.id === 'lagoon') return { w, bike: null, paving: 'portuguesa' };
        if (e.sec.id !== 'coastal' || !wide('promenade')) return { w, bike: null, paving: 'cimento' };
        const bike = [this.SERVICE, this.SERVICE + wide('cycleway')];
        return e.street === 'am' ? { w, bike, paving: 'portuguesa' } : { w: wide('cycleway') + wide('promenade'), bike, paving: 'ipanema' };
    },
    // How far from the kerb a thing that wants to stand at `d` may (d plus or minus `r`), on a side of a street: clear of the cycleway.
    besideKerb(e, fwd, d, r) {
        const { bike } = this._walkOf({ e, fwd });
        return bike && d + r > bike[0] ? bike[1] + 0.3 + r : d;
    },
    // Is (x, z) on the sidewalk of a street that borders no block (perimeterStrips) or on the promenade of the beach, or closer than `m` to it?
    onEdgeWalk(x, z, m = 0) {
        const S = 16, key = (i, j) => i * 65536 + j;
        if (!this._walkCells) {
            this._walkCells = new Map();
            const beach = typeof Landmarks !== 'undefined' && Landmarks.beach ? Landmarks.beach.strips : [];
            for (const { inner, outer } of this.perimeterStrips.concat(beach)) for (let k = 0; k + 1 < inner.length; k++) {
                const piece = [inner[k], inner[k + 1], outer[k + 1], outer[k]], [x0, z0, x1, z1] = PolyKit.box(piece);
                for (let i = Math.floor(x0 / S); i <= Math.floor(x1 / S); i++) for (let j = Math.floor(z0 / S); j <= Math.floor(z1 / S); j++) {
                    const cell = this._walkCells.get(key(i, j));
                    if (cell) cell.push(piece); else this._walkCells.set(key(i, j), [piece]);
                }
            }
        }
        for (let i = Math.floor((x - m) / S); i <= Math.floor((x + m) / S); i++) for (let j = Math.floor((z - m) / S); j <= Math.floor((z + m) / S); j++) {
            const cell = this._walkCells.get(key(i, j));
            if (cell && cell.some((piece) => RoadPlan.inPoly(piece, x, z) || m > 0 && RoadPlan.polyDist(piece, x, z) < m)) return true;
        }
        return false;
    },
    _edgeWalks() {
        this._walkCells = null;
        const out = [], NARROW = 0.4;                                      // (u of width lost or gained per u of kerb)
        for (const f of this.openFaces) {
            const H = f.half, N = H.length, urban = H.map((h) => this.URBAN_CLS.has(h.e.cls) && !h.e.layer), runs = [];
            if (urban.every(Boolean)) runs.push([H, true]);
            else for (let i = 0; i < N; i++) {
                if (!urban[i] || urban[(i + N - 1) % N]) continue;
                const R = [];
                for (let k = i; urban[k % N]; k++) R.push(H[k % N]);
                runs.push([R, false]);
            }
            for (const [R, closed] of runs) {
                const line = closed ? this._roundEnds(this._kerbLine(R, true), R, true) : this._openKerb(H, R), sides = R.map((h) => ({ e: h.e, walk: this._walkOf(h) }));
                const Q = PolyKit.sample(PolyKit.round(PolyKit.tidy(line, 0.05, 0), Math.max(...sides.map((s) => s.walk.w)) + 1.5, Config.city.cornerRadius, closed, this.cornerCuts), 3, closed);
                const near = (q) => sides.reduce((best, s) => { const d = RoadPlan.project(s.e, q.x, q.z).d - s.e.w / 2; return d < best.d ? { d, walk: s.walk } : best; }, { d: Infinity, walk: null }).walk;
                const walks = Q.map(near);
                // (how wide it can be at each point: it narrows next to the water or to another street rather than stop. 0: no room)
                const free = Q.map((q, i) => [1, 0.75, 0.5].map((k) => k * walks[i].w).find((w) => {
                    const at = (d) => [q.x + q.nx * d, q.z + q.nz * d], [mx, mz] = at(w / 2), [ox, oz] = at(w - 0.5);
                    return WorldMap.isLand(mx, mz) && WorldMap.isLand(ox, oz) && !RoadPlan.onPavement(mx, mz, -0.45) && !RoadPlan.onPavement(ox, oz, -0.45) && !this._blockAtPoint(mx, mz);
                }) || 0);
                // (and it narrows little by little: a promenade does not end in a step)
                const slim = (i, j) => { if (free[i] && free[j] && (closed || Math.abs(i - j) === 1)) free[i] = Math.min(free[i], free[j] + NARROW * hypot(Q[i].x - Q[j].x, Q[i].z - Q[j].z)); };
                for (let lap = 0; lap < 2; lap++) { for (let i = 0; i < Q.length; i++) slim(i, (i + Q.length - 1) % Q.length); for (let i = Q.length - 1; i >= 0; i--) slim(i, (i + 1) % Q.length); }
                const start = closed ? Math.max(0, free.indexOf(0)) : 0, whole = closed && free.every(Boolean);
                let run = null;
                const flush = () => {
                    if (run && run.inner.length >= 3) {
                        this._unfold(run.outer);
                        run.bike = run.bike.map((bike, i) => (bike && hypot(run.outer[i][0] - run.inner[i][0], run.outer[i][1] - run.inner[i][1]) > bike[1] ? bike : null));
                        out.push(run);
                    }
                    run = null;
                };
                for (let k = 0; k < Q.length + (whole ? 1 : 0); k++) {
                    const i = (start + k) % Q.length, q = Q[i];
                    if (!free[i]) { flush(); continue; }
                    if (!run) run = { inner: [], outer: [], n: [], bike: [], paving: [] };
                    const l = hypot(q.nx, q.nz) || 1, { bike, paving } = walks[i];
                    run.bike.push(bike); run.paving.push('sidewalk_' + paving);
                    run.inner.push([q.x, q.z]); run.outer.push([q.x + q.nx * free[i], q.z + q.nz * free[i]]); run.n.push([q.nx / l, q.nz / l]);
                }
                flush();
            }
        }
        for (const st of out) st.poly = PolyKit.ccw(st.inner.concat(st.outer.slice().reverse()));
        return out;
    },
    // The far line of a strip where it crosses itself (the inside of a tight corner): the points of the loop go to the place where it does.
    _unfold(L, reach = 16) {
        for (let i = 0; i + 1 < L.length; i++) for (let j = Math.min(L.length - 2, i + reach); j > i + 1; j--) {
            const X = PolyKit.cross(L[i], L[i + 1], L[j], L[j + 1]);
            if (!X) continue;
            for (let k = i + 1; k <= j; k++) L[k] = [X.x, X.z];
            break;
        }
    },

    // Kerb of the sides R of an open face (its sides: H). At a roundabout it goes on along the disc up to the next arm, whatever that arm is;
    // at a bridge, up to the sidewalk of the deck.
    BRIDGE_WALK: 3,
    _openKerb(H, R) {
        const N = H.length, i = H.indexOf(R[0]), prev = H[(i + N - 1) % N], next = H[(i + R.length) % N], from = R[0].n, to = next.n;
        const bridge = (h) => h.e.cls === 'bridge', side = (h) => (bridge(h) ? { n: h.n, fwd: h.fwd, e: { pts: h.e.pts, w: h.e.w + 2 * this.BRIDGE_WALK } } : h);
        const L = [...(from.round || bridge(prev) ? [side(prev)] : []), ...R, ...(to.round || bridge(next) ? [side(next)] : [])];
        const line = this._roundEnds(this._kerbLine(L, false), L, false), near = (n) => (p) => hypot(p[0] - n.x, p[1] - n.z) < n.round.R + 1e-3;
        if (from.round) line.splice(0, Math.max(0, line.findIndex(near(from)))); else if (bridge(prev)) line.shift();
        if (to.round) while (line.length > 1 && !near(to)(line[line.length - 1])) line.pop(); else if (bridge(next)) line.pop();
        return line;
    },

    // THE ENDS OF THE BRIDGES. e.walk = [[left, right] at a, [left, right] at b]: metres from the node to where each sidewalk of the deck
    // starts (sides seen from a to b): past the shore street, which may cross at a slant, or past the disc of the roundabout. The corner
    // between that, the kerb and the end of the strip of the shore is paved too: bridgeCorners = [{ poly, kerb: its side on the street }].
    _bridgeHeads() {
        this.bridgeCorners = [];
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'bridge') continue;
            const hw = e.w / 2, ow = hw + this.BRIDGE_WALK;
            e.walk = [e.a, e.b].map((n, end) => [1, -1].map((left) => {
                const cut = end ? e.cutB : e.cutA, t = RoadPlan.at(e, end ? e.len : 0), k = end ? -1 : 1, ux = t.tx * k, uz = t.tz * k, lx = -t.tz * left, lz = t.tx * left;
                const at = (d, l) => [n.x + ux * d + lx * l, n.z + uz * d + lz * l], rel = (p) => [(p[0] - n.x) * ux + (p[1] - n.z) * uz, (p[0] - n.x) * lx + (p[1] - n.z) * lz];
                const street = (p) => (n.round ? hypot(p[0] - n.x, p[1] - n.z) < n.round.R : n.arms.some((a) => a.e !== e && RoadPlan._ptsWithin(a.e.pts, p[0], p[1], a.e.w / 2)));
                const kerb = (l) => { let d = cut + 8; while (d > 0 && !street(at(d, l))) d -= 0.05; return d; };
                const edge = [0, 1, 2, 3, 4, 5, 6].map((q) => { const l = hw + this.BRIDGE_WALK * q / 6; return [kerb(l), l]; }), start = Math.max(cut, ...edge.map((p) => p[0]));
                const corner = at(...edge[6]), P = edge.slice();
                let strip = null, best = 5;
                for (const st of this.perimeterStrips) for (const i of [0, st.inner.length - 1]) { const d = hypot(st.inner[i][0] - corner[0], st.inner[i][1] - corner[1]); if (d < best) { best = d; strip = [rel(st.inner[i]), rel(st.outer[i])]; } }
                if (strip && strip[1][1] > ow + 0.05) P.push(...(best > 0.1 ? strip : strip.slice(1)), [strip[1][0], ow]);
                P.push([start, ow], [start, hw]);
                const Q = PolyKit.tidy(P.map((p) => at(...p))), kerbSide = edge.map((p) => at(...p)), area = PolyKit.area(Q);
                if (Q.length > 2 && Math.abs(area) > 0.3) this.bridgeCorners.push(area > 0 ? { poly: Q, kerb: kerbSide } : { poly: Q.reverse(), kerb: kerbSide.reverse() });
                return start;
            }));
        }
    },

    _fillCoast() {
        this.coastProps = []; this.beachSpots = []; this.shorePoints = []; this.jogPaths = [];
        const rng = Pixel.rng(8080);
        // Calçadas de borda que dão para o mar: guarda-sóis, palmeiras, lugares para deitar, entradas na água e a trilha de corrida
        // (polilinha pelo meio da calçada).
        for (const st of this.perimeterStrips) {
            const N = st.inner.length, out = (i, t) => ({ x: st.outer[i][0] + st.n[i][0] * t, z: st.outer[i][1] + st.n[i][1] * t });
            const water = (i) => { let t = 1; while (t < 130 && WorldMap.isLand(out(i, t).x, out(i, t).z)) t += 2; return t < 130 ? t : -1; };
            if (water(N >> 1) < 0) continue;
            for (let i = 2 + Math.floor(rng() * 3); i < N - 2; i += 5 + Math.floor(rng() * 3)) {                    // guarda-sóis (a cada ~15–21 u)
                const w = water(i); if (w < 0) continue;
                const lo = Math.max(5.5, w - 34), t = lo + rng() * Math.max(0, w - 6 - lo), u = out(i, t);
                if (WorldMap.biomeAt(u.x, u.z) !== WorldMap.B.SAND) continue;
                this.coastProps.push({ type: 'prop', kind: 'umbrella', x: u.x, z: u.z, s: 1, seed: Math.floor(rng() * 1000) });
                const tx = -st.n[i][1], tz = st.n[i][0], hd = Math.atan2(tx, tz);
                for (const sd of [-1, 1]) this.beachSpots.push({ x: u.x + tx * sd * 2.1 + st.n[i][0] * 1.5, z: u.z + tz * sd * 2.1 + st.n[i][1] * 1.5, h: rng() < 0.5 ? hd : hd + Math.PI, taken: false });
            }
            for (let i = 2 + Math.floor(rng() * 3); i < N - 2; i += 4 + Math.floor(rng() * 2)) {                    // palmeiras junto ao calçadão
                const u = out(i, 1.4 + rng() * 1.6);
                this.coastProps.push({ type: 'tree', kind: 'palm', x: u.x, z: u.z, s: 0.9 + rng() * 0.4, seed: Math.floor(rng() * 1000) });
            }
            for (let i = 2; i < N - 2; i += 3) {                                                                      // entradas na água
                const w = water(i); if (w < 0) continue;
                const u = out(i, w - 1.2);
                this.shorePoints.push({ x: u.x, z: u.z, nx: st.n[i][0], nz: st.n[i][1] });
            }
            const middle = (i) => { const w = hypot(st.outer[i][0] - st.inner[i][0], st.outer[i][1] - st.inner[i][1]); return st.bike[i] ? Math.max(w / 2, st.bike[i][1] + 1.2) : w / 2; };      // (on the promenade, not on the cycleway)
            const pts = st.inner.map((p, i) => [p[0] + st.n[i][0] * middle(i), p[1] + st.n[i][1] * middle(i)]), cum = [0];
            for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
            if (cum[cum.length - 1] > 60) this._jogFree = (this._jogFree || []).concat([{ pts, cum, len: cum[cum.length - 1] }]);
        }
        this.jogPaths.push(...(this._jogFree || [])); this._jogFree = null;
    },

    // Lugar vago para deitar na areia (marca como ocupado) ou null.
    beachSpot(near = null) {
        const free = this.beachSpots.filter((p) => !p.taken && (!near || hypot(p.x - near.x, p.z - near.z) < 320));
        if (!free.length) return null;
        const p = free[Math.floor(Math.random() * free.length)];
        p.taken = true;
        return p;
    },

    // Ponto de entrada na água aleatório: { x, z, nx, nz } (n = para onde fica o mar). `near`: { x, z } prefere o mais perto dele.
    shorePoint(near = null, max = 220) {
        if (!this.shorePoints.length) return null;
        if (!near) return this.shorePoints[Math.floor(Math.random() * this.shorePoints.length)];
        const c = this.shorePoints.filter((p) => hypot(p.x - near.x, p.z - near.z) < max);
        return (c.length ? c : this.shorePoints)[Math.floor(Math.random() * (c.length || this.shorePoints.length))];
    },

    // Trilha de corrida: ponto no parâmetro u (0..len) de um jogPath, e o u mais próximo de (x, z).
    // (trilha reta: { v, c, start, end }; ao longo de via curva: { pts, cum } — polilinha)
    jogAt(path, u) {
        u = Math.max(0, Math.min(path.len, u));
        if (path.pts) { const q = RoadPlan.at({ pts: path.pts, cum: path.cum, len: path.len }, u); return { x: q.x, z: q.z }; }
        return path.v ? { x: path.c, z: path.start + u } : { x: path.start + u, z: path.c };
    },
    jogNear(x, z, max = 400) {
        let best = null, bd = max;
        for (const j of this.jogPaths) {
            if (j.pts) { const q = RoadPlan._projPts(j.pts, j.cum, x, z); if (q.d < bd) { bd = q.d; best = { path: j, u: q.s }; } continue; }
            const u = Math.max(0, Math.min(j.len, (j.v ? z : x) - j.start)), p = this.jogAt(j, u), d = hypot(p.x - x, p.z - z);
            if (d < bd) { bd = d; best = { path: j, u }; }
        }
        return best;
    },

    // ============================================================ andável a pé
    // Para a navegação em grade (core/navigation.js): `urbanRects` = áreas onde só se anda pelo que `walkRects` declara
    // (calçadas, faixas de pedestres, praças/parques, calçadas de borda, pontes); fora delas vale o terreno do WorldMap.
    _collectWalk() {
        const W = [];
        this.urbanRects = this.urbanBoxes.slice();
        const WP = this.walkPolys = [];                                                    // andáveis que não são retângulos (polígonos)
        for (const b of this.blocks) {
            const [x0, z0, x1, z1] = b.slab, [fx0, fz0, fx1, fz1] = b.foot;
            if (b.organic || b.biome === 'verge') continue;                                 // favela: as células dela entram abaixo (becos, quintais); canteiro da via expressa: ninguém anda
            if (b.poly) { WP.push(b.poly); continue; }                                      // quarteirão em polígono: a laje toda (os prédios saem como sólidos)
            if (b.open) { W.push([x0, z0, x1, z1]); continue; }                             // parque/mata/praia: tudo andável
            W.push([x0, z0, x1, fz0], [x0, fz1, x1, z1], [x0, fz0, fx0, fz1], [fx1, fz0, x1, fz1]);   // anel de calçada
        }
        this.cornerCarves = [];                                                           // cantos arredondados: o que sobra fora do arco não é calçada
        for (const b of this.blocks) if (b.r > 0.5) { const [x0, z0, x1, z1] = b.slab; for (const [kx, kz, sx, sz] of [[x0, z0, 1, 1], [x1, z0, -1, 1], [x1, z1, -1, -1], [x0, z1, 1, -1]]) this.cornerCarves.push({ kx, kz, sx, sz, r: b.r }); }
        for (const f of (typeof Favelas !== 'undefined' ? Favelas.built : [])) for (const r of f.walkRects) W.push(r.slice(0, 4));       // (os barracos saem como sólidos)
        for (const st of this.perimeterStrips || []) WP.push(st.poly);
        WP.push(...this.slivers, ...this.bridgeCorners.map((c) => c.poly));
        // pista das vias livres urbanas: fora da malha a pé (o lado sem quarteirão ficava com o terreno por baixo, andável) — as faixas de
        // pedestres, que entram depois, continuam andáveis
        this.navRoadPolys = [];
        for (const e of RoadPlan.edges) if (e.free && this.URBAN_CLS.has(e.cls)) this.navRoadPolys.push(this._offsetLine(e.pts, e.w / 2).concat(this._offsetLine(e.pts, -e.w / 2).reverse()));
        for (const n of RoadPlan.nodes) if (n.round) { const R = n.round; this.urbanRects.push([R.cx - R.R, R.cz - R.R, R.cx + R.R, R.cz + R.R]); }      // rotatória: pista (a ilha não é caminho)
        for (const cw of this.crosswalks) {                                                // faixas: avançam 0,7 u em cada calçada
            if (cw.axis === 'o') {
                const L = cw.hl + 0.7, D = cw.hd, P = (a, b) => [cw.cx + cw.ux * a + cw.dx * b, cw.cz + cw.uz * a + cw.dz * b];
                WP.push([P(-L, -D), P(L, -D), P(L, D), P(-L, D)]);
            } else if (cw.axis === 'x') W.push([cw.x0 - 0.7, cw.z0, cw.x1 + 0.7, cw.z1]); else W.push([cw.x0, cw.z0 - 0.7, cw.x1, cw.z1 + 0.7]);
        }
        // Pontes: calçadas dos dois lados (3 u) — dá para atravessar a pé (a partir da borda da rotatória, se houver).
        for (const e of RoadPlan.edges) {
            if (e.cls !== 'bridge') continue;
            let x0 = Math.min(e.a.x, e.b.x), x1 = Math.max(e.a.x, e.b.x), z0 = Math.min(e.a.z, e.b.z), z1 = Math.max(e.a.z, e.b.z);
            const hw = e.w / 2;
            if (!e.v && e.a.round) x0 = e.a.x + e.a.hwNS;
            if (!e.v && e.b.round) x1 = e.b.x - e.b.hwNS;
            if (e.v) { W.push([x0 - hw - 3, z0, x0 - hw, z1], [x0 + hw, z0, x0 + hw + 3, z1]); }
            else { W.push([x0, z0 - hw - 3, x1, z0 - hw], [x0, z0 + hw, x1, z0 + hw + 3]); }
            this.urbanRects.push(e.v ? [x0 - hw - 3, z0, x0 + hw + 3, z1] : [x0, z0 - hw - 3, x1, z0 + hw + 3]);
        }
        this.walkRects = W;
    },

    // ===================================================================== consultas
    // Centro: cruzamento de ruas mais central (bom ponto de nascimento).
    center() { return new BABYLON.Vector3(0, 0, 0); },

    // Onde o jogo começa: dentro da safe house (acordando ao lado da cama); sem ela, no centro da cidade.
    startPos() {
        const s = SafeHouse.spawnWorld();
        return s ? new BABYLON.Vector3(s.x, 0, s.z) : this.center();
    },

    // Ponto aleatório numa área ANDÁVEL (calçada de um quarteirão, ou o miolo de parque/praia/mata) da cidade.
    // `near` = { x, z, r }: só quarteirões a até r u dali (o mundo é grande).
    randomWalkablePoint(near = null) {
        let list = this.blocks;
        if (near) { const f = this.blocks.filter((b) => hypot((b.slab[0] + b.slab[2]) / 2 - near.x, (b.slab[1] + b.slab[3]) / 2 - near.z) < near.r); if (f.length) list = f; }
        const blk = list[Math.floor(Math.random() * list.length)];
        const [x0, z0, x1, z1] = blk.slab;
        const r = Math.random;
        if (blk.organic) {                                                                  // favela: um ponto de beco do ladrilho
            const F = Favelas.byId(blk.faction) || FavelaPlan, p = F.randomAlleyPoint(r, (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1) || F.randomAlleyPoint(r);
            if (p) return new BABYLON.Vector3(p.x, 0, p.z);
        }
        if (blk.poly) {                                                                     // em polígono: a calçada (ou o miolo, se aberto)
            for (let t = 0; t < 30; t++) {
                const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
                if (RoadPlan.inPoly(blk.poly, x, z) && RoadPlan.polyDist(blk.poly, x, z) > 0.5 && (blk.open || !blk.footPoly || !RoadPlan.inPoly(blk.footPoly, x, z))) return new BABYLON.Vector3(x, 0, z);
            }
            const c = this._areaCentroid(blk.poly); return new BABYLON.Vector3(c[0], 0, c[1]);
        }
        if (blk.open) {
            return new BABYLON.Vector3(x0 + 2 + r() * Math.max(0.1, x1 - x0 - 4), 0, z0 + 2 + r() * Math.max(0.1, z1 - z0 - 4));
        }
        // Anel de calçada: escolhe uma das 4 faixas (sul, norte, oeste, leste) e um ponto nela.
        const [fx0, fz0, fx1, fz1] = blk.foot;
        const inset = 0.5;
        switch (Math.floor(r() * 4)) {
            case 0: return new BABYLON.Vector3(x0 + inset + r() * Math.max(0.1, x1 - x0 - 2 * inset), 0, z0 + inset + r() * Math.max(0.1, fz0 - z0 - 2 * inset));
            case 1: return new BABYLON.Vector3(x0 + inset + r() * Math.max(0.1, x1 - x0 - 2 * inset), 0, fz1 + inset + r() * Math.max(0.1, z1 - fz1 - 2 * inset));
            case 2: return new BABYLON.Vector3(x0 + inset + r() * Math.max(0.1, fx0 - x0 - 2 * inset), 0, z0 + inset + r() * Math.max(0.1, z1 - z0 - 2 * inset));
            default: return new BABYLON.Vector3(fx1 + inset + r() * Math.max(0.1, x1 - fx1 - 2 * inset), 0, z0 + inset + r() * Math.max(0.1, z1 - z0 - 2 * inset));
        }
    },

    // Em terra firme (qualquer lugar do mundo)?
    isInside(x, z) { return WorldMap.isLand(x, z); },
};

// Config, Pixel, WorldMap (terra/água) e RoadPlan já carregaram (ordem dos <script>). Na página do jogo a geração espera a tela do
// estúdio (window.DEFER_WORLD: main.js, passo a passo); fora dela, roda aqui: cidade → relevo (depende do que a cidade ocupa) → orla.
if (!window.DEFER_WORLD) { CityGrid.build(); WorldMap.buildTerrain(); CityGrid.finish(); }
