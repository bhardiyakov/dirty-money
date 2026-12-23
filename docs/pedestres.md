# Pedestres: regiões, orçamento, vagas e comportamento (raio de 130 m)

Código: `src/population/*.ts` (TypeScript estrito; `npm run build:water` gera os `.js`). Teste: `tests/142_pedestres_regioes.test.cjs`.

| Arquivo | O que decide |
|---|---|
| `RegionRegistry` | as 26 regiões, a tabela por faixa horária e o mapa de volta aos 8 tipos antigos (`legacyKindOf`, `regionsOfLegacyKind`) |
| `PedestrianBudget` | **quantos**: função pura de hora, fim de semana, chuva, gráfico e regiões em volta |
| `RegionMap` | **que região é aqui**: cada célula de 12 m declara `regionId`, `subZoneType`, `weatherExposure` e `maxLocalSlots` |
| `SlotRegistry` | **onde**: vagas com tipo, exclusivas (`occupiedBy`, `releaseAt`), geradas por pedaço de 48 m |
| `Archetypes` | **quem**: corpo, cor e altura por região e hora |
| `PedestrianStates` | **fazendo o quê**: banco, roda, caminho, lazer, abrigo |
| `PedestrianSystem` | junta tudo: quem sai, quem entra, o que faz depois |

`NPCManager` ficou só com o conjunto de pessoas: `recruit()` tira uma do estoque, `park()` devolve. Morrer, embarcar no ônibus, ficar longe ou
sobrar no orçamento é voltar ao estoque; ninguém é criado nem destruído durante o jogo.

## Quantos

```
teto     = min(70, arredonda(70 × escala do gráfico))            escala: Mínimo 0,25 · Baixo 0,5 · Médio 0,7 (celular 0,5) · Alto 1
região   = tabela[faixa] × calendário × chuva × presença          (no máximo as vagas que existem ali)
total    = min(teto, arredonda(soma × escala))                    repartido por região pelo maior resto (Hamilton)
```

- **Fim de semana**: areia e praças ×2; Centro ×0,3 (menos na madrugada, que já é vazia).
- **Chuva**: ×0,5 na rua; areia zero, e parte dessa gente vai para abrigos livres vizinhos.
- **Fora da conta**, com horário e limite próprios: flanelinhas, baile, pelada e frentistas.
- Mortos e caídos contam no teto. A qualidade automática baixa o teto aos poucos e espera se só houver gente à vista.

## Onde

`sidewalk_path`, `bench_slot`, `social_cluster`, `queue_spot`, `sand_towel_spot`, `viewpoint_spot`, `transit_stop`, `service_point` e `shelter_slot`.
Vaga só existe em chão andável, fora da pista e da faixa, numa zona que não seja `restricted` (mato, encosta sem trilha, pista do aeroporto).
Dois assentos vizinhos são **um** banco. A roda de conversa só nasce onde sobra 1,2 m de passagem ao lado.

Quem chega aparece fora da tela, longe de todos (3,5 m na calçada, 4,5 m para uma roda) e de preferência a menos de 70 m do jogador.
Só depois de carregar ou de um teleporte alguém pode surgir à vista, esmaecendo, a mais de 30 m.

## Fazendo o quê

| Comportamento (`behaviorOf`) | Estado | Como é |
|---|---|---|
| `SIT_BENCH` | `BenchState` (`SIT`) | 30–90 s; muda de postura a cada 6–14 s; solta o banco ao sair |
| `IDLE_SOCIAL` | `GatheringState` (`CHAT`) | 2–4 pessoas; olham para quem fala, gestos curtos e pausas |
| `WALK_COMMUTE` | `CommuteState` (`WANDER`) | vai até esquina, porta de loja ou ponto a 25–95 m; não volta aos últimos 6 lugares; para um pouco ao chegar |
| `LEISURE_STATIC` | `LingerState` (`IDLE`), `JOG`, `SUN`, `SWIM` | vista, vitrine, fila; corrida na pista própria, toalha e mar |
| `WEATHER_SHELTER` | `RoofState` (`SHELTER`) | toldo ou cobertura com vaga; cansou, abre o guarda-chuva |

Os nomes antigos dos estados continuam (`WANDER`, `SIT`, `CHAT`…) porque uns vinte sistemas perguntam por eles. Depois de descansar, a pessoa
anda pelo menos 35–80 s antes de sentar ou conversar de novo.

## Aproximações e o que falta

O pedido não trazia estes valores; estão marcados no código.

- **Prioridade das regiões**: não veio na tabela. Todas valem 1 (`REGION_PRIORITY_FALLBACK`).
- **Reforço noturno** de 16, 13 e 14 no fim de semana: ×1,1 das 17h às 20h e ×1,25 das 21h às 23h.
- **Praia na chuva**: metade do público procura abrigo vizinho; o resto vai embora.
- **Presença**: quem só encosta numa região vê menos gente dela. É a área da região em volta do jogador ÷ a área no miolo dela.
- **Casas e hotéis junto do Centro** não têm linha própria: seguem a região 3 (norte) ou 4 (sul).
- **Quanto se senta, conversa e anda** em cada região (`PedestrianSystem.mixOf`) e os pesos dos arquétipos são ajuste meu.
- **Sem crianças e sem malas**: não há modelo. Família são adultos juntos; passageiro anda sem bagagem.
- **Trânsito e vagas de rua** continuam nos 8 tipos antigos (`Population`): o pedido era só de pedestres.

## Medidas

`PedestrianSystem.telemetry()` devolve, a qualquer hora: ativos, teto e meta, gente por região, comportamentos, separação mínima das aparições,
bancos repetidos, aparições em lugar proibido e o tempo do tick.

Medido em gráfico Baixo (teto 35), num navegador sem placa de vídeo, um por vez, intercalando a versão antiga e a nova duas vezes. O FPS absoluto
é o do desenho por software: serve só para comparar as duas colunas.

| Lugar | FPS antes → depois | `NPCManager.update` médio (ms) | quadro lógico `_update` (ms) | pessoas |
|---|---|---|---|---|
| Centro, 12h | 6,6 / 6,1 → 6,4 / 6,6 | 1,03 / 1,42 → 0,58 / 0,56 | 6,3 / 7,9 → 6,8 / 5,4 | 73 → 37 |
| Orla, 12h | 5,1 / 4,9 → 5,4 / 5,4 | 0,89 / 0,92 → 0,82 / 0,62 | 5,8 / 5,5 → 5,4 / 5,7 | 52 → 37 |
| Vila Colosso, 18h | 5,9 / 5,4 → 6,6 / 6,0 | 1,10 / 1,31 → 1,12 / 0,72 | 7,7 / 8,9 → 6,9 / 7,3 | 72 → 31 |
| Vila Imperial, 3h | 6,0 / 5,5 → 6,3 / 5,6 | 0,63 / 0,69 → 0,19 / 0,28 | 5,5 / 5,7 → 4,3 / 4,5 | 52 → 6 (1 a menos de 130 m) |

- O tick do diretor custa 0,8–1,1 ms em média e até 7 ms (p95) **no primeiro minuto de um lugar novo**, quando as vagas do pedaço são geradas; parado,
  a conta de regiões leva 0,24 ms a cada 0,5 s e o acerto do orçamento 0,008 ms a cada 0,25 s. Montar o mapa de regiões leva 130–190 ms na carga.
- Separação mínima entre aparições: 8,97 m no Centro, 6,78 na favela, 4,36 no calçadão, 3,95 na praça e 4,37 na praia.
- Bancos repetidos: 0. Aparições em lugar proibido: 0 em 182.
- Parados (banco e roda) × andando: 37×46 % no Centro, 45×40 na favela, 51×49 no calçadão, 51×34 na praça e 34×23 na praia (o resto é lazer parado).
- Mato às 3h: 0 pessoas (eram 52). Chuva: 27 de 27 debaixo de cobertura.
