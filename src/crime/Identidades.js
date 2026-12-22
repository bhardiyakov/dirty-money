// ============================================================================
// Identidades — ser OUTRA PESSOA: os disfarces, o ladrão cavalheiro e a troca pelo falso.
//   • IDENTIDADES: Dr. Henrique (investidor), Otto Brandt (marchand) e Vítor (assessor): documento, roupa social completa e uma REPUTAÇÃO
//     própria que cresce usando. Cometeu crime com ela, foi preso com ela ou desmascarado numa festa: QUEIMOU (não volta mais).
//   • FESTAS DA ELITE: duas noites por semana, na orla ou na ilha, só para quem parece ser alguém. Três rodadas: escutar (segredos que
//     valem: pista de esquema, data de operação, sujeira de juiz, onde está um quadro), se enturmar (reputação, contato novo), bolso alheio.
//     A DESCONFIANÇA cobra: cheia, alguém reconhece você.
//   • CARTÃO DE VISITA: assine os golpes. Fama e +50% (o receptador paga pela história), mas o ramo inteiro põe PM na porta por 4 dias.
//   • TROCA PELO FALSO: quadros e joias expostos. Encomende a cópia, entre (como marchand de dia, ou de madrugada) e troque. Ninguém
//     percebe… até a PERÍCIA. Quanto melhor a cópia, mais tarde o inquérito chega.
// ============================================================================

const Identidades = Submundo.add('id', {
    tab: 'nome',
    fresh() { return { ids: {}, on: null, party: null, card: false, cards: 0, alert: null, know: {}, copy: {}, loot: [], per: [], favor: 0, hist: [] }; },
    IDS: {
        doutor: { emo: '🎩', n: 'Dr. Henrique Sales', d: 'Investidor. Abre a porta das festas; a barca da madrugada passa reto.', v: 9000 },
        marchand: { emo: '🖼️', n: 'Otto Brandt', d: 'Marchand. Entra nas exposições de dia e ninguém estranha a lupa.', v: 14000 },
        assessor: { emo: '📎', n: 'Vítor Amaral', d: 'Assessor de alguém importante. Nas festas, contam mais do que deviam.', v: 7000 },
    },
    ART: {
        baia: { emo: '🖼️', n: '“Baía ao Entardecer”', v: 95000 }, santo: { emo: '🗿', n: 'Santo barroco de cedro', v: 60000 },
        colar: { emo: '📿', n: 'Colar da Baronesa', v: 140000 }, varanda: { emo: '🎨', n: '“Moça na Varanda”', v: 220000 },
    },
    SUIT: ['terno', 'calca_social', 'sapato_social'],
    CRIMES: ['robbery', 'heist', 'kill', 'cop', 'holdup', 'theft', 'carjack', 'shootout', 'fight', 'threat'],

    suited() { return this.SUIT.every((id) => Outfit.isWorn(id)); },
    active() { return this.S.on && this.suited() && !(typeof Traces !== 'undefined' && Traces.fullMask()) ? this.S.on : null; },
    rep(id) { const I = this.S.ids[id]; return I && !I.burned ? I.rep : 0; },
    burn(g, id, why) {
        const I = this.S.ids[id]; if (!I || I.burned) return;
        I.burned = true; if (this.S.on === id) this.S.on = null;
        Submundo.log(this.S.hist, `🔥 ${this.IDS[id].n} queimou: ${why}.`); Submundo.flash(g, `🔥 Identidade queimada: ${this.IDS[id].n} (${why})`);
    },
    onEvent(g, e) {
        const id = this.active(); if (!id) return;
        if (e.kind === 'busted') this.burn(g, id, 'preso com esse documento');
        else if (this.CRIMES.includes(e.kind) && Math.random() < 0.35) this.burn(g, id, 'viram o doutor no meio do crime');
    },

    // ------------------------------------------------------------------ o cartão de visita
    guarded(shop) { const A = this.S.alert; return !!A && Economy.day <= A.until && shop.style === A.style && shop.id !== A.id; },
    onScore(g, G) {
        if (!this.S.card || !['robbery', 'burglary', 'heist'].includes(G.kind)) return;
        const v = Math.round(G.total * 0.5 / 10) * 10; g.inventory.addCash(v); this.S.cards++;
        if (G.style) this.S.alert = { style: G.style, id: G.id, until: Economy.day + 4, name: G.name };
        Submundo.news('cartao', `Ladrão deixa cartão de visita ${G.name ? `na ${G.name}` : 'na cena do crime'}: “Com os meus respeitos”`);
        g._delayed.push({ t: 4.5, fn: () => Submundo.flash(g, `🎴 Você assinou o golpe: +${brl(v)} do receptador pela história. O ramo todo reforçou a porta por 4 dias`) });
    },

    // ------------------------------------------------------------------ a agenda: festas e perícias
    onNewDay(g) {
        const S = this.S;
        for (const p of S.per.slice()) if (Economy.day >= p.day) {
            S.per.splice(S.per.indexOf(p), 1); g.heat.fileEvidence('burglary');
            Submundo.news('arte', `Perícia descobre: ${p.n} em exposição é FALSO; original sumiu há dias`);
            Submundo.log(S.hist, `🔬 A perícia descobriu a troca: ${p.n}. Inquérito aberto.`); Submundo.flash(g, `🔬 A perícia descobriu o falso: ${p.n}. A polícia abriu inquérito`);
        }
        for (const [k, c] of Object.entries(S.copy)) if (!c.ready && Economy.day >= c.day) { c.ready = true; Submundo.flash(g, `🎨 A cópia de ${this.ART[k].n} ficou pronta (${'★'.repeat(c.q)})`); }
        if (S.party && Economy.day > S.party.day + (g.dayNight.hour >= 2 ? 0 : 1)) this._partyEnd();
        if ([2, 5].includes(Economy.day % 7) && !Cadeia.inside()) this._schedule(g);
    },
    _schedule(g) {
        const d = Submundo.door(g, (x) => ['orla', 'ilha', 'centro'].includes(g.empire.districtAt(x.x, x.z)) && ['italian', 'japanese', 'clothes'].includes(x.style)) || Submundo.door(g, (x) => ['orla', 'ilha', 'centro'].includes(g.empire.districtAt(x.x, x.z))); if (!d) return;
        this._partyEnd(); const p = g.nav.map.closestPoint(d.x + 5, d.z, 12) || d;
        this.S.party = { day: Economy.day, x: p.x, z: p.z, host: Submundo.pick(['da Baronesa Lobato', 'do deputado Queiroz', 'dos Vasconcelos', 'da Fundação Belmonte']) };
        if (Object.values(this.S.ids).some((i) => !i.burned)) Submundo.flash(g, `🥂 Hoje, das 20h às 2h: festa ${this.S.party.host} (Organização › Nome)`);
    },
    _partyEnd() { this.S.party = null; if (this._pin) { const i = CityGrid.pois.indexOf(this._pin); if (i >= 0) CityGrid.pois.splice(i, 1); this._pin = null; } },
    partyOpen(g) { const P = this.S.party, h = g.dayNight.hour; return !!P && ((Economy.day === P.day && h >= 20) || (Economy.day === P.day + 1 && h < 2)); },
    update(g) {
        const P = this.S.party;
        if (P && !this._pin) this._pin = CityGrid.addPoi({ type: 'festa', name: 'Festa da elite (20h às 2h)', x: P.x, z: P.z });
        if (P && !this.partyOpen(g) && (Economy.day > P.day)) this._partyEnd();
    },
    onLoad() { if (this._pin) { const i = CityGrid.pois.indexOf(this._pin); if (i >= 0) CityGrid.pois.splice(i, 1); this._pin = null; } this._f = null; if (this._P) this._P.close(); },

    // ------------------------------------------------------------------ E na porta: a festa ou a exposição
    _artHere(g) { return Object.keys(this.S.know).find((k) => this.S.know[k] && Submundo.near(g, this.S.know[k], 3.4)) || null; },
    prompt(g) {
        if (this.partyOpen(g) && Submundo.near(g, this.S.party) && this.S.party.done !== true) return `<b>E</b> entrar na festa<small>${this.active() ? `como ${this.IDS[this.active()].n}` : 'precisa de uma identidade em uso e roupa social completa'}</small>`;
        const k = this._artHere(g); if (!k) return '';
        const c = this.S.copy[k];
        return `<b>E</b> trocar ${this.ART[k].n}<small>${c && c.ready ? (this._night(g) ? 'de madrugada' : this.active() === 'marchand' ? 'como Otto Brandt' : 'de dia, só como marchand') : 'você ainda não tem a cópia'}</small>`;
    },
    _night(g) { const h = g.dayNight.hour; return h >= 23 || h < 5; },
    interact(g) {
        if (!this.prompt(g)) return false;
        if (this.partyOpen(g) && Submundo.near(g, this.S.party) && !this.S.party.done) {
            const id = this.active();
            if (!id || g.wanted.level > 0) { Submundo.flash(g, id ? '🥂 Com sirene atrás, nem o doutor entra' : '🥂 “O senhor está na lista?” Identidade em uso, terno, calça e sapato social'); return true; }
            this._f = { id, r: 0, sus: Math.max(0, 25 - this.rep(id) / 4), said: '', got: [] }; this._party(g); return true;
        }
        this._swap(g, this._artHere(g)); return true;
    },

    // ------------------------------------------------------------------ a festa
    _party(g) {
        const F = this._f, I = this.IDS[F.id], o = (a, t, d) => `<button class="btn fx-o" data-act="${a}"><b>${t}</b><small>${d}</small></button>`;
        this._P = this._P || new Panel('festaBox', { width: 620, closable: false, onAct: (a) => this._partyAct(window.game, a) });
        const end = F.r >= 3;
        this._P.show('🥂 A FESTA', `Você é <b>${I.n}</b> · convite ${this.S.party ? this.S.party.host : 'de alguém'}`, `${F.said ? `<div class="dm-card on"><p>${F.said}</p></div>` : '<p class="dm-note">Taça na mão, sorriso pequeno. Ninguém aqui pergunta de onde vem o dinheiro. Perguntam de qual família.</p>'}${Panel.kv('Desconfiança', Math.round(F.sus) + '%')}${Panel.bar(F.sus / 100, F.sus > 60 ? '#ef4444' : '#fbbf24')}<div class="fx-opts">`
            + (end ? '' : o('ouvir', 'Escutar atrás do vaso', 'Um segredo que vale dinheiro. Desconfiança +15.') + o('prosa', 'Se enturmar', 'A reputação do personagem sobe. Às vezes, um contato.') + o('bolso', 'Bolso alheio', 'Relógio e brinco: valem bastante. Desconfiança +35.'))
            + o('sair', end ? 'Agradecer e sair' : 'Sair cedo', 'Leva o que conseguiu.') + '</div>');
    },
    _partyAct(g, a) {
        const F = this._f; if (!F) return;
        const I = this.S.ids[F.id], out = () => { this._f = null; this._P.close(); if (this.S.party) this.S.party.done = true; };
        if (a === 'sair') { out(); g.dayNight.skip(1); Submundo.log(this.S.hist, `🥂 ${this.IDS[F.id].n} foi à festa${F.got.length ? `: ${F.got.join('; ')}` : ''}.`); return; }
        if (F.r >= 3) return;
        F.r++;
        const bonus = F.id === 'assessor' && a === 'ouvir' ? 0.2 : 0, calm = this.rep(F.id) / 5;
        if (a === 'ouvir') { F.sus += Math.max(5, 15 - calm / 2); F.said = Math.random() < 0.7 + bonus ? this._secret(g, F) : 'Falaram de iate, de cirurgia e de um cachorro. Nada que preste.'; }
        else if (a === 'prosa') {
            I.rep = Math.min(100, I.rep + 12); F.sus += Math.max(0, 8 - calm); F.said = Submundo.pick(['Você concordou com tudo na hora certa. Te chamaram pelo nome — o outro.', '“A sua família é de onde mesmo?” Você riu, e isso bastou.', 'Alguém te apresentou a alguém que te apresentou a alguém.']) + ' (reputação +12)';
            if (I.rep >= 40 && !Bonds.full() && !Processo.isX9() && Math.random() < 0.3) { const f = Bonds.add(Submundo.pick(['advogado', 'doleiro', 'escrivao', 'comerciante']), 36); if (f) { F.said += ` ${f.name} te deu o cartão.`; F.got.push(`contato novo (${f.name})`); } }
        } else if (a === 'bolso') { const v = Submundo.money(2500, 9000); g.inventory.addJewel(v); F.sus += Math.max(15, 35 - calm); F.said = `Um relógio mudou de pulso (joia de ${brl(v)}).`; F.got.push(`joia de ${brl(v)}`); }
        if (F.sus + Math.random() * 20 >= 100) {
            out(); this.burn(g, F.id, 'reconheceram você na festa'); g.heat.commit('fraud', CrimeExposure.WITNESS); g.wanted.ensureLevel(2, 'festa');
            Submundo.banner('corrfail', 'DESMASCARADO', '“Esse homem não é quem diz ser.” A segurança já chamou a polícia'); return;
        }
        this._party(g);
    },
    _secret(g, F) {
        const L = [];
        const lead = Object.keys(Esquemas.DEFS).find((id) => !Esquemas.known(id)); if (lead) L.push(() => { Esquemas.lead(lead, 'festa da elite'); F.got.push('pista de esquema'); return `Dois banqueiros reclamando da segurança. Você ouviu o bastante: ${Esquemas.DEFS[lead].name}.`; });
        const op = MegaOperacao.S.op; if (op && !op.known) L.push(() => { op.known = true; F.got.push('data da operação'); return `O secretário contou vantagem: operação grande no morro, dia ${op.day}, seis da manhã.`; });
        const art = Object.keys(this.ART).filter((k) => !this.S.know[k] && !this.S.loot.includes(k) && !(this.S.done || []).includes(k)); if (art.length) L.push(() => { const k = Submundo.pick(art); this._locate(g, k); F.got.push(this.ART[k].n); return `“O ${this.ART[k].n} está ali na galeria, com um alarme de brinquedo.” Anotado.`; });
        L.push(() => { this.S.favor++; F.got.push('um segredo de juiz'); return 'Um juiz, um apartamento e uma moça que não é a esposa. Guardado: vale uma jogada a mais no seu próximo julgamento.'; });
        L.push(() => { const d = Submundo.pick(['centro', 'orla', 'ilha']); g.empire.influence.add('del_' + d, 1); F.got.push('sujeira de delegado'); return `O delegado bebeu e falou. Agora ele prefere ser seu amigo (${g.empire.dName(d)}).`; });
        return Submundo.pick(L)();
    },
    // O juiz da festa (crime/Processo.js): uma jogada a mais.
    useFavor() { if (this.S.favor <= 0) return 0; this.S.favor--; return 1; },

    // ------------------------------------------------------------------ a troca pelo falso
    _locate(g, k) { const used = Object.values(this.S.know).filter(Boolean), d = Submundo.door(g, (x) => ['centro', 'orla', 'ilha', 'comercio'].includes(g.empire.districtAt(x.x, x.z)) && !used.some((u) => u.id === x.id)); if (d) this.S.know[k] = { id: d.id, x: d.x, z: d.z, name: d.name }; },
    _swap(g, k) {
        const S = this.S, A = this.ART[k], c = S.copy[k], night = this._night(g), as = this.active() === 'marchand';
        if (!c || !c.ready) { Submundo.flash(g, '🎨 Sem a cópia, o buraco na parede fala por você. Encomende em Organização › Nome'); return; }
        if (!night && !as) { Submundo.flash(g, '🖼️ De dia tem gente demais: volte de madrugada, ou como Otto Brandt'); return; }
        const b = g.careers && g.careers.by.burglar, p = Submundo.clamp((as && !night ? 0.6 + this.rep('marchand') / 300 : 0.55) + (b ? b.rank * 0.06 : 0) + c.q * 0.05, 0, 0.95);
        delete S.copy[k]; delete S.know[k]; g.dayNight.skip(1);
        if (Math.random() < p) {
            S.loot.push(k); S.per.push({ day: Economy.day + c.q * 3 + Submundo.int(0, 2), n: A.n });
            if (as) this.S.ids.marchand.rep = Math.min(100, this.S.ids.marchand.rep + 10);
            Submundo.log(S.hist, `${A.emo} Você trocou ${A.n} pela cópia. Ninguém percebeu — ainda.`);
            Submundo.banner('puzzle', 'A TROCA', `${A.n} saiu debaixo do seu braço. Venda antes da perícia`);
        } else {
            if (as) this.burn(g, 'marchand', 'pego com o quadro na mão');
            g.heat.commit('burglary', CrimeExposure.CAMERA | CrimeExposure.WITNESS); g.wanted.ensureLevel(2, 'arte');
            Submundo.log(S.hist, `🚨 A troca de ${A.n} deu errado: o alarme tocou.`); Submundo.flash(g, '🚨 O alarme não era de brinquedo');
        }
    },

    act(g, a, arg) {
        const S = this.S, D = this.IDS[arg], A = this.ART[arg];
        if (a === 'fazer' && D && !S.ids[arg]) {
            const f = Bonds.best('despachante'), v = Math.round(D.v * (f && f.aff >= 25 ? 0.6 : 1));
            if (!Submundo.pay(g, v)) return `Os documentos custam ${brl(v)}.`; S.ids[arg] = { rep: 10, burned: false }; return `${D.n} agora existe: RG, CPF e um sobrenome.`;
        }
        if (a === 'usar') { const I = S.ids[arg]; if (S.on === arg) { S.on = null; return 'Você voltou a ser você.'; } if (!I || I.burned) return null; S.on = arg; return this.suited() ? `Você é ${D.n}.` : `Você é ${D.n} — mas falta a roupa: terno, calça e sapato social.`; }
        if (a === 'festa' && S.party) { g.setGps(S.party.x, S.party.z, 'Festa da elite'); return 'Marcado. Das 20h às 2h.'; }
        if (a === 'card') { S.card = !S.card; return S.card ? 'O próximo golpe vai assinado.' : 'Sem cartão: um golpe anônimo.'; }
        if (!A) return null;
        if (a === 'achar') { if (S.know[arg]) { g.setGps(S.know[arg].x, S.know[arg].z, A.n); return `${A.n}: em ${S.know[arg].name}.`; } if (!Submundo.pay(g, 2500)) return `O informante quer ${brl(2500)}.`; this._locate(g, arg); if (!S.know[arg]) return 'Ninguém sabe.'; g.setGps(S.know[arg].x, S.know[arg].z, A.n); return `${A.n}: em ${S.know[arg].name}. Marcado no GPS.`; }
        if (a.startsWith('copia')) { const q = +a.slice(5), v = Math.round(A.v * [0, 0.04, 0.09, 0.16][q]); if (S.copy[arg] || !(q >= 1 && q <= 3)) return null; if (!Submundo.pay(g, v)) return `O copista quer ${brl(v)}.`; S.copy[arg] = { q, day: Economy.day + 1, ready: false }; return `O copista aceitou: pronta amanhã (${'★'.repeat(q)}).`; }
        if (a === 'vender' && S.loot.includes(arg)) {
            const rec = Bonds.best('receptador'), v = Math.round(A.v * (0.6 + this.rep('marchand') / 400 + (rec && rec.aff >= 30 ? 0.1 : 0)));
            S.loot.splice(S.loot.indexOf(arg), 1); (S.done = S.done || []).push(arg); g.inventory.addCash(v); Submundo.log(S.hist, `💼 ${A.n} vendido por ${brl(v)}.`);
            Submundo.onScore(g, { id: 'arte', name: A.n, total: v, kind: 'arte' }); return `Um colecionador que não faz perguntas: ${brl(v)}.`;
        }
        return null;
    },
    agenda(day) { const P = this.S.party; return P && P.day === day && !P.done ? [{ id: 'festa', h0: 20, h1: 26, icon: '🥂', name: 'Festa da elite', where: 'traje social e uma identidade' }] : []; },
    html(g) {
        const S = this.S, B = (a, l, o) => Submundo.btn('id', a, l, o), P = S.party, dis = Bonds.best('despachante'), k = dis && dis.aff >= 25 ? 0.6 : 1;
        let h = `<div class="dm-sec">Identidades e arte</div><div class="dm-grid"><div class="dm-card"><h4>🎭 Quem você é<small>${S.on ? this.IDS[S.on].n + (this.suited() ? '' : ' (falta a roupa social)') : 'você mesmo'}</small></h4>${Object.entries(this.IDS).map(([id, D]) => { const I = S.ids[id]; return `<div class="dm-row"><span class="ic">${D.emo}</span><div class="t">${D.n}<small>${I ? (I.burned ? '🔥 queimada' : `reputação ${Math.round(I.rep)}`) : D.d}</small></div>${I ? (I.burned ? '' : B('usar', S.on === id ? '✔ Em uso' : 'Usar', { arg: id, pri: S.on === id })) : B('fazer', brl(Math.round(D.v * k)), { arg: id, on: Submundo.has(g, Math.round(D.v * k)) })}</div>`; }).join('')}<p><small>Precisa vestir terno, calça e sapato social. Crime com o disfarce pode queimar o nome.</small></p></div>`;
        h += `<div class="dm-card${P ? ' on' : ''}"><h4>🥂 Festas da elite<small>${P ? (Economy.day === P.day ? 'hoje, 20h às 2h' : 'até as 2h') : 'duas por semana'}</small></h4><p>${P ? `Convite ${P.host}. ` : ''}Segredos, contatos e relógios. A desconfiança é o preço.</p>${S.favor ? `<p>🤫 ${S.favor} segredo(s) de juiz guardado(s): uma jogada a mais no julgamento.</p>` : ''}<div class="dm-btns">${B('festa', 'Marcar no GPS', { on: !!P })}</div></div>`;
        h += `<div class="dm-card"><h4>🎴 Ladrão cavalheiro<small>${S.cards} golpe(s) assinado(s)</small></h4><p>Deixe um cartão em cada golpe: fama e +50% do valor. O ramo inteiro põe polícia na porta por 4 dias.</p>${S.alert && Economy.day <= S.alert.until ? `<p>👮 Portas reforçadas até o dia ${S.alert.until} (lojas como ${S.alert.name}).</p>` : ''}<div class="dm-btns">${B('card', S.card ? '✔ Assinando' : 'Assinar os golpes', { pri: S.card })}</div></div>`;
        h += `<div class="dm-card"><h4>🎨 A troca pelo falso<small>${S.per.length ? `${S.per.length} perícia(s) a caminho` : ''}</small></h4>${Object.entries(this.ART).map(([id, A]) => {
            const c = S.copy[id], done = (S.done || []).includes(id);
            const act = done ? '' : S.loot.includes(id) ? B('vender', 'Vender', { arg: id, pri: true }) : B('achar', S.know[id] ? 'GPS' : `Achar (${brl(2500)})`, { arg: id }) + (c ? '' : [1, 2, 3].map((q) => B('copia' + q, '★'.repeat(q) + ' ' + brl(Math.round(A.v * [0, 0.04, 0.09, 0.16][q])), { arg: id, on: Submundo.has(g, Math.round(A.v * [0, 0.04, 0.09, 0.16][q])), title: 'Encomendar a cópia' })).join(''));
            return `<div class="dm-row" style="flex-wrap:wrap"><span class="ic">${A.emo}</span><div class="t">${A.n} · ${brl(A.v)}<small>${done ? 'vendido' : S.loot.includes(id) ? 'com você' : `${S.know[id] ? 'em ' + S.know[id].name : 'paradeiro desconhecido'}${c ? ` · cópia ${'★'.repeat(c.q)} ${c.ready ? 'pronta' : 'amanhã'}` : ''}`}</small></div>${act}</div>`;
        }).join('')}<p><small>Achar, encomendar a cópia (mais ★ = perícia mais tarde), trocar no lugar e vender.</small></p></div>`;
        return h + '</div>' + Submundo.logHtml(S.hist, '🎭 Outras vidas');
    },
});
