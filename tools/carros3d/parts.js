// ============================================================================
// PEÇAS MÓVEIS dos carros (o jogo abre, amassa, solta e arranca cada uma — src/art/CarArt3D.js, src/vehicle/CarParts.js): a malha
// da carroceria é CORTADA nas frestas do próprio modelo (as linhas de porta que o gerador estampa — details.doorLines —, a base do
// para-brisa, a base do vidro traseiro, o fim dos para-choques) e cada vértice ganha a PEÇA dele:
//    7 capô · 8 porta-malas / tampa traseira (hatch, SUV, perua) / tampa da caçamba (picape) · 9..12 portas (dianteira esq./dir.,
//    traseira esq./dir.) · 13 para-choque dianteiro · 14 traseiro · 15/16 portas traseiras do furgão (esq./dir.)
// Cada peça leva a DOBRADIÇA (pivô e eixo, nos eixos do jogo: +X direita, +Y cima, +Z frente; o ângulo positivo ABRE a peça), o tipo
// (0 gira na dobradiça · 1 corre — a porta lateral do furgão · 2 pende — o para-choque solto cai de um lado), o ângulo máximo e a
// caixa (centro e meias medidas — o destroço que cai).
// A peça ganha também o LADO DE DENTRO (a pele de dentro, recuada, com o forro, e a borda na cor do carro: aberta, a porta tem
// espessura) e o carro ganha um INTERIOR simples (assoalho, laterais, painel, bancos, cofre do motor com o motor, fundo do porta-malas)
// — aberta a porta ou o capô, aparece o que tem dentro, e não um buraco.
// ============================================================================

export const PART = { body: 0, hood: 7, trunk: 8, dFL: 9, dFR: 10, dRL: 11, dRR: 12, bumpF: 13, bumpR: 14, rearL: 15, rearR: 16 };

// ---------------------------------------------------------------------------- malha em listas (fácil de cortar)
function toLists(m) {
  const P = Array.from(m.P), N = Array.from(m.N), M = Array.from(m.Mt), I = Array.from(m.Ix);
  return { P, N, M, I };
}
function toTyped(L, Pt) {
  const nv = L.P.length / 3, ni = L.I.length;
  return { P: Float32Array.from(L.P), N: Float32Array.from(L.N), Mt: Uint8Array.from(L.M), Pt: Uint8Array.from(Pt), Ix: nv > 65535 ? Uint32Array.from(L.I) : Uint16Array.from(L.I), nv, ni };
}
const tc = (L, t) => { const I = L.I, P = L.P, a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3; return [(P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3]; };
const tn = (L, t) => {
  const I = L.I, N = L.N, a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
  const x = N[a] + N[b] + N[c], y = N[a + 1] + N[b + 1] + N[c + 1], z = N[a + 2] + N[b + 2] + N[c + 2], l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

// Corta os triângulos que atravessam o plano n·p = d (só os que passam no filtro f(centro, normal)): cada um vira 3, os vértices
// novos na aresta (posição e normal interpoladas; o mesmo ponto dos dois lados da aresta — sem fresta). Só a PELE, menos com `all`
// (as frestas das portas cortam também o adesivo, o friso e a faixa estampados por cima: metade vai com a porta, metade fica).
// A peça RÍGIDA (L.rig: retrovisor, maçaneta — rigidParts) nunca é cortada: vai inteira para uma peça só.
function splitPlane(L, n, d, f, all = false) {
  const t0 = L.I.length;
  splitPlane0(L, n, d, f, all);
  if (L.dbg) L.dbg.push(`${L.dbgName || '?'}:+${(L.I.length - t0) / 3}`);
}
function splitPlane0(L, n, d, f, all) {
  const nt = L.I.length / 3, P = L.P, N = L.N, M = L.M, out = [], made = new Map();
  const dist = (i) => P[i * 3] * n[0] + P[i * 3 + 1] * n[1] + P[i * 3 + 2] * n[2] - d;
  // (a extensão do triângulo: [yMin, yMax, zMin, zMax] — o triângulo comprido da soleira atravessa a fresta com o centro longe dela)
  const ext = (a, b, c) => [Math.min(P[a * 3 + 1], P[b * 3 + 1], P[c * 3 + 1]), Math.max(P[a * 3 + 1], P[b * 3 + 1], P[c * 3 + 1]), Math.min(P[a * 3 + 2], P[b * 3 + 2], P[c * 3 + 2]), Math.max(P[a * 3 + 2], P[b * 3 + 2], P[c * 3 + 2])];
  const mid = (i, j, t) => {
    const key = i < j ? i * 4194304 + j : j * 4194304 + i;                 // (o mesmo ponto para os dois triângulos da aresta)
    if (made.has(key)) return made.get(key);
    if (j < i) { const q = i; i = j; j = q; t = 1 - t; }
    const k = P.length / 3;
    made.set(key, k);
    for (let c = 0; c < 3; c++) P.push(P[i * 3 + c] + (P[j * 3 + c] - P[i * 3 + c]) * t);
    let x = N[i * 3] + (N[j * 3] - N[i * 3]) * t, y = N[i * 3 + 1] + (N[j * 3 + 1] - N[i * 3 + 1]) * t, z = N[i * 3 + 2] + (N[j * 3 + 2] - N[i * 3 + 2]) * t;
    const l = Math.hypot(x, y, z) || 1; N.push(x / l, y / l, z / l);
    M.push(M[i]);
    return k;
  };
  for (let t = 0; t < nt; t++) {
    let a = L.I[t * 3], b = L.I[t * 3 + 1], c = L.I[t * 3 + 2];
    const da = dist(a), db = dist(b), dc = dist(c), e = 1e-5;
    const sa = da > e ? 1 : da < -e ? -1 : 0, sb = db > e ? 1 : db < -e ? -1 : 0, sc = dc > e ? 1 : dc < -e ? -1 : 0;
    if (!((sa > 0 || sb > 0 || sc > 0) && (sa < 0 || sb < 0 || sc < 0)) || (L.rig && L.rig[a] >= 0) || (!all && L.skin && !L.skin(M[a])) || (f && !f(tc(L, t), tn(L, t), ext(a, b, c)))) { out.push(a, b, c); continue; }
    // gira o triângulo para o vértice SOZINHO do seu lado ficar em `a` (a ordem — o sentido da face — fica)
    let A = a, B = b, C = c, dA = da, dB = db, dC = dc;
    const lone = (x, y, z) => Math.sign(x) !== Math.sign(y) && Math.sign(x) !== Math.sign(z);
    if (lone(sb || 1e-9, sa || 1e-9, sc || 1e-9) && sb !== 0) { A = b; B = c; C = a; dA = db; dB = dc; dC = da; }
    else if (lone(sc || 1e-9, sa || 1e-9, sb || 1e-9) && sc !== 0) { A = c; B = a; C = b; dA = dc; dB = da; dC = db; }
    if (Math.abs(dB) < e || Math.abs(dC) < e) {
      // um vértice NO plano: corta só a aresta oposta
      if (Math.abs(dB) < e) { const m = mid(A, C, dA / (dA - dC)); out.push(A, B, m, m, B, C); }
      else { const m = mid(A, B, dA / (dA - dB)); out.push(A, m, C, m, B, C); }
      continue;
    }
    const ab = mid(A, B, dA / (dA - dB)), ac = mid(A, C, dA / (dA - dC));
    out.push(A, ab, ac, ab, B, C, ab, C, ac);
  }
  L.I = out;
}

// As PEÇAS RÍGIDAS soltas da lataria: as caixinhas fechadas que o gerador põe por cima dela (o retrovisor — braço, carcaça e espelho,
// gerador/parts.js mirror —, a maçaneta, o enfeite). Cortadas nas frestas, metade ia com a porta e metade ficava (o retrovisor partido
// ao meio) e a carcaça pintada esticava a caixa da porta, jogando a dobradiça 10 cm para fora da chapa. → o grupo de cada vértice
// (Int32Array; −1 = lataria) — os pedaços que se tocam (braço + carcaça + espelho) formam um grupo só.
function rigidParts(L, mats) {
  const nv = L.P.length / 3, nt = L.I.length / 3, up = new Int32Array(nv).map((_, i) => i);
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) up[a] = b; };
  const weld = new Map();                                                    // (o mesmo ponto em vértices diferentes: a aresta dura)
  for (let i = 0; i < nv; i++) {
    const k = `${Math.round(L.P[i * 3] * 1e4)},${Math.round(L.P[i * 3 + 1] * 1e4)},${Math.round(L.P[i * 3 + 2] * 1e4)}`;
    if (weld.has(k)) join(i, weld.get(k)); else weld.set(k, i);
  }
  for (let t = 0; t < nt; t++) { join(L.I[t * 3], L.I[t * 3 + 1]); join(L.I[t * 3], L.I[t * 3 + 2]); }
  // a caixa de cada pedaço conectado
  const box = new Map();
  for (let i = 0; i < nv; i++) {
    const r = find(i);
    let b = box.get(r);
    if (!b) box.set(r, (b = { mn: [9, 9, 9], mx: [-9, -9, -9], wheel: false }));
    for (let c = 0; c < 3; c++) { b.mn[c] = Math.min(b.mn[c], L.P[i * 3 + c]); b.mx[c] = Math.max(b.mx[c], L.P[i * 3 + c]); }
    const n = mats[L.M[i]] ? mats[L.M[i]].n : '';
    if (n === 'chassi' || n === 'pneu') b.wheel = true;
  }
  const size = (b) => Math.max(b.mx[0] - b.mn[0], b.mx[1] - b.mn[1], b.mx[2] - b.mn[2]);
  const small = [...box.entries()].filter(([, b]) => !b.wheel && size(b) < 0.45);
  // os pedaços pequenos que se tocam (caixas a 5 mm) viram um grupo, se o grupo segue pequeno
  const gid = new Map(small.map(([r], k) => [r, k])), gu = small.map((_, k) => k), gf = (k) => { while (gu[k] !== k) k = gu[k] = gu[gu[k]]; return k; };
  const gb = small.map(([, b]) => ({ mn: b.mn.slice(), mx: b.mx.slice() }));
  const touch = (a, b) => [0, 1, 2].every((c) => a.mn[c] - 0.005 <= b.mx[c] && b.mn[c] - 0.005 <= a.mx[c]);
  for (let a = 0; a < small.length; a++) for (let b = a + 1; b < small.length; b++) {
    const A = gf(a), B = gf(b);
    if (A === B || !touch(small[a][1], small[b][1])) continue;
    const u = { mn: gb[A].mn.map((v, c) => Math.min(v, gb[B].mn[c])), mx: gb[A].mx.map((v, c) => Math.max(v, gb[B].mx[c])) };
    if (size(u) > 0.5) continue;
    gu[A] = B; gb[B] = u;
  }
  const rig = new Int32Array(nv).fill(-1);
  for (let i = 0; i < nv; i++) { const k = gid.get(find(i)); if (k !== undefined) rig[i] = gf(k); }
  return rig;
}

// ---------------------------------------------------------------------------- a geometria do modelo
// Tudo nos eixos do JOGO: z = frente (o x do gerador), x = direita (o z do gerador), y = cima.
function geometry(v, info) {
  const ctx = v.ctx, spec = ctx.spec, L = spec.L, W = spec.W, X = (u) => -L / 2 + u * L, B = ctx.body, C = ctx.cabin;
  const cat = info.categoria || '';
  const body = spec.body || {};
  const ySill = body.ySill ?? 0.25, yWaist = body.yWaist ?? 0.6, yBelt = body.yBelt ?? 0.98;
  const hw = (z) => Math.max(0.2, B ? B.halfW(z) : W / 2);
  const zF = B ? B.xF : L / 2, zR = B ? B.xR : -L / 2;
  const cab = C && C.spec && C.spec.bot ? C.spec : null;
  const belt = (z) => (C ? C.belt(z) : yBelt), roof = (z) => (C ? C.roof(z) : yBelt + 0.45);
  // a borda da janela (pilar A na frente, C atrás) na altura y: a fração da cabine e o plano dela
  const winEdge = (y, front) => {
    if (!C) return front ? zF : zR;
    const zm = front ? X(cab.bot.xf) : X(cab.bot.xr), b = belt(zm), r = roof(zm) - (C.roofR || 0.07);
    const f = Math.max(0, Math.min(1, (y - b) / Math.max(0.05, r - b)));
    const p = C.plan(f);
    return front ? p.xf : p.xr;
  };
  // frestas de porta (verticais): [zBaixo, yBaixo, zCima, yCima], da frente para trás
  const seams = (ctx.seams || []).filter(([z0, y0, z1, y1]) => Math.abs(y1 - y0) > 0.3 && Math.abs(z1 - z0) < 0.5 * Math.abs(y1 - y0))
    .map(([z0, y0, z1, y1]) => (y0 <= y1 ? [z0, y0, z1, y1] : [z1, y1, z0, y0]))
    .sort((a, b) => (b[0] + b[2]) - (a[0] + a[2]));
  return { spec, L, W, X, B, C, cab, cat, ySill, yWaist, yBelt, hw, zF, zR, belt, roof, winEdge, seams, arches: ctx.arches || [] };
}

// As portas do modelo: pares de frestas seguidas (o espaço menor que 0,35 m é um pilar, não uma porta). → [{ front, rear }] (frestas)
function doorPairs(G, slug) {
  if (slug === 'onibus') return [];                                         // (ônibus: as portas sanfonadas ficam fixas)
  const S = G.seams, out = [], mid = (s) => (s[0] + s[2]) / 2;
  for (let i = 0; i + 1 < S.length && out.length < 2; i++) if (mid(S[i]) - mid(S[i + 1]) >= 0.35) out.push({ front: S[i], rear: S[i + 1] });
  return out;
}
const lineZ = (s, y) => { const t = (y - s[1]) / ((s[3] - s[1]) || 1); return s[0] + (s[2] - s[0]) * Math.max(0, Math.min(1, t)); };

// ---------------------------------------------------------------------------- o corte e a classificação
export function segment(full, v, info, slug, mats) {
  const G = geometry(v, info), L = toLists(full), kindOf = (mi) => mats[mi] ? mats[mi].k : 0, nameOf = (mi) => (mats[mi] ? mats[mi].n : '');
  // só a PELE é cortada (pintura, teto, vidro, plástico do para-choque): os detalhes miúdos estampados ficam inteiros, pelo centro
  const SKIN = new Set(['pintura', 'teto', 'pintura2', 'faixa', 'vidro', 'vidro_escuro', 'plastico', 'plastico_cinza', 'preto']);
  L.skin = (mi) => mats[mi] && !mats[mi].s && SKIN.has(mats[mi].n);
  L.rig = rigidParts(L, mats);                                               // (o retrovisor, a maçaneta: inteiros, nunca cortados)
  const isLamp = (mi) => { const k = kindOf(mi); return k >= 6 && k <= 12; };
  const parts = {};
  const pairs = doorPairs(G, slug);
  const vanRear = /^(van_furgao|ambulancia|swat_van|caveirao)$/.test(slug);
  const pickup = G.cat === 'Picapes';
  const hatch = !pickup && !vanRear && slug !== 'onibus' && G.cab && G.cab.bot.xr < 0.1;
  const sedan = !pickup && !vanRear && slug !== 'onibus' && G.cab && G.cab.bot.xr >= 0.1;
  const zH = G.cab ? G.X(G.cab.bot.xf) : G.zF;                             // a base do para-brisa (a dobradiça do capô)
  const hasHood = G.zF - zH > 0.4 && slug !== 'onibus';
  const zT = G.cab ? G.X(G.cab.bot.xr) : G.zR;                             // a base do vidro traseiro
  const yBump = Math.max(0.35, Math.min(0.6, G.yWaist - 0.05));            // o alto dos para-choques
  const dBump = Math.min(0.34, (G.zF - G.zR) * 0.07);
  // o alto do teto atrás (a dobradiça da tampa traseira do hatch) e a borda da caçamba (picape)
  let roofRearY = 0, roofRearZ = G.zF, bedTop = 0;
  for (let i = 0; i < L.P.length; i += 3) if (L.P[i + 2] < (G.zF + G.zR) / 2) roofRearY = Math.max(roofRearY, L.P[i + 1]);
  for (let i = 0; i < L.P.length; i += 3) if (L.P[i + 1] > roofRearY - 0.06) roofRearZ = Math.min(roofRearZ, L.P[i + 2]);
  if (pickup) for (let i = 0; i < L.P.length; i += 3) if (L.P[i + 2] < zT - 0.2 && L.P[i + 2] > G.zR + 0.25) bedTop = Math.max(bedTop, L.P[i + 1]);
  void roofRearZ;

  // ---- os cortes (cada plano só nos triângulos da região dele)
  L.dbg = process.env.PARTS_DBG ? [] : null;

  // as linhas dos pilares A (na frente da 1ª porta) e C (atrás da última), recuadas 7 cm da borda do vidro, da cintura ao teto
  const pillar = {};
  if (pairs.length && G.C) {
    const yb = G.yBelt + 0.01, yt = G.roof(G.X(G.cab.bot.xf)) - 0.1;
    for (const [front, o] of [[true, -0.07], [false, 0.07]]) pillar[front ? 'A' : 'C'] = [G.winEdge(yb, front) + o, yb, G.winEdge(yt, front) + o, yt];
  }
  // O CONTORNO de cada porta no perfil (z, y), tirado das linhas do próprio modelo: a soleira, a fresta da frente até a cintura, o
  // degrau até o pilar A (1ª porta) ou o pilar B (2ª), o pilar até o teto, o teto (5 cm abaixo, seguindo a curva dele), o pilar B ou C
  // e a fresta de trás até a soleira. TODO lado do contorno corta a malha — todo material, a faixa e o adesivo partem na mesma linha —
  // e a peça do triângulo é o centro dele dentro ou fora do contorno. (Antes os cortes eram planos soltos só nos triângulos de lado e
  // o vão era outra conta: o degrau da cintura e a beira do teto não eram cortados e o triângulo que os atravessava ia inteiro para um
  // lado — a borda saía serrilhada no pilar A e o vidro entrava no vão.)
  const doorBot = pairs.map((p) => Math.max(G.ySill - 0.02, Math.min(p.front[1], p.rear[1])));
  // a borda de trás do VIDRO de lado da última porta (a reta pelos vértices mais de trás, faixa a faixa de 4 cm na altura): o pilar C
  // de `winEdge` é a borda da estufa INTEIRA — no táxi e no sedã ela inclui o vigia que dobra a quina, e a porta de trás levava o
  // pilar C junto e deixava o vigia serrilhado exposto no vão. A porta acaba 4 cm atrás do vidro dela; o pilar fica na carroceria.
  let glassC = null;
  if (pairs.length > 1 && G.C) {                                            // (só a porta de TRÁS: no cupê o vidro fixo atrás da porta não é dela)
    const last = pairs[pairs.length - 1], y0 = G.yBelt + 0.04, rear = new Map();
    for (let t = 0; t < L.I.length / 3; t++) {
      const n = tn(L, t), c = tc(L, t);
      if (!/^vidro/.test(nameOf(L.M[L.I[t * 3]])) || Math.abs(n[0]) < 0.7 || Math.abs(c[0]) < G.hw(c[2]) * 0.35) continue;
      for (let e = 0; e < 3; e++) {
        const i = L.I[t * 3 + e] * 3, y = L.P[i + 1], z = L.P[i + 2];
        if (y < y0 || y > G.roof(z) - 0.06 || z > lineZ(last.front, y)) continue;
        const b = Math.floor((y - y0) / 0.04);
        if (!rear.has(b) || z < rear.get(b)[1]) rear.set(b, [y, z]);
      }
    }
    const R = [...rear.values()];
    if (R.length >= 3) {
      const my = R.reduce((s, r) => s + r[0], 0) / R.length, mz = R.reduce((s, r) => s + r[1], 0) / R.length;
      const k = R.reduce((s, r) => s + (r[0] - my) * (r[1] - mz), 0) / (R.reduce((s, r) => s + (r[0] - my) ** 2, 0) || 1);
      const zy = (y) => mz + k * (y - my) - 0.04;
      glassC = [zy(G.yBelt), G.yBelt, zy(G.yBelt + 1), G.yBelt + 1];
    }
  }
  const yB = G.yBelt - 0.02, top = (z) => G.roof(z) - 0.05;
  const bF = pairs.length > 1 ? lineZ(pairs[1].front, 2) - 0.04 : 0, bR = pairs.length > 1 ? lineZ(pairs[0].rear, 2) + 0.04 : 0;      // (o pilar B)
  const zFront = (k, y) => {
    const z = lineZ(pairs[k].front, y);
    if (y <= yB) return z;
    if (k === 0) return pillar.A ? Math.min(z, lineZ(pillar.A, y)) : z;
    return Math.min(z, bF);
  };
  const zRear = (k, y) => {
    let z = lineZ(pairs[k].rear, y);
    if (y <= yB) return z;
    if (k === 0 && pairs.length > 1) z = Math.max(z, bR);
    if (k === pairs.length - 1 && pillar.C) z = Math.max(z, lineZ(pillar.C, y));
    if (k === pairs.length - 1 && glassC) z = Math.max(z, lineZ(glassC, y));
    return z;
  };
  const climb = (f) => { let y = yB + 1e-4; while (y < 4 && y < top(f(y))) y += 0.005; return y; };      // (onde a borda encontra o teto)
  // (a curva f de a até b em pedaços retos — só divide onde ela dobra mais de 4 mm: cada pedaço é um corte a mais na malha)
  const bend = (f, a, b, out, d = 0) => {
    const m = (a + b) / 2;
    if (d < 5 && Math.abs(f(m) - (f(a) + f(b)) / 2) > 0.004) { bend(f, a, m, out, d + 1); bend(f, m, b, out, d + 1); } else out.push(b);
    return out;
  };
  const doorPoly = (k) => {
    const yb = doorBot[k], y0 = yB + 1e-4, fF = (y) => zFront(k, y), fR = (y) => zRear(k, y), yf = climb(fF), yr = climb(fR), P = [];
    P.push([fF(yb), yb], [fF(yB), yB], [fF(y0), y0]);
    for (const y of bend(fF, y0, yf, [])) P.push([fF(y), y]);
    for (const z of bend(top, fF(yf), fR(yr), [])) P.push([z, top(z)]);
    const up = bend(fR, y0, yr, [y0]);
    for (let i = up.length - 2; i >= 0; i--) P.push([fR(up[i]), up[i]]);
    P.push([fR(yB), yB], [fR(yb), yb]);
    return P.filter((p, i) => i === 0 || Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 1e-3);
  };
  const polys = pairs.map((_, k) => doorPoly(k));
  L.dbgName = 'contorno';
  for (const P of polys) for (let i = 0; i < P.length; i++) {
    const [za, ya] = P[i], [zb, yb] = P[(i + 1) % P.length], dz = zb - za, dy = yb - ya, l = Math.hypot(dz, dy);
    if (l < 1e-3) continue;
    const nz = dy / l, ny = -dz / l, m = 0.03;
    splitPlane(L, [0, ny, nz], ny * ya + nz * za, (c, n, e) => Math.abs(c[0]) > G.hw(c[2]) * 0.35
      && e[1] > Math.min(ya, yb) - m && e[0] < Math.max(ya, yb) + m && e[3] > Math.min(za, zb) - m && e[2] < Math.max(za, zb) + m, true);
  }
  // o centro (z, y) dentro do contorno da porta k (par-ímpar)
  const inPoly = (k, z, y) => {
    const P = polys[k];
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [zi, yi] = P[i], [zj, yj] = P[j];
      if ((yi > y) !== (yj > y) && z < zi + ((y - yi) / (yj - yi)) * (zj - zi)) inside = !inside;
    }
    return inside;
  };
  L.dbgName = 'capo'; if (hasHood) splitPlane(L, [0, 0, 1], zH, (c, n) => n[1] > 0.25);
  L.dbgName = 'mala';
  if (sedan) splitPlane(L, [0, 0, 1], zT, (c, n) => n[1] > 0.25);
  L.dbgName = 'parachoque'; splitPlane(L, [0, 0, 1], G.zF - dBump, (c) => c[1] < yBump + 0.1);
  splitPlane(L, [0, 0, 1], G.zR + dBump, (c) => c[1] < yBump + 0.1);
  splitPlane(L, [0, 1, 0], yBump, (c) => c[2] > G.zF - dBump - 0.05 || c[2] < G.zR + dBump + 0.05);
  L.dbgName = 'fundo'; if (vanRear) splitPlane(L, [1, 0, 0], 0, (c, n) => n[2] < -0.5);
  if (pickup) splitPlane(L, [0, 1, 0], bedTop - 0.02, (c, n) => n[2] < -0.5);

  if (L.dbg) console.log('  [cortes]', slug, L.dbg.join(' '), 'caçamba', bedTop.toFixed(2), 'pc', yBump.toFixed(2), 'zR', G.zR.toFixed(2), 'zT', zT.toFixed(2));
  // ---- a peça de cada triângulo (pelo centro e a normal)
  const nt = L.I.length / 3, tp = new Uint8Array(nt);
  const archHit = (c) => G.arches.some((a) => Math.hypot(c[2] - a.x, c[1] - a.y) < a.r + 0.05);
  // o triângulo t INTEIRO no contorno da porta k (cada vértice puxado 10% para o centro: o que encosta na borda conta) e fora do arco
  // da roda
  const triIn = (t, k) => {
    const c = tc(L, t);
    for (let e = 0; e < 3; e++) {
      const i = L.I[t * 3 + e] * 3, y = L.P[i + 1], z = L.P[i + 2];
      if (!inPoly(k, z + (c[2] - z) * 0.1, y + (c[1] - y) * 0.1)) return false;
      if (G.arches.some((a) => Math.hypot(z - a.x, y - a.y) < a.r + 0.01)) return false;
    }
    return true;
  };
  for (let t = 0; t < nt; t++) {
    const c = tc(L, t), n = tn(L, t), mi = L.M[L.I[t * 3]], nm = nameOf(mi), [x, y, z] = c, ax = Math.abs(x), hwz = G.hw(z);
    if (nm === 'chassi' || nm === 'pneu') continue;
    // para-choques: a ponta da frente / de trás, abaixo do alto deles (as lanternas e faróis ficam na carroceria)
    if (y < yBump && !isLamp(mi)) {
      if (z > G.zF - dBump && !archHit(c)) { tp[t] = PART.bumpF; continue; }
      if (z < G.zR + dBump && !archHit(c)) { tp[t] = PART.bumpR; continue; }
    }
    // capô: o tampo à frente da base do para-brisa, longe das bordas de lado
    if (hasHood && z > zH && n[1] > 0.4 && y > G.yWaist * 0.75 && y < G.belt(zH) + 0.12 && ax < hwz * 0.93 && !isLamp(mi) && nm !== 'vidro' && nm !== 'borracha' && nm !== 'grade') { tp[t] = PART.hood; continue; }
    // traseira
    if (sedan && z < zT && n[1] > 0.4 && y > G.yWaist * 0.75 && y < G.belt(zT) + 0.12 && ax < hwz * 0.93 && !isLamp(mi) && nm !== 'vidro') { tp[t] = PART.trunk; continue; }
    if (sedan && z < zT && n[2] < -0.55 && y > G.yWaist + 0.04 && ax < hwz * 0.62 && !isLamp(mi)) { tp[t] = PART.trunk; continue; }
    if (hatch && n[2] < -0.35 && y > yBump + 0.03 && y < roofRearY - 0.03 && ax < hwz * 0.9 && z < G.zR + 0.9 && !isLamp(mi)) { tp[t] = PART.trunk; continue; }
    if (pickup && n[2] < -0.5 && y > yBump && y < bedTop && z < G.zR + 0.25 && ax < hwz * 0.95 && !isLamp(mi)) { tp[t] = PART.trunk; continue; }
    if (vanRear && n[2] < -0.5 && y > yBump && z < G.zR + 0.35 && ax < hwz * 0.97 && !isLamp(mi)) { tp[t] = x < 0 ? PART.rearL : PART.rearR; continue; }
    // portas: a lateral entre as frestas da porta, da soleira até o teto (a janela vai junto; os pilares A, B e C ficam), e o retrovisor
    for (let k = 0; k < pairs.length; k++) {
      // (virado para cima: abaixo da cintura só o OMBRO da porta — o peitoril inclinado embaixo do vidro; acima dela a moldura da
      // janela, que no teto em queda (tumblehome) olha para cima — o teto e o capô já ficam fora do contorno)
      if (n[1] > 0.88 || (n[1] > 0.6 && y < G.yBelt - 0.12) || !inPoly(k, z, y)) continue;
      const mirror = k === 0 && ax > hwz + 0.01 && y > G.yBelt - 0.15 && y < G.yBelt + 0.3;
      if (!(Math.abs(n[0]) > 0.3 || mirror) || archHit(c) || ax < hwz * 0.35) continue;      // (perto do meio: a faixa do capô, o teto)
      // (o vidro só o de LADO: o vigia e o para-brisa que dobram a quina do pilar C/A entram no contorno e saíam com a porta, uma lasca
      // de vidro para fora da moldura)
      if (/^vidro/.test(nm) && Math.abs(n[0]) < 0.7) continue;
      // (o triângulo COMPRIDO que passa da fresta — a soleira sob o para-lama, o friso do teto, a aba do arco da roda — fica na
      // carroceria: pelo centro ele cairia na porta e sairia junto com ela, deixando um rasgo na lataria)
      if (!mirror && !triIn(t, k)) continue;
      tp[t] = (k === 0 ? PART.dFL : PART.dRL) + (x > 0 ? 1 : 0);
      break;
    }
  }


  // ---- a peça rígida vai INTEIRA para uma peça só: a porta, se ela cabe inteira no vão da porta atrás da dobradiça (o retrovisor do
  // carro de passeio, a maçaneta); senão a peça da maioria dos triângulos dela, menos porta (o retrovisor da kombi, do furgão, fica no
  // pilar A; o limpador fica no capô ou na carroceria)
  const groups = new Map();
  for (let t = 0; t < nt; t++) {
    const g = L.rig[L.I[t * 3]];
    if (g === undefined || g < 0) continue;
    let G1 = groups.get(g);
    if (!G1) groups.set(g, (G1 = { tris: [], c: [0, 0, 0], votes: new Map(), mn: [9, 9, 9], mx: [-9, -9, -9] }));
    G1.tris.push(t);
    const c = tc(L, t);
    for (let k = 0; k < 3; k++) G1.c[k] += c[k];
    for (let e = 0; e < 3; e++) for (let k = 0; k < 3; k++) { const v = L.P[L.I[t * 3 + e] * 3 + k]; G1.mn[k] = Math.min(G1.mn[k], v); G1.mx[k] = Math.max(G1.mx[k], v); }
    G1.votes.set(tp[t], (G1.votes.get(tp[t]) || 0) + 1);
  }
  for (const G1 of groups.values()) {
    const [x, y, z] = G1.c.map((v) => v / G1.tris.length), ain = x < 0 ? -G1.mx[0] : G1.mn[0];      // (ain: o |x| da ponta de dentro)
    let part = -1;
    // (INTEIRA no vão: atrás da dobradiça, à frente da fresta de trás, do lado de fora — o limpador e o braço que passa da fresta ficam)
    for (let k = 0; k < pairs.length && part < 0; k++) {
      const pr = pairs[k], yh = Math.min(y, G.yBelt);
      if (G1.mn[1] >= doorBot[k] - 0.02 && G1.mx[2] < lineZ(pr.front, yh) && G1.mn[2] > lineZ(pr.rear, yh) && ain > G.hw(z) * 0.6) part = (k === 0 ? PART.dFL : PART.dRL) + (x > 0 ? 1 : 0);
    }
    if (part < 0) { part = 0; let best = 0; for (const [p1, n] of G1.votes) if (n > best && (p1 < PART.dFL || p1 > PART.dRR)) { best = n; part = p1; } }
    for (const t of G1.tris) tp[t] = part;
  }

  // ---- cada vértice numa peça só (o vértice dividido entre peças vira um por peça)
  const map = new Map(), P = [], N = [], M = [], Pt = [], I = [], Rg = [];
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const i = L.I[t * 3 + k], key = i * 32 + tp[t];
    let j = map.get(key);
    if (j === undefined) {
      j = P.length / 3; map.set(key, j);
      P.push(L.P[i * 3], L.P[i * 3 + 1], L.P[i * 3 + 2]); N.push(L.N[i * 3], L.N[i * 3 + 1], L.N[i * 3 + 2]); M.push(L.M[i]); Pt.push(tp[t]);
      Rg.push(i < L.rig.length && L.rig[i] >= 0);
    }
    I.push(j);
  }

  // ---- as dobradiças (pivô, eixo: o ângulo positivo abre) e a caixa de cada peça
  // (a caixa pela PELE da peça: antena, friso, enfeite e a peça rígida — o retrovisor — não esticam a dobradiça)
  const box = (code) => {
    const mn = [9, 9, 9], mx = [-9, -9, -9];
    for (let i = 0; i < Pt.length; i++) if (Pt[i] === code && L.skin(M[i]) && !Rg[i]) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], P[i * 3 + c]); mx[c] = Math.max(mx[c], P[i * 3 + c]); }
    if (mn[0] > mx[0]) for (let i = 0; i < Pt.length; i++) if (Pt[i] === code) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], P[i * 3 + c]); mx[c] = Math.max(mx[c], P[i * 3 + c]); }
    return mn[0] > mx[0] ? null : { c: mn.map((a, c) => (a + mx[c]) / 2), h: mn.map((a, c) => (mx[c] - a) / 2), mn, mx };
  };
  const r3 = (x) => Math.round(x * 1000) / 1000, put = (code, p, a, t, m, w = 0) => {
    const b = box(code);
    if (!b) return;
    parts[code] = { p: p.map(r3), a: a.map(r3), t, m: r3(m), w: r3(w || b.h[0]), c: b.c.map(r3), h: b.h.map(r3) };
  };
  pairs.forEach((pr, k) => {
    for (const s of [-1, 1]) {
      const code = (k === 0 ? PART.dFL : PART.dRL) + (s > 0 ? 1 : 0), b = box(code);
      if (!b) continue;
      // (o pivô na CHAPA da borda da frente, abaixo da cintura: a dobradiça de verdade fica aí, rente à fresta — fora dela, a borda
      // da porta descreve o arco errado e entra no para-lama e no pilar A)
      let xe = 0;
      for (let i = 0; i < Pt.length; i++) {
        if (Pt[i] !== code || Rg[i]) continue;
        const y = P[i * 3 + 1];
        if (y < G.yBelt && lineZ(pr.front, y) - P[i * 3 + 2] < 0.12) xe = Math.max(xe, P[i * 3] * s);
      }
      const x = s * (xe || (s > 0 ? b.mx[0] : -b.mn[0]));
      // (o pé da dobradiça na soleira do CONTORNO, não da caixa: a caixa muda de um lado para o outro com um triângulo a mais ou a
      // menos embaixo, e o pivô direito saía 5–8 cm acima do esquerdo)
      const y0 = doorBot[k], z0 = lineZ(pr.front, y0), z1 = lineZ(pr.front, Math.min(b.mx[1], G.yBelt));
      const slide = vanRear && k === 1 && slug !== 'caveirao';
      if (slide) put(code, [x, b.mn[1], b.mx[2]], [0, 0, -1], 1, (b.mx[2] - b.mn[2]) * 0.95);
      else {
        const ay = Math.min(b.mx[1], G.yBelt) - y0, az = z1 - z0, al = Math.hypot(ay, az) || 1;
        put(code, [x, y0, z0], [0, (s < 0 ? 1 : -1) * ay / al, (s < 0 ? 1 : -1) * az / al], 0, 1.15);
      }
    }
  });
  if (hasHood) { const b = box(PART.hood); if (b) put(PART.hood, [0, b.mx[1] - 0.02, b.mn[2]], [-1, 0, 0], 0, 1.2); }
  if (sedan) { const b = box(PART.trunk); if (b) put(PART.trunk, [0, b.mx[1] - 0.02, b.mx[2]], [1, 0, 0], 0, 1.25); }
  if (hatch) { const b = box(PART.trunk); if (b) put(PART.trunk, [0, b.mx[1], b.mx[2]], [1, 0, 0], 0, 1.35); }
  if (pickup) { const b = box(PART.trunk); if (b) put(PART.trunk, [0, b.mn[1], b.c[2]], [-1, 0, 0], 0, 1.5); }
  if (vanRear) for (const [code, s] of [[PART.rearL, -1], [PART.rearR, 1]]) { const b = box(code); if (b) put(code, [s < 0 ? b.mn[0] : b.mx[0], b.mn[1], b.c[2]], [0, s < 0 ? 1 : -1, 0], 0, 1.65); }
  for (const code of [PART.bumpF, PART.bumpR]) { const b = box(code); if (b) put(code, b.c, [0, 0, 1], 2, 0.5, b.h[0]); }

  const outline = {};
  for (const code of [PART.dFL, PART.dFL + 1, PART.dRL, PART.dRL + 1]) if (parts[code]) outline[code] = polys[code >= PART.dRL ? 1 : 0];
  return { L: { P, N, M, I }, Pt, parts, G, outline, flags: { hatch, sedan, pickup, vanRear, hasHood, zH, zT, yBump, roofRearY } };
}

// ---------------------------------------------------------------------------- o lado de dentro e o interior
// (depois do recorte do "só o que se vê de cima": nada disso aparece com tudo fechado)
export function insides(mesh, seg, matIndex, used) {
  const { G, parts, flags } = seg;
  const P = Array.from(mesh.P), N = Array.from(mesh.N), M = Array.from(mesh.Mt), Pt = Array.from(mesh.Pt), I = Array.from(mesh.Ix);
  const trim = matIndex('forro'), seat = matIndex('estofado_preto'), engine = matIndex('metal'), radi = matIndex('metal_escuro'), cover = matIndex('motor'), dark = matIndex('chassi'), paint = matIndex('pintura');
  const vtx = (p, n, m, pt) => { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); M.push(m); Pt.push(pt); return P.length / 3 - 1; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const pos = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], nrm = (i) => [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
  // a convenção da malha (o sentido da face da frente): o normal geométrico concorda ou não com o normal do vértice
  let agree = 0;
  for (let t = 0; t < Math.min(400, I.length / 3); t++) { const a = I[t * 3], b = I[t * 3 + 1], c = I[t * 3 + 2], g = cross(sub(pos(b), pos(a)), sub(pos(c), pos(a))), n = nrm(a); agree += Math.sign(dot(g, n)); }
  const conv = agree >= 0 ? 1 : -1;
  // triângulo de UM lado, virado para `n` (a face da frente na mesma convenção da malha)
  const tri = (p0, p1, p2, n, m, pt) => {
    const g = cross(sub(p1, p0), sub(p2, p0));
    if (dot(g, g) < 1e-14) return;
    const a = vtx(p0, n, m, pt), b = vtx(p1, n, m, pt), c = vtx(p2, n, m, pt);
    if (dot(g, n) * conv >= 0) I.push(a, b, c); else I.push(a, c, b);
  };
  const quad = (p0, p1, p2, p3, n, m, pt = 0) => {
    const g = cross(sub(p1, p0), sub(p2, p0));
    if (dot(g, g) < 1e-14) return tri(p0, p2, p3, n, m, pt);
    const a = vtx(p0, n, m, pt), b = vtx(p1, n, m, pt), c = vtx(p2, n, m, pt), d = vtx(p3, n, m, pt);
    if (dot(g, n) * conv >= 0) I.push(a, b, c, a, c, d); else I.push(a, c, b, a, d, c);
  };

  // ---- a pele de dentro e a borda das peças que abrem (portas, capô, tampas): pelo CONTORNO da peça, simplificado
  const nt = I.length / 3;
  // o laço das arestas de um triângulo só dos triângulos T (o mais comprido), simplificado; closed = a volta fecha de verdade
  const edgeLoop = (T) => {
    const kp = (p) => `${Math.round(p[0] * 400)},${Math.round(p[1] * 400)},${Math.round(p[2] * 400)}`, edges = new Map();
    for (const t of T) for (let e = 0; e < 3; e++) {
      const a = I[t * 3 + e], b = I[t * 3 + (e + 1) % 3], ka = kp(pos(a)), kb = kp(pos(b));
      if (ka === kb) continue;
      const k = ka < kb ? ka + '|' + kb : kb + '|' + ka, r = edges.get(k);
      if (r) r.n++; else edges.set(k, { n: 1, ka, kb, a, b });
    }
    const next = new Map(), pts = new Map();
    for (const E of edges.values()) {
      if (E.n !== 1) continue;
      (next.get(E.ka) || next.set(E.ka, []).get(E.ka)).push(E.kb);
      (next.get(E.kb) || next.set(E.kb, []).get(E.kb)).push(E.ka);
      pts.set(E.ka, { p: pos(E.a), n: nrm(E.a) }); pts.set(E.kb, { p: pos(E.b), n: nrm(E.b) });
    }
    const seen = new Set();
    let best = null;
    for (const k0 of next.keys()) {
      if (seen.has(k0)) continue;
      const keys = [];
      let prev = null, cur = k0;
      while (cur && !seen.has(cur)) {
        seen.add(cur); keys.push(cur);
        const nb = (next.get(cur) || []).filter((k) => k !== prev && !seen.has(k));
        prev = cur; cur = nb[0];
      }
      const loop = keys.map((k) => pts.get(k));
      let per = 0; for (let i = 0; i < loop.length; i++) per += Math.hypot(...sub(loop[i].p, loop[(i + 1) % loop.length].p));
      if (loop.length >= 4 && (!best || per > best.per)) best = { loop, per, closed: keys.length > 2 && next.get(keys[keys.length - 1]).includes(keys[0]) };
    }
    if (!best) return null;
    // simplifica: tira o ponto quase na reta entre os vizinhos (a peça é grande; o contorno fino não aparece)
    let L2 = best.loop.slice();
    for (let pass = 0; pass < 10 && L2.length > 12; pass++) {
      const keep = [];
      for (let i = 0; i < L2.length; i++) {
        const a = L2[(i + L2.length - 1) % L2.length].p, b = L2[i].p, c = L2[(i + 1) % L2.length].p, ac = sub(c, a), l = Math.hypot(...ac) || 1;
        const dv = Math.hypot(...cross(sub(b, a), ac)) / l;
        if (dv > 0.02 || i % 2 === 1 || (!best.closed && (i === 0 || i === L2.length - 1))) keep.push(L2[i]);
      }
      if (keep.length === L2.length) break;
      L2 = keep;
    }
    return { pts: L2, closed: best.closed };
  };
  // o polígono P (pontos 3D, fechado) cortado na altura yc: fica a parte de baixo (Sutherland–Hodgman numa reta só)
  const clipBelow = (P, yc) => {
    const out = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], ia = a[1] <= yc, ib = b[1] <= yc;
      if (ia) out.push(a);
      if (ia !== ib) { const f = (yc - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * f, yc, a[2] + (b[2] - a[2]) * f]); }
    }
    return out;
  };
  // o polígono do perfil (z, y) projetado na pele de um lado (s: o sinal do x): cada ponto, puxado 1,5 cm para dentro, acha o
  // triângulo de fora que o cobre (o retrovisor, além da lateral, não conta); o plano desse triângulo dá o x no próprio ponto
  const onSkin = (T, poly, s) => {
    const cz = poly.reduce((a, q) => a + q[0], 0) / poly.length, cy = poly.reduce((a, q) => a + q[1], 0) / poly.length;
    const at = (z, y, qz, qy) => {
      let best = null;
      for (const t of T) {
        const A = pos(I[t * 3]), B = pos(I[t * 3 + 1]), Cc = pos(I[t * 3 + 2]);
        const d = (B[1] - Cc[1]) * (A[2] - Cc[2]) + (Cc[2] - B[2]) * (A[1] - Cc[1]);
        if (Math.abs(d) < 1e-10) continue;
        const bc = (pz, py) => { const w0 = ((B[1] - Cc[1]) * (pz - Cc[2]) + (Cc[2] - B[2]) * (py - Cc[1])) / d, w1 = ((Cc[1] - A[1]) * (pz - Cc[2]) + (A[2] - Cc[2]) * (py - Cc[1])) / d; return [w0, w1, 1 - w0 - w1]; };
        const w = bc(qz, qy);
        if (w[0] < -1e-4 || w[1] < -1e-4 || w[2] < -1e-4) continue;
        const x = w[0] * A[0] + w[1] * B[0] + w[2] * Cc[0];
        if (Math.abs(x) > G.hw(qz) + 0.02 || (best && x * s <= best.x * s)) continue;
        const e = bc(z, y), na = nrm(I[t * 3]), nb = nrm(I[t * 3 + 1]), nc = nrm(I[t * 3 + 2]);
        best = { x, p: [e[0] * A[0] + e[1] * B[0] + e[2] * Cc[0], y, z], n: norm([0, 1, 2].map((c) => w[0] * na[c] + w[1] * nb[c] + w[2] * nc[c])) };
      }
      return best && { p: best.p, n: best.n };
    };
    // cada ponto, puxado 1,5 cm para dentro, acha a pele; sem pele ali (a soleira comprida que ficou na carroceria, o recorte do
    // arco, a quina sob o pé do retrovisor), o ponto vai para a pele mais perto — de 1 em 1 cm até 30 cm, para o meio, para cima,
    // para baixo, para a frente e para trás: a borda segue a beirada de verdade da chapa
    const pts = poly.map(([z, y]) => {
      const l = Math.hypot(cz - z, cy - y) || 1, dirs = [[(cz - z) / l, (cy - y) / l], [0, 1], [0, -1], [1, 0], [-1, 0]];
      const q = at(z, y, z + dirs[0][0] * 0.015, y + dirs[0][1] * 0.015);
      if (q) return q;
      for (let d = 0.01; d <= 0.3; d += 0.01) for (const [dz, dy] of dirs) { const r = at(z + dz * d, y + dy * d, z + dz * (d + 0.005), y + dy * (d + 0.005)); if (r) return r; }
      for (let d = 0.3; d <= 0.5; d += 0.01) { const r = at(z + dirs[0][0] * d, y + dirs[0][1] * d, z + dirs[0][0] * (d + 0.005), y + dirs[0][1] * (d + 0.005)); if (r) return r; }     // (o canto no recorte do arco: um chanfro)
        return null;
    });
    return { pts, closed: true };
  };
  for (const codeS of Object.keys(parts)) {
    const code = +codeS, pa = parts[code];
    if (pa.t === 2) continue;                                               // (para-choque: maciço o bastante)
    const th = code === 7 || code === 8 ? 0.035 : 0.05, jamb = (code >= 9 && code <= 12) || code >= 15;
    const skin = (mi) => used[mi] && !used[mi].s && /^(pintura|teto|pintura2|faixa|vidro|vidro_escuro|plastico|plastico_cinza|preto)$/.test(used[mi].n);
    const T = []; for (let t = 0; t < nt; t++) if (Pt[I[t * 3]] === code && skin(M[I[t * 3]])) T.push(t);
    // o contorno ({ p, n } por ponto; null = fora da pele). A PORTA: o polígono do perfil (segment) projetado na pele dela —
    // fechado e liso, o mesmo do corte. As outras peças: o laço das arestas de um triângulo só, que pode NÃO fechar (as malhas
    // de material diferente não se soldam: junção em T entre vidro, moldura e lataria) — o fecho falso não vira borda.
    const out = seg.outline && seg.outline[code];
    const C = out ? onSkin(T, out, Math.sign(pa.c[0]) || 1) : edgeLoop(T);
    if (!C) continue;
    const { pts, closed } = C, hit = pts.filter(Boolean);
    if (hit.length < 4) continue;
    // a ESPESSURA: na porta, para dentro na horizontal (−x do lado dela) — pelo normal, na moldura da janela que tomba para dentro
    // (tumblehome) a borda e o batente desciam inclinados e apareciam como cunhas escuras no pilar A e no friso do teto; nas outras
    // peças, pelo normal
    const sd = Math.sign(pa.c[0]) || 1, inward = (q, d) => (out ? [q.p[0] - sd * d, q.p[1], q.p[2]] : q.p.map((x, c) => x - q.n[c] * d));
    const inner = pts.map((q) => q && inward(q, th));
    const iH = inner.filter(Boolean), cen = iH.reduce((s, p) => [s[0] + p[0] / iH.length, s[1] + p[1] / iH.length, s[2] + p[2] / iH.length], [0, 0, 0]);
    const navg = norm(hit.reduce((s, q) => [s[0] + q.n[0], s[1] + q.n[1], s[2] + q.n[2]], [0, 0, 0]));
    const inN = out ? [-sd, 0, 0] : [-navg[0], -navg[1], -navg[2]];
    // a pele de DENTRO (o forro), em leque pelo centro. Na porta só da cintura para baixo — o painel; acima, a janela fica vazada
    // (antes o leque tapava o vidro: aberta, a porta era uma chapa escura inteira) — e o peitoril fecha o painel em cima
    // (o painel da porta é plástico CINZA, iluminado como a lataria: com o forro — o tipo "interior" do jogo, quase preto e sem luz —
    // a porta aberta era um recorte chapado; o capô e as tampas seguem com o forro)
    const yc = G.yBelt + 0.02, card = out ? clipBelow(iH, yc) : iH, cardM = out ? matIndex('plastico_cinza') : trim;
    if (card.length >= 3) {
      const cc = card.reduce((s, p) => [s[0] + p[0] / card.length, s[1] + p[1] / card.length, s[2] + p[2] / card.length], [0, 0, 0]);
      for (let i = 0; i < card.length; i++) { const j = (i + 1) % card.length; if (j === 0 && !closed && !out) continue; tri(cc, card[i], card[j], inN, cardM, code); }
    }
    if (out) {
      const sill = card.filter((p) => Math.abs(p[1] - yc) < 1e-6).sort((a, b) => a[2] - b[2]);
      if (sill.length >= 2) { const a = sill[0], b = sill[sill.length - 1]; quad(a, b, [b[0] + sd * th, yc, b[2]], [a[0] + sd * th, yc, a[2]], [0, 1, 0], cardM, code); }
    }
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      if ((j === 0 && !closed) || !pts[i] || !pts[j]) continue;
      const a = pts[i].p, b = pts[j].p, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], e = norm(sub(b, a));
      let o = sub(mid, cen); o = sub(o, e.map((x) => x * dot(o, e))); o = norm(o);
      quad(a, b, inner[j], inner[i], o, paint, code);                       // a borda (a espessura da peça), virada para fora
      // o BATENTE (peça 0: a carroceria em volta do vão), pela mesma volta, da pele 17 cm para dentro, virado para o meio do vão:
      // aberta a porta, a soleira e os pilares têm espessura e o vão tem fundo (antes se via através, entre a lataria e o interior).
      // Na porta, todo na cor do carro (o forro escuro na altura da janela parecia um buraco serrilhado no pilar); nas tampas da
      // van, forro na altura da janela e pintura embaixo.
      if (jamb) quad(a, b, inward(pts[j], 0.17), inward(pts[i], 0.17), [-o[0], -o[1], -o[2]], out || mid[1] <= G.yBelt + 0.02 ? paint : trim, 0);
    }
  }
  // ---- o INTERIOR (peça 0: a carroceria). Cavidade = faces viradas para dentro (aparece por uma abertura); bloco = para fora.
  const block = (x0, y0, z0, x1, y1, z1, m) => {
    quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], m);
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], m);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], m);
    quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], m);
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], m);
  };
  // (`gaps`: os trechos [z0, z1] sem lateral — os vãos das portas, em ordem)
  const tub = (x0, y0, z0, x1, y1, z1, m, gaps = []) => {
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, 1, 0], m);
    let za = z0;
    for (const [ga, gb] of [...gaps, [z1, z1]]) {
      const zb = Math.min(Math.max(ga, za), z1);
      if (zb > za + 0.01) {
        quad([x0, y0, za], [x0, y1, za], [x0, y1, zb], [x0, y0, zb], [1, 0, 0], m);
        quad([x1, y0, za], [x1, y1, za], [x1, y1, zb], [x1, y0, zb], [-1, 0, 0], m);
      }
      za = Math.max(za, gb);
    }
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, -1], m);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, 1], m);
  };
  const fr = parts[9] || parts[10], rr = parts[11] || parts[12];
  if (fr) {
    const z1 = flags.hasHood ? Math.min(fr.c[2] + fr.h[2], flags.zH) : fr.c[2] + fr.h[2], z0 = rr ? rr.c[2] - rr.h[2] : fr.c[2] - fr.h[2] - 0.5;
    const yF = G.ySill + 0.08, hw = Math.max(0.3, G.hw((z0 + z1) / 2) - 0.08), yb = G.yBelt;
    // o assoalho e as laterais por dentro — as laterais só FORA dos vãos: ali a parede é o painel da própria porta; com a lateral da
    // cabine no vão, a porta aberta dava numa chapa escura rente à lataria (um recorte chapado), não no assoalho e nos bancos
    const gaps = [fr, rr].filter(Boolean).map((p) => [p.c[2] - p.h[2], p.c[2] + p.h[2]]).sort((a, b) => a[0] - b[0]);
    tub(-hw, yF, z0, hw, yb - 0.05, z1, trim, gaps);
    block(-hw, yb - 0.25, z1 - 0.35, hw, yb - 0.02, z1, dark);              // o painel
    const zs = fr.c[2] - fr.h[2] * 0.15;                                     // os bancos da frente (assento e encosto)
    for (const s of [-1, 1]) {
      const xa = Math.min(s * hw * 0.85, s * hw * 0.12), xb = Math.max(s * hw * 0.85, s * hw * 0.12);
      block(xa, yF + 0.22, zs - 0.25, xb, yF + 0.36, zs + 0.25, seat);
      block(xa, yF + 0.36, zs - 0.33, xb, yb + 0.3, zs - 0.2, seat);
    }
    if (rr || z1 - z0 > 2) { const zb = rr ? rr.c[2] : z0 + 0.6; block(-hw * 0.9, yF + 0.2, zb - 0.3, hw * 0.9, yF + 0.34, zb + 0.25, seat); block(-hw * 0.9, yF + 0.34, zb - 0.4, hw * 0.9, yb + 0.25, zb - 0.28, seat); }
  }
  const hood = parts[7];
  if (hood) {                                                                // o cofre do motor e o motor
    const x = hood.h[0] * 0.88, z0 = hood.c[2] - hood.h[2] + 0.04, z1 = hood.c[2] + hood.h[2] - 0.12, y0 = Math.max(0.3, G.ySill + 0.1), y1 = hood.c[1] - 0.06;
    if (z1 > z0 + 0.2 && y1 > y0 + 0.15) { tub(-x, y0, z0, x, y1, z1, dark); block(-x * 0.55, y0, z0 + 0.12, x * 0.45, y1 - 0.12, z1 - 0.15, engine); block(-x * 0.4, y1 - 0.12, z0 + 0.22, x * 0.3, y1 - 0.07, z1 - 0.3, cover);
      block(-x * 0.85, y0, z1 - 0.1, x * 0.85, y1 - 0.08, z1 - 0.04, radi); }
  }
  const tr = parts[8];
  if (tr && (flags.sedan || flags.hatch)) {                                   // o fundo do porta-malas
    const x = tr.h[0] * 0.88, z0 = G.zR + 0.15, z1 = flags.sedan ? tr.c[2] + tr.h[2] - 0.05 : tr.c[2] + tr.h[2] + 0.55, y0 = Math.max(0.35, G.ySill + 0.15), y1 = Math.min(tr.c[1], G.yBelt) - 0.05;
    if (z1 > z0 + 0.2 && y1 > y0 + 0.1) tub(-x, y0, z0, x, y1, z1, trim);
  }
  if (parts[15] || parts[16]) {                                               // o baú do furgão
    const b = parts[15] || parts[16], hw = Math.max(0.4, G.hw(b.c[2] + 1) - 0.1);
    tub(-hw, b.c[1] - b.h[1] + 0.05, b.c[2] + 0.1, hw, b.c[1] + b.h[1] - 0.1, b.c[2] + 2.4, trim);
  }
  const nv = P.length / 3;
  return { P: Float32Array.from(P), N: Float32Array.from(N), Mt: Uint8Array.from(M), Pt: Uint8Array.from(Pt), Ix: nv > 65535 ? Uint32Array.from(I) : Uint16Array.from(I), nv, ni: I.length, nb: nt };
}

export { toTyped };
