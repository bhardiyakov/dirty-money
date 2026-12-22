// ============================================================================
// AquaticLocomotionController: alguém na água (o jogador e os NPCs em modo livre). Um por personagem.
//
//   estado     WALK_NORMAL → WADE → SWIM pela fração do corpo na água (WaterMath.computeSubmersionState, com histerese). A onda pesa pouco
//              nessa conta (Config.water.waveWeight): a folga entre entrar e sair do nado são 14 cm, menos que uma onda, e com a
//              altura cheia quem parasse no limite nadaria e ficaria de pé a cada crista
//   speedMul   vadeando, a velocidade cai em linha reta até Config.water.wadeSpeed; `wade` (0..1) é o quanto da faixa já andou
//   surfaceY   nadando, a linha do peito presa à superfície por uma MOLA AMORTECIDA (Config.water.swim), em passos fixos de 1/60 s: segue
//              a onda sem tremer. Mergulhado, a âncora desce, mas nunca para dentro do fundo
//   pitch      a inclinação do corpo inteiro (o nó raiz do boneco): o embalo do nado e a ladeira da onda. Osso nenhum muda de escala
//
// Os personagens deste jogo não têm corpo no Havok (andam pela NavMesh e pelo MapGeo), então a mola é daqui e o resultado vai para o nó
// raiz do desenho. Quem é corpo rígido na água — barcos, caixas — usa o Buoyancy, com forças no passo da física e a mesma onda.
//
// A ALTURA DO CORPO (bodyY): os clipes têm duas réguas. Nos de terra a origem é o PÉ, nos de nado é a LINHA D'ÁGUA. `ruler` diz qual vale
// em cada clipe (e quanto de cada uma nos dois que passam de uma à outra: wade_dive e swim_stand), e o Char3D põe o boneco inteiro ali.
// ============================================================================

interface AquaticInput {
    speed: number;          // u/s
    heading: number;        // rad (0 = +Z)
    diving?: boolean;
    crawl?: boolean;
    below?: boolean;        // embaixo da ponte
    far?: boolean;          // longe da câmera: uma onda só, e a cada Config.water.farEvery s
}

class AquaticLocomotionController {
    static readonly DT = 1 / 60;
    static readonly FLOAT = /^(swim|dive|board_boat|bridge_dive)/;

    state: AquaticState = AQUATIC.WALK_NORMAL;
    ratio = 0;                              // fração do corpo na água
    wade = 0;                               // 0 (canela) … 1 (peito)
    speedMul = 1;
    surfaceY = 0;
    vy = 0;
    pitch = 0;
    readonly contact: WaterContact = { inWater: false, waterY: 0, groundY: 0, depth: 0, level: 0 };
    private _wait = 0;
    private _acc = 0;
    private _slope: SeaSample = { h: 0, gx: 0, gz: 0, vx: 0, vz: 0 };

    get swimming(): boolean { return this.state === AQUATIC.SWIM; }
    get wading(): boolean { return this.state === AQUATIC.WADE; }

    // Que régua o clipe usa: 0 = o pé no chão, 1 = a linha d'água na origem. phase = 0..1 do clipe.
    static ruler(clip: string, phase: number): number {
        const p = Math.min(1, Math.max(0, phase)), s = p * p * (3 - 2 * p);
        if (clip === 'wade_dive') return s;
        if (clip === 'swim_stand') return 1 - s;
        return this.FLOAT.test(clip) ? 1 : 0;
    }

    // Altura do boneco (m, no mundo) em (x, z) com a régua k. Sem controlador (o policial atravessando o raso): a onda dominante.
    static bodyY(ctl: AquaticLocomotionController | null | undefined, x: number, z: number, k: number): number {
        let ground = -WaterMath.profile(WaterMath.shoreDistance(x, z));
        // (nadando com uma pose de pé — o clipe de nado ainda chegando, a transição —: o corpo fica pendurado na superfície, não vai ao fundo)
        if (ctl && ctl.swimming) ground = Math.max(ground, ctl.surfaceY - Config.water.swim.stand);
        if (k <= 0) return ground;
        const top = ctl ? ctl.surfaceY : WaterMath.sampleWaveHeight(x, z, 1);
        return ground + (top - ground) * k;
    }

    // Um corpo caído na água (o clipe do chão ou o PhysRagdoll): no raso fica no fundo; no fundo, boia logo abaixo da superfície.
    static floatY(x: number, z: number): number {
        return Math.max(-WaterMath.profile(WaterMath.shoreDistance(x, z)), -Config.water.bodyFloat);
    }

    // Aqui já se nada? (água parada)
    static deepAt(x: number, z: number): boolean {
        return WaterMath.profile(WaterMath.shoreDistance(x, z)) >= Config.water.height * Config.water.submersion.swimIn;
    }

    // Saiu da água, renasceu, foi parar em outro lugar.
    reset(): void {
        this.state = AQUATIC.WALK_NORMAL; this.ratio = 0; this.wade = 0; this.speedMul = 1; this.surfaceY = 0; this.vy = 0; this.pitch = 0;
        this._wait = 0; this._acc = 0; this.contact.inWater = false; this.contact.depth = 0; this.contact.level = 0;
    }

    update(dt: number, x: number, z: number, o: AquaticInput): this {
        const W = Config.water, C = this.contact;
        if (!o.far || (this._wait -= dt) <= 0) {
            this._wait = W.farEvery;
            WaterMath.computeWaterContact(x, z, C, o.far ? 1 : undefined, o.below);
        }
        if (!C.inWater) { if (this.state || this.ratio) this.reset(); return this; }
        this.ratio = C.level / W.height;
        this.state = WaterMath.computeSubmersionState(this.state, this.ratio);
        this.speedMul = this.state === AQUATIC.WADE ? WaterMath.wadeSpeed(this.ratio) : 1;
        this.wade = this.state === AQUATIC.WADE ? (1 - this.speedMul) / (1 - W.wadeSpeed) : 0;
        this._float(dt, o);
        this._lean(dt, x, z, o);
        return this;
    }

    // A mola. Fora do nado a âncora fica colada na superfície: ao começar a nadar ela já está no lugar.
    private _float(dt: number, o: AquaticInput): void {
        const C = this.contact, S = Config.water.swim;
        if (this.state !== AQUATIC.SWIM) { this.surfaceY = C.waterY; this.vy = 0; this._acc = 0; return; }
        const goal = Math.max(C.waterY - (o.diving ? S.diveDepth : 0), C.groundY + S.clearance), h = AquaticLocomotionController.DT;
        this._acc = Math.min(0.25, this._acc + dt);
        for (; this._acc >= h; this._acc -= h) {
            this.vy += (S.stiffness * S.stiffness * (goal - this.surfaceY) - 2 * S.damping * S.stiffness * this.vy) * h;
            this.surfaceY += this.vy * h;
        }
    }

    private _lean(dt: number, x: number, z: number, o: AquaticInput): void {
        const S = Config.water.swim;
        let goal = 0;
        if (this.state === AQUATIC.SWIM) {
            goal = o.crawl || o.diving ? 0 : S.pitch * Math.min(1, o.speed / 1.5);
            if (!o.far && !o.diving && Sea.on) {                                    // (a ladeira da onda na direção do corpo: subindo, a cabeça sobe)
                const w = SeaWaves.sample(x, z, this._slope);
                goal -= Math.atan(w.gx * Math.sin(o.heading) + w.gz * Math.cos(o.heading)) * S.slope;
            }
        }
        this.pitch += (goal - this.pitch) * (1 - Math.exp(-S.pitchRate * dt));
        if (!goal && Math.abs(this.pitch) < 1e-4) this.pitch = 0;
    }
}
