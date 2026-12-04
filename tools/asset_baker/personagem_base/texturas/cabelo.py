"""Texturas de fios dos cabelos (sombreado multiplicativo, ladrilháveis).

    python3 cabelo.py pasta_de_saida [tamanho]      # grava fios_retos.png, fios_ondulados.png, cachos.png, raspado.png

RGB = o que multiplica a cor do cabelo (0,5 = neutro; o shader multiplica por 2; o que passa de 1,0 também vira brilho), A = 1.
Eixos: v corre do alto da cabeça para a ponta dos fios; u corre em volta. Um tipo de cabelo = uma textura + a forma (HAIR_STYLE no
build_character.py). Para um tipo novo: desenhe a textura aqui e, se precisar de forma nova, um estilo em build_parts."""
import os
import sys
import numpy as np
from PIL import Image, ImageFilter


def _wrap_blur(a, sigma):
    """Desfoque que respeita o ladrilho (as bordas se emendam)."""
    h, w = a.shape[:2]
    big = np.tile(a, (3, 3) + (1,) * (a.ndim - 2))
    im = Image.fromarray(np.clip(big * 255, 0, 255).astype("uint8"))
    im = im.filter(ImageFilter.GaussianBlur(sigma))
    return np.asarray(im).astype(float)[h:2 * h, w:2 * w] / 255.0


def _finish(shade, rng, name, out_dir):
    """shade: (h,w) multiplicador 0..~1,9. Grava RGBA (cinza quente; neutro 0,5)."""
    n = rng.normal(0, 0.012, shade.shape)
    v = np.clip((shade + n) * 0.5, 0, 1)
    rgb = np.dstack([v * 1.0, v * 0.985, v * 0.97])
    img = np.dstack([rgb, np.ones(shade.shape)])
    Image.fromarray((np.clip(img, 0, 1) * 255).astype("uint8"), "RGBA").save(os.path.join(out_dir, name))


def strands(size, rng, wavy=0.0, density=1.0):
    """Fios que descem (v), cada um com largura, brilho e ondulação próprios; sombra entre os fios e fio claro (brilho) no meio."""
    h = w = size
    shade = np.full((h, w), 0.82)
    n = int(120 * density * size / 256)
    ys = np.arange(h)[:, None].astype(float)
    xs = np.arange(w)[None, :].astype(float)
    for _ in range(n):
        x0 = rng.uniform(0, w)
        width = rng.uniform(0.9, 2.4) * size / 256
        amp = wavy * rng.uniform(0.6, 1.2) * size / 256 * 9
        per = rng.uniform(0.7, 1.3) * size / 3.2
        ph = rng.uniform(0, 2 * np.pi)
        dx = (xs - x0 - amp * np.sin(2 * np.pi * ys / per + ph) + w / 2) % w - w / 2
        lum = rng.uniform(0.9, 1.7)
        core = np.exp(-(dx / width) ** 2) * lum
        # cada fio some e volta ao longo do comprimento (mechas), sem ficar listrado
        fade = 0.55 + 0.45 * np.sin(2 * np.pi * ys / rng.uniform(size * 0.5, size) + rng.uniform(0, 6.28)) ** 2
        shade = np.maximum(shade, 0.82 + (lum - 0.82) * core * fade)
        shade -= 0.10 * np.exp(-((np.abs(dx) - width * 1.9) / (width * 0.9)) ** 2) * fade * (shade > 0.5)
    # mechas largas: bandas de luz e sombra
    band = 0.10 * np.sin(2 * np.pi * (xs / w) * rng.integers(5, 9) + 0.9 * np.sin(2 * np.pi * ys / h))
    return np.clip(shade * (1.0 + band) * 0.92, 0.2, 1.95)


def curls(size, rng):
    """Cachinhos/coils: células com a espiral enrolada (miolo escuro, borda clara), em grade irregular."""
    h = w = size
    cell = size / 8.0
    shade = np.full((h, w), 0.62)
    ys, xs = np.mgrid[0:h, 0:w].astype(float)
    for gy in range(-1, 9):
        for gx in range(-1, 9):
            cx = (gx + 0.5 + rng.uniform(-0.28, 0.28) + (0.5 if gy % 2 else 0.0)) * cell
            cy = (gy + 0.5 + rng.uniform(-0.28, 0.28)) * cell
            rad = cell * rng.uniform(0.62, 0.80)
            dx = (xs - cx + w / 2) % w - w / 2
            dy = (ys - cy + h / 2) % h - h / 2
            r = np.hypot(dx, dy)
            th = np.arctan2(dy, dx)
            spiral = np.sin(3.2 * (r / rad) * np.pi - th * 1.0 + rng.uniform(0, 6.28))
            m = np.clip(1.0 - r / rad, 0, 1)
            shade = np.maximum(shade, 0.70 + 0.9 * m ** 0.6 * (0.55 + 0.45 * spiral) * (r < rad))
            shade -= 0.45 * np.exp(-((r - rad * 1.02) / (rad * 0.16)) ** 2)        # a sombra entre um cacho e o outro
            shade -= 0.30 * np.exp(-(r / (rad * 0.18)) ** 2)                        # o miolo
    return np.clip(shade, 0.15, 1.9)


def stipple(size, rng):
    """Cabelo rente: pontinhos (raiz de cada fio) sobre uma base fosca, e um leve sentido de crescimento."""
    h = w = size
    shade = np.full((h, w), 0.78)
    n = int(size * size / 7)
    py = rng.integers(0, h, n)
    px = rng.integers(0, w, n)
    amt = rng.uniform(0.15, 0.55, n)
    np.add.at(shade, (py, px), amt)
    sh = _wrap_blur(shade, 0.9) * 1.0
    return np.clip(sh * 1.35, 0.25, 1.7)


def main(out_dir, size=512):
    os.makedirs(out_dir, exist_ok=True)
    rng = np.random.default_rng(7)
    _finish(strands(size, rng, wavy=0.0, density=1.0), rng, "fios_retos.png", out_dir)
    _finish(strands(size, rng, wavy=1.0, density=0.8), rng, "fios_ondulados.png", out_dir)
    _finish(curls(size, rng), rng, "cachos.png", out_dir)
    _finish(stipple(size, rng), rng, "raspado.png", out_dir)


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 512)
