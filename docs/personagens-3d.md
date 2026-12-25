# Personagens em 3D

Implementação: `src/art/Char3D.js` (o ator 3D e o shader `char3d`), `tools/asset_baker/wardrobe/worker-main.js` (mensagens `char3d` e
`char3dClip` do Worker do gerador, empacotado em `assets/baked/wardrobe.worker.js` por `node tools/asset_baker/bake.cjs --data`).
Configuração: `Config.art.char3d`. `?boneco=2d` na URL volta ao desenho 2,5D.

## Como funciona

O gerador dos personagens é o mesmo que desenha os atlas 2,5D. Em vez de fotografar cada pose em 16 direções, ele manda ao jogo:

| O quê | Quando | Conteúdo |
| --- | --- | --- |
| Pontos do personagem | uma vez por visual (roupa, bolsa, aparência) | posição e normal no osso 1 e no osso 2, peso do osso 2 (skin linear da malha 3D), material e tom |
| Clipe | na 1ª vez que ele toca | matrizes dos 16 ossos em cada quadro, escala da pose e os objetos na mão (arma, garrafa…) com os pontos deles |

A GPU monta o boneco a cada quadro: skin de 2 ossos, luz do sol em faixas (os 5 tons do desenho) e a cor pela rampa de cada material da
ficha. Cada ponto vira um disquinho do tamanho certo na tela (`splat` × espaçamento). Quadros vizinhos do clipe são misturados (`blend`).

**Modelos** (`Char3DModel`): um por ficha — o do jogador (as cores da roupa dele, rampas próprias; refeito quando o visual muda) e um por
TIPO de NPC (todas as variantes de um tipo têm a mesma forma: a cor vem da paleta do `NpcArt`, pela linha `npcRow` do ator). Pontos,
clipes e objetos na mão são compartilhados; cada ator clona a malha (mesma geometria) com o seu material (ossos, linha da paleta).
Dois Workers: um do jogador (o visual dele nunca espera os NPCs) e um dos NPCs.

**Quem fica 3D** (`Char3D.tick`, a cada 0,25 s): o jogador e os NPCs MAIS PERTO dele, até `Config.art.char3d.npc.max` num raio de
`radius` m (folga de 15% para quem já está 3D: ninguém pisca na borda). O limite vem do nível gráfico (`Graphics.PRESETS.npc3d`):

| Nível | NPCs 3D |
| --- | --- |
| Low (e placa de vídeo por software) | 0 — só o jogador |
| Medium | 6 |
| High | 14 |
| HD | 20 |

Os outros NPCs seguem 2,5D (de longe a diferença não aparece). (Esses limites valem para os pontos, `?poly=0`; com o low poly — o
padrão — todos os NPCs à vista ficam 3D: ver "Low poly" abaixo.) O jogador **pilotando** (moto, bicicleta, jet ski) também: o piloto é outro
ator, e usa o modelo do visual dele — mesmo no Low.

O `SpriteActor` continua sendo a lógica do personagem — clipe, fase, rumo, posição, pulo, visibilidade. O ator 3D só o lê a cada quadro
e esconde o desenho 2,5D (`layerMask` 0) enquanto o 3D está à mostra. Clipe que o gerador não tem (folha antiga) ou que ainda está
chegando do Worker: o 2,5D aparece no lugar.

**Raio-X** (`render/XRaySilhouette.js`): com o 3D à mostra, a silhueta dourada é feita do próprio boneco. O corpo marca 2 no stencil onde
aparece; a cópia de silhueta só pinta onde algo mais perto escondeu o corpo (profundidade GREATER, stencil ≠ 2) — sem isso, os pontos
de trás do próprio corpo virariam silhueta.

## Fases

1. **Jogador** (feito): `Config.art.char3d.player`.
2. **NPCs, polícia e gangues** (feito): pedestres, polícia, BOPE, exército, traficantes, pilotos de moto/bicicleta, frequentadores de
   academia e lojas — todo personagem 2,5D do gerador. Teste: `tests/54_personagens3d.test.cjs`.

3. **Detalhes** (feito):
   - **Expressões do rosto**: a pose escolhe (`pose.expr`: raiva, fúria, medo, dor, olhos fechados). O Worker manda, por ponto da cabeça,
     o material/tom de cada expressão (atributos `fa`/`fb`) e, por quadro do clipe, qual vale (`ex`); o shader troca na hora.
   - **Clarão do tiro**: os efeitos da pose (`fx` por quadro, no espaço do corpo). O clarão vira dois planos cruzados ao longo do disparo,
     com brilho aditivo, na boca do cano.
   - **Sangue do dano**: um modelo por nível de dano (`dmg`, como os atlas de dano). O jogador pelo `PlayerLook.dmg()`, os NPCs pelo
     `sheet.dmgLvl`. O modelo novo entra quando fica pronto, sem piscar.
   - **Sombra projetada**: os mesmos pontos, achatados no chão na direção do sol da cena (a hora do dia move a sombra), em preto
     translúcido. Um stencil (4) deixa cada pixel escurecer uma vez só. Ela some na sombra de prédio, à noite e em interiores; a mancha
     macia fica por baixo quando a sombra é fraca. `Config.art.char3d.shadow = false` volta só à mancha.

## Limitações

A sombra projetada assume o chão plano na altura dos pés: em encosta, parte dela entra no terreno. Cápsulas, rastros de golpe e respingos
d'água (os outros efeitos da pose) ainda não aparecem no 3D.

## Troca 3D ↔ 2,5D sem "pulo" (novembro/2026)

Os NPCs mais perto da câmera são bonecos 3D; os outros, desenhos 2,5D dos atlas. Na troca, o personagem não pode parecer que mudou:

- **Sem contorno no 2,5D.** O gerador (`tools/asset_baker/generator/NpcGenCore.js`) agora usa por padrão o estilo `igual3d`: o mesmo
  do cartum (luz em 3 faixas, rosto marcado), mas sem o contorno escuro externo (`TOON.outline = 0`) e sem os traços entre partes
  (`G.LINES = false`). Os traços viram sombra de contato e a silhueta sai antisserrilhada, como no boneco 3D. Num atlas de
  `civil_mano`, o contorno era o equivalente a 33% dos pixels do corpo; agora é zero. `NPC_ESTILO=cartum` volta ao de antes.
- **A mesma altura.** O desenho é feito visto de cima a 56°, e o quadro em pé é esticado para a altura na tela bater com a do 3D
  (`SpriteActor.STAND_SCALE`): `s = (1 + k·tan c) / (cos 56° + k·sen 56°)`, com `c` = inclinação da câmera e `k` =
  `Config.art.standDepth` (0,17), a espessura que o desenho de cima mostra (alto da cabeça e ombros). Na câmera de cima (`c` = 56°)
  dá o mesmo `1/cos 56°` de antes. Antes, com `1/cos c`, a 42° (perseguição a pé) o 2,5D ficava com uns 80% da altura do 3D. Medido
  lado a lado (o mesmo NPC só em 3D e só em 2,5D, na mesma pose): 66 px e 66 px, com os pés na mesma linha.
- **O que continua diferente.** O desenho 2,5D é sempre visto a 56°. Na câmera de perseguição, mais baixa, o 3D mostra menos do alto
  da cabeça. E o 2,5D tem 16 direções, enquanto o 3D vira o ângulo exato.

## Low poly (o padrão desde novembro/2026) — visual "PS2 realista"

O boneco em **triângulos** no lugar da nuvem de pontos. `Config.art.char3d.poly` (ligado); `?poly=0` na URL volta aos pontos,
`?poly=1` força. Mesmo esqueleto, mesmos clipes, mesma paleta (as variantes de cor continuam): só muda como o corpo é desenhado
(shader `char3dPoly`). Teste: `tests/76_low_poly.test.cjs`.

### Malha e níveis de detalhe

- **Corpo, roupa, tênis, olhos e cabelo**: a malha realista (MakeHuman, CC0) simplificada no build pelo **meshoptimizer**
  (`tools/asset_baker/lowpoly/bakelow.cjs` → `generator/malha3d_low.js`, só índices e a oclusão, ~270 KB). Os pesos dos ossos entram
  como atributos (a barra da bermuda e da manga não escorrega). Antes de simplificar, o buffer é **compactado** nos vértices usados: as
  cópias soldadas que sobravam travavam o meshoptimizer (a pele parava em ~1.100 triângulos qualquer que fosse o alvo).
- **Níveis de detalhe**, como nos motores atuais: o jogador no mais detalhado e os NPCs em 4 níveis escolhidos pelo **tamanho na
  tela** (a altura do boneco sobre a altura da tela, pela distância à câmera — `Char3D.LOD_SCREEN`), não pela distância ao jogador:

  Na malha realista (`?modelo=realista`; o padrão agora é o **modelo base**, abaixo, com os mesmos níveis e contagens parecidas):

  | Nível | Quem | Triângulos (mediana / máx, com acessórios) |
  | --- | --- | --- |
  | `hero` | o jogador | 4.300 / 5.200 |
  | `npc` (L0) | NPC com mais de 10% da altura da tela | 2.500 / 3.100 |
  | `mid` (L1) | de 5,5% a 10% | 1.400 / 1.800 |
  | `far` (L2) | de 2,8% a 5,5% | 800 / 1.000 |
  | `tiny` (L3) | abaixo de 2,8% | 350 / 480 |

  Folga de 15% na borda (ninguém troca de nível para lá e para cá). `Char3D.lodBias` baixa o detalhe mais cedo: 1,7 no Low,
  1,25 no Medium, 1 no High, 0,85 no HD; o `AutoQuality` multiplica (×1,5, ×2) em vez de cortar bonecos. Cada nível de cada tipo é um
  modelo, montado quando alguém precisa dele (o L3 primeiro: é rápido e serve de ponte) e descartado depois de 90 s sem uso.
- **Fora da câmera**, o boneco não é desenhado nem tem a pose calculada (uma esfera de 1,4 m contra o frustum: a malha está no espaço
  dos ossos e não tem caixa útil). **De longe**, a pose é calculada a cada 2 (L2) ou 3 (L3) quadros, cada boneco numa fase.
- **Atributos compactos** na placa: 56 bytes por canto em vez de 116 (ossos, peso e oclusão em bytes, material e tom em bytes, normais
  em bytes normalizados, UV em 16 bits, a posição na cabeça/peito em inteiros de 16 bits ×64; a posição no osso 1 é a `position` — antes
  ia duas vezes).

- **Acessórios** (boné, capacete, colete, bolsa, alça, os cabelos geométricos): a superfície da forma do gerador por *surface nets*,
  simplificada no Worker (`G.polyPart`); o tamanho acompanha o nível (×1,6 no jogador, ×0,4 de longe).
- **SEM 2,5D**: todo personagem é 3D a qualquer distância. As **páginas** dos desenhos 2,5D (1.336 WebP, ~424 MB) **saíram do
  projeto** (`NpcArt.PAGES = false`; `bake.cjs` só as grava com `--paginas`). O quad do `SpriteActor` fica fora do desenho
  (`_hide2d`) e o visual do jogador não é desenhado no Worker do guarda-roupa (`PlayerLook`): o boneco 3D sai direto da ficha, e a
  tela de carregamento espera por ele (`Char3D.playerReady`). Os **manifestos** dos atlas (clipes, quadros, ritmo; 6 MB) e a paleta
  continuam — o `SpriteActor` toca os clipes por eles e o 3D pinta pela paleta.
- **Sem desenho de reserva, o 3D nunca desliga.** Erro repetido no quadro ou o modo seguro (degrau `char3d`) põem os personagens no
  **modo simples** (`Char3D.degrade`): todos os NPCs no L3, sem o rosto e a estampa por pixel, sem a textura de detalhe, sem derivadas
  no shader (`#define SAFE`) e sem transição entre clipes.
  Medido (SwiftShader, High, centro): 127–162 NPCs 3D, só os ~12 dentro da câmera desenhados, 0 páginas na placa, 290
  chamadas de desenho (413 antes do corte fora da câmera), tempo de placa de 0,62 s por quadro (0,75 s antes; 5,8 s com pontos).

### Visual

- **Estilo `real`** (`Config.art.char3d.style`; `?estilo3d=igual3d` volta ao do desenho 2,5D): proporções de gente (cabeça 0,64 em vez
  de 0,72 do corpo adulto) e o rosto sem o tamanho de desenho. Os Workers do 3D só montam bonecos 3D: o estilo deles não mexe nos atlas.
- **Luz suave**: a normal de cada vértice (dos dois ossos do skin, como a posição) no lugar da face chapada; céu por cima e o sol que
  "dobra" um pouco (os 5 tons da paleta misturados de forma contínua). No estilo `igual3d`, a face chapada em faixas de antes.
- **Textura de detalhe** (as do pacote da malha): dobras da camiseta, desgaste e costuras do jeans, mechas do cabelo com alfa (o cartão
  recorta). A cor continua da paleta da variante; a textura multiplica pela luz dela (a média da peça = 1). Os índices simplificados usam
  um vértice por posição, e numa costura do mapa UV o mesmo lugar tem 2 UVs: cada face escolhe a combinação de UVs mais junta.
- **Oclusão de ambiente assada por vértice** (bakelow.cjs: raios no hemisfério contra o corpo simplificado, por gênero — a malha é a
  mesma para todas as fichas): axilas, dobras, pescoço, entre as pernas. A pele só conta ela mesma (debaixo da roupa ela ficava
  "fechada" e furava a peça em triângulos escuros); olhos sem; no rosto, atenuada.
- **Rosto e estampa do peito por PIXEL** no shader, com a mesma receita do 2,5D — o rosto (`makeTexHead`: olhos, sobrancelhas, boca,
  barba, óculos, máscara e as expressões do clipe; o globo do olho é pele e recebe o olho do desenho) e a camisa (`makeTexChest`:
  listras, floral, camisa de time, logo, botões, zíper, corrente). Pintados por face, numa malha de poucas faces, eles sumiriam.
- **O resto da estampa e o dano**: a textura procedural das outras partes e o dano (terra, cortes, sangue) por face.
- **Ainda em pontos**: os objetos na mão (armas, garrafa, guarda-chuva) — poucos pontos, e o detalhe das armas é o desenho da folha.
- **Atenção nos shaders**: o Babylon quebra a linha no `;` — um `;` num comentário depois do código vira código e o shader não compila
  (o teste confere).

### Movimento

- **Clipes a ~30 quadros por segundo** (até 48): o 3D pede ao gerador mais quadros com a mesma duração (o atlas 2,5D, que paga por
  quadro desenhado, segue com 8 a 12); os ciclos são recalculados e as sequências reamostradas, com objetos e efeitos no lugar.
- **Rotação por quatérnio** entre quadros (a mistura de matrizes encolhia o membro no meio do caminho).
- **Transição de 0,2 s** entre clipes (`Config.art.char3d.fade`): a pose de agora é o ponto de partida e a nova entra suave.

**Calçado** (vale para os dois modos e o 2,5D): a parte do calçado que segue a canela (cano, tornozelo) media a altura da sola no espaço
da canela e virava "sola" — o chinelo ganhava meia preta até o meio da canela. Agora a altura é medida no espaço do pé. Os atlas 2,5D
pegam a correção quando forem renderizados de novo.

## Modelo base (o 'motor' dos personagens, dezembro/2026) — visual de GTA San Andreas

O corpo do jogador e dos NPCs vem de um **modelo base arredondado de poucos lados**, no visual dos personagens de GTA San Andreas,
gerado por código (`tools/asset_baker/personagem_base/build_character.py`), no lugar da malha do MakeHuman. Cada peça (cabeça,
tronco, braços, pernas, mãos, pés, roupa) é um tubo de seção **superelíptica** (o "quadrado arredondado" dos modelos de PS2) varrido
ao longo de uma curva, com **normais suaves** (a luz desliza, sem facetas), **pesos de 2 ossos** nas juntas (cotovelo, joelho, ombro e
quadril dobram sem quebrar) e a **oclusão de ambiente assada por vértice** (axilas, entre as pernas, debaixo do queixo e do cinto).
Só a **malha** muda: o boneco continua no esqueleto do gerador (16 ossos), com os ~100 clipes dele, as roupas e as cores da variante,
as paletas, os acessórios, as expressões e os níveis de detalhe. `Config.art.char3d.modelo` = `'base'` (padrão); `?modelo=realista`
na URL volta à malha antiga. Testes: `tests/86_modelo_base.test.cjs` (e o `76_low_poly`, que segue conferindo a malha realista).

**O jogador tem ~50% mais polígonos que o NPC mais detalhado** (o detalhe vai para o rosto, as mãos e as curvas):

| Nível | Quem | Corpo + cabelo (camiseta e calça) | No jogo, com roupa e acessórios |
| --- | --- | --- | --- |
| `hero` | o jogador | 4.106 (+51%) | ~4.100–5.000 |
| `npc` (L0) | NPC grande na tela | 2.716 | ~2.500–3.300 |
| `mid` (L1) | | 1.635 | |
| `far` (L2) | | 832 | |
| `tiny` (L3) | | 442 | ~450–520 |

Homem e mulher têm o mesmo número de faces (a mulher é o mesmo modelo deformado). A mochila: 840 (hero), 608 (npc) … 48 (tiny).

- **Só no jogador**: olhos modelados (branco e íris), sobrancelhas e lábios, e mais anéis e lados em todas as peças. Os NPCs grandes
  (npc, mid) têm os globos dos olhos, em que o shader pinta o olho do desenho.
- **O rosto modelado não é pintado por cima**: a ficha do rosto ganha um 11º número (`face2.z` no shader = 1 no jogador); com ele, o
  shader não desenha olhos, sobrancelhas e boca por pixel (barba, óculos, máscara e a estampa do peito continuam). Nos NPCs o rosto
  continua pintado por pixel, como antes — a expressão do clipe aparece igual.
- **Mulher** (`body='f'`): ombros e cintura mais estreitos, quadril mais largo, braços e pernas mais finos, e o busto como um
  deslocamento do próprio tronco (sem peça à parte, sem costura). As peças que vestem o tronco (colete e lapelas do paletó) são
  **encostadas por fora** dele (`cover` no script): com resoluções diferentes, as faces retas de cada uma cortavam a curva em lugares
  diferentes e o tronco furava o colete.
- **As roupas da ficha** escolhem peças do modelo (cada peça marcada com `only`; `outfitOf` em `NpcGenMesh.js`): **calça** (`p`) ou
  **bermuda** (`s`: barra dobrada e a perna de fora, com meia perto do tênis); **bota/cano alto** (`b`: o cano na canela) ou **tênis,
  sapato e chinelo** (`n`); **camiseta** (`t`) ou **paletó aberto** (`j`: colete e camisa por dentro na cor de destaque, lapelas); **manga
  longa** (`L`), **curta** (`S`, com o braço de fora `a`) ou **regata** (`a` e o ombro de pele `r`: na manga curta o ombro do braço
  ficaria por baixo do pano e, com o tronco no espaço do peito e o braço no do braço, furava a camisa no alto do ombro). Os grupos e a
  roupa padrão vão no próprio `modelo_base.js` (`outfit`). As outras regras de roupa (luva, relógio, estampas) continuam como antes.
- **As bordas das roupas são peças do modelo**, não trocas de cor por face (que, com faces grandes, viravam serrilhados): a **sola** é
  a faixa de baixo do tubo do pé (tipo `sole`; as colunas giradas para a borda cair reta a ~1/4 da lateral, como num tênis), a **meia**
  é um anel à parte da canela de fora (tipo `sock`, pele no chinelo) e a perna de fora é o tipo `leg`. O **cano da bota** é encostado
  por fora da calça (`cover(..., uniform=True)`); a **barra da camiseta** fica por baixo do cinto e o **cinto** é encostado por fora do
  tronco. Por isso, no modelo base, `matFor` não pinta sola, cano de bota nem manga longa por altura/osso (essas regras são da malha
  antiga); na regata, a borda do ombro do tronco continua pano.
- **Pesos**: a **manga longa** acaba no antebraço (`sleeve_weights`: com o peso da mão, a dobra do pulso puxava a borda da manga numa
  ponta sobre a mão); no **ombro**, a borda de fora do tronco segue o braço como a manga (`torso_weights`, avaliado por ponto —
  `per_vertex` — e não pelo centro do anel), para o canto do ombro não aparecer como degrau quando o braço desce.
- **Proporções**: o encaixe põe as juntas do modelo nas do esqueleto adulto do gerador. Tronco e bacia seguem a largura das formas
  do gerador, mas a **profundidade** é a do modelo (pela caixa das formas, a bacia virava uma fralda e o peito um barril); os acessórios
  geométricos que vestem esses ossos (colete, mochila, alças) são levados para a mesma profundidade (`accY` em `fitFor`). **Braços e
  pernas** usam a escala do comprimento também na seção, então mantêm a grossura do modelo — antes o encaixe pela caixa das formas
  deixava braço e canela ~45% mais grossos; a **mão** tem escala única pela grossura do antebraço e o **pé** pela altura da sola da
  forma (a mão deixou de ser um cubo, o pé de afundar no chão). As caixas das formas são as **justas** (`tightBox`: onde a forma é
  sólida), não o `bounds()` folgado (que punha a sola do pé ~8 abaixo da do tênis e a mão com o dobro da largura).
- **Luz**: o shader `char3dPoly` no estilo `real` (o padrão) usa a normal do vértice (luz suave de PS2) e a oclusão assada. Os tons
  por face que as formas do gerador desenham (dobras, bainha, sulcos dos dedos) não entram no modelo base — nas faces grandes e lisas
  eles viravam triângulos escuros; só as trocas de material (cadarço, botões, relógio) e as marcas de dano continuam.
- **Tipos de corpo** do gerador (magro, pesado, musculoso): o encaixe escala peito, bacia e membros (`BASE_BODY` em `NpcGenMesh.js`).
- **Cabelo**: o curto espetado do modelo vale para os cabelos curtos (`short`, `side`, `quiff`); os outros cabelos e os chapéus
  seguem geométricos. **Mochila**: a do modelo (com saco de dormir, bolso e alças) no lugar da geométrica quando a ficha tem
  `bag: 'backpack'`.
- **Cores**: cada peça vira um tipo de material do gerador — pele, perna (pele com meia), camisa, jeans, calçado, cabelo, ou um
  material fixo (`m:eyew`, `m:eye`, `m:mouth`, `m:brow`, `m:accent`, `m:bag`, `m:strap`, `m:metal`) — com um tom (a barra mais escura,
  a camisa do paletó mais clara). Assim todas as variantes de cor continuam valendo.

**Como é montado**: `python3 build_character.py --tudo` (~25 s, quase tudo a oclusão: 24 raios por vértice contra as peças que
estariam juntas no corpo — o corpo não conta o cabelo nem a mochila, a canela da bermuda não conta a calça) grava
`assets/personagens/character_base.glb` (o NPC) e `character_hero.glb` (o jogador), em glTF com 18 ossos e os clipes Idle/Walk/Run do
próprio script, e `tools/asset_baker/generator/modelo_base.js` (as peças de cada nível, indexadas, em posições de 16 bits, normais de 8
bits, 2 ossos por vértice e a oclusão em 1 byte, nas coordenadas do gerador, com as juntas para o encaixe — ~650 KB). Sem `--tudo`, o
script grava só o `character_base.glb` (o modelo original, no nível hero, de paletó, bermuda e bota). Depois, `node
tools/asset_baker/bake.cjs --data` refaz o Worker do gerador (`assets/baked/wardrobe.worker.js`), que leva o `modelo_base.js`. O
encaixe (`fitFor(key, 'base')`) usa as juntas do modelo (ombro, cotovelo, punho, quadril, joelho, tornozelo, olhos) e só as peças da
roupa padrão (camiseta, calça, tênis).

**Por que não carregar o GLB direto** (o `CharacterFactory.ts`, guardado em `tools/asset_baker/personagem_base/` como referência):
ele monta o personagem com o carregador glTF do Babylon, o esqueleto do arquivo e só 3 animações, com física própria em cápsula. O jogo
já tem o esqueleto, os ~100 clipes (armas, briga, carro, gestos, expressões), as cores por ficha, os níveis de detalhe e a animação em
textura com instâncias; carregar o GLB por personagem perderia tudo isso e custaria uma malha com esqueleto por NPC. Os GLBs ficam como
o modelo de referência (para ver num visualizador glTF) e o gerador usa a mesma geometria.


## Corpo sem peças encaixadas (dezembro/2026)

- **Solda** (`apply_weld`, `Part.weld`): depois das proporções, a raiz de um membro vai para a superfície da peça onde ele nasce. O
  alvo é calculado na forma original e passa pela mesma forma/escala por osso da peça-mãe, então as superfícies coincidem no modelo final.
  `Part.weld_parent` faz a normal da raiz seguir a da peça-mãe (`part_normals`), sem a quina de luz na emenda.
- **Quadril**: o alto de cada perna (calça e bermuda) vira a metade da seção da bacia (um "D", reto no meio do corpo) e sobe até
  debaixo do cinto — bacia e pernas formam uma calça só, sem o degrau no quadril. (No nível `tiny`, sem cinto, fica o tubo simples.)
- **Ombro**: a raiz da manga (e do braço, na regata) assenta no tronco e a sombra é contínua; o tubo não aparece cravado.
- **Punho**: braço de pele e mão são um tubo só (marca `a`); na manga comprida a mão vai sozinha (marca `L`), com o pulso no punho.

## Cabeça e pescoço numa peça só (dezembro/2026)

- `build_character.py`: a cabeça e o pescoço são **um único loft** (`HEAD_KEYS` = `_JAW_*` + `_SKULL_*`), com anéis horizontais
  (`loft(..., level=True)`): do pescoço (dentro da gola) sobe a garganta, a parte de baixo da mandíbula vira para a frente quase na
  horizontal, o **queixo se projeta** (mento, com o sulco acima dele), lábio de baixo, base do nariz e o crânio. Atrás, a nuca sobe
  direto até a base do crânio. Sem costura no queixo nem na nuca — como o nariz e a orelha, que já nasciam do rosto.
- `jaw_taper` afina a frente da elipse na mandíbula (o "U" visto de baixo: largo no ângulo, estreito no queixo); `head_neck_weights`
  pesa por altura (peito → pescoço → cabeça) e manda para a cabeça tudo o que fica à frente do pescoço (a mandíbula não estica ao virar).
- Masculino: queixo forte e saliente; feminino: menor e arredondado, pescoço mais fino. Nos níveis `mid`/`far`/`tiny` o loft usa só
  algumas seções escolhidas (garganta, base do queixo, queixo), para o queixo não sumir. ~7% mais triângulos.
- A casca do cabelo (`hair_cap`) amostra o crânio com os mesmos anéis horizontais.

## Rostos de textura (dezembro/2026)

Os NPCs usam um **rosto de foto** em vez do rosto pintado por pixel: uma silhueta de cabeça padrão e dezenas de texturas de rosto
alinhadas no mesmo molde (olhos e boca no mesmo lugar em todas), no lugar de modelar um rosto por personagem.

- **Atlas**: `assets/personagens/rostos.jpg` (6 × 6 rostos de 256 px, e embaixo os mesmos de olhos fechados) e `rostos.json` (por rosto: a cor média da pele, se é feminino,
  se já tem barba; e qual é o do jogador, que os NPCs não sorteiam). Feito por `tools/asset_baker/personagem_base/texturas/rostos/`:
  `alinhar.py` recorta e alinha as imagens (pontos do rosto pelo MediaPipe: olhos e boca vão para os mesmos pixels; o que falta e o
  fundo viram a cor da pele do próprio rosto) e `atlas.py` monta o atlas. Para pôr rostos novos: alinhar, conferir a lista de
  femininos/barba em `atlas.py` e rodar de novo.
- **Projeção** (shader `char3dPoly`): de frente, no espaço da cabeça — os olhos em x ±5,4 e z 10,2 (onde o encaixe do modelo põe os
  olhos) e a boca na altura que o encaixe mede nos lábios do modelo (`mouthZ`, que vem do Worker junto com a ficha do rosto). A borda some pela
  posição (frente da cabeça e o oval do molde), nunca pela face chapada (que marcaria os triângulos).
- **Pele**: com rosto de textura, toda a pele do corpo usa a cor do rosto (pescoço, braços e mãos no mesmo tom), com a mesma luz.
- **Sorteio**: cada NPC sorteia um rosto do sexo dele, fixo para o ator (vale em todos os níveis de detalhe). Máscara ou óculos na
  ficha: fica o rosto pintado. O jogador continua com o rosto modelado.
- **Variações** (fixas por ator, no shader): o tom da pele ±22% (mais escuro fica mais quente), e nos homens cujo rosto não tem
  barba, a barba da ficha (cheia, cavanhaque, bigode) ou barba por fazer (~35%); cicatriz em ~1 de cada 10. A cor da barba é a do
  cabelo da variante.
- **Morto** (a única expressão do rosto de textura): quando o clipe pede olhos fechados (caído, o fim do clipe de morte), o shader
  usa a MESMA foto com os olhos fechados e a boca relaxada, sem sorriso — a metade de baixo do atlas, feita por `morto.py` (as
  pálpebras pelo MediaPipe: o olho é preenchido com a pele em volta e ganha a linha dos cílios; os cantos da boca descem até o meio
  dos lábios). O jogador, de rosto modelado, já fechava os olhos.
- **Limitações**: fora a morte, o rosto de textura não muda com a expressão do clipe (raiva, medo, dor). `Config.art.char3d.faceTex = false` ou
  `?rosto=0` na URL voltam ao rosto pintado.

## Estética de desenho (dezembro/2026)

Personagem e NPCs seguem duas referências estilizadas (homem "herói", mulher "cartoon"), mantendo o gerador
procedural, as roupas, os cabelos, as LODs e as animações.

- **Homem** (`PROPORTIONS`): tronco e peito largos, trapézio alto até perto das orelhas (`shape_points`, só no
  masculino), braços e pernas grossos, mãos e botas grandes, cabeça proporcionalmente menor.
- **Mulher** (`PROPORTIONS_F`): cabeça grande (×1,42), ombros e cintura estreitos, quadril largo, pernas finas e pés
  pequenos. O esqueleto continua o mesmo (as juntas vêm do masculino); a peça cabeça+pescoço não recebe a modelagem do
  tronco (`shape_kind = "neck"`), para o pescoço não virar um colar.
- **Rostos de desenho**: `tools/asset_baker/personagem_base/texturas/rostos/desenho.py [semente]` pinta os 36 rostos do
  atlas (`assets/personagens/rostos.jpg`, metade de cima vivos e de baixo mortos — olhos fechados, boca neutra) e grava
  `rostos.json` (`"estilo": "desenho"`, sem barba pintada: a barba continua vindo do shader). Variam tom de pele (9),
  íris, tamanho e inclinação dos olhos, sobrancelhas (grossas e anguladas nos homens), nariz, boca/batom, sardas,
  rugas e blush. O molde (olhos e boca) é o mesmo das fotos, então `Char3D.js` não muda.

### Formato do rosto e cabelo chanel (dezembro/2026)

- **Formato da cabeça**: o masculino ficou mais largo e menos alto (`Head` 1,14 × 1,04 × 1,12), com a mandíbula e o queixo largos e
  quadrados (`_JAW_M` mais largo, `jaw_taper` 0,16). O feminino ficou redondo nas maçãs e afina para um queixo pequeno (`Head`
  1,52 × 1,36 × 1,44, `_JAW_F` estreito embaixo, `jaw_taper` 0,32). Olhos e boca continuam na mesma altura (o molde dos rostos).
- **Chanel** (o cabelo da referência feminina) e variações em `hair_cap`: `chanel` (risca no meio, franja aberta para os lados, reto
  até o queixo), `chanel_franja` (franja reta na sobrancelha), `chanel_longo` (até o ombro) e `chanel_curto` (na altura da orelha).
  Presos só à cabeça. `--tudo` grava cada um por nível e corpo em `modelo_base.js` (`hairStyles`), e o `NpcGenMesh.js` usa no lugar
  dos cabelos geométricos da ficha: `bob` → chanel, `bob_fringe` → chanel_franja, `long` → chanel_longo, `pixie` → chanel_curto.

### Tecido das roupas (dezembro/2026)

Sem polígono novo: no modelo base, cada canto de roupa leva no atributo `ux` a posição dele no corpo em repouso (metros, eixos
do gerador) e o tipo de tecido (`FABRIC` no `NpcGenMesh.js`: 3 malha — camiseta, meia; 4 jeans/sarja — calça, cargo; 5 couro —
calçado, luva, alça; 6 lona — mochila, colete). O shader (`fabric()` no `Char3D.js`) acha o eixo da região (braço, perna, tronco)
e a volta em torno dele e desenha por pixel: as colunas do tricô, a sarja diagonal com fios irregulares e o desbotado da frente da
coxa, a costura do lado com pesponto, o grão do couro, a trama da lona e as DOBRAS (cotovelo, axila, joelho, virilha, cintura, o
jeans amontoado no tornozelo), mais a sombra do pano que entra no cinto e debaixo do braço. A trama some com a distância
(`fwidth`) antes de serrilhar. O tipo de textura em `ux.z` agora vai ÷ 8 (1 tecido do pacote, 2 cabelo, 3–6 tecido procedural).
Atenção: comentários dentro do GLSL com `=` ou símbolos como `−`/`π` quebraram a compilação no Babylon — evite.

## O jogador em GLB (dezembro/2026)

O personagem principal agora é um modelo 3D de verdade — `assets/personagens/heroi.glb` (malha de ~11 mil vértices com textura, esqueleto
de 78 ossos, sem animações) — no lugar do boneco montado pelo gerador. Os NPCs continuam no gerador (roupas, variações, níveis de
detalhe e instâncias seguem valendo para eles). Código: `src/art/HeroGLB.js`.

- **Leitura**: o Babylon do jogo vem sem o carregador de glTF; o `HeroGLB.parse` lê o GLB direto (JSON + binário: posições, normais, UV,
  juntas e pesos, a textura de cor). A malha vira um `Mesh` com `Skeleton` do Babylon (a pele na GPU).
- **Animação = a do gerador (retarget)**: o `Char3DActor` do jogador continua calculando a pose dos 16 ossos do gerador a cada quadro
  (todos os clipes: andar, correr, armas, briga, moto, carro, nadar…). O `HeroGLBRig` passa essa pose ao esqueleto do GLB:
  - quadril, coluna, pescoço, cabeça, braço, antebraço, mão, coxa, canela e pé recebem a rotação do osso par no gerador em relação ao
    repouso dele; braços e pernas do GLB são antes "endireitados" para baixo (vale para pose A ou pose T);
  - tronco e cabeça contam só a diferença para a parada do gerador (a cabeça dele vem erguida 10° para a câmera do alto);
  - a coluna do meio e o pescoço ficam no meio do caminho; clavículas, ossos de torção, olhos e dedos seguem o pai;
  - o quadril anda com a pélvis do gerador (pulo, agachar, cair), na escala do modelo (o quadril do GLB na altura do do gerador).
- **Na mão**: armas, garrafa, celular continuam vindo do gerador; o objeto perto de uma mão é levado ao pulso do GLB, e essa mão fecha
  (os dedos giram no eixo dos nós). Na briga e pilotando, as mãos também fecham. O clarão do tiro anda com a mão direita.
- **Raio-X**: as duas cópias da silhueta dourada passam a ser do GLB (as do gerador ficariam dentro dele e pintariam o modelo de dourado).
- A sombra projetada continua a do boneco do gerador (a mesma pose: cai no lugar).
- O piloto (o jogador na moto, bicicleta, carro) usa o mesmo GLB.
- `Config.art.char3d.heroGlb = false` ou `?heroi=gerador` voltam ao boneco do gerador. Teste: `tests/96_heroi_glb.test.cjs`.

Limitações: a roupa do jogador (lojas de roupa) e os ferimentos não mudam o GLB — ele tem a roupa da textura. O mapa de normais do
arquivo ficou de fora (marcava as facetas).

### O protagonista: a cabeça dele no corpo vestido (dezembro/2026)

O protagonista é montado em duas partes (`HeroBust`, em `src/art/HeroGLB.js`):

- **Corpo:** um dos homens já vestidos dos NPCs, escolhido pela parte de cima que o jogador veste (`Outfit`):

  | Parte de cima | Corpo |
  | --- | --- |
  | regata | `homem_magro_regata` |
  | camiseta, polo, camisa de time | `homem_magro_trabalho` |
  | moletom, jaqueta, terno | `homem_magro_casaco` |
  | sem camisa | `homem_magro_semcamisa` (ou `homem_magro_sunga`) |

- **Cabeça:** vem de `assets/personagens/heroi_base.glb`, o protagonista de cueca. Como todos os GLB têm o mesmo esqueleto (`tools/glb_rig`), ela passa ao corpo osso a osso.
  - Cada vértice da cabeça e do pescoço vai da pose de repouso do herói para a do corpo, pela média dos ossos que o puxam.
  - A cabeça vira uma peça de malha presa ao esqueleto do corpo.
  - **Corte do pescoço:** um plano reto na base do pescoço do corpo (`HeroBust._cutY`: o osso `NeckTwist01` + `NECK_CUT`).
    - A cabeça do herói é recortada exatamente nesse plano: o triângulo que cruza o plano é cortado, não sai inteiro. A borda fica reta, sem dentes.
    - Ela vai 1,6 mm para fora ao longo da normal (`INFLA`), por cima do pescoço do corpo.
    - O corpo é recortado no mesmo plano, um pouco acima (`OVER`), e perde a pele e o cabelo acima do corte. Isso vale também nas cópias do raio-X.
    - No casaco, o pano acima do corte fica, para o capuz continuar inteiro.
    - O corte do corpo usa as regiões da textura, que chegam depois. Até lá, a cabeça do corpo sai pelo osso que puxa cada triângulo.

- **Cores:** o corpo é pintado como os NPCs vestidos: a pele do jogador e a cor da blusa e da calça dele.
  - O tom da pele é medido numa faixa logo abaixo do corte, no corpo, e logo acima, na cabeça (`look.seam`). Assim, os dois tons batem na junção.
  - Calça num corpo de bermuda: a perna de pele é pintada da cor da calça (`legPaint`).
  - Boné, touca e chapéu de pescador são peças de malha.

- **Estampas e estilos da blusa** (`NpcGLBPrint`, em `src/art/NpcGLB.js`): a ficha do jogador traz `pattern`, `accent` e `accent2` (a polo, pela forma).
  - O desenho é feito no **espaço do corpo**, não no da textura. Cada pixel da textura sabe o ponto do corpo que pinta: a posição de repouso, rasterizada triângulo a triângulo com as coordenadas baricêntricas (`NpcGLBPrint._pos`). Assim, a listra atravessa a costura da textura sem quebrar.
  - Coordenadas do modelo: altura de 0 (pé) a 1 (topo), +x o lado esquerdo do boneco, +z a frente.
  - Medidas tiradas da blusa: o alto da gola (`collarY`, percentil 98,5) e a ponta da manga (`sleeveY`, percentil 2).
  - A costura do ombro é geométrica: a manga comum começa em |x| > 0,108; a raglan desce em diagonal da gola até a axila.
  - Na borda das ilhas da textura, o mapa de partes e o ponto do corpo podem discordar. Por isso, a manga só conta fora do tronco (|x| > 0,1).

  | Estampa | Peça | Desenho |
  | --- | --- | --- |
  | `stripes_h` | Camiseta listrada | listras deitadas de ~4,5 cm |
  | `stripes_v` | Camiseta de listras finas | listras em pé |
  | `plaid` | Camisa xadrez | quadrados de duas cores e um fio fino |
  | `floral` | Camisa havaiana | flores de 5 pétalas espalhadas em células 3D |
  | `camo` | Camiseta camuflada | manchas de ruído 3D em quatro tons |
  | `tiedye` | Camiseta tie-dye | espiral do peito, três cores misturadas |
  | `jersey` | Camisa de time, regata de basquete | mangas e faixas do lado, gola e punho, escudo no peito, 10 nas costas |
  | `raglan` | Camiseta raglan | manga e gola de outra cor |
  | `ringer` | Camiseta de gola contrastante | gola e punho de outra cor |
  | `polo` | Camisa polo | gola e carcela |
  | `logo` | Camiseta estampada | logo oval no peito |

- **Troca de roupa:** quando a parte de cima muda, `HeroGLB.dress` → `HeroBust.dress` monta outro corpo. Quando só a cor muda, ele repinta.
- **Roupa de sempre:** passou a ser regata, bermuda e chinelo (`Outfit.DEFAULT`, `LOOK_VERSION` 3). Camiseta branca, calça preta e tênis branco continuam no guarda-roupa. Saves que estavam com o visual padrão antigo, sem mudança, passam ao novo.
- **Outros modos** (pela URL):
  - `?heroi=pintado`: o corpo de cueca com a roupa pintada por cima (`NpcGLB._wearNude`).
  - `?heroi=antigo`: o `heroi.glb` de roupa fixa, que continua sendo a referência do esqueleto.
- **Limitações:**
  - Calça modelada num corpo de casaco continua calça, mesmo se o jogador escolher bermuda.
  - O corpo é o do homem magro.
  - Cabelo, barba e acessórios vão chegar como modelos separados, encaixados na cabeça do mesmo jeito.

## NPCs em GLB (dezembro/2026)

Os NPCs comuns usam modelos 3D de verdade no lugar do boneco do gerador. O código fica em `src/art/NpcGLB.js`; as peças de malha (saia e chapéus) ficam em `NpcGLBWear`, no mesmo arquivo.

**Modelos** (em `assets/personagens/`):

| Modelo | Arquivo | Quem usa |
| --- | --- | --- |
| Mulher | `mulher_base.glb` | todas as mulheres, menos a vovó |
| Mulher idosa | `mulher_idosa.glb` | vovó |
| Homem magro | `homem_magro.glb` | a maioria dos homens (estudante, skatista, banhista, traficantes, atendentes…) |
| Homem gordo | `homem_gordo.glb` | torcedor, e parte dos trabalhadores, ambulantes, turistas, executivos e clientes |
| Homem idoso | `homem_idoso.glb` | senhor, senhor de cabelo repartido, cliente idoso |

**Homens magros já vestidos** (a roupa vem modelada; a pintura só troca as cores). Substituem o magro base conforme quem é a pessoa e onde e quando ela aparece:

| Modelo | Arquivo | Quando aparece |
| --- | --- | --- |
| Bermuda e camiseta | `homem_magro_trabalho.glb` | quem vai trabalhar (trabalhador, atendente, ambulante, estudante…), mais no centro e na periferia, mais de manhã (5h30–10h) e no fim da tarde (16h30–19h30) |
| Regata | `homem_magro_regata.glb` | quem corre (na orla, na Lagoa) e a academia; um pouco em qualquer lugar |
| Casaco | `homem_magro_casaco.glb` | à noite e com chuva (às vezes de gorro); nunca na praia |
| Sem camisa | `homem_magro_semcamisa.glb` | quem toma sol, nada ou joga bola na areia; parte de quem corre na orla |
| Sunga | `homem_magro_sunga.glb` | quem toma sol e nada |

**Mulheres já vestidas** (do mesmo jeito, no lugar do modelo `mulher`):

| Modelo | Arquivo | Quando aparece |
| --- | --- | --- |
| Biquíni | `mulher_bikini.glb` | quem toma sol e nada; parte de quem passa na praia. Em 40% delas a estampa floral original fica; nas outras, o biquíni ganha uma cor |
| Vestido | `mulher_vestido.glb` | em qualquer lugar (mais as executivas); chapéu de praia às vezes, na praia |
| Casaco | `mulher_casaco.glb` | à noite e com chuva (às vezes de gorro); nunca na praia |
| Shorts | `mulher_shorts.glb` | em qualquer lugar; a maioria de quem corre e da academia |
| Manequim careca | `mulher_careca.glb` | não sai nas ruas: é a base para medir e encaixar cabelos novos |

**Fardas e coletes** (`uniform`: a textura fica como veio; só a pele é pintada no tom da ficha da pessoa). Quem usa cada um é decidido em `NpcGLB.FORCE` e `NpcGLB._forced`, antes de qualquer sorteio de roupa:

| Modelo | Arquivo | Quem usa |
| --- | --- | --- |
| Soldado do Exército | `soldado_exercito.glb` | o tipo `exercito` (bloqueios e reforço do Exército) |
| BOPE | `pm_bope.glb` | o tipo `bope_capacete` |
| PM de balaclava | `pm_balaclava.glb` | o tipo `bope_touca` e, na operação na favela (`PoliceOperation`, `ator._op`), metade da tropa (`OP_BALACLAVA = 0.5`) |
| PM mulher | `pm_mulher.glb` | o tipo `pm_policial_f`: patrulha a pé, viatura e combate |
| PM homem | `pm_homem.glb` | o tipo `pm_policial`: a dupla da PM mulher na patrulha, na viatura e no combate |
| Mototaxista | `mototaxi.glb` | quem pilota mototáxi: os que cortam os becos (`MotoTaxi`), os que esperam no ponto e o que leva o jogador (`MotoStands`). `Bikes.actor` marca `rider._mototaxi` |
| Bandido do Flamengo | `bandido_flamengo.glb` | traficante dos bondes (`GangManager`, `ator._gang`), sempre dentro da favela. O pano na cabeça é pintado na cor da facção (`band`): verde no C.V, vermelho no C.P.C |
| Bandido do Vasco | `bandido_vasco.glb` | idem (metade Flamengo, metade Vasco) |
| Bandido playboy | `bandido_playboy.glb` | traficante armado da favela e da borda dela: metade dos bondes da entrada (fundura < 0,4) e 15% dos de dentro (`NpcGLB.GANG`) |
| Bandido 01 (sem camisa) | `bandido_01.glb` | traficante dos bondes, dentro da favela. A **bermuda** é da cor da facção |
| Bandido 02 (moletom) | `bandido_02.glb` | idem. O **moletom** é da cor da facção |
| Socorrista | `socorrista.glb` | o tipo `socorrista`: a dupla que desce da ambulância (`Rescue`) |
| Motoboy | `motoboy.glb` | o tipo `civil_motoboy`: os entregadores do iFome (`Couriers`), com o baú nas costas (a moto vai sem o dela: `Bikes.courierArt`) |
| Flanelinha | `flanelinha.glb` | o guardador de carros (`src/npc/Flanelinhas.js`, `ator._flanelinha`) |

**Bandidos de dentro da favela:** `NpcGLB.GANG.favela` lista os quatro modelos (Flamengo, Vasco, 01 e 02), sorteados por igual. A peça
pintada na cor da facção é o pano da cabeça ou, nos modelos com `bandOn`, os pixels que essa função aponta (parte do corpo, altura e cor).

**Flanelinha** (`src/npc/Flanelinhas.js`): até 2 por perto, das 7h às 22h, no centro, no comércio, nas praças e na orla. Nunca na favela.
- Um pedestre fora da vista assume o posto, na calçada ao lado de um carro estacionado. Ele troca de carro de tempos em tempos, acena
  para quem passa dirigindo e fala com o jogador.
- Com susto, foge ainda de colete. Só deixa de ser flanelinha quando reaparece em outro lugar (`NPC.relocate`).
- O das vagas pintadas, que orienta e cobra, é outro sistema com o mesmo modelo: `docs/npcs.md`, "O flanelinha das vagas de rua".
- `Flanelinhas.near(game, r)` dá o mais perto do jogador, e `npc.flanelinha.car`, o carro que ele guarda.

**Na areia** (`Footprints.isSand`, ou quem nada ou toma sol), `SAND_SWIM`:
- 90% dos homens vão de sunga ou sem camisa.
- Toda mulher vai de biquíni.
- Os modelos sem traje de banho modelado (gordo, idosos) ganham a sunga ou o biquíni pintado.
- No calçadão (orla, fora da areia) a roupa continua variada.

- **Escolha:** `NpcGLB.dressFor` sorteia pelos pesos de `outfitWeights` (homens) e `outfitWeightsF` (mulheres), pelo tipo e pelo contexto. O contexto (`ctxOf`) é o papel do NPC (corre, toma sol, nada), o bloco da cidade (praia, centro, favela…), a hora e a chuva no momento em que ele aparece.
  - O sorteio fica guardado no ator (`a._glbOut`, um por desenho: quem veste outro por um tempo e volta, volta com a mesma roupa). A pessoa não troca de roupa no meio da cena; só sorteia de novo quando reaparece em outro lugar (`NPC.relocate`).
- **Cores:** fora a pele e o cabelo, o pano de cada modelo é separado em parte de cima e parte de baixo pixel a pixel (`_splitCloth`), seguindo a costura pintada na textura:
  - Cada peça vira uma gaussiana de cor (média e covariância). A blusa é medida nas mangas e no alto do tronco; a calça, nas coxas e canelas.
  - O pixel fica com a peça mais provável. A sombra cinza da camiseta branca continua blusa, e o azul-marinho da bermuda continua calça.
  - Isso vale também na barra da blusa que puxa o osso da coxa.
  - Manchinhas soltas ficam com a maioria em volta (janela 7×7, duas passadas).
  - No casaco, o que está acima de 45,5% da altura (tronco, quadril e o alto da coxa) é sempre blusa: o pano do casaco e o da calça têm cores parecidas. Na cabeça, o que tem a cor da blusa é o capuz ou a gola. O resto (corrente, luva, sandália) fica como veio.
  - Estampa (`print`): as manchinhas "cor de pele" no meio do pano (as flores laranja do biquíni) continuam pano (`_printIslands`).
  - Casaco (`longTop`): o tronco todo é blusa (casaco e calça vêm escuros na textura, a cor não separa). Cabelo grisalho na textura (`hairLight`) também é repintado com a cor da ficha.
- **Peso:** cada um tem cerca de 2.500 triângulos (o de bermuda e camiseta, 968), contra 9.141 do magro base e 8.889 da mulher base.
- Os pilotos de lancha e jet ski ainda são desenhos 2,5D (`BoatSheet`): ficam de fora por enquanto.

- **Esqueleto:** os arquivos originais não tinham ossos. `tools/glb_rig/rig.cjs` aplica neles o esqueleto do herói (`heroi.glb`), em três passos:
  1. ajusta o esqueleto à malha pela distância entre as duas superfícies (tronco por caixas; braços e pernas por segmentos, espelhados);
  2. copia os pesos do herói pelo ponto mais próximo com a normal parecida, solda as costuras e suaviza;
  3. dá o cabelo, achado pela textura, à cabeça e ao pescoço.

  Uso: `node tools/glb_rig/rig.cjs entrada.glb saida.glb [--ref heroi.glb]`. Leva cerca de 4 min por modelo. Opções:
  - `--hair 0`: para quem usa boné, capacete ou cabelo raspado. Sem ela, pano escuro perto do ombro conta como cabelo e segue a cabeça.
  - `--cargo yMin,yMax,zMax`: a carga nas costas (o baú do motoboy) fica fora do ajuste e vai rígida no osso do peito. Um tubo escuro fecha o tronco atrás dela, e o que esticaria com os braços à frente sai.
  - Mão e quadril nunca dividem um vértice: pano no cinto, bolsas e a barra da bermuda seguem o lado mais perto pela malha.
  - `--params prévia.json`: refaz só a pele, com o ajuste já calculado.

  Serve para qualquer modelo humano novo, em pé e de braços abertos.
- **Escolha:** a tabela `NpcGLB.TYPES` diz, por tipo de NPC, o modelo e as opções de traje. A variante sorteia uma opção de cada lista, sempre a mesma (`NpcGLB.pick`).
- **Cores:** cada NPC repinta a textura do modelo com as cores da sua ficha: pele, cabelo, blusa, calça, tênis e chapéu.
  - A textura é separada em regiões uma vez por modelo. A classe (pele, cabelo, blusa, calça, tênis) vem da cor do pixel; a parte do corpo vem do osso que mais puxa cada triângulo (cabeça, tronco, quadril, braço, antebraço, mão, coxa, canela, pé).
  - Cada pixel guarda o claro e escuro dele. Na pele, a conta é feita contra a média da mesma parte do corpo, para o tom sair igual no rosto e nos braços.
  - Cada combinação de modelo, traje e cores gera uma textura de 512 px e um material. São no máximo 48 em cache, e as menos usadas saem.
- **Trajes:**
  - parte de cima: manga curta, manga comprida (casaco, moletom, terno, camisa social), regata, sem camisa, biquíni;
  - parte de baixo: calça, bermuda, sunga, biquíni, vestido;
  - chapéus: boné, pescador, chapéu de aba, chapéu de praia, gorro.

  A roupa é pintada por cima do corpo. O vestido também ganha uma saia de malha, presa ao quadril e às coxas, que anda com as pernas. Os chapéus são malhas presas ao osso da cabeça. As formas são medidas na malha de cada modelo.
- **Jeito de andar:** a animação é a do gerador (`HeroGLBRig`).
  - Idosos: o clipe `walk_old` dá o passo curto e lento. O modelo já vem curvado, e `HeroGLBRig._style('old')` curva um pouco mais o tronco e ergue a cabeça.
  - Gordo: `_style('heavy')` abre as pernas e os braços e balança o tronco para o lado da perna de apoio. Ele também anda 12% mais devagar (`NPC._gait`).
- **Ficam no gerador:**
  - o traficante mascarado (`trafic_mascarado`), quando não é de um bonde.
- **Sempre em GLB, de perto e de longe** (sem trocar pelo boneco do gerador no caminho):
  - `NpcGLB.preload` carrega todos os modelos logo no começo, um a cada 0,15 s, e já monta as versões reduzidas. Assim, ninguém espera o arquivo quando chega perto.
  - `HeroGLB.reduced` reduz a malha por agrupamento de vértices numa grade. A grade respeita as ilhas de UV e as regiões da roupa (pele, camisa, calça, calçado), para a pintura não borrar. O tamanho da célula é ajustado por busca binária até o número de triângulos pedido.
  - Níveis (`NpcGLB.LOD_TRIS`): LOD 0 e 1 usam o modelo inteiro, LOD 2 usa ~2.000 triângulos e LOD 3 usa ~900. A troca é só de malha, no mesmo esqueleto, com o mesmo material e a mesma pose, por isso não "pipoca".
  - Enquanto a textura pintada não fica pronta (até 4 s), o NPC não aparece (`HeroGLBRig.hold`/`gate`), em vez de mostrar o boneco do gerador e depois trocar.
- **Desempenho:**
  - Esqueleto enxuto (`HeroGLB.lite`): os 28 ossos que nunca saem do repouso em relação ao pai (torções, joelho, cotovelo, clavícula, rosto, olhos, ponta do pé, raiz) são juntados ao ancestral que se mexe. São 50 ossos em vez de 78, e a deformação é idêntica (o teste confere).
  - Dedos abertos não são recompostos a cada quadro.
  - A pose dos NPCs a média distância (LOD 1) é refeita a meia taxa, alternando entre eles. O GLB acompanha pelo **número** da pose do gerador (`Char3DActor._poseN`), não por uma marca que pode ser apagada: com a marca, às vezes um NPC andando ficava com as pernas paradas, deslizando.
  - Os modelos já vestidos (~2.500 triângulos) são a maioria; os modelos base (~9.000) ficam para o que eles não cobrem (terno, roupa social, turista).
  - Medido na multidão de 14 NPCs em GLB, as funções do esqueleto caíram de ~1,9 ms para ~0,7 ms por quadro.
  - Orçamento para modelos novos: [orcamento-modelos-3d.md](orcamento-modelos-3d.md).
- **Desligar:** `?npcglb=0` ou `Config.art.char3d.npcGlb = false`. `?glbstyle=0` tira só o ajuste do andar. `?glblite=0` usa o esqueleto inteiro; `?glbhalf=0` refaz a pose a todo quadro.
- **Teste:** `tests/97_npc_glb.test.cjs`.

## Cabeça na mesma proporção em todos os modelos (dezembro/2026)

As fardas (PM homem e mulher, Exército, BOPE, balaclava) e os bandidos de camisa de time vieram do gerador com a cabeça menor que a
dos civis. Medido pelo alto da cabeça acima do osso `Head`, em fração da altura: civis ~0,154; PM ~0,118; soldado 0,122; BOPE e
balaclava ~0,13; Flamengo e Vasco ~0,132 (o playboy e o mototaxista já estavam iguais aos civis).

`NpcGLB.MODELS[id].head` diz o quanto a cabeça cresce (1,16 a 1,30): o `HeroGLBRig` escala o osso da cabeça (`headK`) — o rosto, o
capacete, o boné e os chapéus vestidos (`NpcGLBWear`) acompanham — e o corpo todo encolhe o que a cabeça somou (`fitH`), para a
altura da pessoa não mudar. `?glbhead=0` desliga, para comparar.

## Reações parciais e levantar (dezembro/2026)

O primeiro passo antes de um ragdoll de verdade. Nenhum dos dois usa física.

### O tranco no ponto atingido (`art/Flinch.js`)

Um tiro ou golpe dá um tranco LOCAL nos ossos, por cima da animação que estiver tocando: andar, correr, mirar, brigar ou morrer. Nada
é interrompido. O tranco é a rotação de uma cadeia de ossos em volta da junta dela, aplicada nas matrizes do boneco no fim do
`Char3DActor._pose`, depois da transição entre clipes. Ele sobe até o pico em ~0,07 s e some amortecido em ~0,4 s.

| Região | Como escolhe | O que faz |
|---|---|---|
| Cabeça | impacto acima de 1,5 m; socos | a cabeça vai para onde o impacto empurra; o peito acompanha um pouco |
| Peito | 1,05 a 1,5 m; taco e cassetete | o tronco (peito, cabeça e braços) dobra em volta da cintura |
| Ombro | peito, mais de 12 cm para o lado | o tronco gira (o ombro atingido vai para trás) e o braço daquele lado é jogado |
| Barriga | 0,8 a 1,05 m; chute, joelhada, facada | o tronco se curva PARA O LADO de onde veio o golpe |
| Perna | abaixo de 0,8 m | a perna atingida é jogada e o tronco tomba para aquele lado |

- **Braço e perna** giram no plano do membro com o empurrão (eixo = membro × empurrão). A mão e o pé vão para onde o impacto empurra,
  seja qual for a pose: pendurado, esticado mirando ou no meio da passada. Membro apontado na direção do empurrão não gira.
- **Objetos na mão** (arma, celular) seguem a mão.
- **Vários impactos somam**, até 4 ao mesmo tempo.
- **Ligações:** `combat/Combat.js` dá o tranco com a bala (altura e lado do ponto atingido, força pelo dano da arma) e com o golpe
  corpo a corpo (região pelo tipo de golpe). Vale para pedestres, policiais e o jogador.
- **Custo:** só existe enquanto há impacto vivo; são algumas multiplicações 3×3 por osso girado.
- **Configuração:** `Config.art.flinch = { on, peak, life, max, amp }`, com `amp` = o ângulo em radianos por região com força 1.
  `?tranco=0` desliga.

### Deitar e levantar de bruços (o arremesso — `combat/Ragdoll.js`)

- **Clipes novos no gerador** (`NpcGenAnims.js`), só no 3D (`NpcSheet.ONLY3D`):
  - `lie_f`: deitado de bruços, a cabeça virada de lado, um braço junto da cabeça;
  - `getup_f`: levantar de bruços, ~1,2 s — empurra o chão, fica de quatro, senta nos calcanhares, ajoelha numa perna, apoia a mão no
    joelho e sobe.
- **Escolha:** arremessado de frente para onde voa (o golpe veio por trás), o corpo cai para a frente: `lie_f` e depois `getup_f`.
  De costas para onde voa, segue o de antes: `lie` e `getup`, sentando para levantar. A cambalhota termina de costas, e quem morre
  também (é a pose do `dead`).
- **Transição:** trocar para um clipe de cair, deitar ou levantar (`Char3D.FALLS`), ou sair de um, mistura as poses por
  `Config.art.char3d.fadeFall` (0,35 s), em vez dos 0,2 s das trocas comuns. O corpo assenta no chão e sai dele sem o tranco de uma
  pose de pé para uma deitada.

Teste: `tests/101_reacoes.test.cjs`.

## Ragdoll físico no atropelamento (dezembro/2026, protótipo)

`src/combat/PhysRagdoll.js`. Quando alguém é arremessado (`Ragdoll` do tipo `'hit'`: atropelamento, golpe forte), o corpo vira
**11 peças Havok**: bacia, tronco, cabeça, braços, antebraços, coxas e canelas. As peças são cápsulas e uma esfera, com ~70 kg no total,
presas por `Physics6DoFConstraint` com limites de articulação.

- **Juntas.** Os joelhos e os cotovelos são dobradiças: dobram só para o lado natural, até ~130°.
  O ombro, o quadril, a cintura e o pescoço têm cones de giro limitados.
- **Arremesso.** O momento vem do impacto (bala, golpe, veículo, explosão): `docs/impactos.md`.
- **Chão.** O mundo não tem colisão de relevo. Por isso cada corpo leva um retalho de chão de 12 × 12 m, uma malha estática na
  altura de `Relief.floor`, que é refeito quando o corpo sai do lugar. Ele rola em ladeira e para na calçada.
  Prédios (`ColliderStreamer`) e carros também colidem. Os muros, grades e sólidos do `MapGeo` em volta (nem todos têm colisor
  Havok) entram no retalho como caixas estáticas. Sem isso o corpo atravessava muro.
- **Prensado.** Se a bacia vinha acima de `Config.posture.splat` e perdeu mais da metade da velocidade colada num muro ou num carro,
  o `Ragdoll` dá o dano e o estalo de sempre (`onWall`). Caído no chão, ele já conta como alvo baixo (`Posture.prone`).
- **Ossos.** A cada quadro, `Char3D._pose` escreve a pose das peças nos 16 ossos do boneco, sempre como rotações puras.
  O clipe e a reação parcial ficam desligados enquanto isso.
- **Cotovelo e joelho.** A dobradiça gira no eixo do próprio membro (o X do osso de cima), e não no eixo do tronco: com o celular
  na mão ou acenando, os dois ficam a 50–86° um do outro. O membro reto é o fim do curso.
- **Fim.** O corpo é descartado quando assenta, depois de `stillTime` parado, ou ao passar de `maxTime`.
  - Se o dono some do mundo no meio da queda, o corpo sai depois de 1,5 s **de jogo** (`PhysRagdoll.now`): pausa e travada não contam.
  - Se o corpo sai com o dono ainda nele, ele termina a queda sem o corpo físico (`Ragdoll._lost`).
  - A pose final fica guardada (`actor._ragPose`) enquanto o clipe for de deitar ou de morto.
  - O lado do peito decide se ele está de bruços (`lie_f` / `getup_f`) ou de costas (`lie` / `getup`).
  - A mistura de `fadeFall` leva da pose física até a animação de levantar.
  - Se morreu, fica no chão na pose em que caiu.
- **Orçamento.**
  - No máximo `max` corpos (8), ou `maxLow` (5) no celular e em gráfico baixo.
  - Só a até `radius` m (60) da câmera, só com o boneco 3D à mostra e só em terra.
  - Fora disso, o mesmo momento move um ponto de massa (`Ragdoll._point`).

`Config.ragdoll.phys`; `?ragfisica=0` desliga. Teste: `tests/102_ragdoll_fisico.test.cjs`, que cobre:
- as fases;
- cotovelos e joelhos: a parte da queda em que dobram para trás (além de 6°) ou de lado (além de 12°);
- a queda que atravessa uma travada de 1,7 s, 2 s de pausa e a perda do corpo físico;
- os ossos como rotações puras;
- nenhuma peça dentro do chão;
- o pedestre morto;
- o pedestre e o jogador mortos a tiro, que desabam;
- o empurrão de cada causa;
- o orçamento;
- o desligar.

### Mortes com o corpo físico (fase 3)

- **Tiro, facada, fogo (sem arremesso).** Quem morre ali mesmo **desaba** pela física: `Ragdoll` do tipo `'collapse'`.
  - Não há voo encenado. O corpo começa na pose em que estava e leva o momento do que o matou (`Impact.collapse` — `docs/impactos.md`).
  - A bacia afunda e as canelas recuam (`buckle`), então o joelho dobra e a gravidade faz o resto.
  - Assentado, ele fica de bruços ou de costas, com a poça e a pose da queda.
  - Vale para pedestres (`NPC.die`), policiais (`PoliceOfficer.die`) e o jogador (`Game._startDeath`).
  - No jogador, a tela "FIM DA LINHA" espera o corpo assentar, como no atropelamento.
- **Antes de desabar.** Quem morre pergunta antes (`PhysRagdoll.can`). Fora da câmera, longe, sem vaga, na água ou de carro, cai com o
  clipe `dead` de sempre.
- **Explosão.** O impulso por área no corpo todo (`Impact.burst`).
  Na borda da explosão, quem morre sem ser arremessado desaba na direção da onda.
- **Queda.** A queda livre sem paraquedas já usava o arremesso letal, e agora ele é físico.
  Quem pula do veículo também: cai com a velocidade que ele tinha.

## Fluidez das transições (dezembro/2026)

Medida em `tests/103_fluidez.test.cjs`:
- o jogo anda em passo fixo de 1/60 s (`Perf.fixedDt`);
- a cada quadro, grava a posição da bacia, da cabeça, das mãos e dos pés do jogador;
- o **desvio** de um quadro é quanto a articulação fugiu do movimento que vinha (aceleração × 1/60², em cm). Um estalo é um pico.

O que a medição achou e o que mudou:

| Problema | Antes | Depois | Correção |
|---|---|---|---|
| Começar a levantar do corpo físico | 87 cm num quadro | < 5 cm | A pose física é largada pelo clipe que o **boneco** mostra (`C3._curK`), não pelo do ator. Enquanto o `getup` chegava do gerador, o boneco mostrava o `lie_f` cru por um quadro. Os clipes do chão também são pedidos ao gerador logo que o corpo físico começa. |
| Parar de correr (sprint → trote → parado) | 12,8 cm | 4,9 cm | **Inércia** na mistura (`_fadeStart`): a pose de partida segue com a velocidade que cada osso tinha e perde o embalo em `fadeTau` (0,05 s), em vez de congelar. Congelada, o pé que vinha a 7 m/s parava de uma vez no quadro da troca. |
| Corrida ↔ sprint | 8,5 cm | dentro do próprio sprint | `sprint` e `baton_walk` entraram em `SpriteActor.GAIT`: a fase da passada passa de um clipe para o outro (as fases batem: pé D à frente em ~0,95, o E em ~0,45). O clipe ainda chegando do gerador segue andando na mesma fase em vez de congelar. |
| "Dente" a cada quadro-chave (andar, correr, soco, reação) | alterna 3,1 / 1,3 / 2,4… | contínuo | **Catmull-Rom** entre os quadros do clipe (`C3Q.cubic`, nos quatérnios e nas posições), no lugar da mistura linear. |
| Relógio das misturas | o real do motor | o do jogo | `Char3D.dt()` / `Char3D.time` (`Game._dt`): câmera lenta, GunFeel e passo fixo valem para a mistura, a mola do giro e o tranco (`Flinch.now()`). |

`Config.art.char3d`: `cubic`, `inertia` e `fadeTau`.

O que sobra acima de 5 cm é movimento de verdade:
- o pé batendo no chão no sprint;
- o soco;
- o impacto do carro no corpo físico.

## Tiro em quem está correndo e tiro na perna (dezembro/2026)

Antes, o tiro em quem corria tocava o clipe `hurt` (parado, tomando o golpe) por cima da corrida: o jogador travava 0,6 s numa pose
de parado deslizando pelo chão, e o NPC parava no estado `HURT`.

- **Cambaleio na corrida** (`Flinch.stagger`, em `art/Flinch.js`). Acima de `Config.art.flinch.stagger.minRun` (3,2 m/s), o tiro não
  toca o `hurt`: a corrida segue e o corpo balança por cima dela.
  - É um pêndulo amortecido de dois eixos (de lado e para a frente/trás): `w` 9 rad/s, `zeta` 0,4. O impacto dá um empurrão na
    velocidade dele, na direção em que a bala empurrou (`kick` × a força do tiro).
  - O corpo inteiro inclina sobre os pés (`body`), o tronco dobra mais na cintura (`torso`), a cabeça fica para trás um instante
    (chicote, `head`) e o braço do outro lado abre para equilibrar (`arm`). Passa um pouco do ponto ao se segurar e some em ~1 s.
  - Na perna, a bacia e o tronco afundam (`sink`) e o corpo tomba para o lado da perna atingida.
  - Soma com o tranco local do ponto atingido (`Flinch.hit`), que continua igual.
- **Jogador** (`player._staggerHit` / `_staggerTick`). O passo falha um instante (até `dip` 35% da velocidade, `legDip` 60% na perna)
  e ele é levado `drift` m (0,35) para onde a bala empurrou, em `dur` s (0,55). Parado ou andando também: o `hurt` saiu do jogo (`docs/impactos.md`).
- **NPC** (`NPC._shotReact`, com o ponto atingido que o `Combat` deixa em `alvo._shot`):
  - **na perna** (abaixo de ~0,8 m): cai pelo corpo físico, Ragdoll `'trip'` (não letal). Correndo, o embalo segue no tronco e nos
    braços (`Config.ragdoll.phys.trip.run`), a perna atingida fica (`legRun`) e é varrida para onde a bala empurrou (`sweep`): o corpo
    passa por cima dela e cai, em geral de bruços. Parado, a perna é varrida e ele desaba. Fica `rest` s (0,45) no chão, levanta
    (`getup_f`/`getup`) e volta a fugir correndo. Sem corpo físico (longe, fora da câmera, sem vaga), cai como ponto de massa. `Config.npc.legShotFall`
    desliga;
  - **correndo**, em outro lugar: cambaleia e segue fugindo, para longe do tiro, sem o estado `HURT`. Brigando, o estado da briga decide.
- **Policial** (`PoliceOfficer._shotReact`): o mesmo. Na perna, cai pelo corpo físico (`'trip'`), levanta e o gerente o põe de volta
  na perseguição; correndo, cambaleia e segue correndo, sem o `hurt` (o tiro dele ainda atrasa: `fireCd`). `Config.police.legShotFall`
  desliga.

### O morto fica na pose da queda

O corpo que assentou pela física fica nessa pose até sumir (`actor._ragPose`). Ela era largada quando o boneco mostrava um clipe fora
do chão, e o boneco mostra a parada (`idle`) de passagem quando o clipe pedido ainda está chegando do gerador: o corpo saiu de vista e
voltou, ou trocou de nível de detalhe. O morto perdia a pose e tocava o `dead` do começo (o "flick"). Agora a pose só sai quando o ator
**e** o boneco saíram do chão (`PhysRagdoll.write`).

Teste: `tests/104_cambaleio.test.cjs`.

## Ritmo das passadas do jogador (dezembro/2026)

As pernas pareciam em 3× a velocidade, principalmente com arma na mão. Medido no GLB do jogador (o pé de apoio, quadro a quadro,
ritmo 1): andar planta a 1,52 m/s, correr a 4,15, pique a 4,72, passo lateral 0,60 de lado, andar agachado 1,12 — o `Config.anim`
confere. O problema era o clipe errado para a velocidade e o ritmo sem teto:

- **Com arma, mirando do quadril (`aimRun`) ou logo depois de sacar/atirar (`aimTimer`)**, o jogador trota (4–5,5 m/s) de frente
  para a câmera, mas `_aimGait` tocava sempre o ANDAR: ritmo 2,75, quase 7 passos por segundo (de lado, o passo lateral pedia ritmo
  9–10). Agora, para a frente ou de costas, acima do passo (`_running`, a mesma histerese de sem arma) é a CORRIDA com a arma
  (`run:pistol`…, ao contrário de costas), com o pé plantado; no passo, o andar; de lado, o passo lateral.
- **Teto de cadência** (`Config.player.cadence`, passos por segundo por clipe; `SpriteActor.update`, só para quem tem `actor.cadence`
  — o jogador): andar 2,7, passo lateral e agachado 2,4, corrida 3,6, pique 4,0. As passadas dos clipes são curtas para as
  velocidades do jogo — o trote a 5,5 m/s dava 4,6 passos/s, o passo lateral mirando 5–7. Acima do teto o pé desliza um pouco em vez
  de as pernas ficarem frenéticas. Os NPCs não mudam.

Medido no jogo (passos por segundo, antes → depois): com pistola para a frente 6,8 → 3,6; de costas ~7 → 3,6; de lado (5,9 m/s)
~20 → 2,4; trote e pique sem arma iguais abaixo do teto. Limite: trotando DE LADO com a arma o passo lateral não acompanha (a passada
dele é de 0,6 m/s) — o pé desliza; um clipe de corrida lateral pediria assar os atlas de novo.

## Carregamento: o protagonista só aparece com as texturas prontas (dezembro/2026)

A tela de carregamento saía com o protagonista ainda CINZA (manequim sem textura): a cor do corpo chegava ~1,5 s e a da cabeça ~2,4 s
depois. Causa: a textura do GLB (`NpcGLB._base` → as regiões → a pintura da roupa, pele e cabelo) é montada em passos pela fila
`NpcGLB._jobs`, que só anda no `NpcGLB.pump` do quadro do jogo — e na pré-carga não há laço do jogo; nada esperava por ela.

- `Char3D.playerTextured()`: o corpo (`glb.material`) e a cabeça do busto (`glb.head.material`) com a `diffuseTexture` já na placa
  (`isReady`). Sem o que esperar → verdadeiro: GLB desligado, sem `AssetIO`, GLB sem textura ou carga que falhou (`C3._glbFail`,
  marcado no `HeroGLB.attach`/`HeroBust.attach`).
- `Char3D.playerTextures(ms = 20000)`: espera por ela tocando a fila do `NpcGLB` (fatias de 30 ms por volta). Desiste no tempo (o jogo
  segue e a cor chega depois, como antes).
- `Game._preload`, no passo dos personagens: “Carregando as texturas dos personagens…” até as texturas estarem 100% prontas; só
  depois vêm a compilação dos shaders (`whenReadyAsync`) e a saída da tela.

Medido (headless): na hora em que a tela sai, antes `{tex: false, base: false, headTex: false}`; agora tudo verdadeiro — as texturas
ficam prontas ainda na pré-carga.

## Revisão das animações (dezembro/2026)

Duas ferramentas para ver, quadro a quadro, o que ajustar em cada animação. As duas usam o mesmo número de quadro.

- **Modo dev → aba ANIMAÇÕES** (`src/tools/DevAnim.js`): lista todas as animações por categoria, com filtro.
  - Um clique toca o clipe no **jogador** ou num **NPC de teste**. O NPC é do tipo escolhido e fica parado ao lado do jogador, de frente para a câmera, sem IA.
  - O clipe fica **preso**: `SpriteActor.devHold`. O jogo pede outros clipes e nada muda até **Soltar**.
  - Controles:
    - pausar e continuar;
    - quadro anterior e próximo;
    - velocidade de ×0,1 a ×2;
    - reiniciar;
    - variantes de arma do clipe tocando;
    - trancos e cambaleio (`Flinch`) por cima do clipe.
  - A linha de estado mostra `clipe:arma #quadro`.
- **Página `animacoes.html`** (`animacoes.html#tipo/clipe:arma`): cada animação com os **quadros-chave numerados** (`#0`, `#1`…).
  - Vistas: de frente, 3/4, de lado e de costas.
  - Todos os quadros de um clipe são recortados pela mesma caixa, com a linha do chão, para ver o pé escorregar e o corpo subir.
  - Clicar num quadro copia a referência (`walk:none #3 · lado · protagonista`).
  - Os quadros são desenhados na hora pelo próprio gerador, no Worker do guarda-roupa (`clipFrames`).
  - No jogo, o boneco 3D reamostra os mesmos quadros a 30 por segundo. Ajustar o quadro `#i` aqui é ajustar a animação.

A lista não é escrita à mão:
- os nomes vêm do `CLIPS` do gerador (`clipList` no Worker);
- as armas de cada clipe vêm dos atlas (`npc-data.json`);
- `src/tools/AnimCatalog.js` só dá o nome em português e a categoria.

Clipe novo sem entrada no catálogo aparece em **Outros**. O teste `animacoes` exige que essa categoria fique vazia.

## Lote "other": arrombar, revirar, furto e academia (dezembro/2026)

`pick`, `rummage`, `pickpocket`, `gym_curl`, `gym_bench` e `gym_squat` (w1, w2, w3) são escritos direto no **esqueleto adulto** (o que é
desenhado), como funções do tempo: uma amostragem só, a 30 ou 60 por segundo.

| Peça | Onde | O que faz |
|---|---|---|
| `LOT` | `NpcGenAnims.js` | duração e loop de cada clipe. O nº de quadros é inteiro a 30 e a 60. |
| `Config.art.char3d.clipFps` | `config.js` | 30 (padrão) ou 60 com `?clipfps=60` (o dobro de memória por clipe). |
| `exact` | clipe → `Char3D._pose` | não passa Catmull-Rom por cima: só a mistura linear pelo caminho mais curto. Os outros clipes seguem com `cubic`. |
| `lockFeet` | gerador | trava o pé na fase de apoio (`contactThreshold`), com rampa de 0,1 s (3 quadros a 30, 6 a 60). |
| `gripArm` | gerador | o **punho** exatamente no alvo, a mão alinhada à barra, cotovelo por polo estável, metade da torção no antebraço. |
| `gaze` | gerador | olhar no mundo (0 = nível): o pescoço desconta o que a pélvis e o peito giraram. |
| `bindWeight` | gerador | peso 0 → 1 da carteira ao sair do bolso da vítima e ao entrar no do ladrão. |
| `PROP_BIND` | gerador → `Char3DActor._carry` | na mistura entre clipes, a barra, a gazua e a carteira ficam na mão que está na tela. |

- `pick` é **arrombar fechadura** (carro, cofre, terminal), não pegar do chão. A ponta da gazua fica parada na fechadura.
- A gaiola de agachamento ficou mais estreita (postes a ±0,54 m): por dentro das anilhas. Antes as anilhas atravessavam os postes.
- `SQUAT.drawn` e `BENCH` foram ajustados pela malha GLB, que tem o braço mais curto e o tronco mais fino que o gerador.
- Os picos de cada repetição (0,42 · 0,5 · 0,55) são os de `Gym.EX.stick`. Mudou um, mude o outro.
- `NpcSheet.DUR` repete a duração de `pick`, `rummage` e `pickpocket`: é o relógio do jogo para esses clipes.

Medir: `node tools/asset_baker/clip_metrics.cjs [--fps=60] [--type=academia_f] [--clips=gym_squat:w2]`. Teste: `tests/139_lote_other.test.cjs`
(`SHOTS=<pasta>` grava uma foto por exercício).
