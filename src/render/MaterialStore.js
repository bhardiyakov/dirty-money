// ============================================================================
// MaterialStore — the single place where shared materials live. One instance per (scene, key): asking again returns the same material,
// so the same look is never built twice (each duplicate is one more shader to check, bind and keep in memory).
//   get(scene, key, create, opts)   the material for `key` (create(scene) builds it the first time); opts.freeze = static: frozen
//   freezeStatic(scene, list)       freezes a batch of static materials with the scene's dirty mechanism blocked for the whole batch
//                                   (scene.blockMaterialDirtyMechanism: no per-material "mark dirty" walk over every mesh)
//   release(scene, key)             disposes the material and forgets it (only for materials nobody else uses any more)
//   stats(scene)                    materials in the scene, shared ones, frozen ones and names used more than once (Inspector checks)
// Static means: its properties never change after load. A frozen material still binds its uniforms every frame (fog, lights); it
// only skips the "are my defines still right?" check — Smooth._thaw unfreezes and refreezes after a settings change.
// ============================================================================

const MaterialStore = {
	_byScene: new WeakMap(),

	_map(scene) {
		let m = this._byScene.get(scene);
		if (!m) { m = new Map(); this._byScene.set(scene, m); }
		return m;
	},

	get(scene, key, create, opts) {
		const map = this._map(scene);
		let mat = map.get(key);
		if (mat && !mat._isDisposed) return mat;
		mat = create(scene);
		mat._storeKey = key;
		if (opts && opts.freeze) mat.freeze();
		map.set(key, mat);
		return mat;
	},

	freezeStatic(scene, list) {
		const was = scene.blockMaterialDirtyMechanism;
		scene.blockMaterialDirtyMechanism = true;
		let n = 0;
		try {
			for (const mat of list) {
				if (mat.isFrozen) continue;
				mat.freeze();
				n++;
			}
		} finally {
			scene.blockMaterialDirtyMechanism = was;
		}
		return n;
	},

	release(scene, key) {
		const map = this._map(scene), mat = map.get(key);
		if (!mat) return;
		map.delete(key);
		if (!mat._isDisposed) mat.dispose(false, false);
	},

	stats(scene) {
		const names = new Map();
		let frozen = 0;
		for (const mat of scene.materials) {
			if (mat.isFrozen) frozen++;
			names.set(mat.name, (names.get(mat.name) || 0) + 1);
		}
		const dup = [];
		for (const [name, n] of names) if (n > 1) dup.push(name + ' ×' + n);
		return { materials: scene.materials.length, shared: this._map(scene).size, frozen, duplicateNames: dup };
	},
};

// Mudar um material (textura, brilho, faces…) marca "refazer os defines" nas malhas que o usam. O Babylon procura essas malhas na CENA
// INTEIRA (milhares), a cada propriedade — até a de um material recém-criado, que ninguém usa. A lista de quem usa já existe
// (material.meshMap, mantida pela própria malha): anda só nela. Material dentro de um MultiMaterial não está na lista: caminho antigo.
(function () {
	const M = BABYLON.Material.prototype, markAll = M._markAllSubMeshesAsDirty, resetAll = M.resetDrawCache;
	const inMulti = (mat) => mat.getScene().multiMaterials.some((u) => u.subMaterials.includes(mat));
	const users = (mat, fn) => {
		const map = mat.meshMap;
		for (const id in map) {
			const m = map[id];
			if (!m) { delete map[id]; continue; }                               // (a malha saiu: o Babylon deixa a chave vazia para trás)
			for (const sub of m.subMeshes || []) fn(sub);
		}
	};
	M._markAllSubMeshesAsDirty = function (mark) {
		if (!this.meshMap || inMulti(this)) return markAll.call(this, mark);
		if (this.getScene().blockMaterialDirtyMechanism || this._blockDirtyMechanism) return;
		users(this, (sub) => {
			for (const w of sub._drawWrappers) if (w && w.defines && w.defines.markAllAsDirty && this._materialContext === w.materialContext) mark(w.defines);
		});
	};
	M.resetDrawCache = function () {
		if (!this.meshMap || inMulti(this)) return resetAll.call(this);
		users(this, (sub) => sub.resetDrawCache());
	};
})();
