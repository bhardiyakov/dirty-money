// ============================================================================
// Buoyancy: o empuxo por PROBES. Cada corpo flutuante ganha 4 probes nos cantos de baixo da caixa (a 80% da meia largura e da meia
// profundidade); a cada passo da física (scene.onBeforePhysicsObservable), por probe:
//     depth      = altura da água no (x, z) da probe (SeaWaves.heightAt, as cpuWaveCount ondas maiores) − y da probe
//     submerged  = clamp(depth / altura, 0, 1)
//     empuxo     = (0, waterDensity · 9,81 · (volume / 4) · submerged, 0)
//     arrasto    = −(velLinear + velAngular × r) · dragPerProbe · submerged          (r = probe − centro de massa)
//     body.applyForce(empuxo + arrasto, probe)
// Nada é alocado no laço: os vetores de rascunho são fixos e a rotação das probes é feita à mão com o quaternião do corpo.
//
// O laboratório ajustou dragPerProbe para a caixa dele (crateMass, crateSize, altura = 0,5 × tamanho). Um corpo de outra massa e
// volume com o mesmo número ficaria mais ou menos amortecido; o padrão aqui é o arrasto que dá ao corpo o MESMO fator de
// amortecimento da caixa no balanço vertical (ζ = C / 2√(K·m), K = ρ·g·V/h, C = 4 · arrasto · calado/h). Para a própria caixa do
// laboratório isso devolve dragPerProbe.
//
// Barcos (dragMode 'vertical'): o modelo de direção arcade do Vehicle já cuida da velocidade horizontal; o arrasto das probes fica só
// no eixo y (o balanço, o caturro e o jogo de lado continuam amortecidos pelo ω × r).
// ============================================================================

interface SeaFloatSize {
    width: number;
    height: number;
    depth: number;
}

interface SeaFloatOptions {
    volume?: number;                    // m³ deslocados com a caixa toda submersa (padrão: largura × altura × profundidade)
    mass?: number;                      // kg (padrão: a do corpo)
    drag?: number;                      // N·s/m por probe (padrão: o escalado, ver acima)
    dragMode?: 'full' | 'vertical';
    isWater?: (p: SeaVec3) => boolean;              // há água sob o corpo (a posição dele)? Senão: sem empuxo e com o chão de volta
}

interface SeaFloater {
    aggregate: BABYLON.PhysicsAggregate;
    body: BABYLON.PhysicsBody;
    node: BABYLON.TransformNode;
    width: number;
    height: number;
    depth: number;
    volume: number;
    mass: number;
    lift: number;                       // N por probe com ela toda submersa = ρ · g · volume / 4
    drag: number;
    vertical: boolean;
    probes: Float32Array;               // 4 × (x, y, z) locais
    active: boolean;                    // false: dormindo / estático (o empuxo pula)
    inWater: boolean;
    submerged: number;                  // média das 4 probes no último passo (0..1)
    floor: boolean;                     // o chão (y = 0) colide com ele?
    isWater: ((p: SeaVec3) => boolean) | null;
    dragOption: number | undefined;     // arrasto pedido no registro (undefined = o escalado)
}

const Buoyancy = {
    floaters: [] as SeaFloater[],
    FLOOR: 16,                          // bit de colisão do plano d'água/chão da física (Physics.FLOOR)
    steps: 0,

    // rascunho do laço (fixo)
    _v: null as BABYLON.Vector3 | null,
    _w: null as BABYLON.Vector3 | null,
    _f: null as BABYLON.Vector3 | null,
    _p: null as BABYLON.Vector3 | null,

    _scratch(): void {
        if (this._v) return;
        this._v = new BABYLON.Vector3(); this._w = new BABYLON.Vector3(); this._f = new BABYLON.Vector3(); this._p = new BABYLON.Vector3();
    },

    // Calado de equilíbrio (m) em água parada: m · h / (ρ · V); acima de h o corpo afunda.
    draft(mass: number, volume: number, height: number): number {
        return mass * height / (SeaWaves.state.physics.waterDensity * volume);
    },

    // Fator de amortecimento vertical de um corpo com arrasto `drag` por probe (no calado de equilíbrio).
    damping(mass: number, volume: number, height: number, drag: number): number {
        const K = SeaWaves.state.physics.waterDensity * SEA_G * volume / height;
        const frac = Math.min(1, Math.max(0.02, this.draft(mass, volume, height) / height));
        return 4 * drag * frac / (2 * Math.sqrt(K * mass));
    },

    // O arrasto por probe que dá a este corpo o mesmo ζ da caixa do laboratório.
    scaledDrag(mass: number, volume: number, height: number): number {
        const P = SeaWaves.state.physics, s = P.crateSize, hc = 0.5 * s;
        const zeta = this.damping(P.crateMass, s * hc * s, hc, P.dragPerProbe);
        const K = P.waterDensity * SEA_G * volume / height, frac = Math.min(1, Math.max(0.02, this.draft(mass, volume, height) / height));
        return zeta * 2 * Math.sqrt(K * mass) / (4 * frac);
    },

    // Registra um corpo flutuante a partir de um PhysicsAggregate que já existe. size = a caixa do corpo (m).
    register(aggregate: BABYLON.PhysicsAggregate, size: SeaFloatSize, opts: SeaFloatOptions = {}): SeaFloater {
        this._scratch();
        const old = this.floaters.find((f) => f.aggregate === aggregate);
        if (old) this.unregister(old);
        const body = aggregate.body, w = size.width, h = size.height, d = size.depth;
        const mass = opts.mass || (body.getMassProperties().mass as number) || 1;
        const volume = opts.volume || w * h * d;
        const px = 0.8 * w / 2, pz = 0.8 * d / 2, py = -h / 2;
        const f: SeaFloater = {
            aggregate, body, node: body.transformNode, width: w, height: h, depth: d, volume, mass,
            lift: 0, drag: 0, vertical: opts.dragMode === 'vertical',
            probes: new Float32Array([-px, py, -pz, px, py, -pz, -px, py, pz, px, py, pz]),
            active: true, inWater: false, submerged: 0, floor: true, isWater: opts.isWater || null, dragOption: opts.drag,
        };
        this._tune(f);
        f.node.rotationQuaternion = f.node.rotationQuaternion || BABYLON.Quaternion.FromEulerVector(f.node.rotation);
        this.floaters.push(f);
        return f;
    },

    _tune(f: SeaFloater): void {
        const P = SeaWaves.state.physics;
        f.lift = P.waterDensity * SEA_G * f.volume / 4;
        f.drag = f.dragOption !== undefined ? f.dragOption : this.scaledDrag(f.mass, f.volume, f.height);
    },

    // Estado novo (Sea.setState): densidade e arrasto mudam para todos.
    retune(): void {
        for (const f of this.floaters) this._tune(f);
    },

    unregister(target: SeaFloater | BABYLON.PhysicsAggregate): void {
        const i = this.floaters.findIndex((f) => f === target || f.aggregate === target);
        if (i < 0) return;
        const f = this.floaters[i];
        this.floaters.splice(i, 1);
        if (!f.floor) this._setFloor(f, true);
    },

    // O chão da física (y = 0, o plano d'água) não pode segurar quem está boiando: na água o bit FLOOR sai da máscara de colisão do
    // corpo (ele afunda até o calado); fora dela (encalhado na areia) o chão volta.
    _setFloor(f: SeaFloater, on: boolean): void {
        f.floor = on;
        const sh = f.aggregate.shape;
        if (!sh) return;
        sh.filterCollideMask = on ? sh.filterCollideMask | this.FLOOR : sh.filterCollideMask & ~this.FLOOR;
    },

    // Reaplica o bit do chão (quem troca a máscara do corpo — Vehicle._setLayer — chama isto depois).
    refreshFloor(f: SeaFloater): void { this._setFloor(f, f.floor); },

    // Um passo: para cada corpo ativo, as 4 probes. Sem alocação: os vetores de rascunho são fixos e a altura da água vem e vai pela
    // SeaWaves.probe (uma Float64Array), sem número atravessando chamada (ver probeHeight).
    step(): void {
        const v = this._v, w = this._w, F = this._f, P = this._p;
        if (!v || !w || !F || !P) return;
        this.steps++;
        const S = SeaWaves, n = S.cpuCount, io = S.probe, L = this.floaters;
        for (let b = 0; b < L.length; b++) {
            const f = L[b];
            if (!f.active) continue;
            const node = f.node, c = node.position, q = node.rotationQuaternion;
            if (!q) continue;
            const water = f.isWater ? f.isWater(c) : true;
            if (water !== f.inWater) { f.inWater = water; this._setFloor(f, !water); }
            if (!water) { f.submerged = 0; continue; }
            f.body.getLinearVelocityToRef(v);
            f.body.getAngularVelocityToRef(w);
            const qx = q.x, qy = q.y, qz = q.z, qw = q.w, Pr = f.probes;
            // DE CABEÇA PARA BAIXO (o eixo y do corpo apontando para baixo): as probes vão para a face que está embaixo agora. Antes ficavam
            // na de cima e o corpo virado boiava afundado uma altura inteira (a caixa do laboratório que capotou ao cair: 50 cm abaixo).
            const flip = 1 - 2 * (qx * qx + qz * qz) < 0 ? -1 : 1;
            let sub = 0;
            for (let k = 0; k < 12; k += 3) {
                // r = q · probe (rotação pelo quaternião, à mão)
                const lx = Pr[k], ly = Pr[k + 1] * flip, lz = Pr[k + 2];
                const tx = 2 * (qy * lz - qz * ly), ty = 2 * (qz * lx - qx * lz), tz = 2 * (qx * ly - qy * lx);
                const rx = lx + qw * tx + (qy * tz - qz * ty), ry = ly + qw * ty + (qz * tx - qx * tz), rz = lz + qw * tz + (qx * ty - qy * tx);
                const x = c.x + rx, y = c.y + ry, z = c.z + rz;
                io[0] = x; io[1] = z;
                S.probeHeight(n);                           // (altura da água em io[2]: sem número atravessando a chamada)
                const s = Math.min(1, Math.max(0, (io[2] - y) / f.height));
                if (s <= 0) continue;
                sub += s;
                // velocidade do ponto: v + ω × r
                const ux = v.x + (w.y * rz - w.z * ry), uy = v.y + (w.z * rx - w.x * rz), uz = v.z + (w.x * ry - w.y * rx);
                const kd = f.drag * s;
                F.set(f.vertical ? 0 : -ux * kd, f.lift * s - uy * kd, f.vertical ? 0 : -uz * kd);
                P.set(x, y, z);
                f.body.applyForce(F, P);
            }
            f.submerged = sub / 4;
        }
    },
};
