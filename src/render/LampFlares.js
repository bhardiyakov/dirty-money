// ============================================================================
// LampFlares — o CLARÃO DAS LÂMPADAS dos veículos (farol, lanterna, freio, seta, ré, giroflex) como uma lente de câmera o vê: um miolo
// quase branco, um halo macio na cor da lâmpada, raios finos e um risco na horizontal quando ela aponta para o olho. Uma malha e UM
// desenho para todas as lâmpadas da rua: cada uma é uma instância de um quad, e a placa faz o resto no vértice — vira para a câmera,
// abre e clareia pelo ângulo da lente (de lado quase some, de costas nem é desenhado) e não deixa a lâmpada distante ficar menor que
// um ponto na tela (o trânsito lá longe vira um rio de pontos de luz). Sem textura, sem luz de verdade, sem custo por carro na CPU
// além de escrever 16 números.
//   begin(wet) → add(...) por lâmpada acesa → end()
// Os 16 números vão no lugar da matriz da instância: world0 = posição + tamanho, world1 = direção + força, world2 = cor + raios.
// ============================================================================
class LampFlares {
	static register() {
		const S = BABYLON.Effect.ShadersStore;
		if (S.lampFlareVertexShader) return;
		S.lampFlareVertexShader = `
			precision highp float;
			attribute vec3 position;
			attribute vec4 world0; attribute vec4 world1; attribute vec4 world2; attribute vec4 world3;
			uniform mat4 view;
			uniform mat4 projection;
			uniform vec2 air;                // chuva (0..1), menor raio por metro de distância
			varying vec2 vQ;
			varying vec4 vC;
			varying float vR;
			void main(void) {
				vec3 toE = -(view[3].xyz * mat3(view)) - world0.xyz;                  // (o olho, tirado da própria matriz da câmera)
				float dist = max(length(toE), 0.01);
				vec3 E = toE / dist;
				float f = world3.x > 0.5 ? 1.0 : clamp((dot(world1.xyz, E) + 0.12) / 1.12, 0.0, 1.0);      // (giroflex: brilha para todo lado)
				float beam = f * f; beam *= beam; beam *= beam;                     // (o facho: só bem de frente)
				float a = world1.w * smoothstep(0.02, 0.4, f) * (0.55 + 0.45 * f) * (1.0 - smoothstep(210.0, 260.0, dist));
				float s = world0.w * (0.75 + 0.25 * f + beam * world2.w) * (1.0 + 0.3 * air.x);
				float m = dist * air.y;                                             // (de longe: um ponto que não some)
				a *= mix(1.0, 0.72, clamp(m / max(s, 0.001) - 0.6, 0.0, 1.0));
				s = max(s, m);
				vQ = position.xy; vR = beam * world2.w * (1.0 - smoothstep(70.0, 130.0, dist));
				vC = vec4(world2.rgb, a);
				if (a < 0.01) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
				vec4 p = view * vec4(world0.xyz + E * min(0.6, dist * 0.5), 1.0);     // (puxado para o olho: a lente fica por baixo e a lataria não corta o halo)
				p.xy += position.xy * s;
				gl_Position = projection * p;
			}`;
		S.lampFlareFragmentShader = `
			precision highp float;
			varying vec2 vQ;
			varying vec4 vC;
			varying float vR;
			void main(void) {
				float r2 = dot(vQ, vQ);
				float win = max(1.0 - r2, 0.0); win *= win;                            // (chega a zero na borda do quad: sem contorno)
				float core = exp(-r2 * 70.0);
				float halo = 0.05 / (r2 * 6.0 + 0.09);
				vec2 q = abs(vQ), d = abs(vec2(vQ.x + vQ.y, vQ.x - vQ.y)) * 0.7071;
				float ray = exp(-q.y * 60.0) * exp(-q.x * 2.6) + 0.45 * exp(-q.x * 70.0) * exp(-q.y * 5.0)
					+ 0.3 * (exp(-d.x * 70.0) * exp(-d.y * 6.0) + exp(-d.y * 70.0) * exp(-d.x * 6.0));
				float a = (core + halo * 0.6 + ray * min(vR, 1.0) * 0.55) * win * vC.a;
				gl_FragColor = vec4(mix(vC.rgb, vec3(1.0), core * (0.2 + 0.55 * vC.g)) * a, a);
			}`;
	}

	constructor(scene, capacity = 384) {
		LampFlares.register();
		this.n = 0;
		const mesh = this.mesh = new BABYLON.Mesh('lampFlares', scene), vd = new BABYLON.VertexData();
		vd.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]; vd.indices = [0, 1, 2, 0, 2, 3];
		vd.applyToMesh(mesh);
		const m = this.material = new BABYLON.ShaderMaterial('lampFlareMat', scene, { vertex: 'lampFlare', fragment: 'lampFlare' }, {
			attributes: ['position'], uniforms: ['view', 'projection', 'air'], needAlphaBlending: true,
		});
		m.alphaMode = BABYLON.Engine.ALPHA_ONEONE;
		m.backFaceCulling = false; m.disableDepthWrite = true;
		this._air = new BABYLON.Vector2(0, 0.0032);
		mesh.material = m;
		// (antes dos personagens 2,5D, como toda luz do mundo: GlowBatch.UNDER)
		mesh.renderingGroupId = 1; mesh.alphaIndex = GlowBatch.UNDER;
		mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.doNotSyncBoundingInfo = true;
		this._grow(capacity);
		mesh.thinInstanceCount = 0; mesh.isVisible = false;
	}

	_grow(cap) {
		const d = new Float32Array(cap * 16);
		if (this.data) d.set(this.data);
		this.data = d; this.cap = cap;
		this.mesh.thinInstanceSetBuffer('matrix', d, 16, false);
	}

	begin(wet = 0) { this.n = 0; this._air.x = wet; }

	// Lâmpada em (x, y, z) apontada para (dx, dy, dz) (unitário), raio do halo `size` (m), cor, força `a`, raios `ray` (0 = só o halo;
	// 1 = farol) e all = brilha para todos os lados (giroflex).
	add(x, y, z, dx, dy, dz, size, r, g, b, a, ray = 0, all = false) {
		if (a <= 0.01) return;
		if (this.n >= this.cap) this._grow(this.cap * 2);
		const D = this.data, o = this.n++ * 16;
		D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = size;
		D[o + 4] = dx; D[o + 5] = dy; D[o + 6] = dz; D[o + 7] = a;
		D[o + 8] = r; D[o + 9] = g; D[o + 10] = b; D[o + 11] = ray;
		D[o + 12] = all ? 1 : 0; D[o + 13] = 0; D[o + 14] = 0; D[o + 15] = 1;
	}

	end() {
		const m = this.mesh, on = this.n > 0;
		if (m.thinInstanceCount !== this.n) m.thinInstanceCount = this.n;
		if (m.isVisible !== on) m.isVisible = on;
		if (!on) return;
		this.material.setVector2('air', this._air);
		m.thinInstanceBufferUpdated('matrix');
	}
}
