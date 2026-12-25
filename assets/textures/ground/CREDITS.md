# Texturas do chão (CC0)

De [Poly Haven](https://polyhaven.com) e [ambientCG](https://ambientcg.com), domínio público (CC0). Convertidas para WebP 512×512 (`_diff` = cor, `_nor` = normais
no padrão OpenGL).

| Arquivo | Origem | Tamanho real |
| --- | --- | --- |
| clean_asphalt | https://polyhaven.com/a/clean_asphalt | 2,1 m |
| asphalt_02 | https://polyhaven.com/a/asphalt_02 | 3 m |
| grass004 | https://ambientcg.com/view?id=Grass004 | 1,4 m |
| coast_sand_01 | https://polyhaven.com/a/coast_sand_01 | 15 m |
| brown_mud_dry | https://polyhaven.com/a/brown_mud_dry | 1,3 m |
| dirt | https://polyhaven.com/a/dirt | 2 m |
| aerial_rocks_02 | https://polyhaven.com/a/aerial_rocks_02 | 50 m |
| grass001 | https://ambientcg.com/view?id=Grass001 | ~2 m |
| grass_lawn | https://ambientcg.com/view?id=Grass004 | ~2 m |
| grass_patchy | https://ambientcg.com/view?id=Ground037 | ~2 m |
| withered_grass | https://polyhaven.com/a/withered_grass | 2 m |
| forest_leaves_02 | https://polyhaven.com/a/forest_leaves_02 | 3 m |
| dirt_aerial_03 | https://polyhaven.com/a/dirt_aerial_03 | 25 m |
| red_dirt_mud_01 | https://polyhaven.com/a/red_dirt_mud_01 | 1,5 m |
| cobblestone_floor_04 | https://polyhaven.com/a/cobblestone_floor_04 | 1,5 m |
| marble_cliff_05 | https://polyhaven.com/a/marble_cliff_05 | 20 m |
| roof_09 | https://polyhaven.com/a/roof_09 | 4 m (telhado das casas, usado em 3 m) |

## Pisos do Rio (`pav_*`)

Feitos para este jogo, sem nenhuma foto: `node tools/paving/build.cjs` calcula cada piso (as pedras, as juntas, o desgaste e o relevo) e grava os
arquivos. Fotos de rua serviram só para olhar cores e tamanhos. Ladrilhos de 4 m, 512×512.

| Arquivo | Piso |
| --- | --- |
| pav_portuguesa | pedra portuguesa lisa, com uma ou outra pedra escura |
| pav_ondas, pav_ipanema | os calçadões da orla em preto e branco (o relevo é o de `pav_portuguesa`) |
| pav_losango | placas em losango entre faixas de pedra escura |
| pav_cimento, pav_cimento_velho, pav_patio | placas de cimento novas e velhas; piso de pátio |
| pav_granito | meio-fio de granito |
| pav_asfalto, pav_ciclovia | asfalto da rua e o vermelho da ciclovia (o mesmo relevo) |
| pav_paralelepipedo | paralelepípedo |
