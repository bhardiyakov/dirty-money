// ============================================================================
// SignalProps — os SEMÁFOROS em GLB (assets/props/semaforo.glb: poste, braço, caixa das 3 lentes e caixinha do pedestre — art/PropGLB.js)
// montados por cruzamento, no lugar do desenho de antes (StreetFurniture.signal, que ia no lote "trim").
//
//   Cada poste: o POSTE do modelo; por cabeça de veículo (StreetFurniture.heads: NS/EW na grade, V no nó com diagonal) o BRAÇO na
//   direção da rua, esticado até o comprimento daquele cruzamento (`L`), e a CAIXA na ponta, de frente para quem chega; por travessia,
//   a CAIXINHA DO PEDESTRE no poste, virada para a faixa (a 2ª da grade, mais baixa). Tudo de um pedaço de 128 m numa malha só (o mesmo
//   atlas): 1 desenho por pedaço. O poste é rígido na altura do pé (relevo), como antes.
//   As luzes (TrafficSignals) usam as mesmas medidas (StreetFurniture.LENS_Y / pedY / _glbPed com o GLB ligado).
//   Sem o arquivo (rede, ?props=0 no meio do caminho): fallback() monta o desenho de antes nas mesmas malhas por pedaço.
// ============================================================================

class SignalProps {
	constructor(world) {
		this.w = world;
		this.scene = world.scene;
		this.poles = [];            // { p, gen }
		this.meshes = [];
		this.built = false;
	}
	add(p, gen) { this.poles.push({ p, gen }); }

	_chunks() {
		const C = new Map();
		const C2 = Config.world.detailChunk * 2;      // (instâncias: pedaços 2× maiores — 4 malhas por pedaço, uma por peça do semáforo)
		for (const it of this.poles) { const k = Math.floor(it.p.x / C2) + ',' + Math.floor(it.p.z / C2); (C.get(k) || C.set(k, []).get(k)).push(it); }
		return C;
	}
	_y(p) { return typeof Relief !== 'undefined' && Relief.on ? Relief.at(p.x, p.z) : 0; }

	// As peças de um poste (lista para PropGLB.merge).
	items(p, gen) {
		const S = PropGLB.SIG, SF = StreetFurniture, y = this._y(p), out = [{ group: 'poste', ax: 1, az: 0, fx: 0, fz: 1, x: p.x, y, z: p.z }];
		for (const h of SF.heads(p, gen)) {
			const fl = Math.hypot(h.fx || 0, h.fz || 0) || 1, fx = (h.fx || 0) / fl, fz = (h.fz || 0) / fl;
			if (h.key[0] === 'p') {
				const o = SF.PED_OUT;
				// (o +X do modelo — a presilha — aponta para o poste: a caixinha fica ao lado dele, a lente para a faixa)
				out.push({ group: 'pedestre', ax: -fz, az: fx, fx, fz, x: p.x + fz * o, y: y + (SF.pedY(h.key) - S.ped.y), z: p.z - fx * o });
				continue;
			}
			const L = Math.hypot(h.bx - p.x, h.bz - p.z);
			out.push({ group: 'braco', ax: h.ax, az: h.az, fx, fz, sx: L / S.arm, x: p.x, y, z: p.z });
			out.push({ group: 'caixa', ax: h.ax, az: h.az, fx, fz, x: h.bx + fx * 0.06, y, z: h.bz + fz * 0.06 });
		}
		return out;
	}

	build() {
		if (this.built || !PropGLB.has('semaforo')) return false;
		this.built = true;
		let n = 0;
		for (const [key, L] of this._chunks()) {
			const list = [];
			for (const it of L) for (const q of this.items(it.p, it.gen)) list.push(q);
			const by = {};
			for (const q of list) (by[q.group] = by[q.group] || []).push(q);
			for (const g in by) { const m = PropGLB.thin(this.scene, 'semaforo', g, by[g], 'signalsG_' + key + '_' + g); if (m) this._finish(m), this._lodAdd(m, g), n++; }
		}
		console.log(`[RUA] semáforos em GLB: ${this.poles.length} postes em ${n} pedaços`);
		return true;
	}
	// O desenho de antes (sem o GLB): as mesmas malhas por pedaço, do StreetFurniture.signal.
	fallback() {
		if (this.built) return;
		this.built = true;
		for (const [key, L] of this._chunks()) {
			const b = new MeshBatch();
			for (const it of L) { MeshBatch.anchor = typeof Relief !== 'undefined' && Relief.on ? { h: this._y(it.p) } : null; StreetFurniture.signal(b, it.p, it.gen); }
			MeshBatch.anchor = null;
			const m = b.build('signalsG_' + key, this.scene, this.w.mats.bsolid, { vertexColors: true, receiveShadows: true, alwaysActive: false, relief: true });
			if (m) this._finish(m);
		}
	}
	// ------------------------------------------------------------------ LOD POR POSTE (lod/LodLevels.js; Config.lodLevels.signals)
	// Cada malha (uma peça do semáforo num pedaço de 256 m) separa as instâncias pelo nível de cada poste: a caixinha do pedestre só até
	// o LOD1, poste, braço e caixa até o LOD3, nada no LOD4 (fora da placa). Refeito só quando a câmera troca de quadrado na grade do LOD
	// (lod/LodChunkGrid.js) ou as faixas mudam (nível gráfico, voo); o pedaço inteiro num nível só não é separado. A lente acesa
	// (LensGrid) é cortada no mesmo ponto e no mesmo raio do LOD4.
	// (antes: a malha do pedaço inteiro ia para a placa enquanto a beirada dele estivesse na faixa do miúdo — no Centro ~2.500 peças
	// de semáforo, ~120 mil triângulos, a centenas de metros)
	static ROUTE = {
		pedestre: new Int8Array([0, 0, -1, -1, -1, -1]),
		main: new Int8Array([0, 0, 0, 0, -1, -1]),
	};
	_lodAdd(mesh, part) {
		if (typeof LodLevels === 'undefined' || !LodLevels.on) return;
		const src = mesh._thinInstanceDataStorage && mesh._thinInstanceDataStorage.matrixData;
		if (!src) return;
		const bi = mesh.getBoundingInfo(), S = bi.boundingSphere;
		if (!this._lod) {
			const C = Config.lodLevels;
			this._lod = [];
			this._lodGrid = new LodChunkGrid(C.chunk, C.chunkMargin);
			this._bands = new Float32Array(LodLevels.OUT + 1);
			this.scene.onBeforeRenderObservable.add(() => this._lodTick());
		}
		this._lod.push({
			mesh, src, split: new ThinLodSplitter(src), out: [new Float32Array(src.length)],
			route: part === 'pedestre' ? SignalProps.ROUTE.pedestre : SignalProps.ROUTE.main,
			cx: S.centerWorld.x, cz: S.centerWorld.z, r: S.radiusWorld,
			min: bi.minimum.clone(), max: bi.maximum.clone(), state: -1, lvLo: 0, lvHi: 0, dynamic: false,
		});
	}
	_lodTick() {
		const cam = this.scene.activeCamera;
		if (!cam || !this._lod.length) return;
		const P = cam.globalPosition || cam.position, C = Config.lodLevels.signals, k = LodLevels.scale, B = this._bands;
		LodLevels.bandsInto(B, C.lod1 * k, C.lod2 * k, C.lod3 * k, Math.min(C.lod4 * k, LodLevels.fineBand), Infinity);
		const sig = B[1] + B[2] * 3 + B[3] * 7 + B[4] * 13;
		const moved = this._lodGrid.update(P.x, P.z);
		if (!moved && sig === this._bandSig) return;
		this._bandSig = sig;
		const cx = P.x, cz = P.z, h = C.hysteresis || 0;
		LensGrid.setCut(cx, cz, B[4]);
		for (const e of this._lod) {
			if (e.mesh.isDisposed()) continue;
			const dc = Math.hypot(e.cx - cx, e.cz - cz);
			const lo = LodLevels.pick(Math.max(0, dc - e.r), e.lvLo, B, h), hi = LodLevels.pick(dc + e.r, e.lvHi, B, h);
			e.lvLo = lo; e.lvHi = hi;
			if (lo === hi) this._lodWhole(e, lo);
			else this._lodSplit(e, cx, cz, B, h);
		}
	}
	// O pedaço inteiro num nível: a lista cheia ou nada.
	_lodWhole(e, level) {
		const show = e.route[level] >= 0, state = show ? 1 : 0;
		e.split.setAll(level);
		if (e.state === state) return;
		e.state = state;
		if (show && e.dynamic) { e.out[0].set(e.src); e.mesh.thinInstancePartialBufferUpdate('matrix', e.out[0], 0); }
		e.mesh.thinInstanceCount = show ? e.src.length >> 4 : 0;
		e.mesh.isVisible = show;
	}
	_lodSplit(e, cx, cz, B, h) {
		const n = e.split.split(cx, cz, B, h, e.route, e.out)[0];
		e.state = 2;
		if (!e.dynamic) {
			// (o buffer original é estático: a malha passa para o de saída, reaproveitado; a caixa continua a do pedaço inteiro)
			e.dynamic = true;
			e.mesh.thinInstanceSetBuffer('matrix', e.out[0], 16, false);
			e.mesh.setBoundingInfo(new BABYLON.BoundingInfo(e.min, e.max));
			e.mesh.doNotSyncBoundingInfo = true;
		} else if (n) e.mesh.thinInstancePartialBufferUpdate('matrix', e.out[0].subarray(0, n << 4), 0);
		e.mesh.thinInstanceCount = n;
		e.mesh.isVisible = n > 0;
	}
	_finish(m) {
		m.receiveShadows = true; m.alwaysSelectAsActiveMesh = false;
		m.freezeWorldMatrix();
		if (this.w.shadow) this.w.shadow.addShadowCaster(m);
		this.meshes.push(m);
	}
}
if (typeof window !== 'undefined') window.SignalProps = SignalProps;
