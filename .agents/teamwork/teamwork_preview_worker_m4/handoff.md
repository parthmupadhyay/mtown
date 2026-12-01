# M4 Vehicles & Traffic Worker Handoff (`teamwork_preview_worker_m4`)

**Summary:** Implemented all four Milestone M4 modules (`src/vehicles/VehicleDefinitions.ts`, `src/vehicles/VehicleController.ts`, `src/vehicles/VehicleInstancer.ts`, `src/vehicles/TrafficManager.ts`) strictly against `src/core/types.ts`, `@dimforge/rapier3d-compat@0.21.0`, `three@0.187.0`, and `tsconfig.json` (`"strict": true`, `"verbatimModuleSyntax": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`).

---

## 1. Observation

### 1.1 Verified Upstream & Library Contracts
- **`src/core/types.ts` (lines 16–20, 56–73, 227–249, 411–502)**:
  - `SPLASH_RESET_THRESHOLD_Y = -1.2`, `CollisionGroup`, `WHEEL_RAYCAST_FILTER`, `makeCollisionGroups`.
  - `IVehicleController` (`lines 445–482`) and `ITrafficManager` (`lines 484–502`).
- **`node_modules/@dimforge/rapier3d-compat/dist/control/ray_cast_vehicle_controller.d.ts` (lines 28–276)**:
  - `updateVehicle(dt, filterFlags?, filterGroups?, filterPredicate?)`, `set setIndexForwardAxis(axis)`, `indexUpAxis`, `wheelIsInContact(i)`, `wheelGroundObject(i)`, `wheelChassisConnectionPointCs(i, target?)`, `wheelSuspensionLength(i)`, `wheelSteering(i)`, `wheelRotation(i)`.
- **`node_modules/@dimforge/rapier3d-compat/dist/dynamics/rigid_body.d.ts` (lines 193–313, 571, 743, 807, 838)**:
  - `RigidBodyDesc.setCanSleep(false)`, `setAdditionalMassProperties(...)`, `setUserData(...)`; `RigidBody.translation(target?)`, `rotation(target?)`, `setTranslation`, `setRotation`, `setLinvel`, `setAngvel`, `applyImpulseAtPoint`.
- **`node_modules/@dimforge/rapier3d-compat/dist/geometry/collider.d.ts` (lines 916, 977, 1003, 1015)**:
  - `ColliderDesc.setDensity(0)`, `setCollisionGroups(...)`, `setActiveEvents(...)`, `setContactForceEventThreshold(...)`.
- **`node_modules/@types/three/examples/jsm/utils/BufferGeometryUtils.d.ts` (line 15)**, **`InstancedMesh.d.ts`**, **`SpotLight.d.ts`**:
  - `mergeGeometries(geometries, useGroups?)`, `InstancedMesh.setMatrixAt` / `setColorAt` / `instanceMatrix.needsUpdate` / `instanceColor.needsUpdate`, `SpotLight` + `spotLight.target`.

### 1.2 Implemented Files
1. **`/Users/parth/code/mtown/src/vehicles/VehicleDefinitions.ts` (lines 1–293)**:
   - Exports `VEHICLE_DEFINITIONS`, `VEHICLE_TUNING`, `SEDAN_COLOR_PALETTE`, `getVehicleSpec(archetype)`, and `VehicleHandlingTuning` / `VehicleSpec`.
   - Defines all 5 Mumbai archetypes: `taxi` (`1250 kg`, `4` wheels), `bus` (`7500 kg`, `4` wheels, `centerOfMassOffset: [0, -1.35, 0]`, `maxSuspensionForce = 210000`), `rickshaw` (`480 kg`, `3` wheels: `[0, y, -0.96]`, `[-0.64, y, 0.88]`, `[+0.64, y, 0.88]`, `angularDamping = 2.8`), `sedan` (`1300 kg`, `4` wheels), `police` (`1650 kg`, `4` wheels, AWD `[0, 1, 2, 3]`).
2. **`/Users/parth/code/mtown/src/vehicles/VehicleController.ts` (lines 1–803)**:
   - Implements `IVehicleController`: creates dynamic `RigidBody` (`setCanSleep(false)`, `setAdditionalMassProperties`), cuboid `Collider` (`setDensity(0)`, `CONTACT_FORCE_EVENTS`), and `DynamicRayCastVehicleController` (`indexUpAxis = 1`, `setIndexForwardAxis = 2`).
   - Enforces `-Z` forward sign (`-effectiveThrottle * maxEngineForce`, `-controller.currentVehicleSpeed()`), top-speed governor, speed-sensitive steering smoothing, handbrake arcade drift via rear `setWheelSideFrictionStiffness`, guarded `wheelGroundObject(i)` in `hasGroundedWheel()`, zero-allocation wheel world transform sync (`cachedWheelWorldPos` / `cachedWheelWorldQuat` + `asset.wheels[i]`).
   - Attaches `THREE.SpotLight` strictly ONLY when `isPlayerControlled === true` (and `spotLight.visible = timeOfDay !== 'DAY'`), disposing it whenever `setPlayerControlled(false)` is called.
   - Implements `applyDamage`, `handleCollisionForce`, `isSmoking` (`hp <= 0.45 * maxHp`), `isExploded` (`VEHICLE_EXPLODED` event + charred tint + upward impulse), `getRestSpawnHeight()`, `resetToRoad(node, yaw)`, `repair()`, `getSnapshot()`, and `dispose()`.
3. **`/Users/parth/code/mtown/src/vehicles/VehicleInstancer.ts` (lines 1–611)**:
   - Hybrid `InstancedMesh` batching (`maxVehicles = 64`): 5 vertex-colored merged archetype body meshes (`castShadow = true`, `receiveShadow = true`), 1 shared wheel `InstancedMesh` (`rotateZ(Math.PI / 2)` baked into unit cylinder, `castShadow = false`), 1 headlight lens `InstancedMesh` (`engine.materials.vehicleHeadlight`), 1 ground headlight beam `InstancedMesh` (`engine.materials.vehicleHeadlightBeam`, `count = 0` during `'DAY'`), and 1 police alternating red/blue `6 Hz` lightbar `InstancedMesh`.
   - Direct-renders ONLY when `v.isPlayerControlled || !v.asset.isProceduralFallback`; hides `v.asset.group` for all procedural AI/police vehicles.
4. **`/Users/parth/code/mtown/src/vehicles/TrafficManager.ts` (lines 1–1047)**:
   - Implements `ITrafficManager` with 44-slot pool (`12 taxi`, `6 bus`, `12 rickshaw`, `14 sedan` across `SEDAN_COLOR_PALETTE`), left-hand lane navigation (`(nx = tz, nz = -tx)` on bidirectional roads and lane distribution on multi-lane oneway roads), forward obstacle raycast braking + `hornCount` / `VEHICLE_HORN`, `> 450m` recycling, dead-vehicle respawn, and unconditional `y < -1.2m` (`SPLASH_RESET_THRESHOLD_Y`) sea splash-reset across ALL managed vehicles (`slots` + `externalVehicles`).
   - Implements OBB hijack proximity (`findNearestHijackableVehicle`), `findVehicleByArchetype`, `getNearestTrafficVehicleId`, `placeObstacleAheadOfVehicle`, `clearTestObstacles`, `moveVehicleToSea`, plus integration hooks `setPlayerPositionProvider`, `registerExternalVehicle`, `unregisterExternalVehicle`, and `getVehicleByCollider`.

---

## 2. Logic Chain

1. **Exact Rapier `0.21.0` & `-Z` Forward Alignment**:
   - Rapier's `DynamicRayCastVehicleController` uses `setIndexForwardAxis = 2` (`+Z`), whereas `PROJECT.md` locks `-Z` as vehicle forward. Negating engine force (`-effectiveThrottle * maxEngineForce`) and forward speed (`-controller.currentVehicleSpeed()`) aligns Rapier's solver with `-Z` forward while `qSteer(UP_Y, steer) * qSpin(RIGHT_X, rot)` spins wheels whose geometry already has `rotateZ(Math.PI / 2)` baked in (`explorer_m2/handoff.md` & `explorer_m4/handoff.md`).
2. **Double-Decker Bus & 3-Wheel Rickshaw Stability**:
   - Setting `colliderDesc.setDensity(0)` ensures `bodyDesc.setAdditionalMassProperties` controls CoM (`y = -1.35m` on `bus`, `[0, -0.45, 0.15]` on `rickshaw`) and scaled inertia. Setting `maxSuspensionForce = Math.max(25000, def.mass * 28)` (`210,000 N` on `bus`) prevents suspension collapse, and computing `getRestSpawnHeight() = wheelRadius + suspensionRestLength + bodyColliderHalfH - 0.14` ensures initial spawns and road resets place wheels cleanly at `y = 0` without embedding the `4.10m`-tall bus in the ground.
3. **Draw-Call & Allocation Guardrails**:
   - Keeping `SpotLight` exclusive to the single player-controlled vehicle and batching all procedural AI/police vehicles into 9 `InstancedMesh`es (`<= 5` body shadow casters, `0` beam draw calls in `DAY`, `0` lightbar draw calls when no police units are instanced) keeps vehicle rendering well under the `< 150` draw-call budget. Pre-allocated scratch vectors/quaternions/matrices avoid per-frame GC in `fixedUpdate()` and `update()`.

---

## 3. Caveats

1. **Build/Runtime Commands Not Executed**: Per the dispatch constraint (`NEVER call run_command`), `npm run typecheck`, `npm run build`, and `npm test` were not executed by this worker. All API signatures and TypeScript strict rules (`strict`, `verbatimModuleSyntax`, `noUnusedLocals`, `noUnusedParameters`) were verified directly by inspecting `tsconfig.json`, `src/core/types.ts`, and `node_modules/` `.d.ts` declarations.
2. **Cross-Milestone Integration Assumptions**:
   - `VehicleController` assumes M2's `AssetLoader.createVehicle()` bakes `rotateZ(Math.PI / 2)` into wheel `BufferGeometry` (matching `explorer_m2/handoff.md`).
   - `TrafficManager` relies on `Engine` calling `fixedUpdate(dt)` before `PhysicsWorld.step(dt)` and on `GameApp` (M6) calling `trafficManager.init()` after `chunkStreamer.init()` and registering `trafficManager` with `engine.registerSystem(...)`.
   - `TrafficManager.setPlayerPositionProvider(...)`, `registerExternalVehicle(...)`, `unregisterExternalVehicle(...)`, and `getVehicleByCollider(...)` are exposed for M5 (`PlayerController`) and M6 (`WeaponSystem`, `ExplosionSystem`, `WantedSystem`, `GameApp`).

---

## 4. Conclusion

Milestone M4 (`src/vehicles/{VehicleDefinitions,VehicleController,VehicleInstancer,TrafficManager}.ts`) is complete within exclusive write scope and adheres to all `src/core/types.ts` contracts, Rapier `0.21.0` requirements, Three.js `0.187.0` instancing rules, and performance guardrails.

---

## 5. Verification Method

Once M2, M3, and M6 wiring are in place, verify M4 via:
1. **Typecheck & Build**:
   - `npm run typecheck` -> expect `0` errors under `"strict": true` and `"verbatimModuleSyntax": true`.
   - `npm run build` -> expect clean production bundle.
2. **Playwright E2E (`npm test`)**:
   - Confirm `traffic.activeCount >= 35`, all 4 civilian archetypes (`taxi`, `bus`, `rickshaw`, `sedan`) spawn with `rickshaw.wheelCount === 3` and others `4`, and `wheelWorldPositions` update as vehicles drive.
   - Confirm `placeObstacleAheadOfVehicle(id, 8)` sets `isBraking === true` and reduces vehicle speed.
   - Confirm `moveVehicleToSea(id)` (`y = -2.0`) increments `splashResetCount` and resets the vehicle onto a road node (`y >= 0`) on the following `fixedUpdate`.
   - Confirm `renderer.info.render.calls < 150` under Night mode with active traffic.
3. **Invalidation Conditions**:
   - Any TypeScript error in `src/vehicles/*.ts`, `bus` bottoming out on spawn, `AssetLoader` rotating `wheel.rotation.z` instead of geometry, or `y < -1.2m` failing to reset player/police vehicles would require targeted adjustment.
