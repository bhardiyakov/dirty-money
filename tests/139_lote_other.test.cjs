// LOT "OTHER" (pick, rummage, pickpocket, gym_curl, gym_bench, gym_squat): biomechanics, contacts and runtime contract.
//   1. In Node, on the generator (tools/asset_baker/clip_metrics.cjs), for the 4 target profiles at 30 AND 60 fps: whole clips at an exact
//      rate, finite numbers, unit quaternions without sign flips, planted feet, no angular pop, fists on the bar, no prop through the body or gear.
//   2. In the game: the clip reaches the 3D body at the configured rate, played without a second spline; while two clips cross-fade the bar
//      stays in the hands that are on screen.
// SHOTS=<folder> also saves one picture per exercise.
const { boot, gameWait } = require('./lib.cjs');
const M = require('../tools/asset_baker/clip_metrics.cjs');

const LOOPS = /^(pick|rummage|gym_)/;
const SLIDE = 0.005;          // scene units (m): the acceptance limit for a locked foot
const POP = { default: 12, 'pickpocket:none': 18 };          // deg between two frames at 30 fps (half of that at 60)
const TOUCH = 0.008, HAIR = 0.015;          // m: skin or cushion pressed by the bar; the ponytail behind the head

module.exports = {
	name: 'lote_other',
	async run(ctx, c) {
		const G = M.loadGenerator(), worst = {}, fails = [];
		const note = (k, v, at) => { if (!(k in worst) || v > worst[k][0]) worst[k] = [v, at]; };
		const need = (ok, msg) => { if (!ok) fails.push(msg); };
		for (const fps of [30, 60]) for (const type of M.PROFILES) for (const key of M.LOT) {
			const r = M.measure(G, key, type, fps, { clearance: fps === 30 }), at = `${key} ${type} ${fps}`, S = G.LOT[key.split(':')[0]];
			need(r.fps === fps && r.frames === Math.round(S.seconds * fps), `${at}: ${r.frames} frames at ${r.fps}`);
			need(r.nonFinite === 0 && r.normError < 1e-3 && r.signFlips === 0, `${at}: numbers`);
			need(r.footSlide < SLIDE && r.footLift < SLIDE && r.footTurnDeg < 0.5, `${at}: foot ${r.footSlide}`);
			need(r.maxStepDeg < (POP[key] || POP.default) * (30 / fps) * (fps === 60 ? 1.15 : 1), `${at}: pop ${r.maxStepDeg} ${r.maxStepAt}`);
			need(r.kneeToeDeg < 8 || /bench/.test(key), `${at}: knee against toes ${r.kneeToeDeg}`);
			if (fps === 30) { note('slide', r.footSlide, at); note('pop', r.maxStepDeg, at); }
			if (r.gripError !== undefined) { need(r.gripError < 0.002 && r.barTilt < 0.01, `${at}: grip ${r.gripError}`); note('grip', r.gripError, at); }
			if (/curl/.test(key)) { need(r.elbowTravel < 0.02, `${at}: elbow ${r.elbowTravel}`); note('elbow', r.elbowTravel, at); }
			if (r.barBody) {
				need(r.barBody[0] > -(/head/.test(r.barBody[1]) ? HAIR : TOUCH), `${at}: bar in body ${r.barBody}`);
				need(!r.plateBody || r.plateBody[0] > 0, `${at}: plate in body ${r.plateBody}`);
				need(!r.barGear || r.barGear[0] > 0, `${at}: bar in gear ${r.barGear}`);
				need(r.backPad === null || Math.abs(r.backPad) < 0.05, `${at}: back on the pad ${r.backPad}`);
			}
		}
		c.note(`worst at 30 fps: ${Object.entries(worst).map(([k, [v, at]]) => `${k} ${v.toFixed(4)} (${at})`).join(' · ')}`);
		c.ok(fails.length === 0, `12 clips × 4 profiles × 30/60 fps: rate, quaternions, planted feet, grip, clearances${fails.length ? ' — ' + fails.slice(0, 6).join(' | ') : ''}`);

		// the loop seam and the foot lock itself (a foot that slides 3 units in support is held; in the air it is free)
		const foot = (x, z) => { const p = new G.Pose(); p.abs = { legR: true, legL: true }; for (const s of ['R', 'L']) p.leg_ik(s, [x, 0, G.ANKLE_H + z]); return p; };
		const slid = G.lockFeet(Array.from({ length: 20 }, (_, i) => foot(i < 12 ? i * 0.25 : 3 + (i - 11), i < 12 ? 0 : 4)), { fps: 30 }), x = slid.map((p) => p.leg.R[1][0]);
		c.ok(Math.max(...x.slice(0, 9)) - Math.min(...x.slice(0, 9)) < 1e-9 && x[15] === 7, `foot lock: support held at one point (${x[0].toFixed(3)}), flight untouched, ramp out over 3 frames`);
		const W = Array.from({ length: 12 }, (_, i) => G.bindWeight(i / 60, 2 / 60));
		c.ok(W[0] === 0 && W[11] === 1 && W.every((w, i) => !i || w >= W[i - 1]), 'prop weight: 0 → 1, never backwards');
		const wal = M.sample(G, 'pickpocket:none', 'protagonista', 30), first = wal.poses.findIndex((p) => p.props.length);
		c.ok(first === Math.ceil(0.5 * wal.n) && !wal.poses[wal.n - 1].props.length, `wallet#0: appears at phase 0.5 (frame ${first}/${wal.n}), gone on the last frame`);

		// ------------------------------------------------------------------ in the game
		const { page, errors, close } = await boot(ctx, {});
		page.setDefaultTimeout(0);
		await page.evaluate(() => { Tutorial.skip(); const P = game.player; P.invulnerable = true; Config.time.cycleSeconds = 1e12; Config.time.start = 12; const C = CityGrid.center(); P.teleport(new BABYLON.Vector3(C.x + 3, 0, C.z + 3)); });
		await gameWait(page, 1.5, 400000);
		const got = await page.evaluate(async (keys) => {
			const m = game.player.char3d.model, out = {};
			const wait = async (k) => { for (let i = 0; i < 200; i++) { const K = m.clip(k); if (K && K !== 'wait') return K; await new Promise((r) => setTimeout(r, 100)); } return null; };
			for (const k of keys) { const K = await wait(k); out[k] = K && K.n ? { n: K.n, fps: K.fps, exact: K.exact, bind: K.bind } : K; }
			Char3D.C.clipFps = 60; m.clips.delete('gym_curl:w1');
			const K = await wait('gym_curl:w1'); out.at60 = { n: K.n, fps: K.fps }; Char3D.C.clipFps = 30; m.clips.delete('gym_curl:w1'); await wait('gym_curl:w1');
			const S = game.player.actor.sheet; out.time = Object.fromEntries(['pick', 'rummage', 'pickpocket', 'gym_curl', 'gym_bench', 'gym_squat'].map((k) => { const q = S.getClip(k, /^gym/.test(k) ? 'w1' : 'none'); return [k, q.frames / q.fps]; }));
			return out;
		}, M.LOT);
		c.ok(M.LOT.every((k) => got[k] && got[k].fps === 30 && got[k].exact), `the 12 clips reach the player at exactly 30 fps (${M.LOT.map((k) => got[k] && got[k].n).join(', ')} frames)`);
		c.ok(got.at60.n === 80 && got.at60.fps === 60, `clipFps 60: ${got.at60.n} frames at ${got.at60.fps}`);
		c.ok(Object.entries(got.time).every(([k, s]) => Math.abs(s - G.LOT[k].seconds) < 0.02), `the game clock of each clip is the generator's (${JSON.stringify(got.time)})`);

		// cross-fade idle → curl → idle: bar against the hands on screen (generator units; the clip itself keeps it constant)
		const fade = await page.evaluate(async () => {
			const P = game.player, A = P.char3d, rec = [];
			Perf.fixedDt = 1 / 60; P.gym = true;
			P.actor.play('idle', 'none', { restart: true });
			await new Promise((r) => setTimeout(r, 1500));
			const hook = game.scene.onAfterRenderObservable.add(() => {
				const X = A.props.get('curlbar_w1'), B = A._B;
				if (!X || !X.mesh.isEnabled()) return;
				const mid = [3, 7, 11].map((k) => (B[72 + k] + B[144 + k]) / 2), hand = A.glb && A.glb._dh, off = [0, 1, 2].map((k) => (hand ? (hand.R[k] + hand.L[k]) / 2 : 0));
				rec.push([A._fadeT >= 0 ? 1 : 0, Math.hypot(...[3, 7, 11].map((k, i) => X.B[k] - off[i] - mid[i]))]);
			});
			P.actor.play('gym_curl', 'w1', { restart: true });
			for (let i = 0; i < 120 && rec.filter((r) => !r[0]).length < 8; i++) await new Promise((r) => setTimeout(r, 100));
			game.scene.onAfterRenderObservable.remove(hook);
			return rec;
		});
		const mixed = fade.filter((r) => r[0]).map((r) => r[1]), still = fade.filter((r) => !r[0]).map((r) => r[1]), ref = Math.max(...still);
		c.ok(mixed.length >= 3 && still.length > 0 && mixed.every((d) => d < ref + 1.5), `cross-fade into the curl: the bar stays in the blended hands (${mixed.length} frames, farthest ${Math.max(0, ...mixed).toFixed(2)} u; in the clip ${ref.toFixed(2)} u)`);

		// the DRAWN bodies (GLB, slimmer trunk and shorter arms than the generator's): real skinned vertices against bar, pad and rack posts
		const drawn = await page.evaluate(async (types) => {
			const N = game.npcManager, P0 = game.player.position, who = { protagonista: [game.player.actor, () => game.player.char3d] }, out = {}, hold = {};
			types.forEach((t, i) => {
				const p = new BABYLON.Vector3(P0.x + 2.4 * (i + 1), 0, P0.z + 1), n = new NPC(N.scene, N.nav, p, 91000 + i, N.sprites, N.ctx, 'wander');
				if (n.index >= 0) { N.nav.crowd.removeAgent(n.index); n.index = -1; }
				n.transform.position.set(p.x, 0, p.z); n.devPreview = true; n.wearLook(NpcArt.sheet(t), NpcArt.row(t, 0)); n.actor.npcType = t; n.actor._glbOut = null; N.npcs.push(n);
				who[t] = [n.actor, () => Char3D.npcs.get(n.actor)];
			});
			const hook = game.scene.onBeforeRenderObservable.add(() => { if (hold.clip) for (const k in who) { const a = who[k][0]; if (a.clipName !== hold.clip) a.play(hold.clip, 'w3', { restart: true }); a.setPhase(hold.ph); } });
			for (const [clip, ph] of [['gym_bench', 0.5], ['gym_squat', 0], ['gym_squat', 0.55], ['gym_curl', 0], ['gym_curl', 0.42]]) {
				Object.assign(hold, { clip, ph });
				for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 200)); if (i > 9 && Object.values(who).every(([, c]) => c() && c().glb && c()._curK && c()._curK.key === clip + ':w3' && !(c()._fadeT >= 0))) break; }
				for (const k in who) {
					const A = who[k][1](), m = A && A.glb && A.glb.mesh0(), pos = m && m.getPositionData(true, false);
					if (!pos) { out[`${k} ${clip} ${ph}`] = null; continue; }
					// world → body units, by the axes of the body
					const W = m.computeWorldMatrix(true), o = A.bodyPt(0, 0, 0), O = [o.x, o.y, o.z], ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => { const q = A.bodyPt(...e); return [q.x - O[0], q.y - O[1], q.z - O[2]]; });
					const l2 = ax[0].reduce((s, v) => s + v * v, 0), v = new BABYLON.Vector3(), [, bar] = [...A.props].find(([n, p]) => /^(barbell|curlbar)/.test(n) && p.mesh.isEnabled()), pad = [], X = bar.B;
					let near = 99;
					for (let i = 0; i < pos.length; i += 3) {
						BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], W, v);
						const d = [v.x - O[0], v.y - O[1], v.z - O[2]], q = ax.map((a) => (a[0] * d[0] + a[1] * d[1] + a[2] * d[2]) / l2);
						if (Math.abs(q[0]) < 6 && q[1] > -30 && q[1] < 8) pad.push(q[2] - 26.16);
						if (Math.abs(q[0]) < 9) near = Math.min(near, Math.hypot(q[1] - X[7], q[2] - X[11]) - 0.72);
					}
					out[`${k} ${clip} ${ph}`] = { bar: +(near * A.model.unit).toFixed(3), pad: clip === 'gym_bench' ? +(pad.reduce((a, b) => Math.min(a, b), 99) * A.model.unit).toFixed(3) : null, y: +X[7].toFixed(2) };
				}
			}
			game.scene.onBeforeRenderObservable.remove(hook);
			return out;
		}, ['academia_m', 'academia_f']);
		c.note('drawn bodies (m; bar = gap to the trunk, pad = lowest point of the back over the pad, y = bar along the rack): ' + Object.entries(drawn).map(([k, v]) => `${k}: ${v && Object.values(v).join('/')}`).join(' · '));
		const seen = Object.entries(drawn).filter(([, v]) => v);
		c.ok(seen.some(([k]) => /^protagonista/.test(k)) && seen.every(([k, v]) => v.bar > -0.03 && (!/bench/.test(k) || Math.abs(v.pad) < 0.03) && (!/squat/.test(k) || Math.abs(v.y - 1.4) < 7 - 1.2 - 0.72)), `on the drawn bodies the bar does not sink into the trunk, the back lies on the pad and the bar passes between the posts (${seen.length} poses)`);

		if (process.env.SHOTS) {
			await page.evaluate(() => { for (const e of document.querySelectorAll('body > div')) e.style.visibility = 'hidden'; });
			for (const [clip, w, ph, turn] of [['gym_curl', 'w2', 0, 0.8], ['gym_curl', 'w2', 0.42, 0.8], ['gym_bench', 'w2', 0, 1.2], ['gym_bench', 'w2', 0.5, 1.2], ['gym_squat', 'w2', 0, 0.9], ['gym_squat', 'w2', 0.55, 0.9], ['pick', 'none', 0.2, 1.1], ['rummage', 'none', 0.3, 0.8], ['pickpocket', 'none', 0.45, 1.2], ['pickpocket', 'none', 0.62, 1.2]]) {
				await page.evaluate(([clip, w, ph, turn]) => {
					const P = game.player; P.actor.play(clip, w, { restart: true });
					if (window.__hold) game.scene.onBeforeRenderObservable.remove(window.__hold);
					window.__hold = game.scene.onBeforeRenderObservable.add(() => {
						P.actor.setPhase(ph);
						const cam = game.scene.activeCamera, o = P.position, h = P.root.rotation.y + turn;
						if (!window.__cam) { window.__cam = new BABYLON.FreeCamera('shot', o.clone(), game.scene); window.__cam.fov = 0.7; window.__cam.minZ = 0.1; window.__cam.layerMask = cam.layerMask; game.scene.activeCamera = window.__cam; }
						window.__cam.position.set(o.x + Math.sin(h) * 3.4, o.y + 1.5, o.z + Math.cos(h) * 3.4); window.__cam.setTarget(new BABYLON.Vector3(o.x, o.y + 0.85, o.z));
					});
				}, [clip, w, ph, turn]);
				await page.waitForTimeout(3500);
				await page.screenshot({ path: `${process.env.SHOTS}/${clip}_${w}_${Math.round(ph * 100)}.png` });
			}
		}
		c.noErrors(errors, 'lote_other');
		await close();
	},
};
