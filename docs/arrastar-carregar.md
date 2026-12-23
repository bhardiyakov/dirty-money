# Arrastar e carregar corpos

Código: `src/crime/Stealth.js` (lógica e controles), `src/combat/PhysRagdoll.js` (modo segurado: `hold`, `pin`, `movePin`, `unpin`,
`blocker`, `release`), `tools/asset_baker/generator/NpcGenAnims.js` (clipes do jogador). Teste: `tests/107_arrastar_carregar.test.cjs`.

## O que dá para fazer

| Situação | Tecla | O que acontece |
|---|---|---|
| Agachado perto de um corpo | **E** | Agarra os dois pés (`drag_grab`) e levanta: passa a **arrastar** |
| De pé perto de um corpo | **E** | Pega do chão e põe no ombro (`carry_pick`) |
| Arrastando | **E** | Solta os pés |
| Arrastando | **Q** | Põe no ombro (`carry_pick`) |
| Arrastando | clique | Solta |
| No ombro | **E** | Põe no chão (`carry_drop`) |
| No ombro, perto de porta-malas ou lixeira com espaço | **E** | Joga dentro (`carry_dump`): o corpo some |
| No ombro, na beira da água funda | **E** | Joga na água: afunda e some |
| No ombro | **Q** | Põe no chão e pega pelos pés (`carry_drop` → `drag_grab`) |
| No ombro | clique | **Arremessa** à frente (`carry_throw`) |
| Perto de lixeira com corpo | **E** | Tira o último corpo que entrou e põe no ombro |
| Atrás de carro com corpo no porta-malas | **E** | Tira o corpo e põe no ombro (ou, se ele acordou, ele foge) |

- **Arrastar, mãos ocupadas:** quem arrasta guarda a arma, não corre e anda a `Config.stealth.dragSpeed` do passo de andar, de costas e
  sempre virado para o corpo.
- **No ombro:** anda a `carrySpeed` do passo de andar.
- **Quem pode ser pego:**
  - o desacordado do mata-leão;
  - o caído e vivo do Injury (apagado ou agonizando);
  - o morto.
- **Ferido agonizando:** de pé, o **E** vai primeiro para o Resgate (ligar 192, estancar). Agachado, o **E** arrasta. Enquanto ele está
  nas suas mãos, sai da lista do Resgate; ao ser solto, volta para ela.

## O corpo é o ragdoll físico

Ao pegar, o NPC vira o **ragdoll do Havok** (os 11 pedaços com juntas do `PhysRagdoll`), montado a partir da pose em que está deitado:
`PhysRagdoll.hold(ator)`.

Nesse modo segurado:

- o corpo nunca "termina" sozinho;
- o atrito no chão é menor (`Config.ragdoll.phys.held.friction`), para escorregar quando arrastado;
- o amortecimento é maior (`held.linDamp`, `held.angDamp`), para não chacoalhar preso às mãos.

**Pinos.** `pin(chave, osso)` cria uma **âncora cinemática** sem colisão e prende nela a origem daquele osso por uma junta esférica:

- a âncora nasce onde o osso está e vai até o alvo em `blend` segundos, para o pé não sair do chão num tranco;
- depois, a cada quadro, o nó da âncora vai para o alvo (`disablePreStep = false`);
- não use `setTargetTransform`: a âncora passava do ponto e oscilava ±5 m.

| Modo | Pinos | Alvo |
|---|---|---|
| Arrastar | tornozelos (ossos 9 e 15) | os punhos do jogador (`Char3D.FIST`) |
| Ombro | **solda** do tronco (pedaço 1: posição e rotação, `weld`) | a pose fixa: a barriga em cima do ombro direito, o tronco e a cabeça descendo pelas costas, a bacia/bunda para a frente e para cima |
| Ombro | joelhos (ossos 8 e 14) | à frente, abaixo dos quadris (as coxas descem pela frente do jogador) |

- **A pose fixa do ombro** (`Stealth._carryPose`, `PhysRagdoll.poseOf`): o corpo da montagem (deitado) é girado inteiro do quadro
  anatômico dele (bacia→pescoço, barriga) para o do ombro (`tone.carry.tilt` do vertical para trás, a barriga virada para a frente)
  e o ponto da barriga vai para o alto do ombro. Só o tronco é soldado; a bacia dobra na cintura e nos quadris (os joelhos presos à
  frente, `legTilt`, e nunca a menos de `legFwd` à frente do ombro: o quadril herda a dobra de como o corpo caiu). A cabeça, as canelas e os braços ficam soltos: os braços pendem (`limp`), joelhos e pescoço têm uma mola
  própria (`firm`) e o **balanço** no ritmo dos passos (`swing`). Ao pôr no chão, jogar dentro ou arremessar, a solda vira o pino da
  bacia e o fluxo segue como antes.

- **Qual pé em qual mão:** o pé vai para a mão mais perto. Com o corpo de costas e os pés para o jogador, o pé direito dele fica à
  esquerda do jogador, e os pés cruzam (`D.swap`).
- **Cápsula de bloqueio:** no ombro, uma cápsula cinemática no lugar do tronco do jogador (`blocker`, membro 128, colide com o ragdoll
  64) impede que o corpo pendurado atravesse as costas.
- **O resto é física:** o corpo balança, arrasta no chão, bate em muros, carros e postes.
- **Corpo enroscado:** se o pino (ou a solda) fica a mais de 0,75 m da âncora por 0,6 s (corpo preso num muro), o jogador solta.
- **Ao soltar** (`release(vel)`): o corpo cai e assenta como no arremesso (`Stealth._settleTick`) e fica **deitado como caiu**, com a pose
  física congelada (`lie`/`lie_f`).
- **No arremesso:** a velocidade é `Config.stealth.throwV` (à frente, para cima).

**Momentos dos clipes.** `Stealth.DRAG_EV` diz em que fração de cada clipe as coisas acontecem:

| Clipe | Duração | O que acontece em cada fração |
|---|---|---|
| `drag_grab` | 1,0 s | o jogador encaixa aos pés do corpo até 0,3; os pinos entram em 0,45 |
| `carry_pick` | 1,4 s | o tronco é soldado em 0,38 e chega à pose do ombro em 0,85; os joelhos são presos em 0,6 |
| `carry_drop` | 1,4 s | a bacia desce ao chão à frente; solta em 0,72 |
| `carry_dump` | 1,1 s | o corpo sobe por cima da borda (0,15–0,55) e some dentro em 0,6 |
| `carry_throw` | 0,83 s | solta com velocidade em 0,5 |

Se o clipe é cortado (o jogador levou um golpe ou caiu), o que estava no meio para. Se estava no ombro sem os pinos, solta.

**Sem o corpo físico.** Isso acontece sem Havok, com o boneco 2,5D ou com o orçamento de ragdolls cheio. O jogo ainda tenta por 1,2 s,
porque o boneco 3D pode estar aparecendo. Depois segue o arrasto antigo: o corpo vem numa corda atrás, ou fica desenhado atravessado em
cima do jogador. Os clipes do jogador são os mesmos.

## Rastro de sangue

Quem sangra deixa rastro:

- quem está agonizando;
- o morto (menos o do mata-leão, que não sangra).

**Arrastando:** o peito dele (osso 2), quando está a menos de 0,45 m do chão, pinta uma faixa contínua (`Blood.splat`) a cada
`Config.stealth.trailStep` m (0,22 m).

**No ombro:** pinga uma gota a cada ~0,8 m.

## Esconder: lixeira e porta-malas

**Lixeira.** Valem os mesmos esconderijos do jogador (`CityGrid.hideSpots`), com capacidade `Stealth.BIN_CAP`:

| Esconderijo | Capacidade |
|---|---|
| Caçamba | 2 corpos |
| Latão | 1 corpo |
| Caixote | 1 corpo |

- O corpo fica escondido (`b._inBin`, `Stealth.bins`) e ninguém acha.
- Quem acorda lá dentro pula para fora (`Stealth.wakeInBin`). Vale para o desacordado do mata-leão e para o apagado do Injury.

**Porta-malas.** É o de antes (`stow`/`unstow`), agora com o clipe:

- o desacordado acorda e bate na tampa;
- o caído do Injury espera lá dentro.

Pôr um corpo na lixeira ou no porta-malas à vista de alguém é flagrante: sequestro, se ele está vivo; homicídio, se está morto.

## Corpos "escolhidos" (persistentes)

- **Quem fica:** o corpo que o jogador pega vira **escolhido** (`b.persist`) e não some com o tempo: o `deadTimer` para de correr no
  `NPC` e no `PoliceOfficer`. Ele continua onde foi deixado: no chão, na lixeira ou no porta-malas.
- **Limite:** no máximo `Config.stealth.keepMax` (**5**) escolhidos de cada vez (`Stealth.kept`, em ordem de chegada). Pegar o 6º
  libera o mais antigo (`_unkeep`), que volta a ser um corpo comum e some com o tempo (no máximo 28 s).
- **Quem sai da lista:** quem acorda ou sai do jogo (`_keptTick`, a cada meio segundo).
- **Por que o limite:** cada escolhido é um pedestre a menos no reaproveitamento da multidão.

## Clipes do jogador (gerador)

Os clipes são do gerador, só no 3D. No 2,5D, `NpcArt.ONLY3D` faz cada um cair num clipe parecido.

| Clipe | Pose |
|---|---|
| `drag_idle` | tronco curvado ~34°, joelhos dobrados, base afastada (um pé à frente), as mãos na altura do joelho segurando os tornozelos |
| `drag_walk` | o ciclo do andar ao contrário (passada curta `DRAG_WALK`): anda de costas puxando |
| `drag_grab` | abaixa até os pés no chão à frente (as mãos a ~0,2 m do chão) e sobe na pose de arrastar |
| `carry_pick` | agacha ao lado do corpo, as mãos por baixo dele, sobe girando para o ombro direito; termina ≈ `carry_idle` |
| `carry_drop` | o `carry_pick` ao contrário |
| `carry_dump` | da pose de carregar, ergue o corpo à frente e para cima e empurra para dentro |
| `carry_throw` | gira o tronco para trás, joga o corpo à frente com as duas mãos e acompanha (o pé esquerdo avança) |

O `standAct` ganhou `o.start = false`: o 1º quadro não é o repouso. Assim, `carry_dump` e `carry_throw` saem da pose de carregar.

Depois de mexer nos clipes: `node tools/asset_baker/bake.cjs --data`.

## Tônus (rigidez residual)

O corpo segurado tem limites por junta, mola-amortecedor e atrito conforme o estado (desacordado ou morto). Ver `docs/ragdoll-tonus.md`; os valores ficam em `Config.ragdoll.phys.tone`.
