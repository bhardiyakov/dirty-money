// ============================================================================
// TalkLines — mais conversa para o Talk (npc/Talk.js): o triplo de falas, no tom da rua dos livros-referência (a quebrada, a cadeia,
// o bicho, a delegacia, o proceder) — e CINCO ASSUNTOS NOVOS, que mexem no jogo:
//   • gossip (a FOFOCA da rua: quem caiu, quem cagueta, quem perguntou de você) — bem respondida, às vezes entrega o X9 da sua rede;
//   • deal (o PAPO DE NEGÓCIO: "tô sabendo de um corre…") — topar abre a pista de um esquema (crime/Esquemas.js);
//   • proceder (o CÓDIGO: "aqui quem cagueta não dura") — concordar é ter proceder; deboche vira briga;
//   • grudge (a MÁGOA: a pessoa lembra que você a destratou — Bonds) — pedir desculpa zera a conta;
//   • bond (a AMIZADE: "anota meu número") — aceitar põe a pessoa na sua rede (npc/Bonds.js).
// As tags seguem o Talk: lugar/hora (Dialogues.context), papel (Speakers) e fama (temido/respeitado).
// ============================================================================

(() => {
    const L = (k, tags, ...ts) => { for (const t of ts) Talk.REMARKS.push(tags ? { k, t, tags } : { k, t }); };

    // ------------------------------------------------------------------ comentários
    L('opinion', null,
        'Tá tudo caro. Pão, gás, passagem… só salário que não sobe.', 'Meu primo foi pra São Paulo e voltou dizendo que lá é pior.',
        'Essa cidade não dorme, né? Sempre tem alguém na rua.', 'Hoje em dia ninguém confia em ninguém.', 'Tem dia que eu acho que essa cidade vai acabar.',
        'O jornal só mostra desgraça. Liga a TV e é tiro.', 'A gente trabalha a semana inteira e o dinheiro some na sexta.', 'Antigamente a vizinhança era unida.',
        'Fila do posto de saúde tava dando a volta no quarteirão.', 'Esse povo de terno só aparece aqui pra pedir voto.', 'O busão hoje veio tão cheio que eu vim pendurado.',
        'O aluguel subiu de novo. Daqui a pouco moro na rua.', 'Tem muita gente boa nessa cidade, só não aparece no jornal.', 'Meu sonho é abrir um barzinho e viver de boa.',
        'Ganhar dinheiro honesto tá cada vez mais difícil.', 'Quem tem padrinho não morre pagão, né?', 'Futebol de várzea é que é futebol de verdade.',
        'Domingo de churrasco na laje não tem preço.', 'Tô há duas horas esperando esse ônibus.', 'O dinheiro tá curto pra todo mundo esse mês.',
        'Já viu como os gringos olham pra cidade? Acham tudo lindo.', 'A cidade é bonita, o problema é quem manda nela.', 'Esse calçadão tá todo esburacado.',
        'O preço da carne tá um assalto.', 'O mercado da esquina fecha cada vez mais cedo.', 'Se chover mais um pouco a rua de baixo vira rio.');
    L('opinion', ['noite'], 'De noite a cidade é outra, né?', 'Essa hora só tem doido e polícia na rua.', 'Lua bonita hoje. Mas melhor não ficar dando bobeira.', 'O bar da esquina fecha às duas e ainda tem gente.');
    L('opinion', ['dia'], 'Bom dia, hein! Calor desses, só água de coco.', 'Sol de rachar e eu de calça jeans.', 'Hoje tá daqueles dias que dá vontade de não trabalhar.');
    L('opinion', ['chuva'], 'Chuva assim e a prefeitura nem aí.', 'Molhou tudo, até a alma.', 'Com essa chuva o morro desce, pode escrever.');
    L('opinion', ['favela'], 'Aqui tem lei, só não é a do governo.', 'Baile esse fim de semana vai ser o maior do ano.', 'A creche nova foi o pessoal daqui que levantou, não foi prefeito não.',
        'A molecada daqui joga bola melhor que muito profissional.', 'Quando a polícia sobe, é tiro pra todo lado e a gente no meio.', 'Na quebrada todo mundo se conhece. Todo mundo.',
        'Laje é a varanda do pobre, e é a melhor vista da cidade.', 'A dona do bar fia pra quem é de confiança.');
    L('opinion', ['centro'], 'No centro só tem pressa. Ninguém olha pra ninguém.', 'Cuidado com celular na mão aqui, hein.', 'Esses prédios aí são só firma de fachada, aposto.',
        'O fórum tá sempre lotado. Muita gente devendo pra justiça.', 'Engravatado também rouba. Só que com caneta.');
    L('opinion', ['praia'], 'Praia lotada, mas o mar tá limpinho.', 'O vendedor de mate já passou três vezes.', 'Fim de tarde aqui é a melhor coisa da cidade.');
    L('opinion', ['porto'], 'No porto entra e sai de tudo. De tudo mesmo.', 'Container sem fiscal é o que mais tem aqui.', 'O cheiro do porto não sai da roupa.');
    L('opinion', ['policial'], 'Tá tranquilo hoje. Graças a Deus.', 'Salário de polícia não paga nem o colete.', 'A gente arrisca a vida e ninguém agradece.',
        'O comandante quer número no fim do mês. Número.', 'Viatura com pneu careca e a gente correndo atrás de moto.');
    L('opinion', ['traficante'], 'A firma não para, nem domingo.', 'Os home passaram mais cedo. Agora tá liberado.', 'O movimento hoje tá bom, graças a Deus.',
        'Aqui a gente não mexe com morador. Morador é sagrado.', 'Tem gente de fora querendo crescer o olho na nossa área.');
    L('opinion', ['atendente'], 'O patrão só pensa em lucro, nem ar-condicionado tem.', 'Trabalho aqui faz cinco anos e nunca tive férias.', 'Cliente educado tá em falta hoje.');
    L('opinion', ['motorista'], 'Esses motoboys cortam tudo, né?', 'Já levei três multas esse mês. Três!', 'Radar novo na avenida, cuidado.', 'Semáforo aqui demora uma vida.');
    L('opinion', ['evento'], 'Isso aqui é a melhor coisa da semana!', 'O DJ hoje tá inspirado!', 'Aqui ninguém pergunta de onde tu vem.');
    L('opinion', ['figurante'], 'Vendo de tudo um pouco pra levar o pão pra casa.', 'Ontem o rapa levou minha mercadoria toda.', 'Turista paga em dólar e nem pechincha.');

    // ------------------------------------------------------------------ pedidos
    L('ask', null, 'Tem um trocado pra inteirar a passagem?', 'Sabe que horas são?', 'Me empresta o celular rapidinho? Só uma ligação.', 'Sabe onde fica a farmácia 24 horas?',
        'Viu um cachorro caramelo passar por aqui?', 'Me ajuda a empurrar o carro? Morreu a bateria.', 'Sabe se esse ônibus passa no centro?', 'Tem isqueiro?',
        'Pode tirar uma foto minha aqui?', 'Sabe se tá tendo vaga de emprego por aí?', 'Me dá uma informação? Tô perdido.', 'Tu conhece algum advogado bom e barato?');
    L('ask', ['favela'], 'Vai no baile hoje? Me leva junto.', 'Tu sabe se o mototáxi tá rodando?', 'Me ajuda a subir essas compras? A escada não acaba.');
    L('ask', ['noite'], 'Tá sabendo de alguma festa hoje?', 'Me acompanha até o ponto? Tá escuro.');
    L('ask', ['policial'], 'Documento, por favor. Só rotina.', 'Viu alguém correndo pra lá?', 'Mora por aqui?', 'Pra onde o senhor tá indo a essa hora?');
    L('ask', ['traficante'], 'Tu é de onde? Nunca te vi aqui.', 'Veio pelo quê? Fala o papo reto.', 'Quer trabalhar? Tem vaga de vapor.');
    L('ask', ['atendente'], 'Vai pagar no débito ou no crédito?', 'Quer sacolinha? É dez centavos.', 'CPF na nota?');
    L('ask', ['cliente'], 'Esse aí tá na promoção, você sabe?', 'Guarda meu lugar na fila rapidinho?');
    L('ask', ['motorista'], 'Ô, parceiro, sabe chegar na rodoviária?', 'Tem posto aqui perto?');
    L('ask', ['figurante'], 'Leva três por dez, vai? Último do dia.', 'Quer uma água gelada? Dois reais.');

    // ------------------------------------------------------------------ gentilezas
    L('nice', null, 'Bonita a sua roupa, hein!', 'Você tem cara de gente boa.', 'Que dia bom pra encontrar gente educada.', 'Fica com Deus, viu?', 'Bom te ver por aqui.',
        'Toma, sobrou um salgado aqui.', 'Você me lembra meu filho. Se cuida.', 'Gente como você tá em falta.', 'Precisando de alguma coisa, é só chamar.');
    L('nice', ['favela'], 'Tu é daqui, né? Te vejo sempre. Pode contar comigo.', 'Minha mãe falou bem de você.', 'Aqui tu tá em casa.');
    L('nice', ['respeitado'], 'Obrigado pelo que você fez pela rua.', 'O bairro gosta de você, sabia?', 'Sua mãe deve ter orgulho.');
    L('nice', ['atendente'], 'Pra você eu faço um desconto.', 'Tem um café ali, se quiser.');
    L('nice', ['evento'], 'Tu é animado, hein! Gostei de tu!', 'Bora dançar, a noite é uma criança!');

    // ------------------------------------------------------------------ medo
    L('fear', ['armado'], 'Calma, calma… eu não vi nada.', 'Por favor, eu tenho filho pequeno.', 'Pode levar, pode levar.', 'Abaixa isso, pelo amor de Deus.');
    L('fear', ['temido'], 'Você é aquele cara… que todo mundo fala?', 'Eu não quero problema contigo, tá?', 'Desculpa, tô só passando.', 'Minha mãe mandou não falar com você.');
    L('fear', ['noite'], 'Ai, que susto! Pensei que era assalto.', 'Não chega assim de repente, moço.');
    L('fear', ['policial', 'temido'], 'O senhor… o senhor tá limpo, né? Só pergunto.');

    // ------------------------------------------------------------------ respeito
    L('respect', ['respeitado'], 'Você tem proceder. Isso aqui não se compra.', 'Já ouvi falar de você. Coisa boa.', 'Tu é sujeito homem, todo mundo sabe.',
        'Aqui tu tem consideração, pode ter certeza.', 'O pessoal fala que tu é de palavra.', 'Tu ajudou minha tia aquele dia. Não esqueço.');
    L('respect', ['favela', 'respeitado'], 'Salve, salve! A quebrada te considera.', 'Tu é cria daqui. Isso é pra sempre.');
    L('respect', ['traficante', 'respeitado'], 'Os irmão falaram bem de você.', 'Tu tem moral aqui, pode circular.');
    L('respect', ['policial', 'respeitado'], 'Bom ver gente de bem na rua.', 'Se todo mundo fosse igual você, a gente nem precisava trabalhar.');
    L('respect', ['temido'], 'Com todo respeito, chefe.', 'O senhor manda, a gente obedece.');

    // ------------------------------------------------------------------ provocações
    L('provoke', null, 'Que é que tu tá olhando?', 'Perdeu alguma coisa aqui?', 'Tá me encarando por quê?', 'Essa tua cara não me é estranha… de delegacia.',
        'Ih, olha o playboy perdido.', 'Tá se achando, hein?');
    L('provoke', ['noite'], 'Essa hora na rua? Tá procurando confusão.', 'Volta pra casa, mané, que a noite é dos crias.');
    L('provoke', ['favela'], 'Tu não é daqui. Dá pra ver de longe.', 'Aqui tu não manda nada, não.');
    L('provoke', ['esquentado'], 'Encosta em mim pra tu ver.', 'Tu é corajoso só com a boca.', 'Fala grosso comigo não, que eu não sou tua mãe.');
    L('provoke', ['motorista'], 'Atravessa direito, ô animal!', 'Quer morrer? Sai da pista!');

    // ------------------------------------------------------------------ ameaças (o hostil)
    L('threat', ['hostil'], 'Tu tá na área errada, parceiro.', 'Aqui quem passa paga pedágio.', 'Some daqui antes que eu me irrite.', 'Tu tem cara de X9.',
        'Passa o celular e vai embora inteiro.', 'Tu tá devendo alguma coisa pra alguém daqui?', 'Vou contar até três.', 'Lembra da minha cara, que eu lembro da tua.');
    L('threat', ['traficante'], 'Sem foto aqui. Guarda o celular.', 'Vacilou, tu vai ser cobrado.', 'Tá com cheiro de polícia, tu.', 'Aqui não tem segunda chance.');

    // ------------------------------------------------------------------ FOFOCA (gossip): a rua fala
    L('gossip', null, 'Tá sabendo? Prenderam o filho da Dona Lurdes ontem.', 'Dizem que tem X9 na quebrada. Ninguém sabe quem é.',
        'Ouvi dizer que o dono do mercado paga a polícia pra não ser roubado.', 'O cara da oficina tá desmontando carro de madrugada, todo mundo sabe.',
        'Tão falando que a polícia tá com escuta em tudo quanto é celular.', 'Sabe o vereador? Pegaram ele com dinheiro na cueca.', 'O bicheiro da praça trocou de banca. Deu briga.',
        'Fiquei sabendo que tem gente procurando um cara com a tua descrição…', 'O delegado novo tá prendendo até sombra.', 'A mulher do sargento tem carro importado. Com salário de sargento?',
        'Disseram que um túnel apareceu do lado do banco lá do centro. Nunca acharam o dinheiro.', 'O fulano saiu da cadeia ontem e já tá na rua de novo.');
    L('gossip', ['favela'], 'Os irmão fizeram debate ontem. O cara foi cobrado.', 'Teve salve novo, é pra ninguém roubar morador.', 'O baile foi suspenso por causa da operação.',
        'Tão dizendo que tem gente da outra firma querendo tomar a boca de cima.');
    L('gossip', ['centro'], 'Aquele escritório ali lava dinheiro de político, todo mundo sabe.', 'Prenderam um doleiro no prédio da esquina. Saiu no jornal.');
    L('gossip', ['policial'], 'Tem colega meu levando arrego, mas não sou eu, hein.', 'A corregedoria tá de olho no batalhão.', 'O delegado tá montando uma operação grande. Fica longe da zona norte.');
    L('gossip', ['traficante'], 'Tem um cara aí abrindo a boca pros home. A gente vai descobrir.', 'O gerente da boca de baixo rodou. Alguém entregou.');
    L('gossip', ['atendente'], 'O patrão daqui tem outra loja só de fachada.', 'Toda semana vem um cara de terno buscar um envelope com o patrão.');

    // ------------------------------------------------------------------ NEGÓCIO (deal): o papo que abre esquema
    L('deal', null, 'Tô sabendo de um corre bom. Tu tem dinheiro pra investir?', 'Conheço um cara que conhece um cara… tu entende.', 'Quer ganhar um dinheiro fácil? Fácil, mas não limpo.',
        'Tem uma casa pra alugar do lado do banco. Só tô falando.', 'Caminhão de carga passa toda semana sem escolta. Só tô dizendo.', 'Se tu tiver contato, eu tenho a mercadoria.');
    L('deal', ['favela'], 'A firma tá precisando de gente de confiança.', 'Tem um esquema de celular na cadeia que dá dinheiro.');
    L('deal', ['porto'], 'Container chega e ninguém abre. Ninguém.', 'Tem carga parada no porto esperando dono.');
    L('deal', ['centro'], 'Empresa de fachada é o melhor negócio do mundo. Ninguém fiscaliza.', 'Conheço um contador que faz milagre com nota fiscal.');
    L('deal', ['traficante'], 'Tu tem cara de quem sabe fazer dinheiro. Conversa com o gerente.', 'Tem consignado pra quem é de confiança.');
    L('deal', ['motorista'], 'Faço frete de tudo, sem perguntar o que tem na caixa.', 'Precisando de motorista pra um trampo, me chama.');

    // ------------------------------------------------------------------ PROCEDER: o código da rua
    L('proceder', null, 'Palavra dada é palavra cumprida.', 'Quem cagueta não dura, todo mundo sabe.', 'Na rua, o que vale é a consideração.', 'Mexer com trabalhador é covardia.',
        'Ladrão que rouba ladrão…', 'Dívida a gente paga. Nem que seja com juros.', 'Quem não tem proceder não tem nada.', 'Pobre ajudando pobre, é assim que se vive.');
    L('proceder', ['favela'], 'Aqui morador é sagrado. Quem mexe, paga.', 'Na quebrada a gente resolve na conversa primeiro.', 'Criança e velho a gente respeita. Sempre.',
        'Quem chega de fora tem que pedir licença.');
    L('proceder', ['traficante'], 'Aqui tem disciplina. Vacilou, é cobrado.', 'O certo é o certo, mesmo que doa.', 'Irmão não abandona irmão na cadeia.');
    L('proceder', ['policial'], 'Lei é lei. Mas a rua tem a dela também.', 'Polícia que mexe com morador inocente não presta.');

    // ------------------------------------------------------------------ MÁGOA (grudge): a pessoa lembra de você
    L('grudge', null, 'Tu de novo? Lembro muito bem da última vez.', 'Olha quem voltou… o grosso.', 'Ainda tô esperando teu pedido de desculpa.', 'Tu me tratou mal aquele dia. Não esqueci.',
        'Ih, o mal-educado. Que tu quer agora?', 'Nem vem que eu lembro da tua cara.');
    L('grudge', ['favela'], 'Aqui todo mundo sabe o que tu fez comigo.', 'Tu me humilhou na frente de todo mundo, lembra?');

    // ------------------------------------------------------------------ AMIZADE (bond): anota meu número
    L('bond', null, 'Gostei de tu, de verdade. Anota meu número aí.', 'Tu é gente boa. Qualquer coisa, me chama.', 'Sabe que é difícil achar gente de confiança? Toma meu contato.',
        'Vamos manter contato. Eu conheço muita gente.', 'Se precisar de alguma coisa, eu tô aqui. Sério.', 'Tu tem proceder. Gosto de gente assim perto de mim.');
    L('bond', ['policial'], 'Você é diferente. Fica com meu número, pode ser útil um dia.');
    L('bond', ['traficante'], 'Tu é sujeito homem. Grava meu contato, mas não espalha.');
    L('bond', ['atendente'], 'Cliente assim a gente quer por perto. Anota meu zap.');
    L('bond', ['motorista'], 'Precisar de carona ou de qualquer coisa, me liga.');

    // ------------------------------------------------------------------ o que o jogador responde (mais jeitos de dizer)
    const R = (o, k, ...ts) => { const A = Talk.REPLIES[o]; A[k] = (A[k] || []).concat(ts); };
    R('agree', 'opinion', 'Assino embaixo.', 'Tu tá certo demais.', 'Papo reto.', 'É isso aí, sem tirar nem pôr.', 'Nem me fala.', 'Pior que é a mais pura verdade.');
    R('agree', 'ask', 'Tranquilo, deixa comigo.', 'Na hora.', 'Fechou, eu ajudo.', 'Pode contar comigo.');
    R('agree', 'nice', 'Igualmente, viu?', 'Brigadão, de coração.', 'Que bom ouvir isso.', 'Tamo junto.');
    R('agree', 'fear', 'Ninguém vai te fazer mal.', 'Calma, tá tudo bem.', 'Pode ir em paz.');
    R('agree', 'respect', 'É nós.', 'Consideração é tudo.', 'Faço o que é certo.', 'Valeu pelo reconhecimento.');
    R('agree', 'provoke', 'Sem neurose, irmão.', 'Não quero treta.', 'Já tô saindo, fica tranquilo.', 'Tô na minha.');
    R('agree', 'threat', 'Tô na paz, juro.', 'Só tô de passagem, chefia.', 'Não vim causar.', 'Respeito a área.');
    R('disagree', 'opinion', 'Discordo, mas respeito.', 'Não é bem assim.', 'Aí tu viajou.', 'Tu tá errado nessa.', 'Não vejo desse jeito, não.', 'Sei não, hein.');
    R('disagree', 'ask', 'Tô sem, foi mal.', 'Hoje não rola.', 'Pede pra outro.', 'Tô com pressa.');
    R('disagree', 'nice', 'Não precisa.', 'Tá, tá.', 'Hmm.', 'Pode guardar pra você.');
    R('disagree', 'fear', 'Não tem nada de calma.', 'Fica quieto aí.', 'Não me interessa.');
    R('disagree', 'respect', 'Não sou nada disso.', 'Tu me confundiu.', 'Não fiz por ninguém.', 'Deixa isso pra lá.');
    R('disagree', 'provoke', 'Tô olhando, e daí?', 'Problema meu.', 'Não te devo satisfação.', 'Tu que tá encarando.');
    R('disagree', 'threat', 'Aqui não tem dono.', 'Tu não manda em mim.', 'Vou onde eu quiser.', 'Pedágio é o caramba.');
    R('praise', 'opinion', 'Tu fala bonito, hein!', 'Gostei do papo.', 'Tu é sábio, sabia?', 'Que figura tu é!', 'Papo de gente inteligente.', 'Adorei tua opinião.');
    R('praise', 'ask', 'Pra gente boa assim, sempre.', 'Tu pede com educação, dá gosto.', 'Só porque tu é simpático.', 'Com prazer, viu?');
    R('praise', 'nice', 'Tu é um anjo.', 'Gente como você melhora a cidade.', 'Fiquei até sem graça.', 'Que coração bom.');
    R('praise', 'fear', 'Tu é corajoso de falar comigo.', 'Relaxa, tu é gente fina.', 'Gostei de tu, pode ficar tranquilo.');
    R('praise', 'respect', 'Respeito é recíproco.', 'Tu também tem moral comigo.', 'Gente como tu é rara.', 'Vamos fortalecer.');
    R('praise', 'provoke', 'Tu tem atitude, gostei.', 'Sangue no olho, hein? Respeito.', 'Tu é dos meus.', 'Gosto de gente com coragem.');
    R('praise', 'threat', 'Tu é o dono, eu respeito.', 'Tua área, tuas regras.', 'Sou fã do teu trabalho, mano.', 'Tamo junto, firmeza.');
    R('mock', 'opinion', 'Papo de bêbado.', 'Ninguém liga.', 'Que bobagem.', 'Fala menos, vai.', 'Tu não sabe de nada.', 'Fala sério, que papo fraco.');
    R('mock', 'ask', 'Se vira.', 'Arruma um emprego.', 'Tem cara de pedinte.', 'Vai pedir pro bispo.');
    R('mock', 'nice', 'Puxa-saco.', 'Tá querendo o quê?', 'Bajulação não cola.', 'Me poupe.');
    R('mock', 'fear', 'Treme, treme.', 'Que medroso!', 'Vai chorar?');
    R('mock', 'respect', 'Fã clube, é?', 'Vai lamber outro.', 'Que papo de baba-ovo.', 'Me esquece.');
    R('mock', 'provoke', 'Tu é palhaço?', 'Late mais alto.', 'Cachorro que late não morde.', 'Vai pra casa, moleque.');
    R('mock', 'threat', 'Tô morrendo de medo, olha.', 'Tu é piada.', 'Valentão de esquina.', 'Chama teu chefe, que tu não resolve.');
    // os assuntos novos
    const N = {
        gossip: { agree: ['Não duvido nada.', 'Rapaz… faz sentido.', 'Essa cidade é assim mesmo.', 'Tô sabendo.'], disagree: ['Isso é mentira.', 'Fofoca não é comigo.', 'Não acredito nisso.', 'Tu escuta demais.'],
            praise: ['Tu sabe das coisas, hein! Conta mais.', 'Tu é bem informado!', 'Que bom ter alguém de olho.', 'Continua me contando, tu é gente boa.'], mock: ['Vai cuidar da tua vida.', 'Fofoqueiro.', 'Língua grande, hein.', 'Quem fala demais dá bom dia a cavalo.'] },
        deal: { agree: ['Me conta mais.', 'Tô dentro, se for bom.', 'Fala baixo e me explica.', 'Interessa. Quem tá no esquema?'], disagree: ['Tô fora.', 'Não me mete nisso.', 'Isso dá cadeia.', 'Prefiro dormir tranquilo.'],
            praise: ['Tu tem visão, hein!', 'Gosto de gente que pensa grande.', 'Tu é esperto, parceiro.', 'Isso é cabeça de empresário.'], mock: ['Tu é polícia, é?', 'Papo de golpista.', 'Vai cair sozinho.', 'Tu não tem nem onde cair morto.'] },
        proceder: { agree: ['É o certo.', 'Assim que é.', 'Sem proceder não é ninguém.', 'Palavra de homem.'], disagree: ['Proceder não enche barriga.', 'Cada um por si.', 'Isso é papo antigo.', 'Regra é pra quebrar.'],
            praise: ['Tu é dos antigos, respeito.', 'Isso é sabedoria.', 'Falou bonito.', 'Gosto de quem tem palavra.'], mock: ['Papo de cadeia.', 'Proceder? Hahaha.', 'Vai pregar na igreja.', 'Tu acha que é juiz?'] },
        grudge: { agree: ['Foi mal aquele dia. De verdade.', 'Tu tem razão. Me desculpa.', 'Errei contigo. Desculpa aí.', 'Vacilei. Sem desculpa.'], disagree: ['Tu mereceu.', 'Nem lembro de tu.', 'Superou não, né?', 'Problema teu.'],
            praise: ['Tu é maior que isso. Me perdoa.', 'Gente boa como tu perdoa, né?', 'Vamos zerar? Tu é dos bons.'], mock: ['Chora mais.', 'E vou fazer de novo.', 'Guarda rancor, guarda.'] },
        bond: { agree: ['Anotado. Tamo junto.', 'Fechou, salva o meu também.', 'Bora manter contato.', 'Pode contar comigo também.'], disagree: ['Deixa pra lá.', 'Não sou de ter amigo.', 'Melhor não.', 'Não ando com ninguém.'],
            praise: ['Que honra! Salvo agora.', 'Tu é gente rara. Fechou.', 'Amizade de verdade, gostei.', 'Isso aí, consideração é tudo.'], mock: ['Pra quê? Tu é ninguém.', 'Não ando com mané.', 'Teu número vai pro lixo.'] },
    };
    for (const k in N) for (const o in N[k]) R(o, k, ...N[k][o]);

    // como o pedestre recebe os assuntos novos
    Object.assign(Talk.OUTCOME, {
        gossip: { agree: 'good', disagree: 'argue', praise: 'great', mock: 'insult' },
        deal: { agree: 'deal', disagree: 'meh', praise: 'great', mock: 'insult' },
        proceder: { agree: 'great', disagree: 'argue', praise: 'good', mock: 'insult' },
        grudge: { agree: 'calm', disagree: 'insult', praise: 'calm', mock: 'insult' },
        bond: { agree: 'bond', disagree: 'meh', praise: 'bond', mock: 'insult' },
    });
    // e o que ele diz de volta (mais reações)
    const X = (k, ...ts) => { Talk.REACT[k] = (Talk.REACT[k] || []).concat(ts); };
    X('great', 'Tu é dos bons, viu?', 'Gostei de tu, de verdade.', 'Coisa rara gente assim.', 'Que conversa boa!', 'Consideração total!');
    X('good', 'Pois é!', 'Tu entende das coisas.', 'Viu? Eu não tô louco.', 'Falou e disse.');
    X('meh', 'Tá certo.', 'Cada um sabe de si.', 'Hum.', 'Ok, então.');
    X('argue', 'Tu não sabe o que tá falando.', 'Vai pesquisar antes de falar.', 'Que cabeça dura!', 'Discute com a parede, então.');
    X('calm', 'Tá bom… passou.', 'Beleza, mas fica esperto.', 'Hoje eu tô de bom humor.');
    X('insult', 'Fala de novo, fala!', 'Tu tá maluco?!', 'Me respeita, rapaz!');
    X('flee', 'Me deixa em paz!', 'Polícia! Polícia!');
    X('fight', 'Vem pro soco, vem!', 'Agora tu apanha!');
    X('offended', 'Que gente mal-educada.', 'Hunf.');
    X('ignored', 'Ah, me ignorando, é?', 'Fala com as paredes então…');
    X('deal', 'Fechou. Fica de olho que eu te passo o resto.', 'Tu é dos meus. Vou te contar como é…', 'Papo reto: é dinheiro certo, se ninguém abrir a boca.');
    X('bond', 'Fechou! Te ligo.', 'Agora tu tem um amigo aqui.', 'Salvei. Qualquer coisa, grita.', 'Isso é amizade de verdade.');
    X('sorry', 'Tá… desculpa aceita. Zerou.', 'Beleza. Ficou no passado.', 'Ok. Mas não repete, hein.');
    X('nobond', 'Tua agenda tá cheia, hein? Fica pra próxima.', 'Tu já tem amigo demais.');
})();
