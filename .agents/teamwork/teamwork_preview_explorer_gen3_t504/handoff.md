# Handoff Report — T5-04 Root Cause Diagnosis (`tier5-hardening.spec.ts:485-680`)

**Summary:** `T5-04` times out at line 546 (`25,000ms` poll for a non-exploded vehicle within `9.5m` of `t1`) because (1) civilian traffic behind `t1` brakes to a halt at center-to-center distance `>= 12.23m–12.95m` (`> 9.5m`) and freezes while `test_obstacle_1` is mounted, and (2) the 1★ pursuing Police Jeep (`police_unit_0`) switches blindly to straight-line `useDirectRam` inside `40m` (or `playerOffRoadDist > 22m`) without building line-of-sight or forward obstacle avoidance, wedging against city buildings within `40–80m`. Secondary deterministic pitfalls also exist in `T5-04` lines 549–579 (passing-vehicle drift during `KeyS` backoff) and lines 583–610 (shooting moving `t3` for `~1.3s` without stopping it first).

---

## 1. Observation

1. **Failure Artifacts (`error-context.md` & `test-failed-1.png`):**
   - `test-results/tier5-hardening-Tier-5-—-S-650cd-CharredDirectTint-isolation/error-context.md:14-22, 143-146`: `T5-04` failed at `tests/e2e/tier5-hardening.spec.ts:546` with `Timeout 25000ms exceeded while waiting on the predicate`.
   - `error-context.md:27-40` & `test-failed-1.png`: At timeout, HUD displays `DAY`, `★☆☆☆☆` (1 wanted star), `HEALTH 100 / 100`, `[2] Pistol`, `[E] Enter Kaali-Peeli Taxi`. In the 3D scene, smoking `t1` (`Kaali-Peeli Taxi`) is stopped next to the orange cuboid `test_obstacle_1` on an inland street surrounded by buildings, with zero other vehicles visible near `t1`.

2. **`T5-04` Test Flow (`tests/e2e/tier5-hardening.spec.ts:485-645`):**
   - Lines `489-494`: `t1 = await teleportPlayerNearVehicle(page, 'taxi')`, followed by `placeObstacleAheadOfVehicle(page, t1.vehicleId, 4)`.
   - Lines `495-514`: Fires Pistol (`slot 2`, `damage = 30` per `src/combat/WeaponSystem.ts:38`) 2–3 times at `t1` (`maxHp = 100` per `src/vehicles/VehicleDefinitions.ts:49`) until `0 < snap.hp <= 45`.
   - Lines `525-546`: Polls `s.traffic.vehicles.find((v) => v.id !== t1.vehicleId && !v.isExploded && distanceXZ(v.position, s1.position) < 9.5)` for `25_000 ms`.
   - Lines `549-579`: After finding `neighborId`, runs `await holdKey(page, 'KeyS', 750)`, `await selectWeaponSlot(page, 4)`, `await waitFrames(page, 3)`, aims at `s1Target.position[1] + 0.6`, fires RPG, asserts `explosionsCount >= expBefore + 2`, `postT1.isExploded === true`, and `postNeighbor.hp < postNeighbor.maxHp || postNeighbor.isExploded`.
   - Lines `583-610` (Step 3): Calls `t3 = await teleportPlayerNearVehicle(page, 'taxi')`, then shoots `t3` 3–4 times (`waitFrames(2)` + `clickMouseButton('left', 70)` + `waitForTimeout(320)` per shot) **without** calling `placeObstacleAheadOfVehicle` first, then calls `await pressKey(page, 'KeyE')` and expects `IN_VEHICLE` on `t3.vehicleId`.

3. **Vehicle Selection, Obstacles & Traffic Braking (`src/vehicles/TrafficManager.ts`):**
   - `TrafficManager.findVehicleByArchetype('taxi')` (`lines 933-1018`): Prefers `bestMovingClear` (a moving taxi with clear 5.5m forward ray).
   - `TrafficManager.updateAiSlot` (`lines 653-698`):
     - Forward ray origin (`lines 657-661`): `this.scratchPos + fx * (halfLength + 0.35)`.
     - Stop threshold (`line 665`): `const stopDistance = clamp(8.5 + absSpeedMs * 0.55, 8.5, 20);`.
     - Braking trigger (`lines 692-698`): Brakes whenever `obstacleToi < stopDistance`.
   - `TrafficManager.ts:714-720`: Blocked-slot relocation (`blockedTimer > 8.0`) is gated by `this.testObstacles.length === 0`.
   - `tests/e2e/tier2-boundaries.spec.ts:915-943` (`F8.B2`): Explicitly asserts AI braking on both `6m` and `15m` obstacles placed via `placeObstacleAheadOfVehicle`.

4. **Police Pursuit & Wanted Heat (`src/combat/WantedSystem.ts` & `src/game/GameApp.ts`):**
   - `GameApp.buildDebugState()` (`src/game/GameApp.ts:341-359`): Appends active registered external vehicles (including pursuing Police Jeeps) into `traffic.vehicles`, so `police_unit_0` is visible to `s.traffic.vehicles.find(...)`.
   - `WantedSystem.ts:18-19, 234-236`: `GUNSHOT_FIRED` (`isPlayer: true`) adds `12` heat; `STAR_THRESHOLDS[0] = 10`, `TARGET_UNITS[1] = 1`. Two pistol shots yield `heat = 24` (`1★`), spawning `police_unit_0` at a road node `65–135m` away (`WantedSystem.ts:502, 951-1005`).
   - `WantedSystem.ts:363-371`: Heat decays (`6/s`) only when `timeSinceLastCrime >= 18` **and** `closestUnitDistSq > 80 * 80`. Since `★☆☆☆☆` is still lit at `25s` in `test-failed-1.png` (heat=24 would otherwise decay below 10 at `18 + 14/6 = 20.33s`), `police_unit_0` is confirmed to be within `80m` of the player at timeout.
   - `WantedSystem.stepPursuitUnit` (`src/combat/WantedSystem.ts:541-672`):
     - `lines 619-620`: `const useDirectRam = distToPlayer < 40 || playerOffRoadDist > 22 || slot.pathLen === 0;`
     - `lines 626-629`: When `useDirectRam` is true, steers in a straight line to `playerPos + playerVel * 0.4` with zero raycast against `WORLD_BUILDING` / `WORLD_SEAWALL` / `VEHICLE_CHASSIS`.
     - `lines 631-646`: A* pathing stores only graph node coordinates (`nodeX`, `nodeZ`), skipping intermediate polyline points.
     - `lines 598-604, 663-671`: Unstuck logic waits `1.8s` (`Math.abs(speedMs) < 0.7`), reverses `1.15s` (`unstuckTimer`), and drives forward again with no stuck-cycle road-node relocation.

5. **Explosion & Tint Isolation (`src/combat/ExplosionSystem.ts`, `src/vehicles/VehicleController.ts`, `src/core/AssetLoader.ts`):**
   - `ExplosionSystem.ts:18, 23, 221-236, 304-319, 357-372`: `DEFAULT_BLAST_RADIUS = 11` (3D center-to-center `distanceTo <= 11`), `CHAIN_DELAY_SEC = 0.18`.
   - `VehicleController.ts:736-770` & `AssetLoader.ts:208, 490`: `applyCharredDirectTint()` clones `origMat` per mesh into `clonedCharredMaterials` before setting `0x262626`, never mutating shared materials.

---

## 2. Logic Chain

1. **State after Step 1 (`T5-04:489-522`):**
   - `t1` (`taxi`, `halfLength = 2.05m`) is stationary in front of `test_obstacle_1`.
   - Firing 2 pistol shots lowers `t1.hp` to `40` (smoking) and adds `24` heat (`1★`), spawning `police_unit_0` `65–135m` away.
   - `this.testObstacles.length === 1`, so `TrafficManager` (`line 715`) never relocates stopped vehicles.

2. **Why civilian traffic does not satisfy `distanceXZ < 9.5` within `25s`:**
   - Any AI traffic vehicle `v` approaching `t1` from behind casts its forward ray from `v.halfLength + 0.35` ahead of `v`'s center (`TrafficManager.ts:657-661`) and brakes at `obstacleToi < stopDistance` (`>= 8.5m`, `TrafficManager.ts:665, 692`).
   - Thus, the stopped center-to-center distance between `v` and `t1` is at least:
     `v.halfLength + 0.35 + 8.5 + t1.halfLength` = `1.325 + 0.35 + 8.5 + 2.05 = 12.225m` (rickshaw) or `2.05 + 0.35 + 8.5 + 2.05 = 12.95m` (taxi/sedan) — strictly greater than `9.5m`.
   - On one-way or low-opposing-traffic inland streets (as seen in `test-failed-1.png`), no opposite-lane vehicle passes within `9.5m` during the 25s poll.
   - Reducing `stopDistance` in `TrafficManager.ts` is NOT valid because `F8.B2` (`tier2-boundaries.spec.ts:923`) relies on `15m` obstacle braking.

3. **Why `police_unit_0` fails to reach `< 9.5m` of `t1` within `25s`:**
   - `police_unit_0` approaches within `80m` (proven by `★☆☆☆☆` remaining active past `20.33s` in `test-failed-1.png`), but as soon as `distToPlayer < 40` (or `playerOffRoadDist > 22` between sparse OSM nodes), `WantedSystem.ts:620` disables A* road navigation and sets `useDirectRam = true`.
   - From an adjacent street or around a block corner, straight-line ramming drives `police_unit_0` directly into a `WORLD_BUILDING` wall (or into the back of a civilian vehicle queued `12.95m` behind `t1`).
   - Because `stepPursuitUnit` has no forward obstacle raycast/steering avoidance and only reverses `1.15s` before driving straight back into the same wall (`WantedSystem.ts:598-604, 663-671`), `police_unit_0` remains wedged `10–80m` away for the entire `25s` timeout.

4. **Secondary pitfalls in `T5-04:548-645`:**
   - **Passing-neighbor drift (`lines 549-578`):** If `neighbor` at line 532 happens to be a moving civilian car passing on an adjacent lane at `~9m`, the subsequent `holdKey('KeyS', 750)` + `selectWeaponSlot(4)` + `waitFrames(3)` + RPG flight + `180ms` chain delay takes `~1.1–1.2s`, letting a `12 m/s` vehicle move `> 13m` away — outside `DEFAULT_BLAST_RADIUS = 11m` (`ExplosionSystem.ts:18`) — failing line 576 (`postNeighbor.hp < postNeighbor.maxHp || postNeighbor.isExploded`).
   - **Moving `t3` hijack failure (`lines 583-610`):** `teleportPlayerNearVehicle(page, 'taxi')` selects a moving taxi (`TrafficManager.ts:1011`). Step 3 shoots `t3` 3–4 times over `~1.3s` without placing an obstacle ahead of `t3`, allowing `t3` to drive `> 2.5m` (`HIJACK_MAX_DISTANCE_M`) down the road before `pressKey(page, 'KeyE')` at line 607.

---

## 3. Caveats

- Read-only investigation (`run_command` prohibited); fixes were verified by static code trace across `WantedSystem.ts`, `TrafficManager.ts`, `ExplosionSystem.ts`, `WeaponSystem.ts`, `VehicleController.ts`, `AssetLoader.ts`, `GameApp.ts`, and `tests/e2e/tier{2,3,4,5}*.spec.ts`, and have not yet been executed in Playwright.
- `T5-04` line 639 (`expect(snap4?.hp).toBe(snap4?.maxHp)`) assumes the sedan `t4` selected near `t3`'s crash site was not previously grazed by Step 2's chain explosion (true in normal separation, since `t3` is a moving clear taxi near the player after `t1`'s explosion).

---

## 4. Conclusion (Exact Patch Specification)

Fix **both** the genuine pursuit navigation bug in `src/combat/WantedSystem.ts` and the test-sequencing pitfalls in `tests/e2e/tier5-hardening.spec.ts` without weakening any assertions or altering `TrafficManager.ts` braking thresholds.

### Fix A — `src/combat/WantedSystem.ts` (Genuine Police Pursuit Navigation, Obstacle Avoidance & Stuck Relocation)

1. **Imports & collision masks** (`src/combat/WantedSystem.ts:1-30`):
   Import `CollisionGroup` and `makeCollisionGroups` from `../core/types`, and add module-level ray filter constants:
   ```ts
   const LOS_BUILDING_FILTER = makeCollisionGroups(
     0xffff,
     CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL
   );
   const PURSUIT_OBSTACLE_FILTER = makeCollisionGroups(
     0xffff,
     CollisionGroup.WORLD_BUILDING |
       CollisionGroup.WORLD_SEAWALL |
       CollisionGroup.VEHICLE_CHASSIS
   );
   const STUCK_CYCLES_BEFORE_RELOCATE = 2;
   ```

2. **Track `stuckCycles` on `PursuitSlot`** (`src/combat/WantedSystem.ts:33-46, 182-200, 520-539`):
   Add `stuckCycles: number;` (initialized to `0`, reset to `0` in `activatePursuitSlot`, `deactivatePursuitSlot`, on `distToPlayer > 240` respawn, and whenever `Math.abs(speedMs) > 2.5`).

3. **Pre-allocate zero-alloc raycast scratch vectors on `WantedSystem`** (`src/combat/WantedSystem.ts:105-116`):
   ```ts
   private readonly scratchRayOrigin = new THREE.Vector3();
   private readonly scratchRayDir = new THREE.Vector3();
   private readonly scratchProbeDir = new THREE.Vector3();
   ```

4. **LOS-gated `useDirectRam`, forward/side feeler steering, and stuck-cycle road relocation in `stepPursuitUnit`** (`src/combat/WantedSystem.ts:598-672`):
   - Replace blind `useDirectRam` (`lines 619-620`) with a single `castRay` LOS check against `LOS_BUILDING_FILTER`:
     ```ts
     let hasPlayerLos = false;
     if (distToPlayer < 45 && distToPlayer > 1e-3) {
       this.scratchRayOrigin.set(
         this.scratchUnitPos.x,
         Math.max(0.9, this.scratchUnitPos.y + 0.25),
         this.scratchUnitPos.z
       );
       this.scratchRayDir
         .set(
           dxToPlayer / distToPlayer,
           0,
           dzToPlayer / distToPlayer
         )
         .normalize();
       const losHit = this.engine.physics.castRay(
         this.scratchRayOrigin,
         this.scratchRayDir,
         Math.max(0.5, distToPlayer - 1.5),
         LOS_BUILDING_FILTER,
         v.getChassisCollider(),
         true
       );
       hasPlayerLos = losHit === null;
     }

     const useDirectRam =
       distToPlayer < 16 ||
       (distToPlayer < 45 && hasPlayerLos) ||
       (slot.pathLen === 0 && hasPlayerLos) ||
       (slot.pathCursor >= slot.pathLen - 1 &&
         (playerOffRoadDist > 22 || distToPlayer < 26));
     ```
     *(If `slot.pathLen === 0` without LOS and `distToPlayer > 16`, still fall back to direct target steering only after A* fails; i.e., `|| slot.pathLen === 0` if A* found no path.)*
   - Add forward obstacle feeler & left/right steering bias right before `v.setControls(...)` (`lines 655-661`):
     When `distToPlayer > 11` (so the jeep doesn't steer away from the player/target at point-blank ram distance):
     - Cast forward ray (`length = 7.5m`) from bumper `(unitPos.x + fx * 2.4, max(0.7, unitPos.y), unitPos.z + fz * 2.4)` using `distToPlayer > 16 ? PURSUIT_OBSTACLE_FILTER : LOS_BUILDING_FILTER` (excluding `v.getChassisCollider()`).
     - If hit with `timeOfImpact < 7.5`: probe left (`+0.55 rad`) and right (`-0.55 rad`) in XZ (`8.5m` range); steer toward the clearer side (`steer = clamp((leftClear >= rightClear ? 0.85 : -0.85), -1, 1)`), preventing the jeep from wedging head-on into buildings or vehicles queued behind `t1`.
   - When `slot.stuckTimer > 1.8` (`lines 663-668`), increment `slot.stuckCycles++`. If `slot.stuckCycles >= STUCK_CYCLES_BEFORE_RELOCATE`, relocate onto a clear road node via `pickSpawnNodeIdx`:
     - **Important (`T5-11` preservation):** If `distToPlayer >= 80`, pass `(85, 135)` so a stuck unit never teleports inside the `80m` heat-decay evasion radius; if `distToPlayer < 80`, pass `(45, 75)`. Reset `stuckCycles = 0`, `pathLen = 0`, `repathTimer = 0`, `unstuckTimer = 0`.

### Fix B — `tests/e2e/tier5-hardening.spec.ts` (`T5-04` Determinism Fixes, Zero Weakened Assertions)

1. **Step 2 (`tests/e2e/tier5-hardening.spec.ts:524-561`):**
   - Right after `expect(snap1!.isExploded).toBe(false)` (`line 522`), step back to RPG standoff distance and equip Slot 4 **before** polling for `neighborId`:
     ```ts
     await holdKey(page, 'KeyS', 550);
     await selectWeaponSlot(page, 4);
     ```
   - In the `expect.poll` (`lines 532-537`), keep `< 9.5` (or prefer a police jeep / slow vehicle first, falling back to any non-exploded vehicle `< 9.5m` so a fast passing car doesn't race out of `11m` blast radius):
     ```ts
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
     ```
   - Remove the duplicate `holdKey('KeyS', 750)` and `selectWeaponSlot(4)` at lines `549-550` (since the player is already positioned and holding the RPG, eliminating the `~1.0s` delay between `nearby` detection and RPG launch), and aim at `s1Target!.position[1] + 0.35` (`line 556`, matching `T5-03:442` for dead-center chassis hit).

2. **Step 3 (`tests/e2e/tier5-hardening.spec.ts:583-615`):**
   - Halt `t3` with `placeObstacleAheadOfVehicle` before shooting it with the Pistol so `t3` does not drive out of `2.5m` hijack range during the `~1.3s` shooting loop:
     ```ts
     const t3 = await teleportPlayerNearVehicle(page, 'taxi');
     expect(t3).not.toBeNull();
     if (!t3) throw new Error('Expected taxi t3');

     await placeObstacleAheadOfVehicle(page, t3.vehicleId, 4);
     await waitFrames(page, 6);
     ```
   - After `await pressKey(page, 'KeyE')` and asserting `IN_VEHICLE` on `t3.vehicleId` (`lines 607-610`), call `await clearTestObstacles(page);` before `await placeObstacleAheadOfVehicle(page, t3.vehicleId, 15);` at `line 613`.

---

## 5. Verification Method

1. **Type-check & build:**
   - `npx tsc --noEmit` (must pass with `"strict": true` and zero errors)
   - `npm run build` (must succeed cleanly)
2. **Targeted E2E verification (`T5-04` and all police/traffic suites):**
   - `npx playwright test tests/e2e/tier5-hardening.spec.ts -g "T5-04"` (must pass reliably across repeated runs, e.g. `--repeat-each=3`)
   - `npx playwright test tests/e2e/tier5-hardening.spec.ts` (specifically verify `T5-10`, `T5-11`, `T5-12`, `T5-13` continue passing with `0` regressions)
   - `npx playwright test tests/e2e/tier2-boundaries.spec.ts tests/e2e/tier3-combinations.spec.ts tests/e2e/tier4-scenarios.spec.ts` (verify `F8.B2` obstacle braking and `T3-17..19` / `T4-06..09` police pursuit pass)
3. **Invalidation conditions:**
   - If `T5-04` still times out at line 546 after applying Fix A + Fix B, inspect `police.units` positions and `traffic.vehicles` distances inside the poll to verify whether `police_unit_0` is spawning on a disconnected/one-way node or being blocked by a specific building geometry.
