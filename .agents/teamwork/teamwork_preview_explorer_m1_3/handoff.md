# M1 Explorer 3 Handoff — Shared TypeScript Contracts (`src/core/types.ts`) & `src/main.ts` M1 Stub

**Summary:** Reconciled all map-pipeline, core engine, physics, world, vehicle/traffic, player/crowd, combat/police, HUD, and `window.__MTOWN_DEBUG__` TypeScript contracts into a zero-circular-dependency leaf module (`src/core/types.ts`) using `PROJECT.md`'s locked constants (`LAT0 = 18.9400`, `LON0 = 72.8230`, `EARTH_RADIUS_M = 6378137`, `CHUNK_SIZE = 250`), plus a strict-mode-clean `src/main.ts` M1 stub ready for `npx tsc --noEmit` and `npm run build`.

---

## 1. Observation

1. **Workspace state (`/Users/parth/code/mtown`)**:
   - Observed via `list_dir`: greenfield repository containing `.agents/`, `ORIGINAL_REQUEST.md` (7,991 bytes), `PROJECT.md` (16,781 bytes), and `data/marine-drive.osm.json` (1,099,410 bytes). No `package.json`, `tsconfig.json`, `vite.config.ts`, or `src/` exists yet.
   - Observed via `run_command` (`node -v`): `Node.js v24.21.0`. Note that inline `-e` eval does not strip TypeScript annotations, whereas `.ts` files under `--experimental-strip-types` require erasable TS syntax and explicit `.ts` extensions on relative imports unless executed via `tsx`/`esbuild`.
2. **Authoritative locks in `/Users/parth/code/mtown/PROJECT.md`**:
   - **Lines 7–13**: `LAT0 = 18.9400`, `LON0 = 72.8230`, `R = 6378137`, `CHUNK_SIZE = 250` (`cx = Math.floor(x / 250)`, `cz = Math.floor(z / 250)`), `+X` East, `-Z` North, `+Z` South, `+Y` Up (road `y = 0.0`, seawall top `y = 1.1m`, sea `y = -1.5m`).
   - **Lines 14–22**: 7 Rapier collision group bits (`WORLD_GROUND` .. `PROJECTILE`) packed via `(membership << 16) | filter`, with wheel raycast filter `(WORLD_GROUND | WORLD_SEAWALL | WORLD_BUILDING)`.
   - **Lines 123–129**: Exact schemas for `road_graph.json`, `seawall.json`, `pedestrian_paths.json`, `chunk_<cx>_<cz>.json`, plus `manifest.json` and `public/models/manifest.json`.
   - **Lines 131–149**: Interface expectations for `Updatable`, `AssetLoader`, `VehicleController`, `TrafficManager`, `PlayerController`, `CrowdManager`, `WeaponSystem`, `ExplosionSystem`, `WantedSystem`, and `window.__MTOWN_DEBUG__`.
3. **Discrepancies observed between `PROJECT.md`, `survey_2/handoff.md`, and `survey_3/handoff.md`**:
   - **Projection origin**: `survey_2/handoff.md:68` drafted `lat0 = 18.9380`, whereas `PROJECT.md:7` and `survey_1/BRIEFING.md:37` lock `LAT0 = 18.9400, LON0 = 72.8230, EARTH_RADIUS_M = 6378137`.
   - **`ChunkData` schema**: `survey_2/handoff.md:309–321` omitted `buildings[].id`, `buildings[].holes?`, `roads[].oneway`, and used singular `landPolygon?`, whereas `PROJECT.md:129` specifies `buildings[].id`, `holes?`, `roads[].oneway`, and `landPolygons: Array<[number, number][][]>`.
   - **Tuple mutability & naming**: `survey_2/handoff.md:173` defined `Vec3Tuple = readonly [number, number, number]` and `WeaponId`, whereas `survey_3/handoff.md:191,218` used mutable `[number, number, number]` and `WeaponSlot`. Under `"strict": true`, assigning `readonly [number, number, number]` to `[number, number, number]` fails TS2345.
   - **`LoadedVehicleAsset.bodyMesh`**: `survey_2/handoff.md:287` typed `bodyMesh: THREE.Mesh` while noting `(or root group if GLB)`, which would fail strict assignment for multi-mesh `.glb` groups.
   - **`MTownDebugState.lighting`**: `survey_3/handoff.md:200–203` listed `streetlightEmissive` and `windowEmissive`, while `survey_2/handoff.md:213–214` also drives `stadiumFloodlight` and `vehicleHeadlight` emissives.

---

## 2. Logic Chain

### 2.1 Conflict Resolution & Synthesis
1. **Projection Constants & Helpers**: Adopt `PROJECT.md:7,13` verbatim (`LAT0 = 18.94`, `LON0 = 72.823`, `EARTH_RADIUS_M = 6378137`, `CHUNK_SIZE = 250`). Export `projectLatLon(lat, lon)`, `unprojectXZ(x, z)`, `worldToChunk(x, z)`, and `chunkKey(cx, cz)` from `src/core/types.ts` as pure functions with zero external runtime dependencies.
2. **Sharing vs. Mirroring with `scripts/build-osm-chunks.ts`**:
   - If `tsconfig.json` includes `"noEmit": true` and `"allowImportingTsExtensions": true` (recommended for Vite + `tsc --noEmit`), `scripts/build-osm-chunks.ts` can directly `import { LAT0, LON0, EARTH_RADIUS_M, CHUNK_SIZE, projectLatLon, worldToChunk, chunkKey, type ChunkData, ... } from '../src/core/types.ts'` and run under both `npx tsx` and native `node --experimental-strip-types`.
   - Because `src/core/types.ts` uses **only erasable TypeScript** (`import type`, `interface`, `type`, `as const`, `declare global` — zero `enum`s, zero `namespace`s, zero parameter properties) and **zero runtime imports**, Node's type-stripping never attempts to load `three` or `@dimforge/rapier3d-compat` when running `build-osm-chunks.ts`.
   - Even if M1 executes `build-osm-chunks.ts` with mirrored constants (e.g. if `allowImportingTsExtensions` is omitted), embedding `origin: { lat0: LAT0, lon0: LON0, earthRadiusM: EARTH_RADIUS_M }` and `chunkSize: CHUNK_SIZE` in `manifest.json` and `road_graph.json` lets tests assert 100% numeric parity.
3. **Zero Circular Dependencies**:
   - Make `src/core/types.ts` a strict **dependency leaf**: it imports **zero** files from `src/` or `scripts/`, and uses **only `import type`** for `three` and `@dimforge/rapier3d-compat`.
   - Define `I*` contracts (`IEventBus`, `IInputManager`, `IPhysicsWorld`, `IEngine`, `IAssetLoader`, `IChunkStreamer`, `IOceanAndCoast`, `IPropsInstancer`, `IVehicleController`, `ITrafficManager`, `IPlayerController`, `ICameraRig`, `ICrowdManager`, `IExplosionSystem`, `IWeaponSystem`, `IWantedSystem`, `IHUD`) inside `src/core/types.ts` so modules reference each other via `types.ts` interfaces rather than concrete cross-imports where mutual references occur (e.g. `Engine` <-> `InputManager`/`PhysicsWorld`/`EventBus`, `PlayerController` <-> `VehicleController`).
4. **Type-Check & Ergonomic Reconciliations**:
   - Define `export type Vec3Tuple = [number, number, number];` (mutable) so it satisfies both `[number, number, number]` fields in `MTownDebugState` and `readonly` parameters.
   - Export `export type WeaponSlot = 1 | 2 | 3 | 4;` and `export type WeaponId = WeaponSlot;` so both names compile identically.
   - Type `LoadedVehicleAsset.bodyMesh` as `THREE.Object3D` so both procedural `THREE.Mesh` and multi-part `.glb` `THREE.Group` satisfy strict checks.
   - Pack Rapier collision groups with `>>> 0` (`(((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0`) to ensure unsigned 32-bit values.
   - Augment `Window` via `declare global { interface Window { __MTOWN_DEBUG__?: MTownDebugAPI; } }` inside `src/core/types.ts`.

---

### 2.2 Complete Proposed `src/core/types.ts`

```ts
import type * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';

// ============================================================================
// 1. Locked Projection, World & Simulation Constants (PROJECT.md)
// ============================================================================

export const LAT0 = 18.9400;
export const LON0 = 72.8230;
export const EARTH_RADIUS_M = 6378137;
export const CHUNK_SIZE = 250;

export const DEG_TO_RAD = Math.PI / 180;
export const COS_LAT0 = Math.cos(LAT0 * DEG_TO_RAD);

export const FIXED_DT = 1 / 60;
export const SEA_LEVEL_Y = -1.5;
export const SPLASH_RESET_THRESHOLD_Y = -1.2;
export const SEAWALL_HEIGHT_M = 1.1;

export type Point2D = [number, number]; // [x, z] in world meters (+X East, -Z North)
export type Vec3Tuple = [number, number, number];

export interface ChunkCoords {
  cx: number;
  cz: number;
}

export function projectLatLon(lat: number, lon: number): Point2D {
  const x = (lon - LON0) * DEG_TO_RAD * EARTH_RADIUS_M * COS_LAT0;
  const z = -(lat - LAT0) * DEG_TO_RAD * EARTH_RADIUS_M;
  return [x, z];
}

export function unprojectXZ(x: number, z: number): { lat: number; lon: number } {
  const lon = LON0 + x / (DEG_TO_RAD * EARTH_RADIUS_M * COS_LAT0);
  const lat = LAT0 - z / (DEG_TO_RAD * EARTH_RADIUS_M);
  return { lat, lon };
}

export function worldToChunk(x: number, z: number): ChunkCoords {
  return {
    cx: Math.floor(x / CHUNK_SIZE),
    cz: Math.floor(z / CHUNK_SIZE),
  };
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx}_${cz}`;
}

// ============================================================================
// 2. Rapier3D Collision Groups
// ============================================================================

export const CollisionGroup = {
  WORLD_GROUND: 1 << 0,
  WORLD_BUILDING: 1 << 1,
  WORLD_SEAWALL: 1 << 2,
  VEHICLE_CHASSIS: 1 << 3,
  PLAYER_BODY: 1 << 4,
  PEDESTRIAN: 1 << 5,
  PROJECTILE: 1 << 6,
} as const;

export const WHEEL_RAYCAST_FILTER =
  CollisionGroup.WORLD_GROUND |
  CollisionGroup.WORLD_SEAWALL |
  CollisionGroup.WORLD_BUILDING;

export function makeCollisionGroups(membership: number, filter: number): number {
  return (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
}

// ============================================================================
// 3. Domain Enums / Unions
// ============================================================================

export type TimeOfDay = 'DAY' | 'SUNSET' | 'NIGHT';
export type PlayerMode = 'ON_FOOT' | 'IN_VEHICLE';
export type VehicleArchetype = 'taxi' | 'bus' | 'rickshaw' | 'police' | 'sedan';
export type WeaponSlot = 1 | 2 | 3 | 4; // 1: Unarmed, 2: Pistol, 3: Assault Rifle, 4: RPG
export type WeaponId = WeaponSlot;
export type WeaponFireMode = 'MELEE' | 'SEMI' | 'AUTO' | 'PROJECTILE';
export type PedestrianState = 'STROLL' | 'FLEE' | 'RAGDOLL';
export type LandmarkId = 'air_india' | 'trident' | 'oberoi' | 'wankhede' | 'churchgate';
export type MouseButton = 0 | 1 | 2;

// ============================================================================
// 4. Offline OSM Map Pipeline Artifacts (public/map-chunks/* & models/*)
// ============================================================================

export interface RoadNode {
  id: string;
  x: number;
  z: number;
  edgeIds: string[];
}

export interface RoadEdge {
  id: string;
  from: string;
  to: string;
  points: Point2D[];
  length: number;
  lanes: number;
  oneway: boolean;
  speedLimitKmh: number;
  highway: string;
  name?: string;
}

export interface RoadGraphData {
  origin: {
    lat0: number;
    lon0: number;
    earthRadiusM: number;
  };
  nodes: RoadNode[];
  edges: RoadEdge[];
}

export interface SeawallPoint {
  x: number;
  z: number;
  nx: number; // Unit landward normal (+East / inward)
  nz: number;
  isChowpatty: boolean;
}

export interface SeawallData {
  points: SeawallPoint[];
}

export interface PedestrianPathsData {
  promenades: Point2D[][];
  plazas: Point2D[][];
  sidewalks: Point2D[][];
}

export interface ChunkBuilding {
  id: string;
  footprint: Point2D[];
  holes?: Point2D[][];
  height: number;
  colorHex: number; // 24-bit RGB integer, e.g. 0xf5e6c8
  landmarkId?: LandmarkId;
}

export interface ChunkRoad {
  points: Point2D[];
  width: number;
  lanes: number;
  oneway: boolean;
}

export interface ChunkSidewalk {
  points: Point2D[];
  width: number;
}

export interface ChunkData {
  cx: number;
  cz: number;
  buildings: ChunkBuilding[];
  roads: ChunkRoad[];
  sidewalks: ChunkSidewalk[];
  landPolygons: Point2D[][][]; // Array of polygons: [outerRing, ...holeRings]
}

export interface MapManifestChunkEntry {
  key: string;
  cx: number;
  cz: number;
  file: string;
  buildingCount: number;
  roadCount: number;
}

export interface MapManifestData {
  version: number;
  origin: {
    lat0: number;
    lon0: number;
    earthRadiusM: number;
  };
  chunkSize: number;
  bounds: {
    minCx: number;
    maxCx: number;
    minCz: number;
    maxCz: number;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  spawnPoint: {
    x: number;
    y: number;
    z: number;
    yaw: number;
  };
  chunks: MapManifestChunkEntry[];
  stats: {
    roadNodeCount: number;
    roadEdgeCount: number;
    seawallPointCount: number;
    buildingCount: number;
  };
}

export interface ModelsManifestData {
  models: string[]; // e.g. [] when no .glb overrides exist
}

// ============================================================================
// 5. Core Engine, EventBus, Input, Physics & AssetLoader Contracts
// ============================================================================

export interface Updatable {
  fixedUpdate?(dt: number): void;
  update?(dt: number, alpha: number): void;
  dispose?(): void;
}

export interface EngineEventMap {
  TIME_OF_DAY_CHANGED: { mode: TimeOfDay; progress: number; isNight: boolean };
  GUNSHOT_FIRED: { origin: Vec3Tuple; direction: Vec3Tuple; weaponSlot: WeaponSlot; isPlayer: boolean };
  EXPLOSION_TRIGGERED: {
    position: Vec3Tuple;
    radius: number;
    force: number;
    damage: number;
    byPlayer: boolean;
    sourceId?: string;
  };
  VEHICLE_ENTERED: { vehicleId: string; archetype: VehicleArchetype };
  VEHICLE_EXITED: { vehicleId: string; exitPosition: Vec3Tuple };
  VEHICLE_EXPLODED: { vehicleId: string; position: Vec3Tuple; byPlayer: boolean };
  VEHICLE_SPLASH_RESET: { vehicleId: string; fromY: number; toPosition: Vec3Tuple };
  VEHICLE_HORN: { vehicleId: string; position: Vec3Tuple };
  PEDESTRIAN_STRUCK: { pedId: number; position: Vec3Tuple; impulse: Vec3Tuple; byPlayer: boolean };
  WANTED_LEVEL_CHANGED: { level: number; heat: number };
  WEAPON_CHANGED: { slot: WeaponSlot; name: string };
  PLAYER_DAMAGED: { health: number; maxHealth: number; delta: number };
  CHUNK_LOADED: { key: string; cx: number; cz: number };
  CHUNK_UNLOADED: { key: string; cx: number; cz: number };
}

export interface IEventBus {
  on<K extends keyof EngineEventMap>(
    event: K,
    listener: (payload: EngineEventMap[K]) => void
  ): () => void;
  off<K extends keyof EngineEventMap>(
    event: K,
    listener: (payload: EngineEventMap[K]) => void
  ): void;
  emit<K extends keyof EngineEventMap>(event: K, payload: EngineEventMap[K]): void;
  clear?(): void;
}

export interface IInputManager {
  isKeyDown(code: string): boolean;
  wasKeyPressed(code: string): boolean;
  wasKeyReleased(code: string): boolean;
  isMouseDown(button: MouseButton): boolean;
  wasMousePressed(button: MouseButton): boolean;
  consumeLookDelta(out: THREE.Vector2): void;
  getScrollDelta(): number;
  isPointerLocked(): boolean;
  requestPointerLock(): void;
  endFrame(): void;
  dispose(): void;
}

export interface IPhysicsWorld {
  readonly world: RAPIER.World;
  readonly rapier: typeof RAPIER;
  init(): Promise<void>;
  step(fixedDt: number): void;
  castRay(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxToi: number,
    filterGroups: number,
    excludeCollider?: RAPIER.Collider
  ): RAPIER.RayColliderHit | null;
  dispose(): void;
}

export interface SharedWorldMaterials {
  roadAsphalt: THREE.MeshStandardMaterial;
  sidewalkConcrete: THREE.MeshStandardMaterial;
  artDecoFacade: THREE.MeshStandardMaterial;
  buildingWindows: THREE.MeshStandardMaterial;
  parkGround: THREE.MeshStandardMaterial;
  streetLightBulb: THREE.MeshStandardMaterial;
  stadiumFloodlight: THREE.MeshStandardMaterial;
  vehicleHeadlight: THREE.MeshStandardMaterial;
  vehicleHeadlightBeam: THREE.MeshBasicMaterial;
}

export interface RenderStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  frameCount: number;
}

export interface LightingTelemetry {
  streetlightEmissive: number;
  windowEmissive: number;
  floodlightEmissive: number;
  headlightEmissive: number;
}

export interface IEngine {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly eventBus: IEventBus;
  readonly input: IInputManager;
  readonly physics: IPhysicsWorld;
  readonly materials: SharedWorldMaterials;
  registerSystem(system: Updatable): void;
  setTimeOfDay(mode: TimeOfDay, immediate?: boolean): void;
  cycleTimeOfDay(): TimeOfDay;
  getTimeOfDay(): TimeOfDay;
  getTimeProgress(): number;
  getLightingTelemetry(): LightingTelemetry;
  getRenderStats(): RenderStats;
  start(): void;
  dispose(): void;
}

export interface VehicleTintConfig {
  primaryColor: number;
  secondaryColor?: number;
  accentColor?: number;
}

export interface LoadedVehicleAsset {
  group: THREE.Group;
  bodyMesh: THREE.Object3D;
  wheels: THREE.Object3D[]; // 3 for rickshaw, 4 for taxi/bus/sedan/police
  headlightMeshes: THREE.Object3D[];
  isProceduralFallback: boolean;
}

export interface LoadedCharacterAsset {
  group: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  clips: Record<string, THREE.AnimationAction>;
  isProceduralFallback: boolean;
}

export interface AssetStatus {
  loadedGlb: string[];
  proceduralFallbacks: string[];
}

export interface IAssetLoader {
  preloadAll(): Promise<void>;
  createVehicle(
    archetype: VehicleArchetype,
    tint?: Partial<VehicleTintConfig>
  ): LoadedVehicleAsset;
  createCharacter(tintColor?: number): LoadedCharacterAsset;
  getAssetStatus(): AssetStatus;
}

// ============================================================================
// 6. World, Vehicles, Player, Crowds, Combat, Police & HUD Contracts
// ============================================================================

export interface IChunkStreamer extends Updatable {
  init(): Promise<void>;
  updateFocusPosition(worldX: number, worldZ: number): void;
  getActiveChunkCount(): number;
  getManifest(): MapManifestData;
  getRoadGraph(): RoadGraphData;
  getSeawall(): SeawallData;
  getPedestrianPaths(): PedestrianPathsData;
  findNearestRoadNode(x: number, z: number): RoadNode | null;
}

export interface IOceanAndCoast extends Updatable {
  init(seawall: SeawallData): void;
  getSeaLevel(): number;
  isOverSea(x: number, z: number): boolean;
  hasOcean(): boolean;
  hasSeawall(): boolean;
}

export interface IPropsInstancer extends Updatable {
  init(seawall: SeawallData, manifest: MapManifestData): void;
  getStreetlightCount(): number;
}

export interface VehicleDefinition {
  archetype: VehicleArchetype;
  displayName: string;
  dimensions: Vec3Tuple; // [width, height, length] in meters
  mass: number;
  centerOfMassOffset: Vec3Tuple;
  maxHp: number;
  maxSpeedKmh: number;
  maxEngineForce: number;
  maxBrakeForce: number;
  maxSteerAngle: number;
  wheelCount: 3 | 4;
  wheelRadius: number;
  wheelWidth: number;
  suspensionRestLength: number;
  defaultTint: VehicleTintConfig;
}

export interface VehicleStateSnapshot {
  id: string;
  archetype: VehicleArchetype;
  position: Vec3Tuple;
  speed: number; // m/s
  hp: number;
  maxHp: number;
  isBraking: boolean;
  isExploded: boolean;
  isPlayerControlled: boolean;
  wheelCount: number;
  wheelWorldPositions: Vec3Tuple[];
  hornCount: number;
  splashResetCount: number;
}

export interface IVehicleController {
  readonly id: string;
  readonly archetype: VehicleArchetype;
  readonly maxHp: number;
  readonly wheelCount: 3 | 4;
  isPlayerControlled: boolean;
  hp: number;
  isExploded: boolean;
  isBraking: boolean;
  hornCount: number;
  splashResetCount: number;
  getPosition(out: THREE.Vector3): THREE.Vector3;
  getQuaternion(out: THREE.Quaternion): THREE.Quaternion;
  getSpeedMs(): number;
  getSpeedKmh(): number;
  getHalfExtents(): Vec3Tuple;
  getWheelWorldPositions(): Vec3Tuple[];
  resetToRoad(node: RoadNode, yaw?: number): void;
  applyDamage(
    amount: number,
    impulse?: THREE.Vector3,
    worldPoint?: THREE.Vector3,
    byPlayer?: boolean
  ): void;
  getSnapshot(): VehicleStateSnapshot;
}

export interface ITrafficManager extends Updatable {
  init(): void;
  getActiveVehicles(): ReadonlyArray<IVehicleController>;
  getAllManagedVehicles(): ReadonlyArray<IVehicleController>;
  getVehicleById(id: string): IVehicleController | null;
  findNearestHijackableVehicle(
    pos: THREE.Vector3,
    maxDistanceMeters: number
  ): { vehicle: IVehicleController; distance: number } | null;
  findVehicleByArchetype(archetype?: VehicleArchetype): IVehicleController | null;
  getNearestTrafficVehicleId(pos?: THREE.Vector3): string | null;
  placeObstacleAheadOfVehicle(
    vehicleId: string,
    distanceMeters?: number
  ): { obstacleId: string } | null;
  clearTestObstacles(): void;
  moveVehicleToSea(vehicleId: string): boolean;
  getDebugState(): MTownDebugState['traffic'];
}

export interface IPlayerController extends Updatable {
  readonly mode: PlayerMode;
  health: number;
  readonly maxHealth: number;
  isAiming: boolean;
  weaponSlot: WeaponSlot;
  getPosition(out: THREE.Vector3): THREE.Vector3;
  getVelocity(out: THREE.Vector3): THREE.Vector3;
  getCurrentVehicle(): IVehicleController | null;
  isGrounded(): boolean;
  teleportNear(position: THREE.Vector3): void;
  applyDamage(amount: number): void;
  getDebugState(): MTownDebugState['player'];
}

export interface ICameraRig extends Updatable {
  aimCameraAt(target: Vec3Tuple): void;
  addTrauma(amount: number): void;
  getAimRay(outOrigin: THREE.Vector3, outDir: THREE.Vector3): void;
}

export interface ICrowdManager extends Updatable {
  init(): void;
  getActiveCount(): number;
  getNearestPedestrianPos(from?: THREE.Vector3): Vec3Tuple | null;
  applyExplosionImpact(
    origin: THREE.Vector3,
    radius: number,
    impulseStrength: number
  ): void;
  getDebugState(): MTownDebugState['crowds'];
}

export interface WeaponConfig {
  slot: WeaponSlot;
  name: string;
  fireMode: WeaponFireMode;
  cooldownSec: number;
  range: number;
  damage: number;
  spreadRad: number;
}

export interface ExplosionOptions {
  radius?: number;
  force?: number;
  damage?: number;
  byPlayer?: boolean;
  sourceId?: string;
}

export interface IExplosionSystem extends Updatable {
  triggerExplosion(position: THREE.Vector3, options?: ExplosionOptions): void;
  getExplosionsCount(): number;
}

export interface IWeaponSystem extends Updatable {
  getActiveSlot(): WeaponSlot;
  setActiveSlot(slot: WeaponSlot): void;
  getDebugState(): MTownDebugState['combat'];
}

export interface PoliceUnitSnapshot {
  id: string;
  position: Vec3Tuple;
  speed: number;
  distanceToPlayer: number;
}

export interface IWantedSystem extends Updatable {
  getWantedStars(): number;
  getHeat(): number;
  addHeat(amount: number): void;
  getDebugState(): MTownDebugState['police'];
}

export interface HUDViewState {
  speedKmh: number;
  mode: PlayerMode;
  weaponSlot: WeaponSlot;
  weaponName: string;
  health: number;
  maxHealth: number;
  timeOfDay: TimeOfDay;
  wantedStars: number;
  fps: number;
  drawCalls: number;
  isAiming: boolean;
  interactionPrompt: string | null;
}

export interface IHUD extends Updatable {
  init(): void;
  togglePerfOverlay(): boolean;
  setInteractionPrompt(text: string | null): void;
  updateState(snapshot: HUDViewState): void;
  dispose(): void;
}

// ============================================================================
// 7. Debug & E2E Telemetry Contract (window.__MTOWN_DEBUG__)
// ============================================================================

export interface MTownDebugState {
  ready: boolean;
  frameCount: number;
  fps: number;
  drawCalls: number;
  triangles: number;
  timeOfDay: TimeOfDay;
  lighting: LightingTelemetry;
  world: {
    activeChunks: number;
    hasOcean: boolean;
    hasSeawall: boolean;
    streetlightInstances: number;
    roadNodeCount: number;
    roadEdgeCount: number;
  };
  assets: AssetStatus;
  player: {
    mode: PlayerMode;
    position: Vec3Tuple;
    velocity: Vec3Tuple;
    grounded: boolean;
    health: number;
    weaponSlot: WeaponSlot;
    isAiming: boolean;
    vehicleId: string | null;
    speedKmh: number;
  };
  traffic: {
    activeCount: number;
    vehicles: VehicleStateSnapshot[];
  };
  crowds: {
    activeCount: number;
    strollingCount: number;
    fleeingCount: number;
    ragdollCount: number;
  };
  combat: {
    shotsFired: number;
    rocketsFired: number;
    explosionsCount: number;
  };
  police: {
    wantedStars: number;
    heat: number;
    activeUnits: number;
    roadblockCount: number;
    units: PoliceUnitSnapshot[];
  };
}

export interface MTownDebugAPI {
  getState(): MTownDebugState;
  teleportPlayerNearVehicle(
    archetype?: VehicleArchetype
  ): { vehicleId: string; distance: number } | null;
  placeObstacleAheadOfVehicle(
    vehicleId: string,
    distanceMeters?: number
  ): { obstacleId: string } | null;
  clearTestObstacles(): void;
  moveVehicleToSea(vehicleId: string): boolean;
  aimCameraAt(target: Vec3Tuple): void;
  getNearestTrafficVehicleId(): string | null;
  getNearestPedestrianPos(): Vec3Tuple | null;
}

declare global {
  interface Window {
    __MTOWN_DEBUG__?: MTownDebugAPI;
  }
}
```

---

### 2.3 Complete Proposed `src/main.ts` M1 Stub

In M1 (`scaffold_and_map`), `Engine`, `PhysicsWorld`, `AssetLoader`, and `GameApp` do not yet exist (they belong to M2–M6). To keep `npx tsc --noEmit` (`"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`) and `npm run build` (`vite build`) 100% green in M1 while validating `src/core/types.ts` inside the Vite entry graph:

```ts
import {
  CHUNK_SIZE,
  EARTH_RADIUS_M,
  LAT0,
  LON0,
  type MTownDebugAPI,
  type MTownDebugState,
} from './core/types';

function createInitialDebugState(): MTownDebugState {
  return {
    ready: false,
    frameCount: 0,
    fps: 0,
    drawCalls: 0,
    triangles: 0,
    timeOfDay: 'DAY',
    lighting: {
      streetlightEmissive: 0,
      windowEmissive: 0,
      floodlightEmissive: 0,
      headlightEmissive: 0,
    },
    world: {
      activeChunks: 0,
      hasOcean: false,
      hasSeawall: false,
      streetlightInstances: 0,
      roadNodeCount: 0,
      roadEdgeCount: 0,
    },
    assets: {
      loadedGlb: [],
      proceduralFallbacks: [],
    },
    player: {
      mode: 'ON_FOOT',
      position: [0, 0, 0],
      velocity: [0, 0, 0],
      grounded: false,
      health: 100,
      weaponSlot: 1,
      isAiming: false,
      vehicleId: null,
      speedKmh: 0,
    },
    traffic: {
      activeCount: 0,
      vehicles: [],
    },
    crowds: {
      activeCount: 0,
      strollingCount: 0,
      fleeingCount: 0,
      ragdollCount: 0,
    },
    combat: {
      shotsFired: 0,
      rocketsFired: 0,
      explosionsCount: 0,
    },
    police: {
      wantedStars: 0,
      heat: 0,
      activeUnits: 0,
      roadblockCount: 0,
      units: [],
    },
  };
}

const scaffoldDebugApi: MTownDebugAPI = {
  getState: createInitialDebugState,
  teleportPlayerNearVehicle: () => null,
  placeObstacleAheadOfVehicle: () => null,
  clearTestObstacles: () => {},
  moveVehicleToSea: () => false,
  aimCameraAt: () => {},
  getNearestTrafficVehicleId: () => null,
  getNearestPedestrianPos: () => null,
};

window.__MTOWN_DEBUG__ = scaffoldDebugApi;

export const SCAFFOLD_PROJECTION = {
  lat0: LAT0,
  lon0: LON0,
  earthRadiusM: EARTH_RADIUS_M,
  chunkSize: CHUNK_SIZE,
} as const;
```

**Why this M1 stub does not break M2–M6:**
- Every exported constant/type in `types.ts` is consumed without unused-local/parameter lint failures.
- `window.__MTOWN_DEBUG__` is mounted synchronously with `ready: false` so any M1 smoke test sees zero console/page errors and zero external HTTP requests.
- M2 replaces `src/main.ts` with `Engine` + `AssetLoader` bootstrap (and M6 wires `GameApp`), importing from the unchanged `./core/types` contracts.

---

## 3. Caveats

1. **`@dimforge/rapier3d-compat` TypeScript import style**: Because `package.json` / `node_modules` are not yet installed in M1, verify upon `npm install @dimforge/rapier3d-compat` whether its `.d.ts` exposes a default export (`import type RAPIER from '@dimforge/rapier3d-compat'`) or named namespace exports (`import type * as RAPIER from '@dimforge/rapier3d-compat'`). Adjust that single `import type` line in `src/core/types.ts` if `tsc --noEmit` flags TS1192/TS2694.
2. **Import extension for `scripts/build-osm-chunks.ts`**: If `build-osm-chunks.ts` imports `'../src/core/types.ts'` (required by Node 24 `--experimental-strip-types`), `tsconfig.json` must include `"allowImportingTsExtensions": true` (paired with `"noEmit": true`). Alternatively, running `build-osm-chunks.ts` via `tsx` allows extensionless `'../src/core/types'`.
3. **Survey 1 file layout note**: `teamwork_preview_explorer_survey_1/handoff.md` did not exist on disk; Survey 1 findings were cross-referenced from `teamwork_preview_explorer_survey_1/BRIEFING.md` and `PROJECT.md`.

---

## 4. Conclusion

The TypeScript architecture for M1 is fully specified and conflict-free:
1. **`src/core/types.ts`** serves as an acyclic leaf module containing all projection constants/helpers (`LAT0 = 18.9400`, `LON0 = 72.8230`, `EARTH_RADIUS_M = 6378137`, `CHUNK_SIZE = 250`), collision groups (`WHEEL_RAYCAST_FILTER`, `makeCollisionGroups`), map JSON schemas (`MapManifestData`, `RoadGraphData`, `SeawallData`, `PedestrianPathsData`, `ChunkData`, `ModelsManifestData`), `I*` system contracts across `core/`, `world/`, `vehicles/`, `entities/`, `combat/`, `ui/`, and the `window.__MTOWN_DEBUG__` telemetry/testability contract (`MTownDebugState`, `MTownDebugAPI`).
2. **`src/main.ts`** provides a strict-mode-clean, zero-network-request M1 entry stub that mounts `window.__MTOWN_DEBUG__` (`ready: false`) and exercises `./core/types` cleanly under both `npx tsc --noEmit` and `npm run build`.

---

## 5. Verification Method

Once the M1 Worker implements `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/core/types.ts`, `src/main.ts`, and `scripts/build-osm-chunks.ts`:
1. **Typecheck**: Run `npx tsc --noEmit` (with `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`) — must exit `0` with zero errors.
2. **Map Pipeline & Parity**: Run `npm run build-map` — inspect `public/map-chunks/manifest.json` and `public/map-chunks/road_graph.json` to confirm `origin.lat0 === 18.94`, `origin.lon0 === 72.823`, `origin.earthRadiusM === 6378137`, `chunkSize === 250`.
3. **Production Build**: Run `npm run build` (`vite build`) — must exit `0` and emit a bundle containing zero external URLs.
4. **Circular Dependency Check**: Verify `grep -E "^import " src/core/types.ts` returns only `import type ... from 'three'` and `import type ... from '@dimforge/rapier3d-compat'` (zero imports from `./` or `../`).
5. **Invalidation Conditions**: Any runtime import inside `src/core/types.ts` pointing to another `src/*` file, any `enum`/non-erasable TS construct breaking Node strip-types, or any mismatch between `build-osm-chunks.ts` JSON keys and `ChunkData`/`RoadGraphData`/`SeawallData`/`MapManifestData` invalidates this contract.
