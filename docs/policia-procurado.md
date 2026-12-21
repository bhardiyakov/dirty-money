# Procurado, evidências e IA da polícia (dezembro/2026)

O sistema de procurado foi estendido para trabalhar com identificação progressiva: a polícia só persegue quem ela reconhece. Crime sem ninguém ver não dá nada; crime denunciado dá uma estrela **oca** e a polícia vai investigar; só quando um policial reconhece o suspeito a perseguição começa.

## Arquivos

| Arquivo | Papel |
| --- | --- |
| `src/police/WantedSystem.js` | Estrelas (0–6), o **estado** delas e a contagem da fuga. Já existia; ganhou os estados, a 6ª estrela, `report()`, `identify()` e `dropStar()`. |
| `src/police/EvidenceManager.js` | Novo. O perfil do suspeito (`playerProfile`), as câmeras de rua destrutíveis, a troca de roupa/carro/arma e a identificação. |
| `src/police/PoliceAIController.js` | Novo. A máquina de estados de cada unidade, a escalada por nível e a separação de aliados. |
| `src/police/FocusAbility.js` | Novo. O Foco (CapsLock): destaca a polícia por perto através das paredes. O minimapa não mostra mais a polícia. |

Os ganchos nos arquivos que já existiam são pequenos:
- `PoliceManager`: chama o controlador na percepção e na decisão.
- `HeatStateMachine`: grava a descrição e põe a filmagem da câmera em revisão.
- `CrimeExposure`: diz qual câmera viu o crime e ignora as destruídas.
- `Traces`: uma ligação de testemunha vira estrela oca, e a troca de roupa passa por `EvidenceManager.changeOutfit`.
- `game.js`: monta os objetos, faz o laço, tira a polícia do minimapa e não deixa prender com estrela oca.
- `Hud`: as cores das estrelas.
- `KeyBinds`: a tecla do Foco.
- `config.js`: `Config.wanted.display`, `evidence`, `companions`, `focus` e o nível 6.

## Estados das estrelas (`WantedSystem.STATE`)

| Estado | Quando | O que a polícia faz |
| --- | --- | --- |
| `HOLLOW` (oca) | Crime denunciado (testemunha ligou, filmagem chegou), ninguém identificado | Vai ao local e olha em volta; não atira nem prende. A estrela dura `display.hollowLose` s (45) sem te reconhecerem. |
| `SOLID_WHITE` (branca) | Uma unidade vê o suspeito **reconhecido** agora | Persegue e, com armas liberadas, atira. |
| `FLASHING_WHITE` (piscando) | Perdeu a linha de visão há menos de `display.flashFor` s (6) | Vai à última posição conhecida e depois às rotas de fuga prováveis. |
| `RED` (vermelha) | Saiu da perseguição imediata, ainda dentro da área de busca | Patrulha pontos aleatórios da área de busca. |

Na **6ª estrela** (`levels[6].mapWide`) não há raio fixo: a fuga não acelera "fora da área", o radar não desenha o círculo e todas as unidades patrulham uma zona de 380 m em volta da última posição conhecida.

## Identificação (`EvidenceManager.identifySighting`)

Um policial que vê o jogador só o **reconhece** se:
- o **rosto** estiver na ficha, sem máscara, a até `recognizeRange` (16 m);
- o **carro** for o procurado (de qualquer distância);
- a **roupa** bater com a descrição (2 de 3 peças, `Traces.matches`), de perto: até 16 m com estrela oca, 32 m depois que a pista esfriou, qualquer distância logo após perder de vista;
- estiver com a **arma do crime** na mão, de perto;
- ou agir de forma **suspeita**: arma de fogo na mão, máscara na rua, atirando.

Numa perseguição em que nada disso bate (trocou de roupa e de carro), o policial precisa olhar de perto (≤ 16 m) por `reacquire` s (2,5) seguidos. Por isso, trocar de roupa não faz a estrela voltar direto para branca.

Quem vê sem reconhecer fica com `mind.spotted`. Ele se aproxima para olhar (`INVESTIGATE`), mas não persegue, não atira e não passa a posição pelo rádio.

## Evidências (`playerProfile`)

- **Gravação:** acontece quando um crime é exposto (`HeatStateMachine._describe`). Ficam a roupa (menos de balaclava), o carro em que o jogador estava, a arma de fogo na mão e o rosto (sem máscara, visto pela polícia ou câmera). A descrição vale por `evidence.memoryHours` horas de jogo (48).
- **`destroyCamera(id)`:**
  - filmagem ainda em revisão (`cameraReview` = 12 s): nunca é enviada;
  - já enviada com o rosto: o rosto sai da ficha e a estrela oca cai.

  A câmera destruída não grava mais nada. As câmeras são pequenas caixas nas fachadas de banco, joalheria, loja de armas, farmácia e conveniência (uma *thin instance* por câmera, um draw call), e um tiro que passa por ela a destrói.
- **`changeOutfit(id)`:** visto trocando, a descrição vira a roupa nova; fora da vista, a descrição deixa de bater.
- **`switchVehicle(id)`:** visto trocando, o novo carro passa a ser o procurado; fora da vista, o procurado continua sendo o antigo.
- **`discardWeapon(id)`:** a arma do crime saiu do inventário (vendida, confiscada) e o vínculo some.
- **Carro procurado sem estrelas:** um policial que te vê dirigindo o carro procurado te reconhece (1★).

## IA por unidade (`PoliceAIController`)

`unit.aiState` assume um destes estados:
- `IDLE`: patrulha comum.
- `INVESTIGATE`: local denunciado e arredores; ou chegar perto de alguém visto e não reconhecido.
- `CHASE`: vê o suspeito reconhecido.
- `SEARCH`: última posição conhecida e depois rotas de fuga, que são pontos à frente do rumo que o suspeito levava (±35°), encaixados na rua mais próxima.
- `PATROL_ZONE`: pontos aleatórios da área de busca.

A locomoção continua na viatura e no policial (patrulha ou perseguição). O controlador só escolhe o alvo e liga ou desliga o alerta.

**Escalada (`forcesFor`):**
- 1–2★: viaturas e policiais a pé.
- 3★: helicóptero.
- 4★+: bloqueios com tapete de pregos e a SWAT.
- 5★: exército.
- 6★: toda a polícia em alerta.

Antes, a SWAT entrava já na 3★.

**Aliados:**
- `addCompanion(entidade)` registra um aliado.
- `onCompanionsSeparated()`: dois aliados que estavam juntos (< 15 m) e se separam (> 70 m) tiram 1★, uma vez por perseguição.

O jogo ainda não tem um aliado que acompanhe o jogador; a API fica pronta para quando tiver.

## Foco (`FocusAbility`)

- **CapsLock** (dá para trocar em Ajustes › Teclas) destaca por `focus.duration` s (5) os policiais, viaturas e o helicóptero a até 90 m, através das paredes.
- Depois precisa de `focus.cooldown` s (22) para recarregar.
- **Desenho:**
  - Cada unidade ganha um marcador translúcido (cápsula para policial, caixa para viatura), num grupo de renderização próprio com a profundidade limpa.
  - Os marcadores formam um pool de 24 malhas, desligadas quando o Foco não está ativo.
- O minimapa **não recebe mais** a posição de policiais, viaturas, bloqueios nem do helicóptero (nem os cones de visão). A área de busca continua desenhada.

## Exemplo de inicialização e laço

```js
// Construction (Game constructor)
this.wanted = new WantedSystem();
this.heat = new HeatStateMachine(this);
this.wanted.onChange = (n, prev, why) => { this.heat.onWantedChange(this.wanted.hollow ? 0 : n); this._onWantedChange(n, prev, why); };
this.evidence = new EvidenceManager(this);
this.focus = new FocusAbility(this);
// PoliceManager builds its own controller: this.ai = new PoliceAIController(this)

// Per frame (Game update)
this.policeManager.update(dt, ps.pos, ps.vel, this.wanted.level);        // perception → ai.perceive → ai.decide per unit
this.wanted.update(dt, this.policeManager.suspectSeen, hold, rate);       // star state + escape timer
Traces.update(dt, this);                                                  // witness calls → evidence.onReport → HOLLOW
this.heat.update(dt);
this.evidence.update(dt);                                                 // footage review, cameras hit by bullets, vehicle/weapon changes
this.focus.update(dt);                                                    // CapsLock

// Events
this.heat.commit('homicide');                     // crime → CrimeExposure → evidence.onCrime (description) → stars / inquiry / footage
this.evidence.changeOutfit(EvidenceManager.outfitKey(Traces.sig()));   // called by Traces when the outfit changes
// Line of sight broken: nothing to call — wanted.update(dt, false) moves SOLID_WHITE → FLASHING_WHITE → RED by itself
```

## Teste

`tests/119_procurado_evidencias.test.cjs` cobre:
- os estados isolados;
- a estrela oca: sem perfil, com arma na mão, com a descrição batendo;
- a perseguição: vista, perdida, área de busca, roupa trocada de longe e de perto;
- a API de evidências;
- as câmeras: revisão, destruída a tiro;
- a escalada;
- os aliados;
- o minimapa sem polícia;
- o Foco;
- a 6ª estrela.
