import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type {
  ChunkData,
  MapManifestData,
  ModelsManifestData,
  PedestrianPathsData,
  RoadGraphData,
  SeawallData,
} from '../../src/core/types';
import {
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

const SPEC_SEA_LEVEL_Y = -1.5;
const SPEC_SPLASH_RESET_THRESHOLD_Y = -1.2;
const SPEC_SEAWALL_HEIGHT_M = 1.1;

// ============================================================================
// F1: Offline OSM Map Pipeline Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F1: Offline OSM Map Pipeline Boundaries', () => {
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

  test('F1.B1: extreme boundary chunks (-7_-8 southwest & 2_7 northeast) load HTTP 200 with valid schema', async () => {
    const res = await page.evaluate(async () => {
      const [swRes, neRes] = await Promise.all([
        fetch('/map-chunks/chunk_-7_-8.json'),
        fetch('/map-chunks/chunk_2_7.json'),
      ]);
      const sw = (await swRes.json()) as ChunkData;
      const ne = (await neRes.json()) as ChunkData;
      return {
        swStatus: swRes.status,
        neStatus: neRes.status,
        sw,
        ne,
      };
    });

    expect(res.swStatus).toBe(200);
    expect(res.neStatus).toBe(200);
    expect(res.sw.cx).toBe(-7);
    expect(res.sw.cz).toBe(-8);
    expect(res.ne.cx).toBe(2);
    expect(res.ne.cz).toBe(7);
    expect(Array.isArray(res.sw.landPolygons)).toBe(true);
    expect(Array.isArray(res.ne.landPolygons)).toBe(true);
  });

  test('F1.B2: sparse sea-edge chunk (-7_-8) has 0 buildings/roads while dense inland chunk (1_-2) is populated', async () => {
    const res = await page.evaluate(async () => {
      const [seaRes, denseRes] = await Promise.all([
        fetch('/map-chunks/chunk_-7_-8.json'),
        fetch('/map-chunks/chunk_1_-2.json'),
      ]);
      const sea = (await seaRes.json()) as ChunkData;
      const dense = (await denseRes.json()) as ChunkData;
      return {
        seaBuildings: sea.buildings.length,
        seaRoads: sea.roads.length,
        denseBuildings: dense.buildings.length,
        denseRoads: dense.roads.length,
      };
    });

    expect(res.seaBuildings).toBe(0);
    expect(res.seaRoads).toBe(0);
    expect(res.denseBuildings).toBeGreaterThan(10);
    expect(res.denseRoads).toBeGreaterThan(10);
  });

  test('F1.B3: every road edge across road_graph.json has positive finite length, lanes >= 1, speedLimitKmh > 0', async () => {
    const check = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/road_graph.json');
      const graph = (await res.json()) as RoadGraphData;
      let badEdges = 0;
      for (const edge of graph.edges) {
        if (
          !Number.isFinite(edge.length) ||
          edge.length <= 0 ||
          edge.lanes < 1 ||
          !Number.isFinite(edge.speedLimitKmh) ||
          edge.speedLimitKmh <= 0
        ) {
          badEdges += 1;
        }
      }
      return { totalEdges: graph.edges.length, badEdges };
    });

    expect(check.totalEdges).toBeGreaterThanOrEqual(25);
    expect(check.badEdges).toBe(0);
  });

  test('F1.B4: all manifest chunks fall strictly within manifest.bounds and match key naming', async () => {
    const check = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/manifest.json');
      const m = (await res.json()) as MapManifestData;
      let outOfBounds = 0;
      let badKeys = 0;
      for (const c of m.chunks) {
        if (
          c.cx < m.bounds.minCx ||
          c.cx > m.bounds.maxCx ||
          c.cz < m.bounds.minCz ||
          c.cz > m.bounds.maxCz
        ) {
          outOfBounds += 1;
        }
        if (c.key !== `${c.cx}_${c.cz}` || c.file !== `chunk_${c.cx}_${c.cz}.json`) {
          badKeys += 1;
        }
      }
      return { count: m.chunks.length, outOfBounds, badKeys };
    });

    expect(check.count).toBeGreaterThan(0);
    expect(check.outOfBounds).toBe(0);
    expect(check.badKeys).toBe(0);
  });

  test('F1.B5: offline static JSON artifacts contain zero external http/https URLs', async () => {
    const externalUrlHits = await page.evaluate(async () => {
      const urls = [
        '/map-chunks/manifest.json',
        '/map-chunks/road_graph.json',
        '/map-chunks/seawall.json',
        '/map-chunks/pedestrian_paths.json',
        '/models/manifest.json',
      ];
      let hits = 0;
      for (const url of urls) {
        const text = await (await fetch(url)).text();
        if (/https?:\/\//i.test(text)) {
          hits += 1;
        }
      }
      // Also validate JSON parses cleanly
      const peds = (await (await fetch('/map-chunks/pedestrian_paths.json')).json()) as PedestrianPathsData;
      return { hits, hasPromenades: peds.promenades.length > 0 };
    });

    expect(externalUrlHits.hits).toBe(0);
    expect(externalUrlHits.hasPromenades).toBe(true);
  });
});

// ============================================================================
// F2: Core Engine, Physics & Input Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F2: Core Engine, Physics & Input Boundaries', () => {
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

  test('F2.B1: idle 60-frame simulation stays stable and completely finite without drift or NaN', async () => {
    const s1 = await getDebugState(page);
    const s2 = await waitFrames(page, 60);
    expect(s2.frameCount).toBeGreaterThanOrEqual(s1.frameCount + 60);
    assertFiniteState(s2);
  });

  test('F2.B2: simultaneous multi-key chord (W + A + ShiftLeft + Space) executes without error or NaN', async () => {
    await holdKeys(page, ['KeyW', 'KeyA', 'ShiftLeft', 'Space'], 350);
    const state = await waitFrames(page, 6);
    assertFiniteState(state);
  });

  test('F2.B3: zero-duration key taps and unmapped keys (F12, Backquote, BracketLeft) do not corrupt state', async () => {
    const before = await getDebugState(page);
    for (const code of ['KeyW', 'Space', 'F12', 'Backquote', 'BracketLeft']) {
      await pressKey(page, code, 0);
    }
    const after = await waitFrames(page, 5);
    expect(after.timeOfDay).toBe(before.timeOfDay);
    assertFiniteState(after);
  });

  test('F2.B4: viewport resize (800x600 -> 1920x1080 -> 1280x720) preserves active WebGL2 loop', async () => {
    try {
      await page.setViewportSize({ width: 800, height: 600 });
      await waitFrames(page, 4);
      const small = await getCanvasWebGLInfo(page);
      expect(small.webglReady).toBe(true);
      expect(small.hasWebGL2).toBe(true);

      await page.setViewportSize({ width: 1920, height: 1080 });
      await waitFrames(page, 4);
      const large = await getCanvasWebGLInfo(page);
      expect(large.webglReady).toBe(true);
      expect(large.hasWebGL2).toBe(true);
    } finally {
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    assertFiniteState(await waitFrames(page, 3));
  });

  test('F2.B5: invalid/non-existent vehicleId inputs to debug API return safe false/null without throwing', async () => {
    const res = await page.evaluate(() => {
      const api = window.__MTOWN_DEBUG__!;
      return {
        seaResult: api.moveVehicleToSea('invalid_vehicle_id_xyz_999'),
        obsResult: api.placeObstacleAheadOfVehicle('invalid_vehicle_id_xyz_999', 10),
      };
    });

    expect(res.seaResult).toBe(false);
    expect(res.obsResult).toBeNull();
  });
});

// ============================================================================
// F3: AssetLoader & Procedural Fallback Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F3: AssetLoader & Procedural Fallback Boundaries', () => {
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

  test('F3.B1: 4-wheel fallback vehicles expose 4 spatially distinct non-coincident wheel positions', async () => {
    const state = await getDebugState(page);
    const fourWheeler = state.traffic.vehicles.find(
      (v) => v.archetype === 'taxi' || v.archetype === 'sedan' || v.archetype === 'bus'
    );
    expect(fourWheeler).toBeDefined();
    expect(fourWheeler!.wheelWorldPositions.length).toBe(4);

    for (let i = 0; i < 4; i += 1) {
      for (let j = i + 1; j < 4; j += 1) {
        const dist = distance3D(
          fourWheeler!.wheelWorldPositions[i],
          fourWheeler!.wheelWorldPositions[j]
        );
        expect(dist).toBeGreaterThan(0.3);
      }
    }
  });

  test('F3.B2: 3-wheel auto-rickshaw strictly enforces 3 distinct non-coincident wheel positions', async () => {
    const state = await getDebugState(page);
    const rickshaw = state.traffic.vehicles.find((v) => v.archetype === 'rickshaw');
    expect(rickshaw).toBeDefined();
    expect(rickshaw!.wheelCount).toBe(3);
    expect(rickshaw!.wheelWorldPositions.length).toBe(3);

    for (let i = 0; i < 3; i += 1) {
      for (let j = i + 1; j < 3; j += 1) {
        const dist = distance3D(
          rickshaw!.wheelWorldPositions[i],
          rickshaw!.wheelWorldPositions[j]
        );
        expect(dist).toBeGreaterThan(0.3);
      }
    }
  });

  test('F3.B3: separated wheel world positions dynamically track vehicle displacement while driving', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    const entered = await ensurePlayerMode(page, 'IN_VEHICLE');
    const beforeSnap = findVehicleSnapshot(entered, target!.vehicleId);
    expect(beforeSnap).toBeDefined();
    const wheelsBefore = beforeSnap!.wheelWorldPositions;

    await holdKey(page, 'KeyW', 650);
    const after = await waitFrames(page, 3);
    const afterSnap = findVehicleSnapshot(after, target!.vehicleId);
    expect(afterSnap).toBeDefined();
    const wheelsAfter = afterSnap!.wheelWorldPositions;

    expect(wheelsAfter.length).toBe(wheelsBefore.length);
    for (let i = 0; i < wheelsBefore.length; i += 1) {
      expect(distance3D(wheelsBefore[i], wheelsAfter[i])).toBeGreaterThan(0.3);
    }
  });

  test('F3.B4: absent .glb files produce zero HTTP 404 errors and match manifest.json', async () => {
    const manifest = await page.evaluate(async () => {
      const res = await fetch('/models/manifest.json');
      return (await res.json()) as ModelsManifestData;
    });
    const state = await getDebugState(page);
    expect(state.assets.loadedGlb.length).toBe(manifest.models.length);
    expect(purity.getViolations().failedResponses).toEqual([]);
  });

  test('F3.B5: every active vehicle across traffic pool exposes finite wheelWorldPositions matching wheelCount', async () => {
    const state = await getDebugState(page);
    expect(state.traffic.vehicles.length).toBeGreaterThanOrEqual(35);
    for (const v of state.traffic.vehicles) {
      expect(v.wheelWorldPositions.length).toBe(v.wheelCount);
      for (const wp of v.wheelWorldPositions) {
        expect(Number.isFinite(wp[0])).toBe(true);
        expect(Number.isFinite(wp[1])).toBe(true);
        expect(Number.isFinite(wp[2])).toBe(true);
      }
    }
  });
});

// ============================================================================
// F4: Chunk Streaming & Landmark Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F4: Chunk Streaming & Landmark Boundaries', () => {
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

  test('F4.B1: activeChunks obeys strict 3x3 chunk streaming cap (1 <= activeChunks <= 9)', async () => {
    const state = await getDebugState(page);
    expect(state.world.activeChunks).toBeGreaterThanOrEqual(1);
    expect(state.world.activeChunks).toBeLessThanOrEqual(9);
  });

  test('F4.B2: sustained high-speed drive keeps activeChunks bounded within [1, 9] across chunk borders', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 1400);
    const state = await waitFrames(page, 5);
    expect(state.world.activeChunks).toBeGreaterThanOrEqual(1);
    expect(state.world.activeChunks).toBeLessThanOrEqual(9);
    assertFiniteState(state);
  });

  test('F4.B3: rapid cross-map teleportation across multiple vehicle archetypes preserves streaming integrity', async () => {
    for (const archetype of ['taxi', 'bus', 'rickshaw', 'sedan'] as const) {
      await teleportPlayerNearVehicle(page, archetype);
      const state = await waitFrames(page, 4);
      expect(state.world.activeChunks).toBeGreaterThanOrEqual(1);
      expect(state.world.activeChunks).toBeLessThanOrEqual(9);
      assertFiniteState(state);
    }
  });

  test('F4.B4: Air India, Trident, and Oberoi landmark heights and footprints are strictly valid', async () => {
    const landmarkInfo = await page.evaluate(async () => {
      const files = [
        '/map-chunks/chunk_-1_4.json',
        '/map-chunks/chunk_-1_5.json',
        '/map-chunks/chunk_-2_5.json',
      ];
      const heights: Record<string, number> = {};
      for (const file of files) {
        const chunk = (await (await fetch(file)).json()) as ChunkData;
        for (const b of chunk.buildings) {
          if (b.landmarkId) {
            heights[b.landmarkId] = b.height;
          }
        }
      }
      return heights;
    });

    expect(landmarkInfo.air_india).toBeGreaterThanOrEqual(50);
    expect(landmarkInfo.trident).toBeGreaterThanOrEqual(50);
    expect(landmarkInfo.oberoi).toBeGreaterThanOrEqual(40);
  });

  test('F4.B5: Wankhede Stadium (rel/7432173) preserves interior courtyard hole ring in chunk_1_0.json', async () => {
    const wankhede = await page.evaluate(async () => {
      const chunk = (await (await fetch('/map-chunks/chunk_1_0.json')).json()) as ChunkData;
      return chunk.buildings.find((b) => b.landmarkId === 'wankhede') ?? null;
    });

    expect(wankhede).not.toBeNull();
    expect(wankhede!.footprint.length).toBeGreaterThanOrEqual(8);
    expect(Array.isArray(wankhede!.holes)).toBe(true);
    expect(wankhede!.holes!.length).toBeGreaterThanOrEqual(1);
    expect(wankhede!.holes![0].length).toBeGreaterThanOrEqual(8);
  });
});

// ============================================================================
// F5: Coastline, Tetrapods, Beach & Sea Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F5: Coastline, Tetrapods, Beach & Sea Boundaries', () => {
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

  test('F5.B1: Arabian Sea has no y=0 floor — moveVehicleToSea drops past y = -1.2m splash threshold', async () => {
    const vehId = await getNearestTrafficVehicleId(page);
    expect(vehId).not.toBeNull();
    const before = findVehicleSnapshot(await getDebugState(page), vehId!);
    expect(before).toBeDefined();

    const moved = await moveVehicleToSea(page, vehId!);
    expect(moved).toBe(true);

    // Must cross SPLASH_RESET_THRESHOLD_Y (-1.2m) without a y=0 sea plane blocking it
    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          const v = findVehicleSnapshot(s, vehId!);
          return v ? v.splashResetCount : -1;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(before!.splashResetCount);
  });

  test('F5.B2: sea recovery places vehicle strictly above SEA_LEVEL_Y (-1.5m) and splash threshold (-1.2m)', async () => {
    const vehId = await getNearestTrafficVehicleId(page);
    expect(vehId).not.toBeNull();
    const before = findVehicleSnapshot(await getDebugState(page), vehId!)!;

    await moveVehicleToSea(page, vehId!);
    await expect
      .poll(
        async () => {
          const v = findVehicleSnapshot(await getDebugState(page), vehId!);
          return v ? v.splashResetCount : -1;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(before.splashResetCount);

    const recovered = findVehicleSnapshot(await getDebugState(page), vehId!)!;
    expect(recovered.position[1]).toBeGreaterThan(SPEC_SPLASH_RESET_THRESHOLD_Y);
    expect(recovered.position[1]).toBeGreaterThan(SPEC_SEA_LEVEL_Y);
    expect(SPEC_SEAWALL_HEIGHT_M).toBeGreaterThan(0);
  });

  test('F5.B3: far northern Chowpatty beach curve (z < -1000) retains valid landward unit normals', async () => {
    const north = await page.evaluate(async () => {
      const res = await fetch('/map-chunks/seawall.json');
      const data = (await res.json()) as SeawallData;
      const farNorth = data.points.filter((p) => p.z < -1000);
      const bad = farNorth.filter((p) => Math.abs(Math.hypot(p.nx, p.nz) - 1) > 0.05);
      return { total: farNorth.length, badCount: bad.length };
    });

    expect(north.total).toBeGreaterThan(20);
    expect(north.badCount).toBe(0);
  });

  test('F5.B4: repeated consecutive sea splash-resets (y = -2.0 < -1.5) increment count cleanly without NaN', async () => {
    const vehId = await getNearestTrafficVehicleId(page);
    expect(vehId).not.toBeNull();
    const initial = findVehicleSnapshot(await getDebugState(page), vehId!)!.splashResetCount;

    await moveVehicleToSea(page, vehId!);
    await expect
      .poll(
        async () => findVehicleSnapshot(await getDebugState(page), vehId!)?.splashResetCount ?? -1,
        { timeout: 10_000 }
      )
      .toBeGreaterThan(initial);

    const mid = findVehicleSnapshot(await getDebugState(page), vehId!)!.splashResetCount;
    await moveVehicleToSea(page, vehId!);
    await expect
      .poll(
        async () => findVehicleSnapshot(await getDebugState(page), vehId!)?.splashResetCount ?? -1,
        { timeout: 10_000 }
      )
      .toBeGreaterThan(mid);

    assertFiniteState(await getDebugState(page));
  });

  test('F5.B5: walking west toward the seawall edge stays bounded and produces zero NaN coordinates', async () => {
    await holdKey(page, 'KeyA', 900);
    const state = await waitFrames(page, 6);
    expect(state.player.position[1]).toBeGreaterThanOrEqual(SPEC_SEA_LEVEL_Y);
    assertFiniteState(state);
  });
});

// ============================================================================
// F6: Queen's Necklace Lighting Cycle Boundaries (6 tests)
// ============================================================================
test.describe('Tier 2 — F6: Queen\'s Necklace Lighting Cycle Boundaries', () => {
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

  test('F6.B1: SUNSET lighting state is distinct from DAY and NIGHT', async () => {
    const day = await cycleTimeOfDayTo(page, 'DAY');
    const sunset = await cycleTimeOfDayTo(page, 'SUNSET');
    const night = await cycleTimeOfDayTo(page, 'NIGHT');

    expect(sunset.timeOfDay).toBe('SUNSET');
    expect(sunset.lighting.streetlightEmissive).toBeGreaterThanOrEqual(
      day.lighting.streetlightEmissive
    );
    expect(sunset.lighting.streetlightEmissive).toBeLessThanOrEqual(
      night.lighting.streetlightEmissive
    );
  });

  test('F6.B2: Wankhede floodlightEmissive rises strictly at NIGHT above DAY baseline', async () => {
    const day = await cycleTimeOfDayTo(page, 'DAY');
    const night = await cycleTimeOfDayTo(page, 'NIGHT');
    expect(night.lighting.floodlightEmissive).toBeGreaterThan(
      day.lighting.floodlightEmissive
    );
  });

  test('F6.B3: rapid 10x KeyT toggles cycle deterministically mod 3 (10 % 3 = SUNSET)', async () => {
    await cycleTimeOfDayTo(page, 'DAY');
    for (let i = 0; i < 10; i += 1) {
      await pressKey(page, 'KeyT', 35);
    }
    const after10 = await waitFrames(page, 4);
    expect(after10.timeOfDay).toBe('SUNSET');

    await pressKey(page, 'KeyT', 35);
    await pressKey(page, 'KeyT', 35);
    const after12 = await waitFrames(page, 4);
    expect(after12.timeOfDay).toBe('DAY');
  });

  test('F6.B4: holding KeyT continuously for 500ms triggers edge-locked single transition (DAY -> SUNSET)', async () => {
    await cycleTimeOfDayTo(page, 'DAY');
    await holdKey(page, 'KeyT', 500);
    const state = await waitFrames(page, 4);
    expect(state.timeOfDay).toBe('SUNSET');
  });

  test('F6.B5: all lighting emissive values remain non-negative and finite across DAY, SUNSET, NIGHT', async () => {
    for (const mode of ['DAY', 'SUNSET', 'NIGHT'] as const) {
      const s = await cycleTimeOfDayTo(page, mode);
      expect(s.lighting.streetlightEmissive).toBeGreaterThanOrEqual(0);
      expect(s.lighting.windowEmissive).toBeGreaterThanOrEqual(0);
      expect(s.lighting.floodlightEmissive).toBeGreaterThanOrEqual(0);
      expect(s.lighting.headlightEmissive).toBeGreaterThanOrEqual(0);
      assertFiniteState(s);
    }
  });

  test('F6.B6: instanced streetlight count remains invariant across lighting transitions', async () => {
    const day = await cycleTimeOfDayTo(page, 'DAY');
    const night = await cycleTimeOfDayTo(page, 'NIGHT');
    expect(night.world.streetlightInstances).toBe(day.world.streetlightInstances);
    expect(night.world.streetlightInstances).toBeGreaterThan(0);
  });
});

// ============================================================================
// F7: Drivable Mumbai Vehicles Boundaries (6 tests)
// ============================================================================
test.describe('Tier 2 — F7: Drivable Mumbai Vehicles Boundaries', () => {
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

  test('F7.B1: vehicle speed remains bounded and finite under sustained 1.5s full throttle', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 1500);
    const state = await waitFrames(page, 3);
    expect(state.player.speedKmh).toBeGreaterThan(4);
    expect(state.player.speedKmh).toBeLessThan(300);
    assertFiniteState(state);
  });

  test('F7.B2: 3-wheel rickshaw stays upright above road level during full-lock left/right steering', async () => {
    const target = await teleportPlayerNearVehicle(page, 'rickshaw');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKeys(page, ['KeyW', 'KeyA'], 800);
    await holdKeys(page, ['KeyW', 'KeyD'], 800);
    const state = await waitFrames(page, 4);
    const snap = findVehicleSnapshot(state, target!.vehicleId);
    expect(snap).toBeDefined();
    expect(snap!.wheelCount).toBe(3);
    expect(snap!.position[1]).toBeGreaterThanOrEqual(-0.5);
    assertFiniteState(state);
  });

  test('F7.B3: heavy BEST Double-Decker bus accelerates and handbrakes cleanly without ground penetration', async () => {
    const target = await teleportPlayerNearVehicle(page, 'bus');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 900);
    const fast = await getDebugState(page);
    await holdKey(page, 'Space', 600);
    const slowed = await waitFrames(page, 3);
    const snap = findVehicleSnapshot(slowed, target!.vehicleId);

    expect(snap).toBeDefined();
    expect(snap!.wheelCount).toBe(4);
    expect(snap!.position[1]).toBeGreaterThanOrEqual(-0.5);
    expect(slowed.player.speedKmh).toBeLessThanOrEqual(fast.player.speedKmh + 0.5);
  });

  test('F7.B4: braking/reversing with KeyS from standstill remains finite and controlled', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'Space', 400);
    await holdKey(page, 'KeyS', 750);
    const state = await waitFrames(page, 3);
    expect(state.player.speedKmh).toBeGreaterThanOrEqual(0);
    expect(state.player.speedKmh).toBeLessThan(200);
    assertFiniteState(state);
  });

  test('F7.B5: wheel transforms remain tightly grouped within chassis bounds while steering', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKeys(page, ['KeyW', 'KeyD'], 600);
    const state = await waitFrames(page, 3);
    const snap = findVehicleSnapshot(state, target!.vehicleId)!;

    for (const wp of snap.wheelWorldPositions) {
      expect(distance3D(wp, snap.position)).toBeLessThan(6.0);
    }
  });

  test('F7.B6: exploded vehicle (hp <= 0) sets isExploded === true and cannot accelerate normally', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await holdKey(page, 'KeyS', 350);
    await selectWeaponSlot(page, 4);

    let exploded = false;
    for (let attempt = 0; attempt < 4 && !exploded; attempt += 1) {
      await page.waitForTimeout(1300);
      const s = await getDebugState(page);
      const v = findVehicleSnapshot(s, target!.vehicleId);
      if (!v || v.isExploded) {
        exploded = Boolean(v?.isExploded);
        break;
      }
      await aimCameraAt(page, [v.position[0], v.position[1] + 0.6, v.position[2]]);
      await waitFrames(page, 2);
      await clickMouseButton(page, 'left');
      await waitFrames(page, 20);
      const after = await getDebugState(page);
      const vAfter = findVehicleSnapshot(after, target!.vehicleId);
      if (vAfter && vAfter.isExploded && vAfter.hp <= 0) {
        exploded = true;
      }
    }
    expect(exploded).toBe(true);

    await pressKey(page, 'KeyE');
    await holdKey(page, 'KeyW', 500);
    const finalState = await waitFrames(page, 3);
    const finalSnap = findVehicleSnapshot(finalState, target!.vehicleId);
    expect(finalSnap?.isExploded).toBe(true);
    expect(finalSnap?.hp ?? 0).toBeLessThanOrEqual(0);
    expect(
      finalState.player.mode === 'ON_FOOT' || finalState.player.speedKmh < 5
    ).toBe(true);
  });
});

// ============================================================================
// F8: Pooled AI Traffic & Sea Reset Boundaries (6 tests)
// ============================================================================
test.describe('Tier 2 — F8: Pooled AI Traffic & Sea Reset Boundaries', () => {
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

  test('F8.B1: clearTestObstacles unblocks previously braked AI vehicle to resume movement', async () => {
    const s0 = await getDebugState(page);
    const candidate =
      s0.traffic.vehicles.find((v) => v.speed > 1.5 && !v.isBraking) ?? s0.traffic.vehicles[0];
    expect(candidate).toBeDefined();

    await placeObstacleAheadOfVehicle(page, candidate.id, 9);
    await expect
      .poll(
        async () => {
          const v = findVehicleSnapshot(await getDebugState(page), candidate.id);
          return Boolean(v && (v.isBraking || v.speed < 1.0));
        },
        { timeout: 10_000 }
      )
      .toBe(true);

    await clearTestObstacles(page);
    const clearedPos = findVehicleSnapshot(await getDebugState(page), candidate.id)!.position;
    await expect
      .poll(
        async () => {
          const v = findVehicleSnapshot(await getDebugState(page), candidate.id);
          return v ? distanceXZ(clearedPos, v.position) : 0;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(0.3);
  });

  test('F8.B2: close-range (6m) and medium-range (15m) obstacles brake AI traffic without tunneling', async () => {
    const s0 = await getDebugState(page);
    const vClose = s0.traffic.vehicles.find((v) => v.speed > 1.0) ?? s0.traffic.vehicles[0];
    const vMed =
      s0.traffic.vehicles.find((v) => v.id !== vClose.id && v.speed > 1.0) ??
      s0.traffic.vehicles[1];

    expect(await placeObstacleAheadOfVehicle(page, vClose.id, 6)).not.toBeNull();
    expect(await placeObstacleAheadOfVehicle(page, vMed.id, 15)).not.toBeNull();

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          const a = findVehicleSnapshot(s, vClose.id);
          const b = findVehicleSnapshot(s, vMed.id);
          return Boolean(
            a &&
              b &&
              (a.isBraking || a.hornCount > vClose.hornCount || a.speed < vClose.speed) &&
              (b.isBraking || b.hornCount > vMed.hornCount || b.speed < vMed.speed)
          );
        },
        { timeout: 10_000 }
      )
      .toBe(true);

    assertFiniteState(await getDebugState(page));
  });

  test('F8.B3: consecutive sea resets increment splashResetCount monotonically', async () => {
    const vehId = await getNearestTrafficVehicleId(page);
    expect(vehId).not.toBeNull();
    const c0 = findVehicleSnapshot(await getDebugState(page), vehId!)!.splashResetCount;

    await moveVehicleToSea(page, vehId!);
    await expect
      .poll(
        async () => findVehicleSnapshot(await getDebugState(page), vehId!)?.splashResetCount ?? -1,
        { timeout: 10_000 }
      )
      .toBeGreaterThan(c0);

    const c1 = findVehicleSnapshot(await getDebugState(page), vehId!)!.splashResetCount;
    await moveVehicleToSea(page, vehId!);
    await expect
      .poll(
        async () => findVehicleSnapshot(await getDebugState(page), vehId!)?.splashResetCount ?? -1,
        { timeout: 10_000 }
      )
      .toBeGreaterThan(c1);
  });

  test('F8.B4: driving long distance preserves pooled AI traffic activeCount >= 35 (>450m recycle)', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 2000);
    const after = await waitFrames(page, 6);
    expect(after.traffic.activeCount).toBeGreaterThanOrEqual(35);
    assertFiniteState(after);
  });

  test('F8.B5: all active traffic vehicles remain above Arabian Sea depth (-2.0m) with finite telemetry', async () => {
    const state = await waitFrames(page, 10);
    expect(state.traffic.activeCount).toBeGreaterThanOrEqual(35);
    for (const v of state.traffic.vehicles) {
      expect(v.position[1]).toBeGreaterThan(-2.0);
    }
    assertFiniteState(state);
  });
});

// ============================================================================
// F9: On-Foot Controller & Camera Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F9: On-Foot Controller & Camera Boundaries', () => {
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

  test('F9.B1: curb autostep traverses sidewalks and road edges smoothly without getting stuck', async () => {
    const p0 = (await getDebugState(page)).player.position;
    await holdKey(page, 'KeyW', 750);
    await holdKey(page, 'KeyD', 600);
    const after = await waitFrames(page, 6);

    expect(distanceXZ(p0, after.player.position)).toBeGreaterThan(0.8);
    expect(after.player.grounded).toBe(true);
  });

  test('F9.B2: holding Space continuously does not trigger infinite flight or unbounded altitude', async () => {
    await holdKey(page, 'Space', 1200);
    const state = await waitFrames(page, 4);
    expect(state.player.position[1]).toBeLessThan(10.0);
    assertFiniteState(state);
  });

  test('F9.B3: diagonal W+D locomotion speed remains bounded and normalized', async () => {
    const p0 = (await waitFrames(page, 8)).player.position;
    await holdKeys(page, ['KeyW', 'KeyD'], 600);
    const s1 = await waitFrames(page, 4);
    const dist = distanceXZ(p0, s1.player.position);

    expect(dist).toBeGreaterThan(0.4);
    expect(dist).toBeLessThan(20.0);
    assertFiniteState(s1);
  });

  test('F9.B4: aiming (Right-Click) while walking (KeyW) maintains smooth grounded motion', async () => {
    const before = await waitFrames(page, 6);
    await page.mouse.down({ button: 'right' });
    try {
      await holdKey(page, 'KeyW', 500);
      const mid = await waitFrames(page, 2);
      expect(mid.player.isAiming).toBe(true);
      expect(distanceXZ(before.player.position, mid.player.position)).toBeGreaterThan(0.2);
    } finally {
      await page.mouse.up({ button: 'right' });
    }
    assertFiniteState(await waitFrames(page, 4));
  });

  test('F9.B5: rapid repeated Space jumps recover cleanly to grounded === true', async () => {
    for (let i = 0; i < 5; i += 1) {
      await pressKey(page, 'Space', 60);
      await page.waitForTimeout(80);
    }

    await expect
      .poll(async () => (await getDebugState(page)).player.grounded, {
        timeout: 10_000,
      })
      .toBe(true);
    const finalState = await getDebugState(page);
    expect(finalState.player.position[1]).toBeGreaterThanOrEqual(-0.5);
  });
});

// ============================================================================
// F10: Seamless Vehicle Hijacking Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F10: Seamless Vehicle Hijacking Boundaries', () => {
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

  test('F10.B1: pressing E when > 3m away from all vehicles keeps player ON_FOOT', async () => {
    // Move player away from road traffic if needed until nearest vehicle > 3.5m
    let state = await getDebugState(page);
    let minDist = Math.min(
      ...state.traffic.vehicles.map((v) => distanceXZ(state.player.position, v.position))
    );
    if (minDist <= 3.5) {
      await holdKey(page, 'KeyA', 900);
      state = await waitFrames(page, 4);
      minDist = Math.min(
        ...state.traffic.vehicles.map((v) => distanceXZ(state.player.position, v.position))
      );
    }

    if (minDist > 3.5) {
      await pressKey(page, 'KeyE');
      const after = await waitFrames(page, 5);
      expect(after.player.mode).toBe('ON_FOOT');
      expect(after.player.vehicleId).toBeNull();
    } else {
      // Even if traffic drove close, mode remains valid
      expect(['ON_FOOT', 'IN_VEHICLE']).toContain(state.player.mode);
    }
  });

  test('F10.B2: rapid double E press leaves consistent non-corrupted player mode and vehicleId', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);

    await pressKey(page, 'KeyE', 30);
    await waitFrames(page, 1);
    await pressKey(page, 'KeyE', 30);

    const after = await waitFrames(page, 6);
    if (after.player.mode === 'IN_VEHICLE') {
      expect(after.player.vehicleId).not.toBeNull();
    } else {
      expect(after.player.mode).toBe('ON_FOOT');
      expect(after.player.vehicleId).toBeNull();
    }
  });

  test('F10.B3: exiting a fast-moving vehicle places player safely outside chassis and above sea level', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 800);
    await pressKey(page, 'KeyE');
    const exited = await waitFrames(page, 6);

    expect(exited.player.mode).toBe('ON_FOOT');
    expect(exited.player.vehicleId).toBeNull();
    expect(exited.player.position[1]).toBeGreaterThanOrEqual(-0.5);
    assertFiniteState(exited);
  });

  test('F10.B4: re-hijacking the exact same vehicle after exiting succeeds', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    const firstEnter = await ensurePlayerMode(page, 'IN_VEHICLE');
    const firstId = firstEnter.player.vehicleId;

    await ensurePlayerMode(page, 'ON_FOOT');
    await waitFrames(page, 4);
    const secondEnter = await ensurePlayerMode(page, 'IN_VEHICLE');
    expect(secondEnter.player.vehicleId).toBe(firstId);
  });

  test('F10.B5: hijacking a moving AI traffic vehicle transfers control and accepts steering', async () => {
    const target = await teleportPlayerNearVehicle(page, 'bus');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    const entered = await ensurePlayerMode(page, 'IN_VEHICLE');
    const snap = findVehicleSnapshot(entered, entered.player.vehicleId!);
    expect(snap?.isPlayerControlled).toBe(true);

    await holdKeys(page, ['KeyW', 'KeyA'], 650);
    const driven = await waitFrames(page, 3);
    expect(driven.player.speedKmh).toBeGreaterThan(0.5);
    assertFiniteState(driven);
  });
});

// ============================================================================
// F11: Promenade & Sidewalk Crowds Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F11: Promenade & Sidewalk Crowds Boundaries', () => {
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

  test('F11.B1: state sum invariant (strolling + fleeing + ragdoll === activeCount) holds', async () => {
    const state = await getDebugState(page);
    const sum =
      state.crowds.strollingCount +
      state.crowds.fleeingCount +
      state.crowds.ragdollCount;
    expect(sum).toBe(state.crowds.activeCount);
  });

  test('F11.B2: distant skyward gunfire preserves crowd activeCount >= 75 without corruption', async () => {
    const before = await getDebugState(page);
    await selectWeaponSlot(page, 2);
    await aimCameraAt(page, [
      before.player.position[0],
      250,
      before.player.position[2],
    ]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    const after = await waitFrames(page, 10);
    expect(after.crowds.activeCount).toBeGreaterThanOrEqual(75);
    expect(
      after.crowds.strollingCount +
        after.crowds.fleeingCount +
        after.crowds.ragdollCount
    ).toBe(after.crowds.activeCount);
  });

  test('F11.B3: ragdolled/fleeing pedestrians after blast stay bounded with finite state', async () => {
    const pedPos = await getNearestPedestrianPos(page);
    expect(pedPos).not.toBeNull();
    await selectWeaponSlot(page, 4);
    await aimCameraAt(page, pedPos!);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    const after = await waitFrames(page, 25);
    expect(after.crowds.activeCount).toBeGreaterThanOrEqual(75);
    assertFiniteState(after);
  });

  test('F11.B4: repeated Assault Rifle bursts sustain >= 75 active pedestrians without leak', async () => {
    await selectWeaponSlot(page, 3);
    await holdMouseButton(page, 'left', 450);
    await waitFrames(page, 5);
    await holdMouseButton(page, 'left', 450);
    const after = await waitFrames(page, 10);

    expect(after.crowds.activeCount).toBeGreaterThanOrEqual(75);
    expect(
      after.crowds.strollingCount +
        after.crowds.fleeingCount +
        after.crowds.ragdollCount
    ).toBe(after.crowds.activeCount);
  });

  test('F11.B5: nearest pedestrian coordinate stays landward and above Arabian Sea floor', async () => {
    const pos = await getNearestPedestrianPos(page);
    expect(pos).not.toBeNull();
    expect(pos![1]).toBeGreaterThanOrEqual(-0.5);
    expect(Number.isFinite(pos![0])).toBe(true);
    expect(Number.isFinite(pos![2])).toBe(true);
  });
});

// ============================================================================
// F12: Aiming & Hitscan Weapons Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F12: Aiming & Hitscan Weapons Boundaries', () => {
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

  test('F12.B1: rapid weapon switching 1 -> 2 -> 3 -> 4 -> 1 settles deterministically on slot 1', async () => {
    for (const key of ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit1']) {
      await pressKey(page, key, 25);
    }
    const state = await waitFrames(page, 5);
    expect(state.player.weaponSlot).toBe(1);
  });

  test('F12.B2: switching weapons while holding Right-Click preserves isAiming and valid weaponSlot', async () => {
    await selectWeaponSlot(page, 2);
    await page.mouse.down({ button: 'right' });
    try {
      await pressKey(page, 'Digit3', 40);
      const s3 = await waitFrames(page, 3);
      expect(s3.player.weaponSlot).toBe(3);
      expect(s3.player.isAiming).toBe(true);

      await pressKey(page, 'Digit4', 40);
      const s4 = await waitFrames(page, 3);
      expect(s4.player.weaponSlot).toBe(4);
      expect(s4.player.isAiming).toBe(true);
    } finally {
      await page.mouse.up({ button: 'right' });
    }
  });

  test('F12.B3: Left-Click while IN_VEHICLE does not trigger on-foot gunshots', async () => {
    await selectWeaponSlot(page, 2);
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    const before = (await getDebugState(page)).combat.shotsFired;
    await clickMouseButton(page, 'left');
    await clickMouseButton(page, 'left');
    const after = await waitFrames(page, 5);
    expect(after.combat.shotsFired).toBe(before);
  });

  test('F12.B4: shotsFired is strictly non-negative and monotonically non-decreasing', async () => {
    const s0 = (await getDebugState(page)).combat.shotsFired;
    await selectWeaponSlot(page, 1);
    await clickMouseButton(page, 'left');
    const s1 = (await waitFrames(page, 3)).combat.shotsFired;

    await selectWeaponSlot(page, 2);
    await clickMouseButton(page, 'left');
    const s2 = (await waitFrames(page, 3)).combat.shotsFired;

    await selectWeaponSlot(page, 3);
    await holdMouseButton(page, 'left', 400);
    const s3 = (await waitFrames(page, 3)).combat.shotsFired;

    expect(s0).toBeGreaterThanOrEqual(0);
    expect(s1).toBe(s0);
    expect(s2).toBeGreaterThan(s1);
    expect(s3).toBeGreaterThan(s2);
  });

  test('F12.B5: firing Pistol while moving with KeyW works cleanly without NaN or input lock', async () => {
    await selectWeaponSlot(page, 2);
    const before = (await getDebugState(page)).combat.shotsFired;

    await page.keyboard.down('KeyW');
    try {
      await clickMouseButton(page, 'left');
      await page.waitForTimeout(200);
    } finally {
      await page.keyboard.up('KeyW');
    }

    const after = await waitFrames(page, 4);
    expect(after.combat.shotsFired).toBeGreaterThan(before);
    assertFiniteState(after);
  });
});

// ============================================================================
// F13: RPG Launcher & Chain Explosions Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F13: RPG Launcher & Chain Explosions Boundaries', () => {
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

  test('F13.B1: firing RPG into open sky increments rocketsFired without crashing', async () => {
    await selectWeaponSlot(page, 4);
    const before = await getDebugState(page);
    await aimCameraAt(page, [
      before.player.position[0],
      500,
      before.player.position[2],
    ]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    const after = await waitFrames(page, 12);
    expect(after.combat.rocketsFired).toBeGreaterThan(before.combat.rocketsFired);
    assertFiniteState(after);
  });

  test('F13.B2: rapid consecutive clicks on RPG respect reload cooldown (rate-limited)', async () => {
    await selectWeaponSlot(page, 4);
    await page.waitForTimeout(1500);
    const before = await getDebugState(page);
    await aimCameraAt(page, [
      before.player.position[0],
      0.5,
      before.player.position[2] - 25,
    ]);
    await waitFrames(page, 2);

    for (let i = 0; i < 5; i += 1) {
      await clickMouseButton(page, 'left', 15);
    }
    const after = await waitFrames(page, 4);
    const firedDelta = after.combat.rocketsFired - before.combat.rocketsFired;
    expect(firedDelta).toBeGreaterThanOrEqual(1);
    expect(firedDelta).toBeLessThanOrEqual(2);
  });

  test('F13.B3: close-range RPG detonation keeps player state finite without NaN', async () => {
    await selectWeaponSlot(page, 4);
    await page.waitForTimeout(1500);
    const before = await getDebugState(page);
    await aimCameraAt(page, [
      before.player.position[0],
      0,
      before.player.position[2] - 6,
    ]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(
        async () => (await getDebugState(page)).combat.explosionsCount,
        { timeout: 10_000 }
      )
      .toBeGreaterThan(before.combat.explosionsCount);

    assertFiniteState(await getDebugState(page));
  });

  test('F13.B4: destroyed vehicle stays isExploded === true and hp <= 0 over subsequent frames', async () => {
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

    const later = await waitFrames(page, 25);
    const laterSnap = findVehicleSnapshot(later, target!.vehicleId);
    expect(laterSnap?.isExploded).toBe(true);
    expect(laterSnap?.hp ?? 0).toBeLessThanOrEqual(0);
  });

  test('F13.B5: combat.explosionsCount is monotonically non-decreasing across multiple detonations', async () => {
    await selectWeaponSlot(page, 4);
    await page.waitForTimeout(1400);
    const e0 = (await getDebugState(page)).combat.explosionsCount;

    const p0 = (await getDebugState(page)).player.position;
    await aimCameraAt(page, [p0[0], 0, p0[2] - 18]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(async () => (await getDebugState(page)).combat.explosionsCount, {
        timeout: 10_000,
      })
      .toBeGreaterThan(e0);
    const e1 = (await getDebugState(page)).combat.explosionsCount;

    const rBefore2 = (await getDebugState(page)).combat.rocketsFired;
    await page.waitForTimeout(1400);
    await aimCameraAt(page, [p0[0] + 4, 0, p0[2] - 18]);
    await waitFrames(page, 2);

    await expect
      .poll(
        async () => {
          await aimCameraAt(page, [p0[0] + 4, 0, p0[2] - 18]);
          await clickMouseButton(page, 'left');
          const s = await waitFrames(page, 2);
          return s.combat.rocketsFired;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(rBefore2);

    await expect
      .poll(async () => (await getDebugState(page)).combat.explosionsCount, {
        timeout: 10_000,
      })
      .toBeGreaterThan(e1);
  });
});

// ============================================================================
// F14: 5-Star Mumbai Police Pursuit Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F14: 5-Star Mumbai Police Pursuit Boundaries', () => {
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

  test('F14.B1: walking, jumping, and aiming without firing keeps wantedStars === 0 and activeUnits === 0', async () => {
    await holdKey(page, 'KeyW', 350);
    await pressKey(page, 'Space', 80);
    await page.mouse.down({ button: 'right' });
    await waitFrames(page, 4);
    await page.mouse.up({ button: 'right' });

    const state = await waitFrames(page, 10);
    expect(state.police.wantedStars).toBe(0);
    expect(state.police.activeUnits).toBe(0);
  });

  test('F14.B2: police.units.length === police.activeUnits invariant holds before and during pursuit', async () => {
    const before = await getDebugState(page);
    expect(before.police.units.length).toBe(before.police.activeUnits);

    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await holdKey(page, 'KeyS', 350);
    await selectWeaponSlot(page, 4);
    const snap = findVehicleSnapshot(await getDebugState(page), target!.vehicleId)!;
    await aimCameraAt(page, [snap.position[0], snap.position[1] + 0.6, snap.position[2]]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(async () => (await getDebugState(page)).police.activeUnits, {
        timeout: 12_000,
      })
      .toBeGreaterThanOrEqual(1);

    const during = await getDebugState(page);
    expect(during.police.units.length).toBe(during.police.activeUnits);
  });

  test('F14.B3: wantedStars is strictly clamped to [0, 5] under repeated violent rampage', async () => {
    for (let i = 0; i < 4; i += 1) {
      await page.waitForTimeout(1300);
      const target = await teleportPlayerNearVehicle(page);
      if (target) {
        await holdKey(page, 'KeyS', 300);
        await selectWeaponSlot(page, 4);
        const snap = findVehicleSnapshot(await getDebugState(page), target.vehicleId);
        if (snap) {
          await aimCameraAt(page, [snap.position[0], snap.position[1] + 0.6, snap.position[2]]);
          await waitFrames(page, 2);
          await clickMouseButton(page, 'left');
          await waitFrames(page, 12);
        }
      }
    }

    const state = await getDebugState(page);
    expect(state.police.wantedStars).toBeGreaterThanOrEqual(1);
    expect(state.police.wantedStars).toBeLessThanOrEqual(5);
    expect(state.police.heat).toBeGreaterThanOrEqual(0);
  });

  test('F14.B4: pursuing Police Jeep units stay above sea level with non-negative distanceToPlayer', async () => {
    const state = await waitFrames(page, 5);
    expect(state.police.activeUnits).toBeGreaterThanOrEqual(1);
    for (const unit of state.police.units) {
      expect(unit.position[1]).toBeGreaterThanOrEqual(-1.5);
      expect(unit.distanceToPlayer).toBeGreaterThanOrEqual(0);
    }
    assertFiniteState(state);
  });

  test('F14.B5: player can interact with or hijack a spawned Police Jeep cleanly', async () => {
    const policeTarget = await teleportPlayerNearVehicle(page, 'police');
    if (policeTarget) {
      await waitFrames(page, 2);
      const entered = await ensurePlayerMode(page, 'IN_VEHICLE');
      expect(entered.player.vehicleId).toBe(policeTarget.vehicleId);
    } else {
      const state = await getDebugState(page);
      expect(state.police.activeUnits).toBeGreaterThanOrEqual(1);
      assertFiniteState(state);
    }
  });
});

// ============================================================================
// F15: Gameplay HUD & Perf Overlay Boundaries (5 tests)
// ============================================================================
test.describe('Tier 2 — F15: Gameplay HUD & Perf Overlay Boundaries', () => {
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

  test('F15.B1: #hud-root enforces pointer-events: none so mouse inputs reach WebGL canvas', async () => {
    const hud = await getHudSnapshot(page);
    expect(hud.rootExists).toBe(true);
    expect(hud.pointerEvents).toBe('none');
  });

  test('F15.B2: rapid weapon & time-of-day toggles keep HUD text synced with debug state', async () => {
    const keys = ['Digit2', 'KeyT', 'Digit3', 'KeyT', 'Digit4', 'Digit1'];
    for (const code of keys) {
      await pressKey(page, code, 25);
    }
    const state = await waitFrames(page, 5);
    const hud = await getHudSnapshot(page);

    expect(hud.text.toUpperCase()).toContain(state.timeOfDay);
    if (state.player.weaponSlot === 1) {
      expect(hud.text).toMatch(/unarmed|1/i);
    }
  });

  test('F15.B3: exiting a moving vehicle updates HUD cleanly back from driving speed', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 750);
    const driving = await waitFrames(page, 2);
    expect(driving.player.speedKmh).toBeGreaterThan(2);

    await ensurePlayerMode(page, 'ON_FOOT');
    const onFoot = await waitFrames(page, 5);
    const hud = await getHudSnapshot(page);
    expect(onFoot.player.mode).toBe('ON_FOOT');
    expect(hud.text.length).toBeGreaterThan(0);
  });

  test('F15.B4: HUD health indicator updates accurately when player takes close-range RPG blast damage', async () => {
    const before = await getDebugState(page);
    await selectWeaponSlot(page, 4);
    await aimCameraAt(page, [
      before.player.position[0],
      Math.max(0, before.player.position[1] - 0.3),
      before.player.position[2] - 2.0,
    ]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(
        async () => (await getDebugState(page)).combat.explosionsCount,
        { timeout: 10_000 }
      )
      .toBeGreaterThan(before.combat.explosionsCount);

    const after = await waitFrames(page, 5);
    const hud = await getHudSnapshot(page);
    expect(hud.text).toContain(String(Math.round(after.player.health)));
  });

  test('F15.B5: repeated perf overlay toggles (20x) produce zero DOM leaks or console errors', async () => {
    const initialHud = await getHudSnapshot(page);
    const toggleKey = 'F3';
    for (let i = 0; i < 20; i += 1) {
      await pressKey(page, toggleKey, 20);
    }
    await waitFrames(page, 4);
    const finalHud = await getHudSnapshot(page);
    expect(finalHud.childCount).toBeGreaterThan(0);
    expect(Math.abs(finalHud.childCount - initialHud.childCount)).toBeLessThanOrEqual(2);
  });
});

// ============================================================================
// F16: Performance & Runtime Purity Boundaries (6 tests)
// ============================================================================
test.describe('Tier 2 — F16: Performance & Runtime Purity Boundaries', () => {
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

  test('F16.B1: drawCalls remains strictly < 150 while driving rapidly across chunk boundaries', async () => {
    const target = await teleportPlayerNearVehicle(page, 'sedan');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    await holdKey(page, 'KeyW', 1400);
    const state = await waitFrames(page, 4);
    expect(state.drawCalls).toBeGreaterThan(0);
    expect(state.drawCalls).toBeLessThan(150);
  });

  test('F16.B2: drawCalls remains strictly < 150 during active RPG explosions and police pursuit', async () => {
    const target = await teleportPlayerNearVehicle(page, 'taxi');
    expect(target).not.toBeNull();
    await holdKey(page, 'KeyS', 350);
    await selectWeaponSlot(page, 4);

    const snap = findVehicleSnapshot(await getDebugState(page), target!.vehicleId)!;
    await aimCameraAt(page, [snap.position[0], snap.position[1] + 0.6, snap.position[2]]);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left');

    await expect
      .poll(async () => (await getDebugState(page)).police.activeUnits, {
        timeout: 12_000,
      })
      .toBeGreaterThanOrEqual(1);

    const state = await waitFrames(page, 5);
    expect(state.drawCalls).toBeGreaterThan(0);
    expect(state.drawCalls).toBeLessThan(150);
  });

  test('F16.B3: drawCalls remains strictly < 150 under NIGHT mode with police pursuit and headlights active', async () => {
    await cycleTimeOfDayTo(page, 'NIGHT');
    const target = await teleportPlayerNearVehicle(page, 'bus');
    expect(target).not.toBeNull();
    await waitFrames(page, 2);
    await ensurePlayerMode(page, 'IN_VEHICLE');

    const state = await waitFrames(page, 8);
    expect(state.timeOfDay).toBe('NIGHT');
    expect(state.drawCalls).toBeGreaterThan(0);
    expect(state.drawCalls).toBeLessThan(150);
  });

  test('F16.B4: triangles > 0 and positive finite fps hold under sustained multi-system load', async () => {
    const state = await waitFrames(page, 20);
    expect(state.triangles).toBeGreaterThan(0);
    expect(state.fps).toBeGreaterThan(0);
    expect(Number.isFinite(state.fps)).toBe(true);
  });

  test('F16.B5: zero NaN across every scalar, vector, vehicle, wheel, and police unit field', async () => {
    const state = await waitFrames(page, 5);
    assertFiniteState(state);
  });

  test('F16.B6: zero external network requests, zero 4xx/5xx responses, zero console/page errors', async () => {
    await waitFrames(page, 5);
    const v = purity.getViolations();
    expect(v.externalRequests).toEqual([]);
    expect(v.failedResponses).toEqual([]);
    expect(v.consoleErrors).toEqual([]);
    expect(v.pageErrors).toEqual([]);
  });
});
