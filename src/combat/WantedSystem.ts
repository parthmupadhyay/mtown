import * as THREE from 'three';
import {
  CollisionGroup,
  makeCollisionGroups,
  type EngineEventMap,
  type IAssetLoader,
  type IChunkStreamer,
  type IEngine,
  type IOceanAndCoast,
  type IPlayerController,
  type ITrafficManager,
  type IWantedSystem,
  type MTownDebugState,
  type PoliceUnitSnapshot,
  type RoadGraphData,
} from '../core/types';
import { TrafficManager } from '../vehicles/TrafficManager';
import { VehicleController } from '../vehicles/VehicleController';

const STAR_THRESHOLDS = [10, 45, 90, 145, 210] as const;
const TARGET_UNITS = [0, 1, 2, 3, 4, 5] as const;
const TARGET_ROADBLOCKS = [0, 0, 0, 0, 1, 2] as const;

const MAX_HEAT = 260;
const COOLDOWN_BEFORE_DECAY_SEC = 18;
const HEAT_DECAY_PER_SEC = 6;
const PURSUIT_POOL_SIZE = 6;
const ROADBLOCK_COUNT = 2;
const CONES_PER_ROADBLOCK = 4;
const MAX_CONES = ROADBLOCK_COUNT * CONES_PER_ROADBLOCK;
const MAX_PATH_NODES = 64;

const LOS_BUILDING_FILTER = makeCollisionGroups(
  0xffff,
  CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL
);
const PURSUIT_OBSTACLE_FILTER = makeCollisionGroups(
  0xffff,
  CollisionGroup.WORLD_BUILDING |
    CollisionGroup.WORLD_SEAWALL |
    CollisionGroup.VEHICLE_CHASSIS
);
const STUCK_CYCLES_BEFORE_RELOCATE = 2;

type PursuitSlotState = 'INACTIVE' | 'PURSUING' | 'HIJACKED';

interface PursuitSlot {
  index: number;
  vehicle: VehicleController;
  state: PursuitSlotState;
  pathNodes: Int32Array;
  pathLen: number;
  pathCursor: number;
  repathTimer: number;
  stuckTimer: number;
  stuckCycles: number;
  unstuckTimer: number;
  lastSteer: number;
  explodedTimer: number;
  snapshot: PoliceUnitSnapshot;
}

interface RoadblockSlot {
  active: boolean;
  vehicles: [VehicleController, VehicleController];
  hijacked: [boolean, boolean];
  centerX: number;
  centerZ: number;
  dirX: number;
  dirZ: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class WantedSystem implements IWantedSystem {
  private readonly engine: IEngine;
  private readonly assetLoader: IAssetLoader;
  private readonly chunkStreamer: IChunkStreamer;
  private readonly oceanAndCoast: IOceanAndCoast;
  private readonly trafficManager: ITrafficManager;
  private readonly playerController: IPlayerController;

  private heat = 0;
  private wantedStars = 0;
  private timeSinceLastCrime = 0;
  private initialized = false;
  private disposed = false;

  // Flat CSR road graph for zero-allocation A*
  private nodeCount = 0;
  private nodeX = new Float32Array(0);
  private nodeZ = new Float32Array(0);
  private adjOffset = new Int32Array(0);
  private adjNeighbor = new Int32Array(0);
  private adjCost = new Float32Array(0);
  private readonly nodeIdToIdx = new Map<string, number>();

  // Pre-allocated A* scratch arrays
  private gScore = new Float32Array(0);
  private fScore = new Float32Array(0);
  private parentIdx = new Int32Array(0);
  private closed = new Uint8Array(0);
  private inOpen = new Uint8Array(0);
  private openHeap = new Int32Array(0);
  private heapPos = new Int32Array(0);
  private tempPath = new Int32Array(0);
  private heapSize = 0;

  private readonly pursuitPool: PursuitSlot[] = [];
  private readonly roadblocks: RoadblockSlot[] = [];
  private readonly enteredVehicleIds = new Set<string>();
  private readonly unsubs: Array<() => void> = [];

  private readonly coneGeom: THREE.ConeGeometry;
  private readonly coneMat: THREE.MeshStandardMaterial;
  private readonly coneMesh: THREE.InstancedMesh;

  // Zero-allocation scratch objects
  private readonly scratchPlayerPos = new THREE.Vector3();
  private readonly scratchPlayerVel = new THREE.Vector3();
  private readonly scratchUnitPos = new THREE.Vector3();
  private readonly scratchUnitQuat = new THREE.Quaternion();
  private readonly scratchForward = new THREE.Vector3();
  private readonly scratchOtherPos = new THREE.Vector3();
  private readonly scratchRayOrigin = new THREE.Vector3();
  private readonly scratchRayDir = new THREE.Vector3();
  private readonly scratchProbeDir = new THREE.Vector3();
  private readonly scratchConePos = new THREE.Vector3();
  private readonly scratchConeQuat = new THREE.Quaternion();
  private readonly scratchConeScale = new THREE.Vector3(1, 1, 1);
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchWantedPayload: EngineEventMap['WANTED_LEVEL_CHANGED'] = {
    level: 0,
    heat: 0,
  };
  private readonly scratchDebugState: MTownDebugState['police'] = {
    wantedStars: 0,
    heat: 0,
    activeUnits: 0,
    roadblockCount: 0,
    units: [],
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

    this.coneGeom = new THREE.ConeGeometry(0.22, 0.65, 8);
    this.coneGeom.translate(0, 0.325, 0);
    this.coneMat = new THREE.MeshStandardMaterial({
      color: 0xff6d00,
      emissive: 0x331100,
      roughness: 0.65,
      metalness: 0.1,
    });
    this.coneMesh = new THREE.InstancedMesh(
      this.coneGeom,
      this.coneMat,
      MAX_CONES
    );
    this.coneMesh.name = 'police_roadblock_cones';
    this.coneMesh.castShadow = false;
    this.coneMesh.receiveShadow = false;
    this.coneMesh.frustumCulled = false;
    this.coneMesh.count = 0;
    this.coneMesh.visible = false;
    engine.scene.add(this.coneMesh);
  }

  init(): void {
    if (this.initialized || this.disposed) return;
    this.initialized = true;

    const graph = this.chunkStreamer.getRoadGraph();
    this.buildFlatRoadGraph(graph);

    for (let i = 0; i < PURSUIT_POOL_SIZE; i++) {
      const vehicle = new VehicleController(this.engine, this.assetLoader, {
        id: `police_unit_${i}`,
        archetype: 'police',
        position: [0, -200 - i * 5, 0],
        yaw: 0,
        isPlayerControlled: false,
      });
      this.parkVehicle(vehicle, i);

      this.pursuitPool.push({
        index: i,
        vehicle,
        state: 'INACTIVE',
        pathNodes: new Int32Array(MAX_PATH_NODES),
        pathLen: 0,
        pathCursor: 0,
        repathTimer: i * 0.13,
        stuckTimer: 0,
        stuckCycles: 0,
        unstuckTimer: 0,
        lastSteer: 0,
        explodedTimer: 0,
        snapshot: {
          id: vehicle.id,
          position: [0, 0, 0],
          speed: 0,
          distanceToPlayer: 0,
        },
      });
    }

    for (let r = 0; r < ROADBLOCK_COUNT; r++) {
      const v0 = new VehicleController(this.engine, this.assetLoader, {
        id: `police_rb_${r * 2}`,
        archetype: 'police',
        position: [0, -240 - r * 10, 0],
        yaw: 0,
        isPlayerControlled: false,
      });
      const v1 = new VehicleController(this.engine, this.assetLoader, {
        id: `police_rb_${r * 2 + 1}`,
        archetype: 'police',
        position: [0, -245 - r * 10, 0],
        yaw: 0,
        isPlayerControlled: false,
      });
      this.parkVehicle(v0, 10 + r * 2);
      this.parkVehicle(v1, 11 + r * 2);

      this.roadblocks.push({
        active: false,
        vehicles: [v0, v1],
        hijacked: [false, false],
        centerX: 0,
        centerZ: 0,
        dirX: 0,
        dirZ: -1,
      });
    }

    const bus = this.engine.eventBus;
    this.unsubs.push(
      bus.on('GUNSHOT_FIRED', (evt) => {
        if (evt.isPlayer) this.addHeat(12);
      }),
      bus.on('VEHICLE_ENTERED', (evt) => {
        if (!this.enteredVehicleIds.has(evt.vehicleId)) {
          this.enteredVehicleIds.add(evt.vehicleId);
          this.addHeat(evt.archetype === 'police' ? 35 : 18);
        }
      }),
      bus.on('PEDESTRIAN_STRUCK', (evt) => {
        if (evt.byPlayer) this.addHeat(25);
      }),
      bus.on('EXPLOSION_TRIGGERED', (evt) => {
        if (evt.byPlayer) this.addHeat(40);
      }),
      bus.on('VEHICLE_EXPLODED', (evt) => {
        if (evt.byPlayer && evt.vehicleId.startsWith('police_')) {
          this.addHeat(25);
        }
      })
    );
  }

  getWantedStars(): number {
    return this.wantedStars;
  }

  getHeat(): number {
    return this.heat;
  }

  addHeat(amount: number): void {
    if (this.disposed || amount <= 0 || !Number.isFinite(amount)) return;
    this.heat = clamp(this.heat + amount, 0, MAX_HEAT);
    this.timeSinceLastCrime = 0;
    this.syncStarsFromHeat();
  }

  getDebugState(): MTownDebugState['police'] {
    this.playerController.getPosition(this.scratchPlayerPos);

    const unitsOut = this.scratchDebugState.units;
    unitsOut.length = 0;

    for (let i = 0; i < this.pursuitPool.length; i++) {
      const slot = this.pursuitPool[i];
      if (slot.state !== 'PURSUING') continue;

      slot.vehicle.getPosition(this.scratchUnitPos);
      const dist = Math.hypot(
        this.scratchUnitPos.x - this.scratchPlayerPos.x,
        this.scratchUnitPos.z - this.scratchPlayerPos.z
      );
      const snap = slot.snapshot;
      snap.position[0] = this.scratchUnitPos.x;
      snap.position[1] = this.scratchUnitPos.y;
      snap.position[2] = this.scratchUnitPos.z;
      snap.speed = slot.vehicle.getSpeedMs();
      snap.distanceToPlayer = dist;
      unitsOut.push(snap);
    }

    let rbCount = 0;
    for (let i = 0; i < this.roadblocks.length; i++) {
      if (this.roadblocks[i].active) rbCount++;
    }

    this.scratchDebugState.wantedStars = this.wantedStars;
    this.scratchDebugState.heat = this.heat;
    this.scratchDebugState.activeUnits = unitsOut.length;
    this.scratchDebugState.roadblockCount = rbCount;
    return this.scratchDebugState;
  }

  fixedUpdate(dt: number): void {
    if (!this.initialized || this.disposed) return;

    this.playerController.getPosition(this.scratchPlayerPos);
    this.playerController.getVelocity(this.scratchPlayerVel);
    this.timeSinceLastCrime += dt;

    // 1. Check for hijacked pursuit or roadblock vehicles
    let activePursuitCount = 0;
    let closestUnitDistSq = Infinity;

    for (let i = 0; i < this.pursuitPool.length; i++) {
      const slot = this.pursuitPool[i];
      if (slot.state === 'PURSUING') {
        if (slot.vehicle.isPlayerControlled) {
          slot.state = 'HIJACKED';
          continue;
        }
        activePursuitCount++;
        slot.vehicle.getPosition(this.scratchUnitPos);
        const dx = this.scratchUnitPos.x - this.scratchPlayerPos.x;
        const dz = this.scratchUnitPos.z - this.scratchPlayerPos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < closestUnitDistSq) closestUnitDistSq = d2;
      } else if (slot.state === 'HIJACKED') {
        if (!slot.vehicle.isPlayerControlled) {
          slot.vehicle.getPosition(this.scratchUnitPos);
          const dx = this.scratchUnitPos.x - this.scratchPlayerPos.x;
          const dz = this.scratchUnitPos.z - this.scratchPlayerPos.z;
          if (this.wantedStars === 0 || dx * dx + dz * dz > 160 * 160) {
            this.deactivatePursuitSlot(slot);
          }
        }
      }
    }

    for (let r = 0; r < this.roadblocks.length; r++) {
      const rb = this.roadblocks[r];
      for (let k = 0; k < 2; k++) {
        const v = rb.vehicles[k];
        if (v.isPlayerControlled) {
          rb.hijacked[k] = true;
        } else if (rb.hijacked[k]) {
          v.getPosition(this.scratchUnitPos);
          const dx = this.scratchUnitPos.x - this.scratchPlayerPos.x;
          const dz = this.scratchUnitPos.z - this.scratchPlayerPos.z;
          if (!rb.active || dx * dx + dz * dz > 160 * 160) {
            this.unregisterVehicle(v);
            this.parkVehicle(v, 10 + r * 2 + k);
            rb.hijacked[k] = false;
          }
        }
      }
    }

    // 2. Heat decay if player evades police (> 80m) for >= 18s
    if (
      this.heat > 0 &&
      this.timeSinceLastCrime >= COOLDOWN_BEFORE_DECAY_SEC &&
      closestUnitDistSq > 80 * 80
    ) {
      this.heat = Math.max(0, this.heat - HEAT_DECAY_PER_SEC * dt);
      this.syncStarsFromHeat();
    }

    const desiredUnits = TARGET_UNITS[this.wantedStars];
    const desiredRoadblocks = TARGET_ROADBLOCKS[this.wantedStars];

    // 3. Reconcile active pursuing units with star target
    if (activePursuitCount > desiredUnits) {
      for (
        let i = this.pursuitPool.length - 1;
        i >= 0 && activePursuitCount > desiredUnits;
        i--
      ) {
        const slot = this.pursuitPool[i];
        if (slot.state === 'PURSUING') {
          this.deactivatePursuitSlot(slot);
          activePursuitCount--;
        }
      }
    } else if (activePursuitCount < desiredUnits) {
      for (
        let i = 0;
        i < this.pursuitPool.length && activePursuitCount < desiredUnits;
        i++
      ) {
        const slot = this.pursuitPool[i];
        if (slot.state === 'INACTIVE') {
          if (this.activatePursuitSlot(slot)) {
            activePursuitCount++;
          }
        }
      }
    }

    // 4. Step pursuing Police Jeep AI (zero-alloc A* + <40m ramming + unstuck)
    const playerNearestIdx = this.findNearestNodeIdx(
      this.scratchPlayerPos.x,
      this.scratchPlayerPos.z
    );
    const playerOffRoadDist =
      playerNearestIdx >= 0
        ? Math.hypot(
            this.scratchPlayerPos.x - this.nodeX[playerNearestIdx],
            this.scratchPlayerPos.z - this.nodeZ[playerNearestIdx]
          )
        : 999;

    for (let i = 0; i < this.pursuitPool.length; i++) {
      const slot = this.pursuitPool[i];
      if (slot.state !== 'PURSUING') continue;
      this.stepPursuitUnit(slot, playerNearestIdx, playerOffRoadDist, dt);
    }

    // 5. Reconcile 4-star / 5-star angled roadblocks
    this.updateRoadblocks(desiredRoadblocks);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (let i = 0; i < this.unsubs.length; i++) {
      this.unsubs[i]();
    }
    this.unsubs.length = 0;

    for (let i = 0; i < this.pursuitPool.length; i++) {
      const slot = this.pursuitPool[i];
      if (slot.state !== 'INACTIVE') {
        this.unregisterVehicle(slot.vehicle);
      }
      slot.vehicle.dispose();
    }
    this.pursuitPool.length = 0;

    for (let i = 0; i < this.roadblocks.length; i++) {
      const rb = this.roadblocks[i];
      if (rb.active || rb.hijacked[0]) {
        this.unregisterVehicle(rb.vehicles[0]);
      }
      if (rb.active || rb.hijacked[1]) {
        this.unregisterVehicle(rb.vehicles[1]);
      }
      rb.vehicles[0].dispose();
      rb.vehicles[1].dispose();
    }
    this.roadblocks.length = 0;

    this.engine.scene.remove(this.coneMesh);
    this.coneGeom.dispose();
    this.coneMat.dispose();
  }

  private syncStarsFromHeat(): void {
    let stars = 0;
    for (let i = 0; i < STAR_THRESHOLDS.length; i++) {
      if (this.heat >= STAR_THRESHOLDS[i]) {
        stars = i + 1;
      }
    }
    if (stars !== this.wantedStars) {
      this.wantedStars = stars;
      this.scratchWantedPayload.level = stars;
      this.scratchWantedPayload.heat = this.heat;
      this.engine.eventBus.emit(
        'WANTED_LEVEL_CHANGED',
        this.scratchWantedPayload
      );
    }
  }

  private parkVehicle(v: VehicleController, indexOffset: number): void {
    v.setControls(0, 0, 0, false);
    v.asset.group.visible = false;
    const body = v.getRigidBody();
    body.setTranslation({ x: 0, y: -200 - indexOffset * 5, z: 0 }, false);
    body.setEnabled(false);
  }

  private registerVehicle(v: VehicleController): void {
    if (this.trafficManager instanceof TrafficManager) {
      this.trafficManager.registerExternalVehicle(v);
    }
  }

  private unregisterVehicle(v: VehicleController): void {
    if (this.trafficManager instanceof TrafficManager) {
      this.trafficManager.unregisterExternalVehicle(v);
    }
  }

  private activatePursuitSlot(slot: PursuitSlot): boolean {
    const nodeIdx = this.pickSpawnNodeIdx(65, 135);
    if (nodeIdx < 0) return false;

    const nx = this.nodeX[nodeIdx];
    const nz = this.nodeZ[nodeIdx];
    const yaw = Math.atan2(
      -(this.scratchPlayerPos.x - nx),
      -(this.scratchPlayerPos.z - nz)
    );

    const v = slot.vehicle;
    v.getRigidBody().setEnabled(true);
    v.repair();
    v.setPlayerControlled(false);
    v.setControls(0, 0, 0, false);
    v.setWorldPose(nx, v.getRestSpawnHeight(), nz, yaw);
    this.registerVehicle(v);

    slot.state = 'PURSUING';
    slot.pathLen = 0;
    slot.pathCursor = 0;
    slot.repathTimer = 0;
    slot.stuckTimer = 0;
    slot.stuckCycles = 0;
    slot.unstuckTimer = 0;
    slot.explodedTimer = 0;
    return true;
  }

  private deactivatePursuitSlot(slot: PursuitSlot): void {
    this.unregisterVehicle(slot.vehicle);
    this.parkVehicle(slot.vehicle, slot.index);
    slot.state = 'INACTIVE';
    slot.pathLen = 0;
    slot.pathCursor = 0;
    slot.stuckTimer = 0;
    slot.stuckCycles = 0;
    slot.unstuckTimer = 0;
    slot.explodedTimer = 0;
  }

  private stepPursuitUnit(
    slot: PursuitSlot,
    playerNearestIdx: number,
    playerOffRoadDist: number,
    dt: number
  ): void {
    const v = slot.vehicle;
    if (v.isExploded) {
      v.setControls(0, 0.6, 0, false);
      slot.explodedTimer += dt;
      if (slot.explodedTimer >= 8.0) {
        this.deactivatePursuitSlot(slot);
        if (this.wantedStars > 0) {
          this.activatePursuitSlot(slot);
        }
      }
      return;
    }

    v.getPosition(this.scratchUnitPos);
    let dxToPlayer = this.scratchPlayerPos.x - this.scratchUnitPos.x;
    let dzToPlayer = this.scratchPlayerPos.z - this.scratchUnitPos.z;
    let distToPlayer = Math.hypot(dxToPlayer, dzToPlayer);

    if (distToPlayer > 240) {
      const respawnIdx = this.pickSpawnNodeIdx(65, 135);
      if (respawnIdx >= 0) {
        const nx = this.nodeX[respawnIdx];
        const nz = this.nodeZ[respawnIdx];
        const yaw = Math.atan2(
          -(this.scratchPlayerPos.x - nx),
          -(this.scratchPlayerPos.z - nz)
        );
        v.setWorldPose(nx, v.getRestSpawnHeight(), nz, yaw);
        slot.pathLen = 0;
        slot.pathCursor = 0;
        slot.repathTimer = 0;
        slot.stuckTimer = 0;
        slot.stuckCycles = 0;
        slot.unstuckTimer = 0;
        v.getPosition(this.scratchUnitPos);
        dxToPlayer = this.scratchPlayerPos.x - this.scratchUnitPos.x;
        dzToPlayer = this.scratchPlayerPos.z - this.scratchUnitPos.z;
        distToPlayer = Math.hypot(dxToPlayer, dzToPlayer);
      }
    }

    v.getQuaternion(this.scratchUnitQuat);
    this.scratchForward.set(0, 0, -1).applyQuaternion(this.scratchUnitQuat);
    let fx = this.scratchForward.x;
    let fz = this.scratchForward.z;
    const fLen = Math.hypot(fx, fz);
    if (fLen > 1e-4) {
      fx /= fLen;
      fz /= fLen;
    } else {
      fx = 0;
      fz = -1;
    }

    const speedMs = v.getSpeedMs();
    if (Math.abs(speedMs) > 2.5) {
      slot.stuckCycles = 0;
    }

    // Unstuck reverse recovery
    if (slot.unstuckTimer > 0) {
      slot.unstuckTimer -= dt;
      const revSteer = slot.lastSteer >= 0 ? -0.75 : 0.75;
      v.setControls(-0.75, 0, revSteer, false);
      return;
    }

    // Recompute A* path periodically
    slot.repathTimer -= dt;
    if (slot.repathTimer <= 0 && playerNearestIdx >= 0) {
      slot.repathTimer = 0.65;
      const unitNodeIdx = this.findNearestNodeIdx(
        this.scratchUnitPos.x,
        this.scratchUnitPos.z
      );
      if (unitNodeIdx >= 0) {
        this.computeAStarPath(unitNodeIdx, playerNearestIdx, slot);
      }
    }

    let hasPlayerLos = false;
    if (distToPlayer < 45 && distToPlayer > 1e-3) {
      this.scratchRayOrigin.set(
        this.scratchUnitPos.x,
        Math.max(0.9, this.scratchUnitPos.y + 0.25),
        this.scratchUnitPos.z
      );
      this.scratchRayDir
        .set(dxToPlayer / distToPlayer, 0, dzToPlayer / distToPlayer)
        .normalize();
      const losHit = this.engine.physics.castRay(
        this.scratchRayOrigin,
        this.scratchRayDir,
        Math.max(0.5, distToPlayer - 1.5),
        LOS_BUILDING_FILTER,
        v.getChassisCollider(),
        true
      );
      hasPlayerLos = losHit === null;
    }

    const useDirectRam =
      distToPlayer < 16 ||
      (distToPlayer < 45 && hasPlayerLos) ||
      slot.pathLen === 0 ||
      (slot.pathCursor >= slot.pathLen - 1 &&
        (playerOffRoadDist > 22 || distToPlayer < 26));

    let targetX: number;
    let targetZ: number;
    let desiredThrottle: number;

    if (useDirectRam) {
      targetX = this.scratchPlayerPos.x + this.scratchPlayerVel.x * 0.4;
      targetZ = this.scratchPlayerPos.z + this.scratchPlayerVel.z * 0.4;
      desiredThrottle = distToPlayer < 8 ? 0.65 : 1.0;
    } else {
      while (slot.pathCursor < slot.pathLen - 1) {
        const nodeIdx = slot.pathNodes[slot.pathCursor];
        const d = Math.hypot(
          this.nodeX[nodeIdx] - this.scratchUnitPos.x,
          this.nodeZ[nodeIdx] - this.scratchUnitPos.z
        );
        if (d < 8.5) {
          slot.pathCursor++;
        } else {
          break;
        }
      }
      const wpIdx = slot.pathNodes[slot.pathCursor];
      targetX = this.nodeX[wpIdx];
      targetZ = this.nodeZ[wpIdx];
      desiredThrottle = 0.88;
    }

    const tx = targetX - this.scratchUnitPos.x;
    const tz = targetZ - this.scratchUnitPos.z;
    const tLen = Math.hypot(tx, tz);
    const ux = tLen > 1e-4 ? tx / tLen : fx;
    const uz = tLen > 1e-4 ? tz / tLen : fz;

    const angleDiff = Math.atan2(fz * ux - fx * uz, fx * ux + fz * uz);
    let steer = clamp(angleDiff * 1.6, -1, 1);

    // Forward obstacle feeler + left/right steering probe outside point-blank ram range
    if (distToPlayer > 11) {
      const feelerFilter =
        distToPlayer > 16 ? PURSUIT_OBSTACLE_FILTER : LOS_BUILDING_FILTER;
      const bumperY = Math.max(0.7, this.scratchUnitPos.y);
      this.scratchRayOrigin.set(
        this.scratchUnitPos.x + fx * 2.4,
        bumperY,
        this.scratchUnitPos.z + fz * 2.4
      );
      this.scratchRayDir.set(fx, -0.02, fz).normalize();
      const fwdHit = this.engine.physics.castRay(
        this.scratchRayOrigin,
        this.scratchRayDir,
        7.5,
        feelerFilter,
        v.getChassisCollider(),
        true
      );
      if (fwdHit && fwdHit.timeOfImpact < 7.5) {
        const cosA = Math.cos(0.55);
        const sinA = Math.sin(0.55);

        // Left (+0.55 rad around +Y)
        this.scratchProbeDir
          .set(fx * cosA + fz * sinA, -0.02, -fx * sinA + fz * cosA)
          .normalize();
        const leftHit = this.engine.physics.castRay(
          this.scratchRayOrigin,
          this.scratchProbeDir,
          8.5,
          feelerFilter,
          v.getChassisCollider(),
          true
        );
        const leftClear = leftHit ? leftHit.timeOfImpact : 8.5;

        // Right (-0.55 rad around +Y)
        this.scratchProbeDir
          .set(fx * cosA - fz * sinA, -0.02, fx * sinA + fz * cosA)
          .normalize();
        const rightHit = this.engine.physics.castRay(
          this.scratchRayOrigin,
          this.scratchProbeDir,
          8.5,
          feelerFilter,
          v.getChassisCollider(),
          true
        );
        const rightClear = rightHit ? rightHit.timeOfImpact : 8.5;

        steer = clamp(leftClear >= rightClear ? 0.85 : -0.85, -1, 1);
      }
    }

    slot.lastSteer = steer;

    const cornerThrottle =
      desiredThrottle * clamp(1 - Math.abs(angleDiff) * 0.35, 0.45, 1.0);
    v.setControls(cornerThrottle, 0, steer, false);

    if (Math.abs(speedMs) < 0.7 && cornerThrottle > 0.3) {
      slot.stuckTimer += dt;
      if (slot.stuckTimer > 1.8) {
        slot.stuckTimer = 0;
        slot.stuckCycles++;
        if (slot.stuckCycles >= STUCK_CYCLES_BEFORE_RELOCATE) {
          const minD = distToPlayer >= 80 ? 85 : 45;
          const maxD = distToPlayer >= 80 ? 135 : 75;
          const relocIdx = this.pickSpawnNodeIdx(minD, maxD);
          if (
            relocIdx >= 0 &&
            (distToPlayer < 80 ||
              Math.hypot(
                this.nodeX[relocIdx] - this.scratchPlayerPos.x,
                this.nodeZ[relocIdx] - this.scratchPlayerPos.z
              ) >= 80)
          ) {
            const nx = this.nodeX[relocIdx];
            const nz = this.nodeZ[relocIdx];
            const yaw = Math.atan2(
              -(this.scratchPlayerPos.x - nx),
              -(this.scratchPlayerPos.z - nz)
            );
            v.setWorldPose(nx, v.getRestSpawnHeight(), nz, yaw);
            slot.stuckCycles = 0;
            slot.pathLen = 0;
            slot.pathCursor = 0;
            slot.repathTimer = 0;
            slot.unstuckTimer = 0;
            return;
          }
        }
        slot.unstuckTimer = 1.15;
      }
    } else {
      slot.stuckTimer = 0;
    }
  }

  private updateRoadblocks(desiredCount: number): void {
    let anyChanged = false;

    for (let i = 0; i < this.roadblocks.length; i++) {
      const rb = this.roadblocks[i];
      const shouldBeActive = i < desiredCount;

      if (!shouldBeActive && rb.active) {
        this.deactivateRoadblock(rb, i);
        anyChanged = true;
        continue;
      }

      if (shouldBeActive) {
        if (rb.active) {
          // Check if player moved > 220m away or both jeeps were hijacked/exploded
          const d = Math.hypot(
            rb.centerX - this.scratchPlayerPos.x,
            rb.centerZ - this.scratchPlayerPos.z
          );
          const v0 = rb.vehicles[0];
          const v1 = rb.vehicles[1];
          const bothUnavailable =
            (v0.isPlayerControlled || v0.isExploded) &&
            (v1.isPlayerControlled || v1.isExploded);
          if (d > 220 || bothUnavailable) {
            this.deactivateRoadblock(rb, i);
            if (this.activateRoadblock(rb, i)) {
              anyChanged = true;
            }
          }
        } else {
          if (this.activateRoadblock(rb, i)) {
            anyChanged = true;
          }
        }
      }
    }

    if (anyChanged) {
      this.syncRoadblockCones();
    }
  }

  private activateRoadblock(rb: RoadblockSlot, rbIdx: number): boolean {
    if (this.nodeCount === 0) return false;

    // Determine player forward vector in XZ
    let pfx = this.scratchPlayerVel.x;
    let pfz = this.scratchPlayerVel.z;
    const vLen = Math.hypot(pfx, pfz);
    if (vLen > 1.0) {
      pfx /= vLen;
      pfz /= vLen;
    } else {
      this.engine.camera.getWorldDirection(this.scratchForward);
      pfx = this.scratchForward.x;
      pfz = this.scratchForward.z;
      const cLen = Math.hypot(pfx, pfz);
      if (cLen > 1e-4) {
        pfx /= cLen;
        pfz /= cLen;
      } else {
        pfx = 0;
        pfz = -1;
      }
    }

    const minDist = 90 + rbIdx * 20;
    const maxDist = 145 + rbIdx * 20;

    let bestNode = -1;
    let bestScore = -Infinity;

    for (let i = 0; i < this.nodeCount; i++) {
      const x = this.nodeX[i];
      const z = this.nodeZ[i];
      if (this.oceanAndCoast.isOverSea(x, z)) continue;

      const dx = x - this.scratchPlayerPos.x;
      const dz = z - this.scratchPlayerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < minDist || dist > maxDist) continue;

      const dot = (dx * pfx + dz * pfz) / dist;
      const start = this.adjOffset[i];
      const end = this.adjOffset[i + 1];
      if (end <= start) continue;

      if (dot > bestScore) {
        bestScore = dot;
        bestNode = i;
      }
    }

    if (bestNode < 0) {
      bestNode = this.pickSpawnNodeIdx(85, 160);
    }
    if (bestNode < 0) return false;

    const cx = this.nodeX[bestNode];
    const cz = this.nodeZ[bestNode];
    const start = this.adjOffset[bestNode];
    const end = this.adjOffset[bestNode + 1];
    let dirX = 0;
    let dirZ = -1;
    if (end > start) {
      const nb = this.adjNeighbor[start];
      const dx = this.nodeX[nb] - cx;
      const dz = this.nodeZ[nb] - cz;
      const len = Math.hypot(dx, dz);
      if (len > 1e-4) {
        dirX = dx / len;
        dirZ = dz / len;
      }
    }

    // Right vector in XZ perpendicular to road tangent
    const rightX = -dirZ;
    const rightZ = dirX;
    const baseYaw = Math.atan2(-rightX, -rightZ);

    const offsets = [-2.35, 2.35] as const;
    const angleOffsets = [0.38, -0.38] as const;

    for (let k = 0; k < 2; k++) {
      const v = rb.vehicles[k];
      if (v.isPlayerControlled) continue;
      const vx = cx + rightX * offsets[k];
      const vz = cz + rightZ * offsets[k];
      if (this.oceanAndCoast.isOverSea(vx, vz)) continue;

      rb.hijacked[k] = false;
      v.getRigidBody().setEnabled(true);
      v.repair();
      v.setPlayerControlled(false);
      v.setControls(0, 1.0, 0, true);
      v.setWorldPose(vx, v.getRestSpawnHeight(), vz, baseYaw + angleOffsets[k]);
      this.registerVehicle(v);
    }

    rb.active = true;
    rb.centerX = cx;
    rb.centerZ = cz;
    rb.dirX = dirX;
    rb.dirZ = dirZ;
    return true;
  }

  private deactivateRoadblock(rb: RoadblockSlot, rbIdx: number): void {
    rb.active = false;
    for (let k = 0; k < 2; k++) {
      const v = rb.vehicles[k];
      if (v.isPlayerControlled) {
        // Keep vehicle alive if player hijacked a roadblock jeep
        rb.hijacked[k] = true;
        continue;
      }
      rb.hijacked[k] = false;
      this.unregisterVehicle(v);
      this.parkVehicle(v, 10 + rbIdx * 2 + k);
    }
  }

  private syncRoadblockCones(): void {
    let coneCount = 0;
    this.scratchConeQuat.set(0, 0, 0, 1);

    for (let r = 0; r < this.roadblocks.length; r++) {
      const rb = this.roadblocks[r];
      if (!rb.active) continue;

      const rightX = -rb.dirZ;
      const rightZ = rb.dirX;

      for (let c = 0; c < CONES_PER_ROADBLOCK; c++) {
        if (coneCount >= MAX_CONES) break;
        const lat = -3.6 + c * 2.4;
        const px = rb.centerX + rightX * lat - rb.dirX * 3.2;
        const pz = rb.centerZ + rightZ * lat - rb.dirZ * 3.2;
        this.scratchConePos.set(px, 0, pz);
        this.scratchMat.compose(
          this.scratchConePos,
          this.scratchConeQuat,
          this.scratchConeScale
        );
        this.coneMesh.setMatrixAt(coneCount, this.scratchMat);
        coneCount++;
      }
    }

    this.coneMesh.count = coneCount;
    this.coneMesh.visible = coneCount > 0;
    if (coneCount > 0) {
      this.coneMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private buildFlatRoadGraph(graph: RoadGraphData): void {
    this.nodeIdToIdx.clear();
    const nodes = graph.nodes;
    const edges = graph.edges;
    this.nodeCount = nodes.length;

    this.nodeX = new Float32Array(this.nodeCount);
    this.nodeZ = new Float32Array(this.nodeCount);

    for (let i = 0; i < this.nodeCount; i++) {
      this.nodeX[i] = nodes[i].x;
      this.nodeZ[i] = nodes[i].z;
      this.nodeIdToIdx.set(nodes[i].id, i);
    }

    const degrees = new Int32Array(this.nodeCount);
    let validEdgeCount = 0;
    for (let i = 0; i < edges.length; i++) {
      const fromIdx = this.nodeIdToIdx.get(edges[i].from);
      const toIdx = this.nodeIdToIdx.get(edges[i].to);
      if (fromIdx !== undefined && toIdx !== undefined) {
        degrees[fromIdx]++;
        validEdgeCount++;
      }
    }

    this.adjOffset = new Int32Array(this.nodeCount + 1);
    let running = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      this.adjOffset[i] = running;
      running += degrees[i];
    }
    this.adjOffset[this.nodeCount] = running;

    this.adjNeighbor = new Int32Array(validEdgeCount);
    this.adjCost = new Float32Array(validEdgeCount);
    const writeCursor = new Int32Array(this.nodeCount);

    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const fromIdx = this.nodeIdToIdx.get(e.from);
      const toIdx = this.nodeIdToIdx.get(e.to);
      if (fromIdx === undefined || toIdx === undefined) continue;
      const pos = this.adjOffset[fromIdx] + writeCursor[fromIdx]++;
      this.adjNeighbor[pos] = toIdx;
      this.adjCost[pos] =
        e.length > 0
          ? e.length
          : Math.hypot(
              this.nodeX[toIdx] - this.nodeX[fromIdx],
              this.nodeZ[toIdx] - this.nodeZ[fromIdx]
            );
    }

    this.gScore = new Float32Array(this.nodeCount);
    this.fScore = new Float32Array(this.nodeCount);
    this.parentIdx = new Int32Array(this.nodeCount);
    this.closed = new Uint8Array(this.nodeCount);
    this.inOpen = new Uint8Array(this.nodeCount);
    this.openHeap = new Int32Array(this.nodeCount);
    this.heapPos = new Int32Array(this.nodeCount);
    this.tempPath = new Int32Array(this.nodeCount);
  }

  private findNearestNodeIdx(x: number, z: number): number {
    let best = -1;
    let bestD2 = Infinity;
    for (let i = 0; i < this.nodeCount; i++) {
      const dx = this.nodeX[i] - x;
      const dz = this.nodeZ[i] - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = i;
      }
    }
    return best;
  }

  private pickSpawnNodeIdx(minDistM: number, maxDistM: number): number {
    if (this.nodeCount === 0) return -1;

    const vehicles = this.trafficManager.getAllManagedVehicles();
    const minSq = minDistM * minDistM;
    const maxSq = maxDistM * maxDistM;

    const ranges: readonly [number, number, number][] = [
      [minSq, maxSq, 100],
      [35 * 35, 200 * 200, 36],
      [20 * 20, 300 * 300, 0],
    ];

    for (let r = 0; r < ranges.length; r++) {
      const [loSq, hiSq, clearanceSq] = ranges[r];
      let bestIdx = -1;
      let bestErr = Infinity;
      const idealSq = (loSq + hiSq) * 0.5;

      for (let i = 0; i < this.nodeCount; i++) {
        const x = this.nodeX[i];
        const z = this.nodeZ[i];
        if (this.oceanAndCoast.isOverSea(x, z)) continue;

        const dx = x - this.scratchPlayerPos.x;
        const dz = z - this.scratchPlayerPos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < loSq || d2 > hiSq) continue;

        if (clearanceSq > 0) {
          let clear = true;
          for (let v = 0; v < vehicles.length; v++) {
            vehicles[v].getPosition(this.scratchOtherPos);
            const vx = this.scratchOtherPos.x - x;
            const vz = this.scratchOtherPos.z - z;
            if (vx * vx + vz * vz < clearanceSq) {
              clear = false;
              break;
            }
          }
          if (!clear) continue;
        }

        const err = Math.abs(d2 - idealSq);
        if (err < bestErr) {
          bestErr = err;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) return bestIdx;
    }

    return 0;
  }

  private heapPush(node: number): void {
    let idx = this.heapSize++;
    this.openHeap[idx] = node;
    this.heapPos[node] = idx;
    this.inOpen[node] = 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      const pNode = this.openHeap[parent];
      if (this.fScore[node] >= this.fScore[pNode]) break;
      this.openHeap[idx] = pNode;
      this.heapPos[pNode] = idx;
      this.openHeap[parent] = node;
      this.heapPos[node] = parent;
      idx = parent;
    }
  }

  private heapSiftUp(node: number): void {
    let idx = this.heapPos[node];
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      const pNode = this.openHeap[parent];
      if (this.fScore[node] >= this.fScore[pNode]) break;
      this.openHeap[idx] = pNode;
      this.heapPos[pNode] = idx;
      this.openHeap[parent] = node;
      this.heapPos[node] = parent;
      idx = parent;
    }
  }

  private heapPop(): number {
    const top = this.openHeap[0];
    this.inOpen[top] = 0;
    this.heapSize--;
    if (this.heapSize > 0) {
      const last = this.openHeap[this.heapSize];
      let idx = 0;
      this.openHeap[0] = last;
      this.heapPos[last] = 0;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        if (
          left < this.heapSize &&
          this.fScore[this.openHeap[left]] <
            this.fScore[this.openHeap[smallest]]
        ) {
          smallest = left;
        }
        if (
          right < this.heapSize &&
          this.fScore[this.openHeap[right]] <
            this.fScore[this.openHeap[smallest]]
        ) {
          smallest = right;
        }
        if (smallest === idx) break;
        const sNode = this.openHeap[smallest];
        this.openHeap[idx] = sNode;
        this.heapPos[sNode] = idx;
        this.openHeap[smallest] = last;
        this.heapPos[last] = smallest;
        idx = smallest;
      }
    }
    return top;
  }

  private computeAStarPath(
    startIdx: number,
    goalIdx: number,
    slot: PursuitSlot
  ): void {
    slot.pathLen = 0;
    slot.pathCursor = 0;

    if (startIdx === goalIdx) {
      slot.pathNodes[0] = goalIdx;
      slot.pathLen = 1;
      return;
    }

    this.gScore.fill(Infinity);
    this.fScore.fill(Infinity);
    this.parentIdx.fill(-1);
    this.closed.fill(0);
    this.inOpen.fill(0);

    const gx = this.nodeX[goalIdx];
    const gz = this.nodeZ[goalIdx];

    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = Math.hypot(
      gx - this.nodeX[startIdx],
      gz - this.nodeZ[startIdx]
    );

    this.heapSize = 0;
    this.heapPush(startIdx);

    let found = false;
    while (this.heapSize > 0) {
      const current = this.heapPop();
      if (current === goalIdx) {
        found = true;
        break;
      }
      this.closed[current] = 1;

      const startEdge = this.adjOffset[current];
      const endEdge = this.adjOffset[current + 1];
      for (let e = startEdge; e < endEdge; e++) {
        const nb = this.adjNeighbor[e];
        if (this.closed[nb]) continue;

        const tentativeG = this.gScore[current] + this.adjCost[e];
        if (tentativeG < this.gScore[nb]) {
          this.parentIdx[nb] = current;
          this.gScore[nb] = tentativeG;
          this.fScore[nb] =
            tentativeG + Math.hypot(gx - this.nodeX[nb], gz - this.nodeZ[nb]);
          if (this.inOpen[nb]) {
            this.heapSiftUp(nb);
          } else {
            this.heapPush(nb);
          }
        }
      }
    }

    if (!found) return;

    // Reconstruct full path backwards into tempPath, then copy first MAX_PATH_NODES hops from startIdx
    let len = 0;
    let cur = goalIdx;
    while (cur !== -1 && cur !== startIdx && len < this.nodeCount) {
      this.tempPath[len++] = cur;
      cur = this.parentIdx[cur];
    }

    const copyLen = Math.min(len, MAX_PATH_NODES);
    for (let i = 0; i < copyLen; i++) {
      slot.pathNodes[i] = this.tempPath[len - 1 - i];
    }
    slot.pathLen = copyLen;
    slot.pathCursor = 0;
  }
}
