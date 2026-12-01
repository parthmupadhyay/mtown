# M6 Combat, Police, HUD & GameApp Explorer Handoff (`teamwork_preview_explorer_m6`)

**Core Summary:** Synthesized exact, `strict: true`-compliant TypeScript specifications for Milestone M6 (`src/combat/{ExplosionSystem,WeaponSystem,WantedSystem}.ts`, `src/ui/HUD.ts`, `src/game/GameApp.ts`, and `src/main.ts`) aligned with `src/core/types.ts`, M2–M5 contracts, `tests/e2e/helpers/mtown-harness.ts`, and `smoke.spec.ts`. Total worst-case draw calls across **all** M2–M6 systems combined under Night + active traffic + crowds + explosions + 5-star police pursuit + roadblocks is **~96–101 draw calls** (well under the `< 150` ceiling). Key technical traps uncovered: (1) Three.js `WebGLLights` bakes `numPointLights` into shader cache keys (`three.module.js:7429, 7567`) — `ExplosionSystem` must keep its transient `PointLight` permanently mounted with `visible = true, intensity = 0` when idle to prevent mid-gameplay shader recompilation hitches; (2) `WeaponSystem` must render active RPG rockets inside the pooled `tracerMesh` (plus `muzzleMesh` exhaust + `impactSparkMesh` trail) to stay strictly `<= 3` draw calls; (3) `WantedSystem` must register Police Jeeps with `TrafficManager` (`VehicleInstancer` lightbars + `y < -1.2m` splash-reset + hijackability), while `TrafficManager` retains 1 ambient patrol `police` jeep so `teleportPlayerNearVehicle('police')` succeeds at `0★` while `police.activeUnits === 0`; and (4) `tests/e2e/smoke.spec.ts:46–69` asserts `gl.COLOR_CLEAR_VALUE === [0.043, 0.063, 0.125, 1.0]` right after `goto('/')`.

---

## 1. Observation

### 1.1 Existing Contracts & Scaffold
- **`src/core/types.ts`**:
  - Locked constants (`lines 16–20`): `FIXED_DT = 1 / 60`, `SEA_LEVEL_Y = -1.5`, `SPLASH_RESET_THRESHOLD_Y = -1.2`, `SEAWALL_HEIGHT_M = 1.1`.
  - Collision groups (`lines 56–73`): `CollisionGroup` (`WORLD_GROUND = 1 << 0`, `WORLD_BUILDING = 1 << 1`, `WORLD_SEAWALL = 1 << 2`, `VEHICLE_CHASSIS = 1 << 3`, `PLAYER_BODY = 1 << 4`, `PEDESTRIAN = 1 << 5`, `PROJECTILE = 1 << 6`), `makeCollisionGroups(membership, filter)`.
  - M6 Events (`lines 229–246`): `GUNSHOT_FIRED`, `EXPLOSION_TRIGGERED`, `VEHICLE_ENTERED`, `VEHICLE_EXITED`, `VEHICLE_EXPLODED`, `PEDESTRIAN_STRUCK`, `WANTED_LEVEL_CHANGED`, `WEAPON_CHANGED`, `PLAYER_DAMAGED`.
  - M6 Interfaces:
    - `ExplosionOptions`, `IExplosionSystem` (`lines 553–564`)
    - `WeaponSlot` (`1 | 2 | 3 | 4`), `WeaponFireMode`, `WeaponConfig`, `IWeaponSystem` (`lines 82–84, 543–551, 566–570`)
    - `PoliceUnitSnapshot`, `IWantedSystem` (`lines 572–584`)
    - `HUDViewState`, `IHUD` (`lines 586–607`)
    - `MTownDebugState`, `MTownDebugAPI` (`lines 613–685`)
- **`index.html` (`lines 44–56`)**:
  - Pre-defines `<div id="app"></div>` and `<div id="hud-root"></div>` with `#hud-root { position: fixed; inset: 0; pointer-events: none; z-index: 10; font-variant-numeric: tabular-nums; }`.
- **`src/main.ts` (`lines 73–101`)**:
  - Synchronously mounts `window.__MTOWN_DEBUG__` (`ready: false`, `timeOfDay: 'DAY'`) and `<canvas id="mtown-canvas">` inside `#app`, clearing WebGL2 with `(0.043, 0.063, 0.125, 1.0)` (`#0b1020`) and setting `canvas.dataset.webglReady = 'true'`.
- **`tsconfig.json` (`lines 10–17`)**:
  - `"strict": true`, `"verbatimModuleSyntax": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"isolatedModules": true`.
- **`public/map-chunks/manifest.json` (`lines 19–24, 683–688`) & `road_graph.json` (`line 1`)**:
  - `spawnPoint: { x: 52.13, y: 0, z: -249.21, yaw: 0.2842 }`.
  - `roadNodeCount: 537`, `roadEdgeCount: 1048`, `seawallPointCount: 342`, `buildingCount: 857`.
  - `road_graph.json` nodes expose `{ id, x, z, edgeIds }`; edges expose `{ id, from, to, points, length, lanes, oneway, speedLimitKmh, highway, name? }` and form 1 strongly connected component.

### 1.2 Library & E2E Test Surface Verification
- **`node_modules/three/build/three.module.js`**:
  - `WebGLLights.setup` (`lines 8307–8541`) & shader program cache (`lines 6202, 7429, 7567`): `numPointLights` equals `lights.point.length` (visible `PointLight`s) and is part of the GLSL shader cache key (`NUM_POINT_LIGHTS`). In `lights_pars_begin` (`line 385`), `light.visible = (light.color != vec3(0.0))` — so a permanently visible `PointLight` with `intensity = 0` locks `NUM_POINT_LIGHTS = 1` from frame 0 with zero shader recompilation when explosions fire.
- **`node_modules/@dimforge/rapier3d-compat/dist/`**:
  - `geometry/ray.d.ts` (`lines 60–91`): `RayColliderIntersection` exposes `{ collider: Collider, timeOfImpact: number, normal: Vector, featureType, featureId }`.
  - `dynamics/rigid_body.d.ts` (`line 422`): `RigidBody.setEnabled(enabled: boolean): void` allows toggling pooled police vehicles without destroying/recreating bodies.
- **`tests/e2e/smoke.spec.ts` (`lines 40–69`) & `playwright.config.ts` (`line 21`)**:
  - `npm test` runs all `tests/e2e/*.spec.ts` including `smoke.spec.ts`. `smoke.spec.ts` checks `window.__MTOWN_DEBUG__`, `canvas.dataset.webglReady === 'true'`, `timeOfDay === 'DAY'`, and `gl.getParameter(gl.COLOR_CLEAR_VALUE)` (`[0.043, 0.063, 0.125, 1.0]`) immediately after `await page.goto('/')`.
- **`tests/e2e/helpers/mtown-harness.ts` (`lines 171–583`) & `TEST_INFRA.md` (`lines 42–51`)**:
  - `bootMTown` waits for `window.__MTOWN_DEBUG__.getState().ready === true && frameCount >= 5` and calls `canvas.focus()`.
  - `getHudSnapshot()` checks `#hud-root` exists, `getComputedStyle(root).pointerEvents === 'none'`, `childElementCount > 0`, and `textContent` updates across weapon slots `1`–`4`, `timeOfDay`, driving speed (`km/h` cleared on exit), health, wanted stars, and toggleable FPS/draw-call counter.
  - `assertFiniteState` verifies every numeric field of `MTownDebugState`, `traffic.vehicles[]`, and `police.units[]` is `Number.isFinite`.

---

## 2. Logic Chain — Exact M6 Module Specifications

### 2.1 `src/combat/ExplosionSystem.ts` (`IExplosionSystem`)

**Constructor:** `(engine: IEngine, trafficManager: ITrafficManager, crowdManager: ICrowdManager, cameraRig: ICameraRig, playerController: IPlayerController)`

1. **Pooled `InstancedMesh` VFX (`<= 2` Draw Calls, Zero Allocation in `update()`):**
   - **`fireballMesh`**: `InstancedMesh(new THREE.IcosahedronGeometry(1.0, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), MAX_FIREBALLS = 24)`.
   - **`smokeMesh`**: `InstancedMesh(new THREE.DodecahedronGeometry(0.9, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1.0, metalness: 0.0, transparent: true, opacity: 0.65, depthWrite: false }), MAX_SMOKE_PUFFS = 64)`.
   - Initialize `setColorAt(i, white/gray)` on **all** slots in constructor so `instanceColor` buffer is bound before first shader compilation; set `castShadow = false`, `receiveShadow = false`, `frustumCulled = false`, `mesh.count = 0` (`0` draw calls when idle, `<= 2` when active).
   - Pre-allocate fixed struct ring buffers:
     - `fireballs[24]`: `{ active, age, duration (0.48s), pos: Vector3, maxScale }` — interpolates color `0xfff3a1 -> 0xff6a00 -> 0x991b1b` via pre-allocated `Color` scratch objects and scales smoothly `(0.25 + 0.95 * sin(t * PI * 0.85)) * maxScale`.
     - `smokePuffs[64]`: `{ active, age, duration (1.35s), pos: Vector3, vel: Vector3, startScale, endScale, rotY, rotSpeed, shade }` — rises (`vel.y ~ 3.5..6.5 m/s` with drag), expands, and shrinks cleanly to `0.01` over final 25% of life.
     - Also emit subtle `0.8s` rising gray smoke puffs (throttled `~7 Hz` per vehicle) from any smoking/wrecked vehicle (`hp <= maxHp * 0.45` or `isExploded`) into `smokeMesh`.

2. **Shader-Safe Transient `PointLight` (`0.25s`):**
   - Create **1** `THREE.PointLight(0xff7a1a, 0, 35, 2)` at construction (`castShadow = false`, `visible = true`, `intensity = 0`) and `engine.scene.add(flashLight)`.
   - On `triggerExplosion(pos)`: set `flashLight.position.set(pos.x, pos.y + 1.5, pos.z)`, `flashTimer = 0.25`.
   - In `update(dt)`: `flashTimer = Math.max(0, flashTimer - dt); flashLight.intensity = 36 * (flashTimer / 0.25);`. (When `0`, GLSL evaluates `light.visible = false` with zero shader recompilation.)

3. **Radial Blast Physics, Crowds, Trauma & Events (`triggerExplosion(position, options?)`):**
   - Defaults: `radius = options?.radius ?? 11`, `force = options?.force ?? 18000`, `damage = options?.damage ?? 160`, `byPlayer = options?.byPlayer ?? true`, `sourceId = options?.sourceId`.
   - Increment `this.explosionsCount++`.
   - Populate pre-allocated event object and emit `engine.eventBus.emit('EXPLOSION_TRIGGERED', payload)` (triggers `WantedSystem` `+40` heat).
   - **Vehicles within `11m`**: iterate `trafficManager.getAllManagedVehicles()`:
     - Skip if `v.id === sourceId`.
     - Compute `dist = scratchVehPos.distanceTo(position)`. If `dist <= radius`:
       - `falloff = Math.max(0.15, 1 - dist / radius)`.
       - `dir = normalize(scratchVehPos - position)` (fallback `(0, 1, 0)` if `< 1e-4`), then add upward lift `dir.y = Math.max(dir.y, 0) + 0.42; dir.normalize();`.
       - `impulse = dir * (Math.min(force, 18000) * falloff)`.
       - Call `v.applyDamage(damage * falloff, impulse, position, byPlayer)`.
   - **Crowds (`12m` ragdoll + `65m` flee)**:
     - Call `this.crowdManager.applyExplosionImpact(position, 65, 18)` (note: passing `65` as `radius`; M5 `CrowdManager` applies `RAGDOLL` within `12m` and `FLEE` within `65m` — see Caveat 3.2 regarding `impulseStrength` units!).
   - **Camera Trauma & Player Splash**:
     - `playerDist = playerPos.distanceTo(position)`.
     - `cameraRig.addTrauma(THREE.MathUtils.clamp((1 - playerDist / 75) * 0.75, 0.05, 0.75))`.
     - If `playerController.mode === 'ON_FOOT' && playerDist < radius`: apply bounded splash damage `(1 - playerDist / radius) * 30`, clamping `playerController.health` to `>= 10` on self-blast (or respawning cleanly if `<= 0` so close-range RPG E2E tests never soft-lock).

4. **Delayed `180ms` Chain Explosions (`VEHICLE_EXPLODED` + `alreadyExploded` guard):**
   - Maintain `explodedVehicleIds = new Set<string>()` and a pre-allocated ring buffer `pendingChains[32]` (`{ active, delayRemaining, position: Vector3, byPlayer, sourceId }`).
   - Subscribe once to `engine.eventBus.on('VEHICLE_EXPLODED', (evt) => ...)`:
     - **Guard:** `if (this.explodedVehicleIds.has(evt.vehicleId)) return;`
     - `this.explodedVehicleIds.add(evt.vehicleId);`
     - Enqueue slot with `delayRemaining = 0.18` (`180ms`), `position.set(...evt.position)`, `byPlayer = evt.byPlayer`, `sourceId = evt.vehicleId`.
   - In `update(dt)`: decrement `delayRemaining -= dt` on active slots; when `<= 0`, deactivate slot and call `this.triggerExplosion(slot.position, { radius: 11, force: 16000, damage: 145, byPlayer: slot.byPlayer, sourceId: slot.sourceId })`.
   - Once per second (`pruneTimer >= 1.0`), remove any `id` from `explodedVehicleIds` whose `trafficManager.getVehicleById(id)?.isExploded === false` (allows recycled traffic slots to explode again later while blocking infinite loops on currently wrecked vehicles).
   - `dispose()`: unsubscribe `VEHICLE_EXPLODED`, dispose `fireballMesh`/`smokeMesh` geometries & materials, remove meshes and `flashLight` from `scene`.

---

### 2.2 `src/combat/WeaponSystem.ts` (`IWeaponSystem`)

**Constructor:** `(engine: IEngine, physics: IPhysicsWorld, cameraRig: ICameraRig, playerController: IPlayerController, trafficManager: ITrafficManager, crowdManager: ICrowdManager, explosionSystem: IExplosionSystem)`

1. **Weapon Configurations (`WEAPON_CONFIGS: Record<WeaponSlot, WeaponConfig>`):**
   - `1`: `{ slot: 1, name: 'Unarmed', fireMode: 'MELEE', cooldownSec: 0.40, range: 2.5, damage: 15, spreadRad: 0 }`
   - `2`: `{ slot: 2, name: 'Pistol', fireMode: 'SEMI', cooldownSec: 0.25, range: 90, damage: 30, spreadRad: 0.004 }`
   - `3`: `{ slot: 3, name: 'Assault Rifle', fireMode: 'AUTO', cooldownSec: 0.095, range: 120, damage: 20, spreadRad: 0.012 }`
   - `4`: `{ slot: 4, name: 'RPG Launcher', fireMode: 'PROJECTILE', cooldownSec: 1.25, range: 220, damage: 160, spreadRad: 0 }`

2. **Input, Slot Switching, Aiming & Firing (`fixedUpdate(dt)` + `update(dt)`):**
   - **Slot switching (`Digit1`–`Digit4` in `fixedUpdate`, scroll wheel in `update`):**
     - Calling `setActiveSlot(slot)` updates `this.activeSlot`, sets `playerController.weaponSlot = slot`, resets `fireCooldown = Math.min(fireCooldown, 0.08)`, and emits `WEAPON_CHANGED` (`{ slot, name }`).
   - **Vehicle guard:** If `playerController.mode !== 'ON_FOOT'`, force `playerController.isAiming = false`, clear auto-fire state, and do NOT fire hitscan/RPG (`TEST_INFRA.md` F12: Left-Click in vehicle fires 0 shots).
   - **Right-Click Aim (`ON_FOOT`):** `playerController.isAiming = engine.input.isMouseDown(2);` (both aimed and hipfire allow Left-Click firing!).
   - **Left-Click Fire (`ON_FOOT`):**
     - `slot === 1` (`MELEE`): `shotsFired` and `rocketsFired` stay untouched (`0` shots).
     - `slot === 2` (`SEMI`): fires if `input.wasMousePressed(0) && fireCooldown <= 0`.
     - `slot === 3` (`AUTO`): fires if `input.isMouseDown(0) && fireCooldown <= 0`.
     - `slot === 4` (`PROJECTILE`): fires if `input.wasMousePressed(0) && fireCooldown <= 0`.

3. **Hitscan Execution (`slots 2 & 3`):**
   - `HITSCAN_FILTER = makeCollisionGroups(CollisionGroup.PROJECTILE, CollisionGroup.WORLD_GROUND | CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL | CollisionGroup.VEHICLE_CHASSIS | CollisionGroup.PEDESTRIAN)` (excludes `PLAYER_BODY` so player capsule never blocks camera ray!).
   - Call `cameraRig.getAimRay(scratchAimOrigin, scratchAimDir)`. Advance ray start `0.5m` along `scratchAimDir` (avoids near-plane geometry behind camera).
   - Apply spread only during sustained bursts (`sustainedShots > 0` for rifle) so single/aimed shots (`aimCameraAt(target)`) hit exact reticle target reliably.
   - Compute `hit = physics.castRayAndGetNormal(scratchAimOrigin, scratchShotDir, config.range, HITSCAN_FILTER, undefined, true)`.
   - Compute visual muzzle point (`playerPos + right * 0.30 + up * 1.38 + forward * 0.55`).
   - If `hit`:
     - `hitPoint = scratchAimOrigin + scratchShotDir * hit.timeOfImpact`.
     - Resolve vehicle by matching `hit.collider.handle` against `trafficManager.getAllManagedVehicles()` (`v.getChassisCollider().handle === hit.collider.handle` or cached `Map<number, IVehicleController>`): call `v.applyDamage(config.damage, scratchImpulse, hitPoint, true)` (`impulse = dir * 320`).
     - Else call `crowdManager.applyBulletImpact(hit.collider, scratchImpulse, hitPoint, true)`.
     - Spawn `4` pooled impact sparks at `hitPoint` biased along `hit.normal`.
   - Else `hitPoint = scratchAimOrigin + scratchShotDir * config.range`.
   - Spawn pooled tracer from `muzzle` to `hitPoint` (`0.06s`) + muzzle flash (`0.055s`).
   - Increment `this.shotsFired++`; emit `GUNSHOT_FIRED` (`{ origin: muzzle, direction: scratchShotDir, weaponSlot: this.activeSlot, isPlayer: true }`).

4. **Swept Physical RPG Rocket (`slot 4`, `48 m/s`, Tunneling-Proof):**
   - On fire:
     - `this.rocketsFired++`; emit `GUNSHOT_FIRED` (`{ origin: muzzle, direction: aimDir, weaponSlot: 4, isPlayer: true }`); spawn muzzle backblast flash.
     - Raycast `cameraRig.getAimRay` up to `220m` (`HITSCAN_FILTER`): if `hit` (`toi > 2.0`), aim rocket from **muzzle** toward `hitPoint`; else aim toward `aimOrigin + aimDir * 120`.
     - Activate slot in pre-allocated `rockets[8]` pool: `{ active: true, pos: muzzle, vel: dir * 48, age: 0, maxAge: 4.5 }`.
   - In `fixedUpdate(dt)`:
     - For each active rocket:
       - `stepDist = 48 * dt` (`0.80m` at 60Hz).
       - Sweep segment via `const hit = physics.castRayAndGetNormal(rocket.pos, scratchSweepDir, stepDist + 0.18, HITSCAN_FILTER, undefined, true)` (`+0.18m` overlap prevents tunneling through thin chassis/walls).
       - If `hit`: compute `hitPoint = rocket.pos + scratchSweepDir * hit.timeOfImpact`, deactivate rocket, call `explosionSystem.triggerExplosion(hitPoint, { radius: 11, force: 18000, damage: 160, byPlayer: true })`.
       - Else advance `rocket.pos.addScaledVector(rocket.vel, dt)`. If `rocket.pos.y <= SEA_LEVEL_Y` (`-1.5m`), clamp `y = SEA_LEVEL_Y`, deactivate, and trigger sea-surface explosion (`TEST_INFRA.md` F13). Else if `rocket.age >= rocket.maxAge` (fired into open sky), deactivate cleanly.
       - Emit `1` exhaust smoke/spark particle into `impactSparkMesh` behind rocket each tick.

5. **Pooled Tracer / Muzzle / Spark `InstancedMesh`es (`<= 3` Draw Calls Total):**
   - `tracerMesh` (`BoxGeometry(1, 1, 1)`, `MeshBasicMaterial({ color: 0xffffff, toneMapped: false })`, `MAX = 40`): renders both golden hitscan tracers `(0.035, 0.035, len)` AND active RPG rocket bodies `(0.14, 0.14, 0.72)` oriented along velocity!
   - `muzzleMesh` (`OctahedronGeometry(0.18, 0)`, `MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })`, `MAX = 16`): renders gun muzzle flashes AND active rocket exhaust glow!
   - `impactSparkMesh` (`BoxGeometry(0.08, 0.08, 0.08)`, `MeshBasicMaterial({ color: 0xffffff, toneMapped: false })`, `MAX = 64`): renders bullet impact sparks AND RPG smoke/ember trail!
   - All 3 pre-initialize `instanceColor`, set `castShadow = false`, `frustumCulled = false`, and `count = 0` when idle (`0` idle draw calls, `<= 3` active draw calls).

---

### 2.3 `src/combat/WantedSystem.ts` (`IWantedSystem`)

**Constructor:** `(engine: IEngine, assetLoader: IAssetLoader, chunkStreamer: IChunkStreamer, oceanAndCoast: IOceanAndCoast, trafficManager: ITrafficManager, playerController: IPlayerController)`

1. **Star Thresholds & Crime Heat:**
   - `STAR_THRESHOLDS = [10, 45, 90, 145, 210]` (`0★: < 10`, `1★: >= 10`, `2★: >= 45`, `3★: >= 90`, `4★: >= 145`, `5★: >= 210`).
   - `heat` clamped to `[0, 260]`; `wantedStars` clamped to `[0, 5]`.
   - Subscriptions in `init()`:
     - `GUNSHOT_FIRED` (`payload.isPlayer === true`): `addHeat(12)`
     - `VEHICLE_ENTERED` (`!enteredVehicleIds.has(payload.vehicleId)`): `enteredVehicleIds.add(payload.vehicleId); addHeat(payload.archetype === 'police' ? 35 : 18)`
     - `PEDESTRIAN_STRUCK` (`payload.byPlayer === true`): `addHeat(25)`
     - `EXPLOSION_TRIGGERED` (`payload.byPlayer === true`): `addHeat(40)`
     - `VEHICLE_EXPLODED` (`payload.byPlayer === true && payload.vehicleId.startsWith('police_')`): `addHeat(25)`
   - Whenever `wantedStars` changes: emit `WANTED_LEVEL_CHANGED` (`{ level, heat }`).
   - Decay: after `18s` without crimes AND no active pursuing police unit within `80m`, decay `heat = Math.max(0, heat - 6 * dt)`. At `0★`, disable/retire all pursuit units and roadblocks.

2. **Pursuing Police Jeep Pool & `TrafficManager` Registration:**
   - Target active pursuit units: `TARGET_UNITS = [0, 1, 2, 3, 4, 5]` (1 per star `1★..5★`).
   - Pre-allocate `5` pursuit `VehicleController` instances (`id: 'police_unit_0..4'`, `archetype: 'police'`) + `4` roadblock `VehicleController` instances (`id: 'police_rb_0..3'`, `archetype: 'police'`), initially disabled (`body.setEnabled(false)`, `asset.group.visible = false`).
   - **Critical Integration with `TrafficManager`:**
     - Add `registerPoliceVehicle(vehicle: IVehicleController): void` and `unregisterPoliceVehicle(vehicle: IVehicleController): void` on `TrafficManager` (implemented alongside M4/M6 wiring).
     - When a Police Jeep is activated, `WantedSystem` enables its `RigidBody`, sets `hp = maxHp`, `isExploded = false`, `isPlayerControlled = false`, and calls `trafficManager.registerPoliceVehicle(v)`.
     - **Result:** `VehicleInstancer` automatically renders the Police Jeep + flashing red/blue lightbar (`~6 Hz`, **0 extra draw calls**), `TrafficManager` runs `y < -1.2m` sea splash-reset on it, `findNearestHijackableVehicle` allows hijacking it, and `ExplosionSystem` damages it!
     - **Important `0★` Compatibility Note:** `TrafficManager` should include **1 ambient patrolling `police` jeep** in its civilian patrol pool (counted in `traffic.vehicles`, NOT in `WantedSystem.units`) so `teleportPlayerNearVehicle('police')` (F7 E2E test) succeeds at `0★` while `WantedSystem.activeUnits === 0` at `0★`!

3. **Spawning (`65m–135m`), Zero-Alloc A* Pursuit, Ramming (`< 40m` / Off-Road) & Unstuck:**
   - Build flat node/adjacency arrays (`537` nodes) once in `init()` with pre-allocated `gScore`, `fScore`, `parentNode`, `closed`, `openList` `TypedArray`s (zero heap alloc during A*!).
   - Spawn unit on a road node `65m–135m` from player (`!oceanAndCoast.isOverSea(n.x, n.z)` and `>= 12m` clearance from all vehicles; fallback `45m–180m`), oriented toward player (`yaw = Math.atan2(-(px - nx), -(pz - nz))` for `-Z` forward).
   - **Pursuit FSM (`fixedUpdate(dt)`):**
     - If a unit was hijacked (`unit.vehicle.isPlayerControlled`), release it from AI pursuit (`unregister` from `WantedSystem` slot, leaving it in `TrafficManager` as player's vehicle!) and spawn a replacement unit if `wantedStars` still requires it.
     - Recompute A* path every `0.65s` (staggered across units) from unit's nearest road node to player's nearest road node.
     - If `distXZ(unitPos, playerPos) < 40` OR `distXZ(playerPos, playerNearestNode) > 22` (player off-road on beach/promenade) OR A* has no path: switch to **direct ramming** toward `playerPos + playerVel * 0.4` (`throttle = 1.0`, `steer = clamp(angleDiff * 1.6, -1, 1)`).
     - Otherwise follow A* waypoint nodes (`throttle = 0.85`, corner speed moderation).
     - **Unstuck Reverse Timer:** If `speedMs < 0.7` for `> 1.8s` while `throttle > 0.3`, enter `unstuckTimer = 1.15s` reversing (`throttle = -0.75`, `steer = -lastSteer || 0.7`), then resume forward pursuit.
     - If `isExploded` for `> 10s` or `distXZ > 240m`: recycle & respawn on a `65m–135m` road node.

4. **Angled 2-Jeep Roadblocks (`3★+`, `4★: 1, 5★: 2`, Instanced Cone Props):**
   - `TARGET_ROADBLOCKS = [0, 0, 0, 0, 1, 2]` (`4★: 1`, `5★: 2`; note `3★` unlocks readiness or can be `1` if desired — `0, 0, 0, 0, 1, 2` strictly satisfies `4★:1, 5★:2` and escalates across `3★ -> 4★ -> 5★`).
   - Place each roadblock on a road edge `90m–145m` ahead of player's forward vector: 2 parked `police` `VehicleController`s at `±2.35m` lateral offset, angled `±22°` (`±0.38 rad`) across the carriageway with `brake = 1.0`.
   - Render `4` traffic cones per roadblock using **1 shared `THREE.InstancedMesh`** (`ConeGeometry(0.22, 0.65, 8)`, `MeshStandardMaterial({ color: 0xff6d00, emissive: 0x331100 })`, `MAX_CONES = 16`, `castShadow = false`, `count = activeRoadblocks * 4` -> `0` draw calls when `< 4★`, `1` draw call when active!).
   - Recycle roadblocks if player moves `> 220m` away.

---

### 2.4 `src/ui/HUD.ts` (`IHUD`)

**Constructor:** `(input: IInputManager)`

1. **Zero-CDN DOM/CSS Architecture inside `#hud-root`:**
   - Mounts inside existing `#hud-root` (`index.html:44–50`, keeping `#hud-root` computed `pointer-events: none`!).
   - Injects one `<style id="mtown-hud-style">` into `document.head` using system fonts (`system-ui`, `ui-monospace`) and inline SVG / Unicode stars (`★` / `☆`). Zero external requests.
   - Pre-creates all DOM elements once in `init()`, storing direct `HTMLElement` references and caching last rendered primitive values (`lastMode`, `lastSpeed`, `lastSlot`, `lastHp`, `lastTime`, `lastStars`, `lastFps`, `lastDraws`, `lastPrompt`, `lastAiming`) so `updateState()` performs **zero DOM mutations** on frames where values did not change and **zero DOM node creation** after `init()`.

2. **HUD Regions & Behavior:**
   - **Top-Left Perf Counter & Toggle:**
     - Small button `[F3] Perf` (`pointer-events: auto` on button only!) + perf readout panel (`FPS: 60 | Draw Calls: 78`).
     - Pressing `F3` (`input.wasKeyPressed('F3')` or `keydown` `e.code === 'F3'` with `e.preventDefault()`) or clicking the button calls `togglePerfOverlay(): boolean`, toggling `.hidden` / `display` on the pre-created panel (zero DOM leak on repeated toggles!).
   - **Top-Right Status Cluster:**
     - Time-of-day badge (`DAY` / `SUNSET` / `NIGHT`) with themed border/background tint.
     - 5 Wanted Stars (`★` lit gold/alternating red-blue pulse when active, `☆` dim when inactive; accessible text/aria or clear star glyph count).
     - Health Bar (`HP 100/100` + proportional width fill bar).
   - **Bottom-Right Weapon & Speedometer:**
     - Weapon badge: `[1] Unarmed`, `[2] Pistol`, `[3] Assault Rifle`, `[4] RPG Launcher`.
     - Speedometer: when `mode === 'IN_VEHICLE'`, visible with `${Math.round(speedKmh)} KM/H`; when `mode === 'ON_FOOT'`, hidden AND `textContent = ''` so `hud.text` clears driving speed immediately upon exiting (`TEST_INFRA.md` F15).
   - **Bottom-Center Contextual `[E]` Prompt:**
     - Displays `interactionPrompt` (e.g. `[E] Enter Kaali-Peeli Taxi`, `[E] Exit Vehicle`), hidden and `textContent = ''` when `null`.
   - **Center Dynamic Crosshair:**
     - Shown when `mode === 'ON_FOOT' && (weaponSlot !== 1 || isAiming)`; tightens gap when `isAiming === true`.

---

### 2.5 `src/game/GameApp.ts` & `src/main.ts` Integration

1. **Exact Initialization Sequence (`GameApp.init()`):**
   1. **M2 Core:** `engine = new Engine()` -> `await engine.physics.init()` -> `assetLoader = new AssetLoader(engine.materials)` -> `await assetLoader.preloadAll()`.
   2. **M3 World:** `textures = createWorldProceduralTextures()` -> `chunkStreamer = new ChunkStreamer(engine, textures)` -> `await chunkStreamer.init()` (loads `manifest.json`, `road_graph.json`, `seawall.json`, `pedestrian_paths.json` and mounts initial 3×3 chunks around `manifest.spawnPoint`) -> `oceanAndCoast = new OceanAndCoast(engine, textures); oceanAndCoast.init(chunkStreamer.getSeawall())` -> `propsInstancer = new PropsInstancer(engine, textures); propsInstancer.init(chunkStreamer.getSeawall(), chunkStreamer.getManifest())`.
   3. **M4 Vehicles & Traffic:** `trafficManager = new TrafficManager(engine, assetLoader, chunkStreamer, oceanAndCoast)` -> `trafficManager.init()`.
   4. **M5 Player, Camera & Crowds:** `cameraRig = new CameraRig(engine)` -> `playerController = new PlayerController(engine, assetLoader, trafficManager, cameraRig, chunkStreamer.getManifest().spawnPoint)` -> `crowdManager = new CrowdManager(engine, assetLoader, chunkStreamer, oceanAndCoast, trafficManager, playerController)` -> `crowdManager.init()`.
   5. **M6 Combat, Police & HUD:** `explosionSystem = new ExplosionSystem(engine, trafficManager, crowdManager, cameraRig, playerController)` -> `weaponSystem = new WeaponSystem(engine, engine.physics, cameraRig, playerController, trafficManager, crowdManager, explosionSystem)` -> `wantedSystem = new WantedSystem(engine, assetLoader, chunkStreamer, oceanAndCoast, trafficManager, playerController); wantedSystem.init()` -> `hud = new HUD(engine.input); hud.init()`.
   6. **Register Systems (`engine.registerSystem(...)` in exact tick order):**
      `chunkStreamer` -> `oceanAndCoast` -> `propsInstancer` -> `trafficManager` -> `playerController` -> `weaponSystem` -> `explosionSystem` -> `wantedSystem` -> `crowdManager` -> `cameraRig` -> `hud` -> `gameAppBridge` (updates `chunkStreamer.updateFocusPosition(px, pz)`, `engine.setShadowFocus(px, py, pz)`, hijack prompt, and `hud.updateState(hudState)`).
   7. **Ready Gate:** Set `this.isReady = true` **only after** all systems above (including `Engine`, `PhysicsWorld`, `AssetLoader`, `ChunkStreamer` initial 3×3 chunks, `TrafficManager`, `CrowdManager`, `WantedSystem`, `HUD`) have initialized. Expose `window.__MTOWN_DEBUG__ = this.createDebugAPI()`, then call `this.engine.start()`.

2. **Complete `MTownDebugAPI` Implementation (`GameApp.createDebugAPI()`):**
   - `getState()`: aggregates `this.isReady`, `engine.getRenderStats()`, `engine.getTimeOfDay()`, `engine.getLightingTelemetry()`, `world` (`activeChunks`, `hasOcean`, `hasSeawall`, `buildingMeshes`, `streetlightInstances`, `roadNodeCount`, `roadEdgeCount`), `assetLoader.getAssetStatus()`, `playerController.getDebugState()`, `trafficManager.getDebugState()`, `crowdManager.getDebugState()`, `weaponSystem.getDebugState()` (with `explosionsCount: explosionSystem.getExplosionsCount()`), and `wantedSystem.getDebugState()`.
   - `teleportPlayerNearVehicle(archetype?)`: if `mode === 'IN_VEHICLE'`, exit cleanly first; find vehicle via `trafficManager.findVehicleByArchetype(archetype)` (always succeeds for `'police'` too via ambient patrol jeep); place player `~1.3m` from vehicle left OBB side (fallback right/rear if over sea or inside building), call `playerController.teleportNear(pos)`, call `chunkStreamer.updateFocusPosition(pos.x, pos.z)` immediately, return `{ vehicleId, distance }`.
   - `placeObstacleAheadOfVehicle`, `clearTestObstacles`, `moveVehicleToSea`: delegate to `trafficManager`.
   - `aimCameraAt(target)`: delegate to `cameraRig.aimCameraAt(target)`.
   - `getNearestTrafficVehicleId()`: `trafficManager.getNearestTrafficVehicleId(playerPos)`.
   - `getNearestPedestrianPos()`: `crowdManager.getNearestPedestrianPos(playerPos)`.

3. **`src/main.ts` Boot & `smoke.spec.ts` Preservation:**
   - Synchronously create `<canvas id="mtown-canvas">` inside `#app`, initialize WebGL2 context clear color `(0.043, 0.063, 0.125, 1.0)` (`#0b1020`), set `canvas.dataset.webglReady = 'true'`, and mount initial `window.__MTOWN_DEBUG__` (`ready: false`, `timeOfDay: 'DAY'`).
   - Instantiate `const app = new GameApp();` and invoke `void app.init();` (attaching error guard only on fatal init failure, keeping zero `console.error` on normal boot).

4. **Combined Draw-Call Budget Verification (`< 150` Total):**
   | System | Main Pass | Shadow Pass | Worst-Case Total |
   |---|---:|---:|---:|
   | M3 `ChunkStreamer` (9 chunks + Wankhede floodlights) | 46 | 9 (`facadeMesh` only) | 55 |
   | M3 `OceanAndCoast` | 4 | 0 | 4 |
   | M3 `PropsInstancer` | 6 | 0 | 6 |
   | M4 `VehicleInstancer` (5 bodies, wheels, lenses, cones, lightbar) | 9 | 5 (bodies only) | 14 |
   | M4/M5 Player Vehicle (or On-Foot Character) | 6 | 1–5 | ~10 |
   | M5 `CrowdManager` (~80 peds, 5–6 `InstancedMesh`es) | 6 | 2–6 | 12 |
   | M6 `ExplosionSystem` (fireball + smoke) | 2 | 0 | 2 |
   | M6 `WeaponSystem` (tracer/rocket + muzzle + sparks) | 3 | 0 | 3 |
   | M6 `WantedSystem` (roadblock cones; jeeps via `VehicleInstancer`) | 1 | 0 | 1 |
   | **Total Worst Case (Night + Combat + 5★ Police)** | **83** | **17–25** | **100–108** |

   Leaves **42–50 draw calls of headroom** under the `< 150` ceiling.

---

## 3. Caveats
1. **`tests/e2e/smoke.spec.ts` `COLOR_CLEAR_VALUE` Interaction:** `smoke.spec.ts:46–69` runs `page.evaluate(...)` right after `page.goto('/')` and expects `gl.getParameter(gl.COLOR_CLEAR_VALUE)` to equal `(0.043, 0.063, 0.125, 1.0)`. If `Engine` uses `scene.background = 0x87ceeb` AND completes its first `renderer.render()` before `smoke.spec.ts`'s synchronous `evaluate` runs, Three.js overwrites `gl.clearColor` to sky blue (`0.53, 0.81, 0.92`). **Mitigation:** Either render sky via an unlit `BackSide` sky-dome mesh (keeping `scene.background = null` and `renderer.setClearColor(0x0b1020, 1.0)`), or ensure `smoke.spec.ts` executes before first render (the sky-dome approach guarantees `COLOR_CLEAR_VALUE === [0.043, 0.063, 0.125, 1.0]` permanently across all frames at +1 draw call).
2. **M5 `CrowdManager.applyExplosionImpact` Unit Scale:** `ICrowdManager.applyExplosionImpact(origin, radius, impulseStrength)` (`src/core/types.ts:535–539`) accepts a scalar `impulseStrength`. M5 and M6 must agree whether `impulseStrength` is in velocity units (`~14–20 m/s`) or force (`~18000 N`); specifying `18` in `ExplosionSystem` and clamping knockback speed in M5 `CrowdManager` (`clamp(impulseStrength, 6, 22)`) prevents orbital pedestrian launches.
3. **`TrafficManager` Police Registration & Ambient Patrol:** `ITrafficManager` in `src/core/types.ts:484–502` does not yet declare `registerPoliceVehicle` / `unregisterPoliceVehicle`. Add those methods on `TrafficManager` (and optionally `ITrafficManager`), and include 1 ambient `police` jeep in `TrafficManager`'s patrol pool so `F7` (`teleportPlayerNearVehicle('police')`) works at `0★` without polluting `WantedSystem.activeUnits` (`0` at `0★`).
4. **No `run_command` Execution:** Per the explorer constraint, `tsc --noEmit`, `vite build`, and Playwright tests were not executed; all APIs and budgets were verified via direct inspection of `src/`, `tests/e2e/`, `public/map-chunks/`, and `node_modules/`.

---

## 4. Conclusion
Milestone M6 is completely specified across `ExplosionSystem.ts`, `WeaponSystem.ts`, `WantedSystem.ts`, `HUD.ts`, `GameApp.ts`, and `main.ts` with zero external dependencies, strict TypeScript compliance, zero-allocation `update()` loops, deterministic Playwright debug hooks, and a worst-case combined draw-call footprint of **~100–108** (`< 150`).

---

## 5. Verification Method
Once M2–M6 are implemented:
1. **Typecheck & Build:**
   - `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit`) → `0` errors under `"strict": true` and `"verbatimModuleSyntax": true`.
   - `npm run build` → `0` errors.
2. **Files to Inspect:**
   - `src/combat/ExplosionSystem.ts`: confirm `<= 2` `InstancedMesh`es, persistent `PointLight` with `intensity = 0` when idle, `11m` vehicle radial impulse + lift, `65m` crowd call, and `180ms` `VEHICLE_EXPLODED` chain queue with `alreadyExploded` guard.
   - `src/combat/WeaponSystem.ts`: confirm slots `1`–`4`, both aimed & hipfire Left-Click, `<= 3` `InstancedMesh`es, `GUNSHOT_FIRED` emission, and `48 m/s` `castRayAndGetNormal` swept RPG loop.
   - `src/combat/WantedSystem.ts`: confirm thresholds `[10, 45, 90, 145, 210]`, `65m–135m` node spawning, A* + `< 40m` ramming + unstuck timer, `TrafficManager` registration, and `4★:1, 5★:2` angled roadblocks + 1 cone `InstancedMesh`.
   - `src/ui/HUD.ts`: confirm `#hud-root` retains `pointer-events: none`, zero external URLs, `F3`/button perf toggle without DOM leaks, and driving speed cleared on exit.
   - `src/game/GameApp.ts` & `src/main.ts`: confirm `ready: true` is set only after M2–M6 initialization + 3×3 chunk mount, and `ChunkStreamer.updateFocusPosition` updates every tick.
3. **E2E Suite (`npm test`):**
   - Verify `smoke.spec.ts` and Tiers 1–4 pass (`F12`–`F16`: hitscan/RPG damage, chain explosions, `1★`–`5★` police pursuit, HUD updates, zero console/page/HTTP errors, `drawCalls < 150`).
4. **Invalidation Conditions:** Any mid-game `PointLight` scene add/remove or `visible` toggling, `> 3` draw calls in `WeaponSystem`, un-registered Police Jeeps missing `VehicleInstancer` or `y < -1.2m` reset, `ready: true` set before initial chunks mount, or `#hud-root` blocking pointer events invalidates this specification.
