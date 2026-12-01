import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { SPLASH_RESET_THRESHOLD_Y } from '../../src/core/types';
import type {
  MTownDebugState,
  TimeOfDay,
  Vec3Tuple,
  VehicleArchetype,
  VehicleStateSnapshot,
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

async function resetSharedExplorationState(page: Page): Promise<void> {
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

async function hijackArchetype(
  page: Page,
  archetype?: VehicleArchetype
): Promise<{ vehicleId: string; state: MTownDebugState }> {
  const near = await teleportPlayerNearVehicle(page, archetype);
  expect(
    near,
    `Expected teleportPlayerNearVehicle(${archetype ?? 'any'}) to find an active vehicle`
  ).not.toBeNull();
  if (!near) {
    throw new Error(`No vehicle found for archetype ${archetype ?? 'any'}`);
  }
  await pressKey(page, 'KeyE');
  const state = await waitFrames(page, 4);
  expect(state.player.mode).toBe('IN_VEHICLE');
  expect(state.player.vehicleId).toBeTruthy();
  return { vehicleId: state.player.vehicleId ?? near.vehicleId, state };
}

function pickMovingAiVehicle(state: MTownDebugState): VehicleStateSnapshot | undefined {
  const pPos = state.player.position;
  const candidates = state.traffic.vehicles
    .filter((v) => !v.isPlayerControlled && !v.isExploded && v.position[1] >= -0.5)
    .sort((a, b) => distanceXZ(a.position, pPos) - distanceXZ(b.position, pPos));

  return (
    candidates.find((v) => v.speed > 1.2 && distanceXZ(v.position, pPos) <= 180) ??
    candidates.find((v) => v.speed > 1.2) ??
    candidates[0]
  );
}

// ============================================================================
// Group 1: Lighting, World Streaming, Traffic AI, Coastline & HUD Pairs
// ============================================================================
test.describe('Tier 3 — Group 1: Lighting, World, Traffic AI & Coastline Pairs', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page, { minFrames: 10 });
  });

  test.afterEach(async () => {
    await resetSharedExplorationState(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    await page.close();
  });

  test('T3-01 (F6 × F7): NIGHT mode activates vehicle headlight emissives while driving taxi under <150 draw calls', async () => {
    const dayState = await cycleTimeOfDayTo(page, 'DAY');
    const dayHeadlight = dayState.lighting.headlightEmissive;

    const { vehicleId } = await hijackArchetype(page, 'taxi');
    const nightState = await cycleTimeOfDayTo(page, 'NIGHT');
    expect(nightState.lighting.headlightEmissive).toBeGreaterThan(dayHeadlight);
    expect(nightState.lighting.streetlightEmissive).toBeGreaterThan(
      dayState.lighting.streetlightEmissive
    );

    await holdKey(page, 'KeyW', 900);
    const drivingState = await waitFrames(page, 4);
    const taxi = findVehicleSnapshot(drivingState, vehicleId);
    expect(taxi).toBeDefined();
    expect(taxi?.wheelCount).toBe(4);
    expect(drivingState.player.speedKmh).toBeGreaterThan(1);
    expect(drivingState.drawCalls).toBeLessThan(150);
    assertFiniteState(drivingState);
  });

  test('T3-02 (F6 × F15): Cycling DAY -> SUNSET -> NIGHT -> DAY updates lighting telemetry and HUD indicator synchronously', async () => {
    const phases: Array<{ target: TimeOfDay; pattern: RegExp }> = [
      { target: 'DAY', pattern: /day/i },
      { target: 'SUNSET', pattern: /sunset|golden/i },
      { target: 'NIGHT', pattern: /night/i },
    ];

    const observedHudTexts: string[] = [];
    for (const phase of phases) {
      const state = await cycleTimeOfDayTo(page, phase.target);
      const hud = await getHudSnapshot(page);
      expect(hud.rootExists).toBe(true);
      expect(hud.pointerEvents).toBe('none');
      expect(hud.text).toMatch(phase.pattern);
      observedHudTexts.push(hud.text);
      assertFiniteState(state);
    }

    const wrappedDay = await cycleTimeOfDayTo(page, 'DAY');
    expect(wrappedDay.timeOfDay).toBe('DAY');
    expect(new Set(observedHudTexts).size).toBe(3);
  });

  test('T3-03 (F1 × F4): Streamed 3x3 world chunks align with local OSM road graph and building geometry', async () => {
    const state = await waitFrames(page, 4);
    expect(state.world.activeChunks).toBeGreaterThan(0);
    expect(state.world.activeChunks).toBeLessThanOrEqual(9);
    expect(state.world.roadNodeCount).toBeGreaterThanOrEqual(25);
    expect(state.world.roadEdgeCount).toBeGreaterThanOrEqual(25);
    expect(state.world.buildingMeshes).toBeGreaterThan(0);
    expect(state.world.hasOcean).toBe(true);
    expect(state.world.hasSeawall).toBe(true);
    expect(state.world.streetlightInstances).toBeGreaterThan(0);
    assertFiniteState(state);
  });

  test('T3-04 (F4 × F7): Driving hijacked sedan along Marine Drive streams chunks within <=9 cap without physics stalls', async () => {
    const { state: startState } = await hijackArchetype(page, 'sedan');
    const startPos = startState.player.position;
    const startFrame = startState.frameCount;

    await holdKey(page, 'KeyW', 1500);
    const endState = await waitFrames(page, 4);

    expect(endState.frameCount).toBeGreaterThan(startFrame);
    expect(distanceXZ(startPos, endState.player.position)).toBeGreaterThan(3);
    expect(endState.world.activeChunks).toBeGreaterThan(0);
    expect(endState.world.activeChunks).toBeLessThanOrEqual(9);
    expect(endState.drawCalls).toBeLessThan(150);
    assertFiniteState(endState);
  });

  test('T3-05 (F4 × F8): Active vehicle movement preserves >=35 pooled AI traffic across all Mumbai archetypes', async () => {
    await hijackArchetype(page, 'taxi');
    await holdKeys(page, ['KeyW', 'KeyA'], 600);
    await holdKey(page, 'KeyW', 1200);
    const state = await waitFrames(page, 5);

    expect(state.traffic.activeCount).toBeGreaterThanOrEqual(35);
    const presentArchetypes = new Set(state.traffic.vehicles.map((v) => v.archetype));
    for (const archetype of TRAFFIC_VEHICLE_ARCHETYPES) {
      expect(
        presentArchetypes.has(archetype),
        `Expected ${archetype} in active AI traffic`
      ).toBe(true);
    }
    expect(state.world.activeChunks).toBeLessThanOrEqual(9);
    assertFiniteState(state);
  });

  test('T3-06 (F7 × F8): Blocking AI traffic triggers braking and horn feedback while player vehicle stays controllable', async () => {
    const { vehicleId: playerVehId, state: initialState } = await hijackArchetype(
      page,
      'sedan'
    );
    const aiTarget = pickMovingAiVehicle(initialState);
    expect(aiTarget).toBeDefined();
    if (!aiTarget) {
      throw new Error('Expected at least one AI vehicle in traffic');
    }

    const initialHornCount = aiTarget.hornCount;
    const obstacle = await placeObstacleAheadOfVehicle(page, aiTarget.id, 10);
    expect(obstacle).not.toBeNull();

    let observedBrakingOrHorn = false;
    for (let i = 0; i < 18; i += 1) {
      const s = await waitFrames(page, 5);
      const snap = findVehicleSnapshot(s, aiTarget.id);
      if (snap && (snap.isBraking || snap.hornCount > initialHornCount)) {
        observedBrakingOrHorn = true;
        break;
      }
    }
    expect(observedBrakingOrHorn).toBe(true);

    // Player vehicle remains independently controllable while AI yields
    await holdKey(page, 'KeyW', 600);
    const postDrive = await waitFrames(page, 3);
    const playerVeh = findVehicleSnapshot(postDrive, playerVehId);
    expect(playerVeh?.isPlayerControlled).toBe(true);
    expect(postDrive.player.speedKmh).toBeGreaterThan(0.5);

    await clearTestObstacles(page);
    assertFiniteState(postDrive);
  });

  test('T3-07 (F8 × F5): Hijacked player vehicle dropped into Arabian Sea splash-resets onto road keeping player alive', async () => {
    const { vehicleId, state: beforeState } = await hijackArchetype(page, 'taxi');
    const beforeSnap = findVehicleSnapshot(beforeState, vehicleId);
    const beforeResets = beforeSnap?.splashResetCount ?? 0;

    const moved = await moveVehicleToSea(page, vehicleId);
    expect(moved).toBe(true);

    let recoveredState = await waitFrames(page, 6);
    for (let i = 0; i < 15; i += 1) {
      const snap = findVehicleSnapshot(recoveredState, vehicleId);
      if (
        snap &&
        snap.splashResetCount > beforeResets &&
        snap.position[1] >= SPLASH_RESET_THRESHOLD_Y
      ) {
        break;
      }
      recoveredState = await waitFrames(page, 4);
    }

    const afterSnap = findVehicleSnapshot(recoveredState, vehicleId);
    expect(afterSnap).toBeDefined();
    expect(afterSnap?.splashResetCount).toBeGreaterThan(beforeResets);
    expect(afterSnap?.position[1]).toBeGreaterThanOrEqual(-0.5);
    expect(recoveredState.player.mode).toBe('IN_VEHICLE');
    expect(recoveredState.player.health).toBeGreaterThan(0);
    assertFiniteState(recoveredState);
  });
});

// ============================================================================
// Group 2: On-Foot Locomotion, Curb Autostep, Hijacking & HUD Pairs
// ============================================================================
test.describe('Tier 3 — Group 2: On-Foot, Hijacking, Vehicles & Weapon/HUD Pairs', () => {
  test.describe.configure({ mode: 'serial' });

  let page: Page;
  let purity: PurityGuardHandle;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    purity = attachPurityGuards(page);
    await bootMTown(page, { minFrames: 10 });
  });

  test.afterEach(async () => {
    await resetSharedExplorationState(page);
    purity.assertClean();
    purity.reset();
  });

  test.afterAll(async () => {
    purity.detach();
    await page.close();
  });

  test('T3-08 (F9 × F10): Sprint and jump on foot then E-key hijack transitions cleanly to IN_VEHICLE without airborne lock', async () => {
    const start = await waitFrames(page, 3);
    expect(start.player.mode).toBe('ON_FOOT');
    expect(start.player.grounded).toBe(true);

    await holdKeys(page, ['ShiftLeft', 'KeyW'], 500);
    await pressKey(page, 'Space', 100);
    let landed = await waitFrames(page, 18);
    for (let i = 0; i < 10 && !landed.player.grounded; i += 1) {
      landed = await waitFrames(page, 5);
    }
    expect(landed.player.grounded).toBe(true);

    const { vehicleId, state: hijacked } = await hijackArchetype(page, 'taxi');
    expect(hijacked.player.mode).toBe('IN_VEHICLE');
    expect(hijacked.player.vehicleId).toBe(vehicleId);

    await holdKey(page, 'KeyW', 600);
    const driven = await waitFrames(page, 3);
    expect(driven.player.speedKmh).toBeGreaterThan(1);
    assertFiniteState(driven);
  });

  test('T3-09 (F9 × F12): On-foot sprint, jump, and promenade step movement combine cleanly with OTS aiming and weapon slots', async () => {
    const s2 = await selectWeaponSlot(page, 2);
    expect(s2.player.weaponSlot).toBe(2);

    const aimingState = await startAiming(page);
    expect(aimingState.player.isAiming).toBe(true);

    const beforePos = aimingState.player.position;
    await holdKeys(page, ['ShiftLeft', 'KeyW'], 500);
    const afterWalk = await waitFrames(page, 3);
    expect(distanceXZ(beforePos, afterWalk.player.position)).toBeGreaterThan(0.5);

    const s3 = await selectWeaponSlot(page, 3);
    expect(s3.player.weaponSlot).toBe(3);

    const unAimed = await stopAiming(page);
    expect(unAimed.player.isAiming).toBe(false);
    assertFiniteState(unAimed);
  });

  test('T3-10 (F10 × F7 bus): Bounds-based E hijack of BEST Double-Decker bus, driving, and safe exterior exit', async () => {
    const { vehicleId, state: inBus } = await hijackArchetype(page, 'bus');
    const busSnap = findVehicleSnapshot(inBus, vehicleId);
    expect(busSnap?.archetype).toBe('bus');
    expect(busSnap?.wheelCount).toBe(4);
    expect(busSnap?.wheelWorldPositions.length).toBe(4);

    await holdKey(page, 'KeyW', 900);
    const driving = await waitFrames(page, 4);
    expect(driving.player.speedKmh).toBeGreaterThan(0.5);

    const exited = await ensurePlayerMode(page, 'ON_FOOT');
    expect(exited.player.vehicleId).toBeNull();
    expect(exited.player.position[1]).toBeGreaterThanOrEqual(-0.5);

    const busAfterExit = findVehicleSnapshot(exited, vehicleId);
    if (busAfterExit) {
      expect(distanceXZ(exited.player.position, busAfterExit.position)).toBeGreaterThan(0.5);
    }
    assertFiniteState(exited);
  });

  test('T3-11 (F10 × F7 rickshaw): Hijacking 3-wheel Auto-Rickshaw, handbrake steering, and clean exit', async () => {
    const { vehicleId, state: inRickshaw } = await hijackArchetype(page, 'rickshaw');
    const rickshawSnap = findVehicleSnapshot(inRickshaw, vehicleId);
    expect(rickshawSnap?.archetype).toBe('rickshaw');
    expect(rickshawSnap?.wheelCount).toBe(3);
    expect(rickshawSnap?.wheelWorldPositions.length).toBe(3);

    await holdKey(page, 'KeyW', 700);
    await holdKeys(page, ['KeyW', 'KeyD', 'Space'], 500);
    const drifted = await waitFrames(page, 4);
    const snapAfter = findVehicleSnapshot(drifted, vehicleId);
    expect(snapAfter?.wheelWorldPositions.length).toBe(3);
    expect(distanceXZ(inRickshaw.player.position, drifted.player.position)).toBeGreaterThan(
      0.5
    );

    const exited = await ensurePlayerMode(page, 'ON_FOOT');
    expect(exited.player.mode).toBe('ON_FOOT');
    assertFiniteState(exited);
  });

  test('T3-12 (F12 × F15): Weapon slot switching 1-4 while aiming syncs HUD weapon label and Unarmed fires zero shots', async () => {
    const slots: Array<{ slot: WeaponSlot; pattern: RegExp }> = [
      { slot: 1, pattern: /unarmed|fist|none/i },
      { slot: 2, pattern: /pistol/i },
      { slot: 3, pattern: /rifle/i },
      { slot: 4, pattern: /rpg/i },
    ];

    const aimState = await startAiming(page);
    expect(aimState.player.isAiming).toBe(true);

    const baselineShots = aimState.combat.shotsFired;
    const hudStrings: string[] = [];

    for (const entry of slots) {
      const s = await selectWeaponSlot(page, entry.slot);
      expect(s.player.weaponSlot).toBe(entry.slot);
      const hud = await getHudSnapshot(page);
      expect(hud.text).toMatch(entry.pattern);
      hudStrings.push(hud.text);
    }
    expect(new Set(hudStrings).size).toBe(4);

    // Slot 1 Unarmed must not increment shotsFired
    await selectWeaponSlot(page, 1);
    await clickMouseButton(page, 'left');
    const afterUnarmed = await waitFrames(page, 3);
    expect(afterUnarmed.combat.shotsFired).toBe(baselineShots);

    await stopAiming(page);
    assertFiniteState(afterUnarmed);
  });
});

// ============================================================================
// Group 3: Combat, Crowd Panic, Explosions, Police Pursuit & Night Perf
// ============================================================================
test.describe('Tier 3 — Group 3: Combat, Crowds, Explosions, Police & Night Perf Pairs', () => {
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

  test('T3-13 (F11 × F12): Aiming and firing Assault Rifle near promenade pedestrians triggers FLEE crowd panic', async () => {
    const start = await waitFrames(page, 4);
    expect(start.crowds.activeCount).toBeGreaterThanOrEqual(75);
    expect(
      start.crowds.strollingCount + start.crowds.fleeingCount + start.crowds.ragdollCount
    ).toBe(start.crowds.activeCount);

    const pedPos = await getNearestPedestrianPos(page);
    expect(pedPos).not.toBeNull();
    if (pedPos) {
      await aimCameraAt(page, [pedPos[0], pedPos[1] + 1.0, pedPos[2]]);
    }

    await selectWeaponSlot(page, 3);
    await startAiming(page);
    await page.mouse.down({ button: 'left' });
    await page.waitForTimeout(350);
    await page.mouse.up({ button: 'left' });
    await stopAiming(page);

    const afterFire = await waitFrames(page, 8);
    expect(afterFire.combat.shotsFired).toBeGreaterThan(start.combat.shotsFired);
    expect(afterFire.crowds.fleeingCount + afterFire.crowds.ragdollCount).toBeGreaterThan(0);
    expect(
      afterFire.crowds.strollingCount +
        afterFire.crowds.fleeingCount +
        afterFire.crowds.ragdollCount
    ).toBe(afterFire.crowds.activeCount);
    assertFiniteState(afterFire);
  });

  test('T3-14 (F6 × F11): NIGHT mode with active panicking promenade crowds stays under <150 draw calls', async () => {
    const nightState = await cycleTimeOfDayTo(page, 'NIGHT');
    const pedPos = await getNearestPedestrianPos(page);
    if (pedPos) {
      await aimCameraAt(page, [pedPos[0], pedPos[1] + 1.0, pedPos[2]]);
    }
    await selectWeaponSlot(page, 2);
    await startAiming(page);
    await clickMouseButton(page, 'left');
    await stopAiming(page);

    const panickedNight = await waitFrames(page, 8);
    expect(panickedNight.timeOfDay).toBe('NIGHT');
    expect(panickedNight.lighting.streetlightEmissive).toBeGreaterThan(0);
    expect(panickedNight.crowds.activeCount).toBeGreaterThanOrEqual(75);
    expect(
      panickedNight.crowds.fleeingCount + panickedNight.crowds.ragdollCount
    ).toBeGreaterThan(0);
    expect(panickedNight.drawCalls).toBeLessThan(150);
    expect(nightState.world.streetlightInstances).toBeGreaterThan(0);
    assertFiniteState(panickedNight);
  });

  test('T3-15 (F11 × F13): RPG detonation near traffic and crowds damages vehicle and triggers crowd reaction', async () => {
    await cycleTimeOfDayTo(page, 'DAY');
    const near = await teleportPlayerNearVehicle(page);
    expect(near).not.toBeNull();
    if (!near) {
      throw new Error('Expected nearby vehicle for RPG test');
    }

    await placeObstacleAheadOfVehicle(page, near.vehicleId, 5);
    const initialState = await waitFrames(page, 2);
    const initialSnap = findVehicleSnapshot(initialState, near.vehicleId);
    if (initialSnap) {
      await aimCameraAt(page, [
        initialSnap.position[0],
        initialSnap.position[1] + 0.2,
        initialSnap.position[2],
      ]);
    }
    // Back away along camera line-of-sight to avoid self-blast before firing RPG
    await holdKey(page, 'KeyS', 650);
    await selectWeaponSlot(page, 4);
    await startAiming(page);

    const preFire = await waitFrames(page, 2);
    const targetSnap = findVehicleSnapshot(preFire, near.vehicleId);
    const targetHpBefore = targetSnap?.hp ?? 100;
    const targetPos: Vec3Tuple = targetSnap
      ? [targetSnap.position[0], targetSnap.position[1] + 0.2, targetSnap.position[2]]
      : [preFire.player.position[0], preFire.player.position[1] + 0.2, preFire.player.position[2] - 8];

    await aimCameraAt(page, targetPos);
    await waitFrames(page, 2);
    await clickMouseButton(page, 'left', 100);
    await stopAiming(page);

    let postBlast = await waitFrames(page, 4);
    for (let i = 0; i < 20; i += 1) {
      if (postBlast.combat.explosionsCount > preFire.combat.explosionsCount) {
        break;
      }
      postBlast = await waitFrames(page, 4);
    }

    expect(postBlast.combat.rocketsFired).toBeGreaterThan(preFire.combat.rocketsFired);
    expect(postBlast.combat.explosionsCount).toBeGreaterThan(
      preFire.combat.explosionsCount
    );
    const targetAfter = findVehicleSnapshot(postBlast, near.vehicleId);
    if (targetAfter) {
      expect(targetAfter.hp).toBeLessThanOrEqual(targetHpBefore);
    }
    expect(
      postBlast.crowds.fleeingCount + postBlast.crowds.ragdollCount
    ).toBeGreaterThan(0);
    assertFiniteState(postBlast);
  });

  test('T3-16 (F3 × F13): RPG impact against procedural-fallback rickshaw preserves 3-wheel validity without NaN', async () => {
    const nearRickshaw = await teleportPlayerNearVehicle(page, 'rickshaw');
    expect(nearRickshaw).not.toBeNull();
    if (!nearRickshaw) {
      throw new Error('Expected a rickshaw in traffic');
    }

    await placeObstacleAheadOfVehicle(page, nearRickshaw.vehicleId, 4);
    const initialState = await waitFrames(page, 2);
    const initialRick = findVehicleSnapshot(initialState, nearRickshaw.vehicleId);
    if (initialRick) {
      await aimCameraAt(page, [
        initialRick.position[0],
        initialRick.position[1] + 0.7,
        initialRick.position[2],
      ]);
    }
    await holdKey(page, 'KeyS', 700);
    const preFire = await waitFrames(page, 4);
    const rickSnap = findVehicleSnapshot(preFire, nearRickshaw.vehicleId);
    expect(rickSnap?.wheelCount).toBe(3);

    if (rickSnap) {
      await aimCameraAt(page, [
        rickSnap.position[0],
        rickSnap.position[1] + 0.7,
        rickSnap.position[2],
      ]);
    }
    await selectWeaponSlot(page, 4);
    await startAiming(page);
    await clickMouseButton(page, 'left', 100);
    await stopAiming(page);

    let postBlast = await waitFrames(page, 6);
    for (let i = 0; i < 20; i += 1) {
      if (postBlast.combat.explosionsCount > preFire.combat.explosionsCount) {
        break;
      }
      postBlast = await waitFrames(page, 4);
    }

    const postRick = findVehicleSnapshot(postBlast, nearRickshaw.vehicleId);
    if (postRick) {
      expect(postRick.wheelCount).toBe(3);
      expect(postRick.wheelWorldPositions.length).toBe(3);
    }
    expect(postBlast.assets.proceduralFallbacks.length).toBeGreaterThan(0);
    assertFiniteState(postBlast);
  });

  test('T3-17 (F13 × F14): Repeated RPG/combat crimes escalate wantedStars >= 1 and spawn pursuing Police Jeeps', async () => {
    await selectWeaponSlot(page, 4);
    for (let shot = 0; shot < 2; shot += 1) {
      const vehId = await getNearestTrafficVehicleId(page);
      const s = await waitFrames(page, 2);
      const snap = vehId ? findVehicleSnapshot(s, vehId) : undefined;
      if (snap && distance3D(s.player.position, snap.position) > 6) {
        await aimCameraAt(page, [
          snap.position[0],
          snap.position[1] + 0.8,
          snap.position[2],
        ]);
      }
      await startAiming(page);
      await clickMouseButton(page, 'left', 100);
      await stopAiming(page);
      await waitFrames(page, 18);
    }

    let pursued = await waitFrames(page, 6);
    for (let i = 0; i < 15; i += 1) {
      if (pursued.police.wantedStars >= 1 && pursued.police.activeUnits >= 1) {
        break;
      }
      pursued = await waitFrames(page, 5);
    }

    expect(pursued.police.wantedStars).toBeGreaterThanOrEqual(1);
    expect(pursued.police.wantedStars).toBeLessThanOrEqual(5);
    expect(pursued.police.heat).toBeGreaterThan(0);
    expect(pursued.police.activeUnits).toBeGreaterThanOrEqual(1);
    expect(pursued.police.units.length).toBe(pursued.police.activeUnits);
    assertFiniteState(pursued);
  });

  test('T3-18 (F10 × F14): Hijacking a pursuing Mumbai Police Jeep keeps wanted pursuit system consistent', async () => {
    let state = await waitFrames(page, 4);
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

    expect(state.police.activeUnits).toBeGreaterThanOrEqual(1);
    const { vehicleId, state: insidePolice } = await hijackArchetype(page, 'police');
    expect(insidePolice.player.mode).toBe('IN_VEHICLE');
    expect(insidePolice.player.vehicleId).toBe(vehicleId);

    await holdKey(page, 'KeyW', 700);
    const drivingPolice = await waitFrames(page, 4);
    expect(drivingPolice.player.speedKmh).toBeGreaterThan(0.5);
    expect(drivingPolice.police.units.length).toBe(drivingPolice.police.activeUnits);
    assertFiniteState(drivingPolice);
  });

  test('T3-19 (F14 × F6 × F16): Active Police pursuit across DAY -> SUNSET -> NIGHT maintains <150 draw calls and clean HUD', async () => {
    let start = await waitFrames(page, 3);
    if (start.police.wantedStars < 1 || start.police.activeUnits < 1) {
      await selectWeaponSlot(page, 3);
      await startAiming(page);
      await page.mouse.down({ button: 'left' });
      await page.waitForTimeout(450);
      await page.mouse.up({ button: 'left' });
      await stopAiming(page);
      for (let i = 0; i < 15; i += 1) {
        start = await waitFrames(page, 5);
        if (start.police.wantedStars >= 1 && start.police.activeUnits >= 1) {
          break;
        }
      }
    }
    expect(start.police.wantedStars).toBeGreaterThanOrEqual(1);
    expect(start.police.activeUnits).toBeGreaterThanOrEqual(1);

    for (const tod of ['DAY', 'SUNSET', 'NIGHT'] as const) {
      const todState = await cycleTimeOfDayTo(page, tod);
      const settled = await waitFrames(page, 4);
      const hud = await getHudSnapshot(page);
      expect(hud.rootExists).toBe(true);
      expect(hud.text.length).toBeGreaterThan(0);
      expect(settled.traffic.activeCount).toBeGreaterThanOrEqual(35);
      expect(settled.crowds.activeCount).toBeGreaterThanOrEqual(75);
      expect(settled.drawCalls).toBeLessThan(150);
      expect(todState.timeOfDay).toBe(tod);
      assertFiniteState(settled);
    }
  });
});
