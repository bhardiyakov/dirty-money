// ============================================================================
// Dialogues — o que os pedestres CONVERSAM entre si (a roda de conversa: StreetIdle.ChatState). Em vez de frases soltas, conversas de
// verdade: um puxa o assunto, o outro responde, e vai e volta (3 a 5 falas). Quem mais estiver na roda reage (REACT: "Hahaha!", "Verdade.").
//   • SCRIPTS: [{ tags, lines: [[quem, texto], …] }] — quem: 0 (puxou o assunto) ou 1 (respondeu). tags (todas precisam bater):
//     dia · noite · chuva · sol · fama (o jogador fez barulho no bairro) · respeito (o bairro gosta dele) e o LUGAR (PLACES): praia ·
//     parque · mata · porto · centro · residencial · favela. `no`: lugares onde a conversa não cabe (ônibus na areia da praia…).
//   • pick(ctx): sorteia uma conversa que cabe no lugar/hora/tempo, sem repetir as últimas (RECENT). No lugar com assunto próprio,
//     o assunto do lugar vem quase sempre (75%) — na praia se fala de praia, no parque de parque.
//   • ambient(ctx): uma fala solta de quem está sozinho no lugar (deitado na areia, no banco da praça) — NPCManager._ambient.
//   • shop(style, what): o que se diz DENTRO das lojas (ShopLife): na padaria, de pão e café; no bar, de cerveja e futebol; à mesa, os
//     dois da mesma mesa conversam entre si (shopPair) — passa o açúcar, divide a conta, o pastel tá quente.
//   • O balão de cada fala só aparece se o jogador ouviria (Bubbles: o ouvido do jogador) — conversa do outro lado da rua não se lê.
// O Seu Zé, a Tia Nena e companhia (Personas) têm as falas deles; quem fala COM o jogador é o Talk (npc/Talk.js).
// ============================================================================

const Dialogues = {
    RECENT: 12,
    _recent: [],

    // Reações de quem está na roda mas não está no papo principal.
    REACT: ['Hahaha!', 'Verdade.', 'Pois é…', 'Sério?!', 'Nem me fala.', 'Kkkkk', 'Eita!', 'Tá certo.', 'Ih, lá vem…', 'Concordo.', 'Que isso!', 'Ah, para…',
        'Mentira!', 'É isso aí.', 'Hmm…', 'Né?!', 'Nossa…', 'Tô falando!'],

    SCRIPTS: [
        // ------------------------------------------------------------------ o dia a dia
        { tags: [], lines: [[0, 'Rapaz, nem te conto…'], [1, 'Conta! Conta logo!'], [0, 'Mais tarde. Tem muita gente ouvindo.'], [1, 'Ah, para! Agora fiquei curioso.']] },
        { tags: [], lines: [[0, 'E aí, como tá a família?'], [1, 'Tudo bem, graças a Deus. A minha mãe que tá meio adoentada.'], [0, 'Melhoras pra ela, viu?'], [1, 'Obrigado, vou falar que você perguntou.']] },
        { tags: [], lines: [[0, 'Tá tudo caro, né?'], [1, 'O feijão subiu de novo!'], [0, 'E o salário que é bom, nada.'], [1, 'Do jeito que vai, vou almoçar luz do sol.']] },
        { tags: [], lines: [[0, 'Meu chefe é um mala…'], [1, 'O que ele aprontou agora?'], [0, 'Me ligou no domingo pra perguntar de um papel.'], [1, 'No domingo?! Tinha que ser.']] },
        { tags: [], lines: [[0, 'Bora marcar aquele churrasco?'], [1, 'Bora! Eu levo o carvão.'], [0, 'E a carne?'], [1, 'Aí já é contigo, né, parceiro.']] },
        { tags: [], lines: [[0, 'Viu o jogo ontem?'], [1, 'Vi! O Portuários jogou muito.'], [0, 'Que nada, o juiz ajudou.'], [1, 'Lá vem você com desculpa de perdedor.']] },
        { tags: [], lines: [[0, 'Sabe quem eu vi ontem?'], [1, 'Quem?'], [0, 'A Cláudia, com o namorado novo.'], [1, 'Mentira! Aquela não perde tempo.']] },
        { tags: [], lines: [[0, 'Arrumei um emprego novo!'], [1, 'Sério? Parabéns! Onde?'], [0, 'No mercadinho da esquina. Começo segunda.'], [1, 'Então o pão de queijo é por sua conta.']] },
        { tags: [], lines: [[0, 'Meu celular quebrou de novo.'], [1, 'Caiu no chão?'], [0, 'Caiu no vaso.'], [1, 'Hahaha! Põe no arroz que volta.']] },
        { tags: [], no: ['praia', 'mata', 'parque'], lines: [[0, 'Esse ônibus não passa nunca!'], [1, 'Quarenta minutos esperando ontem.'], [0, 'E quando passa, vem lotado.'], [1, 'Vou comprar uma bicicleta, sério.']] },
        { tags: [], lines: [[0, 'Tô fazendo regime.'], [1, 'De novo?'], [0, 'Dessa vez é sério. Só salada.'], [1, 'Então me explica esse pastel na sua mão.']] },
        { tags: [], lines: [[0, 'Você acredita em horóscopo?'], [1, 'Não. Mas o meu disse que hoje vai ser bom.'], [0, 'E tá sendo?'], [1, 'Até agora, mais ou menos.']] },
        { tags: [], lines: [[0, 'Meu filho passou na prova!'], [1, 'Que orgulho! Ele estudou muito, né?'], [0, 'Estudou nada, teve sorte mesmo.'], [1, 'Sorte também conta, hein.']] },
        { tags: [], lines: [[0, 'A vizinha reclamou do meu cachorro.'], [1, 'Ele late muito?'], [0, 'Só quando ela canta.'], [1, 'Então o cachorro tem razão.']] },
        { tags: [], no: ['praia', 'mata', 'parque'], lines: [[0, 'Tô pensando em mudar de bairro.'], [1, 'Pra onde?'], [0, 'Sei lá… algum lugar mais tranquilo.'], [1, 'Aqui na cidade? Boa sorte com isso.']] },
        { tags: [], lines: [[0, 'Assistiu a novela?'], [1, 'Assisti! Ela descobriu tudo!'], [0, 'Eu sabia que o irmão era o vilão.'], [1, 'Não conta o final, que eu perdi o resto!']] },
        { tags: [], lines: [[0, 'Me empresta vinte reais?'], [1, 'Você ainda me deve os cinquenta.'], [0, 'Então me empresta setenta e fica tudo certo.'], [1, 'Que matemática é essa?!']] },
        { tags: [], lines: [[0, 'Tô com uma fome…'], [1, 'Tem um podrão ali na esquina.'], [0, 'Aquele que deu dor de barriga no Paulinho?'], [1, 'Esse mesmo. Mas é barato.']] },
        { tags: [], lines: [[0, 'A minha sogra vem passar o mês lá em casa.'], [1, 'O mês inteiro?!'], [0, 'O mês inteiro.'], [1, 'Força, irmão. Força.']] },
        { tags: [], lines: [[0, 'Comprei um carro!'], [1, 'Zero?'], [0, 'Zero de freio, zero de embreagem…'], [1, 'Hahaha! Mas anda?'], [0, 'Na descida, anda.']] },
        { tags: [], lines: [[0, 'Você soube do aumento da passagem?'], [1, 'De novo?!'], [0, 'Semana que vem.'], [1, 'Vou ter que ir a pé pro trabalho.']] },
        { tags: [], lines: [[0, 'Ganhei na rifa da igreja!'], [1, 'Ganhou o quê?'], [0, 'Uma panela de pressão.'], [1, 'Já é alguma coisa!']] },
        { tags: [], lines: [[0, 'Meu primo virou influenciador.'], [1, 'Ganha dinheiro com isso?'], [0, 'Ganha seguidor.'], [1, 'E seguidor paga conta?']] },
        { tags: [], lines: [[0, 'Fui no médico hoje.'], [1, 'E aí?'], [0, 'Ele mandou eu parar de comer fritura.'], [1, 'E você vai parar?'], [0, 'Vou trocar de médico.']] },
        { tags: [], no: ['praia', 'mata', 'parque'], lines: [[0, 'Viu que abriram uma academia ali?'], [1, 'Vi. Me matriculei.'], [0, 'E tá indo?'], [1, 'Paguei. Já é metade do caminho.']] },
        { tags: [], lines: [[0, 'O jogo do bicho deu cabra ontem.'], [1, 'Eu joguei no burro!'], [0, 'Quase, hein.'], [1, 'Quase não paga a conta, né.']] },
        { tags: [], no: ['praia', 'mata', 'parque'], lines: [[0, 'Esse bairro já foi melhor.'], [1, 'Na época do meu avô tinha até cinema.'], [0, 'Hoje tem é buraco na rua.'], [1, 'E fio pendurado em tudo quanto é poste.']] },
        { tags: [], lines: [[0, 'Tô devendo o cartão.'], [1, 'Quanto?'], [0, 'Prefiro não falar em voz alta.'], [1, 'Tá tão feio assim?']] },

        // ------------------------------------------------------------------ hora do dia
        { tags: ['dia'], lines: [[0, 'Bom dia! Indo pro trampo?'], [1, 'Indo. Atrasado, como sempre.'], [0, 'O chefe vai pegar no teu pé.'], [1, 'Eu digo que foi o trânsito.']] },
        { tags: ['dia'], lines: [[0, 'Já almoçou?'], [1, 'Ainda não. Tem um PF ali que é bom.'], [0, 'Quanto tá?'], [1, 'Vinte e cinco com o suco.'], [0, 'Bora!']] },
        { tags: ['dia'], lines: [[0, 'Que calor, meu Deus!'], [1, 'Quarenta graus na sombra.'], [0, 'E eu de calça jeans.'], [1, 'Escolheu errado hoje, hein.']] },
        { tags: ['noite'], lines: [[0, 'Bora pro bar?'], [1, 'Amanhã eu acordo cedo…'], [0, 'Uma só!'], [1, 'Você sempre fala "uma só".']] },
        { tags: ['noite'], lines: [[0, 'Tá tarde, né? Vou nessa.'], [1, 'Vai com Deus. Cuidado na rua.'], [0, 'Vou pegar o caminho iluminado.'], [1, 'Me manda mensagem quando chegar.']] },
        { tags: ['noite'], lines: [[0, 'Você ouviu aqueles barulhos ontem?'], [1, 'Fogos ou tiro?'], [0, 'Nunca dá pra saber.'], [1, 'Eu nem levantei da cama.']] },
        { tags: ['noite'], lines: [[0, 'Não consigo dormir com esse calor.'], [1, 'Eu durmo com o ventilador na cara.'], [0, 'E não fica gripado?'], [1, 'Fico. Mas durmo.']] },

        // ------------------------------------------------------------------ tempo
        { tags: ['chuva'], lines: [[0, 'Que chuvarada!'], [1, 'Vai alagar tudo de novo.'], [0, 'A minha rua já virou rio.'], [1, 'Pior que deixei a roupa no varal.']] },
        { tags: ['chuva'], lines: [[0, 'Esqueci o guarda-chuva…'], [1, 'Pega o meu emprestado.'], [0, 'E você?'], [1, 'Eu já tô molhado mesmo.']] },
        { tags: ['sol'], lines: [[0, 'Dia lindo, hein!'], [1, 'Dia de praia!'], [0, 'E eu trabalhando…'], [1, 'Pelo menos dá pra ver o céu pela janela.']] },

        // ------------------------------------------------------------------ lugar
        { tags: ['praia'], lines: [[0, 'A água tá gelada?'], [1, 'Tá uma delícia!'], [0, 'Você sempre fala isso e tá congelando.'], [1, 'Entra logo, deixa de frescura!']] },
        { tags: ['praia'], lines: [[0, 'Passa o protetor nas minhas costas?'], [1, 'Passo. Tá vermelho já, hein.'], [0, 'Tô parecendo um camarão?'], [1, 'Um camarão bem passado.']] },
        { tags: ['praia'], lines: [[0, 'Olha o tamanho dessa onda!'], [1, 'Hoje é dia de surfe.'], [0, 'Você nem sabe surfar.'], [1, 'Mas sei olhar quem sabe.']] },
        { tags: ['favela'], lines: [[0, 'Subiu a laje do seu vizinho?'], [1, 'Subiu! Já tá no terceiro andar.'], [0, 'Daqui a pouco tapa o sol da minha.'], [1, 'Aí faz um churrasco lá em cima e todo mundo esquece.']] },
        { tags: ['favela'], lines: [[0, 'Vai ter baile hoje?'], [1, 'Vai. O DJ é de fora.'], [0, 'Minha mãe não vai deixar.'], [1, 'Fala que vai dormir na minha casa.']] },
        { tags: ['favela'], lines: [[0, 'Faltou água de novo.'], [1, 'Aqui em cima também.'], [0, 'Três dias já.'], [1, 'Vou encher os baldes na casa da tia.']] },
        { tags: ['centro'], lines: [[0, 'Esse trânsito tá parado desde cedo.'], [1, 'Teve acidente na avenida.'], [0, 'Melhor ir de metrô.'], [1, 'Metrô? Tá mais lotado que lata de sardinha.']] },
        { tags: ['centro'], lines: [[0, 'Vou ali no banco pagar uma conta.'], [1, 'Pega senha que a fila tá enorme.'], [0, 'Ah, não, de novo?'], [1, 'Paga pelo celular, homem!']] },

        // ------------------------------------------------------------------ PRAIA (areia, calçadão, quiosque)
        { tags: ['praia'], lines: [[0, 'Pega um mate pra mim, vai.'], [1, 'Com limão?'], [0, 'Metade, metade. E um biscoito Globo.'], [1, 'Folgado… mas tá, eu pego.']] },
        { tags: ['praia'], lines: [[0, 'Cadê a canga? Deixei aqui do lado.'], [1, 'O vento levou pra lá, ó.'], [0, 'Ah, não! Corre lá!'], [1, 'Vai você, eu tô no meu bronze.']] },
        { tags: ['praia'], lines: [[0, 'Bora num mergulho?'], [1, 'Tá com bandeira vermelha, olha lá.'], [0, 'Só até o joelho, então.'], [1, 'Até o joelho eu topo.']] },
        { tags: ['praia'], lines: [[0, 'Que sol, hein! Nem uma nuvem.'], [1, 'Passou protetor?'], [0, 'Esqueci em casa.'], [1, 'Amanhã você vai tá igual pimentão.']] },
        { tags: ['praia'], lines: [[0, 'Olha o vendedor de queijo coalho ali!'], [1, 'Chama ele! Com orégano.'], [0, 'Ô, amigo! Dois aqui!'], [1, 'Melhor coisa da praia, sério.']] },
        { tags: ['praia'], lines: [[0, 'Altinha, bora?'], [1, 'Bora, mas não deixa a bola cair no guarda-sol do vizinho.'], [0, 'Aquela vez foi sem querer!'], [1, 'Foi na cabeça do senhor, lembra?']] },
        { tags: ['praia'], lines: [[0, 'Quanto tá a cadeira e o guarda-sol?'], [1, 'Quarenta o par, o barraqueiro disse.'], [0, 'Quarenta?! Fico na canga mesmo.'], [1, 'Areia quente na bunda, aí é contigo.']] },
        { tags: ['praia'], lines: [[0, 'Essa água tá limpinha hoje.'], [1, 'Dá até pra ver os peixinhos.'], [0, 'Peixinho ou plástico?'], [1, 'Não estraga o meu dia, por favor.']] },
        { tags: ['praia'], lines: [[0, 'Mais uma água de coco?'], [1, 'Pede no quiosque, aquele gelado.'], [0, 'E um açaí também?'], [1, 'Hoje a dieta tirou folga.']] },
        { tags: ['praia'], lines: [[0, 'O pôr do sol hoje vai ser lindo.'], [1, 'Fica até o fim? A galera aplaude.'], [0, 'Fico! Depois a gente come um pastel.'], [1, 'Fechou.']] },
        { tags: ['praia'], lines: [[0, 'Tô cheio de areia até a alma.'], [1, 'Tem a ducha ali no calçadão.'], [0, 'Fria?'], [1, 'Gelada. Mas resolve.']] },
        { tags: ['praia', 'chuva'], lines: [[0, 'Ih, fechou o tempo na praia.'], [1, 'Recolhe tudo, recolhe tudo!'], [0, 'E o castelo de areia do menino?'], [1, 'A chuva derruba antes da gente.']] },
        { tags: ['praia', 'noite'], lines: [[0, 'Que barulhinho bom do mar.'], [1, 'Melhor que ventilador.'], [0, 'Bora tomar uma no quiosque?'], [1, 'Só se for de frente pro mar.']] },
        // ------------------------------------------------------------------ PARQUE / PRAÇA
        { tags: ['parque'], lines: [[0, 'Bora uma corrida em volta do lago?'], [1, 'Uma volta só, que eu tô sem fôlego.'], [0, 'É uma volta de três quilômetros.'], [1, 'Então eu te espero aqui no banco.']] },
        { tags: ['parque'], lines: [[0, 'Olha o cachorro daquela moça!'], [1, 'Que fofo! Será que morde?'], [0, 'Tá abanando o rabo.'], [1, 'Vou fazer carinho então.']] },
        { tags: ['parque'], lines: [[0, 'Lembra quando a gente vinha aqui de criança?'], [1, 'O balanço ainda é o mesmo, olha.'], [0, 'Só que agora não cabe a gente.'], [1, 'Fala por você.']] },
        { tags: ['parque'], lines: [[0, 'Tá cheio de pombo hoje.'], [1, 'Culpa do seu Antônio que dá milho.'], [0, 'Ele vem todo dia?'], [1, 'Todo dia, chova ou faça sol.']] },
        { tags: ['parque'], lines: [[0, 'Trouxe o tabuleiro?'], [1, 'Trouxe. Hoje eu te ganho no xadrez.'], [0, 'Você fala isso há dez anos.'], [1, 'Uma hora a sorte vira.']] },
        { tags: ['parque', 'dia'], lines: [[0, 'Que sombra boa essa árvore.'], [1, 'Melhor lugar da praça.'], [0, 'Dá até pra cochilar.'], [1, 'Cochila, eu olho as coisas.']] },
        // ------------------------------------------------------------------ MATA / TRILHA
        { tags: ['mata'], lines: [[0, 'Falta muito pro mirante?'], [1, 'Mais uns vinte minutos de subida.'], [0, 'Você disse isso há meia hora.'], [1, 'A vista compensa, confia.']] },
        { tags: ['mata'], lines: [[0, 'Ouviu esse barulho no mato?'], [1, 'Deve ser mico.'], [0, 'E se for cobra?'], [1, 'Então anda mais rápido.']] },
        { tags: ['mata'], lines: [[0, 'Trouxe água?'], [1, 'Meia garrafa.'], [0, 'Pra nós dois?!'], [1, 'Divide com carinho.']] },
        // ------------------------------------------------------------------ PORTO / ZONA INDUSTRIAL
        { tags: ['porto'], lines: [[0, 'Chegou navio novo hoje cedo.'], [1, 'Vai ter hora extra pra descarregar.'], [0, 'Hora extra é bom.'], [1, 'Bom pro bolso, ruim pras costas.']] },
        { tags: ['porto'], lines: [[0, 'O turno da noite tá puxado.'], [1, 'O encarregado não larga do pé.'], [0, 'Semana que vem melhora.'], [1, 'Você fala isso toda semana.']] },
        { tags: ['porto'], lines: [[0, 'Viu os contêineres que chegaram?'], [1, 'Vi. Dizem que tem coisa errada no meio.'], [0, 'Fala baixo, rapaz.'], [1, 'Eu não falei nada.']] },
        { tags: ['porto'], lines: [[0, 'Bora almoçar na marmita?'], [1, 'Hoje é dia de quentinha da Dona Fátima.'], [0, 'Feijoada?'], [1, 'Sexta é feijoada, hoje é bife.']] },
        // ------------------------------------------------------------------ CENTRO / COMÉRCIO
        { tags: ['centro'], lines: [[0, 'Tô saindo da reunião agora.'], [1, 'Como foi?'], [0, 'Duas horas pra decidir marcar outra reunião.'], [1, 'Clássico.']] },
        { tags: ['centro'], lines: [[0, 'Vou ali no camelô ver uma capinha.'], [1, 'Pechincha que ele baixa.'], [0, 'Dez reais tá bom?'], [1, 'Oferece cinco e fecha em sete.']] },
        { tags: ['centro'], lines: [[0, 'Essa liquidação tá boa, hein.'], [1, 'Tudo pela metade do preço.'], [0, 'Pela metade do dobro, você quer dizer.'], [1, 'Hahaha, tem isso também.']] },
        { tags: ['centro'], lines: [[0, 'Bora um café antes de voltar?'], [1, 'Um expresso rapidinho.'], [0, 'O chefe nem vai notar.'], [1, 'O chefe tá no café também, olha lá.']] },
        { tags: ['centro', 'dia'], lines: [[0, 'Hora do almoço e o restaurante lotado.'], [1, 'Pega um self-service ali.'], [0, 'Aquele que cobra pelo peso?'], [1, 'Não põe feijão que pesa.']] },
        // ------------------------------------------------------------------ BAIRRO RESIDENCIAL
        { tags: ['residencial'], lines: [[0, 'Bom dia, vizinha! Molhando as plantas?'], [1, 'Antes do sol esquentar.'], [0, 'Sua samambaia tá linda.'], [1, 'É o segredo: conversar com ela.']] },
        { tags: ['residencial'], lines: [[0, 'O caminhão do lixo passou?'], [1, 'Passou cedinho.'], [0, 'Ah, não! Esqueci de pôr pra fora.'], [1, 'Agora só quinta-feira.']] },
        { tags: ['residencial'], lines: [[0, 'Teve reunião do condomínio ontem.'], [1, 'E aí? Brigaram de novo?'], [0, 'Por causa da vaga da garagem.'], [1, 'Todo mês a mesma novela.']] },
        { tags: ['residencial'], lines: [[0, 'O seu cachorro latiu a noite toda.'], [1, 'Desculpa, era o gato do vizinho no muro.'], [0, 'De novo aquele gato?'], [1, 'Ele provoca, eu juro.']] },
        // ------------------------------------------------------------------ FAVELA (mais)
        { tags: ['favela'], lines: [[0, 'O mototáxi subiu voando agora.'], [1, 'Aquele ali não tem medo de nada.'], [0, 'Me deixou na porta em dois minutos.'], [1, 'E o coração na boca, né?']] },
        { tags: ['favela'], lines: [[0, 'A tia do salgado já passou hoje?'], [1, 'Passou. Acabou a coxinha.'], [0, 'Sobrou o quê?'], [1, 'Só esfiha. Corre que ainda pega.']] },
        { tags: ['favela'], lines: [[0, 'Caiu a internet de novo.'], [1, 'O gato da laje de baixo desligou.'], [0, 'Vou lá falar com ele.'], [1, 'Leva um refri que ele religa rapidinho.']] },
        { tags: ['favela'], lines: [[0, 'Vai ter festa de aniversário na quadra.'], [1, 'Do filho da Dona Cida?'], [0, 'Esse mesmo. Bolo de três andares.'], [1, 'Vou levar a criançada toda.']] },
        // ------------------------------------------------------------------ o jogador no bairro (a fama dele)
        { tags: ['fama'], lines: [[0, 'Você soube daquele cara que tá aprontando por aqui?'], [1, 'Soube. Dizem que é perigoso.'], [0, 'Melhor nem olhar pra ele.'], [1, 'Fala baixo… vai que ele tá por perto.']] },
        { tags: ['fama'], lines: [[0, 'A polícia passou aqui de novo.'], [1, 'Atrás de quem?'], [0, 'Daquele que todo mundo comenta.'], [1, 'Eu não vi nada, não sei de nada.']] },
        { tags: ['fama'], lines: [[0, 'Teve assalto ali perto ontem.'], [1, 'De novo?! Tá cada vez pior.'], [0, 'Eu agora ando com o celular escondido.'], [1, 'Eu ando sem celular.']] },
        { tags: ['respeito'], lines: [[0, 'Aquele cara ajudou a dona Rosa ontem.'], [1, 'Gente boa, né?'], [0, 'O bairro precisa de mais gente assim.'], [1, 'Tem que dar valor.']] },
        { tags: ['respeito'], lines: [[0, 'Depois que ele chegou, o bairro ficou mais tranquilo.'], [1, 'Pois é, ninguém mexe mais com a gente.'], [0, 'Será que é coincidência?'], [1, 'Melhor não perguntar.']] },
    ],

    // Os lugares com assunto próprio (Dialogues.context).
    PLACES: ['praia', 'parque', 'mata', 'porto', 'centro', 'residencial', 'favela'],
    _fits(s, ctx) { return s.tags.every((t) => ctx[t]) && !(s.no && s.no.some((t) => ctx[t])); },
    // Conversa que cabe agora. ctx: Dialogues.context (booleanos).
    pick(ctx = {}) {
        const ok = this.SCRIPTS.filter((s, i) => this._fits(s, ctx) && !this._recent.includes(i));
        const pool = ok.length ? ok : this.SCRIPTS.filter((s) => !s.tags.length);
        const place = this.PLACES.filter((t) => ctx[t]), here = pool.filter((s) => s.tags.some((t) => place.includes(t)));
        const tagged = pool.filter((s) => s.tags.length);                           // (o que é do lugar/da hora sai mais)
        const r = Math.random();
        const S = here.length && r < 0.75 ? this._pick(here) : tagged.length && r < 0.85 ? this._pick(tagged) : this._pick(pool);
        const i = this.SCRIPTS.indexOf(S);
        this._recent.push(i); if (this._recent.length > this.RECENT) this._recent.shift();
        return S;
    },
    _pick(a) { return a[Math.floor(Math.random() * a.length)]; },

    // FALAS SOLTAS do lugar (quem está sozinho ou à toa: deitado na areia, no banco da praça, esperando): NPCManager._ambient.
    AMBIENT: {
        praia: ['Ai, que delícia esse sol…', 'Olha o mate! Olha o biscoito!', 'Alguém viu meu chinelo?', 'Essa água tá uma delícia!', 'Vou dar só mais um mergulho.', 'Cuidado com a onda, menino!',
            'Passa o protetor aqui nas costas?', 'Que calor! Bora pra água.', 'Tô torrando aqui…', 'Uma água de coco agora caía bem.', 'Ih, molhou a canga!', 'Volta pra areia, que a bandeira tá vermelha!'],
        parque: ['Que sombra gostosa…', 'Vem, Totó! Vem cá!', 'Olha os patos no lago!', 'Mais uma volta e eu paro.', 'Esse banco é o melhor da praça.', 'Pipoca! Quem quer pipoca?'],
        mata: ['Que silêncio bom aqui.', 'Olha o tucano ali!', 'Essa subida acaba comigo…', 'Cuidado com a raiz no caminho.'],
        porto: ['Bora, bora, que o navio não espera!', 'Mais um contêiner…', 'Ô, encarregado! Cadê a empilhadeira?', 'Que cheiro de maresia e óleo.'],
        centro: ['Cadê o ônibus, meu Deus…', 'Tô atrasado pra reunião!', 'Alô? Tô chegando, tô chegando!', 'Capinha, película, carregador!', 'Olha a promoção!'],
        residencial: ['Bom dia, vizinho!', 'Ô, menino, sai da rua que vem carro!', 'Já pus o lixo pra fora.', 'Que barulho é esse no vizinho?'],
        favela: ['Ô, Dona Cida! Bom dia!', 'Olha o gás! Olha o gás!', 'Desce aí, que o mototáxi tá esperando!', 'Faltou água de novo…', 'Bora pra laje mais tarde!'],
        chuva: ['Que chuva, meu Deus!', 'Molhei até a alma.', 'Vai alagar tudo de novo…'],
        noite: ['Tá tarde, vou pra casa.', 'Que noite fresquinha.', 'Cuidado na volta, hein.'],
    },
    ambient(ctx = {}) {
        const L = [];
        for (const t of this.PLACES) if (ctx[t] && this.AMBIENT[t]) L.push(...this.AMBIENT[t]);
        if (ctx.chuva) L.push(...this.AMBIENT.chuva);
        if (ctx.noite && !ctx.praia) L.push(...this.AMBIENT.noite);
        return L.length ? this._pick(L) : null;
    },

    // ------------------------------------------------------------------ DENTRO DAS LOJAS (ShopLife)
    // Por tipo de loja: solo (cliente comentando), queue (na fila / pedindo no balcão), eat (comendo), wait (esperando o pedido) e
    // table (conversas de quem divide a mesa: [[quem, texto], …]).
    SHOP: {
        bakery: {
            queue: ['Me vê dez pãezinhos, bem moreninhos.', 'Um pingado e um pão na chapa, por favor.', 'Tem sonho hoje?', 'Duzentos de mortadela, fatiadinha.', 'Esse pão saiu agora? Tá quentinho?', 'Um café com leite e um pão de queijo.'],
            eat: ['Hmm, esse pão na chapa tá perfeito.', 'O café daqui é o melhor do bairro.', 'Sonho de padaria não tem igual.', 'Ainda tá quentinho, olha a manteiga derretendo.'],
            wait: ['Será que demora o meu misto?', 'Moço, esqueceram meu pingado.'],
            solo: ['O pão subiu de novo, viu?', 'Bom dia! Que cheirinho de pão.', 'Vou levar um bolo de fubá pra casa.'],
            table: [
                [[0, 'Passa o açúcar?'], [1, 'Toma. Você põe três colheres, né?'], [0, 'Quatro. Hoje eu mereço.']],
                [[0, 'Esse pão tá quentinho, prova.'], [1, 'Nossa, saiu do forno agora!'], [0, 'Por isso eu venho cedo.']],
                [[0, 'Divide um sonho comigo?'], [1, 'Só se for o de doce de leite.'], [0, 'Fechado. Metade cada.']],
                [[0, 'Me passa um guardanapo?'], [1, 'Tá todo melado de manteiga, hein.'], [0, 'Pão na chapa é assim mesmo.']],
                [[0, 'Pingado ou café puro?'], [1, 'Pingado, sempre.'], [0, 'Você é tradicional.'], [1, 'Sou de padaria, meu filho.']],
                [[0, 'Quem paga hoje?'], [1, 'Ontem fui eu.'], [0, 'Então hoje é minha vez… Moço, a conta!']],
            ],
        },
        bar: {
            queue: ['Desce uma gelada aí, chefe!', 'Uma porção de calabresa, por favor.', 'Mais uma rodada pra mesa!', 'Pendura essa, que eu pago sexta.', 'Tem torresmo hoje?'],
            eat: ['Essa cerveja tá trincando!', 'Esse torresmo tá sequinho, perfeito.', 'Ô, garçom! Mais uma!'],
            wait: ['Cadê a porção, gente?', 'Garçom! Esqueceu a gente aqui?'],
            solo: ['Que jogo ruim, hein…', 'Juiz ladrão!', 'Amanhã eu acordo cedo… mais uma só.', 'Aumenta o som da TV aí!'],
            table: [
                [[0, 'Saúde!'], [1, 'Saúde! À nossa!'], [0, 'E que venha a próxima.']],
                [[0, 'Viu aquele pênalti?'], [1, 'Não foi nada! Ele se jogou.'], [0, 'Foi pênalti claro, cego!'], [1, 'Depois dessa, pede outra.']],
                [[0, 'Pede mais uma porção?'], [1, 'Calabresa ou frango a passarinho?'], [0, 'As duas. Hoje é sexta.']],
                [[0, 'Rapaz, minha mulher vai me matar.'], [1, 'Avisa que tá no culto.'], [0, 'Com essa música de pagode?']],
                [[0, 'Quem tá devendo a rodada?'], [1, 'Você, que sumiu na última.'], [0, 'Tá bom, tá bom… garçom!']],
                [[0, 'Bota aquele samba!'], [1, 'Essa aí é de chorar.'], [0, 'Canta comigo, vai!']],
            ],
        },
        burger: {
            queue: ['Um X-tudo sem cebola, por favor.', 'Me vê um X-salada e uma Coca.', 'Batata grande, com cheddar!', 'Tem combo hoje?'],
            eat: ['Esse hambúrguer tá muito bom!', 'Pinga molho em tudo, que delícia.', 'A batata tá sequinha.'],
            wait: ['Chama a senha logo, tô morrendo de fome.', 'Qual o número da nossa senha?'],
            solo: ['Fome de leão hoje.', 'Hoje é dia do lixo, liberado.'],
            table: [
                [[0, 'Me dá uma batata sua?'], [1, 'Pega uma só.'], [0, 'Pegou cinco, foi mal.']],
                [[0, 'Passa o ketchup?'], [1, 'Acabou. Usa a maionese verde.'], [0, 'Melhor ainda.']],
                [[0, 'Você vai comer tudo isso?'], [1, 'Vou. E ainda peço sobremesa.']],
            ],
        },
        pizza: {
            queue: ['Uma grande, metade calabresa, metade marguerita.', 'Tem borda recheada?', 'Pra viagem, por favor.'],
            eat: ['Essa pizza tá saindo do forno!', 'Olha esse queijo puxando!', 'Massa fininha, do jeito que eu gosto.'],
            wait: ['Quanto tempo pra pizza?', 'Tá demorando, mas vale a pena.'],
            solo: ['Domingo é dia de pizza.', 'Hoje não tem dieta.'],
            table: [
                [[0, 'Pega o último pedaço.'], [1, 'Não, pode pegar.'], [0, 'Então divide no meio.']],
                [[0, 'Põe ketchup na pizza?'], [1, 'Que heresia!'], [0, 'Eu ponho mesmo.']],
                [[0, 'Pede outra?'], [1, 'Uma doce, de chocolate.'], [0, 'Com morango em cima!']],
            ],
        },
        fit: {
            queue: ['Um suco verde, sem açúcar.', 'Me vê uma salada com frango grelhado.', 'Açaí de quinhentos, com granola.'],
            eat: ['Comida saudável também é gostosa, viu?', 'Esse açaí tá ótimo.'],
            wait: ['Será que tem whey no cardápio?'],
            solo: ['Depois da academia, só proteína.', 'Segunda começo a dieta de verdade.'],
            table: [
                [[0, 'Quantas calorias tem isso?'], [1, 'Não sei e não quero saber.'], [0, 'Melhor assim.']],
                [[0, 'Treinou hoje?'], [1, 'Perna. Não sinto nada.'], [0, 'Amanhã você não levanta.']],
            ],
        },
        italian: {
            queue: ['Mesa para dois, por favor.'],
            eat: ['Essa massa tá al dente, perfeita.', 'O molho tem gosto de casa de vó.', 'Que vinho bom.'],
            wait: ['Garçom, a carta de vinhos, por favor.'],
            solo: ['Lugar bonito, hein.', 'Ocasião especial hoje.'],
            table: [
                [[0, 'Brinda comigo?'], [1, 'A nós.'], [0, 'A nós.']],
                [[0, 'Prova o meu nhoque.'], [1, 'Que delícia… troca comigo?'], [0, 'Nem pensar.']],
                [[0, 'Divide a sobremesa?'], [1, 'Um tiramisù e duas colheres.']],
            ],
        },
        japanese: {
            queue: ['Um combinado de vinte peças, por favor.'],
            eat: ['Esse salmão derrete na boca.', 'Hot roll é o melhor.', 'Muito wasabi! Ai!'],
            wait: ['Será que o temaki demora?'],
            solo: ['Ainda não aprendi a usar o hashi direito.'],
            table: [
                [[0, 'Me ensina a pegar com o hashi?'], [1, 'Segura assim, ó, como lápis.'], [0, 'Caiu de novo…']],
                [[0, 'Pede mais shoyu?'], [1, 'Pouquinho, que é salgado.']],
            ],
        },
        mart: {
            queue: ['Passa no débito.', 'Tem sacola?', 'Esse arroz não tava em promoção?', 'Pode ser em duas vezes?'],
            solo: ['Nossa, tudo caro!', 'Cadê o leite? Mudaram de lugar.', 'Esqueci a lista em casa…', 'Olha o preço do café!'],
            eat: [], wait: [], table: [],
        },
        pharmacy: {
            queue: ['Tem genérico desse aqui?', 'Uma dipirona, por favor.', 'Precisa de receita?', 'Me vê um protetor solar.'],
            solo: ['Essa gripe não passa…', 'Cadê o desconto do CPF?'],
            eat: [], wait: [], table: [],
        },
        clothes: {
            queue: ['Tem esse no tamanho M?', 'Posso experimentar?', 'Parcela em quantas vezes?'],
            solo: ['Será que essa cor fica bem?', 'Tá na promoção essa?', 'Ficou apertado…'],
            eat: [], wait: [], table: [],
        },
        bank: {
            queue: ['Quero sacar, por favor.', 'Vim pagar um boleto.', 'Minha senha bloqueou de novo.'],
            solo: ['Essa fila não anda…', 'O caixa eletrônico tá sem dinheiro de novo.', 'Pegaram a senha preferencial?'],
            eat: [], wait: [], table: [],
        },
        jewelry: {
            queue: ['Posso ver essa aliança?', 'Quanto custa esse cordão?'],
            solo: ['Que brilho! Será que ela vai gostar?', 'Tá caro, mas é pra sempre.'],
            eat: [], wait: [], table: [],
        },
        guns: { queue: ['Quero ver a munição.', 'Tem coldre pra esse modelo?'], solo: ['Calibre bom esse.'], eat: [], wait: [], table: [] },
        drugs: { queue: ['Me vê o de sempre.', 'Tá quanto hoje?'], solo: ['Rápido, que a polícia rodou aqui agora.', 'Ó a contenção lá fora.'], eat: [], wait: [], table: [] },
    },
    SHOP_ALIAS: { bank_branch: 'bank', bank_hq: 'bank' },
    _shop(style) { return this.SHOP[this.SHOP_ALIAS[style] || style] || null; },
    // A fala de um cliente da loja: what = 'queue' | 'eat' | 'wait' | 'solo' (sem fala do tipo: a solta da loja).
    shop(style, what = 'solo') {
        const S = this._shop(style);
        if (!S) return null;
        const L = (S[what] && S[what].length ? S[what] : S.solo) || [];
        return L.length ? this._pick(L) : null;
    },
    // Uma conversa de MESA (os dois da mesma mesa): [[0|1, texto], …] — ou null.
    shopPair(style) {
        const S = this._shop(style);
        return S && S.table && S.table.length ? this._pick(S.table) : null;
    },
    react() { return this.REACT[Math.floor(Math.random() * this.REACT.length)]; },

    // O contexto de agora em volta de (x, z).
    context(g, x, z) {
        const h = g && g.dayNight ? g.dayNight.hour : 12, rain = typeof Weather !== 'undefined' && Weather.cur ? Weather.cur.k : 0;
        const b = typeof CityGrid !== 'undefined' ? CityGrid._blockAtPoint(x, z) : null, bio = b ? b.biome : null;
        let fama = false, respeito = false;
        if (typeof WorldMemory !== 'undefined' && WorldMemory.fameAt) { const F = WorldMemory.fameAt(x, z); fama = F.fear >= 25; respeito = F.respect >= 25; }
        return {
            dia: h >= 6 && h < 18, noite: h >= 19 || h < 5, chuva: rain > 0.3, sol: rain < 0.05 && h >= 8 && h < 17,
            praia: bio === 'beach' || bio === 'resort' || (typeof Footprints !== 'undefined' && !!Footprints._sand && Footprints.isSand(x, z)), favela: (b && b.district === 'favela') || (typeof Standing !== 'undefined' && Standing.inFavela && Standing.inFavela(x, z)),
            centro: bio === 'downtown' || bio === 'commercial', parque: bio === 'park', mata: bio === 'forest', porto: bio === 'port' || bio === 'industrial',
            residencial: bio === 'residential', fama, respeito,
        };
    },
};
