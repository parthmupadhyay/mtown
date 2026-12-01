import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  CollisionGroup,
  SPLASH_RESET_THRESHOLD_Y,
  makeCollisionGroups,
  type IAssetLoader,
  type IChunkStreamer,
  type ICrowdManager,
  type IEngine,
  type IOceanAndCoast,
  type IPlayerController,
  type ITrafficManager,
  type MTownDebugState,
  type PedestrianPathsData,
  type PedestrianState,
  type Point2D,
  type Vec3Tuple,
} from '../core/types';
import { RagdollSystem } from './RagdollSystem';

const TARGET_ACTIVE_PEDS = 80;
const STANDING_CAPSULE_HALF_H = 0.5;
const STANDING_CAPSULE_RADIUS = 0.28;
const STANDING_COLLIDER_OFFSET_Y = 0.85;

const RECYCLE_DISTANCE_SQ = 380 * 380;
const GUNSHOT_PANIC_RADIUS = 35;
const GUNSHOT_RAY_PANIC_RADIUS = 12;
const EXPLOSION_RAGDOLL_RADIUS = 12;
const EXPLOSION_MIN_FLEE_RADIUS = 65;

const PED_STANDING_GROUPS = makeCollisionGroups(
  CollisionGroup.PEDESTRIAN,
  CollisionGroup.WORLD_GROUND |
    CollisionGroup.WORLD_BUILDING |
    CollisionGroup.WORLD_SEAWALL |
    CollisionGroup.PROJECTILE
);

const PED_WALL_PROBE_GROUPS = makeCollisionGroups(
  0xffff,
  CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL
);

const SKIN_PALETTE: readonly number[] = [
  0xd6a57c,
  0xc68b59,
  0x8d5524,
  0xf1c27d,
  0xa66e4e,
];

const SHIRT_PALETTE: readonly number[] = [
  0x2563eb,
  0xdc2626,
  0x16a34a,
  0xeab308,
  0xf97316,
  0xf8fafc,
  0x7c3aed,
  0x0891b2,
  0xe11d48,
];

const PANTS_PALETTE: readonly number[] = [
  0x1e293b,
  0x334155,
  0x1f2937,
  0x292524,
  0x1e3a5f,
];

const UP_Y = new THREE.Vector3(0, 1, 0);
const RIGHT_X = new THREE.Vector3(1, 0, 0);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

interface PedPath {
  points: Point2D[];
  segLengths: number[];
  segTx: number[];
  segTz: number[];
  segNx: number[];
  segNz: number[];
  totalLength: number;
  isLoop: boolean;
  isPromenade: boolean;
}

interface PedestrianSlot {
  id: number;
  state: PedestrianState;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  yaw: number;
  speed: number;
  fleeSpeed: number;
  phase: number;
  pathIdx: number;
  segIdx: number;
  segDist: number;
  dir: 1 | -1;
  latOffset: number;
  fleeDirX: number;
  fleeDirZ: number;
  fleeTimer: number;
  ragdollTimer: number;
  ragdollSlot: number;
  ragdollQuatX: number;
  ragdollQuatY: number;
  ragdollQuatZ: number;
  ragdollQuatW: number;
  fallVx: number;
  fallVy: number;
  fallVz: number;
  hitCooldown: number;
  standingBody: RAPIER.RigidBody;
  standingCollider: RAPIER.Collider;
}

export class CrowdManager implements ICrowdManager {
  private readonly engine: IEngine;
  private readonly assetLoader: IAssetLoader;
  private readonly chunkStreamer: IChunkStreamer;
  private readonly oceanAndCoast: IOceanAndCoast;
  private readonly trafficManager: ITrafficManager;
  private readonly playerController: IPlayerController;
  private readonly ragdollSystem: RagdollSystem;

  private readonly paths: PedPath[] = [];
  private readonly promenadePathIndices: number[] = [];
  private readonly sidewalkPathIndices: number[] = [];
  private readonly slots: PedestrianSlot[] = [];
  private readonly standingColliderToPed = new Map<number, number>();

  private headMesh: THREE.InstancedMesh | null = null;
  private torsoMesh: THREE.InstancedMesh | null = null;
  private leftArmMesh: THREE.InstancedMesh | null = null;
  private rightArmMesh: THREE.InstancedMesh | null = null;
  private leftLegMesh: THREE.InstancedMesh | null = null;
  private rightLegMesh: THREE.InstancedMesh | null = null;
  private sharedMaterial: THREE.MeshStandardMaterial | null = null;

  private unsubGunshot: (() => void) | null = null;
  private unsubExplosion: (() => void) | null = null;
  private initialized = false;
  private disposed = false;
  private rngState = 0x51f15e5d;

  // Pre-allocated scratch objects (zero heap allocations in fixedUpdate/update)
  private readonly scratchPlayerPos = new THREE.Vector3();
  private readonly scratchVehPos = new THREE.Vector3();
  private readonly scratchVehQuat = new THREE.Quaternion();
  private readonly scratchVehFwd = new THREE.Vector3();
  private readonly scratchVehRight = new THREE.Vector3();
  private readonly scratchRagPos = new THREE.Vector3();
  private readonly scratchRagQuat = new THREE.Quaternion();
  private readonly scratchPartPos = new THREE.Vector3();
  private readonly scratchPartQuat = new THREE.Quaternion();
  private readonly scratchBaseQuat = new THREE.Quaternion();
  private readonly scratchSwingQuat = new THREE.Quaternion();
  private readonly scratchSplayArmLeft = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 0, 1),
    0.55
  );
  private readonly scratchSplayArmRight =
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.55);
  private readonly scratchSplayLeg = new THREE.Quaternion().setFromAxisAngle(
    RIGHT_X,
    0.25
  );
  private readonly scratchOffset = new THREE.Vector3();
  private readonly scratchScale = new THREE.Vector3(1, 1, 1);
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchColor = new THREE.Color();
  private readonly scratchExplosionOrigin = new THREE.Vector3();
  private readonly scratchRayOrigin = new THREE.Vector3();
  private readonly scratchRayDir = new THREE.Vector3();

  private readonly scratchRapierVec: RAPIER.Vector = { x: 0, y: 0, z: 0 };
  private readonly scratchNearestOut: Vec3Tuple = [0, 0, 0];
  private readonly debugState: MTownDebugState['crowds'] = {
    activeCount: 0,
    strollingCount: 0,
    fleeingCount: 0,
    ragdollCount: 0,
  };

  constructor(
    engine: IEngine,
    assetLoader: IAssetLoader,
    chunkStreamer: IChunkStreamer,
    oceanAndCoast: IOceanAndCoast,
    trafficManager: ITrafficManager,
    playerController: IPlayerController
  ) {
    this.engine = engine;
    this.assetLoader = assetLoader;
    this.chunkStreamer = chunkStreamer;
    this.oceanAndCoast = oceanAndCoast;
    this.trafficManager = trafficManager;
    this.playerController = playerController;
    this.ragdollSystem = new RagdollSystem(engine, 32);
  }

  init(): void {
    if (this.initialized || this.disposed) {
      return;
    }
    this.initialized = true;

    // Touch assetLoader cleanly so asset pipeline status is respected
    void this.assetLoader.getAssetStatus();

    this.ragdollSystem.init();
    this.buildPathNetwork(this.chunkStreamer.getPedestrianPaths());
    this.createInstancedParts();
    this.spawnInitialPopulation();

    this.unsubGunshot = this.engine.eventBus.on('GUNSHOT_FIRED', (payload) => {
      this.handleGunshotEvent(payload.origin, payload.direction);
    });
    this.unsubExplosion = this.engine.eventBus.on(
      'EXPLOSION_TRIGGERED',
      (payload) => {
        this.scratchExplosionOrigin.set(
          payload.position[0],
          payload.position[1],
          payload.position[2]
        );
        this.applyExplosionInternal(
          this.scratchExplosionOrigin,
          Math.max(payload.radius, EXPLOSION_MIN_FLEE_RADIUS),
          payload.force
        );
      }
    );

    this.syncInstancedMeshes(1.0);
  }

  getActiveCount(): number {
    return this.slots.length;
  }

  getNearestPedestrianPos(from?: THREE.Vector3): Vec3Tuple | null {
    if (this.slots.length === 0) {
      return null;
    }
    const ref = from ?? this.playerController.getPosition(this.scratchPlayerPos);

    let bestSlot: PedestrianSlot | null = null;
    let bestD2 = Infinity;

    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.z)) {
        continue;
      }
      if (this.oceanAndCoast.isOverSea(s.x, s.z)) {
        continue;
      }
      const dx = s.x - ref.x;
      const dy = s.y - ref.y;
      const dz = s.z - ref.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestSlot = s;
      }
    }

    if (!bestSlot) {
      return null;
    }

    this.scratchNearestOut[0] = bestSlot.x;
    this.scratchNearestOut[1] = Math.max(0, bestSlot.y) + 0.9;
    this.scratchNearestOut[2] = bestSlot.z;
    return this.scratchNearestOut;
  }

  spawnFleeingPedestrian(pos: THREE.Vector3, threatPos: THREE.Vector3): void {
    if (!this.initialized || this.disposed || this.slots.length === 0) {
      return;
    }

    this.playerController.getPosition(this.scratchPlayerPos);

    // Recycle farthest non-ragdoll slot (preferring > 60m from player)
    let chosen: PedestrianSlot | null = null;
    let bestD2 = -1;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.state === 'RAGDOLL') continue;
      const dx = s.x - this.scratchPlayerPos.x;
      const dz = s.z - this.scratchPlayerPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > bestD2) {
        bestD2 = d2;
        chosen = s;
      }
    }

    if (!chosen) {
      chosen = this.slots[0];
      if (chosen.ragdollSlot !== -1) {
        this.ragdollSystem.release(chosen.ragdollSlot);
        chosen.ragdollSlot = -1;
      }
    }

    const spawnX = pos.x;
    const spawnY = Math.max(0, pos.y);
    const spawnZ = pos.z;

    let fx = spawnX - threatPos.x;
    let fz = spawnZ - threatPos.z;
    const fLen = Math.hypot(fx, fz);
    if (fLen > 1e-4) {
      fx /= fLen;
      fz /= fLen;
    } else {
      fx = 1;
      fz = 0;
    }

    chosen.state = 'FLEE';
    chosen.x = spawnX;
    chosen.y = spawnY;
    chosen.z = spawnZ;
    chosen.prevX = spawnX;
    chosen.prevY = spawnY;
    chosen.prevZ = spawnZ;
    chosen.fleeDirX = fx;
    chosen.fleeDirZ = fz;
    chosen.fleeTimer = 8.0;
    chosen.yaw = Math.atan2(-fx, -fz);
    chosen.hitCooldown = 0.35;

    this.scratchRapierVec.x = spawnX;
    this.scratchRapierVec.y = spawnY + STANDING_COLLIDER_OFFSET_Y;
    this.scratchRapierVec.z = spawnZ;
    chosen.standingBody.setEnabled(true);
    chosen.standingCollider.setEnabled(true);
    chosen.standingBody.setTranslation(this.scratchRapierVec, true);
    chosen.standingBody.setNextKinematicTranslation(this.scratchRapierVec);
    this.engine.physics.world.propagateModifiedBodyPositionsToColliders();
  }

  applyBulletImpact(
    collider: RAPIER.Collider,
    impulse: THREE.Vector3,
    hitPoint: THREE.Vector3,
    byPlayer = true
  ): boolean {
    if (!this.initialized || this.disposed) {
      return false;
    }

    let pedIdx = this.standingColliderToPed.get(collider.handle);
    if (pedIdx === undefined) {
      const ragSlot = this.ragdollSystem.getSlotByColliderHandle(collider.handle);
      if (ragSlot !== -1) {
        pedIdx = this.ragdollSystem.getPedId(ragSlot);
      }
    }

    if (pedIdx === undefined || pedIdx < 0 || pedIdx >= this.slots.length) {
      return false;
    }

    const slot = this.slots[pedIdx];
    const impLen = Math.hypot(impulse.x, impulse.y, impulse.z);
    const spd = clamp(impLen > 0.1 ? impLen : 9, 5, 16);
    const invLen = impLen > 1e-4 ? 1 / impLen : 0;
    const vx = invLen > 0 ? impulse.x * invLen * spd : 0;
    const vy = Math.max(2.2, (invLen > 0 ? impulse.y * invLen * spd : 0) + 2.2);
    const vz = invLen > 0 ? impulse.z * invLen * spd : 0;

    if (slot.state === 'RAGDOLL' && slot.ragdollSlot !== -1) {
      this.ragdollSystem.applyImpulse(slot.ragdollSlot, vx * 0.6, vy * 0.6, vz * 0.6);
      slot.ragdollTimer = Math.max(slot.ragdollTimer, 2.5);
    } else {
      this.enterRagdoll(slot, vx, vy, vz);
    }

    this.engine.eventBus.emit('PEDESTRIAN_STRUCK', {
      pedId: slot.id,
      position: [hitPoint.x, hitPoint.y, hitPoint.z],
      impulse: [vx, vy, vz],
      byPlayer,
    });

    // Panic nearby pedestrians within 22m
    this.triggerPanicAround(hitPoint.x, hitPoint.z, 22, 6.5);
    return true;
  }

  applyExplosionImpact(
    origin: THREE.Vector3,
    radius: number,
    impulseStrength: number
  ): void {
    if (!this.initialized || this.disposed) {
      return;
    }
    this.applyExplosionInternal(origin, radius, impulseStrength);
  }

  fixedUpdate(dt: number): void {
    if (!this.initialized || this.disposed) {
      return;
    }

    this.playerController.getPosition(this.scratchPlayerPos);
    const px = this.scratchPlayerPos.x;
    const pz = this.scratchPlayerPos.z;

    let needsColliderPropagation = false;

    // 1. Check vehicle impacts against non-ragdoll pedestrians
    const vehicles = this.trafficManager.getAllManagedVehicles();
    for (let vi = 0; vi < vehicles.length; vi++) {
      const v = vehicles[vi];
      if (v.isExploded) continue;
      const speedMs = v.getSpeedMs();
      const absSpeed = Math.abs(speedMs);
      if (absSpeed < 0.5) continue;

      v.getPosition(this.scratchVehPos);
      v.getQuaternion(this.scratchVehQuat);
      this.scratchVehFwd.set(0, 0, -1).applyQuaternion(this.scratchVehQuat);
      this.scratchVehFwd.y = 0;
      if (this.scratchVehFwd.lengthSq() > 1e-4) {
        this.scratchVehFwd.normalize();
      } else {
        this.scratchVehFwd.set(0, 0, -1);
      }
      this.scratchVehRight.set(-this.scratchVehFwd.z, 0, this.scratchVehFwd.x);

      const [hx, hy, hz] = v.getHalfExtents();
      const maxR = Math.hypot(hx, hz) + 0.55;
      const maxRSq = maxR * maxR;

      for (let pi = 0; pi < this.slots.length; pi++) {
        const slot = this.slots[pi];
        if (slot.state === 'RAGDOLL' || slot.hitCooldown > 0) continue;

        const dx = slot.x - this.scratchVehPos.x;
        const dz = slot.z - this.scratchVehPos.z;
        if (dx * dx + dz * dz > maxRSq) continue;

        if (Math.abs(slot.y + 0.8 - this.scratchVehPos.y) > hy + 0.9) continue;

        const localX =
          dx * this.scratchVehRight.x + dz * this.scratchVehRight.z;
        const localZ = -(
          dx * this.scratchVehFwd.x +
          dz * this.scratchVehFwd.z
        );

        if (Math.abs(localX) <= hx + 0.35 && Math.abs(localZ) <= hz + 0.35) {
          const signFwd = speedMs >= 0 ? 1 : -1;
          const lateralSign = localX >= 0 ? 1 : -1;

          if (absSpeed >= 2.2) {
            const knockSpeed = clamp(absSpeed * 0.95 + 4.0, 5.5, 22);
            const vx =
              this.scratchVehFwd.x * signFwd * knockSpeed +
              this.scratchVehRight.x * lateralSign * 3.5;
            const vz =
              this.scratchVehFwd.z * signFwd * knockSpeed +
              this.scratchVehRight.z * lateralSign * 3.5;
            const vy = clamp(3.5 + absSpeed * 0.32, 3.5, 9.5);

            this.enterRagdoll(slot, vx, vy, vz);
            this.engine.eventBus.emit('PEDESTRIAN_STRUCK', {
              pedId: slot.id,
              position: [slot.x, slot.y + 0.8, slot.z],
              impulse: [vx, vy, vz],
              byPlayer: v.isPlayerControlled,
            });
            this.triggerPanicAround(slot.x, slot.z, 16, 6.0);
          } else {
            slot.state = 'FLEE';
            slot.fleeTimer = 5.0;
            slot.hitCooldown = 0.5;
            slot.fleeDirX = this.scratchVehRight.x * lateralSign;
            slot.fleeDirZ = this.scratchVehRight.z * lateralSign;
          }
        }
      }
    }

    // 2. Step each pedestrian FSM slot
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      slot.prevX = slot.x;
      slot.prevY = slot.y;
      slot.prevZ = slot.z;

      if (slot.hitCooldown > 0) {
        slot.hitCooldown = Math.max(0, slot.hitCooldown - dt);
      }

      if (slot.state === 'RAGDOLL') {
        slot.ragdollTimer -= dt;
        if (slot.ragdollSlot !== -1) {
          const ok = this.ragdollSystem.stepAndRead(
            slot.ragdollSlot,
            this.scratchRagPos,
            this.scratchRagQuat
          );
          if (ok) {
            slot.x = this.scratchRagPos.x;
            slot.y = this.scratchRagPos.y - 0.9;
            slot.z = this.scratchRagPos.z;
            slot.ragdollQuatX = this.scratchRagQuat.x;
            slot.ragdollQuatY = this.scratchRagQuat.y;
            slot.ragdollQuatZ = this.scratchRagQuat.z;
            slot.ragdollQuatW = this.scratchRagQuat.w;
          }
        } else {
          // Bounded analytical fallback if all 32 dynamic bodies are occupied
          slot.fallVy -= 9.81 * dt;
          slot.x += slot.fallVx * dt;
          slot.y += slot.fallVy * dt;
          slot.z += slot.fallVz * dt;
          if (slot.y < 0) {
            slot.y = 0;
            slot.fallVy = 0;
            slot.fallVx *= 0.75;
            slot.fallVz *= 0.75;
          }
        }

        if (
          slot.ragdollTimer <= 0 ||
          slot.y < SPLASH_RESET_THRESHOLD_Y ||
          !Number.isFinite(slot.x) ||
          !Number.isFinite(slot.z)
        ) {
          this.recoverSlotToStroll(slot, i, px, pz, 70, 260);
          needsColliderPropagation = true;
        }
        continue;
      }

      // Distance recycling for distant STROLL/FLEE peds
      const dxP = slot.x - px;
      const dzP = slot.z - pz;
      if (dxP * dxP + dzP * dzP > RECYCLE_DISTANCE_SQ) {
        this.recoverSlotToStroll(slot, i, px, pz, 80, 280);
        needsColliderPropagation = true;
        continue;
      }

      if (slot.state === 'FLEE') {
        slot.fleeTimer -= dt;
        this.stepFleeSlot(slot, dt);
        if (slot.fleeTimer <= 0) {
          this.attachSlotToNearestPath(slot);
          slot.state = 'STROLL';
        }
      } else {
        this.stepStrollSlot(slot, dt);
      }

      this.scratchRapierVec.x = slot.x;
      this.scratchRapierVec.y = slot.y + STANDING_COLLIDER_OFFSET_Y;
      this.scratchRapierVec.z = slot.z;
      slot.standingBody.setNextKinematicTranslation(this.scratchRapierVec);
    }

    if (needsColliderPropagation) {
      this.engine.physics.world.propagateModifiedBodyPositionsToColliders();
    }
  }

  update(dt: number, alpha: number): void {
    if (!this.initialized || this.disposed) {
      return;
    }

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.state === 'STROLL') {
        slot.phase += dt * 6.5;
      } else if (slot.state === 'FLEE') {
        slot.phase += dt * 13.0;
      }
    }

    this.syncInstancedMeshes(alpha);
  }

  getDebugState(): MTownDebugState['crowds'] {
    let strolling = 0;
    let fleeing = 0;
    let ragdoll = 0;

    for (let i = 0; i < this.slots.length; i++) {
      const st = this.slots[i].state;
      if (st === 'STROLL') strolling++;
      else if (st === 'FLEE') fleeing++;
      else ragdoll++;
    }

    this.debugState.activeCount = this.slots.length;
    this.debugState.strollingCount = strolling;
    this.debugState.fleeingCount = fleeing;
    this.debugState.ragdollCount = ragdoll;
    return this.debugState;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    if (this.unsubGunshot) {
      this.unsubGunshot();
      this.unsubGunshot = null;
    }
    if (this.unsubExplosion) {
      this.unsubExplosion();
      this.unsubExplosion = null;
    }

    const meshes = [
      this.headMesh,
      this.torsoMesh,
      this.leftArmMesh,
      this.rightArmMesh,
      this.leftLegMesh,
      this.rightLegMesh,
    ];
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      if (m) {
        this.engine.scene.remove(m);
        m.geometry.dispose();
      }
    }
    this.headMesh = null;
    this.torsoMesh = null;
    this.leftArmMesh = null;
    this.rightArmMesh = null;
    this.leftLegMesh = null;
    this.rightLegMesh = null;

    if (this.sharedMaterial) {
      this.sharedMaterial.dispose();
      this.sharedMaterial = null;
    }

    const world = this.engine.physics.world;
    for (let i = 0; i < this.slots.length; i++) {
      world.removeRigidBody(this.slots[i].standingBody);
    }
    this.slots.length = 0;
    this.standingColliderToPed.clear();
    this.ragdollSystem.dispose();
  }

  private nextRand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 0x100000000;
  }

  private buildPathNetwork(data: PedestrianPathsData): void {
    this.paths.length = 0;
    this.promenadePathIndices.length = 0;
    this.sidewalkPathIndices.length = 0;

    const addPolyline = (
      pts: Point2D[],
      isLoop: boolean,
      isPromenade: boolean
    ): void => {
      if (pts.length < 2) return;
      const segLengths: number[] = [];
      const segTx: number[] = [];
      const segTz: number[] = [];
      const segNx: number[] = [];
      const segNz: number[] = [];
      let totalLength = 0;

      const count = isLoop ? pts.length : pts.length - 1;
      for (let i = 0; i < count; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        segLengths.push(len);
        totalLength += len;
        if (len > 1e-4) {
          const tx = dx / len;
          const tz = dz / len;
          segTx.push(tx);
          segTz.push(tz);
          segNx.push(-tz);
          segNz.push(tx);
        } else {
          segTx.push(0);
          segTz.push(-1);
          segNx.push(1);
          segNz.push(0);
        }
      }

      if (totalLength < 4) return;
      const idx = this.paths.length;
      this.paths.push({
        points: pts,
        segLengths,
        segTx,
        segTz,
        segNx,
        segNz,
        totalLength,
        isLoop,
        isPromenade,
      });
      if (isPromenade) {
        this.promenadePathIndices.push(idx);
      } else {
        this.sidewalkPathIndices.push(idx);
      }
    };

    for (let i = 0; i < data.promenades.length; i++) {
      addPolyline(data.promenades[i], false, true);
    }
    for (let i = 0; i < data.plazas.length; i++) {
      addPolyline(data.plazas[i], true, true);
    }
    for (let i = 0; i < data.sidewalks.length; i++) {
      addPolyline(data.sidewalks[i], false, false);
    }
  }

  private createInstancedParts(): void {
    this.sharedMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.05,
    });

    const headGeom = new THREE.BoxGeometry(0.25, 0.25, 0.25);
    const torsoGeom = new THREE.BoxGeometry(0.4, 0.58, 0.22);
    const leftArmGeom = new THREE.BoxGeometry(0.12, 0.5, 0.12);
    leftArmGeom.translate(0, -0.21, 0);
    const rightArmGeom = new THREE.BoxGeometry(0.12, 0.5, 0.12);
    rightArmGeom.translate(0, -0.21, 0);
    const leftLegGeom = new THREE.BoxGeometry(0.15, 0.72, 0.15);
    leftLegGeom.translate(0, -0.36, 0);
    const rightLegGeom = new THREE.BoxGeometry(0.15, 0.72, 0.15);
    rightLegGeom.translate(0, -0.36, 0);

    const makeMesh = (
      name: string,
      geom: THREE.BufferGeometry,
      castShadow: boolean
    ): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(
        geom,
        this.sharedMaterial!,
        TARGET_ACTIVE_PEDS
      );
      mesh.name = name;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = TARGET_ACTIVE_PEDS;
      this.engine.scene.add(mesh);
      return mesh;
    };

    this.headMesh = makeMesh('crowd_heads', headGeom, false);
    this.torsoMesh = makeMesh('crowd_torsos', torsoGeom, true);
    this.leftArmMesh = makeMesh('crowd_left_arms', leftArmGeom, false);
    this.rightArmMesh = makeMesh('crowd_right_arms', rightArmGeom, false);
    this.leftLegMesh = makeMesh('crowd_left_legs', leftLegGeom, false);
    this.rightLegMesh = makeMesh('crowd_right_legs', rightLegGeom, false);
  }

  private spawnInitialPopulation(): void {
    const spawnPt = this.chunkStreamer.getManifest().spawnPoint;
    const { world, rapier } = this.engine.physics;

    for (let i = 0; i < TARGET_ACTIVE_PEDS; i++) {
      const preferPromenade = i % 2 === 0;
      // Ensure first 12 pedestrians spawn close (10..55m) along Marine Drive promenade/sidewalks
      const minDist = i < 12 ? 10 : 20;
      const maxDist = i < 12 ? 55 : 300;
      const placement = this.pickPathPointNear(
        spawnPt.x,
        spawnPt.z,
        minDist,
        maxDist,
        preferPromenade
      );

      const bodyDesc = rapier.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(
          placement.x,
          placement.y + STANDING_COLLIDER_OFFSET_Y,
          placement.z
        )
        .setUserData({ kind: 'pedestrian', pedId: i });
      const body = world.createRigidBody(bodyDesc);

      const colDesc = rapier.ColliderDesc.capsule(
        STANDING_CAPSULE_HALF_H,
        STANDING_CAPSULE_RADIUS
      )
        .setSensor(false)
        .setCollisionGroups(PED_STANDING_GROUPS);
      const collider = world.createCollider(colDesc, body);
      this.standingColliderToPed.set(collider.handle, i);

      const slot: PedestrianSlot = {
        id: i,
        state: 'STROLL',
        x: placement.x,
        y: placement.y,
        z: placement.z,
        prevX: placement.x,
        prevY: placement.y,
        prevZ: placement.z,
        yaw: placement.yaw,
        speed: 1.2 + this.nextRand() * 0.5,
        fleeSpeed: 5.5 + this.nextRand() * 1.3,
        phase: this.nextRand() * Math.PI * 2,
        pathIdx: placement.pathIdx,
        segIdx: placement.segIdx,
        segDist: placement.segDist,
        dir: this.nextRand() < 0.5 ? 1 : -1,
        latOffset: placement.latOffset,
        fleeDirX: 1,
        fleeDirZ: 0,
        fleeTimer: 0,
        ragdollTimer: 0,
        ragdollSlot: -1,
        ragdollQuatX: 0,
        ragdollQuatY: 0,
        ragdollQuatZ: 0,
        ragdollQuatW: 1,
        fallVx: 0,
        fallVy: 0,
        fallVz: 0,
        hitCooldown: 0,
        standingBody: body,
        standingCollider: collider,
      };
      this.slots.push(slot);

      const skinHex = SKIN_PALETTE[i % SKIN_PALETTE.length];
      const shirtHex = SHIRT_PALETTE[(i * 3 + 1) % SHIRT_PALETTE.length];
      const pantsHex = PANTS_PALETTE[(i * 5 + 2) % PANTS_PALETTE.length];

      this.scratchColor.setHex(skinHex);
      this.headMesh?.setColorAt(i, this.scratchColor);

      this.scratchColor.setHex(shirtHex);
      this.torsoMesh?.setColorAt(i, this.scratchColor);
      this.leftArmMesh?.setColorAt(i, this.scratchColor);
      this.rightArmMesh?.setColorAt(i, this.scratchColor);

      this.scratchColor.setHex(pantsHex);
      this.leftLegMesh?.setColorAt(i, this.scratchColor);
      this.rightLegMesh?.setColorAt(i, this.scratchColor);
    }

    if (this.headMesh?.instanceColor) this.headMesh.instanceColor.needsUpdate = true;
    if (this.torsoMesh?.instanceColor) this.torsoMesh.instanceColor.needsUpdate = true;
    if (this.leftArmMesh?.instanceColor) this.leftArmMesh.instanceColor.needsUpdate = true;
    if (this.rightArmMesh?.instanceColor) this.rightArmMesh.instanceColor.needsUpdate = true;
    if (this.leftLegMesh?.instanceColor) this.leftLegMesh.instanceColor.needsUpdate = true;
    if (this.rightLegMesh?.instanceColor) this.rightLegMesh.instanceColor.needsUpdate = true;

    world.propagateModifiedBodyPositionsToColliders();
  }

  private pickPathPointNear(
    focusX: number,
    focusZ: number,
    minDistM: number,
    maxDistM: number,
    preferPromenade: boolean
  ): {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pathIdx: number;
    segIdx: number;
    segDist: number;
    latOffset: number;
  } {
    const minSq = minDistM * minDistM;
    const maxSq = maxDistM * maxDistM;
    const primaryPool = preferPromenade
      ? this.promenadePathIndices
      : this.sidewalkPathIndices;
    const secondaryPool = preferPromenade
      ? this.sidewalkPathIndices
      : this.promenadePathIndices;

    const pools: readonly number[][] = [primaryPool, secondaryPool];

    for (let pass = 0; pass < 2; pass++) {
      const targetMinSq = pass === 0 ? minSq : 9;
      const targetMaxSq = pass === 0 ? maxSq : 420 * 420;

      for (let p = 0; p < pools.length; p++) {
        const pool = pools[p];
        if (pool.length === 0) continue;

        for (let attempt = 0; attempt < 90; attempt++) {
          const pathIdx = pool[Math.floor(this.nextRand() * pool.length)];
          const path = this.paths[pathIdx];
          if (path.segLengths.length === 0) continue;

          const segIdx = Math.floor(this.nextRand() * path.segLengths.length);
          const segLen = path.segLengths[segIdx];
          if (segLen < 0.5) continue;

          const segDist = this.nextRand() * segLen;
          const a = path.points[segIdx];
          const tx = path.segTx[segIdx];
          const tz = path.segTz[segIdx];
          const nx = path.segNx[segIdx];
          const nz = path.segNz[segIdx];
          const maxLat = path.isPromenade ? 1.8 : 0.7;
          const latOffset = (this.nextRand() * 2 - 1) * maxLat;

          const x = a[0] + tx * segDist + nx * latOffset;
          const z = a[1] + tz * segDist + nz * latOffset;
          const dx = x - focusX;
          const dz = z - focusZ;
          const d2 = dx * dx + dz * dz;
          if (d2 < targetMinSq || d2 > targetMaxSq) continue;
          if (this.oceanAndCoast.isOverSea(x, z)) continue;

          const y = path.isPromenade ? 0.05 : 0.0;
          const yaw = Math.atan2(-tx, -tz);
          return { x, y, z, yaw, pathIdx, segIdx, segDist, latOffset };
        }
      }
    }

    // Fallback to spawnPoint area
    const fallbackNode = this.chunkStreamer.findNearestRoadNode(focusX, focusZ);
    const fx = fallbackNode ? fallbackNode.x : this.chunkStreamer.getManifest().spawnPoint.x;
    const fz = fallbackNode ? fallbackNode.z : this.chunkStreamer.getManifest().spawnPoint.z;
    return {
      x: fx,
      y: 0.0,
      z: fz,
      yaw: 0,
      pathIdx: 0,
      segIdx: 0,
      segDist: 0,
      latOffset: 0,
    };
  }

  private stepStrollSlot(slot: PedestrianSlot, dt: number): void {
    if (this.paths.length === 0) return;
    const path = this.paths[slot.pathIdx % this.paths.length];
    if (path.segLengths.length === 0) return;

    let segIdx = slot.segIdx;
    if (segIdx >= path.segLengths.length) {
      segIdx = path.segLengths.length - 1;
    }

    let step = slot.speed * dt;
    while (step > 0) {
      const segLen = path.segLengths[segIdx];
      if (segLen < 1e-3) {
        if (slot.dir > 0) {
          if (segIdx < path.segLengths.length - 1) segIdx++;
          else if (path.isLoop) segIdx = 0;
          else {
            slot.dir = -1;
            break;
          }
        } else {
          if (segIdx > 0) segIdx--;
          else if (path.isLoop) segIdx = path.segLengths.length - 1;
          else {
            slot.dir = 1;
            break;
          }
        }
        continue;
      }

      if (slot.dir > 0) {
        const rem = segLen - slot.segDist;
        if (step <= rem) {
          slot.segDist += step;
          step = 0;
        } else {
          step -= rem;
          if (segIdx < path.segLengths.length - 1) {
            segIdx++;
            slot.segDist = 0;
          } else if (path.isLoop) {
            segIdx = 0;
            slot.segDist = 0;
          } else {
            slot.segDist = segLen;
            slot.dir = -1;
            step = 0;
          }
        }
      } else {
        if (step <= slot.segDist) {
          slot.segDist -= step;
          step = 0;
        } else {
          step -= slot.segDist;
          if (segIdx > 0) {
            segIdx--;
            slot.segDist = path.segLengths[segIdx];
          } else if (path.isLoop) {
            segIdx = path.segLengths.length - 1;
            slot.segDist = path.segLengths[segIdx];
          } else {
            slot.segDist = 0;
            slot.dir = 1;
            step = 0;
          }
        }
      }
    }

    slot.segIdx = segIdx;
    const a = path.points[segIdx];
    const tx = path.segTx[segIdx];
    const tz = path.segTz[segIdx];
    const nx = path.segNx[segIdx];
    const nz = path.segNz[segIdx];

    const candX = a[0] + tx * slot.segDist + nx * slot.latOffset;
    const candZ = a[1] + tz * slot.segDist + nz * slot.latOffset;

    if (!this.oceanAndCoast.isOverSea(candX, candZ)) {
      slot.x = candX;
      slot.z = candZ;
    } else {
      slot.dir = slot.dir === 1 ? -1 : 1;
    }
    slot.y = path.isPromenade ? 0.05 : 0.0;
    slot.yaw = Math.atan2(-(tx * slot.dir), -(tz * slot.dir));
  }

  private stepFleeSlot(slot: PedestrianSlot, dt: number): void {
    const stepDist = slot.fleeSpeed * dt;
    let dirX = slot.fleeDirX;
    let dirZ = slot.fleeDirZ;

    // Obstacle ray probe against buildings/seawall
    this.scratchRayOrigin.set(slot.x, slot.y + 0.8, slot.z);
    this.scratchRayDir.set(dirX, 0, dirZ);
    const wallHit = this.engine.physics.castRay(
      this.scratchRayOrigin,
      this.scratchRayDir,
      0.9,
      PED_WALL_PROBE_GROUPS,
      undefined,
      true
    );
    if (wallHit) {
      // Deflect laterally along tangent
      const altX = -dirZ;
      const altZ = dirX;
      if (!this.oceanAndCoast.isOverSea(slot.x + altX * 1.5, slot.z + altZ * 1.5)) {
        dirX = altX;
        dirZ = altZ;
      } else {
        dirX = -altX;
        dirZ = -altZ;
      }
      slot.fleeDirX = dirX;
      slot.fleeDirZ = dirZ;
    }

    let nextX = slot.x + dirX * stepDist;
    let nextZ = slot.z + dirZ * stepDist;

    // Sea-avoidance guard: never flee into the Arabian Sea
    if (this.oceanAndCoast.isOverSea(nextX, nextZ)) {
      // Try +90 deg, -90 deg, inland +X, or reverse
      const cand1X = -dirZ;
      const cand1Z = dirX;
      const cand2X = dirZ;
      const cand2Z = -dirX;
      if (!this.oceanAndCoast.isOverSea(slot.x + cand1X * stepDist * 2, slot.z + cand1Z * stepDist * 2)) {
        dirX = cand1X;
        dirZ = cand1Z;
      } else if (!this.oceanAndCoast.isOverSea(slot.x + cand2X * stepDist * 2, slot.z + cand2Z * stepDist * 2)) {
        dirX = cand2X;
        dirZ = cand2Z;
      } else if (!this.oceanAndCoast.isOverSea(slot.x + stepDist * 2, slot.z)) {
        dirX = 1;
        dirZ = 0;
      } else {
        dirX = -dirX;
        dirZ = -dirZ;
      }
      slot.fleeDirX = dirX;
      slot.fleeDirZ = dirZ;
      nextX = slot.x + dirX * stepDist;
      nextZ = slot.z + dirZ * stepDist;
    }

    if (!this.oceanAndCoast.isOverSea(nextX, nextZ)) {
      slot.x = nextX;
      slot.z = nextZ;
    }
    slot.yaw = Math.atan2(-dirX, -dirZ);
  }

  private attachSlotToNearestPath(slot: PedestrianSlot): void {
    if (this.paths.length === 0) return;

    let bestPathIdx = slot.pathIdx;
    let bestSegIdx = 0;
    let bestSegDist = 0;
    let bestD2 = Infinity;

    for (let pi = 0; pi < this.paths.length; pi++) {
      const path = this.paths[pi];
      for (let si = 0; si < path.segLengths.length; si++) {
        const len = path.segLengths[si];
        if (len < 1e-3) continue;
        const a = path.points[si];
        const tx = path.segTx[si];
        const tz = path.segTz[si];
        const proj = clamp((slot.x - a[0]) * tx + (slot.z - a[1]) * tz, 0, len);
        const px = a[0] + tx * proj;
        const pz = a[1] + tz * proj;
        const dx = slot.x - px;
        const dz = slot.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestPathIdx = pi;
          bestSegIdx = si;
          bestSegDist = proj;
        }
      }
    }

    slot.pathIdx = bestPathIdx;
    slot.segIdx = bestSegIdx;
    slot.segDist = bestSegDist;
  }

  private enterRagdoll(
    slot: PedestrianSlot,
    vx: number,
    vy: number,
    vz: number
  ): void {
    slot.state = 'RAGDOLL';
    slot.ragdollTimer = 3.5;
    slot.hitCooldown = 0.25;
    slot.standingCollider.setEnabled(false);
    slot.standingBody.setEnabled(false);

    const angX = (this.nextRand() - 0.5) * 10;
    const angY = (this.nextRand() - 0.5) * 8;
    const angZ = (this.nextRand() - 0.5) * 10;

    const ragIdx = this.ragdollSystem.activate(
      slot.id,
      slot.x,
      slot.y,
      slot.z,
      vx,
      vy,
      vz,
      angX,
      angY,
      angZ
    );
    slot.ragdollSlot = ragIdx;
    if (ragIdx === -1) {
      slot.fallVx = clamp(vx, -22, 22);
      slot.fallVy = clamp(vy, -22, 22);
      slot.fallVz = clamp(vz, -22, 22);
    }
    slot.ragdollQuatX = 0;
    slot.ragdollQuatY = 0;
    slot.ragdollQuatZ = 0;
    slot.ragdollQuatW = 1;
  }

  private recoverSlotToStroll(
    slot: PedestrianSlot,
    slotIndex: number,
    focusX: number,
    focusZ: number,
    minDistM: number,
    maxDistM: number
  ): void {
    if (slot.ragdollSlot !== -1) {
      this.ragdollSystem.release(slot.ragdollSlot);
      slot.ragdollSlot = -1;
    }

    const placement = this.pickPathPointNear(
      focusX,
      focusZ,
      minDistM,
      maxDistM,
      slotIndex % 2 === 0
    );

    slot.state = 'STROLL';
    slot.x = placement.x;
    slot.y = placement.y;
    slot.z = placement.z;
    slot.prevX = placement.x;
    slot.prevY = placement.y;
    slot.prevZ = placement.z;
    slot.yaw = placement.yaw;
    slot.pathIdx = placement.pathIdx;
    slot.segIdx = placement.segIdx;
    slot.segDist = placement.segDist;
    slot.latOffset = placement.latOffset;
    slot.fleeTimer = 0;
    slot.ragdollTimer = 0;
    slot.hitCooldown = 0.25;

    this.scratchRapierVec.x = placement.x;
    this.scratchRapierVec.y = placement.y + STANDING_COLLIDER_OFFSET_Y;
    this.scratchRapierVec.z = placement.z;
    slot.standingBody.setEnabled(true);
    slot.standingCollider.setEnabled(true);
    slot.standingBody.setTranslation(this.scratchRapierVec, true);
    slot.standingBody.setNextKinematicTranslation(this.scratchRapierVec);
  }

  private handleGunshotEvent(origin: Vec3Tuple, direction: Vec3Tuple): void {
    const ox = origin[0];
    const oy = origin[1];
    const oz = origin[2];

    const dLen = Math.hypot(direction[0], direction[1], direction[2]) || 1;
    const rdx = direction[0] / dLen;
    const rdy = direction[1] / dLen;
    const rdz = direction[2] / dLen;

    const soundSq = GUNSHOT_PANIC_RADIUS * GUNSHOT_PANIC_RADIUS;
    const raySq = GUNSHOT_RAY_PANIC_RADIUS * GUNSHOT_RAY_PANIC_RADIUS;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.state === 'RAGDOLL') continue;

      const px = slot.x - ox;
      const py = slot.y + 0.9 - oy;
      const pz = slot.z - oz;
      const distSq = px * px + py * py + pz * pz;

      let shouldFlee = distSq <= soundSq;
      if (!shouldFlee) {
        const proj = px * rdx + py * rdy + pz * rdz;
        if (proj > 0 && proj < 110) {
          const cx = px - rdx * proj;
          const cy = py - rdy * proj;
          const cz = pz - rdz * proj;
          if (cx * cx + cy * cy + cz * cz <= raySq) {
            shouldFlee = true;
          }
        }
      }

      if (shouldFlee) {
        let fx = slot.x - ox;
        let fz = slot.z - oz;
        const fLen = Math.hypot(fx, fz);
        if (fLen > 1e-4) {
          fx /= fLen;
          fz /= fLen;
        } else {
          fx = 1;
          fz = 0;
        }
        slot.state = 'FLEE';
        slot.fleeDirX = fx;
        slot.fleeDirZ = fz;
        slot.fleeTimer = 7.0;
      }
    }
  }

  private triggerPanicAround(
    cx: number,
    cz: number,
    radius: number,
    durationSec: number
  ): void {
    const rSq = radius * radius;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.state === 'RAGDOLL') continue;

      const dx = slot.x - cx;
      const dz = slot.z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq > rSq) continue;

      const d = Math.sqrt(dSq);
      slot.state = 'FLEE';
      slot.fleeDirX = d > 1e-4 ? dx / d : 1;
      slot.fleeDirZ = d > 1e-4 ? dz / d : 0;
      slot.fleeTimer = Math.max(slot.fleeTimer, durationSec);
    }
  }

  private applyExplosionInternal(
    origin: THREE.Vector3,
    radius: number,
    impulseStrength: number
  ): void {
    const fleeRadius = Math.max(radius, 1);
    const ragdollRadius = Math.min(EXPLOSION_RAGDOLL_RADIUS, fleeRadius);
    const fleeRadiusSq = fleeRadius * fleeRadius;
    const ragdollRadiusSq = ragdollRadius * ragdollRadius;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const dx = slot.x - origin.x;
      const dy = slot.y + 0.9 - origin.y;
      const dz = slot.z - origin.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > fleeRadiusSq) continue;

      const dist = Math.sqrt(dSq);
      if (dSq <= ragdollRadiusSq) {
        if (slot.hitCooldown > 0 && slot.state === 'RAGDOLL') {
          continue;
        }
        const falloff = 1 - clamp(dist / Math.max(1, ragdollRadius), 0, 1);
        const speed = clamp(impulseStrength * (0.45 + 0.55 * falloff), 6, 22);

        let dirX = dist > 1e-4 ? dx / dist : 0;
        let dirY = dist > 1e-4 ? dy / dist : 1;
        let dirZ = dist > 1e-4 ? dz / dist : 0;
        dirY = Math.max(0.35, dirY);
        const nLen = Math.hypot(dirX, dirY, dirZ) || 1;
        dirX /= nLen;
        dirY /= nLen;
        dirZ /= nLen;

        this.enterRagdoll(slot, dirX * speed, dirY * speed, dirZ * speed);
      } else if (slot.state !== 'RAGDOLL') {
        const horizDist = Math.hypot(dx, dz);
        slot.state = 'FLEE';
        slot.fleeDirX = horizDist > 1e-4 ? dx / horizDist : 1;
        slot.fleeDirZ = horizDist > 1e-4 ? dz / horizDist : 0;
        slot.fleeTimer = Math.max(slot.fleeTimer, 8.0);
      }
    }
  }

  private syncInstancedMeshes(alpha: number): void {
    if (
      !this.headMesh ||
      !this.torsoMesh ||
      !this.leftArmMesh ||
      !this.rightArmMesh ||
      !this.leftLegMesh ||
      !this.rightLegMesh
    ) {
      return;
    }

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];

      if (slot.state === 'RAGDOLL') {
        const cx = slot.prevX + (slot.x - slot.prevX) * alpha;
        const cy = slot.prevY + (slot.y - slot.prevY) * alpha + 0.9;
        const cz = slot.prevZ + (slot.z - slot.prevZ) * alpha;

        this.scratchBaseQuat.set(
          slot.ragdollQuatX,
          slot.ragdollQuatY,
          slot.ragdollQuatZ,
          slot.ragdollQuatW
        );

        // Torso
        this.scratchPartPos.set(cx, cy, cz);
        this.scratchMat.compose(
          this.scratchPartPos,
          this.scratchBaseQuat,
          this.scratchScale
        );
        this.torsoMesh.setMatrixAt(i, this.scratchMat);

        // Head
        this.scratchOffset
          .set(0, 0.44, 0)
          .applyQuaternion(this.scratchBaseQuat)
          .add(this.scratchPartPos);
        this.scratchMat.compose(
          this.scratchOffset,
          this.scratchBaseQuat,
          this.scratchScale
        );
        this.headMesh.setMatrixAt(i, this.scratchMat);

        // Left Arm
        this.scratchOffset
          .set(-0.27, 0.23, 0)
          .applyQuaternion(this.scratchBaseQuat)
          .add(this.scratchPartPos);
        this.scratchPartQuat.multiplyQuaternions(
          this.scratchBaseQuat,
          this.scratchSplayArmLeft
        );
        this.scratchMat.compose(
          this.scratchOffset,
          this.scratchPartQuat,
          this.scratchScale
        );
        this.leftArmMesh.setMatrixAt(i, this.scratchMat);

        // Right Arm
        this.scratchOffset
          .set(0.27, 0.23, 0)
          .applyQuaternion(this.scratchBaseQuat)
          .add(this.scratchPartPos);
        this.scratchPartQuat.multiplyQuaternions(
          this.scratchBaseQuat,
          this.scratchSplayArmRight
        );
        this.scratchMat.compose(
          this.scratchOffset,
          this.scratchPartQuat,
          this.scratchScale
        );
        this.rightArmMesh.setMatrixAt(i, this.scratchMat);

        // Left Leg
        this.scratchOffset
          .set(-0.1, -0.29, 0)
          .applyQuaternion(this.scratchBaseQuat)
          .add(this.scratchPartPos);
        this.scratchPartQuat.multiplyQuaternions(
          this.scratchBaseQuat,
          this.scratchSplayLeg
        );
        this.scratchMat.compose(
          this.scratchOffset,
          this.scratchPartQuat,
          this.scratchScale
        );
        this.leftLegMesh.setMatrixAt(i, this.scratchMat);

        // Right Leg
        this.scratchOffset
          .set(0.1, -0.29, 0)
          .applyQuaternion(this.scratchBaseQuat)
          .add(this.scratchPartPos);
        this.scratchPartQuat.multiplyQuaternions(
          this.scratchBaseQuat,
          this.scratchSplayLeg
        );
        this.scratchMat.compose(
          this.scratchOffset,
          this.scratchPartQuat,
          this.scratchScale
        );
        this.rightLegMesh.setMatrixAt(i, this.scratchMat);
        continue;
      }

      const fx = slot.prevX + (slot.x - slot.prevX) * alpha;
      const fy = slot.prevY + (slot.y - slot.prevY) * alpha;
      const fz = slot.prevZ + (slot.z - slot.prevZ) * alpha;

      this.scratchBaseQuat.setFromAxisAngle(UP_Y, slot.yaw);
      const amp = slot.state === 'FLEE' ? 0.8 : 0.48;
      const swing = Math.sin(slot.phase) * amp;

      // Torso
      this.scratchPartPos.set(fx, fy + 1.01, fz);
      this.scratchMat.compose(
        this.scratchPartPos,
        this.scratchBaseQuat,
        this.scratchScale
      );
      this.torsoMesh.setMatrixAt(i, this.scratchMat);

      // Head
      this.scratchPartPos.set(fx, fy + 1.45, fz);
      this.scratchMat.compose(
        this.scratchPartPos,
        this.scratchBaseQuat,
        this.scratchScale
      );
      this.headMesh.setMatrixAt(i, this.scratchMat);

      // Left Arm (opposite right leg)
      this.scratchOffset
        .set(-0.27, 1.24, 0)
        .applyQuaternion(this.scratchBaseQuat);
      this.scratchPartPos.set(
        fx + this.scratchOffset.x,
        fy + this.scratchOffset.y,
        fz + this.scratchOffset.z
      );
      this.scratchSwingQuat.setFromAxisAngle(RIGHT_X, -swing * 0.85);
      this.scratchPartQuat.multiplyQuaternions(
        this.scratchBaseQuat,
        this.scratchSwingQuat
      );
      this.scratchMat.compose(
        this.scratchPartPos,
        this.scratchPartQuat,
        this.scratchScale
      );
      this.leftArmMesh.setMatrixAt(i, this.scratchMat);

      // Right Arm
      this.scratchOffset
        .set(0.27, 1.24, 0)
        .applyQuaternion(this.scratchBaseQuat);
      this.scratchPartPos.set(
        fx + this.scratchOffset.x,
        fy + this.scratchOffset.y,
        fz + this.scratchOffset.z
      );
      this.scratchSwingQuat.setFromAxisAngle(RIGHT_X, swing * 0.85);
      this.scratchPartQuat.multiplyQuaternions(
        this.scratchBaseQuat,
        this.scratchSwingQuat
      );
      this.scratchMat.compose(
        this.scratchPartPos,
        this.scratchPartQuat,
        this.scratchScale
      );
      this.rightArmMesh.setMatrixAt(i, this.scratchMat);

      // Left Leg
      this.scratchOffset
        .set(-0.1, 0.72, 0)
        .applyQuaternion(this.scratchBaseQuat);
      this.scratchPartPos.set(
        fx + this.scratchOffset.x,
        fy + this.scratchOffset.y,
        fz + this.scratchOffset.z
      );
      this.scratchSwingQuat.setFromAxisAngle(RIGHT_X, swing);
      this.scratchPartQuat.multiplyQuaternions(
        this.scratchBaseQuat,
        this.scratchSwingQuat
      );
      this.scratchMat.compose(
        this.scratchPartPos,
        this.scratchPartQuat,
        this.scratchScale
      );
      this.leftLegMesh.setMatrixAt(i, this.scratchMat);

      // Right Leg
      this.scratchOffset
        .set(0.1, 0.72, 0)
        .applyQuaternion(this.scratchBaseQuat);
      this.scratchPartPos.set(
        fx + this.scratchOffset.x,
        fy + this.scratchOffset.y,
        fz + this.scratchOffset.z
      );
      this.scratchSwingQuat.setFromAxisAngle(RIGHT_X, -swing);
      this.scratchPartQuat.multiplyQuaternions(
        this.scratchBaseQuat,
        this.scratchSwingQuat
      );
      this.scratchMat.compose(
        this.scratchPartPos,
        this.scratchPartQuat,
        this.scratchScale
      );
      this.rightLegMesh.setMatrixAt(i, this.scratchMat);
    }

    const count = this.slots.length;
    this.headMesh.count = count;
    this.torsoMesh.count = count;
    this.leftArmMesh.count = count;
    this.rightArmMesh.count = count;
    this.leftLegMesh.count = count;
    this.rightLegMesh.count = count;

    this.headMesh.instanceMatrix.needsUpdate = true;
    this.torsoMesh.instanceMatrix.needsUpdate = true;
    this.leftArmMesh.instanceMatrix.needsUpdate = true;
    this.rightArmMesh.instanceMatrix.needsUpdate = true;
    this.leftLegMesh.instanceMatrix.needsUpdate = true;
    this.rightLegMesh.instanceMatrix.needsUpdate = true;
  }
}
