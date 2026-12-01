import type * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  CollisionGroup,
  makeCollisionGroups,
  type IEngine,
} from '../core/types';

const RAGDOLL_CAPSULE_HALF_HEIGHT = 0.45;
const RAGDOLL_CAPSULE_RADIUS = 0.28;
const MAX_RAGDOLL_SPEED_MS = 28;
const PARKED_Y = -120;

const RAGDOLL_COLLISION_GROUPS = makeCollisionGroups(
  CollisionGroup.PEDESTRIAN,
  CollisionGroup.WORLD_GROUND |
    CollisionGroup.WORLD_BUILDING |
    CollisionGroup.WORLD_SEAWALL |
    CollisionGroup.PROJECTILE
);

interface RagdollSlot {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  active: boolean;
  pedId: number;
  activatedSeq: number;
}

export class RagdollSystem {
  private readonly engine: IEngine;
  private readonly poolSize: number;
  private readonly slots: RagdollSlot[] = [];
  private readonly colliderToSlot = new Map<number, number>();

  private initialized = false;
  private disposed = false;
  private activationSeq = 0;

  // Pre-allocated Rapier scratch structs (zero heap allocation in hot paths)
  private readonly scratchVec: RAPIER.Vector = { x: 0, y: 0, z: 0 };
  private readonly scratchQuat: RAPIER.Rotation = { x: 0, y: 0, z: 0, w: 1 };
  private readonly zeroVec: RAPIER.Vector = { x: 0, y: 0, z: 0 };
  private readonly identityQuat: RAPIER.Rotation = { x: 0, y: 0, z: 0, w: 1 };

  constructor(engine: IEngine, poolSize = 32) {
    this.engine = engine;
    this.poolSize = poolSize;
  }

  init(): void {
    if (this.initialized || this.disposed) {
      return;
    }
    this.initialized = true;

    const { world, rapier } = this.engine.physics;
    for (let i = 0; i < this.poolSize; i++) {
      const bodyDesc = rapier.RigidBodyDesc.dynamic()
        .setTranslation(0, PARKED_Y - i * 2, 0)
        .setEnabled(false)
        .setLinearDamping(0.8)
        .setAngularDamping(1.1)
        .setUserData({ kind: 'ragdoll', slotIdx: i });

      const body = world.createRigidBody(bodyDesc);
      const colliderDesc = rapier.ColliderDesc.capsule(
        RAGDOLL_CAPSULE_HALF_HEIGHT,
        RAGDOLL_CAPSULE_RADIUS
      )
        .setSensor(false)
        .setRestitution(0.15)
        .setFriction(0.7)
        .setCollisionGroups(RAGDOLL_COLLISION_GROUPS);

      const collider = world.createCollider(colliderDesc, body);
      this.slots.push({
        body,
        collider,
        active: false,
        pedId: -1,
        activatedSeq: 0,
      });
      this.colliderToSlot.set(collider.handle, i);
    }
  }

  getPoolSize(): number {
    return this.slots.length;
  }

  getColliderHandle(slotIdx: number): number {
    if (slotIdx < 0 || slotIdx >= this.slots.length) {
      return -1;
    }
    return this.slots[slotIdx].collider.handle;
  }

  getSlotByColliderHandle(colliderHandle: number): number {
    const slotIdx = this.colliderToSlot.get(colliderHandle);
    return slotIdx === undefined ? -1 : slotIdx;
  }

  getPedId(slotIdx: number): number {
    if (slotIdx < 0 || slotIdx >= this.slots.length) {
      return -1;
    }
    return this.slots[slotIdx].pedId;
  }

  activate(
    pedId: number,
    feetX: number,
    feetY: number,
    feetZ: number,
    velX: number,
    velY: number,
    velZ: number,
    angX: number,
    angY: number,
    angZ: number
  ): number {
    if (!this.initialized || this.disposed || this.slots.length === 0) {
      return -1;
    }

    let chosenIdx = -1;
    for (let i = 0; i < this.slots.length; i++) {
      if (!this.slots[i].active) {
        chosenIdx = i;
        break;
      }
    }

    // If all 32 dynamic bodies are active, return -1 so caller uses bounded analytical fallback
    // without stealing an actively tumbling ragdoll.
    if (chosenIdx === -1) {
      return -1;
    }

    const slot = this.slots[chosenIdx];
    slot.active = true;
    slot.pedId = pedId;
    slot.activatedSeq = ++this.activationSeq;

    // Clamp linear velocity to prevent physics instability
    let vx = Number.isFinite(velX) ? velX : 0;
    let vy = Number.isFinite(velY) ? velY : 0;
    let vz = Number.isFinite(velZ) ? velZ : 0;
    const speedSq = vx * vx + vy * vy + vz * vz;
    if (speedSq > MAX_RAGDOLL_SPEED_MS * MAX_RAGDOLL_SPEED_MS) {
      const scale = MAX_RAGDOLL_SPEED_MS / Math.sqrt(speedSq);
      vx *= scale;
      vy *= scale;
      vz *= scale;
    }

    const body = slot.body;
    body.setEnabled(true);

    this.scratchVec.x = feetX;
    this.scratchVec.y = feetY + 0.9;
    this.scratchVec.z = feetZ;
    body.setTranslation(this.scratchVec, true);
    body.setRotation(this.identityQuat, true);

    this.scratchVec.x = vx;
    this.scratchVec.y = vy;
    this.scratchVec.z = vz;
    body.setLinvel(this.scratchVec, true);

    this.scratchVec.x = Number.isFinite(angX) ? angX : 0;
    this.scratchVec.y = Number.isFinite(angY) ? angY : 0;
    this.scratchVec.z = Number.isFinite(angZ) ? angZ : 0;
    body.setAngvel(this.scratchVec, true);
    body.wakeUp();

    return chosenIdx;
  }

  applyImpulse(
    slotIdx: number,
    velDeltaX: number,
    velDeltaY: number,
    velDeltaZ: number
  ): void {
    if (slotIdx < 0 || slotIdx >= this.slots.length) {
      return;
    }
    const slot = this.slots[slotIdx];
    if (!slot.active) {
      return;
    }

    const cur = slot.body.linvel(this.scratchVec);
    let vx = cur.x + (Number.isFinite(velDeltaX) ? velDeltaX : 0);
    let vy = cur.y + (Number.isFinite(velDeltaY) ? velDeltaY : 0);
    let vz = cur.z + (Number.isFinite(velDeltaZ) ? velDeltaZ : 0);
    const speedSq = vx * vx + vy * vy + vz * vz;
    if (speedSq > MAX_RAGDOLL_SPEED_MS * MAX_RAGDOLL_SPEED_MS) {
      const scale = MAX_RAGDOLL_SPEED_MS / Math.sqrt(speedSq);
      vx *= scale;
      vy *= scale;
      vz *= scale;
    }
    this.scratchVec.x = vx;
    this.scratchVec.y = vy;
    this.scratchVec.z = vz;
    slot.body.setLinvel(this.scratchVec, true);
    slot.body.wakeUp();
  }

  stepAndRead(
    slotIdx: number,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion
  ): boolean {
    if (slotIdx < 0 || slotIdx >= this.slots.length) {
      return false;
    }
    const slot = this.slots[slotIdx];
    if (!slot.active) {
      return false;
    }

    const t = slot.body.translation(this.scratchVec);
    const r = slot.body.rotation(this.scratchQuat);

    if (
      !Number.isFinite(t.x) ||
      !Number.isFinite(t.y) ||
      !Number.isFinite(t.z) ||
      !Number.isFinite(r.x) ||
      !Number.isFinite(r.y) ||
      !Number.isFinite(r.z) ||
      !Number.isFinite(r.w)
    ) {
      return false;
    }

    const clampedY = t.y < -10 ? -10 : t.y > 80 ? 80 : t.y;
    outPos.set(t.x, clampedY, t.z);
    outQuat.set(r.x, r.y, r.z, r.w);
    if (outQuat.lengthSq() > 1e-8) {
      outQuat.normalize();
    } else {
      outQuat.set(0, 0, 0, 1);
    }
    return true;
  }

  release(slotIdx: number): void {
    if (slotIdx < 0 || slotIdx >= this.slots.length) {
      return;
    }
    const slot = this.slots[slotIdx];
    if (!slot.active) {
      return;
    }

    slot.active = false;
    slot.pedId = -1;

    const body = slot.body;
    body.setLinvel(this.zeroVec, false);
    body.setAngvel(this.zeroVec, false);
    this.scratchVec.x = 0;
    this.scratchVec.y = PARKED_Y - slotIdx * 2;
    this.scratchVec.z = 0;
    body.setTranslation(this.scratchVec, false);
    body.setEnabled(false);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    const world = this.engine.physics.world;
    for (let i = 0; i < this.slots.length; i++) {
      world.removeRigidBody(this.slots[i].body);
    }
    this.slots.length = 0;
    this.colliderToSlot.clear();
    this.initialized = false;
  }
}
