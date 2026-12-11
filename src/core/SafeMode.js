// ============================================================================
// SafeMode — o MODO SEGURO: o jogo confere, nos primeiros segundos, se a imagem está chegando à tela. Cada navegador traduz os
// shaders do seu jeito (o Chrome no Windows, para Direct3D), e um que falhe numa placa pode deixar a tela só com a cor do céu ou
// preta — com o jogo rodando atrás. Aqui isso deixa de ser o fim da linha:
//   • VIGIA: depois da carga, uma vez por segundo, lê uma grade de pontos fora do miolo da tela (o jogador fica no meio). 90% deles
//     na cor do céu (a cor de limpeza, clara) por 4 checagens seguidas = a imagem não está chegando. Tela toda escura NÃO conta: numa madrugada sem luz
//     ela é legítima, e desligar coisas por engano (e lembrar disso) seria pior que não ajudar.
//   • DEGRAUS: desliga um por vez e confere de novo — 1) os efeitos de tela (pós-processamento: gradação, TV de tubo, borrão,
//     antisserrilhado), 2) os personagens 3D (volta o desenho 2,5D), 3) as sombras. Avisa o que desligou.
//   • Lembra (por placa de vídeo): na próxima abertura já começa assim. Ajustes › "Modo seguro" desliga e tenta de novo.
//   • NÃO PARA SEMPRE: o que ficou guardado numa REVISÃO anterior do desenho (REV: sobe quando os shaders mudam — uma placa que
//     falhava pode passar a desenhar) ou há mais de RETRY_DAYS dias (o navegador e o driver se atualizam) é tentado de novo com
//     tudo ligado. A imagem chegou por 8 checagens = esquece o modo seguro; não chegou = os degraus voltam um a um, como da 1ª vez;
//     não deu para saber (tela escura de noite: RETRY_UNKNOWN checagens sem veredito, ou o fim da vigia sem 3 boas) = volta ao que
//     estava guardado e tenta na próxima abertura. (Contado em checagens, não em segundos: num aparelho lento cada quadro demora.)
//   • Nada resolveu: a tela explica e oferece o diagnóstico (core/Diag.js).
// ============================================================================

const SafeMode = {
	KEY: 'safeMode',
	STEPS: [
		['pp', 'efeitos de tela'],
		['char3d', 'personagens 3D no modo simples'],
		['shadows', 'sombras'],
	],
	REV: 3,                    // revisão do desenho (1 = antes do céu/brilho/sombras novos; 3 = compilação paralela testada); suba ao mexer nos shaders de tela
	RETRY_DAYS: 14,
	RETRY_UNKNOWN: 8,          // tentando de novo: 8 checagens sem veredito (tela escura) = volta aos degraus guardados
	GOOD_N: 8,                 // checagens seguidas com imagem = está tudo bem (para de olhar; tentando de novo: esquece o modo seguro)
	WATCH_MS: 90000,           // a vigia só olha o começo do jogo
	state: null,               // { gpu, steps: ['pp', …], rev, when, why } — os degraus aplicados nesta placa
	retry: null,               // o estado antigo, quando esta abertura está tentando de novo com tudo ligado
	applied: new Set(),

	_gpu() { try { const g = Graphics.gpu(); return (g.renderer || '?').slice(0, 160); } catch (e) { return '?'; } },
	get active() { return this.applied.size > 0; },
	_names(ids) { return ids.map((id) => id.startsWith('x:') ? 'sem ' + ((typeof SceneProbe !== 'undefined' && SceneProbe.NAMES[id.slice(2)]) || id.slice(2)) : (this.STEPS.find((s) => s[0] === id) || [id, id])[1]).join(', '); },
	describe() { return this.applied.size ? 'LIGADO — desligou: ' + this._names([...this.applied]) : 'desligado'; },
	// Os pedidos para a ABERTURA desta placa (lidos pelo core/GpuCheck.js antes de qualquer shader): o que a escada não resolveu.
	_flags(s) { return s ? [s.noParallel && 'sem compilação paralela', s.ubo0 && 'sem uniform buffers'].filter(Boolean) : []; },
	// Para o diagnóstico: o que está ligado, desde quando, em que revisão — ou que esta abertura está tentando de novo.
	detail() {
		const day = (t) => { try { return new Date(t).toLocaleDateString('pt-BR'); } catch (e) { return '?'; } };
		const from = (s) => (s.when ? ' desde ' + day(s.when) : ' (data desconhecida)') + ` · revisão ${s.rev || 1} (atual ${this.REV})` + (s.why ? ' · motivo: ' + s.why : '');
		if (this.retry && !this.applied.size) return 'tentando de novo com tudo ligado (estava: ' + this._names(this.retry.steps || []) + from(this.retry) + ')';
		const F = this._flags(this.state);
		return this.describe() + (F.length ? (this.applied.size ? ' · ' : ' — ') + 'abre ' + F.join(' e ') : '') + ((this.applied.size || F.length) && this.state ? from(this.state) : '');
	},
	// Guardado numa revisão anterior do desenho, sem data ou há mais de RETRY_DAYS dias: vale tentar de novo.
	// (Só os pedidos de abertura, sem degraus: não vencem pela data — o retry deles abriria a placa quebrada de novo; só uma revisão nova.)
	_stale(s) { return (s.rev || 1) !== this.REV || ((s.steps || []).length > 0 && !(Date.now() - (s.when || 0) < this.RETRY_DAYS * 864e5)); },

	// Na carga (Game, depois do pós-processamento montado): os degraus guardados para esta placa.
	init(g) {
		const s = Store.getJSON(this.KEY);
		this.state = s && s.gpu === this._gpu() ? s : null;
		this.retry = null;
		if (this.state && this._stale(this.state)) { this.retry = this.state; this.state = null; }
		this.watch(g);
	},
	reset(g) {
		Store.remove(this.KEY);
		this.state = null;
		this.retry = null;
		if (g && g._flash) g._flash('Modo seguro desligado — reabra o jogo para tentar com tudo ligado');
	},

	_apply(g, id) {
		if (this.applied.has(id)) return;
		this.applied.add(id);
		try {
			if (id.startsWith('x:')) { if (typeof SceneProbe !== 'undefined') SceneProbe.apply(g, id.slice(2)); }      // (o que o teste da cena achou)
			else if (id === 'pp') {
				const cam = g.camera.camera;
				if (typeof Trails !== 'undefined') Trails.off = true;
				if (g.crt && g.crt.enabled) g.crt.setEnabled(false);
				for (const pp of cam._postProcesses.slice()) if (pp) { cam.detachPostProcess(pp); pp.dispose(cam); }
				cam._postProcesses.length = 0;
				if (typeof Lighting !== 'undefined') { Lighting.grade = null; Lighting.crt = null; Lighting.bloomFx = null; }
				if (typeof Smooth !== 'undefined') Smooth.pp = null;
			} else if (id === 'char3d') { if (typeof Char3D !== 'undefined' && Char3D.on) Char3D.degrade('modo seguro'); }      // (não desliga: sem o 2,5D, ninguém apareceria)
			else if (id === 'shadows') { if (g.autoQuality && g.autoQuality._shadowsOff) g.autoQuality._shadowsOff(); }
		} catch (e) { console.warn('[SEGURO] degrau ' + id + ' falhou:', e); }
	},
	_remember() {
		this.state = { gpu: this._gpu(), steps: [...this.applied], rev: this.REV, when: Date.now(), why: 'tela só com a cor do céu' };
		this.retry = null;
		Store.setJSON(this.KEY, this.state);
	},

	// ------------------------------------------------------------------ a vigia
	watch(g) {
		const scene = g.scene, eng = g.gameEngine.engine;
		let t0 = 0, last = 0, bad = 0, good = 0, unknown = 0;
		if (this._obs) scene.onAfterRenderObservable.remove(this._obs);                   // (uma vigia só: init de novo troca a anterior)
		const stop = () => { scene.onAfterRenderObservable.remove(obs); if (this._obs === obs) this._obs = null; };
		const back = () => {                                                              // (tentando de novo e sem veredito: volta ao guardado)
			const old = this.retry; this.retry = null; this.state = old;
			for (const id of old.steps || []) this._apply(g, id);
			console.warn('[SEGURO] não deu para conferir a imagem (tela escura?): voltei ao modo seguro guardado — ' + this.describe());
			stop();
		};
		const obs = this._obs = scene.onAfterRenderObservable.add(() => {
			if (!g._bootDone || document.hidden) return;
			const now = performance.now();
			if (!t0) {                                                       // (1º quadro do jogo carregado: os degraus guardados desta placa)
				t0 = now;
				if (this.state) for (const id of this.state.steps || []) this._apply(g, id);
				if (this.applied.size) console.warn('[SEGURO] modo seguro desta placa: ' + this.detail());
				if (this.retry) console.warn('[SEGURO] ' + this.detail());
			}
			if (this._probing) return;                                                        // (o teste da cena está mexendo na cena)
			if (now - last < 1000) return;
			last = now;
			const retrying = this.retry && !this.applied.size;
			const blank = this._blankAsync(scene, eng);
			if (blank === undefined) { last = now - 960; return; }                         // (a leitura da tela ainda está a caminho: olha de novo daqui a pouco)
			const late = now - t0 > this.WATCH_MS, few = Math.min(3, this.GOOD_N);
			if (blank === null) { if (retrying && ++unknown >= this.RETRY_UNKNOWN) back(); else if (late) { if (retrying && good < few) back(); else stop(); } return; }
			if (blank) { bad++; good = 0; } else { good++; bad = 0; }
			if (bad >= 4) {
				bad = 0;
				// 1º: o TESTE DA CENA (core/SceneProbe.js) — uma suspeita por vez na cena de verdade; a que faz o mundo aparecer fica
				if (!this._probed && typeof SceneProbe !== 'undefined') {
					this._probed = true; this._probing = true;
					if (g._flash) g._flash('🛟 A imagem não está chegando à tela — testando o que resolve nesta placa…');
					SceneProbe.run(g, () => this._blank(scene, eng)).then((id) => {
						this._probing = false; last = performance.now();
						if (!id) return;
						this.applied.add('x:' + id); this._remember();
						console.warn('[SEGURO] o mundo voltou sem ' + SceneProbe.NAMES[id] + ': fica assim nesta placa');
						if (g._flash) g._flash('🛟 Modo seguro: a imagem voltou sem ' + SceneProbe.NAMES[id]);
					});
					return;
				}
				const next = this.STEPS.find((s) => !this.applied.has(s[0]));
				if (next) {
					this._apply(g, next[0]);
					this._remember();
					console.warn(`[SEGURO] a imagem não estava chegando à tela: desliguei ${next[1]}`);
					if (g._flash) g._flash(`🛟 Modo seguro: a imagem não aparecia nesta placa de vídeo — desliguei ${next[1]}`);
				} else { this._giveUp(g); stop(); }
			}
			if (this.retry && !this.applied.size && (good >= this.GOOD_N || late)) {          // (tentou de novo com tudo ligado: chegou?)
				if (good >= this.GOOD_N || good >= few && !bad) {
					const o = this.retry, F = o.rev === this.REV ? this._flags(o) : [];       // (os pedidos de abertura valeram nesta abertura: ficam)
					console.warn('[SEGURO] tentei de novo com tudo ligado e a imagem chegou: ' + (F.length ? 'ficam só ' + F.join(' e ') : 'modo seguro desligado nesta placa'));
					if (F.length) { this.state = { gpu: o.gpu, steps: [], rev: this.REV, when: Date.now(), why: o.why, noParallel: !!o.noParallel, ubo0: !!o.ubo0 }; Store.setJSON(this.KEY, this.state); }
					else Store.remove(this.KEY);
					this.retry = null;
				} else { back(); return; }
			}
			if (good >= this.GOOD_N || late) stop();          // (imagem ok por 8 checagens, ou passou o começo: para de olhar)
		});
	},

	// A imagem na tela é só a cor do céu (clara)? Uma leitura da tela inteira logo depois do quadro desenhado e uma grade de 9 × 9
	// pontos FORA do miolo (o jogador fica no meio: no notebook em que o mundo não aparecia, só ele e as partículas apareciam, e a
	// grade do meio via "desenho"). 90% dos pontos na cor de limpeza = a imagem não está chegando.
	// Com efeitos de tela, a cena crua (antes da gradação, que muda a cor do céu) está na entrada do 1º efeito: é ela que se lê.
	_blank(scene, eng) {
		const gl = eng._gl;
		if (!gl) return null;
		try {
			const c = scene.clearColor, cc = [c.r * 255, c.g * 255, c.b * 255];
			if (Math.max(cc[0], cc[1], cc[2]) < 40) return null;                                       // céu escuro: noite/interior — não dá para afirmar
			const cam = scene.activeCamera, pp0 = cam && cam._postProcesses ? cam._postProcesses.find(Boolean) : null;
			const rt = pp0 && pp0.inputTexture, fb = rt && rt._framebuffer;
			let W, H;
			if (fb) { W = rt.width; H = rt.height; eng._bindUnboundFramebuffer(fb); }      // (pelo Babylon: ele lembra qual está ligado)
			else { eng.restoreDefaultFramebuffer(); W = gl.drawingBufferWidth; H = gl.drawingBufferHeight; }
			const n = W * H * 4;
			if (!this._buf || this._buf.length !== n) this._buf = new Uint8Array(n);
			const d = this._buf;
			gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, d);
			if (fb) eng.restoreDefaultFramebuffer();
			let pts = 0, sky = 0;
			for (let j = 1; j < 10; j++) for (let i = 1; i < 10; i++) {
				if (i >= 4 && i <= 6 && j >= 4 && j <= 6) continue;
				const k = (Math.floor(H * j / 10) * W + Math.floor(W * i / 10)) * 4;
				pts++;
				if (Math.abs(d[k] - cc[0]) < 10 && Math.abs(d[k + 1] - cc[1]) < 10 && Math.abs(d[k + 2] - cc[2]) < 10) sky++;
			}
			return sky >= pts * 0.9;
		} catch (e) { return null; }
	},

	// A MESMA CONFERÊNCIA SEM PARAR O JOGO (WebGL2): o _blank lia a tela inteira com readPixels — o processador espera a placa terminar o
	// quadro e copia milhões de pixels; no celular, uma travada a cada segundo no começo do jogo. Aqui só as 9 linhas da grade vão para um
	// buffer na placa (PIXEL_PACK_BUFFER) e são lidas num quadro seguinte, quando a cerca (fenceSync) diz que a cópia acabou.
	// undefined = ainda não; null/true/false como o _blank. Sem WebGL2: o _blank de antes.
	_blankAsync(scene, eng) {
		const gl = eng._gl;
		if (!gl || !(eng.webGLVersion >= 2) || typeof gl.fenceSync !== 'function') return this._blank(scene, eng);
		try {
			const R = this._rb;
			if (R) {
				const st = gl.clientWaitSync(R.sync, 0, 0);
				if (st === gl.TIMEOUT_EXPIRED && performance.now() - R.t < 3000) return undefined;
				gl.deleteSync(R.sync); this._rb = null;
				if (st === gl.TIMEOUT_EXPIRED || st === gl.WAIT_FAILED) return this._blank(scene, eng);      // (placa lenta demais para a cerca: a leitura direta de antes)
				const d = R.buf, W = R.W, cc = R.cc;
				gl.bindBuffer(gl.PIXEL_PACK_BUFFER, R.pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, d); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
				let pts = 0, sky = 0;
				for (let j = 1; j < 10; j++) for (let i = 1; i < 10; i++) {
					if (i >= 4 && i <= 6 && j >= 4 && j <= 6) continue;
					const k = ((j - 1) * W + Math.floor(W * i / 10)) * 4;
					pts++;
					if (Math.abs(d[k] - cc[0]) < 10 && Math.abs(d[k + 1] - cc[1]) < 10 && Math.abs(d[k + 2] - cc[2]) < 10) sky++;
				}
				return sky >= pts * 0.9;
			}
			const c = scene.clearColor, cc = [c.r * 255, c.g * 255, c.b * 255];
			if (Math.max(cc[0], cc[1], cc[2]) < 40) return null;
			const cam = scene.activeCamera, pp0 = cam && cam._postProcesses ? cam._postProcesses.find(Boolean) : null;
			const rt = pp0 && pp0.inputTexture, fb = rt && rt._framebuffer;
			let W, H;
			if (fb) { W = rt.width; H = rt.height; eng._bindUnboundFramebuffer(fb); }
			else { eng.restoreDefaultFramebuffer(); W = gl.drawingBufferWidth; H = gl.drawingBufferHeight; }
			const n = W * 9 * 4;
			if (!this._pbo || this._pboN !== n) { if (this._pbo) gl.deleteBuffer(this._pbo); this._pbo = gl.createBuffer(); this._pboN = n; gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this._pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, n, gl.STREAM_READ); this._pbuf = new Uint8Array(n); }
			else gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this._pbo);
			for (let j = 1; j < 10; j++) gl.readPixels(0, Math.floor(H * j / 10), W, 1, gl.RGBA, gl.UNSIGNED_BYTE, (j - 1) * W * 4);
			gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
			if (fb) eng.restoreDefaultFramebuffer();
			const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
			this._rb = { sync, pbo: this._pbo, buf: this._pbuf, W, cc, t: performance.now() };
			return undefined;
		} catch (e) { this._rb = null; return null; }
	},

	_giveUp(g) {
		console.error('[SEGURO] mesmo com o modo seguro a imagem não aparece nesta placa — teste da cena: ' + (typeof SceneProbe !== 'undefined' ? SceneProbe.label : '-'));
		// ÚLTIMOS RECURSOS, um por abertura (core/GpuCheck.js lê o pedido antes de qualquer shader): 1) sem compilação paralela — no
		// notebook Iris Xe o Firefox, sem ela, desenhava e o Chrome não —; 2) sem uniform buffers. Os degraus da escada não resolveram:
		// saem (a próxima abertura vem com tudo ligado, mais o pedido).
		const st = this.state || (this.state = { gpu: this._gpu(), steps: [], rev: this.REV, when: Date.now(), why: 'tela só com a cor do céu' });
		const ask = typeof GpuCheck !== 'undefined' && GpuCheck.hadParallel && !st.noParallel ? 'noParallel' : !st.ubo0 ? 'ubo0' : null;
		if (ask) {
			st[ask] = true; st.steps = []; st.rev = this.REV; st.when = Date.now();
			Store.setJSON(this.KEY, st);
			console.warn('[SEGURO] na próxima abertura: ' + this._flags(st).join(' e '));
			if (g._flash) g._flash('🛟 Feche e abra o jogo de novo: na próxima abertura ele tenta o modo compatível desta placa');
		}
		if (typeof Diag !== 'undefined' && ask) Diag.open(g, '⚠️ A imagem do jogo não está aparecendo', `O jogo está rodando, mas este navegador não desenha a imagem nesta placa de vídeo. FECHE E ABRA O JOGO DE NOVO: na próxima abertura ele tenta o modo compatível (${this._flags(st).join(' e ')}). Se ainda assim não aparecer, mande este diagnóstico para quem cuida do jogo.`);
		else if (typeof Diag !== 'undefined') Diag.open(g, '⚠️ A imagem do jogo não está aparecendo', 'O jogo está rodando, mas este navegador não está desenhando a imagem nesta placa de vídeo — mesmo com os efeitos, os personagens 3D e as sombras desligados. Tente: atualizar o navegador e o driver da placa de vídeo, ligar "Usar aceleração gráfica" nas configurações do navegador, ou abrir em outro navegador (Edge, Firefox). E mande este diagnóstico para quem cuida do jogo.');
	},
};
