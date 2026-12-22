// ============================================================================
// Talk — o pedestre FALA COM O JOGADOR, e o jogador RESPONDE. Andando a pé, de vez em quando alguém que passa colado puxa assunto: para,
// vira para você e diz alguma coisa (um comentário, uma pergunta, um pedido, uma provocação, um elogio). Aparece a barra de resposta:
//     ↑ Concordar   ↓ Discordar   ← Apreciar   → Depreciar        (teclado: setas · controle: direcional · celular: toque)
// O jogador fala (balão dele) e o pedestre reage conforme o assunto, a resposta e o TEMPERAMENTO dele (Temper: quem revida):
//   • bom papo (concordar com quem tem razão, apreciar): sorri, agradece — às vezes dá uma dica do bairro ou uns trocados, e o bairro
//     lembra (WorldMemory.good, uma vez por pessoa);
//   • discordar: ele discute, dá de ombros ou vai embora resmungando;
//   • DEPRECIAR (e discordar de quem já veio provocando): o esquentado PARTE PRA BRIGA (FightState, na mão — ou com o que anda);
//     o medroso — ou qualquer um com você de arma de fogo na mão — FOGE.
//   Sem resposta (WINDOW s) ou se você se afasta (KEEP m), ele desiste ("Nem responde…") e segue o caminho.
// PERIFERIA (Temper): mais gente revida e anda armada (faca, taco, revólver), e parte dela é HOSTIL — vem até você de mais longe,
// encara e INTIMIDA dizendo o que carrega (a faca, o taco, o ferro na cintura); concordar ou apreciar acalma, discordar ou depreciar e ele parte pra cima JÁ
// ARMADO. Diante da sua arma de fogo, quem só tem faca ou taco quase sempre recua.
// Quando: a pé, na rua, sem estrela de procurado nem missão; um de cada vez, com um intervalo (COOL s) e no máximo uma vez por pessoa
// por dia. O balão segue o ouvido do jogador (Bubbles) — ele está colado em você, então se lê inteiro.
// ============================================================================

const Talk = {
    RANGE: 3.0,              // m: quem passa a essa distância pode puxar assunto
    HOSTILE_RANGE: 7,        // m: o hostil da periferia vem até você de mais longe
    KEEP: 6.5,               // m: afastou mais que isso, a conversa acaba
    WINDOW: 8,               // s para responder
    COOL: [16, 34],          // s entre uma abordagem e outra
    CHANCE: 0.5,             // chance de, havendo alguém perto, ele puxar assunto
    cur: null, _cool: 8, _scan: 0, _seen: new Map(),
    stats: { asked: 0, replies: {}, fights: 0, flees: 0, gifts: 0 },

    // ------------------------------------------------------------------ o que eles dizem para você
    // k: o assunto · tags (todas precisam bater: Dialogues.context + armado/temido/respeitado/esquentado)
    REMARKS: [
        // comentários (concordar = bom papo; discordar = ele discute)
        { k: 'opinion', t: 'Esse calor tá demais, né?', tags: ['dia'] },
        { k: 'opinion', t: 'Que chuva, hein? Vai alagar tudo.', tags: ['chuva'] },
        { k: 'opinion', t: 'Dia bonito pra uma praia, né não?', tags: ['sol'] },
        { k: 'opinion', t: 'Esse bairro tá ficando perigoso de noite.', tags: ['noite'] },
        { k: 'opinion', t: 'O Portuários vai ser campeão esse ano, pode anotar!' },
        { k: 'opinion', t: 'O preço da gasolina tá um absurdo, né?' },
        { k: 'opinion', t: 'Esses políticos não prestam, tudo farinha do mesmo saco.' },
        { k: 'opinion', t: 'Música boa era a de antigamente.' },
        { k: 'opinion', t: 'Esse prefeito só aparece em ano de eleição.' },
        { k: 'opinion', t: 'Esse ônibus atrasa todo santo dia.' },
        { k: 'opinion', t: 'O melhor pastel da cidade é o da feira de domingo.' },
        { k: 'opinion', t: 'Esse trânsito não anda, melhor ir a pé.', tags: ['centro'] },
        { k: 'opinion', t: 'A água tá uma delícia hoje!', tags: ['praia'] },
        { k: 'opinion', t: 'O baile de ontem tava bom demais!', tags: ['favela'] },
        { k: 'opinion', t: 'Aqui no morro a gente se ajuda, né?', tags: ['favela'] },
        { k: 'opinion', t: 'Celular hoje em dia custa um rim.' },
        { k: 'opinion', t: 'A novela das nove tá muito boa.' },
        { k: 'opinion', t: 'Cerveja tem que ser trincando de gelada.' },
        { k: 'opinion', t: 'Café sem açúcar é que é café de verdade.' },
        { k: 'opinion', t: 'O Rio Seco joga mais que o Portuários, todo mundo sabe.' },
        // do LUGAR (Dialogues.context; o assunto do lugar tem preferência — Talk.start)
        { k: 'opinion', t: 'Hoje o mar tá pra peixe, hein! Nem uma onda.', tags: ['praia'] },
        { k: 'opinion', t: 'Mate gelado com biscoito: melhor combinação da praia.', tags: ['praia'] },
        { k: 'opinion', t: 'Esse sol tá de rachar, passou protetor?', tags: ['praia', 'dia'] },
        { k: 'opinion', t: 'Areia quente assim queima até a alma!', tags: ['praia', 'sol'] },
        { k: 'opinion', t: 'Pôr do sol daqui da praia não tem igual.', tags: ['praia'] },
        { k: 'ask', t: 'Fica de olho nas minhas coisas enquanto eu dou um mergulho?', tags: ['praia'] },
        { k: 'ask', t: 'Sabe se a bandeira tá vermelha hoje?', tags: ['praia'] },
        { k: 'ask', t: 'Tem um real pra inteirar o coco?', tags: ['praia'] },
        { k: 'nice', t: 'Quer um pedaço de queijo coalho? Acabei de comprar.', tags: ['praia'] },
        { k: 'opinion', t: 'Essa praça é o melhor lugar do bairro.', tags: ['parque'] },
        { k: 'opinion', t: 'Dá gosto ver a criançada brincando aqui.', tags: ['parque'] },
        { k: 'ask', t: 'Você viu um cachorro caramelo passando? Escapou da coleira!', tags: ['parque'] },
        { k: 'nice', t: 'Senta aqui no banco, tem sombra pra dois.', tags: ['parque'] },
        { k: 'opinion', t: 'Essa trilha é linda, mas cansa, hein.', tags: ['mata'] },
        { k: 'ask', t: 'Falta muito pro mirante?', tags: ['mata'] },
        { k: 'opinion', t: 'O porto não para, dia e noite carregando navio.', tags: ['porto'] },
        { k: 'ask', t: 'Tão contratando lá no galpão, sabe?', tags: ['porto'] },
        { k: 'opinion', t: 'O turno da noite aqui é pesado, viu.', tags: ['porto', 'noite'] },
        { k: 'opinion', t: 'Cidade grande é isso: todo mundo correndo.', tags: ['centro'] },
        { k: 'ask', t: 'Sabe onde tem um caixa eletrônico por aqui?', tags: ['centro'] },
        { k: 'opinion', t: 'Esse camelô aqui vende de tudo, até guarda-chuva quando chove.', tags: ['centro'] },
        { k: 'opinion', t: 'Rua tranquila essa, né? Dá pra deixar as crianças brincarem.', tags: ['residencial'] },
        { k: 'ask', t: 'Você é o vizinho novo da casa amarela?', tags: ['residencial'] },
        { k: 'opinion', t: 'A laje lá de casa tem a melhor vista do morro.', tags: ['favela'] },
        { k: 'ask', t: 'Sabe se o mototáxi ainda tá subindo?', tags: ['favela'] },
        // perguntas / pedidos (concordar = ajudar; discordar = negar)
        { k: 'ask', t: 'Ô, chefe, tem um cigarro aí?' },
        { k: 'ask', t: 'Sabe que horas são?' },
        { k: 'ask', t: 'Com licença… sabe onde fica o ponto de ônibus?', tags: ['centro'] },
        { k: 'ask', t: 'Me empresta o isqueiro?' },
        { k: 'ask', t: 'Tem uma moeda pra inteirar a passagem?' },
        { k: 'ask', t: 'Desculpa, você é daqui do bairro?' },
        { k: 'ask', t: 'Tira uma foto minha com o mar atrás?', tags: ['praia'] },
        { k: 'ask', t: 'Me ajuda a achar meu cachorro? Ele fugiu!' },
        { k: 'ask', t: 'Tá sabendo se vai ter baile hoje?', tags: ['favela'] },
        { k: 'ask', t: 'Você viu um moleque de boné vermelho passando aqui?' },
        // gentilezas (concordar/apreciar = ótimo; depreciar = ofende)
        { k: 'nice', t: 'Que estilo, hein! Onde comprou essa roupa?' },
        { k: 'nice', t: 'Bom dia! Que Deus abençoe seu dia.', tags: ['dia'] },
        { k: 'nice', t: 'Boa noite! Vai com cuidado por aí.', tags: ['noite'] },
        { k: 'nice', t: 'Você tem cara de gente boa, sabia?' },
        { k: 'nice', t: 'Ô, simpatia! Tudo bem com você?' },
        { k: 'nice', t: 'Toma, experimenta esse bolinho que eu fiz!' },
        // o jogador temido / respeitado no bairro
        { k: 'fear', t: 'Não quero confusão, chefe… tá tudo certo?', tags: ['temido'] },
        { k: 'fear', t: 'Eu não vi nada, tá? Pode ficar tranquilo.', tags: ['temido'] },
        { k: 'fear', t: 'Guarda isso, pelo amor de Deus… o que você quer?', tags: ['armado'] },
        { k: 'fear', t: 'Calma, calma! Eu só tô passando…', tags: ['armado'] },
        { k: 'respect', t: 'Você é o cara que ajudou o pessoal aqui, né? Valeu mesmo!', tags: ['respeitado'] },
        { k: 'respect', t: 'O bairro todo fala bem de você, sabia?', tags: ['respeitado'] },
        { k: 'respect', t: 'Precisando de qualquer coisa, chefe, é só chamar.', tags: ['respeitado'] },
        // provocação (só os esquentados; mais à noite e na periferia)
        { k: 'provoke', t: 'Tá olhando o quê?', tags: ['esquentado'] },
        { k: 'provoke', t: 'Esse bairro não é teu, não, sabia?', tags: ['esquentado'] },
        { k: 'provoke', t: 'Esbarrou em mim e nem pede desculpa?', tags: ['esquentado'] },
        { k: 'provoke', t: 'Que cara de marrento, hein…', tags: ['esquentado'] },
        { k: 'provoke', t: 'Tá perdido? Aqui não é lugar de turista.', tags: ['esquentado', 'noite'] },
        { k: 'provoke', t: 'Ih, olha o playboy aí…', tags: ['esquentado', 'favela'] },
        // intimidação (os HOSTIS da periferia: Temper.hostile)
        { k: 'threat', t: 'Aqui é área nossa, tá ligado?', tags: ['hostil'] },
        { k: 'threat', t: 'Some daqui antes que dê ruim pra você.', tags: ['hostil'] },
        { k: 'threat', t: 'Tu é de onde? Não te conheço aqui, não.', tags: ['hostil'] },
        { k: 'threat', t: 'Tá devendo alguma coisa pra alguém aqui?', tags: ['hostil'] },
        { k: 'threat', t: 'Esse tênis é bonito, hein… pena que não é teu.', tags: ['hostil'] },
        { k: 'threat', t: 'Passa a visão: o que tu quer por aqui?', tags: ['hostil'] },
        { k: 'threat', t: 'Anda logo, que aqui não é lugar de ficar parado.', tags: ['hostil'] },
        { k: 'threat', t: 'Tá filmando o quê? Guarda esse celular.', tags: ['hostil'] },
        { k: 'threat', t: 'Mais um passo e tu vai se arrepender.', tags: ['hostil', 'noite'] },
        { k: 'threat', t: 'De noite aqui é outra lei, parceiro.', tags: ['hostil', 'noite'] },
        // ---- quem tem PAPEL (npc/Speakers.js: o role vira tag) — o que cada um fala quando você puxa assunto
        // o policial (sem estrela: de serviço, desconfiado)
        { k: 'opinion', t: 'Circulando, cidadão. Tudo tranquilo por aqui?', tags: ['policial'] },
        { k: 'ask', t: 'Documento, por favor. Rotina.', tags: ['policial'] },
        { k: 'opinion', t: 'Esse bairro tá dando trabalho, viu. Muita ocorrência.', tags: ['policial'] },
        { k: 'ask', t: 'Viu alguma coisa estranha por aqui hoje?', tags: ['policial'] },
        { k: 'provoke', t: 'Tô de olho em você, hein. Anda na linha.', tags: ['policial', 'temido'] },
        { k: 'respect', t: 'O pessoal fala bem de você. Continua assim.', tags: ['policial', 'respeitado'] },
        { k: 'opinion', t: 'Plantão de doze horas e o café da viatura acabou.', tags: ['policial'] },
        // o traficante da boca
        { k: 'threat', t: 'Tá procurando o quê aqui, parceiro?', tags: ['traficante'] },
        { k: 'threat', t: 'Aqui tem dono. Fala logo o que tu quer.', tags: ['traficante'] },
        { k: 'opinion', t: 'Movimento tá fraco hoje, os home tão rondando.', tags: ['traficante'] },
        { k: 'ask', t: 'Tá precisando de alguma coisa? Fala baixo.', tags: ['traficante'] },
        { k: 'respect', t: 'Salve! O pessoal do morro te considera.', tags: ['traficante', 'respeitado'] },
        { k: 'fear', t: 'Na moral, chefe… tá tudo certo entre nós, né?', tags: ['traficante', 'temido'] },
        // o atendente da loja
        { k: 'ask', t: 'Pois não? Vai querer alguma coisa?', tags: ['atendente'] },
        { k: 'opinion', t: 'Hoje o movimento tá corrido, nem almocei.', tags: ['atendente'] },
        { k: 'nice', t: 'Volte sempre, viu? Cliente bom a gente não esquece.', tags: ['atendente'] },
        { k: 'opinion', t: 'O patrão aumentou o preço de novo, não é culpa minha.', tags: ['atendente'] },
        { k: 'fear', t: 'O-o caixa tá quase vazio, moço… sério.', tags: ['atendente', 'temido'] },
        // o cliente da loja
        { k: 'opinion', t: 'Fila grande, hein? E só um caixa aberto.', tags: ['cliente'] },
        { k: 'ask', t: 'Sabe se aqui aceita pix?', tags: ['cliente'] },
        { k: 'opinion', t: 'Esse lugar já foi melhor, mas é o mais perto.', tags: ['cliente'] },
        // o motorista (pela janela)
        { k: 'opinion', t: 'Esse trânsito tá um inferno hoje.', tags: ['motorista'] },
        { k: 'ask', t: 'Ô, amigo, sabe se a avenida tá fechada?', tags: ['motorista'] },
        { k: 'provoke', t: 'Sai da frente do carro, pô!', tags: ['motorista'] },
        { k: 'fear', t: 'Leva o que quiser, só não me machuca…', tags: ['motorista', 'armado'] },
        { k: 'opinion', t: 'Gasolina a esse preço, só ando de janela aberta pra economizar ar.', tags: ['motorista'] },
        // quem está no evento (baile, pelada, torcida, roda de samba)
        { k: 'opinion', t: 'Isso aqui tá bom demais! Chega mais!', tags: ['evento'] },
        { k: 'ask', t: 'Veio sozinho? Fica aí com a gente!', tags: ['evento'] },
        { k: 'nice', t: 'Toma, pega uma gelada aqui comigo!', tags: ['evento'] },
        { k: 'opinion', t: 'Esse som tá alto demais, nem te ouço!', tags: ['evento', 'noite'] },
        // o figurante (ambulante, pregador, turista, mototaxista…)
        { k: 'ask', t: 'Vai levar alguma coisa? Faço preço bom!', tags: ['figurante'] },
        { k: 'opinion', t: 'Tô aqui desde cedo e não vendi quase nada.', tags: ['figurante'] },
        { k: 'nice', t: 'Deus abençoe o seu dia, viu?', tags: ['figurante'] },
        { k: 'ask', t: 'Sabe onde dá pra tirar uma foto boa da cidade?', tags: ['figurante'] },
    ],
    // os papéis (npc/Speakers.js): falas com uma destas tags só saem de quem é aquilo
    CHAINED: ['grudge', 'bond'],      // assuntos que só saem pela memória (Bonds), nunca ao acaso
    ROLES: ['evento', 'figurante', 'policial', 'traficante', 'atendente', 'cliente', 'motorista', 'personagem'],
    ARMS: { knife: ['Tô com a faca aqui, ó.', 'Quer conhecer a minha faca?'], bat: ['Tá vendo esse taco?', 'O taco tá aqui na mão, hein.'], pistol: ['Tá vendo o ferro na cintura?', 'Tô armado, hein.'] },

    // ------------------------------------------------------------------ o que o jogador responde (o balão dele), por assunto
    REPLIES: {
        agree: { label: 'Concordar', key: 'arrowup', pad: 12,
            opinion: ['É verdade.', 'Falou tudo!', 'Pior que é.', 'Concordo.'], ask: ['Claro, toma aí.', 'Pode deixar, eu ajudo.', 'Tá ali, ó.'],
            nice: ['Valeu! Igualmente.', 'Obrigado pela gentileza!', 'Tudo ótimo, e com você?'], fear: ['Tá tudo certo. Pode ir.', 'Relaxa, não é contigo.'],
            respect: ['Tamo junto!', 'Só fiz o certo.'], provoke: ['Foi mal, tô de boa.', 'Sem estresse, parceiro.'], threat: ['Beleza, tô só de passagem.', 'Tranquilo, já tô indo.'] },
        disagree: { label: 'Discordar', key: 'arrowdown', pad: 13,
            opinion: ['Não acho, não.', 'Discordo total.', 'Nada a ver isso aí.'], ask: ['Não tenho, não.', 'Agora não dá.', 'Não sei, não.'],
            nice: ['Hmm… tá.', 'Não tô a fim de papo.'], fear: ['Tá nada. Some daqui.', 'Você viu, sim.'],
            respect: ['Não fiz nada demais.', 'Não me mete nisso.'], provoke: ['Olho pra onde eu quiser.', 'E daí?'], threat: ['Ando onde eu quiser.', 'Não devo nada pra ninguém.'] },
        praise: { label: 'Apreciar', key: 'arrowleft', pad: 14,
            opinion: ['Gostei de você, figura!', 'Você é gente boa.', 'Papo bom, hein!'], ask: ['Pra você eu ajudo, simpatia.', 'Com esse sorriso, não tem como negar.'],
            nice: ['Que pessoa boa! Valeu mesmo.', 'Você fez meu dia.'], fear: ['Fica tranquilo, você é gente boa.', 'Comigo você tá seguro.'],
            respect: ['O bairro é que é bom.', 'Gente como você faz o bairro.'], provoke: ['Gostei da tua marra, sabia?', 'Calma, campeão, tu é dos bons.'], threat: ['Respeito, chefe. Tô na paz.', 'Tamo junto, sem estresse.'] },
        mock: { label: 'Depreciar', key: 'arrowright', pad: 15,
            opinion: ['Que papo chato, hein.', 'Vai catar coquinho.', 'Ninguém te perguntou.'], ask: ['Vai trabalhar, vagabundo.', 'Pede pra tua mãe.'],
            nice: ['Que roupa? Olha a tua, antes.', 'Me erra, mala.'], fear: ['Bu! Hahaha!', 'Corre, medroso.'],
            respect: ['Puxa-saco.', 'Sai fora, bajulador.'], provoke: ['Fala mais, otário.', 'Tu é muito feio, hein.'], threat: ['Guarda esse brinquedo, mané.', 'Tu não mete medo em ninguém.'] },
    },
    ORDER: ['agree', 'disagree', 'praise', 'mock'],

    // Como o pedestre recebe: [assunto][resposta] → 'great' | 'good' | 'meh' | 'argue' | 'insult'
    OUTCOME: {
        opinion: { agree: 'good', disagree: 'argue', praise: 'great', mock: 'insult' },
        ask: { agree: 'great', disagree: 'meh', praise: 'great', mock: 'insult' },
        nice: { agree: 'great', disagree: 'meh', praise: 'great', mock: 'insult' },
        fear: { agree: 'good', disagree: 'scare', praise: 'great', mock: 'scare' },
        respect: { agree: 'great', disagree: 'meh', praise: 'great', mock: 'insult' },
        provoke: { agree: 'calm', disagree: 'insult', praise: 'calm', mock: 'insult' },
        threat: { agree: 'calm', disagree: 'insult', praise: 'calm', mock: 'insult' },
    },
    // O que ele diz de volta
    REACT: {
        great: ['Valeu! Gente boa você, hein!', 'Ah, que bom ouvir isso!', 'Você é dos meus!', 'Obrigado, de coração!', 'Que pessoa boa, Deus te abençoe!'],
        good: ['Né? Tô falando!', 'Pois é! Finalmente alguém concorda.', 'Isso aí!', 'Exatamente!'],
        meh: ['Ah, tá… tudo bem.', 'Beleza, deixa pra lá.', 'Tá certo, então.', 'Hmpf. Tá bom.'],
        argue: ['Como assim?! Claro que é!', 'Você não entende nada.', 'Cada um com sua opinião, né…', 'Ih, discordar de mim? Tá bom…'],
        calm: ['Hmm… tá bom. Dessa vez passa.', 'Beleza. Segue teu caminho.', 'Tá certo… tô de boa também.'],
        insult: ['Repete se tiver coragem!', 'Tá me tirando?!', 'Que é isso?! Me respeita!', 'Fala isso de novo!'],
        armed: ['Agora tu vai ver!', 'Quer ver o que acontece?!', 'Tá achando que eu tô de brincadeira?!', 'Vai sair daqui carregado!'],
        backoff: ['Tá… tá bom. Guarda isso aí.', 'Beleza, beleza… tu ganhou essa.', 'Hoje tu deu sorte.'],
        fight: ['Agora tu vai ver!', 'Vem! Vem que eu te quebro!', 'Tá achando que eu sou otário?!', 'Ninguém fala assim comigo!'],
        flee: ['Desculpa! Desculpa!', 'Tá bom, tá bom, já tô indo!', 'Socorro!', 'Não precisa disso, moço… tô indo!'],
        scare: ['Ai, meu Deus…', 'Tô indo, tô indo!', 'Não me machuca!'],
        desacato: ['Desacato! Encosta aí na parede!', 'Repete isso pra eu ver… tá detido!', 'Falou com a autoridade assim? Vai ver só.'],
        provoked: ['Tu tá maluco? Sai daqui agora!', 'Vai arrumar problema com a firma, é?', 'Os menor vão ficar de olho em tu.'],
        offended: ['Que falta de educação!', 'Vou fingir que não ouvi.', 'Me respeita, viu?', 'Grosso.'],
        ignored: ['Nem responde…', 'Mal-educado.', 'Tá bom, então…', 'Ué, surdo?'],
    },
    // Dicas que um pedestre satisfeito solta
    TIPS: ['Ó, a polícia tá fazendo blitz na avenida hoje.', 'O mercadinho da esquina tá com promoção.', 'Dizem que tem um galpão abandonado no porto cheio de coisa.',
        'O bar do Seu Zé tem a cerveja mais gelada.', 'De noite, evita o beco atrás da praça.', 'Tem uma loja de armas que não pede documento… mas é caro.',
        'Os flanelinhas do comércio sabem de tudo que rola.', 'A orla de manhã é o melhor lugar pra correr.'],

    _pick(a) { return a[Math.floor(Math.random() * a.length)]; },

    // ------------------------------------------------------------------ o relógio
    update(g, dt) {
        if (this.cur) { this._tick(g, dt); return; }
        if ((this._cool -= dt) > 0 || (this._scan -= dt) > 0) return;
        this._scan = 0.5;
        if (!this._can(g)) return;
        const n = this._who(g);
        if (!n || Math.random() > (typeof Temper !== 'undefined' && Temper.profile(n, g).hostile ? 0.85 : this.CHANCE)) { this._scan = 2; return; }
        this.start(g, n);
    },
    _can(g) {
        if (g.mode !== 'player' || !g.player || !g.player.alive || g.player.rag || !g.npcManager) return false;
        if (typeof Interiors !== 'undefined' && Interiors.active) return false;
        if ((g.wanted && g.wanted.level > 0) || (g.missions && g.missions.cur) || (g.player.swimming)) return false;
        if (typeof Panel !== 'undefined' && Panel.anyOpen && Panel.anyOpen()) return false;
        if (g.sleeping || (typeof Tutorial !== 'undefined' && Tutorial.active && Tutorial.active())) return false;
        return true;
    },
    // Alguém passando colado, andando à toa, de frente para cruzar com você, que ainda não falou com você hoje.
    _who(g) {
        const P = g.player.position, day = typeof Economy !== 'undefined' ? Economy.day : 0;
        let best = null, bd = this.RANGE, hostile = null, hd = this.HOSTILE_RANGE;
        for (const n of g.npcManager.npcs) {
            if (!n.alive || n.rag || n.free || n.beggar || n._rage || n.fsm.name !== 'WANDER') continue;
            const d = hypot(n.position.x - P.x, n.position.z - P.z);
            if (d > hd || this._seen.get(n.id) === day + ':' + (n.actor ? n.actor.npcRow : 0)) continue;
            if (d < hd && typeof Temper !== 'undefined' && Temper.profile(n, g).hostile) { hostile = n; hd = d; continue; }      // (o hostil vem de mais longe)
            if (d < bd) { best = n; bd = d; }
        }
        return hostile || best;
    },

    // O falante puxa assunto — `who` é um pedestre (também para os testes: Talk.start(game, npc, 'provoke')) ou qualquer falante
    // (npc/Speakers.js: figurante, policial, traficante, gente da loja, motorista).
    start(g, who, kind = null) {
        const S = this._spk(who, g); if (!S) return null;
        const ctx = this._ctx(g, S);
        // (a pessoa LEMBRA de você — npc/Bonds.js: destratada, cobra; bem tratada, fofoca, propõe negócio, fala do proceder)
        const M = !kind && typeof Bonds !== 'undefined' ? Bonds.mem(S) : null;
        if (M && M.aff <= -15) kind = 'grudge';
        else if (M && M.aff >= 12 && Math.random() < 0.5) kind = this._pick(['gossip', 'deal', 'proceder']);
        let pool = this.REMARKS.filter((r) => (kind ? r.k === kind : !this.CHAINED.includes(r.k)) && (r.tags || []).every((t) => ctx[t]));
        if (!pool.length && kind) pool = this.REMARKS.filter((r) => r.k === kind && !(r.tags || []).some((t) => this.ROLES.includes(t)));      // (pedido explícito: o assunto vale mesmo fora da hora/lugar)
        if (!pool.length) return null;
        // (quem tem papel — o policial, o atendente, o motorista — fala do que é dele quase sempre)
        const PR = !kind && S.role !== 'pedestre' ? pool.filter((r) => (r.tags || []).includes(S.role)) : [];
        // (o que pesa mais: com medo, fala de medo; esquentado à noite provoca; respeitado, agradece)
        const pref = ctx.hostil && !(ctx.armado && ctx.weapon !== 'pistol') ? (Math.random() < 0.7 ? 'threat' : 'provoke') : ctx.armado || ctx.temido ? 'fear' : ctx.esquentado && (ctx.noite || ctx.favela) && Math.random() < 0.6 ? 'provoke' : ctx.respeitado && Math.random() < 0.4 ? 'respect' : null;
        const P2 = !kind && !(PR.length && Math.random() < 0.75) && pref ? pool.filter((r) => r.k === pref) : [];
        // (sem pressa de medo/briga: o assunto do LUGAR vem primeiro — na praia, de praia)
        const PL = !kind && !P2.length && typeof Dialogues !== 'undefined' ? pool.filter((r) => (r.tags || []).some((t) => Dialogues.PLACES.includes(t))) : [];
        const R = this._pick(PR.length && !P2.length && Math.random() < 0.75 ? PR : P2.length ? P2 : PL.length && Math.random() < 0.7 ? PL : pool.filter((r) => kind || r.k !== 'provoke' || Math.random() < 0.3));
        if (!R) return null;
        this._seen.set(S.key, (typeof Economy !== 'undefined' ? Economy.day : 0) + ':' + (S.ref.actor ? S.ref.actor.npcRow : 0));
        S.hold(g.player, this.WINDOW + 4, ctx.hostil);
        this.cur = { n: S.ref, S, R, ctx, t: 0, done: false };
        this.stats.asked++;
        const arm = R.k === 'threat' && ctx.weapon && S.kind === 'ped' ? ' ' + this._pick(this.ARMS[ctx.weapon]) : '';           // (intimidando, diz o que carrega)
        this.cur.text = R.t + arm;
        this._say(S, R.t + arm, { ms: this.WINDOW * 1000, tone: R.k === 'provoke' || R.k === 'threat' ? 'angry' : R.k === 'fear' ? 'whisper' : 'talk', range: 10 });
        for (const k of ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'replyup', 'replydown', 'replyleft', 'replyright']) g.input.consumePress(k);      // (setas antigas não respondem sozinhas)
        g.input.talkOpen = true;
        this._show(g);
        return this.cur;
    },
    _spk(who, g) { return !who ? null : who.pos && who.kind ? who : typeof Speakers !== 'undefined' ? Speakers.of(who, g) : null; },
    _say(S, text, o = {}) { if (typeof Bubbles !== 'undefined') Bubbles.say(S.anchor, text, Object.assign({ ms: 2600, tone: 'talk', key: 'talk' + S.key }, o)); },
    // O JOGADOR puxa assunto (tocar na pessoa → CONVERSAR, ui/TouchNpc.js): ele cumprimenta e a pessoa responde com um assunto do lugar
    // — ou do que ela é (o policial, o atendente) — e daí segue igual a quando é ela que puxa (a barra de resposta). Qualquer NPC do jogo.
    GREET: ['E aí, beleza?', 'Opa, tudo certo?', 'Fala aí!', 'Boa, tudo bem?', 'Com licença…'],
    canAsk(g, who) {
        const S = this._spk(who, g);
        if (this.cur || !S || !S.alive() || (S.busy && S.busy())) return false;
        if (S.kind === 'persona') return false;                                     // (o FALAR deles é o Personas)
        const p = g.player;
        if (g.mode !== 'player' || !p || !p.alive || p.rag || p.swimming || g.sleeping) return false;
        if (typeof Panel !== 'undefined' && Panel.anyOpen && Panel.anyOpen()) return false;
        if (S.kind === 'cop' && g.wanted && g.wanted.level > 0) return false;      // (procurado, o policial não conversa: prende)
        return true;
    },
    ask(g, who) {
        const S = this._spk(who, g);
        if (!this.canAsk(g, S)) return null;
        if (typeof Bubbles !== 'undefined') Bubbles.say(g.player, this._pick(this.GREET), { ms: 1800, key: 'talkme' });
        const P = g.player.position, q = S.pos();
        if (g.player.root && q) g.player.root.rotation.y = Math.atan2(q.x - P.x, q.z - P.z);
        this.stats.asks = (this.stats.asks || 0) + 1;
        this.stats.byRole = this.stats.byRole || {}; this.stats.byRole[S.role] = (this.stats.byRole[S.role] || 0) + 1;
        return this.start(g, S);
    },
    _ctx(g, S) {
        const q = S.pos();
        const c = typeof Dialogues !== 'undefined' ? Dialogues.context(g, q.x, q.z) : {};
        const W = typeof Weapons !== 'undefined' && Weapons[g.player.weapon];
        c.armado = !!(W && W.gun);
        if (typeof WorldMemory !== 'undefined' && WorldMemory.fameAt) { const F = WorldMemory.fameAt(q.x, q.z); c.temido = F.fear >= 45 && F.fear > F.respect; c.respeitado = F.respect >= 30 && !c.temido; }
        // (o temperamento é do pedestre; quem tem papel tem o jeito do papel: o traficante é esquentado, o policial não foge de ninguém)
        const T = S.kind === 'ped' && typeof Temper !== 'undefined' ? Temper.profile(S.ref, g) : { fighter: S.kind === 'gang', weapon: null };
        c.esquentado = !!T.fighter; c.weapon = T.weapon || null; c.sex = T.sex || 'm'; c.hostil = !!T.hostile; c.periferia = !!T.periphery;
        if (c.hostil) c.esquentado = true;
        for (const r of this.ROLES) c[r] = false;
        c[S.role] = true;
        if (S.kind !== 'ped') c.armado = c.armado && S.kind !== 'cop' && S.kind !== 'gang' ? c.armado : false;      // (arma na mão não assusta polícia nem bandido)
        return c;
    },

    _tick(g, dt) {
        const C = this.cur, S = C.S, P = g.player.position;
        C.t += dt;
        const inside = typeof Interiors !== 'undefined' && Interiors.active;
        const gone = !S.alive() || !S.held() || g.mode !== 'player' || !g.player.alive || (inside && S.kind !== 'shop');
        if (gone) { this.close(g); return; }
        const q = S.pos(), d = q ? hypot(q.x - P.x, q.z - P.z) : Infinity;
        if (d > (C.ctx.hostil ? this.HOSTILE_RANGE + 2 : this.KEEP) || C.t > this.WINDOW) { this._ignored(g); return; }
        for (const r of this.ORDER) {
            const A = this.REPLIES[r];
            if (g.input.consumePress(A.key) || g.input.consumePress('reply' + A.key.slice(5))) { this.reply(g, r); return; }
        }
        this._bar(C);
    },

    // O jogador respondeu `r` ('agree' | 'disagree' | 'praise' | 'mock') → o desfecho (devolvido para os testes).
    reply(g, r) {
        const C = this.cur; if (!C) return null;
        const S = C.S, k = C.R.k, A = this.REPLIES[r], P = g.player.position, q = S.pos();
        this.stats.replies[r] = (this.stats.replies[r] || 0) + 1;
        if (typeof Bubbles !== 'undefined') Bubbles.say(g.player, this._pick(A[k] || A.opinion), { ms: 2400, tone: r === 'mock' ? 'angry' : 'talk', key: 'talkme' });
        if (g.player.root && q) g.player.root.rotation.y = Math.atan2(q.x - P.x, q.z - P.z);
        let out = this.OUTCOME[k][r];
        // o insulto: o esquentado (que não está diante de uma arma de fogo) parte pra cima; o resto foge
        const X = C.ctx, gunFace = X.armado && X.weapon !== 'pistol';          // (você de arma de fogo na mão; ele sem revólver)
        if (out === 'insult') {
            if (X.hostil) out = gunFace ? (Math.random() < 0.25 ? 'armed' : 'backoff') : X.weapon ? 'armed' : 'fight';      // (o hostil vem armado)
            else out = X.esquentado && (!X.armado || X.weapon === 'pistol') ? 'fight' : X.esquentado && Math.random() < 0.5 && !X.armado ? 'fight' : 'flee';
        }
        if (out === 'argue' && X.esquentado && !X.armado && Math.random() < (X.hostil ? 0.6 : 0.15)) out = X.hostil && X.weapon ? 'armed' : 'fight';      // (discussão que esquenta)
        if (out === 'calm' && X.hostil && !X.armado && C.R.k === 'threat' && r === 'praise' && Math.random() < 0.2) out = 'argue';      // (puxa-saco não convence todo mundo)
        if (out === 'scare') out = 'flee';
        // quem tem papel reage do jeito do papel (o pedestre briga ou foge; o policial não foge — autua)
        if (S.kind === 'cop' && (out === 'fight' || out === 'armed' || out === 'flee')) out = r === 'mock' ? 'desacato' : 'argue';
        else if (S.kind === 'gang' && (out === 'fight' || out === 'armed' || out === 'flee')) out = r === 'mock' ? 'provoked' : 'argue';
        else if (S.kind !== 'ped' && (out === 'fight' || out === 'armed' || out === 'backoff')) out = 'offended';
        if (k === 'bond' && out === 'bond' && typeof Bonds !== 'undefined' && Bonds.full()) out = 'nobond';
        if (typeof Bonds !== 'undefined') { Bonds.onTalk(S, out); if (k === 'grudge' && out === 'calm') { Bonds.mem(S).aff = 0; out = 'sorry'; } }      // (a rua lembra; desculpa zera)
        C.done = true; C.out = out;
        this.close(g, false);
        setTimeout(() => this._react(g, S, out, C), 650);
        return out;
    },
    _react(g, S, out, C) {
        S = this._spk(S, g);
        if (!S || !S.alive()) return;
        const n = S.ref, ped = S.kind === 'ped', P = g.player.position, q = S.pos() || P;
        const say = (list, tone = 'talk', ms = 2600) => this._say(S, this._pick(list), { ms, tone });
        const release = (ms) => setTimeout(() => S.release(), ms);
        if (out === 'desacato') {                                        // (xingou o policial: desacato — uma estrela)
            say(this.REACT.desacato, 'angry', 2400);
            if (g.wanted) g.wanted.ensureLevel(1, 'desacato');
            this.stats.desacato = (this.stats.desacato || 0) + 1;
            return;
        }
        if (out === 'provoked') {                                        // (provocou o traficante: a boca toda fica de olho em você)
            say(this.REACT.provoked, 'angry', 2400);
            if (g.gangs && g.gangs._provoke) g.gangs._provoke(n);
            this.stats.provoked = (this.stats.provoked || 0) + 1;
            return;
        }
        if (out === 'offended') { say(this.REACT.offended, 'angry', 2400); release(1800); return; }
        if (out === 'sorry' || out === 'nobond') { say(this.REACT[out]); release(2200); return; }
        if (out === 'bond') {                                            // (anotou o número: a pessoa entra na sua rede — npc/Bonds.js)
            say(this.REACT.bond); if (typeof Bonds !== 'undefined') Bonds.befriend(g, S);
            this.stats.bonds = (this.stats.bonds || 0) + 1; release(2200); return;
        }
        if (out === 'backoff') { say(this.REACT.backoff, 'talk', 2400); release(1800); return; }
        if (ped && (out === 'fight' || out === 'armed')) {
            say(out === 'armed' ? this.REACT.armed : this.REACT.fight, 'angry', 2200);
            const w = out === 'armed' && C.ctx.weapon ? C.ctx.weapon : C.ctx.weapon && C.ctx.weapon !== 'pistol' && Math.random() < 0.4 ? C.ctx.weapon : 'none';
            if (w !== 'none' && typeof Temper !== 'undefined') Temper.prefetch(n, w);
            n._hitBy = 'player'; n.threat && n.threat.set(P.x, 0, P.z);
            n.fsm.setState(new FightState(n, g.player, { weapon: w, armed: C.ctx.weapon || null }));
            this.stats.fights++; if (out === 'armed') this.stats.armed = (this.stats.armed || 0) + 1;
            return;
        }
        if (out === 'flee') {
            say(this.REACT.flee, 'shout', 1800);
            if (ped && !n.party) n.panic(new BABYLON.Vector3(P.x, 0, P.z), true); else release(0);
            this.stats.flees++;
            return;
        }
        say(this.REACT[out] || this.REACT.meh, out === 'argue' ? 'angry' : 'talk');
        if (out === 'deal') {                                            // (topou o papo de negócio: a pista de um esquema — crime/Esquemas.js)
            const tip = typeof Esquemas !== 'undefined' && Esquemas.dealTip();
            setTimeout(() => say([tip || this._pick(this.TIPS)], 'whisper', 3800), 2600);
            if (tip) g._flash && g._flash('🔑 Pista de esquema — veja na Organização → Esquemas');
            this.stats.deals = (this.stats.deals || 0) + 1;
        }
        if (out === 'great' && C.R.k === 'proceder' && typeof Faccao !== 'undefined' && Faccao.member()) Faccao.addC(0.5);      // (proceder reconhecido)
        const rat = out === 'great' && C.R.k === 'gossip' && typeof Bonds !== 'undefined' ? Bonds.gossip() : null;              // (a fofoca entrega o X9)
        if (rat) setTimeout(() => say([rat], 'whisper', 4200), 2600);
        if (out === 'great' && !rat) {
            const r = Math.random();
            if (r < 0.22) { setTimeout(() => { say([this._pick(this.TIPS)], 'whisper', 3600); }, 2600); }
            else if (r < 0.34 && g.inventory) { const v = 5 + Math.floor(Math.random() * 4) * 5; g.inventory.addCash ? g.inventory.addCash(v) : (g.inventory.cash += v); this.stats.gifts++; g._flash && g._flash(`🤝 Bom papo — ganhou ${typeof brl === 'function' ? brl(v) : 'R$ ' + v}`); }
            if (typeof WorldMemory !== 'undefined' && !n._talkGood) { n._talkGood = true; WorldMemory.good(q.x, q.z, 1); }
        }
        // (passou do ponto de consideração: a pessoa oferece o contato — o assunto 'bond' encadeado)
        if (typeof Bonds !== 'undefined' && Bonds.ready(S) && !rat && out !== 'deal') {
            setTimeout(() => { if (!this.cur && S.alive() && g.mode === 'player' && g.player.alive && this.start(g, S, 'bond')) return; S.release(); }, 2600);
            return;
        }
        release(2200);
    },
    _ignored(g) {
        const C = this.cur, S = C.S, X = C.ctx;
        if (S.kind === 'ped' && X.hostil && S.alive() && !(X.armado && X.weapon !== 'pistol') && Math.random() < 0.35) {          // (o hostil não gosta de ser ignorado)
            this.close(g, false); C.out = 'armed';
            this._say(S, this._pick(['Tá me ignorando?!', 'Tô falando contigo!', 'Volta aqui!']), { ms: 1800, tone: 'angry' });
            setTimeout(() => this._react(g, S, X.weapon ? 'armed' : 'fight', C), 700);
            return;
        }
        this.close(g);
        if (S.alive()) this._say(S, this._pick(this.REACT.ignored), { ms: 1800 });
    },
    // Fecha a barra (e, se `release`, quem falava volta ao que fazia).
    close(g, release = true) {
        const C = this.cur;
        this.cur = null; this._cool = this.COOL[0] + Math.random() * (this.COOL[1] - this.COOL[0]);
        if (g && g.input) g.input.talkOpen = false;
        if (this.el) this.el.style.display = 'none';
        if (release && C && C.S.alive()) C.S.release();
    },

    // ------------------------------------------------------------------ a barra de resposta
    _show(g) {
        if (!this.el) {
            const st = document.createElement('style');
            st.textContent = `
                #talkBar { position: fixed; left: 50%; bottom: 22%; transform: translateX(-50%); z-index: 45; display: none; text-align: center;
                    font: 600 13px var(--font, system-ui); color: #fff; pointer-events: none; }
                #talkBar .tq { display: inline-block; margin-bottom: 6px; padding: 3px 10px; border-radius: 10px; background: rgba(10,10,14,0.55); font-weight: 500; font-size: 12px; opacity: .9; }
                #talkBar .to { display: flex; gap: 6px; justify-content: center; }
                #talkBar button { pointer-events: auto; border: 1.5px solid rgba(255,255,255,0.35); background: rgba(16,16,22,0.78); color: #fff; border-radius: 10px;
                    padding: 6px 10px; font: 700 12.5px var(--font, system-ui); cursor: pointer; min-width: 92px; }
                #talkBar button:hover { background: rgba(60,60,80,0.9); }
                #talkBar button kbd { display: inline-block; margin-right: 5px; padding: 0 5px; border-radius: 4px; background: rgba(255,255,255,0.16); font: 700 11px monospace; }
                #talkBar .tt { height: 3px; margin: 6px auto 0; background: rgba(255,255,255,0.75); border-radius: 2px; }
                body.mobile #talkBar { bottom: 34%; } body.mobile #talkBar button { min-width: 78px; padding: 9px 8px; } body.mobile #talkBar kbd { display: none; }`;
            document.head.appendChild(st);
            this.el = document.createElement('div'); this.el.id = 'talkBar';
            this.el.innerHTML = '<div class="tq"></div><div class="to"></div><div class="tt"></div>';
            document.body.appendChild(this.el);
            this.el.querySelector('.to').addEventListener('pointerdown', (e) => {
                const b = e.target.closest('button'); if (!b || !this.cur) return;
                e.preventDefault(); e.stopPropagation(); this.reply(window.game, b.dataset.r);
            });
        }
        const pad = g.input && g.input.usingPad, arrows = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→' };
        this.el.querySelector('.tq').textContent = `“${this.cur.text || this.cur.R.t}”`;
        this.el.querySelector('.to').innerHTML = this.ORDER.map((r) => { const A = this.REPLIES[r]; return `<button data-r="${r}"><kbd>${pad ? '✚' : ''}${arrows[A.key]}</kbd>${A.label}</button>`; }).join('');
        this.el.style.display = 'block';
    },
    _bar(C) { if (this.el) { const k = Math.max(0, 1 - C.t / this.WINDOW); this.el.querySelector('.tt').style.width = (k * 260).toFixed(0) + 'px'; } },
};

// --- TALK: o pedestre parou para falar com o jogador — virado para ele, esperando a resposta (Talk). ---------------------------
class TalkState {
    constructor(npc, who, life = 12, approach = false) { this.npc = npc; this.name = 'TALK'; this.who = who; this.life = life; this.t = 0; this.approach = approach; this._rp = 0; }
    enter() { this.npc.setSpeed(0); }
    update(dt) {
        const n = this.npc;
        if ((this.t += dt) > this.life) { n.toWander(); return; }
        if (!this.approach) return;                                       // (o hostil vem até a sua cara)
        const p = this.who.position, d = hypot(p.x - n.position.x, p.z - n.position.z);
        if (d > 1.6 && (this._rp -= dt) <= 0) { this._rp = 0.4; n.setSpeed(Config.npc.wanderSpeed * 1.2); n.gotoTarget(new BABYLON.Vector3(p.x, 0, p.z)); }
        else if (d <= 1.6) n.setSpeed(0);
    }
    faceTo() { return this.who.position; }
    pose() { const k = this.t % 6; return { clip: k < 4 ? 'idle' : 'idle_look', fb: 'idle' }; }
    exit() {}
}
