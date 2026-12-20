// ============================================================================
// CarDoors — a porta do motorista/passageiro dos carros abrindo e fechando.
// A porta aberta é a LÂMINA do atlas (CarArt) girando em volta da dobradiça, em qualquer ângulo, mais o vão escuro que ela deixa na
// lateral — dois quads do lote de portas (CarArt.doors: uma chamada de desenho para todas). CARRO 3D (CarArt3D — todos os modelos hoje):
// a porta é a do PRÓPRIO MODELO (tools/carros3d/parts.js), girando na dobradiça dela — a borda aparece e, pela abertura, o interior
// ESCURO e borrado (CarArt3D: o forro e os bancos são o tipo 13, a cabine escura o 14) (CarParts.doorOpen; o modelo sem porta, como o ônibus, não anima nada). Aqui mora o estado: por carro com porta
// mexendo há { sign, t, target, blade, gap }, onde t é a abertura (0 fechada … 1 toda aberta). Fechada de vez, os quads voltam ao lote.
// A porta 3D tem FÍSICA (_swing, Config.theft.door): abrindo, a trava solta (a folha pula um tico para fora), a mão puxa, ela embala,
// perde força no fim e bate no LIMITADOR (passa, volta e assenta); fechando, o empurrão a acelera até BATER no batente — a pancada
// (mais forte quanto mais rápida), o tranco da carroceria para o lado da porta (Car3DActor.slam) e a trava pega.
//   set(car, sign, open)   abre/fecha a porta do lado `sign` (-1 esquerda / +1 direita)
//   whenShut(car, fn)      chama fn quando a porta daquele carro estiver fechada (já, se já está)
//   doorPoint(car, sign)   onde o personagem fica para mexer na porta (ao lado, atrás da folha aberta)
//   reset(car)             some com a porta e o alarme do carro (carro realocado/removido)
// ============================================================================

class CarDoors {
    constructor(game) {
        this.g = game;
        this.state = new Map();        // carro -> { sign, t, target, blade, gap, shut: [fn] }
    }

    // Nada a preparar: a porta de todos os modelos já está no atlas (antes: ~30 ms para assar a folha de cada modelo).
    prewarm() {}

    // Vetores do carro no plano: frente (f) e direita (r), unitários.
    static axes(car) {
        const f = car.body.getDirection(BABYLON.Axis.Z);
        const l = hypot(f.x, f.z) || 1;
        return { fx: f.x / l, fz: f.z / l, rx: f.z / l, rz: -f.x / l };
    }

    // Posição da dobradiça no mundo.
    hingePos(car, sign) {
        const H = DoorSheet.hinge(car.spec.id, sign), A = CarDoors.axes(car), p = car.position;
        return { x: p.x + A.fx * H.z + A.rx * H.x, z: p.z + A.fz * H.z + A.rz * H.x };
    }

    // Onde o personagem fica ao lado da porta (junto do banco, atrás da folha quando aberta) e para onde ele olha.
    doorPoint(car, sign) {
        const D = DoorSheet.SPEC[car.spec.id], A = CarDoors.axes(car), p = car.position;
        const along = D.h - D.len * 0.8, out = car.halfW + 0.5;
        return {
            x: p.x + A.fx * along + A.rx * sign * out,
            z: p.z + A.fz * along + A.rz * sign * out,
            face: Math.atan2(-sign * A.rx, -sign * A.rz),         // olhando para dentro (o carro)
        };
    }

    isOpen(car) { const s = this.state.get(car); return !!s && s.target > 0; }

    static is3d(car) { return typeof Car3DActor !== 'undefined' && car.visual instanceof Car3DActor; }

    set(car, sign, open) {
        if (car.isBike || car.wrecked || !car.visual || !car.visual.rotates) return;
        let s = this.state.get(car);
        if (!s) {
            if (!open) return;
            if (CarDoors.is3d(car)) s = { sign, t: 0, v: 0, latch: 0, target: 0, gap: null, blade: null, shut: [], d3: true };
            else {
                const B = CarArt.doors2d();
                s = { sign, t: 0, target: 0, gap: B.alloc(), blade: B.alloc(), shut: [] };
                B.hide(s.gap); B.hide(s.blade);
            }
            this.state.set(car, s);
        }
        s.sign = sign;
        const was = s.target;
        s.target = open ? 1 : 0;
        if (open && !was) { const p = car.position; AudioFX.door(p.x, p.z, true); s.latch = s.t > 0.02 ? 1 : 0; }      // (já entreaberta: sem trava)
    }

    // Manda fechar a porta (se estiver aberta).
    close(car) {
        const s = this.state.get(car);
        if (s) s.target = 0;
    }

    // Um passo da porta 3D (h ≤ 1/60 s): mola até o limitador ao abrir, empurrão até o batente ao fechar. → velocidade da batida
    // (fração/s) quando ela fecha neste passo, senão 0.
    static _swing(s, h) {
        const D = Config.theft.door;
        if (s.target > 0) {
            if (s.latch < D.latch) {                                              // a trava soltando: a folha desgruda e pula
                s.latch += h; s.t = Math.max(s.t, D.pop * Math.min(1, s.latch / D.latch)); s.v = 0;
                return 0;
            }
            s.v += (D.w * D.w * (1 - s.t) - 2 * D.zeta * D.w * s.v) * h;           // a mão puxa: embala e perde força perto do fim
            s.t += s.v * h;
            if (s.t > 1) { s.t = 1; if (s.v > 0) s.v = -s.v * D.strap; }         // o limitador segura (e devolve um pouco)
            return 0;
        }
        s.latch = 0;
        s.v = (Math.min(s.v, 0) - D.push * h) * Math.exp(-D.drag * h);            // empurrada: acelera fechando
        s.t += s.v * h;
        if (s.t > 0) return 0;
        const hit = -s.v;
        s.t = 0; s.v = 0;
        return hit;
    }

    whenShut(car, fn) {
        const s = this.state.get(car);
        if (!s) { fn(); return; }
        s.shut.push(fn);
    }

    _release(s) { if (s.d3) return; CarArt.doors.free(s.gap); CarArt.doors.free(s.blade); }

    reset(car) {
        const s = this.state.get(car);
        car.alarm = 0; car.hazard = false;
        if (!s) return;
        this._release(s);
        this.state.delete(car);
        for (const fn of s.shut) fn();            // quem esperava a porta fechar segue em frente
    }

    // Desenha a porta de `car` aberta em t (0..1): o vão escuro na lateral e a lâmina girada para fora em volta da dobradiça.
    _draw(car, s) {
        const B = CarArt.doors, m = CarArt.model(car.spec.id), D = DoorSheet.SPEC[car.spec.id];
        const A = CarDoors.axes(car), H = this.hingePos(car, s.sign), vis = car.visual, y = (vis ? vis.y : 1.5) + 0.06;
        const sg = s.sign, ang = DoorSheet.MAX_ANGLE * (1 - Math.pow(1 - s.t, 2));
        // vão: faixa escura ao longo da lateral, logo atrás da dobradiça (por dentro da carroceria)
        const gl = D.len * 0.92, gw = 0.05, inX = -sg * 0.07;
        const g0x = H.x + A.rx * inX, g0z = H.z + A.rz * inX, g1x = g0x - A.fx * gl, g1z = g0z - A.fz * gl;
        const solid = CarArt.data.solid;
        const su = CarArt.uvRect([solid[0] + 2, solid[1] + 2, 4, 4]);
        B.quad(s.gap, y, g0x - A.rx * gw, g0z - A.rz * gw, g0x + A.rx * gw, g0z + A.rz * gw, g1x - A.rx * gw, g1z - A.rz * gw, g1x + A.rx * gw, g1z + A.rz * gw, su);
        // lâmina: da dobradiça (frente) até a ponta livre, girada `ang` para fora; face externa = topo da imagem (v0)
        const cs = Math.cos(ang), sn = Math.sin(ang);
        const dx = -A.fx * cs + A.rx * sg * sn, dz = -A.fz * cs + A.rz * sg * sn;      // da dobradiça para a ponta
        const ox = A.rx * sg * cs + A.fx * sn, oz = A.rz * sg * cs + A.fz * sn;       // normal para FORA
        const L = m.door.len, T = m.door.thick / 2;
        const ex = H.x + dx * L, ez = H.z + dz * L;
        // cantos na ordem do CarBatch.quad: (u1,v0) dobradiça-fora, (u1,v1) dobradiça-dentro, (u0,v0) ponta-fora, (u0,v1) ponta-dentro
        B.quad(s.blade, y + 0.02, H.x + ox * T, H.z + oz * T, H.x - ox * T, H.z - oz * T, ex + ox * T, ez + oz * T, ex - ox * T, ez - oz * T, CarArt.uvRect(m.door.r));
        const v = vis ? vis.variant : 0, sh = vis ? vis.shade : 1;
        B.color(s.gap, v, sh, 0, 0.9);
        B.color(s.blade, v, sh, 0, 1);
    }

    update(dt) {
        const speed = Config.theft.doorOpenSpeed;
        for (const [car, s] of this.state) {
            if (car.wrecked) { this.reset(car); continue; }
            let hit = 0;
            if (s.d3) {                                               // carro 3D: a física da folha, em passos de 1/60 s
                const n = Math.min(8, Math.ceil(dt * 60 - 1e-6));
                for (let i = 0; i < n && !hit; i++) hit = CarDoors._swing(s, dt / n);
            } else if (s.t < s.target) s.t = Math.min(s.target, s.t + speed * dt);
            else if (s.t > s.target) s.t = Math.max(s.target, s.t - speed * 1.15 * dt);

            // carro 3D: a porta do PRÓPRIO modelo gira na dobradiça (CarParts — o forro, a borda e o interior aparecem)
            if (s.d3) { if (typeof CarParts !== 'undefined') CarParts.doorOpen(car, s.sign, s.t); }
            else if (s.t > 0.04) this._draw(car, s);
            else { CarArt.doors.hide(s.gap); CarArt.doors.hide(s.blade); }
            if (s.t <= 0 && s.target === 0) {                         // fechou: devolve os quads e avisa quem esperava
                const fns = s.shut, p = car.position, k = s.d3 ? Math.min(1, hit / Config.theft.door.slam) : 1;
                this._release(s);
                this.state.delete(car);
                AudioFX.door(p.x, p.z, false, 0.45 + 0.55 * k);       // batida da porta (mais forte quanto mais rápida)
                if (s.d3 && car.visual && car.visual.slam) car.visual.slam(s.sign, k);
                for (const fn of fns) fn();
            }
        }
    }
}
