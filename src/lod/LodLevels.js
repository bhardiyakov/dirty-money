// ============================================================================
// LodLevels — a ESCADA DE 5 NÍVEIS DE DETALHE (LOD0 a LOD4) e mais o "fora" (além do raio ativo): a escolha do nível pela distância, com
// histerese, e a política de custo de cada nível (sombra projetada, sombra recebida, corte por alfa). Sem estado: quem usa guarda o nível
// anterior de cada coisa (uma planta, uma célula) e pergunta o próximo. Parâmetros em Config.lodLevels.
//
//   LodLevels.on                         ligado (Config.lodLevels.on; `?lodnivel=0` desliga)
//   LodLevels.bandsInto(out, d1..d4, R)   preenche out (Float32Array(6)) com as distâncias de entrada [0, d1, d2, d3, d4, R], em ordem
//   LodLevels.pick(d, prev, bands, h)     o nível (0..5) para a distância d, vindo de prev (histerese h: volta ao mais fino só abaixo de
//                                        (1 − h) × o limite — sem piscar na fronteira)
//   LodLevels.POLICY[nível]               { castShadow, receiveShadows, alphaTest } — o que cada nível ainda paga
//
// Onde cada nível já existe no jogo (este módulo NÃO os substitui — ver docs/lod-niveis.md):
//   prédios  LOD0–2 render/Walls3D.js e Roofs3D.js (faixas near/mid/far) · LOD3 lod/FarProxy.js (caixas) · LOD4 lod/Skyline.js (anel)
//   detalhe  lod/DetailCuller.js (faixas fine/mid/big) · NPCs art/Char3D.js (LOD 0–3 pelo tamanho na tela)
//   plantas  render/Trees3D.js — com esta escada, POR PLANTA (lod/ThinLodSplitter.js) e o impostor (lod/ImpostorBank.js)
//   semáforos world/SignalProps.js — por poste, sem impostor (LOD4 = fora), e a lente acesa no mesmo raio (render/LensGrid.js)
// ============================================================================
const LodLevels = {
    LOD0: 0, LOD1: 1, LOD2: 2, LOD3: 3, LOD4: 4, OUT: 5,
    POLICY: [
        { castShadow: true, receiveShadows: true, alphaTest: false },       // LOD0 malha original, sombra completa
        { castShadow: true, receiveShadows: true, alphaTest: false },       // LOD1 ~50–70% dos triângulos, sombra nos relevantes
        { castShadow: true, receiveShadows: false, alphaTest: false },      // LOD2 ~20–35%, sem receber sombra (pixel mais barato)
        { castShadow: false, receiveShadows: false, alphaTest: true },      // LOD3 silhueta (~5–15%), sem projetar sombra
        { castShadow: false, receiveShadows: false, alphaTest: true },      // LOD4 impostor, sem sombra dinâmica
        { castShadow: false, receiveShadows: false, alphaTest: true },      // fora do raio ativo: não vai para a placa
    ],

    get config() { return Config.lodLevels; },

    // As distâncias de Config.lodLevels são do High: o nível gráfico multiplica (como Trees3D.lodScale).
    get scale() {
        const level = typeof Graphics !== 'undefined' ? Graphics.level : 'high';
        if (level === 'low') return Graphics.minimal ? 0.35 : 0.65;
        return level === 'medium' ? 0.85 : level === 'hd' ? 1.3 : 1;
    },

    // A faixa do detalhe miúdo agora (m): a do LOD do voo/chão (lod/AirLod.js) ou a do horizonte (lod/Horizon.js).
    get fineBand() {
        if (typeof AirLod !== 'undefined' && AirLod._groundOn && Number.isFinite(AirLod.R.fine)) return AirLod.R.fine;
        return typeof Horizon !== 'undefined' && Horizon.R && Horizon.R.fine > 0 ? Horizon.R.fine : Infinity;
    },

    get on() {
        if (this._on === undefined) {
            const off = typeof location !== 'undefined' && /[?&]lodnivel=0\b/.test(location.search);
            this._on = !off && !!(this.config && this.config.on);
        }
        return this._on;
    },
    set on(value) { this._on = !!value; },

    // As distâncias de entrada de cada nível, forçadas a crescer (um nível nunca começa antes do anterior).
    bandsInto(out, d1, d2, d3, d4, activeRadius) {
        out[0] = 0;
        out[1] = d1;
        out[2] = Math.max(out[1], d2);
        out[3] = Math.max(out[2], d3);
        out[4] = Math.max(out[3], d4);
        out[5] = Math.max(out[4], activeRadius);
        return out;
    },

    // Nível da distância `dist` vindo de `previous` (0..5): subir de nível (mais grosso) exige passar do limite; voltar (mais fino) exige
    // ficar (1 − hysteresis) abaixo dele. Sem alocação: roda por planta, no laço do detalhe.
    pick(dist, previous, bands, hysteresis) {
        let level = 0;
        for (let next = 1; next <= this.OUT; next++) {
            const edge = next <= previous ? bands[next] * (1 - hysteresis) : bands[next];
            if (dist < edge) break;
            level = next;
        }
        return level;
    },
};
