// ============================================================================
// SunShadow: a janela do mapa de sombra do sol (um ShadowGenerator só, sem cascatas).
//
//   janela   quadrado de 2 × half metros no espaço da LUZ, em volta do foco: ~80 m na rua, crescendo com a altura do olho na vista aérea
//   fundo    perto e longe saem da altura do sol e da torre mais alta: antes eram fixos (160 m) e o topo das torres e o chão do fim de
//            tarde ficavam de fora, com o corte reto atravessando as quadras
//   passo    o centro anda de texel em texel no espaço da luz, e o tamanho muda em degraus: as bordas não tremem quando a câmera anda
//   fim      nos últimos 20% do alcance a sombra se dissolve na luz do céu (frustumEdgeFalloff do Babylon: círculo, vale em GLSL e WGSL)
//   quem     só projeta quem toca o prisma da janela visto da luz; parado o quadro, o mapa não é refeito
//   nudge    a wall almost parallel to the light crosses many metres of depth inside one texel of the map and shaded itself in a pattern
//            of scales. Every receiver now asks the map from a point NUDGE texels in front of its own surface (install)
// ============================================================================

interface SunShadowConfig {
    half: { [mapSize: number]: number };    // meia janela (m) na rua, por resolução do mapa
    airGain: number;                        // m de meia janela a mais por m de altura do olho
    airMax: number;                         // teto da meia janela (m)
    fade: number;                           // parte final do alcance em que a sombra some (0,2 = últimos 20%)
    maxTop: number;                         // topo mais alto que projeta sombra, do chão do foco (m)
    relief: number;                         // desnível do chão dentro da janela (m)
    small: number;                          // coisa miúda (raio < 4 m) só projeta nesta parte da janela
    turn: number;                           // quanto o sol anda antes de a sombra girar (graus)
    still: number;                          // quadros que um mapa parado vale
    darkness: number;                       // luz do sol que sobra na sombra (0 = preta)
}

const SunShadow = {
    NUDGE: 1.7,                                                                 // (texels: the radius of the softest filter plus a margin)

    // direção da luz (para onde ela vai) e os dois eixos do mapa: os mesmos do LookAtLH do Babylon, com o Y do mundo para cima
    dir: new BABYLON.Vector3(0, -1, 0),
    _right: new BABYLON.Vector3(1, 0, 0),
    _up: new BABYLON.Vector3(0, 0, 1),
    _center: new BABYLON.Vector3(0, 0, 0),
    half: 0,
    near: 0,
    far: 0,
    _focus: new BABYLON.Vector3(0, 0, 0),
    _sum: NaN,
    _still: { at: new BABYLON.Vector3(0, 0, 0), sum: NaN, age: 0 },

    // A direção da sombra só troca quando o sol andou `turn` graus: girar o mapa um fio por quadro faria todas as bordas tremerem.
    aim(sun: BABYLON.Vector3): BABYLON.Vector3 {
        const c = Math.cos(Config.light.shadow.turn * Math.PI / 180);
        return BABYLON.Vector3.Dot(sun, this.dir) < c || this.half === 0 ? this.dir.copyFrom(sun).normalize() : this.dir;
    },

    // Meia janela em degraus de 25%, com folga na volta para não ficar trocando. reach = o chão que a câmera pede (m).
    _size(mapSize: number, reach: number, eyeHeight: number): number {
        const S = Config.light.shadow, base = Math.max(30, Math.min(reach, S.half[mapSize] || S.half[1024]));
        const want = Math.max(base, Math.min(S.airMax, base + Math.max(0, eyeHeight - 12) * S.airGain));
        const next = base * Math.pow(1.25, Math.ceil(Math.log(want / base) / Math.log(1.25)));
        return this.half < want || this.half > next * 1.3 ? next : this.half;
    },

    // Centra a luz no foco e calibra projeção, bias e fim da sombra. Chamado só no quadro em que o mapa pode ser refeito.
    fit(sun: BABYLON.DirectionalLight, sg: BABYLON.ShadowGenerator, focus: BABYLON.Vector3, reach: number, cam: BABYLON.Camera | null): void {
        const S = Config.light.shadow, R = this._right, U = this._up, D = this.dir, F = this._focus.copyFrom(focus);
        const eye = cam ? cam.globalPosition.y - focus.y : 0;
        const half = this.half = this._size(sg.mapSize, reach, eye), texel = 2 * half / sg.mapSize;
        if (cam && eye > 12) {                                                  // do alto, o chão que se vê está à frente: a janela vai junto
            const v = cam.getForwardRay(1).direction, l = Math.hypot(v.x, v.z), k = Math.min(1, (eye - 12) / 40) * half * 0.5;
            if (l > 0.01) { F.x += v.x / l * k; F.z += v.z / l * k; }
        }
        R.set(D.z, 0, -D.x).normalize();                                        // Y do mundo × direção
        BABYLON.Vector3.CrossToRef(D, R, U);
        const snap = (axis: BABYLON.Vector3, unit: number): number => Math.round(BABYLON.Vector3.Dot(F, axis) / unit) * unit;
        const x = snap(R, texel), y = snap(U, texel), z = snap(D, 1), C = this._center;
        C.set(R.x * x + U.x * y + D.x * z, R.y * x + U.y * y + D.y * z, R.z * x + U.z * y + D.z * z);

        // o chão plano sobe e desce half ÷ tan(altura do sol) ao longo da luz, e o topo mais alto fica maxTop ÷ sen antes dele
        const sin = Math.max(0.3, -D.y), slope = half * Math.sqrt(1 - Math.min(1, sin * sin)) / sin;
        const near = this.near = slope + S.maxTop / sin, far = this.far = slope + S.relief / sin, range = near + far;
        sun.direction.copyFrom(D);
        sun.position.set(C.x - D.x * near, C.y - D.y * near, C.z - D.z * near);
        if (sun.shadowFrustumSize !== half * 2 || sun.shadowMaxZ !== range) {
            sun.shadowFrustumSize = half * 2; sun.shadowMinZ = 0; sun.shadowMaxZ = range;
            sg.bias = (0.1 + 0.5 * texel) / range;                              // (m ÷ profundidade: a mesma folga em qualquer janela)
            sg.normalBias = Math.max(0.02, 0.5 * texel);
            sg.frustumEdgeFalloff = 1 - (1 - S.fade) * (1 - S.fade);            // (o Babylon mede a distância ao quadrado)
        }
    },

    // A esfera toca o prisma da sombra? pad = folga (m) para a lista de estáticos, guardada entre quadros.
    covers(s: BABYLON.BoundingSphere, pad: number): boolean {
        const c = s.centerWorld, r = s.radiusWorld, C = this._center, R = this._right, U = this._up, D = this.dir;
        const x = c.x - C.x, y = c.y - C.y, z = c.z - C.z, lim = this.half * (r < 4 ? Config.light.shadow.small : 1) + r + pad;
        if (Math.abs(x * R.x + z * R.z) > lim || Math.abs(x * U.x + y * U.y + z * U.z) > lim) return false;
        const depth = x * D.x + y * D.y + z * D.z;
        return depth > -this.near - r - pad && depth < this.far + r + pad;
    },

    // Nada mudou desde o último mapa (janela, sol, lista de projetores e a pose dos que se mexem)? Então ele ainda vale. A cada `still`
    // quadros é refeito de qualquer jeito: o que muda sem mexer na matriz (malha trocada, obra que some) não fica velho no chão.
    unchanged(casters: number, fixed: readonly BABYLON.AbstractMesh[], moving: readonly BABYLON.AbstractMesh[]): boolean {
        const L = this._still, C = this._center, D = this.dir;
        let sum = this.half * 13 + D.y * 977 + casters * 3;
        for (const m of fixed) if (m.isEnabled()) sum += m.uniqueId % 997;
        for (const m of moving) {
            if (!m.isEnabled() || !this.covers(m.getBoundingInfo().boundingSphere, 0)) continue;
            const w = m.getWorldMatrix().m;
            sum += w[12] * 1.31 + w[13] * 2.17 + w[14] * 3.73 + w[0] * 5.11 + w[2] * 7.93 + w[5] * 9.7;
        }
        this._sum = sum;
        return L.at.equals(C) && Math.abs(L.sum - sum) < 1e-3 && ++L.age < Config.light.shadow.still;
    },
    // O mapa foi desenhado de verdade (getCustomRenderList): só agora o estado dele passa a valer.
    drawn(): void {
        const L = this._still;
        L.at.copyFrom(this._center); L.sum = this._sum; L.age = 0;
    },

    // The shared vertex code of every material that receives shadows: the point is moved along its normal, more when the light grazes the
    // surface and nothing when it falls straight on it. The texel in metres comes from the light matrix itself (its first row measures
    // 1 / half), so any window of the map gets the right step.
    install(): void {
        const I = BABYLON.Effect.IncludesShadersStore, plain = 'vPositionFromLight{X}=lightMatrix{X}*worldPos;';
        I.shadowsVertex = I.shadowsVertex.replace(plain, `
        #ifdef NORMAL
        {
            vec3 snNormal = normalize(vNormalW);
            float snAlong = dot(snNormal, normalize(light{X}.vLightData.xyz));
            float snTexel = 2.0 * light{X}.shadowsInfo.z / length(vec3(lightMatrix{X}[0][0], lightMatrix{X}[1][0], lightMatrix{X}[2][0]));
            float snStep = ${this.NUDGE.toFixed(2)} * snTexel * sqrt(max(0.0, 1.0 - snAlong * snAlong));
            vPositionFromLight{X} = lightMatrix{X} * (worldPos + vec4(snNormal * snStep, 0.0));
        }
        #else
        ${plain}
        #endif`);
    },
};

SunShadow.install();
