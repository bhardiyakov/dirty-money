// PEDESTRIANS BY REGION (src/population): the table of 26 regions × 5 bands, the calendar and the weather, the cap of 70, and — in the game —
// where people appear and what they do in the 130 m around the player.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { boot } = require('./lib.cjs');

const BAND_HOURS = [3, 8, 12, 18, 22];
// The design table (0-5h, 6-9h, 10-16h, 17-20h, 21-23h), written here again on purpose: the test must not read it from the code.
const TABLE = {
	1: [4, 60, 70, 65, 12], 2: [4, 35, 60, 55, 15], 3: [3, 30, 30, 40, 15], 4: [8, 35, 40, 50, 35], 5: [4, 25, 35, 40, 25], 6: [4, 35, 40, 45, 18],
	7: [4, 35, 25, 45, 18], 8: [2, 22, 15, 28, 10], 9: [1, 30, 25, 28, 3], 10: [1, 14, 10, 18, 6], 11: [1, 14, 10, 18, 6], 12: [0, 8, 15, 15, 8],
	13: [12, 40, 40, 55, 40], 14: [12, 30, 35, 50, 45], 15: [1, 12, 60, 25, 4], 16: [5, 35, 35, 50, 30], 17: [2, 18, 25, 30, 6], 18: [0, 6, 35, 15, 0],
	19: [0, 6, 30, 20, 0], 20: [5, 25, 25, 25, 12], 21: [5, 15, 20, 15, 8], 22: [0, 8, 15, 12, 3], 23: [0, 2, 10, 10, 5], 24: [0, 1, 2, 1, 0],
	25: [0, 2, 3, 2, 0], 26: [0, 0, 1, 0, 0],
};
const SCALES = { low: 0.5, medium: 0.7, high: 1 };
const NO_NIGHT_BOOST = 1;

function weekendFactor(id, band) {
	if (id === 15 || id === 17) return 2;
	if (id === 1) return band === 0 ? 1 : 0.3;
	return id === 13 || id === 14 || id === 16 ? [1, 1, 1, 1.1, 1.25][band] : NO_NIGHT_BOOST;
}
const cap = (scale) => Math.min(70, Math.round(70 * scale));

function loadBudget() {
	const dir = path.join(__dirname, '../src/population/'), box = vm.createContext({ Math });
	vm.runInContext(['RegionRegistry.js', 'PedestrianBudget.js'].map((f) => fs.readFileSync(dir + f, 'utf8')).join('\n') + '\nthis.api = { RegionRegistry, PedestrianBudget };', box);
	return box.api;
}

function checkBudget(c) {
	const { RegionRegistry, PedestrianBudget } = loadBudget(), wrong = [];
	let cases = 0;
	for (const [key, row] of Object.entries(TABLE)) for (let band = 0; band < 5; band++) for (const isWeekend of [false, true]) for (const isRaining of [false, true]) for (const [level, graphicsScale] of Object.entries(SCALES)) {
		const regionId = +key, r = PedestrianBudget.compute({ hour: BAND_HOURS[band], isWeekend, isRaining, graphicsScale, regions: [{ regionId }] });
		const effective = row[band] * (isWeekend ? weekendFactor(regionId, band) : 1) * (isRaining ? (regionId === 15 ? 0 : 0.5) : 1), want = Math.min(cap(graphicsScale), Math.round(effective * graphicsScale));
		cases++;
		if (r.regions[0].baseCount !== row[band] || Math.abs(r.total - want) > 1 || r.total > cap(graphicsScale)) wrong.push(`${regionId}/${band} ${isWeekend ? 'fds ' : ''}${isRaining ? 'chuva ' : ''}${level}: ${r.total} ≠ ${want}`);
	}
	c.ok(RegionRegistry.COUNT === 26 && !wrong.length, `tabela: ${cases} combinações (26 regiões × 5 faixas × fim de semana × chuva × gráfico)${wrong.length ? ' — ' + wrong.slice(0, 5).join(' · ') : ''}`);

	let over = 0, lost = 0, beyondSlots = 0, starved = 0, seed = 7;
	const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
	for (let k = 0; k < 6000; k++) {
		const graphicsScale = [0.25, 0.5, 0.7, 1, 1.7, random()][k % 6], regions = Object.keys(TABLE).filter(() => random() < 0.35).map((id) => ({ regionId: +id, presence: random(), localSlotCap: Math.floor(random() * 50), shelterSlots: Math.floor(random() * 6) }));
		const r = PedestrianBudget.compute({ hour: random() * 24, isWeekend: k % 2 === 0, isRaining: k % 3 === 0, graphicsScale, regions });
		if (r.total > cap(Math.min(1, graphicsScale))) over++;
		if (r.regions.reduce((n, q) => n + q.allocated, 0) !== r.total) lost++;
		if (r.regions.some((q, i) => q.allocated > regions[i].localSlotCap)) beyondSlots++;
	}
	const crowded = PedestrianBudget.compute({ hour: 12, isWeekend: false, isRaining: false, graphicsScale: 1, regions: [1, 2, 4, 15, 16, 17].map((regionId) => ({ regionId })) });
	if (crowded.regions.some((r) => Math.abs(r.allocated - TABLE[r.regionId][2] / 290 * 70) >= 1)) starved++;
	c.ok(!over && !lost && !beyondSlots, `teto e vagas em 6000 estados sorteados: ${over} acima do teto, ${lost} com soma errada, ${beyondSlots} acima das vagas do lugar`);
	c.ok(crowded.total === 70 && !starved, `teto repartido por peso, sem cortar a última região: ${crowded.regions.map((r) => `${r.regionId}:${r.allocated}`).join(' ')}`);
	const legacy = ['centro', 'comercio', 'orla', 'residencial', 'suburbio', 'industrial', 'favela', 'campo'].map((k) => RegionRegistry.regionsOfLegacyKind(k).length);
	c.ok(legacy.every((n) => n > 0) && legacy.reduce((a, b) => a + b) === 26, `mapa de volta aos 8 tipos antigos completo (${legacy.join(' ')})`);
}

module.exports = {
	name: 'pedestres_regioes',
	async run(ctx, c) {
		checkBudget(c);
		const { page, errors, close } = await boot(ctx);
		page.setDefaultTimeout(0);
		await page.evaluate(() => {
			Tutorial.skip(); if (Interiors.active) Interiors.leave(game); Interiors.autoEnter = () => {};
			Config.time.cycleSeconds = 1e12; game.player.invulnerable = true; Weather.cur.set('clear', true, true); Economy.day = 1;
			game.gameEngine.engine.stopRenderLoop();
			// the walkable cell of a region with most of that region around it
			window.__in = (id) => {
				let best = null, most = -1;
				for (const [key, zone] of RegionMap.cells) {
					if (!zone || zone.regionId !== id) continue;
					const x = (Math.floor(key / 8192) - 4096 + 0.5) * 12, z = (key % 8192 - 4096 + 0.5) * 12, p = RegionMap.presence(x, z).get(id);
					if (p > most && game.nav.walk(x, z)) { most = p; best = { x, z }; }
				}
				game.player.teleport(new BABYLON.Vector3(best.x, 0, best.z)); game.camera.snapTo(game.player.position);
				PedestrianSystem.spawnLog.length = 0;
			};
			window.__cap = 0;
			const step = PedestrianSystem.update.bind(PedestrianSystem);
			PedestrianSystem.update = (dt) => { step(dt); if (PedestrianSystem.activeCount > Math.min(70, Math.round(70 * PedestrianSystem.graphicsScale))) window.__cap++; };
		});
		const step = async (secs) => { for (let t = 0; t < secs * 6; t++) { await page.evaluate(() => { for (let i = 0; i < 10; i++) game._update(1 / 60); }); await page.waitForTimeout(12); } };
		const visit = async (id, hour, secs) => { await page.evaluate(([id, hour]) => { game.dayNight.hour = hour; __in(id); }, [id, hour]); await step(secs); return page.evaluate(() => PedestrianSystem.telemetry()); };

		const zones = await page.evaluate(() => { const open = {}; for (const z of RegionMap.cells.values()) if (z && z.weatherExposure !== 'restricted') open[z.regionId] = (open[z.regionId] || 0) + 1; return { open, bad: [...RegionMap.cells.values()].filter((z) => z && (!z.subZoneType || !z.weatherExposure || (z.weatherExposure === 'restricted') !== (z.maxLocalSlots === 0))).length }; });
		c.ok(Object.keys(zones.open).length === 26 && zones.bad === 0, `as 26 regiões existem no mapa, cada zona com regionId, subZoneType, weatherExposure e maxLocalSlots (a menor: ${Math.min(...Object.values(zones.open))} células)`);

		// ------------------------------------------------------------------ places and hours
		const places = [['centro 12h', 1, 12, 8], ['favela 22h', 13, 22, 8], ['calçadão 18h', 16, 18, 8], ['praça 18h', 17, 18, 8], ['praia 12h', 15, 12, 8]], seen = [];
		for (const [name, id, hour, secs] of places) { const t = await visit(id, hour, secs), popIns = await page.evaluate(() => PedestrianSystem.spawnLog.filter((s) => s.visible && !(s.arriving && s.distance > 30)).length); seen.push({ name, id, t, popIns }); }
		const fmt = ({ name, t }) => `${name} ${t.active}/${t.target}`;
		c.ok(seen.every(({ t }) => t.active <= t.max && t.active >= t.target * 0.8), `gente conforme o orçamento: ${seen.map(fmt).join(' · ')} (teto ${seen[0].t.max})`);
		c.ok(seen.every(({ id, t }) => t.perRegion[id] && t.perRegion[id].allocated >= 5 && t.perRegion[id].active >= t.perRegion[id].allocated * 0.6), `na região certa: ${seen.map(({ name, id, t }) => `${name} ${t.perRegion[id].active}/${t.perRegion[id].allocated}`).join(' · ')}`);
		c.ok(seen.every(({ t }) => t.forbiddenSpawns === 0), `ninguém apareceu no mato, na encosta, na pista ou fora da malha (${seen[seen.length - 1].t.spawns} aparições)`);
		c.ok(seen.every(({ popIns }) => popIns === 0), `aparições à vista só ao chegar e a mais de 30 m (${seen.map(({ t }) => t.visibleSpawns).join(' ')} à vista, ${seen.map(({ popIns }) => popIns).join(' ')} fora da regra)`);
		c.ok(seen.every(({ t }) => t.minSeparation === null || t.minSeparation >= 1.5), `distância mínima de quem já estava lá: ${seen.map(({ t }) => t.minSeparation).join(' ')} m`);
		c.ok(seen.every(({ t }) => t.sharedBenches === 0), 'nenhum banco com duas pessoas');
		c.ok(seen.slice(0, 4).every(({ t }) => t.walkingShare < 0.75 && t.restingShare >= 0.15), `sentados e em roda × andando: ${seen.map(({ name, t }) => `${name} ${Math.round(t.restingShare * 100)}%×${Math.round(t.walkingShare * 100)}%`).join(' · ')}`);
		const clones = await page.evaluate(() => { const L = PedestrianSystem.budgeted().filter((n) => n.outfitKey); let same = 0; for (const a of L) for (const b of L) if (a.id < b.id && a.outfitKey === b.outfitKey && Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) < 3) same++; return { same, n: L.length, kinds: new Set(L.map((n) => n.outfitKey)).size, tall: new Set(L.map((n) => n.actor.bodyScale.toFixed(2))).size }; });
		c.ok(clones.same === 0 && clones.tall > 3, `sem gêmeos lado a lado (${clones.kinds} aparências e ${clones.tall} alturas em ${clones.n} pessoas)`);

		// ------------------------------------------------------------------ the bush at 3 am, and the pools of others
		const bush = await visit(26, 3, 8);
		c.ok(bush.active <= bush.target + 1 && bush.target <= 3, `mato às 3h: ${bush.active} pessoas (eram 52)`);

		// ------------------------------------------------------------------ rain
		await visit(1, 12, 6);
		await page.evaluate(() => Weather.cur.set('storm', true, true));
		await step(12);
		const rain = await page.evaluate(() => { const L = PedestrianSystem.budgeted().filter((n) => n.alive), dry = L.filter((n) => n.umbrella || n.fsm.name === 'SHELTER'); return { k: Weather.cur.k, n: L.length, dry: dry.length, roofs: L.filter((n) => n.fsm.current instanceof RoofState).length, crowded: L.filter((n) => n.fsm.current instanceof RoofState && n.fsm.current.slot.occupiedBy.length > n.fsm.current.slot.capacity).length }; });
		c.ok(rain.dry >= rain.n * 0.6 && rain.roofs > 0 && rain.crowded === 0, `chuva: ${rain.dry} de ${rain.n} abrigados ou de guarda-chuva (${rain.roofs} sob marquises, nenhuma acima da lotação)`);
		await page.evaluate(() => Weather.cur.set('clear', true, true));

		// ------------------------------------------------------------------ slots are exclusive; states end; the cap in every frame
		const bench = await page.evaluate(() => {
			const slot = [...SlotRegistry.chunks.values()].flatMap((k) => k.slots).find((s) => s.kind === 'bench_slot' && SlotRegistry.isFree(s)), [a, b] = PedestrianSystem.budgeted().filter((n) => n.alive);
			a.fsm.setState(new BenchState(a, slot));
			const held = slot.occupiedBy.slice(), until = slot.releaseAt > performance.now() / 1000, second = SlotRegistry.claim(slot, b.id, 10);
			b.fsm.setState(new BenchState(b, slot));
			const refused = b.fsm.name;
			a.toWander();
			return { mine: held.length === 1 && held[0] === a.id, until, second, refused, freed: SlotRegistry.isFree(slot) && !slot.occupiedBy.length, cooldown: a.restAfter > performance.now() / 1000 };
		});
		c.ok(bench.mine && bench.until && !bench.second && bench.refused === 'WANDER' && bench.freed && bench.cooldown, `banco é de uma pessoa só: ${JSON.stringify(bench)}`);
		const over = await page.evaluate(() => window.__cap);
		c.eq(over, 0, 'o teto valeu em todos os quadros do teste');
		const perf = await page.evaluate(() => PedestrianSystem.telemetry());
		c.ok(perf.tickMs.avg < 3, `tick do diretor: ${perf.tickMs.avg} ms em média, p95 ${perf.tickMs.p95} ms; ${perf.slots.slots} vagas em ${perf.slots.chunks} pedaços (o pior ${perf.slots.maxChunkMs.toFixed(1)} ms)`);
		c.noErrors(errors, 'pedestres_regioes');
		await close();
	},
};
