// ============================================================================
// Ragdoll — quem leva um impacto (tiro, golpe, atropelamento, explosão), cai de um veículo ou desaba.
//
// Tudo é FÍSICA (combat/PhysRagdoll.js — o Havok — com os momentos de combat/Impact.js): nenhum clipe de arremesso. Aqui ficam a ordem
// das coisas (no ar → parou → caído um tempo → levanta, ou fica ali) e a sobra para quem não tem corpo físico (longe, fora da câmera, sem
// vaga — PhysRagdoll.why): um ponto de massa com a mesma velocidade, g = 9,81, o chão na altura e na inclinação que ele tem e o atrito dele,
// já na pose de deitado.
//
// A QUEDA (combat/Falls.js): cada pancada do corpo abaixo de onde ele partiu — o pé do penhasco, uma pedra no meio da encosta, a rua embaixo
// do viaduto — vai para av.onFall com a velocidade que ele perdeu nela; vivo e em água funda, ele termina ali, nadando (rag.water).
//
// Serve a qualquer "avatar" { actor: SpriteActor, pos: Vector3 vivo, onEnd(dead, rag), onFall({ v, drop, x, z, water }) }: jogador, NPC,
// policial ou Casualty.
// ============================================================================

class Ragdoll {
    // opts:
    //   dx, dz   a direção do impacto; power = a força dele em m/s (o dano, o som e os desfechos leem; sem `vel`, é a velocidade de saída)
    //   kind     'hit' | 'bail' (pulou do veículo) | 'eject' (arrancado) | 'crash' | 'collapse' (desaba onde está) | 'trip' (tiro na perna) |
    //            'fall' (perdeu o chão: Falls) | 'jolt' (já caído: levou bala ou chute; fica no chão)
    //   vel      {x, y, z} a velocidade que o corpo leva (m/s: a do veículo de onde saiu, a da queda); run = a da corrida
    //   imp      { J: {x, y, z} N·s, at: {x, y, z} } o momento no ponto atingido (Impact.strikeAt, a bala)
    //   burst    { x, y, z, v } a explosão · car { v, nx, nz, face } o carro que atinge · from = o veículo de onde saiu · pose { h, pitch }
    //   lethal, stay (não levanta: o dono decide — Injury.knock), side ('R'|'L': a perna atingida), onLand(power), onWall(velocidade)
    //   y0       a altura (m, absoluta) de onde ele já vinha caindo (o helicóptero, o paraquedas que não abriu); sem ela, a de onde está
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
        const up0 = this.from && CarDynamics.airborne(this.from) ? this.from.air.y - Relief.at(av.pos.x, av.pos.z) : 0;
        if (up0 > 0) this.pose = Object.assign({ pitch: 0 }, this.pose, { h: ((this.pose && this.pose.h) || 0) + up0 });      // (o veículo está no ar: sai da altura dele)
        this.heading = a.heading || 0;              // (cai de onde está virado: a física decide de bruços ou de costas)
        this.prone = jolt && !!opts.prone;
        this.t = 0; this.done = false; this.landed = jolt; this.phase = 'air';
        this.rest = jolt ? 0.05 : this.kind === 'trip' ? (T && T.rest) || 0.45 : this.lethal ? 0.9 : Math.min(1.5, 0.45 + p * 0.05);      // tempo caído antes de levantar
        // As alturas (m): `y` a dele agora (o que o segura ali, ou a do voo, e o que a pose dá acima disso) e `y0` a de onde caiu; `h` a do corpo
        // acima do terreno, enquanto voa, e `base` a do que o segura (0 no chão; o tabuleiro, o telhado): o desenho e a câmera seguem as duas.
        const q = av.pos, up = a.mesh.position.y - 0.5;
        this.y = (up > 0.3 ? Relief.at(q.x, q.z) + up : a.under ? Relief.ground(q.x, q.z) : PhysRagdollInst.floorAt(q.x, q.z, Relief.at(q.x, q.z))) + ((this.pose && this.pose.h) || 0);
        this.y0 = opts.y0 === undefined ? this.y : opts.y0;
        this.h = 0; this.base = up > 0.3 ? up : 0;
        this.phys = typeof PhysRagdoll !== 'undefined' ? PhysRagdoll.start(this) : null;
        // (o boneco 3D de quem acabou de entrar em cena — o piloto que caiu da moto — leva uns quadros: espera por ele, já em movimento)
        this.wait = !this.phys && !jolt && typeof PhysRagdoll !== 'undefined' && PhysRagdoll.stats.lastWhy === 'sem boneco 3D' ? 0.3 : 0;
        if (!this.phys) this._point(jolt, here);
        this._applyVisual();
    }

    // A velocidade do corpo agora (m/s), e se ele está caindo (no ar, longe do chão).
    get speed() { return this.phys ? this.phys.speed || 0 : Math.hypot(this.vx || 0, this.vy || 0, this.vz || 0); }
    get falling() { return !this.done && this.h - this.base > 1; }

    // Sem corpo físico: o ponto de massa — a velocidade que ele teria (a dele + o momento ÷ a massa), já deitado.
    _point(jolt, here) {
        const v = this.vel || { x: 0, z: 0 }, b = this.burst, I = this.imps[0], m = Config.impact.body;
        this.vx = v.x + (I ? I.J.x / m : 0); this.vz = v.z + (I ? I.J.z / m : 0); this.vy = v.y || 0;
        this._rise(!(this.pose && this.pose.h > 0));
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
        if (here && s < 1.5) { a.play(this.lethal ? 'dead' : 'lie', 'none', { restart: true }); this._touch(); return; }
        this._lie();
        a.setHeading(this.heading);
    }
    _lie() {
        const a = this.av.actor;
        if (!(this.prone && a.play('lie_f', 'none', { restart: true }))) { this.prone = false; a.play('lie', 'none', { restart: true }); }
    }

    _applyVisual() {
        const a = this.av.actor, p = this.av.pos;
        a.setPosition(p.x, p.z);
        a.setHeading(this.heading);
        a.mesh.position.y = 0.5 + Math.max(this.base, this.h);
    }

    // O ponto de massa anda com colisão simples: terra (a água, só caindo nela do alto), prédios e muros, carros (Ragdoll.carAt) — nada
    // disso com ele voando por cima. Batendo rápido (acima de Config.posture.splat m/s): PRENSADO — para ali e fica caído mais tempo
    // (onWall: o dano e o estalo).
    _move(dt) {
        const p = this.av.pos, sp = hypot(this.vx, this.vz), low = this.h < 3;
        const nx = p.x + this.vx * dt, nz = p.z + this.vz * dt;
        let wall = false;
        if (low && Ragdoll.carAt && sp > 1 && Ragdoll.carAt(nx, nz, 0.3)) { wall = true; this.vx *= -0.05; this.vz *= -0.05; }
        else if (MapGeo.isLand(nx, nz) || this.y > PhysRagdollInst.floorAt(nx, nz, this.y) + 0.6) { p.x = nx; p.z = nz; }
        else { this.vx = this.vz = 0; }
        if (low && MapGeo.resolveCircle(p, 0.45)) { wall = true; this.vx *= 0.35; this.vz *= 0.35; }
        if (wall) this._splat(sp);
    }
    // A altura do ponto de massa acima do terreno; pousado (on), é a do que o segura: o viaduto, um telhado, ou 0 no próprio chão.
    _rise(on) {
        const p = this.av.pos, h = Math.max(0, this.y - Relief.at(p.x, p.z));
        this.base = on && h > 0.3 ? h : 0;
        this.h = on ? this.base : h;
    }
    // UM PASSO: voa — g e a resistência do ar — até encontrar o chão, na altura e na inclinação que ele tem ali. O que a velocidade tem para
    // dentro dele é a pancada, que o atrito acompanha (Searle: μ × ela, no que sobra); no chão, esse mesmo resto é a ladeira que puxa e o
    // atrito que segura. Devolve true quando parou.
    _glide(dt) {
        const p = this.av.pos, G = Falls.G, y = this.y + this.vy * dt - 0.5 * G * dt * dt, v0 = Math.hypot(this.vx, this.vy, this.vz);
        this.vy = Falls.fly(this.vy, dt);
        this._move(dt);
        const f = PhysRagdollInst.floorAt(p.x, p.z, this.y + 1);
        if (y > f + 0.01) { this.phase = 'air'; this.y = y; this._rise(false); return false; }
        this.y = f; this._rise(true);
        if (this._sea(f, v0)) return false;
        const S = this.base > 0 || Falls.depth(p.x, p.z) > 0 ? Ragdoll.LEVEL : Falls.slope(p.x, p.z), l = Math.hypot(S.s, 1), mu = PhysRagdollInst.grip(p.x, p.z);
        const vn = Math.max(0, -(this.vy - this.vx * S.x - this.vz * S.z) / l);
        this.vx -= S.x / l * vn; this.vz -= S.z / l * vn; this.vy += vn / l;
        const sp = Math.hypot(this.vx, this.vy, this.vz), k = sp > 0 ? Math.max(0, sp - mu * vn) / sp : 0;
        this.vx *= k; this.vz *= k; this.vy *= k;
        if (!this.landed) this._touch();
        this.phase = 'slide';
        if (vn > 1) this._blow(Math.hypot(vn, sp * (1 - k)), f);
        return k === 0 && S.s < mu;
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
        if (this.phys && !this.phys.parts.length) this._lost();
        if (this.phys) {
            if (!this.landed && this.phys.grounded) this._touch();
            const end = this.phys.update(dt), pel = this.phys.pelvis(), hit = this.phys.blow;
            if (hit) { this.phys.blow = 0; this._blow(hit, pel.y - 0.15); }
            if (end) { this._physEnd(); return; }
            if (this.phys.wallHit) this._splat(this.phys.wallHit);
            // (o ator — e a câmera, e quem procura ele no mapa — acompanha a bacia; o rumo fica)
            this.av.pos.x = pel.x; this.av.pos.z = pel.z;
            if (this._sea(pel.y, Math.max(this.phys.speed, this._v || 0))) return;
            this._v = this.phys.speed;
            this.base = 0; this.h = Math.max(0, pel.y - Relief.at(pel.x, pel.z) - 1);
            this._applyVisual();
            return;
        }
        if (this.wait > 0) {
            this.wait -= dt;
            const q = this.av.pos;
            q.x += this.vx * dt; q.z += this.vz * dt; this.y += this.vy * dt;
            const on = PhysRagdollInst.floorAt(q.x, q.z, this.y + 1);
            this.y = Math.max(this.y, on); this._rise(this.y === on);
            this.vel = { x: this.vx, y: this.vy, z: this.vz }; this.imps = []; this.burst = null; this.car = null;
            this.pose = Object.assign({}, this.pose, { h: this.y - on });
            this._applyVisual();
            if ((this.phys = PhysRagdoll.start(this))) { this.wait = 0; return; }
            if (this.wait <= 0) this._drop(this.kind === 'collapse' || this.kind === 'trip');
            return;
        }
        if (this.phase === 'air' || this.phase === 'slide') {
            const still = this._glide(dt);
            if (this.done) return;
            if (still || this.t > Config.falls.maxTime) { this.phase = 'rest'; this.t = 0; this.vx = this.vy = this.vz = 0; }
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

    // UMA PANCADA (m/s que o corpo perdeu nela, na altura y): bem abaixo de onde ele partiu é queda, e o dono dele paga por ela (Falls). Quem
    // cai de mais alto demora mais para levantar.
    _blow(v, y, water = false) {
        const p = this.av.pos, drop = this.y0 - y;
        if (!Falls.on || !(drop > Config.falls.blow.below)) return;
        this.rest = Math.max(this.rest, Math.min(3, 0.45 + v * 0.14));
        if (this.av.onFall) this.av.onFall({ v, drop, x: p.x, z: p.z, water: water || Falls.depth(p.x, p.z) > 0 });
    }
    // VIVO E EM ÁGUA FUNDA, na altura y e a v m/s: entrou nela — a pancada é essa velocidade — e termina aqui, nadando. Se ela o matou, boia.
    _sea(y, v) {
        const p = this.av.pos;
        if (this.lethal || this.limp || this.stay || !(Falls.depth(p.x, p.z) > Config.falls.water.swim) || y > AquaticLocomotionController.floatY(p.x, p.z) + 0.9) return false;
        if (this.t < 0.6 && !(this.y0 - y > 1)) return false;                  // (já estava nela: o golpe joga um pouco, e ele segue nadando)
        this._blow(v, y, true);
        if (this.lethal) return false;
        this.water = true; this.y = y; this.base = 0;
        this._finish(false);
        return true;
    }

    // O corpo físico parou: a pose fica onde caiu (actor._ragPose), o ator vai para onde a pose de deitado bate com a bacia, de bruços
    // ou de costas, e segue o de sempre — caído um tempo e levanta (ou termina morto).
    _physEnd() {
        const y = this.phys.pelvis().y, r = this.phys.finish(), a = this.av.actor;
        this.phys = null;
        this.prone = r.prone; this.heading = r.heading;
        this.av.pos.x = r.x; this.av.pos.z = r.z;
        if (!this.landed) this._touch();
        this.y = PhysRagdollInst.floorAt(r.x, r.z, y); this._rise(true); this.vx = this.vz = this.vy = 0;
        this._lie();
        this.phase = 'rest'; this.t = 0;
        this._applyVisual();
        const C3 = typeof PhysRagdoll !== 'undefined' && PhysRagdoll.char3dOf(a);
        if (C3) { C3._hd = this.heading; C3._hv = 0; }                     // (o boneco vai direto ao rumo novo, sem a mola do giro)
    }

    // The physical body was taken away while he was still in it: he falls the rest of the way, straight down, as who never had one.
    _lost() {
        const p = this.av.pos;
        this.phys = null;
        this.y = Relief.at(p.x, p.z) + this.h;
        this.vx = this.vy = this.vz = 0;
        this._drop(true);
    }

    _finish(dead) {
        this.done = true;
        if (this.phys) { this.phys.dispose(); this.phys = null; }        // (terminou no meio do voo físico: solta o corpo Havok)
        const a = this.av.actor;
        a.mesh.position.y = 0.5 + this.base;
        if (this.av.onEnd) this.av.onEnd(dead, this);
    }
}

Ragdoll.LEVEL = { x: 0, z: 0, s: 0 };                                          // (a inclinação do que é plano: água, tabuleiro, telhado)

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
        this._knock = !opts.lethal && opts.kind !== 'fall' && typeof Injury !== 'undefined' ? Injury.knock({ power: this.power, kind: 'crash' }) : null;      // (de um penhasco: diz a queda — Falls.onCasualty)
        // (sem lugar nem clipe o boneco 3D não nasce, e sem ele não há corpo físico)
        this.actor.setPosition(this.pos.x, this.pos.z);
        this.actor.play('idle', 'none');
        this.rag = new Ragdoll({
            actor: this.actor, pos: this.pos,
            onEnd: (dead) => this._ragEnd(dead), onFall: (B) => Falls.onCasualty(this, B),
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
            this._throw(Object.assign({}, im, { lethal }));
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
    // De pé (ou caído) e arremessado de novo, ou sem chão embaixo dos pés (Falls).
    _throw(o) {
        this.state = 'rag'; this.life = 0;
        this._rag = new Ragdoll({ actor: this.actor, pos: this.pos, onEnd: (dead) => this._ragEnd(dead), onFall: (B) => Falls.onCasualty(this, B) },
            Object.assign({ onLand: () => this._land() }, o));
        this.heading = this._rag.heading;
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
        // Foge do ladrão (e não de volta para o carro); caído na água, volta antes para a terra (WayBack).
        const p = this.pos, dx = p.x - this.threat.x, dz = p.z - this.threat.z, l = hypot(dx, dz) || 1;
        this.way = MapGeo.waterDepth(p.x, p.z) > 0 ? new WayBack(this.g.nav, p) : null;
        this.fx = dx / l; this.fz = dz / l;
        this.heading = Math.atan2(this.fx, this.fz);
        a.play('scared', 'none', { restart: true });
    }
    // Um passo a pé de `v` m/s na direção em que vai: nada, se está na água; em terra, só onde há chão — num penhasco, segue pela beira ou
    // pelo pé dele; ou cai (Falls).
    _step(v, dt) {
        const p = this.pos, a = this.actor, x0 = p.x, z0 = p.z, swim = MapGeo.waterDepth(x0, z0) > 0;
        if (swim) v = Config.npc.swimSpeed;
        if (this.way) {                                                          // (da água para a terra: e daí segue na direção em que vinha)
            const to = this.way.aim(p, dt), d = to ? hypot(to.x - x0, to.z - z0) : 0;
            if (d > 0.05) { this.fx = (to.x - x0) / d; this.fz = (to.z - z0) / d; this.heading = Math.atan2(this.fx, this.fz); }
            else if (!to) v = 0;
        }
        const nx = x0 + this.fx * v * dt, nz = z0 + this.fz * v * dt;
        if (swim || MapGeo.isLand(nx, nz)) { p.x = nx; p.z = nz; }
        MapGeo.resolveCircle(p, 0.4);
        const r = swim ? Falls.OK : Falls.walker(this, x0, z0, p, this.fx * v, this.fz * v, dt);
        if (r === Falls.FALL) { this._throw(Falls.body(p.x, p.z, this.fx * v, this.fz * v)); return false; }
        if (r === Falls.HELD) { const S = Falls.slope(x0, z0), s = this.fx * S.z - this.fz * S.x > 0 ? 1 : -1; if (S.s > 0.2) { this.fx = S.z / S.s * s; this.fz = -S.x / S.s * s; this.heading = Math.atan2(this.fx, this.fz); } }
        if (swim !== !!this._swim) { this._swim = swim; if (swim) a.play('swim', 'none', { restart: true }); }
        if (this.way && this.way.there(p, x0, z0, dt)) this.way = null;
        return true;
    }

    // Retorna false quando deve ser removido.
    update(dt) {
        this.life += dt;
        const a = this.actor;
        if (this.state === 'rag') {
            Falls.cry(this, this.rag);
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
            const p = this.pos;
            if (!this._step(6.2, dt)) return true;
            if (!this._swim) a.play('scared', 'none');
            a.setPosition(p.x, p.z); a.setHeading(this.heading);
            a.update(dt, 1.3);
            const f = this.g.camera.target;
            if (this.life > (this._swim ? 60 : 9) || (this.life > 3 && hypot(p.x - f.x, p.z - f.z) > 70)) return false;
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
            if (!this._step(1.5, dt)) return true;
            if (!this._swim) a.play('walk', 'none');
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
