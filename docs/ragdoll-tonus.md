# Tônus do ragdoll segurado (arrastar / carregar)

O corpo nas mãos do jogador (`PhysRagdoll.hold`, `Stealth`) não é mais boneco de pano. Cada junta tem limites de amplitude (ROM),
uma "mola" que segura a pose e atrito, e tudo isso depende do estado do NPC. Tudo é afinado em **`Config.ragdoll.phys.tone`**
(`src/config.js`).

## Como funciona (Havok, Babylon 6.40)

| Peça | O que é no Havok | Efeito |
|---|---|---|
| `rom` | os limites do `Physics6DoFConstraint` em ANGULAR_X/Y/Z | não dobra além do natural (o joelho só para trás, o cotovelo só para a frente) |
| `joints[g].stiff` / `damp` | o **angular drive**: motor de POSIÇÃO em cada eixo angular, alvo = a pose de montagem. A rigidez e o amortecimento da mola vão direto ao Havok (`HP_Constraint_SetAxisMotorStiffness` / `Damping`), porque o Babylon 6.40 não tem setter | segura a forma e cede aos poucos |
| `joints[g].maxF` | o teto de força do motor (`setAxisMotorMaxForce`) | passou do teto, cede: a mola não "explode" contra um pino |
| `joints[g].fric` | o atrito da junta (`setAxisFriction`) | freia o movimento sem puxar de volta. Alto demais, "congela" a pose torta e briga com a mola |
| `joints[g].ang` | o amortecimento angular do pedaço filho (1/s) | tira o chacoalho das pontas |
| `joints[g].limK / limD` | o batente macio (`stiffness` / `damping` do limite) | 0 = batente rígido (o padrão). Acima de 0, absorve o tranco ao chegar no limite |
| `profiles` | multiplica cada valor acima pelo estado | `unconscious` (apagado ou agonizando): tônus residual e `contract` (dobra leve de joelho e cotovelo). `dead`: só um resto. `fall`: a queda solta, igual ao de antes |
| `mass` | a massa de cada pedaço | tronco e bacia (33 de ~72 kg) dão o peso no ombro |
| `inertiaFloor` | a menor inércia de um pedaço, em fração da maior | a junta do braço fino aguenta o peso do corpo em cima (0: o cotovelo entorta de lado) |
| `drag` | nas juntas a até `hops` do osso preso, o atrito e os amortecimentos são multiplicados por `boost` | o puxão pelos pés não vira chicote no joelho e no quadril |
| `carry.noBlock` | os pedaços que não colidem com a cápsula do jogador | os presos (bacia, tronco, coxas) não brigam com a cápsula (era o tremor) |
| `carry.tilt / legTilt / kneeBend` | a pose fixa do ombro: o tronco soldado (`weld`) e os joelhos presos | a cabeça desce pelas costas (`tilt` rad do vertical), as coxas à frente (`legTilt`), os joelhos quase retos (`kneeBend`) |
| `carry.limp / limpK` | × no teto e no atrito dos grupos listados, só no ombro | os braços pendem em vez de ficar abertos |
| `carry.firm` | × na mola (rigidez e teto) por grupo, só no ombro | joelho e pescoço voltam ao lugar depois de um tranco |
| `carry.swing` | soma ao alvo do motor (joelho, pescoço) um pêndulo no ritmo dos passos; `ang` = amortecimento das partes soltas | o balanço das pernas e da cabeça |

**Amplitude absoluta nas dobradiças:** joelho e cotovelo medem nos ossos o quanto já estavam dobrados na montagem (`th0`), e o limite
vale a partir do membro reto. Antes, quem caía com o joelho dobrado não esticava mais (as canelas ficavam para cima no ombro). A
contração do perfil (`contract`) também é absoluta; `null` segura a dobra da montagem.

**Sinais do eixo de dobra:** nos membros que apontam para baixo (braço, coxa, canela), negativo leva a ponta para a frente. No tronco e
no pescoço, que apontam para cima, positivo leva para a frente. Por isso o ombro é `[-2.8, 0.9]` (160° para a frente, 50° para trás) e
o quadril é `[-2.0, 0.5]`.

**Escala medida** (corpo pendurado pela bacia, desvio médio das juntas em relação à pose do chão; 0 = prancha, ~0,95 = boneco de pano):

| Rigidez do motor (`stiff`, teto alto) | 0,03 | 0,1 | 0,3 | 1 |
|---|---|---|---|---|
| desvio (rad) | 0,94 | 0,88 | 0,46 | 0,10 |

Com rigidez 2 (o padrão do Havok), o teto de força já segura a pose a partir de ~50. Por isso `maxF` é um limite de segurança e
quem dá a "mola" é `stiff`. Nenhum desses valores gerou vibração.

**Cuidado:** um motor que já foi ligado nunca volta para o tipo NONE. Trocar POSITION → NONE derruba o Havok (crash do WASM). Para
"desligar", o código zera o teto de força.

O perfil vem do estado do NPC (`Stealth._tonus`) e é reavaliado a cada quadro, então quem morre nas mãos amolece. Ao soltar ou
arremessar, as velocidades linear e angular de agora são mantidas: o arremesso **soma** à velocidade, não a substitui. O tônus
do perfil continua até o corpo assentar.

## Afinar: o que mexer primeiro

**Tremendo / vibrando (jitter):**
1. `joints.waist.damp` e `joints.hip.damp`: amortecimento baixo deixa a mola oscilar. Suba primeiro (1,5 → 2,5).
2. `joints.waist.maxF` e `joints.hip.maxF`: o teto alto deixa a mola empurrar com força contra o pino da bacia no ombro. Baixe
   uns 30% de cada vez (300 → 200).
3. `drag.boost`: acima de ~4, o atrito alto nas juntas presas briga com o pino. Volte para 2–2,5.
4. Se tremer **só no fim da amplitude**, ligue o batente macio no grupo que treme (por exemplo `knee.limK: 400, limD: 20`).
5. Se tremer **só no ombro**, confira `carry.noBlock`: bacia, tronco e coxas têm de estar na lista. Depois suba `carry.smooth`
   (0,06 → 0,1), que filtra o tremor da animação do ombro.

**Balanço no ombro (pernas e cabeça):**
1. Balançando demais: suba `carry.swing.ang` (5 → 7) antes de mexer nas amplitudes.
2. O pêndulo dos passos está forte ou fraco: `carry.swing.legs` e `carry.swing.head` (rad). 0 desliga o pêndulo e deixa só a física.
3. A canela ou a cabeça demoram a voltar depois de um giro brusco: suba `carry.firm.knee` / `carry.firm.neck`.

**Duro demais (parece manequim, não cai sobre o ombro):**
1. `profiles.unconscious.stiff` e `profiles.dead.stiff`: o multiplicador geral da mola. Comece por aqui, de 0,1 em 0,1
   (pela tabela acima, uma rigidez efetiva de ~0,3 já é "meio-termo").
2. `joints.waist.stiff` e `joints.hip.stiff`: o tronco é o que mais aparece no ombro; baixe aqui se só o tronco parecer duro.
3. `profiles.*.fric`: o atrito alto deixa o movimento "pegajoso", sem balanço. Baixe-o antes de mexer em `ang`.

**Mole demais (boneco de pano):** suba `profiles.*.stiff` primeiro e depois `joints.*.fric`. Não suba `ang` acima de ~4, porque o corpo
passa a cair "em câmera lenta".
