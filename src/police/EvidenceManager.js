// ============================================================================
// EvidenceManager — what the police KNOW about the suspect, and the evidence the player can take away.
//
//   playerProfile  the description on file: { outfitId, vehicleId, weaponId, isIdentifiedByFace }. It is written when a crime is
//                  exposed (HeatStateMachine → onCrime): the outfit (unless under a balaclava), the vehicle the player was in, the
//                  firearm in hand, and the face (unmasked, seen by an officer or a camera). It expires after `memoryHours`.
//                  The outfit keeps living in Traces.desc (crime/Traces.js: the 2-of-3-pieces match and the HUD chip); this class owns
//                  the identifier and the rules that change it.
//   Witnesses      crimes do not give stars by themselves: a witness call or the footage of a camera is a REPORT → one HOLLOW star
//                  (WantedSystem.report) — the police investigate the spot without knowing who did it (onReport).
//   Cameras        the street CCTV (CrimeExposure zones: bank, jewelry, gun shop, pharmacy, convenience store facades) are small
//                  props on the facades. Footage of a crime waits `cameraReview` s before the alert goes out: shooting the camera
//                  first stops it (destroyCamera). A destroyed camera records nothing else.
//   Identification identifySighting(): a unit that sees the player recognizes the suspect only if something matches the profile
//                  (face up close, outfit, vehicle, the crime weapon in hand) or the player acts suspiciously (firearm drawn, masked,
//                  shooting). A mismatched suspect in an active chase is recognized only after `reacquire` s of close, continuous
//                  sight — changing clothes or cars does not escalate straight to SOLID_WHITE.
//   Evidence API   destroyCamera(cameraId), changeOutfit(newOutfitId), switchVehicle(newVehicleId), discardWeapon(weaponId).
//                  update() turns what the player does (changes clothes, gets into another car, loses the gun) into these calls.
// ============================================================================

class EvidenceManager {
    static CAMERA_HEIGHT = 3.1;          // m above the sidewalk (over the shop door)
    static CAMERA_OUT = 0.25;            // m out of the facade
    static POLL_EVERY = 0.25;            // s between attribute checks (outfit, vehicle, weapon)
    static BULLET_RANGE = 70;            // only cameras this close to the player are tested against bullets

    constructor(game) {
        this.game = game;
        this.playerProfile = { outfitId: null, vehicleId: null, weaponId: null, isIdentifiedByFace: false };
        this.recordedAt = -Infinity;     // absolute game hour of the last description
        this._faceCamera = -1;           // the camera whose footage identified the face (-1: none or an officer)
        this._footage = new Map();       // cameraId → { t, x, z, why }: footage still under review
        this._destroyed = new Set();     // cameraIds shot down
        this._cameraPos = null;          // Float32Array, x, y, z per camera
        this._cameraMesh = null;
        this._nearCameras = [];          // cameraIds close to the player (bullet test)
        this._pollIn = 0;
        this._lookTime = 0;              // s of continuous sight of an unconfirmed suspect
        this._current = { outfitId: null, vehicleId: null, weaponId: null };
        this._last = { vehicleId: null, weaponId: null };
        CrimeExposure.disabledCameras = this._destroyed;
    }

    // ------------------------------------------------------------------ the player as seen right now

    currentAttributes() {
        const game = this.game, cur = this._current;
        cur.outfitId = EvidenceManager.outfitKey(Traces.sig());
        const car = game.mode === 'car' ? game.activeCar : null;
        cur.vehicleId = car ? EvidenceManager.vehicleKey(car) : null;
        const weapon = game.player ? game.player.weapon : 'none';
        cur.weaponId = weapon && weapon !== 'none' && weapon !== 'fists' ? weapon : null;
        return cur;
    }

    static outfitKey(sig) { return `${sig.top}/${sig.legs}/${sig.head}`; }
    static vehicleKey(car) { return car.id !== undefined ? `car:${car.id}` : `car:${car.spec ? car.spec.id : '?'}`; }

    get hasDescription() {
        const p = this.playerProfile;
        return !!(p.outfitId || p.vehicleId || p.weaponId || p.isIdentifiedByFace);
    }

    // ------------------------------------------------------------------ crimes and reports

    // A crime was exposed (CrimeExposure mask): write down what the observers could see. Police and cameras see the face.
    onCrime(exposure) {
        if (exposure === CrimeExposure.NONE) return;
        const game = this.game, profile = this.playerProfile, cur = this.currentAttributes();
        const faceSeen = (exposure & (CrimeExposure.POLICE | CrimeExposure.CAMERA)) !== 0 && !this._masked();
        if (!Traces.fullMask()) {
            profile.outfitId = cur.outfitId;
            Traces.desc = Object.assign(Traces.sig(), { until: Traces.now() + Config.wanted.evidence.memoryHours, where: 'no crime' });
        }
        if (cur.vehicleId) profile.vehicleId = cur.vehicleId;
        if (cur.weaponId && game.inventory && game.inventory.isGun(cur.weaponId)) profile.weaponId = cur.weaponId;
        if (faceSeen) {
            profile.isIdentifiedByFace = true;
            this._faceCamera = (exposure & CrimeExposure.POLICE) || CrimeExposure.lastCameraId === undefined ? -1 : CrimeExposure.lastCameraId;
        }
        this.recordedAt = Traces.now();
    }

    // Street camera footage of a heavy crime: it reaches the police after the review time, unless the camera is shot first.
    queueFootage(cameraId, x, z, why = 'As câmeras gravaram o crime') {
        if (cameraId < 0 || this._destroyed.has(cameraId)) return false;
        this._footage.set(cameraId, { t: Config.wanted.evidence.cameraReview, x, z, why });
        return true;
    }

    // A report reached the police (Traces: a witness called, footage arrived): a HOLLOW star — the police investigate the area.
    onReport(x, z, why) {
        const wanted = this.game.wanted;
        if (!wanted || this.game.arrest || this.game.death) return false;
        return wanted.report(why || 'report');
    }

    // ------------------------------------------------------------------ evidence the player removes

    // The camera is gone: pending footage is never sent; footage already sent loses the face it carried (and a HOLLOW star drops).
    destroyCamera(cameraId) {
        if (cameraId < 0 || this._destroyed.has(cameraId)) return null;
        this._destroyed.add(cameraId);
        this._hideCamera(cameraId);
        let result = 'destroyed';
        if (this._footage.delete(cameraId)) {
            result = 'prevented';
            this.game._flash('📹💥 Câmera destruída antes de mandar as imagens: a polícia não vai receber nada');
        } else if (this._faceCamera === cameraId) {
            result = 'reduced';
            this.playerProfile.isIdentifiedByFace = false;
            this._faceCamera = -1;
            if (this.game.wanted.hollow) this.game.wanted.dropStar('evidence');
            this.game._flash('📹💥 Câmera destruída: a gravação do seu rosto se perdeu');
        }
        return result;
    }

    // New outfit. Changing in front of an officer updates the description; out of sight, the description stops matching.
    changeOutfit(newOutfitId) {
        const onFile = this.playerProfile.outfitId || (Traces.desc ? EvidenceManager.outfitKey(Traces.desc) : null);
        if (!onFile || newOutfitId === onFile) return 'none';
        if (this._watched()) {
            this.playerProfile.outfitId = newOutfitId;
            if (Traces.desc) Object.assign(Traces.desc, Traces.sig());
            return 'updated';
        }
        return 'invalidated';
    }

    // Another vehicle (or on foot: null). Seen switching, the new one becomes the wanted vehicle.
    switchVehicle(newVehicleId) {
        if (!this.playerProfile.vehicleId || !newVehicleId || newVehicleId === this.playerProfile.vehicleId) return 'none';
        if (this._watched()) { this.playerProfile.vehicleId = newVehicleId; return 'updated'; }
        return 'invalidated';
    }

    // The crime weapon is gone (sold, confiscated, dropped): nothing ties the player to it any more.
    discardWeapon(weaponId) {
        if (!weaponId || this.playerProfile.weaponId !== weaponId) return false;
        this.playerProfile.weaponId = null;
        return true;
    }

    // Arrested: they have the player; the description no longer matters.
    clear() {
        const profile = this.playerProfile;
        profile.outfitId = profile.vehicleId = profile.weaponId = null;
        profile.isIdentifiedByFace = false;
        this._faceCamera = -1;
        this._footage.clear();
        this._lookTime = 0;
    }

    // ------------------------------------------------------------------ identification

    // A police unit sees the player (nearest seeing unit at `dist` m). True when the person seen is RECOGNIZED as the suspect; a HOLLOW
    // star then becomes a chase (WantedSystem.identify).
    identifySighting(dt, seen, dist) {
        const wanted = this.game.wanted;
        if (!seen) { this._lookTime = 0; return false; }
        if (wanted.level <= 0) return true;
        const tracking = !wanted.hollow && wanted.sinceSeen <= dt * 1.5;      // (still in sight since last frame: the chase goes on)
        let recognized = tracking || this.isSuspicious() || this.matches(dist, wanted.hollow);
        if (!recognized && !wanted.hollow) {
            const close = dist <= Config.wanted.display.recognizeRange;      // (only a close look counts)
            this._lookTime = close ? this._lookTime + dt : 0;
            recognized = this._lookTime >= Config.wanted.display.reacquire;
        }
        if (!recognized) return false;
        this._lookTime = 0;
        if (wanted.hollow) wanted.identify();
        return true;
    }

    // Does the player look like the description? Face and outfit need to be close; a vehicle is recognizable at any sighting.
    matches(dist, hollow = false) {
        const profile = this.playerProfile, cur = this.currentAttributes();
        // (lost a moment ago: the same clothes are the same person at any distance; later they need a closer look)
        const D = Config.wanted.display, wanted = this.game.wanted;
        const near = hollow ? D.recognizeRange : wanted.sinceSeen < D.flashFor ? Infinity : D.recognizeRange * 2;
        if (profile.isIdentifiedByFace && !this._masked() && dist <= D.recognizeRange) return true;
        if (profile.vehicleId && cur.vehicleId === profile.vehicleId) return true;
        if (dist > near) return false;
        if (profile.outfitId && this.game.mode === 'player' && Traces.matches()) return true;
        return !!(profile.weaponId && cur.weaponId === profile.weaponId);
    }

    // Behavior that draws an officer in whatever the description says: a firearm in hand, a mask on the street, shooting.
    isSuspicious() {
        const game = this.game, police = game.policeManager, cur = this.currentAttributes();
        if (police && police.time < police.weaponsFreeUntil) return true;
        if (game.mode !== 'player') return false;
        return this._masked() || !!(cur.weaponId && game.inventory && game.inventory.isGun(cur.weaponId));
    }

    // ------------------------------------------------------------------ per frame

    update(dt) {
        this._ensureCameras();
        this._reviewFootage(dt);
        this._shootCameras();
        this._pollIn -= dt;
        if (this._pollIn > 0) return;
        this._pollIn = EvidenceManager.POLL_EVERY;
        this._expire();
        this._trackAttributes();
        this._watchWantedVehicle();
    }

    _reviewFootage(dt) {
        for (const [cameraId, footage] of this._footage) {
            footage.t -= dt;
            if (footage.t > 0) continue;
            this._footage.delete(cameraId);
            Traces.call(footage.x, footage.z, 0, footage.why);
        }
    }

    // Attribute changes become the evidence API calls (the outfit is watched by Traces, which calls changeOutfit).
    _trackAttributes() {
        const cur = this.currentAttributes(), last = this._last, inventory = this.game.inventory;
        if (cur.vehicleId && cur.vehicleId !== last.vehicleId) this.switchVehicle(cur.vehicleId);
        const crimeWeapon = this.playerProfile.weaponId;
        if (crimeWeapon && inventory && inventory.weapons[crimeWeapon] && !inventory.weapons[crimeWeapon].owned) this.discardWeapon(crimeWeapon);
        last.vehicleId = cur.vehicleId; last.weaponId = cur.weaponId;
    }

    // No stars, but driving the wanted vehicle in front of an officer: he recognizes it and calls it in.
    _watchWantedVehicle() {
        const game = this.game, police = game.policeManager, vehicleId = this.playerProfile.vehicleId;
        if (!vehicleId || !police || game.wanted.level > 0 || !police.playerSeen) return;
        if (this.currentAttributes().vehicleId !== vehicleId) return;
        game.wanted.ensureLevel(1, 'vehicle');
        police.alertNear(game._playerState().pos, 60);
        game._flash('🚔 Reconheceram o carro procurado! (troque de carro longe da polícia)');
    }

    _expire() {
        if (!this.hasDescription || Traces.now() - this.recordedAt < Config.wanted.evidence.memoryHours) return;
        const profile = this.playerProfile;
        profile.outfitId = profile.vehicleId = profile.weaponId = null;
        profile.isIdentifiedByFace = false;
        this._faceCamera = -1;
    }

    _watched() {
        const police = this.game.policeManager;
        if (!police || !police.playerSeen) return false;
        const pos = this.game._playerState().pos;
        return police.units.some((u) => u.mind && u.mind.sees && hypot(u.position.x - pos.x, u.position.z - pos.z) < 30);
    }

    _masked() { return this.game.mode === 'player' && !!Traces.masked(); }

    // ------------------------------------------------------------------ cameras (props on the facades)

    get cameraCount() { return this._cameraPos ? this._cameraPos.length / 3 : 0; }

    cameraPosition(cameraId) {
        const p = this._cameraPos;
        return p && cameraId >= 0 && cameraId * 3 < p.length ? { x: p[cameraId * 3], y: p[cameraId * 3 + 1], z: p[cameraId * 3 + 2] } : null;
    }

    isCameraDestroyed(cameraId) { return this._destroyed.has(cameraId); }
    hasPendingFootage(cameraId) { return this._footage.has(cameraId); }

    // One thin-instanced box per CCTV zone (one draw call), built once the shop doors are known.
    _ensureCameras() {
        if (this._cameraPos) return;
        const zones = CrimeExposure._cameraZones(), scene = this.game.scene;
        if (!zones || !scene) return;
        const count = zones.length / 4, pos = new Float32Array(count * 3);
        const mesh = BABYLON.MeshBuilder.CreateBox('cctvCamera', { width: 0.22, height: 0.18, depth: 0.4 }, scene);
        const material = new BABYLON.StandardMaterial('cctvCameraMat', scene);
        material.diffuseColor = new BABYLON.Color3(0.16, 0.17, 0.19);
        material.emissiveColor = new BABYLON.Color3(0.05, 0.05, 0.06);
        mesh.material = material;
        mesh.isPickable = false;
        const matrices = new Float32Array(count * 16), m = BABYLON.Matrix.Identity(), q = new BABYLON.Quaternion();
        const scale = new BABYLON.Vector3(1, 1, 1), at = new BABYLON.Vector3();
        for (let i = 0; i < count; i++) {
            const fx = zones[i * 4 + 2], fz = zones[i * 4 + 3];
            const x = zones[i * 4] + fx * EvidenceManager.CAMERA_OUT, z = zones[i * 4 + 1] + fz * EvidenceManager.CAMERA_OUT;
            const y = Combat.ground(x, z) + EvidenceManager.CAMERA_HEIGHT;
            pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
            BABYLON.Quaternion.FromEulerAnglesToRef(0.35, Math.atan2(fx, fz), 0, q);
            BABYLON.Matrix.ComposeToRef(scale, q, at.set(x, y, z), m);
            m.copyToArray(matrices, i * 16);
        }
        mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
        mesh.thinInstanceRefreshBoundingInfo();
        this._cameraPos = pos;
        this._cameraMesh = mesh;
    }

    _hideCamera(cameraId) {
        const mesh = this._cameraMesh, at = this.cameraPosition(cameraId);
        if (mesh) mesh.thinInstanceSetMatrixAt(cameraId, BABYLON.Matrix.Scaling(0, 0, 0), true);
        if (at && this.game.combat) {
            this.game.combat.spark(at.x, EvidenceManager.CAMERA_HEIGHT, at.z, [1, 0.85, 0.4]);
            if (typeof AudioFX !== 'undefined') AudioFX.glass(at.x, at.z);
        }
    }

    // The player's bullets against the cameras near them (arcade aim flies at a fixed height: then only the plane counts).
    _shootCameras() {
        const combat = this.game.combat, pos = this._cameraPos;
        if (!combat || !pos || !combat.bullets) return;
        this._nearTick = (this._nearTick || 0) - 1;
        if (this._nearTick <= 0) { this._nearTick = 15; this._collectNearCameras(); }
        if (!this._nearCameras.length) return;
        const r2 = Config.wanted.evidence.cameraHitR * Config.wanted.evidence.cameraHitR;
        for (const b of combat.bullets) {
            if (!b.on || b.owner !== 'player') continue;
            for (const cameraId of this._nearCameras) {
                if (this._destroyed.has(cameraId)) continue;
                if (EvidenceManager._segmentDist2(b, pos[cameraId * 3], pos[cameraId * 3 + 1], pos[cameraId * 3 + 2]) < r2) {
                    this.destroyCamera(cameraId);
                    b.on = false;
                    break;
                }
            }
        }
    }

    _collectNearCameras() {
        const pos = this._cameraPos, p = this.game._playerState().pos, r2 = EvidenceManager.BULLET_RANGE * EvidenceManager.BULLET_RANGE;
        this._nearCameras.length = 0;
        for (let i = 0; i < pos.length / 3; i++) {
            const dx = pos[i * 3] - p.x, dz = pos[i * 3 + 2] - p.z;
            if (dx * dx + dz * dz < r2 && !this._destroyed.has(i)) this._nearCameras.push(i);
        }
    }

    // Squared distance from a point to the bullet's last step (px,py,pz → x,y,z); height ignored for ground-following bullets.
    static _segmentDist2(b, x, y, z) {
        const sx = b.x - b.px, sz = b.z - b.pz, sy = b.follow ? 0 : b.y - b.py;
        const len2 = sx * sx + sz * sz + sy * sy || 1e-6;
        const u = Math.max(0, Math.min(1, ((x - b.px) * sx + (z - b.pz) * sz + (b.follow ? 0 : (y - b.py) * sy)) / len2));
        const dx = b.px + sx * u - x, dz = b.pz + sz * u - z, dy = b.follow ? 0 : b.py + sy * u - y;
        return dx * dx + dz * dz + dy * dy;
    }
}
