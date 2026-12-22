# Bichos: os 25 da cartela do jogo do bicho (menos a cobra e o leão, que já existiam) e o rato. Mamíferos de frente, como o leão;
# aves, camelo e jacaré de perfil, que é como a silhueta deles se reconhece em tamanho pequeno.
import math
from iconlib import *
from icons import icon, gloss, ink, inkline, inkcurve

def both(p): return [p, flipx(p)]
def pair(p, color, **k): return [Part(q, color, **k) for q in both(p)]
def eyes(y=46, dx=13, r=4.6): return [ink(ellipse(50 - dx, y, r * 0.85, r)), ink(ellipse(50 + dx, y, r * 0.85, r)), gloss(50 - dx - 1, y - 1.6, 1.3, 1.3, 0, 0.9), gloss(50 + dx - 1, y - 1.6, 1.3, 1.3, 0, 0.9)]
def snout(y, w=5, d=5):
    """focinho: a linha do nariz e as duas curvas da boca."""
    return [inkline((50, y), (50, y + d), w=2.6), Layer(stroke(arc(50 - w, y + d, w, 10, 170), 2.6), INK), Layer(stroke(arc(50 + w, y + d, w, 10, 170), 2.6), INK)]
def nose(y, w=7, h=5, color=INK): return Layer(blob((50 - w, y - h * 0.6), (50, y - h), (50 + w, y - h * 0.6), (50, y + h)), color)
def flat(p, color): return Part(p, color, flat=True, sep=False, outline=False)
def eye(x, y, r=3): return [ink(circle(x, y, r)), gloss(x - r * 0.3, y - r * 0.35, r * 0.3, r * 0.3, 0, 0.9)]

# ---------------------------------------------------------------------------- aves e borboleta
@icon('🦤')                                                                    # (o avestruz da cartela: não há emoji de avestruz)
def ostrich():
    legs = [Part(capsule((46, 66), (42, 82), (46, 96), (54, 96), r=2.6), 'pink', shade=False, hl=False), Part(capsule((60, 66), (64, 82), (60, 96), (69, 96), r=2.6), 'pink', shade=False, hl=False)]
    tail = blob((70, 40), (84, 28), (96, 34), (92, 44), (98, 54), (86, 60), (72, 60))
    neck = capsule((36, 56), (28, 38), (32, 20), r=5)
    return [*legs, Part(tail, 'white', sh=3), Part(neck, 'pink', sh=2), Part(ellipse(56, 54, 27, 19), 'black', sh=5, lines=[curve((44, 50), (58, 60), (76, 54))], lc='#646c7a'),
            Part(poly((22, 12), (2, 18), (22, 23)), 'orange', sh=1.5), Part(circle(30, 15, 11), 'pink', sh=3), *eye(27, 13)]
@icon('🦅')
def eagle():
    wing = svg('M56 48 Q70 12 98 6 Q98 20 90 28 L96 32 Q92 44 82 46 L86 52 Q76 62 58 64 Z')
    tail = poly((56, 72), (80, 90), (68, 92), (62, 98), (44, 80))
    body = svg('M24 38 Q30 28 44 34 Q66 46 66 68 Q62 84 46 82 Q26 74 24 38 Z')
    return [Part(tail, 'white', sh=2), Part(flipx(wing, 44).transform(0.72, 0, 0, 0.9, 6, 4), 'brown', sh=3), Part(body, 'brown', sh=5), Part(wing, 'brown', sh=5, lines=[curve((70, 46), (80, 34), (90, 28)), curve((68, 56), (76, 52), (82, 46))], lw=2.2),
            Part(blob((18, 26), (28, 14), (42, 18), (48, 32), (42, 44), (28, 44)), 'white', sh=3), Part(svg('M22 24 Q4 24 4 40 Q12 36 24 36 Z'), 'yellow', sh=2), *eye(30, 26), inkline((22, 19), (33, 21), w=2.6),
            Part(U(cap(38, 82, 36, 94, 2.6), cap(48, 84, 48, 95, 2.6)), 'yellow', shade=False, hl=False)]
@icon('🐓')
def rooster():
    tail = U(*[stroke(curve((66, 58), (82, 36 - 8 * i + 12 * i), (92 + 2 * i, 22 + 18 * i)), 10) for i in range(3)])
    comb = U(circle(26, 12, 6), circle(35, 9, 6.5), circle(43, 15, 5.5))
    body = svg('M22 22 Q30 10 42 18 Q48 30 48 42 Q62 50 76 46 Q82 74 58 82 Q28 86 24 56 Q26 38 22 22 Z')
    return [Part(tail, 'green', sh=3), Part(U(cap(46, 80, 44, 95, 2.6), cap(58, 80, 60, 95, 2.6), cap(44, 95, 34, 95, 2.2), cap(60, 95, 50, 95, 2.2)), 'yellow', shade=False, hl=False),
            Part(comb, 'red', sh=2), Part(ellipse(24, 40, 5, 8), 'red', sh=2), Part(body, 'orange', sh=6), Part(poly((24, 22), (6, 28), (24, 33)), 'yellow', sh=1.5), *eye(33, 24),
            Part(svg('M42 56 Q58 50 70 58 Q66 74 50 72 Q42 68 42 56 Z'), 'red', sh=3)]
@icon('🦃')
def turkey():
    fan = [(a, 'brown' if i % 2 else 'orange') for i, a in enumerate(range(-90, 91, 30))]
    feathers = [Part(rot(ellipse(50, 26, 12, 24), a, 50, 60), c, sh=3) for a, c in fan]
    return [*feathers, Part(U(cap(42, 84, 40, 96, 2.8), cap(58, 84, 60, 96, 2.8)), 'yellow', shade=False, hl=False), Part(ellipse(50, 68, 24, 22), 'brown', sh=5), Part(U(circle(50, 38, 12), rrect(43, 40, 14, 20, 6)), 'blue', sh=3),
            Part(poly((43, 42), (57, 42), (50, 53)), 'yellow', sh=1.5), Part(cap(56, 47, 58, 62, 3.6), 'red', sh=1.5), *eye(45, 35, 2.6), *eye(55, 35, 2.6)]
@icon('🦚')
def peacock():
    out = []
    for r, rr in ((44, 11), (28, 9)):
        for a in range(-90, 91, 30 if r == 44 else 36):
            x, y = 50 + r * math.sin(math.radians(a)), 58 - r * math.cos(math.radians(a))
            out += [Part(U(circle(x, y, rr), cap(50, 62, x, y, 5)), 'leaf' if r == 44 else 'teal', sh=2)]
            out += [Layer(circle(x, y, rr * 0.62), '#f4b731'), Layer(circle(x, y, rr * 0.38), '#22509a')]
    body = svg('M42 40 Q42 26 50 26 Q58 26 58 40 L60 58 Q70 72 62 88 L38 88 Q30 72 40 58 Z')
    crest = U(*[U(stroke(polyline((50, 27), (50 + d, 14)), 2), circle(50 + d, 13, 2.8)) for d in (-7, 0, 7)])
    return [*out, Part(crest, 'blue', shade=False, hl=False), Part(body, 'blue', sh=5), Part(poly((45, 41), (55, 41), (50, 49)), 'yellow', sh=1), *eye(45.5, 36, 2.3), *eye(54.5, 36, 2.3),
            Part(U(cap(44, 88, 43, 96, 2.4), cap(56, 88, 57, 96, 2.4)), 'yellow', shade=False, hl=False)]
@icon('🦋')
def butterfly():
    up = svg('M48 48 Q40 10 12 8 Q-2 14 6 36 Q14 56 48 54 Z'); lo = svg('M48 52 Q16 54 14 74 Q16 94 32 90 Q46 82 49 58 Z')
    return [*pair(lo, 'orange', sh=4), *pair(up, 'blue', sh=5), *[flat(p, 'cyan') for p in both(ellipse(22, 28, 9, 11, -30))], *[flat(p, 'yellow') for p in both(ellipse(30, 74, 7, 8))],
            Layer(U(*[stroke(q, 3) for q in both(curve((48, 28), (42, 14), (34, 8)))]), INK), Part(capsule((50, 30), (50, 80), r=4.6), 'black', sh=2)]

# ---------------------------------------------------------------------------- mamíferos de frente
@icon('🫏')
def donkey():
    ear = svg('M36 34 Q12 20 16 2 Q34 2 44 28 Z')
    head = svg('M50 20 Q74 20 72 46 L68 74 Q68 96 50 96 Q32 96 32 74 L28 46 Q26 20 50 20 Z')
    return [*pair(ear, 'grey', sh=3), *[flat(p, 'pink') for p in both(svg('M35 28 Q22 20 21 8 Q32 10 39 26 Z'))], Part(head, 'grey', sh=5), Part(ellipse(50, 80, 20, 15), 'white', sh=4, outline=False),
            Part(blob((40, 26), (44, 8), (50, 14), (57, 7), (60, 26), (50, 36)), 'black', sh=2), *eyes(48, 13), ink(ellipse(43, 77, 2.6, 3.6)), ink(ellipse(57, 77, 2.6, 3.6)), Layer(stroke(arc(50, 84, 7, 20, 160, 4), 2.6), INK)]
@icon('🐎')
def horse():
    neck = svg('M96 98 L38 98 Q44 78 40 62 Q28 72 18 70 Q4 68 6 56 Q16 34 38 18 L42 4 L54 14 Q88 22 96 60 Z')
    mane = svg('M48 12 Q60 4 72 12 Q96 26 98 60 L98 96 L84 96 Q88 66 78 48 Q70 32 54 26 Z')
    return [Part(neck, 'wood', sh=7), Part(mane, 'hair', sh=4, lines=[curve((66, 20), (82, 36), (90, 60))], lc='#5a4a40'), *eye(41, 34, 4), ink(ellipse(14, 56, 2.4, 3.4)), inkcurve((10, 65), (20, 64), (26, 60), w=2.6)]
@icon('🐕')
def dog():
    ear = svg('M30 20 Q8 18 6 46 Q8 64 20 60 Q30 50 36 30 Z')
    return [Part(blob((50, 14), (76, 22), (82, 50), (74, 78), (50, 90), (26, 78), (18, 50), (24, 22)), 'sand', sh=6), *pair(ear, 'brown', sh=4), flat(ellipse(64, 44, 13, 15), 'brown'), Part(ellipse(50, 68, 20, 16), 'white', sh=3, outline=False),
            Part(svg('M44 76 L56 76 L56 90 Q50 98 44 90 Z'), 'pink', sh=2), *eyes(44, 14, 5), nose(60, 8, 5.5), *snout(64, 6, 5)]
@icon('🐈')
def cat():
    ear = poly((14, 6), (42, 24), (16, 46))
    wh = [Layer(stroke(q, 2), INK) for y in (62, 70) for q in both(polyline((26, y), (4, y - 4 + (y - 62))))]
    return [*pair(ear, 'orange', sh=3), *[flat(p, 'pink') for p in both(poly((20, 16), (34, 26), (20, 36)))], Part(ellipse(50, 56, 40, 35), 'orange', sh=6),
            *[Layer(q, '#b2541a') for q in (rrect(47, 22, 6, 16, 3), rrect(35, 25, 5, 12, 2.5, -8), rrect(60, 25, 5, 12, 2.5, 8))], Part(ellipse(50, 71, 16, 11), 'white', shade=False, hl=False, sep=False, outline=False),
            *[flat(ellipse(50 + d, 52, 8, 8.5), 'leaf') for d in (-17, 17)], *[ink(ellipse(50 + d, 52, 2.8, 7)) for d in (-17, 17)], nose(66, 5, 3.6, '#b03e6f'), *snout(68, 5, 3), *wh]
@icon('🐅')
def tiger():
    st = [poly((46, 14), (54, 14), (50, 34))] + both(poly((30, 18), (38, 15), (40, 32))) + both(poly((8, 46), (9, 54), (26, 52))) + both(poly((9, 62), (13, 70), (28, 62)))
    return [*pair(circle(20, 20, 13), 'orange', sh=3), *[flat(circle(x, 21, 6), 'white') for x in (20, 80)], Part(ellipse(50, 53, 43, 40), 'orange', sh=6), Layer(I(U(*st), ellipse(50, 53, 43, 40)), INK),
            *[flat(ellipse(50 + d, 72, 15, 12), 'white') for d in (-13, 13)], *eyes(46, 16, 5.4), nose(62, 8, 5.4, '#b03e6f'), *snout(66, 7, 5)]
@icon('🐻')
def bear():
    return [*pair(circle(20, 22, 14), 'brown', sh=3), *[flat(circle(x, 23, 7), 'wood') for x in (20, 80)], Part(ellipse(50, 54, 42, 40), 'brown', sh=6), Part(ellipse(50, 70, 20, 16), 'sand', sh=3, outline=False), *eyes(44, 16, 5), nose(62, 8, 5.4), *snout(66, 6, 5)]
@icon('🐇')
def rabbit():
    ear = ellipse(34, 26, 10, 27, -8)
    return [*pair(ear, 'white', sh=3), *[flat(p, 'pink') for p in both(ellipse(34, 26, 4.6, 19, -8))], Part(ellipse(50, 66, 33, 30), 'white', sh=6), Part(rrect(44.5, 79, 11, 11, 2), '#ffffff', shade=False, hl=False, lines=[polyline((50, 79), (50, 90))], lw=1.8),
            *eyes(60, 15, 5), nose(68, 5, 3.6, '#ec6aa0'), *snout(70, 6, 3)]
@icon('🐒')
def monkey():
    mask = U(circle(37, 44, 16), circle(63, 44, 16), ellipse(50, 66, 26, 20))
    return [*pair(circle(10, 50, 12), 'brown', sh=3), *[flat(circle(x, 50, 6), 'skin') for x in (11, 89)], Part(ellipse(50, 50, 38, 43), 'brown', sh=6), Part(mask, 'skin', sh=4, outline=False), *eyes(45, 12, 5),
            ink(ellipse(46, 59, 1.8, 2.4)), ink(ellipse(54, 59, 1.8, 2.4)), Layer(stroke(arc(50, 65, 14, 20, 160, 9), 3), INK)]
@icon('🐖')
def pig():
    return [*pair(poly((12, 10), (40, 20), (18, 42)), 'pink', sh=3), Part(ellipse(50, 54, 42, 39), 'pink', sh=6), Part(ellipse(50, 64, 18, 13), '#ffb1d1', sh=3), ink(ellipse(43, 64, 3, 4.6)), ink(ellipse(57, 64, 3, 4.6)), *eyes(43, 18, 4.8),
            Layer(stroke(arc(50, 78, 9, 20, 160, 5), 2.8), INK)]
@icon('🐘')
def elephant():
    ear = blob((30, 22), (10, 14), (0, 36), (6, 62), (22, 68), (34, 56))
    trunk = svg('M37 50 L63 50 Q62 74 62 82 Q62 96 76 90 Q78 100 64 100 Q46 100 44 82 Z')
    return [*pair(ear, 'grey', sh=5), *[flat(p, 'pink') for p in both(blob((26, 30), (12, 26), (8, 40), (14, 56), (26, 56)))], *pair(svg('M36 62 L28 84 Q38 82 44 66 Z'), 'paper', sh=1.5), Part(blob((50, 10), (72, 20), (76, 44), (64, 64), (36, 64), (24, 44), (28, 20)), 'grey', sh=5),
            Part(trunk, 'grey', sh=4, lines=[curve((42, 64), (52, 67), (62, 64)), curve((43, 75), (52, 78), (62, 75))], lw=2.2, sep=False, hl=False), *eyes(40, 14, 4.6)]
def bovine(color, muzzle, horn, big=False, patch=None, ring=False):
    h = svg('M32 26 Q4 26 4 2 Q14 14 38 12 Z') if big else svg('M34 22 Q18 20 20 6 Q28 12 40 14 Z')
    head = svg('M50 14 Q76 14 74 44 L68 72 Q68 94 50 94 Q32 94 32 72 L26 44 Q24 14 50 14 Z')
    out = [*pair(h, horn, sh=2), *pair(ellipse(15, 40, 14, 7.5, 14), color, sh=2), Part(head, color, sh=5)]
    if patch: out += [flat(I(q, erode(head, 0.6)), patch) for q in (ellipse(68, 34, 16, 20), ellipse(28, 20, 14, 10))]
    out += [Part(ellipse(50, 78, 22, 15), muzzle, sh=3), *eyes(46, 13, 4.8), ink(ellipse(42, 75, 3, 4)), ink(ellipse(58, 75, 3, 4))]
    return out + ([Part(stroke(arc(50, 82, 8, 10, 170, 9), 4), 'gold', shade=False, hl=False)] if ring else [Layer(stroke(arc(50, 82, 8, 20, 160, 4), 2.6), INK)])
@icon('🐂')
def bull(): return bovine('brown', 'sand', 'paper', big=True, ring=True)
@icon('🐄')
def cow(): return bovine('white', 'pink', 'sand', patch='black')
@icon('🐐')
def goat():
    horn = svg('M40 26 Q36 4 14 2 Q24 14 30 30 Z')
    head = svg('M50 20 Q72 20 70 46 L62 74 Q58 84 50 84 Q42 84 38 74 L30 46 Q28 20 50 20 Z')
    return [Part(svg('M42 76 L58 76 Q58 92 50 99 Q42 92 42 76 Z'), 'white_hair', sh=2), *pair(horn, 'sand', sh=2.5), *pair(ellipse(16, 44, 15, 6.5, -14), 'white', sh=2), Part(head, 'white', sh=5), flat(ellipse(50, 74, 10, 7), 'pink'), *eyes(46, 11, 4.8), nose(70, 5, 3.4), *snout(72, 4, 4)]
@icon('🐏')
def ram():
    wool = blob([(50 + (33 if i % 2 else 27) * math.cos(math.radians(a)), 34 + (30 if i % 2 else 24) * math.sin(math.radians(a))) for i, a in enumerate(range(0, 360, 20))])
    horn = stroke(curve((32, 28), (14, 22), (6, 42), (16, 60), (28, 52), (22, 42)), 10)
    head = svg('M50 28 Q70 28 68 52 L62 80 Q58 94 50 94 Q42 94 38 80 L32 52 Q30 28 50 28 Z')
    return [Part(wool, 'white', sh=5), Part(head, 'sand', sh=5), *pair(horn, 'brass', sh=3), *eyes(54, 10, 4.6), nose(80, 6, 4), *snout(83, 4, 3)]
@icon('🦌')
def deer():
    ant = U(stroke(curve((40, 30), (26, 20), (20, 2)), 5.4), stroke(polyline((25, 17), (8, 12)), 4.6), stroke(polyline((32, 24), (36, 6)), 4.6))
    head = svg('M50 26 Q72 26 70 50 L62 80 Q58 94 50 94 Q42 94 38 80 L30 50 Q28 26 50 26 Z')
    return [*pair(ant, 'wood', sh=1.6, hl=False), *pair(ellipse(17, 44, 14, 7, 16), '#c98246', sh=2), Part(head, '#c98246', sh=5), flat(ellipse(50, 80, 11, 11), 'paper'), *eyes(52, 12, 5), nose(76, 7, 5), *snout(80, 4, 4)]
@icon('🐀')
def rat():
    body = svg('M4 70 Q20 48 40 46 Q72 34 84 60 Q88 82 70 84 L26 84 Q8 82 4 70 Z')
    return [Part(stroke(curve((76, 78), (94, 80), (96, 60), (84, 44), (90, 28)), 4.6), 'pink', shade=False, hl=False), Part(circle(42, 40, 12), 'grey', sh=2), flat(circle(42, 40, 6), 'pink'), Part(body, 'grey', sh=6), Part(circle(6, 69, 4.6), 'pink', sh=1),
            Part(U(cap(30, 84, 24, 88, 3), cap(64, 84, 58, 88, 3)), 'pink', shade=False, hl=False), *eye(25, 62, 3.8), Layer(U(stroke(polyline((16, 72), (32, 70)), 1.8), stroke(polyline((16, 75), (31, 78)), 1.8)), INK)]

# ---------------------------------------------------------------------------- perfil
@icon('🐫')
def camel():
    legs = [Part(rrect(x, 62, 8, 34, 3), 'sand', sh=2) for x in (36, 48, 72, 84)]
    body = svg('M34 58 Q36 44 44 42 Q50 16 60 38 Q64 44 68 38 Q78 16 86 44 Q96 52 92 70 L38 72 Q32 70 34 58 Z')
    neck = svg('M36 68 Q14 72 16 46 L18 34 Q4 38 3 28 Q6 18 20 16 L24 10 L28 18 Q32 26 28 44 Q28 54 40 50 Z')
    return [*legs, Part(stroke(curve((92, 56), (98, 64), (97, 76)), 4), 'brown', shade=False, hl=False), Part(U(body, neck), 'sand', sh=6), *eye(20, 24, 2.8), inkcurve((4, 31), (11, 32), w=2.2)]
@icon('🐊')
def alligator():
    body = svg('M2 56 Q4 46 20 48 L34 44 Q38 32 48 40 Q70 36 80 48 Q90 54 98 40 Q100 70 78 76 L30 76 Q4 78 2 68 Z')
    spikes = U(*[poly((50 + 9 * i, 43 + 1.4 * i), (55 + 9 * i, 31 + 2 * i), (60 + 9 * i, 45 + 1.4 * i)) for i in range(4)])
    teeth = U(*[poly((7 + 7 * i, 61), (12 + 7 * i, 61), (9.5 + 7 * i, 68)) for i in range(4)])
    return [Part(spikes, 'green', sh=2), Part(U(rrect(34, 70, 12, 18, 4), rrect(66, 70, 12, 18, 4)), 'green', sh=2), Part(body, 'leaf', sh=6), inkline((3, 61), (36, 60), w=2.6), Layer(teeth, '#ffffff'), Part(circle(42, 41, 6), 'yellow', sh=1.5), ink(ellipse(42, 41, 1.8, 4)), ink(circle(8, 52, 2))]
@icon('🪶')
def feather():
    v = rot(svg('M50 2 Q74 24 68 56 Q64 74 52 80 L48 80 Q34 72 32 54 Q28 24 50 2 Z'), 38)
    return [Part(rot(cap(50, 70, 50, 99, 2.6), 38), 'paper', shade=False, hl=False), Part(v, 'cyan', sh=5, lines=[rot(polyline((50, 16), (50, 80)), 38), *[rot(q, 38) for y in (36, 50, 64) for q in both(polyline((50, y + 8), (66, y - 6)))]], lw=2.2)]
