"""Textura da orelha (sombreado multiplicativo, projetada de lado sobre a orelha do modelo base).

    python3 orelha.py saida.png [tamanho]

RGB = o que multiplica a cor da pele (1,0 = neutro; a concha é mais escura e avermelhada, a crista da hélice um pouco mais clara),
A = onde a textura vale (a elipse da orelha). Como é só sombreado, funciona para qualquer tom de pele. Eixos: u = da frente (trago)
para trás, v = de baixo para cima; a orelha direita e a esquerda usam a mesma imagem (a anatomia é simétrica).
Proporção 45 × 80 mm (a mesma da elipse da orelha no modelo)."""
import sys
import numpy as np
from PIL import Image, ImageFilter


def gauss(x, y, cx, cy, rx, ry):
    return np.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2))


def make(w=288):
    h = int(round(w * 80 / 45))
    ys, xs = np.mgrid[0:h, 0:w].astype(float)
    x = (xs / (w - 1) - 0.5) * 2.0            # -1 frente … +1 trás
    y = (0.5 - ys / (h - 1)) * 2.0            # +1 topo … -1 lóbulo
    r = np.hypot(x, y)
    mul = np.ones((h, w, 3))

    def shade(m, tint=(1.0, 1.0, 1.0)):
        for c in range(3):
            mul[..., c] *= 1.0 + (tint[c] - 1.0) * m

    th = np.arctan2(y, x)

    def seg(p0, p1, wd):
        """Gaussiana ao longo de um segmento (uma crista fina)."""
        (x0, y0), (x1, y1) = p0, p1
        dx, dy = x1 - x0, y1 - y0
        t = np.clip(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy), 0, 1)
        d = np.hypot(x - (x0 + t * dx), y - (y0 + t * dy))
        return np.exp(-(d / wd) ** 2)

    # hélice: a borda enrolada, de espessura irregular — fio claro na crista e sombra logo por dentro (escafa)
    rh = 0.80 + 0.05 * np.sin(2 * th + 0.6)
    shade(np.exp(-((r - rh) / 0.07) ** 2), (1.14, 1.11, 1.09))
    shade(np.exp(-((r - rh + 0.13) / 0.07) ** 2) * np.clip((y + 0.75) / 0.35, 0, 1), (0.70, 0.64, 0.62))
    shade(np.clip((r - 0.90) / 0.10, 0, 1), (0.72, 0.68, 0.66))
    # anti-hélice: crista em Y (haste embaixo, dois ramos para cima), com sombra ao lado
    stem = seg((0.05, -0.42), (0.14, 0.08), 0.085)
    cr1 = seg((0.14, 0.08), (-0.18, 0.52), 0.075)           # ramo da frente (para cima e para o rosto)
    cr2 = seg((0.14, 0.08), (0.42, 0.44), 0.075)            # ramo de trás
    ridge = np.clip(stem + cr1 + cr2, 0, 1)
    shade(ridge, (1.16, 1.12, 1.10))
    shade(np.clip(seg((0.28, -0.40), (0.34, 0.05), 0.07), 0, 1), (0.76, 0.70, 0.68))     # a sombra atrás da haste
    shade(np.clip(seg((-0.10, 0.28), (0.0, 0.52), 0.06), 0, 1), (0.66, 0.58, 0.56))      # fossa triangular entre os ramos
    # concha: cavidade escura e avermelhada em forma de feijão, com o canal do ouvido ainda mais escuro
    shade(gauss(x, y, -0.12, -0.17, 0.30, 0.26) + 0.7 * gauss(x, y, -0.02, 0.0, 0.20, 0.18), (0.42, 0.30, 0.28))
    shade(gauss(x, y, -0.26, -0.14, 0.11, 0.11), (0.50, 0.38, 0.36))
    # trago (aba da frente, clara, sombra atrás dela) e antitrago (a pontinha embaixo)
    shade(gauss(x, y, -0.62, -0.16, 0.12, 0.15), (1.16, 1.10, 1.08))
    shade(gauss(x, y, -0.46, -0.16, 0.07, 0.15), (0.60, 0.52, 0.50))
    shade(gauss(x, y, -0.14, -0.58, 0.13, 0.09), (1.12, 1.08, 1.06))
    shade(gauss(x, y, -0.14, -0.47, 0.12, 0.05), (0.66, 0.58, 0.56))
    # lóbulo macio e um pouco mais quente
    shade(gauss(x, y, 0.0, -0.80, 0.34, 0.15), (1.06, 0.99, 0.96))
    mul = 1.0 + (mul - 1.0) * 1.4                                # (contraste: a orelha acompanha o rosto, que é uma foto)
    img = np.clip(mul, 0, 1.95) * 0.5                       # (0,5 = 1,0 neutro; o shader multiplica por 2)
    alpha = np.clip((1.0 - r) / 0.06, 0.0, 1.0)
    rgba = np.dstack([np.clip(img, 0, 1), alpha])
    im = Image.fromarray((rgba * 255).astype("uint8"), "RGBA").filter(ImageFilter.GaussianBlur(1.2))
    # ruído fino (pele): ±2%
    arr = np.asarray(im).astype(float)
    noise = np.random.default_rng(3).normal(0, 2.5, arr.shape[:2])
    for c in range(3):
        arr[..., c] = np.clip(arr[..., c] + noise, 0, 255)
    return Image.fromarray(arr.astype("uint8"), "RGBA")


if __name__ == "__main__":
    make(int(sys.argv[2]) if len(sys.argv) > 2 else 288).save(sys.argv[1])
