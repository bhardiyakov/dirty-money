// node tools/paving/build.cjs [out folder]   paints the pavements (paint.cjs) into assets/textures/ground/pav_<kind>_{diff,nor}.webp.
// Some differ only in the drawing or in the colour: they share the relief of another (OTHERS).
// The .webp files are written by Chromium (Playwright): the only tool of the project that can encode them.
const fs = require('fs'), path = require('path'), { chromium } = require('playwright'), { PX, KINDS, paint, wrap } = require('./paint.cjs');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, '../../assets/textures/ground'));
const RELIEF = { granito: 1.2, cimento: 1.4, cimento_velho: 2.2, patio: 1.4, asfalto: 0.7, paralelepipedo: 3.4 }, DEFAULT_RELIEF = 2.6;
const OTHERS = new Set(['ondas', 'ipanema', 'ciclovia']);                         // (the relief of portuguesa and of asfalto: GroundPhotos.PAVING)

const colours = ({ rgb }) => { const out = new Uint8Array(PX * PX * 4); for (let k = 0; k < PX * PX; k++) { for (let c = 0; c < 3; c++) out[k * 4 + c] = Math.round(rgb[k * 3 + c]); out[k * 4 + 3] = 255; } return out; };
// Normal map (x to the right, y up, z towards the eye) of the height map.
function normals({ height }, strength) {
	const out = new Uint8Array(PX * PX * 4), h = (i, j) => height[wrap(j, PX) * PX + wrap(i, PX)];
	for (let j = 0; j < PX; j++) for (let i = 0; i < PX; i++) {
		const nx = (h(i - 1, j) - h(i + 1, j)) * strength, ny = (h(i, j + 1) - h(i, j - 1)) * strength, l = Math.hypot(nx, ny, 1), k = (j * PX + i) * 4;
		out[k] = Math.round((nx / l * 0.5 + 0.5) * 255); out[k + 1] = Math.round((ny / l * 0.5 + 0.5) * 255); out[k + 2] = Math.round((1 / l * 0.5 + 0.5) * 255); out[k + 3] = 255;
	}
	return out;
}

(async () => {
	const browser = await chromium.launch(), page = await browser.newPage();
	const save = async (name, pixels, quality) => {
		const url = await page.evaluate(([b64, px, q]) => {
			const raw = atob(b64), data = new Uint8ClampedArray(raw.length); for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
			const canvas = document.createElement('canvas'); canvas.width = canvas.height = px; canvas.getContext('2d').putImageData(new ImageData(data, px, px), 0, 0);
			return canvas.toDataURL('image/webp', q);
		}, [Buffer.from(pixels).toString('base64'), PX, quality]);
		const file = path.join(OUT, name), bytes = Buffer.from(url.split(',')[1], 'base64');
		fs.writeFileSync(file, bytes); console.log(`${name}: ${(bytes.length / 1024).toFixed(0)} KB`);
	};
	for (const kind of KINDS) {
		const tile = paint(kind);
		await save(`pav_${kind}_diff.webp`, colours(tile), 0.82);
		if (!OTHERS.has(kind)) await save(`pav_${kind}_nor.webp`, normals(tile, RELIEF[kind] || DEFAULT_RELIEF), 0.72);
	}
	await browser.close();
})();
