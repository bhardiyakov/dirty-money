// ============================================================================
// PhysRagdoll — o ARREMESSO COM FÍSICA DE VERDADE (Havok): no lugar do voo encenado do Ragdoll (arco + clipes prontos), o corpo vira
// 11 pedaços físicos ligados por juntas com limites, que caem, batem no chão, no meio-fio, na parede e no carro, e param do jeito que
// pararam. Cada queda sai diferente.
//
//   • OS PEDAÇOS saem da POSE DO MOMENTO (as matrizes do boneco 3D — Char3DActor._B): bacia (de quadril a quadril), tronco (cintura ao
//     pescoço), cabeça (esfera), braço e antebraço com a mão, coxa e canela com o pé — cápsulas com a massa de cada parte (~70 kg).
//   • AS JUNTAS (6 graus de liberdade, posição travada): cintura, pescoço, ombros e quadris giram com limites; cotovelos e joelhos só
//     dobram num eixo. Os limites valem a partir da pose do impacto.
//   • O IMPACTO (combat/Impact.js) entra como a natureza dá: a velocidade que o corpo já tinha + o MOMENTO (N·s) no ponto atingido (bala,
//     golpe), a onda da explosão, ou o próprio CARRO — corpo do Havok — batendo nele (o corpo nasce encostado na lataria: as pernas são
//     pegas primeiro, ele roda por cima do capô, sobe no para-brisa). impulse() vale também com o corpo já voando ou no chão.
//   • O CHÃO: o plano do mundo é plano, o relevo não está no Havok — um pedaço de chão (12 × 12 m, 1 m por célula, na altura de
//     Relief.floor) nasce debaixo de quem cai e o acompanha. Os prédios e muros vêm do ColliderStreamer; os carros já são corpos.
//   • DE VOLTA AOS OSSOS: a cada quadro, cada osso segue o pedaço dele (Char3DActor._pose → PhysRagdoll.write). O ator (posição, rumo)
//     fica parado enquanto o corpo voa; quando o corpo PARA (tudo quase sem velocidade por 0,4 s, ou 5 s no máximo), a pose final fica
//     CONGELADA no mundo (actor._ragPose): o morto fica exatamente como caiu; quem vive levanta dela (o Ragdoll toca o 'getup' ou o
//     'getup_f' — de bruços se o peito ficou para baixo — e a troca mistura as poses: Config.art.char3d.fadeFall).
//   • ORÇAMENTO: até `max` corpos ao mesmo tempo (`maxLow` no celular/gráfico baixo), só a até `radius` m da câmera e só com o boneco 3D
//     à mostra; fora disso, o arremesso encenado de sempre.
//   • SEGURADO (Stealth — arrastar pelos pés, levar no ombro): PhysRagdoll.hold(ator) monta o corpo da pose em que está (deitado),
//     parado; pin(chave, osso, ponto) prende aquele osso a uma ÂNCORA cinemática (sem colisão) por uma junta esférica, e movePin leva a
//     âncora (às mãos do jogador, ao ombro) a cada quadro — o resto do corpo é a física (balança, arrasta no chão, bate na parede).
//     blocker(ponto) põe uma cápsula cinemática no lugar do tronco do jogador (o corpo pendurado nas costas não atravessa ele).
//     release(velocidade) solta tudo: o corpo cai e assenta como no arremesso (update → done → finish).
//   Config.ragdoll.phys = { on, max, maxLow, radius, settle, maxTime, held, … }      `?ragfisica=0` desliga.
// ============================================================================

const PhysRagdoll = {
	get C() { return (typeof Config !== 'undefined' && Config.ragdoll && Config.ragdoll.phys) || {}; },
	get on() {
		if (this._q === undefined) this._q = /[?&]ragfisica=0\b/.test(typeof location !== 'undefined' ? location.search : '');
		return !this._q && this.C.on !== false;
	},
	RAG: 64,                        // bit de colisão dos pedaços (os carros usam 1 e 2, os barcos 4, as muretas 8, o chão do mar 16)
	WORLD: 32,                      // o retalho de chão e os muros de cada corpo: só ele bate neles
	live: new Set(),
	now: 0,                                                                 // seconds the world has run (Game._update: not in the pause menu, nor inside a shop)
	stats: { started: 0, ended: 0, skipped: 0, maxLive: 0, lastWhy: '' },

	// O boneco 3D deste ator (jogador ou NPC), se está à mostra com pose.
	char3dOf(actor) {
		const g = typeof Char3D !== 'undefined' && Char3D._game;
		if (g && g.player && g.player.actor === actor) { const C = g.player.char3d; return C && C.shown && C._poseN && C.model ? C : null; }
		return typeof Char3D !== 'undefined' && Char3D.shownOf ? Char3D.shownOf(actor) : null;
	},

	// Tenta começar o arremesso físico do Ragdoll `rag` (com a direção e a velocidade já calculadas). null = segue o encenado.
	// Cabe um corpo físico para este ator ali? Devolve null se cabe, ou o motivo de não caber (o mesmo crivo do start). Quem morre de
	// tiro pergunta antes: se não cabe, cai com o clipe 'dead' de sempre (o arremesso encenado não sabe só desabar).
	why(actor, p) {
		if (!this.on) return 'desligado';
		const g = typeof Char3D !== 'undefined' && Char3D._game, scene = g && g.scene;
		if (!g || !g.physics || !g.physics.ready || !scene || !scene.getPhysicsEngine || !scene.getPhysicsEngine()) return 'sem Havok';
		// (corpos órfãos — o dono sumiu do mundo no meio do voo e ninguém mais chama o update —: fora, para não ocupar vaga nem simular à toa.
		//  Counted in time of the game: by the clock on the wall, a pause or a frame of 1.5 s took away a body that was still falling)
		for (const L of [...this.live]) if (this.now - L.lastT > 1.5) L.dispose();
		const C = this.C, low = (typeof Graphics !== 'undefined' && (Graphics.minimal || Graphics.level === 'low')) || (typeof TouchControls !== 'undefined' && TouchControls.active);
		if (this.live.size >= (low ? C.maxLow || 2 : C.max || 6)) return 'orçamento';
		if (!this.char3dOf(actor)) return 'sem boneco 3D';
		const cam = scene.activeCamera;
		if (cam && Math.hypot(cam.globalPosition.x - p.x, cam.globalPosition.z - p.z) > (C.radius || 45)) return 'longe';
		return null;
	},
	can(actor, p) { return !!actor && !!p && !this.why(actor, p); },

	start(rag) {
		const w = this.why(rag.av.actor, rag.av.pos);
		if (w) { this.stats.skipped++; this.stats.lastWhy = w; return null; }
		const scene = Char3D._game.scene, C3 = this.char3dOf(rag.av.actor);
		// (os clipes do chão — deitar, levantar, morto — pedidos ao gerador AGORA: quando o corpo assentar eles já estão lá, e a mistura
		//  sai da pose física direto para eles, sem esperar o Worker)
		if (C3.model && C3.model.clip) for (const k of ['lie', 'lie_f', 'getup', 'getup_f', 'dead']) { try { C3.model.clip(k + ':none'); } catch (e) { /* (o gerador não tem) */ } }
		let inst = null;
		try { inst = new PhysRagdollInst(scene, C3, rag); }
		catch (e) { console.error('[RAGDOLL] física falhou, segue o encenado:', e && e.message); if (inst) inst.dispose(); return null; }
		this.live.add(inst);
		this.stats.started++; this.stats.maxLive = Math.max(this.stats.maxLive, this.live.size);
		return inst;
	},

	// NA CARGA: a primeira forma de cada tipo no Havok custa 3× a seguinte (o navegador compila o wasm na 1ª chamada) e o perfil da cabine
	// de cada modelo de carro sai de ler a malha dele (2–4 ms): os dois caíam no quadro do primeiro atropelamento (~35 ms). Nada fica no mundo.
	warm(scene) {
		if (!this.on || !scene.getPhysicsEngine || !scene.getPhysicsEngine()) return;
		const V3 = BABYLON.Vector3, T = BABYLON.PhysicsMotionType.STATIC, dn = V3.Up().scale(-800), drop = [];
		const body = (shape, node = new BABYLON.TransformNode('ragWarm', scene)) => {
			node.position.copyFrom(dn); node.computeWorldMatrix(true);
			const b = new BABYLON.PhysicsBody(node, T, false, scene);
			b.shape = shape; drop.push(b, shape, node);
			return b;
		};
		const a = body(new BABYLON.PhysicsShapeCapsule(V3.Zero(), V3.Up(), 0.1, scene)), b = body(new BABYLON.PhysicsShapeSphere(V3.Zero(), 0.1, scene));
		body(new BABYLON.PhysicsShapeBox(V3.Zero(), BABYLON.Quaternion.Identity(), V3.One(), scene));
		a.computeMassProperties();
		const cn = new BABYLON.Physics6DoFConstraint({ pivotA: V3.Zero(), pivotB: V3.Zero(), axisA: V3.Right(), axisB: V3.Right(), perpAxisA: V3.Up(), perpAxisB: V3.Up() },
			[{ axis: BABYLON.PhysicsConstraintAxis.LINEAR_X, minLimit: 0, maxLimit: 0 }], scene);
		a.addConstraint(b, cn);
		const g = BABYLON.MeshBuilder.CreateGround('ragWarm', { width: 1, height: 1, subdivisions: 2 }, scene);
		body(new BABYLON.PhysicsShapeMesh(g, scene), g);
		const cab = this.cabShape(scene, 'warm', 0, [[-1, 0.5], [1, 0.5]], 0.5, 0, 0);
		body(cab.shape);
		this._cabs.delete('warm|0');
		cn.dispose();
		for (const o of drop) o.dispose();
		for (const k of cab.kids) k.dispose();
		if (typeof CarArt3D !== 'undefined' && CarArt3D._defs) for (const id of Object.keys(CarArt3D._defs)) { try { CarArt3D.profileOf(id); } catch (e) { /* (sem malha: calcula na hora) */ } }
	},

	// A forma da cabine (fatias convexas, _cabin), guardada por modelo e altura: são até 12 cascos, ~5 ms por atropelamento. Quem usa não
	// a destrói; passou de CABS, sai a mais antiga que nenhum corpo de agora usa.
	// A altura (y0: a suspensão, a ladeira) muda sem parar: serve a do mesmo modelo a até CAB_DY, e o corpo da cabine desce ou sobe o que falta.
	CABS: 24, CAB_DY: 0.15, _cabs: new Map(),
	cabShape(scene, key, y0, P, w, lo, h) {
		const L = this._cabs;
		for (const [k, o] of L) if (o.key === key && o.scene === scene && Math.abs(o.y0 - y0) <= this.CAB_DY) { L.delete(k); L.set(k, o); return o; }
		const it = this._cabSteps(scene, key, y0, P, w, lo, h);
		let r = it.next(); while (!r.done) r = it.next();
		return r.value;
	},
	// O CARRO DO JOGADOR correndo: a forma dele fica pronta antes do primeiro atropelamento, uma fatia por quadro.
	prep(v) {
		if (!this.on || !v || !v.body) return;
		const J = this._prep;
		if (J && J.v === v) { if (J.it && J.it.next().done) J.it = null; if (J.it || ++J.n % 30) return; }
		if (J && J.it) while (!J.it.next().done);                                         // (trocou de carro no meio: termina a do outro)
		const S = this.cabSpec(v), scene = Char3D._game && Char3D._game.scene;
		let it = null;
		if (S && scene && ![...this._cabs.values()].some((o) => o.key === S.key && o.scene === scene && Math.abs(o.y0 - S.y0) <= this.CAB_DY / 2)) it = this._cabSteps(scene, S.key, S.y0, S.P, S.w, S.lo, S.h);
		if (J && J.v === v) J.it = it; else this._prep = { v, it, n: 0 };
	},
	*_cabSteps(scene, key, y0, P, w, lo, h) {
		const L = this._cabs;
		const shape = new BABYLON.PhysicsShapeContainer(scene), kids = [];
		for (let i = 0; i + 1 < P.length; i++) {
			const [z0, a] = P[i], [z1, b] = P[i + 1];
			if (z1 - z0 < 0.02 || Math.max(a, b) < h) continue;
			const wa = w * (1 - 0.3 * Math.max(0, Math.min(1, a - h - 0.2))), wb = w * (1 - 0.3 * Math.max(0, Math.min(1, b - h - 0.2)));   // (a cabine afina para o teto)
			const at = Math.max(a, lo + 0.02), bt = Math.max(b, lo + 0.02), f = new BABYLON.Mesh('ragFatia', scene), vd = new BABYLON.VertexData();
			vd.positions = [-w, lo, z0, w, lo, z0, -w, lo, z1, w, lo, z1, -wa, at, z0, wa, at, z0, -wb, bt, z1, wb, bt, z1];
			vd.indices = [0, 1, 2, 1, 3, 2, 4, 6, 5, 5, 6, 7, 0, 4, 1, 1, 4, 5, 2, 3, 6, 3, 7, 6, 0, 2, 4, 2, 6, 4, 1, 5, 3, 3, 5, 7]; vd.applyToMesh(f);
			const k = new BABYLON.PhysicsShapeConvexHull(f, scene);
			k.material = { friction: 0.35, restitution: 0 };                                // (vidro e lata)
			k.filterMembershipMask = 128; k.filterCollideMask = this.RAG;
			shape.addChild(k); kids.push(k); f.dispose();
			yield;
		}
		shape.filterMembershipMask = 128; shape.filterCollideMask = this.RAG;
		const e = { scene, key, y0, shape, kids };
		L.set(key + '|' + y0, e);
		if (L.size > this.CABS) {
			const busy = new Set([...this.live].map((r) => r.cab && r.cab.shape));
			for (const [k, o] of L) if (o !== e && !busy.has(o.shape)) { L.delete(k); if (o.scene === scene) { o.shape.dispose(); for (const q of o.kids) q.dispose(); } break; }
		}
		return e;
	},

	// As fatias da lataria de um veículo (traseira → frente: [z, topo]), ou null: moto, barco, carro alto.
	cabSpec(v) {
		const S = v.spec || {}, h = (S.bodyH || 0.8) / 2;
		if (v.isBike || v.isBoat || S.noCabin || h > 0.6 || !v.body) return null;
		// O FEITIO vem do modelo desenhado (CarArt3D.profileOf): fatias da traseira à frente, do alto da caixa do carro até a lataria. Sem
		// modelo 3D, um perfil médio de sedã. A batida em si (o para-choque) segue sendo com a caixa do carro, que tem a massa dele.
		const V = v.visual, F = V && V.modelId && typeof CarArt3D !== 'undefined' ? CarArt3D.profileOf(V.modelId) : null, L = S.len || 4, hz = (L - 0.3) / 2;
		const p = v.body.position, y0 = F ? V.y - 1.5 + (typeof Relief !== 'undefined' ? Relief.floor(p.x, p.z) : 0) - p.y : h;
		const P = F ? F.top.map((t, i) => { const z = Math.max(-hz, Math.min(hz, (i * F.dz - F.hl) * V.k)); return [z, Math.min(y0 + t * V.k, h + (hz - Math.abs(z)) * 1.2)]; })
			: [[-0.38 * L, h], [-0.24 * L, h + 0.5], [0.04 * L, h + 0.5], [0.2 * L, h]];
		// (rente às pontas ela desce até a caixa: quem leva a pancada do para-choque é a caixa, que perde velocidade com ela)
		const w = F ? F.hw * V.k * 0.92 : (S.wid || 1.8) * 0.4;
		return { key: [F ? V.modelId : '', F ? V.k : 1, h, L, w].join(), y0, P, w, lo: h - 0.12, h };
	},

	// SEGURAR o corpo deitado deste ator (arrastar, carregar): o ragdoll físico parado na pose de agora. null = não cabe (sem Havok, sem
	// boneco 3D à mostra, orçamento) — quem chama segue o arrasto antigo. `profile` (opcional): o tônus ('unconscious' | 'dead',
	// Config.ragdoll.phys.tone.profiles; sem ele, 'dead').
	hold(actor, pos, profile) {
		if (!actor || !pos) return null;
		if (actor._ragInst) {
			if (!actor._ragInst.hold) return null;
			actor._ragInst.setProfile(profile);
			return actor._ragInst;
		}
		return this.start({ av: { actor, pos }, kind: 'held', profile });
	},

	// Char3DActor._pose (no fim): os ossos seguem os pedaços (voando) ou a pose congelada (no chão, morto ou antes de levantar).
	write(C3) {
		const a = C3.actor;
		if (a._ragInst) { a._ragInst.write(C3); return true; }
		const P = a._ragPose;
		if (!P) return false;
		// Só larga quando o ATOR e o BONECO saíram do chão (levantou, nasceu de novo):
		//  • o boneco — o clipe novo pode ainda estar chegando do gerador, e aí o boneco segura o anterior: largar pelo clipe do ator
		//    mostrava esse anterior cru por um quadro (o estalo de quase 1 m ao começar a levantar);
		//  • o ator — o boneco às vezes mostra a parada no lugar de um clipe ainda chegando (o corpo saiu de vista e voltou, trocou de
		//    nível de detalhe): largar por ela fazia o morto perder a pose da queda e tocar o 'dead' do começo (o "flick").
		const n = C3._curK && C3._curK.key ? C3._curK.key.split(':')[0] : '', c = a.clip && a.clip.name;
		if (!PhysRagdoll.HOLD.test(n) && !PhysRagdoll.HOLD.test(c || '')) { a._ragPose = null; return false; }
		PhysRagdoll.pointsToBones(C3, P);
		return true;
	},
	HOLD: /^(flail|tumble|lie|lie_f|dead)$/,

	// Os 4 pontos de cada osso (a origem e as pontas dos 3 eixos, ×AX unidades), no MUNDO → as linhas 3×4 de C3._B (espaço do corpo).
	AX: 10,
	pointsToBones(C3, W) {
		const B = C3._B, inv = this._inv || (this._inv = new BABYLON.Matrix()), v = this._v || (this._v = new BABYLON.Vector3()), o = this._o || (this._o = new BABYLON.Vector3());
		// (o nó do boneco já no lugar DESTE quadro — o _place roda depois do _pose: sem ele, os ossos sairiam um quadro atrasados em
		//  relação ao ator que anda junto com a bacia)
		if (C3._place && C3.actor) C3._place(C3.actor);
		C3.root.computeWorldMatrix(true).invertToRef(inv);
		const u = C3.model.unit * (C3._sc || 1), k = 1 / (u * this.AX);
		for (let b = 0; b < 16; b++) {
			const s = b * 12;           // 4 pontos × 3
			o.set(W[s], W[s + 1], W[s + 2]); BABYLON.Vector3.TransformCoordinatesToRef(o, inv, o);
			const d = b * 12;
			B[d + 3] = o.x / u; B[d + 7] = o.z / u; B[d + 11] = o.y / u;            // (do nó para o corpo: x, y ↔ z, ÷ unidade)
			for (let i = 0; i < 3; i++) {
				const q = s + 3 + i * 3;
				v.set(W[q], W[q + 1], W[q + 2]); BABYLON.Vector3.TransformCoordinatesToRef(v, inv, v);
				B[d + i] = (v.x - o.x) * k; B[d + 4 + i] = (v.z - o.z) * k; B[d + 8 + i] = (v.y - o.y) * k;
			}
		}
		// (o que estava na mão some enquanto o corpo é da física: a arma não fica boiando)
		if (C3.props) for (const [, P] of C3.props) if (P && P.mesh && P.mesh.isEnabled()) P.mesh.setEnabled(false);
	},
	// How far bone `b` is bent from bone `a`, around the X of `a` (rad, 0 = straight): the elbow bends to +, the knee to −.
	bend(B, a, b) {
		const A = a * 12, C = b * 12;
		return Math.atan2(B[A + 2] * B[C + 1] + B[A + 6] * B[C + 5] + B[A + 10] * B[C + 9], B[A + 1] * B[C + 1] + B[A + 5] * B[C + 5] + B[A + 9] * B[C + 9]);
	},
	// As linhas de C3._B (a pose de agora) → os 4 pontos de cada osso no mundo.
	bonesToPoints(C3, W) {
		const B = C3._B, AX = this.AX, p = this._p || (this._p = new BABYLON.Vector3());
		for (let b = 0; b < 16; b++) {
			const d = b * 12, s = b * 12, x = B[d + 3], y = B[d + 7], z = B[d + 11];
			C3.bodyPt(x, y, z, p); W[s] = p.x; W[s + 1] = p.y; W[s + 2] = p.z;
			for (let i = 0; i < 3; i++) {
				C3.bodyPt(x + B[d + i] * AX, y + B[d + 4 + i] * AX, z + B[d + 8 + i] * AX, p);
				W[s + 3 + i * 3] = p.x; W[s + 4 + i * 3] = p.y; W[s + 5 + i * 3] = p.z;
			}
		}
		return W;
	},
};

// Os pedaços: [nome, osso de onde sai, osso onde chega (ou null), raio (m), massa (kg), prolongar além do fim (m)]. Os ossos (Char3D.BONE):
// 0 raiz, 1 bacia, 2 peito (cintura), 3 cabeça (pescoço), 4–6 braço/antebraço/mão D, 7–9 coxa/canela/pé D, 10–12 e 13–15 os da esquerda.
PhysRagdoll.PARTS = [
	['pelvis', 7, 13, 0.11, 11, 0],
	['torso', 2, 3, 0.14, 22, 0],
	['head', 3, null, 0.11, 5, 0],
	['uarmR', 4, 5, 0.05, 2.2, 0], ['farmR', 5, 6, 0.045, 1.8, 0.09],
	['uarmL', 10, 11, 0.05, 2.2, 0], ['farmL', 11, 12, 0.045, 1.8, 0.09],
	['thighR', 7, 8, 0.075, 8, 0], ['shinR', 8, 9, 0.055, 4.5, 0.07],
	['thighL', 13, 14, 0.075, 8, 0], ['shinL', 14, 15, 0.055, 4.5, 0.07],
];
// Cada osso segue um pedaço (o índice em PARTS).
PhysRagdoll.BONE_PART = [0, 0, 1, 2, 3, 4, 4, 7, 8, 8, 5, 6, 6, 9, 10, 10];
// As juntas: [pedaço A, pedaço B, osso da junta, limites (rad) [eixo lateral, eixo da frente, eixo do membro] ([min, max] ou 0 = travado)].
// O eixo lateral dobra (flexão), o da frente abre (para o lado), o do membro torce.
// O 5º campo é o GRUPO (Config.ragdoll.phys.tone: rom, joints) — de lá saem a amplitude e o tônus; os limites daqui são a reserva.
PhysRagdoll.JOINTS = [
	[0, 1, 2, [[-0.5, 0.8], [-0.35, 0.35], [-0.35, 0.35]], 'waist'],          // cintura
	[1, 2, 3, [[-0.6, 0.6], [-0.4, 0.4], [-0.7, 0.7]], 'neck'],               // pescoço
	[1, 3, 4, [[-1.6, 1.6], [-1.4, 1.4], [-0.9, 0.9]], 'shoulder'],           // ombro D
	[3, 4, 5, ['elbow', 0, 0], 'elbow'],                                      // cotovelo D
	[1, 5, 10, [[-1.6, 1.6], [-1.4, 1.4], [-0.9, 0.9]], 'shoulder'],          // ombro E
	[5, 6, 11, ['elbow', 0, 0], 'elbow'],                                     // cotovelo E
	[0, 7, 7, [[-1.5, 0.6], [-0.7, 0.5], [-0.5, 0.5]], 'hip'],                // quadril D
	[7, 8, 8, ['knee', 0, 0], 'knee'],                                        // joelho D
	[0, 9, 13, [[-1.5, 0.6], [-0.7, 0.5], [-0.5, 0.5]], 'hip'],               // quadril E
	[9, 10, 14, ['knee', 0, 0], 'knee'],                                      // joelho E
];
// O grupo de massa de cada pedaço (Config.ragdoll.phys.tone.mass).
PhysRagdoll.MASS_KEY = { pelvis: 'pelvis', torso: 'torso', head: 'head', uarmR: 'uarm', uarmL: 'uarm', farmR: 'farm', farmL: 'farm', thighR: 'thigh', thighL: 'thigh', shinR: 'shin', shinL: 'shin' };

class PhysRagdollInst {
	constructor(scene, C3, rag) {
		this.scene = scene; this.C3 = C3; this.rag = rag; this.actor = C3.actor;
		this.t = 0; this.still = 0; this.grounded = false; this.done = false; this.lastT = PhysRagdoll.now;
		this.hold = rag.kind === 'held'; this.pins = new Map();
		const C = PhysRagdoll.C, B = C3._B, V3 = BABYLON.Vector3, Q = BABYLON.Quaternion, H = C.held || {};
		const raw = (b) => C3.bodyPt(B[b * 12 + 3], B[b * 12 + 7], B[b * 12 + 11], new V3());
		// os eixos do corpo no mundo (lateral, frente, cima) — o quadro das juntas
		const o = raw(1), side = C3.bodyPt(B[15] + 1, B[19], B[23]).subtract(o).normalize(), fwd = C3.bodyPt(B[15], B[19] + 1, B[23]).subtract(o).normalize();
		// de onde ele sai, se não é da pose de agora: rag.pose = { h (m acima do chão), pitch (rad: debruçado para a frente) } — o corpo
		// que atravessa o para-brisa ou passa por cima do guidão; e o recuo para fora da lataria do carro que o atinge (_clear)
		const off = new V3(0, (rag.pose && rag.pose.h) || 0, 0), qp = rag.pose && rag.pose.pitch ? Q.RotationAxis(side, rag.pose.pitch) : null;
		const xf = (p) => { if (qp) { p.subtractInPlace(o); p.rotateByQuaternionToRef(qp, p); p.addInPlace(o); } return p.addInPlace(off); };
		if (qp) fwd.rotateByQuaternionToRef(qp, fwd);
		if (rag.car) this._clear(raw, rag.car, off);
		const J = (b) => xf(raw(b));
		const boneX = (b) => {
			const d = b * 12, v = C3.bodyPt(B[d + 3] + B[d], B[d + 7] + B[d + 4], B[d + 11] + B[d + 8], new V3()).subtract(raw(b)).normalize();
			if (qp) v.rotateByQuaternionToRef(qp, v);
			return v;
		};
		this.parts = [];
		this.nodes = [];
		const TN = C.tone || {}, MS = TN.mass || {};
		for (const [name, b0, b1, r, mass0, ext] of PhysRagdoll.PARTS) {
			const mass = MS[PhysRagdoll.MASS_KEY[name]] || mass0;
			const A = J(b0);
			let Bp;
			if (b1 === null) Bp = A.add(J(3).subtract(J(2)).normalize().scale(0.13));          // (a cabeça: o centro acima do pescoço)
			else Bp = J(b1);
			if (ext > 0) Bp = Bp.add(Bp.subtract(A).normalize().scale(ext));
			const node = new BABYLON.TransformNode('rag_' + name, scene);
			const mid = b1 === null ? Bp : A.add(Bp).scale(0.5), dir = Bp.subtract(A), len = dir.length();
			node.position.copyFrom(mid);
			node.rotationQuaternion = new Q();
			if (b1 !== null && len > 1e-4) Q.FromUnitVectorsToRef(V3.Up(), dir.scale(1 / len), node.rotationQuaternion);
			node.computeWorldMatrix(true);
			const body = new BABYLON.PhysicsBody(node, BABYLON.PhysicsMotionType.DYNAMIC, false, scene);
			const half = Math.max(0.01, len / 2 - r * 0.5);
			const shape = b1 === null ? new BABYLON.PhysicsShapeSphere(V3.Zero(), r, scene) : new BABYLON.PhysicsShapeCapsule(new V3(0, -half, 0), new V3(0, half, 0), r, scene);
			shape.material = { friction: this.hold ? H.friction || 0.45 : C.friction || 0.8, restitution: C.restitution || 0.05 };      // (arrastado: escorrega no chão)
			shape.filterMembershipMask = PhysRagdoll.RAG;
			shape.filterCollideMask = ~Buoyancy.FLOOR & (rag.car || rag.from ? ~0 : ~(1 | 2));   // (sem carro na história: nasce sem bater em carro — pode estar encostado num; o chão é o retalho, e não o plano do mundo: no mar ele afunda)
			body.shape = shape;
			const mp = body.computeMassProperties();                                             // (a inércia da forma, na massa do pedaço)
			const I = mp.inertia.scale(mass / mp.mass), least = (TN.inertiaFloor || 0) * Math.max(I.x, I.y, I.z);
			body.setMassProperties({ mass, inertia: new V3(Math.max(I.x, least), Math.max(I.y, least), Math.max(I.z, least)) });
			body.setLinearDamping(this.hold ? H.linDamp || 0.25 : C.linDamp || 0.05);
			body.setAngularDamping(this.hold ? H.angDamp || 2.5 : C.angDamp || 0.8);
			this.parts.push({ name, node, body, shape, mass, half: b1 === null ? 0 : half, p0: node.position.clone(), q0: node.rotationQuaternion.clone() });
			this.nodes.push(node);
		}
		// as juntas (no quadro do corpo: lateral, frente; cada lado com o quadro levado ao espaço do pedaço)
		this.joints = [];
		const AXIS = BABYLON.PhysicsConstraintAxis, K = C.kneeSign || 1;
		const ROM = TN.rom || {}, JG = TN.joints || {};
		this.jinfo = [];
		for (const [ia, ib, bj, lim, grp] of PhysRagdoll.JOINTS) {
			const A = this.parts[ia], Bq = this.parts[ib], P = J(bj);
			const loc = (part, w, dir) => {
				const inv = part.node.getWorldMatrix().clone().invert();
				return dir ? V3.TransformNormal(w, inv).normalize() : V3.TransformCoordinates(w, inv);
			};
			const L = [{ axis: AXIS.LINEAR_X, minLimit: 0, maxLimit: 0 }, { axis: AXIS.LINEAR_Y, minLimit: 0, maxLimit: 0 }, { axis: AXIS.LINEAR_Z, minLimit: 0, maxLimit: 0 }];
			const R = ROM[grp], G = JG[grp] || {}, hinge = lim[0] === 'elbow' || lim[0] === 'knee';
			// (o batente macio: só com limK > 0 — senão o limite é rígido, como o Havok faz por padrão)
			const soft = (o) => { if (G.limK > 0) { o.stiffness = G.limK; o.damping = G.limD || 0; } return o; };
			const s = lim[0] === 'knee' ? K : -K;
			let th0 = 0, rest = null, axis = side, perp = fwd;
			if (hinge) {
				// dobra só num eixo, para um lado (o joelho para trás, o cotovelo para a frente). A amplitude é ABSOLUTA (do membro reto):
				// o quanto já estava dobrado na montagem (th0, dos ossos) sai do limite — senão quem caiu de joelho dobrado não esticava mais.
				// The axis is the one the limb bends around (the X of the bone above), not the trunk's: with the phone at the ear or an arm
				// waving the two are 50 to 86 degrees apart, and the forearm would bend sideways.
				const ba = PhysRagdoll.PARTS[ia][1];
				axis = boneX(ba); perp = V3.Cross(P.subtract(J(ba)), axis).normalize();
				th0 = (lim[0] === 'knee' ? -1 : 1) * PhysRagdoll.bend(B, ba, bj);
				const fl = R && R.flex > 0 ? R.flex : 2.3, hy = R && R.hyper >= 0 ? R.hyper : 0.15, tw = R && R.twist >= 0 ? R.twist : 0.12;
				const lo = -hy - th0, hi = Math.max(0.05, fl - th0);
				L.push(soft({ axis: AXIS.ANGULAR_X, minLimit: s > 0 ? lo : -hi, maxLimit: s > 0 ? hi : -lo }), { axis: AXIS.ANGULAR_Y, minLimit: 0, maxLimit: 0 }, soft({ axis: AXIS.ANGULAR_Z, minLimit: -tw, maxLimit: tw }));
			} else {
				const ax = [AXIS.ANGULAR_X, AXIS.ANGULAR_Y, AXIS.ANGULAR_Z], rk = ['flex', 'side', 'twist'];
				for (let i = 0; i < 3; i++) {
					const r = R && Array.isArray(R[rk[i]]) ? R[rk[i]] : lim[i];
					L.push(soft({ axis: ax[i], minLimit: r[0], maxLimit: r[1] }));
				}
				// (the angles of a ball joint count from this pose: how far the arm or the thigh already was from hanging down, and which way is out)
				const tip = PhysRagdoll.PARTS[ib][2], d = tip === null ? null : J(tip).subtract(P).normalize();
				if (d) rest = { flex: -Math.atan2(V3.Dot(d, fwd), -V3.Dot(d, V3.Cross(fwd, side))), side: Math.asin(Math.max(-1, Math.min(1, V3.Dot(d, side)))), out: Math.sign(V3.Dot(P.subtract(A.node.position), side)) };
			}
			const cn = new BABYLON.Physics6DoFConstraint({
				pivotA: loc(A, P), pivotB: loc(Bq, P), axisA: loc(A, axis, true), axisB: loc(Bq, axis, true), perpAxisA: loc(A, perp, true), perpAxisB: loc(Bq, perp, true),
			}, L, scene);
			A.body.addConstraint(Bq.body, cn);
			this.joints.push(cn);
			// (o eixo que dobra e para que lado — a "contração" do desacordado; ia/ib para achar as vizinhas de um pino)
			this.jinfo.push({ grp, ia, ib, hinge, sign: s > 0 ? 1 : -1, th0, rest, cn });
		}
		// (sem sentidos ou morto: solto; vivo: os músculos ainda seguram um pouco)
		this.profile = rag.profile || (this.hold ? 'dead' : rag.limp ? 'fall' : rag.kind === 'fall' ? 'air' : 'alive');
		this._tone();
		this._cars = !!(rag.car || rag.from);
		if (rag.from) this._ignore(rag.from);
		if (rag.car) this._cabin(rag.car.v);
		// A VELOCIDADE DE PARTIDA é só a que o corpo já tinha (rag.vel: a corrida, a do veículo de onde saiu) — o resto entra como momento.
		//   explosão (rag.burst: o centro e a velocidade da onda): cada pedaço para longe do centro, os leves e largos mais (Impact.BLAST);
		//   tiro na perna ('trip'): o pé atingido está plantado — a perna fica (× trip.legRun) e o embalo leva o corpo por cima dela;
		//   quem perde a força das pernas de pé ('collapse', 'trip'): os joelhos começam a dobrar (coxa para a frente, canela para trás, em
		//   momento igual e oposto: não empurra o corpo).
		const v0 = rag.vel, lv = new V3(), T = C.trip || {}, sink = rag.kind === 'trip' || rag.kind === 'collapse', kb = C.buckle || 0.9;
		const fx = Math.sin(this.actor.heading || 0), fz = Math.cos(this.actor.heading || 0), hitLeg = rag.side === 'L' ? /L$/ : /R$/;
		for (const P of this.parts) {
			const leg = /^(thigh|shin)/.test(P.name), mine = rag.kind === 'trip' && leg && hitLeg.test(P.name);
			lv.setAll(0);
			if (v0) lv.set(v0.x, v0.y || 0, v0.z).scaleInPlace(mine ? T.legRun || 0.15 : 1);
			if (rag.burst) {
				const b = rag.burst, d = P.node.position.subtract(new V3(b.x, b.y, b.z)), l = d.length() || 1;
				lv.addInPlace(d.scale(b.v * (Impact.BLAST[PhysRagdoll.MASS_KEY[P.name]] || 1) / l));
			}
			if (sink && leg && (rag.kind === 'collapse' || mine)) {
				const k = /^shin/.test(P.name) ? -kb : kb * (MS.shin || 4.5) / (MS.thigh || 8);
				lv.x += fx * k; lv.z += fz * k;
			}
			P.body.setLinearVelocity(lv);
			const w = this.hold ? 0 : 0.4;                                                        // (nenhuma queda igual à outra)
			P.body.setAngularVelocity(new V3((Math.random() - 0.5) * w, (Math.random() - 0.5) * w, (Math.random() - 0.5) * w));
		}
		if (this.profile === 'air') this._tip(v0);
		// os 4 pontos de cada osso no começo, no espaço do pedaço dele (para seguir o pedaço depois)
		const W0 = PhysRagdoll.bonesToPoints(C3, new Float32Array(16 * 12)), wp = new V3();
		for (let i = 0; i < W0.length; i += 3) { xf(wp.set(W0[i], W0[i + 1], W0[i + 2])); W0[i] = wp.x; W0[i + 1] = wp.y; W0[i + 2] = wp.z; }
		this.local = new Float32Array(16 * 12);
		const pv = new V3();
		for (let b = 0; b < 16; b++) {
			const P = this.parts[PhysRagdoll.BONE_PART[b]], inv = P.node.getWorldMatrix().clone().invert();
			for (let i = 0; i < 4; i++) {
				const s = b * 12 + i * 3;
				pv.set(W0[s], W0[s + 1], W0[s + 2]); V3.TransformCoordinatesToRef(pv, inv, pv);
				this.local[s] = pv.x; this.local[s + 1] = pv.y; this.local[s + 2] = pv.z;
			}
		}
		// o quadro ANATÔMICO da montagem (não o do ator — deitado, o ator fica em pé e os ossos é que deitam): U = da bacia ao
		// pescoço, F = a barriga (o eixo da frente do osso do peito), e o ponto da barriga (na frente da cintura) — a pose do ombro
		// (poseOf) gira o corpo inteiro deste quadro para outro.
		const pt = (b, k) => new V3(W0[b * 12 + k * 3], W0[b * 12 + k * 3 + 1], W0[b * 12 + k * 3 + 2]);
		const U0 = pt(3, 0).subtract(pt(1, 0)).normalize(), F0 = pt(2, 2).subtract(pt(2, 0));
		F0.subtractInPlace(U0.scale(V3.Dot(F0, U0))).normalize();
		const BL = (C.tone && C.tone.carry && C.tone.carry.belly) || [0.1, 0.13];
		this.f0 = { U: U0, F: F0, S: V3.Cross(U0, F0).normalize(), belly: pt(2, 0).add(U0.scale(BL[0])).add(F0.scale(BL[1])) };
		this.W = new Float32Array(16 * 12);
		this.low = this.parts[0].node.position.y; this.tLow = 0;                               // (the lowest it has been, and when: update)
		this._ground(rag.av.pos.x, rag.av.pos.z);
		this.actor._ragInst = this;
		for (const I of rag.imps || []) this.impulse(I.J, I.at);
	}

	// MOMENTO J (N·s, {x, y, z}) no ponto `at` do mundo: no pedaço mais perto dele, na superfície (o braço de alavanca é o de verdade).
	// → o índice do pedaço. O resto do corpo sente pelas juntas.
	impulse(J, at) {
		const V3 = BABYLON.Vector3, p = new V3(at.x, at.y, at.z), a = new V3(), b = new V3(), q = new V3();
		let best = -1, bd = Infinity, bp = null;
		for (let i = 0; i < this.parts.length; i++) {
			const P = this.parts[i], r = PhysRagdoll.PARTS[i][3];
			this._ends(P, a, b);
			const ab = b.subtract(a), l2 = ab.lengthSquared(), t = l2 > 1e-8 ? Math.max(0, Math.min(1, V3.Dot(p.subtract(a), ab) / l2)) : 0;
			a.addToRef(ab.scale(t), q);
			const d = V3.Distance(p, q);
			if (d - r < bd) { bd = d - r; best = i; bp = d > r ? q.add(p.subtract(q).scale(r / d)) : p.clone(); }
		}
		if (best < 0) return -1;
		this.parts[best].body.applyImpulse(new V3(J.x, J.y, J.z), bp);
		this.still = 0; this.done = false;
		return best;
	}
	// As pontas do eixo de um pedaço agora, no mundo.
	_ends(P, a, b) {
		const M = P.node.computeWorldMatrix(true);
		a.set(0, -P.half, 0); b.set(0, P.half, 0);
		BABYLON.Vector3.TransformCoordinatesToRef(a, M, a); BABYLON.Vector3.TransformCoordinatesToRef(b, M, b);
	}
	// O primeiro pedaço que o segmento a→b (a bala) cruza: { i, u (0–1), at } ou null.
	ray(ax, ay, az, bx, by, bz) {
		const V3 = BABYLON.Vector3, S = [new V3(ax, ay, az), new V3(bx, by, bz)], p = new V3(), q = new V3(), D = S[1].subtract(S[0]);
		let hit = null;
		for (let i = 0; i < this.parts.length; i++) {
			this._ends(this.parts[i], p, q);
			// os dois segmentos: o ponto mais perto de cada um
			const E = q.subtract(p), R = S[0].subtract(p), A = D.lengthSquared() || 1e-9, e = E.lengthSquared() || 1e-9, f = V3.Dot(E, R), c = V3.Dot(D, R), bb = V3.Dot(D, E), dn = A * e - bb * bb;
			let s = dn > 1e-9 ? Math.max(0, Math.min(1, (bb * f - c * e) / dn)) : 0, t = (bb * s + f) / e;
			if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / A)); } else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (bb - c) / A)); }
			const at = S[0].add(D.scale(s));
			if (V3.Distance(at, p.add(E.scale(t))) <= PhysRagdoll.PARTS[i][3] + 0.02 && (!hit || s < hit.u)) hit = { i, u: s, at };
		}
		return hit;
	}

	// O CARRO QUE ATINGE (rag.car = { v, nx, nz: a normal da face, face: do centro do carro até ela }): o boneco pode já estar alguns
	// palmos dentro da lataria (o carro anda até 0,5 m por passo) — recua, na direção da face, até só encostar.
	_clear(raw, car, off) {
		const c = car.v.position; let d = 0;
		for (const [, b0, b1, r] of PhysRagdoll.PARTS) for (const b of b1 === null ? [b0] : [b0, b1]) {
			const p = raw(b);
			d = Math.max(d, car.face + r - ((p.x - c.x) * car.nx + (p.z - c.z) * car.nz));
		}
		d = Math.min(1, d + 0.01);
		off.x += car.nx * d; off.z += car.nz * d;
	}
	// A LATARIA do carro que o atinge, acima da caixa física dele: capô, para-brisa inclinado, teto e porta-malas, só para este corpo.
	_cabin(v) {
		const S = PhysRagdoll.cabSpec(v);
		if (!S) return;
		const { shape, kids, y0 } = PhysRagdoll.cabShape(this.scene, S.key, S.y0, S.P, S.w, S.lo, S.h);
		if (!kids.length) return;
		const m = new BABYLON.TransformNode('ragCabin', this.scene);
		m.rotationQuaternion = new BABYLON.Quaternion();
		const body = new BABYLON.PhysicsBody(m, BABYLON.PhysicsMotionType.ANIMATED, false, this.scene);
		body.shape = shape; body.disablePreStep = false;
		this.cab = { v, node: m, body, shape, dy: S.y0 - y0 };
		this._cabTick();
	}
	_cabTick() {
		const K = this.cab;
		if (!K) return;
		if (!K.v.body || !K.v.phys) { this._cabOff(); return; }
		const q = K.v.body.rotationQuaternion, o = K.off || (K.off = new BABYLON.Vector3());
		o.set(0, K.dy, 0);
		if (q) { K.node.rotationQuaternion.copyFrom(q); o.rotateByQuaternionToRef(q, o); }
		K.v.body.position.addToRef(o, K.node.position);
		K.body.setLinearVelocity(K.v.velocity);
		this._yield(K);
	}
	// O capô amassa e o vidro trinca: a lataria do jogo é rígida e poria o corpo na velocidade inteira do carro (ou um pouco acima). Ele sai
	// com no máximo Config.impact.carry da que o carro tinha no toque.
	_yield(K) {
		const u = K.v.velocity, d = K.dir || (K.dir = { s: Math.hypot(u.x, u.z), x: u.x, z: u.z }), lv = this._lv || (this._lv = new BABYLON.Vector3());
		if (d.s < 1) return;
		const x = d.x / d.s, z = d.z / d.s;
		let m = 0, s = 0;
		for (const P of this.parts) { const k = P.body.getMassProperties().mass; P.body.getLinearVelocityToRef(lv); m += k; s += k * (lv.x * x + lv.z * z); }
		const over = s / m - d.s * Config.impact.carry;
		if (over <= 0) return;
		for (const P of this.parts) { P.body.getLinearVelocityToRef(lv); lv.x -= x * over; lv.z -= z * over; P.body.setLinearVelocity(lv); }
	}
	_cabOff() { const K = this.cab; if (!K) return; this.cab = null; K.body.dispose(); K.node.dispose(); }      // (a forma fica: cabShape)
	// O VEÍCULO DE ONDE ELE SAIU (rag.from): nos primeiros 0,5 s o corpo não bate nele (nasce em cima do banco, no meio do capô), mas bate
	// em todos os outros. Junta sem limite nenhum, só para desligar a colisão do par.
	_ignore(v) {
		const b = v.phys && v.phys.addConstraint ? v.phys : v.body && v.body.physicsBody;
		if (!b) return;
		this.skipV = [];
		for (const P of this.parts) {
			const cn = new BABYLON.Physics6DoFConstraint({ pivotA: BABYLON.Vector3.Zero(), pivotB: BABYLON.Vector3.Zero(), collision: false }, [], this.scene);
			P.body.addConstraint(b, cn); cn.isCollisionsEnabled = false;
			this.skipV.push(cn);
		}
	}
	_unignore() { for (const cn of this.skipV || []) { try { cn.dispose(); } catch (e) { /* (o carro sumiu) */ } } this.skipV = null; }

	// Altura do chão para um corpo que está na altura y; na água, onde ele boia. Embaixo de uma ponte, o chão é o de baixo dela; bem acima do
	// terreno (UP: mais alto do que a bacia de quem está de pé nele), pode haver outra coisa embaixo do corpo: viaduto, telhado, escadaria (Falls.deck).
	static floorAt(x, z, y) {
		const g = Relief.at(x, z), under = PhysRagdollInst._under(x, z, y, g);
		if (WaterMath.isWet(x, z, under)) return AquaticLocomotionController.floatY(x, z);
		if (under) return Relief.ground(x, z);
		const d = y - g > PhysRagdollInst.UP ? Falls.deck(x, z, y - g) : 0;
		return d > 0 ? g + d : Relief.floor(x, z);
	}
	// Debaixo de uma ponte, e não em cima dela.
	static _under(x, z, y, g = Relief.at(x, z)) { return y < g - 1 && Relief.deck(x, z) > 1.5; }
	// The depth (m) of the water a body at the height y would be in at (x, z); 0 on land.
	static depthAt(x, z, y) { return WaterMath.isWet(x, z, PhysRagdollInst._under(x, z, y)) ? WaterMath.profile(WaterMath.shoreDistance(x, z)) : 0; }
	// O atrito do chão em (x, z) com um corpo.
	static grip(x, z) { return RoadPlan.onPavement(x, z) ? PhysRagdoll.C.friction : PhysRagdoll.C.soil; }
	// As linhas da grade W × W de alturas H que ficam (passo `s` entre linhas, `t` ao longo de cada uma): as outras estão a até 1 cm da reta
	// entre as duas vizinhas que ficaram.
	static _gridLines(H, W, s, t) {
		const out = [0];
		for (let a = 0; a < W - 1;) {
			let b = a + 1;
			grow: while (b + 1 < W) {
				for (let m = a + 1; m <= b; m++) {
					const f = (m - a) / (b + 1 - a);
					for (let k = 0; k < W; k++) { const h0 = H[a * s + k * t]; if (Math.abs(h0 + (H[(b + 1) * s + k * t] - h0) * f - H[m * s + k * t]) > 0.01) break grow; }
				}
				b++;
			}
			out.push(a = b);
		}
		return out;
	}
	// As colunas e linhas que ficam. Num morro torcido a célula grande, de dois triângulos, sairia do relevo pelo meio: ali fica a grade toda.
	static _gridCut(H, W) {
		const X = this._gridLines(H, W, 1, W), Z = this._gridLines(H, W, W, 1);
		for (let b = 0; b + 1 < Z.length; b++) for (let a = 0; a + 1 < X.length; a++) {
			const z0 = Z[b] * W, z1 = Z[b + 1] * W;
			if (X[a + 1] - X[a] + Z[b + 1] - Z[b] > 2 && Math.abs(H[z0 + X[a]] + H[z1 + X[a + 1]] - H[z0 + X[a + 1]] - H[z1 + X[a]]) > 0.08) { const T = Array.from({ length: W }, (_, i) => i); return [T, T]; }
		}
		return [X, Z];
	}
	// O pedaço de chão do relevo debaixo do corpo (Relief.floor: calçada, meio-fio, encosta), refeito quando a bacia sai de perto do meio.
	_ground(cx, cz) {
		if (this.gBody) { this.gBody.dispose(); this.gShape.dispose(); this.gMesh.dispose(); }
		const N = 24, S = 12, W = N + 1, scene = this.scene, gx = Math.round(cx), gz = Math.round(cz);      // (um ponto a cada 0,5 m: o meio-fio fica no lugar)
		const H = PhysRagdollInst._gH || (PhysRagdollInst._gH = new Float32Array(W * W)), at = (i) => i * S / N - S / 2, y = this.parts[0].node.position.y;
		for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {                             // (in the water, the bottom: the body goes under and floats — _float)
			const x = gx + at(i), z = gz + at(j), d = PhysRagdollInst.depthAt(x, z, y);
			H[j * W + i] = d > 0 ? -Math.min(d, PhysRagdoll.C.water.bed) : PhysRagdollInst.floorAt(x, z, y);
		}
		// (só as linhas que fazem diferença: no plano são 2 triângulos em vez de 1.152, e montar a forma no Havok custava ~3 ms)
		const [X, Z] = PhysRagdollInst._gridCut(H, W), vd = new BABYLON.VertexData(), nx = X.length;
		vd.positions = []; vd.indices = [];
		for (const j of Z) for (const i of X) vd.positions.push(at(i), H[j * W + i], at(j));
		for (let j = 0; j + 1 < Z.length; j++) for (let i = 0; i + 1 < nx; i++) { const a = j * nx + i, b = a + nx; vd.indices.push(a + 1, b + 1, b, a, a + 1, b); }
		const m = new BABYLON.Mesh('ragGround', scene);
		vd.applyToMesh(m);
		m.position.set(gx, 0, gz);
		m.isVisible = false; m.isPickable = false; m.layerMask = 0;
		m.computeWorldMatrix(true);
		const body = new BABYLON.PhysicsBody(m, BABYLON.PhysicsMotionType.STATIC, false, scene), shape = new BABYLON.PhysicsShapeMesh(m, scene);
		// (earth, grass and rock hold a body more than asphalt does: it comes to rest wherever the ground is one that can be walked on — Config.falls.walk)
		shape.material = { friction: PhysRagdollInst.grip(cx, cz), restitution: 0.02, frictionCombine: BABYLON.PhysicsMaterialCombineMode.MAXIMUM };
		shape.filterMembershipMask = PhysRagdoll.WORLD; shape.filterCollideMask = PhysRagdoll.RAG;      // (só o corpo: a borda do retalho parava o carro)
		body.shape = shape;
		body._dmStatic = true;
		this.gMesh = m; this.gBody = body; this.gShape = shape; this.gx = m.position.x; this.gz = m.position.z;
		this._walls(m.position.x, m.position.z);
	}

	// Os muros, grades e prédios do MapGeo (CityGrid.obstaclesAround / Interiors.obstacles) em volta do retalho: caixas estáticas.
	// Nem todo sólido do mapa tem colisor Havok (ColliderStreamer só leva prédios, píeres e muretas): sem isso o corpo atravessava muro.
	_walls(cx, cz) {
		for (const W of this.wBodies || []) { try { W.body.dispose(); W.shape.dispose(); W.node.dispose(); } catch (e) { /* (já foi) */ } }
		this.wBodies = [];
		const R = 7, seen = new Set(), scene = this.scene;
		const src = typeof Interiors !== 'undefined' && Interiors.active ? Interiors.obstacles : typeof CityGrid !== 'undefined' ? CityGrid.obstaclesAround(cx, cz, R) : [];
		const at = typeof Relief !== 'undefined' ? (x, z) => (Relief.floor ? Relief.floor(x, z) : Relief.at(x, z)) : () => 0;
		for (const o of src) {
			if (seen.has(o) || o.cliff || o.bridgeRail || this.wBodies.length >= 32) continue;
			seen.add(o);
			if (Math.max(o.x0 - cx, cx - o.x1, 0) > R || Math.max(o.z0 - cz, cz - o.z1, 0) > R) continue;
			const x = Math.max(o.x0, Math.min(cx, o.x1)), z = Math.max(o.z0, Math.min(cz, o.z1));
			const lo = Math.min(at(o.x0, o.z0), at(o.x1, o.z1), at(x, z)) - 0.5, hi = Math.max(at(o.x0, o.z0), at(o.x1, o.z1), at(x, z)) + Math.max(1, o.h || 3);
			const node = new BABYLON.TransformNode('ragWall', scene);
			node.position.set((o.x0 + o.x1) / 2, (lo + hi) / 2, (o.z0 + o.z1) / 2);
			node.computeWorldMatrix(true);
			const body = new BABYLON.PhysicsBody(node, BABYLON.PhysicsMotionType.STATIC, false, scene);
			const shape = new BABYLON.PhysicsShapeBox(BABYLON.Vector3.Zero(), BABYLON.Quaternion.Identity(), new BABYLON.Vector3(o.x1 - o.x0, hi - lo, o.z1 - o.z0), scene);
			shape.material = { friction: 0.5, restitution: 0.1 };
			shape.filterMembershipMask = PhysRagdoll.WORLD; shape.filterCollideMask = PhysRagdoll.RAG;
			body.shape = shape; body._dmStatic = true;
			this.wBodies.push({ node, body, shape });
		}
	}

	// A cada quadro (Ragdoll.update): o tempo, o chão, se parou. Devolve true quando terminou.
	update(dt) {
		if (this.done) return true;
		this.t += dt; this.lastT = PhysRagdoll.now;
		const C = PhysRagdoll.C, pel = this.parts[0].node.position;
		if (this.t > (C.carDelay || 0.15) && !this._cars) { this._cars = true; this._masks(); }
		if (this.skipV && this.t > 0.5) this._unignore();
		this._cabTick();
		this._flail();
		if (this.rag.lethal && this.profile === 'alive') this.setProfile('fall');               // (morreu no ar: amolece)
		// (caindo depressa, o retalho nasce um pouco à frente: o corpo chega antes do quadro seguinte)
		if (Math.hypot(pel.x - this.gx, pel.z - this.gz) > 3.5) { const u = this._pvel, k = u ? Math.min(0.12, 2.5 / (Math.hypot(u.x, u.z) || 1)) : 0; this._ground(pel.x + (u ? u.x * k : 0), pel.z + (u ? u.z * k : 0)); }
		// tocou o chão (o som da queda): a bacia ou o tronco perto do relevo
		const floor = PhysRagdollInst.floorAt(pel.x, pel.z, pel.y);
		if (!this.grounded && this.t > 0.12 && pel.y - floor < 0.3) this.grounded = true;
		const deep = PhysRagdollInst.depthAt(pel.x, pel.z, pel.y), under = deep > 0 && pel.y < floor - 0.25;      // (under water: it is still on its way up)
		if (!this.hold && deep === 0 && pel.y < floor - 0.4) this._unsink(floor + 0.15 - pel.y);
		if (deep > 0 && pel.y < floor + 1) this._float(dt);
		// PRENSADO (Config.posture.splat): a bacia vinha rápida na horizontal e perdeu mais da metade da velocidade de um quadro para o
		// outro, colada num prédio ou num carro — o Ragdoll dá o dano e o estalo (onWall).
		const pv = this._pvel || (this._pvel = new BABYLON.Vector3());
		this.parts[0].body.getLinearVelocityToRef(pv);
		const hs = Math.hypot(pv.x, pv.z), S = typeof Config !== 'undefined' && Config.posture;
		if (S && !this.wallHit && this._hs > S.splat && hs < this._hs * 0.5) {
			const q = this._wq || (this._wq = new BABYLON.Vector3());
			q.set(pel.x, 0, pel.z);
			const car = typeof Ragdoll !== 'undefined' && Ragdoll.carAt && Ragdoll.carAt(pel.x, pel.z, 0.8);
			if (car || (typeof MapGeo !== 'undefined' && MapGeo.resolveCircle(q, 0.75))) this.wallHit = this._hs;
		}
		this._hs = hs;
		let maxV = 0, mx = 0, my = 0, mz = 0, M = 0;
		const lv = this._lv || (this._lv = new BABYLON.Vector3()), av = this._av || (this._av = new BABYLON.Vector3());
		for (const P of this.parts) {
			P.body.getLinearVelocityToRef(lv); P.body.getAngularVelocityToRef(av);
			maxV = Math.max(maxV, lv.length(), av.length() * 0.15);
			M += P.mass; mx += P.mass * lv.x; my += P.mass * lv.y; mz += P.mass * lv.z;
		}
		this.still = maxV < (C.settle || 0.35) && !under ? this.still + dt : 0;
		if (this.hold) { this._pinTick(dt); return false; }                                   // (segurado: nunca termina sozinho)
		this._blows(mx / M, my / M, mz / M, dt);
		// (descendo a encosta, o tempo recomeça a cada metro: um tombo de 100 m dura o que tiver de durar)
		if (pel.y < this.low - 1) { this.low = pel.y; this.tLow = this.t; }
		this.slow = this.grounded && this.speed < C.crawl.v && !under ? (this.slow || 0) + dt : 0;
		if ((this.grounded && this.still > (C.stillTime || 0.4)) || this.slow > C.crawl.t || this.t - this.tLow > (C.maxTime || 5) || this.t > Config.falls.maxTime) this.done = true;
		return this.done;
	}

	// WHO LOSES THE GROUND goes over the edge with the feet still on it: the whole body turns about its centre of mass towards where it goes, v.
	_tip(v) {
		const V3 = BABYLON.Vector3, R = PhysRagdoll.C.flail.tip, l = v ? Math.hypot(v.x, v.z) : 0;
		if (!(l > 0.1)) return;
		const w = R[0] + Math.random() * (R[1] - R[0]), turn = new V3(v.z / l * w, 0, -v.x / l * w), c = new V3(), lv = new V3(), av = new V3();
		let M = 0;
		for (const P of this.parts) { M += P.mass; c.addInPlace(P.node.position.scale(P.mass)); }
		c.scaleInPlace(1 / M);
		for (const P of this.parts) {
			P.body.getLinearVelocityToRef(lv); P.body.getAngularVelocityToRef(av);
			P.body.setLinearVelocity(lv.addInPlace(V3.Cross(turn, P.node.position.subtract(c))));
			P.body.setAngularVelocity(av.addInPlace(turn));
		}
	}
	// AWAKE IN THE AIR (Config.ragdoll.phys.flail): the arms open and turn and the legs pedal — the motors of the joints follow a pose that moves —
	// until he hits something, goes into the water or dies. The same for who was thrown over an edge, `from` metres below where he was.
	_flail() {
		const F = PhysRagdoll.C.flail, AXIS = BABYLON.PhysicsConstraintAxis, R = this.rag, free = !this.grounded && !R.lethal && !(this._bk && this._bk.on);
		if (this.profile === 'alive' && free && R.falling && R.y0 - this.parts[0].node.position.y > F.from) this.setProfile('air');
		if (this.profile !== 'air') return;
		if (!free) { this.setProfile('alive'); return; }
		if (this.beat === undefined) this.beat = Math.random();
		for (const J of this.jinfo) {
			const G = F[J.grp];
			if (!G || !J.motor) continue;
			const left = /L$/.test(this.parts[J.ib].name), a = (this.t * F.rate + this.beat + (left ? 0.5 : 0)) * 2 * Math.PI, flex = G.flex[0] + G.flex[1] * Math.sin(a);
			J.cn.setAxisMotorTarget(AXIS.ANGULAR_X, J.hinge ? this._hingeT(J, flex) : flex - J.rest.flex);
			if (G.side) J.cn.setAxisMotorTarget(AXIS.ANGULAR_Y, J.rest.out * (G.side[0] + G.side[1] * Math.cos(a)) - J.rest.side);
		}
	}

	// THE BLOWS (combat/Falls.js): the speed the whole body — its centre of mass — loses against something. A blow is a run of frames that take more than
	// Config.falls.blow.g from it, gravity apart; when they are over, `blow` holds the m/s it lost (Ragdoll.update takes it): what it had into the
	// ground, as steep as it is there, and of what it lost sliding along it — a scrape, and not a blow — the fraction `scrape`.
	_blows(vx, vy, vz, dt) {
		const B = Config.falls.blow, K = this._bk || (this._bk = { x: vx, y: vy, z: vz, on: false, quiet: 0, x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, S: { x: 0, z: 0, s: 0 } });
		this.speed = Math.hypot(vx, vy, vz); this.vy = vy;
		if (!(dt > 0)) return;
		if (Math.hypot(vx - K.x, vy - K.y - Config.physics.gravity * dt, vz - K.z) > B.g * dt) {
			if (!K.on) { K.on = true; K.x0 = K.x; K.y0 = K.y; K.z0 = K.z; const p = this.parts[0].node.position; Falls.slope(p.x, p.z, K.S); }
			K.quiet = 0; K.x1 = vx; K.y1 = vy; K.z1 = vz;
		} else if (K.on && (K.quiet += dt) >= B.gap) {
			const S = K.S, l = Math.hypot(S.s, 1);
			const n0 = (K.x0 * S.x + K.z0 * S.z - K.y0) / l, n1 = (K.x1 * S.x + K.z1 * S.z - K.y1) / l;
			const t0 = Math.sqrt(Math.max(0, K.x0 * K.x0 + K.y0 * K.y0 + K.z0 * K.z0 - n0 * n0)), t1 = Math.sqrt(Math.max(0, K.x1 * K.x1 + K.y1 * K.y1 + K.z1 * K.z1 - n1 * n1));
			this.blow = Math.hypot(Math.max(0, n0) - Math.max(0, n1), B.scrape * Math.max(0, t0 - t1));
			K.on = false;
		}
		K.x = vx; K.y = vy; K.z = vz;
	}
	// IN THE WATER: a body goes under with the speed it had, which the water takes (½·ρ·Cd·A ÷ the mass = `drag` 1/m, and `slow` 1/s when it hardly
	// moves), and what floats in it brings it back up to `line` m above where the ones who fell float (floatY).
	_float(dt) {
		const W = PhysRagdoll.C.water, lv = this._lv || (this._lv = new BABYLON.Vector3());
		for (const P of this.parts) {
			const q = P.node.position, up = AquaticLocomotionController.floatY(q.x, q.z) + W.line - q.y;
			if (up <= 0) continue;
			P.body.getLinearVelocityToRef(lv);
			lv.scaleInPlace(1 / (1 + (W.drag * lv.length() + W.slow) * dt));
			lv.y -= Math.min(W.lift, up / W.line) * Config.physics.gravity * dt;
			P.body.setLinearVelocity(lv);
		}
	}
	// A body so fast that it went through the ground (a thin mesh): back on top of it, without the speed it had into it.
	_unsink(d) {
		const plugin = this.scene.getPhysicsEngine().getPhysicsPlugin(), lv = this._lv || (this._lv = new BABYLON.Vector3());
		for (const P of this.parts) {
			P.node.position.y += d; P.node.computeWorldMatrix(true);
			plugin.setPhysicsBodyTransformation(P.body, P.node);
			P.body.getLinearVelocityToRef(lv);
			if (lv.y < 0) { lv.y = 0; P.body.setLinearVelocity(lv); }
		}
	}

	pelvis() { return this.parts[0].node.position; }
	// O ponto de um osso (a origem dele, Char3D.BONE) agora, no mundo — segue o pedaço dele.
	bonePt(b, out) {
		const P = this.parts[PhysRagdoll.BONE_PART[b]], L = this.local, s = b * 12;
		out = out || new BABYLON.Vector3();
		out.set(L[s], L[s + 1], L[s + 2]);
		return BABYLON.Vector3.TransformCoordinatesToRef(out, P.node.computeWorldMatrix(true), out);
	}

	// O TÔNUS (Config.ragdoll.phys.tone) — o ANGULAR DRIVE: em cada eixo angular de cada junta, um motor de POSIÇÃO do Havok (mola-
	// amortecedor: rigidez `stiff`, amortecimento `damp`) que puxa para a pose de montagem, com teto de força `maxF` (passou dele,
	// cede: a mola não explode contra um pino), mais o atrito `fric` e o amortecimento angular `ang` do pedaço filho. Tudo × o perfil
	// (desacordado/morto/queda); nas juntas perto de um pino de arrasto, × drag.boost no atrito e nos amortecimentos. Refeito quando
	// muda o perfil ou os pinos.
	_tone() {
		if (!this.joints.length || (this.profile === 'fall' && !this.pins.size && !this.jinfo.some((J) => J.motor))) return;      // (a queda solta: o de sempre, sem custo)
		const C = PhysRagdoll.C, TN = C.tone || {}, JG = TN.joints || {}, PR = (TN.profiles || {})[this.profile] || {}, H = C.held || {};
		const AXIS = BABYLON.PhysicsConstraintAxis, MT = BABYLON.PhysicsConstraintMotorType, ax = [AXIS.ANGULAR_X, AXIS.ANGULAR_Y, AXIS.ANGULAR_Z];
		const near = this._pinNear(), boost = (TN.drag && TN.drag.boost) || 1, m = (k) => (PR[k] == null ? 0 : PR[k]);
		const pa = PR.ang == null ? 1 : PR.ang, hk = this._hk();
		const carry = this.swingAng > 0, CC = (TN.carry || {}), limp = carry ? new Set(CC.limp || []) : null, lk = CC.limpK == null ? 0.15 : CC.limpK, FM = (carry && CC.firm) || {};
		const baseAng = this.hold ? H.angDamp || 2.5 : C.angDamp || 0.8;
		this.parts[0].body.setAngularDamping(baseAng * pa);
		for (let j = 0; j < this.jinfo.length; j++) {
			// (o reforço do arrasto só arrastando: no ombro os joelhos presos têm de pender, não travar)
			const J = this.jinfo[j], G = JG[J.grp] || {}, b = near.has(j) && !carry ? boost : 1, lm = limp && limp.has(J.grp) ? lk : 1, fm = FM[J.grp] || 1;
			const maxF = (G.maxF || 0) * m('maxF') * lm * fm, stiff = (G.stiff || 0) * m('stiff') * fm, damp = (G.damp || 0) * m('damp') * b, fric = (G.fric || 0) * m('fric') * b * lm;
			const on = maxF > 0 && stiff > 0 && !J.motor;
			for (let i = 0; i < 3; i++) {
				const a = ax[i];
				if (J.hinge && i === 1) continue;                                     // (eixo travado: nada a fazer)
				try {
					J.cn.setAxisFriction(a, fric);
					// (o motor, uma vez ligado, fica: voltar de POSITION para NONE derruba o Havok — desligar é força 0)
					if (on) J.cn.setAxisMotorType(a, MT.POSITION);
					if (on || J.motor) {
						J.cn.setAxisMotorTarget(a, J.hinge && i === 0 ? this._hingeT(J, PR.contract) : 0);
						J.cn.setAxisMotorMaxForce(a, stiff > 0 ? maxF : 0);
						if (hk) for (const id of J.cn._pluginData || []) { hk.H.HP_Constraint_SetAxisMotorStiffness(id, hk.ax(a), stiff); hk.H.HP_Constraint_SetAxisMotorDamping(id, hk.ax(a), damp); }
					}
				} catch (e) { /* (Havok sem motor/atrito: segue só com os limites) */ }
			}
			if (on) J.motor = true;
			// o amortecimento angular do pedaço filho (o da ponta da junta)
			const ang = G.ang == null ? baseAng : G.ang;
			this.parts[J.ib].body.setAngularDamping((this.hold ? ang : baseAng) * pa * b);
		}
		// no ombro (swingAng): a cabeça, as canelas e os braços — o que balança solto — com o amortecimento do balanço
		if (this.hold && this.swingAng > 0) for (const P of this.parts) if (/^(head|shin|farm|uarm)/.test(P.name)) P.body.setAngularDamping(this.swingAng);
		if (this._sway) for (const g in this._sway) if (this._sway[g]) this.sway(g, this._sway[g].ang, this._sway[g].base);
	}
	// A rigidez e o amortecimento do motor não têm setter no Babylon 6.40: direto no Havok (o mesmo plugin). null = sem (só o teto).
	_hk() {
		if (this._hkv !== undefined) return this._hkv;
		const pl = this.scene.getPhysicsEngine && this.scene.getPhysicsEngine() && this.scene.getPhysicsEngine().getPhysicsPlugin();
		const H = pl && pl._hknp, ok = H && typeof H.HP_Constraint_SetAxisMotorStiffness === 'function' && typeof pl._constraintAxisToNative === 'function';
		this._hkv = ok ? { H, ax: (a) => pl._constraintAxisToNative(a) } : null;
		return this._hkv;
	}
	// Troca o perfil de tônus ('unconscious' | 'dead' | 'fall') — o desacordado que morre nas mãos amolece.
	setProfile(p) { if (p && p !== this.profile) { this.profile = p; this._tone(); } }
	// As juntas a até tone.drag.hops juntas dos pedaços com pino (índices em jinfo).
	_pinNear() {
		const out = new Set();
		if (!this.pins || !this.pins.size) return out;
		const TN = PhysRagdoll.C.tone || {}, hops = (TN.drag && TN.drag.hops) || 0;
		let front = new Set();
		for (const p of this.pins.values()) front.add(p.weld ? p.part : PhysRagdoll.BONE_PART[p.b]);
		const seen = new Set(front);
		for (let h = 0; h < hops; h++) {
			const nxt = new Set();
			for (let j = 0; j < this.jinfo.length; j++) {
				const J = this.jinfo[j];
				if (front.has(J.ia) || front.has(J.ib)) {
					out.add(j);
					for (const q of [J.ia, J.ib]) if (!seen.has(q)) { seen.add(q); nxt.add(q); }
				}
			}
			front = nxt;
		}
		return out;
	}

	// PRENDE o osso `b` (a origem dele) a uma âncora cinemática em `key`. A âncora nasce ONDE O OSSO ESTÁ e vai até o alvo de movePin em
	// `blend` s (as mãos não puxam o pé do chão num tranco). Sem colisão: só a junta esférica.
	pin(key, b, blend = 0.25) {
		if (!this.parts.length) return null;
		this.unpin(key);
		const V3 = BABYLON.Vector3, scene = this.scene, at = this.bonePt(b);
		const node = new BABYLON.TransformNode('ragPin_' + key, scene);
		node.position.copyFrom(at); node.rotationQuaternion = BABYLON.Quaternion.Identity(); node.computeWorldMatrix(true);
		const body = new BABYLON.PhysicsBody(node, BABYLON.PhysicsMotionType.ANIMATED, false, scene);
		const shape = new BABYLON.PhysicsShapeSphere(V3.Zero(), 0.02, scene);
		shape.filterMembershipMask = 256; shape.filterCollideMask = 0;
		body.shape = shape;
		body.setMassProperties({ mass: 1 });
		body.disablePreStep = false;                  // (a âncora vai para onde o nó está a cada passo — o setTargetTransform passava do ponto)
		const P = this.parts[PhysRagdoll.BONE_PART[b]], s = b * 12;
		const cn = new BABYLON.BallAndSocketConstraint(V3.Zero(), new V3(this.local[s], this.local[s + 1], this.local[s + 2]), V3.Up(), V3.Up(), scene);
		body.addConstraint(P.body, cn);
		const pin = { key, b, node, body, shape, cn, from: at.clone(), target: at.clone(), k: blend > 0 ? 0 : 1, blend: Math.max(1e-3, blend), cur: at.clone() };
		this.pins.set(key, pin);
		this._tone();
		return pin;
	}
	// SOLDA o pedaço `i` (posição E rotação) a uma âncora cinemática: a pose FIXA (o corpo no ombro). Como o pino, nasce onde o pedaço
	// está e vai ao alvo de movePin(key, pt, q) em `blend` s. Os seis eixos travados (Physics6DoFConstraint) no centro do pedaço.
	weld(key, i, blend = 0.25) {
		if (!this.parts[i]) return null;
		this.unpin(key);
		const V3 = BABYLON.Vector3, scene = this.scene, P = this.parts[i], AX = BABYLON.PhysicsConstraintAxis;
		const node = new BABYLON.TransformNode('ragWeld_' + key, scene);
		node.position.copyFrom(P.node.position); node.rotationQuaternion = P.node.rotationQuaternion.clone(); node.computeWorldMatrix(true);
		const body = new BABYLON.PhysicsBody(node, BABYLON.PhysicsMotionType.ANIMATED, false, scene);
		const shape = new BABYLON.PhysicsShapeSphere(V3.Zero(), 0.02, scene);
		shape.filterMembershipMask = 256; shape.filterCollideMask = 0;
		body.shape = shape;
		body.setMassProperties({ mass: 1 });
		body.disablePreStep = false;
		const L = [AX.LINEAR_X, AX.LINEAR_Y, AX.LINEAR_Z, AX.ANGULAR_X, AX.ANGULAR_Y, AX.ANGULAR_Z].map((axis) => ({ axis, minLimit: 0, maxLimit: 0 }));
		const cn = new BABYLON.Physics6DoFConstraint({ pivotA: V3.Zero(), pivotB: V3.Zero(), axisA: new V3(1, 0, 0), axisB: new V3(1, 0, 0), perpAxisA: new V3(0, 1, 0), perpAxisB: new V3(0, 1, 0) }, L, scene);
		body.addConstraint(P.body, cn);
		const at = P.node.position, q = P.node.rotationQuaternion;
		const pin = { key, b: -1, part: i, weld: true, node, body, shape, cn, from: at.clone(), target: at.clone(), cur: at.clone(), qFrom: q.clone(), qTarget: q.clone(), qCur: q.clone(), k: blend > 0 ? 0 : 1, blend: Math.max(1e-3, blend) };
		this.pins.set(key, pin);
		this._tone();
		return pin;
	}
	// Onde fica o pedaço `i` (centro em `pos`, rotação em `q`) se o corpo inteiro, NA POSE DA MONTAGEM, for girado de modo que o ponto da
	// barriga (f0.belly) caia em `anchor`, com a bacia→pescoço em `U` e a barriga para `F` (mundo, unitários e perpendiculares).
	// Rígido: as juntas ficam como na montagem (no zero delas) — a solda não briga com os limites.
	poseOf(i, anchor, U, F, pos, q) {
		const V3 = BABYLON.Vector3, f = this.f0, P = this.parts[i], S = this._pS || (this._pS = new V3());
		V3.CrossToRef(U, F, S); S.normalize();
		const rot = (v, out) => out.set(
			S.x * V3.Dot(v, f.S) + U.x * V3.Dot(v, f.U) + F.x * V3.Dot(v, f.F),
			S.y * V3.Dot(v, f.S) + U.y * V3.Dot(v, f.U) + F.y * V3.Dot(v, f.F),
			S.z * V3.Dot(v, f.S) + U.z * V3.Dot(v, f.U) + F.z * V3.Dot(v, f.F));
		const t = this._pT || (this._pT = [new V3(), new V3(), new V3(), new V3(), new V3(), new V3()]);
		rot(P.p0.subtract(f.belly), pos).addInPlace(anchor);
		const ax = [V3.Right(), V3.Up(), V3.Forward()];
		for (let k = 0; k < 3; k++) { ax[k].applyRotationQuaternionToRef(P.q0, t[k]); rot(t[k], t[k + 3]); }
		BABYLON.Quaternion.RotationQuaternionFromAxisToRef(t[3], t[4], t[5], q);
		return pos;
	}
	// O mesmo, para um osso (o ponto dele na pose da montagem, girado): onde ficariam os quadris e os joelhos.
	posePt(b, anchor, U, F, out) {
		const V3 = BABYLON.Vector3, f = this.f0, P = this.parts[PhysRagdoll.BONE_PART[b]], s = b * 12;
		const w = V3.TransformCoordinates(new V3(this.local[s], this.local[s + 1], this.local[s + 2]), BABYLON.Matrix.Compose(V3.One(), P.q0, P.p0));
		const S = V3.Cross(U, F).normalize(), v = w.subtract(f.belly);
		return out.set(
			anchor.x + S.x * V3.Dot(v, f.S) + U.x * V3.Dot(v, f.U) + F.x * V3.Dot(v, f.F),
			anchor.y + S.y * V3.Dot(v, f.S) + U.y * V3.Dot(v, f.U) + F.y * V3.Dot(v, f.F),
			anchor.z + S.z * V3.Dot(v, f.S) + U.z * V3.Dot(v, f.U) + F.z * V3.Dot(v, f.F));
	}
	// O alvo do motor (eixo que dobra) de uma junta-dobradiça para ficar dobrada `flex` rad do membro reto (null = a pose da montagem).
	_hingeT(J, flex) { return flex == null ? 0 : J.sign * (flex - J.th0); }
	// BALANÇO (no ombro): o alvo do motor no eixo que dobra das juntas do grupo (joelho, pescoço) = `base` (dobra absoluta, rad, nas
	// dobradiças; null = a do perfil) + `ang` — o pêndulo das pernas e da cabeça no ritmo dos passos. `ang` = null tira.
	sway(grp, ang, base) {
		const AXIS = BABYLON.PhysicsConstraintAxis, PR = ((PhysRagdoll.C.tone || {}).profiles || {})[this.profile] || {};
		this._sway = this._sway || {};
		this._sway[grp] = ang == null ? null : { ang, base };
		for (const J of this.jinfo || []) {
			if (J.grp !== grp || !J.motor) continue;
			const fl = ang != null && base != null ? base : PR.contract;
			const t = (J.hinge ? this._hingeT(J, fl) : 0) + (ang ? (J.hinge ? J.sign : 1) * ang : 0);
			try { J.cn.setAxisMotorTarget(AXIS.ANGULAR_X, t); } catch (e) { /* (sem motor) */ }
		}
	}
	// O quanto a âncora `key` está longe do que ela segura (m) — o corpo enroscou.
	pinErr(key) {
		const p = this.pins.get(key);
		if (!p) return 0;
		if (p.weld) return BABYLON.Vector3.Distance(this.parts[p.part].node.position, p.cur);
		return BABYLON.Vector3.Distance(this.bonePt(p.b, this._pe || (this._pe = new BABYLON.Vector3())), p.cur);
	}
	// Leva a âncora para `pt` (mundo) — e, na solda, a rotação para `q`. Até o fim do blend, sai de onde estava.
	movePin(key, pt, q) { const p = this.pins.get(key); if (p) { p.target.copyFrom(pt); if (q && p.weld) p.qTarget.copyFrom(q); } }
	unpin(key) {
		const p = this.pins.get(key);
		if (!p) return;
		try { p.cn.dispose(); } catch (e) { /* (já foi) */ }
		try { p.body.dispose(); p.shape.dispose(); p.node.dispose(); } catch (e) { /* idem */ }
		this.pins.delete(key);
		if (!this._releasing) this._tone();
	}
	_pinTick(dt) {
		const z = this._z0 || (this._z0 = BABYLON.Vector3.Zero());
		for (const p of this.pins.values()) {
			p.k = Math.min(1, p.k + dt / p.blend);
			const e = p.k * p.k * (3 - 2 * p.k);
			BABYLON.Vector3.LerpToRef(p.from, p.target, e, p.cur);
			p.node.position.copyFrom(p.cur);
			if (p.weld) { BABYLON.Quaternion.SlerpToRef(p.qFrom, p.qTarget, e, p.qCur); p.node.rotationQuaternion.copyFrom(p.qCur); p.body.setAngularVelocity(z); }
			p.body.setLinearVelocity(z);
		}
		if (this.block) { this.block.node.position.copyFrom(this.block.at); this.block.body.setLinearVelocity(z); }
	}
	// A cápsula no lugar do tronco de quem carrega (de pé em `pt`, o chão dele): o corpo pendurado não atravessa as costas. null = tira.
	blocker(pt) {
		if (!pt) { if (this.block) { try { this.block.body.dispose(); this.block.shape.dispose(); this.block.node.dispose(); } catch (e) { /* (já foi) */ } this.block = null; this._masks(); } return; }
		const V3 = BABYLON.Vector3;
		if (!this.block) {
			const node = new BABYLON.TransformNode('ragBlock', this.scene);
			node.position.set(pt.x, pt.y + 1.0, pt.z); node.rotationQuaternion = BABYLON.Quaternion.Identity(); node.computeWorldMatrix(true);
			const body = new BABYLON.PhysicsBody(node, BABYLON.PhysicsMotionType.ANIMATED, false, this.scene);
			const shape = new BABYLON.PhysicsShapeCapsule(new V3(0, -0.45, 0), new V3(0, 0.4, 0), 0.2, this.scene);
			shape.filterMembershipMask = 128; shape.filterCollideMask = PhysRagdoll.RAG;
			body.shape = shape;
			body.setMassProperties({ mass: 80 });
			body.disablePreStep = false;
			this.block = { node, body, shape, at: node.position.clone() };
			this._masks();
		}
		this.block.at.set(pt.x, pt.y + 1.0, pt.z);
	}
	// Com quem cada pedaço colide: sem os carros no começo (nasce encostado); com a cápsula de quem carrega, menos os pedaços apoiados
	// no ombro (tone.carry.noBlock) — o pino segura esses contra a cápsula e o contato empurra de volta: era o tremor (jitter).
	_masks() {
		const TN = PhysRagdoll.C.tone || {}, skip = new Set((TN.carry && TN.carry.noBlock) || []);
		for (const P of this.parts) {
			let m = ~Buoyancy.FLOOR & (this._cars ? ~0 : ~(1 | 2));
			if (this.block && skip.has(P.name)) m &= ~128;
			P.shape.filterCollideMask = m;
		}
	}

	// SOLTA: tira as âncoras e a cápsula, devolve o atrito/amortecimento do arremesso e dá a velocidade `vel` (m/s, todos os pedaços; o
	// tronco um pouco mais — arremesso); daqui em diante é um ragdoll comum: assenta e termina (update → done; quem chamou dá o finish).
	release(vel, spin = 0) {
		this._releasing = true;
		this.swingAng = 0; this._sway = null;
		for (const k of [...this.pins.keys()]) this.unpin(k);
		this._releasing = false;
		this.blocker(null);
		this.hold = false; this.t = 0; this.still = 0; this.grounded = false;
		const C = PhysRagdoll.C, V3 = BABYLON.Vector3, lv = new V3(), av = new V3();
		for (const P of this.parts) {
			P.body.setLinearDamping(C.linDamp || 0.05);
			P.shape.material = { friction: C.friction || 0.8, restitution: C.restitution || 0.05 };
			// (a velocidade de agora — linear E angular — segue; o arremesso SOMA: a soltura não dá tranco nem congela o giro)
			P.body.getLinearVelocityToRef(lv);
			if (vel) lv.addInPlace(vel);
			P.body.setLinearVelocity(lv);
			if (spin) {
				P.body.getAngularVelocityToRef(av);
				av.addInPlaceFromFloats((Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin);
				P.body.setAngularVelocity(av);
			}
		}
		this._tone();                                                          // (o perfil segue; sem os pinos, sem o reforço do arrasto)
	}

	// Char3DActor._pose: os ossos seguem os pedaços.
	write(C3) {
		const W = this.W, L = this.local, pv = this._pv || (this._pv = new BABYLON.Vector3());
		for (let b = 0; b < 16; b++) {
			const P = this.parts[PhysRagdoll.BONE_PART[b]], M = P.node.computeWorldMatrix(true);
			for (let i = 0; i < 4; i++) {
				const s = b * 12 + i * 3;
				pv.set(L[s], L[s + 1], L[s + 2]); BABYLON.Vector3.TransformCoordinatesToRef(pv, M, pv);
				W[s] = pv.x; W[s + 1] = pv.y; W[s + 2] = pv.z;
			}
		}
		PhysRagdoll.pointsToBones(C3, W);
	}

	// Terminou: a pose final (no mundo), de bruços ou de costas, e onde fica o ator (o rumo e a posição para a pose de deitado bater
	// com a bacia — a do 1º quadro do 'lie'/'lie_f' do gerador). Depois some com os corpos.
	finish() {
		const C3 = this.C3, a = this.actor;
		this.write(C3);                                                       // (a última pose)
		const W = this.W.slice();
		const pel = new BABYLON.Vector3(W[12], W[13], W[14]), head = new BABYLON.Vector3(W[36], W[37], W[38]);
		// o peito para baixo? a "frente" do osso do peito (o eixo y do corpo) no mundo
		const s = 2 * 12, fy = W[s + 3 + 3 + 1] - W[s + 1];
		const prone = fy < 0;
		const hx = head.x - pel.x, hz = head.z - pel.z;
		const heading = prone ? Math.atan2(hx, hz) : Math.atan2(-hx, -hz);
		// a bacia no 'lie'/'lie_f' (espaço do corpo, unidades): do clipe, se já chegou; senão o do gerador (±9 u à frente/atrás)
		let ox = 0, oy = prone ? 9 : -9;
		const M = C3.model, K = M && M.clips && M.clips.get((prone ? 'lie_f' : 'lie') + ':none');
		if (K && typeof K === 'object' && K.B) { ox = K.B[12 + 3]; oy = K.B[12 + 7]; }
		const u = M.unit * (C3._sc || 1), fx = Math.sin(heading), fz = Math.cos(heading), rx = Math.cos(heading), rz = -Math.sin(heading);
		const x = pel.x - (ox * rx + oy * fx) * u, z = pel.z - (ox * rz + oy * fz) * u;
		a._ragInst = null;
		a._ragPose = W;
		this.dispose();
		return { prone, heading, x, z };
	}

	dispose() {
		this.done = true;
		for (const k of [...(this.pins ? this.pins.keys() : [])]) this.unpin(k);
		if (this.block) this.blocker(null);
		this._unignore(); this._cabOff();
		for (const cn of this.joints || []) { try { cn.dispose(); } catch (e) { /* (já foi) */ } }
		for (const P of this.parts || []) { try { P.body.dispose(); P.shape.dispose(); P.node.dispose(); } catch (e) { /* idem */ } }
		if (this.gBody) { try { this.gBody.dispose(); this.gShape.dispose(); this.gMesh.dispose(); } catch (e) { /* idem */ } }
		for (const W of this.wBodies || []) { try { W.body.dispose(); W.shape.dispose(); W.node.dispose(); } catch (e) { /* idem */ } }
		this.parts = []; this.joints = []; this.gBody = null; this.wBodies = [];
		if (this.actor && this.actor._ragInst === this) this.actor._ragInst = null;
		PhysRagdoll.live.delete(this);
		PhysRagdoll.stats.ended++;
	}
}
// How high above the ground (m) a pelvis has to be for something else to be holding it up: just over that of somebody standing (floorAt).
PhysRagdollInst.UP = 1.15;
