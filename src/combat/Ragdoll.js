// ============================================================================
// Ragdoll — quem leva um impacto (tiro, golpe, atropelamento, explosão), cai de um veículo ou desaba.
//
// Tudo é FÍSICA (combat/PhysRagdoll.js — o Havok — com os momentos de combat/Impact.js): nenhum clipe de arremesso. Aqui ficam a ordem
// das coisas (no ar → parou → caído um tempo → levanta, ou fica ali) e a sobra para quem não tem corpo físico (longe, fora da câmera, sem
// vaga — PhysRagdoll.why): um ponto de massa com a mesma velocidade, g = 9,81 e o atrito do asfalto, já na pose de deitado.
//
// Serve a qualquer "avatar" { actor: SpriteActor, pos: Vector3 vivo, onEnd(dead, rag) }: jogador, NPC, policial ou Casualty.
// ============================================================================

class Ragdoll {
    // opts:
    //   dx, dz   a direção do impacto; power = a força dele em m/s (o dano, o som e os desfechos leem; sem `vel`, é a velocidade de saída)
    //   kind     'hit' | 'bail' (pulou do veículo) | 'eject' (arrancado) | 'crash' | 'collapse' (desaba onde está) | 'trip' (tiro na perna) |
    //            'jolt' (já caído: levou bala ou chute; fica no chão)
    //   vel      {x, y, z} a velocidade que o corpo leva (m/s: a do veículo de onde saiu, a da queda); run = a da corrida
    //   imp      { J: {x, y, z} N·s, at: {x, y, z} } o momento no ponto atingido (Impact.strikeAt, a bala)
    //   burst    { x, y, z, v } a explosão · car { v, nx, nz, face } o carro que atinge · from = o veículo de onde saiu · pose { h, pitch }
    //   lethal, stay (não levanta: o dono decide — Injury.knock), side ('R'|'L': a perna atingida), onLand(power), onWall(velocidade)
    constructor(av, opts) {
        this.av = av;
        this.kind = opts.kind || 'hit';
        const jolt = this.kind === 'jolt', here = jolt || this.kind === 'collapse' || this.kind === 'trip';
        this.lethal = this.kind === 'collapse' ? opts.lethal !== false : !!opts.lethal;
        this.stay = jolt || !!opts.stay;
        this.onLand = opts.onLand || null;
        this.onWall = opts.onWall || null;          // PRENSADO: (velocidade) — bateu rápido numa parede ou num carro (Config.posture.splat)
        const l = hypot(opts.dx || 0, opts.dz || 0) || 1, p = this.power = Math.max(0, opts.power || 0);
        this.dx = (opts.dx || 0) / l; this.dz = (opts.dz || 0) / l;
        this.side = opts.side || 'R';
        this.imps = opts.imp ? [opts.imp] : [];
        this.burst = opts.burst || null; this.car = opts.car || null; this.from = opts.from || null; this.pose = opts.pose || null;
        this.vel = opts.vel || (here ? opts.run : this.burst || this.car ? opts.run : { x: this.dx * p, y: 0, z: this.dz * p }) || null;
        this.limp = this.lethal || this.stay;       // (sem sentidos: nenhum músculo segura)
        const a = this.av.actor, T = Config.ragdoll.phys && Config.ragdoll.phys.trip;
        // (quem sai de um veículo parte como ia nele: virado para a frente, sentado no banco ou montado)
        if (this.from && this.from.body) {
            const f = this.from.body.getDirection(BABYLON.Axis.Z);
            a.setHeading(Math.atan2(f.x, f.z));
            const V = this.from.visual;
            const same = !!(V && V.rider && typeof Char3D !== 'undefined' && Char3D.handOver(V.rider, a) && Char3D.shownOf(a));
            const rode = a.play(this.from.isBike ? 'ride_moto' : 'sit', 'none', { restart: true }), S = this.from.isBike && rode && V && V.seat;
            if (S && S.y) this.pose = { h: same ? 0 : S.y, pitch: 0 };            // (a origem do clipe de pilotar é o BANCO: sem isso ele nasceria dentro do chão — o boneco que pilotava já está lá)
        }
        this.heading = a.heading || 0;              // (cai de onde está virado: a física decide de bruços ou de costas)
        this.prone = jolt && !!opts.prone;
        this.t = 0; this.done = false; this.landed = jolt; this.phase = 'air';
        this.rest = jolt ? 0.05 : this.kind === 'trip' ? (T && T.rest) || 0.45 : this.lethal ? 0.9 : Math.min(1.5, 0.45 + p * 0.05);      // tempo caído antes de levantar
        this.phys = typeof PhysRagdoll !== 'undefined' ? PhysRagdoll.start(this) : null;
        // (o boneco 3D de quem acabou de entrar em cena — o piloto que caiu da moto — leva uns quadros: espera por ele, já em movimento)
        this.wait = !this.phys && !jolt && typeof PhysRagdoll !== 'undefined' && PhysRagdoll.stats.lastWhy === 'sem boneco 3D' ? 0.3 : 0;
        if (!this.phys) this._point(jolt, here);
        this._applyVisual();
    }

    // Sem corpo físico: o ponto de massa — a velocidade que ele teria (a dele + o momento ÷ a massa), já deitado.
    _point(jolt, here) {
        const v = this.vel || { x: 0, z: 0 }, b = this.burst, I = this.imps[0], m = Config.impact.body;
        this.vx = v.x + (I ? I.J.x / m : 0); this.vz = v.z + (I ? I.J.z / m : 0); this.vy = v.y || 0;
        this.h = (this.pose && this.pose.h) || 0;
        if (b) { this.vx += this.dx * b.v * 0.9; this.vz += this.dz * b.v * 0.9; this.vy += b.v * 0.35; }
        if (this.car) { this.vx = this.dx * this.power; this.vz = this.dz * this.power; this.vy = this.power * 0.15; }      // (Searle: sai rasante, com a velocidade do carro)
        if (this.wait > 0) return;                                             // (ainda na pose de antes)
        if (jolt) { this.phase = 'rest'; return; }                             // (já no chão: fica como está)
        this._drop(here);
    }
    _drop(here) {
        const s = hypot(this.vx, this.vz), a = this.av.actor;
        this.prone = !this.lethal && s > 0.5 && Math.sin(this.heading) * this.vx + Math.cos(this.heading) * this.vz > 0;      // (de frente para onde vai: de bruços)
        if (s > 0.5) this.heading = Math.atan2(this.vx, this.vz) + (this.prone ? 0 : Math.PI);
        if (here && s < 1.5) { a.play(this.lethal ? 'dead' : 'lie', 'none', { restart: true }); this._land(); return; }
        this._lie();
        a.setHeading(this.heading);
        if (this.h <= 0 && this.vy <= 0) this._land();
    }
    _lie() {
        const a = this.av.actor;
        if (!(this.prone && a.play('lie_f', 'none', { restart: true }))) { this.prone = false; a.play('lie', 'none', { restart: true }); }
    }

    _applyVisual() {
        const a = this.av.actor, p = this.av.pos;
        a.setPosition(p.x, p.z);
        a.setHeading(this.heading);
        a.mesh.position.y = 0.5 + Math.max(0, this.h || 0);
    }

    // O ponto de massa anda com colisão simples: terra, prédios e muros, carros (Ragdoll.carAt). Batendo rápido (acima de
    // Config.posture.splat m/s): PRENSADO — para ali e fica caído mais tempo (onWall: o dano e o estalo).
    _move(dt) {
        const p = this.av.pos, sp = hypot(this.vx, this.vz);
        const nx = p.x + this.vx * dt, nz = p.z + this.vz * dt;
        let wall = false;
        if (Ragdoll.carAt && sp > 1 && Ragdoll.carAt(nx, nz, 0.3)) { wall = true; this.vx *= -0.05; this.vz *= -0.05; }
        else if (MapGeo.isLand(nx, nz)) { p.x = nx; p.z = nz; }
        else { this.vx = this.vz = 0; }
        if (MapGeo.resolveCircle(p, 0.45)) { wall = true; this.vx *= 0.35; this.vz *= 0.35; }
        if (wall) this._splat(sp);
    }
    _splat(sp) {
        const S = Config.posture;
        if (!S || !(sp > S.splat) || this.splatted || this.lethal || this.kind === 'bail') return;
        this.splatted = true; this.rest += S.splatRest;
        if (this.onWall) this.onWall(sp);
    }

    update(dt) {
        if (this.done) return;
        const a = this.av.actor;
        this.t += dt;
        if (this.phys) {
            if (!this.landed && this.phys.grounded) this._touch();
            if (this.phys.update(dt)) { this._physEnd(); return; }
            if (this.phys.wallHit) this._splat(this.phys.wallHit);
            // (o ator — e a câmera, e quem procura ele no mapa — acompanha a bacia; o rumo fica)
            const pel = this.phys.pelvis();
            this.av.pos.x = pel.x; this.av.pos.z = pel.z;
            this._applyVisual();
            return;
        }
        if (this.wait > 0) {
            this.wait -= dt;
            const q = this.av.pos;
            q.x += this.vx * dt; q.z += this.vz * dt; this.h += this.vy * dt;
            this.vel = { x: this.vx, y: this.vy, z: this.vz }; this.imps = []; this.burst = null; this.car = null;
            this.pose = Object.assign({}, this.pose, { h: Math.max(0, this.h) });
            this._applyVisual();
            if ((this.phys = PhysRagdoll.start(this))) { this.wait = 0; return; }
            if (this.wait <= 0) this._drop(this.kind === 'collapse' || this.kind === 'trip');
            return;
        }
        const G = 9.81, mu = (Config.ragdoll.phys && Config.ragdoll.phys.friction) || 0.66;
        if (this.phase === 'air') {
            this.h += this.vy * dt - 0.5 * G * dt * dt;
            this.vy -= G * dt;
            this._move(dt);
            if (this.h <= 0 && this.vy < 0) this._land();
        } else if (this.phase === 'slide') {
            const sp = hypot(this.vx, this.vz), k = sp > 0 ? Math.max(0, sp - mu * G * dt) / sp : 0;
            this.vx *= k; this.vz *= k;
            if (k > 0) this._move(dt); else { this.phase = 'rest'; this.t = 0; }
        } else if (this.phase === 'rest') {
            if (this.t >= this.rest) {
                if (this.lethal) { this._finish(true); return; }
                if (this.stay) { this._finish(false); return; }       // (o tranco no caído: fica deitado — o dono segue)
                this.phase = 'rise';
                if (!(this.prone && a.play('getup_f', 'none', { restart: true }))) a.play('getup', 'none', { restart: true });
            }
        } else if (this.phase === 'rise') {
            a.update(dt, 1);
            if (a.done) { this._finish(false); return; }
        }
        this._applyVisual();
    }

    _touch() { this.landed = true; if (this.onLand) this.onLand(this.power); }
    // O ponto de massa chegou ao chão: a pancada para a queda, e o atrito dela (μ × a velocidade vertical) tira parte da horizontal (Searle).
    _land() {
        const sp = hypot(this.vx, this.vz), mu = (Config.ragdoll.phys && Config.ragdoll.phys.friction) || 0.66;
        const k = sp > 0 ? Math.max(0, sp + mu * Math.min(0, this.vy)) / sp : 0;
        this.vx *= k; this.vz *= k; this.h = 0; this.vy = 0;
        if (!this.landed) this._touch();
        this.phase = 'slide'; this.t = 0;
    }

    // O corpo físico parou: a pose fica onde caiu (actor._ragPose), o ator vai para onde a pose de deitado bate com a bacia, de bruços
    // ou de costas, e segue o de sempre — caído um tempo e levanta (ou termina morto).
    _physEnd() {
        const r = this.phys.finish(), a = this.av.actor;
        this.phys = null;
        this.prone = r.prone; this.heading = r.heading;
        this.av.pos.x = r.x; this.av.pos.z = r.z;
        if (!this.landed) this._touch();
        this.h = 0; this.vx = this.vz = this.vy = 0;
        this._lie();
        this.phase = 'rest'; this.t = 0;
        this._applyVisual();
        const C3 = typeof PhysRagdoll !== 'undefined' && PhysRagdoll.char3dOf(a);
        if (C3) { C3._hd = this.heading; C3._hv = 0; }                     // (o boneco vai direto ao rumo novo, sem a mola do giro)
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
        if (typeof Char3D !== 'undefined') Char3D._pick = 0;                    // (o boneco 3D dele já no próximo quadro)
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
        // (sem lugar nem clipe o boneco 3D não nasce, e sem ele não há corpo físico)
        this.actor.setPosition(this.pos.x, this.pos.z);
        this.actor.play('idle', 'none');
        this.rag = new Ragdoll({
            actor: this.actor, pos: this.pos,
            onEnd: (dead) => this._ragEnd(dead),
        }, { dx: opts.dx, dz: opts.dz, power: opts.power, vel: opts.vel, from: opts.from, pose: opts.pose, car: opts.car, kind: opts.kind || 'eject', lethal: opts.lethal, stay: !!this._knock, onLand: () => this._land() });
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
        if (this.state === 'rag') { if (lethal && this._rag) this._rag.lethal = true; return; }      // (voando/deslizando: cai morto — o tiro empurra o corpo: Combat)
        this.actor._writhe = null;
        const p = this.pos;
        let im = impact && impact.power >= Config.ragdoll.minPower ? impact : null;
        if (!im && lethal) im = Impact.collapse(this, from, impact, null);
        if (im) {
            this.state = 'rag'; this.life = 0; this._knock = null;
            this._rag = new Ragdoll({ actor: this.actor, pos: p, onEnd: (dead) => this._ragEnd(dead) },
                Object.assign({}, im, { lethal, onLand: () => this._land() }));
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

    _land() { AudioFX.thud(this.pos.x, this.pos.z); }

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
