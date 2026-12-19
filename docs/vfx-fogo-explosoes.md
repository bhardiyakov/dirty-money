# Fogo e explosões na GPU (VfxManager)

`src/render/VfxPresets.js` (os números) e `src/render/VfxManager.js` (o pool) desenham as explosões de carro, de foguete
(`Rockets._airBoom`) e de barril/`boomAt`, e o fogo que fica no chão. O orçamento é fixo: tudo nasce na abertura do jogo e é
reusado. No impacto nada é criado nem destruído.

## As camadas

Explosão (8 camadas, na ordem do estouro):

| camada | o que é | textura | mistura | capacidade |
|--------|---------|---------|---------|------------|
| flash | o clarão branco de 0,1 s, 5–8 m | flare | aditiva | 3 |
| core | o núcleo incandescente, ~0,25 s | flare | aditiva | 16 |
| fire | a bola de fogo: sobe, cresce e esfria (branco → laranja → vermelho → fuligem) | `fire` 4×4 | aditiva | 72 |
| plume | a coluna de fogo que sobe do centro (o "cogumelo") | `fire` 4×4 | aditiva | 32 |
| smoke | a fumaça escura, acesa de laranja por baixo no começo, até 9 m | `smoke` 4×4 | normal | 56 |
| sparks | faíscas e estilhaços esticados que caem em arco | flare | aditiva | 128 |
| embers | brasas que flutuam e tremulam no ar quente | flare | aditiva | 64 |
| dust | o anel de poeira que a onda de choque levanta rente ao chão | `smoke` 4×4 | normal | 32 |

Fogo contínuo (carro em chamas, fogo no chão), 4 camadas:

| camada | o que é | textura | capacidade |
|--------|---------|---------|------------|
| flame | as línguas de fogo: o flipbook toca em loop (2,5× por vida) | `flame` 4×4 | 64 |
| flameCore | o miolo quase branco da base | `flame` 4×4 | 32 |
| fireEmbers | brasas subindo com turbulência | flare | 24 |
| fireSmoke | a coluna de fumaça | `smoke` 4×4 | 48 |

As texturas são procedurais (nenhum arquivo): um campo fbm periódico (128², 5 oitavas) vira três flipbooks 4×4 na abertura.
`fire` é uma bola de fogo com bordas irregulares, `smoke` uma nuvem fofa e `flame` uma língua de fogo. Na `flame`, o ruído rola
para cima ao longo das 16 células e fecha o loop sem emenda. A turbulência é um `noiseTexture` da GPU (`noise` no preset): as
partículas ondulam sem nenhum custo de CPU. O carro e o fogo no chão usam a GPU; as chamas e a fumaça antigas da CPU só aparecem
quando não há vaga no pool. A luz do fogo tremula (três senos) e disputa a mesma PointLight com as explosões.

Luz opcional: até `BUDGET[nível].lights` PointLights (0 no Low/Medium, 1 no High, 2 no HD). Cada luz pega o clarão mais forte do
quadro (intensidade que resta ÷ distância) e cai ao quadrado em `lightTime` (0,45 a 0,9 s).

## O orçamento

`VfxPresets.LIMITS` são os tetos duros, e `validate()` confere todo preset contra eles (o teste `vfx` exige a lista vazia):

- partícula ≤ 14,5 m × escala ≤ 1,6;
- vida ≤ 6 s;
- janela de emissão ≤ 0,25 s;
- capacidade ≤ 128 por sistema;
- 12 explosões e 8 fogos no máximo;
- nem nasce além de 380 m;
- metade da densidade e nenhuma faísca além de 160 m.

`VfxPresets.BUDGET[nível]`:

| nível  | explosões | fogos | luzes | densidade | flipbook |
|--------|-----------|-------|-------|-----------|----------|
| low    | 4         | 3     | 0     | 0,5       | 256 px   |
| medium | 6         | 4     | 0     | 0,75      | 256 px   |
| high   | 8         | 6     | 1     | 1         | 512 px   |
| hd     | 12        | 8     | 2     | 1         | 512 px   |

Pool cheio: a vaga menos importante cede. A nota de cada vaga soma três termos:

- 2 se já está apagando;
- a fração da vida que já passou (`t/duração`);
- a distância ÷ 160 m.

Se a explosão NOVA for menos importante que a pior vaga, ela é descartada e a vaga fica com a que já estava.

## Por que assim (o que o Babylon 6.40 faz por baixo)

- **Vaga parada = custo zero.** A vaga sai de `scene.particleSystems` (troca com o último e pop) e volta no disparo. A cena nem anima
  nem desenha o que não está na lista.
- **O emissor é um Vector3.** Se o emissor fosse um nó (TransformNode), `RenderingGroup.renderParticles` só desenharia o sistema com
  o nó entre as malhas ativas da câmera. Um nó sem malha nunca entra lá.
- **A rajada na GPU.** `start()` não zera o relógio interno do `GPUParticleSystem`, então `targetStopDuration` só vale na primeira
  vez. `reset()` libera os buffers, e o próximo impacto alocaria de novo. Por isso a rajada é feita assim:
  - `activeParticleCount = n` e `emitRate = 1e5`: todas nascem no primeiro quadro desenhado;
  - o `stop()` vem da janela do VfxManager, e só depois de um render (`settle()`).
  
  A GPU emite no draw: num quadro lento, com vários updates antes do desenho, um stop pelo relógio sozinho perderia a explosão inteira.
- **Escala por disparo em `scaleX/Y`.** No GPU o gradiente de tamanho É o tamanho (absoluto). A potência da explosão vai em
  `minScaleX..maxScaleY`, e o tamanho base fica em 1.
- **Unidades do mundo.** `updateSpeed = 1/60`: a idade anda em segundos e a velocidade em m/s.
- **Flipbook procedural.** Um canvas 4×4 de nuvens com semente fixa, enviado com `update(false)`: a linha de cima do canvas é a
  célula 0, como os dois shaders esperam.
- **Sem GPU.** `GPUParticleSystem.IsSupported` falso (sem transform feedback nem compute) faz o pool cair em `ParticleSystem` (CPU)
  com metade da capacidade. A rajada vira `manualEmitCount`. O teste força esse caminho com `new VfxManager(scene, { forceCpu: true })`.
- **Zero alocação no quadro.** `update()` e os `spawn*` não criam objetos: sem closures e sem `new Vector3`. A posição é copiada para
  o ponto da vaga, e `VfxManager.at(x, y, z)` é um rascunho reusado. `stats()` devolve sempre o mesmo objeto.

## Ajustes (onde mexer)

- **Overdraw** (o custo que manda: partículas grandes e aditivas cobrindo a tela):
  - os gradientes `size` de `fire`/`smoke`/`fireSmoke`;
  - `LIMITS.maxParticleSize` e `maxScale`;
  - `BUDGET.density` e as contagens de `EXPLOSIONS`.

  A fumaça (mistura normal, vida longa) é a camada mais cara de perto.
- **Luzes:** cada uma é um termo a mais no shader de TODO material iluminado, o tempo todo, mesmo apagada. Por isso elas nascem
  ligadas com intensidade 0: ligar ou desligar uma luz no impacto recompilaria os materiais (o tranco). Para tirar o custo, zere
  `BUDGET.high.lights`.
- **Flipbook:** com 256 px as células têm 64 px; com 512 px, 128 px. Mais resolução só aparece com a explosão enchendo a tela, e a
  memória é 4× (256 KB → 1 MB).
- **Pool:** `BUDGET.explosions`/`fires`. Cada vaga são 4 (ou 2) sistemas parados fora da cena: o custo é só memória de GPU (capacidade ×
  ~100 B).

## Só a GPU, e o tremor de tela

- **As chamas e a fumaça antigas (CPU) saíram das explosões.** `CarDamage._burst`, os `puffs` da explosão, as chamas e a fumaça do
  fogo no chão e as de `Rockets._airBoom` só rodam sem o VfxManager (`!g.vfx`) ou, no fogo do chão, quando o pool não deu vaga
  (`G.vfx < 0`). Medido no navegador dos testes: o update do dano dos veículos caiu de 16 ms para 6 ms nos 60 quadros depois de uma
  explosão.
- **Tremor de explosão** (`CompassCamera.quake(trauma, dx, dz)`, em `core/camera.js`), no modelo do "trauma" de Eiserloh (GDC 2016):
  - cada estouro soma trauma (0..1), que cai em linha reta (`QUAKE.decay`, 1,25/s);
  - a amplitude é trauma²: perto é forte, longe é só um arrepio, e o fim some liso;
  - o movimento é ruído suave (senoides de frequências incomensuráveis), não um sorteio por quadro;
  - a câmera GIRA (arfagem 2,9°, guinada 2°, rolagem 4° no trauma 1), sobe e desce 0,22 m e leva um tranco para longe do estouro;
  - `CompassCamera.blastTrauma(potência, distância, raio)` dá o trauma; um carro a 12 m chega a ~0,86 (≈3,5° de rolagem);
  - desligar **Ajustes › Balanço da câmera** tira o tremor (enjoo); o clarão do ScreenFx continua;
  - os números ficam em `CompassCamera.QUAKE`.

## O teste

`tests/109_vfx.test.cjs` (`vfx`) confere:

- os presets validados e a classe GPU;
- o pool reusado: os mesmos `uniqueId`, e nenhum sistema novo em 30 explosões;
- o teto: ativas ≤ orçamento, com reciclagem e descarte;
- o descarte por distância;
- o teto de luzes;
- a volta ao repouso: nenhuma vaga ativa, nada na lista da cena, luzes em 0;
- os fogos por id (mover, soltar, apagar);
- o caminho CPU;
- o `dispose()`: zero sistemas, luzes e texturas que sobram.

No Chromium por software (~1 quadro/s), o Babylon deixa o `getAnimationRatio()` chegar a ~60. Uma partícula curta nasce e morre entre
dois quadros desenhados, então o teste confere o estado e não os pixels.

## Tiros: faísca por material, clarão, traçante e coice

- **Faísca pelo material** (`SparkFx.hit`, chamado pelo `Combat` onde a bala para):
  - metal faísca em 60% dos tiros (`SparkFx.SPARK_CHANCE.metal`): lataria de carro, poste, placa, contêiner, bomba de gasolina,
    grade e portão de chapa;
  - concreto faísca em 30% (`SPARK_CHANCE.concrete`): prédio, muro, asfalto, calçada e o chão dos interiores;
  - terra, grama e areia nunca faíscam: só levantam pó da cor do chão.

  O material vem de `SparkFx.obstacleMat`: o campo `mat` do obstáculo, a grade (`fence`), o portão (`gate`), e o que tem menos de
  0,6 m dos dois lados conta como metal. O chão vem de `SparkFx.groundMat`, que usa `Footsteps.surfaceAt`, o mesmo chão que os
  passos ouvem.
- **Como é a faísca:**
  - no metal: um cone quase branco, fino e rápido;
  - no concreto: 3 a 5 riscos laranja, curtos;
  - nos dois casos ela sai espelhada na superfície (o ricochete), voa com gravidade e quica no chão.

  Todo impacto solta pó; o reboco solta também lascas, que caem. O clarão redondo no ponto do impacto só aparece quando houve faísca.
- **Fitas viradas para a câmera** (`ParticleStreaks._streak`): faísca, traçante e fogo do cano eram quads deitados no chão (sobra da
  câmera de cima). Com a câmera baixa de 3ª pessoa, eles eram vistos de lado e viravam um fio. Agora a largura fica perpendicular ao
  eixo E à linha até o olho. Os halos do `Combat` usam `GlowBatch.billboard` e também ficam de frente para a câmera.
- **Fogo do cano:**
  - a estrela sai na inclinação do tiro;
  - um clarão redondo pequeno aparece por cima;
  - faíscas saem em cone;
  - o clarão ilumina em volta por 60 ms com `VfxManager.flash`, que usa as mesmas luzes pré-criadas das explosões (0 no Low/Medium,
    1 no High, 2 no HD), sem criar luz e sem recompilar material;
  - a pistola com silenciador não acende luz.
- **Traçante:** a fita tem até 4,2 m, com a ponta quente e um halo na frente.
- **Coice** (`CompassCamera.recoil`, só nos tiros do jogador):
  - o cano sobe por um impulso de arfagem proporcional a `Config.aim.kick` (AK ≈ 1°, escopeta ≈ 4°) e volta por mola
    (`CompassCamera.RECOIL`);
  - a rajada soma o impulso, com teto;
  - desligar Ajustes › Balanço da câmera tira o coice.
- Teste: `tests/110_tiros.test.cjs` (`tiros`).
