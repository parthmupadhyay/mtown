import RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import { FIXED_DT, type IPhysicsWorld } from './types';

export function normalizeRayFilterGroups(filterGroups: number): number {
  const u = filterGroups >>> 0;
  return (u >>> 16) === 0 ? (((0xffff << 16) | (u & 0xffff)) >>> 0) : u;
}

export class PhysicsWorld implements IPhysicsWorld {
  readonly rapier = RAPIER;

  private _world: RAPIER.World | null = null;
  private _eventQueue: RAPIER.EventQueue | null = null;
  private scratchRay: RAPIER.Ray | null = null;
  private initPromise: Promise<void> | null = null;

  get world(): RAPIER.World {
    if (!this._world) {
      throw new Error('PhysicsWorld not initialized. Call await physics.init() first.');
    }
    return this._world;
  }

  getEventQueue(): RAPIER.EventQueue | null {
    return this._eventQueue;
  }

  async init(): Promise<void> {
    if (this._world) {
      return;
    }
    if (!this.initPromise) {
      this.initPromise = this.initInternal();
    }
    await this.initPromise;
  }

  private async initInternal(): Promise<void> {
    await RAPIER.init();
    if (this._world) {
      return;
    }
    this._world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this._world.timestep = FIXED_DT;
    this._eventQueue = new RAPIER.EventQueue(true);
    this.scratchRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  step(fixedDt: number): void {
    if (!this._world || !this._eventQueue) {
      return;
    }
    if (this._world.timestep !== fixedDt) {
      this._world.timestep = fixedDt;
    }
    this._world.step(this._eventQueue);
  }

  castRay(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxToi: number,
    filterGroups: number,
    excludeCollider?: RAPIER.Collider,
    solid = true
  ): RAPIER.RayColliderHit | null {
    if (!this._world || !this.prepareScratchRay(origin, dir)) {
      return null;
    }
    return this._world.castRay(
      this.scratchRay!,
      maxToi,
      solid,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      normalizeRayFilterGroups(filterGroups),
      excludeCollider
    );
  }

  castRayAndGetNormal(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxToi: number,
    filterGroups: number,
    excludeCollider?: RAPIER.Collider,
    solid = true
  ): RAPIER.RayColliderIntersection | null {
    if (!this._world || !this.prepareScratchRay(origin, dir)) {
      return null;
    }
    return this._world.castRayAndGetNormal(
      this.scratchRay!,
      maxToi,
      solid,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      normalizeRayFilterGroups(filterGroups),
      excludeCollider
    );
  }

  dispose(): void {
    if (this._eventQueue) {
      this._eventQueue.free();
      this._eventQueue = null;
    }
    if (this._world) {
      this._world.free();
      this._world = null;
    }
    this.scratchRay = null;
    this.initPromise = null;
  }

  private prepareScratchRay(origin: THREE.Vector3, dir: THREE.Vector3): boolean {
    if (!this.scratchRay) {
      return false;
    }
    const lenSq = dir.x * dir.x + dir.y * dir.y + dir.z * dir.z;
    if (lenSq <= 1e-12) {
      return false;
    }

    this.scratchRay.origin.x = origin.x;
    this.scratchRay.origin.y = origin.y;
    this.scratchRay.origin.z = origin.z;

    if (Math.abs(lenSq - 1) > 1e-6) {
      const invLen = 1 / Math.sqrt(lenSq);
      this.scratchRay.dir.x = dir.x * invLen;
      this.scratchRay.dir.y = dir.y * invLen;
      this.scratchRay.dir.z = dir.z * invLen;
    } else {
      this.scratchRay.dir.x = dir.x;
      this.scratchRay.dir.y = dir.y;
      this.scratchRay.dir.z = dir.z;
    }

    return true;
  }
}
