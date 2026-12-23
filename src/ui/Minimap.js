// ============================================================================
// Minimap — canto inferior esquerdo.
// Desenha a janela do mundo ao redor do jogador (north-up) com o MapRenderer (terreno pintado em HD + ruas/prédios vetoriais),
// mais blip do jogador, unidades (carros/polícia), o marcador de destino e o círculo de perseguição.
// Lojas e lugares em que dá para entrar (Minimap.places) aparecem com ícone pequeno quando estão à vista: dá para se localizar
// pelo radar ("estou do lado da farmácia"). No celular, tocar no radar abre o mapa expandido (TouchControls → PauseMenu.openMap).
// ============================================================================

class Minimap {
    // Ícone de cada tipo de interior (Economy.STYLES) no radar.
    static get STYLE_ICON() {
        return { burger: 'burger', mart: 'cart', pharmacy: 'pharmacy', bar: 'beer', bakery: 'bakery', pizza: 'pizza', fit: 'salad', italian: 'pasta', japanese: 'sushi',
            guns: 'gun', clothes: 'shirt', gym: 'gym', drugs: 'drugs', bank_branch: 'bank', bank_hq: 'bank', jewelry: 'jewels' };
    }
    // Pontos do mapa (CityGrid.pois) que também vão para o radar: os que não são porta de loja (as lojas vêm TODAS das portas do
    // Interiors, não só a amostra do mapa de pausa). Safe house, fachadas, baile e mototáxi já têm marcador próprio. Imóvel: só os seus.
    static get RADAR_POIS() { return ['hospital', 'station', 'gas', 'charge', 'parking', 'marina', 'dealer', 'motodealer', 'boatshop', 'helipad', 'tuning', 'speedway', 'racemeet', 'paynspray', 'chop', 'imovel', 'negocio', 'boca_rival', 'persona', 'familia', 'festa', 'busstop']; }

    // Lugares com ícone: [{ x, z, icon, name, label?, door }]. Conferido no máximo 1×/s e refeito só quando algo mudou (bancos tomam
    // portas de loja, imóveis são comprados e vendidos, POIs entram no CityGrid) — a mesma lista serve de cache para o mapa de pausa.
    static places() {
        const now = performance.now();
        if (Minimap._places && now - Minimap._placesT < 1000) return Minimap._places;
        Minimap._placesT = now;
        if (!CityGrid.blocks) return (Minimap._places = []);
        Interiors.index();
        const key = `${Interiors._doors.length}|${Banks.list.length}|${(CityGrid.pois || []).length}|${Object.keys(RealEstate.owned).join(',')}`;
        if (key === Minimap._placesKey) return Minimap._places;
        Minimap._placesKey = key;
        const out = [], SI = Minimap.STYLE_ICON, RP = Minimap.RADAR_POIS, T = PauseMenu.POI_TYPES;
        for (const d of Interiors._doors) { const icon = SI[d.style]; if (icon) out.push({ x: d.x, z: d.z, icon, name: d.name, label: d.bank ? '' : Economy.STYLES[d.style].label, door: true }); }
        for (const p of CityGrid.pois || []) {
            if (!RP.includes(p.type)) continue;
            if (p.type === 'imovel') { const q = RealEstate.byId[p.prop]; if (!q || !RealEstate.isOwned(q)) continue; }
            out.push({ x: p.x, z: p.z, icon: T[p.type].icon, name: p.name, door: false });
        }
        return (Minimap._places = out);
    }

    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        this.size = Config.minimap.size;

        const dpr = Math.min(window.devicePixelRatio || 1, Config.perf.halfFar ? 1.25 : 4);      // (aparelho fraco: o radar em menos pixels — redesenhar a camada custa menos)
        this.canvas.width = this.size * dpr;
        this.canvas.height = this.size * dpr;
        this.canvas.style.width = this.size + 'px';
        this.canvas.style.height = this.size + 'px';
        this.ctx.scale(dpr, dpr);
        // Camada estática (ruas, prédios, terrenos) numa tela 2× maior, redesenhada só quando o foco sai da folga: o MapRenderer
        // percorre todas as vias/quarteirões do mapa a cada chamada, caro demais para refazer 20× por segundo.
        this.base = document.createElement('canvas');
        this.baseSize = Math.ceil(this.size * 2.6);      // (folga para o radar girado com a câmera bússola: os cantos alcançam mais longe)
        this.base.width = this.baseSize * dpr;
        this.base.height = this.baseSize * dpr;
        this.baseCtx = this.base.getContext('2d');
        this.baseCtx.scale(dpr, dpr);
        this.dpr = dpr;
        this._bx = this._bz = 0;
        this._baseKey = null;
        MapRenderer.drawWorld(1);                       // o mundo raster é assado uma vez (compartilhado com o mapa de pausa)
    }

    // A layer redraw on the back canvas, in steps (_backStep: one a frame, then the canvases swap).
    _backJob(x, z, B, k, key) {
        if (!this._back) {
            this._back = document.createElement('canvas');
            this._back.width = this.base.width; this._back.height = this.base.height;
            this._backCtx = this._back.getContext('2d'); this._backCtx.scale(this.dpr, this.dpr);
            this._flushCtx = document.createElement('canvas').getContext('2d');
        }
        const bc = this._backCtx;
        bc.save(); bc.setLineDash([]);
        return { x, z, key, steps: MapRenderer.drawViewSteps(bc, B, B, x, z, k, { defer: true, dpr: this.dpr }) };
    }
    _backStep() {
        const J = this._bjob;
        if (!J.steps.next().done) { this._flushCtx.drawImage(this._back, 0, 0, 1, 1, 0, 0, 1, 1); return; }      // (makes the canvas raster this step now)
        this._backCtx.restore();
        this._bjob = null;
        if (J.key !== this._baseKey) return;
        [this.base, this._back] = [this._back, this.base]; [this.baseCtx, this._backCtx] = [this._backCtx, this.baseCtx];
        this._bx = J.x; this._bz = J.z;
    }

    // center: Vector3 | heading: rad (0 = norte) | blips: [{pos, color, ring?}] (ring = raio em u de um círculo de alcance — o radar da polícia)
    // home: { x, z, icon } da safe house (sempre desenhada; na borda se estiver longe)
    // marks: [{ x, z }] lugares seus com ícone (as fachadas de lavagem), desenhados com `markIcon` só quando estão dentro do radar
    update(center, heading, blips = [], gps = null, pursuit = null, home = null, marks = null, markIcon = null) {
        const ctx = this.ctx;
        const S = this.size;
        const range = Config.minimap.rangeUnits;   // unidades de mundo na largura.
        const k = S / range;                        // px por unidade
        // Câmera bússola (dirigindo): o radar gira junto — "cima" do radar = "cima" da tela (CompassCamera.yaw).
        const yaw = typeof CompassCamera !== 'undefined' ? CompassCamera.yaw || 0 : 0, ys = Math.sin(yaw), yc = Math.cos(yaw);
        const sx = (x, z) => S / 2 + ((x - center.x) * yc - (z - center.z) * ys) * k;
        const sy = (x, z) => S / 2 - ((x - center.x) * ys + (z - center.z) * yc) * k;

        ctx.save();
        this._roundRect(ctx, 0, 0, S, S, 0);
        ctx.clip();

        const B = this.baseSize, slack = B / 2 - S * Math.SQRT1_2 - 4;          // folga (px) até a borda da camada (cantos do radar girado)
        const opKey = typeof Standing !== 'undefined' && Standing.policeOp ? 1 : 0;
        // terreno HD pintado aos poucos: um ladrilho novo pronto → refaz a camada. APARELHO FRACO: a pintura vai para o tempo OCIOSO
        // entre os quadros (requestIdleCallback, só com o que sobra do prazo — no quadro, o minimapa custava ~0,9 ms por vez no ×1, ≈ 3,7 ms
        // com a CPU 4× mais lenta) e a camada refeita pelos ladrilhos novos fica no quadro, mas junta: no máximo uma a cada 3 s, não uma
        // por ladrilho. (Refazer a camada no tempo ocioso não serve: são até ~14 ms de uma vez, que atrasam as mensagens da navegação.)
        const weak = Config.perf.halfFar && typeof requestIdleCallback === 'function';
        if (!weak) { if (MapPaint.work(4)) this._freshIdle = true; }      // (new tiles: the layer is redone at most every 3 s, below — any device)
        else if (!this._paintJob) {
            this._paintJob = true;
            requestIdleCallback((d) => { this._paintJob = false; if (MapPaint.work(Math.max(0.5, Math.min(3, d.timeRemaining() - 1)))) this._freshIdle = true; }, { timeout: 1000 });
        }
        const moved = Math.max(Math.abs(center.x - this._bx), Math.abs(center.z - this._bz)) * k;
        const redraw = (x, z) => {
            if (this._bjob) { this._backCtx.restore(); this._bjob = null; }
            this._bx = x; this._bz = z; this._baseKey = opKey;
            const bc = this.baseCtx;
            bc.save(); bc.setLineDash([]);
            MapRenderer.drawView(bc, B, B, this._bx, this._bz, k, { defer: true, dpr: this.dpr });
            bc.restore();
        };
        const freshNow = !this._bjob && this._freshIdle && performance.now() - (this._freshAt || 0) > 3000;
        if (freshNow) { this._freshIdle = false; this._freshAt = performance.now(); }
        if (this._baseKey === null || this._baseKey !== opKey || moved > slack) redraw(center.x, center.z);
        // Otherwise the layer is redone IN STEPS (one map layer a frame, MapRenderer.drawViewSteps) on a back canvas, swapped in when
        // done: new terrain tiles, or already at 40% of the slack while moving. (Redrawing the whole vector map at once cost up to ~14 ms.)
        else {
            if (!this._bjob && (freshNow || moved > slack * 0.4)) this._bjob = this._backJob(center.x, center.z, B, k, opKey);
            if (this._bjob) this._backStep();
        }
        ctx.imageSmoothingEnabled = !!yaw;                                  // (girado: suaviza, senão os pixels serrilham)
        ctx.save();
        if (yaw) { ctx.translate(S / 2, S / 2); ctx.rotate(-yaw); ctx.translate(-S / 2, -S / 2); }
        ctx.drawImage(this.base, Math.round(S / 2 - B / 2 + (this._bx - center.x) * k), Math.round(S / 2 - B / 2 + (center.z - this._bz) * k), B, B);
        ctx.restore();

        // Área de perseguição da polícia (como no GTA V): círculo que pisca em vermelho/azul quando te enxergam e fica
        // azul-escuro, tracejado, quando você está sumindo da vista. A moldura do radar também pisca.
        const phase = Math.floor(performance.now() / 320) % 2 === 0;
        if (pursuit) {
            const cx = sx(pursuit.x, pursuit.z), cy = sy(pursuit.x, pursuit.z), rr = pursuit.r * k;
            const red = '216,42,42', blue = '46,100,235';
            const col = pursuit.search ? '245,190,40' : pursuit.seen ? (phase ? red : blue) : blue;      // (amarelo: área de busca depois de um assalto — crime/Traces.js)
            ctx.save();
            ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${col},${pursuit.seen ? 0.26 : 0.14})`; ctx.fill();
            ctx.lineWidth = 3; ctx.strokeStyle = `rgba(${col},${pursuit.seen ? 0.95 : 0.6})`;
            if (!pursuit.seen) ctx.setLineDash([9, 7]);
            ctx.stroke();
            ctx.restore();
        }
        const mm = this.canvas;
        mm.classList.toggle('alert-r', !!(pursuit && pursuit.seen && phase));
        mm.classList.toggle('alert-b', !!(pursuit && pursuit.seen && !phase));

        // Cones de visão da polícia (procurado): o que cada unidade enxerga à frente; vermelho em quem te vê agora.
        if (blips.some((b) => b.cone)) {
            const half = Math.acos(Config.wanted.fovCos);
            ctx.save(); ctx.lineWidth = 1;
            for (const bl of blips) {
                const c = bl.cone; if (!c) continue;
                ctx.beginPath(); ctx.moveTo(sx(bl.pos.x, bl.pos.z), sy(bl.pos.x, bl.pos.z));
                for (let i = 0; i <= 8; i++) { const t = c.a - half + (2 * half * i) / 8, x = bl.pos.x + Math.sin(t) * c.r, z = bl.pos.z + Math.cos(t) * c.r; ctx.lineTo(sx(x, z), sy(x, z)); }
                ctx.closePath();
                ctx.fillStyle = c.seen ? 'rgba(230,60,60,0.28)' : 'rgba(215,228,255,0.2)'; ctx.fill();
                ctx.strokeStyle = c.seen ? 'rgba(255,90,90,0.7)' : 'rgba(225,235,255,0.5)'; ctx.stroke();
            }
            ctx.restore();
        }

        // Alcance da polícia (radar): círculos translúcidos por baixo dos pontos.
        let ringed = false;
        for (const bl of blips) {
            if (!bl.ring) continue;
            if (!ringed) { ringed = true; ctx.save(); ctx.fillStyle = 'rgba(58,123,255,0.13)'; ctx.strokeStyle = 'rgba(90,150,255,0.55)'; ctx.lineWidth = 1.5; }
            ctx.beginPath(); ctx.arc(sx(bl.pos.x, bl.pos.z), sy(bl.pos.x, bl.pos.z), bl.ring * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        if (ringed) ctx.restore();

        // Lojas e lugares em que dá para entrar: ícones pequenos por baixo dos blips (carros e polícia ficam por cima).
        if (this.iconOf) this._drawPlaces(ctx, S, sx, sy, center, k);

        // Blips.
        for (const bl of blips) {
            const p = { ox: sx(bl.pos.x, bl.pos.z), oy: sy(bl.pos.x, bl.pos.z) };
            ctx.fillStyle = bl.color || '#ff4040';
            ctx.beginPath();
            ctx.arc(p.ox, p.oy, 3.5, 0, Math.PI * 2);
            ctx.fill();
        }

        // Fachadas de lavagem: ícone com aro dourado, só quando estão à vista no radar (não poluem a borda).
        if (marks && markIcon) {
            for (const m of marks) {
                const mx = sx(m.x, m.z), my = sy(m.x, m.z), r = 8;
                if (mx < -r || my < -r || mx > S + r || my > S + r) continue;
                ctx.beginPath(); ctx.arc(mx, my, r + 1.5, 0, Math.PI * 2); ctx.fillStyle = '#f5c542'; ctx.fill();
                ctx.drawImage(markIcon, mx - r, my - r, r * 2, r * 2);
            }
        }

        // Marcador de destino (blip vermelho, como no GTA San Andreas): no lugar dele ou, longe, preso na borda com uma setinha
        // apontando a direção — o mesmo esquema da safe house logo abaixo. Sem rota: o caminho é por sua conta.
        if (gps) {
            const gx = sx(gps.x, gps.z), gy = sy(gps.x, gps.z),{ inside, px, py } = this._edgePoint(gx, gy, S, 12);
            const r = 7;
            ctx.save();
            // a linha (tracejada, andando para o destino) do jogador até o marcador — ou até a borda, na direção dele
            const L = Math.hypot(px - S / 2, py - S / 2);
            if (L > r + 8) {
                ctx.setLineDash([5, 4]); ctx.lineDashOffset = -((performance.now() / 60) % 9);
                ctx.lineCap = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(7,9,13,0.55)';
                ctx.beginPath(); ctx.moveTo(S / 2, S / 2); ctx.lineTo(px, py); ctx.stroke();
                ctx.lineWidth = 2.2; ctx.strokeStyle = 'rgba(255,74,74,0.95)'; ctx.stroke();
                ctx.setLineDash([]);
            }
            if (!inside) {
                ctx.translate(px, py); ctx.rotate(Math.atan2(gy - py, gx - px));
                ctx.fillStyle = '#ff3b3b'; ctx.strokeStyle = '#07090d'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(r + 7, 0); ctx.lineTo(r + 1, -5); ctx.lineTo(r + 1, 5); ctx.closePath(); ctx.stroke(); ctx.fill();
                ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
            }
            ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fillStyle = '#ff3b3b'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#07090d'; ctx.stroke();
            if (inside && Math.floor(performance.now() / 500) % 2 === 0) {      // pulso suave quando está à vista
                ctx.beginPath(); ctx.arc(px, py, r + 4, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,59,59,0.55)'; ctx.stroke();
            }
            ctx.restore();
        }

        // Safe house SEMPRE à vista (como no GTA): o ícone da casa no lugar dela ou, se estiver fora do radar, preso na borda na
        // direção dela — dá para voltar para casa sem abrir o mapa nem marcar destino.
        if (home && home.icon) {
            const hx = sx(home.x, home.z), hy = sy(home.x, home.z),{ inside, px, py } = this._edgePoint(hx, hy, S, 13);
            const r = inside ? 11 : 10;
            ctx.save();
            if (!inside) {                                          // setinha apontando para fora (para a casa)
                ctx.translate(px, py); ctx.rotate(Math.atan2(hy - py, hx - px));
                ctx.fillStyle = '#5ee08a'; ctx.strokeStyle = '#07090d'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(r + 7, 0); ctx.lineTo(r + 1, -5); ctx.lineTo(r + 1, 5); ctx.closePath(); ctx.stroke(); ctx.fill();
                ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
            }
            ctx.beginPath(); ctx.arc(px, py, r + 2, 0, Math.PI * 2); ctx.fillStyle = '#5ee08a'; ctx.fill();          // aro verde = "casa"
            ctx.drawImage(home.icon, px - r, py - r, r * 2, r * 2);
            ctx.restore();
        }

        // Blip do jogador (seta) no centro.
        ctx.translate(S / 2, S / 2);
        ctx.rotate(heading - yaw);
        ctx.fillStyle = '#00e0ff';
        ctx.strokeStyle = '#003a44';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(6, 7);
        ctx.lineTo(0, 3);
        ctx.lineTo(-6, 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.restore();

        // Moldura + Norte.
        // (a moldura de pixels é CSS no #minimap; aqui só o "N" do norte, com contorno — como numa bússola: com o radar girado, o
        // "N" corre pela borda e continua apontando o norte)
        const nr = S / 2 - 11, nx = S / 2 - ys * nr / Math.max(Math.abs(ys), Math.abs(yc)), ny = S / 2 - yc * nr / Math.max(Math.abs(ys), Math.abs(yc));
        ctx.font = '700 12px Inter, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#07090d';
        ctx.strokeText('N', nx, ny);
        ctx.fillStyle = '#eef1f7';
        ctx.fillText('N', nx, ny);

        if (this.expandHint) this._drawExpandHint(ctx, S);
        this._northButton(yaw);
    }

    // Câmera girada a pé (CompassCamera.userYaw): um botão de bússola ao lado do radar, com a seta apontando o norte — tocar volta a câmera
    // para o norte em cima (CompassCamera.resetNorth). Dirigindo a câmera já volta sozinha para trás do veículo: sem o botão.
    _northButton(yaw) {
        const g = typeof window !== 'undefined' && window.game, cam = g && g.camera;
        const on = !!cam && g.mode !== 'car' && !cam.flat && Math.abs(Math.atan2(Math.sin(cam.userYaw), Math.cos(cam.userYaw))) > 0.09 && this.canvas.offsetParent !== null;
        let b = this._north;
        if (!b) {
            if (!on) return;
            b = this._north = document.createElement('button');
            b.id = 'camNorth'; b.type = 'button'; b.title = 'Câmera para o norte';
            b.innerHTML = '<i></i><span>N</span>';
            b.style.cssText = 'position:fixed;z-index:11;width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.35);background:rgba(10,12,18,.82);color:#eef1f7;font:700 11px Inter,Arial,sans-serif;padding:0;cursor:pointer;touch-action:manipulation;display:none';
            b.querySelector('i').style.cssText = 'position:absolute;left:50%;top:5px;margin-left:-5px;width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-bottom:11px solid #ff5a4f;transform-origin:5px 14px';
            b.querySelector('span').style.cssText = 'position:absolute;left:0;right:0;bottom:5px;text-align:center';
            b.addEventListener('pointerdown', (e) => e.stopPropagation());
            b.addEventListener('click', (e) => { e.stopPropagation(); const gg = window.game; if (gg && gg.camera) gg.camera.resetNorth(); });
            document.body.appendChild(b);
        }
        if (b._on !== on) { b._on = on; b.style.display = on ? 'block' : 'none'; this._northAt = 0; }
        if (!on) return;
        const t = performance.now();
        if (t - (this._northAt || 0) > 500) {                               // (a posição do radar muda com o layout: relida 2× por segundo)
            this._northAt = t;
            const r = this.canvas.getBoundingClientRect();
            b.style.left = Math.round(r.right + 6) + 'px'; b.style.top = Math.round(r.top) + 'px';
        }
        b.querySelector('i').style.transform = `rotate(${(-yaw * 180 / Math.PI).toFixed(1)}deg)`;
    }

    // Ícones dos lugares à vista (Minimap.places). No celular o CSS encolhe o radar (108 px): os ícones crescem na mesma proporção
    // para continuar legíveis. Lojas coladas umas nas outras viram um ícone só (o primeiro), sem formar um borrão.
    // (Só os lugares das células de 64 m em volta — a lista da cidade tem centenas, e o laço inteiro a cada redesenho pesava no aparelho
    // fraco; a largura do radar na tela, uma leitura de layout, é relida 1× por segundo.)
    _drawPlaces(ctx, S, sx, sy, center, k) {
        const now = performance.now();
        if (!this._shownT || now - this._shownT > 1000) { this._shownT = now; this._shown = this.canvas.clientWidth || S; }
        const shown = this._shown, r = Math.max(7, Math.min(13, 6.5 * S / shown)), gap = r * 2;
        const drawn = this._drawn || (this._drawn = []);
        drawn.length = 0;
        const all = Minimap.places();
        if (all !== this._grid0) {                                       // (a lista mudou: refaz as células)
            this._grid0 = all; const G = this._grid = new Map();
            all.forEach((p, i) => { const key = Math.floor(p.x / 64) + ',' + Math.floor(p.z / 64); let L = G.get(key); if (!L) G.set(key, (L = [])); L.push(i); });
        }
        const R = (S * Math.SQRT1_2 + r) / k, c0 = Math.floor((center.x - R) / 64), c1 = Math.floor((center.x + R) / 64), r0 = Math.floor((center.z - R) / 64), r1 = Math.floor((center.z + R) / 64);
        const near = this._near || (this._near = []);
        near.length = 0;
        for (let cx = c0; cx <= c1; cx++) for (let cz = r0; cz <= r1; cz++) { const L = this._grid.get(cx + ',' + cz); if (L) for (const i of L) near.push(i); }
        if (near.length > 1) near.sort((a, b) => a - b);                 // (a mesma ordem da lista: o 1º de um grupo colado é sempre o mesmo)
        for (const i of near) {
            const p = all[i];
            const x = sx(p.x, p.z), y = sy(p.x, p.z);
            if (x < -r || y < -r || x > S + r || y > S + r) continue;
            let hit = false;
            for (let j = 0; j < drawn.length; j += 2) if (Math.abs(drawn[j] - x) < gap && Math.abs(drawn[j + 1] - y) < gap) { hit = true; break; }
            if (hit) continue;
            drawn.push(x, y);
            ctx.drawImage(this.iconOf(p.icon), x - r, y - r, r * 2, r * 2);
        }
    }

    // Celular: quatro cantinhos de "expandir" no canto inferior direito — tocar no radar abre o mapa grande.
    _drawExpandHint(ctx, S) {
        const k = S / (this._shown || this.canvas.clientWidth || S), h = 6 * k, c = S - 15 * k, a = 2.6 * k;
        ctx.save();
        ctx.fillStyle = 'rgba(8,10,16,0.62)';
        ctx.beginPath(); ctx.arc(c, c, h + 4 * k, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#eef1f7'; ctx.lineWidth = 1.4 * k; ctx.lineCap = 'round';
        ctx.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const x = c + sx * h, y = c + sy * h;
            ctx.moveTo(x - sx * a, y); ctx.lineTo(x, y); ctx.lineTo(x, y - sy * a);
        }
        ctx.stroke();
        ctx.restore();
    }

    // Onde desenhar um marcador (gx, gy em px do radar): no próprio lugar, ou — fora do radar — no ponto em que a reta centro→alvo
    // cruza a borda. A borda de cima fica 26 px para dentro: lá em cima no meio está o "N", desenhado por último, que cobria o
    // marcador de quem estava exatamente ao norte.
    _edgePoint(gx, gy, S, m) {
        const top = Math.max(m, 26);
        const inside = gx > m && gx < S - m && gy > top && gy < S - m;
        if (inside) return { inside, px: gx, py: gy };
        const c = S / 2, dx = gx - c, dy = gy - c;
        const tx = dx > 0 ? (S - m - c) / dx : dx < 0 ? (m - c) / dx : Infinity;
        const ty = dy > 0 ? (S - m - c) / dy : dy < 0 ? (top - c) / dy : Infinity;
        const t = Math.min(tx, ty);
        return { inside, px: c + dx * t, py: c + dy * t };
    }

    _roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }
}
memoStatics(Minimap, 'STYLE_ICON', 'RADAR_POIS');
