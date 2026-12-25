# LOD em 5 níveis

Este documento descreve como os níveis de detalhe LOD0 a LOD4 se distribuem pelo jogo. Os parâmetros ficam em `Config.lodLevels`, em `src/config.js`. Para comparar com o comportamento anterior, use `?lodnivel=0`.

As faixas de distância desses níveis seguem os 3 anéis de streaming (perto / meio / longe, visão mínima de 1,6 km): veja `docs/streaming-1600m.md`.

## A escada

| Nível | O que é | Sombra | Onde |
|---|---|---|---|
| LOD0 | Malha original | Projeta e recebe | Perto da câmera |
| LOD1 | Geometria simplificada, cerca de 50–70% | Projeta nos objetos relevantes | Média-curta distância |
| LOD2 | Geometria reduzida, cerca de 20–35% | Não recebe | Média distância |
| LOD3 | Silhueta mínima, cerca de 5–15% | Não projeta | Longa distância |
| LOD4 | Impostor estático com corte por alfa, ou nada | Nenhuma | Até `camera.maxZ` |
| fora | `thinInstanceCount = 0` ou malha escondida | — | Além do raio ativo |

Os módulos são:

- `src/lod/LodLevels.js` escolhe o nível pela distância, com histerese. Ele também guarda a política de cada nível (sombra projetada, sombra recebida, corte por alfa). Não guarda estado.
- `src/lod/LodChunkGrid.js` é a grade da câmera: quadrados de 16 m com folga de 3 m. Cada vez que a câmera troca de quadrado, o `stamp` aumenta. Só então as separações por instância são refeitas. Com a câmera parada, nada é refeito.
- `src/lod/ThinLodSplitter.js` separa as thin instances de um grupo por nível, uma a uma. Guarda o nível anterior de cada instância para a histerese. Escreve em buffers do chamador, reaproveitados entre separações, sem alocar nada.
- `src/lod/ImpostorBank.js` cuida dos impostores. Cada tipo de asset tem uma foto (uma RenderTargetTexture renderizada uma vez), um material com `alphaCutOff` e uma malha de quads cruzados com thin instances. Isso dá um desenho por tipo no mundo inteiro.
  - A luz do jogo cai por igual no impostor inteiro. Por isso a sombra que a planta faz nela mesma já vai na foto (`Trees3D._selfShade`): copa clara em cima e escura embaixo, tronco na sombra da copa. Sem ela a mata a 150 m tinha troncos creme e copas chapadas.
  - As cópias menores da foto (mipmaps) são feitas em `_smaller`. Um tronco mais fino que o texel ocupa um texel inteiro, senão as copas ficam soltas no ar no alto dos morros. A média das cores é da luz, não do código da cor.
  - O quad visto de lado some aos poucos. Ele aparecia como uma barra escura no meio da copa que o outro quad já mostra.

## Quem usa o quê

Os sistemas que já existiam não foram substituídos. Eles já cobrem os níveis assim:

- **Prédios.** LOD0 a LOD2 vêm de `render/Walls3D.js` e `render/Roofs3D.js` (faixas near/mid/far, com histerese de 10%). LOD3 e LOD4 são `lod/FarProxy.js`, que desenha caixas e relevo em pedaços de 512 m até o fim da névoa. Não há anel de silhueta além do mapa: o `lod/Skyline.js` (serras e cidade inventadas) saiu.
- **Detalhe e chão.** `lod/DetailCuller.js` usa as faixas fine, mid e big, que escalam com o horizonte do aparelho (`lod/Horizon.js`).
- **NPCs.** `art/Char3D.js` usa LOD 0 a 3 pelo tamanho do personagem na tela.
- **Plantas.** `render/Trees3D.js` usa esta escada, planta a planta:

| Nível | Plantas |
|---|---|
| LOD0 | Modelo cheio |
| LOD1 e LOD2 | A gêmea de longe. Os dois níveis usam a mesma malha, porque a planta não tem um terceiro modelo. |
| LOD3 | O manto de copas: o assado da célula quando ela inteira está no nível, ou um instanciado quando a célula é separada planta a planta. |
| LOD4 | Impostor da espécie |
| fora | Nada |

Palmeiras, coníferas, eucalipto, bambu e cacto ficam sem manto, porque uma bolha sem tronco não lembra a planta. Elas seguem na gêmea de longe até o impostor.

Cada célula é decidida pelos seus dois extremos. Se os dois caem no mesmo nível, a célula inteira vai para ele com o buffer cheio, sem separar nada. Se caem em níveis diferentes, ela é separada planta a planta.

- **Semáforos.** `world/SignalProps.js` usa a escada por poste, refeita só quando a câmera troca de quadrado:

| Nível | Semáforos |
|---|---|
| LOD0 e LOD1 | Inteiro |
| LOD2 | Sem a caixinha do pedestre |
| LOD3 | Poste, braço e caixa |
| LOD4 | Fora da placa. É um objeto fino, então um impostor não se paga. |

  O LOD4 nunca passa da faixa do miúdo. A lente acesa (`render/LensGrid.js`) é cortada no shader com o mesmo centro e o mesmo raio do LOD4, então não sobra lente acesa no ar. Por isso a histerese dos semáforos é 0: a grade da câmera já segura a fronteira. No Centro, preset Low, os semáforos caíram de cerca de 120 mil para 6 mil triângulos.

## Luzes no voo noturno

A luz de chão dos postes vinha de duas fontes:

- As poças de `lampGlow` e `bairroGlow`, em pedaços, dentro da faixa da vegetação.
- O campo de luz do `render/NightLights.js`, um quadrado de até ±220 m em volta do foco.

Visto do avião, isso virava um pedaço aceso da cidade que avançava junto, com poças acendendo uma a uma.

No voo, com `AirLod` ligado, as duas saem por inteiro:

- As poças ganharam a faixa própria `glow` no `DetailCuller`. Ela fica em −1 no voo e acompanha a faixa da vegetação no chão.
- O campo de luz esmaece em cerca de 0,7 s.

Quem segura a cidade acesa por igual são os pontos de luz de todos os postes (`lod/CityLights.js`), agora até o avião, e as janelas. No chão nada muda.

## Janelas: brilho e desfoque pela distância

As janelas acesas seguem uma curva própria em metros, igual em qualquer nível gráfico (não usa `LodLevels.scale`). Até `near` (45 m) a janela brilha inteira e nítida. De lá até `far` (1100 m) ela cai suavemente até `dim` (×0,32 do brilho) e ganha desfoque até `blur` (0,42). Assim as camadas de distância se separam: a quadra da frente brilha, a do meio fica mais suave e o fundo vira um brilho morno.

- **Prédios e lojas de perto** (`Walls3D`, `Shops3D`): o brilho das janelas e dos letreiros é multiplicado por `winFall(distância)`, a mesma curva escrita no shader por `WindowLights.fallGlsl()`.
- **Fachadas pintadas** (`WindowLights`, uniforme `winL`, só com `?fachadas=2d` ou `?lojas=2d`): a textura das janelas é lida com 5 amostras em cruz, que se abrem com a distância. Perto de `near` sai uma amostra só (custo zero).
- **Prédios distantes** (`FarWindows` em `CityLights`, uniforme `fwL`): as bordas das janelas procedurais deixam de ser `step` e viram `smoothstep`, com largura que cresce com a distância. O brilho cai com a mesma curva, então a troca do prédio de perto para a caixa distante não salta.

Configurado em `Config.light.windowsLod`. `?janelalod=0` desliga para comparar.

## Por que nas plantas

Medição no preset Low, com `tests/bench.cjs` e a contagem de triângulos ativos por malha.

Na mata, o manto era decidido pela célula inteira, de 256 m. Com a câmera dentro dela, nenhuma planta ia para o manto. Resultado: cerca de 2.400 plantas na gêmea de longe, uns 150 mil triângulos, até o fim da névoa.

Além disso, além da faixa da vegetação (110 m no Low) as plantas simplesmente sumiam. Agora quem cobre essa faixa são os impostores.

## Calibrar

- **Distâncias de entrada.** `Config.lodLevels.lod2`, `lod3` e `lod4` são distâncias do preset High. O nível gráfico multiplica: Low 0,65, Medium 0,85, HD 1,3.
- **Os outros limites.** O LOD1 é `Trees3D.LOD.far`. O LOD4 nunca passa da faixa da vegetação. O raio ativo é a névoa.
- **Histerese.** `hysteresis` vale 0,1: o objeto só volta ao nível mais fino 10% antes do limite.
- **Grade.** `chunk` e `chunkMargin` definem o tamanho do quadrado e a folga.
- **Impostor.** `impostor.size` é o tamanho da foto em pixels, `alphaCutOff` o corte por alfa e `flushMs` o intervalo mínimo para remontar o lote.

## O que medir no runtime

No navegador, `?bench` e `?perf` medem:

- FPS e frame time (mediana e p95);
- draw calls e desenhos de sombra;
- triângulos;
- active meshes;
- VRAM estimada.

Rode o mesmo trajeto com e sem `?lodnivel=0`.

Também vale observar:

- **Pop-in** na troca para impostor, perto do fim da faixa da vegetação.
- **Overdraw** dos impostores. O corte por alfa não ordena, mas ainda pinta os pixels da foto.
- **A foto no voo.** Os impostores são quads cruzados, então de cima eles afinam.
