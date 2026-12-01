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
    excludeCollider?: RAPIER.Collider,
    solid?: boolean
  ): RAPIER.RayColliderHit | null;
  castRayAndGetNormal(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxToi: number,
    filterGroups: number,
    excludeCollider?: RAPIER.Collider,
    solid?: boolean
  ): RAPIER.RayColliderIntersection | null;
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
  isPointInLoadedChunk(x: number, z: number): boolean;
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
  setControls(
    throttle: number,
    brake: number,
    steer: number,
    handbrake?: boolean
  ): void;
  setPlayerControlled(controlled: boolean): void;
  getChassisCollider(): RAPIER.Collider;
  getWheelTransforms(
    outPositions: Vec3Tuple[],
    outQuaternions: [number, number, number, number][]
  ): void;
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
  placeNeighborBehindVehicle(vehicleId: string): string | null;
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
  applyBulletImpact(
    collider: RAPIER.Collider,
    impulse: THREE.Vector3,
    hitPoint: THREE.Vector3,
    byPlayer?: boolean
  ): boolean;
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
    buildingMeshes: number;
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
  placeNeighborBehindVehicle(vehicleId: string): string | null;
  aimCameraAt(target: Vec3Tuple): void;
  getNearestTrafficVehicleId(): string | null;
  getNearestPedestrianPos(): Vec3Tuple | null;
}

declare global {
  interface Window {
    __MTOWN_DEBUG__?: MTownDebugAPI;
  }
}
