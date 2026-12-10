# Orçamento dos modelos 3D (dezembro/2026)

Guia para criar os modelos novos do jogo: personagens, cabelos, veículos, árvores, prédios e objetos de rua. Os números saem das medições
do jogo de hoje (ver "Por que esses números" no fim). Seguindo o orçamento, a cidade fica mais bonita custando o mesmo que hoje.

## Regras que valem para tudo

- **Formato:** GLB, com a textura dentro do arquivo.
  - Textura em JPEG; PNG só quando precisar de transparência (folhas, grades, vidro).
  - Mapa de normais e de rugosidade só se fizer falta visível: o jogo usa só a cor.
- **Uma malha e um material por modelo.** Cada material a mais é mais uma chamada de desenho para cada cópia na tela. Exceções: vidro
  transparente separado nos veículos e folhas com transparência nas árvores.
- **Escala real, em metros, com Y para cima e a frente para +Z.** A origem fica no chão, no meio da base do objeto. Transformações
  aplicadas (escala 1, rotação 0), sem luzes, câmeras ou animações no arquivo.
- **Cores repintáveis:** a parte que deve variar de cor (roupa, carroceria, toldo, fachada) vem numa cor lisa e bem diferente do resto.
  O jogo repinta essa região, então um modelo vira dezenas de variações.
- **Poucos modelos, muitas cópias:** objetos iguais são desenhados de uma vez só, então 200 árvores iguais custam quase o mesmo que uma.
  Vale mais ter 4 árvores bem feitas, variadas por escala, giro e cor, do que 20 diferentes.
- **Versões de longe (LOD):** onde a tabela pede, mande a versão simplificada no mesmo GLB, como outro objeto, com o nome terminando em
  `_LOD1`, `_LOD2`. Sem elas, eu gero uma simplificação automática; fica pior nas silhuetas finas.
- **Tamanho do arquivo:** até ~300 KB por modelo comum, até ~1,5 MB por modelo único (marcos da cidade).

## Orçamento por tipo

Triângulos por cópia. "Perto" é o modelo principal; "médio" e "longe" são as versões simplificadas.

| Tipo | Perto | Médio | Longe | Textura | Observações |
| --- | --- | --- | --- | --- | --- |
| Personagem (corpo + roupa) | 2.500 (até 5.000) | — | gerador | 1024 JPEG | em pé, braços em T ou A, sem ossos (eu ponho com `tools/glb_rig`) |
| Cabelo, chapéu, acessório | 300–1.500 | — | — | 256–512 | modelado em cima da cabeça do manequim `mulher_careca.glb` (ou de um homem careca) |
| Carro | 3.000–5.000 | 800–1.500 | 200–400 | 1024 | rodas à parte (uma roda, eu repito); carroceria em cor lisa repintável; faróis e lanternas numa região própria (acendem à noite) |
| Ônibus, caminhão | 4.000–7.000 | 1.000–2.000 | 300–500 | 1024 | idem |
| Moto, bicicleta | 1.500–3.000 | 500–800 | 150 | 512 | o piloto é o personagem do jogo (o assento na altura certa) |
| Lancha, barco | 3.000–5.000 | 800–1.500 | 300 | 1024 | casco com a linha d'água na altura y = 0 |
| Jet ski | 1.500–3.000 | 500 | 150 | 512 | idem |
| Árvore | 500–2.000 | 200–500 | imagem plana | 512 PNG (folhas) | poucas "cartas" de folhas com transparência; tronco e copa num material só se der |
| Palmeira, coqueiro | 400–1.500 | 150–400 | imagem plana | 512 PNG | idem |
| Arbusto, planta de vaso | 100–400 | 50 | — | 256 PNG | |
| Tufo de grama, flor | 20–60 | — | — | atlas | sempre repetido aos montes |
| Prédio por módulos | 200–800 por peça | — | caixa | atlas 2048 | ver "Prédios" abaixo |
| Casa da favela | 300–1.200 | 100–300 | caixa | atlas 1024 | tijolo, reboco e laje no mesmo atlas |
| Marco da cidade (estádio, Cristo, ponte) | 5.000–20.000 | 1.500–5.000 | 300–1.000 | 2048 | um de cada: pode ser mais detalhado |
| Poste, semáforo, placa | 100–400 | 50 | — | atlas | |
| Banco, lixeira, hidrante, orelhão | 50–300 | — | — | atlas | |
| Banca, quiosque, barraca de praia | 300–800 | 100–200 | — | 512 | |
| Arma (na mão) | 300–1.500 | — | — | 256–512 | pega pela origem na empunhadura, cano para +Z |

## Prédios

O jeito mais barato e mais variado é montar os prédios por **módulos**, em vez de um modelo inteiro por prédio:

- **Peças:**
  - térreo (loja, portaria, garagem);
  - andar comum (repetido);
  - cobertura (caixa d'água, antena, laje);
  - esquina.
- **Uma folha de texturas para todos (atlas 2048):** fachadas, janelas, portas, toldos e pichações. As janelas que acendem à noite ficam numa
  área própria do atlas.
- **O jogo monta o prédio pela altura e pela largura do lote.** Depois junta as peças paradas de cada quarteirão numa malha só, como já faz
  hoje. Com 10 a 20 peças sai uma cidade inteira sem repetir prédio.
- **Prédio inteiro, quando fizer sentido (marcos):** forma simples com a fachada na textura, e detalhes só onde a câmera chega perto (térreo e
  porta).

## Totais por quadro (o teto do jogo)

| | Computador | Celular |
| --- | --- | --- |
| Triângulos visíveis | até 600 mil | até 250 mil |
| Chamadas de desenho | até 250 | até 120 |
| Texturas na memória de vídeo | até 256 MB | até 128 MB |

Hoje a rua típica usa ~340 mil triângulos, ~140 chamadas e ~75–100 MB de textura. A folga é para o detalhe novo.

## Por que esses números

- **Medições de dezembro/2026 numa rua do centro:**
  - chamadas de desenho por quadro: ~140 no total — personagens 29, cidade 16 (já juntada em malhas grandes), veículos 10, vegetação 16;
  - triângulos: ~340 mil;
  - CPU por quadro: ~10 ms, e a maior parte é simulação (pedestres, trânsito, polícia), não desenho.
- **O que pesa num modelo:**
  - número de cópias diferentes na tela: cada material distinto é uma chamada;
  - ossos nos personagens: calculados a cada quadro;
  - texturas únicas na memória.

  Triângulos pesam menos do que parece numa placa de vídeo comum, mas pesam no celular.
- **Personagens:** os modelos já vestidos (~2.500 triângulos) custam um quarto dos modelos base (~9.000). O esqueleto dos NPCs é enxuto: 50
  ossos em vez de 78, os parados juntados ao pai (`HeroGLB.lite`). A pose a média distância é refeita a meia taxa. Ver
  [personagens-3d.md](personagens-3d.md).
