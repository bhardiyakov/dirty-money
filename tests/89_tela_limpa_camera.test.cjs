// TELA LIMPA, CÂMERA NO CELULAR E AO DIRIGIR, BALÕES DOS NPCs (ui/CleanHud.js, ui/TouchControls.js, core/camera.js — pitchBy —,
// ui/Bubbles.js):
//   • a Tela limpa vem ligada: sem faixas, cartões (veículo, desafios, metas), dicas de primeira vez; o objetivo numa linha, sem o título;
//     o aviso que o mundo dá sozinho não aparece — a resposta ao que o jogador acabou de fazer, sim; desligada, tudo volta;
//   • no celular, UM dedo no lado direito gira a câmera dirigindo também (→ ← o giro, ↑ ↓ a altura do olhar), e ela volta sozinha para
//     trás do carro depois de soltar;
//   • os balões: logo acima da cabeça do boneco 3D, menores longe, sem se cruzar, no máximo 4 de uma vez.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
	name: 'tela_limpa_camera',
	async run(ctx, c) {
		const W = 915, H = 412;
		const { page, errors, close } = await boot(ctx, { touch: true, width: W, height: H, query: 'gfx=medium&celular' });
		page.setDefaultTimeout(0);
		await page.evaluate(() => {
			Tutorial.skip(); game.gps = null; game.player.invulnerable = true; Interiors.autoEnter = () => {};
			Config.time.cycleSeconds = 1e12; game.dayNight.hour = 15; game.dayNight.apply(); if (game.autoQuality) game.autoQuality.off = true;
			const p = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(p.x, 0, p.z)); game.camera.snapTo(game.player.position);
		});
		await page.waitForFunction(() => { const s = document.getElementById('studio'); return !s || s.classList.contains('out') || getComputedStyle(s).display === 'none'; }, null, { timeout: 30000 }).catch(() => {});
		await gameWait(page, 2, 100000);

		// ------------------------------------------------------------------ Tela limpa
		const T = await page.evaluate(() => {
			const hid = (id) => { const e = document.getElementById(id); return !e || getComputedStyle(e).display === 'none'; };
			const out = { on: CleanHud.on && document.body.classList.contains('hud-min'), def: game.menu.settings.cleanHud !== false, hints: Hints.on() };
			// o objetivo: o destino marcado, sem o título na frente; sem destino nem missão, a linha some
			game.setGps(game.player.position.x + 60, game.player.position.z, 'Primeiros passos: Fale com a Dona Rosa');
			Objective._t = 0; Objective.update(game, 1);
			const ch = document.getElementById('objChip');
			out.chip = ch.classList.contains('on') ? ch.querySelector('.ot').textContent : null;
			game.gps = null; Objective._t = 0; Objective.update(game, 1);
			out.chipOff = !ch.classList.contains('on');
			// faixas, pílula de XP, cartão do veículo, desafios, metas: escondidos
			Juice.banner('goal', 'Juntar R$ 9', '+R$ 1'); Juice.update(game, 0.05);
			const car = game.vehicleManager.vehicles.find((q) => q instanceof TrafficCar && !q.isBike);
			game.ui.showVehicle(car);
			Daily._showT = 6; Daily._card(game, true);
			out.hidden = ['jBanner', 'jXp', 'vehPop', 'dailyBox', 'goalBox', 'tutCard', 'hintCard', 'arrive'].filter((id) => !hid(id));
			// a tecla de agir: só a tecla e o verbo
			const pr = document.getElementById('prompt'); pr.innerHTML = '<b>E</b> agir<small>a explicação</small>'; pr.style.display = 'block';
			out.small = getComputedStyle(pr.querySelector('small')).display;
			pr.style.display = 'none';
			// aviso que ninguém pediu: não aparece
			CleanHud._act = -1e9; game.ui.toast(''); game._flash('Modo econômico: sombras reduzidas');
			out.world = getComputedStyle(document.getElementById('toast')).display;
			return out;
		});
		c.ok(T.on && T.def && !T.hints, `a Tela limpa vem ligada (e sem as dicas de primeira vez)`);
		c.ok(T.chip === 'Fale com a Dona Rosa' && T.chipOff, `o objetivo numa linha, sem o título ("${T.chip}"); sem destino, a linha some`);
		c.ok(!T.hidden.length && T.small === 'none', `sem faixas, cartões nem a explicação da tecla (aparecendo: ${T.hidden.join(', ') || 'nada'})`);
		c.ok(T.world === 'none', 'o aviso que o mundo dá sozinho não aparece');
		await page.keyboard.press('Shift');                                  // (uma ação do jogador: a resposta logo depois aparece)
		const T2 = await page.evaluate(() => {
			game.ui.toast(''); game._flash('Sem dinheiro');
			const a = getComputedStyle(document.getElementById('toast')).display;
			game.ui.toast(''); game._flash('Carro #7 roubado! (F pra sair)');
			const b = getComputedStyle(document.getElementById('toast')).display;
			game.menu.settings.cleanHud = false; game.menu.applySettings();
			const h0 = game.menu.settings.hints; game.menu.settings.hints = true;      // (o boot dos testes desliga as dicas)
			const off = { cls: document.body.classList.contains('hud-min'), hints: Hints.on() };
			game.menu.settings.hints = h0;
			CleanHud._act = -1e9; game.ui.toast(''); game._flash('Modo econômico: sombras reduzidas');
			off.world = getComputedStyle(document.getElementById('toast')).display;
			game.menu.settings.cleanHud = true; game.menu.applySettings(); game.ui.toast('');
			return { a, b, off };
		});
		c.ok(T2.a !== 'none' && T2.b === 'none', `a resposta ao que o jogador fez aparece ("Sem dinheiro"); o óbvio da animação não ("Carro roubado")`);
		c.ok(!T2.off.cls && T2.off.hints && T2.off.world !== 'none', 'desligada (Ajustes › Tela limpa), tudo volta: dicas e avisos');

		// ------------------------------------------------------------------ balões dos NPCs
		await page.evaluate(() => {
			const cam = game.scene.activeCamera, d = cam.getDirection(BABYLON.Axis.Z), l = Math.hypot(d.x, d.z), fx = d.x / l, fz = d.z / l, P = game.player.position;
			const L = game.npcManager.npcs.filter((n) => n.alive && !n.rag && n.actor).slice(0, 6), D = [[5, 0.6], [6, 1.6], [7, -1.2], [18, 2], [20, -2.5], [22, 0]];
			window.__ns = L;
			L.forEach((n, i) => { const [a, s] = D[i]; n.relocate(new BABYLON.Vector3(P.x + fx * a + fz * s, 0, P.z + fz * a - fx * s), null); if (n.agent) n.agent.paused = true; });
		});
		await gameWait(page, 1.6, 100000);
		await page.evaluate(() => {
			const F = ['Opa, perdão.', 'Ô, olha por onde anda!', 'Ei! Quer comprar um relógio? Original, juro!', 'SOCORRO!', 'Que calor, hein?', 'Bom dia!'];
			window.__ns.forEach((n, i) => Bubbles.say(n, F[i], { ms: 60000 }));
		});
		await gameWait(page, 0.6, 60000);
		const B = await page.evaluate(() => {
			const sc = game.scene, eng = sc.getEngine(), w = eng.getRenderWidth(), h = eng.getRenderHeight(), cv = eng.getRenderingCanvas().getBoundingClientRect();
			const M = sc.getTransformMatrix(), vp = sc.activeCamera.viewport.toGlobal(w, h);
			return Bubbles.list.map((b, i) => {
				const n = window.__ns[i], q = n.actor.mesh.position, rl = Relief.at(q.x, q.z);
				const v = BABYLON.Vector3.Project(new BABYLON.Vector3(q.x, 1.8 + rl, q.z), BABYLON.Matrix.Identity(), M, vp);
				const r = b.el.getBoundingClientRect(), sm = /scale\(([\d.]+)\)/.exec(b.el.style.transform || '');
				return { op: +b.el.style.opacity, top: r.top, bot: r.bottom, l: r.left, r: r.right, head: cv.top + v.y * cv.height / h, s: sm ? +sm[1] : 1, d: +Math.hypot(q.x - game.player.position.x, q.z - game.player.position.z).toFixed(0) };
			});
		});
		const on = B.filter((b) => b.op > 0.05), near = B[0];
		const cross = on.some((a, i) => on.some((b, j) => j > i && a.l < b.r - 1 && b.l < a.r - 1 && a.top < b.bot - 1 && b.top < a.bot - 1));
		c.ok(near && near.op > 0.5 && near.bot < near.head && near.head - near.bot < 70, `o balão logo acima da cabeça (${near ? Math.round(near.head - near.bot) : '?'} px acima dela, a ${near && near.d} m)`);
		c.ok(on.length <= 4 && on.length >= 2, `no máximo 4 balões de uma vez (${on.length} de ${B.length})`);
		const fars = on.filter((b) => b.d >= 15);
		c.ok(!fars.length || fars.every((b) => b.s < near.s - 0.1), `longe, menores (${on.map((b) => `${b.d} m: ${b.s.toFixed(2)}`).join(' · ')})`);
		c.ok(!cross, 'os balões não se cruzam na tela');
		await page.evaluate(() => Bubbles.clear());

		// ------------------------------------------------------------------ dirigindo: um dedo no lado direito gira e sobe o olhar
		await page.evaluate(() => {
			const b = game.vehicleManager.vehicles.find((q) => q instanceof TrafficCar && !q.isBike && !q.controlled && !q.courier && !q.wrecked);
			const p = game.player.position; b.teleport(p.x + 3, p.z, 0); b.mode = 'parked'; b.route = null;
			game.player.setVisible(false); b.setControlled(true); game.activeCar = b; game.mode = 'car'; game.camera.snapTo(b.position);
		});
		await gameWait(page, 1.5, 100000);
		const cdp = await page.context().newCDPSession(page);
		const drag = async (x0, y0, x1, y1) => {
			const at = (k) => [{ x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, id: 1 }];
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
			for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 8) });
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
			await gameWait(page, 0.25, 60000);
		};
		const cam = () => page.evaluate(() => ({ yaw: game.camera.yaw, man: game.camera.manual, cp: game.camera.carPitch, tilt: game.camera.tiltDeg }));
		const k0 = await cam();
		await drag(620, 130, 620, 220);                                     // ↓ 90 px: olha mais de cima
		const k1 = await cam();
		c.ok(k1.cp > 10 && k1.tilt > k0.tilt + 10, `dirigindo, o dedo ↓ sobe o olhar (${k0.tilt.toFixed(0)}° → ${k1.tilt.toFixed(0)}°)`);
		await drag(560, 150, 680, 150);                                     // → 120 px: gira
		const k2 = await cam();
		const turned = Math.atan2(Math.sin(k2.yaw - k1.yaw), Math.cos(k2.yaw - k1.yaw));
		c.ok(k2.man && Math.abs(turned) > 0.5, `dirigindo, o dedo → gira a câmera (${(turned * 57.3).toFixed(0)}°)`);
		await gameWait(page, 6, 180000);                                    // (solto: depois de lookHold s, ela volta para trás do carro e na altura padrão)
		const k3 = await cam();
		c.ok(!k3.man && Math.abs(k3.cp) < 1, `solto, a câmera volta sozinha para trás do carro e para a altura padrão (giro manual: ${k3.man}, olhar +${k3.cp.toFixed(1)}°)`);
		c.noErrors(errors, 'tela limpa e câmera');
		await close();
	},
};
