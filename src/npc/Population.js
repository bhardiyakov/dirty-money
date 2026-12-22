// ============================================================================
// Population — QUANTA GENTE E QUANTOS CARROS cada distrito tem a cada hora. StreetLife.density diz como a cidade inteira se mexe (rush,
// almoço, madrugada, chuva); aqui, o quanto cada tipo de lugar foge dessa média: o Centro ferve no expediente e morre à noite, o
// comércio enche no almoço e no fim da tarde, a orla e a Lagoa de manhã cedo e à noitinha, o bairro na ida e na volta do trabalho.
// Quem usa: NPCManager (_density, visTarget, _recycle), StreetLife (_extras) e TrafficManager (_fleet, _density).
//   Population.kindAt(x, z)   o tipo do lugar | people(x, z) e cars(x, z) → multiplicador na hora de agora (1 = o normal da cidade)
// ============================================================================

const Population = {
    // [hora, fator]... (interpolado; fecha em 24 h)
    PEOPLE: {
        centro:      [[0, 0.5], [6, 0.8], [8, 1.5], [12, 1.7], [14, 1.4], [18, 1.5], [20, 0.8], [22, 0.5]],
        comercio:    [[0, 0.7], [7, 0.9], [9, 1.2], [12, 1.5], [15, 1.3], [18, 1.5], [21, 1.0]],
        orla:        [[0, 0.8], [6, 1.4], [9, 1.3], [13, 1.1], [17, 1.6], [20, 1.5], [23, 1.0]],
        residencial: [[0, 0.7], [6, 1.0], [8, 1.0], [11, 0.75], [15, 0.75], [18, 1.1], [21, 0.9]],
        suburbio:    [[0, 0.4], [6, 0.8], [8, 0.8], [11, 0.5], [15, 0.55], [18, 0.85], [21, 0.55]],
        industrial:  [[0, 0.3], [6, 1.2], [8, 0.8], [12, 1.0], [14, 0.7], [17, 1.2], [19, 0.4]],
        favela:      [[0, 1.0], [12, 1.0], [18, 1.2], [22, 1.2]],
        campo:       [[0, 0.3], [12, 0.4]],
    },
    CARS: {
        centro:      [[0, 0.4], [6, 0.8], [8, 1.4], [12, 1.15], [15, 1.1], [18, 1.45], [21, 0.7]],
        comercio:    [[0, 0.4], [7, 1.0], [9, 1.15], [12, 1.15], [18, 1.35], [21, 0.7]],
        orla:        [[0, 0.5], [7, 1.1], [12, 1.0], [18, 1.3], [21, 0.95]],
        residencial: [[0, 0.3], [7, 1.1], [10, 0.75], [16, 0.8], [18, 1.15], [21, 0.6]],
        suburbio:    [[0, 0.2], [7, 0.8], [10, 0.5], [16, 0.55], [18, 0.85], [21, 0.4]],
        industrial:  [[0, 0.3], [6, 1.1], [10, 0.9], [17, 1.1], [20, 0.4]],
        favela:      [[0, 0.5], [8, 0.8], [18, 0.9], [22, 0.6]],
        campo:       [[0, 0.3], [7, 0.9], [18, 0.9], [21, 0.5]],
    },
    BIOME: { downtown: 'centro', commercial: 'comercio', plaza: 'comercio', lagoa: 'orla', beach: 'orla', resort: 'orla', residential: 'residencial', park: 'residencial', industrial: 'industrial', port: 'industrial', favela: 'favela' },
    SUB: { geminadas: 'suburbio', casas: 'suburbio' },
    _c: new Map(),

    _kindOf(b) { return b.district === 'favela' ? 'favela' : b.district === 'lagoa' ? 'orla' : this.SUB[b.sub] || this.BIOME[b.biome] || 'residencial'; },
    // (de uma célula de 12 u; na rua, o quarteirão mais perto em volta — e o mais movimentado, se houver dois à mesma distância)
    kindAt(x, z) {
        const i = Math.floor(x / 12), j = Math.floor(z / 12), k = i * 100003 + j;
        let v = this._c.get(k);
        if (v) return v;
        const cx = i * 12 + 6, cz = j * 12 + 6, noon = (t) => this.PEOPLE[t].reduce((m, p) => Math.max(m, p[1]), 0);
        v = 'campo';
        for (const r of [0, 10, 20, 30]) {
            for (const [dx, dz] of r ? [[r, 0], [-r, 0], [0, r], [0, -r]] : [[0, 0]]) { const b = CityGrid._blockAtPoint(cx + dx, cz + dz), t = b && this._kindOf(b); if (t && (v === 'campo' || noon(t) > noon(v))) v = t; }
            if (v !== 'campo') break;
        }
        this._c.set(k, v);
        return v;
    },
    hour() { const g = window.game; return g && g.dayNight ? g.dayNight.hour : 12; },
    curve(T, h) {
        let a = T[T.length - 1], b = [T[0][0] + 24, T[0][1]];
        for (let i = 0; i + 1 < T.length; i++) if (h < T[i + 1][0]) { a = T[i]; b = T[i + 1]; break; }
        return a[1] + (b[1] - a[1]) * (h - a[0]) / (b[0] - a[0]);
    },
    people(x, z, h = this.hour()) { return this.curve(this.PEOPLE[this.kindAt(x, z)], h); },
    cars(x, z, h = this.hour()) { return this.curve(this.CARS[this.kindAt(x, z)], h); },
};
