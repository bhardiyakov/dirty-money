// ============================================================================
// ColliderStreamer — o mundo tem ~2.700 colisores estáticos (prédios, píeres, muretas), mas só os que estão perto do foco da
// câmera precisam existir no Havok. Manter todos custava ~4 ms por frame (o Havok varre todos os corpos a cada passo).
// Aqui os PhysicsAggregate nascem quando o colisor entra no raio `radius` e são destruídos (dispose) quando passa de
// `radius + gap` (histerese). Grade espacial de 128 u: a consulta só olha as células em volta.
// ============================================================================

class ColliderStreamer {
	constructor(physics, colliders, radius = 220, gap = 50) {
		this.physics = physics;
		this.radius = radius; this.gap = gap;
		this.items = colliders.map((c) => ({ c, x: c.x, z: c.z, agg: null, node: null }));
		this.cell = 128;
		this.grid = new Map();
		for (const it of this.items) {
			const k = this._key(Math.floor(it.x / this.cell), Math.floor(it.z / this.cell));
			let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(it);
		}
		this.active = [];
		this._t = 0; this._last = null;
	}

	_key(i, j) { return (i + 4096) * 8192 + (j + 4096); }

	_make(it) {
		const c = it.c, node = it.node = new BABYLON.TransformNode(c.name, this.physics.scene);
		node.position.set(c.x, c.sy / 2, c.z); node.rotation.y = c.rotY;
		const agg = this.physics.addStaticBox(node, new BABYLON.Vector3(c.sx, c.sy, c.sz));
		this.physics.staticBodies.pop();                                  // (quem manda na vida do corpo é o streamer)
		if (c.mask && agg.shape) agg.shape.filterMembershipMask = c.mask;      // (2 = guarda-corpo do viaduto: só a camada de cima colide)
		it.agg = agg;
		this.active.push(it);
	}
	_drop(it) { it.agg.dispose(); it.node.dispose(); it.agg = it.node = null; }

	// Cria até `budget` corpos no raio `R` e descarta até `dropBudget` dos que ficaram longe. Devolve true se não sobrou nada pendente.
	// ms: para antes de `budget` se já gastou isso criando (um corpo do Havok custa de 0,2 a 1 ms).
	refresh(fx, fz, budget = Infinity, R = this.radius, dropBudget = Infinity, ms = Infinity) {
		const t0 = performance.now();
		const S = this.cell, r2 = R * R;
		const i0 = Math.floor((fx - R) / S), i1 = Math.floor((fx + R) / S), j0 = Math.floor((fz - R) / S), j1 = Math.floor((fz + R) / S);
		let made = 0, pending = false;
		for (let i = i0; i <= i1 && !pending; i++) for (let j = j0; j <= j1 && !pending; j++) {
			const a = this.grid.get(this._key(i, j)); if (!a) continue;
			for (const it of a) {
				if (it.agg) continue;
				const dx = it.x - fx, dz = it.z - fz;
				if (dx * dx + dz * dz > r2) continue;
				if (made >= budget || (made > 0 && performance.now() - t0 > ms)) { pending = true; break; }
				this._make(it); made++;
			}
		}
		const far2 = (this.radius + this.gap) * (this.radius + this.gap);
		let dropped = 0;
		for (let k = this.active.length - 1; k >= 0; k--) {
			const it = this.active[k], dx = it.x - fx, dz = it.z - fz;
			if (dx * dx + dz * dz <= far2) continue;
			if (dropped >= dropBudget || (dropped > 0 && performance.now() - t0 > ms * 1.5)) { pending = true; break; }
			this._drop(it); dropped++;
			this.active[k] = this.active[this.active.length - 1]; this.active.pop();
		}
		return !pending;
	}

	// Releases every body (the player went into an interior: the city is unloaded). The next update rebuilds around the focus as
	// after a jump.
	releaseAll() {
		for (const it of this.active) this._drop(it);
		this.active.length = 0;
		this._last = null;
	}

	// Salto (teleporte/respawn): só os corpos até `NEAR` u nascem na hora (o jogador não atravessa nada em volta); o resto nasce 10
	// por quadro, e os que ficaram para trás saem 20 por quadro. Antes, o salto criava e destruía TUDO num quadro só (no centro da
	// cidade: ~170 corpos novos + ~700 descartados, mais o terreno — o engasgo do respawn no hospital/delegacia).
	// hold (lod/AirLod.js: a câmera lá no alto, voando): não cria corpo nenhum e descarta, aos poucos, os que existem (o avião bate pela
	// conta dele). Ao soltar, conta como um salto (os de perto nascem na hora, o resto aos poucos).
	update(dt, fx, fz) {
		const NEAR = 40;
		if (this.hold) {                                   // (voando alto: nenhum corpo serve — sai tudo, 80 a cada 0,25 s)
			this._wasHold = true;
			this._t -= dt;
			if (this._t > 0) return;
			this._t = 0.25;
			for (let k = this.active.length - 1, n = 0; k >= 0 && n < 80; k--, n++) { this._drop(this.active[k]); this.active.pop(); }
			return;
		}
		if (this._wasHold) { this._wasHold = false; this._last = null; }
		const jump = !this._last || Math.abs(fx - this._last.x) + Math.abs(fz - this._last.z) > 160;
		if (jump) {
			this._last = { x: fx, z: fz };
			this.refresh(fx, fz, Infinity, NEAR, 0);
			this._catchUp = true; this._t = 0.25;
			return;
		}
		this._t -= dt;
		if (this._t > 0 && !this._catchUp) return;
		this._t = 0.25;
		this._last = { x: fx, z: fz };
		this._catchUp = !this.refresh(fx, fz, 10, this.radius, 20, 2);      // (small batches: what is left goes on the next frames, not in one 10 ms hitch)
	}
}
