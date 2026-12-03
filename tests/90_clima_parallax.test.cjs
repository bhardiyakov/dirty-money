// CLIMA NO CÉU E HORIZONTE COM PARALLAX (world/Weather.js, render/SkyDome.js, world/DayNight.js, lod/Skyline.js):
//   • o calendário: cada dia tem um tipo (ensolarado, nublado, chuvoso, tempestade) na proporção de Config.weather.days, e o tipo manda
//     no que o céu faz — ensolarado nunca chove, nublado fecha sem chover forte, chuvoso chove sem temporal, tempestade no fim da tarde;
//   • o céu na tela (só o domo, lido em pixels): azul com cúmulos no sol, cinza no nublado, mais escuro na chuva e o RAIO riscando o
//     céu na tempestade (um risco fino e claro, não um clarão que estoura a nuvem inteira);
//   • o horizonte ilusório preso ao mundo: andando 50 m de lado, o mesmo perfil, só reprojetado, mostra o que uma medição nova mostraria
//     (parallax de verdade, sem refazer a marcha — que só volta depois de STEP m).
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
	name: 'clima_parallax',
	async run(ctx, c) {
		const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
		page.setDefaultTimeout(0);

		// ------------------------------------------------------------------ o calendário: 600 dias sorteados
		const cal = await page.evaluate(() => {
			const W = Weather.cur, D = Config.weather.days, keep = { plan: W.plan, dayType: W.dayType, fair: W.fair, rainyDay: W.rainyDay, hour: game.dayNight.hour };
			const n = { sunny: 0, cloudy: 0, rainy: 0, storm: 0 }, bad = [], N = 600;
			let stormLate = 0, stormDays = 0, cloudyCover = 0, cloudyDays = 0;
			for (let i = 0; i < N; i++) {
				W._planDay(false);
				const t = W.dayType, seen = {};
				n[t]++;
				let firstStorm = -1, cloudyH = 0;
				for (let h = 0; h < 24; h += 0.25) {
					game.dayNight.hour = h;
					const s = W._planned();
					seen[s] = (seen[s] || 0) + 1;
					if (s === 'storm' && firstStorm < 0) firstStorm = h;
					if (s !== 'clear') cloudyH += 0.25;
				}
				const has = (s) => !!seen[s];
				if (t === 'sunny' && Object.keys(seen).some((s) => s !== 'clear')) bad.push('ensolarado com ' + Object.keys(seen));
				if (t === 'cloudy') { cloudyDays++; cloudyCover += cloudyH; if (!has('cloudy') || has('rain') || has('storm')) bad.push('nublado com ' + Object.keys(seen)); }
				if (t === 'rainy' && (has('storm') || !(has('drizzle') || has('rain')))) bad.push('chuvoso com ' + Object.keys(seen));
				if (t === 'storm') { stormDays++; if (!has('storm')) bad.push('tempestade sem temporal'); else if (firstStorm >= 13.5 && firstStorm <= 21) stormLate++; }
			}
			Object.assign(W, { plan: keep.plan, dayType: keep.dayType, fair: keep.fair, rainyDay: keep.rainyDay }); game.dayNight.hour = keep.hour;
			const frac = {}; for (const k of Object.keys(n)) frac[k] = +(n[k] / N).toFixed(2);
			const tot = Object.values(D).reduce((a, v) => a + v, 0), want = {}; for (const k of Object.keys(D)) want[k] = +(D[k] / tot).toFixed(2);
			// a cobertura dos cúmulos de tempo bom cresce à tarde (máximo ~15 h)
			W.fair = 0.3; game.dayNight.hour = 9; const f9 = W.fairNow(); game.dayNight.hour = 15; const f15 = W.fairNow(); game.dayNight.hour = keep.hour; W.fair = keep.fair;
			return { frac, want, bad: bad.slice(0, 4), nBad: bad.length, stormLate, stormDays, cloudyH: +(cloudyCover / Math.max(1, cloudyDays)).toFixed(1), f9: +f9.toFixed(2), f15: +f15.toFixed(2) };
		});
		c.ok(Object.keys(cal.want).every((k) => Math.abs(cal.frac[k] - cal.want[k]) < 0.08), `os tipos de dia saem na proporção de Config.weather.days: ${JSON.stringify(cal.frac)} (pedido ${JSON.stringify(cal.want)})`);
		c.ok(cal.nBad === 0, `o tipo do dia manda no céu (ensolarado sem chuva, nublado sem chuva forte, chuvoso sem temporal, tempestade com temporal): ${cal.nBad} dia(s) errado(s) ${cal.bad.join(' | ')}`);
		c.ok(cal.stormLate === cal.stormDays && cal.cloudyH >= 8, `o temporal desaba à tarde (${cal.stormLate} de ${cal.stormDays} dias); o dia nublado fica ${cal.cloudyH} h fechado`);
		c.ok(cal.f15 > cal.f9 * 1.2, `os cúmulos de tempo bom crescem à tarde (cobertura ${cal.f9} às 9 h, ${cal.f15} às 15 h)`);

		// ------------------------------------------------------------------ o céu na tela: numa avenida longa, olhando o horizonte
		await page.evaluate(() => {
			Tutorial.skip(); game.gps = null; game.player.invulnerable = true; Interiors.autoEnter = () => {}; CrimeExposure._witnessSees = () => false;
			Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply(); if (game.autoQuality) game.autoQuality.off = true;
			Weather.cur.override = 1e9;
			let best = -1, S = null;
			for (const q of RoadPlan.edges) {
				if (!(q.cls === 'ave' || q.cls === 'city') || q.layer || q.len < 60 || Math.hypot(q.a.x - q.b.x, q.a.z - q.b.z) / q.len < 0.995) continue;
				for (const dir of [1, -1]) {
					const p0 = RoadPlan.at(q, dir > 0 ? (q.cutA || 0) + 6 : q.len - (q.cutB || 0) - 6), tx = p0.tx * dir, tz = p0.tz * dir, ln = q.w / 4, x = p0.x + tz * ln, z = p0.z - tx * ln;
					let L = 0;
					for (let r = 0; r < 400; r += 5) { if (!RoadPlan.onAsphalt(x + tx * r, z + tz * r, 0.3)) break; L = r; }
					if (L > best) { best = L; S = { x, z, tx, tz }; }
				}
			}
			window.__go = (side, fwd, pitch) => {
				const x = S.x + S.tz * side + S.tx * fwd, z = S.z - S.tx * side + S.tz * fwd, yaw = Math.atan2(S.tx, S.tz);
				game.player.teleport(new BABYLON.Vector3(x, 0, z));
				FootCamera.reset(yaw); FootCamera.pitch = pitch; game.camera.userYaw = yaw; game.camera.snapTo(game.player.position);
			};
			window.__go(0, 0, 2);
			// a faixa de tela [y0, y1] (fração da altura, de cima): média, desvio e fração de pixels claros da luminância; e a luminância
			// de cada pixel (a cada 2), para comparar quadros
			window.__band = async (y0, y1, keepLum) => {
				game.scene.render();
				const eng = game.gameEngine.engine, w = eng.getRenderWidth(), h = eng.getRenderHeight(), d = await eng.readPixels(0, 0, w, h);
				let n = 0, s = 0, s2 = 0, r = 0, g = 0, b = 0, br = 0;
				const lum = keepLum ? [] : null;
				for (let ys = Math.floor(y0 * h); ys < y1 * h; ys += 2) {
					const row = (h - 1 - ys) * w * 4;                                   // (readPixels: de baixo para cima)
					for (let x = 0; x < w; x += 2) {
						const i = row + x * 4, L = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
						n++; s += L; s2 += L * L; r += d[i]; g += d[i + 1]; b += d[i + 2]; if (L > 215) br++;
						if (lum) lum.push(L);
					}
				}
				const m = s / n;
				return { lum: +m.toFixed(1), sd: +Math.sqrt(Math.max(0, s2 / n - m * m)).toFixed(1), r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n), br: +(br / n * 1000).toFixed(1), L: lum };
			};
			window.__diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return +(s / a.length).toFixed(2); };
			// só o que se pede na tela: uma camada que só a câmera de agora desenha (o que o mundo carregar depois fica fora dela)
			window.__show = (keep) => {
				const cam = game.scene.activeCamera, LY = 0x20000000;
				if (window.__cm === undefined) window.__cm = cam.layerMask;
				cam.layerMask = LY;
				for (const m of [SkyDome.mesh, Skyline.mesh]) { if (!m) continue; if (m.__lm === undefined) m.__lm = m.layerMask; m.layerMask = keep.includes(m) ? LY : m.__lm; }
			};
			window.__show([SkyDome.mesh]);
		});
		await gameWait(page, 2, 200000);
		const sky = {};
		for (const st of ['clear', 'cloudy', 'rain', 'storm']) {
			await page.evaluate((st) => { const W = Weather.cur; W.fair = 0.3; W.set(st, true, true); W.override = 1e9; W._boltT = 1e9; W._pulses = []; W._rumble = []; game.dayNight.apply(); }, st);
			await gameWait(page, 0.6, 100000);
			sky[st] = await page.evaluate(() => window.__band(0.04, 0.3));
		}
		c.note(`céu (média r g b / luz / desvio): ${Object.entries(sky).map(([k, v]) => `${k} ${v.r} ${v.g} ${v.b} / ${v.lum} / ${v.sd}`).join(' · ')}`);
		const blue = (v) => v.b - v.r;
		c.ok(blue(sky.clear) > 40 && sky.clear.sd > 6, `ensolarado: céu azul (azul − vermelho ${blue(sky.clear)}) com cúmulos (desvio da luz ${sky.clear.sd})`);
		c.ok(blue(sky.cloudy) < blue(sky.clear) * 0.5 && sky.cloudy.lum > sky.rain.lum, `nublado: cinza (azul − vermelho ${blue(sky.cloudy)} × ${blue(sky.clear)}) e mais claro que a chuva (${sky.cloudy.lum} × ${sky.rain.lum})`);
		c.ok(sky.rain.lum < sky.clear.lum * 0.75 && sky.storm.lum <= sky.rain.lum + 4, `chuva e tempestade escurecem o céu (sol ${sky.clear.lum}, chuva ${sky.rain.lum}, tempestade ${sky.storm.lum})`);

		// o raio: na frente da câmera, com o clarão segurado
		const bolt = await page.evaluate(async () => {
			const W = Weather.cur, f = game.scene.activeCamera.getDirection(BABYLON.Axis.Z), L = Math.hypot(f.x, f.z);
			W._lightning = function () { this.flash = window.__fl || 0; };
			const shot = async (fl, vis) => { window.__fl = fl; Object.assign(W.bolt, { x: f.x / L, z: f.z / L, seed: 42.5, vis }); W.update(0.016); game.dayNight.apply(); SkyDome.frame(game, game.scene.activeCamera); return window.__band(0.04, 0.44); };
			const glow = await shot(0.95, false), line = await shot(0.95, true), dark = await shot(0, true);
			delete W._lightning;
			return { glow, line, dark, hemi: +game.scene.getLightByName('hemi').intensity.toFixed(2) };
		});
		c.note(`raio (‰ de pixels claros / luz): sem clarão ${bolt.dark.br} / ${bolt.dark.lum} · só o clarão ${bolt.glow.br} / ${bolt.glow.lum} · com o risco ${bolt.line.br} / ${bolt.line.lum}`);
		c.ok(bolt.glow.lum > bolt.dark.lum + 3, `o clarão do raio acende as nuvens (${bolt.dark.lum} → ${bolt.glow.lum})`);
		c.ok(bolt.line.br > bolt.glow.br + 3 && bolt.line.br < 40, `o RAIO risca o céu: um traço fino e claro (${bolt.glow.br} → ${bolt.line.br} ‰ dos pixels claros, menos de 4%: não estoura a nuvem)`);

		// ------------------------------------------------------------------ o horizonte com parallax (Skyline preso ao mundo)
		await page.evaluate(() => {
			const W = Weather.cur; W.fair = 0; W.set('clear', true, true); W.override = 1e9;
			game.dayNight.hour = 16; game.dayNight.apply();
			window.__show([SkyDome.mesh, Skyline.mesh]);
			window.__go(0, 0, 3);
		});
		await gameWait(page, 1, 100000);
		const settle = async (p0) => { for (let i = 0; i < 40; i++) { await gameWait(page, 0.4, 60000); if (await page.evaluate((p0) => Skyline.stats.profiles > p0 && !Skyline._pjob && Skyline._blend >= 1, p0)) return true; } return false; };
		const p0 = await page.evaluate(() => { const p = Skyline.stats.profiles; Skyline.remeasure(); return p; });
		c.ok(await settle(p0), 'o horizonte mede o perfil');
		await gameWait(page, 0.5, 100000);
		const px = await page.evaluate(async () => {
			window.__show([SkyDome.mesh, Skyline.mesh]);
			window.__A0 = (await window.__band(0.3, 0.5, true)).L;
			const p = Skyline.stats.profiles;
			window.__go(-50, 0, 3);
			return { p, step: Skyline.STEP };
		});
		await gameWait(page, 1, 100000);
		const mid = await page.evaluate(async () => {
			window.__show([SkyDome.mesh, Skyline.mesh]);
			window.__A1 = (await window.__band(0.3, 0.5, true)).L;
			window.__E1 = game.scene.activeCamera.globalPosition.clone();
			const p = Skyline.stats.profiles;
			Skyline.remeasure();
			return { p };
		});
		c.ok(mid.p === px.p, `andando 50 m de lado o perfil não é refeito (${px.p} → ${mid.p} perfis; refaz a cada ${px.step} m)`);
		c.ok(await settle(mid.p), 'o horizonte mede o perfil novo');
		const cmp = await page.evaluate(async () => {
			window.__show([SkyDome.mesh, Skyline.mesh]);
			const A2 = (await window.__band(0.3, 0.5, true)).L, E = game.scene.activeCamera.globalPosition;
			window.__dE = +BABYLON.Vector3.Distance(E, window.__E1).toFixed(2);
			return { dE: window.__dE, d02: window.__diff(window.__A0, A2), d12: window.__diff(window.__A1, A2), p: Skyline.stats.profiles };
		});
		c.note(`horizonte: diferença média da vista de antes ${cmp.d02}, do perfil reprojetado ${cmp.d12} (câmera parada entre os dois: ${cmp.dE} m)`);
		c.ok(cmp.d02 > 3 && cmp.d12 < cmp.d02 * 0.35, `parallax: 50 m de lado mudam o horizonte (diferença média ${cmp.d02} da vista de antes) e o perfil velho, só reprojetado, já mostra o novo (diferença ${cmp.d12})`);
		// andando mais que STEP, o perfil é refeito
		await page.evaluate(() => window.__go(-50, 90, 3));
		await gameWait(page, 1.5, 100000);
		const far = await page.evaluate(() => Skyline.stats.profiles);
		c.ok(far > cmp.p, `andando 90 m (mais que ${px.step} m) o perfil é refeito (${cmp.p} → ${far} perfis)`);

		await page.evaluate(() => { game.scene.activeCamera.layerMask = window.__cm; for (const m of [SkyDome.mesh, Skyline.mesh]) if (m && m.__lm !== undefined) { m.layerMask = m.__lm; delete m.__lm; } });
		c.noErrors(errors, 'clima e parallax');
		await close();
	},
};
