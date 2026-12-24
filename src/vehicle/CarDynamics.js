// ============================================================================
// CarDynamics — a camada PROCEDURAL por cima do modelo arcade do carro (vehicle/Vehicle.js — o Havok só desliza o chassi no plano e
// gira na guinada; inclinação, salto e capotamento são do desenho):
//   • ARQUÉTIPO (Config.vehicle.arch, pela classe do catálogo): centro de massa (altura e para a frente), subesterço em alta e o
//     arrasto do EMBALO (freio-motor + rolamento + ar). A massa é a do modelo (CarSheet). Quem usa: Vehicle.drive/_applyMotion (o carro
//     do jogador), Vehicle._coastTick (sem motorista), CarArt3D.animate (rolagem/mergulho × comY), Game._burnout (limite de capotar).
//   • PNEUS (Config.vehicle.tire, handle): o carro do jogador é um modelo de DOIS EIXOS. Cada um tem a sua carga (freando o peso vai para a
//     frente, acelerando para trás), o seu ângulo de deriva e um limite só para virar, frear e tracionar (círculo de atrito). Daí saem
//     sozinhos: a frente que abre com volante ou pé demais (tração dianteira), a traseira que sai (tração traseira, freada na curva,
//     freio de mão) e o contra-esterço que a traz de volta. Volante e pedais são progressivos. O motor é o do câmbio (vehicle/Gearbox.js).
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

    // ------------------------------------------------------------------ pneus
    // Aderência (m/s²) do carro agora: a da classe × pista molhada × habilidade × suspensão da tunagem × estado do pneu (k).
    mu(car, k = 1) { return car.arch.mu * (Weather.cur ? Weather.cur.gripMul : 1) * Vehicle.playerGrip * (car.tuneGrip || 1) * k; },
    // Freada máxima (m/s²): a de fábrica usa brakeK da aderência; freio melhor (tuneBrake 1..1,5) chega ao limite do pneu.
    brakeA(car) {
        const b = Config.vehicle.tire.brakeK;
        return car.arch.mu * Math.min(1, b + (1 - b) * 2 * ((car.tuneBrake || 1) - 1)) * (Weather.cur ? Weather.cur.brakeMul : 1);
    },
    // O pedal (-1..1) com o tempo do pé: aprofunda em tire.throttle / tire.brake s; aliviar é na hora.
    pedal(car, want, braking, dt) {
        const T = Config.vehicle.tire, p0 = car._ped || 0, w = Math.abs(want);
        const p = want * p0 < 0 || w === 0 ? 0 : Math.abs(p0);
        return (car._ped = Math.sign(want) * Math.min(w, p + dt / (braking ? T.brake : T.throttle)));
    },
    // Medidas do carro para as contas: entre-eixos e distância do centro de massa a cada eixo (m), altura dele e a parte do peso na frente.
    chassis(car) {
        if (car._chs) return car._chs;
        const T = Config.vehicle.tire, A = car.arch, L = T.base * 2 * (car.halfLen || 2.8), a = L / 2 - A.comZ, b = L - a;
        return (car._chs = { L, a, b, h: A.comY * Config.vehicle.scale, front: b / L });
    },
    // Parte da aderência no eixo que traciona, arrancando (o peso vai para trás): m/s² no seco. Quem usa: Gearbox (0–100 da ficha).
    traction(car) {
        const A = car.arch, C = this.chassis(car);
        if (A.drv === '4') return A.mu;
        const s = A.drv === 'f' ? -1 : 1, w = A.drv === 'f' ? C.front : 1 - C.front, k = C.h / C.L * A.mu / this.G;
        return A.mu * w / (1 - s * k);                                          // (a = mu·(w ± a·h/(g·L)))
    },
    // Força de lado de um eixo (−1..1 da aderência) no ângulo de deriva α ÷ o do pico: cresce até o pico e, passando dele, cai aos poucos.
    side(x) {
        const a = Math.abs(x), K = Config.vehicle.tire.kinetic;
        return Math.sign(x) * (a < 1 ? a * (1.5 - 0.5 * a * a) : K + (1 - K) * Math.exp(-(a - 1) * 0.7));
    },
    // Um passo do carro do jogador no chão: DOIS EIXOS, cada um com a sua carga, o seu ângulo de deriva e o seu limite.
    // H = { fwd, lat, yaw, eng, brk }: entra a velocidade à frente e de lado (m/s, no referencial do nariz), a guinada extra (rad/s: pneu
    // furado, desalinhamento) e o que motor (com sinal) e freio (≥ 0) pedem (m/s²); sai a velocidade nova e a guinada (rad/s).
    // k = estado dos pneus (furado, careca).
    handle(car, H, steer, dt, k) {
        const V = Config.vehicle, T = V.tire, A = car.arch, C = this.chassis(car), mu = this.mu(car, k), hb = car._hb, dir = H.fwd < -0.1 ? -1 : 1;
        // volante: gira até onde o jogador pede, no tempo do braço (mais lento em alta velocidade e em carro de direção mole)
        const af0 = Math.abs(H.fwd), s0 = car._sw || 0, back = Math.abs(steer) < Math.abs(s0) || steer * s0 < 0;
        const rate = Math.max(1.5, T.wheel * (1.2 - A.usK * 0.7) - af0 * T.wheelV) * (back ? T.wheelBack : 1) * dt;
        const sw = car._sw = s0 + Math.max(-rate, Math.min(rate, steer - s0));
        car.lastSteer = sw;
        // roda da frente: devagar, o raio de giro do carro; rápido, o volante todo virado passa um pouco do pico do pneu (a frente escapa)
        const R = T.radius * (car.halfLen || 2.8) / 2.8 * Math.sqrt(2.1 / car.spec.turn) / Vehicle.playerTurn, lock = Math.atan(C.L / R), pk = T.peak;
        const muF = mu * (1 - A.usK * T.understeer - (A.drv === 'r' ? T.stagger : 0)), awd = A.drv === '4' ? 0.5 : A.drv === 'f' ? 1 : 0;
        const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
        // DRIFT: o jogador soltou a traseira de propósito, no freio de mão; enquanto acelerar com o volante virado, o motor a mantém fora
        if (hb && af0 > 5) car._drift = A.drv !== 'f';
        else if (!(car._ped > 0.2) || Math.abs(steer) < 0.2 || af0 < 3) car._drift = false;
        let u = H.fwd, v = H.lat, r = car._yaw || 0, psi = 0, ax = car._ax || 0, xf = 0, xr = car._xr || 0, spin = 0;
        for (let i = 0; i < n; i++) {
            const au = Math.abs(u), ud = Math.max(au, 2), sr = (v - C.b * r) / ud;
            const max = Math.min(lock, C.L * muF / (ud * ud) + T.over * pk);
            // (o cáster: com a traseira de lado, o volante solto aponta sozinho para onde o carro vai — parte do contra-esterço)
            const cast = u > 5 ? T.caster * (sr - Math.max(-pk, Math.min(pk, sr))) : 0;
            const d = Math.max(-lock, Math.min(lock, sw * max + cast + H.yaw * C.L / Math.max(ud, 6)));
            // carga de cada eixo: freando vai para a frente, acelerando para trás. Carregado, o pneu rende um pouco menos por quilo.
            const wf = Math.max(0.12, Math.min(0.88, C.front - ax * C.h / (C.L * this.G))), wr = 1 - wf;
            const capF = muF * wf * (1 - T.load * (wf / C.front - 1)), capR = mu * wr * (1 - T.load * (wr / (1 - C.front) - 1));
            // ao longo: motor no eixo que traciona, freio nos dois; além do limite a roda patina
            // (tração traseira: quanto mais a traseira já segura de lado, menos o motorista acelera; no drift, só para não rodar)
            const brk = Math.min(H.brk, au / h) * Math.sign(u), rb = T.rearBrake * wr, wantF = H.eng * awd, wantR = H.eng * (1 - awd);
            const used = T.foot * Math.min(1, car._drift ? Math.max(0, Math.abs(sr) - T.driftAt) / T.driftAt * 2 : Math.abs(xr));
            const fxF = Math.max(-capF * 0.97, Math.min(capF * 0.97, wantF - brk * (1 - rb)));
            let fxR = Math.max(-capR * 0.97, Math.min(capR * Math.min(0.97, Math.sqrt(1 - used * used)), wantR - brk * rb));
            spin = Math.max(spin, Math.abs(wantF) - capF, Math.abs(wantR) - capR);
            // de lado: o ângulo entre para onde a roda aponta e para onde ela vai, com a aderência que sobrou do círculo
            xf = ((v + C.a * r) / ud - d * dir) / pk; xr = sr / pk;
            const fyF = -this.side(xf) * Math.sqrt(capF * capF - fxF * fxF);
            let fyR = -this.side(xr) * Math.sqrt(capR * capR - fxR * fxR);
            if (hb) {                                                          // FREIO DE MÃO: roda travada arrasta contra o movimento e quase não segura de lado
                const vr = v - C.b * r, q = Math.min(capR * T.kinetic, (Math.hypot(u, vr) || 1) / h) / (Math.hypot(u, vr) || 1);
                fxR = -q * u; fyR = -q * T.locked * vr;
            }
            const cd = Math.cos(d), sd = Math.sin(d), u0 = u;
            u += (fxF * cd - fyF * sd + fxR + v * r) * h;
            v += (fyF * cd + fxF * sd + fyR - u0 * r) * h;
            r += (C.a * (fyF * cd + fxF * sd) - C.b * fyR) / (C.a * C.b * T.inertia) * h;
            // (a traseira saiu: a mão do motorista amortece a rodada — no drift, só quando ela já vai longe demais)
            const lost = hb ? 0 : car._drift ? (Math.abs(sr) - T.driftAt * 2) * 4 : Math.abs(xr) - 1;
            if (lost > 0) r *= Math.exp(-T.catch * Math.min(1, lost) * h);
            if (H.eng === 0 && u * u0 < 0) u = 0;
            // devagar as rodas só rolam: o carro segue o raio do volante
            const w = 1 - Math.min(1, Math.max(0, (au - 2) / 4));
            if (w > 0) { const q = 1 - Math.exp(-14 * w * h), rk = u * Math.tan(d) / C.L; r += (rk - r) * q; v += (C.b * rk - v) * q; }
            psi += r * h;
            ax += (fxF + fxR - ax) * (1 - Math.exp(-T.pitch * h));
        }
        car._yaw = r; car._ax = ax; car._xr = xr;
        // (de volta ao referencial do nariz de antes do passo: quem gira o carro é o Havok, com a guinada)
        const c = Math.cos(psi), s = Math.sin(psi);
        H.fwd = u * c - v * s; H.lat = u * s + v * c; H.yaw = psi / dt; H.eng = H.brk = 0;
        // o que os outros leem: slide (0..1, a traseira fora do pico — ou patinando), push (0..1, a frente)
        const au = Math.abs(u), lim = (x) => Math.max(0, Math.min(1, x)), on = lim((au - 3) / 4);
        const sl = Math.max(on * lim((Math.abs(xr) - 1.05) / 1.8), hb ? on * 0.5 : 0, A.drv === 'f' ? 0 : lim(spin / mu * 1.5) * 0.6);
        car.slide += (sl - car.slide) * (1 - Math.exp(-(sl > car.slide ? 9 : 4) * dt));
        if (car.slide < 1e-3) car.slide = 0;
        car.push = Math.max(on * lim((Math.abs(xf) - 1.15) / 1.5), A.drv === 'r' ? 0 : lim(spin / mu * 1.5) * 0.6);
    },

    // ------------------------------------------------------------------ the ground as a wall
    // The relief is real ground (combat/Falls.js). What is steeper than Config.world.cliffSlope no vehicle climbs: what its velocity V (corrected
    // here) has uphill is gone — the crash is the one _crashCheck sees —, and whoever ended on such ground slides down it. From above nothing holds
    // it: it goes over the edge (airTick), and who rides a motorbike or a bicycle falls off it. True: V changed.
    bank(car, V, dt) {
        const p = car.position;
        if (!Falls.on || car._onDeck || car.spec.boat || RoadPlan.bridgeH(p.x, p.z) > 0.05) return false;
        const max = Config.world.cliffSlope, sp = Math.hypot(V.x, V.z), A = car.air, air = !!A && A.on;
        let hit = false;
        if (sp > 0.3) for (let side = car.isBike ? 0 : -1; side <= 1; side += 2) {      // (the corners that go ahead; of a motorbike, its wheel)
            const kl = car.halfLen / sp, kw = car.isBike ? 0 : side * car.halfW / sp, x = p.x + V.x * kl + V.z * kw, z = p.z + V.z * kl - V.x * kw, S = Falls.slope(x, z);
            const up = S.s > max ? (V.x * S.x + V.z * S.z) / (S.s * S.s) : 0;
            if (up > 0 && !(air && A.y > Relief.ground(x, z))) { V.x -= S.x * up; V.z -= S.z * up; hit = true; }
        }
        if (hit && air) { A.vx = V.x; A.vz = V.z; }
        const S = Falls.slope(p.x, p.z);
        car._steep = S.s > max;
        if (!car._steep || air) return hit;
        if (car.isBike && car.riderVariant != null && Falls.edge(p.x, p.z, S)) {
            car.throwRider(-S.x / S.s, -S.z / S.s, Math.max(sp, Config.ragdoll.minPower), 'fall', { x: V.x, y: 0, z: V.z });
            car.fall();
        }
        // (no tyre holds there: what the handling did is worth nothing, it slides as it came, down and against the friction)
        const v = car.velocity, u = Math.hypot(v.x, v.z), a = this.G * dt / (1 + S.s * S.s), k = u > 0 ? Math.max(0, 1 - 0.5 * a * Math.hypot(S.s, 1) / u) : 0;
        if (!hit) { V.x = v.x; V.z = v.z; }
        V.x = V.x * k - S.x * a; V.z = V.z * k - S.z * a;
        return true;
    },

    // ------------------------------------------------------------------ no ar
    // Avança o salto (todo quadro, Vehicle.syncVisual — o carro do jogador e quem está num paredão, com o relevo ligado). Desenha pelo
    // tLift/tPitch/tRoll do carro 3D (o mesmo caminho do capotamento).
    airTick(car, dt) {
        const vis = car.visual, AC = Config.vehicle.air;
        if (dt <= 0 || !vis || !('tRoll' in vis) || car.tumble || car.capsized || typeof Relief === 'undefined' || !Relief.on) { if (car.air) this._airOff(car); return; }
        const p = car.position, gy = Relief.at(p.x, p.z), v = car.velocity, sp = Math.hypot(v.x, v.z);
        let A = car.air;
        if (!A) A = car.air = { on: false, y: gy, vy: 0, gPrev: gy, px: p.x, pz: p.z, pitch: 0, roll: 0, pr: 0, rr: 0, vx: 0, vz: 0, wheels: 4 };
        const jump = Math.hypot(p.x - A.px, p.z - A.pz) > 3 + sp * dt * 2;
        A.px = p.x; A.pz = p.z;
        if (jump) { A.y = A.gPrev = gy; A.vy = 0; A.slid = false; if (A.on) this._airOff(car); return; }      // (teleporte: não é salto)
        // a velocidade com que o chão sobe debaixo do carro — degrau para cima (beirada de ponte, laje) não é rampa: o carro só sobe nele,
        // sem ser lançado; e rampa nenhuma lança mais que 60% da velocidade para cima. (Degrau para baixo é o barranco: ele voa.)
        const step = gy - A.gPrev, vyG = step > 0.5 + sp * dt * 0.6 ? 0 : Math.max(-sp, Math.min(sp * 0.6, step / dt));
        A.gPrev = gy;
        A.vy -= this.G * dt; A.y += A.vy * dt;
        if (A.y <= gy) {                                                         // as rodas no chão: o chão empurra o carro (subindo, ele embala para cima)
            // (what the ground takes is the speed INTO it: of a car that comes straight down, all; on a hillside in the direction it flies, little. The
            // same at the foot of a cliff it came down along.)
            if (A.on || A.slid) { const S = Falls.slope(p.x, p.z), into = (v.x * S.x + v.z * S.z - A.vy) / Math.hypot(S.s, 1); if (A.on || into > AC.safeVy) this._land(car, A, into, v); }
            A.y = gy; A.vy = Math.max(A.vy, vyG); A.slid = car._steep;
            A.wheels = 4;
            return;
        }
        if (!A.on) {
            if (A.y - gy < AC.minGap || (sp < AC.minSpeed && !car._steep)) { A.wheels = 4; return; }      // (suspensão estendida: meio-fio, ondulação; devagar, só na beira de um paredão)
            A.on = true; A.vx = v.x; A.vz = v.z;
            A.pitch = -Math.atan2(A.vy, Math.max(1, sp)) * 0.8;                 // sai com o ângulo da rampa (negativo = nariz para cima)
            A.roll = 0; A.pr = 0; A.rr = 0; A.tipped = false;
            car.slide = 0;
        }
        A.wheels = 0;
        if (car._steep && !A.tipped) {                                          // (over the edge of a cliff)
            const f = car.fwdToRef(this._f || (this._f = new BABYLON.Vector3())), w = Math.min(AC.tipMax, AC.tip / Math.max(sp, 1)) / Math.max(sp, 1);
            A.tipped = true;
            A.pr += w * (v.x * f.x + v.z * f.z); A.rr -= w * (v.x * f.z - v.z * f.x);
        }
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
    // Pousou com `vy` m/s contra o chão (v = a velocidade no plano): de pé (sobra a pancada na suspensão e o dano acima de safeVy), torto (capota)
    // ou de teto para baixo.
    _land(car, A, vy, v) {
        const AC = Config.vehicle.air, vis = car.visual, up = Math.cos(A.roll) * Math.cos(A.pitch);
        const side = Math.abs(A.roll) >= Math.abs(A.pitch), roll = A.roll, pitch = A.pitch;
        this._airOff(car);
        if (vis && vis._vh !== undefined) { vis._vh -= Math.min(3, vy * 0.25); vis._vp += pitch * 2; }      // (a suspensão afunda no pouso)
        if (up < -0.8) {                                                         // de cabeça para baixo: fica assim
            car.capsized = true; car.engineDead = true; car.dent = 3;
            if (vis && 'tRoll' in vis) { vis.tRoll = side ? Math.PI : 0; vis.tPitch = side ? 0 : Math.PI; }
            if (Vehicle.onTumbleEnd) Vehicle.onTumbleEnd(car, true);
        } else if (up < AC.tipCos) {
            // Tilted: it turns over the corner that touched, to where the blow (which lifts that corner) and what it still runs (which throws the rest over
            // it) push it, half a turn for every 6 m or so of the way it has left.
            const f = car.fwdToRef(this._f || (this._f = new BABYLON.Vector3())), a = side ? roll : pitch, run = side ? -(v.x * f.z - v.z * f.x) : v.x * f.x + v.z * f.z;
            const dir = run * Math.abs(Math.sin(a)) - vy * Math.cos(a) * Math.sign(a) >= 0 ? 1 : -1, sp = Math.hypot(v.x, v.z);
            car.rollover(vy, 0, 0, { roll, pitch, flip: !side, dir, halves: Math.max(1, Math.min(5, Math.round(0.6 + sp * sp / 60 + Math.random() * 0.8))) });
        }
        if (vy > AC.safeVy && vy > Config.crash.minDv) car._impact(vy, 0, 0, 1 + Math.max(0, vy - AC.hardVy) / AC.crush);       // (a pancada do pouso conta como uma batida de vy m/s)
        if (vy > AC.hardVy && !car.controlled && car.mode === 'drive') { car.mode = 'abandoned'; car.route = null; }      // (who was in the traffic goes nowhere any more)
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
