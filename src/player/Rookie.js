// ============================================================================
// Rookie — PRIMEIRA VIAGEM: o castigo cresce com a experiência (100 Principles: "Errors Without Punishment", "Punishment",
// "Loss Aversion"; Fundamentals of Game Design, cap. 13: a punição deve ensinar, não expulsar o jogador novo).
// Até o nível 8, as 3 primeiras quedas (prisão ou morte) são mais leves:
//   • PRESO: o defensor público devolve as armas e a fiança cai pela metade (police/HeatStateMachine._processArrest);
//   • MORTO: o hospital cobra 15% em vez de 50% e os suprimentos ficam (Game._updateDeath).
// O aviso diz quantas sobram; a ficha, as estrelas e a condicional seguem iguais. Salvo no save (`rookie`).
// ============================================================================

const Rookie = {
    uses: 0, MAX: 3, LEVEL: 8,
    _lvl(g) { return g && g.skills ? g.skills.level : 1; },
    on(g) { return this.uses < this.MAX && this._lvl(g) < this.LEVEL; },
    used() { this.uses++; },
    left(g) { const n = this.MAX - this.uses; return n > 0 ? `${n === 1 ? 'resta 1 proteção' : `restam ${n} proteções`} de iniciante até o nível ${this.LEVEL}` : 'era a última proteção de iniciante'; },
    serialize() { return { uses: this.uses }; },
    load(s) { this.uses = s ? Math.max(0, s.uses | 0) : 0; },
};
