"""
Procedural low-poly base character for Babylon.js + Havok.

Output: character_base.glb
- Y-up, meters, feet at y=0, facing +Z, T-pose rest
- 18-bone skeleton, rigid skinning (1 bone per vertex)
- 3 skinned meshes: Body, Hair, Backpack (Hair/Backpack can be hidden or swapped per NPC)
- One material per role (Skin, Hair, Jacket...) so NPCs can be recolored at runtime
- Animations: Idle, Walk, Run (in place, looping)

----------------------------------------------------------------------------------------------------------------------------------
EXTENSÃO PARA O JOGO (Dirty Money) — o "motor" dos personagens: este modelo é o corpo de TODOS os personagens 3D do jogo.

    python3 build_character.py                      # o character_base.glb de sempre (o NPC: idêntico byte a byte ao original)
    python3 build_character.py --tudo               # + character_hero.glb (o jogador) e os dados do jogo:
                                                    #   ../generator/modelo_base.js e ../../../assets/personagens/*.glb

Variantes (build_parts(detail, body)):
  detail  'npc'  o modelo como veio (L0 dos NPCs: 676 triângulos de corpo + 72 de cabelo)
          'hero' o JOGADOR: 50% mais polígonos que o NPC (corpo + cabelo), gastos no rosto e nas mãos — olhos (branco, íris e
                 pálpebra), sobrancelhas, nariz (ponte e ponta), boca (lábios), orelhas (aba, concha e lóbulo), queixo, a cabeça em
                 3 anéis de 8 lados, 4 dedos em cada mão e mais mechas no cabelo
          'mid' / 'far' / 'tiny'  os níveis de detalhe dos NPCs de longe (menos lados nos membros, sem as peças miúdas)
  body    'm' | 'f' (a feminina: ombros e cintura mais estreitos, quadril mais largo, busto, braços mais finos)

No jogo (tools/asset_baker/generator/NpcGenMesh.js, G.lowBody), cada peça entra no osso equivalente do esqueleto do gerador (o mesmo
das ~100 animações do jogo) e cada material vira um TIPO de peça da ficha do personagem (pele, camisa, calça, calçado, cabelo…): as
cores vêm da paleta de cada NPC e as regras de roupa continuam valendo (regata mostra o braço, bermuda mostra a canela, luva, bota).
As animações Idle/Walk/Run deste arquivo ficam no GLB (para uso fora do jogo, com o CharacterFactory.ts); no jogo valem os clipes do
gerador, no mesmo esqueleto.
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
# (o rosto e as mãos do jogador: materiais a mais, só no character_hero.glb)
MATERIALS_HERO = {
    "EyeWhite": "#F2EEE6",
    "Iris": "#3A2A1E",
    "Lips": "#B9675A",
    "Brow": "#4A3020",
    "SkinShade": "#C9946C",
}
MATERIAL_NAMES = list(MATERIALS.keys())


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

BONE_INDEX = {name: i for i, (name, _, _) in enumerate(BONES)}
BONE_WORLD = {name: np.array(pos) for name, _, pos in BONES}
BONE_PARENT = {name: parent for name, parent, _ in BONES}


def local_translation(bone_name):
    parent = BONE_PARENT[bone_name]
    if parent is None:
        return BONE_WORLD[bone_name]
    return BONE_WORLD[bone_name] - BONE_WORLD[parent]


# ---------------------------------------------------------------- geometry

def orient_outward(triangles):
    """Flip triangles so normals point away from the part centroid (parts are convex)."""
    center = np.mean([v for tri in triangles for v in tri], axis=0)
    oriented = []
    for a, b, c in triangles:
        normal = np.cross(b - a, c - a)
        if np.linalg.norm(normal) < 1e-12:
            continue
        tri_center = (a + b + c) / 3.0
        if np.dot(normal, tri_center - center) < 0:
            b, c = c, b
        oriented.append((a, b, c))
    return oriented


def ring_basis(axis):
    axis = axis / np.linalg.norm(axis)
    reference = np.array([0.0, 0.0, 1.0])
    if abs(np.dot(axis, reference)) > 0.9:
        reference = np.array([1.0, 0.0, 0.0])
    u = np.cross(axis, reference)
    u /= np.linalg.norm(u)
    v = np.cross(u, axis)
    return u, v


def prism(sides, start, end, radius_start, radius_end, scale_u=1.0, scale_v=1.0, start_angle=None):
    """Faceted tube between two points. radius_end=0 makes a cone."""
    start = np.array(start, dtype=float)
    end = np.array(end, dtype=float)
    u, v = ring_basis(end - start)
    offset = math.pi / sides if start_angle is None else start_angle

    def ring(center, radius):
        points = []
        for i in range(sides):
            angle = offset + 2.0 * math.pi * i / sides
            points.append(center + math.cos(angle) * radius * scale_u * u + math.sin(angle) * radius * scale_v * v)
        return points

    bottom = ring(start, radius_start)
    triangles = []
    if radius_end <= 1e-6:
        for i in range(sides):
            triangles.append((bottom[i], bottom[(i + 1) % sides], end))
    else:
        top = ring(end, radius_end)
        for i in range(sides):
            j = (i + 1) % sides
            triangles.append((bottom[i], bottom[j], top[j]))
            triangles.append((bottom[i], top[j], top[i]))
        for i in range(1, sides - 1):
            triangles.append((top[0], top[i], top[i + 1]))
    for i in range(1, sides - 1):
        triangles.append((bottom[0], bottom[i], bottom[i + 1]))
    return orient_outward(triangles)


def box_along(start, end, half_u, half_v):
    """Rectangular box between two points (square-ended prism)."""
    root_two = math.sqrt(2.0)
    return prism(4, start, end, root_two, root_two, half_u, half_v, start_angle=math.pi / 4)


def frustum(center_x, center_z, y_bottom, y_top, half_w_bottom, half_d_bottom, half_w_top, half_d_top):
    """Vertical box with independent bottom/top extents."""
    def rect(y, hw, hd):
        return [
            np.array([center_x - hw, y, center_z - hd]),
            np.array([center_x + hw, y, center_z - hd]),
            np.array([center_x + hw, y, center_z + hd]),
            np.array([center_x - hw, y, center_z + hd]),
        ]

    bottom = rect(y_bottom, half_w_bottom, half_d_bottom)
    top = rect(y_top, half_w_top, half_d_top)
    triangles = []
    for i in range(4):
        j = (i + 1) % 4
        triangles.append((bottom[i], bottom[j], top[j]))
        triangles.append((bottom[i], top[j], top[i]))
    triangles += [(bottom[0], bottom[1], bottom[2]), (bottom[0], bottom[2], bottom[3])]
    triangles += [(top[0], top[1], top[2]), (top[0], top[2], top[3])]
    return orient_outward(triangles)


# ---------------------------------------------------------------- parts

DETAILS = ("hero", "npc", "mid", "far", "tiny")
LOD_OF = {"hero": 0, "npc": 0, "mid": 1, "far": 2, "tiny": 3}


def build_parts(detail="npc", body="m"):
    """Returns list of (mesh_name, material, bone, triangles).

    detail='npc', body='m' é o modelo original, peça por peça e na mesma ordem (o character_base.glb sai idêntico)."""
    hero = detail == "hero"
    lod = LOD_OF[detail]
    fem = body == "f"
    sides = (6, 5, 4, 3)[lod]                  # lados dos membros (prismas)
    arm_k = 0.88 if fem else 1.0                # braços femininos mais finos
    parts = []

    def add(mesh, material, bone, triangles):
        parts.append((mesh, material, bone, triangles))

    # Legs
    for side, s in (("L", 1.0), ("R", -1.0)):
        x = 0.10 * s
        add("Body", "Boots", f"Foot.{side}", frustum(x, 0.035, 0.0, 0.10, 0.065, 0.125, 0.06, 0.10))
        if lod <= 2:
            add("Body", "Boots", f"LowerLeg.{side}", prism(sides, (x, 0.08, 0.0), (x, 0.22, 0.0), 0.068, 0.064))
            add("Body", "Skin", f"LowerLeg.{side}", prism(sides, (x, 0.20, 0.0), (x, 0.53, 0.0), 0.050, 0.060))
        else:                                   # (tiny: a canela inteira num prisma só)
            add("Body", "Skin", f"LowerLeg.{side}", prism(sides, (x, 0.08, 0.0), (x, 0.53, 0.0), 0.062, 0.060))
        if lod <= 1:
            add("Body", "Skin", f"UpperLeg.{side}", prism(sides, (x, 0.48, 0.0), (x, 0.64, 0.0), 0.062, 0.070))
        add("Body", "Shorts", f"UpperLeg.{side}", prism(sides, (x, 0.62 if lod <= 1 else 0.48, 0.0), (x, 0.92, 0.0), 0.088, 0.095))
        if lod == 0:
            add("Body", "Shorts", f"UpperLeg.{side}", prism(sides, (x, 0.60, 0.0), (x, 0.66, 0.0), 0.097, 0.097))

    # Pelvis and belt
    if fem:
        add("Body", "Shorts", "Hips", frustum(0.0, 0.0, 0.86, 1.02, 0.205, 0.118, 0.185, 0.105))
    else:
        add("Body", "Shorts", "Hips", frustum(0.0, 0.0, 0.86, 1.02, 0.19, 0.11, 0.18, 0.105))
    if lod <= 1:
        add("Body", "Leather", "Hips", frustum(0.0, 0.0, 0.98, 1.04, 0.175 if not fem else 0.172, 0.118, 0.175 if not fem else 0.168, 0.118))
    if lod == 0:
        add("Body", "Accent", "Hips", frustum(0.0, 0.12, 0.99, 1.03, 0.025, 0.006, 0.025, 0.006))

    # Torso: open jacket over vest and shirt
    if fem:
        add("Body", "Jacket", "Spine", frustum(0.0, 0.0, 1.00, 1.24, 0.17, 0.105, 0.165, 0.105))
        add("Body", "Jacket", "Chest", frustum(0.0, 0.0, 1.22, 1.46, 0.17, 0.11, 0.185, 0.10))
    else:
        add("Body", "Jacket", "Spine", frustum(0.0, 0.0, 1.00, 1.24, 0.19, 0.11, 0.20, 0.115))
        add("Body", "Jacket", "Chest", frustum(0.0, 0.0, 1.22, 1.46, 0.20, 0.115, 0.215, 0.105))
    if lod <= 1:
        add("Body", "Vest", "Spine", frustum(0.0, 0.105 if not fem else 0.100, 1.04, 1.24, 0.085, 0.017, 0.09, 0.019))
        add("Body", "Vest", "Chest", frustum(0.0, 0.103 if not fem else 0.098, 1.22, 1.38, 0.09, 0.019, 0.075, 0.015))
    if lod == 0:
        add("Body", "Shirt", "Chest", frustum(0.0, 0.098 if not fem else 0.094, 1.36, 1.46, 0.04, 0.012, 0.06, 0.012))
    if lod <= 2:
        add("Body", "Jacket", "Chest", prism(sides, (0.0, 1.42, -0.01), (0.0, 1.50, -0.01), 0.10, 0.085))
    if fem and lod <= 2:                        # busto
        for s in (1.0, -1.0):
            add("Body", "Jacket", "Chest", prism(sides, (0.072 * s, 1.315, 0.07), (0.072 * s, 1.305, 0.150), 0.062, 0.048))

    # Neck and head
    add("Body", "Skin", "Neck", prism(sides, (0.0, 1.44, 0.0), (0.0, 1.57, 0.0), 0.052 * (0.92 if fem else 1.0), 0.05 * (0.92 if fem else 1.0)))
    if hero:
        hero_head(add)
    elif lod == 3:
        add("Body", "Skin", "Head", frustum(0.0, 0.01, 1.55, 1.79, 0.088, 0.098, 0.095, 0.105))
    else:
        add("Body", "Skin", "Head", frustum(0.0, 0.01, 1.55, 1.66, 0.075, 0.085, 0.10, 0.11))
        add("Body", "Skin", "Head", frustum(0.0, 0.01, 1.66, 1.79, 0.10, 0.11, 0.09, 0.10))
        if lod <= 1:
            add("Body", "Skin", "Head", frustum(0.0, 0.125, 1.635, 1.69, 0.016, 0.016, 0.01, 0.004))
        for s in (1.0, -1.0):
            if lod == 0:
                add("Body", "Skin", "Head", frustum(0.105 * s, 0.0, 1.65, 1.70, 0.012, 0.018, 0.010, 0.016))
                add("Body", "Eyes", "Head", frustum(0.037 * s, 0.117, 1.685, 1.699, 0.012, 0.004, 0.012, 0.004))
                add("Body", "Hair", "Head", frustum(0.040 * s, 0.115, 1.708, 1.718, 0.022, 0.005, 0.022, 0.005))

    # Arms (T-pose along X)
    for side, s in (("L", 1.0), ("R", -1.0)):
        if lod <= 2:
            add("Body", "Jacket", "Chest", prism(sides, (0.14 * s, 1.40, 0.0), (0.25 * s, 1.40, 0.0), 0.078 * arm_k, 0.074 * arm_k))
        add("Body", "Jacket", f"UpperArm.{side}", prism(sides, (0.17 * s, 1.40, 0.0), (0.49 * s, 1.40, 0.0), 0.068 * arm_k, 0.060 * arm_k))
        add("Body", "Jacket", f"LowerArm.{side}", prism(sides, (0.46 * s, 1.40, 0.0), (0.70 * s, 1.40, 0.0), 0.057 * arm_k, 0.052 * arm_k))
        if lod == 0:
            add("Body", "Jacket", f"LowerArm.{side}", prism(sides, (0.65 * s, 1.40, 0.0), (0.71 * s, 1.40, 0.0), 0.060 * arm_k, 0.060 * arm_k))
        add("Body", "Skin", f"Hand.{side}", box_along((0.70 * s, 1.40, 0.0), (0.85 * s, 1.40, 0.0), 0.030, 0.045))
        if lod <= 1:
            add("Body", "Skin", f"Hand.{side}", box_along((0.73 * s, 1.39, 0.035), (0.77 * s, 1.39, 0.08), 0.016, 0.016))
        if hero:                                # 4 dedos (a palma vira para baixo na pose T: a largura da mão é o eixo z)
            for z in (-0.031, -0.011, 0.009, 0.029):
                add("Body", "Skin", f"Hand.{side}", box_along((0.835 * s, 1.398, z), (0.905 * s, 1.394, z), 0.011, 0.0085))

    # Hair
    if lod <= 2:
        add("Hair", "Hair", "Head", frustum(0.0, 0.0, 1.74, 1.81, 0.107, 0.118, 0.095, 0.105))
    if lod <= 2:
        add("Hair", "Hair", "Head", frustum(0.0, -0.065, 1.60, 1.76, 0.100, 0.055, 0.106, 0.062))
    else:
        add("Hair", "Hair", "Head", frustum(0.0, -0.02, 1.62, 1.81, 0.106, 0.10, 0.096, 0.10))
    spikes = [
        (0.00, 0.07, 0.00, 0.07, 0.08),
        (-0.05, 0.04, -0.02, 0.03, 0.07),
        (0.05, 0.04, 0.02, 0.03, 0.07),
        (0.00, -0.02, 0.00, -0.02, 0.07),
        (-0.05, -0.05, -0.03, -0.03, 0.06),
        (0.05, -0.05, 0.03, -0.03, 0.06),
    ]
    if hero:                                    # mais mechas no jogador
        spikes += [(-0.025, 0.085, -0.01, 0.05, 0.06), (0.025, 0.085, 0.01, 0.05, 0.06), (0.0, -0.075, 0.0, -0.04, 0.06)]
    if lod == 1:
        spikes = spikes[:4]
    elif lod >= 2:
        spikes = []
    for x, z, dx, dz, h in spikes:
        add("Hair", "Hair", "Head", prism(5 if lod == 0 else 4, (x, 1.79, z), (x + dx, 1.79 + h, z + dz), 0.05, 0.0))

    # Backpack
    add("Backpack", "Backpack", "Chest", frustum(0.0, -0.20, 1.02, 1.42, 0.15, 0.08, 0.14, 0.075))
    if lod <= 1:
        add("Backpack", "Leather", "Chest", frustum(0.0, -0.205, 1.34, 1.43, 0.152, 0.084, 0.145, 0.08))
    if lod <= 2:
        add("Backpack", "Bedroll", "Chest", prism(8 if lod == 0 else 6 if lod == 1 else 4, (-0.17, 1.48, -0.19), (0.17, 1.48, -0.19), 0.065, 0.065))
    for s in (1.0, -1.0):
        if lod == 0:
            add("Backpack", "Accent", "Chest", prism(8, (0.08 * s, 1.48, -0.19), (0.11 * s, 1.48, -0.19), 0.069, 0.069))
        if lod <= 1:
            add("Backpack", "Leather", "Chest", box_along((0.12 * s, 1.47, -0.13), (0.12 * s, 1.47, 0.12), 0.012, 0.022))
            add("Backpack", "Leather", "Chest", box_along((0.12 * s, 1.47, 0.125), (0.13 * s, 1.08, 0.125), 0.022, 0.008))

    return parts


def hero_head(add):
    """A cabeça do JOGADOR: crânio em 3 anéis de 8 lados (elípticos), queixo, nariz (ponte e ponta), olhos (branco, íris e pálpebra),
    sobrancelhas, lábios e orelhas (aba, concha e lóbulo). Os olhos ficam onde estão os do modelo base (o encaixe da cabeça no jogo usa
    o centro deles)."""
    # crânio (eixo vertical: escala u = x, v = z)
    add("Body", "Skin", "Head", prism(8, (0.0, 1.55, 0.012), (0.0, 1.62, 0.012), 0.080, 0.094, 1.0, 1.12))
    add("Body", "Skin", "Head", prism(8, (0.0, 1.62, 0.010), (0.0, 1.70, 0.010), 0.094, 0.100, 1.0, 1.10))
    add("Body", "Skin", "Head", prism(8, (0.0, 1.70, 0.004), (0.0, 1.78, 0.004), 0.100, 0.088, 1.0, 1.10))
    add("Body", "Skin", "Head", prism(8, (0.0, 1.78, 0.004), (0.0, 1.805, 0.004), 0.088, 0.0, 1.0, 1.10))
    # queixo
    add("Body", "Skin", "Head", frustum(0.0, 0.088, 1.548, 1.578, 0.034, 0.018, 0.040, 0.020))
    # nariz: ponte e ponta (a ponta: pirâmide para a frente)
    add("Body", "Skin", "Head", box_along((0.0, 1.700, 0.112), (0.0, 1.652, 0.128), 0.011, 0.010))
    add("Body", "Skin", "Head", prism(4, (0.0, 1.650, 0.118), (0.0, 1.643, 0.150), 0.019, 0.0))
    for s in (1.0, -1.0):                       # narinas
        add("Body", "SkinShade", "Head", frustum(0.009 * s, 0.129, 1.638, 1.644, 0.0042, 0.0042, 0.0036, 0.0036))
    for s in (1.0, -1.0):
        # olho: o branco, a íris e a pálpebra de cima
        add("Body", "EyeWhite", "Head", frustum(0.037 * s, 0.112, 1.680, 1.700, 0.017, 0.006, 0.017, 0.006))
        add("Body", "Iris", "Head", frustum(0.036 * s, 0.117, 1.683, 1.697, 0.0075, 0.003, 0.0075, 0.003))
        add("Body", "Skin", "Head", frustum(0.037 * s, 0.112, 1.699, 1.707, 0.019, 0.008, 0.018, 0.007))
        # sobrancelha
        add("Body", "Brow", "Head", frustum(0.040 * s, 0.114, 1.711, 1.720, 0.022, 0.006, 0.020, 0.005))
        # orelha: a aba (disco achatado), a concha (mais escura) e o lóbulo
        add("Body", "Skin", "Head", prism(6, (0.094 * s, 1.665, -0.004), (0.113 * s, 1.665, -0.010), 0.030, 0.027, 1.0, 0.62))
        add("Body", "SkinShade", "Head", prism(5, (0.109 * s, 1.667, -0.006), (0.117 * s, 1.667, -0.009), 0.016, 0.012, 1.0, 0.6))
        add("Body", "Skin", "Head", frustum(0.106 * s, -0.004, 1.626, 1.640, 0.006, 0.008, 0.008, 0.009))
    # boca: lábio de cima e de baixo
    add("Body", "Lips", "Head", frustum(0.0, 0.110, 1.601, 1.610, 0.021, 0.009, 0.018, 0.008))
    add("Body", "Lips", "Head", frustum(0.0, 0.108, 1.591, 1.601, 0.016, 0.009, 0.020, 0.009))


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


def build_primitive(builder, triangles, bone_names):
    positions, normals, joints = [], [], []
    for (a, b, c), bone in zip(triangles, bone_names):
        normal = np.cross(b - a, c - a)
        normal /= np.linalg.norm(normal)
        for vertex in (a, b, c):
            positions.append(vertex)
            normals.append(normal)
            joints.append([BONE_INDEX[bone], 0, 0, 0])
    count = len(positions)
    weights = np.zeros((count, 4), dtype=np.float32)
    weights[:, 0] = 1.0
    return {
        "POSITION": builder.add_accessor(np.array(positions, dtype=np.float32), FLOAT, "VEC3", ARRAY_BUFFER, True),
        "NORMAL": builder.add_accessor(np.array(normals, dtype=np.float32), FLOAT, "VEC3", ARRAY_BUFFER),
        "JOINTS_0": builder.add_accessor(np.array(joints, dtype=np.uint8), UNSIGNED_BYTE, "VEC4", ARRAY_BUFFER),
        "WEIGHTS_0": builder.add_accessor(weights, FLOAT, "VEC4", ARRAY_BUFFER),
    }


def build_gltf(detail="npc", body="m"):
    builder = GltfBuilder()
    parts = build_parts(detail, body)
    materials_used = dict(MATERIALS)
    if any(p[1] in MATERIALS_HERO for p in parts):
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
    for mesh_name in ("Body", "Hair", "Backpack"):
        primitives = []
        for material in material_names:
            triangles, bones = [], []
            for part_mesh, part_material, bone, part_triangles in parts:
                if part_mesh == mesh_name and part_material == material:
                    triangles += part_triangles
                    bones += [bone] * len(part_triangles)
            if not triangles:
                continue
            triangle_count += len(triangles)
            primitives.append({
                "attributes": build_primitive(builder, triangles, bones),
                "material": material_names.index(material),
            })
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
    return gltf, bytes(builder.binary), triangle_count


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
# O mesmo formato da malha realista de antes (generator/malha3d.js, NPC_MESH3D): por peça, as posições em metros nos EIXOS DO GERADOR
# (x = direita do personagem, y = frente, z = cima — aqui é x = esquerda, y = cima, z = frente), normais, índices e os pesos dos ossos
# (4 índices + 4 pesos em bytes: skin rígido, peso 255 no osso da peça), com o TIPO da peça na ficha (mat) e um tom (-3..3) por cima.

GEN_BONES = ["pelvis", "chest", "head", "uarm_R", "farm_R", "hand_R", "uarm_L", "farm_L", "hand_L", "thigh_R", "shin_R", "foot_R",
             "thigh_L", "shin_L", "foot_L"]
GEN_BONE = {"Root": "pelvis", "Hips": "pelvis", "Spine": "chest", "Chest": "chest", "Neck": "chest", "Head": "head"}
for _sd in ("L", "R"):
    GEN_BONE.update({f"UpperArm.{_sd}": f"uarm_{_sd}", f"LowerArm.{_sd}": f"farm_{_sd}", f"Hand.{_sd}": f"hand_{_sd}",
                     f"UpperLeg.{_sd}": f"thigh_{_sd}", f"LowerLeg.{_sd}": f"shin_{_sd}", f"Foot.{_sd}": f"foot_{_sd}"})
Q16 = 2.0 / 32767.0


def to_gen(p):
    return (-float(p[0]), float(p[2]), float(p[1]))


def game_kind(mesh, material, bone):
    """O tipo da peça na ficha do jogo (o que decide a cor pela paleta e pelas regras de roupa) e um tom a mais.
    'skin' pele (mão: luva; antebraço: manga comprida), 'shirt' a parte de cima, 'jeans' a de baixo (bermuda: canela de pele),
    'shoe' o calçado, 'eye' o olho (pintado pelo rosto do jogo), 'hair' o cabelo; 'm:<material>' = um material fixo da paleta."""
    part = bone.split(".")[0]
    if mesh == "Hair":
        return "hair", 0
    if mesh == "Backpack":
        return {"Backpack": ("m:bag", 0), "Bedroll": ("m:bag", 2), "Leather": ("m:strap", 0), "Accent": ("m:strap", -2)}[material]
    if material == "Skin":
        return ("jeans", 0) if part in ("UpperLeg", "LowerLeg") else ("skin", 0)
    if material == "SkinShade":
        return "skin", -1
    if material == "Jacket":
        if part == "LowerArm":
            return "skin", 0                     # (o antebraço: manga comprida ou pele, pela camisa da ficha)
        return "shirt", 0
    return {"Eyes": ("eye", 0), "Hair": ("m:brow", 0), "Brow": ("m:brow", 0), "EyeWhite": ("m:eyew", 0), "Iris": ("m:eye", 0),
            "Lips": ("m:mouth", 0), "Vest": ("shirt", -1), "Shirt": ("shirt", 2), "Shorts": ("jeans", 0), "Boots": ("shoe", 0),
            "Leather": ("jeans", -2), "Accent": ("m:metal", 0)}[material]


def game_entries(parts, meshes):
    """As peças (de `meshes`) agrupadas por (malha, material), no formato de entrada do NPC_MESH3D."""
    groups = {}
    for mesh, material, bone, tris in parts:
        if mesh not in meshes:
            continue
        groups.setdefault((mesh, material), []).append((bone, tris))
    out = []
    for (mesh, material), items in groups.items():
        kind, tone = game_kind(mesh, material, items[0][0])
        # (o antebraço de jaqueta tem outro tipo que o resto da jaqueta: separado por tipo)
        by_kind = {}
        for bone, tris in items:
            k = game_kind(mesh, material, bone)
            by_kind.setdefault(k, []).append((bone, tris))
        for (kind, tone), its in by_kind.items():
            pos, nrm, bw = [], [], []
            for bone, tris in its:
                bi = GEN_BONES.index(GEN_BONE[bone])
                for a, b, c in tris:
                    n = np.cross(b - a, c - a)
                    n = n / np.linalg.norm(n)
                    gn = to_gen(n)
                    for v in (a, b, c):
                        pos.extend(to_gen(v))
                        nrm.extend(gn)
                        bw.extend([bi, 0, 0, 0, 255, 0, 0, 0])
            nv = len(pos) // 3
            qp = np.clip(np.round(np.array(pos) / Q16), -32767, 32767).astype("<i2")
            qn = np.clip(np.round(np.array(nrm) * 127), -127, 127).astype("i1")
            out.append({
                "name": f"{mesh}_{material}_{kind.replace(':', '')}",
                "mat": kind, "tone": tone, "n": nv,
                "pos": base64.b64encode(qp.tobytes()).decode(),
                "nrm": base64.b64encode(qn.tobytes()).decode(),
                "idx": base64.b64encode(np.arange(nv, dtype="<u2").tobytes()).decode(),
                "bw": base64.b64encode(np.array(bw, dtype="u1").tobytes()).decode(),
            })
    return out


def game_joints():
    """As juntas com os nomes do MakeHuman (as que o encaixe do gerador lê), nos eixos do gerador."""
    J = {"Hips": "Hips", "Spine": "Spine", "Neck": "Neck", "Head": "Head"}
    out = {k: list(to_gen(BONE_WORLD[v])) for k, v in J.items()}
    for sd, mx in (("L", "Left"), ("R", "Right")):
        for mh, b in (("Arm", "UpperArm"), ("ForeArm", "LowerArm"), ("Hand", "Hand"), ("UpLeg", "UpperLeg"), ("Leg", "LowerLeg"), ("Foot", "Foot")):
            out[mx + mh] = list(to_gen(BONE_WORLD[f"{b}.{sd}"]))
    return out


def tri_count(parts, meshes):
    return sum(len(t) for m, _, _, t in parts if m in meshes)


def build_game_data():
    data = {"v": 1, "bones": GEN_BONES, "joints": {}, "lods": {}, "hairs": {}, "bags": {}, "tris": {}}
    for body in ("m", "f"):
        data["joints"][body] = game_joints()
    for detail in DETAILS:
        data["lods"][detail] = {}
        data["tris"][detail] = {}
        for body in ("m", "f"):
            parts = build_parts(detail, body)
            data["lods"][detail][body] = game_entries(parts, ("Body",))
            data["tris"][detail][body] = {"corpo": tri_count(parts, ("Body",)), "cabelo": tri_count(parts, ("Hair",)), "mochila": tri_count(parts, ("Backpack",))}
        parts = build_parts(detail, "m")
        data["hairs"][detail] = game_entries(parts, ("Hair",))
        data["bags"][detail] = game_entries(parts, ("Backpack",))
    return data


def write_game_js(path, data):
    t = data["tris"]
    hero = t["hero"]["m"]["corpo"] + t["hero"]["m"]["cabelo"]
    npc = t["npc"]["m"]["corpo"] + t["npc"]["m"]["cabelo"]
    head = ("// Gerado por tools/asset_baker/personagem_base/build_character.py --tudo — não editar à mão.\n"
            "// O modelo base dos personagens (o 'motor' novo): corpo, cabelo e mochila em peças low poly de face chapada, por nível de\n"
            f"// detalhe (hero = o jogador, {hero} triângulos de corpo + cabelo; npc = L0, {npc}; mid, far, tiny), masculino e feminino.\n"
            "// Lido por tools/asset_baker/generator/NpcGenMesh.js (G.lowBody). Eixos do gerador: x = direita, y = frente, z = cima.\n")
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + "const NPC_MESH_BASE = " + json.dumps(data, separators=(",", ":")) + ";\n")


if __name__ == "__main__":
    if "--tudo" in sys.argv:
        here = os.path.dirname(os.path.abspath(__file__))
        root = os.path.normpath(os.path.join(here, "..", "..", ".."))
        out_dir = os.path.join(root, "assets", "personagens")
        os.makedirs(out_dir, exist_ok=True)
        for detail, name in (("npc", "character_base.glb"), ("hero", "character_hero.glb")):
            gltf_json, gltf_binary, triangles = build_gltf(detail, "m")
            write_glb(os.path.join(out_dir, name), gltf_json, gltf_binary)
            print(f"{name}: {triangles} triangles, {len(BONES)} bones, {len(ANIMATIONS)} animations")
        data = build_game_data()
        write_game_js(os.path.join(root, "tools", "asset_baker", "generator", "modelo_base.js"), data)
        for d in DETAILS:
            print(d, {b: data["tris"][d][b] for b in ("m", "f")})
        hero = data["tris"]["hero"]["m"]["corpo"] + data["tris"]["hero"]["m"]["cabelo"]
        npc = data["tris"]["npc"]["m"]["corpo"] + data["tris"]["npc"]["m"]["cabelo"]
        print(f"jogador / NPC (corpo + cabelo): {hero} / {npc} = {hero / npc:.3f}")
    else:
        gltf_json, gltf_binary, triangles = build_gltf()
        write_glb(OUTPUT_FILE, gltf_json, gltf_binary)
        print(f"{OUTPUT_FILE}: {triangles} triangles, {len(BONES)} bones, {len(ANIMATIONS)} animations")
