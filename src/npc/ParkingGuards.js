// ============================================================================
// ParkingGuards — o FLANELINHA DO ESTACIONAMENTO DE RUA (world/ParkingZones.js). Diferente do da calçada do Centro (npc/Flanelinhas.js):
//   • NO MEIO DA RUA, ao lado de uma vaga livre, de braços para o alto: "VEM PATRÃO, TEM VAGA AQUI!". Quando você vem dirigindo, ele vai
//     para a frente da vaga e orienta a manobra ("vem, vem… aí, tá bom!"), com a vaga marcada no chão. Sai da frente de carro que não freia.
//   • A COBRANÇA: você desceu do carro numa vaga dele — ou em qualquer meio-fio da área dele, mesmo sem ele por perto: ele vem até você e
//     cobra. E paga; C (ou ignorar, ir embora) não paga; dá para bater, ameaçar com a arma na mão, atirar.
//   • NÃO PAGOU — o acaso decide (Config.flanelinha.odds): nada; o SEU carro (o da garagem) fica ARRANHADO quando você vira as costas; ou
//     ele chama OUTROS FLANELINHAS: o bando cerca você e quer muito mais. Pagar encerra; recusar, atacar ou demorar vira briga. De volta ao
//     carro, eles chutam a lataria. A área guarda rancor: na próxima, mais caro e mais fácil virar confusão.
//   • Pagou: ele olha o carro (nada acontece com ele) até você tirar o carro dali.
// Todos são pedestres emprestados do pool (NPCManager.borrow: fora do NavMesh, andam na pista) e voltam a ele quando você vai embora.
// API: prompt(game) · interact(game) (E) · refuse(game) (C) · bill (a cobrança em curso) · scratch(car) · stats.
// ============================================================================

const ParkingGuards = {
    crew: new Map(),                   // trecho (id) → o flanelinha a postos (GuardState)
    all: new Set(),                    // todos os que estão na rua agora (o bando também)
    bill: null,                        // { car, zone, price, guard, gang: [], phase: 'come' | 'ask' | 'gang' | 'fight', t }
    force: null,                       // (testes) o desfecho: 'none' | 'scratch' | 'gang'
    stats: { asked: 0, paid: 0, refused: 0, scratched: 0, gangs: 0 },
    _t: 0, _car: null, _due: null,

    open(game) {
        const h = game.dayNight.hour, H = Config.flanelinha.hours, rain = typeof Weather !== 'undefined' && Weather.cur ? Weather.cur.k : 0;
        return h >= H[0] && h < H[1] && rain < 0.5;
    },
    _busy(game) { return !!(game.arrest || game.death || game.hiding || (typeof Interiors !== 'undefined' && Interiors.active) || (game.wanted && game.wanted.level > 0)); },
    say(npc, lines, o = {}) { if (typeof Bubbles !== 'undefined') Bubbles.say(npc, Array.isArray(lines) ? lines[Math.floor(Math.random() * lines.length)] : lines, Object.assign({ ms: 2600, tone: 'shout', key: 'vaga' + npc.id }, o)); },

    // ------------------------------------------------------------------ quadro
    update(game, dt) {
        if (!game.npcManager || !game.aiReady || !ParkingZones.list.length) return;
        ParkingZones.update(game, dt);
        for (const S of [...this.all]) this._keep(game, S, dt);
        this._parked(game);
        if (this.bill) this._bill(game, dt);
        this._mark(game);
        if ((this._t -= dt) > 0) return;
        this._t = 1;
        this._staff(game);
        const D = this._due;                                                     // (o carro parado que falta cobrar: tenta até alguém poder vir)
        if (D && (this.charge(game, D.car, D.zone) || (D.t -= 1) <= 0)) this._due = null;
    },
    // Quem morreu, fugiu ou mudou de estado sai da lista; quem ficou para trás volta ao pool.
    _keep(game, S, dt) {
        const n = S.npc, F = game.camera.target, on = n.alive && n._rage === S;
        if (on && !n.rag && hypot(n.position.x - F.x, n.position.z - F.z) > Config.flanelinha.off) {
            if (S.grudgeCar) this.scratch(S.grudgeCar);                          // (você foi embora a pé: o carro ficou lá com ele)
            this._drop(S); game.npcManager.release(n);
        } else if (!on) this._drop(S);
        else if (n.rag || n.fsm.current === S) S.away = 0;
        else if ((S.away = (S.away || 0) + dt) > 2) n.fsm.setState(S);                 // (outro sistema o tirou daqui e o largou parado: retoma)
    },
    _drop(S) {
        this.all.delete(S);
        for (const [k, q] of this.crew) if (q === S) { this.crew.delete(k); ParkingZones.list[k].cool = 60; }
    },
    // Um flanelinha a postos no trecho mais perto; ele aparece fora da tela (ou bem longe).
    _staff(game) {
        for (const Z of ParkingZones.list) if (Z.cool > 0) Z.cool -= 1;
        if (!this.open(game)) { for (const S of this.crew.values()) if (S.phase === 'guard') S.leave(); return; }
        const F = game.camera.target, Z = ParkingZones.near(F.x, F.z, Config.flanelinha.on);
        if (!Z || this.crew.has(Z.id) || Z.cool > 0 || this._busy(game)) return;
        const L = ParkingZones.freeSlots(game, Z), slot = L[Math.floor(Math.random() * L.length)];
        if (!slot) return;
        const p = GuardState.post(Z, slot);
        if (!ParkingZones.fresh && hypot(p.x - F.x, p.z - F.z) < 60 && !Zones.hidden(p.x, p.z, 2)) return;
        this.hire(game, Z, p.x, p.z, slot);
    },
    // Um pedestre do pool vira flanelinha em (x, z).
    make(game, zone, x, z) {
        const n = game.npcManager.borrow(x, z, (q) => Temper.of(q).sex === 'm');
        if (!n) return null;
        Flanelinhas.dress(n);
        const S = new GuardState(n, zone);
        n._rage = S;                                                             // (o mesmo gancho da briga de trânsito: susto, queda e golpe passam pelo estado)
        n.fsm.setState(S);
        this.all.add(S);
        return S;
    },
    hire(game, zone, x, z, slot = null) {
        const S = this.make(game, zone, x, z);
        if (S) { S.slot = slot; this.crew.set(zone.id, S); }
        return S;
    },
    // Um lugar andável a rMin–rMax de (x, z), de preferência fora da tela.
    _spot(game, x, z, rMin, rMax) {
        const M = game.npcManager;
        let last = null;
        for (let k = 0; k < 28; k++) {
            const a = Math.random() * 6.283, r = rMin + Math.random() * (rMax - rMin), px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
            if (!game.nav.walk(px, pz) || !MapGeo.isLand(px, pz)) continue;
            const e0 = RoadPlan.nearestRoadPoint(px, pz, 12);
            if (!e0 || e0.d > e0.edge.w / 2 + 2.2) continue;                              // (na rua ou na beira da calçada: quintal murado, não)
            const q = game.nav.findPath(px, pz, x, z), e = q && q[q.length - 1];
            if (!e || hypot(e.x - x, e.z - z) > 4 || q.length > 5) continue;
            last = { x: px, z: pz };
            if (!M._inView(px, pz)) return last;
        }
        return last;
    },

    // ------------------------------------------------------------------ você estacionou
    _parked(game) {
        const car = game.mode === 'car' ? game.activeCar : null, was = this._car;
        this._car = car;
        if (car) this._due = null;
        if (!was || car || game.mode !== 'player' || was.speed > 1.2 || was.isBoat || was.isChopper || (was.spec && was.spec.bike === 'bike') || was.wrecked || this.bill) return;
        const zone = this.open(game) && !this._busy(game) && ParkingZones.areaAt(was.position.x, was.position.z);
        if (zone && !this._seen(was)) this._due = { car: was, zone, t: 30 };
    },
    // Este carro, parado aqui, já foi cobrado?
    _seen(car) { const q = car._vaga; return !!q && hypot(q.x - car.position.x, q.z - car.position.z) < 12; },
    price(zone) {
        const kind = Population.kindAt(zone.x, zone.z), P = Config.flanelinha.price;
        return P * (/centro|orla|comercio/.test(kind) ? 2 : 1) * (1 + (zone.grudge || 0));
    },
    charge(game, car, zone) {
        if (this.bill || this._busy(game)) return null;
        let S = this.crew.get(zone.id);
        if (!S || S.phase !== 'guard') {                                        // (ninguém à vista: ele sai de algum canto)
            const p = !S && this._spot(game, car.position.x, car.position.z, 14, 26);
            S = p && this.hire(game, zone, p.x, p.z);
            if (!S) return null;
        }
        car._vaga = { x: car.position.x, z: car.position.z, paid: false };
        this.bill = { car, zone, price: this.price(zone), guard: S, gang: [], phase: 'come', t: 0 };
        S.to('come');
        this.say(S.npc, ParkingGuards.LINES.come);
        return this.bill;
    },

    // ------------------------------------------------------------------ a cobrança
    _bill(game, dt) {
        const B = this.bill, S = B.guard, P = game.player;
        B.t += dt;
        if (!P.alive || this._busy(game)) { this._end(B, 'back'); return; }
        B.gang = B.gang.filter((q) => this.all.has(q));
        if (B.phase === 'fight') { if (![S, ...B.gang].some((q) => this.all.has(q) && q.phase === 'fight')) this._end(B, 'leave'); return; }
        if (!this.all.has(S) && !B.gang.length) { this.bill = null; return; }
        const lead = this.all.has(S) ? S : B.gang[0], d = hypot(lead.npc.position.x - P.position.x, lead.npc.position.z - P.position.z), inCar = game.mode === 'car';
        if (B.phase === 'come') {
            if (inCar && game.activeCar !== B.car) { this._end(B, 'back'); return; }
            if (S.phase === 'ask') { B.phase = 'ask'; B.t = 0; this.stats.asked++; this.say(S.npc, ParkingGuards.LINES.ask.map((s) => s.replace('$', brl(B.price))), { ms: 4200 }); }
            else if (d > 45) this._refused(game, 'gone');
            else if (B.t > 25) this._end(B, 'back');                               // (não conseguiu chegar: deixa para lá)
        } else if (B.phase === 'ask') {
            if (inCar || d > 15 || B.t > Config.flanelinha.patience) this._refused(game, 'gone');
        } else if (B.phase === 'gang') this._gang(game, B, d, inCar);
    },
    asking(game) {
        const B = this.bill;
        if (!B || game.mode !== 'player' || (B.phase !== 'ask' && !(B.phase === 'gang' && B.round))) return null;
        const L = [B.guard, ...B.gang], P = game.player.position;
        return L.some((S) => this.all.has(S) && hypot(S.npc.position.x - P.x, S.npc.position.z - P.z) < 4) ? B : null;
    },
    prompt(game) {
        const B = this.asking(game);
        if (!B) return '';
        const gun = game.inventory.isGun(game.player.weapon);
        return B.phase === 'gang' ? `<b>E</b> pagar (${brl(B.price)}) <b>C</b> recusar<small>eles cercaram você — recusar é briga</small>`
            : `<b>E</b> pagar (${brl(B.price)}) <b>C</b> ${gun ? 'ameaçar' : 'não pagar'}<small>flanelinha · "tá bem cuidado aqui comigo, patrão"</small>`;
    },
    interact(game) {
        const B = this.asking(game);
        if (!B) return false;
        const I = game.inventory, S = this.all.has(B.guard) ? B.guard : B.gang[0], gang = B.phase === 'gang';
        if (I.cash < B.price && (gang || I.cash < 2)) { game._flash(I.cash < 2 ? 'Você está sem dinheiro vivo' : `Você só tem ${brl(I.cash)}`); return true; }
        const v = Math.min(B.price, Math.floor(I.cash));
        I.cash -= v;
        B.car._vaga = { x: B.car.position.x, z: B.car.position.z, paid: true };
        this.stats.paid++;
        AudioFX.blip(980, 0.08, 0.1);
        this.say(S.npc, gang ? ParkingGuards.LINES.gangPaid : v < B.price ? ParkingGuards.LINES.less : ParkingGuards.LINES.paid, { tone: gang ? 'angry' : 'talk' });
        B.zone.grudge = 0;
        if (!gang && typeof WorldMemory !== 'undefined') WorldMemory.good(S.npc.position.x, S.npc.position.z, 0.3, 'flanelinha');
        game._flash(gang ? `Você pagou ${brl(v)} e eles abriram caminho` : `Flanelinha pago (${brl(v)}): ele olha o carro`);
        if (!gang) S.thanks = 1.3;
        this._end(B, 'back');
        return true;
    },
    // C: não pagar (com a arma na mão, ameaçar).
    refuse(game) {
        const B = this.asking(game);
        if (!B) return false;
        if (B.phase === 'gang') { this.fight(game); return true; }
        this._refused(game, game.inventory.isGun(game.player.weapon) ? 'gun' : 'no');
        return true;
    },
    // Ficou sem pagar. why: 'no' (na cara dele), 'gone' (ignorou, foi embora), 'gun' (ameaçou).
    _refused(game, why) {
        const B = this.bill, S = B.guard, own = !!B.car.ownedRec, O = Config.flanelinha.odds, L = ParkingGuards.LINES;
        this.stats.refused++;
        B.zone.grudge = Math.min(2, (B.zone.grudge || 0) + 1);
        if (!this.all.has(S)) { this.bill = null; return; }
        const r = Math.random(), sc = own ? O.scratch : 0, gang = O.gang * (own ? 1 : 1.4) * (B.zone.grudge > 1 ? 1.4 : 1);
        const out = this.force || (r < sc ? 'scratch' : r < sc + gang ? 'gang' : 'none');
        if (why === 'gun') {                                                     // (some da frente da arma — e desconta no carro depois)
            this.say(S.npc, L.gun, { tone: 'scared' });
            this.bill = null;
            if (own && out !== 'none') S.grudgeCar = B.car;
            S.to(S.grudgeCar ? 'wait' : 'back');
            if (!S.grudgeCar) S.scare(game.player.position, true);
            return;
        }
        if (out === 'gang' && game.mode === 'player' && this._call(game, B)) return;
        this.say(S.npc, out === 'scratch' ? L.threat : L.mad, { tone: 'angry' });
        S.rant = 2.2;
        if (out === 'scratch' && own) S.grudgeCar = B.car;
        this.bill = null;
        S.to(S.grudgeCar ? 'wait' : 'back');
    },

    // ------------------------------------------------------------------ o bando
    _call(game, B) {
        const P = game.player.position, n = Config.flanelinha.gang;
        for (let k = 0; k < n; k++) {
            const p = this._spot(game, P.x, P.z, 16, 28) || this._spot(game, P.x, P.z, 9, 36), S = p && this.make(game, B.zone, p.x, p.z);
            if (S) { S.ring = k + 1; S.to('join'); B.gang.push(S); }
        }
        if (!B.gang.length) return false;
        B.phase = 'gang'; B.round = false; B.t = 0; B.price = Math.max(Config.flanelinha.extort, B.price * 5);
        B.guard.ring = 0; B.guard.to('join');
        this.stats.gangs++;
        this.say(B.guard.npc, ParkingGuards.LINES.call, { tone: 'angry', ms: 3000 });
        game._flash('O flanelinha chamou o bando — eles estão vindo tirar satisfação');
        return true;
    },
    _gang(game, B, d, inCar) {
        const L = [B.guard, ...B.gang].filter((S) => this.all.has(S)), P = inCar ? B.car.position : game.player.position;
        const close = L.filter((S) => hypot(S.npc.position.x - P.x, S.npc.position.z - P.z) < 4.2).length;
        if (d > 32 || (inCar && game.activeCar !== B.car) || B.t > 45) { this.say(L[0].npc, ParkingGuards.LINES.run, { tone: 'angry' }); if (B.car.ownedRec && !inCar) L[0].grudgeCar = B.car; this._end(B, 'leave'); return; }
        if (inCar) { for (const S of L) if (S.phase !== 'kick') S.to('kick'); if (B.car.speed > 4 && d > 9) { this.say(L[0].npc, ParkingGuards.LINES.run, { tone: 'angry' }); this._end(B, 'leave'); } return; }
        for (const S of L) if (S.phase === 'kick') S.to('join');
        if (!B.round && close >= Math.min(2, L.length)) {
            B.round = true; B.t = 0;
            this.say(L[0].npc, ParkingGuards.LINES.extort.map((s) => s.replace('$', brl(B.price))), { tone: 'angry', ms: 4500 });
        } else if (B.round && B.t > Config.flanelinha.patience * 0.8) this.fight(game);
    },
    // Partem para a briga (o bando todo; sozinho, só ele).
    fight(game) {
        const B = this.bill;
        if (!B || B.phase === 'fight') return;
        B.phase = 'fight';
        B.zone.grudge = 2;
        const L = [B.guard, ...B.gang].filter((S) => this.all.has(S));
        if (L.length) this.say(L[0].npc, ParkingGuards.LINES.fight, { tone: 'angry' });
        for (const S of L) if (!S.npc.rag) S.fight(game.player);
        game.npcManager.alertViolence(game.player.position, 12, [game.player, ...L.map((S) => S.npc)]);
    },
    // Você partiu para cima de um deles: quem está na cobrança entra na briga.
    provoked(game, S) {
        const B = this.bill;
        if (B && (B.guard === S || B.gang.includes(S))) { this.fight(game); return; }
        S.zone.grudge = 2;
        S.fight(game.player);
    },
    // Acabou: o de sempre volta ao posto (`how` 'back') ou todos vão embora ('leave').
    _end(B, how) {
        if (this.bill === B) this.bill = null;
        for (const S of [B.guard, ...B.gang]) {
            if (!this.all.has(S) || /^(fight|flee|leave)$/.test(S.phase)) continue;
            if (S.grudgeCar) S.to('wait'); else if (S === B.guard && how === 'back') S.to('back'); else S.leave();
        }
    },

    // ------------------------------------------------------------------ o arranhão
    // Risca a lataria: fica à vista até a funilaria (Vehicle: com a vida cheia, some) e vai no registro da garagem.
    scratch(car) {
        if (!car || car.keyed || car.destroyed || car.wrecked) return false;
        car.keyed = true;
        car.hp = Math.min(car.hp, car.maxHp * 0.96);
        const rec = car.ownedRec;
        if (rec) { rec.keyed = true; rec.hp = Math.min(rec.hp, 0.96); }                    // (você já foi longe e o carro saiu da rua: fica no registro)
        this.stats.scratched++;
        car._keyNote = true;                                                     // (você só descobre quando chega perto: _note)
        return true;
    },
    _note(game) {
        const c = game.mode === 'player' ? game._lastCar : game.activeCar;
        if (!c || !c._keyNote) return;
        const p = game.mode === 'car' ? c.position : game.player.position;
        if (hypot(p.x - c.position.x, p.z - c.position.z) > 4.5) return;
        c._keyNote = false;
        game._flash('😡 Riscaram a lataria do seu carro! A funilaria tira o arranhão');
    },

    // ------------------------------------------------------------------ a vaga marcada no chão (enquanto ele orienta você)
    _mark(game) {
        this._note(game);
        let slot = null;
        for (const S of this.crew.values()) if (S.phase === 'guard' && S.guiding && S.slot) slot = S.slot;
        const G = this._glow;
        if (!slot) { if (G && G._on) { G._on = false; for (let i = 0; i < 4; i++) G.off(i); G.flush(); } return; }
        const g = G || (this._glow = new GlowBatch(game.scene, 4, 'vagaLivre', 'dash').under());
        if (!G) for (let i = 0; i < 4; i++) g.alloc();
        if (g._slot !== slot) {
            g._slot = slot;
            const L = 3.1, H = 1.25, w = 0.1, y = 0.06, rx = slot.dz, rz = -slot.dx, P = (a, b) => [slot.x + slot.dx * a + rx * b, y, slot.z + slot.dz * a + rz * b];
            const side = (i, a0, b0, a1, b1, na, nb) => g.quad(i, ...P(a0 - na * w, b0 - nb * w), ...P(a0 + na * w, b0 + nb * w), ...P(a1 - na * w, b1 - nb * w), ...P(a1 + na * w, b1 + nb * w));
            side(0, -L, -H, L, -H, 0, 1); side(1, -L, H, L, H, 0, 1); side(2, L, -H, L, H, 1, 0); side(3, -L, -H, -L, H, 1, 0);
        }
        const k = 0.65 + 0.35 * Math.sin(performance.now() * 0.006);
        for (let i = 0; i < 4; i++) g.color(i, 0.25, 0.95, 0.4, k);
        g._on = true;
        g.flush();
    },
};
ParkingGuards.LINES = {
    shout: ['VEM PATRÃO, TEM VAGA AQUI!', 'VEM PATRÃO, TEM VAGA AQUI!', 'AQUI, CHEFE! TEM VAGA!', 'ENCOSTA AQUI, PATRÃO!'],
    guide: ['Vem, vem, vem…', 'Pode vir, pode vir!', 'Vira tudo, patrão!', 'Mais um pouquinho…'],
    slow: ['Devagar, patrão, devagar!', 'Calma, calma!'],
    good: ['Aí! Tá bom, tá bom!', 'Aí, ficou filé!'],
    dodge: ['Ô, tá maluco?!', 'Olha a frente, pô!', 'Quer me matar?!'],
    come: ['Ô patrão! Ô patrão! Peraí!', 'Opa, opa! Chefia!', 'Ô campeão, vai deixar o carro aí?'],
    ask: ['Dá $ aí pra eu olhar o carro, patrão.', 'São $ pra ficar aí, chefe. A rua é minha.', 'Aqui paga adiantado: $, patrão.'],
    nag: ['E aí, patrão, vai fortalecer?', 'É só um trocado, chefe!', 'Aqui tem muito vagabundo, hein… o carro fica sozinho…'],
    paid: ['Valeu, patrão! Tá bem guardado!', 'Deus te abençoe, chefe! Fica tranquilo.', 'Fechou! Ninguém encosta no carro.'],
    less: ['Só isso? …Tá bom, vai, patrão.', 'Tá fraco, hein… mas tá valendo.'],
    mad: ['Mão de vaca!', 'Pô, tá de sacanagem?', 'Depois não reclama, hein!', 'Vai com Deus, muquirana!'],
    threat: ['Depois não reclama, hein…', 'Beleza. Vamos ver como o carro vai estar na volta.', 'Tá bom, patrão… tá bom.'],
    gun: ['Calma, patrão! Foi mal, foi mal!', 'Que isso, chefe! Pode deixar aí!'],
    call: ['Ah, é? Ô RAPAZIADA! CHEGA AÍ!', 'NÃO VAI PAGAR, NÃO? CHEGA AÍ, GALERA!'],
    extort: ['Agora é $, playboy. Ou paga ou apanha.', 'Tá achando que a rua é tua? $, agora!', 'Passa $ que a gente deixa você ir.'],
    gangPaid: ['Aí sim. Some daqui.', 'Da próxima, paga de primeira.'],
    fight: ['Então vai apanhar!', 'PEGA ELE!', 'Vai aprender a pagar!'],
    run: ['Corre, covarde!', 'Isso, vaza! E não volta!'],
    bye: ['Vai com Deus, patrão! Pode vir… pode vir…', 'Valeu, chefe! Volta sempre!'],
};

// --- FLANELA: o guardador na rua (e o bando dele), fora do NavMesh. Fases: 'guard' (a postos no meio da rua) · 'come' (vai até você) ·
// 'ask' (cobrando) · 'back' (volta ao posto) · 'wait' (espera você virar as costas) · 'key' (risca o carro) · 'join' (cerca você) · 'kick'
// (você entrou no carro: chuta a porta) · 'fight' (FightState) · 'flee' / 'leave' (corre / anda até a calçada e volta a ser pedestre). ---
class GuardState extends FightState {
    constructor(npc, zone) {
        super(npc, null, { armed: Math.random() < Config.flanelinha.bat && Temper.has(npc, 'bat') ? 'bat' : null });
        this.name = 'FLANELA';
        this.zone = zone; this.slot = null; this.phase = 'guard';
        this.t = 0; this.sayT = 1; this.thanks = 0; this.rant = 0; this.ring = 0;
        this.guiding = false; this.grudgeCar = null; this.side0 = 1; this.lookT = 0;
    }
    enter() {}                                                                   // (volta para cá depois da queda: continua de onde estava)
    get game() { return this.npc.ctx.game; }
    to(phase) { if (this.phase === 'fight') FightState.live.delete(this); this.phase = phase; this.name = phase === 'fight' ? 'FIGHT' : 'FLANELA'; this.t = 0; this.clip = this.clipW = null; this.attackT = this.stagger = 0; this.path = null; this.guiding = false; this._route = this._cars = null; }

    // O lugar dele: no eixo da rua, ao lado da vaga; orientando (`ahead`), à frente dela, fora do caminho do carro; com carro do trânsito
    // chegando (`aside`), dentro da vaga, para ele passar.
    static post(Z, S, ahead = false, aside = false) {
        const { u } = ParkingZones.local(Z, S.x, S.z), d = S.dx * Z.tx + S.dz * Z.tz, a = ahead ? u + d * 7 : u, o = ahead ? 0.5 : aside ? S.line + 0.5 : 0;
        return { x: Z.ox + Z.tx * a + Z.tz * S.side * o, z: Z.oz + Z.tz * a - Z.tx * S.side * o };
    }

    update(dt) {
        const npc = this.npc, g = this.game;
        this.t += dt; this._dt = dt; this.sayT -= dt;
        if (this.phase === 'fight') { this._fight(g, dt); return; }
        if (this.thanks > 0) this.thanks -= dt;
        if (this.rant > 0) this.rant -= dt;
        if (this.attackT > 0 && (this.attackT -= dt) <= 0) this.clip = this.clipW = null;
        if (this.stagger > 0) { this.stagger -= dt; this._stop(); return; }
        if (this._dodgeCar(g, dt)) return;
        switch (this.phase) {
            case 'guard': return this._guard(g);
            case 'back': return this._back(g);
            case 'come': return this._come(g);
            case 'ask': return this._ask(g);
            case 'wait': return this._wait(g);
            case 'key': return this._key(g);
            case 'join': return this._join(g);
            case 'kick': return this._kick(g);
            case 'flee': case 'leave': return this._away();
        }
        npc._freeV = 0;
    }

    // ------------------------------------------------------------------ andar
    // Anda até (x, z) contornando os carros parados. Travou num muro ou num poste: vai pelos pontos do caminho da malha.
    _walk(x, z, speed) {
        const p = this.npc.position, far = hypot(x - p.x, z - p.z), K = this._stuck || (this._stuck = { t: 0, x: p.x, z: p.z });
        if ((K.t += this._dt) > 0.7) {
            if (far > 1.5 && hypot(p.x - K.x, p.z - K.z) < speed * 0.2) this._route = { L: (this.game.nav.findPath(p.x, p.z, x, z) || []).filter((q) => !GuardState.onCar(this.game.traffic.vm.vehicles, q)), x, z };
            K.t = 0; K.x = p.x; K.z = p.z;
        }
        const R = this._route;
        let to = { x, z };
        if (R) {
            while (R.L.length && hypot(R.L[0].x - p.x, R.L[0].z - p.z) < 0.6) R.L.shift();
            if (!R.L.length || hypot(R.x - x, R.z - z) > 5) this._route = null; else to = R.L[0];
        }
        const q = this._via(p, to);
        this._go(q.x, q.z, speed);
        return far;
    }
    // O próximo ponto até `to` por entre os carros: o caminho mais curto pelos cantos deles (refeito a cada 0,4 s ou quando o alvo anda).
    _via(p, to) {
        const V = this._cars || (this._cars = { t: 0, L: [], x: 0, z: 0 });
        V.t -= this._dt;
        while (V.L.length && hypot(V.L[0].x - p.x, V.L[0].z - p.z) < 0.12) V.L.shift();
        if (V.t <= 0 || hypot(V.x - to.x, V.z - to.z) > 0.8) { V.t = 0.4; V.x = to.x; V.z = to.z; V.L = GuardState.around(this.game.traffic.vm.vehicles, p, to); }
        return V.L[0] || to;
    }
    static onCar(cars, q) {
        return cars.some((c) => {
            const dx = q.x - c.position.x, dz = q.z - c.position.z;
            if (Math.abs(dx) > 7 || Math.abs(dz) > 7) return false;
            const f = c.fwdToRef(GuardState._f);
            return Math.abs(dx * f.z - dz * f.x) < c.halfW + 0.42 && Math.abs(dx * f.x + dz * f.z) < c.halfLen + 0.42;
        });
    }
    // Pontos de desvio de `a` até `b` (vazio = linha reta livre).
    static around(cars, a, b) {
        const B = [], R = 15, G = 0.42;
        for (const c of cars) {
            const p = c.position;
            if (c.isBike || c.isBoat || c.speed > 2 || (Math.abs(p.x - a.x) > R || Math.abs(p.z - a.z) > R)) continue;
            const f = c.fwdToRef(GuardState._f), l = Math.hypot(f.x, f.z) || 1;
            B.push({ x: p.x, z: p.z, fx: f.x / l, fz: f.z / l, W: c.halfW + G, L: c.halfLen + G });
        }
        const lx = (o, q) => (q.x - o.x) * o.fz - (q.z - o.z) * o.fx, lz = (o, q) => (q.x - o.x) * o.fx + (q.z - o.z) * o.fz;
        const at = (o, u, v) => ({ x: o.x + o.fz * u + o.fx * v, z: o.z - o.fx * u + o.fz * v }), inside = (o, q) => Math.abs(lx(o, q)) < o.W && Math.abs(lz(o, q)) < o.L;
        const cross = (o, p, q) => {                                             // (o segmento cruza a caixa?)
            const u0 = lx(o, p), v0 = lz(o, p), du = lx(o, q) - u0, dv = lz(o, q) - v0;
            let t0 = 0, t1 = 1;
            for (const [s, d, h] of [[u0, du, o.W - 0.02], [v0, dv, o.L - 0.02]]) {
                if (Math.abs(d) < 1e-5) { if (Math.abs(s) >= h) return false; continue; }
                const m = (-h - s) / d, n = (h - s) / d;
                t0 = Math.max(t0, Math.min(m, n)); t1 = Math.min(t1, Math.max(m, n));
            }
            return t1 > t0;
        };
        const out = [], bad = B.filter((o) => !inside(o, b)), free = (q) => !bad.some((o) => inside(o, q));
        const own = bad.find((o) => inside(o, a));
        let s = a;
        if (own) {                                                               // (encostado na lataria: primeiro sai para o lado livre)
            const u = lx(own, a), v = lz(own, a), e = 0.06, E = [at(own, own.W + e, v), at(own, -own.W - e, v), at(own, u, own.L + e), at(own, u, -own.L - e)].filter(free);
            s = E.sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
            if (!s) return out;
            out.push(s);
        }
        const see = (p, q) => !bad.some((o) => cross(o, p, q));
        if (see(s, b)) return out;
        const N = [s, b];
        for (const o of bad) for (const u of [-1, 1]) for (const v of [-1, 1]) { const q = at(o, u * (o.W + 0.08), v * (o.L + 0.08)); if (free(q)) N.push(q); }
        const D = N.map(() => Infinity), P = N.map(() => -1), done = N.map(() => false);
        D[0] = 0;
        for (;;) {
            let k = -1;
            for (let i = 0; i < N.length; i++) if (!done[i] && D[i] < Infinity && (k < 0 || D[i] < D[k])) k = i;
            if (k < 0) return out;                                               // (fechado por carros: vai reto)
            if (k === 1) break;
            done[k] = true;
            for (let i = 1; i < N.length; i++) { const d = D[k] + Math.hypot(N[i].x - N[k].x, N[i].z - N[k].z); if (!done[i] && d < D[i] && see(N[k], N[i])) { D[i] = d; P[i] = k; } }
        }
        const path = [];
        for (let k = P[1]; k > 0; k = P[k]) path.unshift(N[k]);
        return out.concat(path);
    }
    _face(q, k = 8) { const n = this.npc, p = n.position; n.heading = n._lerpAngle(n.heading, Math.atan2(q.x - p.x, q.z - p.z), 1 - Math.exp(-k * this._dt)); }

    // Carro vindo em cima dele: pula de lado.
    _dodgeCar(g, dt) {
        const p = this.npc.position;
        if (this._hop > 0) {
            this._hop -= dt;
            p.x += this._hx * 5 * dt; p.z += this._hz * 5 * dt;
            MapGeo.resolveCircle(p, Config.npc.radius);
            this.npc._freeV = 0;
            return true;
        }
        for (const c of g.traffic.vm.vehicles) {
            const q = c.position, dx = p.x - q.x, dz = p.z - q.z;
            if (Math.abs(dx) > 22 || Math.abs(dz) > 22 || (c.mode === 'parked' && !c.controlled)) continue;
            const v = c.velocity, s = Math.hypot(v.x, v.z);
            if (s < 2.5) continue;
            const al = (dx * v.x + dz * v.z) / s, lat = (dx * v.z - dz * v.x) / s;
            if (al < 0 || al > c.halfLen + 0.4 + s * 0.75 || Math.abs(lat) > c.halfW + 0.45) continue;
            const k = lat >= 0 ? 1 : -1;
            this._hx = v.z / s * k; this._hz = -v.x / s * k; this._hop = 0.35;
            this.npc.actor.play('leap', 'none', { restart: true });
            if (c.controlled && this.sayT < 2) { ParkingGuards.say(this.npc, ParkingGuards.LINES.dodge, { tone: 'angry' }); this.sayT = 4; }
            return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ a postos
    _guard(g) {
        const Z = this.zone, L = ParkingGuards.LINES, car = g.mode === 'car' && g.activeCar && !g.activeCar.isBoat ? g.activeCar : null, p = this.npc.position;
        if ((this.lookT -= this._dt) <= 0) { this.lookT = 0.5; this._pickSlot(g, Z, car); }
        const S = this.slot;
        if (!S) { this._stop(); return; }
        const near = car ? hypot(car.position.x - S.x, car.position.z - S.z) : Infinity;
        this.guiding = near < 34 && !this.parkedOk;
        const coming = g.traffic.vm.vehicles.some((c) => c !== car && c.mode === 'drive' && !c.controlled && hypot(c.position.x - p.x, c.position.z - p.z) < 26);
        const q = GuardState.post(Z, S, near < 15, coming), d = this._walk(q.x, q.z, flatDist(p, q) > 9 ? 3.4 : 1.5);
        if (d < 0.3) this._stop();
        const at = car || g.traffic.vm.vehicles.find((c) => c.mode === 'drive' && hypot(c.position.x - p.x, c.position.z - p.z) < 26) || null;
        this.target_ = at;
        if (this.npc._freeV === 0) this._face(at ? at.position : g.player.position, 5);
        if (this.sayT > 0) return;
        const seen = hypot(g.player.position.x - p.x, g.player.position.z - p.z);
        if (car && near < 11) {
            const c = this._fit(car, S);
            this.sayT = c === 'good' ? 6 : 1.8;
            ParkingGuards.say(this.npc, c === 'good' ? L.good : car.speed > 5 ? L.slow : L.guide, { ms: 1500 });
        } else if (car && near < 60) { this.sayT = 3.2; ParkingGuards.say(this.npc, L.shout, { ms: 2600, range: 75 }); }
        else if (seen < 40) { this.sayT = 6 + Math.random() * 5; ParkingGuards.say(this.npc, L.shout, { ms: 2600, range: 50 }); }
    }
    // A vaga que ele oferece: a livre mais perto do carro do jogador (a que está à frente, na mão dele, primeiro); parado nela, ela mesma.
    _pickSlot(g, Z, car) {
        this.parkedOk = !!car && !!this.slot && this._fit(car, this.slot) === 'good' && car.speed < 0.5;
        const free = Z.slots.filter((S) => { const c = ParkingZones.taken(g, S); return !c || c === car; });
        if (!car) { if (!this.slot || !free.includes(this.slot)) this.slot = free[Math.floor(Math.random() * free.length)] || null; return; }
        const f = car.fwdToRef(this._cf || (this._cf = new BABYLON.Vector3())), P = car.position;
        const cost = (S) => { const dx = S.x - P.x, dz = S.z - P.z, ah = dx * f.x + dz * f.z; return Math.hypot(dx, dz) + (ah < -2 ? 14 : 0) + (S.dx * f.x + S.dz * f.z < 0 ? 18 : 0) - (S === this.slot ? 7 : 0); };
        let best = null, bd = Infinity;
        for (const S of free) { const c = cost(S); if (c < bd) { bd = c; best = S; } }
        this.slot = best;
    }
    _fit(car, S) {
        const dx = car.position.x - S.x, dz = car.position.z - S.z, f = car.fwdToRef(this._cf || (this._cf = new BABYLON.Vector3()));
        return Math.abs(dx * S.dx + dz * S.dz) < 1.6 && Math.abs(dx * S.dz - dz * S.dx) < 1.1 && Math.abs(f.x * S.dx + f.z * S.dz) > 0.9 ? 'good' : 'no';
    }
    _back(g) {
        if (this.thanks > 0 || this.rant > 0) { this._stop(); this._face(g.player.position); return; }
        if (ParkingGuards.crew.get(this.zone.id) !== this) { this.leave(); return; }
        this.to('guard');
    }

    // ------------------------------------------------------------------ a cobrança
    _come(g) {
        const q = g.mode === 'car' && g.activeCar ? g.activeCar.position : g.player.position;
        if (this._walk(q.x, q.z, 4.2) < (g.mode === 'car' ? 2.6 : 2.0)) { if (g.mode === 'player') this.to('ask'); else this._stop(); }
    }
    _ask(g) {
        const q = g.player.position, d = flatDist(this.npc.position, q);
        if (d > 2.6) this._walk(q.x, q.z, d > 6 ? 4.0 : 2.0); else { this._stop(); this._face(q); }
        if (this.t > 5 && this.sayT <= 0) { this.sayT = 5; ParkingGuards.say(this.npc, ParkingGuards.LINES.nag, { tone: 'talk' }); }
    }
    // Com raiva do carro: disfarça ali perto e, quando você se afasta (ou não está vendo), vai lá riscar.
    _wait(g) {
        const c = this.grudgeCar, P = g.player.position;
        if (!c || c.controlled || c.wrecked || c.destroyed || c.keyed) { this.grudgeCar = null; this.to('back'); return; }
        this._stop();
        if (this.rant > 0) { this._face(P); return; }
        const d = flatDist(P, c.position);
        if (this.t > 3 && (d > 14 || (this.t > 20 && d > 7))) this.to('key');
    }
    // Anda rente à lataria, de trás para a frente, com a chave na mão.
    _key(g) {
        const c = this.grudgeCar;
        if (!c || c.controlled || c.destroyed || this.t > 40) { this.grudgeCar = null; this.to('back'); return; }
        const f = c.fwdToRef(this._cf || (this._cf = new BABYLON.Vector3())), p = this.npc.position, W = c.halfW + 0.45, at = (x, z) => ({ x: c.position.x + f.z * x + f.x * z, z: c.position.z - f.x * x + f.z * z });
        if (!this.path) { const s = (p.x - c.position.x) * f.z - (p.z - c.position.z) * f.x >= 0 ? 1 : -1; this.path = [at(s * W, -c.halfLen * 0.85), at(s * W, c.halfLen * 0.8)]; this.leg = 0; }
        const q = this.path[this.leg];
        if (!this.leg) { if (this._walk(q.x, q.z, 1.8) < 0.35) { this.leg = 1; AudioFX.squeal(p.x, p.z, 0.12); } return; }
        this._go(q.x, q.z, 0.8);
        if (flatDist(p, q) > 0.3) return;
        ParkingGuards.scratch(c);
        this.grudgeCar = null;
        this.to('back');
    }

    // ------------------------------------------------------------------ o bando
    _join(g) {
        const P = g.player.position, a = this.ring * 2.1 + 0.4, x = P.x + Math.sin(a) * 1.9, z = P.z + Math.cos(a) * 1.9, d = this._walk(x, z, flatDist(this.npc.position, P) > 5 ? 4.6 : 1.8);
        if (d < 0.45) { this._stop(); this._face(P); }
    }
    _kick(g) {
        const c = g.activeCar, p = this.npc.position;
        if (!c) return;
        const f = c.fwdToRef(this._cf || (this._cf = new BABYLON.Vector3())), s = this.ring % 2 ? 1 : -1, o = c.halfW + 0.65, u = (this.ring - 1) * 0.8;
        const x = c.position.x + f.z * o * s + f.x * u, z = c.position.z - f.x * o * s + f.z * u;
        if (this._walk(x, z, 4.6) > 0.6) return;
        this._stop(); this._face(c.position, 14);
        if (this.attackT > 0 || (this.cd -= this._dt) > 0 || !this.npc.actor.play('kick', 'none', { restart: true })) return;
        this.clip = 'kick'; this.clipW = 'none'; this.attackT = this._dur(0.58); this.cd = 0.9 + Math.random() * 0.7;
        g._delayed.push({ t: 0.23, fn: () => {
            if (this.clip !== 'kick' || !this.npc.alive || this.npc.rag || flatDist(this.npc.position, c.position) > 3.2) return;
            c.takeDamage(2.5, 'npc');
            g.combat.spark((c.position.x + p.x) / 2, 0.8, (c.position.z + p.z) / 2, [1, 0.9, 0.5]);
            AudioFX.hit(c.position.x, c.position.z);
            if (g.camera && c === g.activeCar) g.camera.shake(0.12);
        } });
    }
    fight(foe) {
        this.to('fight');
        this.foe = foe; this.timer = 12 + Math.random() * 6; this.cd = 0.2 + Math.random() * 0.5;
        FightState.live.add(this);
    }
    _fight(g, dt) { super.update(dt); }
    _quit(lost) { if (lost) this._flee(this.foe ? this.foe.position : this.npc.position); else this.leave(); }
    _yield() { this._quit(true); }

    // ------------------------------------------------------------------ apanhou, levou susto, caiu
    onHurt() {
        const npc = this.npc, g = this.game;
        if (this.phase === 'fight') { super.onHurt(); return; }
        if (/^(flee|leave)$/.test(this.phase)) { this.stagger = 0.3; return; }
        const attack = Temper.attackOf(npc._hitKind);
        if (!attack || npc._hitBy !== 'player') { this.stagger = 0.4; return; }
        // de mão limpa ou com o bando junto, ele encara; sozinho contra arma, corre
        const gang = ParkingGuards.bill && ParkingGuards.bill.gang.length > 0;
        if (npc.hp > npc.maxHp * 0.35 && attack !== 'gun' && (gang || attack === 'hand')) { ParkingGuards.provoked(g, this); this.stagger = 0.4; }
        else this._flee(npc.threat);
    }
    scare(threat, force) {
        if (/^(fight|flee)$/.test(this.phase) && !force) return;
        const B = ParkingGuards.bill;
        if (!force && B && B.phase === 'gang' && !this.game.inventory.isGun(this.game.player.weapon)) return;
        this._flee(threat);
    }
    getUp() {
        const npc = this.npc;
        if (npc._rage !== this || !npc.alive) return false;
        npc.free = npc.free || {};
        npc.actor.play('idle', 'none', { restart: true });
        npc.fsm.setState(this);
        if (npc.hp < npc.maxHp * 0.35) this._flee(npc.threat);
        else if (npc._hitBy === 'player' && this.phase !== 'fight') ParkingGuards.provoked(this.game, this);
        else if (this.phase === 'fight') FightState.live.add(this);
        return true;
    }

    // ------------------------------------------------------------------ ir embora
    _flee(threat) {
        const p = this.npc.position, ax = p.x - threat.x, az = p.z - threat.z, l = hypot(ax, az) || 1;
        this.to('flee'); this.grudgeCar = null;
        this.from = { x: threat.x, z: threat.z };
        this.out = this.npc.nav.closestPoint(new BABYLON.Vector3(p.x + ax / l * 7, 0, p.z + az / l * 7));
    }
    leave() {
        const p = this.npc.position;
        this.to('leave');
        this.out = this.npc.nav.closestPoint(new BABYLON.Vector3(p.x, 0, p.z));
    }
    _away() {
        const npc = this.npc, run = this.phase === 'flee', q = this.out;
        if (q && this.t < 7 && this._walk(q.x, q.z, run ? Config.npc.fleeSpeed : 1.6) > 0.5) return;
        npc._rage = null;                                                        // (na calçada: volta a ser um pedestre — ParkingGuards._keep o tira da lista)
        npc.leaveFree();
        if (run) npc.panic(new BABYLON.Vector3(this.from.x, 0, this.from.z), true); else npc.toWander();
    }

    // ------------------------------------------------------------------ desenho
    anim(speed) {
        if (this.phase === 'fight' || this.stagger > 0) return super.anim(speed);
        if (this._hop > 0) return { clip: 'leap', fb: 'scared', rate: 1 };
        if (this.clip) return { clip: this.clip, w: this.clipW || 'none', rate: 1 };
        if (speed > 0.5) {
            if (this.phase === 'flee') return { clip: 'scared', rate: Math.max(0.5, speed / Config.anim.run) };
            const run = speed > 2.6;
            return { clip: run ? 'run' : 'walk', rate: Math.max(0.5, speed / (run ? Config.anim.run : Config.anim.walk)) };
        }
        if (this.thanks > 0) return { clip: 'fr_joia', fb: 'idle', rate: 1 };
        if (this.rant > 0) return { clip: 'fr_brabo', fb: 'idle', rate: 1 };
        if (this.phase === 'ask') return { clip: 'fl_cobra', fb: 'idle', rate: 1 };
        if (this.phase === 'join') return { clip: this.ring ? 'idle' : 'fr_brabo', fb: 'idle', rate: 1 };
        if (this.phase !== 'guard' || !this.slot) return { clip: 'idle', rate: 1 };
        const car = this.guiding && this.target_ && this.target_.controlled ? this.target_ : null, d = car ? hypot(car.position.x - this.slot.x, car.position.z - this.slot.z) : Infinity;
        if (this.parkedOk) return { clip: 'fl_para', fb: 'fr_joia', rate: 1 };
        return d < 13 ? { clip: 'fl_vem', fb: 'fr_wave', rate: 1 } : { clip: 'fl_chama', fb: 'fr_wave', rate: 1 };
    }
}
function flatDist(a, b) { return hypot(a.x - b.x, a.z - b.z); }
GuardState._f = new BABYLON.Vector3();
