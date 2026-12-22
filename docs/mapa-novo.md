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
