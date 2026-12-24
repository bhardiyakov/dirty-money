// ============================================================================
// SunFade: what the sun of Rio does to paint. The palettes of the game were chosen by name ("a yellow house", "a green awning") and came
// out as pure as in a paint catalogue. In 108 street photographs of the city, taken by day, the walls have a median OKLab chroma of
// 0.021, one pixel in ten passes 0.055 and only two in a hundred pass 0.09. Each colour keeps its hue and its lightness here, and the
// part of its chroma above FROM counts less than half: a cream or a grey stays as it was, a pure yellow becomes a washed ochre.
//   rgb([r, g, b], keep) → [r, g, b]        hex('#rrggbb', keep) → [r, g, b]        (0..1; keep = how much of the excess stays)
// ============================================================================

const SunFade = {
	FROM: 0.03,
	KEEP: 0.45,
	SIGN: 0.66,                                                              // (shop signs, awnings, advertisements: plastic, repainted more often)

	hex(text, keep = this.KEEP) {
		const n = parseInt(text.slice(1), 16);
		return this.rgb([(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], keep);
	},

	rgb(colour, keep = this.KEEP) {
		const [L, a, b] = this._toLab(colour), chroma = Math.hypot(a, b);
		if (chroma <= this.FROM) return colour.slice(0, 3);
		const k = (this.FROM + (chroma - this.FROM) * keep) / chroma;
		return this._toRgb([L, a * k, b * k]);
	},

	_toLab(colour) {
		const [r, g, b] = colour.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
		const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
		const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
		const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
		return [
			0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
			1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
			0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
		];
	},

	_toRgb([L, a, b]) {
		const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
		const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
		const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
		const linear = [
			4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
			-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
			-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
		];
		return linear.map((v) => Math.max(0, Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
	},
};
