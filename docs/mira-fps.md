# Mira de jogo de tiro: câmera de ombro, retículo no centro (dezembro/2026)

Com arma de fogo na mão, a pé, o jogo vira um tiro em 3ª pessoa, como PUBG ou Fortnite. A câmera vai para o **ombro direito**, o
**retículo fica fixo no centro** da tela e quem mira é a própria câmera. Sem arma, e dirigindo, a câmera continua a mesma de antes.

## Controles

| | Mirar (girar a câmera) | Atirar | Mirar firme (ADS) |
|---|---|---|---|
| **PC** | mouse travado no jogo (pointer lock: o 1º clique trava e não atira; Esc solta) | botão esquerdo | botão direito, segurado |
| **Controle** | analógico direito: ↔ gira, ↕ sobe e desce o olhar | RT / R2 | LT / L2, segurado |
| **Celular** | dedo no lado direito da tela **ou** arrastado no botão ATIRAR | ATIRAR | botão MIRA (liga e desliga) |

- **ATIRAR no celular é um analógico**, como no PUBG Mobile. Segurado, ele atira; arrastar o dedo nele gira a câmera do mesmo jeito
  que o lado direito da tela, e é assim que se segura o spray. Com o dedo além da borda do botão, a câmera continua girando para
  aquele lado (`shoulder.stickFire` rad/s), sem precisar soltar.
- **Mirando (ADS)**:
  - a câmera chega mais perto do ombro (`adsBack`);
  - o campo de visão fecha (`adsFov` 0,72);
  - o giro fica mais fino (`adsLook` 0,55);
  - a dispersão cai com o tempo parado mirando, a mira firme de antes (`Aim.spreadMul`);
  - o corpo vira para a mira e anda de lado.
- **Arma na mão = sempre de frente para onde a câmera olha.** Quem dá a direção do corpo é a câmera, nunca o ponto mirado. Do
  quadril ele trota e corre normal para a frente; de lado ou de costas, anda sem correr (`Player.aimRun`).
- **O tiro nunca vira para trás.** O tiro vai ao ponto do raio do centro, no máximo `Aim.SHOT_CONE` (0,6 rad) para o lado da
  direção da câmera. Passou disso (uma parede rente, algo atrás dele), sai reto para a frente. Quem está atrás da câmera não conta
  como alvo (a projeção o espelharia no meio da tela). E o raio da mira ignora a construção em que ele mesmo está: embaixo de
  uma palafita, o raio caía "dentro" dela logo ao lado dele e o tiro, e o corpo, viravam para trás.
- **Atrito no controle**: com alguém sob o retículo, o giro fica 30% mais lento. A mira não é puxada para o alvo; só fica mais fácil
  parar em cima dele.

## O coice sobe a mira (spray)

Cada tiro levanta o olhar `kick × climb` graus (`Config.aim.climb` = 11) e o desvia de lado até `climbYaw` dessa conta. O coice é
aplicado em cerca de 60 ms, não de uma vez.
- Mirando (ADS), sobe 70% disso.
- A pontaria (habilidades) tira até 40%.
- Numa rajada de SMG, a mira sobe uns 4° em 10 tiros, e o jogador puxa para baixo para segurar.
- O soco visual da câmera (`camera.recoil`, a mola) continua por cima: ele volta sozinho; a subida do coice não volta.

## Como funciona

**`core/FootCamera.js`**
- `aim` liga o ombro e `aimPitch` guarda o olhar nele, em graus para baixo (negativo é para o alto, de −40° a 62°).
- No ombro, a câmera não vai mais sozinha às costas do personagem.
- `kick()` acumula o coice, que `update` aplica aos poucos.

**`core/camera.js`**
- `_pose` põe o raio do centro da tela passando pelo ombro: `side` m à direita e `height` m acima do chão, na direção do olhar.
- A câmera fica `back` m atrás desse ponto.
- A passagem entre a órbita e o ombro (`_sh`) e entre o quadril e a mira (`_adsK`) é suave (`blend`).
- No ombro, o giro não tem atraso: a câmera é a mira.
- Terreno e teto empurram só a posição da câmera, sem mudar o olhar, para a mira não pular.

**`combat/Aim.js`**
- `_center()` é o retículo, no meio do canvas. `point3` sai do raio do centro (`_worldAt`, `_onTarget`): o tiro vai aonde o
  centro aponta.
- `_setShoulder` liga e desliga a câmera de ombro, o ADS dela e o pedido de pointer lock (só no PC).
- `lookMul()` dá a sensibilidade para `Game._look`.
- `onShot` dá o coice.

**`input/inputManager.js`**
- `wantLock`, `locked`, `setLock` e `_lock`.
- Com o mouse travado, `movementX/Y` entra em `takeLook`/`takeLookY` (`shoulder.lockMouse` rad por px).
- `touchAds` entra no `aimHeld`.

**`ui/TouchControls.js`**
- Os slots `fire` (o analógico do ATIRAR) e `ads` (MIRA liga/desliga).

**Câmera de cima (interiores pintados)**
- Continua o esquema antigo: o cursor é o retículo, o LT leva o retículo com o analógico e MIRA é um analógico no celular.

## Ajuste (`Config.camera.shoulder`, `Config.aim`)

| chave | padrão | o que faz |
|---|---|---|
| `back` / `adsBack` | 2,9 / 2,0 m | distância da câmera ao ombro (quadril / mirando) |
| `side` / `adsSide` | 0,65 / 0,75 m | o quanto o raio do centro passa à direita da cabeça |
| `height` | 1,6 m | altura do ombro |
| `pitch`, `pitchMin`, `pitchMax` | 4°, −40°, 62° | olhar inicial e limites |
| `adsFov`, `adsLook` | 0,72, 0,55 | campo de visão e sensibilidade mirando |
| `lockMouse` | 0,0024 rad/px | sensibilidade do mouse travado (× a de Ajustes) |
| `stickFire` | 1,6 rad/s | giro com o dedo além da borda do ATIRAR |
| `aim.climb`, `climbYaw`, `climbAds`, `climbSkill` | 11, 0,35, 0,7, 0,4 | o coice que sobe a mira |

Teste: `tests/111_mira_fps.test.cjs` (`node tests/run.cjs mira_fps`).
