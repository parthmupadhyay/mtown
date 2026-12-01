import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type {
  MTownDebugState,
  SeawallData,
  SeawallPoint,
  Vec3Tuple,
  VehicleArchetype,
} from '../../src/core/types';
import {
  aimCameraAt,
  assertFiniteState,
  attachPurityGuards,
  bootMTown,
  clearTestObstacles,
  clickMouseButton,
  cycleTimeOfDayTo,
  distanceXZ,
  ensurePlayerMode,
  findVehicleSnapshot,
  focusGameCanvas,
  getDebugState,
  getNearestPedestrianPos,
  getNearestTrafficVehicleId,
  holdKey,
  holdKeys,
  placeObstacleAheadOfVehicle,
  pressKey,
  selectWeaponSlot,
  teleportPlayerNearVehicle,
  waitFrames,
} from './helpers/mtown-harness';
import type { PurityGuardHandle } from './helpers/mtown-harness';

function loadSeawallPoints(): SeawallPoint[] {
  const seawallPath = path.resolve(
    process.cwd(),
    'public/map-chunks/seawall.json'
  );
  const raw = fs.readFileSync(seawallPath, 'utf8');
  const data = JSON.parse(raw) as SeawallData;
  return data.points;
}

function getMarineDriveCorridorPoints(
  direction: 'north' | 'south',
  startZ: number
): Array<[number, number]> {
  const pts = loadSeawallPoints().filter(
    (p) => p.nx > 0.7 && p.z >= -1050 && p.z <= 1250
  );
  const offsetPts: Array<[number, number]> = pts.map((p) => [
    p.x + p.nx * 32,
    p.z + p.nz * 32,
  ]);
  if (direction === 'north') {
    return offsetPts
      .filter((p) => p[1] < startZ - 15)
      .sort((a, b) => b[1] - a[1]);
  }
  return offsetPts
    .filter((p) => p[1] > startZ + 15)
    .sort((a, b) => a[1] - b[1]);
}

function findNearestSeawallPoint(pos: Vec3Tuple): SeawallPoint {
  const pts = loadSeawallPoints();
  let best = pts[0];
  let bestD2 = Infinity;
  for (const p of pts) {
    const dx = p.x - pos[0];
    const dz = p.z - pos[2];
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = p;
    }
  }
  return best;
}

async function releaseDrivingKeys(page: Page): Promise<void> {
  for (const code of [
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ShiftLeft',
    'Space',
  ]) {
    await page.keyboard.up(code).catch(() => {});
  }
}

async function driveStepToward(
  page: Page,
  targetXZ: readonly [number, number],
  durationMs: number,
  stuckCounter: { count: number }
): Promise<MTownDebugState> {
  const state = await getDebugState(page);
  const [px, , pz] = state.player.position;
  const [vx, , vz] = state.player.velocity;
  const speedHoriz = Math.hypot(vx, vz);

  if (state.player.speedKmh < 1.8) {
    stuckCounter.count += 1;
  } else {
    stuckCounter.count = 0;
  }

  if (stuckCounter.count >= 4) {
    stuckCounter.count = 0;
    await holdKeys(page, ['KeyS', 'KeyA'], 550);
    return getDebugState(page);
  }

  if (speedHoriz < 1.2) {
    await holdKey(page, 'KeyW', Math.min(durationMs, 350));
    return getDebugState(page);
  }

  const fx = vx / speedHoriz;
  const fz = vz / speedHoriz;
  const dx = targetXZ[0] - px;
  const dz = targetXZ[1] - pz;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-3) {
    return state;
  }

  const tx = dx / dist;
  const tz = dz / dist;
  const dot = fx * tx + fz * tz;
  const cross = fz * tx - fx * tz;

  if (dot < -0.55 && state.player.speedKmh < 25) {
    await holdKeys(page, ['KeyS', cross >= 0 ? 'KeyD' : 'KeyA'], 450);
    return getDebugState(page);
  }

  const keys: string[] = ['KeyW'];
  if (cross > 0.12) {
    keys.push('KeyA');
  } else if (cross < -0.12) {
    keys.push('KeyD');
  }
  await holdKeys(page, keys, durationMs);
  return getDebugState(page);
}

async function hijackArchetype(
  page: Page,
  archetype?: VehicleArchetype
): Promise<{ vehicleId: string; state: MTownDebugState }> {
  const near = await teleportPlayerNearVehicle(page, archetype);
  expect(near, `Expected vehicle for ${archetype ?? 'any'}`).not.toBeNull();
  if (!near) {
    throw new Error(`No vehicle found for ${archetype ?? 'any'}`);
  }
  await pressKey(page, 'KeyE');
  const entered = await waitFrames(page, 4);
  expect(entered.player.mode).toBe('IN_VEHICLE');
  expect(entered.player.vehicleId).toBeTruthy();
  return {
    vehicleId: entered.player.vehicleId ?? near.vehicleId,
    state: entered,
  };
}

async function resetSuiteState(
  page: Page,
  purity: PurityGuardHandle
): Promise<void> {
  await clearTestObstacles(page);
  await page.mouse.up({ button: 'left' }).catch(() => {});
  await page.mouse.up({ button: 'right' }).catch(() => {});
  await releaseDrivingKeys(page);
  const current = await getDebugState(page);
  if (current.player.mode !== 'ON_FOOT') {
    await ensurePlayerMode(page, 'ON_FOOT');
  }
  if (current.player.weaponSlot !== 1) {
    await selectWeaponSlot(page, 1);
  }
  if (current.timeOfDay !== 'DAY') {
    await cycleTimeOfDayTo(page, 'DAY');
  }
  await waitFrames(page, 2);
  purity.assertClean();
  purity.reset();
}

// ============================================================================
// T5-01: Isolated Page — AssetLoader Corrupt GLB/HTML Rejection & Multi-KeyT
// ============================================================================
test('T5-01: AssetLoader rejects corrupt/HTML GLB overrides cleanly and intra-frame 4x KeyT wraps to SUNSET', async ({
  page,
}) => {
  const purity = attachPurityGuards(page);

  await page.route('**/models/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/models/manifest.json')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          models: ['taxi.glb', 'human.glb', 'sedan.glb'],
        }),
      });
      return;
    }
    if (url.endsWith('/models/taxi.glb')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/octet-stream',
        body: Buffer.from([
          0xef, 0xbe, 0xad, 0xde, 0x02, 0x00, 0x00, 0x00,
          0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        ]),
      });
      return;
    }
    if (url.endsWith('/models/human.glb')) {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><body>not a glb</body></html>',
      });
      return;
    }
    if (url.endsWith('/models/sedan.glb')) {
      // Valid 'glTF' magic (0x46546c67 LE) with corrupt truncated header length
      await route.fulfill({
        status: 200,
        contentType: 'application/octet-stream',
        body: Buffer.from([
          0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00,
          0xff, 0xff, 0xff, 0x7f, 0x4a, 0x53, 0x4f, 0x4e,
        ]),
      });
      return;
    }
    await route.continue();
  });

  const booted = await bootMTown(page, { minFrames: 8 });
  expect(booted.timeOfDay).toBe('DAY');
  expect(booted.assets.loadedGlb).toEqual([]);
  expect(booted.assets.proceduralFallbacks).toEqual(
    expect.arrayContaining(['taxi', 'human', 'sedan'])
  );

  const taxi = booted.traffic.vehicles.find((v) => v.archetype === 'taxi');
  const sedan = booted.traffic.vehicles.find((v) => v.archetype === 'sedan');
  expect(taxi?.wheelCount).toBe(4);
  expect(taxi?.wheelWorldPositions.length).toBe(4);
  expect(sedan?.wheelCount).toBe(4);
  expect(sedan?.wheelWorldPositions.length).toBe(4);

  // Dispatch 4 synchronous KeyT press/release pairs inside a single rAF callback
  await page.evaluate(() => {
    window.requestAnimationFrame(() => {
      for (let i = 0; i < 4; i += 1) {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'KeyT', repeat: false })
        );
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyT' }));
      }
    });
  });

  await expect
    .poll(async () => (await getDebugState(page)).timeOfDay, {
      timeout: 10_000,
    })
    .toBe('SUNSET');

  const finalState = await waitFrames(page, 2);
  assertFiniteState(finalState);
  purity.assertClean();
  purity.detach();
});

// ============================================================================
// Suite A: HUD Interactive Perf/Prompts/Speedometer, CameraRig & Weapon Edges
// ============================================================================
test.describe('Tier 5 — Suite A: HUD, Input, CameraRig & Weapon Edge Cases', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page, { minFrames: 10 });
  });

  test.afterEach(async () => {
    await resetSuiteState(page, purity);
  });

  test.afterAll(async () => {
    purity.detach();
    await page.close();
  });

  test('T5-02: HUD perf button, [E] prompts, speedometer clear, & CameraRig drag/scroll/OTS/occlusion', async () => {
    const perfBtn = page.locator('.mt-perf-btn');
    const perfReadout = page.locator('.mt-perf-readout');

    await expect(perfReadout).toHaveClass(/is-hidden/);
    await perfBtn.click();
    await waitFrames(page, 2);
    await expect(perfReadout).not.toHaveClass(/is-hidden/);
    await expect(perfReadout).toHaveText(/FPS:\s*\d+\s*\|\s*Draw Calls:\s*\d+/);
    await perfBtn.click();
    await waitFrames(page, 2);
    await expect(perfReadout).toHaveClass(/is-hidden/);

    // Scroll zoom clamping & non-locked mouse-drag orbit while ON_FOOT (Slot 1 unarmed)
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, -1200);
    await waitFrames(page, 2);
    await page.mouse.wheel(0, 1800);
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(740, 340, { steps: 5 });
    await page.mouse.up({ button: 'left' });
    const afterOrbit = await waitFrames(page, 4);
    assertFiniteState(afterOrbit);

    // aimLockTarget dynamic OTS convergence inside 0.6s window
    const pedPos = await getNearestPedestrianPos(page);
    expect(pedPos).not.toBeNull();
    if (pedPos) {
      await aimCameraAt(page, pedPos);
    }
    await page.mouse.move(640, 360);
    await page.mouse.down({ button: 'right' });
    const aimingState = await waitFrames(page, 12);
    expect(aimingState.player.isAiming).toBe(true);
    assertFiniteState(aimingState);
    await page.mouse.up({ button: 'right' });
    await waitFrames(page, 3);

    // [E] Enter / Exit prompts, manual orbit -> chase yaw resume (>1.2s), & speedometer clear
    await teleportPlayerNearVehicle(page, 'taxi');
    const promptLoc = page.locator('.mt-prompt');
    await expect
      .poll(async () => ((await promptLoc.textContent()) ?? '').trim())
      .toMatch(/\[E\] Enter/i);

    await pressKey(page, 'KeyE');
    await expect
      .poll(async () => ((await promptLoc.textContent()) ?? '').trim())
      .toMatch(/\[E\] Exit Vehicle/i);

    // Trigger manual orbit in vehicle then drive >1.2s so chase yaw resumes cleanly
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(720, 360, { steps: 4 });
    await page.mouse.up({ button: 'left' });
    await holdKey(page, 'KeyW', 1400);
    const driving = await waitFrames(page, 4);
    expect(driving.player.speedKmh).toBeGreaterThan(1);
    await expect(page.locator('.mt-speed-box')).toHaveText(/\d+\s*KM\/H/);

    await pressKey(page, 'KeyE');
    await expect
      .poll(async () => (await getDebugState(page)).player.mode)
      .toBe('ON_FOOT');
    await waitFrames(page, 2);
    await expect(page.locator('.mt-speed-box')).toHaveClass(/is-hidden/);
    await expect(page.locator('.mt-speed-box')).toHaveText('');

    // Camera occlusion against inland building wall
    await aimCameraAt(page, [105, 1.5, -249]);
    await holdKeys(page, ['ShiftLeft', 'KeyW'], 1400);
    await aimCameraAt(page, [-50, 1.5, -249]);
    await page.mouse.down({ button: 'right' });
    const occluded = await waitFrames(page, 6);
    await page.mouse.up({ button: 'right' });
    assertFiniteState(occluded);
  });

  test('T5-03: RPG sea-surface detonation, IN_VEHICLE weapon block + ON_FOOT re-enable, & point-blank barrel safety', async () => {
    // 1. Move near seawall and fire RPG onto Arabian Sea surface (y <= -1.5m)
    const start = await getDebugState(page);
    const sw = findNearestSeawallPoint(start.player.position);
    await aimCameraAt(page, [sw.x - sw.nx * 25, 0, sw.z - sw.nz * 25]);
    await holdKeys(page, ['ShiftLeft', 'KeyW'], 2200);

    await selectWeaponSlot(page, 4);
    const beforeSeaShot = await getDebugState(page);
    const seaTarget: Vec3Tuple = [
      sw.x - sw.nx * 75,
      -1.5,
      sw.z - sw.nz * 75,
    ];
    await aimCameraAt(page, seaTarget);
    await pressKey(page, 'Space', 80);
    await waitFrames(page, 3);
    await clickMouseButton(page, 'left', 80);

    await expect
      .poll(async () => (await getDebugState(page)).combat.explosionsCount, {
        timeout: 15_000,
      })
      .toBeGreaterThan(beforeSeaShot.combat.explosionsCount);

    // 2. IN_VEHICLE weapon block -> ON_FOOT immediate re-enable
    await page.waitForTimeout(1400);
    await hijackArchetype(page, 'taxi');
    await selectWeaponSlot(page, 2);
    const shotsInCarBefore = (await getDebugState(page)).combat.shotsFired;
    await clickMouseButton(page, 'left', 80);
    await waitFrames(page, 4);
    await clickMouseButton(page, 'left', 80);
    await waitFrames(page, 4);
    const shotsInCarAfter = (await getDebugState(page)).combat.shotsFired;
    expect(shotsInCarAfter).toBe(shotsInCarBefore);

    await ensurePlayerMode(page, 'ON_FOOT');
    await clickMouseButton(page, 'left', 80);
    await expect
      .poll(async () => (await getDebugState(page)).combat.shotsFired)
      .toBeGreaterThan(shotsInCarAfter);

    // 3. Point-blank RPG barrel detonation (forwardDot <= 0.35)
    await page.waitForTimeout(1400);
    const nearTaxi = await teleportPlayerNearVehicle(page, 'taxi');
    expect(nearTaxi).not.toBeNull();
    const prePointBlank = await waitFrames(page, 2);
    const taxiSnap = nearTaxi
      ? findVehicleSnapshot(prePointBlank, nearTaxi.vehicleId)
      : undefined;
    if (taxiSnap) {
      await aimCameraAt(page, [
        taxiSnap.position[0],
        taxiSnap.position[1] + 0.35,
        taxiSnap.position[2],
      ]);
    }
    await selectWeaponSlot(page, 4);
    await clickMouseButton(page, 'left', 80);

    await expect
      .poll(async () => (await getDebugState(page)).combat.explosionsCount, {
        timeout: 10_000,
      })
      .toBeGreaterThan(prePointBlank.combat.explosionsCount);

    const postPointBlank = await waitFrames(page, 3);
    expect(postPointBlank.player.health).toBeGreaterThanOrEqual(10);
    assertFiniteState(postPointBlank);
  });
});

// ============================================================================
// Suite B: Vehicle Damage, Chains, Traffic Timers, Sea Rescue & Chunks
// ============================================================================
test.describe('Tier 5 — Suite B: Vehicle Chains, Traffic Timers, Sea Rescue & Chunk Round-Trip', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page, { minFrames: 10 });
  });

  test.afterEach(async () => {
    await resetSuiteState(page, purity);
  });

  test.afterAll(async () => {
    purity.detach();
    await page.close();
  });

  test('T5-04: Smoking HP threshold, 180ms cascading chain explosion, & applyCharredDirectTint isolation', async () => {
    test.setTimeout(90_000);

    // 1. Damage t1 into smoking threshold (0 < hp <= 0.45 * maxHp)
    const t1 = await teleportPlayerNearVehicle(page, 'taxi');
    expect(t1).not.toBeNull();
    if (!t1) throw new Error('Expected taxi t1');

    await placeObstacleAheadOfVehicle(page, t1.vehicleId, 4);
    await waitFrames(page, 6);
    await selectWeaponSlot(page, 2);
    await page.mouse.move(640, 360);
    await page.mouse.down({ button: 'right' });

    for (let shot = 0; shot < 7; shot += 1) {
      const s = await waitFrames(page, 2);
      const snap = findVehicleSnapshot(s, t1.vehicleId);
      if (snap && snap.hp > 0 && snap.hp <= snap.maxHp * 0.45) {
        break;
      }
      if (snap) {
        await aimCameraAt(page, [
          snap.position[0],
          snap.position[1] + 0.55,
          snap.position[2],
        ]);
      }
      await clickMouseButton(page, 'left', 70);
      await page.waitForTimeout(320);
    }
    await page.mouse.up({ button: 'right' });

    const smokingState = await waitFrames(page, 3);
    const snap1 = findVehicleSnapshot(smokingState, t1.vehicleId);
    expect(snap1).toBeDefined();
    expect(snap1!.hp).toBeGreaterThan(0);
    expect(snap1!.hp).toBeLessThanOrEqual(snap1!.maxHp * 0.45);
    expect(snap1!.isExploded).toBe(false);

    // 2. Step back to RPG standoff distance and equip Slot 4 before polling for nearby target
    await holdKey(page, 'KeyS', 550);
    await selectWeaponSlot(page, 4);

    // Wait for pursuing police jeep or nearby slow traffic within 9.5m of t1 for chain explosion
    // (deterministically park a neighbor behind t1 so this doesn't depend on random traffic)
    await page.evaluate(
      (id) => window.__MTOWN_DEBUG__?.placeNeighborBehindVehicle(id) ?? null,
      t1.vehicleId
    );
    await waitFrames(page, 4);
    let neighborId: string | null = null;
    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          const s1 = findVehicleSnapshot(s, t1.vehicleId);
          if (!s1) return false;
          const nearby =
            s.traffic.vehicles.find(
              (v) =>
                v.id !== t1.vehicleId &&
                !v.isExploded &&
                (v.id.startsWith('police_') || Math.abs(v.speed) < 3.5) &&
                distanceXZ(v.position, s1.position) < 9.5
            ) ??
            s.traffic.vehicles.find(
              (v) =>
                v.id !== t1.vehicleId &&
                !v.isExploded &&
                distanceXZ(v.position, s1.position) < 8.5
            );
          if (nearby) {
            neighborId = nearby.id;
            return true;
          }
          return false;
        },
        { timeout: 25_000, intervals: [250] }
      )
      .toBe(true);

    expect(neighborId).not.toBeNull();
    const preChain = await waitFrames(page, 3);
    const s1Target = findVehicleSnapshot(preChain, t1.vehicleId);
    expect(s1Target).toBeDefined();
    await aimCameraAt(page, [
      s1Target!.position[0],
      s1Target!.position[1] + 0.35,
      s1Target!.position[2],
    ]);
    const expBefore = preChain.combat.explosionsCount;
    await clickMouseButton(page, 'left', 80);

    await expect
      .poll(
        async () => (await getDebugState(page)).combat.explosionsCount,
        { timeout: 15_000 }
      )
      .toBeGreaterThanOrEqual(expBefore + 2);

    const postChain = await waitFrames(page, 4);
    const postT1 = findVehicleSnapshot(postChain, t1.vehicleId);
    const postNeighbor = neighborId
      ? findVehicleSnapshot(postChain, neighborId)
      : undefined;
    expect(postT1?.isExploded).toBe(true);
    if (postNeighbor) {
      expect(postNeighbor.hp < postNeighbor.maxHp || postNeighbor.isExploded).toBe(
        true
      );
    }
    await clearTestObstacles(page);

    // 3. Explode player-controlled vehicle t3 (applyCharredDirectTint) & verify t4 isolation
    const t3 = await teleportPlayerNearVehicle(page, 'taxi');
    expect(t3).not.toBeNull();
    if (!t3) throw new Error('Expected taxi t3');

    await placeObstacleAheadOfVehicle(page, t3.vehicleId, 4);
    await waitFrames(page, 6);

    await selectWeaponSlot(page, 2);
    await page.mouse.down({ button: 'right' });
    for (let shot = 0; shot < 4; shot += 1) {
      const s = await waitFrames(page, 2);
      const snap = findVehicleSnapshot(s, t3.vehicleId);
      if (snap && snap.hp > 0 && snap.hp <= 20) {
        break;
      }
      if (snap) {
        await aimCameraAt(page, [
          snap.position[0],
          snap.position[1] + 0.55,
          snap.position[2],
        ]);
      }
      await clickMouseButton(page, 'left', 70);
      await page.waitForTimeout(320);
    }
    await page.mouse.up({ button: 'right' });

    await pressKey(page, 'KeyE');
    const enteredT3 = await waitFrames(page, 4);
    expect(enteredT3.player.mode).toBe('IN_VEHICLE');
    expect(enteredT3.player.vehicleId).toBe(t3.vehicleId);
    await clearTestObstacles(page);

    // Crash t3 into placed obstacle while isPlayerControlled === true
    await placeObstacleAheadOfVehicle(page, t3.vehicleId, 15);
    await page.waitForTimeout(850);
    await page.keyboard.down('KeyW');
    try {
      await expect
        .poll(
          async () => {
            const s = await getDebugState(page);
            return findVehicleSnapshot(s, t3.vehicleId)?.isExploded ?? false;
          },
          { timeout: 10_000, intervals: [150] }
        )
        .toBe(true);
    } finally {
      await page.keyboard.up('KeyW');
    }

    await clearTestObstacles(page);
    await ensurePlayerMode(page, 'ON_FOOT');

    const { vehicleId: t4Id, state: enteredT4 } = await hijackArchetype(
      page,
      'sedan'
    );
    const snap4 = findVehicleSnapshot(enteredT4, t4Id);
    expect(snap4?.isExploded).toBe(false);
    expect(snap4?.hp).toBe(snap4?.maxHp);

    await holdKey(page, 'KeyW', 800);
    const drivenT4 = await waitFrames(page, 3);
    expect(drivenT4.player.speedKmh).toBeGreaterThan(1);
    assertFiniteState(drivenT4);
  });

  test('T5-05: postExitParkTimer (>4.5s) AI resumption & >450m traffic recycling', async () => {
    test.setTimeout(90_000);

    // 1. Hijack sedan, drive, exit, and verify AI resumes after >4.5s
    const { vehicleId } = await hijackArchetype(page, 'sedan');
    await holdKey(page, 'KeyW', 600);
    await pressKey(page, 'KeyE');
    await waitFrames(page, 10);
    // Step away from vehicle front so forward player-yield corridor doesn't block it
    await holdKey(page, 'KeyS', 650);

    const exitedState = await waitFrames(page, 2);
    const exitSnap = findVehicleSnapshot(exitedState, vehicleId);
    expect(exitSnap).toBeDefined();
    expect(exitSnap?.isPlayerControlled).toBe(false);

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          const cur = findVehicleSnapshot(s, vehicleId);
          if (!cur || !exitSnap) return false;
          return (
            Math.abs(cur.speed) > 0.5 &&
            distanceXZ(exitSnap.position, cur.position) > 2.0
          );
        },
        { timeout: 25_000, intervals: [250] }
      )
      .toBe(true);

    // 2. Drive >460m along Marine Drive and confirm >450m recycling keeps >=35 active & bounded
    const { state: driveStartState } = await hijackArchetype(page, 'sedan');
    const startPos = driveStartState.player.position;
    const waypoints = getMarineDriveCorridorPoints('north', startPos[2]);
    let wpIdx = 0;
    const stuck = { count: 0 };

    for (let step = 0; step < 90; step += 1) {
      const s = await getDebugState(page);
      if (distanceXZ(startPos, s.player.position) > 465) {
        break;
      }
      while (
        wpIdx < waypoints.length - 1 &&
        Math.hypot(
          waypoints[wpIdx][0] - s.player.position[0],
          waypoints[wpIdx][1] - s.player.position[2]
        ) < 28
      ) {
        wpIdx += 1;
      }
      const target = waypoints[Math.min(wpIdx, waypoints.length - 1)] ?? [
        s.player.position[0] - 80,
        s.player.position[2] - 250,
      ];
      await driveStepToward(page, target, 280, stuck);
    }

    const postDrive = await waitFrames(page, 4);
    expect(distanceXZ(startPos, postDrive.player.position)).toBeGreaterThan(460);
    expect(postDrive.traffic.activeCount).toBeGreaterThanOrEqual(35);
    const maxTrafficDist = Math.max(
      ...postDrive.traffic.vehicles
        .filter((v) => !v.isPlayerControlled && !v.isExploded)
        .map((v) => distanceXZ(postDrive.player.position, v.position))
    );
    expect(maxTrafficDist).toBeLessThan(500);
    assertFiniteState(postDrive);
  });

  test('T5-06: On-foot Arabian Sea rescue (feetY < -1.2m) & blocked-door safe exit fallback', async () => {
    // 1. Walk/sprint seaward over seawall until sea rescue teleports player back inland
    const initial = await getDebugState(page);
    const sw = findNearestSeawallPoint(initial.player.position);
    await aimCameraAt(page, [sw.x - sw.nx * 35, 0, sw.z - sw.nz * 35]);

    let rescued = false;
    let prevPos = initial.player.position;
    let sawNegativeY = false;

    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    try {
      for (let i = 0; i < 32; i += 1) {
        if (i % 2 === 1) {
          await page.keyboard.down('Space');
          await page.waitForTimeout(90);
          await page.keyboard.up('Space');
        }
        await page.waitForTimeout(260);
        const cur = await getDebugState(page);
        if (cur.player.position[1] < -0.25) {
          sawNegativeY = true;
        }
        const landwardJump =
          (cur.player.position[0] - prevPos[0]) * sw.nx +
          (cur.player.position[2] - prevPos[2]) * sw.nz;
        if (
          (sawNegativeY && cur.player.position[1] >= 0 && cur.player.grounded) ||
          landwardJump > 10
        ) {
          rescued = true;
          break;
        }
        prevPos = cur.player.position;
      }
    } finally {
      await page.keyboard.up('KeyW');
      await page.keyboard.up('ShiftLeft');
    }

    expect(rescued).toBe(true);
    const postRescue = await waitFrames(page, 4);
    expect(postRescue.player.position[1]).toBeGreaterThanOrEqual(-0.2);
    assertFiniteState(postRescue);

    // 2. Blocked-door safe exit fallback near obstacle
    const { vehicleId } = await hijackArchetype(page, 'taxi');
    await placeObstacleAheadOfVehicle(page, vehicleId, 1.5);
    await holdKeys(page, ['KeyW', 'KeyD'], 550);
    await pressKey(page, 'KeyE');
    await expect
      .poll(async () => (await getDebugState(page)).player.mode)
      .toBe('ON_FOOT');

    const postExit = await waitFrames(page, 3);
    expect(postExit.player.position[1]).toBeGreaterThanOrEqual(-0.2);
    assertFiniteState(postExit);
  });

  test('T5-07: Multi-chunk stream-out (cz <= initCz - 2) & return round-trip', async () => {
    test.setTimeout(90_000);

    // Ensure player is near a road in starting chunk before driving north
    const { state: startDrive } = await hijackArchetype(page, 'sedan');
    const initialPos = startDrive.player.position;
    const initCx = Math.floor(initialPos[0] / 250);
    const initCz = Math.floor(initialPos[2] / 250);
    const initialBuildings = startDrive.world.buildingMeshes;

    const northWps = getMarineDriveCorridorPoints('north', initialPos[2]);
    let wpIdx = 0;
    const stuck = { count: 0 };

    for (let step = 0; step < 75; step += 1) {
      const s = await getDebugState(page);
      const curCz = Math.floor(s.player.position[2] / 250);
      if (curCz <= initCz - 2 && distanceXZ(initialPos, s.player.position) > 270) {
        break;
      }
      while (
        wpIdx < northWps.length - 1 &&
        Math.hypot(
          northWps[wpIdx][0] - s.player.position[0],
          northWps[wpIdx][1] - s.player.position[2]
        ) < 28
      ) {
        wpIdx += 1;
      }
      const target = northWps[Math.min(wpIdx, northWps.length - 1)] ?? [
        s.player.position[0] - 80,
        s.player.position[2] - 250,
      ];
      await driveStepToward(page, target, 280, stuck);
    }

    const streamedOut = await waitFrames(page, 12);
    expect(Math.floor(streamedOut.player.position[2] / 250)).toBeLessThanOrEqual(
      initCz - 2
    );
    expect(streamedOut.world.activeChunks).toBeGreaterThanOrEqual(1);
    expect(streamedOut.world.activeChunks).toBeLessThanOrEqual(9);
    expect(streamedOut.world.buildingMeshes).toBeGreaterThan(0);
    expect(streamedOut.drawCalls).toBeLessThan(150);

    // Return back south into initial chunk (initCx, initCz)
    const southWps = getMarineDriveCorridorPoints(
      'south',
      streamedOut.player.position[2]
    );
    let sIdx = 0;
    stuck.count = 0;

    for (let step = 0; step < 90; step += 1) {
      const s = await getDebugState(page);
      const curCx = Math.floor(s.player.position[0] / 250);
      const curCz = Math.floor(s.player.position[2] / 250);
      if (curCx === initCx && curCz === initCz) {
        break;
      }
      while (
        sIdx < southWps.length - 1 &&
        Math.hypot(
          southWps[sIdx][0] - s.player.position[0],
          southWps[sIdx][1] - s.player.position[2]
        ) < 28
      ) {
        sIdx += 1;
      }
      const target: [number, number] =
        sIdx < southWps.length && southWps[sIdx][1] <= initialPos[2] + 30
          ? southWps[sIdx]
          : [initialPos[0], initialPos[2]];
      await driveStepToward(page, target, 280, stuck);
    }

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return (
            s.world.activeChunks >= 1 &&
            s.world.activeChunks <= 9 &&
            s.world.buildingMeshes === initialBuildings
          );
        },
        { timeout: 15_000 }
      )
      .toBe(true);

    const returned = await waitFrames(page, 4);
    assertFiniteState(returned);
  });
});

// ============================================================================
// Suite C: Crowds, Ragdoll Saturation, 5★ Police, & Worst-Case Night Perf
// ============================================================================
test.describe('Tier 5 — Suite C: Crowds, Ragdoll Pool Saturation, 5-Star Police & Worst-Case Night Perf', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page, { minFrames: 10 });
  });

  test.afterEach(async () => {
    await resetSuiteState(page, purity);
  });

  test.afterAll(async () => {
    purity.detach();
    await page.close();
  });

  test('T5-08: Direct bullet ragdoll + re-hit, vehicle-pedestrian knockback, & full ragdoll/flee recovery to STROLL', async () => {
    test.setTimeout(90_000);

    // Walk close enough to nearest pedestrian for accurate Pistol hit
    let pedPos = await getNearestPedestrianPos(page);
    expect(pedPos).not.toBeNull();
    if (pedPos) {
      const s0 = await getDebugState(page);
      if (distanceXZ(s0.player.position, pedPos) > 12) {
        await aimCameraAt(page, pedPos);
        await holdKeys(page, ['ShiftLeft', 'KeyW'], 1400);
      }
    }

    await selectWeaponSlot(page, 2);
    await page.mouse.move(640, 360);
    await page.mouse.down({ button: 'right' });

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const s = await waitFrames(page, 2);
      if (s.crowds.ragdollCount >= 1) break;
      pedPos = await getNearestPedestrianPos(page);
      if (pedPos) {
        await aimCameraAt(page, pedPos);
      }
      await clickMouseButton(page, 'left', 70);
      await page.waitForTimeout(320);
    }

    const hitState = await waitFrames(page, 2);
    expect(hitState.crowds.ragdollCount).toBeGreaterThanOrEqual(1);
    expect(hitState.police.wantedStars).toBeGreaterThanOrEqual(1);

    // Re-hit active ragdoll collider
    pedPos = await getNearestPedestrianPos(page);
    if (pedPos) {
      await aimCameraAt(page, pedPos);
    }
    await clickMouseButton(page, 'left', 70);
    await page.mouse.up({ button: 'right' });
    await waitFrames(page, 2);

    // Wait for 3.5s ragdollTimer recovery back to STROLL/FLEE
    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return (
            s.crowds.ragdollCount === 0 &&
            s.crowds.strollingCount + s.crowds.fleeingCount ===
              s.crowds.activeCount
          );
        },
        { timeout: 20_000, intervals: [250] }
      )
      .toBe(true);

    // Vehicle-pedestrian impact check
    await hijackArchetype(page, 'taxi');
    const stuck = { count: 0 };
    let impacted = false;
    for (let step = 0; step < 14; step += 1) {
      const pPos = await getNearestPedestrianPos(page);
      if (pPos) {
        await driveStepToward(page, [pPos[0], pPos[2]], 250, stuck);
      } else {
        await holdKey(page, 'KeyW', 250);
      }
      const s = await getDebugState(page);
      if (s.crowds.ragdollCount >= 1 || s.crowds.fleeingCount >= 1) {
        impacted = true;
        break;
      }
    }
    expect(impacted).toBe(true);
    await ensurePlayerMode(page, 'ON_FOOT');
    assertFiniteState(await waitFrames(page, 2));
  });

  test('T5-09: Multi-RPG ragdoll saturation & seawall flee sea-avoidance', async () => {
    test.setTimeout(90_000);

    // Stand inland of promenade looking seaward so GUNSHOT_FIRED/RPG drives peds toward seawall
    const start = await getDebugState(page);
    const sw = findNearestSeawallPoint(start.player.position);
    await aimCameraAt(page, [sw.x + sw.nx * 16, 0, sw.z + sw.nz * 16]);
    await holdKeys(page, ['ShiftLeft', 'KeyW'], 1400);

    await selectWeaponSlot(page, 4);
    for (let shot = 0; shot < 3; shot += 1) {
      const pPos = await getNearestPedestrianPos(page);
      if (pPos) {
        await aimCameraAt(page, [pPos[0], Math.max(0.2, pPos[1] - 0.5), pPos[2]]);
      } else {
        await aimCameraAt(page, [sw.x + sw.nx * 5, 0.2, sw.z + sw.nz * 5]);
      }
      await clickMouseButton(page, 'left', 80);
      await page.waitForTimeout(1350);
    }

    const mid = await waitFrames(page, 4);
    expect(mid.crowds.activeCount).toBeGreaterThanOrEqual(75);
    expect(
      mid.crowds.strollingCount +
        mid.crowds.fleeingCount +
        mid.crowds.ragdollCount
    ).toBe(mid.crowds.activeCount);
    assertFiniteState(mid);

    await expect
      .poll(
        async () => (await getDebugState(page)).crowds.ragdollCount,
        { timeout: 20_000, intervals: [250] }
      )
      .toBe(0);

    const pNearest = await getNearestPedestrianPos(page);
    if (pNearest) {
      expect(pNearest[1]).toBeGreaterThanOrEqual(-0.5);
    }
    assertFiniteState(await waitFrames(page, 2));
  });

  test('T5-10: 4★/5★ roadblock escalation, pursuing police hijack replacement, & wrecked police replacement', async () => {
    test.setTimeout(90_000);

    await selectWeaponSlot(page, 4);
    for (let shot = 0; shot < 6; shot += 1) {
      const s = await getDebugState(page);
      if (s.police.wantedStars === 5 && s.police.roadblockCount === 2) {
        break;
      }
      const targetId = await getNearestTrafficVehicleId(page);
      const snap = targetId ? findVehicleSnapshot(s, targetId) : undefined;
      if (snap && distanceXZ(s.player.position, snap.position) > 8) {
        await aimCameraAt(page, [
          snap.position[0],
          snap.position[1] + 0.5,
          snap.position[2],
        ]);
      } else {
        await aimCameraAt(page, [
          s.player.position[0],
          0.2,
          s.player.position[2] - 20,
        ]);
      }
      await clickMouseButton(page, 'left', 80);
      await page.waitForTimeout(1350);
    }

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return (
            s.police.wantedStars === 5 &&
            s.police.activeUnits === 5 &&
            s.police.roadblockCount === 2
          );
        },
        { timeout: 15_000, intervals: [250] }
      )
      .toBe(true);

    const fiveStar = await getDebugState(page);
    expect(fiveStar.drawCalls).toBeLessThan(150);

    // Hijack a pursuing Police Jeep -> verify replacement unit keeps activeUnits === 5
    const policeTarget = await teleportPlayerNearVehicle(page, 'police');
    expect(policeTarget).not.toBeNull();
    await pressKey(page, 'KeyE');
    const hijackedState = await waitFrames(page, 4);
    expect(hijackedState.player.mode).toBe('IN_VEHICLE');
    const hijackedId = hijackedState.player.vehicleId;
    expect(hijackedId).toBeTruthy();

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return s.police.activeUnits === 5 && s.police.units.length === 5;
        },
        { timeout: 15_000, intervals: [250] }
      )
      .toBe(true);

    // Exit police jeep, back away, and blow up an active pursuing unit -> 8s replacement
    await ensurePlayerMode(page, 'ON_FOOT');
    await holdKey(page, 'KeyS', 750);
    await selectWeaponSlot(page, 4);

    let explodedUnitId: string | null = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const s = await getDebugState(page);
      const existingWreck = s.traffic.vehicles.find(
        (v) => v.id.startsWith('police_unit_') && v.isExploded
      );
      if (existingWreck) {
        explodedUnitId = existingWreck.id;
        break;
      }
      const nearestUnit = [...s.police.units].sort(
        (a, b) => a.distanceToPlayer - b.distanceToPlayer
      )[0];
      if (nearestUnit) {
        if (nearestUnit.distanceToPlayer < 8) {
          await holdKey(page, 'KeyS', 500);
        }
        await aimCameraAt(page, [
          nearestUnit.position[0],
          nearestUnit.position[1] + 0.6,
          nearestUnit.position[2],
        ]);
      }
      await clickMouseButton(page, 'left', 80);
      await page.waitForTimeout(1400);
    }

    expect(explodedUnitId).not.toBeNull();
    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          if (s.police.activeUnits !== 5 || s.police.units.length !== 5) {
            return false;
          }
          const wreckSnap = explodedUnitId
            ? findVehicleSnapshot(s, explodedUnitId)
            : undefined;
          return !wreckSnap || !wreckSnap.isExploded;
        },
        { timeout: 25_000, intervals: [300] }
      )
      .toBe(true);
    assertFiniteState(await waitFrames(page, 2));
  });

  test('T5-12: Worst-case simultaneous NIGHT + 5★ + 2 roadblocks + active RPG explosions + fleeing crowds < 150 draw calls', async () => {
    await cycleTimeOfDayTo(page, 'NIGHT');
    let state = await getDebugState(page);
    if (state.police.wantedStars < 5) {
      await selectWeaponSlot(page, 4);
      for (let i = 0; i < 6 && state.police.wantedStars < 5; i += 1) {
        await aimCameraAt(page, [
          state.player.position[0],
          0.2,
          state.player.position[2] - 18,
        ]);
        await clickMouseButton(page, 'left', 80);
        await page.waitForTimeout(1350);
        state = await getDebugState(page);
      }
    }

    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return (
            s.timeOfDay === 'NIGHT' &&
            s.police.wantedStars === 5 &&
            s.police.activeUnits === 5 &&
            s.police.roadblockCount === 2
          );
        },
        { timeout: 15_000 }
      )
      .toBe(true);

    // Trigger active fireball/smoke + crowd panic right before sampling
    await selectWeaponSlot(page, 4);
    const pedPos = await getNearestPedestrianPos(page);
    if (pedPos) {
      await aimCameraAt(page, [pedPos[0], 0.2, pedPos[2]]);
    }
    const exp0 = (await getDebugState(page)).combat.explosionsCount;
    await clickMouseButton(page, 'left', 80);
    await expect
      .poll(async () => (await getDebugState(page)).combat.explosionsCount)
      .toBeGreaterThan(exp0);

    for (let sample = 0; sample < 5; sample += 1) {
      const s = await waitFrames(page, 2);
      expect(s.timeOfDay).toBe('NIGHT');
      expect(s.police.wantedStars).toBe(5);
      expect(s.police.roadblockCount).toBe(2);
      expect(s.drawCalls).toBeLessThan(150);
      expect(s.triangles).toBeGreaterThan(0);
      expect(s.fps).toBeGreaterThan(0);
      assertFiniteState(s);
    }
  });
});

// ============================================================================
// T5-11 (Isolated Fresh Page): Full 1★ -> 0★ Evasion Cooldown Cleanup (18s + Decay)
// ============================================================================
test('T5-11: Full 1★ -> 0★ evasion cooldown cleanup removes all police units & clears HUD ★', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const purity = attachPurityGuards(page);
  const booted = await bootMTown(page, { minFrames: 10 });
  expect(booted.police.wantedStars).toBe(0);
  expect(booted.police.activeUnits).toBe(0);
  expect(booted.police.roadblockCount).toBe(0);

  // 1 pistol shot skyward -> 1★ (heat = 12)
  await selectWeaponSlot(page, 2);
  await aimCameraAt(page, [
    booted.player.position[0],
    45,
    booted.player.position[2],
  ]);
  await clickMouseButton(page, 'left', 70);

  await expect
    .poll(async () => {
      const s = await getDebugState(page);
      return s.police.wantedStars === 1 && s.police.activeUnits === 1;
    })
    .toBe(true);

  // Hijack getaway sedan (heat becomes 30, still 1★) and keep police in 100..210m evasion band
  const { state: inSedan } = await hijackArchetype(page, 'sedan');
  const wps = getMarineDriveCorridorPoints('north', inSedan.player.position[2]);
  let wpIdx = 0;
  const stuck = { count: 0 };

  const deadline = Date.now() + 75_000;
  while (Date.now() < deadline) {
    const s = await getDebugState(page);
    if (
      s.police.wantedStars === 0 &&
      s.police.heat === 0 &&
      s.police.activeUnits === 0 &&
      s.police.roadblockCount === 0
    ) {
      break;
    }

    const minDist =
      s.police.units.length > 0
        ? Math.min(...s.police.units.map((u) => u.distanceToPlayer))
        : 999;

    if (minDist < 155) {
      while (
        wpIdx < wps.length - 1 &&
        Math.hypot(
          wps[wpIdx][0] - s.player.position[0],
          wps[wpIdx][1] - s.player.position[2]
        ) < 28
      ) {
        wpIdx += 1;
      }
      const target = wps[Math.min(wpIdx, wps.length - 1)] ?? [
        s.player.position[0] - 80,
        s.player.position[2] - 250,
      ];
      await driveStepToward(page, target, 260, stuck);
    } else {
      await page.waitForTimeout(350);
    }
  }

  const cleared = await waitFrames(page, 4);
  expect(cleared.police.wantedStars).toBe(0);
  expect(cleared.police.heat).toBe(0);
  expect(cleared.police.activeUnits).toBe(0);
  expect(cleared.police.roadblockCount).toBe(0);

  const starsBox = page.locator('.mt-stars');
  await expect(starsBox).not.toHaveClass(/is-wanted/);
  const starsText = (await starsBox.textContent()) ?? '';
  expect(starsText).not.toContain('★');

  await ensurePlayerMode(page, 'ON_FOOT');
  assertFiniteState(await waitFrames(page, 2));
  purity.assertClean();
  purity.detach();
});

// ============================================================================
// T5-13 (Isolated Fresh Page): High-Speed Crash Damage & Roadblock Jeep Reclaim at 0★
// ============================================================================
test('T5-13: High-speed crash deals handleCollisionForce damage & hijacked roadblock jeep is reclaimed at 0★', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const purity = attachPurityGuards(page);
  await bootMTown(page, { minFrames: 10 });

  // 1. Verify handleCollisionForce deals real crash damage on impact
  const { vehicleId: crashVehId } = await hijackArchetype(page, 'sedan');
  await holdKey(page, 'Space', 900); // > 0.75s initial spawn collisionDamageCooldown while braking to a stop
  const preCrash = await waitFrames(page, 2);
  const hpBefore =
    findVehicleSnapshot(preCrash, crashVehId)?.hp ?? 100;

  await placeObstacleAheadOfVehicle(page, crashVehId, 12);
  await focusGameCanvas(page);
  await page.keyboard.down('KeyW');
  try {
    await expect
      .poll(
        async () => {
          const s = await getDebugState(page);
          return findVehicleSnapshot(s, crashVehId)?.hp ?? hpBefore;
        },
        { timeout: 12_000, intervals: [150] }
      )
      .toBeLessThan(hpBefore);
  } finally {
    await page.keyboard.up('KeyW');
  }

  await clearTestObstacles(page);
  await ensurePlayerMode(page, 'ON_FOOT');

  // 2. Escalate to 4★ (3 RPGs => 156 heat >= 145) facing north along Marine Drive
  const preEsc = await getDebugState(page);
  await aimCameraAt(page, [
    preEsc.player.position[0] - 12,
    0.2,
    preEsc.player.position[2] - 120,
  ]);
  await selectWeaponSlot(page, 4);
  for (let i = 0; i < 3; i += 1) {
    await clickMouseButton(page, 'left', 80);
    await page.waitForTimeout(1350);
  }

  await expect
    .poll(
      async () => {
        const s = await getDebugState(page);
        return s.police.wantedStars >= 4 && s.police.roadblockCount >= 1;
      },
      { timeout: 15_000, intervals: [250] }
    )
    .toBe(true);

  const fourStar = await getDebugState(page);
  const rbTarget = fourStar.traffic.vehicles.find(
    (v) => v.id.startsWith('police_rb_') && !v.isExploded
  );
  expect(rbTarget).toBeDefined();
  if (!rbTarget) throw new Error('Expected active roadblock jeep');
  let rbId = rbTarget.id;

  // Drive a sedan near the roadblock jeep, exit, walk up to rbId, and hijack it
  await hijackArchetype(page, 'sedan');
  const approachStuck = { count: 0 };
  for (let step = 0; step < 50; step += 1) {
    const s = await getDebugState(page);
    const liveRb = findVehicleSnapshot(s, rbId);
    if (!liveRb) break;
    if (distanceXZ(s.player.position, liveRb.position) < 10) {
      break;
    }
    await driveStepToward(
      page,
      [liveRb.position[0], liveRb.position[2]],
      240,
      approachStuck
    );
  }

  await ensurePlayerMode(page, 'ON_FOOT');
  for (let walk = 0; walk < 24; walk += 1) {
    const s = await getDebugState(page);
    const liveRb = findVehicleSnapshot(s, rbId);
    if (!liveRb) break;
    if (distanceXZ(s.player.position, liveRb.position) < 3.2) {
      await pressKey(page, 'KeyE');
      const check = await waitFrames(page, 4);
      if (
        check.player.mode === 'IN_VEHICLE' &&
        check.player.vehicleId?.startsWith('police_rb_')
      ) {
        rbId = check.player.vehicleId;
        break;
      }
      if (check.player.mode === 'IN_VEHICLE') {
        await ensurePlayerMode(page, 'ON_FOOT');
      }
    }
    await aimCameraAt(page, [
      liveRb.position[0],
      0.5,
      liveRb.position[2],
    ]);
    await holdKeys(page, ['ShiftLeft', 'KeyW'], 220);
  }

  const hijackedRbState = await waitFrames(page, 2);
  expect(hijackedRbState.player.mode).toBe('IN_VEHICLE');
  expect(hijackedRbState.player.vehicleId).toBe(rbId);

  // Evade in the hijacked roadblock jeep until wantedStars === 0 (roadblock deactivated while hijacked)
  const wps = getMarineDriveCorridorPoints(
    'north',
    hijackedRbState.player.position[2]
  );
  let wpIdx = 0;
  const evadeStuck = { count: 0 };
  const evadeDeadline = Date.now() + 95_000;

  while (Date.now() < evadeDeadline) {
    const s = await getDebugState(page);
    if (s.police.wantedStars === 0 && s.police.roadblockCount === 0) {
      break;
    }
    const minDist =
      s.police.units.length > 0
        ? Math.min(...s.police.units.map((u) => u.distanceToPlayer))
        : 999;

    if (minDist < 155) {
      while (
        wpIdx < wps.length - 1 &&
        Math.hypot(
          wps[wpIdx][0] - s.player.position[0],
          wps[wpIdx][1] - s.player.position[2]
        ) < 28
      ) {
        wpIdx += 1;
      }
      const target = wps[Math.min(wpIdx, wps.length - 1)] ?? [
        s.player.position[0] - 80,
        s.player.position[2] - 250,
      ];
      await driveStepToward(page, target, 260, evadeStuck);
    } else {
      await page.waitForTimeout(350);
    }
  }

  const zeroStarsInRb = await waitFrames(page, 4);
  expect(zeroStarsInRb.police.wantedStars).toBe(0);
  expect(zeroStarsInRb.police.roadblockCount).toBe(0);
  expect(zeroStarsInRb.player.vehicleId).toBe(rbId);

  // Exit the hijacked roadblock jeep at 0★ -> WantedSystem must reclaim & park it
  await ensurePlayerMode(page, 'ON_FOOT');

  await expect
    .poll(
      async () => {
        const s = await getDebugState(page);
        return (
          s.traffic.vehicles.every((v) => !v.id.startsWith('police_')) &&
          s.traffic.vehicles.length === 44
        );
      },
      { timeout: 10_000, intervals: [200] }
    )
    .toBe(true);

  const finalState = await waitFrames(page, 2);
  expect(finalState.traffic.activeCount).toBeLessThanOrEqual(44);
  assertFiniteState(finalState);
  purity.assertClean();
  purity.detach();
});
