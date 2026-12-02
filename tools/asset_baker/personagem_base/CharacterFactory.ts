import {
    AbstractMesh,
    AnimationGroup,
    AssetContainer,
    Color3,
    LoadAssetContainerAsync,
    Mesh,
    MeshBuilder,
    PBRMaterial,
    PhysicsAggregate,
    PhysicsShapeType,
    Scene,
    TransformNode,
    Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";

const CAPSULE_HEIGHT = 1.8;
const CAPSULE_RADIUS = 0.3;

export type MaterialRole =
    | "Skin"
    | "Hair"
    | "Eyes"
    | "Jacket"
    | "Vest"
    | "Shirt"
    | "Shorts"
    | "Boots"
    | "Leather"
    | "Backpack"
    | "Bedroll"
    | "Accent";

export type AnimationName = "Idle" | "Walk" | "Run";

export interface CharacterOptions {
    name: string;
    position: Vector3;
    colors?: Partial<Record<MaterialRole, string>>;
    showHair?: boolean;
    showBackpack?: boolean;
}

export class Character {
    private currentAnimation: AnimationGroup | null = null;

    constructor(
        public readonly capsule: Mesh,
        public readonly physics: PhysicsAggregate,
        private readonly facing: TransformNode,
        private readonly animations: Map<string, AnimationGroup>,
    ) {}

    play(name: AnimationName): void {
        const next = this.animations.get(name);
        if (!next || next === this.currentAnimation) {
            return;
        }
        this.currentAnimation?.stop();
        next.start(true, 1.0);
        this.currentAnimation = next;
    }

    move(direction: Vector3, speed: number): void {
        const body = this.physics.body;
        const current = body.getLinearVelocity();
        body.setLinearVelocity(new Vector3(direction.x * speed, current.y, direction.z * speed));
        if (direction.lengthSquared() > 0.0001) {
            this.facing.rotation.y = Math.atan2(direction.x, direction.z);
        }
    }
}

export class CharacterFactory {
    private container: AssetContainer | null = null;

    constructor(private readonly scene: Scene) {}

    async load(url: string): Promise<void> {
        this.container = await LoadAssetContainerAsync(url, this.scene);
    }

    create(options: CharacterOptions): Character {
        if (!this.container) {
            throw new Error("CharacterFactory.load() must run before create()");
        }

        const entries = this.container.instantiateModelsToScene(
            (sourceName) => `${options.name}_${sourceName}`,
            true,
            { doNotInstantiate: true },
        );

        const capsule = this.createCapsule(options);
        const facing = new TransformNode(`${options.name}_facing`, this.scene);
        facing.parent = capsule;
        facing.position = new Vector3(0, -CAPSULE_HEIGHT / 2, 0);
        const visualRoot = entries.rootNodes[0] as TransformNode;
        visualRoot.parent = facing;

        const meshes = visualRoot.getChildMeshes(false);
        this.applyColors(meshes, options.colors ?? {});
        this.setPartVisible(meshes, "Hair", options.showHair ?? true);
        this.setPartVisible(meshes, "Backpack", options.showBackpack ?? true);

        const physics = new PhysicsAggregate(
            capsule,
            PhysicsShapeType.CAPSULE,
            { mass: 70, friction: 0.6, restitution: 0 },
            this.scene,
        );
        physics.body.setMassProperties({ inertia: Vector3.Zero() });

        const animations = new Map<string, AnimationGroup>();
        for (const group of entries.animationGroups) {
            group.stop();
            const baseName = group.name.replace(`${options.name}_`, "");
            animations.set(baseName, group);
        }

        const character = new Character(capsule, physics, facing, animations);
        character.play("Idle");
        return character;
    }

    private createCapsule(options: CharacterOptions): Mesh {
        const capsule = MeshBuilder.CreateCapsule(
            `${options.name}_capsule`,
            { height: CAPSULE_HEIGHT, radius: CAPSULE_RADIUS },
            this.scene,
        );
        capsule.position = options.position.add(new Vector3(0, CAPSULE_HEIGHT / 2, 0));
        capsule.isVisible = false;
        return capsule;
    }

    private applyColors(meshes: AbstractMesh[], colors: Partial<Record<MaterialRole, string>>): void {
        for (const mesh of meshes) {
            const material = mesh.material as PBRMaterial | null;
            if (!material || !("albedoColor" in material)) {
                continue;
            }
            const role = Object.keys(colors).find((key) => material.name.endsWith(key)) as MaterialRole | undefined;
            if (role) {
                material.albedoColor = Color3.FromHexString(colors[role]!).toLinearSpace();
            }
        }
    }

    private setPartVisible(meshes: AbstractMesh[], partName: string, visible: boolean): void {
        for (const mesh of meshes) {
            if (mesh.name.endsWith(partName) || mesh.parent?.name.endsWith(partName)) {
                mesh.setEnabled(visible);
            }
        }
    }
}
