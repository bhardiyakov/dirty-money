// ============================================================================
// GfxBackend: qual API gráfica o jogo usa, e tudo o que difere entre as duas.
//
//   webgl2   o padrão: BABYLON.Engine
//   webgpu   `?gpu=webgpu` (ou Store 'gfxApi'): BABYLON.WebGPUEngine. Sem adaptador, ou se a placa recusar, o jogo abre em WebGL2
//
// O Babylon 6.40 só traz o StandardMaterial em GLSL: no WebGPU os shaders do jogo passam pelo conversor dele (glslang + twgsl, em
// vendor/webgpu, 2,7 MB, baixados só neste caminho). `adaptGlsl` escreve o GLSL do jogo do jeito que o conversor aceita, na entrada do
// ShadersStore: nenhum shader tem duas versões à mão. A passada final já é WGSL nativo (FilmPost.WGSL).
//
// Quem precisa de uma chamada que o Babylon não oferece (pedaço de textura) pede aqui, e não ao `engine._gl`.
// ============================================================================

type GfxApi = 'webgl2' | 'webgpu';
type ByteTexels = Uint8Array | Uint8ClampedArray;

// O pedaço interno do WebGPUEngine que o envio parcial usa (não está nos tipos públicos do 6.40).
interface WebGpuInternals {
    _device: GPUDeviceLike;
    _webGLVersion: number;
    _textureHelper: { generateMipmaps(texture: object, format: string, levels: number, layer: number, encoder: object): void };
    _generateMipmaps(texture: ArrayTextureLike, encoder?: object): void;
}
interface ArrayTextureLike {
    is2DArray: boolean; width: number; height: number; depth: number;
    _hardwareTexture: { format: string } | null;
}
interface GPUDeviceLike {
    queue: { writeTexture(dst: object, data: ByteTexels, layout: object, size: object): void };
    createShaderModule(descriptor: { code: string }): unknown;
}
interface GpuAdapterLike {
    features: { has(name: string): boolean };
}
interface GpuTextureHolder {
    underlyingResource: object;
}

// (float32-filterable: as partículas na placa leem uma textura float com filtro)
const OPTIONAL_FEATURES = ['float32-filterable', 'depth32float-stencil8', 'texture-compression-bc', 'texture-compression-astc', 'texture-compression-etc2', 'timestamp-query'] as const;

const GfxBackend = {
    api: 'webgl2' as GfxApi,
    reason: '',                                     // por que não é WebGPU (diagnóstico)
    PATH: './vendor/webgpu/',
    FAILED: 'gfxWebgpuFalhou',                      // sessionStorage: a placa recusou nesta sessão, não tenta de novo
    _engine: null as BABYLON.WebGPUEngine | null,

    get webgpu(): boolean { return this.api === 'webgpu'; },

    wanted(): GfxApi {
        const m = typeof location !== 'undefined' ? /[?&]gpu=(webgpu|webgl2?)\b/.exec(location.search) : null;
        if (m) return m[1] === 'webgpu' ? 'webgpu' : 'webgl2';
        try { return localStorage.getItem('gfxApi') === 'webgpu' ? 'webgpu' : 'webgl2'; } catch { return 'webgl2'; }
    },

    // Antes do primeiro material (main.js). O adaptador é pedido ANTES de tocar no canvas: um canvas com contexto WebGPU não volta a
    // aceitar WebGL2, então a recusa tardia recarrega a página já no caminho antigo.
    async prepare(canvas: HTMLCanvasElement): Promise<GfxApi> {
        if (this.wanted() !== 'webgpu') return this.api;
        const gpu = (navigator as Navigator & { gpu?: { requestAdapter(o: object): Promise<GpuAdapterLike | null> } }).gpu;
        if (sessionStorage.getItem(this.FAILED)) this.reason = 'a placa recusou o WebGPU nesta sessão';
        else if (!gpu) this.reason = 'navegador sem WebGPU';
        const adapter = this.reason ? null : await gpu?.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter && !this.reason) this.reason = 'sem adaptador WebGPU';
        if (this.reason || !adapter) { console.warn(`[GPU] ${this.reason}: seguindo em WebGL2`); return this.api; }
        this._adapterInfo();
        try {
            const requiredFeatures = OPTIONAL_FEATURES.filter((name) => adapter.features.has(name)) as GPUFeatureName[];
            const engine = new BABYLON.WebGPUEngine(canvas, { antialias: false, adaptToDeviceRatio: false, powerPreference: 'high-performance',
                deviceDescriptor: { requiredFeatures } });
            const P = this.PATH;
            await engine.initAsync({ jsPath: P + 'glslang.js', wasmPath: P + 'glslang.wasm' }, { jsPath: P + 'twgsl.js', wasmPath: P + 'twgsl.wasm' });
            this._engine = engine;
            this.api = 'webgpu';
            // O WebGPU se apresenta como versão 1 e tudo o que o jogo só faz a partir do WebGL2 (terreno de foto, mar, MSAA, mips) ficava de fora.
            (engine as unknown as WebGpuInternals)._webGLVersion = 2;
            this._adaptStores();
            this._relaxDerivatives((engine as unknown as WebGpuInternals)._device);
            this._healContexts(engine);
            this._fillMissingTextures(engine);
            this._mipAllLayers(engine as unknown as WebGpuInternals);
            // Material congelado não reenvia as luzes, e no 6.40 cada desenho do WebGPU tem o seu grupo de ligação: ficaria sem elas.
            BABYLON.Material.prototype.freeze = function (): void { /* sem efeito no WebGPU */ };
            console.log('[GPU] WebGPU');
        } catch (e) {
            console.error('[GPU] o WebGPU falhou ao iniciar: recarregando em WebGL2', e);
            sessionStorage.setItem(this.FAILED, '1');
            location.reload();
        }
        return this.api;
    },

    // O motor já criado por `prepare`, ou null (GameEngine cria o WebGL2).
    engine(): BABYLON.WebGPUEngine | null { return this._engine; },

    // Escreve um retângulo de uma textura de bytes sem mandar o resto. false = quem chamou usa o caminho WebGL dele.
    uploadRect(texture: BABYLON.BaseTexture, x: number, y: number, w: number, h: number, bytesPerTexel: number, data: ByteTexels): boolean {
        const engine = this._engine, holder = texture.getInternalTexture()?._hardwareTexture as unknown as GpuTextureHolder | null | undefined;
        if (!engine) return false;
        if (!holder) return true;
        const queue = (engine as unknown as WebGpuInternals)._device.queue;
        queue.writeTexture({ texture: holder.underlyingResource, origin: { x, y } }, data, { bytesPerRow: w * bytesPerTexel, rowsPerImage: h },
            { width: w, height: h });
        return true;
    },

    // Inteiro sem normalizar lido como float no shader: o WebGL converte, o WebGPU não aceita. Aqui ele já sobe como float.
    vertexData<T extends ArrayLike<number>>(data: T, normalized: boolean | undefined): T | Float32Array {
        return this.webgpu && !normalized && !(data instanceof Float32Array) ? Float32Array.from(data) : data;
    },

    // Formatos que só o WebGL tem: luminância vira canal vermelho, luminância + alfa vira dois canais.
    format(format: number): number {
        if (!this.webgpu) return format;
        const K = BABYLON.Constants;
        if (format === K.TEXTUREFORMAT_LUMINANCE) return K.TEXTUREFORMAT_R;
        return format === K.TEXTUREFORMAT_LUMINANCE_ALPHA ? K.TEXTUREFORMAT_RG : format;
    },

    // GLSL do jogo → o que o glslang aceita: um uniform por declaração (senão ele não vai para o UBO), um por linha, nenhum nome
    // reservado do WGSL e ponto sempre de 1 pixel (o WebGPU não tem ponto maior: as luzes da cidade ao longe ficam mais finas).
    adaptGlsl(code: string): string {
        return code
            .replace(/\buniform\s+((?:(?:highp|mediump|lowp)\s+)?\w+)\s+([^;]*,[^;]*);/g,
                (_all: string, type: string, names: string) => names.split(',').map((n) => `uniform ${type} ${n.trim()};`).join('\n'))
            .replace(/;[ \t]*uniform\b/g, ';\nuniform')
            .replace(/\bref\b/g, 'ref_')
            .replace(/\bgl_PointSize\s*=[^;]*;/g, 'gl_PointSize = 1.0;')
            .replace(/\bgl_PointCoord\b/g, 'vec2(0.5)');
    },

    // Vale para o que já foi registrado e para o que ainda vai ser.
    _adaptStores(): void {
        const adapt = (store: { [key: string]: string }): { [key: string]: string } => {
            for (const k of Object.keys(store)) store[k] = this.adaptGlsl(store[k]);
            return new Proxy(store, { set: (t, k: string, v: string) => { t[k] = this.adaptGlsl(v); return true; } });
        };
        BABYLON.Effect.ShadersStore = adapt(BABYLON.Effect.ShadersStore);
        BABYLON.Effect.IncludesShadersStore = adapt(BABYLON.Effect.IncludesShadersStore);
    },

    // O WGSL exige que `textureSample` rode em todos os pixels. Os shaders do jogo leem textura dentro de desvios que o WebGL aceita
    // (a derivada na borda do desvio é indefinida, e ali a textura é lisa ou sem mipmap): vale a mesma tolerância aqui.
    _relaxDerivatives(device: GPUDeviceLike): void {
        const create = device.createShaderModule.bind(device);
        device.createShaderModule = (d) => {
            const relaxed = /textureSample/.test(d.code) && !/^\s*diagnostic\(/.test(d.code);
            return create(relaxed ? { ...d, code: 'diagnostic(off, derivative_uniformity);\n' + d.code } : d);
        };
    },

    // Malha que troca de material perde o contexto do desenho (SubMesh.setEffect(null)) e o mapa de sombra do 6.40 a desenha sem criar
    // outro: o motor lança e o quadro inteiro se perde. Aqui o contexto que falta nasce na hora.
    _healContexts(engine: BABYLON.WebGPUEngine): void {
        const enable = engine.enableEffect.bind(engine);
        engine.enableEffect = (effect) => {
            if (effect && BABYLON.DrawWrapper.IsWrapper(effect) && effect.effect) {
                if (!effect.materialContext) effect.materialContext = engine.createMaterialContext();
                if (!effect.drawContext) effect.drawContext = engine.createDrawContext();
            }
            enable(effect);
        };
    },

    // O 6.40 gera os mips só da primeira camada de uma pilha de texturas: as outras ficavam pretas de longe (o terreno de foto).
    _mipAllLayers(engine: WebGpuInternals): void {
        const first = engine._generateMipmaps.bind(engine);
        engine._generateMipmaps = (texture, encoder) => {
            first(texture, encoder);
            const hardware = texture._hardwareTexture;
            if (!texture.is2DArray || !hardware || !encoder) return;
            const levels = Math.floor(Math.log2(Math.max(texture.width, texture.height))) + 1;
            for (let layer = 1; layer < texture.depth; layer++) engine._textureHelper.generateMipmaps(hardware, hardware.format, levels, layer, encoder);
        };
    },

    // O WebGL desenha com textura que ainda não chegou (sai preta), o WebGPU recusa o quadro. A que falta vira a textura vazia do motor.
    // Fica no protótipo do mapa de texturas do material: só quem não achou a sua passa por aqui.
    _fillMissingTextures(engine: BABYLON.WebGPUEngine): void {
        const texture = engine.emptyTexture;
        // (a entrada nasce no próprio objeto: o motor a altera depois, quando a textura de verdade chega)
        const filled = (make: () => object): object => Object.create(new Proxy({}, {
            get: (_target, key, self: object) => {
                if (typeof key !== 'string') return undefined;
                const value = make();
                Object.defineProperty(self, key, { value, writable: true, enumerable: true, configurable: true });
                return value;
            },
        }));
        const create = engine.createMaterialContext.bind(engine);
        engine.createMaterialContext = () => {
            const context = create() as unknown as { textures: object; samplers: object; reset(): void }, reset = context.reset.bind(context);
            const fill = (): void => {
                context.textures = filled(() => ({ texture, isFloatOrDepthTexture: false, isExternalTexture: false }));
                context.samplers = filled(() => ({ sampler: texture, hashCode: 0 }));
            };
            context.reset = () => { reset(); fill(); };
            fill();
            return context as unknown as ReturnType<typeof create>;
        };
    },

    // O 6.40 pede `requestAdapterInfo()`, que saiu do padrão: hoje a informação é o campo `info`.
    _adapterInfo(): void {
        const proto = (window as Window & { GPUAdapter?: { prototype: { requestAdapterInfo?: () => Promise<unknown>; info?: unknown } } }).GPUAdapter?.prototype;
        if (proto && !proto.requestAdapterInfo) proto.requestAdapterInfo = async function (this: { info?: unknown }) { return this.info; };
    },
};
