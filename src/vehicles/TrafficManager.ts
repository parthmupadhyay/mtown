import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  CollisionGroup,
  makeCollisionGroups,
  SPLASH_RESET_THRESHOLD_Y,
  WHEEL_RAYCAST_FILTER,
  type IAssetLoader,
  type IChunkStreamer,
  type IEngine,
  type IOceanAndCoast,
  type ITrafficManager,
  type IVehicleController,
  type MTownDebugState,
  type Point2D,
  type RoadEdge,
  type RoadGraphData,
  type RoadNode,
  type VehicleArchetype,
  type VehicleStateSnapshot,
} from '../core/types';
import { PhysicsWorld } from '../core/PhysicsWorld';
import { getVehicleSpec, SEDAN_COLOR_PALETTE } from './VehicleDefinitions';
import { VehicleController } from './VehicleController';
import { VehicleInstancer } from './VehicleInstancer';

const POOL_SIZE = 44;
const RECYCLE_DISTANCE_M = 450;
const RECYCLE_DISTANCE_SQ = RECYCLE_DISTANCE_M * RECYCLE_DISTANCE_M;
const MIN_SPAWN_CLEARANCE_SQ = 22 * 22;
const RELAXED_SPAWN_CLEARANCE_SQ = 14 * 14;

const OBSTACLE_RAY_GROUPS = makeCollisionGroups(
  0xffff,
  WHEEL_RAYCAST_FILTER |
    CollisionGroup.VEHICLE_CHASSIS |
    CollisionGroup.PLAYER_BODY
);

const TEST_OBSTACLE_GROUPS = makeCollisionGroups(
  CollisionGroup.WORLD_BUILDING,
  0xffff
);

const UP_Y = new THREE.Vector3(0, 1, 0);

// Guaranteed 44-slot civilian archetype mix:
// 12 taxi, 6 bus, 12 rickshaw, 14 sedan
const POOL_ARCHETYPES: readonly VehicleArchetype[] = [
  'taxi', 'sedan', 'rickshaw', 'taxi', 'bus', 'sedan', 'rickshaw', 'taxi',
  'sedan', 'rickshaw', 'taxi', 'bus', 'sedan', 'rickshaw', 'taxi', 'sedan',
  'rickshaw', 'taxi', 'bus', 'sedan', 'rickshaw', 'taxi', 'sedan', 'rickshaw',
  'taxi', 'bus', 'sedan', 'rickshaw', 'taxi', 'sedan', 'rickshaw', 'taxi',
  'bus', 'sedan', 'rickshaw', 'taxi', 'sedan', 'rickshaw', 'taxi', 'bus',
  'sedan', 'rickshaw', 'sedan', 'sedan',
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

interface EdgeSegmentMeta {
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  length: number;
}

interface TrafficSlot {
  vehicle: VehicleController;
  currentEdge: RoadEdge;
  pointIdx: number;
  laneIndex: number;
  blockedTimer: number;
  hornCooldown: number;
  stuckTimer: number;
  explodedTimer: number;
  wasPlayerControlled: boolean;
  postExitParkTimer: number;
}

interface TestObstacle {
  id: string;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  mesh: THREE.Mesh;
}

export class TrafficManager implements ITrafficManager {
  private readonly engine: IEngine;
  private readonly assetLoader: IAssetLoader;
  private readonly chunkStreamer: IChunkStreamer;
  private readonly oceanAndCoast: IOceanAndCoast;
  private readonly instancer: VehicleInstancer;

  private roadGraph: RoadGraphData | null = null;
  private readonly outgoingEdges = new Map<string, RoadEdge[]>();
  private readonly edgeSegments = new Map<string, EdgeSegmentMeta[]>();

  private readonly slots: TrafficSlot[] = [];
  private readonly allVehicles: VehicleController[] = [];
  private readonly externalVehicles: VehicleController[] = [];
  private readonly vehicleById = new Map<string, VehicleController>();
  private readonly vehicleByColliderHandle = new Map<number, VehicleController>();
  private readonly activeAiView: VehicleController[] = [];
  private readonly testObstacles: TestObstacle[] = [];

  private playerPosProvider: ((out: THREE.Vector3) => void) | null = null;
  private elapsedSec = 0;
  private obstacleSeq = 0;
  private initialized = false;
  private disposed = false;

  // Deterministic PRNG state for spawn/branch selection
  private rngState = 0x9e3779b9;

  // Zero-allocation scratch vectors & quaternions
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchFocusPos = new THREE.Vector3();
  private readonly scratchOtherPos = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchInvQuat = new THREE.Quaternion();
  private readonly scratchForward = new THREE.Vector3();
  private readonly scratchLocalDelta = new THREE.Vector3();
  private readonly scratchRayOrigin = new THREE.Vector3();
  private readonly scratchRayDir = new THREE.Vector3();
  private readonly scratchTarget = new THREE.Vector2();
  private readonly scratchRapierVec: RAPIER.Vector = { x: 0, y: 0, z: 0 };

  constructor(
    engine: IEngine,
    assetLoader: IAssetLoader,
    chunkStreamer: IChunkStreamer,
    oceanAndCoast: IOceanAndCoast
  ) {
    this.engine = engine;
    this.assetLoader = assetLoader;
    this.chunkStreamer = chunkStreamer;
    this.oceanAndCoast = oceanAndCoast;
    this.instancer = new VehicleInstancer(engine, 64);
  }

  setPlayerPositionProvider(provider: (out: THREE.Vector3) => void): void {
    this.playerPosProvider = provider;
  }

  registerExternalVehicle(vehicle: VehicleController): void {
    if (this.vehicleById.has(vehicle.id)) return;
    this.externalVehicles.push(vehicle);
    this.allVehicles.push(vehicle);
    this.vehicleById.set(vehicle.id, vehicle);
    this.vehicleByColliderHandle.set(
      vehicle.getChassisCollider().handle,
      vehicle
    );
  }

  unregisterExternalVehicle(vehicle: VehicleController): void {
    const idx = this.externalVehicles.indexOf(vehicle);
    if (idx !== -1) {
      this.externalVehicles.splice(idx, 1);
    }
    const allIdx = this.allVehicles.indexOf(vehicle);
    if (allIdx !== -1) {
      this.allVehicles.splice(allIdx, 1);
    }
    this.vehicleById.delete(vehicle.id);
    this.vehicleByColliderHandle.delete(vehicle.getChassisCollider().handle);
  }

  getVehicleByCollider(colliderHandle: number): VehicleController | null {
    return this.vehicleByColliderHandle.get(colliderHandle) ?? null;
  }

  init(): void {
    if (this.initialized || this.disposed) return;
    this.initialized = true;

    this.roadGraph = this.chunkStreamer.getRoadGraph();
    this.indexRoadGraph(this.roadGraph);

    const manifest = this.chunkStreamer.getManifest();
    const spawnPt = manifest.spawnPoint;
    this.scratchFocusPos.set(spawnPt.x, spawnPt.y, spawnPt.z);

    const edges = this.roadGraph.edges;
    if (edges.length === 0) return;

    let sedanColorIdx = 0;
    for (let i = 0; i < POOL_SIZE; i++) {
      const archetype = POOL_ARCHETYPES[i % POOL_ARCHETYPES.length];
      const id = `traffic_${archetype}_${i}`;

      let tintPrimary: number | undefined;
      if (archetype === 'sedan') {
        tintPrimary =
          SEDAN_COLOR_PALETTE[sedanColorIdx % SEDAN_COLOR_PALETTE.length];
        sedanColorIdx++;
      }

      const placement = this.pickSpawnEdgeAndPose(
        this.scratchFocusPos,
        i < 8 ? 35 : 55,
        i < 8 ? 260 : 400,
        i
      );

      const spec = getVehicleSpec(archetype);
      const spawnY = Math.max(
        0.65,
        spec.definition.wheelRadius +
          spec.definition.suspensionRestLength +
          spec.tuning.bodyColliderHalfH -
          0.14
      );

      const vehicle = new VehicleController(this.engine, this.assetLoader, {
        id,
        archetype,
        position: [placement.x, spawnY, placement.z],
        yaw: placement.yaw,
        tint: tintPrimary !== undefined ? { primaryColor: tintPrimary } : undefined,
        isPlayerControlled: false,
      });

      const slot: TrafficSlot = {
        vehicle,
        currentEdge: placement.edge,
        pointIdx: placement.pointIdx,
        laneIndex: i % Math.max(1, placement.edge.lanes),
        blockedTimer: 0,
        hornCooldown: 0,
        stuckTimer: 0,
        explodedTimer: 0,
        wasPlayerControlled: false,
        postExitParkTimer: 0,
      };

      this.slots.push(slot);
      this.allVehicles.push(vehicle);
      this.vehicleById.set(id, vehicle);
      this.vehicleByColliderHandle.set(
        vehicle.getChassisCollider().handle,
        vehicle
      );
    }

    this.rebuildActiveAiView();
    this.instancer.sync(
      this.allVehicles,
      this.engine.getTimeOfDay(),
      this.elapsedSec
    );
  }

  private nextRand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 0x100000000;
  }

  private indexRoadGraph(graph: RoadGraphData): void {
    this.outgoingEdges.clear();
    this.edgeSegments.clear();

    for (let i = 0; i < graph.nodes.length; i++) {
      this.outgoingEdges.set(graph.nodes[i].id, []);
    }

    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i];
      const out = this.outgoingEdges.get(e.from);
      if (out) {
        out.push(e);
      } else {
        this.outgoingEdges.set(e.from, [e]);
      }

      const segs: EdgeSegmentMeta[] = [];
      for (let p = 0; p < e.points.length - 1; p++) {
        const a = e.points[p];
        const b = e.points[p + 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len > 1e-4) {
          const tx = dx / len;
          const tz = dz / len;
          // Left-hand normal in XZ (+X East, -Z North)
          segs.push({ tx, tz, nx: tz, nz: -tx, length: len });
        } else {
          segs.push({ tx: 0, tz: -1, nx: -1, nz: 0, length: 0 });
        }
      }
      this.edgeSegments.set(e.id, segs);
    }
  }

  private getEdgeLaneOffset(edge: RoadEdge, laneIndex: number): number {
    if (!edge.oneway) {
      return edge.lanes <= 1
        ? 1.1
        : Math.min(2.2, Math.max(1.4, edge.lanes * 0.85));
    }
    if (edge.lanes >= 2) {
      const idx = laneIndex % edge.lanes;
      return (idx - (edge.lanes - 1) * 0.5) * 3.0;
    }
    return 0;
  }

  private computePointOffset(
    edge: RoadEdge,
    segIdx: number,
    point: Point2D,
    laneIndex: number,
    out: THREE.Vector2
  ): void {
    const segs = this.edgeSegments.get(edge.id);
    if (!segs || segs.length === 0) {
      out.set(point[0], point[1]);
      return;
    }
    const clampedSeg = Math.min(Math.max(0, segIdx), segs.length - 1);
    const meta = segs[clampedSeg];
    const offset = this.getEdgeLaneOffset(edge, laneIndex);
    out.set(point[0] + meta.nx * offset, point[1] + meta.nz * offset);
  }

  private isPositionClear(
    x: number,
    z: number,
    minClearanceSq: number,
    excludeVehicle?: VehicleController
  ): boolean {
    for (let i = 0; i < this.allVehicles.length; i++) {
      const v = this.allVehicles[i];
      if (v === excludeVehicle) continue;
      v.getPosition(this.scratchOtherPos);
      const dx = this.scratchOtherPos.x - x;
      const dz = this.scratchOtherPos.z - z;
      if (dx * dx + dz * dz < minClearanceSq) {
        return false;
      }
    }
    return true;
  }

  private pickSpawnEdgeAndPose(
    focusPos: THREE.Vector3,
    minDistM: number,
    maxDistM: number,
    slotIndex: number,
    excludeVehicle?: VehicleController
  ): { edge: RoadEdge; pointIdx: number; x: number; y: number; z: number; yaw: number } {
    const edges = this.roadGraph ? this.roadGraph.edges : [];
    const minSq = minDistM * minDistM;
    const maxSq = maxDistM * maxDistM;

    const passes: readonly number[] = [
      MIN_SPAWN_CLEARANCE_SQ,
      RELAXED_SPAWN_CLEARANCE_SQ,
      0,
    ];

    for (let p = 0; p < passes.length; p++) {
      const clearanceSq = passes[p];
      const startIdx = Math.floor(this.nextRand() * edges.length);
      for (let step = 0; step < edges.length; step++) {
        const edge = edges[(startIdx + step * 7) % edges.length];
        if (edge.points.length < 2) continue;

        const ptIdx = Math.min(
          edge.points.length - 2,
          Math.floor(this.nextRand() * (edge.points.length - 1))
        );
        const laneIdx = slotIndex % Math.max(1, edge.lanes);
        this.computePointOffset(
          edge,
          ptIdx,
          edge.points[ptIdx],
          laneIdx,
          this.scratchTarget
        );

        const x = this.scratchTarget.x;
        const z = this.scratchTarget.y;
        const dx = x - focusPos.x;
        const dz = z - focusPos.z;
        const d2 = dx * dx + dz * dz;

        if (d2 < minSq || d2 > maxSq) continue;
        if (
          clearanceSq > 0 &&
          !this.isPositionClear(x, z, clearanceSq, excludeVehicle)
        ) {
          continue;
        }

        const segs = this.edgeSegments.get(edge.id);
        const meta = segs ? segs[ptIdx] : undefined;
        const yaw = meta ? Math.atan2(-meta.tx, -meta.tz) : 0;

        return {
          edge,
          pointIdx: Math.min(ptIdx + 1, edge.points.length - 1),
          x,
          y: 1.0,
          z,
          yaw,
        };
      }
    }

    // Fallback to first edge
    const fallback = edges[0];
    const p0 = fallback.points[0];
    const segs = this.edgeSegments.get(fallback.id);
    const meta = segs ? segs[0] : undefined;
    const yaw = meta ? Math.atan2(-meta.tx, -meta.tz) : 0;
    return {
      edge: fallback,
      pointIdx: Math.min(1, fallback.points.length - 1),
      x: p0[0],
      y: 1.0,
      z: p0[1],
      yaw,
    };
  }

  private getFocusPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.playerPosProvider) {
      this.playerPosProvider(out);
      return out;
    }
    return out.copy(this.engine.camera.position);
  }

  private chooseNextEdge(
    currentEdge: RoadEdge,
    forwardX: number,
    forwardZ: number
  ): RoadEdge {
    const candidates = this.outgoingEdges.get(currentEdge.to);
    if (!candidates || candidates.length === 0) {
      return currentEdge;
    }
    if (candidates.length === 1) {
      return candidates[0];
    }

    let bestEdge = candidates[0];
    let bestScore = -Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      if (cand.points.length < 2) continue;

      const segs = this.edgeSegments.get(cand.id);
      const firstSeg = segs ? segs[0] : undefined;
      const dot = firstSeg
        ? firstSeg.tx * forwardX + firstSeg.tz * forwardZ
        : 0;

      // Avoid immediate 180° U-turn back onto reverse edge if alternatives exist
      const isReverse = cand.to === currentEdge.from;
      const jitter = (this.nextRand() - 0.5) * 0.45;
      const score = dot + jitter - (isReverse ? 1.8 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestEdge = cand;
      }
    }

    return bestEdge;
  }

  private readonly onContactForceEvent = (
    event: RAPIER.TempContactForceEvent
  ): void => {
    const force = event.totalForceMagnitude();
    if (!Number.isFinite(force) || force <= 0) return;

    const v1 = this.vehicleByColliderHandle.get(event.collider1());
    if (v1) {
      v1.handleCollisionForce(force);
    }
    const v2 = this.vehicleByColliderHandle.get(event.collider2());
    if (v2 && v2 !== v1) {
      v2.handleCollisionForce(force);
    }
  };

  private drainContactForceEvents(): void {
    const physics = this.engine.physics;
    let eventQueue: RAPIER.EventQueue | null = null;
    if (physics instanceof PhysicsWorld) {
      eventQueue = physics.getEventQueue();
    } else if ('getEventQueue' in physics) {
      const maybeFn = (
        physics as { getEventQueue?: () => RAPIER.EventQueue | null }
      ).getEventQueue;
      if (typeof maybeFn === 'function') {
        eventQueue = maybeFn.call(physics);
      }
    }
    if (eventQueue) {
      eventQueue.drainContactForceEvents(this.onContactForceEvent);
    }
  }

  private isNearTestObstacle(x: number, z: number, radiusM = 25): boolean {
    if (this.testObstacles.length === 0) return false;
    const rSq = radiusM * radiusM;
    for (let i = 0; i < this.testObstacles.length; i++) {
      const pos = this.testObstacles[i].mesh.position;
      const dx = pos.x - x;
      const dz = pos.z - z;
      if (dx * dx + dz * dz <= rSq) {
        return true;
      }
    }
    return false;
  }

  fixedUpdate(dt: number): void {
    if (!this.initialized || this.disposed) return;

    this.drainContactForceEvents();
    this.getFocusPosition(this.scratchFocusPos);

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const v = slot.vehicle;

      if (slot.hornCooldown > 0) {
        slot.hornCooldown = Math.max(0, slot.hornCooldown - dt);
      }

      if (v.isPlayerControlled) {
        slot.wasPlayerControlled = true;
        slot.postExitParkTimer = 4.5;
      } else if (v.isExploded) {
        slot.wasPlayerControlled = false;
        slot.postExitParkTimer = 0;
        slot.explodedTimer += dt;
        v.getPosition(this.scratchPos);
        const dx = this.scratchPos.x - this.scratchFocusPos.x;
        const dz = this.scratchPos.z - this.scratchFocusPos.z;
        if (slot.explodedTimer > 15 && dx * dx + dz * dz > 120 * 120) {
          v.repair();
          slot.explodedTimer = 0;
          this.relocateSlotToRoad(slot, i, 160, 380);
        } else {
          v.setControls(0, 0.6, 0, false);
        }
      } else {
        slot.explodedTimer = 0;
        if (slot.wasPlayerControlled) {
          slot.wasPlayerControlled = false;
          slot.postExitParkTimer = 4.5;
        }
        if (slot.postExitParkTimer > 0) {
          slot.postExitParkTimer = Math.max(0, slot.postExitParkTimer - dt);
          v.setControls(0, 0.5, 0, true);
        } else {
          this.updateAiSlot(slot, i, dt);
        }
      }

      // Guard AI vehicles on land in unloaded chunks from falling into void without WORLD_GROUND
      if (!v.isPlayerControlled) {
        v.getPosition(this.scratchPos);
        if (
          !this.oceanAndCoast.isOverSea(this.scratchPos.x, this.scratchPos.z) &&
          !this.chunkStreamer.isPointInLoadedChunk(
            this.scratchPos.x,
            this.scratchPos.z
          )
        ) {
          const body = v.getRigidBody();
          const vel = body.linvel(this.scratchRapierVec);
          if (vel.y < 0) {
            vel.y = 0;
            body.setLinvel(vel, false);
          }
          const restY = v.getRestSpawnHeight();
          if (this.scratchPos.y < restY - 0.1) {
            this.scratchRapierVec.x = this.scratchPos.x;
            this.scratchRapierVec.y = restY;
            this.scratchRapierVec.z = this.scratchPos.z;
            body.setTranslation(this.scratchRapierVec, false);
            v.syncVisualTransforms();
          }
        }
      }

      v.stepPhysics(dt);
    }

    // Step external vehicles (e.g. player-controlled taxi or M6 Police Jeeps)
    for (let i = 0; i < this.externalVehicles.length; i++) {
      this.externalVehicles[i].stepPhysics(dt);
    }

    // Unconditional y < -1.2m sea splash-reset across ALL active vehicles
    this.enforceSeaSplashReset();
    this.rebuildActiveAiView();
  }

  private updateAiSlot(slot: TrafficSlot, slotIndex: number, dt: number): void {
    const v = slot.vehicle;
    v.getPosition(this.scratchPos);
    v.getQuaternion(this.scratchQuat);

    let nearTestObstacle = this.isNearTestObstacle(
      this.scratchPos.x,
      this.scratchPos.z,
      25
    );

    const dxFocus = this.scratchPos.x - this.scratchFocusPos.x;
    const dzFocus = this.scratchPos.z - this.scratchFocusPos.z;
    if (
      !nearTestObstacle &&
      dxFocus * dxFocus + dzFocus * dzFocus > RECYCLE_DISTANCE_SQ
    ) {
      this.relocateSlotToRoad(slot, slotIndex, 140, 380);
      v.getPosition(this.scratchPos);
      v.getQuaternion(this.scratchQuat);
      nearTestObstacle = this.isNearTestObstacle(
        this.scratchPos.x,
        this.scratchPos.z,
        25
      );
    }

    this.scratchForward.set(0, 0, -1).applyQuaternion(this.scratchQuat);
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

    // Advance waypoints along road graph
    let edge = slot.currentEdge;
    if (edge.points.length >= 2) {
      this.computePointOffset(
        edge,
        Math.max(0, slot.pointIdx - 1),
        edge.points[slot.pointIdx],
        slot.laneIndex,
        this.scratchTarget
      );

      let distToTarget = Math.hypot(
        this.scratchTarget.x - this.scratchPos.x,
        this.scratchTarget.y - this.scratchPos.z
      );

      let guard = 0;
      while (distToTarget < 5.5 && guard < 4) {
        guard++;
        if (slot.pointIdx < edge.points.length - 1) {
          slot.pointIdx++;
        } else {
          edge = this.chooseNextEdge(edge, fx, fz);
          slot.currentEdge = edge;
          slot.pointIdx = edge.points.length > 1 ? 1 : 0;
          slot.laneIndex = slotIndex % Math.max(1, edge.lanes);
        }
        this.computePointOffset(
          edge,
          Math.max(0, slot.pointIdx - 1),
          edge.points[slot.pointIdx],
          slot.laneIndex,
          this.scratchTarget
        );
        distToTarget = Math.hypot(
          this.scratchTarget.x - this.scratchPos.x,
          this.scratchTarget.y - this.scratchPos.z
        );
      }
    }

    // Pure-pursuit steering
    const toTargetX = this.scratchTarget.x - this.scratchPos.x;
    const toTargetZ = this.scratchTarget.y - this.scratchPos.z;
    const toLen = Math.hypot(toTargetX, toTargetZ);
    const tx = toLen > 1e-4 ? toTargetX / toLen : fx;
    const tz = toLen > 1e-4 ? toTargetZ / toLen : fz;

    const angleDiff = Math.atan2(fz * tx - fx * tz, fx * tx + fz * tz);
    const steer = clamp(angleDiff * 1.4, -1, 1);

    const speedMs = v.getSpeedMs();
    const absSpeedMs = Math.abs(speedMs);

    // 3-ray front bumper obstacle sweep
    const halfExt = v.getHalfExtents();
    const halfLength = halfExt[2];
    const halfH = halfExt[1];
    const rayY = Math.max(0.55, this.scratchPos.y - halfH + 0.8);
    const rx = -fz;
    const rz = fx;
    const sideOffset = halfExt[0] * 0.65;
    const baseOriginX = this.scratchPos.x + fx * (halfLength + 0.35);
    const baseOriginZ = this.scratchPos.z + fz * (halfLength + 0.35);
    this.scratchRayDir.set(fx, -0.02, fz).normalize();

    const lookahead = clamp(10 + absSpeedMs * 0.85, 10, 26);
    const stopDistance = clamp(9.5 + absSpeedMs * 0.55, 9.5, 20);

    let bestRayToi = Infinity;
    for (let r = 0; r < 3; r++) {
      const lat = r === 0 ? 0 : r === 1 ? -sideOffset : sideOffset;
      this.scratchRayOrigin.set(
        baseOriginX + rx * lat,
        rayY,
        baseOriginZ + rz * lat
      );
      const hit = this.engine.physics.castRay(
        this.scratchRayOrigin,
        this.scratchRayDir,
        lookahead,
        OBSTACLE_RAY_GROUPS,
        v.getChassisCollider(),
        true
      );
      if (hit && hit.timeOfImpact < bestRayToi) {
        bestRayToi = hit.timeOfImpact;
      }
    }

    // Also softly yield if player on foot stands directly in path
    let playerInCorridorDist = Infinity;
    const px = this.scratchFocusPos.x - this.scratchPos.x;
    const pz = this.scratchFocusPos.z - this.scratchPos.z;
    const pDist = Math.hypot(px, pz);
    if (pDist > halfLength + 0.5 && pDist < 11) {
      const pDot = (px * fx + pz * fz) / pDist;
      if (pDot > 0.88) {
        playerInCorridorDist = pDist - halfLength;
      }
    }

    const obstacleToi = Math.min(bestRayToi, playerInCorridorDist);

    if (obstacleToi < stopDistance) {
      const brake = clamp(
        1 - (obstacleToi - 2.5) / (stopDistance - 2.5),
        0.45,
        1.0
      );
      v.setControls(0, brake, steer, false);

      slot.blockedTimer += dt;
      slot.stuckTimer = 0;
      if (slot.blockedTimer >= 1.1 && slot.hornCooldown <= 0) {
        v.hornCount++;
        slot.hornCooldown = 3.0;
        this.engine.eventBus.emit('VEHICLE_HORN', {
          vehicleId: v.id,
          position: [
            this.scratchPos.x,
            this.scratchPos.y,
            this.scratchPos.z,
          ],
        });
      }
      if (
        !nearTestObstacle &&
        this.testObstacles.length === 0 &&
        absSpeedMs < 0.35 &&
        slot.blockedTimer > 8.0
      ) {
        this.relocateSlotToRoad(slot, slotIndex, 120, 360);
      }
    } else if (obstacleToi < lookahead) {
      slot.blockedTimer = Math.max(0, slot.blockedTimer - dt);
      v.setControls(0.15, 0.22, steer, false);
      if (
        !nearTestObstacle &&
        absSpeedMs < 0.35 &&
        (this.testObstacles.length === 0 || obstacleToi > stopDistance + 1.0)
      ) {
        slot.stuckTimer += dt;
        if (slot.stuckTimer > 4.5) {
          slot.stuckTimer = 0;
          this.relocateSlotToRoad(slot, slotIndex, 120, 360);
        }
      } else {
        slot.stuckTimer = 0;
      }
    } else {
      slot.blockedTimer = Math.max(0, slot.blockedTimer - dt);

      const targetSpeedKmh = Math.min(
        edge.speedLimitKmh * 0.72,
        v.definition.maxSpeedKmh * 0.85
      );
      const cornerFactor = clamp(1 - Math.abs(angleDiff) * 0.9, 0.2, 1.0);
      const desiredKmh = targetSpeedKmh * cornerFactor;
      const currentKmh = v.getSpeedKmh();

      let throttle = 0;
      let brake = 0;
      if (currentKmh < desiredKmh - 2) {
        throttle = clamp((desiredKmh - currentKmh) / 18, 0.22, 0.85);
      } else if (currentKmh > desiredKmh + 2.5) {
        brake = clamp((currentKmh - desiredKmh) / 20, 0.25, 0.85);
      }

      v.setControls(throttle, brake, steer, false);

      // Unstuck watchdog if wedged without an obstacle hit
      if (!nearTestObstacle && absSpeedMs < 0.75 && throttle > 0.2) {
        slot.stuckTimer += dt;
        if (slot.stuckTimer > 5.0) {
          slot.stuckTimer = 0;
          this.relocateSlotToRoad(slot, slotIndex, 120, 360);
        }
      } else {
        slot.stuckTimer = 0;
      }
    }
  }

  private relocateSlotToRoad(
    slot: TrafficSlot,
    slotIndex: number,
    minDistM: number,
    maxDistM: number
  ): void {
    const placement = this.pickSpawnEdgeAndPose(
      this.scratchFocusPos,
      minDistM,
      maxDistM,
      slotIndex,
      slot.vehicle
    );
    slot.currentEdge = placement.edge;
    slot.pointIdx = placement.pointIdx;
    slot.laneIndex = slotIndex % Math.max(1, placement.edge.lanes);
    slot.blockedTimer = 0;
    slot.stuckTimer = 0;
    slot.wasPlayerControlled = false;
    slot.postExitParkTimer = 0;

    const spawnY = slot.vehicle.getRestSpawnHeight();
    slot.vehicle.setControls(0, 0, 0, false);
    slot.vehicle.setWorldPose(placement.x, spawnY, placement.z, placement.yaw);
  }

  private enforceSeaSplashReset(): void {
    for (let i = 0; i < this.allVehicles.length; i++) {
      const v = this.allVehicles[i];
      v.getPosition(this.scratchPos);
      if (this.scratchPos.y < SPLASH_RESET_THRESHOLD_Y) {
        if (
          !this.oceanAndCoast.isOverSea(this.scratchPos.x, this.scratchPos.z) &&
          !this.chunkStreamer.isPointInLoadedChunk(
            this.scratchPos.x,
            this.scratchPos.z
          )
        ) {
          continue;
        }

        const fromY = this.scratchPos.y;
        const node = this.findNearestRoadNodeWithFallback(
          this.scratchPos.x,
          this.scratchPos.z
        );
        if (!node) continue;

        let yaw = 0;
        const outgoing = this.outgoingEdges.get(node.id);
        let resetEdge: RoadEdge | null = null;
        if (outgoing && outgoing.length > 0) {
          resetEdge = outgoing[0];
          const segs = this.edgeSegments.get(resetEdge.id);
          if (segs && segs.length > 0) {
            yaw = Math.atan2(-segs[0].tx, -segs[0].tz);
          }
        }

        v.resetToRoad(node, yaw);
        v.splashResetCount++;

        // Keep AI slot route synchronized after sea reset
        if (resetEdge && i < this.slots.length && this.slots[i].vehicle === v) {
          const slot = this.slots[i];
          slot.currentEdge = resetEdge;
          slot.pointIdx = resetEdge.points.length > 1 ? 1 : 0;
          slot.blockedTimer = 0;
          slot.stuckTimer = 0;
        }

        this.engine.eventBus.emit('VEHICLE_SPLASH_RESET', {
          vehicleId: v.id,
          fromY,
          toPosition: [node.x, 0, node.z],
        });
      }
    }
  }

  private findNearestRoadNodeWithFallback(x: number, z: number): RoadNode | null {
    const streamed = this.chunkStreamer.findNearestRoadNode(x, z);
    if (streamed) return streamed;

    const nodes = this.roadGraph?.nodes;
    if (!nodes || nodes.length === 0) return null;

    let bestLoaded: RoadNode | null = null;
    let bestLoadedD2 = Infinity;
    let bestAny = nodes[0];
    let bestAnyD2 = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const dx = n.x - x;
      const dz = n.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestAnyD2) {
        bestAnyD2 = d2;
        bestAny = n;
      }
      if (this.chunkStreamer.isPointInLoadedChunk(n.x, n.z) && d2 < bestLoadedD2) {
        bestLoadedD2 = d2;
        bestLoaded = n;
      }
    }
    return bestLoaded ?? bestAny;
  }

  private rebuildActiveAiView(): void {
    this.activeAiView.length = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const v = this.slots[i].vehicle;
      if (!v.isPlayerControlled && !v.isExploded) {
        this.activeAiView.push(v);
      }
    }
  }

  update(dt: number, _alpha: number): void {
    if (!this.initialized || this.disposed) return;
    this.elapsedSec += dt;
    this.instancer.sync(
      this.allVehicles,
      this.engine.getTimeOfDay(),
      this.elapsedSec
    );
  }

  getActiveVehicles(): ReadonlyArray<IVehicleController> {
    return this.activeAiView;
  }

  getAllManagedVehicles(): ReadonlyArray<IVehicleController> {
    return this.allVehicles;
  }

  getVehicleById(id: string): IVehicleController | null {
    return this.vehicleById.get(id) ?? null;
  }

  findNearestHijackableVehicle(
    pos: THREE.Vector3,
    maxDistanceMeters: number
  ): { vehicle: IVehicleController; distance: number } | null {
    let bestVehicle: IVehicleController | null = null;
    let bestDist = maxDistanceMeters;

    for (let i = 0; i < this.allVehicles.length; i++) {
      const v = this.allVehicles[i];
      if (v.isExploded || v.isPlayerControlled) continue;

      v.getPosition(this.scratchPos);
      v.getQuaternion(this.scratchQuat);
      this.scratchInvQuat.copy(this.scratchQuat).invert();

      this.scratchLocalDelta
        .subVectors(pos, this.scratchPos)
        .applyQuaternion(this.scratchInvQuat);

      const [hx, hy, hz] = v.getHalfExtents();
      const cx = clamp(this.scratchLocalDelta.x, -hx, hx);
      const cy = clamp(this.scratchLocalDelta.y, -hy, hy);
      const cz = clamp(this.scratchLocalDelta.z, -hz, hz);

      const dist = Math.hypot(
        this.scratchLocalDelta.x - cx,
        this.scratchLocalDelta.y - cy,
        this.scratchLocalDelta.z - cz
      );

      if (dist <= bestDist) {
        bestDist = dist;
        bestVehicle = v;
      }
    }

    return bestVehicle ? { vehicle: bestVehicle, distance: bestDist } : null;
  }

  findVehicleByArchetype(
    archetype?: VehicleArchetype
  ): IVehicleController | null {
    this.getFocusPosition(this.scratchFocusPos);
    let bestMovingClear: IVehicleController | null = null;
    let bestMovingClearD2 = Infinity;
    let bestClear: IVehicleController | null = null;
    let bestClearD2 = Infinity;
    let bestLand: IVehicleController | null = null;
    let bestLandD2 = Infinity;
    let bestAny: IVehicleController | null = null;
    let bestAnyD2 = Infinity;

    for (let i = 0; i < this.allVehicles.length; i++) {
      const v = this.allVehicles[i];
      if (v.isExploded) continue;
      if (archetype && v.archetype !== archetype) continue;

      v.getPosition(this.scratchPos);
      const dx = this.scratchPos.x - this.scratchFocusPos.x;
      const dz = this.scratchPos.z - this.scratchFocusPos.z;
      const d2 = dx * dx + dz * dz;

      if (d2 < bestAnyD2) {
        bestAnyD2 = d2;
        bestAny = v;
      }

      if (
        v.isPlayerControlled ||
        this.oceanAndCoast.isOverSea(this.scratchPos.x, this.scratchPos.z)
      ) {
        continue;
      }

      if (d2 < bestLandD2) {
        bestLandD2 = d2;
        bestLand = v;
      }

      v.getQuaternion(this.scratchQuat);
      this.scratchForward.set(0, 0, -1).applyQuaternion(this.scratchQuat);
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

      const halfExt = v.getHalfExtents();
      const halfH = halfExt[1];
      const halfLength = halfExt[2];
      const rayY = Math.max(0.55, this.scratchPos.y - halfH + 0.7);
      this.scratchRayOrigin.set(
        this.scratchPos.x + fx * (halfLength + 0.35),
        rayY,
        this.scratchPos.z + fz * (halfLength + 0.35)
      );
      this.scratchRayDir.set(fx, -0.02, fz).normalize();

      const hit = this.engine.physics.castRay(
        this.scratchRayOrigin,
        this.scratchRayDir,
        5.5,
        OBSTACLE_RAY_GROUPS,
        v.getChassisCollider(),
        true
      );
      if (hit === null) {
        if (d2 < bestClearD2) {
          bestClearD2 = d2;
          bestClear = v;
        }
        const absSpeedMs = Math.abs(v.getSpeedMs());
        if (absSpeedMs > 0.3 && d2 < bestMovingClearD2) {
          bestMovingClearD2 = d2;
          bestMovingClear = v;
        }
      }
    }
    return bestMovingClear ?? bestClear ?? bestLand ?? bestAny;
  }

  getNearestTrafficVehicleId(pos?: THREE.Vector3): string | null {
    const refPos = pos ?? this.getFocusPosition(this.scratchFocusPos);
    let bestId: string | null = null;
    let bestD2 = Infinity;

    for (let i = 0; i < this.slots.length; i++) {
      const v = this.slots[i].vehicle;
      if (v.isExploded || v.isPlayerControlled) continue;

      v.getPosition(this.scratchPos);
      const dx = this.scratchPos.x - refPos.x;
      const dz = this.scratchPos.z - refPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = v.id;
      }
    }
    return bestId;
  }

  placeObstacleAheadOfVehicle(
    vehicleId: string,
    distanceMeters = 8
  ): { obstacleId: string } | null {
    const v = this.vehicleById.get(vehicleId);
    if (!v) return null;

    v.getPosition(this.scratchPos);
    v.getQuaternion(this.scratchQuat);
    this.scratchForward.set(0, 0, -1).applyQuaternion(this.scratchQuat);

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

    const halfExt = v.getHalfExtents();
    const halfLength = halfExt[2];
    const dist = halfLength + distanceMeters;
    const ox = this.scratchPos.x + fx * dist;
    const oy = Math.max(1.0, this.scratchPos.y - halfExt[1] + 1.0);
    const oz = this.scratchPos.z + fz * dist;
    const yaw = Math.atan2(-fx, -fz);

    this.scratchQuat.setFromAxisAngle(UP_Y, yaw);

    const rapier = this.engine.physics.rapier;
    const world = this.engine.physics.world;
    const bodyDesc = rapier.RigidBodyDesc.fixed()
      .setTranslation(ox, oy, oz)
      .setRotation({
        x: this.scratchQuat.x,
        y: this.scratchQuat.y,
        z: this.scratchQuat.z,
        w: this.scratchQuat.w,
      });
    const body = world.createRigidBody(bodyDesc);
    const colliderDesc = rapier.ColliderDesc.cuboid(1.8, 1.0, 1.0)
      .setCollisionGroups(TEST_OBSTACLE_GROUPS);
    const collider = world.createCollider(colliderDesc, body);
    world.propagateModifiedBodyPositionsToColliders();

    const geom = new THREE.BoxGeometry(3.6, 2.0, 2.0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.7,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(ox, oy, oz);
    mesh.quaternion.copy(this.scratchQuat);
    this.engine.scene.add(mesh);

    const obstacleId = `test_obstacle_${++this.obstacleSeq}`;
    this.testObstacles.push({ id: obstacleId, body, collider, mesh });
    return { obstacleId };
  }

  clearTestObstacles(): void {
    const world = this.engine.physics.world;
    for (let i = 0; i < this.testObstacles.length; i++) {
      const obs = this.testObstacles[i];
      world.removeRigidBody(obs.body);
      this.engine.scene.remove(obs.mesh);
      obs.mesh.geometry.dispose();
      (obs.mesh.material as THREE.Material).dispose();
    }
    this.testObstacles.length = 0;
  }

  moveVehicleToSea(vehicleId: string): boolean {
    const v = this.vehicleById.get(vehicleId);
    if (!v) return false;

    v.getPosition(this.scratchPos);
    let seaX = -450;
    let seaZ = 0;

    // Try scanning directly west from current vehicle position first
    const offsets = [80, 160, 260, 400, 600, 900];
    let found = false;
    for (let i = 0; i < offsets.length; i++) {
      const cx = this.scratchPos.x - offsets[i];
      const cz = this.scratchPos.z;
      if (this.oceanAndCoast.isOverSea(cx, cz)) {
        seaX = cx;
        seaZ = cz;
        found = true;
        break;
      }
    }

    if (!found && !this.oceanAndCoast.isOverSea(seaX, seaZ)) {
      const seawall = this.chunkStreamer.getSeawall();
      if (seawall.points.length > 0) {
        const mid = seawall.points[Math.floor(seawall.points.length * 0.5)];
        seaX = mid.x - mid.nx * 120;
        seaZ = mid.z - mid.nz * 120;
      }
    }

    // Place below SPLASH_RESET_THRESHOLD_Y (-1.2m) and let fixedUpdate trigger reset
    v.setWorldPose(seaX, -2.0, seaZ, 0);
    return true;
  }

  /** Test hook: park the nearest other AI vehicle directly behind `vehicleId`. */
  placeNeighborBehindVehicle(vehicleId: string, gapMeters = 1.5): string | null {
    const target = this.vehicleById.get(vehicleId);
    if (!target || target.isExploded) return null;

    target.getPosition(this.scratchPos);
    const tx = this.scratchPos.x;
    const ty = this.scratchPos.y;
    const tz = this.scratchPos.z;

    let best: IVehicleController | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.allVehicles.length; i++) {
      const v = this.allVehicles[i];
      if (v === target || v.isExploded || v.isPlayerControlled) continue;
      v.getPosition(this.scratchPos);
      const d = Math.hypot(this.scratchPos.x - tx, this.scratchPos.z - tz);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    if (!best) return null;

    // Local +Z is the tail (nose is -Z); yaw maps local +Z to (sin, 0, cos)
    target.getQuaternion(this.scratchQuat);
    this.scratchLocalDelta.set(0, 0, 1).applyQuaternion(this.scratchQuat);
    this.scratchLocalDelta.y = 0;
    this.scratchLocalDelta.normalize();
    const yaw = Math.atan2(this.scratchLocalDelta.x, this.scratchLocalDelta.z);
    const dist = target.getHalfExtents()[2] + best.getHalfExtents()[2] + gapMeters;

    const neighbor = this.vehicleById.get(best.id);
    if (!neighbor) return null;
    neighbor.setWorldPose(
      tx + this.scratchLocalDelta.x * dist,
      ty + 0.3,
      tz + this.scratchLocalDelta.z * dist,
      yaw
    );
    best.setControls(0, 1, 0, true);
    return best.id;
  }

  getDebugState(): MTownDebugState['traffic'] {
    const vehicles: VehicleStateSnapshot[] = [];
    let activeCount = 0;

    for (let i = 0; i < this.slots.length; i++) {
      const v = this.slots[i].vehicle;
      if (!v.isExploded && !v.isPlayerControlled) {
        activeCount++;
      }
      vehicles.push(v.getSnapshot());
    }

    return {
      activeCount,
      vehicles,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.clearTestObstacles();
    this.instancer.dispose();

    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].vehicle.dispose();
    }
    this.slots.length = 0;
    this.allVehicles.length = 0;
    this.externalVehicles.length = 0;
    this.activeAiView.length = 0;
    this.vehicleById.clear();
    this.vehicleByColliderHandle.clear();
  }
}
