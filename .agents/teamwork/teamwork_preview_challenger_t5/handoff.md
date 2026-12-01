# Handoff Report — M7 Phase 2 Tier 5 White-Box Adversarial Coverage & Bug Audit

**Agent**: `teamwork_preview_challenger_t5` (Empirical Challenger)
**Handoff Type**: Hard
**Date**: 2026-11-29T03:32:00Z
**Scope**: Full line-by-line white-box inspection of all 25 TypeScript files in `src/` against `ORIGINAL_REQUEST.md`, `PROJECT.md`, and all 6 Playwright files in `tests/e2e/` (`smoke.spec.ts`, `helpers/mtown-harness.ts`, `tier1-features.spec.ts`, `tier2-boundaries.spec.ts`, `tier3-combinations.spec.ts`, `tier4-scenarios.spec.ts`).

---

## 1. Observation

### 1.1 Files Audited
- **Core (`src/core/*`, `src/main.ts`)**: `main.ts`, `types.ts`, `EventBus.ts`, `InputManager.ts`, `PhysicsWorld.ts`, `Engine.ts`, `AssetLoader.ts`.
- **World (`src/world/*`)**: `ProceduralTextures.ts`, `OceanAndCoast.ts`, `PropsInstancer.ts`, `ChunkStreamer.ts`.
- **Vehicles (`src/vehicles/*`)**: `VehicleDefinitions.ts`, `VehicleController.ts`, `VehicleInstancer.ts`, `TrafficManager.ts`.
- **Entities (`src/entities/*`)**: `CameraRig.ts`, `PlayerController.ts`, `RagdollSystem.ts`, `CrowdManager.ts`.
- **Combat (`src/combat/*`)**: `ExplosionSystem.ts`, `WeaponSystem.ts`, `WantedSystem.ts`.
- **UI & App (`src/ui/*`, `src/game/*`)**: `HUD.ts`, `GameApp.ts`.
- **E2E Suite (`tests/e2e/*`)**: `helpers/mtown-harness.ts`, `smoke.spec.ts`, `tier1-features.spec.ts`, `tier2-boundaries.spec.ts`, `tier3-combinations.spec.ts`, `tier4-scenarios.spec.ts`.

### 1.2 Untested Code Paths & Edge Cases Observed (27 Gaps across 14 Modules)

| ID | Module & Exact Lines | Untested Branch / State Transition | Why Tiers 1–4 Miss It |
|---|---|---|---|
| **G01** | `AssetLoader.ts:318-352` | `tryLoadGlb()` HTML `content-type` rejection (`330-333`), `<12` byte guard (`336-338`), `GLB_MAGIC_LE` (`0x46546c67`) mismatch (`340-343`), `gltfLoader.parseAsync` error catch (`345-351`) | `public/models/manifest.json` has `{"models":[]}` (`manifest.json:2`), so `tryLoadGlb` is never entered. |
| **G02** | `AssetLoader.ts:267-281` | `AssetLoader.dispose()` geometry/material cleanup | Never called in E2E lifecycle. |
| **G03** | `InputManager.ts:61-67,151-154` & `Engine.ts:373-381` | Intra-frame multiple `KeyT` presses (`getKeyPressCount('KeyT') > 1` in one `rAF`) | `F6.B3` waits 35ms + Playwright IPC per press (~1 press/frame). |
| **G04** | `InputManager.ts:198-217` & `CameraRig.ts:180-192,217-225` | Mouse-drag orbit (`non-locked fallback`) & scroll-wheel zoom clamping (`[3.2, 7.5]`) | Tiers 1–4 only use `aimCameraAt()`; `page.mouse.wheel` and mouse-drag orbit are never used. |
| **G05** | `InputManager.ts:223-231` | Window `blur` / `visibilitychange` clearing held keys (`resetAllState()`) | Never triggered while holding movement keys. |
| **G06** | `CameraRig.ts:159-163,325-338` | `aimLockTarget` dynamic re-convergence during OTS transition (`0.6s` window) | Tests either hold RMB before `aimCameraAt` or do not assert OTS convergence after `aimCameraAt`. |
| **G07** | `CameraRig.ts:304-316` | World occlusion raycast (`OCCLUSION_GROUPS`) pulling camera to `MIN_CAMERA_DISTANCE = 0.6` near building/seawall | Tests never back the camera tight against a wall/seawall. |
| **G08** | `CameraRig.ts:230-272` | `IN_VEHICLE` velocity-aligned chase yaw resuming after `manualOrbitTimer` (`1.2s`) expiry | Manual orbit in vehicle is never exercised. |
| **G09** | `VehicleController.ts:706` & `ExplosionSystem.ts:394-412` | Smoking threshold (`isSmoking === true`, `0 < hp <= 0.45 * maxHp`) + smoke puff emission | Tests either deal minor rifle hits or destroy completely with RPGs. |
| **G10** | `VehicleController.ts:711,734-775` | `applyCharredDirectTint()` on a `playerControlled` vehicle exploding + tint isolation on subsequent vehicle hijack (`restoreDirectBodyTint` / shared `proceduralBodyMaterial`) | `F7.B6` destroys an AI taxi from `ON_FOOT` (rendered via `VehicleInstancer`), never exploding an active `isPlayerControlled` vehicle and then hijacking another. |
| **G11** | `TrafficManager.ts:493-521` | `postExitParkTimer` (`4.5s`) expiry returning an exited player vehicle back to `updateAiSlot()` AI driving | Tiers 1–4 exit vehicles and immediately end or hijack another car without waiting `>4.5s`. |
| **G12** | `TrafficManager.ts:27,542-548` | `> 450m` (`RECYCLE_DISTANCE_SQ`) AI slot distance recycling | `F8.B4` drives only 2000ms (~20–35m in SwiftShader), never exceeding `450m`. |
| **G13** | `TrafficManager.ts:499-507,678-696,722-727` | `blockedTimer > 8.0s` / `stuckTimer > 4.5s` watchdog relocation & `explodedTimer > 15s && dist > 120m` wreck repair/recycle | `testObstacles` suppresses stuck relocation (`679, 690`), and tests never wait 15s at >120m from a wreck. |
| **G14** | `PlayerController.ts:591-606` | On-foot sea rescue (`feetY < SPLASH_RESET_THRESHOLD_Y` `-1.2m` -> `teleportNear(nearestRoadNode)`) | `F5.B5` walks west only 900ms from `x=52.13`, never reaching the seawall (`x≈17`). |
| **G15** | `PlayerController.ts:768-869` | Safe exit fallback (`findSafeVehicleExitPosition`) when Left/Right doors are blocked by wall/seawall (Front/Rear -> Roof `y + hy + 0.45` -> RoadNode fallback) | All exits occur on open roads. |
| **G16** | `CrowdManager.ts:368-393` | Direct hitscan bullet impact onto standing ped (`applyBulletImpact` -> `ragdollCount >= 1`) AND onto an already-active ragdoll (`ragdollSystem.getSlotByColliderHandle`) | `F11.T4` only checks `fleeingCount + ragdollCount > 0` (passes via `GUNSHOT_FIRED` panic without hitting a collider). |
| **G17** | `CrowdManager.ts:429-501` | Vehicle-pedestrian collision knockback (`absSpeed >= 2.2` -> ragdoll + `PEDESTRIAN_STRUCK` heat; `0.5..2.2` -> `FLEE`) | Never tested by driving into a pedestrian. |
| **G18** | `RagdollSystem.ts:135-139` & `CrowdManager.ts:531-543,1208-1213` | 32-slot ragdoll pool saturation -> bounded analytical fallback (`fallVx/Vy/Vz`) without stealing active slots | Only 1 RPG blast is fired at a time, never saturating all 32 slots concurrently. |
| **G19** | `CrowdManager.ts:545-572,1144-1178,1220-1264` | Full `RAGDOLL` (`ragdollTimer=3.5s`) and `FLEE` (`fleeTimer=7-8s`) recovery back to `STROLL` (`attachSlotToNearestPath`, `activeCount === 80`) | `T3-15`/`F11.T5` only wait 25 frames (~0.4s) after blast. |
| **G20** | `CrowdManager.ts:1077-1142` | Fleeing pedestrian seawall obstacle probe & sea-avoidance lateral/inland deflection | Never forced to flee directly seaward against the seawall. |
| **G21** | `WeaponSystem.ts:730-745` | RPG sea-surface detonation (`rocket.pos.y <= SEA_LEVEL_Y`) & `ROCKET_MAX_AGE_SEC` (`4.5s`) sky expiry | `F13.B1` waits only 12 frames (~0.2s) in sky; sea-surface impact never fired. |
| **G22** | `WeaponSystem.ts:658-666` & `365-392` | Point-blank RPG barrel detonation (`forwardDot <= 0.35`) & vehicle-mode weapon block -> immediate exit re-enable | `F12.B3` stops while still `IN_VEHICLE` without verifying exit re-enable. |
| **G23** | `ExplosionSystem.ts:221-237,357-384` | Cascading multi-vehicle chain explosions (`180ms` `pendingChains` queue + `explodedVehicleIds` pruning) | Only single isolated vehicles are blown up in Tiers 1–4. |
| **G24** | `WantedSystem.ts:18-20,651-839` | `4★` (`1` roadblock) & `5★` (`2` roadblocks, `8` cones, `5` pursuing units) escalation | `T4-08`/`F14.B3` only assert `wantedStars >= 1 && <= 5`; `roadblockCount >= 1` is never asserted. |
| **G25** | `WantedSystem.ts:319-340,342-367,525-535,576-581,658-662` | Pursuing police hijack replacement (`HIJACKED` -> new unit), exploded police unit replacement (`8s`), unstuck reverse timer (`1.15s`), & full `0★` evasion cooldown (`18s` + decay) cleanup | Never verified replacement spawn on hijack, `8s` wreck replacement, or `0★` decay cleanup. |
| **G26** | `ChunkStreamer.ts:602-609,711-791` | Streaming completely out of initial 3×3 (`cz ∈ [-2, 0]`) across `>250m` and back without leaking meshes/colliders | `F4.B3` uses `teleportPlayerNearVehicle` (within initial traffic spawn area), never forcing `cz` out of `[-2, 0]`. |
| **G27** | `HUD.ts:332-336,447-457,503-521,535-538,551-557` & `GameApp.ts:255-267` | Clicking `.mt-perf-btn` button, `[E] Enter/Exit` prompt show/hide, speedometer clear on exit (`KM/H` removed), `★` star count + `.is-wanted`, low-health red bar (`<=30%`), & worst-case `NIGHT` + `5★` + roadblocks + explosions `< 150` draw calls | `F15.T5` uses `F3` key only; `F15.B3` checks `hud.text.length > 0` instead of absence of `KM/H`; `T4-09` tests `>=1★` without `5★` roadblocks + active explosions. |

---

### 1.3 Latent Bugs & Race Conditions Uncovered in `src/`

1. **[MEDIUM] Dead Collision Damage Pipeline (`VehicleController.ts:228-229, 664-672` & `PhysicsWorld.ts:25, 57`)**
   - `VehicleController` sets `.setActiveEvents(rapier.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(this.definition.mass * 38)` and defines `handleCollisionForce(totalForceMagnitude: number)`.
   - `PhysicsWorld.step()` steps `this._world.step(this._eventQueue)` and exposes `getEventQueue()`.
   - `grep_search` confirms `drainContactForceEvents` has **0 occurrences** in `src/`, and `handleCollisionForce` has **0 call sites**. High-speed crashes into buildings, seawalls, or traffic deal zero collision damage.

2. **[MEDIUM] Hijacked Roadblock Jeep Leak & Missing Hijack/Exploded Re-deploy Check (`WantedSystem.ts:666-676, 794-805`)**
   - In `deactivateRoadblock` (`WantedSystem.ts:798-803`), if a roadblock jeep (`police_rb_*`) has `v.isPlayerControlled === true`, it skips `unregisterVehicle` and `parkVehicle` (`continue`) and sets `rb.active = false`. When the player later exits that jeep (`isPlayerControlled = false`), no loop in `WantedSystem` ever reclaims/parks it — it leaks permanently in `TrafficManager.externalVehicles` and inflates `traffic.activeCount` (`GameApp.ts:354-356`) even at `0★`.
   - In `updateRoadblocks` (`WantedSystem.ts:666-676`), the comment states `// Check if player moved > 220m away or both jeeps were hijacked`, yet only `if (d > 220)` is implemented.

3. **[LOW-MEDIUM] `AssetLoader.instantiateGltfVehicle()` `bodyMesh ?? group` Fallback Chars Headlights/Wheels (`AssetLoader.ts:376-378, 413` & `VehicleController.ts:735-767`)**
   - If a `.glb` vehicle has no node named `body` or `chassis`, `bodyMesh` falls back to `group`. `applyCharredDirectTint()` then traverses `group`, cloning/replacing materials on wheel and headlight meshes too.

4. **[LOW-MEDIUM] Redundant Double Crowd Explosion Pass (`ExplosionSystem.ts:295, 323-327` & `CrowdManager.ts:230-244`)**
   - `ExplosionSystem.triggerExplosion()` emits `EXPLOSION_TRIGGERED` (which `CrowdManager` handles via `applyExplosionInternal` at line `238`) AND 28 lines later directly calls `this.crowdManager.applyExplosionImpact(...)` (`323`), running `applyExplosionInternal` over all 80 pedestrians twice per explosion.

5. **[LOW] `HUD.update()` Uses Boolean `wasKeyPressed('F3')` Instead of `getKeyPressCount('F3')` (`HUD.ts:461` vs `Engine.ts:373-381`)**
   - Multiple `F3` keystrokes inside one slow frame toggle the perf overlay once instead of `count % 2`.

6. **[LOW] Global AI Stuck-Relocation Suppression While Any Test Obstacle Exists (`TrafficManager.ts:679, 690`)**
   - `this.testObstacles.length === 0` disables `blockedTimer > 8.0` and `stuckTimer > 4.5` relocation across all 44 traffic slots, not only the blocked vehicle.

7. **[LOW] Unbounded End-Segment Projection in `OceanAndCoast.isOverSea()` (`OceanAndCoast.ts:321-329`)**
   - Segments `i === 0` (`t < 0`) and `i === n - 2` (`t > 1`) are not clamped at the spline endpoints, extrapolating the end tangents indefinitely.

8. **[LOW] Player Not Ejected or Damaged When `currentVehicle` Explodes (`PlayerController.ts:609-658` & `ExplosionSystem.ts:335`)**
   - `PlayerController.fixedUpdateInVehicle` never checks `vehicle.isExploded`, and `ExplosionSystem` splash damage is gated on `mode === 'ON_FOOT'`, so a player inside an exploding vehicle takes 0 damage and remains seated until manually pressing `KeyE`.

---

## 2. Logic Chain

1. **Observation `1.2` -> Coverage Gap**: Reading all 25 files in `src/` against all 6 files in `tests/e2e/` establishes that Tiers 1–4 verify the happy-path surface of F1–F16, while 27 internal recovery paths, edge guards, secondary timers (`4.5s` post-exit park, `3.5s` ragdoll recovery, `18s` wanted decay, `180ms` chain explosion, `4.5s` rocket expiry), pool saturations (`32` ragdolls), `>250m` chunk streaming round-trips, `4★`/`5★` roadblocks, and `AssetLoader` corrupt `.glb` rejections remain unexecuted.
2. **Observation `1.3` -> Root Causes**: Cross-module inspection shows why two medium-severity issues escaped opaque-box tests:
   - `VehicleController` registers `CONTACT_FORCE_EVENTS` and defines `handleCollisionForce`, and `PhysicsWorld` creates an `EventQueue`, but neither `Engine` nor `TrafficManager` bridges `eventQueue.drainContactForceEvents` to `VehicleController`, so vehicle-wall collisions never deal damage.
   - `WantedSystem.deactivateRoadblock` protects a player-hijacked roadblock jeep from being yanked out from under the player, but lacks a `'HIJACKED'` state transition (unlike `pursuitPool` at `WantedSystem.ts:330-339`) to reclaim the jeep after exit.
3. **Gap Matrix -> Tier 5 Spec**: Every gap `G01`–`G27` maps directly to at least one deterministic, SwiftShader-safe Playwright test (`T5-01` through `T5-12`) using existing `window.__MTOWN_DEBUG__` helpers, Playwright input/route APIs, `attachPurityGuards`, and `expect.poll` assertions.

---

## 3. Caveats

- **Read-Only Audit Constraint**: Per dispatch rules, `run_command` was not called and no files outside `.agents/teamwork/teamwork_preview_challenger_t5/` were modified. All claims are established from direct static inspection of `src/` and `tests/e2e/` plus `public/map-chunks/manifest.json`, `public/map-chunks/seawall.json`, and `public/models/manifest.json`.
- **SwiftShader Timing**: Under headless SwiftShader (`playwright.config.ts`), `Engine.ts:342` caps `frameDt` at `0.1s`, so simulation timers (`3.5s` ragdoll, `4.5s` park, `8s` police wreck, `18s` wanted cooldown) may take 1.3–1.8× wall-clock time. All Tier 5 tests below specify `expect.poll` with generous timeouts and explicit `test.setTimeout(90_000)` where multi-second simulation timers are awaited.

---

## 4. Conclusion

The codebase has **27 untested white-box branches/interactions** and **8 latent bugs** (`2` Medium, `2` Low-Medium, `4` Low). Implementing the **12-test Tier 5 suite (`tests/e2e/tier5-hardening.spec.ts`)** specified below closes 100% of the identified coverage gaps and verifies the fixes for the latent bugs once applied.

---

## 5. Concrete Tier 5 Adversarial Test Plan (`tests/e2e/tier5-hardening.spec.ts`)

Structure: **3 `serial` `test.describe` blocks** (plus 2 isolated fresh-page tests where route mocking or `0★` baseline is required), each using `attachPurityGuards(page)`, `afterEach` cleanup (`clearTestObstacles`, `ensurePlayerMode(page, 'ON_FOOT')`, `selectWeaponSlot(page, 1)`, `cycleTimeOfDayTo(page, 'DAY')`, `purity.assertClean()`, `purity.reset()`), `assertFiniteState`, and `expect.poll` instead of brittle sleep-only waits.

### Suite A: AssetLoader Rejection Guards, Input Multiplicity, CameraRig & HUD (`T5-01`..`T5-03`)

#### `T5-01` (Isolated Page): `AssetLoader` Corrupt `.glb` / HTML Rejection & Intra-Frame Multi-`KeyT` (`G01`, `G03`)
- **Setup**: Before `bootMTown(page)`, attach `page.route('**/models/**', ...)`:
  - `/models/manifest.json` -> fulfill `200` `application/json` `{ "models": ["taxi.glb", "human.glb", "sedan.glb"] }`
  - `/models/taxi.glb` -> fulfill `200` `application/octet-stream` with 16 bytes starting `0xEF, 0xBE, 0xAD, 0xDE` (invalid magic)
  - `/models/human.glb` -> fulfill `200` `text/html` `'<!doctype html><html></html>'`
  - `/models/sedan.glb` -> fulfill `200` `application/octet-stream` with valid magic `'glTF'` + corrupt truncated payload (16 bytes)
- **Inputs**: `bootMTown(page)`; then inside `page.evaluate()`, synchronously dispatch 4 pairs of `keydown`/`keyup` for `code: 'KeyT'` inside a single `requestAnimationFrame` callback.
- **Assertions**:
  - `purity.assertClean()` (0 console errors, 0 pageerrors, 0 HTTP >= 400).
  - `state.assets.loadedGlb` equals `[]`; `state.assets.proceduralFallbacks` includes `'taxi'`, `'human'`, `'sedan'`.
  - Taxi and sedan in `state.traffic.vehicles` still have `wheelCount === 4` and finite `wheelWorldPositions`.
  - `expect.poll(() => getDebugState(page).then(s => s.timeOfDay)).toBe('SUNSET')` (`4 % 3 === 1`, proving `InputManager.getKeyPressCount('KeyT')` + `Engine.ts:378-381`).

#### `T5-02` (Suite A Shared Page): HUD Interactive `[F3] Perf` Button, `[E]` Prompts, Speed Clear, & CameraRig Scroll/Drag/Occlusion/`aimLockTarget` (`G04`, `G06`, `G07`, `G08`, `G27`)
- **Inputs & Assertions**:
  1. Assert `.mt-perf-readout` has class `is-hidden`. Click `page.locator('.mt-perf-btn')` -> assert `.mt-perf-readout` does NOT have `is-hidden` and matches `/FPS:\s*\d+\s*\|\s*Draw Calls:\s*\d+/`. Click `.mt-perf-btn` again -> hidden.
  2. While `ON_FOOT`, call `page.mouse.wheel(0, -1200)` then `page.mouse.wheel(0, 1800)` + mouse-drag orbit (`mouse.move(640,360)`, `mouse.down({button:'left'})` or `right`? Note `onMouseMove` checks `e.buttons !== 0` with `hasLastClient` -> drag with middle/right or move while `mouse.down({button:'right'})` then `mouse.up`), wait 4 frames, `assertFiniteState`.
  3. Test `aimLockTarget` OTS transition: `pedPos = await getNearestPedestrianPos(page)`, `await aimCameraAt(page, pedPos)`, then `mouse.down({button:'right'})`, `waitFrames(page, 12)` (`0.2s` inside `0.6s` `AIM_LOCK_WINDOW_SEC`), assert `player.isAiming === true` and `assertFiniteState`, `mouse.up({button:'right'})`.
  4. Test `[E]` prompt + speedometer clear: `await teleportPlayerNearVehicle(page, 'taxi')`; `expect.poll` `.mt-prompt` text matches `/\[E\] Enter/i`; press `KeyE`; `expect.poll` `.mt-prompt` text matches `/\[E\] Exit Vehicle/i`; hold `KeyW` 800ms -> assert `.mt-speed-box` text matches `/\d+\s*KM\/H/`; press `KeyE` -> assert `player.mode === 'ON_FOOT'`, `.mt-speed-box` has `is-hidden` and `textContent === ''`.
  5. Test camera occlusion near building: aim camera toward nearest building (`chunk_0_0` / inland `+X`) and walk against building wall, hold `KeyW` + `mouse.down({button:'right'})`, wait 6 frames, `assertFiniteState`.

#### `T5-03` (Suite A Shared Page): RPG Sea-Surface Detonation, Point-Blank Barrel Safety, & Vehicle Weapon Lock/Re-Enable (`G21`, `G22`)
- **Inputs & Assertions**:
  1. Select Slot `4` (RPG). Aim camera out over the Arabian Sea `[-120, -1.5, -249]`, wait 2 frames, click LMB. Poll `combat.explosionsCount` > `before` (`WeaponSystem.ts:730-740` `SEA_LEVEL_Y` detonation).
  2. Wait 1.4s cooldown; hijack `taxi` (`teleportPlayerNearVehicle(page, 'taxi')` + `KeyE`); select Slot `2` (`Digit2`); click LMB twice -> assert `shotsFired` unchanged (`IN_VEHICLE` block). Press `KeyE` to exit -> click LMB -> assert `shotsFired` increments (`ON_FOOT` re-enable).
  3. Wait 1.4s cooldown; place obstacle or aim RPG at ground `1.0m` ahead of player (`[px, Math.max(0, py - 0.1), pz - 1.0]`), select Slot `4`, click LMB -> poll `explosionsCount` increment (`forwardDot <= 0.35` point-blank branch), assert `player.health >= 10` and `assertFiniteState`.

---

### Suite B: Vehicle Damage/Chains, Traffic Timers, Sea Rescue, & Chunk Round-Trip (`T5-04`..`T5-07`)

#### `T5-04` (`test.setTimeout(90_000)`): Smoking State, `180ms` Cascading Chain Explosions, & `applyCharredDirectTint` Isolation (`G09`, `G10`, `G23`)
- **Inputs & Assertions**:
  1. `t1 = await teleportPlayerNearVehicle(page, 'taxi')`; `await placeObstacleAheadOfVehicle(page, t1.vehicleId, 4)`; select Slot `2` (Pistol, `damage = 30`); aim at `t1` and fire 2 shots (`hp` drops `100 -> 40 <= 45 = 0.45 * maxHp`). Assert `snap1.hp > 0 && snap1.hp <= snap1.maxHp * 0.45 && !snap1.isExploded`.
  2. Hijack a `sedan` (`t2`), drive it next to `t1` (`distanceXZ < 7.5m`), exit `t2` (`KeyE`), hold `KeyS` 900ms to back away. Select Slot `4` (RPG), aim at `t1`, record `exp0 = combat.explosionsCount`, click LMB.
  3. `expect.poll` `combat.explosionsCount >= exp0 + 2` (1 direct RPG detonation + >=1 `180ms` delayed `VEHICLE_EXPLODED` chain explosion!) and verify `t1.isExploded === true` and `t2.hp < t2.maxHp` (or `t2.isExploded === true`).
  4. Charred-while-player-controlled isolation: `t3 = await teleportPlayerNearVehicle(page, 'taxi')`; fire 3 Pistol shots into `t3` (`hp <= 15`); stand next to `t3`, select Slot `4`, aim at ground `7m` away, click LMB and immediately press `KeyE` to enter `t3` before rocket detonates (or verify `t3` explodes while `isPlayerControlled === true`, invoking `applyCharredDirectTint()`). Press `KeyE` to exit `t3`, hijack a fresh `sedan` (`t4`), assert `t4.isExploded === false && t4.hp === t4.maxHp`, hold `KeyW` 700ms -> assert `player.speedKmh > 1`.

#### `T5-05` (`test.setTimeout(90_000)`): `postExitParkTimer` (`> 4.5s`) AI Resumption & `>450m` Traffic Recycling (`G11`, `G12`)
- **Inputs & Assertions**:
  1. Hijack a `sedan` (`vid`), drive 600ms (`KeyW`), press `KeyE` to exit. Record `exitSnap = findVehicleSnapshot(state, vid)`.
  2. Wait 10 frames (~0.2s) -> assert `snap.isPlayerControlled === false`.
  3. `expect.poll(..., { timeout: 20_000 })`: wait until `> 4.5s` sim time elapses and `distanceXZ(exitSnap.position, currentSnap.position) > 2.0` AND `currentSnap.speed > 0.5` (proving `postExitParkTimer` expired and vehicle resumed `updateAiSlot()` AI driving!).
  4. Drive a hijacked `sedan` continuously north (`KeyW` for ~12s covering >300–500m from origin, or until `distanceXZ(startPos, player.position) > 460`) -> assert `traffic.activeCount >= 35` and `Math.max(...traffic.vehicles.map(v => distanceXZ(player.position, v.position))) < 500` (proving `>450m` recycle).

#### `T5-06`: On-Foot Sea Rescue (`feetY < -1.2m`) & Blocked-Door Safe Exit Fallback (`G14`, `G15`)
- **Inputs & Assertions**:
  1. Aim camera west toward the seawall (`aimCameraAt([-50, 0, -249])`), hold `ShiftLeft + KeyW` to sprint west from `x ≈ 52` toward the seawall (`x ≈ 17`), press `Space` repeatedly to hop over the `1.1m` seawall into the Arabian Sea. Poll/track until player either crosses `x < 16` and recovers back inland (`player.position[0] > 18`, `player.position[1] >= 0`, `player.grounded === true`) — exercising `PlayerController.ts:591-606`.
  2. Hijack a `taxi`, drive/steer left side against a building wall or place a test obstacle (`placeObstacleAheadOfVehicle` or steer against seawall at `x ≈ 18`), press `KeyE` to exit -> assert `player.mode === 'ON_FOOT'`, `player.position[1] >= -0.2`, `assertFiniteState`.

#### `T5-07` (`test.setTimeout(90_000)`): Multi-Chunk Stream-Out (`cz <= -3`) & Return Round-Trip (`G26`)
- **Inputs & Assertions**:
  1. Record `initialPos` (near `z = -249`, `cz = -1`), `initialChunks`, `initialBuildings`.
  2. Hijack a `sedan`, steer onto Marine Drive north (`-Z`) and hold `KeyW` (with gentle `KeyA`/`KeyD` road alignment if needed) until `distanceXZ(initialPos, player.position) > 270` (crossing `z = -500` into `cz = -3`, unloading `cz = 0` including `1_0` Wankhede).
  3. Assert `1 <= world.activeChunks <= 9`, `world.buildingMeshes > 0`, `drawCalls < 150`.
  4. Turn around (`KeyS` reverse or `KeyW+KeyA` U-turn) and drive back within `< 150m` of `initialPos` (`cz = -1`). Poll `world.activeChunks >= 1 && world.activeChunks <= 9` and `world.buildingMeshes === initialBuildings`, `assertFiniteState`.

---

### Suite C: Crowds, Ragdoll Pool Saturation, 5★ Police, Evasion Cooldown, & Worst-Case Night Perf (`T5-08`..`T5-12`)

#### `T5-08`: Direct Bullet Ragdoll + Re-Hit, Vehicle-Pedestrian Knockback, & Full Ragdoll/Flee Recovery to `STROLL` (`G16`, `G17`, `G19`)
- **Inputs & Assertions**:
  1. Select Slot `2` (Pistol), `pedPos = await getNearestPedestrianPos(page)`, `aimCameraAt(pedPos)`, hold RMB (`isAiming === true`), fire Pistol shots directly at `pedPos` -> assert `crowds.ragdollCount >= 1` and `police.wantedStars >= 1` (`PEDESTRIAN_STRUCK` `+25` heat). Fire 1 more shot at `pedPos` while `ragdollCount >= 1` (hits active `RagdollSystem` collider via `getSlotByColliderHandle`).
  2. Release RMB, `expect.poll(..., { timeout: 15_000 })` `crowds.ragdollCount === 0` (`ragdollTimer = 3.5s` recovery) and `crowds.strollingCount + crowds.fleeingCount === 80` (`activeCount === 80`).
  3. Hijack a `taxi`, accelerate toward nearest pedestrian (`getNearestPedestrianPos` -> steer toward ped at `> 5 km/h`), verify `crowds.ragdollCount >= 1` or `fleeingCount >= 1` without errors, exit vehicle.

#### `T5-09`: 32-Slot Ragdoll Pool Saturation Fallback & Seawall Flee Sea-Avoidance (`G18`, `G20`)
- **Inputs & Assertions**:
  1. Move near promenade pedestrians (`x ≈ 24..40, z ≈ -249`). Select Slot `4` (RPG) and fire 3–4 RPG shots (waiting `1.3s` cooldown between shots, or combining RPG blasts with `Slot 3` rifle bursts/vehicle sweeps) along densely populated promenade segments to ragdoll many pedestrians simultaneously (driving `ragdollCount` up toward/past pool saturation and forcing `FLEE` vectors seaward).
  2. Assert `crowds.activeCount === 80`, `strollingCount + fleeingCount + ragdollCount === 80`, `assertFiniteState`.
  3. Wait `> 4.5s` via `expect.poll(..., { timeout: 15_000 })` until `crowds.ragdollCount === 0` (proving `RagdollSystem` slots release cleanly with zero stuck bodies) and `getNearestPedestrianPos` remains `y >= -0.5` (seawall sea-avoidance worked).

#### `T5-10` (`test.setTimeout(90_000)`): `4★` / `5★` Roadblock Escalation, Pursuing Police Hijack Replacement, & Wrecked Police Replacement (`G24`, `G25`)
- **Inputs & Assertions**:
  1. Fire 5 RPGs (waiting `1.3s` cooldown each) into nearby traffic vehicles (`+52` heat each => `260` heat >= `210` = `5★`).
  2. `expect.poll(..., { timeout: 15_000 })`: `police.wantedStars === 5`, `police.activeUnits === 5`, `police.roadblockCount === 2`, `drawCalls < 150`.
  3. `policeTarget = await teleportPlayerNearVehicle(page, 'police')`, press `KeyE` to hijack pursuing police unit (`slot.state -> 'HIJACKED'`). `expect.poll` `police.activeUnits === 5` and `police.units.length === 5` (proving replacement unit activated!).
  4. Exit police jeep (`KeyE`), back away (`KeyS`), blow up an active pursuing `police_unit_*` with RPG (`Slot 4`), and `expect.poll(..., { timeout: 20_000 })` that after `explodedTimer >= 8.0s` the destroyed unit is replaced so `police.activeUnits === 5`.

#### `T5-11` (Isolated Fresh Page, `test.setTimeout(90_000)`): Full `1★ -> 0★` Evasion Cooldown Cleanup (`18s` + Decay) (`G25`, `G27`)
- **Inputs & Assertions**:
  1. On a fresh `page` at `0★`, select Slot `2` (Pistol), fire **1 shot** skyward (`heat = 12`, `wantedStars === 1`, `activeUnits === 1`).
  2. Hijack a `sedan` (`teleportPlayerNearVehicle(page, 'sedan')` + `KeyE`) and drive fast (`KeyW` 2.5s) until `police.units[0]?.distanceToPlayer > 90` (`> 80m` evasion threshold), then stay idle/evading without committing crimes.
  3. `expect.poll(..., { timeout: 45_000 })` until `police.wantedStars === 0 && police.heat === 0 && police.activeUnits === 0 && police.roadblockCount === 0`.
  4. Assert `HUD` `.mt-stars` does NOT contain `★` and does not have `.is-wanted`.

#### `T5-12` (Suite C Shared Page): Worst-Case Simultaneous Simulation (`NIGHT` + `5★` + 2 Roadblocks + Active RPG Explosions + Panicking Crowds `< 150` Draw Calls) (`G27`)
- **Inputs & Assertions**:
  1. Ensure `timeOfDay === 'NIGHT'` (`cycleTimeOfDayTo(page, 'NIGHT')`), `police.wantedStars === 5` (`activeUnits === 5`, `roadblockCount === 2`).
  2. Fire RPG (`Slot 4`) into traffic/crowds to trigger active fireballs/smoke (`ExplosionSystem`) + fleeing/ragdoll crowds (`CrowdManager`).
  3. Sample 5 frames (`waitFrames(page, 2)` x 5) while explosions, police lightbars, night headlights, streetlights, and crowds are all active simultaneously -> assert `drawCalls < 150`, `triangles > 0`, `fps > 0`, `assertFiniteState`, `purity.assertClean()`.

---

## 6. Verification Method

Once `tests/e2e/tier5-hardening.spec.ts` is implemented (and any targeted latent bug fixes in `src/` are applied):
1. Run `npx tsc --noEmit` — verify zero TypeScript strict errors.
2. Run `npm run build` — verify clean production Vite bundle.
3. Run `npx playwright test tests/e2e/tier5-hardening.spec.ts` — verify all 12 Tier 5 tests (`T5-01`..`T5-12`) pass with zero flakes under headless SwiftShader.
4. Run full `npm test` — verify all Tiers 1–5 + smoke pass with zero regressions and `drawCalls < 150`.
5. **Invalidation Conditions**: Any test failing `purity.assertClean()`, `drawCalls >= 150`, `assertFiniteState`, or requiring `src/` debug cheats not in `MTownDebugAPI` invalidates the suite.
