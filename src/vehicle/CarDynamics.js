// ============================================================================
// CarDynamics — a camada PROCEDURAL por cima do modelo arcade do carro (vehicle/Vehicle.js — o Havok só desliza o chassi no plano e
// gira na guinada; inclinação, salto e capotamento são do desenho):
//   • ARQUÉTIPO (Config.vehicle.arch, pela classe do catálogo): centro de massa (altura e para a frente), subesterço em alta e o
//     arrasto do EMBALO (freio-motor + rolamento + ar). A massa é a do modelo (CarSheet). Quem usa: Vehicle.drive/_applyMotion (o carro
//     do jogador), Vehicle._coastTick (sem motorista), CarArt3D.animate (rolagem/mergulho × comY), Game._burnout (limite de capotar).
//   • NO AR (Config.vehicle.air): a altura do carro segue o chão (Relief.at) enquanto as rodas encostam; numa crista rápida o chão cai
//     mais rápido que a gravidade deixa o carro cair e as rodas soltam — voo balístico, sem tração (só o controle no ar: arfagem pelo
//     acelerador, rolagem e um pouco de guinada pelo volante, e o nariz pesado caindo). Pousou torto: capota (Vehicle.rollover);
//     de cabeça para baixo: fica capotado. `wheels` = rodas encostadas (0–4), lido pelo HUD/teste.
//   • RISCO DE CAPOTADO (Config.crash.hazard): OPERATIONAL → INVERTED_LEAKING (vazando: a poça cresce no chão) → ON_FIRE (o fogo de
//     sempre — CarDamage) → TOTAL_LOSS (carcaça carbonizada: Vehicle.destroyed não deixa entrar).
// ============================================================================

const CarDynamics = {
    STATE: { OK: 'OPERATIONAL', LEAK: 'INVERTED_LEAKING', FIRE: 'ON_FIRE', LOSS: 'TOTAL_LOSS' },
    G: 9.81,

    // ------------------------------------------------------------------ arquétipo
    // O arquétipo do modelo `spec` (pela classe; sem classe: sedã).
    arch(spec) {
        const A = Config.vehicle.arch, cls = spec && spec.cls;
        return A[cls] || A[A.alias[cls]] || A.sedan;
    },
    // Fator de capotamento pelo centro de massa: < 1 = capota com menos força (van, SUV), > 1 = precisa de mais (esportivo baixo).
    rollK(car) { return Math.max(0.7, Math.min(1.25, Config.vehicle.comRef / car.arch.comY)); },
    // Desaceleração (m/s², ≥ 0) do embalo a `v` m/s: freio-motor (× engineK; mais forte em giro alto) + rolamento + ar.
    coastDrag(car, v, engineK = 1) {
        const A = car.arch, av = Math.abs(v), r = Math.min(1, av / Math.max(1, car.spec.maxSpeed || 26));
        return A.engine * engineK * (0.4 + 0.6 * r) + A.roll + A.aero * av * av;
    },

    // ------------------------------------------------------------------ no ar
    // Avança o salto (todo quadro, Vehicle.syncVisual — só o carro do jogador, com o relevo ligado). Desenha pelo tLift/tPitch/tRoll
    // do carro 3D (o mesmo caminho do capotamento).
    airTick(car, dt) {
        const vis = car.visual, AC = Config.vehicle.air;
        if (dt <= 0 || !vis || !('tRoll' in vis) || car.tumble || car.capsized || typeof Relief === 'undefined' || !Relief.on) { if (car.air) this._airOff(car); return; }
        const p = car.position, gy = Relief.at(p.x, p.z), v = car.velocity, sp = Math.hypot(v.x, v.z);
        let A = car.air;
        if (!A) A = car.air = { on: false, y: gy, vy: 0, gPrev: gy, px: p.x, pz: p.z, pitch: 0, roll: 0, pr: 0, rr: 0, vx: 0, vz: 0, wheels: 4 };
        const jump = Math.hypot(p.x - A.px, p.z - A.pz) > 3 + sp * dt * 2;
        A.px = p.x; A.pz = p.z;
        if (jump) { A.y = A.gPrev = gy; A.vy = 0; if (A.on) this._airOff(car); return; }      // (teleporte: não é salto)
        // a velocidade com que o chão sobe debaixo do carro — degrau para cima (beirada de ponte, laje) não é rampa: o carro só sobe nele,
        // sem ser lançado; e rampa nenhuma lança mais que 60% da velocidade para cima. (Degrau para baixo é o barranco: ele voa.)
        const step = gy - A.gPrev, vyG = step > 0.5 + sp * dt * 0.6 ? 0 : Math.max(-sp, Math.min(sp * 0.6, step / dt));
        A.gPrev = gy;
        A.vy -= this.G * dt; A.y += A.vy * dt;
        if (A.y <= gy) {                                                         // as rodas no chão: o chão empurra o carro (subindo, ele embala para cima)
            if (A.on) this._land(car, A, -A.vy);
            A.y = gy; A.vy = Math.max(A.vy, vyG);
            A.wheels = 4;
            return;
        }
        if (!A.on) {
            if (A.y - gy < AC.minGap || sp < AC.minSpeed) { A.wheels = 4; return; }      // (suspensão estendida: meio-fio, ondulação)
            A.on = true; A.vx = v.x; A.vz = v.z;
            A.pitch = -Math.atan2(A.vy, Math.max(1, sp)) * 0.8;                 // sai com o ângulo da rampa (negativo = nariz para cima)
            A.roll = 0; A.pr = 0; A.rr = 0;
            car.slide = 0;
        }
        A.wheels = 0;
        // o nariz pesado cai (torque do centro de massa à frente) e o giro amortece
        A.pr += AC.comTorque * car.arch.comZ * dt;
        const d = Math.exp(-AC.damp * dt);
        A.pr *= d; A.rr *= d;
        A.pitch += A.pr * dt; A.roll += A.rr * dt;
        vis.tLift = A.y - gy; vis.tPitch = A.pitch; vis.tRoll = A.roll;
    },
    // No ar: nada de tração nem de grip — o chassi segue o embalo da decolagem (com o ar freando um pouco); acelerador e volante giram o
    // carro (arfagem, rolagem e um pouco de guinada). Bater em algo no ar continua sendo batida (Vehicle._crashCheck).
    airDrive(car, throttle, steer, dt) {
        const A = car.air, AC = Config.vehicle.air, vel = car._v;
        car.phys.getLinearVelocityToRef(vel);
        car._crashCheck(vel, dt);
        if (!A || !A.on) return;
        A.pr += throttle * AC.pitch * dt;                                       // acelerador: nariz para baixo; ré: para cima
        A.rr -= steer * AC.roll * dt;
        const k = Math.exp(-car.arch.aero * Math.hypot(A.vx, A.vz) * dt);
        A.vx *= k; A.vz *= k;
        car.phys.setLinearVelocity(car._nv.set(A.vx, vel.y, A.vz));
        car.phys.setAngularVelocity(car._av.set(0, steer * AC.yaw, 0));
        (car._cmd || (car._cmd = new BABYLON.Vector3())).set(A.vx, vel.y, A.vz);
        car.lastSteer = steer; car.throttle = throttle; car.braking = false; car.accelerating = false;
    },
    airborne(car) { return !!(car.air && car.air.on); },
    // Pousou com `vy` m/s para baixo: de pé (sobra a pancada na suspensão e o dano acima de safeVy), torto (capota) ou de teto para baixo.
    _land(car, A, vy) {
        const AC = Config.vehicle.air, vis = car.visual, up = Math.cos(A.roll) * Math.cos(A.pitch);
        const side = Math.abs(A.roll) >= Math.abs(A.pitch), roll = A.roll, pitch = A.pitch;
        this._airOff(car);
        if (vis && vis._vh !== undefined) { vis._vh -= Math.min(3, vy * 0.25); vis._vp += pitch * 2; }      // (a suspensão afunda no pouso)
        if (vy > AC.safeVy && vy > Config.crash.minDv) car._impact(vy, 0, 0);       // (a pancada do pouso conta como uma batida de vy m/s)
        if (up >= AC.tipCos) return;
        const C = Config.crash;
        if (up < 0) {                                                            // de cabeça para baixo: fica assim
            car.capsized = true; car.engineDead = true; car.dent = 3;
            if (vis && 'tRoll' in vis) { vis.tRoll = side ? Math.PI : 0; vis.tPitch = side ? 0 : Math.PI; }
            if (Vehicle.onTumbleEnd) Vehicle.onTumbleEnd(car, true);
            return;
        }
        // torto: o canto que pegou primeiro vira o carro para aquele lado (o torque do pouso)
        car.rollover((side ? C.rollDv : C.flipDv) + vy, side ? -Math.sign(roll) : 0, side ? 0 : Math.sign(pitch));
    },
    _airOff(car) {
        const A = car.air, vis = car.visual;
        if (!A) return;
        if (A.on && vis && 'tRoll' in vis && !car.tumble && !car.capsized) vis.tLift = vis.tPitch = vis.tRoll = 0;
        A.on = false; A.pitch = A.roll = A.pr = A.rr = 0; A.wheels = 4;
    },

    // ------------------------------------------------------------------ risco de capotado
    // O "cima" do carro contra a vertical (1 de pé, −1 de teto para baixo): do desenho (capotando, no ar) ou do estado.
    upDot(car) {
        const vis = car.visual;
        if (vis && 'tRoll' in vis) return Math.cos(vis.tRoll || 0) * Math.cos(vis.tPitch || 0);
        return car.capsized ? -1 : 1;
    },
    // Avança a máquina de estados (Vehicle.syncVisual, só de quem está virado ou já entrou nela).
    hazardTick(car, dt) {
        const H = Config.crash.hazard, S = this.STATE;
        let Z = car.hz;
        if (!Z) {
            if (car.isBike || car.spec.boat || car.spec.armored || car.spec.fire === false) return;
            Z = car.hz = { s: S.OK, t: 0, inv: 0, puddle: null, r: 0 };
        }
        if (car.wrecked && Z.s !== S.LOSS) { Z.s = S.LOSS; Z.t = 0; }
        Z.t += dt;
        const inverted = this.upDot(car) < H.upDot;
        if (Z.s === S.OK) {
            Z.inv = inverted ? Z.inv + dt : 0;
            if (Z.inv >= H.grace) { Z.s = S.LEAK; Z.t = 0; }
        } else if (Z.s === S.LEAK) {
            this._puddle(car, Z, dt);
            if (!inverted && !car.tumble) { Z.s = S.OK; Z.t = 0; Z.inv = 0; }   // desvirado: para de vazar (a poça fica)
            else if (Z.t >= H.leak) {
                Z.s = S.FIRE; Z.t = 0;
                car.takeDamage(car.hp * 10 + 1, 'env');                            // (o fogo e a explosão de sempre: CarDamage; × 10 passa da skill Lataria)
                if (car.burning > 0) car.burning = H.fire;
            }
        } else if (Z.s === S.FIRE) {
            if (!(car.burning > 0) && !car.wrecked) { Z.s = S.OK; Z.inv = 0; }     // (apagado por fora — reaproveitado)
        } else if (Z.s === S.LOSS && Z.puddle && Z.t > 30) this._dropPuddle(Z);
    },
    // A POÇA de combustível no chão, debaixo do carro, crescendo enquanto vaza (e uns pingos).
    _puddle(car, Z, dt) {
        const H = Config.crash.hazard, p = car.position, sc = car.body.getScene();
        if (!Z.puddle) {
            const m = Z.puddle = BABYLON.MeshBuilder.CreateDisc('fuelPuddle' + car.id, { radius: 1, tessellation: 20 }, sc);
            m.rotation.x = Math.PI / 2; m.isPickable = false; m.material = this._puddleMat(sc);
            Z.r = 0.15;
        }
        Z.r = Math.min(H.puddleR, Z.r + dt * (H.puddleR / H.leak) * 1.2);
        const y = (typeof Relief !== 'undefined' && Relief.floor ? Relief.floor(p.x, p.z) : 0) + 0.035;
        Z.puddle.position.set(p.x, y, p.z);
        Z.puddle.scaling.set(Z.r, Z.r * 0.8, 1);
        Z.drip = (Z.drip || 0) - dt;
        if (Z.drip <= 0 && typeof game !== 'undefined' && game && game.combat) { Z.drip = 0.25; game.combat.spark(p.x + (Math.random() - 0.5), 0.5, p.z + (Math.random() - 0.5), [0.55, 0.45, 0.15], 0.4); }
    },
    _puddleMat(scene) {
        if (this._pm && this._pm.getScene() === scene) return this._pm;
        const m = this._pm = new BABYLON.StandardMaterial('fuelPuddleMat', scene);
        m.diffuseColor = new BABYLON.Color3(0.05, 0.045, 0.04); m.specularColor = new BABYLON.Color3(0.6, 0.55, 0.4); m.specularPower = 64;
        m.emissiveColor = new BABYLON.Color3(0.05, 0.03, 0.06); m.alpha = 0.78; m.zOffset = -2; m.backFaceCulling = false;
        return m;
    },
    _dropPuddle(Z) { if (Z.puddle) { Z.puddle.dispose(); Z.puddle = null; } },
    // O carro foi reaproveitado (teleporte do trânsito) ou descartado: zera o estado e tira a poça.
    reset(car) {
        if (car.hz) { this._dropPuddle(car.hz); car.hz = null; }
        if (car.air) this._airOff(car);
    },
};
