// ============================================================================
// DetailCuller — tira da tela o detalhe que fica longe demais para ser visto: as FAIXAS do horizonte (lod/Horizon.js — no chão, com a
// câmera de 3ª pessoa vendo até o horizonte) e as do voo (lod/AirLod.js). Cada malha ESTÁTICA do mundo cai numa faixa pelo nome:
//   fine  detalhe miúdo (acabamento, meio-fio, vitrine, fio, poste, placa, ponto de ônibus, brilho…)
//   mid   vegetação (a da cidade e a do terreno), pátios, degradês do chão
//   big   paredes, telhados, ruas, calçadas, o chão do terreno e as copas de longe (o "manto" da mata) — além dela, o mapa de longe
//         (lod/FarProxy.js)
//   far   os marcos que SÃO o horizonte (o Cristo, o morro dele, o Pão de Açúcar, as pontes: o mapa de longe não tem nada sobre o mar):
//         até o fim da névoa
// A distância é do OLHO até a caixa da malha (3D: lá do alto o que está bem embaixo também está longe). Esconder é pela MÁSCARA DE
// CAMADA (layerMask 0: nenhuma câmera desenha), não por setEnabled/isVisible — os donos das malhas (os brilhos que acendem à noite,
// os interiores que escondem a cidade, o recorte do telhado) continuam mexendo nelas sem briga; a malha escondida nem entra na
// avaliação de malhas ativas do quadro (a máscara é o primeiro teste). Histerese de 8% na borda de cada faixa: nada pisca.
// Cada malha registrada ganha `_lodBand` (o RenderCuller — core/Spatial.js — só busca além do raio da vida as que têm faixa); as da faixa
// far ficam também em DetailCuller.FAR (candidatas sempre: estão a quilômetros).
// Malhas criadas depois (pedaços de terreno, pontos de ônibus) entram na próxima varredura (a cada 2 s, só se a lista da cena mudou).
// Sem alocação por avaliação: as caixas ficam guardadas (o mundo é estático).
// ============================================================================

class DetailCuller {
	static RULES = [
		['far', /^(cristoRedentor|corcovadoHill|paoDeAcucar|world_(broad|bsidewalk|btrim)(?=@|$))/],
		// (the speedway is ~140k triangles in 64 m pieces: track and stands live in the mid ring, its small parts in the near one —
		// past the mid ring the FarProxy relief stands in for it; it used to be drawn up to the horizon)
		['mid', /^speedway_(crowd|ads|checker|logo|signs)/],
		['big', /^speedway_/],
		['big', /_manto$/],
		['fine', /^world_(trim|curb|gutter|xcurb|bcurb|shop3|shopglass|shoptext|shoproom|shop|decal|signs|ao|zebra|hide_top|machtop|machside|fav_)/],
		['fine', /^(pontoOnibus|wires|signalGlow|signalsG|favGlow|lamps|signs|signf|shopGlow|world_fav|powerBoxes)/],
		// (as POÇAS e o brilho dos postes têm faixa própria: no voo elas saem todas de uma vez — lod/AirLod.js, R.glow — e os pontos do
		// CityLights seguram os postes do mapa inteiro; antes acendiam pedaço a pedaço na faixa da vegetação, conforme o avião avançava)
		['glow', /^(lampGlow|bairroGlow)/],
		['mid', /^(world_(veg_|open_|yard_|blend_|roca_)|sign_)/],
		['big', /^terr_-?\d+_-?\d+_ground/],
		['mid', /^terr_/],
		// (xtrim: the beams, parapets and pillars of the viaducts, the canopies of the filling stations, the hangar)
		['big', /^world_(walls_|roof_|asphalt|sett|road|xroad|xtrim|sidewalk|ground)/],
	];
	static FAR = [];                                      // malhas da faixa far (o RenderCuller as põe entre as candidatas sempre)

	constructor(scene) {
		this.scene = scene;
		this.items = [];                                  // { m, band, x0, y0, z0, x1, y1, z1, off, mask }
		this.active = false;
		this.stats = { items: 0, hidden: 0, scans: 0 };
		this._n = -1; this._scanT = 0; this._seen = new Set();
	}

	// Varre a cena atrás de malhas novas que casam com as regras (a lista da cena mudou de tamanho e já passaram 2 s).
	scan(dt = 0, force = false) {
		this._scanT -= dt;
		const M = this.scene.meshes;
		if (!force && (this._scanT > 0 || M.length === this._n)) return;
		this._scanT = 2; this._n = M.length; this.stats.scans++;
		// (as que foram descartadas saem da lista)
		for (let i = this.items.length - 1; i >= 0; i--) if (this.items[i].m.isDisposed()) { this._seen.delete(this.items[i].m); this.items[i] = this.items[this.items.length - 1]; this.items.pop(); }
		for (let i = DetailCuller.FAR.length - 1; i >= 0; i--) if (DetailCuller.FAR[i].isDisposed()) DetailCuller.FAR.splice(i, 1);
		for (const m of M) {
			if (this._seen.has(m)) continue;
			this._seen.add(m);
			if (m.alwaysSelectAsActiveMesh || !m.getTotalVertices || !m.getTotalVertices()) continue;
			let band = null;
			for (const [b, re] of DetailCuller.RULES) if (re.test(m.name)) { band = b; break; }
			if (!band) continue;
			m._lodBand = band;
			if (band === 'far') DetailCuller.FAR.push(m);
			m.computeWorldMatrix(true);
			const bb = m.getBoundingInfo().boundingBox, a = bb.minimumWorld, b = bb.maximumWorld;
			this.items.push({ m, band, x0: a.x, y0: a.y, z0: a.z, x1: b.x, y1: b.y, z1: b.z, off: false, mask: 0 });
		}
		this.stats.items = this.items.length;
	}

	// Avalia todas as malhas para o olho `E` (Vector3) com os raios R = { fine, mid, big, far } (m). big: Infinity = nunca esconde as
	// grandes (o mapa de longe ainda não está pronto).
	update(E, R) {
		this.active = true;
		let hidden = 0;
		for (const it of this.items) {
			const dx = Math.max(it.x0 - E.x, 0, E.x - it.x1), dy = Math.max(it.y0 - E.y, 0, E.y - it.y1), dz = Math.max(it.z0 - E.z, 0, E.z - it.z1);
			const d = Math.sqrt(dx * dx + dy * dy + dz * dz), r = R[it.band] || Infinity;
			const off = it.off ? d > r * 0.92 : d > r;
			if (off !== it.off) {
				it.off = off;
				if (off) { it.mask = it.m.layerMask; it.m.layerMask = 0; }
				else if (it.m.layerMask === 0) it.m.layerMask = it.mask;
			}
			if (off) hidden++;
		}
		this.stats.hidden = hidden;
	}

	// Devolve tudo (a câmera desceu): a máscara de cada malha volta a ser a de antes.
	restoreAll() {
		for (const it of this.items) if (it.off) { it.off = false; if (it.m.layerMask === 0) it.m.layerMask = it.mask; }
		this.active = false; this.stats.hidden = 0;
	}

	dispose() { this.restoreAll(); this.items.length = 0; this._seen.clear(); }
}
