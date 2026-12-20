// ============================================================================
// Ragdoll — arremesso animado em pixel art de quem leva um impacto (atropelamento) ou salta de um carro.
//
// O sprite é um boneco 2D visto de cima; o "ragdoll" é a combinação de:
//   - CLIPES do rig que giram o corpo inteiro (flail = no ar com os membros soltos, tumble = cambalhota,
//     lie = caído, getup = levantando);
//   - MOVIMENTO simulado aqui: voo com arco (a altura vira o deslocamento vertical do sprite), giro do
//     sprite (a direção do atlas roda: o corpo "capota"), quicada no chão, deslize com atrito;
//   - INTENSIDADE conforme o impacto (`power`, em m/s):
//       fraco  (< 5)   cambaleia, cai ali perto e levanta;
//       médio  (5–11)  é jogado alguns metros, de braços abertos, desliza e fica caído um tempo;
//       forte  (≥ 11)  voa longe capotando, quica e desliza muito.
// Fases: air → (quicada) → slide → rest → rise → fim.  Se `lethal`, em vez de levantar termina caído (o dono
// troca para o sprite de morto, com sangue).
//
// Serve a qualquer "avatar" { actor: SpriteActor, pos: Vector3 vivo }: jogador, NPC, policial ou Casualty.
// ============================================================================

class Ragdoll {
    // opts: { dx, dz (direção do arremesso), power (m/s), kind: 'hit'|'bail'|'eject'|'collapse', lethal, blast, onLand(power), clip,
    //   lift (× a subida: a QUEDA de um carro devagar — Config.crash.hit.fallLift — as pernas varridas, quase sem sair do chão) }
    //   'collapse': morreu ali mesmo (tiro, facada, fogo) — só com o corpo físico (PhysRagdoll.can antes): DESABA de onde está, com o
    //   empurrão da bala (power ~1–3 m/s), sem voo. blast: arremessado por explosão (o corpo sobe mais, por inteiro).
    constructor(av, opts) {
        this.av = av;
        this.kind = opts.kind || 'hit';
        this.blast = !!opts.blast;
        if (this.kind === 'collapse' || this.kind === 'trip' || this.kind === 'jolt') { this._collapse(opts); return; }
        this.lethal = !!opts.lethal;
        this.stay = !!opts.stay;                    // (não levanta: termina deitado e o dono decide — apagou, agonizando: Injury.knock)
        this.onLand = opts.onLand || null;
        this.onWall = opts.onWall || null;          // PRENSADO: (velocidade) — bateu numa parede ou num carro voando/deslizando rápido (Config.posture.splat)
        const l = hypot(opts.dx, opts.dz) || 1;
        this.dx = opts.dx / l; this.dz = opts.dz / l;
        const p = this.power = Math.max(1, opts.power);

        const bail = this.kind === 'bail';
        // Velocidade horizontal e vertical de saída (o "vertical" é só visual: altura do sprite).
        const v0 = bail ? Math.min(7.5, 2.5 + p * 0.28) : Math.min(13, Math.max(2.2, p * 0.95));
        this.vx = this.dx * v0; this.vz = this.dz * v0;
        this.vy = bail ? 6.8 : Math.min(9, 3 + p * 0.4) * (opts.lift > 0 ? opts.lift : 1);          // (cambalhota: o tempo no ar ≈ 0,62 s = a duração do giro)
        this.h = 0.01;
        this.g = 22;
        this.bounces = !bail && p >= 9 ? (p >= 14 ? 2 : 1) : 0;

        // Giro do sprite (capota) e escolha do clipe no ar.
        this.heading = Math.atan2(this.dx, this.dz) + (Math.random() < 0.5 ? 0 : Math.PI);
        // (personagens 2,5D: cada direção é um DESENHO — girar a direção fazia a cambalhota pular de pose a cada quadro. O clipe já capota
        //  o corpo; a direção fica a do arremesso.)
        const flat = !!(this.av.actor && this.av.actor.sheet && this.av.actor.sheet.isNpc);
        const spinMag = bail || flat ? 0 : (p >= 8 ? Math.min(10, (p - 5) * 0.8) : Math.min(2, p * 0.25));
        this.spin = spinMag * (Math.random() < 0.5 ? -1 : 1);
        this.tumbling = bail || p >= 11;                         // cambalhota (vs braços soltos)
        if (this.tumbling) this.heading = Math.atan2(this.dx, this.dz);          // (o clipe rola para a FRENTE: de frente para onde voa)
        // DE BRUÇOS ou DE COSTAS: de frente para onde voa (o golpe veio por trás), o corpo cai para a frente e fica de bruços — deita
        // com o 'lie_f' e levanta com o 'getup_f' (empurra o chão, de quatro, ajoelha); de costas para onde voa, 'lie' e 'getup' (senta
        // e levanta). A cambalhota termina de costas. Quem morre fica de costas (a pose do 'dead' que vem depois).
        { let a = this.heading - Math.atan2(this.dx, this.dz); a = Math.atan2(Math.sin(a), Math.cos(a)); this.prone = !this.tumbling && !bail && !this.lethal && Math.abs(a) < Math.PI / 2; }
        this.air = 0;                                            // tempo no ar desde a decolagem/o último quique (a pose usa airPh)

        this.phase = 'air';
        this.t = 0;
        this.rest = this.lethal ? 0.9 : Math.min(1.5, 0.45 + p * 0.05);   // tempo caído antes de levantar
        this.done = false;
        this.landed = false;                                     // já tocou o chão pela 1ª vez
        this._start();
        // COM FÍSICA DE VERDADE (combat/PhysRagdoll.js): o atropelamento e o golpe forte (não a cambalhota de quem pula do veículo) — o corpo
        // cai em pedaços com juntas; quando para, a pose fica e ele levanta dela (ou fica ali, morto). Sem boneco 3D, longe ou sem vaga: o
        // arremesso encenado abaixo.
        this.phys = this.kind === 'hit' && typeof PhysRagdoll !== 'undefined' ? PhysRagdoll.start(this) : null;
    }

    // 'trip' (TIRO NA PERNA, não letal — NPC._shotReact): o mesmo desabar, com o embalo da corrida (opts.run: a velocidade, m/s) e a perna
    // atingida (opts.side 'R'|'L') presa/varrida — o corpo passa por cima dela; no chão um instante (Config.ragdoll.phys.trip.rest) e levanta.
    // 'jolt' (CAÍDO E VIVO levou bala ou chute — NPC.hitDown): o corpo sai da pose de deitado de agora, o pedaço atingido (opts.part:
    // 'torso' | 'legs') empurrado, o resto mole; assenta e FICA no chão (stay: sem levantar — quem decide é o dono, no onEnd).
    _collapse(opts) {
        const a = this.av.actor, l = hypot(opts.dx, opts.dz) || 1, p = this.power = Math.max(0, opts.power || 0);
        const jolt = this.kind === 'jolt';
        this.stay = jolt || !!opts.stay;
        this.part = opts.part || 'torso';
        this.lethal = this.kind === 'trip' || jolt ? !!opts.lethal : opts.lethal !== false;
        this.side = opts.side || 'R';
        this.run = opts.run || null;
        this.onLand = opts.onLand || null; this.onWall = null;
        this.dx = opts.dx / l; this.dz = opts.dz / l;
        this.vx = this.dx * p; this.vz = this.dz * p; this.vy = 0; this.h = 0; this.spin = 0;
        this.heading = a.heading || 0;                            // (cai de onde está virado: a física decide de bruços ou de costas)
        this.tumbling = false; this.prone = jolt && !!opts.prone; this.bounces = 0; this.air = 0;
        if (jolt) this.vy = p * 0.35;                             // (o tranco levanta um pouco o pedaço atingido)
        const T = Config.ragdoll.phys && Config.ragdoll.phys.trip;
        this.t = 0; this.rest = jolt ? 0.05 : this.kind === 'trip' ? (T && T.rest) || 0.45 : 0.9; this.done = false; this.landed = jolt;
        this.phase = 'air';
        this.phys = typeof PhysRagdoll !== 'undefined' ? PhysRagdoll.start(this) : null;
        if (!this.phys) {                                         // (sem vaga — quem chamou devia ter perguntado —: cai com o clipe)
            if (jolt) { this.landed = true; this.phase = 'rest'; return; }      // (já no chão: fica como está)
            a.play(this.lethal ? 'dead' : 'lie', 'none', { restart: true });
            this.landed = true; this.phase = 'rest';
        }
    }

    _start() {
        const a = this.av.actor;
        a.play(this.tumbling ? 'tumble' : 'flail', 'none', { restart: true });
        a.setHeading(this.heading);
        this._applyVisual();
    }

    _applyVisual() {
        const a = this.av.actor, p = this.av.pos;
        a.setPosition(p.x, p.z);
        a.setHeading(this.heading);
        a.mesh.position.y = 0.5 + Math.max(0, this.h);
    }

    // Move com colisão simples: terra, prédios e muros — e os CARROS (Ragdoll.carAt: o corpo para na lataria). Batendo rápido (acima de
    // Config.posture.splat m/s): PRENSADO — para ali, cai junto da parede/do carro e fica caído mais tempo (onWall: o dano e o estalo).
    _move(dt) {
        const p = this.av.pos, sp = hypot(this.vx, this.vz);
        const nx = p.x + this.vx * dt, nz = p.z + this.vz * dt;
        let wall = false;
        if (Ragdoll.carAt && sp > 1 && Ragdoll.carAt(nx, nz, 0.3)) { wall = true; this.vx *= -0.15; this.vz *= -0.15; }
        else if (MapGeo.isLand(nx, nz)) { p.x = nx; p.z = nz; }
        else { this.vx *= -0.2; this.vz *= -0.2; }
        if (MapGeo.resolveCircle(p, 0.45)) { wall = true; this.vx *= 0.35; this.vz *= 0.35; }     // bateu num prédio: perde velocidade
        const S = typeof Config !== 'undefined' && Config.posture;
        if (wall && S && sp > S.splat && !this.splatted && !this.lethal && this.kind !== 'bail') {
            this.splatted = true;
            this.vx = this.vz = 0; this.spin = 0;
            this.rest += S.splatRest;
            if (this.phase === 'air') { this.bounces = 0; this.h = Math.min(this.h, 0.2); this.vy = Math.min(this.vy, 0); }
            if (this.onWall) this.onWall(sp);
        }
    }

    update(dt) {
        if (this.done) return;
        const a = this.av.actor;
        this.t += dt;

        if (this.phys) {
            if (!this.landed && this.phys.grounded) { this.landed = true; if (this.onLand) this.onLand(this.power); }
            if (this.phys.update(dt)) { this._physEnd(); return; }
            const S = Config.posture;
            if (this.phys.wallHit && !this.splatted && !this.lethal && S) {
                this.splatted = true; this.rest += S.splatRest;
                if (this.onWall) this.onWall(this.phys.wallHit);
            }
            // (o ator — e a câmera, e quem procura ele no mapa — acompanha a bacia; o rumo fica)
            const pel = this.phys.pelvis();
            this.av.pos.x = pel.x; this.av.pos.z = pel.z;
            this._applyVisual();
            return;
        }
        if (this.phase === 'air') {
            this.air += dt;
            this.h += this.vy * dt;
            this.vy -= this.g * dt;
            this._move(dt);
            this.heading += this.spin * dt;
            // Pose do clipe no ar, pela FASE (qualquer nº de quadros): a cambalhota (uma volta por ciclo) gira conforme o tempo (forte =
            // várias voltas); o ragdoll balança os membros 2,5 vezes por segundo.
            // (fase acumulada, não air × ritmo: o quique zera o `air` e a pose pulava de volta ao começo do giro — agora segue girando)
            const turns = !this.tumbling ? 2.5 : this.kind === 'bail' ? 1 / 0.62 : 1.5 + this.power * 0.05;
            this.airPh = ((this.airPh || 0) + dt * turns) % 1;
            a.setPhase(this.airPh);
            if (this.h <= 0 && this.vy < 0) this._land();
        } else if (this.phase === 'slide') {
            // Deslizando de bruços: atrito constante até parar.
            const sp = hypot(this.vx, this.vz);
            if (sp > 0.25) {
                const k = Math.max(0, sp - 12 * dt) / sp;
                this.vx *= k; this.vz *= k;
                this._move(dt);
                this.heading += this.spin * dt * Math.min(1, sp / 6);
                this.spin *= Math.exp(-3 * dt);
            } else { this.vx = this.vz = 0; this.phase = 'rest'; this.t = 0; }
        } else if (this.phase === 'rest') {
            if (this.t >= this.rest) {
                if (this.lethal) { this._finish(true); return; }
                if (this.stay) { this._finish(false); return; }       // (o tranco no caído: fica deitado — o dono segue)
                this.phase = 'rise';
                if (!(this.prone && a.play('getup_f', 'none', { restart: true }))) a.play('getup', 'none', { restart: true });
                if (this.kind === 'bail') a.setPhase(0.5);            // (cambalhota termina agachado: pula a 1ª metade)
            }
        } else if (this.phase === 'rise') {
            // (ainda desliza um pouco enquanto levanta, no caso da cambalhota)
            const sp = hypot(this.vx, this.vz);
            if (sp > 0.25) { const k = Math.max(0, sp - 10 * dt) / sp; this.vx *= k; this.vz *= k; this._move(dt); }
            a.update(dt, 1);
            if (a.done) { this._finish(false); return; }
        }
        this._applyVisual();
    }

    // O corpo físico parou: a pose fica onde caiu (actor._ragPose), o ator vai para onde a pose de deitado bate com a bacia, de bruços
    // ou de costas, e segue o de sempre — caído um tempo e levanta (ou termina morto).
    _physEnd() {
        const r = this.phys.finish(), a = this.av.actor;
        this.phys = null;
        this.prone = r.prone; this.heading = r.heading;
        this.av.pos.x = r.x; this.av.pos.z = r.z;
        if (!this.landed) { this.landed = true; if (this.onLand) this.onLand(this.power); }
        this.h = 0; this.vx = this.vz = 0; this.spin = 0;
        if (!(this.prone && a.play('lie_f', 'none', { restart: true }))) { this.prone = false; a.play('lie', 'none', { restart: true }); }
        this.phase = 'rest'; this.t = 0;
        this._applyVisual();
        const C3 = typeof PhysRagdoll !== 'undefined' && PhysRagdoll.char3dOf(a);
        if (C3) { C3._hd = this.heading; C3._hv = 0; }                     // (o boneco vai direto ao rumo novo, sem a mola do giro)
    }

    // Tocou o chão: quica (se forte) ou passa a deslizar/levantar.
    _land() {
        const a = this.av.actor;
        this.h = 0;
        const impactVy = -this.vy;
        if (!this.landed) { this.landed = true; if (this.onLand) this.onLand(this.power); }
        if (this.bounces > 0) {
            this.bounces--;
            this.vy = impactVy * 0.38;
            this.vx *= 0.7; this.vz *= 0.7;
            this.air = 0;
            return;
        }
        if (this.kind === 'bail') {
            // Cambalhota termina em pé (agachado): levanta direto.
            this.phase = 'rise';
            a.play('getup', 'none', { restart: true });
            a.setPhase(0.5);                                      // (do meio do levantar: já está agachado)
            this.vx *= 0.5; this.vz *= 0.5;
            return;
        }
        this.phase = 'slide';
        if (this.lethal) this.prone = false;                     // (prensado e morto no ar: termina de costas, como o 'dead')
        if (!(this.prone && a.play('lie_f', 'none', { restart: true }))) { this.prone = false; a.play('lie', 'none', { restart: true }); }
    }

    _finish(dead) {
        this.done = true;
        if (this.phys) { this.phys.dispose(); this.phys = null; }        // (terminou no meio do voo físico: solta o corpo Havok)
        const a = this.av.actor;
        a.mesh.position.y = 0.5;
        if (this.av.onEnd) this.av.onEnd(dead, this);
    }
}

// ============================================================================
// Casualty — pessoa AVULSA (sem NavMesh): o motorista arrancado de um carro, o ciclista/motoqueiro que caiu.
// Voa/rola com o Ragdoll; depois de levantar sai correndo (foge do ladrão) e some; se morreu, fica caída
// um tempo (sprite de morto com sangue) e some.
// ============================================================================
class Casualty {
    // opts: { variant, sheet ('civA'|'civB'), threat: {x,z}, dx, dz, power, lethal, kind, remount }
    // remount = { bike, variant, onMount(bike) }: piloto que caiu numa batida (entregador, mototáxi) — levanta, sacode a poeira e VOLTA
    // andando para a moto (levanta a moto se ela tombou e sobe), sem pânico. Se a moto sumiu ou foi roubada, segue a pé, tranquilo.
    constructor(game, pos, opts) {
        this.g = game;
        this.id = 'c' + (Casualty._n = (Casualty._n || 0) + 1);
        this.hp = opts.hp || 100;                       // (ALVO como os pedestres: leva tiro, apanha, é atropelado — takeDamage/takeBump)
        this.remount = opts.remount || null;
        // look = { sheet: NpcSheet, row } (o piloto 2,5D que caiu da moto: mesmo tipo e cores)
        const sheet = opts.look ? opts.look.sheet : game.sprites.sheets[opts.sheet || 'civA'];
        this.actor = new SpriteActor(game.scene, sheet, opts.look ? opts.look.row : opts.variant || 2, 'casualty');
        this.pos = new BABYLON.Vector3(pos.x, 0, pos.z);
        this.threat = opts.threat || { x: pos.x, z: pos.z };
        this.state = 'rag';
        this.life = 0;
        this.alive = true;
        this.dead = false;
        this.heading = 0;
        this.power = opts.power || 0;
        if (opts.walkOut) {                                                     // DESCEU andando (o passageiro): sem arremesso, já foge
            this.rag = null; this._knock = null; this.heading = opts.face || 0;
            this.actor.setPosition(this.pos.x, this.pos.z); this.actor.setHeading(this.heading);
            this._up();
            return;
        }
        this._knock = !opts.lethal && typeof Injury !== 'undefined' ? Injury.knock({ power: this.power, kind: 'crash' }) : null;
        this.rag = new Ragdoll({
            actor: this.actor, pos: this.pos,
            onEnd: (dead) => this._ragEnd(dead),
        }, { dx: opts.dx, dz: opts.dz, power: opts.power, kind: opts.kind || 'eject', lethal: opts.lethal, stay: !!this._knock, onLand: (p) => this._land(p) });
        this.heading = this.rag.heading;
    }

    get position() { return this.pos; }
    get rag() { return this.state === 'rag' ? this._rag : null; }
    get downed() { return this.state === 'down' && this.alive; }           // (apagado/agonizando no chão: alvo deitado — Combat.lying)
    set rag(r) { this._rag = r; }

    // DANO (bala, golpe, atropelamento, explosão — Combat, Collisions, como NPC.takeDamage): zerou a vida, morre (o corpo desaba ou voa e
    // fica; matar é homicídio do jogador — onKill); com impacto forte, é arremessado de novo; senão o susto: larga a moto e foge.
    takeDamage(amount, from, source, impact, kind) {
        if (this.dead || !this.alive) return;
        this.hp -= amount;
        if (from && from.x !== undefined) this.threat = { x: from.x, z: from.z };
        const lethal = this.hp <= 0, g = this.g;
        this.remount = null;                                                    // (apanhou/levou tiro: não volta para a moto — foge)
        if (lethal) { this.alive = false; this._killBy = source; }
        else if (source === 'player' && !this._assault && g.heat) { this._assault = true; g.heat.commit('assault'); }
        if (this.state === 'rag') { if (lethal && this._rag) this._rag.lethal = true; return; }      // (voando/deslizando: cai morto)
        this.actor._writhe = null;
        const p = this.pos, fx = from ? p.x - from.x : 0, fz = from ? p.z - from.z : 0, l = hypot(fx, fz) || 1;
        let im = impact && impact.power >= Config.ragdoll.minPower ? impact : null;
        if (!im && lethal) {
            const C = Config.ragdoll.phys, phys = typeof PhysRagdoll !== 'undefined' && PhysRagdoll.can(this.actor, p);
            im = phys ? { dx: fx / l, dz: fz / l, power: (C.collapse && C.collapse[kind === 'gun' ? 'gun' : 'melee']) || 2, kind: 'collapse' } : { dx: fx / l, dz: fz / l, power: 1.5 };
        }
        if (im) {
            this.state = 'rag'; this.life = 0; this._knock = null;
            this._rag = new Ragdoll({ actor: this.actor, pos: p, onEnd: (dead) => this._ragEnd(dead) },
                { dx: im.dx, dz: im.dz, power: im.power, kind: im.kind || 'hit', lift: im.lift, lethal, onLand: (pw) => this._land(pw) });
            this.heading = this._rag.heading;
            return;
        }
        if (this.state !== 'down' && this.state !== 'rise') this._up();          // (de pé: foge de quem bateu)
    }
    // ESBARRÃO de carro (vehicle/Collisions, a faixa leve): cambaleia e sai correndo de lá.
    takeBump(R, from) {
        if (this.dead || !this.alive || this.state === 'rag') return;
        this.hp -= R.dmg;
        if (typeof Flinch !== 'undefined') Flinch.stagger(this, { dx: R.dx, dz: R.dz, power: Math.min(1.5, 0.4 + R.power * 0.2), amp: 1.5 });
        if (from) this.threat = { x: from.x, z: from.z };
        if (this.state !== 'down' && this.state !== 'rise') { this.remount = null; this._up(); }
    }

    _land(power) {
        const g = this.g, p = this.pos;
        if (power > 4) { AudioFX.thud(p.x, p.z); g.combat.spark(p.x, 0.6, p.z, [0.9, 0.85, 0.7]); }
    }

    _ragEnd(dead) {
        const a = this.actor;
        this.heading = this.rag.heading;
        if (dead) {
            this.dead = true; this.alive = false; this.state = 'dead'; this.life = 0;
            a.play('dead', 'none', { restart: true }); a.setPhase(1);          // (já deitado: só a pose final; a poça vem do play)
            a.setHeading(this.heading);
            const ev = this.g.npcCtx && this.g.npcCtx.events;                   // (matou quem tinha caído: homicídio — o mesmo de um pedestre)
            if (this._killBy !== undefined && ev && ev.onKill) ev.onKill(this, this._killBy, 'npc');
            return;
        }
        // BATIDA MODERADA (Injury.knock, a tabela 'crash' — sorteada ao ser arremessado: o Ragdoll não levanta): APAGOU (imóvel um tempo) ou
        // ficou AGONIZANDO no chão antes de levantar.
        const kn = this._knock;
        this._knock = null;
        if (kn) {
            const I = Config.injury, [k0, k1] = I.ko || [18, 40];
            this.downMode = kn; this.state = 'down'; this.life = 0;
            this.downT = kn === 'ko' ? (k0 + Math.random() * (k1 - k0)) * 0.6 : 14 + Math.random() * 12;
            this._prone = !!this._rag.prone;
            a.play(this._prone ? 'lie_f' : 'lie', 'none', { restart: true }) || a.play('lie', 'none', { restart: true });
            a.setPhase(1); a.setHeading(this.heading);
            if (kn === 'agony' && I.writhe > 0) a._writhe = { t0: typeof Flinch !== 'undefined' ? Flinch.now() : 0, seed: Math.random() * 6.28, k: I.writhe, kick: 0 };
            return;
        }
        this._up();
    }

    // De pé de novo: volta para a moto (batida) ou foge (arrancado do carro).
    _up() {
        const a = this.actor;
        if (this.remount) {
            this.state = 'back'; this.life = 0;
            a.play('idle', 'none', { restart: true }); a.setHeading(this.heading);
            this.wait = 0.7 + Math.random() * 0.5;                              // atordoado um instante antes de ir buscar a moto
            return;
        }
        this.state = 'flee'; this.life = 0;
        // Foge do ladrão (e não de volta para o carro).
        const dx = this.pos.x - this.threat.x, dz = this.pos.z - this.threat.z, l = hypot(dx, dz) || 1;
        this.fx = dx / l; this.fz = dz / l;
        this.heading = Math.atan2(this.fx, this.fz);
        a.play('scared', 'none', { restart: true });
    }

    // Retorna false quando deve ser removido.
    update(dt) {
        this.life += dt;
        const a = this.actor;
        if (this.state === 'rag') {
            this.rag.update(dt);
        } else if (this.state === 'down') {                                    // apagado / agonizando no chão
            a.update(dt);
            if ((this.downT -= dt) <= 0) {
                a._writhe = null;
                this.state = 'rise'; this.riseT = 3;
                if (!(this._prone && a.play('getup_f', 'none', { restart: true }))) a.play('getup', 'none', { restart: true });
            }
        } else if (this.state === 'rise') {
            a.update(dt);
            if (a.done || (this.riseT -= dt) <= 0) this._up();
        } else if (this.state === 'back') {
            return this._back(dt);
        } else if (this.state === 'flee') {
            const sp = 6.2, p = this.pos;
            const nx = p.x + this.fx * sp * dt, nz = p.z + this.fz * sp * dt;
            if (MapGeo.isLand(nx, nz)) { p.x = nx; p.z = nz; }
            MapGeo.resolveCircle(p, 0.4);
            a.setPosition(p.x, p.z); a.setHeading(this.heading);
            a.update(dt, 1.3);
            const f = this.g.camera.target;
            if (this.life > 9 || (this.life > 3 && hypot(p.x - f.x, p.z - f.z) > 70)) return false;
        } else {
            a.update(dt);
            if (this.life > 30) return false;
        }
        return true;
    }

    // A moto ainda está lá, livre, para o piloto voltar? (não roubada, não pegando fogo, não removida do mundo)
    _bikeOk() {
        const b = this.remount && this.remount.bike, vm = this.g.vehicleManager;
        if (!b || b.gone || b.controlled || b.hold || b.burning > 0 || b.riderVariant != null) return false;
        if (b.wrecked && !b.canRaise) return false;
        if (vm && vm.vehicles && b instanceof Vehicle && !vm.vehicles.includes(b)) return false;      // (mototáxi: adaptador, sem Vehicle)
        return true;
    }
    // Voltando para a moto: anda até o lado dela, levanta se tombou e sobe. Moto perdida: vai embora andando (sem medo).
    _back(dt) {
        const a = this.actor, p = this.pos, R = this.remount;
        if (this.wait > 0) { this.wait -= dt; a.update(dt); return true; }
        if (!this._bikeOk()) {
            if (!this.calm) {                                                   // perdeu a moto: segue a pé, tranquilo
                this.calm = true; this.life = 0;
                const ang = Math.random() * Math.PI * 2; this.fx = Math.sin(ang); this.fz = Math.cos(ang); this.heading = ang;
                a.play('walk', 'none', { restart: true });
            }
            const nx = p.x + this.fx * 1.5 * dt, nz = p.z + this.fz * 1.5 * dt;
            if (MapGeo.isLand(nx, nz)) { p.x = nx; p.z = nz; }
            MapGeo.resolveCircle(p, 0.4);
            a.setPosition(p.x, p.z); a.setHeading(this.heading); a.update(dt);
            const f = this.g.camera.target;
            return !(this.life > 14 || (this.life > 3 && hypot(p.x - f.x, p.z - f.z) > 70));
        }
        const b = R.bike, bp = b.position, dx = bp.x - p.x, dz = bp.z - p.z, d = hypot(dx, dz);
        if (this.lift > 0) {                                                    // levantando a moto tombada
            this.lift -= dt; a.update(dt);
            if (this.lift <= 0 && b.wrecked) { b.raise(); AudioFX.thud(bp.x, bp.z); }
            return true;
        }
        if (d > 1.05) {
            const sp = d > 6 ? 3.2 : 1.7;                                       // longe: trota (com pressa, não com medo); perto: anda
            this.heading = Math.atan2(dx, dz);
            p.x += dx / d * Math.min(d, sp * dt); p.z += dz / d * Math.min(d, sp * dt);
            MapGeo.resolveCircle(p, 0.4);
            if (a.clipName !== (sp > 2 ? 'run' : 'walk')) a.play(sp > 2 ? 'run' : 'walk', 'none');
            a.setPosition(p.x, p.z); a.setHeading(this.heading); a.update(dt, sp > 2 ? 0.75 : 1);
            if (this.life > 25) { this.remount = null; return this._back(dt); } // (não conseguiu chegar: desiste)
            return true;
        }
        if (b.wrecked) { this.lift = 0.6; a.play('pick', 'none', { restart: true }) || a.play('idle', 'none'); a.setHeading(Math.atan2(dx, dz)); return true; }
        // sobe na moto: o piloto volta a ser o desenho do veículo e o trânsito retoma de onde parou
        b.setRider(R.variant);
        b.driver = true;
        if (b.mode !== undefined) { b.mode = 'drive'; b.route = null; b.detour = null; b.lat = b.latTarget = 0; b.stuck = 0; }
        if (R.onMount) R.onMount(b);
        return false;
    }

    dispose() { this.actor.dispose(); }
}
