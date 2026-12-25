# A cor do jogo pelas fotos do Rio

O pedido: *"a estética do game está muito colorida; analise fotos na internet do Rio de Janeiro e implemente um filtro de imagem para
tornar o jogo mais realista possível, dadas as limitações tecnológicas e de hardware"*.

O filtro mora na passada final que o jogo já tinha (`luzCor`, `src/render/Lighting.js` + `src/gfx/FilmPost.ts`): nenhuma passada nova,
nenhuma leitura de textura a mais, em todos os níveis gráficos e no celular. O que era colorido **na origem** (céu, mar, amanhecer, pôr do
sol, postes) foi corrigido na origem.

Para comparar: **Ajustes › Gráficos avançados › Cor de foto** (na hora) ou `?filtro=0` na URL.

## 1. As fotos

220 fotos de rua do Rio do conjunto [OpenStreetView-5M](https://huggingface.co/datasets/osv5m/osv5m) (Mapillary, CC BY-SA 4.0). Elas foram só
**medidas**: nenhuma foto, nem pedaço de foto, entra no jogo. 199 são de dia: 99 com céu azul e 100 com céu branco.

Tudo é medido em OKLab (L = claridade de 0 a 1, C = quanto de cor, 0 = cinza), com a foto reduzida a 480 px, sem a faixa de baixo (capô do
carro de quem fotografou). A cor do céu é medida à parte, para não esconder a do resto.

**O que não é céu, com sol** (mediana das fotos × mediana de nove ruas do jogo às 11 h):

| | fotos do Rio | jogo antes | jogo agora |
| --- | --- | --- | --- |
| claridade, 10% mais escuros | 0,267 | 0,273 | 0,269 |
| claridade, meio | 0,451 | 0,454 | 0,448 |
| claridade, 10% mais claros | 0,739 | 0,793 | 0,795 |
| cor, 25% mais coloridos | 0,030 | 0,035 | 0,023 |
| cor, 10% mais coloridos | **0,044** | 0,065 | **0,046** |
| cor, 5% mais coloridos | **0,053** | 0,078 | **0,053** |
| cor, 1% mais coloridos | 0,072 | 0,097 | 0,065 |
| cor do verde (copas e grama) | 0,031 | 0,055 | 0,042 |
| matiz dos azulados (a sombra num muro branco) | 241° | 256° (lilás) | 247° |

A luz já estava certa; o excesso era só de cor, e só nas cores fortes. Baixar a saturação de tudo por igual deixaria a rua de concreto: por
isso o filtro tira mais de quem tem mais.

**O céu** das fotos é quase o mesmo de cima a baixo: RGB 0,53/0,68/0,82 (L 0,74, C 0,062). O do jogo era 0,46/0,60/0,80 e bem mais escuro no
alto; agora é 0,57/0,70/0,82 (L 0,75, C 0,058).

**Céu nublado** (as 100 fotos de céu branco, com as de céu encoberto): cor média 0,019 nas fotos, 0,017 no jogo; os 10% mais coloridos, 0,038 e
0,044.

## 2. O que a passada faz com cada pixel

Na ordem, depois da curva de filme (`FilmPost.GLSL_PHOTO`; a mesma conta em WGSL para o WebGPU):

1. **`balance`** — o último acerto do branco: 1,5% a menos de vermelho. O resto do acerto está na cor do sol e do céu (seção 3).
2. **`cut`** — o canal que passa dos outros dois devolve uma parte: na prática, o verde da folha (0,30).
3. **`fill`** — o canal que falta volta em parte: areia, muro creme e reboco perdem o amarelo sem escurecer; o verde puxa para o oliva.
4. **`squeeze`** — quanto mais forte a cor, mais ela cede: `1 ÷ (1 + força × distância entre os canais)`. Acima de 0,45 ela é solta de novo aos
   poucos: luz de freio, semáforo, letreiro e táxi continuam vivos, como numa foto.
5. O contraste, o tom da hora, o ombro do branco e a vinheta de antes, mais leves (uma câmera de celular quase não tem vinheta).
6. Um pontilhado fixo de 1/255 no fim, contra faixas no céu. Não é granulado animado: nada pisca.

Os números estão em `Config.light.photo`. Saíram de uma busca numérica: a nota de cada tentativa era a distância até as fotos mais a de uma lista
de 25 materiais (calçada, asfalto, areia, copa, pele clara e escura, táxi, ônibus azul, semáforo, luz de freio…) que não podiam estragar. Depois
foram arredondados e simplificados à mão, conferindo de novo com as fotos e com o jogo.

De noite vale a metade (`night: 0.5`): a cor que existe é a das lâmpadas.

## 3. O que mudou na origem

- **Céu** (`SkyDome.fromDay`): o azul do alto às 12 h de `0,17/0,38/0,78` para `0,30/0,58/0,92` antes da passada; o tempo limpo tem um pouco mais
  de nuvem (cobertura 0,12 → 0,20, ainda sem tirar o sol).
- **Luz do sol e do céu** (`Config.light.skyParams`): o sol do meio-dia era morno demais nas pedras portuguesas e na areia, e a luz do céu tinha
  matiz 262°, que é violeta: todo muro branco na sombra ficava lilás. Agora ela tem matiz 240°, a do céu das fotos, com a mesma claridade.
- **Mar e lagoa** (`Config.sea3d.optics`, `SEA_STATE.look`, `WaterPlugin`): de turquesa para o verde-azulado das fotos. Depois da passada, o fundo
  dá 0,22/0,35/0,43 e o raso 0,32/0,49/0,50. As duas cores do estado do mar vinham do laboratório (`#0b2f42`, `#1f5a66`); as de agora são
  `#14303f` e `#2b5560`. Colar um JSON novo do laboratório volta a valer o que estiver nele.
- **Amanhecer e entardecer** (`DayNight.KEYS`, `Config.light.gradeHours`): o céu era violeta e o chão laranja; agora céu de ardósia e sol baixo
  dourado. As **estrelas** apareciam às 17h30, com o céu ainda claro: só surgem quando está escuro.
- **Noite, 6 h e 18 h**: a luz ambiente dessas horas tinha o mesmo violeta; ficou cinza-azulada. E a **lâmpada dos postes** é LED branco em 9 de cada 10, como no Rio de hoje: a prefeitura
  já trocou 525 mil luminárias pelo programa Luz Maravilha, favelas inteiras incluídas (Penha, Alemão). O laranja do vapor de sódio sobrou na
  zona industrial, no porto, nos morros e no campo.

## 4. Aproximações declaradas

- Não há foto **de noite nem de crepúsculo** no conjunto: essas horas foram acertadas por coerência física (sol baixo morno, sombra neutra, céu
  que escurece do azul para a ardósia), não por medida.
- Nenhuma fonte consultada informa a **temperatura de cor** dos LEDs do Rio: o jogo mistura branco frio e branco quente, como já fazia no Centro.
- As fotos são de celulares e câmeras de painel, cada uma com o seu processamento. O alvo é a mediana delas, não uma câmera calibrada.
- O jogo continua um pouco mais claro que as fotos no alto (0,795 × 0,739): as calçadas de pedra portuguesa ocupam mais da tela a pé do que da
  janela de um carro.

## 5. Custo

A conta a mais é de umas vinte somas e multiplicações por pixel, sem desvio nem textura. `node tests/glsl_bench.cjs <versão antiga>` mede a passada
inteira contra uma versão anterior: na placa **simulada** dos testes (SwiftShader, 1280×720) ela foi de 53,8 para 63,5 ms, 18% a mais nessa
passada só. Ali tudo é feito pelo processador: o que vale é a proporção, não os milissegundos.

Teste: `node tests/run.cjs filtro_rio` (lê os pixels que saem da passada: cinza, sombra, copa, mar, pele e luz de freio; o menu; o céu das
horas; os postes).

## Fontes

- [OpenStreetView-5M](https://huggingface.co/datasets/osv5m/osv5m) (CC BY-SA 4.0) e o [artigo](https://arxiv.org/abs/2404.18873v1) que o descreve.
- [Prefeitura do Rio: 525 mil luminárias de LED com o Luz Maravilha](https://en.prefeitura.rio/cidade/rio-alcanca-525-mil-luminarias-de-led-com-o-programa-luz-maravilha/) ·
  [Diário do Rio](https://diariodorio.com/luz-maravilha-moderniza-525-mil-pontos-de-iluminacao-publica-no-rio/) ·
  [Complexo da Penha 100% LED](https://en.prefeitura.rio/rioluz/luz-maravilha-conclui-iluminacao-100-led-no-complexo-da-penha/)
- Como um jogo de rua monta a passada final: [GTA V Graphics Study](https://www.adriancourreges.com/blog/2015/11/02/gta-v-graphics-study/) e a
  [parte 2](https://www.adriancourreges.com/blog/2015/11/02/gta-v-graphics-study-part-2/), de Adrian Courrèges.
