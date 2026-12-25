// ============================================================================
// Injury — O QUE ACONTECE COM QUEM CAI (Config.injury.outcome; docs/combate-arcade.md, "Desfechos"). Três desfechos, pela CAUSA:
//   • 'ko'    APAGOU (desmaio): fica imóvel no chão, sem sangrar, e ACORDA sozinho depois de um tempo (levanta, assustado, e foge).
//             Socos, pauladas, atropelamento leve, batida moderada, alguns tiros no corpo.
//   • 'agony' AGONIZANDO: no chão, se contorcendo e gemendo, SANGRANDO — sem socorro (a ambulância: world/Rescue.js) morre.
//             Tiro nos membros, facada, atropelamento leve/moderado, batida moderada.
//   • 'dead'  MORRE NA HORA: tiro na cabeça, muitos tiros em seguida, atropelamento forte, batida fatal (arremessado do carro), explosão.
// Caído e vivo (ko/agony) continua sendo ALVO: mais tiros (o corpo pula com a física — PhysRagdoll 'jolt') ou chutes (o mesmo empurrão
// do ragdoll do chute) acabam de matar.
// Também decide se um impacto que NÃO zerou a vida derruba de vez (knock: atropelamento leve, batida moderada).
// ============================================================================
const Injury = {
	stats: { dead: 0, ko: 0, agony: 0 },

	// A causa do golpe que zerou a vida (a chave de Config.injury.outcome).
	// kind: 'gun' | golpe do Melee ('punch', 'kick', 'swing', 'stab'…) | null; impact: { power, blast, kind } (arremesso); shot: o ponto da bala.
	cause(kind, impact, shot) {
		const I = Config.injury;
		if (kind === 'gun') {
			if (shot && shot.head) return 'head';
			const r = shot && shot.region;
			return r === 'leg' || r === 'graze' ? 'gun_limb' : 'gun_body';
		}
		if (kind === 'stab') return 'stab';
		if (kind) return 'melee';
		if (impact && impact.blast) return 'blast';
		if (impact && impact.kind === 'fall') return 'fall';
		if (impact && impact.power > 0) {
			if (impact.kind === 'eject' || impact.kind === 'bail' || impact.kind === 'crash') return impact.power >= I.crashHard ? 'crash_hard' : 'crash';
			return impact.power >= I.runHard ? 'run_hard' : impact.power >= I.runMod ? 'run_mod' : 'run_light';
		}
		return 'env';
	},

	// Sorteia um desfecho numa tabela { dead, ko, agony } (pesos).
	pick(T) {
		if (!T) return 'dead';
		const d = T.dead || 0, k = T.ko || 0, a = T.agony || 0, s = d + k + a;
		if (s <= 0) return 'dead';
		const r = Math.random() * s;
		return r < k ? 'ko' : r < k + a ? 'agony' : 'dead';
	},

	// O desfecho de quem acabou de zerar a vida. ent: o NPC (hp já abaixo de zero; _gunHits: os tiros recentes).
	outcome(ent, kind, impact) {
		const I = Config.injury;
		let o;
		if (!I || I.on === false) o = 'dead';
		else if (ent.hp < -I.overkill) o = 'dead';                                         // (rajada, fuzil à queima-roupa, explosão)
		else if (kind === 'gun' && ent._gunHits && ent._gunHits.n >= I.manyShots) o = 'dead';     // (muitos tiros em seguida)
		else o = this.pick(I.outcome[this.cause(kind, impact, ent._shot)]);
		this.stats[o]++;
		return o;
	},

	// Um impacto que NÃO zerou a vida (atropelamento leve, batida moderada): ao pousar, ainda pode apagar ou ficar agonizando.
	// null = levanta normalmente.
	knock(impact) {
		const K = Config.injury && Config.injury.on !== false && Config.injury.knock;
		if (!K || !impact || impact.blast) return null;
		const crash = impact.kind === 'eject' || impact.kind === 'bail' || impact.kind === 'crash';
		const T = crash ? K.crash : K.run;
		if (!T || !(impact.power >= T.min)) return null;
		const r = Math.random();
		return r < T.ko ? 'ko' : r < T.ko + T.agony ? 'agony' : null;
	},

	// Conta um tiro recente (para "muitos tiros"): a janela some depois de manyWin s sem levar bala (o update de quem leva desconta: left).
	gunHit(ent) {
		const W = Config.injury.manyWin || 6, G = ent._gunHits;
		if (!G) ent._gunHits = { n: 1, left: W };
		else { G.n++; G.left = W; }
	},
};
