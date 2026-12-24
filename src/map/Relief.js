// ============================================================================
// Relief — o RELEVO DE VERDADE (Config.relief): o mapa de alturas do WorldMap (morros, favelas, encostas — até ~80 m) deixa de ser só
// sombreado e vira altura na tela. A física, a navegação e a lógica do jogo seguem no plano (x, z); quem DESENHA soma a altura do chão:
//   • o mundo estático: MeshBatch.build desloca cada vértice (o chão e as ruas seguem a encosta — os pisos grandes são subdivididos
//     antes); construção (MeshBatch.anchor) fica NIVELADA: a parte de cima sobe por igual (a altura do meio do lote) e só a base desce
//     até o chão — no morro, a casa ganha a parede de baixo, como um barraco em cima de pilares;
//   • árvores 3D, brilhos (GlowBatch), personagens 2,5D (SpriteActor), carros 3D (inclinados pela encosta), sombras e a câmera.
//   at(x, z)            altura do chão (m) em (x, z) — 0 com o relevo desligado (`?relevo=0`). Em cima de uma PONTE, o tabuleiro: quem
//                       anda, dirige, sangra ou brilha lá em cima sobe junto (deck). Quem está EMBAIXO dela (nadando, de barco) usa ground.
//   ground(x, z)        só o terreno (sem o tabuleiro das pontes) — o mundo estático (MeshBatch) e quem passa por baixo
//   deck(x, z)          a altura do tabuleiro de ponte em (x, z) acima do terreno (RoadPlan.bridgeH) — 0 fora dele
//   slope(x, z, dx, dz) inclinação (m/m) andando na direção (dx, dz) normalizada
// ============================================================================

const Relief = {
	get on() { return !!(Config.relief && Config.relief.on && typeof WorldMap !== 'undefined' && WorldMap.h); },
	at(x, z) {
		if (!this.on || !WorldMap.inWorld(x, z)) return 0;                 // (fora do mundo — o palco dos interiores: chão plano)
		return WorldMap.heightAt(x, z) * Config.relief.scale + RoadPlan.bridgeH(x, z);
	},
	ground(x, z) {
		if (!this.on || !WorldMap.inWorld(x, z)) return 0;
		return WorldMap.heightAt(x, z) * Config.relief.scale;
	},
	deck(x, z) { return this.on && typeof RoadPlan !== 'undefined' ? RoadPlan.bridgeH(x, z) : 0; },
	// O CHÃO DE VERDADE onde se pisa: o terreno somado ao que a malha de chão desenhada tem a mais ali (calçada, praça, gramado de
	// quarteirão: ~0,18 m; a rua e a terra da favela: ~0,02 m) — GroundLift, lido das próprias malhas na carga. Quem pisa no chão (gente,
	// carro, item, marca no asfalto, sangue) usa floor(); `at` segue sendo o terreno cru (o que as construções e os postes usam).
	floor(x, z) { return this.at(x, z) + this.lift(x, z); },
	// O que a malha de chão tem a mais que o terreno em (x, z), em metros (0 fora do que foi lido e em cima de ponte).
	lift(x, z) {
		if (!GroundLift.g || !this.on) return 0;
		if (typeof RoadPlan !== 'undefined' && RoadPlan.bridgeH(x, z) > 0.05) return 0;
		return GroundLift.get(x, z);
	},
	// lift() suavizado por objeto (carro subindo no meio-fio sem tranco): guarda o valor em `o._gl`.
	liftSmooth(o, x, z, k = 0.3) {
		const t = this.lift(x, z);
		o._gl = o._gl === undefined ? t : o._gl + (t - o._gl) * k;
		return o._gl;
	},
	// Writes the normal of the terrain at (x, z) into N[o..o+2] (left as it is where the ground is level): the light of the sun on the hills.
	tilt(N, o, x, z) {
		if (!this.on || !WorldMap.inWorld(x, z)) return;
		const g = WorldMap.gradient(x, z);
		if (!g) return;
		const k = Config.relief.scale, gx = g[0] * k, gz = g[1] * k, l = 1 / Math.hypot(gx, 1, gz);
		N[o] = -gx * l; N[o + 1] = l; N[o + 2] = -gz * l;
	},
	slope(x, z, dx, dz) {
		if (!this.on) return 0;
		const e = 1.5;
		return (this.at(x + dx * e, z + dz * e) - this.at(x - dx * e, z - dz * e)) / (2 * e);
	},
};

// ============================================================================
// GroundLift — a altura que o CHÃO DESENHADO tem acima do terreno (Relief.ground), numa grade de 1 m, lida das malhas do chão quando
// o MeshBatch as monta (calçadas, praças, gramado e concreto dos quarteirões, ruas, asfalto, transições de terra). Antes, quem pisava
// no chão (gente, itens, carros, sangue, pegadas) adivinhava: o boneco subia 0,18 m em "dentro de um quarteirão fora da pista", o que
// errava a calçada fora dessas regras (afundava 18 cm) e a terra da favela (flutuava 16 cm). Agora a altura vem do que está na tela.
// Cada célula guarda centímetros (Int8; -128 = sem dado). Onde duas malhas se sobrepõem fica a mais alta (a calçada sobre a rua).
// ============================================================================
const GroundLift = {
	CELL: 1, g: null, nx: 0, nz: 0, x0: 0, z0: 0,
	RE: /^world_(sidewalk|open_|blend_|road|asphalt|sett)/,
	// ESTRUTURAS onde se pisa (o pé não afunda em nada — só no mar): meio-fio, acabamentos (degraus, lombadas, decks, plataformas,
	// canteiros baixos), lajes e pisos dos prédios, quintais, faixas. Delas só entram as faces viradas para CIMA e baixas o bastante para
	// subir andando (STEP acima do terreno): o telhado, a copa e o que fica acima da cabeça não viram chão. Água, vegetação e lavoura,
	// não (o mar e o lago seguem molhando o pé).
	STRUCT: /^world_(curb|trim|xtrim|btrim|broad|bsidewalk|yard_|xroad|gutter|shop\d*@|walls_|decal)/,
	STEP: 0.6,
	_init() {
		const W = Config.world; this.x0 = W.minX; this.z0 = W.minZ;
		this.nx = Math.ceil((W.maxX - W.minX) / this.CELL); this.nz = Math.ceil((W.maxZ - W.minZ) / this.CELL);
		this.g = new Int8Array(this.nx * this.nz).fill(-128);
	},
	// Lê as malhas de chão (posições JÁ no relevo; triângulos): chamado pelo MeshBatch.build com o nome da malha.
	stamp(name, P, I) {
		const ground = this.RE.test(name), struct = !ground && this.STRUCT.test(name);
		if ((!ground && !struct) || !P || !I) return;
		if (!this.g) this._init();
		const STEP = this.STEP;
		const g = this.g, nx = this.nx, nz = this.nz, C = this.CELL, x0 = this.x0, z0 = this.z0, on = typeof Relief !== 'undefined' && Relief.on;
		for (let t = 0; t + 2 < I.length; t += 3) {
			const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
			const ax = P[a], ay = P[a + 1], az = P[a + 2], bx = P[b], by = P[b + 1], bz = P[b + 2], cx = P[c], cy = P[c + 1], cz = P[c + 2];
			const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
			if (Math.abs(den) < 1e-9) continue;
			if (struct) {                                                            // (estrutura: só a face de cima — |normal.y| > 0,7)
				const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
				const nx_ = uy * vz - uz * vy, ny_ = uz * vx - ux * vz, nz_ = ux * vy - uy * vx;
				if (Math.abs(ny_) < 0.7 * Math.hypot(nx_, ny_, nz_)) continue;
			}
			const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / C)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / C));
			const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / C)), j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - z0) / C));
			for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
				const px = x0 + (i + 0.5) * C, pz = z0 + (j + 0.5) * C;
				const u = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / den, v = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / den, w = 1 - u - v;
				if (u < -0.001 || v < -0.001 || w < -0.001) continue;
				const lift = ay * u + by * v + cy * w - (on ? Relief.ground(px, pz) : 0);
				if (struct && (lift > STEP || lift < -0.05)) continue;                 // (alto demais para subir andando: não é chão)
				const q = Math.max(-100, Math.min(100, Math.round(lift * 100))), k = j * nx + i;
				if (q > g[k]) g[k] = q;
			}
		}
	},
	get(x, z) {
		const i = Math.floor((x - this.x0) / this.CELL), j = Math.floor((z - this.z0) / this.CELL);
		if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return 0;
		const q = this.g[j * this.nx + i];
		return q === -128 ? 0 : q / 100;
	},
};
