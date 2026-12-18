# Visão de 1,6 km em 3 anéis (dezembro/2026)

Meta: **no mínimo 1.600 m de visão** em todos os níveis gráficos, a **30 FPS** em notebook de vídeo integrado e celular intermediário,
sem subir RAM/VRAM e sem mexer em mecânica.

## Diagnóstico (antes)

- **O horizonte dependia do nível**: Low ia até 320 m, Medium até 600 m, High até 1.000 m; só o HD chegava a 1.600 m. O regulador
  (`lod/Horizon.js`) **encolhia o horizonte** quando os quadros atrasavam, e o recorte da câmera (`maxZ`) e a névoa iam junto.
- **Forçar 1.600 m** (`?horizonte=1600`) com o código antigo esticava as faixas do detalhe em 1,5× e custava **+14% a +40%** de quadro
  no Low (Lagoa: de 194 mil para 445 mil triângulos, de 102 para 173 desenhos).
- **O autódromo estava na faixa "far"** (marco: desenhado até o horizonte). São ~140 mil triângulos em 33 pedaços de 64 m, e cada
  pedaço montava **o próprio material** (`speedway_ground` ×14, `speedway_solid` ×14).
- **Trânsito**: todo carro dentro da bolha acordada tinha corpo rígido vivo no Havok; não havia teto de corpos ativos nem raio de
  simulação separado do raio visual.
- O resto já estava no lugar: o mapa de longe (`lod/FarProxy.js`: o mapa inteiro em ~77 mil triângulos, 1 material, sem picking,
  matriz congelada, `doNotSyncBoundingInfo`), o terreno e os colisores em pedaços com `dispose()` de verdade (`map/TerrainBuilder.js`,
  `core/ColliderStreamer.js`), os materiais estáticos congelados e a sombra do sol num quadro de ~120 m em volta da câmera.

## Os 3 anéis

| nível | perto (detalhe cheio + física) | meio (paredes/telhados mesclados, sem física) | longe (FarProxy) | carros com física |
|---|---|---|---|---|
| Mínimo | 0–100 m | –250 m | –1.600 m | 8 |
| Low | 0–150 m | –300 m | –1.600 m | 12 |
| Medium | 0–200 m | –550 m | –1.600 m | 18 |
| High | 0–250 m | –700 m | –1.600 m | 28 |
| HD | 0–300 m | –900 m | –2.000 m | 40 |
| celular modesto (Medium / Low) | 0–130 / 0–110 m | –350 / –250 m | –1.600 m | 10 / 8 |

- **Perto**: o miúdo (faixa `fine`) e a vegetação (faixa `mid`); os colisores do Havok nunca passam deste anel
  (`colliderRadius ≤ perto`); a sombra dinâmica já cobre só ~120 m.
- **Meio**: paredes, telhados, ruas e o chão do terreno (faixa `big`), já mesclados por pedaço e material (`MeshBatch`), com o LOD de 5
  níveis das árvores (gêmea de longe → manto → impostor em thin instances).
- **Longe**: o `FarProxy` até o horizonte; os marcos (Cristo, Pão de Açúcar, o morro) também.
- O recorte da câmera fica em **1.800 m** (`CompassCamera.CLIP_MARGIN = 0.125`), e a névoa linear termina em 1.600 m: o anel distante
  some na névoa antes do plano de corte.

## O que mudou no código

| arquivo | mudança |
|---|---|
| `src/core/Graphics.js` | `MIN_VIEW = 1600`; cada preset troca `horizon` por `rings: [perto, meio, longe]` e ganha `vehicles` (o teto de carros com física); `apply` grava `Config.perf.rings`, `vehicleBudget`, `vehicleSimR` e limita `colliderRadius` ao anel perto |
| `src/lod/Horizon.js` | com anéis, o horizonte fica preso no anel longe (≥ 1.600 m) e o **regulador mexe na escala das faixas** (`bandK`, 0,6× a 1,25×) em vez do horizonte; `setFixed`, `capMax`, `giveBack` e o valor guardado seguem a mesma regra |
| `src/core/camera.js` | `maxZ = horizonte + 12,5%` (1.600 → 1.800 m) |
| `src/lod/DetailCuller.js` | o autódromo sai da faixa "far": pista e arquibancadas no anel meio, torcida/placas/logo no perto |
| `src/vehicle/VehicleBudget.js` (novo) | o orçamento de veículos: os N mais perto dentro do raio de simulação mantêm corpo vivo; os demais, **só quando fora da tela**, dormem no Havok (corpo inativo) e acordam ao voltar ao orçamento ou à tela |
| `src/vehicle/TrafficManager.js` | chama o orçamento uma vez por quadro; o carro dormindo pelo orçamento não é reciclado por isso (só pela distância) |
| `src/render/MaterialStore.js` (novo) | o cache único de materiais por cena (`get`), o congelamento em lote com `scene.blockMaterialDirtyMechanism` (`freezeStatic`), `release` e `stats` |
| `src/vehicle/Vehicle.js`, `src/racing/Speedway.js` | materiais compartilhados pelo `MaterialStore` (o autódromo: de 33 para 6 materiais) |
| `src/game.js` | os materiais estáticos congelam pelo `MaterialStore`; as malhas estáticas (matriz congelada, sem esqueleto) ficam sem picking e sem sincronizar a caixa (`_freezeStaticMeshes`) |
| `src/ui/GraphicsMenu.js` | Distância de visão: Automático, 1,6 km, 2 km e 2,5 km (nunca abaixo do mínimo) |

## Medido (Chromium por software, `tests/bench.cjs`; números só para comparar)

`?horizonte=1600` no código antigo → os anéis (ms mediano do quadro; − = melhor):

| cena | Low | Medium |
|---|---|---|
| Favela | 209,6 → 177,4 (−15%) | 689,2 → 653,1 (−5%) |
| Centro | 236,9 → 274,2 (+16%) | 1056,1 → 972,7 (−8%) |
| Lagoa | 232,3 → 187,9 (−19%; 445 → 278 mil tri, 173 → 129 desenhos) | 1040,1 → 843,1 (−19%) |
| Mata atlântica | 331,4 → 362,2 (+9%) | 1267,0 → 1046,2 (−17%) |
| Centro à noite com chuva | 341,9 → 329,9 (−4%) | 1742,2 → 1328,4 (−24%) |

O rasterizador por software oscila de ±10% a ±15% entre rodadas: Centro e Mata no Low estão dentro do ruído (os triângulos caíram ou
ficaram iguais). Para medir de novo:

```
BENCH_PRESETS=low,medium node tests/bench.cjs --out novo.json --compare base.json
```

## Como validar no Babylon.js Inspector

Abra o jogo com `?perf` (o painel do render no canto) e, no console, `game.scene.debugLayer.show({ embedMode: true })`.

1. **Statistics › Count**: *Active meshes* (a pé, na rua: ~130–180 no Low, ~250–300 no Medium), *Draw calls* (idem) e *Active indices*
   (÷ 3 = triângulos: abaixo de ~600 mil no Low). Gire a câmera para o mar e para a cidade: os números não devem saltar com o horizonte.
2. **Statistics › Frame steps duration**: *Frame total*, *Active meshes evaluation*, *Render targets* (a sombra) e *Render* — a meta é
   o total abaixo de 33 ms. *GPU frame time* aparece quando a placa expõe o `EXT_disjoint_timer_query`.
3. **Statistics › Textures / Geometries / Materials**: a contagem não deve subir andando pela cidade (o terreno e os colisores entram e
   saem com `dispose()`). No console, `MaterialStore.stats(game.scene)` lista materiais, congelados e nomes repetidos.
4. **Scene explorer**: as malhas `farProxy_*` com *isPickable* desligado e a matriz congelada; `Horizon.R` mostra as faixas de agora e
   `Horizon.bandK` a escala que o regulador está usando.
5. **Câmera ativa**: *maxZ* = 1.800 (2.250 no HD); **Scene › Fog**: linear, *end* = 1.600.
6. **Veículos**: `VehicleBudget.stats` → `{ live, over, max }`; `game.vehicleManager.vehicles.filter(c => c._budgetSleep).length`
   = os que dormem pelo orçamento (sempre fora da tela).
7. Memória: Chrome › Gerenciador de tarefas (memória da GPU) e `performance.memory`; o painel do `?perf` estima texturas e geometria.

## Picos ao girar a câmera: o NPC GLB em fatias

Medido com um perfil por quadro (Baixo, Chromium por software): ao girar a câmera, quase todo pico vinha dos NPCs GLB
montados **na hora em que entravam na tela**. Uma montagem custava ~10–25 ms de uma vez: pintar a textura da roupa
(512 × 512 pixels no processador), o esqueleto, os clones da malha e o LOD. Na 1ª vez de cada modelo havia ainda o mapa
de regiões da textura (60–120 ms) e as malhas reduzidas do LOD (até 50 ms). E quando um corpo 3D passava de um NPC
para outro de modelo diferente, o rig era jogado fora e refeito.

O que mudou (`src/art/NpcGLB.js`, `Char3D.js`, `HeroGLB.reducedSteps`):

- **Montagem em passos.** A montagem é um gerador (`_buildSteps`): a pintura sai em fatias de 32k pixels
  (`PAINT_SLICE`), depois o rig, a roupa, as malhas reduzidas (`HeroGLB.reducedSteps`, um passo por tentativa do
  tamanho da célula) e o LOD. O mapa de regiões (`_regionSteps`, `_splitCloth`) e a repintura que vem depois dele
  (`_baseSteps`) também são passos.
- **Orçamento por quadro.** `NpcGLB.pump()` roda no fim de `Char3D.tick`: até `BUILD_MS` (3 ms; 2 ms no aparelho fraco)
  por quadro, ou 12% de um quadro lento (até 12 ms, para a fila não crescer sem fim); as regiões de um modelo primeiro,
  depois o NPC na tela. Só montagens fora da tela: um passo a cada 2 quadros.
- **Pré-busca.** O NPC dentro do raio 3D pede o modelo mesmo fora da câmera: quando a câmera vira, ele já está pronto.
- **Roupa nova sem travar.** O mesmo rig com outra roupa: a pintura entra na fila e o NPC espera escondido (`_dressing`).
- **Pool de rigs.** O rig que perde o NPC vai para `_rigs` (até 4 por modelo); o próximo NPC daquele modelo o reaproveita.

Resultado: o maior passo caiu de 50–68 ms para ~11 ms (o resto é o envio da textura para a placa, que na GPU de verdade é
bem mais barato que no Chromium por software); o descarte e a remontagem de rigs sumiram.

## Os outros picos (perfil por sistema em 8 cenas)

Um perfilador temporário mediu cada sistema do quadro (`game._update*`, observadores do render, timers, passos de
montagem, shaders novos) em 8 cenas: parado, girando a câmera, correndo, dirigindo, à noite, atirando, entrando e
saindo de interior. O que passava de ~6 ms num quadro foi para fatias, pools ou pré-carga:

| Fonte | Antes (máx) | O que mudou |
|---|---|---|
| Mapa de regiões do NPC (`_regionSteps`) | 14–27 ms | rasterização em JS, 128 triângulos por passo (o `getImageData` do canvas fazia tudo de uma vez) |
| Malhas reduzidas do LOD (`HeroGLB.reduced`) | até 50 ms | `NpcGLB._reduceLater`: em passos na fila de fundo; o nível espera pronto (`lodLater`) |
| Shaders de esmaecer (NPC com alfa) | compilação no 1º fade | `NpcGLB._warmFade`: a variante com alfa compila na montagem |
| Luzes da cidade, feixes dos faróis, armas 3D | compilação na 1ª noite/1º tiro | `game._prewarmLate`: compila na carga tudo que nasce desligado ou invisível |
| Árvores 3D de um pedaço do terreno | 10 ms | `Trees3D.buildSteps`: uma malha por passo |
| Relevo do chão de um pedaço | 7 ms | `MeshBatch.reliefSteps`: 1.500 vértices por passo |
| Colisores do Havok (`ColliderStreamer`) | 9–28 ms | 10 corpos novos / 20 descartes por quadro (eram 40 / 80 a cada 0,25 s) |
| Minimapa (camada do mapa) | 12–17 ms | `MapRenderer.drawViewSteps`: uma camada por quadro numa tela de trás, trocada no fim |
| Mototáxi, pipas, pontos de mototáxi | 12–21 ms | pools: o ator/a pipa/a placa são reaproveitados, só ligam e desligam |
| Barcos acordando | 17 ms | um barco acorda por quadro (`Boat.wakes`) |
| Morador de rua sentando (plaquinha e entulho) | 10–15 ms | uma textura por frase, compartilhada; o canto dele vai para um pool e só muda de lugar |
| Caixas de luz (`Power`) | 28 ms no 1º uso | montadas na carga |
| Celular dos NPCs | compilação no 1º celular | as variantes (opaca e esmaecendo) compilam na carga |
| Entrar em interior | 350–520 ms | a montagem acontece com a tela preta; a tela só clareia com os shaders da sala prontos (`_roomCompiled`) |

Limites conhecidos: a montagem da sala (`Interior3D.build`) continua num quadro só, mas **com a tela preta** (o jogador vê
um fade um pouco mais longo, não um tranco). O envio de textura de um NPC novo (~6–11 ms no Chromium por software) é um passo
só; na placa de vídeo de verdade custa bem menos.

## Tráfego no barramento, draw calls e AA (leitura de Gregory e Zerbst & Düvel)

Referências: Jason Gregory, *Game Engine Architecture* (camadas do motor: recursos, renderizador, cena/culling, efeitos) e
Zerbst & Düvel, *3D Game Engine Programming* (buffers estáticos preenchidos uma vez; agrupar por textura/shader; poucas chamadas
grandes; descobrir se o gargalo é CPU ou GPU antes de otimizar; LOD discreto com impostores ao longe).

Auditoria por quadro (High, 1280×720, 4 lugares) contando o que não depende da placa: draws, trocas de programa, binds de
textura, bytes enviados à GPU (atribuídos pela pilha de chamadas) e o filtro de alpha-to-coverage.

| Fonte de upload por quadro | Antes | Depois | O que mudou |
|---|---|---|---|
| `ImpostorBank._upload` | 258–302 KB por flush | 100–200 KB (só lagoa/mata) | só os tipos que mudaram sobem, e só a parte usada do buffer |
| `GlowBatch.flush` (de dia, sem fogos) | ~120 KB | ~0–3 KB | envio por páginas sujas de 64 quads em vez do intervalo inteiro |
| `GlowBatch` com fogos no ar | — | 90–160 KB | legítimo: os fogos (`Fireworks.update`) movem milhares de quads por quadro |
| internos do Babylon | 90–270 KB | igual | UBOs por malha/material (35–65 KB) + geometria nova do streaming (criada uma vez) |

Draw calls ficam em ~270–330 por quadro. O maior grupo são as árvores (`treesd`): uma malha por modelo × célula × nível de
detalhe. Células de 256 u (`?celula=256`) cortam só 2–8% dos draws, porque quem multiplica é o número de modelos, não as células;
ficou em 128 u. O brilho (bloom) já escreve em 1/4 da tela: o "1280x720" do `luzBrilhoEx` é a entrada (a cena), lida também
pela gradação.

**Alpha-to-coverage** (`Smooth.coverage`): os materiais de alpha test (impostores das árvores, faixas da rua, recortes do
`WorldBuilder`) ligam `SAMPLE_ALPHA_TO_COVERAGE` no bind e desligam no unbind, só quando o alvo é multiamostrado. Com MSAA, o alfa
da borda vira cobertura parcial: o recorte fica macio e cintila menos ao longe, sem misturar nem ordenar, sem custo de GPU.
Sem MSAA (preset Baixo, FXAA) nada muda.

Limite da medição: o Chromium dos testes desenha por software (SwiftShader). Por isso os números acima são contagens, não ms
de GPU; numa placa de verdade a ordem de grandeza dos ganhos é a mesma, o tempo não.

### Árvores: menos malhas por célula, impostores num desenho só e os fantasmas

Medido por nível do LOD (draws de árvore por quadro, High): na mata, ~75 do modelo cheio, ~51 da gêmea de longe, ~9 do manto
instanciado e 17 dos impostores; no centro, 17 dos impostores mesmo sem mata à vista.

- **Pedaço do terreno = uma célula** (`Trees3D.buildSteps(..., { cell: Infinity })` no `TerrainBuilder`): a grade de células de
  128 u não era alinhada com os pedaços de 128 u do terreno, e cada espécie de um pedaço virava até 4 malhas (785 malhas de árvore
  onde bastavam 325). Mesmas plantas, mesmo LOD por planta; metade das malhas.
- **Atlas de impostores** (`lod/ImpostorBank.js`): a foto de cada espécie vai para uma casa de um atlas de 8×8 (com margem
  transparente, sem vazar nos mipmaps de longe), e todas as plantas no LOD4 de todas as espécies saem numa malha só: a caixa da
  espécie vai na matriz de cada instância e a casa no atributo `impSlot`. 17 desenhos → 1, em qualquer lugar do mapa. Cada espécie
  tem uma faixa fixa (com folga) no buffer: o flush envia só as faixas que mudaram (o upload ficou como antes, 100–240 KB por flush
  perto da mata).
- **Impostores fantasmas** (bug antigo, `Trees3D._lodPrune`): quando a lista do LOD era limpa das malhas descartadas (pedaços
  refeitos ou descarregados pelo streaming), as entradas saíam da lista mas ficavam no banco de impostores — árvores-fantasma
  desenhadas para sempre, duplicadas por cima das do pedaço novo. Na Lagoa eram de 376 a ~2.500 a mais, conforme a ordem do
  streaming (era daí o "pontilhado" que às vezes aparecia na encosta). Agora saem junto.

| Lugar (High) | Draws antes | Draws depois |
|---|---|---|
| Favela | 329 | 297 |
| Centro | 300 | 281 |
| Lagoa | 296 | 278 |
| Mata | 270 | 225 |

A troca do pedaço inteiro: o descarte por frustum fica mais grosso (uma malha por espécie no pedaço, não 2 a 4 pedaços dela), e
mais plantas fora da tela vão para a placa — na mata, ~2.570 instâncias do modelo cheio em vez de ~2.090 (+~100 mil triângulos de
árvore). No bench (High, por software, que sente vértice mais que uma placa de verdade) o tempo ainda caiu: Lagoa −12%, Favela −6%,
Centro −5%, Mata −2%, com 5–15% menos desenhos.

O que ficou de fora: juntar os modelos cheios e de longe de espécies diferentes numa malha só. A geometria muda por espécie, e
instâncias só repetem a mesma: seria preciso assar as plantas (memória: ~9 MB por célula só da gêmea de longe) ou ler os vértices
de uma textura com preenchimento até o maior modelo (o custo de vértice dos arbustos subiria até 8×).

### O manto de copas num banco também (`lod/ThinTypeBank.js`, `lod/MantoBank.js`)

O banco dos impostores virou uma base genérica, `ThinTypeBank`: uma malha thin-instanced para vários tipos, cada tipo com sua
caixa (escala e deslocamento, multiplicados na matriz da instância), sua faixa fixa com folga no buffer e um valor por instância
num atributo (`impSlot` no impostor). Os donos ficam num `Map` (some o `_impSlot` pendurado na entrada). Em cima dela:

- `ImpostorBank` — o mesmo de antes (atlas 8×8, A2C), só sem o código de buffer.
- `MantoBank` — o manto por planta (LOD3 quando a célula é separada planta a planta). Antes era uma malha instanciada por espécie
  por célula (`_farMesh(-2)`, 4 a 17 desenhos conforme o lugar); agora é uma bolha unitária só (a mesma semente do manto), com a
  caixa da espécie (centro e raios da copa) na matriz e a cor da espécie no atributo `color` (a cor da instância do Babylon,
  multiplicada pela do vértice, que é branca: o sombreado fica no alfa, como no manto de antes). 1 desenho no mundo todo. O manto ASSADO da célula (célula inteira no
  LOD3) continua como era.

| Lugar (High) | Draws antes | Draws depois |
|---|---|---|
| Favela | 297 | 291 |
| Centro | 281 | 272 |
| Lagoa | 278 | 256 |
| Mata | 225 | 214 |

O upload do banco do manto é ~1 KB por flush (as faixas só mudam quando a separação é refeita).

### Os prédios de longe com fachada, e o fim do chiado no meio (`lod/FarProxy.js`, `render/Walls3D.js`)

**Longe (FarProxy).** A caixa de cada prédio era uma cor chapada por face. Agora o plugin `FarFacade`, no material único do
mapa de longe, pinta nela a grade de janelas DO PRÓPRIO prédio: a baia e o vão da janela do estilo dele (`Walls3D.STYLES`), a
cor do vidro, a linha da laje, o térreo mais escuro e a sombra de contato no pé. A origem e o sentido da grade vêm de
`Walls3D.faces`, a mesma das paredes de perto: quando o prédio passa de uma faixa para a outra, a janela fica no mesmo lugar.
O telhado ganhou um tom por prédio (a laje velha, a nova).

- **Custo.** Nenhuma textura e nenhum vértice a mais. Vai um `vec4` por vértice (`ffA`): `u` (baias), `v` (andares), a janela
  e o vidro empacotados em inteiros de 20 bits (5 bits por campo, folga para a interpolação). Somam ~16 B por vértice (o chão
  leva zeros). No fragmento são umas 30 operações, só nas paredes.
- **O "leve blur".** Não há passe de pós-processamento. A janela é a integral exata do trem de pulsos ("1 dentro do vão")
  sobre a pegada do pixel em baias e andares, alargada por `FarProxy.BLUR` = 1,5. É um filtro de caixa analítico
  (antisserrilhado sem MSAA):
  - de perto, a janela é nítida;
  - mais longe, ela amacia;
  - quando a pegada cobre a baia, ela vira a média (parede e vidro na proporção da área).
  - Não há moiré nem cintilação ao girar. O tom sorteado de cada janela também some na média.
- **À noite.** O plugin das janelas acesas (`CityLights`) usa a mesma janela já filtrada (`ffWin`, `ffCell`) no lugar da grade
  genérica de 3,4 × 3,1 m.
- `?fachadaLonge=0` desliga a fachada nova (para comparar).

**Meio (Walls3D).** Entre 300 e 700 m os prédios de verdade chiavam: pontos pretos e brancos. Cada janela sorteia o que tem
(folha fechada, cortina, ar-condicionado, o ladrilho do atlas) e, com a baia em 2 a 4 pixels, esse sorteio vira ruído; a
textura com mip não filtra o sorteio. Agora o desenho da baia se funde na média quando ela fica pequena na tela:
`smoothstep(0.15, 0.55, fw / BAY)`. A média é o material da parede (que já se desfaz sozinho em `w3det`) e o vidro pela
janela FILTRADA: o mesmo filtro de caixa analítico da fachada de longe, sobre a UV da grade (`w3Box`). As fileiras de janelas
seguem ali, suaves, e a passagem para o mapa de longe não muda de cara. O reflexo do vidro vai para a média dele. De perto nada
muda. (Só em WebGL2: no WebGL1 o desenho já não tinha `fwidth`.)
