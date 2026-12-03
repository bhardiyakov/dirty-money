# Mar 3D: ondas de Gerstner e empuxo no Havok

O mar perto da câmera é uma malha que se mexe com 4 ondas de Gerstner no vertex shader. A física faz a MESMA conta na CPU para o
empuxo dos barcos (por probes, no Havok). Os parâmetros vêm do laboratório interativo, no formato do JSON que ele exporta.
`?mar=0` volta ao mar antigo.

## Arquivos

| Arquivo | O que é |
|---|---|
| `src/water/seaState.ts` | `SEA_STATE`: o JSON do laboratório (ondas, física, cores, malha), tipado |
| `src/water/waves.ts` | `SeaWaves`: a **fonte de verdade**. Dela saem o uniforme da GPU, a altura da água na CPU, a máscara da orla e o relógio |
| `src/water/waterMaterial.ts` | `SeaShading` (o GLSL das ondas e do shading, gerado a partir do `SeaWaves`), `SeaSurface` (a malha + `ShaderMaterial`) e `SeaClock` (a textura do relógio para o plano antigo) |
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
  (tangente × binormal) e calculada por pixel no ponto da grade. O shader usa a posição de **mundo**, então a malha (128 m, 32
  subdivisões, célula de 4 m) segue o centro da tela com passo de uma célula sem a onda "andar". Como o deslocamento sai da
  bounding box, a malha tem `alwaysSelectAsActiveMesh = true`. Nas 4 células da borda o deslocamento vai a 0 para costurar com o
  plano distante.
- **CPU:** a mesma função, em `SeaWaves`. Para a altura num ponto do **mundo**, inverte o deslocamento horizontal com 3 iterações
  de ponto fixo (`p ← (x, z) − D(p)`) e só então lê `y`. A física usa só as `physics.cpuWaveCount` ondas maiores. Não há leitura de
  volta da GPU: o teste `agua3d` roda o GLSL gerado num WebGL à parte e confere que GPU e CPU dão o mesmo deslocamento (< 2 mm).
- **Orla:** uma máscara de mar aberto (grade de 4 m feita do `WorldMap`, a mesma regra do `Waves.open` antigo) multiplica a onda.
  Ela vale 0 em terra, no lago e nos rios e chega a 1 no mar fundo. Na faixa da arrebentação (até ~7,5 m da areia) a onda é zero e
  quem desenha é o plano antigo (espuma, raso, a água subindo na areia). A GPU lê a mesma grade como textura e interpola igual.
- **Longe da câmera** o plano antigo do mundo (`WaterPlugin`) desenha as mesmas ondas, com o mesmo GLSL em modo "assado": as
  ondas como constantes e o tempo, a luz e o centro da malha por uma textura 8×1 (`SeaClock`), porque o material é congelado. Ele
  se descarta embaixo da malha.

## Shading

- Fresnel de Schlick (F0 = 0,02) entre a cor da água e `skyColor`.
- A cor da água vai de `deepColor` (cavado) a `shallowColor` (crista) pela altura.
- Especular Blinn-Phong com `specularPower`.
- Sem `MirrorTexture` e sem render target. Com o mar 3D ligado, a opção "Reflexo na água" some do menu de gráficos.
- A luz é a da hora do dia (o `DayNight` chama `Sea.setDaylight`): a cor da luz tinge a água e o brilho do sol segue a direção do
  sol do jogo, sumindo à noite. `sunAzimuthDeg`/`sunElevationDeg` do laboratório são só o valor inicial, antes do primeiro
  `DayNight.apply`.
- A neblina é a do jogo.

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

- `?mar=0` — o mar antigo (sem malha, sem empuxo, com o espelho).
- `?caixas=1` — as caixas do laboratório (`crateCount`, `crateMass`, `crateSize`) caindo no mar aberto mais perto.

`Config.sea3d.on = false` desliga o mar 3D por padrão.

## Decisões e limites

- O tempo (chuva, tempestade) não mexe nas ondas do mar 3D: o mar é o do laboratório. No mar antigo a chuva aumentava a ondulação.
  Para o tempo mexer, basta chamar `Sea.setState` com um estado escalado.
- Quem nada e o balanço visual usam `Waves.sample`, que com o mar 3D lê `SeaWaves.sample` (altura, inclinação pela normal
  analítica, velocidade da água).
- O plano distante descarta pixels embaixo da malha. Em GPU fraca isso custa o early-z desse plano.

## Testes

- `tests/87_agua3d.test.cjs` confere:
  - o estado e a validação;
  - a inversão (3 iterações contra 40, < 2 mm);
  - a paridade CPU × GPU nos dois shaders;
  - o relógio único;
  - o calado das caixas e dos barcos;
  - a lancha acompanhando a água sob as probes;
  - a malha sempre ativa, sem espelho, seguindo a câmera com passo de uma célula e apagando longe do mar;
  - zero alocação;
  - os `.js` em dia com os `.ts`;
  - `?mar=0`.
- `tests/40_agua.test.cjs` (o espelho) roda com `?mar=0`.
