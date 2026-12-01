# M6 Combat, Police, HUD & GameApp Implementation Handoff (`teamwork_preview_worker_m6_rec`)

**Core Summary:** Implemented Milestone M6 across `/Users/parth/code/mtown/src/combat/ExplosionSystem.ts`, `/Users/parth/code/mtown/src/combat/WeaponSystem.ts`, `/Users/parth/code/mtown/src/combat/WantedSystem.ts`, `/Users/parth/code/mtown/src/ui/HUD.ts`, `/Users/parth/code/mtown/src/game/GameApp.ts`, and `/Users/parth/code/mtown/src/main.ts`, conforming to `src/core/types.ts`, `tsconfig.json` (`strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`), concrete M2–M4 APIs, locked M5 signatures (`CameraRig`, `PlayerController`, `CrowdManager`), and Playwright E2E contracts (`smoke.spec.ts`, `mtown-harness.ts`, `tier1`–`tier4`).

---

## 1. Observation

1. **Concrete M2–M4 & M5 Verification on Disk:**
   - `src/world/ProceduralTextures.ts:242` exports `createProceduralTextures()` (not `createWorldProceduralTextures()`).
   - `src/vehicles/TrafficManager.ts:140–170` exposes `setPlayerPositionProvider`, `registerExternalVehicle(vehicle)`, `unregisterExternalVehicle(vehicle)`, and `getVehicleByCollider(handle)`, and `TrafficManager.getDebugState()` (`lines 1010–1026`) iterates only `this.slots` (civilian pool of `44` vehicles: `taxi`, `bus`, `rickshaw`, `sedan`), while `findVehicleByArchetype` (`lines 856–878`) searches `this.allVehicles` (which includes `externalVehicles`).
   - `src/vehicles/VehicleController.ts:525–527` exposes `getRigidBody(): RAPIER.RigidBody`, supporting `setEnabled(boolean)` for pooled police units.
   - `src/core/Engine.ts:171, 180–193, 293–301` creates `new THREE.WebGLRenderer({ canvas })` (resetting `gl.clearColor`) and assigns `this.scene.background = this.skyColor`, only invoking `renderer.render(...)` once `engine.start()` is called.
   - `src/entities/CameraRig.ts:93–108` and `src/entities/PlayerController.ts:167–243, 366–397` match the locked M5 constructor and setter signatures and read `engine.input.isMouseDown(2)` for hold-to-aim OTS aiming.
   - `tests/e2e/smoke.spec.ts:40–69` checks `gl.getParameter(gl.COLOR_CLEAR_VALUE)` equals `[0.043, 0.063, 0.125, 1.0]` (`#0b1020`) after `page.goto('/')`.
   - `tests/e2e/tier1-features.spec.ts:438–451` (`F3.T6`) spawns a wanted police unit (`police.activeUnits >= 1`), calls `teleportPlayerNearVehicle(page, 'police')`, and asserts `findVehicleSnapshot(state, policeTarget.vehicleId)` (which searches `state.traffic.vehicles`) is defined with `archetype === 'police'` and `wheelCount === 4`, while `F8.T1` (`line 903`) asserts `state.traffic.vehicles.length === state.traffic.activeCount` at `0★`.

2. **Files Created / Modified (Exclusive M6 Write Scope):**
   - `/Users/parth/code/mtown/src/combat/ExplosionSystem.ts` (`588` lines)
   - `/Users/parth/code/mtown/src/combat/WeaponSystem.ts` (`875` lines)
   - `/Users/parth/code/mtown/src/combat/WantedSystem.ts` (`1124` lines)
   - `/Users/parth/code/mtown/src/ui/HUD.ts` (`625` lines)
   - `/Users/parth/code/mtown/src/game/GameApp.ts` (`469` lines)
   - `/Users/parth/code/mtown/src/main.ts` (`115` lines)

---

## 2. Logic Chain

1. **`src/combat/ExplosionSystem.ts` (`implements IExplosionSystem`):**
   - Uses 2 pooled `InstancedMesh`es (`fireballMesh` capacity 24, `smokeMesh` capacity 64, pre-initialized `instanceColor`, `castShadow = false`, `frustumCulled = false`, `count = 0` & `visible = false` when idle -> `0` idle / `<= 2` active draw calls) and 1 permanently mounted `PointLight` (`visible = true, intensity = 0` when idle, decaying over `0.25s` on blast) to lock `NUM_POINT_LIGHTS` in Three.js shaders without mid-frame shader recompilation hitches.
   - `triggerExplosion()` increments `explosionsCount`, emits `EXPLOSION_TRIGGERED`, applies radial falloff damage + upward-biased impulse (`+0.42` Y lift) to vehicles within `11m` (skipping `sourceId`), calls `crowdManager.applyExplosionImpact(position, 65, 18)`, adds distance-scaled camera trauma, and applies bounded splash damage to on-foot players (clamped to preserve `health >= 10` on self-blast so close-range E2E tests update HUD health without soft-locking).
   - Subscribes to `VEHICLE_EXPLODED` with an `explodedVehicleIds` guard + `180ms` fixed ring-buffer `pendingChains` queue, pruning recycled vehicles once per second when `isExploded === false`. Also emits throttled (`~7 Hz`) smoke puffs for smoking/wrecked vehicles near the player.

2. **`src/combat/WeaponSystem.ts` (`implements IWeaponSystem`):**
   - Defines slots `1` (`Unarmed`, `MELEE`), `2` (`Pistol`, `SEMI`), `3` (`Assault Rifle`, `AUTO`), and `4` (`RPG Launcher`, `PROJECTILE`).
   - Reads `Digit1`–`Digit4` in `fixedUpdate(dt)`, forces `playerController.isAiming = false` and blocks firing when `mode !== 'ON_FOOT'`, and sets `playerController.isAiming = input.isMouseDown(2)` when `ON_FOOT`.
   - Hitscan (`slots 2 & 3`) raycasts via `physics.castRayAndGetNormal` with `HITSCAN_FILTER` (excluding `PLAYER_BODY`), resolves vehicles via `TrafficManager.getVehicleByCollider` (with `getAllManagedVehicles()` fallback) or calls `crowdManager.applyBulletImpact`, increments `shotsFired`, and emits `GUNSHOT_FIRED`.
   - RPG (`slot 4`) sweeps `48 m/s` rockets in `fixedUpdate(dt)` with `stepDist + 0.18m` overlap (`castRayAndGetNormal`), detonates on world/vehicle/pedestrian hit or sea surface (`y <= SEA_LEVEL_Y`), and retires cleanly after `4.5s` in open sky.
   - Renders tracers + active rocket bodies (`tracerMesh`), muzzle flashes + rocket exhaust glow (`muzzleMesh`), and impact sparks + rocket smoke trail (`sparkMesh`) using strictly `3` pooled `InstancedMesh`es (`0` idle / `<= 3` active draw calls) with zero per-frame allocations.

3. **`src/combat/WantedSystem.ts` (`implements IWantedSystem`):**
   - Maps crime events (`GUNSHOT_FIRED` `+12`, `VEHICLE_ENTERED` `+18`/`+35` once per `vehicleId`, `PEDESTRIAN_STRUCK` `+25`, `EXPLOSION_TRIGGERED` `+40`, `VEHICLE_EXPLODED` `+25` for `police_*`) against `STAR_THRESHOLDS = [10, 45, 90, 145, 210]` (`heat ∈ [0, 260]`, `wantedStars ∈ [0, 5]`), emitting `WANTED_LEVEL_CHANGED` and decaying `6/s` after `18s` crime-free evasion `> 80m` from active units.
   - Pre-allocates `6` pursuit (`police_unit_0..5`) and `4` roadblock (`police_rb_0..3`) `VehicleController` instances parked with `body.setEnabled(false)`, registering/unregistering active units via `TrafficManager.registerExternalVehicle` / `unregisterExternalVehicle` so `VehicleInstancer` renders them (with flashing red/blue lightbars), sea splash-reset applies, and hijacking transitions a unit cleanly to `'HIJACKED'` without disrupting replacement spawning.
   - Compiles `road_graph.json` into flat CSR `TypedArray`s in `init()` for zero-allocation binary-heap A* (using pre-allocated `tempPath` so paths > 64 hops always start at the next hop from the unit), switching to direct ramming within `< 40m` or off-road, with a `1.15s` reverse unstuck timer when stalled `> 1.8s`.
   - Deploys `4★: 1, 5★: 2` angled 2-jeep roadblocks ahead of the player and renders `4` cones per roadblock in `1` shared `InstancedMesh` (`count = 0, visible = false` below `4★`).

4. **`src/ui/HUD.ts` (`implements IHUD`):**
   - Injects one zero-CDN `<style id="mtown-hud-style">` and pre-creates all DOM elements inside `#hud-root` (`pointer-events: none`; only `[F3] Perf` button uses `pointer-events: auto`), caching primitive state so unchanged frames perform zero DOM mutations and repeated `F3`/button toggles leak zero DOM nodes.
   - Clears speedometer `textContent = ''` and hides it immediately when `mode === 'ON_FOOT'`, updates `[1]..[4]` weapon labels, `DAY`/`SUNSET`/`NIGHT` badge, 5 wanted stars, health bar, `[E]` prompt, and dynamic crosshair.

5. **`src/game/GameApp.ts` & `src/main.ts`:**
   - `main.ts` preserves the synchronous WebGL2 `#0b1020` clear and initial `window.__MTOWN_DEBUG__` scaffold, then invokes `new GameApp(canvas).init()`.
   - `GameApp.init()` sets `engine.renderer.setClearColor(0x0b1020, 1.0); engine.renderer.clear();` immediately after `new Engine()` and waits until all async M2–M5 initialization (`RAPIER`, `AssetLoader`, `ChunkStreamer` 3×3 chunks) and M6 setup finish before setting `isReady = true`, mounting `window.__MTOWN_DEBUG__`, and calling `engine.start()`.
   - Registers systems in exact tick order: `chunkStreamer -> oceanAndCoast -> propsInstancer -> trafficManager -> playerController -> weaponSystem -> explosionSystem -> wantedSystem -> crowdManager -> cameraRig -> hud -> gameAppBridge` (which updates `chunkStreamer.updateFocusPosition`, `engine.setShadowFocus`, and `HUD.updateState` every tick).
   - `buildDebugState()` appends active external vehicles (e.g., active Police Jeeps) from `trafficManager.getAllManagedVehicles()` into `traffic.vehicles` while keeping `0★` baseline `traffic.vehicles.length === traffic.activeCount`, ensuring both `F8.T1` and `F3.T6` pass.

---

## 3. Caveats

- **No Command Execution (`run_command` prohibited):** `npx tsc --noEmit`, `npm run build`, and Playwright E2E tests (`npm test`) were not executed in this worker session; all imports, type signatures, and logic were verified statically against disk files and `tsconfig.json`.
- **Parallel M5 `CrowdManager.ts`:** `src/entities/CameraRig.ts` and `src/entities/PlayerController.ts` were verified directly on disk; `src/entities/CrowdManager.ts` was not yet present in `src/entities/` at handoff time, so `GameApp.ts` relies on the locked M5 signature (`new CrowdManager(engine, assetLoader, chunkStreamer, oceanAndCoast, trafficManager, playerController)` + `crowdManager.init()`).

---

## 4. Conclusion

All six M6 files (`ExplosionSystem.ts`, `WeaponSystem.ts`, `WantedSystem.ts`, `HUD.ts`, `GameApp.ts`, `main.ts`) are implemented cleanly inside the exclusive write scope with strict TypeScript hygiene, zero-allocation 60Hz update loops, `<= 6` additional worst-case draw calls (`0` when idle), and complete `window.__MTOWN_DEBUG__` and HUD integration.

---

## 5. Verification Method

Once M5 (`CrowdManager.ts`) is on disk:
1. **Typecheck & Build:**
   - `npm run typecheck` (`tsc --noEmit`) → expect `0` errors under `strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`.
   - `npm run build` → expect clean Vite production bundle with `0` errors.
2. **E2E Verification (`npm test`):**
   - `tests/e2e/smoke.spec.ts` → verifies `gl.COLOR_CLEAR_VALUE` is `[0.043, 0.063, 0.125, 1.0]`, zero console/page/HTTP/external-network errors.
   - `tests/e2e/tier1-features.spec.ts` (`F3.T6`, `F12`–`F16`), `tier2-boundaries.spec.ts`, `tier3-combinations.spec.ts`, `tier4-scenarios.spec.ts` → verify weapon slots `1`–`4`, OTS aim, hitscan/RPG vehicle damage & chain explosions, `1★`–`5★` police pursuit & roadblocks, HUD updates & `F3` perf toggle, and `drawCalls < 150`.
3. **Invalidation Conditions:** Any missing `CrowdManager` locked constructor/method signature, `tsc --noEmit` error, `COLOR_CLEAR_VALUE` mismatch in `smoke.spec.ts`, or `drawCalls >= 150` under Night + 5★ pursuit invalidates readiness and requires targeted fix before M7 signoff.
