# O submundo: cadeia, justiça, morro, golpes, bicho e imprensa — e os sinais que a janela Organização e os menus usam.
import math
from iconlib import *
from icons import icon, gloss, ink, inkline, inkcurve, wheel
from ic_faces import head, e_closed, m_smile, m_flat
from ic_hands import SK
from ic_objects import phone
from ic_people import SKIN

HEART = 'M50 92 C20 70 6 52 6 34 C6 18 18 8 31 8 C40 8 46 13 50 20 C54 13 60 8 69 8 C82 8 94 18 94 34 C94 52 80 70 50 92 Z'
def flat(p, color): return Part(p, color, flat=True, sep=False, outline=False)
def rows(x0, x1, ys): return [polyline((x0, y), (x1 if i < len(ys) - 1 else (x0 + x1) / 2 + 4, y)) for i, y in enumerate(ys)]

# ---------------------------------------------------------------------------- rostos, gente e gestos
@icon('🧐')
def monocle():
    return [head(), inkline((24, 34), (40, 30), w=4.4), inkline((58, 26), (76, 26), w=4.4), ink(ellipse(35, 46, 4.7, 6)), Layer(circle(66, 46, 12), alpha('#e6fbff', 0.8)), Layer(stroke(circle(66, 46, 13), 4), '#7a5514'), ink(ellipse(66, 46, 4.7, 6)),
            Layer(stroke(curve((78, 52), (84, 70), (76, 88)), 2.4), '#7a5514'), *m_flat(72, 11)]
@icon('🤑')
def money_face():
    bill = rrect(38, 66, 24, 32, 3)
    s = [Layer(U(stroke(curve((cx + 7, 37), (cx, 33), (cx - 6, 38), (cx + 6, 47), (cx, 52), (cx - 7, 48)), 3.8), stroke(polyline((cx, 28), (cx, 57)), 3)), '#1c5a22') for cx in (32, 68)]
    return [head(), *s, Part(ellipse(50, 67, 23, 8), '#5a1820', flat=True, sep=False, outline=False), Part(bill, 'cash', sh=3), Layer(circle(50, 83, 6), '#ade191')]
@icon('😌')
def relieved():
    return [head(), *[Layer(stroke(arc(50 + d, 28, 8, 200, 340, 5), 3.6), INK) for d in (-16, 16)], *e_closed(48), *m_smile(68, 15, 7)]
@icon('👻')
def ghost():
    b = svg('M12 94 L12 46 Q14 6 50 6 Q86 6 88 46 L88 94 L75 82 L62 95 L50 82 L38 95 L25 82 Z')
    return [Part(b, 'white', sh=7), ink(ellipse(36, 42, 6, 9)), ink(ellipse(64, 42, 6, 9)), ink(ellipse(50, 62, 7, 9))]
@icon('🧍')
def standing():
    return [Part(U(rrect(37, 54, 12, 42, 5), rrect(51, 54, 12, 42, 5)), 'denim', sh=3), Part(U(rrect(33, 28, 34, 36, 10), cap(29, 36, 26, 60, 5.4), cap(71, 36, 74, 60, 5.4)), 'orange', sh=4), Part(circle(26, 65, 5), SKIN, sh=1), Part(circle(74, 65, 5), SKIN, sh=1),
            Part(circle(50, 15, 12), SKIN, sh=3), flat(I(circle(50, 15, 12), rrect(36, 2, 28, 9)), 'hair')]
@icon('🤲')
def open_hands():
    h = U(rrect(10, 52, 36, 38, 12), *[cap(15 + 9 * i, 58, 10 + 9.6 * i, 24 - 4 * (i in (1, 2)), 4.8) for i in range(4)], cap(42, 72, 46, 48, 5))
    gaps = [Layer(stroke(q, 2), INK) for i in range(3) for q in (lambda g: (g, flipx(g)))(polyline((19.5 + 9 * i, 56), (15.4 + 9.5 * i, 32)))]
    return [Part(q, SK, sh=5) for q in (h, flipx(h))] + gaps + [Part(rrect(12, 86, 32, 12, 4), 'blue', sh=2), Part(rrect(56, 86, 32, 12, 4), 'blue', sh=2)]
@icon('✍')
def writing():
    pen = rot(U(rrect(45, 2, 10, 58, 3)), 38, 50, 60); tip = rot(poly((45, 60), (55, 60), (50, 74)), 38, 50, 60)
    hand = U(rrect(42, 52, 46, 34, 14), cap(52, 58, 42, 60, 7), cap(54, 72, 40, 72, 7))
    return [Layer(stroke(curve((6, 92), (20, 86), (28, 95), (42, 90)), 3.6), '#93bdf3'), Part(tip, 'steel', sh=1), Part(hand, SK, sh=5), Part(pen, 'red', sh=2.5), Part(cap(50, 60, 60, 48, 6.4), SK, sh=2), Part(rrect(80, 56, 18, 30, 4), 'blue', sh=2)]
@icon('👎')
def thumbs_down():
    fist = rrect(26, 10, 52, 44, 12); thumb = U(cap(40, 48, 46, 86, 9), rrect(26, 38, 26, 16, 8))
    return [Part(thumb, SK, sh=4), Part(fist, SK, sh=6, lines=[polyline((52, 20), (78, 20)), polyline((52, 31), (78, 31)), polyline((52, 43), (78, 43))], lw=2.2), Part(rrect(10, 8, 18, 46, 4), 'blue', sh=3)]

# ---------------------------------------------------------------------------- lugares e veículos
@icon('🏢')
def office():
    w = U(*[rrect(24 + 15 * j, 14 + 14 * i, 9, 8, 1) for i in range(5) for j in range(4)])
    return [Part(rrect(16, 4, 68, 94, 3), 'blue', sh=6), Layer(w, '#ffe08a'), Part(rrect(40, 82, 20, 16, 1), 'glass', sh=2)]
@icon('🏚')
def derelict():
    body = poly((14, 46), (86, 46), (82, 96), (18, 96)); roof = poly((4, 50), (44, 12), (56, 16), (96, 52), (74, 48), (62, 54), (40, 47), (24, 53))
    return [Part(body, 'grey', sh=5, lines=[curve((66, 54), (72, 66), (66, 78), (72, 92))], lw=2.2), Part(roof, 'brown', sh=4), Part(rrect(42, 66, 18, 30, 1), 'black', sh=2), Part(rrect(24, 60, 13, 14, 1), 'black', sh=1), Part(U(rot(rrect(19, 64, 24, 5), 24, 31, 66), rot(rrect(38, 76, 26, 6), -20, 51, 79)), 'wood', sh=1)]
def truck(box, cab, long=False):
    b = rrect(2, 20 if long else 24, 62, 52 if long else 46, 4)
    c = svg('M64 34 L82 34 Q88 34 92 46 L98 56 L98 74 L64 74 Z')
    return [Part(rrect(4, 68, 92, 9, 2), 'iron', sh=2), Part(c, cab, sh=4), Part(svg('M72 40 L81 40 L88 54 L72 54 Z'), 'glass', sep=False, sh=1), Part(b, box, sh=5, lines=[polyline((22, 26), (22, 66)), polyline((43, 26), (43, 66))] if long else [], lw=2.2), *wheel(18, 80, 10), *(wheel(41, 80, 10) if long else []), *wheel(81, 80, 10)]
@icon('🚚')
def delivery_truck(): return [*truck('white', 'orange'), flat(rrect(3, 50, 60, 7), 'orange')]
@icon('🚛')
def lorry(): return truck('green', 'red', True)
@icon('🚐')
def van():
    b = svg('M4 36 Q4 26 14 26 L64 26 Q72 26 78 36 L88 50 Q97 52 97 62 L97 72 Q97 77 92 77 L8 77 Q4 77 4 72 Z')
    return [Part(b, 'grey', sh=6, lines=[polyline((50, 52), (50, 76)), polyline((6, 58), (94, 58))], lw=2.2), Part(U(rrect(11, 33, 16, 15, 2), rrect(31, 33, 16, 15, 2), svg('M52 33 L64 33 Q68 33 72 39 L78 48 L52 48 Z')), 'glass', sep=False, outline=False, sh=2), *wheel(24, 79, 10.5), *wheel(77, 79, 10.5), flat(ellipse(93, 61, 3, 4), 'yellow')]
@icon('🚢')
def ship():
    boxes = [Part(rrect(12 + 17 * i, 44 - (12 if i == 1 else 0), 16, 14 + (12 if i == 1 else 0), 1), c, sh=2) for i, c in enumerate(('red', 'blue', 'green'))]
    water = svg('M0 86 Q12 79 25 86 Q38 92 50 86 Q62 79 75 86 Q88 92 100 86 L100 100 L0 100 Z')
    return [Part(rrect(76, 8, 9, 18, 2), 'red', sh=2), *boxes, Part(rrect(66, 24, 24, 34, 3), 'white', sh=3, lines=[polyline((70, 34), (86, 34))], lw=4, lc='#4f98b0'), Part(svg('M2 56 L98 56 Q96 78 84 90 L18 90 Q6 78 2 56 Z'), 'navy', sh=5, lines=[polyline((4, 66), (96, 66))], lw=4, lc='#e2453d'), Part(water, 'water', sh=3)]
@icon('🕳')
def hole():
    return [Part(blob((4, 58), (22, 34), (52, 30), (82, 36), (97, 58), (80, 80), (48, 86), (18, 80)), 'sand', sh=6), Part(ellipse(50, 59, 34, 17), 'black', shade=False, hl=False), ink(ellipse(52, 63, 29, 12)), Part(circle(14, 86, 5), 'sand', sh=1), Part(circle(88, 84, 6), 'sand', sh=1)]
@icon('🌳')
def tree():
    return [Part(svg('M42 98 L45 60 L55 60 L58 98 Z'), 'wood', sh=3), Part(U(circle(50, 26, 24), circle(27, 44, 22), circle(73, 44, 22), circle(50, 52, 22)), 'leaf', sh=8, lines=[arc(38, 40, 9, 180, 300), arc(64, 34, 9, 180, 300)], lw=2.6, lc='#2f6e2c')]
@icon('🧱')
def bricks():
    out = [Part(rrect(3, 14, 94, 74, 3), 'white', shade=False, hl=False)]
    for i in range(4):
        y = 17 + 17.5 * i
        for x, w in (((6, 27), (36, 28), (67, 27)) if i % 2 == 0 else ((6, 12), (21, 28), (52, 27), (82, 12))): out.append(Part(rrect(x, y, w, 14.5, 2), 'ginger', sh=2.4, sep=False, outline=False))
    return out
@icon('🗿')
def moai():
    h = svg('M28 98 L30 74 L22 60 Q24 48 22 34 Q24 4 52 4 Q80 4 80 34 L78 98 Z')
    return [Part(h, 'grey', sh=7), Part(svg('M24 32 Q38 26 50 33 Q64 26 78 32 L77 41 L56 42 L58 62 L38 62 L44 42 L24 41 Z'), 'grey', sh=3, outline=False), ink(rrect(29, 43, 11, 6, 2)), ink(rrect(62, 43, 11, 6, 2)), inkline((36, 75), (62, 75), w=4)]

# ---------------------------------------------------------------------------- objetos
@icon('🧹')
def broom():
    a = lambda p: rot(p, 36)
    return [Part(a(cap(50, -6, 50, 60, 3.4)), 'wood', sh=2), Part(a(svg('M40 60 L60 60 L72 100 Q50 106 28 100 Z')), 'yellow', sh=5, lines=[a(polyline((46, 72), (41, 98))), a(polyline((54, 72), (59, 98)))], lw=2.2), Part(a(rrect(38, 56, 24, 9, 2)), 'red', sh=2)]
@icon('🧵')
def thread():
    return [Part(rrect(30, 20, 40, 62, 2), 'blue', sh=5, lines=[polyline((28, 32 + 11 * i), (72, 26 + 11 * i)) for i in range(5)], lw=2.4, lc='#22509a'), Part(rrect(20, 8, 60, 14, 5), 'wood', sh=3), Part(rrect(20, 80, 60, 14, 5), 'wood', sh=3), Layer(stroke(curve((70, 66), (86, 62), (90, 78), (96, 92)), 3), '#93bdf3')]
@icon('🍲')
def stew():
    st = Layer(U(*[stroke(curve((x, 26), (x + 5, 18), (x - 3, 11), (x + 3, 3)), 3.6) for x in (34, 52, 70)]), alpha('#ffffff', 0.85))
    return [Part(U(rrect(0, 48, 18, 10, 4), rrect(82, 48, 18, 10, 4)), 'iron', sh=2), Part(svg('M10 44 L90 44 L86 80 Q84 92 70 92 L30 92 Q16 92 14 80 Z'), 'iron', sh=6), Part(ellipse(50, 44, 42, 13), 'orange', sh=3), Part(circle(34, 43, 6), 'red', sh=1), Part(circle(54, 47, 6), 'leaf', sh=1), Part(circle(68, 41, 5), 'yellow', sh=1), st]
@icon('🕊')
def dove():
    w = svg('M44 52 Q42 16 74 4 Q92 24 78 54 Q64 68 44 52 Z')
    b = svg('M6 40 Q12 26 26 30 Q36 36 42 48 Q66 50 96 66 L88 72 L94 80 Q70 80 54 80 Q24 78 20 50 Z')
    return [Part(b, 'white', sh=5), Part(w, 'white', sh=5, lines=[curve((62, 48), (72, 36), (76, 18)), curve((52, 44), (58, 30), (64, 16))], lw=2.2, lc='#a9b1bd'), ink(circle(20, 38, 3)), Part(poly((9, 38), (-1, 46), (13, 48)), 'orange', sh=1), Part(U(cap(8, 58, 3, 80, 1.8), ellipse(12, 66, 7, 3.4, 20), ellipse(-1, 73, 7, 3.4, -30), ellipse(9, 79, 7, 3.4, 20)), 'leaf', shade=False, hl=False)]
@icon('☎')
def telephone():
    base = svg('M22 48 L78 48 L92 82 Q92 92 84 92 L16 92 Q8 92 8 82 Z')
    hs = svg('M4 40 Q4 14 50 14 Q96 14 96 40 L96 46 Q96 50 92 50 L76 50 Q72 50 72 44 L72 36 Q50 30 28 36 L28 44 Q28 50 24 50 L8 50 Q4 50 4 46 Z')
    return [Part(base, 'red', sh=5), Part(circle(50, 68, 17), 'white', sh=3), ink(U(*[circle(50 + 11 * math.cos(math.radians(a)), 68 + 11 * math.sin(math.radians(a)), 2.4) for a in range(0, 360, 45)])), Part(circle(50, 68, 5), 'red', sh=1), Part(hs, 'red', sh=4)]
@icon('🔒')
def lock():
    return [Part(D(U(circle(50, 34, 26), rrect(24, 34, 52, 24)), U(circle(50, 34, 15), rrect(35, 34, 30, 26))), 'steel', sh=3), Part(rrect(14, 46, 72, 50, 8), 'gold', sh=6), ink(U(circle(50, 66, 7), poly((47, 66), (53, 66), (56, 84), (44, 84))))]
@icon('📜')
def scroll():
    return [Part(rrect(22, 10, 58, 78, 2), 'paper', sh=4, lines=rows(34, 68, (30, 42, 54, 66)), lw=2.8, lc='#8a7650'), Part(rrect(12, 4, 76, 15, 7.5), 'paper', sh=4), Part(rrect(12, 81, 76, 15, 7.5), 'paper', sh=4), Part(circle(68, 76, 8), 'red', sh=2)]
@icon('🎭')
def masks():
    m = lambda dx, dy: svg('M%g %g q26 8 52 0 q4 38 -10 50 q-16 12 -32 0 q-14 -12 -10 -50 Z' % (dx, dy))
    def ft(x, y, sad):
        mouth = D(ellipse(x, y + 26, 13, 11), rrect(x - 20, y + 10, 40, 16)) if not sad else D(ellipse(x, y + 36, 12, 11), rrect(x - 20, y + 36, 40, 20))
        return [ink(ellipse(x - 11, y + 14, 5, 3.6, -14 if sad else 0)), ink(ellipse(x + 11, y + 14, 5, 3.6, 14 if sad else 0)), ink(mouth)]
    return [Part(m(44, 34), 'blue', sh=5), *ft(70, 38, True), Part(m(4, 6), 'gold', sh=5), *ft(30, 10, False)]
@icon('🎰')
def slot():
    r = [Part(rrect(17 + 18.5 * i, 38, 16, 26, 2), 'white', sh=2) for i in range(3)]
    sev = Layer(U(*[stroke(polyline((21 + 18.5 * i, 45), (29 + 18.5 * i, 45), (24.5 + 18.5 * i, 58)), 3.6) for i in range(3)]), '#c3202a')
    return [Part(cap(86, 60, 92, 28, 3), 'steel', sh=1), Part(circle(92, 24, 7), 'red', sh=2), Part(svg('M8 32 Q8 6 44 6 Q80 6 80 32 Z'), 'gold', sh=4), Part(rrect(6, 28, 78, 68, 6), 'red', sh=6), Layer(circle(44, 18, 6), '#ffffff'), *r, sev, Part(rrect(20, 76, 50, 11, 3), 'iron', sh=2), Part(U(circle(38, 82, 5), circle(50, 82, 5)), 'gold', sh=1)]
def sword(deg, guard='gold', y0=2, L_=66, w=5):
    a = lambda p: rot(p, deg)
    return [Part(a(poly((50 - w, y0 + 10), (50, y0), (50 + w, y0 + 10), (50 + w, y0 + L_), (50 - w, y0 + L_))), 'steel', sh=2.4, lines=[a(polyline((50, y0 + 10), (50, y0 + L_)))], lw=1.8, lc='#87909d'), Part(a(rrect(47 - 1, y0 + L_, 8, 22, 3)), 'brown', sh=2), Part(a(rrect(34, y0 + L_ - 3, 32, 8, 4)), guard, sh=2), Part(a(circle(50, y0 + L_ + 25, 5)), guard, sh=1)]
@icon('🗡')
def dagger(): return sword(45, 'gold', 4, 60, 7)
@icon('⚔')
def crossed_swords(): return sword(45) + sword(-45)
@icon('🍊')
def orange():
    return [Part(circle(50, 56, 40), 'orange', sh=8), Layer(U(*[circle(x, y, 1.6) for x, y in ((38, 62), (52, 72), (64, 60), (48, 50), (34, 76), (66, 78))]), '#b2541a'), Part(cap(50, 20, 52, 8, 2.8), 'brown', shade=False, hl=False), Part(svg('M52 18 Q62 0 88 8 Q80 26 52 18 Z'), 'leaf', sh=3), gloss(34, 40, 8, 5, -35, 0.45)]
def ticket_shape(x, y, w, h, r=7): return D(rrect(x, y, w, h, 4), circle(x, y + h / 2, r), circle(x + w, y + h / 2, r))
@icon('🎟')
def admission():
    a = lambda p, d: rot(p, d)
    return [Part(a(ticket_shape(8, 18, 84, 40), 12), 'orange', sh=4), Part(a(ticket_shape(6, 42, 86, 42), -10), 'red', sh=4, lines=[a(polyline((28, 46), (28, 80)), -10)], lw=2.4), Layer(a(scale(svg('M50 0 L62 36 L100 36 L70 58 L81 94 L50 72 L19 94 L30 58 L0 36 L38 36 Z'), 0.24, 0.24, 60, 66), -10).transform(1, 0, 0, 1, 2, 0), '#ffe28c')]
@icon('🎫')
def ticket():
    return [Part(ticket_shape(3, 24, 94, 54, 8), 'paper', sh=5), flat(I(rrect(4, 24, 22, 54), ticket_shape(4, 25, 92, 52, 9)), 'green'), Layer(U(*[rrect(28, 29 + 9 * i, 2.6, 5) for i in range(5)]), INK), Layer(U(rrect(38, 36, 44, 6, 2), rrect(38, 48, 34, 5, 2), rrect(38, 60, 24, 5, 2)), '#8a7650')]
@icon('🧅')
def onion():
    b = svg('M50 14 Q54 30 72 38 Q94 50 86 72 Q76 90 50 90 Q24 90 14 72 Q6 50 28 38 Q46 30 50 14 Z')
    return [Part(U(stroke(curve((50, 20), (46, 10), (38, 2)), 4.6), stroke(curve((50, 20), (54, 9), (62, 3)), 4.6)), 'leaf', shade=False, hl=False), Part(U(*[cap(50, 88, 42 + 8 * i, 97, 1.4) for i in range(3)]), 'sand', shade=False, hl=False), Part(b, 'purple', sh=6, lines=[curve((48, 28), (30, 52), (40, 86)), curve((52, 28), (70, 52), (60, 86)), curve((50, 30), (50, 60), (50, 88))], lw=2.4, lc='#c4a6f5')]
@icon('📲')
def phone_in():
    return [*[_moved(p, 14, 0) for p in phone()], Part(poly((50, 50), (26, 26), (26, 41), (0, 41), (0, 59), (26, 59), (26, 74)), 'green', sh=3)]
def _moved(p, dx, dy): p.shape = move(p.shape, dx, dy); p.lines = [('line', move(l[1], dx, dy), l[2]) if isinstance(l, tuple) else move(l, dx, dy) for l in getattr(p, 'lines', [])]; return p
@icon('📐')
def set_square():
    t = D(poly((8, 6), (94, 92), (8, 92)), poly((26, 48), (54, 76), (26, 76)))
    return [Part(t, 'cyan', sh=5, lines=[polyline((8, 22 + 11 * i), (15 if i % 2 else 19, 22 + 11 * i)) for i in range(6)], lw=2.2)]
@icon('🖼')
def painting():
    pic = rrect(18, 24, 64, 52)
    return [Part(rrect(4, 10, 92, 80, 4), 'gold', sh=5), Part(pic, 'glass', sh=1), flat(I(poly((18, 76), (38, 44), (54, 66), (66, 52), (86, 76)), pic), 'leaf'), flat(circle(67, 37, 7), 'yellow'), flat(rrect(18, 68, 64, 8), 'blue')]
@icon('📎')
def paperclip():
    c = svg('M36 34 L36 70 Q36 84 50 84 Q64 84 64 70 L64 24 Q64 6 45 6 Q26 6 26 24 L26 72 Q26 96 50 96 Q74 96 74 72 L74 34')
    return [Part(rot(stroke(c, 6.4), 32), 'steel', sh=1.8, hl=False)]
@icon('🎴')
def flower_card():
    card = rrect(18, 3, 64, 94, 6); inn = rrect(25, 10, 50, 80, 2)
    return [Part(card, 'white', sh=4), flat(inn, 'red'), Layer(circle(57, 32, 15), '#f1e8d2'), flat(I(ellipse(44, 92, 40, 34), inn), 'black'), inkline((36, 64), (40, 46), w=2.6), ink(ellipse(42, 45, 6, 3, -40))]
@icon('🔬')
def microscope():
    a = lambda p: rot(p, -28, 44, 40)
    return [Part(stroke(arc(46, 54, 30, -50, 75), 9), 'steel', sh=2), Part(rrect(14, 84, 70, 12, 5), 'navy', sh=3), Part(rrect(18, 68, 38, 7, 3), 'iron', sh=1.5), Part(a(rrect(39, 46, 10, 16, 2)), 'steel', sh=2), Part(a(rrect(34, 14, 20, 36, 4)), 'blue', sh=4), Part(a(rrect(37, 2, 14, 14, 3)), 'iron', sh=2)]
@icon('🥂')
def toast():
    def g(x, d):
        a = lambda p: rot(p, d, x, 50)
        bowl = svg('M%g 10 L%g 10 Q%g 54 %g 54 Q%g 54 %g 10 Z' % (x - 13, x + 13, x + 14, x, x - 14, x - 13))
        return [Part(a(U(rrect(x - 2.4, 50, 4.8, 36, 1), rrect(x - 13, 84, 26, 6, 3))), 'glass', sh=1), Part(a(bowl), 'glass', sh=3), flat(a(I(erode(bowl, 2.6), rrect(x - 20, 24, 40, 40))), 'gold')]
    sp = Layer(U(*[stroke(polyline(p, q), 3.4) for p, q in (((50, 10), (50, 0)), ((40, 9), (35, 1)), ((60, 9), (65, 1)))]), '#ffe28c')
    return [*g(28, 14), *g(72, -14), sp]
@icon('🧸')
def teddy():
    c = 'wood'
    return [Part(U(circle(28, 14, 10), circle(72, 14, 10)), c, sh=2), Part(U(ellipse(16, 58, 11, 14, 24), ellipse(84, 58, 11, 14, -24)), c, sh=3), Part(ellipse(50, 70, 26, 25), c, sh=5), flat(ellipse(50, 72, 14, 15), 'sand'), Part(circle(28, 88, 12), c, sh=3), Part(circle(72, 88, 12), c, sh=3), flat(U(circle(28, 88, 6), circle(72, 88, 6)), 'sand'), Part(ellipse(50, 32, 29, 25), c, sh=5), flat(ellipse(50, 40, 12, 9), 'sand'), ink(circle(38, 28, 3.6)), ink(circle(62, 28, 3.6)), ink(ellipse(50, 36, 4.6, 3.2)), inkline((50, 38), (50, 44), w=2.2)]
def pencil(deg=42, cx=62, cy=54):
    a = lambda p: rot(p, deg, cx, cy)
    return [Part(a(rrect(cx - 6, cy - 34, 12, 46, 1)), 'yellow', sh=2.4), Part(a(rrect(cx - 6, cy - 42, 12, 9, 3)), 'pink', sh=1.5), Part(a(poly((cx - 6, cy + 12), (cx + 6, cy + 12), (cx, cy + 28))), 'sand', sh=1), ink(a(poly((cx - 2.6, cy + 21), (cx + 2.6, cy + 21), (cx, cy + 28))))]
@icon('📝')
def memo():
    return [Part(rrect(10, 8, 66, 86, 4), 'white', sh=5, lines=rows(20, 64, (24, 38, 52, 66)), lw=3, lc='#87909d'), *pencil()]
@icon('🗒')
def notepad():
    return [Part(rrect(14, 12, 72, 84, 4), 'yellow', sh=5, lines=rows(26, 74, (38, 52, 66, 80)), lw=3, lc='#9a7412'), flat(rrect(15, 13, 70, 13, 3), 'red'), Part(U(*[rrect(24 + 14.5 * i, 3, 6, 18, 3) for i in range(4)]), 'steel', sh=1)]
@icon('🗂')
def dividers():
    f = lambda x, y, tx: U(rrect(x, y, 78, 56, 4), rrect(tx, y - 9, 26, 16, 4))
    return [Part(f(18, 20, 64), 'red', sh=3), Part(f(11, 30, 36), 'blue', sh=3), Part(f(4, 40, 8), 'gold', sh=5)]
@icon('📂')
def open_folder():
    return [Part(U(rrect(8, 22, 76, 66, 5), rrect(8, 12, 34, 20, 5)), 'brass', sh=4), Part(rrect(18, 26, 58, 40, 2), 'white', sh=2, lines=[polyline((26, 35), (66, 35))], lw=2.6, lc='#87909d'), Part(poly((22, 44), (99, 44), (84, 90), (6, 90)), 'gold', sh=5)]
@icon('💱')
def exchange():
    S = Layer(U(stroke(curve((37, 22), (28, 17), (21, 24), (35, 33), (28, 41), (19, 36)), 4.4), stroke(polyline((28, 13), (28, 45)), 3)), '#7a5514')
    E = Layer(U(stroke(arc(74, 72, 11, 50, 310), 4.4), stroke(polyline((58, 69), (74, 69)), 3), stroke(polyline((58, 76), (72, 76)), 3)), '#1c5a22')
    a1 = U(stroke(arc(50, 50, 40, -72, -14), 7), poly((78, 40), (101, 40), (89, 56))); a2 = rot(a1, 180)
    return [Part(a1, 'blue', sh=2), Part(a2, 'blue', sh=2), Part(circle(28, 29, 23), 'gold', sh=4), S, Part(circle(72, 72, 23), 'cash', sh=4), E]
@icon('🎙')
def studio_mic():
    return [Part(stroke(svg('M22 44 Q22 74 50 74 Q78 74 78 44'), 7), 'iron', sh=2), Part(U(rrect(46, 72, 8, 20), rrect(26, 88, 48, 9, 4)), 'iron', sh=2), Part(rrect(32, 4, 36, 60, 18), 'steel', sh=5, lines=[polyline((34, y), (66, y)) for y in (20, 29, 38)], lw=2.4), flat(rrect(32.5, 44, 35, 6), 'red')]
@icon('🎤')
def mic():
    a = lambda p: rot(p, 42)
    return [Part(a(poly((40, 40), (60, 40), (55, 98), (45, 98))), 'black', sh=3), Part(a(circle(50, 22, 21)), 'steel', sh=5, lines=[a(polyline((30, 16), (70, 16))), a(polyline((30, 28), (70, 28))), a(polyline((43, 2), (43, 42))), a(polyline((57, 2), (57, 42)))], lw=2, lc='#5a616c'), Part(a(rrect(35, 37, 30, 9, 3)), 'red', sh=2)]
@icon('🎛')
def knobs():
    out = [Part(rrect(5, 8, 90, 84, 8), 'iron', sh=5)]
    for i, (x, y) in enumerate(((28, 32), (72, 32), (28, 68), (72, 68))):
        d = math.radians((-140, -60, -20, -110)[i])
        out += [Part(circle(x, y, 14), ('red', 'steel', 'gold', 'blue')[i], sh=3), inkline((x, y), (x + 11 * math.cos(d), y + 11 * math.sin(d)), w=3.6)]
    return out
@icon('📼')
def vhs():
    return [Part(rrect(3, 18, 94, 64, 5), 'black', sh=5), Part(rrect(12, 25, 76, 14, 2), 'white', sh=2, sep=False, lines=[polyline((17, 32), (62, 32))], lw=2.6, lc='#e2453d'), Part(rrect(22, 46, 56, 24, 4), 'glass', sh=2), Part(circle(36, 58, 9), 'white', sh=2), Part(circle(64, 58, 9), 'white', sh=2), ink(circle(36, 58, 3.4)), ink(circle(64, 58, 3.4))]
@icon('🏀')
def basketball():
    return [Part(circle(50, 50, 44), 'orange', sh=8, lines=[polyline((50, 4), (50, 96)), polyline((4, 50), (96, 50)), curve((20, 14), (34, 50), (20, 86)), curve((80, 14), (66, 50), (80, 86))], lw=3.2)]

# ---------------------------------------------------------------------------- sinais
@icon('💔')
def broken_heart():
    h = svg(HEART); z = poly((50, -5), (50, 20), (41, 36), (57, 50), (44, 66), (50, 100), (120, 100), (120, -5))
    return [Part(rot(D(h, z), -5, 50, 92).transform(1, 0, 0, 1, -1, 0), 'red', sh=5), Part(rot(I(h, z), 7, 50, 92).transform(1, 0, 0, 1, 2, 0), 'red', sh=5)]
@icon('🖤')
def black_heart(): return [Part(svg(HEART), 'black', sh=8), gloss(28, 30, 9, 6, -35, 0.4)]
@icon('💭')
def thought():
    c = U(circle(30, 38, 22), circle(56, 26, 23), circle(76, 42, 20), circle(56, 54, 20), circle(34, 52, 16))
    return [Part(c, 'white', sh=6), Part(circle(28, 80, 8), 'white', sh=2), Part(circle(13, 93, 5), 'white', sh=1)]
@icon('🗨')
def speech():
    return [Part(U(ellipse(50, 44, 46, 36), poly((58, 70), (88, 96), (80, 58))), 'white', sh=6, lines=[polyline((26, 36), (74, 36)), polyline((26, 50), (60, 50))], lw=4.6, lc='#6a717c')]
@icon('🔀')
def shuffle():
    def arr(y0, y1): return U(stroke(curve((8, y0), (24, y0), (50, 50), (68, y1), (76, y1)), 9), poly((72, y1 - 15), (97, y1), (72, y1 + 15)))
    return [Part(arr(74, 26), 'blue', sh=3), Part(arr(26, 74), 'orange', sh=3)]
@icon('❚')
def bar(): return [Part(rrect(30, 8, 40, 84, 6), 'white', sh=6)]
@icon('🌈')
def rainbow():
    out, cy = [], 78
    for r, c in ((46, 'red'), (38, 'orange'), (30, 'yellow'), (22, 'green'), (14, 'blue')): out.append(Part(I(D(circle(50, cy, r), circle(50, cy, r - 8.4 if r > 14 else 6)), rrect(0, 0, 100, cy)), c, flat=True, sep=False))
    cl = lambda x: U(circle(x - 9, cy + 4, 9), circle(x + 9, cy + 4, 9), circle(x, cy - 3, 11), rrect(x - 12, cy + 2, 24, 11, 5))
    return [*out, Part(cl(16), 'white', sh=3), Part(cl(84), 'white', sh=3)]
@icon('➕')
def plus(): return [Part(U(rrect(38, 8, 24, 84, 4), rrect(8, 38, 84, 24, 4)), 'green', sh=5)]
@icon('➖')
def minus(): return [Part(rrect(8, 38, 84, 24, 4), 'red', sh=5)]
