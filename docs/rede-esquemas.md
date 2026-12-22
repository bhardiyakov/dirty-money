# Rede de consideração, esquemas e conversa de rua

Este documento descreve três sistemas e de onde veio cada ideia:

- `npc/Bonds.js`: a rede de amigos;
- `crime/Esquemas.js`: os negócios do crime;
- `npc/TalkLines.js`: o triplo de falas e os assuntos novos do Talk.

Os livros-referência foram usados como fonte de **tom e de dinâmica social**, não de procedimento:

- Laços de Sangue e A Guerra (sintonias, padrinhos, a "Sintonia dos Gravatas");
- Por Dentro do Crime (delegacia, escrivão, advogado, laranjas);
- Abusado e Cidade de Deus (consideração, alcaguete, morador sagrado);
- Tropa de Elite (o arrego);
- Toupeira (o túnel, a empresa de fachada, a polícia que extorque quem enriqueceu);
- Porões da Contravenção (o bicho, "vale o escrito");
- Rota 66 e Lúcio Flávio (a polícia como ameaça, não só como lei);
- Quatrocentos contra Um (o coletivo, o proceder).

Nomes de pessoas e de organizações no jogo são fictícios.

## O que é diferente do mercado

Nos jogos de mundo aberto, o NPC é cenário ou é um vendedor com menu. Aqui é diferente:

- **Qualquer pessoa pode virar contato.** A rua tem memória por pessoa: bom papo soma consideração, desprezo subtrai.
  - Quem gosta de você puxa assuntos de confiança: fofoca, negócio, proceder.
  - Passado o ponto, oferece o número. A amizade nasce dentro da conversa, não de um menu.
  - Quem foi destratado volta cobrando (a mágoa), e a desculpa zera a conta.
- **Consideração é a moeda da relação**, não o dinheiro. Ela é gasta quando o amigo faz algo por você e recuperada com:
  - troca de ideia;
  - agrado;
  - favor feito por você.

  Amigos esfriam se esquecidos e **pedem favores** de volta (reciprocidade).
- **A rede é social, não uma lista de serviços:**
  - quem apresenta vira **padrinho** e responde pelo afilhado;
  - amigo maltratado pode virar **X9**;
  - descobrir o rato é um trabalho de investigação: a fofoca da rua ou o olheiro.
- **O crime é feito de gente.** Cada esquema exige ofícios específicos na rede. O risco diário depende:
  - da consideração de cada envolvido;
  - de haver um traidor na equipe;
  - de a polícia estar investigando.

## Rede (máx. 10 amigos)

| Ofício | Habilidade (custo em consideração · espera) | Ligação no jogo |
|---|---|---|
| ⚖️ Advogado | Acompanhar meu caso (12 · 3 dias); habeas corpus automático após a prisão (metade da fiança volta) | `heat.lawyerUntil`, `Bonds.afterArrest` |
| 🗂️ Escrivão | Sumir com o inquérito (25 · 4 dias) | `heat.record.clear()` + `_settle()` |
| 👮 PM do arrego | Aliviar a barra: −1 ★ ou pressão do morro −30 (15 · 1 dia) | `wanted._set`, `Standing.heat` |
| 🪪 Despachante | Documento novo (15 · 3 dias); chip bucha, anti-grampo (R$ 600) | `Traces.desc`, `evidence.clear()`, `Bonds.burnerUntil` |
| 💱 Doleiro | Lavar até R$ 40 mil a 18% (4 · 1 dia) | `inventory.cash → clean` |
| 💍 Receptador | Desovar as joias a 85% | `inventory.jewels` |
| 🔧 Mecânico | Esquentar o carro: a polícia esquece o veículo | `evidence.playerProfile.vehicleId` |
| 👀 Olheiro | Vigia por 24 h (avisa a polícia a 55 m); descobrir o X9 | `Bonds.update`, `f.known` |
| 🩺 Enfermeira | Cura sem ficha de hospital | `player.hp` |
| 🦁 Bicheiro | Prêmio frio: lava até R$ 10 mil a 10% | — |
| 🚛 Matuto | Conta de uma carga: abre a pista do roubo de carga | `Esquemas.lead('carga')` |
| 🏪 Comerciante | Álibi: apaga o último crime da ficha | `record.crimes.pop()` |

**De onde vem o ofício.** Depende do papel de quem virou amigo:

- policial → PM ou escrivão;
- traficante → olheiro, matuto ou receptador;
- atendente → comerciante ou doleiro;
- outros papéis → pelo lugar (favela, centro, porto, praia).

**Apresentação.** Exige 50 de consideração e custa 10. O apresentado chega com consideração alta e um padrinho.

**Diário:**

- amigo sem notícia há 3 dias ou mais: −1;
- 30% de chance de um pedido de favor, com prazo de 2 dias (ajudar: +12 a +20; negar: −12; deixar vencer: −8);
- chance de X9 = `(20 − consideração)%`, só com a ficha suja, ×0,6 para quem é do crime e ×0,35 para os demais. A caguetagem abre inquérito e custa −20 ao padrinho.

**Grampo.** Com a polícia em INVESTIGATION, cada ligação de contato no celular tem 15% de virar prova. O chip bucha zera esse risco.

## Esquemas

| Esquema | Requisitos | Prazo | Resultado | Risco base/dia |
|---|---|---|---|---|
| 🕳️ O Túnel | pista + comerciante, mecânico, matuto + R$ 60 mil | 6 dias | R$ 380–720 mil (dinheiro quente) | 4,5% |
| 🚛 Roubo de carga | pista + matuto, receptador + R$ 12 mil | 2 dias | R$ 45–95 mil | 7% |
| 💸 Agiotagem | R$ 10 mil | 5 dias | ×1,45 menos calote (8% com cobrador; 25–40% sem) | 3% |
| 📱 Celular na cadeia | advogado + R$ 6 mil | 2 dias | R$ 14–22 mil e +4 de conceito na facção | 9% |
| 🍊 Laranja | comerciante + R$ 8 mil | contínuo | lava até R$ 6 mil/dia (12%) | 2% |
| 🦁 Ponto do bicho | bicheiro + R$ 15 mil | contínuo | R$ 900–2.400/dia | 3,5% |
| 🤝 Arrego | PM amigo | contínuo | R$ 1.500/dia | — |

**Efeito do arrego.** `HeatStateMachine.isCorruptZone()` passa a valer em toda a cidade: crime que a polícia não viu ao vivo não vira inquérito. Também reduz a pressão do morro em 5 por dia. Se faltar o pagamento, o acordo acaba, o PM perde 20 de consideração e a pressão sobe 40.

**Risco do dia.** Base, mais:

- +4% se houver INVESTIGATION;
- +15% por X9 na equipe;
- +(30 − consideração)/300 por amigo frio;
- +8% por amigo que saiu da rede.

Ao cair: perde-se o investimento, a polícia registra a evidência (`fileEvidence`) e o rato da equipe aparece.

**O bote.** Acontece com dinheiro vivo de R$ 150 mil ou mais, ou com o dinheiro do túnel nos últimos 5 dias, com 30% de chance por dia. O Sargento Brito manda o recado pedindo 30% do dinheiro vivo:

- pagar encerra o bote;
- recusar sem advogado traz 3 ★;
- recusar com um advogado amigo de 40 ou mais de consideração faz os policiais recuarem.

## Conversa de rua (Talk + TalkLines)

| | Antes | Agora |
|---|---|---|
| Assuntos (falas que o NPC puxa) | 118 | 376 |
| Caminhos (assunto × resposta) | 472 | 1.504 |
| Falas de resposta do jogador | 64 | 257 |
| Combinações assunto × fala de resposta | 1.246 | 10.095 |
| Reações | 56 | 99 |

Assuntos novos:

- `gossip`: bem ouvida, pode entregar o X9;
- `deal`: topar dá a pista de um esquema;
- `proceder`: concordar dá +0,5 de conceito ao irmão batizado;
- `grudge`: só sai pela memória; a desculpa zera;
- `bond`: encadeado quando a consideração passa de 24.

Teste: `tests/121_rede_esquemas.test.cjs`.
