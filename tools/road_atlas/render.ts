// Vector preview of the atlas: `node render.ts atlas.json out.svg [--tile tile_1_1] [--scale 1.2] [--terrain terrain.json] [--labels]`,
// or the cross-section of every street type: `node render.ts atlas.json out.svg --sections`.
// Reads only the JSON contract, so it also draws an atlas that failed the validator (that is when a picture helps most).
import { readFileSync, writeFileSync } from 'node:fs';
import { lengthOf, placeAt, slice } from './geometry.ts';
import { type AtlasNode, type Bounds, type CrossSection, type CtbClass, type Edge, type Point, type RoadAtlas, type RoadClass, type Side, type Socket, type Strip, type StripKind } from './types.ts';

// Five hues that stay apart for colour-blind readers (all pairs, OKLab dE >= 8); the local streets are the grey context.
export const CLASS_STYLE: Readonly<Record<RoadClass, { readonly color: string; readonly label: string; readonly order: number }>> = {
	local: { color: '#a5a199', label: 'local', order: 0 },
	collector: { color: '#00704f', label: 'coletora', order: 1 },
	binary_oneway: { color: '#eea000', label: 'binário de mão única', order: 2 },
	coastal_arterial: { color: '#4a9bf5', label: 'arterial com canteiro (orla, eixo, BRT)', order: 3 },
	bridge_approach: { color: '#6a2fd0', label: 'ponte e cabeceira', order: 4 },
	expressway: { color: '#c4223a', label: 'via expressa, elevado e agulha', order: 5 },
};
const INK = '#191919', MUTED = '#5c5a55', SEA = '#dbe6ec', LAND = '#f4f2ec', PARK = '#c3d6b4';
const RELIEF: Readonly<Record<string, string>> = { '2': '#e3e5d3', '3': '#d2d9bf', '4': '#c0caa8', F: '#ecdccb', A: '#e2e2e8', S: '#e2e2e8' };

export interface Terrain { readonly minX: number; readonly minZ: number; readonly step: number; readonly nx: number; readonly rows: readonly string[] }
export interface RenderOptions { readonly bounds: Bounds; readonly scale: number; readonly terrain?: Terrain; readonly labels: boolean; readonly title: string }

class Sheet {
	private readonly parts: string[] = [];
	private readonly b: Bounds;
	private readonly k: number;
	constructor(bounds: Bounds, scale: number) { this.b = bounds; this.k = scale; }
	x(v: number): string { return ((v - this.b.minX) * this.k).toFixed(1); }
	y(v: number): string { return ((this.b.maxZ - v) * this.k).toFixed(1); }
	size(m: number): string { return (m * this.k).toFixed(2); }
	add(s: string): void { this.parts.push(s); }
	path(P: readonly Point[], attrs: string): void { this.add(`<path d="M${P.map((p) => `${this.x(p[0])} ${this.y(p[1])}`).join('L')}" fill="none" ${attrs}/>`); }
	text(x: number, z: number, s: string, size: number, attrs = ''): void {
		this.add(`<text x="${this.x(x)}" y="${this.y(z)}" font-size="${size}" ${attrs}>${s.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`);
	}
	toString(): string { return this.parts.join('\n'); }
}

const touches = (e: Edge, b: Bounds): boolean => e.points.some((p) => p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minZ && p[1] <= b.maxZ);
const offset = (P: readonly Point[], d: number): Point[] => {
	const L = lengthOf(P), n = Math.max(2, Math.ceil(L / 10)), out: Point[] = [];
	for (let i = 0; i <= n; i++) { const q = placeAt(P, L * i / n); out.push([q.x - q.uz * d, q.z + q.ux * d]); }
	return out;
};

function drawTerrain(S: Sheet, t: Terrain, b: Bounds): void {
	S.add(`<rect width="100%" height="100%" fill="${SEA}"/>`);
	t.rows.forEach((row, j) => {
		for (let i = 0; i < row.length;) {
			const c = row[i]; let k = i + 1;
			while (k < row.length && row[k] === c) k++;
			const x0 = t.minX + i * t.step, x1 = t.minX + k * t.step, z0 = t.minZ + j * t.step;
			if (c !== '0' && x1 > b.minX && x0 < b.maxX) S.add(`<rect x="${S.x(x0)}" y="${S.y(z0 + t.step)}" width="${S.size(x1 - x0 + 0.6)}" height="${S.size(t.step + 0.6)}" fill="${RELIEF[c] ?? LAND}"/>`);
			i = k;
		}
	});
}

const isRural = (e: Edge): boolean => e.class === 'collector' && e.shoulderType === 'paved_shoulder';

function drawRoads(S: Sheet, edges: readonly Edge[]): void {
	const sorted = edges.slice().sort((a, b) => a.layer - b.layer || CLASS_STYLE[a.class].order - CLASS_STYLE[b.class].order);
	for (const layer of [0, 1] as const) {
		const L = sorted.filter((e) => e.layer === layer), cap = layer ? 'butt' : 'round';
		for (const e of L) S.path(e.points, `stroke="${layer ? '#3a0a12' : '#ffffff'}" stroke-width="${S.size(e.widthM + (layer ? 6 : 4))}" stroke-linecap="${cap}" stroke-linejoin="round"${layer ? ' stroke-opacity="0.45"' : ''}`);
		for (const e of L) S.path(e.points, `stroke="${CLASS_STYLE[e.class].color}" stroke-width="${S.size(e.widthM)}" stroke-linecap="${cap}" stroke-linejoin="round"`);
		for (const e of L) {
			if (isRural(e)) for (const side of [-1, 1]) S.path(offset(e.points, side * (e.widthM / 2 - 2)), `stroke="#ffffff" stroke-width="${S.size(0.8)}"`);
			if (e.median === 'planted_median') S.path(e.points, `stroke="${PARK}" stroke-width="${S.size(3)}"`);
			if (e.median === 'jersey_barrier') S.path(e.points, `stroke="#ffffff" stroke-width="${S.size(1.4)}"`);
			if (e.median === 'painted_gore') S.path(e.points, `stroke="#ffffff" stroke-width="${S.size(1.6)}" stroke-dasharray="${S.size(4)} ${S.size(4)}"`);
		}
	}
}

function drawArrows(S: Sheet, edges: readonly Edge[]): void {
	const chevron = (x: number, z: number, ux: number, uz: number, r: number): void => {
		const p: Point[] = [[x - ux * r - uz * r * 0.8, z - uz * r + ux * r * 0.8], [x + ux * r, z + uz * r], [x - ux * r + uz * r * 0.8, z - uz * r - ux * r * 0.8]];
		S.path(p, `stroke="${INK}" stroke-width="${S.size(1.7)}" stroke-linecap="round" stroke-linejoin="round"`);
	};
	for (const e of edges) {
		if (!e.oneWay) continue;
		const n = Math.max(1, Math.round(e.lengthM / 70));
		for (let i = 0; i < n; i++) { const p = placeAt(e.points, e.lengthM * (i + 0.5) / n); chevron(p.x, p.z, p.ux, p.uz, Math.min(3.6, e.widthM * 0.42)); }
	}
}

function drawDevices(S: Sheet, A: RoadAtlas, edges: ReadonlyMap<string, Edge>, nodes: ReadonlyMap<string, AtlasNode>): void {
	for (const r of A.roundabouts) {
		S.add(`<ellipse cx="${S.x(r.center[0])}" cy="${S.y(r.center[1])}" rx="${S.size(r.islandRadiusM[0])}" ry="${S.size(r.islandRadiusM[1])}" fill="${PARK}"${r.shape === 'elongated' ? ' fill-opacity="0.55"' : ` stroke="${INK}" stroke-width="${S.size(1)}"`}/>`);
	}
	for (const c of A.pedestrianCrossings) {
		const e = edges.get(c.edgeId);
		if (!e) continue;
		const p = placeAt(e.points, c.offsetM), h = e.widthM / 2;
		S.path([[p.x - p.uz * h, p.z + p.ux * h], [p.x + p.uz * h, p.z - p.ux * h]], `stroke="#ffffff" stroke-width="${S.size(c.widthM + 1)}"`);
		S.path([[p.x - p.uz * h, p.z + p.ux * h], [p.x + p.uz * h, p.z - p.ux * h]], `stroke="${INK}" stroke-width="${S.size(c.widthM)}" stroke-dasharray="${S.size(0.9)} ${S.size(0.9)}"`);
	}
	const dot = (n: AtlasNode, r: number, fill: string, stroke = '#ffffff'): void => S.add(`<circle cx="${S.x(n.x)}" cy="${S.y(n.z)}" r="${S.size(r)}" fill="${fill}" stroke="${stroke}" stroke-width="${S.size(0.8)}"/>`);
	for (const n of A.nodes) {
		if (n.control === 'signal') dot(n, 3.4, INK);
		else if (n.kind === 'dead_end') S.add(`<circle cx="${S.x(n.x)}" cy="${S.y(n.z)}" r="${S.size(8)}" fill="${CLASS_STYLE.local.color}" stroke="${INK}" stroke-width="${S.size(1)}"/>`);
		else if (n.kind === 'transition') dot(n, 1.8, '#ffffff', MUTED);
	}
	for (const u of A.uTurns) if (u.kind === 'median_needle') {
		const n = nodes.get(u.nodeId);
		if (n) S.add(`<g><circle cx="${S.x(n.x)}" cy="${S.y(n.z)}" r="${S.size(7)}" fill="#ffffff" stroke="${INK}" stroke-width="${S.size(1.2)}"/><path d="M${S.x(n.x - 2.8)} ${S.y(n.z - 3.6)}V${S.y(n.z + 0.6)}A${S.size(2.8)} ${S.size(2.8)} 0 0 1 ${S.x(n.x + 2.8)} ${S.y(n.z + 0.6)}V${S.y(n.z - 3.6)}" fill="none" stroke="${INK}" stroke-width="${S.size(1.4)}"/></g>`);
	}
	for (const r of A.ramps) {                                                          // the nose of the gore
		const e = edges.get(r.edgeId), n = nodes.get(r.nodeId);
		if (!e || !n) continue;
		const from = e.fromNode === r.nodeId, q = placeAt(e.points, from ? Math.min(18, e.lengthM / 2) : e.lengthM - Math.min(18, e.lengthM / 2));
		S.add(`<path d="M${S.x(n.x)} ${S.y(n.z)}L${S.x(q.x - q.uz * 5)} ${S.y(q.z + q.ux * 5)}L${S.x(q.x + q.uz * 5)} ${S.y(q.z - q.ux * 5)}Z" fill="#ffffff" fill-opacity="0.9" stroke="${INK}" stroke-width="${S.size(0.9)}"/>`);
	}
}

function drawSockets(S: Sheet, A: RoadAtlas, b: Bounds, labels: boolean, k: number): void {
	for (const t of A.tiles) {
		const q = t.bounds;
		S.add(`<rect x="${S.x(q.minX)}" y="${S.y(q.maxZ)}" width="${S.size(q.maxX - q.minX)}" height="${S.size(q.maxZ - q.minZ)}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-dasharray="10 6"/>`);
		for (const side of ['N', 'S', 'L', 'O'] as const) {
			const ends: number[] = [];                                                   // px where the last label of each row ends: close connectors take the next row
			for (const s of [...t.sockets[side]].sort((a, c) => a.at - c.at)) {
				let row = 0;
				if (side === 'N' || side === 'S') { while ((ends[row] ?? -Infinity) > s.at * k) row++; ends[row] = s.at * k + LABEL_PX; }
				socketMark(S, s, side, t.bounds, labels ? row : null, k);
			}
		}
		if (!labels && q.minX < b.maxX && q.maxX > b.minX) S.text(q.minX + 14 / k, q.maxZ - 34 / k, t.id, 25, `font-weight="700" fill="${INK}" paint-order="stroke" stroke="#ffffff" stroke-width="5"`);
	}
}

const LABEL_PX = 60;                                                                     // room for "S.3 · 2 fx"

function socketMark(S: Sheet, s: Socket, side: Side, b: Bounds, row: number | null, k: number): void {
	const inward: Point = side === 'N' ? [0, -1] : side === 'S' ? [0, 1] : side === 'L' ? [-1, 0] : [1, 0];
	const x = side === 'L' ? b.maxX : side === 'O' ? b.minX : s.at, z = side === 'N' ? b.maxZ : side === 'S' ? b.minZ : s.at, r = 9 / k;
	const cx = x + inward[0] * r * 1.2, cz = z + inward[1] * r * 1.2, to = s.direction === 'IN' ? 1 : -1, tip: Point = [cx + inward[0] * to * r * 0.8, cz + inward[1] * to * r * 0.8];
	S.add(`<circle cx="${S.x(cx)}" cy="${S.y(cz)}" r="9" fill="#ffffff" stroke="${CLASS_STYLE[s.roadClass].color}" stroke-width="3.4"/>`);
	if (s.direction === 'BIDIRECTIONAL') S.path([[cx - inward[0] * r * 0.6, cz - inward[1] * r * 0.6], [cx + inward[0] * r * 0.6, cz + inward[1] * r * 0.6]], `stroke="${INK}" stroke-width="2.6"`);
	else S.add(`<path d="M${S.x(tip[0])} ${S.y(tip[1])}L${S.x(cx - inward[0] * to * r * 0.5 - inward[1] * r * 0.6)} ${S.y(cz - inward[1] * to * r * 0.5 + inward[0] * r * 0.6)}L${S.x(cx - inward[0] * to * r * 0.5 + inward[1] * r * 0.6)} ${S.y(cz - inward[1] * to * r * 0.5 - inward[0] * r * 0.6)}Z" fill="${INK}"/>`);
	if (row !== null) {
		const across = side === 'N' || side === 'S';
		S.text(cx + inward[0] * 16 / k + (across ? 12 / k : 0), cz + inward[1] * (14 + 13 * row) / k + (across ? 0 : -4 / k), `${s.id.slice(9)} · ${s.lanes} fx`, 11, `fill="${INK}" text-anchor="${side === 'L' ? 'end' : 'start'}" paint-order="stroke" stroke="#ffffff" stroke-width="3"`);
	}
}

function drawNames(S: Sheet, edges: readonly Edge[], k: number): void {
	const done = new Set<string>(), size = Math.max(8, Math.min(12, 6 * k));
	edges.slice().sort((a, b) => b.lengthM - a.lengthM).forEach((e, i) => {
		if (done.has(e.street) || e.class === 'local' && k < 1.4 || isShort(e, size, k)) return;
		done.add(e.street);
		const mid = e.lengthM / 2, half = e.name.length * size * 0.29 / k, P = slice(e.points, Math.max(0, mid - half), Math.min(e.lengthM, mid + half)), a = P[0], z = P[P.length - 1];
		const Q = offset(a[0] < z[0] || (a[0] === z[0] && a[1] < z[1]) ? P : P.slice().reverse(), e.widthM / 2 + 2 / k);
		S.add(`<path id="t${i}" d="M${Q.map((p) => `${S.x(p[0])} ${S.y(p[1])}`).join('L')}" fill="none"/><text font-size="${size}" fill="${INK}" paint-order="stroke" stroke="#ffffff" stroke-width="2.6"><textPath href="#t${i}">${e.name.replace(/&/g, '&amp;')}</textPath></text>`);
	});
}
const isShort = (e: Edge, size: number, k: number): boolean => e.lengthM * k < e.name.length * size * 0.58;

const PANEL = 372;                                                                                            // legend beside the map, never over a street
function legend(x: number, k: number, title: string): string {
	const rows = Object.values(CLASS_STYLE).slice().sort((a, b) => b.order - a.order), marks: [string, string][] = [
		[`<path d="M0 0H34" stroke="${CLASS_STYLE.collector.color}" stroke-width="10"/><path d="M0 -3H34M0 3H34" stroke="#fff" stroke-width="1"/>`, 'rodovia de pista simples com acostamento'],
		[`<path d="M10 -6L22 0L10 6" fill="none" stroke="${INK}" stroke-width="2.4"/>`, 'sentido das vias de mão única'],
		[`<circle cx="17" cy="0" r="5" fill="${INK}"/>`, 'semáforo'], [`<circle cx="17" cy="0" r="7" fill="${CLASS_STYLE.local.color}" stroke="${INK}"/>`, 'rua sem saída com retorno'],
		[`<circle cx="17" cy="0" r="8" fill="#fff" stroke="${INK}" stroke-width="1.4"/><path d="M14 4V-1A3 3 0 0 1 20 -1V4" fill="none" stroke="${INK}" stroke-width="1.6"/>`, 'agulha de retorno no canteiro'],
		[`<path d="M8 0L26 -5V5Z" fill="#fff" stroke="${INK}"/>`, 'nariz de agulha (entrada ou saída)'], [`<path d="M17 -8V8" stroke="${INK}" stroke-width="7" stroke-dasharray="2 2"/>`, 'faixa de pedestres'],
		[`<circle cx="17" cy="0" r="8" fill="#fff" stroke="${CLASS_STYLE.collector.color}" stroke-width="3.4"/>`, 'conector de borda (cor = classe, seta = sentido)'],
	];
	const h = (rows.length + marks.length) * 24;
	let out = `<g transform="translate(${x} 0)"><rect width="${PANEL}" height="100%" fill="#ffffff"/>${title ? `<text x="20" y="32" font-size="20" font-weight="700" fill="${INK}">${title}</text>` : ''}<g transform="translate(8 ${title ? 40 : 16})">`;
	rows.forEach((r, i) => { out += `<g transform="translate(12 ${22 + i * 24})"><path d="M0 0H34" stroke="${r.color}" stroke-width="8"/><text x="44" y="4" font-size="13" fill="${INK}">${r.label}</text></g>`; });
	marks.forEach((m, i) => { out += `<g transform="translate(12 ${22 + (rows.length + i) * 24})">${m[0]}<text x="44" y="4" font-size="13" fill="${INK}">${m[1]}</text></g>`; });
	const bar = 200 * k;
	return `${out}<g transform="translate(12 ${h + 44})"><path d="M0 0H${bar.toFixed(1)}M0 -5V5M${bar.toFixed(1)} -5V5" stroke="${INK}" stroke-width="1.6" fill="none"/><text x="0" y="22" font-size="12" fill="${MUTED}">200 m · norte para cima</text></g></g></g>`;
}

export function renderSvg(A: RoadAtlas, o: RenderOptions): string {
	const W = (o.bounds.maxX - o.bounds.minX) * o.scale, H = (o.bounds.maxZ - o.bounds.minZ) * o.scale, S = new Sheet(o.bounds, o.scale);
	const seen = A.edges.filter((e) => touches(e, o.bounds)), edges = new Map(A.edges.map((e) => [e.id, e])), nodes = new Map(A.nodes.map((n) => [n.id, n]));
	if (o.terrain) drawTerrain(S, o.terrain, o.bounds); else S.add(`<rect width="100%" height="100%" fill="${LAND}"/>`);
	drawRoads(S, seen); drawDevices(S, A, edges, nodes); drawArrows(S, seen); drawSockets(S, A, o.bounds, o.labels, o.scale); drawNames(S, seen, o.scale);
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${(W + PANEL).toFixed(0)}" height="${H.toFixed(0)}" viewBox="0 0 ${(W + PANEL).toFixed(0)} ${H.toFixed(0)}" font-family="system-ui, 'Segoe UI', Roboto, sans-serif"><title>${o.title}</title>\n${S}\n${legend(W, o.scale, o.labels ? o.title : '')}</svg>\n`;
}

// ---- cross-sections ---------------------------------------------------------------------------------------------------------------

const ASPHALT = '#6b6d70';
const CTB_LABEL: Readonly<Record<CtbClass, string>> = { transito_rapido: 'trânsito rápido', arterial: 'arterial', coletora: 'coletora', local: 'local' };
const STRIP_STYLE: Readonly<Record<StripKind, { readonly fill: string; readonly label: string; readonly top: number }>> = {      // top: px above the road level
	sand: { fill: '#e6d6ab', label: 'areia', top: 4 }, verge: { fill: PARK, label: 'gramado', top: 4 }, promenade: { fill: '#cfccc4', label: 'calçadão', top: 6 },
	cycleway: { fill: '#b4654f', label: 'ciclovia', top: 6 }, sidewalk: { fill: '#cfccc4', label: 'calçada', top: 6 }, bay: { fill: '#8b8d90', label: 'baia', top: 0 },
	edge: { fill: '#8b8d90', label: '', top: 0 }, shoulder: { fill: '#8b8d90', label: 'acost.', top: 0 }, parking: { fill: '#8b8d90', label: 'estac.', top: 0 },
	lane: { fill: ASPHALT, label: 'faixa', top: 0 }, bus_lane: { fill: '#2f6fb3', label: 'ônibus', top: 0 }, median: { fill: PARK, label: 'canteiro', top: 6 }, barrier: { fill: INK, label: '', top: 16 },
};

export function renderSections(A: RoadAtlas): string {
	const K = 25, OPEN = 3, ROW = 112, W = 1000, sizeOf = (s: Strip): number => (s.widthM ?? OPEN) * K, metres = (v: number): string => v.toFixed(1).replace('.', ',');
	const rows = A.crossSections.map((c: CrossSection, i): string => {
		const strips = [...c.left, ...c.carriageway, ...c.right], e = A.edges.find((q) => q.profile === c.id), left = c.left.reduce((w, s) => w + sizeOf(s), 0), road = c.carriageway.reduce((w, s) => w + (s.widthM ?? 0), 0);
		let x = 360 - left, out = '';
		for (const s of strips) {
			const w = sizeOf(s), t = STRIP_STYLE[s.kind], dark = s.flow !== 0, mid = x + w / 2;
			out += `<rect x="${x.toFixed(1)}" y="${40 - t.top}" width="${w.toFixed(1)}" height="${22 + t.top}" fill="${t.fill}" stroke="#ffffff" stroke-width="1.5"/>`;
			if (s.flow) out += `<path d="M${mid.toFixed(1)} ${s.flow > 0 ? '57V45M' : '45V57M'}${(mid - 4).toFixed(1)} ${s.flow > 0 ? 49.5 : 52.5}L${mid.toFixed(1)} ${s.flow > 0 ? 45 : 57}L${(mid + 4).toFixed(1)} ${s.flow > 0 ? 49.5 : 52.5}" fill="none" stroke="#ffffff" stroke-width="2"/>`;
			if (t.label) out += `<text x="${mid.toFixed(1)}" y="77" font-size="11.5" text-anchor="middle" fill="${INK}"${dark ? ' font-weight="600"' : ''}>${t.label}</text><text x="${mid.toFixed(1)}" y="91" font-size="11.5" text-anchor="middle" fill="${MUTED}">${s.widthM === null ? 'livre' : metres(s.widthM)}</text>`;
			x += w;
		}
		const style = e ? CLASS_STYLE[e.class] : CLASS_STYLE.local;
		return `<g transform="translate(16 ${54 + i * ROW})"><rect x="0" y="2" width="6" height="16" fill="${style.color}"/><text x="14" y="15" font-size="14" font-weight="600" fill="${INK}">${c.label}</text><text x="360" y="15" font-size="12.5" fill="${MUTED}">${c.id} · ${metres(road)} m entre meios-fios${e ? ` · ${e.speedLimitKmh} km/h · ${CTB_LABEL[e.ctbClass]}` : ''}</text>${out}</g>`;
	});
	const H = 54 + rows.length * ROW;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui, 'Segoe UI', Roboto, sans-serif"><title>Seções transversais</title><rect width="100%" height="100%" fill="#ffffff"/><text x="16" y="30" font-size="17" font-weight="700" fill="${INK}">Seções transversais do atlas</text><text x="376" y="30" font-size="12.5" fill="${MUTED}">larguras em metros; seta para cima = sentido do traçado (de fromNode a toNode)</text>\n${rows.join('\n')}\n</svg>\n`;
}

export function atlasBounds(A: RoadAtlas, tileId?: string): Bounds {
	const T = A.tiles.filter((t) => !tileId || t.id === tileId);
	if (!T.length) throw new Error(`unknown tile ${tileId}`);
	return { minX: Math.min(...T.map((t) => t.bounds.minX)), maxX: Math.max(...T.map((t) => t.bounds.maxX)), minZ: Math.min(...T.map((t) => t.bounds.minZ)), maxZ: Math.max(...T.map((t) => t.bounds.maxZ)) };
}

function main(argv: readonly string[]): void {
	const value = (flag: string): string | undefined => { const i = argv.indexOf(flag); return i < 0 ? undefined : argv[i + 1]; };
	const [input, output] = argv;
	if (!input || !output) { console.error('usage: node render.ts atlas.json out.svg [--tile id] [--scale px_per_m] [--terrain file] [--labels] | --sections'); process.exit(2); }
	const atlas = JSON.parse(readFileSync(input, 'utf8')) as RoadAtlas, tile = value('--tile'), terrain = value('--terrain');
	const svg = argv.includes('--sections') ? renderSections(atlas) : renderSvg(atlas, {
		bounds: atlasBounds(atlas, tile), scale: Number(value('--scale') ?? (tile ? 1.6 : 0.9)), labels: argv.includes('--labels'), title: tile ?? 'Atlas viário 3 x 2',
		...(terrain ? { terrain: JSON.parse(readFileSync(terrain, 'utf8')) as Terrain } : {}),
	});
	writeFileSync(output, svg);
	console.log(`${output}: ${(svg.length / 1024).toFixed(0)} KB`);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop() as string)) main(process.argv.slice(2));
