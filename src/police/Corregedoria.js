// ============================================================================
// Corregedoria — a polícia que não prende, e como se defender dela.
//   • A BARCA (a ronda que não prende): de madrugada, a pé, fora da vista de todo mundo, uma viatura encosta sem ligar a sirene. Não é
//     prisão: é dinheiro, é susto, ou é pior. Correr é mais perigoso que parar; o arrego e o PM amigo te tiram dali; gente olhando muda
//     o desfecho (e quem grava sai com uma PROVA).
//   • O GRAVADOR (R$ 900, três gravações): cada extorsão — o bote, o arrego, o "cafezinho" do Brito, a barca — vira uma prova.
//   • A DENÚNCIA: com duas provas, a corregedoria abre o caso; o resultado sai em dois dias. Deu certo: 20 dias sem bote nem barca, e o
//     arrego acaba junto. Os colegas dos denunciados vêm atrás de você (se a repórter já publicou, vêm menos).
// ============================================================================

const Corregedoria = Submundo.add('correg', {
    tab: 'justica',
    fresh() { return { rec: 0, proofs: [], caso: null, shield: -1, rev: null, next: 2, hist: [] }; },
    REC: 900, _chk: 0,

    shielded() { return Economy.day <= this.S.shield; },
    // Uma extorsão aconteceu com o gravador ligado: vira prova.
    record(g, what) {
        if (this.S.rec <= 0) return false;
        this.S.rec--; this.S.proofs.push({ d: Economy.day, t: what });
        Submundo.flash(g, `🎙️ Gravado: ${what}. ${this.S.proofs.length} prova(s) contra a banda podre`);
        return true;
    },

    // ------------------------------------------------------------------ a barca
    update(g, dt) {
        const R = this.S.rev;
        if (R && Economy.day >= R.due && Submundo.free(g) && g.wanted.level === 0 && !Bondes.chasing()) {
            if (Bondes.chase(g, { id: 'colegas', n: R.pub ? 2 : 4, kind: 'cop', cop: true, onWipe: () => Submundo.log(this.S.hist, 'Os colegas dos denunciados não voltaram.'), onLeave: () => { } })) {
                if (--R.n <= 0) this.S.rev = null; else R.due = Economy.day + 2;
                Submundo.flash(g, '🚔 Sem farda e sem viatura: são os colegas dos PMs que você denunciou');
            }
            return;
        }
        this._chk -= dt; if (this._chk > 0) return; this._chk = 4;
        const h = g.dayNight.hour, P = g.player.position;
        if (this.shielded() || Economy.day < this.S.next || !(h >= 22 || h < 4.5) || g.wanted.level > 0 || !Submundo.onFoot(g) || Bondes.chasing() || Standing.policeBanned(P.x, P.z) || (Identidades.active() === 'doutor' && Identidades.rep('doutor') >= 30)) return;
        if (!['periferia', 'favela', 'mirante', 'industrial', 'comercio'].includes(g.empire.here) || Math.random() > (Imprensa.priority() ? 0.05 : 0.025)) return;
        this.barca(g);
    },
    crowd(g) { const P = g.player.position; return g.npcManager.npcs.filter((n) => n.alive && !n.rag && hypot(n.position.x - P.x, n.position.z - P.z) < 18).length; },
    barca(g) {
        this.S.next = Economy.day + Submundo.int(3, 6);
        const n = this.crowd(g), pm = Bonds.best('pm'), v = Math.max(400, Math.round(Math.min(6000, g.inventory.cash * 0.35) / 50) * 50);
        this._b = { n, v, pm: pm && pm.aff >= 25 ? pm : null };
        const o = (a, t, d) => `<button class="btn fx-o" data-act="${a}"><b>${t}</b><small>${d}</small></button>`;
        this._P = this._P || new Panel('barcaBox', { width: 560, closable: false, onAct: (a) => { this._P.close(); this.answer(window.game, a); } });
        AudioFX.blip(90, 0.5, 0.2);
        this._P.show('🚔 A BARCA ENCOSTOU', 'Farol apagado, sirene muda. Quatro homens descem devagar.', '<p class="dm-note">“Mão na parede. Tá fazendo o quê aqui a essa hora?” Isso não parece uma prisão.</p><div class="fx-opts">'
            + o('parede', 'Mão na parede, sem olhar', `Eles levam ${brl(v)} (ou te batem se você não tiver). Você vai para casa.`)
            + o('nome', Esquemas.arrego() ? 'Falar do arrego em dia' : this._b.pm ? `Falar que é amigo de ${pm.name}` : 'Citar um nome da polícia', Esquemas.arrego() || this._b.pm ? 'Eles conhecem o nome.' : 'Um nome solto, no escuro. Pode piorar.')
            + o('gritar', `Chamar atenção (${n} pessoa${n === 1 ? '' : 's'} por perto)`, n >= 3 ? 'Muita janela acesa. Ninguém gosta de plateia.' : 'Quase ninguém para ouvir.')
            + o('correr', 'Correr', 'Eles não vão atirar para o alto.') + '</div>');
    },
    answer(g, a) {
        const B = this._b; this._b = null; if (!B) return;
        const inv = g.inventory, hit = (k) => { g.player.hp = Math.max(8, g.player.hp - g.player.maxHp * k); g.camera.shake(0.4); };
        let t;
        if (a === 'parede') {
            const v = Math.min(B.v, inv.cash); inv.cash -= v;
            if (v < B.v) hit(0.3);
            this.record(g, 'a ronda te roubou na parede');
            t = v < B.v ? `Levaram ${brl(v)} e completaram a conta no soco` : `Levaram ${brl(v)}. “Some.”`;
        } else if (a === 'nome') {
            if (Esquemas.arrego()) t = '“É do nosso.” A viatura foi embora de ré';
            else if (B.pm) { Bonds._aff(B.pm, -8); t = `Um deles ligou para ${B.pm.name}. Demorou. Te soltaram`; }
            else if (Math.random() < 0.3) t = 'Colou. Eles se olharam e foram embora';
            else { hit(0.4); inv.cash = Math.max(0, inv.cash - B.v); t = '“Conhece quem?” Você apanhou pelo nome e pelo dinheiro'; }
        } else if (a === 'gritar') {
            if (B.n >= 3 || Math.random() < 0.2) {
                if (!this.record(g, 'a ronda filmada pelos moradores') && B.n >= 3) { this.S.proofs.push({ d: Economy.day, t: 'moradores filmaram a ronda' }); }
                Submundo.news('barca', 'Moradores filmam abordagem violenta de madrugada; PM diz que vai apurar'); Imprensa.interest(8);
                t = 'As janelas acenderam, um celular apareceu na laje. Eles entraram no carro. Você ficou com o vídeo';
            } else { hit(0.5); inv.cash = Math.max(0, inv.cash - B.v); t = 'Ninguém abriu a janela. Eles não gostaram do grito'; }
        } else {
            Bondes.chase(g, { id: 'barca', n: 3, kind: 'cop', cop: true, onLeave: (g2) => Submundo.flash(g2, '🚔 A barca desistiu. Hoje você não foi manchete') });
            t = 'Você correu. Eles atiraram';
        }
        Submundo.log(this.S.hist, `🚔 A barca: ${t}.`); Submundo.flash(g, `🚔 ${t}`);
    },

    // ------------------------------------------------------------------ a denúncia
    act(g, a) {
        if (a === 'rec') { if (!Submundo.pay(g, this.REC)) return `O gravador custa ${brl(this.REC)}.`; this.S.rec += 3; return 'Gravador no forro da jaqueta: as próximas três extorsões viram prova.'; }
        if (a === 'denunciar') {
            if (this.S.proofs.length < 2) return 'A corregedoria quer pelo menos duas provas.';
            if (this.S.caso) return 'O caso já está aberto.';
            this.S.caso = { due: Economy.day + 2, n: this.S.proofs.length, arr: Esquemas.arrego() }; this.S.proofs = [];
            Submundo.log(this.S.hist, '📂 Denúncia protocolada na corregedoria.');
            return 'Protocolado. O resultado sai em dois dias. Dorme fora de casa.';
        }
        return null;
    },
    onNewDay(g) {
        const C = this.S.caso; if (!C || Economy.day < C.due) return;
        this.S.caso = null;
        const pub = Imprensa.published(), ok = Math.random() < 0.45 + 0.12 * C.n + (pub ? 0.25 : 0);
        this.S.rev = { due: Economy.day + Submundo.int(1, 3), n: ok ? 2 : 1, pub };
        if (!ok) { Submundo.log(this.S.hist, '📂 Arquivaram a denúncia. E contaram quem foi.'); Submundo.flash(g, '📂 A corregedoria arquivou a denúncia… e o seu nome vazou'); return; }
        this.S.shield = Economy.day + 20; Esquemas.bote = null;
        if (Esquemas.arrego()) Esquemas.stop(g, 'arrego');
        const pm = C.arr && Bonds.best('pm'); if (pm) Bonds.drop(pm.id, 'afastado pela corregedoria');
        Phone.trust.brito = -100; Phone.CONTACTS.brito.role = 'Afastado';
        Submundo.log(this.S.hist, '✅ Os PMs da extorsão foram afastados: 20 dias sem bote nem barca.');
        Submundo.news('correg', 'Corregedoria afasta policiais acusados de extorsão');
        Submundo.banner('goal', 'BANDA PODRE AFASTADA', '20 dias sem bote nem barca — mas os colegas deles sabem o seu nome');
    },
    onLoad() { if (this._P) this._P.close(); this._b = null; Phone.CONTACTS.brito.role = this.shielded() ? 'Afastado' : 'PM'; },

    html(g) {
        const S = this.S, id = 'correg';
        return `<div class="dm-grid"><div class="dm-card${S.rev ? ' bad' : S.proofs.length >= 2 ? ' on' : ''}"><h4>🎙️ Corregedoria<small>${this.shielded() ? `protegido até o dia ${S.shield}` : `${S.proofs.length} prova(s)`}</small></h4><p>Bote, arrego, cafezinho do Brito e a barca da madrugada: com o gravador ligado, cada um vira prova. Com duas, dá para denunciar — e aguentar os colegas deles.</p>`
            + `${S.proofs.map((p) => `<p>🎙️ <small>dia ${p.d}</small> ${p.t}</p>`).join('')}${S.caso ? `<p>📂 Caso aberto: resultado no dia ${S.caso.due}.</p>` : ''}${S.rev ? '<p>🚔 Os colegas dos denunciados estão atrás de você.</p>' : ''}`
            + `<div class="dm-btns">${Submundo.btn(id, 'rec', `Gravador (${brl(this.REC)}) · ${S.rec} gravação(ões)`, { on: Submundo.has(g, this.REC) })}${Submundo.btn(id, 'denunciar', 'Denunciar', { pri: true, on: S.proofs.length >= 2 && !S.caso })}</div></div></div>${Submundo.logHtml(S.hist, '🚔 Você e a banda podre')}`;
    },
});
