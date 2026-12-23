// ============================================================================
// Occlusion — não desenha o que está INTEIRO atrás dos prédios. O frustum tira o que está fora da tela; na rua, com quadras cheias dos
// dois lados, a maior parte do que sobra (as quadras de trás, a gente e os carros delas) continua escondida pelas fachadas da frente.
//
// O HORIZONTE DE PRÉDIOS: a volta do olho dividida em BINS direções. Para cada uma, os prédios do mais perto ao mais longe deixam degraus
// { distância, inclinação }: além daquela distância, tudo que aparece abaixo daquela inclinação está tapado. Uma malha some quando, em
// TODAS as direções que a caixa dela ocupa, o topo da caixa fica abaixo do degrau de um prédio que está inteiro na frente dela.
// Tudo arredonda para o lado de DESENHAR (o prédio só conta nas direções que cobre por inteiro, encolhido em SHRINK; a caixa da malha usa a
// quina mais perto e o topo): o que se vê nunca some. As paredes do próprio prédio não se tapam (a caixa delas não está atrás dele).
// O horizonte é refeito quando o olho anda; a conta é só na CPU, sem leitura da placa (nem quadro de atraso).
//   Occlusion.filter(scene, candidatas) → a lista do quadro (core/Spatial.js)     Occlusion.hides(x0, y0, z0, x1, y1, z1) → bool
//   `?oclusao=0` desliga (comparar).
// ============================================================================
const Occlusion = {
	BINS: 720, STEPS: 5, RANGE: 260, SHRINK: 0.25, NEAR: 14, MIN_H: 6,
	on: !(typeof location !== 'undefined' && /[?&]oclusao=0\b/.test(location.search)),
	stats: { occluders: 0, tested: 0, hidden: 0 },
	live: false,                                         // o horizonte vale para a câmera de agora
	_out: { data: [], length: 0 },
	_grid: null, _ex: 1e9, _ey: 0, _ez: 0, _yaw: 0,

	// Os prédios que tapam: parede cega do chão ao telhado, assentados (no morro, com pilares embaixo, dá para ver por baixo).
	_build() {
		const N = this.BINS, G = this._grid = new Map();
		this._cos = new Float32Array(N + 1); this._sin = new Float32Array(N + 1);
		for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2 - Math.PI; this._cos[i] = Math.cos(a); this._sin[i] = Math.sin(a); }
		this._n = new Uint8Array(N); this._d = new Float32Array(N * this.STEPS); this._t = new Float32Array(N * this.STEPS);
		const k = this.SHRINK, relief = typeof Relief !== 'undefined' && Relief.on;
		for (const b of CityGrid.blocks) for (const l of b.lots) {
			if (l.safehouse || l.height < this.MIN_H || l.x1 - l.x0 < 5 || l.z1 - l.z0 < 5) continue;
			const A = WorldBuilder.lotAnchor(l), h = A ? A.h : 0;
			if (relief && [[l.x0, l.z0], [l.x1, l.z0], [l.x0, l.z1], [l.x1, l.z1]].some((p) => Relief.at(p[0], p[1]) < h - 0.3)) continue;
			const o = { x0: l.x0 + k, z0: l.z0 + k, x1: l.x1 - k, z1: l.z1 - k, top: h + l.height - k, far: 0 }, key = Math.floor((o.x0 + o.x1) / 128) * 4096 + Math.floor((o.z0 + o.z1) / 128);
			let c = G.get(key); if (!c) G.set(key, c = []); c.push(o);
		}
	},

	// O horizonte visto do olho (ex, ey, ez).
	_horizon(ex, ey, ez) {
		if (!this._grid) this._build();
		this._ex = ex; this._ey = ey; this._ez = ez;
		const R = this.RANGE, near = this._near || (this._near = []), N = this.BINS, K = this.STEPS, cos = this._cos, sin = this._sin, cnt = this._n, D = this._d, T = this._t, U = N / (Math.PI * 2);
		near.length = 0; cnt.fill(0);
		for (let i = Math.floor((ex - R) / 64); i <= Math.floor((ex + R) / 64); i++) for (let j = Math.floor((ez - R) / 64); j <= Math.floor((ez + R) / 64); j++) {
			const c = this._grid.get(i * 4096 + j);
			if (c) for (const o of c) {
				if (ex > o.x0 - 0.5 && ex < o.x1 + 0.5 && ez > o.z0 - 0.5 && ez < o.z1 + 0.5) continue;      // (o olho dentro ou colado)
				o.far = hypot(Math.max(Math.abs(o.x0 - ex), Math.abs(o.x1 - ex)), Math.max(Math.abs(o.z0 - ez), Math.abs(o.z1 - ez)));
				near.push(o);
			}
		}
		near.sort((a, b) => a.far - b.far);
		for (const o of near) {
			const mid = Math.atan2((o.z0 + o.z1) / 2 - ez, (o.x0 + o.x1) / 2 - ex), S = this._span(o.x0 - ex, o.z0 - ez, o.x1 - ex, o.z1 - ez, mid), dy = o.top - ey;
			const close = Math.max(0.5, hypot(Math.max(o.x0 - ex, 0, ex - o.x1), Math.max(o.z0 - ez, 0, ez - o.z1)));
			const a = Math.ceil((mid + S[0] + Math.PI) * U), b = Math.floor((mid + S[1] + Math.PI) * U);
			let e0 = -1;
			for (let i = a; i <= b; i++) {
				// a distância até a parede nas duas beiradas da direção (entre elas é sempre menor: a caixa é convexa)
				const q = ((i % N) + N) % N, c = cos[q], s = sin[q], X = c > 1e-6 ? (o.x0 - ex) / c : c < -1e-6 ? (o.x1 - ex) / c : -1e9, Z = s > 1e-6 ? (o.z0 - ez) / s : s < -1e-6 ? (o.z1 - ez) / s : -1e9, e1 = Math.max(X, Z, 0.01);
				if (i > a) {
					const p = (q + N - 1) % N, n = cnt[p], t = dy > 0 ? dy / Math.max(e0, e1) : dy / close;      // (olho acima do telhado: o raio entra por cima; vale a distância mais curta)
					if (!n || (n < K && t > T[p * K + n - 1])) { D[p * K + n] = o.far; T[p * K + n] = t; cnt[p] = n + 1; }
				}
				e0 = e1;
			}
		}
		this.stats.occluders = near.length;
	},
	// O ângulo da caixa (relativa ao olho) para cada lado da direção `mid`: [menor, maior].
	_s: [0, 0],
	_span(x0, z0, x1, z1, mid) {
		const P = Math.PI, S = this._s; S[0] = 9; S[1] = -9;
		for (let k = 0; k < 4; k++) {
			let a = Math.atan2(k & 2 ? z1 : z0, k & 1 ? x1 : x0) - mid;
			if (a > P) a -= 2 * P; else if (a < -P) a += 2 * P;
			if (a < S[0]) S[0] = a; if (a > S[1]) S[1] = a;
		}
		return S;
	},

	// A caixa está inteira atrás dos prédios?
	hides(x0, y0, z0, x1, y1, z1) {
		const ex = this._ex, ez = this._ez, dx = Math.max(x0 - ex, 0, ex - x1), dz = Math.max(z0 - ez, 0, ez - z1), d = Math.sqrt(dx * dx + dz * dz);
		if (!(d > this.NEAR)) return false;
		const dy = y1 - this._ey, N = this.BINS, K = this.STEPS, cnt = this._n, D = this._d, T = this._t, U = N / (Math.PI * 2);
		const t = dy > 0 ? dy / d : dy / hypot(Math.max(Math.abs(x0 - ex), Math.abs(x1 - ex)), Math.max(Math.abs(z0 - ez), Math.abs(z1 - ez)));
		const mid = Math.atan2((z0 + z1) / 2 - ez, (x0 + x1) / 2 - ex), S = this._span(x0 - ex, z0 - ez, x1 - ex, z1 - ez, mid);
		for (let i = Math.floor((mid + S[0] + Math.PI) * U), b = Math.floor((mid + S[1] + Math.PI) * U); i <= b; i++) {
			const p = ((i % N) + N) % N;
			let k = cnt[p] - 1;
			while (k >= 0 && D[p * K + k] > d) k--;
			if (k < 0 || T[p * K + k] < t) return false;
		}
		return true;
	},

	// Uma pessoa de pé em (x, z), com o meio do corpo na altura y, está atrás dos prédios? (Pelo horizonte do último quadro.)
	point(x, y, z) { return this.live && this.hides(x - 0.4, y - 1, z - 0.4, x + 0.4, y + 1, z + 0.4); },

	filter(scene, list) {
		const cam = scene.activeCamera, st = this.stats;
		if (!this.on || cam !== Zones.camera || !(cam.position.y < 400) || (typeof Interiors !== 'undefined' && Interiors.active)) { st.hidden = 0; this.live = false; return list; }
		const E = cam.globalPosition, P = scene.frustumPlanes, out = this._out.data, A = list.data;
		if (Math.abs(E.x - this._ex) + Math.abs(E.y - this._ey) + Math.abs(E.z - this._ez) > 0.02) this._horizon(E.x, E.y, E.z);
		this.live = true;
		let n = 0; st.tested = st.hidden = 0;                                       // (por índice: `length = 0` soltaria a memória da lista a cada quadro)
		for (let i = 0; i < list.length; i++) {
			const m = A[i];
			if (!m.alwaysSelectAsActiveMesh && !m._cullAlways) {
				if (!m.isWorldMatrixFrozen) m.computeWorldMatrix();                          // (a caixa de quem anda: o Babylon faria o mesmo logo depois)
				const b = m.getBoundingInfo().boundingBox, a = b.minimumWorld, z = b.maximumWorld;
				if (m.isInFrustum(P)) { st.tested++; if (this.hides(a.x, a.y, a.z, z.x, z.y, z.z)) { st.hidden++; continue; } }
			}
			out[n++] = m;
		}
		for (let i = n; i < this._out.length; i++) out[i] = null;                   // (solta as malhas que sobraram, sem encolher o array)
		this._out.length = n;
		return this._out;
	},
};
