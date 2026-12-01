import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type {
  ChunkData,
  MapManifestData,
  ModelsManifestData,
  PedestrianPathsData,
  RoadGraphData,
  SeawallData,
  TimeOfDay,
  Vec3Tuple,
  VehicleArchetype,
  WeaponSlot,
} from '../../src/core/types';
import {
  TRAFFIC_VEHICLE_ARCHETYPES,
  aimCameraAt,
  assertFiniteState,
  attachPurityGuards,
  bootMTown,
  clearTestObstacles,
  clickMouseButton,
  cycleTimeOfDayTo,
  distance3D,
  distanceXZ,
  ensurePlayerMode,
  findVehicleSnapshot,
  getCanvasWebGLInfo,
  getDebugState,
  getHudSnapshot,
  getNearestPedestrianPos,
  getNearestTrafficVehicleId,
  holdKey,
  holdKeys,
  holdMouseButton,
  moveVehicleToSea,
  placeObstacleAheadOfVehicle,
  pressKey,
  selectWeaponSlot,
  teleportPlayerNearVehicle,
  waitFrames,
} from './helpers/mtown-harness';
import type { PurityGuardHandle } from './helpers/mtown-harness';

const SPEC_LAT0 = 18.94;
const SPEC_LON0 = 72.823;
const SPEC_EARTH_RADIUS_M = 6378137;
const SPEC_CHUNK_SIZE = 250;

// ============================================================================
// F1: Offline OSM Map Pipeline (6 tests)
// ============================================================================
test.describe('Tier 1 — F1: Offline OSM Map Pipeline', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F1.T1: manifest.json exposes valid projection origin, 250m chunkSize, bounds, and spawnPoint', async () => {
    const result = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/manifest.json');
      const data = (await res.json()) as MapManifestData;
      return { status: res.status, data };
    });

    expect(result.status).toBe(200);
    expect(result.data.version).toBeGreaterThanOrEqual(1);
    expect(result.data.chunkSize).toBe(SPEC_CHUNK_SIZE);
    expect(result.data.origin.lat0).toBeCloseTo(SPEC_LAT0, 4);
    expect(result.data.origin.lon0).toBeCloseTo(SPEC_LON0, 4);
    expect(result.data.origin.earthRadiusM).toBe(SPEC_EARTH_RADIUS_M);
    expect(result.data.chunks.length).toBeGreaterThan(0);
    expect(Number.isFinite(result.data.spawnPoint.x)).toBe(true);
    expect(Number.isFinite(result.data.spawnPoint.y)).toBe(true);
    expect(Number.isFinite(result.data.spawnPoint.z)).toBe(true);
    expect(result.data.stats.roadNodeCount).toBeGreaterThanOrEqual(25);
    expect(result.data.stats.roadEdgeCount).toBeGreaterThanOrEqual(25);
    expect(result.data.stats.buildingCount).toBeGreaterThan(0);
  });

  test('F1.T2: road_graph.json contains >= 25 connected nodes and >= 25 directed edges with valid node refs', async () => {
    const result = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/road_graph.json');
      const graph = (await res.json()) as RoadGraphData;
      const nodeIds = new Set(graph.nodes.map((n) => n.id));
      let invalidRefs = 0;
      let invalidGeometry = 0;
      for (const edge of graph.edges) {
        if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
          invalidRefs += 1;
        }
        if (edge.points.length < 2 || !(edge.length > 0)) {
          invalidGeometry += 1;
        }
      }
      return {
        status: res.status,
        origin: graph.origin,
        nodeCount: graph.nodes.length,
        edgeCount: graph.edges.length,
        invalidRefs,
        invalidGeometry,
      };
    });

    expect(result.status).toBe(200);
    expect(result.origin.lat0).toBeCloseTo(SPEC_LAT0, 4);
    expect(result.origin.lon0).toBeCloseTo(SPEC_LON0, 4);
    expect(result.nodeCount).toBeGreaterThanOrEqual(25);
    expect(result.edgeCount).toBeGreaterThanOrEqual(25);
    expect(result.invalidRefs).toBe(0);
    expect(result.invalidGeometry).toBe(0);
  });

  test('F1.T3: seawall.json provides >= 200 coastal points with unit landward normals and Chowpatty tags', async () => {
    const result = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/seawall.json');
      const data = (await res.json()) as SeawallData;
      let badNormals = 0;
      let chowpattyCount = 0;
      let promenadeCount = 0;
      for (const pt of data.points) {
        const mag = Math.hypot(pt.nx, pt.nz);
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.z) || Math.abs(mag - 1) > 0.05) {
          badNormals += 1;
        }
        if (pt.isChowpatty) {
          chowpattyCount += 1;
        } else {
          promenadeCount += 1;
        }
      }
      return {
        status: res.status,
        count: data.points.length,
        badNormals,
        chowpattyCount,
        promenadeCount,
      };
    });

    expect(result.status).toBe(200);
    expect(result.count).toBeGreaterThanOrEqual(200);
    expect(result.badNormals).toBe(0);
    expect(result.chowpattyCount).toBeGreaterThan(0);
    expect(result.promenadeCount).toBeGreaterThan(0);
  });

  test('F1.T4: pedestrian_paths.json contains non-empty promenades, plazas, and sidewalks polylines', async () => {
    const result = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/pedestrian_paths.json');
      const data = (await res.json()) as PedestrianPathsData;
      const allLines = [...data.promenades, ...data.plazas, ...data.sidewalks];
      let shortLines = 0;
      for (const line of allLines) {
        if (line.length < 2) {
          shortLines += 1;
        }
      }
      return {
        status: res.status,
        promenades: data.promenades.length,
        plazas: data.plazas.length,
        sidewalks: data.sidewalks.length,
        shortLines,
      };
    });

    expect(result.status).toBe(200);
    expect(result.promenades).toBeGreaterThan(0);
    expect(result.plazas).toBeGreaterThan(0);
    expect(result.sidewalks).toBeGreaterThan(0);
    expect(result.shortLines).toBe(0);
  });

  test('F1.T5: central chunk_0_0.json exposes valid buildings, roads, sidewalks, and landPolygons', async () => {
    const result = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/chunk_0_0.json');
      const chunk = (await res.json()) as ChunkData;
      const validBuildings = chunk.buildings.every(
        (b) => b.footprint.length >= 3 && Number.isFinite(b.height) && b.height > 0
      );
      return {
        status: res.status,
        cx: chunk.cx,
        cz: chunk.cz,
        buildings: chunk.buildings.length,
        roads: chunk.roads.length,
        sidewalks: chunk.sidewalks.length,
        landPolygons: chunk.landPolygons.length,
        validBuildings,
      };
    });

    expect(result.status).toBe(200);
    expect(result.cx).toBe(0);
    expect(result.cz).toBe(0);
    expect(result.buildings).toBeGreaterThan(0);
    expect(result.roads).toBeGreaterThan(0);
    expect(result.sidewalks).toBeGreaterThan(0);
    expect(result.landPolygons).toBeGreaterThan(0);
    expect(result.validBuildings).toBe(true);
  });

  test('F1.T6: runtime world telemetry roadNodeCount and roadEdgeCount match manifest stats', async () => {
    const manifest = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/manifest.json');
      return (await res.json()) as MapManifestData;
    });
    const state = await getDebugState(page);

    expect(state.world.roadNodeCount).toBe(manifest.stats.roadNodeCount);
    expect(state.world.roadEdgeCount).toBe(manifest.stats.roadEdgeCount);
  });
});

// ============================================================================
// F2: Core Engine, Physics & Input (5 tests)
// ============================================================================
test.describe('Tier 1 — F2: Core Engine, Physics & Input', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F2.T1: mounts #app canvas with active WebGL2 context and data-webgl-ready="true"', async () => {
    const info = await getCanvasWebGLInfo(page);
    expect(info.hasCanvas).toBe(true);
    expect(info.webglReady).toBe(true);
    expect(info.hasWebGL2).toBe(true);
    expect(info.renderer).toBeTruthy();
  });

  test('F2.T2: fixed-step 60Hz loop advances frameCount monotonically with positive finite fps', async () => {
    const s1 = await getDebugState(page);
    const s2 = await waitFrames(page, 12);
    expect(s2.frameCount).toBeGreaterThanOrEqual(s1.frameCount + 12);
    expect(Number.isFinite(s2.fps)).toBe(true);
    expect(s2.fps).toBeGreaterThan(0);
  });

  test('F2.T3: window.__MTOWN_DEBUG__ mounts all required MTownDebugAPI methods', async () => {
    const methods = await page.evaluate(() => {
      const api = window.__MTOWN_DEBUG__;
      if (!api) {
        return null;
      }
      return {
        getState: typeof api.getState,
        teleportPlayerNearVehicle: typeof api.teleportPlayerNearVehicle,
        placeObstacleAheadOfVehicle: typeof api.placeObstacleAheadOfVehicle,
        clearTestObstacles: typeof api.clearTestObstacles,
        moveVehicleToSea: typeof api.moveVehicleToSea,
        aimCameraAt: typeof api.aimCameraAt,
        getNearestTrafficVehicleId: typeof api.getNearestTrafficVehicleId,
        getNearestPedestrianPos: typeof api.getNearestPedestrianPos,
      };
    });

    expect(methods).not.toBeNull();
    expect(methods?.getState).toBe('function');
    expect(methods?.teleportPlayerNearVehicle).toBe('function');
    expect(methods?.placeObstacleAheadOfVehicle).toBe('function');
    expect(methods?.clearTestObstacles).toBe('function');
    expect(methods?.moveVehicleToSea).toBe('function');
    expect(methods?.aimCameraAt).toBe('function');
    expect(methods?.getNearestTrafficVehicleId).toBe('function');
    expect(methods?.getNearestPedestrianPos).toBe('function');
  });

  test('F2.T4: InputManager translates KeyW movement and KeyT time toggle cleanly', async () => {
    const before = await getDebugState(page);
    await holdKey(page, 'KeyW', 350);
    const moved = await waitFrames(page, 3);
    expect(distanceXZ(before.player.position, moved.player.position)).toBeGreaterThan(0.15);

    await pressKey(page, 'KeyT');
    const toggled = await waitFrames(page, 3);
    expect(toggled.timeOfDay).not.toBe(before.timeOfDay);
    await cycleTimeOfDayTo(page, 'DAY');
  });

  test('F2.T5: Rapier physics and Three.js renderer maintain finite state across 15 frames', async () => {
    const state = await waitFrames(page, 15);
    expect(state.ready).toBe(true);
    expect(state.triangles).toBeGreaterThan(0);
    assertFiniteState(state);
  });
});

// ============================================================================
// F3: AssetLoader & Procedural Fallbacks (6 tests)
// ============================================================================
test.describe('Tier 1 — F3: AssetLoader & Procedural Fallbacks', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F3.T1: /models/manifest.json loads HTTP 200 with valid models array', async () => {
    const result = await page.evaluate(async () => {
      const res = await fetch('/models/manifest.json');
      const data = (await res.json()) as ModelsManifestData;
      return { status: res.status, models: data.models };
    });

    expect(result.status).toBe(200);
    expect(Array.isArray(result.models)).toBe(true);
  });

  test('F3.T2: AssetLoader populates proceduralFallbacks gracefully when .glb files are absent', async () => {
    const manifest = await page.evaluate(async () => {
      const res = await fetch('/models/manifest.json');
      return (await res.json()) as ModelsManifestData;
    });
    const state = await getDebugState(page);

    expect(
      state.assets.loadedGlb.length + state.assets.proceduralFallbacks.length
    ).toBeGreaterThan(0);
    if (manifest.models.length === 0) {
      expect(state.assets.loadedGlb.length).toBe(0);
      expect(state.assets.proceduralFallbacks.length).toBeGreaterThan(0);
    }
  });

  test('F3.T3: 4-wheel traffic archetypes (taxi, bus, sedan) expose 4 separated wheel sub-mesh positions', async () => {
    const state = await getDebugState(page);
    const fourWheelTypes: readonly VehicleArchetype[] = ['taxi', 'bus', 'sedan'];

    for (const archetype of fourWheelTypes) {
      const matching = state.traffic.vehicles.filter((v) => v.archetype === archetype);
      expect(matching.length, `Expected at least 1 ${archetype} in traffic`).toBeGreaterThan(0);
      for (const vehicle of matching) {
        expect(vehicle.wheelCount).toBe(4);
        expect(vehicle.wheelWorldPositions.length).toBe(4);
      }
    }
  });

  test('F3.T4: 3-wheel auto-rickshaw archetype exposes strictly 3 wheel positions', async () => {
    const state = await getDebugState(page);
    const rickshaws = state.traffic.vehicles.filter((v) => v.archetype === 'rickshaw');
    expect(rickshaws.length).toBeGreaterThan(0);
    for (const rickshaw of rickshaws) {
      expect(rickshaw.wheelCount).toBe(3);
      expect(rickshaw.wheelWorldPositions.length).toBe(3);
    }
  });

  test('F3.T5: character procedural fallback mounts active player and >= 75 pedestrians', async () => {
    const state = await getDebugState(page);
    expect(state.crowds.activeCount).toBeGreaterThanOrEqual(75);
    expect(state.player.grounded).toBe(true);
    expect(state.assets.proceduralFallbacks.length).toBeGreaterThan(0);
  });

  test('F3.T6: Mumbai Police Jeep archetype exposes 4 separated wheels when spawned', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    let state = await waitFrames(page, 3);
    const snap = findVehicleSnapshot(state, target!.vehicleId);
    expect(snap).toBeDefined();

    await holdKey(page, 'KeyS', 350);
    await selectWeaponSlot(page, 4);
    await aimCameraAt(page, [snap!.position[0], snap!.position[1] + 0.8, snap!.position[2]]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return s.police.activeUnits;
        },
        { timeout: 12_000 }
      )
      .toBeGreaterThanOrEqual(1);

    const policeTarget = await teleportPlayerNearVehicle(page, 'police');
    state = await waitFrames(page, 3);
    if (policeTarget) {
      const policeSnap = findVehicleSnapshot(state, policeTarget.vehicleId);
      expect(policeSnap).toBeDefined();
      expect(policeSnap?.archetype).toBe('police');
      expect(policeSnap?.wheelCount).toBe(4);
      expect(policeSnap?.wheelWorldPositions.length).toBe(4);
    } else {
      const policeInTraffic = state.traffic.vehicles.find((v) => v.archetype === 'police');
      expect(policeInTraffic).toBeDefined();
      expect(policeInTraffic?.wheelCount).toBe(4);
      expect(policeInTraffic?.wheelWorldPositions.length).toBe(4);
    }
  });
});

// ============================================================================
// F4: Chunk Streaming & Landmarks (5 tests)
// ============================================================================
test.describe('Tier 1 — F4: Chunk Streaming & Landmarks', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    const s = await getDebugState(page);
    if (s.player.mode !== 'ON_FOOT') {
      await ensurePlayerMode(page, 'ON_FOOT');
    }
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F4.T1: mounts initial active streamed chunks (> 0) and Art Deco building meshes (> 0)', async () => {
    const state = await getDebugState(page);
    expect(state.world.activeChunks).toBeGreaterThan(0);
    expect(state.world.buildingMeshes).toBeGreaterThan(0);
  });

  test('F4.T2: landmark chunks contain Air India, Trident, Oberoi, and Wankhede Stadium geometry metadata', async () => {
    const landmarks = await page.evaluate(async () => {
      const files = [
        '/map-chunks/chunk_-1_4.json',
        '/map-chunks/chunk_-1_5.json',
        '/map-chunks/chunk_-2_5.json',
        '/map-chunks/chunk_1_0.json',
      ];
      const found: Record<string, { id: string; height: number; footprintLen: number }> = {};
      for (const file of files) {
        const res = await fetch(file);
        const chunk = (await res.json()) as ChunkData;
        for (const b of chunk.buildings) {
          if (b.landmarkId) {
            found[b.landmarkId] = {
              id: b.id,
              height: b.height,
              footprintLen: b.footprint.length,
            };
          }
        }
      }
      return found;
    });

    expect(landmarks.air_india).toBeDefined();
    expect(landmarks.air_india.id).toBe('way/358470268');
    expect(landmarks.trident).toBeDefined();
    expect(landmarks.trident.id).toBe('way/753875938');
    expect(landmarks.oberoi).toBeDefined();
    expect(landmarks.oberoi.id).toBe('way/753875937');
    expect(landmarks.wankhede).toBeDefined();
    expect(landmarks.wankhede.id).toBe('rel/7432173');
  });

  test('F4.T3: driving a hijacked vehicle updates position and keeps streamed chunks mounted', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    const before = await getDebugState(page);
    await holdKey(page, 'KeyW', 1000);
    const after = await waitFrames(page, 4);

    expect(distanceXZ(before.player.position, after.player.position)).toBeGreaterThan(1.0);
    expect(after.world.activeChunks).toBeGreaterThan(0);
    expect(after.world.activeChunks).toBeLessThanOrEqual(9);
    expect(after.world.buildingMeshes).toBeGreaterThan(0);
  });

  test('F4.T4: moving across the map retains valid chunk streaming and building geometry', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');
    await holdKeys(page, ['KeyW', 'KeyD'], 700);
    const state = await waitFrames(page, 5);

    expect(state.world.activeChunks).toBeGreaterThan(0);
    expect(state.world.activeChunks).toBeLessThanOrEqual(9);
    expect(state.world.buildingMeshes).toBeGreaterThan(0);
    assertFiniteState(state);
  });

  test('F4.T5: streamed world roadNodeCount and roadEdgeCount match manifest statistics', async () => {
    const stats = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/manifest.json');
      const m = (await res.json()) as MapManifestData;
      return m.stats;
    });
    const state = await getDebugState(page);

    expect(state.world.roadNodeCount).toBe(stats.roadNodeCount);
    expect(state.world.roadEdgeCount).toBe(stats.roadEdgeCount);
  });
});

// ============================================================================
// F5: Coastline, Tetrapods, Beach & Sea (5 tests)
// ============================================================================
test.describe('Tier 1 — F5: Coastline, Tetrapods, Beach & Sea', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F5.T1: scene mounts Arabian Sea ocean plane (hasOcean) and concrete seawall (hasSeawall)', async () => {
    const state = await getDebugState(page);
    expect(state.world.hasOcean).toBe(true);
    expect(state.world.hasSeawall).toBe(true);
  });

  test('F5.T2: Marine Drive land collider supports grounded player at road/promenade level', async () => {
    const state = await getDebugState(page);
    expect(state.player.grounded).toBe(true);
    expect(state.player.position[1]).toBeGreaterThanOrEqual(-0.2);
    expect(state.player.position[1]).toBeLessThanOrEqual(3.0);
  });

  test('F5.T3: seawall coastal spline spans Nariman Point (+Z) through Marine Drive to Chowpatty (-Z)', async () => {
    const span = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/seawall.json');
      const data = (await res.json()) as SeawallData;
      const minZ = Math.min(...data.points.map((p) => p.z));
      const maxZ = Math.max(...data.points.map((p) => p.z));
      const chowpatty = data.points.filter((p) => p.isChowpatty);
      return { minZ, maxZ, chowpattyLen: chowpatty.length };
    });

    expect(span.minZ).toBeLessThan(-1000);
    expect(span.maxZ).toBeGreaterThan(1000);
    expect(span.chowpattyLen).toBeGreaterThan(20);
  });

  test('F5.T4: moving a vehicle into the Arabian Sea triggers automatic splash-reset onto road (y >= 0)', async () => {
    const vehId = await getNearestTrafficVehicleId(page);
    expect(vehId).not.toBeNull();

    const beforeState = await getDebugState(page);
    const beforeSnap = findVehicleSnapshot(beforeState, vehId!);
    expect(beforeSnap).toBeDefined();
    const beforeCount = beforeSnap!.splashResetCount;

    const moved = await moveVehicleToSea(page, vehId!);
    expect(moved).toBe(true);

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          const snap = findVehicleSnapshot(s, vehId!);
          return snap ? snap.splashResetCount : -1;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(beforeCount);

    const afterState = await getDebugState(page);
    const afterSnap = findVehicleSnapshot(afterState, vehId!);
    expect(afterSnap).toBeDefined();
    expect(afterSnap!.position[1]).toBeGreaterThanOrEqual(-0.5);
  });

  test('F5.T5: Chowpatty beach curve and coastal ocean remain mounted after sea reset', async () => {
    const state = await waitFrames(page, 5);
    expect(state.world.hasOcean).toBe(true);
    expect(state.world.hasSeawall).toBe(true);
    assertFiniteState(state);
  });
});

// ============================================================================
// F6: Queen's Necklace Lighting Cycle (6 tests)
// ============================================================================
test.describe('Tier 1 — F6: Queen\'s Necklace Lighting Cycle', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F6.T1: application boots in DAY mode with instanced promenade streetlights mounted', async () => {
    const state = await getDebugState(page);
    expect(state.timeOfDay).toBe('DAY');
    expect(state.world.streetlightInstances).toBeGreaterThan(0);
  });

  test('F6.T2: pressing T transitions DAY -> SUNSET', async () => {
    await pressKey(page, 'KeyT');
    const state = await waitFrames(page, 3);
    expect(state.timeOfDay).toBe('SUNSET');
  });

  test('F6.T3: pressing T transitions SUNSET -> NIGHT', async () => {
    await pressKey(page, 'KeyT');
    const state = await waitFrames(page, 3);
    expect(state.timeOfDay).toBe('NIGHT');
  });

  test('F6.T4: NIGHT mode elevates streetlight, window, and headlight emissive intensities over DAY baseline', async () => {
    const nightState = await getDebugState(page);
    expect(nightState.timeOfDay).toBe('NIGHT');

    await pressKey(page, 'KeyT');
    const dayState = await waitFrames(page, 4);
    expect(dayState.timeOfDay).toBe('DAY');

    expect(nightState.lighting.streetlightEmissive).toBeGreaterThan(
      dayState.lighting.streetlightEmissive
    );
    expect(nightState.lighting.windowEmissive).toBeGreaterThan(
      dayState.lighting.windowEmissive
    );
    expect(nightState.lighting.headlightEmissive).toBeGreaterThan(
      dayState.lighting.headlightEmissive
    );
  });

  test('F6.T5: pressing T wraps NIGHT -> DAY cleanly across full cycle', async () => {
    await cycleTimeOfDayTo(page, 'NIGHT');
    await pressKey(page, 'KeyT');
    const dayState = await waitFrames(page, 3);
    expect(dayState.timeOfDay).toBe('DAY');
  });

  test('F6.T6: gradual lighting progression updates cleanly over 30 frames without errors', async () => {
    const s1 = await getDebugState(page);
    const s2 = await waitFrames(page, 30);
    const validModes: readonly TimeOfDay[] = ['DAY', 'SUNSET', 'NIGHT'];
    expect(validModes).toContain(s2.timeOfDay);
    expect(s2.frameCount).toBeGreaterThanOrEqual(s1.frameCount + 30);
    assertFiniteState(s2);
  });
});

// ============================================================================
// F7: Drivable Mumbai Vehicles (6 tests)
// ============================================================================
test.describe('Tier 1 — F7: Drivable Mumbai Vehicles', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    const s = await getDebugState(page);
    if (s.player.mode !== 'ON_FOOT') {
      await ensurePlayerMode(page, 'ON_FOOT');
    }
    if (s.timeOfDay !== 'DAY') {
      await cycleTimeOfDayTo(page, 'DAY');
    }
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F7.T1: drive Kaali-Peeli taxi forward with W (speedKmh > 0 and moves)', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    const before = await getDebugState(page);
    await holdKey(page, 'KeyW', 800);
    const after = await waitFrames(page, 3);

    expect(after.player.speedKmh).toBeGreaterThan(2);
    expect(distanceXZ(before.player.position, after.player.position)).toBeGreaterThan(0.5);
  });

  test('F7.T2: drive Red BEST Double-Decker bus forward cleanly', async () => {
    const target = await teleportPlayerNearVehicle(page, 'bus');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    const entered = await ensurePlayerMode(page, 'IN_VEHICLE');
    const snap = findVehicleSnapshot(entered, entered.player.vehicleId!);
    expect(snap?.archetype).toBe('bus');

    const before = await getDebugState(page);
    await holdKey(page, 'KeyW', 850);
    const after = await waitFrames(page, 3);

    expect(after.player.speedKmh).toBeGreaterThan(1);
    expect(distanceXZ(before.player.position, after.player.position)).toBeGreaterThan(0.3);
  });

  test('F7.T3: drive 3-wheel Auto-Rickshaw with 3 synced wheel transforms', async () => {
    const target = await teleportPlayerNearVehicle(page, 'rickshaw');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    const entered = await ensurePlayerMode(page, 'IN_VEHICLE');
    const snapBefore = findVehicleSnapshot(entered, entered.player.vehicleId!);
    expect(snapBefore?.archetype).toBe('rickshaw');
    expect(snapBefore?.wheelCount).toBe(3);

    await holdKey(page, 'KeyW', 750);
    const after = await waitFrames(page, 3);
    expect(after.player.speedKmh).toBeGreaterThan(1);
    expect(distanceXZ(entered.player.position, after.player.position)).toBeGreaterThan(0.3);
  });

  test('F7.T4: drive Sedan with W acceleration, A/D steering, and S braking/reverse', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 700);
    const fast = await getDebugState(page);
    expect(fast.player.speedKmh).toBeGreaterThan(2);

    await holdKeys(page, ['KeyW', 'KeyA'], 400);
    const steered = await getDebugState(page);
    expect(distanceXZ(fast.player.position, steered.player.position)).toBeGreaterThan(0.2);

    await holdKey(page, 'KeyS', 700);
    const braked = await waitFrames(page, 3);
    assertFiniteState(braked);
  });

  test('F7.T5: Space handbrake decelerates a moving vehicle', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 900);
    const fast = await getDebugState(page);
    expect(fast.player.speedKmh).toBeGreaterThan(4);

    await holdKey(page, 'Space', 700);
    const slowed = await waitFrames(page, 3);
    expect(slowed.player.speedKmh).toBeLessThan(fast.player.speedKmh);
  });

  test('F7.T6: NIGHT mode illuminates vehicle headlight emissive telemetry while driving', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    const day = await getDebugState(page);
    const night = await cycleTimeOfDayTo(page, 'NIGHT');
    expect(night.lighting.headlightEmissive).toBeGreaterThan(day.lighting.headlightEmissive);
  });
});

// ============================================================================
// F8: Pooled AI Traffic & Sea Reset (5 tests)
// ============================================================================
test.describe('Tier 1 — F8: Pooled AI Traffic & Sea Reset', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F8.T1: TrafficManager maintains >= 35 active pooled AI vehicles', async () => {
    const state = await getDebugState(page);
    expect(state.traffic.activeCount).toBeGreaterThanOrEqual(35);
    expect(state.traffic.vehicles.length).toBe(state.traffic.activeCount);
  });

  test('F8.T2: active traffic pool includes all Mumbai civilian archetypes (taxi, bus, rickshaw, sedan)', async () => {
    const state = await getDebugState(page);
    const present = new Set(state.traffic.vehicles.map((v) => v.archetype));
    for (const archetype of TRAFFIC_VEHICLE_ARCHETYPES) {
      expect(present.has(archetype), `Expected ${archetype} in AI traffic pool`).toBe(true);
    }
  });

  test('F8.T3: AI traffic vehicles advance along road graph waypoints over time', async () => {
    const s1 = await getDebugState(page);
    const sample = s1.traffic.vehicles.slice(0, 8).map((v) => ({
      id: v.id,
      pos: v.position,
    }));

    const s2 = await waitFrames(page, 40);
    let movedCount = 0;
    for (const item of sample) {
      const next = findVehicleSnapshot(s2, item.id);
      if (next && distanceXZ(item.pos, next.position) > 0.3) {
        movedCount += 1;
      }
    }
    expect(movedCount).toBeGreaterThanOrEqual(3);
  });

  test('F8.T4: placing a stationary obstacle ahead of an AI vehicle triggers braking and horn feedback', async () => {
    const s0 = await getDebugState(page);
    const candidate =
      s0.traffic.vehicles.find((v) => v.speed > 1.5 && !v.isBraking) ??
      s0.traffic.vehicles[0];
    expect(candidate).toBeDefined();

    const hornBefore = candidate.hornCount;
    const placed = await placeObstacleAheadOfVehicle(page, candidate.id, 10);
    expect(placed).not.toBeNull();

    let observedReaction = false;
    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          const snap = findVehicleSnapshot(s, candidate.id);
          if (!snap) {
            return false;
          }
          if (snap.isBraking || snap.hornCount > hornBefore) {
            observedReaction = true;
          }
          return observedReaction;
        },
        { timeout: 10_000 }
      )
      .toBe(true);
  });

  test('F8.T5: vehicle moved into Arabian Sea resets onto nearest road node with y >= 0', async () => {
    const vehId = await getNearestTrafficVehicleId(page);
    expect(vehId).not.toBeNull();

    const sBefore = await getDebugState(page);
    const vBefore = findVehicleSnapshot(sBefore, vehId!);
    expect(vBefore).toBeDefined();
    const resetsBefore = vBefore!.splashResetCount;

    const ok = await moveVehicleToSea(page, vehId!);
    expect(ok).toBe(true);

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          const v = findVehicleSnapshot(s, vehId!);
          return v ? v.splashResetCount : -1;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(resetsBefore);

    const sAfter = await getDebugState(page);
    const vAfter = findVehicleSnapshot(sAfter, vehId!);
    expect(vAfter).toBeDefined();
    expect(vAfter!.position[1]).toBeGreaterThanOrEqual(-0.5);
  });
});

// ============================================================================
// F9: On-Foot Controller & Camera (5 tests)
// ============================================================================
test.describe('Tier 1 — F9: On-Foot Controller & Camera', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F9.T1: player starts in ON_FOOT mode grounded on Marine Drive', async () => {
    const state = await getDebugState(page);
    expect(state.player.mode).toBe('ON_FOOT');
    expect(state.player.grounded).toBe(true);
    expect(state.player.vehicleId).toBeNull();
  });

  test('F9.T2: W and D locomotion move the kinematic character horizontally', async () => {
    const p0 = (await getDebugState(page)).player.position;
    await holdKey(page, 'KeyW', 500);
    const p1 = (await waitFrames(page, 3)).player.position;
    expect(distanceXZ(p0, p1)).toBeGreaterThan(0.5);

    await holdKey(page, 'KeyD', 450);
    const p2 = (await waitFrames(page, 3)).player.position;
    expect(distanceXZ(p1, p2)).toBeGreaterThan(0.3);
  });

  test('F9.T3: ShiftLeft + W sprint covers significantly more distance than W walk', async () => {
    const walkStart = (await waitFrames(page, 8)).player.position;
    await holdKey(page, 'KeyW', 650);
    const walkEnd = (await waitFrames(page, 4)).player.position;
    const walkDist = distanceXZ(walkStart, walkEnd);

    const sprintStart = (await waitFrames(page, 8)).player.position;
    await holdKeys(page, ['ShiftLeft', 'KeyW'], 650);
    const sprintEnd = (await waitFrames(page, 4)).player.position;
    const sprintDist = distanceXZ(sprintStart, sprintEnd);

    expect(walkDist).toBeGreaterThan(0.5);
    expect(sprintDist).toBeGreaterThan(walkDist * 1.15);
  });

  test('F9.T4: Space jump elevates player off ground and lands cleanly back on ground', async () => {
    const before = await waitFrames(page, 10);
    expect(before.player.grounded).toBe(true);
    const y0 = before.player.position[1];

    await holdKey(page, 'Space', 100);
    let airborneObserved = false;
    for (let i = 0; i < 12; i += 1) {
      const s = await waitFrames(page, 2);
      if (!s.player.grounded || s.player.position[1] > y0 + 0.08) {
        airborneObserved = true;
        break;
      }
    }
    expect(airborneObserved).toBe(true);

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return s.player.grounded;
        },
        { timeout: 10_000 }
      )
      .toBe(true);
  });

  test('F9.T5: aimCameraAt points camera cleanly at world targets without state corruption', async () => {
    const pedPos = await getNearestPedestrianPos(page);
    const state = await getDebugState(page);
    const target: Vec3Tuple = pedPos ?? [
      state.player.position[0] + 15,
      1,
      state.player.position[2] - 15,
    ];
    await aimCameraAt(page, target);
    const after = await waitFrames(page, 4);
    assertFiniteState(after);
  });
});

// ============================================================================
// F10: Seamless Vehicle Hijacking (5 tests)
// ============================================================================
test.describe('Tier 1 — F10: Seamless Vehicle Hijacking', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    const s = await getDebugState(page);
    if (s.player.mode !== 'ON_FOOT') {
      await ensurePlayerMode(page, 'ON_FOOT');
    }
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F10.T1: pressing E beside a vehicle transitions ON_FOOT -> IN_VEHICLE', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);

    await pressKey(page, 'KeyE');
    const state = await waitFrames(page, 5);
    expect(state.player.mode).toBe('IN_VEHICLE');
    expect(state.player.vehicleId).toBe(target!.vehicleId);
  });

  test('F10.T2: hijacked vehicle marks isPlayerControlled === true and responds to throttle', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    const entered = await getDebugState(page);
    const snap = findVehicleSnapshot(entered, entered.player.vehicleId!);
    expect(snap?.isPlayerControlled).toBe(true);

    await holdKey(page, 'KeyW', 650);
    const driving = await waitFrames(page, 3);
    expect(driving.player.speedKmh).toBeGreaterThan(1.5);
  });

  test('F10.T3: second E press transitions IN_VEHICLE -> ON_FOOT and restores AI ownership', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    const entered = await ensurePlayerMode(page, 'IN_VEHICLE');
    const prevId = entered.player.vehicleId!;

    await pressKey(page, 'KeyE');
    const exited = await waitFrames(page, 6);
    expect(exited.player.mode).toBe('ON_FOOT');
    expect(exited.player.vehicleId).toBeNull();
    const prevSnap = findVehicleSnapshot(exited, prevId);
    expect(prevSnap?.isPlayerControlled).toBe(false);
  });

  test('F10.T4: bounds-based hijacking works on oversized BEST double-decker bus', async () => {
    const target = await teleportPlayerNearVehicle(page, 'bus');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);

    await pressKey(page, 'KeyE');
    const entered = await waitFrames(page, 5);
    expect(entered.player.mode).toBe('IN_VEHICLE');
    expect(entered.player.vehicleId).toBe(target!.vehicleId);
  });

  test('F10.T5: sequential hijacking works across multiple distinct vehicle archetypes', async () => {
    const first = await teleportPlayerNearVehicle(page, 'sedan');
    expect(first).not.toBeNull();
    await waitFrames(page, 2);
    const s1 = await ensurePlayerMode(page, 'IN_VEHICLE');
    const id1 = s1.player.vehicleId;
    await ensurePlayerMode(page, 'ON_FOOT');

    const second = await teleportPlayerNearVehicle(page, 'rickshaw');
    expect(second).not.toBeNull();
    await waitFrames(page, 2);
    const s2 = await ensurePlayerMode(page, 'IN_VEHICLE');
    const id2 = s2.player.vehicleId;

    expect(id2).not.toBeNull();
    expect(id2).not.toBe(id1);
  });
});

// ============================================================================
// F11: Promenade & Sidewalk Crowds (5 tests)
// ============================================================================
test.describe('Tier 1 — F11: Promenade & Sidewalk Crowds', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    const s = await getDebugState(page);
    if (s.player.mode !== 'ON_FOOT') {
      await ensurePlayerMode(page, 'ON_FOOT');
    }
    await selectWeaponSlot(page, 1);
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F11.T1: CrowdManager mounts >= 75 active instanced pedestrians', async () => {
    const state = await getDebugState(page);
    expect(state.crowds.activeCount).toBeGreaterThanOrEqual(75);
  });

  test('F11.T2: pedestrians start in STROLL state with strollingCount > 0', async () => {
    const state = await getDebugState(page);
    expect(state.crowds.strollingCount).toBeGreaterThan(0);
    expect(state.crowds.strollingCount).toBeLessThanOrEqual(state.crowds.activeCount);
  });

  test('F11.T3: getNearestPedestrianPos returns valid landward 3D pedestrian coordinates', async () => {
    const pedPos = await getNearestPedestrianPos(page);
    expect(pedPos).not.toBeNull();
    expect(Number.isFinite(pedPos![0])).toBe(true);
    expect(Number.isFinite(pedPos![1])).toBe(true);
    expect(Number.isFinite(pedPos![2])).toBe(true);
    expect(pedPos![1]).toBeGreaterThanOrEqual(-0.5);
  });

  test('F11.T4: gunfire near promenade pedestrians triggers FLEE state', async () => {
    await selectWeaponSlot(page, 2);
    const pedPos = await getNearestPedestrianPos(page);
    expect(pedPos).not.toBeNull();
    await aimCameraAt(page, pedPos!);
    await waitFrames(page, 2);

    // Fire pistol shots; if nearest ped is far, RPG/multiple shots ensure nearby panic
    await clickMouseButton(page, 'left');
    await waitFrames(page, 4);
    await clickMouseButton(page, 'left');

    let state = await waitFrames(page, 10);
    if (state.crowds.fleeingCount === 0) {
      await selectWeaponSlot(page, 4);
      await aimCameraAt(page, pedPos!);
      await waitFrames(page, 2);
      await clickMouseButton(page, 'left');
      state = await waitFrames(page, 25);
    }

    expect(state.crowds.fleeingCount + state.crowds.ragdollCount).toBeGreaterThan(0);
  });

  test('F11.T5: explosion near pedestrians triggers FLEE/RAGDOLL reaction without dropping activeCount', async () => {
    const pedPos = await getNearestPedestrianPos(page);
    expect(pedPos).not.toBeNull();

    await selectWeaponSlot(page, 4);
    await aimCameraAt(page, pedPos!);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return s.crowds.fleeingCount + s.crowds.ragdollCount;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(0);

    const after = await getDebugState(page);
    expect(after.crowds.activeCount).toBeGreaterThanOrEqual(75);
    assertFiniteState(after);
  });
});

// ============================================================================
// F12: Aiming & Hitscan Weapons (6 tests)
// ============================================================================
test.describe('Tier 1 — F12: Aiming & Hitscan Weapons', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await selectWeaponSlot(page, 1);
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F12.T1: Digit1–Digit4 select Unarmed, Pistol, Assault Rifle, and RPG slots cleanly', async () => {
    const slots: readonly WeaponSlot[] = [1, 2, 3, 4, 1];
    for (const slot of slots) {
      const state = await selectWeaponSlot(page, slot);
      expect(state.player.weaponSlot).toBe(slot);
    }
  });

  test('F12.T2: Right-Click toggles over-the-shoulder aiming (isAiming === true while held)', async () => {
    await selectWeaponSlot(page, 2);
    await page.mouse.down({ button: 'right' });
    try {
      const aimed = await waitFrames(page, 4);
      expect(aimed.player.isAiming).toBe(true);
    } finally {
      await page.mouse.up({ button: 'right' });
    }
    const released = await waitFrames(page, 4);
    expect(released.player.isAiming).toBe(false);
  });

  test('F12.T3: slot 1 (Unarmed) Left-Click fires 0 gunshots', async () => {
    await selectWeaponSlot(page, 1);
    const before = (await getDebugState(page)).combat.shotsFired;
    await clickMouseButton(page, 'left');
    await clickMouseButton(page, 'left');
    const after = await waitFrames(page, 5);
    expect(after.combat.shotsFired).toBe(before);
  });

  test('F12.T4: slot 2 (Pistol) Left-Click fires semi-auto hitscan and increments shotsFired', async () => {
    await selectWeaponSlot(page, 2);
    const before = (await getDebugState(page)).combat.shotsFired;
    await clickMouseButton(page, 'left');
    const after = await waitFrames(page, 5);
    expect(after.combat.shotsFired).toBeGreaterThan(before);
  });

  test('F12.T5: slot 3 (Assault Rifle) holding Left-Click fires automatic multi-shot burst', async () => {
    await selectWeaponSlot(page, 3);
    const before = (await getDebugState(page)).combat.shotsFired;
    await holdMouseButton(page, 'left', 650);
    const after = await waitFrames(page, 4);
    expect(after.combat.shotsFired).toBeGreaterThanOrEqual(before + 2);
  });

  test('F12.T6: hitscan Assault Rifle fire aimed at a vehicle reduces its hp', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await placeObstacleAheadOfVehicle(page, target!.vehicleId, 5);
    await selectWeaponSlot(page, 3);

    const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await page.mouse.down({ button: 'right' });
    try {
      const beforeState = await waitFrames(page, 3);
      const vBefore = findVehicleSnapshot(beforeState, target!.vehicleId);
      expect(vBefore).toBeDefined();
      const hpBefore = vBefore!.hp;

      await aimCameraAt(page, [
        vBefore!.position[0],
        vBefore!.position[1] + 0.15,
        vBefore!.position[2],
      ]);
      await waitFrames(page, 2);
      await holdMouseButton(page, 'left', 650);

      const afterState = await waitFrames(page, 5);
      const vAfter = findVehicleSnapshot(afterState, target!.vehicleId);
      expect(vAfter).toBeDefined();
      expect(vAfter!.hp).toBeLessThan(hpBefore);
    } finally {
      await page.mouse.up({ button: 'right' });
    }
  });
});

// ============================================================================
// F13: RPG Launcher & Chain Explosions (5 tests)
// ============================================================================
test.describe('Tier 1 — F13: RPG Launcher & Chain Explosions', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await selectWeaponSlot(page, 1);
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F13.T1: slot 4 equips RPG Launcher and Left-Click increments rocketsFired', async () => {
    await selectWeaponSlot(page, 4);
    const before = await getDebugState(page);
    await aimCameraAt(page, [
      before.player.position[0],
      0.5,
      before.player.position[2] - 25,
    ]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');
    const after = await waitFrames(page, 5);
    expect(after.combat.rocketsFired).toBeGreaterThan(before.combat.rocketsFired);
  });

  test('F13.T2: RPG rocket detonation increments combat.explosionsCount', async () => {
    await selectWeaponSlot(page, 4);
    await page.waitForTimeout(1200);
    const before = await getDebugState(page);
    await aimCameraAt(page, [
      before.player.position[0],
      0.0,
      before.player.position[2] - 18,
    ]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return s.combat.explosionsCount;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(before.combat.explosionsCount);
  });

  test('F13.T3: RPG blast damages a nearby vehicle and lowers its hp', async () => {
    await page.waitForTimeout(1200);
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await placeObstacleAheadOfVehicle(page, target!.vehicleId, 5);
    await holdKey(page, 'KeyS', 350);
    await selectWeaponSlot(page, 4);

    const beforeState = await waitFrames(page, 3);
    const vBefore = findVehicleSnapshot(beforeState, target!.vehicleId);
    expect(vBefore).toBeDefined();
    const hpBefore = vBefore!.hp;
    const expBefore = beforeState.combat.explosionsCount;

    await aimCameraAt(page, [
      vBefore!.position[0],
      vBefore!.position[1] + 0.2,
      vBefore!.position[2],
    ]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          const v = findVehicleSnapshot(s, target!.vehicleId);
          return s.combat.explosionsCount > expBefore && (v ? v.hp < hpBefore : false);
        },
        { timeout: 10_000 }
      )
      .toBe(true);
  });

  test('F13.T4: sustained RPG hits destroy a vehicle (hp <= 0 and isExploded === true)', async () => {
    const target = await teleportPlayerNearVehicle(page, 'rickshaw');
    expect(target).not.toBeNull();
    await holdKey(page, 'KeyS', 350);
    await selectWeaponSlot(page, 4);

    let destroyed = false;
    for (let attempt = 0; attempt < 4 && !destroyed; attempt += 1) {
      await page.waitForTimeout(1300);
      const s = await getDebugState(page);
      const v = findVehicleSnapshot(s, target!.vehicleId);
      if (!v || v.isExploded) {
        destroyed = Boolean(v?.isExploded);
        break;
      }
      await aimCameraAt(page, [v.position[0], v.position[1] + 0.6, v.position[2]]);
      await waitFrames(page, 2);
      await clickMouseButton(page, 'left');
      await waitFrames(page, 20);
      const after = await getDebugState(page);
      const vAfter = findVehicleSnapshot(after, target!.vehicleId);
      if (vAfter && vAfter.isExploded && vAfter.hp <= 0) {
        destroyed = true;
      }
    }

    expect(destroyed).toBe(true);
  });

  test('F13.T5: explosion near blocked traffic applies radial blast effects cleanly', async () => {
    await page.waitForTimeout(1200);
    const vehId = await getNearestTrafficVehicleId(page);
    expect(vehId).not.toBeNull();
    await placeObstacleAheadOfVehicle(page, vehId!, 6);

    const before = await waitFrames(page, 5);
    const snap = findVehicleSnapshot(before, vehId!);
    expect(snap).toBeDefined();

    await selectWeaponSlot(page, 4);
    await aimCameraAt(page, [
      snap!.position[0],
      snap!.position[1] + 0.6,
      snap!.position[2],
    ]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return s.combat.explosionsCount;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(before.combat.explosionsCount);

    assertFiniteState(await getDebugState(page));
  });
});

// ============================================================================
// F14: 5-Star Mumbai Police Pursuit (5 tests)
// ============================================================================
test.describe('Tier 1 — F14: 5-Star Mumbai Police Pursuit', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F14.T1: player starts at 0 wantedStars, 0 heat, and 0 active police units', async () => {
    const state = await getDebugState(page);
    expect(state.police.wantedStars).toBe(0);
    expect(state.police.heat).toBe(0);
    expect(state.police.activeUnits).toBe(0);
    expect(state.police.units.length).toBe(0);
  });

  test('F14.T2: non-violent walking keeps wantedStars at 0', async () => {
    await holdKey(page, 'KeyW', 450);
    const state = await waitFrames(page, 10);
    expect(state.police.wantedStars).toBe(0);
  });

  test('F14.T3: violent crime (RPG attack on vehicle) escalates heat > 0 and wantedStars >= 1', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await holdKey(page, 'KeyS', 350);
    await selectWeaponSlot(page, 4);

    const s0 = await getDebugState(page);
    const snap = findVehicleSnapshot(s0, target!.vehicleId);
    expect(snap).toBeDefined();

    await aimCameraAt(page, [snap!.position[0], snap!.position[1] + 0.6, snap!.position[2]]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return s.police.wantedStars;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThanOrEqual(1);

    const after = await getDebugState(page);
    expect(after.police.heat).toBeGreaterThan(0);
  });

  test('F14.T4: wantedStars >= 1 spawns >= 1 pursuing Mumbai Police Jeep moving on road', async () => {
    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return s.police.activeUnits;
        },
        { timeout: 12_000 }
      )
      .toBeGreaterThanOrEqual(1);

    const s1 = await getDebugState(page);
    const unit1 = s1.police.units[0];
    expect(unit1).toBeDefined();

    const s2 = await waitFrames(page, 35);
    const unit2 = s2.police.units.find((u) => u.id === unit1.id) ?? s2.police.units[0];
    expect(unit2).toBeDefined();
    expect(distance3D(unit1.position, unit2.position)).toBeGreaterThan(0.1);
  });

  test('F14.T5: sustained RPG crimes escalate heat/stars further while staying within [1, 5] stars', async () => {
    const before = await getDebugState(page);
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await holdKey(page, 'KeyS', 350);
    await selectWeaponSlot(page, 4);

    for (let i = 0; i < 2; i += 1) {
      await page.waitForTimeout(1300);
      const s = await getDebugState(page);
      const snap = findVehicleSnapshot(s, target!.vehicleId);
      if (snap) {
        await aimCameraAt(page, [snap.position[0], snap.position[1] + 0.6, snap.position[2]]);
        await waitFrames(page, 2);
        await clickMouseButton(page, 'left');
        await waitFrames(page, 15);
      }
    }

    const after = await getDebugState(page);
    expect(after.police.wantedStars).toBeGreaterThanOrEqual(1);
    expect(after.police.wantedStars).toBeLessThanOrEqual(5);
    expect(after.police.heat).toBeGreaterThanOrEqual(before.police.heat);
    expect(after.police.activeUnits).toBeGreaterThanOrEqual(1);
  });
});

// ============================================================================
// F15: Gameplay HUD & Perf Overlay (5 tests)
// ============================================================================
test.describe('Tier 1 — F15: Gameplay HUD & Perf Overlay', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    const s = await getDebugState(page);
    if (s.player.mode !== 'ON_FOOT') {
      await ensurePlayerMode(page, 'ON_FOOT');
    }
    if (s.timeOfDay !== 'DAY') {
      await cycleTimeOfDayTo(page, 'DAY');
    }
    await selectWeaponSlot(page, 1);
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F15.T1: #hud-root mounts non-empty HUD with DOM child elements', async () => {
    const hud = await getHudSnapshot(page);
    expect(hud.rootExists).toBe(true);
    expect(hud.childCount).toBeGreaterThan(0);
    expect(hud.text.length).toBeGreaterThan(0);
  });

  test('F15.T2: HUD updates active weapon text across slots 1–4', async () => {
    const texts: string[] = [];
    const slots: readonly WeaponSlot[] = [1, 2, 3, 4];
    for (const slot of slots) {
      await selectWeaponSlot(page, slot);
      await waitFrames(page, 2);
      const hud = await getHudSnapshot(page);
      texts.push(hud.text);
    }

    expect(new Set(texts).size).toBeGreaterThanOrEqual(3);
    expect(texts[1]).toMatch(/pistol|2/i);
    expect(texts[2]).toMatch(/rifle|assault|3/i);
    expect(texts[3]).toMatch(/rpg|rocket|4/i);
  });

  test('F15.T3: HUD updates time-of-day indicator across DAY, SUNSET, and NIGHT', async () => {
    await cycleTimeOfDayTo(page, 'DAY');
    const dayHud = await getHudSnapshot(page);
    expect(dayHud.text).toMatch(/day/i);

    await cycleTimeOfDayTo(page, 'SUNSET');
    const sunsetHud = await getHudSnapshot(page);
    expect(sunsetHud.text).toMatch(/sunset/i);

    await cycleTimeOfDayTo(page, 'NIGHT');
    const nightHud = await getHudSnapshot(page);
    expect(nightHud.text).toMatch(/night/i);
  });

  test('F15.T4: HUD displays vehicle speed (km/h) while driving a hijacked vehicle', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 800);
    const state = await waitFrames(page, 3);
    expect(state.player.speedKmh).toBeGreaterThan(2);

    const hud = await getHudSnapshot(page);
    expect(hud.text).toMatch(/km\/h|kmh/i);
  });

  test('F15.T5: HUD displays player health and supports FPS/draw-call perf telemetry toggle', async () => {
    const state = await getDebugState(page);
    const initialHud = await getHudSnapshot(page);
    expect(initialHud.text).toContain(String(Math.round(state.player.health)));

    // Probe standard perf overlay toggle keys without assuming a specific single binding
    const candidateKeys = ['F3', 'KeyP', 'F9', 'KeyO'];
    let observedPerfText = /fps|draw/i.test(initialHud.text);
    for (const key of candidateKeys) {
      await pressKey(page, key);
      await waitFrames(page, 2);
      const after = await getHudSnapshot(page);
      if (/fps|draw/i.test(after.text)) {
        observedPerfText = true;
        break;
      }
    }
    expect(observedPerfText).toBe(true);
  });
});

// ============================================================================
// F16: Performance & Runtime Purity (5 tests)
// ============================================================================
test.describe('Tier 1 — F16: Performance & Runtime Purity', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page);
  });

  test.afterEach(async () => {
    const s = await getDebugState(page);
    if (s.timeOfDay !== 'DAY') {
      await cycleTimeOfDayTo(page, 'DAY');
    }
    await clearTestObstacles(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    if (!page.isClosed()) {
      await page.close();
    }
  });

  test('F16.T1: Three.js drawCalls stays strictly < 150 under full active DAY simulation', async () => {
    const state = await waitFrames(page, 15);
    expect(state.traffic.activeCount).toBeGreaterThanOrEqual(35);
    expect(state.crowds.activeCount).toBeGreaterThanOrEqual(75);
    expect(state.drawCalls).toBeGreaterThan(0);
    expect(state.drawCalls).toBeLessThan(150);
  });

  test('F16.T2: Three.js drawCalls stays strictly < 150 under full active NIGHT simulation', async () => {
    const night = await cycleTimeOfDayTo(page, 'NIGHT');
    const settled = await waitFrames(page, 10);
    expect(night.timeOfDay).toBe('NIGHT');
    expect(settled.drawCalls).toBeGreaterThan(0);
    expect(settled.drawCalls).toBeLessThan(150);
  });

  test('F16.T3: zero uncaught pageerror exceptions and zero console.error logs during interaction', async () => {
    await holdKey(page, 'KeyW', 300);
    await selectWeaponSlot(page, 2);
    await clickMouseButton(page, 'left');
    await waitFrames(page, 5);

    const violations = purity.getViolations();
    expect(violations.pageErrors).toEqual([]);
    expect(violations.consoleErrors).toEqual([]);
  });

  test('F16.T4: zero failed HTTP responses (>= 400) and zero external network requests', async () => {
    await waitFrames(page, 5);
    const violations = purity.getViolations();
    expect(violations.failedResponses).toEqual([]);
    expect(violations.externalRequests).toEqual([]);
  });

  test('F16.T5: positive triangle count, positive finite fps, and zero NaN across MTownDebugState', async () => {
    const state = await waitFrames(page, 10);
    expect(state.triangles).toBeGreaterThan(0);
    expect(state.fps).toBeGreaterThan(0);
    expect(Number.isFinite(state.fps)).toBe(true);
    assertFiniteState(state);
  });
});
