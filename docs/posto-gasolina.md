# Posto de gasolina

Código: `src/world/GasStation.js`. Planta: `CityGrid.stationPlan` (cidade) e `RuralPlan._gas` (interior). Pintura da malha: `WorldBuilder._stationCanopy` e `_stationGround`. Teste: `tests/125_posto.test.cjs`.

## A planta

Todo posto tem 2 fileiras de 2 bombas (4 ilhas com balizadores), cobertura com pilares, conveniência e lanchonete no fundo (as lojas de sempre, com porta de entrar), vagas pintadas e totem com nome e preços. A frente fica virada para o lado que tem rua (`stationStreet`): é por ali que os carros entram e saem.

`CityGrid.stations[i]` = `{ x, z, pumps[{x, z, row}], name, color, front, rect, store, bays, sign, zone, apron }`.

## A bomba

`assets/props/bomba.glb` sai do modelo original com `tools/prop_glb/reduz.py` e `tools/prop_glb/spec/bomba.json`: grupos `corpo`, `painel`, `bico` e `longe` (o modelo simples, a partir de `gasStation.near`). As bombas são instâncias finas: um desenho por grupo. O bico tirado some da bomba, vai para a mão do frentista e depois para o bocal do carro; a mangueira é um tubo que acompanha.

## O jogador

1. Encoste ao lado de uma bomba e pare. O frentista livre daquela bomba vem até a janela.
2. **E** abre o pedido: por valor, por litro ou completar, e lavar o para-brisa com gorjeta. O máximo é o que cabe no tanque e no bolso.
3. Ele pega o bico, abastece e o visor da bomba corre. **E** para no meio.
4. Ele devolve o bico e cobra só o que entrou (dinheiro vivo primeiro, depois o limpo).

Sair devendo é furto: gera procura e o frentista reclama. Sem frentista por perto, vale o autosserviço (segurar **E**). Carro elétrico continua no eletroposto.

## O movimento

- Só o posto mais perto tem vida (`gasStation.on`/`off`). Longe, a gente é descartada e os carros voltam ao trânsito.
- As visitas usam **carros que já estão no trânsito** (`StationVisit`, chamada por `TrafficCar` no lugar da IA de rua): entram, fazem fila, param na bomba, são atendidos e esperam uma brecha para sair. Nenhum carro é criado para o posto. Os das vagas são carros estacionados que mudaram de lugar fora da tela.
- Clientes vão da calçada à loja, param na parede com o celular ou a bebida; às vezes é o passageiro do carro que está na bomba, e o carro espera.
- Tiro perto: a gente foge, os carros arrancam e o posto fica sem ninguém por `gasStation.shut` segundos.

## A bomba explode

Bala (`GasStation.hit`), fogo no chão (`onFire`), batida de carro a partir de `crashDv` m/s (`onCrash`) e qualquer explosão por perto (`onBlast`, chamada por `CarDamage._blast`) estouram a bomba. Uma leva as outras em cadeia, com a potência `gasStation.blast` (carro = 1), chamas em volta e uma coluna de fogo acima da cobertura. Quem está perto morre ou voa, e os carros explodem. Se foi o jogador, é crime de explosão.

As bombas somem das instâncias e fica o toco queimado. A cobertura apaga e o posto fecha por `gasStation.closed` segundos; reabre inteiro só com o jogador longe (`gasStation.view`). Bombas, balizadores e pilares têm corpo físico para os carros. Teste: `tests/126_posto_explode.test.cjs`.

## Animações

`fr_idle`, `fr_wave`, `fr_take`, `fr_pump`, `fr_wipe`, `fr_card`, `fr_joia`, `fr_brabo`, no gerador `NpcGenAnims.js` (só 3D). Mudou um clipe: `node tools/asset_baker/bake.cjs --data`. Dá para ver todos em `animacoes.html`, grupo "Frentista (posto)".

## Ajustes

`Config.gasStation`. `?posto=0` desliga a vida do posto e volta ao autosserviço.
