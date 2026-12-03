// Globais do jogo (scripts JS carregados pelo index.html) que o mar 3D lê. Só o que é usado aqui, com o mínimo de tipo.

declare const Config: {
    world: { minX: number; maxX: number; minZ: number; maxZ: number; cell: number };
    sea3d?: { on?: boolean; hullBlock?: number };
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

declare const Lagoa: { built: boolean; water(x: number, z: number, margin?: number): boolean } | undefined;
declare const Smooth: { on: boolean } | undefined;
declare const Interiors: { active: unknown } | undefined;
