# Física dos impactos: tiro, golpe, atropelamento, voo e explosão

Não há mais clipe de colisão nem de arremesso no jogo. Quem leva um impacto **reage com o corpo** (em pé, a mola de `art/Flinch.js`) ou
**vira corpo físico** (`combat/PhysRagdoll.js`, Havok: 11 pedaços, ~72 kg). O que entra nele é **momento** (N·s) no ponto atingido, calculado
em `combat/Impact.js`. Nenhuma velocidade é escolhida "para ficar bonito".

É física de tempo real (passo de 1/60 s, corpo de peças rígidas): uma aproximação boa, não uma simulação médica. As tabelas dizem o quanto
ela acerta.

## De onde vem o impulso

| Causa | Conta | Onde |
|---|---|---|
| **Bala** | `p = √(2·m·E)`: a massa do projétil (`Weapons.g`, gramas) e a energia na boca do cano (`Weapons.E`, J) | `Impact.bullet`; a bala leva `b.p` |
| **Soco, chute, taco** | `J = (1 + e)·μ·v`, com `μ = mg·mc / (mg + mc)`: massa efetiva do golpe (`Melee.me`) e velocidade no contato (`Melee.v`), contra a massa da região (`Config.impact.mass`) | `Impact.strike` / `strikeAt` |
| **Carro, moto** | o próprio Havok: o corpo físico nasce encostado na frente do veículo, na pose e com a velocidade que tinha | `Collisions` → `rag.car` |
| **Quem sai voando de um veículo** | a velocidade que o veículo tinha **antes** da batida (inércia) | `Game._onThrow`, `Vehicle.throwRider` |
| **Para-brisa** | a energia de romper o vidro (`glassJ`, 1500 J) sai da energia cinética de quem passa | `Impact.throughGlass` |
| **Explosão** | o mesmo impulso por área no corpo todo: os pedaços leves e largos ganham mais velocidade | `Impact.burst`, `BLAST` |

**Quem cai em pé.** `Impact.falls`: o ponto de captura do pêndulo invertido. Se `Δv·√(h/g)` passa do que um passo alcança
(`Config.impact.step`, 0,45 m), a pessoa cai. Um soco não passa disso: quem apaga com ele desaba sem voar.

## Medido no jogo

**Bala: a velocidade que o corpo inteiro ganha.** Bala não arremessa ninguém. O pedaço atingido (cabeça, braço) vai mais que o resto e o
corpo desaba no lugar (0,14 a 0,25 m).

| Arma | Momento (N·s) | Esperado (m/s) | Medido (m/s) |
|---|---|---|---|
| Pistola 9 mm | 2,74 | 0,038 | 0,04 |
| Submetralhadora | 2,90 | 0,040 | 0,04 |
| Fuzil 5,56 | 3,55 | 0,049 | 0,05 |
| Revólver .357 | 4,04 | 0,056 | 0,06 |
| Escopeta, um bago | 1,41 | 0,020 | 0,02 |

**Golpe.**

| Golpe | J (N·s) | Esperado (m/s) | Medido (m/s) |
|---|---|---|---|
| Jab | 14 | 0,20 | 0,20 |
| Direto | 20 | 0,28 | 0,29 |
| Gancho | 21 | 0,30 | 0,30 |
| Joelhada | 73 | 1,01 | 1,03 |
| Chute giratório | 74 | 1,03 | 1,05 |
| Chute frontal | 83 | 1,15 | 1,16 |

**Atropelamento de frente: do ponto do impacto até parar.** A faixa é a fórmula de Searle com μ = 0,66:
`v²/(2μg)/(1+μ²)` até `v²/(2μg)`. É a que a perícia usa para tirar a velocidade do carro da distância do corpo.

| Carro (m/s) | km/h | Distância (m) | Searle (m) |
|---|---|---|---|
| 7 | 25 | 2,8 a 3,4 | 2,6 a 3,8 |
| 10 | 36 | 7,7 | 5,4 a 7,7 |
| 14 | 50 | 12,6 | 10,5 a 15,1 |
| 18 | 65 | 19,4 | 17,4 a 25 |
| 22 | 79 | 32,6 | 26 a 37,4 |

Os números mudam com o carro: num de capô comprido a pessoa vai em cima dele por mais um metro antes de ser projetada, e isso a fórmula
não conta. O teste aceita até 30% acima da faixa mais 1,5 m.

**A lataria cede.** Num carro real o capô amassa e o vidro trinca, e o corpo sai um pouco mais devagar que o carro. No jogo a lataria é
rígida e punha o corpo na velocidade inteira (ou acima): a 15 m/s ele ia a 24 m. Agora ele sai com no máximo `Config.impact.carry` (0,88) da
velocidade do carro no toque. É uma aproximação, não uma simulação de deformação. Medido no carro de 1050 kg: 10 m/s → 9,3 m; 15 m/s → 16,1 m
(Searle: 12,1 a 17,4). As velocidades da tabela que não são essas foram medidas antes desse ajuste.

**Voo.** Moto: 6 m/s → 3,9 m; 10 → 8,5; 15 → 18; 20 → 34. Para-brisa: 15 m/s → sai a 13,5 e para em 16 m; 25 → 24,2 e 52 m. Atravessar o
vidro tira pouca velocidade.

## Detalhes

- **A lataria que pega a pessoa é a do modelo desenhado** (`CarArt3D.profileOf` → `PhysRagdoll._cabin`): capô, para-brisa e teto viram
  fatias convexas, então o corpo dobra sobre o capô e sobe no vidro na altura certa de cada carro. A batida do para-choque continua sendo
  da caixa do carro.
- **Quem sai de um veículo parte como ia nele**: sentado no carro, montado na moto (a altura do banco é a do modelo), virado para a frente.
- **O piloto que cai é o mesmo boneco que pilotava** (`Char3D.handOver`). Um boneco novo esperava o clipe chegar e entrava esmaecendo, e sem
  boneco à mostra não há corpo físico: o piloto voava invisível ou só como ponto de massa.
- **O chão e os muros do corpo** (o retalho de 12 × 12 m) só existem para ele (bit 32 do Havok). Eles eram colisores para tudo, e o carro
  que atropelava parava seco na borda invisível do retalho.
- **O corpo físico leva bala** (`PhysRagdoll.ray`): caído ou morto, o pedaço atingido recebe o momento dela.
- **Sem faísca em corpo.** O impacto num corpo é sangue e movimento. Faísca é só de metal e concreto.
- **Vivo, o corpo se protege** (perfil `alive`: mais tônus nas juntas). Quem morre no ar amolece (`fall`).
- **Sem corpo físico** (longe, fora da câmera, sem vaga em `max`/`maxLow`): o mesmo momento num ponto de massa, com `g` = 9,81 e atrito 0,66.
- `flail` ficou só para a **queda livre** de quem salta do avião. `hurt` e `tumble` continuam no gerador, porque os atlas 2,5D já
  assados usam, mas o jogo não os toca.

Teste: `tests/130_impactos.test.cjs`.
