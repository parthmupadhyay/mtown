import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { SPLASH_RESET_THRESHOLD_Y } from '../../src/core/types';
import type {
  MTownDebugState,
  Vec3Tuple,
  VehicleArchetype,
  VehicleStateSnapshot,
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
  getCanvasWebGLInfo,
  getDebugState,
  getHudSnapshot,
  getNearestPedestrianPos,
  getNearestTrafficVehicleId,
  holdKey,
  holdKeys,
  moveVehicleToSea,
  placeObstacleAheadOfVehicle,
  pressKey,
  selectWeaponSlot,
  teleportPlayerNearVehicle,
  waitFrames,
} from './helpers/mtown-harness';
import type { PurityGuardHandle } from './helpers/mtown-harness';

async function startAiming(page: Page): Promise<MTownDebugState> {
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await page.mouse.down({ button: 'right' });
  return waitFrames(page, 3);
}

async function stopAiming(page: Page): Promise<MTownDebugState> {
  await page.mouse.up({ button: 'right' });
  let state = await waitFrames(page, 2);
  if (state.player.isAiming) {
    await clickMouseButton(page, 'right');
    state = await waitFrames(page, 2);
  }
  return state;
}

async function hijackVehicleByArchetype(
  page: Page,
  archetype?: VehicleArchetype
): Promise<{ vehicleId: string; state: MTownDebugState }> {
  const near = await teleportPlayerNearVehicle(page, archetype);
  expect(
    near,
    `Expected active vehicle of archetype ${archetype ?? 'any'}`
  ).not.toBeNull();
  if (!near) {
    throw new Error(`No vehicle found for archetype ${archetype ?? 'any'}`);
  }
  await pressKey(page, 'KeyE');
  const entered = await waitFrames(page, 4);
  expect(entered.player.mode).toBe('IN_VEHICLE');
  expect(entered.player.vehicleId).toBeTruthy();
  return { vehicleId: entered.player.vehicleId ?? near.vehicleId, state: entered };
}

function findOtherMovingTraffic(
  state: MTownDebugState,
  excludeId: string
): VehicleStateSnapshot | undefined {
  return (
    state.traffic.vehicles.find(
      (v) =>
        v.id !== excludeId &&
        !v.isPlayerControlled &&
        !v.isExploded &&
        v.speed > 1.0
    ) ??
    state.traffic.vehicles.find(
      (v) => v.id !== excludeId && !v.isPlayerControlled && !v.isExploded
    )
  );
}

async function resetPeacefulSandboxState(page: Page): Promise<void> {
  await clearTestObstacles(page);
  await stopAiming(page);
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
}

// ============================================================================
// Scenario Group A: Coastal Cruises, Traffic Jam & Sea Recovery
// ============================================================================
test.describe('Tier 4 — Group A: Mumbai Coastal Cruises & Sea Recovery', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page, { minFrames: 10 });
  });

  test.afterEach(async () => {
    await resetPeacefulSandboxState(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    await page.close();
  });

  test('T4-01: Queen’s Necklace night cruise along Marine Drive in a Kaali-Peeli taxi', async () => {
    const webgl = await getCanvasWebGLInfo(page);
    expect(webgl.hasCanvas).toBe(true);
    expect(webgl.webglReady).toBe(true);
    expect(webgl.hasWebGL2).toBe(true);

    const dayBaseline = await cycleTimeOfDayTo(page, 'DAY');
    const nightState = await cycleTimeOfDayTo(page, 'NIGHT');
    expect(nightState.lighting.streetlightEmissive).toBeGreaterThan(
      dayBaseline.lighting.streetlightEmissive
    );
    expect(nightState.lighting.windowEmissive).toBeGreaterThan(
      dayBaseline.lighting.windowEmissive
    );
    expect(nightState.lighting.headlightEmissive).toBeGreaterThan(
      dayBaseline.lighting.headlightEmissive
    );
    expect(nightState.world.streetlightInstances).toBeGreaterThan(0);

    const { vehicleId, state: hijacked } = await hijackVehicleByArchetype(page, 'taxi');
    const taxiStart = findVehicleSnapshot(hijacked, vehicleId);
    expect(taxiStart?.archetype).toBe('taxi');
    expect(taxiStart?.wheelCount).toBe(4);
    expect(taxiStart?.wheelWorldPositions.length).toBe(4);

    // Cruise along Marine Drive with gentle steering
    await holdKey(page, 'KeyW', 1100);
    await holdKeys(page, ['KeyW', 'KeyD'], 400);
    await holdKey(page, 'KeyW', 700);
    const cruising = await waitFrames(page, 4);

    expect(cruising.player.speedKmh).toBeGreaterThan(1);
    expect(distanceXZ(hijacked.player.position, cruising.player.position)).toBeGreaterThan(
      4
    );
    expect(cruising.drawCalls).toBeLessThan(150);

    const hud = await getHudSnapshot(page);
    expect(hud.rootExists).toBe(true);
    expect(hud.pointerEvents).toBe('none');
    expect(hud.text).toMatch(/night/i);
    expect(hud.text).toMatch(/km\/h/i);

    const exited = await ensurePlayerMode(page, 'ON_FOOT');
    expect(exited.player.vehicleId).toBeNull();
    assertFiniteState(exited);
  });

  test('T4-02: Kaali-Peeli hijack and Marine Drive traffic jam braking & horn response', async () => {
    const { vehicleId, state: inTaxi } = await hijackVehicleByArchetype(page, 'taxi');
    const aiVehicle = findOtherMovingTraffic(inTaxi, vehicleId);
    expect(aiVehicle).toBeDefined();
    if (!aiVehicle) {
      throw new Error('Expected another AI vehicle on Marine Drive');
    }

    const startHornCount = aiVehicle.hornCount;
    const obstacle = await placeObstacleAheadOfVehicle(page, aiVehicle.id, 9);
    expect(obstacle).not.toBeNull();

    let reacted = false;
    for (let i = 0; i < 20; i += 1) {
      const s = await waitFrames(page, 5);
      const aiSnap = findVehicleSnapshot(s, aiVehicle.id);
      if (aiSnap && (aiSnap.isBraking || aiSnap.hornCount > startHornCount)) {
        reacted = true;
        break;
      }
    }
    expect(reacted).toBe(true);

    // Player maneuvers taxi around traffic jam
    await holdKeys(page, ['KeyW', 'KeyA'], 500);
    await holdKey(page, 'KeyW', 600);
    await clearTestObstacles(page);

    const resumed = await waitFrames(page, 6);
    expect(resumed.traffic.activeCount).toBeGreaterThanOrEqual(35);
    const exited = await ensurePlayerMode(page, 'ON_FOOT');
    expect(exited.player.mode).toBe('ON_FOOT');
    assertFiniteState(exited);
  });

  test('T4-03: BEST Double-Decker commute followed by Auto-Rickshaw drift & Arabian Sea splash recovery', async () => {
    // Phase 1: BEST Double-Decker Bus commute
    const { vehicleId: busId, state: inBus } = await hijackVehicleByArchetype(page, 'bus');
    const busSnap = findVehicleSnapshot(inBus, busId);
    expect(busSnap?.archetype).toBe('bus');
    expect(busSnap?.wheelCount).toBe(4);

    await holdKey(page, 'KeyW', 1000);
    const busDriving = await waitFrames(page, 4);
    expect(busDriving.player.speedKmh).toBeGreaterThan(0.5);
    const busExited = await ensurePlayerMode(page, 'ON_FOOT');
    expect(busExited.player.mode).toBe('ON_FOOT');

    // Phase 2: 3-wheel Auto-Rickshaw drift & sea splash-reset recovery
    const { vehicleId: rickId, state: inRick } = await hijackVehicleByArchetype(
      page,
      'rickshaw'
    );
    const rickStart = findVehicleSnapshot(inRick, rickId);
    expect(rickStart?.archetype).toBe('rickshaw');
    expect(rickStart?.wheelCount).toBe(3);
    const initialResets = rickStart?.splashResetCount ?? 0;

    await holdKey(page, 'KeyW', 700);
    await holdKeys(page, ['KeyW', 'KeyD', 'Space'], 450);
    await waitFrames(page, 3);

    const dropped = await moveVehicleToSea(page, rickId);
    expect(dropped).toBe(true);

    let recovered = await waitFrames(page, 6);
    for (let i = 0; i < 16; i += 1) {
      const snap = findVehicleSnapshot(recovered, rickId);
      if (
        snap &&
        snap.splashResetCount > initialResets &&
        snap.position[1] >= SPLASH_RESET_THRESHOLD_Y
      ) {
        break;
      }
      recovered = await waitFrames(page, 4);
    }

    const rickRecovered = findVehicleSnapshot(recovered, rickId);
    expect(rickRecovered).toBeDefined();
    expect(rickRecovered?.splashResetCount).toBeGreaterThan(initialResets);
    expect(rickRecovered?.position[1]).toBeGreaterThanOrEqual(-0.5);
    expect(recovered.player.mode).toBe('IN_VEHICLE');
    expect(recovered.player.health).toBeGreaterThan(0);

    // Continue driving post-recovery
    await holdKey(page, 'KeyW', 600);
    const postRecoveryDrive = await waitFrames(page, 3);
    expect(postRecoveryDrive.player.speedKmh).toBeGreaterThan(0.5);

    const finalExit = await ensurePlayerMode(page, 'ON_FOOT');
    assertFiniteState(finalExit);
  });
});

// ============================================================================
// Scenario Group B: Northern Corridor Exploration & On-Foot / Multi-Hijack
// ============================================================================
test.describe('Tier 4 — Group B: Chowpatty/Wankhede Run & Multi-Vehicle Hijack Loop', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page, { minFrames: 10 });
  });

  test.afterEach(async () => {
    await resetPeacefulSandboxState(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    await page.close();
  });

  test('T4-04: Northern coastal run toward Chowpatty/Wankhede with chunk streaming and night floodlights', async () => {
    const dayBaseline = await cycleTimeOfDayTo(page, 'DAY');
    const { state: inSedan } = await hijackVehicleByArchetype(page, 'sedan');
    const startPos = inSedan.player.position;

    await holdKey(page, 'KeyW', 1800);
    const midRun = await waitFrames(page, 4);
    expect(distanceXZ(startPos, midRun.player.position)).toBeGreaterThan(5);
    expect(midRun.world.activeChunks).toBeGreaterThan(0);
    expect(midRun.world.activeChunks).toBeLessThanOrEqual(9);
    expect(midRun.world.hasOcean).toBe(true);
    expect(midRun.world.hasSeawall).toBe(true);
    expect(midRun.traffic.activeCount).toBeGreaterThanOrEqual(35);

    const nightRun = await cycleTimeOfDayTo(page, 'NIGHT');
    expect(nightRun.lighting.floodlightEmissive).toBeGreaterThan(
      dayBaseline.lighting.floodlightEmissive
    );
    expect(nightRun.lighting.streetlightEmissive).toBeGreaterThan(
      dayBaseline.lighting.streetlightEmissive
    );
    expect(nightRun.drawCalls).toBeLessThan(150);

    const exited = await ensurePlayerMode(page, 'ON_FOOT');
    assertFiniteState(exited);
  });

  test('T4-05: On-foot promenade sprint/jump, curb traversal, and back-to-back multi-vehicle hijacking', async () => {
    const initial = await waitFrames(page, 4);
    expect(initial.player.mode).toBe('ON_FOOT');
    expect(initial.player.grounded).toBe(true);
    expect(initial.crowds.activeCount).toBeGreaterThanOrEqual(75);
    expect(initial.crowds.strollingCount).toBeGreaterThan(0);

    // Walk then sprint and compare displacement
    const walkStart = initial.player.position;
    await holdKey(page, 'KeyW', 500);
    const walkEnd = await waitFrames(page, 2);
    const walkDist = distanceXZ(walkStart, walkEnd.player.position);

    const sprintStart = walkEnd.player.position;
    await holdKeys(page, ['ShiftLeft', 'KeyW'], 500);
    const sprintEnd = await waitFrames(page, 2);
    const sprintDist = distanceXZ(sprintStart, sprintEnd.player.position);
    expect(walkDist).toBeGreaterThan(0.2);
    expect(sprintDist).toBeGreaterThan(walkDist);

    // Jump and land cleanly
    await pressKey(page, 'Space', 100);
    let landed = await waitFrames(page, 18);
    for (let i = 0; i < 10 && !landed.player.grounded; i += 1) {
      landed = await waitFrames(page, 5);
    }
    expect(landed.player.grounded).toBe(true);

    // Hijack first vehicle (taxi) -> drive -> exit -> hijack second vehicle (sedan)
    const first = await hijackVehicleByArchetype(page, 'taxi');
    await holdKey(page, 'KeyW', 600);
    await ensurePlayerMode(page, 'ON_FOOT');

    const second = await hijackVehicleByArchetype(page, 'sedan');
    await holdKey(page, 'KeyW', 600);
    const drivenSecond = await waitFrames(page, 3);
    expect(drivenSecond.player.vehicleId).toBe(second.vehicleId);
    expect(drivenSecond.player.vehicleId).not.toBe(first.vehicleId);
    expect(drivenSecond.player.speedKmh).toBeGreaterThan(0.5);

    const finalState = await ensurePlayerMode(page, 'ON_FOOT');
    assertFiniteState(finalState);
  });
});

// ============================================================================
// Scenario Group C: Promenade Combat, Crowd Panic & RPG Rampage
// ============================================================================
test.describe('Tier 4 — Group C: Promenade Shootout & RPG Chain Rampage', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page, { minFrames: 10 });
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    await stopAiming(page);
    const s = await getDebugState(page);
    if (s.player.mode !== 'ON_FOOT') {
      await ensurePlayerMode(page, 'ON_FOOT');
    }
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    await page.close();
  });

  test('T4-06: Promenade shootout with Pistol and Assault Rifle triggers crowd FLEE stampede and police response', async () => {
    const start = await waitFrames(page, 4);
    expect(start.crowds.activeCount).toBeGreaterThanOrEqual(75);
    expect(start.police.wantedStars).toBe(0);

    const pedPos = await getNearestPedestrianPos(page);
    expect(pedPos).not.toBeNull();
    if (pedPos) {
      await aimCameraAt(page, [pedPos[0], pedPos[1] + 1.0, pedPos[2]]);
    }

    // Pistol semi-auto shot
    await selectWeaponSlot(page, 2);
    const pistolHud = await getHudSnapshot(page);
    expect(pistolHud.text).toMatch(/pistol/i);
    await startAiming(page);
    await clickMouseButton(page, 'left');
    const afterPistol = await waitFrames(page, 4);
    expect(afterPistol.combat.shotsFired).toBeGreaterThan(start.combat.shotsFired);

    // Switch to Assault Rifle automatic burst
    await selectWeaponSlot(page, 3);
    const rifleHud = await getHudSnapshot(page);
    expect(rifleHud.text).toMatch(/rifle/i);
    await page.mouse.down({ button: 'left' });
    await page.waitForTimeout(450);
    await page.mouse.up({ button: 'left' });
    await stopAiming(page);

    let settled = await waitFrames(page, 8);
    for (let i = 0; i < 12; i += 1) {
      if (settled.police.wantedStars >= 1 && settled.crowds.fleeingCount > 0) {
        break;
      }
      settled = await waitFrames(page, 4);
    }

    expect(settled.combat.shotsFired).toBeGreaterThan(afterPistol.combat.shotsFired);
    expect(settled.crowds.fleeingCount + settled.crowds.ragdollCount).toBeGreaterThan(0);
    expect(settled.police.wantedStars).toBeGreaterThanOrEqual(1);
    assertFiniteState(settled);
  });

  test('T4-07: Marine Drive RPG rampage triggers rocket detonation, vehicle damage, crowd panic, and wanted heat', async () => {
    const near = await teleportPlayerNearVehicle(page);
    expect(near).not.toBeNull();
    if (!near) {
      throw new Error('Expected nearby vehicle for RPG rampage');
    }

    await placeObstacleAheadOfVehicle(page, near.vehicleId, 5);
    const initial = await waitFrames(page, 2);
    const initialSnap = findVehicleSnapshot(initial, near.vehicleId);
    if (initialSnap) {
      await aimCameraAt(page, [
        initialSnap.position[0],
        initialSnap.position[1] + 0.8,
        initialSnap.position[2],
      ]);
    }
    await holdKey(page, 'KeyS', 700);

    const preBlast = await waitFrames(page, 4);
    const preSnap = findVehicleSnapshot(preBlast, near.vehicleId);
    const hpBefore = preSnap?.hp ?? 100;
    const aimTarget: Vec3Tuple = preSnap
      ? [preSnap.position[0], preSnap.position[1] + 0.8, preSnap.position[2]]
      : [preBlast.player.position[0], preBlast.player.position[1] + 0.8, preBlast.player.position[2] - 8];

    await aimCameraAt(page, aimTarget);
    await selectWeaponSlot(page, 4);
    const rpgHud = await getHudSnapshot(page);
    expect(rpgHud.text).toMatch(/rpg/i);

    await startAiming(page);
    await clickMouseButton(page, 'left', 100);
    await stopAiming(page);

    let postBlast = await waitFrames(page, 5);
    for (let i = 0; i < 20; i += 1) {
      if (postBlast.combat.explosionsCount > preBlast.combat.explosionsCount) {
        break;
      }
      postBlast = await waitFrames(page, 4);
    }

    expect(postBlast.combat.rocketsFired).toBeGreaterThan(preBlast.combat.rocketsFired);
    expect(postBlast.combat.explosionsCount).toBeGreaterThan(
      preBlast.combat.explosionsCount
    );
    const postSnap = findVehicleSnapshot(postBlast, near.vehicleId);
    if (postSnap) {
      expect(postSnap.hp).toBeLessThanOrEqual(hpBefore);
    }
    expect(postBlast.crowds.fleeingCount + postBlast.crowds.ragdollCount).toBeGreaterThan(
      0
    );
    expect(postBlast.police.wantedStars).toBeGreaterThanOrEqual(1);
    await clearTestObstacles(page);
    assertFiniteState(postBlast);
  });
});

// ============================================================================
// Scenario Group D: Police Pursuit Evasion & Full Night Simulation Perf Audit
// ============================================================================
test.describe('Tier 4 — Group D: Police Pursuit Survival & Full Night Perf Guardrail', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page, { minFrames: 10 });
  });

  test.afterEach(async () => {
    await clearTestObstacles(page);
    await stopAiming(page);
    const s = await getDebugState(page);
    if (s.player.mode !== 'ON_FOOT') {
      await ensurePlayerMode(page, 'ON_FOOT');
    }
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    await page.close();
  });

  test('T4-08: Multi-star Mumbai Police pursuit escalation and high-speed getaway in a hijacked sedan', async () => {
    const start = await waitFrames(page, 3);
    expect(start.police.wantedStars).toBe(0);

    // Escalate wanted heat with RPG & rifle fire toward traffic
    await selectWeaponSlot(page, 4);
    for (let i = 0; i < 2; i += 1) {
      const targetId = await getNearestTrafficVehicleId(page);
      const s = await waitFrames(page, 2);
      const snap = targetId ? findVehicleSnapshot(s, targetId) : undefined;
      if (snap) {
        await aimCameraAt(page, [
          snap.position[0],
          snap.position[1] + 0.8,
          snap.position[2],
        ]);
      }
      await startAiming(page);
      await clickMouseButton(page, 'left', 100);
      await stopAiming(page);
      await waitFrames(page, 16);
    }

    let pursued = await waitFrames(page, 6);
    for (let i = 0; i < 15; i += 1) {
      if (pursued.police.wantedStars >= 1 && pursued.police.activeUnits >= 1) {
        break;
      }
      pursued = await waitFrames(page, 5);
    }
    expect(pursued.police.wantedStars).toBeGreaterThanOrEqual(1);
    expect(pursued.police.activeUnits).toBeGreaterThanOrEqual(1);
    expect(pursued.police.units.length).toBe(pursued.police.activeUnits);

    // Hijack getaway sedan and accelerate along Marine Drive
    await hijackVehicleByArchetype(page, 'sedan');
    await holdKey(page, 'KeyW', 1200);
    await holdKeys(page, ['KeyW', 'KeyA'], 400);
    const getaway = await waitFrames(page, 5);

    expect(getaway.player.speedKmh).toBeGreaterThan(1);
    expect(getaway.police.wantedStars).toBeGreaterThanOrEqual(1);
    expect(getaway.police.units.length).toBe(getaway.police.activeUnits);
    const hud = await getHudSnapshot(page);
    expect(hud.rootExists).toBe(true);
    expect(hud.text.length).toBeGreaterThan(0);

    const exited = await ensurePlayerMode(page, 'ON_FOOT');
    assertFiniteState(exited);
  });

  test('T4-09: Full night-time simulation performance guardrail (<150 draw calls with >=35 traffic, >=75 crowds & active police)', async () => {
    // Ensure active police pursuit and night lighting are both active simultaneously
    let state = await waitFrames(page, 3);
    if (state.police.wantedStars < 1 || state.police.activeUnits < 1) {
      await selectWeaponSlot(page, 3);
      await startAiming(page);
      await page.mouse.down({ button: 'left' });
      await page.waitForTimeout(450);
      await page.mouse.up({ button: 'left' });
      await stopAiming(page);
      for (let i = 0; i < 15; i += 1) {
        state = await waitFrames(page, 5);
        if (state.police.wantedStars >= 1 && state.police.activeUnits >= 1) {
          break;
        }
      }
    }

    await cycleTimeOfDayTo(page, 'NIGHT');
    await hijackVehicleByArchetype(page, 'taxi');
    await holdKey(page, 'KeyW', 900);

    // Sample multiple frames under full active night simulation
    for (let sample = 0; sample < 3; sample += 1) {
      const s = await waitFrames(page, 5);
      expect(s.timeOfDay).toBe('NIGHT');
      expect(s.world.activeChunks).toBeGreaterThan(0);
      expect(s.world.activeChunks).toBeLessThanOrEqual(9);
      expect(s.world.streetlightInstances).toBeGreaterThan(0);
      expect(s.lighting.streetlightEmissive).toBeGreaterThan(0);
      expect(s.lighting.headlightEmissive).toBeGreaterThan(0);
      expect(s.traffic.activeCount).toBeGreaterThanOrEqual(35);
      expect(s.crowds.activeCount).toBeGreaterThanOrEqual(75);
      expect(s.police.wantedStars).toBeGreaterThanOrEqual(1);
      expect(s.police.activeUnits).toBeGreaterThanOrEqual(1);
      expect(s.drawCalls).toBeLessThan(150);
      expect(s.triangles).toBeGreaterThan(0);
      expect(s.fps).toBeGreaterThan(0);
      assertFiniteState(s);
    }

    const hud = await getHudSnapshot(page);
    expect(hud.rootExists).toBe(true);
    expect(hud.pointerEvents).toBe('none');
    expect(hud.text).toMatch(/night/i);

    await ensurePlayerMode(page, 'ON_FOOT');
  });
});
