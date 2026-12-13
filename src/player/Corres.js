// ============================================================================
// Corres — o CICLO CENTRAL do jogo: escolher um trampo → arriscar → sair inteiro → receber → subir a moral → um trampo maior.
// Feito a partir de três livros de game design (ver docs/game-design.md):
//   • CORE LOOP curto e claro (100 Principles, "Core Gameplay Loop" e "Ten Minutes of Sustained Attention"): cada corre dura de 1 a 6
//     minutos e sempre há o próximo no quadro. É a resposta ao "abri o jogo e não sei o que fazer".
//   • ESCOLHA COM POUCAS OPÇÕES (Hick's Law): sempre TRÊS ofertas, cada uma com o risco e o prêmio à vista (Transparency, Information).
//   • GERAÇÃO PROCEDURAL MODULAR (Procedural Generation in Game Design, cap. 2 e 4): VERBO × LUGAR × MODIFICADORES × RARIDADE. Os
//     módulos são ortogonais (cada modificador muda UMA coisa) e de impacto equivalente (cada um paga na medida do que exige). O
//     resultado é variado sem ser caótico: todo corre usa o que o jogo já tem (entrega, roubo de carro, furto, assalto, fuga, racha,
//     direção arriscada), lido dos eventos que os sistemas já registram (WorldMemory) — nenhum sistema precisou de gancho.
//   • RECOMPENSA VARIÁVEL (Skinner Box, Variable Rewards): a raridade (comum, raro, épico, lendário) sorteia o tamanho do prêmio. O
//     "pity timer" garante um épico a cada 6 ofertas sem nenhum: a sorte é variável, mas nunca injusta (Fairness).
//   • MORAL NA PISTA = sequência (Feedback Loops, Loss Aversion, Risk Assessment): cada corre feito em seguida soma +15% em tudo, até
//     ×2,5. Falhar, ser preso ou morrer zera. Quanto maior a moral, mais dói perder — é o "só mais um" do jogador.
//   • NOTA S/A/B (Sense of Accomplishment, Lazzaro "Hard Fun"): rapidez e sangue-frio pagam mais. Dá motivo para repetir melhor.
//   • DIFICULDADE QUE ACOMPANHA (Flow, Learning Curve; Automated Game Tuning, cap. 24): o "ritmo" do jogador sobe quando ele acerta e
//     desce quando ele erra; distâncias, alvos e prazos acompanham. O novato não se frustra e o veterano não se entedia.
//   • PRIMEIRO CORRE GARANTIDO (Learning Curve, Advance Organizers): a primeira oferta da vida é uma entrega rara e folgada, com o GPS
//     já marcado — a primeira vitória vem nos primeiros minutos.
//   • RITMO DO QUADRO (Pacing, Interest Curve): de tempos em tempos uma oferta parada dá lugar a uma nova, com aviso — sempre há
//     novidade esperando, e o celular chama de volta.
// Teclado: J abre o quadro (no celular, o botão CORRE no topo). 1, 2 e 3 aceitam. Um corre por vez, nunca junto com a missão do morro
// nem com o trabalho de carreira. O que está em andamento aparece na linha de objetivo (ui/Objective.js), com a seta e o prazo.
// Salvo no save (`corres`): moral, ritmo, contagens. O corre em andamento não vai no save (recarregar o cancela, sem castigo).
// ============================================================================

const Corres = {
    offers: [], cur: null, streak: 0, best: 0, sk: 0.3, done: 0, failed: 0, pity: 0, lend: 0, grades: { S: 0, A: 0, B: 0 }, seenBoard: false, firstGiven: false,
    _t: 0, _fresh: 0, _nag: 0, _nags: 0, _seq: -1, _panel: null,

    STREAK_STEP: 0.15, STREAK_MAX: 10,
    FRESH: 240,                 // s de jogo até trocar a oferta mais antiga por uma nova (com aviso)

    RARITY: {
        comum: { name: 'Comum', col: '#cbd5e1', mul: 1.0, w: 60 },
        raro: { name: 'Raro', col: '#60a5fa', mul: 1.6, w: 28 },
        epico: { name: 'Épico', col: '#c084fc', mul: 2.5, w: 10 },
        lendario: { name: 'Lendário', col: '#fbbf24', mul: 4.0, w: 2 },
    },
    GRADE: { S: 1.3, A: 1.15, B: 1.0 },

    // Modificadores: cada um muda UMA regra e paga na medida. `fail(g, J)` devolve o motivo da falha; `opt` = bônus opcional.
    MODS: {
        relampago: { icon: '⏱', name: 'Relâmpago', desc: 'prazo 35% menor', pay: 0.45 },
        limpo: { icon: '👻', name: 'Sem alarde', desc: 'nenhuma estrela até o fim', pay: 0.5, fail: (g) => (g.wanted && g.wanted.level > 0 ? 'a polícia te viu' : null) },
        intacto: { icon: '🛡', name: 'Inteiro', desc: 'não perca mais de 30% da vida', pay: 0.35, fail: (g, J) => (g.player.hp < J.hp0 - 0.3 * g.player.maxHp ? 'você se machucou demais' : null) },
        turbo: { icon: '🏎', name: 'Bônus 120', desc: 'opcional: passe de 120 km/h', pay: 0.25, opt: true },
    },

    // Verbos. make(g, d) monta o corre (d = dificuldade 0,6..1,4); ok(g) diz se pode sair agora; mods = os modificadores que combinam.
    VERBS: {
        entrega: {
            icon: '📦', name: 'Entrega', mods: ['relampago', 'limpo', 'intacto', 'turbo'],
            make(g, d) {
                const p = Corres._pos(g), A = Corres._point(p, 90 * d, 260 * d), B = A && Corres._point(A, 220 * d, 520 * d);
                if (!A || !B) return null;
                const L = hypot(A.x - p.x, A.z - p.z) + hypot(B.x - A.x, B.z - A.z);
                return { A, B, stage: 0, T: 45 + L / (7.5 * d), base: 150 + L * 0.55, title: 'Entrega', text: `Pegue a encomenda e leve até ${Corres._dname(g, B)}` };
            },
        },
        puxada: {
            icon: '🚗', name: 'Puxada', mods: ['relampago', 'limpo', 'intacto', 'turbo'],
            make(g, d) {
                const p = Corres._pos(g), B = Corres._point(p, 260 * d, 620 * d);
                if (!B) return null;
                return { B, stage: 0, T: 120 + hypot(B.x - p.x, B.z - p.z) / (8 * d), base: 380 + 60 * d, title: 'Puxada', text: `Tome um carro de um motorista (F) e entregue em ${Corres._dname(g, B)}` };
            },
        },
        limpa: {
            icon: '🫳', name: 'Limpa', mods: ['relampago', 'limpo', 'intacto'],
            make(g, d) { const n = Math.max(2, Math.round(2 + 2.5 * (d - 0.6))); return { n, have: 0, T: 90 + 55 * n / d, base: 95 * n, title: 'Limpa', text: `Furte ou assalte ${n} pedestres na rua (C)` }; },
        },
        carga: {                                                                          // (só aparece quando uma carga do atacado chega: Atacado)
            icon: '🧳', name: 'Carga', mods: ['relampago', 'limpo'], ok: () => false,
            make(g, d) {
                const P = typeof Atacado !== 'undefined' && Atacado.pick, p = Corres._pos(g), A = P && Corres._point(p, 240 * d, 560 * d);
                const H = typeof SafeHouse !== 'undefined' && SafeHouse.spawnWorld() ? SafeHouse.doorWorld() : null, B = H ? { x: H.x, z: H.z - 3 } : A && Corres._point(A, 200, 400);
                if (!A || !B) return null;
                const L = hypot(A.x - p.x, A.z - p.z) + hypot(B.x - A.x, B.z - A.z);
                return { A, B, stage: 0, T: 80 + L / (7 * d), base: 300 + P.kg * 45, title: `Carga de ${P.kg} kg`, text: 'Busque a carga do atacado no ponto de retirada e leve ao mineral do morro' };
            },
            done(g) { if (typeof Atacado !== 'undefined') Atacado.store(g, false); },
        },
        fita: {
            icon: '🏪', name: 'Fita', mods: ['relampago', 'intacto'],
            ok: (g) => g.inventory.armed,
            make(g, d) { return { n: 1, have: 0, T: 330 / d, base: 650, title: 'Fita', text: 'Assalte uma loja e saia com o dinheiro' }; },
        },
        fuga: {
            icon: '🚔', name: 'Fuga', mods: ['relampago', 'intacto', 'turbo'],
            make(g, d) { const n = d > 1.15 ? 3 : 2; return { n, stage: 0, T: 260 / Math.sqrt(d), base: 320 * n, title: 'Fuga', text: `Chame a atenção (${n}★) e despiste a polícia` }; },
        },
        racha: {
            icon: '🏁', name: 'Racha', mods: ['relampago', 'intacto'],
            ok: (g) => typeof StreetRacing !== 'undefined' && StreetRacing.stats && (g.skills ? g.skills.level : 1) >= 3,
            make(g, d) { return { n: 1, base0: StreetRacing.stats.races, T: 480 / Math.sqrt(d), base: 520, title: 'Racha', text: 'Dispute uma corrida de rua (🏁 no mapa)' }; },
        },
        raspao: {
            icon: '💨', name: 'Raspão', mods: ['relampago', 'limpo', 'intacto'],
            make(g, d) { const n = Math.round(4 + 8 * (d - 0.6)); return { n, base0: Daily.L('nearMiss'), T: 70 + 9 * n / d, base: 45 * n, title: 'Raspão', text: `Passe raspando por ${n} carros a 70 km/h+` }; },
        },
    },

    // ------------------------------------------------------------------ utilidades
    _pos(g) { const p = g._playerState().pos; return { x: p.x, z: p.z }; },
    _lvl(g) { return g.skills ? g.skills.level : 1; },
    _dname(g, P) { const d = g.empire ? g.empire.districtAt(P.x, P.z) : null; return (d && Empire.DISTRICTS[d] ? Empire.DISTRICTS[d].name : 'o ponto marcado'); },
    // Um ponto de rua a uma distância entre dmin e dmax de P (fora da água; tenta perto do anel, senão aceita o melhor).
    _point(P, dmin, dmax) {
        const B = CityGrid.blocks;
        if (!B || !B.length) return null;
        let best = null, bd = Infinity;
        for (let t = 0; t < 40; t++) {
            const b = B[Math.floor(Math.random() * B.length)], f = b.foot;
            if (!f || b.virtual) continue;
            const cx = (f[0] + f[2]) / 2, cz = (f[1] + f[3]) / 2, d = hypot(cx - P.x, cz - P.z), err = d < dmin ? dmin - d : d > dmax ? d - dmax : 0;
            if (err > bd) continue;
            const r = RoadPlan.nearestRoadPoint(cx, cz, 80);
            if (!r) continue;
            if (err === 0) return { x: r.x, z: r.z };
            bd = err; best = { x: r.x, z: r.z };
        }
        return best;
    },
    get mul() { return 1 + this.STREAK_STEP * Math.min(this.STREAK_MAX, this.streak); },
    _diff() { return 0.6 + 0.8 * Math.max(0, Math.min(1, this.sk)); },
    _rarity(force) {
        if (force) return force;
        if (this.pity >= 6) { this.pity = 0; return 'epico'; }
        const R = this.RARITY, bias = this.sk * 6;                  // (quem joga bem vê um pouco mais de épico e lendário)
        const w = { comum: R.comum.w - bias, raro: R.raro.w, epico: R.epico.w + bias * 0.7, lendario: R.lendario.w + bias * 0.3 };
        let r = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
        for (const k of Object.keys(w)) { r -= w[k]; if (r <= 0) { if (k === 'comum' || k === 'raro') this.pity++; else this.pity = 0; return k; } }
        return 'comum';
    },

    // Monta uma oferta. vid/rar forçam o verbo e a raridade.
    _make(g, vid, rar) {
        const pool = Object.keys(this.VERBS).filter((k) => { const V = this.VERBS[k]; try { return !V.ok || V.ok(g); } catch (e) { return false; } })
            .filter((k) => !this.offers.some((o) => o.verb === k));                       // (três verbos diferentes no quadro)
        const id = vid || pool[Math.floor(Math.random() * pool.length)];
        const V = this.VERBS[id];
        if (!V) return null;
        const d = this._diff(), J = V.make(g, d);
        if (!J) return null;
        J.verb = id; J.rar = this._rarity(rar);
        const nm = { comum: Math.random() < 0.4 ? 1 : 0, raro: 1, epico: 2, lendario: 2 }[J.rar];
        const opts = V.mods.slice();
        for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
        J.mods = opts.slice(0, nm);
        if (J.mods.includes('relampago')) J.T *= 0.65;
        J.T = Math.round(J.T);
        const L = this._lvl(g), modPay = J.mods.reduce((a, m) => a + this.MODS[m].pay, 0);
        J.pay = Math.round(J.base * this.RARITY[J.rar].mul * (1 + modPay) * (1 + 0.05 * (L - 1)) * Math.sqrt(d) / 10) * 10;
        J.xp = Math.round(40 + J.pay / 5);
        return J;
    },
    _fill(g) {
        if (!this.firstGiven) {                                                           // a primeira oferta da vida: entrega rara, folgada
            this.firstGiven = true;
            const J = this._make(g, 'entrega', 'raro');
            if (J) { J.mods = []; J.T = Math.round(J.T * 1.5); J.first = true; this.offers.push(J); }
        }
        for (let k = 0; this.offers.length < 3 && k < 12; k++) { const J = this._make(g); if (J) this.offers.push(J); }
    },

    // ------------------------------------------------------------------ aceitar, falhar, concluir
    canTake(g) {
        if (this.cur) return 'Você já tem um corre em andamento';
        if (g.missions && g.missions.cur) return 'Termine a missão do morro antes';
        if (g.careers && g.careers.job) return 'Termine o trabalho da carreira antes';
        return null;
    },
    take(g, i) {
        const why = this.canTake(g), J = this.offers[i];
        if (why || !J) { if (why) this._msg(g, why, false); return false; }
        this.offers.splice(i, 1);
        Object.assign(J, { t: 0, hp0: g.player.hp, top: 0, seq: typeof WorldMemory !== 'undefined' ? WorldMemory.seq : 0, stars: 0 });
        this.cur = J;
        this._fill(g);
        this._mark(g);
        if (this._panel) this._panel.close();
        AudioFX.blip(880, 0.08, 0.12);
        g._flash(`${this.VERBS[J.verb].icon} CORRE ACEITO: ${J.text}${this.streak ? ` · moral ×${this.mul.toFixed(2).replace('.', ',')} em jogo` : ''}`);
        return true;
    },
    _mark(g) {
        const J = this.cur;
        const P = J && (J.stage === 0 && J.A ? J.A : J.B);
        g.gps = P ? { x: P.x, z: P.z, label: J.stage === 0 && J.A ? 'Pegar a encomenda' : 'Entregar aqui', t: 0, corre: true } : (g.gps && g.gps.corre ? null : g.gps);
    },
    abandon(g) { if (this.cur) this._fail(g, 'você largou o corre'); },
    _fail(g, why) {
        const J = this.cur;
        this.cur = null;
        if (g.gps && g.gps.corre) g.gps = null;
        this.failed++;
        const lost = this.streak;
        this.streak = 0;
        this.sk = Math.max(0, this.sk - 0.12);
        if (typeof Juice !== 'undefined') Juice.banner('corrfail', `${J ? J.title : 'Corre'}: deu ruim`, `${why}${lost ? ` · moral ×${(1 + this.STREAK_STEP * Math.min(this.STREAK_MAX, lost)).toFixed(2).replace('.', ',')} perdida` : ''} · J: corres novos`);
        else g._flash(`✖ Corre perdido: ${why}`);
    },
    // Uma carga chegou: a oferta "Carga" entra no começo do quadro (épica: o prêmio de verdade é o estoque).
    pushCarga(g) {
        this.offers = this.offers.filter((o) => o.verb !== 'carga');
        const J = this._make(g, 'carga', 'epico');
        if (!J) return;
        this.offers.unshift(J);
        if (this.offers.length > 3) this.offers.length = 3;
    },
    _win(g) {
        const J = this.cur;
        this.cur = null;
        if (g.gps && g.gps.corre) g.gps = null;
        const frac = J.t / J.T, hurt = (J.hp0 - g.player.hp) / g.player.maxHp;
        const grade = frac <= 0.5 && hurt < 0.1 ? 'S' : frac <= 0.75 ? 'A' : 'B';
        const turbo = J.mods.includes('turbo') && J.top * 3.6 >= 120;
        const mods = J.mods.includes('turbo') && !turbo ? this.MODS.turbo.pay : 0;          // (bônus opcional não cumprido: sai do prêmio)
        this.streak++; this.best = Math.max(this.best, this.streak); this.done++; this.grades[grade]++;
        this.sk = Math.min(1, this.sk + (grade === 'S' ? 0.1 : grade === 'A' ? 0.07 : 0.04));
        const cash = Math.round(J.pay / (1 + mods) * this.GRADE[grade] * this.mul / 10) * 10, xp = Math.round(J.xp * this.GRADE[grade] * this.mul);
        if (typeof Ledger !== 'undefined') Ledger.hold('Corres', 0.8);
        g.inventory.addCash(cash);
        if (g.skills) g.skills.addXp(xp);
        let extra = '';
        const VD = this.VERBS[J.verb]; if (VD && VD.done) VD.done(g, J);
        if (J.rar === 'lendario') { this.lend++; g.inventory.medkits = (g.inventory.medkits || 0) + 2; extra = ' · +2 kits médicos'; }
        const R = this.RARITY[J.rar];
        if (typeof Juice !== 'undefined') Juice.banner(J.rar === 'lendario' ? 'lendario' : 'corre', `Nota ${grade} · ${J.title}${J.rar !== 'comum' ? ' ' + R.name.toLowerCase() : ''}`,
            `+${brl(cash)} · +${xp} XP · moral ×${this.mul.toFixed(2).replace('.', ',')}${turbo ? ' · bônus 120 ✔' : ''}${extra} · J: próximo`);
        else g._flash(`✔ CORRE FEITO (nota ${grade}): +${brl(cash)}`);
    },

    // ------------------------------------------------------------------ quadro (J)
    toggle(g) {
        if (this._panel && this._panel.open) { this._panel.close(); return; }
        if (g.menu.isOpen || g.death || g.arrest || g.sleeping) return;
        this.open(g);
    },
    open(g) {
        this.seenBoard = true;
        this._fill(g);
        if (!this._panel) {
            this._panel = new Panel('corresBoard', { width: 820, onAct: (a, arg) => this._act(g, a, arg) });
            window.addEventListener('keydown', (e) => {
                if (!this._panel.open) return;
                if (e.key === 'j' || e.key === 'J') { e.preventDefault(); e.stopPropagation(); this._panel.close(); }
                else if (e.key >= '1' && e.key <= '3' && !this.cur) { e.preventDefault(); e.stopPropagation(); this.take(g, +e.key - 1); }
            }, true);
            this._css();
        }
        this._panel.show('📲 CORRES', this._sub(g), this._body(g));
    },
    _act(g, a, arg) {
        if (a === 'take') this.take(g, +arg);
        else if (a === 'quit') { this.abandon(g); this._panel.close(); }
        else if (a === 'reroll') {
            const cost = this._rerollCost(g);
            if (g.inventory.cash < cost) { this._msg(g, 'Sem dinheiro para trocar as ofertas', false); return; }
            g.inventory.addCash(-cost);
            this.offers = []; this._fill(g); this._fresh = 0;
            this._panel.show('📲 CORRES', this._sub(g), this._body(g));
        }
    },
    _rerollCost(g) { return 50 + 20 * this._lvl(g); },
    _msg(g, t, good) { if (this._panel && this._panel.open) this._panel.msg(t, good); else g._flash(t); },
    _sub(g) {
        const pace = this.sk < 0.25 ? 'aquecendo' : this.sk < 0.5 ? 'no ritmo' : this.sk < 0.8 ? 'embalado' : 'imparável';
        return `Moral na pista <b style="color:#fbbf24">×${this.mul.toFixed(2).replace('.', ',')}</b> (${this.streak} seguido${this.streak === 1 ? '' : 's'}, recorde ${this.best}) · ritmo: <b>${pace}</b> · feitos ${this.done}`
            + '<br><span style="opacity:.7">Cada corre feito em seguida soma +15% em tudo (até ×2,5). Falhar, ser preso ou morrer zera a moral.</span>';
    },
    _fmtT(s) { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; },
    _card(g, J, i) {
        const V = this.VERBS[J.verb], R = this.RARITY[J.rar], p = this._pos(g), at = J.A || J.B;
        const dist = at ? Math.round(hypot(at.x - p.x, at.z - p.z)) : null;
        const chips = J.mods.map((m) => `<span class="cm" title="${this.MODS[m].desc}">${this.MODS[m].icon} ${this.MODS[m].name}<small>${this.MODS[m].desc}</small></span>`).join('');
        return `<div class="cc" style="--rc:${R.col}"><div class="ch"><span class="ci">${V.icon}</span><div><b>${J.title}</b><em>${R.name}${J.first ? ' · primeiro corre' : ''}</em></div></div>`
            + `<p>${J.text}</p><div class="cms">${chips || '<span class="cm none">sem regra extra</span>'}</div>`
            + `<div class="cf"><span>⏳ ${this._fmtT(J.T)}${dist != null ? ` · 📍 ${dist >= 1000 ? (dist / 1000).toFixed(1).replace('.', ',') + ' km' : dist + ' m'}` : ''}</span><b>${brl(Math.round(J.pay * this.mul / 10) * 10)}</b></div>`
            + Panel.btn('take', `${i + 1} · ACEITAR`, { arg: i, pri: true, on: !this.cur }) + '</div>';
    },
    _body(g) {
        let h = '';
        if (this.cur) {
            const J = this.cur, V = this.VERBS[J.verb];
            h += `<div class="ccur">${V.icon} <b>Em andamento: ${J.title}</b> — ${J.text} · faltam ${this._fmtT(J.T - J.t)} ${Panel.btn('quit', 'LARGAR (zera a moral)')}</div>`;
        }
        h += `<div class="cgrid">${this.offers.map((J, i) => this._card(g, J, i)).join('')}</div>`;
        h += `<div class="cft">${Panel.btn('reroll', `TROCAR OFERTAS · ${brl(this._rerollCost(g))}`, { on: g.inventory.cash >= this._rerollCost(g) })}<span>Notas: S ${this.grades.S} · A ${this.grades.A} · B ${this.grades.B}${this.lend ? ` · lendários ${this.lend}` : ''}. Nota S: termine na primeira metade do prazo sem se machucar.</span></div>`;
        return h;
    },
    _css() {
        const st = document.createElement('style');
        st.textContent = `
            #corresBoard .cgrid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 6px; }
            #corresBoard .cc { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 14px; background: rgba(255,255,255,0.04); border: 1px solid var(--rc); box-shadow: 0 0 18px -8px var(--rc); }
            #corresBoard .ch { display: flex; gap: 10px; align-items: center; } #corresBoard .ci { font-size: 26px; font-family: var(--emoji); }
            #corresBoard .ch b { display: block; font: 800 15px var(--font-d); } #corresBoard .ch em { font: 700 10px var(--font-d); letter-spacing: .12em; text-transform: uppercase; color: var(--rc); font-style: normal; }
            #corresBoard .cc p { margin: 0; font-size: 12.5px; line-height: 1.35; min-height: 34px; }
            #corresBoard .cms { display: flex; flex-direction: column; gap: 4px; min-height: 44px; }
            #corresBoard .cm { font: 700 11px var(--font); padding: 3px 7px; border-radius: 8px; background: rgba(255,255,255,0.07); }
            #corresBoard .cm small { display: block; font-weight: 500; opacity: .7; } #corresBoard .cm.none { opacity: .5; }
            #corresBoard .cf { display: flex; justify-content: space-between; align-items: baseline; font-size: 12px; } #corresBoard .cf b { font: 800 18px var(--font-d); color: #86efac; }
            #corresBoard .ccur { padding: 10px 12px; border-radius: 12px; background: rgba(251,191,36,0.1); border: 1px solid rgba(251,191,36,0.4); font-size: 13px; margin-bottom: 8px; }
            #corresBoard .cft { display: flex; gap: 12px; align-items: center; margin-top: 12px; font-size: 11.5px; opacity: .85; }
            body.mobile #corresBoard .cgrid { grid-template-columns: 1fr; gap: 8px; } body.mobile #corresBoard .cc p, body.mobile #corresBoard .cms { min-height: 0; }`;
        document.head.appendChild(st);
    },

    // ------------------------------------------------------------------ a cada quadro
    update(g, dt) {
        if (!g._loadingHidden || !g.player || g.menu.isOpen) return;
        dt = Math.min(0.1, dt || 0);
        const J = this.cur;
        if (J) {
            J.t += dt;
            if (g.mode === 'car' && g.activeCar) J.top = Math.max(J.top, Math.abs(g.activeCar.speed || 0));
        }
        this._t -= dt;
        if (this._t > 0) return;
        this._t = 0.25;

        // o quadro se renova: uma oferta parada dá lugar a uma nova (o celular avisa)
        if (this.seenBoard && this.offers.length) {
            this._fresh += 0.25;
            if (this._fresh >= this.FRESH) {
                this._fresh = 0;
                this.offers.shift(); this._fill(g);
                const N = this.offers[this.offers.length - 1];
                if (N && !g._modalUiOpen()) { AudioFX.blip(1320, 0.06, 0.1); setTimeout(() => AudioFX.blip(1760, 0.06, 0.1), 80); g._flash(`📲 Corre novo no quadro (J): ${N.title} ${this.RARITY[N.rar].name.toLowerCase()} · ${brl(Math.round(N.pay * this.mul / 10) * 10)}`); }
            }
        }
        // quem ainda não abriu o quadro recebe o lembrete (3 vezes, espaçadas), fora dos Primeiros Passos
        if (!this.seenBoard && !J && this._nags < 3 && !(typeof Tutorial !== 'undefined' && Tutorial.active()) && !g._modalUiOpen() && !g.death && !g.arrest) {
            this._nag += 0.25;
            if (this._nag >= (this._nags ? 150 : 40)) { this._nag = 0; this._nags++; g._flash(`📲 Tem corre esperando: aperte ${typeof KeyBinds !== 'undefined' ? KeyBinds.label(KeyBinds.key('j')) : 'J'} (no celular, CORRE)`); }
        }
        if (!J) return;

        // falhas: morte, prisão, prazo, regra quebrada
        if (g.death) return this._fail(g, 'você caiu');
        if (g.arrest) return this._fail(g, 'você foi preso');
        if (J.t > J.T) return this._fail(g, 'o prazo acabou');
        for (const m of J.mods) { const M = this.MODS[m]; const why = M.fail && M.fail(g, J); if (why) return this._fail(g, why); }

        // progresso, lido do que o mundo registra
        const evs = [];
        if (typeof WorldMemory !== 'undefined' && WorldMemory.seq > J.seq) { for (const e of WorldMemory.events) if (e.n > J.seq) evs.push(e); J.seq = WorldMemory.seq; }
        const p = this._pos(g), near = (P, r) => P && hypot(P.x - p.x, P.z - p.z) <= r;
        switch (J.verb) {
            case 'entrega': case 'carga':
                if (J.stage === 0 && near(J.A, 6)) { J.stage = 1; this._mark(g); AudioFX.blip(990, 0.06, 0.12); g._flash('📦 Encomenda na mão. Agora leve até o ponto marcado'); }
                else if (J.stage === 1 && near(J.B, 6)) return this._win(g);
                break;
            case 'puxada':
                if (J.stage === 0 && evs.some((e) => e.kind === 'carjack')) { J.stage = 1; this._mark(g); g._flash('🚗 Carro na mão. Leve até o ponto marcado sem largar'); }
                else if (J.stage === 1 && g.mode === 'car' && near(J.B, 8)) return this._win(g);
                break;
            case 'limpa':
                J.have += evs.filter((e) => e.kind === 'theft' || e.kind === 'holdup').length;
                if (J.have >= J.n) return this._win(g);
                break;
            case 'fita':
                if (evs.some((e) => e.kind === 'robbery')) J.have = 1;
                if (J.have && !(typeof Robbery !== 'undefined' && Robbery.session) && !Interiors.active) return this._win(g);
                break;
            case 'fuga':
                if (g.wanted) J.stars = Math.max(J.stars, g.wanted.level);
                if (J.stage === 0 && J.stars >= J.n) { J.stage = 1; g._flash(`🚔 ${J.n}★ — agora suma da vista deles`); }
                if (J.stage === 1 && g.wanted && g.wanted.level === 0) return this._win(g);
                break;
            case 'racha':
                if (typeof StreetRacing !== 'undefined' && StreetRacing.stats.races > J.base0) return this._win(g);
                break;
            case 'raspao':
                if (Daily.L('nearMiss') - J.base0 >= J.n) return this._win(g);
                break;
        }
    },

    // Linha de objetivo (ui/Objective.js).
    hud(g) {
        const J = this.cur;
        if (!J) return null;
        const left = J.T - J.t, at = J.verb === 'entrega' || J.verb === 'carga' ? (J.stage === 0 ? J.A : J.B) : J.verb === 'puxada' && J.stage === 1 ? J.B : null;
        let text = J.text;
        if (J.verb === 'entrega') text = J.stage === 0 ? 'Pegue a encomenda no ponto marcado' : `Entregue em ${this._dname(g, J.B)}`;
        else if (J.verb === 'carga') text = J.stage === 0 ? 'Busque a carga no ponto de retirada' : 'Leve a carga ao mineral do morro';
        else if (J.verb === 'puxada') text = J.stage === 0 ? 'Tome um carro de um motorista (F)' : 'Leve o carro até o ponto marcado';
        else if (J.verb === 'limpa') text = `Furtos e assaltos: ${J.have}/${J.n}`;
        else if (J.verb === 'raspao') text = `Raspadas: ${Math.max(0, Daily.L('nearMiss') - J.base0)}/${J.n}`;
        else if (J.verb === 'fuga') text = J.stage === 0 ? `Chame a atenção: ${J.n}★` : 'Despiste a polícia';
        else if (J.verb === 'fita') text = J.have ? 'Saia da loja com o dinheiro' : J.text;
        const mods = J.mods.map((m) => this.MODS[m].icon).join('');
        return { icon: this.VERBS[J.verb].icon, title: `${J.title}${this.streak ? ' ×' + this.mul.toFixed(2).replace('.', ',') : ''}${mods ? ' ' + mods : ''}`, text, extra: this._fmtT(left), low: left < 25, at, pct: null };
    },

    // Menu › STATUS
    statusHtml(g, row) {
        return row('Moral na pista', `×${this.mul.toFixed(2).replace('.', ',')} · ${this.streak} seguido${this.streak === 1 ? '' : 's'} · recorde ${this.best}`)
            + row('Corres feitos · perdidos', `${this.done} · ${this.failed}`)
            + row('Notas', `S ${this.grades.S} · A ${this.grades.A} · B ${this.grades.B}${this.lend ? ` · lendários ${this.lend}` : ''}`)
            + (this.cur ? row('Em andamento', `${this.cur.title} · faltam ${this._fmtT(this.cur.T - this.cur.t)}`) : row('Quadro', `${typeof KeyBinds !== 'undefined' ? KeyBinds.label(KeyBinds.key('j')) : 'J'} abre as ofertas`));
    },
    statusSum() { return `📲 ${this.done} corres · moral ×${this.mul.toFixed(2).replace('.', ',')} · recorde ${this.best}`; },

    // ------------------------------------------------------------------ save
    serialize() { return { streak: this.streak, best: this.best, sk: Math.round(this.sk * 1000) / 1000, done: this.done, failed: this.failed, pity: this.pity, lend: this.lend, grades: Object.assign({}, this.grades), seen: this.seenBoard, first: this.firstGiven }; },
    load(s) {
        this.cur = null; this.offers = []; this._fresh = 0; this._nag = 0; this._nags = 0;
        s = s || {};
        this.streak = s.streak | 0; this.best = s.best | 0; this.sk = Number.isFinite(s.sk) ? Math.max(0, Math.min(1, s.sk)) : 0.3;
        this.done = s.done | 0; this.failed = s.failed | 0; this.pity = s.pity | 0; this.lend = s.lend | 0;
        this.grades = Object.assign({ S: 0, A: 0, B: 0 }, s.grades || {});
        this.seenBoard = !!s.seen; this.firstGiven = !!s.first;
    },
};
