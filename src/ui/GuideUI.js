// ============================================================================
// GuideUI — a aba GUIA do menu de pausa: como o jogo funciona, do começo ao fim. À esquerda o índice; à direita o capítulo.
// Os capítulos das CARREIRAS são montados a partir dos próprios dados das carreiras (patentes, skills, trabalhos), então o guia
// nunca fica desatualizado quando uma carreira ganha trabalho novo; o texto "como funciona" de cada uma fica em CAREER_NOTES.
// ============================================================================

class GuideUI {
    constructor(game) {
        this.g = game;
        this.sel = 'start';
        this.el = null;
        const st = document.createElement('style');
        st.textContent = `
            #pmGuide { display: flex; gap: 14px; width: 100%; min-height: 0; }
            .gd-index { width: 250px; flex: none; display: flex; flex-direction: column; gap: 6px; overflow-y: auto; }
            .gd-index div { cursor: pointer; padding: 8px 11px; border-radius: var(--r-2); background: var(--glass); border: 1px solid var(--line-2); color: var(--tx-2); font-size: 13px; }
            .gd-index div:hover { border-color: rgba(255,255,255,0.3); } .gd-index div.on { border-color: var(--tx); color: #fff; background: var(--card-on); }
            .gd-index .gd-h { cursor: default; background: none; border: none; color: var(--blue); font-size: 11px; letter-spacing: 2px; padding: 8px 4px 2px; }
            .gd-body { flex: 1; min-width: 0; overflow-y: auto; background: var(--glass); border-radius: var(--r); border: 1px solid var(--line-2); padding: 16px 20px; color: var(--tx); font-size: 15px; line-height: 1.65; text-transform: none; padding: 22px 28px; }
            .gd-body h2 { margin: 0 0 12px; font: 700 26px var(--font-d); color: var(--tx); }
            .gd-body h3 { margin: 18px 0 6px; font: 700 17px var(--font-d); color: var(--gold); }
            .gd-body p { margin: 6px 0; } .gd-body ul { margin: 4px 0 8px; padding-left: 20px; } .gd-body li { margin: 3px 0; }
            .gd-body b { color: var(--gold); } .gd-body kbd { display: inline-block; min-width: 18px; padding: 0 5px; border-radius: 4px; background: rgba(255,255,255,0.14); border: 1px solid #3f5a8a; color: #fff; font: inherit; font-size: 12px; text-align: center; }
            .gd-body table { border-collapse: collapse; width: 100%; margin: 6px 0; } .gd-body td, .gd-body th { border-bottom: 1px solid var(--line); padding: 5px 6px; text-align: left; vertical-align: top; font-size: 13px; } .gd-body th { color: var(--blue); }
            .gd-body a { color: var(--blue); text-decoration: underline; text-underline-offset: 2px; } .gd-body small { color: var(--tx-3); }
            .gd-tip { margin: 10px 0; padding: 8px 12px; border-left: 3px solid var(--acc); background: rgba(52,211,153,0.08); border-radius: 0 8px 8px 0; }
            @media (max-width: 900px) { #pmGuide { flex-direction: column; } .gd-index { width: auto; flex-direction: row; overflow-x: auto; } .gd-index div { white-space: nowrap; } .gd-index .gd-h { display: none; } }`;
        document.head.appendChild(st);
    }

    // Índice: [id, título] ou [null, cabeçalho de grupo].
    index() {
        const out = [[null, 'O BÁSICO'], ['start', 'Começo rápido'], ['corres', 'Corres (quadro de trampos)'], ['puzzles', 'Cofres e caixas de força'], ['controls', 'Controles'], ['money', 'Dinheiro sujo × limpo'], ['police', 'Polícia e procurado'], ['bags', 'Bolsas, peso e fôlego'],
            ['fail', 'Prisão, morte e Tribunal'], [null, 'O MUNDO'], ['favela', 'Favela, facção e missões'], ['bairros', 'Mirante, Roça e Serra'], ['street', 'A rua: acontecimentos'], ['shops', 'Lojas, armas e itens'], ['vehicles', 'Veículos'], ['airport', 'Aeroporto, aviões e paraquedas'],
            ['home', 'Casa, imóveis e save'], ['goals', 'Metas e desafios do dia'], [null, 'IMPÉRIO'], ['empire', 'Soldados, galpões e lavagem'], ['influence', 'Malha de influência'], ['dominion', 'Domínio e estações'], ['banks', 'Bancos'], ['pool', 'Sinuca no bar'], ['truco', 'Truco no bar'], [null, 'O SUBMUNDO'], ['cadeia', 'Julgamento, cadeia e fuga'], ['bandapodre', 'Banda podre, escuta e operação grande'], ['morro', 'Comandar o morro'], ['nome', 'Fama, disfarces e arte'], ['equipe', 'Equipe, ostentação e cúpula'], ['familia', 'Família e rixas'], [null, 'CRIME ORGANIZADO'], ['faccao', 'A família: batismo, cebola e disciplina'], ['debate', 'Situações e debates'], ['guerra', 'Guerra entre facções'], ['rede', 'Rede de consideração (amigos)'], ['esquemas', 'Esquemas do crime'], ['atacado', 'Atacado, consignado e varejo'], ['extracao', 'Bicho: extração e pule'], ['golpes', 'Golpes: vítimas e inquéritos'], [null, 'ASSALTOS, NEGÓCIOS E CARROS'], ['robbery', 'Assalto a lojas'], ['burglary', 'Roubo furtivo e invasão de casas'], ['traces', 'Rastros e fuga'], ['heists', 'Joalherias e golpes'], ['business', 'Negócios próprios'], ['mechanic', 'Mecânica e porta-malas'], ['racing', 'Corridas (rachas e autódromo)'], [null, 'EVOLUÇÃO'], ['level', 'Nível e habilidades'], ['notoriety', 'Notoriedade (dificuldade)'], ['achievements', 'Conquistas e platina'], [null, 'CARREIRAS DO CRIME'], ['careers', 'Como as carreiras funcionam']];
        if (this.g.careers) for (const c of this.g.careers.list) out.push(['career_' + c.id, `${c.icon} ${c.name}`]);
        out.push([null, 'MAIS'], ['tips', 'Dicas'], ['radio', 'Rádio, músicas e sons (créditos)']);
        return out;
    }

    bind(el) {
        if (this.el === el) return;
        this.el = el;
        el.addEventListener('click', (e) => { const it = e.target.closest('[data-gd]'); if (it) { this.sel = it.dataset.gd; this.render(); } });
    }

    render(el = this.el) {
        if (!el) return;
        this.bind(el);
        const idx = this.index().map(([id, t]) => id ? `<div data-gd="${id}" class="${id === this.sel ? 'on' : ''}">${t}</div>` : `<div class="gd-h">${t}</div>`).join('');
        el.innerHTML = `<div class="gd-index">${idx}</div><div class="gd-body">${this.page(this.sel)}</div>`;
    }

    page(id) {
        if (id.startsWith('career_')) return this.careerPage(id.slice(7));
        const P = GuideUI.PAGES[id], html = P ? P() : GuideUI.PAGES.start();
        return typeof KeyBinds !== 'undefined' ? KeyBinds.render(html) : html;      // (as teclas trocadas em Ajustes › Teclas)
    }

    careerPage(cid) {
        const c = this.g.careers && this.g.careers.by[cid];
        if (!c) return '<p>Carreira não encontrada.</p>';
        const notes = GuideUI.CAREER_NOTES[cid] || '';
        let h = `<h2>${c.icon} ${c.name}</h2><p>${c.desc}</p>
            <div class="gd-tip">Você está em <b>${c.rankName}</b> com <b>${c.xp} XP</b>${c.points > 0 ? ` e <b>${c.points} ponto(s)</b> para gastar` : ''}. Abra a aba <b>CARREIRAS</b> (<kbd>O</kbd>) para aceitar trabalhos.</div>
            <h3>Patentes</h3><table><tr><th>Patente</th><th>XP</th><th>O que libera</th></tr>`;
        for (const r of c.ranks) h += `<tr><td><b>${r.name}</b></td><td>${r.xp}</td><td>${r.desc}</td></tr>`;
        h += `</table><h3>Habilidades</h3><p>1 ponto a cada ${Careers.XP_PER_POINT} XP da carreira; cada habilidade vai até o nível 5.</p><ul>`;
        for (const S of Object.values(c.skillDefs)) h += `<li><b>${S.name}</b> — ${S.desc}</li>`;
        h += `</ul><h3>Trabalhos</h3><table><tr><th>Trabalho</th><th>Patente</th><th>Paga</th><th>Como é</th></tr>`;
        for (const j of c.jobs()) h += `<tr><td><b>${j.name}</b></td><td>${c.ranks[j.rank].name}</td><td>${j.pay}</td><td>${j.desc}</td></tr>`;
        return h + `</table>${notes}`;
    }
}

GuideUI.PAGES = {
    start: () => `<h2>Começo rápido</h2>
        <p>Você acorda no seu <b>esconderijo na favela</b>, sem dinheiro e sem armas. A cidade é aberta: dá para viver do tráfico, roubar carros, invadir casas, aplicar golpes ou montar uma banca do bicho.</p>
        <h3>Primeira hora sugerida</h3><ul>
        <li><b>Furte</b> pedestres (<kbd>C</kbd>) para os primeiros trocados — discreto, mas pode dar errado.</li>
        <li>Abra a aba <b>CARREIRAS</b> (<kbd>O</kbd>) e aceite um trabalho de patente inicial: <b>Puxada</b> (desmanche), <b>Levantar a fita</b> (ladrão), <b>Catar sucata</b> (armeiro), <b>Chupa-cabra</b> (estelionato) ou <b>Abrir a banca</b> (bicho).</li>
        <li>Na <b>boca de fumo</b> da favela, peça serviço para subir no tráfico e comprar suas primeiras armas.</li>
        <li>Junte dinheiro, compre uma <b>fachada</b> para lavar e comece a investir em imóveis.</li></ul>
        <div class="gd-tip">O painel embaixo da tela mostra as <b>metas</b>: cada uma paga um prêmio na hora. O jogo <b>não salva sozinho</b>: salve no menu (<kbd>ESC</kbd> → 💾 Salvar) ou dormindo.</div>`,

    corres: () => `<h2>Corres — o quadro de trampos</h2>
        <p>Aperte <kbd>J</kbd> (ou o botão <b>CORRE</b> no celular) para ver <b>3 ofertas</b> sempre frescas. Escolha com <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>: cada uma é um verbo diferente (entrega, puxada, limpa, fita, fuga, racha, raspão).</p>
        <h3>O que muda o pagamento</h3><ul>
        <li><b>Raridade</b>: comum, <b>raro</b> (×1,6), <b>épico</b> (×2,5) e <b>lendário</b> (×4). Se demorar a cair um épico, o próximo vem garantido.</li>
        <li><b>Regra extra</b> (opcional): relâmpago, limpo, intacto, turbo — mais difícil, paga mais.</li>
        <li><b>Nota</b> no fim: S (×1,3), A (×1,15) ou B.</li>
        <li><b>Moral na pista</b>: cada corre feito em seguida soma +15% em tudo (até ×2,5). Falhar, ser preso ou morrer zera.</li></ul>
        <div class="gd-tip">O jogo ajusta a dificuldade ao seu desempenho. Até o <b>nível 8</b>, as <b>3 primeiras</b> prisões ou mortes são leves: você não perde as armas e paga menos.</div>`,

    puzzles: () => `<h2>Cofres e caixas de força</h2>
        <h3>🔐 Cofre — ouvir o segredo</h3><ul>
        <li>O segredo tem <b>4 dígitos diferentes</b>. Teste uma combinação e leia as pistas: <b>●</b> dígito certo no lugar certo, <b>○</b> dígito certo no lugar errado.</li>
        <li>Use o <b>bloco de notas</b> para riscar dígitos. O <b>estetoscópio</b> revela uma posição, mas custa 2 tentativas.</li>
        <li>Errou todas? O alarme toca e você arromba no braço, mais devagar e com mais barulho.</li></ul>
        <h3>⚡ Caixa de força — desviar a energia</h3><ul>
        <li>Gire os fios até <b>todos os sensores</b> ficarem verdes, ligados ao painel ⚡, sem ponta solta.</li>
        <li>Toque/clique para girar (botão direito gira ao contrário); setas + <kbd>Espaço</kbd> também funcionam, e <kbd>Z</kbd> desfaz. Dá para pedir uma dica.</li>
        <li>Giros demais dão <b>curto</b> e disparam o alarme. Quanto mais perto do par, mais estrelas.</li></ul>`,

    faccao: () => `<h2>A família: batismo, cebola e disciplina</h2>
        <p>Abra o painel de <b>Organização</b> com <kbd>U</kbd> (celular: <b>☰ › ORGANIZAÇÃO</b>). A facção do seu morro tem uma escada:</p>
        <table><tr><th>Lugar</th><th>Como chega</th><th>O que muda</th></tr>
        <tr><td>Morador</td><td>—</td><td>Só a moral do tráfico e da comunidade.</td></tr>
        <tr><td>Companheiro</td><td>Patente de Soldado na boca, ou respeito do tráfico</td><td>Recebe salves e já responde à disciplina.</td></tr>
        <tr><td>Irmão batizado</td><td>Conceito 55+, Soldado e <b>padrinhos</b> (fiadores)</td><td>Advogado na prisão, banco de apoio, atacado no consignado. Paga a <b>cebola</b> e vende a <b>rifa</b>.</td></tr>
        <tr><td>Sintonia</td><td>4 dias de batismo e conceito 70+</td><td>Uma função com salário: Progresso, Rifa, Cebola, Disciplina, Gravatas ou Ajuda.</td></tr>
        <tr><td>Geral da quebrada</td><td>6 dias de sintonia, conceito 88+, 6 salves</td><td>Parte do movimento das bocas e a palavra final na guerra.</td></tr></table>
        <h3>Padrinhos</h3><ul><li>O gerente da boca (muitos serviços), a comunidade (moral 70+), a disciplina (salves cumpridos) e alguém que te viu na cela, se você for preso.</li></ul>
        <h3>Conceito</h3><p>A sua reputação no crime. Sobe com salves, contas em dia e proceder; cai com vacilo, atraso e debates perdidos.</p>
        <h3>Cebola e rifa</h3><ul><li>A <b>cebola</b> vence a cada 7 dias. Com 3 dias de atraso vem o <b>gancho</b> (suspensão); com 9, a <b>exclusão</b>. Preso não paga, e em guerra ela é suspensa.</li>
        <li>A cada 14 dias chegam bilhetes de <b>rifa</b> para vender na quebrada. O que não vender, você repassa do bolso.</li></ul>
        <div class="gd-tip">Irmão preso: o advogado da família paga parte da fiança e você não perde as armas. O delegado pode oferecer <b>delação</b> — a fiança volta, mas caguetagem é a falta mais grave.</div>`,

    debate: () => `<h2>Situações e debates</h2>
        <p>Quebrou uma regra do estatuto (roubar ou agredir morador, matar sem aval na quebrada, atacar irmão, caguetar, dar calote, mexer no caixa)? Abre uma <b>situação</b>: você tem até o dia seguinte para ir à <b>ideia</b> no morro.</p>
        <ul><li>São 3 rodadas: como responde à acusação, quem fala por você e o que propõe.</li>
        <li>Testemunha pesa. <b>Mentir com testemunha</b> é pior que o erro.</li>
        <li>Padrinho divide o peso. Reparar o dano costuma bastar para a vítima.</li>
        <li>Calote por <b>apreensão da polícia</b> é circunstancial: explique e a família entende.</li></ul>
        <p>Resultados: <b>conscientizou</b> → reparação → gancho → exclusão → cobrança. Faltar à ideia é decidido sem você.</p>
        <div class="gd-tip">Na sintonia da <b>Disciplina</b> é você quem media os casos dos outros: pena proporcional ao erro e ao contexto.</div>`,

    rede: () => `<h2>Rede de consideração</h2>
        <p>A rua lembra de você. Quem você trata bem na conversa ganha <b>consideração</b> por você — e, passado o ponto, oferece o número: aceite e a pessoa entra na sua <b>Rede</b> (até <b>10 amigos</b>, em <b>Organização › 🤝 Rede</b>). Quem você destratou também lembra: na próxima vez vem cobrar, e um pedido de desculpa zera a conta.</p>
        <table><tr><th>Ofício</th><th>O que faz por você</th></tr>
        <tr><td>⚖️ Advogado</td><td>Pega teu caso (fiança menor, armas ficam) e, se você cair, o habeas corpus devolve metade da fiança.</td></tr>
        <tr><td>🗂️ Escrivão</td><td>Some com o inquérito: ficha limpa.</td></tr>
        <tr><td>👮 PM do arrego</td><td>Alivia uma estrela (ou a pressão no morro) e abre o esquema do ARREGO.</td></tr>
        <tr><td>🪪 Despachante</td><td>Documento novo (a polícia perde a tua descrição) e chip bucha contra grampo.</td></tr>
        <tr><td>💱 Doleiro · 🦁 Bicheiro</td><td>Lavam dinheiro por fora (taxa alta, sem fachada).</td></tr>
        <tr><td>💍 Receptador · 🔧 Mecânico</td><td>Compra as joias sem rastro · esquenta o carro que a polícia procura.</td></tr>
        <tr><td>👀 Olheiro</td><td>Vigia (avisa quando a polícia chega perto) e descobre quem te caguetou.</td></tr>
        <tr><td>🩺 Enfermeira</td><td>Cuida dos ferimentos, sem ficha de hospital.</td></tr>
        <tr><td>🚛 Matuto · 🏪 Comerciante</td><td>Conta de uma carga (abre esquema) · te dá um álibi (apaga o último crime).</td></tr></table>
        <ul><li>Usar a habilidade <b>gasta consideração</b>; troca de ideia, agrado e favor feito <b>recuperam</b>. Amigo esquecido esfria.</li>
        <li>Com 50 de consideração o amigo te <b>apresenta</b> alguém do círculo dele — e vira <b>padrinho</b>: se o afilhado caguetar, o padrinho perde consideração com você.</li>
        <li>Amigos <b>pedem favores</b>: ajudar sobe muito, negar desce. Encomenda “pra guardar” pode estar quente.</li>
        <li><b>X9</b>: amigo com pouca consideração e você com a ficha suja pode abrir a boca (inquérito aberto). Ninguém avisa quem foi: a fofoca da rua ou o olheiro entregam o rato 🐀, e você corta a relação.</li>
        <li><b>Grampo</b>: com a polícia investigando, ligar pelo celular pode virar prova — o chip bucha protege.</li></ul>
        <div class="gd-tip">Na conversa há assuntos novos: <b>fofoca</b> (bem ouvida, entrega o X9), <b>papo de negócio</b> (topar dá a pista de um esquema) e <b>proceder</b> (concordar soma conceito na facção).</div>`,

    esquemas: () => `<h2>Esquemas do crime</h2>
        <p>Negócios que a sua rede abre (<b>Organização › 🗝️ Esquemas</b>). Cada um pede amigos de certos ofícios e um investimento. Todo dia o esquema pode <b>cair</b>: polícia investigando, amigo envolvido com pouca consideração ou um X9 na equipe aumentam o risco. Caiu: perde o investido e a polícia abre inquérito.</p>
        <table><tr><th>Esquema</th><th>Precisa</th><th>Rende</th></tr>
        <tr><td>🕳️ O Túnel</td><td>Pista + comerciante, mecânico, matuto · R$ 60 mil</td><td>R$ 380–720 mil em 6 dias (dinheiro quente: atrai o bote)</td></tr>
        <tr><td>🚛 Roubo de carga</td><td>Pista + matuto, receptador · R$ 12 mil</td><td>R$ 45–95 mil em 2 dias</td></tr>
        <tr><td>💸 Agiotagem</td><td>R$ 10 mil</td><td>45% de juros em 5 dias, menos o calote (PM ou olheiro amigo cobram)</td></tr>
        <tr><td>📱 Celular na cadeia</td><td>Advogado · R$ 6 mil</td><td>R$ 14–22 mil e conceito na facção</td></tr>
        <tr><td>🍊 Laranja</td><td>Comerciante · R$ 8 mil</td><td>Lava até R$ 6 mil por dia (12%)</td></tr>
        <tr><td>🦁 Ponto do bicho</td><td>Bicheiro · R$ 15 mil</td><td>Renda diária</td></tr>
        <tr><td>🤝 Arrego</td><td>PM amigo · R$ 1.500/dia</td><td>Crime que a polícia não viu ao vivo não vira inquérito. Atrasou, o morro esquenta.</td></tr></table>
        <div class="gd-tip"><b>O bote</b>: muito dinheiro na mão chama policial corrupto. O recado chega pelo Sargento Brito: pague, ou eles vêm te buscar (3 ★). Com um advogado amigo de peso, dá para mandá-los embora.</div>`,

    guerra: () => `<h2>Guerra entre facções</h2>
        <p>A relação com a facção rival passa por <b>paz</b>, <b>tensão</b>, <b>guerra</b> e <b>trégua</b>. Cada rival que você derruba esquenta o clima, e o tempo também mexe nele.</p>
        <ul><li>Em guerra: cebola suspensa, batismo com <b>um</b> padrinho só, atacado mais caro e com mais apreensão, salves de guerra e ataques às bocas.</li>
        <li>O geral da quebrada pode comprar uma trégua de 10 dias.</li></ul>`,

    atacado: () => `<h2>Atacado, consignado e varejo</h2>
        <p>Na aba <b>Atacado</b> do painel <kbd>U</kbd> você encomenda carga da fronteira por uma rota:</p>
        <table><tr><th>Rota</th><th>Carga</th><th>Quem pode</th></tr><tr><td>🚚 Estrada (fundo falso)</td><td>até 25 kg, 1 dia</td><td>companheiro</td></tr><tr><td>🛩 Rota caipira (bimotor)</td><td>até 80 kg, 1 dia</td><td>irmão</td></tr><tr><td>🚢 Contêiner no porto</td><td>até 200 kg, 3 dias</td><td>sintonia/geral</td></tr></table>
        <ul><li><b>Apreensão</b>: risco da rota × guerra × estação (a Intervenção Federal quase dobra) × o acerto com a delegacia do porto (Influência).</li>
        <li><b>Consignado</b>: você paga 25% a mais, 5 dias depois. Apreensão não apaga a dívida.</li>
        <li>Quando a carga chega, o quadro de corres (<kbd>J</kbd>) ganha a oferta <b>Carga</b>: busque e leve ao mineral. Se ignorar, uma mula traz no dia seguinte, com mais risco e 8% de taxa.</li>
        <li>O estoque fica nos <b>minerais</b> (casas alugadas) e escoa todo dia pelo <b>varejo</b>: a boca do morro, seus soldados e bocas sócias.</li></ul>`,

    extracao: () => `<h2>Bicho: extração e pule</h2>
        <p>São 25 bichos, cada um com 4 dezenas (a vaca fica com a 00). Todo dia, às <b>14h</b>, sai a extração: 5 milhares, do 1º ao 5º prêmio.</p>
        <table><tr><th>Modalidade</th><th>Acerta</th><th>Paga</th></tr><tr><td>Grupo</td><td>o bicho</td><td>18×</td></tr><tr><td>Dezena</td><td>2 últimos dígitos</td><td>60×</td></tr><tr><td>Centena</td><td>3 últimos</td><td>600×</td></tr><tr><td>Milhar</td><td>os 4</td><td>4.000×</td></tr></table>
        <p><b>Na cabeça</b> vale só o 1º prêmio; <b>do 1º ao 5º</b> vale qualquer um e paga 1/5. Palpite do sonho e do jornal é folclore.</p>
        <div class="gd-tip"><b>Banqueiro</b>: a extração pode estourar a sua banca. A <b>descarga</b> limita o prejuízo. Mexer no resultado rende mais, até virar escândalo. Vale o escrito: calote no ganhador custa os seus pontos.</div>`,

    golpes: () => `<h2>Golpes: vítimas e inquéritos</h2>
        <p>Na central de golpes (carreira Estelionato) você escolhe a <b>vítima</b> e o <b>roteiro</b>. O roteiro certo para o perfil muda tudo: falso parente para idoso, bilhete premiado para ganancioso, estelionato sentimental para solitário (2 dias de conversa antes do pedido).</p>
        <ul><li>Depois do golpe, a vítima decide se <b>representa</b> (faz o B.O.). Quem caiu por ganância ou carência muitas vezes fica com vergonha.</li>
        <li>Vítima de <b>70+ anos</b> não precisa representar e o B.O. conta <b>em dobro</b>.</li>
        <li>Cada B.O. vai para o <b>inquérito da delegacia do bairro da vítima</b>. Inquérito cheio = mandado de prisão. Espalhar as vítimas pela cidade é mais seguro.</li>
        <li><b>Reparar o dano</b> (devolver o dinheiro) tira o B.O. do inquérito. Golpe travado pelo banco fica na <b>tentativa</b>.</li></ul>`,

    controls: () => `<h2>Controles</h2>
        <div class="gd-tip">Em <b>Ajustes</b>: <b>Teclas</b> troca qualquer tecla abaixo (as dicas passam a mostrar a sua), e dá para mudar a <b>sensibilidade</b> e <b>inverter</b> a câmera, desligar a <b>vibração</b> do controle e aumentar o <b>HUD</b> (e, no celular, os botões da tela).</div>
        <h3>Teclado e mouse</h3><table>
        <tr><td><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></td><td>andar / dirigir</td></tr><tr><td><kbd>Shift</kbd></td><td><b>sprint</b> — o passo normal é um trote (sem gastar fôlego); o sprint gasta: <b>toque repetido</b> = cada vez mais rápido, <b>segurar</b> = sprint médio. Nadando, o mesmo vira o crawl; na bicicleta, pedala forte. Dentro de lojas e casas só se anda (menos em assalto, golpe, missão ou fugindo da polícia)</td></tr>
        <tr><td><kbd>Clique</kbd> / <kbd>Espaço</kbd></td><td>golpe ou tiro (sem arma: combo soco + soco + chute)</td></tr>
        <tr><td><kbd>1</kbd>–<kbd>9</kbd></td><td>armas (punhos, pistola, SMG, escopeta, taco, revólver, AK, fuzil, faca) — <kbd>2</kbd> de novo: pistola com silenciador</td></tr>
        <tr><td><kbd>0</kbd> <kbd>−</kbd> <kbd>=</kbd></td><td>granada, molotov e as <b>armas pesadas</b> (<kbd>=</kbd> várias vezes: RPG → lança-foguetes → minigun)</td></tr>
        <tr><td><kbd>Tab</kbd> (segurar)</td><td><b>roda de armas</b>: aponte o mouse para a categoria, a roda do mouse troca a arma dentro dela, solte o Tab para equipar (o tempo fica lento enquanto ela está aberta). Toque rápido no Tab: volta à arma anterior. Clicar no quadro da arma do HUD também abre.</td></tr>
        <tr><td><kbd>0</kbd> / <kbd>−</kbd></td><td>granada / coquetel molotov (boca de fumo): <b>segure</b> o ataque para puxar o pino ou acender e mirar com o <b>mouse</b> (cai onde está o cursor) ou o <b>analógico direito</b> (inclinar mais = mais longe) — quanto mais longe, mais forte o arremesso; a linha tracejada mostra a trajetória; <b>solte</b> para jogar. A granada explode ~3 s depois do pino (segurar demais explode na mão); o molotov deixa o chão em chamas por 30 s ou mais</td></tr>
        <tr><td><kbd>R</kbd> · <kbd>M</kbd></td><td>recarregar · kit médico</td></tr>
        <tr><td><kbd>E</kbd></td><td>interagir: assaltar (com arma), esconder-se, entrar, falar, trabalhos das carreiras; no carro, desmanchar no desmanche</td></tr>
        <tr><td><kbd>C</kbd></td><td>furtar pedestre</td></tr><tr><td><kbd>V</kbd></td><td>pular grade/muro (longe deles: rolar)</td></tr>
        <tr><td><kbd>Q</kbd></td><td>agachar (furtivo) · perto de muro, carro ou parede: cobertura</td></tr>
        <tr><td><kbd>F</kbd></td><td>entrar/sair de veículo (carro estacionado: quebra o vidro, com alarme)</td></tr><tr><td><kbd>G</kbd></td><td>arrombar carro na manha (mini-game, sem alarme)</td></tr>
        <tr><td><kbd>H</kbd> · <kbd>L</kbd></td><td>buzina · faróis</td></tr><tr><td><kbd>Espaço</kbd> (no carro)</td><td><b>freio de mão</b>: trava a traseira — com o volante virado ela escapa (curva fechada, cavalo de pau). Já derrapando, acelerar com o volante para dentro da curva mantém o drift; aliviar ou endireitar devolve a aderência</td></tr>
        <tr><td><kbd>R</kbd> (no carro)</td><td><b>rádio</b>: troca a estação — Baile 150 FM (funk), Pagode da Laje, Neon 99 (eletrônica), Rádio Cidade (notícias) ou desligado. Cada carro guarda a sua; volume em Ajustes</td></tr><tr><td><kbd>Z</kbd> <kbd>X</kbd> / roda</td><td>zoom</td></tr>
        <tr><td>botão direito arrastando</td><td><b>câmera 360°</b>: gira em volta do personagem (com arma de fogo na mão o botão direito é a mira — arraste com o <b>botão do meio</b>). A pé ela fica para onde você virou; dirigindo, ela fica onde você deixou (o carro virando não mexe nela) e, uns segundos depois de soltar, volta sozinha para trás do carro</td></tr>
        <tr><td><kbd>I</kbd></td><td>inventário: equipamento (roupas, bolsa, arma) e mochila — <kbd>C</kbd> alterna</td></tr><tr><td><kbd>O</kbd></td><td>carreiras do crime</td></tr><tr><td><kbd>Esc</kbd> / <kbd>P</kbd></td><td>menu (mapa e marcador, status, guia)</td></tr></table>
        <h3>Controle (Xbox / PlayStation)</h3><p>Funciona direto, no padrão de GTA e Watch Dogs: <b>RT/R2</b> ataca, <b>L3</b> sprint (tocar repetido = mais rápido; pouco inclinado o analógico anda, inclinado trota), <b>A/✕</b> pula grade, <b>R3</b> agacha, <b>↓</b> arromba o carro trancado ou furta, <b>X/□</b> interage, <b>Y/△</b> entra/sai do veículo, <b>B/○</b> recarrega, <b>LT/L2</b> mira (no teclado: botão direito do mouse), <b>analógico direito</b> gira a <b>câmera 360°</b> (↕ zoom; mirando, ele aponta), <b>LB/L1</b> segurado abre a <b>roda de armas</b> (analógico direito escolhe, ←/→ troca dentro da categoria, soltar equipa; toque rápido = próxima arma); no carro <b>RT</b> acelera e <b>LT</b> freia. <b>Start/OPTIONS</b> pausa — a lista completa está em Ajustes. As dicas na tela mostram os botões do controle conectado.</p>
        <h3>Cobertura, furtividade e esquiva</h3><ul>
        <li><b>Agachar</b> (<kbd>Q</kbd> · <b>R3</b>): anda devagar e quase sem barulho — a polícia, a facção e as testemunhas só te notam bem de perto, e o furto dá mais certo. Correr levanta.</li>
        <li><b>Cobertura</b>: agache perto de um prédio, muro, caçamba, contêiner ou carro parado (grade não serve, é vazada) e o personagem encosta nele. Tiros vindos do outro lado param no obstáculo e quem está lá não te vê. Mirando, você levanta para atirar por cima — e fica parcialmente exposto.</li>
        <li><b>Rolar</b> (<kbd>V</kbd> longe de grade · <b>RB/R1</b>): rolamento na direção em que você anda; no meio dele as balas passam por você. Gasta fôlego. <b>Esquiva perfeita</b>: role bem na hora em que o golpe de alguém ia te pegar — o tempo desacelera um instante e o seu próximo golpe é um <b>contra-ataque</b> (mais dano, quebra a guarda dele).</li>
        <li><b>Atirando andando</b>: de frente para a mira, o personagem anda para a frente, para trás e de lado sem parar de atirar.</li></ul>
        <h3>Mira</h3><p>Com uma arma de fogo na mão a <b>mira aparece sozinha</b>, e quem a move é sempre você — nada puxa nem trava no alvo. Como num jogo de tiro, a câmera vai para o ombro e a mira fica <b>fixa no centro da tela</b>: quem mira é a câmera. No <b>PC</b> o mouse fica travado no jogo (o 1º clique trava; Esc solta) e gira a câmera; clique atira e o botão direito faz a mira <b>firme</b> (a câmera chega perto, o círculo encolhe). No <b>controle</b> o analógico direito gira a câmera, <b>LT/L2</b> mira e <b>RT/R2</b> atira. No <b>celular</b> arraste o dedo no lado direito da tela ou no próprio botão <b>ATIRAR</b> — ele é um analógico: atira e gira a câmera ao mesmo tempo, para segurar o spray; <b>MIRA</b> liga e desliga a mira firme. Cada tiro sobe a mira um pouco: na rajada, puxe para baixo. O tiro só sai no botão de atirar (clique, <b>RT</b> ou <b>ATIRAR</b>) e vai exatamente aonde a mira aponta — na cabeça, no peito, na perna, no alto ou no chão. O círculo mostra onde a bala pode cair: encolhe com a mira firme e abre ao andar ou atirar em rajada. As habilidades <b>Mão firme</b> e <b>Olho de águia</b> (Combate) firmam a mira mais rápido e fazem errar menos.</p>
        <h3>Celular</h3><ul><li>Abre em <b>tela cheia</b> e na <b>horizontal</b>. No iPhone, use <i>Compartilhar → Adicionar à Tela de Início</i> para jogar como app.</li>
        <li><b>Joystick flutuante</b>: encoste o dedo em qualquer lugar da metade esquerda — ele nasce ali. A pé, pouco inclinado <b>anda</b> e inclinado <b>trota</b>; o botão <b>SPRINT</b> corre — <b>toque repetido</b> para ir cada vez mais rápido, segure para um sprint médio (nadando, nada mais rápido; na bicicleta, pedala forte). Dirigindo, vira um <b>volante</b> (só esquerda/direita).</li>
        <li><b>Câmera 360°</b>: <b>torça dois dedos</b> na tela (como num mapa) para girar a câmera em volta do personagem. A pé ela fica para onde você virou — o botão de bússola ao lado do radar volta o norte para cima; dirigindo, ela fica onde você deixou (o carro virando não mexe nela) e, uns segundos depois de soltar, volta sozinha para trás do carro.</li>
        <li><b>Roda de armas</b>: toque no botão <b>ARMA</b> e a roda abre (o tempo fica lento): toque numa categoria para equipar, nas setas ‹ › para trocar a arma dentro dela, no <b>RECARREGAR</b> do centro para recarregar, ou fora para fechar. Mais rápido: encoste no ARMA, arraste o dedo até a categoria e solte.</li>
        <li><b>Volante por giroscópio</b> (ligue em Ajustes): dirigindo, incline o celular para virar o carro. O <b>RÉ / FREIO</b> vai para o canto esquerdo (polegar esquerdo freia, o direito acelera) e o joystick, se tocado, ainda manda.</li>
        <li><b>Botões de ação</b> em volta do botão grande, no canto direito, que mudam com o que você está fazendo:<br>
        a pé — <b>ATACAR</b> (segure para rajada) · <b>ROLAR</b> (perto de grade/muro: PULAR) · <b>ARMA</b> (toque troca, segure recarrega) · ação do lugar (ENTRAR, ROUBAR, VASCULHAR…; sem nada por perto, BOLSA) · <b>AGACHAR</b> · e uma 2ª ação do lugar quando houver;<br>
        dirigindo — <b>ACELERAR</b> · <b>RÉ / FREIO</b> · <b>SAIR</b> · <b>BUZINA</b> · <b>FREIO DE MÃO</b> · ação do lugar (ABASTECER, DESMANCHAR…) quando houver;<br>
        helicóptero — <b>SUBIR</b> · <b>DESCER</b> · <b>SAIR</b> · <b>GIRAR</b>.</li>
        <li><b>✚ KIT</b> aparece com vida baixa. Logo abaixo do HUD: <b>☰</b> (o painel com tudo o que o teclado faz: mochila, carreiras, organização, mapa, decorar a casa, recarregar, kit, furtar, máscara, arrombar, faróis, rádio, zoom — só o que serve na hora), <b>CORRE</b> (o quadro de trampos), <b>📱</b> e <b>II</b> (pausa). <b>Pinça</b> = zoom.</li>
        <li><b>HUD enxuto</b>: vida, colete (se vestido), fôlego (quando gasto), dinheiro, hora e estrelas. A arma e a munição aparecem no botão <b>ARMA</b>.</li>
        <li><b>Toque num pedestre</b>: um toque rápido em alguém (no lado direito da tela) abre o <b>cartão</b> dele com o que dá para fazer com <i>aquela</i> pessoa — <b>CONVERSAR</b>, <b>ASSALTAR</b> (com arma), <b>FURTAR</b>, <b>AJUDAR</b> (morador da favela), <b>DAR MOEDA</b>, <b>INTIMIDAR</b>/<b>SUBORNAR</b> a testemunha, <b>FALAR</b> com os conhecidos do bairro. Dá para <b>conversar com qualquer um</b>: policial (sem estrela — e xingar é desacato), traficante (provocar deixa a boca de olho em você), atendente e cliente da loja, motorista com o carro parado, ambulante, turista, quem está no baile ou na pelada (responde sem largar o que faz). O que está longe fica apagado (chegue mais perto). Com alguém colado em você aparece o atalho <b>👤 PESSOA</b>. Quando alguém fala com você, as respostas viram uma <b>cruz de botões</b>: ↑ concordar, ↓ discordar, ← apreciar, → depreciar.</li>
        <li><b>Toque no minimapa</b>: abre o <b>mapa expandido</b>, de ponta a ponta. Um dedo arrasta, <b>pinça</b> dá zoom, um toque marca o destino; os botões do canto dão zoom, centram em você e abrem a legenda.</li></ul>
        <h3>Minimapa</h3><p>Além dos carros, da polícia e do destino, o minimapa mostra com ícone as <b>lojas e lugares em que dá para entrar</b> (lanchonete, farmácia, bar, padaria, mercado, boutique, academia, loja de armas, banco, hospital, delegacia, posto, concessionária…) — dá para saber onde você está só olhando para ele. No mapa grande, as portas que não estão na legenda aparecem quando você aproxima.</p>`,

    money: () => `<h2>Dinheiro sujo × limpo</h2>
        <p>Tudo o que vem do crime é <b>dinheiro sujo</b>. O <b>dinheiro limpo</b> é o que está "na conta" e pode ser gasto no comércio legal.</p>
        <ul><li>Compras grandes (a partir de ${brl(Laundry.CLEAN_MIN)}) <b>fora da favela</b> e imóveis fora da favela só aceitam <b>limpo</b>.</li>
        <li><b>Fachadas</b>: compre um ponto na favela (adega, padaria, lanchonete, mercadinho — exige moral 40+ com o tráfico) e lave nele. Cada fachada lava um limite por dia, com uma <b>perda</b> que cai com a habilidade <b>Contabilidade</b> (sobe lavando). Cada fachada também rende um pouco de limpo por dia.</li>
        <li>Lavar esquenta a <b>Receita/PF</b>; em 100% vem a auditoria e uma multa. Ela esfria sozinha com o tempo.</li>
        <li>Outras formas de lavar: <b>cripto</b> e <b>lavagem para facções</b> (Estelionato), <b>escola de samba</b> (Bicho: parte da renda já entra limpa e a Receita quase não sobe).</li></ul>`,

    police: () => `<h2>Polícia e procurado</h2>
        <p>Crime só vira estrela com a polícia <b>por perto</b>: um policial precisa <b>ver</b> na hora (bem perto, sem parede no meio) ou estar perto o bastante para <b>ouvir o tiro</b> — aí ele vai ao local e, se te achar, você vira procurado. Testemunhas de assalto ligam, mas só vem quem estiver na área. Armado, o minimapa mostra o <b>cone de visão</b> de cada policial (ele só vê o que está à frente dele). Quanto mais estrelas, maior o raio de visão e mais gente vem:</p>
        <table><tr><th>Nível</th><th>O que acontece</th></tr><tr><td>★</td><td>delito leve: só quem viu te procura (sem rádio nem viatura extra), corre menos, precisa chegar bem perto para prender e te perde rápido</td></tr><tr><td>★★</td><td>viaturas por rádio, atiram à vista</td></tr>
        <tr><td>★★★</td><td>helicóptero</td></tr><tr><td>★★★★</td><td>SWAT com metralhadora, mais viaturas, bloqueios com <b>tapete de pregos</b> e o helicóptero atira</td></tr><tr><td>★★★★★</td><td>exército, ruas fechadas e um <b>atirador de elite</b> no helicóptero</td></tr><tr><td>★★★★★★</td><td>a cidade inteira em alerta: não há área de busca — só some quem fica fora da vista por muito tempo</td></tr></table>
        <h3>Como fugir (como no GTA)</h3><ul>
        <li>Cada policial enxerga num <b>cone à frente</b> (o radar mostra os cones quando você é procurado; vermelho = te vendo agora) e precisa de linha de visada. De perto, percebe você mesmo de costas.</li>
        <li>Saiu da vista: as <b>estrelas piscam</b> e a polícia vai para a <b>área de busca</b> (o círculo azul tracejado, onde te viram por último) e espalha as viaturas por ela. A contagem da fuga anda enquanto ninguém te vê — <b>fora do círculo, quase o dobro do ritmo</b> (o HUD mostra "Fora da busca"). Ser visto de novo zera.</li>
        <li>Policial colado em você (mesmo atrás de parede) <b>pausa</b> a contagem.</li>
        <li><b>Helicóptero</b> (3★+): enxerga por cima dos prédios, mas <b>não te vê debaixo de viaduto, ponte, túnel, toldo de loja ou cobertura de posto</b>. Perdeu você, só te acha de novo se você cair no holofote. Um carro rápido na avenida abre distância dele, e ele tem autonomia: a 3★ e 4★ sai para <b>abastecer</b> depois de um tempo — a brecha para sumir. Também dá para <b>derrubá-lo</b>: a tiros (≈16 de pistola) ou com um foguete de <b>RPG</b> ou do <b>lança-foguetes</b> (um acerto) — vale +1★ e o próximo demora a vir.</li>
        <li>Na cola de carro, as viaturas seguem atrás e de tempos em tempos tentam a <b>batida PIT</b>: encostam na lateral da sua traseira e o carro <b>roda</b> (contra-esterce e acelere para segurar; a 4★+ tentam mais vezes). Parado, elas freiam e descem os policiais — dá para empurrar uma viatura parada para sair do cerco.</li>
        <li><b>Tapete de pregos</b> (4★+): antes de cada bloqueio, uma faixa de pregos atravessa a rua. Passou por cima, os pneus que pisaram <b>furam</b> e o carro escorrega (blindado não fura). Desvie pela outra rua.</li>
        <li><b>Atirador de elite</b> (5★): no lugar da metralhadora, o helicóptero põe a <b>mira laser vermelha</b> em você por um instante (o bipe acelera) e dá um tiro certeiro. Saia da mira antes: cobertura, túnel, viaduto ou fora da vista dele.</li>
        <li><b>Pintura express</b>: sem ninguém te vendo, entre dirigindo numa oficina Pay n Pay (ou no mecânico do morro) e aperte <kbd>E</kbd> — cor nova, placa trocada e as estrelas somem (R$ 1.000 + R$ 750 por ★, aceita sujo).</li>
        <li><b>Esconderijos</b> (<kbd>E</kbd> em caçamba, caixote, latão): se ninguém viu você entrar, some do radar.</li><li>Com procurado você não entra em lojas nem consegue aceitar trabalhos.</li></ul>
        <h3>Crime leve × crime pesado (inquérito)</h3><ul>
        <li><b>Leve</b> — soco, chute, taco, furto, carro estacionado levado, atropelar sem matar, tiro para o alto: só conta o <b>flagrante</b> (um policial vendo na hora) — 1★, e acabou a fuga, acabou: <b>não vai para a ficha</b>. Pedestre ou câmera vendo: a polícia de perto só vem olhar o lugar.</li>
        <li><b>Pesado</b> — homicídio, facada ou tiro em alguém, quem cai sangrando, assalto, roubo de carro com motorista, sequestro, explosão, incêndio, policial agredido ou morto: no flagrante, estrelas pela gravidade e a ficha. Sem polícia por perto, vira <b>inquérito</b>:
            <b>câmera</b> grava na hora (de rosto coberto, não te identifica); <b>testemunha</b> sai correndo para ligar (📞) — quando liga, seu nome vai para a ficha e sua roupa vira a descrição. <b>Intimide ou suborne</b> antes (<kbd>E</kbd>) e não há inquérito.</li>
        <li>Ninguém viu = a polícia <b>não sabe quem foi</b>. Corpo achado: ela vem ao lugar e investiga, mas sem o seu nome.</li>
        <li>Na ficha, os crimes caducam com o tempo; ficha pesada vira <b>mandado</b> (a polícia te reconhece de perto). O hacker apaga a ficha.</li></ul>
        <h3>Furtividade</h3><ul>
        <li><b>Modo furtivo</b>: agachado (<kbd>Q</kbd>), a polícia e as testemunhas só te notam bem de perto e ninguém te "sente" de costas a não ser colado. De pé, o <b>barulho dos passos</b> denuncia: parado ou andando, só bem perto; trotando, a uns 7 m; correndo no talo, a 11 m.</li>
        <li><b>Derrubar por trás</b>: agachado, chegue por trás de quem não está te vendo (pedestre, policial, traficante) e aperte <kbd>E</kbd> (ou o golpe): um <b>mata-leão</b> e ele apaga em silêncio por quase um minuto. Com a <b>faca</b> na mão, é <b>morte silenciosa</b>. Ninguém ouve — só quem estiver olhando vê. Desacordado, ele não viu quem foi.</li>
        <li><b>Corpo</b> (<kbd>E</kbd> perto de um desacordado ou morto): de pé você <b>carrega no ombro</b> (mais rápido, mas à vista); agachado, <b>arrasta</b> (devagar e discreto) — <kbd>Q</kbd> troca. Visto carregando: flagrante de homicídio (morto) ou sequestro (desacordado). Corpo <b>à vista</b> é achado e a polícia vem ao lugar.</li>
        <li><b>Porta-malas</b>: com o corpo, <kbd>E</kbd> atrás de um carro parado. Ele some da vista e vai com o carro; <kbd>E</kbd> de novo tira. Desacordado lá dentro <b>acorda e bate na tampa</b> — policial perto ouve; abrir solta a vítima, que foge e liga.</li>
        <li><b>Desova</b>: solte o corpo na <b>água funda</b> (rio, lagoa, mar) e ele afunda — ninguém acha. Desacordado na água é homicídio (se alguém viu).</li>
        <li>O <b>olho</b> em cima da cabeça diz se estão te vendo (agachado, procurado ou com um corpo): 🫣 ninguém, 👀 <b>quase</b> (amarelo), 👁️ <b>te vendo</b> (vermelho). As setas em volta apontam quem é.</li></ul>`,

    bags: () => `<h2>Bolsas, peso e fôlego</h2>
        <p>A bolsa define <b>quantos espaços</b> a grade do inventário tem e <b>quanto peso</b> você carrega sem perder velocidade. Ela aparece no seu personagem.</p>
        <table><tr><th>Bolsa</th><th>Grade</th><th>Carga</th><th>Onde</th></tr>
        <tr><td>👖 Bolsos</td><td>3×2</td><td>12 kg</td><td>começo</td></tr><tr><td>👜 Mala transversal</td><td>4×3</td><td>18 kg</td><td>conveniência</td></tr>
        <tr><td>🎒 Mochila</td><td>5×4</td><td>30 kg</td><td>conveniência</td></tr><tr><td>🎒 Mochila tática</td><td>6×5</td><td>46 kg</td><td>loja de armas / boca</td></tr></table>
        <h3>Trocar, guardar e descartar</h3><ul><li>Comprou uma bolsa nova? A antiga fica de <b>reserva</b> (vai junto, vazia, e pesa o próprio peso). Troque em <kbd>I</kbd> → <b>👤 Equipamento</b>.</li>
        <li>Para não carregar a reserva, guarde no <b>baú</b> de casa ou <b>descarte</b>. A bolsa em uso só sai se o que você leva couber nos bolsos (3×2).</li>
        <li>No Equipamento também se trocam roupas e acessórios (comprados na <b>boutique</b> 👕 do mapa): cada peça mostra o que muda nos seus atributos antes de vestir.</li></ul>
        <h3>Armas no corpo</h3><ul><li>Até <b>3 armas</b> vão no corpo — as longas na <b>bandoleira</b> e nas costas, pistolas no <b>coldre</b> e no cinto, a faca no cinto — e <b>não ocupam a mochila</b>: dá para andar com pistola, escopeta e fuzil só com os bolsos. São sempre as 3 maiores que você tem (aparecem acima da grade no inventário) e pesam a metade.</li>
        <li>Da 4ª arma em diante, elas vão para a mochila (ocupam espaços como antes).</li></ul>
        <h3>Peso</h3><ul><li>Tudo pesa: armas (pistola 1 kg … AK 4,3 kg; RPG 6,5 · lança-foguetes 9 · minigun 14), munição, kits, comida, joias, <b>dinheiro vivo</b> (R$ 50 mil ≈ 1 kg), eletrônicos furtados e cédulas de banco.</li>
        <li>Até 70% da carga: normal. Até a carga cheia: só um pouco mais lento (−12%). Acima dela, vai ficando mais lento; passou de <b>125%</b>, é <b>sobrecarga</b> — não corre. O limite para pegar mais coisa é o dobro da carga.</li>
        <li>O HUD mostra a bolsa e o peso (amarelo = pesado, vermelho = sobrecarga).</li></ul>
        <h3>Força</h3><ul><li>Quanto mais forte, mais peso você leva sem pesar: cada nível de <b>força</b> (0 a 20) dá <b>+4% de carga</b> (+80% no 20).</li>
        <li>A força sobe com o uso: andar e correr <b>carregando peso</b> e brigar (soco, chute, taco, faca). A habilidade <b>Costas largas</b> (FÍSICO) e roupas como calça cargo e colete de carga somam.</li></ul>
        <h3>Fôlego</h3><ul><li>O <b>trote</b> (o passo normal) não gasta fôlego; o <b>sprint</b> gasta — mais no pique (tocando repetido) e com peso. Trotando, andando ou parado ele volta.</li><li>Zerou: <b>sem fôlego</b> — o passo fica arrastado e o sprint só volta com 35%.</li>
        <li><b>Condicionamento</b>: correr treina o personagem (até nível 20): mais fôlego, gasta menos e recupera mais rápido. Correr carregado treina mais.</li></ul>`,

    fail: () => `<h2>Prisão, morte e Tribunal</h2>
        <ul><li><b>Preso</b>: policial colado em você por alguns segundos (com procurado). Você paga multa, perde <b>todas as armas</b> e acorda na delegacia 12 h+ depois. <b>Com 1★</b> é delito leve: multa de 15%, você <b>fica com as armas</b> e é liberado em 3–5 h.</li>
        <li><b>Morte</b>: acorda no <b>hospital</b> 12 h+ depois e paga a conta.</li>
        <li><b>Tribunal do Crime</b>: se a vida zerar dentro da favela, o tráfico julga — pagar a multa (todo o sujo), entregar tudo (armas, kits, joias) ou tentar a lábia (falhou = execução).</li>
        <li>Trabalhos de carreira e missões em andamento falham se você for preso ou morrer.</li></ul>`,

    favela: () => `<h2>Favela, facção e missões do morro</h2>
        <p>A favela é do <b>${Standing.territories[0].name} (${Standing.territories[0].sigla})</b>. Você é morador: os traficantes são neutros enquanto a <b>moral com o tráfico</b> ficar em 30+ e a <b>moral com a comunidade</b> em 20+.</p>
        <ul><li><b>O morro</b>: só 3 ruas passam carro (Rua do Valão, Estrada do Morro e Rua da Caixa d'Água). O resto é um labirinto de <b>becos</b> estreitos entre os barracos — carro não cabe (e nas bocas mais largas tem frade de concreto): vá <b>a pé</b>, de <b>moto</b> ou de <b>mototáxi</b>.</li>
        <li><b>Boca de fumo</b>: compra de armas da favela (mais baratas, inclusive AK), venda de joias e <b>PEDIR SERVIÇO</b>.</li>
        <li><b>Missões do morro</b>: entrega (prazo), cobrança (com arma na mão) e defesa do morro (durante operação policial). Patentes: <b>Aviãozinho</b> → <b>Soldado</b> (3 missões, tráfico 50+) → <b>Gerente de Frente</b> (8 missões, tráfico 65+), que paga mais.</li>
        <li><b>Comunidade</b>: ajude moradores (<kbd>E</kbd> desarmado, com comida/água/kit). Assaltar e brigar na favela derruba a moral.</li>
        <li><b>Operação policial</b>: é a única hora em que a polícia entra fundo na favela. <b>Baile funk</b> (21h–5h) abafa tiros. Olheiros e fogueteiros dão o alarme.</li></ul>`,

    bairros: () => `<h2>Morro do Mirante, Vila da Roça e Alto da Serra</h2>
        <h3>Morro do Mirante — ${Standing.territories[1].name} (${Standing.territories[1].sigla})</h3>
        <p>A favela da facção <b>rival</b>, ao sul da cidade, entre a Serra do Sul e o mar: casas de alvenaria coloridas, de 2 a 6 andares, empilhadas na encosta, e lajes que viram bar. Entra pela <b>Av. da Orla do Mirante</b>, pela <b>Estrada do Mirante</b> (as duas saem da ponta sul da cidade) ou pela Rodovia do Sul.</p>
        <ul><li>Para quem é do C.V é <b>território inimigo</b>: o tráfico de lá atira à vista. A polícia também não sobe.</li>
        <li><b>Guerra</b>: bonde do C.V e bonde do C.P.C que se cruzam trocam tiro. Derrubar um traficante do C.P.C <b>sobe a sua moral com o tráfico</b> do Morro.</li>
        <li><b>A noite do Mirante</b> (22h–5h, toda noite): festa na quadra do alto, com DJ, playboy da cidade, turista e carrão na porta. <b>Na festa</b> (perto do palco), o C.P.C deixa o visitante em paz — se você não estiver procurado nem tiver provocado a facção. Saiu da festa, voltou a ser inimigo. O som abafa tiros, como no baile.</li></ul>
        <h3>Vila da Roça</h3>
        <p>A oeste, entre a Serra do Meio e a Rodovia dos Lagos, em volta do lago: gente simples e vida devagar. Na <b>Estrada da Roça</b> fica a vilinha (largo da capela, <b>venda</b> e <b>boteco</b>, campinho de várzea). Pelo campo, <b>sítios</b> com casinha caiada, varanda, galinheiro, chiqueiro, curral, horta e poço, milharais com espantalho e pastos com <b>vaca, cavalo, porco, cabra e galinha</b> (os bichos se espantam se você chegar correndo). Tudo é mais barato e a polícia quase não aparece.</p>
        <h3>Alto da Serra</h3>
        <p>O planalto a noroeste, entre a Serra do Norte e a do Oeste, de frente para o mar: o bairro dos ricos, frio e calmo. Estradas estreitas e sinuosas cheias de araucárias, a <b>Vila do Alto</b> (largo de pedra com chafariz e chalés: fondue, chocolate, boutique, café e bar), <b>mansões muradas</b> com piscina e chalés na mata. Tudo custa caro e passa muito carrão na estrada.</p>`,

    shops: () => `<h2>Lojas, armas e itens</h2>
        <ul><li>Entre nas lojas <b>andando pela porta</b> (só no horário e sem procurado). <kbd>E</kbd> perto do atendente abre o cardápio.</li>
        <li>Comida e bebida curam na hora; marmita e água vão para a mochila. Kit médico (<kbd>M</kbd>) cura 55.</li>
        <li>Armas: loja de armas da cidade (legal) ou boca de fumo (barata, estoque pequeno). Munição e colete também.</li>
        <li><b>Mochila</b> (<kbd>I</kbd>): grade de espaços; armas compridas ocupam mais. Joias valem dinheiro na boca.</li>
        <li>O <b>Armeiro</b> fabrica armas caseiras, recarrega munição e importa <b>silenciador</b> e <b>pente estendido</b> para as suas armas.</li></ul>
        <h3>Armas especiais</h3><ul>
        <li><b>Pistola com silenciador</b> (<kbd>2</kbd> duas vezes; loja de armas e boca): o tiro é um "tuc" abafado — só quem está muito perto e vê percebe; a polícia de longe não ouve. Usa a munição de pistola.</li>
        <li><b>RPG</b> (<kbd>=</kbd>; só na boca de fumo): foguete livre, um por vez (recarrega sozinho). Explode carro, viatura e quem estiver perto — e <b>derruba o helicóptero com um acerto</b>: mire nele (a mira assistida pega quem voa) que o foguete sobe até lá e explode ao passar perto. Perto demais (menos de 4 m) a ogiva não arma.</li>
        <li><b>Lança-foguetes</b> (<kbd>=</kbd> de novo): foguete <b>teleguiado</b>. Com ele na mão, o alvo à frente fica marcado com um <b>anel vermelho</b> (bipe de trava) — o helicóptero primeiro, depois viaturas e carros — e o foguete faz a curva atrás dele. Um acerto derruba o helicóptero. 4 foguetes por recarga.</li>
        <li><b>Minigun</b> (<kbd>=</kbd> de novo): segure o gatilho — os canos <b>giram</b> por meio segundo e ela cospe 20 balas por segundo. Pesada: com ela (e com os lança-foguetes) na mão você anda e corre um pouco mais devagar.</li>
        <li>Foguetes e a cinta da minigun: na boca de fumo. Explosão perto de você também machuca você.</li></ul>`,

    vehicles: () => `<h2>Veículos</h2>
        <ul><li><kbd>F</kbd> entra/rouba (tira o motorista). Carro estacionado está <b>trancado</b>: <kbd>F</kbd> quebra o vidro (alarme) ou <kbd>G</kbd> arromba na manha (mini-game).</li>
        <li>Carro trancado roubado pede <b>ligação direta</b>: alguns segundos parado, exposto. A habilidade <b>Mecânica</b> (Desmanche) encurta.</li>
        <li>Batidas amassam; muito dano faz fumaça, fogo e explosão. Gasolina acaba: <b>pare ao lado de uma bomba</b> do posto, aperte <kbd>E</kbd> quando o frentista chegar e diga quanto quer. Arrancar sem pagar é furto. Sem frentista (teve tiro, ele fugiu), <b>segure <kbd>E</kbd></b>: autosserviço. Bala, fogo, explosivo ou batida forte numa bomba <b>explode o posto inteiro</b>.</li>
        <li>Barcos e jet skis na marina e na orla; <b>helicóptero</b> nos helipontos (Espaço sobe, Shift desce, Q/E gira, <kbd>F</kbd> no ar = pular). Mototáxi nos pontos de mototáxi (marcados no mapa). <b>Aviões</b> no aeroporto (página própria).</li>
        <li>No <b>desmanche</b> (Desmanche): <kbd>E</kbd> dentro do carro desmancha por dinheiro; a <b>oficina</b> (<kbd>O</kbd>) faz funilaria, motor, blindagem e fundo falso.</li></ul>`,

    airport: () => `<h2>Aeroporto, aviões e paraquedas</h2>
        <p>O <b>Aeroporto das Fazendas</b> fica na planície a oeste do Colosso (✈️ no mapa), entre a Estrada do Engenho e a Rodovia da Lagoa: pista <b>09/27</b> de 410 m, taxiway, pátio com três aviões, terminal, hangar, torre de controle e biruta. À noite a pista acende. Entra-se pelo estacionamento (Estrada das Fazendas); o <b>portão de embarque</b> é à direita do terminal.</p>
        <h3>O balcão (porta do terminal, <kbd>E</kbd>)</h3><ul>
        <li><b>Salto de paraquedas</b> (aeroclube): o teco-teco te leva a 650 m — pouse no alvo laranja ao lado da pista: a menos de 5 m, R$ 500; 15 m, R$ 200; 40 m, R$ 60.</li>
        <li><b>Paraquedas</b> (também na loja de armas). <b>Aluguel</b>: teco-teco, bimotor ou jatinho (compra grande no comércio legal: dinheiro limpo).</li>
        <li>Decolar sem alugar é <b>roubo de avião</b>: a torre avisa e a polícia vem com 2 estrelas.</li></ul>
        <h3>Os aviões</h3><table>
        <tr><th>Modelo</th><th>Decola a</th><th>Máxima</th><th>Jeito</th></tr>
        <tr><td><b>Teco-teco</b> (asa alta)</td><td>~80 km/h</td><td>~160 km/h</td><td>dócil, decola curto, estola cedo — o melhor para aprender</td></tr>
        <tr><td><b>Bimotor</b></td><td>~100 km/h</td><td>~220 km/h</td><td>dois motores, sobe mais</td></tr>
        <tr><td><b>Jatinho</b></td><td>~120 km/h</td><td>~300 km/h</td><td>o mais rápido; usa quase a pista toda</td></tr></table>
        <h3>Pilotar</h3><ul>
        <li><kbd>W</kbd>/<kbd>S</kbd> acelerador (sobe e desce aos poucos) · <kbd>A</kbd>/<kbd>D</kbd> inclina e faz a curva (no chão: taxia) · <kbd>Espaço</kbd> puxa o nariz · <kbd>Shift</kbd> empurra · <kbd>Q</kbd>/<kbd>E</kbd> leme.</li>
        <li><b>Decolar</b>: acelere na pista e, passando da velocidade de decolagem, puxe (<kbd>Espaço</kbd>).</li>
        <li><b>Estol</b>: devagar demais, a asa perde a sustentação — o nariz cai e ele afunda. Empurre o nariz e acelere.</li>
        <li><b>Pousar</b>: alinhe com a pista, tire potência e desça com <kbd>Shift</kbd> leve; perto do chão o avião nivela sozinho (efeito solo) — toque devagar, sem inclinar. No chão, <kbd>S</kbd> com o motor em marcha lenta freia. Dá para pousar na grama e em estrada também.</li>
        <li>Rápido demais no chão, de bico, inclinado ou batendo em prédio ou morro: <b>explode</b>. Na água ele afunda (você sai nadando). Perto da borda do mapa o avião faz a volta sozinho.</li></ul>
        <h3>Paraquedas</h3><ul>
        <li>Com o paraquedas na mochila, <kbd>F</kbd> no ar (avião ou helicóptero, acima de ~25 m) é <b>saltar</b>. Sem ele, é a queda (só a água salva).</li>
        <li><b>Queda livre</b>: até ~180 km/h; <kbd>W</kbd> mergulha para a frente, <kbd>A</kbd>/<kbd>D</kbd> giram. Abaixo de 250 m o aviso pisca.</li>
        <li><kbd>Espaço</kbd> <b>abre</b>. No velame: <kbd>A</kbd>/<kbd>D</kbd> curva, <kbd>W</kbd> acelera, <kbd>S</kbd> freia — <b>freie antes de tocar o chão</b> para o pouso macio. Cada salto gasta um paraquedas.</li></ul>`,

    home: () => `<h2>Casa, imóveis e save</h2>
        <ul><li>A safe house da favela é sua desde o começo: <b>cama</b> (dormir e salvar), <b>baú</b>, <b>cofre</b> e <b>geladeira</b>.</li>
        <li><b>Imóveis</b> à venda pela cidade (marcados no mapa): na favela com sujo, fora dela só com limpo. Dá para visitar, comprar, reformar, mudar a safe house e vender.</li>
        <li>Na compra: <b>sem móveis</b> (15% mais barato — só piso e paredes; cama, geladeira, cofre, baú e notebook você compra no modo decoração) ou <b>porteira fechada</b> (15% mais caro — tudo mobiliado, geladeira abastecida e kit médico no baú). Dá para mobiliar depois pela ficha do imóvel, pagando a diferença.</li>
        <li><b>Decorar</b>: dentro da safe house ou de um imóvel seu, <kbd>B</kbd> abre os móveis. Clique para colocar, <kbd>R</kbd> gira, clique num móvel para mudá-lo de lugar (de graça), botão direito num móvel o retira (metade do preço de volta); <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> movem a câmera. Cama, geladeira, cofre, baú e notebook comprados funcionam como os da casa. Os móveis são salvos junto com o save; vender o imóvel paga metade do que eles custaram.</li>
        <li><b>Save</b>: 3 espaços. Salve no menu (<kbd>ESC</kbd> → 💾 Salvar, sem procurado) ou dormindo (no espaço do jogo atual) — não há save automático. "Carregar jogo" no menu inicial escolhe o espaço.</li></ul>`,

    goals: () => `<h2>Metas de carreira</h2>
        <p>O painel embaixo da tela mostra a próxima meta de cada trilha — <b>Patrimônio</b>, <b>Carreiras</b>, <b>Morro</b>, <b>Lavagem</b>, <b>Imóveis</b> e <b>Fuga</b> — com barra de progresso. Cada meta batida paga na hora (dinheiro e, nas maiores, kits médicos) e libera a próxima.</p>
        <h3>Desafios do dia</h3>
        <p>Todo dia (o do calendário, não o do jogo) saem <b>3 desafios</b> curtos — furtar, dirigir, despistar a polícia, cumprir um serviço… Só saem os que você consegue fazer hoje, e os alvos e prêmios sobem com o seu nível.</p>
        <ul><li>Cada desafio paga na hora: dinheiro sujo e XP. Os <b>três no mesmo dia</b> pagam o <b>bônus do dia</b> (dinheiro, 1 kit médico e XP).</li>
        <li><b>Sequência</b>: jogar em dias seguidos soma +10% nos prêmios por dia (até +100%) e paga um bônus de chegada. Pulou um dia, volta ao dia 1.</li>
        <li>O cartão aparece à esquerda quando um desafio anda; a lista inteira fica em <b>STATUS › Desafios do dia</b>, e os números da sua carreira em <b>STATUS › Sua história</b>.</li></ul>
        <h3>Direção arriscada</h3>
        <p>Acima de 70 km/h, passar <b>raspando</b> por um veículo em movimento (menos de 1 m entre as laterais, sem encostar) dá XP e soma uma sequência por 5 s. Bater zera. Em corrida, cada raspada devolve 8% do nitro.</p>
        <div class="gd-tip">Nível novo, missão cumprida, fuga, conquista e meta aparecem numa <b>faixa</b> no meio da tela; o dinheiro que entra ou sai sobe de cima do personagem. Borrão de velocidade, impacto, tela sem cor com a vida baixa e as luzes da polícia nas bordas desligam em <b>Ajustes › Efeitos de tela</b>.</div>`,

    empire: () => `<h2>Soldados, galpões e lavagem</h2>
        <p>Na aba <b>IMPÉRIO</b> o trabalho manual vira gestão:</p>
        <ul><li><b>Galpões</b> (cada um abriga 4 soldados) e <b>soldados</b> (recrutamento + salário diário). Aloque cada soldado num distrito: todo dia ele faz roubos passivos — distritos ricos rendem mais. Soldado pode ser <b>preso</b> (menos com delegado aliado).</li>
        <li>O lucro cai no <b>cofre do galpão</b>, como dinheiro sujo. Ele só vira dinheiro na mão quando você o <b>recolhe</b> (na favela ou em casa).</li>
        <li><b>Rotas de lavagem</b>: postos, restaurantes e boates de fachada comprados no distrito onde você está lavam o cofre todo dia, direto para dinheiro <b>limpo</b> (com perda e um pouco de Receita).</li>
        <li>Salário sem pagar = soldado larga o bonde. Facções inimigas emboscam as rotas.</li></ul>`,

    influence: () => `<h2>Malha de influência</h2>
        <p>Os "corações" aqui são puramente transacionais:</p>
        <ul><li><b>Delegados</b> de cada distrito: dê presentes de luxo (charutos, uísque, relógio) — <b>1 por dia</b>, entregue <b>no próprio distrito</b>. Com 10 ❤ as viaturas dali têm <b>metade do alcance de visão</b> e as estrelas sobem na metade da velocidade. Sem presente há 3 dias, ele esfria.</li>
        <li><b>Fornecedor do Porto</b>: não aceita presente, só serviço — <b>contratos de assassinato</b> e <b>sabotagens</b> de carregamentos rivais. Com 10 ❤, armas 40% mais baratas.</li>
        <li><b>Família Moretti</b> (rival) e <b>Milícia</b>: com relação −4 ou pior, mandam emboscadas nas suas rotas. Destruir os galpões deles piora a relação; tributo melhora. Vender armas à milícia agrada a ela e irrita o tráfico.</li>
        <li><b>Vereadores</b>: extorquidos com arma na mão, pagam e contam para o domínio do distrito.</li></ul>`,

    dominion: () => `<h2>Domínio e estações</h2>
        <h3>Domínio da cidade</h3><p>Cada distrito tem 3 <b>coleções</b> (aba IMPÉRIO): <b>LAVAGEM</b> (fachadas de luxo + imóveis de alto padrão no distrito), <b>INFLUÊNCIA</b> (vereadores extorquidos) e <b>FORÇA</b> (galpões rivais destruídos). Na favela: 3 fachadas do C.V, comunidade em 70+ e Gerente de Frente.</p>
        <ul><li>Lavagem completa: soldados rendem +25% ali. Influência: polícia vê 15% menos. Força: sem emboscadas.</li><li>As três: <b>distrito dominado</b> (mais bônus). Todos: <b>dono da cidade</b>.</li></ul>
        <h3>Estações do crime</h3><p>Eventos globais em ciclo, com aviso 2 dias antes — prepare-se:</p>
        <ul><li><b>Calmaria</b> (14 dias): normal.</li><li><b>Carnaval</b> (14): furtos rendem mais, polícia distraída, bancas do bicho faturam o dobro.</li>
        <li><b>Eleições</b> (28): presentes valem o dobro na influência, extorsão rende mais, a lavagem aperta.</li>
        <li><b>Intervenção Federal</b> (14): armas 3× mais caras, milícia some, polícia vê mais longe, soldados rendem a metade — hora do colarinho branco (golpes +50%).</li></ul>`,

    pool: () => `<h2>Sinuca no bar</h2>
        <p>Todo <b>bar</b> tem uma mesa de sinuca. Chegue perto dela e aperte <kbd>E</kbd>. Durante a partida o resto do mundo para.</p>
        <h3>Apostas e adversários</h3>
        <table><tr><th>Adversário</th><th>Aposta</th><th>Como joga</th></tr>
        ${Pool.STAKES.map((o, i) => `<tr><td>${o.emo} ${o.name}</td><td>${brl(o.bet)}</td><td>${['erra bastante', 'acerta as fáceis', 'simula a jogada e pensa na branca', 'precisão de profissional', 'quase não erra, joga posição'][i]}</td></tr>`).join('')}</table>
        <p>A aposta sai do dinheiro vivo (sujo). Ganhando, você leva o <b>dobro</b>.</p>
        <h3>Regras (bola 8)</h3>
        <ul><li>Quem encaçapa primeiro (depois da saída) fica com o grupo: <b>lisas 1–7</b> ou <b>listradas 9–15</b>.</li>
        <li>Encaçapou uma bola sua: joga de novo. Limpou o grupo: a próxima é a <b>8</b>.</li>
        <li><b>Falta</b>: branca na caçapa, não tocar em nada ou tocar primeiro bola que não é sua. O adversário ganha <b>bola na mão</b> (põe a branca onde quiser).</li>
        <li>Encaçapar a 8 antes de limpar o grupo, ou junto com uma falta, é <b>derrota</b>.</li></ul>
        <h3>Controles</h3>
        <ul><li><b>Mirar</b>: aponte no pano (mouse) ou arraste o dedo. <kbd>←</kbd> <kbd>→</kbd> e a roda do mouse fazem o ajuste fino.</li>
        <li><b>Força</b>: arraste a barra da direita e solte. No PC, também dá para segurar o botão do mouse e puxar para trás, ou segurar <kbd>ESPAÇO</kbd> e soltar.</li>
        <li>A linha de mira mostra onde a branca bate. A linha fica <b style="color:#fb7185">vermelha</b> se a bola atingida não for sua.</li></ul>
        <div class="gd-tip">Com bola na mão, arraste a branca para uma posição de tacada fácil antes de mirar.</div>`,
    truco: () => `<h2>Truco no bar</h2>
        <p>Todo <b>bar</b> tem uma mesa de truco (a de madeira, com quatro cadeiras). Chegue perto e aperte <kbd>E</kbd>. Dá para jogar <b>sozinho (1 × 1)</b> ou <b>em dupla (2 × 2)</b>, com um parceiro da casa. Durante a partida o resto do mundo para.</p>
        <h3>Apostas e adversários</h3>
        <table><tr><th>Mesa</th><th>Aposta</th><th>Como joga</th></tr>
        ${Truco.STAKES.map((o, i) => `<tr><td>${o.emo} ${o.name}</td><td>${brl(o.bet)}</td><td>${['pede truco com qualquer coisa', 'grita alto, corre fácil', 'conta as cartas, não cai em blefe bobo', 'lê a mesa e blefa na hora certa', 'calcula tudo e lembra dos seus blefes'][i]}</td></tr>`).join('')}</table>
        <p>A aposta sai do dinheiro vivo. Ganhando o jogo (12 pontos), você leva o <b>dobro</b>.</p>
        <h3>Regras (truco paulista)</h3>
        <ul><li>Baralho de 40 cartas, força <b>4 5 6 7 Q J K A 2 3</b>. A <b>vira</b> define a manilha (a carta seguinte), que ganha de todas: ♣ <b>zap</b> &gt; ♥ copas &gt; ♠ espadilha &gt; ♦ pica-fumo.</li>
        <li>Três cartas para cada um; a mão é melhor de três rodadas e vale 1 ponto. Empate ("cangou"): vale quem fez a primeira, ou quem desempatar depois.</li>
        <li><b>Truco</b> pede 3 pontos: o outro lado aceita, <b>corre</b> (quem pediu leva o que valia) ou aumenta para <b>seis</b>, <b>nove</b> e <b>doze</b>. A mesma dupla não aumenta duas vezes seguidas.</li>
        <li>Da 2ª rodada em diante, dá para jogar a carta <b>encoberta</b> (virada para baixo, não vale nada).</li>
        <li><b>Mão de onze</b>: quem chega a 11 vê as cartas do parceiro e decide se joga (vale 3) ou corre (o outro leva 1). <b>Mão de ferro</b> (11 × 11): todo mundo joga às cegas.</li></ul>
        <h3>Controles</h3>
        <ul><li>Clique na carta (ou <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>) para jogar · botão direito joga encoberta · <kbd>T</kbd> truco / aumentar · <kbd>A</kbd> aceitar · <kbd>C</kbd> correr · <kbd>X</kbd> encobrir · <kbd>ESC</kbd> desistir.</li>
        <li>Controle: ← → escolhem a carta, A joga ou aceita, Y truco, X encobre, B corre.</li></ul>
        <div class="gd-tip">Em dupla, quando pedem truco para vocês, olhe a cara do seu parceiro: ele avisa se está forte ou fraco. Os melhores adversários lembram dos seus blefes — não peça truco toda mão.</div>`,
    banks: () => `<h2>Bancos</h2>
        <p>A cidade tem <b>3 sedes</b> (no Distrito Financeiro) e <b>7 agências</b>, de três marcas (marcadores coloridos na porta; lista na aba IMPÉRIO, com botão para marcar no mapa):</p>
        <ul><li><b style="color:#ec7000">Banco Inaú</b> — tecnologia: o melhor alvo do cibercrime (transferências rendem mais).</li>
        <li><b style="color:#cc092f">Banco Brascor</b> — varejo: muito dinheiro vivo nos caixas, alvo da força bruta.</li>
        <li><b style="color:#f6c700">Banco Nacional</b> — estatal: PM na porta, a polícia chega mais rápido e o suborno é caro.</li></ul>
        <h3>Agência (roubo rápido — Ladrão Arrombador+)</h3><ul><li>Entre no expediente (10h–16h), estoure os <b>caixas eletrônicos</b> e o <b>cofre de caixa</b> (E). O alarme dispara e a polícia chega em segundos.</li>
        <li>Ao sair: 3–4 estrelas e <b>3 minutos</b> para se afastar antes de a rua ser isolada.</li></ul>
        <h3>Sede (Especialista em Cofres)</h3><ul><li><b>Planta baixa</b> (mercado negro, só na favela): sem ela você não acha o cofre.</li>
        <li><b>Cortar a energia</b> na caixa de força do quarteirão (mini-game): desliga câmeras e laser e deixa entrar à noite. Vale até a meia-noite.</li>
        <li><b>Subornar os vigilantes</b> (na Nacional, também a PM): a perfuração não aciona o alarme e a polícia demora mais. Vale só hoje.</li>
        <li>Perfure o <b>cofre</b> parado no local — rende centenas de milhares.</li></ul>
        <h3>Negociação de reféns</h3><p>Se a polícia chega com você lá dentro, ela cerca o prédio e abre negociação: <b>Lábia</b> (pedir tempo) ou <b>Intimidar</b> (com arma). Cada acerto dá uma trégua para terminar e sair; três falhas e o BOPE invade (preso). Sair cercado, sem trégua, é ser preso na porta.</p>
        <h3>Dinheiro marcado</h3><p>O que sai do banco são cédulas com série rastreada: <b>pesam</b> (você fica lento), não vão para a mochila e somem se você for preso. Guarde no <b>cofre do galpão</b> (precisa de galpão) para as fachadas lavarem.</p>
        <h3>Cibercrime (Estelionato Golpista+)</h3><p>Plugue o <b>pendrive</b> no terminal do gerente de uma agência (porta no firewall da marca por 3 dias) e faça a <b>transferência via laranjas</b> de casa ou da favela: confirme as contas certas antes do firewall fechar.</p>
        <h3>Conta e COAF</h3><p>Fale com o caixa: depositar <b>limpo</b> guarda os lucros com juros e nada se perde. Depositar <b>sujo</b> em conta de fachada enche o <b>Alerta do COAF</b> — cheio, bloqueiam a conta e levam metade.</p>`,

    level: () => `<h2>Nível e habilidades</h2>
        <p>Além das carreiras, o <b>personagem</b> tem um nível próprio (aba CARREIRAS › <b>HABILIDADES</b>). Todo XP conta: trabalhos, missões do morro, metas, conquistas, furtos, carros roubados e fugas da polícia (fugir de muitas estrelas vale muito).</p>
        <ul><li>O nível <b>não tem teto</b>, mas cada nível pede mais XP que o anterior (o nível 100 pede ~780 mil XP). <b>1 ponto por nível</b>.</li>
        <li>A árvore tem <b>6 ramos</b> — Físico, Combate, Sombra, Volante, Negócios e Malandragem — com 4 camadas. Cada camada pede um nível mínimo (1, 5, 12, 20) e uma habilidade anterior do ramo; camadas altas custam mais pontos por grau.</li>
        <li>As habilidades mudam o jogo de verdade: vida máxima, dano, recarga, dispersão, chance de furto, visão da polícia, tempo para despistar, aderência e velocidade do carro, preços, perda na lavagem, rendas diárias, multas, conta do hospital, pagamento e XP.</li>
        <li><b>Prestígio</b> (nível 25+): graus infinitos que somam pagamento e XP — sempre há onde gastar pontos.</li></ul>`,

    notoriety: () => `<h2>Notoriedade (dificuldade)</h2>
        <p>Quanto mais alto o seu nível, mais a cidade te conhece: <b>Desconhecido → Conhecido na área → Nome na rua → Procurado na cidade → Inimigo público → Lenda do crime → Mito</b>.</p>
        <ul><li>A polícia <b>enxerga mais longe</b> e <b>demora mais para esquecer</b> você (até +60%). As habilidades do ramo Sombra e Volante compensam.</li>
        <li>Em troca, <b>todo trabalho paga mais</b> (+1,5% por nível, sem teto). O jogo fica mais difícil e mais lucrativo para sempre.</li>
        <li>As patentes das carreiras pedem bem mais XP do que no começo do jogo e, depois da última, vem a <b>maestria</b>: níveis infinitos, cada um 25% mais caro, +3% de pagamento naquela carreira.</li></ul>`,

    achievements: () => `<h2>Conquistas e platina</h2>
        <p>Na aba CARREIRAS › <b>CONQUISTAS</b> ficam dezenas de objetivos de longo prazo, com barra de progresso: furtos, fugas de 5 estrelas, patentes e maestria 10 em cada carreira, 50 trabalhos por carreira, carros desmanchados, grandes assaltos, armas vendidas, golpes, desfiles, patrimônio de R$ 10 milhões, nível 100, árvore completa e Prestígio 10.</p>
        <p>Cada conquista dá XP de personagem. A <b>PLATINA</b> só vem quando <b>todas</b> estiverem completas — é para levar muito tempo.</p>`,

    street: () => `<h2>A rua: acontecimentos</h2>
        <h3>Conversas</h3><p>Você só lê o que <b>ouviria</b> dali: conversa de perto aparece inteira, um pouco mais longe só em pedaços ("…tá caro… …semana…"), do outro lado da rua nada — já um grito se ouve de longe, e um cochicho só colado. Dentro do carro, o vidro corta o som. As rodinhas de pedestres conversam de verdade (um puxa o assunto, o outro responde). De vez em quando alguém que passa <b>fala com você</b>: responda com <kbd>↑</kbd> <b>concordar</b>, <kbd>↓</kbd> <b>discordar</b>, <kbd>←</kbd> <b>apreciar</b> ou <kbd>→</kbd> <b>depreciar</b> (no controle, o direcional; no celular, a cruz de botões — e lá você também <b>puxa assunto</b>: toque na pessoa › CONVERSAR). Bom papo rende um sorriso, às vezes uma dica ou uns trocados; depreciar — ou discordar de quem veio provocar — faz o esquentado partir pra briga e o medroso fugir (com arma de fogo na mão, ninguém encara).</p>
        <p><b>Na favela e na periferia</b> a rua é mais dura: mais gente revida, muito mais gente anda armada (faca, taco, revólver) e alguns são <b>hostis</b> — principalmente à noite. O hostil vem até você, encara e intimida dizendo o que carrega (a faca, o taco, o ferro na cintura): concordar ou mostrar respeito acalma; discordar, debochar ou ignorar e ele parte pra cima já de arma na mão. Com uma arma de fogo na sua mão, quem só tem faca ou taco costuma recuar.</p>
        <p>Andando a pé, de vez em quando acontece alguma coisa perto de você (um acontecimento por vez):</p>
        <ul><li><b>Briga</b>: dois pedestres saem no braço — <kbd>E</kbd> separa (o bairro lembra).</li>
        <li><b>Pivete</b>: arrancou a bolsa de alguém — pegue ele e devolva (<kbd>E</kbd>, gorjeta) ou fique com ela.</li>
        <li><b>Aviãozinho</b>: um desconhecido oferece um pacote (<kbd>E</kbd>) para entregar no ponto marcado, com <b>prazo</b> — paga em dinheiro sujo; com a polícia atrás, o cliente não aparece.</li>
        <li><b>Turista</b>: pede uma foto — <kbd>E</kbd> tira (gorjeta) e, enquanto ele posa, <kbd>C</kbd> furta a carteira. De arma na mão, <kbd>E</kbd> assalta (crime pesado).</li>
        <li><b>Carro enguiçado</b>: o motorista pede ajuda — <kbd>E</kbd> mexe no motor (a habilidade <b>Mecânica</b> do Desmanche ajuda a pegar); gorjeta se der certo.</li>
        <li><b>Ambulante</b>, <b>roda de samba</b> (fim de semana à noite) e <b>pregação</b> (domingo de manhã) completam a rua.</li></ul>
        <h3>A rua com vida própria</h3><ul>
        <li><b>Gente em volta de você</b>: os pedestres andam no seu raio — quem fica para trás reaparece perto, fora da tela ou chegando ao fundo — e de dia há sempre pelo menos uns <b>10 na tela</b>. O <b>horário</b> muda tudo: o rush (7–9h e 17–19h) e o almoço enchem, a madrugada esvazia; no <b>fim de semana</b> não tem rush, mas a noite de sexta e de sábado lota. Com <b>sol</b> a praia enche, e no fim de semana fica <b>lotada</b>. <b>Chuva</b>: a rua esvazia (quem fica se abriga) e o <b>trânsito engarrafa</b> — todo mundo foi de carro.</li>
        <li><b>Esbarrão</b>: dois pedestres se trombam — pedem desculpa, batem boca ou, se um for de briga (ou estiver bêbado), saem no braço. Você correndo também tromba: o pedestre reclama e às vezes cai.</li>
        <li><b>Roda</b>: toda briga junta gente em volta — uns gritam "porrada!", outros filmam com o celular, outros pedem para parar — e às vezes um da roda entra na briga. A polícia chegando desfaz a roda.</li>
        <li><b>Correria</b>: no pânico, quem foge derruba quem está parado no caminho (o pânico contagia menos que antes: a rua é mais calma).</li>
        <li><b>Calçada e faixa</b>: pedestre anda na calçada e atravessa na <b>faixa</b>, esperando o sinal (correndo também); na estrada fora da cidade, só atravessa.</li>
        <li><b>Parados à toa</b>: gente <b>sentada nos bancos</b> das praças e parques, <b>esperando no ponto</b> (e embarcando quando o ônibus para), <b>rodinhas de conversa</b> na calçada e, na praia, de roupa de banho deitado na areia.</li>
        <li><b>Mendigos</b>: no centro, no comércio e na periferia, sentados na calçada (deitados de noite) — <kbd>E</kbd> dá uma moeda (o bairro lembra).</li>
        <li><b>Figuras</b>: o <b>bêbado</b> (mais à noite: anda torto, puxa assunto, briga à toa, dorme na calçada); alguém que começa a <b>dançar</b> no meio da rua e puxa outros; quem <b>desmaia</b> (junta gente, um ajoelha para ajudar); e o <b>dinheiro voando</b> — as notas espalham e todo mundo corre para pegar (você também).</li></ul>
        <div class="gd-tip">Cada pedestre tem o seu jeito de andar (mexendo no celular, idoso devagar, gingando) e, parado, olha em volta, olha o relógio, se alonga — você também, se ficar parado um tempo.</div>`,

    careers: () => `<h2>Como as carreiras funcionam</h2>
        <p>Além do tráfico, você pode seguir <b>cinco carreiras</b> ao mesmo tempo. Cada uma tem:</p>
        <ul><li><b>Patentes</b> por XP — a patente libera trabalhos novos e a gestão. Depois da última patente vem a <b>maestria</b> (infinita, +3% de pagamento por nível).</li>
        <li><b>Duas habilidades</b> (0 a 5): 1 ponto a cada ${Careers.XP_PER_POINT} XP; elas mudam o jogo de verdade (tempo de ligação direta, aderência do carro, barulho dos passos, chance do golpe…).</li>
        <li><b>Trabalhos</b>: um por vez (e não junto com a missão do morro). O alvo aparece <b>marcado no mapa</b> (blip vermelho no minimapa) e com um <b>marcador brilhante</b> no chão; o andamento fica no painel do canto superior esquerdo. Falhar (prazo, prisão, morte, abandono) não dá XP e deixa os contatos quietos uns segundos.</li>
        <li><b>Bônus do trabalho</b>: cada trabalho sorteia uma condição extra — <b>sem estrelas</b>, <b>sem matar ninguém</b>, <b>sem disparar</b> ou <b>sem ninguém te identificar</b>. Cumprida até o fim, paga <b>+35%</b> e dá +25% de XP (o painel mostra ★ enquanto vale, ✗ quando perdeu).</li>
        <li><b>Gestão</b> nas patentes altas: negócios que rendem por dia — e riscos que também rodam por dia (Receita, arrego, rival, sequestro, rastreio).</li></ul>
        <div class="gd-tip">As carreiras se ajudam: o <b>fundo falso</b> do Desmanche esconde o dinheiro da rota do Bicho; a <b>escola de samba</b> do Bicho segura a Receita do Desmanche e das fachadas; o <b>silenciador</b> do Armeiro deixa qualquer trabalho mais discreto.</div>`,

    radio: () => `<h2>Rádio, músicas e sons</h2>
        <p>Todo carro tem <b>rádio</b> (moto, bicicleta e barco não). <kbd>R</kbd> troca a estação — no controle <kbd>←</kbd>/<kbd>→</kbd>, no celular <b>☰ › RÁDIO</b> — passando pelo desligado. Cada carro guarda a sua; o volume fica em Ajustes › Rádio do carro.</p>
        <p>Como uma rádio de verdade, cada estação <b>segue tocando</b> enquanto você ouve outra: sintonizar entra no meio da faixa que estiver no ar. A <b>Rádio Cidade</b> dá as notícias da cidade (inclusive o que você aprontou) por cima de uma bossa.</p>
        <div class="gd-tip">As músicas são de uso livre (<b>Creative Commons — Atribuição</b>): podem ser usadas no jogo desde que o autor seja creditado. No jogo elas foram convertidas para mono (64 kbps) e tiveram o volume igualado. O título de cada faixa abre a página original.</div>
        ${typeof Radio !== 'undefined' ? Radio.creditsHtml() : ''}
        <h3>Efeitos sonoros</h3>
        <p>Os sons do jogo são <b>gravações de verdade</b>: passos em cada chão (asfalto, grama, folhas, areia, terra, cascalho, lama, água, madeira, piso) e com cada calçado, tiros de cada arma com a cápsula quicando no chão, socos, batidas e vidro quebrando, o pneu cantando, a sirene (o lamento longe e o "yelp" quando a viatura cola), buzinas (cada carro com a sua — quatro tipos, a "fon-fon" dos antigos, duas de moto, caminhão, ônibus e a campainha da bicicleta), o burburinho (proporcional a quanta gente está em volta: rua vazia é silêncio, salão cheio é alto, e festa, bloco, baile e aglomeração ganham a gritaria animada), o mar (as ondas quebrando na areia e o mar aberto), as braçadas e o mergulho, os gritos de quem entra em pânico com tiro ou crime, o toque de mensagem do celular, os fogos de artifício (o "tum" do morteiro, o estouro, o crepitar das estrelas e o eco ao longe), a marcha lenta de carro, carro velho de escapamento furado, V8, caminhão e moto (o giro acelera a gravação), o motor de arranque, o "clec" do câmbio e a catraca do freio de mão.</p>
        <div class="gd-tip">Todas as gravações são de <b>domínio público (CC0)</b>: Joseph SARDIN — <b>BigSoundBank.com</b>; <b>qubodup</b>, <b>Ziph</b>, <b>rubberduck</b>, <b>StarNinjas</b>, <b>Nocturnal_Vanguard</b>, <b>pauliuw</b>, <b>WuxiaScrub</b> e <b>HaelDB</b> (OpenGameArt.org); <b>muted.io</b> (sirenes). No jogo elas foram recortadas, filtradas e niveladas; a lista completa está em <code>assets/sfx/CREDITOS.md</code>. Rotor de helicóptero, chuva e alarme continuam sintetizados.</div>`,
    tips: () => `<h2>Dicas</h2><ul>
        <li>Faça trabalhos de noite quando eles pedem (invasão, comércio): de dia eles nem aparecem.</li>
        <li>Guarde a arma para trabalhos de discrição: arma na mão chama atenção na fita e no chupa-cabra.</li>
        <li>Carro amassado vale menos no desmanche — dirija com calma depois do roubo (ou faça funilaria).</li>
        <li>Mantenha o rastreio do Estelionato baixo com VPN antes de golpes grandes: rastreio cheio em casa = batida.</li>
        <li>Sempre tenha dinheiro sujo para o arrego do bicho; sem ele, a polícia fecha suas bancas.</li>
        <li>Vender armas para a milícia paga muito, mas o tráfico cobra — contrate seguranças.</li></ul>`,
};

// "Como funciona" de cada carreira (além do que vem dos dados: patentes, skills e trabalhos).
GuideUI.CAREER_NOTES = {
    chop: `<h3>Como funciona</h3><ul>
        <li>O <b>desmanche</b> fica na entrada da favela (aparece marcado no mapa nos trabalhos). Pagamento = valor do modelo × <b>estado da lataria</b>: cada batida custa caro.</li>
        <li><b>Encomenda de luxo</b>: ao entrar no carro começa a contagem do <b>rastreador</b>. Zerou: 2 estrelas e a polícia recebe a posição do carro a cada poucos segundos. Na oficina, fique <b>parado</b> até a adulteração terminar (o bloqueador corta o sinal).</li>
        <li>Fora dos trabalhos: chegue dirigindo qualquer carro roubado e aperte <kbd>E</kbd> para <b>desmanchar</b> (dinheiro + 1 peça).</li>
        <li><b>Oficina</b> (aba <kbd>O</kbd> dentro do carro, no desmanche): funilaria (sujo), <b>motor preparado</b>, <b>blindagem</b> e <b>fundo falso</b> (gastam <b>peças</b>). Peça comprada sobe a <b>suspeita da Receita</b>; em 100% vem multa e fecham um desmanche seu.</li>
        <li><b>Desmanches próprios</b> (Mestre): renda diária + 2 peças por dia cada, e mais suspeita. "Maquiar a contabilidade" (limpo) baixa a suspeita.</li></ul>`,
    burglar: `<h3>Como funciona</h3><ul>
        <li><b>Fita</b>: fique perto da casa sem correr, sem arma e sem polícia por perto. O <b>disfarce</b> de companhia de luz deixa trabalhar com polícia olhando. Cada fita guardada rende +2 gavetas na próxima invasão.</li>
        <li><b>Barulho</b>: correr enche a barra e solta uma <b>onda sonora</b> que assusta pedestres e chama a polícia que estiver perto. Barulho cheio <b>arma o alarme</b>: fique parado para abafar antes que dispare (Eletrônica dá mais segundos).</li>
        <li><b>Peso</b>: eletrônicos e mercadoria pesam e deixam você mais lento até vender no <b>receptador</b> da favela (<kbd>E</kbd> lá). Joias vão para a mochila (venda na boca).</li>
        <li><b>Grande assalto</b>: (1) corte a energia na <b>caixa de força</b> (mini-game) — sem isso o laser dispara no meio do cofre (3 estrelas); (2) <b>suborne o vigia</b> na aba — sem isso ele aperta o pânico (2 estrelas); (3) fique no <b>cofre temporizado</b>; (4) <b>fuja</b> até a favela ou para longe, sem procurado, para receber.</li></ul>`,
    gunsmith: `<h3>Como funciona</h3><ul>
        <li>Toda morte de policial ou traficante vira uma <b>cena de tiroteio</b> por alguns minutos — é lá que a sucata rende mais. Polícia perto enquanto você mexe = <b>abordagem</b> (procurado).</li>
        <li><b>Bancada</b> (na favela ou em casa): receitas gastam sucata, cápsulas e dinheiro. Inteligência libera escopeta (2) e fuzil montado (4).</li>
        <li>Venda aos <b>vapores</b> (só na favela). Parte das armas pode <b>travar</b> na mão do comprador (Engenharia reduz): moral com o tráfico cai.</li>
        <li><b>Contratos</b> (Mercador): lote mínimo de R$ 3.000 em armas. C.V paga 40% a mais e dá moral; a <b>milícia</b> paga quase o dobro, mas o tráfico cobra (moral −12) e você vira <b>alvo de sequestro</b> (resgate de 25% do seu dinheiro) — <b>seguranças</b> reduzem muito a chance.</li>
        <li><b>Importados</b> (dinheiro limpo) para a arma que está na sua mão: <b>silenciador</b> (tiro quase não chama polícia) e <b>pente estendido</b> (+50%).</li></ul>`,
    scam: `<h3>Como funciona</h3><ul>
        <li><b>Dados</b> vêm do chupa-cabra (3–6 por instalação) e de celulares em furtos (<kbd>C</kbd>) em bairros ricos.</li>
        <li><b>Chupa-cabra</b>: a instalação para quando alguém olha (pedestre perto ou polícia); policial colado = flagrante. Depois de instalar, afaste-se e volte em ~40 s.</li>
        <li><b>Central de golpes</b> (em casa ou na favela): falso parente (seguro), falsa central do banco (médio), boleto/pix para empresas (alto). Cada golpe enche o <b>rastreio</b>; <b>VPN</b> esvazia; ele também cai sozinho com o tempo.</li>
        <li><b>Batida</b>: rastreio cheio estando na central = a polícia arromba a porta. Aperte <kbd>E</kbd> (ou toque) várias vezes para <b>destruir os HDs</b> antes do tempo: conseguiu = só perde os dados e sai com 1 estrela; não conseguiu = perde dados e 35% do sujo, com 3 estrelas.</li>
        <li><b>Operador de Botnet</b>: invasão corporativa → <b>dossiê</b> → chantagem paga em <b>limpo</b>; lavar para as facções = renda limpa diária com rastreio diário.</li></ul>`,
    bicho: `<h3>Como funciona</h3><ul>
        <li><b>Banca</b>: fique na banca durante o turno; polícia perto faz o <b>rapa</b> (leva metade). Depois leve o malote ao <b>QG do bicheiro</b> antes de fechar. A pé, pivetes tentam levar o malote — arma na mão ou <b>escolta</b> os espantam.</li>
        <li><b>Rota do recolhe</b>: 3 apontadores e o QG. Com muito dinheiro, <b>blitz</b> (1 estrela) — escolta e carro com <b>fundo falso</b> (Desmanche) ajudam.</li>
        <li><b>Banqueiro</b>: compre <b>pontos</b> por zona (renda diária) e pague o <b>arrego</b> diário (sai do sujo; sem dinheiro, a polícia fecha bancas). A <b>família rival</b> tem pontos em cada zona e toma os seus onde está presente.</li>
        <li><b>Guerra fria</b>: passe de apontador rival (tira 1 dela, dá 1 a você), polícia fecha bancas rivais numa zona, matador contratado ou <b>queima de arquivo</b> você mesmo (sem testemunha, sem polícia).</li>
        <li><b>Patrono</b>: a escola de samba dá <b>imunidade política</b> enquanto a <b>opinião pública</b> estiver em 40%+. Estrelas de procurado derrubam a opinião; doações e imprensa sobem. A cada 7 dias tem <b>desfile</b>: opinião 60%+ = patrocínio limpo; abaixo disso = escândalo.</li></ul>`,
};
