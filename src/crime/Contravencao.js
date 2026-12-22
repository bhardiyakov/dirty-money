// ============================================================================
// Contravencao — a CÚPULA DO BICHO e a ESCOLA DE SAMBA.
//   • A CÚPULA divide a cidade em cinco zonas entre três famílias e quem senta à mesa. Entra quem tem um bicheiro amigo (40+) ou é
//     Banqueiro do bicho (careers/CareerBicho.js). Zona sua: MAQUININHAS (caça-níqueis) com renda diária e risco de batida. Zona dos
//     outros: ACORDO (paga, com boa relação) ou TRAIÇÃO (toma na marra; a mesa toda esfria e mandam alguém). Relação baixa: eles te traem.
//   • A ESCOLA (Unidos do Rio Seco): o barracão recebe dinheiro sujo e devolve 70% limpo em três dias; o que você põe no carnaval
//     (enredo, bateria, fantasia) vira nota no DESFILE, no fim da estação do Carnaval. Campeã: dez dias de imunidade e delegado amigo.
//     A escola é a mesma da carreira do bicho: quem já é patrono entra de graça e o desfile mexe com a opinião pública.
// ============================================================================

const Contravencao = Submundo.add('cupula', {
    tab: 'bicho',
    fresh() { return { in: false, rel: { a: 40, s: 35, c: 45 }, zone: { downtown: 'a', residential: 'a', commercial: 's', island: 's', industrial: 'c' }, maq: {}, vol: null, late: -1, samba: false, cap: { enredo: 0, bateria: 0, fantasia: 0 }, wash: [], imm: -1, parade: null, titles: 0, hist: [] }; },
    FAM: { a: 'Família Arantes', s: 'Os Salgado', c: 'Turma do Cais' },
    ENTRY: 50000, MAQ: 4000, MAX: 6, INC: 420, SAMBA: 60000, PART: { enredo: ['📜 Samba-enredo', 8000], bateria: ['🥁 Bateria', 12000], fantasia: ['🪶 Fantasias', 18000] }, WASH: 25000,

    career() { const c = window.game && window.game.careers; return c && c.by.bicho; },
    immune() { return Economy.day <= this.S.imm; },
    mine() { return Object.keys(this.S.zone).filter((z) => this.S.zone[z] === 'eu'); },
    patron() { const c = this.career(); return this.S.samba || !!(c && c.data.school); },
    canJoin() { const f = Bonds.best('bicheiro'), c = this.career(); return (f && f.aff >= 40) || (c && c.rank >= 2); },
    rel(k, n) { this.S.rel[k] = Submundo.clamp(this.S.rel[k] + n); },
    _take(z) { this.S.zone[z] = 'eu'; const c = this.career(); if (c) c.data.rival[z] = 0; },
    dealCost(z) { return Math.round(30000 * (Economy.ZONE[z] ? Economy.ZONE[z].mul : 1) / 1000) * 1000; },
    income() { return this.mine().reduce((s, z) => s + (this.S.maq[z] || 0) * this.INC * (Economy.ZONE[z] ? Economy.ZONE[z].mul : 1), 0); },

    onNewDay(g) {
        const S = this.S;
        for (const w of S.wash.slice()) if (Economy.day >= w.day) { S.wash.splice(S.wash.indexOf(w), 1); g.inventory.clean += w.v; Submundo.flash(g, `🎭 O barracão devolveu ${brl(w.v)} limpos`); }
        this._carnaval(g);
        if (!S.in) return;
        const v = Math.round(this.income() * (Cadeia.inside() ? 0.6 : 1)); g.inventory.addCash(v);
        // batida nas maquininhas (o arrego e a imunidade seguram)
        const n = this.mine().reduce((s, z) => s + (S.maq[z] || 0), 0), risk = (0.015 + n * 0.006) * (Esquemas.arrego() ? 0.4 : 1) * (Careers.immunity ? 0.4 : 1);
        if (n && Math.random() < risk) {
            const z = Submundo.pick(this.mine().filter((q) => S.maq[q] > 0)), k = Math.ceil(S.maq[z] / 2); S.maq[z] -= k; g.heat.fileEvidence('fraud');
            Submundo.log(S.hist, `🚨 Batida em ${BichoCareer.ZONES[z]}: ${k} maquininha(s) apreendida(s).`); Submundo.flash(g, `🎰 Batida em ${BichoCareer.ZONES[z]}: levaram ${k} maquininha(s)`);
        }
        for (const k of Object.keys(S.rel)) {
            this.rel(k, S.rel[k] < 50 ? 0.7 : -0.3);
            if (S.rel[k] >= 25 || !this.mine().length || Math.random() > 0.12) continue;
            const z = Submundo.pick(this.mine()); S.zone[z] = k; S.maq[z] = 0;
            Submundo.log(S.hist, `🗡️ ${this.FAM[k]} tomou ${BichoCareer.ZONES[z]} de você.`); Submundo.flash(g, `🗡️ TRAIÇÃO: ${this.FAM[k]} tomou ${BichoCareer.ZONES[z]} e as suas maquininhas`);
        }
        if (Economy.day % 7 === 0 && !Cadeia.inside()) { S.meet = Economy.day; Submundo.flash(g, '🦁 A cúpula se reúne hoje: Organização › Bicho'); }
    },
    update(g) {
        const S = this.S; if (!S.vol || Economy.day < S.vol.day || g.wanted.level > 0 || Bondes.chasing() || !Submundo.free(g) || Math.random() > 0.05) return;
        const k = S.vol.k; if (Bondes.chase(g, { id: 'cupula', n: 3, kind: 'gang2', lead: 'gang3', onWipe: () => { this.rel(k, 10); Submundo.log(S.hist, `${this.FAM[k]} perdeu os homens que mandou. Agora te respeitam um pouco.`); } })) { S.vol = null; Submundo.flash(g, `🗡️ ${this.FAM[k]} mandou o recado: três homens de terno barato`); }
    },
    // O desfile: no último dia da estação do Carnaval.
    _carnaval(g) {
        const S = this.S, E = g.empire; if (!E || !this.patron() || E.seasonId !== 'carnaval' || E.seasonLeft > 1 || (S.parade != null && Economy.day - S.parade < 5)) return;
        S.parade = Economy.day;
        const c = this.career(), q = S.cap.enredo * 0.3 + S.cap.bateria * 0.35 + S.cap.fantasia * 0.35, nota = Submundo.clamp(45 + q * 9 + (c ? (c.data.opinion - 50) / 5 : 0) + (Math.random() - 0.5) * 22);
        const pos = nota >= 85 ? 1 : nota >= 74 ? 2 : nota >= 62 ? 4 : nota >= 50 ? 7 : 11; S.cap = { enredo: 0, bateria: 0, fantasia: 0 };
        if (pos <= 2) { for (const d of ['centro', 'comercio', 'residencial', 'orla', 'industrial', 'ilha']) E.influence.add('del_' + d, pos === 1 ? 2 : 1); g.inventory.clean += pos === 1 ? 120000 : 50000; }
        if (pos === 1) { S.titles++; S.imm = Economy.day + 10; }
        if (c) { c.data.opinion = Submundo.clamp(c.data.opinion + (pos === 1 ? 25 : pos === 2 ? 12 : pos >= 7 ? -15 : 0)); c._immunity(); }
        Submundo.news('samba', pos === 1 ? 'Unidos do Rio Seco é a CAMPEÃ do Carnaval; patrono chora na avenida' : `Unidos do Rio Seco termina o desfile em ${pos}º lugar`);
        Submundo.log(S.hist, `🎭 Desfile: ${pos}º lugar (nota ${nota.toFixed(1)}).`);
        Submundo.banner(pos <= 2 ? 'goal' : 'corrfail', pos === 1 ? 'CAMPEÃ DO CARNAVAL' : `${pos}º NO DESFILE`, pos === 1 ? 'Dez dias de imunidade, os delegados na sua frisa e patrocínio limpo' : pos === 2 ? 'Vice: patrocínio e aperto de mão de delegado' : 'O barracão precisa de mais dinheiro no ano que vem');
    },

    act(g, a, arg) {
        const S = this.S;
        if (a === 'entrar') { if (!this.canJoin()) return 'Precisa de um bicheiro amigo (40+) ou ser Banqueiro do bicho.'; if (!Submundo.pay(g, this.ENTRY)) return `A cadeira custa ${brl(this.ENTRY)}.`; S.in = true; this._take('industrial'); this.rel('c', -5); Submundo.log(S.hist, '🦁 Você sentou à mesa da cúpula: a Turma do Cais te cedeu a Zona industrial.'); return 'Você tem uma cadeira na cúpula — e a Zona industrial.'; }
        if (a === 'samba') { if (this.patron()) return null; if (!Submundo.pay(g, this.SAMBA)) return `Precisa de ${brl(this.SAMBA)}.`; S.samba = true; Submundo.log(S.hist, '🎭 Você virou patrono da Unidos do Rio Seco.'); return 'A bateria tocou para você na quadra. O barracão é seu.'; }
        if (a === 'lavar') { if (!this.patron() || S.wash.length >= 3) return 'O barracão não aguenta mais dinheiro agora.'; const v = Math.min(this.WASH, g.inventory.cash); if (v < 1000) return 'Só dinheiro vivo, a partir de R$ 1.000.'; g.inventory.cash -= v; S.wash.push({ day: Economy.day + 3, v: Math.round(v * 0.7) }); return `${brl(v)} viraram pluma e isopor. Em três dias voltam ${brl(Math.round(v * 0.7))} limpos.`; }
        if (a === 'part') { const P = this.PART[arg]; if (!P || !this.patron() || S.cap[arg] >= 5) return null; if (!Submundo.pay(g, P[1])) return `Precisa de ${brl(P[1])}.`; S.cap[arg]++; return `${P[0]}: ${S.cap[arg]}/5.`; }
        if (!S.in) return null;
        if (a === 'reuniao') {
            if (S.meet !== Economy.day) return null; S.meet = null;
            if (arg === 'paz') { if (!Submundo.pay(g, 10000)) return `A rodada custa ${brl(10000)}.`; for (const k of Object.keys(S.rel)) this.rel(k, 10); return 'Você pagou o almoço da mesa: todas as famílias +10.'; }
            if (arg === 'denunciar') { const [k, l] = Object.keys(S.rel).sort(() => Math.random() - 0.5); this.rel(k, -25); this.rel(l, 20); return `Você contou à mesa o que a ${this.FAM[k]} anda fazendo: ${this.FAM[l]} gostou (+20), eles não (−25).`; }
            for (const k of Object.keys(S.rel)) this.rel(k, -4); return 'Você só ouviu. Acharam você frio (−4).';
        }
        const k = S.zone[arg]; if (!k) return null;
        if (a === 'maq') { if (k !== 'eu' || (S.maq[arg] || 0) >= this.MAX) return null; if (!Submundo.pay(g, this.MAQ)) return `Cada maquininha custa ${brl(this.MAQ)}.`; S.maq[arg] = (S.maq[arg] || 0) + 1; return `Mais uma no fundo do bar (${S.maq[arg]}/${this.MAX}).`; }
        if (k === 'eu') return null;
        if (a === 'acordo') { if (S.rel[k] < 55) return `${this.FAM[k]} só negocia com relação 55+.`; const v = this.dealCost(arg); if (!Submundo.pay(g, v)) return `Eles querem ${brl(v)}.`; this._take(arg); this.rel(k, -12); Submundo.log(S.hist, `🤝 Acordo: ${BichoCareer.ZONES[arg]} é sua.`); return `Aperto de mão: ${BichoCareer.ZONES[arg]} é sua.`; }
        if (a === 'trair') {
            if (S.late === Economy.day) return 'Hoje já teve confusão demais.'; S.late = Economy.day;
            const p = 0.45 + Math.min(0.2, g.empire.biz.active().length * 0.03) + (Faccao.member() ? 0.1 : 0), ok = Math.random() < p;
            this.rel(k, -45); for (const q of Object.keys(S.rel)) if (q !== k) this.rel(q, -12);
            S.vol = { k, day: Economy.day + 1 };
            if (ok) this._take(arg);
            Submundo.log(S.hist, `🗡️ Você ${ok ? 'tomou' : 'tentou tomar'} ${BichoCareer.ZONES[arg]} da ${this.FAM[k]}.`);
            return ok ? `De manhã as bancas já eram suas. ${this.FAM[k]} vai responder.` : `Eles estavam esperando. ${this.FAM[k]} vai responder.`;
        }
        return null;
    },
    agenda(day) { return this.S.in && day % 7 === 0 ? [{ id: 'cupula', h0: 0, h1: 24, icon: '🦁', name: 'Reunião da cúpula', where: 'Organização › Bicho' }] : []; },
    alert() { return this.S.in && this.S.meet === Economy.day; },
    html(g) {
        const S = this.S, B = (a, l, o) => Submundo.btn('cupula', a, l, o); let h = '<div class="dm-sec">Cúpula e Carnaval</div><div class="dm-grid">';
        if (!S.in) h += `<div class="dm-card"><h4>🦁 A cúpula do bicho</h4><p>Três famílias dividem a cidade numa mesa de restaurante. Quem senta tem zona, maquininha e inimigo de terno.</p>${OrgUI._reqs([[this.canJoin(), 'Bicheiro amigo (40+) ou Banqueiro do bicho'], [Submundo.has(g, this.ENTRY), `${brl(this.ENTRY)} pela cadeira`]])}<div class="dm-btns">${B('entrar', 'SENTAR À MESA', { pri: true, on: this.canJoin() && Submundo.has(g, this.ENTRY) })}</div></div>`;
        else {
            h += `<div class="dm-card"><h4>🎰 A cidade dividida<small>${brl(Math.round(this.income()))}/dia</small></h4>${Object.entries(BichoCareer.ZONES).map(([z, n]) => { const k = S.zone[z]; return `<div class="dm-row"><div class="t">${n}<small>${k === 'eu' ? `<b>sua</b> · ${S.maq[z] || 0}/${this.MAX} maquininhas` : this.FAM[k]}</small></div>${k === 'eu' ? B('maq', `+ maquininha (${brl(this.MAQ)})`, { arg: z, on: (S.maq[z] || 0) < this.MAX && Submundo.has(g, this.MAQ) }) : B('acordo', `Acordo ${brl(this.dealCost(z))}`, { arg: z, on: S.rel[k] >= 55 && Submundo.has(g, this.dealCost(z)) }) + B('trair', 'Tomar', { arg: z, on: S.late !== Economy.day })}</div>`; }).join('')}</div>`;
            h += `<div class="dm-card${S.meet === Economy.day ? ' on' : ''}"><h4>🍽️ A mesa<small>${S.meet === Economy.day ? 'reunião hoje' : 'reunião a cada 7 dias'}</small></h4>${Object.entries(this.FAM).map(([k, n]) => `${Panel.kv(n, Math.round(S.rel[k]))}${Panel.bar(S.rel[k] / 100, S.rel[k] >= 55 ? '#22c55e' : S.rel[k] >= 25 ? '#eab308' : '#ef4444')}`).join('')}<p>55+ faz acordo. Menos de 25 trai.</p>${S.meet === Economy.day ? `<div class="dm-btns">${B('reuniao', `Pagar o almoço (${brl(10000)})`, { arg: 'paz', on: Submundo.has(g, 10000) })}${B('reuniao', 'Entregar uma família', { arg: 'denunciar' })}${B('reuniao', 'Só ouvir', { arg: 'ouvir' })}</div>` : ''}</div>`;
        }
        h += `<div class="dm-card"><h4>🎭 Unidos do Rio Seco<small>${S.titles ? `${S.titles} título(s)` : 'escola de samba'}${this.immune() ? ` · imune até o dia ${S.imm}` : ''}</small></h4>`;
        if (!this.patron()) h += `<p>O barracão lava, a avenida perdoa. O desfile é no fim da estação do Carnaval.</p><div class="dm-btns">${B('samba', `Virar patrono (${brl(this.SAMBA)})`, { pri: true, on: Submundo.has(g, this.SAMBA) })}</div>`;
        else h += `${Object.entries(this.PART).map(([k, P]) => `<div class="dm-row"><div class="t">${P[0]}<small>${'●'.repeat(S.cap[k])}${'○'.repeat(5 - S.cap[k])}</small></div>${B('part', brl(P[1]), { arg: k, on: S.cap[k] < 5 && Submundo.has(g, P[1]) })}</div>`).join('')}<div class="dm-btns">${B('lavar', `Barracão: ${brl(this.WASH)} sujo → 70% limpo`, { on: S.wash.length < 3 && g.inventory.cash >= 1000 })}</div>${S.wash.length ? `<p>Voltando: ${S.wash.map((w) => `${brl(w.v)} (dia ${w.day})`).join(' · ')}</p>` : ''}<p>${g.empire && g.empire.seasonId === 'carnaval' ? `É Carnaval: desfile em ${Math.max(0, g.empire.seasonLeft - 1)} dia(s).` : 'O desfile acontece no fim da estação do Carnaval.'}</p>`;
        return h + '</div></div>' + Submundo.logHtml(S.hist, '🦁 Na mesa');
    },
});
