// ============================================================================
// OrgUI — o painel de ORGANIZAÇÃO (tecla U; no celular, o botão ORG): as abas FACÇÃO (crime/Faccao.js), ATACADO (crime/Atacado.js),
// BICHO (careers/BichoDraw.js), REDE (os amigos — npc/Bonds.js), ESQUEMAS (crime/Esquemas.js) e as do submundo — MORRO, JUSTIÇA, NOME e FAMÍLIA (crime/Submundo.js). Uma janela só, com abas, para o jogador ver num lugar todas as obrigações e oportunidades do
// mundo do crime organizado (Brewer: informação agrupada por tarefa, estado sempre visível, próxima ação destacada).
// ============================================================================

const OrgUI = {
    tab: 'faccao', _p: null,
    TABS: [['faccao', '⚖️ Facção'], ['atacado', '📦 Atacado'], ['bicho', '🦁 Bicho'], ['rede', '🤝 Rede'], ['esquemas', '🗝️ Esquemas'],
        ['morro', '🏘 Morro'], ['justica', '⚖️ Justiça'], ['nome', '📰 Nome'], ['familia', '🏠 Família e rixas']],      // (abas novas e seções extras: crime/Submundo.js)

    toggle(g) { if (this._p && this._p.open) return this.close(); if (g.menu.isOpen || g.death || g.arrest || g.sleeping || (typeof Panel !== 'undefined' && Panel.anyOpen())) return; this.show(g); },
    close() { if (this._p) this._p.close(); },
    msg(t, ok) { if (this._p && this._p.open) this._p.msg(t, ok); },
    isOpen() { return !!(this._p && this._p.open); },

    show(g, tab) {
        if (tab) this.tab = tab;
        if (!this._p) {
            this._css();
            this._p = new Panel('orgBox', { width: 860, onAct: (a, arg) => this._act(g, a, arg) });
            window.addEventListener('keydown', (e) => { if (this._p.open && (e.key === 'u' || e.key === 'U')) { e.preventDefault(); e.stopPropagation(); this.close(); } }, true);
        }
        const tabs = `<div class="og-tabs">${this.TABS.map(([k, n]) => `<button class="og-t${k === this.tab ? ' on' : ''}" data-act="tab" data-arg="${k}">${n}${this._badge(g, k)}</button>`).join('')}</div>`;
        const own = this[this.tab] ? this[this.tab](g) : '', extra = Submundo.html(g, this.tab), body = own + extra;
        const keep = this._p.open ? this._p.$msg.textContent : '';
        this._p.show('ORGANIZAÇÃO', this._sub(g), tabs + body);
        if (keep) this._p.$msg.textContent = keep;
    },
    _badge(g, k) {
        if (k === 'faccao' && Faccao.sits.length) return ' <i class="og-b">!</i>';
        if (k === 'faccao' && Faccao.status >= 2 && Faccao.cebolaLate > 0) return ' <i class="og-b">!</i>';
        if (k === 'atacado' && Atacado.debts.some((d) => d.late)) return ' <i class="og-b">!</i>';
        if (k === 'rede' && typeof Bonds !== 'undefined' && Bonds.list.some((f) => f.ask)) return ' <i class="og-b">!</i>';
        if (k === 'esquemas' && typeof Esquemas !== 'undefined' && Esquemas.run.length) return ` <i class="og-b y">${Esquemas.run.length}</i>`;
        if (Submundo.badge(g, k)) return ' <i class="og-b">!</i>';
        if (k === 'bicho' && BichoDraw.pules.length) return ` <i class="og-b y">${BichoDraw.pules.length}</i>`;
        return '';
    },
    _sub(g) {
        const h = Faccao.home(), W = Faccao.WAR[Faccao.war.state];
        return h ? `${h.name} (${h.sigla}) · você é <b>${Faccao.STATUS[Faccao.status]}</b>${Faccao.suspended() ? ' <span style="color:#fda4af">de gancho</span>' : ''} · conceito <b>${Math.round(Faccao.conceito)}</b> · relação com o rival: <b style="color:${W[1]}">${W[0]}</b>` : 'Você não é morador de nenhum morro';
    },
    _act(g, a, arg) {
        if (a === 'tab') { this.tab = arg; this._p.msg(''); return this.show(g); }
        if (a.startsWith('f:')) Faccao.act(g, a.slice(2), arg);
        else if (a.startsWith('a:')) Atacado.act(g, a.slice(2), arg);
        else if (a.startsWith('b:')) BichoDraw.act(g, a.slice(2), arg);
        else if (a.startsWith('r:') || a.startsWith('e:')) { const t = this._net(g, a, arg); if (t) this._p.msg(t, true); }
        else if (a.startsWith('s:')) { const t = Submundo.act(g, a.slice(2), arg); if (t) this._p.msg(t.replace(/<[^>]+>/g, ''), true); }
        if (this._p.open) this.show(g);
    },
    _reqs(list) { return `<ul class="og-req">${list.map(([ok, t]) => `<li class="${ok ? 'ok' : ''}">${ok ? '✔' : '○'} ${t}</li>`).join('')}</ul>`; },

    // ------------------------------------------------------------------ FACÇÃO
    faccao(g) {
        const F = Faccao, B = (a, l, o = {}) => Panel.btn('f:' + a, l, o), d = F.day();
        let h = '';
        if (F.sits.length) h += F.sits.map((S) => `<div class="dm-card bad"><h4>⚖️ SITUAÇÃO: ${S.text}<small>prazo: ${S.due > d ? 'amanhã' : 'hoje'}</small></h4><p>Gravidade ${'●'.repeat(S.grav)}${'○'.repeat(3 - S.grav)} · ${S.wit ? 'tem testemunha' : 'sem testemunha'}. Faltar à ideia é pior que o erro.</p><div class="dm-btns">${B('ideia', F.inHome(g) ? 'IR PARA A IDEIA' : 'A ideia é no morro', { arg: S.id, pri: true, on: F.inHome(g) })}</div></div>`).join('');
        if (F.salve) {
            const S = F.salve;
            h += `<div class="dm-card on"><h4>${S.icon} SALVE: ${S.text}<small>prazo: dia ${S.due}</small></h4>${S.pay ? `<div class="dm-btns">${B('salvePay', `Levar ${brl(S.v)}`, { pri: true, on: g.inventory.cash >= S.v })}</div>` : `${Panel.bar(S.have / S.n, '#fbbf24')}<p>${S.have}/${S.n}${S.reward ? ` · recompensa ${brl(S.reward)} e +5 conceito` : ' · +5 conceito'}</p>`}</div>`;
        }
        h += '<div class="dm-grid">';
        // caminho na família
        let path = `<div class="dm-card"><h4>🪪 Seu lugar na família<small>${F.STATUS[F.status]}</small></h4>`;
        if (F.status === 0) path += `<p>Quem é do morro vira companheiro com serviço na boca (patente de Soldado) ou com respeito do tráfico. Companheiro já responde à disciplina.</p>`;
        if (F.status === 1) path += `<p>O batismo: virar irmão. Padrinho é fiador: responde pelos seus erros.</p>${this._reqs(F.batismoReqs(g))}<div class="dm-btns">${B('batizar', 'BATIZAR', { pri: true, on: F.canBaptize(g) })}</div>`;
        if (F.status === 2) path += `<p>Irmão em dia tem advogado, banco de apoio e atacado no consignado. O próximo passo é uma <b>sintonia</b>.</p>${this._reqs(F.roleReqs())}`;
        if (F.status >= 3) path += `<p>${F.ROLES[F.role].icon} <b>${F.ROLES[F.role].name}</b>: ${F.ROLES[F.role].desc} Salário de ${brl(F.ROLES[F.role].pay)} por semana.</p>`;
        if (F.status === 3) path += `<p style="margin-top:4px">Para virar <b>geral da quebrada</b>:</p>${this._reqs(F.geralReqs())}<div class="dm-btns">${B('geral', 'ASSUMIR A QUEBRADA', { pri: true, on: F.geralReqs().every((r) => r[0]) })}</div>`;
        if (F.padrinhos.length) path += `<p>Padrinhos: ${F.padrinhos.map((p) => `<b>${p.n}</b>`).join(', ')}</p>`;
        h += path + '</div>';
        // obrigações
        if (F.status >= 2) {
            let ob = `<div class="dm-card${F.cebolaLate ? ' bad' : ''}"><h4>🧅 Obrigações<small>${F.war.state === 'guerra' ? 'cebola suspensa (guerra)' : ''}</small></h4>`;
            ob += Panel.kv('Cebola (mensalidade)', `${brl(F.cebolaValue())} · vence dia ${F.cebolaDue}${F.cebolaLate ? ` · <span style="color:#fda4af">${F.cebolaLate} dia(s) de atraso</span>` : ''}`);
            ob += `<div class="dm-btns">${B('cebola', 'Pagar a cebola', { on: g.inventory.cash >= F.cebolaValue() && d >= F.cebolaDue - 6 })}${B('auto', F.autoPay ? '✔ Débito no vencimento' : 'Pagar na mão')}</div>`;
            if (F.rifa) ob += Panel.kv('Rifa', `${F.rifa.sold}/${F.rifa.n} bilhetes · repasse no dia ${F.rifa.due}`) + `<div class="dm-btns">${B('rifa', `Vender bilhete (${brl(F.RIFA_P)})`, { on: F.inHome(g) && F.rifa.sold < F.rifa.n })}${B('rifaPay', 'Repassar agora')}</div>`;
            ob += Panel.kv('Banco de apoio', F.loan ? `deve ${brl(F.loan.v)} até o dia ${F.loan.due}` : `até ${brl(F.loanMax())} a 10%`);
            ob += `<div class="dm-btns">${F.loan ? B('loanPay', `Quitar ${brl(F.loan.v)}`, { on: g.inventory.cash >= F.loan.v }) : B('loan', 'Pedir empréstimo', { on: F.member() })}</div></div>`;
            h += ob;
        }
        // sintonias
        if (F.status >= 2) {
            const can = F.roleReqs().every((r) => r[0]);
            h += `<div class="dm-card"><h4>🎛 Sintonias<small>${F.role ? 'troca a cada 7 dias' : can ? 'escolha uma' : 'ainda bloqueado'}</small></h4>${Object.entries(F.ROLES).map(([k, R]) => `<div class="dm-row"><span class="ic">${R.icon}</span><div class="t">${R.name} · ${brl(R.pay)}/sem<small>${R.desc}</small></div>${F.role === k ? '<span class="dm-tag g">sua</span>' : B('role', 'Assumir', { arg: k, on: can })}</div>`).join('')}</div>`;
        }
        // função
        if (F.role === 'disciplina' && F.member()) {
            h += `<div class="dm-card"><h4>⚖️ Casos para mediar<small>${F.judged} julgados</small></h4><p>Pena proporcional ao erro e ao contexto. Pesado demais revolta o morro; mole demais, a família.</p>${F.cases.length ? F.cases.map((C, i) => `<div class="dm-row"><div class="t"><b>${C.who}</b> ${C.fact}<small>${C.ctx}</small></div></div><div class="dm-btns">${F.RANK_V.map((v, j) => B('judge', v, { arg: `${i}:${j}` })).join('')}</div>`).join('') : '<p>Nenhum caso hoje.</p>'}</div>`;
        }
        if (F.role === 'cebola' && F.member()) h += `<div class="dm-card bad"><h4>🔐 O caixa</h4><p>Você fecha a planilha das mensalidades. Mexer no caixa é a regra mais grave depois da caguetagem.</p><div class="dm-btns">${B('desvio', 'Desviar do caixa')}</div></div>`;
        if (F.role === 'ajuda' && F.member()) h += `<div class="dm-card"><h4>🧺 Ajuda às famílias</h4><p>Cesta básica e auxílio para quem tem parente preso: comunidade +8.</p><div class="dm-btns">${B('ajudaWeek', `Entregar cestas (${brl(1500)})`, { on: g.inventory.cash >= 1500 })}</div></div>`;
        // guerra
        const W = F.war, r = F.rival();
        h += `<div class="dm-card"><h4>⚔️ ${F.sigla()} × ${r ? r.sigla : '—'}<small style="color:${F.WAR[W.state][1]}">${F.WAR[W.state][0]}</small></h4>${Panel.bar(W.t / 100, F.WAR[W.state][1])}<p>${W.state === 'guerra' ? 'Em guerra: cebola suspensa, batismo com um padrinho, rotas do atacado mais vigiadas e mais caras, ataques às bocas.' : W.state === 'tregua' ? `Trégua até o dia ${W.truce}.` : 'Cada rival derrubado esquenta o clima. Passou de 70, é guerra.'} Rivais derrubados por você: ${F.kills}.</p>${F.status >= 4 && W.state === 'guerra' ? `<div class="dm-btns">${B('tregua', `Negociar trégua (${brl(25000)})`)}</div>` : ''}</div>`;
        // estatuto
        h += `<div class="dm-card"><h4>📜 O estatuto (o "certo")<small>${F.status >= 1 ? 'vale para você' : 'vale para companheiros e irmãos'}</small></h4>${F.RULES.map(([i, t]) => `<div class="dm-row"><span class="ic">${i}</span><div class="t">${t}</div></div>`).join('')}</div>`;
        if (F.history.length) h += `<div class="dm-card"><h4>🗒 Caderninho da disciplina</h4>${F.history.slice(0, 8).map((t) => `<p>${t}</p>`).join('')}</div>`;
        return h + '</div>';
    },

    // ------------------------------------------------------------------ ATACADO
    atacado(g) {
        const A = Atacado, B = (a, l, o = {}) => Panel.btn('a:' + a, l, o), R = A.ROUTES[A.route], Q = A.quote();
        let h = '<div class="dm-grid">';
        h += `<div class="dm-card"><h4>🏚 Mineral e varejo<small>${A.minerals} mineral(is) extra</small></h4>${Panel.bar(A.stock / A.cap(), '#86efac')}`
            + Panel.kv('Estoque', `${A.stock} / ${A.cap()} kg${A.incoming() ? ` (+${A.incoming()} a caminho)` : ''}`) + Panel.kv('Varejo por dia', `${A.rate(g)} kg × ${brl(A.retailKg())}`)
            + Panel.kv('Já vendido', `${A.sold} kg · ${brl(A.earned)}`) + Panel.kv('Apreendido', `${A.seized} kg`)
            + `<p>O varejo escoa sozinho na virada do dia: a boca do morro (companheiro em diante), seus soldados nas ruas (Império) e bocas sócias.</p><div class="dm-btns">${B('mineral', `Alugar mineral +${A.MINERAL} kg (${brl(A.MINERAL_PRICE)})`, { on: A.minerals < 4 })}</div></div>`;
        h += `<div class="dm-card"><h4>🛒 Encomendar carga<small>${brl(Q.unit)}/kg no atacado</small></h4>`
            + Object.entries(A.ROUTES).map(([k, X]) => `<div class="dm-row"><span class="ic">${X.icon}</span><div class="t">${X.name} · até ${X.cap} kg · frete ${brl(X.frete)}<small>${X.desc} Apreensão ${Math.round(A.risk(k) * 100)}% · chega em ${X.days} dia(s)${A.canRoute(k) ? '' : X.need >= 3 ? ' · só Sintonia do Progresso ou geral' : ' · só irmão'}</small></div>${A.route === k ? '<span class="dm-tag g">escolhida</span>' : B('route', 'Usar', { arg: k, on: A.canRoute(k) })}</div>`).join('')
            + `<div class="dm-btns" style="align-items:center">${B('kg', '−10', { arg: -10 })}${B('kg', '−1', { arg: -1 })}<b style="min-width:70px;text-align:center">${A.kg} kg</b>${B('kg', '+1', { arg: 1 })}${B('kg', '+10', { arg: 10 })}${B('cons', A.cons ? '✔ Consignado' : 'À vista', { on: A.consLimit() > 0 || A.cons })}</div>`
            + Panel.kv('Agora', brl(Q.now)) + (A.cons ? Panel.kv('Em 5 dias (consignado +25%)', brl(Q.later)) : '') + Panel.kv('Limite no consignado', A.consLimit() ? `${A.consLimit()} kg (deve ${A.owedKg()} kg)` : 'só irmão em dia')
            + `<div class="dm-btns">${B('buy', `ENCOMENDAR ${A.kg} KG`, { pri: true })}</div>${A.last ? `<p>Última: ${A.last}</p>` : ''}</div>`;
        if (A.pick) h += `<div class="dm-card on"><h4>🧳 Carga no ponto de retirada</h4><p>${A.pick.kg} kg esperando. Busque pelo quadro de corres (J) — se não for, amanhã uma mula traz, com risco maior e 8% de taxa.</p></div>`;
        if (A.debts.length) h += `<div class="dm-card${A.debts.some((d) => d.late) ? ' bad' : ''}"><h4>💸 Consignado<small>${brl(A.owed())}</small></h4>${A.debts.map((D) => `<div class="dm-row"><div class="t">${D.kg} kg · ${brl(D.v)} até o dia ${D.due}${D.ap ? ' · <span style="color:#fda4af">carga apreendida</span>' : ''}${D.late ? ' · <span style="color:#fda4af">ATRASADO</span>' : ''}<small>${D.ap ? 'Apreensão é circunstancial: a família leva isso em conta no debate.' : 'Atrasou, vira calote: situação na família.'}</small></div>${B('pay', 'Pagar', { arg: D.id, on: g.inventory.cash >= D.v })}</div>`).join('')}</div>`;
        return h + '</div>';
    },

    // ------------------------------------------------------------------ BICHO
    bicho(g) {
        const D = BichoDraw, F = D.form, M = D.MODS[F.mod], B = (a, l, o = {}) => Panel.btn('b:' + a, l, o), open = D.open(g);
        const dr = D.dream(), pp = D.paper();
        const val = F.mod === 'grupo' ? D.label(F.val) : String(F.val).padStart(M.digits, '0');
        let h = '<div class="dm-grid">';
        h += `<div class="dm-card"><h4>✍️ Fazer a pule<small>${open ? `extração às ${D.HOUR}h` : 'extração de hoje já correu'}</small></h4>`
            + `<div class="dm-btns">${Object.entries(D.MODS).map(([k, X]) => F.mod === k ? `<span class="dm-tag g">${X.name} ${X.pay}×</span>` : B('mod', `${X.name} ${X.pay}×`, { arg: k })).join('')}</div>`
            + `<div class="dm-btns" style="align-items:center">${B('val', '◀', { arg: -1 })}<b style="min-width:150px;text-align:center;font-size:16px">${val}</b>${B('val', '▶', { arg: 1 })}${F.mod !== 'grupo' ? B('val', '+10', { arg: 10 }) + B('val', '+100', { arg: 100 }) : ''}${B('rand', '🎲')}</div>`
            + (F.mod === 'grupo' ? `<p>Dezenas do ${D.ANIMALS[F.val - 1]}: ${D.dezenas(F.val)}</p>` : '')
            + `<div class="dm-btns" style="align-items:center">${B('amt', '−50', { arg: -50 })}${B('amt', '−5', { arg: -5 })}<b style="min-width:80px;text-align:center">${brl(F.amt)}</b>${B('amt', '+5', { arg: 5 })}${B('amt', '+50', { arg: 50 })}${B('cerc', F.cerc ? '✔ Do 1º ao 5º (paga 1/5)' : 'Na cabeça (só o 1º)')}</div>`
            + Panel.kv('Se der', brl(D.payOf({ amt: F.amt, mod: F.mod, cerc: F.cerc })))
            + `<div class="dm-btns">${B('bet', 'ANOTAR A PULE', { pri: true, on: open && g.inventory.cash >= F.amt })}</div>`
            + `<p>💭 Palpite do sonho: quem sonhou com <b>${dr.what}</b> joga no ${D.label(dr.gp)}. 📰 O jornal dá ${D.label(pp)}. ${B('pick', 'Usar o do sonho', { arg: dr.gp })}</p></div>`;
        h += `<div class="dm-card"><h4>🎫 Suas pules de hoje<small>${D.pules.length}/6</small></h4>${D.pules.length ? D.pules.map((P) => `<p>${D.puleText(P)}</p>`).join('') : '<p>Nenhuma. Vale o escrito: o que está na pule é pago.</p>'}`
            + `<h4 style="margin-top:6px">📋 Resultados</h4>${D.hist.length ? D.hist.slice(0, 3).map((R) => `<p><b>Dia ${R.day}:</b> ${R.prizes.map((n, i) => `${i + 1}º ${String(n).padStart(4, '0')} ${D.ICONS[D.groupOf(n) - 1]}`).join(' · ')}</p>`).join('') : '<p>Ainda não teve extração.</p>'}<p>${D.statusSum()}</p></div>`;
        if (D.banker(g)) {
            const K = D.bank;
            h += `<div class="dm-card${K.rig ? ' bad' : ''}"><h4>🏦 Sua banca na extração<small>saldo ${K.net >= 0 ? '+' : '−'}${brl(Math.abs(K.net))}</small></h4><p>Toda extração a banca ganha ou perde conforme o que a cidade acertou. De vez em quando uma milhar cercada estoura a banca.</p>`
                + `<div class="dm-btns">${B('descarga', K.descarga ? '✔ Descarga contratada (−10% do movimento)' : 'Contratar descarga')}${B('rig', K.rig ? '✔ Mexendo no resultado' : 'Mexer no resultado (+25%)')}</div>`
                + (K.rig || K.suspicion ? `${Panel.bar(K.suspicion / 100, '#fb7185')}<p>Desconfiança da praça: ${Math.round(K.suspicion)}%</p>` : '') + `<p>Estouros: ${K.estouros} · calotes: ${K.calotes}</p></div>`;
        }
        return h + '</div>';
    },

    // ------------------------------------------------------------------ REDE (npc/Bonds.js) e ESQUEMAS (crime/Esquemas.js)
    _net(g, a, arg) {
        const [id, w] = String(arg).split('|');
        switch (a) {
            case 'r:chat': return Bonds.chat(g, id);
            case 'r:gift': return Bonds.gift(g, id);
            case 'r:intro': return Bonds.intro(g, id);
            case 'r:use': return Bonds.use(g, id, w || 'a');
            case 'r:yes': return Bonds.answer(g, id, true);
            case 'r:no': return Bonds.answer(g, id, false);
            case 'r:cut': { const f = Bonds.drop(id, Bonds.get(id) && Bonds.get(id).known ? 'cortado da rede (X9)' : 'você cortou relação'); return f ? `${f.name} saiu da sua rede.` : null; }
            case 'e:start': return Esquemas.start(g, arg);
            case 'e:stop': return Esquemas.stop(g, arg);
        }
        return null;
    },
    rede(g) {
        const N = Bonds, d = N.day(), B = (a, l, o = {}) => Panel.btn('r:' + a, l, o);
        let h = `<p>Consideração é a moeda da rua. Trate bem quem cruza seu caminho e a pessoa oferece o contato; cada amigo tem um ofício, uma habilidade e gente para te apresentar. <b>${N.list.length}/${N.MAX}</b> amigos.</p><div class="dm-grid">`;
        if (!N.list.length) h += '<div class="dm-card"><h4>Ninguém ainda</h4><p>Converse com as pessoas (de perto, ou tocando nelas no celular) e responda bem: quem gostar de você vai oferecer o número.</p></div>';
        for (const f of N.list) {
            const A = N.ARCH[f.arch], col = f.aff >= 60 ? '#22c55e' : f.aff >= 30 ? '#eab308' : '#ef4444', by = f.by && N.get(f.by);
            const ab = ['a', 'b'].filter((w) => A[w]).map((w) => { const X = A[w], cd = (f.cd[X.id] || -99) > d; return B('use', `${X.label}${cd ? ` (dia ${f.cd[X.id]})` : ` · −${X.aff}`}`, { arg: f.id + '|' + w, on: !cd && f.aff >= X.aff && !f.x9, pri: true }); }).join('');
            h += `<div class="dm-card${f.ask ? ' on' : f.known ? ' bad' : ''}"><h4>${f.emo} ${f.name}${f.known ? ' 🐀' : ''}<small>${A.label}${by ? ` · afilhado de ${by.name}` : ''}</small></h4>`
                + `<p>${A.about}</p>${Panel.kv('Consideração', Math.round(f.aff))}${Panel.bar(f.aff / 100, col)}`
                + (f.ask ? `<p>📞 <b>“${f.ask.t}”</b> <small>(até o dia ${f.ask.due})</small></p><div class="dm-btns">${B('yes', f.ask.v ? `Ajudar (${brl(f.ask.v)})` : 'Ajudar', { arg: f.id, pri: true, on: g.inventory.cash >= f.ask.v })}${B('no', 'Negar', { arg: f.id })}</div>` : '')
                + `<div class="dm-btns">${ab}</div>`
                + `<div class="dm-btns">${B('chat', 'Trocar ideia', { arg: f.id, on: f.chat !== d })}${B('gift', `Agrado ${brl(N.giftCost(f))}`, { arg: f.id, on: f.gift !== d && g.inventory.cash >= N.giftCost(f) })}${B('intro', `Me apresenta alguém (−10, precisa ${N.introNeed})`, { arg: f.id, on: N.introCan(f) })}${B('cut', f.known ? 'Cortar o X9' : 'Cortar relação', { arg: f.id })}</div></div>`;
        }
        h += '</div>';
        if (N.feed.length) h += `<div class="dm-card"><h4>📝 Recados</h4>${N.feed.slice(-6).reverse().map((x) => `<p><small>dia ${x.d}</small> ${x.t}</p>`).join('')}</div>`;
        return h;
    },
    esquemas(g) {
        const E = Esquemas, B = (a, l, o = {}) => Panel.btn('e:' + a, l, o);
        let h = '<p>Negócios que a sua rede abre. Cada dia o esquema pode CAIR: polícia investigando, amigo com pouca consideração ou um X9 na equipe aumentam o risco.</p><div class="dm-grid">';
        for (const id of Object.keys(E.DEFS)) {
            const D = E.DEFS[id], R = E.active(id), known = E.known(id);
            if (!known) { h += `<div class="dm-card"><h4>❔ ???<small>sem pista</small></h4><p>Alguém na rua (ou um amigo matuto) pode te contar de um negócio grande.</p></div>`; continue; }
            const pay = D.pay ? `${brl(D.pay[0])}–${brl(D.pay[1])}` : D.mul ? `${Math.round((D.mul - 1) * 100)}% de juros` : D.fee ? `custa ${brl(D.fee)}/dia` : 'todo dia';
            h += `<div class="dm-card${R ? ' on' : ''}"><h4>${D.emo} ${D.name}<small>${D.days ? `${D.days} dia(s)` : 'contínuo'} · ${pay}</small></h4><p>${D.about}</p>`
                + (R ? `${Panel.kv('Situação', D.daily ? 'rodando' : `faltam ${R.left} dia(s)`)}${Panel.kv('Risco hoje', Math.round(E.risk(g, R) * 100) + '%')}${D.daily ? `<div class="dm-btns">${B('stop', 'Encerrar', { arg: id })}</div>` : ''}`
                    : `${this._reqs(E.reqs(g, id))}<div class="dm-btns">${B('start', 'Começar', { arg: id, pri: true, on: E.can(g, id) })}</div>`)
                + '</div>';
        }
        h += '</div>';
        if (E.log.length) h += `<div class="dm-card"><h4>📝 Histórico</h4>${E.log.slice(-6).reverse().map((x) => `<p><small>dia ${x.d}</small> ${x.t}</p>`).join('')}</div>`;
        return h;
    },
    _css() {
        const st = document.createElement('style');
        st.textContent = `
            #orgBox .og-tabs { display: flex; gap: 6px; margin-bottom: 4px; justify-content: center; flex-wrap: wrap; }
            #orgBox .og-t { font: 700 13px var(--font); color: var(--tx-2); background: var(--card); border: 1px solid var(--line-2); border-radius: 99px; padding: 7px 14px; cursor: pointer; }
            #orgBox .dm-row { flex-wrap: wrap; } #orgBox .dm-row .t { flex: 1 1 120px; }
            #orgBox .og-t.on { color: #fff; background: var(--card-on, rgba(255,255,255,.14)); border-color: var(--tx); }
            #orgBox .og-b { display: inline-block; min-width: 16px; padding: 0 4px; border-radius: 99px; background: #f43f5e; color: #fff; font: 800 11px var(--font); font-style: normal; text-align: center; }
            #orgBox .og-b.y { background: #fbbf24; color: #111; }
            #orgBox .og-req { margin: 2px 0; padding-left: 4px; list-style: none; font-size: 12px; color: var(--tx-3); } #orgBox .og-req li.ok { color: #86efac; }
            .fx-log { flex: none; display: flex; flex-direction: column; gap: 6px; font-size: 13px; line-height: 1.45; max-height: 40vh; overflow-y: auto; } .fx-log p { margin: 0; }
            @media (max-height: 520px) { .fx-log { max-height: 34vh; font-size: 12px; } .fx-o { padding: 6px 10px !important; } }
            .fx-opts { display: flex; flex-direction: column; gap: 6px; } .fx-o { text-align: left; white-space: normal !important; } .fx-o b { display: block; } .fx-o small { color: var(--tx-3); font-weight: 500; }
            .fx-ver { margin-top: 6px; padding: 10px; border-radius: 10px; font: 800 14px var(--font-d); text-align: center; background: rgba(255,255,255,.06); }
            .fx-ver.v0, .fx-ver.v1 { color: #86efac; } .fx-ver.v2 { color: #fbbf24; } .fx-ver.v3, .fx-ver.v4 { color: #fb7185; }`;
        document.head.appendChild(st);
    },
};
