"""O rosto MORTO de cada textura (rosto_NN.jpg -> rosto_NN_morto.jpg): a MESMA foto com os olhos fechados e a boca relaxada (sem
sorriso, lábios fechados). É a única expressão dos rostos de textura: o shader troca para ela quando o clipe pede olhos fechados
(caído, morto).
- Olhos: os contornos das pálpebras pelo MediaPipe (FaceLandmarker); o olho aberto é preenchido com a pele em volta (inpaint) e
  ganha a linha dos cílios onde as pálpebras se encontram (um arco pouco abaixo do meio da abertura) e uma dobra leve acima.
- Boca: os cantos descem até a altura do meio dos lábios (some o sorriso) e os lábios se fecham — uma deformação suave da própria
  foto, puxando os pontos do contorno da boca (nada pintado por cima).
Uso: python3 morto.py --modelo face_landmarker.task   (o modelo do MediaPipe:
https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task)"""
import argparse, os
import numpy as np
import cv2
import mediapipe as mp
from mediapipe.tasks import python as mpp
from mediapipe.tasks.python import vision

AQUI = os.path.dirname(os.path.abspath(__file__))
OLHO_D = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]     # (lado esquerdo da imagem)
OLHO_E = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]
CANTOS_OLHO = {'D': (33, 133), 'E': (362, 263)}
SUP = {'D': [246, 161, 160, 159, 158, 157, 173], 'E': [398, 384, 385, 386, 387, 388, 466]}   # pálpebra de cima (de fora para dentro)
INF = {'D': [7, 163, 144, 145, 153, 154, 155], 'E': [382, 381, 380, 374, 373, 390, 249]}
LAB_SUP_IN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]                           # contorno de dentro dos lábios
LAB_INF_IN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308]
LAB_SUP_OUT = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291]
LAB_INF_OUT = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291]


def pontos(det, img):
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(img)))
    if not r.face_landmarks:
        return None
    h, w = img.shape[:2]
    return np.array([[p.x * w, p.y * h] for p in r.face_landmarks[0]], np.float64)


def fecha_olhos(img, P):
    out = img.copy()
    for lado, idx in (('D', OLHO_D), ('E', OLHO_E)):
        poly = P[idx].astype(np.int32)
        mask = np.zeros(img.shape[:2], np.uint8)
        cv2.fillPoly(mask, [poly], 255)
        mask = cv2.dilate(mask, np.ones((5, 5), np.uint8), iterations=2)
        out = cv2.inpaint(out, mask, 9, cv2.INPAINT_TELEA)
        # pele da pálpebra: o inpaint deixa manchas — suaviza só dentro da máscara
        soft = cv2.GaussianBlur(out, (0, 0), 3.0)
        m = cv2.GaussianBlur(mask, (0, 0), 2.0)[..., None] / 255.0
        out = (out * (1 - m) + soft * m).astype(np.uint8)
        # a linha dos cílios: de canto a canto, um arco a ~60% da abertura (as pálpebras se encontram embaixo do meio)
        a, b = P[CANTOS_OLHO[lado][0]], P[CANTOS_OLHO[lado][1]]
        sup, inf = P[SUP[lado]], P[INF[lado]]
        aber = np.mean(inf[:, 1]) - np.mean(sup[:, 1])
        ts = np.linspace(0, 1, 24)
        base = a[None] * (1 - ts[:, None]) + b[None] * ts[:, None]
        arco = base + np.stack([np.zeros_like(ts), np.sin(ts * np.pi) * max(aber, 4.0) * 0.38], 1)
        escuro = np.percentile(img[mask > 0].reshape(-1, 3), 8, axis=0)                   # (os cílios: o mais escuro do olho aberto)
        lin = np.zeros(img.shape[:2], np.uint8)
        cv2.polylines(lin, [arco.astype(np.int32)], False, 255, 2, cv2.LINE_AA)
        lin = cv2.GaussianBlur(lin, (0, 0), 1.0)[..., None] / 255.0
        out = (out * (1 - 0.65 * lin) + escuro[None, None] * 0.65 * lin).astype(np.uint8)
        # dobra da pálpebra: uma sombra leve um pouco acima, seguindo o arco
        dobra = np.zeros(img.shape[:2], np.uint8)
        cv2.polylines(dobra, [(arco - np.array([0, max(aber, 4.0) * 0.9])).astype(np.int32)[3:-3]], False, 255, 2, cv2.LINE_AA)
        dobra = cv2.GaussianBlur(dobra, (0, 0), 2.0)[..., None] / 255.0
        out = (out * (1 - 0.18 * dobra)).astype(np.uint8)
    return out


def relaxa_boca(img, P):
    """Deformação suave (inversa, por funções gaussianas): cada ponto de controle vai de src para dst e arrasta a foto em volta."""
    src, dst = [], []
    c_esq, c_dir = P[61], P[291]
    meio = (P[13] + P[14]) / 2.0
    lab = np.linalg.norm(c_dir - c_esq)
    for c, sx in ((c_esq, 1.0), (c_dir, -1.0)):   # cantos: sem sorriso — descem um pouco abaixo do meio dos lábios e voltam para dentro
        src.append(c); dst.append(np.array([c[0] + sx * lab * 0.04, max(c[1], meio[1] + 0.075 * lab)]))
    sigs = [lab * 0.24, lab * 0.24]
    for i_s, i_i in zip(LAB_SUP_IN[2:-2], LAB_INF_IN[2:-2]):                               # lábios abertos (dentes): os de dentro se encontram
        s_, i_ = P[i_s], P[i_i]
        if i_[1] - s_[1] > 2.5:
            m = (s_ + i_) / 2.0
            src += [s_, i_]; dst += [np.array([s_[0], m[1] - 0.6]), np.array([i_[0], m[1] + 0.6])]; sigs += [lab * 0.07, lab * 0.07]
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    # cada ponto arrasta a foto em volta (gaussiana em torno do destino), somando: os cantos ficam longe um do outro (sem conflito)
    dx = np.zeros((h, w)); dy = np.zeros((h, w))
    for s_, d, sg in zip(src, dst, sigs):
        g = np.exp(-((xx - d[0]) ** 2 + (yy - d[1]) ** 2) / (2 * sg * sg))
        dx += g * (s_[0] - d[0]); dy += g * (s_[1] - d[1])
    mapx = (xx + dx).astype(np.float32); mapy = (yy + dy).astype(np.float32)
    return cv2.remap(img, mapx, mapy, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--modelo', required=True)
    a = ap.parse_args()
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpp.BaseOptions(model_asset_path=a.modelo), num_faces=1))
    arqs = sorted(f for f in os.listdir(AQUI) if f.startswith('rosto_') and f.endswith('.jpg') and '_morto' not in f)
    for f in arqs:
        img = cv2.cvtColor(cv2.imread(os.path.join(AQUI, f)), cv2.COLOR_BGR2RGB)
        P = pontos(det, img)
        if P is None:
            print('sem rosto detectado:', f); out = img
        else:
            out = relaxa_boca(fecha_olhos(img, P), P)
        cv2.imwrite(os.path.join(AQUI, f.replace('.jpg', '_morto.jpg')), cv2.cvtColor(out, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 92])
    print(len(arqs), 'rostos mortos')


main()
