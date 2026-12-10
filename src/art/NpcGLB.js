// ============================================================================
// NpcGLB — as NPCs MULHERES num modelo 3D de verdade (assets/personagens/mulher_base.glb, com o esqueleto do herói posto por
// tools/glb_rig/rig.cjs), no lugar do boneco do gerador. Ver docs/personagens-3d.md ("NPCs em GLB").
//
// Um modelo só, INÚMERAS pessoas: cada NPC pinta a textura do modelo com as cores da FICHA dela (a mesma que o gerador usa: tom de pele,
// cor da blusa, da calça, do cabelo, do tênis — NpcData.variantSpec, pela linha da paleta do ator), e o porte do corpo (magra, forte,
// gorda) alarga o modelo. A mesma NPC tem sempre as mesmas cores (a ficha não muda).
//   • A textura é separada em REGIÕES uma vez (pele, cabelo, blusa, calça, tênis): cada triângulo da malha diz em que parte do corpo está
//     (pela altura no repouso) e a cor do pixel diz o que é (pele = tom alaranjado; cabelo = escuro na cabeça; blusa = claro no tronco…).
//   • Cada combinação de cores vira uma textura (512 px, guardadas por combinação, as menos usadas saem) e um material compartilhado.
//   • A animação é a do gerador, pelo mesmo retarget do jogador (HeroGLBRig).
// Fica no gerador: fardas (PM, socorrista), quem usa capacete ou colete, e as NPCs de longe (o nível de detalhe mais leve — pequenas
// na tela, o boneco de poucos triângulos basta).
// Config.art.char3d.npcGlb = false (ou ?npcglb=0) desliga.
// ============================================================================

const NpcGLB = {
	url: './assets/personagens/mulher_base.glb',
	get on() {
		const q = typeof location !== 'undefined' ? location.search : '';
		if (/[?&]npcglb=0\b/.test(q)) return false;
		const C = (typeof Config !== 'undefined' && Config.art && Config.art.char3d) || {};
		return C.npcGlb !== false && typeof HeroGLB !== 'undefined' && typeof NpcData !== 'undefined' && NpcData.ok && typeof AssetIO !== 'undefined' && AssetIO.available;
	},
	MAX_LOD: 2,           // até o nível L2 (L3, o menor na tela, fica no gerador)
	BODY_W: { slim: 0.92, normal: 1, muscular: 1.06, heavy: 1.16 },

	// A ficha do ator (a da linha da paleta dele): null se não for NPC do gerador.
	specOf(a) {
		if (typeof NpcArt === 'undefined' || !a || !a.npcType) return null;
		const row = a.npcRow | 0;
		if (!this._rowKey || this._rowN !== NpcArt._rows.size) {          // (linha → chave "tipo#variante", refeito quando nascem linhas)
			this._rowKey = new Map();
			for (const [k, r] of NpcArt._rows) this._rowKey.set(r, k);
			this._rowN = NpcArt._rows.size;
		}
		const k = this._rowKey.get(row);
		return (k && NpcArt._rowSpec.get(k)) || null;
	},
	// Quem vira GLB: mulher, sem farda, capacete, quepe ou colete.
	wants(spec) {
		if (!spec || spec.gender !== 'f') return false;
		if (/^uniform/.test(spec.top || '') || spec.vest || /helmet|police_cap/.test(spec.head || '') || spec.mask) return false;
		return true;
	},

	// A cada quadro, para cada NPC 3D (Char3DActor com paleta), antes do lugar dela: liga, troca ou solta o GLB.
	ensure(C3) {
		const a = C3.actor, key = (a.npcType || '') + ':' + (a.npcRow | 0);
		if (C3._glbKey === key) return;
		C3._glbKey = key;
		const spec = this.specOf(a);
		if (!this.on || !this.wants(spec)) { if (C3.glb) { C3.glb.dispose(); C3.glb = null; } return; }
		const look = this.lookOf(spec);
		if (C3.glb) { this._dress(C3.glb, look); return; }
		if (C3._glbWait) return;
		C3._glbWait = true;
		HeroGLB.load(this.url).then((D) => {
			C3._glbWait = false;
			if (!D || C3.root.isDisposed() || C3.glb || C3._glbKey !== key) { if (C3._glbKey !== key) C3._glbKey = null; return; }
			try {
				C3.glb = new HeroGLBRig(C3.scene, C3, D, { name: 'npc_glb', xray: false, material: this.material(C3.scene, D, look) });
				C3.glb.gate = (C) => !(C.model && (C.model._lod | 0) > this.MAX_LOD);
				this._dress(C3.glb, look);
			} catch (e) { console.warn('[NpcGLB] não montou a NPC:', e); this.failed = true; }
		});
	},
	_dress(R, look) {
		R.shape = { w: look.w, h: 1 };
		const D = R.D, m = this.material(R.mesh.getScene(), D, look);
		if (R.mesh.material !== m) { R.mesh.material = m; R.material = m; }
		R.look = look;
	},

	// As cores da ficha (o tom do meio de cada rampa de 5) e o porte.
	lookOf(spec) {
		const PAL = NpcData.PAL, hex = NpcData.hexrgb, pick = (name, fb, t = 3) => hex((PAL[name] || PAL[fb] || PAL.cinza)[t]);
		const L = {
			skin: pick(spec.skin, 'pele_parda', 3), hair: pick(spec.hair_color, 'preto', 2), top: pick(spec.top_color, 'branco', 3),
			bottom: pick(spec.bottom_color, 'jeans', 2), shoe: pick(spec.shoe_color, 'tenis_branco', 3), w: this.BODY_W[spec.body] || 1,
		};
		L.key = [L.skin, L.hair, L.top, L.bottom, L.shoe].map((c) => c.join('.')).join('|');
		return L;
	},

	// ---------------------------------------------------------------- texturas e materiais por combinação de cores
	_mats: new Map(),     // key → material (as menos usadas saem acima de MAX_MATS)
	MAX_MATS: 40,
	material(scene, D, look) {
		let e = this._mats.get(look.key);
		if (e && !e.mat.isDisposed) { this._mats.delete(look.key); this._mats.set(look.key, e); return e.mat; }       // (vai para o fim: usada agora)
		const base = this._base(scene, D);
		const mat = new BABYLON.StandardMaterial('npc_glb_mat', scene);
		mat.specularColor = new BABYLON.Color3(0.06, 0.06, 0.06); mat.specularPower = 24; mat.backFaceCulling = false;
		mat.diffuseTexture = base ? this._paint(scene, base, look) : null;
		e = { mat };
		this._mats.set(look.key, e);
		while (this._mats.size > this.MAX_MATS) {
			const [k, old] = this._mats.entries().next().value;
			if (scene.meshes.some((m) => m.material === old.mat)) { this._mats.delete(k); this._mats.set(k, old); break; }      // (em uso: fica)
			this._mats.delete(k); if (old.mat.diffuseTexture) old.mat.diffuseTexture.dispose(); old.mat.dispose();
		}
		return mat;
	},
	// A textura do modelo em pixels + o MAPA DE REGIÕES (uma vez por modelo): 0 resto · 1 pele · 2 cabelo · 3 blusa · 4 calça · 5 tênis,
	// e a cor média de cada região (a base da conta da pintura).
	_base(scene, D) {
		if (D._npcBase !== undefined) return D._npcBase;
		D._npcBase = null;
		if (!D.color || typeof document === 'undefined') return null;
		const img = new Image(), url = URL.createObjectURL(new Blob([D.color.bytes], { type: D.color.mime }));
		// (a imagem chega depois: até lá a NPC usa a textura como veio; quem pintou cedo é refeito quando ela chega)
		img.onload = () => {
			URL.revokeObjectURL(url);
			try { D._npcBase = this._regions(D, img); for (const e of this._mats.values()) this._repaint(scene, e); } catch (err) { console.warn('[NpcGLB] regiões:', err); }
		};
		img.src = url;
		return null;
	},
	_repaint(scene, e) {
		const k = [...this._mats.entries()].find(([, v]) => v === e);
		if (!k || !e.mat || e.mat.isDisposed) return;
		const look = { key: k[0] }, parts = k[0].split('|').map((s) => s.split('.').map(Number));
		[look.skin, look.hair, look.top, look.bottom, look.shoe] = parts;
		const old = e.mat.diffuseTexture;
		e.mat.diffuseTexture = this._paint(scene, this._base(scene, this._D), look);
		if (old) old.dispose();
	},
	_regions(D, img) {
		this._D = D;
		const S = 512, c = document.createElement('canvas');
		c.width = c.height = S;
		const g = c.getContext('2d');
		g.drawImage(img, 0, 0, S, S);
		const px = g.getImageData(0, 0, S, S).data;
		// a parte do corpo de cada triângulo (a altura média no repouso, em fração da altura do modelo), pintada no espaço da UV
		let top = 0;
		for (let i = 1; i < D.pos.length; i += 3) top = Math.max(top, D.pos[i]);
		const rc = document.createElement('canvas');
		rc.width = rc.height = S;
		const rg = rc.getContext('2d');
		rg.fillStyle = '#000'; rg.fillRect(0, 0, S, S);
		const PART = ['#000', '#100', '#200', '#300', '#400'];       // 1 cabeça · 2 tronco e braços · 3 pernas · 4 pés
		const I = D.idx, P = D.pos, U = D.uv;
		for (let t = 0; t < I.length; t += 3) {
			const a = I[t], b = I[t + 1], d = I[t + 2], y = (P[a * 3 + 1] + P[b * 3 + 1] + P[d * 3 + 1]) / (3 * top);
			const part = y > 0.8 ? 1 : y > 0.49 ? 2 : y > 0.075 ? 3 : 4;
			rg.fillStyle = 'rgb(' + part * 40 + ',0,0)';
			rg.beginPath();
			rg.moveTo(U[a * 2] * S, U[a * 2 + 1] * S); rg.lineTo(U[b * 2] * S, U[b * 2 + 1] * S); rg.lineTo(U[d * 2] * S, U[d * 2 + 1] * S);
			rg.closePath(); rg.fill(); rg.lineWidth = 1.5; rg.strokeStyle = rg.fillStyle; rg.stroke();
		}
		const pp = rg.getImageData(0, 0, S, S).data, cls = new Uint8Array(S * S), sum = Array.from({ length: 6 }, () => [0, 0, 0, 0]);
		for (let i = 0; i < S * S; i++) {
			const r = px[i * 4] / 255, gg = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255, part = Math.round(pp[i * 4] / 40);
			const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), sat = mx > 0 ? (mx - mn) / mx : 0, lum = 0.3 * r + 0.59 * gg + 0.11 * b;
			let k = 0;
			if (r > gg && gg >= b * 0.85 && sat > 0.28 && mx > 0.18 && r - b > 0.12) k = 1;                       // pele (tom alaranjado)
			else if (part === 1 && lum < 0.3 && sat < 0.5) k = 2;                                               // cabelo
			else if (part === 2 && lum > 0.5 && sat < 0.25) k = 3;                                              // blusa (clara)
			else if ((part === 3 || part === 2) && b > r + 0.02 && lum < 0.5 && lum > 0.04) k = 4;                // calça (azul-escura; o quadril sobe até a cintura)
			else if (part === 4 && lum > 0.5 && sat < 0.25) k = 5;                                              // tênis (claro)
			cls[i] = k;
			if (k) { const s = sum[k]; s[0] += r; s[1] += gg; s[2] += b; s[3]++; }
		}
		// (as bordas das regiões — o pixel misturado na costura, o filtro da imagem — ficavam sem região e apareciam como pontinhos da
		// cor antiga: o pixel sem região, cercado por uma região, entra nela; duas passadas)
		for (let it = 0; it < 2; it++) {
			const nc = cls.slice();
			for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
				const i = y * S + x;
				if (cls[i]) continue;
				const cnt = [0, 0, 0, 0, 0, 0];
				for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cnt[cls[i + dy * S + dx]]++;
				let best = 0;
				for (let k = 1; k < 6; k++) if (cnt[k] > cnt[best] || (best === 0 && cnt[k] >= 4)) best = k;
				if (best && cnt[best] >= 4) nc[i] = best;
			}
			cls.set(nc);
		}
		const avg = sum.map((s) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : [1, 1, 1]));
		return { S, px, cls, avg, lum: avg.map((c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) };
	},
	// Pinta: a PELE multiplica cada canal (o tom muda, a sombra e o detalhe ficam); roupa, cabelo e tênis trocam a cor e guardam o claro e
	// escuro do pixel (a luminância relativa à média da região).
	_paint(scene, B, look) {
		if (!B) return null;
		const S = B.S, out = new Uint8Array(S * S * 4), px = B.px, cls = B.cls, avg = B.avg, lum = B.lum;
		const tgt = [null, look.skin, look.hair, look.top, look.bottom, look.shoe].map((c) => c && [c[0] / 255, c[1] / 255, c[2] / 255]);
		for (let i = 0; i < S * S; i++) {
			const o = i * 4, k = cls[i];
			let r = px[o] / 255, g = px[o + 1] / 255, b = px[o + 2] / 255;
			if (k === 1) { const A = avg[1], T = tgt[1]; r *= T[0] / A[0]; g *= T[1] / A[1]; b *= T[2] / A[2]; }
			else if (k) {
				// (o claro e escuro do pixel, suavizado: as costuras e dobras escuras da calça azul-marinho viravam riscos numa calça clara)
				const T = tgt[k], l = Math.max(0.35, Math.min(1.6, 1 + ((0.3 * r + 0.59 * g + 0.11 * b) / (lum[k] || 1) - 1) * 0.55));
				r = T[0] * l; g = T[1] * l; b = T[2] * l;
			}
			out[o] = Math.min(255, r * 255); out[o + 1] = Math.min(255, g * 255); out[o + 2] = Math.min(255, b * 255); out[o + 3] = 255;
		}
		const t = BABYLON.RawTexture.CreateRGBATexture(out, S, S, scene, true, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
		t.name = 'npc_glb_tex';
		return t;
	},
};
