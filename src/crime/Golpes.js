// ============================================================================
// Golpes — o ANTES e o DEPOIS do golpe: a EQUIPE de especialistas e a OSTENTAÇÃO.
//   • EQUIPE: engenheiro (túnel mais rápido e seguro), motorista (carga e resgate), comprador (paga melhor) e tesoureiro (guarda o
//     dinheiro fora da sua mão). Cada um tem talento (1–3 ★) e uma LEALDADE que você só descobre pagando para levantar a ficha. Quem é
//     desleal some com o dinheiro ou fala. Se o esquema cai, um deles é preso: ou segura, ou entrega você.
//   • COMPARTIMENTAR: cada um só sabe a sua parte — risco e delação caem, mas o golpe demora um dia a mais e rende 10% menos.
//   • OSTENTAÇÃO: depois de um golpe (5 dias), gastar alto e à vista chama atenção: 40+ atrai o bote, 70+ a polícia e os sequestradores.
//     Esfria 8 por dia. Dinheiro com o tesoureiro não aparece na conta de ninguém.
// Quem usa: crime/Esquemas.js (risco, prazo, pagamento, queda, bote), as lojas, imóveis e concessionárias (Golpes.onSpend).
// ============================================================================

const Golpes = Submundo.add('golpes', {
    tab: 'esquemas',
    fresh() { return { team: [], offer: [], oday: -9, comp: false, held: 0, hot: -1, ost: 0, seq: 0, hist: [] }; },
    ROLES: {
        engenheiro: { emo: '📐', n: 'Engenheiro', d: 'No túnel: um dia a menos e menos risco.', v: 9000 },
        motorista: { emo: '🚐', n: 'Motorista', d: 'Na carga e no resgate: menos risco na estrada.', v: 6000 },
        comprador: { emo: '💼', n: 'Comprador', d: 'Acha quem paga melhor: +8% por estrela.', v: 7000 },
        tesoureiro: { emo: '🧮', n: 'Tesoureiro', d: 'Guarda o seu dinheiro longe de você (3%).', v: 5000 },
    },
    NAMES: ['Seu Aristeu', 'Marlene Conta-Certa', 'Fininho', 'Paraíba', 'Dona Zuleica', 'Rato de Obra', 'Tatá', 'Véio Lima', 'Solange', 'Pezão', 'Grilo', 'Nivaldo'],
    BIG: ['tunel', 'carga'],                                                  // os golpes que levam equipe

    member(role) { return this.S.team.find((m) => m.role === role) || null; },
    _with(id) { return this.BIG.includes(id) ? this.S.team.filter((m) => m.role === 'comprador' || m.role === (id === 'tunel' ? 'engenheiro' : 'motorista')) : []; },
    _offers() {
        const S = this.S;
        if (S.oday === Economy.day) return S.offer;
        S.oday = Economy.day; S.offer = Object.keys(this.ROLES).filter((r) => !this.member(r)).map((role) => {
            const st = Submundo.int(1, 3), used = new Set(S.team.map((m) => m.name));
            return { id: 'g' + (++S.seq), role, name: Submundo.pick(this.NAMES.filter((n) => !used.has(n))), st, fiel: Submundo.int(25, 95), seen: false, v: Math.round(this.ROLES[role].v * (0.5 + st * 0.5) / 100) * 100 };
        });
        return S.offer;
    },

    // ------------------------------------------------------------------ ganchos dos Esquemas
    onStart(R, D) {
        if (!this.BIG.includes(R.id)) return;
        R.team = this._with(R.id).map((m) => m.id); R.comp = this.S.comp;
        if (R.id === 'tunel' && this.member('engenheiro')) R.left--;
        if (R.comp) R.left++;
    },
    _on(R) { return (R.team || []).map((id) => this.S.team.find((m) => m.id === id)).filter(Boolean); },
    riskAdd(R) {
        let p = 0;
        for (const m of this._on(R)) p += (m.role === 'comprador' ? 0 : -0.012 * m.st) + Math.max(0, 60 - m.fiel) / 1500;
        return p - (R.comp ? 0.02 : 0);
    },
    payMul(R) { const c = this._on(R).find((m) => m.role === 'comprador'); return (c ? 1 + 0.08 * c.st : 1) * (R.comp ? 0.9 : 1) * Imprensa.payMul(); },
    // A equipe recebe 10% cada um; quem foi pago fica mais leal. O desleal pode sumir com a parte dos outros.
    onPay(g, R, v) {
        let cut = 0;
        for (const m of this._on(R)) {
            cut += Math.round(v * 0.1); m.fiel = Math.min(100, m.fiel + 6);
            if (m.fiel < 45 && Math.random() < 0.25) { const l = Math.round(v * 0.15); cut += l; this._out(m, `sumiu com ${brl(l)} na divisão`); Submundo.flash(g, `🏃 ${m.name} sumiu com ${brl(l)} na hora da divisão`); }
        }
        return cut;
    },
    onFall(g, R) {
        const T = this._on(R); if (!T.length) return;
        const m = Submundo.pick(T), talk = Math.random() * 100 > m.fiel + (R.comp ? 35 : 0);
        this._out(m, talk ? 'preso: abriu a boca' : 'preso: segurou');
        if (m.kin) Familia.onKinArrest(g);
        if (talk) { g.heat.fileEvidence('robbery'); if (!R.comp) g.heat.fileEvidence('fraud'); }
        Submundo.flash(g, talk ? `🐀 ${m.name} foi preso e entregou você` : `🤐 ${m.name} foi preso e segurou a língua`);
    },
    _out(m, why) { this.S.team.splice(this.S.team.indexOf(m), 1); Submundo.log(this.S.hist, `${this.ROLES[m.role].emo} ${m.name}: ${why}.`); },
    // Um parente entra na equipe (player/Familia.js): lealdade cheia.
    addKin(name) { const o = this.member('motorista'); if (o) this._out(o, 'deu lugar para a família'); this.S.team.push({ id: 'g' + (++this.S.seq), role: 'motorista', name, st: 2, fiel: 100, seen: true, kin: true }); },

    // ------------------------------------------------------------------ ostentação
    onScore(g, G) { if (G.total >= 15000) { this.S.hot = Economy.day + 5; Submundo.log(this.S.hist, `🔥 ${brl(G.total)} de ${G.name}: por 5 dias, gastar alto chama atenção.`); } },
    hot() { return Economy.day <= this.S.hot; },
    onSpend(v) {
        if (!this.hot() || !(v >= 1500)) return;
        const was = this.S.ost; this.S.ost = Submundo.clamp(was + Math.min(45, 4 + v / 1500));
        if (was < 40 && this.S.ost >= 40) Submundo.flash(window.game, '💎 Gastando assim logo depois do golpe, todo mundo reparou em você');
    },
    boteChance() { return this.S.ost >= 40 ? 0.15 + this.S.ost / 250 : 0; },
    // O dinheiro que o bote enxerga (o que está com o tesoureiro não conta).
    onNewDay(g) {
        const S = this.S, t = this.member('tesoureiro');
        if (S.held > 0 && (!t || (t.fiel < 45 && Math.random() < 0.07))) { const l = S.held; S.held = 0; if (t) this._out(t, `fugiu com ${brl(l)} seus`); Submundo.flash(g, `🏃 ${t ? t.name : 'O tesoureiro'} sumiu — e ${brl(l)} seus junto`); }
        for (const m of S.team) if (!m.kin && !Esquemas.run.some((R) => (R.team || []).includes(m.id))) m.fiel = Math.max(10, m.fiel - 0.4);
        if (!Cadeia.inside()) {
            if (S.ost >= 70 && Math.random() < 0.3) { g.heat.fileEvidence('fraud'); Submundo.flash(g, '💎 Um carro, um relógio, uma casa: a polícia quer saber de onde veio o dinheiro (inquérito aberto)'); Submundo.log(S.hist, '💎 A ostentação virou inquérito.'); }
            else if (S.ost >= 55 && Math.random() < 0.2) Familia.kidnap(g, 'sequestradores', 'viram você gastando');
        }
        S.ost = Math.max(0, S.ost - 8);
    },

    act(g, a, arg) {
        const S = this.S;
        if (a === 'comp') { S.comp = !S.comp; return S.comp ? 'Compartimentado: cada um só sabe a sua parte (vale para o próximo golpe).' : 'Todo mundo sabe de tudo.'; }
        if (a === 'guardar') {
            const t = this.member('tesoureiro'), v = Math.min(+arg, g.inventory.cash); if (!t || v <= 0) return null;
            g.inventory.cash -= v; S.held += Math.round(v * 0.97); return `${t.name} levou ${brl(v)}. Ele guarda ${brl(S.held)} seus.`;
        }
        if (a === 'pegar') { const v = S.held; S.held = 0; g.inventory.cash += v; return `${brl(v)} de volta na sua mão.`; }
        const m = S.offer.concat(S.team).find((x) => x.id === arg); if (!m) return null;
        if (a === 'ficha') { if (m.seen) return null; if (!Submundo.pay(g, 800)) return `Levantar a ficha custa ${brl(800)}.`; m.seen = true; return `${m.name}: ${this._tag(m)}.`; }
        if (a === 'contratar') {
            if (this.member(m.role)) return 'Você já tem alguém nessa função.';
            if (!Submundo.pay(g, m.v)) return `Precisa de ${brl(m.v)}.`;
            S.offer.splice(S.offer.indexOf(m), 1); S.team.push(m); return `${m.name} entrou na equipe.`;
        }
        if (a === 'dispensar') {
            if (Esquemas.run.some((R) => (R.team || []).includes(m.id))) return 'No meio do golpe ninguém sai.';
            if (m.role === 'tesoureiro' && S.held > 0) return 'Pegue o seu dinheiro antes.';
            this._out(m, 'dispensado'); return `${m.name} saiu da equipe.`;
        }
        return null;
    },
    _tag(m) { return !m.seen ? 'Lealdade: ?' : m.fiel >= 75 ? '<span style="color:#86efac">leal</span>' : m.fiel >= 45 ? '<span style="color:#fbbf24">depende do dia</span>' : '<span style="color:#fda4af">te vende por um troco</span>'; },
    html(g) {
        const S = this.S, B = (a, l, o) => Submundo.btn('golpes', a, l, o), stars = (m) => '★'.repeat(m.st) + '☆'.repeat(3 - m.st);
        const row = (m, btn) => `<div class="dm-row"><span class="ic">${this.ROLES[m.role].emo}</span><div class="t">${m.name} · ${this.ROLES[m.role].n} ${stars(m)}<small>${this.ROLES[m.role].d} ${this._tag(m)}</small></div>${m.seen ? '' : B('ficha', `Ficha (${brl(800)})`, { arg: m.id, on: Submundo.has(g, 800) })}${btn}</div>`;
        const t = this.member('tesoureiro');
        return `<div class="dm-sec">A equipe do golpe</div><div class="dm-grid"><div class="dm-card"><h4>🎯 Especialistas<small>túnel e carga · 10% cada</small></h4>${S.team.map((m) => row(m, B('dispensar', 'Dispensar', { arg: m.id }))).join('') || '<p>Ninguém ainda. Quem entra faz diferença — para o bem ou para o mal.</p>'}<div class="dm-btns">${B('comp', S.comp ? '✔ Compartimentado' : 'Compartimentar', { pri: S.comp })}</div><p><small>Cada um só sabe a sua parte: menos risco e delação, um dia a mais, 10% a menos.</small></p></div>`
            + `<div class="dm-card"><h4>📋 Gente disponível<small>muda todo dia</small></h4>${this._offers().map((m) => row(m, B('contratar', brl(m.v), { arg: m.id, on: Submundo.has(g, m.v) }))).join('') || '<p>A equipe está completa.</p>'}</div>`
            + `<div class="dm-card${S.ost >= 40 ? ' bad' : ''}"><h4>💎 Ostentação<small>${this.hot() ? `dinheiro quente até o dia ${S.hot}` : 'tranquilo'}</small></h4>${Panel.bar(S.ost / 100, S.ost >= 70 ? '#ef4444' : '#fbbf24')}<p>Gastar alto nos 5 dias depois de um golpe chama o bote (40+), a polícia e sequestradores (55+).</p>`
            + `${t ? `${Panel.kv(`Com ${t.name}`, brl(S.held))}<div class="dm-btns">${B('guardar', `Guardar ${brl(50000)}`, { arg: 50000, on: g.inventory.cash > 0 })}${B('guardar', 'Guardar tudo', { arg: 1e12, on: g.inventory.cash > 0 })}${B('pegar', 'Pegar de volta', { on: S.held > 0 })}</div>` : ''}</div></div>${Submundo.logHtml(S.hist, '🎯 Da equipe')}`;
    },
});
