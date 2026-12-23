// ============================================================================
// Spatial — controle de ESCOPO: o jogo só gasta CPU/GPU com o que está perto da câmera.
//
//   SpatialHash   grade de "chunks" (células quadradas) para consultas por vizinhança em O(itens próximos) em vez de O(todos).
//                 Reconstruída por quadro para coisas que se movem (obstáculos do trânsito) — sem lixo: os baldes são reaproveitados.
//
//   Zones         em que ZONA está um ponto, a partir do retângulo que a câmera mostra (+ margem):
//                   0 = ATIVA     (na tela + margem de 14 u): lógica e animação completas, todo quadro.
//                   1 = PRÓXIMA   (até ~2× a tela):            lógica a cada 3 quadros (veículos: 2), com o dt somado — nada pipoca
//                                                              ao entrar na tela.
//                   2 = SUSPENSA  (longe):                     "dorme": lógica a cada 8 quadros (~4 Hz; veículos: 5), só o suficiente
//                                                              para a posição andar e o minimapa acompanhar.
//                 every(entity, tier) diz se a entidade roda NESTE quadro (escalonado pelo id para espalhar a carga).
//                 asleep(x, z): fora da BOLHA ACORDADA (2× a visão máxima do zoom) — ali nada roda (ver Zones.asleep).
//
//   RenderCuller  particionamento espacial do RENDER. O Babylon, por padrão, avalia TODAS as malhas da cena a cada quadro
//                 (isReady, matriz, LOD, frustum…): ~1.100 malhas para desenhar ~150. Aqui as malhas ESTÁTICAS do mundo (matriz
//                 congelada: prédios, terreno, postes, sombras) vão para uma grade de 64 u na carga; a cada quadro o
//                 Babylon só recebe como candidatas as malhas das células que o retângulo da câmera (+ margem) toca (lista refeita só quando
//                 a câmera muda de célula) e as dinâmicas (carros, pessoas, efeitos) cujo nó raiz está dentro do retângulo.
// ============================================================================

class SpatialHash {
	constructor(cell = 16) {
		this.cell = cell;
		this.buckets = new Map();       // chave → array (reaproveitado entre quadros)
		this.used = [];                 // baldes com algo neste quadro
	}
	_key(i, j) { return (i + 4096) * 8192 + (j + 4096); }        // (cabe num inteiro pequeno do V8: a chave antiga passava de 2³¹ e cada Map.get ficava mais lento)
	clear() { for (const b of this.used) b.length = 0; this.used.length = 0; }
	insert(o, x, z) {
		if (!inWorld(x, z)) return;                                      // (fora do mundo: não entra na grade — ver inWorld)
		const k = this._key(Math.floor(x / this.cell), Math.floor(z / this.cell));
		let b = this.buckets.get(k);
		if (!b) this.buckets.set(k, b = []);
		if (!b.length) this.used.push(b);
		b.push(o);
	}
	// Tudo nas células que o círculo (x, z, r) toca (pode trazer um pouco a mais: quem chama ainda testa a distância).
	query(x, z, r, out) {
		out.length = 0;
		if (!inWorld(x, z)) return out;                                  // (posição infinita/gigante: o laço abaixo não terminaria)
		const c = this.cell, i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c), j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
		for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
			const b = this.buckets.get(this._key(i, j));
			if (b && b.length) for (let n = 0; n < b.length; n++) out.push(b[n]);
		}
		return out;
	}
}

const Zones = {
	cx: 0, cz: 0, hx: 60, hz: 40, frame: 0, margin: 14,
	count: [0, 0, 0],                // quantas entidades caíram em cada zona (último quadro; para o painel dev)
	_cnt: [0, 0, 0],

	// BOLHA ACORDADA: círculo FIXO de raio = 2× a meia-diagonal da maior visão possível (zoom todo afastado, Config.camera.maxView),
	// centrado na câmera. Fora dela o mundo DORME de verdade (asleep): carros sem IA nem física (corpo congelado no Havok), patrulha e
	// pedestres calmos sem lógica. O trânsito VIVE dentro dela: nasce entre a borda da tela no zoom máximo (sr) e a borda da bolha (ar)
	// e, ao sair, é reciclado para essa faixa (TrafficManager) — como no GTA. Não depende do zoom atual (dar zoom não acorda ninguém).
	ar: 139, sr: 76,
	asleep(x, z) { const dx = x - this.cx, dz = z - this.cz; return dx * dx + dz * dz > this.ar * this.ar; },
	// O ESMAECER DA VIDA (3ª pessoa): ninguém PISCA na borda do raio da vida. De lifeA a lifeB m do foco, pessoas e veículos se desfazem
	// num pontilhado (Char3D, CarArt3D: life × o nascimento — born) e além de lifeB não aparecem. lifeB fica dentro do recorte do
	// RenderCuller e antes do anel onde o trânsito nasce (sr): o carro novo entra ao longe já esmaecido, o pedestre reposicionado idem,
	// e quem se afasta some aos poucos — nunca inteiro de uma vez no meio da tela. (Câmera de cima, interiores: 1e9 = sem esmaecer.)
	lifeA: 1e9, lifeB: 1e9,
	life(x, z) {
		const dx = x - this.cx, dz = z - this.cz, d2 = dx * dx + dz * dz, a = this.lifeA, b = this.lifeB;
		if (d2 <= a * a) return 1;
		if (d2 >= b * b) return 0;
		const t = (Math.sqrt(d2) - a) / (b - a);
		return 1 - t * t * (3 - 2 * t);
	},
	// Escondido de quem olha? Além do esmaecer, ou fora da câmera (uma esfera de r m, à altura y do chão + 1, contra os planos do frustum).
	// Quem some (reciclado, reposicionado, desmanchado) só some assim — e quem aparece, só aparece assim.
	hidden(x, z, r = 2.5) {
		if (this.life(x, z) < 0.03) return true;
		const sc = this.camera && this.camera.getScene && this.camera.getScene(), F = sc && sc.frustumPlanes;
		if (!F || !F.length) return false;
		const y = (typeof Relief !== 'undefined' && Relief.on ? Relief.at(x, z) : 0) + 1;
		for (const P of F) if (P.normal.x * x + P.normal.y * y + P.normal.z * z + P.d < -r) return true;
		return false;
	},

	update(game) {
		const cam = game.camera, eng = game.gameEngine.engine, asp = eng.getAspectRatio(cam.camera), g = cam.groundHalf(cam.view, asp);
		this.camera = cam.camera;
		this.cx = cam.focus.x; this.cz = cam.focus.z;                       // (the ground at the centre of the screen: a tilted camera sits far south of it)
		this.hz = g.z + this.margin;
		this.hx = g.x + this.margin;
		if (cam.yaw) this.hx = this.hz = Math.hypot(g.x, g.z) + this.margin;      // câmera girada (bússola): o quadrado que cobre a tela em qualquer ângulo
		// O trânsito nasce além do raio da vida (Config.camera.chase.far — o horizonte da paisagem é outra conta: lod/Horizon.js) e dorme
		// depois de ar. Os pisos (114 / 215 m) são os da bolha antiga (a da câmera alta no zoom máximo), que o trânsito já conhecia.
		const F = Config.camera.chase.far;
		this.sr = Math.max(114, F + 6); this.ar = Math.max(215, F + 70);
		// (o esmaecer: os últimos ~25% do chão à vista, terminando 8 m além dele — dentro do recorte de Zones.hx/hz e antes de sr)
		// PISO (lifeA ≥ 0,85 × chase.near): com chuva/névoa (_vis) ou a câmera mirando o chão (_chReach), o chão à vista encolhia para
		// ~24 m e o esmaecer começava a ~14 m do foco — carros e pessoas viravam fantasmas pontilhados AO LADO do personagem. Além do
		// chão à vista a névoa ou a borda da tela já escondem: o esmaecer pode ir mais longe sem ninguém surgir no meio da tela.
		if (cam.tilted && (cam.chase || 0) > 0.5) {
			const A0 = (Config.camera.chase.near || 55) * 0.85;
			this.lifeB = Math.min(g.x, g.z) + 8; this.lifeA = Math.max(A0, this.lifeB - Math.max(18, this.lifeB * 0.25)); this.lifeB = Math.max(this.lifeB, this.lifeA + 18);
		}
		else this.lifeA = this.lifeB = 1e9;
		this.frame++;
		this.count = this._cnt.slice(); this._cnt[0] = this._cnt[1] = this._cnt[2] = 0;
	},
	tier(x, z) {
		const dx = Math.abs(x - this.cx), dz = Math.abs(z - this.cz);
		const t = dx <= this.hx && dz <= this.hz ? 0 : (dx <= this.hx * 2 + 30 && dz <= this.hz * 2 + 30 ? 1 : 2);
		this._cnt[t]++;
		return t;
	},
	// A zona de quem pode esperar: na bolha da tela, mas fora do que a câmera vê (atrás, dos lados) e a mais de `far` m do jogador, vale a
	// PRÓXIMA — a lógica a cada poucos quadros. (O retângulo da tela, com a câmera na rua, é um quadrado em volta: metade dele fica atrás.)
	tierSeen(x, z, px, pz, far = 22) {
		const t = this.tier(x, z);
		return t === 0 && (x - px) * (x - px) + (z - pz) * (z - pz) > far * far && this.hidden(x, z, 4) ? 1 : t;
	},
	// Ponto dentro do retângulo da tela ampliado em `pad` u (sem contar nas estatísticas)?
	near(x, z, pad = 0) { return Math.abs(x - this.cx) <= this.hx + pad && Math.abs(z - this.cz) <= this.hz + pad; },
	// A entidade (com id numérico) roda neste quadro? Zona 0 sempre; 1 a cada n1 quadros; 2 a cada n2 (veículos usam 2/5: a direção
	// por perseguição de rota precisa de correções mais frequentes do que a lógica de um pedestre).
	// n1/n2 são contados a 30 FPS: com teto maior (60 no app de PC) o intervalo cresce junto, e quem está fora da tela continua rodando
	// as mesmas vezes por SEGUNDO (senão a 60 FPS toda a lógica fora da tela custaria o dobro sem ninguém ver diferença).
	every(id, tier, n1 = 3, n2 = 8) {
		if (tier === 0) return true;
		const k = Config.perf.fpsCap > 30 ? Math.round(Config.perf.fpsCap / 30) : 1;
		return (this.frame + (id | 0)) % ((tier === 1 ? n1 : n2) * k) === 0;
	},
};

class RenderCuller {
	constructor(scene, cell = 64) {
		this.scene = scene;
		this.cell = cell;
		this.grid = new Map();
		this.staticSet = new Set();
		this.dynamic = [];
		this._dynDirty = true;
		this.cand = { data: [], length: 0 };
		this._range = '';
		this._stamp = 0;
		this.enabled = !location.search.includes('nocull');
		this.stats = { static: 0, dynamic: 0, candidates: 0 };
		this.filter = 2;
		this._tick = 0; this._full = false;
		// INCREMENTAL: malha nova entra numa fila (classificada no próximo quadro: grade ou dinâmica) e a que sai é tirada da lista
		// dinâmica — antes, qualquer malha que entrava ou saía (pedaços de terreno da mata, bonecos, faíscas) fazia varrer as ~4.400
		// malhas da cena de novo: picos de 3 ms nas candidatas com a CPU 3× mais lenta.
		scene.onNewMeshAddedObservable.add((m) => { if (!this._dynDirty) (this._added || (this._added = [])).push(m); });
		scene.onMeshRemovedObservable.add((m) => {
			if (m._cullDyn) { m._cullDyn = false; this._dynGone = true; }
			if (!this.staticSet.has(m)) return;
			this.staticSet.delete(m); this._range = '';
			// (as que entraram na grade depois da carga — pedaços de terreno que vêm e vão — saem dela: a grade não segura malha destruída)
			if (m._cullKeys) { for (const k of m._cullKeys) { const arr = this.grid.get(k), i = arr ? arr.indexOf(m) : -1; if (i >= 0) arr.splice(i, 1); } m._cullKeys = null; }
		});
	}

	_key(i, j) { return (i + 4096) * 8192 + (j + 4096); }        // (cabe num inteiro pequeno do V8: a chave antiga passava de 2³¹ e cada Map.get ficava mais lento)

	// Registra as malhas estáticas que existem agora (fim da carga). Malhas com alwaysSelectAsActiveMesh ou gigantes (mar, lotes de
	// brilho) ficam como dinâmicas: são candidatas sempre.
	// Raio do anel do horizonte (m do olho): a faixa das grandes do LOD (lod/AirLod.js), nunca além do recorte da câmera. 0 = sem anel
	// (interior, LOD desligado: só o retângulo da vida, como antes).
	static ringR(cam) {
		if (typeof AirLod === 'undefined' || !AirLod._groundOn) return 0;
		const R = AirLod.R.big, z = cam.maxZ || 0;
		return Math.ceil(Math.min(Number.isFinite(R) ? R : z, z) / 32) * 32;
	}

	build() {
		for (const m of this.scene.meshes) if (!this.staticSet.has(m)) this._insert(m, false);
		this._built = true;
		this._dynDirty = true; this._range = '';
		this.stats.static = this.staticSet.size;
		if (this.enabled && !this._hooked) {
			this._hooked = true;
			this.scene.getActiveMeshCandidates = () => ThinMerge.collect(this.scene, Occlusion.filter(this.scene, this._candidates()));      // (o que os prédios tapam sai; plantas do mesmo modelo num desenho só)
		}
		if (this.sortOpaque !== false && !this._sorted) { this._sorted = true; RenderCuller.sortOpaque(this.scene); }
	}

	// FILA OPACA ORDENADA POR PROGRAMA DE SHADER: o Babylon desenha os opacos na ordem da lista de ativas (sem ordenar), e cada troca
	// de programa custa caro na CPU — medido no Mínimo, 45 a 90 µs por chamada que troca contra ~20 µs da que repete o programa.
	// Agrupados pelo programa (e, dentro dele, pelo material: os uniformes já estão no lugar), as trocas caem para uma por programa.
	// Quem não grava profundidade (decalques opacos, o fantasma da sombra) vai para o fim, na ordem do material. A fila de alpha-test
	// (o céu) e a transparente (de trás para a frente) seguem como estavam.
	static sortOpaque(scene) {
		let n = 0;
		const key = (sm) => {
			const m = sm.getMaterial();
			if (!m) return 0;
			if (m.disableDepthWrite || m.disableColorWrite) return 2e9 + m.uniqueId;
			const e = sm.effect;
			return e ? (e._dmSort || (e._dmSort = ++n)) * 65536 + (m.uniqueId & 65535) : 1e9 + m.uniqueId;
		};
		scene.setRenderingOrder(0, (a, b) => key(a) - key(b), undefined, null);
	}

	// Malha parada (matriz congelada, sem esqueleto, nem gigante, nem "sempre ativa") → nas células da grade que a caixa dela cobre.
	// `late`: criada depois da carga (pedaços de terreno da mata, que vêm e vão com a distância): guarda as células para sair delas
	// ao ser destruída, e só entra sem pai (vértices em coordenadas de mundo — a caixa de agora vale para sempre) e se for do terreno
	// (terr_*) ou marcada `_cullGrid` (quem nunca mais se move: uma malha que descongela e anda depois ficaria presa às células velhas).
	_insert(m, late) {
		if (!m.isWorldMatrixFrozen || m.alwaysSelectAsActiveMesh || m.skeleton || (late && (m.parent || !(m._cullGrid || m.name.startsWith('terr_'))))) return false;
		const bb = m.getBoundingInfo().boundingBox, a = bb.minimumWorld, b = bb.maximumWorld;
		if (b.x - a.x > 2400 || b.z - a.z > 2400 || !Number.isFinite(a.x + a.z + b.x + b.z)) return false;
		const c = this.cell, keys = late ? [] : null;
		for (let i = Math.floor(a.x / c); i <= Math.floor(b.x / c); i++) for (let j = Math.floor(a.z / c); j <= Math.floor(b.z / c); j++) {
			const k = this._key(i, j);
			let arr = this.grid.get(k);
			if (!arr) this.grid.set(k, arr = []);
			arr.push(m);
			if (keys) keys.push(k);
		}
		m._cullStamp = 0; m._cullKeys = keys;
		this.staticSet.add(m);
		return true;
	}

	_candidates() {
		const sc = this.scene, cam = sc.activeCamera;
		if (!cam || !this.enabled) return { data: sc.meshes, length: sc.meshes.length };
		if (this._dynDirty) {
			this._dynDirty = false; this._full = false;
			this.dynamic.length = 0;
			// (malha nova já parada — o terreno que chega com a distância: ~500 na mata, 290 delas com mais de 40 u, que entravam SEMPRE —
			// vai para a grade; o resto é dinâmico)
			for (const m of sc.meshes) if (!this.staticSet.has(m) && !(this._built && !m.isDisposed() && this._insert(m, true))) { m._cullDyn = true; this.dynamic.push(m); }
			this.stats.static = this.staticSet.size;
			this._range = ''; this._added = null; this._dynGone = false;
		} else {
			const D = this.dynamic;
			if (this._dynGone) { this._dynGone = false; let k = 0; for (let i = 0; i < D.length; i++) if (D[i]._cullDyn) D[k++] = D[i]; D.length = k; }
			if (this._added) {
				const A = this._added; this._added = null;
				for (const m of A) {
					if (m.isDisposed() || m._cullDyn || this.staticSet.has(m)) continue;
					this.cand.data[this.cand.length++] = m;                                  // (criada agora: já entra na lista dos quadros do meio)
					if (this._built && this._insert(m, true)) { this._range = ''; continue; }
					m._cullDyn = true; D.push(m);
				}
			}
			// (de vez em quando, a dinâmica é revista: quem congelou depois de entrar — terreno montado em mais de um quadro — vai para a grade)
			if (this._built && ((this._rev = (this._rev | 0) + 1) % 90) === 0) {
				let k = 0;
				for (let i = 0; i < D.length; i++) { const m = D[i]; if (m.isWorldMatrixFrozen && !m.parent && !m.isDisposed() && (m._cullGrid || m.name.startsWith('terr_')) && this._insert(m, true)) { m._cullDyn = false; this._range = ''; } else D[k++] = m; }
				D.length = k;
			}
			this.stats.static = this.staticSet.size;
		}
		// Retângulo visto: o do jogo (Zones, que já tem a margem) ou, num palco/câmera diferente, o tamanho do frustum na altura do chão.
		const game = cam === Zones.camera, px = game ? Zones.cx : cam.position.x, pz = game ? Zones.cz : cam.position.z, hz = Zones.hz + 6, hx = Zones.hx + 6;
		if (!inWorld(px, pz)) return { data: sc.meshes, length: sc.meshes.length };      // (câmera fora do mundo: o laço da grade não terminaria)
		const c = this.cell, i0 = Math.floor((px - hx) / c), i1 = Math.floor((px + hx) / c), j0 = Math.floor((pz - hz) / c), j1 = Math.floor((pz + hz) / c);
		// O ANEL DO HORIZONTE: além do retângulo da vida, até a faixa das grandes do LOD (lod/AirLod.js — o horizonte do aparelho), entram só
		// as malhas COM FAIXA de detalhe (_lodBand: paredes, telhados, ruas, chão, mata — o DetailCuller esconde as que passam da faixa
		// delas). Pessoas, carros e props ficam no retângulo. Medido em células (64 m) a partir do olho.
		const RR = game ? RenderCuller.ringR(cam) : 0, eye = cam.globalPosition || cam.position, ex = eye.x, ez = eye.z;
		let r0 = i0, r1 = i1, s0 = j0, s1 = j1;
		if (RR > 0 && inWorld(ex, ez)) { r0 = Math.min(i0, Math.floor((ex - RR) / c)); r1 = Math.max(i1, Math.floor((ex + RR) / c)); s0 = Math.min(j0, Math.floor((ez - RR) / c)); s1 = Math.max(j1, Math.floor((ez + RR) / c)); }
		// QUADROS DO MEIO (2 de cada 3): só refiltram a lista anterior (~150 a 200 malhas) em vez de varrer as ~600 dinâmicas e a área
		// de novo — medido, a varredura custava ~1 ms por quadro no Low (memória fria de centenas de malhas escondidas). Quem acabou de
		// aparecer entra em até 2 quadros (66 ms, e os bonecos já ligam com folga fora da tela); quem saiu do retângulo fica até 2 quadros
		// a mais (o frustum do Babylon descarta). Malha criada (já posta na lista, acima), malha destruída e câmera passando de célula não
		// varrem: correndo de carro uma delas acontece quase todo quadro. Varre na hora quando a vista andou mais que a folga do retângulo
		// desde a última varredura (teleporte, giro brusco, interior).
		this._tick = (this._tick + 1) | 0;
		const jump = cam !== this._lcam || Math.abs(px - this._lx) > 6 || Math.abs(pz - this._lz) > 6;      // (6 u: a folga de hx e hz)
		const H = typeof TestHide !== 'undefined' ? TestHide.mask : 0;       // (teste de desempenho: prédios/árvores escondidos — render/TestHide.js)
		if (this.filter >= 2 && this._tick % 3 !== 0 && !jump && this._full) {
			const out = this.cand.data;
			let k = 0;
			for (let i = 0; i < this.cand.length; i++) { const m = out[i]; if (!m.isDisposed() && m.isVisible && m.layerMask !== 0 && m.visibility > 0 && m.isEnabled() && !(m._phCat & H)) out[k++] = m; }
			return this._cut(k);
		}
		this._full = true; this._lcam = cam; this._lx = px; this._lz = pz;
		const range = i0 + ',' + i1 + ',' + j0 + ',' + j1 + '|' + r0 + ',' + r1 + ',' + s0 + ',' + s1;
		const area = this._area || (this._area = []);
		if (range !== this._range) {
			this._range = range;
			area.length = 0;
			const st = ++this._stamp;
			for (let i = r0; i <= r1; i++) for (let j = s0; j <= s1; j++) {
				const arr = this.grid.get(this._key(i, j));
				if (!arr) continue;
				const inner = i >= i0 && i <= i1 && j >= j0 && j <= j1;
				for (const m of arr) if (m._cullStamp !== st && (inner || m._lodBand) && !m.isDisposed()) { m._cullStamp = st; area.push(m); }
			}
			// (os marcos do horizonte — o Cristo, o Pão de Açúcar — a quilômetros: sempre)
			if (RR > 0 && typeof DetailCuller !== 'undefined') for (const m of DetailCuller.FAR) if (m._cullStamp !== st && !m.isDisposed()) { m._cullStamp = st; area.push(m); }
		}
		// estáticas da área + dinâmicas cuja RAIZ (o nó que o jogo/física move) está no retângulo. Malha grande ou com vértices em
		// coordenadas de mundo (raio local > 40 u) e as marcadas alwaysSelectAsActiveMesh entram sempre. (Quem fica de fora não tem a
		// matriz recalculada pelo render, mas getAbsolutePosition() recalcula sob demanda: a IA continua lendo posições certas.)
		// ESCONDIDAS ficam de fora já aqui (desligada, invisível ou sem camada: o Babylon não as desenharia) — eram 400 a 650 das ~600 a
		// 1.000 candidatas no Low (bonecos fora da tela e guardados, pedaços de chão e mata cortados de longe, brilhos apagados), e cada
		// uma passava pela avaliação inteira do Babylon a cada quadro.
		const out = this.cand.data;
		let n = 0;                                                         // (por índice: ver _cut)
		const F = this.filter;
		if (F >= 2) for (let i = 0; i < area.length; i++) { const m = area[i]; if (m.isVisible && m.layerMask !== 0 && m.visibility > 0 && m.isEnabled() && !(m._phCat & H)) out[n++] = m; }
		else for (let i = 0; i < area.length; i++) if (!(area[i]._phCat & H)) out[n++] = area[i];
		const pad = 8, X0 = px, Z0 = pz;
		for (const m of this.dynamic) {
			if ((m._phCat & H) || (F >= 1 && (!m.isVisible || m.layerMask === 0 || !(m.visibility > 0) || !m.isEnabled()))) continue;      // (isEnabled: com os pais — guardado em cache pelo Babylon)
			if (m.alwaysSelectAsActiveMesh || m._cullAlways) { out[n++] = m; continue; }
			let r = m._cullR;
			if (r === undefined) {
				const bi = m.getBoundingInfo && m.getBoundingInfo();
				r = m._cullR = bi ? bi.boundingSphere.radius * Math.max(Math.abs(m.scaling.x), Math.abs(m.scaling.z), 1) : 0;
				if (!bi || r > 40) { m._cullAlways = true; out[n++] = m; continue; }
			}
			// Malha parada (matriz congelada: pedaços do terreno criados depois da carga, com vértices em coordenadas de mundo e
			// posição 0,0,0) vale pelo centro da caixa. Pela posição, os pedaços pequenos (raio ≤ 40 u: ilhotas, pontas de costa)
			// ficavam "na origem" e nunca eram desenhados — o chão sumia e aparecia o mar por baixo das árvores.
			let q;
			if (m.isWorldMatrixFrozen && !m.parent) q = m._cullC || (m._cullC = m.getBoundingInfo().boundingBox.centerWorld.clone());
			else { let root = m; if (!m._cullOwn) while (root.parent) root = root.parent; q = root.position; }      // (_cullOwn: o pai só a sobe pelo relevo — SpriteActor)
			if (Math.abs(q.x - X0) <= hx + r + pad && Math.abs(q.z - Z0) <= hz + r + pad) out[n++] = m;
		}
		this.stats.dynamic = this.dynamic.length; this.stats.candidates = n;
		return this._cut(n);
	}
	// A lista termina em n. O array não encolhe (encolher e crescer de novo a cada varredura vira lixo): só solta as malhas que sobraram.
	_cut(n) {
		const L = this.cand, out = L.data;
		for (let i = n; i < L.length; i++) out[i] = null;
		L.length = n;
		return L;
	}
}
