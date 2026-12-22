# O submundo: cadeia, justiça, morro, rixas, imprensa, cúpula, disfarces e família

São 25 mecânicas em 12 módulos. Todas vivem na janela Organização (tecla U, ou ORG no celular), no telefone e na rua.

Os livros enviados foram fonte de **tom e de dinâmica social**, não de procedimento. Pessoas e organizações são fictícias.

## Como está montado

`crime/Submundo.js` é a casa dos módulos. Cada módulo se registra com `Submundo.add(id, M)`, e o jogo só conhece o `Submundo`.

| Gancho no jogo | O que chega ao módulo |
|---|---|
| `Game.update` | `update(g, dt)` a cada 0,25 s, e os bondes a cada quadro |
| prompt e E | `prompt(g)`, `interact(g)` |
| `Economy.onDay` | `onNewDay(g)` |
| `WorldMemory.log` | `onEvent(g, e)`: crimes, prisões, fugas |
| `Robbery`, `StoreBurglary`, `Heists`, `Esquemas` | `onScore(g, golpe)` |
| `Phone._act` (ações `s:…`) | `phone(g, ação)`; devolver `null` mantém a mensagem aberta |
| `OrgUI` (ações `s:módulo.ação`) | `html(g)`, `act(g, ação, arg)`, `alert(g)` |
| `Calendar.eventsOn` | `agenda(dia)` |
| `Game._respawn` | `onRespawn(g)` |
| `SaveGame` (`submundo`) | o objeto `M.S` inteiro; save antigo começa de `fresh()` |

`Bondes`, no mesmo arquivo, cria os grupos armados: `chase` vem atrás de você e `guard` protege um ponto. Quem usa são a rixa, a barca, os colegas dos PMs denunciados, a cúpula, o cativeiro e a invasão da boca.

## As 25 mecânicas

| # | Mecânica | Onde |
|---|---|---|
| 1–5 | Cadeia jogável, visita e jumbo, coletivo, fuga, rebelião | `crime/Cadeia.js` |
| 6–7 | Julgamento, delação com consequência | `crime/Processo.js` |
| 8 | Operação grande no morro | `police/MegaOperacao.js` |
| 9–10 | A ronda que não prende, corregedoria | `police/Corregedoria.js` |
| 11, 24 | Repórter investigativa, lenda na imprensa | `world/Imprensa.js` |
| 12 | Escuta e conversa em código | `police/Escuta.js` |
| 13, 14, 16 | Dono do morro, contrapartida social, baile como negócio | `crime/Morro.js` |
| 15 | Rixa que cresce sozinha | `crime/Rixa.js` |
| 17–18 | Escola de samba, cúpula do bicho | `crime/Contravencao.js` |
| 19–21 | Identidades, ladrão cavalheiro, troca pelo falso | `crime/Identidades.js` |
| 22–23 | Ostentação, equipe de especialistas | `crime/Golpes.js` |
| 25 | Família | `player/Familia.js` |

## O que liga uma coisa na outra

- **Prisão → audiência → presídio.** `HeatStateMachine._processArrest` guarda no relatório os crimes, as estrelas e o perfil do `EvidenceManager` antes de limpar tudo. Só vai a julgamento quem caiu com 3 ★ ou mais, ou estava foragido. O iniciante (`Rookie`) não vai.
- **A cadeia não pune duas vezes.** Os prazos da facção e dos amigos andam junto com a pena.
- **Foragido** tem mandado todo dia por 15 dias. Recapturado, a pena que faltava soma na nova.
- **Delação → X9.** A facção abre a situação "caguete", a rede perde 15 de consideração e o entregue vira rixa. Ninguém novo entra na rede, o dono do morro cai e na cadeia só resta o seguro.
- **Fama** muda a apresentação de amigos, o pagamento dos esquemas, o alcance de visão da polícia, o bote e a barca.
- **Golpe → ostentação → bote, inquérito ou sequestro da família.**
- **Provas do gravador** servem à corregedoria e à repórter. Publicadas, ajudam a denúncia e diminuem a vingança.
- **Segredos das festas** viram pista de esquema, data da operação, jogada extra no julgamento ou influência com delegado.
- **Boca** (turno, preço, fiado) multiplica o varejo do `Atacado`.
- **Campeã do Carnaval** dá `Careers.immunity`, a mesma imunidade do patrono da carreira do bicho.

## Testes

- `tests/122_submundo_justica.test.cjs`: prisão, audiência, cela, fuga, delação, corregedoria, escuta, operação ao vivo, imprensa, bondes.
- `tests/123_submundo_rua.test.cjs`: morro, rixas, equipe, cúpula, disfarces, família, painel, celular e save.
