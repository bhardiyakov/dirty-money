// ============================================================================
// Impact — a FÍSICA DOS IMPACTOS no corpo (docs/impactos.md). Nada aqui é velocidade inventada: tudo é MOMENTO (N·s) aplicado no ponto
// atingido do corpo físico (combat/PhysRagdoll.js, ~72 kg em 11 pedaços); quem espalha pelas juntas é o Havok.
//   BALA   p = √(2·m·E) — a massa do projétil (Weapons.g, gramas) e a energia na boca do cano (Weapons.E, J). 9 mm: 2,7 N·s;
//          5,56: 3,6; .357: 4,0; 7,62×39: 5,7; 7,62×51: 8,2; bago 00: 1,4 (8 bagos: 11). Numa pessoa inteira dá centímetros por
//          segundo: bala não arremessa ninguém. O que se vê é o pedaço leve (cabeça, braço) ir mais que o tronco, e o corpo desabar.
//   GOLPE  J = (1 + e) · μ · v, com μ = mg·mc / (mg + mc) — massa efetiva do golpe (Melee.me) e velocidade no contato (Melee.v), contra
//          a massa que o ponto atingido oferece (Config.impact.mass).
//   CARRO  o próprio Havok: o corpo encostado no para-choque, com a velocidade que tinha, e a colisão resolve (PhysRagdoll — rag.car).
//   VOO    quem sai de um veículo segue com a velocidade que o veículo tinha ANTES da batida (inércia).
//   EXPLOSÃO  o mesmo impulso por área em todo o corpo: o pedaço leve e largo ganha mais velocidade (Impact.BLAST).
// ============================================================================
const Impact = {
    get C() { return Config.impact; },
    // momento de UM projétil da arma (N·s)
    bullet(W) { return W && W.E && W.g ? Math.sqrt(2 * W.E * W.g / 1000) : 0; },

    // Momento do golpe M (Melee) na região dele; mul = força de quem bate.
    strike(M, mul = 1) {
        if (!M || !M.v) return 0;
        const C = this.C, mc = C.mass[M.at] || C.mass.chest, mu = M.me * mc / (M.me + mc);
        return (1 + C.e) * mu * M.v * Math.sqrt(Math.max(0.1, mul));              // (força ×k = energia ×k: velocidade ×√k)
    },
    // O golpe como impulso no mundo: {J, at}. (fx, fz) = para onde quem bate olha; `t` = quem leva (posição); floor = o chão dele.
    // M.side: para o lado do arco (−1 = da direita para a esquerda de quem bate), M.up: para cima.
    strikeAt(M, fx, fz, t, floor, mul = 1) {
        const p = this.strike(M, mul), sd = M.side || 0, up = M.up || 0, l = Math.hypot(1, sd, up);
        const x = (fx + fz * sd) / l, z = (fz - fx * sd) / l, y = up / l;
        return { J: { x: x * p, y: y * p, z: z * p }, at: { x: t.x - x * 0.12, y: floor + M.y, z: t.z - z * 0.12 } };
    },

    // Quem DESABA onde está (morreu de tiro, de golpe, no fogo, na borda da explosão): sem empurrão próprio — o momento do que o matou
    // (a bala: ent._shot.imp; o golpe: ent._blow), a velocidade que ele tinha (run) e a gravidade. → as opções do Ragdoll 'collapse'.
    collapse(ent, from, impact, run) {
        const imp = (ent._shot && ent._shot.imp) || ent._blow || (impact && impact.imp) || null, pos = ent.position;
        let dx = impact && impact.dx, dz = impact && impact.dz;
        if (!(dx || dz) && imp) { dx = imp.J.x; dz = imp.J.z; }
        if (!(dx || dz) && from) { dx = pos.x - from.x; dz = pos.z - from.z; }
        const l = Math.hypot(dx || 0, dz || 0) || 1;
        return { dx: (dx || 0) / l, dz: (dz || 0) / l, power: imp ? this.dv(Math.hypot(imp.J.x, imp.J.y, imp.J.z)) : 0, kind: 'collapse', imp, run, burst: impact && impact.burst, blast: !!(impact && impact.blast) };
    },
    // Explosão no ponto (x, z): o impacto em `p` (posição), a `k` da força do centro (0–1).
    burst(x, z, p, k) {
        const dx = p.x - x, dz = p.z - z, l = Math.hypot(dx, dz) || 1, v = 3 + 9 * k;
        return { dx: dx / l, dz: dz / l, power: v, blast: true, burst: { x, y: (typeof Relief !== 'undefined' ? Relief.at(x, z) : 0) + 0.35, z, v } };
    },

    // Quanto o corpo inteiro anda com o momento p (m/s), e se dá para segurar com um passo: o "ponto de captura" do pêndulo invertido
    // (Δv·√(h/g)) além do que um passo alcança = cai.
    dv(p) { return p / this.C.body; },
    // A velocidade angular (rad/s) que o momento p, na altura y, dá a quem está em pé (pêndulo sobre os pés: I = m·h²·1,25).
    omega(p, y) { const C = this.C; return p * y / (C.body * C.comH * C.comH * 1.25); },
    falls(p) { return this.dv(p) * Math.sqrt(this.C.comH / 9.81) > this.C.step; },

    // Velocidade de quem atravessa o para-brisa: a energia de romper o vidro sai da energia cinética dele.
    throughGlass(v) { return Math.sqrt(Math.max(0, v * v - 2 * this.C.glassJ / this.C.body)); },

    // Explosão: ganho de velocidade de cada pedaço em relação à média do corpo (área exposta ÷ massa; a média por massa dá 1).
    BLAST: { pelvis: 0.8, torso: 0.75, head: 1.2, uarm: 1.5, farm: 1.6, thigh: 1.15, shin: 1.5 },
};
