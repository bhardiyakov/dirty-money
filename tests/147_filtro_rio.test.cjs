// THE COLOURS OF A PHOTO OF RIO (Config.light.photo, src/gfx/FilmPost.ts, docs/filtro-rio.md), read from the pixels that leave the final pass:
//   • greys stay grey, leaves and sea give up part of their colour (the rest was put right at the source), a skin keeps its own, a brake light stays red;
//   • at night half of it is left (the lamps are the colour there is); `?filtro=0` and the graphics menu turn it off, and it comes back;
//   • the sky of the day is the pale steel blue of the photos, dawn and dusk are not violet, and no star shows before it is dark;
//   • the lamps of the streets are white LED, as in Rio today.
const { boot } = require('./lib.cjs');

module.exports = {
	name: 'filtro_rio',
	async run(ctx, c) {
		const { page, errors, close } = await boot(ctx, { query: 'gfx=medium', width: 320, height: 180 });
		page.setDefaultTimeout(0);
		await page.evaluate(() => {
			Tutorial.skip(); if (game.autoQuality) game.autoQuality.off = true;
			Weather.cur.set('clear', true, true); Weather.cur.override = 1e9;
			game.gameEngine.engine.stopRenderLoop();                                         // (frames by hand, and SafeMode does not watch a picture of one colour)
			if (typeof SafeMode !== 'undefined' && SafeMode._obs) game.scene.onAfterRenderObservable.remove(SafeMode._obs);
			// lightness and chroma of a colour (OKLab)
			window.__lab = ([r, g, b]) => {
				const f = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)), R = f(r), G = f(g), B = f(b);
				const l = Math.cbrt(0.4122 * R + 0.5363 * G + 0.0514 * B), m = Math.cbrt(0.2119 * R + 0.6807 * G + 0.1074 * B), s = Math.cbrt(0.0883 * R + 0.2817 * G + 0.63 * B);
				return { L: 0.2105 * l + 0.7936 * m - 0.0041 * s, C: Math.hypot(1.978 * l - 2.4286 * m + 0.4506 * s, 0.026 * l + 0.7828 * m - 0.8087 * s) };
			};
			// what the final pass makes of a scene of one colour
			window.__out = async (raw) => {
				const S = game.scene, eng = game.gameEngine.engine, cam = S.activeCamera, mask = cam.layerMask;
				cam.layerMask = 0; S.clearColor.set(raw[0], raw[1], raw[2], 1);
				S.render();
				const px = await eng.readPixels(Math.floor(eng.getRenderWidth(true) / 2), Math.floor(eng.getRenderHeight(true) / 2), 1, 1);
				cam.layerMask = mask;
				const rgb = [px[0] / 255, px[1] / 255, px[2] / 255];
				return { rgb, ...__lab(rgb), raw: __lab(raw).C };
			};
			window.__RAW = { asphalt: [0.4, 0.39, 0.38], shade: [0.2, 0.22, 0.27], leaf: [0.33, 0.42, 0.22], sea: [0.2, 0.42, 0.53], skin: [0.4, 0.27, 0.2], brake: [0.6, 0.07, 0.05] };
			window.__table = async (hour) => { game.dayNight.hour = hour; game.dayNight.apply(); const r = {}; for (const k in __RAW) r[k] = await __out(__RAW[k]); return r; };
		});
		const pass = await page.evaluate(() => {
			const e = Lighting.grade && Lighting.grade.getEffect();
			return { last: game.camera.camera._postProcesses.filter(Boolean).pop().name, ok: !!e && e.isReady(), has: ['balance', 'cut', 'fill', 'squeeze'].every((n) => !!e.getUniform(n)) };
		});
		c.ok(pass.last === 'luzCor' && pass.ok && pass.has, 'a passada final compilou com a cor de foto');

		const hex = (t) => t.rgb.map((v) => v.toFixed(2)).join('/');
		const day = await page.evaluate(() => __table(11));
		c.note(Object.entries(day).map(([k, t]) => `${k} ${hex(t)} (cor ${t.raw.toFixed(3)} → ${t.C.toFixed(3)})`).join(' · '));
		c.ok(day.asphalt.C < 0.012 && day.shade.C < 0.03, `cinza fica cinza: asfalto ${day.asphalt.C.toFixed(3)}, sombra ${day.shade.C.toFixed(3)}`);
		c.ok(day.leaf.C < day.leaf.raw * 0.8 && day.leaf.C > 0.025, `a copa perde cor (${day.leaf.raw.toFixed(3)} → ${day.leaf.C.toFixed(3)})`);
		c.ok(day.sea.C < day.sea.raw * 0.88, `o mar também (${day.sea.raw.toFixed(3)} → ${day.sea.C.toFixed(3)})`);
		c.ok(day.skin.C > 0.03 && day.skin.rgb[0] > day.skin.rgb[2] + 0.08, `a pele continua pele (${hex(day.skin)})`);
		c.ok(day.brake.C > 0.13, `a luz de freio continua vermelha (${day.brake.C.toFixed(3)})`);

		// at night half of it, and off: more colour
		const night = await page.evaluate(() => ({ w: FilmPost.photoWeight(1), day: FilmPost.photoWeight(0) }));
		c.ok(night.day === 1 && Math.abs(night.w - 0.5) < 1e-6, 'de noite vale a metade');
		const menu = await page.evaluate(async () => {
			const o = GraphicsMenu.OPTS.find((q) => q.k === 'photo'); if (!o) return null;
			GraphicsMenu.set('photo', false, game); const off = await __table(11), w0 = FilmPost.photoWeight(0);
			GraphicsMenu.set('photo', 'auto', game); const on = await __table(11), w1 = FilmPost.photoWeight(0);
			return { off: off.leaf.C, on: on.leaf.C, w0, w1 };
		});
		c.ok(!!menu && menu.w0 === 0 && menu.w1 === 1 && menu.off > menu.on * 1.25 && Math.abs(menu.on - day.leaf.C) < 0.004, `o menu Gráficos desliga e religa na hora (copa ${menu && menu.off.toFixed(3)} sem, ${menu && menu.on.toFixed(3)} com)`);

		// the sky at its source
		const sky = await page.evaluate(() => {
			const at = (h) => { game.dayNight.hour = h; game.dayNight.apply(); return { zen: SkyDome.zen.slice(), hor: SkyDome.hor.slice(), night: SkyDome.night }; };
			return { noon: at(12), dusk: at(18.4), dawn: at(6.3), stars: BABYLON.Effect.ShadersStore.skyDomeFragmentShader.includes('smoothstep(0.6, 0.95, sky.x)') };
		});
		c.ok(sky.noon.zen[0] / sky.noon.zen[2] > 0.3 && sky.noon.zen[2] < 0.97, `ao meio-dia o alto do céu é azul-claro (${sky.noon.zen.map((v) => v.toFixed(2)).join('/')})`);
		for (const [name, s] of [['entardecer', sky.dusk], ['amanhecer', sky.dawn]]) c.ok(s.zen[1] > s.zen[0] * 1.2 && s.zen[2] < s.zen[0] * 2.6, `${name}: céu de ardósia, não violeta (${s.zen.map((v) => v.toFixed(2)).join('/')})`);
		c.ok(sky.stars && sky.dusk.night < 0.6 && sky.dawn.night < 0.6, 'nenhuma estrela antes de escurecer');

		const lamps = await page.evaluate(() => { const L = game.gameEngine.world.streetLamps, w = L.filter((l) => l.tint && l.tint[2] > 0.6).length; return { n: L.length, white: w / L.length }; });
		c.ok(lamps.n > 500 && lamps.white > 0.8, `postes de LED branco: ${(lamps.white * 100).toFixed(0)}% de ${lamps.n}`);
		c.noErrors(errors, 'filtro');
		await close();
	},
};
