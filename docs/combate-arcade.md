# Combate arcade: dano por calibre, regiões do corpo, vida contra bala e desfechos (dezembro/2026)

O jogo ficou mais **arcade**: todo mundo aguenta mais tiros no corpo, **a cabeça mata na hora** e **arma mais pesada tira mais**.
Código: `combat/Combat.js` (`Weapons`, `Gunplay`), `Config.gunplay`. Teste: `tests/105_dano_arcade.test.cjs`.

## 1. Dano por calibre

Antes, os números eram soltos e chegavam a ser invertidos: o fuzil (14) e a AK-47 (19) tiravam **menos** por tiro que a pistola (24).
Agora cada arma tem o calibre e a energia típica na boca do cano (E, em joules), e o dano sai de uma fórmula:

**dano = 24 · √(E / 500 J) · classe**

- A pistola 9 mm (≈ 500 J) é a referência: 24.
- A **raiz** comprime a física, como fazem os jogos de tiro: o fuzil 5,56 tem 3,5× a energia da pistola e tira 1,9× por tiro, antes
  da classe. Arma pesada tira mais, sem virar sempre um tiro só.
- A **classe** compensa a cadência: semiautomática 1 · automática 0,75 · bago de escopeta 0,6 · minigun 0,5.

| Arma | Calibre | E típica (J) | Classe | Dano antes | Dano agora |
|---|---|---:|---|---:|---:|
| Pistola com silenciador | 9×19 mm subsônica | 400 | semi | 22 | 21 |
| Pistola | 9×19 mm | 500 | semi | 24 | 24 |
| Submetralhadora | 9×19 mm (cano longo) | 560 | auto | 11 | 19 |
| Revólver | .357 Magnum | 800 | semi | 38 | 30 |
| Fuzil | 5,56×45 mm | 1750 | auto | 14 | 34 |
| AK-47 | 7,62×39 mm | 2050 | auto | 19 | 36 |
| Minigun | 7,62×51 mm | 3500 | minigun | 12 | 32 |
| Escopeta (por bago, 8 bagos) | 12 GA 00 | 285 | bago | 10 | 11 |

As energias são valores típicos de catálogo de munição comercial: 9 mm 115–124 gr ≈ 470–520 J; .357 Magnum 125–158 gr ≈ 750–850 J;
5,56 NATO ≈ 1700–1800 J; 7,62×39 ≈ 2000–2100 J; 7,62 NATO ≈ 3300–3600 J; o bago 00 da 12 (≈ 3,5 g a ≈ 400 m/s) ≈ 280 J. O revólver foi
tratado como .357 (o .38 Special, ≈ 300 J, tiraria menos que a pistola). Foguetes não mudaram.

## 2. Onde a bala pega (`Gunplay.region`)

A altura do ponto atingido, como fração da altura do corpo (`Combat.spanOf`: em pé 1,85 m, agachado 1,25 m), escolhe a região:

| Região | Faixa | Dano |
|---|---|---|
| Cabeça | ≥ 82% da altura (≈ 1,52 m em pé) | **mata na hora** (pedestre, policial, bandido, olheiro); no **jogador**, × 2 |
| Peito | 57–82% | × 1 |
| Barriga | 43–57% | × 0,85 |
| Perna | < 43% (≈ 0,8 m) | × 0,6, e **derruba** (pedestre, policial e agora o jogador) |
| Raspão (braço, ombro) | peito/barriga, com a bala passando a mais de 0,3 m do eixo do corpo | × 0,7 |

Deitado, tudo conta como peito. A cabeça não mata o jogador na hora: os inimigos miram no peito e a dispersão às vezes sobe até a
cabeça, e morrer de um tiro de sorte seria injusto. Ele leva o dobro.

A mira do jogador já vai para o ponto real sob o retículo (`Aim.point3`): mirar na cabeça é habilidade. Os inimigos miram no peito
(`Combat.chestOf`) com dispersão.

## 3. Vida contra bala (`Config.gunplay.tough`)

O dano de **bala** é dividido pela resistência de quem leva, o que equivale a multiplicar a vida só contra tiro. Soco, faca, carro e
explosão não mudam (uma briga de rua não ficou mais longa).

| Quem leva | Vida | ÷ bala | Vida efetiva contra bala |
|---|---:|---:|---:|
| Pedestre | 30 | 3 | 90 |
| Olheiro / fogueteiro | 40 | 2 | 80 |
| Bandido 1 / 2 / 3 | 60 / 85 / 110 | 2 | 120 / 170 / 220 |
| PM / BOPE / Exército | 70 / 160 / 200 | 2 | 140 / 320 / 400 |
| Jogador | 100 (+ colete) | 2,4 | 240 |

## 4. Métricas: tiros para matar

Calculadas pela fórmula. O teste no jogo, com balas de verdade, confere duas: pedestre com 4 tiros de pistola no peito e PM com 6;
na cabeça, 1.


### Antes (qualquer lugar do corpo)
| Alvo (vida) | pistol | revolver | smg | shotgun | rifle | ak47 | minigun |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pedestre (30) | 2 | 1 | 3 | 1 | 3 | 2 | 3 |
| Olheiro (40) | 2 | 2 | 4 | 1 | 3 | 3 | 4 |
| Bandido 1 (60) | 3 | 2 | 6 | 1 | 5 | 4 | 5 |
| PM (70) | 3 | 2 | 7 | 1 | 5 | 4 | 6 |
| Bandido 2 (85) | 4 | 3 | 8 | 2 | 7 | 5 | 8 |
| Bandido 3 (110) | 5 | 3 | 10 | 2 | 8 | 6 | 10 |
| BOPE (160) | 7 | 5 | 15 | 2 | 12 | 9 | 14 |
| Exército (200) | 9 | 6 | 19 | 3 | 15 | 11 | 17 |
| Chefe rival (420) | 18 | 12 | 39 | 6 | 30 | 23 | 35 |

### Depois — no peito (cabeça: 1 tiro em todos) · entre parênteses: na perna
| Alvo (vida, ÷) | pistol | revolver | smg | shotgun | rifle | ak47 | minigun |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pedestre (30, ÷3) | 4 (7) | 3 (5) | 5 (8) | 2 (2) | 3 (5) | 3 (5) | 3 (5) |
| Olheiro (40, ÷2) | 4 (6) | 3 (5) | 5 (8) | 1 (2) | 3 (4) | 3 (4) | 3 (5) |
| Bandido 1 (60, ÷2) | 5 (9) | 4 (7) | 7 (11) | 2 (3) | 4 (6) | 4 (6) | 4 (7) |
| PM (70, ÷2) | 6 (10) | 5 (8) | 8 (13) | 2 (3) | 5 (7) | 4 (7) | 5 (8) |
| Bandido 2 (85, ÷2) | 8 (12) | 6 (10) | 9 (15) | 2 (4) | 5 (9) | 5 (8) | 6 (9) |
| Bandido 3 (110, ÷2) | 10 (16) | 8 (13) | 12 (20) | 3 (5) | 7 (11) | 7 (11) | 7 (12) |
| BOPE (160, ÷2) | 14 (23) | 11 (18) | 17 (29) | 4 (7) | 10 (16) | 9 (15) | 10 (17) |
| Exército (200, ÷2) | 17 (28) | 14 (23) | 22 (36) | 5 (8) | 12 (20) | 12 (19) | 13 (21) |
| Chefe rival (420, ÷2) | 35 (59) | 28 (47) | 45 (74) | 10 (16) | 25 (42) | 24 (39) | 27 (44) |

### Tempo para matar no peito, só a cadência (s): antes → depois
| Alvo | pistol | revolver | smg | shotgun | rifle | ak47 | minigun |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pedestre | 0.36 → 1.08 | 0.00 → 1.10 | 0.21 → 0.42 | 0.00 → 0.95 | 0.20 → 0.20 | 0.12 → 0.24 | 0.10 → 0.10 |
| Olheiro | 0.36 → 1.08 | 0.55 → 1.10 | 0.32 → 0.42 | 0.00 → 0.00 | 0.20 → 0.20 | 0.24 → 0.24 | 0.15 → 0.10 |
| Bandido 1 | 0.72 → 1.44 | 0.55 → 1.65 | 0.53 → 0.63 | 0.00 → 0.95 | 0.40 → 0.30 | 0.36 → 0.36 | 0.20 → 0.15 |
| PM | 0.72 → 1.80 | 0.55 → 2.20 | 0.63 → 0.73 | 0.00 → 0.95 | 0.40 → 0.40 | 0.36 → 0.36 | 0.25 → 0.20 |
| Bandido 2 | 1.08 → 2.52 | 1.10 → 2.75 | 0.73 → 0.84 | 0.95 → 0.95 | 0.60 → 0.40 | 0.48 → 0.48 | 0.35 → 0.25 |
| Bandido 3 | 1.44 → 3.24 | 1.10 → 3.85 | 0.94 → 1.16 | 0.95 → 1.90 | 0.70 → 0.60 | 0.60 → 0.72 | 0.45 → 0.30 |
| BOPE | 2.16 → 4.68 | 2.20 → 5.50 | 1.47 → 1.68 | 0.95 → 2.85 | 1.10 → 0.90 | 0.96 → 0.96 | 0.65 → 0.45 |
| Exército | 2.88 → 5.76 | 2.75 → 7.15 | 1.89 → 2.21 | 1.90 → 3.80 | 1.40 → 1.10 | 1.20 → 1.32 | 0.80 → 0.60 |
| Chefe rival | 6.12 → 12.24 | 6.05 → 14.85 | 3.99 → 4.62 | 4.75 → 8.55 | 2.90 → 2.40 | 2.64 → 2.76 | 1.70 → 1.30 |

### O jogador (100 de vida, sem colete) — acertos para cair: antes → depois no peito (na cabeça ×2)
| Quem atira | Antes | Depois (peito) | Depois (cabeça) |
| --- | ---: | ---: | ---: |
| PM (pistola) | 5 | 10 | 5 |
| Bandido 1 (pistola) | 5 | 10 | 5 |
| BOPE / Bandido 2 (submetralhadora) | 10 | 13 | 7 |
| Exército / Bandido 3 (fuzil) | 8 | 8 | 4 |
| Bandido com AK-47 | 6 | 7 | 4 |
| Escopeta (8 bagos de perto) | 2 | 3 | 2 |

**Leitura:**
- Pistola, revólver e submetralhadora precisam de **cerca de 2×** mais tiros no corpo que antes.
- Fuzil, AK e minigun mantêm ou baixam o número de tiros. Antes eles tiravam menos que a pistola, o que estava invertido; agora tiram
  conforme o calibre.
- O jogador aguenta o mesmo ou mais contra cada arma inimiga.
- Na cabeça, 1 tiro em qualquer inimigo.

O tempo para matar conta só a cadência, com todos os tiros acertando. No jogo, a dispersão aumenta os tempos.

## 5. Tiro na perna derruba o jogador

A bala na perna (`shot.region === 'leg'`) derruba o jogador pelo corpo físico (Ragdoll `'trip'`, como os pedestres e os policiais).
- Correndo, o embalo leva o corpo por cima da perna presa; parado, a perna é varrida.
- Ele fica um instante no chão e levanta.
- Depois de levantar, `Config.gunplay.playerLeg.cooldown` (5 s de jogo) sem cair de novo pela perna: uma rajada não o prende no chão.
- Não cai agachado, na cobertura, nadando ou de carro.
- Se morrer enquanto está caído, não levanta: a tela de morte vem com o corpo na pose em que caiu.

## 6. Desfechos: apagar, agonizar, morrer na hora (`combat/Injury.js`, `Config.injury.outcome`)

Quando a vida de um pedestre chega a zero, a **causa** decide o que acontece (`Injury.outcome`):

| Desfecho | O que é | Causas |
|---|---|---|
| **Apagou** (`ko`) | Fica imóvel no chão, sem sangrar. Acorda sozinho depois de 18–40 s, levanta (de costas ou de bruços), volta à rua com 35% da vida e foge. Não chama ambulância. | Soco, chute, paulada; atropelamento leve; batida moderada; alguns tiros no corpo |
| **Agonizando** (`agony`) | No chão, se contorcendo e gemendo, **sangrando**. Sem socorro (Resgate 192) morre em 75–130 s. | Tiro na perna ou de raspão; facada; atropelamento leve ou moderado; batida moderada |
| **Morre na hora** (`dead`) | Cai morto. | Tiro na cabeça; 4 tiros em seguida; atropelamento forte (≥ 12 m/s ≈ 43 km/h); batida fatal (arremessado a ≥ 15 m/s); explosão; muito dano além do zero |

Pesos por causa (em `Config.injury.outcome`):

| Causa | Apaga | Agoniza | Morre |
|---|---:|---:|---:|
| Tiro na cabeça | – | – | 100% |
| Tiro na perna / raspão | 20% | 80% | – |
| Tiro no peito / barriga | 35% | 35% | 30% |
| Facada | – | 70% | 30% |
| Soco, chute, paulada | 90% | 10% | – |
| Atropelado < 7 m/s | 55% | 45% | – |
| Atropelado 7–12 m/s | 30% | 55% | 15% |
| Atropelado ≥ 12 m/s | – | – | 100% |
| Batida moderada (caiu da moto, arrancado do carro) | 45% | 45% | 10% |
| Batida ≥ 15 m/s | – | – | 100% |
| Explosão | – | 25% | 75% |

**Muitos tiros:** a partir de `manyShots` (4) balas em seguida, sem passar `manyWin` (6 s) sem levar tiro, morre na hora.

**Pancada que não zerou a vida** (`Injury.knock`): o ARREMESSO de atropelamento (a partir de 9 m/s) ainda pode apagar (30%) ou
deixar agonizando (15%) em vez de levantar; a queda de um carro devagar sempre levanta (seção 8). A batida moderada a partir de 8 m/s faz o mesmo (35% / 25%), também com o motoqueiro ou o
motorista arremessado (`Casualty`). O sorteio acontece no arremesso: o Ragdoll termina deitado (`stay`) em vez de levantar.

**O contorcer** (`Flinch.writhe`, só quem agoniza) é uma camada nos ossos por cima da pose de deitado: a congelada da física ou o
clipe. As pernas encolhem (o joelho vai ao peito) e esticam, as mãos vão à barriga, o tronco se curva e a cabeça rola. É devagar e
fora de compasso. Os eixos saem do próprio corpo, então vale de costas, de bruços ou de lado. A força cai conforme a vida se esvai.

## 7. Caído e vivo continua alvo

Apagado ou agonizando, o pedestre fica com `Config.injury.agonyHp` (12) de vida:

- **Tiro.** A bala pega o corpo **deitado** (`Combat.lying`: alvo baixo de 0,6 m, raio 0,85 m, sem região de cabeça) e o corpo
  **pula com a física**. É o Ragdoll `'jolt'`: o pedaço atingido (tronco, ou pernas no tiro na perna) leva o empurrão e sobe um
  pouco, o resto vai mole, e o corpo assenta de novo numa pose nova. Pistola no pedestre caído: 2 tiros matam.
- **Chute.** Desarmado, perto (até 1,9 m, ±60° à frente) de alguém caído e sem ninguém de pé mais perto, o golpe de mãos vira o
  **chute** (`Combat.downedAhead`). O chute pega quem está no chão (`Combat.FLOOR`) e empurra o corpo com a mesma física.
- **A morte.** Quando a vida acaba, morre ali (`NPC._finishDown`). Conta como morte de quem acabou de matar (`onKill` com
  `finished`: o dinheiro não cai de novo). Sai do Resgate.
- **Longe.** Longe da câmera, ou sem vaga para corpo físico, o dano vale igual e o corpo só dá o espasmo (`_writhe.kick`).

## 8. Atropelamento em faixas: esbarrão, queda, arremesso (`vehicle/Collisions.js`, `Config.crash.hit`)

Antes, qualquer toque de um carro acima de 3,5 m/s (13 km/h) de frente arremessava a pessoa (ragdoll, dano, sujeira). Agora, como no
GTA IV, a reação é a da **força do toque**:

- **A força** `s` (m/s) é a velocidade **relativa** carro − pessoa contra a **face da lataria que tocou** (para-choque, porta,
  traseira; a de menor penetração no casco), mais 45% da velocidade de **raspão** (ao longo da face), ±12% de variação. Correr
  contra um carro andando bate mais; o carro passando de lado pesa bem menos que o para-choque de frente. Carro **parado** não
  atropela: correr contra ele só esbarra no casco.
- **A direção** é para fora da face tocada, mais o arrasto do raspão (de lado, vai para fora e junto com o carro), ±10°. No arremesso
  pesa também a do carro.

| Força `s` | Reação | Dano | De frente | De raspão |
|---|---|---|---|---|
| < 1,6 m/s | só o casco empurra | 0 | até ~5 km/h | até ~12 km/h |
| 1,6–5,5 | **ESBARRÃO**: cambaleia (`Flinch.stagger`, com tranco maior que o de bala — `amp`) e é levado 0,4–0,9 m para o lado do empurrão, sem cair nem largar o que fazia | (s − 1,6) × 1,2 (≤ 5) | 6–20 km/h | 13–44 km/h |
| 5,5–9 | **QUEDA**: as pernas varridas, cai ali perto quase sem subir (× 0,35 da subida) e levanta | (s − 3) × 7,5 | 20–32 km/h | 44–72 km/h |
| ≥ 9 | **ARREMESSO**: voa e capota (como antes) | (s − 3) × 7,5 | ≥ 32 km/h | ≥ 72 km/h |

- **Desequilíbrio:** cada esbarrão deixa a força dele de "desequilíbrio" (some a 2,5 m/s por segundo). Para decidir se cai, soma
  60% do que sobrou: o segundo esbarrão logo depois derruba.
- **Pedestre esbarrado** reclama ("Tá cego?!") e, se foi o carro do jogador com força (> 3,5 m/s), foge. Esbarrão não é crime; queda
  e arremesso pelo carro do jogador continuam sendo (`hit_and_run`). Moto e bicicleta só derrubam o piloto na queda ou no arremesso.
- **O jogador** esbarrado cambaleia (`player.carBump`: o mesmo cambaleio do tiro na corrida, com deriva) e segue jogando.

Teste: `tests/116_atropelamento.test.cjs` (as faixas de frente e de raspão, o jogador e um pedestre de verdade).


## 9. Todo NPC é alvo (`combat/Ragdoll.js` Casualty, `npc/Bystanders.js`)

Antes só os pedestres do `NPCManager`, os policiais e os bandidos levavam tiro, apanhavam e eram atropelados. Agora:

| Quem | Como |
|---|---|
| **Quem caiu da moto / desceu do carro** (`Casualty`) | é alvo como um pedestre: `takeDamage` (tiro, golpe, explosão, fogo, atropelamento — volta a voar) e `takeBump` (esbarrão: cambaleia e foge). Morto pelo jogador = homicídio (`onKill`). Ferido, não volta mais para a moto: foge. |
| **Piloto de moto/bicicleta do trânsito** | a bala que pega na altura do piloto (≥ 0,55 m) o derruba da moto (`Combat._riderShot` → `throwRider`) e o dano é dele, na Casualty. Moto rápida tomba. |
| **Piloto do mototáxi** | registrado em `Bystanders`: tiro, golpe ou carro o derrubam da moto (`MotoTaxis._fall`) e a Casualty leva o dano. |
| **NPCs de cenário** — eventos de rua (`StreetLife._actor`: roda de samba, pregação, ambulante, feira, socorrista…), dançarinos do baile, recolhedor rival (bicho), alvos do Império, devedor | registrados em `Bystanders`: no primeiro dano o ator some e no lugar dele nasce uma Casualty com o mesmo desenho, que leva aquele golpe e segue (cai, foge, morre). |

Os donos reagem olhando `actor._taken`: o evento de rua se desfaz e todo mundo corre (`Bystanders.scatter`); a pista do baile corre;
o recolhedor/alvo do contrato morto conta como serviço feito (na bala o homicídio já foi registrado; ferido e fugido = falhou); o
vereador ou o devedor ferido/morto = falhou ("morto não paga").

Entram em todas as listas: tiro (`Combat._collectTargets`), golpe (`_meleeTargets`), atropelamento (`Collisions._fill` — tipos
`casualty`, `extra` e `lookout`; os de cenário não empurram carro, só são atingidos), explosão (`CarDamage._blast`, também os
olheiros e fogueteiros) e fogo (`Throwables._burnArea`).

Ficam de fora (atores de interior ou reaproveitados de um pool): ShopLife, academia/loja dos interiores, os jogadores do Maracanã,
o assaltante do roubo a banco e os turistas no alto do Cristo (o corpo cairia no chão lá embaixo). Olheiros/fogueteiros levam dano
de carro e explosão, mas sem ragdoll (o `takeDamage` deles é próprio).

Teste: `tests/117_todos_npcs.test.cjs`.
