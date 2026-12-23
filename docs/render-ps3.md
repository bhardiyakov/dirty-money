# Padrão visual PS3/360: auditoria, arquitetura, implementação e validação

Medidas de 22/12/2026, preset Alto, 1280 × 720, Chromium com renderização por software. Servem para comparar etapas na mesma máquina.
**Não dizem o FPS de uma placa de verdade.** Reproduzir: `tests/bench.cjs`, `tests/128_visual_gpu.test.cjs`.

## Fase 1: auditoria

### Premissas

| Premissa | Confiança | Como foi verificada |
| --- | --- | --- |
| O jogo era 100% WebGL2, sem nenhum caminho WebGPU | Alta | `core/engine.js`, 7 usos diretos de `engine._gl` |
| Babylon 6.40 não tem o `StandardMaterial` em WGSL | Alta | `vendor/babylon.min.js`; o WGSL do núcleo é de versões posteriores |
| JS puro por `<script>`, só `src/water` era TypeScript | Alta | `index.html`, `package.json` |
| Hardware-alvo: notebook com vídeo integrado e celular médio | Média | presets de `core/Graphics.js` |
| VRAM do alvo: 1 a 2 GB compartilhados | Baixa | não há telemetria |

### Números por cena (antes)

| Cena | Desenhos | Trocas de programa | Malhas ativas | Triângulos (mil) | CPU do `scene.render` |
| --- | --- | --- | --- | --- | --- |
| Centro, 12 h | 418 | 117 | 300 | 1.038 | 36,3 ms |
| Centro, 17h36 | 402 | 116 | 291 | 502 | 29,3 ms |
| Centro, 21h30 | 295 | 88 | 289 | 490 | 27,4 ms |
| Estrada da serra | 232 | 44 | 180 | 952 | 25,5 ms |
| Morro perto da orla | 449 | 92 | 374 | 1.721 | 89,8 ms |

Cena inteira: ~8.300 malhas, 600 a 1.000 materiais, 272 shaders compilados, 320 texturas, ~152 MB de textura (estimado por formato e
tamanho). O tempo de CPU é uma amostra por cena e inclui a primeira vista do lugar: vale como ordem de grandeza.

### Gargalos

**CPU**
1. Cada malha ativa custa bind de uniforms, e são 2 plugins globais por material. Os 117 programas por quadro no Centro são o maior custo fixo.
2. Picos de carregamento em alta velocidade (até 90 ms por quadro a 42 m/s na medição anterior; ver `core/Rush.js`).
3. Já estava bom: thin instances, malhas por pedaço, matrizes congeladas, mapa de sombra com lista própria e taxa reduzida.

**GPU**
1. Pós-processamento em até 5 passadas (FXAA, 3 de brilho em 1/4, final). A final já juntava cor, vinheta e efeitos.
2. Sombra de 2048 com PCF, um mapa só. Sem cascatas, o que está certo para o alvo.

**Qualidade visual** (o que separava o jogo do alvo)
1. **Sol sem brilho especular.** `sun.specular` era preto e quase todo material tinha especular preto: asfalto, metal, vidro e reboco respondiam igual à luz.
2. **Luz cortada em 1.** O `StandardMaterial` limita o difuso; não sobrava nada para a curva de filme nem para o brilho.
3. **Céu sem efeito nas superfícies**, nem nos ângulos rasantes.
4. **Chuva não mudava o chão**, fora as poças de sprite.
5. **Alto cortado** na passada final, sem ombro de verdade.

### Riscos

| Risco | Gravidade | Situação |
| --- | --- | --- |
| 35 módulos GLSL e 19 plugins a converter | Alta | resolvido na entrada do `ShadersStore`, sem segunda versão à mão |
| Canvas com contexto WebGPU não volta a WebGL2 | Alta | o adaptador é pedido antes; recusa tardia recarrega a página |
| Materiais com e sem um plugin dividem o shader em cache com UBOs de tamanhos diferentes | Alta | encontrado na validação do WebGPU: o plugin agora está em todos |
| ACES e SSAO já tinham sido testados e recusados | Média | respeitado (ver trade-offs) |
| Driver de placa real em WebGPU | Alta | **não verificado aqui**: por isso o WebGPU é opcional |

## Fase 2: arquitetura alvo

```
main.js → GfxBackend.prepare(canvas) → WebGPUEngine | Engine (WebGL2)
                 │  uploadRect · format · vertexData · adaptGlsl
StandardMaterial + SurfaceLook (todo o mundo) + NightLights (noite)
                 ↓ alvo HDR (half float, com o brilho ligado)
FXAA → brilho 1/4 ×3 → luzCor: exposição + curva de filme + cor da hora + vinheta (GLSL no WebGL2, WGSL nativo no WebGPU)
```

### Valores

| Parâmetro | Valor | Onde |
| --- | --- | --- |
| Direção do sol | (0,6; −altura; −0,45), altura pela hora | `DayNight` |
| Brilho do sol / difuso a mais / céu | 1,5 / 0,32 / 0,9 | `Config.light.surface` |
| Chão encharcado | até 42% mais escuro | `Config.light.surface.wetDark` |
| Exposição dia / noite | 1,12 / 1,0 | `Config.light.film` |
| Ombro / branco da curva | 0,78 / 2,6 | `Config.light.film` |
| Limiar do brilho dia / noite, joelho | 0,84 / 0,80, 0,10 | `Lighting.BLOOM` |
| Sombra: bias / normalBias / escuridão | 0,0008 / 0,02 / 0,28 a 1 | `core/engine.js`, `DayNight` |

### Famílias de superfície (`SurfaceLook.FAMILIES`)

| Família | Especular | Expoente | F0 | Chuva |
| --- | --- | --- | --- | --- |
| Vidro | 1,00 | 160 | 0,08 | 0 |
| Metal pintado, zinco | 0,50 | 44 | 0,10 | 0,2 |
| Frente de loja | 0,30 | 36 | 0,05 | 0,1 |
| Faixa pintada | 0,28 | 30 | 0,04 | 1 |
| Asfalto | 0,20 | 20 | 0,04 | 1 |
| Calçada, concreto | 0,14 | 16 | 0,035 | 0,8 |
| Folhagem | 0,12 | 12 | 0,015 | 0,15 |
| Reboco, fachada | 0,08 | 14 | 0,02 | 0,2 |
| Terra, grama, areia | 0,04 | 8 | 0,01 | 0,35 |

### Contrato do bloco de uniforms

Seis `vec4` seguidos no UBO do material: 96 bytes, sempre alinhados em 16, sem preenchimento.

```wgsl
struct SurfaceLook {
    slSunDir   : vec4<f32>,  // xyz direção para o sol, w escuridão da sombra
    slSunColor : vec4<f32>,  // rgb cor × força, w ganho do céu
    slZenith   : vec4<f32>,  // rgb, w molhado
    slHorizon  : vec4<f32>,  // rgb, w quanto o molhado escurece
    slKey      : vec4<f32>,  // rgb luz direta a mais
    slMat      : vec4<f32>,  // especular, expoente, F0, resposta à chuva (por material)
}
```

**Bind groups.** O Babylon 6.40 fixa a divisão: grupo 0 = cena, grupo 1 = material, malha, luzes e texturas. Separar por frequência
(quadro, material, objeto) exige trocar o motor de versão ou abandonar o `StandardMaterial`. Os cinco `vec4` do quadro são hoje reenviados
por material.

### Trade-offs

- **WebGPU opcional, não padrão.** O pedido era WebGPU primário. O caminho existe e desenha o jogo inteiro, mas só foi testado num adaptador
  por software. Vira padrão trocando uma linha (`GfxBackend.wanted`) depois de passar na Fase 4 em placas de verdade.
- **Conversor em vez de reescrita em WGSL.** Custa 2,7 MB a mais, baixados só no WebGPU, e tempo de compilação na carga. Em troca há uma
  fonte só por shader. A passada final foi escrita em WGSL nativo.
- **Curva própria em vez de ACES.** A arte é pintada em cor de tela: o ACES lavava as copas e escurecia o asfalto. O meio fica intacto e só o alto se dobra.
- **Ambiente analítico em vez de cubemap** no mundo: nenhuma leitura de textura. Os carros mantêm o cubemap deles.
- **Sem SSAO.** A oclusão continua assada (`contactAO`) e por vértice.
- **Snapshot Rendering: não usar.** Ele grava os comandos de um quadro e exige lista de malhas parada; aqui o carregamento por pedaços e os
  níveis de detalhe mudam a lista o tempo todo. Pelo mesmo motivo, sem `freezeActiveMeshes`.
- **`material.freeze()` não vale no WebGPU:** no 6.40, material congelado não reenvia as luzes ao grupo de ligação de cada desenho.

## Fase 3: implementação

| Arquivo | Papel |
| --- | --- |
| `src/gfx/GfxBackend.ts` | escolha da API, volta ao WebGL2, adaptação do GLSL, envio parcial de textura |
| `src/gfx/SurfaceLook.ts` | sol, céu e chuva em todo `StandardMaterial` |
| `src/gfx/FilmPost.ts` | curva de filme em GLSL e a passada final em WGSL |
| `vendor/webgpu/` | glslang e twgsl do Babylon |

TypeScript estrito, sem `any`. Compilar: `npm run build:water`. Desligar para comparar: `?superficie=0`. WebGPU: `?gpu=webgpu`.
`?superficie=1` força. O Automático usa o detalhe Mínimo com antisserrilhado 8×: nele o brilho das superfícies entra se a placa não
estiver na lista das fracas. Escolhendo Baixo ou Mínimo à mão, não entra.

### Diferenças do WebGPU que quebravam o jogo

Todas tratadas em `GfxBackend.ts`, salvo indicação. Servem de lista para quem escrever shader novo.

| Diferença | Sintoma | Tratamento |
| --- | --- | --- |
| Coordenada de textura com `? :` dentro da leitura | shader inteiro vazio (os carros sumiam e o quadro ficava preto) | calcular a coordenada antes (`CarArt3D`, `waterShader`) |
| Atributo inteiro sem normalizar lido como `float` | personagem não desenhava | `vertexData()` envia como float |
| No máximo 8 buffers de vértice | acessórios do personagem recusados | dois atributos no mesmo buffer (`Char3D`) |
| O motor responde `webGLVersion` 1 | sem mar, terreno de foto, MSAA e mips | declarado como 2 |
| `#ifdef WEBGL2` falso | detalhe do chão e das paredes não sumia de longe | `defined(WEBGL2) \|\| defined(WEBGPU)` |
| Mips só na primeira camada de uma pilha de texturas | terreno preto de longe | `_mipAllLayers` |
| Material congelado sem luzes | uniforms de luz ausentes | `freeze()` sem efeito |
| Formatos `LUMINANCE` não existem | textura recusada | `format()` |

**O que ainda perde no WebGPU:** as luzes da cidade ao longe têm 1 pixel (a API não tem ponto maior). Na troca de cena, um quadro pode usar
uma textura já descartada: a placa recusa só aquele quadro.

### Correção que vale para as duas APIs

Na divisa entre dois tipos de calçada aparecia uma tira de ondas pretas e hexágonos que não eram de nenhum dos dois: o número do tipo
passava pelo filtro da textura e virava os números do meio. Agora ele vem do centro da célula (`GroundVariety`).

## Sombra do sol e ar (dezembro de 2026)

### Premissas
| Premissa | Valor | Confiança |
| --- | --- | --- |
| Escala | 1 unidade = 1 metro | alta (velocidades e portas do jogo) |
| Cota da água | 0 m | alta (`Water`, `WaterSystem`) |
| Sol | azimute fixo (0,6; −0,45); altura de ~34° (início e fim do dia) a ~71° (meio-dia) | alta (`DayNight.KEYS`) |
| Topo mais alto que projeta sombra | 200 m | média (folga sobre as torres do Centro) |
| Alcance de visão | ~1.600 m, até ~1.800 m no recorte | alta (`Horizon`) |
| WebGL2 igual ao WebGPU | mesmo GLSL, convertido para WGSL no WebGPU | alta (teste `visual_gpu`) |

### Sombra: a causa das faixas diagonais
A janela era um quadrado de 100 m girado com o sol. Fora dela o shader continuava lendo o mapa: com `frustumEdgeFalloff = 0` a máscara de
borda do Babylon é `smoothstep(1, 1.0000001, min(d², 1))`, que vale 0 sempre. A leitura ficava presa no último texel e a sombra que tocava a
borda virava uma faixa sem fim, na direção do eixo do mapa (nem era a do sol). Na rua a borda ficava longe da vista. Do alto, atravessava as quadras.

`src/gfx/SunShadow.ts` cuida da janela. Valores em `Config.light.shadow`:

| | Antes | Depois |
| --- | --- | --- |
| `mapSize` | 1024 / 2048 / 4096 pelo nível | igual |
| `shadowFrustumSize` | 100 m, em qualquer altura | 128 / 160 / 180 m na rua; até ~390 m do alto |
| `shadowMinZ` / `shadowMaxZ` | 70 / 230, fixos | 0 / 260 a 700, pela altura do sol, pela janela e pela torre mais alta |
| `bias` | 0,0008 (0,13 m) | 0,1 m + meio texel, dividido pela profundidade |
| `normalBias` | 0,02 | meio texel, no mínimo 0,02 |
| `darkness` | 0,40 (0,28 ao meio-dia) | 0,46 (0,40 ao meio-dia) |
| `filteringQuality` | PCF pelo nível | igual |
| Fim da sombra | nenhum | some de 80% a 100% do raio |
| Posição | livre: a borda tremia | presa ao texel, nos eixos da luz |
| Refazer o mapa | todo quadro (Medium: 1 em 2) | só se a janela, o sol, um projetor ou um veículo mudou; no máximo a cada 20 quadros |

Custo medido no Medium (SwiftShader, 60 quadros, centro): 61–62 desenhos por mapa (antes 67–69), mesmo com a janela maior, porque o corte dos
projetores agora é feito no espaço da luz. Com a câmera parada, 21 mapas refeitos (antes 30). Andando, 30 nos dois.

### Ar: a causa do corte no horizonte
A névoa só contava a distância e parava em 76%. O mar e a base dos prédios chegavam ao fim do alcance ainda com cor própria, contra um céu
que mudava de tom logo acima da linha.

`src/gfx/Atmosphere.ts` tem uma conta só, em `Config.light.air`, usada por prédios, chão, água, carros, gente, luzes de longe e pela base do céu:

| | Antes | Depois |
| --- | --- | --- |
| `horizonColor` | cor da hora (azul de dia) | a mesma, com 55% de (0,79; 0,86; 0,91) com sol alto |
| `zenithColor` | cor da hora | igual; o degradê sai da cor da névoa sem degrau |
| `fogStart` / `fogEnd` | 40% / 100% do horizonte | igual, mais um véu baixo a partir do olho (metade a 440 m) |
| `heightFogBaseY` | não havia | 0 m |
| `heightFogFalloff` | não havia | 1/55 (metade da densidade a cada 55 m) |
| `maxFogFactor` | 0,76 | 0,76 nos topos, 1 na cota da água |
| `sunScatteringWeight` | 0,55, só no céu | 0,55, no céu e na névoa |

- A torre alta some na cor do céu que está atrás dela (`atmoSky`), não na da base.
- O longe perde até 45% da saturação e o branco não fura a névoa.
- A água vista rasante se dissolve antes da linha do horizonte (`atmoSea`).
- **Uniforms:** a altura da névoa vai nos que o Babylon já envia (`vFogInfos.w` guarda o teto e o véu) e o sol, em dois `vec4` do bloco do
  `SurfaceLook`. Um bloco `@group` só do ar não cabe: o Babylon 6.40 fixa o grupo 0 (cena) e o 1 (material). Nenhum `#define` nem textura a mais.

### O que olhar
- **Do alto** (avião, helicóptero): nenhuma faixa reta no chão; a sombra some aos poucos.
- **Na rua:** sombra encostada no pé do poste e do carro, sem listras em parede e telhado.
- **Em velocidade:** a borda da sombra dos prédios não treme.
- **Na beira d'água:** o mar encontra o céu sem linha; contra o sol baixo, a bruma acende no tom do céu.
- **Desfazer:** `fade: 0` devolve o corte; `low: 0, desaturate: 0, pale: 0` devolve quase a névoa antiga.

## Fase 4: validação

### Medido aqui (renderização por software)

Mesma cena no Centro, preset Alto, 640 × 360, mediana de 40 quadros do tempo de `scene.render`:

| API | Mediana |
| --- | --- |
| WebGL2 | 29,6 ms |
| WebGPU | 46,7 ms |

**O WebGPU gastou mais CPU, não menos.** O 6.40 monta um grupo de ligação por desenho e os materiais não ficam congelados. É o segundo
motivo para ele não ser o padrão, e uma placa de verdade não muda essa parte.

Luz e curva novas, antes e depois, em WebGL2:

| Cena | Desenhos | Texturas | Memória de textura |
| --- | --- | --- | --- |
| Centro, 12 h | 418 → 419 | 320 → 320 | 152 → 151 MB |
| Centro, 21h30 | 295 → 294 | 322 → 320 | 153 → 151 MB |
| Estrada da serra | 232 → 230 | 325 → 320 | 155 → 151 MB |

O custo novo fica todo no shader de pixel e não foi medido em placa de verdade.

### Automática
`node tests/run.cjs visual_gpu` abre o jogo nas duas APIs, exige zero erro de validação da placa e compara as imagens.

### Primeira medição numa placa de verdade (Intel Iris Xe, 22/12/2026)

| API | Nível | FPS no Centro | Mediana | P95 | Desenhos |
| --- | --- | --- | --- | --- | --- |
| WebGL2 | Mínimo + 8×, 768 × 365 | 58,8 | 16,8 ms | 22,9 ms | 135 |
| WebGPU | HD, sombra 4096, 1152 × 547 | 27,0 | 34,3 ms | 55,5 ms | 437 |

Níveis diferentes: as duas linhas **não** comparam as APIs. A primeira mostra o jogo no limite de 60 Hz da tela.

### Numa placa de verdade
1. Abrir com `?bench&gfx=medium&gpu=webgl` e anotar; repetir com `?bench&gfx=medium&gpu=webgpu`. O `gfx=` é obrigatório: sem ele
   as duas rodadas podem usar níveis diferentes. Três rodadas de cada, janela do mesmo tamanho. A linha "CPU por sistema" diz onde o
   tempo vai; `render (cena)` inclui a espera pelo driver.
2. No Chrome, `chrome://gpu` deve mostrar WebGPU "Hardware accelerated".
3. Captura de quadro: Spector.js no WebGL2; PIX (Windows) ou Metal Debugger (macOS) no WebGPU.

| Métrica | Aprova | Desfaz |
| --- | --- | --- |
| FPS médio | igual ou maior que o WebGL2 | mais de 5% abaixo |
| P99 do quadro | até 2× a mediana | acima de 3× |
| Compilação durante o jogo | nenhuma após a carga | qualquer travada acima de 50 ms |
| Desenhos por quadro | ±2% do antes | mais de 5% acima |

**Defeitos a procurar:** acne ou sombra descolada (mexer no `normalBias`), faixas no céu ao anoitecer, cintilação no asfalto contra o sol
(baixar o expoente do asfalto), faixa branca estourada ao meio-dia (baixar `key` ou `exposureDay`).

**Desfazer:** `Config.light.surface.on = false` volta os materiais; `exposureDay: 1, shoulder: 0.99` volta a imagem.

### Texturas piscando: as camadas do chão
Superfícies a 0–2 cm uma da outra (muitas na **mesma** altura) piscavam com a câmera andando. A ordem agora vem de
`WorldBuilder.LAYER` (deslocamento de profundidade), nunca dos milímetros. Peça nova rente ao chão:

- piso sobre piso: chave `open_*_over` (pátio do posto, quadra da favela). As vias de terra e os cruzamentos já usam essa camada.
- peça de cor sobre o piso: `trim`. Linha pintada **sobre** uma peça de cor: `trimpaint`.
- autódromo: faixas e marcas no lote `paint` (`Speedway.js`).

O teste `camadas_chao` mede as duas superfícies de cima em cada m² do mapa e reprova pares rentes sem ordem.
Antes: mais de 54 mil m² sem ordem. Agora: 141 m².

**Fachadas (`Walls3D.js`)**: o MSAA só alisa borda de geometria, não o que o shader pinta nem recorta. Moldura, vão, peitoril e laje usam
a área coberta no pixel (`w3cov`); a grade de ferro só existe de perto; além de 95 m, lajes e brises são engrossados com o contraste dividido.
Pixels que mudam com meio pixel de câmera, em 960 × 540 e MSAA 4×:

| Vista | Antes | Depois |
| --- | --- | --- |
| Lagoa, do alto | 6,6% | 5,2% |
| Lagoa, da rua | 5,4% | 3,0% |
| Centro, da rua | 6,8% | 4,9% |
| Centro, aérea | 8,2% | 7,1% |

O resto é borda de prédio e folha de árvore.

### Árvores paradas e mapa de longe
**Árvores:** nenhuma planta tem vento. O que parecia movimento era o recorte das folhas na borda da copa: um ruído mais fino que o pixel, que
muda com o ângulo da câmera. Agora todo ruído da folhagem vira a média antes de ficar menor que o pixel (`tfT`, `trCut` em `Trees3D.js`).
Pixels das copas que mudam ao andar 5 cm: 8,4% → 5,7%; com a câmera parada, 0% em 3 s. O impostor (`ImpostorBank.js`) é fotografado
com o mesmo sombreado de folha e tem o tom por planta: mesma luminância média da árvore de malha.

**Mapa de longe (`FarProxy.js`):** o 4º atributo do vértice (`ffA`) diz o tipo da superfície (`KIND`) e o shader pinta tudo sem textura:
- encosta de rocha e mata, manchas de asfalto e quadra, telhado com mureta, máquinas, águas de telha e chapas;
- a cor do chão é a média das fotos do chão de perto (`TerrainSplat.MEAN`), e a do telhado é a de `Roofs3D.colorOf`;
- além do terreno carregado, o chão grosso sobe até encostar no relevo (`heightGrids().fit`): as árvores não ficam mais no ar.

O teste `longe` mede as quatro coisas. Tempo do quadro sem placa de vídeo: igual ao de antes, dentro da variação da medida.

### Próximos passos, por retorno
1. Medir numa placa de verdade e decidir se o WebGPU vira o padrão.
2. Normal map nas superfícies que ainda não têm (terreno, meio-fio).
3. Reduzir trocas de programa no Centro: ordenar os opacos por material.
4. Atualizar o Babylon para ter WGSL nativo e bind groups por frequência.
