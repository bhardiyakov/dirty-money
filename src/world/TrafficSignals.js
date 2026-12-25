// ============================================================================
// TrafficSignals — os semáforos (só nos cruzamentos em que o atlas viário manda: inter.signal) e a vez de quem atravessa a pé.
//
// Cada cruzamento tem um ciclo próprio (deslocamento aleatório, para a cidade não piscar em uníssono; os vizinhos colados andam juntos —
// Junctions._coordinate). Cada ESTÁGIO: verde -> amarelo -> tudo vermelho. São dois (as pernas opostas abrem juntas) ou três
// (`inter.phases`), quando duas ruas de mão dupla se encontram em T: cada uma tem a sua vez e ninguém corta a frente de ninguém.
// As luzes são cúpulas acesas (LensGrid) nos postes (Junctions.poles): a caixa dos carros sobre a faixa de quem chega e uma caixinha de
// pedestre por travessia que começa na esquina.
//
// API para a IA:
//   vehicle(inter, phase) -> { color: 'green'|'yellow'|'red', left }   (phase = 0, 1, 2...: arm.phase)
//   ped(crosswalk)        -> { state: 'walk'|'flash'|'wait', left }
// Com semáforo, o pedestre anda enquanto estão no vermelho os estágios que passam pela faixa (cw.phases). Sem semáforo, na brecha (_gap).
// ============================================================================

class TrafficSignals {
    constructor(scene) {
        const S = Config.signals, SF = StreetFurniture;
        this.G = S.green; this.Y = S.yellow; this.A = S.allRed;
        this.half = this.G + this.Y + this.A;          // duração de um estágio
        this.time = 0;
        this.grid = null;                              // os carros por perto (TrafficManager.env.grid)
        this._visTimer = 0;

        // As lentes acesas em 3D (render/LensGrid: uma cúpula na cor do sinal, saindo da frente da caixa), por região: só as da
        // vizinhança vão para a GPU. (Antes: um quadrado de brilho em pé — chapado, de lado virava um risco.) As posições saem do desenho
        // do poste (StreetFurniture.heads: a caixa no fim do braço projetado e as de pedestre).
        // (a lente do pedestre: no GLB o ponto já é a face da caixinha; no desenho de antes a face fica 0,11 m à frente do ponto)
        const face = (h) => (SF.glbSig || !h.cw ? h : Object.assign({}, h, { x: h.x + h.fx * 0.11, z: h.z + h.fz * 0.11 }));
        // (relevo: o poste é RÍGIDO, na altura do pé dele — WorldBuilder._signalPoles; o brilho soma a altura do chão sob a lente: dy corrige)
        const R = typeof Relief !== 'undefined' && Relief.on, dy = (p, h) => (R ? Relief.at(p.x, p.z) - Relief.at(h.x + h.fx * 0.11, h.z + h.fz * 0.11) : 0);
        this._lit = CityGrid.intersections.filter((n) => n.signal);
        const lamps = this._lit.map((inter) => inter.poles.flatMap((p) => SF.heads(p).map((h) => ({ h: Object.assign(face(h), { dy: dy(p, h) }), x: p.x, z: p.z, phase: p.phase, cw: h.cw || null, c: null }))));
        this.glow = new LensGrid(scene, 'signalGlow', lamps.flat().map((l) => [l.x, l.z]));
        this._slots = lamps;                           // por cruzamento: [{ slot, h, phase, cw (só as de pedestre), c (a cor de agora) }]
        for (const l of lamps.flat()) {
            l.slot = this.glow.alloc(l.x, l.z);
            if (l.cw) this._face(l.slot, l.h, SF.pedY(l.h.key), TrafficSignals.PED);
            else this._face(l.slot, l.h, SF.LENS_Y.red, TrafficSignals.LENS);
        }
        this._refreshVisuals();
        this.glow.seal();
    }

    // Estado do trânsito de um estágio (0, 1, 2...) no cruzamento. Ciclo = estágios × (verde + amarelo + tudo vermelho).
    vehicle(inter, phase) {
        if (!inter.signal) return { color: 'green', left: 99 };          // sem semáforo: quem espera é decidido na esquina (TrafficCar)
        const cycle = this.half * inter.phases, u = (((this.time + inter.offset) % cycle) - (phase || 0) * this.half + cycle) % cycle;
        // u mede o ciclo do ponto de vista do estágio pedido: 0..half = a vez dele.
        if (u < this.G) return { color: 'green', left: this.G - u };
        if (u < this.G + this.Y) return { color: 'yellow', left: this.G + this.Y - u };
        return { color: 'red', left: cycle - u };
    }

    // A vez do pedestre na travessia. Com semáforo: anda depois do "tudo vermelho" dos estágios que passam por ela, menos o tempo de piscar.
    ped(cw) {
        if (!cw.inter.signal) return this._gap(cw);
        const F = Config.signals.pedFlash, A = this.A, cycle = this.half * cw.inter.phases;
        let left = Infinity;
        for (const phase of cw.phases) {
            const v = this.vehicle(cw.inter, phase);
            if (v.color !== 'red' || v.left > cycle - this.half) return { state: 'wait', left: v.left };
            left = Math.min(left, v.left);
        }
        if (left > F + A) return { state: 'walk', left: left - F - A };
        return left > A ? { state: 'flash', left: left - A } : { state: 'wait', left };
    }

    // Sem semáforo. Na faixa pintada a preferência é do pedestre (CTB, art. 70): espera só o carro que já não consegue parar. Na esquina sem
    // faixa ele olha para os dois lados e passa quando ninguém chega antes de ele acabar de atravessar (art. 69).
    _gap(cw) {
        const G = TrafficSignals;
        if (!this.grid || (cw._seen !== undefined && this.time - cw._seen < 0.2 && this.time >= cw._seen)) return cw._free === false ? G.WAIT : G.GO;
        cw._seen = this.time;
        const o = cw.axis === 'o', x = cw.axis === 'x', cx = (cw.x0 + cw.x1) / 2, cz = (cw.z0 + cw.z1) / 2, ux = o ? cw.ux : x ? 1 : 0, uz = o ? cw.uz : x ? 0 : 1;
        const half = o ? cw.hl : (x ? cw.x1 - cw.x0 : cw.z1 - cw.z0) / 2, deep = o ? cw.hd : (x ? cw.z1 - cw.z0 : cw.x1 - cw.x0) / 2, need = Math.min(5, 2 * half / 1.6 + 0.6);
        cw._free = !this.grid.query(cx, cz, 45, G._near).some((c) => {
            if (c.kind !== 'car' || c.layer) return false;
            const rx = c.x - cx, rz = c.z - cz, d = rx * -uz + rz * ux, v = c.vx * -uz + c.vz * ux, gap = Math.abs(d) - deep - c.half;
            if (Math.abs(rx * ux + rz * uz) > half + 1.5) return false;
            const speed = d > 0 ? -v : v;                                      // (> 0: vem para a faixa)
            if (gap < 0.3) return Math.abs(v) > 1;
            return speed > 1.5 && gap < (cw.bare ? speed * need : speed * 0.7 + speed * speed / 9);
        });
        return cw._free ? G.GO : G.WAIT;
    }

    // focus: o ponto que a câmera olha (o jogador/veículo) — as luzes de todos os cruzamentos à vista são atualizadas
    update(dt, focus = null) {
        this.time += dt;
        if (focus) this._focus = focus;
        this._visTimer -= dt;
        if (this._visTimer <= 0) {
            this._visTimer = 0.1;
            this._refreshVisuals();
        }
    }

    static _lensColor(c) {
        if (c === 'green') return TrafficSignals.C_GREEN;
        if (c === 'yellow') return TrafficSignals.C_YELLOW;
        return TrafficSignals.C_RED;
    }

    // A lente acesa: cor e altura (vermelho em cima, amarelo no meio, verde embaixo — só reposiciona quando a cor muda).
    _lens(l, color) {
        const c = TrafficSignals._lensColor(color);
        if (l.c !== color) { l.c = color; this._face(l.slot, l.h, StreetFurniture.LENS_Y[color] || StreetFurniture.LENS_Y.red, TrafficSignals.LENS); }
        this.glow.color(l.slot, c[0], c[1], c[2], 1);
    }
    // A lente acesa: a cúpula com a base na face da caixa (h: o ponto da frente da caixa — StreetFurniture.heads), virada para quem
    // chega (h.fx, h.fz), na altura da lente (y) — o relevo soma a altura do chão sob o poste (dy corrige).
    _face(slot, h, y, r) {
        const fx = h.fx || 0, fz = h.fz || 0, l = Math.hypot(fx, fz) || 1;
        const cy = y + (h.dy || 0) + (typeof Relief !== 'undefined' && Relief.on ? Relief.at(h.x, h.z) : 0);
        this.glow.place(slot, h.x, cy, h.z, fx / l, fz / l, r);
    }

    _refreshVisuals() {
        const g = this.glow, T = TrafficSignals, blink = Math.floor(performance.now() / 350) % 2 === 0, F = this._focus;
        this._lit.forEach((inter, k) => {
            // os cruzamentos À VISTA: a câmera em 3ª pessoa vê ~125 m à frente — a bolha das Zones (40 m) deixava os de longe com a cor
            // VELHA (o semáforo verde com os carros parados, e a cor pulando quando o jogador chegava perto)
            if (F ? Math.abs(inter.x - F.x) > 175 || Math.abs(inter.z - F.z) > 175 : !Zones.near(inter.x, inter.z, 40)) return;
            for (const l of this._slots[k]) {
                if (!l.cw) { this._lens(l, this.vehicle(inter, l.phase).color); continue; }
                const st = this.ped(l.cw).state, c = st === 'walk' ? T.C_WALK : (st === 'flash' ? (blink ? T.C_FLASH : T.C_OFF) : T.C_WAIT);
                g.color(l.slot, c[0], c[1], c[2], c[0] + c[1] + c[2] > 0 ? 1 : 0);
            }
        });
        g.flush();
    }
}
// Raio da lente acesa (do carro e do pedestre) e a cor (a LensGrid usa a cor pura: o canal mais forte a 1).
TrafficSignals.LENS = 0.16; TrafficSignals.PED = 0.12;
TrafficSignals.GAIN = 1;
TrafficSignals.C_GREEN = [0.04, 1.0, 0.3]; TrafficSignals.C_YELLOW = [1.0, 0.62, 0.02]; TrafficSignals.C_RED = [1.0, 0.05, 0.03];
TrafficSignals.C_WALK = [0.15, 1.0, 0.45]; TrafficSignals.C_FLASH = [1.0, 0.6, 0.05]; TrafficSignals.C_OFF = [0, 0, 0]; TrafficSignals.C_WAIT = [1.0, 0.06, 0.03];
for (const k of ['C_GREEN', 'C_YELLOW', 'C_RED', 'C_WALK', 'C_FLASH', 'C_WAIT']) TrafficSignals[k] = TrafficSignals[k].map((v) => v * TrafficSignals.GAIN);
// (respostas prontas e a lista de consulta do _gap: sem lixo por pedestre por quadro)
TrafficSignals.GO = { state: 'walk', left: 99 }; TrafficSignals.WAIT = { state: 'wait', left: 1 }; TrafficSignals._near = [];
