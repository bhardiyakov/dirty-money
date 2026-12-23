// ============================================================================
// Collisions — personagens × carros.
//
//   - O JOGADOR a pé não atravessa carros: é empurrado para fora do casco (retângulo do corpo do carro).
//   - ATROPELAMENTO EM FAIXAS (Config.crash.hit — como no GTA IV, a reação é a da FORÇA do toque, não um arremesso a qualquer encostada):
//       a força `s` = a velocidade RELATIVA carro − pessoa contra a face da lataria que tocou (para-choque, porta, traseira) + uma parte
//       da de raspão (ao longo dela). Encostada devagar: só o casco empurra; ESBARRÃO: cambaleia para o lado do empurrão e segue em pé;
//       QUEDA e ARREMESSO: o corpo físico (combat/PhysRagdoll.js) leva o carro de verdade — quem decide o voo é o Havok (dano = (s − runOverSpeed) × runOverDmg: 8 m/s ≈ 38,
//       17 m/s ≈ 105 — mata o jogador, pedestre e policial comum). Esbarrões seguidos somam desequilíbrio: o segundo derruba.
//     Vale para o jogador a pé, pedestres e policiais (a pé).
//   - Crime: atropelar com o carro do JOGADOR é crime dele (procurado, pedestres fogem, policial ferido sobe ★).
//   - CORPO: pedestres, policiais e traficantes também não atravessam carros (parados ou andando devagar): são empurrados para fora
//     do casco, como o jogador, e escorregam pela lataria.
//   - IMPACTO: quem é atropelado tira velocidade do carro conforme as massas (carro perde pouco; moto e bicicleta, bastante).
// Pedestres e policiais são agentes do NavMesh (sem física): o empurrão mexe na posição deles e o agente segue dali.
// ============================================================================

class Collisions {
    constructor(game) {
        this.g = game;
        // Objetos reaproveitados (antes: um contexto, um vetor de direção e dois resultados novos por carro por quadro).
        this._ctx = { car: null, c: null, v: new BABYLON.Vector3(), sp: 0, fx: 0, fz: 0, rx: 0, rz: 0, hl: 0, hw: 0, reach2: 0 };
        this._dir = new BABYLON.Vector3();
        this._L = { dx: 0, dz: 0, lf: 0, lr: 0 };
        this._R = { dmg: 0, power: 0, dx: 0, dz: 0, band: 0, car: null };      // (car: a face que tocou, para o corpo físico — PhysRagdoll)
        this._drift = [];                                           // (quem cambaleia de um esbarrão: levado alguns palmos, em ~0,4 s)
        this._grid = new SpatialHash(8);
        this._q = [];
    }

    update(dt) {
        const g = this.g;
        if (!g.carDamage) return;
        const C = Config.crash;
        const pl = g.player;
        if (g.activeCar && typeof PhysRagdoll !== 'undefined') PhysRagdoll.prep(g.activeCar);
        const onFoot = g.mode !== 'car' && pl.alive && !pl.frozen;      // (frozen: dentro do ônibus, do bondinho, entrando no carro)
        const npcs = g.npcManager ? g.npcManager.npcs : [];
        const offs = g.policeManager ? g.policeManager.officers : [];
        const gang = g.gangs ? g.gangs.members : [];
        if (pl._runCd > 0) pl._runCd -= dt;
        this._driftTick(dt);
        const ctx = this._ctx;
        let built = false;

        for (const car of g.carDamage.allCars()) {
            const c = car.position;
            if (!Zones.near(c.x, c.z, 40)) continue;                        // longe da tela: ninguém vê o atropelamento nem o empurrão
            const v = ctx.v.copyFrom(car.velocity);
            const sp = Math.sqrt(v.x * v.x + v.z * v.z);
            const moving = sp > C.hit.bump;                                 // (abaixo disso nem o esbarrão: só o casco empurra)
            const hl = car.halfLen - 0.15, hw = car.halfW - 0.05;          // casco real do corpo (menos a folga)
            const reach = hl + 2.5, reach2 = reach * reach;
            // (parado longe da tela não precisa: ninguém vê o empurrão — perto, as pessoas não atravessam a lataria)
            if (!moving && !Zones.near(c.x, c.z, 28)) continue;
            const d = this._dir;
            car.fwdToRef(d);                                           // (do quaternião: sem matriz de mundo)
            const dl = Math.sqrt(d.x * d.x + d.z * d.z) || 1, fx = d.x / dl, fz = d.z / dl;
            ctx.car = car; ctx.c = c; ctx.sp = sp; ctx.fx = fx; ctx.fz = fz; ctx.rx = fz; ctx.rz = -fx;
            ctx.hl = hl; ctx.hw = hw; ctx.reach2 = reach2;

            const lv = Vehicle.levelOf(car);                                // (viaduto / ponte: só pega quem está no MESMO nível)
            ctx.lv = lv;
            if (onFoot && Vehicle.canTouch(car, pl)) this._player(ctx, pl);      // (barco × quem está em terra / na ponte: nunca)
            // Pedestres, policiais e traficantes perto do carro: andando rápido, atropela; senão (parado, manobrando, andando devagar), o
            // casco é sólido e empurra. A grade é montada uma vez por quadro: cada carro consulta só a vizinhança.
            if (!built) { built = true; this._fill(npcs, offs, gang); }
            for (const e of this._grid.query(c.x, c.z, reach, this._q)) {
                if (!e.alive || e.rag || !Vehicle.canTouch(car, e)) continue;
                const r = e._ck ? 0.45 : 0.4;
                if (moving && this._victim(ctx, e, r, Collisions.KINDS[e._ck])) continue;
                if (e._ck < 4) this._solid(ctx, e, r);                            // (o de cenário é o dono que move: no 1º toque vira Casualty)
            }
        }
        ctx.car = null; ctx.c = null;
    }

    _fill(npcs, offs, gang) {
        const G = this._grid;
        G.clear();
        for (const n of npcs) if (n.alive) { n._ck = 0; G.insert(n, n.position.x, n.position.z); }
        for (const o of offs) if (o.alive) { o._ck = 1; G.insert(o, o.position.x, o.position.z); }
        for (const o of gang) if (o.alive) { o._ck = 2; G.insert(o, o.position.x, o.position.z); }
        // quem caiu da moto/do carro (Casualty) e os NPCs de cenário (npc/Bystanders) e olheiros: também atropeláveis
        for (const o of this.g.casualties || []) if (o.alive) { o._ck = 3; G.insert(o, o.position.x, o.position.z); }
        if (typeof Bystanders !== 'undefined') for (const o of Bystanders.live()) if (o.alive) { o._ck = 4; G.insert(o, o.position.x, o.position.z); }
        const W = this.g.watch;
        if (W && W.lookouts) for (const o of W.lookouts) if (o.alive && o.actor) { o._ck = 5; G.insert(o, o.position.x, o.position.z); }
    }

    // Posição de `e` no sistema do carro (lf = ao longo do eixo, lr = lateral) ou null se fora do casco (+ raio r).
    // (Devolve sempre o mesmo objeto: use antes da próxima chamada.)
    _local(ctx, e, r) {
        const p = e.position, dx = p.x - ctx.c.x, dz = p.z - ctx.c.z;
        if (dx * dx + dz * dz > ctx.reach2) return null;
        const lf = dx * ctx.fx + dz * ctx.fz, lr = dx * ctx.rx + dz * ctx.rz;
        if (Math.abs(lf) >= ctx.hl + r || Math.abs(lr) >= ctx.hw + r) return null;
        const L = this._L;
        L.dx = dx; L.dz = dz; L.lf = lf; L.lr = lr;
        return L;
    }

    // O toque do carro em `e` (no casco, raio r; ev = a velocidade de quem levou, ou null): { band, power, dmg, dx, dz }.
    //   band 0 nada (encostou: o casco só empurra) · 1 ESBARRÃO · 2 QUEDA · 3 ARREMESSO (Config.crash.hit).
    //   power = a força `s` (m/s: comanda o ragdoll); (dx, dz) = para onde vai: a normal da face tocada (para a frente de quem leva o
    //   para-choque, para fora de quem leva a porta) mais o arrasto do raspão — o carro de lado leva junto, girando. bal = o desequilíbrio
    //   que sobrou de esbarrões de agora há pouco (soma na força para decidir se cai). (Devolve sempre o mesmo objeto.)
    _runOver(ctx, L, r, ev, bal = 0) {
        const H = Config.crash.hit, R = this._R;
        // a face tocada: a de menor penetração (a frente/traseira ou um lado); n aponta do carro para fora
        const penF = ctx.hl + r - Math.abs(L.lf), penR = ctx.hw + r - Math.abs(L.lr);
        let nx, nz;
        if (penF < penR) { const sg = Math.sign(L.lf) || 1; nx = ctx.fx * sg; nz = ctx.fz * sg; }
        else { const sg = Math.sign(L.lr) || 1; nx = ctx.rx * sg; nz = ctx.rz * sg; }
        R.car = { v: ctx.car, nx, nz, face: penF < penR ? ctx.hl : ctx.hw };
        const wx = ctx.v.x - (ev ? ev.x : 0), wz = ctx.v.z - (ev ? ev.z : 0);          // (a velocidade relativa: correndo para o carro bate mais)
        const vn = Math.max(0, wx * nx + wz * nz), tx = wx - nx * vn, tz = wz - nz * vn, vt = Math.hypot(tx, tz);
        const s = (vn + H.tang * vt) * (1 + (Math.random() * 2 - 1) * H.jitter);
        const sb = s + bal * H.bal;
        R.band = s < H.bump ? 0 : sb < H.fall ? 1 : s < H.throw ? 2 : 3;
        R.power = s;
        R.dmg = R.band === 1 ? (s - H.bump) * H.bumpDmg : R.band ? Math.max(4, (s - Config.crash.runOverSpeed) * Config.crash.runOverDmg) : 0;
        // a direção: para fora da face (o empurrão + um pouco do raspão) e o arrasto ao longo dela; no arremesso, mais a do carro
        let dx = nx * (vn + 0.3 * vt) + tx * H.tang, dz = nz * (vn + 0.3 * vt) + tz * H.tang;
        if (R.band === 3) { dx = dx * 0.5 + wx * 0.5; dz = dz * 0.5 + wz * 0.5; }
        const a = (Math.random() - 0.5) * 0.35, c = Math.cos(a), sn = Math.sin(a), l = Math.hypot(dx, dz) || 1;      // (±10°: nenhum igual)
        R.dx = (dx * c + dz * sn) / l; R.dz = (dz * c - dx * sn) / l;
        return R;
    }

    // A velocidade de quem leva (o jogador; o agente da multidão) — null se não anda.
    _velOf(e) {
        if (e === this.g.player) return e.velocity;
        return e.nav && e.index >= 0 && e.nav.crowd ? e.nav.crowd.getAgentVelocity(e.index) : null;
    }
    // O desequilíbrio que sobrou dos esbarrões de há pouco (some a balDecay/s); add: soma este.
    _bal(e, now, add = 0) {
        const H = Config.crash.hit, b = Math.max(0, (e._balV || 0) - (now - (e._balT || 0)) * H.balDecay);
        if (add) { e._balV = b + add; e._balT = now; }
        return b;
    }

    // ESBARRÃO num pedestre/policial: o corpo cambaleia por cima do que ele fazia (Flinch.stagger) e o agente é levado alguns palmos.
    _bump(e, R) {
        const H = Config.crash.hit;
        if (typeof Flinch !== 'undefined') Flinch.stagger(e, { dx: R.dx, dz: R.dz, power: Math.min(1.5, 0.4 + R.power * 0.2), leg: R.power > 3.5, amp: Collisions.bumpAmp(R.power) });
        if (!e.nav) return;                                                         // (olheiro: o dono põe no lugar — só o tranco)
        const d = H.drift + R.power * H.driftK;
        for (let i = this._drift.length - 1; i >= 0; i--) if (this._drift[i].e === e) this._drift.splice(i, 1);
        this._drift.push({ e, dx: R.dx, dz: R.dz, left: d, v: d / 0.4 });
    }
    _driftTick(dt) {
        const D = this._drift, cb = this.g.combat;
        for (let i = D.length - 1; i >= 0; i--) {
            const T = D[i], e = T.e;
            if (!e.alive || e.rag || T.left <= 1e-3 || !cb) { D.splice(i, 1); continue; }
            const st = Math.min(T.left, T.v * dt);
            T.left -= st; T.v *= Math.exp(-3 * dt);                                  // (sai rápido e freia: o passo que segura o tombo)
            cb.shove(e, T.dx * st, T.dz * st);
        }
    }

    // Jogador a pé: sólido (empurrado para fora do casco) e, se o carro anda, atropelado.
    _player(ctx, pl) {
        if (pl.boarding === ctx.car && (pl.action || pl.frozen)) return;      // subindo nele / entrando por ele: o corpo passa por dentro do casco
        const r = Config.player.radius;
        const L = this._local(ctx, pl, r);
        if (!L) return;
        const g = this.g;

        if (ctx.sp > Config.crash.hit.bump && !(pl._runCd > 0) && !pl.rag) {          // (carro parado não atropela: correr contra ele só esbarra no casco)
            const now = performance.now() / 1000, R = this._runOver(ctx, L, r, this._velOf(pl), this._bal(pl, now));
            if (R.band === 1 && pl.hp - R.dmg > 0) {
                // ESBARRÃO: cambaleia e é levado para o lado do empurrão, sem cair nem largar o que fazia
                pl._runCd = Config.crash.hit.cd;
                this._bal(pl, now, R.power);
                pl.takeDamage(R.dmg, true);
                const H = Config.crash.hit;
                if (pl.carBump) pl.carBump(R.dx, R.dz, Math.min(1.5, 0.4 + R.power * 0.2), H.drift + R.power * H.driftK, Collisions.bumpAmp(R.power));
                AudioFX.thud(pl.position.x, pl.position.z);
                g.camera.shake(0.12 + R.power * 0.03, R.dx, R.dz);
            } else if (R.band) {
                pl._runCd = 0.6;
                const lethal = pl.hp - R.dmg <= 0;
                pl.takeDamage(R.dmg, true);
                if (R.dmg >= 15 && typeof Blood !== 'undefined') { Blood.hit(pl.position.x, pl.position.z, R.dx, R.dz, R.dmg * 0.6, pl); Blood.wound(pl, R.dmg * 0.5, false); }
                if (typeof Blood !== 'undefined') Blood.beat(pl, R.dmg, 1);                   // atropelado: SUJO (e ralado)
                // o corpo físico, com a velocidade que tinha, encostado na lataria: o carro (Havok) bate nele
                const v = pl.velocity;
                pl.ragdoll({ dx: R.dx, dz: R.dz, power: R.power, kind: 'hit', lethal, car: R.car, run: { x: v.x, z: v.z } });
                this._impactFx(pl.position, 0.3 + Math.min(0.5, R.power * 0.03));
                ctx.car.takeDamage(1 + R.dmg * 0.02, 'env');
                if (!pl.rag || !pl.rag.phys) this._slow(ctx.car);
                this._riderFalls(ctx, R);
            }
        }

        // Empurra para fora pelo lado de menor penetração.
        const penF = ctx.hl + r - Math.abs(L.lf), penR = ctx.hw + r - Math.abs(L.lr);
        const p = pl.position;
        if (penF < penR) {
            const s = Math.sign(L.lf) || 1, m = (penF + 0.02) * s; p.x += ctx.fx * m; p.z += ctx.fz * m;
            // Freio de estacionamento SOLTO: andando contra a frente ou a traseira (e não de lado, onde as rodas não rolam), ele empurra
            const into = -(pl.velocity.x * ctx.fx + pl.velocity.z * ctx.fz) * s;
            if (into > 0.3 && !pl.action && ctx.car.pushable) { ctx.car.shove(-s); pl._pushT = 0.2; }
        }
        else { const s = Math.sign(L.lr) || 1, m = (penR + 0.02) * s; p.x += ctx.rx * m; p.z += ctx.rz * m; }
        MapGeo.resolveCircle(p, r, false, true);                                              // sem empurrar para dentro de prédio
        pl._syncSprite();
    }

    // Pedestre/policial atropelado por carro em movimento. true = foi atropelado agora.
    _victim(ctx, e, r, kind) {
        const now = this.g.policeManager ? this.g.policeManager.time : performance.now() / 1000;
        if (e._runUntil && now < e._runUntil) return false;
        if (e.actor && e.actor._posto && ctx.car.visit && !ctx.car.visit.panic) return false;      // (cliente do posto manobrando: os dois se esperam)
        if (e.rag) return false;                             // já voando/caído: não toma outro atropelamento
        const L = this._local(ctx, e, r);
        if (!L) return false;
        const R = this._runOver(ctx, L, r, this._velOf(e), this._bal(e, now));
        if (!R.band) return false;
        e._runUntil = now + Config.crash.hit.cd;

        const g = this.g;
        const car = ctx.car, byPlayer = car.controlled;
        const src = byPlayer ? 'player' : (car.role ? 'police' : 'env');
        const from = { x: ctx.c.x, z: ctx.c.z };
        const civ = kind === 'npc' || kind === 'casualty' || kind === 'extra';
        if (R.band === 1 && e.hp - R.dmg > 0 && e.takeBump) { this._bal(e, now, R.power); e.takeBump(R, from); AudioFX.thud(e.position.x, e.position.z); return false; }      // (Casualty, cenário: cambaleia e foge)
        if (R.band === 1 && e.hp - R.dmg > 0) {
            // ESBARRÃO: cambaleia e segue (o casco empurra para fora — _solid); o pedestre reclama e, do carro do jogador, foge
            e.hp -= R.dmg;
            this._bal(e, now, R.power);
            this._bump(e, R);
            AudioFX.thud(e.position.x, e.position.z);
            if (kind === 'npc') {
                if (typeof Bubbles !== 'undefined' && Math.random() < 0.6) Bubbles.say(e, Collisions.BUMP_SAY[Math.floor(Math.random() * Collisions.BUMP_SAY.length)], { tone: 'angry', ms: 1800 });
                if (byPlayer && R.power > 3.5 && e.panic) e.panic(new BABYLON.Vector3(ctx.c.x, 0, ctx.c.z));
            }
            return false;
        }
        // o corpo físico, com a velocidade que tinha, encostado na lataria: o carro (Havok) bate nele
        const ev = this._velOf(e);
        e.takeDamage(R.dmg, from, src, { dx: R.dx, dz: R.dz, power: Math.max(R.power, Config.ragdoll.minPower), car: R.car, run: ev ? { x: ev.x, z: ev.z } : null });
        if (R.dmg >= 15 && typeof Blood !== 'undefined') { Blood.hit(e.position.x, e.position.z, R.dx, R.dz, R.dmg * 0.6, e); Blood.wound(e, R.dmg * 0.5, false); }   // batida forte: sangue
        if (typeof Blood !== 'undefined') Blood.beat(e, R.dmg, 1);                                             // atropelado: ralado e roxo (ESPANCADO) e SUJO
        this._impactFx(e.position, 0.2);
        car.takeDamage(1 + R.dmg * 0.02, 'env');
        if (!e.rag || !e.rag.phys) this._slow(car);                       // (com o corpo físico, o Havok já troca o momento)
        this._riderFalls(ctx, R);

        if (byPlayer) {
            // Sobreviveu: ainda é crime (matar já é reportado pelo evento de morte do NPC).
            if (civ && e.alive) { g.heat.commit('hit_and_run'); if (g.npcManager) g.npcManager.alertViolence(e.position, 18); }      // (morto: onKill já reportou e alertou)
        }
        return true;
    }

    // Corpo de alguém (pedestre, policial, traficante) dentro do casco: empurrado para fora pelo lado de menor penetração (escorrega pela
    // lataria em vez de atravessar o carro). Carro andando devagar empurra junto, na direção dele.
    _solid(ctx, e, r) {
        const L = this._local(ctx, e, r);
        if (!L) return;
        const penF = ctx.hl + r - Math.abs(L.lf), penR = ctx.hw + r - Math.abs(L.lr), p = e.position;
        if (penF < penR) { const s = Math.sign(L.lf) || 1, m = (penF + 0.02) * s; p.x += ctx.fx * m; p.z += ctx.fz * m; }
        else { const s = Math.sign(L.lr) || 1, m = (penR + 0.02) * s; p.x += ctx.rx * m; p.z += ctx.rz * m; }
        MapGeo.resolveCircle(p, r, false, true);
    }

    // Quem foi atropelado tira velocidade do carro (troca de momento, ~75 kg contra a massa do veículo): carro quase não sente; moto
    // e bicicleta sentem bastante.
    _slow(car) {
        if (!car.phys || !car.phys.getLinearVelocity) return;
        const m = (car.spec && car.spec.mass) || 1200, k = Math.min(0.32, (75 * 1.4) / (m + 75));
        const v = car.phys.getLinearVelocity();
        car.phys.setLinearVelocity(new BABYLON.Vector3(v.x * (1 - k), v.y, v.z * (1 - k)));
    }

    // Moto/bicicleta do trânsito (entregador, mototaxista, ciclista) que pega alguém em cheio também vai ao chão: o piloto voa por cima
    // (e depois volta para a moto — Game._onThrow, kind 'crash'); batida forte tomba a moto.
    _riderFalls(ctx, R) {
        const b = ctx.car;
        if (R.band < 2 || !b.isBike || b.controlled || b.riderVariant == null || R.power < 4) return;
        b.throwRider(ctx.fx, ctx.fz, R.power * 0.75, 'crash');
        if (R.power > 6) b.fall();
    }

    _impactFx(p, shake) {
        const g = this.g;
        AudioFX.thud(p.x, p.z);
        const f = g.camera.target;
        const dx = p.x - f.x, dz = p.z - f.z;
        if (dx * dx + dz * dz < 900) g.camera.shake(shake);
    }
}
Collisions.KINDS = ['npc', 'officer', 'gang', 'casualty', 'extra', 'lookout'];
Collisions.bumpAmp = (s) => 1 + Math.min(1.2, s * 0.25);          // (o tamanho do cambaleio do esbarrão pela força: 2 m/s → 1,5×, 5 m/s → 2,2×)
Collisions.BUMP_SAY = ['Ô, olha o carro!', 'Tá cego?!', 'Ei! Quase me pegou!', 'Presta atenção, pô!', 'Vai devagar aí!'];
