// ============================================================================
// Rixa — a RIXA QUE CRESCE SOZINHA. Humilhar alguém na rua, matar, entregar um nome: às vezes a pessoa não esquece. Nasce um INIMIGO com
// nome, motivo, raiva e gente — e ele cresce:
//   • todo dia ele junta mais gente e mais raiva; quando está pronto, manda recado e o bonde te acha na rua (Submundo.Bondes);
//   • derrubar o bonde não acaba com nada: a raiva sobe, e quem morreu tem irmão, primo, pai — a rixa troca de nome e volta maior;
//   • saídas: fazer as PAZES (dinheiro e desculpa), levar para a IDEIA (irmão da facção: a disciplina decide), ou IR ATRÁS dele no
//     esconderijo e terminar — sabendo que alguém pode herdar. Muito tempo sem se cruzar, a raiva esfria.
//   • com muita raiva ele mira quem você ama (player/Familia.js).
// ============================================================================

const Rixa = Submundo.add('rixa', {
    tab: 'familia',
    fresh() { return { list: [], seq: 0, hist: [], won: 0 }; },
    MAX: 4,
    NAMES: ['Nego Zu', 'Tião Navalha', 'Marquinho Cicatriz', 'Dado', 'Josué', 'Beto Lagartixa', 'Everaldo', 'Cadu', 'Lelé', 'Wesley Bala', 'Toninho Prego', 'Gérson'],
    KIN: ['irmão', 'primo', 'cunhado', 'filho', 'compadre'],

    get(id) { return this.S.list.find((e) => e.id === id) || null; },
    _name() { const used = new Set(this.S.list.map((e) => e.name)); return Submundo.pick(this.NAMES.filter((n) => !used.has(n))) || 'Zé'; },
    add(name, why, people = 1, anger = 40) {
        if (this.S.list.length >= this.MAX) return null;
        const e = { id: 'x' + (++this.S.seq), name: name || this._name(), why, n: people, anger, day: Economy.day, due: Economy.day + Submundo.int(2, 4), hot: false, warned: false, spot: null, gen: 0, last: Economy.day };
        this.S.list.push(e);
        Submundo.log(this.S.hist, `😠 ${e.name} jurou você: ${why}.`);
        return e;
    },
    end(id, t) { const e = this.get(id); if (!e) return; this.S.list.splice(this.S.list.indexOf(e), 1); Bondes.remove('x' + id); if (t) Submundo.log(this.S.hist, t); },

    // ------------------------------------------------------------------ de onde nascem
    onTalk(S, out) {                                                          // (Talk: quem foi humilhado)
        const p = { insult: 0.12, fight: 0.18, armed: 0.2 }[out];
        if (!p || Economy.day < 1 || Math.random() > p) return;
        const e = this.add(null, out === 'armed' ? 'você apontou a arma na cara dele na frente dos outros' : 'você humilhou ele na rua', 1, 35);
        if (e) Submundo.flash(window.game, `😠 “Isso não vai ficar assim.” ${e.name} não vai esquecer`);
    },
    onEvent(g, e) {
        if (e.kind !== 'kill' || Economy.day < 1 || Math.random() > 0.2) return;
        const x = this.add(null, `você matou o ${Submundo.pick(this.KIN)} dele`, Submundo.int(1, 2), 55);
        if (x) g._delayed.push({ t: 8, fn: () => Submundo.flash(g, `😠 A vítima tinha família. ${x.name} está perguntando por você`) });
    },

    // ------------------------------------------------------------------ o tempo
    onNewDay(g) {
        if (Cadeia.inside()) return;
        for (const e of this.S.list.slice()) {
            if (Economy.day - e.last > 12) { e.anger -= 6; if (e.anger <= 10) { this.end(e.id, `🕊️ ${e.name} cansou: a rixa morreu de velha.`); continue; } }
            else e.anger = Submundo.clamp(e.anger + 3);
            if (e.n < 6 && Math.random() < 0.4) e.n++;
            if (Economy.day >= e.due - 1 && !e.warned) { e.warned = true; Submundo.flash(g, `😠 Estão dizendo que ${e.name} juntou ${e.n} para te pegar`); }
            if (Economy.day >= e.due) e.hot = true;
            if (e.anger >= 80 && Math.random() < 0.15) Familia.threat(g, e.name, e.why);
        }
    },
    update(g) {
        for (const e of this.S.list) {
            if (e.spot && !Bondes.has('x' + e.id)) Bondes.guard({ id: 'x' + e.id, x: e.spot.x, z: e.spot.z, n: e.n + 1, kind: 'gang2', lead: 'gang3', onWipe: (g2) => this._final(g2, e.id) });
        }
        const P = g.player.position, e = this.S.list.find((x) => x.hot);
        if (!e || Bondes.chasing() || g.wanted.level > 0 || !Submundo.free(g) || Standing.inAnyFavela(P.x, P.z) || Math.random() > 0.02) return;
        if (Bondes.chase(g, { id: 'rixa', n: Math.min(5, e.n), kind: 'gang2', onWipe: (g2) => this._wiped(g2, e.id), onLeave: () => { e.anger = Submundo.clamp(e.anger + 5); } })) {
            e.hot = false; e.warned = false; e.last = Economy.day; e.due = Economy.day + Submundo.int(4, 7);
            Submundo.flash(g, `😠 ${e.name} te achou — com ${Math.min(5, e.n)}. “Lembra de mim?”`);
        }
    },
    // Caiu o bonde: a raiva sobe e a rixa cria herdeiro.
    _wiped(g, id) {
        const e = this.get(id); if (!e) return;
        this.S.won++; e.n = 1; e.anger = Submundo.clamp(e.anger + 15);
        if (Math.random() < 0.45) this._heir(g, e); else Submundo.log(this.S.hist, `${e.name} perdeu o bonde. Ficou sozinho — e com mais raiva.`);
    },
    _heir(g, e) {
        const old = e.name, kin = Submundo.pick(this.KIN);
        e.name = this._name(); e.why = `você derrubou ${old}, ${kin} dele`; e.gen++; e.n = Math.min(6, 2 + e.gen); e.anger = Submundo.clamp(50 + e.gen * 10); e.due = Economy.day + Submundo.int(3, 5); e.hot = false; e.spot = null;
        Submundo.log(this.S.hist, `😠 ${e.name}, ${kin} de ${old}, assumiu a rixa.`); Submundo.flash(g, `😠 ${old} caiu. ${e.name}, ${kin} dele, assumiu a rixa — e juntou mais gente`);
    },
    _final(g, id) {
        const e = this.get(id); if (!e) return;
        g.inventory.addCash(Submundo.money(1500, 6000));
        if (Math.random() < 0.3 && e.gen < 3) { this._heir(g, e); return; }
        this.end(id, `☠ Você terminou com ${e.name} no esconderijo dele.`);
        Submundo.banner('goal', 'RIXA ENCERRADA', `${e.name} não volta. Desta vez não sobrou ninguém para cobrar`);
    },

    peace(e) { return 1000 + Math.round(e.anger * 80 + e.n * 500); },
    act(g, a, arg) {
        const e = this.get(arg); if (!e) return null;
        if (a === 'paz') {
            const v = this.peace(e); if (!Submundo.pay(g, v)) return `Ele quer ${brl(v)} e um pedido de desculpa.`;
            if (Math.random() < 0.9 - e.anger / 250) { this.end(e.id, `🕊️ Paz com ${e.name}: ${brl(v)} e um aperto de mão.`); return `${e.name} aceitou. Aperto de mão, sem abraço.`; }
            e.anger -= 15; return `${e.name} ficou com o dinheiro e com a raiva (−15).`;
        }
        if (a === 'ideia') {
            if (!Faccao.member()) return 'Só irmão batizado leva rixa para a ideia.';
            if (e.idea === Economy.day) return 'A família já ouviu os dois hoje.';
            e.idea = Economy.day;
            if (Math.random() < 0.3 + Faccao.conceito / 160) { Faccao.addC(2, 'levou a rixa para a ideia'); this.end(e.id, `⚖️ A disciplina ouviu os dois: ${e.name} teve de soltar.`); return 'A família decidiu: acabou aqui. Conceito +2.'; }
            Faccao.addC(-3, 'a rixa era culpa sua'); return `A disciplina deu razão a ${e.name}. Conceito −3.`;
        }
        if (a === 'cacar') {
            if (!e.spot) { const d = Submundo.door(g, () => true, 180); if (!d) return 'Ninguém sabe onde ele está.'; e.spot = { x: d.x, z: d.z }; }
            g.setGps(e.spot.x, e.spot.z, `Esconderijo de ${e.name}`);
            return `Te contaram onde ${e.name} se esconde: marcado no GPS. São ${e.n + 1}.`;
        }
        return null;
    },
    alert() { return this.S.list.some((e) => e.warned || e.hot); },
    html(g) {
        const B = (a, l, o) => Submundo.btn('rixa', a, l, o), S = this.S;
        const rows = S.list.map((e) => `<div class="dm-card${e.hot || e.warned ? ' bad' : ''}"><h4>😠 ${e.name}<small>${e.n} com ele</small></h4><p>${e.why.charAt(0).toUpperCase() + e.why.slice(1)}.</p>${Panel.kv('Raiva', Math.round(e.anger))}${Panel.bar(e.anger / 100, '#ef4444')}`
            + `<div class="dm-btns">${B('paz', `Fazer as pazes (${brl(this.peace(e))})`, { arg: e.id, on: Submundo.has(g, this.peace(e)) })}${B('ideia', 'Levar para a ideia', { arg: e.id, on: Faccao.member() && e.idea !== Economy.day })}${B('cacar', 'Ir atrás', { arg: e.id })}</div></div>`).join('');
        return `<div class="dm-sec">Rixas</div><div class="dm-grid">${rows || '<div class="dm-card"><h4>😌 Ninguém te jurou</h4><p>Humilhação, morte e delação criam inimigos com nome. Eles juntam gente, e derrubar um deles pode criar outro.</p></div>'}</div>${Submundo.logHtml(S.hist, '😠 Contas abertas')}`;
    },
});
