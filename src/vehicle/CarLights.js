// ============================================================================
// CarLights — luzes e fumaça de todos os veículos, em poucos draw calls. Nenhuma luz de verdade da Babylon: cada lâmpada é a soma de
// truques baratos, cada um num lote só para a rua inteira:
//   • a LENTE do modelo acende (Car3DActor.setLamps) e clareia a lataria em volta;
//   • o CLARÃO no ar (render/LampFlares.js): miolo, halo e raios que abrem quando a lâmpada aponta para a câmera;
//   • a LUZ QUE CAI no chão, nas paredes, nas pessoas e nos outros carros: uma mancha com o desenho do facho no campo de luz da noite
//     (render/NightLights.js lê `lightSrc`) — farol, lanterna, freio, seta, ré, neon da tunagem e o giroflex GIRANDO;
//   • o FEIXE no ar (render/HeadBeams.js): quase nada na noite limpa, forte na chuva e na névoa.
// Mais a fumaça do escapamento e a água que os pneus levantam.
// Lê o estado de cada Vehicle: braking, accelerating, signal, lightsOn, sirenOn, mode.
// Por distância: até `range` tudo; até FAR só as lentes e os clarões (o trânsito ao longe é uma fileira de pontos de luz).
// ============================================================================

class CarLights {
    constructor(scene) {
        this.flares = new LampFlares(scene);
        this.beams = new HeadBeams(scene);
        this.glow = new GlowBatch(scene, 24, 'carGlow', 'glow').under();      // (só o neon da tunagem de DIA: sem campo de luz)
        this.puffs = new PuffSystem(scene, 420);
        this.slots = new Map();          // carro -> { lamps, puffT, tail, sig, neon? }
        this.lightSrc = [];              // as manchas de luz deste quadro (NightLights.update)
        this._srcN = 0;
        this.time = 0;
        this.range = 62;                 // tudo (chão, feixe, fumaça, água) só até esta distância do foco
    }

    _slots(car) {
        let s = this.slots.get(car);
        if (!s) {
            s = {
                lamps: car._lamps || (car._lamps = car.spec.lamps || CarSheet.lamps(car.spec.id)),      // (guardado no carro: ele entra e sai do alcance)
                puffT: Math.random() * 0.25,       // (defasa os carros, mas no máximo um intervalo da marcha lenta: o carro que entra no alcance — ou que você pega — já solta fumaça; até 1 s demorava)
                tail: 0, sig: 0,                   // o brilho de agora da lanterna e da seta (a lâmpada não acende nem apaga num estalo)
            };
            this.slots.set(car, s);
        }
        return s;
    }

    // O carro saiu do jogo (ou do alcance): apaga as lâmpadas dele.
    release(car) {
        const s = this.slots.get(car);
        if (!s) return;
        if (s.neon) for (const i of s.neon) this.glow.free(i);
        this.slots.delete(car);
        if (car.visual && car.visual.setLamps) car.visual.setLamps(0, 0, false, false, 0, false);
    }

    // Uma mancha no campo de luz: centro, eixo, meias-medidas (ao longo, através), cor e força (negativa = o desenho do farol).
    // (os objetos são reaproveitados: sem alocação por quadro)
    _src(x, z, fx, fz, ra, rb, r, g, b, k) {
        const L = this.lightSrc, P = this._pool || (this._pool = []), n = this._srcN++, o = P[n] || (P[n] = {});
        o.x = x; o.z = z; o.fx = fx; o.fz = fz; o.ra = ra; o.rb = rb; o.r = r; o.g = g; o.b = b; o.k = k;
        L[n] = o;
    }

    // night: 0..1 | focus: {x, z} (centro da câmera) | cars: todos os carros (civis + polícia)
    update(dt, night, focus, cars) {
        this.time += dt;
        const g = this.glow, F = this.flares, HB = this.beams, T = this.time, C = CarLights;
        const blink = Math.floor(T * 2.6) % 2 === 0, sirenPhase = Math.floor(T * 5) % 2 === 0;
        const W = Weather.cur, wet = W ? Math.min(1, W.k || 0) : 0;
        const NP = NightLights.P, field = !!NP && NP.w > 0;                    // (o campo de luz está aceso)
        const nk = Math.min(1, Math.max(0, (night - 0.15) / 0.55));           // (a noite, para os halos: de dia só o miolo)
        // o feixe no ar: a noite limpa quase não o mostra; a chuva acende (e o celular/Baixo só o desenha nela)
        const air = NightLights.lite && wet < 0.15 ? 0 : 0.06 + 0.12 * wet;
        const range2 = this.range * this.range, far2 = C.FAR * C.FAR, ease = Math.min(1, dt * 14);
        F.begin(wet); HB.begin(); this._srcN = 0;

        for (const car of cars) {
            const p = car.position, dx = p.x - focus.x, dz = p.z - focus.z, d2 = dx * dx + dz * dz, vis = car.visual;
            const near = d2 <= range2;
            if (!near && (d2 > far2 || !(night > 0.2 || car.sirenOn) || !vis || !vis.lampGeom || vis.visible === false)) {
                if (this.slots.has(car)) this.release(car);
                continue;
            }
            const s = this._slots(car);

            // Vetor frente = o da imagem DESENHADA. Carro: o rumo exato do modelo; desenho antigo: a direção da folha.
            let fx, fz;
            if (vis && vis.rotates) { fx = Math.sin(vis.heading); fz = Math.cos(vis.heading); }
            else if (vis && vis.sheet && vis.sheet.dirs && !car.spec.boat) { const a = (vis.dir * Math.PI * 2) / vis.sheet.dirs; fx = Math.sin(a); fz = Math.cos(a); }
            else { const f = car.fwdToRef(this._f || (this._f = new BABYLON.Vector3())); fx = f.x; fz = f.z; const fl = hypot(fx, fz) || 1; fx /= fl; fz /= fl; }
            const rx = fz, rz = -fx;                              // direita do carro
            const G3 = vis && vis.lampGeom && vis.lampGeom.zF !== undefined ? vis.lampGeom : null, L = G3 || s.lamps, el = car.elev || 0;
            const yH = G3 ? G3.y : 1.7, yT = G3 ? G3.yR : 1.7, xT = G3 ? G3.xR : L.x, one = !!car.isBike;      // (moto: um farol e uma lanterna, no meio)
            const alive = car.mode !== 'parked' && car.mode !== 'abandoned' && !car.destroyed;
            const used = (alive || car.controlled) && !car.destroyed;
            // a rua embaixo dele: a altura e a subida pelas rodas (Car3DActor._gw) ou pelo relevo
            const gw = vis && vis._gw, relief = typeof Relief !== 'undefined' && Relief.on;
            let g0 = 0, slope = 0;
            if (relief) {
                if (gw && gw[0] === gw[0]) { const a = (gw[0] + gw[1]) / 2, b = (gw[2] + gw[3]) / 2; g0 = (a + b) / 2; slope = (a - b) / (2 * Math.max(0.6, (vis.tire && vis.tire.z) || vis.hl * 0.8)); }
                else g0 = Relief.at(p.x, p.z);
            }

            // ---- o que está aceso agora
            const pedal = car.spec.bike === 'bike';                       // bicicleta: sem farol, sem luz no chão, sem freio aceso — só o refletor
            const hazard = !!car.hazard && !car.destroyed && !pedal;      // alarme tocando: pisca-alerta + faróis piscando
            // farol / lanterna QUEBRADOS na batida (CarParts → vis.lampBits: 32768 farol esq., 65536 dir., 131072 lanterna esq., 262144 dir.)
            const LB = (vis && vis.lampBits) || 0, hL = !(LB & 32768), hR = !(LB & 65536), tL = !(LB & 131072), tR = !(LB & 262144);
            const on = used && (car.lightsOn || night > 0.3);
            const hI = pedal || !(hL || hR) ? 0 : hazard ? 0.9 : (on ? Math.min(1, Math.max(0, (night - 0.15) / 0.5)) : 0);
            const braking = car.braking && used && !pedal;
            const tGoal = pedal ? (night > 0.3 ? 0.22 : 0) : braking ? 1.0 : (hI > 0.02 ? 0.5 * hI : (used ? 0.18 : 0));
            const tI = s.tail += (tGoal - s.tail) * (dt > 0 ? ease : 1);      // (o freio sobe e desce em ~0,1 s, como lâmpada)
            const turn = hazard ? 2 : (alive && !pedal && car.signal) || 0;
            const sI = s.sig += ((turn && (blink || hazard) ? 1 : 0) - s.sig) * (dt > 0 ? ease : 1);
            const rev = used && !pedal && car.forwardSpeed < -0.4;

            // ---- FAROL: clarão na lente, facho no chão e nas paredes, feixe no ar. O bico que mergulha na freada baixa o facho.
            const dip = vis && vis.pitch ? Math.max(-0.12, Math.min(0.12, vis.pitch)) : 0;
            if (hI > 0.02) {
                const dy = slope - 0.03 - dip, il = 1 / Math.hypot(1, dy), size = (one ? 0.75 : 0.62) * (0.5 + 0.5 * nk);
                for (let k = one ? 1 : 0; k < 2; k++) {
                    if (!(k ? hR : hL)) continue;
                    const q = this._at(vis, one ? 0 : k ? L.x : -L.x, yH, G3 ? G3.zFm : L.zF, p, fx, fz, el + g0, slope);
                    F.add(q.wx, q.wy, q.wz, fx * il, dy * il, fz * il, size, C.HEAD[0], C.HEAD[1], C.HEAD[2], hI * (0.45 + 0.55 * nk), 2.2);
                    if (near && air && G3) {
                        const len = (one ? 11 : 14) * (0.8 + 0.5 * wet);
                        HB.add(q.wx, q.wy, q.wz, fx * il, dy * il, fz * il, len, len * 0.15, C.HEAD[0], C.HEAD[1], C.HEAD[2], air * hI * nk, q.y, slope * len);
                    }
                }
                if (near && field) {
                    const both = hL && hR, len = (one ? 13 : 17) * (1 - 2.2 * dip), side = both || one ? 0 : (hR ? L.x : -L.x);
                    this._src(p.x + fx * (L.zF - 0.4 + len) + rx * side, p.z + fz * (L.zF - 0.4 + len) + rz * side, fx, fz, len, one ? 5.5 : 8, C.HEAD[0], C.HEAD[1], C.HEAD[2], -(both ? C.BEAM : C.BEAM * 0.55) * hI);
                }
            }

            // ---- LANTERNA e FREIO (e o âmbar da seta, no lugar dela do lado da curva)
            for (let k = one ? 1 : 0; k < 2; k++) {
                if (!(k ? tR : tL) || tI < 0.03) continue;
                const amber = turn === 2 || turn === (k ? 1 : -1), c = amber ? C.AMBER : C.RED, a = amber ? 0.75 * sI : tI * (0.3 + 0.4 * nk) * (braking ? 1.25 : 0.9);
                const q = this._at(vis, one ? 0 : k ? xT : -xT, yT, G3 ? G3.zRm : L.zR, p, fx, fz, el + g0, slope);
                F.add(q.wx, q.wy, q.wz, -fx, -slope, -fz, 0.3 + 0.22 * nk + 0.2 * tI * nk, c[0], c[1], c[2], a, braking ? 0.7 : 0.25);
            }
            // ---- SETA da frente (na borda de fora do farol)
            if (sI > 0.02 && turn && !one) for (let k = 0; k < 2; k++) {
                if (turn !== 2 && turn !== (k ? 1 : -1)) continue;
                const xo = G3 ? G3.xo : L.x + 0.62, q = this._at(vis, k ? xo : -xo, yH, L.zF - 0.04, p, fx, fz, el + g0, slope), sd = k ? 0.45 : -0.45;
                F.add(q.wx, q.wy, q.wz, (fx + rx * sd) * 0.91, 0, (fz + rz * sd) * 0.91, 0.32 + 0.18 * nk, C.AMBER[0], C.AMBER[1], C.AMBER[2], 0.8 * sI, 0.3);
            }
            if (rev && (tL || tR)) { const q = this._at(vis, 0, yT, L.zR - 0.05, p, fx, fz, el + g0, slope); F.add(q.wx, q.wy, q.wz, -fx, 0, -fz, 0.35 + 0.25 * nk, 0.95, 0.97, 1.0, 0.35 + 0.35 * nk, 0.3); }

            // ---- a luz que elas jogam na rua
            if (near && field) {
                if (tI > 0.1 && (tL || tR)) { const ra = 2.6 + 1.6 * tI; this._src(p.x + fx * (L.zR - ra * 0.55), p.z + fz * (L.zR - ra * 0.55), fx, fz, ra, 1.9 + 0.7 * tI, C.RED[0], C.RED[1], C.RED[2], 0.95 * tI * (tL && tR ? 1 : 0.6)); }
                if (rev) this._src(p.x + fx * (L.zR - 2.6), p.z + fz * (L.zR - 2.6), fx, fz, 4.4, 3, 0.95, 0.97, 1.0, 0.8);
                if (sI > 0.05 && turn) for (let k = 0; k < 2; k++) if (turn === 2 || turn === (k ? 1 : -1)) {
                    const x = (car.halfW || 0.9) * (k ? 1.25 : -1.25);
                    this._src(p.x + rx * x, p.z + rz * x, fx, fz, (car.halfLen || 2) + 1.8, 1.9, C.AMBER[0], C.AMBER[1], C.AMBER[2], 0.75 * sI);
                }
            }

            // ---- GIROFLEX: os dois globos no teto e dois fachos girando na rua (varrem o chão, os muros e quem estiver perto)
            if (car.sirenOn) {
                const sz = car.spec.siren ? car.spec.siren.z : -0.1, sy = G3 ? G3.roof + 0.1 : 2.05, a = T * 7.5, near2 = near && field;
                for (let k = 0; k < 2; k++) {
                    const c = k ? C.SIREN_R : C.SIREN_B, lit = (k === 0) === sirenPhase ? 1 : 0.35;
                    const q = this._at(vis, k ? 0.34 : -0.34, sy, sz, p, fx, fz, el + g0, slope);
                    F.add(q.wx, q.wy, q.wz, 0, 1, 0, 0.75 + 0.55 * nk, c[0], c[1], c[2], lit * (0.6 + 0.4 * nk), 0.35, true);
                    if (near2) {
                        const b = a + k * Math.PI, ux = Math.sin(b), uz = Math.cos(b);
                        this._src(p.x + ux * 7, p.z + uz * 7, ux, uz, 9, 5, c[0], c[1], c[2], 2.6);
                        this._src(p.x, p.z, 1, 0, 6, 6, c[0], c[1], c[2], 0.9 * lit);
                    }
                }
            }

            // ---- NEON da tunagem: a luz escorre por baixo do carro (à noite, no campo de luz; de dia, um brilho fraco no chão)
            const nc = near && car.mods && car.mods.neon && Tuning.NEON[car.mods.neon], hl = car.halfLen || 2;
            if (nc && used && field) {
                if (s.neon) { for (const i of s.neon) g.free(i); s.neon = null; }
                this._src(p.x, p.z, fx, fz, hl * 1.45, (car.halfW || 0.9) * 2.1, nc[0], nc[1], nc[2], 2.4 * (0.9 + 0.1 * Math.sin(T * 2.2)));
            } else if (nc && used) {
                if (!s.neon) s.neon = [g.alloc(), g.alloc(), g.alloc()];
                for (let k = 0; k < 3; k++) {
                    const o = (k - 1) * hl * 0.62;
                    g.place(s.neon[k], p.x + fx * o, 0.24 + el, p.z + fz * o, hl * 2.1);
                    g.color(s.neon[k], nc[0], nc[1], nc[2], 0.4);
                }
            } else if (s.neon) for (const i of s.neon) g.off(i);

            // ---- as próprias lentes do modelo (faróis, lanternas/freio, setas piscando, ré, giroflex, luminoso)
            if (vis && vis.setLamps) {
                vis.setLamps(hI, tI, sI > 0.4 && (turn === 2 || turn === -1), sI > 0.4 && (turn === 2 || turn === 1), car.sirenOn ? (sirenPhase ? 1 : 2) : 0, rev);
                // ... e quem vai sentado: o motorista (o jogador ao volante, ou o da cidade — o carro largado/estacionado não tem) e o
                // passageiro (TrafficCar.passenger) — as silhuetas atrás do vidro
                if (near && vis.setOccupants) vis.setOccupants(!car.destroyed && (car.controlled || (car.driver !== false && car.mode !== 'parked' && car.mode !== 'abandoned') || !!car.driverDead), !car.destroyed && !!car.passenger);
            }
            if (!near) continue;

            // ---- Fumaça do escapamento: sai da BOCA do cano (carro 3D: embaixo do para-choque, à esquerda; moto: ao lado da roda de
            // trás, à direita — CarArt3D.lampGeom ex/ey/ez; desenho: atrás da lanterna esquerda), para trás e para cima. Pequena e densa
            // na saída, abrindo e clareando até sumir; muitas e pequenas, num rastro contínuo (acelerando, mais e mais escura).
            // Bicicleta não tem.
            // (o carro do jogador conta com o motor ligado, mesmo tendo sido pego estacionado)
            if ((alive || (car.controlled && !car.destroyed && !car.engineDead)) && !car.spec.noExhaust) {
                const speed = Math.abs(car.forwardSpeed), acc = !!car.accelerating;
                const rate = car.sirenOn ? 16 : (acc ? 18 : (speed > 1 ? 7 : 4));
                s.puffT -= dt;
                for (let guard = 0; s.puffT <= 0 && guard < 4; guard++) {
                    s.puffT += (0.75 + Math.random() * 0.5) / rate;
                    const ez = G3 && G3.ez != null ? G3.ez : L.zR, ex = G3 && G3.ex != null ? G3.ex : -L.x * 0.75, ey = (G3 && G3.ey != null ? G3.ey : 0.32) + el;
                    const x0 = p.x + fx * ez + rx * ex, z0 = p.z + fz * ez + rz * ex, v = car.velocity, out = 1.4 + Math.random() * 1.2;
                    // (a fumaça nasce com um pouco da velocidade do carro — sai do cano, não aparece parada atrás dele)
                    this.puffs.emit(x0, ey, z0, v.x * 0.35 - fx * out + (Math.random() - 0.5) * 0.35, 0.35 + Math.random() * 0.35, v.z * 0.35 - fz * out + (Math.random() - 0.5) * 0.35,
                        0.16, acc ? 1.7 : 1.15, acc ? 1.2 + Math.random() * 0.5 : 0.9 + Math.random() * 0.45, acc ? 0.55 : 0.36, acc ? CarLights.EXHAUST_HARD : CarLights.EXHAUST);
                }
                if (s.puffT < 0) s.puffT = 0;
            }

            // ---- Chuva: o veículo em movimento levanta ÁGUA dos pneus — não fumaça: jorros de água (WaterSpray, o mesmo desenho dos
            // barcos: jato azul que sobe, estoura em espuma e cai) atrás das rodas e gotas que voam e caem (WaterFx.splash). Visto de
            // lado, o leque inclinado para trás; de trás/de frente, a coroa. Carro, moto e bicicleta, cada um no seu tamanho.
            const wfx = this.waterFx;
            if (wfx && (alive || car.controlled) && W && W.k > 0.12 && !car.spec.boat && !Interiors.active) {
                const v = car.velocity, sp = hypot(v.x, v.z);
                if (sp > 2.5) {
                    s.sprayT = (s.sprayT || 0) - dt;
                    if (s.sprayT <= 0) {
                        const bike = car.spec.bike === 'bike', moto = !!car.isBike && !bike, kW = 0.45 + W.k;
                        s.sprayT = (bike ? 0.16 : moto ? 0.11 : 0.075) / Math.min(1.6, kW * Math.min(1.5, sp / 9));
                        const hl = car.halfLen, hw = car.halfW, vx = v.x / sp, vz = v.z / sp;
                        // roda de trás (de vez em quando a da frente); carro: um lado por vez
                        const front = Math.random() < 0.2, side = car.isBike ? 0 : (s.sprayS = -(s.sprayS || 1));
                        const wz = (front ? 0.62 : -0.66) * hl, wx = side * (hw - 0.15);
                        const px = p.x + fx * wz + rx * wx - vx * 0.25, pz = p.z + fz * wz + rz * wx - vz * 0.25;
                        const yaw = CompassCamera.yaw || 0, sx = Math.cos(yaw), sz = -Math.sin(yaw);      // ("direita" da tela, no chão)
                        const across = Math.abs(-vx * sx - vz * sz) > 0.55;                          // (água indo para o lado da tela)
                        const kind = bike ? 'kick' : moto ? 'stroke' : (across ? 'tail' : 'tailC');
                        const keep = Math.min(sp, 20) * 0.3;
                        wfx.spray.emit(px, pz, { kind, dir: [-vx, -vz], vx: vx * keep, vz: vz * keep, drag: 3.5, a: (car.isBike ? 0.6 : 0.75) + 0.25 * W.k, life: (bike ? 0.34 : 0.48) + Math.random() * 0.12 });
                        if (Math.random() < 0.5 + 0.4 * W.k) wfx.splash(px, pz, bike ? 2 : moto ? 3 : 4, (bike ? 0.55 : 0.8) + Math.min(sp, 20) * 0.02, -vx * 0.6 + vx * keep * 0.4, -vz * 0.6 + vz * keep * 0.4, 0.12);
                    }
                }
            }
        }
        this.puffs.update(dt);
        this.lightSrc.length = this._srcN;
        F.end(); HB.end();
        g.flush();
    }
}

// O ponto (x, y, z) da carroceria no mundo (m; x = direita, y = acima da rua, z = frente), com a suspensão (Car3DActor.bodyPoint), a moto
// deitada na curva e a ladeira: wx/wy/wz. (um objeto só, reaproveitado: sem alocar por lâmpada por quadro)
CarLights.prototype._at = function (vis, x, y, z, p, fx, fz, base, slope) {
    const q = this._q || (this._q = { x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0 }), body = vis && (vis.body || vis);
    if (body && body.bodyPoint) body.bodyPoint(x, y, z, q); else { q.x = x; q.y = y; q.z = z; }
    if (body && body.kind === 'moto' && body.bank) { const b = body.bank; q.x += Math.sin(b) * q.y; q.y *= Math.cos(b); }
    q.wx = p.x + fz * q.x + fx * q.z; q.wy = base + q.y + slope * q.z; q.wz = p.z - fx * q.x + fz * q.z;
    return q;
};

CarLights.FAR = 260;          // (m) até onde as lentes e os clarões aparecem à noite
CarLights.BEAM = 1.7;         // a força do facho do farol no campo de luz
CarLights.HEAD = [1.0, 0.93, 0.8];
CarLights.RED = [1.0, 0.09, 0.05];
CarLights.AMBER = [1.0, 0.55, 0.08];
CarLights.SIREN_B = [0.16, 0.36, 1.0];
CarLights.SIREN_R = [1.0, 0.12, 0.1];

// Cores da fumaça do escapamento: cinza claro em marcha lenta, mais escura acelerando forte.
CarLights.EXHAUST = [0.78, 0.79, 0.82];
CarLights.EXHAUST_HARD = [0.56, 0.57, 0.6];

// ----------------------------------------------------------------------------
// PuffSystem — pool de baforadas de fumaça (escapamento, pneu cantando, motor quebrado, fogo, explosões): uma malha só (1 draw call).
// Cada baforada é um quad VIRADO PARA A CÂMERA (billboard, montado no shader a partir do centro, do canto e do tamanho) e desenhado
// MACIO: o alfa cai como uma gaussiana até a borda (sem disco recortado) e uma névoa de ruído — diferente em cada baforada e girando
// devagar com a idade — faz o volume de fumaça; o lado de cima, mais claro (a luz vem de cima). Muitas baforadas pequenas se somam
// num rastro contínuo e borrado. A profundidade é puxada para a câmera (meia baforada): a parte de baixo, perto do chão, não some
// dentro dele, e o carro 3D na frente continua escondendo a fumaça que sai atrás dele.
// ----------------------------------------------------------------------------
class PuffSystem {
    static register() {
        if (BABYLON.Effect.ShadersStore.smokePuffVertexShader) return;
        BABYLON.Effect.ShadersStore.smokePuffVertexShader = `
            precision highp float;
            attribute vec3 position;         // centro da baforada (o mesmo nos 4 cantos)
            attribute vec2 uv;               // canto (0..1)
            attribute vec4 color;
            attribute vec3 data;             // tamanho (m), semente, idade (0..1)
            uniform mat4 view;
            uniform mat4 projection;
            varying vec2 vUV;
            varying vec4 vColor;
            varying vec3 vData;
            void main(void) {
                vUV = uv; vColor = color; vData = data;
                vec4 p = view * vec4(position, 1.0);
                p.xy += (uv - 0.5) * vec2(1.0, -1.0) * data.x * 1.35;            // (a borda macia: o quad passa do tamanho visível)
                p.z -= data.x * 0.5;                                          // (puxada para a câmera: não entra no chão)
                gl_Position = projection * p;
            }`;
        BABYLON.Effect.ShadersStore.smokePuffFragmentShader = `
            precision highp float;
            varying vec2 vUV;
            varying vec4 vColor;
            varying vec3 vData;
            uniform vec3 tint;
            float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
            float vnoise(vec2 p) {
                vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
                return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
            }
            void main(void) {
                if (vColor.a <= 0.003) discard;
                vec2 p = vUV * 2.0 - 1.0;
                float r2 = dot(p, p);
                if (r2 >= 1.0) discard;
                float a = exp(-r2 * 2.2) * sqrt(1.0 - r2);                       // gaussiana que chega a 0 na borda: sem contorno
                float ang = vData.y * 6.2832 + vData.z * 1.4, cs = cos(ang), sn = sin(ang);
                vec2 q = mat2(cs, -sn, sn, cs) * p * 1.9 + vData.y * 37.0;
                float n = vnoise(q) * 0.55 + vnoise(q * 2.07 + 11.0) * 0.3 + vnoise(q * 4.3 + 23.0) * 0.15;   // volume (três oitavas)
                float lump = smoothstep(0.18, 0.78, n + 0.32 * (1.0 - r2) - 0.12 * vData.z);                    // tufos, que se desfazem
                a *= mix(1.0, 0.04 + 1.45 * lump, 0.95 - 0.3 * vData.z);
                float shade = 0.78 + 0.22 * lump + 0.12 * clamp(-p.y, -1.0, 1.0); // (miolo dos tufos claro, frestas e base mais escuras)
                gl_FragColor = vec4(vColor.rgb * shade * tint, clamp(a, 0.0, 1.0) * vColor.a);
            }`;
    }

    constructor(scene, capacity) {
        PuffSystem.register();
        this.n = capacity;
        this.pos = new Float32Array(capacity * 12);
        this.col = new Float32Array(capacity * 16);
        this.dat = new Float32Array(capacity * 12);
        const uv = new Float32Array(capacity * 8), idx = new Uint32Array(capacity * 6);
        for (let i = 0; i < capacity; i++) {
            const u = i * 8, b = i * 4, o = i * 6;
            uv[u + 2] = 1; uv[u + 5] = 1; uv[u + 6] = 1; uv[u + 7] = 1;         // (0,0) (1,0) (0,1) (1,1)
            idx[o] = b; idx[o + 1] = b + 1; idx[o + 2] = b + 2; idx[o + 3] = b + 2; idx[o + 4] = b + 1; idx[o + 5] = b + 3;
        }
        const mesh = this.mesh = new BABYLON.Mesh('puffs', scene), vd = new BABYLON.VertexData();
        vd.positions = this.pos; vd.colors = this.col; vd.uvs = uv; vd.indices = idx;
        vd.applyToMesh(mesh, true);
        mesh.setVerticesData('data', this.dat, true, 3);
        const m = new BABYLON.ShaderMaterial('puffsMat', scene, { vertex: 'smokePuff', fragment: 'smokePuff' }, {
            attributes: ['position', 'uv', 'color', 'data'], uniforms: ['view', 'projection', 'tint'], needAlphaBlending: true,
        });
        m.alphaMode = BABYLON.Engine.ALPHA_COMBINE;
        m.backFaceCulling = false;
        m.disableDepthWrite = true;
        m.setColor3('tint', SpriteMaterial.sharedTint());
        mesh.material = m;
        mesh.renderingGroupId = 1;
        mesh.isPickable = false;
        mesh.alwaysSelectAsActiveMesh = true;
        mesh.doNotSyncBoundingInfo = true;
        this.p = [];
        for (let i = 0; i < capacity; i++) this.p.push({ on: false, age: 0, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0.3, s1: 1, a0: 0.4, seed: 0 });
        this.next = 0;
        this.live = 0;
    }

    // color: [r,g,b] da baforada (padrão: cinza do escapamento); fumaça de motor quebrado/fogo usa tons escuros.
    emit(x, y, z, vx, vy, vz, s0, s1, life, alpha, color = null) {
        for (let k = 0; k < this.n; k++) {
            const q = this.p[(this.next + k) % this.n];
            if (q.on) continue;
            q.on = true; q.age = 0; q.life = life; q.c = color; q.seed = Math.random();
            q.x = x; q.y = y; q.z = z; q.vx = vx; q.vy = vy; q.vz = vz; q.s0 = s0; q.s1 = s1; q.a0 = alpha;
            this.next = (this.next + k + 1) % this.n;
            this.live++;
            return;
        }
    }

    update(dt) {
        if (!this.live && !this._drawn) return;
        const P = this.pos, C = this.col, D = this.dat;
        let live = 0;
        for (let i = 0; i < this.n; i++) {
            const q = this.p[i];
            if (!q.on) continue;
            q.age += dt;
            if (q.age >= q.life) { q.on = false; for (let k = 3; k < 16; k += 4) C[i * 16 + k] = 0; continue; }
            live++;
            const t = q.age / q.life;
            const damp = Math.exp(-1.8 * dt);
            q.vx *= damp; q.vz *= damp; q.vy *= Math.exp(-0.6 * dt);
            q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
            const size = q.s0 + (q.s1 - q.s0) * Math.sqrt(t);
            const a = q.a0 * Math.min(1, t * 8) * (1 - t) * (1 - t * 0.4);     // (nasce em 1/8 da vida: sem "estalo" no escapamento)
            const c = q.c, r = c ? c[0] : 0.8, g = c ? c[1] : 0.8, b = c ? c[2] : 0.82;
            for (let k = 0; k < 4; k++) {
                const o = i * 12 + k * 3, oc = i * 16 + k * 4;
                P[o] = q.x; P[o + 1] = q.y; P[o + 2] = q.z;
                D[o] = size; D[o + 1] = q.seed; D[o + 2] = t;
                C[oc] = r; C[oc + 1] = g; C[oc + 2] = b; C[oc + 3] = a;
            }
        }
        const m = this.mesh;
        m.updateVerticesData(BABYLON.VertexBuffer.PositionKind, P, false, false);
        m.updateVerticesData(BABYLON.VertexBuffer.ColorKind, C, false, false);
        m.updateVerticesData('data', D, false, false);
        m.isVisible = live > 0;
        this._drawn = live > 0;
        this.live = live;
    }
}
