// Polyline helpers of the road atlas (plain functions, no state).
import type { Point } from './types.ts';

export interface Place { readonly x: number; readonly z: number; readonly ux: number; readonly uz: number }
export interface Foot { readonly d: number; readonly s: number; readonly x: number; readonly z: number }
export interface Crossing { readonly sa: number; readonly sb: number; readonly x: number; readonly z: number }

const DEG = 180 / Math.PI;

export const dist = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const round2 = (v: number): number => Math.round(v * 100) / 100 + 0;

export function lengthOf(P: readonly Point[]): number {
	let l = 0;
	for (let i = 1; i < P.length; i++) l += dist(P[i - 1], P[i]);
	return l;
}

// Point and unit direction at the arc length s (clamped to the ends).
export function placeAt(P: readonly Point[], s: number): Place {
	let left = Math.max(0, s);
	for (let i = 1; i < P.length; i++) {
		const a = P[i - 1], b = P[i], l = dist(a, b);
		if (l < 1e-9) continue;
		if (left <= l || i === P.length - 1) {
			const t = Math.min(1, left / l);
			return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, ux: (b[0] - a[0]) / l, uz: (b[1] - a[1]) / l };
		}
		left -= l;
	}
	return { x: P[0][0], z: P[0][1], ux: 1, uz: 0 };
}

export function nearestOn(P: readonly Point[], q: Point): Foot {
	let best: Foot = { d: Infinity, s: 0, x: P[0][0], z: P[0][1] }, s = 0;
	for (let i = 1; i < P.length; i++) {
		const a = P[i - 1], b = P[i], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
		const t = l2 > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / l2)) : 0;
		const x = a[0] + dx * t, z = a[1] + dz * t, d = Math.hypot(q[0] - x, q[1] - z), l = Math.sqrt(l2);
		if (d < best.d) best = { d, s: s + l * t, x, z };
		s += l;
	}
	return best;
}

// The piece of P between two arc lengths, in the order of P.
export function slice(P: readonly Point[], s0: number, s1: number): Point[] {
	const a = placeAt(P, s0), b = placeAt(P, s1), out: Point[] = [[a.x, a.z]];
	let s = 0;
	for (let i = 1; i < P.length; i++) {
		s += dist(P[i - 1], P[i]);
		if (s > s0 + 0.05 && s < s1 - 0.05) out.push(P[i]);
	}
	out.push([b.x, b.z]);
	return out;
}

// Rounds every inner corner with an arc of the given radius (shorter where the sides do not fit it).
export function fillet(P: readonly Point[], radius: number): Point[] {
	const out: Point[] = [P[0]];
	for (let i = 1; i + 1 < P.length; i++) {
		const a = P[i - 1], c = P[i], b = P[i + 1], la = dist(a, c), lb = dist(c, b);
		const u: Point = [(a[0] - c[0]) / la, (a[1] - c[1]) / la], v: Point = [(b[0] - c[0]) / lb, (b[1] - c[1]) / lb];
		const cos = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])), inner = Math.acos(cos), turn = Math.PI - inner;
		if (turn < 0.02) { out.push(c); continue; }
		const cut = Math.min(radius * Math.tan(turn / 2), la * 0.48, lb * 0.48), r = cut / Math.tan(turn / 2);
		const h = r / Math.cos(turn / 2), bis: Point = [u[0] + v[0], u[1] + v[1]], bl = Math.hypot(bis[0], bis[1]) || 1;
		const o: Point = [c[0] + bis[0] / bl * h, c[1] + bis[1] / bl * h];
		const p0: Point = [c[0] + u[0] * cut, c[1] + u[1] * cut], p1: Point = [c[0] + v[0] * cut, c[1] + v[1] * cut];
		const a0 = Math.atan2(p0[1] - o[1], p0[0] - o[0]);
		let da = Math.atan2(p1[1] - o[1], p1[0] - o[0]) - a0;
		if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
		const n = Math.max(1, Math.ceil(Math.abs(da) * DEG / 7));
		for (let k = 0; k <= n; k++) out.push([o[0] + Math.cos(a0 + da * k / n) * r, o[1] + Math.sin(a0 + da * k / n) * r]);
	}
	out.push(P[P.length - 1]);
	return out.filter((p, i) => i === 0 || dist(p, out[i - 1]) > 0.05);
}

export function crossingsOf(A: readonly Point[], B: readonly Point[]): Crossing[] {
	const out: Crossing[] = [];
	let sa = 0;
	for (let i = 1; i < A.length; i++) {
		const a = A[i - 1], b = A[i], rx = b[0] - a[0], rz = b[1] - a[1], la = Math.hypot(rx, rz);
		let sb = 0;
		for (let j = 1; j < B.length; j++) {
			const c = B[j - 1], d = B[j], qx = d[0] - c[0], qz = d[1] - c[1], lb = Math.hypot(qx, qz), det = rx * qz - rz * qx;
			if (Math.abs(det) > 1e-9) {
				const t = ((c[0] - a[0]) * qz - (c[1] - a[1]) * qx) / det, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / det;
				if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) out.push({ sa: sa + la * t, sb: sb + lb * u, x: a[0] + rx * t, z: a[1] + rz * t });
			}
			sb += lb;
		}
		sa += la;
	}
	return out;
}

export function inside(L: readonly Point[], x: number, z: number): boolean {
	let c = false;
	for (let i = 0, j = L.length - 1; i < L.length; j = i++) {
		const a = L[i], b = L[j];
		if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
	}
	return c;
}

export const degrees = (rad: number): number => rad * DEG;

// Signed angle from direction a to direction b, in (-180, 180]; positive = to the left.
export function turnDeg(ax: number, az: number, bx: number, bz: number): number {
	return Math.atan2(ax * bz - az * bx, ax * bx + az * bz) * DEG;
}

// How much the line turns within +-half metres of s, in degrees.
export function bendAround(P: readonly Point[], s: number, half: number): number {
	const L = lengthOf(P), a = placeAt(P, Math.max(0, s - half)), b = placeAt(P, Math.min(L, s + half));
	return Math.abs(turnDeg(a.ux, a.uz, b.ux, b.uz));
}
