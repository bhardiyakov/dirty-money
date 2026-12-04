"""
Procedural rounded low-poly base character (GTA San Andreas style proportions) for Babylon.js + Havok.

Output: character_base.glb
- Y-up, meters, feet at y=0, facing +Z, T-pose rest
- 18-bone skeleton, smooth skinning (up to 2 bones per vertex, blended at joints)
- 3 skinned meshes: Body, Hair, Backpack (Hair/Backpack can be hidden or swapped per NPC)
- One material per role (Skin, Hair, Jacket...) so NPCs can be recolored at runtime
- Animations: Idle, Walk, Run (in place, looping)

----------------------------------------------------------------------------------------------------------------------------------
EXTENSÃO PARA O JOGO (Dirty Money) — o "motor" dos personagens: este modelo é o corpo de TODOS os personagens 3D do jogo, no visual
de personagem de GTA San Andreas (peças arredondadas de poucos lados, luz suave, mão de luva com o polegar, proporções de gente).

    python3 build_character.py                      # character_base.glb (o modelo como veio: jaqueta, colete, bermuda, bota, mochila)
    python3 build_character.py --tudo               # + character_hero.glb (o jogador) e os dados do jogo:
                                                    #   ../generator/modelo_base.js e ../../../assets/personagens/*.glb

Variantes (build_parts(detail, body)):
  detail  'hero' o JOGADOR: a resolução do modelo como veio (cabeça de 13 anéis × 16 lados, mangas de 10 × 10…), ~50% mais polígonos
                 que o NPC, gastos no rosto (olhos com o branco e a íris, sobrancelhas, lábios) e nas mãos
          'npc'  o NPC grande na tela (L0): os mesmos volumes com menos anéis e lados; o rosto é pintado pelo shader do jogo
          'mid' / 'far' / 'tiny'  os níveis dos NPCs de longe (menos lados, sem as peças miúdas)
  body    'm' | 'f' (a feminina: ombros e cintura mais estreitos, quadril mais largo, busto, braços mais finos)

Roupas: cada peça que depende da roupa da ficha tem uma MARCA (only) e o jogo só monta as da roupa do personagem:
  pernas   's' bermuda (coxa de bermuda, barra virada, canela de pele)    'p' calça comprida (perna inteira de calça)
  calçado  'b' bota / cano alto (cano até a canela)                       'n' tênis, sapato, chinelo (gola baixa no tornozelo)
  tronco   'j' paletó/jaqueta aberta (camisa por dentro e lapelas)        't' camiseta, polo, moletom… (tronco liso)
  braços   'L' manga comprida    'S' manga curta (com a barra)    'a' o braço de pele (manga curta e regata)
           'r' o ombro de pele (só a regata: na manga curta ele fica por baixo do pano)
O GLB sai com a roupa do modelo original (j, s, b, L).

No jogo (tools/asset_baker/generator/NpcGenMesh.js, G.lowBody), cada vértice entra nos 2 ossos equivalentes do esqueleto do gerador
(o mesmo das ~100 animações do jogo), com o peso da mistura, e cada peça vira um TIPO de peça da ficha do personagem (pele, camisa,
calça, calçado, cabelo…): as cores vêm da paleta de cada NPC e as regras de roupa continuam valendo. A oclusão de ambiente é assada
por vértice aqui (raios no hemisfério contra o próprio corpo): escurece axilas, pescoço, entre as pernas, debaixo da barra — a
"textura pintada" dos personagens de PS2. As animações Idle/Walk/Run deste arquivo ficam no GLB (para uso fora do jogo, com o
CharacterFactory.ts); no jogo valem os clipes do gerador, no mesmo esqueleto.
"""

import base64
import json
import math
import os
import struct
import sys

import numpy as np

OUTPUT_FILE = "character_base.glb"
FPS = 30


# ---------------------------------------------------------------- colors

def srgb_to_linear(hex_color):
    channels = [int(hex_color[i:i + 2], 16) / 255.0 for i in (1, 3, 5)]
    linear = []
    for c in channels:
        linear.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return linear + [1.0]


MATERIALS = {
    "Skin": "#E8B48A",
    "Hair": "#8A5A2B",
    "Eyes": "#2A1E18",
    "Jacket": "#3E6B3A",
    "Vest": "#8A5530",
    "Shirt": "#E6E0C8",
    "Shorts": "#4A5F8C",
    "Boots": "#A0642F",
    "Leather": "#6B4423",
    "Backpack": "#7A5232",
    "Bedroll": "#9A9590",
    "Accent": "#B0302A",
}
# (o rosto do jogador: materiais a mais, só no character_hero.glb)
MATERIALS_HERO = {
    "EyeWhite": "#F2EEE6",
    "Iris": "#3A2A1E",
    "Lips": "#B9675A",
}
MATERIAL_NAMES = list(MATERIALS.keys())
HAIR_STYLE = "espetado"      # estilos: espetado (o do jogo), raspado, crespo, ondulado; longos/presos: longo, rabo, coque, blackpower
HAIR_STYLES_GAME = ("chanel", "chanel_franja", "chanel_longo", "chanel_curto")   # os cabelos do jogo além do espetado (NpcGenMesh)


# ---------------------------------------------------------------- skeleton

BONES = [
    ("Root", None, (0.0, 0.0, 0.0)),
    ("Hips", "Root", (0.0, 0.95, 0.0)),
    ("Spine", "Hips", (0.0, 1.05, 0.0)),
    ("Chest", "Spine", (0.0, 1.24, 0.0)),
    ("Neck", "Chest", (0.0, 1.46, 0.0)),
    ("Head", "Neck", (0.0, 1.55, 0.0)),
]
for side, sign in (("L", 1.0), ("R", -1.0)):
    BONES += [
        (f"UpperArm.{side}", "Chest", (0.20 * sign, 1.40, 0.0)),
        (f"LowerArm.{side}", f"UpperArm.{side}", (0.47 * sign, 1.40, 0.0)),
        (f"Hand.{side}", f"LowerArm.{side}", (0.71 * sign, 1.40, 0.0)),
        (f"UpperLeg.{side}", "Hips", (0.10 * sign, 0.90, 0.0)),
        (f"LowerLeg.{side}", f"UpperLeg.{side}", (0.10 * sign, 0.50, 0.0)),
        (f"Foot.{side}", f"LowerLeg.{side}", (0.10 * sign, 0.09, 0.0)),
    ]

BONE_PARENT = {name: parent for name, parent, _ in BONES}
ORIG_BONE_WORLD = {name: np.array(pos) for name, _, pos in BONES}

# ---------------------------------------------------------------- proporções (mockup de referência)
# Escala por osso (eixos do mundo, na T-pose: os braços ficam no eixo x, as pernas no y, os pés no z), em torno da junta do osso.
# Cada vértice recebe a mistura (pelos pesos de skin) das escalas dos seus ossos, e os ossos filhos seguem o osso pai: o modelo
# continua um corpo só, com as juntas no lugar certo para as animações e para o encaixe do jogo. PROPORTIONS = None volta ao original.
PROPORTIONS = {
    # (estética de herói estilizado: peito fundo e largo, trapézio alto, braços, pernas, mãos e botas grandes, cabeça menor)
    "Hips":       (1.14, 1.00, 1.16),
    "Spine":      (1.24, 1.00, 1.28),
    "Chest":      (1.40, 1.00, 1.42),
    "Neck":       (1.45, 1.00, 1.40),
    "Head":       (1.14, 1.04, 1.12),
    "UpperArm":   (1.00, 1.72, 1.72),
    "LowerArm":   (1.00, 1.62, 1.62),
    "Hand":       (1.85, 1.85, 1.85),
    "UpperLeg":   (1.62, 0.93, 1.55),
    "LowerLeg":   (1.55, 0.93, 1.50),
    "Foot":       (1.42, 1.35, 1.30),
}
# FEMININO: o MESMO esqueleto (as juntas são as do masculino: os clipes e o encaixe do jogo valem igual) e só a SEÇÃO das peças muda —
# tronco, pescoço, braços e pernas mais finos, sem o volume de músculo do mockup; a bacia e a coxa ficam mais largas que o resto
# (o quadril). A cabeça é maior (estilo desenho); o molde do rosto acompanha o osso Head.
PROPORTIONS_F = {
    # (estilizada: cabeça grande, pescoço fino, ombros e cintura estreitos, quadril marcado, braços, pernas e pés finos)
    "Hips":       (1.18, 1.00, 1.12),
    "Spine":      (0.92, 1.00, 0.96),
    "Chest":      (0.98, 1.00, 1.00),
    "Neck":       (0.84, 1.00, 0.86),
    "Head":       (1.52, 1.36, 1.44),
    "UpperArm":   (1.00, 0.95, 0.95),
    "LowerArm":   (1.00, 0.90, 0.90),
    "Hand":       (1.15, 1.15, 1.15),
    "UpperLeg":   (1.04, 0.93, 1.02),
    "LowerLeg":   (0.86, 0.93, 0.88),
    "Foot":       (0.95, 1.10, 0.95),
}


def _bone_scale(name):
    if not PROPORTIONS:
        return np.ones(3)
    return np.array(PROPORTIONS[name.split(".")[0]]) if name != "Root" else np.ones(3)


def _local_scale(name):
    """A escala da SEÇÃO das peças em volta da junta (a da ficha feminina, quando é ela; as juntas seguem _bone_scale)."""
    if _FEM[0] and PROPORTIONS and name != "Root":
        return np.array(PROPORTIONS_F[name.split(".")[0]])
    return _bone_scale(name)


def _bone_maps(offset_y):
    """newpos[osso] e a escala de cada osso: M_b(p) = newpos[b] + S_b * (p - oldpos[b])."""
    newpos = {}
    for name, parent, _ in BONES:
        if parent is None:
            newpos[name] = ORIG_BONE_WORLD[name].copy()
        else:
            old = ORIG_BONE_WORLD[name]
            newpos[name] = newpos[parent] + _bone_scale(parent) * (old - ORIG_BONE_WORLD[parent]) + (
                np.array([0.0, offset_y, 0.0]) if parent == "Root" else 0.0)
    return newpos


# ---------------------------------------------------------------- forma do tronco e dos braços (antes da escala por osso)
# Perfis em coordenadas ORIGINAIS do modelo. Tronco: multiplicador da largura (x) e da profundidade (z) por altura — cintura mais
# estreita, peito, dorsal e trapézio altos (corpo em V). Braços: multiplicador do raio por |x| ao longo do braço (T-pose, eixo y=1,40, z=0)
# — deltoide, bíceps, cotovelo fino, antebraço forte, pulso fino.
TORSO_SHAPE_Y = [0.94, 1.00, 1.10, 1.20, 1.30, 1.38, 1.44, 1.50]
TORSO_SHAPE_W = [0.92, 0.86, 0.88, 1.02, 1.16, 1.24, 1.30, 1.50]
TORSO_SHAPE_D = [0.95, 0.92, 0.95, 1.05, 1.16, 1.16, 1.06, 1.10]
ARM_SHAPE_X = [0.20, 0.26, 0.34, 0.42, 0.48, 0.56, 0.64, 0.70, 0.74]
ARM_SHAPE_R = [1.00, 1.22, 1.24, 1.08, 0.92, 1.16, 0.96, 0.86, 1.00]
TORSO_BONES = ("Hips", "Spine", "Chest", "Neck")


def shape_head(points, weights, kind=None):
    """O rosto do mockup (coordenadas originais): mandíbula e queixo quadrados e fortes, arcada da sobrancelha saliente (olhos
    fundos embaixo dela), maçã do rosto, nariz mais largo e sobrancelha franzida. Vale para o que é da cabeça (rosto, olhos, sobrancelhas,
    lábios, orelhas e o cabelo, que acompanha o crânio) — as peças mexem pela mesma função, então o que está encostado no rosto continua encostado."""
    out = points.copy()
    for i, (p, w) in enumerate(zip(points, weights)):
        x, y, z = p
        if y < 1.545 or abs(x) > 0.2 or w.get("Head", 0.0) + w.get("Neck", 0.0) < 0.5 or w.get("Chest", 0.0) > 0.5:
            continue
        cz = 0.012
        fem = _FEM[0]
        # seção levemente quadrada na mandíbula (cantos do maxilar); a largura e o queixo já vêm das seções
        jaw = smoothstep((y - 1.552) / 0.03) * (1.0 - smoothstep((y - 1.62) / 0.05))
        dx, dz = x, z - cz
        r = math.hypot(dx, dz)
        if r > 1e-6:
            k = 1.0 + ((0.01 + 0.0 * jaw) if fem else (0.03 + 0.06 * jaw)) * (2.0 * dx * dz / (r * r)) ** 2
            dx, dz = dx * k, dz * k
        z2, y2 = cz + dz, y
        # arcada da sobrancelha (leve): os olhos em 1,69 ficam um pouco fundos
        front = smoothstep(z2 / 0.08) if z2 > 0 else 0.0
        z2 += (0.003 if fem else 0.008) * math.exp(-((y - 1.715) / 0.014) ** 2) * front
        # nariz: uma crista TRIANGULAR no próprio rosto (sem peça separada, colada na malha): do osso entre os olhos (y 1,686) desce
        # crescendo até a ponta (1,638) e volta ao rosto sob o nariz (1,6155); a largura cresce da ponte para a base (triângulo visto de frente)
        if 1.6155 < y < 1.686 and z2 > 0.05:
            h = float(np.interp(y, [1.6155, 1.638, 1.686], [0.0, 0.020 if fem else 0.0255, 0.0]))      # (feminino: nariz menor e fino)
            wn = float(np.interp(y, [1.6155, 1.686], [0.036 if fem else 0.046, 0.005 if fem else 0.006]))
            z2 += h * max(0.0, 1.0 - abs(dx) / wn)
        out[i] = (dx, y2, z2)
        if kind == "m:brow":                 # sobrancelha grossa e franzida: a ponta de dentro desce, a de fora sobe
            out[i, 1] += 0.50 * (abs(x) - 0.040) - 0.003
            out[i, 2] -= 0.006
        elif kind in ("m:eyew", "m:eye"):    # (olho um pouco para dentro da arcada)
            out[i, 2] -= 0.002
    return out


def shape_points(points, weights, only=None, kind=None):
    out = shape_head(points, weights, kind)
    for i, (p, w) in enumerate(zip(points, weights)):
        x, y, z = p
        ax = abs(x)
        # tronco: só onde o vértice é do tronco (os ossos do tronco) e acima da bacia
        tw = sum(v for b, v in w.items() if b in TORSO_BONES) * smoothstep((y - 0.95) / 0.05)
        if kind == "neck":                   # (a peça cabeça + pescoço: a forma do tronco — o trapézio largo no alto — não vale nela)
            tw = 0.0
        if _FEM[0]:
            tw *= 0.25
        if tw > 1e-4 and ax < 0.30 and not (ax > 0.20 and 1.28 < y < 1.5 and sum(v for b, v in w.items() if b.startswith(("Upper", "Lower"))) > 0.5):
            fw = float(np.interp(y, TORSO_SHAPE_Y, TORSO_SHAPE_W))
            fd = float(np.interp(y, TORSO_SHAPE_Y, TORSO_SHAPE_D))
            out[i, 0] = x * (1.0 + (fw - 1.0) * tw)
            out[i, 2] = z * (1.0 + (fd - 1.0) * tw)
            if not _FEM[0] and y > 1.36 and z < 0.06:    # TRAPÉZIO alto (herói): sobe do ombro até perto da orelha, o pescoço afunda nele
                out[i, 1] += 0.085 * tw * math.exp(-((ax - 0.095) / 0.06) ** 2) * smoothstep((y - 1.36) / 0.08) \
                    * (1.0 - smoothstep((z + 0.02) / 0.08) * 0.6)
        # braços: raio em torno do eixo do braço, a partir do ombro (entra suave entre |x| 0,20 e 0,26)
        if ax > 0.20 and ax < 0.75 and abs(y - 1.40) < 0.16 and abs(z) < 0.16:
            k = float(np.interp(ax, ARM_SHAPE_X, ARM_SHAPE_R))
            k = 1.0 + (k - 1.0) * smoothstep((ax - 0.20) / 0.06) * (0.2 if _FEM[0] else 1.0)
            if only == "S":                  # (a manga curta abraça o braço: no original a boca da manga era 30% mais larga que o braço)
                k *= 1.0 - 0.16 * smoothstep((ax - 0.20) / 0.14)
            out[i, 1] = 1.40 + (y - 1.40) * k
            out[i, 2] = z * k
    return out


def warp_points(points, weights, offset_y=0.0):
    """Aplica a escala por osso nos pontos (N,3) com os pesos de skin (lista de dict osso→peso)."""
    newpos = _bone_maps(offset_y)
    out = np.zeros_like(points)
    for i, (p, w) in enumerate(zip(points, weights)):
        q = np.zeros(3)
        for bone, wt in w.items():
            q += wt * (newpos[bone] + _local_scale(bone) * (p - ORIG_BONE_WORLD[bone]))
        out[i] = q
    return out


_FOOT_OFFSET = [None]


def foot_offset():
    """O quanto descer o corpo todo para a sola ficar em y = 0 depois das escalas (calculado uma vez, com o nível mais leve)."""
    if not PROPORTIONS:
        return 0.0
    if _FOOT_OFFSET[0] is None:
        raw = _build_parts_raw("tiny", "m")
        lowest = min(warp_points(p.vertices, p.weights)[:, 1].min() for p in raw)
        base = min(p.vertices[:, 1].min() for p in raw)
        _FOOT_OFFSET[0] = base - lowest
    return _FOOT_OFFSET[0]


BONE_INDEX = {name: i for i, (name, _, _) in enumerate(BONES)}
BONE_WORLD = {name: np.array(pos) for name, _, pos in BONES}


def local_translation(bone_name):
    parent = BONE_PARENT[bone_name]
    if parent is None:
        return BONE_WORLD[bone_name]
    return BONE_WORLD[bone_name] - BONE_WORLD[parent]


# ---------------------------------------------------------------- geometry

class Part:
    """Indexed mesh piece with per-vertex skin weights.
    (jogo: kind = (tipo da peça na ficha, tom), only = a marca da roupa que a peça exige ou None)"""

    def __init__(self, mesh, material, vertices, triangles, weights):
        self.mesh = mesh
        self.material = material
        self.vertices = np.array(vertices, dtype=float)
        self.triangles = np.array(triangles, dtype=np.int64)
        self.weights = weights
        self.kind = None
        self.only = None


def smoothstep(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3.0 - 2.0 * t)


def chain_weights(value, stops):
    """Blend bones along a scalar. stops: ordered list of (value, bone)."""
    if value <= stops[0][0]:
        return {stops[0][1]: 1.0}
    for (v0, b0), (v1, b1) in zip(stops, stops[1:]):
        if value <= v1:
            if b0 == b1:
                return {b0: 1.0}
            t = smoothstep((value - v0) / (v1 - v0))
            return {b0: 1.0 - t, b1: t}
    return {stops[-1][1]: 1.0}


def catmull_rom(keys, count):
    points = np.asarray(keys, dtype=float)
    if count == len(points):
        return points.copy()
    extended = np.vstack([2 * points[0] - points[1], points, 2 * points[-1] - points[-2]])
    segments = len(points) - 1
    samples = []
    for i in range(count):
        s = i / (count - 1) * segments
        index = min(int(s), segments - 1)
        t = s - index
        p0, p1, p2, p3 = extended[index:index + 4]
        samples.append(0.5 * (
            2 * p1
            + (-p0 + p2) * t
            + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
            + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3
        ))
    return np.array(samples)


def superellipse(value, exponent):
    return math.copysign(abs(value) ** (2.0 / exponent), value)


def loft(mesh, material, keys, rings, sides, weight_fn, exponent=2.0, ref=(0.0, 0.0, 1.0),
         cap_start=True, cap_end=True, arc=None, deform=None, poles=None, scale=1.0, angle_offset=0.0, level=False):
    """
    Sweep a (super)ellipse along a smooth path.
    keys: rows of [x, y, z, radius_u, radius_v]
    arc: (start_deg, end_deg) builds an open surface strip instead of a closed tube
    """
    samples = catmull_rom(keys, rings)
    centers = samples[:, :3]
    radii_u = samples[:, 3] * scale
    radii_v = samples[:, 4] * scale
    ref = np.array(ref, dtype=float)

    if arc is None:
        angles = [2.0 * math.pi * j / sides + math.radians(angle_offset) for j in range(sides)]
        columns = sides
    else:
        angles = list(np.radians(np.linspace(arc[0], arc[1], sides + 1)))
        columns = sides + 1
        cap_start = cap_end = False

    tangents = []
    for i in range(rings):
        if level:                            # (anéis horizontais: cada anel é o corte da peça naquela altura — cabeça e pescoço)
            tangents.append(np.array([0.0, 1.0, 0.0]))
            continue
        tangent = centers[min(i + 1, rings - 1)] - centers[max(i - 1, 0)]
        tangents.append(tangent / np.linalg.norm(tangent))

    vertices, weights, undeformed = [], [], []
    for i in range(rings):
        u = np.cross(tangents[i], ref)
        u /= np.linalg.norm(u)
        v = np.cross(u, tangents[i])
        ring_weights = weight_fn(centers[i])
        ring_t = i / (rings - 1)
        per_vertex = getattr(weight_fn, "per_vertex", False)          # (os pesos pelo ponto, não pelo centro do anel: o ombro do tronco)
        for angle in angles:
            point = (centers[i]
                     + radii_u[i] * superellipse(math.cos(angle), exponent) * u
                     + radii_v[i] * superellipse(math.sin(angle), exponent) * v)
            undeformed.append(point)
            if deform is not None:
                point = deform(point, ring_t, angle)
            vertices.append(point)
            weights.append(weight_fn(point) if per_vertex else ring_weights)

    triangles = []
    for i in range(rings - 1):
        for j in range(sides):
            j2 = (j + 1) % columns
            a, b = i * columns + j, i * columns + j2
            c, d = (i + 1) * columns + j2, (i + 1) * columns + j
            triangles += [(a, b, c), (a, c, d)]

    middle = rings // 2
    a, b, c = triangles[2 * (middle * sides + sides // 2) - 2 * sides]
    normal = np.cross(undeformed[b] - undeformed[a], undeformed[c] - undeformed[a])
    ring_index = a // columns
    if np.dot(normal, undeformed[a] - centers[ring_index]) < 0:
        triangles = [(a, c, b) for a, b, c in triangles]

    def add_cap(ring_index, pole_point, outward):
        pole = len(vertices)
        vertices.append(np.array(pole_point, dtype=float))
        weights.append(weight_fn(centers[ring_index]))
        base = ring_index * columns
        for j in range(sides):
            tri = (pole, base + j, base + (j + 1) % columns)
            n = np.cross(vertices[tri[1]] - vertices[tri[0]], vertices[tri[2]] - vertices[tri[0]])
            if np.dot(n, outward) < 0:
                tri = (tri[0], tri[2], tri[1])
            triangles.append(tri)

    if cap_start:
        add_cap(0, poles[0] if poles and poles[0] is not None else centers[0], -tangents[0])
    if cap_end:
        add_cap(rings - 1, poles[1] if poles and poles[1] is not None else centers[-1], tangents[-1])

    return Part(mesh, material, vertices, triangles, weights)


def ellipsoid(mesh, material, center, radii, weight_fn, sides=8, rings=5):
    cx, cy, cz = center
    rx, ry, rz = radii
    keys = []
    for i in range(1, rings + 1):
        theta = math.pi * i / (rings + 1)
        keys.append([cx, cy - ry * math.cos(theta), cz, rx * math.sin(theta), rz * math.sin(theta)])
    poles = ((cx, cy - ry, cz), (cx, cy + ry, cz))
    return loft(mesh, material, keys, rings, sides, weight_fn, poles=poles)


def torus(mesh, material, center, major_x, major_z, minor, weight_fn, major_sides=16, minor_sides=6):
    vertices, triangles, weights = [], [], []
    center = np.array(center, dtype=float)
    for i in range(major_sides):
        a = 2.0 * math.pi * i / major_sides
        ring_center = center + np.array([major_x * math.cos(a), 0.0, major_z * math.sin(a)])
        outward = np.array([math.cos(a), 0.0, math.sin(a)])
        for j in range(minor_sides):
            b = 2.0 * math.pi * j / minor_sides
            vertices.append(ring_center + minor * (math.cos(b) * outward + math.sin(b) * np.array([0.0, 1.0, 0.0])))
            weights.append(weight_fn(ring_center))
    for i in range(major_sides):
        for j in range(minor_sides):
            i2, j2 = (i + 1) % major_sides, (j + 1) % minor_sides
            a, b = i * minor_sides + j, i2 * minor_sides + j
            c, d = i2 * minor_sides + j2, i * minor_sides + j2
            triangles += [(a, c, b), (a, d, c)]
    part = Part(mesh, material, vertices, triangles, weights)
    a, b, c = part.triangles[0]
    normal = np.cross(part.vertices[b] - part.vertices[a], part.vertices[c] - part.vertices[a])
    ring_center = center + np.array([major_x, 0.0, 0.0])
    if np.dot(normal, part.vertices[a] - ring_center) < 0:
        part.triangles = part.triangles[:, [0, 2, 1]]
    return part


def cone(mesh, material, base, tip, radius, weight_fn, sides=5):
    """Faceted spike (duplicated vertices give flat normals)."""
    base = np.array(base, dtype=float)
    tip = np.array(tip, dtype=float)
    u, v = ring_basis(tip - base)
    ring = [base + radius * (math.cos(2 * math.pi * i / sides) * u + math.sin(2 * math.pi * i / sides) * v)
            for i in range(sides)]
    vertices, triangles = [], []
    for i in range(sides):
        a, b = ring[i], ring[(i + 1) % sides]
        normal = np.cross(b - a, tip - a)
        if np.dot(normal, (a + b) / 2 - base) < 0:
            a, b = b, a
        index = len(vertices)
        vertices += [a, b, tip]
        triangles.append((index, index + 1, index + 2))
    return Part(mesh, material, vertices, triangles, [weight_fn(base)] * len(vertices))


def ring_basis(axis):
    axis = axis / np.linalg.norm(axis)
    reference = np.array([0.0, 0.0, 1.0])
    if abs(np.dot(axis, reference)) > 0.9:
        reference = np.array([1.0, 0.0, 0.0])
    u = np.cross(axis, reference)
    u /= np.linalg.norm(u)
    return u, np.cross(u, axis)


# ---------------------------------------------------------------- parts

# (a barra em 0,985 fica por dentro do cinto, ~1 cm: rente a ele, nos níveis de poucos anéis a camisa furava a borda de cima do cinto)
TORSO_KEYS = [
    [0, 0.965, 0, 0.170, 0.105],
    [0, 0.985, 0, 0.180, 0.111],
    [0, 1.060, 0, 0.185, 0.114],
    [0, 1.160, 0, 0.192, 0.118],
    [0, 1.260, 0, 0.203, 0.124],
    [0, 1.340, 0, 0.210, 0.120],
    [0, 1.400, 0, 0.205, 0.108],
    [0, 1.445, 0, 0.170, 0.090],
    [0, 1.475, 0, 0.100, 0.070],
    [0, 1.490, 0, 0.060, 0.055],
]
# (a feminina: cintura e ombros mais estreitos, o quadril da barra mais largo — o busto é à parte)
TORSO_KEYS_F = [
    [0, 0.965, 0, 0.180, 0.110],
    [0, 0.985, 0, 0.186, 0.113],
    [0, 1.060, 0, 0.168, 0.106],
    [0, 1.160, 0, 0.158, 0.102],
    [0, 1.260, 0, 0.170, 0.110],
    [0, 1.340, 0, 0.180, 0.110],
    [0, 1.400, 0, 0.176, 0.100],
    [0, 1.445, 0, 0.148, 0.084],
    [0, 1.475, 0, 0.090, 0.064],
    [0, 1.490, 0, 0.055, 0.050],
]
TORSO_EXPONENT = 2.8

# A cabeça pelas proporções antropométricas do homem adulto (altura queixo→topo H = 0,27; o resto em fração de H):
#   largura do crânio ≈ 0,67 H (no alto, na altura das têmporas), das maçãs ≈ 0,61 H, do ângulo da mandíbula ≈ 0,46–0,52 H, do queixo ≈ 0,2 H;
#   profundidade (testa → nuca) ≈ 0,85 H; olhos na METADE da altura da cabeça; terços do rosto: linha do cabelo → sobrancelha → base do nariz
#   → queixo; boca a 1/3 da base do nariz ao queixo; orelha da sobrancelha à base do nariz. De perfil, o queixo fica logo atrás da testa e a
#   mandíbula sobe para trás até o lóbulo da orelha (é o "V" do rosto). O crânio (da base do nariz para cima), em
#   [x, y, z do centro, meia-largura, meia-profundidade] por altura (t = (y − 1,548) / H):
_SKULL_M = [
    [0, 1.643, 0.030, 0.084, 0.094],   # t 0,35
    [0, 1.670, 0.020, 0.088, 0.105],   # t 0,45  maçãs do rosto
    [0, 1.688, 0.012, 0.089, 0.112],   # t 0,52  olhos / sobrancelha (testa em z 0,124)
    [0, 1.715, 0.005, 0.091, 0.110],   # t 0,62  têmporas: o ponto mais largo do crânio
    [0, 1.750, -0.006, 0.089, 0.102],  # t 0,75
    [0, 1.786, -0.019, 0.076, 0.080],  # t 0,88
    [0, 1.807, -0.025, 0.046, 0.046],  # t 0,96
    [0, 1.818, -0.030, 0.016, 0.020],  # t 1,00  topo
]
# CABEÇA E PESCOÇO SÃO UMA PEÇA SÓ (como o nariz e a orelha, que nascem do rosto): do pescoço (dentro da gola) sobe a garganta, a parte
# de baixo da mandíbula vira para a frente quase na horizontal até a base do queixo, o QUEIXO se projeta (mento) com o sulco acima dele,
# o lábio de baixo e a base do nariz — e daí o crânio. Atrás, a nuca sobe do pescoço até o osso da base do crânio. Por altura:
# (y, frente z, nuca z, meia-largura) → seção elíptica [x, y, centro z, meia-largura, meia-profundidade], anéis horizontais.
_JAW_M = [
    (1.420, 0.050, -0.048, 0.058),     # base do pescoço (dentro da gola: abre para o trapézio)
    (1.460, 0.051, -0.046, 0.054),
    (1.500, 0.053, -0.043, 0.053),
    (1.525, 0.058, -0.041, 0.054),     # garganta
    (1.538, 0.071, -0.040, 0.058),     # a parte de baixo da mandíbula sobe para a frente
    (1.548, 0.099, -0.040, 0.064),
    (1.556, 0.117, -0.041, 0.070),     # base do queixo
    (1.566, 0.127, -0.043, 0.075),
    (1.578, 0.127, -0.045, 0.078),     # queixo (o ponto mais à frente)
    (1.590, 0.120, -0.048, 0.079),     # sulco entre o queixo e o lábio
    (1.602, 0.125, -0.052, 0.080),     # lábio de baixo
    (1.616, 0.123, -0.058, 0.080),     # base do nariz
]
# Cabeça FEMININA: a mesma altura de olhos, boca e topo (as texturas de rosto usam o mesmo molde), crânio ~4% menor, pescoço mais fino,
# mandíbula e queixo bem mais estreitos e menos fundos (o "V" suave do rosto), queixo menor e arredondado.
_SKULL_F = [
    [0, 1.643, 0.029, 0.085, 0.090],
    [0, 1.670, 0.019, 0.092, 0.101],   # maçãs do rosto
    [0, 1.688, 0.011, 0.088, 0.107],   # olhos
    [0, 1.715, 0.004, 0.089, 0.106],   # têmporas
    [0, 1.750, -0.007, 0.086, 0.099],
    [0, 1.786, -0.019, 0.073, 0.078],
    [0, 1.807, -0.025, 0.044, 0.045],
    [0, 1.818, -0.030, 0.016, 0.020],
]
_JAW_F = [
    (1.420, 0.046, -0.044, 0.052),
    (1.460, 0.046, -0.042, 0.048),
    (1.500, 0.048, -0.040, 0.045),
    (1.525, 0.052, -0.038, 0.044),
    (1.540, 0.064, -0.037, 0.045),
    (1.550, 0.090, -0.037, 0.047),
    (1.558, 0.107, -0.038, 0.050),
    (1.568, 0.116, -0.040, 0.053),
    (1.580, 0.116, -0.042, 0.057),     # queixo
    (1.591, 0.111, -0.045, 0.061),
    (1.603, 0.116, -0.049, 0.066),     # lábio de baixo
    (1.616, 0.115, -0.054, 0.073),     # base do nariz
]


def _head_keys(jaw, skull):
    return [[0, y, (f + b) / 2, hw, (f - b) / 2] for y, f, b, hw in jaw] + skull


HEAD_KEYS_M = _head_keys(_JAW_M, _SKULL_M)
HEAD_KEYS_F = _head_keys(_JAW_F, _SKULL_F)
HEAD_KEYS = HEAD_KEYS_M
_FEM = [False]


def use_head(fem):
    """Escolhe a silhueta da cabeça (masculina ou feminina) para as funções que leem HEAD_KEYS (rosto, orelha, cabelo, shape_head)."""
    global HEAD_KEYS
    HEAD_KEYS = HEAD_KEYS_F if fem else HEAD_KEYS_M
    _FEM[0] = bool(fem)




def torso_section(y_values, keys=TORSO_KEYS):
    keys = np.array(keys)
    return [[0, y, 0, float(np.interp(y, keys[:, 1], keys[:, 3])), float(np.interp(y, keys[:, 1], keys[:, 4]))]
            for y in y_values]


def head_front(x, y):
    """A frente do rosto (z) na altura y e no lado x (a cabeça é uma elipse em cada altura): onde as peças do rosto encostam."""
    k = np.array(HEAD_KEYS)
    cz, ru, rv = (float(np.interp(y, k[:, 1], k[:, c])) for c in (2, 3, 4))
    return cz + rv * math.sqrt(max(0.0, 1.0 - (x / ru) ** 2))


def head_side(y, z):
    """O lado do crânio (x) na altura y e na profundidade z: a elipse da seção da cabeça. Onde a orelha nasce."""
    k = np.array(HEAD_KEYS)
    cz, ru, rv = (float(np.interp(y, k[:, 1], k[:, c])) for c in (2, 3, 4))
    return ru * math.sqrt(max(0.0, 1.0 - ((z - cz) / rv) ** 2))


# Linha de implantação do cabelo (altura y do limite do cabelo por ângulo em volta da cabeça; a = 90° é a testa, 0° a orelha, −90° a nuca;
# o outro lado é o espelho). "M" nos cantos da testa (entradas), costeleta na frente da orelha, a linha passa por cima da orelha e desce
# até a nuca. Cada estilo tem a sua; a tabela é suavizada (desfoque circular), sem degraus.
HAIRLINES = {
    "normal": [(-90, 1.598), (-70, 1.610), (-50, 1.640), (-30, 1.690), (-10, 1.716), (5, 1.712), (14, 1.690), (22, 1.656),
               (30, 1.664), (40, 1.728), (55, 1.762), (68, 1.768), (80, 1.758), (90, 1.753)],
    "baixo": [(-90, 1.596), (-70, 1.606), (-50, 1.630), (-30, 1.680), (-10, 1.706), (5, 1.702), (14, 1.676), (22, 1.636),
              (30, 1.650), (40, 1.710), (55, 1.742), (68, 1.750), (80, 1.744), (90, 1.741)],
    # (feminina: testa arredondada, sem as entradas do "M")
    "fem": [(-90, 1.600), (-70, 1.612), (-50, 1.640), (-30, 1.688), (-10, 1.712), (5, 1.706), (14, 1.684), (22, 1.664),
            (30, 1.676), (40, 1.704), (55, 1.732), (68, 1.750), (80, 1.758), (90, 1.761)],
    "longo2": [(-90, 1.300), (-70, 1.305), (-50, 1.330), (-30, 1.385), (-10, 1.480), (5, 1.555), (14, 1.585), (22, 1.625),
               (30, 1.668), (40, 1.704), (55, 1.732), (68, 1.750), (80, 1.758), (90, 1.761)],
    "longo": [(-90, 1.440), (-70, 1.455), (-50, 1.480), (-30, 1.510), (-10, 1.530), (5, 1.550), (14, 1.570), (22, 1.600),
              (32, 1.660), (42, 1.725), (55, 1.760), (68, 1.768), (80, 1.758), (90, 1.753)],
    # CHANEL (o da referência): a franja abre do meio para os lados (a testa aparece no meio, em "V"), desce emoldurando o rosto
    # e cai reta dos lados e atrás até a altura do queixo (a orelha fica coberta)
    "chanel": [(-90, 1.548), (0, 1.548), (30, 1.548), (35, 1.556), (41, 1.650), (50, 1.702), (60, 1.722), (72, 1.740), (82, 1.752),
               (90, 1.756)],
    # (com franja reta até a sobrancelha)
    "chanel_franja": [(-90, 1.548), (0, 1.548), (30, 1.548), (35, 1.556), (41, 1.670), (50, 1.716), (60, 1.722), (75, 1.724),
                      (90, 1.724)],
    # (o chanel longo: até o ombro)
    "chanel_longo": [(-90, 1.470), (-20, 1.472), (10, 1.478), (28, 1.490), (35, 1.520), (41, 1.640), (50, 1.702), (60, 1.722),
                     (72, 1.740), (82, 1.752), (90, 1.756)],
    # (o curto: na altura da orelha, a nuca mais alta)
    "chanel_curto": [(-90, 1.592), (-30, 1.596), (0, 1.604), (28, 1.610), (35, 1.625), (42, 1.680), (55, 1.722), (70, 1.736),
                     (90, 1.742)],
}
_HAIRLINE_TABLES = {}


def hairline_y(style, a):
    """Altura da linha de implantação no ângulo a (rad; 0 = lado direito, 90° = testa), com o lado de trás espelhado."""
    if style not in _HAIRLINE_TABLES:
        pts = HAIRLINES[style]
        deg = np.arange(0, 360)
        f = np.where(np.cos(np.radians(deg)) < 0, 180 - deg, deg)          # (espelha o lado de trás: o ângulo vira o do lado da frente)
        f = (f + 180) % 360 - 180                                           # em [-180, 180)
        f = np.clip(f, -90, 90)
        xs, ys = zip(*pts)
        table = np.interp(f, xs, ys)
        k = np.exp(-0.5 * (np.arange(-12, 13) / (2.0 if style.startswith("chanel") else 5.0)) ** 2)   # (chanel: o corte é reto)
        k /= k.sum()
        pad = np.concatenate([table[-12:], table, table[:12]])
        _HAIRLINE_TABLES[style] = np.convolve(pad, k, mode="valid")
    d = (math.degrees(a) % 360.0)
    t = _HAIRLINE_TABLES[style]
    i = int(d) % 360
    return float(t[i] + (t[(i + 1) % 360] - t[i]) * (d - int(d)))


def hair_cap(style, keys, rings, sides, thick, weight_fn, crown=0.6, bump=0.0, bump_freq=(5.0, 5.0), tufts=(), top=1.832, part=0.0,
             root=0.10):
    """O cabelo como VOLUME que cresce da própria cabeça: cada coluna nasce na linha de implantação, em cima da pele (espessura ~0 na
    raiz, como um chanfro), e engrossa até `thick` (+ `crown` no alto) ao longo da normal do crânio. Sem borda solta nem peça separada.
    bump: relevo em gomos (crespo, ondas); tufts: (anel, coluna, comprimento) — vértices puxados para fora e para cima, formando os
    espetos DA PRÓPRIA malha (a pirâmide de triângulos em volta do vértice), em vez de cones soltos.
    A superfície do crânio é a do loft da cabeça (amostrada densa, com os mesmos anéis horizontais dela): se as duas superfícies não
    forem feitas do mesmo jeito, o crânio fura o cabelo."""
    keys = sorted(keys, key=lambda r: r[1])
    NR, NS = 90, 72
    ref = loft("R", "R", keys, NR, NS, lambda _p: {"Head": 1.0}, level=True)
    grid = np.array(ref.vertices[:NR * NS]).reshape(NR, NS, 3)
    ys_col = [np.maximum.accumulate(grid[:, j, 1]) for j in range(NS)]
    path = catmull_rom(keys, 240)
    ytop = 1.820

    def surface(a, y):
        jf = a / (2.0 * math.pi) * NS
        j0 = int(jf) % NS
        j1 = (j0 + 1) % NS
        fj = jf - int(jf)
        pts = []
        for j in (j0, j1):
            idx = float(np.interp(y, ys_col[j], np.arange(NR)))
            i0 = min(int(idx), NR - 2)
            fi = idx - i0
            pts.append(grid[i0, j] * (1.0 - fi) + grid[i0 + 1, j] * fi)
        return pts[0] * (1.0 - fj) + pts[1] * fj

    vertices, weights, normals = [], [], []
    for i in range(rings):
        t = i / (rings - 1)
        for j in range(sides):
            a = 2.0 * math.pi * j / sides
            yb = hairline_y(style, a)
            pt = surface(a, yb + (ytop - yb) * t)
            cz = float(np.interp(pt[1], path[:, 1], path[:, 2]))
            n = pt - np.array([0.0, 1.69, cz])
            n /= np.linalg.norm(n)
            th = thick * (root + (1.0 - root) * smoothstep(t / 0.45)) * (1.0 + crown * t ** 2)
            if part:                                  # risca: um sulco do meio da testa para o alto (o cabelo abre para os dois lados)
                da = (math.degrees(a) - 90.0 + 180.0) % 360.0 - 180.0
                th *= 1.0 - part * math.exp(-(da / 9.0) ** 2) * smoothstep((t - 0.05) / 0.25) * (1.0 - smoothstep((t - 0.85) / 0.15))
            if bump:                                  # gomos: células de relevo em volta e ao longo (crespo, ondas)
                cell = abs(math.sin(bump_freq[0] * a * 0.5)) * abs(math.sin(bump_freq[1] * math.pi * t))
                th *= 1.0 + bump * (2.0 * cell - 1.0) * smoothstep(t / 0.3)
            vertices.append(pt + n * th)
            normals.append(n)
            weights.append(weight_fn(vertices[-1]))
    for ring, col, length in tufts:                  # espetos: o vértice sai da malha para fora e para cima
        k = ring * sides + col % sides
        up = np.array([0.0, 1.0, 0.0])
        d = normals[k] * 0.55 + up * 0.85
        vertices[k] = vertices[k] + d / np.linalg.norm(d) * length
        weights[k] = weight_fn(vertices[k])
    pole = np.array([0.0, top, -0.030])
    pole_index = len(vertices)
    vertices.append(pole)
    weights.append(weight_fn(pole))
    triangles = []
    for i in range(rings - 1):
        for j in range(sides):
            j2 = (j + 1) % sides
            triangles += [(i * sides + j, i * sides + j2, (i + 1) * sides + j2), (i * sides + j, (i + 1) * sides + j2, (i + 1) * sides + j)]
    for j in range(sides):
        triangles.append(((rings - 1) * sides + j, (rings - 1) * sides + (j + 1) % sides, pole_index))
    centre = np.array([0.0, 1.70, 0.0])
    fixed = []
    for tri in triangles:               # (todas para fora: o cabelo é uma casca convexa em volta da cabeça)
        a_, b_, c_ = (vertices[n] for n in tri)
        if np.dot(np.cross(b_ - a_, c_ - a_), (a_ + b_ + c_) / 3.0 - centre) < 0:
            tri = (tri[0], tri[2], tri[1])
        fixed.append(tri)
    return Part("Hair", "Hair", vertices, fixed, weights)


def torso_weights(p):
    """O tronco pela altura; no alto do ombro, a borda de fora segue o braço como a manga (do peito em |x| 0,15 ao braço em 0,24),
    sumindo abaixo da axila. Só no peito, o canto do ombro ficava parado quando o braço desce e aparecia como um degrau em cima da manga
    (que já cai junto com ele). Avaliado em cada ponto da peça (per_vertex), não no centro do anel."""
    ax = abs(p[0])
    t = smoothstep((ax - 0.15) / 0.09) * smoothstep((p[1] - 1.30) / 0.08) if p[1] > 1.30 and ax > 0.15 else 0.0
    if t > 1e-3:
        return {"Chest": 1.0 - t, f"UpperArm.{'L' if p[0] > 0 else 'R'}": t}
    return chain_weights(p[1], [(1.00, "Hips"), (1.12, "Spine"), (1.20, "Spine"), (1.30, "Chest")])


torso_weights.per_vertex = True


def head_neck_weights(p):
    """A peça única cabeça + pescoço: pela altura (peito → pescoço → cabeça) e, à frente do pescoço, tudo o que é mandíbula e queixo
    vai com a cabeça (a parte de baixo da mandíbula não estica quando a cabeça vira). Pelo ponto (per_vertex)."""
    x, y, z = p
    w = chain_weights(y, [(1.44, "Chest"), (1.50, "Neck"), (1.535, "Neck"), (1.585, "Head")])
    j = smoothstep((z - 0.062) / 0.030) * smoothstep((y - 1.515) / 0.020)
    if j > 1e-4:
        w = {k: v * (1.0 - j) for k, v in w.items()}
        w["Head"] = w.get("Head", 0.0) + j
    return w


head_neck_weights.per_vertex = True


def jaw_taper(point, _ring_t, _angle):
    """O corte de cada altura é uma elipse; na mandíbula, a frente dela afina para o queixo (o "U" da mandíbula visto de baixo:
    largo no ângulo, perto da orelha, e estreito no queixo)."""
    x, y, z = point
    band = smoothstep((y - 1.528) / 0.020) * (1.0 - smoothstep((y - 1.600) / 0.022))
    if band <= 0.0 or z <= 0.0:
        return point
    k = 0.32 if _FEM[0] else 0.16
    f = min(1.0, z / 0.12) ** 1.5
    return np.array([x * (1.0 - k * band * f), y, z])


def head_weights(p):
    return chain_weights(p[1], [(1.55, "Neck"), (1.58, "Head")])


def chest_weights(_p):
    return {"Chest": 1.0}


def hips_weights(_p):
    return {"Hips": 1.0}


def leg_weights(side):
    stops = [(0.10, f"Foot.{side}"), (0.16, f"LowerLeg.{side}"), (0.44, f"LowerLeg.{side}"),
             (0.56, f"UpperLeg.{side}"), (0.82, f"UpperLeg.{side}"), (0.96, "Hips")]
    return lambda p: chain_weights(p[1], stops)


def arm_weights(side):
    stops = [(0.15, "Chest"), (0.24, f"UpperArm.{side}"), (0.43, f"UpperArm.{side}"),
             (0.51, f"LowerArm.{side}"), (0.69, f"LowerArm.{side}"), (0.73, f"Hand.{side}")]
    return lambda p: chain_weights(abs(p[0]), stops)


def sleeve_weights(side):
    """A manga comprida: como o braço, mas sem a mão — o punho de pano segue o antebraço (com o peso da mão, a dobra do pulso puxava
    a borda da manga numa ponta sobre a mão)."""
    stops = [(0.15, "Chest"), (0.24, f"UpperArm.{side}"), (0.43, f"UpperArm.{side}"), (0.51, f"LowerArm.{side}")]
    return lambda p: chain_weights(abs(p[0]), stops)


def mirror_keys(keys, sign):
    return [[k[0] * sign, *k[1:]] for k in keys]


def scaled_keys(keys, k):
    return [[*row[:3], row[3] * k, row[4] * k] for row in keys]


def cover(part, under, margin, axis=(0.0, 0.0), uniform=False):
    """Encosta por fora uma peça que veste outra (o colete e as lapelas sobre o tronco): cada vértice que ficaria dentro da malha de
    baixo (ou a menos de margin dela), num raio horizontal do eixo do corpo, vai para fora até a margem. Com resoluções diferentes,
    as faces retas de cada uma cortam a curva em lugares diferentes — sem isso o tronco fura o colete."""
    v = part.vertices
    t = under.triangles
    A = under.vertices[t[:, 0]]
    E1, E2 = under.vertices[t[:, 1]] - A, under.vertices[t[:, 2]] - A
    orig = np.stack([np.full(len(v), axis[0]), v[:, 1], np.full(len(v), axis[1])], 1)      # (axis: o x, z do eixo — a perna)
    d = v - orig
    d[:, 1] = 0.0
    dist = np.linalg.norm(d, axis=1)
    dirs = d / np.maximum(dist, 1e-9)[:, None]
    P = np.cross(dirs[:, None, :], E2[None])
    det = np.einsum("rtk,tk->rt", P, E1)
    ok = np.abs(det) > 1e-12
    inv = np.where(ok, 1.0 / np.where(ok, det, 1.0), 0.0)
    T = orig[:, None, :] - A[None]
    u = np.einsum("rtk,rtk->rt", T, P) * inv
    Q = np.cross(T, E1[None])
    w = np.einsum("rtk,rk->rt", Q, dirs) * inv
    s = np.einsum("rtk,tk->rt", Q, E2) * inv
    hit = ok & (u >= -1e-6) & (w >= -1e-6) & (u + w <= 1 + 1e-6) & (s > 0)
    far = np.where(hit, s, -np.inf).max(axis=1)          # (o tronco é fechado: a saída mais longe é a superfície)
    need = np.isfinite(far) & (far + margin > dist)
    if uniform:          # (a peça inteira na escala que o pior vértice pede, em volta do eixo: o cano da bota cobre a barra da calça até embaixo)
        k = float(np.max(np.where(need, (far + margin) / np.maximum(dist, 1e-9), 1.0)))
        part.vertices = orig + d * k
        return part
    part.vertices = np.where(need[:, None], orig + dirs * (far + margin)[:, None], v)
    return part


SOCK_TOP = 0.17      # a altura da borda da meia (m): acima da gola do calçado baixo (0,112)
BARE_CUT = 0.30      # o corte do braço de pele (m): por baixo da manga curta, que vai até 0,35


def keys_between(keys, y0, y1, axis=1):
    """As chaves de um tubo (x, y, z, ru, rv por linha) entre y0 e y1 no eixo dele (1: vertical, a perna; 0: o braço em T), com as
    pontas interpoladas: dois tubos cortados no mesmo ponto se encontram no mesmo anel."""
    k = np.array(keys, dtype=float)
    row = lambda y: [float(np.interp(y, k[:, axis], k[:, c])) if c != axis else y for c in range(5)]
    mid = [list(r) for r in k if y0 < r[axis] < y1]
    return [row(y0)] + mid + [row(y1)]


def sole_offset(sides, want=-0.35):
    """O giro das colunas de um tubo (graus) e o corte (seno) para que a borda de baixo fique simétrica e perto de sen = want (com o
    expoente 3 do pé, ~1/4 da altura da lateral)."""
    step = 360.0 / sides
    best = None
    for off in (90.0 % step, (90.0 + step / 2) % step):
        sins = [math.sin(math.radians(off + step * j)) for j in range(sides)]
        low = [v for v in sins if v < -0.2]
        if not low:
            continue
        cut = max(low)
        if best is None or abs(cut - want) < abs(best[1] - want):
            best = (off, cut + 1e-9)
    return best


def split_columns(part, sides, pick_angle, offset_deg=0.0):
    """Separa de um tubo fechado (loft sem arco) as faces cujas colunas têm o ângulo escolhido (pick_angle(rad)): duas peças, com
    a borda ao longo das colunas. As tampas (os polos) ficam na primeira peça."""
    angles = [2.0 * math.pi * j / sides + math.radians(offset_deg) for j in range(sides)]
    rings = len(part.vertices) // sides                     # (os polos das tampas, 0 a 2, vêm depois da grade)
    poles = len(part.vertices) - rings * sides
    grid = rings * sides
    chosen = [pick_angle(a) for a in angles]
    a_tris, b_tris = [], []
    for t in part.triangles:
        cols = [int(v) % sides for v in t if v < grid]
        (b_tris if len(cols) == 3 and all(chosen[c] for c in cols) else a_tris).append(t)

    def sub(tris):
        used = sorted({int(v) for t in tris for v in t})
        remap = {v: i for i, v in enumerate(used)}
        return Part(part.mesh, part.material, part.vertices[used], [[remap[int(v)] for v in t] for t in tris],
                    [part.weights[v] for v in used])
    assert poles in (0, 1, 2)
    return sub(a_tris), sub(b_tris)


DETAILS = ("hero", "npc", "mid", "far", "tiny")
LOD_OF = {"hero": 0, "npc": 1, "mid": 2, "far": 3, "tiny": 4}
# a roupa do modelo original (o GLB) e a do teste de triângulos (camiseta, calça, tênis: a mais comum no jogo)
OUTFIT_ORIGINAL = {"j", "s", "b", "L"}
OUTFIT_DEFAULT = {"t", "p", "n", "S", "a"}
# os grupos de marcas (uma de cada vale por personagem; 'a' = o braço de pele, junto com a manga curta ('S', 'a') ou com o ombro na
# regata ('a', 'r'))
GROUPS = ({"s", "p"}, {"b", "n"}, {"j", "t"}, {"L", "S", "a", "r"})


def build_parts(detail="hero", body="m", outfit=None):
    """As peças do modelo já com as proporções do mockup (_build_parts_raw + escala por osso)."""
    use_head(body == "f")
    parts = _build_parts_raw(detail, body, outfit)
    if PROPORTIONS:
        off = foot_offset()
        for p in parts:
            if p.mesh == "Backpack":
                p.vertices = warp_points(p.vertices, p.weights, off)
            else:
                raw = np.array(p.vertices, dtype=float)
                p.vertices = warp_points(shape_points(p.vertices, p.weights, p.only,
                                                      getattr(p, "shape_kind", None) or (p.kind[0] if p.kind else None)), p.weights, off)
                weld = getattr(p, "weld", None)
                if weld is not None:
                    p.vertices, p.weld_b = apply_weld(raw, p.vertices, weld, p.only, off)
    return parts


def apply_weld(raw, warped, weld, only, off):
    """A RAIZ de um membro vira a superfície da peça onde ele nasce (malha única, sem encaixe): weld(p) dá, para o ponto original p,
    o ponto alvo na superfície da peça-mãe (coordenadas originais), o quanto puxar (0..1) e os pesos da peça-mãe. O alvo passa pela
    mesma forma e escala por osso da peça-mãe — as duas superfícies coincidem depois das proporções, não só antes."""
    out = np.array(warped, dtype=float)
    bs = np.zeros(len(raw))
    for i, p in enumerate(raw):
        target, b, wd = weld(p)
        if b <= 1e-4:
            continue
        q = warp_points(shape_points(np.array([target]), [wd]), [wd], off)[0]
        out[i] = out[i] * (1.0 - b) + q * b
        bs[i] = b
    return out, bs


def _build_parts_raw(detail="hero", body="m", outfit=None):
    """Lista de Part. outfit = conjunto de marcas (só as peças sem marca e as dessas marcas) ou None (todas: o jogo escolhe)."""
    lod = LOD_OF[detail]
    hero = detail == "hero"
    fem = body == "f"
    arm_k = 0.88 if fem else 1.0
    leg_k = 0.96 if fem else 1.0

    def pick(*values):                       # (valor por nível: hero, npc, mid, far, tiny)
        return values[lod]

    parts = []

    def add(part, kind, tone=0, only=None):
        if outfit is not None and only is not None and only not in outfit:
            return
        part.kind = (kind, tone)
        part.only = only
        parts.append(part)

    # ---- Head
    # cabeça e pescoço numa malha só (sem costura no queixo nem na nuca); embaixo ela entra na gola
    # (nos níveis baixos, só algumas das seções — escolhidas para não perder a garganta, a base do queixo e o queixo)
    keep = {2: (0, 2, 3, 5, 7, 9, 11, 12, 14, 15, 16, 17, 18, 19), 3: (0, 3, 5, 7, 9, 11, 13, 15, 17, 19), 4: (0, 4, 6, 8, 11, 14, 17, 19)}
    hk = HEAD_KEYS if lod <= 1 else [HEAD_KEYS[i] for i in keep[lod]]
    parts_head = loft("Body", "Skin", hk, pick(27, 22, len(hk), len(hk), len(hk)), pick(16, 14, 10, 8, 6), head_neck_weights,
                      cap_start=False, poles=(None, (0, 1.821, -0.030)), deform=jaw_taper, level=True)
    add(parts_head, "skin")
    parts_head.shape_kind = "neck"
    for s in (1.0, -1.0):
        ex, ey = 0.038 * s, 1.690
        if hero:                             # olho modelado: o branco e a íris (o rosto do jogador não é pintado pelo shader)
            ez = head_front(ex, ey)
            add(ellipsoid("Body", "EyeWhite", (ex, ey, ez - 0.0045), (0.0165, 0.0085, 0.006), head_weights, 8, 3), "m:eyew")
            add(ellipsoid("Body", "Iris", (ex - 0.001 * s, ey, ez + 0.0005), (0.0075, 0.0075, 0.0035), head_weights, 8, 3), "m:eye")
            add(ellipsoid("Body", "Hair", (0.040 * s, 1.712, head_front(0.040 * s, 1.712) - 0.003), (0.029, 0.0105, 0.011),
                          head_weights, 6, 3), "m:brow")
        elif lod <= 2:                       # (NPC: o globo do olho, pintado pelo shader com o olho e a expressão do clipe)
            add(ellipsoid("Body", "Eyes", (ex, ey, 0.109), (0.014, 0.008, 0.008), head_weights, pick(0, 6, 5), pick(0, 3, 2)), "eye")
        if lod <= 2:
            ear = ellipsoid("Body", "Skin", (0.087 * s, 1.656, -0.014), (0.012, 0.038, 0.020), head_weights,
                            pick(8, 6, 4), pick(4, 3, 2))
            # a orelha nasce da cabeça: cada vértice é medido a partir do lado do crânio naquela altura/profundidade (6 mm para dentro
            # dele na raiz, 18 mm para fora na borda) — a borda da orelha é a intersecção com a cabeça, sem fresta
            for v in ear.vertices:
                v[0] = s * (head_side(v[1], v[2]) + (abs(v[0]) - 0.087) + 0.006)
            ear.is_ear = True                # (o jogo/pré-visualização acham a orelha por aqui: é onde vai a textura dela)
            add(ear, "skin")
    if hero:                                 # lábios (de cima e de baixo)
        add(ellipsoid("Body", "Lips", (0, 1.6105, head_front(0, 1.6105) - 0.004), (0.020, 0.0045, 0.0065), head_weights, 8, 3), "m:mouth")
        add(ellipsoid("Body", "Lips", (0, 1.6015, head_front(0, 1.6015) - 0.005), (0.0165, 0.0055, 0.0065), head_weights, 8, 3), "m:mouth")

    # ---- Neck and collar
    nk = 0.9 if fem else 1.0
    if lod <= 3:
        add(torus("Body", "Jacket", (0, 1.455, -0.005), 0.085 * nk, 0.080 * nk, 0.022, chest_weights,
                  pick(14, 12, 10, 8), pick(5, 4, 4, 3)), "shirt")

    # ---- Torso (camiseta lisa ou paletó aberto: camisa por dentro e lapelas)
    tk = TORSO_KEYS_F if fem else TORSO_KEYS

    def bust(point, _ring_t, _angle, amp=1.0):
        # (a feminina: o busto é o próprio tronco empurrado para a frente — sem costura entre peças)
        x, y, z = point
        if z <= 0:
            return point
        ax = abs(x)       # (um patamar entre os dois lados, sem o vão do meio: com poucas colunas o vão aparece num nível e não no outro)
        g = math.exp(-((y - 1.300) / 0.048) ** 2) * (1.0 if ax < 0.064 else math.exp(-((ax - 0.064) / 0.048) ** 2))
        return point + np.array([0.0, -0.014 * g, 0.052 * amp * g * min(1.0, z / 0.06)])

    def bust_layer(point, ring_t, angle):    # (o que vai por cima do tronco — camisa e lapelas do paletó: um pouco mais, para cobrir)
        return bust(point, ring_t, angle, 1.3)

    # o braço de pele (T-pose ao longo de x: raio em y = ru, em z = rv)
    bare = [[0.130, 1.40, 0, 0.066, 0.062], [0.200, 1.40, 0, 0.064, 0.062], [0.280, 1.40, 0, 0.056, 0.055],
            [0.360, 1.40, 0, 0.054, 0.057], [0.430, 1.40, 0, 0.047, 0.048], [0.470, 1.40, 0, 0.045, 0.046],
            [0.540, 1.40, 0, 0.050, 0.047], [0.620, 1.40, 0, 0.043, 0.040], [0.690, 1.40, 0, 0.034, 0.039],
            [0.715, 1.40, 0, 0.033, 0.040]]
    tsec = catmull_rom(tk, 240)
    tsec = tsec[np.argsort(tsec[:, 1])]

    def in_torso(x, y, z):
        a_ = float(np.interp(y, tsec[:, 1], tsec[:, 3]))
        c_ = float(np.interp(y, tsec[:, 1], tsec[:, 4]))
        return y <= tsec[-1, 1] and abs(x / a_) ** TORSO_EXPONENT + abs(z / c_) ** TORSO_EXPONENT <= 1.0

    def torso_exit(x, uy, uz, rmax):
        """Onde o raio (em volta do eixo do braço, y 1,40) sai do tronco original, ou 0 se o eixo já está fora dele."""
        if not in_torso(x, 1.40, 0.0):
            return 0.0
        lo, hi = 0.0, rmax
        if in_torso(x, 1.40 + uy * hi, uz * hi):
            return hi
        for _ in range(28):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if in_torso(x, 1.40 + uy * mid, uz * mid) else (lo, mid)
        return lo

    torso = loft("Body", "Jacket", tk, pick(12, 11, 8, 6, 4), pick(16, 14, 10, 8, 6), torso_weights, exponent=TORSO_EXPONENT,
                 deform=bust if fem else None, poles=((0, 0.965, 0), (0, 1.495, 0)))
    add(torso, "shirt")
    if lod <= 2:
        vest_keys = torso_section(np.linspace(1.02, 1.38, 6), tk)
        vr = pick(10, 9, 6) if fem else pick(8, 6, 4)          # (a feminina: mais anéis — o colete acompanha o busto)
        add(cover(loft("Body", "Vest", vest_keys, vr, pick(8, 6, 4), torso_weights, exponent=TORSO_EXPONENT,
                       arc=(52, 128), scale=1.025, deform=bust_layer if fem else None), torso, 0.006), "m:accent", 0, "j")
        shirt_keys = torso_section(np.linspace(1.34, 1.44, 3), tk)
        add(cover(loft("Body", "Shirt", shirt_keys, pick(4, 3, 2), pick(4, 3, 2), torso_weights, exponent=TORSO_EXPONENT,
                       arc=(74, 106), scale=1.045, deform=bust_layer if fem else None), torso, 0.010), "m:accent", 1, "j")
        lapel_keys = torso_section(np.linspace(1.02, 1.44, 6), tk)
        for arc in ((44, 56), (124, 136)):
            add(cover(loft("Body", "Jacket", lapel_keys, vr, pick(3, 2, 2), torso_weights, exponent=TORSO_EXPONENT,
                           arc=arc, scale=1.04, deform=bust_layer if fem else None), torso, 0.010), "shirt", -1, "j")

    # ---- Belt and pelvis
    hk = 1.06 if fem else 1.0
    if lod <= 3:
        belt_keys = [[0, 0.972, 0, 0.188 * hk, 0.117], [0, 0.997, 0, 0.194 * hk, 0.121], [0, 1.022, 0, 0.188 * hk, 0.117]]
        # (os pesos do tronco: o cinto e a barra da camisa se mexem juntos — com o da bacia, a barra furava o cinto no encaixe do jogo)
        add(cover(loft("Body", "Leather", belt_keys, pick(3, 3, 3, 2), pick(18, 14, 12, 8), torso_weights, exponent=TORSO_EXPONENT,
                       cap_start=False, cap_end=False), torso, 0.006), "jeans", -2)          # (por cima da barra da camisa em todo nível)
    if lod <= 1:
        add(ellipsoid("Body", "Accent", (0, 0.997, 0.121), (0.024, 0.016, 0.008), torso_weights, pick(6, 5), pick(3, 2)), "m:metal")
    pelvis_keys = [[0, 0.80, 0, 0.140, 0.090], [0, 0.84, 0, 0.175 * hk, 0.105], [0, 0.90, 0, 0.188 * hk, 0.112],
                   [0, 0.97, 0, 0.190 * hk, 0.114], [0, 1.00, 0, 0.185 * hk, 0.110]]

    def leg_weld(s, inset):
        """O alto da perna (da calça, da bermuda) vira a METADE da seção da bacia: um "D" com a borda de fora na bacia e a de dentro
        reta no meio do corpo, encostada na outra perna — bacia e pernas formam uma calça só, sem degrau no quadril."""
        pk = np.array(pelvis_keys)

        def fn(p):
            x, y, z = p
            b = smoothstep((y - 0.74) / 0.15)
            if b <= 0.0:
                return p, 0.0, None
            yy = max(y, 0.84)
            a_ = float(np.interp(yy, pk[:, 1], pk[:, 3])) * inset
            c_ = float(np.interp(yy, pk[:, 1], pk[:, 4])) * inset
            cx = 0.10 * s
            dx, dz = x - cx, z
            r = math.hypot(dx, dz)
            if r < 1e-9:
                return p, 0.0, None
            ux, uz = dx / r, dz / r
            inside = lambda t: abs((cx + t * ux) / a_) ** 2.4 + abs(t * uz / c_) ** 2.4 <= 1.0 and (cx + t * ux) * s >= 0.002
            lo, hi = 0.0, 0.4
            for _ in range(30):
                mid = (lo + hi) / 2
                lo, hi = (mid, hi) if inside(mid) else (lo, mid)
            return np.array([cx + lo * ux, y, lo * uz]), b, {"Hips": 1.0}
        return fn
    pelvis = loft("Body", "Shorts", pelvis_keys, pick(5, 4, 4, 3, 3), pick(16, 12, 10, 8, 6), hips_weights, exponent=2.4,
                  poles=((0, 0.79, 0), (0, 1.0, 0)))
    add(pelvis, "jeans")

    # ---- Legs
    # (o alto da perna vai até debaixo do cinto e vira a metade da bacia; no nível mínimo — sem cinto e com 5 lados — fica o tubo simples)
    leg_top = 0.978 if lod <= 3 else 0.90
    for side, s in (("L", 1.0), ("R", -1.0)):
        x = 0.10 * s
        weights = leg_weights(side)
        # bermuda: a coxa, a barra virada e a canela de pele (que desce até o tornozelo: no cano da bota ela fica escondida)
        shorts = [[x, 0.60, 0, 0.094, 0.094], [x, 0.70, 0, 0.096, 0.097],
                  [x, 0.82, 0, 0.100, 0.100], [x, 0.90, 0, 0.100, 0.100]] + ([[x, leg_top, 0, 0.100, 0.100]] if leg_top > 0.90 else [])
        part = loft("Body", "Shorts", scaled_keys(shorts, hk), pick(6, 5, 4, 3, 3), pick(12, 10, 8, 6, 6), weights,
                    cap_start=False, cap_end=False)
        part.weld, part.weld_parent = (leg_weld(s, 1.03) if lod <= 3 else None), pelvis
        add(part, "jeans", 0, "s")
        if lod <= 2:
            cuff = [[x, 0.595, 0, 0.099, 0.099], [x, 0.625, 0, 0.104, 0.104], [x, 0.655, 0, 0.099, 0.099]]
            add(loft("Body", "Shorts", scaled_keys(cuff, hk), pick(3, 3, 2), pick(12, 10, 8), weights,
                     cap_start=False, cap_end=False), "jeans", -1, "s")
        skin = [[x, 0.08, 0.000, 0.040, 0.044], [x, 0.15, 0.000, 0.042, 0.046], [x, 0.22, 0.000, 0.046, 0.050],
                [x, 0.30, -0.006, 0.054, 0.060], [x, 0.37, -0.008, 0.056, 0.062],
                [x, 0.44, 0.000, 0.050, 0.054], [x, 0.50, 0.004, 0.053, 0.056],
                [x, 0.57, 0.000, 0.062, 0.065], [x, 0.66, 0.000, 0.072, 0.075]]
        # (a meia é o pedaço de baixo da canela, em anéis: a borda reta — pintada por face pela altura, ela saía serrilhada)
        skin = scaled_keys(skin, leg_k)
        add(loft("Body", "Skin", keys_between(skin, 0.08, SOCK_TOP), pick(3, 2, 2, 2, 2), pick(10, 8, 8, 6, 5), weights,
                 cap_start=False, cap_end=False), "sock", 0, "s")
        add(loft("Body", "Skin", keys_between(skin, SOCK_TOP, 0.66), pick(11, 9, 7, 5, 4), pick(10, 8, 8, 6, 5), weights,
                 cap_start=False, cap_end=False), "leg", 0, "s")
        # calça comprida: a perna inteira, um pouco mais larga na barra (por cima do calçado)
        pants = [[x, 0.085, 0.004, 0.066, 0.070], [x, 0.14, 0.000, 0.061, 0.064], [x, 0.25, -0.004, 0.063, 0.067],
                 [x, 0.36, -0.006, 0.067, 0.071], [x, 0.50, 0.002, 0.068, 0.071], [x, 0.62, 0.000, 0.080, 0.082],
                 [x, 0.76, 0.000, 0.093, 0.094], [x, 0.86, 0.000, 0.100, 0.100], [x, leg_top, 0.000, 0.100, 0.100]]
        pants_part = loft("Body", "Shorts", scaled_keys(pants, hk if fem else 1.0), pick(16, 13, 9, 7, 5), pick(12, 10, 8, 6, 5), weights,
                          cap_end=False, poles=((x, 0.095, 0.004), None))
        pants_part.weld, pants_part.weld_parent = (leg_weld(s, 1.03) if lod <= 3 else None), pelvis
        add(pants_part, "jeans", 0, "p")
        # bota (cano até a canela) ou calçado baixo (gola no tornozelo)
        shaft = [[x, 0.06, 0, 0.064, 0.070], [x, 0.14, 0, 0.066, 0.068], [x, 0.21, 0, 0.066, 0.066],
                 [x, 0.235, 0, 0.071, 0.071], [x, 0.25, 0, 0.068, 0.068]]
        add(cover(loft("Body", "Boots", shaft, pick(6, 4, 3, 2, 2), pick(12, 10, 8, 6, 5), weights,
                       cap_start=False, cap_end=False), pants_part, 0.004, (x, 0.0), uniform=True), "shoe", 0, "b")      # (o cano por cima da calça)
        collar = [[x, 0.035, -0.012, 0.061, 0.072], [x, 0.080, -0.012, 0.057, 0.064], [x, 0.112, -0.012, 0.050, 0.056]]
        add(loft("Body", "Boots", collar, pick(3, 3, 2, 2, 2), pick(12, 10, 8, 6, 5), weights,
                 cap_start=False, cap_end=False), "shoe", 0, "n")
        foot = [[x, 0.050, -0.068, 0.030, 0.040], [x, 0.055, -0.055, 0.055, 0.055],
                [x, 0.055, -0.010, 0.062, 0.055], [x, 0.048, 0.060, 0.063, 0.048],
                [x, 0.040, 0.120, 0.058, 0.040], [x, 0.032, 0.160, 0.045, 0.032],
                [x, 0.028, 0.178, 0.022, 0.020]]
        # o pé: a sola são as colunas de baixo do mesmo tubo (borda reta ao longo do pé; o calcanhar e a ponta ficam no calçado). As
        # colunas giram (sole_offset) para que a borda caia a ~1/4 da altura da lateral — a sola aparece de lado, como a de um tênis
        sides = pick(10, 8, 8, 6, 5)
        off, cut = sole_offset(sides)
        upper, sole = split_columns(loft("Body", "Boots", foot, pick(8, 7, 5, 4, 3), sides, weights, exponent=3.0, ref=(0, 1, 0),
                                         angle_offset=off), sides, lambda a: math.sin(a) <= cut, off)
        add(upper, "shoe")
        add(sole, "sole")

    # ---- Arms (T-pose along X): manga comprida, manga curta + braço de pele, ou só o braço (regata)
    def shoulder_weld(inset):
        """A raiz da manga (ou do braço, na regata) assenta no ombro do tronco: cada vértice, no raio em volta do eixo do braço, vai
        para onde esse raio sai do tronco — e isso some até |x| 0,22. Com a normal (weld_parent) puxada para a do tronco, a manga
        nasce dele em vez de parecer um tubo cravado."""
        def fn(p):
            x, y, z = p
            ax = abs(x)
            b = 1.0 - smoothstep((ax - 0.12) / 0.10)
            dy, dz = y - 1.40, z
            r = math.hypot(dy, dz)
            if b <= 0.0 or r < 1e-9:
                return p, 0.0, None
            uy, uz = dy / r, dz / r
            surf = torso_exit(x, uy, uz, 0.3)
            if surf <= 0.0 or r <= surf * inset:          # (fora do alcance do tronco, ou já dentro dele: fica)
                return p, 0.0, None
            t = surf * inset
            q = np.array([x, 1.40 + uy * t, uz * t])
            return q, b, torso_weights(q)
        return fn

    for side, s in (("L", 1.0), ("R", -1.0)):
        weights = arm_weights(side)
        sleeve = [[0.120, 1.40, 0, 0.074, 0.070], [0.200, 1.40, 0, 0.073, 0.071],
                  [0.300, 1.40, 0, 0.066, 0.064], [0.400, 1.40, 0, 0.059, 0.057],
                  [0.470, 1.40, 0, 0.055, 0.054], [0.550, 1.40, 0, 0.055, 0.053],
                  [0.630, 1.40, 0, 0.050, 0.048], [0.670, 1.40, 0, 0.054, 0.052],
                  [0.705, 1.40, 0, 0.056, 0.054]]
        part = loft("Body", "Jacket", mirror_keys(scaled_keys(sleeve, arm_k), s), pick(12, 10, 7, 5, 4), pick(10, 8, 8, 6, 5),
                    sleeve_weights(side), cap_start=False)
        part.weld, part.weld_parent = shoulder_weld(0.99), torso
        add(part, "shirt", 0, "L")
        short = [[0.120, 1.40, 0, 0.074, 0.070], [0.200, 1.40, 0, 0.073, 0.071],
                 [0.300, 1.40, 0, 0.068, 0.066], [0.338, 1.40, 0, 0.070, 0.068], [0.350, 1.40, 0, 0.066, 0.064]]
        part = loft("Body", "Jacket", mirror_keys(scaled_keys(short, arm_k), s), pick(8, 6, 5, 3, 2), pick(10, 8, 8, 6, 5), weights,
                    cap_start=False, cap_end=False)
        part.weld, part.weld_parent = shoulder_weld(0.99), torso
        add(part, "shirt", 0, "S")
        # (o braço de pele em dois: o ombro, que a manga curta esconde, só vai na regata ('r'); com a manga, ele ficava 8 mm por baixo
        # do pano e, no encaixe do jogo — o tronco no espaço do peito, o braço no do braço —, furava a camisa no alto do ombro)
        part = loft("Body", "Skin", mirror_keys(scaled_keys(keys_between(bare, 0.130, BARE_CUT, 0), arm_k), s), pick(5, 4, 3, 2, 2),
                    pick(10, 10, 8, 6, 5), weights, cap_start=False, cap_end=False)
        part.weld, part.weld_parent = shoulder_weld(0.97), torso      # (por baixo da cava da regata)
        add(part, "skin", 0, "r")
        hand = [[0.700, 1.400, 0.000, 0.022, 0.033], [0.735, 1.400, 0.002, 0.027, 0.044],
                [0.790, 1.398, 0.004, 0.027, 0.046], [0.835, 1.396, 0.004, 0.022, 0.041],
                [0.862, 1.394, 0.004, 0.012, 0.026]]
        # braço de pele e mão numa peça só: o antebraço afina no pulso e abre na mão (sem o tubo da mão enfiado no do braço).
        # Na manga comprida o braço não aparece: a mão vai sozinha, com o pulso dentro do punho da manga
        wrist = [[0.705, 1.400, 0.001, 0.029, 0.037]]
        arm_hand = scaled_keys(keys_between(bare, BARE_CUT, 0.690, 0), arm_k) + wrist + hand[1:]
        add(loft("Body", "Skin", mirror_keys(arm_hand, s), pick(15, 13, 9, 6, 5), pick(10, 10, 8, 6, 5), weights,
                 cap_start=False, poles=(None, (0.868 * s, 1.394, 0.004))), "skin", 0, "a")
        add(loft("Body", "Skin", mirror_keys(hand, s), pick(7, 6, 4, 3, 3), pick(12, 8, 6, 5, 4), weights), "skin", 0, "L")
        if lod <= 2:
            thumb = [[0.725, 1.392, 0.030, 0.015, 0.015], [0.755, 1.388, 0.060, 0.013, 0.013],
                     [0.785, 1.384, 0.080, 0.010, 0.010]]
            add(loft("Body", "Skin", mirror_keys(thumb, s), pick(4, 3, 3), pick(8, 6, 5), weights, ref=(0, 1, 0)), "skin")

    # ---- Hair: um estilo por vez (HAIR_STYLE; o padrão, 'espetado', é o do jogo). Cada estilo tem a sua textura de fios (texturas/cabelo.py).
    hair_keys = [k for k in HEAD_KEYS if k[1] >= 1.60]
    style = HAIR_STYLE

    # (malha enxuta: a silhueta e o volume vêm da casca; os fios, o brilho e os cachos vêm da TEXTURA do estilo — texturas/cabelo.py)
    rings_h, sides_h = pick(8, 6, 5, 4, 3), pick(24, 18, 14, 10, 8)
    if style == "espetado":                          # volume curto + espetos puxados da própria malha (sem cones soltos)
        n = rings_h
        tufts = [(n - 2, j, 0.050) for j in range(0, sides_h, pick(3, 3, 2, 2, 99))]
        if lod <= 1:
            tufts += [(n - 4, j + 1, 0.040) for j in range(0, sides_h, 4)]
        add(hair_cap("normal", hair_keys, rings_h, sides_h, 0.020, head_weights, crown=0.8, tufts=tufts), "hair")
    elif style == "raspado":                         # rente: só uma camada fina, quase na pele
        add(hair_cap("baixo", hair_keys, rings_h, sides_h, 0.007, head_weights, crown=0.4, top=1.826), "hair")
    elif style == "crespo":                          # crespo/black power: muito volume, em gomos
        add(hair_cap("baixo", hair_keys, rings_h + 1, sides_h + 6, 0.052, head_weights, crown=0.55, bump=0.20, bump_freq=(7.0, 3.0),
                     top=1.850), "hair")
    elif style == "ondulado":                        # médio/longo: volume que cai, cobre as orelhas e afina nas pontas
        keys = [[0, 1.430, -0.072, 0.050, 0.056], [0, 1.470, -0.070, 0.074, 0.084], [0, 1.525, -0.058, 0.088, 0.100],
                [0, 1.575, -0.045, 0.094, 0.108], [0, 1.616, -0.030, 0.096, 0.110], [0, 1.650, -0.015, 0.097, 0.112]] \
               + [k for k in HEAD_KEYS if k[1] >= 1.688]
        add(hair_cap("longo", keys, rings_h + 3, sides_h, 0.030, head_weights, crown=0.5, bump=0.22, bump_freq=(7.0, 4.0)), "hair")
    elif style == "longo":                           # liso longo: cai reto até o meio das costas, achatado atrás, cobre as orelhas
        # (a "cortina" de trás fica larga embaixo, como cabelo que cai sobre as costas; dos lados, mechas grossas na frente dos ombros)
        keys = [[0, 1.300, -0.100, 0.118, 0.050], [0, 1.360, -0.094, 0.122, 0.064], [0, 1.430, -0.080, 0.118, 0.082],
                [0, 1.500, -0.064, 0.110, 0.098], [0, 1.570, -0.046, 0.104, 0.110], [0, 1.625, -0.030, 0.100, 0.114],
                [0, 1.660, -0.015, 0.099, 0.115]] + [k for k in HEAD_KEYS if k[1] >= 1.688]
        add(hair_cap("longo2", keys, rings_h + 4, sides_h, 0.024, head_weights, crown=0.5, bump=0.06, bump_freq=(12.0, 2.0)), "hair")
    elif style in ("rabo", "coque"):                 # preso: rente ao crânio (puxado para trás) + o rabo de cavalo ou o coque
        add(hair_cap("fem", hair_keys, rings_h, sides_h, 0.011, head_weights, crown=0.3, top=1.828), "hair")
        if style == "rabo":                          # sai da nuca alta e cai pelas costas, afinando (um tubo da mesma cor: o elástico some nele)
            tail = [[0, 1.735, -0.105, 0.020, 0.020], [0, 1.725, -0.122, 0.030, 0.028], [0, 1.680, -0.140, 0.034, 0.030],
                    [0, 1.600, -0.146, 0.030, 0.026], [0, 1.520, -0.140, 0.022, 0.019], [0, 1.455, -0.128, 0.010, 0.009]]
            add(loft("Hair", "Hair", tail, pick(8, 6, 5, 4, 3), pick(10, 8, 6, 5, 4), head_weights), "hair")
        else:                                        # coque no alto de trás da cabeça, afundado na casca
            add(ellipsoid("Hair", "Hair", (0, 1.792, -0.082), (0.044, 0.038, 0.040), head_weights, pick(12, 10, 8, 6, 5),
                          pick(7, 6, 5, 4, 3)), "hair")
    elif style.startswith("chanel"):                 # CHANEL (o cabelo da referência) e variações: copa redonda e cheia, risca no meio, cai
        # reto até o queixo (ou o ombro, no longo) e a ponta vira um pouco para dentro; preso só à cabeça (balança com ela, não com o pescoço)
        low = {"chanel_longo": 1.468, "chanel_curto": 1.588}.get(style, 1.546)
        wide = 1.0 if style != "chanel_curto" else 0.94
        bob = [[0, low, -0.036, 0.096 * wide, 0.100 * wide], [0, low + 0.016, -0.032, 0.106 * wide, 0.114 * wide]]
        if style == "chanel_longo":
            bob += [[0, 1.530, -0.030, 0.106, 0.112]]
        bob += [[0, 1.600, -0.028, 0.108 * wide, 0.122 * wide], [0, 1.645, -0.016, 0.105, 0.118], [0, 1.672, -0.010, 0.102, 0.117]]
        keys = [k for k in bob if k[1] > low + 0.015 or k is bob[0]] + [k for k in HEAD_KEYS if k[1] >= 1.688]
        head_only = lambda _p: {"Head": 1.0}
        add(hair_cap(style, keys, rings_h + (4 if style == "chanel_longo" else 3), sides_h + pick(8, 6, 4, 2, 0), 0.026, head_only, crown=0.55,
                     part=0.0 if style == "chanel_franja" else 0.55, root=0.25, top=1.846), "hair")
    elif style == "blackpower":                      # crespo volumoso redondo (afro): bem mais espesso, sobe e abre dos lados
        add(hair_cap("fem", hair_keys, rings_h + 1, sides_h + 6, 0.072, head_weights, crown=0.30, bump=0.12, bump_freq=(9.0, 3.0),
                     top=1.890), "hair")

    # ---- Backpack
    bag_keys = [[0, 1.020, -0.205, 0.100, 0.045], [0, 1.030, -0.205, 0.138, 0.068],
                [0, 1.060, -0.205, 0.148, 0.076], [0, 1.300, -0.205, 0.146, 0.076],
                [0, 1.400, -0.205, 0.140, 0.072], [0, 1.425, -0.205, 0.120, 0.060],
                [0, 1.432, -0.205, 0.070, 0.035]]
    add(loft("Backpack", "Backpack", bag_keys, pick(8, 7, 6, 4, 4), pick(16, 12, 10, 8, 6), chest_weights, exponent=4.0), "m:bag")
    if lod <= 2:
        pocket_keys = [[0, 1.07, -0.285, 0.07, 0.012], [0, 1.08, -0.285, 0.09, 0.022],
                       [0, 1.20, -0.285, 0.09, 0.022], [0, 1.215, -0.285, 0.07, 0.012]]
        add(loft("Backpack", "Leather", pocket_keys, 4, pick(12, 10, 8), chest_weights, exponent=4.0), "m:strap")
    if lod <= 3:
        roll_keys = [[x, 1.485, -0.19, r, r] for x, r in
                     ((-0.185, 0.035), (-0.175, 0.058), (-0.155, 0.066), (0.155, 0.066), (0.175, 0.058), (0.185, 0.035))]
        add(loft("Backpack", "Bedroll", roll_keys, pick(7, 6, 6, 4), pick(12, 10, 8, 6), chest_weights, ref=(0, 1, 0)), "m:bag", 2)
    for s in (1.0, -1.0):
        if lod <= 1:
            band = [[0.080 * s, 1.485, -0.19, 0.0695, 0.0695], [0.105 * s, 1.485, -0.19, 0.0695, 0.0695]]
            add(loft("Backpack", "Accent", band, 2, pick(12, 10), chest_weights, ref=(0, 1, 0)), "m:strap", -2)
        if lod <= 3:
            strap = [[0.120 * s, 1.10, 0.124, 0.0065, 0.02], [0.122 * s, 1.25, 0.126, 0.0065, 0.02],
                     [0.120 * s, 1.37, 0.120, 0.0065, 0.02], [0.120 * s, 1.44, 0.090, 0.0065, 0.02],
                     [0.120 * s, 1.465, 0.030, 0.0065, 0.02], [0.120 * s, 1.462, -0.06, 0.0065, 0.02],
                     [0.120 * s, 1.44, -0.13, 0.0065, 0.02]]
            strap = [[*k[:3], k[3] * math.sqrt(2.0), k[4] * math.sqrt(2.0)] for k in strap]
            add(loft("Backpack", "Leather", strap, pick(14, 10, 8, 6), 4, chest_weights, ref=(1, 0, 0),
                     angle_offset=45.0), "m:strap")

    return parts


# ---------------------------------------------------------------- normals and ambient occlusion

def part_normals(part):
    normals = np.zeros_like(part.vertices)
    for a, b, c in part.triangles:
        face = np.cross(part.vertices[b] - part.vertices[a], part.vertices[c] - part.vertices[a])
        for index in (a, b, c):
            normals[index] += face
    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = normals / np.where(lengths < 1e-12, 1.0, lengths)
    # (a raiz soldada de um membro sombreia como a peça-mãe: a normal vai para a da superfície onde ela assentou, na proporção da
    # solda — sem a quina de luz na emenda, que denunciava a peça encaixada mesmo com as superfícies coincidindo)
    wb, parent = getattr(part, "weld_b", None), getattr(part, "weld_parent", None)
    if wb is not None and parent is not None and np.any(wb > 1e-3):
        pn = part_normals(parent)
        pv = np.asarray(parent.vertices)
        for i in np.nonzero(wb > 1e-3)[0]:
            d = np.einsum("ij,ij->i", pv - part.vertices[i], pv - part.vertices[i])
            near = np.argsort(d)[:3]
            m = pn[near].sum(axis=0)
            k = min(1.0, 1.6 * float(wb[i]))
            n = normals[i] * (1.0 - k) + m / max(np.linalg.norm(m), 1e-9) * k
            normals[i] = n / max(np.linalg.norm(n), 1e-9)
    return normals


def _hemisphere(count):
    """Direções de cosseno no hemisfério z+ (espiral de Fibonacci): a fração que bate = a oclusão."""
    i = np.arange(count) + 0.5
    r = np.sqrt(i / count)
    phi = i * math.pi * (3.0 - math.sqrt(5.0))
    return np.stack([r * np.cos(phi), r * np.sin(phi), np.sqrt(1.0 - r * r)], axis=1)


def _ray_hits(origins, dirs, A, E1, E2, tmax):
    """Möller–Trumbore vetorizado: para cada raio, se ele bate em algum triângulo entre 3 mm e tmax."""
    P = np.cross(dirs[:, None, :], E2[None, :, :])
    det = np.einsum("rtk,tk->rt", P, E1)
    ok = np.abs(det) > 1e-10
    inv = np.where(ok, 1.0 / np.where(ok, det, 1.0), 0.0)
    T = origins[:, None, :] - A[None, :, :]
    u = np.einsum("rtk,rtk->rt", T, P) * inv
    Q = np.cross(T, E1[None, :, :])
    v = np.einsum("rtk,rk->rt", Q, dirs) * inv
    t = np.einsum("rtk,tk->rt", Q, E2) * inv
    hit = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0.003) & (t < tmax)
    return hit.any(axis=1)


def bake_ao(parts, rays=24, reach=0.22):
    """Oclusão de ambiente por vértice (0..1) de cada peça, contra as peças que estariam junto dela no corpo: as sem marca e as da
    mesma roupa (a calça não escurece a canela da bermuda). O corpo não conta o cabelo nem a mochila (são opcionais); o cabelo e a
    mochila contam o corpo e a si mesmos."""
    dirs0 = _hemisphere(rays).astype(np.float32)

    def outfit_of(tag):
        out = set(OUTFIT_DEFAULT)
        if tag is None:
            return out
        for g in GROUPS:
            if tag in g:
                out -= g
                out |= {"a", "r"} if tag in ("a", "r") else {tag, "a"} if tag == "S" else {tag}
        return out

    cache = {}

    def occluders(mesh, tag):
        key = (mesh, tag)
        if key not in cache:
            fit = outfit_of(tag)
            tris = []
            for p in parts:
                if p.only is not None and p.only not in fit:
                    continue
                if p.mesh != "Body" and p.mesh != mesh:
                    continue
                tris.append(p.vertices[p.triangles])
            T = np.concatenate(tris).astype(np.float32)
            cache[key] = (T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0], T.min(axis=1), T.max(axis=1))
        return cache[key]

    for p in parts:
        A, E1, E2, lo, hi = occluders(p.mesh, p.only)
        normals = part_normals(p).astype(np.float32)
        V = p.vertices.astype(np.float32)
        ao = np.zeros(len(V), dtype=np.float32)
        for c0 in range(0, len(V), 48):
            vs, ns = V[c0:c0 + 48], normals[c0:c0 + 48]
            near = np.all(hi >= vs.min(axis=0) - reach, axis=1) & np.all(lo <= vs.max(axis=0) + reach, axis=1)
            if not near.any():
                continue
            a, e1, e2 = A[near], E1[near], E2[near]
            # base de cada normal (t, b, n) e os raios nela
            helper = np.where(np.abs(ns[:, 2:3]) < 0.9, np.array([[0, 0, 1]], np.float32), np.array([[1, 0, 0]], np.float32))
            tb = np.cross(ns, helper)
            tb /= np.maximum(np.linalg.norm(tb, axis=1, keepdims=True), 1e-9)
            bb = np.cross(ns, tb)
            D = (dirs0[None, :, 0:1] * tb[:, None, :] + dirs0[None, :, 1:2] * bb[:, None, :] + dirs0[None, :, 2:3] * ns[:, None, :])
            O = np.repeat(vs + ns * 0.002, rays, axis=0)
            hits = _ray_hits(O, D.reshape(-1, 3), a, e1, e2, reach)
            ao[c0:c0 + 48] = hits.reshape(-1, rays).mean(axis=1)
        p.ao = ao


# ---------------------------------------------------------------- animation

def quat_axis_angle(axis, degrees):
    axis = np.array(axis, dtype=float)
    axis /= np.linalg.norm(axis)
    half = math.radians(degrees) / 2.0
    return np.array([*(axis * math.sin(half)), math.cos(half)])


def quat_multiply(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return np.array([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ])


def rot_x(deg):
    return quat_axis_angle((1, 0, 0), deg)


def rot_y(deg):
    return quat_axis_angle((0, 1, 0), deg)


def rot_z(deg):
    return quat_axis_angle((0, 0, 1), deg)


IDENTITY = np.array([0.0, 0.0, 0.0, 1.0])
ANIMATED_BONES = [name for name, _, _ in BONES if name != "Root"]


def arm_rotation(side, lower_deg, swing_deg):
    sign = 1.0 if side == "L" else -1.0
    return quat_multiply(rot_x(swing_deg), rot_z(-lower_deg * sign))


def elbow_rotation(side, bend_deg):
    sign = 1.0 if side == "L" else -1.0
    return rot_y(-bend_deg * sign)


def pose_idle(t, duration):
    phase = 2.0 * math.pi * t / duration
    breath = math.sin(phase)
    pose = {name: IDENTITY for name in ANIMATED_BONES}
    hips_rest = local_translation("Hips")
    pose["Hips.t"] = hips_rest + np.array([0.0, -0.004 * (1 + breath), 0.0])
    pose["Chest"] = rot_x(-1.5 * breath)
    pose["Head"] = rot_x(1.0 * breath)
    for side in ("L", "R"):
        pose[f"UpperArm.{side}"] = arm_rotation(side, 74.0, 2.0 * breath)
        pose[f"LowerArm.{side}"] = elbow_rotation(side, 12.0 + 2.0 * breath)
    return pose


def make_locomotion(stride, knee_base, knee_swing, arm_swing, elbow, lean, bob, twist):
    def pose_fn(t, duration):
        phase = 2.0 * math.pi * t / duration
        pose = {name: IDENTITY for name in ANIMATED_BONES}
        hips_rest = local_translation("Hips")
        pose["Hips.t"] = hips_rest + np.array([0.0, -bob + bob * math.cos(2.0 * phase), 0.0])
        pose["Hips"] = rot_y(twist * math.sin(phase))
        pose["Spine"] = quat_multiply(rot_y(-twist * 0.8 * math.sin(phase)), rot_x(lean * 0.5))
        pose["Chest"] = rot_x(lean * 0.5)
        pose["Head"] = rot_x(-lean * 0.7)
        for side, offset in (("L", 0.0), ("R", math.pi)):
            leg_phase = phase + offset
            thigh = -stride * math.sin(leg_phase)
            knee = knee_base + knee_swing * max(0.0, math.cos(leg_phase))
            pose[f"UpperLeg.{side}"] = rot_x(thigh)
            pose[f"LowerLeg.{side}"] = rot_x(knee)
            pose[f"Foot.{side}"] = rot_x(-(thigh + knee) * 0.6)
            pose[f"UpperArm.{side}"] = arm_rotation(side, 74.0, arm_swing * math.sin(leg_phase))
            pose[f"LowerArm.{side}"] = elbow_rotation(side, elbow + 0.3 * elbow * max(0.0, -math.sin(leg_phase)))
        return pose
    return pose_fn


ANIMATIONS = [
    ("Idle", 2.0, pose_idle),
    ("Walk", 1.0, make_locomotion(stride=24, knee_base=5, knee_swing=40, arm_swing=22, elbow=18, lean=3, bob=0.02, twist=5)),
    ("Run", 0.66, make_locomotion(stride=40, knee_base=15, knee_swing=75, arm_swing=40, elbow=75, lean=12, bob=0.035, twist=8)),
]


# ---------------------------------------------------------------- glTF writer

class GltfBuilder:
    def __init__(self):
        self.binary = bytearray()
        self.buffer_views = []
        self.accessors = []

    def _add_view(self, data, target=None):
        while len(self.binary) % 4:
            self.binary.append(0)
        view = {"buffer": 0, "byteOffset": len(self.binary), "byteLength": len(data)}
        if target is not None:
            view["target"] = target
        self.binary.extend(data)
        self.buffer_views.append(view)
        return len(self.buffer_views) - 1

    def add_accessor(self, array, component_type, accessor_type, target=None, with_bounds=False):
        view = self._add_view(array.tobytes(), target)
        accessor = {
            "bufferView": view,
            "componentType": component_type,
            "count": int(array.shape[0]),
            "type": accessor_type,
        }
        if with_bounds:
            flat = array.reshape(array.shape[0], -1)
            accessor["min"] = [float(v) for v in flat.min(axis=0)]
            accessor["max"] = [float(v) for v in flat.max(axis=0)]
        self.accessors.append(accessor)
        return len(self.accessors) - 1


FLOAT = 5126
UNSIGNED_BYTE = 5121
ARRAY_BUFFER = 34962
ELEMENT_ARRAY_BUFFER = 34963
UNSIGNED_SHORT = 5123


def build_primitive(builder, parts):
    positions, normals, joints, weights, indices = [], [], [], [], []
    for part in parts:
        offset = len(positions)
        part_normals_ = part_normals(part)
        for vertex, normal, influence in zip(part.vertices, part_normals_, part.weights):
            ranked = sorted(influence.items(), key=lambda item: -item[1])[:2]
            total = sum(w for _, w in ranked)
            bones = [BONE_INDEX[b] for b, _ in ranked] + [0] * (4 - len(ranked))
            values = [w / total for _, w in ranked] + [0.0] * (4 - len(ranked))
            positions.append(vertex)
            normals.append(normal)
            joints.append(bones)
            weights.append(values)
        indices += [index + offset for tri in part.triangles for index in tri]
    primitive = {
        "attributes": {
            "POSITION": builder.add_accessor(np.array(positions, dtype=np.float32), FLOAT, "VEC3", ARRAY_BUFFER, True),
            "NORMAL": builder.add_accessor(np.array(normals, dtype=np.float32), FLOAT, "VEC3", ARRAY_BUFFER),
            "JOINTS_0": builder.add_accessor(np.array(joints, dtype=np.uint8), UNSIGNED_BYTE, "VEC4", ARRAY_BUFFER),
            "WEIGHTS_0": builder.add_accessor(np.array(weights, dtype=np.float32), FLOAT, "VEC4", ARRAY_BUFFER),
        },
        "indices": builder.add_accessor(np.array(indices, dtype=np.uint16).reshape(-1, 1), UNSIGNED_SHORT, "SCALAR",
                                        ELEMENT_ARRAY_BUFFER),
    }
    return primitive, len(indices) // 3, len(positions)


def build_gltf(detail="hero", body="m", outfit=OUTFIT_ORIGINAL):
    builder = GltfBuilder()
    parts = build_parts(detail, body, outfit)
    materials_used = dict(MATERIALS)
    if any(p.material in MATERIALS_HERO for p in parts):
        materials_used.update(MATERIALS_HERO)
    material_names = list(materials_used.keys())

    # Nodes: 0 = Character, then bones, then meshes
    nodes = [{"name": "Character", "children": []}]
    bone_node = {}
    for name, _, _ in BONES:
        bone_node[name] = len(nodes)
        nodes.append({"name": name, "translation": [float(v) for v in local_translation(name)]})
    for name, parent, _ in BONES:
        if parent is None:
            nodes[0]["children"].append(bone_node[name])
        else:
            nodes[bone_node[parent]].setdefault("children", []).append(bone_node[name])

    inverse_bind = []
    for name, _, _ in BONES:
        matrix = np.identity(4, dtype=np.float32)
        matrix[:3, 3] = -BONE_WORLD[name]
        inverse_bind.append(matrix.T.flatten())
    ibm_accessor = builder.add_accessor(np.array(inverse_bind, dtype=np.float32), FLOAT, "MAT4")
    skin = {
        "name": "CharacterSkeleton",
        "inverseBindMatrices": ibm_accessor,
        "joints": [bone_node[name] for name, _, _ in BONES],
        "skeleton": bone_node["Root"],
    }

    meshes = []
    scene_roots = [0]
    triangle_count = 0
    vertex_count = 0
    for mesh_name in ("Body", "Hair", "Backpack"):
        primitives = []
        for material in material_names:
            selected = [p for p in parts if p.mesh == mesh_name and p.material == material]
            if not selected:
                continue
            primitive, triangles, vertices = build_primitive(builder, selected)
            primitive["material"] = material_names.index(material)
            primitives.append(primitive)
            triangle_count += triangles
            vertex_count += vertices
        meshes.append({"name": mesh_name, "primitives": primitives})
        scene_roots.append(len(nodes))
        nodes.append({"name": mesh_name, "mesh": len(meshes) - 1, "skin": 0})

    materials = [
        {
            "name": name,
            "pbrMetallicRoughness": {
                "baseColorFactor": srgb_to_linear(materials_used[name]),
                "metallicFactor": 0.0,
                "roughnessFactor": 0.9,
            },
        }
        for name in material_names
    ]

    animations = []
    for anim_name, duration, pose_fn in ANIMATIONS:
        frame_count = int(round(duration * FPS)) + 1
        times = np.linspace(0.0, duration, frame_count, dtype=np.float32)
        poses = [pose_fn(float(t), duration) for t in times]
        time_accessor = builder.add_accessor(times.reshape(-1, 1), FLOAT, "SCALAR", with_bounds=True)
        samplers, channels = [], []
        for bone in ANIMATED_BONES:
            values = np.array([pose[bone] for pose in poses], dtype=np.float32)
            output = builder.add_accessor(values, FLOAT, "VEC4")
            samplers.append({"input": time_accessor, "output": output, "interpolation": "LINEAR"})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": bone_node[bone], "path": "rotation"}})
        hips_t = np.array([pose["Hips.t"] for pose in poses], dtype=np.float32)
        output = builder.add_accessor(hips_t, FLOAT, "VEC3")
        samplers.append({"input": time_accessor, "output": output, "interpolation": "LINEAR"})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": bone_node["Hips"], "path": "translation"}})
        animations.append({"name": anim_name, "samplers": samplers, "channels": channels})

    while len(builder.binary) % 4:
        builder.binary.append(0)

    gltf = {
        "asset": {"version": "2.0", "generator": "build_character.py"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": scene_roots}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "skins": [skin],
        "animations": animations,
        "accessors": builder.accessors,
        "bufferViews": builder.buffer_views,
        "buffers": [{"byteLength": len(builder.binary)}],
    }
    return gltf, bytes(builder.binary), triangle_count, vertex_count


def write_glb(path, gltf, binary):
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    total = 12 + 8 + len(json_bytes) + 8 + len(binary)
    with open(path, "wb") as file:
        file.write(struct.pack("<III", 0x46546C67, 2, total))
        file.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        file.write(json_bytes)
        file.write(struct.pack("<II", len(binary), 0x004E4942))
        file.write(binary)


# ---------------------------------------------------------------- dados do JOGO (tools/asset_baker/generator/modelo_base.js)
# O formato da malha do gerador (o mesmo da malha realista, generator/malha3d.js, NPC_MESH3D): por entrada, as posições em metros nos
# EIXOS DO GERADOR (x = direita do personagem, y = frente, z = cima — aqui é x = esquerda, y = cima, z = frente), normais (suaves, por
# peça), índices, os pesos dos ossos (4 índices + 4 pesos em bytes: os 2 ossos da mistura, o mais forte primeiro) e a oclusão assada
# (1 byte por vértice), com o TIPO da peça na ficha (mat), um tom (-3..3) por cima e a marca da roupa (only).

GEN_BONES = ["pelvis", "chest", "head", "uarm_R", "farm_R", "hand_R", "uarm_L", "farm_L", "hand_L", "thigh_R", "shin_R", "foot_R",
             "thigh_L", "shin_L", "foot_L"]
GEN_BONE = {"Root": "pelvis", "Hips": "pelvis", "Spine": "chest", "Chest": "chest", "Neck": "chest", "Head": "head"}
for _sd in ("L", "R"):
    GEN_BONE.update({f"UpperArm.{_sd}": f"uarm_{_sd}", f"LowerArm.{_sd}": f"farm_{_sd}", f"Hand.{_sd}": f"hand_{_sd}",
                     f"UpperLeg.{_sd}": f"thigh_{_sd}", f"LowerLeg.{_sd}": f"shin_{_sd}", f"Foot.{_sd}": f"foot_{_sd}"})
Q16 = 2.0 / 32767.0


def to_gen(p):
    return (-float(p[0]), float(p[2]), float(p[1]))


def gen_weights(influence):
    """Os pesos do modelo nos ossos do gerador (Spine, Chest e Neck viram o peito): os 2 maiores, o mais forte primeiro, em bytes."""
    w = {}
    for bone, value in influence.items():
        g = GEN_BONES.index(GEN_BONE[bone])
        w[g] = w.get(g, 0.0) + value
    ranked = sorted(w.items(), key=lambda item: -item[1])[:2]
    total = sum(v for _, v in ranked)
    if len(ranked) == 1 or ranked[1][1] / total < 0.02:
        return [ranked[0][0], 0, 0, 0, 255, 0, 0, 0]
    w1 = int(round(255 * ranked[0][1] / total))
    return [ranked[0][0], ranked[1][0], 0, 0, w1, 255 - w1, 0, 0]


def game_entries(parts, meshes):
    """As peças (de `meshes`) agrupadas por (malha, material, tipo, tom, marca), no formato de entrada do NPC_MESH3D."""
    groups = {}
    for p in parts:
        if p.mesh not in meshes:
            continue
        groups.setdefault((p.mesh, p.material, p.kind, p.only), []).append(p)
    out = []
    for (mesh, material, (kind, tone), only), items in groups.items():
        pos, nrm, bw, idx, ao = [], [], [], [], []
        for p in items:
            base = len(pos) // 3
            normals = part_normals(p)
            for v, n, w in zip(p.vertices, normals, p.weights):
                pos.extend(to_gen(v))
                nrm.extend(to_gen(n))
                bw.extend(gen_weights(w))
            # (os eixos do gerador são uma ROTAÇÃO destes — x → −x com y e z trocados, determinante +1: o sentido dos triângulos vale)
            idx.extend(int(i) + base for tri in p.triangles for i in tri)
            ao.extend(getattr(p, "ao", np.zeros(len(p.vertices))))
        nv = len(pos) // 3
        qp = np.clip(np.round(np.array(pos) / Q16), -32767, 32767).astype("<i2")
        qn = np.clip(np.round(np.array(nrm) * 127), -127, 127).astype("i1")
        entry = {
            "name": f"{mesh}_{material}_{kind.replace(':', '')}" + (f"_{only}" if only else ""),
            "mat": kind, "tone": tone, "n": nv,
            "pos": base64.b64encode(qp.tobytes()).decode(),
            "nrm": base64.b64encode(qn.tobytes()).decode(),
            "idx": base64.b64encode(np.array(idx, dtype="<u2").tobytes()).decode(),
            "bw": base64.b64encode(np.array(bw, dtype="u1").tobytes()).decode(),
            "ao": base64.b64encode(np.clip(np.round(np.array(ao) * 255), 0, 255).astype("u1").tobytes()).decode(),
        }
        if only:
            entry["only"] = only
        out.append(entry)
    return out


def game_joints():
    """As juntas com os nomes do MakeHuman (as que o encaixe do gerador lê), nos eixos do gerador."""
    J = {"Hips": "Hips", "Spine": "Spine", "Neck": "Neck", "Head": "Head"}
    out = {k: list(to_gen(BONE_WORLD[v])) for k, v in J.items()}
    for sd, mx in (("L", "Left"), ("R", "Right")):
        for mh, b in (("Arm", "UpperArm"), ("ForeArm", "LowerArm"), ("Hand", "Hand"), ("UpLeg", "UpperLeg"), ("Leg", "LowerLeg"), ("Foot", "Foot")):
            out[mx + mh] = list(to_gen(BONE_WORLD[f"{b}.{sd}"]))
    return out


def tri_count(parts, meshes, outfit=OUTFIT_DEFAULT):
    return sum(len(p.triangles) for p in parts if p.mesh in meshes and (p.only is None or p.only in outfit))


def build_game_data(log=print):
    data = {"v": 2, "bones": GEN_BONES, "joints": {}, "lods": {}, "hairs": {}, "bags": {}, "tris": {},
            "outfit": {"default": sorted(OUTFIT_DEFAULT), "groups": [sorted(g) for g in GROUPS]}}
    for body in ("m", "f"):
        data["joints"][body] = game_joints()
    for detail in DETAILS:
        data["lods"][detail] = {}
        data["tris"][detail] = {}
        for body in ("m", "f"):
            parts = build_parts(detail, body)
            bake_ao(parts, rays=24 if detail in ("hero", "npc") else 16)
            data["lods"][detail][body] = game_entries(parts, ("Body",))
            data["tris"][detail][body] = {"corpo": tri_count(parts, ("Body",)), "cabelo": tri_count(parts, ("Hair",)),
                                          "mochila": tri_count(parts, ("Backpack",))}
            if body == "m":
                data["hairs"][detail] = game_entries(parts, ("Hair",))
                data["bags"][detail] = game_entries(parts, ("Backpack",))
            log(f"  {detail} {body}: {data['tris'][detail][body]}")
    # os cabelos do CHANEL (o da referência) e as variações, um por estilo, nível e corpo (feitos na cabeça de cada corpo)
    global HAIR_STYLE
    keep = HAIR_STYLE
    data["hairStyles"] = {}
    try:
        for style in HAIR_STYLES_GAME:
            HAIR_STYLE = style
            data["hairStyles"][style] = {}
            for detail in DETAILS:
                data["hairStyles"][style][detail] = {}
                for body in ("m", "f"):
                    parts = build_parts(detail, body, {"t", "p", "n", "S", "a"})
                    bake_ao(parts, rays=16)
                    data["hairStyles"][style][detail][body] = game_entries(parts, ("Hair",))
            log(f"  cabelo {style}: {tri_count(parts, ('Hair',))} triângulos (tiny)")
    finally:
        HAIR_STYLE = keep
    return data


def write_game_js(path, data):
    t = data["tris"]
    hero = t["hero"]["m"]["corpo"] + t["hero"]["m"]["cabelo"]
    npc = t["npc"]["m"]["corpo"] + t["npc"]["m"]["cabelo"]
    head = ("// Gerado por tools/asset_baker/personagem_base/build_character.py --tudo — não editar à mão.\n"
            "// O modelo base dos personagens (o 'motor'): corpo, cabelo e mochila em peças arredondadas de poucos lados (visual de GTA San\n"
            "// Andreas), com pesos de 2 ossos, normais suaves e a oclusão assada por vértice, por nível de detalhe (hero = o jogador,\n"
            f"// {hero} triângulos de corpo + cabelo de camiseta e calça; npc = L0, {npc}; mid, far, tiny), masculino e feminino, e as peças\n"
            "// de cada roupa marcadas (only). Lido por tools/asset_baker/generator/NpcGenMesh.js (G.lowBody). Eixos do gerador: x = direita,\n"
            "// y = frente, z = cima.\n")
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + "const NPC_MESH_BASE = " + json.dumps(data, separators=(",", ":")) + ";\n")


# (os ossos nas posições novas: depois de tudo definido, porque o deslocamento dos pés vem de montar o modelo)
_NEW = _bone_maps(foot_offset())
BONES = [(name, parent, tuple(_NEW[name])) for name, parent, _ in BONES]
BONE_WORLD = {name: np.array(pos) for name, _, pos in BONES}


if __name__ == "__main__":
    if "--tudo" in sys.argv:
        here = os.path.dirname(os.path.abspath(__file__))
        root = os.path.normpath(os.path.join(here, "..", "..", ".."))
        out_dir = os.path.join(root, "assets", "personagens")
        os.makedirs(out_dir, exist_ok=True)
        for detail, name in (("npc", "character_base.glb"), ("hero", "character_hero.glb")):
            gltf_json, gltf_binary, triangles, vertices = build_gltf(detail, "m")
            write_glb(os.path.join(out_dir, name), gltf_json, gltf_binary)
            print(f"{name}: {triangles} triangles, {vertices} vertices, {len(BONES)} bones, {len(ANIMATIONS)} animations")
        data = build_game_data()
        write_game_js(os.path.join(root, "tools", "asset_baker", "generator", "modelo_base.js"), data)
        hero = data["tris"]["hero"]["m"]["corpo"] + data["tris"]["hero"]["m"]["cabelo"]
        npc = data["tris"]["npc"]["m"]["corpo"] + data["tris"]["npc"]["m"]["cabelo"]
        print(f"jogador / NPC (corpo + cabelo, camiseta e calça): {hero} / {npc} = {hero / npc:.3f}")
    else:
        gltf_json, gltf_binary, triangles, vertices = build_gltf()
        write_glb(OUTPUT_FILE, gltf_json, gltf_binary)
        print(f"vertices: {vertices}")
        print(f"{OUTPUT_FILE}: {triangles} triangles, {len(BONES)} bones, {len(ANIMATIONS)} animations")
