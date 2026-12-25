# Água 3D: ondas, profundidade, orla, nado e empuxo no Havok

A água perto da câmera (mar, orla, lago, Lagoa, rios) é uma malha em anéis que se mexe com 4 ondas de Gerstner no vertex shader. É
transparente: embaixo dela há um fundo de verdade e o corpo inteiro de quem está na água. A física faz a MESMA conta das ondas na CPU
para o empuxo dos barcos (por probes, no Havok) e para quem vadeia e nada. Os parâmetros das ondas vêm do laboratório interativo, no
formato do JSON que ele exporta; o resto fica em `Config.water` e `Config.sea3d`.
`?mar=0` volta ao mar antigo.

## Arquivos

| Arquivo | O que é |
|---|---|
| `src/water/seaState.ts` | `SEA_STATE`: o JSON do laboratório (ondas, física, cores, malha), tipado |
| `src/water/waves.ts` | `SeaWaves`: a **fonte de verdade**. Dela saem o uniforme da GPU, a altura da água na CPU, a máscara da orla e o relógio |
| `src/water/waterMath.ts` | `WaterMath`: a conta que todo mundo divide — o fundo, a onda, o contato com a água e o estado (`computeSubmersionState`) |
| `src/water/waterMaterial.ts` | `SeaShading` (o GLSL das ondas, gerado a partir do `SeaWaves`) e `SeaClock` (a textura do relógio para o plano distante) |
| `src/water/waterShader.ts` | `WaterShader`: o GLSL da água perto da câmera (Beer-Lambert, refração, espuma) |
| `src/water/WaterSystem.ts` | `WaterSystem`: a malha em anéis, o fundo, a cena submersa (cor + profundidade) e o `dispose()` |
| `src/water/AquaticLocomotionController.ts` | Quem está na água: estados, velocidade, mola, inclinação e a altura do corpo por clipe |
| `src/water/waterDebug.ts` | `WaterDebug`: o painel `?agua_debug=1` |
| `src/water/buoyancy.ts` | `Buoyancy`: registra corpos flutuantes e aplica o empuxo e o arrasto por probe |
| `src/water/sea.ts` | `Sea`: a ligação com o jogo (cena, física, câmera, hora do dia, barcos, caixas de teste) |
| `src/water/globals.d.ts`, `tsconfig.json` | Os tipos dos globais do jogo que o mar lê; a configuração do `tsc` |
| `src/water/*.js` | **Gerados** pelo `tsc` (não edite). O `index.html` carrega estes |
| `tools/water_build/` | O `tsc` 5.9 e os tipos do Babylon 6.40 (`node_modules` fora do git) e o `build.cjs` |

O jogo é JavaScript com `<script>` clássico, e o CI e o empacotador não rodam `tsc`. Por isso os `.js` gerados vão para o git. A
primeira linha de cada um guarda o sha1 do `.ts`, e o teste `agua3d` (e `npm run check:water`) acusa um `.js` velho.

```bash
npm run water:install
```

```bash
npm run build:water
```

O primeiro comando roda uma vez só (instala o `tsc` e os tipos). O segundo recompila depois de mudar um `.ts`.

## Trocar o mar (colar um estado novo do laboratório)

1. Em `src/water/seaState.ts`, cole o JSON novo no lugar do objeto `SEA_STATE` (de `{"version"` até a `}` final).
2. Rode `npm run build:water`.

Para testar sem recompilar, use o console do jogo: `Sea.setState({...})`. Ele devolve a lista de avisos (vazia = válido). O mar perto
da câmera e o empuxo mudam na hora. O mar distante (compilado no material do mundo) só muda ao recarregar a página.

**Validação:** a soma de `steepness` tem de ficar abaixo de 1, senão as cristas se dobram em laço. Com 1 ou mais, o `setState` avisa
no console e escala todas para somar 0,99. Também avisa sobre mais de 4 ondas e sobre comprimento de onda ≤ 0.

## As ondas (GPU e CPU)

Por onda, com `dir = (cos θ, sin θ)` (θ = `directionDeg`), num ponto `(x, z)` da **grade** (a posição de repouso, em coordenadas de
mundo):

```
k = 2π / wavelength      c = √(9,81 / k)      f = k · (dir · (x, z) − c · time)      a = steepness / k
x += dir.x · a · cos f      y += a · sin f      z += dir.z · a · cos f
```

- **GPU:** `uniform vec4 waves[4]` = `(dirX, dirZ, steepness, wavelength)`, preenchido por `SeaWaves.gpuWaves`. A normal é analítica
  (tangente × binormal) e calculada por pixel no ponto da grade. O shader usa a posição de **mundo**, então a malha segue o centro da
  tela com passo de 4 u sem a onda "andar". Como o deslocamento sai da bounding box, a malha tem `alwaysSelectAsActiveMesh = true`.
- **CPU:** a mesma função, em `SeaWaves`. Para a altura num ponto do **mundo**, inverte o deslocamento horizontal com 3 iterações
  de ponto fixo (`p ← (x, z) − D(p)`) e só então lê `y`. A física usa só as `physics.cpuWaveCount` ondas maiores. Não há leitura de
  volta da GPU: o teste `agua3d` roda o GLSL gerado num WebGL à parte e confere que GPU e CPU dão o mesmo deslocamento (< 2 mm).
- **Orla:** uma máscara (grade de 4 m feita do `WorldMap`) multiplica a onda: 0 em terra e na água doce, e no mar sobe de 0 na linha
  d'água a 1 onde há `Config.water.shoal` (0,8 m) de água. A GPU lê a mesma grade como textura e interpola igual.
- **Longe** (a mais de 1 km, ou sem água a 350 u) o plano antigo do mundo (`WaterPlugin`) desenha as mesmas ondas, com o mesmo GLSL em
  modo "assado": as ondas como constantes e o tempo, a luz, o céu e o centro da malha por uma textura 8×1 (`SeaClock`), porque o
  material é congelado. Ele se descarta dentro da malha.
- **Ondas ao longe** (`seaAfar`, nas duas malhas): dali de cima, a soma de quatro ondas era um tecido de cristas retas até o horizonte.
  De 110 a 420 m da câmera o ponto lido serpenteia (até 15 m) e a onda vem em grupos, com 12% a 87% da altura. É só na normal: a malha
  já é plana a essa distância e o empuxo não muda.
- **Além da borda do mapa** é mar aberto, cada vez mais longe da praia (`WaterMath.shoreDistance` na CPU, `beyondMap` nos shaders). As
  texturas da orla repetem o último texel, e uma praia que encosta na borda seguia até o horizonte como listras de espuma.

## O fundo

O mapa não tem batimetria, só a distância até a beira. `Water._makeField` já calculava essa distância (grade de 2 u); agora
`WaterMath.setShore` guarda a mesma grade e `WaterMath.profile` a transforma em profundidade (`Config.water.bed`): uma rampa de 13 cm por
metro que afunda mais depressa depois do banco de areia e tende a 14 m. A GPU lê a mesma grade (textura RG de 16 bits: distância e
água doce) e aplica o mesmo perfil, então o pé e o desenho do fundo batem. O terreno perto da câmera para na linha d'água; dali em
diante quem desenha o chão é a malha `waterBed`.

A areia da praia sai de três materiais: o terreno, uma faixa do plano antigo embaixo da emenda e o `waterBed`. Os três usam a mesma cor
(`terrainColor`) e a mesma luz direta: o `SurfaceLook` deixa a água de fora, então `Water._sandLight` soma na faixa e no fundo o que ele
soma no terreno (até 1,5 m de fundo). Sem isso a praia escurecia num degrau onde o terreno acaba.

## A malha em anéis e a cena submersa

- **Malha** (`Config.sea3d.mesh`): célula de 1 u até 32 u da câmera, dobrando a cada anel até 1024 u. A célula grossa que encosta num anel
  fino é triangulada com os vértices dele: não há fresta. A onda achata entre 90 e 124 u (dali em diante só a normal ondula).
- **Cena submersa** (`waterScene`, `Config.sea3d.refraction`): cor e profundidade, em 0,5× da tela, só com o fundo e o que está na água
  (gente e barcos a até 90 u). A cidade não é redesenhada. O fundo só é desenhado aqui: na tela a água, opaca, o cobre. Sai da fila de desenho sem água a 90 u e nos interiores.
- **Quem liga a refração:** Médio para cima, ou placa boa no nível Mínimo do antisserrilhado; fora em celular modesto e placa fraca.
  Menu › Gráficos avançados › **Refração da água** troca na hora. Sem ela a água é translúcida (alfa pela coluna d'água), sem alvo
  nenhum.

## Shading

- **Profundidade:** a da textura do alvo, tornada linear no shader; dela sai o ponto que o olho vê e a coluna d'água até ele.
- **Beer-Lambert:** `T = exp(−absorção · caminho)` por canal; o vermelho some primeiro. Cor final = fundo · T + cor da água · (1 − T).
- **Refração:** deslocamento pela normal × `min(coluna, 1 m)`: zero na beira. Se a leitura deslocada cair em algo acima da superfície ou
  na frente dela, vale a leitura reta: sem halo de quem está fora d'água.
- **Espuma:** a arrebentação é a mesma função dos dois lados da linha d'água (`Water._foamGlsl`), então a vaga que chega vira a lâmina que
  sobe na areia. Mais o contato em volta de quem está na água e as cristas com mar bravo.
- Fresnel (F0 = 0,02) com o céu da hora, brilho do sol (`specularPower`) e as luzes da noite (`NightLights`).
- A luz é a da hora do dia (o `DayNight` chama `Sea.setDaylight`). `sunAzimuthDeg`/`sunElevationDeg` do laboratório são só o valor
  inicial. A neblina é a do jogo.

## Vadear e nadar

`submersionRatio = coluna d'água / Config.water.height`, com histerese:

| Estado | Quando | O que muda |
|---|---|---|
| `WALK_NORMAL` | < 0,15 | nada: anda e corre como em terra |
| `WADE` | 0,15 a 0,70 | a velocidade cai em linha reta até 45%, a corrida some junto, marcha pesada; os braços puxam a água acima de 0,50 |
| `SWIM` | ≥ 0,70, até cair abaixo de 0,62 | mola amortecida na linha d'água, inclinação, nado |

- **A onda pesa 20% nessa conta** (`waveWeight`). A folga entre 0,70 e 0,62 são 14 cm e a onda maior tem 27 cm: com a altura cheia, quem
  parasse no limite trocaria de estado a cada crista.
- **O corpo não é cortado nem escalado.** Os clipes de terra têm a origem no pé e os de nado na linha d'água
  (`AquaticLocomotionController.ruler`). O `Char3D` põe o boneco inteiro nessa altura e, na troca de clipe, mistura a altura com o mesmo
  peso do cross-fade da pose (`Config.art.char3d.fadeWater`, 0,32 s). A inclinação é do nó raiz.
- **Havok:** os personagens deste jogo não são corpos rígidos (andam pela NavMesh e pelo `MapGeo`). A mola é do controlador, em passos
  fixos de 1/60 s, e nenhuma colisão estática mudou. Barcos e caixas são corpos e usam o empuxo abaixo, com a mesma onda.
- **NPC longe da câmera:** uma conta a cada 0,25 s, só com a onda dominante.
- **Corpo caído** (`bodyFloat`): no raso fica no fundo; no fundo, boia 30 cm abaixo da superfície.

## Um relógio só

`SeaWaves.time` anda em `scene.onBeforePhysicsObservable`, pelo passo da física (`plugin.getTimeStep()`, 1/60 s), logo depois do
`Buoyancy.step()`. O shader da malha e a textura do relógio recebem esse tempo em `onBeforeRenderObservable`, depois do passo do
quadro. O laço de recuperação do `game.js` (quando o quadro atrasa) avisa os mesmos observadores, então o tempo do empuxo e o do
desenho nunca se separam.

## O empuxo

Cada corpo tem 4 probes nos cantos de baixo, a 80% da meia largura e da meia profundidade. A cada passo da física, por probe:

```
submerged = clamp((altura da água − y da probe) / altura do corpo, 0, 1)
empuxo    = waterDensity · 9,81 · (volume / 4) · submerged            (para cima)
arrasto   = −(velLinear + velAngular × r) · drag · submerged          (r = probe − centro)
body.applyForce(empuxo + arrasto, probe)
```

**Sem alocação:** os `Vector3` de rascunho são fixos, e a altura da água vai e volta por uma `Float64Array` fixa
(`SeaWaves.probe` → `probeHeight`), nunca por argumento ou retorno de função. O V8 põe numa caixa nova (lixo) cada número que
atravessa uma chamada que ele não embutiu, e qual ele embute muda com o código em volta. O teste mede isso: 4 milhões de probes, 0
coletas de lixo. **Fora do nosso alcance:** o `applyForce` do Babylon 6.40 (→ `applyImpulse`) cria uma função e 2 arrays por
chamada, e `getLinearVelocityToRef`/`getAngularVelocityToRef` recebem arrays novos do WASM do Havok.

**O chão:** o plano `y = 0` é o chão estático da física, no grupo de colisão `Physics.FLOOR` (bit 16). Quem boia tira esse bit da
máscara enquanto está na água e afunda até o calado. Encalhado na areia, o bit volta.

### Registrar um corpo flutuante

```js
const agg = new BABYLON.PhysicsAggregate(mesh, BABYLON.PhysicsShapeType.BOX, { mass: 200 }, scene);
const f = Buoyancy.register(agg, { width: 1.2, height: 0.6, depth: 2 }, {
    volume: 0.9,                                 // m³ deslocados com tudo submerso (padrão: largura × altura × profundidade)
    isWater: (p) => Sea.isWater(p.x, p.z),       // sem água embaixo: sem empuxo e com o chão de volta
});
// f.active = false pula o corpo (dormindo); Buoyancy.unregister(f) tira
```

Opções: `mass` (padrão: a do corpo), `volume`, `drag` (N·s/m por probe; padrão: o escalado, abaixo), `dragMode` (`'full'` ou
`'vertical'`, que só amortece o sobe-e-desce, para não brigar com o motor e o leme), `isWater`.

### Massa e volume dos objetos do jogo

As caixas do laboratório têm altura = 0,5 × tamanho. A de 1 m e 100 kg desloca 0,5 m³, tem calado de 10 cm e, com
`dragPerProbe` = 120, um amortecimento ζ ≈ 0,048. O calado de equilíbrio é `massa · altura / (densidade · volume)`.

Um barco do jogo pesa e desloca muito mais que a caixa, e o mesmo `dragPerProbe` quase não o amorteceria. Por isso cada corpo
recebe o arrasto por probe que lhe dá **o mesmo ζ da caixa** (`Buoyancy.scaledDrag`). As caixas de teste (`?caixas=1`) usam o
`dragPerProbe` do laboratório tal qual.

Os barcos usam a massa do catálogo e, como caixa, a do corpo físico (largura − 0,1, altura do casco, comprimento − 0,3). O volume
deslocado é essa caixa × `Config.sea3d.hullBlock` (0,5), porque um casco não é um tijolo. Valores com o tamanho do jogo
(1,3 × o catálogo):

| Barco | Massa (kg) | Caixa física → volume deslocado (m³) | Calado | Arrasto por probe (N·s/m) |
|---|---|---|---|---|
| Jet ski | 260 | 1,33 × 0,5 × 3,60 m → 1,20 | 10,9 cm | 276 |
| Lancha | 1300 | 2,89 × 0,55 × 8,02 m → 6,37 | 11,2 cm | 1444 |
| Barco | 3400 | 4,06 × 0,6 × 11,40 m → 13,89 | 14,7 cm | 2749 |
| Pedalinho (Lagoa) | 240 | 2,37 × 0,6 × 4,12 m → 2,93 | 4,9 cm | 1003 |
| Caiaque (Lagoa) | 40 | 0,94 × 0,3 × 4,38 m → 0,62 | 1,9 cm | 336 |
| Caixa do laboratório | 100 | 1 × 0,5 × 1 m → 0,5 | 10 cm | 120 |

Todos ficam com ζ ≈ 0,048, o da caixa. Para mudar um barco, mexa na massa do catálogo (`BoatSheet.MODELS`) ou no `hullBlock`.

O barco nasce já no calado, e a lancha parada fica a ~1 mm dele (teste `agua3d`). O `Vehicle` conserva o balanço e o
arfagem do corpo enquanto ele boia, e o desenho copia o corpo (o casco 3D inclina; o sprite sobe na tela e balança).

## Na URL

- `?mar=0` — o mar antigo (sem malha, sem empuxo, com o espelho). É também o que vale sem WebGL2.
- `?refracao=0` / `?refracao=1` — desliga ou liga a cena submersa, por cima do nível gráfico.
- `?agua_debug=1` — o painel: estado, `depth`, `submersionRatio`, velocidade e o custo da cena submersa. No console: `WaterDebug.toggle()`.
- `?caixas=1` — as caixas do laboratório (`crateCount`, `crateMass`, `crateSize`) caindo no mar aberto mais perto.

`Config.sea3d.on = false` desliga o mar 3D por padrão.

## Decisões e limites

- O tempo (chuva, tempestade) não mexe nas ondas do mar 3D: o mar é o do laboratório. No mar antigo a chuva aumentava a ondulação.
  Para o tempo mexer, basta chamar `Sea.setState` com um estado escalado.
- O balanço dos barcos e a correnteza usam `Waves.sample`, que com o mar 3D lê `SeaWaves.sample` (altura, inclinação pela normal
  analítica, velocidade da água).
- A refração não mostra a cidade nem objetos parados fora da água (pilares de píer e de ponte): só o fundo, gente e barcos.
- O plano distante descarta pixels embaixo da malha. Em GPU fraca isso custa o early-z desse plano.

## Testes

- `tests/87_agua3d.test.cjs` confere:
  - o estado e a validação;
  - a inversão (3 iterações contra 40, < 2 mm);
  - a paridade CPU × GPU nos dois shaders;
  - o relógio único;
  - o calado das caixas e dos barcos;
  - a lancha acompanhando a água sob as probes;
  - a malha sempre ativa, sem espelho, seguindo a câmera com passo de 4 u e apagando longe da água;
  - zero alocação;
  - os `.js` em dia com os `.ts`;
  - `?mar=0`.
- `tests/40_agua.test.cjs` (o espelho) roda com `?mar=0`.
- `tests/124_agua_nado.test.cjs` confere os estados na ida e na volta (0,70 e 0,62) sem piscar no limite, a queda da velocidade, a mola a
  20, 60 e 120 quadros/s, a onda morrendo no raso, o jogador e o NPC de verdade atravessando a praia, os ossos sem escala, a cena submersa
  só com o que está na água, nenhum `readPixels` no jogo, o `dispose()` e a água sem refração.
