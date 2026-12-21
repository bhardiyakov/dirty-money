// ============================================================================
// FocusAbility — the replacement for police blips on the minimap: the minimap no longer shows where the units are. Pressing Focus
// (CapsLock, rebindable in Settings › Keys) outlines every police unit within `range` for `duration` s — officers, cars and the
// helicopter — THROUGH WALLS, then it needs `cooldown` s to recharge (Config.wanted.focus).
//
// Rendering: a small pool of emissive, translucent marker meshes (a capsule per officer, a box per vehicle) drawn in their own rendering
// group with a cleared depth buffer, so buildings never hide them. The markers follow the units every frame while Focus is on and are
// disabled otherwise: zero cost when idle, no change to the units' own meshes (sprites, 3D actors and thin-instanced cars alike).
// ============================================================================

class FocusAbility {
    static KEY = 'capslock';
    static GROUP = 3;                    // rendering group drawn after everything, depth cleared
    static POOL = 24;

    constructor(game) {
        this.game = game;
        this.activeFor = 0;              // s of Focus left
        this.cooldown = 0;               // s until it can be used again
        this._markers = [];              // { mesh, kind }
        this._material = null;
        this._shown = 0;
    }

    get active() { return this.activeFor > 0; }
    get ready() { return this.cooldown <= 0 && !this.active; }

    // Turns Focus on. Returns false while recharging.
    activate() {
        const F = Config.wanted.focus;
        if (!this.ready) {
            if (!this.active) this.game._flash(`👁 Foco recarregando: ${Math.ceil(this.cooldown)}s`);
            return false;
        }
        this.activeFor = F.duration;
        this.cooldown = F.duration + F.cooldown;
        this.game._flash('👁 Foco: a polícia por perto aparece através das paredes');
        return true;
    }

    update(dt) {
        const input = this.game.input;
        if (input && input.consumePress(FocusAbility.KEY)) this.activate();
        if (this.cooldown > 0) this.cooldown -= dt;
        if (this.activeFor > 0) this.activeFor -= dt;
        if (this.activeFor <= 0) { this._hideAll(); return; }
        this._place();
    }

    // Officers, cars and the helicopter within range get a marker; the rest of the pool is hidden.
    _place() {
        const police = this.game.policeManager, scene = this.game.scene;
        if (!police || !scene) { this._hideAll(); return; }
        const pos = this.game._playerState().pos, range2 = Config.wanted.focus.range * Config.wanted.focus.range;
        let used = 0;
        const mark = (unit, kind) => {
            if (used >= FocusAbility.POOL) return;
            const p = unit.position, dx = p.x - pos.x, dz = p.z - pos.z;
            if (dx * dx + dz * dz > range2) return;
            this._markerAt(used++, unit, kind);
        };
        for (const unit of police.units) mark(unit, unit.body && unit.fwdToRef ? 'car' : 'officer');
        if (police.heli && police.heli.alive) mark(police.heli, 'heli');
        for (let i = used; i < this._shown; i++) this._markers[i].mesh.setEnabled(false);
        this._shown = used;
    }

    _markerAt(i, unit, kind) {
        const marker = this._marker(i, kind), mesh = marker.mesh, p = unit.position;
        const ground = Combat.ground(p.x, p.z);
        if (kind === 'officer') {
            mesh.position.set(p.x, ground + 0.95, p.z);
        } else if (kind === 'car') {
            const f = unit.fwdToRef(this._fwd || (this._fwd = new BABYLON.Vector3()));
            mesh.scaling.set((unit.halfW || 1) * 2, 1, (unit.halfLen || 2.2) * 2);
            mesh.rotation.y = Math.atan2(f.x, f.z);
            mesh.position.set(p.x, ground + 0.75 + (unit.elev || 0), p.z);
        } else {
            mesh.position.set(p.x, p.y, p.z);
        }
        mesh.setEnabled(true);
    }

    // The pool entry `i`, rebuilt with the right shape when the kind changes.
    _marker(i, kind) {
        const existing = this._markers[i];
        if (existing && existing.kind === kind) return existing;
        if (existing) existing.mesh.dispose();
        const scene = this.game.scene;
        const mesh = kind === 'officer'
            ? BABYLON.MeshBuilder.CreateCapsule(`focusMarker${i}`, { height: 1.9, radius: 0.38, tessellation: 8, subdivisions: 1 }, scene)
            : kind === 'car'
                ? BABYLON.MeshBuilder.CreateBox(`focusMarker${i}`, { width: 1, height: 1.5, depth: 1 }, scene)
                : BABYLON.MeshBuilder.CreateSphere(`focusMarker${i}`, { diameter: 3.2, segments: 6 }, scene);
        mesh.material = this._markerMaterial();
        mesh.renderingGroupId = FocusAbility.GROUP;
        mesh.isPickable = false;
        mesh.alwaysSelectAsActiveMesh = true;
        mesh.setEnabled(false);
        const marker = { mesh, kind };
        this._markers[i] = marker;
        return marker;
    }

    _markerMaterial() {
        if (this._material) return this._material;
        const scene = this.game.scene, material = new BABYLON.StandardMaterial('focusMarkerMat', scene);
        material.disableLighting = true;
        material.emissiveColor = new BABYLON.Color3(1, 0.32, 0.22);
        material.alpha = 0.42;
        material.backFaceCulling = true;
        scene.setRenderingAutoClearDepthStencil(FocusAbility.GROUP, true, true, true);      // (cleared depth: walls never hide the markers)
        this._material = material;
        return material;
    }

    _hideAll() {
        for (let i = 0; i < this._shown; i++) this._markers[i].mesh.setEnabled(false);
        this._shown = 0;
    }
}
