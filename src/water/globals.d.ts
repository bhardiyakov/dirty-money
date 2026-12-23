// Globais do jogo (scripts JS carregados pelo index.html) que o mar 3D lê. Só o que é usado aqui, com o mínimo de tipo.

declare const Config: {
    world: { minX: number; maxX: number; minZ: number; maxZ: number; cell: number };
    [key: string]: any;
};

declare const WorldMap: {
    dist: Float32Array | null;
    isSea: Uint8Array | null;
    index(x: number, z: number): number;
    waterDepth(x: number, z: number): number;
    inWorld(x: number, z: number): boolean;
    isLand(x: number, z: number): boolean;
};

declare const MapGeo: { onDock(x: number, z: number): boolean } | undefined;
declare const RoadPlan: { onBridge(x: number, z: number): boolean };
declare const Relief: { floor(x: number, z: number): number } | undefined;
declare const Waves: { t: number; M: number } | undefined;
declare const Water: {
    sky: number[];
    bed(material: BABYLON.StandardMaterial, bedTex: BABYLON.BaseTexture): BABYLON.StandardMaterial;
    surfGlsl(): string;
};
declare const GfxBackend: { format(format: number): number };
declare const NightLights: { off?: boolean; P?: BABYLON.Vector4; W: BABYLON.Vector4; tex: BABYLON.BaseTexture | null; _emptyTex(): BABYLON.BaseTexture } | undefined;

// Um boneco 3D na tela (Char3DActor): o nó raiz e se o pé dele está na água.
interface WaterBody3D {
    root: BABYLON.TransformNode;
    wet: boolean;
    shown: boolean;
}
declare const Char3D: { npcs?: Map<unknown, WaterBody3D> } | undefined;

interface Window {
    game?: {
        player: { char3d: WaterBody3D | null };
        boats?: { boats: { position: { x: number; z: number }; visual?: { body?: { root?: BABYLON.TransformNode } | null } | null }[] };
    };
}
declare const Interiors: { active: unknown } | undefined;
declare const Atmosphere: { sunDir: BABYLON.Vector4; sunColor: BABYLON.Vector4 };       // (src/gfx/Atmosphere.ts)
