// ============================================================================
// RoadNet — the street network as a GRAPH (RoadPlan): lanes, manoeuvres and routes. Right-hand traffic.
//
// LANES come from the cross-section the road atlas gives each street (RoadAtlas.profile): lanes(e, fwd), from the middle of the street to
// the kerb, each with `o`, the metres from the axis of the street to the middle of the lane, to the right of who drives in it.
//
// Route: the line (a list of points) a car follows, planned junction by junction: along the block, moving over to the lane the next
// manoeuvre starts from; across the junction, a straight line or an arc from lane to lane. The manoeuvres come from the ARMS of
// the node (RoadPlan: arms, at any angle): straight on / right / left by the angle between the way in and the way out.
//   straight on   stays in its lane
//   right         from the lane by the kerb (the bus lane too: whoever turns right may enter it for the last metres) to the one by the kerb
//   left          from the innermost lane to the innermost lane
//   needle        leaves and joins the expressway by its outermost lane
//   roundabout    (inter.round) enters to the right, goes round counter-clockwise and leaves by the arm it wants (or back where it came from):
//                 from the lane by the kerb on the outer lane of the ring, from the others on the inner one
//   return        (inter.uturn) straight on, or a U through the opening of the median, from the innermost lane to the one by the kerb
//   dead end      (inter.head) round its disc and back
// ============================================================================

const RoadNet = {
    DIRS: [{ dx: 0, dz: 1 }, { dx: 0, dz: -1 }, { dx: 1, dz: 0 }, { dx: -1, dz: 0 }],

    // Pernas FECHADAS (bloqueio de rua): (cruzamento, perna de saída). Nenhuma rota nova sai por uma perna fechada (carros que já
    // estavam nela só vão até a barreira). `d` = a direção da saída (vale a perna mais alinhada com ela) ou a própria perna.
    closed: new Set(),
    armOf(inter, d) { let best = null, bd = -2; for (const a of inter.arms) { const c = a.dx * d.dx + a.dz * d.dz; if (c > bd) { bd = c; best = a; } } return best; },
    legKey(inter, d) { const a = d.e ? d : this.armOf(inter, d); return inter.id + ':' + (a ? a.idx : -1); },
    setClosed(inter, d, on) { const k = this.legKey(inter, d); if (on) this.closed.add(k); else this.closed.delete(k); },
    isClosed(inter, d) { return this.closed.size > 0 && this.closed.has(this.legKey(inter, d)); },

    right(d) { return { dx: d.dz, dz: -d.dx }; },
    left(d) { return { dx: -d.dz, dz: d.dx }; },

    // ------------------------------------------------------------------ lanes
    // The lanes of a street for who drives along it from a to b (fwd) or from b to a: [{ o, w, bus }], from the middle to the kerb.
    lanes(e, fwd) { const own = fwd ? e.sec.fwd : e.sec.back; return own.length ? own : this._wrongWay(e.sec); },
    // (against the traffic of a one-way street — the police after somebody, who runs from a shoot-out: the same lanes, seen from the other end)
    _wrongWay(sec) { return sec.against || (sec.against = (sec.fwd.length ? sec.fwd : sec.back).map((l) => ({ ...l, o: -l.o })).reverse()); },
    // The ones a driver may use along the block: the cars, all but the bus lane; the buses, the one by the kerb.
    open(e, fwd, bus = false) {
        const L = this.lanes(e, fwd);
        if (bus) return [L[L.length - 1]];
        if (!L.some((l) => l.bus)) return L;
        const key = fwd ? 'carsFwd' : 'carsBack';
        return e.sec[key] || (e.sec[key] = L.filter((l) => !l.bus));
    },
    // Metres from the axis to the lane by the kerb (of the ones open to the driver).
    lane(e, fwd = e.oneway >= 0, bus = false) { const L = this.open(e, fwd, bus); return L[L.length - 1].o; },
    // Where a car may be left standing along a street: [{ r, w, way }], r = metres from the axis to the middle of the car (to the right of a -> b),
    // w = the width it has there, way = 1 when it faces a -> b. The parking strips of the section and the shoulders of the country roads; the hill
    // and dirt roads have neither: beside the carriageway (on a dirt road half on the verge: at -0.1 it stood flush with the lane, and who passed
    // on a bend scraped it). Nowhere else (CTB, art. 181): expressways, needles, viaducts, bridges, avenues.
    BESIDE: { fav: 0.8, serra: 0.8, dirt: 0.25 },
    stands(e) {
        const key = 'stands_' + e.cls;
        if (e.sec[key]) return e.sec[key];
        const strips = e.sec.strips.filter((s) => s.kind === 'parking' || (s.kind === 'shoulder' && s.w > 2 && !e.express)), beside = this.BESIDE[e.cls];
        const L = strips.length || beside === undefined ? strips.map((s) => ({ r: (s.r0 + s.r1) / 2, w: s.w })) : [1, -1].map((k) => ({ r: k * (e.w / 2 + beside), w: 2 }));
        return (e.sec[key] = L.map((s) => ({ ...s, way: e.oneway || Math.sign(s.r) })));
    },
    // Metres from the axis to a point, to the right of who drives by it.
    offset(e, fwd, x, z) { const q = RoadPlan.project(e, x, z), k = fwd ? 1 : -1; return ((x - q.x) * q.tz - (z - q.z) * q.tx) * k; },
    // Point at s u from the start of the street and `o` to the right of who drives, and the way of the traffic there (on a bend, the mean of
    // its two sides: the lanes keep their width).
    place(e, fwd, s, o) {
        const k = fwd ? 1 : -1, p = RoadPlan.at(e, s), a = RoadPlan.at(e, s - 0.5), b = RoadPlan.at(e, s + 0.5);
        let dx = (a.tx + b.tx) * k, dz = (a.tz + b.tz) * k;
        const l = hypot(dx, dz) || 1;
        dx /= l; dz /= l;
        return { x: p.x + dz * o, z: p.z - dx * o, dx, dz };
    },
    // How far to its left and to its right a car may go on a street, in metres from the axis: its own side where something splits the two
    // ways, the whole width where only paint does.
    span(e) { return [e.sec.mid ? e.sec.mid.w / 2 : -e.w / 2, e.w / 2]; },

    // Ponto do trecho da perna `a` a `t` u do nó, com a direção PARA FORA do nó: { x, z, dx, dz }.
    armPoint(inter, a, t, out = {}) {
        const e = a.e, fromA = e.a === inter;
        RoadPlan.at(e, fromA ? t : e.len - t, out);
        out.dx = fromA ? out.tx : -out.tx; out.dz = fromA ? out.tz : -out.tz;
        return out;
    },
    // The lane at `o` of who LEAVES the node by the arm | of who ARRIVES by it, at t u from the node.
    outLane(inter, a, t, o) { const p = this.armPoint(inter, a, t); return { x: p.x + p.dz * o, z: p.z - p.dx * o, dx: p.dx, dz: p.dz }; },
    inLane(inter, a, t, o) { const p = this.armPoint(inter, a, t); return { x: p.x - p.dz * o, z: p.z + p.dx * o, dx: -p.dx, dz: -p.dz }; },
    // The corner of the kerbs between two arms, on the left (side 1) or on the right (-1) of who arrives by `a` and leaves by `b`: how many u
    // from the node it is along each of them, [on a, on b]. Found along the kerbs, so that streets with a bend next to the junction are right.
    corner(inter, a, b, side) {
        const far = (p, q, k) => {
            const end = Math.min(p.e.len / 2, 40);
            for (let t = 0.5; t < end; t += 0.5) { const o = this.outLane(inter, p, t, p.hw * k); if (RoadPlan.project(q.e, o.x, o.z).d > q.hw) return t; }
            return end;
        };
        return [far(a, b, side), far(b, a, -side)];
    },

    // ------------------------------------------------------------------ manoeuvres
    // Manobra de chegar pela perna `inA` e sair pela `outA`: 'straight' | 'right' | 'left' | 'uturn'.
    classify(inter, inA, outA) { return inA === outA ? 'uturn' : Junctions.turn(inter, inA, outA); },
    // The lanes a manoeuvre goes from and to: [o in, o out]; o0 = the one the driver is in.
    _pair(inter, inA, outA, turn, o0, bus) {
        const into = inA.e.b === inter, away = outA.e.a === inter, I = this.open(inA.e, into, bus), O = this.open(outA.e, away, bus), last = (L) => L[L.length - 1].o;
        const near = (L, o) => L.reduce((best, l) => (Math.abs(l.o - o) < Math.abs(best - o) ? l.o : best), L[0].o);
        if (turn === 'right') return [last(this.lanes(inA.e, into)), last(O)];
        if (inter.round) { const o = turn === 'straight' ? near(I, o0) : I[0].o; return [o, o === last(I) ? last(O) : O[0].o]; }
        if (turn === 'left') return [this.open(inA.e, into)[0].o, O[0].o];
        if (turn === 'uturn') return [this.open(inA.e, into)[0].o, last(this.lanes(outA.e, away))];      // (the widest U there is: over the bus lane, too)
        if (inA.e.cls === 'ramp') return [last(I), last(O)];
        const o = near(I, o0);
        return [o, near(O, o)];
    },

    // Plano de uma manobra: pontos [entrada ... saída], as direções na entrada (dIn) e na saída (dOut), a perna de saída, as faixas (oIn, oOut) e
    // a que distância do nó ela começa (reach). Guardado na perna: a mesma manobra, pelas mesmas faixas, é sempre a mesma linha (só para ler).
    plan(inter, inA, outA, turn, o0 = 0, bus = false) {
        const [oIn, oOut] = this._pair(inter, inA, outA, turn, o0, bus), key = outA.idx + ':' + oIn + ':' + oOut + (bus ? 'b' : ''), plans = inA.plans || (inA.plans = new Map());
        let P = plans.get(key);
        if (!P) plans.set(key, P = Object.assign(this._plan(inter, inA, outA, turn, oIn, oOut, bus), { arm: outA, oIn, oOut }));
        return P;
    },
    _plan(inter, inA, outA, turn, oIn, oOut, bus) {
        if (inter.round) { const R = inter.round, side = oIn === this.lane(inA.e, inA.e.b === inter) || turn === 'right' ? 1 : -1; return this._planRound(inter, inA, outA, { cx: R.cx, cz: R.cz, R: R.R, path: (R.R + R.r) / 2 + side * (R.R - R.r) * 0.2, most: 62 }, oIn, oOut); }
        if (inA === outA && inter.arms.length === 1) { const R = Math.max(RoadPlan.headOf(inter), inA.hw + 1); return this._planRound(inter, inA, outA, { cx: inter.x, cz: inter.z, R, path: R - 1.9, most: 50 }, oIn, oOut); }
        if (turn === 'uturn') return this._planUturn(inter, inA, oIn, oOut);
        return this._across(inter, inA, outA, turn, oIn, oOut, bus ? 1.7 : 1.4);
    },

    // ACROSS A JUNCTION: straight on along the lane of the way in, the widest arc that fits, straight on along the lane of the way out. The arc
    // stays `clear` u away from the corner of the kerbs it goes round (measured to the middle of the car) and, on a left turn, out of the half
    // of a two-way street that belongs to the others: it starts and ends in the junction, not before it. On a narrow one it starts as early as
    // the arc needs. Where the two lanes do not meet (the street goes on a bit to the side), an S.
    _across(inter, inA, outA, turn, oIn, oOut, clear) {
        const straight = turn === 'straight', want = straight ? 30 : 7, room = [inA.e.len / 2 - 0.5, outA.e.len / 2 - 0.5];
        const lanes = (i, o) => [this.inLane(inter, inA, Math.min(i, room[0]), oIn), this.outLane(inter, outA, Math.min(o, room[1]), oOut)];
        const reach = [inA.cut + 0.5, outA.cut + 0.5], [E0, X0] = lanes(...reach), det = E0.dx * X0.dz - E0.dz * X0.dx;
        let best = null;
        if (Math.abs(det) > 0.03) {
            const side = det > 0 ? 1 : -1, corner = this.corner(inter, inA, outA, side), kerb = [inA.hw + side * oIn, outA.hw + side * oOut];
            const nose = (a, t) => (turn === 'left' && a.e.sec.mid ? Math.max(t, Junctions.nose(inter, a)) : t), from = [nose(inA, corner[0]), nose(outA, corner[1])];
            // (the half of a two-way street that belongs to the others: how much of the way before the junction the left turn takes, at most)
            const both = [inA, outA].map((a) => turn === 'left' && !a.e.oneway);
            for (const more of [0.5, 2, 4, 6, 9]) {
                const i = from[0] + (both[0] ? Math.min(more, 3) : more), o = from[1] + (both[1] ? Math.min(more, 3) : more), [E, X] = lanes(i, o), w = this._arc(E, X, kerb, clear, straight ? 60 : 25);
                if (w && (!best || w.R > best.R + 0.4)) best = { ...w, reach: Math.min(i, room[0]) };
                if (best && best.R > want) break;
            }
        }
        const [E, X] = best ? [best.E, best.X] : [E0, X0], ways = { dIn: { dx: E.dx, dz: E.dz }, dOut: { dx: X.dx, dz: X.dz }, exit: X };
        return best ? { pts: best.pts, reach: best.reach, ...ways } : { pts: this._bend(E, X), reach: Math.min(reach[0], room[0]), ...ways };
    },
    // The way from E to X ({ x, z, dx, dz }) by the arc that touches both lanes: { pts, R, E, X }; null when one lane does not lead to the
    // other. kerb: from each lane to its kerb inside the turn.
    _arc(E, X, kerb, clear, most) {
        const det = E.dx * X.dz - E.dz * X.dx, c = E.dx * X.dx + E.dz * X.dz, wx = X.x - E.x, wz = X.z - E.z, phi = Math.atan2(det, c), tan = Math.tan(Math.abs(phi) / 2);
        const s = (wx * X.dz - wz * X.dx) / det, u = (E.dx * wz - E.dz * wx) / det;      // (from E, and back from X, to where the lanes meet)
        if (Math.abs(det) < 0.02 || s < 0.3 || u < 0.3) return null;
        const T = Math.min(s, u, tan * Math.min(most, this._widest(kerb[0], kerb[1], c, clear))), R = T / tan, k = Math.sign(phi);
        const ax = E.x + E.dx * (s - T), az = E.z + E.dz * (s - T), cx = ax - E.dz * k * R, cz = az + E.dx * k * R, pts = [{ x: E.x, z: E.z }];      // (where the arc starts; its centre)
        const add = (x, z) => { const l = pts[pts.length - 1]; if (hypot(x - l.x, z - l.z) > 0.05) pts.push({ x, z }); };
        for (let i = 0, N = Math.max(2, Math.min(12, Math.ceil(R * Math.abs(phi) / 1.3))); i <= N; i++) {
            const g = phi * i / N, cs = Math.cos(g), sn = Math.sin(g), rx = ax - cx, rz = az - cz;
            add(cx + rx * cs - rz * sn, cz + rx * sn + rz * cs);
        }
        add(X.x, X.z);
        return { pts, R, E, X };
    },
    // Radius of the widest arc between two lanes that passes `clear` u or more from the corner of the kerbs inside the turn. a, b: from each lane
    // to its kerb on that side; c: cosine of the angle of the turn; the corner is round (1 u of radius, the least there is).
    // (centre of the arc at R u from both lanes, centre of the corner at a + 1 and b + 1: the distance between them has to be R - 1 - clear)
    _widest(a, b, c, clear) {
        const p = a + 1, q = b + 1, D = 1 + clear, H = p + q - D * (1 + c), J = p * p + q * q - 2 * c * p * q - (1 - c * c) * D * D;
        return Math.max(3.4, (H + Math.sqrt(Math.max(0, H * H - J))) / (1 - c));
    },
    // The way from E to X where the street goes straight on, or moves a bit to the side: a line, or an S.
    _bend(E, X) {
        const wx = X.x - E.x, wz = X.z - E.z, h = hypot(wx, wz) * 0.4, pts = [{ x: E.x, z: E.z }];
        if (Math.abs(wx * E.dz - wz * E.dx) > 0.15 || Math.abs(E.dx * X.dz - E.dz * X.dx) > 0.03) for (let i = 1; i < 8; i++) {
            const t = i / 8, m = 1 - t, a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t;
            pts.push({ x: a * E.x + b * (E.x + E.dx * h) + c * (X.x - X.dx * h) + d * X.x, z: a * E.z + b * (E.z + E.dz * h) + c * (X.z - X.dz * h) + d * X.z });
        }
        pts.push({ x: X.x, z: X.z });
        return pts;
    },

    // RETORNO: o "U" pelo vão do canteiro, pela esquerda: da faixa de dentro (o1) à do meio-fio do outro lado (o2).
    _planUturn(inter, inA, o1, o2) {
        const d = { dx: -inA.dx, dz: -inA.dz }, c = 2, r = this.right(d), rad = (o1 + o2) / 2, mid = o1 - rad, back = Math.max(0, rad + 1.4 - inter.uturn.gap / 2);      // (back: clear of the tip of the median ahead)
        const at = (o, s) => ({ x: inter.x + r.dx * o + d.dx * (s - back), z: inter.z + r.dz * o + d.dz * (s - back) }), pts = [at(o1, -c)];
        for (let k = 0; k <= 10; k++) { const a = Math.PI * k / 10; pts.push(at(mid + rad * Math.cos(a), rad * Math.sin(a))); }
        const X = Object.assign(at(-o2, -c), { dx: -d.dx, dz: -d.dz });
        pts.push({ x: X.x, z: X.z });
        return { pts, dIn: d, dOut: { dx: X.dx, dz: X.dz }, exit: X, reach: c + back };
    },

    // ROTATÓRIA (mão direita: anti-horário visto de cima) e a praça no fim de uma rua sem saída. ring: { cx, cz, R (a borda do disco), path (o
    // raio por onde se anda), most (o maior ângulo, em graus, entre a faixa e o anel) }. Entrada E na faixa, na borda do disco; Bézier até o anel, arco anti-horário e Bézier até a saída X na faixa da
    // perna de saída. Os pontos onde se entra/sai do anel são os primeiros em que a curva é só "para a direita" e suave (≤ most graus): com o disco
    // deslocado (cabeceira sem perna oeste), a faixa que passa rente a ele quase não desvia. th1 = ângulo da entrada no anel (quem vem antes
    // dele, no anel, tem a preferência).
    _planRound(inter, inA, outA, ring, oIn, oOut) {
        const C = { x: ring.cx, z: ring.cz }, rr = ring.path, Re = ring.R + 1, TAU = Math.PI * 2;
        // the lane at Re u from the centre: { x, z, dx, dz (the way of the traffic), t (u from the node along the street) }
        const edge = (lane) => { let t = Re, p = lane(t); for (let k = 0; k < 4; k++) { t += Re - hypot(p.x - C.x, p.z - C.z); p = lane(t); } p.t = t; return p; };
        const E = edge((t) => this.inLane(inter, inA, t, oIn)), X = edge((t) => this.outLane(inter, outA, t, oOut));
        const d = { dx: E.dx, dz: E.dz }, dOut = { dx: X.dx, dz: X.dz }, rD = this.right(d), rO = this.right(dOut);
        const P = (t) => ({ x: C.x + rr * Math.cos(t), z: C.z + rr * Math.sin(t) }), T = (t) => ({ dx: -Math.sin(t), dz: Math.cos(t) });
        const ang = (u, v) => Math.atan2(u.dx * v.dz - u.dz * v.dx, u.dx * v.dx + u.dz * v.dz);          // giro de u para v (+ = esquerda)
        const MAXA = ring.most * Math.PI / 180;
        const psi = Math.atan2(E.z - C.z, E.x - C.x), phi = Math.atan2(X.z - C.z, X.x - C.x);
        let a1 = 0.5, a2 = 0.5;
        for (let a = 0.12; a < 2.2; a += 0.035) {                                                       // entrada: à direita da faixa, adiante, giro ≤ most
            const p = P(psi + a), lat = (p.x - E.x) * rD.dx + (p.z - E.z) * rD.dz, fwd = (p.x - E.x) * d.dx + (p.z - E.z) * d.dz, g = -ang(d, T(psi + a));
            if (lat >= -0.05 && fwd > 1.5 && g >= -0.05 && g <= MAXA) { a1 = a; break; }
        }
        for (let a = 0.12; a < 2.2; a += 0.035) {                                                       // saída: o mesmo, de trás para a frente
            const p = P(phi - a), lat = (p.x - X.x) * rO.dx + (p.z - X.z) * rO.dz, fwd = (X.x - p.x) * dOut.dx + (X.z - p.z) * dOut.dz, g = -ang(T(phi - a), dOut);
            if (lat >= -0.05 && fwd > 1.5 && g >= -0.05 && g <= MAXA) { a2 = a; break; }
        }
        let nominal = phi - psi; nominal -= Math.floor(nominal / TAU) * TAU; if (nominal < 1e-3) nominal = TAU;
        let th1 = psi + a1, sweep = nominal - a1 - a2;
        if (sweep < 0) { th1 += sweep / 2; sweep = 0; }                                                // direita curta: sai logo onde entrou
        const th2 = th1 + sweep;
        // Bézier quadrática com o controle onde a reta da faixa encontra a tangente do anel
        const ctrl = (A, dA, B, dB) => {
            const det = dA.dx * dB.dz - dA.dz * dB.dx, wx = B.x - A.x, wz = B.z - A.z;
            if (Math.abs(det) < 1e-3) return { x: (A.x + B.x) / 2, z: (A.z + B.z) / 2 };
            const t = Math.max(0, Math.min(hypot(wx, wz), (wx * dB.dz - wz * dB.dx) / det));
            return { x: A.x + dA.dx * t, z: A.z + dA.dz * t };
        };
        const pts = [{ x: E.x, z: E.z }], push = (p) => { const l = pts[pts.length - 1]; if (hypot(p.x - l.x, p.z - l.z) > 0.05) pts.push(p); };
        const bez = (A, Q, B) => { for (let n = 1; n <= 6; n++) { const t = n / 6, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t; push({ x: a * A.x + b * Q.x + c * B.x, z: a * A.z + b * Q.z + c * B.z }); } };
        const P1 = P(th1), P2 = P(th2);
        bez(E, ctrl(E, d, P1, T(th1)), P1);
        const n = Math.ceil(sweep / 0.17);
        for (let k = 1; k <= n; k++) push(P(th1 + sweep * k / n));
        bez(P2, ctrl(P2, T(th2), X, dOut), X);
        const ex = pts[pts.length - 1];
        return { pts, dIn: d, dOut, exit: { x: ex.x, z: ex.z, dx: dOut.dx, dz: dOut.dz }, th1, round: true, reach: E.t };
    },

    // Manobras possíveis (com pesos) a partir de um cruzamento, chegando pela perna `inA`: cada perna de saída (não fechada) vira
    // reta/direita/esquerda pelo ângulo, e o peso da manobra é dividido entre as pernas dela. Rotatória: também dá a volta; retorno:
    // reto ou "U"; rua sem saída: a volta na praça do fim. Caminho (trilha estreita do interior): o trânsito não entra — é do jogador, das
    // motos e de quem anda a pé (só se não houver outra saída).
    // rules (padrão): as regras de circulação (RioTraffic: mão única, conversões proibidas) — a viatura em perseguição passa sem elas
    // (contramão liberada). Se nenhuma saída legal estiver aberta (rua fechada por bloqueio), vale qualquer uma.
    // o0, bus: a faixa em que o carro está, e se é ônibus.
    weights(inter) { return inter.uturn ? this.W_UTURN : inter.round ? this.W_ROUND : inter.arms.length === 1 ? this.W_HEAD : this.W_CROSS; },
    options(inter, inA, rules = true, o0 = 0, bus = false) {
        const W = this.weights(inter), count = {};
        let cand = [];
        for (const a of inter.arms) {
            const turn = this.classify(inter, inA, a);
            if (!W[turn] || this.isClosed(inter, a)) continue;
            cand.push({ turn, a });
        }
        if (rules && typeof RioTraffic !== 'undefined') { const legal = cand.filter((c) => RioTraffic.allowed(inter, inA, c.a, c.turn)); if (legal.length) cand = legal; }
        if (cand.some((c) => c.a.e.cls !== 'trail')) cand = cand.filter((c) => c.a.e.cls !== 'trail');
        for (const c of cand) count[c.turn] = (count[c.turn] || 0) + 1;
        return cand.map((c) => ({ turn: c.turn, w: W[c.turn] / count[c.turn], plan: this.plan(inter, inA, c.a, c.turn, o0, bus) }));
    },

    // The way along a street from s0 to s1 (u from its start), out of the lane at o0 and into the one at o1: the bends of the street and the
    // points of the lane change. The change is over `clear` u before s1 (on a short block, as early as it fits).
    along(e, fwd, s0, s1, o0, o1, clear, push) {
        const k = fwd ? 1 : -1, len = (s1 - s0) * k, T = [], move = Math.abs(o1 - o0);
        if (len < 1) return;
        for (const c of e.cum) { const t = (c - s0) * k; if (t > 0.3 && t < len - 0.3) T.push(t); }
        const free = len - Math.min(clear, len * 0.3), a = Math.max(0, free - Math.max(14, move * 7)) * 0.3, b = Math.min(free, a + Math.max(14, move * 7));      // (cedo: sobra rua para esperar a vaga)
        if (move > 0.05) for (let i = 0; i <= 6; i++) T.push(a + (b - a) * i / 6);
        T.sort((p, q) => p - q);
        let last = 0;
        for (const t of T) {
            if (t - last < 0.3 || len - t < 0.3) continue;
            const w = Math.max(0, Math.min(1, (t - a) / (b - a)));
            push(this.place(e, fwd, s0 + k * t, move > 0.05 ? o0 + (o1 - o0) * w * w * (3 - 2 * w) : o0));
            last = t;
        }
    },

    // ------------------------------------------------------------------ places
    // The lane that goes by (x, z) in the direction (hx, hz): { e, fwd (drives from a to b), s, o, point (middle of the lane), d, err } or null.
    // tol = the farthest the middle of the lane may be. Near a junction the next street is better (the one with 4 u or more left); a street
    // against its traffic, worse; the bus lane, too.
    locate(x, z, hx, hz, tol = 3.2) {
        const hl = hypot(hx, hz) || 1;
        hx /= hl; hz /= hl;
        let best = null, bs = Infinity;
        for (const q of RoadPlan.nearbyRoadPoints(x, z, 14)) {
            const e = q.edge, dot = q.tx * hx + q.tz * hz;
            if (Math.abs(dot) < 0.55) continue;
            const fwd = dot > 0, tx = fwd ? q.tx : -q.tx, tz = fwd ? q.tz : -q.tz, lat = (x - q.x) * tz - (z - q.z) * tx;
            const ahead = fwd ? e.len - q.s : q.s, base = (1 - Math.abs(dot)) * 6 + (ahead < 4 ? 3 : 0) + (e.oneway && (e.oneway > 0) !== fwd ? 3 : 0);
            for (const l of this.lanes(e, fwd)) {
                const err = Math.abs(lat - l.o), sc = err + base + (l.bus ? 1 : 0);
                if (err <= tol && sc < bs) { bs = sc; best = { e, fwd, s: q.s, o: l.o, err, point: { x: q.x + tz * l.o, z: q.z - tx * l.o }, d: { dx: tx, dz: tz } }; }
            }
        }
        return best;
    },

    // Encaixa (x, z) numa faixa válida com heading ~ (hx, hz): devolve { point, d, e, fwd, o } ou null.
    snapToLane(x, z, hx, hz) {
        const l = this.locate(x, z, hx, hz, 8);
        if (!l || l.err > l.e.w * 0.9) return null;
        return { point: l.point, d: l.d, e: l.e, fwd: l.fwd, o: l.o };
    },

    // Ponto do eixo de rua mais próximo de (x, z) (para voltar à rua depois de sair dela).
    nearestRoadPoint(x, z) {
        return RoadPlan.nearestRoadPoint(x, z);
    },

    // Ponto aleatório sobre uma faixa (qualquer uma das abertas aos carros), longe de cruzamentos. Devolve { point, d, e, fwd, o }.
    // near = { x, z, rMin, rMax }: só trechos cujo ponto fique entre rMin e rMax do foco (o mundo é grande; ninguém nasce longe).
    randomLanePoint(margin = 14, near = null) {
        const P = RoadPlan;
        for (let tries = 0; tries < 40; tries++) {
            let e;
            if (near) {
                const S = P.CELL, i0 = Math.floor((near.x - near.rMax) / S), i1 = Math.floor((near.x + near.rMax) / S), j0 = Math.floor((near.z - near.rMax) / S), j1 = Math.floor((near.z + near.rMax) / S);
                const i = i0 + Math.floor(Math.random() * (i1 - i0 + 1)), j = j0 + Math.floor(Math.random() * (j1 - j0 + 1));
                const c = P._eg.get(P._key(i, j));
                if (!c || !c.length) continue;
                e = c[Math.floor(Math.random() * c.length)];
            } else e = P.randomEdge();
            if (!e || e.cls === 'trail') continue;                                 // (caminho: sem trânsito)
            const ma = Math.max(margin, (e.cutA || 0) + 8, e.a.round ? e.a.hwNS + 10 : 0), mb = Math.max(margin, (e.cutB || 0) + 8, e.b.round ? e.b.hwNS + 10 : 0);
            if (e.len < ma + mb + 2) continue;
            const fwd = e.oneway ? e.oneway > 0 : Math.random() < 0.5, p = P.at(e, ma + Math.random() * (e.len - ma - mb)), L = this.open(e, fwd), o = L[Math.floor(Math.random() * L.length)].o;      // (mão única: no sentido dela)
            const tx = fwd ? p.tx : -p.tx, tz = fwd ? p.tz : -p.tz, x = p.x + tz * o, z = p.z - tx * o;
            if (near) { const r = hypot(x - near.x, z - near.z); if (r < near.rMin || r > near.rMax) continue; }
            return { point: { x, z }, d: { dx: tx, dz: tz }, e, fwd, o };
        }
        return null;
    },
};

// Manobras e pesos: cruzamento comum, rotatória, retorno e rua sem saída.
RoadNet.W_CROSS = { straight: 0.6, right: 0.2, left: 0.2 };
RoadNet.W_ROUND = { straight: 0.5, right: 0.22, left: 0.22, uturn: 0.06 };
RoadNet.W_UTURN = { straight: 0.88, uturn: 0.12 };
RoadNet.W_HEAD = { uturn: 1 };

// ----------------------------------------------------------------------------
// Route — polilinha planejada que o carro segue (pure pursuit) + registro dos
// cruzamentos por onde passa (para semáforo, preferência e "caixa livre").
// ----------------------------------------------------------------------------
class Route {
    // lp (opcional) = a faixa de partida { e, fwd, o } (RoadNet.locate/randomLanePoint); sem ela, a rota acha a faixa sozinha.
    // bus: é um ônibus (anda na faixa dele).
    constructor(x, z, d, lp = null, bus = false) {
        this.bus = bus;
        this.pts = [{ x, z }];
        this.cum = [0];                 // distância acumulada até cada ponto
        this.curve = [0];               // curvatura (1/raio) em cada ponto
        // { inter, arm, out (a perna de saída), plan, turn, phase, axis, entryIdx, exitIdx, d, dOut, th1, eOut, fwdOut, oOut; line e walk: u da linha
        // de retenção e de onde se para antes da faixa de pedestre sem semáforo (null: não há) até a entrada; halt, wait, look, seen, stops: do GiveWay }
        this.junctions = [];
        this.end = lp && lp.e ? { x, z, d, e: lp.e, fwd: lp.fwd, o: lp.o === undefined ? RoadNet.offset(lp.e, lp.fwd, x, z) : lp.o } : { x, z, d, e: null, fwd: true, o: 0 };
        this.seg = 0;                   // segmento em que o carro está (pts[seg] -> pts[seg+1])
        this.goal = null;               // { x, z }: se definido, cada cruzamento escolhe a manobra que mais se aproxima dele
        this.trips = false;             // trânsito civil: vai para destinos (RioTraffic.trip) em vez de sortear a manobra
        this.trip = null;               // os próximos trechos da viagem
    }

    get length() { return this.cum[this.cum.length - 1]; }

    _push(p) {
        const last = this.pts[this.pts.length - 1];
        if (hypot(p.x - last.x, p.z - last.z) < 1e-3) return;                  // (segmento de tamanho zero travaria o progress)
        const l = hypot(p.x - last.x, p.z - last.z), k = this.pts.length - 1, b = k ? this.pts[k - 1] : null;
        if (b) {                                                               // (o giro no último ponto, pelos dois lados dele)
            const m = this.cum[k] - this.cum[k - 1], ux = (last.x - b.x) / m, uz = (last.z - b.z) / m, vx = (p.x - last.x) / l, vz = (p.z - last.z) / l;
            this.curve[k] = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)) / Math.min(6, (m + l) / 2);
        }
        this.pts.push({ x: p.x, z: p.z });
        this.cum.push(this.cum[k] + l);
        this.curve.push(0);
    }

    // Planeja o próximo cruzamento e anexa a manobra. Retorna false se não há mais rua.
    extend() {
        let { x, z, d, e, fwd, o } = this.end;
        if (!e) { const l = RoadNet.locate(x, z, d.dx, d.dz); if (!l) return false; e = l.e; fwd = l.fwd; o = l.o; }
        const inter = fwd ? e.b : e.a, inA = inter.arms && inter.arms.find((a) => a.e === e);
        if (!inA) return false;
        const opts = RoadNet.options(inter, inA, !this.goal, o, this.bus);
        if (!opts.length) return false;
        let pick = opts[0];
        // VIAGEM (RioTraffic): o carro civil vai para um destino — segue a lista de trechos da rota; acabou ou saiu dela, outra viagem.
        if (this.trips && !this.goal) {
            if (this.trip && this.trip.length && this.trip[0] === e) this.trip.shift();          // (a rota começava no trecho atual)
            if ((!this.trip || !this.trip.length) && !(this._noTrip > 0)) { this.trip = this.tripFn ? this.tripFn(e, fwd, x, z) : RioTraffic.budget() ? RioTraffic.trip(e, fwd, x, z) : null; if (!this.trip) this._noTrip = 4; }      // (tripFn: o ônibus segue a linha — Buses)      // (sem rota: sorteia algumas esquinas antes de tentar de novo)
            else if (this._noTrip > 0) this._noTrip--;
            const o = this.trip && this.trip.length ? opts.find((q) => q.plan.arm.e === this.trip[0]) : null;
            if (o) { this.trip.shift(); pick = o; }
            else this.trip = null;
        }
        if (this.trips && !this.goal && this.trip) { /* escolhido pela viagem */ }
        else if (this.goal) {
            // Perseguição: guloso — a manobra cuja saída fica mais perto do alvo (reta ganha um pequeno bônus
            // para não ziguezaguear). Numa grade isso contorna quarteirões até chegar ao jogador.
            let best = Infinity;
            for (const o of opts) {
                const s = hypot(o.plan.exit.x - this.goal.x, o.plan.exit.z - this.goal.z) - (o.turn === 'straight' ? 6 : 0);
                if (s < best) { best = s; pick = o; }
            }
        } else {
            let r = Math.random() * opts.reduce((s, o) => s + o.w, 0);
            for (const o of opts) { r -= o.w; if (r <= 0) { pick = o; break; } }
        }

        // o quarteirão: as curvas da rua e a mudança para a faixa de onde sai a manobra (pronta antes da linha contínua do semáforo; para entrar
        // na faixa de ônibus e virar à direita, só no fim)
        const reach = pick.plan.reach, line = inA.stop ? inA.stop - reach : 0, walk = inA.cw && !inter.signal ? inA.cross[1] + Junctions.LINE - reach : null, into = pick.plan.oIn;
        const kerb = pick.turn === 'right' && !this.bus && RoadNet.lanes(e, fwd).some((l) => l.bus && l.o === into);
        RoadNet.along(e, fwd, RoadPlan.project(e, x, z).s, fwd ? e.len - reach : reach, o, into, Math.max(0, line, walk) + (kerb ? 3 : inA.give === 'signal' ? 15 : 5), (p) => this._push(p));

        // (quem já passou da entrada — ela fica até 13 u antes do centro numa rotatória — não volta)
        const n = this.pts.length, L = this.pts[n - 1], L0 = n > 1 ? this.pts[n - 2] : null;
        let hx = d.dx, hz = d.dz;
        if (L0) { const l = hypot(L.x - L0.x, L.z - L0.z); if (l > 0.05) { hx = (L.x - L0.x) / l; hz = (L.z - L0.z) / l; } }
        const entryIdx = this.pts.length, P = pick.plan.pts;
        let k0 = 0;
        while (k0 < P.length - 1 && (P[k0].x - L.x) * hx + (P[k0].z - L.z) * hz < 0.3) k0++;
        for (let k = k0; k < P.length; k++) this._push(P[k]);
        const out = pick.plan.arm, fwdOut = out.e.a === inter;
        this.junctions.push({
            inter, arm: inA, out, plan: pick.plan, phase: inA.phase, axis: inA.phase === 0 ? 'ns' : 'ew', turn: pick.turn, line, walk, halt: 0, wait: 0, look: 0, seen: '', stops: false,
            entryIdx, exitIdx: this.pts.length - 1, d: pick.plan.dIn, dOut: pick.plan.dOut, th1: pick.plan.th1, eOut: out.e, fwdOut, oOut: pick.plan.oOut,
        });
        const X = this.pts[this.pts.length - 1];
        this.end = { x: X.x, z: X.z, d: pick.plan.dOut, e: out.e, fwd: fwdOut, o: pick.plan.oOut };
        return true;
    }

    // Mantém só o cruzamento imediato e esquece o resto do plano (o alvo mudou de lugar):
    // o próximo `ensure` replaneja dali em diante já com o `goal` novo.
    replanAhead() {
        const jn = this.junctions.find((j) => j.exitIdx > this.seg);
        if (!jn) return;
        const keep = jn.exitIdx + 1;
        if (keep >= this.pts.length) return;
        this.pts.length = this.cum.length = this.curve.length = keep;
        this.curve[keep - 1] = 0;
        this.junctions = this.junctions.filter((j) => j.exitIdx <= jn.exitIdx);
        const X = this.pts[jn.exitIdx];
        this.end = { x: X.x, z: X.z, d: jn.dOut, e: jn.eOut, fwd: jn.fwdOut, o: jn.oOut };
    }

    // Garante pelo menos `n` cruzamentos planejados à frente do carro.
    ensure(n = 2) {
        let ahead = this.junctions.filter((j) => j.exitIdx > this.seg).length;
        while (ahead < n) { if (!this.extend()) break; ahead++; }
    }

    // Descarta o que já ficou para trás (mantém a rota curta).
    trim() {
        const drop = this.seg - 2;
        if (drop < 6) return;
        this.pts.splice(0, drop);
        const base = this.cum[drop];
        this.cum.splice(0, drop);
        this.curve.splice(0, drop);
        for (let i = 0; i < this.cum.length; i++) this.cum[i] -= base;
        this.seg -= drop;
        for (const j of this.junctions) { j.entryIdx = Math.max(0, j.entryIdx - drop); j.exitIdx -= drop; }      // (0: a entrada já ficou para trás)
        this.junctions = this.junctions.filter((j) => j.exitIdx > 0);
    }

    // Avança `seg` e devolve o progresso (distância percorrida na rota) do ponto (x, z).
    progress(x, z) {
        const P = this.pts;
        while (this.seg < P.length - 2) {
            const a = P[this.seg + 1], b = P[this.seg];
            const sx = a.x - b.x, sz = a.z - b.z;
            if ((x - a.x) * sx + (z - a.z) * sz > 0) this.seg++; else break;
        }
        const a = P[this.seg], b = P[this.seg + 1];
        if (!b) return this.cum[this.cum.length - 1];
        const sx = b.x - a.x, sz = b.z - a.z, len = hypot(sx, sz) || 1;
        const t = Math.max(0, Math.min(len, ((x - a.x) * sx + (z - a.z) * sz) / len));
        return this.cum[this.seg] + t;
    }

    // A maior velocidade em `s` para fazer as curvas dali em diante com até `grip` m/s² para o lado, freando com `brake` m/s².
    bendSpeed(s, grip, brake) {
        const C = this.cum, K = this.curve;
        let v2 = Infinity;
        for (let k = this.seg; k < C.length && C[k] - s < 45; k++) if (K[k] > 1e-3 && C[k] - s > -2) v2 = Math.min(v2, grip / K[k] + 2 * brake * Math.max(0, C[k] - s));
        return Math.sqrt(v2);
    }

    // O trecho em que o carro está, com `u` andado na rota, e se vai de a para b: { e, fwd } (no cruzamento, o de saída).
    street(u, out) {
        for (const j of this.junctions) {
            if (u < this.cum[j.entryIdx]) { out.e = j.arm.e; out.fwd = j.arm.e.b === j.inter; return out; }
            if (u < this.cum[j.exitIdx]) { out.e = j.eOut; out.fwd = j.fwdOut; return out; }
        }
        out.e = this.end.e; out.fwd = this.end.fwd;
        return out;
    }

    // Ponto da rota na distância acumulada `s` (limitado ao fim).
    pointAt(s, out) {
        const P = this.pts, C = this.cum;
        s = Math.min(s, C[C.length - 1]);
        let k = this.seg;
        while (k < P.length - 2 && C[k + 1] < s) k++;
        const len = C[k + 1] - C[k] || 1;
        const t = Math.max(0, Math.min(1, (s - C[k]) / len));
        out.x = P[k].x + (P[k + 1].x - P[k].x) * t;
        out.z = P[k].z + (P[k + 1].z - P[k].z) * t;
        return out;
    }
}
