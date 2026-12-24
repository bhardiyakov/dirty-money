// node tools/foliage/build.cjs [out.webp]   paints the atlas of branches (paint.cjs) into assets/textures/foliage/branches.webp: the colour above,
// the opacity below (a photograph format keeps no colour under empty pixels; Trees3D joins the halves while loading).
// The leaves come from leaves.webp (ambientCG LeafSet002, 004, 018, 022 and 024, CC0): the same halves, one leaf per cell.
// The .webp files are read and written by Chromium (Playwright): the only tool of the project that can.
const fs = require('fs'), path = require('path'), { chromium } = require('playwright'), { SIZE, LEAF, paint } = require('./paint.cjs');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, '../../assets/textures/foliage/branches.webp'));

(async () => {
	const browser = await chromium.launch(), page = await browser.newPage();
	const raw = await page.evaluate(async (b64) => {
		const im = new Image(); im.src = 'data:image/webp;base64,' + b64; await im.decode();
		const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
		const g = cv.getContext('2d'); g.drawImage(im, 0, 0);
		const d = g.getImageData(0, 0, cv.width, cv.height).data; let s = '';
		for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768));
		return { b64: btoa(s), w: im.width, h: im.height };
	}, fs.readFileSync(path.join(__dirname, 'leaves.webp')).toString('base64'));
	if (raw.w !== LEAF.w * LEAF.count || raw.h !== LEAF.h * 2) throw new Error(`leaves.webp: ${raw.w} × ${raw.h}`);

	const { colour, alpha } = paint({ data: Buffer.from(raw.b64, 'base64') });
	const px = Buffer.alloc(SIZE * SIZE * 2 * 4, 255), half = SIZE * SIZE * 4;
	for (let k = 0; k < SIZE * SIZE; k++) for (let c = 0; c < 3; c++) { px[k * 4 + c] = Math.round(colour[k * 3 + c] * 255); px[half + k * 4 + c] = Math.round(alpha[k] * 255); }

	const url = await page.evaluate(([b64, w, h, q]) => {
		const s = atob(b64), data = new Uint8ClampedArray(s.length); for (let i = 0; i < s.length; i++) data[i] = s.charCodeAt(i);
		const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
		return cv.toDataURL('image/webp', q);
	}, [px.toString('base64'), SIZE, SIZE * 2, 0.84]);
	const bytes = Buffer.from(url.split(',')[1], 'base64');
	fs.mkdirSync(path.dirname(OUT), { recursive: true });
	fs.writeFileSync(OUT, bytes); console.log(`${path.relative(process.cwd(), OUT)}: ${(bytes.length / 1024).toFixed(0)} KB`);
	await browser.close();
})();
