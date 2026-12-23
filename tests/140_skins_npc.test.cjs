// AS PELES NOVAS DOS NPCs (art/NpcGLB.js): os bandidos 01 e 02 da favela com uma peça na cor da facção (a bermuda, o moletom), o
// socorrista da ambulância, o motoboy do iFome com o baú (na moto, pelo mapa) e o flanelinha (npc/Flanelinhas.js: na calçada, ao lado
// dos carros parados; acena, foge com susto e deixa de ser flanelinha ao reaparecer em outro lugar).
// SHOTS=<pasta> guarda uma foto de cada um, de frente e de costas.
const { boot, gameWait } = require('./lib.cjs');

const HEAVY = ['socorrista', 'flanelinha', 'motoboy'];          // (~2.500 triângulos: ganham malhas reduzidas; os bandidos têm menos de 1.000)

module.exports = {
	name: 'skins_npc',
	async run(ctx, c) {
		const { page, errors, close } = await boot(ctx, {});
		page.setDefaultTimeout(0);
		await page.evaluate(() => {
			Tutorial.skip(); game.player.invulnerable = true; Config.time.cycleSeconds = 1e12; game.dayNight.hour = 14; game.dayNight.apply();
			if (typeof Weather !== 'undefined' && Weather.cur) Weather.cur.set('clear', true, true);
			if (SafeMode._obs) { game.scene.onAfterRenderObservable.remove(SafeMode._obs); SafeMode._obs = null; }
			game.player.teleport(new BABYLON.Vector3(63, 0, 30)); game.camera.snapTo(game.player.position);
		});
		await gameWait(page, 4, 400000);

		// ---------------------------------------------------------------- um de cada, parado (os bandidos nas duas cores)
		const staged = await page.evaluate(() => {
			const N = game.npcManager, P = game.player.position, V = game.traffic.vm.vehicles;
			// (em fila, atravessados numa rua larga e vazia: nada na frente da foto; o trânsito parado)
			let R = null;
			for (const v of V) if (v.mode === 'drive') { v.halt = true; v.cruise = 0; }
			for (let k = 0; k < 4000 && !R; k++) {
				const e = RoadPlan.randomEdge(), q = e && e.w >= 9 && !RoadPlan.CLASS[e.cls].median && e.len > 50 && RoadPlan.at(e, e.len / 2);
				if (q && Math.hypot(q.x - P.x, q.z - P.z) < 260 && !RoadPlan.inTunnel(e, e.len / 2) && !V.some((v) => Math.hypot(v.position.x - q.x, v.position.z - q.z) < 14)) R = q;
			}
			window.__R = R;
			game.player.teleport(new BABYLON.Vector3(R.x + R.tx * 14, 0, R.z + R.tz * 14)); game.camera.snapTo(game.player.position);
			const L = [['bandido_01', 'cv'], ['bandido_01', 'cpc'], ['bandido_02', 'cv'], ['bandido_02', 'cpc'], ['socorrista'], ['flanelinha'], ['motoboy']];
			window.__sk = L.map(([model, f], i) => {
				const p = new BABYLON.Vector3(R.x + R.tz * (i - 3) * 1.25, 0, R.z - R.tx * (i - 3) * 1.25), n = new NPC(N.scene, N.nav, p, 91000 + i, N.sprites, N.ctx, 'wander');
				if (n.index >= 0) { N.nav.crowd.removeAgent(n.index); n.index = -1; }
				n.devPreview = true;
				const t = f ? 'trafic_fuzil' : model === 'socorrista' ? 'socorrista' : model === 'motoboy' ? 'civil_motoboy' : 'civil_ambulante';
				n.wearLook(NpcArt.sheet(t), NpcArt.row(t, i));
				n.actor.npcType = t; n.actor._flanelinha = model === 'flanelinha';
				if (f) { n.actor._gang = { f, d: 0.9 }; for (let k = 0; k < 4000; k++) { n.actor._glbSeed = k / 4000; if (NpcGLB._forced(n.actor, NpcGLB.identOf(n.actor)).model === model) break; } }
				N.npcs.push(n);
				return { n, p, model, f };
			});
			game.scene.onBeforeRenderObservable.add(() => { for (const S of window.__sk) { S.n.transform.position.copyFrom(S.p); S.n.heading = Math.atan2(R.tx, R.tz); S.n.actor.play(S.clip || 'idle', 'none'); } });
			return window.__sk.length;
		});
		const look = () => page.evaluate(() => window.__sk.map((S) => {
			const C = Char3D.npcs.get(S.n.actor), g = C && C.glb;
			if (!g || !g._on || !g.material || !g.material.diffuseTexture) return null;
			g.mesh.computeWorldMatrix(true); g.mesh.refreshBoundingInfo(true);
			const bb = g.mesh.getBoundingInfo().boundingBox, gy = C.root.position.y - (C.model.lift || 0), B = g.D._npcBase;
			let cloth = null;
			if (S.f && B) {                                                     // (a cor média da peça da facção na textura pintada)
				const out = NpcGLB._run(NpcGLB._paintPixels(Object.assign({}, B, { h7L: undefined }), g.look)), s = [0, 0, 0];
				let k = 0;
				for (let i = 0; i < B.h7.length; i++) if (B.h7[i] && B.cls[i] !== 1) { for (let q = 0; q < 3; q++) s[q] += out[i * 4 + q]; k++; }
				cloth = { n: k / B.h7.length, c: s.map((v) => Math.round(v / (k || 1))) };
			}
			return { model: g.modelId, want: S.model, f: S.f, base: !!B, top: +(bb.maximumWorld.y - gy).toFixed(2), foot: +(bb.minimumWorld.y - gy).toFixed(2), cloth };
		}));
		// (a câmera do teste: de frente para a fila — fora da vista o corpo em GLB fica desligado)
		await page.evaluate(() => {
			const cam = game.scene.activeCamera, k = new BABYLON.FreeCamera('shot', cam.position.clone(), game.scene), R = window.__R, y = window.__sk[3].n.transform.position.y;
			k.fov = 0.7; k.minZ = 0.1; k.layerMask = cam.layerMask;
			game.scene.onBeforeRenderObservable.add(() => {
				const s = typeof window.__shot === 'function' ? window.__shot() : window.__shot;
				if (s) { game.scene.activeCamera = k; k.position.copyFrom(s[0]); k.setTarget(s[1]); } else if (game.scene.activeCamera === k) game.scene.activeCamera = cam;
			});
			window.__shot = [new BABYLON.Vector3(R.x + R.tx * 9, y + 1.6, R.z + R.tz * 9), new BABYLON.Vector3(R.x, y + 0.9, R.z)];
		});
		let A = [];
		for (let k = 0; k < 20; k++) { await gameWait(page, 1, 120000); A = await look(); if (A.every((o) => o && o.base)) break; }
		c.ok(A.length === staged && A.every((o) => o && o.model === o.want), `os cinco modelos no lugar do boneco (${A.map((o) => o && o.model).join(', ')})`);
		c.ok(A.every((o) => o && o.top > 1.5 && o.top < 2.2 && Math.abs(o.foot) < 0.15), `em pé, altura de gente (${A.map((o) => o && o.want + ' ' + o.top + '/' + o.foot).join(' · ')})`);
		const G = A.filter((o) => o && o.f);
		c.ok(G.length === 4 && G.every((o) => o.cloth && o.cloth.n > 0.03 && (o.f === 'cv' ? o.cloth.c[1] > o.cloth.c[0] * 1.8 : o.cloth.c[0] > o.cloth.c[1] * 1.8)), `a peça da facção: verde no C.V, vermelha na rival (${G.map((o) => `${o.want} ${o.f} ${o.cloth && o.cloth.c.join('/')} ${o.cloth && (o.cloth.n * 100).toFixed(1)}%`).join(' · ')})`);

		// O BAÚ é rígido e do peito: correndo, os pontos dele não mudam de distância entre si
		const box = await page.evaluate(async () => {
			const S = window.__sk[6], C = Char3D.npcs.get(S.n.actor), g = C.glb, m = g.mesh0 ? g.mesh0() : g.mesh, D = g.D, ids = [];
			for (let i = 0; i < D.pos.length / 3; i++) if (D.pos[i * 3 + 2] < -0.1 && D.jw[i * 4] === 1) ids.push(i);      // (sem as cópias da costura, que são da manga)
			const dist = () => { g.skel.prepare(true); const p = m.getPositionData(true), a = ids[0], o = []; for (const i of ids) o.push(Math.hypot(p[i * 3] - p[a * 3], p[i * 3 + 1] - p[a * 3 + 1], p[i * 3 + 2] - p[a * 3 + 2])); return o; };
			S.clip = 'run';
			let d0 = null, mx = 0;
			for (let k = 0; k < 8; k++) { await new Promise((r) => setTimeout(r, 350)); const d = dist(); if (d0) d.forEach((v, i) => { mx = Math.max(mx, Math.abs(v - d0[i])); }); else d0 = d; }
			S.clip = null;
			return { n: ids.length, mx };
		});
		c.ok(box.n > 40 && box.mx < 1e-3, `o baú não se deforma correndo (${box.n} pontos, ${(box.mx * 100).toFixed(3)} cm)`);

		if (process.env.SHOTS) {
			await page.evaluate(() => { for (const e of document.querySelectorAll('body > div')) e.style.visibility = 'hidden'; });
			for (const [name, back, clip] of [['frente', 1, 'idle'], ['costas', -1, 'idle'], ['andando', 1, 'walk'], ['correndo', -1, 'run']]) {
				await page.evaluate(([back, clip]) => {
					const L = window.__sk, R = window.__R, d = 7 * back, y = Char3D.npcs.get(L[3].n.actor).root.position.y;
					for (const S of L) S.clip = clip;
					window.__shot = [new BABYLON.Vector3(R.x + R.tx * d, y + 1.5, R.z + R.tz * d), new BABYLON.Vector3(R.x, y + 0.9, R.z)];
				}, [back, clip]);
				await page.waitForTimeout(3000);
				await page.screenshot({ path: `${process.env.SHOTS}/skins_${name}.png` });
			}
			await page.evaluate(() => { window.__shot = null; });
		}

		// ---------------------------------------------------------------- na cidade: quem usa cada um
		await page.evaluate(() => { for (const S of window.__sk) { S.p.y = -50; game.npcManager.removeNpc(S.n); } window.__sk = []; });
		// o motoboy na moto do entregador, perto do jogador
		await page.evaluate(() => {
			const T = game.traffic, b = (window.__moto = T.vm.vehicles.find((v) => v.courier) || T._spawnCourier());
			b.halt = b.keep = true; b.cruise = 0;
			window.__motoAt = new BABYLON.Vector3(window.__R.x, 0, window.__R.z);
			window.__shot = () => { const p = window.__moto.position; return [new BABYLON.Vector3(p.x + 4, p.y + 1.6, p.z + 3), new BABYLON.Vector3(p.x, p.y + 0.9, p.z)]; };
			game.scene.onBeforeRenderObservable.add(() => { const v = window.__moto; if (v && !v.destroyed) { v.body.position.x = window.__motoAt.x; v.body.position.z = window.__motoAt.z; } });
		});
		let ride = null;
		for (let k = 0; k < 15; k++) {
			await gameWait(page, 1, 120000);
			ride = await page.evaluate(() => { const v = window.__moto, r = v.visual && v.visual.rider, C = r && Char3D.npcs.get(r); return { type: r && r.npcType, model: C && C.glb && C.glb._on ? C.glb.modelId : null }; });
			if (ride.model) break;
		}
		c.ok(ride.type === 'civil_motoboy' && ride.model === 'motoboy', `o entregador do iFome pilota com o modelo novo (${ride.type}: ${ride.model})`);
		if (process.env.SHOTS) for (const [name, ax] of [['moto_lado', 1], ['moto_costas', 0]]) {
			await page.evaluate((ax) => {
				const v = window.__moto, f = new BABYLON.Vector3();
				window.__shot = () => { const t = v.position.clone(); v.fwdToRef(f); t.y += 0.6; return [new BABYLON.Vector3(t.x + (ax ? f.z * 4 : -f.x * 3.6 + f.z * 1.6), t.y + 0.9, t.z + (ax ? -f.x * 4 : -f.z * 3.6 - f.x * 1.6)), t]; };
			}, ax);
			await page.waitForTimeout(3000);
			await page.screenshot({ path: `${process.env.SHOTS}/skins_${name}.png` });
		}
		await page.evaluate(() => { window.__shot = null; window.__moto = null; });

		// ---------------------------------------------------------------- o flanelinha
		const fl = await page.evaluate(() => {
			const P = game.player.position, D = [63, 30], w = Flanelinhas.want(game, ...D), h0 = game.dayNight.hour;         // (D: no Centro)
			game.dayNight.hour = 3; const night = Flanelinhas.want(game, ...D); game.dayNight.hour = h0;
			const hood = FavelaPlan.graph.nodes[0], fav = Flanelinhas.want(game, hood.x, hood.z);
			let best = null;
			for (const v of game.traffic.vm.vehicles) if (Flanelinhas._parked(v)) { const s = Flanelinhas.curb(game, v), d = Math.hypot(v.position.x - P.x, v.position.z - P.z); if (s && (!best || d < best.d)) best = { s, d }; }
			if (!best) return null;
			const q = best.s.car.position, dx = q.x - best.s.x, dz = q.z - best.s.z, l = Math.hypot(dx, dz) || 1;                  // (do lado oposto ao da câmera)
			game.player.teleport(new BABYLON.Vector3(best.s.x - dz / l * 2.6, 0, best.s.z + dx / l * 2.6)); game.camera.snapTo(game.player.position);
			window.__post = best.s;
			return { w, night, fav };
		});
		await gameWait(page, 2, 120000);                                        // (os pedestres de lá já reapareceram aqui)
		if (fl) Object.assign(fl, await page.evaluate(() => {
			const M = game.npcManager, n = Flanelinhas.list.find((q) => q.flanelinha.car === window.__post.car) || M.npcs.find((q) => StreetIdle._free(q));
			if (!n.flanelinha) Flanelinhas.make(game, n, window.__post);
			window.__fl = n;
			window.__shot = () => { const p = n.transform.position, q = n.flanelinha ? n.flanelinha.car.position : p, dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz) || 1; return [new BABYLON.Vector3(p.x + dx / l * 1.5 + dz / l * 4.5, p.y + 1.7, p.z + dz / l * 1.5 - dx / l * 4.5), new BABYLON.Vector3(p.x + dx / l, p.y + 0.8, p.z + dz / l)]; };
			const s = n.flanelinha;
			return { type: n.actor.npcType, st: n.fsm.name, side: Math.hypot(s.x - s.car.position.x, s.z - s.car.position.z), road: !NPC.offRoad(s.x, s.z) };
		}));
		c.ok(fl && fl.w === 2 && fl.night === 0 && fl.fav === 0, `flanelinhas de dia nas ruas de movimento, não de madrugada nem na favela (${fl && [fl.w, fl.night, fl.fav].join('/')})`);
		c.ok(fl && fl.st === 'FLANELINHA' && !fl.road && fl.side < 5, `na calçada, a ${fl && fl.side.toFixed(1)} m do carro que ele guarda`);
		let F = null;
		for (let k = 0; k < 15; k++) {
			await gameWait(page, 1, 120000);
			F = await page.evaluate(() => { const n = window.__fl, C = Char3D.npcs.get(n.actor); return { st: n.fsm.name, model: C && C.glb && C.glb._on ? C.glb.modelId : null, clip: n.actor.clip && (n.actor.clip.name || n.actor.clip), there: n.fsm.current.there, near: Flanelinhas.near(game, 12) === n }; });
			if (F.model && F.there) break;
		}
		c.ok(F.model === 'flanelinha' && F.st === 'FLANELINHA' && F.near, `de colete, a postos e achado pelo Flanelinhas.near (${JSON.stringify(F)})`);
		const wave = await page.evaluate(() => { const S = window.__fl.fsm.current; S.waveT = 2; const a = S.pose(0).clip; S.waveT = 0; return a + ' ' + window.__fl.actor.play('fr_wave', 'none'); });
		c.ok(wave === 'fr_wave true', `acena para os carros (${wave})`);
		if (process.env.SHOTS) {
			await page.evaluate(() => { const S = window.__fl.fsm.current; S.stayT = S.waveT = 99; });
			await page.waitForTimeout(3000);
			await page.screenshot({ path: `${process.env.SHOTS}/skins_flanelinha_rua.png` });
			await page.evaluate(() => { window.__shot = null; });
		}
		const end = await page.evaluate(() => {
			const n = window.__fl;
			n.panic(game.player.position);
			const flee = [n.fsm.name, !!n.actor._flanelinha, !!n.flanelinha];
			n.relocate(n.position.clone(), null);
			return { flee, after: !!n.actor._flanelinha };
		});
		c.ok(end.flee[0] !== 'FLANELINHA' && end.flee[1] && !end.flee[2] && !end.after, `no susto foge ainda de colete; ao reaparecer é outra pessoa (${JSON.stringify(end)})`);

		// ---------------------------------------------------------------- o socorrista: quem desce da ambulância
		const med = await page.evaluate(() => { const a = StreetLife._actor(game, 'socorrista', game.player.position.x, game.player.position.z + 3, 0, 'walk'), I = NpcGLB.identOf(a), P = I && NpcGLB._forced(a, I), k = a.play('kneel', 'none'); a.dispose(); return [P && P.model, k]; });
		c.ok(med[0] === 'socorrista' && med[1], `o socorrista do Resgate usa o modelo novo e ajoelha (${med.join(', ')})`);
		c.ok(await page.evaluate((M) => M.every((m) => HeroGLB.CELLS && Object.keys(HeroGLB.CELLS).filter((k) => k.startsWith(m + '|')).length === 4), HEAVY), 'as malhas reduzidas de longe já medidas (LodCells)');
		c.noErrors(errors, 'skins_npc');
		await close();
	},
};
