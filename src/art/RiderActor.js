// ============================================================================
// RiderActor — moto, bicicleta, jet ski, lancha e barco: o VEÍCULO vem do atlas dos carros (CarArt: mesmo desenho vetorial, mesmo
// lote, mesma pintura e amassados dos carros) e o PILOTO é o sprite do personagem (atlas dos personagens, clipes ride_*) desenhado
// POR CIMA, no banco. Antes o piloto e a moto eram um sprite só, feito das primitivas do rig (e os barcos, uma folha de 32 direções
// em pixel art): agora tudo que tem motor tem o mesmo acabamento. Com os personagens 2,5D (NpcArt) o piloto é o tipo de NPC (ou o
// jogador) sentado, em 16 direções, com a origem no banco: as folhas 'rider'/'courier' viram tipos 2,5D sozinhas (NpcArt.attach).
//
// Mesma interface do CarActor (setPosition / setHeading / setY / setVariant / setDamage / setVisible / update / animate / dispose,
// heading, y, rotates), mais:
//   setModel(id)                     troca o desenho (moto em pé ↔ caída)
//   setRider(variante, folha, clipe) põe/tira o piloto (variante = linha da paleta dos personagens; null = sem piloto)
//   setLean(v, dt)                   inclinação na curva (moto, jet ski): v = −1..+1 (1 = BANK rad), + = curva para a DIREITA
//                                    (rumo aumentando; Vehicle._animateBike: pela física da curva); dt > 0 = suaviza (deita aos poucos)
//   setFrame(f)                      quadro do clipe do piloto (código antigo: prefira setLean)
//   setLamps / lampGeom              luzes do veículo 3D (CarLights), repassadas ao corpo
//   walkBack(on)                     dando ré (moto, bicicleta): o piloto fica DE PÉ, montado, e anda para trás com os pés no chão
//                                    (o clipe de andar tocado ao contrário: update(dt, rate < 0))
//
// Veículo 3D (CarArt3D: motos e barcos do VEH3D): o piloto vai no BANCO do modelo (Car3DActor.seat: frente, altura e lado em m) já
// girado com o veículo — a moto deita em volta da linha das rodas e empina/mergulha, e o banco vai junto (_place) — e o sprite sobe à
// altura dele. Moto: corpo e moto deitam o MESMO ângulo, na hora (setLean → body.setLean(…, direto): sem a mola que atrasava a moto):
// o degrau de inclinação do piloto foi assado girando a pose inteira em volta do banco (NpcGenAnims.rideBank, ±BANK rad), então os
// dois viram uma peça só. Parada sem piloto, a moto fica apoiada no descanso (um pouco deitada para a esquerda, pela mola).
// O piloto continua desenhado POR CIMA da moto, mas os quadros ride_* já saem RECORTADOS pela carroceria 3D (NpcGenRender: pose.occ):
// a perna do outro lado atrás do tanque e do motor e a coxa por dentro do tanque não são desenhadas — ali aparece a moto. Pés nas
// pedaleiras e joelhos fechados no tanque (moto de rua: NpcGenAnims.RIDE.moto, medidas da malha); scooter: ride_scooter (pés no assoalho).
// ============================================================================

class RiderActor {
    // seat: onde fica a origem do piloto, em m no referencial do veículo (z = frente, x = direita).
    constructor(scene, modelId, paint, seat = null, scale = 1) {
        this.scene = scene;
        this.body = CarArt.actor(modelId, paint, scale);
        const S3 = this.body.seat;                  // (veículo 3D: o banco do modelo)
        this.seat = S3 ? { z: S3.z, x: S3.x || 0, y: S3.y } : seat || { z: 0, x: 0 };
        this.rider = null;
        this.riderVariant = null;
        this._clipName = null;
        this.x = 0; this.z = 0; this.y = 1.5; this.heading = 0;
        this.visible = true;
        this.rotates = true;
    }

    get variant() { return this.body.variant; }
    get modelId() { return this.body.modelId; }
    get tire() { return null; }
    get clip() { return this.body; }                 // (código antigo das motos de NPC: "já tem clipe?")
    play() { return true; }

    setModel(id) { this.body.setModel(id); }
    get lampGeom() { return this.body.lampGeom; }
    setLamps(...a) { if (this.body.setLamps) this.body.setLamps(...a); }

    setRider(variant, sheet = null, clip = 'ride_moto') {
        if (variant == null || !sheet) {
            this.riderVariant = null;
            if (this.rider) this.rider.setVisible(false);
            if (this.body.setLean) this.body.setLean(RiderActor.STAND);      // (no descanso)
            return;
        }
        if (!this.rider) {
            this.rider = new SpriteActor(this.scene, sheet, variant, 'piloto'); this.rider.aboard = true;      // (em cima do barco: Char3D._place)
            const m = this.rider.mesh;
            m.renderingGroupId = 1;                  // depois do lote dos carros (grupo 1, alphaIndex -3): o piloto fica POR CIMA do veículo
            m.alphaIndex = -2.5;
            this._clipName = null;
        } else if (this.rider.sheet !== sheet) { this.rider.useSheet(sheet); this._clipName = null; }
        if (this.riderVariant !== variant) this.rider.setVariant(variant);
        this.riderVariant = variant;
        // (scooter: pés no assoalho — ride_scooter; atlas sem ele, o da moto)
        if (clip === 'ride_moto' && RiderActor.SCOOTER.test(this.body.modelId || '') && this.rider.sheet.getClip('ride_scooter', 'none')) clip = 'ride_scooter';
        // (2,5D: ride_moto/scooter/bike/jetski/boat; o boneco antigo só tem ride_moto/ride_bike — jet ski e lancha usam o da moto)
        if (this._clipName !== clip || this._back) { if (this.rider.play(clip, 'none', { restart: true }) || this.rider.play('ride_moto', 'none', { restart: true })) this._clipName = clip; }
        this._back = false;
        this.rider.setVisible(this.visible);
        this._place();
    }

    // GARUPA (o jogador no mototáxi): um segundo boneco no banco de trás, na pose ride_pillion (só existe no 3D: o desenho 2,5D fica com
    // o ride_moto). variant null tira. PILLION: quanto o banco de trás fica atrás (z) e acima (y) do banco do piloto, em m.
    static get PILLION() { return { z: -0.4, y: 0.07 }; }
    setPassenger(variant, sheet = null) {
        if (variant == null || !sheet) { if (this.pass) { this.pass.dispose(); this.pass = null; } return; }
        if (!this.pass) {
            const a = (this.pass = new SpriteActor(this.scene, sheet, variant, 'garupa')); a.aboard = true;
            a.mesh.renderingGroupId = 1; a.mesh.alphaIndex = -2.4;
            a.play('ride_moto', 'none', { restart: true });
            a.clip3d = 'ride_pillion:none';
        }
        this.pass.setVisible(this.visible);
        this._place();
    }

    _place() {
        const r = this.rider;
        if (this.pass) this._placeAt(this.pass, RiderActor.PILLION);
        if (!r || this.riderVariant == null) return;
        const h = this.heading, s = Math.sin(h), c = Math.cos(h), S = this.seat, B = this.body;
        // (a origem do clipe ride_* é o banco, na linha dos pés do sprite — mesh.y − 0,5; o veículo 3D tem o banco na altura dele;
        // andando para trás, os pés vão no chão)
        const base = this.y - (B.kind === 'boat' ? 0.8 : 1.5);
        if (S.y != null && !this._back) {
            // veículo 3D: o banco girado como o modelo (CarArt3D._writeOther: arfagem → inclinação → rumo, em volta da base)
            const b = B.bank || 0, t = B.tilt || 0, cb = Math.cos(b), sb = Math.sin(b), ct = Math.cos(t), st = Math.sin(t);
            const y1 = S.y * ct - S.z * st, z1 = S.y * st + S.z * ct, x2 = S.x * cb + y1 * sb, y2 = -S.x * sb + y1 * cb;
            r.setPosition(this.x + x2 * c + z1 * s, this.z - x2 * s + z1 * c);
            r.setHeading(h);
            r.mesh.position.y = base + y2 + 0.5;
            this._ground(r);
            return;
        }
        const sz = B.sz || 0;
        r.setPosition(this.x + s * S.z + c * S.x + s * sz, this.z + c * S.z - s * S.x + c * sz);     // (vai junto com a suspensão)
        r.setHeading(h);
        r.mesh.position.y = this._back ? base + 0.5 : S.y != null ? base + S.y + 0.5 : this.y + 0.08;
        this._ground(r);
    }

    // O garupa no banco de trás (a mesma conta do piloto, com o banco deslocado de o.z para trás e o.y para cima).
    _placeAt(r, o) {
        const h = this.heading, s = Math.sin(h), c = Math.cos(h), S0 = this.seat, B = this.body, base = this.y - 1.5;
        const S = { x: S0.x || 0, y: (S0.y != null ? S0.y : 0) + o.y, z: S0.z + o.z };
        const b = B.bank || 0, t = B.tilt || 0, cb = Math.cos(b), sb = Math.sin(b), ct = Math.cos(t), st = Math.sin(t);
        const y1 = S.y * ct - S.z * st, z1 = S.y * st + S.z * ct, x2 = S.x * cb + y1 * sb, y2 = -S.x * sb + y1 * cb;
        r.setPosition(this.x + x2 * c + z1 * s, this.z - x2 * s + z1 * c);
        r.setHeading(h);
        r.mesh.position.y = S0.y != null ? base + y2 + 0.5 : this.y + 0.08 + o.y;
        this._ground(r);
    }

    // O chão do piloto é o da MOTO (o relevo no centro do veículo, como o CarArt3D a apoia), não o do ponto do banco: na ladeira e no
    // chão irregular da favela os dois mudam diferente a cada passo e o piloto "pulava" em cima da moto (até ~20 cm).
    _ground(r) {
        if (!r.lift || typeof Relief === 'undefined' || !Relief.on || this._back) return;
        const y = r.under ? Relief.ground(this.x, this.z) : Relief.at(this.x, this.z);
        if (r.lift.position.y !== y) r.lift.position.y = y;
    }

    setPosition(x, z) { this.x = x; this.z = z; this.body.setPosition(x, z); this._place(); }
    setHeading(h) { this.heading = h; this.body.setHeading(h); this._place(); }
    setY(y) { this.y = y; this.body.setY(y); this._place(); }
    setVariant(v) { this.body.setVariant(v); }
    setDamage(d) { this.body.setDamage(d); }
    setVisible(v) {
        this.visible = !!v;
        this.body.setVisible(v);
        if (this.rider) this.rider.setVisible(this.visible && this.riderVariant != null);
        if (this.pass) this.pass.setVisible(this.visible);
    }
    setFrame(f) { if (this.rider && this.riderVariant != null) this.rider.setFrame(f); }
    // Inclinação pilotando: os quadros de ride_moto/ride_scooter/ride_jetski são degraus de inclinação (o 1º deitado para a direita — o
    // do meio, reto — o último, para a esquerda; SpriteActor.setLean escolhe/mistura pelo valor contínuo). Os outros clipes (bicicleta
    // pedalando, lancha) seguem o próprio ritmo. v = −1..+1 (+ = curva para a direita); dt > 0: segue o alvo a LEAN_K/s, sem pulo.
    setLean(v, dt = 0) {
        v = Math.max(-1, Math.min(1, +v || 0));
        const L = this._leanV = dt > 0 && this._leanV != null ? this._leanV + (v - this._leanV) * (1 - Math.exp(-RiderActor.LEAN_K * dt)) : v;
        const r = this.rider;
        if (r && this.riderVariant != null && RiderActor.LEAN.test(r.clipName)) r.setLean(L);
        if (this.body.setLean && this.riderVariant != null) this.body.setLean(L, !this._back);       // (a moto deita junto, na hora)
        this._place();
    }
    static get STAND() { return -0.3; }
    // Ângulo (rad) do degrau extremo de inclinação da moto: o do piloto assado (NpcGenAnims.RIDE_BANK) = o da moto 3D (CarArt3D).
    static get BANK() { return 0.5; }

    // Ré com os pés: de pé sobre o chão, montado no banco, andando para trás (o Vehicle toca o clipe com rate < 0) com as MÃOS NO
    // GUIDÃO (ride_back:moto / ride_back:bike, assado para o guidão desse veículo; atlas antigo sem ele: o andar comum).
    walkBack(on) {
        const r = this.rider;
        if (!r || this.riderVariant == null || !!on === !!this._back) return;
        this._back = !!on;
        if (on) r.play('ride_back', this._clipName === 'ride_bike' ? 'bike' : 'moto', { restart: true }) || r.play('walk', 'none', { restart: true });
        else if (this._clipName) r.play(this._clipName, 'none', { restart: true });
        this._place();
    }
    static get LEAN() { return /^ride_(moto|scooter|jetski)$/; }
    static get SCOOTER() { return /scooter/; }
    static get LEAN_K() { return 7; }
    animate(dt, aF, aL, steer) { this.body.animate(dt, aF, aL, steer); }

    update(dt, rate = 1) {
        this.body.update(dt);
        this._place();                                   // (o banco onde o veículo está AGORA: inclinação e arfagem deste quadro)
        if (this.rider && this.riderVariant != null && this.visible) this.rider.update(dt, rate);
        if (this.pass && this.visible) this.pass.update(dt, 0);
    }

    dispose() {
        this.body.dispose();
        if (this.rider) { this.rider.dispose(); this.rider = null; }
        if (this.pass) { this.pass.dispose(); this.pass = null; }
    }
}
