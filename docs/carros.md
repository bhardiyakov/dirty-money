# Carros — atlas vetorial pronto (outubro/2026)

Os carros deixaram de ser desenhados por código na carga. Eles vêm do pacote **"Carros 2D — vista de cima"** (desenho
vetorial com degradês e brilho, frente para a direita) e de **23 modelos novos** feitos no mesmo estilo: são **36 modelos**,
o dobro e pouco dos 13 do pacote, cada um repintável em qualquer cor e com 3 fases de amassado.

| Classe (trânsito) | Modelos |
|---|---|
| `hatch` — compactos | `hatch_moderno` (Onix), `hatch_moderno2` (HB20), `compacto_aventureiro` (Kwid), `quadradinho` (Uno), **`hatch_esportivo`** (Golf GTI), **`mini_eletrico`** (Dolphin Mini) |
| `old` — antigos | `besouro` (Fusca), `seda_classico` (Chevette), `hatch_90` (Gol bolinha), `hatch_80` (Gol quadrado), **`sedan_70`** (Opala), **`brasilia`** (Brasília), **`perua_antiga`** (Caravan) |
| `sedan` | **`sedan_popular`** (Prisma), **`sedan_medio`** (Corolla), **`sedan_luxo`** (Classe E) |
| `suv` | `suv_compacto` (Creta), `suv_cupe` (HR-V), `suv_quadrado` (Renegade), **`suv_grande`** (SW4), **`jipe_offroad`** (Troller) |
| `sports` / `super` | **`esportivo`** (M3), **`muscle`** (Mustang) / **`super`** (Ferrari), **`super2`** (Lamborghini) |
| `pickup` | **`picape_pequena`** (Strada), **`picape_media`** (Hilux), **`picape_grande`** (F-250) |
| `van` | **`van_furgao`** (Sprinter), **`kombi`** (Kombi), **`minivan`** (Spin) |
| `taxi` | `taxi_sp`, `taxi_rio` (pintura própria) |
| forças | **`viatura`** (polícia), **`swat_van`** (blindado tático), **`militar`** (jipe do exército) — pintura própria |

Em negrito, os novos. Nomes no jogo são fictícios (`CarSheet.MODELS`); os desenhos são originais, sem logotipos.
A favela e as estradas de terra agora recebem a classe `old` (antigos), quase sempre com tinta desbotada.

## Como funciona

```
tools/carros/gerador.js   desenho de cada carro em SVG (porte do gen.py do pacote + modelos novos + marcas de batida)
tools/carros/index.html   rasteriza no navegador e monta o atlas  →  assets/cars/carros-atlas.js
src/art/CarArt.js         lê o atlas, shader de pintura/amassado, lote único de quads (CarBatch) e o sprite do carro (CarActor)
src/art/CarSheet.js       catálogo (física e desempenho), pinturas, classes, cores de fábrica de cada modelo
```

- **Um desenho por modelo, girado no shader** (antes: 32 direções assadas por modelo). O ângulo é exato: faróis,
  lanternas e o giroflex saem do lugar certo do desenho em qualquer direção.
- **Pintura no shader**: toda cor derivada da pintura no desenho é uma mistura dela com branco/preto, então cada pixel
  é `K + M1·pintura + M2·pintura2`. O build desenha o carro com as tintas em preto e em branco e separa K, M1 e M2. A
  tabela de pinturas é `CarSheet.PAINTS` (mesma numeração de antes: 6 = viatura, 12 = carcaça carbonizada, 13–18 =
  desbotadas…). `paint2` pinta teto de outra cor (mini elétrico, Opala, Kombi) e faixas (esportivos).
- **Amassados no atlas**: cada pixel guarda em que fase (1, 2, 3) uma marca aparece e quanto ela escurece/clareia.
  Trocar de fase é mudar um número no vértice — nada de folha extra. Fase 1: arranhões e trinca no para-brisa; 2: capô
  amassado, farol quebrado, vidro trincado; 3: frente esmagada, vidros estourados, teto afundado. Carcaça = pintura 12.
- **Portas**: a lâmina de cada modelo está no atlas e gira em volta da dobradiça (qualquer ângulo), com o vão escuro na
  lateral (`CarDoors`).
- **Um lote para todos os carros** (`CarBatch`, como o `GlowBatch`): todos os carros do mundo são quads de uma única
  malha, desenhada no grupo 1 (depois dos pedestres, antes das copas e dos brilhos), testando a profundidade do mundo.
  1 chamada de desenho para os carros e 1 para as portas abertas (nenhuma quando não há porta aberta).
- **Relevo (parecer 3D visto de cima)**: o gerador também desenha a ALTURA de cada carro (`CarGen.heightSVG`: carroceria
  na cintura com as bordas arredondadas, teto, caçamba rebaixada, giroflex e luminoso em cima do teto) e as máscaras da
  cabine, do teto e dos vidros. No build cada VIDRO vira um plano inclinado da borda do teto até o topo da carroceria
  (altura pela distância às duas bordas, em ponto flutuante); daí saem as normais, gravadas na textura C. O
  shader ilumina o carro com o **sol do mundo** (`CarArt.setSun`, chamado pelo `DayNight`): o lado virado para o sol
  clareia, o outro escurece, a lataria tem brilho e os vidros refletem o céu — mais claro no vidro virado para o lado do
  sol, então cada plano inclinado (para-brisa, vidro traseiro, janelas) se destaca do outro. Como a luz não gira com o carro, numa curva o
  brilho "escorre" pela carroceria. Motos, bicicletas, barcos, portas e o pneu ganham um domo tirado do alfa. Força em
  `Config.art.carRelief` (0 = plano, como antes). Teto e capô planos ficam iguais ao desenho (a luz é relativa a uma
  superfície plana): o efeito está nas bordas e na cabine.
- **Arquivo**: três texturas 1024×1024 (A = cor + alfa, B = pinturas + amassados, pré-multiplicadas pelo alfa — sem
  franja nos mipmaps; C = altura, normal e vidro), em PNG dentro de um `.js` (~1,6 MB). Por ser `.js`, funciona aberto por duplo clique (`file://`).
  A decodificação começa ao carregar a página (descompressão nativa do navegador, `PNG.decodeAsync`) e a carga do jogo
  só espera por ela antes de criar o trânsito.

## Medições (Chromium, PC; mesmas condições, versão anterior × atual)

| Métrica | Antes | Depois |
|---|---|---|
| CPU para preparar os carros na carga | 745–1.289 ms (assar 18–20 modelos × 32 direções) | 0 ms de "assar"; ~140 ms de decodificação em segundo plano, durante o menu |
| Memória de vídeo no início do jogo | 111 MB | **98 MB** |
| Memória de vídeo depois de 14 batidas e 4 portas abertas | 141 MB (amassados e portas assados e guardados) | **98 MB** (nada novo) |
| Pior quadro na "tempestade" (14 carros amassando até a fase 3 + 4 portas) | 114 ms (3 quadros > 50 ms) | **32 ms** (nenhum > 50 ms) |
| 24 carros parados na tela: ms/quadro · render CPU · draw calls | 11,6 · 2,2 · 147 | **7,0 · 1,3 · 125** |
| Variedade | 22 modelos × pinturas | **36 modelos** × pinturas × 2ª cor |

No celular a carga procedural custava ~5× mais, então a economia ali é maior.

## Adicionar ou mudar um carro

1. Em `tools/carros/gerador.js`, copie uma chamada `car({ ... })` parecida e mude `id`, `nome`, `categoria`, medidas e
   peças (`L`/`W` em px a 70 px = 1 m; `cf`/`rf`/`rr_x`/`cr` = para-brisa, teto e vidro traseiro ao longo do carro; `bed`
   = caçamba, `cargo` = furgão, `spoiler`, `racing`, `lightbar`, `texts`…). Use `'P'`/`'P2'` nas cores que devem
   seguir a pintura/pintura 2; `fixed: true` = pintura própria (táxi, viatura).
2. Com o servidor de desenvolvimento (`serve.ps1`), abra `http://localhost:8123/tools/carros/`. O catálogo mostra o
   desenho; **Gerar atlas** rasteriza e mostra o resultado com a conta do jogo (teste pintura, amassado e carcaça);
   **Salvar carros-atlas.js** grava o arquivo — escolha `assets/cars/carros-atlas.js`.
3. Em `src/art/CarSheet.js`, ponha o modelo em `MODELS` (nome, classe de trânsito, massa, potência, velocidade, peso
   dentro da classe, vida, tanque) e as cores de fábrica dele em `POOLS`. As medidas (comprimento, largura, faróis,
   porta, giroflex) vêm sozinhas do atlas.

A galeria (`sprites.html` → Carros) mostra todos os modelos, as fases de amassado e as pinturas.

## Carros em 3D (outubro/2026)

Os **36 carros** (os 34 do pacote "veiculos3d" + os dois táxis, feitos no mesmo gerador) agora são **malhas 3D** no jogo:
carroceria com volume, vidros, faróis, lanternas, frisos, placas e as **quatro rodas separadas**. Motos, bicicletas e barcos
seguem no atlas 2D. Ajustes › **Carros 3D** liga/desliga na hora (desligado = os carros desenhados de antes, mais leve); `?cars2d`
na URL força os desenhados; `Config.art.cars3d` é o padrão.

```
tools/carros3d/gerador/   o gerador procedural do pacote (cópia) + veiculos/taxis.js (táxi SP e Rio)
tools/carros3d/build.js   converte cada carro: simplifica, corta o que a câmera de cima nunca vê, quantiza e comprime
tools/carros3d/index.html gera, mostra (com o MESMO shader do jogo) e salva  →  assets/cars/carros3d.js
src/art/CarArt3D.js       carrega, monta as malhas, o shader e o ator (Car3DActor, mesma interface do CarActor)
```

- **Animações**: as rodas **rolam** pela distância percorrida (ângulo = distância ÷ raio, com teto por quadro para não "andar
  para trás" no estroboscópio) e as dianteiras **esterçam** com o volante. A carroceria gira em volta do eixo das rodas com
  molas pouco amortecidas: **mergulha** na freada, **senta** na arrancada, **inclina para fora** na curva (e atrasa um pouco no
  giro), passa do ponto e assenta; em velocidade, emendas e buracos do asfalto dão **trancos**. As rodas ficam no chão.
  Pneu furado baixa aquele canto. Tudo é calculado no shader de vértice a partir de poucos números por carro.
- **Visual**: pintura da tabela do jogo (`CarSheet.PAINTS`: pintura, pintura 2 nos modelos de teto/faixa de outra cor,
  desbotada, carcaça queimada), luz do sol do mundo e do céu, verniz, reflexo do céu em vidros e cromados. Amassados: fase 1
  riscos, fase 2 lataria amassada e vidros trincados, fase 3 frente esmagada, teto afundado e vidros estourados. As lâmpadas
  do próprio modelo acendem (`CarLights` → `setLamps`): faróis, lanternas/freio, setas, ré, giroflex e o luminoso do táxi.
- **Desempenho**: uma malha por modelo com instâncias (todos os carros do mesmo modelo = 1 chamada de desenho; só os perto da
  câmera viram instância), um material só. Arquivo de 1,8 MB (~160 mil triângulos no total, ~4,4 mil por carro; o pacote
  original tem ~33 mil por carro). Medido: 40 carros de 36 modelos diferentes na tela ≈ 0,7 ms de CPU e ~1 ms de GPU.
- **Profundidade achatada**: cada carro grava profundidade numa fatia fina logo acima do chão, então ele se esconde sob
  prédios, viadutos e copas, e os personagens 2,5D continuam passando por cima dele, como com o sprite. A geometria estampada
  (faróis, frisos, placas, letreiros) ganha uma pequena vantagem de profundidade e nunca afunda na lataria.
- **Continua do atlas 2D**: a física e a sombra (caixas), as medidas do catálogo, as miniaturas do HUD e a galeria. (A porta
  aberta, que era uma lâmina do atlas, agora é a porta do próprio modelo — veja abaixo.)

### Mudar um carro 3D

1. Edite a descrição em `tools/carros3d/gerador/veiculos/*.js` (veja o `LEIA-ME` do pacote: perfil, planta, cabine, detalhes).
2. Abra `http://localhost:8123/tools/carros3d/` (servidor `serve.ps1`), **Gerar** (detalhe 0,3, tolerância 4 mm, "só o que a
   câmera de cima vê") e confira na vista (pintura, amassado, luzes, câmera do jogo). **Salvar carros3d.js** grava o arquivo.
3. Modelo novo: também no `MODELS`/`POOLS` do `CarSheet` e no atlas 2D (`tools/carros`), que segue dando as medidas, a porta e a
   miniatura.

## Acabamento realista: PBR, verniz, cidade refletida e LOD (dezembro/2026)

`src/render/CarLook.js` (novo) guarda o que é COMPARTILHADO por todos os veículos 3D e a política de LOD. O shader de
`src/art/CarArt3D.js` virou um modelo físico de luz, no mesmo material único.

**Por que não `PBRMaterial`.** O carro já é UM `ShaderMaterial` para todos os modelos, com thin instances (um desenho por modelo).
O shader de vértice faz as rodas rolarem e esterçarem, a suspensão, os amassados por região, as portas e os destroços, além da
profundidade achatada do 2,5D. O `PBRMaterial` não faz nada disso sem reescrever tudo em plugins. Ele também não lê rugosidade,
metal e verniz por vértice (o gerador grava assim) e custa várias vezes mais por pixel. A troca seria 5 materiais por carro
(pintura, vidro, borracha, cromo, luzes): mais trocas de estado e o fim do "um material para todos". O mesmo resultado físico
foi para dentro do shader que já existia:

| peça | como ficou |
|------|------------|
| luz | GGX (Trowbridge-Reitz) + Smith-Schlick + Fresnel de Schlick para o sol; ambiente pelo *split-sum* em forma fechada (Karis, mobile) |
| verniz | 2ª camada lisa (F0 0,04, rugosidade ~0,14) por cima da base: reflexo nítido nas bordas, e tira luz da base onde reflete |
| pintura | sólida × metálica pela rugosidade/metal do gerador; o pigmento da metálica ainda espalha luz; flocos que acendem no sol (LOD 0) |
| vidro | Fresnel do vidro sobre a película escura: de frente o interior, rasante vira espelho do céu e da cidade; sem refração, sem passada a mais |
| faróis/lanternas | refletor cromado facetado ATRÁS da lente, refletindo na cor dela; aceso, as facetas variam o brilho |
| ambiente (IBL) | dois cubos assados uma vez: a cidade em volta (prédios, janelas acesas, chão) nítida 32² e pré-filtrada 16² (cone de ~26°); a cor vem do céu da hora |
| detalhe | uma textura 128² repetível: relevo da tinta, sujeira na parte de baixo, flocos, riscos; projetada no espaço do modelo (anda com o carro) |
| relevo | por gradiente de superfície (Mikkelsen): a orientação sai da geometria, não existe mapa "invertido"; `CarLook.checkBump()` confere |
| assentar no chão | sombra das caixas de roda e da parte de baixo no próprio shader; a sombra de contato ganhou as manchas dos 4 pneus (mesmo desenho) |

**LOD** (`CarLook.lodOf`, distância ao foco da câmera; o carro do jogador e o da garagem são sempre 0):

| LOD | distância | o que liga |
|-----|-----------|------------|
| 0 | < 32 m | tudo: cidade refletida, relevo, flocos, sujeira e riscos, refletor das lentes, sombra das caixas de roda |
| 1 | 32–80 m | céu analítico (sem os cubos), refletor das lentes, sombra das caixas de roda |
| 2 | > 80 m | céu analítico, sem detalhe; a suspensão anima a cada 3 quadros |

O nível vai na própria instância (linha da pintura + 1024 × LOD): nem material, nem malha, nem desenho a mais.

**Telemetria**: `CarLook.telemetry()` devolve carros por LOD, desenhos dos carros, materiais e texturas, desenhos e malhas do
quadro, e o tempo de quadro. O painel `?perf` e a aba INFO do modo dev mostram a linha `CarLook.hudLine()`.

**Medições** (Chromium com placa simulada, SwiftShader: vale a proporção, não os ms):

- Custo por pixel do shader dos carros, tela cheia 1280×720, versão anterior 37 ms: LOD 0 +50%, LOD 1 +14%, LOD 2 +12%.
  O primeiro desenho (cubo lido com viés de mip pela rugosidade, duas leituras de cubo e três de detalhe) dava +158%. Por isso os
  cubos são pré-filtrados no CPU e lidos sem viés, só no LOD 0, e o detalhe é uma leitura só, também só no LOD 0.
- Quadro inteiro, mesmo ponto, +60 carros na rua (~22 na tela, 16–17 desenhos de carro, LOD 4–5/11–13/4–5): 740 → 752 ms com a
  câmera do jogo e 757 → 768 ms de perto (+1,5%, dentro do ruído desta máquina); desenhos 390 → 389 e 416 → 421; CPU igual.
- Vídeo: as três texturas compartilhadas somam ~115 KB e são assadas em ~37 ms na abertura (uma vez). Nenhuma textura ou material de carro
  nasce durante o jogo (o teste `carros_visual` confere).

**Checklist antes/depois** (`node tests/run.cjs carros_visual` + `?perf` no navegador):

- [ ] desenhos de carro = número de modelos na tela (+1 da sombra de contato), igual ao de antes;
- [ ] materiais dos carros: 3 (`car3d`, `car3d` do ar, `carContact`), com qualquer número de carros;
- [ ] texturas compartilhadas: 3 (`carEnvCube`, `carEnvBlur`, `carDetail`), ~115 KB, nada novo durante o jogo;
- [ ] com o DevMode "+ carros" até a capacidade cair: os carros longe ficam no LOD 2 e o quadro não passa do teto
  (no PC, `?perf`: "carros N (LOD a/b/c)").

## Faróis nas lentes, vidros com gente dentro e interior escuro (dezembro/2026)

**Luz dos veículos (truques no lugar de luz de verdade).** Nenhuma luz da Babylon: `CarLights` escreve cada lâmpada em três lotes,
um desenho cada, para a rua inteira.

- *Clarão* (`render/LampFlares.js`): miolo, halo e raios que abrem quando a lâmpada aponta para a câmera. A conta é feita na placa;
  de longe a lâmpada nunca fica menor que um ponto, e o trânsito aparece até `CarLights.FAR` (260 m; antes, 62 m).
- *Luz na rua* (`render/NightLights.js`, `lightSrc`): manchas no campo de luz da noite. O farol tem o desenho do facho baixo e vai
  marcado no alfa: na parede a luz para na altura do facho. Freio, seta, ré, neon e o giroflex girando usam o mesmo campo, que
  ilumina chão, paredes, pessoas e agora a lataria (`car3d`: a luz e o reflexo dela no verniz).
- *Feixe no ar* (`render/HeadBeams.js`): quase nada na noite limpa, mais forte na chuva; some ao tocar o chão. No Baixo e no celular,
  só com chuva.
- O bico que mergulha na freada encurta o facho; freio e seta acendem e apagam em ~0,1 s; a ladeira inclina tudo junto.

Teste: `tests/127_luz_veiculos.test.cjs`.

**Faróis e lanternas no lugar certo, em 3D.** O brilho aceso vinha da folha 2D (`CarSheet.lamps`) ou de uma conta genérica igual
para todos os modelos (altura = 42% do carro, afastamento = 68% da meia largura): no 3D ele flutuava fora da lente, e o quad ficava
DEITADO no chão (o visual 2,5D). Agora:

- `CarArt3D.lampsOf(id)` lê, uma vez por modelo, os vértices das próprias lentes no binário: farol (tipo 6, na frente), lanterna
  (7, atrás), setas (8) e ré (9). Dá o miolo de cada lente (x, y), a ponta dela (z), a borda de fora (onde fica a seta) e a altura.
  Cada modelo tem a sua geometria: o fusca tem os faróis altos e pequenos, a SUV largos, a lanterna da perua fica baixa. O
  superesportivo não tem lente de farol (escamoteável): o brilho vai para a ponta da frente, na altura da lanterna.
- `Car3DActor.lampGeom` ganhou a lanterna separada do farol (`yR`, `xR`, `zR`, `hH`, `hT`, `xo`; `real` = veio da malha).
- `Car3DActor.bodyPoint(x, y, z, o)` faz a mesma conta da suspensão do shader (mergulho, rolagem, guinada, sobe e desce): o brilho
  acompanha a frente que mergulha na freada.
- `CarLights` põe cada clarão no miolo da lente (`lampGeom.zFm/zRm` = o meio dela no comprimento).
- No shader, o farol e a lanterna acesos ILUMINAM a lataria em volta da lente (luz branca no para-choque e no capô, vermelha na
  traseira), forte à noite e quase nada de dia. O miolo da lente (a lâmpada) brilha mais que a borda. O lado com a lâmpada quebrada
  não acende. Uniformes por modelo `lmH`/`lmT`, só no LOD 0/1.

**Vidros mais claros, com a silhueta de quem vai dentro.** A película escura virou penumbra: vê-se o interior. Contra ele, a
silhueta de quem está sentado: o motorista no banco da esquerda e o passageiro na direita (cabeça e ombros, borrados). Não há malha
nenhuma: o raio do olho entra pelo vidro, no espaço do modelo, e o shader vê se ele passa por elipsoides analíticos (`hitE`). O
lugar da cabeça sai da cabine de cada modelo (`CarArt3D.cabinOf`, pelos vértices dos vidros: peitoril, teto, para-brisa e vidro
traseiro), no uniforme `cabU`. Quem está dentro vai em dois bits da instância (`ic.w`: 524288 motorista, 1048576 passageiro). O
`CarLights` liga os bits pelo carro: o jogador ao volante ou o motorista da cidade, e o `TrafficCar.passenger`. Estacionado e
largado ficam vazios. O olho em espaço de modelo usa o varying que era das medidas (`vDm` virou o uniforme `dmU` no fragmento):
o número de varyings não mudou.
- (Bug encontrado no caminho: os bits da instância chegam ao fragmento com o erro da interpolação. Com valores na casa do milhão,
  esse erro trocava bits, e o vidro aparecia "quebrado" em pontinhos. O fragmento agora arredonda: `BT = floor(vLt.z + 0.5)`.)

**Porta aberta: interior escuro e borrado.** O modelo não tem acabamento por dentro: com a porta aberta apareciam bancos brancos,
o forro claro e buracos para o outro lado. Agora:

- o forro e os bancos (`forro`, `estofado*`) viraram o tipo 13, "interior": escuro, fosco, com manchas largas;
- cada carro com porta ganhou uma CABINE ESCURA (tipo 14): uma caixa por dentro dos vidros, do peitoril ao teto, montada da
  cabine do modelo (20 vértices). Ela só entra no quadro com alguma porta aberta (no vértice, pelos ângulos `pa`); fechada, nem é
  rasterizada. Pela abertura aparece o escuro, com o encosto, o apoio de cabeça e o volante só como formas desfocadas;
- o interior fica um pouco atrás na fatia de profundidade achatada: o vidro na frente dele não "briga" pelo pixel.

**Passageiro (jogo).** `Config.traffic.passenger` (0,3) dos carros que entram circulando levam alguém no banco da direita
(`TrafficCar.rollPassenger`, no nascimento e na realocação; o estacionado não tem). Na fuga ou no roubo saem os DOIS: o motorista
arrancado (ragdoll, como antes) e o passageiro, que desce andando pela porta da direita (pela esquerda se a direita der na
parede) e foge (`Casualty` com `walkOut`). `Game._passengerTick` cuida de todos os casos com uma regra só: sem motorista no comando
(arrancado, desceu para brigar, morreu ao volante) ou com o JOGADOR ao volante, o passageiro quer sair. Depois de um susto de
0,5 a 1,3 s, ele desce assim que o carro estiver parado. Se você arrancou antes disso, ele espera e sai na primeira parada.

**Medições** (Chromium com SwiftShader, vale a proporção): custo por pixel do shader dos carros, tela cheia, contra a versão
anterior, no LOD 0: pintura +1%, pintura com faróis acesos +6%, vidro com dois ocupantes +13% (só nos pixels de vidro). No LOD 1
tudo fica abaixo do LOD 0 de antes. CPU: `bodyPoint` (algumas contas de seno e cosseno) só para as lâmpadas acesas dos carros a até
62 m. Nenhuma textura, material ou desenho a mais. Teste: `node tests/run.cjs carros_luzes`.

## Peso na suspensão, empurrar o carro, vida contra tiros, estouro de pneu e gente nos bancos (dezembro/2026)

- **Peso de quem senta** (`CarArt3D` `weigh`/`setOccupants`, `Game._seatBounce`): no meio do clipe `sitin` a carroceria afunda
  ~2–3 cm daquele lado (motorista: esquerda) e volta balançando até assentar ~1 cm mais baixa por pessoa (`sagH`/`sagR`, alvos da
  mola de `animate`). Levantar (`sitout`) devolve o tranco ao contrário. Quem entra ou sai sem clipe (o passageiro que desce, o
  motorista arrancado) dá o tranco pela troca de ocupantes; o carro que chega perto já ocupado assenta sem tranco.
- **Freio de mão e empurrar** (`Vehicle.handBrake`, `parkBrake`, `toggleParkBrake`, `pushable`, `shove`, `_roll`): todo carro começa
  com o freio puxado. É **um controle só** (Espaço, RB, botão FREIO DE MÃO / SOLTAR FREIO no celular): **parado**, um toque puxa e outro
  solta; **andando**, segurar trava as rodas de trás e largar solta. Acelerar com ele
  puxado **não anda** (o acelerador não vale nada e o carro nem rola na ladeira; a tela lembra como soltar), e sair depois de
  dirigir puxa de novo — sair sem mexer deixa como estava (`_pbKeep`). Carro do trânsito andando vai com ele solto; estacionado, puxado. Com o freio solto e o
  carro vazio (mesmo quebrado, sem motor), andar contra a frente ou a traseira **empurra** (`Collisions._player`): o carro embala até
  `Config.vehicle.pushSpeed` (mais pesado, mais devagar), o jogador vai curvado no passo dele (`walk_heavy`) e, largado, o carro
  rola e para pelo atrito (`rollDrag`). De lado não empurra (as rodas não rolam). A velocidade do empurrão é integrada no próprio
  carro: lida do Havok a cada passo, o atrito do chassi (~6 m/s²) comeria o embalo.
- **Vida contra tiros** (`Vehicle.takeDamage(amount, source, kind)`, `Config.crash.bulletMul/shotFloor/shotIgnite`): a bala tira
  bem menos da lataria (0,22 do dano: pistola ≈ 5) e **sozinha não explode o carro** — leva a vida até 12% (todo furado, amassado,
  fumaçando) e dali cada tiro tem 3% de pegar no tanque e começar o fogo. Chute e taco também param no piso. Batida feia, fogo
  (molotov) e explosivo não têm piso: explodem como antes. A bala agora chega ao `CarCare` como tiro (o radiador furado volta a valer).
- **Estouro de pneu** (`Combat._tireShot`, `AudioFX.tireBurst`, `SparkFx.blow`, `CarArt3D.jolt`): bala que pega a menos de
  `tireReach` de uma roda acertou a roda — baixa (< 0,7 m), 85% de estourar; na altura do para-lama, 30%; na perseguição continua a
  chance pequena em qualquer lugar. O estouro: estampido grave + chiado do ar, o canto cai de uma vez com um tranco na mola para
  aquele lado, tiras de borracha e um anel de pó (parado) ou faíscas do aro (andando), e o carro passa a escorregar como antes.
- **Gente nos bancos** (shader, `vOc`): perto (LOD 0–1) a forma de quem vai sentado — cabeça com cabelo em cima e atrás, pescoço,
  tronco com a roupa, os braços (o motorista com as mãos no volante) — com pele, cabelo e roupa sorteados por carro e banco; na
  penumbra da cabine, cor apagada e borda macia. **Longe** (LOD 2): um vulto borrado por banco. **Foco de roubo**
  (`Game._carFocus`: o carro ao alcance do F a pé, ou o que está sendo aberto): nítido, com a cor e o volume de cada parte. Os bits
  de quem vai dentro (motorista, passageiro, foco, sorteio) vão num varying à parte (`ic.w ÷ 524288`): somados aos outros bits o
  número passava de 4 milhões e o erro da interpolação trocava bits (pontinhos pretos no vidro e na lanterna).

Teste: `tests/114_fisica_carro.test.cjs` (`fisica_carro`).

## Dinâmica: peso por arquétipo, embalo, no ar, capotado e o motorista na batida (dezembro/2026)

O Havok só desliza o chassi no plano e gira na guinada (inclinar, saltar e capotar é do desenho; dirigir: "Dirigibilidade", no fim). Por
cima dele, `src/vehicle/CarDynamics.js`:

- **Arquétipo** (`Config.vehicle.arch`, pela classe do catálogo — `CarSheet.MODELS` `cls`; a massa é a do modelo): `comY` (altura do
  centro de massa), `comZ` (centro de massa à frente), `usK` (subesterço em alta) e o **embalo** (`engine` + `roll` + `aero` × v²).
  - `usK` também deixa o volante mais lento e tira aderência da frente (van 0,42, esportivo 0,20).
  - Soltando o acelerador, o carro do jogador perde ~3,6 m/s² a 90 km/h e ~1,6 a 18 km/h (antes: 8 m/s² fixos) — o peso segue
    embalado. O freio continua igual.
  - Centro de massa alto: a carroceria mergulha e rola mais (`CarArt3D.animate` × `comY / comRef`) e o carro capota de lado com menos
    força (`Game._burnout` × `CarDynamics.rollK`: van × 0,7, esportivo × 1,19).
- **Pular do carro andando** (`Vehicle.setControlled(false)` → `_coast`): a velocidade e o giro ficam; o carro embala (`_coastTick`:
  rolamento + ar + 30% do freio-motor — `coastOff`; o giro some a `coastYaw`/s) e só parado o freio de mão segura. Vale
  também para o motorista arremessado pelo para-brisa e para a viatura roubada.
- **No ar** (`Config.vehicle.air`, com o relevo ligado): a altura do carro segue `Relief.at`; numa crista rápida o chão cai mais rápido
  que a gravidade e as rodas soltam (folga ≥ `minGap`, acima de `minSpeed`). `car.air.wheels` = rodas encostadas (4 ou 0). No ar:
  sem tração nem grip (o chassi segue o embalo da decolagem), acelerador = arfagem (W baixa o nariz), volante = rolagem e um pouco
  de guinada; o nariz pesado cai (`comZ`). Pouso: acima de `safeVy` m/s para baixo é uma batida de vy; torto além de `tipCos`, capota
  para o lado que pegou (`Vehicle.rollover`); de cabeça para baixo, fica capotado. Degrau (> 0,5 m num quadro) não lança.
- **Capotado** (`Config.crash.hazard`): `OPERATIONAL` → (de cabeça para baixo — `cima·vertical < upDot` — por `grace` s)
  `INVERTED_LEAKING` (a poça de combustível cresce no chão, pinga) → (depois de `leak` s) `ON_FIRE` (o fogo de sempre, explode em
  `fire` s) → `TOTAL_LOSS` (carcaça carbonizada; `destroyed` não deixa entrar). Desvirado vazando, para de vazar. `car.hz.s` = o estado.
- **Morreu ao volante** (bala, explosão, fogo na cabine — `Config.crash.cabinFire` —, batida): o corpo **fica no banco**
  (`Game._startDeath`); o carro embala com o pé fora do acelerador e a câmera fica nele. Explosão que mata quem está dentro: fica;
  quem sobrevive é jogado para fora como antes. Moto, barco e avião: como antes (cai fora).
- **Batida frontal forte** (`Config.crash.frontal`; `Game._frontalDv/_frontalCrash`): só a parte DE FRENTE da queda de velocidade (a
  partir de 60% de fração) e acima de 11 m/s — raspada, encostão e pancada de lado ficam no caminho antigo. O motorista vai contra o
  para-brisa: a câmera dá o tranco para a frente, o nariz mergulha, a partir de `glassDv` o vidro trinca, e o dano é
  `k × (dvF − 11 + 1)^1,45` (~3 a 40 km/h, ~33 a 54, ~120 a 80 — mata; com cinto, × 0,35). Morreu: fica no banco. Sobreviveu a mais
  de `windshieldDv` sem cinto: voa pelo para-brisa (`_windshieldEject`). O mesmo dano tira do motorista do trânsito/viatura
  (`driverHp`; zerado, morre ao volante — `TrafficCar.killDriver`).
- Limitação: quem vai dentro é a silhueta desenhada no vidro (shader), então o "tranco" do corpo é a câmera + o mergulho da carroceria
  + o vidro trincado — a silhueta em si não se move.

Teste: `tests/118_dinamica_carro.test.cjs`.

## Rig das portas: corte, batente, dobradiça e a folha com física (dezembro/2026)

Rig de **todos** os 39 modelos verificado: onde cada porta está, o que vai com ela, onde a dobradiça gira e o que ela atravessa
aberta. As ferramentas da verificação decodificam o `carros3d.js` e: contam os pedaços soltos de cada porta, a lataria lateral
que fica no vão, o quanto a porta vai além da dobradiça e quanto dela entra no volume do carro ao abrir (casco por fatia z/y);
desenham cada modelo de lado (porta tirada), de cima e em 3/4 com a porta aberta; e fotografam no jogo a galeria com as portas
esquerdas abertas.

O que estava errado (e o conserto, em `tools/carros3d/parts.js`):
- **Triângulo comprido indo com a porta.** A peça era escolhida pelo centro do triângulo: a soleira sob o para-lama, o friso do
  teto, a aba do arco de roda e adesivos longos tinham o centro na porta e iam junto, deixando um rasgo na lataria — em táxi,
  viatura, ambulância, picape média, kombi e caveirão a porta levava pedaço de até **1,3 m à frente da dobradiça**. Agora todos os
  vértices do triângulo precisam estar no contorno da porta (abaixo) e fora do arco da roda (`triIn`); o que passa fica na
  carroceria. Resultado: nenhum modelo com porta além da dobradiça.
- **Adesivo e faixa inteiros.** O que é estampado por cima (faixa, friso, letreiro da viatura) não era cortado nas frestas e ia
  todo com a porta ou todo com a carroceria. As frestas das portas agora cortam tudo (`splitPlane(..., all)`).
- **Ombro da porta ficando para trás.** O peitoril inclinado na cintura (normal ~45° para cima) era tomado por teto e ficava na
  carroceria, uma faixa boiando no vão. Abaixo da cintura, virado para cima só vai o ombro (12 cm); acima dela, a moldura da janela
  vai inteira — no teto em queda (tumblehome: táxi, sedã, hatch) ela olha ~45° para cima, e era ela que ficava na carroceria em
  dentes no pilar A.
- **Faixa do capô / borracha do meio na porta** (esportivo, muscle, SUV): perto do meio do carro (< 35% da meia largura) não é porta.
- **Vão sem fundo.** Aberta a porta, entre a pele e o interior não havia nada — via-se através (céu, chão). Cada porta ganhou o
  **batente** (`insides`): a volta do vão, da pele 17 cm para dentro, virada para o meio do vão (pintura embaixo, forro na janela).
- **Dobradiça**: medida em todos — no canto de fora da frente da porta, eixo pela fresta da frente (vertical na maioria, inclinado
  onde a fresta inclina), 66° de abertura; aberta, a porta não entra no volume do carro (o eixo inclinado pela borda da porta,
  testado, entrava mais). A porta lateral do furgão corre; a do caveirão gira.
- **Retrovisor partido e dobradiça 10 cm para fora.** O retrovisor (braço, carcaça e espelho — três caixinhas fechadas,
  `gerador/parts.js mirror`) era cortado nas frestas como a chapa: em 33 dos 39 modelos metade do espelho ia com a porta e metade
  ficava no pilar A. E a carcaça, pintada, contava na caixa da porta: o pivô ficava na ponta do retrovisor, ~10 cm para fora da chapa
  (sedã médio: 1,002 × 0,905), e a borda da frente da porta abria no arco errado — entrando no para-lama e no pilar A. Agora
  (`rigidParts`) os pedaços pequenos soltos da lataria (< 45 cm: retrovisor, maçaneta, enfeite; os que se tocam formam um grupo) são
  **peças rígidas**: nenhum corte passa por elas e o grupo inteiro vai para uma peça só — a porta, se ele cabe INTEIRO no vão (atrás da
  dobradiça, à frente da fresta de trás, do lado de fora); senão a peça da maioria, nunca uma porta (o retrovisor da kombi, do
  furgão, do besouro e do superesportivo fica no pilar A; o limpador, no capô ou na carroceria). E o pivô vai na chapa da borda da
  frente, abaixo da cintura, sem as peças rígidas: todas as portas com o pivô a menos de 2 cm da chapa.

**A roda no chão e fora da caixa de roda** (`src/art/CarArt3D.js`):
- **Pneu enterrado no asfalto e no meio-fio.** Com o relevo ligado, o carro ia na altura do TERRENO CRU (`Relief.at`): a migração
  para o chão desenhado (`Relief.floor` = terreno + `GroundLift`, dezembro) pegou a sombra, o capotamento e a moto, mas não o caminho
  principal do carro (`_writeSlope`) — o pneu entrava ~2 cm no asfalto e até 18 cm na calçada. Agora o chão é lido DEBAIXO DE CADA
  RODA (`Relief.floor`, suavizado por roda): a inclinação pela ponta/lado mais alto e a altura tal que nenhum pneu fica abaixo do
  chão — a roda no meio-fio ergue aquele canto.
- **Para-lama no pneu.** A folga da caixa de roda é de 4–6 cm na maioria dos modelos (`CarArt3D.wellOf`, medida dos vértices), mas a
  suspensão gira a carroceria em volta do meio do carro: o mergulho da freada (0,05 rad × ~1,35 m ≈ 7 cm no eixo da frente), a
  rolagem da curva (≈ 5 cm) e o rebaixamento da oficina (até 7,5 cm) desciam o para-lama para dentro do pneu. O **batente**
  (`Car3DActor._drop`, usado pelo shader e por `bodyPoint` — as lâmpadas acompanham) não deixa nenhuma caixa de roda descer além da
  folga dela: a carroceria para no batente e sobe o que passou.
- **Serrilhado no pilar A** — ver o contorno da porta, abaixo.
- Limite que fica: ao esterçar, a quina do pneu da frente gira para fora; nos modelos com a caixa de roda justa ela pode raspar a
  borda do para-lama no esterço máximo (não há medida da largura da caixa no arquivo).

**O contorno da porta** (`tools/carros3d/parts.js`, `segment` e `insides`). Auditoria do sedã médio, hatch moderno, SUV
compacto, picape média, táxi e esportivo (de lado com a porta tirada, em 3/4 aberta e no jogo a ~60°) — o que estava errado:
- **Corte por planos soltos, um perfil para todos.** A fresta, a soleira, o pilar B e os pilares A/C eram planos separados, cada um
  limitado a uma faixa, e o vão era classificado por outra conta (`doorSpan`, com folgas diferentes de cada lado do pilar B). Nada
  cortava o degrau da cintura nem a linha do teto, e os planos não fechavam a volta: nos cantos (cintura × pilar, teto × pilar) o
  triângulo atravessado ia inteiro para um lado — o dente de serra e o vidro entrando no vão (hatch, táxi). Agora cada porta tem UM
  contorno no perfil (z, y) tirado do próprio carro: a fresta da frente e a de trás até a cintura; acima dela a linha do pilar A
  (7 cm atrás da borda do para-brisa) na porta da frente, o meio do pilar B entre as duas e a linha do pilar C na de trás; em cima o
  teto − 5 cm; embaixo a soleira. As curvas são amostradas pelo desvio (4 mm, `bend`) — a queda do teto do hatch, o C inclinado do
  sedã e o vidro reto da picape saem cada um com o seu contorno, sem regra por modelo. CADA aresta do contorno corta a malha (todos
  os materiais, adesivo e faixa inclusive) e a peça é escolhida pelo mesmo polígono (`inPoly`, `triIn`): corte e classificação não
  discordam mais.
- **Borda e batente quebrados.** A borda da porta (a espessura, 5 cm) e o batente do vão (17 cm) eram montados encadeando as
  arestas de um triângulo só da peça — mas as malhas de material diferente não se soldam (junção em T entre vidro, moldura e lataria):
  a volta se partia em 8–17 pedaços, o maior não fechava, e o fecho falso (0,3–2 m) virava uma faixa escura atravessando o vão (a
  diagonal no vidro da porta de trás do SUV) enquanto o resto da volta ficava sem batente (via-se através na soleira e na janela).
  Agora a volta da porta é o próprio contorno, projetado na pele dela (`onSkin`: o triângulo de fora que cobre cada ponto dá o x e
  o normal; onde não há chapa — a soleira comprida que ficou na carroceria, o recorte do arco, a quina sob o pé do retrovisor — o
  ponto vai para a beirada mais perto, até 30 cm, e no arco um chanfro): fechada, lisa e igual dos dois lados, com o mesmo sentido
  das faces (`quad`/`tri` pela convenção da malha). Capô e tampas seguem pelas arestas, mas o fecho falso não vira borda.
- **Pintura/adesivo.** A malha não tem UV: a cor vem do material por vértice e a faixa/letreiro são estampas, cortadas pelo mesmo
  contorno — a faixa do táxi continua na fresta fechada e sai com a porta aberta. A borda da porta e o batente do vão são pintura
  (no capô e nas tampas o batente é forro na altura da janela e pintura embaixo).
- Medidas antes → depois (todos os 39): retrovisor inteiro 39/39 → 39/39, pivôs idênticos, nenhuma porta além da dobradiça,
  portas que entram > 10 cm no casco no fim do curso 4 → 4; 311.622 → 335.815 triângulos (+7,8%, as arestas do contorno).
- Limite que fica: a simplificação da malha (antes do corte) deixa lascas compridas no para-brisa e no teto de alguns modelos;
  coplanares, não aparecem, mas são elas que somam a maior parte dos triângulos novos ao serem cortadas.

**Portas abertas, segunda passada** (mesmos seis modelos, a ~60°, de 3/4 pela frente e por trás):
- **Dobradiça torta na porta de trás.** O pivô saía do fundo da caixa da porta, e a caixa da direita pegava a soleira de outro jeito:
  a porta de trás direita girava 5–8 cm mais alta que a esquerda (sedã 0,38/0,43, táxi 0,38/0,46). Agora o pé da dobradiça é a
  soleira do contorno (o mesmo dos dois lados) e o eixo sobe pela fresta da frente até a cintura. Sinal do giro (esquerda −, direita
  +), curso (1,15 rad) e tipo conferidos porta a porta: iguais na frente e atrás.
- **Lasca de vidro na porta.** O vigia do sedã/táxi e o para-brisa dobram a quina do pilar C/A e entravam no contorno: saíam com a
  porta, uma ponta de vidro virada para baixo/frente fora da moldura. A porta só leva vidro de LADO (|n.x| ≥ 0,7).
- **Pilar C picado.** Na porta de trás a linha do pilar C (`winEdge`) inclui a volta do vigia; o contorno subia por dentro do pilar e
  levava um pedaço dele, em degraus. Com quatro portas, a borda de trás acima da cintura fica presa à reta da beira de trás do vidro
  de lado (mínimos quadrados, 4 cm atrás): a porta termina reta e o vidro fixo fica no lugar. No esportivo (duas portas) o vidro fixo
  da quina entrava na conta, então a regra só vale com porta de trás.
- **Espessura.** A borda (5 cm) e o batente (17 cm) seguiam o normal da pele, que no tombamento acima da cintura aponta para cima:
  com a porta aberta viam-se cunhas escuras em degrau no pilar A e na calha do teto. Na porta os dois vão na horizontal, para dentro,
  e são pintura. A forração de dentro (o leque) cobria a janela inteira e a porta aberta parecia uma chapa preta: agora vai só até a
  cintura (`clipBelow`), com o friso de cima fechando a espessura, e a janela fica aberta (vidro e moldura). Fechada nada muda por fora.
- Medidas (39 modelos): retrovisor inteiro 39/39, pivô na chapa ± 5 mm, penetração > 10 cm em 0,2/0,5/0,9/1,15 rad igual
  (8/5/5/4); nos seis modelos, zero a partir de 0,9 rad em todas as portas. 335.815 → 334.361 triângulos.
- **Vão como cavidade, não recorte.** Aberta a porta, o vão era uma chapa escura chapada: a lateral do "tubo" da cabine
  (`insides`, forro, a 8 cm da lataria) corria o carro inteiro bem atrás do painel da porta e ficava no vão. Agora o tubo só tem
  lateral FORA dos vãos (entre as portas e atrás da última); no vão a parede é o painel da própria porta. Pela abertura aparecem o
  assoalho, os bancos e a soleira com espessura.
- **Painel da porta.** Era forro, que o jogo pinta como interior (tipo 13: quase preto, sem luz) — a porta aberta parecia um buraco.
  Agora é `plastico_cinza`, iluminado como a lataria; capô e tampas seguem com o forro. No shader (`CarArt3D`, ramo do interior) o
  forro e os bancos ficaram um tico mais claros e com a luz pela face (assoalho, laterais e bancos se separam); a cabine escura
  (tipo 14) segue como o fundo.
- Fechado nada muda: a pele de fora, os normais, os materiais, as peças e os pivôs dos 39 modelos são idênticos byte a byte aos da
  passada anterior. Penetração > 10 cm (39 modelos) 8/5/5/4 → 5/2/2/2 (a lateral do tubo contava como casco); 334.277 triângulos.

**A folha com física** (`CarDoors._swing`, `Config.theft.door`), no lugar da rampa linear:
- **Abrindo**: a trava solta (80 ms) e a folha pula um tico para fora (4%); a mão puxa como mola (10 rad/s, amortecimento 0,45) —
  embala, perde força no fim, passa e bate no **limitador**, que devolve 30% da velocidade; ela volta um pouco e assenta aberta.
- **Fechando**: o empurrão acelera a folha (12/s²) até o **batente**: a pancada sai mais forte quanto mais rápida a batida
  (`AudioFX.door(x, z, false, k)`), a carroceria leva o tranco para o lado da porta (`Car3DActor.slam`) e só então `whenShut` avisa
  (o jogador termina de entrar). Fechar uma porta mal aberta encosta devagar e quase não faz barulho.

Teste: `tests/115_portas_carro.test.cjs` (`portas_carro`) — o rig de todos os modelos (nada à frente da dobradiça nem no meio do
carro, pele de dentro e batente em toda porta, retrovisor inteiro, dobradiça na chapa ± 3 cm), os pneus em cima do chão com um lado
no meio-fio, o batente com mergulho, rolagem e rebaixamento no máximo e, no jogo, a trava, o limitador, a aceleração até a batida e o tranco (a física da
porta é passada a 60 quadros por segundo dentro da página — o navegador sem placa roda a poucos quadros e o relógio não serve).

## Portas, capô, porta-malas e dano à la GTA (novembro/2026)

Cada carro 3D agora tem as **peças do próprio modelo**: as portas (2 ou 4, onde o modelo tem as emendas), o capô, o porta-malas (a
tampa do sedã, a tampa traseira do hatch/SUV, a tampa da caçamba da picape, as duas portas de trás do furgão), os dois para-choques
e as portas laterais de correr das vans. Elas saem da própria lataria do gerador — não são caixas por cima — e giram na dobradiça do
lugar certo. Base: GTA San Andreas (portas) e Vice City (amassado exagerado, peças caindo).

```
tools/carros3d/parts.js   recorta a malha nas emendas (portas, capô, tampa, para-choques), acha o pivô e o eixo de cada peça,
                          dá a cada peça o lado de DENTRO (forro, a borda na cor do carro) e ao carro um interior simples
                          (assoalho, painel, bancos, o cofre do motor com o motor, o fundo do porta-malas, o baú do furgão)
src/art/CarArt3D.js       o shader gira / corre / pende cada peça, esconde as que caíram, amassa por região e desenha os destroços
src/vehicle/CarParts.js   o estado por carro: a batida por região, as peças soltas balançando, caindo, os destroços, o conserto
```

- **Portas (San Andreas)**: ao entrar, a porta do motorista ABRE, a pessoa senta e ela FECHA; ao sair, abre e fecha; no roubo, a
  porta do lado do ladrão abre para arrancar o motorista. Os NPCs também usam: a briga de trânsito (`RoadRage`), os policiais
  descendo da viatura (`PoliceManager`) e quem é arrancado do carro. Pulando do carro andando, a porta do motorista fica aberta,
  balançando. No **CarCare** (E no capô ou no porta-malas), a peça de verdade abre e fica aberta enquanto o jogador está a pé perto
  do carro.
- **Amassado por região (Vice City)**: a batida é dividida em frente, trás, esquerda e direita pelo ponto de impacto (a diferença
  entre a velocidade do carro e a que ele queria ter). A frente batida ENCURTA — só o balanço, do eixo para fora: a roda fica no
  lugar e o para-choque não passa dela —, a chapa de cima empena, a lateral afunda (mais no meio, nas portas), tudo com rugas e o
  brilho quebrado. Os amassados antigos por fase (riscos, vidros trincados, teto afundado) continuam por cima.
- **Peças**: cada peça tem vida. Batida na região dela tira vida; abaixo de ~55% ela SOLTA — a porta balança com o movimento do carro
  (a freada abre, a arrancada fecha, a curva abre a de fora, o vento fecha), o capô levanta em velocidade, o para-choque pende de um
  lado e, raspando no chão, acaba caindo. Sem vida, a peça CAI: vira um destroço que voa com a velocidade do carro, gira, quica no
  chão (com o relevo), deita de chapa e some depois de 10 s (só visual, até 24 ao mesmo tempo). Faróis e lanternas QUEBRAM (apagam
  no modelo e no brilho do `CarLights`). O blindado só amassa (não perde peça).
- **Explosão**: tudo amassa, faróis e lanternas quebram, o capô voa alto e as outras peças voam ou ficam penduradas — sempre voa
  alguma coisa.
- **Conserto**: carro com a vida cheia e sem amassado (oficina, garagem, respawn) volta com todas as peças.

**Como vai para a placa**: um material só para todos os modelos; as dobradiças de cada modelo (pivô, eixo, ângulo máximo, tipo) são
uniformes da malha, postos a cada desenho (`onBind`). Cada carro manda mais 12 números por instância (os ângulos das 10 peças, o
amassado das 4 regiões); quais peças caíram e quais lâmpadas quebraram vão nos números que já existiam. O destroço é uma instância
de uma malha SÓ daquela peça (montada na primeira vez que ela cai, com o mesmo material e as mesmas dobradiças), girando em volta
do meio dela.

**Medição** (SwiftShader, gráfico padrão, a mesma câmera de cima sobre ~11 carros parados; ruído de ±20 ms num quadro de ~300 ms):

| | antes | agora |
|---|---|---|
| arquivo `carros3d.js` | 2,67 MB (1,94 MB gzip) | 3,56 MB (2,58 MB gzip) |
| triângulos dos 39 modelos | 252 mil | 306 mil (+21%: a pele de dentro das peças, o interior, o motor) |
| 11 carros intactos na tela | 317–328 ms | 307–316 ms (empate no ruído) |
| os mesmos carros explodidos + 24 destroços | — | 313–324 ms (+5 mil triângulos; 1 chamada de desenho por peça caída) |
| CPU do `CarParts.update` (10 carros batidos + 24 destroços) | — | 0,05 ms por quadro |

Carro sem nada mexido não entra na lista do `CarParts` (custo zero de CPU); o shader só faz a conta do amassado quando a região tem
amassado. A primeira versão do destroço desenhava o modelo INTEIRO e cortava o resto no shader (24 destroços = +80 mil triângulos
processados); com a malha da peça, são ~5 mil.

## Motos, helicópteros e barcos em 3D (outubro/2026)

O mesmo gerador e o mesmo shader dos carros agora fazem os **outros veículos**, num arquivo à parte (`assets/cars/veiculos3d.js`,
`VEH3D`; o `carros3d.js` não muda). `node tools/carros3d/gerar.mjs veiculos` gera o arquivo sem o navegador (`carros` gera o dos
carros; sem argumento, os dois).

- **Motos** (`gerador/veiculos/motos.js`): de rua (estilo CG 160, a do dia a dia e a do motoboy — o entregador anda na versão com
  **baú**), **scooter** (estilo PCX), **trilha** (estilo XR/Bros, pneus com cravos), **esportiva** (estilo CBR, carenagem e bolha)
  e **custom de viagem** (estilo Harley: V2 cromado, alforjes, para-brisa, encosto). Duas rodas que rolam (a da frente esterça) e
  a moto INTEIRA deita para dentro da curva; caída, fica de lado. As manoplas ficam no mesmo lugar em todas, a partir do banco,
  para as mãos do piloto 2,5D (clipes `ride_*`) caírem no guidão; o sprite do piloto sobe à altura do banco do modelo. No
  trânsito: `Bikes.pickMoto` sorteia o modelo; `Bikes.MODELS` tem o desempenho de cada um. Sem o arquivo 3D, todas usam a moto do
  atlas.
- **Bicicleta** (também em `motos.js`): urbana aro 26, quadro de tubos, selim, guidão, pedivela, para-lamas e bagageiro, montada
  em volta dos pontos onde o piloto pedalando (`ride_bike`) põe as mãos e os pés; deita um pouco na curva.
- **Ré de moto e bicicleta**: não tem marcha a ré — o piloto fica de pé, montado, e anda para trás com os pés no chão
  (`RiderActor.walkBack`, o clipe de andar tocado ao contrário), no passo (`Config.vehicle.bikeReverse`).
- **Helicópteros** (`gerador/veiculos/helis.js`): o civil (estilo Bell 206) e o da polícia (Águia, com giroflex e holofote). Os
  rotores são partes à parte que giram no shader; o helicóptero inclina para a frente voando e deita nas curvas (`HeliVisual`).
  Desenhado no grupo 2 (por cima da cidade) com profundidade de verdade; o disco borrado do rotor e a sombra continuam sendo quads.
- **Barcos** (`gerador/veiculos/barcos.js`, que já existiam no gerador): jet ski, lancha e barco de pesca. Origem na linha
  d'água: o que fica abaixo dela não é desenhado; sobem e descem com as ondas de verdade (`Waves`), empinam acelerando e
  inclinam na curva. O piloto senta no banco do modelo (`seat`).

## Dirigibilidade: pneus, peso e marchas (dezembro/2026)

Só o carro que o jogador dirige; IA, motos, bicicletas e barcos seguem no modelo simples. `Vehicle.drive` calcula o que o motor e o freio
**pedem**; `CarDynamics.handle` entrega o que os pneus **seguram** (`Config.vehicle.tire`).

- **Pneus**: dois eixos, cada um com o seu ângulo de deriva. A força de lado cresce até `peak` (8°) e depois cai aos poucos até `kinetic`.
  Frear, acelerar e virar gastam a mesma aderência (`arch.mu`, em m/s²): quem freia no meio da curva vira menos.
- **Peso**: freando, a carga vai para a frente; acelerando, para trás (altura do centro de massa ÷ entre-eixos), e com ela a aderência.
- **Tração** (`arch.drv`): dianteira abre a curva acelerando; traseira escapa se provocada. O teclado só tem tudo ou nada, então o
  motorista dosa o pé na curva sozinho (`foot`), contra-esterça (`caster`) e segura a rodada (`catch`).
- **Marchas** (`src/vehicle/Gearbox.js`): curva de torque × relação, com corte na troca, kickdown e marcha presa na derrapagem. A escala é
  acertada por modelo para o 0–100 da ficha (`t100`). O som (`EngineAudio._sim`) usa a mesma marcha e o mesmo giro; o painel mostra a marcha.
- **Freio de mão** (`Vehicle.handBrake`), um controle só: parado, um toque puxa e outro solta; andando, segurar trava as rodas de trás.
  Com tração traseira ou 4×4, puxar e seguir acelerando com o volante para dentro mantém o drift, de até uns 30° (`driftAt`).

Teste: `tests/135_dirigibilidade.test.cjs` (`dirigibilidade`).
