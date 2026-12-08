// ============================================================================
// Dialogues — o que os pedestres CONVERSAM entre si (a roda de conversa: StreetIdle.ChatState). Em vez de frases soltas, conversas de
// verdade: um puxa o assunto, o outro responde, e vai e volta (3 a 5 falas). Quem mais estiver na roda reage (REACT: "Hahaha!", "Verdade.").
//   • SCRIPTS: [{ tags, lines: [[quem, texto], …] }] — quem: 0 (puxou o assunto) ou 1 (respondeu). tags (todas precisam bater):
//     dia · noite · chuva · sol · praia · favela · centro · fama (o jogador fez barulho no bairro) · respeito (o bairro gosta dele).
//   • pick(ctx): sorteia uma conversa que cabe no lugar/hora/tempo, sem repetir as últimas (RECENT).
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
        { tags: [], lines: [[0, 'Esse ônibus não passa nunca!'], [1, 'Quarenta minutos esperando ontem.'], [0, 'E quando passa, vem lotado.'], [1, 'Vou comprar uma bicicleta, sério.']] },
        { tags: [], lines: [[0, 'Tô fazendo regime.'], [1, 'De novo?'], [0, 'Dessa vez é sério. Só salada.'], [1, 'Então me explica esse pastel na sua mão.']] },
        { tags: [], lines: [[0, 'Você acredita em horóscopo?'], [1, 'Não. Mas o meu disse que hoje vai ser bom.'], [0, 'E tá sendo?'], [1, 'Até agora, mais ou menos.']] },
        { tags: [], lines: [[0, 'Meu filho passou na prova!'], [1, 'Que orgulho! Ele estudou muito, né?'], [0, 'Estudou nada, teve sorte mesmo.'], [1, 'Sorte também conta, hein.']] },
        { tags: [], lines: [[0, 'A vizinha reclamou do meu cachorro.'], [1, 'Ele late muito?'], [0, 'Só quando ela canta.'], [1, 'Então o cachorro tem razão.']] },
        { tags: [], lines: [[0, 'Tô pensando em mudar de bairro.'], [1, 'Pra onde?'], [0, 'Sei lá… algum lugar mais tranquilo.'], [1, 'Aqui na cidade? Boa sorte com isso.']] },
        { tags: [], lines: [[0, 'Assistiu a novela?'], [1, 'Assisti! Ela descobriu tudo!'], [0, 'Eu sabia que o irmão era o vilão.'], [1, 'Não conta o final, que eu perdi o resto!']] },
        { tags: [], lines: [[0, 'Me empresta vinte reais?'], [1, 'Você ainda me deve os cinquenta.'], [0, 'Então me empresta setenta e fica tudo certo.'], [1, 'Que matemática é essa?!']] },
        { tags: [], lines: [[0, 'Tô com uma fome…'], [1, 'Tem um podrão ali na esquina.'], [0, 'Aquele que deu dor de barriga no Paulinho?'], [1, 'Esse mesmo. Mas é barato.']] },
        { tags: [], lines: [[0, 'A minha sogra vem passar o mês lá em casa.'], [1, 'O mês inteiro?!'], [0, 'O mês inteiro.'], [1, 'Força, irmão. Força.']] },
        { tags: [], lines: [[0, 'Comprei um carro!'], [1, 'Zero?'], [0, 'Zero de freio, zero de embreagem…'], [1, 'Hahaha! Mas anda?'], [0, 'Na descida, anda.']] },
        { tags: [], lines: [[0, 'Você soube do aumento da passagem?'], [1, 'De novo?!'], [0, 'Semana que vem.'], [1, 'Vou ter que ir a pé pro trabalho.']] },
        { tags: [], lines: [[0, 'Ganhei na rifa da igreja!'], [1, 'Ganhou o quê?'], [0, 'Uma panela de pressão.'], [1, 'Já é alguma coisa!']] },
        { tags: [], lines: [[0, 'Meu primo virou influenciador.'], [1, 'Ganha dinheiro com isso?'], [0, 'Ganha seguidor.'], [1, 'E seguidor paga conta?']] },
        { tags: [], lines: [[0, 'Fui no médico hoje.'], [1, 'E aí?'], [0, 'Ele mandou eu parar de comer fritura.'], [1, 'E você vai parar?'], [0, 'Vou trocar de médico.']] },
        { tags: [], lines: [[0, 'Viu que abriram uma academia ali?'], [1, 'Vi. Me matriculei.'], [0, 'E tá indo?'], [1, 'Paguei. Já é metade do caminho.']] },
        { tags: [], lines: [[0, 'O jogo do bicho deu cabra ontem.'], [1, 'Eu joguei no burro!'], [0, 'Quase, hein.'], [1, 'Quase não paga a conta, né.']] },
        { tags: [], lines: [[0, 'Esse bairro já foi melhor.'], [1, 'Na época do meu avô tinha até cinema.'], [0, 'Hoje tem é buraco na rua.'], [1, 'E fio pendurado em tudo quanto é poste.']] },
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

        // ------------------------------------------------------------------ o jogador no bairro (a fama dele)
        { tags: ['fama'], lines: [[0, 'Você soube daquele cara que tá aprontando por aqui?'], [1, 'Soube. Dizem que é perigoso.'], [0, 'Melhor nem olhar pra ele.'], [1, 'Fala baixo… vai que ele tá por perto.']] },
        { tags: ['fama'], lines: [[0, 'A polícia passou aqui de novo.'], [1, 'Atrás de quem?'], [0, 'Daquele que todo mundo comenta.'], [1, 'Eu não vi nada, não sei de nada.']] },
        { tags: ['fama'], lines: [[0, 'Teve assalto ali perto ontem.'], [1, 'De novo?! Tá cada vez pior.'], [0, 'Eu agora ando com o celular escondido.'], [1, 'Eu ando sem celular.']] },
        { tags: ['respeito'], lines: [[0, 'Aquele cara ajudou a dona Rosa ontem.'], [1, 'Gente boa, né?'], [0, 'O bairro precisa de mais gente assim.'], [1, 'Tem que dar valor.']] },
        { tags: ['respeito'], lines: [[0, 'Depois que ele chegou, o bairro ficou mais tranquilo.'], [1, 'Pois é, ninguém mexe mais com a gente.'], [0, 'Será que é coincidência?'], [1, 'Melhor não perguntar.']] },
    ],

    // Conversa que cabe agora. ctx: { dia, noite, chuva, sol, praia, favela, centro, fama, respeito } (booleanos).
    pick(ctx = {}) {
        const ok = this.SCRIPTS.filter((s, i) => s.tags.every((t) => ctx[t]) && !this._recent.includes(i));
        const pool = ok.length ? ok : this.SCRIPTS.filter((s) => !s.tags.length);
        const tagged = pool.filter((s) => s.tags.length);                           // (o que é do lugar/da hora sai mais)
        const S = tagged.length && Math.random() < 0.45 ? tagged[Math.floor(Math.random() * tagged.length)] : pool[Math.floor(Math.random() * pool.length)];
        const i = this.SCRIPTS.indexOf(S);
        this._recent.push(i); if (this._recent.length > this.RECENT) this._recent.shift();
        return S;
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
            praia: bio === 'beach', favela: (b && b.district === 'favela') || (typeof Standing !== 'undefined' && Standing.inFavela && Standing.inFavela(x, z)),
            centro: bio === 'downtown' || bio === 'commercial', fama, respeito,
        };
    },
};
