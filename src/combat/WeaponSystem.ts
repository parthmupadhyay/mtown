import * as THREE from 'three';
import {
  CollisionGroup,
  SEA_LEVEL_Y,
  makeCollisionGroups,
  type EngineEventMap,
  type ICameraRig,
  type ICrowdManager,
  type IEngine,
  type IExplosionSystem,
  type IPhysicsWorld,
  type IPlayerController,
  type ITrafficManager,
  type IVehicleController,
  type IWeaponSystem,
  type MTownDebugState,
  type WeaponConfig,
  type WeaponSlot,
} from '../core/types';
import { TrafficManager } from '../vehicles/TrafficManager';

export const WEAPON_CONFIGS: Record<WeaponSlot, WeaponConfig> = {
  1: {
    slot: 1,
    name: 'Unarmed',
    fireMode: 'MELEE',
    cooldownSec: 0.4,
    range: 2.5,
    damage: 15,
    spreadRad: 0,
  },
  2: {
    slot: 2,
    name: 'Pistol',
    fireMode: 'SEMI',
    cooldownSec: 0.25,
    range: 90,
    damage: 30,
    spreadRad: 0.004,
  },
  3: {
    slot: 3,
    name: 'Assault Rifle',
    fireMode: 'AUTO',
    cooldownSec: 0.095,
    range: 120,
    damage: 20,
    spreadRad: 0.012,
  },
  4: {
    slot: 4,
    name: 'RPG Launcher',
    fireMode: 'PROJECTILE',
    cooldownSec: 1.25,
    range: 220,
    damage: 320,
    spreadRad: 0,
  },
};

const HITSCAN_FILTER = makeCollisionGroups(
  CollisionGroup.PROJECTILE,
  CollisionGroup.WORLD_GROUND |
    CollisionGroup.WORLD_BUILDING |
    CollisionGroup.WORLD_SEAWALL |
    CollisionGroup.VEHICLE_CHASSIS |
    CollisionGroup.PEDESTRIAN
);

const ROCKET_SPEED_MS = 48;
const ROCKET_MAX_AGE_SEC = 4.5;
const ROCKET_SWEEP_OVERLAP_M = 0.18;
const MAX_ROCKETS = 8;
const MAX_TRACERS = 40;
const MAX_MUZZLES = 16;
const MAX_SPARKS = 64;

const UP_Y = new THREE.Vector3(0, 1, 0);
const UNIT_Z = new THREE.Vector3(0, 0, 1);

const COLOR_TRACER = new THREE.Color(0xffe066);
const COLOR_ROCKET_BODY = new THREE.Color(0xe11d48);
const COLOR_MUZZLE = new THREE.Color(0xffb703);
const COLOR_ROCKET_GLOW = new THREE.Color(0xff6a00);
const COLOR_SPARK = new THREE.Color(0xff9f1c);
const COLOR_ROCKET_SMOKE = new THREE.Color(0xd1d5db);

interface RocketSlot {
  active: boolean;
  age: number;
  maxAge: number;
  trailTimer: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  dir: THREE.Vector3;
}

interface TracerSlot {
  active: boolean;
  age: number;
  duration: number;
  length: number;
  mid: THREE.Vector3;
  quat: THREE.Quaternion;
}

interface MuzzleSlot {
  active: boolean;
  age: number;
  duration: number;
  scale: number;
  pos: THREE.Vector3;
}

interface SparkSlot {
  active: boolean;
  age: number;
  duration: number;
  size: number;
  isSmoke: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

export class WeaponSystem implements IWeaponSystem {
  private readonly engine: IEngine;
  private readonly physics: IPhysicsWorld;
  private readonly cameraRig: ICameraRig;
  private readonly playerController: IPlayerController;
  private readonly trafficManager: ITrafficManager;
  private readonly crowdManager: ICrowdManager;
  private readonly explosionSystem: IExplosionSystem;

  private activeSlot: WeaponSlot = 1;
  private fireCooldown = 0;
  private sustainedBurstShots = 0;
  private shotsFired = 0;
  private rocketsFired = 0;
  private rngState = 0x73f19a5;
  private disposed = false;

  private readonly rockets: RocketSlot[] = [];
  private readonly tracers: TracerSlot[] = [];
  private readonly muzzles: MuzzleSlot[] = [];
  private readonly sparks: SparkSlot[] = [];

  private tracerCursor = 0;
  private muzzleCursor = 0;
  private sparkCursor = 0;

  private readonly tracerGeom: THREE.BoxGeometry;
  private readonly tracerMat: THREE.MeshBasicMaterial;
  private readonly tracerMesh: THREE.InstancedMesh;

  private readonly muzzleGeom: THREE.OctahedronGeometry;
  private readonly muzzleMat: THREE.MeshBasicMaterial;
  private readonly muzzleMesh: THREE.InstancedMesh;

  private readonly sparkGeom: THREE.BoxGeometry;
  private readonly sparkMat: THREE.MeshBasicMaterial;
  private readonly sparkMesh: THREE.InstancedMesh;

  // Zero-allocation scratch objects
  private readonly scratchAimOrigin = new THREE.Vector3();
  private readonly scratchAimDir = new THREE.Vector3();
  private readonly scratchShotDir = new THREE.Vector3();
  private readonly scratchPlayerPos = new THREE.Vector3();
  private readonly scratchMuzzlePos = new THREE.Vector3();
  private readonly scratchHitPoint = new THREE.Vector3();
  private readonly scratchNormal = new THREE.Vector3();
  private readonly scratchImpulse = new THREE.Vector3();
  private readonly scratchRight = new THREE.Vector3();
  private readonly scratchSweepDir = new THREE.Vector3();
  private readonly scratchExhaustPos = new THREE.Vector3();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchDebugState: MTownDebugState['combat'] = {
    shotsFired: 0,
    rocketsFired: 0,
    explosionsCount: 0,
  };
  private readonly scratchGunshotPayload: EngineEventMap['GUNSHOT_FIRED'] = {
    origin: [0, 0, 0],
    direction: [0, 0, -1],
    weaponSlot: 1,
    isPlayer: true,
  };
  private readonly scratchWeaponChangedPayload: EngineEventMap['WEAPON_CHANGED'] = {
    slot: 1,
    name: WEAPON_CONFIGS[1].name,
  };

  constructor(
    engine: IEngine,
    physics: IPhysicsWorld,
    cameraRig: ICameraRig,
    playerController: IPlayerController,
    trafficManager: ITrafficManager,
    crowdManager: ICrowdManager,
    explosionSystem: IExplosionSystem
  ) {
    this.engine = engine;
    this.physics = physics;
    this.cameraRig = cameraRig;
    this.playerController = playerController;
    this.trafficManager = trafficManager;
    this.crowdManager = crowdManager;
    this.explosionSystem = explosionSystem;

    for (let i = 0; i < MAX_ROCKETS; i++) {
      this.rockets.push({
        active: false,
        age: 0,
        maxAge: ROCKET_MAX_AGE_SEC,
        trailTimer: 0,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        dir: new THREE.Vector3(0, 0, -1),
      });
    }

    this.tracerGeom = new THREE.BoxGeometry(1, 1, 1);
    this.tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    this.tracerMesh = new THREE.InstancedMesh(
      this.tracerGeom,
      this.tracerMat,
      MAX_TRACERS
    );
    this.tracerMesh.name = 'weapon_tracers_and_rockets';
    this.tracerMesh.castShadow = false;
    this.tracerMesh.receiveShadow = false;
    this.tracerMesh.frustumCulled = false;
    this.tracerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_TRACERS; i++) {
      this.tracerMesh.setColorAt(i, COLOR_TRACER);
      this.tracers.push({
        active: false,
        age: 0,
        duration: 0.06,
        length: 1,
        mid: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
      });
    }
    if (this.tracerMesh.instanceColor) {
      this.tracerMesh.instanceColor.needsUpdate = true;
    }
    this.tracerMesh.count = 0;
    this.tracerMesh.visible = false;
    engine.scene.add(this.tracerMesh);

    this.muzzleGeom = new THREE.OctahedronGeometry(0.18, 0);
    this.muzzleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.muzzleMesh = new THREE.InstancedMesh(
      this.muzzleGeom,
      this.muzzleMat,
      MAX_MUZZLES
    );
    this.muzzleMesh.name = 'weapon_muzzle_flashes';
    this.muzzleMesh.castShadow = false;
    this.muzzleMesh.receiveShadow = false;
    this.muzzleMesh.frustumCulled = false;
    this.muzzleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_MUZZLES; i++) {
      this.muzzleMesh.setColorAt(i, COLOR_MUZZLE);
      this.muzzles.push({
        active: false,
        age: 0,
        duration: 0.055,
        scale: 1,
        pos: new THREE.Vector3(),
      });
    }
    if (this.muzzleMesh.instanceColor) {
      this.muzzleMesh.instanceColor.needsUpdate = true;
    }
    this.muzzleMesh.count = 0;
    this.muzzleMesh.visible = false;
    engine.scene.add(this.muzzleMesh);

    this.sparkGeom = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(
      this.sparkGeom,
      this.sparkMat,
      MAX_SPARKS
    );
    this.sparkMesh.name = 'weapon_impact_sparks';
    this.sparkMesh.castShadow = false;
    this.sparkMesh.receiveShadow = false;
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparkMesh.setColorAt(i, COLOR_SPARK);
      this.sparks.push({
        active: false,
        age: 0,
        duration: 0.25,
        size: 1,
        isSmoke: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
      });
    }
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
    this.sparkMesh.count = 0;
    this.sparkMesh.visible = false;
    engine.scene.add(this.sparkMesh);
  }

  getActiveSlot(): WeaponSlot {
    return this.activeSlot;
  }

  setActiveSlot(slot: WeaponSlot): void {
    if (this.activeSlot === slot) return;
    this.activeSlot = slot;
    this.playerController.weaponSlot = slot;
    this.fireCooldown = Math.min(this.fireCooldown, 0.08);
    this.sustainedBurstShots = 0;

    this.scratchWeaponChangedPayload.slot = slot;
    this.scratchWeaponChangedPayload.name = WEAPON_CONFIGS[slot].name;
    this.engine.eventBus.emit('WEAPON_CHANGED', this.scratchWeaponChangedPayload);
  }

  getDebugState(): MTownDebugState['combat'] {
    this.scratchDebugState.shotsFired = this.shotsFired;
    this.scratchDebugState.rocketsFired = this.rocketsFired;
    this.scratchDebugState.explosionsCount =
      this.explosionSystem.getExplosionsCount();
    return this.scratchDebugState;
  }

  fixedUpdate(dt: number): void {
    if (this.disposed) return;

    const input = this.engine.input;

    if (input.wasKeyPressed('Digit1')) this.setActiveSlot(1);
    else if (input.wasKeyPressed('Digit2')) this.setActiveSlot(2);
    else if (input.wasKeyPressed('Digit3')) this.setActiveSlot(3);
    else if (input.wasKeyPressed('Digit4')) this.setActiveSlot(4);

    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }

    if (this.playerController.mode === 'ON_FOOT') {
      this.playerController.isAiming = input.isMouseDown(2);
      const cfg = WEAPON_CONFIGS[this.activeSlot];

      if (cfg.fireMode === 'SEMI') {
        if (input.wasMousePressed(0) && this.fireCooldown <= 0) {
          this.fireHitscan(cfg);
          this.fireCooldown = cfg.cooldownSec;
        }
      } else if (cfg.fireMode === 'AUTO') {
        if (input.isMouseDown(0)) {
          if (this.fireCooldown <= 0) {
            this.fireHitscan(cfg);
            this.fireCooldown = cfg.cooldownSec;
          }
        } else {
          this.sustainedBurstShots = 0;
        }
      } else if (cfg.fireMode === 'PROJECTILE') {
        if (input.wasMousePressed(0) && this.fireCooldown <= 0) {
          this.fireRpg(cfg);
          this.fireCooldown = cfg.cooldownSec;
        }
      }
    } else {
      this.playerController.isAiming = false;
      this.sustainedBurstShots = 0;
    }

    // Step swept physical RPG rockets regardless of player vehicle transitions
    this.stepRockets(dt);
  }

  update(dt: number, _alpha: number): void {
    if (this.disposed) return;

    // 1. Tracers + Active RPG Rocket Bodies (shared InstancedMesh -> 1 draw call)
    let tracerCount = 0;
    for (let i = 0; i < MAX_TRACERS; i++) {
      const tr = this.tracers[i];
      if (!tr.active) continue;
      tr.age += dt;
      if (tr.age >= tr.duration) {
        tr.active = false;
        continue;
      }
      this.scratchScale.set(0.035, 0.035, tr.length);
      this.scratchMat.compose(tr.mid, tr.quat, this.scratchScale);
      this.tracerMesh.setMatrixAt(tracerCount, this.scratchMat);
      this.tracerMesh.setColorAt(tracerCount, COLOR_TRACER);
      tracerCount++;
    }

    for (let i = 0; i < MAX_ROCKETS; i++) {
      const r = this.rockets[i];
      if (!r.active || tracerCount >= MAX_TRACERS) continue;
      this.scratchQuat.setFromUnitVectors(UNIT_Z, r.dir);
      this.scratchScale.set(0.14, 0.14, 0.72);
      this.scratchMat.compose(r.pos, this.scratchQuat, this.scratchScale);
      this.tracerMesh.setMatrixAt(tracerCount, this.scratchMat);
      this.tracerMesh.setColorAt(tracerCount, COLOR_ROCKET_BODY);
      tracerCount++;
    }

    this.tracerMesh.count = tracerCount;
    this.tracerMesh.visible = tracerCount > 0;
    if (tracerCount > 0) {
      this.tracerMesh.instanceMatrix.needsUpdate = true;
      if (this.tracerMesh.instanceColor) {
        this.tracerMesh.instanceColor.needsUpdate = true;
      }
    }

    // 2. Muzzle Flashes + Active Rocket Exhaust Glow (shared InstancedMesh -> 1 draw call)
    let muzzleCount = 0;
    for (let i = 0; i < MAX_MUZZLES; i++) {
      const m = this.muzzles[i];
      if (!m.active) continue;
      m.age += dt;
      if (m.age >= m.duration) {
        m.active = false;
        continue;
      }
      const s = m.scale * (1 - m.age / m.duration * 0.5);
      this.scratchScale.set(s, s, s);
      this.scratchQuat.set(0, 0, 0, 1);
      this.scratchMat.compose(m.pos, this.scratchQuat, this.scratchScale);
      this.muzzleMesh.setMatrixAt(muzzleCount, this.scratchMat);
      this.muzzleMesh.setColorAt(muzzleCount, COLOR_MUZZLE);
      muzzleCount++;
    }

    for (let i = 0; i < MAX_ROCKETS; i++) {
      const r = this.rockets[i];
      if (!r.active || muzzleCount >= MAX_MUZZLES) continue;
      this.scratchExhaustPos.copy(r.pos).addScaledVector(r.dir, -0.45);
      const pulse = 1.0 + 0.3 * Math.sin(r.age * 60);
      this.scratchScale.set(pulse, pulse, pulse * 1.4);
      this.scratchQuat.setFromUnitVectors(UNIT_Z, r.dir);
      this.scratchMat.compose(
        this.scratchExhaustPos,
        this.scratchQuat,
        this.scratchScale
      );
      this.muzzleMesh.setMatrixAt(muzzleCount, this.scratchMat);
      this.muzzleMesh.setColorAt(muzzleCount, COLOR_ROCKET_GLOW);
      muzzleCount++;
    }

    this.muzzleMesh.count = muzzleCount;
    this.muzzleMesh.visible = muzzleCount > 0;
    if (muzzleCount > 0) {
      this.muzzleMesh.instanceMatrix.needsUpdate = true;
      if (this.muzzleMesh.instanceColor) {
        this.muzzleMesh.instanceColor.needsUpdate = true;
      }
    }

    // 3. Impact Sparks & Rocket Smoke Trail (shared InstancedMesh -> 1 draw call)
    let sparkCount = 0;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.duration) {
        sp.active = false;
        continue;
      }
      if (!sp.isSmoke) {
        sp.vel.y -= 14 * dt;
      }
      sp.pos.addScaledVector(sp.vel, dt);

      const t = sp.age / sp.duration;
      const scale = sp.isSmoke
        ? sp.size * (1 + t * 2.5) * (1 - t * 0.4)
        : sp.size * (1 - t);
      this.scratchScale.set(scale, scale, scale);
      this.scratchQuat.set(0, 0, 0, 1);
      this.scratchMat.compose(sp.pos, this.scratchQuat, this.scratchScale);
      this.sparkMesh.setMatrixAt(sparkCount, this.scratchMat);
      this.sparkMesh.setColorAt(
        sparkCount,
        sp.isSmoke ? COLOR_ROCKET_SMOKE : COLOR_SPARK
      );
      sparkCount++;
    }

    this.sparkMesh.count = sparkCount;
    this.sparkMesh.visible = sparkCount > 0;
    if (sparkCount > 0) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) {
        this.sparkMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.engine.scene.remove(this.tracerMesh);
    this.tracerGeom.dispose();
    this.tracerMat.dispose();

    this.engine.scene.remove(this.muzzleMesh);
    this.muzzleGeom.dispose();
    this.muzzleMat.dispose();

    this.engine.scene.remove(this.sparkMesh);
    this.sparkGeom.dispose();
    this.sparkMat.dispose();
  }

  private fireHitscan(cfg: WeaponConfig): void {
    this.cameraRig.getAimRay(this.scratchAimOrigin, this.scratchAimDir);
    this.scratchAimOrigin.addScaledVector(this.scratchAimDir, 0.35);

    this.scratchShotDir.copy(this.scratchAimDir);
    const applySpread =
      cfg.spreadRad > 0 &&
      (this.sustainedBurstShots > 0 || !this.playerController.isAiming);
    if (applySpread) {
      const spread = this.playerController.isAiming
        ? cfg.spreadRad * 0.35
        : cfg.spreadRad;
      this.scratchShotDir.x += (this.nextRand() - 0.5) * spread * 2;
      this.scratchShotDir.y += (this.nextRand() - 0.5) * spread * 2;
      this.scratchShotDir.z += (this.nextRand() - 0.5) * spread * 2;
      this.scratchShotDir.normalize();
    }

    this.sustainedBurstShots++;
    this.computeMuzzlePosition(this.scratchAimDir, this.scratchMuzzlePos);

    const hit = this.physics.castRayAndGetNormal(
      this.scratchAimOrigin,
      this.scratchShotDir,
      cfg.range,
      HITSCAN_FILTER,
      undefined,
      true
    );

    if (hit) {
      this.scratchHitPoint
        .copy(this.scratchAimOrigin)
        .addScaledVector(this.scratchShotDir, hit.timeOfImpact);
      this.scratchNormal.set(hit.normal.x, hit.normal.y, hit.normal.z);
      this.scratchImpulse.copy(this.scratchShotDir).multiplyScalar(320);

      const hitVehicle = this.findVehicleByColliderHandle(hit.collider.handle);
      if (hitVehicle) {
        hitVehicle.applyDamage(
          cfg.damage,
          this.scratchImpulse,
          this.scratchHitPoint,
          true
        );
      } else {
        this.crowdManager.applyBulletImpact(
          hit.collider,
          this.scratchImpulse,
          this.scratchHitPoint,
          true
        );
      }

      for (let i = 0; i < 4; i++) {
        this.spawnSpark(
          this.scratchHitPoint.x,
          this.scratchHitPoint.y,
          this.scratchHitPoint.z,
          this.scratchNormal.x * 3.5 + (this.nextRand() - 0.5) * 4.0,
          this.scratchNormal.y * 3.5 + 1.5 + this.nextRand() * 3.0,
          this.scratchNormal.z * 3.5 + (this.nextRand() - 0.5) * 4.0,
          0.22,
          1.0,
          false
        );
      }
    } else {
      this.scratchHitPoint
        .copy(this.scratchAimOrigin)
        .addScaledVector(this.scratchShotDir, cfg.range);
    }

    this.spawnTracer(this.scratchMuzzlePos, this.scratchHitPoint);
    this.spawnMuzzleFlash(this.scratchMuzzlePos, 1.0, 0.055);
    this.cameraRig.addTrauma(cfg.slot === 2 ? 0.06 : 0.045);

    this.shotsFired++;
    this.emitGunshotEvent(this.scratchMuzzlePos, this.scratchShotDir, cfg.slot);
  }

  private fireRpg(cfg: WeaponConfig): void {
    this.cameraRig.getAimRay(this.scratchAimOrigin, this.scratchAimDir);
    this.scratchAimOrigin.addScaledVector(this.scratchAimDir, 0.35);

    this.computeMuzzlePosition(this.scratchAimDir, this.scratchMuzzlePos);
    if (this.scratchMuzzlePos.y < 0.35) {
      this.scratchMuzzlePos.y = 0.35;
    }

    const hit = this.physics.castRayAndGetNormal(
      this.scratchAimOrigin,
      this.scratchAimDir,
      cfg.range,
      HITSCAN_FILTER,
      undefined,
      true
    );

    if (hit && hit.timeOfImpact > 1.2) {
      this.scratchHitPoint
        .copy(this.scratchAimOrigin)
        .addScaledVector(this.scratchAimDir, hit.timeOfImpact);
    } else {
      this.scratchHitPoint
        .copy(this.scratchAimOrigin)
        .addScaledVector(this.scratchAimDir, 120);
    }

    this.scratchShotDir.subVectors(this.scratchHitPoint, this.scratchMuzzlePos);
    const forwardDot = this.scratchShotDir.dot(this.scratchAimDir);

    this.rocketsFired++;
    this.spawnMuzzleFlash(this.scratchMuzzlePos, 1.85, 0.09);
    this.cameraRig.addTrauma(0.22);
    this.emitGunshotEvent(this.scratchMuzzlePos, this.scratchAimDir, 4);

    // Point-blank hit right in front of barrel: detonate cleanly without tunneling
    if (hit && forwardDot <= 0.35) {
      this.explosionSystem.triggerExplosion(this.scratchHitPoint, {
        radius: 11,
        force: 14000,
        damage: cfg.damage,
        byPlayer: true,
      });
      return;
    }

    if (this.scratchShotDir.lengthSq() > 1e-6) {
      this.scratchShotDir.normalize();
    } else {
      this.scratchShotDir.copy(this.scratchAimDir);
    }

    // Activate rocket slot in fixed pool
    let chosen: RocketSlot | null = null;
    for (let i = 0; i < MAX_ROCKETS; i++) {
      if (!this.rockets[i].active) {
        chosen = this.rockets[i];
        break;
      }
    }
    if (!chosen) {
      chosen = this.rockets[0];
    }

    chosen.active = true;
    chosen.age = 0;
    chosen.maxAge = ROCKET_MAX_AGE_SEC;
    chosen.trailTimer = 0;
    chosen.pos.copy(this.scratchMuzzlePos);
    chosen.dir.copy(this.scratchShotDir);
    chosen.vel.copy(this.scratchShotDir).multiplyScalar(ROCKET_SPEED_MS);
  }

  private stepRockets(dt: number): void {
    const cfg = WEAPON_CONFIGS[4];
    for (let i = 0; i < MAX_ROCKETS; i++) {
      const rocket = this.rockets[i];
      if (!rocket.active) continue;

      rocket.age += dt;
      const stepDist = ROCKET_SPEED_MS * dt;
      this.scratchSweepDir.copy(rocket.dir);

      const hit = this.physics.castRayAndGetNormal(
        rocket.pos,
        this.scratchSweepDir,
        stepDist + ROCKET_SWEEP_OVERLAP_M,
        HITSCAN_FILTER,
        undefined,
        true
      );

      if (hit) {
        this.scratchHitPoint
          .copy(rocket.pos)
          .addScaledVector(this.scratchSweepDir, hit.timeOfImpact);
        rocket.active = false;
        this.explosionSystem.triggerExplosion(this.scratchHitPoint, {
          radius: 11,
          force: 14000,
          damage: cfg.damage,
          byPlayer: true,
        });
        continue;
      }

      rocket.pos.addScaledVector(rocket.vel, dt);

      if (rocket.pos.y <= SEA_LEVEL_Y) {
        rocket.pos.y = SEA_LEVEL_Y;
        rocket.active = false;
        this.explosionSystem.triggerExplosion(rocket.pos, {
          radius: 11,
          force: 14000,
          damage: cfg.damage,
          byPlayer: true,
        });
        continue;
      }

      if (rocket.age >= rocket.maxAge) {
        rocket.active = false;
        continue;
      }

      rocket.trailTimer += dt;
      if (rocket.trailTimer >= 0.025) {
        rocket.trailTimer = 0;
        this.spawnSpark(
          rocket.pos.x - rocket.dir.x * 0.45,
          rocket.pos.y - rocket.dir.y * 0.45,
          rocket.pos.z - rocket.dir.z * 0.45,
          (this.nextRand() - 0.5) * 1.2,
          0.6 + this.nextRand() * 0.8,
          (this.nextRand() - 0.5) * 1.2,
          0.35,
          2.2,
          true
        );
      }
    }
  }

  private findVehicleByColliderHandle(handle: number): IVehicleController | null {
    if (this.trafficManager instanceof TrafficManager) {
      return this.trafficManager.getVehicleByCollider(handle);
    }
    const vehicles = this.trafficManager.getAllManagedVehicles();
    for (let i = 0; i < vehicles.length; i++) {
      if (vehicles[i].getChassisCollider().handle === handle) {
        return vehicles[i];
      }
    }
    return null;
  }

  private computeMuzzlePosition(
    aimDir: THREE.Vector3,
    out: THREE.Vector3
  ): THREE.Vector3 {
    this.playerController.getPosition(this.scratchPlayerPos);
    this.scratchRight.crossVectors(aimDir, UP_Y);
    if (this.scratchRight.lengthSq() > 1e-6) {
      this.scratchRight.normalize();
    } else {
      this.scratchRight.set(1, 0, 0);
    }
    out
      .copy(this.scratchPlayerPos)
      .addScaledVector(UP_Y, 1.38)
      .addScaledVector(this.scratchRight, 0.28)
      .addScaledVector(aimDir, 0.55);
    return out;
  }

  private emitGunshotEvent(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    slot: WeaponSlot
  ): void {
    this.scratchGunshotPayload.origin[0] = origin.x;
    this.scratchGunshotPayload.origin[1] = origin.y;
    this.scratchGunshotPayload.origin[2] = origin.z;
    this.scratchGunshotPayload.direction[0] = dir.x;
    this.scratchGunshotPayload.direction[1] = dir.y;
    this.scratchGunshotPayload.direction[2] = dir.z;
    this.scratchGunshotPayload.weaponSlot = slot;
    this.scratchGunshotPayload.isPlayer = true;
    this.engine.eventBus.emit('GUNSHOT_FIRED', this.scratchGunshotPayload);
  }

  private spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const slot = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % MAX_TRACERS;

    this.scratchSweepDir.subVectors(end, start);
    const len = this.scratchSweepDir.length();
    if (len < 0.05) return;

    this.scratchSweepDir.multiplyScalar(1 / len);
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.06;
    slot.length = Math.min(len, 140);
    slot.mid.copy(start).addScaledVector(this.scratchSweepDir, slot.length * 0.5);
    slot.quat.setFromUnitVectors(UNIT_Z, this.scratchSweepDir);
  }

  private spawnMuzzleFlash(
    pos: THREE.Vector3,
    scale: number,
    duration: number
  ): void {
    const slot = this.muzzles[this.muzzleCursor];
    this.muzzleCursor = (this.muzzleCursor + 1) % MAX_MUZZLES;
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.scale = scale;
    slot.pos.copy(pos);
  }

  private spawnSpark(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    duration: number,
    size: number,
    isSmoke: boolean
  ): void {
    const slot = this.sparks[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.size = size;
    slot.isSmoke = isSmoke;
    slot.pos.set(x, y, z);
    slot.vel.set(vx, vy, vz);
  }

  private nextRand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 0x100000000;
  }
}
