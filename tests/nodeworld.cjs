// ============================================================================
// nodeworld.cjs — the plain scripts of the game loaded in Node, with no browser and no graphics, for the tests that only need the plan of the
// city, its ground or the drivers: seconds instead of minutes, and the same answer every time.
//   const world = require('./nodeworld.cjs').load();
//   world.plan({ quick })     builds the city: roads, blocks and places (quick: without buildings, slums and relief, ~5 s instead of ~30 s)
//   world.eval(source)        runs a piece of source among the globals of the game: eval('RoadPlan'), eval('({ RoadPlan, RoadNet })')
//   world.ground()            the surfaces one walks or drives on, as triangles: [[batch key, positions, indices], ...]
//   world.errors              scripts that did not load
// BABYLON, the DOM and everything that draws are one stand-in that accepts any call (a Vector3 only keeps its coordinates): whatever needs
// real vector maths, a mesh or a canvas is out of reach here (that is what the browser tests are for).
// ============================================================================
const fs = require('fs'), path = require('path'), vm = require('vm');

const ROOT = path.join(__dirname, '..');

function standIn() {
	const target = function () {};
	const proxy = new Proxy(target, {
		get(t, key) {
			if (key === Symbol.toPrimitive) return () => 0;
			if (key === Symbol.iterator) return function* () {};
			if (key === 'length') return 0;
			if (key === 'then') return undefined;
			if (key === 'toString') return () => '';
			if (key === 'prototype') return t.prototype;
			return proxy;
		},
		set: () => true, apply: () => proxy, construct: () => proxy, has: () => true,
	});
	return proxy;
}

function sandbox() {
	const any = standIn(), quiet = { log() {}, warn() {}, error() {}, info() {}, debug() {} };
	const g = {
		console: quiet, performance, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
		URL, URLSearchParams, TextDecoder, TextEncoder, Math, atob, btoa, structuredClone, queueMicrotask,
		DEFER_WORLD: true, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, screen: { width: 1280, height: 720 },
		navigator: { userAgent: 'node', language: 'pt-BR', hardwareConcurrency: 4, maxTouchPoints: 0 },
		location: { search: '', href: 'http://localhost/', pathname: '/', hostname: 'localhost' },
		localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
		addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
		fetch: () => new Promise(() => {}), crypto: { getRandomValues: (a) => a, randomUUID: () => 'x' }, HTMLElement: class {},
	};
	for (const name of ['document', 'BABYLON', 'Image', 'Audio', 'AudioContext', 'Worker', 'CustomEvent', 'Event', 'Blob', 'FileReader', 'indexedDB', 'customElements', 'MutationObserver',
		'ResizeObserver', 'IntersectionObserver', 'OffscreenCanvas', 'Path2D', 'HavokPhysics', 'speechSynthesis']) g[name] = any;
	// (a vector keeps its coordinates; its methods are the stand-in)
	const Vector3 = new Proxy(function () {}, { get: () => any, construct: (t, [x = 0, y = 0, z = 0]) => new Proxy({ x, y, z }, { get: (v, key) => (key in v ? v[key] : any) }) });
	g.BABYLON = new Proxy({ Vector3 }, { get: (t, key) => t[key] || any });
	g.window = g.self = g.globalThis = g;
	return vm.createContext(g);
}

function load(root = ROOT) {
	const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), context = sandbox(), errors = [];
	for (const [, file] of html.matchAll(/<script[^>]*src="\.\/(src\/[^"?]+)[^"]*"/g)) {
		if (file === 'src/main.js') continue;
		try { vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file }); } catch (e) { errors.push(`${file}: ${e.message}`); }
	}
	const run = (source) => vm.runInContext(source, context);
	return {
		errors, eval: run,
		plan({ quick = false } = {}) {
			if (quick) run(`for (const step of ['_packLots', '_fillProps', '_muros']) if (typeof CityGrid[step] === 'function') CityGrid[step] = function () {};`);
			for (const step of run('CityGrid.steps()')) if (!quick || !/favela|Mirante|relevo|orla/.test(step.label)) step.run();
			if (quick) run('CityGrid.perimeterStrips = CityGrid._edgeWalks(); CityGrid._bridgeHeads()');
		},
		// (the same methods the game calls, on a builder without materials)
		ground: () => run(`(() => {
			const W = Object.assign(Object.create(WorldBuilder.prototype), { scene: null, mats: {}, batches: {}, meshes: [], colliders: [], navTargets: [] });
			for (const part of ['_roads', '_bridges', '_medians', '_tunnels', '_viaducts', '_blocks', '_groundBlend']) W[part]();
			return Object.entries(W.batches).filter(([, b]) => !b.empty).map(([key, b]) => { b._unspill(); return [key, b.pos, b.idx]; });
		})()`),
	};
}

module.exports = { load };
