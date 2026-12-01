import * as THREE from 'three';
import { AssetLoader } from '../core/AssetLoader';
import { Engine } from '../core/Engine';
import {
  CollisionGroup,
  makeCollisionGroups,
  type HUDViewState,
  type MTownDebugAPI,
  type MTownDebugState,
  type Updatable,
  type Vec3Tuple,
  type VehicleArchetype,
} from '../core/types';
import { ChunkStreamer } from '../world/ChunkStreamer';
import { OceanAndCoast } from '../world/OceanAndCoast';
import {
  createProceduralTextures,
  type WorldProceduralTextures,
} from '../world/ProceduralTextures';
import { PropsInstancer } from '../world/PropsInstancer';
import { TrafficManager } from '../vehicles/TrafficManager';
import { VEHICLE_DEFINITIONS } from '../vehicles/VehicleDefinitions';
import { CameraRig } from '../entities/CameraRig';
import { PlayerController } from '../entities/PlayerController';
import { CrowdManager } from '../entities/CrowdManager';
import { ExplosionSystem } from '../combat/ExplosionSystem';
import { WeaponSystem, WEAPON_CONFIGS } from '../combat/WeaponSystem';
import { WantedSystem } from '../combat/WantedSystem';
import { HUD } from '../ui/HUD';

const CLEARANCE_RAY_GROUPS = makeCollisionGroups(
  0xffff,
  CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL
);

export class GameApp {
  private readonly canvas: HTMLCanvasElement;

  private engine: Engine | null = null;
  private assetLoader: AssetLoader | null = null;
  private textures: WorldProceduralTextures | null = null;
  private chunkStreamer: ChunkStreamer | null = null;
  private oceanAndCoast: OceanAndCoast | null = null;
  private propsInstancer: PropsInstancer | null = null;
  private trafficManager: TrafficManager | null = null;
  private cameraRig: CameraRig | null = null;
  private playerController: PlayerController | null = null;
  private crowdManager: CrowdManager | null = null;
  private weaponSystem: WeaponSystem | null = null;
  private wantedSystem: WantedSystem | null = null;
  private hud: HUD | null = null;

  private isReady = false;
  private disposed = false;

  // Zero-allocation scratch objects
  private readonly scratchPlayerPos = new THREE.Vector3();
  private readonly scratchVehPos = new THREE.Vector3();
  private readonly scratchVehQuat = new THREE.Quaternion();
  private readonly scratchCandPos = new THREE.Vector3();
  private readonly scratchRayOrigin = new THREE.Vector3();
  private readonly scratchRayDir = new THREE.Vector3();
  private readonly scratchHudState: HUDViewState = {
    speedKmh: 0,
    mode: 'ON_FOOT',
    weaponSlot: 1,
    weaponName: WEAPON_CONFIGS[1].name,
    health: 100,
    maxHealth: 100,
    timeOfDay: 'DAY',
    wantedStars: 0,
    fps: 0,
    drawCalls: 0,
    isAiming: false,
    interactionPrompt: null,
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  async init(): Promise<void> {
    if (this.disposed) return;

    // 1. M2 Core: create Engine and immediately preserve #0b1020 clear color before any awaits
    const engine = new Engine({ canvas: this.canvas });
    engine.renderer.setClearColor(0x0b1020, 1.0);
    engine.renderer.clear();
    this.engine = engine;

    await engine.init();
    if (this.disposed) return;

    const assetLoader = new AssetLoader(engine.materials);
    await assetLoader.preloadAll();
    if (this.disposed) return;
    this.assetLoader = assetLoader;

    // 2. M3 World & Coastline
    const textures = createProceduralTextures();
    this.textures = textures;
    const chunkStreamer = new ChunkStreamer(engine, textures);
    await chunkStreamer.init();
    if (this.disposed) return;
    this.chunkStreamer = chunkStreamer;

    const seawall = chunkStreamer.getSeawall();
    const manifest = chunkStreamer.getManifest();

    const oceanAndCoast = new OceanAndCoast(engine, textures);
    oceanAndCoast.init(seawall);
    this.oceanAndCoast = oceanAndCoast;

    const propsInstancer = new PropsInstancer(engine, textures);
    propsInstancer.init(seawall, manifest);
    this.propsInstancer = propsInstancer;

    // 3. M4 Vehicles & Traffic
    const trafficManager = new TrafficManager(
      engine,
      assetLoader,
      chunkStreamer,
      oceanAndCoast
    );
    trafficManager.init();
    this.trafficManager = trafficManager;

    // 4. M5 Player, Camera & Crowds (using locked M5 signatures)
    const cameraRig = new CameraRig(engine, manifest.spawnPoint.yaw);
    const playerController = new PlayerController(
      engine,
      assetLoader,
      trafficManager,
      cameraRig,
      manifest.spawnPoint
    );
    cameraRig.setPlayerController(playerController);
    playerController.setOceanAndCoast(oceanAndCoast);
    playerController.setChunkStreamer(chunkStreamer);
    trafficManager.setPlayerPositionProvider((out) =>
      playerController.getPosition(out)
    );

    const crowdManager = new CrowdManager(
      engine,
      assetLoader,
      chunkStreamer,
      oceanAndCoast,
      trafficManager,
      playerController
    );
    crowdManager.init();
    playerController.setCrowdManager(crowdManager);

    this.cameraRig = cameraRig;
    this.playerController = playerController;
    this.crowdManager = crowdManager;

    // 5. M6 Combat, Police & HUD
    const explosionSystem = new ExplosionSystem(
      engine,
      trafficManager,
      crowdManager,
      cameraRig,
      playerController
    );
    const weaponSystem = new WeaponSystem(
      engine,
      engine.physics,
      cameraRig,
      playerController,
      trafficManager,
      crowdManager,
      explosionSystem
    );
    const wantedSystem = new WantedSystem(
      engine,
      assetLoader,
      chunkStreamer,
      oceanAndCoast,
      trafficManager,
      playerController
    );
    wantedSystem.init();

    const hud = new HUD(engine.input);
    hud.init();

    this.weaponSystem = weaponSystem;
    this.wantedSystem = wantedSystem;
    this.hud = hud;

    // 6. Register systems in exact simulation & render tick order
    const gameAppBridge: Updatable = {
      update: (): void => {
        playerController.getPosition(this.scratchPlayerPos);
        chunkStreamer.updateFocusPosition(
          this.scratchPlayerPos.x,
          this.scratchPlayerPos.z
        );
        engine.setShadowFocus(
          this.scratchPlayerPos.x,
          this.scratchPlayerPos.y,
          this.scratchPlayerPos.z
        );
        this.syncHudState();
      },
    };

    engine.registerSystem(chunkStreamer);
    engine.registerSystem(oceanAndCoast);
    engine.registerSystem(propsInstancer);
    engine.registerSystem(trafficManager);
    engine.registerSystem(playerController);
    engine.registerSystem(weaponSystem);
    engine.registerSystem(explosionSystem);
    engine.registerSystem(wantedSystem);
    engine.registerSystem(crowdManager);
    engine.registerSystem(cameraRig);
    engine.registerSystem(hud);
    engine.registerSystem(gameAppBridge);

    // 7. Mark ready only after ALL systems & initial 3x3 chunks finish
    this.syncHudState();
    this.isReady = true;
    window.__MTOWN_DEBUG__ = this.createDebugAPI();
    engine.start();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.isReady = false;
    this.engine?.dispose();
    this.assetLoader?.dispose();
    this.textures?.dispose();
    this.textures = null;
  }

  private syncHudState(): void {
    const engine = this.engine;
    const player = this.playerController;
    const weapon = this.weaponSystem;
    const wanted = this.wantedSystem;
    const traffic = this.trafficManager;
    const hud = this.hud;
    if (!engine || !player || !weapon || !wanted || !traffic || !hud) return;

    const renderStats = engine.getRenderStats();
    const slot = weapon.getActiveSlot();
    const vehicle = player.getCurrentVehicle();
    const speedKmh =
      player.mode === 'IN_VEHICLE' && vehicle ? vehicle.getSpeedKmh() : 0;

    let prompt: string | null = null;
    if (player.mode === 'IN_VEHICLE') {
      prompt = '[E] Exit Vehicle';
    } else {
      player.getPosition(this.scratchPlayerPos);
      const nearest = traffic.findNearestHijackableVehicle(
        this.scratchPlayerPos,
        2.5
      );
      if (nearest) {
        prompt = `[E] Enter ${VEHICLE_DEFINITIONS[nearest.vehicle.archetype].displayName}`;
      }
    }

    const s = this.scratchHudState;
    s.speedKmh = speedKmh;
    s.mode = player.mode;
    s.weaponSlot = slot;
    s.weaponName = WEAPON_CONFIGS[slot].name;
    s.health = player.health;
    s.maxHealth = player.maxHealth;
    s.timeOfDay = engine.getTimeOfDay();
    s.wantedStars = wanted.getWantedStars();
    s.fps = renderStats.fps;
    s.drawCalls = renderStats.drawCalls;
    s.isAiming = player.isAiming;
    s.interactionPrompt = prompt;

    hud.updateState(s);
  }

  private createDebugAPI(): MTownDebugAPI {
    return {
      getState: (): MTownDebugState => this.buildDebugState(),
      teleportPlayerNearVehicle: (archetype?: VehicleArchetype) =>
        this.teleportPlayerNearVehicle(archetype),
      placeObstacleAheadOfVehicle: (
        vehicleId: string,
        distanceMeters?: number
      ) =>
        this.trafficManager?.placeObstacleAheadOfVehicle(
          vehicleId,
          distanceMeters
        ) ?? null,
      clearTestObstacles: () => {
        this.trafficManager?.clearTestObstacles();
      },
      moveVehicleToSea: (vehicleId: string) =>
        this.trafficManager?.moveVehicleToSea(vehicleId) ?? false,
      placeNeighborBehindVehicle: (vehicleId: string) =>
        this.trafficManager?.placeNeighborBehindVehicle(vehicleId) ?? null,
      aimCameraAt: (target: Vec3Tuple) => {
        this.cameraRig?.aimCameraAt(target);
      },
      getNearestTrafficVehicleId: () => {
        if (!this.trafficManager || !this.playerController) return null;
        this.playerController.getPosition(this.scratchPlayerPos);
        return this.trafficManager.getNearestTrafficVehicleId(
          this.scratchPlayerPos
        );
      },
      getNearestPedestrianPos: () => {
        if (!this.crowdManager || !this.playerController) return null;
        this.playerController.getPosition(this.scratchPlayerPos);
        return this.crowdManager.getNearestPedestrianPos(this.scratchPlayerPos);
      },
    };
  }

  private buildDebugState(): MTownDebugState {
    const engine = this.engine!;
    const chunkStreamer = this.chunkStreamer!;
    const oceanAndCoast = this.oceanAndCoast!;
    const propsInstancer = this.propsInstancer!;
    const assetLoader = this.assetLoader!;
    const playerController = this.playerController!;
    const trafficManager = this.trafficManager!;
    const crowdManager = this.crowdManager!;
    const weaponSystem = this.weaponSystem!;
    const wantedSystem = this.wantedSystem!;

    const renderStats = engine.getRenderStats();
    const manifest = chunkStreamer.getManifest();
    const trafficState = trafficManager.getDebugState();

    // Include active registered external vehicles (e.g. Police Jeeps) in traffic.vehicles
    // so E2E helpers like findVehicleSnapshot(state, policeTarget.vehicleId) succeed,
    // while keeping 0-star baseline traffic.vehicles.length === traffic.activeCount.
    const managed = trafficManager.getAllManagedVehicles();
    if (managed.length > trafficState.vehicles.length) {
      for (let i = 0; i < managed.length; i++) {
        const v = managed[i];
        let found = false;
        for (let j = 0; j < trafficState.vehicles.length; j++) {
          if (trafficState.vehicles[j].id === v.id) {
            found = true;
            break;
          }
        }
        if (!found) {
          trafficState.vehicles.push(v.getSnapshot());
          if (!v.isExploded && !v.isPlayerControlled) {
            trafficState.activeCount++;
          }
        }
      }
    }

    return {
      ready: this.isReady,
      frameCount: renderStats.frameCount,
      fps: renderStats.fps,
      drawCalls: renderStats.drawCalls,
      triangles: renderStats.triangles,
      timeOfDay: engine.getTimeOfDay(),
      lighting: engine.getLightingTelemetry(),
      world: {
        activeChunks: chunkStreamer.getActiveChunkCount(),
        hasOcean: oceanAndCoast.hasOcean(),
        hasSeawall: oceanAndCoast.hasSeawall(),
        buildingMeshes: chunkStreamer.getBuildingMeshesCount(),
        streetlightInstances: propsInstancer.getStreetlightCount(),
        roadNodeCount: manifest.stats.roadNodeCount,
        roadEdgeCount: manifest.stats.roadEdgeCount,
      },
      assets: assetLoader.getAssetStatus(),
      player: playerController.getDebugState(),
      traffic: trafficState,
      crowds: crowdManager.getDebugState(),
      combat: weaponSystem.getDebugState(),
      police: wantedSystem.getDebugState(),
    };
  }

  private teleportPlayerNearVehicle(
    archetype?: VehicleArchetype
  ): { vehicleId: string; distance: number } | null {
    const traffic = this.trafficManager;
    const player = this.playerController;
    const ocean = this.oceanAndCoast;
    const chunks = this.chunkStreamer;
    const engine = this.engine;
    if (!traffic || !player || !ocean || !chunks || !engine) return null;

    const target = traffic.findVehicleByArchetype(archetype);
    if (!target) return null;

    target.getPosition(this.scratchVehPos);
    target.getQuaternion(this.scratchVehQuat);
    const halfExt = target.getHalfExtents();

    const offsets: readonly Vec3Tuple[] = [
      [-halfExt[0] - 1.15, 0, 0],
      [halfExt[0] + 1.15, 0, 0],
      [0, 0, halfExt[2] + 1.25],
      [0, 0, -halfExt[2] - 1.25],
    ];

    let chosen = false;
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i];
      this.scratchCandPos
        .set(off[0], 0, off[2])
        .applyQuaternion(this.scratchVehQuat)
        .add(this.scratchVehPos);
      this.scratchCandPos.y = Math.max(0, this.scratchVehPos.y - halfExt[1]);

      if (ocean.isOverSea(this.scratchCandPos.x, this.scratchCandPos.z)) {
        continue;
      }

      this.scratchRayOrigin.set(
        this.scratchVehPos.x,
        this.scratchCandPos.y + 0.8,
        this.scratchVehPos.z
      );
      this.scratchRayDir.set(
        this.scratchCandPos.x - this.scratchVehPos.x,
        0,
        this.scratchCandPos.z - this.scratchVehPos.z
      );
      const len = this.scratchRayDir.length();
      if (len > 1e-4) {
        this.scratchRayDir.multiplyScalar(1 / len);
        const hit = engine.physics.castRay(
          this.scratchRayOrigin,
          this.scratchRayDir,
          len + 0.4,
          CLEARANCE_RAY_GROUPS,
          target.getChassisCollider(),
          true
        );
        if (hit) continue;
      }

      chosen = true;
      break;
    }

    if (!chosen) {
      this.scratchCandPos
        .set(-halfExt[0] - 1.15, 0, 0)
        .applyQuaternion(this.scratchVehQuat)
        .add(this.scratchVehPos);
      this.scratchCandPos.y = Math.max(0, this.scratchVehPos.y - halfExt[1]);
    }

    player.teleportNear(this.scratchCandPos);
    chunks.updateFocusPosition(this.scratchCandPos.x, this.scratchCandPos.z);

    const hijackCheck = traffic.findNearestHijackableVehicle(
      this.scratchCandPos,
      5.0
    );
    const distance = hijackCheck
      ? hijackCheck.distance
      : this.scratchCandPos.distanceTo(this.scratchVehPos);

    return { vehicleId: target.id, distance };
  }
}
