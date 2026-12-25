// ============================================================================
// DIRTY MONEY - Configuração central (tunables)
// Um único lugar para ajustar sensação de jogo, câmera e mundo.
// ============================================================================

// Dinheiro do jogo é em reais: brl(1500) → "R$ 1.500" (use em TODA interface que mostra valores).
function brl(n) { return "R$ " + Math.round(n).toLocaleString("pt-BR"); }

// Distância euclidiana de 2 ou 3 componentes. Use no lugar de Math.hypot: o do V8 é ~18× mais lento que sqrt e aloca a cada chamada
// (é variádico) — e distâncias são calculadas centenas de vezes por quadro (IA, polícia, trânsito, colisões, pássaros).
// (Sem a proteção contra overflow do Math.hypot, que só importa para valores acima de ~1e154.)
function hypot(x, y, z = 0) { return Math.sqrt(x * x + y * y + z * z); }
// Posição utilizável (finita e dentro do mundo, com folga)? NaN/Infinity dão false. As buscas em grade (`for (i = floor(x/S); i <=
// floor((x+r)/S); i++)`) com x infinito ou gigante (> ~1e17: `i + 1 === i`) NUNCA terminam — um carro lançado para longe pela física
// congelava o jogo inteiro. Quem recebe posições de entidades confere com isto antes de varrer a grade.
function inWorld(x, z) { const W = Config.world; return x > W.minX - 3000 && x < W.maxX + 3000 && z > W.minZ - 3000 && z < W.maxZ + 3000; }

// Tabelas constantes declaradas como `static get NOME() { return {...} }` montavam um objeto NOVO a cada leitura — e várias são lidas em
// laços de todo quadro (Pickups.TYPES, Birds.SPECIES, CarSheet.MODELS...): lixo para o coletor e engasgos no celular. memoStatics troca
// o getter por um que monta a tabela na 1ª leitura e devolve sempre a mesma (ninguém altera essas tabelas). Use no fim do arquivo da classe.
function memoStatics(cls, ...names) {
	for (const n of names) {
		const d = Object.getOwnPropertyDescriptor(cls, n);
		if (!d || !d.get) throw new Error(`memoStatics: ${cls.name}.${n} não é um getter estático`);
		let v, done = false;
		Object.defineProperty(cls, n, { configurable: true, get() { if (!done) { v = d.get.call(cls); done = true; } return v; } });
	}
}

const Config = {
	// Desempenho (navegador, celular, Capacitor/Tauri): teto de quadros por segundo do jogo inteiro (lógica + render).
	// `lite` (celular, tablet ou aparelho fraco) liga o perfil leve: mapa de sombras menor, menos pedestres/carros e menos colisores vivos.
	// O AutoQuality (core/AutoQuality.js) ainda pode descer mais um nível em tempo real se o aparelho não aguentar os 30 quadros.
	perf: { fpsCap: 30, lite: false, shadowSize: 2048, colliderRadius: 220, dprCap: 2 },

	// Pixel art: tudo (texturas do mundo e sprites) é desenhado nesta densidade,
	// e o jogo é renderizado numa resolução interna baixa e ampliado sem suavizar.
	art: {
		roofCut: false,         // viadutos, pontes e coberturas somem quando o personagem passa por baixo (render/RoofCut.js): desligado

		ppu: 20,               // pixels de textura por unidade de mundo (1u ≈ 1m).
		pixelate: false,       // (o jogo é sempre em alta definição: a tela fica na resolução real, sem o modo pixel art)
		hd: true,              // ALTA DEFINIÇÃO, sempre: tela na resolução real e personagens 2,5D em 2× (atlas prontos em alta: assets/baked).
		smooth: true,          // GRÁFICO SUAVE, sempre: antisserrilhado (MSAA), densidade real do monitor, texturas do chão filtradas e sombras macias. Ver render/Smooth.js.
		carRelief: 1,          // relevo dos carros (CarArt): luz do sol do mundo na carroceria, brilho e reflexo nos vidros. 0 = desenho plano.
		cars3d: true,          // carros em 3D (CarArt3D, assets/cars/carros3d.js): rodas que rolam e esterçam, carroceria balançando na suspensão. false (ou ?cars2d) = sprites do atlas.
		charScale: 0.8,        // escala do DESENHO dos personagens (atlas vetorial). Os carros são de tamanho real; isto aproxima a proporção.
		npcPpu: 26,            // personagens 2,5D (NpcArt): px do atlas por metro — adultos na mesma escala dos veículos. = NpcGenBuild.PPU (pilotos × motos)
		npcAA: 4,              // antisserrilhado dos personagens 2,5D: amostras por lado do pixel no shader (4 = até 16 por pixel; 1 = desligado). Ver NpcArt
		// PERSONAGENS EM 3D (art/Char3D.js): o mesmo boneco do atlas, montado ao vivo na GPU com o esqueleto do gerador — visto de
		// qualquer ângulo pela câmera. splat = tamanho de cada ponto (× o espaçamento). npc: os NPCs MAIS
		// PERTO do jogador ficam 3D (até `max` — o nível gráfico decide: core/Graphics.js npc3d —, num raio de `radius` m); os outros seguem 2,5D.
		trails: { on: true, keep: 0.5, speedFrom: 25, speedTo: 40 },   // o RASTRO do GTA SA (render/Trails.js): só em velocidade alta (m/s); o horizonte fica nítido. `?blur=0` desliga.
		char3d: { on: true, player: true, poly: true, faceTex: true, spacing: 1.0, splat: 2.1, blend: true, npc: { on: true, max: 999, radius: 400, spacing: 1.3, farSpacing: 2.2, farThin: 0.75, veryFarThin: 0.22, nearDist: 17, midDist: 32 }, npcShadow: false, fadeFall: 0.35,
			// fluidez (tests/103_fluidez): cubic = Catmull-Rom entre os quadros do clipe (false: linear); inertia = a pose de partida de uma
			// transição segue com a velocidade que tinha e perde o embalo em fadeTau s (false: congelada, como antes)
			cubic: true, inertia: true, fadeTau: 0.05,
			fadeWater: 0.32,
			// frames per second the generator samples each 3D clip at: 30, or 60 with `?clipfps=60` (twice the memory per clip)
			clipFps: typeof location !== 'undefined' && /[?&]clipfps=60\b/.test(location.search) ? 60 : 30 },
		// REAÇÃO PARCIAL a tiro e golpe (art/Flinch.js): um tranco local nos ossos por cima da animação — pico em `peak` s, some em `life` s;
		// amp = o ângulo (rad) por região com força 1. `?tranco=0` desliga.
		// CAMBALEIO na corrida (Flinch.stagger): tiro em quem está correndo (acima de `minRun` m/s) não para — o corpo
		// balança numa mola de `w` rad/s e amortecimento `zeta`, por cima da corrida; o jogador perde até `dip` da velocidade e é levado
		// `drift` m para onde a bala empurrou, em `dur` s.
		flinch: { on: true, peak: 0.07, life: 0.6, max: 4, amp: { head: 0.55, chest: 0.3, shoulder: 0.45, belly: 0.35, leg: 0.4 },
			stagger: { minRun: 3.2, w: 9, zeta: 0.4, kick: 2.4, max: 0.38, body: 0.35, torso: 0.75, head: 0.45, arm: 1.4, sink: 0.06, dur: 0.55, dip: 0.35, legDip: 0.6, drift: 0.35 } },
		npcDirs: 16,           // direções desenhadas dos personagens 2,5D. Perfil leve: 8 (só as páginas pares dos atlas; os visuais do guarda-roupa saem com 8)
		// CHÃO (art/GroundPhotos.js): os pisos do Rio (tools/paving: asfalto, calçadas, granito, paralelepípedo) e, na grama, na terra e na
		// areia, as fotos CC0, todos com o relevo deles. `?chao=0` volta ao chão só pintado; `?chao=foto`, `?chao=misto` e `,relevo` para comparar.
		groundPhotos: true,
		groundMixed: false,      // (chão realista: a foto é a base — `?chao=misto` volta ao pintado com o grão da foto)
		groundBump: true,
		// PRÉDIOS com volume (art/Facades3D.js, etapa 4): janelas recuadas (relevo + paralaxe nas fachadas) e telhados 3D (cornija,
		// caixas-d'água, condensadoras, antenas). `?predios=0` volta aos de antes; `?predios=relevo` / `recuo` / `,telhado` para comparar.
		facades3d: 'recuo',
		roofs3d: true,
		roofPoly: true,        // TELHADOS EM POLÍGONOS (render/Roofs3D.js): telha, zinco, lona, laje… em relevo e com as peças em cima, menos detalhe longe; `?telhados=2d` = as texturas
		wallPoly: true,        // FACHADAS EM POLÍGONOS (render/Walls3D.js): parede pintada no shader (64 estilos), janelas, sacadas, toldos e ar em 3D, luz da noite por janela; `?fachadas=2d` = as texturas
		procSurf: true,        // SUPERFÍCIES NO SHADER (render/ProcSurf.js): as linhas do campo e o barraco por fora, sem textura; `?superficies=2d` = as texturas
		shopPoly: true,        // VITRINES EM POLÍGONOS (render/Shops3D.js): frente de loja saliente, vitrine com a sala atrás do vidro, porta, letreiro de luz com o nome; `?lojas=2d` = o atlas pintado
		groundVariety: true,   // DESGASTE DO CHÃO (render/GroundVariety.js): manchas largas de idade e sujeira por bairro, por cima dos pisos; `?chao=0` desliga
		animals3d: true,       // bichos em 3D com animação (art/Animals3D.js — a folha de referência); `?bichos=2d` = os sprites de antes
		trees3d: true,         // árvores e palmeiras em 3D em todos os presets (render/Trees3D.js, etapa 5); `?arvores=0` = as desenhadas de antes
		npcHalf: false,        // páginas dos atlas 2,5D em MEIA resolução na GPU (um quarto da memória; NpcArt.half). Preset Low: true
		vramMB: 640,           // orçamento das páginas dos atlas 2,5D na GPU (MB): passou, as sem uso há 15 s saem (NpcArt._lru). Perfil leve: 256
		uploadMB: 3,           // envio das páginas 2,5D à GPU: MB por quadro, em faixas (NpcArt._upStep — sem travar quando um tipo novo aparece). Perfil leve: 1
		internalHeight: (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ? 440 : 560,   // altura interna alvo (px) quando pixelate = true (celular: menor, mais leve).
	},

	camera: {
		// A CÂMERA DO JOGO É DE TERCEIRA PESSOA (o jogo é todo em 3D — core/camera.js e core/FootCamera.js): atrás e um pouco acima de quem
		// anda ou dirige, olhando de leve para baixo, com o HORIZONTE no alto da tela (até onde ele vai: lod/Horizon.js, pelo aparelho). Não
		// atravessa parede (chase.collide). Só os interiores PINTADOS (lojas, a safe house) e o modo de decorar usam a câmera de cima
		// (CompassCamera.setFlat: a arte deles é pintada para ela, norte em cima, a `height` u).
		height: 150,           // (câmera de cima dos interiores pintados) altura (u)
		viewHalf: 15,          // metade da altura visível no chão (zoom padrão).
		minView: 8,            // zoom máximo (aproximado).
		maxView: 34,           // zoom mínimo (afastado).
		zoomSpeed: 22,         // velocidade de zoom por tecla (unidades/s).
		wheelStep: 1.5,        // passo de zoom por "tick" da roda do mouse.
		followLerp: 60,        // suavidade do acompanhamento (alto = praticamente colada).
		// Zoom automático (CompassCamera.setAutoZoom): multiplica o zoom escolhido. A pé aproxima; no veículo afasta conforme a velocidade:
		// carZoom parado, + speedZoom inteiro a partir de speedRef m/s. Os lerps são a rapidez da transição (afastar / aproximar).
		footZoom: 0.78,
		carZoom: 1.0,
		speedZoom: 0.75,
		speedRef: 38,          // m/s (≈ 137 km/h): acima disso o afastamento já é o máximo
		zoomOutLerp: 1.4,
		zoomInLerp: 0.9,
		// Dirigindo: a câmera gira com o veículo (fica atrás dele). A pé, ela fica para onde o jogador a girou (360°: lookPad/lookMouse
		// abaixo; no celular, dois dedos torcidos) e a órbita da FootCamera.
		carSmooth: true,       // gira suave atrás do veículo (false = em passos de 90°, com carTurnTrigger)
		carYawLerp: 1.6,       // rapidez com que a direção da câmera alcança a do veículo (carSmooth), já em velocidade
		carYawSpeed: 10,       // m/s: abaixo disso a câmera gira mais devagar (parado não gira — manobras não balançam a tela)
		carTurnTrigger: 1.13,  // só gira (em passos de 90°) quando o carro se afasta ~65° da direção da câmera: desvios não balançam a tela
		yawLerp: 3.5,          // rapidez do giro da câmera quando ela gira (maior = mais rápido; menor = mais suave)
		// GIRO 360° pelo jogador (CompassCamera.turn, Game._look): analógico direito (rad/s com ele no fim; a resposta é quadrática —
		// pouco inclinado gira devagar), mouse arrastando com o botão direito (rad por pixel); no celular, UM dedo arrastado no lado
		// direito da tela (→ ← gira, ↑ ↓ sobe e desce o olhar: lookTouch/lookTouchPitch) ou dois dedos torcidos (o ângulo torcido, 1:1 —
		// TouchControls). Dirigindo, o giro do jogador toma a câmera (o automático para) e ela só volta para trás do veículo — e para a
		// altura padrão (carPitch) — depois de lookHold s sem mexer (rapidez lookReturn).
		lookPad: 2.8,
		lookMouse: 0.006,
		lookHold: 2.0,
		lookReturn: 2.2,
		carPitch: { min: -9, max: 40 },      // dirigindo: o quanto o jogador sobe (+) ou desce (−) o olhar além do padrão do veículo (graus; CompassCamera.pitchBy)
		lookTouch: 0.0075,                   // celular: um dedo no lado direito gira a câmera (rad por px arrastado) — TouchControls
		lookTouchPitch: 0.22,                // e sobe/desce o olhar (graus por px)
		// BALANÇO ao dirigir (CompassCamera._bounce): a câmera presa ao veículo por uma mola. lag = deslocamento (u) por m/s² de
		// aceleração (arrancada, freada, curva), até maxAcc; stiff/damp = a mola (pouco amortecida: passa do ponto e assenta);
		// roll = inclinação (rad) por rad/s de giro, até rollMax; bump = força dos trancos do asfalto (pulso no zoom, mola hStiff/hDamp);
		// rumble = trepidação (u) a partir de rumbleRef m/s.
		bounce: { lag: 0.07, maxAcc: 22, accLerp: 10, stiff: 26, damp: 3.6, roll: 0.012, rollMax: 0.03, bump: 0.18, hStiff: 60, hDamp: 6, rumble: 0.05, rumbleRef: 30 },
		// A CÂMERA DE 3ª PESSOA (CompassCamera: dirigindo carro, moto, barco, avião e helicóptero; a pé, com a órbita da FootCamera): atrás
		// do veículo, girando com ele, olhando tilt graus para baixo (o horizonte aparece no alto da tela: o campo de visão vertical é fov).
		// back = quanto atrás do veículo (m) e drop = quantos graus abaixo do centro da tela o veículo fica (a altura sai daí:
		// back × tan(tilt + drop), nunca abaixo do teto do veículo + 1,5 m); em velocidade (até speedRef) ela recua speedBack m e abre
		// speedFov graus; na moto/bicicleta, bikeBack m mais perto. Veículo comprido recua junto. O que chega a menos de minZ m dela é
		// cortado (0,35: rente a uma parede ou a um muro, ela não abre buraco no prédio). near/far = o RAIO DA VIDA (m): pessoas, trânsito e itens existem e se mexem até ele (Graphics, por nível; o trânsito nasce
		// além dele) — a paisagem vai mais longe (o horizonte: lod/Horizon.js). yawBoost = quanto mais rápido ela gira atrás do veículo (×).
		chase: {
			tilt: 13, back: 7.4, drop: 9, fov: 52, speedBack: 3, speedFov: 6, bikeBack: -1.2, bikeTilt: 0, yawBoost: 0.9, minZ: 0.35,
			near: 55, far: 125, shadowAhead: 18, shadowHalf: 64,
			// haze: o teto da névoa no horizonte com céu limpo (0..1 — CompassCamera.haze): o longe nunca vira um borrão da cor do céu; só o
			// mapa de verdade aparece, esmaecido (sem paisagem inventada além dele). Tempo fechado e nuvem sobem até 1.
			haze: 0.76,
			// Carro (CompassCamera._aimYaw): derrapando, a câmera olha slipFollow para onde o carro VAI (a velocidade) em vez do nariz; na curva,
			// se adianta para o rumo de daqui a lookAhead s.
			slipFollow: 0.75, lookAhead: 0.22,
			// A PÉ, a mesma câmera, mais perto: footBack m atrás do personagem (correndo: + footRunBack até footRef m/s), ele footDrop graus
			// abaixo do centro da tela; a altura do olhar é a da FootCamera (foot3p.pitch). O zoom do jogador aproxima ou afasta (×).
			// LOGO ATRÁS E UM POUCO ACIMA DA CABEÇA (a perspectiva clássica dos jogos de rua em 3ª pessoa): com o olhar padrão (foot3p.pitch
			// 11°) o olho fica a back × tan(pitch + footDrop) ≈ 2,8 m do chão, 4,6 m atrás dele, olhando de leve para baixo — o personagem
			// no centro de baixo da tela sem tapar a rua (dos pés a ~85% da altura à cabeça a ~52%), a rua e o horizonte (a ~30% do alto) à frente;
			// nunca abaixo de footEyeMin m. Olhando mais para baixo (mouse/analógico/dedo ↕), ela sobe em órbita; correndo, recua um pouco.
			footBack: 4.6, footDrop: 20, footRunBack: 1.2, footRef: 7, footRoof: 1.8, footEyeMin: 1.25, footZoomMin: 0.6, footZoomMax: 2.2,
			// NÃO ATRAVESSA PAREDE (CompassCamera._collide): o segmento da cabeça de quem ela segue até ela é testado contra os sólidos do mapa
			// (prédios, muros, contêineres — CityGrid, mais altos que minH m) e, nos interiores 3D, contra as paredes da sala. Bateu: ela vem
			// para a frente do sólido (pad m antes dele) na hora; liberou, volta devagar (ease 1/s). Perto dele o plano de corte encolhe.
			collide: { on: true, pad: 0.4, minH: 1.4, ease: 2.2, head: 1.5, radius: 0.35, hold: 0.6 },      // (radius: a largura da câmera — 3 raios; hold: s livre antes de voltar)
		},
		// footExitNorth: ao descer de um veículo, a câmera a pé ZERA (volta para o norte em cima, suave) em vez de ficar na direção em
		// que o veículo estava — o giro do veículo não se soma ao andar a pé.
		footExitNorth: true,
		// MOVIMENTO ABSOLUTO (worldMove): o analógico / WASD anda nos eixos FIXOS do mapa — cima = norte, esquerda = oeste, direita =
		// leste, baixo = sul — seja qual for o giro da câmera (ela continua indo para as costas do personagem, mas não muda mais para onde
		// ele anda). false = o controle relativo à câmera de antes (cima = para onde a câmera olha). Vale também para o rolamento, para a mira
		// pelo analógico direito / pelo botão de tiro arrastado no celular e para a direção de arremesso.
		worldMove: false,      // (a câmera A PÉ é de terceira pessoa — foot3p: o analógico é relativo a ela, como no GTA SA e no Zelda)
		// A PÉ: a órbita da câmera de TERCEIRA PESSOA (core/FootCamera.js), independente da de dirigir. pitch: a altura do olhar (graus para
		// baixo do horizonte; pitchMin..pitchMax pelo mouse/analógico ↕ — de quase rente ao chão, vendo o horizonte, a quase de cima); seguir: depois de followDelay s sem mexer, andando, ela vai às costas do
		// personagem (followRate 1/s até followSpeed m/s; parada abaixo de followMinSpeed; |rumo − câmera| > noFlip rad = vindo na direção
		// dela: não dá meia-volta). lookPitchMouse: graus por px arrastado; lookPitchPad: graus/s com o analógico no fim.
		// ARMA DE FOGO NA MÃO (a pé): a câmera vai para o OMBRO, como num jogo de tiro em 3ª pessoa (PUBG, Fortnite) — o retículo fica FIXO no
		// centro da tela e quem mira é a própria câmera (mouse travado no PC, analógico direito no controle, dedo no lado direito ou no botão
		// ATIRAR no celular). back = m atrás do ombro (mirando — ADS: adsBack); side = m para a direita (o retículo passa ao lado da cabeça);
		// height = m do chão ao ombro; pitch = olhar inicial (graus para baixo; pitchMin..pitchMax: de olhar para o alto a olhar o chão);
		// adsFov = × do campo de visão mirando; adsLook = × da sensibilidade mirando; blend = rapidez (1/s) de ida e volta do ombro;
		// lockMouse = rad por px com o mouse travado (pointer lock); stickFire = rad/s do botão ATIRAR arrastado até a borda (celular).
		shoulder: { on: true, back: 2.9, adsBack: 2.0, side: 0.65, adsSide: 0.75, height: 1.6, pitch: 4, pitchMin: -40, pitchMax: 62, adsFov: 0.72, adsLook: 0.55, blend: 9, lockMouse: 0.0024, stickFire: 1.6 },
		foot3p: { on: true, pitch: 11, pitchMin: 2, pitchMax: 68, followDelay: 1.0, followRate: 1.1, followSpeed: 4, followMinSpeed: 0.8, noFlip: 2.5, lookPitchMouse: 0.25, lookPitchPad: 60 },
	},

	// Relógio do jogo: 24h do jogo duram `cycleSeconds` reais. Começa no fim da tarde para
	// a noite chegar logo (faróis, postes e janelas acesas).
	// RELEVO DE VERDADE (map/Relief.js): os morros e as favelas em 3D na tela (a física e a navegação seguem no plano). scale = exagero
	// das alturas do WorldMap; tess = lado máximo (m) do piso subdividido para seguir a encosta; fit = onde a casa nivela entre o chão mais baixo
	// e o mais alto embaixo dela (0,7: encaixada do lado de cima, sobre pilares do lado de baixo). corcovado = altura (m) do platô do Cristo
	// (WorldMap.buildTerrain: o maciço; o complexo sobe junto — Corcovado.base); pao / urca = altura da Pedra do Farol e do Morro da Urca.
	// `?relevo=0` volta ao chão plano de antes.
	// (turn: m by which one diagonal of a cell of the terrain has to be more level than the usual one for the cell to be split along it — WorldMap._turnCells)
	relief: { on: !(typeof location !== 'undefined' && /[?&]relevo=0\b/.test(location.search)), scale: 1.0, tess: 4.2, fit: 0.7, turn: 0.75, corcovado: 300, pao: 110, urca: 38 },

	// NECESSIDADES (player/Needs.js): fome e cansaço DESLIGADOS — sem barras, sem avisos, sem fôlego/mira piores. Comer ainda cura e
	// mexe no corpo (Physique: comer demais engorda), mas a saciedade não cai abaixo de 60 sozinha. `?necessidades=1` liga de volta.
	needs: { on: typeof location !== 'undefined' && /[?&]necessidades=1\b/.test(location.search) },

	time: {
		cycleSeconds: 1800,      // (um dia do jogo = 30 min reais; já foi 12)
		start: 16.8,
	},

	// Luz do sol (direção em que a luz VIAJA). Luz vem do noroeste, sombras caem p/ sudeste,
	// coerente com o sombreamento baked dos sprites (luz no canto superior esquerdo).
	light: {
		// RESPOSTA DAS SUPERFÍCIES (src/gfx/SurfaceLook.ts; `?superficie=0` desliga): brilho do sol e reflexo do céu em tudo que é do mundo.
		surface: { on: true, sun: 1.5, key: 0.32, sky: 0.9, wetDark: 0.42 },
		// CURVA DE FILME da passada final (src/gfx/FilmPost.ts): exposição de dia e de noite, onde o alto começa a dobrar e o que vira branco.
		film: { exposureDay: 1.08, exposureNight: 1.0, shoulder: 0.82, white: 2.6 },
		// THE COLOURS OF A PHOTO OF RIO (gfx/FilmPost.ts says what each number does; `?filtro=0` or the graphics menu turn it off). Fitted to 99
		// street photos with a blue sky (docs/filtro-rio.md): their strong colours are two thirds of what the game had, their greens a bit over half.
		photo: { balance: [0.985, 1, 1.0], cut: [0, 0.3, 0], fill: [0, 0.3, 0.08], squeeze: 1.0, saturation: 0.97, night: 0.5 },
		sunDir: [0.6, -1.8, -0.45],
		// JANELA DA SOMBRA DO SOL (src/gfx/SunShadow.ts), em metros: half = raio na rua por resolução do mapa; no alto ela cresce airGain por
		// metro de altura do olho, até airMax; some nos últimos `fade` do alcance; maxTop = a torre mais alta; darkness = luz que sobra.
		shadow: { half: { 1024: 64, 2048: 80, 4096: 90 }, airGain: 1.1, airMax: 190, fade: 0.2, maxTop: 200, relief: 25, small: 0.6, turn: 0.05, still: 20, darkness: 0.46 },
		// O AR (src/gfx/Atmosphere.ts): a mesma névoa no chão, nos prédios, na água e na base do céu. Densa na cota da água (baseY), cai à
		// metade a cada 1 ÷ falloff m; low = o véu rente ao chão, metade dele a lowRange m; sunScatter = o ar aceso contra o sol;
		// horizon/pale = a bruma clara do dia e quanto dela entra na cor do horizonte (no fim da tarde vale a cor do sol).
		air: { baseY: 0, falloff: 1 / 55, low: 0.42, lowRange: 440, horizon: [0.79, 0.86, 0.91], pale: 0.55, desaturate: 0.45, sunScatter: 0.55 },
		// LUZ FÍSICA (render/Lighting.js; `?luz=ceu` ou `?luz=cor` para comparar, `?luz=0` desliga as duas). Em todos os presets.
		sky: true,             // luz do céu: sombra fria, sol quente, personagens na sombra com a cor dela
		grade: true,           // gradação discreta: contraste e saturação (pós-processamento no fim da cadeia)
		skyParams: { sky: [0.76, 0.88, 0.97], bounce: [0.6, 0.565, 0.505], sun: [1.05, 0.955, 0.84], hemiGain: 0.08, sunGain: 0.12, deeper: 0.06, lowSun: 0.6, fullSun: 0.9 },
		// Imagem nítida (pouco desfoque: o MSAA já tira o serrilhado), pretos firmes, o alto em curva suave e só um resto de vinheta (uma câmera de
		// celular quase não tem); o brilho de verdade (Lighting.setBloom) faz o resto. A cor é a da foto (photo, acima). `?suave=0` tira o desfoque
		// e o brilho.
		gradeParams: { contrast: 1.06, saturation: 0.98, soften: 0.07, bloom: 0.55, lift: 0.008, roll: 0.22, vignette: 0.1 },
		// A COR DA HORA (Lighting.hourGrade), por cima da gradação: [hora, { con, sat (× os de cima), hi/lo (tom do claro/do escuro),
		// dark (cor que sobra no escuro) }]. Manhã limpa e um pouco fria, meio-dia neutro, fim de tarde morno com sombra neutra,
		// noite: o breu frio e quase sem cor, a luz (poste, vitrine, janela) quente — a cena se lê pelas luzes, não pelo luar.
		wallGrime: true,       // umidade, escorrido e pichação nas paredes da periferia (world/WallGrime.js)
		contactShadows: true,  // sombra de contato sob pessoas e carros (world/ContactShadows.js): sempre, mais forte sem sol
		gradeHours: [
			[0, { con: 1.08, sat: 0.9, hi: [1.03, 1.0, 0.94], lo: [0.9, 0.95, 1.05], dark: 0.55 }],
			[4.8, { con: 1.08, sat: 0.9, hi: [1.03, 1.0, 0.94], lo: [0.9, 0.95, 1.05], dark: 0.55 }],
			[6.3, { con: 1.0, sat: 0.94, hi: [1.03, 0.99, 0.95], lo: [0.97, 0.98, 1.03], dark: 0.85 }],
			[8.5, { con: 1.0, sat: 1.0, hi: [1.01, 1.0, 0.98], lo: [0.98, 0.99, 1.02], dark: 1 }],
			[12.5, { con: 1.0, sat: 1.0, hi: [1.0, 1.0, 1.0], lo: [1.0, 1.0, 1.0], dark: 1 }],
			[16.5, { con: 1.02, sat: 1.02, hi: [1.03, 1.0, 0.95], lo: [0.99, 0.98, 1.02], dark: 1 }],
			[18.2, { con: 1.03, sat: 1.0, hi: [1.05, 0.99, 0.9], lo: [0.97, 0.96, 1.03], dark: 0.9 }],
			[19.6, { con: 1.06, sat: 0.92, hi: [1.04, 0.99, 0.93], lo: [0.9, 0.94, 1.05], dark: 0.7 }],
			[24, { con: 1.08, sat: 0.9, hi: [1.03, 1.0, 0.94], lo: [0.9, 0.95, 1.05], dark: 0.55 }],
		],
		// O CÉU DE VERDADE na perseguição (render/SkyDome.js): degradê, sol, nuvens, lua e estrelas; `?ceu=0` volta à cor lisa.
		dome: true,
		// LUZ DE VERDADE À NOITE (render/NightLights.js, etapa 6; em todos os presets — `?noite=0` volta às poças pintadas): postes,
		// vitrines, a favela e os faróis iluminam o chão, as paredes, os carros, as árvores e os personagens. nightGain = força da luz.
		night: true,
		// REFLEXO DA ÁGUA (render/WaterPlugin.js, etapa 7; em todos os presets — `?agua=0` desliga): o céu e o sol no mar e na Lagoa,
		// os prédios, árvores e carros espelhados (Water.mirror) e, à noite, as luzes.
		waterReflect: true,
		nightGain: 1.0,
		// A luz dos postes no chão (NightLights.STREET): 'antes' (disco de 7,5 u) | 'a' (oval mais largo) | 'b' (o padrão: oval ao longo da rua, mais largo e forte).
		street: 'b',
		// JANELAS ACESAS PELA DISTÂNCIA (render/WindowLights.js de perto e o mapa de longe — lod/CityLights.js, FarWindows —, a MESMA conta
		// nos dois: as camadas batem na troca): de `near` a `far` metros do olho o brilho cai até `dim` × o de perto e a borda da janela
		// borra até `blur` (fração da janela) — as camadas de distância se separam (perto nítido e forte, longe macio e apagado). Em metros,
		// igual em todos os níveis gráficos. `?janelalod=0` desliga (o brilho e o recorte de antes, iguais em qualquer distância).
		windowsLod: { near: 45, far: 1100, dim: 0.32, blur: 0.42 },
		// SOMBRA DE CONTATO assada no chão em volta do pé dos prédios (WorldBuilder._contactAO): o prédio "senta" no chão, custo ~zero.
		contactAO: true,
	},

	player: {
		// Velocidades (1 u = 1 m) no ritmo de jogo (2× o real), como no GTA San Andreas: o padrão é TROTAR (20 km/h, sem gastar fôlego);
		// o SPRINT (Shift · L3 · botão CORRER no celular) gasta fôlego e vai do trote ao pique (54 km/h) conforme o IMPULSO — cada toque
		// soma, segurar mantém um sprint médio (InputManager.sprintTick) — e o fôlego (Bags.runSpeed: perde o pace quando ele acaba).
		// ANDAR (7,2 km/h): nos interiores (fora de assalto/missão/fuga — Game._walkIndoors) e com o analógico pouco inclinado (walkTilt).
		maxSpeed: 2.0,         // Velocidade de caminhada (m/s) = 7,2 km/h — com os pés plantados, a 10 km/h a cadência virava marcha atlética.
		jogSpeed: 5.5,         // Trote, o passo padrão (m/s) = 20 km/h — um pouco abaixo do PM a pé (police.officerChaseSpeed): fugir pede sprint.
		sprintSpeed: 15,       // Pique máximo correndo (m/s) = 54 km/h, com o condicionamento no máximo (nível 20).
		sprintStart: 0.89,     // Pique no condicionamento 0 (× sprintSpeed ≈ 48 km/h); cresce até 1 no nível 20.
		sprintMin: 0.42,       // Sprint com o fôlego no fim (× sprintSpeed ≈ 23 km/h, pouco acima do trote).
		sprintTap: 0.34,       // Impulso do sprint (0–1) que cada toque no botão soma...
		sprintHold: 0.6,       // ...o mínimo segurando o botão (sprint médio sem tocar)...
		sprintDecay: 1.1,      // ...e quanto ele cai por segundo até esse mínimo (soltou: até 0, de volta ao trote).
		walkTilt: 0.55,        // Analógico (controle/celular) inclinado menos que isto: anda em vez de trotar.
		// Passada do jogador × a do clipe (Config.anim). Era 2 (as pernas na metade do ritmo da velocidade): o pé de apoio PATINAVA a metade
		// da velocidade do corpo em todo passo. 1 = o ritmo da velocidade: pé plantado no chão (no pique, o teto sprintRate).
		stride: 1,
		sprintRate: 1.7,       // Teto do ritmo do clipe de pique: acima disso a cadência fica frenética (no pique máximo, um pouco de deslize).
		// Teto da CADÊNCIA do jogador (passos por segundo, por clipe de passada; SpriteActor.update). As passadas dos clipes são curtas para
		// as velocidades do jogo (o andar planta a 1,5 m/s, a corrida a 4,2, o passo lateral a 0,6): no ritmo da velocidade, o trote a
		// 5,5 m/s dava 4,6 passos/s e o passo lateral mirando 5–7 — as pernas a 2–3× o natural. Acima do teto o pé desliza um pouco.
		cadence: { walk: 2.7, strafe: 2.4, sneak: 2.4, run: 3.6, sprint: 4.0 },
		staminaBase: 100,      // Fôlego no condicionamento 0 (+staminaPerLvl por nível).
		staminaPerLvl: 8,
		staminaDrain: 6.5,       // Fôlego gasto por segundo no sprint de pique (≈ 15 s no nível 0; ≈ 55 s no nível 20 — o pique de verdade cansa); segurando, ~60% disso.
		accel: 12,             // Taxa de aproximação da velocidade alvo (maior = mais responsivo).
		// Heavy steps (on land, not aiming): the body turns toward the stick at a limited rate and only moves where it faces — no
		// sideways drift; speed builds up and drops with the steps (constant acceleration / braking), less of it while still turning.
		moveAccel: 9,          // m/s² building up speed (walk in ~0.3 s, full sprint in ~1.5 s)
		startAccel: 22,        // m/s² from standing up to the trot (Config.player.jogSpeed): he sets off in ~0.25 s; above it, moveAccel (the sprint builds up)
		stopDecel: 32,         // m/s² stopping: a couple of steps to plant the feet, not a slide (sprint ≈ 0.4 s, walk ≈ 0.1 s)
		turnRateWalk: 9.5,     // rad/s turning at walking speed (and standing: a quick pivot)...
		turnRateSprint: 3.4,   // ...and at full sprint (wide, committed turns)
		turnRateStand: 18,     // rad/s standing still or nearly (below 1.2 m/s): a quick about-face (~0.17 s) before setting off
		skidDot: -0.6,         // Skid: cos(facing → stick) at or below this = a sharp reversal (~127° or more)...
		skidMinSpeed: 7,       // ...while running this fast (m/s).
		skidFriction: 46,      // Braking (m/s²) along the old direction during the skid, before turning to the new one.
		skidExitSpeed: 0.8,    // The skid ends below this speed (m/s); then he pivots and sets off in the new direction.
		runEnter: 1.5,         // Run vs walk clip by the ACTUAL speed (× walking speed), with hysteresis: in above this...
		runExit: 1.2,          // ...out below this — slowing down, he keeps the running stride until he drops into a walk.
		turnLerp: 16,          // Velocidade de giro do corpo em direção ao movimento.
		radius: 0.55,          // Raio de colisão contra prédios.
	},

	// Ritmo das animações de andar/correr dos personagens 2,5D: a velocidade (m/s) em que os pés ficam PLANTADOS com o clipe no ritmo
	// normal (passada do adulto — NpcGenAnims.gait). O jogo toca o clipe em velocidade ÷ isto: quem anda mais rápido dá passos mais
	// rápidos, sem "patinar".
	anim: { walk: 1.6, run: 4.3, sprint: 6.4 },

	// Liberty City: grade de quarteirões (fonte do mundo 3D e do GPS).
	// As bordas da grade são quarteirões de costa (praia/porto/mata) sem rua externa.
	city: {
		cols: 8,               // nº de quarteirões no eixo X.
		rows: 10,              // nº de quarteirões no eixo Z.
		pitch: 42,             // distância entre eixos de rua (quarteirão + rua).
		curbHeight: 0.18,      // altura da calçada (relevo).
		cornerRadius: 4,       // raio do meio-fio nas esquinas (m): rua de cidade
		floorH: 3,             // altura de um andar (prédios são múltiplos disto).
		waterMargin: 260,      // quanto de mar é desenhado além da ilha.
	},

	// Mundo grande: a cidade fica no centro, o continente (área rural, serras, favela) a oeste/norte/sul e a ilha praiana a leste,
	// do outro lado do canal. O terreno é um campo de altura/bioma em células de `cell` u, desenhado em pedaços (chunks) de
	// `chunk` u só ao redor do jogador (src/map/WorldMap.js e TerrainBuilder.js).
	world: {
		minX: -1500, maxX: 1000, minZ: -1250, maxZ: 1250,    // 2500 × 2500 u
		cell: 4,               // resolução do campo de relevo/bioma (u por célula).
		chunk: 128,            // lado de um pedaço de terreno (u).
		loadRadius: 230,       // pedaços dentro deste raio do foco são construídos (a câmera enxerga no máx. ~70u).
		unloadExtra: 120,      // folga antes de descartar um pedaço distante.
		buildBudgetMs: 5,      // tempo máx. por frame construindo pedaços.
		meshChunk: 512,        // lado (u) dos pedaços de malha mesclada da cidade (1 malha por material e pedaço; o frustum descarta os de fora)
		meshChunkOffset: 256,  // desloca essa grade: sem isto o centro da cidade (0,0) caía na quina de 4 pedaços e cada material lá era desenhado 4× (−40% de draw calls no centro)
		detailChunk: 128,      // ...e das camadas densas em vértices (meio-fio, postes): ver WorldBuilder._batch
		// ...e dos ACABAMENTOS (platibandas, fios, pilares, caixas-d'água, semáforos: a camada mais densa do mapa — 5,8 milhões de vértices).
		// Com 128 u, a favela desenhava 5 pedaços (660 mil vértices) para mostrar uma janela de ~40 × 60 u, e o mapa de sombras outros
		// tantos. Com 64 u entram só os pedaços que tocam a tela: metade dos vértices, sem mais desenhos por quadro (os vazios não entram).
		trimChunk: 64,
		seed: 20261003,

		heightScale: 1.0,      // exagero do relevo no sombreado.
		contour: 3,            // intervalo (u de altura) das curvas de nível.
		cliffSlope: 1.05,      // inclinação (u/u) a partir da qual a encosta vira paredão intransponível.
	},

	spawn: {
		radius: 150,           // raio de spawn de NPCs/polícia ao redor do centro.
	},

	// GPS no canto inferior esquerdo.
	minimap: {
		size: 210,             // tamanho do widget em px.
		rangeUnits: 110,       // quantas unidades de mundo cabem na largura do GPS (zoom).
	},

	npc: {
		count: 70,             // Pedestrians in the pool = the cap within 130 m at the top preset (population/PedestrianBudget.js).
		graphicsScale: 1,      // Share of that cap this preset allows (Graphics._crowd).
		radius: 0.4,
		height: 1.6,
		accel: 40,             // maxAcceleration do agente.

		wanderSpeed: 1.6,      // Velocidade andando (m/s; um pouco mais devagar que o jogador).
		jogSpeed: 3.4,         // Velocidade de quem corre na orla (trote).
		swimSpeed: 1.5,        // Velocidade nadando no peito (com pressa — voltando, assustado — nada crawl, mais rápido; na água rasa, anda devagar).
		sunTime: [40, 110],    // Segundos deitado ao sol.
		swimTime: [45, 110],   // Segundos na água.
		fleeSpeed: 5.2,        // Velocidade em pânico (o jogador correndo alcança).
		legShotFall: true,     // Tiro na perna derruba (NPC._shotReact: cai com o corpo físico, levanta e foge correndo).

		wanderRadius: 30,      // Raio para sortear destinos de perambulação.
		reachDist: 2,          // Distância p/ considerar "chegou" ao destino.
		wanderTime: 7,         // Tempo máx. perambulando até re-sortear destino.

		panicRadius: 13,       // Raio de contágio do pânico numa tentativa de roubo.
		fleeTime: 4,           // Tempo mínimo fugindo antes de voltar a perambular.

		// Inteligência de pedestre.
		hurrySpeed: 2.6,       // Velocidade ao terminar de atravessar com o sinal já fechando.
		idleChance: 0.35,      // Chance de parar e ficar de bobeira ao chegar no destino.
		idleTime: [2, 6],      // Tempo parado (s), mín–máx.

		// Medo: o que faz um pedestre fugir (precisa VER, exceto tiro que é ouvido).
		violenceRadius: 14,    // Raio em que vê soco/chute/taco/assalto.
		shotRadius: 42,        // Raio em que ouve um tiro.
		chaseRadiusCar: 16,    // Foge de viatura em perseguição até esta distância.
		chaseRadiusOfficer: 11, // ...e de policial correndo atrás de você.
		recycleDist: 130,      // Radius of pedestrian life: = PEDESTRIAN_RADIUS_M (the beggars of StreetIdle use it too).
		wantedRadius: 9,       // Foge de VOCÊ (procurado) até esta distância.
		herdRadius: 4.5,       // Pânico contagia vizinhos até esta distância.
		herdChance: 0.35,      // (a rua não sai toda correndo por causa de um susto)

		// Quem REVIDA uma agressão (npc/Temper.js). Sorteio fixo por pessoa; a periferia (favela, periferia, porto) conta na hora.
		temper: {
			men: 0.6,              // homens que revidam. A mão livre, no braço; contra faca/taco/arma de fogo, só os armados
			menPeriphery: 0.78,    // ...na periferia (favela, periferia, porto, indústria, roça)
			knife: 0.25,           // ...dos que revidam: andam com faca
			gun: 0.12,             // ...e com revólver
			bat: 0.06,             // ...e com taco (na periferia, as três × periphery)
			periphery: 1.7,
			// HOSTIS (só na periferia): dos que revidam, os que procuram briga — encaram, provocam e intimidam quem passa (npc/Talk.js) e,
			// contrariados, partem pra cima JÁ com a arma na mão. À noite, × hostileNight.
			hostile: 0.3,
			hostileNight: 1.6,
			women: 0.1,            // mulheres que revidam (sempre com faca ou taco)
			womenPeriphery: 0.4,   // ...na periferia
			womenBat: 0.55,        // fração delas com taco (o resto, faca)
			oldK: 0.4,             // idosos: esta fração da chance
			closeVsGun: 4,         // faca/taco contra arma de fogo: só com o atirador a menos disto (m); mais longe, foge
		},
	},

	// ESTACIONAMENTO DE RUA e o flanelinha que cobra (world/ParkingZones.js, npc/ParkingGuards.js).
	flanelinha: {
		hours: [7, 22],        // horário em que eles estão na rua
		on: 125, off: 155,     // m do jogador: os carros e o flanelinha aparecem / ele volta ao pool
		cars: 12,              // carros parados nas vagas, ao todo (os mesmos vão de um trecho para o outro)
		price: 5,              // R$ (o dobro no Centro, no comércio e na orla; mais caro onde você já deu calote)
		extort: 60,            // R$ que o bando pede, no mínimo (5× a cobrança)
		patience: 16,          // s esperando a resposta
		gang: 2,               // quantos ele chama
		bat: 0.3,              // chance de cada um ter um taco
		odds: { scratch: 0.45, gang: 0.35 },      // não pagou: o carro da garagem é riscado · vem o bando · (o resto) só xinga. Carro que não é seu: só o bando ou nada
	},

	// BRIGA DE TRÂNSITO (npc/RoadRage.js): numa batida entre dois veículos, quem dirige desce para tirar satisfação.
	roadRage: {
		chance: 0.45,          // das batidas entre veículos (com motorista da cidade de um dos lados) que viram briga
		motoChance: 0.8,       // ...com moto/bicicleta no meio (motoboy, entregador, mototaxista, ciclista)
		minDv: 4.0,            // batida (m/s de queda de velocidade) a partir da qual alguém desce
		radius: 45,            // só perto do jogador (m): longe, ninguém vê — o trânsito segue (< traffic.abandonDist: o carro parado não some)
		max: 2,                // brigas ao mesmo tempo
		argue: [2.2, 4.5],     // s encarando e xingando antes do primeiro soco
		giveUp: 18,            // o outro sumiu (o carro do jogador foi embora): desiste a esta distância (m)
		life: 60,              // s no máximo: depois todo mundo volta para o seu veículo
	},

	// LUTA corpo a corpo (combat/Combat.js, Game._onAttack). `?luta=0` volta à de antes.
	//   AVANÇO: o golpe leva o jogador até o alvo (até `lunge` m além do alcance, num cone de ±70° à frente), no tempo do preparo.
	//   TRAVA: quem levou o último golpe continua sendo o alvo por `lockTime` s (até `lockRange` m), mesmo meio de lado.
	//   IMPACTO: o golpe que entra congela o jogo um instante (`stop` s; o chute que fecha o combo, `stopFinisher`).
	//   DERRUBADA: o chute de um pedestre só derruba o jogador com a vida abaixo de `npcKnockHp` (fração) — antes, qualquer chute
	//   derrubava (e eles chutam 1 em cada 4 golpes); o taco e o cassetete da polícia continuam derrubando.
	melee: { v2: true, hold: 0.32, lunge: 1.8, lockTime: 1.6, lockRange: 4.5, stop: 0.07, stopFinisher: 0.16, npcKnockHp: 0.35,
		// ESQUIVA PERFEITA (Combat._strikeTest → Game.onPerfectDodge): rolar e o golpe de alguém passar por dentro do rolamento = um instante
		// de câmera lenta (slow × por dur s) e, por window s, o próximo golpe do jogador é CONTRA-ATAQUE (× dmg de dano e o equilíbrio como
		// contra-ataque — Posture).
		perfectDodge: { slow: 0.25, dur: 0.35, window: 1.2, dmg: 1.5 } },
	// A RUA REAGE (npc/StreetReact.js). Carro do jogador acima de minSpeed m/s vindo em alguém (até lookTime s à frente, numa faixa de
	// meia-largura do carro + margin m): depois de reactT s (sorteado entre os dois), ele pula para fora; `freeze` travam de susto; sayChance
	// xingam. BUZINA: sai da frente quem está até hornRange m à frente (meia-largura + hornMargin); até hornLook m, alguns reclamam;
	// hornBack = chance do carro parado na frente buzinar de volta. TIRO: motoristas até shotRadius m ficam em pânico scaredTime s
	// (aceleram × scaredSpeed e furam o sinal).
	react: { minSpeed: 5, lookTime: 1.3, margin: 1.1, reactT: [0.15, 0.45], freeze: 0.1, sayChance: 0.45, hornRange: 22, hornMargin: 2.4, hornLook: 12, hornBack: 0.35, shotRadius: 38, scaredTime: [7, 12], scaredSpeed: 1.6 },
	// MIRA com arma de fogo (combat/Aim.js): sempre manual — sem ímã nem trava. RETORNO: kick = o tranco da câmera a cada tiro (no sentido
	// contrário ao tiro, por arma; o RPG já tem o dele); o controle vibra junto. Acerto: só o estalo (sem marcador na mira).
	aim: {
		// GunFeel (combat/GunFeel.js): aimFov = quanto o FOV fecha mirando; fovKick = soco de FOV por tiro (mola: spring/damping); hitstop = micro-pausa
		// (s de tempo real) em abate/crítico; mark = s do marcador de acerto na mira.
		feel: { aimFov: 0.045, fovKick: 0.02, spring: 150, damping: 15, hitstop: { kill: 0.06, crit: 0.05 }, mark: 0.22 },
		// COICE QUE SOBE A MIRA (câmera de ombro): cada tiro levanta o olhar kick × climb graus (e o desvia de lado até × climbYaw) — numa
		// rajada a mira sobe e o jogador puxa para baixo para segurar o spray. Mirando (ADS) sobe × climbAds; a pontaria tira até climbSkill.
		climb: 11, climbYaw: 0.35, climbAds: 0.7, climbSkill: 0.4,
		kick: { pistol: 0.07, pistol_sil: 0.05, revolver: 0.12, smg: 0.035, rifle: 0.045, ak47: 0.05, shotgun: 0.2, minigun: 0.025 },
	},
	// POSTURA E INTERRUPÇÃO (combat/Posture.js, FightState): quem briga tem uma barra oculta de EQUILÍBRIO (max: civil / durão — assaltante,
	// armado). Cada golpe gasta `cost[golpe]` (bala: gun); acertar durante a ANTECIPAÇÃO do golpe dele (wind-up) é CONTRA-ATAQUE: × counter e
	// o golpe dele é cancelado. Sem levar golpe por regenDelay s, volta regen/s. Zerou: golpe leve → ATORDOADO (stun s, o próximo golpe
	// pesado derruba, todo golpe dá × stunDmg); golpe pesado (chute, taco, cassetete) → ARREMESSADO com força knock (m/s).
	// windup = [mín, máx] s que o NPC "segura" o golpe antes de soltar (a janela para reagir); tokens = quantos atacam ao mesmo tempo.
	// Arremessado contra parede ou carro acima de splat m/s: dano splatDmg + splatK × (velocidade − splat) e fica caído mais splatRest s.
	// Ao levantar: iframes s sem levar golpe (nada de apanhar no chão sem fim). Caído: bala só pega de até proneShot m.
	posture: {
		max: { civil: 32, tough: 48 }, regenDelay: 1.3, regen: 16, counter: 1.7, stun: 1.4, stunDmg: 1.3, knock: 7.5,
		cost: { punch: 9, punchL: 7, hook: 11, uppercut: 12, elbow: 9, knee: 14, roundhouse: 19, kick: 17, power: 26, flykick: 30, swing: 30, stab: 14, baton: 15, gun: 10 },
		windup: [0.26, 0.4], tokens: 2, splat: 5, splatDmg: 8, splatK: 3, splatRest: 1.2, iframes: 0.8, proneShot: 4,
		flank: 1.5, circle: 2.6, moraleR: 15,
	},

	// TÁTICO do jogador a pé (player.js e combat/Cover.js): AGACHAR (Q · L3 no controle) = furtivo; agachado encostado num prédio,
	// muro, caçamba, contêiner ou carro parado = EM COBERTURA; ROLAR (V longe de grade/muro · RB) = esquiva de balas.
	// A RUA COM VIDA PRÓPRIA (npc/Chaos.js): os pedestres interagem entre si perto do jogador.
	chaos: {
		radius: 60,            // u do jogador: só aí acontece (longe ninguém vê)
		bumpR: 1.0,            // u: dois andando assim de perto se trombam
		bumpCd: 16,            // s entre um esbarrão que vira cena e o próximo (a rua é calma: a cena é rara)
		bump: { sorry: 0.8, argue: 0.17 },      // o resto: briga (só se um deles é de briga — Temper — ou está bêbado)
		ring: { max: 6, from: 18, r: [3.0, 4.6], join: 0.05 },       // a roda em volta da briga: quantos, de quão longe vêm, raio, chance de um entrar
		domino: { r: 0.95, chance: 0.15, cd: 2.5 },                    // na correria, quem foge derruba quem está parado no caminho
		every: [70, 130],      // s entre as figuras (dança, bêbado, desmaio, dinheiro voando)
		drunk: { max: 1, life: [70, 130], fight: 0.3, fall: 0.12 },
		dance: { life: [12, 24], join: 0.4, maxJoin: 4, r: 13 },
		faint: { life: [12, 22] },
		cash: { notes: [5, 8], amount: [8, 40], grabbers: 6, r: 24 },
	},

	// FURTIVIDADE (crime/Stealth.js): derrubar por trás, arrastar corpo, corpo achado.
	stealth: {
		reach: 1.6,            // u: até esta distância das costas de alguém, agachado, dá para derrubar
		behindCos: -0.25,      // você precisa estar atrás dele: cos do ângulo entre a frente dele e você abaixo disto (≈ ±105° das costas)
		hold: 0.6,             // u: ele fica colado à sua frente no mata-leão
		grabT: 0.55,           // s até ele apagar (cai deitado)
		koTime: [45, 70],      // s desacordado
		noiseR: 3.5,           // u: só quem está colado (e olhando) se assusta — o resto não ouve
		grabR: 1.7,            // u: perto assim de um corpo, E arrasta
		rope: 1.15,            // u: arrastando, o corpo vem a esta distância atrás de você
		dragSpeed: 0.6,        // arrastando pelos pés, anda a esta fração do passo de andar (de costas)
		carrySpeed: 0.85,      // no ombro, a esta fração do passo de andar (e nenhum dos dois corre)
		keepMax: 5,            // corpos "escolhidos" (pegos por você) que não somem — o 6º libera o mais antigo
		throwV: [3.2, 1.6],    // m/s do arremesso do ombro: à frente, para cima
		trailStep: 0.22,       // m: a cada tanto arrastado, um pedaço do rastro de sangue (quem sangra)
		carryH: 1.2,           // u: altura do corpo no ombro
		sinkDepth: 0.6,        // m de água: soltar o corpo aqui o afunda (some)
		trunkR: 1.9,           // u: perto assim da traseira de um carro parado, E põe/tira o corpo do porta-malas
		bangEvery: 3,          // s entre as batidas de quem acordou no porta-malas
		bangHear: 14,          // u: a polícia a até isto do carro ouve as batidas
		// MODO FURTIVO — o barulho dos passos: de costas, a polícia/facção te "sente" até esta distância (u) conforme o passo
		noise: { still: 3, walk: 4.5, jog: 7.5 },      // correndo no talo: Config.wanted.nearSense; agachado: Config.tactics.stealthNear
		sightNpc: 15,          // u: um pedestre olhando para o corpo o acha até aqui (sem parede no meio)
		sightCop: 22,          // u: um policial, até aqui
	},

	tactics: {
		sneakSpeed: 0.55,      // agachado anda a esta fração do passo normal (não corre: correr levanta)
		stealthSight: 0.55,    // agachado, a polícia e a facção só te notam até esta fração do alcance de visão de sempre...
		stealthSightWanted: 0.75,   // ...ou esta, já procurado (a polícia está atenta)
		stealthWitness: 0.5,   // ...e as testemunhas de um crime (assalto, furto, briga), idem
		stealthNear: 1.3,      // agachado, a polícia/facção só "sente" você de costas até esta distância (u; de pé: Config.wanted.nearSense)
		theftBonus: 0.25,      // furto agachado: + esta chance de dar certo
		coverReach: 1.3,       // distância (u) até a superfície da cobertura para estar "em cobertura"
		coverSnap: 2.4,        // apertando Q até esta distância de uma cobertura, o personagem vai até ela
		coverMinH: 0.8,        // altura mínima (u) de um obstáculo para servir de cobertura (grade vazada não serve; mureta da ponte, 1 u, serve)
		coverStick: 0.62,      // COLADO na cobertura (Player._coverMove): distância do centro do personagem até a superfície
		coverLeave: 0.3,       // segundos puxando para LONGE da cobertura até soltar dela
		coverCorner: 0.35,     // segundos segurando a direção na PONTA da cobertura até contornar a quina (carro, fim de muro)
		coverExposed: 0.5,     // levantado para mirar/atirar da cobertura: chance de uma bala vinda do lado dela passar
		rollTime: 0.6,         // duração do rolamento (s)
		rollDist: 4.4,         // distância percorrida rolando (u)
		rollIframes: [0.05, 0.48],   // janela (s desde o início) em que as balas passam por você
		rollCooldown: 0.35,    // intervalo mínimo entre dois rolamentos (s)
		rollStamina: 12,       // fôlego gasto por rolamento
	},

	// Assalto (E, com arma na mão: a vítima se rende e entrega tudo) e furto (C: carteirada, sem arma).
	robbery: {
		holdRange: 5,          // Alcance para apontar a arma e render o pedestre mais próximo.
		holdLeash: 7.5,        // Se você se afastar mais que isto da vítima, o assalto é cancelado.
		holdTime: 4.5,         // Segundos que a vítima leva para entregar tudo (você precisa manter a mira).
		holdLoot: [90, 340],   // Dinheiro do assalto, mín–máx.
		witnessRadius: 14,     // Testemunhas (pedestres que veem) até esta distância: fogem e LIGAM para a polícia ao fim — só atende quem
							   // estiver a até police.callRadius (sem viatura/policial por perto, ninguém vem e não há estrela).
		theftRange: 2.2,       // Alcance da carteirada.
		theftChance: 0.4,      // Chance de sucesso do furto (por enquanto aleatória; depois virá do status do personagem).
		theftLoot: [8, 55],    // Dinheiro do furto, mín–máx.
	},

	// Trânsito: carros-IA em mão direita, uma faixa por sentido.
	traffic: {
		count: 40,             // Carros circulando (cidade grande: rua movimentada — os longe da tela dormem e custam quase nada).
		rainExtra: 0.5,        // Chovendo forte: + esta fração da frota em carros a mais (quem andaria a pé vai de carro — TrafficManager._rainCars).
		parked: 18,            // Carros estacionados no meio-fio (roubáveis, não bloqueiam a pista).
		passenger: 0.3,        // Fração dos carros circulando com PASSAGEIRO (banco da direita): no roubo/fuga saem os dois (Game._passengerTick).
		motos: 4,              // Motos circulando (com piloto) e estacionadas (vazias, roubáveis).
		motosParked: 3,
		bicycles: 4,           // Bicicletas circulando (pedalando devagar pelas faixas) e estacionadas.
		bicyclesParked: 3,
		couriers: 6,           // Entregadores de aplicativo (moto, baú vermelho): correm de restaurante em restaurante pela cidade.
		cruiseMin: 9,          // Velocidade de cruzeiro (m/s), mín–máx por motorista.
		cruiseMax: 14.5,
		bendGrip: 3.2,         // Aceleração lateral nas curvas (m/s²): a esquina de 7 m de raio sai a 17 km/h, a rotatória a 27.
		overspeed: 1.3,        // O motorista mais apressado passa no máximo a 1,3 × a velocidade da placa (entregadores, motos e carros esportivos).
		accel: 5,              // Aceleração suave da IA (m/s²).
		brake: 11,             // Frenagem máxima (m/s²).
		stopGap: 1.6,          // Distância de parada atrás do carro da frente (para-choque a para-choque).
		honkAfter: 2.4,        // Buzina se ficar bloqueado por mais que isto (s) com via livre pelo semáforo.
		honkCooldown: 3.5,
		abandonDist: 48,       // Carro abandonado some do meio da pista quando você se afasta tanto.
		// Mundo grande: o trânsito só existe PERTO do jogador. Quem passa de `recycleDist` reaparece numa rua entre spawnMin e spawnMax.
		spawnMin: 90, spawnMax: 170, recycleDist: 205, relocPerSec: 3,
		rio: true,             // regras do Rio (world/RioTraffic.js): viagens com destino e pico, pela mão e pelas conversões do atlas viário
		// FECHADA (vehicle/Fechada.js): rápido demais para o mundo acompanhar — o raio da vida (Zones.lifeB) passa em menos de edgeTime s,
		// e nunca abaixo de minSpeed m/s — por hold s seguidos: um motorista à frente (approach m/s até o jogador chegar a react s dele)
		// fecha o jogador e freia. Acaba com o jogador abaixo de stopSpeed m/s (parou ou bateu); a próxima, depois de cooldown s.
		cutoff: { on: true, minSpeed: 30, edgeTime: 3.4, hold: 2, cooldown: 15, react: 2.3, stopSpeed: 8, approach: 9 },
	},

	// Semáforos dos cruzamentos (ciclo: eixo N-S, depois eixo L-O).
	signals: {
		green: 10,             // Verde (s) de cada eixo.
		yellow: 2.2,           // Amarelo.
		allRed: 1.3,           // Tudo vermelho entre as fases (limpa o cruzamento).
		pedFlash: 5,           // Últimos segundos do verde em que o pedestre NÃO deve começar a atravessar (andando a ~1,6 m/s).
	},

	physics: {
		gravity: -9.81,
	},

	vehicle: {
		count: 3,              // Carros estacionados pelo mapa.
		mass: 900,
		maxSpeed: 26,          // Velocidade máx. à frente (m/s).
		maxReverse: 9,         // Velocidade máx. de ré (m/s).
		pushSpeed: 1.25,       // EMPURRANDO um carro com o freio de estacionamento solto (Vehicle.shove): velocidade de quem empurra (m/s, popular)…
		pushAccel: 1.1,        // …o embalo (m/s², devagar: o carro pesa)…
		rollDrag: 0.55,        // …e, largado rolando, o atrito dos pneus que o para (m/s²).
		bikeReverse: 1.4,      // moto e bicicleta "de ré": o piloto anda para trás com os pés no chão (m/s)
		// Bicicleta do jogador no morro (Vehicle.drive): g = fração da gravidade ao longo da encosta (rolamento e ar descontados); roll =
		// desaceleração solta no plano (m/s², só o rolamento: ela embala); na subida a máxima cai a 1/(1 + upK × inclinação), no mínimo minUp;
		// na descida pode passar da máxima até downTop ×.
		bikeGrade: { g: 0.75, roll: 0.35, upK: 2.2, minUp: 0.35, downTop: 1.6 },
		// Carro e moto do jogador no relevo de verdade (Relief): gravidade (fração) ao longo da encosta, a máxima na subida ÷ (1 + upK × inclinação)
		// e, na descida, até downTop × a máxima.
		carGrade: { g: 0.45, upK: 0.7, downTop: 1.15 },
		hpMul: 2.2,            // Resistência de TODOS os veículos × a do catálogo (spec.hp): lataria mais dura (batidas e tiros).
		turnSpeedRef: 6,       // Velocidade (m/s) para direção com autoridade total.
		bikeLat: 13,           // MOTO/bicicleta do jogador: aceleração lateral máxima na curva (m/s²; ~1,3 g: o pneu e a inclinação de uma
		                       // esportiva). A 50 km/h faz uma esquina de 15 m: é preciso frear antes de virar. Vehicle._applyMotion
		bikeLeanIn: 7,         // ...rapidez com que a curva entra e sai (1/s): o tempo de deitar e levantar a moto (viradas bruscas)
		grip: 10,              // Aderência lateral: maior = mata a derrapagem mais rápido.
		// PNEUS do carro que o jogador dirige (CarDynamics.handle, dois eixos; motos, bicicletas, barcos e a IA ficam de fora). A aderência de
		// cada classe é `arch.mu` (m/s²); frear, acelerar e virar gastam a MESMA aderência de cada eixo.
		tire: {
			radius: 5.4,       // raio de giro (m) com o volante todo virado, devagar, num carro de 4,3 m (× comprimento)
			wheel: 5, wheelV: 0.075, wheelBack: 1.8,      // volante (1/s): rapidez parado, quanto cai por m/s, e × ao voltar ao centro
			throttle: 0.4, brake: 0.18,                     // s do pedal solto até o fundo (acelerador, freio)
			brakeK: 0.85,      // fração da aderência que o freio de fábrica usa (freios da tunagem: até 1)
			rearBrake: 0.8,    // freada de trás ÷ o peso que está na traseira (abaixo de 1: ela não trava antes da frente)
			foot: 0.92,        // tração traseira na curva: quanto o motorista dosa o pé para sobrar pneu de lado (o teclado só tem tudo ou nada)
			driftAt: 0.25,     // no drift (puxou o freio de mão e segue acelerando na curva), só dosa quando a traseira sai mais que isto (rad)
			stagger: 0.08,     // tração traseira: a frente segura isto a menos (pneu de trás mais largo)
			base: 0.6,         // entre-eixos ÷ comprimento
			peak: 0.14,        // ângulo de deriva (rad, 8°) em que o pneu segura mais; dali em diante escorrega
			kinetic: 0.72,     // aderência do pneu já escorregando (÷ a do pico)
			over: 0.55,        // rápido, o volante todo virado passa do que a curva no limite pede por isto × o pico: a frente escapa um pouco
			locked: 0.2,       // rodas de trás travadas pelo freio de mão: quanto seguram de lado ÷ quanto arrastam
			catch: 5,          // rapidez (1/s) com que o motorista segura a guinada com a traseira solta
			scrape: 30,        // raspando num muro: força (1/s²) com que o contato alinha o carro com ele
			caster: 0.6,       // com a traseira saindo, quanto do contra-esterço o volante faz sozinho
			understeer: 0.14,  // aderência que a frente tem a menos (× usK do arquétipo): no limite, quem abre é ela
			load: 0.15,        // pneu carregado rende menos por quilo
			inertia: 1.3,      // resistência a girar (÷ a × b, as distâncias do centro de massa aos eixos)
			pitch: 7,          // rapidez (1/s) com que o peso muda de eixo (a suspensão)
		},
		hbThrottle: 0.3,       // FREIO DE MÃO (Espaço / RB / botão no celular; só carro): trava as rodas de trás; o motor puxa com esta parte da força
		linearDamping: 0.1,    // Arrasto do chassi.
		brakeDrag: 8,          // Freio-motor (m/s²) quando solta o acelerador (IA e quem não tem arquétipo; o carro do jogador usa `arch`).
		// ARQUÉTIPOS (vehicle/CarDynamics.js), pela classe do catálogo (CarSheet.MODELS cls; a massa é a do modelo):
		//   comY   altura do centro de massa (m): mais alto = a carroceria rola e mergulha mais e o carro capota com menos força
		//   comZ   centro de massa à frente do meio (m): no ar, a frente pesada baixa o nariz
		//   usK    subesterço: quanto a frente escapa antes da traseira e quanto o volante demora a mais (carro alto e pesado, direção mole)
		//   mu     aderência do pneu no asfalto seco (m/s²; 9,8 = 1 g)
		//   drv    tração: 'f' dianteira (acelerando na curva, abre), 'r' traseira (acelerando na curva, a traseira sai), '4' nas quatro
		//   engine/roll/aero  EMBALO sem acelerar: freio-motor (m/s², cheio na máxima, 40% parado) + rolamento (m/s²) + ar (× v², m⁻¹)
		arch: {
			hatch:     { comY: 0.50, comZ: 0.25, usK: 0.28, engine: 2.4, roll: 0.25, aero: 0.0016, mu: 10.2, drv: 'f' },
			old:       { comY: 0.55, comZ: 0.20, usK: 0.34, engine: 2.2, roll: 0.30, aero: 0.0019, mu: 9.0, drv: 'f' },
			sedan:     { comY: 0.50, comZ: 0.20, usK: 0.30, engine: 2.5, roll: 0.25, aero: 0.0015, mu: 10.2, drv: 'f' },
			sports:    { comY: 0.42, comZ: 0.05, usK: 0.20, engine: 3.0, roll: 0.22, aero: 0.0013, mu: 11.8, drv: 'r' },
			super:     { comY: 0.38, comZ: -0.10, usK: 0.16, engine: 3.2, roll: 0.22, aero: 0.0011, mu: 13.4, drv: '4' },
			suv:       { comY: 0.68, comZ: 0.25, usK: 0.36, engine: 2.6, roll: 0.30, aero: 0.0021, mu: 9.3, drv: '4' },
			pickup:    { comY: 0.66, comZ: 0.35, usK: 0.38, engine: 2.4, roll: 0.32, aero: 0.0022, mu: 9.0, drv: 'r' },
			van:       { comY: 0.78, comZ: 0.30, usK: 0.42, engine: 2.2, roll: 0.35, aero: 0.0026, mu: 8.6, drv: 'f' },
			heavy:     { comY: 0.90, comZ: 0.10, usK: 0.45, engine: 2.0, roll: 0.40, aero: 0.0030, mu: 7.6, drv: 'r' },
			alias: { taxi: 'sedan', police: 'sedan', army: 'suv', ambulance: 'van', swat: 'van', armored: 'heavy', bus: 'heavy' },
		},
		comRef: 0.5,           // centro de massa de referência (m): o de um sedã — rolagem e limites de capotamento escalam por comY / comRef
		coastOff: 0.3,         // sem motorista (pulou, morreu ao volante): sobra esta fração do freio-motor — o carro EMBALA até parar
		coastYaw: 2.5,         // ...e o giro que ele tinha some a esta taxa (1/s)
		// NO AR (CarDynamics: o relevo de verdade — Relief): uma lombada/crista rápida tira as rodas do chão quando o chão cai mais rápido
		// que a gravidade deixa o carro cair. minGap = folga (m) entre o carro e o chão para contar como "no ar" (abaixo disso é suspensão
		// estendida — meio-fio e ondulação não decolam); minSpeed (m/s). Controle no ar (rad/s²): pitch (acelerador/ré), roll (volante),
		// yaw (volante); damp = amortecimento do giro (1/s); comTorque = o nariz pesado caindo (× comZ). Pouso: até safeVy (m/s para baixo) sem dano,
		// acima conta como uma batida de vy m/s (Vehicle._impact); inclinado além
		// de tipCos (cosseno do ângulo com a vertical) capota; de cabeça para baixo fica capotado.
		// Over the edge of a cliff the front wheels lose the ground before the others: the nose goes down at tip / speed rad/s, up to tipMax. A blow
		// above hardVy m/s (4 m) crushes the car more than a crash as strong: × (1 + (vy − hardVy) / crush).
		air: { minGap: 0.3, minSpeed: 10, pitch: 2.2, roll: 2.8, yaw: 0.9, damp: 0.6, comTorque: 1.4, safeVy: 5, tipCos: 0.45, tip: 12, tipMax: 1.8, hardVy: 9, crush: 5 },
		waterDrag: 6,          // Atola o carro fora da terra (não atravessa água).
		hijackRange: 5,        // Distância do player ao carro para procurá-lo (do centro do carro: acompanha o vehicle.scale).
		jackReach: 1.6,        // ...mas só rouba ENCOSTADO: a até isto (m) da porta do carro (qualquer lado) ou do lado da moto/bicicleta
		scale: 1.3,            // Tamanho de TODOS os veículos — carros, motos, bicicletas, jet skis, barcos (desenho, física, sombra, portas, luzes).
	},

	// Procurado (★) e FUGA. Cada nível define quão fácil é se safar e o que a cidade manda atrás de você.
	//   sight     raio (u≈m) em que um policial te enxerga; sair dele OU se esconder atrás de prédios = não te vê
	//   lose      segundos seguidos sem ninguém te ver para se safar (zera as estrelas)
	//   radio     quem te viu avisa todos (posição compartilhada); sem rádio, cada um só segue o que viu/ouviu
	//   dispatchR policiais a pé até esse raio da última posição conhecida vêm atrás
	//   cars      viaturas em perseguição (as mais próximas; o resto é completado com viaturas novas)
	//   heli      helicóptero (enxerga por cima dos prédios) | swat: vans da tropa de elite
	//   army      jipes do exército | blocks: bloqueios de rua em volta de você
	// Ragdoll (arremesso por atropelamento): impacto (m/s efetivos) mínimo para derrubar/arremessar.
	// ÔNIBUS (world/Buses.js): as linhas, os pontos e os horários. Os horários usam o relógio do jogo (24 h = Config.time.cycleSeconds).
	bus: {
		on: true,
		fare: 5,             // passagem (R$)
		first: 5, last: 23.5,  // primeira e última saída do terminal (hora do jogo)
		speed: 6.5,            // velocidade média de horário (m/s, paradas inclusas): a previsão de cada ponto
		cruise: 11,            // velocidade de cruzeiro do ônibus de verdade (m/s)
		dwell: 7,              // segundos parado no ponto (embarque)
		stopEvery: 170,        // distância entre pontos (m de linha)
		max: 8,                // ônibus de verdade ao mesmo tempo (os de perto da câmera)
	},
	// FERIDOS (NPC._survives / combat/Injury.js / world/Rescue.js): quem perde toda a vida MORRE na hora, APAGA (desmaia e acorda sozinho)
	// ou fica AGONIZANDO, sangrando — pela causa (outcome, abaixo). Agonizando sem socorro (a ambulância do resgate, que só vem se alguém
	// LIGAR — uma testemunha ou você, no celular ou com E perto do ferido) ele morre. Caído e vivo, mais tiros ou chutes acabam de matar.
	injury: {
		on: true,
		overkill: 40,          // passou disso abaixo de zero (explosão, rajada, tiro de fuzil à queima-roupa): morre na hora
		bleedOut: [75, 130],   // segundos sangrando até morrer, sem socorro
		stableMul: 0.08,       // estancado (kit médico do jogador ou o socorrista atendendo): o sangramento quase para
		callDelay: [8, 22],    // quanto demora até uma testemunha ligar (se houver alguém por perto)
		callChance: 0.65,      // a cada tentativa, a chance de quem está perto ligar mesmo
		witnessR: 30,          // até onde alguém vê o ferido
		ambulances: 2,         // ambulâncias atendendo ao mesmo tempo
		ambSpeed: 15,          // cruzeiro da ambulância com a sirene (m/s)
		treat: 9,              // segundos atendendo no chão antes de levar na maca
		// DESFECHOS (combat/Injury.js): pela causa, quem zerou a vida APAGA (ko: desmaia, sem sangrar, acorda sozinho), fica AGONIZANDO
		// (agony: se contorcendo, sangrando — o socorro decide) ou MORRE NA HORA (dead). Pesos por causa:
		outcome: {
			head:       { dead: 1 },                              // tiro na cabeça
			gun_limb:   { agony: 0.8, ko: 0.2 },                  // tiro na perna / de raspão
			gun_body:   { ko: 0.35, agony: 0.35, dead: 0.3 },     // tiro no peito / barriga
			stab:       { agony: 0.7, dead: 0.3 },
			melee:      { ko: 0.9, agony: 0.1 },                  // soco, chute, paulada
			run_light:  { ko: 0.55, agony: 0.45 },                // atropelado devagar (< runMod m/s)
			run_mod:    { agony: 0.55, ko: 0.3, dead: 0.15 },     // atropelado a runMod–runHard m/s
			run_hard:   { dead: 1 },                              // atropelado forte (≥ runHard m/s ≈ 43 km/h)
			crash:      { ko: 0.45, agony: 0.45, dead: 0.1 },     // batida moderada (caiu da moto, arrancado do carro)
			crash_hard: { dead: 1 },                              // batida fatal (arremessado do veículo a ≥ crashHard m/s)
			blast:      { dead: 0.75, agony: 0.25 },              // explosão
			fall:       { dead: 0.6, agony: 0.35, ko: 0.05 },     // caiu de um penhasco, do viaduto, do telhado (combat/Falls.js)
			env:        { agony: 0.5, dead: 0.5 },                // fogo e o resto
		},
		runMod: 7, runHard: 12, crashHard: 15,
		manyShots: 4, manyWin: 6,  // ≥ manyShots tiros em seguida (sem passar manyWin s sem levar bala): morre na hora
		// Impacto que NÃO zerou a vida: ao pousar, a chance de ainda apagar ou ficar agonizando (acima de `min` m/s — no atropelamento, só
		// o ARREMESSO: a queda de um carro devagar levanta — Config.crash.hit).
		knock: { run: { min: 9, ko: 0.3, agony: 0.15 }, crash: { min: 8, ko: 0.35, agony: 0.25 } },
		ko: [18, 40],          // segundos apagado até acordar
		koHp: 0.35,            // acorda com essa fração da vida
		agonyHp: 12,           // vida de quem está no chão (agonizando ou apagado): mais tiros / chutes acabam de matar
		writhe: 1,             // força do contorcer de quem agoniza (art/Flinch.js — agony; 0 = parado)
	},
	// COMBATE ARCADE (combat/Combat.js — Gunplay; docs/combate-arcade.md): onde a bala pega muda o dano, e todo mundo aguenta mais
	// tiros no corpo (só bala: soco, faca, carro e explosão continuam iguais).
	//   region — pela altura do ponto atingido no corpo (fração da altura): cabeça (≥ headY) MATA na hora (NPCs, policiais, bandidos;
	//            o jogador leva × playerHead); peito × 1; barriga × belly; perna (< legY) × leg; de raspão (a bala passou a mais de
	//            `graze` m do eixo do corpo: braço, ombro) × graze.
	//   tough  — por quem leva: o dano da bala ÷ isto (= a vida contra bala multiplicada). npc: pedestre · officer: polícia ·
	//            gang: bandidos (os mesmos bonecos da polícia) · lookout/roof: olheiros e fogueteiros da favela · player: o jogador.
	//   playerLeg — o tiro na perna derruba o jogador (Ragdoll 'trip'); depois de levantar, `cooldown` s sem cair de novo.
	gunplay: {
		on: true,
		headY: 0.82, bellyY: 0.57, legY: 0.43, graze: 0.3,
		region: { chest: 1, belly: 0.85, leg: 0.6, graze: 0.7 }, playerHead: 2,
		tough: { npc: 3, officer: 2, gang: 2, lookout: 2, roof: 2, player: 2.4 },
		playerLeg: { fall: true, cooldown: 5 },
	},

	// FÍSICA DOS IMPACTOS (combat/Impact.js; docs/impactos.md): e = restituição do golpe na carne; mass = a massa (kg) que cada região oferece a um golpe
	// (a cabeça com o que o pescoço segura; o tronco com o que vem junto); body = o corpo inteiro; comH = altura do centro de massa (m);
	// step = o quanto um passo segura (m); glassJ = energia (J) para romper o para-brisa laminado; bailPush = o impulso das pernas de quem pula (m/s).
	impact: { e: 0.1, mass: { head: 6.5, chest: 40, belly: 45, legs: 18 }, body: 72, comH: 0.98, step: 0.45, glassJ: 1500, bailPush: 1.6,
		carry: 0.88 },                 // (atropelado: a parte da velocidade do carro com que o corpo é projetado — a lataria e o vidro cedem)

	// FALLS (combat/Falls.js; docs/quedas.md): the relief of the map is real ground, the same rules for everybody on foot.
	falls: {
		on: true,
		// FOOTING, by the slope under the feet (metres up per metre, over `ruler` m): up to `walk` (42°) one walks, up to `climb` (50°) one goes on
		// all fours; steeper, nobody stands: a wall from below, an edge from above. It is an edge only if the ground goes down more than `drop` m
		// within `reach` m (a lower bank is just gone down). Between `walk` and `climb`, going down faster than `slip` m/s (vertical): the feet slip.
		ruler: 1, walk: 0.9, climb: 1.2, reach: 2.4, drop: 2.2, slip: 3.4,
		nudge: 1.1,                    // m/s outwards of who loses the ground (the body tips over the edge instead of sliding down along it)
		cry: 7,                        // m/s: falling faster than this, an NPC screams
		pocket: 4000,                  // m²: a ledge or a top smaller than this which one cannot walk to has no pedestrians (Falls.footing)
		heed: { run: 0.75, walk: 0.98, night: 0.8, every: 4 },      // the chance of an NPC seeing the edge in time, running or walking (× night); asked again after `every` s
		// THE COST of a blow, by the speed lost in it, v = √(2·g·h), as a fraction of the whole life: nothing up to `from` m/s (2 m), the whole of it at `dead`
		// (12.7 m), ± `spread`: 3 m ≈ 13%, 5 m ≈ 35%, 8 m ≈ 63%, 12 m ≈ 95% (half of the people who fall 12 m die). Under `from`, down to `graze`,
		// bruises: up to `grazeK` each (a tumble of 60 m down a hillside is made of many).
		cost: { from: 6.2, dead: 15.8, pow: 1.1, spread: 0.15, graze: 2.5, grazeK: 0.02 },
		soft: { sand: 0.7, soil: 0.85 },                              // × the cost on sand and on earth, grass or leaves
		water: { from: 17, dead: 31, deep: 2.5, swim: 1.3 },          // deep water: harmless from 15 m, deadly from 49 m; shallower than `deep` m, one also hits the bottom;
		                                                              // deeper than `swim` m, who is alive ends the fall swimming
		// WHAT IS A BLOW: a loss of speed above `g` m/s² (3 times the weight), over when there is none for `gap` s; it counts as a fall only `below` m under
		// where the body started (being thrown on level ground has its own damage: Config.crash, Impact). Of what it lost sliding, only `scrape` counts.
		blow: { g: 30, gap: 0.06, below: 2, scrape: 0.35 },
		maxTime: 40,                   // s a body may go on falling and rolling down (counted again at each metre it goes down it has Config.ragdoll.phys.maxTime)
		knock: { min: 0.35, ko: 0.35, agony: 0.4 },                   // an NPC alive after a blow of `min` of its life: may stay on the ground, knocked out or in agony
		air: { drag: 0.0034 },         // 1/m: the resistance of the air (terminal speed 54 m/s)
	},

	ragdoll: {
		minPower: 3.5,
		// O ARREMESSO COM FÍSICA (combat/PhysRagdoll.js — o Havok): até `max` corpos ao mesmo tempo (`maxLow` no celular/gráfico baixo), a até
		// `radius` m da câmera. Parou (tudo abaixo de `settle` m/s por `stillTime` s, ou `maxTime` s): a pose fica. kneeSign = para que lado
		// o joelho dobra (±1). `?ragfisica=0` desliga (o arremesso encenado de sempre).
		// A força vem de Impact (N·s no ponto atingido). `friction` 0,66 = roupa no asfalto. `buckle` = m/s com que o joelho de quem perde a
		// força começa a dobrar (coxa para a frente, canela para trás: soma zero, não empurra o corpo).
		phys: { on: true, max: 8, maxLow: 5, radius: 60, settle: 0.35, stillTime: 0.4, maxTime: 7, carDelay: 0.15, friction: 0.66, soil: 0.95, restitution: 0.05, linDamp: 0.02, angDamp: 0.6, kneeSign: 1,
			buckle: 0.9,
			// A BODY IN THE WATER (_float): `drag` 1/m and `slow` 1/s brake it; `lift` × its weight pushes it up until `line` m above Config.water.bodyFloat;
			// `bed` = the depth (m) of the bottom it can touch. `crawl`: a body slower than `v` m/s for `t` s — creeping down a slope — is at rest.
			water: { drag: 1.5, slow: 2, lift: 1.12, line: 0.12, bed: 6 }, crawl: { v: 0.8, t: 2 },
			// AWAKE IN THE AIR: who loses the ground (Ragdoll 'fall') tips over towards where he goes (`tip` rad/s, from – to), and who was knocked over an
			// edge comes to `from` m below it. The motors of the joints move the limbs, `rate` turns a second, the left side half a turn behind: `flex` and
			// `side` = [middle, reach] in rad (the signs of tone.rom, `side` > 0 = away from the body; on the hinges, the bend).
			flail: { rate: 1.4, tip: [0.4, 1.1], from: 2, shoulder: { flex: [-0.8, 0.8], side: [0.9, 0.3] }, elbow: { flex: [0.7, 0.4] }, hip: { flex: [-0.4, 0.45], side: [0.1, 0] }, knee: { flex: [0.9, 0.5] } },
			// TIRO NA PERNA (Ragdoll 'trip' — NPC._shotReact): o embalo da corrida segue no corpo, a perna atingida (plantada) fica (× `legRun`);
			// `rest` s no chão antes de levantar.
			trip: { legRun: 0.15, rest: 0.45 },
			// SEGURADO (arrastar/carregar — Stealth): atrito no chão (escorrega), amortecimento (não chacoalha preso às mãos)
			held: { friction: 0.45, linDamp: 0.25, angDamp: 2.5 },
			// TÔNUS (o corpo segurado não é boneco de pano — PhysRagdoll._tone). Tudo aqui é para AFINAR; a ordem de mexer está em
			// docs/ragdoll-tonus.md. Unidades: massa kg, ângulos rad; rigidez/amortecimento/força na escala do motor do Havok.
			tone: {
				// Massa por pedaço (os dois lados iguais). Somam ~72 kg; o tronco + bacia (33 kg) é o que dá o peso no ombro.
				mass: { pelvis: 11, torso: 22, head: 5, uarm: 2.2, farm: 1.8, thigh: 8, shin: 4.5 },
				// No axis of a piece has less inertia than this share of its largest one. A forearm turns around its own length ten times more
				// easily than across it, and its joint gave way under the weight of the body: the elbow was bent sideways in 30% of a fall
				// (0.4: 1.5%; 0.7: 0.2%).
				inertiaFloor: 0.6,
				// AMPLITUDE (Range of Motion) por junta, a partir da pose de quando o corpo foi montado. flex = dobra (eixo lateral),
				// side = abre para o lado (eixo da frente), twist = torce no eixo do membro. Joelho e cotovelo: dobram só para um lado
				// (`flex` máx.), com `hyper` de hiperextensão e `twist` de folga. (0: straight is the end of it — a hard landing still pushes
				// the arm some 0.1 to 0.2 rad past the stop for an instant.)
				rom: {
					waist: { flex: [-0.5, 0.8], side: [-0.35, 0.35], twist: [-0.35, 0.35] },        // coluna
					neck: { flex: [-0.6, 0.6], side: [-0.4, 0.4], twist: [-0.7, 0.7] },
					shoulder: { flex: [-2.8, 0.9], side: [-1.4, 1.4], twist: [-0.9, 0.9] },          // (− = para a frente/cima: ~160°; trás ~50°)
					hip: { flex: [-2.0, 0.5], side: [-0.7, 0.5], twist: [-0.5, 0.5] },               // (− = a coxa para a frente: ~115°)
					elbow: { flex: 2.3, hyper: 0, twist: 0.12 },
					knee: { flex: 2.3, hyper: 0, twist: 0.1 },
				},
				// ANGULAR DRIVE por grupo de junta (tronco/quadril mais duros, pontas mais moles). Cada eixo angular tem um motor de POSIÇÃO
				// do Havok — uma mola-amortecedor que puxa para a pose de quando o corpo foi montado (a do chão):
				//   stiff = rigidez da mola (escala do Havok, ~0..1: 0,03 mole, 0,3 meio-termo, 1 firme — medido no corpo pendurado pela bacia);
				//   damp  = amortecimento da mola (o Havok usa 2 por padrão; menos = mais balanço);
				//   maxF  = teto de força do motor — passou disso, cede (é o que impede a mola de "explodir" contra um pino);
				//   fric  = atrito da junta — freia o movimento sem puxar de volta (o "pegajoso");
				//   ang   = amortecimento angular do pedaço filho (1/s) — tira o chacoalho das pontas;
				//   limK/limD = batente macio no fim da amplitude (0 = batente rígido; >0 absorve o tranco de chegar no limite).
				joints: {
					waist: { stiff: 0.45, damp: 1.5, maxF: 300, fric: 15, ang: 2.5, limK: 0, limD: 0 },
					hip: { stiff: 0.4, damp: 1.5, maxF: 250, fric: 12, ang: 2.5, limK: 0, limD: 0 },
					neck: { stiff: 0.35, damp: 1.5, maxF: 80, fric: 4, ang: 3, limK: 0, limD: 0 },
					shoulder: { stiff: 0.15, damp: 1.2, maxF: 60, fric: 3, ang: 2.5, limK: 0, limD: 0 },
					knee: { stiff: 0.2, damp: 1.2, maxF: 80, fric: 4, ang: 2.5, limK: 0, limD: 0 },
					elbow: { stiff: 0.1, damp: 1, maxF: 30, fric: 1.5, ang: 2.5, limK: 0, limD: 0 },
				},
				// Perfis pelo estado do NPC (× os valores de `joints`); contract = dobra (rad, do membro reto) de joelho/cotovelo que a mola
				// procura (o "encolher" do desacordado); null = segura a dobra em que o corpo estava.
				// (Sinais do eixo de dobra: nos membros que apontam para baixo — braço, coxa, canela — negativo leva a ponta para a FRENTE;
				// no tronco e no pescoço, que apontam para cima, positivo leva para a frente.) `fall` = o ragdoll da queda (sem segurar): tudo 0 = o boneco de pano de sempre.
				profiles: {
					unconscious: { stiff: 1, damp: 1, maxF: 1, fric: 1, ang: 1, contract: 0.12 },
					dead: { stiff: 0.2, damp: 0.7, maxF: 0.35, fric: 0.5, ang: 0.8, contract: null },
					fall: { stiff: 0, damp: 0, maxF: 0, fric: 0, ang: 1, contract: null },
					alive: { stiff: 0.12, damp: 1, maxF: 0.25, fric: 0.6, ang: 1, contract: null },      // (vivo e consciente voando: os músculos seguram um pouco)
					air: { stiff: 0.8, damp: 0.7, maxF: 1, fric: 0.2, ang: 0.3, contract: null },          // (awake and falling: the muscles move the limbs — `flail`)
				},
				// ARRASTANDO: as juntas a até `hops` juntas do osso preso ganham × `boost` no atrito, no amortecimento da mola e no angular — o puxão
				// não vira chicote no joelho/quadril.
				drag: { boost: 2.5, hops: 2 },
				// NO OMBRO — a pose FIXA: o TRONCO soldado (posição e rotação) com a BARRIGA em cima do ombro, a cabeça descendo pelas costas
				// (`tilt` rad do vertical para trás), a bacia/bunda para a frente e para cima, as coxas à frente (`legTilt` rad do vertical
				// para a frente; os joelhos presos). `belly` = o ponto da barriga a partir da cintura [para cima, para a frente] (m); `lift`
				// = sobe o apoio acima do ombro (m); `smooth` = s do filtro da âncora (tira o tremor da animação do ombro).
				// `noBlock`: pedaços que não colidem com a cápsula do jogador (os presos — sem a briga âncora × cápsula: jitter).
				// `kneeBend` = dobra (rad) dos joelhos pendurados; `limp` = grupos de junta soltos no ombro (os braços pendem), × `limpK` no
				// tônus e no atrito; `firm` = × na mola (rigidez e teto) por grupo no ombro — o joelho e o pescoço voltam ao lugar e balançam
				// em volta dele.
				// `legFwd` (m) = o joelho passa pelo menos isto à frente do ombro, seja qual for a pose em que o corpo caiu.
				// `swing` — o BALANÇO do que fica solto (cabeça, canelas): `legs`/`head` = amplitude (rad) do pêndulo no ritmo dos passos,
				// `rate` = passos por metro andado, `ang` = amortecimento angular da cabeça, canelas e braços (mais = balança menos).
				carry: { noBlock: ['pelvis', 'torso', 'thighR', 'thighL'], tilt: 0.5, legTilt: 0.3, legFwd: 0.14, kneeBend: 0.08, belly: [0.1, 0.13], lift: 0.02, smooth: 0.06,
					limp: ['shoulder', 'elbow'], limpK: 0.1, firm: { knee: 6, neck: 3 }, swing: { legs: 0.16, head: 0.08, rate: 0.75, ang: 5 } },
			} },
	},

	// Pular de um veículo em movimento: acima de minSpeed (m/s) o jogador sai rolando (cambalhota) e se machuca:
	// dano = (velocidade − 4) × dmgPerMs, no máximo `maxDmg` da vida (e nunca mata).
	bail: { minSpeed: 4.5, dmgPerMs: 1.6, maxDmg: 0.35 },

	// Depois de morrer (hospital) ou ser preso (delegacia) o relógio do jogo avança de hoursMin a hoursMax horas.
	respawn: { hoursMin: 12, hoursMax: 14 },

	// Gasolina (só veículos terrestres): burn = litros/s com o acelerador a fundo e o carro em velocidade máxima (0,1 do valor em marcha
	// lenta — ~11 min a fundo num tanque de 45 L); price = $ por litro; fillRate = litros/s ao abastecer (o frentista ou, sem ele, segurar E); warn = fração
	// do tanque que dispara o aviso. RESERVA: abaixo de `reserve` L o motor não morre — perde força (o acelerador vai a `limp`) e dá para
	// chegar devagar a um posto; o último `reserve` L não acaba nunca. Carro encontrado na rua tem de start×tanque a cheio.
	fuel: { burn: 0.07, price: 1.6, fillRate: 7, warn: 0.2, reserve: 1.5, limp: 0.4, start: 0.55 },
	// POSTO DE GASOLINA (world/GasStation.js): on/off = distância (u) em que o posto mais perto ganha e perde a vida; near/view = até onde as
	// bombas são o modelo inteiro / o de longe; cars = visitas ao mesmo tempo, uma a cada `every` s; npcRate = litros/s de quem não é o
	// jogador (o dele: fuel.fillRate); shut = s sem gente depois de um tiro ouvido a menos de `hear` u; tip = gorjeta pelo para-brisa.
	// A EXPLOSÃO: pumpHp = dano de bala/fogo que uma bomba aguenta; crashDv = pancada de carro (m/s) que a estoura; blast = potência (carro
	// = 1); closed = s até o posto reabrir (e só com o jogador longe).
	gasStation: { on: 110, off: 135, near: 45, view: 260, cars: 3, every: [7, 18], parked: 3, customers: 3, carSpeed: 4.6, laneSpeed: 7.5, walk: 1.45, npcRate: 2.6, shut: 90, hear: 45, tip: 5,
		pumpHp: 45, crashDv: 5, blast: 2.4, closed: 240 },
	// CARROS ELÉTRICOS (Vehicle.electric: os modelos em `models`): sem gasolina — a BATERIA (0..100%) gasta como o tanque (`burn` %/s a
	// fundo) e recarrega PARADO num ELETROPOSTO (WorldBuilder._chargers: até `max` pela cidade, a cada `spacing` u; no mapa/radar 🔌):
	// `rate` %/s, `price` $ por %. Bomba de gasolina e galão não servem. Na reserva (abaixo de `reserve` %) também perde força, sem parar.
	// OBRAS NA PISTA (world/RoadWorks.js): até `max` ao mesmo tempo, uma nova a cada ~`every` s, entre `near` e `far` u do jogador (fora da
	// tela), durando `life` s. `?obras=0` desliga.
	roadworks: { on: !/obras=0/.test(typeof location !== 'undefined' ? location.search : ''), max: 3, every: 55, near: 110, far: 280, life: [220, 480] },
	charge: { models: ['mini_eletrico'], burn: 0.12, rate: 6, price: 0.9, reserve: 3, max: 16, spacing: 240, radius: 7 },

	// Clima (src/world/Weather.js): estados clear | drizzle (chuva fraca) | rain (chuva forte) | storm (tempestade com raios e trovões).
	// Chuva NÃO é diária: cada dia do jogo sorteia se chove (rainDayChance); dia seco = céu limpo. Dia chuvoso tem 1–2 episódios
	// (episodesPerRainyDay) de episodeHours horas do jogo (1 h = 30 s reais), em horas aleatórias, com pico sorteado por peakWeights
	// (garoa → pico → garoa). O 1º dia chove com firstDayChance, logo no começo. boltEvery = intervalo dos raios na tempestade (s).
	// LOD do voo (lod/AirLod.js): raios (m, do olho) das três camadas e quando ligam. Escala pelo nível gráfico (AirLod.scale). No chão
	// as faixas são as do horizonte do aparelho (lod/Horizon.js; o nível gráfico em core/Graphics.js: lod [fine, mid, big]); no voo,
	// o maior dos dois. `on: false` (ou `?lodvoo=0`): no ar nada sai da tela.
	lod: {
		on: true,
		onAlt: 45, offAlt: 30,         // liga acima de onAlt m do chão (com a câmera de voo), desliga abaixo de offAlt (histerese)
		fine: 240,                     // detalhe miúdo (acabamento, meio-fio, vitrine, fios, postes, pontos de ônibus, brilhos)
		mid: 520,                      // vegetação, pátios e degradês do chão
		big: 950,                      // paredes, telhados, ruas e calçadas — além disto, o mapa de longe (lod/FarProxy.js)
		buildMs: 3,                    // ms por quadro para montar o mapa de longe (em fatias, logo depois da carga)
		terrainAlt: 150, terrainMul: 0.65,     // acima de terrainAlt m o terreno em pedaços carrega em 65% do raio
		physicsAlt: 40,                // acima disto o Havok para de ganhar colisores (o avião bate pela conta dele)
		nightFine: 140, nightMid: 320, // no voo à noite: o miúdo e a vegetação encolhem (as luzes de longe — lod/CityLights.js — seguram a cidade)
		cityLights: true,              // à noite, as janelas do mapa de longe e um ponto de luz por poste e casa (lod/CityLights.js; `?luzes=0`)
	},

	// LOD EM 5 NÍVEIS POR PLANTA (lod/LodLevels.js, lod/LodChunkGrid.js, lod/ThinLodSplitter.js, lod/ImpostorBank.js; usado pelo
	// render/Trees3D.js). `?lodnivel=0` desliga (volta à troca de antes: perto/longe por planta e o manto pela célula inteira).
	//   LOD0 modelo cheio, projeta e recebe sombra    LOD1/LOD2 a gêmea de longe (LOD2 = mesma malha: a planta não tem um 3º modelo)
	//   LOD3 o manto de copas (≈20 triângulos), sem sombra    LOD4 impostor (2 quads cruzados com a foto da espécie, corte por alfa)
	//   além do raio ativo (a névoa da câmera, camera.maxZ): fora da placa (thinInstanceCount = 0)
	// Distâncias (m, ENTRADA no nível) do High; o nível gráfico multiplica (Trees3D.lodScale: Low 0,65 · Medium 0,85 · HD 1,3). O LOD1 é o
	// Trees3D.LOD.far e o LOD3 o Trees3D.mantoDist de sempre (no Low/celular o manto já entra a 38 m).
	lodLevels: {
		on: true,
		lod2: 90,                      // gêmea de longe (sem modelo próprio: o nível existe para a política de sombra de quem tiver)
		lod3: 110,                     // manto POR PLANTA no mínimo a esta distância (Low ≈ 72 m: o manto da célula inteira, a 38 m, era
		                               // pensado para células já longe — planta a planta, uma bolha sem tronco a 40 m aparecia)
		lod4: 180,                     // impostor (Low ≈ 117 m, High 180, HD 234) — até a névoa: a mata não some mais na faixa da vegetação
		hysteresis: 0.1,               // volta ao nível mais fino só 10% antes do limite (sem piscar na fronteira); vale também para o
		                               // raio ativo (a névoa, camera.maxZ: sai além dela, volta 10% para dentro)
		chunk: 16, chunkMargin: 3,     // a grade da câmera: as plantas são re-separadas por nível só quando a câmera troca de quadrado de 16 m
		                               // (e passa 3 m da borda — andar em cima da linha não re-separa a cada passo)
		impostor: { size: 128, alphaCutOff: 0.5, flushMs: 200 },      // foto de 128 px por espécie (≈85 KB com mipmaps), corte por alfa, lote refeito no máx. 5×/s
		// SEMÁFOROS (world/SignalProps.js), por poste: LOD0/LOD1 inteiro · LOD2 sem a caixinha do pedestre · LOD3 poste, braço e caixa ·
		// LOD4 fora da placa (objeto fino: um impostor não se paga), junto com a lente acesa (render/LensGrid.js, cortada no mesmo raio).
		// O LOD4 nunca passa da faixa do miúdo (DetailCuller: fine). Histerese 0: a grade da câmera já segura a fronteira (e a lente, cortada
		// no shader, não tem histerese — com ela haveria lente acesa sem poste na volta).
		signals: { lod1: 25, lod2: 45, lod3: 90, lod4: 160, hysteresis: 0 },
	},

	weather: {
		start: 'clear',
		rainDayChance: 0.3,
		firstDayChance: 0.6,
		episodesPerRainyDay: [1, 2],
		episodeHours: [1.5, 4],
		peakWeights: { drizzle: 0.45, rain: 0.35, storm: 0.2 },
		cloudyDayChance: 0.35, // dia seco: chance de um período nublado (sem chuva)
		cloudyHours: [2, 5],   // duração do período nublado (h do jogo)
		boltEvery: [3.5, 9],
	},

	// ÁGUA (docs/agua-3d.md). wadeDepth e maxDepth são METROS ATÉ A MARGEM (MapGeo.waterDepth): mais ou menos onde se começa a nadar e até
	// onde dá para ir. A profundidade de verdade é a do perfil `bed`; quem decide vadear ou nadar é `submersion`.
	water: { wadeDepth: 10, maxDepth: 230, diveTime: 14,          // diveTime: segundos de mergulho com o fôlego cheio (Player._updateSwim)
		// O FUNDO (WaterMath.profile), pela distância s até a linha d'água: rampa de `slope` m/m, que afunda mais depressa (`curve`) depois do
		// banco de areia (`shelf` u) e tende a `max` m.
		bed: { slope: 0.13, curve: 0.0012, shelf: 10, max: 14 },
		shoal: 0.8,                // m de água abaixo dos quais a onda perde altura (0 na linha d'água)
		height: 1.75,              // m: a altura de uma pessoa, para a fração do corpo na água
		waveWeight: 0.2,           // quanto a onda pesa nessa fração (0,2: nem a maior delas passa da folga entre swimIn e swimOut)
		// Fração do corpo na água: vadeia a partir de `wade`, com os braços puxando a água a partir de `deep`; nada em `swimIn` e só fica de pé
		// de novo abaixo de `swimOut`.
		submersion: { wade: 0.15, deep: 0.5, swimIn: 0.7, swimOut: 0.62 },
		wadeSpeed: 0.45,           // fração da velocidade com a água no peito (cai em linha reta desde `wade`)
		cameraDrop: 0.85,          // m: até quanto a câmera desce acompanhando o jogador dentro d'água
		bodyFloat: 0.3,            // m abaixo da superfície: onde boia um corpo caído
		farEvery: 0.25,            // s entre as contas de quem está longe da câmera (NPC), com uma onda só
		// Nadando: a mola que prende o corpo à superfície (rad/s e amortecimento, 1 = crítico), o embalo para a frente (rad), quanto da ladeira
		// da onda o corpo acompanha, a rapidez da inclinação, e o mergulho (m abaixo da superfície, nunca a menos de `clearance` do fundo).
		swim: { stiffness: 12, damping: 1, pitch: 0.12, slope: 0.7, pitchRate: 4, diveDepth: 0.7, clearance: 0.45,
			stand: 1.35 },          // m da superfície aos pés de quem boia de pé (a cabeça e os ombros de fora)
		// Velocidades na água (× a caminhada, Config.player.maxSpeed): nado peito (o normal), crawl com Shift (× a corrida — Bags.runSpeed —
		// e no mínimo crawlMin × caminhada; gasta fôlego como correr), mergulho (peito debaixo d'água) e mergulho com Shift.
		breast: 0.66, crawl: 0.3, crawlMin: 1.1, dive: 0.55, diveFast: 0.95,
		accel: 3.2, turn: 0.45 },  // nadando: acelera/freia devagar (desliza) e vira mais devagar (× Config.player.turnLerp)

	// MAR 3D (src/water: ondas de Gerstner no vértice, empuxo por probes no Havok). As ondas e o empuxo ficam em src/water/seaState.ts (o JSON
	// do laboratório). on: false (ou `?mar=0`) volta ao mar antigo, com o espelho.
	// hullBlock: quanto da caixa física do barco é casco (o volume deslocado = largura × altura × comprimento da caixa × hullBlock).
	sea3d: { on: true, hullBlock: 0.5,
		// A malha em anéis (célula e meia largura, u): `rings` = a superfície, `bed` = o fundo. A onda achata entre flat[0] e flat[1] do centro
		// (até ali a célula divide 4 u, o passo da malha).
		mesh: { flat: [90, 124], rings: [{ cell: 1, half: 32 }, { cell: 2, half: 64 }, { cell: 4, half: 128 }, { cell: 8, half: 256 }, { cell: 16, half: 512 }, { cell: 64, half: 1024 }],
			bed: [{ cell: 2, half: 64 }, { cell: 4, half: 128 }, { cell: 8, half: 256 }] },
		// A cena submersa (cor + profundidade) para a refração: `scale` da resolução da tela, `strength` do deslocamento. Ver Graphics.apply.
		refraction: { on: true, scale: 0.5, strength: 0.09 },
		// ÓTICA. absorb: absorção por metro (R, G, B) no mar e na água doce (Beer-Lambert). shallow → deep: a cor que a água devolve, funda aos
		// `deepAt` m; fresh = lago. sand: o fundo quando não há cena submersa. foam e ripples: força da espuma e das marolas curtas.
		// (o verde-azulado das fotos do Rio, não o turquesa: docs/filtro-rio.md)
		optics: { absorb: [0.6, 0.28, 0.3], absorbFresh: [0.75, 0.4, 0.46], shallow: [0.26, 0.41, 0.39], deep: [0.08, 0.195, 0.25], fresh: [0.13, 0.25, 0.22],
			deepAt: 6, sand: [0.56, 0.49, 0.35], foam: 1, ripples: 1 } },

	// Roubo de carro estacionado (trancado): rápido (quebra o vidro, dispara o alarme) ou furtivo (mini-game).
	theft: {
		alarmTime: 16,         // Segundos de alarme tocando (buzina + pisca-alerta).
		alarmRadius: 26,       // Pedestres num raio desse tamanho (com visada) se assustam com o vidro quebrando.
		doorOpenSpeed: 3.2,    // Velocidade de abrir/fechar a porta (fração por segundo) — a porta 2D antiga; a 3D usa `door`.
		// Porta 3D (CarDoors._swing), em frações da abertura máxima: a trava solta em `latch` s e a folha pula `pop`; a mão puxa como mola
		// (frequência w rad/s, amortecimento zeta: embala, perde força no fim e passa um pouco) até o limitador, que devolve `strap` da
		// velocidade; fechando, o empurrão acelera `push`/s² (atrito `drag`) até o batente — `slam` (fração/s) é a batida cheia.
		door: { latch: 0.08, pop: 0.04, w: 10, zeta: 0.45, strap: 0.3, push: 12, drag: 0.6, slam: 3.5 },
		// Mini-game de arrombar: pinos a travar; errar o tempo faz barulho; barulho demais dispara o alarme.
		lockpick: { pins: 3, maxNoise: 3, speed: 1.15, speedStep: 0.28, zone: 0.2, zoneStep: 0.035 },
	},

	// Batidas, atropelamento e destruição dos carros.
	crash: {
		windshieldDv: 15,      // Queda de velocidade DE FRENTE (m/s, ~54 km/h) a partir da qual o motorista que SOBREVIVE voa pelo para-brisa (Game._windshieldEject).
		// BATIDA FRONTAL FORTE (Game._frontalCrash): a parte da queda de velocidade que veio de frente (dv × fração frontal, a partir de
		// `front` de fração) acima de `dv` m/s (~40 km/h; raspadas e encostões nunca chegam) joga o motorista contra o para-brisa: dano
		// k × (dvF − dv + 1)^exp (~3 a 40 km/h, ~33 a 54, ~120 a 80 — mata), × beltMul com cinto (belt). A partir de `glassDv` a cabeça trinca
		// o vidro. Morreu: fica no banco. NPC ao volante: a mesma conta tira de driverHp (morto, o carro para e a buzina dispara).
		frontal: { dv: 11, front: 0.6, k: 3.2, exp: 1.45, belt: false, beltMul: 0.35, glassDv: 13 },
		cabinFire: 9,          // Dano/s em quem ficou dentro do carro pegando fogo (× a intensidade do fogo).
		// CAPOTADO (CarDynamics, a máquina de estados OPERATIONAL → INVERTED_LEAKING → ON_FIRE → TOTAL_LOSS): virado (a "cima" do carro
		// com a vertical abaixo de upDot) por `grace` s, o tanque começa a VAZAR (poça crescendo no chão até `puddleR` m); depois de `leak` s
		// pega fogo e explode em `fire` s (o fogo e a explosão de sempre — CarDamage); a carcaça carbonizada não deixa entrar. Desvirado no
		// meio do vazamento, para de vazar.
		hazard: { upDot: -0.2, grace: 2.5, leak: 6, fire: 5, puddleR: 1.6 },
		minDv: 4.0,            // Queda brusca de velocidade (m/s) abaixo da qual não é batida (encostões e raspadas não contam).
		// Dano = dmgK × (dv − minDv)^dmgExp — curva: batida leve quase nada, batida feia muito (com vehicle.hpMul, um popular aguenta
		// ~12 batidas a 36 km/h, ~6 a 54 km/h e 2–3 a 90 km/h). Antes era linear (3,4 por m/s) e 3 batidas já explodiam o carro.
		dmgK: 1.6,
		dmgExp: 1.25,
		tireChance: 0.05,      // Bala que acerta um carro DURANTE UMA PERSEGUIÇÃO (procurado): chance de furar o pneu mais perto.
		tireReach: 0.65,       // Bala que pega a menos disto (m) do centro de uma roda acertou a roda (Combat._tireShot)…
		tireLow: 0.85,         // …baixa (< 0,7 m do chão): chance de estourar o pneu…
		tireNear: 0.3,         // …na altura da caixa de roda/para-lama.
		cooldown: 0.3,         // s entre danos de batida do mesmo carro.
		bulletMul: 0.22,       // Fração do dano da bala que a lataria leva (viaturas inclusive): pistola ≈ 5, fuzil ≈ 7,5 por tiro.
		shotFloor: 0.12,       // Bala (e chute/taco) sozinha não leva a vida abaixo desta fração: o carro fica fumaçando e todo furado, mas inteiro…
		shotIgnite: 0.03,      // …e dali cada tiro tem esta chance de pegar no tanque e começar o fogo (Vehicle.takeDamage). Batida, fogo e explosivo não têm piso.
		armorMul: 0.06,        // BLINDADOS (caveirão, tático — spec.armored): fração do dano que a chapa deixa passar…
		armorFloor: 0.4,       // …e a vida nunca cai abaixo desta fração: não pegam fogo nem explodem (Vehicle.takeDamage).
		driverHp: 100,         // Vida de quem dirige um carro de trânsito ou uma viatura: tiros pelo LADO DO MOTORISTA vão tirando (Combat._carShot).
		glassDriver: 0.85,     // Fração do dano da bala em quem dirige quando ela entra pelo vidro (pela porta/lataria: doorDriver).
		doorDriver: 0.45,
		runOverSpeed: 3.0,     // Velocidade (m/s) a partir da qual o carro machuca quem está na frente.
		runOverDmg: 7.5,       // Dano em quem é atropelado por m/s acima de runOverSpeed (8 m/s ≈ 38; 17 m/s ≈ 105).
		// ATROPELAMENTO EM FAIXAS (vehicle/Collisions.js). A força `s` (m/s) do toque = a velocidade RELATIVA carro − pessoa contra a face da
		// lataria que tocou (para-choque, porta) + `tang` × a de raspão (ao longo dela), ± `jitter`. Abaixo de `bump`: só o casco empurra.
		// Até `fall`: ESBARRÃO — cambaleia (Flinch.stagger) e é levado `drift` + s × `driftK` m, sem cair, dano leve (s − bump) × `bumpDmg`.
		// Até `throw`: QUEDA; acima, ARREMESSO: o corpo físico leva o carro (PhysRagdoll — rag.car); a faixa só escolhe dano e desfecho.
		// Esbarrões seguidos somam DESEQUILÍBRIO (× `bal`, some a `balDecay`/s): o segundo esbarrão logo depois derruba.
		hit: { bump: 1.6, fall: 5.5, throw: 9, tang: 0.45, jitter: 0.12, bumpDmg: 1.2, drift: 0.25, driftK: 0.12, bal: 0.6, balDecay: 2.5, cd: 0.7 },
		smokeBelow: 0.35,      // Fração de vida abaixo da qual sai fumaça.
		burnTime: [4.5, 6.5],  // Segundos pegando fogo antes de explodir.
		explosionR: 9,         // Raio da explosão (u).
		// BATIDAS DE BURNOUT (Game._onCarImpact → Game._burnout → Vehicle.rollover). Força da batida (m/s; 10 m/s = 36 km/h): contra
		// muro/poste, a queda brusca de velocidade (dv); carro contra carro, a velocidade com que os dois se aproximavam (o dv medido fica
		// baixo: o choque divide o impulso e a física espalha a pancada por vários passos — 140 km/h na traseira de outro mediam 15).
		rollDv: 15,            // pancada DE LADO a partir daqui: o carro pode ROLAR (chance de 25% subindo até rollAlways)
		rollAlways: 23,        // de lado, a partir daqui ele sempre rola (≈ 85 km/h na porta de outro carro)
		flipDv: 27,            // pancada DE FRENTE/DE TRÁS a partir daqui: pode dar CAMBALHOTA (≈ muro de frente acima de 100 km/h)
		flipAlways: 34,        // de frente, a partir daqui sempre
		explodeDv: 36,         // batida fortíssima: o carro EXPLODE na hora (o do jogador precisa de explodeDv + playerExplodeExtra)
		playerExplodeExtra: 8,
		wreckLife: 45,         // Segundos até a carcaça poder sumir (fora da tela) — e nunca antes de o fogo apagar (wreckBurn + 25 s).
		wreckBurn: [60, 100],  // Segundos que a CARCAÇA continua em chamas depois da explosão (as chamas vão baixando até virar só fumaça).
	},

	wanted: {
		maxLevel: 6,
		escalateEvery: 6,      // s mínimos entre estrelas por crimes comuns (matar policial sobe na hora)
		// FUGA (estilo GTA): a polícia enxerga num cone à frente (fovCos) com linha de visada — de perto (nearSense) sente em volta.
		// Sem ninguém te ver, a contagem `lose` anda; fora da ÁREA DE BUSCA (círculo em volta de onde te viram por último, raio
		// sight × searchK) ela anda `outsideRate`× mais rápido. Policial colado (closeNoEscape) sem te ver só PAUSA a contagem.
		fovCos: 0.34,          // cos do meio-ângulo do cone de visão (≈ 70° para cada lado)
		nearSense: 11,         // u: de tão perto a polícia percebe você mesmo de costas
		searchK: 1.15,         // raio da área de busca = sight do nível × isto
		outsideRate: 1.8,      // fora da área de busca a fuga anda este tanto mais rápido
		levels: [
			null,
			{ sight: 30, lose: 5,  radio: false, dispatchR: 40,  cars: 0, heli: false, swat: 0, army: 0, blocks: 0 },     // 1★: só quem viu (sem rádio, sem viatura extra)
			{ sight: 46, lose: 11, radio: true,  dispatchR: 130, cars: 2, heli: false, swat: 0, army: 0, blocks: 0 },
			{ sight: 54, lose: 17, radio: true,  dispatchR: 170, cars: 3, heli: true,  swat: 0, army: 0, blocks: 0 },     // 3★: air unit
			{ sight: 62, lose: 24, radio: true,  dispatchR: 230, cars: 4, heli: true,  swat: 2, army: 0, blocks: 2 },
			{ sight: 72, lose: 32, radio: true,  dispatchR: 320, cars: 6, heli: true,  swat: 3, army: 2, blocks: 4 },
			// 6★ (maximum): no fixed search radius — the whole map is on alert (police/PoliceAIController.js)
			{ sight: 80, lose: 45, radio: true,  dispatchR: Infinity, cars: 8, heli: true, swat: 4, army: 3, blocks: 6, mapWide: true },
		],
		// Star states (police/WantedSystem.js): HOLLOW (reported, no suspect yet) · SOLID_WHITE (a unit sees the identified suspect) ·
		// FLASHING_WHITE (line of sight lost: units converge on the last known position) · RED (out of the immediate chase, still inside the
		// heat zone). flashFor: s of FLASHING_WHITE before RED | hollowLose: s unseen that clear a HOLLOW star | reacquire: s of continuous
		// sight a unit needs to recognize a suspect whose outfit/vehicle no longer match the description.
		display: { flashFor: 6, hollowLose: 45, reacquire: 2.5, recognizeRange: 16 },
		// Evidence (police/EvidenceManager.js): street cameras hold the footage for `cameraReview` s before alerting (shoot the camera
		// first); the description (outfit, vehicle, weapon) lasts `memoryHours` game hours.
		evidence: { cameraReview: 12, cameraHitR: 0.55, memoryHours: 48 },
		// Two allies in the same chase who split up beyond `apart` (after being within `together`) cost the police one star.
		companions: { together: 15, apart: 70 },
		// Focus (police/FocusAbility.js): CapsLock outlines nearby police through walls for `duration` s; the minimap no longer shows them.
		focus: { duration: 5, cooldown: 22, range: 90 },
	},

	// Helicóptero da polícia (3★+): enxerga por cima dos prédios, holofote, metralhadora a partir de `fireFrom`★.
	// Não vê quem está debaixo de cobertura (viaduto, ponte, toldo, posto) nem escondido; sem te ver, varre a área em espiral.
	heli: {
		hp: 380,               // Dá para derrubá-lo a tiros (pistola ≈ 16 tiros).
		speed: 18,             // m/s (65 km/h): acompanha carro na cidade, mas quem acelera na avenida (25+) abre distância.
		accel: 9,
		alt: 14,               // Altura de voo.
		sight: 48,             // Te acompanhando, não te perde até esta distância (sem linha de visada; +6 por ★ acima de 3; −30% num
							   // alvo rápido: o holofote não acompanha um carro a 100 km/h)...
		spot: 20,              // ...mas para te ACHAR (de novo) você precisa cair no holofote: até isto do ponto embaixo/à frente dele.
		orbit: 7,              // Raio da órbita sobre o jogador.
		fireFrom: 4,           // ★ a partir das quais ele atira.
		fireRange: 46,
		spawnDist: 170,        // Entra voando de tão longe.
		delay: 16,             // Segundos entre chegar ao nível e o helicóptero aparecer.
		cooldown: 45,          // Segundos até vir outro depois de derrubado.
		sortie: [0, 0, 0, 70, 95, 0],   // Autonomia por ★ (s no ar; 0 = sem limite): acabou, ele vai abastecer — a brecha para sumir.
		refuel: 35,            // Segundos fora (abastecendo) até voltar.
		// ATIRADOR DE ELITE (5★): no lugar da metralhadora, um tiro certeiro — antes, a MIRA LASER fica em você por `aim` s (dá tempo de
		// sair dela: cobertura, túnel, viaduto, sair da vista). dmg: × o dano do revólver | gap: [mín., sorteio] s entre tiros.
		sniper: { from: 5, aim: 1.7, range: 44, dmgMul: 1.25, spread: 0.12, gap: [2.6, 2.2] },
	},

	police: {
		legShotFall: true,     // Tiro na perna derruba o policial (PoliceOfficer._shotReact: cai com o corpo físico, levanta e volta à perseguição).
		// Patrulha sempre presente no mapa.
		patrolCars: 5,
		patrolOfficers: 8,

		shootFromStars: 2,     // A partir de quantas ★ a polícia atira mesmo sem você atirar (99 = nunca: só reage a tiros do jogador).
		hearMemory: 22,        // Quanto tempo (s) quem ouviu um tiro continua indo ao local.
		weaponsFreeTime: 24,   // Segundos de "armas liberadas" após um tiro do jogador.
		shootRange: 44,        // Alcance em que policiais (a pé e nas viaturas) atiram com armas liberadas.
		// Flagrants are decided at the exact moment of the crime (police/CrimeExposure.js, police/HeatStateMachine.js): a unit that
		// sees the player (sightRange, line of sight), a camera or a witness. Hearing a shot only sends units to the spot.
		hearRadius: 55,        // Policial a até isto de um tiro do jogador OUVE: vai ao local e passa a atirar (armas liberadas).
		maxOfficers: 42,       // Teto de policiais a pé (patrulha + reforços que descem das viaturas).
		sightRange: 28,        // SEM estrelas: alcance em que um policial presencia um crime (≈ a tela). Com ★ vale o `sight` do nível.
		callRadius: 70,        // Testemunhas que ligam (assalto) só trazem a polícia que estiver a até isto do local.

		bustRange: 8,          // Distância da polícia que conta para a prisão.
		bustTime: 5,           // Segundos colado na polícia para ser preso (dá tempo de reagir e fugir a pé).

		// Interceptação preditiva (viaturas).
		interceptSpeed: 22,
		leadTimeMax: 2.4,

		// Policiais a pé.
		officerRadius: 0.4,
		officerPatrolSpeed: 1.5,
		officerChaseSpeed: 5.8,        // (a pé, perseguindo: um pouco mais lento que o jogador correndo — dá para fugir enquanto houver fôlego)
		officerWanderRadius: 30,
		closeNoEscape: 16,     // Policial a menos disso (u), mesmo sem te ver (atrás de parede), PAUSA a contagem da fuga.
		movingSpread: 14,      // Atirar num carro em movimento: o erro cresce 1× a cada isto de m/s (até 2,4×).
		maxChasers: 1.5,       // Viaturas de reforço no máximo = viaturas do nível × isto (o resto patrulha).
		// 1★ (minor offense): the police run slower, must get closer to arrest and lose the player more easily behind walls; arrested
		// at 1★ the player is released within a few hours. Bail and confiscation: HeatStateMachine (HEAT_TUNING).
		oneStar: { bustRange: 4.5, closeNoEscape: 14, chaseMul: 0.8, hours: [3, 5] },
		// Batida PIT (PoliceCar._pit): na cola do seu carro, a viatura encosta na sua traseira de lado e o carro roda (Vehicle.spinOut).
		// first/gap: [mínimo, sorteio a mais] s até a 1ª tentativa e entre tentativas (× highMul a 4★+) | window: s de cada tentativa |
		// power: guinada (rad/s) do giro | minLevel: ★ a partir das quais tentam.
		pit: { first: [2.5, 2.5], gap: [4, 4], highMul: 0.65, window: 1.8, power: 3.8, minLevel: 2 },
		// Tapete de pregos (Roadblocks): estendido no asfalto antes de cada bloqueio (4★+). Passou por cima: os pneus que pisaram furam
		// (blindado não). ahead: u do bloqueio, do lado de fora | len: u de largura (atravessa a rua) | depth: u.
		spikes: { ahead: 11, len: 11, depth: 0.95, minLevel: 4 },
	},
};

// Saved choices that shape Config before the game reads it (the graphics preset itself: src/core/Graphics.js, loaded right after).
(function applySavedChoices() {
	Store.remove('quality');                                                    // (o AutoQuality antigo gravava o perfil leve: não vale mais)
	const s = Store.getJSON('settings', null) || {};
	if (typeof s.cars3d === 'boolean') Config.art.cars3d = s.cars3d;
})();
