// ============================================================================
// Combat — armas, projéteis e dano.
//
// Armas de fogo disparam PROJÉTEIS (rastro luminoso) que andam em linha reta e param no
// primeiro alvo (pedestre, policial, jogador), carro ou prédio. Corpo a corpo (soco, chute, taco,
// cassetete) é uma colisão casada com a animação: ver Melee e Combat.strike.
//
// Toda entidade atingível implementa: position, alive, takeDamage(amount, fromPos, source).
// `source` é 'player' ou 'police' (decide quem pode ferir quem: sem fogo amigo na polícia).
// ============================================================================

// DANO POR CALIBRE (dezembro/2026 — Config.gunplay, docs/combate-arcade.md): dmg = 24 · √(E / 500 J) · classe, onde E é a energia típica
// na boca do cano do calibre (J) e a classe compensa a cadência: semi 1 · auto 0,75 · bago de escopeta 0,6 · minigun 0,5. A pistola
// (9 mm, 500 J) é a referência: 24. A raiz comprime a física (o fuzil tem 3,5× a energia da pistola e tira 1,9× por tiro, × 0,75 de
// automática) — arma pesada tira mais sem virar um tiro só. tests/105_dano_arcade confere cada valor contra a fórmula.
const Weapons = {
    fists:   { name: 'Punhos',          melee: true },
    bat:     { name: 'Taco',            melee: true, dmg: 34, range: 2.5, cooldown: 0.55 },
    pistol:  { name: 'Pistola',         gun: true, dmg: 24, cal: '9×19 mm', E: 500, g: 7.5, cls: 'semi', cooldown: 0.36, spread: 0.035, range: 44, speed: 74, mag: 12, pellets: 1, auto: false },
    smg:     { name: 'Submetralhadora', gun: true, dmg: 19, cal: '9×19 mm (cano longo)', E: 560, g: 7.5, cls: 'auto', cooldown: 0.105, spread: 0.08, range: 38, speed: 74, mag: 30, pellets: 1, auto: true },
    shotgun: { name: 'Escopeta',        gun: true, dmg: 11, cal: '12 GA 00 (por bago)', E: 285, g: 3.5, cls: 'pellet', cooldown: 0.95, spread: 0.17, range: 22, speed: 64, mag: 6, pellets: 8, auto: false },
    // Fuzil automático (polícia/exército e agora também achado no chão).
    rifle:   { name: 'Fuzil',           gun: true, dmg: 34, cal: '5,56×45 mm', E: 1750, g: 3.6, cls: 'auto', cooldown: 0.1, spread: 0.055, range: 46, speed: 82, mag: 30, pellets: 1, auto: true, look: 'smg' },
    // Armas achadas no chão. `look` = qual arma do boneco é desenhada na mão (o revólver e a AK-47: os desenhos da folha de armas,
    // no atlas protagonista_armas).
    revolver: { name: 'Revólver',       gun: true, dmg: 30, cal: '.357 Magnum', E: 800, g: 10.2, cls: 'semi', cooldown: 0.55, spread: 0.03, range: 48, speed: 80, mag: 6, pellets: 1, auto: false },
    ak47:    { name: 'AK-47',           gun: true, dmg: 36, cal: '7,62×39 mm', E: 2050, g: 7.9, cls: 'auto', cooldown: 0.12, spread: 0.07, range: 46, speed: 80, mag: 30, pellets: 1, auto: true },
    knife:   { name: 'Faca',            melee: true, dmg: 24, range: 2.0, cooldown: 0.32, look: 'knife' },     // (na mão: o desenho da faca; golpe: a facada — Melee.stab)
    // Armas novas (desenho no atlas protagonista_armas). silenced: o tiro só é percebido bem de perto (não chama a polícia de longe).
    // rocket: dispara um foguete (combat/Rockets.js) — dmg = acerto direto (o helicóptero tem Config.heli.hp: um acerto derruba).
    // heavy: pesada — anda mais devagar com ela na mão e não dá para correr no talo (Player). spinUp: a minigun gira os canos antes
    // de atirar (s). reload: tempo de recarga (s; padrão 1,25).
    pistol_sil: { name: 'Pistola com silenciador', gun: true, dmg: 21, cal: '9×19 mm subsônica', E: 400, g: 9.5, cls: 'semi', cooldown: 0.34, spread: 0.03, range: 42, speed: 74, mag: 15, pellets: 1, auto: false, silenced: true },
    rpg:     { name: 'RPG',             gun: true, rocket: true, dmg: 520, cooldown: 0.9, spread: 0.02, range: 160, speed: 40, mag: 1, pellets: 1, auto: false, heavy: 0.9, reload: 2.2 },
    launcher: { name: 'Lança-foguetes', gun: true, rocket: true, dmg: 400, cooldown: 0.7, spread: 0.04, range: 200, speed: 20, mag: 4, pellets: 1, auto: false, heavy: 0.88, reload: 3.0 },
    minigun: { name: 'Minigun',         gun: true, dmg: 32, cal: '7,62×51 mm', E: 3500, g: 9.5, cls: 'minigun', cooldown: 0.05, spread: 0.08, range: 46, speed: 82, mag: 250, pellets: 1, auto: true, heavy: 0.84, spinUp: 0.5, reload: 3.4 },
    // Arremessáveis (combat/Throwables.js): contados em unidades (inventário: reserve). Segurar o botão = preparar (pino / acender) e
    // carregar a FORÇA com a linha tracejada mostrando onde cai; soltar = arremessar.
    grenade: { name: 'Granada',         throwable: true, look: 'none' },
    molotov: { name: 'Coquetel molotov', throwable: true, look: 'none' },
};

// Golpes corpo a corpo (jogador, pedestres que revidam, polícia com cassetete, traficantes de perto). Cada golpe é uma COLISÃO de
// verdade, casada com a animação: durante a janela em que o punho/pé/taco está estendido (t0..t1, em s desde o início do clipe),
// a cada quadro uma cápsula vai do peito de quem bate até a ponta do golpe (reach, m; raio w) e acerta quem o corpo (círculo de
// BODY_R) encostar nela — cada alvo leva um acerto por golpe, e só com linha de visada (não atravessa parede).
//   sweep  taco/cassetete: a ponta varre um arco de +sweep a −sweep rad (direita → esquerda) durante a janela (pega mais de um)
//   push   empurrão de quem apanha (m)           fall: força (m/s) do arremesso; ≥ Config.ragdoll.minPower derruba (Ragdoll)
//   shake  tremor de câmera quando o jogador acerta/apanha       car: fração do dano que a lataria leva (só o jogador bate em carro)
//   dur  duração do clipe (s; tools/asset_baker/generator/NpcGenAnims.js — docs/golpes.md)
//   v, me  velocidade no contato (m/s) e massa efetiva (kg) do golpe; y, at = altura e região; side/up = o arco (combat/Impact.js)
// `range` = alcance da mira assistida do jogador (vira para o alvo mais perto à frente ao começar o golpe).
const Melee = {
    punch: { v: 9, me: 3, y: 1.55, at: 'head', dmg: 9, t0: 0.17, t1: 0.27, dur: 0.6, reach: 1.15, w: 0.24, push: 0.35, fall: 0, shake: 0.12, car: 0.1, range: 1.9 },
    punchL: { v: 8, me: 2.2, y: 1.55, at: 'head', dmg: 8, t0: 0.12, t1: 0.22, dur: 0.46, reach: 1.1, w: 0.24, push: 0.3, fall: 0, shake: 0.1, car: 0.1, range: 1.9 },
    hook: { v: 10.5, me: 2.6, y: 1.55, at: 'head', side: -1, dmg: 11, t0: 0.17, t1: 0.28, dur: 0.62, reach: 1.1, w: 0.28, push: 0.45, fall: 0, shake: 0.18, car: 0.1, range: 1.9 },       // gancho: arco largo de lado
    uppercut: { v: 9, me: 2.8, y: 1.5, at: 'head', up: 0.9, dmg: 13, t0: 0.19, t1: 0.3, dur: 0.64, reach: 1.0, w: 0.24, push: 0.3, fall: 3.2, shake: 0.25, car: 0.1, range: 1.8 },  // cruzado de baixo p/ cima: levanta o queixo
    elbow: { v: 8, me: 4, y: 1.5, at: 'head', side: -0.8, dmg: 12, t0: 0.14, t1: 0.24, dur: 0.52, reach: 0.9, w: 0.26, push: 0.3, fall: 0, shake: 0.18, car: 0.1, range: 1.6 },       // cotovelada curta
    knee: { v: 7, me: 12, y: 1.05, at: 'belly', up: 0.4, dmg: 15, t0: 0.21, t1: 0.33, dur: 0.64, reach: 0.95, w: 0.3, push: 0.5, fall: 3.6, shake: 0.28, car: 0.3, range: 1.7 },      // joelhada no corpo
    roundhouse: { v: 14, me: 5.5, y: 1.3, at: 'chest', side: -0.9, dmg: 18, t0: 0.33, t1: 0.46, dur: 0.967, reach: 1.4, w: 0.3, push: 0.7, fall: 5.2, shake: 0.4, car: 0.5, range: 2.2 },  // chute giratório (fecha o combo)
    power: { v: 11, me: 4.5, y: 1.55, at: 'head', side: -0.3, dmg: 26, t0: 0.38, t1: 0.52, dur: 1.0, reach: 1.35, w: 0.26, push: 0.7, fall: 4.6, shake: 0.45, car: 0.3, range: 2.2 },      // SOCO FORTE (segurar o ataque): o corpo todo atrás do punho
    flykick: { v: 8, me: 35, y: 1.2, at: 'chest', dmg: 28, t0: 0.36, t1: 0.62, dur: 1.1, reach: 1.25, w: 0.32, push: 0.8, fall: 6.5, shake: 0.5, car: 0.8, range: 3.6 },      // VOADORA (correndo): v é a corrida de quem salta + a perna (Game._onAttack)
    kick: { v: 8.5, me: 11, y: 1.1, at: 'belly', dmg: 14, t0: 0.26, t1: 0.39, dur: 0.867, reach: 1.3, w: 0.3, push: 0.6, fall: 4.4, shake: 0.3, car: 0.5, range: 2.1 },
    swing: { v: 22, me: 1.1, y: 1.25, at: 'chest', side: -1, dmg: 34, t0: 0.17, t1: 0.38, dur: 0.6, reach: 1.7, w: 0.26, sweep: 1.15, push: 0.8, fall: 6.0, shake: 0.4, car: 1, multi: true, range: 2.4 },
    stab: { v: 7, me: 2.5, y: 1.1, at: 'belly', dmg: 24, t0: 0.12, t1: 0.32, dur: 0.45, reach: 1.3, w: 0.18, push: 0.25, fall: 0, shake: 0.2, car: 0.1, range: 1.9, cut: true },   // facada: corta (sangra)
    baton: { v: 20, me: 0.55, y: 1.3, at: 'chest', side: -0.8, dmg: 9, t0: 0.17, t1: 0.36, reach: 1.45, w: 0.26, sweep: 0.8, push: 0.45, fall: 0, shake: 0.25, car: 0.3, range: 2.0 },
};
const BODY_R = 0.32;          // raio do corpo de quem apanha (m)

class Combat {
    // A luta nova (Config.melee): avanço, trava, impacto e derrubada só quando faz sentido. `?luta=0` = a de antes.
    static get v2() {
        if (Combat._v2 !== undefined) return Combat._v2;
        const m = typeof location !== 'undefined' && location.search.match(/[?&]luta=([^&]*)/);
        return (Combat._v2 = m ? m[1] !== '0' : !!(Config.melee && Config.melee.v2));
    }

    constructor(scene, game) {
        this.game = game;
        Combat.cur = this;                                              // (Player.primary: tem alguém caído aos pés para chutar?)
        if (typeof Ragdoll !== 'undefined') Ragdoll.carAt = (x, z, r) => this._carAt(x, z, r);      // (o corpo arremessado bate nos carros)
        this.MAXB = 72;                 // (a minigun põe ~20 balas por segundo no ar)
        this.MAXS = 96;
        // Rastro de cada bala = 3 quads (cabeça, meio, cauda); faíscas = 1 quad cada.
        this.glow = new GlowBatch(scene, this.MAXB * 3 + this.MAXS, 'combatGlow', 'glow');
        for (let i = 0; i < this.MAXB * 3 + this.MAXS; i++) this.glow.alloc();

        this.bullets = [];
        for (let i = 0; i < this.MAXB; i++) this.bullets.push({ on: false });
        this.sparks = [];
        for (let i = 0; i < this.MAXS; i++) this.sparks.push({ on: false });
        this._targets = [];
        this.shots = { player: 0, police: 0, gang: 0, npc: 0 };      // contadores (HUD/testes)
    }

    // --------------------------------------------------------------- disparo
    // shooter: { x, z, angle, owner: 'player'|'police'|'gang'|'npc', ref, aim3?, at? }
    // BALAS EM 3D: a bala sai da altura da arma de quem atira (no chão, num viaduto, no alto de um telhado, no helicóptero) e voa em
    // linha reta até o ponto mirado — para cima, para baixo, em qualquer direção:
    //   aim3 {x, y, z}  ponto do mundo (altura de verdade, com o relevo) — a mira do jogador (Aim.point3);
    //   at              um alvo (pessoa, carro, helicóptero): a bala vai ao peito/corpo dele;
    //   nenhum          quem está na linha do tiro (±0,12 rad, no alcance) é o alvo da altura; ninguém: segue reta na altura do peito.
    fire(shooter, weaponKey) {
        const W = Weapons[weaponKey];
        const n = W.pellets || 1;
        if (W.rocket) return this._fireRocket(shooter, weaponKey);
        let mx, mz;
        const air = Combat.airborne(shooter.ref);
        const tip = air ? null : Combat.muzzleOffset(W.look || weaponKey, shooter.angle, shooter.ref && shooter.ref.actor);
        if (tip && MapGeo.hasLineOfSight(shooter.x, shooter.z, shooter.x + tip[0], shooter.z + tip[1])) { mx = shooter.x + tip[0]; mz = shooter.z + tip[1]; }
        else {                                                                      // (helicóptero, ou a ponta do cano do desenho do outro lado de uma parede)
            const muzzle = air ? 1.15 : 1.15 * (Config.art.charScale || 1);
            mx = shooter.x + Math.sin(shooter.angle) * muzzle; mz = shooter.z + Math.cos(shooter.angle) * muzzle;
        }
        // altura da boca do cano (absoluta): o chão dali + o piso de quem atira + a altura da arma (no helicóptero, a porta: um pouco abaixo do corpo)
        const my = Combat.groundOf(shooter.ref, shooter.x, shooter.z) + Combat.levelOf(shooter.ref) + (air ? -0.5 : Combat.GUN_Y * (shooter.ref && shooter.ref.crouched ? 0.7 : 1));
        // para onde: a inclinação (m de altura por m andado no plano) até o ponto mirado
        let aim = shooter.aim3 || null;
        if (!aim) { const t = shooter.at || this._autoAt(shooter, mx, mz, W.range); if (t) aim = Combat.chestOf(t); }
        let slope = 0, follow = !aim;                                              // follow: sem alvo, a bala acompanha o relevo na altura do peito
        if (aim) { const dh = Math.max(0.5, Math.hypot(aim.x - mx, aim.z - mz)); slope = (aim.y - my) / dh; }
        for (let k = 0; k < n; k++) {
            const b = this.bullets.find((q) => !q.on);
            if (!b) break;
            // Espalhamento: soma de 2 uniformes ≈ sino (mais tiros no centro) — no plano e na altura.
            const sm = W.spread * (shooter.spreadMul || 1);
            const a = shooter.angle + (Math.random() + Math.random() - 1) * sm;
            const pitch = Math.atan(slope) + (Math.random() + Math.random() - 1) * sm * 0.7;
            const sp = W.speed * (0.95 + Math.random() * 0.1), ch = Math.cos(pitch);
            b.on = true; b.owner = shooter.owner; b.ref = shooter.ref;
            b.x = mx; b.z = mz; b.px = mx; b.pz = mz; b.y = my; b.py = my;
            b.follow = follow; b.rel = my - Combat.ground(mx, mz);
            b.vx = Math.sin(a) * sp * ch; b.vz = Math.cos(a) * sp * ch; b.vy = follow ? 0 : Math.sin(pitch) * sp;
            b.dmg = W.dmg * (shooter.dmgMul || 1); b.left = W.range; b.p = Impact.bullet(W);      // (p: o momento, N·s)
            const l3 = Math.hypot(b.vx, b.vy, b.vz) || 1;
            b.dirx = b.vx / l3; b.diry = b.vy / l3; b.dirz = b.vz / l3;
            b.trav = 0;                                                                  // (comprimento do traçante: cresce até o máximo)
        }
        this.shots[shooter.owner]++;
        AudioFX.shot(weaponKey, shooter.x, shooter.z);
        if (typeof SparkFx !== 'undefined') {                               // fogo na boca do cano (+ faíscas e fumaça) e a cápsula ejetada
            const gy = my - Combat.ground(mx, mz), M = SparkFx.MUZZLE[weaponKey] || SparkFx.MUZZLE.pistol;
            SparkFx.muzzle(this.game, mx, mz, shooter.angle, weaponKey, gy, slope);
            if (M[0] > 0.6) this.spark(mx + Math.sin(shooter.angle) * 0.15, gy + slope * 0.15, mz + Math.cos(shooter.angle) * 0.15, [1, 0.62, 0.3], 0.05, 0.35 + M[0] * 0.35);      // o clarão redondo (de frente para a câmera)
            if (!air) SparkFx.casing(shooter.x, shooter.z, shooter.angle, weaponKey);
        }
        return n;
    }

    // ------------------------------------------------------------------ alturas (balas 3D)
    static get GUN_Y() { return 1.3; }                                      // a arma na mão, acima do piso de quem atira
    static ground(x, z) { return typeof Relief !== 'undefined' ? Relief.at(x, z) : 0; }
    // O chão de `ref` em (x, z): embaixo de uma ponte (nadando, de barco) é a água, não o tabuleiro; dentro d'água, onde estão os pés.
    static groundOf(ref, x, z) {
        const sunk = Combat.sunkOf(ref);
        if (sunk) return -sunk;
        const under = ref && (ref.underBridge || (ref.isBoat && RoadPlan.onBridge(x, z)));
        return typeof Relief === 'undefined' ? 0 : under ? Relief.ground(x, z) : Relief.at(x, z);
    }
    // Quanto do corpo (m) está abaixo da superfície: vadeando, até o fundo; nadando, só a cabeça e os ombros ficam de fora.
    static sunkOf(ref) {
        const A = ref && ref.aqua;
        return !A || !A.contact.inWater ? 0 : A.swimming ? Config.water.swim.stand - A.surfaceY : -A.contact.groundY;
    }
    static airborne(ref) { return !!(ref && ((typeof Helicopter !== 'undefined' && ref instanceof Helicopter) || (typeof Chopper !== 'undefined' && ref instanceof Chopper) || (typeof Plane !== 'undefined' && ref instanceof Plane))); }
    // Piso (m acima do chão dali) de quem/que `ref` é: helicóptero/avião = a altitude; carro = o viaduto/a ponte; pessoa = os pés no
    // desenho (pulo, viaduto, telhado, embaixo da ponte).
    static levelOf(ref) {
        if (!ref) return 0;
        if (Combat.airborne(ref)) return ref.alt || 0;
        if (ref.elev !== undefined) return ref.elev || 0;                      // (veículos)
        const m = ref.actor && ref.actor.mesh;
        return m ? m.position.y - 0.5 : 0;
    }
    // Faixa de altura (absoluta) que a bala pega em `ref` do tipo `kind` (Combat._collectTargets): [baixo, cima] em out.
    static spanOf(ref, kind, out) {
        const p = ref.position, g = Combat.groundOf(ref, p.x, p.z) + Combat.levelOf(ref);
        if (kind === 'heli' || kind === 'chopper') { out[0] = g - 1.7; out[1] = g + 1.5; }
        else if (kind === 'car') { out[0] = g; out[1] = g + (ref.isBoat ? 1.3 : 1.65); }
        else {
            const h = Combat.lying(ref) ? 0.6 : (ref.crouched || (ref.actor && ref.actor.crouched)) ? 1.25 : 1.85;
            out[0] = g - 0.05; out[1] = g + h;
        }
        return out;
    }
    // Deitado no chão: deslizando/parado no ragdoll (Posture.prone) ou caído e vivo (NPC.downed — apagado, agonizando).
    static lying(ref) { return !!(ref && (ref.downed || (typeof Posture !== 'undefined' && Posture.prone(ref)))); }
    // O ponto que se mira em `ref`: o peito da pessoa, o meio do carro/helicóptero — {x, y (absoluta), z}.
    static chestOf(ref) {
        const kind = Combat.airborne(ref) ? 'heli' : ref.elev !== undefined ? 'car' : 'person', s = Combat.spanOf(ref, kind, Combat._s2 || (Combat._s2 = [0, 0]));
        return { x: ref.position.x, y: kind === 'person' ? s[0] + (s[1] - s[0]) * 0.68 : (s[0] + s[1]) / 2, z: ref.position.z };
    }
    // Alvo de quem atira sem dizer em quem (IA, tiro do quadril): o mais perto na linha do tiro (±0,12 rad e até o alcance da arma).
    _autoAt(sh, mx, mz, range) {
        let best = null, bd = range;
        for (const t of this._targets) {
            if (t.ref === sh.ref || !this._canHit(sh.owner, sh.ref, t) || !t.ref.position) continue;
            const dx = t.ref.position.x - mx, dz = t.ref.position.z - mz, d = Math.hypot(dx, dz);
            if (d >= bd || d < 0.3) continue;
            let da = Math.atan2(dx, dz) - sh.angle;
            while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
            if (Math.abs(da) * d > Math.max(1.2, t.r * 1.5) && Math.abs(da) > 0.12) continue;
            best = t.ref; bd = d;
        }
        return best;
    }
    // A bala de `owner`/`ref` pode pegar no alvo t? (sem fogo amigo, facções)
    _canHit(owner, ref, t) {
        if (owner === 'gang' && t.kind === 'gang' && (ref && ref.faction || 'cv') === (t.ref.faction || 'cv')) return false;      // (facção rival: C.V × C.P.C trocam tiro)
        if (owner === 'police' && (t.kind === 'officer' || t.kind === 'heli' || (t.kind === 'car' && t.ref.role))) return false;   // sem fogo amigo
        if (owner === 'player' && t.kind === 'player') return false;
        return true;
    }

    // Foguete (RPG / lança-foguetes): sai da boca do tubo no desenho, com o estrondo e o clarão; o voo é do Rockets.
    _fireRocket(shooter, key) {
        const tip = Combat.muzzleOffset(key, shooter.angle, shooter.ref && shooter.ref.actor);
        let mx = shooter.x + Math.sin(shooter.angle) * 1.3, mz = shooter.z + Math.cos(shooter.angle) * 1.3;
        if (tip && MapGeo.hasLineOfSight(shooter.x, shooter.z, shooter.x + tip[0], shooter.z + tip[1])) { mx = shooter.x + tip[0]; mz = shooter.z + tip[1]; }
        if (!Rockets.fire(shooter, key, mx, mz)) return 0;
        this.shots[shooter.owner]++;
        AudioFX.shot(key, shooter.x, shooter.z);
        if (typeof SparkFx !== 'undefined') SparkFx.muzzle(this.game, mx, mz, shooter.angle, key, 1.45);
        return 1;
    }

    // Ponta do cano NO DESENHO de quem atira (personagens 2,5D): [leste, norte] em metros a partir dos pés. Sai do gerador (o clarão
    // do quadro de tiro do clipe `shoot`, projetado como o atlas é desenhado: câmera a 56°, a altura vira "para cima" na tela), então
    // o fogo, o traçante e a bala saem de onde a arma aparece. Direção: a que o sprite de `actor` desenha para `angle` — a mais perto
    // das do clipe dele (16; 8 nos atlas antigos e no perfil leve), relativa à câmera bússola —; sem ator (ou boneco antigo, que gira
    // no ângulo exato), o próprio ângulo. null = sem arma desenhada (ou sem o gerador): quem chamou usa o ponto padrão à frente do corpo.
    static muzzleOffset(look, angle, actor = null) {
        const T = Combat._muzzle || (Combat._muzzle = {});
        if (!(look in T)) {
            T[look] = null;
            try {
                if (look && look !== 'none' && look !== 'bat' && typeof NpcArt !== 'undefined' && NpcArt.available()) T[look] = NpcData.muzzle(look);      // (medida no build: bake.cjs)
            } catch (e) { console.warn('[COMBATE] ponta do cano de ' + look + ':', e); T[look] = null; }
        }
        const M = T[look];
        if (!M) return null;
        // (people in 3D: the tip of the barrel turns with the body. The projection below is of the 2.5D drawing, where the height of the gun
        // counted as metres towards the top of the screen: who fired across the view missed by 0.8 m, with the flash off the gun)
        if (typeof Char3D !== 'undefined' && Char3D.on) { const s = Math.sin(angle), c = Math.cos(angle), p = M.p; return [c * p[0] + s * p[1], c * p[1] - s * p[0]]; }
        const c = typeof SpriteActor !== 'undefined' && actor instanceof SpriteActor ? actor.clip : null, npc = !!(c && c.npc);
        const yaw = npc ? SpriteActor.viewYaw() : 0;
        let a = angle - yaw;                                                     // (2,5D: a direção desenhada é relativa à tela)
        if (npc) {
            const D = c.dirs || 8, S = D > 8 && NpcArt.lite ? 2 : 1, st = (Math.PI * 2) / D;
            let d = Math.round(a / (st * S)) * S;
            // a histerese do SpriteActor segura a direção desenhada até 0,68 passo além da fronteira: rumo perto dela, vale a desenhada
            // (o fogo sai de onde a arma APARECE, não da direção vizinha)
            if (actor.dir >= 0 && actor._dirD === D) { let e = a / st - actor.dir; e -= Math.round(e / D) * D; if (Math.abs(e) <= 0.68 * S) d = actor.dir; }
            a = d * st;
        }
        // desenho girado −a (0 = norte, sentido horário; a direção d do atlas = −360°/D·d), projetado na tela; a tela → o mundo
        const s = Math.sin(-a), co = Math.cos(-a), p = M.p, R = M.R, qx = co * p[0] - s * p[1], qy = s * p[0] + co * p[1];
        const sx = qx * R[0] + qy * R[1] + p[2] * R[2], sy = qx * R[3] + qy * R[4] + p[2] * R[5];
        if (!yaw) return [sx, sy];
        const cy = Math.cos(yaw), sy0 = Math.sin(yaw);                          // (câmera girada: o "para cima" da tela aponta para o rumo yaw)
        return [sx * cy + sy * sy0, -sx * sy0 + sy * cy];
    }

    // Ângulo para acertar `t` saindo de (x, z) com a bala a `speed` m/s: mira onde ele VAI estar quando ela chegar (velocidade
    // estimada em _trackVel). Sem isso quem foge correndo (todo mundo, depois do 1º tiro) era errado por mais que o corpo dele.
    leadAngle(x, z, t, speed = 0) {
        const p = t.position, vx = t._tvx || 0, vz = t._tvz || 0;
        let ax = p.x, az = p.z;
        if (speed > 0 && (vx || vz)) {
            for (let k = 0; k < 2; k++) {
                const tt = Math.min(1.2, hypot(ax - x, az - z) / speed);
                ax = p.x + vx * tt; az = p.z + vz * tt;
            }
        }
        return Math.atan2(ax - x, az - z);
    }

    // Velocidade (suavizada) de cada alvo vivo, pela diferença de posição entre quadros: a mira assistida adianta o tiro com ela.
    // Saltos grandes (reciclado para longe, teletransporte) não contam.
    _trackVel(T, dt) {
        if (dt <= 0) return;
        const k = 1 - Math.exp(-12 * dt);
        for (const e of T) {
            if (e.kind === 'car' || e.kind === 'chopper') continue;
            const r = e.ref, p = r.position;
            if (r._tpx === undefined) { r._tpx = p.x; r._tpz = p.z; r._tvx = 0; r._tvz = 0; continue; }
            const vx = (p.x - r._tpx) / dt, vz = (p.z - r._tpz) / dt;
            r._tpx = p.x; r._tpz = p.z;
            if (vx * vx + vz * vz > 1600) { r._tvx = 0; r._tvz = 0; continue; }
            r._tvx += (vx - r._tvx) * k; r._tvz += (vz - r._tvz) * k;
        }
    }

    // ---------------------------------------------------------- corpo a corpo
    // Quem pode levar um golpe de `source`: o jogador bate em todo mundo (pedestres, polícia, traficantes, olheiros); os outros só
    // no jogador (a pé e de pé).
    // kind: o golpe — o CHUTE também pega quem está CAÍDO E VIVO (apagado, agonizando: NPC.downed), com o empurrão físico (NPC.hitDown).
    _meleeTargets(source, out = [], kind = null) {
        out.length = 0;
        const g = this.game, pl = g.player, ok = (t) => t.alive && !t.rag && !(t._ifr > 0) && (!t.actor || t.actor.visible !== false) && (!pl || Vehicle.sameLevel(t, pl));
        if (source !== 'player') {
            const p = g.player;
            if (p && p.alive && g.mode === 'player' && !p.rag && !(p._ifr > 0) && !p.invulnerable && !g.hiding && !p.dodging) out.push(p);
            return out;
        }
        if (g.npcManager) for (const n of g.npcManager.npcs) if (ok(n) || (Combat.FLOOR[kind] && Combat._kickable(n, pl))) out.push(n);
        if (g.policeManager) for (const o of g.policeManager.officers) if (ok(o)) out.push(o);
        if (g.gangs) for (const o of g.gangs.members) if (ok(o) && !out.includes(o)) out.push(o);
        if (g.watch && g.watch.lookouts) for (const o of g.watch.lookouts) if (o.alive && o.actor && !o.rag) out.push(o);
        if (g.casualties) for (const c of g.casualties) if (c.alive && !c.rag && (!pl || Vehicle.sameLevel(c, pl))) out.push(c);
        if (typeof Bystanders !== 'undefined') for (const b of Bystanders.live()) if (b.alive && (!pl || Vehicle.sameLevel(b, pl))) out.push(b);
        return out;
    }

    // Caído e vivo, à mostra, no mesmo nível: dá para chutar.
    static _kickable(n, pl) { return !!(n.downed && !n.rag && !n._carried && n.actor && n.actor.mesh && n.actor.mesh.isEnabled() && (!pl || Vehicle.sameLevel(n, pl))); }

    // Alguém CAÍDO E VIVO aos pés (até `range` m, ±60° à frente) e ninguém de pé mais perto: o golpe de mãos vira o chute no chão
    // (Player.primary). null se não.
    downedAhead(x, z, heading, range = 1.9) {
        const g = this.game, pl = g.player;
        if (!g.npcManager) return null;
        let best = null, bd = range;
        const near = (t) => {
            const dx = t.position.x - x, dz = t.position.z - z, d = hypot(dx, dz);
            if (d > bd || d < 0.05) return false;
            let da = Math.atan2(dx, dz) - heading; da = Math.atan2(Math.sin(da), Math.cos(da));
            return Math.abs(da) < 1.05 ? d : false;
        };
        for (const n of g.npcManager.npcs) {
            if (!Combat._kickable(n, pl)) continue;
            const d = near(n); if (d !== false) { bd = d; best = n; }
        }
        if (!best) return null;
        for (const t of this._meleeTargets('player', this._mt2 || (this._mt2 = []))) if (near(t) !== false) return null;      // (alguém de pé mais perto: o combo de sempre)
        return best;
    }

    // Alvo para a mira assistida do golpe: o mais perto dentro de `range` e ±55° à frente (e à vista). null se ninguém.
    // extra: m a mais de alcance (o AVANÇO da luta nova: o cone abre para ±70°).
    meleeAim(x, z, heading, kind, source = 'player', extra = 0) {
        const M = Melee[kind];
        if (!M) return null;
        let best = null, bs = Infinity;
        const cone = extra > 0 ? 1.22 : 0.96;
        for (const t of this._meleeTargets(source, this._mt || (this._mt = []), kind)) {
            const dx = t.position.x - x, dz = t.position.z - z, d = hypot(dx, dz);
            if (d > M.range + extra || d < 0.05) continue;
            let da = Math.atan2(dx, dz) - heading;
            da = Math.atan2(Math.sin(da), Math.cos(da));
            if (Math.abs(da) > cone) continue;
            if (!MapGeo.hasLineOfSight(x, z, t.position.x, t.position.z)) continue;
            const s = d + Math.abs(da) * 1.2;
            if (s < bs) { bs = s; best = t; }
        }
        return best;
    }

    // Começa um golpe. who = { position (vivo), heading(): rad, ok(): ainda pode bater (não apanhou/caiu) } ;
    // opts: { source: 'player'|'npc'|'police'|'gang', dmgMul, kind (Melee), onHit(alvo, golpe), ref (quem bate: não se acerta),
    //         foe (só ele pode levar o golpe: briga entre pedestres, de rua ou de trânsito — sem isso, quem não é o jogador só acerta o jogador) }.
    // A colisão é testada em update() durante a janela do golpe. Retorna o golpe (ou null).
    strike(who, kind, opts = {}) {
        const M = Melee[kind];
        if (!M) return null;
        const s = { who, kind, M, t: opts.t || 0, hit: new Set(), source: opts.source || 'player', dmgMul: opts.dmgMul || 1, onHit: opts.onHit || null, ref: opts.ref || who, foe: opts.foe || null, carHit: false, counter: !!opts.counter };
        (this.strikes || (this.strikes = [])).push(s);
        return s;
    }

    _updateStrikes(dt) {
        const L = this.strikes;
        if (!L || !L.length) return;
        for (let i = L.length - 1; i >= 0; i--) {
            const s = L[i], M = s.M;
            s.t += dt;
            if (s.who.ok && !s.who.ok()) { L.splice(i, 1); continue; }          // quem bate apanhou/caiu: o golpe some
            if (s.t >= M.t0) this._strikeTest(s);
            if (s.t >= M.t1) L.splice(i, 1);
        }
    }

    // MARCA DE BALA (world/BulletHoles.js) onde o tiro parou: a face da caixa do obstáculo por onde a bala entrou (a que ela cruzou
    // vindo de trás) — o ponto exato na face e a altura nela; sem obstáculo, no chão. (O pó, as lascas e a faísca: SparkFx.hit.)
    _mark(b, o, x, y, z, gr, kind = 0, scale = 1) {
        if (typeof BulletHoles === 'undefined') return;
        if (!o) { BulletHoles.ground(x, gr, z, kind, scale); return; }
        const dx = b.dirx, dz = b.dirz;
        // a face de entrada: o plano (x = x0/x1 ou z = z0/z1) que o raio, voltando do ponto, cruza primeiro
        let best = Infinity, nx = 0, nz = 0;
        const tryX = (px, sgn) => { if (Math.abs(dx) < 1e-6) return; const t = (x - px) / dx; if (t >= -0.01 && t < best) { const zz = z - dz * t; if (zz >= o.z0 - 0.01 && zz <= o.z1 + 0.01) { best = t; nx = sgn; nz = 0; } } };
        const tryZ = (pz, sgn) => { if (Math.abs(dz) < 1e-6) return; const t = (z - pz) / dz; if (t >= -0.01 && t < best) { const xx = x - dx * t; if (xx >= o.x0 - 0.01 && xx <= o.x1 + 0.01) { best = t; nx = 0; nz = sgn; } } };
        if (dx > 0) tryX(o.x0, -1); else tryX(o.x1, 1);
        if (dz > 0) tryZ(o.z0, -1); else tryZ(o.z1, 1);
        if (!Number.isFinite(best)) return;
        const hx = x - dx * best, hz = z - dz * best, hy = gr + Math.max(0.15, Math.min(o.h - 0.1, y + (b.diry || 0) * best * -1));
        BulletHoles.wall(hx, hy, hz, nx, nz, kind, scale);
        if (!kind) { this._hx = hx; this._hy = hy - gr; this._hz = hz; this._nx = nx; this._nz = nz; }      // (o impacto do tiro sai daqui: SparkFx.hit)
    }

    // SANGUE NO PONTO DO IMPACTO: o tiro que pega num corpo espirra sangue para trás (a bala segue no sentido do tiro): a primeira parede
    // (ou o chão) até ~4,5 m atrás do alvo leva a mancha, com escorrido; e uma mancha menor no chão ali onde ele foi atingido.
    _bloodBehind(b, hx, hy, hz) {
        if (typeof BulletHoles === 'undefined') return;
        const gr0 = Combat.ground(hx, hz), dx = b.dirx, dz = b.dirz, big = Math.min(1.6, 0.7 + b.dmg * 0.012);
        BulletHoles.ground(hx + dx * 0.25, gr0, hz + dz * 0.25, 1, 0.6 * big);
        for (let d = 0.5; d <= 4.5; d += 0.4) {
            const x = hx + dx * d, z = hz + dz * d, gr = Combat.ground(x, z);
            for (const o of CityGrid.obstaclesNear(x, z)) {
                if (o.h > 0.9 && !o.cliff && x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && gr + hy < gr + o.h) {
                    const fake = { dirx: dx, dirz: dz, diry: 0 };
                    this._mark(fake, o, x, Math.max(0.4, hy), z, gr, 1, big);
                    return;
                }
            }
        }
        BulletHoles.ground(hx + dx * (1.2 + Math.random()), gr0, hz + dz * (1.2 + Math.random()), 1, 0.9 * big);       // (nada atrás: respingo no chão)
    }

    // Um quadro da janela do golpe: cápsula do peito até a ponta contra o corpo de cada alvo.
    _strikeTest(s) {
        const M = s.M, P = s.who.position, h = s.who.heading();
        const u = Math.min(1, Math.max(0, (s.t - M.t0) / Math.max(0.01, M.t1 - M.t0)));
        const a = M.sweep ? h + M.sweep * (1 - 2 * u) : h;                     // taco: varre da direita para a esquerda
        const reach = M.sweep ? M.reach : M.reach * (0.75 + 0.25 * Math.min(1, u * 2.5));      // soco/chute: o punho vai à frente
        const ax = P.x + Math.sin(h) * 0.15, az = P.z + Math.cos(h) * 0.15;
        const bx = P.x + Math.sin(a) * reach, bz = P.z + Math.cos(a) * reach;
        const sx = bx - ax, sz = bz - az, sl2 = sx * sx + sz * sz || 1e-6, R = M.w + BODY_R;
        let landed = false;
        // ESQUIVA PERFEITA: o golpe de alguém passou por dentro do jogador ROLANDO (sem o rolamento, teria pegado) — Game.onPerfectDodge.
        const pl = this.game.player;
        if (s.source !== 'player' && !s.dodged && (!s.foe || s.foe === pl) && pl && pl.dodging && this.game.mode === 'player') {
            const q = pl.position, k = Math.max(0, Math.min(1, ((q.x - ax) * sx + (q.z - az) * sz) / sl2));
            if ((q.x - ax - sx * k) ** 2 + (q.z - az - sz * k) ** 2 <= R * R) { s.dodged = true; if (this.game.onPerfectDodge) this.game.onPerfectDodge(s); }
        }
        for (const t of this._strikeTargets(s)) {
            if (t === s.ref || s.hit.has(t)) continue;
            if (!M.multi && s.hit.size) break;
            const p = t.position, k = Math.max(0, Math.min(1, ((p.x - ax) * sx + (p.z - az) * sz) / sl2));
            const cx = ax + sx * k, cz = az + sz * k;
            if ((p.x - cx) ** 2 + (p.z - cz) ** 2 > R * R) continue;
            if (!MapGeo.hasLineOfSight(P.x, P.z, p.x, p.z)) continue;
            s.hit.add(t);
            landed = true;
            this._land(s, t, cx, cz);
        }
        // Só o jogador acerta carro (lataria amassa com chute e taco; soco só faz barulho) — se não pegou ninguém.
        if (!landed && !s.hit.size && !s.carHit && s.source === 'player' && u > 0.4) {
            const car = this._carAt(bx, bz, M.w);
            if (car) {
                s.carHit = true;
                if (M.car > 0.2 && car.takeDamage) car.takeDamage(M.dmg * M.car * s.dmgMul * (Config.crash.bulletMul || 1), 'player', 'melee');
                this.spark(bx, 1.0, bz, [1, 0.9, 0.5]);
                AudioFX.hit(bx, bz);
                if (M.car > 0.2 && this.game.camera) this.game.camera.shake(M.shake * 0.6);
                if (s.onHit) s.onHit(car, s);
            }
        }
    }

    // Quem o golpe `s` pode acertar: o adversário dele (foe: um pedestre — ou o jogador, nas condições de sempre) ou, sem foe, os de
    // _meleeTargets.
    _strikeTargets(s) {
        const out = this._mt || (this._mt = []), f = s.foe;
        if (!f || f === this.game.player) return this._meleeTargets(s.source, out, s.kind);
        out.length = 0;
        if (f.alive && !f.rag && f.position && (!f.actor || f.actor.visible !== false)) out.push(f);
        return out;
    }

    // Acertou `t` (ponto de contato cx, cz): dano, empurrão, queda (com força) e efeitos.
    _land(s, t, cx, cz) {
        const M = s.M, P = s.who.position, g = this.game;
        let dx = t.position.x - P.x, dz = t.position.z - P.z;
        const l = hypot(dx, dz) || 1; dx /= l; dz /= l;
        let dmg = M.dmg * s.dmgMul;
        let fall = M.fall >= Config.ragdoll.minPower ? { dx, dz, power: M.fall * (0.9 + Math.random() * 0.2) } : null;
        // POSTURA (Posture, só em quem está brigando): golpe no atordoado dói mais e, pesado, o derruba; equilíbrio zerado por golpe pesado
        // = ARREMESSADO (pode ir prensar numa parede); por golpe leve = atordoado (FightState.onHurt lê t._postHit)
        if (s.counter) dmg *= Config.melee.perfectDodge.dmg;                    // contra-ataque depois da esquiva perfeita
        const PH = t !== g.player && typeof Posture !== 'undefined' ? Posture.hit(t, s.kind, s.counter) : null, PC = Config.posture;
        if (PH) {
            if (PH.stunned) dmg *= PC.stunDmg;
            if (PH.heavy && (PH.broken || PH.stunned)) fall = { dx, dz, power: PC.knock * (0.9 + Math.random() * 0.25), by: s.source };
            t._postHit = PH;
        }
        // o MOMENTO do golpe (combat/Impact.js: massa × velocidade contra a região atingida): no corpo físico, se cai; em pé, o corpo
        // balança com a velocidade angular que ele dá (Flinch.stagger) e a região atingida leva o tranco
        const h = s.who.heading(), lying = Combat.lying(t), B = Impact.strikeAt(M, Math.sin(h), Math.cos(h), t.position, Combat.groundOf(t, t.position.x, t.position.z) + Combat.levelOf(t) - (lying ? M.y - 0.2 : 0), Math.min(2.5, s.dmgMul));
        const Jh = hypot(B.J.x, B.J.z);
        if (fall) { fall.imp = B; fall.vel = { x: 0, z: 0 }; }
        t._blow = B;
        if (typeof Flinch !== 'undefined' && !lying) {
            const ball = { dx: B.J.x, dz: B.J.z, kind: s.kind };
            Flinch.hit(t, Object.assign({ power: 0.3 + Jh / 90 }, ball));
            Flinch.stagger(t, Object.assign({ omega: Impact.omega(Jh, M.y) }, ball));
        }
        if (t === g.player) {
            // (luta nova: o chute de um pedestre não derruba o jogador à toa — só com a vida baixa; taco e cassetete, como sempre)
            const C = Config.melee, keep = !Combat.v2 || !M.fall || M.dmg >= 20 || s.kind === 'baton' || t.hp - dmg < t.maxHp * C.npcKnockHp;
            t.meleeHit(dmg, dx, dz, keep ? M : (this._soft || (this._soft = {}))[s.kind] || (this._soft[s.kind] = Object.assign({}, M, { fall: 0, push: M.push * 1.5 })));
        }
        else {
            t.takeDamage(dmg, { x: P.x, z: P.z }, s.source, fall, s.kind);          // (o golpe: quem revida, revida com quê — Temper)
            if (t.alive && !t.rag) this.shove(t, dx * M.push, dz * M.push);
        }
        if (typeof Blood !== 'undefined' && M.cut) {                          // faca: corte — espirra e sangra (machucado, como um tiro)
            Blood.hit(t.position.x, t.position.z, dx, dz, dmg * 0.8, t);
            Blood.wound(t, dmg * 0.8, false);
            Blood.cond(t, 2);
        } else if (typeof Blood !== 'undefined') {
            Blood.beat(t, dmg);                                               // camada ESPANCADO do sprite (hematomas, nariz sangrando)
            if (M.dmg >= 20) {                                                // taco: abre o supercílio — pinga no chão (soco e chute não)
                Blood.hit(t.position.x, t.position.z, dx, dz, dmg * 0.5, t);
                Blood.wound(t, dmg * 0.4, false);
            }
        }
        t._blow = null;
        AudioFX.thud(t.position.x, t.position.z);
        if ((s.source === 'player' || t === g.player) && g.camera) g.camera.shake(M.shake * (PH && (PH.broken || PH.counter) ? 1.6 : 1), dx, dz);      // (tremor na direção do golpe)
        if (PH && PH.broken && typeof Bubbles !== 'undefined') Bubbles.say(t, PH.heavy ? 'Ugh!' : 'Tô tonto…', { ms: 900, key: 'post' });
        if (s.onHit) s.onHit(t, s);
    }

    // Empurra um pedestre/policial (agente da multidão) — fica no chão andável, não atravessa parede.
    shove(t, dx, dz) {
        if (!dx && !dz) return;
        const p = t.position, to = new BABYLON.Vector3(p.x + dx, p.y, p.z + dz);
        if (!MapGeo.hasLineOfSight(p.x, p.z, to.x, to.z)) return;
        if (t.nav && t.index >= 0) {
            const q = t.nav.closestPoint(to);
            if (hypot(q.x - to.x, q.z - to.z) < 0.4) t.nav.crowd.agentTeleport(t.index, q);
        } else { p.x = to.x; p.z = to.z; }                                 // (sem navegação: Casualty, o próprio corpo)
    }

    // Carro (ou moto/bicicleta) cuja lataria contém o ponto (x, z), com folga r.
    _carAt(x, z, r) {
        const g = this.game, list = [];
        if (g.vehicleManager) list.push(...g.vehicleManager.vehicles);
        if (g.policeManager) list.push(...g.policeManager.cars);
        for (const c of list) {
            if (!c.body || c.wrecked && c.isBike) continue;
            const p = c.position, f = c.body.getDirection(BABYLON.Axis.Z), fl = hypot(f.x, f.z) || 1, fx = f.x / fl, fz = f.z / fl;
            const dx = x - p.x, dz = z - p.z;
            if (Math.abs(dx * fx + dz * fz) <= (c.halfLen || 2) + r && Math.abs(dx * fz - dz * fx) <= (c.halfW || 1) + r) return c;
        }
        return null;
    }

    // Bala que acertou um carro: por onde ela ENTROU no casco (o raio da bala contra o retângulo do carro). Pela frente → para-brisa;
    // por trás → vidro traseiro; pelo lado, na altura da cabine → a janela daquela porta (70%; o resto pega na porta). Vidro inteiro:
    // ESPATIFA (cacos e som; o carro 3D mostra o buraco). Quem DIRIGE só se machuca pelo LADO DO MOTORISTA (esquerda: o para-brisa do
    // lado dele, a janela ou a porta da frente) — o jogador leva o dano normal; o motorista NPC (trânsito ou viatura) vai perdendo vida
    // (Config.crash.driverHp) e, zerada, morre ao volante: o carro para e a buzina dispara (TrafficCar.killDriver).
    // MOTO/BICICLETA COM PILOTO do trânsito (entregador, ciclista): a bala acima do banco pega QUEM PILOTA — ele cai da moto (Casualty, que
    // leva o tiro como um pedestre: foge ou morre) e a moto, andando, tomba. → a Casualty, ou null (a bala é da lataria).
    _riderShot(bike, b, hy) {
        if (!bike.isBike || bike.riderVariant == null || bike.controlled || hy < 0.55) return null;
        const C = this.game.casualties, n = C ? C.length : 0, l = hypot(b.dirx, b.dirz) || 1;
        if (!C || !bike.throwRider(b.dirx / l, b.dirz / l, 3, 'shot') || C.length === n) return null;
        if (Math.abs(bike.forwardSpeed || 0) > 4) bike.fall();
        return C[C.length - 1];
    }

    _carShot(car, b) {
        if (!car.position || car.isBike || car.isBoat || car.wrecked || !CarDoors) return;
        if (car.spec && car.spec.armored) return;                              // blindado: vidro à prova de bala, ninguém lá dentro se machuca
        const D = typeof DoorSheet !== 'undefined' && car.spec && DoorSheet.SPEC[car.spec.id];
        const A = CarDoors.axes(car), c = car.position, hl = car.halfLen || 2, hw = car.halfW || 1;
        // raio da bala (de um pouco antes de onde ela estava neste quadro) contra o retângulo do carro, no espaço dele (u frente, v direita)
        const ox = b.px - b.dirx * 4 - c.x, oz = b.pz - b.dirz * 4 - c.z;
        const u0 = ox * A.fx + oz * A.fz, v0 = ox * A.rx + oz * A.rz, du = b.dirx * A.fx + b.dirz * A.fz, dv = b.dirx * A.rx + b.dirz * A.rz;
        let tmin = -Infinity, tmax = Infinity, face = null;
        for (const [p0, d, h, f] of [[u0, du, hl, 'u'], [v0, dv, hw, 'v']]) {
            if (Math.abs(d) < 1e-6) { if (Math.abs(p0) > h) return; continue; }
            let t1 = (-h - p0) / d, t2 = (h - p0) / d;
            if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
            if (t1 > tmin) { tmin = t1; face = f; }
            tmax = Math.min(tmax, t2);
        }
        if (!face || tmin > tmax || tmin < 0) return;
        const u = u0 + du * tmin, v = v0 + dv * tmin, wx = c.x + A.fx * u + A.rx * v, wz = c.z + A.fz * u + A.rz * v;
        const front = D ? D.h + 0.15 : hl * 0.45, back = D ? D.h - D.len * 1.9 : -hl * 0.55, doorEnd = D ? D.h - D.len : 0;
        let win = -1, driverSide = false;
        if (face === 'u') { win = u > 0 ? 0 : 1; driverSide = u > 0 && v < 0; }
        else if (u < front && u > back) {
            const left = v < 0, fr = u > doorEnd;
            if (Math.random() < 0.7) win = (left ? 2 : 3) + (fr ? 0 : 2);
            driverSide = left && fr;
        }
        const glassHit = win >= 0;
        if (typeof CarHoles !== 'undefined' && !(glassHit && (car.glass || 0) & (1 << win))) {        // furo na lataria (no vidro já quebrado não)
            const gy = Math.max(0.35, Math.min(1.25, b.y - Combat.ground(wx, wz) - (car.elev || 0)));
            CarHoles.add(car, face === 'u' ? (u > 0 ? hl : -hl) : u, face === 'v' ? (v > 0 ? hw : -hw) : v, glassHit ? Math.max(gy, 0.9) : gy, face);
        }
        if (glassHit && car.breakGlass && car.breakGlass(win)) {             // espatifou: chuva de cacos e o som
            if (typeof SparkFx !== 'undefined') SparkFx.impact(wx, wz, b.dirx, b.dirz, 1.2, 8);
            AudioFX.glass(wx, wz);
        }
        if (!driverSide) return;
        const g = this.game, k = glassHit ? Config.crash.glassDriver : Config.crash.doorDriver;
        if (car === g.activeCar && g.mode === 'car') {                        // o jogador dirigindo (o tiro dele mesmo não)
            if (b.owner !== 'player') g.player.takeDamage(b.dmg * k);
            return;
        }
        if (!car.killDriver || car.driver === false || car.driverDead || car.controlled) return;
        if (car.driverHp === undefined) car.driverHp = Config.crash.driverHp;
        car.driverHp -= b.dmg * k;
        this.spark(wx, 1.25, wz, [0.75, 0.05, 0.05]);
        if (b.owner === 'player' && g.heat) g.heat.commit('armed_assault');      // (tiro no motorista: lesão grave — crime pesado)
        if (car.driverHp > 0 || !car.killDriver()) return;
        if (g.npcManager) g.npcManager.alertViolence(car.position, 22);
    }

    // ------------------------------------------------------------------ efeitos
    // Bala que acertou um carro: PEGOU NA RODA (o ponto atingido a menos de tireReach do pneu mais perto) — baixo, quase sempre;
    // na altura da caixa de roda, tireNear —, ou, numa PERSEGUIÇÃO (procurado), Config.crash.tireChance em qualquer lugar. O pneu
    // ESTOURA: o estampido e o chiado do ar, o canto do carro cai de uma vez com um tranco (CarArt3D.jolt), a borracha voa em tiras
    // (andando: faíscas do aro no asfalto) e o carro passa a escorregar (Vehicle.puncture / _applyMotion).
    _tireShot(car, hx, hz, hy = 1) {
        const g = this.game, C = Config.crash;
        if (!car || !car.puncture || (car.spec && car.spec.armored)) return;
        const i = car.nearestWheel(hx, hz), w = car.wheelWorld(i), near = Math.hypot(w.x - hx, w.z - hz) < C.tireReach;
        const p = near ? (hy < 0.7 ? C.tireLow : C.tireNear) : (g.wanted && g.wanted.level > 0 ? C.tireChance : 0);
        if (Math.random() >= p || !car.puncture(i)) return;
        const moving = car.speed > 4;
        if (typeof SparkFx !== 'undefined') { if (moving) SparkFx.burst(g, w.x, w.z, car); else SparkFx.blow(g, w.x, w.z); }      // (andando: faíscas e lascas; parado: tiras e pó)
        this.spark(w.x, 0.4, w.z, [1, 0.85, 0.5], 0.15);                            // (clarão do estouro)
        if (car.visual && car.visual.jolt) car.visual.jolt(i);
        if (AudioFX.tireBurst) AudioFX.tireBurst(w.x, w.z); else AudioFX.thud(w.x, w.z);
        if (this.game.camera && Math.hypot(w.x - g.player.position.x, w.z - g.player.position.z) < 12) this.game.camera.shake(0.12);
        const side = ['dianteiro esquerdo', 'dianteiro direito', 'traseiro esquerdo', 'traseiro direito'][i];
        if (car === g.activeCar && g.mode === 'car') { g._flash(`💥 Pneu ${side} furado! O carro vai escorregar`); g.input.rumble(0.8, 0.8, 260); }
        else if (car.role) g._flash('💥 Você furou o pneu da viatura!');
    }

    // A cobertura do jogador segura esta bala? (vem do lado do obstáculo; mirando/atirando de pé, só às vezes)
    _coverStops(pl, b) {
        if (!pl.inCover || typeof Cover === 'undefined' || !Cover.blocks(pl.cover, b.dirx, b.dirz)) return false;
        const g = this.game, exposed = (g.aim && g.aim.active) || (pl.action && pl.action.name === 'shoot');
        return !exposed || Math.random() >= Config.tactics.coverExposed;
    }

    spark(x, y, z, color = [1, 0.8, 0.4], life = 0.2, size = 1) {
        const s = this.sparks.find((q) => !q.on);
        if (!s) return;
        s.on = true; s.age = 0; s.life = life; s.x = x; s.y = y; s.z = z; s.c = color; s.size = size;
    }

    // ------------------------------------------------------------------ frame
    _collectTargets() {
        const g = this.game, T = this._targets;
        let n = 0;
        const add = (ref, kind, r) => { const o = T[n] || (T[n] = {}); o.ref = ref; o.kind = kind; o.r = r; n++; };
        // (balas 3D: quem está caído é um alvo baixo — Combat.spanOf — e a bala na altura do peito passa por cima)
        // (caído e vivo — apagado ou agonizando, Injury —: continua alvo, deitado — o corpo comprido, raio maior; mais tiros acabam de matar)
        if (g.npcManager) for (const npc of g.npcManager.npcs) if (npc.alive) add(npc, 'npc', 0.55); else if (npc.downed && !npc._carried && npc.actor && npc.actor.mesh && npc.actor.mesh.isEnabled()) add(npc, 'npc', 0.85);      // (nas suas costas/mãos: não)
        if (g.policeManager) {
            for (const o of g.policeManager.officers) if (o.alive) add(o, 'officer', 0.55);
            for (const c of g.policeManager.cars) add(c, 'car', 1.5);
            const h = g.policeManager.heli;
            if (h && h.alive) add(h, 'heli', 2.3);
        }
        if (g.gangs) for (const o of g.gangs.members) if (o.alive) add(o, 'gang', 0.55);
        if (g.watch && g.watch.lookouts) for (const o of g.watch.lookouts) if (o.alive && o.actor) add(o, 'lookout', 0.55);
        if (g.watch && g.watch.rockets) for (const o of g.watch.rockets) if (o.alive && o.actor) add(o, 'roof', 0.55);         // (fogueteiros no telhado: a bala tem de subir até lá)
        // quem caiu da moto/foi arrancado do carro (Casualty) e os NPCs de cenário (npc/Bystanders: ambulante, baile, turistas, alvos,
        // pilotos dos mototáxis): alvos como os pedestres
        if (g.casualties) for (const c of g.casualties) if (c.alive) add(c, 'npc', c.downed ? 0.85 : 0.55);
        if (typeof Bystanders !== 'undefined') for (const b of Bystanders.live()) if (b.alive) add(b, 'npc', 0.55);
        if (g.vehicleManager) for (const c of g.vehicleManager.vehicles) add(c, 'car', 1.4);
        if (g.vehicleManager) for (const c of g.vehicleManager.boats) add(c, 'car', Math.max(0.9, c.halfW));
        if (g.player.alive && g.mode === 'player' && !g.player.dodging) add(g.player, 'player', g.player.crouched ? 0.5 : 0.6);      // (rolando: as balas passam; agachado: alvo menor)
        if (g.choppers) for (const c of g.choppers) if (c.alive) add(c, 'chopper', 2.6);
        T.length = n;
        return T;
    }

    update(dt) {
        this._updateStrikes(dt);
        // NADA NO AR (nenhuma bala, nenhuma faísca): sem varrer as 72 balas e 96 faíscas apagadas (~300 chamadas de brilho por quadro) e
        // com a lista de alvos e a velocidade deles — que a mira assistida usa para adiantar o tiro — a cada 3 quadros (dt somado).
        let live = false;
        for (let i = 0; i < this.MAXB && !live; i++) if (this.bullets[i].on) live = true;
        for (let i = 0; i < this.MAXS && !live; i++) if (this.sparks[i].on) live = true;
        this._tvAcc = (this._tvAcc || 0) + dt;
        if (!live && this._idle) {
            if ((this._tvN = (this._tvN || 0) + 1) % 3 === 0) { this._trackVel(this._collectTargets(), this._tvAcc); this._tvAcc = 0; }
            return;
        }
        this._idle = !live;                                                   // (este quadro ainda apaga o que sobrou; os seguintes pulam)
        const T = this._collectTargets();
        this._trackVel(T, this._tvAcc); this._tvAcc = 0;
        const g = this.glow, eye = this.game.scene.activeCamera ? this.game.scene.activeCamera.globalPosition : Combat._noEye;

        for (let i = 0; i < this.MAXB; i++) {
            const b = this.bullets[i];
            const base = i * 3;
            if (!b.on) { g.off(base); g.off(base + 1); g.off(base + 2); if (typeof SparkFx !== 'undefined') SparkFx.tracerOff(i); continue; }

            b.px = b.x; b.pz = b.z; b.py = b.y;
            b.x += b.vx * dt; b.z += b.vz * dt;
            if (b.follow) {                                                    // (along the relief; off the edge of a cliff, or into one, straight on)
                const y = Combat.ground(b.x, b.z) + b.rel;
                if (Math.abs(y - b.y) > hypot(b.vx, b.vz) * dt * Config.world.cliffSlope) b.follow = false; else b.y = y;
            } else b.y += b.vy * dt;
            const step = hypot(b.vx * dt, b.vz * dt, b.y - b.py);
            b.left -= step;

            // 1) Alvos: o mais próximo ao longo do segmento 3D (px,py,pz)->(x,y,z) — perto no plano E na faixa de altura do alvo.
            let hit = null, hitT = 2;
            const sx = b.x - b.px, sz = b.z - b.pz, sy = b.y - b.py, sl2 = sx * sx + sz * sz || 1e-6, SP = this._sp || (this._sp = [0, 0]);
            for (const t of T) {
                if (t.ref === b.ref || !this._canHit(b.owner, b.ref, t)) continue;
                const p = t.ref.position;
                const u = Math.max(0, Math.min(1, ((p.x - b.px) * sx + (p.z - b.pz) * sz) / sl2));
                const dx = b.px + sx * u - p.x, dz = b.pz + sz * u - p.z;
                if (dx * dx + dz * dz >= t.r * t.r || u >= hitT) continue;
                Combat.spanOf(t.ref, t.kind, SP);
                const y = b.py + sy * u;
                if (y < SP[0] || y > SP[1]) continue;                            // passou por cima (ou por baixo) dele
                hit = t; hitT = u;
            }
            // CORPO CAINDO OU CAÍDO SOB A FÍSICA que não é mais alvo (morto): a bala pega o pedaço que ela cruza e empurra
            if (!hit && typeof PhysRagdoll !== 'undefined' && PhysRagdoll.live.size) {
                for (const R of PhysRagdoll.live) {
                    const q = R.hold || (b.ref && R.actor === b.ref.actor) ? null : R.ray(b.px, b.py, b.pz, b.x, b.y, b.z);
                    if (!q) continue;
                    R.impulse({ x: b.dirx * b.p, y: b.diry * b.p, z: b.dirz * b.p }, q.at);
                    AudioFX.hit(q.at.x, q.at.z);
                    if (typeof BulletHoles !== 'undefined') this._bloodBehind(b, q.at.x, q.at.y - Combat.ground(q.at.x, q.at.z), q.at.z);
                    b.on = false; break;
                }
                if (!b.on) { g.off(base); g.off(base + 1); g.off(base + 2); continue; }
            }
            // Jogador em COBERTURA e a bala vem do lado dela: para no obstáculo (levantado para mirar/atirar, parte passa).
            if (hit && hit.kind === 'player' && this._coverStops(hit.ref, b)) {
                const C = hit.ref.cover;
                if (typeof SparkFx === 'undefined' || SparkFx.hit(this.game, C.kind === 'car' ? 'metal' : 'concrete', C.x, 1.0, C.z, b.dirx, b.diry || 0, b.dirz)) this.spark(C.x, 1.0, C.z, [1, 0.85, 0.5]);
                AudioFX.hit(C.x, C.z);
                if (C.kind === 'car' && C.ref.takeDamage) C.ref.takeDamage(b.dmg * Config.crash.bulletMul, b.owner, 'shot');
                b.on = false; g.off(base); g.off(base + 1); g.off(base + 2);
                continue;
            }
            if (hit) {
                const hx = b.px + sx * hitT, hz = b.pz + sz * hitT, hy = b.py + sy * hitT - Combat.ground(hx, hz);
                if (hit.kind === 'car') { const rc = this._riderShot(hit.ref, b, hy); if (rc) hit = { ref: rc, kind: 'npc', r: 0.55 }; }      // (o piloto da moto: cai e leva o tiro)
                if (hit.kind === 'car') {
                    if (typeof SparkFx === 'undefined' || SparkFx.hit(this.game, 'metal', hx, hy, hz, b.dirx, b.diry || 0, b.dirz)) this.spark(hx, hy, hz, [1, 0.9, 0.5]);      // (lataria: faísca em 60%)
                    AudioFX.hit(hx, hz);
                    // A lataria leva parte do dano (carros amassam, soltam fumaça e podem explodir a tiros).
                    if (hit.ref.takeDamage) hit.ref.takeDamage(b.dmg * Config.crash.bulletMul, b.owner, 'shot');
                    this._carShot(hit.ref, b);                                    // vidro estilhaçado e quem dirige (lado do motorista)
                    this._tireShot(hit.ref, hx, hz, hy);
                }
                else {
                    const wasAlive = hit.ref.alive !== false || !!hit.ref.downed;          // (caído e vivo também sangra e marca na mira)
                    const pw = Math.min(1.5, 0.35 + b.p * 0.16), body = hit.ref.actor && hit.ref.actor._ragInst, at = { x: hx, y: b.py + sy * hitT, z: hz }, imp = { J: { x: b.dirx * b.p, y: b.diry * b.p, z: b.dirz * b.p }, at };
                    if (body) body.impulse(imp.J, at);                                      // (já caindo: o corpo físico leva a bala)
                    // o TRANCO no ponto atingido (art/Flinch.js): a altura escolhe cabeça/peito/barriga/perna; o lado, o ombro ou a perna
                    if (typeof Flinch !== 'undefined' && hit.kind !== 'heli' && hit.kind !== 'chopper') {
                        const rp = hit.ref.position;
                        Flinch.hit(hit.ref, { dx: b.vx, dz: b.vz, y: hy, ox: hx - rp.x, oz: hz - rp.z, power: pw, kind: 'gun' });
                    }
                    // (onde a bala pegou, para quem leva: a perna derruba o NPC — NPC.takeDamage —, correndo cambaleia — Flinch.stagger)
                    let amount = b.dmg;
                    if (hit.kind !== 'heli' && hit.kind !== 'chopper') {
                        const rp = hit.ref.position;
                        hit.ref._shot = { y: hy, ox: hx - rp.x, oz: hz - rp.z, dx: b.vx, dz: b.vz, power: pw, imp: body ? null : imp };
                        amount = Gunplay.damage(b.dmg, hit.ref, hit.kind, hy + Combat.ground(hx, hz), hx, hz, b.vx, b.vz, hit.ref._shot);      // (onde pegou e quem leva — Gunplay)
                    }
                    hit.ref.takeDamage(amount, { x: b.px, z: b.pz }, b.owner, undefined, 'gun');
                    hit.ref._shot = null;
                    if (b.owner === 'player' && wasAlive && this.game.aim) this.game.aim.onHit(hit.ref, hit.ref.alive === false && !hit.ref.downed, hit.kind);      // (o marcador na mira)
                    if (wasAlive && hit.kind !== 'heli' && hit.kind !== 'chopper' && typeof Blood !== 'undefined') {     // sangue: respingo atrás do alvo e ferida que sangra
                        const p = hit.ref.position;
                        Blood.hit(p.x, p.z, b.vx, b.vz, b.dmg, hit.ref);
                        Blood.wound(hit.ref, b.dmg);
                    }
                    AudioFX.hit(hx, hz);
                    if (wasAlive && hit.kind !== 'heli' && hit.kind !== 'chopper') this._bloodBehind(b, hx, hy, hz);      // sangue na parede/chão atrás de quem levou o tiro
                }
                b.on = false; g.off(base); g.off(base + 1); g.off(base + 2);
                continue;
            }

            // 2) Prédios, muros, contêineres: a bala para se estiver ABAIXO do topo deles (atirar para o alto passa por cima, de cima
            //    para baixo também); e no chão/na água, se desceu até ele.
            let stop = false, ix = 0, iy = 0, iz = 0, hitO = null, hitGr = 0;
            const dist = Math.sqrt(sl2), n = Math.max(1, Math.ceil(dist / 0.6));      // (menor que a bomba de gasolina, 0,72)
            for (let k = 1; k <= n && !stop; k++) {
                const f = k / n, x = b.px + sx * f, z = b.pz + sz * f, y = b.py + sy * f, gr = Combat.ground(x, z);
                if (y - gr > 40) continue;                                         // (bem acima de tudo)
                for (const o of CityGrid.obstaclesNear(x, z)) {
                    if (o.h > 0.9 && !o.cliff && x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && y < gr + o.h) { stop = true; ix = x; iy = y - gr; iz = z; hitO = o; hitGr = gr; break; }
                }
                if (!stop && y < gr - 0.02 && MapGeo.isLand(x, z)) { stop = true; ix = x; iy = 0.05; iz = z; hitGr = gr; }      // no chão
            }
            if (stop) {
                if (hitO && hitO.pump) GasStation.hit(hitO.pump, b.dmg, b.owner, ix, iy, iz);
                this._hx = ix; this._hy = iy; this._hz = iz; this._nx = -b.dirx; this._nz = -b.dirz;
                this._mark(b, hitO, ix, iy, iz, hitGr);                            // a marca de bala na face da parede (ou no chão) — e o ponto/normal dela
                if (typeof SparkFx !== 'undefined') {                              // faísca pelo MATERIAL (metal 60%, concreto 30%, terra nunca), pó e lascas
                    const mat = hitO ? SparkFx.obstacleMat(hitO) : SparkFx.groundMat(ix, iz);
                    if (SparkFx.hit(this.game, mat, this._hx, this._hy, this._hz, b.dirx, b.diry || 0, b.dirz, hitO ? this._nx : 0, hitO ? 0 : 1, hitO ? this._nz : 0)) this.spark(this._hx, this._hy, this._hz, [1, 0.85, 0.5]);
                } else this.spark(ix, iy, iz, [1, 0.85, 0.5]);
                AudioFX.hit(ix, iz);
            }
            const water = !MapGeo.isLand(b.x, b.z) && b.y < Combat.ground(b.x, b.z) + 0.15;       // (por cima d'água a bala segue: ponte, barco)
            if (stop || water || b.left <= 0) { b.on = false; g.off(base); g.off(base + 1); g.off(base + 2); continue; }

            // 3) Visual: TRAÇANTE — um risco luminoso do trecho percorrido (até 3,2 m) até a bala (SparkFx), com um halo fraco na ponta.
            b.trav += step;
            const L = Math.min(b.trav, 4.2), yr = b.y - Combat.ground(b.x, b.z);
            if (typeof SparkFx !== 'undefined') {                              // (a fita e o halo ficam de frente para a câmera)
                if (b.follow) SparkFx.tracer(i, b.x - b.dirx * L, b.z - b.dirz * L, b.x, b.z, yr, 0.055);
                else SparkFx.tracer3(i, b.x - b.dirx * L, b.y - b.diry * L, b.z - b.dirz * L, b.x, b.y, b.z, 0.055);
                g.billboard(base, b.x, yr, b.z, 0.32, eye); g.color(base, 1.0, 0.88, 0.55, 0.5);
                g.off(base + 1); g.off(base + 2);
            } else {
                g.place(base, b.x, yr, b.z, 0.5); g.color(base, 1.0, 0.92, 0.55, 1);
                g.off(base + 1); g.off(base + 2);
            }
        }
        if (typeof SparkFx !== 'undefined') SparkFx.flushTracers();

        // Faíscas de impacto.
        const off0 = this.MAXB * 3;
        for (let i = 0; i < this.MAXS; i++) {
            const s = this.sparks[i], id = off0 + i;
            if (!s.on) { g.off(id); continue; }
            s.age += dt;
            if (s.age >= s.life) { s.on = false; g.off(id); continue; }
            const t = s.age / s.life;
            g.billboard(id, s.x, s.y, s.z, s.size * (0.6 + t * 1.5), eye);
            g.color(id, s.c[0], s.c[1], s.c[2], 1 - t);
        }
        g.flush();
    }
}
Combat._noEye = { x: 0, y: 1e3, z: 0 };          // (sem câmera ativa: o halo fica de frente para cima)
// Golpes que pegam quem está no chão (caído e vivo — NPC.downed): o chute.
Combat.FLOOR = { kick: true };

// ============================================================================
// Gunplay — o COMBATE ARCADE (Config.gunplay; docs/combate-arcade.md): o dano de UMA bala em quem ela pegou.
//   • a REGIÃO, pela altura do ponto atingido como fração da altura do corpo (Combat.spanOf: em pé, agachado; deitado não tem cabeça
//     de pé): cabeça MATA na hora (quem não é o jogador; o jogador leva × playerHead) · peito × 1 · barriga · perna · de raspão
//     (passou longe do eixo do corpo: braço, ombro);
//   • a VIDA CONTRA BALA de quem leva (tough): o dano ÷ isto — pedestre, polícia, bandido, olheiro, jogador.
// Devolve o dano (em vida); grava a região em `shot.region` (e `shot.head`) para quem quiser saber (o marcador da mira, os testes).
// ============================================================================
const Gunplay = {
    stats: { hits: 0, head: 0, chest: 0, belly: 0, leg: 0, graze: 0 },
    get C() { return (typeof Config !== 'undefined' && Config.gunplay) || null; },
    // a região pela altura relativa (0 = pés, 1 = topo da cabeça) e pela distância da bala ao eixo do corpo
    region(rel, miss, prone) {
        const C = this.C;
        if (prone) return 'chest';
        if (rel >= C.headY) return 'head';
        if (rel < C.legY) return 'leg';
        if (miss > C.graze) return 'graze';
        return rel >= C.bellyY ? 'chest' : 'belly';
    },
    damage(dmg, ref, kind, yAbs, hx, hz, vx, vz, shot) {
        const C = this.C;
        if (!C || C.on === false || !ref || !ref.position) return dmg;
        const S = Combat.spanOf(ref, kind, this._s || (this._s = [0, 0])), h = Math.max(0.3, S[1] - S[0]);
        const rel = (yAbs - S[0]) / h, p = ref.position, l = Math.hypot(vx, vz) || 1;
        const miss = Math.abs(((hx - p.x) * vz - (hz - p.z) * vx) / l);               // (a bala passou a quantos m do eixo do corpo)
        const prone = Combat.lying(ref);
        const reg = this.region(rel, miss, prone), T = (C.tough && C.tough[kind]) || 1;
        this.stats.hits++; this.stats[reg]++;
        if (shot) { shot.region = reg; shot.head = reg === 'head'; }
        if (reg === 'head') {
            if (kind === 'player') return dmg * (C.playerHead || 2) / T;
            return Math.max(dmg, (ref.hp || 0) + (ref.armor || 0) + 1);              // (na cabeça: morre na hora)
        }
        return dmg * (C.region[reg] || 1) / T;
    },
};
