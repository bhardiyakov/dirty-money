// ============================================================================
// Foliage: the cut-out branches the trees wear near the camera (assets/textures/foliage/branches.webp, painted by tools/foliage). One texture
// for every species: the picture has no colour of its own (a middle grey; the model gives the green of the species) and keeps the opacity in
// its lower half, joined here into the alpha of the texture.
//   load()           reads the picture (main.js, with the rest of the art). Without it the trees keep their crowns of solid masses.
//   ready            the picture is there. `?folhas=0` turns it off, to compare.
//   texture(scene)   the texture, made once (half the size on the low preset and on phones)
//   CELLS, uv(name)  the branches, [x, y, w, h] in pixels of the picture, and the same as [u0, v0, u1, v1]
//   SOLID            a coordinate where the picture is full: what is not a branch samples there
// (tools/foliage/paint.cjs reads SIZE, CORNER and CELLS from this file: one list for the painter and for the game)
// ============================================================================
const Foliage = {
	URL: 'assets/textures/foliage/branches.webp',
	SIZE: 1024,
	CORNER: 12,
	SOLID: 6 / 1024,
	CELLS: {
		frond: [0, 0, 1024, 256],                                              // (a palm leaf along x: the stalk at the left, on the middle line)
		banana: [0, 256, 512, 256], feather0: [512, 256, 256, 256], feather1: [768, 256, 256, 256],
		oiti0: [0, 512, 256, 256], oiti1: [256, 512, 256, 256], amendoeira0: [512, 512, 256, 256], amendoeira1: [768, 512, 256, 256],
		mango: [0, 768, 256, 256], bush0: [256, 768, 256, 256], bush1: [512, 768, 256, 256], flower: [768, 768, 256, 256],
	},
	_image: null,
	_texture: null,

	get on() { return !(typeof location !== 'undefined' && /[?&]folhas=0\b/.test(location.search)); },
	get ready() { return !!(this._texture || this._image); },

	load() {
		if (!this.on || typeof Image === 'undefined') return Promise.resolve();
		return new Promise((done) => {
			const image = new Image();
			image.onload = () => { this._image = image; done(); };
			image.onerror = () => { console.warn('[FOLHAS] o atlas das copas não carregou: as árvores ficam com as copas lisas'); done(); };
			image.src = this.URL;
		});
	},

	uv(name) {
		const [x, y, w, h] = this.CELLS[name], s = this.SIZE;
		return [x / s, y / s, (x + w) / s, (y + h) / s];
	},

	texture(scene) {
		if (this._texture || !this._image) return this._texture;
		const px = typeof Graphics !== 'undefined' && (Graphics.level === 'low' || Graphics.phoneOn) ? this.SIZE / 2 : this.SIZE;
		const canvas = document.createElement('canvas'); canvas.width = px; canvas.height = px * 2;
		const g = canvas.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
		g.drawImage(this._image, 0, 0, px, px * 2);
		const colour = g.getImageData(0, 0, px, px).data, opacity = g.getImageData(0, px, px, px).data;
		for (let k = 0; k < colour.length; k += 4) colour[k + 3] = opacity[k];
		const texture = BABYLON.RawTexture.CreateRGBATexture(new Uint8Array(colour.buffer), px, px, scene, true, false, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
		texture.name = 'folhas'; texture.hasAlpha = true;
		texture.wrapU = texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
		canvas.width = canvas.height = 0; this._image = null;
		return (this._texture = texture);
	},
};
