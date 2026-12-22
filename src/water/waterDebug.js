// GERADO de src/water/waterDebug.ts (sha1 f44460c92946e724b5d9e2d7f40b8ebfb9b0737a) por `npm run build:water`. Não edite: mude o .ts e recompile.
// ============================================================================
// WaterDebug: o painel da água (`?agua_debug=1`, ou WaterDebug.toggle() no console). Coluna d'água, fração do corpo submersa, estado e o
// custo da cena submersa (CPU). Escreve 5 vezes por segundo; desligado, não custa nada.
// ============================================================================
const WaterDebug = {
    el: null,
    _t: 0,
    get wanted() { return typeof location !== 'undefined' && /[?&]agua_debug=1/.test(location.search); },
    toggle(on) {
        if (on === undefined)
            on = !this.el;
        if (!on) {
            if (this.el)
                this.el.remove();
            this.el = null;
            return;
        }
        if (this.el)
            return;
        const el = document.createElement('pre');
        el.id = 'water-debug';
        el.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:9999;margin:0;padding:8px 10px;border-radius:6px;pointer-events:none;'
            + 'background:rgba(8,20,28,.78);color:#cfeaf0;font:12px/1.45 ui-monospace,Consolas,monospace';
        document.body.appendChild(el);
        this.el = el;
        this._t = 0;
    },
    update(dt, player) {
        if (!this.el || !player || (this._t -= dt) > 0)
            return;
        this._t = 0.2;
        const A = player.aqua, C = A.contact, S = WaterSystem, f = (v) => v.toFixed(2);
        this.el.textContent = [
            `estado           ${WaterMath.STATES[A.state]}`,
            `depth            ${f(C.depth)} m`,
            `submersionRatio  ${f(A.ratio)}`,
            `waterY / groundY ${f(C.waterY)} / ${f(C.groundY)}`,
            `velocidade       ${f(player.speed)} m/s (×${f(A.speedMul)})`,
            `cena submersa    ${S.rt ? (S.rtOn ? `${f(S.rtMs)} ms CPU, ${S.rt.renderList ? S.rt.renderList.length : 0} malhas` : 'parada (sem água perto)') : 'desligada'}`,
        ].join('\n');
    },
};
