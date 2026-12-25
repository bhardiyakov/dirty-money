// ROAD ATLAS (tools/road_atlas): the committed files are up to date, the validator accepts the atlas, and each kind of damage done to it on
// purpose is refused by the rule that guards it. Runs in Node only: the validator reads the JSON and nothing else.
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process'), { pathToFileURL } = require('url');
const { ROOT } = require('./lib.cjs');

const TOOL = path.join(ROOT, 'tools/road_atlas');
const load = (file) => import(pathToFileURL(path.join(TOOL, file)).href);
const midway = (P) => P[Math.floor(P.length / 2)];
const reverse = (e) => { [e.fromNode, e.toNode] = [e.toNode, e.fromNode]; e.points.reverse(); };

// [what is broken, the change, the rule that has to notice]
const DAMAGE = [
	['um conector com uma faixa a mais', (A) => { A.tiles[1].sockets.S[0].lanes++; }, 'sockets'],
	['um conector com o sentido trocado', (A) => { const s = A.tiles[1].sockets.S.find((q) => q.direction === 'OUT'); s.direction = 'IN'; }, 'sockets'],
	['um conector sem par', (A) => { A.tiles[2].sockets.S.pop(); }, 'sockets'],
	['uma via que muda de classe na borda', (A) => { const s = A.tiles[4].sockets.O[0], e = A.edges.find((q) => q.id === s.edgeId); e.class = s.roadClass = 'local'; }, 'sockets'],
	['uma rua local com canteiro', (A) => { A.edges.find((e) => e.class === 'local').median = 'planted_median'; }, 'medians'],
	['uma seção que não soma a largura da via', (A) => { A.crossSections.find((s) => s.id === 'binary3').carriageway[1].widthM += 1; }, 'sections'],
	['a mão inglesa numa avenida', (A) => { const s = A.crossSections.find((q) => q.id === 'collector'); s.carriageway.reverse(); }, 'sections'],
	['um X de avenida sem semáforo', (A) => { A.intersections.find((i) => i.shape === 'X').control = 'stop'; }, 'grid'],
	['uma agulha a 60 graus', (A) => { A.ramps[0].angleDeg = 60; }, 'ramps'],
	['uma conversão direta na via expressa', (A) => { const e = A.edges.find((q) => q.ctbClass === 'transito_rapido' && q.median === 'jersey_barrier'); A.nodes.find((n) => n.id === e.fromNode).kind = 'junction'; }, 'ramps'],
	['um anel de rotatória com um trecho ao contrário', (A) => { reverse(A.edges.find((e) => e.id === A.roundabouts[0].ringEdges[0])); }, 'roundabouts'],
	['uma rua local na cabeceira da ponte', (A) => { const head = A.nodes.find((n) => n.kind === 'bridge_head'), e = A.edges.find((q) => q.class !== 'bridge_approach' && (q.fromNode === head.id || q.toNode === head.id)); e.class = 'local'; }, 'bridges'],
	['uma faixa de pedestres numa agulha', (A) => { const e = A.edges.find((q) => q.median === 'painted_gore'), p = midway(e.points); Object.assign(A.pedestrianCrossings[0], { edgeId: e.id, tileId: e.tileId, nodeId: null, x: p[0], z: p[1] }); }, 'crossings'],
	['uma faixa de pedestres na ponte', (A) => { const e = A.edges.find((q) => q.class === 'bridge_approach'), p = midway(e.points); Object.assign(A.pedestrianCrossings[0], { edgeId: e.id, tileId: e.tileId, nodeId: null, x: p[0], z: p[1] }); }, 'crossings'],
	['uma faixa de pedestres sem calçada de um lado', (A) => { const c = A.pedestrianCrossings[0]; A.edges.find((e) => e.id === c.edgeId).sidewalks = 'left'; }, 'crossings'],
	['uma faixa de pedestres na borda do setor', (A) => { Object.assign(A.pedestrianCrossings[0], { x: A.tiles[0].bounds.maxX - 2, tileId: 'tile_0_0' }); }, 'borders'],
	['60 km/h numa rua local', (A) => { A.edges.find((e) => e.class === 'local').speedLimitKmh = 60; }, 'speeds'],
	['um retorno de canteiro numa rua sem canteiro', (A) => { const u = A.uTurns.find((q) => q.kind === 'median_needle'); for (const e of A.edges) if (e.fromNode === u.nodeId || e.toNode === u.nodeId) e.median = 'none'; }, 'returns'],
	['um contorno de quadra com um movimento proibido', (A) => { const u = A.uTurns.find((q) => q.kind === 'block_loop'), b = A.edges.find((e) => e.id === u.path[1]); A.turnRestrictions.push({ id: 'extra', tileId: u.tileId, nodeId: u.nodeId, fromEdge: u.path[0], toEdge: b.id, kind: 'no_right_turn', reason: '' }); }, 'returns'],
	['uma rua sem saída virada mão única', (A) => { const n = A.nodes.find((q) => q.kind === 'dead_end'), e = A.edges.find((q) => q.toNode === n.id || q.fromNode === n.id); if (e.toNode !== n.id) reverse(e); e.oneWay = true; }, 'flow'],
	['um setor cortado do resto', (A) => { const s = A.tiles[4].sockets.L[0]; A.edges = A.edges.filter((e) => e.id !== s.edgeId); }, 'contract'],
];

module.exports = {
	name: 'atlas_viario',
	async run(ctx, c) {
		let stale = '';
		try { execFileSync(process.execPath, [path.join(TOOL, 'build.ts'), '--check'], { encoding: 'utf8', stdio: 'pipe' }); }
		catch (e) { stale = String(e.stderr || e.message).trim().split('\n').slice(-3).join(' | '); }
		c.ok(!stale, `arquivos gerados em dia com o projeto (node tools/road_atlas/build.ts) ${stale}`);

		const { validate } = await load('validate.ts'), { renderSvg, atlasBounds, CLASS_STYLE } = await load('render.ts');
		const text = fs.readFileSync(path.join(TOOL, 'atlas.json'), 'utf8'), atlas = JSON.parse(text), report = validate(atlas);
		const failed = report.rules.filter((r) => r.violations.length);
		c.ok(report.ok, `o validador aceita o atlas ${failed.map((r) => `${r.id}: ${r.violations[0].where} ${r.violations[0].message}`).join(' | ')}`);
		c.note(`${report.rules.length} regras, ${report.rules.reduce((n, r) => n + r.checked, 0)} verificações; ${report.metrics.atlas.km} km, ${report.metrics.atlas.dualPct}% em pista dupla, ${report.metrics.atlas.xPct}% dos cruzamentos em X`);

		const missed = DAMAGE.filter(([, change, rule]) => {
			const broken = JSON.parse(text);
			change(broken);
			const result = validate(broken).rules.find((r) => r.id === rule);
			return !result || !result.violations.length;
		}).map(([name, , rule]) => `${name} (${rule})`);
		c.ok(!missed.length, `estragos que passaram: ${missed.join(' · ')}`);
		c.note(`${DAMAGE.length} estragos de propósito, todos recusados pela regra certa`);

		const svg = renderSvg(atlas, { bounds: atlasBounds(atlas), scale: 0.5, labels: true, title: 'teste' }), sockets = atlas.tiles.flatMap((t) => Object.values(t.sockets).flat()).length;
		c.ok(Object.values(CLASS_STYLE).every((s) => svg.includes(s.color)), 'a prévia usa uma cor por classe');
		c.eq((svg.match(/r="9" fill="#ffffff"/g) || []).length, sockets, 'a prévia marca todos os conectores de borda');
	},
};
