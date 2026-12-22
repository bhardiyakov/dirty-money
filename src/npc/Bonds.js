// ============================================================================
// Bonds — a REDE DE CONSIDERAÇÃO: até 10 AMIGOS de verdade, feitos na conversa (npc/Talk.js) ou apresentados por outro amigo.
//   • CONSIDERAÇÃO (0..100) é a moeda: sobe com bom papo, agrados e favores que você faz; desce com desprezo, abandono e com os favores
//     que você pede. Quem você trata bem na rua lembra de você (memória por pessoa) — e, passado o ponto, oferece o contato.
//   • Cada amigo tem um OFÍCIO (o advogado, o escrivão, o PM do arrego, o despachante, o doleiro, o receptador, o mecânico, o olheiro,
//     a enfermeira, o bicheiro, o matuto, o comerciante) — com uma HABILIDADE que mexe no jogo (some com o inquérito, tira estrela,
//     lava dinheiro, cura sem ficha, vigia a polícia…) e com CONTATOS que ele pode te APRESENTAR.
//   • Quem apresenta é PADRINHO: responde pelo apadrinhado (se o novo amigo caguetar, o padrinho perde consideração com você).
//   • Reciprocidade: amigos PEDEM favores (dinheiro, guardar uma encomenda, uma carona); ajudar sobe muito, negar desce. Amigo
//     esquecido esfria (−1/dia depois de 3 dias sem notícia).
//   • X9: amigo com consideração baixa e você com a ficha suja pode CAGUETAR (a polícia abre inquérito). Ninguém avisa quem foi —
//     a fofoca da rua (Talk 'gossip') ou o olheiro entregam o rato, e aí você corta a relação.
//   • Os amigos são a porta dos ESQUEMAS (crime/Esquemas.js): cada esquema pede certos ofícios na rede.
// Painel: Organização (tecla U / botão ORGANIZAÇÃO) → aba 🤝 Rede. Guardado no save.
// ============================================================================

const Bonds = {
    MAX: 10,
    FRIEND_AT: 24,           // consideração na rua a partir da qual a pessoa oferece o contato
    list: [], feed: [], seq: 0, watchUntil: -1, burnerUntil: -1, _met: new Map(), _scan: 0, _warnT: 0,

    // ------------------------------------------------------------------ os ofícios
    // crook: anda no crime (pode ser preso e caguetar mais fácil) · intro: quem ele conhece · names: como se chamam · a: a habilidade
    ARCH: {
        advogado: { emo: '⚖️', label: 'Advogado', crook: false, names: ['Dr. Moacir', 'Dra. Vera', 'Dr. Lindolfo', 'Dr. Paulão'], intro: ['escrivao', 'doleiro', 'comerciante'],
            about: 'O "gravata": acompanha teu caso, tira tua arma do confisco e, se você cair, entra com o habeas corpus.',
            a: { id: 'lawyer', label: 'Acompanhar meu caso (3 dias)', aff: 12, cd: 3 } },
        escrivao: { emo: '🗂️', label: 'Escrivão', crook: false, names: ['Neide do Cartório', 'Seu Jairo', 'Valdeci', 'Rosângela'], intro: ['pm', 'despachante', 'advogado'],
            about: 'Trabalha na delegacia. Inquérito na mão dele pode… se perder na gaveta.',
            a: { id: 'gaveta', label: 'Sumir com o inquérito', aff: 25, cd: 4 } },
        pm: { emo: '👮', label: 'PM do arrego', crook: true, names: ['Cabo Valdir', 'Sargento Rocha', 'Soldado Edson', 'Cabo Lena'], intro: ['escrivao', 'olheiro', 'mecanico'],
            about: 'Conhece a escala da viatura. Por consideração, alivia a barra; com o ARREGO pago, o bairro fica cego.',
            a: { id: 'alivio', label: 'Aliviar a barra (−1 ★)', aff: 15, cd: 1 } },
        despachante: { emo: '🪪', label: 'Despachante', crook: true, names: ['Zé Carimbo', 'Marlene', 'Tião Xerox', 'Bigode'], intro: ['mecanico', 'doleiro', 'escrivao'],
            about: 'Documento, chip, placa: tudo tem um jeito. Te deixa com outra cara pra polícia.',
            a: { id: 'doc', label: 'Documento novo (some a descrição)', aff: 15, cd: 3 }, b: { id: 'chip', label: 'Chip bucha (anti-grampo, 3 dias) · R$ 600', aff: 3, cd: 1 } },
        doleiro: { emo: '💱', label: 'Doleiro', crook: true, names: ['Seu Abraão', 'Kiko Câmbio', 'Dona Iara', 'Toninho'], intro: ['comerciante', 'bicheiro', 'advogado'],
            about: 'Faz o dinheiro sujo atravessar a cidade e voltar limpo. Cobra caro, não pergunta nada.',
            a: { id: 'lavar', label: 'Lavar por fora (até R$ 40 mil, 18%)', aff: 4, cd: 1 } },
        receptador: { emo: '💍', label: 'Receptador', crook: true, names: ['Turco', 'Dona Zezé', 'Gringo', 'Paulinho Ouro'], intro: ['mecanico', 'matuto', 'olheiro'],
            about: 'Compra o que caiu do caminhão. Paga melhor que a loja e some com a peça.',
            a: { id: 'joias', label: 'Desovar as joias (85%)', aff: 3, cd: 1 } },
        mecanico: { emo: '🔧', label: 'Mecânico do desmanche', crook: true, names: ['Baixinho da Oficina', 'Careca', 'Juninho Funilaria', 'Seu Nonato'], intro: ['receptador', 'despachante', 'matuto'],
            about: 'Esquenta placa, troca a cor, desmonta em uma noite. Carro que passa por ele não existe mais.',
            a: { id: 'placa', label: 'Esquentar o carro (polícia esquece o veículo)', aff: 10, cd: 2 } },
        olheiro: { emo: '👀', label: 'Olheiro', crook: true, names: ['Pivete', 'Fogueteiro', 'Mosquito', 'Dedé'], intro: ['pm', 'receptador', 'enfermeira'],
            about: 'Vê tudo da laje. Solta o rojão quando os home sobem — e ouve quem anda falando de você.',
            a: { id: 'vigia', label: 'Ficar de vigia (24h)', aff: 8, cd: 2 }, b: { id: 'rato', label: 'Descobrir quem me caguetou', aff: 15, cd: 3 } },
        enfermeira: { emo: '🩺', label: 'Enfermeira', crook: false, names: ['Dona Socorro', 'Cláudia', 'Enfermeiro Rui', 'Tia Jô'], intro: ['olheiro', 'advogado', 'comerciante'],
            about: 'Costura um tiro na cozinha de casa. Sem ficha de hospital, sem polícia perguntando.',
            a: { id: 'cura', label: 'Cuidar dos ferimentos', aff: 6, cd: 1 } },
        bicheiro: { emo: '🦁', label: 'Bicheiro', crook: true, names: ['Seu Castor', 'Miro do Ponto', 'Dona Glória', 'Capitão'], intro: ['doleiro', 'pm', 'comerciante'],
            about: 'Dono de pontos do bicho. Dá prêmio "frio" (dinheiro limpo) e te põe de sócio num ponto.',
            a: { id: 'premio', label: 'Prêmio frio (até R$ 10 mil, 10%)', aff: 8, cd: 3 } },
        matuto: { emo: '🚛', label: 'Matuto', crook: true, names: ['Paraguaio', 'Seu Bené', 'Mineiro', 'Cigano'], intro: ['receptador', 'mecanico', 'bicheiro'],
            about: 'Traz mercadoria da fronteira. Conhece as cargas que passam na estrada — e quem compra.',
            a: { id: 'rota', label: 'Contar de uma carga (abre um esquema)', aff: 12, cd: 3 } },
        comerciante: { emo: '🏪', label: 'Comerciante', crook: false, names: ['Seu Manoel', 'Dona Fátima', 'Japa do Mercado', 'Arlindo'], intro: ['doleiro', 'bicheiro', 'enfermeira'],
            about: 'Tem CNPJ, nota fiscal e funcionário. Dá ÁLIBI e empresta o nome para uma fachada (o LARANJA).',
            a: { id: 'alibi', label: 'Me dar um álibi (apaga o último crime)', aff: 18, cd: 3 } },
    },
    // de quem vem o ofício (o papel de quem virou amigo na rua)
    BY_ROLE: { policial: ['pm', 'escrivao'], traficante: ['olheiro', 'matuto', 'receptador'], atendente: ['comerciante', 'doleiro'], cliente: ['enfermeira', 'advogado', 'despachante'],
        motorista: ['mecanico', 'matuto', 'despachante'], evento: ['bicheiro', 'olheiro', 'receptador'], figurante: ['receptador', 'despachante', 'olheiro'] },
    BY_PLACE: { favela: ['olheiro', 'enfermeira', 'receptador', 'bicheiro'], centro: ['advogado', 'escrivao', 'doleiro', 'despachante', 'comerciante'], porto: ['matuto', 'mecanico', 'receptador'],
        praia: ['comerciante', 'bicheiro', 'enfermeira'] },
    // o que o amigo conta quando você troca uma ideia (o tom: proceder, consideração, a rua)
    CHAT: {
        advogado: ['Juiz de plantão hoje é dos bons. Se for cair, cai hoje.', 'Não assina nada sem eu ler. Nada.', 'Delegado não é teu amigo. Nem quando sorri.', 'O processo anda devagar pra quem tem advogado bom.'],
        escrivao: ['Tem pasta com teu nome rodando lá, viu? Por enquanto tá parada.', 'O delegado novo quer mostrar serviço. Cuidado essa semana.', 'Papel é papel. Papel some.', 'Ninguém lê inquérito inteiro, só eu.'],
        pm: ['Escala mudou. Quinta a viatura não sobe.', 'O comandante quer número. Não me dá número, hein.', 'Arrego em dia, amizade em dia.', 'Tem uns colegas meus que não são de confiança. Fica esperto.'],
        despachante: ['Foto 3x4 e um nome novo. Dois dias.', 'Placa fria é igual roupa: troca e ninguém reconhece.', 'O sistema cai toda sexta. Sexta é dia de resolver.', 'Chip pré-pago no nome de defunto. Ninguém grampeia defunto.'],
        doleiro: ['Dinheiro tem cheiro. Eu tiro o cheiro.', 'Real vira dólar, dólar vira imóvel, imóvel vira aluguel. Limpinho.', 'Nunca guarda tudo num lugar só.', 'Quem ostenta, cai. Anda de carro velho.'],
        receptador: ['Ouro eu derreto no mesmo dia.', 'Relógio com número de série eu não pego, nem vem.', 'Teve uma batida na feira do rolo, segura a mercadoria uns dias.', 'Pago na hora, à vista. Sem nota, claro.'],
        mecanico: ['Em quatro horas teu carro vira peça.', 'Chassi remarcado é arte, meu filho.', 'Carro roubado não fica parado na porta de casa. Nunca.', 'Esse motor aí tá pedindo socorro.'],
        olheiro: ['Os home subiram duas vezes hoje.', 'Tem um carro prata rondando, placa de fora.', 'Fiquei sabendo de umas conversas sobre tu. Nada de mais… ainda.', 'Da laje eu vejo a cidade inteira.'],
        enfermeira: ['Tiro de raspão eu costuro com linha de pesca.', 'Toma isso aqui de oito em oito horas. E para de levar tiro.', 'No hospital eles anotam tudo. Aqui não.', 'Come direito, você tá pálido.'],
        bicheiro: ['Deu vaca na cabeça hoje. Quem jogou, ganhou.', 'Vale o escrito. Sempre.', 'O ponto da praça rende mais que muita firma.', 'A polícia joga no bicho também, sabia?'],
        matuto: ['A estrada tá quente. Tão parando caminhão no posto.', 'Carga de eletrônico passa toda terça.', 'Na fronteira o preço é um; aqui é dez vezes.', 'Mercadoria boa não fica parada, gira.'],
        comerciante: ['Movimento tá fraco, mas a nota sai cheia.', 'O fiscal passou aqui ontem. Gente boa, levou um panetone.', 'Empresa no meu nome é empresa limpa.', 'Se alguém perguntar, você tava aqui comigo.'],
    },
    // os favores que eles pedem
    ASKS: [
        { t: 'Me empresta R$ {v}? Te devolvo… quando der.', v: [500, 2500], aff: 15 },
        { t: 'Paga o advogado do meu sobrinho? R$ {v}. Fico te devendo essa.', v: [1500, 4000], aff: 18 },
        { t: 'Segura uma encomenda pra mim uns dias? Não abre.', v: [0, 0], aff: 14, risk: 'possession' },
        { t: 'Tô sem carro. Me arruma R$ {v} pro conserto?', v: [800, 2000], aff: 12 },
        { t: 'Minha mãe tá internada. Ajuda com R$ {v} dos remédios?', v: [400, 1200], aff: 16 },
        { t: 'Tô devendo pros caras. R$ {v} ou eu tô ferrado.', v: [2000, 6000], aff: 20 },
    ],

    _pick(a) { return a[Math.floor(Math.random() * a.length)]; },
    day() { return typeof Economy !== 'undefined' ? Economy.day : 0; },
    flash(g, t) { if (g && g._flash) g._flash(t); },
    log(t) { this.feed.push({ d: this.day(), t }); if (this.feed.length > 14) this.feed.shift(); },
    get(id) { return this.list.find((f) => f.id === id) || null; },
    has(arch) { return this.list.some((f) => f.arch === arch && !f.out); },
    best(arch) { return this.list.filter((f) => f.arch === arch && !f.out).sort((a, b) => b.aff - a.aff)[0] || null; },
    full() { return this.list.length >= this.MAX; },
    _aff(f, d) { f.aff = Math.max(0, Math.min(100, f.aff + d)); },

    // ------------------------------------------------------------------ a memória da rua (quem você tratou bem ou mal)
    // Talk chama a cada desfecho. Devolve a consideração que a pessoa tem por você agora.
    GAIN: { great: 12, good: 7, calm: 3, deal: 9, bond: 0, meh: -1, argue: -6, offended: -12, insult: -20, fight: -30, armed: -30, flee: -15, desacato: -25, provoked: -25, backoff: -10 },
    onTalk(S, out) {
        if (S && S.key) Rixa.onTalk(S, out);                                    // (humilhado: às vezes não esquece — crime/Rixa.js)
        if (!S || !S.key) return 0;
        const m = this._met.get(S.key) || { aff: 0, n: 0 };
        m.aff = Math.max(-60, Math.min(60, m.aff + (this.GAIN[out] || 0))); m.n++;
        this._met.set(S.key, m);
        if (this._met.size > 400) this._met.delete(this._met.keys().next().value);
        return m.aff;
    },
    mem(S) { return S && S.key ? this._met.get(S.key) || null : null; },
    // A pessoa oferece o contato (Talk encadeia o assunto 'bond').
    ready(S) {
        const m = this.mem(S);
        return !!m && m.aff >= this.FRIEND_AT && !m.offered && !this.full() && !Processo.isX9() && S.kind !== 'persona';
    },
    // Fechou a amizade com quem estava falando.
    befriend(g, S) {
        const m = this.mem(S); if (m) m.offered = true;
        if (this.full()) return null;
        let pool = this.BY_ROLE[S.role] || [];
        if (!pool.length && typeof Dialogues !== 'undefined') { const q = S.pos(), C = Dialogues.context(g, q.x, q.z); for (const k in this.BY_PLACE) if (C[k]) pool = this.BY_PLACE[k]; }
        if (!pool.length) pool = Object.keys(this.ARCH);
        const fresh = pool.filter((a) => !this.has(a));
        const f = this.add(this._pick(fresh.length ? fresh : pool), Math.max(30, m ? m.aff + 10 : 30), null);
        this.flash(g, `🤝 Nova amizade: ${f.emo} ${f.name} (${this.ARCH[f.arch].label}) — veja na Organização → Rede`);
        return f;
    },
    add(arch, aff = 30, by = null) {
        if (this.full() || !this.ARCH[arch]) return null;
        const A = this.ARCH[arch], used = new Set(this.list.map((f) => f.name));
        const name = this._pick(A.names.filter((n) => !used.has(n)).concat(used.size >= A.names.length ? A.names : []).filter(Boolean)) || A.names[0];
        const f = { id: 'b' + (++this.seq), arch, name, emo: A.emo, aff, by, met: this.day(), last: this.day(), cd: {}, x9: false, known: false, ask: null, gift: -1, chat: -1 };
        this.list.push(f);
        this.log(`${f.emo} ${f.name} (${A.label}) entrou na sua rede${by && this.get(by) ? `, apresentado por ${this.get(by).name}` : ''}.`);
        return f;
    },
    drop(id, why = 'cortou relação') {
        const i = this.list.findIndex((f) => f.id === id); if (i < 0) return null;
        const f = this.list.splice(i, 1)[0];
        this.log(`${f.emo} ${f.name}: ${why}.`);
        return f;
    },

    // ------------------------------------------------------------------ o que você faz pelo amigo
    chat(g, id) {
        const f = this.get(id); if (!f) return null;
        if (f.chat === this.day()) return 'Vocês já conversaram hoje.';
        f.chat = this.day(); f.last = this.day(); this._aff(f, 4);
        const line = this._pick(this.CHAT[f.arch]);
        this.log(`${f.emo} ${f.name}: “${line}”`);
        return `${f.name}: “${line}” (+4 consideração)`;
    },
    giftCost(f) { return 300 + Math.round(f.aff * 12); },
    gift(g, id) {
        const f = this.get(id); if (!f) return null;
        if (f.gift === this.day()) return `${f.name} já ganhou um agrado hoje.`;
        const v = this.giftCost(f);
        if (g.inventory.cash < v) return `Precisa de ${brl(v)} em dinheiro vivo.`;
        g.inventory.cash -= v; f.gift = this.day(); f.last = this.day(); this._aff(f, 9);
        return `Agrado de ${brl(v)} para ${f.name} (+9 consideração).`;
    },
    // Apresentação: o amigo (consideração ≥ 50) te leva a alguém do círculo dele.
    introNeed: 50,
    introCan(f) { return f.aff >= this.introNeed && !this.full() && !Processo.isX9() && this.ARCH[f.arch].intro.some((a) => !this.has(a)); },
    intro(g, id) {
        const f = this.get(id); if (!f) return null;
        if (this.full()) return 'Sua rede está cheia (10). Corte alguém antes.';
        if (Processo.isX9()) return `${f.name}: “Com o teu nome do jeito que está? Ninguém quer te conhecer.”`;
        if (f.aff < this.introNeed) return `${f.name} ainda não te considera o bastante (precisa de ${this.introNeed}).`;
        const pool = this.ARCH[f.arch].intro.filter((a) => !this.has(a));
        if (!pool.length) return `${f.name} já te apresentou todo mundo que conhece.`;
        this._aff(f, -10); f.last = this.day();
        const n = this.add(this._pick(pool), 32 + Math.round(f.aff / 5), f.id);
        return `${f.name} te apresentou ${n.emo} ${n.name} (${this.ARCH[n.arch].label}). Agora ele é seu padrinho nessa.`;
    },
    // O pedido do amigo
    answer(g, id, yes) {
        const f = this.get(id); if (!f || !f.ask) return null;
        const A = f.ask; f.ask = null; f.last = this.day();
        if (!yes) { this._aff(f, -12); this.log(`${f.emo} ${f.name} ficou chateado: você negou o favor.`); return `Você negou. ${f.name} não gostou (−12).`; }
        if (A.v && g.inventory.cash < A.v) { f.ask = A; return `Precisa de ${brl(A.v)} em dinheiro vivo.`; }
        if (A.v) g.inventory.cash -= A.v;
        this._aff(f, A.aff);
        if (A.risk && Math.random() < 0.15 && g.heat) { g.heat.fileEvidence(A.risk); this.log(`${f.emo} A encomenda de ${f.name} deu problema: a polícia abriu inquérito.`); return `Favor feito… mas a encomenda era quente. Inquérito aberto (+${A.aff} com ${f.name}).`; }
        return `Favor feito para ${f.name} (+${A.aff} consideração).`;
    },

    // ------------------------------------------------------------------ o que o amigo faz por você
    use(g, id, which = 'a') {
        const f = this.get(id); if (!f) return null;
        const A = this.ARCH[f.arch][which]; if (!A) return null;
        if (f.x9) return `${f.name} anda estranho… não atende.`;
        if ((f.cd[A.id] || -99) > this.day()) return `${f.name} só pode de novo no dia ${f.cd[A.id]}.`;
        if (f.aff < A.aff) return `${f.name} não te deve tanto assim (precisa de ${A.aff} de consideração).`;
        const r = this._do(g, f, A.id);
        if (!r.ok) return r.t;
        this._aff(f, -A.aff); f.cd[A.id] = this.day() + A.cd; f.last = this.day();
        this.log(`${f.emo} ${f.name}: ${A.label}.`);
        return r.t;
    },
    _do(g, f, id) {
        const H = g.heat, inv = g.inventory, W = g.wanted, ok = (t) => ({ ok: true, t }), no = (t) => ({ ok: false, t });
        switch (id) {
            case 'lawyer': if (!H) return no('—'); H.lawyerUntil = Math.max(H.lawyerUntil, H.now()) + 72; return ok(`${f.name} pegou teu caso: 3 dias de advogado (fiança menor, armas ficam com você).`);
            case 'gaveta':
                if (!H || !H.record.isDirty) return no('Não tem inquérito nenhum contra você.');
                if (W && W.level > 0) return no('Com a polícia atrás de você agora, nem o escrivão segura.');
                H.record.clear(); if (H.state === HeatState.INVESTIGATION) H._settle();
                return ok(`${f.name}: “Que inquérito?” — a pasta sumiu da gaveta. Ficha limpa.`);
            case 'alivio':
                if (W && W.level > 0) { if (W.level > 3) return no('Com essa barra toda, nem o batalhão inteiro alivia.'); W._set(W.level - 1, 'bribe'); return ok(`${f.name} mandou a viatura pro outro lado (−1 ★).`); }
                if (typeof Standing !== 'undefined' && Standing.heat > 0) { Standing.heat = Math.max(0, Standing.heat - 30); return ok(`${f.name} segurou a operação no morro (pressão −30).`); }
                return no('Não tem barra nenhuma pra aliviar agora.');
            case 'doc':
                if (typeof Traces !== 'undefined') Traces.desc = null;
                if (g.evidence) g.evidence.clear();
                return ok(`${f.name} te deu documento novo: a polícia perdeu a tua descrição.`);
            case 'chip':
                if (inv.cash < 600) return no('O chip custa R$ 600 em dinheiro vivo.');
                inv.cash -= 600; this.burnerUntil = this.day() + 3;
                return ok('Chip bucha no bolso: 3 dias sem grampo nas ligações.');
            case 'lavar': {
                const v = Math.min(40000, inv.cash); if (v < 500) return no('Pouco dinheiro sujo para valer a viagem.');
                inv.cash -= v; inv.clean += Math.round(v * 0.82);
                return ok(`${f.name} lavou ${brl(v)} → ${brl(Math.round(v * 0.82))} limpos.`);
            }
            case 'joias': {
                if (!inv.jewels) return no('Você não tem joia nenhuma.');
                const v = Math.round(inv.jewelValue * 0.85); inv.cash += v; const n = inv.jewels; inv.jewels = 0; inv.jewelValue = 0;
                return ok(`${f.name} levou ${n} peça(s): ${brl(v)} na mão, sem rastro.`);
            }
            case 'placa': {
                const E = g.evidence; if (!E || !E.playerProfile.vehicleId) return no('A polícia não tem carro nenhum ligado a você.');
                E.playerProfile.vehicleId = null; return ok(`${f.name} esquentou o carro: placa nova, cor nova. A polícia esqueceu o veículo.`);
            }
            case 'vigia': this.watchUntil = (g.dayNight ? this._hours(g) : 0) + 24; return ok(`${f.name} tá na laje: 24h de aviso quando a polícia chegar perto.`);
            case 'rato': {
                const r = this.list.find((x) => x.x9 && !x.known);
                if (!r) return ok(`${f.name}: “Ninguém da tua rede tá falando. Por enquanto.”`);
                r.known = true; return ok(`${f.name}: “Quem tá abrindo a boca é ${r.name}.” 🐀`);
            }
            case 'cura': { const p = g.player; if (p.hp >= p.maxHp) return no('Você não tem ferimento nenhum.'); p.hp = p.maxHp; return ok(`${f.name} cuidou de você. Sem ficha de hospital.`); }
            case 'premio': {
                const v = Math.min(10000, inv.cash); if (v < 300) return no('Pouco dinheiro sujo.');
                inv.cash -= v; inv.clean += Math.round(v * 0.9);
                return ok(`Seu "prêmio" no bicho: ${brl(Math.round(v * 0.9))} limpos.`);
            }
            case 'rota': if (typeof Esquemas === 'undefined') return no('—'); Esquemas.lead('carga', `${f.name} contou de uma carga`); return ok(`${f.name} contou de uma carga na estrada: esquema ROUBO DE CARGA liberado.`);
            case 'alibi': {
                if (!H || !H.record.isDirty) return no('Nenhum crime na sua ficha para precisar de álibi.');
                const c = H.record.crimes.pop(); if (!H.record.isDirty && H.state === HeatState.INVESTIGATION) H._settle();
                return ok(`${f.name} jura que você estava com ele${c ? ` (some: ${c.type})` : ''}.`);
            }
        }
        return no('—');
    },
    _hours(g) { return this.day() * 24 + (g.dayNight ? g.dayNight.hour : 0); },

    // ------------------------------------------------------------------ o tempo
    update(g, dt) {
        if (this.watchUntil < 0 || (this._scan -= dt) > 0) return;
        this._scan = 1;
        if (this._hours(g) > this.watchUntil) { this.watchUntil = -1; this.flash(g, '👀 O olheiro desceu da laje (vigia acabou)'); return; }
        if ((this._warnT -= 1) > 0 || !g.policeManager || g.mode !== 'player' && g.mode !== 'car') return;
        const P = g.player.position, near = (g.policeManager.officers || []).some((o) => o.alive !== false && o.position && hypot(o.position.x - P.x, o.position.z - P.z) < 55);
        if (near) { this._warnT = 25; this.flash(g, '🎆 Rojão! O olheiro avisou: polícia chegando perto.'); }
    },
    onNewDay(g) {
        if (!g || !g.inventory) return;
        const d = this.day(), dirty = g.heat && g.heat.record.isDirty;
        for (const f of this.list.slice()) {
            if (d - f.last >= 3) this._aff(f, -1);                                   // amizade sem notícia esfria
            if (f.ask && d > f.ask.due) { f.ask = null; this._aff(f, -8); this.log(`${f.emo} ${f.name} esperou sua ajuda e você sumiu (−8).`); }
            // X9: com pouca consideração e a sua ficha suja, ele abre a boca (o crook mais fácil)
            const p = f.aff < 20 && dirty ? (20 - f.aff) / 100 * (this.ARCH[f.arch].crook ? 0.6 : 0.35) : 0;
            if (Math.random() < p) this._snitch(g, f);
        }
        const free = this.list.filter((f) => !f.ask && !f.x9);
        if (free.length && Math.random() < 0.3) {
            const f = this._pick(free), A = this._pick(this.ASKS), v = A.v[1] ? Math.round((A.v[0] + Math.random() * (A.v[1] - A.v[0])) / 50) * 50 : 0;
            f.ask = { t: A.t.replace('{v}', v ? brl(v).replace('R$ ', '') : ''), v, aff: A.aff, risk: A.risk || null, due: d + 2 };
            this.flash(g, `📞 ${f.emo} ${f.name} pediu um favor (Organização → Rede)`);
        }
    },
    _snitch(g, f) {
        f.x9 = true;
        if (g.heat) g.heat.fileEvidence('fraud');
        this.flash(g, '🐀 Alguém da sua rede abriu a boca: a polícia abriu inquérito. Quem foi?');
        this.log('🐀 Teve caguetagem na rede. Ninguém sabe quem foi… ainda.');
        const P = f.by && this.get(f.by); if (P) this._aff(P, -20);                  // (o padrinho responde pelo apadrinhado)
    },
    // A fofoca da rua (Talk 'gossip' bem respondido) às vezes entrega o rato.
    gossip() {
        const r = this.list.find((x) => x.x9 && !x.known);
        if (r && Math.random() < 0.5) { r.known = true; this.log(`🐀 A rua contou: ${r.name} anda conversando com a polícia.`); return `Ó… o tal de ${r.name} anda de papinho com a polícia. Fica esperto.`; }
        return null;
    },
    // Depois da cadeia: o advogado amigo entra com o habeas corpus (metade da fiança volta).
    afterArrest(g, report) {
        const f = this.best('advogado');
        if (!f || f.aff < 30 || !report || !report.bail) return;
        const back = Math.round(report.bail * 0.5); g.inventory.cash += back; this._aff(f, -10);
        this.log(`⚖️ ${f.name} entrou com habeas corpus: ${brl(back)} da fiança voltaram.`);
        setTimeout(() => this.flash(g, `⚖️ ${f.name} entrou com habeas corpus: ${brl(back)} da fiança de volta`), 2500);
    },
    // Grampo (Phone): ligações com a polícia investigando podem virar prova — o chip bucha protege.
    onCall(g, p = 0.15) {
        if (!g.heat || g.heat.state !== HeatState.INVESTIGATION || this.day() <= this.burnerUntil || Math.random() > p) return false;
        g.heat.fileEvidence('fraud');
        this.flash(g, '📞 Grampo! A polícia ouviu a ligação (chip bucha com o despachante evita)');
        return true;
    },

    serialize() { return { list: this.list, feed: this.feed, seq: this.seq, watchUntil: this.watchUntil, burnerUntil: this.burnerUntil }; },
    load(s) {
        s = s || {};
        this.list = s.list || []; this.feed = s.feed || []; this.seq = s.seq || 0; this.watchUntil = s.watchUntil != null ? s.watchUntil : -1; this.burnerUntil = s.burnerUntil != null ? s.burnerUntil : -1;
        this._met = new Map();
    },
};

if (typeof Economy !== 'undefined' && Economy.onDay) Economy.onDay(() => Bonds.onNewDay(window.game));
