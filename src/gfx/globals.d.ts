// Globais do jogo (scripts JS do index.html) que a camada gráfica lê. Só o que é usado aqui, com o mínimo de tipo.

declare const Config: {
    perf: { surfaceLook?: boolean; phone?: boolean; photo?: boolean };
    light: { surface: SurfaceLookConfig; film: FilmConfig; photo: PhotoConfig; shadow: SunShadowConfig; air: AtmosphereConfig };
};

interface SurfaceLookConfig {
    on: boolean;
    sun: number;            // ganho do brilho do sol
    key: number;            // luz direta a mais no difuso (fração do brilho)
    sky: number;            // ganho do reflexo do céu
    wetDark: number;        // quanto a superfície encharcada escurece (0–1)
}

interface FilmConfig {
    exposureDay: number;
    exposureNight: number;
    shoulder: number;       // onde o alto começa a curvar (0–1)
    white: number;          // valor linear que vira branco puro
}

declare const SkyDome: { zen?: number[]; hor?: number[]; sunDir?: number[]; sunCol?: number[]; sunVis?: number } | undefined;
declare const Weather: { cur?: { k: number; gloom?: number } | null } | undefined;

declare const Interiors: { active: unknown } | undefined;

interface GfxGame {
    scene: BABYLON.Scene;
    gameEngine: { sun: BABYLON.DirectionalLight; sunDir: BABYLON.Vector3; shadowGenerator: BABYLON.ShadowGenerator };
}
