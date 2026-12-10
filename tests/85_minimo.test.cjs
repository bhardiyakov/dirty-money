// NÍVEL MÍNIMO (celular de entrada — core/Graphics.js, MIN) e o Low que já abre leve:
//   • Mínimo = o Low com os cortes de processador já ligados: metade da gente e do trânsito do Low, névoa a 50 m, 3D das pessoas até 32 m,
//     fachadas só com molduras e ar-condicionado, sem peças nos telhados nem pássaros, vida da cidade baixa, terreno em raio de 130 m;
//     Graphics.level continua 'low' (as tabelas por nível valem) e Graphics.minimal marca o corte;
//   • Low: desde a abertura, a pose de meia distância para longe a cada 2, 3 e 4 quadros e a lógica de longe a partir de 15 m;
//   • automático: a qualidade automática que esgota a escada de processador no Low deixa o aviso gfxMinNext — a próxima abertura vem
//     no Mínimo; escolher o nível à mão apaga o aviso.
const { boot, gameWait, leave } = require('./lib.cjs');

const perfil = () => {
	const P = Config.perf, W = Walls3D, R = Roofs3D;
	let peças = 0, molduras = 0, props = 0;
	for (const [kd, m] of Object.entries((W._built && W._built.meshes) || {})) { const n = (m && m.thinInstanceCount) | 0; if (kd === 'frame' || kd === 'ac') molduras += n; else peças += n; }
	for (const K of (R._built && R._built.parts) || []) if (K.meshes[0]) props += K.meshes[0].thinInstanceCount | 0;
	return {
		level: Graphics.level, minimal: !!Graphics.minimal, name: Graphics.levelName(), pm: !!P.minimal, every: Char3D.LOD_EVERY.join(','), hR: P.halfFarR, half: !!P.halfFar,
		far: Config.camera.chase.far, hz: typeof Horizon !== 'undefined' ? Horizon.start : 0, npc: Config.npc.count, cars: Config.traffic.count, load: Config.world.loadRadius, life: Life.level(),
		birds: game.birds ? game.birds.birds.length : 0, cover: Trees3D.coverOn, peças, molduras, props,
		ao: game.scene.meshes.filter((m) => /^world_ao/.test(m.name)).length, wires: game.scene.meshes.filter((m) => /^wires/.test(m.name)).length,
		dish: (FavelaDetail.stats.baked || 0) + game.scene.meshes.filter((m) => /^world_fav_(dish|ac)/.test(m.name)).length, halfLogic: !!P.halfLogic,
		wallMats: new Set(game.scene.meshes.filter((m) => /^world_walls_fav/.test(m.name) && m.material).map((m) => m.material.name)).size,
		roofRelief: R._built ? R._built.kinds.reduce((a, K) => a + K.D.buckets.filter((q) => q.band === 0 || q.band === 1).length, 0) : -1,
		sorted: !!game.scene._renderingManager._renderingGroups[0] && game.scene._renderingManager._renderingGroups[0]._renderOpaque !== BABYLON.RenderingGroup.renderUnsorted,
	};
};

module.exports = {
	name: 'minimo',
	async run(ctx, c) {
		// ------------------------------------------------------------------ Low: já abre com os cortes discretos
		{
			const { page, errors, close } = await boot(ctx, { query: 'gfx=low' });
			page.setDefaultTimeout(0);
			await page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; if (game.autoQuality) game.autoQuality.off = true; });
			await gameWait(page, 1, 120000);
			const lo = await page.evaluate(perfil);
			c.ok(lo.level === 'low' && !lo.minimal && lo.name === 'Low' && lo.half && lo.every === '1,2,3,4' && lo.hR === 15, `Low abre leve: pose de longe a cada ${lo.every} quadros, lógica de longe além de ${lo.hR} m`);
			globalThis.__low = lo;
			// (a escada de processador esgotada no Low automático deixa o aviso para a próxima abertura)
			const aviso = await page.evaluate(() => {
				const q = game.autoQuality, s = Store.getJSON('settings', null) || {}; delete s.graphics; Store.setJSON('settings', s); Store.remove('gfxMinNext');
				const ch = Graphics.choice; Graphics.choice = 'auto'; q.gpuSteps = true;
				while (q.cpuLevel < AutoQuality.CPU_STEPS.length) q._cpuDown();
				const set = !!Store.getJSON('gfxMinNext', null); Graphics.choice = ch;
				return { set, every: Char3D.LOD_EVERY.join(','), hR: Config.perf.halfFarR };
			});
			c.ok(aviso.set && aviso.every === '1,2,4,6' && aviso.hR === 12, `escada de processador esgotada no Low automático: a próxima abertura vem no Mínimo (pose ${aviso.every}, longe além de ${aviso.hR} m)`);
			c.noErrors(errors, 'Low');
			await close();
		}
		// ------------------------------------------------------------------ Mínimo
		const { page, errors, close } = await boot(ctx, { touch: true, width: 915, height: 412, query: 'gfx=min&celular' });
		page.setDefaultTimeout(0);
		await page.evaluate(() => { Tutorial.skip(); game.player.invulnerable = true; if (game.autoQuality) game.autoQuality.off = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 14; game.dayNight.apply(); });
		await leave(page);
		await gameWait(page, 3, 120000);
		const mn = await page.evaluate(perfil), lo = globalThis.__low;
		c.ok(mn.level === 'low' && mn.minimal && mn.pm && mn.name === 'Mínimo', `?gfx=min: Mínimo (Graphics.level ${mn.level}, minimal)`);
		c.ok(mn.far <= 50 && mn.hz > 0 && mn.hz <= 160 && mn.load <= 130 && mn.hR === 8 && mn.every === '1,2,4,6', `vida (pessoas, trânsito) a ${mn.far} m, horizonte ${mn.hz} m, terreno em ${mn.load} m, lógica de longe além de ${mn.hR} m`);
		c.ok(mn.npc < lo.npc && mn.cars <= lo.cars, `menos gente e trânsito: ${mn.npc} pedestres e ${mn.cars} carros (Low: ${lo.npc} e ${lo.cars})`);
		c.ok(mn.peças === 0 && mn.molduras > 0 && mn.props === 0 && mn.birds === 0 && !mn.cover && mn.life === 'baixa', `sem peças miúdas (${mn.molduras} molduras/ar-condicionado ficam), sem peças nos telhados, pássaros nem rasteiras; vida da cidade ${mn.life}`);
		c.ok(lo.ao > 0 && lo.wires > 0 && lo.dish > 0 && !lo.halfLogic, `Low com a sombra de contato (${lo.ao}), a fiação (${lo.wires}) e as antenas/ar-condicionados da favela (${lo.dish} assadas)`);
		c.ok(mn.ao === 0 && mn.wires === 0 && mn.dish === 0 && mn.halfLogic, 'Mínimo: sem sombra de contato, fiação nem antenas/ar-condicionados; cenário e gestão em quadros alternados');
		c.ok(lo.wallMats > 4 && mn.wallMats >= 1 && mn.wallMats <= 3 && lo.roofRelief > 0 && mn.roofRelief === 0, `Mínimo: paredes da favela em ${mn.wallMats} materiais (Low: ${lo.wallMats}) e telhados só na placa (relevo em ${mn.roofRelief} baldes; Low: ${lo.roofRelief})`);
		c.ok(lo.sorted && mn.sorted, 'fila opaca ordenada por programa de shader (menos trocas de programa por quadro)');
		// (interface no aparelho fraco: um módulo por quadro, em rodízio — nenhum fica para trás)
		const ui = await page.evaluate(() => { const U = game.uiLoop, ran = {}; for (const [k, t] of U.tasks) { const f = t.fn; t.fn = (e) => { ran[k] = (ran[k] || 0) + 1; return f(e); }; } let most = 0; for (let i = 0; i < 90; i++) { U.advance(1 / 30, Game.UI_WORLD); most = Math.max(most, U.flush(Config.perf.halfFar ? 1 : Infinity)); } return { most, ran }; });
		c.ok(ui.most === 1 && Object.keys(ui.ran).length >= 4, `interface: no máximo 1 módulo por quadro, todos em dia (${JSON.stringify(ui.ran)})`);
		// (os dois últimos degraus da escada de processador: menos carros e menos gente — só quem está longe e fora da tela sai)
		const th0 = await page.evaluate(() => {
			const q = game.autoQuality, M = game.npcManager;
			while (q.cpuLevel < AutoQuality.CPU_STEPS.length) q._cpuDown();
			const rm = M.removeNpc.bind(M); window.__rmVis = 0;
			M.removeNpc = (n) => { if (M._inView(n.position.x, n.position.z)) window.__rmVis++; return rm(n); };      // (na hora de sair: estava à vista?)
			return { tk: game.traffic.thinK, nk: M.thinK, n: M.npcs.length, steps: AutoQuality.CPU_STEPS.map((x) => x[0]).join(',') };
		});
		await gameWait(page, 10, 240000);
		const th1 = await page.evaluate(() => { const M = game.npcManager; return { n: M.npcs.length, gone: M.thinned | 0, cars: game.traffic.thinned | 0, visGone: window.__rmVis }; });
		c.ok(th0.tk === 0.7 && th0.nk === 0.75 && /carros,gente$/.test(th0.steps), `escada de processador termina em menos carros (${th0.tk}) e menos gente (${th0.nk})`);
		c.ok(th1.gone > 0 && th1.n < th0.n && th1.visGone === 0, `menos gente: ${th0.n} → ${th1.n} pedestres (${th1.gone} saíram longe e fora da tela; ${th1.cars} carros), ninguém à vista sumiu`);
		// (e se a vida volta a subir — o jogador escolhe Alta, ou a qualidade volta atrás —, quem saiu volta: um por segundo, fora da tela)
		const rg0 = await page.evaluate(() => { const M = game.npcManager; M.thinK = 1; game.traffic.thinK = 1; return { n: M.npcs.length, cut: M._cut | 0, cars: game.traffic._cut | 0 }; });
		await gameWait(page, 8, 240000);
		const rg1 = await page.evaluate(() => { const M = game.npcManager; return { n: M.npcs.length, back: M.regrown | 0, cars: game.traffic.regrown | 0 }; });
		c.ok(rg0.cut > 0 && rg1.back > 0 && rg1.n > rg0.n && (rg0.cars === 0 || rg1.cars > 0), `a vida sobe de novo: ${rg0.n} → ${rg1.n} pedestres (${rg1.back} voltaram; ${rg1.cars} carros)`);
		const lbl = await page.evaluate(() => ({ l: Graphics.label('min'), ch: Graphics.CHOICES.includes('min') }));
		c.ok(lbl.ch && lbl.l === 'Mínimo', 'Ajustes › Gráficos oferece o Mínimo');
		c.noErrors(errors, 'Mínimo');
		await close();
	},
};
