// ============================================================================
// CarHoles — FUROS DE BALA NA LATARIA. Cada tiro que acerta a chapa deixa um furo (buraco escuro, borda de metal rasgado, tinta
// lascada em volta) que ANDA COM O CARRO: a marca é um quadradinho filho do corpo do veículo (posição e orientação locais), não do
// mundo. Um anel global de MAX marcas (a mais antiga é reaproveitada) e no máximo PER por carro (a mais antiga do carro sai).
// API: CarHoles.add(car, u, v, y, face) — u = para a frente, v = para a direita (m, a partir do centro), y = altura acima do chão
//      do carro; face: 'u' (frente/trás) ou 'v' (lados) · CarHoles.clear(car) (carro realocado/consertado).
// ============================================================================
const CarHoles = {
	MAX: 72, PER: 9, SIZE: 0.085,
	_ring: [], _i: 0, _mats: null,

	_material(scene) {
		if (this._mats) return this._mats;
		const out = [];
		for (let v = 0; v < 3; v++) {
			const tex = new BABYLON.DynamicTexture('carHoleTex' + v, { width: 64, height: 64 }, scene, true), g = tex.getContext(), c = 32;
			g.clearRect(0, 0, 64, 64);
			const rnd = (() => { let a = 1234 + v * 977; return () => ((a = (a * 1664525 + 1013904223) | 0) >>> 8) / 16777216 + 0.5; })();
			// tinta lascada: pétalas irregulares escuras em volta
			g.fillStyle = 'rgba(25,22,20,0.55)'; g.beginPath();
			for (let i = 0; i <= 14; i++) { const a = (i / 14) * 6.2832, r = 17 + rnd() * 10; g[i ? 'lineTo' : 'moveTo'](c + Math.cos(a) * r, c + Math.sin(a) * r); }
			g.fill();
			// a chapa rasgada: anel claro de metal
			g.fillStyle = 'rgba(190,195,200,0.95)'; g.beginPath();
			for (let i = 0; i <= 12; i++) { const a = (i / 12) * 6.2832, r = 9 + rnd() * 3.5; g[i ? 'lineTo' : 'moveTo'](c + Math.cos(a) * r, c + Math.sin(a) * r); }
			g.fill();
			// o buraco
			g.fillStyle = 'rgba(6,6,8,1)'; g.beginPath(); g.arc(c, c, 6 + rnd() * 1.5, 0, 6.2832); g.fill();
			// trincas curtas
			g.strokeStyle = 'rgba(20,18,16,0.7)'; g.lineWidth = 1.3;
			for (let i = 0; i < 4; i++) { const a = rnd() * 6.2832, l = 12 + rnd() * 10; g.beginPath(); g.moveTo(c + Math.cos(a) * 8, c + Math.sin(a) * 8); g.lineTo(c + Math.cos(a) * l, c + Math.sin(a) * l); g.stroke(); }
			tex.hasAlpha = true; tex.update();
			const m = new BABYLON.StandardMaterial('carHoleMat' + v, scene);
			m.diffuseTexture = tex; m.useAlphaFromDiffuseTexture = true; m.opacityTexture = tex; m.specularColor = BABYLON.Color3.Black(); m.emissiveColor = new BABYLON.Color3(0.22, 0.22, 0.24);
			m.backFaceCulling = false; m.zOffset = -2; m.zOffsetUnits = -4;
			out.push(m);
		}
		return (this._mats = out);
	},

	add(car, u, v, y, face) {
		if (!car || !car.body || typeof game === 'undefined' || !game.scene) return;
		const sc = game.scene, mats = this._material(sc), list = car._holes || (car._holes = []);
		if (list.length >= this.PER) this._free(list.shift());
		let m;
		if (this._ring.length < this.MAX) {
			m = BABYLON.MeshBuilder.CreatePlane('carHole', { size: 1 }, sc);
			m.isPickable = false; m.renderingGroupId = 0; m.alphaIndex = 5;
			this._ring.push(m);
		} else {
			m = this._ring[this._i = (this._i + 1) % this.MAX];
			const old = m._car; if (old && old._holes) { const k = old._holes.indexOf(m); if (k >= 0) old._holes.splice(k, 1); }
		}
		const s = this.SIZE * (0.8 + Math.random() * 0.6) * 2;
		m.material = mats[Math.floor(Math.random() * mats.length)];
		m.parent = car.body; m._car = car; m.scaling.setAll(s); m.setEnabled(true);
		const hl = car.halfLen || 2, hw = car.halfW || 0.9, eps = 0.012;
		if (face === 'u') { m.position.set(v, y, (u > 0 ? 1 : -1) * (Math.abs(u) + eps)); m.rotation.set(0, u > 0 ? 0 : Math.PI, Math.random() * 6.28); }
		else { m.position.set((v > 0 ? 1 : -1) * (Math.abs(v) + eps), y, u); m.rotation.set(0, v > 0 ? -Math.PI / 2 : Math.PI / 2, Math.random() * 6.28); }
		list.push(m);
	},

	_free(m) { if (!m) return; m.setEnabled(false); m.parent = null; m._car = null; },
	clear(car) { if (!car || !car._holes) return; for (const m of car._holes) this._free(m); car._holes.length = 0; },
};
