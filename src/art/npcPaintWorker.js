// The painter of the GLB pedestrians, off the main thread (NpcGLB._ask). It imports NpcGLB.js itself: one copy of the arithmetic.
//   { n, id, px, D }     the regions of a model (px: its texture in pixels; D: the mesh) → they stay here under `id` and a copy goes back
//   { n, id, look }      the texture of a look painted over that model → its pixels (null: unknown model, the page paints it)
importScripts('./NpcGLB.js');

const bases = new Map();
const run = (it) => { let r = it.next(); while (!r.done) r = it.next(); return r.value; };

onmessage = (e) => {
	const { n, id, px, D, look } = e.data;
	if (D) {
		const B = run(NpcGLB._regionPixels(D, px));
		bases.set(id, B);
		postMessage({ n, out: Object.assign({}, B, { D: null }) });
		return;
	}
	const B = bases.get(id), out = B ? run(NpcGLB._paintPixels(B, look)) : null;
	postMessage({ n, out }, out ? [out.buffer] : []);
};
