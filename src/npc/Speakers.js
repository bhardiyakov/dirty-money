// ============================================================================
// Speakers — QUALQUER NPC do jogo como alguém com quem se conversa. Cada tipo de gente é feito de um jeito (o pedestre do NPCManager tem
// máquina de estados; o figurante é só um desenho; o policial e o traficante são PoliceOfficer; quem está na loja é um agente do
// ShopLife; o motorista está dentro do carro), e o Talk precisa de uma coisa só: um FALANTE.
//
//   falante = { kind, role, ref, key, label, sub, pos() → {x, z}, anchor (onde nasce o balão — Bubbles), alive(), hold(who, life, approach),
//               held(), release() }
//     kind  'ped' (pedestre / gente de evento) · 'by' (figurante: ambulante, samba, pregação, turista, mototaxista…) · 'cop' · 'gang'
//           · 'shop' (atendente / cliente) · 'driver' · 'persona' (Seu Zé, Tia Nena…: o FALAR deles é o Personas)
//     role  a etiqueta que escolhe o assunto (Talk.REMARKS: tags) — pedestre, evento, figurante, policial, traficante, atendente,
//           cliente, motorista, personagem
//   hold:  o pedestre à toa PARA e vira para você (TalkState); quem está ocupado (dançando no baile, jogando a pelada, atendendo no
//          balcão, dirigindo, de serviço) responde DE ONDE ESTÁ, sem largar o que faz — nada de tirar o dançarino da dança.
//
//   Speakers.of(ref)            o falante de um pedestre / figurante / … (também para os testes)
//   Speakers.around(g, range)   todos os falantes até `range` m do jogador (o toque escolhe entre eles — ui/TouchNpc.js)
// ============================================================================

const Speakers = {
    // estados do pedestre em que ele está "à toa" e pode parar para conversar (os outros respondem de onde estão)
    IDLE_STATES: ['WANDER', 'IDLE', 'SIT', 'CHAT', 'LOOK'],
    BUSY_STATES: ['FIGHT', 'SURRENDER', 'MUG', 'SWIM', 'FLEE', 'HURT', 'TALK'],

    of(ref, g = window.game) {
        if (!ref) return null;
        if (ref._spk) return ref._spk;
        if (ref.fsm && ref.nav && !ref.spec) return this._ped(ref, g);
        if (ref.spec && ref.kind) return this._officer(ref, g);
        return null;
    },

    _base(kind, role, ref, key, label, sub, pos, anchor, alive) {
        return { kind, role, ref, key, label, sub, pos, anchor, alive, hold: () => false, held: () => true, release: () => {} };
    },

    // ------------------------------------------------------------------ pedestre (e gente de evento: baile, pelada, torcida, rodas)
    _ped(n, g) {
        const ev = !!n.free || !!n.party;
        const S = this._base('ped', ev ? 'evento' : 'pedestre', n, 'ped' + n.id, ev ? 'Na festa' : 'Pedestre', '', () => n.position, n,
            () => n.alive && !n.rag);
        S.idle = () => !ev && !n.free && this.IDLE_STATES.includes(n.fsm.name);
        S.busy = () => this.BUSY_STATES.includes(n.fsm.name) || !!n._rage || !!n.surrendered;
        S.hold = (who, life, approach) => {
            if (typeof TalkState === 'undefined' || !(S.idle() || (!ev && n.fsm.current instanceof TalkState))) { S._inPlace = true; return true; }      // (já parado conversando: renova)
            S._inPlace = false; n.fsm.setState(new TalkState(n, who, life, approach)); return true;
        };
        S.held = () => S._inPlace || n.fsm.current instanceof TalkState;
        S.release = () => { if (!S._inPlace && n.alive && n.fsm.current instanceof TalkState) n.toWander(); };
        return (n._spk = S);
    },

    // ------------------------------------------------------------------ figurante (Bystanders: ambulante, samba, pregação, turista, mototaxista…)
    _by(b, g) {
        const a = b.actor;
        const S = this._base('by', 'figurante', b, 'by' + (a.uniqueId || a.id || Bystanders.list.indexOf(b)), 'Figurante', '', () => b.position, a,
            () => b.alive && !b.gone);
        return (b._spk = S);
    },

    // ------------------------------------------------------------------ policial e traficante (PoliceOfficer: o traficante é owner 'gang')
    _officer(o, g) {
        const gang = o.spec.owner === 'gang';
        const S = this._base(gang ? 'gang' : 'cop', gang ? 'traficante' : 'policial', o, (gang ? 'gang' : 'cop') + o.id,
            gang ? 'Traficante' : o.kind === 'swat' ? 'Tático' : o.kind === 'army' ? 'Soldado' : 'Policial', gang ? 'da boca' : 'de serviço',
            () => o.position, () => { const p = o.position; return p ? { x: p.x, z: p.z } : null; }, () => o.alive);
        return (o._spk = S);
    },

    // ------------------------------------------------------------------ quem está na loja (ShopLife: atendente e clientes)
    _shop(ag) {
        const staff = ag.role !== 'customer';
        const S = this._base('shop', staff ? 'atendente' : 'cliente', ag, 'shop' + ag.id, staff ? 'Atendente' : 'Cliente', '',
            () => ag.actor && ag.actor.mesh ? ag.actor.mesh.position : { x: ag.x, z: ag.z }, ag.actor, () => !!ag.actor && ag.fade > 0.5 && !ag.actor._taken);
        return (ag._spk = S);
    },

    // ------------------------------------------------------------------ motorista (conversa pela janela, com o carro parado)
    _driver(car) {
        const S = this._base('driver', 'motorista', car, 'car' + car.id, 'Motorista', car.spec ? car.spec.name : '', () => car.position, car,
            () => !car.destroyed && car.driver !== false && !car.wrecked);
        return (car._spk = S);
    },

    // ------------------------------------------------------------------ Seu Zé, Tia Nena… (o FALAR é deles: Personas)
    _persona(id) {
        const a = Personas.actors[id], D = Personas.DEFS[id], r = Personas.R(id);
        return this._base('persona', 'personagem', id, 'persona' + id, r.talks ? D.name : `${D.art} ${D.role.toLowerCase()}`, D.role,
            () => a.actor.mesh.position, a.actor, () => !!Personas.actors[id]);
    },

    // Todos os falantes até `range` m do jogador (no mesmo nível dele). Dentro de loja/casa só quem está lá dentro.
    around(g, range) {
        const P = g.player.position, out = [], near = (p) => p && hypot(p.x - P.x, p.z - P.z) <= range;
        const inside = typeof Interiors !== 'undefined' && Interiors.active;
        if (inside) {
            if (typeof ShopLife !== 'undefined' && ShopLife.active) for (const ag of ShopLife.agents) { const S = ag._spk || this._shop(ag); if (S.alive() && near(S.pos())) out.push(S); }
            return out;
        }
        if (g.npcManager) for (const n of g.npcManager.npcs) {
            if (!n.alive || n.rag || (typeof Vehicle !== 'undefined' && Vehicle.sameLevel && !Vehicle.sameLevel(n, g.player))) continue;
            if (near(n.position)) out.push(this.of(n, g));
        }
        if (typeof Bystanders !== 'undefined') for (const b of Bystanders.live()) { if (!b.alive) continue; const S = b._spk || this._by(b, g); if (near(S.pos())) out.push(S); }
        const pm = g.policeManager;
        if (pm) for (const o of pm.officers) if (o.alive && near(o.position)) out.push(this.of(o, g));
        if (g.gangs) for (const o of g.gangs.members) if (o.alive && near(o.position)) out.push(this.of(o, g));
        if (g.vehicleManager) for (const car of g.vehicleManager.vehicles) {
            if (car.driver === false || car.destroyed || car.isBoat || car === g.activeCar || !near(car.position)) continue;
            if (Math.abs(car.speed || 0) > 2) continue;                                                // (passando a 40 por hora, não dá papo)
            out.push(car._spk || this._driver(car));
        }
        if (typeof Personas !== 'undefined') for (const id of Object.keys(Personas.actors || {})) { const a = Personas.actors[id]; if (a && a.actor && a.actor.mesh && near(a.actor.mesh.position)) out.push(this._persona(id)); }
        return out;
    },
};
