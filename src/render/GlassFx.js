// ============================================================================
// GlassFx — ESTILHAÇOS DE VIDRO de verdade. Antes um vidro quebrado soltava a mesma "explosão" de brilho azul de qualquer faísca
// (quadros luminosos que sobem e somem). Agora cada quebra jorra CACOS 3D: lascas triangulares finas, de tamanhos diferentes, que
// saem do vidro na direção do impacto (e para os lados), giram no ar, caem com a gravidade, quicam no chão, escorregam e ficam
// espalhadas um tempo (brilhando de leve) antes de sumir. Uma malha só (thin instances, 1 desenho) com um anel de MAX cacos.
// API: GlassFx.burst(x, y, z, dirx, dirz, { n, speed, spread, size, up }) · GlassFx.update(dt) (todo quadro, Game).
// ============================================================================
const GlassFx = {
	MAX: 320,
	LIFE: 7,                 // s no chão até sumir (os últimos 1,2 s esmaecem)
	_i: 0,

	init(scene) {
		if (this.mesh && this.scene === scene) return;
		this.scene = scene;
		const N = this.MAX;
		this.P = new Float32Array(N * 3); this.V = new Float32Array(N * 3); this.R = new Float32Array(N * 3); this.W = new Float32Array(N * 3);
		this.S = new Float32Array(N); this.T = new Float32Array(N).fill(1e9); this.Y = new Float32Array(N);
		this.mats = new Float32Array(N * 16); this.cols = new Float32Array(N * 4);
		// a lasca: triângulo achatado, ponta aguda (um cantinho de vidro)
		const mesh = this.mesh = new BABYLON.Mesh('glassShards', scene), vd = new BABYLON.VertexData();
		vd.positions = [0, 0, 0.5, -0.32, 0, -0.28, 0.4, 0, -0.18, 0, 0.02, 0.5, -0.32, 0.02, -0.28, 0.4, 0.02, -0.18];
		vd.indices = [0, 1, 2, 3, 5, 4, 0, 3, 1, 3, 4, 1, 1, 4, 2, 4, 5, 2, 2, 5, 0, 5, 3, 0];
		vd.normals = []; BABYLON.VertexData.ComputeNormals(vd.positions, vd.indices, vd.normals); vd.applyToMesh(mesh);
		const m = new BABYLON.StandardMaterial('glassShardMat', scene);
		m.diffuseColor = new BABYLON.Color3(0.78, 0.9, 0.95); m.specularColor = new BABYLON.Color3(1, 1, 1); m.specularPower = 64;
		m.emissiveColor = new BABYLON.Color3(0.16, 0.22, 0.25); m.backFaceCulling = false; m.alpha = 0.92;
		mesh.material = m; mesh.hasVertexAlpha = true; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true;
		mesh.thinInstanceSetBuffer('matrix', this.mats, 16, false);
		mesh.thinInstanceSetBuffer('color', this.cols, 4, false);
		mesh.thinInstanceCount = 0;
	},

	ground(x, z) { try { return typeof Relief !== 'undefined' && Relief.floor ? Relief.floor(x, z) : 0; } catch (e) { return 0; } },

	// Jorro de cacos em (x, y, z), para a direção (dirx, dirz) (unitária; 0,0 = para todos os lados). n = quantidade; speed = m/s da
	// saída (o impacto de um tiro é pouco, uma batida é muito); spread = abertura (0 = reto, 1 = leque aberto); size = lado médio (m).
	burst(x, y, z, dirx = 0, dirz = 0, o = {}) {
		if (typeof game === 'undefined' || !game.scene) return;
		this.init(game.scene);
		const n = Math.min(this.MAX, o.n || 26), sp = o.speed || 4, spread = o.spread == null ? 0.7 : o.spread, size = o.size || 0.07, up = o.up == null ? 1.4 : o.up;
		const dl = Math.hypot(dirx, dirz); if (dl > 1e-4) { dirx /= dl; dirz /= dl; }
		for (let k = 0; k < n; k++) {
			const i = this._i = (this._i + 1) % this.MAX, a = Math.random() * 6.283, r = Math.random();
			const s = sp * (0.35 + Math.random() * 0.85);
			const cx = Math.cos(a) * spread * r, cz = Math.sin(a) * spread * r;
			const vx = (dirx * (dl > 1e-4 ? 1 : 0) + cx) * s + (o.vx || 0), vz = (dirz * (dl > 1e-4 ? 1 : 0) + cz) * s + (o.vz || 0), vy = (up * (0.3 + Math.random() * 0.9)) * (0.5 + sp * 0.12);
			const j = i * 3;
			this.P[j] = x + (Math.random() - 0.5) * 0.5; this.P[j + 1] = y + (Math.random() - 0.5) * 0.3; this.P[j + 2] = z + (Math.random() - 0.5) * 0.5;
			this.V[j] = vx; this.V[j + 1] = vy; this.V[j + 2] = vz;
			this.R[j] = Math.random() * 6.28; this.R[j + 1] = Math.random() * 6.28; this.R[j + 2] = Math.random() * 6.28;
			this.W[j] = (Math.random() - 0.5) * 22; this.W[j + 1] = (Math.random() - 0.5) * 22; this.W[j + 2] = (Math.random() - 0.5) * 22;
			this.S[i] = size * (0.5 + Math.random() * 1.6) * (Math.random() < 0.12 ? 1.9 : 1);          // (de vez em quando um caco grande)
			this.T[i] = 0; this.Y[i] = 0;
			const tint = 0.85 + Math.random() * 0.15, c = i * 4;
			this.cols[c] = tint * 0.95; this.cols[c + 1] = tint; this.cols[c + 2] = 1; this.cols[c + 3] = 1;
		}
		this.live = true;
	},

	update(dt) {
		if (!this.mesh || !this.live) return;
		dt = Math.min(dt, 0.05);
		const N = this.MAX, P = this.P, V = this.V, R = this.R, W = this.W, M = this.mats;
		let alive = 0;
		for (let i = 0; i < N; i++) {
			const o = i * 16;
			if (this.T[i] > this.LIFE + 0.1) { if (M[o + 15] !== 0) { M.fill(0, o, o + 16); this.cols[i * 4 + 3] = 0; } continue; }
			alive++;
			const j = i * 3, t = this.T[i] += dt;
			const gy = this.ground(P[j], P[j + 2]) + 0.012;
			if (!this.Y[i]) {                                                       // no ar
				V[j + 1] -= 13.5 * dt; V[j] *= 1 - 0.6 * dt; V[j + 2] *= 1 - 0.6 * dt;
				P[j] += V[j] * dt; P[j + 1] += V[j + 1] * dt; P[j + 2] += V[j + 2] * dt;
				R[j] += W[j] * dt; R[j + 1] += W[j + 1] * dt; R[j + 2] += W[j + 2] * dt;
				if (P[j + 1] <= gy) {
					P[j + 1] = gy;
					if (V[j + 1] < -1.6) { V[j + 1] *= -0.28; V[j] *= 0.55; V[j + 2] *= 0.55; W[j] *= 0.4; W[j + 1] *= 0.4; W[j + 2] *= 0.4; }
					else { this.Y[i] = 1; R[j] = 1.5708 * Math.round(R[j] / 1.5708) * 0 + 0; R[j + 2] = 0; }      // (parou: deitado no chão, só gira em Y)
				}
			} else {                                                                // no chão: escorrega e para
				P[j] += V[j] * dt; P[j + 2] += V[j + 2] * dt; V[j] *= 1 - 5 * dt; V[j + 2] *= 1 - 5 * dt; P[j + 1] = gy;
				R[j + 1] += W[j + 1] * dt * 0.2; W[j + 1] *= 1 - 4 * dt;
			}
			const s = this.S[i], cy = Math.cos(R[j + 1]), sy = Math.sin(R[j + 1]), cx = Math.cos(R[j]), sx = Math.sin(R[j]), cz = Math.cos(R[j + 2]), sz = Math.sin(R[j + 2]);
			// matriz = escala · Rx · Ry · Rz (linhas), traslação — o suficiente para a lasca virar em 3D
			const r00 = cy * cz, r01 = cy * sz, r02 = -sy;
			const r10 = sx * sy * cz - cx * sz, r11 = sx * sy * sz + cx * cz, r12 = sx * cy;
			const r20 = cx * sy * cz + sx * sz, r21 = cx * sy * sz - sx * cz, r22 = cx * cy;
			M[o] = r00 * s; M[o + 1] = r01 * s; M[o + 2] = r02 * s; M[o + 3] = 0;
			M[o + 4] = r10 * s; M[o + 5] = r11 * s; M[o + 6] = r12 * s; M[o + 7] = 0;
			M[o + 8] = r20 * s; M[o + 9] = r21 * s; M[o + 10] = r22 * s; M[o + 11] = 0;
			M[o + 12] = P[j]; M[o + 13] = P[j + 1]; M[o + 14] = P[j + 2]; M[o + 15] = 1;
			this.cols[i * 4 + 3] = t > this.LIFE - 1.2 ? Math.max(0, (this.LIFE - t) / 1.2) : 1;
		}
		this.mesh.thinInstanceCount = N;
		this.mesh.thinInstanceBufferUpdated('matrix'); this.mesh.thinInstanceBufferUpdated('color');
		if (!alive) this.live = false;
	},
};
