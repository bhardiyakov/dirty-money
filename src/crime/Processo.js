// ============================================================================
// Processo — a JUSTIÇA depois da prisão grave (3 ★ ou mais, ou foragido recapturado): a AUDIÊNCIA e a DELAÇÃO PREMIADA.
//   • Os AUTOS são o que você deixou para trás: o flagrante, o rosto/roupa/placa/arma que a polícia anotou (EvidenceManager) e os
//     crimes do inquérito (CrimeRecord), com testemunhas. Cada prova pesa; a soma é a força da acusação.
//   • A DEFESA tem poucas jogadas: contestar uma prova (vale quem te defende: defensor, advogado contratado, o da família, o amigo),
//     procurar a testemunha, o álibi do comerciante, o escrivão que some com folhas, confessar (pena menor, condenação certa)…
//   • …ou DELATAR: entregar a facção ou um amigo corta a pena em 60%. A rua descobre em poucos dias: você vira X9 (a facção cobra,
//     a rede esfria, ninguém vira seu amigo por 20 dias, e dentro da cadeia só resta o seguro).
//   • Absolvido: a fiança volta e você sai andando. Condenado: a pena se cumpre em crime/Cadeia.js.
// ============================================================================

const Processo = Submundo.add('proc', {
    tab: 'justica',
    fresh() { return { caso: null, x9: null, hist: [], wins: 0, losses: 0 }; },

    CRIME: { theft: 'furto', assault: 'agressão', car_theft: 'furto de veículo', fraud: 'estelionato', evidence_tampering: 'obstrução', possession: 'porte ilegal', cybercrime: 'crime digital', petty_robbery: 'roubo a comércio', robbery: 'roubo',
        burglary: 'arrombamento', carjacking: 'roubo de veículo', mugging: 'assalto', arson: 'incêndio', explosion: 'explosão', extortion: 'extorsão', armed_robbery: 'roubo à mão armada', homicide: 'homicídio', cop_assault: 'agressão a policial',
        cop_killed: 'morte de policial', bank_robbery: 'roubo a banco', armed_assault: 'lesão grave', kidnapping: 'sequestro', prison_break: 'fuga do presídio', gunfire: 'disparo em via pública', vandalism: 'dano', hit_and_run: 'atropelamento', cold_case: 'caso antigo' },
    JUDGES: [['Dra. Helena Prado', 'firme e justa'], ['Dr. Otávio Lins', 'tem pressa para o almoço'], ['Dr. Barreto', 'mão pesada'], ['Dra. Miriam Couto', 'lê tudo, linha por linha']],
    PROS: ['Dr. Saulo Vidal', 'Dra. Inês Farah', 'Dr. Caio Bastos'],
    WIT: ['o porteiro Ademir', 'a caixa Rosana', 'o motoboy Kleber', 'a aposentada Dona Alzira', 'o segurança Wagner', 'o ambulante Zeca'],

    isX9() { return !!this.S.x9 && this.S.x9.known && Economy.day <= this.S.x9.until; },

    // ------------------------------------------------------------------ da prisão à audiência (Game._busted / _wasted). True: há processo.
    onArrest(g, report, stars) {
        const fug = Cadeia.S.fug;
        if (!report || report.rookie || !(stars >= 3 || fug)) return false;
        Faccao._arrested = false;                                                 // (a delação é oferecida aqui, na audiência)
        this.S.caso = this._autos(report, stars, fug);
        Cadeia.S.fug = null;
        this._wait = 1.5;
        return true;
    },
    _autos(R, stars, fug) {
        const ev = [{ k: 'flagrante', t: `Flagrante: o depoimento dos policiais (${stars} ★)`, w: 10 + 4 * stars }], p = R.profile || {};
        if (p.isIdentifiedByFace) ev.push({ k: 'doc', t: 'Reconhecimento do rosto', w: 12 });
        if (p.outfitId) ev.push({ k: 'doc', t: 'A roupa bate com a descrição', w: 7 });
        if (p.vehicleId) ev.push({ k: 'doc', t: 'A placa do carro usado', w: 9 });
        if (p.weaponId) ev.push({ k: 'doc', t: 'Balística: a mesma arma', w: 12 });
        const by = {};
        for (const c of R.crimes || []) { const q = by[c.type] || (by[c.type] = { n: 0, s: 0 }); q.n++; q.s = Math.max(q.s, c.severity); }
        const top = Object.entries(by).sort((a, b) => b[1].s - a[1].s).slice(0, 4), names = this.WIT.slice().sort(() => Math.random() - 0.5);
        for (const [k, q] of top) {
            ev.push({ k: 'inq', t: `Inquérito: ${this.CRIME[k] || k}${q.n > 1 ? ` (${q.n}×)` : ''}`, w: 3 + 3 * q.s + 2 * Math.min(3, q.n - 1) });
            if (q.s >= 3 && ev.filter((e) => e.k === 'wit').length < 2) ev.push({ k: 'wit', t: `Testemunha: ${names.pop()} (${this.CRIME[k] || k})`, w: 10 });
        }
        if (fug) ev.push({ k: 'doc', t: 'Foragido: a fuga do presídio', w: 20 });
        const skill = Math.max(0.25, R.lawyer ? 0.55 : 0, R.faccao ? 0.5 : 0);
        return { stars, bail: R.bail || 0, ev, skill, moves: 3 + Identidades.useFavor(), judge: Submundo.pick(this.JUDGES), pros: Submundo.pick(this.PROS), plus: fug ? fug.left : 0, conf: false, del: null, said: '', res: null };
    },
    force(C = this.S.caso) { return C.ev.reduce((s, e) => s + (e.out ? 0 : e.w), 0); },
    chance(C = this.S.caso) { return C.conf ? 1 : Submundo.clamp((this.force(C) - 18) / 62, 0.03, 0.97); },
    days(C = this.S.caso) {
        const d = (C.stars - 1 + this.force(C) / 22) * (C.conf ? 0.65 : 1) * (C.del ? 0.4 : 1) * (C.judge[0] === 'Dr. Barreto' ? 1.2 : 1) + C.plus;
        return Submundo.clamp(Math.round(d), 1, 14);
    },
    // Quem te defende: o melhor entre o defensor público, o contratado, o da família e o amigo.
    defense(C = this.S.caso) {
        const adv = Bonds.best('advogado'), f = adv && adv.aff >= 20 ? 0.45 + adv.aff / 250 : 0;
        return f > C.skill ? { n: adv.name, p: f } : { n: C.skill >= 0.55 ? 'O advogado contratado' : C.skill >= 0.5 ? 'O advogado da família' : 'O defensor público', p: C.skill };
    },

    update(g, dt) {
        if (!this.S.caso || (this._P && this._P.open)) return;
        this._wait = (this._wait || 0) - dt;
        if (this._wait <= 0 && Submundo.free(g)) this.render(g);
    },
    panel(g) { return this._P || (this._P = new Panel('procBox', { width: 760, closable: false, onAct: (a, arg) => { this.move(window.game, a, arg); if (this.S.caso) this.render(window.game); } })); },
    onLoad() { if (this._P) this._P.close(); },

    // ------------------------------------------------------------------ as jogadas da defesa
    move(g, a, arg) {
        const C = this.S.caso; if (!C) return;
        if (a === 'fim') return this._close(g);
        if (C.res) return;
        if (a === 'ouvir') return this._verdict(g);
        if (a === 'confessar') { C.conf = true; C.said = 'Você assumiu. O juiz anotou a confissão: pena menor, condenação certa.'; return this._verdict(g); }
        if (a === 'delatar') { C.del = arg; this._snitch(g, arg); return this._verdict(g); }
        if (C.moves <= 0) return;
        const e = C.ev[+arg], D = this.defense(C);
        if (a === 'contestar' && e && !e.out) {
            C.moves--;
            if (Math.random() < D.p + (e.k === 'doc' ? 0.1 : e.k === 'flagrante' ? -0.15 : 0)) { e.out = true; C.said = `${D.n}: “Prova ilícita, excelência.” Fora dos autos: ${e.t}.`; }
            else { e.w += 3; C.said = `“Indeferido.” ${C.judge[0]} não gostou da tentativa: a prova pesa mais.`; }
        } else if (a === 'testemunha' && e && !e.out) {
            const v = 4000;
            if (!Submundo.pay(g, v)) { C.said = `A testemunha “esquece” por ${brl(v)}, e você não tem.`; return; }
            C.moves--;
            const amigo = Bonds.best('olheiro') || Bonds.best('pm');
            if (Math.random() < (amigo ? 0.75 : 0.5)) { e.out = true; C.said = `${amigo ? amigo.name + ' foi conversar.' : 'O recado chegou.'} A testemunha não lembra de mais nada.`; }
            else { C.ev.push({ k: 'inq', t: 'Coação de testemunha', w: 12 }); C.said = 'A testemunha contou tudo ao promotor: coação de testemunha entrou nos autos.'; }
        } else if (a === 'alibi') {
            const f = Bonds.best('comerciante'), x = C.ev.filter((q) => !q.out && q.k === 'inq').sort((p, q) => q.w - p.w)[0];
            if (!f || f.aff < 18 || !x) return;
            C.moves--; Bonds._aff(f, -18); x.out = true; C.said = `${f.name}: “Ele estava comigo, na loja, a noite inteira.” Caiu: ${x.t}.`;
        } else if (a === 'gaveta') {
            const f = Bonds.best('escrivao'), L = C.ev.filter((q) => !q.out && q.k !== 'flagrante');
            if (!f || f.aff < 25 || !L.length) return;
            C.moves--; Bonds._aff(f, -25); for (const x of L.sort((p, q) => q.w - p.w).slice(0, 2)) x.out = true;
            C.said = `${f.name} trouxe os autos… com umas folhas a menos.`;
        }
    },
    _verdict(g) {
        const C = this.S.caso, guilty = Math.random() < this.chance(C), d = this.days(C);
        C.res = { guilty, d: guilty ? d : 0 };
        if (guilty) this.S.losses++;
        else { this.S.wins++; g.inventory.clean += C.bail; }
        Submundo.log(this.S.hist, guilty ? `Condenado por ${C.judge[0]}: ${d} dia(s).${C.del ? ' (com delação)' : ''}` : `Absolvido por ${C.judge[0]}${C.bail ? `: ${brl(C.bail)} da fiança de volta` : ''}.`);
        Submundo.news('julgamento', guilty ? `Justiça condena acusado a ${d} dia(s) de prisão` : 'Réu é absolvido por falta de provas e deixa o fórum pela porta da frente');
    },
    _close(g) {
        const C = this.S.caso; this.S.caso = null; this._P.close();
        if (C.res.guilty) Cadeia.enter(g, C.res.d);
        else Submundo.banner('escape', 'ABSOLVIDO', C.bail ? `A fiança voltou: ${brl(C.bail)}` : 'Faltou prova');
    },

    // ------------------------------------------------------------------ delação: o acordo agora, a rua depois
    _snitch(g, target) {
        const f = target === 'faccao' ? null : Bonds.get(target);
        this.S.x9 = { target, name: f ? f.name : Faccao.sigla(), due: Economy.day + Submundo.int(1, 3), until: Economy.day + 20, known: false };
        if (f) Bonds.drop(f.id, 'preso: alguém entregou');
        Submundo.log(this.S.hist, `🐀 Delação assinada: você entregou ${this.S.x9.name}.`);
    },
    onNewDay(g) {
        const X = this.S.x9; if (!X) return;
        if (Economy.day > X.until) { this.S.x9 = null; return; }
        if (X.known || Economy.day < X.due) return;
        X.known = true;
        for (const f of Bonds.list) Bonds._aff(f, -15);
        if (X.target === 'faccao') {
            if (Faccao.status >= 1) Faccao._sit(g, 'caguete', 3, 'o seu depoimento vazou da delegacia', 0, { wit: true });
            else Standing.add('traffic', -30);
        } else Rixa.add(X.name, 'você entregou o nome dele na delação', 3, 75);
        Bonds.log('🐀 A tua delação vazou: a rede inteira ficou com o pé atrás (−15).');
        Submundo.flash(g, `🐀 A RUA DESCOBRIU: foi você que entregou ${X.name}. Agora você é X9`);
    },

    // ------------------------------------------------------------------ telas
    render(g) {
        const C = this.S.caso, D = this.defense(C), B = Panel.btn, F = this.force(C), p = this.chance(C);
        const sub = `Juiz: <b>${C.judge[0]}</b> (${C.judge[1]}) · Promotor: <b>${C.pros}</b> · Defesa: <b>${D.n}</b>`;
        if (C.res) {
            return this.panel(g).show(C.res.guilty ? '⚖️ CONDENADO' : '⚖️ ABSOLVIDO', sub,
                `<p class="fx-ver v${C.res.guilty ? 3 : 0}">${C.res.guilty ? `Pena: ${C.res.d} dia(s) no presídio` : 'Falta de provas. O réu está livre.'}</p>${C.said ? `<p class="dm-note">${C.said}</p>` : ''}`
                + `<div class="dm-btns" style="justify-content:center">${B('fim', C.res.guilty ? 'Ir para o presídio' : 'Sair pela porta da frente', { pri: true })}</div>`);
        }
        const rows = C.ev.map((e, i) => `<div class="dm-row"${e.out ? ' style="opacity:.4;text-decoration:line-through"' : ''}><span class="ic">${{ flagrante: '🚔', doc: '📎', inq: '📁', wit: '🧍' }[e.k]}</span><div class="t">${e.t}<small>peso ${e.w}</small></div>${e.out ? '' : e.k === 'wit' ? B('testemunha', `Procurar (${brl(4000)})`, { arg: i, on: C.moves > 0 }) : B('contestar', 'Contestar', { arg: i, on: C.moves > 0 })}</div>`).join('');
        const com = Bonds.best('comerciante'), esc = Bonds.best('escrivao'), friends = Bonds.list.slice().sort((a, b) => a.aff - b.aff).slice(0, 3);
        const del = (Standing.homeId ? B('delatar', `Entregar a ${Faccao.sigla()}`, { arg: 'faccao' }) : '') + friends.map((f) => B('delatar', `Entregar ${f.name}`, { arg: f.id })).join('');
        this.panel(g).show('⚖️ AUDIÊNCIA', sub,
            `${C.said ? `<div class="dm-card on"><p>${C.said}</p></div>` : ''}<div class="dm-card"><h4>📚 Os autos<small>${C.moves} jogada(s) da defesa</small></h4>${rows}${Panel.kv('Força da acusação', F)}${Panel.bar(p, p > 0.6 ? '#ef4444' : p > 0.3 ? '#eab308' : '#22c55e')}`
            + `${Panel.kv('Condenação', Math.round(p * 100) + '%')}${Panel.kv('Pena estimada', this.days(C) + ' dia(s)')}</div>`
            + `<div class="dm-btns">${B('alibi', `Álibi ${com ? 'de ' + com.name : '(comerciante amigo)'} · −18`, { on: C.moves > 0 && !!com && com.aff >= 18 && C.ev.some((e) => e.k === 'inq' && !e.out) })}${B('gaveta', `${esc ? esc.name : 'Escrivão amigo'} some com folhas · −25`, { on: C.moves > 0 && !!esc && esc.aff >= 25 })}</div>`
            + `<div class="dm-btns">${B('ouvir', 'Ouvir a sentença', { pri: true })}${B('confessar', 'Confessar (−35% da pena)')}</div>`
            + (del ? `<div class="dm-card bad"><h4>🐀 Delação premiada<small>−60% da pena</small></h4><p>O promotor quer um nome. A rua descobre em poucos dias: você vira X9.</p><div class="dm-btns">${del}</div></div>` : ''));
    },
    alert() { return this.isX9(); },
    html() {
        const X = this.S.x9, S = this.S;
        return `<div class="dm-grid"><div class="dm-card${this.isX9() ? ' bad' : ''}"><h4>⚖️ Justiça<small>${S.wins} absolvição(ões) · ${S.losses} condenação(ões)</small></h4><p>Preso com 3 ★ ou mais, você vai a julgamento. O que pesa é o que ficou para trás: rosto, roupa, placa, arma, testemunhas. Um advogado amigo derruba provas.</p>`
            + `${this.isX9() ? `<p>🐀 <b>Você é X9</b>: entregou ${X.name}. Até o dia ${X.until} ninguém novo entra na sua rede, e na cadeia só o seguro te aceita.</p>` : ''}</div></div>${Submundo.logHtml(S.hist, '📚 Seus processos')}`;
    },
});
