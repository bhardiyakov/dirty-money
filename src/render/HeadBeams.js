// ============================================================================
// HeadBeams — o FEIXE DOS FARÓIS em 3D de verdade. Antes o farol era um brilho achatado (quad) mais uma poça no chão, herança do jogo
// 2,5D: de qualquer ângulo parecia um adesivo. Agora cada farol aceso é um CONE de luz volumétrico no espaço — a ponta na lâmpada,
// abrindo e descendo de leve à frente do carro (olhando de lado se vê o cone inteiro; de frente, o miolo brilha e as bordas somem):
//   • uma malha só (cone unitário na direção +Z, vértice na origem), 1 draw call, com thin instances (matriz + intensidade por farol);
//   • shader aditivo: alfa = queda ao longo do comprimento × "fresnel" (o centro do feixe, visto de lado, brilha mais que a borda) ×
//     um leve ruído de poeira no ar; o chão encosta no cone e o corta naturalmente; testa a profundidade (prédio e carro na frente
//     escondem o feixe) mas não grava.
// CarLights liga um feixe por farol aceso (begin → add… → end a cada quadro).
// ============================================================================
class HeadBeams {
	static register() {
		if (BABYLON.Effect.ShadersStore.headBeamVertexShader) return;
		BABYLON.Effect.ShadersStore.headBeamVertexShader = `
			precision highp float;
			attribute vec3 position;
			attribute vec3 normal;
			attribute vec2 uv;
			attribute vec4 icolor;
			attribute vec4 world0; attribute vec4 world1; attribute vec4 world2; attribute vec4 world3;
			uniform mat4 viewProjection;
			varying vec3 vN; varying vec3 vW; varying vec2 vUV; varying vec4 vC; varying float vG;
			void main(void) {
				mat4 w = mat4(world0, world1, world2, world3);
				vec4 wp = w * vec4(position, 1.0);
				vW = wp.xyz; vUV = uv; vC = icolor;
				vG = world3.y - world0.w + world1.w * uv.y;            // (o chão debaixo do feixe: a altura da lâmpada e o quanto a rua sobe até a ponta, nos cantos livres da matriz)
				wp.w = 1.0;
				vN = normalize((w * vec4(normal, 0.0)).xyz);
				gl_Position = viewProjection * wp;
			}`;
		BABYLON.Effect.ShadersStore.headBeamFragmentShader = `
			precision highp float;
			varying vec3 vN; varying vec3 vW; varying vec2 vUV; varying vec4 vC; varying float vG;
			uniform vec3 cameraPosition;
			uniform float level;
			float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
			void main(void) {
				if (vC.a <= 0.004) discard;
				float t = vUV.y;
				vec3 V = normalize(cameraPosition - vW);
				float e = abs(dot(normalize(vN), V));
				e = pow(e, 1.35);
				float fall = pow(1.0 - t, 1.55) * smoothstep(0.0, 0.07, t);
				float dust = 0.9 + 0.1 * h(floor(vW.xz * 6.0) + floor(vW.y * 6.0));
				float a = fall * e * dust * vC.a * level * smoothstep(-0.02, 0.55, vW.y - vG) * smoothstep(1.0, 5.0, length(cameraPosition - vW));      // (some ao tocar o chão: sem o corte reto do cone no asfalto)
				gl_FragColor = vec4(vC.rgb * a, a);
			}`;
	}

	constructor(scene, capacity = 96) {
		HeadBeams.register();
		this.cap = capacity; this.n = 0;
		this.mats = new Float32Array(capacity * 16);
		this.cols = new Float32Array(capacity * 4);
		const mesh = this.mesh = new BABYLON.Mesh('headBeams', scene);
		const S = 14, pos = [], nor = [], uv = [], idx = [];
		for (const z of [0, 1]) for (let i = 0; i < S; i++) {
			const a = (i / S) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = z ? 1 : 0.03;
			pos.push(c * r, s * r, z); nor.push(c, s, 0); uv.push(i / S, z);
		}
		for (let i = 0; i < S; i++) { const j = (i + 1) % S; idx.push(i, j, S + i, j, S + j, S + i); }
		const vd = new BABYLON.VertexData(); vd.positions = pos; vd.normals = nor; vd.uvs = uv; vd.indices = idx; vd.applyToMesh(mesh);
		const m = new BABYLON.ShaderMaterial('headBeamMat', scene, { vertex: 'headBeam', fragment: 'headBeam' }, {
			attributes: ['position', 'normal', 'uv', 'icolor'],
			uniforms: ['viewProjection', 'cameraPosition', 'level'],
			needAlphaBlending: true,
		});
		m.alphaMode = BABYLON.Engine.ALPHA_ONEONE;                          // (aditivo: cor × alfa já multiplicados no shader)
		m.backFaceCulling = false; m.disableDepthWrite = true; m.setFloat('level', 1);
		this.material = m; mesh.material = m;
		mesh.renderingGroupId = 1; mesh.alphaIndex = GlowBatch.UNDER - 0.1;
		mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true;
		mesh.thinInstanceSetBuffer('matrix', this.mats, 16, false);
		mesh.thinInstanceSetBuffer('icolor', this.cols, 4, false);
		mesh.thinInstanceCount = 0; mesh.isVisible = false;
	}

	begin() { this.n = 0; }

	// Um feixe: vértice em (x, y, z), eixo (dx, dy, dz) (unitário), comprimento len, raio no fim rad, cor + intensidade (a); h = altura
	// da lâmpada acima da rua e rise = quanto a rua sobe até a ponta do feixe.
	add(x, y, z, dx, dy, dz, len, rad, r, g, b, a, h = 0.7, rise = 0) {
		if (this.n >= this.cap) return;
		// base: eixo Z = direção; X = normalize(up × dir); Y = dir × X
		let ux = dz, uz = -dx; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;      // (up × dir, com up = (0,1,0): (dz, 0, -dx))
		const vx = dy * uz, vy = dz * ux - dx * uz, vz = -dy * ux;                           // (dir × X)
		const M = this.mats, o = this.n * 16;
		M[o] = ux * rad; M[o + 1] = 0; M[o + 2] = uz * rad; M[o + 3] = h;
		M[o + 4] = vx * rad; M[o + 5] = vy * rad; M[o + 6] = vz * rad; M[o + 7] = rise;
		M[o + 8] = dx * len; M[o + 9] = dy * len; M[o + 10] = dz * len; M[o + 11] = 0;
		M[o + 12] = x; M[o + 13] = y; M[o + 14] = z; M[o + 15] = 1;
		const c = this.n * 4; this.cols[c] = r; this.cols[c + 1] = g; this.cols[c + 2] = b; this.cols[c + 3] = a;
		this.n++;
	}

	end() {
		const m = this.mesh;
		if (m.thinInstanceCount !== this.n) m.thinInstanceCount = this.n;
		const vis = this.n > 0; if (m.isVisible !== vis) m.isVisible = vis;
		if (vis) { m.thinInstanceBufferUpdated('matrix'); m.thinInstanceBufferUpdated('icolor'); }
	}
	setLevel(v) { this.material.setFloat('level', v); }
}
