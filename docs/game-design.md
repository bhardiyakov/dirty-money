# Dirty Money: a passada de game design

Base desta passada:
- *100 Principles of Game Design* (Despain et al.);
- *Fundamentals of Game Design* (Adams);
- *Procedural Generation in Game Design* (Short e Adams, orgs.).

## O diagnóstico

O jogo tem **largura de sobra**: polícia de 5 estrelas, facções, lavagem, imóveis, 5 carreiras, império, bancos, corridas,
minijogos e uma cidade enorme. O que faltava não era mais um sistema. Faltava o **ciclo central** (100P, *Core Gameplay Loop*):
a coisa de 1 a 5 minutos que o jogador faz, repete e quer repetir de novo.

Sem ele, três problemas apareciam:
- **"E agora?"** O jogador abre o jogo e não sabe o que fazer. O quadro de missões existia só na boca de fumo, e as carreiras
  ficavam escondidas num menu. Isso fere o *Advance Organizers* e o *Ten Minutes of Sustained Attention*.
- **Sistemas que não se tocam.** Furtar, tomar carro, assaltar loja, fugir, rachar e raspar no trânsito eram verbos soltos, cada
  um com o seu prêmio. Faltava *Synergy*: um motivo para combinar os verbos.
- **Castigo de veterano para o novato.** Na primeira prisão o jogador perdia todas as armas, e na primeira morte, metade do
  dinheiro e os suprimentos. Isso fere *Errors Without Punishment*, *Punishment* e *Loss Aversion*: perder tudo na primeira hora
  faz o jogador desistir, não aprender.

## O que mudou

### 1. CORRES: o ciclo central (`src/player/Corres.js`)

```
escolher (3 ofertas) → arriscar (o verbo + as regras) → sair inteiro → receber (nota + moral) → próximo corre, maior
```

| Princípio (livro) | Como aparece no jogo |
|---|---|
| *Core Gameplay Loop*, *Ten Minutes of Sustained Attention* (100P) | Cada corre dura de 1 a 6 minutos e sempre há o próximo no quadro. A tecla **J** abre o quadro; no celular, o botão **CORRE**. |
| *Hick's Law*, *Information*, *Transparency* (100P) | Sempre **3 ofertas**, de verbos diferentes. Cada cartão mostra o prazo, a distância, as regras extras e o prêmio já com a moral. |
| Gerar por **módulos** ortogonais e com impacto equivalente (PG, cap. 4); dosar *boredom × chaos* (PG, cap. 2) | Corre = **verbo × lugar × modificadores × raridade**. São 7 verbos (entrega, puxada, limpa, fita, fuga, racha, raspão) que usam o que o jogo já tem. São 4 modificadores, cada um mudando uma regra só e pagando na medida: ⏱ relâmpago +45%, 👻 sem alarde +50%, 🛡 inteiro +35%, 🏎 bônus 120 opcional +25%. |
| *Variable Rewards*, *Skinner Box* (100P); *Fairness* | A raridade é sorteada: comum ×1, raro ×1,6, épico ×2,5, lendário ×4 com 2 kits. O **pity timer** garante um épico a cada 6 ofertas sem nenhum: a sorte varia, mas nunca é injusta. |
| *Feedback Loops*, *Risk Assessment*, *Loss Aversion* (100P) | **Moral na pista**: cada corre feito em seguida soma +15% em dinheiro e XP, até ×2,5. Falhar, ser preso, morrer ou largar o corre zera a moral. Quanto mais alta, mais dói perder: é o "só mais um". |
| *Sense of Accomplishment*; *Hard Fun* (Lazzaro, *Four Keys to Fun*) | **Nota S/A/B**. A nota S pede terminar na primeira metade do prazo sem se machucar e paga ×1,3. Dá motivo para fazer de novo, e melhor. |
| *Flow*, *Learning Curve* (100P); *Automated Game Tuning* (PG, cap. 24); dificuldade dinâmica (Fundamentals, cap. 13) | O **ritmo** vai de 0 a 1: sobe quando o jogador acerta (mais com nota S) e desce quando erra. Distâncias, alvos e prazos acompanham, e quem joga bem vê um pouco mais de épico. |
| *Learning Curve*, *Instant vs. Delayed Gratification* (100P) | A **primeira oferta da vida** é uma entrega rara e folgada, sem regra extra e com o GPS já marcado. A primeira vitória vem nos primeiros minutos. |
| *Pacing*, *Interest Curve* (100P) | A cada 4 minutos de jogo, a oferta mais antiga dá lugar a uma nova, com o toque do celular. Quem ainda não abriu o quadro recebe 3 lembretes espaçados. |
| *Wayfinding*, *Affordance Cues* (100P) | O corre em andamento vai para a linha de objetivo, com a seta na tela, o prazo e os ícones das regras. A entrega anda em dois passos e o GPS segue os dois. |
| *Synergy* (100P) | Os corres usam os mesmos verbos das carreiras, dos desafios do dia e das metas. O desafio do dia "Faça N corres" puxa o quadro, e o XP sobe o nível da árvore de habilidades. |

O progresso é **lido** do que o mundo já registra (`WorldMemory`: furtos, assaltos, carros tomados, assalto a loja, fuga), mais
o contador de raspadas (`Daily.life.nearMiss`) e as estatísticas das corridas. Nenhum sistema antigo precisou de gancho.

### 2. Primeira viagem: o castigo cresce com a experiência (`src/player/Rookie.js`)

| Princípio | No jogo |
|---|---|
| *Errors Without Punishment*, *Punishment*, *Loss Aversion* (100P); Fundamentals, cap. 13 (a punição ensina, não expulsa) | Até o nível 8, as **3 primeiras quedas** são leves. **Preso**: o defensor público devolve as armas e a fiança cai pela metade. **Morto**: o hospital cobra 15% em vez de 50%, e os suprimentos ficam. A tela diz quantas proteções sobram. A ficha, as estrelas e a condicional continuam iguais. |

### 3. A cidade como palco (rodada anterior, mesma direção)

| Princípio | No jogo |
|---|---|
| *Environmental Storytelling*, *Theme* (100P); *Game Worlds* (Fundamentals, cap. 8) | Arranha-céus de 22 a 44 andares no centro, com recuo, casa de máquinas e mastro. Ruas de casas brasileiras com muro colorido, grade, portão de garagem e telhado de telha. A cidade diz onde está o dinheiro (centro e orla) e onde se vive (bairros). |
| *Spatial Awareness* | Mais carros nas ruas (40 andando e 18 estacionados): puxada, raspão e fuga precisam de trânsito. |

## Como medir (testes de jogo)

- `tests/105_corres` cobre:
  - o quadro: 3 ofertas, a primeira entrega rara, o GPS e a linha de objetivo;
  - a entrega em dois passos, com a nota S paga;
  - a moral que multiplica e a falha por prazo, que zera a moral e baixa o ritmo;
  - a regra "sem alarde";
  - a limpa contada pelos eventos;
  - a distribuição da raridade, o pity e o save.
- Para medir com jogadores: tempo até o 1º corre (meta: menos de 3 min), corres por sessão, maior moral por sessão e taxa de
  abandono do quadro (ofertas vistas e não aceitas).

## Próximos passos (por impacto)

1. **Rival nomeado** (PG, caps. 19 e 21, narrativa emergente). O `RivalArc` já existe. Ligá-lo aos corres: o rival "rouba" um
   corre lendário do quadro e o jogador pode tomá-lo de volta.
2. **Corres encadeados** (*Interest Curve*). Três corres de um mesmo contato formam uma história curta, com um final maior.
3. **Território disputável** (análise anterior, item 7) como meta de fim de jogo para a moral alta.

## Puzzles (`src/minigames/Puzzles.js`)

Base: *Fundamentals of Puzzle and Casual Game Design* (Adams) e os oito passos de Scott Kim. Os outros minijogos do crime testam
reflexo (a fechadura do carro). Os puzzles testam **raciocínio** e entram onde o tema pede: o arrombador ouve o segredo do cofre,
e o eletricista desvia a energia da caixa de força.

| Puzzle | Onde | Regras (tabuleiro · peças · jogadas · vitória) |
|---|---|---|
| 🔐 **Cofre: ouvir o segredo** (classe *combination lock* e dedução) | Cofres de casas e lojas arrombadas | Segredo de 3 a 5 dígitos diferentes. Cada tentativa devolve ● (certo no lugar) e ○ (certo fora do lugar). Esgotar as tentativas trava o cofre e só sobra a força (o tempo e o barulho de antes). |
| ⚡ **Caixa de força: desviar a energia** (classe *construction / connection*) | Grande Assalto (carreira Ladrão) e sede do banco | Grade de peças de fio. Um clique gira a peça. Vence quando todos os sensores estão ligados ao painel ⚡, sem ponta solta. Giros demais dão curto e chamam a polícia. |

| Princípio do livro | Como aparece |
|---|---|
| Simplificar (passo 2) | Dígitos sem repetição. Peças iguais numa grade. Um clique é um giro. Sem destreza e sem pressa: o mundo espera atrás da janela. |
| Gerado, mas **sempre solúvel** (passo 5; "o gerador nunca pode criar uma fase impossível") | O circuito nasce da solução (árvore geradora a partir do painel) e só depois é embaralhado. O teste confere 60 fases geradas. |
| **Vitória pelo estado**, não pelo caminho ("check the victory condition, not the way she achieved it") | O circuito vale com qualquer combinação de giros que feche tudo. O cofre abre com o segredo, seja qual for o caminho até ele. |
| O computador ajuda: registra, desfaz, mostra | Desfazer ilimitado no circuito. O que já tem energia acende na hora. O cofre guarda o histórico das pistas e tem um bloco de notas para riscar dígitos. |
| Dicas para não travar (casual) | 🩺 O estetoscópio revela um dígito (custa 2 tentativas). 💡 Uma peça certa no circuito. Usar dica limita a nota a ★★, mas nunca impede a vitória. |
| Notas parciais (★ a ★★★, como Angry Birds) | Circuito: ★★★ no "par" (o mínimo de giros). Cofre: ★★★ em até metade das tentativas. XP pelas estrelas. |
| Sequência em **dente de serra** (passo 7) | A dificuldade sobe a cada vitória e, a cada 4, vem um puzzle mais fácil para respirar (`Puzzles.saw`). |
| Recompensa no fim | Faixa "PUZZLE RESOLVIDO" com fanfarra e as estrelas. Os recordes ficam em Menu › Status e no save. |

## UX/UI (Brewer, *The Pocket Mentor for Video Game UX/UI*)

| Princípio | O que mudou |
|---|---|
| Todo input pede resposta; regra do pico-fim | Com a **Tela limpa** ligada, as faixas de resultado que o jogador conquistou (corre, puzzle, missão, trabalho, nível, patente, fuga) agora aparecem em versão compacta. Os avisos de sistema (meta, desafio do dia) continuam ocultos. |
| Consistência e linguagem do jogador | O mapa mostra "VOCÊ" e "Sua casa" no lugar de "PLAYER" e "Safe house". |
| Layout responsivo / telas pequenas | O tabuleiro da caixa de força se ajusta à altura da tela, e o cofre tem um layout compacto para celular deitado, com teclado e pistas sem rolagem. |
| Ajuda contextual e onboarding | O Guia ganhou os capítulos **Corres (quadro de trampos)** e **Cofres e caixas de força**, com regras, controles e o custo de cada dica. |

## Crime organizado (pesquisa: *A Guerra*; tese *Ganhou, leva…* sobre o jogo do bicho; apostila *Estelionato e suas nuances*)

O objetivo foi transformar o crime organizado em **sistemas com regras próprias**, e não em cenário. Tudo fica no painel **Organização** (tecla `U`; no celular, `☰ › ORGANIZAÇÃO`).

| Fonte | Mecânica no jogo | Arquivo |
|---|---|---|
| Filiação por batismo, padrinhos como fiadores | Morador → Companheiro → Irmão batizado → Sintonia → Geral da quebrada. O batismo exige conceito, patente na boca e padrinhos (o gerente da boca, a comunidade, a disciplina, alguém da cela). | `src/crime/Faccao.js` |
| Mensalidade ("cebola"), suspensão de 90 dias e depois expulsão | Cebola semanal: atraso dá gancho, e sem pagamento vem a exclusão. Preso não paga; em guerra ela é suspensa. | `Faccao.js` |
| Rifas como fonte de caixa | Bilhetes a cada 14 dias para vender na quebrada; o que não vender sai do bolso. | `Faccao.js` |
| Salves (ordens escritas) | Ordens com prazo, lidas do que o jogo registra: serviços, corres, carga, rifa, ajuda, guerra. | `Faccao.js` |
| Estatuto, "o certo", debates, "conscientizou" | Quebrar uma regra abre uma **situação** e você vai à **ideia** em 3 rodadas (resposta, quem fala, proposta). Testemunha pesa, mentir com testemunha é pior e a vítima define a reparação. Veredito: conscientizou → reparação → gancho → exclusão → cobrança. | `Faccao.js` |
| Sintonias temáticas (Progresso, Rifa, Cebola, Gravatas, Ajuda, Disciplina) | Funções com salário e bônus. Na **Disciplina** você julga os casos dos outros, e a proporção entre pena e erro é a regra do minijogo. | `Faccao.js` |
| Banco de apoio (microcrédito do crime) | Empréstimo de 10% em 7 dias; atraso vira calote. | `Faccao.js` |
| Advogados da facção, delação | Irmão preso paga menos fiança e não perde as armas. O delegado pode oferecer delação: a fiança volta, mas a família pode descobrir. | `Faccao.js` + `HeatStateMachine` |
| Guerra e trégua entre facções; flexibilização do batismo na guerra | Relação paz/tensão/guerra/trégua: matar rivais esquenta o clima. Em guerra, um padrinho basta, a cebola fica suspensa, as rotas ficam mais caras e as bocas são atacadas. | `Faccao.js` |
| Atacado × varejo, consignação, rotas da fronteira (estrada, rota caipira, porto) | Rotas com capacidade, frete e risco de apreensão (guerra, estação, influência no porto). Consignado 25% mais caro. O calote por apreensão é avaliado como circunstancial. Minerais para estocar e varejo diário. | `src/crime/Atacado.js` |
| — (laço central) | A carga que chega vira a oferta **Carga** no quadro de corres. | `Corres.js` |
| 25 bichos, extração com 5 prêmios, modalidades, "vale o escrito", desconfiança de fraude | Pule com grupo 18×, dezena 60×, centena 600× e milhar 4000×, na cabeça ou do 1º ao 5º, e palpites do sonho e do jornal. O banqueiro pode ter a banca **estourada**, pode contratar **descarga** ou mexer no resultado (com risco de escândalo); calote no ganhador custa os pontos. | `src/careers/BichoDraw.js` |
| Art. 171: fraude, vantagem e prejuízo; fraude bilateral; tentativa | Vítimas com perfil e roteiro certo para cada um. A ganância da vítima não livra o golpista, e golpe travado pelo banco fica na tentativa. | `CareerScam.js` |
| § 5º (representação, Lei 13.964/19), § 4º (idoso, pena em dobro), competência pelo domicílio (Lei 14.155/21) | A vítima decide se faz B.O. (vergonha pesa). Idoso de 70+ não precisa representar e conta em dobro. Há um inquérito por delegacia do bairro da vítima: espalhar as vítimas é estratégia, e inquérito cheio vira mandado. Reparar o dano tira o B.O. | `CareerScam.js` |

Os nomes das facções do jogo são fictícios, e o material serviu como referência de *estrutura* (regras, incentivos, riscos), sem reproduzir casos ou pessoas reais.
