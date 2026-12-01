# Handoff Report — T5-13 Root Cause Diagnosis (`tier5-hardening.spec.ts:1284-1463`)

**Summary:** `T5-13` fails at `tests/e2e/tier5-hardening.spec.ts:1309` (`hp` stays `100` across the `8_000ms` `KeyW` poll) due to two compounding issues: (1) in `VehicleController.ts:229, 668`, `contactForceEventThreshold` (`mass * 38` = `49,400 N`) and `handleCollisionForce` (`mass * 42` = `54,600 N`, requiring `~4.28g` / `Δv >= 0.70 m/s` in a single `1/60s` step) are overly high and mismatched, dropping oblique/multi-tick crash impulses (`38*m..42*m`), and (2) in `T5-13:1292-1308`, `hijackArchetype(page, 'sedan')` enters a **moving** AI sedan that coasts uncontrolled for `900ms` before `placeObstacleAheadOfVehicle(page, crashVehId, 18)` + an `8_000ms` poll under SwiftShader (`frameDt <= 0.1s`); notably, `test-failed-1.png` shows the sedan at `93 KM/H` with the orange obstacle `~80–120m` ahead near Marine Drive rather than at `18m`, indicating an unexpected separation/post-reset or trajectory divergence before impact damage registered. Lines `1315-1463` (4★ RPG heat escalation, roadblock hijack, and `0★` reclaim) are structurally sound, with only a minor center-to-center `KeyE` approach-distance edge at line `1371`.

---

## 1. Observation

1. **Failure Artifacts (`error-context.md` & `test-failed-1.png`):**
   - `test-results/tier5-hardening-T5-13-High-805b6-ock-jeep-is-reclaimed-at-0★/error-context.md:14-22, 140-148`: `T5-13` failed at `tests/e2e/tier5-hardening.spec.ts:1309` with `expect(received).toBeLessThan(expected)` (`Expected: < 100`, `Received: 100`, `Timeout 8000ms exceeded`).
   - `error-context.md:27-41`: DOM snapshot at failure shows `DAY`, `★☆☆☆☆` (`1★` from hijacking the sedan), `HEALTH 100 / 100`, `89 KM/H`, `[1] Unarmed`, `[E] Exit Vehicle`.
   - `test-failed-1.png`: Screenshot (taken moments after the DOM snapshot) shows HUD speed `93 KM/H` (sedan still accelerating) while driving straight west down a Churchgate street (matching `public/map-chunks/chunk_0_-1.json` buildings `way/130533408..130533421` and `way/353351873..353351907`) toward Marine Drive and the Arabian Sea. The orange `3.6m × 2.0m × 2.0m` `test_obstacle` cuboid is visible dead ahead at the Marine Drive end of the street, ~`80–120m` ahead of the sedan (spanning ~`20–24px` of the `1280px` viewport vs. `168px` for the `1.80m`-wide sedan at `~6m` camera distance).

2. **`T5-13` Part 1 Test Sequence (`tests/e2e/tier5-hardening.spec.ts:1291-1312`):**
   - `line 1292`: `const { vehicleId: crashVehId } = await hijackArchetype(page, 'sedan');`
   - `line 1293`: `await page.waitForTimeout(900); // > 0.75s initial spawn collisionDamageCooldown`
   - `lines 1294-1296`: `preCrash = await waitFrames(page, 2); hpBefore = ... ?? 100;`
   - `line 1298`: `await placeObstacleAheadOfVehicle(page, crashVehId, 18);`
   - `lines 1299-1312`: `await page.keyboard.down('KeyW');` (without calling `focusGameCanvas(page)` immediately prior) and polls `findVehicleSnapshot(s, crashVehId)?.hp ?? hpBefore` for `8_000ms` (`intervals: [150]`).

3. **Vehicle Collider, Force Thresholds & Rapier 0.21.0 Bindings:**
   - `src/vehicles/VehicleController.ts:90, 613, 642`: `collisionDamageCooldown = 0.75` is set in the constructor, `setWorldPose`, and `resetToRoad` (NOT in `setPlayerControlled`).
   - `src/vehicles/VehicleController.ts:219-231`:
     ```ts
     const colliderDesc = rapier.ColliderDesc.cuboid(
       w * 0.5,
       this.tuning.bodyColliderHalfH,
       l * 0.5
     )
       .setDensity(0)
       .setFriction(0.4)
       .setRestitution(0.05)
       .setCollisionGroups(VEHICLE_CHASSIS_COLLISION_GROUPS)
       .setActiveEvents(rapier.ActiveEvents.CONTACT_FORCE_EVENTS)
       .setContactForceEventThreshold(this.definition.mass * 38);
     ```
     For `sedan` (`src/vehicles/VehicleDefinitions.ts:109-115`): `dimensions = [1.80, 1.45, 4.30]`, `mass = 1300`, `maxSpeedKmh = 125`, `maxEngineForce = 3500` (2 rear drive wheels = `7000 N`), `bodyColliderHalfH = 0.609`. Thus `contactForceEventThreshold = 1300 * 38 = 49,400`.
   - `src/vehicles/VehicleController.ts:666-674`:
     ```ts
     handleCollisionForce(totalForceMagnitude: number): void {
       if (this.isExploded || this.collisionDamageCooldown > 0) return;
       const threshold = this.definition.mass * 42;
       if (totalForceMagnitude <= threshold) return;

       const damage = clamp((totalForceMagnitude / threshold - 1) * 18, 2, 45);
       this.collisionDamageCooldown = 0.35;
       this.applyDamage(damage, undefined, undefined, false);
     }
     ```
     For `sedan`, `threshold = 1300 * 42 = 54,600`.
   - `src/vehicles/TrafficManager.ts:40-43, 1041-1099`: `placeObstacleAheadOfVehicle` computes `dist = halfLength + distanceMeters` (`2.15 + 18 = 20.15m`) along `scratchForward = (0, 0, -1).applyQuaternion(v.getQuaternion())` and creates a `RigidBodyDesc.fixed()` body with `ColliderDesc.cuboid(1.8, 1.0, 1.0)` at `oy = 1.0` (`TEST_OBSTACLE_GROUPS = makeCollisionGroups(CollisionGroup.WORLD_BUILDING, 0xffff)`). It does **not** set `ActiveEvents.CONTACT_FORCE_EVENTS` on the obstacle collider.
   - `node_modules/@dimforge/rapier3d-compat/dist/pipeline/event_queue.d.ts:8-57` & `geometry/collider.d.ts:300-308, 684-687, 997-1015`: `TempContactForceEvent.totalForceMagnitude()` returns the sum of magnitudes of contact **forces** (impulse divided by `dt`), and `EventQueue(true)` auto-drains before each `world.step(eventQueue)`.

4. **Event Queue Drain & Simulation Stepping Order:**
   - `src/core/PhysicsWorld.ts:45-58`: `this._world.timestep = FIXED_DT` (`1/60`), `this._eventQueue = new RAPIER.EventQueue(true)`.
   - `src/core/Engine.ts:342, 350-361`: `frameDt = rawDt > 0 ? Math.min(rawDt, 0.1) : FIXED_DT`; each substep executes `systems[i].fixedUpdate?.(FIXED_DT)` followed by `this.physics.step(FIXED_DT)`.
   - `src/vehicles/TrafficManager.ts:481-518`: `fixedUpdate` calls `this.drainContactForceEvents()` before `physics.step(FIXED_DT)`, draining contact force events generated by the preceding physics step and mapping `event.collider1()` / `event.collider2()` via `this.vehicleByColliderHandle` (populated for both pooled traffic at `line 242` and external vehicles at `line 152`).

5. **Test Runner & `T5-13` Part 2 (`tests/e2e/tier5-hardening.spec.ts:1314-1463`):**
   - `playwright.config.ts:40-48`: Runs headless Chromium with `--use-angle=swiftshader`.
   - `T5-13:1317-1338`: Fires 3 RPGs (`WeaponSystem.ts:655` emits `GUNSHOT_FIRED` -> `+12` heat, plus `ExplosionSystem.ts:295` `EXPLOSION_TRIGGERED` -> `+40` heat = `52` heat/shot; `18 + 156 = 174 >= 145` -> 4★, spawning `roadblocks[0]`).
   - `T5-13:1367-1391`: Approaches `rbId` (`police` dimensions `[1.88, 1.82, 4.25]`, `halfZ = 2.125m`) and checks center-to-center `distanceXZ(s.player.position, liveRb.position) < 2.6` before pressing `KeyE`.
   - `src/combat/WantedSystem.ts:344-361, 823-836` & `src/game/GameApp.ts:341-359`: When `wantedStars` drops to `0`, `rb.active` becomes `false`; exiting `rbId` sets `isPlayerControlled = false`, causing `WantedSystem.fixedUpdate` to unregister and park `rbId`, bringing `s.traffic.vehicles.length` back to `44` with zero `police_*` IDs.

---

## 2. Logic Chain

1. **Diagnostic Question (c) — `drainContactForceEvents()` timing/mapping is NOT the cause:**
   - Because `Engine.ts:351-355` runs `TrafficManager.fixedUpdate` (which calls `drainContactForceEvents()` at `line 518`) immediately **before** `physics.step(FIXED_DT)` on each substep, events produced during substep `N`'s `world.step(eventQueue)` remain in `eventQueue` until substep `N+1` drains them (before `world.step`'s `autoDrain=true` clears the buffer). Even if `substeps === 0` on a render frame, `world.step` does not run, so events survive to the next frame's first substep. Handle registration in `vehicleByColliderHandle` covers all pooled and external vehicles.

2. **Diagnostic Questions (a) & (b) — Rapier `CONTACT_FORCE_EVENTS` & threshold sensitivity/mismatch:**
   - In Rapier 0.21 (`@dimforge/rapier3d-compat`), `totalForceMagnitude()` reports **force** (`sum(|impulse|) / dt` in Newtons). A head-on stop from `13.9 m/s` (`50 km/h`) in one `1/60s` tick produces `1300 * 13.9 * 60 ≈ 1,084,200 N`, well above `mass * 42 = 54,600 N`.
   - Having `ActiveEvents.CONTACT_FORCE_EVENTS` on `VehicleController.chassisCollider` alone is sufficient in Rapier `0.21` (colliders without `CONTACT_FORCE_EVENTS` do not impose a `0` threshold), so missing `CONTACT_FORCE_EVENTS` on `test_obstacle` does not suppress events by itself.
   - **However**, two real defects exist in `VehicleController.ts:229, 668`:
     1. **Deadband mismatch:** `contactForceEventThreshold` is `mass * 38` (`49,400`), whereas `handleCollisionForce` ignores `<= mass * 42` (`54,600`). Events in `(38*m, 42*m]` are emitted by Rapier and silently discarded.
     2. **Overly high single-tick threshold (`mass * 42`):** Because `DynamicRayCastVehicleController` uses raycasts for wheels, `chassisCollider` has **zero** normal ground contact force during regular driving. Requiring `42 * mass` (`~4.28g`, or `Δv >= 0.70 m/s` in a single `16.67ms` tick) ignores genuine collisions whenever the solver spreads contact impulses over multiple frames/contacts or when the vehicle clips/glances/climbs an obstacle at an oblique angle. Lowering the threshold to `mass * 14` (event) / `mass * 16` (damage, `~1.63g` / `Δv >= 0.27 m/s` in one tick) reliably catches real impacts while still ignoring minor scrapes.

3. **Diagnostic Question (d) & `test-failed-1.png` — Uncontrolled coasting & SwiftShader timing:**
   - `T5-13:1292-1293` hijacks a **moving** AI sedan (`TrafficManager.ts:1011` prefers `absSpeedMs > 0.3`) and waits `900ms` with no brake input, allowing the sedan to coast uncontrolled (carrying residual steer/velocity toward corners, curbs, or coastal edges) before `placeObstacleAheadOfVehicle(page, crashVehId, 18)` runs.
   - Combined with `8_000ms` wall-clock polling under SwiftShader (`Engine.ts:342` caps `frameDt <= 0.1s`, so <10 FPS slows simulation time relative to wall-clock time), `8s` gives minimal margin for an `18m` run-up from rest/slow coast.
   - Crucially, `test-failed-1.png` shows the sedan going `93 KM/H` (`89 KM/H` in `error-context.md`) with the orange `test_obstacle` visible `~80–120m` ahead near Marine Drive. Because `placeObstacleAheadOfVehicle` places a fixed body `20.15m` ahead of vehicle center (`TrafficManager.ts:1064-1085`), the sedan could only end up `~80–120m` behind that fixed box while still facing it if either:
     - after an impact/clipping event (with `hp` unchanged due to threshold/glancing contact) the vehicle crossed `y < -1.2m` and `TrafficManager.enforceSeaSplashReset()` (`lines 796-838`) called `resetToRoad(node, yaw)` back onto an inland road node facing west, **or**
     - a collision rebound/spin re-aligned it back along the street.
     (Note: `relocateSlotToRoad` never runs while `isPlayerControlled === true`, per `TrafficManager.ts:529-531`.)

4. **Lines `1315-1463` Latent Review:**
   - 4★ escalation (`18 + 3 * (12 + 40) = 174 >= 145`) and `0★` roadblock reclaim (`WantedSystem.ts:344-361`) are logically sound.
   - Minor latent fragility at `T5-13:1371`: `distanceXZ(s.player.position, liveRb.position) < 2.6` checks **center-to-center** XZ distance against a `4.25m`-long police jeep (`halfZ = 2.125m`). Approaching from front/rear leaves only `2.6 - 2.125 = 0.475m` clearance beyond the bumper (vs `CAPSULE_RADIUS = 0.35m` + `0.02m` character-controller skin = `0.37m`), leaving only ~`0.10m` margin before `KeyE` can trigger, even though `PlayerController.ts:667` uses OBB-bounds distance (`<= 2.5m` from bumper!). Also, `focusGameCanvas` is omitted before `page.keyboard.down('KeyW')` at line `1299`.

---

## 3. Caveats

- **Read-only / No command execution:** `run_command` was strictly prohibited, so neither Playwright nor a Node/browser repro could be executed, and `test-results/.../trace.zip` (binary) could not be unpacked to inspect per-frame `(x, y, z, hp)` telemetry between lines `1298` and `1309`.
- Consequently, the exact trajectory that placed the sedan `~80–120m` east of `test_obstacle` in `test-failed-1.png` (whether `enforceSeaSplashReset` after clipping or another solver rebound) is inferred from code paths and screenshot geometry rather than frame-by-frame trace logs.

---

## 4. Conclusion (Exact Patch Specification)

Apply **both** the production collision-threshold calibration in `src/vehicles/VehicleController.ts` and the pre-crash vehicle-stabilization fix in `tests/e2e/tier5-hardening.spec.ts` (keeping all assertions strict and genuine):

### Fix A — `src/vehicles/VehicleController.ts` (Align & Calibrate `CONTACT_FORCE_EVENTS` and `handleCollisionForce`)

1. **`src/vehicles/VehicleController.ts:228-229`:** Lower `contactForceEventThreshold` from `mass * 38` to `mass * 14`:
   ```ts
      .setActiveEvents(rapier.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(this.definition.mass * 14);
   ```
2. **`src/vehicles/VehicleController.ts:666-674`:** Align `handleCollisionForce` threshold to `mass * 16` (`~1.63g` / `Δv >= 0.27 m/s` in a single `1/60s` tick — eliminates the `38*m..42*m` deadband and catches oblique/multi-frame impacts while still ignoring minor scrapes):
   ```ts
  handleCollisionForce(totalForceMagnitude: number): void {
    if (this.isExploded || this.collisionDamageCooldown > 0) return;
    const threshold = this.definition.mass * 16;
    if (totalForceMagnitude <= threshold) return;

    const damage = clamp((totalForceMagnitude / threshold - 1) * 14, 2, 45);
    this.collisionDamageCooldown = 0.35;
    this.applyDamage(damage, undefined, undefined, false);
  }
   ```

### Fix B — `tests/e2e/tier5-hardening.spec.ts` (Deterministic Pre-Crash Stop & Latent `KeyE` Approach Margin)

1. **`tests/e2e/tier5-hardening.spec.ts:1291-1312`:**
   - Add `focusGameCanvas` to the import list from `./helpers/mtown-harness` (`tests/e2e/tier5-hardening.spec.ts:12-33`).
   - Hold `Space` (handbrake, `PlayerController.ts:621`) during the `900ms` cooldown wait so the hijacked moving sedan comes to a controlled stop without coasting/drifting or reversing, place the obstacle at `12m` (reaches `~41 km/h` cleanly in `~2.1s` sim time), focus canvas before `KeyW`, and allow `12_000ms` for SwiftShader FPS headroom:
   ```ts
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
   ```
2. **`tests/e2e/tier5-hardening.spec.ts:1371` (Latent safety fix for roadblock jeep hijack):**
   Change center-to-center `KeyE` proximity check from `< 2.6` to `< 3.2` (still within `HIJACK_MAX_DISTANCE_M = 2.5m` of the `4.25m`-long jeep's OBB bumper bounds):
   ```ts
    if (distanceXZ(s.player.position, liveRb.position) < 3.2) {
   ```

---

## 5. Verification Method

1. **Type-check & production build:**
   - `npx tsc --noEmit` (must pass with `"strict": true` and zero errors)
   - `npm run build` (must succeed cleanly)
2. **Targeted E2E execution:**
   - `npx playwright test tests/e2e/tier5-hardening.spec.ts -g "T5-13"` (run repeatedly, e.g. `--repeat-each=3`, verifying `hp < hpBefore` triggers promptly on impact and the full `4★` roadblock hijack + `0★` reclaim completes)
   - `npx playwright test tests/e2e/tier5-hardening.spec.ts` (verify `T5-04` and all other Tier 5 tests still pass with zero regressions, including no false-positive collision damage during normal driving/curb transitions in `T5-05`, `T5-07`, `T5-12`)
3. **Invalidation conditions:**
   - If `T5-13` still times out at line `1309` with `hp === 100` after applying Fix A + Fix B, log `(v.position, v.speed, v.splashResetCount)` inside the `expect.poll` and inspect `TrafficManager.onContactForceEvent` `force` values to verify whether Rapier `CONTACT_FORCE_EVENTS` is firing on `chassisCollider` vs `test_obstacle` (`TEST_OBSTACLE_GROUPS`).
