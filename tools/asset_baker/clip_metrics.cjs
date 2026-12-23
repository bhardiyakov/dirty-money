// Biomechanical and contact metrics for generator clips, on the ADULT skeleton the game draws (no browser, no files written).
//
//   node tools/asset_baker/clip_metrics.cjs [--fps=30|60] [--type=protagonista] [--clips=pick:none,gym_squat:w2] [--json]
//
// Lengths are reported in scene units (metres): generator units × scale / (PPU 26 × 2), the factor Char3DModel uses.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const DIR = path.join(__dirname, 'generator');
const FILES = /const GEN = \[([^\]]+)\]/.exec(fs.readFileSync(path.join(__dirname, 'bake.cjs'), 'utf8'))[1].match(/[\w.]+\.js/g);          // the same files, in the same order, as the bake
const BONES = ['root', 'pelvis', 'chest', 'head', 'uarm_R', 'farm_R', 'hand_R', 'thigh_R', 'shin_R', 'foot_R', 'uarm_L', 'farm_L', 'hand_L', 'thigh_L', 'shin_L', 'foot_L'];
const PROFILES = ['protagonista', 'protagonista_tatico', 'academia_m', 'academia_f'];
const LOT = ['pick:none', 'rummage:none', 'pickpocket:none', ...['gym_curl', 'gym_bench', 'gym_squat'].flatMap((c) => ['w1', 'w2', 'w3'].map((w) => `${c}:${w}`))];

/** @returns {object} the generator namespace, in the style the game uses */
function loadGenerator() {
	const ctx = vm.createContext({ console, Buffer, atob, TextDecoder, performance: { now: () => 0 } });
	for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), ctx, { filename: path.join(DIR, f) });
	const G = vm.runInContext('(() => { const G = {}; NpcGenCore(G); NpcGenChar(G); NpcGenRender(G); NpcGenAnims(G); NpcGenTypes(G); NpcGenBuild(G); NpcGenMesh(G); return G; })()', ctx);
	G.setStyle('real');
	return G;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len = (a) => Math.hypot(a[0], a[1], a[2]), dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const apply = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const applyT = (R, v) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
const point = (M, v) => { const q = apply(M.R, v); return [q[0] + M.t[0], q[1] + M.t[1], q[2] + M.t[2]]; };
const relative = (P, C) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = P[i] * C[j] + P[3 + i] * C[3 + j] + P[6 + i] * C[6 + j]; return o; };
/** Rotation matrix (row major) → unit quaternion xyzw. */
function quat(R) {
	const [a, b, c, d, e, f, g, h, i] = R, t = a + e + i;
	let q, s;
	if (t > 0) { s = Math.sqrt(t + 1) * 2; q = [(h - f) / s, (c - g) / s, (d - b) / s, 0.25 * s]; }
	else if (a > e && a > i) { s = Math.sqrt(1 + a - e - i) * 2; q = [0.25 * s, (b + d) / s, (c + g) / s, (h - f) / s]; }
	else if (e > i) { s = Math.sqrt(1 + e - a - i) * 2; q = [(b + d) / s, 0.25 * s, (f + h) / s, (c - g) / s]; }
	else { s = Math.sqrt(1 + i - a - e) * 2; q = [(c + g) / s, (f + h) / s, 0.25 * s, (d - b) / s]; }
	return q;
}
const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const DEG = 180 / Math.PI, angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(qdot(a, b)))) * DEG;

/** Poses of a clip at a rate, exactly as the 3D Worker (wardrobe/worker-main.js c3Clip) asks for them. */
function sample(G, key, type, fps) {
	const [name, w] = key.split(':'), spec = G.fullSpec(type === 'protagonista' ? G.PLAYER_DEFAULT : G.variantSpec(type, 0));
	G.setRig(G.rigFor(spec)); G.CTX.rifle = spec.rifle; G.CTX.scale = spec.scale || 1;
	const native = G.clipDef(name, w, type, {}), n = Math.max(native.poses.length, Math.min(Math.round(1.6 * fps), Math.round((native.poses.length / native.fps) * fps)));
	const cd = n === native.poses.length ? native : G.clipDef(name, w, type, { n });
	return { cd, n: cd.poses.length, spec, unit: (spec.scale || 1) / 52, frames: cd.poses.map((p) => p.adult()), poses: cd.poses };
}

// Boxes of the gym props (NpcGenChar.js), scaled like the drawn prop: [centre, half size].
const boxesOf = (G, name) => {
	const k = G.propK(name), B = {
		gym_bench: { pad: [[0, 0, 20], [6.2, 27, 1.8]], postR: [[22, 26, 21], [1, 1, 21]], postL: [[-22, 26, 21], [1, 1, 21]], hookR: [[22, 23.6, 37.5], [1, 1.6, 0.8]], hookL: [[-22, 23.6, 37.5], [1, 1.6, 0.8]] },
		gym_rack: Object.fromEntries([1, -1].flatMap((s) => [[`front${s}`, [[23.5 * s, 7, 46], [1.2, 1.2, 46]]], [`back${s}`, [[23.5 * s, -7, 46], [1.2, 1.2, 46]]], [`hook${s}`, [[23.5 * s, 6, 62], [0.8, 1.4, 0.7]]], [`pin${s}`, [[23.5 * s, 0, 34], [0.7, 8.4, 0.6]]]])),
	}[name] || {};
	return Object.entries(B).map(([id, [c, h]]) => ({ id, c: c.map((v) => v * k), h: h.map((v) => v * k) }));
};
const boxDistance = (q, b) => { const d = [0, 1, 2].map((i) => Math.abs(q[i] - b.c[i]) - b.h[i]), o = Math.hypot(...d.map((v) => Math.max(v, 0))); return o > 0 ? o : Math.max(...d); };

/** All measurements of one clip. Distances in metres, angles in degrees. */
function measure(G, key, type, fps, { clearance = true } = {}) {
	const S = sample(G, key, type, fps), { frames: A, n, unit } = S, loop = S.cd.loop, rate = S.cd.fps, out = { key, type, fps: rate, frames: n, duration: n / rate };
	const PAR = Object.fromEntries(BONES.slice(1).map((b) => [b, G.SKEL[b][0]])), Q = {};
	let bad = 0, normErr = 0, flips = 0, pop = [0, ''], jerk = [0, ''];
	for (const b of BONES.slice(1)) {
		Q[b] = A.map((f) => quat(relative(f.B[PAR[b]].R, f.B[b].R)));
		for (let i = 0; i < n; i++) {
			if (![...Q[b][i], ...A[i].B[b].t].every(Number.isFinite)) bad++;
			normErr = Math.max(normErr, Math.abs(Math.hypot(...Q[b][i]) - 1));
			if (i && qdot(Q[b][i], Q[b][i - 1]) < 0) { Q[b][i] = Q[b][i].map((v) => -v); }
			if (i && qdot(Q[b][i], Q[b][i - 1]) < 0) flips++;
		}
		const W = A.map((f) => quat(f.B[b].R)), last = loop ? n : n - 1;
		for (let i = 0; i < last; i++) {
			const a = angle(W[i], W[(i + 1) % n]);
			if (a > pop[0]) pop = [a, `${b}@${i}`];
			if (loop || i + 2 < n) { const j = Math.abs(angle(W[(i + 1) % n], W[(i + 2) % n]) - a); if (j > jerk[0]) jerk = [j, `${b}@${i}`]; }
		}
	}
	Object.assign(out, { nonFinite: bad, normError: normErr, signFlips: flips, maxStepDeg: +pop[0].toFixed(2), maxStepAt: pop[1], maxStepChangeDeg: +jerk[0].toFixed(2), maxStepChangeAt: jerk[1] });
	// feet: every clip of this lot keeps both soles on the floor from the first frame to the last
	let slide = 0, lift = 0, turn = 0;
	for (const sd of ['R', 'L']) {
		const f = A.map((x) => x.B['foot_' + sd]), q = f.map((x) => quat(x.R));
		for (let i = 1; i < n; i++) { slide = Math.max(slide, Math.hypot(f[i].t[0] - f[0].t[0], f[i].t[1] - f[0].t[1])); lift = Math.max(lift, Math.abs(f[i].t[2] - f[0].t[2])); turn = Math.max(turn, angle(q[0], q[i])); }
	}
	Object.assign(out, { footSlide: slide * unit, footLift: lift * unit, footTurnDeg: turn });
	// elbows relative to the chest (the curl keeps them at the side); gaze = pitch and yaw of the head in the world
	const el = ['R', 'L'].map((sd) => A.map((f) => applyT(f.B.chest.R, sub(f.B['farm_' + sd].t, f.B.chest.t))));
	out.elbowTravel = Math.max(...el.map((l) => Math.max(...l.map((p) => len(sub(p, l[0])))))) * unit;
	const gaze = A.map((f) => apply(f.B.head.R, [0, 1, 0])), pitch = gaze.map((g) => Math.asin(Math.max(-1, Math.min(1, g[2]))) * DEG);
	out.gazePitchRange = Math.max(...pitch) - Math.min(...pitch);
	const hip = A.map((f) => f.B.pelvis.t);
	out.pelvisTravel = Math.max(...hip.map((h) => len(sub(h, hip[0])))) * unit;
	// where the knee bends (off the hip–ankle line) against where the toes point; a leg under 15° of flexion, or one that bends upwards (lying down), has no such angle
	const bend = (f, sd) => {
		const H = f.B['thigh_' + sd].t, K = f.B['shin_' + sd].t, F = f.B['foot_' + sd].t, line = sub(F, H), a = dot3(sub(K, H), line) / dot3(line, line);
		return sub(K, [H[0] + line[0] * a, H[1] + line[1] * a, H[2] + line[2] * a]);
	};
	const flex = (f, a, b, c) => { const u = sub(f.B[b].t, f.B[a].t), v = sub(f.B[c].t, f.B[b].t); return Math.acos(Math.max(-1, Math.min(1, dot3(u, v) / (len(u) * len(v))))) * DEG; };
	const eb = A.map((f) => flex(f, 'uarm_R', 'farm_R', 'hand_R')), kn = A.map((f) => flex(f, 'thigh_R', 'shin_R', 'foot_R'));
	out.kneeToeDeg = Math.max(...A.flatMap((f, i) => ['R', 'L'].map((sd) => {
		const k = bend(f, sd), t = apply(f.B['foot_' + sd].R, [0, 1, 0]);
		return kn[i] < 15 || Math.hypot(k[0], k[1]) < 0.7 * len(k) ? 0 : Math.acos(Math.max(-1, Math.min(1, (k[0] * t[0] + k[1] * t[1]) / (Math.hypot(k[0], k[1]) * Math.hypot(t[0], t[1]))))) * DEG;
	})));
	out.elbowFlex = [Math.min(...eb), Math.max(...eb)]; out.kneeFlex = [Math.min(...kn), Math.max(...kn)];
	const bar = A.map((f) => (f.props.find((p) => /^(barbell|curlbar)/.test(p[0])) || [])[1]);
	if (bar[0]) {
		// the fists stay on the bar: distance from each fist to the bar's axis
		out.gripError = Math.max(...A.map((f, i) => Math.max(...['R', 'L'].map((sd) => { const q = applyT(bar[i].R, sub(point(f.B['hand_' + sd], G.FIST.map((v) => v * G.ADULT.hand)), bar[i].t)); return Math.hypot(q[1], q[2]); })))) * unit;
		out.barTilt = Math.max(...bar.map((M) => Math.asin(Math.min(1, Math.abs(M.R[6]))) * DEG));
		out.barPath = [0, 1, 2].map((k) => +((Math.max(...bar.map((M) => M.t[k])) - Math.min(...bar.map((M) => M.t[k]))) * unit).toFixed(4));
		if (clearance) Object.assign(out, clearances(G, S, bar));
	}
	return out;
}

/** Smallest gaps (metres, negative = overlap): bar × body, bar and plates × bench/rack, back × pad. */
function clearances(G, S, bar) {
	const { frames: A, unit } = S, name = A[0].props.find((p) => /^(barbell|curlbar)/.test(p[0]))[0], K = G.propK(name), radius = 0.6 * K, half = (/^curl/.test(name) ? 16 : 25) * K;
	const parts = Object.values(G.loadBaked(G.fullSpec(S.spec), 1.3).body).filter((b) => /^(pelvis|chest|head|thigh)/.test(b.bone));
	const prop = G.bakeProps(1)[name], plate = []; for (let i = 0; i < prop.n; i += 3) if (Math.abs(prop.pos[i * 3]) > half) plate.push([prop.pos[i * 3], prop.pos[i * 3 + 1], prop.pos[i * 3 + 2]]);
	const rPlate = Math.max(...plate.map((q) => Math.hypot(q[1], q[2])));
	// the game draws the head relative to the rest pose (HeroGLB): the rest tilt comes out before measuring
	const tilt = (G.HEAD_TILT + (G.ADULT.headUp || 0)) / DEG, level = (v) => [v[0], Math.cos(tilt) * v[1] + Math.sin(tilt) * v[2], Math.cos(tilt) * v[2] - Math.sin(tilt) * v[1]];
	const res = { barBody: [Infinity, ''], plateBody: [Infinity, ''], barGear: [Infinity, ''], backPad: null }, low = (k, v, at) => { if (v < res[k][0]) res[k] = [v, at]; };
	const stat = A[0].props.find((p) => /^gym_/.test(p[0])), boxes = stat ? boxesOf(G, stat[0]) : [];
	const step = Math.max(1, Math.floor(A.length / 15));
	let pad = Infinity;
	for (let i = 0; i < A.length; i += step) {
		const f = A[i], M = bar[i], gear = stat && f.props.find((p) => p[0] === stat[0])[1];
		for (const b of parts) for (let k = 0; k < b.n; k += 2) {
			const v = [b.pos[k * 3], b.pos[k * 3 + 1], b.pos[k * 3 + 2]], w = point(f.B[b.bone], b.bone === 'head' ? level(v) : v), q = applyT(M.R, sub(w, M.t));
			if (Math.abs(q[0]) < half) low('barBody', Math.hypot(q[1], q[2]) - radius, `${b.bone}@${i}`);
			else low('plateBody', Math.hypot(q[1], q[2]) - rPlate, `${b.bone}@${i}`);
			if (stat && stat[0] === 'gym_bench' && /^(chest|pelvis)$/.test(b.bone)) { const g = sub(w, gear.t), p = boxes[0]; if (Math.abs(g[0]) < p.h[0] && Math.abs(g[1] - p.c[1]) < p.h[1]) pad = Math.min(pad, g[2] - (p.c[2] + p.h[2])); }
		}
		if (gear) {
			const pts = plate.map((q) => [q, 0]); for (let x = -half; x <= half; x += 1) pts.push([[x, 0, 0], radius]);
			for (const [q, r] of pts) { const g = sub(point(M, q), gear.t); for (const b of boxes) low('barGear', boxDistance(g, b) - r, `${b.id}@${i}`); }
		}
	}
	const m = ([v, at]) => (Number.isFinite(v) ? [+(v * unit).toFixed(4), at] : null);
	return { barBody: m(res.barBody), plateBody: m(res.plateBody), barGear: m(res.barGear), backPad: Number.isFinite(pad) ? +(pad * unit).toFixed(4) : null };
}

module.exports = { loadGenerator, sample, measure, quat, relative, angle, apply, applyT, point, sub, len, BONES, PROFILES, LOT };

if (require.main === module) {
	const opt = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v === undefined ? true : v]));
	const G = loadGenerator(), rows = [];
	for (const type of (opt.type || 'protagonista_tatico').split(',')) for (const key of (opt.clips || LOT.join(',')).split(',')) rows.push(measure(G, key, type, +(opt.fps || 30)));
	if (opt.json) console.log(JSON.stringify(rows, null, '\t'));
	else for (const r of rows) console.log(JSON.stringify(r, (k, v) => (typeof v === 'number' ? +v.toFixed(5) : v)));
}
