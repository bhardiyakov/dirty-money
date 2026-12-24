// ============================================================================
// Char3D — os personagens em 3D DE VERDADE, ao vivo na GPU (no lugar do desenho 2,5D do atlas). Ver docs/personagens-3d.md.
//
// O gerador dos personagens (tools/asset_baker/generator, empacotado no Worker do guarda-roupa: assets/baked/wardrobe.worker.js) é o
// mesmo que desenha os atlas: ele assa a ficha do personagem (corpo da malha 3D, cabelo, roupa, bolsa, armas) em PONTOS da superfície,
// cada um no espaço do seu osso (a malha com o 2º osso e o peso: skin linear de 2 ossos), e anima o esqueleto em todos os clipes. Em vez
// de "fotografar" cada pose em 16 direções, o Worker manda ao jogo:
//   • os pontos (uma vez por MODELO): posição/normal no osso 1 e no osso 2, peso, material e tom;
//   • por clipe (quando ele toca pela 1ª vez): as matrizes dos 16 ossos em cada quadro e os objetos na mão (arma, garrafa, celular…).
// A GPU monta o boneco a cada quadro (shader 'char3d': skin, luz do sol em faixas como o desenho, cor pela rampa de 5 tons de cada
// material — os mesmos tons do atlas) e desenha cada ponto como um disquinho do tamanho certo na tela.
//
//   Char3DModel  uma ficha assada: a do JOGADOR (as cores dela, rampas próprias) ou a de um TIPO de NPC (a forma é a mesma em todas as
//                variantes do tipo — as cores vêm da paleta do NpcArt, pela linha do ator). Pontos, clipes e objetos são compartilhados.
//   Char3DActor  um personagem na tela: segue um SpriteActor (que continua sendo a lógica: clipe, fase, rumo, posição, pulo,
//                visibilidade) e esconde o desenho 2,5D dele (layerMask 0) enquanto o 3D está à mostra. Clipe que o gerador não tem
//                (folha antiga) ou que ainda está chegando: o 2,5D aparece no lugar, sem buraco.
//   Char3D.tick  a cada quadro: o jogador, e os NPCs MAIS PERTO da câmera (até Config.art.char3d.npc.max, num raio) — os outros
//                seguem 2,5D (de longe a diferença não aparece, e o celular não aguentaria centenas de bonecos de pontos).
// ============================================================================

const Char3D = {
	get C() { return (Config.art && Config.art.char3d) || {}; },
	get on() {
		return !this.off && this.C.on !== false && typeof Worker === 'function' && typeof Wardrobe !== 'undefined';      // (off: disable() — só em último caso)
	},
	get npcOn() { const N = this.C.npc; return this.on && !!N && N.on !== false && typeof NpcArt !== 'undefined' && !!NpcArt._pal; },
	// SEM 2,5D (desde nov/2026 — as páginas dos desenhos 2,5D nem existem mais): todo personagem é 3D, a qualquer distância (os níveis de
	// detalhe seguram o custo). Erro repetido no quadro ou o modo seguro não desligam o 3D — sem desenho de reserva, todos sumiriam —:
	// passam ao MODO SIMPLES (degrade).
	get no2d() { return this.on; },
	// MODO SIMPLES: todos os NPCs no nível mais leve, sem o rosto e a estampa por pixel, sem a textura de detalhe, sem derivadas no shader e
	// sem transição entre clipes — o mínimo que ainda mostra as pessoas. Os bonecos refazem materiais e malhas no próximo quadro.
	safe: false,
	degrade(why = '') {
		if (this.safe) return;
		this.safe = true; this.lodBias = Math.max(this.lodBias || 1, 6);
		const all = [...(this.npcs ? this.npcs.values() : [])];
		if (this._game && this._game.player.char3d) all.push(this._game.player.char3d);
		for (const C of all) { try { C._clear(); C._built = false; } catch (e) { /* segue */ } }
		this._pick = 0;
		console.warn('[Char3D] personagens 3D no modo simples' + (why ? ' (' + why + ')' : ''));
	},
	// NÍVEIS DE DETALHE dos NPCs (low poly), como nos motores atuais: pelo TAMANHO NA TELA (a altura do boneco / a altura da tela), não
	// pela distância — a câmera alta vê um boneco a 15 m bem menor que a de perseguição: L0 acima de 10% da altura da tela, L1 acima de
	// 5,5%, L2 acima de 2,8%, L3 abaixo). L0 ~2,5 mil triângulos, L1 ~1,4 mil, L2 ~800,
	// L3 ~350; o jogador, ~5 mil. Folga de 15% para não trocar para lá e para cá na borda. lodBias > 1 (AutoQuality, preset Low) baixa
	// o detalhe mais cedo. De longe a pose é calculada a cada 2 (L2) ou 3 (L3) quadros.
	LOD_LEVELS: ['npc', 'mid', 'far', 'tiny'],
	LOD_SCREEN: [0.1, 0.055, 0.028],
	LOD_EVERY: (typeof Config !== 'undefined' && Config.perf && Config.perf.lodEvery) || [1, 1, 1, 2],      // (aparelho fraco: [1, 2, 3, 4] — Graphics.apply)
	lodBias: (typeof Config !== 'undefined' && Config.perf && Config.perf.lodBias) || 1,      // (o do nível gráfico: Graphics.apply roda antes deste arquivo existir)
	_frame: 0,
	// LOW POLY (o padrão desde novembro/2026): o boneco em TRIÂNGULOS de face chapada (shader 'char3dPoly'; o Worker monta com G.lowBody —
	// o corpo e o cabelo da malha simplificados pelo meshoptimizer, os acessórios geométricos em triângulos, o rosto e a estampa do peito
	// pintados por pixel) no lugar das dezenas de milhares de pontos. Os objetos na mão seguem em pontos.
	// Config.art.char3d.poly; ?poly=1 / ?poly=0 forçam (?poly=0: os pontos de antes).
	get polyOn() {
		const q = typeof location !== 'undefined' ? location.search : '';
		if (/[?&]poly=1\b/.test(q)) return true;
		if (/[?&]poly=0\b/.test(q)) return false;
		return !!this.C.poly;
	},
	// O estilo do boneco 3D low poly: 'real' (o padrão — PS2 realista: proporções de gente, rosto sem o tamanho de desenho, luz suave)
	// ou 'igual3d' (o dos desenhos 2,5D, luz em faixas). Config.art.char3d.style; ?estilo3d=igual3d força.
	get style3d() {
		const m = typeof location !== 'undefined' && /[?&]estilo3d=(\w+)/.exec(location.search);
		return (m && m[1]) || this.C.style || 'real';
	},
	// O MODELO do corpo: 'base' (o padrão — o modelo arredondado de poucos lados de tools/asset_baker/personagem_base, no visual dos
	// personagens de GTA San Andreas: normais suaves, oclusão assada, as peças de cada roupa; o jogador com 50% mais polígonos que os
	// NPCs, com olhos, sobrancelhas e boca modelados) ou 'realista' (a malha do MakeHuman de antes). Config.art.char3d.modelo;
	// ?modelo=realista força.
	get modelo() {
		const m = typeof location !== 'undefined' && /[?&]modelo=(base|realista)\b/.exec(location.search);
		return (m && m[1]) || this.C.modelo || 'base';
	},
	BONES: 16,
	FALLS: /^(flail|tumble|lie|lie_f|getup|getup_f|dead):/,      // os clipes de cair, estar no chão e levantar (a transição mais longa)
	// Os ossos da pose (a ordem do gerador): para achar onde está a mão, a cabeça… (Char3DActor.bonePt)
	BONE: { root: 0, pelvis: 1, chest: 2, head: 3, uarm_R: 4, farm_R: 5, hand_R: 6, thigh_R: 7, shin_R: 8, foot_R: 9, uarm_L: 10, farm_L: 11, hand_L: 12, thigh_L: 13, shin_L: 14, foot_L: 15 },
	FIST: [0, 0.6, -3.5],                 // (o meio do punho fechado, no espaço do osso da mão)
	// O boneco 3D à mostra de um ator (NPC) — ou null (2,5D, longe, fora da câmera).
	shownOf(actor) { const C = this.npcs && this.npcs.get(actor); return C && C.shown && C._poseN ? C : null; },
	// TEXTURAS DE DETALHE do low poly (as do pacote da malha: tecido, mechas), uma por nome, compartilhadas por todos os modelos;
	// sem textura: 1 pixel branco (o detalhe some, o recorte não corta nada)
	_tex: new Map(),
	texAdd(scene, name, t) {
		if (this._tex.has(name)) return;
		const T = new BABYLON.RawTexture(t.d, t.w, t.h, BABYLON.Engine.TEXTUREFORMAT_RGBA, scene, true, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
		T.wrapU = T.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE; T.name = 'c3d_tex_' + name;
		this._tex.set(name, T);
	},
	tex(scene, name) {
		const T = name && this._tex.get(name);
		if (T) return T;
		if (!this._white || this._white.getScene() !== scene) this._white = new BABYLON.RawTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, BABYLON.Engine.TEXTUREFORMAT_RGBA, scene, false);
		return this._white;
	},
	// TEXTURAS DE ROSTO dos NPCs (docs/personagens-3d.md, "Rostos de textura"): um atlas de rostos alinhados no mesmo molde
	// (assets/personagens/rostos.jpg; os dados em rostos.json: a cor da pele de cada um e se é feminino), feito por
	// tools/asset_baker/personagem_base/texturas/rostos/atlas.py. Cada NPC sorteia um rosto do sexo dele (fixo para o ator) e a pele
	// do corpo segue a do rosto. Config.art.char3d.faceTex (ligado); ?rosto=0 volta ao rosto pintado.
	_noFace: new BABYLON.Vector4(0, 0, 1, 0),
	get faceTexOn() {
		const q = typeof location !== 'undefined' ? location.search : '';
		if (/[?&]rosto=0\b/.test(q)) return false;
		return this.C.faceTex !== false;
	},
	faceAtlas(scene) {
		if (this._faces !== undefined || !this.faceTexOn) return this._faces || null;
		this._faces = null;
		fetch('assets/personagens/rostos.json').then((r) => r.json()).then((J) => {
			const T = new BABYLON.Texture('assets/personagens/rostos.jpg', scene, false, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE, () => {
				this._faces = J;
				J.tex = T;
				J.pool = [[], []];                                                   // (masculinos, femininos; sem o rosto do jogador)
				J.rostos.forEach((f, i) => { if (i !== J.jogador) J.pool[f.f ? 1 : 0].push(i); });
			});
			T.wrapU = T.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE; T.name = 'c3d_rostos';
		}).catch((e) => console.warn('Char3D: sem atlas de rostos', e && e.message));
		return null;
	},
	// liga o rosto de textura no material do ator (uma vez, quando o atlas está pronto): o rosto é sorteado por ator, do sexo dele
	faceBind(m, A) {
		const J = this.faceAtlas(A.scene), M = A.model, f = M && M.face;
		if (!J || !f) return;
		m._faceOn = true;
		if (f[4] > 0.5 || f[3] > 0.5 || f[10] > 0.5) return;                   // (máscara ou óculos: fica o rosto pintado; rosto modelado: o jogador)
		const pool = J.pool[f[1] > 0.5 ? 1 : 0];
		if (!pool.length) return;
		const a = A.actor;
		if (a._faceIdx === undefined) a._faceIdx = pool[(Math.random() * pool.length) | 0];
		const i = a._faceIdx, R = J.rostos[i];
		if (!R || (R.f ? 1 : 0) !== (f[1] > 0.5 ? 1 : 0)) return;
		m.setTexture('faceAtlas', J.tex);
		m.setVector4('faceTx', new BABYLON.Vector4(i % J.cols, Math.floor(i / J.cols), 1 / J.cols, J.rows));
		m.setVector4('faceTx2', new BABYLON.Vector4(R.pele[0] / 255, R.pele[1] / 255, R.pele[2] / 255, M.mouthZ !== undefined ? M.mouthZ : 1.5));
		// VARIAÇÕES (fixas por ator): o tom da pele ±22% e, nos homens cujo rosto não tem barba, a barba da ficha ou barba por fazer;
		// cicatriz em ~1 de cada 10
		if (!a._faceVar) {
			const rnd = Math.random, man = !R.f && !R.barba;
			a._faceVar = [1 + (rnd() - 0.5) * 0.44, man && !f[2] && rnd() < 0.35 ? 0.5 + 0.5 * rnd() : 0, rnd() < 0.1 ? 1 : 0, man ? f[2] || 0 : 0];
		}
		const v = a._faceVar;
		m.setVector4('faceVar', new BABYLON.Vector4(v[0], v[1], v[2], v[3]));
	},
	_shader() {
		if (BABYLON.Effect.ShadersStore.char3dVertexShader) return;
		BABYLON.Effect.ShadersStore.char3dVertexShader = `
			precision highp float;
			// Cada PONTO é uma cópia (instancing) de um quadradinho de 2 triângulos virado para a câmera: position = o canto (−1..1); os
			// dados do ponto vêm por cópia. (Antes eram GL_POINTS com gl_PointSize: no Windows o Chrome traduz o WebGL para o Direct3D,
			// que não tem ponto com tamanho — a emulação apagava a cena inteira em algumas placas.)
			attribute vec3 position;     // canto do quadradinho
			attribute vec3 ip;           // ponto no espaço do osso 1 (unidades do gerador: x direita, y frente, z cima)
			attribute vec3 in1;
			attribute vec3 p2;           // o mesmo ponto no espaço do osso 2 (malha 3D)
			attribute vec3 n2;
			attribute vec4 sk;           // osso 1, osso 2, peso do 2
			attribute vec2 mt;           // material, tom
			attribute vec4 fa;           // EXPRESSÕES do rosto (cabeça): código do ponto em angry, rage, scared, pain (0 = igual)
			attribute float fb;          // … e em closed (código = 1 + material × 16 + tom + 8)
			uniform float expr;          // expressão do quadro (0 = a da ficha, 1–5 = G.FACES)
			uniform mat4 world;
			uniform mat4 viewProjection;
			uniform vec4 B[48];          // 16 ossos × 3 linhas (R | t)
			uniform float unit;          // m por unidade do gerador (× escala da pose)
			uniform float pScale;        // px de tela por m a 1 m da câmera (altura da tela × projeção / 2)
			uniform float splat;         // diâmetro do ponto (m)
			uniform vec3 eye;
			uniform vec3 sunL;           // para onde está o sol (mundo)
			uniform float groundY;       // SOMBRA: altura do chão sob os pés
			uniform vec2 viewport;       // tamanho da tela de desenho (px)
			varying vec2 vC;             // canto do quadradinho (o disco: |vC| ≤ 1)
			varying vec2 vMt;
			varying float vLev;
			vec3 xp(int b, vec3 p) { vec4 r0 = B[b * 3], r1 = B[b * 3 + 1], r2 = B[b * 3 + 2]; return vec3(dot(r0.xyz, p) + r0.w, dot(r1.xyz, p) + r1.w, dot(r2.xyz, p) + r2.w); }
			vec3 xn(int b, vec3 n) { return vec3(dot(B[b * 3].xyz, n), dot(B[b * 3 + 1].xyz, n), dot(B[b * 3 + 2].xyz, n)); }
			// o centro do ponto na tela → o canto do quadradinho, com o diâmetro em px do tamanho do ponto no mundo
			vec4 corner(vec4 c) {
				float px = clamp(splat * pScale / max(c.w, 0.05), 1.0, 48.0);
				c.xy += position.xy * (px / viewport) * c.w;
				return c;
			}
			void main(void) {
				vC = position.xy;
				vec2 mtv = mt;
				if (expr > 0.5) {
					float c = expr < 1.5 ? fa.x : expr < 2.5 ? fa.y : expr < 3.5 ? fa.z : expr < 4.5 ? fa.w : fb;
					if (c > 0.5) { c -= 1.0; float m = floor(c / 16.0 + 0.001); mtv = vec2(m, c - m * 16.0 - 8.0); }
				}
				int b1 = int(sk.x + 0.5), b2 = int(sk.y + 0.5);
				float w = sk.z;
				vec3 p = xp(b1, ip), n = xn(b1, in1);
				if (w > 0.0) { p = mix(p, xp(b2, p2), w); n = mix(n, xn(b2, n2), w); }
				vec4 wp = world * vec4(vec3(p.x, p.z, p.y) * unit, 1.0);
				vec3 nw = normalize((world * vec4(n.x, n.z, n.y, 0.0)).xyz);
				vec3 V = normalize(eye - wp.xyz);
				#ifdef SHADOW
				// SOMBRA projetada: cada ponto desce na direção do sol até o chão (a silhueta da pose, deitada no chão)
				wp.xyz -= sunL * ((wp.y - groundY) / max(sunL.y, 0.2));
				gl_Position = corner(viewProjection * wp);
				vLev = 0.0; vMt = vec2(0.0);
				return;
				#endif
				if (dot(nw, V) < -0.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vLev = 0.0; vMt = vec2(0.0); return; }    // (de costas: atrás do resto)
				gl_Position = corner(viewProjection * wp);
				// luz em faixas, como o desenho (NpcGenRender, sombreado de 5 tons): 1 + degraus da luz + o tom do ponto (textura)
				float d = dot(nw, sunL);
				float lev = 1.0 + smoothstep(-0.36, -0.24, d) + smoothstep(0.24, 0.36, d) + smoothstep(0.74, 0.86, d) + clamp(mtv.y, -1.5, 1.0);      // (tom: no atlas, a média do pixel suavizava as dobras mais fundas)
				lev += 0.35 * clamp(dot(nw, V), 0.0, 1.0) - 0.15;                // (o que encara a câmera um pouco mais claro: volume)
				vLev = clamp(lev, 0.0, 4.0);
				vMt = mtv;
			}`;
		BABYLON.Effect.ShadersStore.char3dFragmentShader = `
			precision highp float;
			varying vec2 vC;
			varying vec2 vMt;
			varying float vLev;
			uniform sampler2D ramps;     // 5 tons (x) × 32 materiais (y) — a ficha do jogador
			uniform sampler2D palette;   // NPCs: a paleta do NpcArt (256 códigos = material × 8 + tom, uma linha por variante)
			uniform float palRows;
			uniform float row;
			uniform vec3 tint;           // dia/noite (SpriteMaterial.sharedTint)
			uniform float shade;         // 1 ao sol, ~0,66 na sombra de um prédio
			uniform vec4 silhouette;     // sombra projetada: cor chapada e força
			uniform float fade;          // ESMAECER (Zones.life × nascimento): 1 inteiro, 0 sumiu — pontilhado ordenado 4×4 na tela
			float dith4(vec2 p) { vec2 a = floor(p), h = floor(a * 0.5); return fract(a.x * 0.5 + a.y * a.y * 0.75) + 0.25 * fract(h.x * 0.5 + h.y * h.y * 0.75); }
			void main(void) {
				if (dot(vC, vC) > 1.0) discard;
				if (fade < 0.999 && dith4(gl_FragCoord.xy) + 0.03125 > fade) discard;
				#ifdef SHADOW
				gl_FragColor = vec4(0.0, 0.0, 0.0, silhouette.a); return;      // (silhouette.a = força da sombra)
				#endif
				#ifdef PAL
				float m = floor(vMt.x + 0.5), i0 = floor(vLev), i1 = min(i0 + 1.0, 4.0), y = (row + 0.5) / palRows;
				vec3 c = mix(texture2D(palette, vec2((m * 8.0 + i0 + 0.5) / 256.0, y)).rgb, texture2D(palette, vec2((m * 8.0 + i1 + 0.5) / 256.0, y)).rgb, vLev - i0);
				#else
				vec3 c = texture2D(ramps, vec2((vLev + 0.5) / 5.0, (floor(vMt.x + 0.5) + 0.5) / 32.0)).rgb;
				#endif
				gl_FragColor = vec4(c * tint * shade, 1.0);
			}`;
		// LOW POLY: os mesmos ossos (B) e a mesma luz em faixas e cores da paleta, em TRIÂNGULOS: a normal da FACE vem das derivadas da
		// posição no mundo (face chapada, sem normal por vértice). SHADOW (sombra projetada) como nos pontos.
		BABYLON.Effect.ShadersStore.char3dPolyVertexShader = `
			precision highp float;
			// (atributos COMPACTOS — 56 bytes por canto em vez de 116: Char3DModel._tris)
			attribute vec3 position;     // canto no espaço do osso 1
			attribute vec3 p2;           // … no do osso 2
			attribute vec4 sk;           // bytes: osso 1, osso 2, peso do 2 × 255, oclusão de ambiente × 255 (assada: dobras, axilas, queixo)
			attribute vec4 mt;           // bytes: material, tom
			attribute vec4 fp;           // inteiros de 16 bits: o canto no espaço da cabeça ou do peito × 64, e qual (1 cabeça: o rosto, 2 peito: a estampa)
			attribute vec4 ux;           // 16 bits normalizados: u, v, qual textura de detalhe ÷ 2 (1 tecido, 2 cabelo), a luz média da peça nela
			attribute vec4 in1;          // bytes normalizados: a normal do vértice no espaço do osso 1
			attribute vec4 n2;           // ... no do osso 2
			uniform mat4 world;
			uniform mat4 viewProjection;
			uniform vec4 B[48];
			uniform float unit;
			uniform vec3 eye;
			uniform vec3 sunL;
			uniform float groundY;
			varying vec3 vW;
			varying vec2 vMt;
			varying vec3 vF;
			varying float vS;
			varying vec3 vN;
			varying vec4 vX;
			varying float vAo;
			vec3 xn(int b, vec3 n) { return vec3(dot(B[b * 3].xyz, n), dot(B[b * 3 + 1].xyz, n), dot(B[b * 3 + 2].xyz, n)); }
			vec3 xp(int b, vec3 p) { vec4 r0 = B[b * 3], r1 = B[b * 3 + 1], r2 = B[b * 3 + 2]; return vec3(dot(r0.xyz, p) + r0.w, dot(r1.xyz, p) + r1.w, dot(r2.xyz, p) + r2.w); }
			void main(void) {
				int b1 = int(sk.x + 0.5), b2 = int(sk.y + 0.5);
				float w2 = sk.z / 255.0;
				vec3 p = xp(b1, position);
				if (w2 > 0.0) p = mix(p, xp(b2, p2), w2);
				vec4 wp = world * vec4(vec3(p.x, p.z, p.y) * unit, 1.0);
				#ifdef SHADOW
				wp.xyz -= sunL * ((wp.y - groundY) / max(sunL.y, 0.2));
				#endif
				vW = wp.xyz; vMt = mt.xy; vF = fp.xyz / 64.0; vS = fp.w; vX = vec4(ux.xy, floor(ux.z * 8.0 + 0.5), ux.w); vAo = sk.w / 255.0;
				vec3 nn = xn(b1, in1.xyz);
				if (w2 > 0.0) nn = mix(nn, xn(b2, n2.xyz), w2);
				vN = (world * vec4(nn.x, nn.z, nn.y, 0.0)).xyz;                  // (direção: só a rotação do mundo)
				gl_Position = viewProjection * wp;
			}`;
		BABYLON.Effect.ShadersStore.char3dPolyFragmentShader = `
			#extension GL_OES_standard_derivatives : enable
			precision highp float;
			varying vec3 vW;
			varying vec2 vMt;
			uniform sampler2D ramps;
			uniform sampler2D palette;
			uniform float palRows;
			uniform float row;
			uniform vec3 tint;
			uniform float shade;
			uniform vec4 silhouette;
			uniform float fade;          // ESMAECER (ver o shader dos pontos)
			uniform vec3 sunL;
			uniform vec3 eye;
			varying vec3 vF;
			varying float vS;
			varying vec3 vN;
			varying vec4 vX;
			varying float vAo;
			uniform sampler2D clothTex;  // o detalhe do tecido do pacote (dobras, desgaste e costuras do jeans), em tons de cinza
			uniform sampler2D hairTex;   // as mechas do cabelo, com o alfa do cartão
			uniform vec4 face;           // a ficha: cara fechada, feminino, barba (1 cheia, 2 cavanhaque, 3 bigode), óculos
			uniform vec3 face2;          // máscara (1 touca ninja, 2 bandana), tamanho do rosto (G.TOON.face), rosto MODELADO (1: olhos, sobrancelhas e boca em polígonos — o jogador do modelo base)
			uniform float expr;          // expressão do quadro (0 = a da ficha, 1–5 = G.FACES)
			uniform sampler2D faceAtlas; // TEXTURA DE ROSTO (assets/personagens/rostos.jpg): rostos alinhados no mesmo molde, numa grade
			uniform vec4 faceTx;         // a célula do rosto (coluna, linha), 1 ÷ colunas, linhas do atlas de rostos vivos (0: o rosto pintado de sempre)
			uniform vec4 faceTx2;        // a cor média da pele do rosto (a pele do corpo segue ela) e a altura da boca no espaço da cabeça
			uniform vec4 faceVar;        // VARIAÇÕES do rosto de textura: tom da pele (× brilho), barba por fazer (força), cicatriz, barba da ficha (1 cheia, 2 cavanhaque, 3 bigode)
			uniform vec4 shirt;          // estampa (1 listras horizontais, 2 verticais, 3 floral, 4 camisa de time, 5 logo), corrente, botões (1 de tecido, 2 de metal), zíper
			const float M_SKIN = 1.0, M_HAIR = 2.0, M_SHIRT = 3.0, M_EYE = 12.0, M_EYEW = 13.0, M_MOUTH = 14.0, M_CHROME = 17.0, M_BROW = 18.0, M_HAT = 21.0, M_ACC = 22.0, M_BEARD = 23.0, M_GOLD = 24.0, M_LENS = 25.0, M_ACC2 = 29.0;
			bool isM(float a, float b) { return abs(a - b) < 0.5; }
			float sq(float a) { return a * a; }
			// O ROSTO por pixel, a receita do NpcGenChar.makeTexHead (olhos, sobrancelhas, boca, barba, óculos, máscara e as expressões),
			// no espaço da cabeça (P) com a normal da face nele (nf): o material do pixel e o tom
			float faceMat(float m, vec3 P, vec3 nf, inout float tone) {
				float x = P.x, y = P.y, z = P.z, ax = abs(x), fk = face2.y;
				bool front = nf.y > 0.25, skin = isM(m, M_SKIN), female = face.y > 0.5;
				float ey = expr > 0.5 ? expr : face.x;                         // (0 neutro, 1 cara fechada, 2 fúria, 3 susto, 4 dor, 5 olhos fechados)
				bool angry = isM(ey, 1.0), mouth = false;
				float ex = 5.4, ez = 10.2, rx = 3.0 * fk, rz = (angry ? 2.0 : 1.8) * fk, slope = angry ? 0.42 : 0.1, bw0 = (female ? 0.42 : 0.55) * fk * fk;
				float ox = ax - ex, oz = z - ez;
				// (rosto modelado: os olhos, as sobrancelhas e a boca são polígonos — não pinta outros por cima; olhos fechados e dor fecham a
				// pálpebra: o olho modelado vira pele)
				if (face2.z > 0.5 && (isM(ey, 4.0) || isM(ey, 5.0)) && (isM(m, M_EYE) || isM(m, M_EYEW))) m = M_SKIN;
				if (skin && front && y > 6.0 && face2.z < 0.5) {
					if (isM(ey, 3.0)) {
						if (ox * ox + oz * oz < sq(2.5 * fk)) m = sq(ox + 0.25) + sq(oz + 0.1) < sq(1.05 * fk) ? M_EYE : M_EYEW;
						if (abs(z - (ez + 3.5 * fk - 0.32 * ox)) < bw0 && ax > 2.2 && ax < 7.8) m = M_BROW;
						mouth = sq(x / 1.35) + sq((z - 3.0) / 1.15) < 1.0;
					} else if (isM(ey, 4.0)) {
						if (ox > -2.5 && ox < 2.5 && abs(abs(oz) - 0.25 * (ox + 2.5)) < 0.42 * fk) m = M_EYE;
						if (abs(z - (ez + 2.6 * fk - 0.45 * ox)) < bw0 * 1.15 && ax > 2.2 && ax < 7.8) m = M_BROW;
						mouth = ax < 2.3 && abs(z - 3.2) < 0.7;
						if (mouth && ax < 1.9 && abs(z - 3.45) < 0.22) { m = M_EYEW; mouth = false; }
					} else if (isM(ey, 5.0)) {
						if (abs(ox) < 2.4 * fk && abs(oz + 0.5 + 0.08 * ox * ox) < 0.38 * fk) m = M_EYE;
						if (abs(z - (ez + 2.9 * fk + 0.1 * ox)) < bw0 * 0.9 && ax > 2.2 && ax < 7.8) m = M_BROW;
						mouth = ax < 1.2 && abs(z - 3.3) < 0.45;
					} else {
						bool rage = isM(ey, 2.0);
						float sl = rage ? 0.7 : slope, lidZ = rage ? 0.35 : 0.95, ez2 = rage ? 2.0 * fk : rz;
						if (sq(ox / rx) + sq(oz / ez2) < 1.0 && oz < lidZ + sl * ox) m = ox > 0.55 && oz > -0.9 ? M_EYEW : M_EYE;
						float bz = ez + (rage ? 1.75 : angry ? 2.45 : 2.9) * fk + sl * ox;
						if (abs(z - bz) < bw0 * (rage ? 1.3 : 1.0) && ax > 2.2 && ax < 7.8) m = M_BROW;
						if (rage) {
							mouth = ax < 2.5 && abs(z - 3.2 + 0.12 * ax) < 0.62;
							if (mouth && ax < 2.1 && abs(z - 3.2 + 0.12 * ax) < 0.25) { m = M_EYEW; mouth = false; }
						} else mouth = ax < (female ? 1.6 : 1.8) && abs(z - 3.4) < 0.5;
					}
				}
				if (mouth) m = M_MOUTH;
				if (skin && front && ax < 1.3 && z > 5.3 && z < 6.2 && y > 9.0) tone -= 1.0;
				float bd = face.z;
				if (isM(bd, 1.0) || isM(bd, 2.0)) {
					bool jaw = isM(m, M_SKIN) && z < 6.6 && y > -1.5;
					if (isM(bd, 2.0)) jaw = jaw && ax < 3.2 && z < 3.0; else jaw = jaw && !(ax < 2.4 && z > 3.9);
					if (jaw) m = M_BEARD;
				}
				if ((isM(bd, 1.0) || isM(bd, 3.0)) && isM(m, M_SKIN) && front && ax < 3.0 && z > 3.9 && z < 5.1 && y > 8.0) m = M_BEARD;
				if (face.w > 0.5) {
					if (front && abs(z - (ez + 0.3)) < 1.75 && ax < 8.8 && y > 5.0 && !isM(m, M_HAIR)) { m = M_LENS; if (x < -5.0 && x > -6.4 && z > ez + 0.6) tone += 3.0; }
					else if (z > 6.5 && (isM(m, M_EYE) || isM(m, M_EYEW))) m = M_SKIN;
				}
				if (isM(face2.x, 1.0)) {
					bool hole = front && abs(z - ez) < 2.6 && ax < 8.8 && y > 4.0;
					if (!hole && (isM(m, M_SKIN) || isM(m, M_MOUTH) || isM(m, M_BROW) || isM(m, M_EYEW) || isM(m, M_EYE))) m = M_HAT;
				} else if (isM(face2.x, 2.0)) {
					if (z < 6.4 && y > -3.0 && (isM(m, M_SKIN) || isM(m, M_MOUTH) || isM(m, M_BEARD) || isM(m, M_EYEW))) m = M_ACC;
				}
				return m;
			}
			// A ESTAMPA do peito por pixel, a receita do NpcGenChar.makeTexChest (listras, flores, camisa de time, logo, botões, zíper, corrente)
			float shirtMat(float m, vec3 P, vec3 nf) {
				float x = P.x, y = P.y, z = P.z, ax = abs(x), ny = nf.y;
				if (isM(m, M_SHIRT)) {
					if (shirt.z > 0.5 && ny > 0.6 && abs(x - 0.4) < 0.45 && z < 14.5 && abs(mod(z + 30.0, 3.2) - 1.6) < 0.5) m = shirt.z < 1.5 ? M_ACC : M_CHROME;
					if (shirt.w > 0.5 && ny > 0.6 && abs(x - 0.3) < 0.4 && z < 16.0) m = M_CHROME;
				}
				if (isM(m, M_SHIRT)) {
					float pt = shirt.x;
					if (isM(pt, 1.0)) { if (mod(floor((z + 40.0) / 3.0), 2.0) < 0.5) m = M_ACC; }
					else if (isM(pt, 2.0)) { if (mod(floor((x + 40.0) / 3.2), 2.0) < 0.5) m = M_ACC; }
					else if (isM(pt, 3.0)) { float h = fract(sin(floor(x / 2.6) * 12.9898 + floor(z / 2.6) * 78.233 + floor(y / 2.6) * 37.719) * 43758.5453); if (h > 0.72) m = M_ACC; if (h < 0.12) m = M_ACC2; }
					else if (isM(pt, 4.0)) { if (ax > 11.0 || z > 16.5) m = M_ACC; if (ny < -0.6 && ax < 3.2 && z > 2.5 && z < 11.5 && !(ax < 1.2 && z > 4.5 && z < 9.5)) m = M_ACC2; }
					else if (isM(pt, 5.0)) { if (ny > 0.5 && sq(x - 0.5) / 20.0 + sq(z - 9.5) / 9.0 < 1.0) m = M_ACC; }
				}
				if (shirt.y > 0.5 && abs(z - (17.4 - 0.065 * x * x)) < 0.55 && y > 0.0 && ax < 7.5 && (isM(m, M_SHIRT) || isM(m, M_SKIN) || isM(m, M_ACC))) m = M_GOLD;
				return m;
			}
			// O TOM da pele do rosto de textura (e do corpo, que segue ele): mais escuro fica mais quente, mais claro mais neutro
			vec3 skinK(float k) { return pow(vec3(k), vec3(0.85, 1.0, 1.18)); }
			float hash2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031 + vec3(0.371, 0.613, 0.371)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
			float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0)), f.x), f.y); }
			// MARCAS por cima do rosto de textura, nas coordenadas do molde (u para a direita da imagem, v para baixo: olhos em v 0,333,
			// base do nariz ~0,62, boca em 0,707, queixo ~0,92). A barba segue o rosto: bigode do nariz ao lábio, a linha da bochecha subindo
			// em diagonal até a costeleta e o queixo, com borda macia e fios (ruído alongado na vertical), sem cobrir os lábios
			vec3 faceMarks(vec3 c, vec2 g) {
				float dx = abs(g.x - 0.5), y = g.y;
				float lips = smoothstep(0.85, 1.15, sq((g.x - 0.506) / 0.092) + sq((y - 0.716) / 0.022));
				float top = dx < 0.11 ? 0.618 + 0.6 * dx * dx : mix(0.64, 0.47, clamp((dx - 0.11) / 0.20, 0.0, 1.0));
				if (dx > 0.31) top = mix(0.47, 0.36, clamp((dx - 0.31) / 0.04, 0.0, 1.0));
				float side = 1.0 - smoothstep(0.33, 0.37, dx);
				float region = smoothstep(top, top + 0.025, y) * side * lips;
				float must = region * (1.0 - smoothstep(0.70 + 0.4 * dx, 0.715 + 0.4 * dx, y)) * (1.0 - smoothstep(0.13, 0.16, dx));
				float chinR = region * smoothstep(0.735, 0.755, y);
				float strands = vnoise(g * vec2(260.0, 90.0)), clump = vnoise(g * 22.0);
				vec3 hc = vec3(0.07, 0.055, 0.045);
				#ifdef PAL
				hc = texture2D(palette, vec2((M_HAIR * 8.0 + 1.5) / 256.0, (row + 0.5) / palRows)).rgb;
				#endif
				if (faceVar.y > 0.0) {                                            // (barba por fazer: sombra granulada, mais forte no queixo e no buço)
					float st = smoothstep(top + 0.03, top + 0.07, y) * side * lips;
					c = mix(c, hc, st * faceVar.y * (0.28 + 0.30 * smoothstep(0.35, 0.75, vnoise(g * 330.0))));
				}
				float bd = faceVar.w, m = 0.0;
				if (isM(bd, 1.0)) m = region;
				else if (isM(bd, 2.0)) m = max(must, chinR * (1.0 - smoothstep(0.10, 0.14, dx)));
				else if (isM(bd, 3.0)) m = must;
				if (m > 0.0) c = mix(c, hc * (0.75 + 0.5 * strands), m * clamp(0.62 + 0.35 * strands + 0.2 * clump, 0.0, 0.96));
				if (faceVar.z > 0.5) {                                            // (cicatriz: um corte claro e rosado na sobrancelha e na maçã do rosto, com a borda escura)
					vec2 a = vec2(0.255, 0.20), b = vec2(0.35, 0.50), ab = b - a;
					float t = clamp(dot(g - a, ab) / dot(ab, ab), 0.0, 1.0), d = length(g - a - ab * t) / (0.6 + 0.4 * sin(t * 3.14159));
					c *= 1.0 - 0.25 * (smoothstep(0.004, 0.010, d) - smoothstep(0.010, 0.016, d));
					c = mix(c, c * vec3(1.35, 1.05, 1.0) + vec3(0.10, 0.05, 0.05), 1.0 - smoothstep(0.003, 0.009, d));
				}
				return c;
			}
			// TECIDO procedural (o modelo base não tem UV): pela posição no corpo em repouso, cada região tem um eixo (braço: x; perna e
			// tronco: z) e uma volta em torno dele (arco, em metros; a emenda da volta cai na costura de baixo/de dentro). Malha (3): as
			// colunas do tricô e as carreiras; jeans (4): a sarja diagonal, os fios irregulares, o desbotado da frente e a costura dupla
			// pespontada do lado; couro (5): o grão; lona (6): a trama. DOBRAS (o volume): no cotovelo, na axila, no joelho, na cintura e
			// o jeans amontoado no tornozelo. Tudo vira um fator de luz (det) — sem polígono novo.
			float fh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
			float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
				return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), f.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), f.x), f.y); }
			float aa(float per, float w) { return 1.0 - smoothstep(0.25 * per, 0.6 * per, w); }
			float fabric(float kind, vec3 p, float w) {
				float ax = abs(p.x), a, c, R, fold = 0.0;
				bool arm = ax > 0.21 && p.z > 1.20, leg = !arm && p.z < 0.84;
				if (arm) { R = 0.055; a = ax; c = atan(p.y, p.z - 1.375) * R; }              // (volta do braço: a emenda embaixo)
				else if (leg) { R = 0.075; a = p.z; c = atan(p.y, ax - 0.114) * R; }        // (perna: a emenda no lado de dentro)
				else { R = 0.16; a = p.z; c = atan(p.y, ax) * R; }  // (tronco: no lado, a costura)
				float ang = c / R;
				float lo = fn(vec2(c * 18.0, a * 9.0)) - 0.5;                               // (irregularidade grande: o pano não é chapado)
				float d = 1.0 + 0.08 * lo;
				if (kind < 3.5) {                                                           // MALHA (camiseta, meia)
					float per = 0.0045;
					d += 0.07 * aa(per, w) * (abs(fract(c / per) - 0.5) * 4.0 - 1.0) * (0.6 + 0.4 * sin(a / per * 6.2832));
					d += 0.03 * aa(per * 3.0, w) * sin(a / (per * 1.5) * 6.2832);
				} else if (kind < 4.5) {                                                    // JEANS (sarja)
					float per = 0.0055;
					d += 0.11 * aa(per, w) * (abs(fract((c + a) / per) - 0.5) * 4.0 - 1.0);
					if (w < 0.012) d += 0.12 * aa(0.02, w) * (fn(vec2(c * 220.0, a * 6.0)) - 0.5);           // (fios grossos e finos: riscos ao longo da perna)
					if (leg) {
						d += 0.10 * smoothstep(0.3, 1.2, cos(ang - 1.5708)) * smoothstep(0.30, 0.62, a) * (1.0 - smoothstep(0.66, 0.80, a)) * fn(vec2(c * 9.0, a * 5.0));
						float sd = abs(c);                                                  // (a costura de fora: a dobra escura e o pesponto claro)
						d -= 0.16 * (1.0 - smoothstep(0.0015, 0.0035, sd));
						d += 0.22 * aa(0.008, w) * step(0.45, fract(a / 0.008)) * (1.0 - smoothstep(0.0008, 0.0018, abs(sd - 0.0055)));
						if (w < 0.018) fold += sin(a / 0.022 * 3.1416 + 4.0 * fn(vec2(c * 30.0, 1.0))) * (1.0 - smoothstep(0.10, 0.26, a)) * smoothstep(0.04, 0.10, a)
							+ 0.7 * sin(a / 0.03 * 3.1416 + 2.0 * fn(vec2(c * 25.0, 7.0))) * smoothstep(0.6, 1.0, cos(ang - 1.5708)) * exp(-pow((a - 0.79) / 0.035, 2.0));
					}
				} else if (kind < 5.5) {                                                    // COURO (sapato, luva, alça)
					d += 0.04 * (fn(vec2(c, a) * 60.0) - 0.5);
					if (w < 0.0024) d += 0.07 * aa(0.004, w) * (fn(vec2(c, a) * 380.0) - 0.5);
				} else {                                                                    // LONA (mochila, colete)
					float per = 0.004;
					d += 0.06 * aa(per, w) * sin(c / per * 6.2832) * sin(a / per * 6.2832);
				}
				if (kind < 4.5) {
					if (w >= 0.018) {}
					else if (arm) {                                                              // (cotovelo e axila)
						fold += sin((a - 0.55) / 0.02 * 3.1416 + 3.0 * fn(vec2(c * 30.0, 3.0))) * exp(-pow((a - 0.55) / 0.045, 2.0));
						fold += 0.8 * sin((a + c * 0.8) / 0.025 * 3.1416) * smoothstep(0.4, 1.0, -sin(ang)) * exp(-pow((a - 0.27) / 0.04, 2.0));
					} else if (leg) fold += sin((a - 0.50) / 0.022 * 3.1416 + 3.0 * fn(vec2(c * 28.0, 5.0))) * exp(-pow((a - 0.50) / 0.05, 2.0)) * 0.9;
					else {                                                                  // (tronco: o pano junta na cintura e cai em pregas)
						fold += 0.8 * sin(a / 0.03 * 3.1416 + 3.0 * fn(vec2(c * 14.0, 9.0))) * exp(-pow((a - 1.02) / 0.05, 2.0));
						fold += 0.5 * sin(c / 0.05 * 3.1416 + 2.0 * fn(vec2(a * 6.0, 2.0))) * (1.0 - smoothstep(1.05, 1.30, a));
					}
					if (!arm && !leg) {
						d -= 0.10 * (1.0 - smoothstep(0.002, 0.004, abs(c)));
						d -= 0.14 * (1.0 - smoothstep(0.93, 1.01, a));                     // (o pano que entra no cinto: sombra)
						d -= 0.12 * smoothstep(0.15, 0.20, ax) * (1.0 - smoothstep(1.22, 1.32, a)) * smoothstep(1.10, 1.22, a);      // (debaixo do braço)
					}
					d += 0.20 * fold * aa(0.03, w);
				}
				return clamp(d, 0.6, 1.4);
			}
			float dith4(vec2 p) { vec2 a = floor(p), h = floor(a * 0.5); return fract(a.x * 0.5 + a.y * a.y * 0.75) + 0.25 * fract(h.x * 0.5 + h.y * h.y * 0.75); }
			void main(void) {
				if (fade < 0.999 && dith4(gl_FragCoord.xy) + 0.03125 > fade) discard;
				#ifdef SHADOW
				gl_FragColor = vec4(0.0, 0.0, 0.0, silhouette.a); return;
				#endif
				// TEXTURA DE DETALHE: a luz do tecido/da mecha sobre a cor da paleta (a média da peça = 1), e o recorte do cartão de cabelo
				float det = 1.0;
				#ifndef SAFE
				vec3 rp = vec3(vX.x * 2.0 - 1.0, vX.w * 2.0 - 1.0, vX.y * 2.0);          // (tecido: o ponto no corpo em repouso, em metros)
				float rpw = length(fwidth(rp));                                     // (o tamanho do pixel nele: a trama some antes de serrilhar)
				if (vX.z > 0.5 && vX.z < 2.5) {
					vec4 tx = vX.z < 1.5 ? texture2D(clothTex, vX.xy) : texture2D(hairTex, vX.xy);
					if (tx.a < 0.5) discard;
					det = clamp(tx.r / max(vX.w, 0.05), 0.55, 1.35);
				} else if (vX.z > 2.5) det = fabric(vX.z, rp, rpw);
				vec3 fx = dFdx(vF), fy = dFdy(vF);                                // (fora de qualquer "if": derivadas valem em todo pixel)
				#endif
				vec3 V = normalize(eye - vW);
				#ifdef TOON
				vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));                   // (face chapada, luz em faixas: o estilo dos desenhos)
				if (dot(n, V) < 0.0) n = -n;
				float d = dot(n, sunL);
				float lev = 1.0 + smoothstep(-0.36, -0.24, d) + smoothstep(0.24, 0.36, d) + smoothstep(0.74, 0.86, d);
				#else
				vec3 n = normalize(vN);                                          // (a normal do vértice: luz SUAVE, como num PS2)
				if (dot(n, V) < 0.0) n = -n;                                     // (cartão de cabelo e o avesso: o lado que se vê)
				float d = dot(n, sunL), dif = max((d + 0.25) / 1.25, 0.0), sky = n.y * 0.5 + 0.5;
				float lev = 0.55 + 3.1 * (0.12 + 0.22 * sky + 0.7 * dif);         // (céu por cima, sol com a luz que dobra um pouco: 1,0 a 3,9 dos 5 tons)
				#endif
				float mt0 = floor(vMt.x + 0.5), tone = vMt.y;                    // (tom da face: estampa, dano)
				float faceA = 0.0;
				vec3 faceC = vec3(0.0);
				#ifndef SAFE
				if (vS > 0.5) {                                                   // (cabeça: o rosto, peito: a estampa — por pixel)
					vec3 nf = normalize(cross(fx, fy));
					bool head = vS < 1.5;
					if (dot(nf, vF - (head ? vec3(0.0, -2.0, 12.0) : vec3(0.0, 0.0, 9.0))) < 0.0) nf = -nf;      // (para fora)
					if (head && faceTx.w > 0.5) {
						// TEXTURA DE ROSTO: projeção de frente no molde (olhos em x ±5,4 e z 10,2 do espaço da cabeça, a boca em faceTx2.w), na
						// célula do rosto no atlas. A borda some pela posição (frente da cabeça, oval do molde) — nada pela face chapada, que
						// marcaria os triângulos, e fora do oval a textura já é a cor da pele, então a emenda não aparece.
						vec2 fu = vec2(0.49895 - vF.x * 0.034578, 0.33333 + (10.2 - vF.z) * (0.37342 / max(10.2 - faceTx2.w, 1.0)));
						if (isM(mt0, M_SKIN) || isM(mt0, M_EYE) || isM(mt0, M_EYEW)) {
							faceA = (1.0 - smoothstep(0.30, 0.46, length((fu - 0.5) * vec2(1.0, 0.92)))) * smoothstep(-3.0, 5.0, vF.y) * (1.0 - smoothstep(0.86, 0.95, fu.y));
							float dead = isM(expr, 5.0) ? faceTx.w : 0.0;                   // (olhos fechados — caído, morto: a MESMA foto de olhos fechados e boca relaxada, na metade de baixo do atlas)
							vec2 cl = clamp(fu, 0.004, 0.996);
							faceC = texture2D(faceAtlas, vec2((faceTx.x + cl.x) * faceTx.z, (faceTx.y + cl.y + dead) / (2.0 * faceTx.w))).rgb * skinK(faceVar.x);
							faceC = faceMarks(faceC, fu);
							mt0 = M_SKIN;
						}
					} else if (head) mt0 = faceMat(mt0, vF, nf, tone); else mt0 = shirtMat(mt0, vF, nf);
				}
				#endif
				float occ = vAo * (vS > 0.5 && vS < 1.5 ? 0.35 : 1.0);           // (no rosto, pouca: a boca e as órbitas da malha são fundas, e o rosto é pintado)
				lev = clamp(lev + 0.35 * clamp(dot(n, V), 0.0, 1.0) - 0.15 + clamp(tone, -1.5, 1.0) - 1.1 * occ, 0.0, 4.0);      // (o que encara a câmera um pouco mais claro: volume, e a oclusão escurece)
				#ifdef PAL
				float m = mt0, i0 = floor(lev), i1 = min(i0 + 1.0, 4.0), y = (row + 0.5) / palRows;
				vec3 c = mix(texture2D(palette, vec2((m * 8.0 + i0 + 0.5) / 256.0, y)).rgb, texture2D(palette, vec2((m * 8.0 + i1 + 0.5) / 256.0, y)).rgb, lev - i0);
				#else
				vec3 c = texture2D(ramps, vec2((lev + 0.5) / 5.0, (mt0 + 0.5) / 32.0)).rgb;
				#endif
				#ifndef SAFE
				if (faceTx.w > 0.5) {                                             // (com textura de rosto: a pele do corpo todo na cor do rosto, com a mesma luz)
					float L = 0.58 + 0.15 * lev;                                     // (a foto já traz a luz dela: a luz da cena entra mais leve, sem estourar a pele clara)
					if (isM(mt0, M_SKIN)) c = faceTx2.rgb * skinK(faceVar.x) * L;
					c = mix(c, faceC * L, faceA);
				}
				#endif
				gl_FragColor = vec4(c * det * tint * shade, 1.0);
			}`;
	},

	// ---------------------------------------------------------------- Workers e modelos
	_ws: {}, _models: new Map(), _types: new Map(), _mid: 0, _fineOnly: new Set(),
	// Um Worker para o jogador (o visual dele nunca espera os NPCs) e um para os NPCs.
	worker(kind) {
		let w = this._ws[kind];
		if (w) return w;
		w = this._ws[kind] = new Worker(Wardrobe.URL);
		w.onmessage = (e) => { const m = e.data, M = this._models.get(m.mid); if (M) M._msg(m); };
		w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); console.warn('Char3D: o gerador não abriu', e.message || e); for (const M of this._models.values()) if (M.w === w) M.failed = true; };
		return w;
	},
	_shadowV: new BABYLON.Vector4(0, 0, 0, 0.42),
	// Força do sol (0 de noite / em interiores, 1 de dia): pelo brilho da cor ambiente dos sprites (SpriteMaterial.sharedTint).
	sunK() {
		if (typeof Interiors !== 'undefined' && Interiors.active) return 0;
		const t = typeof SpriteMaterial !== 'undefined' ? SpriteMaterial.sharedTint() : null;
		if (!t) return 1;
		const l = 0.3 * t.r + 0.59 * t.g + 0.11 * t.b;
		return Math.max(0, Math.min(1, (l - 0.45) / 0.4));
	},
	// Modelo de um tipo de NPC (um por tipo: as variantes só mudam a cor).
	// dmg = nível de dano (o sangue assado, como os atlas de dano do NpcArt: um modelo por tipo e nível).
	// lod: 0 = perto (o modelo cheio), 1 = longe (menos pontos, maiores — farSpacing), 2 = bem longe (o leve com só uma parte dos pontos, maiores — veryFarThin):
	// TODOS os NPCs ficam 3D; de longe, a diferença de detalhe não aparece e o custo cai muito.
	typeModel(type, dmg = 0, lod = 0) {
		if (this.polyOn) lod = Math.max(0, Math.min(3, lod | 0));                        // (low poly: 4 níveis — LOD_LEVELS)
		const key = type + '|' + dmg + '|' + lod, N = this.C.npc || {};
		let M = this._types.get(key);
		// (o bem leve é o leve com os pontos embaralhados e só uma parte deles desenhada, maiores: o gerador não monta o boneco com
		// espaçamento acima de ~2,4 — a arma na mão fica sem ponto nenhum)
		// (tipos cujo boneco o gerador não monta no espaçamento de longe — chapéu ou cabelo fino demais: "parte vazia" — usam o de perto)
		const far = lod && !this._fineOnly.has(type);
		if (!M) { M = new Char3DModel(this._scene, { npc: type, dmg, spacing: far ? N.farSpacing || 2.2 : N.spacing || 1.3, thin: lod === 2 ? N.veryFarThin || 0.22 : lod === 1 ? (far ? N.farThin || 0.75 : 0.5) : 1, kind: 'npc', level: this.polyOn ? this.LOD_LEVELS[lod] : 'npc' }); M._lod = lod; this._types.set(key, M); }
		M._used = performance.now();
		return M;
	},
	// Modelos de tipo sem ninguém usando há 90 s saem da memória (da GPU e do Worker); voltam se o tipo aparecer de novo.
	_gc() {
		const now = performance.now(), inUse = new Set();
		for (const C of this.npcs.values()) if (C.model) inUse.add(C.model);
		for (const [k, M] of this._types) if (!inUse.has(M) && now - (M._used || 0) > 90000) {
			this._pool = this._pool.filter((C) => { if (C.model !== M) return true; C.dispose(); return false; });
			M.dispose(); this._types.delete(k);
		}
	},

	// ---------------------------------------------------------------- a cada quadro
	init(game) {
		if (!this.on || this._game) return;
		this._game = game; this._scene = game.scene; this._shader();
		this.npcs = new Map();                   // SpriteActor → Char3DActor
		this._pick = 0;
		this._view = { eye: new BABYLON.Vector3(), pScale: 400 };
		const sd = Config.light && Config.light.sunDir;
		this.sun = sd ? new BABYLON.Vector3(-sd[0], -sd[1], -sd[2]).normalize() : new BABYLON.Vector3(-0.6, 1.8, 0.45).normalize();
		if (this.C.player !== false && typeof PlayerLook !== 'undefined') {
			game.player.char3d = new Char3DActor(this._scene, game.player.actor, null, { name: 'jogador3d' });
			this._playerSpec(true);
			if (typeof HeroGLB !== 'undefined') HeroGLB.attach(game.player.char3d);      // (o modelo GLB do personagem principal, se houver)
		}
		// (roda dentro do desenho de cada quadro: um erro aqui pararia a cena INTEIRA — a tela fica só com o céu. Erro: avisa no console
		// e, repetindo, desliga o 3D — todo mundo volta ao 2,5D — em vez de travar o jogo)
		this._errs = 0;
		this._obs = this._scene.onBeforeRenderObservable.add(() => {
			if (this.off) return;
			try { this.tick(); this._errs = 0; } catch (e) {
				// (erro repetido: o modo simples — não desliga: sem o 2,5D, ninguém apareceria; depois dele, o aviso no máximo a cada 5 s)
				const now = performance.now();
				if (!this.safe || now - (this._errT || 0) > 5000) { this._errT = now; console.error('[Char3D] erro no quadro:', e); }
				if (++this._errs >= 3 && !this.safe) { this.degrade('erro repetido no quadro'); this._errs = 0; }
			}
		});
	},
	// Onde o quad do ator está no mundo, sem recalcular a matriz: o pai dele é só o "elevador" do relevo (SpriteActor.lift, que sobe e
	// desce em y). getAbsolutePosition() recalculava a matriz de mundo de ~100 atores por quadro (com a checagem de sincronia de cada
	// um) — ~0,5 ms no Low. Com outro pai (montado em algo), o caminho de sempre.
	posOf(a) {
		const m = a.mesh, P = m.parent;
		if (P && P !== a.lift) return m.getAbsolutePosition();
		const o = this._pos || (this._pos = new BABYLON.Vector3());
		return o.set(m.position.x, m.position.y + (P ? P.position.y : 0), m.position.z);
	},
	// O quanto o NPC aparece (0..1): o esmaecer da borda do raio da vida (Zones.life) × o de quem acabou de nascer ou ser reposicionado
	// (SpriteActor._born: entra em BORN_S segundos).
	BORN_S: 0.9,
	alphaOf(a) {
		const m = a.mesh, z = typeof Zones !== 'undefined' ? Zones.life(m.position.x, m.position.z) : 1;
		return a._born ? z * Math.min(1, (performance.now() - a._born) / (this.BORN_S * 1000)) : z;
	},
	// Altura do chão acima do asfalto em (x, z): a calçada (Config.city.curbHeight) dentro de um quarteirão, fora da pista; 0 no resto.
	// O chão debaixo da PEGADA (acima de Relief.at no centro): o mais alto entre o centro e 8 pontos a FOOT m em volta.
	FOOT: 0.22,
	footAt(x, z) {
		const s0 = this.surfaceAt(x, z), R = typeof Relief !== 'undefined' && Relief.on, h0 = (R ? Relief.at(x, z) : 0) + s0, F = this.FOOT;
		let best = h0;
		for (let k = 0; k < 8; k++) {
			const a = k * Math.PI / 4, px = x + Math.cos(a) * F, pz = z + Math.sin(a) * F;
			const h = (R ? Relief.at(px, pz) : 0) + this.surfaceAt(px, pz);
			if (h > best) best = h;
		}
		return s0 + Math.min(Math.max(0, best - h0), GroundLift.STEP || 0.6);
	},
	surfaceAt(x, z) {
		if (typeof GroundLift !== 'undefined' && GroundLift.g) return Relief.lift(x, z);      // (lida das malhas de chão: calçada, praça, favela)
		if (typeof CityGrid === 'undefined' || !CityGrid._blockAtPoint || typeof RoadPlan === 'undefined') return 0;
		if (RoadPlan.onPavement(x, z) || !CityGrid._blockAtPoint(x, z)) return 0;
		return (Config.city && Config.city.curbHeight) || 0.18;
	},
	// Desliga o 3D (erro repetido): os bonecos somem e os desenhos 2,5D voltam.
	disable() {
		this.off = true;
		const all = [...(this.npcs ? this.npcs.values() : [])];
		if (this._game && this._game.player.char3d) all.push(this._game.player.char3d);
		for (const C of all) { try { C.dispose(); } catch (e) { /* segue */ } }
		if (this.npcs) this.npcs.clear();
		if (this._game) this._game.player.char3d = null;
		console.warn('[Char3D] personagens 3D desligados nesta sessão (voltaram ao 2,5D)');
	},
	// O visual do jogador (guarda-roupa, bolsa, aparência): mudou → um modelo novo (o antigo some quando o novo fica pronto).
	// O boneco 3D do jogador pronto (o modelo e a pose parada) — sem 2,5D a tela de carregamento espera por ele: não há desenho para
	// mostrar enquanto isso. Desiste em `ms` (o jogo segue: ele aparece quando chegar).
	playerReady(ms = 15000) {
		const ok = () => { const P = this._game && this._game.player && this._game.player.char3d, M = P && (P.model || this._pNext); return !!(M && M.ready && typeof M.clips.get('idle:none') === 'object'); };
		return new Promise((res) => { const t0 = performance.now(), k = () => (ok() || performance.now() - t0 > ms ? res(ok()) : setTimeout(k, 50)); k(); });
	},
	// AS TEXTURAS do protagonista na placa (o corpo GLB pintado com a roupa e a cabeça com a pele e o cabelo): a tela de carregamento
	// espera por elas — sem isso o boneco entrava cinza (manequim) e a cor chegava 1,5–2,5 s depois. Sem GLB (desligado, sem AssetIO,
	// falhou a carga, GLB sem textura) não há o que esperar.
	playerTextured() {
		const P = this._game && this._game.player && this._game.player.char3d;
		if (!P || P._glbFail || typeof HeroGLB === 'undefined' || !HeroGLB.on || typeof AssetIO === 'undefined' || !AssetIO.available) return true;
		const R = P.glb, ok = (m) => !!(m && m.diffuseTexture && m.diffuseTexture.isReady());
		if (R && R.D && !R.D.color) return true;
		return !!(R && ok(R.material) && (!R.head || ok(R.head.material)));
	},
	// ...esperando, toca a fila de montagem do NpcGLB (as regiões e a pintura em passos): na carga ainda não há o laço do jogo para tocá-la.
	// Desiste em `ms` (o jogo segue: a cor chega depois, como antes).
	playerTextures(ms = 20000) {
		return new Promise((res) => {
			const t0 = performance.now(), k = () => {
				if (this.playerTextured()) return res(true);
				if (performance.now() - t0 > ms) return res(false);
				const t = performance.now();
				if (typeof NpcGLB !== 'undefined') do NpcGLB.pump(this._scene); while (NpcGLB._jobs.length > NpcGLB.waiting && performance.now() - t < 30);      // (quem espera o pintor só anda na volta seguinte)
				setTimeout(k, 16);
			};
			k();
		});
	},
	_playerSpec(force) {
		const P = this._game.player.char3d, spec = JSON.parse(JSON.stringify(PlayerLook.spec())), dmg = PlayerLook.dmg ? PlayerLook.dmg() : 0;
		if (dmg) spec.dmg = dmg;                 // (machucado: o sangue assado na roupa e no corpo, como os atlas de dano)
		const sig = JSON.stringify(spec);
		if (!force && sig === this._pSig) return;
		this._pSig = sig;
		if (typeof HeroGLB !== 'undefined' && P) HeroGLB.dress(P, spec);          // (o GLB de cueca: a roupa nova pintada por cima)
		const M = new Char3DModel(this._scene, { spec, spacing: this.C.spacing || 1.0, kind: 'player', level: 'hero' });
		M.onReady = () => { if (M !== this._pNext) { M.dispose(); return; } this._pWait = M; this._pWaitT = 0; };      // (a troca é no _playerSwap, com a pose já chegada)
		this._pNext = M;
	},
	// TROCA DO MODELO DO JOGADOR (roupa nova): o modelo novo só entra quando a pose parada e a do clipe de agora já chegaram do Worker —
	// trocado assim que o corpo chegava, o boneco sumia alguns quadros até o primeiro clipe (piscava na troca de roupa). Um modelo que
	// ficou para trás (outra troca no meio) é descartado sem aparecer; clipe que não chega em 3 s não segura a troca.
	_playerSwap(dt) {
		const M = this._pWait, P = this._game.player.char3d;
		if (!M || !P) return;
		if (M !== this._pNext) { this._pWait = null; if (M !== P.model) M.dispose(); return; }
		const c = P.actor && P.actor.clip, key = c ? c.name + ':' + (c.weapon || 'none') : 'idle:none';
		const has = (k) => { const K = M.clip(k); return K === 'fail' || (!!K && typeof K === 'object'); };
		if (!(has('idle:none') && has(key)) && (this._pWaitT += dt) < 3) return;
		this._pWait = null;
		const old = P.model;
		P.setModel(M);
		if (old && old !== M) old.dispose();
	},
	// O tempo do quadro para as misturas, as molas e o giro: o do JOGO (Game._dt — câmera lenta, GunFeel, o limite de 50 ms e o passo fixo
	// das medições), não o relógio do motor. Antes a transição andava no tempo real enquanto o clipe andava no do jogo: na câmera lenta
	// a mistura acabava antes do movimento, e num quadro longo pulava de uma vez.
	dt() {
		const g = this._game, d = g && g._dt;
		return d >= 0 && d < 1 ? d : Math.min(0.1, (this._scene ? this._scene.getEngine().getDeltaTime() : 16) / 1000);
	},
	tick() {
		const sc = this._scene, cam = sc.activeCamera, dt = this.dt(), V = this._view;
		this._frame++; this._builds = 0;
		this.time = (this.time || 0) + dt;                         // (o relógio do jogo para as camadas de pose — Flinch)
		if (cam) {
			V.eye.copyFrom(cam.globalPosition || cam.position);
			const E = sc.getEngine();
			V.w = E.getRenderWidth(); V.h = E.getRenderHeight();
			V.pScale = (V.h * cam.getProjectionMatrix().m[5]) / 2;
		}
		const L = this._game.gameEngine && this._game.gameEngine.sun;      // (o sol da cena: a hora do dia move a luz e a sombra)
		if (L && L.direction) { this.sun.copyFrom(L.direction).scaleInPlace(-1); if (this.sun.y < 0.15) this.sun.y = 0.15; this.sun.normalize(); }
		const pl = this._game.player;
		if (pl.char3d) {
			if ((this._chk = (this._chk || 0) - dt) <= 0) { this._chk = 1; this._playerSpec(false); }
			this._playerSwap(dt);
			pl.char3d.update();
		}
		if (this.npcOn) {
			// (o jogador montou — o piloto é outro ator: escolhe já no quadro seguinte, sem passar pelo desenho 2,5D)
			const mounted = !pl.actor.mesh.isVisible || !pl.actor.mesh.isEnabled();
			if (mounted !== this._mounted) { this._mounted = mounted; this._pick = 0; }
			if ((this._pick -= dt) <= 0) { this._pick = 0.15; this._choose(pl); }
			if ((this._gcT = (this._gcT || 0) - dt) <= 0) { this._gcT = 10; this._gc(); }
			for (const [a, R] of this.npcs) { R.update(); if (a._after3d && R.shown) a._after3d(R); }      // (_after3d: o guarda-chuva na mão — NPC._umbHand)
		} else if (this.npcs.size) this._choose(null);
		Char3DBlob.flush();
		if (typeof NpcGLB !== 'undefined') NpcGLB.pump(sc);             // (the queued GLB builds, within the frame budget)
	},
	// Os NPCs em 3D: TODOS os que estão à vista (até `max`, dentro de `radius` — limites de segurança bem largos); o detalhe cai com a
	// distância (lodOf). Fica de fora: o próprio jogador, pilotos presos num veículo (o desenho deles é do veículo) e quem não é 2,5D.
	_choose(pl) {
		// (sem 2,5D: TODOS — quem não for 3D não aparece; os níveis de detalhe e o corte fora da câmera seguram o custo)
		const N = this.C.npc || {}, all = this.no2d, max = pl ? (all ? 1e6 : N.max | 0) : 0, R = all ? 1e5 : N.radius || 38, cx = pl ? pl.position.x : 0, cz = pl ? pl.position.z : 0, cand = [];
		if (pl) for (const a of SpriteActor.live) {
			const m = a.mesh, t = a.npcType;
			if (!t || a === pl.actor || !a.clip || !a.clip.npc || !a._placed || m.isDisposed() || !m.isEnabled() || !(m.isVisible || a._npcWait)) continue;      // (_npcWait: invisível só porque a página 2,5D não chegou — o 3D não precisa dela)
			if (m.parent && m.parent !== a.lift) continue;
			if (!max && !/^protagonista/.test(t)) continue;
			const dx = m.position.x - cx, dz = m.position.z - cz, d = dx * dx + dz * dz, r = this.npcs.has(a) ? R * 1.15 : R;
			if (d < r * r) cand.push([d, a]);
		}
		cand.sort((p, q) => p[0] - q[0]);
		// (o jogador pilotando fica 3D sempre — mesmo no nível Low, que não tem NPCs 3D — e não conta no limite)
		const keep = new Set();
		let k = 0;
		for (const [, a] of cand) if (/^protagonista/.test(a.npcType)) keep.add(a); else if (k < max) { keep.add(a); k++; }
		// (o jogador PILOTANDO — moto, bicicleta, jet ski: o piloto é outro ator, com a folha dele — usa o modelo do visual dele)
		const PM = pl && pl.char3d && pl.char3d.model, hero = (a) => /^protagonista/.test(a.npcType);
		// Perto (até nearDist m) o modelo cheio; até midDist, o leve; além, o bem leve. (Quem já está num nível fica nele até 25% além da
		// borda: ninguém troca de modelo para lá e para cá.)
		const near = N.nearDist || 17, mid = N.midDist || 45, d2 = new Map(cand.map(([d, a]) => [a, d]));
		const poly = this.polyOn, V = this._view, cam = this._scene.activeCamera, m5 = cam ? cam.getProjectionMatrix().m[5] : 2;
		const typeOf = (a) => String((a.sheet && a.sheet.baseId) || a.npcType).replace(/#d\d+$/, ''), lodOf = (a) => {
			const C = this.npcs.get(a), L = C && C.model ? C.model._lod : -1, d = d2.get(a) || 0;
			if (poly) {
				if (this.safe) return 3;                                           // (modo simples: todos no nível mais leve, perto ou longe)
				// TAMANHO NA TELA: a altura do boneco (~1,8 m) sobre a altura da tela, pela distância à CÂMERA (LOD_SCREEN, com folga de 15%)
				const p = Char3D.posOf(a), e = V.eye, dc = Math.max(0.5, Math.hypot(p.x - e.x, p.y + 0.9 - e.y, p.z - e.z));
				const frac = (m5 * 0.9) / dc / this.lodBias, T = this.LOD_SCREEN;
				let l = 3;
				for (let i = 0; i < 3; i++) { const t = L >= 0 && L <= i ? T[i] / 1.15 : L > i ? T[i] * 1.15 : T[i]; if (frac >= t) { l = i; break; } }
				return l;
			}
			const rn = L === 0 ? near * 1.25 : near, rm = L !== undefined && L <= 1 && L >= 0 ? mid * 1.25 : mid;
			return d < rn * rn ? 0 : d < rm * rm ? 1 : 2;
		};
		const modelOf = (a) => {
			if (hero(a)) return PM && PM.ready ? PM : null;
			const lod = lodOf(a), M = this.typeModel(typeOf(a), (a.sheet && a.sheet.dmgLvl) | 0, lod);
			if (M.failed && lod > 0 && !this._fineOnly.has(typeOf(a))) {      // (o de longe não montou: refaz este tipo com o espaçamento de perto)
				const t = typeOf(a); this._fineOnly.add(t);
				for (const [k, X] of this._types) if (k.startsWith(t + '|') && X._lod > 0 && X.failed) { X.dispose(); this._types.delete(k); }
				return null;
			}
			if (M.failed) { for (let l = poly ? 3 : 1; l >= 0; l--) { const X = this._types.get(typeOf(a) + '|' + ((a.sheet && a.sheet.dmgLvl) | 0) + '|' + l); if (X && X.ready && !X.failed) return X; } return null; }
			// (o modelo da outra distância ainda assando: fica com o que tem — sem voltar ao 2,5D no meio)
			if (!M.ready) {
				const C = this.npcs.get(a), O = C && C.model; if (O && O.ready && !O.failed && O._lod !== undefined) return O;
				// (quem acabou de aparecer: qualquer nível pronto do mesmo tipo serve até o certo ficar pronto — ninguém espera em 2,5D)
				for (let l = poly ? 3 : 2; l >= 0; l--) { const X = this._types.get(typeOf(a) + '|' + ((a.sheet && a.sheet.dmgLvl) | 0) + '|' + l); if (X && X.ready && !X.failed) return X; }
			}
			return M;
		};
		// (o modelo bem leve de cada tipo à vista é assado primeiro — é rápido e serve de ponte para quem acaba de aparecer)
		let pre = 0;
		for (const [, a] of cand) {
			if (hero(a)) continue;
			const lb = poly ? 3 : 2, key = typeOf(a) + '|' + ((a.sheet && a.sheet.dmgLvl) | 0) + '|' + lb;
			if (this._types.has(key)) { this._types.get(key)._used = performance.now(); continue; }
			if (pre++ < 3) this.typeModel(typeOf(a), (a.sheet && a.sheet.dmgLvl) | 0, lb);      // (no máximo 3 tipos novos por vez: sem rajada de assar e subir para a GPU)
		}
		// (no máximo 2 bonecos NOVOS por escolha — montar materiais e malhas de vários de uma vez era um pico de ~10 ms;
		// os outros entram na escolha seguinte, 0,15 s depois, e quase sempre ainda fora da tela)
		let made = 0;
		const MADE = 2;
		for (const a of keep) {
			const C = this.npcs.get(a), M = modelOf(a);
			if (C && M && C.model !== M) {
				// machucou (outro nível de dano) ou o jogador trocou de roupa: o modelo novo entra quando estiver pronto (sem piscar)
				// — e só com o clipe de agora já assado nele: sem isso o boneco sumia por alguns quadros a cada troca de detalhe; o corpo
				// físico no ar não troca
				if (M.ready && !a._ragInst && !(C.shown && C._last && [undefined, 'wait'].includes(M.clip(C._last.key)))) C.setModel(M);
				continue;
			}
			if (C && !M) { this._free(C); this.npcs.delete(a); continue; }
			if (!C && M) {
				const i0 = hero(a) ? -1 : this._pool.findIndex((P) => P.model === M);
				if (i0 < 0 && !hero(a) && made++ >= MADE) continue;
				// (um boneco guardado do mesmo modelo é reaproveitado: criar e destruir material e malha a cada 0,25 s, com NPCs entrando
				// e saindo do raio, engasgava o jogo)
				const i = hero(a) ? -1 : this._pool.findIndex((P) => P.model === M);
				const P = i >= 0 ? this._pool.splice(i, 1)[0] : null;
				if (P) P.rebind(a);
				const N = P || new Char3DActor(this._scene, a, M, hero(a) ? { name: 'jogador3d_piloto' } : { name: 'npc3d', pal: true });
				if (!P && hero(a) && typeof HeroGLB !== 'undefined') HeroGLB.attach(N);         // (o jogador no veículo: o mesmo GLB)
				this.npcs.set(a, N);
			}
		}
		for (const [a, C] of this.npcs) if (!keep.has(a)) { this._free(C); this.npcs.delete(a); }
	},
	// A MESMA PESSOA mudou de ator (o piloto que cai da moto vira um corpo solto): o boneco vai junto, com a pose que tinha — um novo
	// esperaria o clipe chegar e entraria esmaecendo, e sem boneco à mostra não há corpo físico.
	handOver(from, to) {
		const C = this.npcs && this.npcs.get(from), g = this._game;
		if (!C || !C.pal || from === to || (g && to === g.player.actor)) return false;
		const old = this.npcs.get(to);
		if (old) this._free(old);
		this.npcs.delete(from); this.npcs.set(to, C);
		C.actor = to; to._born = 0;
		return true;
	},
	// Um boneco que saiu do raio: guardado para reaproveitar (até 40), ou destruído.
	_pool: [],
	_free(C) {
		if (C.pal && this._pool.length < 40 && C.model && C.model.ready) { C.release(); this._pool.push(C); }
		else C.dispose();
	},
};

// O clarão do tiro: dois planos cruzados de 1 × 1 ao longo de +Z (da boca do cano para a frente), textura de chama, brilho aditivo.
Char3D.flashMesh = function (scene, parent, group) {
	let src = this._flashSrc;
	if (!src || src.isDisposed()) {
		const t = new BABYLON.DynamicTexture('c3d_clarao', { width: 64, height: 128 }, scene, false), g = t.getContext();
		const r = g.createRadialGradient(32, 112, 2, 32, 80, 64);
		r.addColorStop(0, 'rgba(255,252,228,1)'); r.addColorStop(0.25, 'rgba(255,214,72,0.95)'); r.addColorStop(0.6, 'rgba(255,128,32,0.6)'); r.addColorStop(1, 'rgba(255,90,10,0)');
		g.fillStyle = r; g.beginPath(); g.ellipse(32, 72, 28, 56, 0, 0, Math.PI * 2); g.fill(); t.update(); t.hasAlpha = true;
		const m = new BABYLON.StandardMaterial('c3d_claraoMat', scene);
		m.emissiveTexture = t; m.opacityTexture = t; m.disableLighting = true; m.backFaceCulling = false; m.alphaMode = BABYLON.Engine.ALPHA_ADD; m.disableDepthWrite = true;
		const a = BABYLON.MeshBuilder.CreatePlane('c3d_claraoA', { size: 1, sideOrientation: BABYLON.Mesh.DOUBLESIDE }, scene);
		a.rotation.x = -Math.PI / 2; a.position.z = 0.5; a.bakeCurrentTransformIntoVertices();
		const b = a.clone('c3d_claraoB'); b.rotation.z = Math.PI / 2; b.bakeCurrentTransformIntoVertices();
		src = this._flashSrc = BABYLON.Mesh.MergeMeshes([a, b], true);
		src.material = m; src.isPickable = false; src.setEnabled(false);
	}
	const f = src.clone('c3d_clarao', parent);
	f.renderingGroupId = group; f.isPickable = false; f.setEnabled(false); f._char3d = true;
	return f;
};

// ----------------------------------------------------------------------------
// Uma ficha assada (pontos + clipes + objetos na mão), compartilhada por todos os atores que a usam.
// ----------------------------------------------------------------------------
// Quatérnios dos ossos (as poses do gerador são rotações puras, R linha a linha, + a posição): conversão de/para as linhas do uniform B
// (3 linhas de 4: R e a posição na 4ª coluna) e a mistura normalizada (nlerp — entre quadros vizinhos e na transição, igual ao slerp).
const C3Q = {
	_q: new Float32Array(4), _p: new Float32Array(4),
	// do R linha a linha (9 números a partir de o, passo s entre as linhas: 3 no clipe, 4 no uniform) para o quatérnio (x, y, z, w)
	fromR(R, o, s, Q, j) {
		const m00 = R[o], m01 = R[o + 1], m02 = R[o + 2], m10 = R[o + s], m11 = R[o + s + 1], m12 = R[o + s + 2], m20 = R[o + 2 * s], m21 = R[o + 2 * s + 1], m22 = R[o + 2 * s + 2];
		const tr = m00 + m11 + m22;
		let x, y, z, w;
		if (tr > 0) { const k = 0.5 / Math.sqrt(tr + 1); w = 0.25 / k; x = (m21 - m12) * k; y = (m02 - m20) * k; z = (m10 - m01) * k; }
		else if (m00 > m11 && m00 > m22) { const k = 2 * Math.sqrt(1 + m00 - m11 - m22); w = (m21 - m12) / k; x = 0.25 * k; y = (m01 + m10) / k; z = (m02 + m20) / k; }
		else if (m11 > m22) { const k = 2 * Math.sqrt(1 + m11 - m00 - m22); w = (m02 - m20) / k; x = (m01 + m10) / k; y = 0.25 * k; z = (m12 + m21) / k; }
		else { const k = 2 * Math.sqrt(1 + m22 - m00 - m11); w = (m10 - m01) / k; x = (m02 + m20) / k; y = (m12 + m21) / k; z = 0.25 * k; }
		Q[j] = x; Q[j + 1] = y; Q[j + 2] = z; Q[j + 3] = w;
	},
	fromRows(out, d, Q, j) { this.fromR(out, d, 4, Q, j); },
	toRows(q, out, d) {
		const x = q[0], y = q[1], z = q[2], w = q[3];
		out[d] = 1 - 2 * (y * y + z * z); out[d + 1] = 2 * (x * y - z * w); out[d + 2] = 2 * (x * z + y * w);
		out[d + 4] = 2 * (x * y + z * w); out[d + 5] = 1 - 2 * (x * x + z * z); out[d + 6] = 2 * (y * z - x * w);
		out[d + 8] = 2 * (x * z - y * w); out[d + 9] = 2 * (y * z + x * w); out[d + 10] = 1 - 2 * (x * x + y * y);
	},
	nlerp(A, a, B, b, t, q) {
		const s = A[a] * B[b] + A[a + 1] * B[b + 1] + A[a + 2] * B[b + 2] + A[a + 3] * B[b + 3] < 0 ? -1 : 1, u = 1 - t;
		const x = A[a] * u + B[b] * t * s, y = A[a + 1] * u + B[b + 1] * t * s, z = A[a + 2] * u + B[b + 2] * t * s, w = A[a + 3] * u + B[b + 3] * t * s;
		const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
		q[0] = x / l; q[1] = y / l; q[2] = z / l; q[3] = w / l;
	},
	// CATMULL-ROM entre B e C, com A antes e D depois (os quadros vizinhos do clipe): a velocidade passa CONTÍNUA de um quadro-chave para
	// o outro (a mistura linear dava um tranco a cada quadro-chave — o "robótico" — nos clipes de 10–20 quadros por segundo). Os quatérnios
	// vão para o mesmo hemisfério do B antes, e o resultado é normalizado.
	cubic(Q, a, b, c, d, t, q) {
		const sa = Q[a] * Q[b] + Q[a + 1] * Q[b + 1] + Q[a + 2] * Q[b + 2] + Q[a + 3] * Q[b + 3] < 0 ? -1 : 1;
		const sc = Q[c] * Q[b] + Q[c + 1] * Q[b + 1] + Q[c + 2] * Q[b + 2] + Q[c + 3] * Q[b + 3] < 0 ? -1 : 1;
		const sd = (Q[d] * Q[c] + Q[d + 1] * Q[c + 1] + Q[d + 2] * Q[c + 2] + Q[d + 3] * Q[c + 3]) * sc < 0 ? -sc : sc;
		const t2 = t * t, t3 = t2 * t;
		const ka = -0.5 * t3 + t2 - 0.5 * t, kb = 1.5 * t3 - 2.5 * t2 + 1, kc = -1.5 * t3 + 2 * t2 + 0.5 * t, kd = 0.5 * t3 - 0.5 * t2;
		let l = 0;
		for (let k = 0; k < 4; k++) { const v = Q[a + k] * sa * ka + Q[b + k] * kb + Q[c + k] * sc * kc + Q[d + k] * sd * kd; q[k] = v; l += v * v; }
		l = Math.sqrt(l) || 1;
		for (let k = 0; k < 4; k++) q[k] /= l;
	},
	// o mesmo para um número (a posição dos ossos)
	cr(a, b, c, d, t) { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3); },
	// os quatérnios de todos os quadros de um clipe (uma vez por clipe)
	ofClip(K) {
		const NB = Char3D.BONES, n = K.n, Q = new Float32Array(n * NB * 4);
		for (let f = 0; f < n; f++) for (let i = 0; i < NB; i++) {
			const o = (f * NB + i) * 12;
			let z = true;
			for (let k = 0; k < 9 && z; k++) z = K.B[o + k] === 0;
			if (z) { Q[(f * NB + i) * 4 + 3] = 1; continue; }                // (osso sem pose no quadro: identidade)
			this.fromR(K.B, o, 3, Q, (f * NB + i) * 4);
		}
		return Q;
	},
};

class Char3DModel {
	constructor(scene, { spec = null, npc = null, dmg = 0, spacing = 1, thin = 1, kind = 'npc', level = 'npc' }) {
		this.scene = scene; this.spacing = spacing; this.kind = kind; this.mid = ++Char3D._mid;
		this.thin = Math.max(0.1, Math.min(1, thin)); this.splatK = 1 / Math.sqrt(this.thin);      // (fração dos pontos desenhada; os pontos crescem para cobrir)
		this.clips = new Map();          // 'nome:arma' → clipe | 'wait' | 'fail'
		this.props = new Map();          // nome do objeto → malha-modelo (escondida; os atores clonam)
		this.ready = false; this.failed = false; this.onReady = null;
		Char3D._models.set(this.mid, this);
		// (NPCs: 2 geradores em paralelo, cada tipo sempre no mesmo — o gerador guarda o que já montou daquele tipo)
		let slot = '';
		if (kind === 'npc' && npc) { let h = 0; for (let i = 0; i < npc.length; i++) h = (h * 31 + npc.charCodeAt(i)) | 0; slot = (h >>> 0) % 2 ? '_b' : ''; }
		this.w = Char3D.worker(kind + slot);
		// (low poly: o NÍVEL da malha — 'hero' o jogador, ~1,6 mil triângulos no modelo base (+50% que o NPC, com olhos, nariz, boca e orelhas);
		// 'npc' perto, ~750–1.100; 'mid', 'far' e 'tiny' mais leves. Na malha realista, ~5 mil, ~2,5 mil e ~1 mil)
		this.w.postMessage({ type: 'char3d', job: 1, mid: this.mid, spec, npc, dmg, spacing, poly: Char3D.polyOn, style: Char3D.polyOn ? Char3D.style3d : undefined, modelo: Char3D.polyOn ? Char3D.modelo : undefined, level });
	}
	_msg(m) {
		if (m.error) {
			if (m.key) this.clips.set(m.key, 'fail');
			else { this.failed = true; console.warn('Char3D:', m.error.split('\n')[0]); }
			return;
		}
		if (m.char3d) this._build(m.char3d);
		else if (m.clip3d) {
			const c = m.clip3d; this.clips.set(c.key, c); for (const [k, p] of Object.entries(c.newProps || {})) this._prop(k, p);
			if (c.key === 'idle:none' && this._data) this._groundFrom(c);
		}
	}
	// Clipe pronto (ou undefined/'wait' enquanto chega, 'fail' se o gerador não tem).
	clip(key) {
		const K = this.clips.get(key);
		if (K === undefined && this.ready) { this.clips.set(key, 'wait'); this.w.postMessage({ type: 'char3dClip', job: 1, mid: this.mid, key, fps: Char3D.C.clipFps || 30 }); }
		return K;
	}
	// O CHÃO do modelo: no gerador a sola do pé fica abaixo do zero (o desenho 2,5D ajusta o pé pela imagem; aqui o boneco ficava ~15 cm
	// enterrado, e deitado — o corpo tem ~50 cm de espessura — quase metade dentro do chão). O ponto mais baixo da pose parada, com o
	// skin de 2 ossos, vira o quanto o boneco sobe (lift, m).
	_groundFrom(K) {
		const d = this._data, B = K.B, NB = Char3D.BONES;
		const Z = (b, x, y, z) => { const o = b * 12; return B[o + 6] * x + B[o + 7] * y + B[o + 8] * z + B[o + 11]; };
		let mn = Infinity;
		for (let i = 0; i < d.n; i += 3) {
			const w = d.sk[i * 4 + 2], z1 = Z(d.sk[i * 4] | 0, d.p1[i * 3], d.p1[i * 3 + 1], d.p1[i * 3 + 2]);
			const z = w > 0 ? z1 * (1 - w) + w * Z(d.sk[i * 4 + 1] | 0, d.p2[i * 3], d.p2[i * 3 + 1], d.p2[i * 3 + 2]) : z1;
			if (z < mn) mn = z;
		}
		this.lift = Number.isFinite(mn) && mn < 0 ? -mn * this.unit : 0;
		this._data = null; void NB;
	}
	_points(name, n, P1, N1, P2, N2, SK, MT, FA, FB) {
		const mesh = new BABYLON.Mesh(name, this.scene);
		// o quadradinho (4 cantos, 2 triângulos) desenhado n vezes: os dados de cada ponto por cópia (divisor 1)
		const vd = new BABYLON.VertexData();
		vd.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]; vd.indices = [0, 1, 2, 0, 2, 3];
		vd.applyToMesh(mesh, false);
		const E = this.scene.getEngine(), vb = (data, kind, size) => mesh.setVerticesBuffer(new BABYLON.VertexBuffer(E, data, kind, false, false, size, true, 0, size));
		vb(P1, 'ip', 3); vb(N1, 'in1', 3); vb(P2 || P1, 'p2', 3); vb(N2 || N1, 'n2', 3); vb(SK, 'sk', 4); vb(MT, 'mt', 2);
		const F = new Float32Array(n * 5);                    // ('fa' e 'fb' num buffer só: seriam 9, e o WebGPU aceita 8)
		for (let i = 0; i < n; i++) { for (let k = 0; k < 4; k++) F[i * 5 + k] = FA ? FA[i * 4 + k] : 0; F[i * 5 + 4] = FB ? FB[i] : 0; }
		const fb = new BABYLON.Buffer(E, F, false, 5, false, true);
		mesh.setVerticesBuffer(fb.createVertexBuffer('fa', 0, 4)); mesh.setVerticesBuffer(fb.createVertexBuffer('fb', 4, 1));
		mesh.forcedInstanceCount = n;
		mesh.isPickable = false; mesh._char3d = true;
		mesh.alwaysSelectAsActiveMesh = true;                 // (os pontos estão no espaço dos ossos: a caixa não vale)
		mesh.setEnabled(false);
		return mesh;
	}
	// LOW POLY: os triângulos do corpo (cantos sem índice compartilhado: face chapada), no espaço dos ossos como os pontos
	// (atributos COMPACTOS na placa: 56 bytes por canto em vez de 116 — ossos, peso e oclusão em bytes, material e tom em bytes, normais
	// em bytes normalizados, UV em 16 bits, a posição na cabeça/peito em inteiros de 16 bits ×64; a posição no osso 1 é a própria
	// 'position' — antes ia duas vezes)
	_tris(name, P) {
		const mesh = new BABYLON.Mesh(name, this.scene), vd = new BABYLON.VertexData(), { idx, sk, mt, fp, n1, n2, ux } = P.pack;      // (compactados no Worker: c3Pack)
		vd.positions = P.p1; vd.indices = idx;
		vd.applyToMesh(mesh, false);
		const E = this.scene.getEngine(), VB = BABYLON.VertexBuffer;
		const vb = (data, kind, size, type, norm) => { const D = GfxBackend.vertexData(data, norm); mesh.setVerticesBuffer(new VB(E, D, kind, false, false, size, false, 0, size, D === data ? type : VB.FLOAT, !!norm)); };
		vb(P.p2, 'p2', 3, VB.FLOAT); vb(sk, 'sk', 4, VB.UNSIGNED_BYTE); vb(mt, 'mt', 4, VB.BYTE); vb(fp, 'fp', 4, VB.SHORT);
		vb(n1, 'in1', 4, VB.BYTE, true); vb(n2, 'n2', 4, VB.BYTE, true); vb(ux, 'ux', 4, VB.UNSIGNED_SHORT, true);
		mesh.isPickable = false; mesh._char3d = true;
		mesh.alwaysSelectAsActiveMesh = true;                 // (no espaço dos ossos: a caixa não vale)
		mesh.setEnabled(false);
		return mesh;
	}
	_build(c) {
		this.unit = (c.scale || 1) / ((Config.art && Config.art.npcPpu) || 26) / 2;          // (m por unidade: escala / (PPU / k 0,5))
		if (c.ramps) {
			this.ramps = new BABYLON.RawTexture(c.ramps, 5, 32, BABYLON.Engine.TEXTUREFORMAT_RGBA, this.scene, false, false, BABYLON.Texture.BILINEAR_SAMPLINGMODE);
			this.ramps.wrapU = this.ramps.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
		}
		this.n = c.n;
		// (o que veio do gerador: o modelo do corpo, o nível de detalhe e os triângulos — o teste e o painel de desempenho leem)
		if (c.poly) { this.tris = c.poly.n / 3; this.modelo = c.poly.modelo || 'realista'; this.nivel = c.poly.nivel || null; }
		if (c.n > 0) {                                                                   // (low poly: os pontos são só os acessórios — pode não ter nenhum)
			if (this.thin < 1) this._shuffle(c);
			this.body = this._points('c3d_corpo' + this.mid, c.n, c.p1, c.n1, c.p2, c.n2, c.sk, c.mt, c.fa, c.fb);
			if (this.thin < 1) this.body.forcedInstanceCount = Math.max(1, Math.ceil(c.n * this.thin));
		} else this.body = null;
		if (c.poly) {
			this.poly = this._tris('c3d_poly' + this.mid, c.poly); this.tris = c.poly.n / 3; this.face = c.poly.face || [0, 0, 0, 0, 0, 1, 0, 0, 0, 0]; this.mouthZ = c.poly.mouthZ;
			for (const [name, t] of Object.entries(c.poly.tex || {})) Char3D.texAdd(this.scene, name, t);
			this.texs = c.poly.texs || {};
		}
		this.ready = true;
		this._data = c.poly || c;                                                        // (o corpo — os triângulos ou os pontos —, até medir o chão: _groundFrom)
		for (const k of ['idle:none', 'walk:none', 'run:none']) this.clip(k);          // (os clipes de sempre já vêm: ninguém espera em 2,5D)
		// (o jogador: os de montar também — subindo na moto ou na bike ele não passa pelo desenho 2,5D)
		if (this.kind === 'player') for (const k of ['ride_moto:none', 'ride_bike:none', 'ride_scooter:none', 'ride_jetski:none']) this.clip(k);
		if (this.onReady) this.onReady(this);
	}
	// Embaralha os pontos (a mesma troca em todos os atributos): qualquer começo da lista cobre o corpo inteiro, por igual.
	_shuffle(c) {
		const A = [[c.p1, 3], [c.n1, 3], [c.p2, 3], [c.n2, 3], [c.sk, 4], [c.mt, 2], [c.fa, 4], [c.fb, 1]].filter(([a]) => a && a.length);
		let seed = 0x9e3779b9;
		const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
		for (let i = c.n - 1; i > 0; i--) {
			const j = (rnd() * (i + 1)) | 0;
			for (const [a, k] of A) for (let q = 0; q < k; q++) { const t = a[i * k + q]; a[i * k + q] = a[j * k + q]; a[j * k + q] = t; }
		}
	}
	_prop(name, p) {
		if (this.props.has(name)) return;
		this.props.set(name, this._points('c3d_' + name + this.mid, p.n, p.p, p.nrm, null, null, new Float32Array(p.n * 4), p.mt));
	}
	dispose() {
		this.w.postMessage({ type: 'char3dDrop', mid: this.mid });
		Char3D._models.delete(this.mid);
		for (const m of this.props.values()) m.dispose();
		this.props.clear();
		if (this.body) this.body.dispose();
		if (this.poly) this.poly.dispose();
		if (this.ramps) this.ramps.dispose();
		this.ready = false;
	}
}

// ----------------------------------------------------------------------------
// Um personagem 3D que segue um SpriteActor (o modelo pode chegar depois: setModel).
// ----------------------------------------------------------------------------
// A mancha macia sob os pés de cada boneco 3D: um registro com a mesma cara de uma malha (position.y, isEnabled/setEnabled, dispose) que
// entra numa malha compartilhada de instâncias finas (Char3DBlob.flush, no fim do Char3D.tick: o boneco à mostra e com a mancha ligada).
class Char3DBlob {
	static list = new Set();
	static mesh = null;
	static _buf = null;
	constructor(root, scene, mat) {
		this.root = root; this.position = { y: 0.04 }; this._on = true;
		Char3DBlob.list.add(this);
		if (!Char3DBlob.mesh || Char3DBlob.mesh.isDisposed()) {
			const g = Char3DBlob.mesh = BABYLON.MeshBuilder.CreateGround('c3d_sombras', { width: 0.9, height: 0.9 }, scene);
			g.material = mat; g.isPickable = false; g._char3d = true;
			g.alwaysSelectAsActiveMesh = true;            // (instâncias pelo mundo todo: a caixa da malha não diz nada)
			g.thinInstanceSetBuffer('matrix', Char3DBlob._buf = new Float32Array(16 * 64), 16, false);
			g.thinInstanceCount = 0;
		}
	}
	isEnabled() { return this._on; }
	setEnabled(v) { this._on = !!v; }
	dispose() { Char3DBlob.list.delete(this); }
	static flush() {
		const g = Char3DBlob.mesh;
		if (!g || g.isDisposed()) return;
		let n = 0;
		for (const b of Char3DBlob.list) if (b._on && b.root.isEnabled()) n++;
		if (n * 16 > Char3DBlob._buf.length) { Char3DBlob._buf = new Float32Array(16 * Math.max(n, Char3DBlob._buf.length / 8)); g.thinInstanceSetBuffer('matrix', Char3DBlob._buf, 16, false); }
		const B = Char3DBlob._buf;
		let i = 0;
		for (const b of Char3DBlob.list) {
			if (!b._on || !b.root.isEnabled()) continue;
			const p = b.root.position, o = i * 16, k = b.root._fade === undefined ? 1 : b.root._fade;      // (a mancha encolhe junto com o esmaecer)
			B[o] = k; B[o + 1] = 0; B[o + 2] = 0; B[o + 3] = 0; B[o + 4] = 0; B[o + 5] = 1; B[o + 6] = 0; B[o + 7] = 0;
			B[o + 8] = 0; B[o + 9] = 0; B[o + 10] = k; B[o + 11] = 0; B[o + 12] = p.x; B[o + 13] = p.y + b.position.y; B[o + 14] = p.z; B[o + 15] = 1;
			i++;
		}
		g.thinInstanceCount = n;
		if (n) g.thinInstanceBufferUpdated('matrix');
	}
}

class Char3DActor {
	constructor(scene, actor, model, { name = 'char3d', pal = false } = {}) {
		this.scene = scene; this.actor = actor; this.name = name; this.pal = pal;
		this.root = new BABYLON.TransformNode(name, scene);
		this.root.setEnabled(false);
		this.props = new Map();          // nome → { mesh, mat, B }
		this.shown = false;
		this._B = new Float32Array(48 * 4);
		this._ph = (Char3D._nAct = (Char3D._nAct || 0) + 1) % 6;        // (fase da pose de longe: os bonecos não calculam todos no mesmo quadro)
		this._shadow();
		if (model) this.setModel(model);
	}
	get C() { return Char3D.C; }
	// Troca de modelo (o nível de detalhe pelo tamanho na tela, o dano, a roupa). A montagem do modelo de antes fica GUARDADA, desligada,
	// e a do novo volta pronta se já foi montada: o boneco que cruza a borda de um nível e volta não clona malha nem cria material de
	// novo (antes, cada travessia refazia tudo — ~1–1,6 ms por quadro no centro, no aparelho fraco). Até 4 montagens por boneco.
	setModel(M) {
		if (M === this.model) return;
		this._stash();
		this.model = M; this._last = null; this._built = false; this._curK = null; this._fadeT = -1;
		if (this._sets && this._sets.has(M)) this._unstash(M);
	}
	_stash() {
		if (!this._built || !this.model) { this._clear(); return; }
		const set = { props: this.props, xr: this._xr, sh3: this._sh3, body: this.body, bodyMat: this.bodyMat, poly: this.polyMesh, polyMat: this.polyMat, on: [] };
		for (const m of this._setMeshes(set)) { set.on.push([m, m.isEnabled(false)]); m.setEnabled(false); }
		const S = this._sets || (this._sets = new Map());
		S.delete(this.model); S.set(this.model, set);
		while (S.size > 3) { const [k, old] = S.entries().next().value; S.delete(k); this._drop(old); }      // (a mais antiga sai)
		this.props = new Map(); this._xr = null; this._sh3 = null; this.body = this.bodyMat = this.polyMesh = this.polyMat = null;
		this._built = false;
	}
	_unstash(M) {
		const set = this._sets.get(M);
		this._sets.delete(M);
		this.props = set.props; this._xr = set.xr; this._sh3 = set.sh3; this.body = set.body; this.bodyMat = set.bodyMat; this.polyMesh = set.poly; this.polyMat = set.polyMat;
		for (const [m, on] of set.on) if (!m.isDisposed()) m.setEnabled(on);
		this._built = true;
	}
	_setMeshes(set) {
		const L = [];
		if (set.body) L.push(set.body);
		if (set.poly) L.push(set.poly);
		if (set.sh3) L.push(set.sh3);
		if (set.xr) for (const m of set.xr) L.push(m);
		for (const P of set.props.values()) if (P) L.push(P.mesh);
		return L;
	}
	_drop(set) {
		for (const P of set.props.values()) if (P) { P.mesh.dispose(); P.mat.dispose(); }
		if (set.xr) for (const m of set.xr) { m.material.dispose(); m.dispose(); }
		if (set.sh3) { set.sh3.material.dispose(); set.sh3.dispose(); }
		if (set.body) { set.body.dispose(); set.bodyMat.dispose(); }
		if (set.poly) { set.poly.dispose(); set.polyMat.dispose(); }
	}
	// As malhas do ator (clones das do modelo: a geometria é a mesma).
	_buildMeshes() {
		// (NPC que veste um GLB: o corpo do gerador nunca aparece — nem a malha nem o material dele são feitos. Trocar de nível de detalhe
		// clonava esse corpo escondido a cada vez: ~1 ms por quadro em alta velocidade.)
		if (!this._dressed()) this._bodyMeshes();
		if (this.C.shadow !== false && (!this.pal || this.C.npcShadow)) this._shadowBuild();      // (sombra projetada: o jogador; os NPCs, só com npcShadow — a mancha macia basta, e corta metade dos pontos)
		this._built = true;
	}
	// O NPC está num GLB, ou vai ganhar um?
	_dressed() {
		if (!this.pal || typeof NpcGLB === 'undefined') return false;
		return !!this.glb || (this._glbHold === undefined ? NpcGLB.wants(this) : this._glbHold);
	}
	_bodyMeshes() {
		const M = this.model;
		if (M.body) {
			this.body = this._clone(M.body, this.name + '_corpo');
			this.body.material = this.bodyMat = Char3DActor._ready(this._mat(this.name + '_mat'));
			this.bodyMat.onBindObservable.add(() => this._bindCommon(this.bodyMat, this._B));
		}
		if (M.poly) {                                                                     // (low poly: o corpo em triângulos)
			this.polyMesh = this._clone(M.poly, this.name + '_poly');
			this.polyMesh.material = this.polyMat = Char3DActor._ready(this._mat(this.name + '_pmat', false, true));
			this.polyMat.onBindObservable.add(() => this._bindCommon(this.polyMat, this._B));
		}
	}
	_clone(src, name) {
		const m = src.clone(name, this.root);
		m.forcedInstanceCount = src.forcedInstanceCount;                     // (o mesmo número de pontos: a geometria é compartilhada)
		m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m._char3d = true;          // (_char3d: o Interiors não desliga ao entrar numa loja)
		m.renderingGroupId = this.actor.mesh.renderingGroupId;
		m.setEnabled(true);
		return m;
	}
	// sil: 'shadow' (sombra projetada) | false (o desenho)
	_mat(name, sil = false, poly = false) {
		const pal = this.pal && !sil, defines = [];
		if (sil === 'shadow') defines.push('#define SHADOW');
		if (pal) defines.push('#define PAL');
		if (poly && Char3D.safe) defines.push('#define SAFE');
		else if (poly && Char3D.style3d !== 'real') defines.push('#define TOON');
		const sh = poly ? 'char3dPoly' : 'char3d';
		const m = new BABYLON.ShaderMaterial(name, this.scene, { vertex: sh, fragment: sh }, {
			attributes: poly ? ['position', 'p2', 'sk', 'mt', 'fp', 'in1', 'n2', 'ux'] : ['position', 'ip', 'in1', 'p2', 'n2', 'sk', 'mt', 'fa', 'fb'],
			uniforms: ['world', 'viewProjection', 'B', 'unit', 'pScale', 'splat', 'eye', 'sunL', 'tint', 'shade', 'silhouette', 'palRows', 'row', 'expr', 'groundY', 'viewport', 'fade'].concat(poly ? ['face', 'face2', 'shirt', 'faceTx', 'faceTx2', 'faceVar'] : []),
			samplers: poly ? ['ramps', 'palette', 'clothTex', 'hairTex', 'faceAtlas'] : ['ramps', 'palette'],
			defines,
			needAlphaBlending: !!sil,
		});
		// (material novo, ainda em nenhuma malha: cada propriedade que o Babylon marca como "suja" — backFaceCulling, alphaMode, zOffset… —
		// varria TODAS as ~5.500 malhas da cena atrás de quem o usa. Travado até o fim da montagem: medido, ~1,9 ms por quadro no centro só
		// de bonecos entrando na tela. Quem monta solta a trava com _ready(mat).)
		m._blockDirtyMechanism = true;
		m.setVector4('silhouette', sil === 'shadow' ? Char3D._shadowV : new BABYLON.Vector4(0, 0, 0, 0));
		if (sil) { m.alphaMode = BABYLON.Engine.ALPHA_PREMULTIPLIED; m.disableDepthWrite = true; }
		m.backFaceCulling = false;
		if (pal) { m.setTexture('palette', NpcArt._pal.tex); m.setFloat('palRows', NpcArt.ROWS); }
		else if (this.model.ramps) m.setTexture('ramps', this.model.ramps);
		m.setVector3('eye', Char3D._view.eye);
		m.setVector3('sunL', Char3D.sun);
		m.setColor3('tint', typeof SpriteMaterial !== 'undefined' ? SpriteMaterial.sharedTint() : BABYLON.Color3.White());
		if (poly) {                                                                       // (o rosto e a estampa da ficha: G.lowBody → faceOf)
			const f = this.model.face || [0, 0, 0, 0, 0, 1, 0, 0, 0, 0];
			m.setVector4('face', new BABYLON.Vector4(f[0], f[1], f[2], f[3])); m.setVector3('face2', new BABYLON.Vector3(f[4], f[5], f[10] || 0)); m.setVector4('shirt', new BABYLON.Vector4(f[6] || 0, f[7] || 0, f[8] || 0, f[9] || 0));
			const T = this.model.texs || {};
			m.setTexture('clothTex', Char3D.tex(this.scene, T[1])); m.setTexture('hairTex', Char3D.tex(this.scene, T[2]));
			// (o rosto de textura: só nos NPCs — o jogador tem o rosto modelado; ligado no bind, quando o atlas chega)
			m.setTexture('faceAtlas', Char3D.tex(this.scene, null)); m.setVector4('faceTx', Char3D._noFace); m.setVector4('faceTx2', Char3D._noFace); m.setVector4('faceVar', Char3D._noFace);
			if (pal) m._faceOf = this;
		}
		return m;
	}
	// Solta a trava do material novo (_mat) — direto no campo: pelo setter o Babylon varreria a cena uma vez à toa (ninguém o usa ainda).
	static _ready(m) { m._blockDirtyMechanism = false; return m; }
	_bindCommon(m, B) {
		const e = m.getEffect(), M = this.model;
		if (!e || !M) return;
		e.setArray4('B', B);
		e.setFloat('unit', M.unit * (this._sc || 1));
		e.setFloat('pScale', Char3D._view.pScale);
		e.setFloat2('viewport', Char3D._view.w || 1280, Char3D._view.h || 720);
		e.setFloat('splat', M.spacing * M.unit * (this.C.splat || 2.1) * (M.splatK || 1));
		e.setFloat('shade', this.actor.shade || 1);
		e.setFloat('fade', this._alpha === undefined ? 1 : this._alpha);
		e.setFloat('expr', B === this._B ? this._expr || 0 : 0);
		e.setFloat('groundY', this.root.position.y - (M.lift || 0) + 0.03);      // (o chão: sem a subida do modelo)
		if (this.pal) e.setFloat('row', this.actor.npcRow || 0);
		if (m._faceOf && !m._faceOn) Char3D.faceBind(m, this);
		if (m === (this._sh3 && this._sh3.material)) e.setVector4('silhouette', Char3D._shadowV.set(0, 0, 0, 0.42 * (this._sun || 0)));
	}
	// SOMBRA PROJETADA: os mesmos pontos, achatados no chão na direção do sol, em preto translúcido. O stencil (4) deixa cada pixel do chão
	// escurecer uma vez só — sem ele, os pontos sobrepostos fariam manchas mais escuras.
	_shadowBuild() {
		const poly = !!this.model.poly, C = BABYLON.Constants, m = this._clone(poly ? this.model.poly : this.model.body, this.name + '_sombra3d');
		const mat = m.material = this._mat(m.name + '_mat', 'shadow', poly);
		mat.zOffset = -4;
		Char3DActor._ready(mat);
		mat.onBindObservable.add(() => this._bindCommon(mat, this._B));
		Stencil.set(m, C.NOTEQUAL, 4, C.REPLACE);
		this._sh3 = m;
	}
	_prop(name) {
		let P = this.props.get(name);
		if (P !== undefined) return P;
		const src = this.model.props.get(name);
		if (!src) return null;
		const tpl = typeof WeaponGLB !== 'undefined' && WeaponGLB.on && WeaponGLB.has(name) ? WeaponGLB.template(this.scene, name) : null;
		if (tpl) {                    // a arma em GLB (art/WeaponGLB.js): a mesma matriz do gerador, em triângulos
			const mesh = tpl.clone(this.name + '_' + name, this.root), B = new Float32Array(48 * 4), B3 = B.subarray(0, 12);
			mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh._char3d = true; mesh.renderingGroupId = this.actor.mesh.renderingGroupId;
			const mat = WeaponGLB.material(this.scene, name, (m) => {
				const e = m.getEffect(); if (!e || !this.model) return;
				e.setArray4('B', B3); e.setFloat('unit', this.model.unit * (this._sc || 1));
				e.setFloat('shade', this.actor.shade || 1); e.setFloat('fade', this._alpha === undefined ? 1 : this._alpha);
				e.setVector3('sunL', Char3D.sun); e.setColor3('tint', typeof SpriteMaterial !== 'undefined' ? SpriteMaterial.sharedTint() : BABYLON.Color3.White());
			});
			mesh.material = mat; mesh.setEnabled(false);
			this.props.set(name, (P = { mesh, mat, B }));
			return P;
		}
		const mesh = this._clone(src, this.name + '_' + name), mat = Char3DActor._ready(this._mat(mesh.name + '_mat')), B = new Float32Array(48 * 4);
		mesh.material = mat;
		mat.onBindObservable.add(() => this._bindCommon(mat, B));
		mesh.setEnabled(false);
		this.props.set(name, (P = { mesh, mat, B }));
		return P;
	}
	// Sombra no chão (o desenho 2,5D tinha a dele): uma mancha macia sob os pés (material compartilhado).
	_shadow() {
		let m = Char3D._shMat;
		if (!m || m.isDisposed) {
			const t = new BABYLON.DynamicTexture('c3d_sombraTex', 64, this.scene, false);
			const g = t.getContext(), r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
			r.addColorStop(0, 'rgba(0,0,0,0.5)'); r.addColorStop(0.6, 'rgba(0,0,0,0.3)'); r.addColorStop(1, 'rgba(0,0,0,0)');
			g.fillStyle = r; g.fillRect(0, 0, 64, 64); t.update(); t.hasAlpha = true;
			m = Char3D._shMat = new BABYLON.StandardMaterial('c3d_sombraMat', this.scene);
			m.diffuseTexture = t; m.useAlphaFromDiffuseTexture = true; m.disableLighting = true; m.emissiveColor = BABYLON.Color3.White(); m.zOffset = -2;
		}
		// (a mancha de TODOS os bonecos numa malha só, instâncias finas reescritas por quadro — antes era uma malha por boneco: uma chamada
		// de desenho a mais por personagem à vista)
		this.shadowMesh = new Char3DBlob(this.root, this.scene, m);
	}

	// ---------------------------------------------------------------- a cada quadro
	// O desenho 2,5D do ator: escondido enquanto o 3D está à mostra — e FANTASMA (SpriteActor._ghost): não pede nem desenha as páginas
	// da folha 2,5D (decodificar e subir para a placa centenas de MB de sprites que ninguém vê). Voltou ao 2,5D: pede de novo.
	_show2d(on) {
		if (on && Char3D.no2d) on = false;                        // (sem 2,5D: o desenho nunca volta — sem modelo pronto, ninguém aparece um instante)
		const a = this.actor, mask = on ? 0x0FFFFFFF : 0;
		if (a.mesh.layerMask !== mask) a.mesh.layerMask = mask;
		if (a._ov && a._ov.layerMask !== mask) a._ov.layerMask = mask;
		if (!a._ghost === !on) { a._ghost = !on; if (on && a._applyUV) a._applyUV(); }
	}
	// Dentro da câmera? (uma esfera de 1,4 m em volta do boneco contra os planos do frustum da cena)
	_inView(a) {
		const F = this.scene.frustumPlanes;
		if (!F || !F.length) return true;
		const p = Char3D.posOf(a), x = p.x, y = p.y + 0.9, z = p.z;
		for (const P of F) if (P.normal.x * x + P.normal.y * y + P.normal.z * z + P.d < -1.4) return false;
		return true;
	}
	_hide3d() {
		this._curK = null; this._fadeT = -1;                      // (voltou do 2,5D: a pose entra direto, sem misturar com a de antes)
		if (!this.shown) return;
		this.shown = false;
		this.root.setEnabled(false);
	}
	update() {
		const a = this.actor, M = this.model;
		// (NPC: malhas montadas no máximo 1 por quadro: um modelo novo que fica pronto não monta todos os bonecos dele de uma vez)
		if (M && M.ready && !this._built && (!this.pal || Char3D._builds++ < 1)) this._buildMeshes();
		else if (this._built && !this.body && !this.polyMesh && M.ready && !this._dressed() && Char3D._builds++ < 1) this._bodyMeshes();      // (a pessoa nova deste boneco não usa GLB)
		const c = a.clip, vis = !a.mesh.isDisposed() && a.mesh.isEnabled() && (a.mesh.isVisible || a._npcWait) && !!c;
		if (!this._built || M.failed || !vis || !c.npc) {
			this._hide3d(); this._show2d(true);
			if (this.glb && this.pal && typeof NpcGLB !== 'undefined') NpcGLB.ensure(this);      // (a rebound body: its GLB follows the new person)
			return;
		}
		// FORA DA CÂMERA (NPCs): nem desenha nem calcula a pose (a malha está no espaço dos ossos, sem caixa útil: o corte é pela posição)
		if (this.pal && !this._inView(a)) {
			this._hide3d(); this._show2d(false);
			if (typeof NpcGLB !== 'undefined' && !Rush.on) NpcGLB.ensure(this);       // (streaming: the GLB is built off screen, ready before the camera turns)
			return;
		}
		// ESMAECER (NPCs): na borda do raio da vida (Zones.life) e ao nascer / ser reposicionado (SpriteActor._born, NPC.relocate) o boneco
		// entra e sai num pontilhado em ~0,9 s — ninguém surge nem some inteiro na tela. Sumiu de vez: nem desenha nem calcula a pose.
		this._alpha = this.pal ? Char3D.alphaOf(a) : 1;
		this.root._fade = this._alpha;
		if (this._alpha <= 0.004) { this._hide3d(); this._show2d(false); return; }
		const key = a.clip3d || c.name + ':' + (c.weapon || 'none');          // (clip3d: um clipe só do 3D — a garupa do mototáxi, RiderActor.setPassenger)
		let K = M.clip(key);
		// (o gerador não tem esse clipe com essa arma: o mesmo sem arma; nem esse, parado — continua 3D em vez de voltar ao 2,5D)
		if (K === 'fail' && c.weapon && c.weapon !== 'none') K = M.clip(c.name + ':none');
		if (K === 'fail') K = M.clip('idle:none');
		// (o clipe novo ainda chegando e nenhuma pose ainda: a parada, se já veio — em vez do desenho 2,5D)
		if ((K === undefined || K === 'wait') && !this._last) { const I = M.clips.get('idle:none'); if (I && typeof I === 'object') this._last = I; }
		if (K === 'fail' || ((K === undefined || K === 'wait') && !this._last)) { this._hide3d(); this._show2d(true); return; }
		if (K && K !== 'wait') this._last = K;
		else K = this._last;                                       // (o clipe novo ainda chegando: segura a última pose)
		// TRANSIÇÃO: trocou de clipe com o boneco à mostra — a pose de agora vira o ponto de partida e a nova entra em fadeS segundos
		// (cair, deitar e levantar — o arremesso, a morte —: a mistura mais longa, Config.art.char3d.fadeFall — o corpo assenta no chão e
		//  sai dele sem o tranco de uma pose de pé para uma deitada)
		if (K !== this._curK) {
			if (this._curK && this.shown && this.C.fade !== 0 && !Char3D.safe) this._fadeStart(Char3D.FALLS.test(K.key) || Char3D.FALLS.test(this._curK.key) ? this.C.fadeFall : this.wet ? this.C.fadeWater : undefined);
			this._curK = K;
		}
		// (de longe — L2/L3 — a pose a cada 2 ou 3 quadros, cada boneco numa fase: o custo de CPU cai e ninguém nota o passo a passo)
		const ev = this.pal && Char3D.polyOn ? Char3D.LOD_EVERY[M._lod | 0] || 1 : 1;
		if (ev <= 1 || !this.shown || this._fadeT >= 0 || (Char3D._frame + this._ph) % ev === 0) this._pose(K, a, K.key === key || K.key.startsWith(c.name + ':'));
		this._place(a);
		if (!this.shown) { this.shown = true; this.root.setEnabled(true); }
		if (this.pal && typeof NpcGLB !== 'undefined') NpcGLB.ensure(this);       // (NPC mulher: o modelo GLB — art/NpcGLB.js)
		if (this.glb) this.glb.sync();                                   // (jogador em GLB: a pose do gerador vai para o esqueleto dele)
		else if (this._glbHold) for (const m of [this.body, this.polyMesh]) if (m && m.isEnabled()) m.setEnabled(false);      // (o GLB do NPC montando: o boneco do gerador não pisca antes)
		this._show2d(false);
	}
	// Quadro do clipe na mesma FASE do SpriteActor (o número de quadros é o mesmo do atlas; misturando os dois vizinhos: suave).
	_pose(K, a, same) {
		const n = K.n, c = a.clip;
		let u;
		if (same) u = c.frames ? (a._lean === c && c.frames > 1 ? (a.time / (c.frames - 1)) * (n - 1) : (a.time / c.frames) * n) : 0;
		// (o clipe do ator ainda chegando do gerador e este — o anterior — em loop, como o do ator: segue andando na MESMA FASE dele, em
		//  vez de congelar — a passada da corrida parava no lugar até o sprint chegar)
		else if (K.loop && c && c.loop && c.frames) u = (a.time / c.frames) * n;
		else u = this._u || 0;
		this._u = u;
		let f0, f1, t;
		if (K.loop) { const x = ((u % n) + n) % n; f0 = Math.floor(x); f1 = (f0 + 1) % n; t = x - f0; }
		else { const x = Math.max(0, Math.min(n - 1, u)); f0 = Math.floor(x); f1 = Math.min(n - 1, f0 + 1); t = x - f0; }
		if (this.C.blend === false) t = 0;
		// os ossos dos quadros vizinhos misturados por QUATÉRNIO (a rotação gira; a mistura de matrizes encolhia o membro no meio). Com
		// `cubic` (padrão), Catmull-Rom pelos 4 quadros em volta (C3Q.cubic): sem o tranco a cada quadro-chave; senão, linear entre os 2.
		const NB = Char3D.BONES, B = K.B, out = this._B, Qk = K.Q || (K.Q = C3Q.ofClip(K)), q = C3Q._q;
		// (K.exact: already sampled at 30/60 fps from the motion itself — a second spline would only round its peaks: linear, shortest path)
		const cub = this.C.cubic !== false && !K.exact && !Char3D.safe && n > 2 && t > 0;
		const fa = K.loop ? (f0 - 1 + n) % n : Math.max(0, f0 - 1), fd = K.loop ? (f1 + 1) % n : Math.min(n - 1, f1 + 1);
		for (let i = 0; i < NB; i++) {
			const o0 = (f0 * NB + i) * 12, o1 = (f1 * NB + i) * 12, d = i * 12;
			if (cub) {
				const oa = (fa * NB + i) * 12, od = (fd * NB + i) * 12;
				C3Q.cubic(Qk, (fa * NB + i) * 4, (f0 * NB + i) * 4, (f1 * NB + i) * 4, (fd * NB + i) * 4, t, q);
				C3Q.toRows(q, out, d);
				for (let r = 0; r < 3; r++) out[d + r * 4 + 3] = C3Q.cr(B[oa + 9 + r], B[o0 + 9 + r], B[o1 + 9 + r], B[od + 9 + r], t);
			} else {
				C3Q.nlerp(Qk, (f0 * NB + i) * 4, Qk, (f1 * NB + i) * 4, t, q);
				C3Q.toRows(q, out, d);
				for (let r = 0; r < 3; r++) out[d + r * 4 + 3] = B[o0 + 9 + r] + (B[o1 + 9 + r] - B[o0 + 9 + r]) * t;
			}
		}
		this._sc = K.sc[f0] + (K.sc[f1] - K.sc[f0]) * t;
		const bind = this._fadeT >= 0 ? K.bind : null, hands = bind && (this._hands || (this._hands = new Float32Array(24)));
		if (hands) for (let i = 0; i < 12; i++) { hands[i] = out[72 + i]; hands[12 + i] = out[144 + i]; }      // (both hands as the clip has them, before the fade)
		this._fadeApply();
		const fn = t < 0.5 ? f0 : f1;
		this._expr = K.ex ? K.ex[fn] : 0;
		this._fx(K.fx && K.fx[fn]);
		// objetos na mão: os do quadro mais perto
		const fp = K.props[t < 0.5 ? f0 : f1] || [], on = this._on || (this._on = new Set());
		on.clear();
		for (const [name, X] of fp) {
			const P = this._prop(name);
			if (!P) continue;
			on.add(name);
			for (let r = 0; r < 3; r++) { P.B[r * 4] = X[r * 3]; P.B[r * 4 + 1] = X[r * 3 + 1]; P.B[r * 4 + 2] = X[r * 3 + 2]; P.B[r * 4 + 3] = X[9 + r]; }
			if (hands && bind[name] && this._fadeT >= 0) this._carry(P.B, bind[name], hands);
			if (!P.mesh.isEnabled()) P.mesh.setEnabled(true);
		}
		for (const [name, P] of this.props) if (P && !on.has(name) && P.mesh.isEnabled()) P.mesh.setEnabled(false);
		// (o corpo do arremesso físico — combat/PhysRagdoll.js — manda nos ossos: voando, ou a pose congelada no chão; senão, o tranco)
		if ((this.actor._ragInst || this.actor._ragPose) && typeof PhysRagdoll !== 'undefined' && PhysRagdoll.write(this)) { /* (a física manda) */ }
		else if ((this.actor._flinch || this.actor._stg) && typeof Flinch !== 'undefined') Flinch.apply(this);      // (o tranco de um tiro/golpe, por cima — art/Flinch.js)
		if (this.actor._writhe && !this.actor._ragInst && typeof Flinch !== 'undefined') Flinch.writhe(this);      // (agonizando no chão: se contorce — art/Flinch.js)
		this._posed = true;                                              // (HeroGLB: os objetos da mão deste quadro ainda na mão do gerador)
		this._poseN = (this._poseN | 0) + 1;                             // (HeroGLB: refaz o esqueleto quando este número muda)
		// as duas últimas poses finais e quando foram feitas: a VELOCIDADE de cada osso no começo de uma transição (_fadeStart)
		const L = this._Bl || (this._Bl = new Float32Array(this._B.length)), Pv = this._Bp || (this._Bp = new Float32Array(this._B.length));
		this._Bp = L; this._Bl = Pv; Pv.set(this._B);
		this._tp = this._tl; this._tl = Char3D.time;
	}
	// CROSS-FADE with a prop: the clip places it in ITS hand, but the hand on screen is still between two poses. Moves the prop (rows 3×4)
	// by the same rigid motion as the hand that carries it; `kind` 'both' = a bar held by the two hands (their midpoint and direction).
	/** @param {Float32Array} X @param {'R' | 'L' | 'both'} kind @param {Float32Array} from hands of the clip pose: R at 0, L at 12 */
	_carry(X, kind, from) {
		const B = this._B, D = this._cD || (this._cD = new Float32Array(9)), Y = this._cY || (this._cY = new Float32Array(12)), a = this._ca || (this._ca = [0, 0, 0]), b = this._cb || (this._cb = [0, 0, 0]);
		if (kind === 'both') {
			let la = 0, lb = 0, dot = 0;
			const u = this._cu || (this._cu = [0, 0, 0]), v = this._cv || (this._cv = [0, 0, 0]);
			for (let r = 0; r < 3; r++) {
				const i = r * 4 + 3; a[r] = (from[i] + from[12 + i]) / 2; b[r] = (B[72 + i] + B[144 + i]) / 2;
				u[r] = from[i] - from[12 + i]; v[r] = B[72 + i] - B[144 + i]; la += u[r] * u[r]; lb += v[r] * v[r];
			}
			la = Math.sqrt(la) || 1; lb = Math.sqrt(lb) || 1;
			for (let r = 0; r < 3; r++) { u[r] /= la; v[r] /= lb; dot += u[r] * v[r]; }
			// (smallest turn that takes direction u to v; nearly opposite hands: no turn)
			const k = dot > -0.95 ? 1 / (1 + dot) : 0, x = k ? u[1] * v[2] - u[2] * v[1] : 0, y = k ? u[2] * v[0] - u[0] * v[2] : 0, z = k ? u[0] * v[1] - u[1] * v[0] : 0, c = k ? dot : 1;
			D[0] = c + k * x * x; D[1] = k * x * y - z; D[2] = k * x * z + y; D[3] = k * x * y + z; D[4] = c + k * y * y; D[5] = k * y * z - x; D[6] = k * x * z - y; D[7] = k * y * z + x; D[8] = c + k * z * z;
		} else {
			const o = kind === 'L' ? 144 : 72, f = kind === 'L' ? 12 : 0;
			for (let r = 0; r < 3; r++) {
				a[r] = from[f + r * 4 + 3]; b[r] = B[o + r * 4 + 3];
				for (let c = 0; c < 3; c++) D[r * 3 + c] = B[o + r * 4] * from[f + c * 4] + B[o + r * 4 + 1] * from[f + c * 4 + 1] + B[o + r * 4 + 2] * from[f + c * 4 + 2];
			}
		}
		for (let i = 0; i < 12; i++) Y[i] = X[i];          // (X is a 4×4: its last row stays)
		for (let r = 0; r < 3; r++) {
			const p = D[r * 3], q = D[r * 3 + 1], w = D[r * 3 + 2];
			for (let c = 0; c < 3; c++) X[r * 4 + c] = p * Y[c] + q * Y[4 + c] + w * Y[8 + c];
			X[r * 4 + 3] = b[r] + p * (Y[3] - a[0]) + q * (Y[7] - a[1]) + w * (Y[11] - a[2]);
		}
	}
	// TRANSIÇÃO entre clipes: guarda a pose de agora (rotação de cada osso em quatérnio, posição e escala) e, por fadeS segundos
	// (Config.art.char3d.fade, 0,2 s), mistura a pose do clipe novo com ela — sem o "pulo" de uma pose para a outra.
	// INÉRCIA (inertialization): a pose guardada não fica CONGELADA — segue com a velocidade que cada osso tinha (das duas últimas
	// poses) e perde o embalo em `fadeTau` s. Congelada, o pé que vinha a 7 m/s parava de uma vez no quadro da troca (o estalo de
	// 10–13 cm medido ao parar de correr, ao arrancar, entre a corrida e o sprint).
	_fadeStart(dur) {
		this._fadeDur = dur; this._k0 = this._k || 0;
		const NB = Char3D.BONES, out = this._B, F = this._fq || (this._fq = new Float32Array(NB * 4)), T = this._ftr || (this._ftr = new Float32Array(NB * 3));
		for (let i = 0; i < NB; i++) { C3Q.fromRows(out, i * 12, F, i * 4); for (let r = 0; r < 3; r++) T[i * 3 + r] = out[i * 12 + r * 4 + 3]; }
		this._fsc = this._sc || 1; this._fadeT = 0;
		// a velocidade: ω (rad/s, eixo × ângulo) e v (unidades/s) de cada osso, entre a penúltima e a última pose
		const W = this._fw || (this._fw = new Float32Array(NB * 3)), V = this._fv || (this._fv = new Float32Array(NB * 3)), Pv = this._Bp, dtp = this._tl - this._tp;
		this._inert = !!(Pv && this.C.inertia !== false && !Char3D.safe && dtp > 1e-4 && dtp < 0.2 && this._tl !== undefined && Char3D.time - this._tl < 0.2);
		if (!this._inert) return;
		const qp = C3Q._p, maxW = 15, maxV = 300;
		for (let i = 0; i < NB; i++) {
			C3Q.fromRows(Pv, i * 12, qp, 0);
			// dq = q · qp⁻¹ (o giro da penúltima para a última)
			const ax = F[i * 4], ay = F[i * 4 + 1], az = F[i * 4 + 2], aw = F[i * 4 + 3], bx = -qp[0], by = -qp[1], bz = -qp[2], bw = qp[3];
			let x = aw * bx + ax * bw + ay * bz - az * by, y = aw * by - ax * bz + ay * bw + az * bx, z = aw * bz + ax * by - ay * bx + az * bw, w = aw * bw - ax * bx - ay * by - az * bz;
			if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
			const s = hypot(x, y, z), ang = 2 * Math.atan2(s, w), k = s > 1e-7 ? Math.min(maxW, ang / dtp) / s : 0;
			W[i * 3] = x * k; W[i * 3 + 1] = y * k; W[i * 3 + 2] = z * k;
			for (let r = 0; r < 3; r++) { const dv = (out[i * 12 + r * 4 + 3] - Pv[i * 12 + r * 4 + 3]) / dtp; V[i * 3 + r] = Math.max(-maxV, Math.min(maxV, dv)); }
		}
	}
	_fadeApply() {
		if (this._fadeT === undefined || this._fadeT < 0) return;
		const dur = this._fadeDur > 0 ? this._fadeDur : this.C.fade === undefined ? 0.2 : this.C.fade;
		this._fadeT += Char3D.dt();
		if (!(dur > 0) || this._fadeT >= dur) { this._fadeT = -1; return; }
		const x = this._fadeT / dur, w = x * x * (3 - 2 * x), NB = Char3D.BONES, out = this._B, F = this._fq, T = this._ftr, q = C3Q._q, p = C3Q._p;
		// (com inércia: quanto a pose de partida já andou — e = τ(1 − e^(−t/τ)), a velocidade inteira no começo, zero no fim)
		const tau = this.C.fadeTau || 0.05, e = this._inert ? tau * (1 - Math.exp(-this._fadeT / tau)) : 0;
		const S = this._fs || (this._fs = new Float32Array(4)), W = this._fw, V = this._fv;
		for (let i = 0; i < NB; i++) {
			const d = i * 12;
			let src = F, so = i * 4, tx = T[i * 3], ty = T[i * 3 + 1], tz = T[i * 3 + 2];
			if (e > 0) {
				// a pose de partida girada por ω·e (quatérnio do eixo-ângulo) e deslocada por v·e
				const wx = W[i * 3] * e, wy = W[i * 3 + 1] * e, wz = W[i * 3 + 2] * e, a = hypot(wx, wy, wz);
				const sn = a > 1e-7 ? Math.sin(a / 2) / a : 0.5, rx = wx * sn, ry = wy * sn, rz = wz * sn, rw = Math.cos(a / 2);
				const bx = F[so], by = F[so + 1], bz = F[so + 2], bw = F[so + 3];
				S[0] = rw * bx + rx * bw + ry * bz - rz * by; S[1] = rw * by - rx * bz + ry * bw + rz * bx;
				S[2] = rw * bz + rx * by - ry * bx + rz * bw; S[3] = rw * bw - rx * bx - ry * by - rz * bz;
				src = S; so = 0;
				tx += V[i * 3] * e; ty += V[i * 3 + 1] * e; tz += V[i * 3 + 2] * e;
			}
			C3Q.fromRows(out, d, p, 0);
			C3Q.nlerp(src, so, p, 0, w, q);
			C3Q.toRows(q, out, d);
			out[d + 3] = tx + (out[d + 3] - tx) * w; out[d + 7] = ty + (out[d + 7] - ty) * w; out[d + 11] = tz + (out[d + 11] - tz) * w;
		}
		this._sc = this._fsc + ((this._sc || 1) - this._fsc) * w;
	}
	// EFEITOS do quadro (no espaço do corpo): o CLARÃO do tiro na boca do cano — dois planos cruzados ao longo do disparo, brilho aditivo.
	_fx(E) {
		let on = false;
		if (E) for (let i = 0; i < E.length; i += 8) {
			if (E[i] !== 1) continue;
			const F = this._flash || (this._flash = Char3D.flashMesh(this.scene, this.root, this.actor.mesh.renderingGroupId)), u = this.model.unit * (this._sc || 1), sz = E[i + 7];
			F.position.set(E[i + 1] * u, E[i + 3] * u, E[i + 2] * u);
			const d = this._dir || (this._dir = new BABYLON.Vector3()), f = Char3DActor._FWD;
			d.set(E[i + 4], E[i + 6], E[i + 5]).normalize();
			BABYLON.Quaternion.FromUnitVectorsToRef(f, d, F.rotationQuaternion || (F.rotationQuaternion = new BABYLON.Quaternion()));
			const L = 12 * sz * u, W = 7 * sz * u;
			F.scaling.set(W, W, L);
			on = true;
			break;
		}
		if (this._flash && this._flash.isEnabled() !== on) this._flash.setEnabled(on);
	}
	// NA ÁGUA: a altura do corpo (y no mundo) é a do fundo ou a da superfície, conforme a régua do clipe (AquaticLocomotionController.ruler);
	// na troca de clipe a régua mistura com o MESMO peso da pose (_fadeApply). O corpo fica inteiro: quem o esconde é a água.
	_waterY(a, x, z) {
		const K = this._curK, L = AquaticLocomotionController;
		if (K && Char3D.FALLS.test(K.key)) { this._k = 0; return L.floatY(x, z); }      // (caído: boia de leve, sem ir ao fundo)
		let k = K ? L.ruler(K.key.slice(0, K.key.indexOf(':')), K.n > 1 ? this._u / (K.n - 1) : 0) : 0;
		if (this._fadeT >= 0) {
			const t = this._fadeT / (this._fadeDur > 0 ? this._fadeDur : this.C.fade === undefined ? 0.2 : this.C.fade);
			k = this._k0 + (k - this._k0) * t * t * (3 - 2 * t);
		}
		this._k = k;
		return L.bodyY(a.aqua, x, z, k);
	}
	// Onde o SpriteActor está: posição (com o relevo e o pulo: o quad mora a 0,5 acima do chão) e rumo.
	_place(a) {
		const m = a.mesh, r = this.root, ly = a.lift ? a.lift.position.y : 0, up = m.position.y - (typeof NpcArt !== 'undefined' ? NpcArt.LAYER_Y : 0.5);
		// CALÇADA: dentro de um quarteirão e fora da pista o chão está curbHeight acima do asfalto (calçadas, praças, lotes) — sobe e desce
		// o meio-fio suave. (Só no chão: num viaduto, telhado, escada ou no ar a altura já vem do desenho.)
		if (m.position.x !== this._sx || m.position.z !== this._sz) {
			this._sx = m.position.x; this._sz = m.position.z;
			// (o PÉ não afunda: a altura é a do ponto mais alto debaixo da pegada — o centro e 8 pontos a FOOT do centro —, então na beira
			// do meio-fio, do degrau ou na encosta o pé de cima fica na superfície. Embaixo de ponte, só o centro.)
			this._surfT = up < 0.1 ? (a.under ? Char3D.surfaceAt(m.position.x, m.position.z) : Char3D.footAt(m.position.x, m.position.z)) : 0;
			this.wet = up < 0.1 && !a.aboard && typeof WaterMath !== 'undefined' && WaterMath.isWet(m.position.x, m.position.z, a.under);
		}
		const dt = Math.min(0.1, Char3D.dt());
		if (this.wet) this._surf = this._waterY(a, m.position.x, m.position.z) - ly;
		else { this._k = 0; this._surf = this._surf === undefined || this._surf < this._surfT - 1 ? this._surfT : this._surf + (this._surfT - this._surf) * Math.min(1, dt * 14); }
		r.rotation.x = this.wet && a.aqua ? a.aqua.pitch : 0;                         // (nadando: o corpo inteiro inclina na linha d'água)
		r.position.set(m.position.x, ly + up + this._surf + (this.model.lift || 0), m.position.z);
		const tall = a.bodyScale || 1;
		if (r.scaling.y !== tall) r.scaling.setAll(tall);                           // (height of the pedestrian: population/Archetypes)
		this.shadowMesh.position.y = 0.04 - (this.model.lift || 0);                  // (a mancha no chão, não na altura da subida)
		// GIRO SUAVE (só o desenho): o rumo do jogo muda em degraus (o jogador gira a até 18 rad/s, o NPC vira na esquina de uma vez) — o
		// boneco persegue o rumo com uma mola amortecida (~45 ms), com começo e fim macios em vez do estalo. A lógica (tiro, colisão) segue
		// o rumo de verdade; voltou a aparecer ou deu meia-volta de mais de 150°: vai direto.
		const hT = a.heading || 0;
		if (this._hd === undefined || !this.shown) { this._hd = hT; this._hv = 0; }
		else {
			let d = hT - this._hd; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
			if (Math.abs(d) > 2.6 && Math.abs(this._hv) < 1) { this._hd = hT; this._hv = 0; }
			else {
				const w = 22, n = dt > 0.02 ? Math.ceil(dt / 0.016) : 1, k = dt / n;      // (mola crítica: w = 1 / 45 ms; passos pequenos: estável)
				for (let i = 0; i < n; i++) {
					let e = hT - this._hd; e -= Math.round(e / (2 * Math.PI)) * 2 * Math.PI;
					this._hv += (w * w * e - 2 * w * this._hv) * k;
					this._hd += this._hv * k;
				}
			}
		}
		r.rotation.y = this._hd;
		// (montado, sentado, nadando, caindo: os pés não estão no chão)
		const sh = !(this.wet && this._surf + ly < -0.15) && !(a._ragInst && up > 1) && !/^(ride_|sit|swim|dive|board|flail)/.test(a.clip.name);
		// sombra projetada ao SOL (na sombra de um prédio, em interiores e de noite ela some aos poucos); a mancha macia fica por baixo
		const sun = this._sh3 && sh ? Char3D.sunK() * Math.max(0, Math.min(1, ((a.shade || 1) - 0.7) / 0.3)) : 0;
		if (this._sh3) { const on = sun > 0.02; if (this._sh3.isEnabled() !== on) this._sh3.setEnabled(on); this._sun = sun; }
		const blob = sh && sun < 0.6;
		if (this.shadowMesh.isEnabled() !== blob) this.shadowMesh.setEnabled(blob);
	}
	// Um ponto do corpo NO MUNDO, na pose deste quadro: o osso b (Char3D.BONE) com o deslocamento off no espaço dele (unidades do
	// gerador; Char3D.FIST = o punho). Para pôr na mão o que não é do gerador (o guarda-chuva) e achar a tela do celular.
	bonePt(b, off, out) {
		const B = this._B, M = this.model;
		if (!B || !M) return null;
		const d = b * 12, o = off || Char3DActor._O, u = M.unit * (this._sc || 1);
		let x = B[d] * o[0] + B[d + 1] * o[1] + B[d + 2] * o[2] + B[d + 3], y = B[d + 4] * o[0] + B[d + 5] * o[1] + B[d + 6] * o[2] + B[d + 7], z = B[d + 8] * o[0] + B[d + 9] * o[1] + B[d + 10] * o[2] + B[d + 11];
		// (no modelo GLB a mão fica onde o PULSO DELE está — o mesmo acerto do que vai na mão, HeroGLBRig._props)
		const G = this.glb, k = G && G._on && G.wrist && G.Pc && (b === 6 ? G.wrist.R : b === 12 ? G.wrist.L : undefined);
		if (k != null && k !== false && G.Pc && G.Pc[k]) {      // (k = null quando o modelo ainda não tem Pc/pulso: o guarda-chuva à noite dava erro)
			const g = G.Pc[k], S = G.scale * (this._sc || 1);
			x += (-g[0] * S) / u - B[d + 3]; y += (g[2] * S) / u - B[d + 7]; z += (g[1] * S - (M.lift || 0)) / u - B[d + 11];
		}
		return this.bodyPt(x, y, z, out);
	}
	// Do espaço do corpo (unidades do gerador: x lado, y frente, z cima) para o mundo.
	bodyPt(x, y, z, out) {
		const u = this.model.unit * (this._sc || 1);
		return BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(x * u, z * u, y * u, this.root.computeWorldMatrix(), out || new BABYLON.Vector3());
	}
	// Onde está, no mundo, um objeto da mão deste quadro (o celular — render/NightLights.js; já no pulso do GLB) — ou null.
	propPt(name, out) {
		const P = this.props.get(name);
		return P && P.mesh.isEnabled() && this.model ? this.bodyPt(P.B[3], P.B[7], P.B[11], out) : null;
	}
	// As malhas do ator (não as do modelo).
	_clear() {
		if (this._sets) { for (const set of this._sets.values()) this._drop(set); this._sets.clear(); }
		for (const P of this.props.values()) if (P) { P.mesh.dispose(); P.mat.dispose(); }
		this.props.clear();
		if (this._xr) { for (const m of this._xr) { m.material.dispose(); m.dispose(); } this._xr = null; }
		if (this._sh3) { this._sh3.material.dispose(); this._sh3.dispose(); this._sh3 = null; }
		if (this.body) { this.body.dispose(); this.bodyMat.dispose(); this.body = null; }
		if (this.polyMesh) { this.polyMesh.dispose(); this.polyMat.dispose(); this.polyMesh = null; }
		this._built = false;
	}
	// Guardado na reserva (Char3D._free): escondido, o desenho 2,5D do ator de volta.
	release() {
		this._hide3d();
		if (this.actor && !this.actor.mesh.isDisposed()) this._show2d(true);
		this.actor = null; this._last = null; this._u = 0;
	}
	// Reaproveitado para outro ator do mesmo modelo.
	rebind(actor) {
		this.actor = actor; this._last = null; this._u = 0; this._expr = 0; this._curK = null; this._fadeT = -1;
		this._glbKey = null;                                         // (another person: NpcGLB.ensure decides the GLB again)
		const g = actor.mesh.renderingGroupId;
		for (const m of this.root.getChildMeshes()) m.renderingGroupId = g;
	}
	dispose() {
		this._clear();
		if (this.glb) { if (this.pal && typeof NpcGLB !== 'undefined') NpcGLB._park(this); else { this.glb.dispose(); this.glb = null; } }
		if (this._flash) this._flash.dispose();
		this.shadowMesh.dispose();
		this.root.dispose();
		if (this.actor && !this.actor.mesh.isDisposed()) this._show2d(true);
	}
}
Char3DActor._FWD = new BABYLON.Vector3(0, 0, 1);
Char3DActor._O = [0, 0, 0];
