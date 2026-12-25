# Atlas viário 3×2 no padrão do Rio

O mapa do jogo vira seis setores (`tile_0_0` a `tile_1_2`) com um contrato de dados: grafo, conectores de borda, seções transversais e um
validador que recusa o atlas quando uma regra quebra. As ruas saem de um projeto escrito em `tools/road_atlas/design/`; tudo o mais é gerado.

**Base usada.** As imagens citadas no pedido não chegaram à conversa. O atlas foi feito sobre o mapa real do jogo (versão `e0b07d33`): o
diagnóstico abaixo mede o plano de ruas dessa versão, não as imagens.

```
node tools/road_atlas/build.ts            compila, valida e grava JSON, prévias e as tabelas deste documento
node tools/road_atlas/build.ts --check    só confere (falha se algo estiver velho ou se uma regra quebrar)
```

Grade: origem (−1420, −1133), setores de 850 × 1250 m, bordas em x = −570, x = 280 e z = 117. 1 m = 1 unidade do jogo, x para leste, z para norte.

## 1. Diagnóstico por setor

"Antes" é a medição do plano de ruas da versão `e0b07d33`; "depois" é o atlas. Curva = giro acima de 12° em 18 m sob a faixa de pedestres;
encontro agudo = duas pernas a menos de 45°; encosta = terreno acima de 14 m.

| setor | defeitos medidos (antes) | solução carioca aplicada (depois) |
|---|---|---|
| `tile_0_0` serra, aeroporto, autódromo | 21 cruzamentos em nível direto na rodovia; 11 encontros agudos; 1,1 km de rodovia e 1,0 km de estrada em encosta sem hierarquia | rodovias de pista simples com acostamento e curvas suavizadas (raio mínimo de 43 m), como a Grajaú–Jacarepaguá; 11 entroncamentos, todos de três pernas; ruas de encosta com ponta em praça de retorno; nenhuma pista dupla |
| `tile_0_1` Zona Norte | 4,8 km de pista dupla em 16,1 km (30%): as quatro avenidas leste–oeste, o Contorno e a diagonal da Via Expressa; 51 X; 13 travessias em curva e 25 a menos de 12 m de outra | três binários no padrão da Tijuca: Andrade (O) × Mem de Castro (L), Rio Claro (O) × Rodrigues Pinto (L), Monte Sereno (S) × Evaristo Soares (N); diagonal eliminada; Contorno vira coletora ao pé do morro; ladeiras sem saída |
| `tile_0_2` canal e norte da ilha | Litorânea (1,9 km) e Estrada do Almirante (0,8 km) duplas; 17 X; ponte caindo dentro de um cruzamento em X; 12 travessias em curva | Litorânea em pista simples, como a orla da Ilha do Governador; binário Estrada do Almirante (N, 3 faixas) × R. Formosa (S, 2 faixas); Ponte Norte termina em rotatória recuada da água |
| `tile_1_0` subúrbios do oeste | malha deformada de 12,5 km com 53 X; 41 cruzamentos em nível na rodovia; 69 travessias sobre rodovia e 33 em curva; 0,45 km de rua de quadra em encosta | corredor de BRT na Av. dos Lagos, como o TransOeste; parques ovais como rotatórias alongadas; poucas coletoras e ruas sem saída com praça de retorno; nenhum X |
| `tile_1_1` Centro, Zona Sul, Lagoa | grade de quadras de ~60 m com 114 X em 284 cruzamentos; 5,7 km de pista dupla; 60 travessias sobre rodovia, 29 em curva e 53 a menos de 12 m de outra; 15 encontros agudos | Av. Presidente Vidal com faixa de ônibus, como a Presidente Vargas; binários no Centro (Rio Branco/Primeiro de Março) e na praia: N. S. da Costa (L, 3 faixas) × Barata Ramos (O, 3 faixas), com transversais alternadas; orla com canteiro, ciclovia e calçadão; elevado entre duas pistas do Contorno, como o Paulo de Frontin; Via Expressa da Lagoa com agulhas e marginais |
| `tile_1_2` canal e sul da ilha | 3,5 km de pista dupla em 11,3 km; 20 X; 18 travessias em curva; pontes do Centro e do Sul em cruzamento comum | mesmas regras do norte da ilha; duas rotatórias de cabeceira; ruas locais em T, defasadas dos dois lados do binário |

<!-- atlas:medidas -->
| setor | km | mão única | pista dupla | km de pista única por km de dupla | cruzamentos | em X | travessias |
|---|---|---|---|---|---|---|---|
| `atlas` | 58,6 | 39,7% | 12,1% | 7,3 | 446 | 9,6% | 373 |
| `tile_0_0` | 4,2 | 0% | 0% | sem pista dupla | 11 | 0% | 0 |
| `tile_0_1` | 11,3 | 58,9% | 9% | 10,1 | 90 | 16,7% | 119 |
| `tile_0_2` | 6,8 | 30,8% | 3% | 32,5 | 57 | 1,8% | 13 |
| `tile_1_0` | 8,8 | 22% | 7,3% | 12,7 | 55 | 0% | 42 |
| `tile_1_1` | 19,3 | 51,9% | 24,9% | 3 | 161 | 15,5% | 178 |
| `tile_1_2` | 8,1 | 31,1% | 4,7% | 20,1 | 72 | 2,8% | 21 |
<!-- /atlas:medidas -->

Antes, no mapa inteiro: 87,2 km de vias com 17,5 km de pista dupla, 849 cruzamentos (260 em X) e 2 544 faixas de pedestres.

Conflito com a água não foi encontrado nem antes nem depois: só as três pontes passam sobre o canal.

## 2. Matriz de sockets

Cada par aparece uma vez, com o valor dos dois lados. A coluna `direction` mostra o par invertido: o que sai de um setor entra no outro.

<!-- atlas:sockets -->
| conector | par | via | `roadClass` | `lanes` | `direction` | `median` | posição |
|---|---|---|---|---|---|---|---|
| `tile_0_0.S.1` | `tile_1_0.N.1` | Rodovia do Oeste | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | x = -1217,7 = -1217,7 |
| `tile_0_0.L.1` | `tile_0_1.O.1` | Rodovia Central | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | z = 194,6 = 194,6 |
| `tile_0_0.L.2` | `tile_0_1.O.2` | Rua do Valão | `local` = `local` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | z = 348,1 = 348,1 |
| `tile_0_0.L.3` | `tile_0_1.O.3` | Estrada do Morro | `local` = `local` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | z = 544,9 = 544,9 |
| `tile_0_0.L.4` | `tile_0_1.O.4` | Rua da Caixa d'Água | `local` = `local` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | z = 648,3 = 648,3 |
| `tile_0_0.L.5` | `tile_0_1.O.5` | Rodovia do Norte | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | z = 888,8 = 888,8 |
| `tile_0_1.S.1` | `tile_1_1.N.1` | Via Expressa da Lagoa | `expressway` = `expressway` | 4 = 4 | BIDIR. ↔ BIDIR. | `jersey_barrier` = `jersey_barrier` | x = -535 = -535 |
| `tile_0_1.S.2` | `tile_1_1.N.2` | R. do Colosso | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | x = -430,6 = -430,6 |
| `tile_0_1.S.3` | `tile_1_1.N.3` | Av. do Contorno | `binary_oneway` = `binary_oneway` | 2 = 2 | OUT ↔ IN | `none` = `none` | x = -282 = -282 |
| `tile_0_1.S.4` | `tile_1_1.N.4` | Av. do Contorno | `binary_oneway` = `binary_oneway` | 2 = 2 | IN ↔ OUT | `none` = `none` | x = -252 = -252 |
| `tile_0_1.S.5` | `tile_1_1.N.5` | R. Frei Caetano | `binary_oneway` = `binary_oneway` | 2 = 2 | OUT ↔ IN | `none` = `none` | x = -198 = -198 |
| `tile_0_1.S.6` | `tile_1_1.N.6` | R. do Lavrador | `binary_oneway` = `binary_oneway` | 2 = 2 | IN ↔ OUT | `none` = `none` | x = -120 = -120 |
| `tile_0_1.S.7` | `tile_1_1.N.7` | Av. Barão do Rio Negro | `binary_oneway` = `binary_oneway` | 3 = 3 | OUT ↔ IN | `none` = `none` | x = 0 = 0 |
| `tile_0_1.S.8` | `tile_1_1.N.8` | R. Sete de Março | `binary_oneway` = `binary_oneway` | 3 = 3 | IN ↔ OUT | `none` = `none` | x = 108 = 108 |
| `tile_0_1.S.9` | `tile_1_1.N.9` | Av. Beira-Mar | `coastal_arterial` = `coastal_arterial` | 4 = 4 | BIDIR. ↔ BIDIR. | `planted_median` = `planted_median` | x = 168 = 168 |
| `tile_0_1.L.1` | `tile_0_2.O.1` | Ponte Norte | `bridge_approach` = `bridge_approach` | 4 = 4 | BIDIR. ↔ BIDIR. | `jersey_barrier` = `jersey_barrier` | z = 714 = 714 |
| `tile_0_2.S.1` | `tile_1_2.N.1` | Av. Litorânea | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | x = 425,4 = 425,4 |
| `tile_0_2.S.2` | `tile_1_2.N.2` | R. Haroldo Lopes | `local` = `local` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | x = 525,5 = 525,5 |
| `tile_0_2.S.3` | `tile_1_2.N.3` | Estrada do Almirante | `binary_oneway` = `binary_oneway` | 3 = 3 | IN ↔ OUT | `none` = `none` | x = 588,5 = 588,5 |
| `tile_0_2.S.4` | `tile_1_2.N.4` | R. Formosa | `binary_oneway` = `binary_oneway` | 2 = 2 | OUT ↔ IN | `none` = `none` | x = 652,1 = 652,1 |
| `tile_0_2.S.5` | `tile_1_2.N.5` | Av. Litorânea | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | x = 741,7 = 741,7 |
| `tile_1_0.L.1` | `tile_1_1.O.1` | Rodovia do Sul | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | z = -846,4 = -846,4 |
| `tile_1_0.L.2` | `tile_1_1.O.2` | Av. dos Jatobás | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | z = -541,7 = -541,7 |
| `tile_1_0.L.3` | `tile_1_1.O.3` | Av. dos Lagos | `coastal_arterial` = `coastal_arterial` | 4 = 4 | BIDIR. ↔ BIDIR. | `planted_median` = `planted_median` | z = -250,2 = -250,2 |
| `tile_1_0.L.4` | `tile_1_1.O.4` | R. Industrial | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | z = -140,6 = -140,6 |
| `tile_1_0.L.5` | `tile_1_1.O.5` | Av. do Aeroporto | `collector` = `collector` | 2 = 2 | BIDIR. ↔ BIDIR. | `none` = `none` | z = -22,6 = -22,6 |
| `tile_1_1.L.1` | `tile_1_2.O.1` | Ponte do Sul | `bridge_approach` = `bridge_approach` | 4 = 4 | BIDIR. ↔ BIDIR. | `jersey_barrier` = `jersey_barrier` | z = -630 = -630 |
| `tile_1_1.L.2` | `tile_1_2.O.2` | Ponte do Centro | `bridge_approach` = `bridge_approach` | 4 = 4 | BIDIR. ↔ BIDIR. | `jersey_barrier` = `jersey_barrier` | z = 0 = 0 |
<!-- /atlas:sockets -->

**Prova.** Para cada fronteira entre os setores A e B, seja S(A, B) o conjunto dos conectores de A nessa fronteira, cada um escrito como
(posição, `roadClass`, `lanes`, `widthM`, `median`, `speedLimitKmh`, `direction`). Seja inv() a função que troca `IN` por `OUT`, `OUT` por `IN` e
mantém `BIDIRECTIONAL`. O contrato exige S(A, B) = inv(S(B, A)) e uma função `mate` que é bijeção e involução: mate(mate(s)) = s. O validador
confere as duas coisas conector por conector, confere que o nó está sobre a linha da borda e que o conector descreve a própria aresta, e a
regra `borders` garante que nenhuma transição de classe, cruzamento ou travessia fica a menos de 12 m da borda.

O JSON dos conectores está em `tools/road_atlas/atlas.json`, campo `tiles[].sockets`.

## 3. Grafo viário

`tools/road_atlas/atlas.json`, esquema `dirty-money/road-atlas@1`, tipado em `tools/road_atlas/types.ts`.

<!-- atlas:contagem -->
| `tiles` | `nodes` | `edges` | `intersections` | `turnRestrictions` | `uTurns` | `roundabouts` | `ramps` | `pedestrianCrossings` | `crossSections` |
|---|---|---|---|---|---|---|---|---|---|
| 6 | 565 | 764 | 446 | 52 | 90 | 13 | 10 | 373 | 19 |
<!-- /atlas:contagem -->

- **Classes.** O contrato pedido não tem classe para arterial interna. O eixo central e o BRT usam `coastal_arterial`, e `ctbClass` guarda a classe do CTB (`arterial`).
- **Rodovia de pista simples** usa `collector` com `paved_shoulder`, sinalizada a 60 km/h (CTB, art. 61, § 2º).
- **Estrada de terra** fica fora: no Anexo I do CTB, "estrada" é a via rural não pavimentada. Onde o asfalto termina e segue a terra, o nó é `dead_end`.
- **Fim da via expressa.** O Anexo I não admite interseção em nível em via de trânsito rápido. Os últimos metros antes de cada rotatória têm `ctbClass: arterial` e 50 km/h.
- **Retorno.** O padrão do atlas é `prohibited_unless_listed`: só vale nos `uTurns` listados (agulha de canteiro, rotatória, contorno de quadra, rua sem saída).
- **Seções transversais.** `crossSections` descreve cada tipo de via faixa por faixa, da esquerda para a direita. Na orla e na Lagoa a água fica à esquerda do traçado.

![Seções transversais](atlas-viario/secoes.svg)

## 4. Validador

`tools/road_atlas/validate.ts` lê só o JSON e mede tudo de novo (não importa o compilador). Sai com código 1 quando uma regra quebra.

<!-- atlas:auditoria -->
| regra | o que garante | verificações | falhas |
|---|---|---|---|
| `contract` | Contrato: ids únicos, referências existentes, geometria presa aos nós | 6321 | 0 |
| `sections` | Seção transversal: faixas, canteiro, baias, ciclovia e calçadas somam a largura da via | 6284 | 0 |
| `sockets` | Compatibilidade de sockets: 100% das bordas compartilhadas batem | 472 | 0 |
| `borders` | Transição de classe, cruzamento e travessia ficam dentro do setor, nunca na borda | 882 | 0 |
| `medians` | Zero pista dupla injustificada | 2294 | 0 |
| `grid` | Zero grade excessiva: poucos X, todo X estrutural com semáforo | 1785 | 0 |
| `angles` | Interseções canalizadas: sem encontro em ângulo agudo fora de agulha | 881 | 0 |
| `ramps` | Via expressa: entradas e saídas só por agulha, sem conversão a 90 graus | 53 | 0 |
| `roundabouts` | Rotatórias: anel anti-horário fechado, nada corta o anel | 9369 | 0 |
| `bridges` | Zero conflito de ponte: cabeceira em via de distribuição, com espaço de manobra | 22 | 0 |
| `crossings` | Zero faixa de pedestre inválida | 9667 | 0 |
| `speeds` | Velocidades do CTB (art. 61); acima da padrão só rodovia de pista simples com acostamento | 1528 | 0 |
| `returns` | Retornos: agulha só em canteiro, laço de quadra dirigível | 140 | 0 |
| `flow` | Zero gargalo: toda entrada chega a uma saída; nenhum trecho sem volta | 1224 | 0 |
<!-- /atlas:auditoria -->

`tests/143_atlas_viario.test.cjs` roda o validador e depois estraga o atlas de propósito (muda faixas de um conector, põe travessia numa
agulha, tira uma aresta, dá canteiro a uma rua local, inverte uma mão): cada estrago tem de ser recusado pela regra certa.

## 5. Prévia

`tools/road_atlas/render.ts` desenha o atlas em SVG: cor por classe, setas de sentido, narizes de agulha, ilhas de rotatória, semáforos,
travessias e conectores de borda.

```
node tools/road_atlas/render.ts tools/road_atlas/atlas.json atlas.svg --terrain tools/road_atlas/terrain.json
node tools/road_atlas/render.ts tools/road_atlas/atlas.json setor.svg --terrain tools/road_atlas/terrain.json --tile tile_1_1 --labels
node tools/road_atlas/render.ts tools/road_atlas/atlas.json secoes.svg --sections
```

`terrain.json` é uma grade de 8 m tirada do relevo do jogo (água, plano, encosta acima de 5, 14 e 30 m, favela, aeroporto e autódromo).

![Atlas](atlas-viario/atlas.svg)

## No jogo

`tools/road_atlas/build.ts` grava também `src/map/RoadAtlasData.js`, a malha que o jogo carrega. O desenho antigo das ruas saiu do código.

| sistema | o que lê do atlas |
|---|---|
| `RoadPlan`, `CityGrid` | traçado, largura, raio das esquinas, rotatórias, pontas sem saída, quadras e calçadas |
| `RoadNet`, `RioTraffic` | faixas de cada seção, mão, conversões proibidas, retornos e velocidade |
| `GiveWay`, `TrafficSignals` | semáforo, PARE, dê a preferência, anel da rotatória, entrada pela agulha, travessia de pedestre |
| `RoadMarks`, `StreetDetail` | linhas, setas, zebrado, faixa de ônibus, travessias e placas |
| `ParkingZones`, `Garage`, `RoadWorks`, `StreetRacing` | onde cabe carro parado, faixa fechada por obra, rua de encontro de racha |

Testes sem navegador: `tests/144_transito_regras.test.cjs` põe 240 veículos na cidade inteira por um minuto e acusa sinal vermelho furado, PARE
sem parada, contramão, excesso de velocidade, carro fora do asfalto, batida e trânsito travado, e depois fecha uma faixa com obra em cada rua e
confere que carro e ônibus passam ao lado; `tests/145_chao_plano.test.cjs` pinta o chão desenhado numa grade de meio metro e acusa calçada sobre
pista, dois pavimentos no mesmo lugar, travessia fora da pista e buraco.

Diferenças entre o atlas e o jogo:

- **Baias além do meio-fio.** Orla, Lagoa, eixo central e binários de três faixas têm no atlas uma baia de 2,3 m recortada na calçada. No jogo o
  meio-fio é contínuo e nessas vias ninguém estaciona.
- **Calçadas.** No atlas variam de 2,5 a 4 m por seção; no jogo têm 4 m em toda a cidade, 3 m nas pontes e 8 m na orla da Av. Beira-Mar.
- **Orla.** O atlas encosta a ciclovia no meio-fio; no jogo há uma faixa de serviço de 1,2 m entre os dois, para postes, placas e lixeiras, e o
  calçadão perde essa medida (4,2 m em vez de 5,4 m).
- **Paralelepípedo.** O atlas não tem campo de pavimento. No jogo, vinte trechos de rua local (becos, travessas, ladeiras, vilas e três ruas do
  Centro antigo) são de paralelepípedo: `RoadAtlas.SETTS`.
- **Faixa de espera dos retornos.** O atlas dá 24 m de armazenagem no canteiro; no jogo o carro espera na faixa da esquerda.
- **Estradas de terra e trilhas** continuam no jogo e ficam fora do atlas.

## De onde vêm as medidas do Rio

Medidas tiradas do OpenStreetMap (só números, dezembro de 2026), por área: extensão de ruas, parte de mão única, cruzamentos em X sobre T + X e
distância mediana entre cruzamentos.

| área | km | mão única | X | distância |
|---|---|---|---|---|
| Copacabana | 26,5 | 91% | 42% | 100 m |
| Ipanema | 26,0 | 87% | 35% | 76 m |
| Botafogo | 15,1 | 71% | 17% | 62 m |
| Centro | 31,3 | 95% | 35% | 77 m |
| Tijuca | 39,8 | 74% | 24% | 75 m |
| Barra | 42,2 | 75% | 11% | 70 m |
| Ilha do Governador | 75,0 | 22% | 10% | 68 m |
| Jardim Botânico e Lagoa | 28,1 | 55% | 15% | 71 m |
| Catete e Flamengo | 29,2 | 68% | 17% | 85 m |

Faixas por via no mesmo levantamento: N. S. de Copacabana e Barata Ribeiro, 4 de mão única cada; Tonelero, 3; Atlântica e Vieira Souto, 3 + 3;
Prudente de Morais e Visconde de Pirajá, 3 em sentidos opostos; São Clemente e Voluntários da Pátria, 3 em sentidos opostos; Catete × Bento Lisboa,
2; Presidente Vargas, 4 por pista; Epitácio Pessoa, 3 + 3; Borges de Medeiros, 2 + 2.

Regras do CTB usadas: arts. 29 (preferência na rotatória), 38 e 39 (conversão e retorno), 60 e 61 (classes e velocidades), 69 e 70 (pedestres),
181 (5 m da esquina), 182, 184 (faixa exclusiva), 206 e 207 (retorno e conversão proibidos) e Anexo I (definições).

Fontes: [CTB, Lei 9.503/1997](https://www.planalto.gov.br/ccivil_03/leis/l9503compilado.htm) ·
[OpenStreetMap (ODbL)](https://www.openstreetmap.org/copyright) ·
[BRS Copacabana](https://www.jb.com.br/rio/noticias/2011/02/19/amp/onibus-comeca-a-funcionar-o-corredor-exclusivo-no-rio.html) ·
[BRS Barata Ribeiro](https://www.jb.com.br/rio/noticias/2011/04/09/amp/prefeitura-do-rio-implanta-sistema-brs-barata-ribeiro.html) ·
[BRS Ipanema e Leblon](https://diariodotransporte.com.br/2011/10/10/entenda-o-novo-brs-ipanema-leblon-metro-na-superficie-sofre-alteracoes/)
