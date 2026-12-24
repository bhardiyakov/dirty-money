# Câmera de 3ª pessoa oficial e o horizonte (dezembro/2026)

O jogo é todo em 3D, então lá fora sobrou **uma câmera só**: a de 3ª pessoa, baixa, atrás do personagem ou do veículo — a pé, logo
atrás e um pouco acima da cabeça, olhando de leve para baixo (o personagem grande no centro de baixo da tela); dirigindo, ~13° abaixo do horizonte. A câmera alta de antes (2,5D, 45° a 56°, ortográfica ou em perspectiva) saiu com as chaves dela
(`?cam=ortho`, `?cam=top`, `?ape=alto`, `?persegue=0`, `Config.camera.tilt/persp/perspFov/perspMinDist/tallest/carCompass/footFollow…`).
Só os **interiores pintados** continuam com a câmera de cima; as salas 3D usam a de 3ª pessoa.

Com o horizonte na tela, o que se vê vai até onde o aparelho aguenta. Por isso a distância virou **duas contas separadas**.

| | O que é | Quem usa | Valor |
|---|---|---|---|
| **Raio da vida** | `Config.camera.chase.far` | pessoas, trânsito, a lógica deles (Spatial/Zones, NPCManager, Pickups) | 45 m (Mínimo) a 125 m (HD), como antes |
| **Horizonte** | `Horizon.effective()` (`lod/Horizon.js`) | o fim da névoa, o recorte da câmera (`maxZ`), as faixas do LOD | 140 m (Mínimo) a 1 km (HD), regulado pelo aparelho |

Lá longe é paisagem: o trânsito continua nascendo a ~100 m, como no GTA.

## A câmera (`core/camera.js`)

- **Uma geometria.** A altura vem de `back × tan(olhar + drop)`, nunca abaixo do teto do veículo + 1,5 m; a distância vem de
  `altura ÷ sen(olhar)`. A pé valem `footBack`/`footDrop` e o olhar da `FootCamera` (`Config.camera.foot3p.pitch`, 5°).
- **A pé, logo atrás e um pouco acima da cabeça** (dezembro/2026, pela imagem de referência do jogador). Com o olhar padrão
  (`foot3p.pitch`, 11° para baixo) a câmera fica `footBack` = 3,5 m atrás e a `3,5 × tan(11° + 22°)` ≈ 2,3 m do chão: o personagem
  aparece GRANDE no centro de baixo da tela (os pés a ~91% da altura, a cabeça a ~44%), de costas, com a rua à frente e o horizonte
  a ~30% do alto. Correndo, ela recua `footRunBack` (0,8 m). O piso é `footEyeMin` (1,25 m); olhando mais para baixo (mouse,
  analógico ou dedo ↕, até 68°) ela sobe em órbita. Antes ficava a 6,6 m, na altura do ombro (1,6 m): o personagem pequeno no meio
  da tela.
- **Colisão** (`_collide`, `Config.camera.chase.collide`). O caminho da cabeça de quem ela segue até a câmera é testado contra as
  caixas dos prédios (`CityGrid.obstaclesAround`; nos interiores, as paredes da sala). Ficam de fora os paredões do relevo, as
  grades de ponte, o que é mais baixo que 1,4 m e as peças finas. Batendo, a câmera **encosta na hora** (0,4 m antes da parede) e
  **volta devagar** quando o caminho abre. O recorte perto (`minZ`) encolhe junto, para a parede não cortar a imagem. No voo a
  colisão fica de fora.
- **Sem tremer nem "piscar" no celular** (dezembro/2026). Girando com o dedo em beco apertado, a câmera dava pequenos zooms no
  personagem e voltava (o raio único passava rente às quinas, batendo e soltando a cada quadro). Agora:
  - **três raios** (o do meio e dois de lado, a `collide.radius` = 0,35 m): vale o menor, então a quina não "abre e fecha" no giro;
  - **encosta suave** quando falta pouco (< 0,8 m: ~30/s, nunca mais de 0,35 m atrás de onde deveria) e na hora quando falta muito;
  - **segura** `collide.hold` = 0,6 s depois de encostar antes de voltar, e volta a `ease` = 2,2/s (a 35% disso enquanto o dedo gira);
  - **o chão sob a câmera** é o maior de três pontos (a câmera e 0,8 m para cada lado), num piso suavizado que sobe rápido (14/s) e
    desce devagar (4/s) — antes cada degrau do relevo puxava a câmera para cima e para baixo;
  - **pinça com folga**: os dois dedos só dão zoom depois de abrir/fechar 24 px (`TouchControls.PINCH_START`); o segundo dedo que
    encosta sem querer ao girar não mexe mais no zoom.
  Medido com `camjit` (giro de 60°/s, 8 s, no beco da favela em −470, 500): tremor da distância de 20 → 11, encostadas bruscas 6 → 3,
  trocas do recorte perto 11 → 5; em −520, 470: 5,9 → 1,4 e 2 → 0.
- **Girar a câmera no celular: um dedo no lado direito** (dezembro/2026). Como nos jogos 3D de celular, o dedo que encosta na tela
  à direita de 40% da largura (fora dos botões) arrasta a câmera: → ← gira (`lookTouch`, rad por px), ↑ ↓ sobe e desce o olhar
  (`lookTouchPitch`, graus por px). Vale a pé e dirigindo. O dedo que começa num botão é do botão; o lado esquerdo é do analógico;
  dois dedos continuam dando zoom (pinça) e giro (torção). `TouchControls._bindPinch` → `InputManager.touchDrag`.
- **Dirigindo, o olhar também sobe e desce** (`CompassCamera.pitchBy`, `carPitch`). Mouse com o botão direito, analógico direito ↕ e
  o dedo no celular somam até `Config.camera.carPitch` (−9° a +40°) ao olhar padrão do veículo. Solto por `lookHold` s, o giro e a
  altura voltam sozinhos para trás do veículo (rapidez `lookReturn`).
- **O chão sob a câmera.** A câmera não entra no terreno: subindo a encosta, ela passa por cima e mira o mesmo ponto.
- **Helicóptero e avião.** Os dois usam a mesma câmera atrás e na altura deles (`footLift` = a altitude). O helicóptero ganhou
  `fwdToRef`, `velocity`, `camLen` e `camRoof` para ser seguido como veículo. Voando (o avião sempre; o helicóptero acima de 2 m do
  chão ou do telhado), `setAir` abre a névoa e o alcance com a altitude e a velocidade. Os trancos de asfalto do balanço ficam de fora.
- **Mira** (`combat/Aim.js`):
  - o raio do mouse acha o chão na altura do peito;
  - apontando para o céu, ou para além de `Aim.FAR` (80 m), o ponto fica a 80 m do jogador, na direção do raio;
  - os pixels por metro (`_pxPerM(P)`) dependem da distância do olho ao ponto: o retículo, o ímã da mira e a área de clique de cada
    alvo têm o tamanho certo perto e longe.

## O horizonte pelo aparelho (`lod/Horizon.js`)

Cada nível gráfico (`core/Graphics.js`) dá `horizon: [começo, mínimo, máximo]` e `lod: [fine, mid, big]`.

| Nível | Horizonte (começo / mín. / máx.) | Faixas fine / mid / big |
|---|---|---|
| Mínimo | 140 / 100 / 200 m | 40 / 75 / 130 m |
| Low | 220 / 150 / 320 m | 60 / 110 / 200 m |
| Medium | 380 / 240 / 600 m | 100 / 190 / 340 m |
| High | 650 / 380 / 1.000 m | 150 / 280 / 500 m |
| HD | 1.000 / 550 / 1.600 m | 200 / 380 / 750 m |
| Celular médio | 280 / 180 / 420 m | 80 / 150 / 260 m |
| Celular baixo | 200 / 140 / 280 m | 55 / 100 / 180 m |

O **regulador** (`Horizon.tick`) roda com o dt real de cada quadro e só com placa de vídeo de verdade; no rasterizador por
software, o dos testes, ele fica parado no começo do nível.

- **Medida.** A cada 1 s, um quadro conta como atrasado quando passa de 1,25× o tempo dele. Com 20% ou mais de atrasados em duas
  janelas seguidas, o horizonte encolhe 15% e o regulador guarda um **teto** um pouco abaixo de onde atrasou.
- **Crescimento.** Com 4 janelas limpas (quase nenhum atraso e o trabalho do quadro abaixo de 55% do tempo dele), o horizonte cresce
  8% até o máximo do nível ou o teto. O teto sobe 5% a cada 30 s sem atraso.
- **Suavidade.** A névoa anda até o alvo a ~15%/s: o horizonte nunca pula na tela.
- **Memória.** O horizonte alcançado fica guardado por nível e placa (`Store 'horizon'`). A sessão seguinte começa nele.
- **Qualidade automática** (`core/AutoQuality.js`):
  - antes de tirar qualquer coisa da imagem, ela pede o horizonte de volta (`giveBack`, −18% até o mínimo);
  - os degraus de processador "distância de visão menor" baixam o máximo do horizonte junto (`capMax`).
- **Ajustes manuais.** Em Ajustes › Gráficos avançados:
  - **Distância de visão** (Automático, 150 m a 1,6 km, ou `?horizonte=N`) fixa o horizonte e o regulador para;
  - **Distância dos detalhes** multiplica as faixas fine e mid; "Até as paredes" leva o miúdo até a faixa das grandes.
- **Partida.** Antes de o mapa de longe ficar pronto (cerca de 0,1 s de trabalho em fatias logo depois da carga), o horizonte não
  passa do raio do terreno carregado.

## O LOD no chão (`lod/AirLod.js`, `DetailCuller.js`, `FarProxy.js`)

As três camadas do LOD do voo (`docs/ceu-clima-voo.md`) agora valem no chão também, com os raios do horizonte. As faixas crescem
com o horizonte, de 0,6× a 1,5× do começo do nível.

| Faixa | Até | O que fica |
|---|---|---|
| fine | `R.fine` | acabamento, meio-fio, calçada da favela, vitrines, fios, postes, placas, pontos de ônibus, brilhos |
| mid | `R.mid` | vegetação da cidade e do terreno, pátios, degradês, pedras |
| big | `R.big` | paredes, telhados, ruas, calçadas, o chão do terreno, as copas de longe (manto); telhados e paredes 3D (`Roofs3D`, `Walls3D`) cortam aqui também |
| (longe) | horizonte | o **mapa de longe**: relevo grosso, quadras e cada prédio numa caixa (83 mil triângulos o mapa inteiro) |
| far | horizonte | os marcos que são o horizonte: o Cristo e o morro dele, o Pão de Açúcar, e as pontes inteiras (tabuleiro, muretas, laje e pilares: o mapa de longe não tem nada sobre o mar, e delas só sobrava a sombra) |

Cada faixa usa a distância do **olho** até a caixa da malha. A malha escondida ganha `layerMask = 0` e sai até da avaliação de
malhas ativas. Toda borda tem 8% de histerese. A avaliação roda a cada 0,25 s, ou quando o olho anda 4 m, ou quando o horizonte
muda.

**O anel do render** (`core/Spatial.js`, `RenderCuller.ringR`) funciona em duas partes:

- **o retângulo da vida**: as candidatas do Babylon vêm das células de 64 m em volta do foco, como antes;
- **o anel do horizonte**: além do retângulo, até a faixa das grandes, entram só as malhas com faixa (`_lodBand`). Os marcos entram
  sempre. Pessoas, carros e objetos soltos ficam só no retângulo.

**O mapa de longe nunca passa por cima do chão de verdade.** Ele fica ligado também perto do jogador, escondido só por estar
afundado (`FarProxy.SINK`, 2,6 m). Antes, cada vértice da grade grossa (16 m) e cada canto da laje de uma quadra ficavam no relevo do
próprio ponto. Numa encosta, o plano entre eles furava o morro e engolia o pé de quem andava ali. Agora `FarProxy.heightGrids` põe cada
vértice no **mínimo** do relevo das células vizinhas, amostrado a cada ~4 m. As lajes de quadra em terreno inclinado são subdivididas em
células de 8 m com essa mesma regra; as planas continuam num quadrilátero só. Medido na favela, o mapa de longe ficava até 1,5 m acima
do chão e agora fica sempre pelo menos 2,3 m abaixo. Custa 83 mil triângulos no mapa inteiro, contra 77 mil antes.

**O morro de longe tem a forma do morro de perto** (dezembro/2026). Com uma célula só de 16 m, o alto de um morro a pique ficava até
42 m abaixo do verdadeiro, e as plantas do cume pareciam flutuar sobre uma calota verde. Agora:

- a grade de longe assenta nas células do terreno (o mesmo começo, em `Config.world.minX/minZ`), igual para todos os pedaços do mapa;
- a célula que erra o chão em mais de 3 m (`FarProxy.ROUGH`; 6 m no celular) é partida em 4 × 4, e cada pedaço de 4 m coincide com
  uma célula do terreno, com o mesmo corte em diagonal (`WorldMap.turned`);
- na divisa com uma célula inteira a borda fica reta, então não abre fresta (0 em 277 mil amostras);
- a subida até o relevo termina onde o terreno carregado pode acabar (`FarProxy.liftR` = 72% do raio de carga, em `lod/AirLod.js`);
- a Pedra do Farol fica de fora: ela tem malha própria, visível de qualquer distância;
- na costa o chão de longe desce 15 cm por metro para baixo do mar (até 3 m), como uma praia. Rente à água, as células de 16 m
  apareciam como degraus azuis e brancos na linha da areia.

| Mapa de longe contra o relevo (morros) | Antes | Agora |
|---|---|---|
| Distância até o chão de verdade, mediana | 1,2 m | 0,6 m |
| … em 97% dos triângulos | 8,8 m | 2,4 m |
| … no pior ponto | 41,8 m | 4,7 m |
| Triângulos que passam por cima do chão | 97 | 0 |
| Triângulos de chão no mapa inteiro | 35.572 | 64.134 (189.504 com a mata, abaixo) |

**A mata dos morros de longe** (dezembro/2026). As árvores de verdade só existem até o raio de carga (230 m). Além dele o morro era um
gramado liso, pintado de verde. Agora o próprio chão de longe sobe até a altura das copas onde há floresta:

- `FarProxy._wood(x, z)` responde o mesmo que `TerrainBuilder._plant`: célula de floresta, sem penhasco, a 3 m de qualquer pista, fora
  das quadras e dos marcos. `_canopy` dá a altura (3 m na beira, 3,5 a 9 m no meio), guardada em `ffA.z`;
- as células com mata são partidas em 4 m, com o mesmo corte do terreno. No celular e nos presets mínimo e baixo ficam em 16 m, e a mata
  só sobe onde as células vizinhas também são floresta;
- o shader desenha as copas (`ffCrowns`): contorno irregular, tom próprio, tufos de folha, 1 em 80 florida. Menor que um pixel, a copa
  vira a cor média. O tom é o das árvores de perto: claridade 0,52 contra 0,53, matiz 129° contra 125° (OKLab, na tela);
- custo: 150.206 → 275.576 triângulos no mapa de longe inteiro, montado em fatias (0,5 a 0,7 s no total, antes 0,34 s).

**O telhado das casas de longe** (dezembro/2026). As casas (cerca de 1.400) viravam uma caixa de tampa plana e rosada no mapa de longe. Agora
`WorldBuilder.hip(lote)` dá o telhado (beiral, cumeeira, quatro águas e o tom do barro) e os dois usam o mesmo: `_hip` com a foto da telha,
de perto; `FarProxy._block` com o tom liso, de longe. A caixa de longe continua escondida dentro da casa de verdade: o beiral dela só sai
para fora das paredes (`ffA.xy`) com a distância, onde a casa de perto já não é desenhada.

**Sem buraco no voo** (dezembro/2026, `TerrainBuilder.covers`). O pedaço do mapa de longe (512 m) só some quando, além de estar
inteiro perto (`R.big`), **todo o chão de verdade dentro dele já está montado** — cada pedaço de terreno de 128 m que tem chão fora
da cidade e do mar. Antes ele sumia só pela distância: no voo o longe sumia até ~700 m, mas o terreno carrega num raio de 150 a
230 m e chega atrasado no voo rápido, então o morro ficava com buracos (medido: 8 a 25 pedaços de 128 m faltando por vez) até o
pedaço carregar. Agora o longe segura o lugar até o detalhe chegar. Descartar um pedaço de terreno pede a reavaliação na hora.
`tests/100_voo_sem_buraco.test.cjs` voa baixo e alto sobre os morros e confere zero buracos.

**O chão de perto segue a encosta** (`MeshBatch._tessellate`). A aresta com menos de 4,2 m (`Config.relief.tess`) nunca era partida.
Na serra, o chão desenhado chegava a 1 m acima ou abaixo de `Relief.at`, a altura em que as pessoas pisam. Agora a aresta com mais de
1,4 m também é partida quando o relevo foge dela mais de 0,2 m. O desvio caiu para ±0,2 m. Na serra, o chão ganhou ~30% de
triângulos; na cidade plana, não mudou.

`?lod=0` desliga o LOD do chão (tudo no detalhe cheio até o horizonte, para comparar).

## O horizonte sem borrão

O fim da vista não é um borrão azul, e só mostra o mapa de verdade:

- **Sem desfoque.** A pós (`render/Lighting.js`) não borra mais a faixa do horizonte (o *tilt-shift* saiu) e o rastro (`render/Trails.js`)
  é só o da velocidade.
- **A névoa tem teto.** Com céu limpo ela para em `Config.camera.chase.haze` (76%) no fim do horizonte: o longe fica esmaecido, mas
  com a cor dele. O teto vai na densidade da névoa (`−1000 − (1 − haze) × 100`; o `EDGE_FOG` do `camera.js` lê) e em
  `CompassCamera.hazeMax` para os shaders próprios (pessoas, carros, céu). Tempo fechado e nuvem sobem o teto até 1.
- **Sem paisagem inventada.** Antes, um anel (`lod/Skyline.js`) pintava além do recorte serras, morros e uma cidade que não existiam
  no mapa. Ele saiu (dezembro/2026): os prédios de verdade (perto, `Walls3D`/`Roofs3D`; longe, as caixas do `lod/FarProxy.js`) e os
  marcos reais vão até o fim da névoa, e depois do recorte fica o céu.

## A vida sem piscar (`Zones.life`) e a fechada (`vehicle/Fechada.js`)

Com o horizonte longe, pessoas e carros que nasciam, sumiam ou eram reposicionados na borda do raio da vida apareciam e sumiam no meio
da tela. Agora:

- **Esmaecer na borda.** Entre `Zones.lifeA` e `lifeB` (os últimos ~25% do chão à vista, terminando 8 m além dele: ~80→106 m no
  High) pedestres (`Char3D`) e veículos (`CarArt3D`) se desfazem num **pontilhado ordenado 4×4**; além de `lifeB` nem são desenhados.
  `lifeB` fica dentro do recorte do render e antes do anel onde o trânsito nasce (`Zones.sr`): o carro novo entra ao longe já
  esmaecido. A mancha de sombra do pedestre encolhe junto.
- **Nascer esmaecendo.** Quem é reposicionado (`NPC.relocate`, `NPCManager.borrow`, `Vehicle.teleport`) entra em 0,9 s (`_born`).
- **Sumir só escondido.** O pedestre longe só volta ao estoque fora da tela ou além do esmaecer; quem chega ocupa uma vaga fora da tela
  (`PedestrianSystem.arrive`, `docs/pedestres.md`). O carro preso, o largado e a viatura que "chega" (`PoliceCar._relocate`) também só somem com `Zones.hidden` — além do esmaecer ou fora do frustum.
- **A fechada.** Rápido demais para o mundo acompanhar — o raio da vida passa em menos de 3,4 s (e acima de 30 m/s, ~110 km/h), por 2 s
  seguidos — um motorista à frente **fecha o jogador**, como a Rockstar faz: um carro do trânsito à frente (ou um trazido para a via,
  além do esmaecer) anda devagar até o jogador chegar a ~2,3 s dele, vem para a linha dele, pisca o alerta, buzina e freia até parar.
  Ou o jogador freia, ou bate. Acaba quando ele fica abaixo de 8 m/s por 1 s, passa o carro ou desiste; a próxima, só 15 s depois.
  Nunca em corrida, de barco, avião ou helicóptero. `Config.traffic.cutoff`; `?fechada=0` desliga.
- Medido andando pelo centro (sonda com a câmera girando): 1 entrada brusca em ~5 mil pedestres vistos (era a maioria das entradas).

## Mira e balas em 3D (`combat/Aim.js`, `combat/Combat.js`)

Com a câmera em perspectiva, o tiro vai a um **ponto do mundo**: o peito do alvo sob o retículo ou, sem alvo, onde o raio da câmera
bate primeiro — o chão (relevo e tabuleiros), uma parede/telhado (caixas do `CityGrid`) ou, mirando o céu, um ponto longe no alto
(`Aim._worldAt`). A bala sai da altura da arma de quem atira (`Combat.levelOf`: pulo, viaduto, telhado, altitude do helicóptero)
e voa em linha reta até lá, com espalhamento no plano e na altura. Acerto = perto no plano **e** dentro da faixa de altura do alvo
(`Combat.spanOf`: em pé 1,85 m, agachado 1,25, caído 0,6; carro, barco, helicóptero). Paredes param a bala só abaixo do topo delas;
o chão também. A IA mira no alvo (`at`) ou em quem está na linha do tiro. Traçantes inclinados (`SparkFx.tracer3`).

## Pontes no alto (`map/RoadPlan.js` `bridgeH`, `map/Relief.js` `deck`)

O tabuleiro das pontes sobe em rampa (45 u) a partir de onde a água começa e fica a 7 m no vão. A física continua plana: a altura
entra pelo relevo — `Relief.at` soma o tabuleiro, então quem anda, dirige ou brilha em cima sobe junto (pessoas, carros, postes,
sangue, câmera, balas). Quem está **embaixo** (nadando, de barco: `Player.underBridge`, `actor.under`, `camera.under`) usa
`Relief.ground`, só o terreno; o mundo estático (`MeshBatch`) também, e `WorldBuilder._bridges` constrói o tabuleiro, a laje,
as muretas e os pilares na altura certa.

## Medido (Chromium por software, 1280×720, 15h, céu limpo)

Antes: câmera alta, névoa a 110 m (High) e 80 m (Low). Agora: câmera de 3ª pessoa, horizonte a 650 m (High) e 220 m (Low).

| Nível · lugar | Antes: desenhos / triângulos | Agora: desenhos / triângulos |
|---|---|---|
| High · favela | 276 / 1,10 M | 542 / 1,39 M |
| High · centro | 243 / 0,65 M | 441 / 0,82 M |
| High · Lagoa | 159 / 0,35 M | 424 / 0,67 M |
| Low · favela | 131 / 0,60 M | 181 / 0,70 M |
| Low · centro | 143 / 0,54 M | 149 / 0,54 M |
| Low · Lagoa | 80 / 0,22 M | 143 / 0,29 M |

- **High**: o horizonte cresce 6×, as chamadas de desenho 1,6× a 2,7× e os triângulos 1,3× a 1,9×.
- **Low**: o horizonte cresce 2,75×, as chamadas de desenho 1,0× a 1,8× e os triângulos 1,0× a 1,3×.

O mapa de longe custa 9 mil a 37 mil triângulos em vista. Numa placa que não aguenta, o regulador encolhe o horizonte antes de a
qualidade automática mexer na imagem.

## Testes

- `tests/34_perspectiva.test.cjs` confere:
  - a câmera de 3ª pessoa é a única lá fora, e as chaves antigas não a trocam;
  - o horizonte aparece na tela;
  - a névoa termina no horizonte do aparelho;
  - o raio da vida é menor que o horizonte;
  - as faixas são crescentes, o LOD vale no chão e o mapa de longe está à mostra;
  - o anel do render inclui as grandes e deixa o miúdo de fora;
  - a mira acha o chão e, no céu, um ponto a 80 m;
  - os pixels por metro caem com a distância;
  - a câmera de costas para um prédio encosta antes da parede.
- `tests/43_camera3p.test.cjs` cobre o carro, a pé e o helicóptero: a câmera atrás dele e a névoa que abre com a altitude.
- `tests/88_horizonte_vida.test.cjs` confere a câmera a pé logo atrás e acima da cabeça (o personagem grande no centro de baixo), o horizonte sem borrão (teto da névoa, o anel da
  silhueta), o esmaecer da vida (sem pipocar na tela), a fechada numa reta em alta velocidade e as luzes da cidade no voo noturno.
- `tests/89_tela_limpa_camera.test.cjs` confere, num celular, a Tela limpa (sem faixas, cartões, títulos nem avisos que o jogador
  não pediu), os balões dos NPCs (logo acima da cabeça, menores longe, no máximo 4, sem se cruzar) e o dedo no lado direito girando
  e subindo o olhar dirigindo — e a câmera voltando sozinha para trás do carro.
- Os testes 12 (giro), 66 (a pé depois do veículo), 73 (celular), 83 (voo), 84 (Ajustes) e 85 (Mínimo) seguem a nova divisão entre
  vida e horizonte.
