# Gate 1 Failure Root-Cause & Fix Strategy (`teamwork_preview_explorer_m7_p1`)

**Core Summary:** All **9** Gate 1 Playwright failures stem from **5 distinct root causes** — **3 genuine runtime bugs** in `src/` (`TrafficManager.ts` AI cornering/stuck-watchdog & wedged-vehicle selection causing `F7.T5`/`T3-10`/`T4-03`; `InputManager.ts` + `Engine.ts` `Set<string>` key-press coalescing causing `F6.B3`; and `TrafficManager.ts` immediate post-exit AI takeover causing `F10.B4`) and **2 test-harness/spec bugs** in `tests/e2e/` (aiming **above** Rapier vehicle collider heights `+0.7`/`+0.8` > `0.609m`/`0.630m`, stale moving-target positions, and solo mouse-drag spin in `F12.T6`/`F13.T3`/`T3-15`; and wall-clock vs clamped simulation-time `1.25s` RPG cooldown mismatch in `F13.B5`).

| Test(s) | Classification | Primary Location | Root Cause Summary |
|---|---|---|---|
| `F7.T5`, `T3-10`, `T4-03` | **Runtime bug** (`src/`) | `src/vehicles/TrafficManager.ts` | AI vehicles overshoot sharp turns onto promenade/sidewalks (`bus` wedges rear onto `1.1m` seawall, `taxi` wedges nose into building); `stuckTimer` resets on `obstacleToi < lookahead`; `findVehicleByArchetype` selects wedged vehicles (`0.22`/`0.28 km/h` = 1 tick of wheel force zeroed by solver). |
| `F12.T6`, `F13.T3` | **Test bug** (`tests/e2e/`) | `tests/e2e/tier1-features.spec.ts` | `F12.T6` aims at `y + 0.7` (above `sedan`'s `+0.609m` collider!), uses stale `vBefore`, and drags mouse `(0,0)->(640,360)` under RMB; `F13.T3` uses stale moving-taxi `vBefore` without `placeObstacleAheadOfVehicle` and aims near top edge (`+0.6`). |
| `F6.B3` | **Runtime bug** (`src/`) | `src/core/InputManager.ts`, `src/core/Engine.ts` | `justPressedRender` is a `Set<string>`, coalescing two `pressKey('KeyT', 35)` taps inside one slow SwiftShader frame into a single `cycleTimeOfDay()` call (`SUNSET -> NIGHT` instead of `DAY`). |
| `F10.B4` | **Runtime bug** (`src/`) | `src/vehicles/TrafficManager.ts` | `exitCurrentVehicle()` sets `isPlayerControlled = false`, and `TrafficManager.fixedUpdate` immediately calls `updateAiSlot()`, driving the empty taxi out of `2.5m` hijack range within 8 frames. |
| `F13.B5` | **Test timing bug** (`tests/e2e/`) | `tests/e2e/tier2-boundaries.spec.ts` | `waitForTimeout(1400)` advances `< 1.25s` of simulation time under 5★ SwiftShader load (`Engine.ts:342` clamps `frameDt <= 0.1s`), so `WeaponSystem` drops Shot 2 on `fireCooldown > 0`. |
| `T3-15` | **Test bug** (`tests/e2e/`) | `tests/e2e/tier3-combinations.spec.ts` | Aims at `y + 0.8` (**above** `sedan` `0.609m`, `taxi` `0.630m`, and `rickshaw` `0.735m` colliders!), and calls `aimCameraAt` *before* `selectWeaponSlot(4)` + `startAiming` (expiring `0.6s` `aimLockTimer`); rocket flies down Marine Drive and expires silently at `maxAge = 4.5s`. |

---

## 1. Observation

### A. `F7.T5`, `T3-10`, `T4-03` — Vehicles Wedged Against Static Geometry (`0.22` / `0.28 km/h`)
1. **Error logs (`test-results/.../error-context.md`)**:
   - `F7.T5` (`tests/e2e/tier1-features.spec.ts:851-853`): `holdKey(page, 'KeyW', 900)` on `'taxi'` -> `Expected: > 4`, `Received: 0.28154506981372834`.
   - `T3-10` (`tests/e2e/tier3-combinations.spec.ts:362-364`): `holdKey(page, 'KeyW', 900)` on `'bus'` -> `Expected: > 0.5`, `Received: 0.2215781718492508`.
   - `T4-03` (`tests/e2e/tier4-scenarios.spec.ts:223-225`): `holdKey(page, 'KeyW', 1000)` on `'bus'` -> `Expected: > 0.5`, `Received: 0.2217203825712204`.
2. **Failure screenshots (`test-results/.../test-failed-1.png`)**:
   - `T3-10` & `T4-03`: Both screenshots show the **exact same red double-decker bus** at the **exact same coordinates** on the Marine Drive promenade between the two sidewalks in `public/map-chunks/chunk_0_-2.json` (`[[20.85,-276.57],[42.86,-280.95],[54.99,-285.63]]` and `[[11.9,-299.33],...,[48.52,-310.49]]`), facing east with its **rear end jammed against/onto the concrete seawall** (`x ≈ 3.68, z ≈ -285.34` in `public/map-chunks/seawall.json`).
   - `F7.T5`: Screenshot shows the hijacked Kaali-Peeli `'taxi'` wedged nose-first against a roadside building corner on the left.
3. **Runtime code (`src/vehicles/VehicleDefinitions.ts`, `src/vehicles/VehicleController.ts`, `src/vehicles/TrafficManager.ts`, `src/core/Engine.ts`)**:
   - `VehicleDefinitions.ts:47, 51, 68, 72`: `taxi` has `mass: 1250`, `maxEngineForce: 3200`; `bus` has `mass: 7500`, `maxEngineForce: 14500`, `dimensions: [2.50, 4.10, 9.50]`, `maxSteerAngle: 0.46`.
   - `VehicleDefinitions.ts:150-152, 187`: `bus` `bodyColliderHalfH = 1.722`, `BUS_CONN_Y = -1.582`; `VehicleController.ts:629-637` `getRestSpawnHeight() = 2.502`, so bus chassis bottom sits at `y ≈ 0.78m < SEAWALL_HEIGHT_M (1.1m)` (`src/core/types.ts:19`).
   - `Engine.ts:351-355`: `systems[i].fixedUpdate(FIXED_DT)` (which calls `VehicleController.stepPhysics` -> `this.controller.updateVehicle(dt, ...)` at `VehicleController.ts:448`) runs **before** `this.physics.step(FIXED_DT)`.
   - `TrafficManager.ts:297-306`: `getEdgeLaneOffset` offsets non-oneway edges by `Math.min(2.2, Math.max(1.6, edge.lanes * 0.9))` (`1.6m` even on 4.5m-wide 1-lane roads).
   - `TrafficManager.ts:671-672`: `cornerFactor = clamp(1 - Math.abs(angleDiff) * 0.75, 0.35, 1.0)` allows AI vehicles (including 9.5m `bus` with `maxSteerAngle = 0.46`) to enter sharp turns at `>= 35%` cruise speed and only brakes when `currentKmh > desiredKmh + 6` (`line 679`).
   - `TrafficManager.ts:647, 662, 686-694`: `slot.stuckTimer = 0` is executed in **both** the `obstacleToi < stopDistance` (`line 647`) and `obstacleToi < lookahead` (`line 662`) branches; `stuckTimer > 5.0` relocation (`line 688`) only runs when `obstacleToi >= lookahead` (`10..26m`).
   - `TrafficManager.ts:859-881` (`findVehicleByArchetype`): Picks the closest non-exploded vehicle of `archetype` to `focusPos` without checking whether the vehicle is stationary/blocked or facing a wall/seawall.

### B. `F12.T6` & `F13.T3` — Over-Collider Aim Height, Stale Position, and Solo Drag Spin
1. **Error logs & screenshots**:
   - `F12.T6` (`tests/e2e/tier1-features.spec.ts:1400`): `Expected: < 100`, `Received: 100`. Screenshot (`test-failed-1.png`) shows the player standing directly facing the sedan at close range on the road, yet `hp === 100`.
   - `F13.T3` (`tests/e2e/tier1-features.spec.ts:1491-1500`): `Timeout 10000ms exceeded while waiting on the predicate`. Screenshot shows the taxi far down the road away from the player.
2. **Code evidence**:
   - `VehicleDefinitions.ts:109, 236` & `VehicleController.ts:219-223`: `'sedan'` has `dimensions[1] = 1.45`, so its Rapier cuboid collider half-height is `bodyColliderHalfH = 1.45 * 0.42 = 0.609m`. `'taxi'` has `dimensions[1] = 1.50`, so `bodyColliderHalfH = 0.630m`.
   - `tests/e2e/tier1-features.spec.ts:1383-1387` (`F12.T6`): Aims at `vBefore!.position[1] + 0.7`, which is **`0.091m` above the top face of `'sedan'`'s physics collider** (`+0.609m`).
   - `tier1-features.spec.ts:1378-1388` (`F12.T6`) & `1474-1489` (`F13.T3`): Both read `vBefore` **before** `selectWeaponSlot(...)` (`80ms` + 2 frames) + `waitFrames(2)` without calling `placeObstacleAheadOfVehicle`, allowing a cruising vehicle to drive past `vBefore.position`.
   - `tier1-features.spec.ts:1390-1392` (`F12.T6`) + `mtown-harness.ts:285` + `InputManager.ts:159-161, 184-195` + `CameraRig.ts:183-191`: Verified `challenger_2`'s observation — pressing RMB at `(0,0)` before `holdMouseButton('left')` moves to `(640,360)` triggers a 640px drag in `onMouseMove` when run in isolation.

### C. `F6.B3` — Rapid `KeyT` Toggles Coalesced in Slow Render Frames
1. **Error log**: `tests/e2e/tier2-boundaries.spec.ts:676`: `Expected: "DAY"`, `Received: "NIGHT"` (`after10` at line `671` was `'SUNSET'`, then two `pressKey(page, 'KeyT', 35)` calls at lines `673-674` yielded `'NIGHT'`).
2. **Code evidence**:
   - `src/core/InputManager.ts:13, 54-58, 120, 138-141`: `justPressedRender` is a `Set<string>`. `onKeyDown` adds `e.code` when `!e.repeat`. `endFrame()` clears `justPressedRender`.
   - `src/core/Engine.ts:373-375`: `if (this.input.wasKeyPressed('KeyT')) { this.cycleTimeOfDay(); }` executes at most **once per render frame**.
   - `tests/e2e/helpers/mtown-harness.ts:232-246, 270-276`: `pressKey(page, 'KeyT', 35)` holds for `35ms` (~40-50ms total per call). Two consecutive calls take ~80-100ms, easily falling within one SwiftShader `requestAnimationFrame` (~100-200ms).

### D. `F10.B4` — Re-Hijacking Exited Vehicle Fails (`ON_FOOT`, Vehicle Drives Away)
1. **Error log & screenshot**:
   - `tests/e2e/tier2-boundaries.spec.ts:1167-1178`: `Expected player.mode to reach IN_VEHICLE`, `Received: ON_FOOT`.
   - Screenshot (`test-failed-1.png`) and `error-context.md` show the taxi has driven far up the road and no `[E] Enter` prompt is present.
2. **Code evidence**:
   - `src/entities/PlayerController.ts:733-734`: `exitCurrentVehicle()` calls `vehicle.setControls(0, 0.5, 0, true)` and `vehicle.setPlayerControlled(false)`.
   - `src/vehicles/TrafficManager.ts:487-504`: On the very next `fixedUpdate`, `!v.isPlayerControlled` is true, so `TrafficManager` immediately invokes `this.updateAiSlot(slot, i, dt)`, overwriting the handbrake/brake controls and driving the vehicle away during the 8 frames (`ensurePlayerMode` 4 frames + `waitFrames(4)` at `tier2-boundaries.spec.ts:1174-1175`).

### E. `F13.B5` & `T3-15` — RPG Cooldown Wall-Clock Desync & Over-Collider Aiming
1. **`F13.B5` (`tests/e2e/tier2-boundaries.spec.ts:1521-1548`)**:
   - Error log: Shot 1 incremented `explosionsCount` (`e1 = 5`), then Shot 2 timed out (`Expected: > 5`, `Received: 5`). Screenshot shows `★★★★★`, `HEALTH 12/100`, 2 Police Jeeps, and dense smoke.
   - Code evidence: `WEAPON_CONFIGS[4].cooldownSec = 1.25` (`src/combat/WeaponSystem.ts:54`) decrements by `dt` in `fixedUpdate(dt)` (`WeaponSystem.ts:361-363`). `Engine.ts:342` clamps `frameDt = Math.min(rawDt, 0.1)`. Under 5★ load in SwiftShader (< 8 FPS, > 125ms/frame), `await page.waitForTimeout(1400)` (`tier2-boundaries.spec.ts:1538`) advances `< 1.25s` of simulation time, so `this.fireCooldown > 0` at `WeaponSystem.ts:384` silently drops Shot 2.
2. **`T3-15` (`tests/e2e/tier3-combinations.spec.ts:517-570`)**:
   - Error log: `rocketsFired > 0` (`line 558`) passed, `explosionsCount > 0` (`line 559`) failed (`Received: 0`).
   - Code evidence:
     - `tier3-combinations.spec.ts:541` sets `targetPos` to `targetSnap.position[1] + 0.8`. Per `VehicleDefinitions.ts:162, 212, 236`, `bodyColliderHalfH` is `0.630m` (`taxi`), `0.609m` (`sedan`), and `0.735m` (`rickshaw`) — so `+0.8` is **above the top of the Rapier collider** for all three common archetypes!
     - `tier3-combinations.spec.ts:544-546` calls `aimCameraAt(page, targetPos)` *before* `selectWeaponSlot(page, 4)` (`80ms` + 2 frames) and `startAiming(page)` (3 frames). Under SwiftShader, 5+ frames can exceed `AIM_LOCK_WINDOW_SEC = 0.6` (`src/entities/CameraRig.ts:33`), causing `aimLockTimer` to expire before OTS `+0.65m` offset finishes converging.
     - `src/combat/WeaponSystem.ts:742-745`: When a rocket flies straight down the open Marine Drive corridor without hitting a collider for `ROCKET_MAX_AGE_SEC = 4.5s`, it sets `rocket.active = false` without detonating.

---

## 2. Logic Chain

1. **Group 1 (`F7.T5`, `T3-10`, `T4-03`)**:
   - `Engine.ts:351-355` runs `VehicleController.stepPhysics` (`updateVehicle`) before `physics.step`. When a vehicle is wedged against a static collider (`worlds/buildings` in `F7.T5`; `1.1m` seawall in `T3-10`/`T4-03`), `updateVehicle` applies 1 substep (`1/60s`) of drive force (`bus`: `2*14500/7500/60*3.6 = 0.232 km/h` -> `~0.2216 km/h` damped; `taxi`: `2*3200/1250/60*3.6 = 0.307 km/h` -> `~0.2815 km/h` damped) and caches `currentVehicleSpeed`, then `physics.step` zeroes `linvel` back against the wall.
   - Because `TrafficManager.ts:671-672` lets heavy buses take sharp turns too fast (running `traffic_bus_4` off `(40.21, -287.54)` onto the promenade/seawall), `TrafficManager.ts:647, 662` clears `stuckTimer` whenever cross-traffic or walls are within `lookahead` (`26m`), and `TrafficManager.ts:859-881` selects the closest vehicle even when wedged, all three tests hijack a pinned vehicle and read ~1 tick of speed.
2. **Group 2 (`F12.T6`, `F13.T3`)**:
   - Even when `F12.T6` is not spun by the solo `(0,0)->(640,360)` mouse drag, `vBefore.position[1] + 0.7` clears the top of `'sedan'`'s `+0.609m` collider, and both `F12.T6` and `F13.T3` sample `vBefore` before `selectWeaponSlot` + `waitFrames(2)` without halting the vehicle via `placeObstacleAheadOfVehicle`.
3. **Group 3 (`F6.B3`)**:
   - Storing key-presses in a `Set<string>` (`InputManager.ts:13`) discards multiplicity within a frame. Under SwiftShader (`> 100ms/frame`), two `35ms` `KeyT` taps land in one render frame and execute `cycleTimeOfDay()` once instead of twice.
4. **Group 4 (`F10.B4`)**:
   - Because `TrafficManager.ts:487` immediately resumes AI driving on any `TrafficSlot` with `!v.isPlayerControlled`, `exitCurrentVehicle()`'s `setControls(0, 0.5, 0, true)` is overwritten on the very next physics tick, driving the taxi >2.5m away before `ensurePlayerMode('IN_VEHICLE')` presses `KeyE`.
5. **Group 5 (`F13.B5`, `T3-15`)**:
   - In `F13.B5`, `Engine.ts:342`'s `0.1s` `frameDt` clamp causes `1400ms` of real time under 5★ load to advance `< 1.25s` of simulation time, dropping Shot 2 on cooldown.
   - In `T3-15`, aiming at `y + 0.8` overshoots vehicle colliders (`0.609–0.735m` half-height), and calling `aimCameraAt` before `selectWeaponSlot(4)` + `startAiming` risks expiring the `0.6s` `aimLockTimer` before OTS alignment completes.

---

## 3. Caveats

- **No commands executed**: Per dispatch constraint (`NEVER call run_command`), all diagnoses and patch specifications are derived from `test-results/` screenshots, `error-context.md`, and static source/test inspection.
- **T3-15 `WeaponSystem.ts:742-745`**: Deliberately do **not** make `maxAge` auto-detonate in mid-air if `T3-15` is supposed to hit the vehicle (`targetAfter.hp <= targetHpBefore` and crowd reaction near the vehicle); fixing `T3-15`'s aim height (`+0.2` instead of `+0.8`) and `startAiming`-before-`aimCameraAt` ordering addresses the actual miss directly without altering `F13.B1` open-sky behavior.

---

## 4. Conclusion & Minimal Fix Strategy

Apply the following **6 minimal, targeted fixes** (3 in `src/`, 3 in `tests/e2e/`):

### Runtime Fixes (`src/`)

1. **`src/vehicles/TrafficManager.ts` — Prevent AI cornering overshoots, recover wedged vehicles, and avoid picking wedged vehicles in `findVehicleByArchetype`** (fixes **`F7.T5`**, **`T3-10`**, **`T4-03`**):
   - **`getEdgeLaneOffset` (`lines 297-306`)**: Tighten non-oneway single-lane offset so wide buses stay on road geometry:
     ```ts
     if (!edge.oneway) {
       return edge.lanes <= 1 ? 1.1 : Math.min(2.2, Math.max(1.4, edge.lanes * 0.85));
     }
     ```
   - **`updateAiSlot` cornering & stuck watchdog (`lines 638-695`)**:
     - Slow down earlier on sharp turns (`lines 671-681`):
       ```ts
       const cornerFactor = clamp(1 - Math.abs(angleDiff) * 0.9, 0.2, 1.0);
       const desiredKmh = targetSpeedKmh * cornerFactor;
       ...
       if (currentKmh < desiredKmh - 2) {
         throttle = clamp((desiredKmh - currentKmh) / 18, 0.22, 0.85);
       } else if (currentKmh > desiredKmh + 2.5) {
         brake = clamp((currentKmh - desiredKmh) / 20, 0.25, 0.85);
       }
       ```
     - In `obstacleToi < lookahead` (`lines 660-663`): do **not** clear `slot.stuckTimer` if `absSpeedMs < 0.35`; increment `slot.stuckTimer += dt` and relocate on `> 4.5s`.
     - In `obstacleToi < stopDistance` (`lines 638-659`): if `this.testObstacles.length === 0 && absSpeedMs < 0.35 && slot.blockedTimer > 8.0`, call `this.relocateSlotToRoad(slot, slotIndex, 120, 360)` (preserves `F8.T4` / `T4-02` obstacle braking & 1.1s horn, while rescuing permanently jammed AI vehicles).
     - Also recover immediately if a non-player vehicle drives onto the seawall/promenade far from road nodes? Wait: the `stuckTimer` + `cornerFactor` fixes already prevent/recover it cleanly.
   - **`findVehicleByArchetype` (`lines 859-881`)**: Cast a 5.5m forward clearance ray (`OBSTACLE_RAY_GROUPS`, excluding `v.getChassisCollider()`) along each candidate's forward vector (`rayY = Math.max(0.55, pos.y - halfH + 0.7)`). Prefer the nearest vehicle with `hasForwardClearance && !v.isPlayerControlled && Math.abs(v.getSpeedMs()) > 0.3`, falling back to any `hasForwardClearance && !v.isPlayerControlled`, then any `!v.isExploded`.

2. **`src/core/InputManager.ts` & `src/core/Engine.ts` — Preserve key-press multiplicity within a frame** (fixes **`F6.B3`**):
   - In `src/core/InputManager.ts`:
     - Add `private readonly justPressedRenderCounts = new Map<string, number>();`.
     - In `onKeyDown` (`lines 138-141`): inside `if (!e.repeat)`, increment `this.justPressedRenderCounts.set(e.code, (this.justPressedRenderCounts.get(e.code) ?? 0) + 1);`.
     - Clear `justPressedRenderCounts` in `endFrame()` (`line 120`) and `resetAllState()` (`line 223`).
     - Add method `getKeyPressCount(code: string): number { return this.phase === 'fixed' ? (this.justPressedFixed.has(code) ? 1 : 0) : (this.justPressedRenderCounts.get(code) ?? 0); }`.
   - In `src/core/Engine.ts:373-377`:
     ```ts
     const keyTPresses = this.inputControl
       ? this.inputControl.getKeyPressCount('KeyT')
       : this.input.wasKeyPressed('KeyT')
         ? 1
         : 0;
     if (keyTPresses > 0) {
       for (let i = 0; i < keyTPresses; i++) {
         this.cycleTimeOfDay();
       }
     } else {
       this.advanceTimeOfDay(frameDt);
     }
     ```

3. **`src/vehicles/TrafficManager.ts` — Keep player-exited vehicles parked during post-exit grace window** (fixes **`F10.B4`**):
   - Add `wasPlayerControlled: boolean` (`false`) and `postExitParkTimer: number` (`0`) to `TrafficSlot` (`lines 69-78`).
   - In `TrafficManager.fixedUpdate(dt)` (`lines 487-505`):
     - When `v.isPlayerControlled` is `true`, set `slot.wasPlayerControlled = true; slot.postExitParkTimer = 4.5;`.
     - When `!v.isPlayerControlled`: if `slot.wasPlayerControlled` was `true`, clear `slot.wasPlayerControlled = false; slot.postExitParkTimer = 4.5;`. While `slot.postExitParkTimer > 0`, decrement by `dt` and hold `v.setControls(0, 0.5, 0, true)` instead of calling `updateAiSlot`.
     - Reset `slot.wasPlayerControlled = false; slot.postExitParkTimer = 0;` in `relocateSlotToRoad`.

### Test Fixes (`tests/e2e/`)

4. **`tests/e2e/tier1-features.spec.ts` (`F12.T6` lines `1374-1401` & `F13.T3` lines `1470-1501`)**:
   - **`F12.T6`**:
     1. Call `await placeObstacleAheadOfVehicle(page, target!.vehicleId, 5);` so the sedan stops.
     2. Call `await selectWeaponSlot(page, 3);`, move pointer to viewport center and press `mouse.down({ button: 'right' })` *before* `aimCameraAt`, sample fresh `vBefore`, and aim at **`vBefore!.position[1] + 0.15`** (inside `sedan`'s `0.609m` collider half-height, not `+0.7`).
     3. Wait 2 frames and call `holdMouseButton(page, 'left', 650)` inside `try/finally { mouse.up({ button: 'right' }) }`.
   - **`F13.T3`**:
     1. Call `await placeObstacleAheadOfVehicle(page, target!.vehicleId, 5);` before backing up (`KeyS`, 350ms).
     2. Call `await selectWeaponSlot(page, 4);` *before* sampling `vBefore`, and aim at **`vBefore!.position[1] + 0.2`** (inside `taxi`'s `0.630m` collider half-height).

5. **`tests/e2e/tier2-boundaries.spec.ts` (`F13.B5` lines `1521-1548`)**:
   - Replace the fixed `await page.waitForTimeout(1400)`-only assumption before Shot 2 with a simulation-aware fire loop: record `rBefore2 = (await getDebugState(page)).combat.rocketsFired`, wait `1400ms`, aim, then poll `clickMouseButton(page, 'left')` + `waitFrames(page, 2)` until `rocketsFired > rBefore2`, then poll `explosionsCount > e1`.

6. **`tests/e2e/tier3-combinations.spec.ts` (`T3-15` lines `537-550`)**:
   - Call `await selectWeaponSlot(page, 4);` and `await startAiming(page);` *before* sampling `targetSnap` and calling `aimCameraAt`.
   - Aim at **`[targetSnap.position[0], targetSnap.position[1] + 0.2, targetSnap.position[2]]`** (inside `sedan`/`taxi`/`rickshaw` colliders, not `+0.8`), wait 2 frames, click left mouse button, and `stopAiming`.

---

## 5. Verification Method

After applying the 6 fixes above:
1. Run `npm run typecheck` (`npx tsc --noEmit`) and `npm run build` — both must exit `0`.
2. Targeted solo/group verification of all 9 previously failing tests:
   - `npx playwright test tests/e2e/tier1-features.spec.ts -g "F7\.T5|F12\.T6|F13\.T3"`
   - `npx playwright test tests/e2e/tier1-features.spec.ts -g "F12\.T6" --repeat-each=3` (verifies solo mouse-drag fix)
   - `npx playwright test tests/e2e/tier2-boundaries.spec.ts -g "F6\.B3|F10\.B4|F13\.B5"`
   - `npx playwright test tests/e2e/tier3-combinations.spec.ts -g "T3-10|T3-15"`
   - `npx playwright test tests/e2e/tier4-scenarios.spec.ts -g "T4-03"`
3. Run the full E2E suite (`npm test`) and verify **197/197** pass (or 100% of active tests with zero skipped/failed tests, zero console/page/HTTP errors, zero external requests, and `drawCalls < 150`).
4. **Invalidation conditions**:
   - If `T3-10` or `T4-03` still fails with `speedKmh ≈ 0.22`, inspect which vehicle ID `findVehicleByArchetype('bus')` picked and verify its forward raycast clearance & `bodyColliderHalfH` vs nearby curbs/seawall.
   - If `F6.B3` still reports `'NIGHT'`, inspect `InputManager.justPressedRenderCounts` and `Engine.onAnimationFrame` to confirm `e.repeat === false` for Playwright `keyboard.down` events.
