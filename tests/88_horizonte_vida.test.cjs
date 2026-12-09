// HORIZONTE NÍTIDO, CÂMERA NO OMBRO, VIDA SEM PISCAR, FECHADA E LUZES DO VOO (lod/Skyline.js, lod/CityLights.js, core/Spatial.js —
// Zones.life —, art/Char3D.js e art/CarArt3D.js — o esmaecer —, npc/NPCManager.js, vehicle/Fechada.js, core/camera.js):
//   • o horizonte sem borrão: a pós não borra mais a linha do horizonte, a névoa para num teto (haze < 1) e o anel de prédios e morros
//     além do recorte (Skyline) está pronto e ligado;
//   • a pé, a câmera logo atrás e um pouco acima da cabeça (~2,3 m), o personagem grande no centro de baixo e o horizonte à vista;
//   • a vida esmaece na borda: Zones.life vai de 1 a 0 entre lifeA e lifeB (antes do anel onde o trânsito nasce); o pedestre
//     reposicionado entra esmaecendo; andando pela cidade, quase ninguém "pipoca" na tela;
//   • a fechada: rápido demais numa reta, um carro à frente fecha o jogador e freia — e o jogador para;
//   • à noite, voando: as luzes da cidade inteira (CityLights) e as janelas acesas no mapa de longe.
const { boot, gameWait } = require('./lib.cjs');

module.exports = {
	name: 'horizonte_vida',
	async run(ctx, c) {
		const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
		page.setDefaultTimeout(0);
		await page.evaluate(() => {
			Tutorial.skip(); Interiors.autoEnter = () => {}; game.player.invulnerable = true; CrimeExposure._witnessSees = () => false; game.gps = null;
			Config.time.cycleSeconds = 1e12; game.dayNight.hour = 15; game.dayNight.apply(); Weather.cur.set('clear', true, true); Weather.cur.override = 1e9;
			if (game.autoQuality) game.autoQuality.off = true;
			const p = CityGrid.center(); game.player.teleport(new BABYLON.Vector3(p.x, 0, p.z)); game.camera.snapTo(game.player.position);
			FootCamera.pitch = null;
		});
		await gameWait(page, 5, 200000);

		// ------------------------------------------------------------------ horizonte e câmera a pé
		const h = await page.evaluate(() => {
			const C = game.camera, cam = C.camera, sc = game.scene, e = cam.globalPosition, d = cam.getDirection(BABYLON.Axis.Z), l = Math.hypot(d.x, d.z) || 1;
			const eng = game.gameEngine.engine, W = eng.getRenderWidth(), H = eng.getRenderHeight();
			const q = BABYLON.Vector3.Project(new BABYLON.Vector3(e.x + d.x / l * 1000, e.y, e.z + d.z / l * 1000), BABYLON.Matrix.IdentityReadOnly, cam.getTransformationMatrix(), new BABYLON.Viewport(0, 0, W, H));
			const P = game.player.position, lf = C.lift || 0, M = cam.getTransformationMatrix(), vp = new BABYLON.Viewport(0, 0, W, H);
			const sy = (y) => BABYLON.Vector3.Project(new BABYLON.Vector3(P.x, lf + y, P.z), BABYLON.Matrix.IdentityReadOnly, M, vp).y / H;
			return { camY: +(e.y - lf).toFixed(2), back: +Math.hypot(e.x - P.x, e.z - P.z).toFixed(1), feet: +sy(0).toFixed(2), head: +sy(1.8).toFixed(2), hy: q.y / H, fogD: sc.fogDensity, haze: CompassCamera.hazeMax, blurH: 'horizon' in Lighting,
				sk: { ready: Skyline.ready, on: Skyline.on, prof: Skyline.stats.profiles, R: Skyline.stats.R, maxZ: Math.round(cam.maxZ), vis: !!(Skyline.mesh && Skyline.mesh.isEnabled()) } };
		});
		// (a câmera a pé ficou mais afastada — Config.camera.chase.footBack 4,6)
		c.ok(h.camY > 2.0 && h.camY < 3.0 && h.back < 5.2 && h.hy > 0.2 && h.hy < 0.4, `a pé, a câmera logo atrás e acima da cabeça: ${h.camY} m do chão, ${h.back} m atrás, o horizonte a ${(h.hy * 100).toFixed(0)}% do alto da tela`);
		c.ok(h.feet > 0.82 && h.feet < 0.97 && h.head > 0.35 && h.head < 0.52, `o personagem grande no centro de baixo da tela: dos pés a ${(h.feet * 100).toFixed(0)}% à cabeça a ${(h.head * 100).toFixed(0)}% da altura`);
		c.ok(!h.blurH && h.fogD < -1000 && h.haze < 0.95, `o horizonte sem borrão: a pós não borra a linha (horizon: ${h.blurH}), a névoa para em ${(h.haze * 100).toFixed(0)}% (densidade ${h.fogD})`);
		c.ok(h.sk.ready && h.sk.on && h.sk.vis && h.sk.prof >= 1 && h.sk.R > h.sk.maxZ * 0.9, `prédios e morros no fim da vista (Skyline): ${h.sk.prof} perfis, anel a ${h.sk.R} m (recorte ${h.sk.maxZ} m)`);

		// ------------------------------------------------------------------ o esmaecer da vida
		const L = await page.evaluate(() => {
			const Z = Zones, n = game.npcManager.npcs.find((q) => q.alive && !q.rag && !q.free && q.actor);
			const near = Z.life(Z.cx + 5, Z.cz), mid = Z.life(Z.cx + (Z.lifeA + Z.lifeB) / 2, Z.cz), out = Z.life(Z.cx + Z.lifeB + 1, Z.cz);
			const p = game.player.position, at = new BABYLON.Vector3(p.x + 6, 0, p.z + 6);
			n.relocate(at, null); window.__n = n;
			return { A: Z.lifeA, B: Z.lifeB, sr: Z.sr, near, mid, out, born: Char3D.alphaOf(n.actor) };
		});
		await gameWait(page, 1.5, 60000);
		const L2 = await page.evaluate(() => ({ a: Char3D.alphaOf(window.__n.actor), life: Zones.life(window.__n.actor.mesh.position.x, window.__n.actor.mesh.position.z) }));
		c.ok(L.A < L.B && L.B < L.sr && L.near === 1 && L.mid > 0.2 && L.mid < 0.8 && L.out === 0, `a vida esmaece de ${L.A.toFixed(0)} a ${L.B.toFixed(0)} m (o trânsito nasce além de ${L.sr} m): ${L.near} → ${L.mid.toFixed(2)} → ${L.out}`);
		c.ok(L.born < 0.2 && Math.abs(L2.a - L2.life) < 0.01, `o pedestre reposicionado entra esmaecendo: ${L.born.toFixed(2)} → ${L2.a.toFixed(2)}`);

		// andando pela cidade e girando a câmera: ninguém aparece ou some inteiro de um quadro para o outro dentro da tela
		await page.evaluate(() => {
			const S = window.__S = { npcSeen: 0, carSeen: 0, pops: 0, ex: [] }, last = new Map(), sc = game.scene;
			const inF = (x, z, r) => { const F = sc.frustumPlanes; if (!F || !F.length) return true; for (const P of F) if (P.normal.x * x + P.normal.y + P.normal.z * z + P.d < -r) return false; return true; };
			const look = (key, x, z, w, f, jumpD) => {
				const o = last.get(key);
				if (o && o.f && f && ((Math.hypot(x - o.x, z - o.z) > jumpD && Math.max(o.w, w) > 0.35) || (o.w < 0.02 && w > 0.5))) { S.pops++; if (S.ex.length < 6) S.ex.push([+o.w.toFixed(2), +w.toFixed(2), Math.round(Math.hypot(x - game.player.position.x, z - game.player.position.z))]); }
				last.set(key, { x, z, w, f });
			};
			const o = game._update.bind(game);
			game._update = (dt) => {
				const r = o(dt);
				for (const n of game.npcManager.npcs) { const a = n.actor; if (!a || !a.mesh) continue; const m = a.mesh, f = inF(m.position.x, m.position.z, 1), w = f ? Char3D.alphaOf(a) : 0; if (w > 0.004) S.npcSeen++; look(n, m.position.x, m.position.z, w, f, 5); }
				for (const a of CarArt3D.live) { if (!a._placed) continue; const f = inF(a.x, a.z, 2.5), w = f && a.visible ? CarArt3D.alphaOf(a) : 0; if (w > 0.004) S.carSeen++; look(a, a.x, a.z, w, f, 8); }
				return r;
			};
		});
		for (let i = 0; i < 4; i++) {
			await page.evaluate((i) => { FootCamera.yaw = i * 1.4; game.camera.userYaw = FootCamera.yaw; }, i);
			await gameWait(page, 2.5, 100000);
		}
		const P = await page.evaluate(() => Object.assign({}, window.__S, { recycled: game.npcManager.recycled | 0 }));
		c.ok(P.npcSeen > 200 && P.carSeen > 20 && P.pops <= Math.max(2, P.npcSeen * 0.002), `sem pipocar: ${P.pops} entradas/saídas bruscas em ${P.npcSeen} pedestres e ${P.carSeen} carros vistos (${P.recycled} reposicionados) ${JSON.stringify(P.ex)}`);

		// ------------------------------------------------------------------ a fechada
		const F0 = await page.evaluate(() => {
			const lim = Fechada.limit();
			Config.traffic.cutoff.minSpeed = 18; Config.traffic.cutoff.edgeTime = 99;      // (o carro do teste anda a ~25–40 m/s: o gatilho cai para 18)
			// um corredor RETO de asfalto (a faixa da direita), começando numa via reta
			let best = -1, S = null;
			for (const q of RoadPlan.edges) {
				if (!(q.cls === 'ave' || q.cls === 'hwy' || q.cls === 'city') || q.layer || q.oneway || q.len < 60 || Math.hypot(q.a.x - q.b.x, q.a.z - q.b.z) / q.len < 0.995) continue;
				for (const dir of [1, -1]) {
					const p0 = RoadPlan.at(q, dir > 0 ? (q.cutA || 0) + 6 : q.len - (q.cutB || 0) - 6), tx = p0.tx * dir, tz = p0.tz * dir, ln = q.w / 4, x = p0.x + tz * ln, z = p0.z - tx * ln;
					let Lc = 0;
					for (let r = 0; r < 600; r += 5) { if (!RoadPlan.onAsphalt(x + tx * r, z + tz * r, 0.3)) break; Lc = r; }
					if (Lc > best) { best = Lc; S = { x, z, tx, tz }; }
				}
			}
			game.player.teleport(new BABYLON.Vector3(S.x, 0, S.z));
			const b = game.vehicleManager.vehicles.find((q) => q instanceof TrafficCar && !q.isBike && !q.controlled && !q.courier && q.visual && q.visual.lampGeom && !q.wrecked);
			b.teleport(S.x, S.z, Math.atan2(S.tx, S.tz)); b.mode = 'parked'; b.route = null; b.hp = 1e6; b.maxHp = 1e6;
			game.player.setVisible(false); b.setControlled(true); game.activeCar = b; game.mode = 'car'; game.camera.snapTo(b.position);
			window.__car = b;
			const o = game._update.bind(game);
			// (acelerador "no talo" pela reta até o carro da frente fechar — ou a fechada acabar de outro jeito; depois, o pé sai de vez)
			window.__push = true;
			game._update = (dt) => {
				const F = Fechada.stats;
				if (window.__push && (F.cuts || F.stopped || F.passed || F.aborted)) window.__push = false;
				if (window.__push) { const pv = b.phys.getLinearVelocity(); b.phys.setLinearVelocity(new BABYLON.Vector3(S.tx * 40, pv.y, S.tz * 40)); b.phys.setAngularVelocity(BABYLON.Vector3.Zero()); }
				return o(dt);
			};
			return { lim, corridor: best };
		});
		let F = null;
		for (let i = 0; i < 30; i++) {
			await gameWait(page, 0.5, 60000);
			F = await page.evaluate(() => ({ st: Object.assign({}, Fechada.stats), cur: Fechada.cur && Fechada.cur.phase, sp: +Math.hypot(window.__car.velocity.x, window.__car.velocity.z).toFixed(1) }));
			if (F.st.stopped + F.st.passed > 0) break;
		}
		c.ok(F0.lim >= 30 && F0.corridor > 300, `a fechada só vem acima de ${F0.lim.toFixed(1)} m/s (${(F0.lim * 3.6).toFixed(0)} km/h: o raio da vida passa em menos de 3,4 s); reta de ${F0.corridor} m`);
		c.ok(F.st.tries >= 1 && F.st.picked + F.st.planted >= 1 && F.st.cuts >= 1 && F.st.stopped >= 1, `rápido demais: um carro à frente (${F.st.planted ? 'trazido para a via' : 'que já estava lá'}) fecha o jogador e ele para (${JSON.stringify(F.st.last)}; agora ${F.sp} m/s)`);

		// ------------------------------------------------------------------ à noite, voando: as luzes da cidade inteira
		await page.evaluate(() => {
			Config.traffic.cutoff.minSpeed = 30; Config.traffic.cutoff.edgeTime = 3.4;
			window.__push = false;
			const b = window.__car; b.setControlled(false); game.activeCar = null; game.mode = 'player'; game.player.setVisible(true);
			game.dayNight.hour = 21.5; game.dayNight.apply();
			const p = game.choppers.find((q) => q.isPlane && q.M.id === 'jato');
			p.home = { x: Airport.RUNWAY.x0 + 8, z: Airport.RUNWAY.z, heading: Math.PI / 2, model: 'jato' }; p.revive(); p.rented = true;
			game.player.teleport(new BABYLON.Vector3(p.position.x, 0, p.position.z + 4)); game.player.action = null; game._boardChopper(p);
			window.__p = p;
			window.__hold = () => { const q = window.__p; q.y = Relief.at(q.position.x, q.position.z) + 400; q.vy = 0; q.pitch = 0; q.v = 55; game.input.keys.w = true; };
			p.position.x = 0; p.position.z = -300; p.heading = 0; p.onGround = false; p.state = 'flying'; p.y = Relief.at(0, -300) + 400; p.vy = 0; p.pitch = 0; p.bank = 0; p.v = 55;
		});
		for (let i = 0; i < 8; i++) { await page.evaluate(() => window.__hold()); await gameWait(page, 0.5, 100000); }
		const N = await page.evaluate(() => {
			const mat = AirLod.proxy && AirLod.proxy.mat, pl = mat && mat.pluginManager && mat.pluginManager.getPlugin('FarWindows');
			// (o MaterialPluginBase do Babylon 6.40 não tem isEnabled: ativo = na lista _activePlugins do gerente)
			return { cl: Object.assign({}, CityLights.stats), night: +WindowLights.state[0].toFixed(2), win: !!(pl && mat.pluginManager._activePlugins.indexOf(pl) >= 0), maxZ: Math.round(game.scene.activeCamera.maxZ), R: AirLod.R };
		});
		c.ok(N.cl.on && N.cl.points > 2000 && N.cl.lamps > 1000, `à noite, voando: ${N.cl.points} luzes da cidade (${N.cl.lamps} postes, ${N.cl.homes} casas) até o recorte de ${N.maxZ} m`);
		c.ok(N.win && N.night > 0.5, `as janelas acesas no mapa de longe (noite ${N.night})`);

		c.ok(errors.length === 0, `sem erros (${errors.slice(0, 3).join(' | ')})`);
		await close();
	},
};
