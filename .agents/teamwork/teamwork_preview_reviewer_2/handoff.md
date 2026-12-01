# M5, M6 & E2E Contract Review Handoff

## Verdict

**APPROVE**

All M5 (Player, Camera, Crowds), M6 (Combat, Police, HUD, GameApp), cross-module integration contracts, and E2E test expectations (`smoke.spec.ts`, `mtown-harness.ts`, `tier1-features.spec.ts`, `tier2-boundaries.spec.ts`, `tier3-combinations.spec.ts`, `tier4-scenarios.spec.ts`) are structurally satisfied with **0 BLOCKER** and **0 MAJOR** issues. Six **MINOR** issues/edge cases are documented below for optional follow-up hardening.

---

## 1. Observation

### 1.1 Integrity & Purity Checks
- `grep_search` across `/Users/parth/code/mtown/src` for `https?://` returned **0 matches**.
- `grep_search` across `/Users/parth/code/mtown/src` for `TODO|FIXME|placeholder|stub|mock` returned **0 matches**.
- `index.html:1-59` and `src/ui/HUD.ts:12-261` contain zero external CDN URLs or fonts (`font-family: system-ui, ...`).
- `public/models/manifest.json:1-4` defines `{"models": []}` and `src/core/AssetLoader.ts:283-316` checks `virtual:model-manifest` + `/models/manifest.json` + GLB magic bytes `0x46546c67` before fetching `.glb` files (zero 404s).

### 1.2 M5 Player, Camera & Crowds
- **`KinematicCharacterController` & Locomotion (`src/entities/PlayerController.ts`)**:
  - `enableAutostep(0.45, 0.25, true)` and `enableSnapToGround(0.35)` at `src/entities/PlayerController.ts:203-204`.
  - Edge-triggered jump (`input.wasKeyPressed('Space') && (this.grounded || this.coyoteTimer > 0)`) at `src/entities/PlayerController.ts:529-535` sets `jumpGraceTicks = 2`, calls `disableSnapToGround()`, and keeps snap disabled while `this.verticalVel > 0` (`543-547`), preventing infinite flight (`InputManager.onKeyDown` ignores `e.repeat` at `src/core/InputManager.ts:138`).
  - `ShiftLeft`/`ShiftRight` sprint (`SPRINT_SPEED_MS = 9.8` vs `WALK_SPEED_MS = 5.4`, `AIM_SPEED_MS = 3.5`) at `src/entities/PlayerController.ts:505-512`.
  - Diagonal `WASD` normalization (`1 / Math.sqrt(moveLenSq)`) at `src/entities/PlayerController.ts:493-503`.
  - `KeyE` hijacking (`HIJACK_MAX_DISTANCE_M = 2.5`) calls `TrafficManager.findNearestHijackableVehicle` (`src/entities/PlayerController.ts:667-670`), which computes exact local-space 3D OBB distance across `this.allVehicles` (including `bus` and registered `police` units) at `src/vehicles/TrafficManager.ts:817-854`.
  - Safe exit (`findSafeVehicleExitPosition`, `src/entities/PlayerController.ts:768-869`) probes Left, Right, Rear, Front against sea (`isOverSea`), wall blockers (`EXIT_BLOCKER_FILTER` excluding `chassisCollider`), and downward ground (`EXIT_GROUND_FILTER`), falling back to vehicle roof or `findNearestRoadNode`.
  - `teleportNear` (`src/entities/PlayerController.ts:277-330`) calls `setTranslation`, `setNextKinematicTranslation`, and `this.engine.physics.world.propagateModifiedBodyPositionsToColliders()` at `src/entities/PlayerController.ts:312-314`.
- **`CameraRig` (`src/entities/CameraRig.ts`)**:
  - OTS right offset `AIM_OTS_RIGHT_OFFSET = 0.65` (`src/entities/CameraRig.ts:22, 439-441`) with hold-to-aim Right-Click (`input.isMouseDown(2)` at `src/entities/PlayerController.ts:361` and `src/combat/WeaponSystem.ts:366`).
  - Length-scaled vehicle framing (`Math.max(5.5, length * 1.45 + 1.8)`, `pivotY = y + Math.max(1.25, height * 0.72)`) at `src/entities/CameraRig.ts:415-425`.
  - World occlusion raycast (`OCCLUSION_GROUPS = WORLD_BUILDING | WORLD_SEAWALL | WORLD_GROUND`) at `src/entities/CameraRig.ts:34-39, 341-352`.
  - Synchronous 3-pass `aimCameraAt(target)` convergence (`src/entities/CameraRig.ts:130-223`) updates `camera.position`, `camera.lookAt`, and `camera.updateMatrixWorld(true)`.
- **`CrowdManager` & `RagdollSystem` (`src/entities/CrowdManager.ts`, `src/entities/RagdollSystem.ts`)**:
  - `TARGET_ACTIVE_PEDS = 80` (`>= 75`, `src/entities/CrowdManager.ts:22`) rendered across 6 `InstancedMesh`es sharing 1 material (`src/entities/CrowdManager.ts:758-800`; only `torsoMesh` has `castShadow = true`).
  - Non-sensor `PEDESTRIAN` colliders (`.setSensor(false)` at `src/entities/CrowdManager.ts:833` and `src/entities/RagdollSystem.ts:71`). `VEHICLE_CHASSIS_COLLISION_GROUPS` (`src/vehicles/VehicleController.ts:29-37`) excludes `PEDESTRIAN`, while `HITSCAN_FILTER` (`src/combat/WeaponSystem.ts:61-68`) includes `PEDESTRIAN`, so `EXCLUDE_SENSORS` hitscan hits pedestrians while vehicles do not bounce off standing pedestrians.
  - `getDebugState()` (`src/entities/CrowdManager.ts:605-622`) guarantees `strollingCount + fleeingCount + ragdollCount === activeCount`.
  - Gunfire (`GUNSHOT_FIRED`, 35m sphere / 12m ray corridor, `src/entities/CrowdManager.ts:227-229, 1266-1318`), explosion (`EXPLOSION_TRIGGERED` + `applyExplosionImpact`, `src/entities/CrowdManager.ts:230-244, 1344-1388`), vehicle OBB impact (`src/entities/CrowdManager.ts:430-501`), and sea avoidance (`src/entities/CrowdManager.ts:960, 1067, 1112-1140`) are implemented.

### 1.3 M6 Combat, Police, HUD, GameApp & main.ts
- **`ExplosionSystem` (`src/combat/ExplosionSystem.ts`)**:
  - Exactly 2 `InstancedMesh`es (`fireballMesh`, `smokeMesh` at `134-201`).
  - 1 permanent `PointLight` mounted with `intensity = 0` when idle (`205-209, 349-355`).
  - `DEFAULT_BLAST_RADIUS = 11` (`18`), `CHAIN_DELAY_SEC = 0.18` (`23`), `explodedVehicleIds` Set guard (`81, 225-228`) with periodic prune once recycled (`375-384`).
- **`WeaponSystem` (`src/combat/WeaponSystem.ts`)**:
  - Slots `1`–`4` (`WEAPON_CONFIGS` at `22-59`), hitscan + `ROCKET_SPEED_MS = 48` swept RPG using `castRayAndGetNormal` (`630, 705`) + sea-level detonation at `y <= SEA_LEVEL_Y` (`730-739`).
  - Exactly 3 `InstancedMesh`es (`tracerMesh`, `muzzleMesh`, `sparkMesh` at `228-324`).
  - Fires 0 shots in slot `1` (`MELEE`) or while `IN_VEHICLE` (`365-392`).
- **`WantedSystem` (`src/combat/WantedSystem.ts`)**:
  - `STAR_THRESHOLDS = [10, 45, 90, 145, 210]` (`18`), `TARGET_UNITS = [0, 1, 2, 3, 4, 5]` (`19`), `TARGET_ROADBLOCKS = [0, 0, 0, 0, 1, 2]` (`20`).
  - Pursuit spawn range `65m–135m` (`478`), zero-alloc CSR A* (`975-1123`), `< 40m` direct ramming (`595-605`), unstuck reverse (`575-580`), `TrafficManager.registerExternalVehicle` (`465-475`), 1 cone `InstancedMesh` (`149-160`).
- **`HUD` (`src/ui/HUD.ts`)**:
  - `#hud-root` enforces `pointer-events: none` (`index.html:47`, `src/ui/HUD.ts:16, 324`); only `.mt-perf-btn` has `pointer-events: auto`.
  - `F3` / button perf toggle (`src/ui/HUD.ts:336, 441-445, 461`) toggles CSS class `.is-hidden` with zero DOM node allocation/leaks.
  - Speed cleared immediately on `ON_FOOT` (`src/game/GameApp.ts:247-248`, `src/ui/HUD.ts:544-558`).
- **`GameApp` & `main.ts` (`src/game/GameApp.ts`, `src/main.ts`)**:
  - `main.ts:95-101` clears WebGL2 to `(0.043, 0.063, 0.125, 1.0)`, and `GameApp.ts:83-85` sets `engine.renderer.setClearColor(0x0b1020, 1.0); engine.renderer.clear();` immediately before any async awaits, preserving `smoke.spec.ts:65-69` assertions.
  - `GameApp.buildDebugState()` (`src/game/GameApp.ts:317-380`) exposes all `MTownDebugState` fields and merges registered external vehicles (Police Jeeps) into `traffic.vehicles` (`336-354`), keeping `0★` `vehicles.length === activeCount` (`F8.T1`) while supporting `F3.T6` police snapshot lookup.
  - Worst-case draw call count across 9 active chunks + ocean/coast + props + 44 AI vehicles + player + 80 pedestrians + combat + police roadblocks + shadow-map passes is `~100` (`< 150`).

---

## 2. Findings (All MINOR — Non-Blocking)

### [MINOR] 1. Shared `proceduralBodyMaterial` mutated on vehicle explosion
- **Where**: `src/vehicles/VehicleController.ts:726-766`, `src/core/AssetLoader.ts:208-213, 490`
- **What**: `AssetLoader.createProceduralVehicle` assigns a single shared `this.proceduralBodyMaterial` to every procedural vehicle's `bodyMesh`. When any vehicle explodes (`hp <= 0`), `VehicleController.applyCharredDirectTint()` mutates `m.color.setHex(0x262626)` on that shared material (and `restoreDirectBodyTint()` resets it to `0xffffff`).
- **Why**: Pooled AI vehicles use `VehicleInstancer.bodyMaterial`, so they are unaffected, **but** any undamaged procedural vehicle subsequently entered by the player (`isPlayerControlled = true`, direct `asset.group` visible) will appear darkened/charred until `repair()` runs on some vehicle.
- **Suggestion**: Clone the material when charring in `VehicleController`, or swap to a dedicated charred material reference without mutating `AssetLoader.proceduralBodyMaterial`.

### [MINOR] 2. Double crowd-explosion processing per detonation
- **Where**: `src/combat/ExplosionSystem.ts:295, 323-327`, `src/entities/CrowdManager.ts:230-244, 407-416`
- **What**: `ExplosionSystem.triggerExplosion()` emits `EXPLOSION_TRIGGERED` (which `CrowdManager` listens to and processes via `applyExplosionInternal`) and then also directly invokes `this.crowdManager.applyExplosionImpact(...)` (which runs `applyExplosionInternal` a second time for the same blast).
- **Why**: Functionally guarded by `slot.hitCooldown > 0 && slot.state === 'RAGDOLL'` (`src/entities/CrowdManager.ts:1364`), so pedestrians are not double-launched, but it unnecessarily iterates all 80 slots twice per explosion.
- **Suggestion**: Remove either the direct `applyExplosionImpact` call or the `EXPLOSION_TRIGGERED` listener in `CrowdManager`.

### [MINOR] 3. Post-`aimCameraAt` Right-Click aiming shifts ray laterally by `+0.65m`
- **Where**: `src/entities/CameraRig.ts:130-223, 432-443`
- **What**: `aimCameraAt(target)` solves `(yaw, pitch)` using the *current* `player.isAiming` framing (`rightOffset = 0`, `dist = 4.8` when not aiming). If a caller (e.g., `tests/e2e/tier3-combinations.spec.ts:544-547`, `tests/e2e/tier1-features.spec.ts:1383-1392`) invokes `aimCameraAt` first and *then* holds Right-Click (`isAiming = true`), `update()` shifts the camera `+0.65m` right and `2.45m` forward while keeping the old `(yaw, pitch)`, shifting the aim ray `+0.65m` laterally.
- **Why**: `11m` RPG blasts and `1.8m`-wide sedans (`halfWidth = 0.90m > 0.65m`) still register hits, though narrow targets (`0.28m`-radius pedestrians or `1.42m`-wide rickshaws) could be grazed/missed if Right-Click is pressed after `aimCameraAt`.
- **Suggestion**: Engage Right-Click before `aimCameraAt` in tests targeting narrow objects with hitscan, or optionally re-converge on aim transition when an aim target was recently set.

### [MINOR] 4. Priority-ordered `if/else if` for `Digit1`–`Digit4` in a single fixed tick
- **Where**: `src/combat/WeaponSystem.ts:356-359`, `src/entities/PlayerController.ts:343-346`
- **What**: Checking `if (wasKeyPressed('Digit1')) ... else if (wasKeyPressed('Digit2')) ...` means if two weapon keys are tapped within the same fixed frame (`< 16.7ms` or 1 slow SwiftShader frame), the lower slot number wins rather than the most recent keydown.
- **Why**: Current E2E tests (`F12.B1`, `F15.B2`) end on `Digit1` (highest priority) and hold keys for 25ms, so they pass, but rapid `1 -> 2` taps within a single slow frame could stay on `1`.
- **Suggestion**: Track last-pressed weapon key in `InputManager` or check in reverse/timestamp order if needed.

### [MINOR] 5. Hijacked roadblock jeep cleanup & `SpotLight` shader permutation
- **Where**: `src/combat/WantedSystem.ts:793-804`, `src/vehicles/VehicleController.ts:308-334`
- **What**: (a) If a player hijacks a `4★/5★` roadblock jeep, drops stars `< 4` (`deactivateRoadblock` skips `isPlayerControlled`), and later exits, that jeep stays in `TrafficManager.externalVehicles` until `4★` re-activates that roadblock. (b) `VehicleController.ensurePlayerHeadlight` dynamically adds/removes a `THREE.SpotLight` on hijack/exit, changing `NUM_SPOT_LIGHTS` in scene shaders.
- **Why**: Minor lifecycle/hitch edge cases; neither breaks E2E invariants nor exceeds draw-call budgets.

### [MINOR] 6. 1-second prune window on `explodedVehicleIds` & hidden perf text in `HUD`
- **Where**: `src/combat/ExplosionSystem.ts:375-384`, `src/ui/HUD.ts:340`
- **What**: (a) `explodedVehicleIds` is pruned every `1.0s`, so a repaired police unit destroyed again within `< 1.0s` would skip its chain explosion. (b) `HUD` initializes `perfPanel.textContent = 'FPS: 0 | Draw Calls: 0'` while `.is-hidden`, so `#hud-root` `textContent` contains `FPS`/`Draw Calls` even before `F3` is pressed.

---

## 3. Logic Chain

1. Static inspection of `src/core/`, `src/entities/`, `src/combat/`, `src/ui/`, `src/game/`, `src/vehicles/`, `src/world/`, and `src/main.ts` confirms all M5/M6 interfaces in `PROJECT.md` and `src/core/types.ts` are implemented with zero stubs, zero external URLs, and pre-allocated scratch math in hot loops.
2. Tracing E2E helpers (`tests/e2e/helpers/mtown-harness.ts`) and specs (`smoke.spec.ts`, `tier1`–`tier4`) against runtime paths confirms:
   - `smoke.spec.ts` clear-color `[0.043, 0.063, 0.125, 1.0]` is preserved before `await`s (`GameApp.ts:84-85`).
   - `F3.T6` and `F8.T1` both hold via `GameApp.buildDebugState()` merging `externalVehicles` into `traffic.vehicles` only when active (`GameApp.ts:336-354`).
   - `F11` crowd FSM sum invariant and non-sensor `PEDESTRIAN` hitscan vs vehicle non-collision hold (`CrowdManager.ts:33-39, 605-622, 833`).
   - `F12`–`F15` weapon slots, RPG sweep/detonation, 5★ wanted thresholds/roadblocks, and `#hud-root` `pointer-events: none` / speed clear hold.
   - `F16` worst-case draw calls (`~100`) remain comfortably under `< 150`.
3. The 6 identified issues are all **MINOR** (visual material tint sharing, redundant loop, post-aim OTS shift, single-frame digit priority, roadblock hijack orphan, and 1s prune / hidden text initialization), none of which block approval.

---

## 4. Caveats

- **Static-only verification**: Per dispatch constraint (`NEVER call run_command`), neither `npm run typecheck`, `npm run build`, nor `npm test` (Playwright WebGL suite) was executed by this reviewer. All findings are derived from source-level static analysis and cross-file contract tracing.
- **Boot timing note**: `smoke.spec.ts:46-69` reads `gl.getParameter(gl.COLOR_CLEAR_VALUE)` immediately after `page.goto('/')`; if `app.init()` ever completed and rendered frame 1 before `page.evaluate` executed, Three.js's `scene.background` clear would overwrite `COLOR_CLEAR_VALUE` (currently mitigated by async Rapier WASM init + chunk JSON fetches).

---

## 5. Conclusion

**APPROVE.** M5, M6, cross-module integration, and E2E test compatibility are solid and ready for M7 build/test execution. The 6 MINOR findings above can be addressed opportunistically if desired.

---

## 6. Verification Method

Run the project verification suite in `/Users/parth/code/mtown` to confirm static typechecking, production bundling, and full Playwright WebGL execution:
1. `npm run typecheck` — must exit 0 with zero TypeScript errors (`"strict": true`).
2. `npm run build` — must produce `dist/` with zero errors.
3. `npm test` — runs `smoke.spec.ts` and `tier1`–`tier4` specs against `vite preview` at `http://127.0.0.1:4173`; inspect for zero uncaught errors, zero external requests, and all assertions passing.
4. **Invalidation conditions**: Any failure in `F12.T6` (aimed hitscan after Right-Click), `smoke.spec.ts` `COLOR_CLEAR_VALUE`, or `drawCalls >= 150` under Night + Police pursuit should trigger immediate re-inspection of Findings #3, Boot timing caveat, or `VehicleController.ensurePlayerHeadlight`.
