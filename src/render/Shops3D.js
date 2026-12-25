// ============================================================================
// Shops3D — as VITRINES DAS LOJAS em polígonos, no lugar do atlas pintado (hd_shops + hd_shops_e: 1800 × 864 cada, ~16 MB de vídeo).
// `?lojas=2d` volta ao atlas.
//
// Cada loja (CityGrid._addShops: 6 u de parede no térreo, num dos lados do lote) ganha uma FRENTE DE LOJA de verdade, saliente da
// parede. O LETREIRO é uma caixa de luz na cor da loja, com a moldura, o ÍCONE e o NOME escritos. Three kinds of front, as on a shopping
// street of Rio (LOOK):
//   open      snack bar, botequim, bakery, juice bar, corner shop: no glass at all, tiled pillars and the roller shutter wound up above
//   window    pharmacy, clothes, bank, restaurant: granite below two panes in aluminium, a glass door in the middle
//   shutter   the workshop (Pay n Pay): the roller shutter down, the light of the workshop escaping under it
// THE ROOM behind an open front or a pane is a single quad: its material walks the ray of each pixel into a box of 5.4 × 2.5 × 3.4 u and
// draws what it meets there: tiled walls, shelves, counter, menu, lamps, somebody behind the counter. Depth without geometry (before, a
// flat back wall and some two hundred little boxes per shop).
//
// Quatro lotes no WorldBuilder (pedaços do mapa, como o resto):
//   shop3      as peças sólidas (cor no vértice). O ALFA do vértice é o código da LUZ DA NOITE (1 = nenhuma; menos = acende, ShopGlow):
//              a caixa do letreiro e a fresta do portão brilham quando escurece.
//   shoproom   the rooms: colour = the walls, alpha = what is sold (ROOMS), u = metres along the front + 8 × a number of the shop
//   shopglass  os vidros (mistura pelo alfa do vértice: o reflexo do céu em cima, mais transparente embaixo, e o brilho do sol)
//   shoptext   o nome e o ícone: um quad por loja sobre o letreiro, do atlas SÓ DE TEXTO (luminância + alfa, 512 × 1024 = 16 linhas de
//              64 px, ~1 MB com mipmaps) — o texto é branco (a cor vem do vértice) e acende à noite (ShopGlow).
// ============================================================================

const Shops3D = {
    get on() {
        if (typeof location !== 'undefined' && /[?&]lojas=2d\b/.test(location.search)) return false;
        return !!(typeof Config !== 'undefined' && Config.art && Config.art.shopPoly !== false);
    },
    W: 512, ROW: 64,
    Y0: 0.2,                         // u: a altura da calçada (o pé da frente de loja)
    stats: null,
    // What the front of each shop looks like: front (above), room (ROOMS), wall = its cladding, signs = [box, letters], one per shop.
    ROOMS: { counter: 0, shelves: 1, clothes: 2, tables: 3, hall: 4 },
    LOOK: {
        lanchonete: { front: 'open', room: 'counter', wall: '#d6cfc0', signs: [['#a8473d', '#f4efe4'], ['#cfae4a', '#6f2a22'], ['#e2ddd0', '#9c3d33']] },
        conveniencia: { front: 'open', room: 'shelves', wall: '#d3d3cc', signs: [['#3f7259', '#f2f1ea'], ['#e2e0d8', '#35664d'], ['#a84a3f', '#f4efe4']] },
        farmacia: { front: 'window', room: 'shelves', wall: '#dcdedb', signs: [['#37736d', '#f3f5f2'], ['#e4e6e2', '#2f716a'], ['#a5483f', '#f5f2ea']] },
        roupas: { front: 'window', room: 'clothes', wall: '#cfc8bd', signs: [['#2f2d2c', '#e6dfd0'], ['#d8cfc0', '#3b332d'], ['#7d5862', '#f2ebe2']] },
        banco: { front: 'window', room: 'hall', wall: '#bcc0c4', signs: [['#365478', '#eef1f4'], ['#a34a40', '#f5f1ea'], ['#c08a45', '#26303f']] },
        bar: { front: 'open', room: 'counter', wall: '#cdbf9f', signs: [['#cbb255', '#6f2d25'], ['#e2dccf', '#7e372d'], ['#57402f', '#e2cfa2']] },
        padaria: { front: 'open', room: 'counter', wall: '#d8c9ab', signs: [['#83593a', '#f0e4ca'], ['#e0d7c2', '#76492b'], ['#b58443', '#fbf6ea']] },
        celular: { front: 'window', room: 'shelves', wall: '#c3c7c9', signs: [['#376a7c', '#eef4f5'], ['#e3e4e2', '#355c80'], ['#5f4c74', '#f1ecf4']] },
        oficina: { front: 'shutter', room: 'hall', wall: '#6a6e74', signs: [['#c4a546', '#26241f']] },
        armas: { front: 'window', room: 'shelves', wall: '#6b6d64', signs: [['#4a5140', '#e6e0d0']] },
        pizzaria: { front: 'open', room: 'counter', wall: '#cbb596', signs: [['#96413a', '#f5efe2'], ['#e2dbcc', '#94403a'], ['#47604a', '#f3efe2']] },
        saladas: { front: 'open', room: 'counter', wall: '#d5d8c6', signs: [['#547a50', '#f4f3e8'], ['#c78d48', '#fbf6ea'], ['#e2e3d6', '#4f774c']] },
        italiano: { front: 'window', room: 'tables', wall: '#5b4a42', signs: [['#653034', '#eadfc6'], ['#333c36', '#e2d9c0']] },
        japones: { front: 'window', room: 'tables', wall: '#4b4a44', signs: [['#272a28', '#e2d9c6'], ['#87403a', '#f4efe4']] },
        bocafumo: { front: 'window', room: 'hall', wall: '#5a5048', signs: [['#2a2a2a', '#dcdcd6']] },
        academia: { front: 'window', room: 'hall', wall: '#5b5f64', signs: [['#b56a3c', '#fbf5ea'], ['#2b2d30', '#d8b04a']] },
    },
    _UV0: [[0, 0], [0, 0], [0, 0], [0, 0]],

    // hash inteiro (o mesmo das fachadas): sorteios estáveis por loja
    _h(a, b, c) { return (((a * 37 + b * 101 + c * 59 + a * b * 13 + a * a * 7 + c * b * 3) % 97) + 97) % 97 / 97; },

    // ------------------------------------------------------------------ o atlas de texto
    // Linha k = a loja TileFactory.SHOPS[k]: o ícone no círculo à esquerda e o nome centrado no resto, brancos, com a sombra preta
    // (luminância 0) embaixo. Guardado como luminância + alfa.
    textAtlas(scene) {
        if (this._tex && this._tex.getScene() === scene) return this._tex;
        const W = this.W, R = this.ROW, S = TileFactory.SHOPS, H = 1024, cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const g = cv.getContext('2d');
        g.clearRect(0, 0, W, H);
        S.forEach((sh, k) => {
            const oy = k * R, cy = oy + R / 2;
            // o selo do ícone: o círculo (meio-tom) e o desenho branco dentro
            g.save(); g.translate(36, cy);
            g.fillStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.arc(1.5, 2, 25, 0, Math.PI * 2); g.fill();
            g.fillStyle = 'rgb(150,150,150)'; g.beginPath(); g.arc(0, 0, 25, 0, Math.PI * 2); g.fill();
            g.fillStyle = 'rgb(255,255,255)'; g.beginPath(); g.arc(0, 0, 21, 0, Math.PI * 2); g.fill();
            g.translate(-15, -15); g.scale(3, 3);
            this._icon(g, sh.icon);
            g.restore();
            // o nome: o maior que couber (negrito), com a sombra
            const avail = W - 84 - 14;
            let fs = 40;
            g.font = `800 ${fs}px Outfit, "Arial Black", Arial, sans-serif`;
            const tw = g.measureText(sh.name).width;
            if (tw > avail) fs = Math.max(16, Math.floor(fs * avail / tw));
            g.font = `800 ${fs}px Outfit, "Arial Black", Arial, sans-serif`;
            g.textAlign = 'center'; g.textBaseline = 'middle';
            const tx = 84 + avail / 2;
            g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillText(sh.name, tx + 2, cy + 3);
            g.fillStyle = '#ffffff'; g.fillText(sh.name, tx, cy + 1);
        });
        const img = g.getImageData(0, 0, W, H).data, D = new Uint8Array(W * H * 2);
        for (let i = 0, j = 0; i < img.length; i += 4, j += 2) { D[j] = img[i]; D[j + 1] = img[i + 3]; }
        cv.width = cv.height = 0;
        const t = new BABYLON.RawTexture(D, W, H, GfxBackend.format(BABYLON.Constants.TEXTUREFORMAT_LUMINANCE_ALPHA), scene, true, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
        t.name = 'shopText'; t.wrapU = t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE; t.hasAlpha = true; t.anisotropicFilteringLevel = 8;
        return (this._tex = t);
    },
    // Os ícones (o mesmo desenho do letreiro pintado), num quadro 10 × 10: branco; as partes internas em cinza (o vértice tinge).
    _icon(g, icon) {
        const W = '#000', S = 'rgb(120,120,120)';
        const R = (x, y, w, h, c = W) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
        const D = (x, y, r, c = W) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
        const E = (x, y, rx, ry, a, c = W) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, Math.PI * 2); g.fill(); };
        // (ícone ESCURO no selo branco: o letreiro é colorido, o selo é claro e o desenho sai na cor escura)
        if (icon === 'cross') { R(3.2, 0, 3.6, 10); R(0, 3.2, 10, 3.6); }
        else if (icon === 'cup') { R(0.5, 1.5, 7.5, 7.5); R(7.8, 3, 2.2, 3.5); R(1.5, 2.5, 5.5, 2, S); }
        else if (icon === 'cart') { R(0, 1, 10, 1); R(1, 3, 8, 4); D(2.2, 9, 1.1); D(7.8, 9, 1.1); }
        else if (icon === 'shirt') { R(2, 0, 6, 3); R(0, 2, 10, 3); R(2, 4.5, 6, 5); }
        else if (icon === 'coin') { D(5, 5, 5); D(5, 5, 3.4, S); }
        else if (icon === 'phone') { R(2, 0, 6, 10); R(3, 1, 4, 7, S); }
        else if (icon === 'wrench') { R(0, 4, 10, 2); R(7, 1, 3, 8); }
        else if (icon === 'gun') { R(0, 2, 10, 3); R(1, 4.5, 3, 4.5); }
        else if (icon === 'pizza') { D(5, 5, 5); D(4, 4, 1, S); D(7, 7, 1, S); D(3, 7, 0.8, S); }
        else if (icon === 'leaf') { E(5, 5, 2.4, 4.6, 0.5); R(4.6, 6, 0.8, 4); }
        else if (icon === 'fork') { R(1, 0, 1, 9); R(4, 0, 1, 9); R(7, 0, 2, 9); R(0, 0, 9, 3); }
        else if (icon === 'fish') { E(4, 5, 4, 2.6, 0); R(7, 3, 3, 4); }
        else if (icon === 'smoke') { D(5, 5, 4, S); D(5, 4, 2); }
        else if (icon === 'dumbbell') { R(0, 2, 2, 6); R(2, 3, 1, 4); R(3, 4, 4, 2); R(7, 3, 1, 4); R(8, 2, 2, 6); }
        else D(5, 5, 4);
    },

    // ------------------------------------------------------------------ materiais
    // { solid, glass, text, room } — o sólido e o texto acendem à noite pelo alfa do vértice (ShopGlow); the rooms have their own light (ShopRoom).
    materials(scene) {
        const solid = new BABYLON.StandardMaterial('shop3', scene);
        solid.specularColor = new BABYLON.Color3(0.12, 0.12, 0.12); solid.specularPower = 24;
        this._glow(solid);
        const glass = new BABYLON.StandardMaterial('shopGlass', scene);
        glass.specularColor = new BABYLON.Color3(0.9, 0.9, 0.9); glass.specularPower = 96;
        glass.emissiveColor = new BABYLON.Color3(0.05, 0.06, 0.07);
        glass.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND; glass.backFaceCulling = false;
        const text = new BABYLON.StandardMaterial('shopText', scene);
        text.diffuseTexture = this.textAtlas(scene); text.useAlphaFromDiffuseTexture = true;
        text.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
        text.specularColor = BABYLON.Color3.Black();
        text.emissiveColor = new BABYLON.Color3(0.42, 0.42, 0.4);          // (a letra do letreiro é clara mesmo na sombra)
        text.zOffset = -1; text.zOffsetUnits = -2;
        this._glow(text);                                                  // (each letter glows in its own colour: dark on a pale box, pale on a dark one)
        const room = new BABYLON.StandardMaterial('shopRoom', scene);
        room.specularColor = BABYLON.Color3.Black();
        this._roomed(room);
        return { solid, glass, text, room };
    },
    // ShopGlow: color += a cor da peça × (1 − alfa) × 2 × noite (WindowLights.state[0]) × the fall with the distance of every lit window.
    _glow(material) {
        if (!this._GlowCls) {
            this._GlowCls = class ShopGlowPlugin extends BABYLON.MaterialPluginBase {
                constructor(m) { super(m, 'ShopGlow', 251, { SHOPGLOW: false }); this._enable(true); }
                getClassName() { return 'ShopGlowPlugin'; }
                prepareDefines(d) { d.SHOPGLOW = true; }
                getUniforms() { return { ubo: [{ name: 'sgN', size: 1, type: 'float' }], fragment: 'uniform float sgN;' }; }
                bindForSubMesh(ub) { ub.updateFloat('sgN', typeof WindowLights !== 'undefined' ? WindowLights.state[0] : 0); }
                // (sem VERTEXALPHA o Babylon zera o alfa do vColor: o código vai num varying próprio, lido do atributo)
                getCustomCode(type) {
                    if (type === 'vertex') return {
                        CUSTOM_VERTEX_DEFINITIONS: 'varying float sgA;',
                        CUSTOM_VERTEX_MAIN_END: `
                            #ifdef VERTEXCOLOR
                            sgA = color.a;
                            #else
                            sgA = 1.0;
                            #endif`,
                    };
                    return {
                        CUSTOM_FRAGMENT_DEFINITIONS: WindowLights.fallGlsl() + 'varying float sgA;',
                        CUSTOM_FRAGMENT_BEFORE_FOG: `
                            #if defined(SHOPGLOW) && defined(VERTEXCOLOR)
                            if (sgN > 0.002 && sgA < 0.995) color.rgb += baseColor.rgb * (1.0 - sgA) * 2.0 * sgN * winFall(length(vPositionW - vEyePosition.xyz));
                            #endif`,
                    };
                }
            };
        }
        return new this._GlowCls(material);
    },

    // ShopRoom: the room of a shop on a flat quad ("interior mapping"). The pixel's ray goes on into a box; what it meets is drawn from the
    // point it hits, and lit by the lamps of the shop (by day the street is much brighter: the room stays in the shade).
    _roomed(material) {
        if (!this._RoomCls) {
            this._RoomCls = class ShopRoomPlugin extends BABYLON.MaterialPluginBase {
                constructor(m) { super(m, 'ShopRoom', 252, { SHOPROOM: false }); this._enable(true); }
                getClassName() { return 'ShopRoomPlugin'; }
                prepareDefinesBeforeAttributes(d) { d._needUVs = true; }
                prepareDefines(d) { d.SHOPROOM = true; }
                getUniforms() { return { ubo: [{ name: 'srN', size: 1, type: 'float' }], fragment: 'uniform float srN;' }; }
                bindForSubMesh(ub) { ub.updateFloat('srN', typeof WindowLights !== 'undefined' ? WindowLights.state[0] : 0); }
                getCustomCode(type) {
                    if (type === 'vertex') return {
                        CUSTOM_VERTEX_DEFINITIONS: 'varying vec3 srP;',
                        CUSTOM_VERTEX_MAIN_END: `
                            #if defined(VERTEXCOLOR) && defined(UV1)
                            srP = vec3(uv, color.a);
                            #else
                            srP = vec3(0.0);
                            #endif`,
                    };
                    if (type === 'fragment') return {
                        CUSTOM_FRAGMENT_DEFINITIONS: Shops3D.ROOM_DEFS,
                        CUSTOM_FRAGMENT_BEFORE_LIGHTS: Shops3D.ROOM_MAIN,
                        CUSTOM_FRAGMENT_BEFORE_FOG: 'color.rgb += srC;',
                    };
                    return null;
                }
            };
        }
        return new this._RoomCls(material);
    },

    // ------------------------------------------------------------------ a geometria
    // Uma loja `s` do lote `l`: b = lote sólido, gl = vidros, tx = texto, rm = os salões. As medidas são do lado de FORA da parede: s ao
    // longo dela (0..6 a partir de s.a), d para fora (0 = a parede), y a partir da calçada.
    add(l, s, b, gl, tx, rm) {
        const SH = TileFactory.SHOPS[s.kind], look = this.LOOK[SH.id] || this.LOOK.farmacia, rgb = (h) => Pixel.hex(h).map((v) => v / 255);
        const side = s.side, Y0 = this.Y0, a = s.a;
        const mix = (c, d, t) => [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t, c[2] + (d[2] - c[2]) * t];
        const ga = (c, glow) => [c[0], c[1], c[2], 1 - glow];
        // caixa local → mundo (sempre alinhada aos eixos: as lojas estão nos lados do lote)
        const rect = (s0, s1, d0, d1) => side === 'S' ? [a + s0, l.z0 - d1, a + s1, l.z0 - d0] : side === 'N' ? [a + 6 - s1, l.z1 + d0, a + 6 - s0, l.z1 + d1]
            : side === 'W' ? [l.x0 - d1, a + 6 - s1, l.x0 - d0, a + 6 - s0] : [l.x1 + d0, a + s0, l.x1 + d1, a + s1];
        const back = { S: 'n', N: 's', W: 'e', E: 'w' }[side] || 'w';                 // (as costas de toda peça dão para a parede: ninguém vê)
        const box = (s0, s1, d0, d1, y0, y1, col) => { const r = rect(s0, s1, d0, d1); b.solid(r[0], r[1], r[2], r[3], Y0 + y0, Y0 + y1, col, back); };
        // quad virado para fora (o lado de quem olha da rua): cantos em (s, y) a d da parede
        const face = (B, s0, s1, y0, y1, d, uv, col) => {
            const P = (ss, yy) => {
                const yw = Y0 + yy;
                if (side === 'S') return [a + ss, yw, l.z0 - d];
                if (side === 'N') return [a + 6 - ss, yw, l.z1 + d];
                if (side === 'W') return [l.x0 - d, yw, a + 6 - ss];
                return [l.x1 + d, yw, a + ss];
            };
            const n = side === 'S' ? [0, 0, -1] : side === 'N' ? [0, 0, 1] : side === 'W' ? [-1, 0, 0] : [1, 0, 0];
            B.quad(P(s0, y1), P(s1, y1), P(s0, y0), P(s1, y0), n, uv || this._UV0, col);
        };
        const seed = Math.abs(Math.round(a * 7) + (side.charCodeAt(0) << 3) + s.kind * 13), [boxC, letterC] = look.signs[Math.floor(this._h(seed, 3, 5) * look.signs.length)].map(rgb);
        const clad = rgb(look.wall), cladD = mix(clad, [0, 0, 0], 0.22), granite = mix(clad, [0.2, 0.19, 0.18], 0.72), alu = [0.33, 0.34, 0.35], steel = [0.56, 0.58, 0.59];
        const D = 0.24, G = 0.15;                                     // a frente sai D da parede; o vidro fica a G
        // the room, from s0 to s1 of the front (one quad on the wall itself)
        const room = (s0, s1, y1) => {
            const k = 8 * (seed % 16), u0 = s0 - 0.32 + k, u1 = s1 - 0.32 + k;
            face(rm, s0, s1, 0, y1, 0.004, [[u0, y1], [u1, y1], [u0, 0], [u1, 0]], [clad[0], clad[1], clad[2], (this.ROOMS[look.room] + 0.5) / 8]);
        };
        // ---- o letreiro: a moldura escura, a caixa de luz (acende) e o texto
        box(0.04, 5.96, 0, D + 0.05, 2.17, 2.79, mix(boxC, [0.1, 0.1, 0.1], 0.6));
        box(0.1, 5.9, D + 0.05, D + 0.09, 2.21, 2.75, ga(boxC, 0.42));
        const r0 = (s.kind + 0.06) / 16, r1 = (s.kind + 0.94) / 16;                   // (textura crua: a 1ª linha dos dados é v = 0)
        face(tx, 0.18, 5.82, 2.25, 2.71, D + 0.095, [[0, r0], [1, r0], [0, r1], [1, r1]], ga(letterC, 0.42));
        box(0, 6, 0, D, 1.94, 2.17, clad);                             // verga
        if (look.front === 'shutter') {
            // PORTÃO DE ENROLAR: os pilares largos, o rolo em cima e as lâminas (em degrau: a sombra de cada uma), a luz embaixo
            box(0, 0.6, 0, D, 0, 1.94, clad); box(5.4, 6, 0, D, 0, 1.94, clad);
            box(0.55, 5.45, 0.02, D + 0.08, 1.74, 1.94, [0.42, 0.44, 0.47]);
            const n = 13, h = 1.62 / n;
            for (let k = 0; k < n; k++) {
                const y0 = 0.12 + k * h, c = k % 2 ? [0.63, 0.64, 0.65] : [0.55, 0.56, 0.58], d1 = 0.09 + (k % 2) * 0.015, r = rect(0.6, 5.4, 0.04, d1);
                face(b, 0.6, 5.4, y0, y0 + h, d1, null, c);                                   // (as pontas entram nos pilares)
                b.top(r[0], r[1], r[2], r[3], Y0 + y0 + h, () => [0, 0], c);
            }
            box(0.6, 5.4, 0.04, 0.11, 0.06, 0.12, [0.16, 0.16, 0.18]);                       // a barra de baixo
            box(0.6, 5.4, 0.0, 0.035, 0, 0.06, ga([1, 0.72, 0.4], 0.75));                   // a fresta com a luz da oficina
            box(0, 6, 0, D + 0.02, -0.02, 0.06, granite);
        } else if (look.front === 'open') {
            // FRENTE ABERTA: um pilar de azulejo em cada ponta, a porta de aço enrolada na caixa e as guias dela, a soleira de granito
            box(0, 0.32, 0, D, 0, 1.94, clad); box(5.68, 6, 0, D, 0, 1.94, clad);
            box(0.32, 5.68, 0.02, D - 0.02, 1.72, 1.94, steel);
            box(0.32, 5.68, 0.05, 0.09, 1.66, 1.72, [0.3, 0.31, 0.32]);
            for (const g0 of [0.32, 5.61]) box(g0, g0 + 0.07, 0.03, 0.12, 0, 1.72, [0.4, 0.41, 0.42]);
            box(0.32, 5.68, 0, D + 0.03, -0.02, 0.02, mix(granite, [1, 1, 1], 0.1));
            room(0.32, 5.68, 1.72);
        } else {
            for (const [p0, p1] of [[0, 0.32], [2.26, 2.54], [3.46, 3.74], [5.68, 6]]) box(p0, p1, 0, D, 0, 1.94, clad);
            const top = [0.72, 0.76, 0.79], mid = [0.5, 0.54, 0.57], bot = [0.3, 0.32, 0.33];
            for (const [w0, w1] of [[0.32, 2.26], [3.74, 5.68]]) {
                box(w0, w1, 0, D + 0.02, -0.02, 0.42, granite);                             // rodapé de granito (o parapeito da vitrine)
                box(w0, w1, 0, D + 0.04, 0.42, 0.47, mix(granite, [1, 1, 1], 0.25));         // a pingadeira
                box(w0, w1, 0, D, 1.78, 1.94, cladD);                                      // a bandeira em cima do vidro
                // o caixilho de alumínio (no plano do vidro) e o montante no meio
                box(w0, w0 + 0.05, G - 0.03, G + 0.03, 0.47, 1.78, alu); box(w1 - 0.05, w1, G - 0.03, G + 0.03, 0.47, 1.78, alu);
                box(w0, w1, G - 0.03, G + 0.03, 1.73, 1.78, alu); box(w0, w1, G - 0.03, G + 0.03, 0.47, 0.52, alu);
                const wm = (w0 + w1) / 2;
                box(wm - 0.025, wm + 0.025, G - 0.03, G + 0.03, 0.52, 1.73, alu);
                room(w0, w1, 1.78);
                // o vidro: reflexo do céu em cima, mais transparente embaixo
                face(gl, w0 + 0.05, w1 - 0.05, 0.52, 1.73, G, null, [[...top, 0.3], [...top, 0.22], [...bot, 0.06], [...bot, 0.1]]);
            }
            // ---- a PORTA: o batente, a folha de vidro com o caixilho, o puxador; a sala atrás
            box(2.54, 2.6, 0, D, 0, 1.94, alu); box(3.4, 3.46, 0, D, 0, 1.94, alu);
            box(2.6, 3.4, G - 0.03, G + 0.03, 1.84, 1.94, alu);
            box(2.6, 3.4, G - 0.03, G + 0.03, 0, 0.12, alu);
            box(2.6, 2.66, G - 0.03, G + 0.03, 0.12, 1.84, alu); box(3.34, 3.4, G - 0.03, G + 0.03, 0.12, 1.84, alu);
            box(3.22, 3.26, G + 0.03, G + 0.08, 0.86, 1.3, [0.78, 0.8, 0.83]);
            room(2.6, 3.4, 1.94);
            box(2.54, 3.46, 0, D + 0.03, -0.02, 0.0, [0.4, 0.4, 0.42]);                      // a soleira
            face(gl, 2.66, 3.34, 0.12, 1.84, G, null, [[...mid, 0.28], [...mid, 0.2], [...bot, 0.08], [...bot, 0.12]]);
        }
        if (this.stats) this.stats.shops++;
    },
};

// ------------------------------------------------------------------ the shader of the rooms
// (no semicolon inside a GLSL comment: Babylon cuts the line there. What the names mean stays out here)
// srP = (metres along the front + 8 × seed, metres above the pavement, the kind of room) · R = the box · p, d = where the ray enters and where it
// goes · h = the point it hits on the box · nr = 1 near, 0 where a tile is smaller than a pixel
Shops3D.ROOM_DEFS = `
varying vec3 srP;
float srH(vec2 q) { vec3 v = fract(vec3(q.xyx) * 0.1031); v += dot(v, v.yzx + 33.33); return fract((v.x + v.y) * v.z); }
vec3 srGoods(vec2 cell, float sd) {
    float a = srH(cell + sd), b = srH(cell * 1.7 + sd + 5.0);
    vec3 c = a < 0.36 ? vec3(0.76, 0.73, 0.65) : (a < 0.52 ? vec3(0.56, 0.33, 0.28) : (a < 0.66 ? vec3(0.36, 0.43, 0.35) : (a < 0.82 ? vec3(0.37, 0.42, 0.5) : vec3(0.66, 0.56, 0.38))));
    return c * (0.75 + 0.45 * b);
}
vec3 srTiles(vec3 tint, vec2 q, float nr) {
    vec2 g = abs(fract(q / 0.15) - 0.5);
    return mix(tint, vec3(0.86, 0.86, 0.83), 0.55) * (1.0 - 0.16 * nr * step(0.45, max(g.x, g.y)));
}
vec3 srShelves(vec3 tint, vec2 q, float sd, float nr) {
    float row = floor(q.y / 0.42), y = fract(q.y / 0.42) * 0.42;
    vec2 cell = vec2(floor(q.x / 0.13), row);
    float tall = 0.16 + 0.16 * srH(cell + sd + 2.0);
    vec3 g = y < 0.035 ? tint * 0.75 : (y < tall && fract(q.x / 0.13) > 0.08 ? srGoods(cell, sd) : tint * 0.38);
    return mix(vec3(0.44, 0.4, 0.34), g, nr);
}`;

Shops3D.ROOM_MAIN = `
vec3 srC = vec3(0.0);
{
    const vec3 R = vec3(5.36, 2.5, 3.4);
    float sd = floor(srP.x / 8.0), kind = floor(srP.z * 8.0);
    vec3 p = vec3(srP.x - sd * 8.0, srP.y, 0.0), tint = baseColor.rgb;
    vec3 away = vPositionW - vEyePosition.xyz, along = vec3(-vNormalW.z, 0.0, vNormalW.x);
    float dist = length(away), nr = 1.0 - smoothstep(14.0, 36.0, dist);
    vec3 d = vec3(dot(away, along), away.y, max(-dot(away, vNormalW), 0.02 * dist)) / dist;
    d.xy += step(abs(d.xy), vec2(0.0005)) * 0.001;
    vec3 q = (step(vec3(0.0), d) * R - p) / d;
    float t = min(q.x, min(q.y, q.z));
    vec3 h = p + d * t, c;
    float lamp = 0.0;
    if (q.z <= t) {
        if (kind < 0.5) {
            c = srTiles(tint, h.xy, nr);
            if (h.y > 1.7 && h.y < 2.3) {
                vec2 m = vec2(h.x / 0.9, (h.y - 1.7) / 0.6);
                float w = srH(vec2(floor(m.x), sd));
                c = mix(w < 0.4 ? vec3(0.56, 0.22, 0.17) : (w < 0.7 ? vec3(0.8, 0.76, 0.66) : vec3(0.7, 0.55, 0.26)), vec3(0.9, 0.88, 0.82), step(0.55, fract(m.y * 5.0)) * step(0.12, fract(m.x)) * step(fract(m.x), 0.82) * nr * 0.7);
                lamp = 0.35;
            } else if (h.y > 1.12 && h.y < 1.62) c = srShelves(tint, h.xy - vec2(0.0, 1.12), sd, nr);
        } else if (kind < 1.5) c = h.y < 2.15 ? srShelves(tint, h.xy, sd, nr) : tint * 0.95;
        else if (kind < 2.5) {
            float k = floor(h.x / 0.12);
            c = tint * 1.05;
            if (h.y > 0.6 + 0.25 * srH(vec2(k, sd)) && h.y < 1.62) c = mix(tint * 0.6, srGoods(vec2(k, 3.0), sd) * (0.75 + 0.5 * fract(h.x / 0.12)), nr);
        } else if (kind < 3.5) {
            c = h.y < 1.15 ? vec3(0.34, 0.24, 0.17) * (0.9 + 0.2 * step(0.06, fract(h.x / 0.4)) * nr) : mix(tint, vec3(0.8, 0.74, 0.62), 0.6);
            vec2 f = abs(vec2(fract(h.x / 1.3) - 0.5, h.y - 1.65)) - vec2(0.26, 0.2);
            if (max(f.x, f.y) < 0.0) c = max(f.x, f.y) > -0.04 ? vec3(0.2, 0.15, 0.11) : srGoods(vec2(floor(h.x / 1.3), 8.0), sd);
        } else {
            c = mix(tint, vec3(0.84, 0.84, 0.82), 0.5);
            if (h.y < 1.5 && fract(h.x / 1.1) > 0.2) c = h.y > 0.95 && h.y < 1.3 && fract(h.x / 1.1) > 0.35 && fract(h.x / 1.1) < 0.85 ? vec3(0.42, 0.55, 0.66) : vec3(0.32, 0.34, 0.37);
        }
    } else if (q.x <= t) {
        c = kind < 0.5 ? srTiles(tint, h.zy, nr) : (kind > 0.5 && kind < 1.5 && h.z > 0.5 && h.y < 1.9 ? srShelves(tint, h.zy, sd + 9.0, nr) : mix(tint, vec3(0.82, 0.8, 0.75), 0.5));
        c *= 0.88;
    } else if (d.y < 0.0) {
        vec2 f = floor(h.xz / 0.45);
        c = vec3(0.52, 0.5, 0.46) * (1.0 - 0.2 * nr * mod(f.x + f.y, 2.0));
    } else {
        c = vec3(0.74, 0.74, 0.72);
        lamp = 1.6 * step(abs(h.z - 1.3), 0.07) * step(0.2, fract(h.x / 1.5));
    }
    float zc = kind < 0.5 ? 1.35 : 2.0, far = t;
    if (kind < 1.5 || kind > 3.5) {
        vec3 m = p + d * ((zc + 0.7) / d.z);
        float who = srH(vec2(sd, 4.0)), x0 = 1.0 + 2.6 * srH(vec2(sd, 6.0));
        if (who > 0.35 && (zc + 0.7) / d.z < far) {
            float head = length((m.xy - vec2(x0, 1.6)) / vec2(0.095, 0.125)), body = length((m.xy - vec2(x0, 1.02)) / vec2(0.24, 0.45));
            if (head < 1.0) c = (m.y > 1.64 ? vec3(0.09, 0.07, 0.06) : mix(vec3(0.27, 0.17, 0.12), vec3(0.72, 0.53, 0.42), srH(vec2(sd, 8.0)))) * (1.05 - 0.3 * head);
            else if (body < 1.0) c = mix(vec3(0.78, 0.77, 0.73), tint * 0.6, step(0.7, who)) * (1.05 - 0.35 * body);
            if (min(head, body) < 1.0) { lamp = 0.0; h = m; }
        }
        vec3 fr = p + d * (zc / d.z);
        float up = d.y < 0.0 ? (1.05 - p.y) / d.y : -1.0;
        vec3 tp = p + d * up;
        if (fr.y < 1.05 && fr.x > 0.25 && fr.x < 4.5) {
            bool show = kind < 0.5 && fr.y > 0.5;
            vec2 tray = vec2(fr.x / 0.09, (fr.y - 0.5) / 0.25);
            float bun = length(fract(tray) - vec2(0.5, 0.3)), crisp = srH(floor(tray) + sd);
            c = show ? mix(vec3(0.5, 0.44, 0.36), bun < 0.42 ? mix(vec3(0.56, 0.36, 0.18), vec3(0.8, 0.62, 0.38), crisp) * (1.15 - 0.7 * bun) : vec3(0.42, 0.42, 0.4), nr) : (kind < 0.5 ? vec3(0.62, 0.63, 0.63) * (0.9 + 0.1 * step(0.03, fract(fr.x / 0.8))) : tint * 0.8);
            if (fr.y > 1.0) c = vec3(0.66, 0.65, 0.62);
            h = fr; lamp = show ? 0.25 : 0.0;
        } else if (up > 0.0 && tp.z > zc && tp.z < zc + 0.5 && tp.x > 0.25 && tp.x < 4.5) { c = vec3(0.5, 0.48, 0.46); h = tp; lamp = 0.0; }
    }
    float day = 0.34 + 0.32 * (1.0 - smoothstep(0.0, 1.6, h.z));
    srC = c * (mix(day, 0.98 - 0.09 * h.z, srN) + lamp * mix(0.25, 0.9, srN));
    baseColor.rgb = vec3(0.0);
}`;
