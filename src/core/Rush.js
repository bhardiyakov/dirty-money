// ============================================================================
// Rush — ALTA VELOCIDADE: o quanto o jogador está correndo num veículo (k: 0 parado/na cidade, 1 em estrada) e PARA ONDE ele vai.
// A 100 km/h o mapa entra 6× mais rápido que a pé e cada pedestre fica 2 s na tela: montar tudo com o capricho de sempre é trabalho que
// ninguém vê e que atrasa os quadros. Quem lê:
//   • map/TerrainBuilder.js e core/ColliderStreamer.js — ahead(): carregam em volta de um ponto À FRENTE (lead s de viagem), então o
//     pedaço de mapa fica pronto antes de o carro chegar, aos poucos;
//   • lod/Horizon.js — bandK(): o miúdo e a vegetação de longe saem um pouco antes (com histerese: dois degraus, nada piscando);
//   • art/NpcGLB.js — on: só o NPC que está na câmera começa a ser montado (o de fora dela ficaria para trás antes de aparecer);
//   • vehicle/TrafficManager.js — on: o trânsito que ficou para trás é reposicionado na frente em vez de destruído e criado de novo.
// ============================================================================

const Rush = {
	k: 0, on: false, vx: 0, vz: 0,
	V0: 14, V1: 28,                    // m/s em que começa e em que está cheio (50 e 100 km/h)
	LEAD: 1.4, LEAD_MAX: 60,           // s de viagem adiantados no carregamento do mapa, até LEAD_MAX m
	BAND: 0.75,                        // × as faixas do miúdo e da vegetação em alta velocidade
	_p: { x: 0, z: 0 },

	update(dt, game) {
		const car = game.mode === 'car' && game.activeCar, v = car ? car.velocity : null;
		const vx = v ? v.x : 0, vz = v ? v.z : 0, a = 1 - Math.exp(-3 * dt);
		this.vx += (vx - this.vx) * a; this.vz += (vz - this.vz) * a;
		const sp = Math.hypot(this.vx, this.vz);
		this.k = Math.max(0, Math.min(1, (sp - this.V0) / (this.V1 - this.V0)));
		const on = this.on ? this.k > 0.2 : this.k > 0.45;
		if (on !== this.on) { this.on = on; if (typeof Horizon !== 'undefined') Horizon._radii(); }
	},
	// O ponto em volta do qual o mapa carrega: o foco, adiantado na direção da viagem. (O mesmo objeto a cada chamada.)
	ahead(x, z) {
		const P = this._p, sp = Math.hypot(this.vx, this.vz), d = Math.min(this.LEAD_MAX, sp * this.LEAD * this.k);
		P.x = sp > 0.1 ? x + this.vx / sp * d : x; P.z = sp > 0.1 ? z + this.vz / sp * d : z;
		return P;
	},
	bandK() { return this.on ? this.BAND : 1; },
};
