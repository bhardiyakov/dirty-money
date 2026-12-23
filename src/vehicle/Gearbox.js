// ============================================================================
// Gearbox — o CÂMBIO do carro que o jogador dirige: a força do motor vem da marcha e do giro.
//   • Motor: curva de torque (cheio no meio do giro, caindo perto do corte) × a relação da marcha; menos o ar (∝ v²), que para o carro na
//     máxima. A escala é acertada por modelo para o 0–100 da ficha (spec.t100), já contando as trocas e o limite do pneu.
//   • Automático: sobe mais tarde com o pé embaixo, reduz quando se pede força (kickdown), segura a marcha escorregando. Na troca o motor
//     solta por um instante: o tranco é a carroceria (CarArt3D.animate) sentindo a força sumir e voltar.
//   • Marchas e giro são os do perfil de som (EngineAudio.profileOf): o que se ouve é o que empurra. Elétrico: uma marcha, sem trocas.
// O estado fica em car.box = { g (0 = ré), x (giro ÷ corte), t (s de troca que faltam) }; quem usa: Vehicle.drive e EngineAudio._sim.
// ============================================================================

const Gearbox = {
    // velocidade no corte de cada marcha ÷ a máxima do carro (a última passa um pouco da máxima)
    RATIOS: { 1: [1.06], 4: [0.3, 0.52, 0.76, 1.06], 5: [0.24, 0.42, 0.6, 0.8, 1.06], 6: [0.2, 0.35, 0.5, 0.66, 0.84, 1.06], 7: [0.17, 0.3, 0.43, 0.56, 0.7, 0.86, 1.06], 8: [0.15, 0.26, 0.37, 0.48, 0.6, 0.72, 0.86, 1.06] },

    // Torque (0..1) a x = giro ÷ corte. Turbo: cheio desde baixo.
    torque(x, turbo) {
        const lo = turbo ? 0.8 : 0.62, pk = turbo ? 0.45 : 0.62;
        return x < pk ? lo + (1 - lo) * Math.sin(Math.max(0, x) / pk * Math.PI / 2) : 1 - 0.22 * ((x - pk) / (1 - pk)) ** 2;
    },
    // A ficha do câmbio do modelo (uma vez por modelo): relações, tempo de troca e a escala da força.
    spec(car) {
        const S = car.spec, key = `${S.id}|${S.maxSpeed}|${S.t100}`;                 // (a tunagem muda a ficha do carro)
        if (this._specs.has(key)) return this._specs.get(key);
        const P = EngineAudio.profileOf(car), B = { R: this.RATIOS[P.gears] || this.RATIOS[5], turbo: P.turbo > 0.4, electric: !!P.electric, shift: P.cyl >= 10 ? 0.1 : P.gears >= 7 ? 0.16 : 0.28, k: 1 };
        const top = S.maxSpeed, v1 = Math.min(27.78, top * 0.9), goal = S.t100 * v1 / 27.78, grip = CarDynamics.traction(car);
        let lo = 0.2, hi = 40;
        for (let i = 0; i < 24; i++) { B.k = (lo + hi) / 2; if (this._sprint(B, top, v1, grip) > goal) lo = B.k; else hi = B.k; }
        this._specs.set(key, B);
        return B;
    },
    _specs: new Map(),
    // Tempo (s) de 0 a v1 com o pé embaixo.
    _sprint(B, top, v1, grip) {
        const s = { g: 1, x: 0, t: 0 }, dt = 1 / 60;
        let v = 0, t = 0;
        while (v < v1 && t < 60) { this.shift(B, s, v / top, 1, dt); v += Math.min(grip, this.force(B, s, v / top, v / top)) * dt; t += dt; }
        return t;
    },
    // Escolhe a marcha a r = velocidade ÷ máxima. Devolve +1 / −1 na hora em que troca.
    shift(B, s, r, load, dt, hold = false) {
        const R = B.R;
        if (s.g < 1) { s.g = 1; s.t = 0; }
        s.t = Math.max(0, s.t - dt);
        let d = 0;
        if (s.t <= 0 && !hold) {
            const x = r / R[s.g - 1];
            if (s.g < R.length && x > 0.55 + 0.4 * load) d = 1;
            else if (s.g > 1 && (x < 0.24 || r / R[s.g - 2] < (load > 0.85 ? 0.74 : 0.36))) d = -1;
            if (d) { s.g += d; s.t = d > 0 ? B.shift : B.shift * 0.7; }
        }
        s.x = r / R[s.g - 1];
        return d;
    },
    // Aceleração (m/s²) com o pé embaixo; rTop = velocidade ÷ a máxima DE AGORA (morro, habilidade, nitro): é onde o ar vence.
    force(B, s, r, rTop) {
        if (B.electric) return Math.max(0, B.k * (1 / Math.max(r, 0.32) - 0.96 * rTop * rTop));      // (força cheia na saída, depois potência constante)
        const air = B.k * this.torque(1 / 1.06, B.turbo) / B.R[B.R.length - 1] * 0.94 * rTop * rTop;
        const cut = s.t > 0 ? 0 : 1, x = s.g === 1 ? Math.max(s.x, 0.35) : s.x;                  // (1ª: a embreagem patina na saída)
        return Math.max(-1, cut * B.k * this.torque(x, B.turbo) / B.R[s.g - 1] - air);
    },
    // O motor neste passo: aceleração (m/s², com sinal) que o pedal pede das rodas. top = a máxima de agora.
    drive(car, throttle, fwd, top, dt) {
        const B = this.spec(car), s = car.box || (car.box = { g: 1, x: 0, t: 0 }), base = car.spec.maxSpeed;
        if (throttle < 0) {                                                       // ré: marcha curta
            s.g = 0; s.t = 0; s.x = Math.min(1, Math.abs(fwd) / (base * 0.24));
            return throttle * B.k / (B.electric ? 0.32 : B.R[0]) * 0.8;
        }
        const r = Math.abs(fwd) / base, d = this.shift(B, s, r, throttle, dt, car.slide > 0.35 || !!car._hb);
        if (d) s.n = (s.n || 0) + 1;                                             // (contador: o som da troca)
        return throttle > 0 ? throttle * this.force(B, s, r, Math.abs(fwd) / top) : 0;
    },
};
