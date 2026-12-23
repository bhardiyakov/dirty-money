// ============================================================================
// AnimCatalog — o CATÁLOGO de todas as animações dos personagens (jogador e NPCs), para revisar e ajustar: a aba ANIMAÇÕES do modo dev
// (src/tools/DevAnim.js: toca qualquer clipe no jogador ou num NPC de teste, quadro a quadro) e a página animacoes.html (todos os
// quadros-chave de cada clipe, numerados, desenhados pelo próprio gerador).
//
// A LISTA NÃO É À MÃO: os nomes vêm do gerador (tools/asset_baker/generator/NpcGenAnims.js → CLIPS, pedido ao Worker do guarda-roupa:
// 'clipList') e as armas de cada um, dos atlas assados (assets/baked/npc-data.json: os clipes do jogador e de cada tipo). Aqui fica só o
// que o código não sabe: o NOME em português e a CATEGORIA de cada clipe. Clipe novo no gerador sem entrada aqui aparece em OUTROS.
//
// Uma animação é chamada por CHAVE "clipe:arma" (walk:pistol) e um quadro por "clipe:arma #i" (i = o quadro-chave do gerador, de 0) —
// o mesmo número na página e na aba do modo dev.
// ============================================================================

const AnimCatalog = {
    // [categoria, [clipe, nome]...] na ordem em que aparecem
    GROUPS: [
        ['Parado e andando', [
            ['idle', 'Parado (respiração)'], ['walk', 'Andar'], ['run', 'Correr'], ['sprint', 'Disparada'], ['walk_up', 'Subindo ladeira'],
            ['climb', 'Escalando encosta'], ['limp', 'Mancando (ferido)'], ['walk_old', 'Andar de idoso'], ['walk_swag', 'Andar gingado'],
            ['walk_drunk', 'Andar bêbado'], ['walk_phone', 'Andar no celular'], ['walk_umb', 'Andar de guarda-chuva'], ['idle_umb', 'Parado de guarda-chuva'],
            ['idle_look', 'Parado olhando em volta'], ['idle_stretch', 'Parado se espreguiçando'], ['idle_watch', 'Parado olhando o relógio'],
        ]],
        ['Carregando peso', [
            ['idle_hold', 'Parado segurando (caixa)'], ['walk_hold', 'Andar segurando'], ['run_hold', 'Correr segurando'],
            ['idle_pull', 'Parado puxando (carrinho)'], ['walk_pull', 'Andar puxando'], ['idle_heavy', 'Parado com peso'],
            ['walk_heavy', 'Andar com peso'], ['run_heavy', 'Correr com peso'],
        ]],
        ['Tático (jogador)', [
            ['crouch', 'Agachado'], ['sneak', 'Andar agachado (furtivo)'], ['cover', 'Na cobertura'], ['crouch_aim', 'Mirando agachado'],
            ['crouch_shoot', 'Atirando agachado'], ['strafe', 'Passo lateral mirando'], ['roll', 'Rolamento de esquiva'], ['vault', 'Pular obstáculo'],
        ]],
        ['Armas de fogo', [
            ['draw', 'Sacar a arma'], ['aim', 'Mirar'], ['shoot', 'Atirar'], ['holdup', 'Render alguém (assalto)'],
        ]],
        ['Corpo a corpo', [
            ['punch', 'Direto de direita'], ['punchL', 'Jab de esquerda'], ['hook', 'Gancho'], ['uppercut', 'Uppercut'], ['elbow', 'Cotovelada'],
            ['knee', 'Joelhada'], ['kick', 'Chute'], ['roundhouse', 'Chute giratório'], ['power', 'Soco forte (segurar o ataque)'], ['flykick', 'Voadora (correndo)'], ['swing', 'Golpe de taco/cassetete'], ['stab', 'Facada'],
            ['baton_idle', 'Parado de cassetete'], ['baton_walk', 'Andar de cassetete'], ['takedown', 'Mata-leão (derrubar por trás)'],
        ]],
        ['Arremesso', [
            ['throw', 'Arremessar'], ['grenade_pin', 'Granada: puxar o pino'], ['grenade_hold', 'Granada: armada'], ['grenade_throw', 'Granada: lançar'],
            ['molotov_light', 'Molotov: acender'], ['molotov_hold', 'Molotov: armado'], ['molotov_throw', 'Molotov: lançar'],
        ]],
        ['Dano, queda e morte', [
            ['leap', 'Pulo para fora do carro'], ['flail', 'Queda livre (salto do avião)'],
            ['hurt', 'Tomou golpe (fora de uso: hoje é o corpo físico)'], ['tumble', 'Cambalhota (fora de uso: hoje é o corpo físico)'], ['dead', 'Morrendo'],
            ['lie', 'Deitado de costas'], ['lie_f', 'Deitado de bruços'], ['getup', 'Levantar (de costas)'], ['getup_f', 'Levantar (de bruços)'],
        ]],
        ['Medo e rendição', [
            ['scared', 'Fugindo com medo'], ['surrender', 'Rendendo-se (ajoelha)'], ['kneel', 'Ajoelhado rendido'], ['handsup', 'Mãos para cima'],
        ]],
        ['Água', [
            ['swim', 'Nado crawl'], ['swim_breast', 'Nado peito'], ['swim_idle', 'Boiando'], ['swim_in', 'Peito → crawl'], ['swim_out', 'Crawl → peito'],
            ['swim_stand', 'Ficar de pé no raso'], ['wade', 'Andando na água funda'], ['wade_idle', 'Parado na água funda'], ['wade_dive', 'Da água funda ao nado'],
            ['dive_in', 'Afundar (mergulho)'], ['dive', 'Mergulhando'], ['dive_out', 'Voltar à superfície'], ['bridge_dive', 'Salto da ponte'],
            ['board_boat', 'Subir no barco'],
        ]],
        ['Veículos', [
            ['opendoor', 'Abrir a porta do carro'], ['enter', 'Entrar no carro'], ['sitin', 'Sentar no banco'], ['sitout', 'Sair do banco'],
            ['carjack', 'Roubar carro (puxar o motorista)'], ['mount', 'Montar na moto/bicicleta'], ['ride_moto', 'Pilotando moto (inclinação)'],
            ['ride_scooter', 'Pilotando scooter (inclinação)'], ['ride_bike', 'Pedalando'], ['ride_jetski', 'Pilotando jet ski (inclinação)'],
            ['ride_boat', 'Pilotando lancha'], ['ride_back', 'Na garupa'], ['ride_pillion', 'Garupa da moto (parado)'],
        ]],
        ['Mãos e crime', [
            ['pick', 'Arrombar fechadura'], ['rummage', 'Revirar (lixo, porta-malas)'], ['pickpocket', 'Bater carteira'],
            ['carry_idle', 'Corpo no ombro: parado'], ['carry', 'Corpo no ombro: andando'], ['carry_pick', 'Corpo: pôr no ombro'],
            ['carry_drop', 'Corpo: largar do ombro'], ['carry_dump', 'Corpo: jogar na lixeira'], ['carry_throw', 'Corpo: arremessar'],
            ['drag_grab', 'Corpo: agarrar para arrastar'], ['drag_idle', 'Arrastando: parado'], ['drag_walk', 'Arrastando: andando'],
        ]],
        ['Vida na rua e lojas', [
            ['dance', 'Dançar'], ['cheer', 'Comemorar (torcida)'], ['beg', 'Pedir esmola'], ['phone', 'Falar no celular'], ['drink', 'Beber em pé'],
            ['sit', 'Sentado'], ['sit_table', 'Sentado à mesa'], ['sit_eat', 'Sentado comendo'], ['sit_drink', 'Sentado bebendo'],
            ['browse', 'Olhando a vitrine'], ['pay', 'Pagando no caixa'], ['work', 'Atendendo (balcão)'],
        ]],
        ['Frentista (posto)', [
            ['fr_idle', 'Esperando, com a estopa'], ['fr_wave', 'Chamando o carro'], ['fr_take', 'Tirar / devolver o bico'], ['fr_pump', 'Abastecendo'],
            ['fr_wipe', 'Lavando o para-brisa'], ['fr_card', 'Cobrando na maquininha'], ['fr_joia', 'Joia de despedida'], ['fr_brabo', 'Reclamando do calote'],
        ]],
        ['Flanelinha (vaga na rua)', [
            ['fl_chama', '"Tem vaga aqui!"'], ['fl_vem', 'Orientando a manobra'], ['fl_para', '"Aí, tá bom!"'], ['fl_cobra', 'Cobrando'],
        ]],
        ['Academia', [
            ['gym_curl', 'Rosca direta'], ['gym_bench', 'Supino'], ['gym_squat', 'Agachamento'],
        ]],
    ],
    // nomes das armas e variantes (a 2ª parte da chave)
    WEAPONS: {
        none: 'Mãos livres', pistol: 'Pistola', pistol_sil: 'Pistola c/ silenciador', revolver: 'Revólver', smg: 'Submetralhadora', shotgun: 'Escopeta',
        ak47: 'AK-47', rpg: 'RPG', launcher: 'Lança-foguetes', minigun: 'Minigun', knife: 'Faca', bat: 'Taco', baton: 'Cassetete',
        w1: 'Peso leve', w2: 'Peso médio', w3: 'Peso pesado', bike: 'Bicicleta', moto: 'Moto', bikeL: 'Bicicleta (pela esquerda)', motoL: 'Moto (pela esquerda)',
        L: 'Lado esquerdo', R: 'Lado direito',
    },
    // Variantes de arma dos clipes que os atlas não têm (os só do 3D: o gerador desenha com qualquer uma das mãos livres)
    DEFAULT_W: ['none'],

    label(name) { this._idx(); return (this._lab[name] || name); },
    group(name) { this._idx(); return this._grp[name] || 'Outros'; },
    weaponLabel(w) { return this.WEAPONS[w] || w; },
    _idx() {
        if (this._lab) return;
        this._lab = {}; this._grp = {};
        for (const [g, l] of this.GROUPS) for (const [n, t] of l) { this._lab[n] = t; this._grp[n] = g; }
    },

    // O catálogo completo: [{ group, clips: [{ name, label, weapons: [...], meta }] }]. names = os clipes do gerador (com { fps, loop, n,
    // dirs } quando o Worker mandou); data = o npc-data.json (as armas de cada clipe, de todos os atlas).
    build(names, data) {
        this._idx();
        const W = new Map(), add = (k) => { const i = k.indexOf(':'), n = k.slice(0, i), w = k.slice(i + 1); if (!W.has(n)) W.set(n, new Set()); W.get(n).add(w); };
        if (data) { for (const k of data.player.CLIPS) add(k); for (const t of Object.values(data.types)) for (const k of t.clips) add(k); }
        const meta = new Map();
        const list = (names || []).map((x) => (typeof x === 'string' ? { name: x } : x));
        for (const m of list) meta.set(m.name, m);
        for (const n of W.keys()) if (!meta.has(n)) meta.set(n, { name: n });
        const order = new Map(), groups = new Map();
        let i = 0;
        for (const [g, l] of this.GROUPS) { groups.set(g, []); for (const [n] of l) order.set(n, i++); }
        groups.set('Outros', []);
        const sorted = [...meta.values()].sort((a, b) => (order.has(a.name) ? order.get(a.name) : 1e6) - (order.has(b.name) ? order.get(b.name) : 1e6) || a.name.localeCompare(b.name));
        for (const m of sorted) {
            const ws = W.has(m.name) ? [...W.get(m.name)] : this.DEFAULT_W.slice();
            ws.sort((a, b) => (a === 'none' ? -1 : b === 'none' ? 1 : 0));
            groups.get(this.group(m.name)).push({ name: m.name, label: this.label(m.name), weapons: ws, meta: m });
        }
        return [...groups.entries()].filter(([, l]) => l.length).map(([group, clips]) => ({ group, clips }));
    },

    // Os clipes do gerador, pelo Worker do guarda-roupa (o gerador não está na página principal do jogo): [{ name, fps, loop, n, dirs }].
    // Uma vez por sessão; sem o Worker, só os nomes dos atlas.
    names(url = './assets/baked/wardrobe.worker.js') {
        if (this._names) return this._names;
        return (this._names = new Promise((done) => {
            let w;
            try { w = new Worker(url); } catch (e) { done(null); return; }
            const t = setTimeout(() => { w.terminate(); done(null); }, 60000);
            w.onmessage = (e) => { if (e.data && e.data.clipList) { clearTimeout(t); w.terminate(); done(e.data.clipList); } };
            w.onerror = () => { clearTimeout(t); w.terminate(); done(null); };
            w.postMessage({ type: 'clipList', job: 1 });
        }));
    },
};
