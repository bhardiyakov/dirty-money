// One command for the whole atlas: `node build.ts` compiles the design, runs the validator and writes every derived file.
// `node build.ts --check` writes nothing: it fails when the atlas is rejected or when a derived file is out of date.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from './compile.ts';
import { DESIGN } from './design/index.ts';
import { gameFile } from './game.ts';
import { atlasBounds, renderSections, renderSvg, type Terrain } from './render.ts';
import { type RoadAtlas, type Side, type Socket } from './types.ts';
import { printReport, validate, type Report } from './validate.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url)), ROOT = `${HERE}../../`, DOC = 'docs/atlas-viario.md';

// One array item per line: small enough to read a change in a diff, without a line for every number.
function toJson(value: object): string {
	const rows = Object.entries(value).map(([key, v]: [string, unknown]) => {
		if (!Array.isArray(v)) return `\t${JSON.stringify(key)}: ${JSON.stringify(v)}`;
		return `\t${JSON.stringify(key)}: [\n${v.map((item) => `\t\t${JSON.stringify(item)}`).join(',\n')}\n\t]`;
	});
	return `{\n${rows.join(',\n')}\n}\n`;
}

const number = (v: number): string => (Math.round(v * 10) / 10).toString().replace('.', ',');
const FLOW: Readonly<Record<Socket['direction'], string>> = { IN: 'IN', OUT: 'OUT', BIDIRECTIONAL: 'BIDIR.' };

// Every shared border once: the socket of one tile, the socket of its neighbour, and what both declare.
function socketTable(A: RoadAtlas): string {
	const all = new Map(A.tiles.flatMap((t) => (['N', 'S', 'L', 'O'] as const satisfies readonly Side[]).flatMap((s) => t.sockets[s])).map((s) => [s.id, s]));
	const rows = ['| conector | par | via | `roadClass` | `lanes` | `direction` | `median` | posição |', '|---|---|---|---|---|---|---|---|'];
	for (const s of all.values()) {
		if (s.side !== 'L' && s.side !== 'S') continue;
		const m = all.get(s.mate);
		if (!m) throw new Error(`${s.id} has no mate`);
		rows.push(`| \`${s.id}\` | \`${m.id}\` | ${s.street} | \`${s.roadClass}\` = \`${m.roadClass}\` | ${s.lanes} = ${m.lanes} | ${FLOW[s.direction]} ↔ ${FLOW[m.direction]} | \`${s.median}\` = \`${m.median}\` | ${s.side === 'L' ? 'z' : 'x'} = ${number(s.at)} = ${number(m.at)} |`);
	}
	return rows.join('\n');
}

function metricsTable(R: Report): string {
	const rows = ['| setor | km | mão única | pista dupla | km de pista única por km de dupla | cruzamentos | em X | travessias |', '|---|---|---|---|---|---|---|---|'];
	for (const [id, m] of Object.entries(R.metrics)) rows.push(`| \`${id}\` | ${number(m.km)} | ${number(m.oneWayPct)}% | ${number(m.dualPct)}% | ${m.singlePerDual === null ? 'sem pista dupla' : number(m.singlePerDual)} | ${m.junctions} | ${number(m.xPct)}% | ${m.crossings} |`);
	return rows.join('\n');
}

function auditTable(R: Report): string {
	const rows = ['| regra | o que garante | verificações | falhas |', '|---|---|---|---|'];
	for (const r of R.rules) rows.push(`| \`${r.id}\` | ${r.title} | ${r.checked} | ${r.violations.length} |`);
	return rows.join('\n');
}

function countsTable(A: RoadAtlas): string {
	const keys = ['tiles', 'nodes', 'edges', 'intersections', 'turnRestrictions', 'uTurns', 'roundabouts', 'ramps', 'pedestrianCrossings', 'crossSections'] as const satisfies readonly (keyof RoadAtlas)[];
	return `| ${keys.map((k) => `\`${k}\``).join(' | ')} |\n|${keys.map(() => '---').join('|')}|\n| ${keys.map((k) => A[k].length).join(' | ')} |`;
}

// The tables of the document live between two comments; the text around them is written by hand.
function fillDocument(text: string, blocks: Readonly<Record<string, string>>): string {
	return Object.entries(blocks).reduce((doc, [id, table]) => {
		const open = `<!-- atlas:${id} -->`, close = `<!-- /atlas:${id} -->`, a = doc.indexOf(open), b = doc.indexOf(close);
		if (a < 0 || b < a) throw new Error(`${DOC}: block ${id} is missing`);
		return `${doc.slice(0, a + open.length)}\n${table}\n${doc.slice(b)}`;
	}, text);
}

function main(argv: readonly string[]): void {
	const check = argv.includes('--check'), { atlas, problems } = compile(DESIGN), report = validate(atlas), out = new Map<string, string>();
	for (const p of problems) console.error(`compile: ${p}`);
	console.log(printReport(report));
	if (problems.length || !report.ok) process.exit(1);
	const terrain = JSON.parse(readFileSync(`${HERE}terrain.json`, 'utf8')) as Terrain;
	out.set('tools/road_atlas/atlas.json', toJson(atlas));
	out.set('src/map/RoadAtlasData.js', gameFile(atlas));
	out.set('docs/atlas-viario/atlas.svg', renderSvg(atlas, { bounds: atlasBounds(atlas), scale: 0.9, terrain, labels: false, title: 'Atlas viário 3 x 2' }));
	out.set('docs/atlas-viario/secoes.svg', renderSections(atlas));
	if (existsSync(ROOT + DOC)) out.set(DOC, fillDocument(readFileSync(ROOT + DOC, 'utf8'), { medidas: metricsTable(report), sockets: socketTable(atlas), auditoria: auditTable(report), contagem: countsTable(atlas) }));
	const stale = [...out].filter(([file, text]) => !existsSync(ROOT + file) || readFileSync(ROOT + file, 'utf8') !== text).map(([file]) => file);
	if (check) { if (stale.length) { console.error(`out of date: ${stale.join(', ')}`); process.exit(1); } console.log('derived files up to date'); return; }
	mkdirSync(`${ROOT}docs/atlas-viario`, { recursive: true });
	for (const file of stale) writeFileSync(ROOT + file, out.get(file) as string);
	console.log(stale.length ? `written: ${stale.join(', ')}` : 'nothing changed');
}
main(process.argv.slice(2));
