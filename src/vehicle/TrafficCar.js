// ============================================================================
// TrafficCar — carro com IA de trânsito (mão direita, nas faixas de cada rua).
//
// Segue uma Route (planejada cruzamento a cruzamento) por pure pursuit e escolhe a
// velocidade-alvo como o MÍNIMO entre vários limites:
//   o cruzeiro do motorista, conforme a velocidade da via | a curva à frente |
//   quem passa primeiro no cruzamento (vehicle/GiveWay.js: semáforo, PARE, dê a preferência, rotatória, conversão à esquerda, faixa de
//   pedestre, "caixa livre") | carro/pedestre à frente (mantém distância e para).
// Buzina quando fica bloqueado com a via livre, ou quando precisa frear forte.
//
// Modos: 'drive' (IA) | 'parked' (estacionado no meio-fio) | 'abandoned' (o jogador
// largou na pista: fica parado até sumir quando ele se afastar).
// ============================================================================

class TrafficCar extends Vehicle {
    // traffic = TrafficManager (obstáculos, semáforos, relógio).
    constructor(scene, physics, pos, id, carSheet, paint, heading, traffic) {
        super(scene, physics, new BABYLON.Vector3(pos.x, 0, pos.z), id, carSheet, paint, heading);
        this.traffic = traffic;
        this.mode = 'drive';
        this.parkBrake = false;                         // (circulando: freio de estacionamento solto — park() puxa)
        this.route = null;

        const T = Config.traffic;
        this.cruise = (T.cruiseMin + Math.random() * (T.cruiseMax - T.cruiseMin)) * this.spec.cruise;
        this.pitch = 0.85 + Math.random() * 0.4;       // "voz" da buzina deste motorista
        this.honker = Math.random() < 0.3;             // motorista estressado: buzina mais fácil
        this.blocked = 0;
        this.honks = 0;                                // buzinadas neste bloqueio (maximo 2; depois desvia)
        this.waitAfter = 0;                            // tempo esperando depois da 2a buzinada
        this.lat = 0; this.latTarget = 0; this.latRate = 2;   // deslocamento lateral da trajetoria (+ = esquerda) usado para desviar de obstaculos
        this.detour = null;                            // { ref, half, t, emergency } desvio em andamento
        this._keep = null; this._keepT = 0;            // faixa em que segue enquanto a vizinha não abre vaga (m do eixo, null: a da rota) e há quanto tempo
        this._sideT = Math.random() * 0.1; this._sideV = Infinity;      // _alongside: quanto falta para olhar de novo e a velocidade que ele deu
        this._ahead = null;                            // quem está no caminho (o carro ou a pessoa)
        this._on = { e: null, fwd: true };             // o trecho em que está (Route.street)
        this.honkCd = Math.random() * 2;
        this.stuck = 0;
        this.reason = '';                              // por que está freando (debug/HUD)
        this.root = '';                                // causa raiz da espera (propagada pela fila)
        this._pt = { x: 0, z: 0 };
        this.passenger = false;                        // alguém no banco da direita (rollPassenger): a silhueta no vidro e o 2º a sair na fuga/roubo
    }

    // Passageiro: sorteado quando o carro ENTRA no trânsito (nasce ou é realocado circulando) — Config.traffic.passenger. O estacionado
    // não tem; quem sai e quando é com o Game._passengerTick (motorista arrancado, foi brigar, morreu ao volante, o jogador ao volante).
    rollPassenger() { this.passenger = !this.isBike && !this.role && Math.random() < (Config.traffic.passenger || 0); this._paxT = undefined; }

    // ------------------------------------------------------------------ modos
    startRoute(x, z, d, lp = null) {
        this.route = new Route(x, z, d, lp);
        this.parkBrake = false;                         // (vai circular: freio de estacionamento solto)
        this.route.trips = typeof RioTraffic !== 'undefined' && RioTraffic.on;       // vai para algum lugar (as avenidas, o pico)
        this.route.ensure(2);
    }

    // Estacionado = desligado, vazio e TRANCADO (roubar exige quebrar o vidro ou arrombar).
    park() {
        this.clearDeadDriver();
        this.mode = 'parked'; this.route = null; this.parkBrake = true;
        this.locked = !this.ownedRec && !this.personal; this.driver = false;      // (o carro SEU — garagem, bicicleta própria — fica sempre aberto)
        this.alarm = 0; this.hazard = false; this.passenger = false;
    }

    // Motorista baleado na cabine (Combat._cabinShot): morre ao volante — o carro para (largado, freando) e a BUZINA dispara sem parar
    // (a cabeça no volante) até alguém tirar o corpo (Game._yankDriver) ou o carro sair de cena (TrafficManager, explosão).
    killDriver() {
        if (this.driver === false || this.driverDead || this.controlled) return false;
        this.driverDead = true; this.driverHp = 0; this.mode = 'abandoned'; this.route = null; this.detour = null;
        this.horn = AudioFX.hornLoop(this.pitch);
        return true;
    }
    clearDeadDriver() { if (this.horn) { this.horn.stop(); this.horn = null; } this.driverDead = false; this.driverHp = undefined; }

    // O jogador largou o carro: fica abandonado no lugar.
    setControlled(v) {
        const was = this.controlled;
        super.setControlled(v);
        if (was && !v) { this.mode = 'abandoned'; this.route = null; this.driver = false; }      // largado na pista: vazio
        if (v) this.route = null;
    }

    // Reaprende a rota a partir da posição/direção atuais (após perseguição, p. ex.).
    reroute() {
        const f = this.body.getDirection(BABYLON.Axis.Z);
        const s = RoadNet.snapToLane(this.position.x, this.position.z, f.x, f.z);
        this.route = null;
        if (!s) return false;
        this.startRoute(s.point.x, s.point.z, s.d, s);
        if (this.route.pts.length < 2) { this.route = null; return false; }     // sem cruzamento à frente
        return true;
    }

    // ----------------------------------------------------------------- frame
    update(dt, env) {
        if (this.controlled) { this.syncVisual(dt); return; }
        if (this.burning > 0 || this.wrecked) {         // pegando fogo ou carcaça: freia e fica parado
            if (!this._resting()) this.driveTo(0, 0, dt, 6, 18);
            this.syncVisual(dt);
            return;
        }
        if (this._coast && !this.hold) this._coastTick(dt);                       // largado andando (pulou, morreu ao volante): embala até parar
        else if (!this.hold && !this.parkBrake && (this.mode === 'parked' || this.mode === 'abandoned')) this._roll(dt);      // freio solto: rola / é empurrado
        else if (this.hold || this.mode === 'parked' || this.mode === 'abandoned') {   // hold: jogador está roubando este carro
            if (!this._resting()) this.driveTo(0, 0, dt, 6, 16);              // segura o carro parado (já parado: não toca na física)
        } else if (this.visit) {
            this.visit.drive(dt, env);                             // (no posto de gasolina: world/GasStation.js)
        } else {
            this.aiUpdate(dt, env);
        }
        this.syncVisual(dt);
    }

    // Já parado (de verdade)? Escrever velocidade zero num corpo parado ACORDA ele no Havok: com isso nenhum carro estacionado dormia, e
    // cada um custava simulação, sincronização da matriz e reenvio do sprite a todo passo. Parado e quieto, a física fica intocada.
    _resting() {
        const v = this.velocity;
        if (v.x * v.x + v.z * v.z > 0.0025) { this.phys._dmRest = false; return false; }
        this.braking = true; this.accelerating = false;           // (como o driveTo(0) faria: parado segurando o freio)
        this.phys._dmRest = !(this._preStepFrames > 0);           // física pode pular a releitura deste corpo (ver Physics.init)
        return true;
    }

    aiUpdate(dt, env) {
        const T = Config.traffic;
        const p = this.position;
        if (!this.route && !this.reroute()) { this.driveTo(0, 0, dt, 6, 12); return; }
        const R = this.route;
        R.ensure(2);
        if (R.pts.length < 2) { this.route = null; this.driveTo(0, 0, dt, 6, 12); return; }   // sem cruzamento à frente: rota vazia
        R.trim();
        const u = R.progress(p.x, p.z);
        const v = this.forwardSpeed;

        // ---------------- direção (pure pursuit)
        const Ld = Math.max(3.5, Math.min(9, 3.2 + Math.abs(v) * 0.45));
        R.pointAt(u + Ld, this._pt);
        if (this.lat !== 0 || this.latTarget !== 0) {                                   // desvio: o alvo da perseguicao sai da faixa pela normal esquerda da rota
            const t2 = this._pt2 || (this._pt2 = { x: 0, z: 0 });
            R.pointAt(u + Ld + 1, t2);
            const tx = t2.x - this._pt.x, tz = t2.z - this._pt.z, tl = hypot(tx, tz) || 1;
            this._pt.x += (-tz / tl) * this.lat; this._pt.z += (tx / tl) * this.lat;
        }
        const f = this._fdir || (this._fdir = new BABYLON.Vector3());
        this.fwdToRef(f);                                        // (sem Vector3 novo nem matriz de mundo)
        let delta = Math.atan2(this._pt.x - p.x, this._pt.z - p.z) - Math.atan2(f.x, f.z);
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        // (o giro que leva o carro ao alvo por um arco de círculo — 2·sen/Ld × a velocidade — em fração do que o volante dele dá)
        const steer = Math.abs(delta) > 1.3 ? Math.sign(delta) : Math.max(-1, Math.min(1, 2 * Math.sin(delta) / Ld * Math.max(Math.abs(v), this.spec.turnRef || Config.vehicle.turnSpeedRef) / this.spec.turn));

        // ---------------- velocidade-alvo
        // A velocidade da via: a da placa (e.kmh, do atlas viário) ou, nas estradas de terra, a da classe (viatura em perseguição ignora).
        const on = R.street(u, this._on), pace = !on.e ? 1 : on.e.kmh ? TrafficCar.pace(on.e.kmh) : TrafficCar.CLS_SPEED[on.e.cls] || 1;
        let vt = this.cruise * (this.ignoreSignals ? 1 : pace * (Weather.cur ? Weather.cur.trafficMul : 1));       // chuva: motoristas mais cautelosos (viatura em perseguição ignora)
        if (!this.ignoreSignals && on.e && on.e.kmh) {
            vt = Math.min(vt, on.e.kmh / 3.6 * T.overspeed);                      // (nem o mais apressado passa muito da placa)
            const next = R.junctions.find((j) => R.cum[j.exitIdx] > u);            // (the limit of the next street holds from its first metre: slows down on the way to it)
            if (next && next.eOut.kmh < on.e.kmh) vt = Math.min(vt, hypot(next.eOut.kmh / 3.6 * T.overspeed, Math.sqrt(T.brake * 0.6 * (R.cum[next.exitIdx] - u))));
        }
        const scared = this._scared > 0;                                // ouviu tiro (StreetReact.onShot): acelera e fura o sinal por uns segundos
        if (scared) { this._scared -= dt; vt *= Config.react.scaredSpeed; }
        let reason = '';
        let signal = 0;
        vt = Math.min(vt, R.bendSpeed(u, T.bendGrip, T.brake * 0.5) * (this.turnMul || 1));      // as curvas da rua e dos cruzamentos
        // QUEBRA-MOLAS à frente (StreetDetail): reduz para passar devagar (viatura em perseguição não liga)
        if (!this.ignoreSignals && typeof StreetDetail !== 'undefined' && StreetDetail.bumps.length) {
            const fb = this._fb || (this._fb = new BABYLON.Vector3()); this.fwdToRef(fb);
            const db = StreetDetail.bumpAhead(p.x, p.z, fb.x, fb.z, 24);
            if (db >= 0) { const lim = 3.2 + Math.max(0, db - this.halfLen - 1) * 0.6; if (lim < vt) { vt = lim; reason = 'lombada'; } }
        }

        // PONTO DE ÔNIBUS à frente (Bus.stopAhead): para na faixa, com a porta no ponto, e espera o embarque
        if (this.stopAhead) {
            const ds = this.stopAhead(dt);
            if (ds !== null) { const lim = ds <= 0.3 ? 0 : Math.sqrt(2 * T.brake * 0.5 * (ds - 0.3)); if (lim < vt) { vt = lim; reason = 'ponto'; } }
        }

        let jn = null;                                                  // próximo cruzamento ainda não deixado para trás
        this._inRound = false;
        for (const j of R.junctions) {
            if (R.cum[j.exitIdx] - u <= -0.5) continue;
            const dEntry = R.cum[j.entryIdx] - u;
            if (!jn) {
                const round = !!j.inter.round;
                jn = j;
                // Seta: avisa a curva a ~22u do cruzamento (mais longe em via rápida) e apaga ao sair dele. Na rotatória, à direita ao sair do anel.
                signal = j.turn !== 'straight' && dEntry < Math.max(22, v * 2.4) ? (j.turn === 'right' || (round && R.cum[j.exitIdx] - u < 13) ? 1 : -1) : 0;
                this._inRound = round && dEntry < 2;                     // no anel: sem desvio pela esquerda (seria em cima da ilha)
            }
            // Quem passa primeiro (entregador apressado fura o sinal; quem ouviu tiro também), neste cruzamento e no seguinte, se for logo ali. O
            // motivo só vale quando o limite reduz a velocidade.
            if (this.ignoreSignals || this.runsReds || scared || dEntry > 45) break;
            const lim = GiveWay.limit(this, j, env, dEntry, v, vt, dt);
            if (lim < vt) { vt = lim; reason = GiveWay.why; break; }
        }

        // ---------------- obstáculos à frente (carros e pedestres), medidos ao longo da rota
        const look = Math.max(8, this.halfLen * 2 + 3.4) + Math.abs(v) * 1.2, LONG = TrafficCar.LONG;
        let hitS = -1, hit = null, hitRoot = '';
        const near = this._near || (this._near = []);
        near.length = 0;
        for (const o of env.grid.query(p.x, p.z, look + 6, TrafficCar._q1)) {
            if (o.ref === this || (o.layer || 0) !== (this.layer || 0)) continue;
            if (this.ramming && o.kind === 'car') continue;      // viatura em perseguição fura a fila (empurra o carro)
            const dx = o.x - p.x, dz = o.z - p.z, reach = look + 6 + (o.half > LONG ? o.half : 0);
            if (dx * dx + dz * dz < reach * reach) near.push(o);
        }
        if (near.length) {
            const over = this.detour ? this.latTarget - this.lat : 0;            // (going round something: the way ahead is where it will be by then, half a metre to the side for each one on)
            for (let s = this.halfLen + 0.2; s <= look && !hit; s += 1.5) {
                R.pointAt(u + s, this._pt);
                const lat = this.lat + Math.sign(over) * Math.min(Math.abs(over), (s - this.halfLen) * 0.5);
                if (lat !== 0) { const t2 = this._pt2 || (this._pt2 = { x: 0, z: 0 }); R.pointAt(u + s + 0.6, t2); const tx = t2.x - this._pt.x, tz = t2.z - this._pt.z, tl = hypot(tx, tz) || 1; this._pt.x += (-tz / tl) * lat; this._pt.z += (tx / tl) * lat; }
                for (const o of near) {
                    if (o.ref && o.ref._ahead === this && this._goesFirst(o, f)) continue;      // (um no caminho do outro: um dos dois tem de ir)
                    const rad = o.kind === 'car' ? (this.halfW + o.hw) * (this.squeeze || 0.92) : (this.impatient ? 0.95 : 1.15);      // moto de entrega: passa no corredor entre os carros (e rente às pessoas)
                    let dx = o.x - this._pt.x, dz = o.z - this._pt.z;
                    if (o.half > LONG) {                                        // (a closed lane: by its nearest place, not by its middle)
                        const { tx, tz } = o.ref, l = o.half - o.hw, t = Math.max(-l, Math.min(l, -dx * tx - dz * tz));
                        dx += tx * t; dz += tz * t;
                    }
                    if (dx * dx + dz * dz < rad * rad) { hit = o; hitS = s; break; }
                }
            }
        }
        this._ahead = hit ? hit.ref : null;
        // quem anda ao lado (mudança de faixa, faixas que viram uma)
        if ((this._sideT -= dt) <= 0) { this._sideT = 0.1; this._sideV = near.length ? this._alongside(near, f, u, v, jn) : ((this._keep = null), Infinity); }      // (dez vezes por segundo)
        if (this._sideV < vt) { vt = this._sideV; reason = 'carro'; }
        if (hit) {
            const isCar = hit.kind === 'car';
            const centerDist = hitS + 1.0;
            const gap = centerDist - this.halfLen - (!isCar ? 0.4 : hit.half > LONG ? hit.hw : hit.half);
            const stopGap = isCar ? T.stopGap : 2.4;
            this._gap = gap;
            // Velocidade do da frente no sentido em que ando; limite = velocidade da qual ainda
            // dá para parar na folga restante frenando com conforto (60% do máximo).
            const lead = isCar ? Math.max(0, hit.vx * f.x + hit.vz * f.z) : 0;
            // Modelo de Gipps: maior velocidade que ainda permite parar se o da frente frear,
            // com tempo de reação de 0,5s e frenagem confortável b.
            const b = T.brake * 0.6, bt = b * 0.5;
            const lim = Math.max(0, -bt + Math.sqrt(bt * bt + lead * lead + 2 * b * Math.max(0, gap - stopGap)));
            if (lim < vt) {
                vt = lim; reason = isCar ? 'carro' : 'pedestre';
                // Causa raiz da espera: se o da frente está parado num semáforo, eu também espero
                // legitimamente (não buzino). Se ele está parado por um obstáculo de verdade, eu buzino.
                const lc = hit.ref;
                if (isCar && lc instanceof TrafficCar && lc.mode === 'drive' && !lc.controlled && !lc.hold) hitRoot = lc.root || (lc.reason || lc._asleep || Math.abs(lc.forwardSpeed) > 0.5 ? '' : 'carro');      // (parado sem motivo — viatura atendendo, carro enroscado: obstáculo de verdade, contorna)
                else hitRoot = isCar ? 'carro' : 'pedestre';
            }
            // Frenagem brusca (quase bati): buzina na hora.
            // (motoristas "buzineiros" buzinam com folga maior; os outros só quando é por um triz)
            if (v > 5 && gap < v * (this.honker ? 0.5 : 0.22) && this.honkCd <= 0 && this.honks < 2) { this.honks++; this.honk('freada', { v, gap, kind: hit.kind }); }

            // REFLEXO: em velocidade e vendo alguém/algo PARADO à frente que não dá mais para parar a tempo (ou perto demais), desvia
            // para o lado livre em vez de só frear (pedestre: acostamento da direita ou faixa contrária; carro: faixa contrária).
            const stays = isCar && TrafficCar.stays(hit);                      // (what will not leave — road works, a parked car — is passed at any speed, from further away: a bus needs its room to get over)
            if (!this.detour && !this.ignoreSignals && v > (this.impatient || stays ? 3 : 6) && (!stays || (this._tryT = (this._tryT || 0) - dt) <= 0)) {
                const still = isCar ? lead < 1.5 : hypot(hit.vx || 0, hit.vz || 0) < 0.8, queue = isCar && !stays;
                const stopD = Math.max((v * v) / (2 * T.brake * 0.6) + T.stopGap + 1.5, stays ? 1.5 * this.halfLen + 4 : 0);       // distancia de parada confortavel: se vai ficar curto, prefere desviar a frear em cima
                this._tryT = 0.25;
                // (fila parada no sinal ou na preferencial: fica atrás dela, a não ser que já não dê para parar)
                if (still && gap < (queue ? (v * v) / (2 * T.brake) + 0.3 : stopD * 1.4) && this._startDetour(hit, env, u, !stays || gap < v * v / (2 * T.brake * 0.6) + T.stopGap)) {
                    if (this.detour.emergency && this.honkCd <= 0 && this.honks < 2) { this.honks++; this.honk('freada', { v, gap, kind: hit.kind }); }
                }
            }
            // APRESSADO (entregador): não fica atrás de ninguém mais lento — ultrapassa pela faixa contrária assim que ela está livre,
            // buzinando para o da frente; pedestre lento no caminho também é contornado sem esperar.
            if (this.impatient && !this.detour && gap < 14 && lim < this.cruise * 0.8 && (this._ovT = (this._ovT || 0) - dt) <= 0 && ((this._ovT = 0.35), this._startDetour(hit, env, u, true))) {
                if (this.honkCd <= 0 && this.honks < 2) { this.honks++; this.honk('freada', { v, gap, kind: hit.kind }); }      // (no máximo duas por bloqueio, como os outros)
            }
        }

        // Desvio em andamento: some quando já passou do obstáculo (ou demorou demais).
        if (this.detour) {
            const d = this.detour, rp = d.ref && d.ref.position ? d.ref.position : null;
            d.t += dt;
            const along = rp ? (rp.x - p.x) * f.x + (rp.z - p.z) * f.z : -99;
            d.held = hit && hit.ref === d.ref && Math.abs(v) < 0.3 ? (d.held || 0) + dt : 0;                    // (stood still beside it after all: starts again, with some reverse)
            if (along < -(this.halfLen + d.half + 1.2) || d.t > 14 || d.held > 1) { this.detour = null; this.latTarget = 0; this.latRate = 1.6; this.waitAfter = 0; }      // (a conta de buzinadas só zera quando volta a andar: _freeT)
            else vt = Math.min(vt, d.emergency ? Math.max(v * 0.85, 6) : hypot(8, Math.sqrt(6 * Math.max(0, along - d.half - this.halfLen))));        // contornando: devagar (3 m/s² até lá)
        }
        // esperando vaga na faixa ao lado: o deslocamento é o que falta para continuar na mesma, por mais que a rota já vá para a outra
        if (this._keep !== null && !this.detour) {
            const q = R.pointAt(u + Ld, this._pt);
            this.latTarget = RoadNet.offset(on.e, on.fwd, q.x, q.z) - this._keep; this.latRate = 5;
            this._keepT += dt;
            if (jn && Math.abs(this.latTarget) > 1.5) { const d = R.cum[jn.entryIdx] - u - 6; if (d < 30) vt = Math.min(vt, GiveWay.toLine(Math.max(d, 0))); }      // (fim da rua: para e espera)
        } else if (this._keepT > 0) { this._keepT = 0; if (!this.detour) { this.latTarget = 0; this.latRate = 1; } }
        if (this.latTarget !== 0) this.latTarget = this._keepIn(this.latTarget, u + Ld, jn);
        if (this.lat !== 0 && !this._inRound) this.lat = this._keepIn(this.lat, u + Ld, jn);
        const dl = this.latTarget - this.lat;
        if (Math.abs(dl) > 0.001) this.lat += Math.sign(dl) * Math.min(Math.abs(dl), Math.min(this.latRate * Math.max(1, Math.abs(dl)), Math.abs(v) * 0.6) * dt);      // (só sai para o lado andando)

        this.reason = reason;
        this.signal = signal;
        this.root = (reason === 'carro' || reason === 'pedestre') ? hitRoot : reason;

        // ---------------- buzina por bloqueio prolongado (só por obstáculo real, não por fila de semáforo)
        const blockedNow = Math.abs(v) < 0.6 && (this.root === 'carro' || this.root === 'pedestre' || this.root === 'saida');
        this.blocked = blockedNow ? this.blocked + dt : Math.max(0, this.blocked - dt * 2);
        this.honkCd -= dt;
        if (this.blocked > (this.impatient ? 0.4 : T.honkAfter) && this.honkCd <= 0 && this.honks < 2) { this.honks++; this.honk('bloqueio', { v, blocked: this.blocked }); }
        // Buzinou 2x e continua preso por obstáculo real: manobra e contorna (tenta de novo a cada 0,5 s até haver espaço). Apressado: não
        // espera a segunda buzinada.
        if (blockedNow && (this.honks >= 2 || this.impatient) && !this.detour && hit && (this.impatient || TrafficCar.stays(hit))) {
            this.waitAfter += dt;
            if (this.waitAfter > (this.impatient ? 0.5 : 1.3)) { this.waitAfter = (this.impatient ? 0.5 : 1.3) - 0.5; this._startDetour(hit, env, u, false); }
        } else if (!blockedNow && !this.detour) {
            this.waitAfter = 0;
            if (v > 4) this._freeT = (this._freeT || 0) + dt; else this._freeT = 0;
            if (this._freeT > 3) { this.honks = 0; this._freeT = 0; }         // seguiu viagem: zera a conta de buzinadas
        }

        // Preso há muito tempo sem motivo de semáforo: pede reposicionamento ao gerenciador.
        this.stuck = (Math.abs(v) < 0.3 && this.root !== 'sinal' && this.root !== 'preferencial' && this.root !== 'ponto') ? this.stuck + dt : 0;

        // FECHADA (vehicle/Fechada.js): devagar para o jogador alcançar e, ao fechar, para na frente dele (o desvio lateral é o lat)
        if (this.cutoff) { vt = Math.min(vt, this.cutoff.vt); this.reason = 'fechada'; }
        if (this.reverseT > 0) { this.reverseT -= dt; this.driveTo(-3, 0, dt, T.accel, T.brake); return; }
        this.driveTo(Math.max(0, vt), steer, dt, T.accel * (this.accelMul || 1), T.brake);
    }

    // Começa um desvio em volta do obstáculo `o`: escolhe o lado livre (carro: esquerda — a faixa ao lado ou, na rua sem canteiro, a
    // contrária — e só depois a direita; pedestre, de emergência: primeiro a direita), sem sair da pista nem passar para o outro lado do
    // canteiro (RoadNet.span). Retorna true se achou espaço.
    _startDetour(o, env, u, emergency) {
        const { e, fwd } = this._on;
        if (this._inRound || !e) return false;
        const p = this.position, [from, to] = RoadNet.span(e), room = this.halfW + 0.1;      // (0.1 less than _keepIn: a bus beside a closed lane of a local street fits to the centimetre)
        const him = RoadNet.offset(e, fwd, o.x, o.z), need = this.halfW + (o.kind === 'car' ? o.hw + 0.4 : 0.8), away = hypot(o.x - p.x, o.z - p.z), l = o.half > TrafficCar.LONG ? o.half : 0;
        // where the route goes by it (the lane may change on the way there), in metres from the axis: beside its middle and, if it is long, both ends
        const R = this.route, jn = R.junctions.find((j) => R.cum[j.exitIdx] > u), end = jn ? Math.max(0, R.cum[jn.entryIdx] - u - 1) : Infinity, T = this._pt3 || (this._pt3 = { x: 0, z: 0 });
        let a0 = Infinity, a1 = -Infinity;
        for (let s = away - l; s <= away + l + 0.01; s += l || 1) { R.pointAt(u + Math.max(0, Math.min(s, end)), T); const a = RoadNet.offset(e, fwd, T.x, T.z); a0 = Math.min(a0, a); a1 = Math.max(a1, a); }
        const left = a1 - (him - need), right = a0 - (him + need);                  // (quanto sair da faixa para passar por cada lado, + = esquerda)
        const cands = o.kind === 'car' || !emergency ? [left, right] : [right, left];
        for (const off of cands) {
            const by = off === left ? him - need : him + need;                       // (onde passa, em metros do eixo)
            if (Math.abs(off) > 4.5 || by < from + room || by > to - room || !this._sideClear(off, o, env, u)) continue;
            this.detour = { ref: o.ref, half: o.kind === 'car' ? o.half : 0.5, t: 0, emergency };
            if (!emergency && this.forwardSpeed < 1 && (this._gap === undefined || this._gap < 3.2)) this.reverseT = 1.0;      // colado no obstaculo: da uma re curta para ter espaco de contornar
            this.latTarget = off;
            this.latRate = emergency ? 5 : Math.max(2.4, Math.abs(off - this.lat) * this.forwardSpeed / Math.max(4, this._gap || 0));      // (over there by the time it gets to it)
            return true;
        }
        return false;
    }

    // O desvio `lat` (esquerda +) sem sair da pista nem passar para o outro lado do canteiro na rua em que o carro está agora; na rotatória, nenhum.
    _keepIn(lat, u, jn) {
        const { e, fwd } = this._on, R = this.route;
        if (this._inRound || !e) return 0;
        if (jn && u > R.cum[jn.entryIdx]) return lat;                              // (no meio do cruzamento: como veio)
        const [from, to] = RoadNet.span(e), room = this.halfW + 0.2, q = R.pointAt(u, this._pt), o = RoadNet.offset(e, fwd, q.x, q.z);
        return Math.max(o - (to - room), Math.min(o - (from + room), lat));
    }

    // Dois carros quase lado a lado, cada um no caminho do outro: vai primeiro o que está à frente (empate: o de número menor).
    _goesFirst(o, f) {
        const p = this.position, along = (o.x - p.x) * f.x + (o.z - p.z) * f.z;
        return along < -0.3 || (along < 0.3 && this.id < o.ref.id);
    }

    // AO LADO: antes de passar para a faixa vizinha (na rua ou no anel da rotatória), deixa ir quem já está nela (CTB, arts. 34 e 35): segue na
    // faixa em que está (this._keep, em metros do eixo) até abrir a vaga; e, de dois carros que se apertam na mesma faixa, quem está atrás cede.
    // Devolve a maior velocidade para isso (Infinity: ninguém ao lado).
    _alongside(near, f, u, v, jn) {
        const { e, fwd } = this._on, p = this.position, R = this.route, ring = this._inRound ? jn.inter.round : null, kept = this._keepOn === e ? this._keep : null;
        this._keep = null; this._keepOn = e;
        if (!e || this.ramming) return Infinity;
        if (!ring) {
            const w = RoadPlan.project(e, p.x, p.z);
            if (Math.abs(w.tx * f.x + w.tz * f.z) < 0.85) return Infinity;        // (virando a esquina: a rua ainda não é essa)
        }
        const across = (x, z) => (ring ? hypot(x - ring.cx, z - ring.cz) : RoadNet.offset(e, fwd, x, z));      // (metros para a direita)
        const q = R.pointAt(u + 5 + Math.max(0, v) * 1.8, this._pt), mine = across(p.x, p.z), side = across(q.x, q.z) - (this.detour ? this.latTarget : 0);
        const goal = ring ? Math.min(side, ring.R - 1.5) : side, moves = Math.abs(goal - mine) > 0.45 && Math.max(Math.abs(goal), Math.abs(mine)) < (ring ? 99 : e.w / 2);      // (as duas faixas são desta rua)
        const lo = (moves ? Math.min(mine, goal) : mine) - this.halfW, hi = (moves ? Math.max(mine, goal) : mine) + this.halfW;
        let lim = Infinity;
        for (const o of near) {
            if (o.kind !== 'car' || (this.detour && o.ref === this.detour.ref)) continue;
            const dx = o.x - p.x, dz = o.z - p.z, along = dx * f.x + dz * f.z, reach = this.halfLen + o.half, vo = o.vx * f.x + o.vz * f.z;
            if ((along > reach && !moves) || along < -reach - 14 || vo < -1 || Math.abs(dx * f.z - dz * f.x) > 6) continue;      // (à frente, longe atrás, na contramão)
            const at = across(o.x, o.z), gap = Math.max(0, vo - (ring ? 3 : 1.5));      // (na saída da rotatória, não há onde esperar: fica para trás depressa)
            if (at + o.hw < lo || at - o.hw > hi) continue;
            if (o.ref && o.ref._ahead === this && !this._ahead && Math.abs(vo) < 0.5) continue;      // (it stands because of me, and nothing is in my way: I go, or both stand for good)
            const stays = Math.abs(vo) < 0.5 && TrafficCar.stays(o);              // (o que fica parado ali — obra, carro estacionado — não vai sair da frente)
            if (along > reach) { if (!stays) lim = Math.min(lim, Math.sqrt(vo * vo + 2 * GiveWay.BRAKE * Math.max(0, along - reach - Config.traffic.stopGap))); continue; }      // (vai ficar atrás dele; what stays is a matter of the way ahead)
            if (!moves || (at - mine) * (goal - mine) <= 0) {                     // não vou para cima dele: se ele se aperta na minha faixa e está à frente, espero
                if (along + o.half > this.halfLen && !stays) lim = Math.min(lim, gap);
                continue;
            }
            const beside = along > -reach, late = this._keepT > 4 && vo < 4;        // (fila lenta: depois de esperar um pouco, entra na primeira folga)
            if (!beside && (late || -along > reach + 1 + (vo - v) * 1.5)) continue;
            this._keep = kept !== null ? kept : mine;
            const other = o.ref && o.ref._keep !== undefined && o.ref._keep !== null, first = along < 0 && (other || vo < v + 1) || (other && along === 0 && this.id < o.ref.id);
            if (beside && !first) lim = Math.min(lim, gap);                       // (quem quer passar para a faixa é quem fica para trás)
        }
        if (ring) this._keep = null;                                              // (no anel não há como esperar na faixa: só a velocidade)
        return lim;
    }

    // O caminho deslocado `off` (esquerda +) está livre para passar pelo obstáculo hitObj? Ninguém ao lado nem chegando por trás, lugar para voltar
    // depois dele e, na contramão, tempo de voltar antes de quem vem de frente.
    _sideClear(off, hitObj, env, u) {
        const R = this.route, T = this._pt3 || (this._pt3 = { x: 0, z: 0 }), T2 = this._pt4 || (this._pt4 = { x: 0, z: 0 }), p = this.position, v = Math.max(5, this.forwardSpeed);
        const path = this._side || (this._side = new Float64Array(2 * 45)), back = 6, n = 45;       // (pontos a cada 2 u, de 12 u atrás a 76 u à frente)
        for (let k = 0; k < n; k++) {
            const s = (k - back) * 2;
            R.pointAt(u + Math.max(0, s), T); R.pointAt(u + Math.max(0, s) + 0.6, T2);
            const tx = T2.x - T.x, tz = T2.z - T.z, tl = hypot(tx, tz) || 1, a = Math.min(0, s);
            path[2 * k] = T.x + (tx * a - tz * off) / tl; path[2 * k + 1] = T.z + (tz * a + tx * off) / tl;
        }
        const far = hypot(hitObj.x - p.x, hitObj.z - p.z) + (hitObj.half || 0.5) + this.halfLen * 2 + 5, time = (far + this.halfLen) / v + 1;      // (até onde e por quanto tempo fica fora da faixa)
        for (const o of env.grid.query(p.x, p.z, 76, TrafficCar._q2)) {
            if (o.ref === this || o === hitObj || o.ref === hitObj.ref || (o.layer || 0) !== (this.layer || 0)) continue;
            const car = o.kind === 'car', rad = car ? (this.halfW + o.hw) * 1.05 : 1.2;
            for (let k = 0; k < n; k++) {
                const dx = o.x - path[2 * k], dz = o.z - path[2 * k + 1];
                if (dx * dx + dz * dz > rad * rad + 1) continue;                       // (+1: os pontos estão a 2 u um do outro)
                const s = (k - back) * 2, m = Math.min(k + 1, n - 1), ax = path[2 * m] - path[2 * m - 2], az = path[2 * m + 1] - path[2 * m - 1], vo = (o.vx * ax + o.vz * az) / (hypot(ax, az) || 1), reach = this.halfLen + o.half;
                if (vo < -1 ? s > 0 && s / (v - vo) < time : s > -reach - 1 ? s < far : (vo - v) * 1.5 > -s - reach) return false;
                break;
            }
        }
        return true;
    }

    // why: 'bloqueio' (ficou parado com a via livre) | 'freada' (precisou frear forte).
    honk(why = 'bloqueio', info = {}) {
        this.honkCd = this.honks === 1 ? 1.8 : Config.traffic.honkCooldown;          // 1a buzinada: a 2a vem logo (sao no maximo duas)
        const p = this.position;
        if (why === 'freada' && AudioFX.squeal && !(this.spec && (this.spec.pedal || this.spec.bike === 'bike'))) AudioFX.squeal(p.x, p.z, 0.32);       // (freou forte: o pneu chia antes da buzina)
        AudioFX.honk(p.x, p.z, this.pitch, 0.3, AudioFX.hornOf(this));                 // (a buzina deste carro: AudioFX.hornOf)
        this.traffic.onHonk(this, why, info);
    }
}

// O obstáculo vai continuar parado ali (estacionado, largado, batido, obra, gente parada, carro preso há um tempo sem ser no sinal nem na
// preferencial)? Só a esses se contorna; a fila que espera a vez, não.
TrafficCar.stays = (o) => { const c = o.ref; return !(c instanceof TrafficCar) || c.mode !== 'drive' || c.controlled || c.hold || c.wrecked || (c.stuck > 5 && c.root !== 'saida'); };
// Multiplicador da velocidade de cruzeiro: pela placa da via (km/h; o cruzeiro é o de uma rua de 40: a de 30 sai a ~34 km/h, a de 60 a ~58, a
// expressa de 80 a ~74) e, nas vias sem placa, pela classe.
TrafficCar.pace = (kmh) => 0.25 + 0.75 * kmh / 40;
TrafficCar.CLS_SPEED = { hwy: 1.5, dirt: 0.62, fav: 0.5, trail: 0.42 };
TrafficCar.LONG = 8;      // half of the length from which an obstacle (a closed lane: RoadWorks) is looked at along all of it
// Listas de consulta à grade de obstáculos (reaproveitadas: sem lixo por quadro). Uma por ponto de uso.
TrafficCar._q1 = []; TrafficCar._q2 = [];
