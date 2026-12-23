# Golpes: soco, soco forte, chute e voadora

Todos os golpes de mãos vazias foram refeitos com o **corpo inteiro**, a **30 quadros por segundo** (antes, 8 a 11 quadros a 12–14 por
segundo). Ficam em `tools/asset_baker/generator/NpcGenAnims.js` (`golpe()` e um bloco de chaves por golpe).

## Controles

| Golpe | Como |
|---|---|
| Combo (jab → direto → gancho → uppercut → cotovelada → joelhada → giratório) | atacar de mãos vazias. O próximo emenda na volta do braço (`Player.chains`) |
| **Soco forte** | segurar o ataque: depois do primeiro golpe ele arma o corpo e solta, uma vez por aperto (`Config.melee.hold`) |
| **Voadora** | atacar correndo no pique (acima de `Player.FLY.min`, 6,2 m/s) |
| Chute frontal | com alguém caído à frente, na bola da pelada, e nas brigas dos pedestres |

No celular é o mesmo botão de ataque: tocar, segurar ou tocar correndo.

## Como o corpo se move

A ordem é a dos estudos de biomecânica: **pé → quadril → tronco → ombro → cotovelo → punho**, cada parte chegando ao pico depois da que a
empurra.

- **Jab:** passo curto do pé da frente; o ombro sobe para o queixo; o braço vai e volta reto.
- **Direto:** o calcanhar de trás sobe e o pé gira, o quadril vira, o tronco vem atrás e só então o braço estica.
- **Gancho:** cotovelo na altura do ombro, dobrado; quem leva o punho é o giro do corpo, em arco.
- **Uppercut:** afunda as pernas e estica tudo; o punho sobe até acima do queixo.
- **Chute frontal:** joelho primeiro, o quadril empurra, a perna estica como um pistão e dobra de novo antes de descer.
- **Giratório:** o pé de apoio gira para fora, o quadril vira por cima, a canela chicoteia no fim.
- **Soco forte:** o peso vai todo para trás, um instante parado, passo grande à frente e tudo desenrola. O corpo passa do alvo e demora a
  se recompor.
- **Voadora:** último passo, joelho puxando o corpo para cima, perna esticada no ar com a outra recolhida; pousa e absorve dobrando.
  O tempo no ar é o de um corpo solto: 0,55 s = 0,37 m de subida.

## Tempos e força

| Golpe | Duração (s) | Acerto (s) | Velocidade (m/s) | Massa efetiva (kg) |
|---|---|---|---|---|
| Jab | 0,46 | 0,12–0,22 | 8 | 2,2 |
| Direto | 0,60 | 0,17–0,27 | 9 | 3 |
| Gancho | 0,62 | 0,17–0,28 | 10,5 | 2,6 |
| Uppercut | 0,64 | 0,19–0,30 | 9 | 2,8 |
| Cotovelada | 0,52 | 0,14–0,24 | 8 | 4 |
| Joelhada | 0,64 | 0,21–0,33 | 7 | 12 |
| Chute frontal | 0,87 | 0,26–0,39 | 8,5 | 11 |
| Giratório | 0,97 | 0,33–0,46 | 14 | 5,5 |
| **Soco forte** | 1,00 | 0,38–0,52 | 11 | 4,5 |
| **Voadora** | 1,10 | 0,36–0,62 | a da corrida + 1,5 | 35 |

`Melee.t0/t1/dur` (`combat/Combat.js`) são os tempos das chaves do gerador: mudou um, muda o outro. O impulso sai de `Impact.strike`
(`docs/impactos.md`). Na voadora, quem salta segue no ar com a velocidade da corrida e **perde o momento que entregou** a quem levou.

Os números vêm da ordem de grandeza da literatura, arredondados para o jogo:
- Socos: [PMC7739747](https://pmc.ncbi.nlm.nih.gov/articles/PMC7739747/), com o jab entregue em ~0,4 s e o gancho perto de 12 m/s no pico.
- Chutes: [PMC5571909](https://pmc.ncbi.nlm.nih.gov/articles/PMC5571909/) e [PMC10459763](https://pmc.ncbi.nlm.nih.gov/articles/PMC10459763/), com o
  pé do giratório até ~18 m/s e o frontal mais lento e mais pesado.

**Desenho 2,5D.** Os atlas assados não foram refeitos: de longe, o golpe toca o desenho antigo no tempo do novo (`NpcSheet.DUR`, `ONLY3D`).
Mudou o gerador: `node tools/asset_baker/bake.cjs --data`.

Teste: `tests/131_golpes.test.cjs`.
