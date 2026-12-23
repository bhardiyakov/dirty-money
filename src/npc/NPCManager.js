// ============================================================================
// NPCManager — cria/atualiza os pedestres e cuida do que eles PERCEBEM:
//   - Violência (soco, chute, taco, assalto): quem VÊ (linha de visada) foge.
//   - Tiro: quem OUVE (raio grande, sem precisar ver) foge.
//   - Perseguição policial: viatura/policial em CHASE e o jogador PROCURADO
//     assustam quem estiver perto e enxergando.
//   - Contágio: pânico se espalha para vizinhos próximos (efeito manada).
// A mecânica-base de furto continua por distância (Vector3.Distance).
// Who appears, where and how many: src/population (PedestrianSystem). This class owns the POOL: recruit() / park().
// ============================================================================

class NPCManager {
    // ctx = { signals } (serviços do mundo repassados aos pedestres).
    constructor(scene, nav, sprites, ctx) {
        this.scene = scene;
        this.nav = nav;
        this.sprites = sprites;
        this.ctx = ctx;
        this.npcs = [];                    // people in the world now
        this.parked = [];                  // people waiting in the pool: hidden, out of the crowd
        this.focus = null;                 // pedestre escolhido no toque (ui/TouchNpc.js): o assalto, o furto e a ajuda miram nele
        this._perceiveTimer = 0;
    }

    // ------------------------------------------------------------- POOL
    // Loading: creates the pool and populates the surroundings of the player.
    spawn(count = Config.npc.count) {
        for (let i = 0; i < count; i++) this._create();
        PedestrianSystem.attach(this);
        PedestrianSystem.fill();
    }
    _create() {
        const f = this.nav.focus, npc = new NPC(this.scene, this.nav, this.nav.closestPoint(new BABYLON.Vector3(f.x, 0, f.z)), this._nextId = (this._nextId || 0) + 1, this.sprites, this.ctx, null);
        npc.pool = this;                   // (dead, he comes back here: NPC.respawn)
        this.npcs.push(npc);
        this.park(npc);
    }
    // Somebody out of the pool, visible but still nowhere: the caller places him (NPC.relocate). null = everybody is in the street.
    recruit() {
        if (!this.parked.length && this._nextId < PEDESTRIAN_HARD_CAP + 12) this._create();      // (+12: flanelinhas, who are outside the cap)
        const npc = this.parked.pop();
        if (!npc) return null;
        this.npcs.push(npc);
        npc.actor.setVisible(true);
        return npc;
    }
    // Back to the pool: leaves the world at once and will return as somebody else.
    park(npc) {
        const i = this.npcs.indexOf(npc);
        if (i < 0) return;
        if (!npc.pool) { this.removeNpc(npc); return; }
        this.npcs.splice(i, 1);
        npc.restoreLook();
        npc.fsm.setState(new IdleState(npc));                    // (leaves the current state properly: bench, towel, bus stop)
        npc._clearActivity();
        if (npc.index >= 0) { this.nav.crowd.removeAgent(npc.index); npc.index = -1; }
        npc.waiting = null; npc.crossing = null; npc.role = null;
        npc.beggar = false; npc._given = false; npc.mugger = false; npc.thief = false; npc.pickpocketed = false;
        npc.flanelinha = null; npc.actor._flanelinha = false;
        npc.homeRegion = undefined; npc.outfitKey = null; npc.restAfter = 0; npc._fresh = 0; npc._lodDt = 0; npc._rainT = null;
        npc.hp = npc.maxHp;
        npc.actor.setVisible(false);
        if (this.focus === npc) this.focus = null;
        this.parked.push(npc);
    }
    // Share of people the automatic quality (AutoQuality 'gente') and the city-life setting allow, 0..1.
    qualityScale() { return Math.min(this.thinK === undefined ? 1 : this.thinK, typeof Life !== 'undefined' ? Life.thinK() : 1); }

    // Remove um pedestre de vez (a turma do baile, da pelada): sai do crowd e some do mundo.
    removeNpc(npc) {
        const i = this.npcs.indexOf(npc);
        if (i >= 0) this.npcs.splice(i, 1);
        if (npc.free) { try { npc._clearActivity(); } catch (e) { /* ok */ } }
        if (npc.index >= 0) { this.nav.crowd.removeAgent(npc.index); npc.index = -1; }
        npc.alive = false;
        if (npc.actor) npc.actor.dispose();
        if (npc.transform) npc.transform.dispose();
    }
    // A câmera de agora: a matriz vista×projeção e onde ela está. (Até onde se enxerga gente: o esmaecer da vida — Zones.life.)
    _viewer() {
        const C = typeof CompassCamera !== 'undefined' && CompassCamera.current, cam = C && C.camera;
        if (!cam || C.flat) return null;
        const t = performance.now();
        if (this._vw && t - this._vw.t < 150) return this._vw;
        const chase = C.chase > 0.5;
        return (this._vw = { t, M: cam.getViewMatrix().multiply(cam.getProjectionMatrix()), vp: new BABYLON.Viewport(0, 0, 1, 1), cam: cam.position.clone(), chase });
    }
    // O ponto do chão (a 1 m de altura, no relevo daquele lugar) aparece na tela? Projeta na tela: dentro do retângulo, na frente da
    // câmera e aquém do fim do esmaecer da vida (Zones.life: além dele ninguém é desenhado — a névoa da paisagem fica bem mais longe).
    // (mx: a folga dos lados, em fração da largura da tela — 0,3 = "logo ali fora da beirada")
    _inView(x, z, V = this._viewer(), mx = 0.02) {
        if (!V) return false;
        if (V.chase && typeof Zones !== 'undefined' && Zones.life(x, z) < 0.03) return false;
        const p = this._vp || (this._vp = new BABYLON.Vector3()), o = this._vo || (this._vo = new BABYLON.Vector3());
        p.set(x, (typeof Relief !== 'undefined' && Relief.on ? Relief.at(x, z) : 0) + 1, z);
        BABYLON.Vector3.ProjectToRef(p, BABYLON.Matrix.IdentityReadOnly, V.M, V.vp, o);
        return o.z > 0 && o.z < 1 && o.x > -mx && o.x < 1 + mx && o.y > -0.02 && o.y < 1.02 && !Occlusion.point(x, p.y, z);      // (atrás de um prédio não é visto)
    }
    // env = { playerPos, wanted (nível), chasers: [{ position, car: bool }] }
    update(dt, env) {
        this._rain(dt);
        // Zonas (core/Spatial.js): pedestre na tela roda FSM/sprite todo quadro; perto da tela, a cada 3; longe ("dormindo"), a cada 8 —
        // escalonado por id, com o dt somado. O crowd do Recast continua movendo todos; só a lógica e a animação (invisíveis) espaçam.
        const halfFar = Config.perf.halfFar, F = env && env.playerPos, fx = F ? F.x : Zones.cx, fz = F ? F.z : Zones.cz, hR = Config.perf.halfFarR || 22, hR2 = hR * hR;
        for (const npc of this.npcs.slice()) {                    // (a copy: update may park people)
            if (npc.alive && !npc.rag && npc.state !== 'FLEE' && npc.state !== 'HURT') {
                if (Zones.asleep(npc.position.x, npc.position.z)) {           // fora da bolha acordada: quase dorme — lógica ~1×/s (para continuar
                    npc._lodDt = (npc._lodDt || 0) + dt;                         // passeando e voltar a cruzar a tela), sem animação no meio
                    if (!Zones.every(npc.id, 2, 3, 30)) continue;
                    npc.update(Math.min(npc._lodDt, 1)); npc._lodDt = 0;
                    continue;
                }
                if (npc._fresh > 0) npc._fresh -= dt;                                  // (quem acabou de entrar em cena: lógica inteira por 3 s)
                const tier = npc._fresh > 0 ? Zones.tier(npc.position.x, npc.position.z) : Zones.tierSeen(npc.position.x, npc.position.z, fx, fz);
                if (tier > 0) {
                    npc._lodDt = (npc._lodDt || 0) + dt;
                    if (!Zones.every(npc.id, tier)) continue;
                    npc.update(Math.min(npc._lodDt, 0.4)); npc._lodDt = 0;
                    continue;
                }
                // NA TELA mas longe do jogador (aparelho fraco — Config.perf.halfFar): a lógica e a animação a cada 2 quadros, com o dt
                // somado; o boneco segue o agente da navegação todo quadro (o passo continua liso, só a pose anda a 15 Hz)
                if (halfFar && !npc.free) {
                    const dx = npc.position.x - fx, dz = npc.position.z - fz;
                    if (!(npc._fresh > 0) && dx * dx + dz * dz > hR2 && ((Zones.frame + (npc.id | 0)) & 1)) { npc._lodDt = (npc._lodDt || 0) + dt; npc.actor.setPosition(npc.transform.position.x, npc.transform.position.z); continue; }
                }
            }
            if (npc._lodDt) { npc.update(npc._lodDt + dt); npc._lodDt = 0; } else npc.update(dt);
        }
        PedestrianSystem.update(dt);
        if (env) this._perceive(dt, env);
        if (F) this._ambient(dt, F);
    }
    // FALAS DO LUGAR: de tempos em tempos (~7–14 s) alguém sozinho e à toa perto do jogador (deitado na areia, nadando, no banco, no
    // ponto, andando devagar) solta uma frase do lugar onde está (Dialogues.ambient: na praia, de mar e sol; no parque, de cachorro e
    // sombra; no porto, de navio). Não interrompe conversa, briga nem fuga; o balão segue o ouvido do jogador (Bubbles).
    _ambient(dt, P) {
        if (typeof Dialogues === 'undefined' || typeof Bubbles === 'undefined') return;
        if ((this._ambT = (this._ambT == null ? 5 : this._ambT) - dt) > 0) return;
        this._ambT = 7 + Math.random() * 7;
        const busy = new Set(['FLEE', 'HURT', 'FIGHT', 'MUG', 'SURRENDER', 'RAGE', 'SHELTER', 'TALK', 'CHAT']);
        const C = this.npcs.filter((n) => n.alive && !n.rag && !busy.has(n.state) && !n.party && (typeof Talk === 'undefined' || !Talk.cur || Talk.cur.n !== n)
            && (n.position.x - P.x) ** 2 + (n.position.z - P.z) ** 2 < 15 * 15 && (n.position.x - P.x) ** 2 + (n.position.z - P.z) ** 2 > 2.5 * 2.5);
        if (!C.length) return;
        const n = C[Math.floor(Math.random() * C.length)], g = window.game;
        const t = Dialogues.ambient(Dialogues.context(g, n.position.x, n.position.z));
        if (t) Bubbles.say(n, t, { ms: 2600, key: 'amb' + n.id });
    }
    // Um pedestre do pool vira OUTRA pessoa por um tempo (o motorista de uma briga de trânsito — RoadRage; o flanelinha). Somebody from the
    // pool if the cap allows; otherwise the farthest calm passer-by, out of sight first. `prefer(npc)` passa na frente. Sai do crowd
    // (npc.free) e vai para (x, z). null = ninguém disponível.
    borrow(x, z, prefer = null) {
        const best = (PedestrianSystem.activeCount < PedestrianSystem.maxActive && this._newcomer(x, z, prefer)) || this._passerBy(prefer);
        if (!best) return null;
        best.fsm.setState(new IdleState(best));                 // (sai do estado de antes direito)
        best._clearActivity();
        best.waiting = null; best.crossing = null; best.fleeAge = 99;
        best.enterFree();
        best.transform.position.set(x, 0, z);
        best.hp = best.maxHp;
        if (best.actor) best.actor._born = performance.now();      // (outra pessoa, em outro lugar: entra esmaecendo)
        return best;
    }
    _newcomer(x, z, prefer) {
        const npc = this.recruit();
        if (!npc) return null;
        npc.transform.position.set(x, 0, z);
        const zone = RegionMap.zoneAt(x, z), regionId = npc.homeRegion = zone ? zone.regionId : RegionId.HighwaysAndBridges;
        for (let k = 0; k < 8; k++) {
            PedestrianSystem.dress(npc, Archetypes.pick(regionId, PedestrianSystem.hour(), Math.random()));
            if (!prefer || prefer(npc)) break;
        }
        return npc;
    }
    _passerBy(prefer) {
        const f = this.nav.focus, ok = (n) => n.alive && !n.rag && !n.party && !n.mugger && !n.thief && !n._rage && !n.free && n.index >= 0 && /^(WANDER|IDLE|JOG)$/.test(n.state);
        let best = null, bs = -Infinity;
        for (const n of this.npcs) {
            if (!ok(n)) continue;
            const sc = hypot(n.position.x - f.x, n.position.z - f.z) + (prefer && prefer(n) ? 1e4 : 0) + (this._inView(n.position.x, n.position.z) ? 0 : 1e3);
            if (sc > bs) { bs = sc; best = n; }
        }
        return best;
    }
    // Devolve um pedestre emprestado: some daqui e volta ao pool (o desenho de antes volta — NPC.restoreLook).
    release(npc) {
        if (!npc.alive || npc.rag) { npc._rage = null; return; }      // (o corpo / quem está voando segue o caminho normal)
        this.park(npc);
    }

    // ------------------------------------------------------------- chuva
    // Começou a chover: cada pedestre (escalonado em ~5 s; na garoa nem todos ligam) corre para um abrigo com vaga (shelter_slot: toldo
    // de loja, cobertura de posto — RoofState) ou, sem nenhum por perto, abre o guarda-chuva (ShelterState). Passou: volta à vida normal.
    _rain(dt) {
        const k = Weather.cur ? Weather.cur.k : 0;
        for (const npc of this.npcs) {
            if (k < 0.08) {
                npc._rainT = null;
                if (npc.umbrella) { npc.umbrella = false; if (npc.state === 'WANDER' && npc.role) npc.fsm.setState(npc._roleState()); }
                continue;
            }
            if (k < 0.2 || !npc.alive || npc.rag || npc.umbrella) continue;
            const st = npc.state;
            if (st === 'SHELTER' || st === 'FLEE' || st === 'HURT' || st === 'SURRENDER' || st === 'RAG' || st === 'DEAD' || st === 'RAGE' || st === 'FIGHT') continue;
            if (npc._rainT == null) npc._rainT = Math.random() * 5;
            npc._rainT -= dt;
            if (npc._rainT > 0) continue;
            if (Math.random() < Math.min(1, k * 2.2)) npc.fsm.setState((!PedestrianSystem.isIsolated(npc) && PedestrianSystem.roofFor(npc)) || new ShelterState(npc));
            else npc._rainT = 25;                                  // esse aguenta a chuva fina: reconsidera depois
        }
    }

    // ------------------------------------------------------------- percepção
    _sees(npc, pos) {
        return MapGeo.hasLineOfSight(npc.position.x, npc.position.z, pos.x, pos.z);
    }

    _perceive(dt, env) {
        this._perceiveTimer -= dt;
        if (this._perceiveTimer > 0) return;
        this._perceiveTimer = 0.3;
        const C = Config.npc;

        // Ameaças ativas: o procurado (você) e quem está te perseguindo.
        const sources = [];
        if (env.wanted > 0) sources.push({ pos: env.playerPos, r: C.wantedRadius });
        for (const ch of env.chasers) sources.push({ pos: ch.position, r: ch.car ? C.chaseRadiusCar : C.chaseRadiusOfficer });

        for (const npc of this.npcs) {
            if (!npc.alive || npc.state === 'HURT') continue;
            for (const s of sources) {
                if (BABYLON.Vector3.Distance(npc.position, s.pos) < s.r && this._sees(npc, s.pos)) {
                    npc.panic(s.pos);
                    break;
                }
            }
        }

        // Contágio: quem acabou de se assustar arrasta os vizinhos (grade espacial: só os pedestres das células em volta).
        const G = this._grid || (this._grid = new SpatialHash(C.herdRadius)), q = this._q || (this._q = []);
        G.clear();
        for (const n of this.npcs) if (n.alive) G.insert(n, n.position.x, n.position.z);
        for (const a of this.npcs) {
            if (!a.alive || a.state !== 'FLEE' || a.fleeAge > 1.2) continue;
            for (const b of G.query(a.position.x, a.position.z, C.herdRadius, q)) {
                if (b === a || !b.alive || b.state === 'FLEE' || b.state === 'HURT' || b._rage) continue;      // (o motorista da briga de trânsito não se assusta com quem passa correndo)
                if (BABYLON.Vector3.Distance(a.position, b.position) < C.herdRadius && Math.random() < C.herdChance) b.panic(a.threat);
            }
        }
    }

    // Tiro: todos que OUVEM (mesmo sem ver) entram em pânico.
    alertShot(pos) {
        const p = new BABYLON.Vector3(pos.x, 0, pos.z);
        for (const npc of this.npcs) {
            if (npc.alive && BABYLON.Vector3.Distance(npc.position, p) < Config.npc.shotRadius) npc.panic(p);
        }
        if (typeof StreetReact !== 'undefined' && window.game) StreetReact.onShot(window.game, pos);      // (e os motoristas que ouvem)
    }

    // Violência/assalto: só reage quem está perto E enxerga o local.
    // `except`: pedestre (ou lista) que não reage (a vítima do assalto, que já está rendida; o assaltante). Retorna quantos fugiram.
    alertViolence(pos, radius = Config.npc.violenceRadius, except = null) {
        const p = new BABYLON.Vector3(pos.x, 0, pos.z);
        let n = 0;
        for (const npc of this.npcs) {
            if (npc === except || (Array.isArray(except) && except.includes(npc))) continue;
            if (npc.alive && BABYLON.Vector3.Distance(npc.position, p) < radius && this._sees(npc, p)) { npc.panic(p); n++; }
        }
        return n;
    }

    // Pedestre mais próximo de `pos` (até `range`) que dá para abordar: vivo, de pé no NavMesh (não deitado/nadando),
    // à vista e que passa em `ok(npc)`. Usado pelo assalto e pelo furto.
    // who: quem procura (o jogador) — só vale quem está no mesmo nível dele (Vehicle.sameLevel: sob a ponte ≠ em cima dela).
    // focus: o pedestre que o jogador escolheu tocando nele (ui/TouchNpc.js) — se ele vale, é ele, mesmo que outro esteja mais perto.
    nearestTarget(pos, range, ok = null, who = null) {
        const f = this.focus;
        if (f && f.alive && !f.rag && !f.free && f.index >= 0 && (!ok || ok(f)) && (!who || Vehicle.sameLevel(f, who))
            && hypot(f.position.x - pos.x, f.position.z - pos.z) < range && this._sees(f, pos)) return f;
        let nearest = null, best = range;
        for (const npc of this.npcs) {
            if (!npc.alive || npc.rag || npc.free || npc.index < 0) continue;
            if (ok && !ok(npc)) continue;
            if (who && !Vehicle.sameLevel(npc, who)) continue;
            const d = hypot(npc.position.x - pos.x, npc.position.z - pos.z);
            if (d < best && this._sees(npc, pos)) { best = d; nearest = npc; }
        }
        return nearest;
    }

    get count() {
        return this.npcs.length;
    }

    get fleeingCount() {
        return this.npcs.reduce((n, npc) => n + (npc.alive && npc.state === 'FLEE' ? 1 : 0), 0);
    }

    // Quantos estão esperando o sinal abrir (para o HUD/debug).
    get waitingCount() {
        return this.npcs.reduce((n, npc) => n + (npc.waiting ? 1 : 0), 0);
    }
}
