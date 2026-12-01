# Adversarial Challenger 2 — Handoff Report

**Verdict: `REJECT`**

> **Why `REJECT`:** Core M5–M6 runtime systems (`entities/`, `combat/`, `ui/`, `game/`, `main.ts`) are well-engineered, finite, soft-lock-free, and stay well within the `< 150` draw-call budget (~100 worst-case including shadow pass). However, static E2E trace simulation uncovered a **High-severity** test-harness/spec bug in `tests/e2e/tier1-features.spec.ts` (`F12.T6` and `F13.T3`) where `F12.T6` fails deterministically when run in isolation (camera dragged ~88° off-target) and both `F12.T6` and `F13.T3` suffer a moving-target stale-position race under slower headless rendering. Two **Low-severity** runtime/HUD edge cases are also documented below.

---

## 1. Observation

### A. E2E Trace Simulations (Direct File & Line Evidence)

1. **`F3.T6` (`tests/e2e/tier1-features.spec.ts:415-452`)**:
   - `ExplosionSystem.triggerExplosion` (`src/combat/ExplosionSystem.ts:287-295`) emits `EXPLOSION_TRIGGERED` with `byPlayer: true`, triggering `WantedSystem` (`src/combat/WantedSystem.ts:244-246`) `addHeat(40)` (+12 from `GUNSHOT_FIRED` = 52 -> 2★, `TARGET_UNITS[2] = 2`).
   - `WantedSystem.activatePursuitSlot` (`src/combat/WantedSystem.ts:478-505`) calls `registerVehicle(v)` -> `TrafficManager.registerExternalVehicle(v)` (`src/vehicles/TrafficManager.ts:144-153`), adding the `police` jeep to `this.allVehicles` and `this.externalVehicles`.
   - `GameApp.buildDebugState()` (`src/game/GameApp.ts:341-359`) checks `if (managed.length > trafficState.vehicles.length)` (45+ > 44) and appends external vehicles (`v.getSnapshot()`) into `trafficState.vehicles`.
   - `VehicleDefinitions.ts:138` specifies `wheelCount: 4` for `police`, and `VehicleController.syncVisualTransforms()` (`src/vehicles/VehicleController.ts:470-516`) populates all 4 `cachedWheelWorldPos` entries.

2. **`F10.T2` / `F10.T3` / `T3-10` (`tier1-features.spec.ts:1137-1165`, `tier3-combinations.spec.ts:355-375`)**:
   - `TrafficManager.findNearestHijackableVehicle` (`src/vehicles/TrafficManager.ts:820-857`) computes OBB distance in vehicle-local space against `v.getHalfExtents()` (`bus`: `[1.25, 2.05, 4.75]`), so `teleportPlayerNearVehicle` (`src/game/GameApp.ts:404-466`) places the player `1.15m` from the OBB face (`<= 2.5m`).
   - `PlayerController.exitCurrentVehicle()` (`src/entities/PlayerController.ts:724-749`) sets `vehicle.setControls(0, 0.5, 0, true)`, `vehicle.setPlayerControlled(false)`, finds a landward non-occluded exit position via `findSafeVehicleExitPosition()` (`src/entities/PlayerController.ts:768-869`) checking `!isOverSea`, wall raycast (`EXIT_BLOCKER_FILTER`), and ground raycast (`EXIT_GROUND_FILTER`, `hitY >= SPLASH_RESET_THRESHOLD_Y`), with fallback to vehicle roof or nearest road node.

3. **`F12.T6` & `T3-13` (`tier1-features.spec.ts:1374-1401`, `tier3-combinations.spec.ts:463-492`)**:
   - In `CameraRig.aimCameraAt()` (`src/entities/CameraRig.ts:134-170`), `this.aimLockTarget.set(...)` and `this.aimLockTimer = 0.6` (`AIM_LOCK_WINDOW_SEC`) are set.
   - In `CameraRig.update()` (`src/entities/CameraRig.ts:325-333`), when `isNowAiming && this.aimLockTimer > 0`, `convergeAnglesToTarget` re-converges `(yaw, pitch)` across 3 fixed-point passes to compensate for `AIM_OTS_RIGHT_OFFSET = 0.65` and `AIM_DISTANCE = 2.35`.
   - **Bug observed in `tier1-features.spec.ts:1390-1392` (`F12.T6`)**:
     - Line 1390 calls `await page.mouse.down({ button: 'right' });` *before* line 1392 calls `await holdMouseButton(page, 'left', 650);`.
     - `holdMouseButton` (`tests/e2e/helpers/mtown-harness.ts:285`) calls `await page.mouse.move(viewport.width / 2, viewport.height / 2);`.
     - In `InputManager.onMouseDown` (`src/core/InputManager.ts:159-161`), `this.hasLastClient = true` is set at the current cursor coordinates; in `InputManager.onMouseMove` (`src/core/InputManager.ts:184-195`), `if (this.hasLastClient && e.buttons !== 0)` adds `clientX - lastClientX` and `clientY - lastClientY` into `this.lookDeltaX/Y`.
     - Additionally, `F12.T6` (`tier1-features.spec.ts:1378-1388`) reads `vBefore` before `await selectWeaponSlot(page, 3)` (`80ms` hold + 2 frames), then calls `aimCameraAt` with the stale `vBefore.position` and waits 2 more frames without placing an obstacle ahead of the moving `sedan`. Same stale-position pattern appears in `F13.T3` (`tier1-features.spec.ts:1476-1489`).
   - By contrast, `T3-13` (`tier3-combinations.spec.ts:473-481`) uses `startAiming(page)` which moves the mouse to viewport center *before* `mouse.down({ button: 'right' })` (`tier3-combinations.spec.ts:40-45`), and `GUNSHOT_FIRED` panics nearby pedestrians within `35m` (`src/entities/CrowdManager.ts:28, 1266-1318`).

4. **`F13.T4` & `T3-15` (`tier1-features.spec.ts:1503-1530`, `tier3-combinations.spec.ts:517-570`)**:
   - `VehicleController.applyDamage()` (`src/vehicles/VehicleController.ts:703-731`) guards `if (this.isExploded || amount <= 0) return;` and sets `this.isExploded = true` before emitting `VEHICLE_EXPLODED`.
   - `ExplosionSystem` constructor (`src/combat/ExplosionSystem.ts:221-237`) checks `this.explodedVehicleIds.has(evt.vehicleId)` before adding to `explodedVehicleIds` and enqueueing a `180ms` (`CHAIN_DELAY_SEC = 0.18`) slot in the fixed 32-entry ring buffer `pendingChains`.
   - `ExplosionSystem.update()` (`src/combat/ExplosionSystem.ts:358-372`) clears `slot.active = false` prior to `triggerExplosion(..., { sourceId: slot.sourceId })`, which skips `v.id === sourceId` (`line 301`) and normalizes blast direction with `y >= 0.42` (`lines 313-314`).
   - `ExplosionSystem` prunes repaired vehicles from `explodedVehicleIds` every `1.0s` (`lines 375-384`).

5. **`F14.T4` / `F14.T5` (`tier1-features.spec.ts:1635-1681`, `src/combat/WantedSystem.ts`)**:
   - `STAR_THRESHOLDS = [10, 45, 90, 145, 210]`, `TARGET_UNITS = [0, 1, 2, 3, 4, 5]`, `TARGET_ROADBLOCKS = [0, 0, 0, 0, 1, 2]` (`WantedSystem.ts:18-20`).
   - `computeAStarPath` (`WantedSystem.ts:1046-1124`) uses pre-allocated `Float32Array`/`Int32Array`/`Uint8Array` CSR arrays and a binary min-heap (`heapPush`/`heapSiftUp`/`heapPop`), with `len < this.nodeCount` reconstruction guard and `MAX_PATH_NODES = 64` cap.
   - At `0★`, `WantedSystem.fixedUpdate` (`lines 356-367`) and `updateRoadblocks(0)` (`lines 654-662`) call `deactivatePursuitSlot` and `deactivateRoadblock`, unregistering vehicles, parking them at `y <= -200` with `body.setEnabled(false)` and `asset.group.visible = false`, and setting `coneMesh.visible = false`.
   - **Minor edge case (`WantedSystem.ts:794-805`)**: `deactivateRoadblock` skips `unregisterVehicle` & `parkVehicle` when `v.isPlayerControlled === true`, setting `rb.active = false`. If the player later exits that roadblock jeep while `wantedStars === 0`, `rb.active` is already `false`, so `v` remains in `TrafficManager.externalVehicles` indefinitely unless `4★` reactivates `rb`.

6. **`F15.T5` / `F15.B5` (`tier1-features.spec.ts:1770-1788`, `tier2-boundaries.spec.ts:1762-1772`, `src/ui/HUD.ts`)**:
   - `HUD.init()` (`src/ui/HUD.ts:338-340, 438`) creates `perfPanel` once and registers `window.addEventListener('keydown', onKeyDownPreventF3)` (`e.preventDefault()` on `F3`).
   - `HUD.update()` (`src/ui/HUD.ts:459-464`) runs in `'render'` phase (`Engine.ts:368, 381`), toggling `.is-hidden` via `togglePerfOverlay()` without creating/removing DOM nodes (`F15.B5` `childCount` stays constant).
   - **Minor note (`HUD.ts:338-340`)**: `perfPanel.textContent = 'FPS: 0 | Draw Calls: 0'` is set while `.is-hidden`, so `root.textContent` in `getHudSnapshot` (`mtown-harness.ts:487`) matches `/fps|draw/i` even before `F3` is pressed (`tier1-features.spec.ts:1777`).

7. **`F16` / `T4-09` (`tier4-scenarios.spec.ts:590-637`) Worst-Case Draw Call Audit**:
   - Main pass max draw calls:
     - `ChunkStreamer`: max 9 chunks × 5 meshes (`roadAsphalt`, `sidewalkConcrete`, `artDecoFacade`, `buildingWindows`, `parkGround`) + 1 `stadiumFloodlight` (Wankhede) = **46**
     - `OceanAndCoast`: `ocean`, `seawall`, `promenade`, `beach` = **4**
     - `PropsInstancer`: `pole`, `bulb`, `halo`, `tetrapod`, `palmTrunk`, `palmFrond` = **6**
     - `VehicleInstancer` (`maxVehicles = 64`, `53` max at 5★ = 44 traffic + 5 pursuit + 4 roadblock): 5 bodies + `wheelMesh` + `headlightLens` + `headlightBeam` + `policeLightbar` = **9**
     - Player vehicle direct render (`body` + up to 4 `wheels` + 2 `headlights`): **7**
     - `CrowdManager` (6 `InstancedMesh` body parts): **6**
     - `ExplosionSystem` (`fireball`, `smoke`) + `WeaponSystem` (`tracer`, `muzzle`, `spark`) + `WantedSystem` (`coneMesh`): **6**
     - Main pass subtotal = **84**
   - Shadow map pass (`sunLight.castShadow = true`): `9` chunk facades + `5` instanced vehicle bodies + `1` player body + `1` crowd torso = **16**
   - **Worst-case total `renderer.info.render.calls` = ~100 (`< 150`, ~50 draw calls of headroom).**

8. **Edge Cases (`NaN`, infinite loops, soft-locks, race conditions)**:
   - **Player health = 0 soft-lock**: `ExplosionSystem.ts:337` is the sole caller of `playerController.applyDamage` and caps damage via `maxSafeDamage = Math.max(0, this.playerController.health - 10)`, guaranteeing `health >= 10` (no soft-lock).
   - **`CrowdManager` `stepStrollSlot` (`CrowdManager.ts:996-1055`)**: `buildPathNetwork` (`line 726`) enforces `totalLength >= 4`, preventing infinite loops on zero-length segments. `RagdollSystem.stepAndRead` (`RagdollSystem.ts:229-248`) checks `Number.isFinite` on all 7 pose components and clamps `y ∈ [-10, 80]`.
   - **`ChunkStreamer` async streaming (`ChunkStreamer.ts:711-792`)**: `loadAndMountChunk` re-checks `this.disposed || !this.desiredKeys.has(key) || this.loadedChunks.has(key)` after `await fetchJson`, enforcing `<= 9` active chunks.

---

## 2. Logic Chain

1. Observation A.3 shows `F12.T6` (`tests/e2e/tier1-features.spec.ts:1390-1392`) calls `page.mouse.down({ button: 'right' })` *before* `holdMouseButton(page, 'left', 650)` moves the pointer from `(0, 0)` to `(640, 360)`. In a fresh page or standalone `-g "F12.T6"` invocation, `InputManager.onMouseMove` (`src/core/InputManager.ts:184-195`) interprets `(0, 0) -> (640, 360)` with `e.buttons === 2` as a 640px mouse-look drag, rotating `CameraRig` ~88° away from the sedan and zeroing `aimLockTimer` (`src/entities/CameraRig.ts:183-191`).
2. Observation A.3 also shows `F12.T6` (`tier1-features.spec.ts:1378-1388`) and `F13.T3` (`tier1-features.spec.ts:1476-1489`) sample `vBefore.position` before `selectWeaponSlot(...)` (`80ms` + 2 frames) + `waitFrames(2)` without stopping the target vehicle via `placeObstacleAheadOfVehicle`. Under slower headless SwiftShader frame times, a moving sedan (`~12–15 m/s`, half-length `2.15m`) can clear `vBefore.position` before bullets/rockets arrive, risking false test failures.
3. Because `F12.T6` is deterministically broken in solo execution and race-prone under SwiftShader in serial execution, the test suite has a reproducible defect requiring a fix before sign-off.

---

## 3. Caveats

- **No command execution**: Per dispatch constraint (`NEVER call run_command`), neither `npx tsc --noEmit`, `npm run build`, nor `npm test` was executed; all findings are established by static code inspection and line-by-line simulation traces.
- **Standalone vs serial execution of `F12.T6`**: In a full serial `F12` run, `F12.T3..T5` previously moved the virtual mouse to `(640, 360)`, masking the `(0, 0) -> (640, 360)` drag bug unless `F12.T6` is run standalone or after a viewport/mouse reset; however, the stale `vBefore.position` moving-target race affects both standalone and serial runs.

---

## 4. Conclusion

**Verdict: `REJECT`** — Fix the two issues in `tests/e2e/tier1-features.spec.ts` (and optionally the two Low-severity runtime items):

1. **[High] `tests/e2e/tier1-features.spec.ts:1375-1396` (`F12.T6`) & `1472-1489` (`F13.T3`) — Solo camera-spin mouse-drag bug & moving-vehicle stale-target race**:
   - **Reproduction (solo camera spin)**: Run `F12.T6` in isolation (`npx playwright test tests/e2e/tier1-features.spec.ts -g "F12.T6"`). Mouse starts at `(0, 0)`; `tier1-features.spec.ts:1390` presses right mouse down at `(0, 0)`; `tier1-features.spec.ts:1392` -> `mtown-harness.ts:285` moves mouse to `(640, 360)` while `e.buttons === 2`; `src/core/InputManager.ts:184-195` injects `lookDeltaX = 640, lookDeltaY = 360`; `src/entities/CameraRig.ts:183-191` spins yaw by `-1.536 rad` and resets `aimLockTimer = 0`, causing all rifle shots to miss `vBefore` (`expect(vAfter!.hp).toBeLessThan(hpBefore)` fails).
   - **Reproduction (stale target race)**: When `teleportPlayerNearVehicle(page, 'sedan')` / `'taxi'` selects a vehicle cruising at 10–15 m/s, `vBefore` is read before `selectWeaponSlot` + `waitFrames(2)` (~160–480ms lag before firing) without `placeObstacleAheadOfVehicle`, allowing the vehicle to drive past `vBefore.position`.
   - **Fix**: In `F12.T6` (and `F13.T3`), call `placeObstacleAheadOfVehicle(page, target!.vehicleId, 5)` (or sample `vBefore` *after* `selectWeaponSlot`), and move the mouse to viewport center before `page.mouse.down({ button: 'right' })` (matching `startAiming` in `tier3-combinations.spec.ts:40-45`).

2. **[Low] `src/combat/WantedSystem.ts:794-805` — Orphaned hijacked roadblock jeep at `0★`**:
   - **Reproduction**: Reach `4★` (`heat >= 145`), hijack `police_rb_0`, evade until `wantedStars === 0` (`deactivateRoadblock` skips `police_rb_0` at `line 798` because `v.isPlayerControlled === true` and sets `rb.active = false`), then exit `police_rb_0` (`KeyE`). `police_rb_0` remains in `TrafficManager.externalVehicles` at `0★`.
   - **Fix**: Track hijacked roadblock vehicles in a `HIJACKED` check inside `WantedSystem.fixedUpdate` (mirroring `pursuitPool` lines `330-339`) so they are unregistered and parked once exited at `0★` or `> 160m` away.

3. **[Low] `src/ui/HUD.ts:338-340` — Hidden `perfPanel` text pre-populated**:
   - **Reproduction**: Call `getHudSnapshot(page)` right after boot before pressing `F3`; `root.textContent` already contains `'FPS: 0 | Draw Calls: 0'` (`F15.T5` at `tier1-features.spec.ts:1777` matches `/fps|draw/i` even if `F3` were never pressed).
   - **Fix**: Clear `perfPanel.textContent = ''` while `!this.perfVisible` (matching `speedBox` at `HUD.ts:555`), or check `offsetParent !== null` / visibility in `F15.T5`.

---

## 5. Verification Method

After applying the fixes above:
1. Run TypeScript & build checks:
   - `npx tsc --noEmit` (must exit 0 with `"strict": true`)
   - `npm run build` (must exit 0)
2. Verify `F12.T6` solo execution (invalidates Challenge 1 if it passes consistently):
   - `npx playwright test tests/e2e/tier1-features.spec.ts -g "F12.T6" --repeat-each=5`
3. Verify full E2E suite:
   - `npm test` (all Playwright specs in `tests/e2e/*.spec.ts` must pass with zero console/page errors, zero failed HTTP responses, zero external requests, and `drawCalls < 150`).
