# Relevo e quedas

O relevo do mapa é chão de verdade: o mesmo para o jogador, os pedestres, a polícia, quem é arremessado e os veículos. Quem passa da beira de
um penhasco cai com o corpo físico e paga pela altura.

- Relevo: `src/map/Landform.js` (forma dos morros e das estradas), `src/map/Relief.js` (altura e inclinação em qualquer ponto).
- Pessoas: `src/combat/Falls.js` (onde o pé segura, a queda, o custo), `src/combat/Ragdoll.js` e `PhysRagdoll.js` (o corpo).
- Veículos: `src/vehicle/CarDynamics.js` (`bank`, `airTick`, `_land`).
- Números: `Config.falls` e `Config.vehicle.air`, em `src/config.js`.
- `?quedas=0` volta à regra antiga (caixas invisíveis nos paredões, ninguém cai). `?relevo=0` deixa o chão plano e também desliga as quedas.
- Teste: `node tests/run.cjs quedas`.

## Relevo

| Peça | Regra |
|---|---|
| Encosta de terra | no máximo 38° (`SOIL`): dá para andar |
| Rocha | até 66° (`ROCK`), só onde a encosta não tem espaço para descer mais devagar |
| Rampa das ruas | `GRADE`: rodovia 11%, serra e estrada de terra 18%, favela 22%, cidade 12%, trilha 32% |
| Pavimento | plano de um lado ao outro; o morro começa fora do acostamento |
| Casa, quintal, posto e torre fora da cidade | chão plano (`Landform.pads`, chamado por `CityGrid._tendGround` depois do plano do campo): na altura do terreno, a no máximo 1,5 m da rua do portão, com corte e aterro a 38° em volta. Lugar em que nenhuma altura serve (a rua sobe demais ao lado) não recebe construção (`Landform.site().fits`). Nenhuma planta do mato nasce ali (`WorldMap.tend`) |
| Posto de rodovia | fica onde a pista corre plana e quase reta pelos 32 m da frente dele; o pátio de asfalto, no nível da rodovia, termina na beira da pista por duas entradas em rampa, com um canteiro e o totem de preços no meio (`RuralPlan._fronts`, `_forecourt`) |
| Corte das células | cada quadrado de 4 m vira dois triângulos pela diagonal mais nivelada (`WorldMap._turnCells`, `Config.relief.turn`): a beira de um cume sai lisa, sem dentes de serra. O desenho, a altura em que se pisa e o mapa de onde o pé segura usam o mesmo corte |
| Corcovado | 300 m. A beira do platô é arredondada (`Landform.BROW`): o chão cede 1 m nos primeiros 5 m, 9 m em 16 m, e só então vira parede. A face sul é quase a prumo; a estrada sobe pelo norte e pelo oeste |
| Pedra do Farol | 109 m, com chão de verdade no topo; a pé não há caminho (só o bondinho) |

Em 43 mil pontos de rua medidos no mapa inteiro, o mais inclinado tem 57% (30°, na trilha Caminho da Praia) e nenhum fica sem apoio para o pé.
Antes, a mesma medida achava rodovia com 58° no sentido da pista e 73° de lado.

## Onde o pé segura

| Inclinação | O que acontece |
|---|---|
| até 42° (`walk`) | anda |
| 42° a 50° (`climb`) | sobe devagar, de quatro; descendo correndo, escorrega e cai |
| acima de 50° | ninguém fica de pé: de baixo é uma parede (anda-se ao longo dela), de cima é uma beira |

- **Jogador:** agachado, para na beira. Andando ou correndo, cai com a velocidade que tinha.
- **Pedestre e policial:** quase sempre veem a beira (98% andando, 75% correndo, menos à noite). Empurrados, atropelados ou baleados, caem. O
  caminho a pé (NavMesh) só passa onde o pé segura (`Falls.footing`). Quem sobrevive lá embaixo procura um caminho de volta pelo chão (`WayBack`).
- **Quem cai de telhado, viaduto, helicóptero ou com o paraquedas fechado** usa a mesma conta.

## No ar

- **Acordado:** o corpo tomba para o lado em que ia, os braços se abrem e as pernas pedalam até a pancada. No chão, quem sobrevive volta a se segurar
  e se levanta.
- **Empurrado ou atropelado para fora da beira:** começa a se debater depois de 2 m de queda (`from`).
- **Morto ou desmaiado:** cai solto, sem se mexer.
- Tudo é feito pelos motores das juntas do corpo físico, sem animação pronta: `Config.ragdoll.phys.flail` (ritmo, giro e alcance de cada junta) e o
  perfil `air`.

## Quanto custa

Conta a velocidade que o corpo perde em cada pancada (`v = √(2·g·h)`), não a altura no papel: um penhasco a pique é uma pancada só, uma encosta são
várias menores. Colete não ajuda.

| Queda em chão duro | Velocidade | Vida perdida |
|---|---|---|
| 2 m | 23 km/h | 2% |
| 3 m | 28 km/h | 15% |
| 5 m | 36 km/h | 37% |
| 8 m | 45 km/h | 65% |
| 12 m | 55 km/h | 97% |
| 15 m ou mais | 62 km/h | fatal |

A referência é a de quedas reais: metade das pessoas que caem de cerca de 12 m morre, e 3 m costuma ser entorse ou fratura. Há ±15% de sorte.

- **Areia** desconta 30% e **terra ou mato** 15%.
- **Água funda** (2,5 m ou mais) amortece tudo até uns 15 m; a partir de 49 m mata. Água rasa conta como areia.
- O corpo tem resistência do ar (`air.drag`): cair de muito alto não passa de cerca de 190 km/h.
- Quem fica muito ferido desmaia ou agoniza e pode ser socorrido, como nos outros ferimentos.

## Veículos

- Os pneus param de segurar acima de `Config.world.cliffSlope` (46°): dali em diante valem a gravidade e o atrito da lataria.
- De baixo, o morro é uma parede: o carro bate. De cima, ele passa da beira, embica (`tip`), cai e capota conforme a atitude em que chega.
- A pancada estraga o carro (`crush` a partir de `hardVy`) e fere quem está dentro. A moto joga o piloto antes.
- Quem pula do carro no ar começa a cair da altura do carro.

| Beira de 20 a 24 m | Batida no fundo | Motorista |
|---|---|---|
| 18 km/h | 16,3 m/s | −47%, carro de teto |
| 50 km/h | 17,7 m/s | −62%, carro de teto |
| 90 km/h | 22,4 m/s | morre |

## Tiro, visão e arremesso

- A linha de visão é em três dimensões: um morro no meio esconde, e do alto se vê por cima do que é mais baixo.
- Bala, foguete, granada e coquetel seguem o relevo: a granada rola morro abaixo e cai da beira, o foguete explode na encosta.

## Fontes

- Mortalidade por altura: [PMC8324820](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8324820/), [PMC7312001](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7312001/),
  [PMC7601239](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7601239/).
- Foto da rocha: [marble_cliff_05, Poly Haven](https://polyhaven.com/a/marble_cliff_05) (CC0).
