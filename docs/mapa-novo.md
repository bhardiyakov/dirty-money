# Mapa novo: avenidas no Centro, torres na Lagoa, bairros a oeste, cidade cheia

## O que mudou no mapa

| Lugar | Antes | Agora |
|---|---|---|
| Centro | grade de 42 u com praça em estrela e diagonais | avenidas norte-sul e transversais leste-oeste (`CityGrid.CENTRO`), quadras de 48–60 × 60–84 u, torres com loja no térreo |
| Vila Colosso | estádio e estacionamentos | quarteirões de prédios médios (5–11 andares), comércio e duas ou três praças |
| Lagoa da Prata | avenida e prédios esparsos | anéis e ruas radiais, torres residenciais (16–38 andares) |
| Jardim Palmeiras, Parque Industriário, Lago Azul, Vale das Acácias | fazendas e pântano | predinhos, casas geminadas e casas soltas: a altura cai de leste a oeste (`Suburbios.alt`) |

As três pontes, a Av. do Contorno, as rodovias, a favela e as serras ficaram onde estavam. As rotatórias que restam são as das cabeceiras das pontes.
Saíram `Maracana.js`, `Livestock.js`, `Plantations.js` e `RuralArt.js`; os vira-latas da favela continuam (`world/StreetDogs.js`) e chegaram aos bairros.

- `map/Suburbios.js`: a borda de cada bairro sai das vias que já existem; dentro, uma malha deformada (ou anéis, na Lagoa e nos ovais).
- `CityGrid._packLots`: os prédios dividem o vão livre em partes iguais (antes sobrava uma faixa vazia ao lado do maior).
- Teste: `tests/132_mapa_novo.test.cjs` (malha toda ligada, nenhum prédio na rua, alturas em queda).

## População por distrito e hora (`npc/Population.js`)

`StreetLife.density` diz como a cidade inteira se mexe (rush, almoço, madrugada, chuva). `Population` multiplica pelo tipo do lugar: o Centro ferve no
expediente e esvazia à noite; o comércio enche no almoço e no fim da tarde; a orla e a Lagoa, de manhã cedo e à noitinha; o bairro, na ida e na volta do trabalho.

- Pedestres: a meta na tela (`visTarget`), os extras do rush (`_extras`) e o anel onde quem ficou para trás reaparece.
- Trânsito: `_quota` diz quantos carros cabem rodando agora (os outros dormem fora da bolha, sem serem destruídos); acima do normal, `_rainCars` traz carros a mais.
- Bancos nas praças de contorno livre: `StreetIdle` senta gente neles.

## Desempenho

- **Oclusão** (`render/Occlusion.js`): um horizonte de prédios em 720 direções em volta do olho, só na CPU. O que está inteiro atrás dos prédios
  sai da lista de desenho. Tudo arredonda para o lado de desenhar; o teste 133 compara a mesma cena com e sem, pixel a pixel. `?oclusao=0` desliga.
- **IA fora da vista** (`Zones.tierSeen`): pedestre a mais de 22 m e carro a mais de 35 m do jogador, fora da câmera, pensam a cada poucos quadros.
- **Sombra curta**: carro, poste e placa só projetam sombra nos 60% de perto da janela (`Config.perf.smallShadowR`).
- O que já existia e continua: prédios e mobiliário em lotes por pedaço do mapa, instâncias para plantas, janelas e telhados, 5 níveis de detalhe,
  pool de pedestres e veículos, multidão num Worker.

### Antes e depois (preset Médio, 12h, média de 4 direções da câmera)

| Lugar | Malhas desenhadas | Mil triângulos | `_update` (ms, mediana) | Pedestres a 60 m |
|---|---|---|---|---|
| Centro | 213 → 151 | 592 → 433 | 4,3 → 5,5 | 6 → 55 |
| Lagoa | 175 → 145 | 752 → 665 | 3,9 → 5,8 | 10 → 40 |
| Oeste | 169 → 196 | 625 → 564 | 2,5 → 4,4 | 11 → 53 |

Medido em renderização por software, uma vez, com outros testes rodando: serve para comparar, não é FPS de placa de vídeo. O desenho ficou mais leve
no Centro e na Lagoa; no oeste há mais malhas (eram fazendas). A CPU da simulação subiu 1 a 2 ms por causa de 4 a 9 vezes mais gente por perto.
Pedestre escondido atrás de um prédio não conta na meta da tela (`Occlusion.point`).
