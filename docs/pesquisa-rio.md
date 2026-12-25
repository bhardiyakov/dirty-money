# O Rio de Janeiro como referência

O pedido: pesquisar na internet jogos, mapas e texturas; acabar com asfaltos e calçadas uns por cima dos outros; usar o trânsito e a estética do
Rio como referência principal de ruas, comércio e prédios. Este documento junta o que foi consultado, o que se viu e onde isso entrou no jogo. As
partes grandes têm documento próprio: [malha viária](atlas-viario.md), [trânsito](transito-rio.md), [relevo e quedas](quedas.md) e
[cor](filtro-rio.md).

## 1. O que foi usado, e com que licença

| fonte | para quê | o que entrou no jogo |
| --- | --- | --- |
| 220 fotos de rua do Rio, [OpenStreetView-5M](https://huggingface.co/datasets/osv5m/osv5m) (Mapillary, CC BY-SA 4.0) | olhar e **medir cores** | nenhuma foto; só números |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL) | medidas da malha de nove áreas do Rio | só números (mão única, cruzamentos, faixas) |
| Google Maps | só para olhar, como qualquer pessoa: as imagens têm direito autoral e os termos não deixam copiar | nada |
| [Poly Haven](https://polyhaven.com) e [ambientCG](https://ambientcg.com) (CC0, domínio público) | areia, terra, grama, rocha, folhas soltas | sim: lista em `assets/textures/*/CREDITS.md` |
| pisos do Rio (pedra portuguesa, ondas, paralelepípedo, granito, asfalto…) | não havia versão livre e fiel | feitos por programa, sem foto: `tools/paving` |

O que não deu: o site da prefeitura recusa leitura automática (só li o que os buscadores mostram dos livretos), e bancos de fotos como Pexels e
Pixabay também. Nada disso foi contornado.

## 2. Por que o chão estava confuso, e o conserto

Cada quadra era desenhada por cima das ruas em volta: a calçada invadia o asfalto, a faixa de pedestre caía em cima de outra, e ruas paralelas
muito juntas viravam uma pilha. Agora existe **um plano só**: as ruas saem do atlas, a quadra é o que sobra entre elas, e a pintura é uma camada à
parte. É o caminho de quem faz jogo de cidade: em [Police Simulator](https://80.lv/articles/creating-an-open-world-environment-in-police-simulator-patrol-officers/)
o mesmo gerador produz pista, calçada, meio-fio e o grafo do trânsito, cada cruzamento tem a forma dele, e o desgaste vem depois, por cima; o
[MetaRoad](https://unrealdrive.readthedocs.io/en/latest/ProcedureGenerationTool.html), da Unreal, também separa pista, calçada, meio-fio e pintura.

Varredura do mapa inteiro a cada meio metro (`tests/145_chao_plano.test.cjs`):

| defeito | antes | depois |
| --- | --- | --- |
| calçada em cima da pista | 756 | 112 (só as pontas arredondadas, escondidas sob o meio-fio) |
| faixa de pedestre sobre outra | 33 | 0 |
| faixa de pedestre fora da pista | 393 | 1 |
| buracos no chão | 1 409 | 42 |

## 3. O que se vê no Rio e como ficou

**Ruas**

- Asfalto cinza gasto, com remendos e trincas, o mesmo em toda a rua; tracejado branco entre faixas de mesmo sentido, amarelo só no eixo de rua de
  mão dupla, faixa azul no corredor de ônibus. → Um asfalto só, com o desgaste das rodas em cada faixa; pintura no padrão do
  [manual do Contran](https://www.gov.br/transportes/pt-br/pt-br/assuntos/transito/arquivos-senatran/educacao/publicacoes/manual_vol_iv_2.pdf).
- Mão única em quase tudo na Zona Sul e no Centro (71% a 95% das ruas, no OpenStreetMap), aos pares; avenida de pista dupla é exceção.
  → `docs/atlas-viario.md`.
- Paralelepípedo em becos, ladeiras, vilas e no Centro antigo. → Vinte trechos (`RoadAtlas.SETTS`).
- Na rodovia, a terra do acostamento avança sobre a beira do asfalto e rareia, sem linha reta. → A terra e a pista têm os mesmos pontos
  (`WorldBuilder._verge`): no morro, uma nunca passa por baixo da outra (antes, em 18% da beira).

**Calçadas**

- Pedra portuguesa branca com desenho escuro no Centro e na Zona Sul (ondas em Copacabana, outro desenho em Ipanema); placas de cimento no
  subúrbio; meio-fio claro e estreito, de granito. → O piso da quadra vem do bairro: `CityGrid`, `WorldBuilder`.
- O livreto [Calçadas Cariocas](https://desenvolvimentourbano.prefeitura.rio/wp-content/uploads/sites/52/2026/05/Livreto-Calcadas-Cariocas.2026.pdf)
  separa a faixa de serviço (no mínimo 1 m, junto ao meio-fio: postes, árvores, lixeiras) da faixa livre de quem anda. → A orla tem faixa de
  serviço de 1,2 m, depois a ciclovia, depois o calçadão; canteiros de árvore quadrados e fora do caminho.

**Prédios**

- Paredões contínuos de 10 a 12 andares, bege e branco, com colunas de varandas e o térreo recuado; caixas de ar-condicionado; sobrados antigos
  de cor apagada; pichação. Fachada de vidro é coisa de poucos quarteirões do Centro. → A mistura de prédios por bairro (`CityGrid`, `Walls3D`): lotes
  encostados, orla com varandas, menos tijolo aparente e menos vidro escuro.
- Em volta da Lagoa, quase tudo branco, creme ou areia, com um prédio escuro em vinte. → As torres do anel (`lux0`–`lux3`) eram de vidro escuro do
  piso ao teto. Agora têm parede clara: varanda corrida com mureta ou com guarda-corpo de vidro, pastilha e pedra com janelas e colunas de
  varandas. De longe, a mureta da varanda também conta: a janela cobre de 34 a 37% da parede, e não 76%.
- Casas de telha de barro nos bairros baixos. A telha nova é laranja; com alguns anos de sol, chuva e líquen, não é mais. → As casas baixas do
  jogo têm telhado de quatro águas com [telha fotografada](https://polyhaven.com/a/roof_09) (CC0) em cinco tons gastos, no lugar do laranja liso.
- De cima, a cidade é um tabuleiro de lajes gastas, nenhuma igual à outra: concreto manchado de chuva, manta com face de alumínio, manta preta,
  piso de barro; caixa-d'água azul ou de fibrocimento em cima de quase todas. → `Roofs3D.toneOf` sorteia o acabamento pelo lugar do prédio, o mesmo
  de perto e de longe. A cornija é um anel em volta do prédio: a placa inteira de antes tampava a telha de 395 sobrados e piscava com a laje dos outros.
- Mureta baixa com gradil de ferro na frente dos prédios que têm recuo. → As grades de quintal, que eram caixas maciças; e só onde há quintal.
- A cor das paredes: metade das fotos fica abaixo de C 0,021 (quase cinza) e só um décimo passa de 0,055. → As tintas das fachadas foram trocadas
  por essa faixa.

**Comércio e rua**

- Loja aberta para a calçada, com fundo visível; marquise de concreto corrida nos prédios velhos e toldo de lona; letreiro ocupando a testeira.
  → `Shops3D`: vão aberto com o interior em profundidade, marquises, toldos e letreiros no estilo de cada ramo. As marcas são inventadas.
- Fiação aérea embolada nos postes dos bairros. A rede enterrada passa "pelo Centro do Rio e toda a parte litorânea (…) até atingir a área da
  Barra" ([nota da Light na Câmara dos Deputados, 2011](https://www2.camara.leg.br/atividade-legislativa/comissoes/comissoes-permanentes/cme/apresentacoes-em-eventos/anos-anteriores/2011/08-06-2011-discussao-sobre-a-situacao-em-que-se-encontra-a-rede-subterranea-da-light-s.a/nt-08jun2011));
  a nota não diz que todas as ruas de lá são assim. → `StreetDetail._powerLines`: fios nas ruas residenciais, industriais e do porto, nas favelas
  e nas estradas de terra; Centro e orla sem fios.
- Quiosques e postos de salva-vidas na orla, guarda-sóis desbotados, pontos de ônibus, bancos. → `StreetFurniture`.
- Amendoeira, oiti, mangueira e palmeira; copas que se fecham sobre a rua, verde escuro e puxado para o oliva. → `Trees3D`, `Foliage`: galhos com
  folhas recortadas, montados com folhas fotografadas (CC0), e as cores das copas medidas nas fotos (L 0,42, C 0,035, matiz 127°). O miolo da copa também é de
  galhos, na sombra (`PARTS.inside`).
- Posto de gasolina: toda unidade fica numa rua por onde os carros entram e saem, e o totem de preços é posto de lado para a rua, como os de
  verdade, para quem dirige ler de longe. → `CityGrid._pickStations`, `CityGrid.stationPlan`, `GasStation`.

**Morros**

- Granito cinza quase nu nas faces a pique, mata nas encostas, favela subindo por vielas e escadas. → Relevo calculado de novo, com a rocha tirada de
  um [paredão fotografado](https://polyhaven.com/a/marble_cliff_05) (CC0); estradas que sobem de verdade. `docs/quedas.md`.

## 4. Jogos de referência

- **GTA V**, pelo estudo quadro a quadro de Adrian Courrèges ([1](https://www.adriancourreges.com/blog/2015/11/02/gta-v-graphics-study/),
  [2](https://www.adriancourreges.com/blog/2015/11/02/gta-v-graphics-study-part-2/)): o mapa de longe em malhas simplificadas, e a correção de cor
  como último passo do quadro. O filtro do jogo segue isso: mora na última passada, não em cada textura.
- **Max Payne 3** (São Paulo): a Rockstar mandou a equipe várias vezes ao Brasil fotografar ruas, favelas, polícia e vida noturna
  ([Kotaku](https://kotaku.com/max-payne-3-developers-learned-all-about-brazil-5788563),
  [GamesRadar](https://gamesradar.com/rockstar-highlights-max-payne-3s-real-world-inspirations)). A lição: o lugar convence pelo comum (muro, fio,
  portão, calçada), não pelo cartão-postal.
- **Forza Motorsport 6** (circuito de rua no Rio): as ruas foram medidas a laser
  ([Windows Central](https://windowscentral.com/forza-motorsport-6-preview)). Sem laser, aqui a medida veio do OpenStreetMap.
- **Police Simulator: Patrol Officers**: o gerador de ruas citado acima.

## 5. O que continua diferente do Rio

- As calçadas têm 4 m em toda a cidade; no Rio variam muito, e no subúrbio são mais estreitas.
- O desenho das ruas é inventado: tem as proporções do Rio (mão única, cruzamentos, distância entre esquinas), não o mapa dele.

## Fontes

Ruas e regras: [CTB, Lei 9.503/1997](https://www.planalto.gov.br/ccivil_03/leis/l9503compilado.htm) ·
[Contran, sinalização horizontal](https://www.gov.br/transportes/pt-br/pt-br/assuntos/transito/arquivos-senatran/educacao/publicacoes/manual_vol_iv_2.pdf) ·
[larguras de faixa no Rio, ANTAC](https://eventos.antac.org.br/index.php/singeurb/article/download/3319/4329/15800) ·
[OpenStreetMap](https://www.openstreetmap.org/copyright) ·
[corredores BRS do Centro, 2026](https://diariodotransporte.com.br/2026/08/31/prefeitura-do-rio-de-janeiro-regulamenta-faixas-e-onibus-nos-corredores-centro-estacio-e-estacio-castelo-veja-todas-as-vias-e-regras/) ·
[Av. N. S. de Copacabana sem estacionamento de dia, 2026](https://diariodorio.com/rio-de-janeiro/2026/11/13/prefeitura-proibe-estacionamento-durante-o-dia-em-toda-a-avenida-nossa-senhora-de-copacabana.html)

Calçadas: [Livreto Calçadas Cariocas, 2026](https://desenvolvimentourbano.prefeitura.rio/wp-content/uploads/sites/52/2026/05/Livreto-Calcadas-Cariocas.2026.pdf) ·
[o calçadão de Copacabana, Diário do Rio](https://diariodorio.com/curiosidade-carioca-o-calado-de-copacabana/) ·
[calçada portuguesa, Wikipedia](https://en.wikipedia.org/wiki/Portuguese_pavement)

Luz e cor: [525 mil luminárias de LED](https://en.prefeitura.rio/cidade/rio-alcanca-525-mil-luminarias-de-led-com-o-programa-luz-maravilha/) ·
[OpenStreetView-5M](https://huggingface.co/datasets/osv5m/osv5m)

Jogos: as da seção 4.
