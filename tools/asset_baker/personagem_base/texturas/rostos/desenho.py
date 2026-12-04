"""ROSTOS DE DESENHO (estilo das referências: herói de quadrinho e mulher de animação) pintados por código, no MESMO molde do atlas de
fotos (olhos em (148, 158) e (325, 158), boca em (240, 335), queixo ~436, em px do rosto de 474 px): o jogo usa o atlas sem mudança.

Cada rosto: pele lisa no tom da ficha (a pele do corpo segue ela) com a luz PINTADA em tons chapados e bordas macias (órbita sob a
arcada, lados do nariz, vincos do nariz à boca, sob o lábio, maçãs claras), e os traços de desenho: homem com olho estreito, pálpebra
de cima grossa e sobrancelha pesada; mulher com olho grande, íris grande com brilho, cílios, sobrancelha fina arqueada, lábios
coloridos e blush. Sorteados por rosto: tom de pele, cor da íris, tamanho e inclinação do olho, sobrancelha, nariz, boca, sardas,
rugas. O MORTO (metade de baixo do atlas) é o mesmo rosto de olhos fechados e boca neutra, sem sorriso.

Uso: python3 desenho.py [semente]   ->  assets/personagens/rostos.jpg e rostos.json (+ prévia em desenho_previa.png aqui)"""
import json, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.environ.get('ROSTOS_SAIDA') or os.path.join(AQUI, '..', '..', '..', '..', '..', 'assets', 'personagens')
COLS, ROWS, CELL, SRC = 6, 6, 256, 474
SS = 3                                   # (supersampling: desenha em 3× e reduz — traço liso)
N = COLS * ROWS
JOGADOR = 0
# tons de pele (sRGB), do mais claro ao mais escuro
PELES = [(236, 196, 166), (226, 178, 142), (212, 158, 118), (194, 138, 98), (172, 116, 80), (148, 98, 66), (124, 80, 54), (100, 64, 44),
         (82, 52, 38)]
IRIS = [(92, 58, 34), (70, 44, 28), (120, 84, 46), (52, 34, 24), (74, 104, 132), (84, 118, 84), (110, 112, 100), (40, 30, 24)]
LABIOS = [(178, 86, 92), (196, 104, 110), (150, 70, 74), (206, 120, 120), (166, 92, 84)]
EYE_L, EYE_R, MOUTH = (148, 158), (325, 158), (240, 335)


def P(x, y):
    return (x * SS, y * SS)


class Rosto:
    def __init__(self, rnd, fem, pele):
        self.r, self.fem, self.pele = rnd, fem, np.array(pele, float)
        r = rnd
        self.iris = IRIS[r.randrange(len(IRIS))] if not fem or r.random() < 0.85 else IRIS[r.randrange(4, 7)]
        self.eye_w = (116 if fem else 86) * r.uniform(0.94, 1.06)
        self.eye_h = (72 if fem else 30) * r.uniform(0.9, 1.1)
        self.tilt = r.uniform(-4, 6) if fem else r.uniform(-6, 2)          # (graus: + a ponta de fora sobe)
        self.brow_th = (11 if fem else 22) * r.uniform(0.85, 1.15)
        self.brow_ang = r.uniform(6, 16) if fem else r.uniform(-26, -12)    # (homem: franzida, a ponta de dentro desce)
        self.brow_y = (100 if fem else 118) + r.uniform(-5, 5)
        self.nose_w = (22 if fem else 34) * r.uniform(0.85, 1.15)
        self.mouth_w = (96 if fem else 100) * r.uniform(0.9, 1.1)
        self.smile = r.uniform(0.3, 1.0) if fem else r.uniform(-0.6, 0.15)
        self.lips = LABIOS[r.randrange(len(LABIOS))]
        self.freckles = r.random() < (0.25 if fem else 0.12) and pele[0] > 170
        self.age = 0.0 if fem else (r.random() ** 2 if r.random() < 0.6 else 0.0)
        self.blush = fem and r.random() < 0.8
        self.hair = np.array([(26, 20, 16), (52, 34, 22), (90, 60, 34), (30, 24, 20)][r.randrange(4)], float)

    # ---- cores
    def tone(self, k, warm=0.0):
        c = self.pele * k
        c = c + np.array([1.0, 0.25, -0.35]) * warm * 30
        return tuple(int(v) for v in np.clip(c, 0, 255))

    def paint(self, dead=False):
        S = SRC * SS
        base = Image.new('RGB', (S, S), self.tone(1.0))
        # LUZ pintada: camadas de sombra (multiplica) e de luz (soma) com bordas macias
        sh = Image.new('L', (S, S), 0); d = ImageDraw.Draw(sh)
        hi = Image.new('L', (S, S), 0); h = ImageDraw.Draw(hi)
        ex = (EYE_L[0], EYE_R[0]); ey = EYE_L[1]
        for cx in ex:                                                         # órbitas: sombra sob a arcada, mais funda no canto de dentro
            inner = 1 if cx < 237 else -1
            d.ellipse([*P(cx - 50, ey - 36), *P(cx + 50, ey + 26)], fill=95 if not self.fem else 55)
            d.ellipse([*P(cx - 20 + inner * 26, ey - 30), *P(cx + 20 + inner * 26, ey + 20)], fill=130 if not self.fem else 70)
        # lados do nariz e sob a ponta
        nw = self.nose_w
        for s in (-1, 1):
            d.polygon([P(237 + s * 14, 186), P(237 + s * (nw + 8), 286), P(237 + s * (nw - 6), 300), P(237 + s * 6, 200)], fill=110)
        d.ellipse([*P(237 - nw, 296), *P(237 + nw, 312)], fill=120)
        # vincos do nariz à boca (homem e mais velhos)
        k_fold = (150 if not self.fem else 60) + int(80 * self.age)
        for s in (-1, 1):
            d.line([P(237 + s * (nw + 6), 282), P(237 + s * (self.mouth_w * 0.62), 330), P(237 + s * (self.mouth_w * 0.66), 360)],
                   fill=k_fold, width=int((10 if not self.fem else 6) * SS))
        d.ellipse([*P(MOUTH[0] - 34, MOUTH[1] + 20), *P(MOUTH[0] + 34, MOUTH[1] + 40)], fill=120)          # sob o lábio de baixo
        if not self.fem:                                                      # maçãs fundas e mandíbula (herói de quadrinho)
            for s in (-1, 1):
                d.ellipse([*P(237 + s * 140 - 18, 262), *P(237 + s * 140 + 18, 350)], fill=60)
        # luzes: testa, ponte e ponta do nariz, maçãs do rosto, queixo
        h.ellipse([*P(170, 40), *P(304, 100)], fill=120)
        h.polygon([P(232, 170), P(242, 170), P(246, 280), P(228, 280)], fill=150)
        h.ellipse([*P(226, 268), *P(248, 286)], fill=170)
        for s in (-1, 1):
            h.ellipse([*P(237 + s * 105 - 42, 205), *P(237 + s * 105 + 42, 250)], fill=110)
        h.ellipse([*P(212, 392), *P(262, 418)], fill=110)
        sh = sh.filter(ImageFilter.GaussianBlur(6 * SS)); hi = hi.filter(ImageFilter.GaussianBlur(8 * SS))
        a = np.asarray(base, float)
        s_ = np.asarray(sh, float)[..., None] / 255.0
        l_ = np.asarray(hi, float)[..., None] / 255.0
        dark = np.array(self.tone(0.66, warm=0.4), float)
        light = np.array(self.tone(1.14, warm=-0.1), float)
        a = a * (1 - s_) + dark * s_
        a = a * (1 - 0.6 * l_) + light * 0.6 * l_
        if self.blush:
            bl = Image.new('L', (S, S), 0); b = ImageDraw.Draw(bl)
            for s in (-1, 1):
                b.ellipse([*P(237 + s * 110 - 38, 228), *P(237 + s * 110 + 38, 262)], fill=120)
            bl = np.asarray(bl.filter(ImageFilter.GaussianBlur(14 * SS)), float)[..., None] / 255.0
            a = a * (1 - 0.35 * bl) + np.array([226, 120, 120], float) * 0.35 * bl
        img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        dr = ImageDraw.Draw(img)
        r = random.Random(hash((tuple(self.pele), self.eye_w)) & 0xffff)
        if self.freckles:
            for _ in range(46):
                x = 237 + r.gauss(0, 62); y = 236 + r.gauss(0, 18)
                rr = r.uniform(1.2, 2.4)
                dr.ellipse([*P(x - rr, y - rr), *P(x + rr, y + rr)], fill=self.tone(0.74, 0.5))
        line = self.tone(0.30 if not self.fem else 0.34, 0.6)
        if self.age > 0.25:                                                   # rugas: testa e pés de galinha
            for k in range(3):
                y = 78 + k * 14
                dr.arc([*P(180, y), *P(294, y + 24)], 200, 340, fill=self.tone(0.72, 0.4), width=int(2.4 * SS))
            for cx, s in ((EYE_L[0], -1), (EYE_R[0], 1)):
                for k in (-1, 0, 1):
                    dr.line([P(cx + s * 40, ey + 4 * k), P(cx + s * 54, ey + 10 * k - 2)], fill=self.tone(0.72, 0.4), width=int(2 * SS))
        # ---- sobrancelhas (espessas e retas no homem; finas e arqueadas na mulher)
        for cx, s in ((EYE_L[0], -1), (EYE_R[0], 1)):
            inner, outer = cx - s * 44, cx + s * 46
            ang = math.radians(self.brow_ang)
            y_in = self.brow_y - math.sin(ang) * 22           # (ângulo < 0: a ponta de dentro desce — cara fechada)
            y_out = self.brow_y + math.sin(ang) * 22
            mid = (cx + s * 6, min(y_in, y_out) - (12 if self.fem else 4))
            pts = [self._bez((inner, y_in), mid, (outer, y_out), t) for t in np.linspace(0, 1, 24)]
            th = self.brow_th
            top = [(x, y - th * (0.55 + 0.45 * (1 - t) if not self.fem else 0.5 + 0.5 * math.sin(math.pi * min(t * 1.2, 1))))
                   for (x, y), t in zip(pts, np.linspace(0, 1, 24))]
            bot = [(x, y + th * 0.45) for x, y in pts]
            poly = [P(*q) for q in top] + [P(*q) for q in bot[::-1]]
            dr.polygon(poly, fill=tuple(int(v) for v in self.hair))
        # ---- olhos
        for cx, s in ((EYE_L[0], -1), (EYE_R[0], 1)):
            self._eye(dr, cx, ey, s, dead, line)
        # ---- nariz: as asas e a ponta, em traço
        wl = 6 if not self.fem else 4.5
        dr.arc([*P(237 - nw - 6, 278), *P(237 - nw + 18, 304)], 100, 250, fill=line, width=int(wl * SS))
        dr.arc([*P(237 + nw - 18, 278), *P(237 + nw + 6, 304)], 290, 80, fill=line, width=int(wl * SS))
        for s in (-1, 1):
            dr.ellipse([*P(237 + s * nw * 0.45 - 5, 296), *P(237 + s * nw * 0.45 + 5, 303)], fill=self.tone(0.5, 0.6))
        # ---- boca
        self._mouth(dr, dead, line)
        return img.resize((SRC, SRC), Image.LANCZOS)

    @staticmethod
    def _bez(a, b, c, t):
        return ((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * b[0] + t * t * c[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * b[1] + t * t * c[1])

    def _eye(self, dr, cx, cy, s, dead, line):
        w, h = self.eye_w / 2, self.eye_h / 2
        tl = math.radians(self.tilt) * s
        k_t = math.tan(math.radians(self.tilt)) * 0.35
        rot = lambda x, y: (cx + x, cy + y - x * s * k_t)        # (a ponta de fora sobe com a inclinação)
        n = 32
        upper = [rot(-w + 2 * w * i / (n - 1), -h * math.sin(math.pi * i / (n - 1)) ** (0.8 if self.fem else 0.6)
                     * (1.0 + 0.25 * (i / (n - 1) - 0.5) * s * (1 if not self.fem else -0.6))) for i in range(n)]
        lower = [rot(-w + 2 * w * i / (n - 1), h * 0.85 * math.sin(math.pi * i / (n - 1)) ** 1.2) for i in range(n)]
        if dead:                                                              # fechado: a linha da pálpebra curvada para baixo e os cílios
            closed = [rot(-w + 2 * w * i / (n - 1), h * 0.35 * math.sin(math.pi * i / (n - 1))) for i in range(n)]
            dr.line([P(*q) for q in closed], fill=line, width=int((9 if self.fem else 8) * SS), joint='curve')
            crease = [rot(-w * 0.8 + 1.6 * w * i / (n - 1), -h * 0.9 - 4 - 6 * math.sin(math.pi * i / (n - 1))) for i in range(n)]
            dr.line([P(*q) for q in crease], fill=self.tone(0.7, 0.4), width=int(2.2 * SS), joint='curve')
            if self.fem:
                for i in range(4, n - 2, 5):
                    x, y = closed[i]
                    dr.line([P(x, y), P(x + s * (i / n) * 4, y + 7)], fill=line, width=int(2.2 * SS))
            return
        poly = [P(*q) for q in upper] + [P(*q) for q in lower[::-1]]
        dr.polygon(poly, fill=(244, 240, 234))
        # íris (escondida em cima pela pálpebra)
        ir = (h * 1.05 if self.fem else h * 1.25)
        icx, icy = cx - s * 1.5, cy + (2 if self.fem else 1)
        mask = Image.new('L', (SRC * SS, SRC * SS), 0); ImageDraw.Draw(mask).polygon(poly, fill=255)
        layer = Image.new('RGB', mask.size, (0, 0, 0)); L = ImageDraw.Draw(layer)
        ic = np.array(self.iris, float)
        L.ellipse([*P(icx - ir, icy - ir), *P(icx + ir, icy + ir)], fill=tuple(int(v) for v in ic * 0.6))
        L.ellipse([*P(icx - ir * 0.82, icy - ir * 0.7), *P(icx + ir * 0.82, icy + ir * 0.92)], fill=tuple(int(v) for v in ic))
        L.ellipse([*P(icx - ir * 0.42, icy - ir * 0.42), *P(icx + ir * 0.42, icy + ir * 0.42)], fill=(14, 10, 10))
        hr = ir * (0.30 if self.fem else 0.22)
        L.ellipse([*P(icx + ir * 0.25 - hr, icy - ir * 0.38 - hr), *P(icx + ir * 0.25 + hr, icy - ir * 0.38 + hr)], fill=(255, 255, 255))
        imask = Image.new('L', mask.size, 0)
        ImageDraw.Draw(imask).ellipse([*P(icx - ir, icy - ir), *P(icx + ir, icy + ir)], fill=255)
        imask = Image.fromarray(np.minimum(np.asarray(imask), np.asarray(mask)))
        dr._image.paste(layer, (0, 0), imask)
        # sombra da pálpebra sobre o branco
        lid = [P(*q) for q in upper] + [P(x, y + h * 0.35) for x, y in upper[::-1]]
        ov = Image.new('L', mask.size, 0); ImageDraw.Draw(ov).polygon(lid, fill=70)
        ov = Image.fromarray(np.minimum(np.asarray(ov), np.asarray(mask)))
        dr._image.paste(Image.new('RGB', mask.size, self.tone(0.55, 0.3)), (0, 0), ov)
        # contorno: pálpebra de cima grossa (e os cílios na mulher), a de baixo fina
        dr.line([P(*q) for q in upper], fill=(28, 20, 18) if self.fem else line, width=int((10 if self.fem else 9) * SS), joint='curve')
        dr.line([P(*q) for q in lower[n // 6:]], fill=self.tone(0.45, 0.4), width=int(3.5 * SS), joint='curve')
        crease = [rot(-w * 0.85 + 1.7 * w * i / (n - 1), -h - (7 if self.fem else 5) - (5 if self.fem else 3) * math.sin(math.pi * i / (n - 1)))
                  for i in range(n)]
        dr.line([P(*q) for q in crease], fill=self.tone(0.55, 0.4), width=int(4 * SS), joint='curve')
        if self.fem:                                                          # cílios: a ponta de fora levanta
            x, y = upper[-1] if s > 0 else upper[0]
            dr.polygon([P(x, y + 4), P(x + s * 22, y - 12), P(x - s * 4, y - 6)], fill=(28, 20, 18))
            for i in range(n // 2, n - 3, 4) if s > 0 else range(3, n // 2, 4):
                x, y = upper[i]
                dr.line([P(x, y), P(x + s * 9, y - 11)], fill=(28, 20, 18), width=int(3.5 * SS))

    def _mouth(self, dr, dead, line):
        mx, my = MOUTH
        w = self.mouth_w / 2
        smile = 0.0 if dead else self.smile
        n = 30
        curve = lambda t: my - smile * 8 * (2 * t - 1) ** 2 + smile * 3       # (sorriso: as pontas sobem; < 0: descem)
        pts = [(mx - w + 2 * w * i / (n - 1), curve(i / (n - 1))) for i in range(n)]
        if self.fem:
            lip = self.lips if not dead else tuple(int(v * 0.85 + 30) for v in self.lips)
            up = [(x, y - 14 * math.sin(math.pi * i / (n - 1)) ** 0.7 + (3 if abs(i - n / 2) < 2 else 0)) for i, (x, y) in enumerate(pts)]
            lo = [(x, y + 20 * math.sin(math.pi * i / (n - 1)) ** 0.8) for i, (x, y) in enumerate(pts)]
            dr.polygon([P(*q) for q in up] + [P(*q) for q in pts[::-1]], fill=tuple(int(v * 0.86) for v in lip))
            dr.polygon([P(*q) for q in pts] + [P(*q) for q in lo[::-1]], fill=lip)
            dr.ellipse([*P(mx - 12, my + 3), *P(mx + 10, my + 8)], fill=tuple(min(255, int(v * 1.18 + 20)) for v in lip))
            dr.line([P(*q) for q in pts], fill=tuple(int(v * 0.4) for v in lip), width=int(4.5 * SS), joint='curve')
        else:
            dr.line([P(*q) for q in pts], fill=line, width=int(8 * SS), joint='curve')
            lip = self.tone(0.78, 0.9)
            lo = [(x, y + 3 + 9 * math.sin(math.pi * i / (n - 1))) for i, (x, y) in enumerate(pts[6:-6])]
            dr.line([P(*q) for q in lo[4:-4]], fill=lip, width=int(3 * SS), joint='curve')
            dr.line([P(mx - w * 0.5, my - 12), P(mx + w * 0.5, my - 12)], fill=self.tone(0.86, 0.6), width=int(3 * SS))


def main(seed=7):
    rnd = random.Random(seed)
    fem_ids = set(range(1, N, 2)) - {JOGADOR}          # (metade feminina; o 0 é o do jogador, masculino)
    atlas = Image.new('RGB', (COLS * CELL, 2 * ROWS * CELL))
    faces = []
    for i in range(N):
        fem = i in fem_ids
        pele = PELES[i % len(PELES)] if i else PELES[4]
        R = Rosto(random.Random(seed * 1000 + i), fem, pele)
        for dead, row0 in ((False, 0), (True, ROWS)):
            im = R.paint(dead).resize((CELL, CELL), Image.LANCZOS)
            atlas.paste(im, ((i % COLS) * CELL, (row0 + i // COLS) * CELL))
        faces.append({'pele': [int(v) for v in pele], 'f': int(fem), 'barba': 0})
    os.makedirs(SAIDA, exist_ok=True)
    atlas.save(os.path.join(SAIDA, 'rostos.jpg'), quality=90)
    json.dump({'cols': COLS, 'rows': ROWS, 'morto': 1, 'cell': CELL, 'jogador': JOGADOR, 'estilo': 'desenho',
               'molde': {'olhoE': [EYE_L[0] / SRC, EYE_L[1] / SRC], 'olhoD': [EYE_R[0] / SRC, EYE_R[1] / SRC],
                         'boca': [MOUTH[0] / SRC, MOUTH[1] / SRC]},
               'rostos': faces}, open(os.path.join(SAIDA, 'rostos.json'), 'w'), separators=(',', ':'))
    atlas.resize((atlas.width // 2, atlas.height // 2)).save(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'desenho_previa.png'))
    print(N, 'rostos de desenho ->', SAIDA)


if __name__ == '__main__':
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 7)
