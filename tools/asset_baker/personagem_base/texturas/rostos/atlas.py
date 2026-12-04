"""Monta o ATLAS dos rostos do jogo (assets/personagens/rostos.jpg: em cima 6×6 rostos de 256 px; embaixo, na mesma ordem, o rosto
MORTO de cada um — olhos fechados, boca relaxada, feito por morto.py) e os dados dele (rostos.json): a cor média da
pele de cada rosto (a pele do corpo do NPC segue o rosto), se é feminino, e o molde (onde ficam olhos e boca em cada rosto, em px do
rosto de 474 px — o mesmo de alinhar.py).
Uso: python3 atlas.py   (lê rosto_NN.jpg desta pasta)"""
import json, os
import numpy as np
from PIL import Image

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, '..', '..', '..', '..', '..', 'assets', 'personagens')
FEMININOS = {3, 9, 13, 14, 19, 21, 24, 26, 31}
COM_BARBA = {5, 8, 12, 20, 22, 23, 27, 32}       # (o rosto já tem barba, bigode ou barba por fazer: o jogo não põe outra)
JOGADOR = 0                                   # (o rosto do mockup: fica para o jogador, os NPCs não o sorteiam)
COLS, CELL, SRC = 6, 256, 474


def pele(a):
    """Cor média da pele: bochechas, testa e queixo, sem os extremos (olhos, sobrancelhas, brilho)."""
    regs = [a[200:300, 105:180], a[200:300, 300:375], a[60:115, 160:320], a[380:420, 190:290]]
    px = np.vstack([r.reshape(-1, 3) for r in regs]); lum = px.mean(1)
    keep = (lum > np.percentile(lum, 15)) & (lum < np.percentile(lum, 85))
    return [round(float(v)) for v in px[keep].mean(0) * 0.94]


arqs = sorted(f for f in os.listdir(AQUI) if f.startswith('rosto_') and f.endswith('.jpg') and '_morto' not in f)
rows = (len(arqs) + COLS - 1) // COLS
atlas = Image.new('RGB', (COLS * CELL, 2 * rows * CELL))
faces = []
for i, f in enumerate(arqs):
    im = Image.open(os.path.join(AQUI, f)).convert('RGB')
    a = np.asarray(im, np.float32)
    atlas.paste(im.resize((CELL, CELL), Image.LANCZOS), ((i % COLS) * CELL, (i // COLS) * CELL))
    morto = os.path.join(AQUI, f.replace('.jpg', '_morto.jpg'))
    atlas.paste(Image.open(morto if os.path.exists(morto) else os.path.join(AQUI, f)).convert('RGB').resize((CELL, CELL), Image.LANCZOS),
                ((i % COLS) * CELL, (rows + i // COLS) * CELL))
    faces.append({'pele': pele(a), 'f': int(i in FEMININOS), 'barba': int(i in COM_BARBA)})
os.makedirs(SAIDA, exist_ok=True)
atlas.save(os.path.join(SAIDA, 'rostos.jpg'), quality=88)
json.dump({'cols': COLS, 'rows': rows, 'morto': 1, 'cell': CELL, 'jogador': JOGADOR,
           'molde': {'olhoE': [148 / SRC, 158 / SRC], 'olhoD': [325 / SRC, 158 / SRC], 'boca': [240 / SRC, 335 / SRC]},
           'rostos': faces}, open(os.path.join(SAIDA, 'rostos.json'), 'w'), separators=(',', ':'))
print(len(faces), 'rostos ->', SAIDA)
