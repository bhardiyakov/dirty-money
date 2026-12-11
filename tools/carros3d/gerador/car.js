// Montagem de um veículo de rodas a partir de uma especificação
import { MeshBuilder } from './mesh.js';
import { makeBody, emitBody } from './body.js';
import { makeCabin, emitCabin } from './cabin.js';
import { wheel } from './parts.js';
import { Raycaster } from './raycast.js';
import { materialSet } from './materials.js';
import { m4t, m4ry, m4mul } from './math.js';

const PI = Math.PI;

// SUAVIZAR (dezembro/2026): os carros modernos saíam "quadradões" — ombro da lataria de raio pequeno, lateral quase reta, cantos da
// planta em quina e teto de borda viva. Sem mexer na especificação de cada um, o gerador arredonda: ombro maior (rt), lateral que
// recolhe mais em cima e embaixo (tumblehome e tuck), cantos da frente e de trás mais redondos na planta, capô e teto mais abaulados,
// borda do teto mais redonda. Quem é quadrado de propósito (os antigos, os utilitários, os blindados) fica como está: soft 0.
// Um modelo pode pedir outro tanto com `soft` na especificação (0 = como desenhado, 1 = o padrão).
const SOFT = typeof process !== 'undefined' && process.env && process.env.CAR_SOFT ? +process.env.CAR_SOFT : 2;
const BOXY = new Set(['quadradinho', 'suv_quadrado', 'hatch_80', 'sedan_70', 'brasilia', 'perua_antiga', 'kombi', 'van_furgao', 'swat_van', 'militar', 'caveirao', 'onibus', 'ambulancia', 'jipe_offroad', 'besouro', 'seda_classico', 'picape_grande']);
function softenBody(b, s) {
  const addR = (v, d) => (Array.isArray(v) ? v.map(([u, r]) => [u, r + d]) : (v ?? 0.12) + d);
  const plan = (p, def) => { const q = p || def; return { ...q, rx: q.rx * (1 + 0.22 * s), p: Math.max(2.0, q.p - 0.55 * s) }; };
  return {
    ...b,
    rt: addR(b.rt, 0.06 * s), crown: typeof b.crown === 'object' ? b.crown.map(([u, c]) => [u, c + 0.018 * s]) : (b.crown ?? 0.03) + 0.018 * s,
    tumble: (b.tumble ?? 0.03) + 0.026 * s, tuck: (b.tuck ?? 0.025) + 0.018 * s,
    plan: { front: plan(b.plan?.front, { rx: 0.35, p: 3.2 }), rear: plan(b.plan?.rear, { rx: 0.3, p: 3.2 }) },
    nTopArc: Math.max(b.nTopArc ?? 5, Math.round(5 + 2 * s)),
  };
}
function softenCabin(c, s) {
  if (!c || typeof c !== 'object') return c;
  return { ...c, roofR: (c.roofR ?? 0.07) + 0.035 * s, crown: (c.crown ?? 0.025) + 0.012 * s, fitBody: 0.8 };
}

// Converte especificação "amigável" (u = 0 traseira .. 1 frente) em contexto de construção
export function buildVehicle(spec, opts = {}) {
  const det = opts.detalhe ?? 1;
  const mb = new MeshBuilder();
  const L = spec.L, W = spec.W;
  const X = (u) => -L / 2 + u * L;
  const ctx = { spec, mb, L, W, X, det, opts, parts: [] };

  // rodas
  const wh = spec.wheels;
  if (wh) {
    const xf = X(wh.front), xr = X(wh.rear);
    const R = wh.R, tw = wh.w ?? 0.2;
    const zc = wh.z ?? W / 2 - (wh.inset ?? 0.03) - tw / 2;
    const ar = R + (wh.clear ?? 0.055);
    ctx.wheel = { xf, xr, R, tw, zc, ar };
    ctx.arches = [
      { x: xf, r: ar, y: R + (wh.archLift ?? 0) },
      { x: xr, r: ar, y: R + (wh.archLift ?? 0) },
      ...(wh.extraAxles || []).map((u) => ({ x: X(u), r: ar, y: R })),
    ];
  }

  // carroceria
  if (spec.body) {
    let bs = { L, W, ...spec.body, detail: det };
    const soft = spec.soft ?? (BOXY.has(spec.slug) ? 0 : SOFT);
    ctx.soft = soft;
    if (soft > 0 && !spec.body.sectionFn) bs = softenBody(bs, soft);
    if (ctx.arches && !bs.noArches) bs.arches = (bs.arches || []).concat(ctx.arches);
    const B = makeBody(bs);
    ctx.body = B;
    emitBody(mb, B, { mat: spec.body.mat || 'pintura', under: spec.body.under || 'chassi', capStart: spec.body.capStart, capEnd: spec.body.capEnd });
  }
  if (spec.cabin && ctx.body) {
    const cs = typeof spec.cabin === 'function' ? spec.cabin(ctx) : spec.cabin;
    const C = makeCabin(ctx.soft > 0 ? softenCabin(cs, ctx.soft) : cs, ctx.body);
    ctx.cabin = C;
    emitCabin(mb, C);
  }
  // raycaster preguiçoso sobre a malha atual
  let rc = null;
  ctx.rc = () => (rc ||= Raycaster.fromBuilder(mb));
  ctx.resetRc = () => { rc = null; };
  if (spec.details) spec.details(ctx);

  // nós
  const children = [{ name: 'carroceria', mesh: mb.build() }];
  if (wh && !wh.hidden) {
    // detalhe < 0,5 (jogo, visto de cima): pneu sem os sulcos modelados (o jogo desenha a banda de rodagem no shader) e menos gomos
    const lite = det < 0.5;
    const right = wheel({ R: wh.R, w: wh.w ?? 0.2, style: wh.style ?? 'liga5', rimMat: wh.rimMat, capMat: wh.capMat, whitewall: wh.whitewall, offroad: wh.offroad, caliper: wh.caliper, rimR: wh.rimR, dish: wh.dish, grooves: lite ? 0 : undefined, seg: Math.max(lite ? 12 : 14, Math.round((wh.seg ?? 26) * det)) });
    const wheelPrims = right.build();
    const { xf, xr, zc } = ctx.wheel;
    const axles = [['d', xf], ['t', xr], ...(wh.extraAxles || []).map((u, i) => ['t' + (i + 2), X(u)])];
    for (const [ax, x] of axles)
      for (const [sd, z] of [['e', -zc], ['d', zc]]) {
        const nm = `roda_${ax}${sd}`;
        children.push({
          name: nm,
          matrix: m4t(x, ctx.wheel.R, z),
          extras: { tipo: 'roda', eixo: ax === 'd' ? 'dianteiro' : 'traseiro', lado: sd === 'e' ? 'esquerdo' : 'direito', raio: ctx.wheel.R },
          children: [{ name: nm + '_giro', children: [{ name: nm + '_malha', matrix: sd === 'e' ? m4ry(PI) : null, mesh: wheelPrims }] }],
        });
      }
  }
  for (const p of ctx.parts) children.push(p);
  const materials = materialSet(spec.colors || {}, spec.matOverrides || {});
  const root = { name: spec.slug || 'veiculo', children, extras: spec.extras || {} };
  return { root, materials, ctx };
}
