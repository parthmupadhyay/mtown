# M4 Vehicles & Traffic Explorer Handoff — Exact Rapier 0.21.0 API, Vehicle Specs, Instancing & Traffic AI

**Summary:** Verified `@dimforge/rapier3d-compat` `0.21.0` (`DynamicRayCastVehicleController`, `RigidBody`, `Collider`, `World`, `QueryFilterFlags`), `public/map-chunks/road_graph.json`, `scripts/build-osm-chunks.ts`, and `src/core/types.ts` to produce an exact, TypeScript-`strict`-safe implementation blueprint for Milestone M4 (`src/vehicles/{VehicleDefinitions,VehicleController,VehicleInstancer,TrafficManager}.ts`). Uncovered critical Rapier `0.21.0` TypeScript/WASM pitfalls (`set setIndexForwardAxis`, `setCanSleep` only on `RigidBodyDesc`, `updateVehicle` direct filter args, `wheelGroundObject` unguarded `undefined` lookup, and `-Z` forward sign inversion) and aligned `VehicleInstancer` (`9` main + `5` shadow draw calls) with the `< 150` draw-call guardrail.

---

## 1. Observation

### 1.1 Workspace & Existing Contracts
- **`package.json` (lines 14–24)**: `"@dimforge/rapier3d-compat": "^0.21.0"`, `"three": "^0.187.0"`, `"@types/three": "^0.187.0"`, `"typescript": "^7.0.2"`.
- **`tsconfig.json` (lines 2–19)**: `"strict": true`, `"verbatimModuleSyntax": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"target": "ES2022"`.
- **`src/core/types.ts`**:
  - Locked constants (lines 16–20): `FIXED_DT = 1 / 60`, `SEA_LEVEL_Y = -1.5`, `SPLASH_RESET_THRESHOLD_Y = -1.2`, `SEAWALL_HEIGHT_M = 1.1`.
  - Collision bitmasks (lines 56–73): `CollisionGroup` (`WORLD_GROUND = 1 << 0`, `WORLD_BUILDING = 1 << 1`, `WORLD_SEAWALL = 1 << 2`, `VEHICLE_CHASSIS = 1 << 3`, `PLAYER_BODY = 1 << 4`, `PEDESTRIAN = 1 << 5`, `PROJECTILE = 1 << 6`), `WHEEL_RAYCAST_FILTER = WORLD_GROUND | WORLD_SEAWALL | WORLD_BUILDING`, `makeCollisionGroups(membership, filter)`.
  - Vehicle & Traffic interfaces (lines 347–360, 411–502): `VehicleTintConfig`, `LoadedVehicleAsset`, `VehicleDefinition`, `VehicleStateSnapshot`, `IVehicleController`, `ITrafficManager`.
  - Events (lines 238–242): `VEHICLE_ENTERED`, `VEHICLE_EXITED`, `VEHICLE_EXPLODED`, `VEHICLE_SPLASH_RESET`, `VEHICLE_HORN`.
- **`PROJECT.md` (lines 11–12)**:
  - World axes: `+X` East, `-Z` North, `+Z` South, `+Y` Up (`y = 0.0` road level).
  - Entity/Vehicle local axes: **`-Z` forward, `+X` right, `+Y` up**. `DynamicRayCastVehicleController` uses `directionCs = (0, -1, 0)` and `axleCs = (1, 0, 0)`. Wheel cylinders rotated once by `Math.PI / 2` around `Z` at construction so local `+X` is the axle.
- **`src/` current state**: Only `src/core/types.ts`, `src/main.ts`, `src/vite-env.d.ts` exist yet (M2/M3 workers will create `src/core/*` and `src/world/*`).

### 1.2 Verified `@dimforge/rapier3d-compat` `0.21.0` Type Declarations & Runtime (`rapier.mjs`)
1. **File Location**: `DynamicRayCastVehicleController` is **not** in `dist/dynamics/`; it is in `node_modules/@dimforge/rapier3d-compat/dist/control/ray_cast_vehicle_controller.d.ts` (re-exported from `World`).
2. **`World` methods (`dist/pipeline/world.d.ts:217,223`)**:
   - `createVehicleController(chassis: RigidBody): DynamicRayCastVehicleController`
   - `removeVehicleController(controller: DynamicRayCastVehicleController): void` (calls `controller.free()` in `rapier.mjs`!)
3. **`DynamicRayCastVehicleController` exact signatures (`dist/control/ray_cast_vehicle_controller.d.ts:8–277` & verified in `dist/rapier.mjs` class `Lg`)**:
   - `updateVehicle(dt: number, filterFlags?: QueryFilterFlags, filterGroups?: InteractionGroups, filterPredicate?: (collider: Collider) => boolean): void` (line 28) — **There are NO `setFilterFlags` or `queryFilterGroups` methods.** Filtering is passed directly to `updateVehicle(...)`!
   - `currentVehicleSpeed(): number` (line 32)
   - `chassis(): RigidBody` (line 36)
   - `get indexUpAxis(): number` / `set indexUpAxis(axis: number)` (lines 40, 44)
   - `get indexForwardAxis(): number` / **`set setIndexForwardAxis(axis: number)`** (lines 48, 52 — verified identically in `rapier.mjs`: `set setIndexForwardAxis(A){this.raw.set_index_forward_axis(A)}`).
   - `addWheel(chassisConnectionCs: Vector, directionCs: Vector, axleCs: Vector, suspensionRestLength: number, radius: number): void` (line 62)
   - `numWheels(): number` (line 66)
   - `wheelChassisConnectionPointCs(i: number, target?: Vector): Vector | null` (line 74) — accepts pre-allocated `target` scratch `Vector`!
   - `setWheelSuspensionStiffness(i: number, value: number): void` (line 114)
   - `setWheelSuspensionCompression(i: number, value: number): void` (line 122)
   - `setWheelSuspensionRelaxation(i: number, value: number): void` (line 134)
   - `setWheelMaxSuspensionTravel(i: number, value: number): void` (line 94)
   - `setWheelMaxSuspensionForce(i: number, value: number): void` (line 142)
   - `setWheelBrake(i: number, value: number): void` (line 150)
   - `setWheelSteering(i: number, value: number): void` (line 158)
   - `setWheelEngineForce(i: number, value: number): void` (line 166)
   - `setWheelFrictionSlip(i: number, value: number): void` (line 212)
   - `setWheelSideFrictionStiffness(i: number, value: number): void` (line 224)
   - `wheelRotation(i: number): number | null` (line 228 — returns `undefined` in `rapier.mjs` if out-of-range)
   - `wheelSteering(i: number): number | null` (line 154)
   - `wheelSuspensionLength(i: number): number | null` (line 260)
   - `wheelIsInContact(i: number): boolean` (line 272)
   - `wheelGroundObject(i: number): Collider | null` (line 276) — **Runtime warning in `rapier.mjs`**: `this.colliders.get(this.raw.wheel_ground_object(A))`. If `wheelIsInContact(i)` is false, `wheel_ground_object` returns `undefined`, and `bI.index(undefined)` converts `NaN` to `0` in `Uint32Array`, potentially returning collider handle `0`! Always guard with `wheelIsInContact(i)`.
   - `wheelSuspensionForce(i: number): number | null` (line 240), `wheelForwardImpulse(i: number): number | null` (line 232), `wheelSideImpulse(i: number): number | null` (line 236).
4. **`RigidBody` & `RigidBodyDesc` (`dist/dynamics/rigid_body.d.ts:49–839`)**:
   - `RigidBodyDesc.setCanSleep(can: boolean)` exists on **`RigidBodyDesc` (line 807)**, **NOT on `RigidBody`**! Calling `body.setCanSleep(false)` on a `RigidBody` will fail `tsc`.
   - `RigidBodyDesc.setAdditionalMassProperties(mass, centerOfMass, principalAngularInertia, angularInertiaLocalFrame)` (line 743) overrides collider mass only if colliders have `density === 0` (`ColliderDesc.setDensity(0)`, line 916 of `collider.d.ts` and note at `rigid_body.d.ts:734`).
   - `RigidBody.translation(target?: Vector)`, `rotation(target?: Rotation)`, `linvel(target?: Vector)`, `angvel(target?: Vector)` (lines 193, 200, 299, 313) all accept pre-allocated `target` objects for zero-GC reads (`rapier.mjs` `class xI`).
   - `RigidBody.setTranslation(tra, wakeUp)`, `setRotation(rot, wakeUp)`, `setLinvel(vel, wakeUp)`, `setAngvel(vel, wakeUp)` (lines 230, 237, 261, 268).
   - `RigidBody.applyImpulseAtPoint(impulse: Vector, point: Vector, wakeUp: boolean)` (line 571).
5. **`Collider` & `InteractionGroups` (`dist/geometry/{collider,interaction_groups}.d.ts`)**:
   - `InteractionGroups` rule (`interaction_groups.d.ts:15`): `((a >> 16) & b) != 0 && ((b >> 16) & a) != 0`.
   - `ColliderDesc.setActiveEvents(ActiveEvents.CONTACT_FORCE_EVENTS)` (`collider.d.ts:1003`, `event_queue.d.ts:17`) + `setContactForceEventThreshold(threshold)` (`collider.d.ts:1015`) emits `TempContactForceEvent` with `collider1()`, `collider2()`, `totalForceMagnitude()`.
   - `QueryFilterFlags` (`dist/pipeline/query_pipeline.d.ts:4–38`): `EXCLUDE_FIXED = 1`, `EXCLUDE_KINEMATIC = 2`, `EXCLUDE_DYNAMIC = 4`, `EXCLUDE_SENSORS = 8`, `EXCLUDE_SOLIDS = 16`.
6. **Three.js `InstancedMesh` & `SpotLight` (`@types/three/src/`)**:
   - `InstancedMesh`: `instanceMatrix.needsUpdate = true` and `instanceColor.needsUpdate = true` required after updates (`objects/InstancedMesh.d.ts:49,55`). `count` can be set dynamically in `[0, maxCount]`.
   - `SpotLight`: `target: Object3D` must be added to scene/parent (`lights/SpotLight.d.ts:68–74`, e.g., `group.add(spotLight); group.add(spotLight.target);`).

### 1.3 Verified Map & Road Graph Artifacts (`public/map-chunks/road_graph.json`, `scripts/build-osm-chunks.ts`)
- **`public/map-chunks/manifest.json` (lines 19–24, 683–688)**:
  - `stats`: `roadNodeCount: 537`, `roadEdgeCount: 1048`, `seawallPointCount: 342`, `buildingCount: 857`.
  - `spawnPoint`: `{ x: 52.13, y: 0, z: -249.21, yaw: 0.2842 }` (node `13257254184` on northbound Marine Drive).
- **`road_graph.json`**:
  - Single strongly connected component (Kosaraju SCC, `build-osm-chunks.ts:800–876`, verified by `verifyEmittedMapArtifacts` lines 1938–1957). Every node has `>= 1` outgoing edge in `node.edgeIds`.
  - Bidirectional ways emit both forward (`e_<way>_<n>`) and reverse (`e_<way>_<n>_r`, `oneway: false`) edges with reversed `points[]`!
  - Marine Drive (`primary`, `lanes: 3`, `oneway: true`, `speedLimitKmh: 65`) forms a full loop via `edge_chowpatty_turnaround` (`7384417484 -> 10277863431`, `build-osm-chunks.ts:775–792`).
  - Left-hand normal convention in `build-osm-chunks.ts:319, 911`: for unit travel tangent `(tx, tz)`, **left normal is `(tz, -tx)`** (verified: heading North `tx=0, tz=-1` -> left is `(-1, 0)` = West).
  - Sea vs Land: `manifest.json` / `chunk_<cx>_<cz>.json` land colliders exist only east of `seawall.json` (`build-osm-chunks.ts:1362–1419`); at `z = 0`, seawall is at `x ≈ +77.4`, and `x <= 0` at `z = 0` is open Arabian Sea (`y = -1.5m`) with no ground collider (`build-osm-chunks.ts:1409–1414`).

---

## 2. Logic Chain

### 2.1 Rapier `0.21.0` Axis, Sign, & Suspension Physics Derivation
1. **Forward Axis Sign (`-Z` vs Rapier `+Z`)**:
   - `DynamicRayCastVehicleController` defaults to `indexUpAxis = 1` (`+Y`) and `indexForwardAxis = 2` (`+Z`). Rapier provides no `-Z` sign option (`setIndexForwardAxis` accepts axis index `0 | 1 | 2` only).
   - Because `PROJECT.md` locks **`-Z` as local forward** and `+X` as local right:
     - **Throttle**: Pass **`engineForce = -throttle * def.maxEngineForce`** to `setWheelEngineForce(i, engineForce)` (negative engineForce pushes along `-Z`; positive reverses along `+Z`).
     - **Signed forward speed**: `speedMs = -controller.currentVehicleSpeed()` (or dot product of `linvel` with local `-Z` world vector), so driving forward yields positive `speedMs` / `speedKmh`.
     - **Steering**: Positive `steerAngle > 0` (CCW around `+Y`) rotates local `-Z` toward `-X` (**LEFT**). `KeyA` (`steerInput > 0`) -> `+steerAngle`, `KeyD` (`steerInput < 0`) -> `-steerAngle`.
     - **Wheel local transform**: Wheel cylinders rotated once by `Math.PI / 2` around `Z` have axle `+X`. For wheel `i`:
       - Local position: `(conn.x, conn.y - suspLen, conn.z)` where `conn` comes from `wheelChassisConnectionPointCs(i, scratchVec)` and `suspLen = controller.wheelSuspensionLength(i) ?? def.suspensionRestLength`.
       - Local quaternion: `qSteer.setFromAxisAngle(UP_Y, steer)` followed by `qWheel.multiplyQuaternions(qSteer, qSpin.setFromAxisAngle(RIGHT_X, rot))`, where `steer = controller.wheelSteering(i) ?? 0` and `rot = controller.wheelRotation(i) ?? 0`. Because Rapier integrates `wheelRotation` negatively when moving along `-Z`, `Rx(rot)` rolls the top of the wheel (`+Y`) forward toward `-Z`!
2. **CoM Lowering & Collider Density Rule**:
   - From `rigid_body.d.ts:734`, collider density overrides/adds to `RigidBodyDesc` mass properties unless `colliderDesc.setDensity(0)`.
   - Therefore:
     - Set `colliderDesc.setDensity(0)` on the chassis cuboid collider (centered at `(0, 0, 0)` with half-extents `[w/2, bodyColliderH/2, l/2]`).
     - Set `bodyDesc.setAdditionalMassProperties(def.mass, comVec, inertiaVec, IDENTITY_QUAT)` where `comVec = { x: def.centerOfMassOffset[0], y: def.centerOfMassOffset[1], z: def.centerOfMassOffset[2] }`, and box inertia $I_x = \frac{1}{12}m(h^2+l^2)$, $I_y = \frac{1}{12}m(w^2+l^2)$, $I_z = \frac{1}{12}m(w^2+h^2)$ (optionally scaling $I_x, I_z$ by `1.35` on `bus` and `1.5` on `rickshaw` for arcade anti-roll stability).
     - Set `bodyDesc.setCanSleep(false)` on active vehicles (since `RigidBody` has no `setCanSleep` method).
3. **Suspension Force Cap (`maxSuspensionForce`)**:
   - Static load per wheel is $\frac{m \cdot g}{N_{\text{wheels}}}$. For the `7,500 kg` BEST Double-Decker Bus, static load is `18,394 N` per wheel. Rapier's default `maxSuspensionForce` (`6,000 N`) would collapse the bus!
   - Always set `setWheelMaxSuspensionForce(i, Math.max(25000, def.mass * 28))` and `setWheelMaxSuspensionTravel(i, def.suspensionRestLength * 0.85)`.
4. **Wheel Raycast Filtering**:
   - Call `controller.updateVehicle(dt, rapier.QueryFilterFlags.EXCLUDE_SENSORS, WHEEL_RAYCAST_FILTER_GROUPS, this.wheelFilterPredicate)` **before** `physics.step(dt)` (or inside `fixedUpdate` prior to `world.step`, noting M2's `PhysicsWorld.step` runs after `fixedUpdate` systems — verify `Engine` step ordering: if `fixedUpdate` runs before `physics.step`, calling `updateVehicle` in `fixedUpdate` is exact!).
   - `WHEEL_RAYCAST_FILTER_GROUPS = makeCollisionGroups(0xffff, WHEEL_RAYCAST_FILTER)` ensures wheels hit `WORLD_GROUND | WORLD_SEAWALL | WORLD_BUILDING` and ignore `VEHICLE_CHASSIS | PLAYER_BODY | PEDESTRIAN`. Pre-allocate `this.wheelFilterPredicate = (c) => c.handle !== this.chassisCollider.handle` once in constructor (zero per-frame closure allocation).

---

### 2.2 `src/vehicles/VehicleDefinitions.ts` Specification

Export `VEHICLE_DEFINITIONS: Record<VehicleArchetype, VehicleDefinition>` (matching `VehicleDefinition` in `src/core/types.ts:411–427`) plus `VEHICLE_TUNING: Record<VehicleArchetype, VehicleHandlingTuning>` and helper `getVehicleSpec(archetype)` / `SEDAN_COLOR_PALETTE`.

| Archetype | `dimensions` `[W, H, L]` (m) | `mass` (kg) | `centerOfMassOffset` | `maxHp` | `maxSpeedKmh` | `maxEngineForce` | `maxBrakeForce` | `maxSteerAngle` (rad) | `wheelCount` | `wheelRadius` / `wheelWidth` | `suspensionRestLength` |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `taxi` | `[1.75, 1.50, 4.10]` | `1250` | `[0, -0.30, 0]` | `100` | `115` | `3200` | `95` | `0.56` | `4` | `0.34 / 0.24` | `0.32` |
| `bus` | `[2.50, 4.10, 9.50]` | `7500` | `[0, -1.35, 0]` | `240` | `75` | `14500` | `420` | `0.46` | `4` | `0.52 / 0.34` | `0.40` |
| `rickshaw` | `[1.42, 1.75, 2.65]` | `480` | `[0, -0.45, 0.15]` | `70` | `70` | `1450` | `55` | `0.52` | **`3`** | `0.26 / 0.18` | `0.28` |
| `sedan` | `[1.80, 1.45, 4.30]` | `1300` | `[0, -0.30, 0]` | `100` | `125` | `3500` | `100` | `0.54` | `4` | `0.35 / 0.24` | `0.32` |
| `police` | `[1.88, 1.82, 4.25]` | `1650` | `[0, -0.38, 0]` | `140` | `140` | `5200` | `140` | `0.58` | `4` | `0.38 / 0.26` | `0.35` |

**Exact Suspension, Wheel Hardpoints & Stability Tuning (`VehicleHandlingTuning`)**:
- **Wheel connection Y**: `connY = -bodyColliderHalfH + 0.14` (where `bodyColliderHalfH = dimensions[1] * 0.42` so the chassis cuboid starts slightly above axle line; at rest `suspLen ≈ 0.78 * restLength`, ground clearance `>= 0.24m`).
  - `taxi` (`4` wheels): `FL(-0.78, connY, -1.32)`, `FR(+0.78, connY, -1.32)`, `RL(-0.78, connY, +1.32)`, `RR(+0.78, connY, +1.32)`.
  - `bus` (`4` wheels): `FL(-1.12, connY, -3.15)`, `FR(+1.12, connY, -3.15)`, `RL(-1.12, connY, +3.15)`, `RR(+1.12, connY, +3.15)`. **Lowered CoM (`y = -1.35`)** + `angularDamping = 2.0` + `sideFrictionStiffness = 2.2` + `inertiaScale: [1.4, 1.0, 1.4]` prevents double-decker rollover during sharp turns.
  - `rickshaw` (`3` wheels): **`W0 FrontCenter(0.0, connY, -0.96)`**, `W1 RearLeft(-0.64, connY, +0.88)`, `W2 RearRight(+0.64, connY, +0.88)`. **3-wheel stability tuning**:
    - Wide rear track (`1.28m`) + slightly rearward CoM (`z = +0.15m`) keeps the center of gravity well inside the support triangle.
    - High `angularDamping = 2.8`, `inertiaScale: [1.5, 1.0, 1.6]`.
    - Speed-sensitive steering cap in `VehicleController`: `effectiveSteer = steer * lerp(1.0, 0.38, clamp(speedKmh / maxSpeedKmh, 0, 1))`.
    - `suspensionStiffness: 42`, `suspensionCompression: 4.2`, `suspensionRelaxation: 5.0`, `sideFrictionStiffness: 1.7`.
  - `sedan` (`4` wheels): `FL(-0.80, connY, -1.38)`, `FR(+0.80, connY, -1.38)`, `RL(-0.80, connY, +1.38)`, `RR(+0.80, connY, +1.38)`.
  - `police` (`4` wheels): `FL(-0.84, connY, -1.36)`, `FR(+0.84, connY, -1.36)`, `RL(-0.84, connY, +1.36)`, `RR(+0.84, connY, +1.36)`, higher `sideFrictionStiffness: 2.4` and `frictionSlip: 12.0` for high-speed pursuit cornering.
- **Tints (`defaultTint`)**:
  - `taxi`: `{ primaryColor: 0x18181b, secondaryColor: 0xfacc15, accentColor: 0xeab308 }` (Kaali-Peeli black body + yellow roof).
  - `bus`: `{ primaryColor: 0xd32f2f, secondaryColor: 0xb71c1c, accentColor: 0xf5f5f5 }` (BEST Red double-decker).
  - `rickshaw`: `{ primaryColor: 0x1a1a1a, secondaryColor: 0xeab308, accentColor: 0x16a34a }` (Black/Yellow canopy + green trim).
  - `sedan`: `{ primaryColor: 0x3b82f6, secondaryColor: 0x1e293b, accentColor: 0xe2e8f0 }` (TrafficManager/Instancer assigns varied `SEDAN_COLOR_PALETTE` `[0xe2e8f0, 0x94a3b8, 0x2563eb, 0x7f1d1d, 0x0f766e, 0x334155]`).
  - `police`: `{ primaryColor: 0xf8fafc, secondaryColor: 0x1e3a8a, accentColor: 0xdc2626 }` (Mumbai Police white/navy + red/blue lightbar).
- **Drive & Steer Wheel Indices**:
  - `4`-wheelers: steer `[0, 1]` (front), drive `[2, 3]` (rear) or AWD `[0, 1, 2, 3]` on `police`/`bus`; handbrake rear `[2, 3]`.
  - `3`-wheeler (`rickshaw`): steer `[0]` (front single wheel), drive `[1, 2]` (rear pair); handbrake rear `[1, 2]`.

---

### 2.3 `src/vehicles/VehicleController.ts` Specification

Implements `IVehicleController` (`src/core/types.ts:445–482`).

1. **Construction & Rapier Setup**:
   - Creates dynamic `RigidBody`:
     - `RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation(quat).setCanSleep(false).setLinearDamping(tuning.linearDamping).setAngularDamping(tuning.angularDamping).setAdditionalMassProperties(def.mass, com, inertia, ID_QUAT)`
   - Creates cuboid `Collider`:
     - `ColliderDesc.cuboid(w * 0.5, bodyColliderHalfH, l * 0.5).setDensity(0).setFriction(0.4).setRestitution(0.05).setCollisionGroups(makeCollisionGroups(CollisionGroup.VEHICLE_CHASSIS, CollisionGroup.WORLD_GROUND | CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL | CollisionGroup.VEHICLE_CHASSIS | CollisionGroup.PLAYER_BODY | CollisionGroup.PROJECTILE)).setActiveEvents(rapier.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(def.mass * 38)`
   - Creates `DynamicRayCastVehicleController`:
     - `const controller = world.createVehicleController(this.body);`
     - `controller.indexUpAxis = 1;`
     - `controller.setIndexForwardAxis = 2;` (critical `.d.ts` setter name!)
     - Loop `0..def.wheelCount - 1`: `addWheel(hardpoint, { x: 0, y: -1, z: 0 }, { x: 1, y: 0, z: 0 }, def.suspensionRestLength, def.wheelRadius)`, then configure stiffness, compression, relaxation, max travel, `maxSuspensionForce`, `frictionSlip`, `sideFrictionStiffness`.
   - Wraps `LoadedVehicleAsset` from `assetLoader.createVehicle(archetype, tint)`. Adds `asset.group` to `scene` (initially `group.visible = isPlayerControlled || !asset.isProceduralFallback` when registered with `VehicleInstancer`).
   - Registers `body.userData = { kind: 'vehicle', vehicleId: id, controller: this }` and `collider` lookup map in `VehicleController` / `TrafficManager` so bullet/RPG/contact-force events resolve `ColliderHandle -> IVehicleController` in $O(1)$.

2. **Controls, Arcade Drift & Physics Step (`stepPhysics(dt)`)**:
   - `setControls(throttle, brake, steer, handbrake = false)`: clamps `throttle ∈ [-1, 1]`, `brake ∈ [0, 1]`, `steer ∈ [-1, 1]`, stores `handbrake`.
   - If `isExploded`: zero engine force, apply `brake = 0.6` on all wheels, zero steer.
   - Else:
     - Read cached speed `speedMs = -this.controller.currentVehicleSpeed()`, `speedKmh = Math.abs(speedMs) * 3.6`.
     - **Top speed governor**: smoothly taper `effectiveThrottle` to `0` as `speedKmh -> def.maxSpeedKmh` (and cap reverse at `28 km/h`).
     - **Speed-sensitive steering**: `steerFactor = 1 - 0.55 * clamp(speedKmh / def.maxSpeedKmh, 0, 1)` (stronger `0.62` on `rickshaw`). Target `steerAngle = steer * def.maxSteerAngle * steerFactor`; smooth toward target (`steerRate = 6.5 rad/s`).
     - **Arcade Drift**: When `handbrake` is held while `speedKmh > 12`, set rear wheels' `setWheelSideFrictionStiffness(i, tuning.driftRearSideStiffness)` (e.g., `0.55` vs normal `1.8–2.2`), apply rear brake `def.maxBrakeForce * 0.45`, and add gentle yaw assist torque proportional to `steer * speedMs` clamped against spin-out. When released, restore `tuning.sideFrictionStiffness`.
     - **Engine & Brake**: Apply `-effectiveThrottle * def.maxEngineForce` to drive wheels; apply `brake * def.maxBrakeForce` to all wheels. Set `this.isBraking = brake > 0.15 || (handbrake && speedKmh > 2)`.
   - Call `this.controller.updateVehicle(dt, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, WHEEL_FILTER_GROUPS, this.wheelFilterPredicate)`.
   - **Sync Three.js `asset.group` and `asset.wheels[0..N-1]`** (always run even when `group.visible === false` so `VehicleInstancer` and `getWheelWorldPositions()` / `getWheelTransforms()` stay exact!):
     - Copy `body.translation(scratchVec)` -> `asset.group.position` and `body.rotation(scratchQuat)` -> `asset.group.quaternion`.
     - For each wheel `i`: read `wheelChassisConnectionPointCs(i, scratchVec)`, `wheelSuspensionLength(i)`, `wheelSteering(i)`, `wheelRotation(i)`; update `asset.wheels[i].position.set(conn.x, conn.y - suspLen, conn.z)` and `asset.wheels[i].quaternion` (preserving any `Math.PI / 2` Z-axis cylinder alignment if the wheel mesh itself carries geometry rotation, OR better: ensure `AssetLoader` rotates the wheel `BufferGeometry` once (`geometry.rotateZ(Math.PI / 2)`) or nests the rotated cylinder inside a wheel pivot `Object3D`, so `asset.wheels[i].quaternion` is cleanly `qSteer * qSpin` without overwriting cylinder axis alignment!). *Important verification note:* Coordinate with M2 `AssetLoader` so `wheelMesh.geometry.rotateZ(Math.PI / 2)` is baked into geometry (not `wheelMesh.rotation.z = Math.PI / 2`), OR wrap each wheel cylinder in a pivot `Object3D`. Baking into geometry is cleanest and makes `VehicleController` + `VehicleInstancer` identical!

3. **Night Headlights & `setPlayerControlled(controlled)`**:
   - `setPlayerControlled(controlled: boolean)`:
     - Sets `this.isPlayerControlled = controlled`.
     - Updates visibility: `this.asset.group.visible = controlled || !this.asset.isProceduralFallback`.
     - If `controlled === true`, lazily creates (or activates) **up to 2 `THREE.SpotLight`s** (or 1 wide dual-headlight `SpotLight(0xfff4d6, 18, 55, Math.PI / 5, 0.55, 1.5)`) attached to `this.asset.group` at front bumper (`(0, 0.65, -halfLen)`) with `spotLight.target` at `(0, -0.3, -halfLen - 18)` (both added to `this.asset.group`). When `controlled === false`, removes/disables the `SpotLight` (`visible = false` or detached) so **zero** AI vehicles ever own a `SpotLight`.
   - `updateLighting(timeOfDay: TimeOfDay)` (synced via `TIME_OF_DAY_CHANGED` or `Engine.getTimeOfDay()`):
     - On player vehicle: `spotLight.visible = this.isPlayerControlled && timeOfDay !== 'DAY'`.
     - Emissive headlight meshes (`asset.headlightMeshes`): use `engine.materials.vehicleHeadlight` (already updated by `Engine` lighting cycle!), or update emissive intensity if `.glb` override has custom materials.

4. **Damage, Smoking & Wrecked/Exploded State**:
   - `applyDamage(amount, impulse?, worldPoint?, byPlayer = false)`:
     - If `impulse`: `this.body.applyImpulseAtPoint(impulse, worldPoint ?? this.body.translation(scratchVec), true)`.
     - If `this.isExploded` or `amount <= 0`, return.
     - `this.hp = Math.max(0, this.hp - amount)`.
     - `this.isSmoking = this.hp > 0 && this.hp <= this.maxHp * 0.45` (exposes `getSmokeEmitPosition(out)` for `ExplosionSystem` / smoke VFX).
     - When `this.hp <= 0`: set `this.isExploded = true`, `this.isSmoking = true`, apply charred tint (`0x262626`) to direct mesh / instancer color, apply small upward bounce impulse `(0, def.mass * 3.5, 0)`, and emit `eventBus.emit('VEHICLE_EXPLODED', { vehicleId: this.id, position: [...], byPlayer })` so `ExplosionSystem` spawns fireball + chain blast!
   - Collision force damage helper `handleCollisionForce(totalForceMagnitude: number)`:
     - Convert to approximate delta-v or impulse check: only apply damage if `totalForceMagnitude > def.mass * 42` (prevents self-damage from curbs/ramps/gentle traffic nudges), scaled gently `damage = (force / (def.mass * 42) - 1) * 18` with a `0.35s` hit cooldown.

5. **`resetToRoad(node: RoadNode, yaw = 0)`**:
   - Uses pre-allocated scratch `Quaternion` (`setFromAxisAngle(UP_Y, yaw)`).
   - Computes safe spawn `y = Math.max(0.55, node.x * 0 + (def.dimensions[1] * 0.42 + def.wheelRadius + 0.15))` (specifically `y = def.wheelRadius + def.suspensionRestLength + def.dimensions[1] * 0.35`, ensuring `y >= 0.65` above road `y = 0`).
   - Calls `this.body.setTranslation({ x: node.x, y, z: node.z }, true)`, `this.body.setRotation(scratchQuat, true)`, `this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)`, `this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)`.
   - Resets `throttle = 0`, `brake = 0`, `steer = 0`, `handbrake = false`, zeros wheel engine/brake/steer forces on `DynamicRayCastVehicleController`, and immediately syncs visual transforms.

6. **Remaining `IVehicleController` Methods**:
   - `getChassisCollider()`: returns `this.chassisCollider`.
   - `getWheelTransforms(outPositions, outQuaternions)`: populates pre-allocated tuples from `asset.wheels[i]` world position/quaternion (computed via chassis transform × local wheel transform so it is accurate even when `group.visible === false`!).
   - `getWheelWorldPositions()`: returns cached `Vec3Tuple[]` (updated in `fixedUpdate`, zero alloc).
   - `getPosition(out)`, `getQuaternion(out)`, `getHalfExtents()`, `getSpeedMs()`, `getSpeedKmh()`, `getSnapshot()`, `dispose()` (`world.removeVehicleController`, `world.removeRigidBody`, `scene.remove(asset.group)`).

---

### 2.4 `src/vehicles/VehicleInstancer.ts` Specification

Goal: Render **all ~40–45 pooled AI & Police procedural vehicles in ~9 main draw calls** (`+ 5` shadow pass draw calls = `14` total), keeping `renderer.info.render.calls < 150`.

1. **Direct vs Instanced Rule**:
   - If `vehicle.isPlayerControlled || !vehicle.asset.isProceduralFallback`:
     - `vehicle.asset.group.visible = true` (rendered directly by Three.js; NOT added to `VehicleInstancer` frame count).
   - Else (all AI traffic & Police Jeeps using procedural fallbacks):
     - `vehicle.asset.group.visible = false` (Three.js skips traversing its children; its `group` and `wheels[]` transforms still update in `VehicleController`).
     - `VehicleInstancer` writes its matrices into the shared `InstancedMesh` batches.

2. **Batched `InstancedMesh` Layout (capacity `maxVehicles = 64`, `maxWheels = 256`)**:
   - **5 Archetype Body `InstancedMesh`es** (`taxi`, `bus`, `rickshaw`, `sedan`, `police`):
     - Built once from merged vertex-colored `BufferGeometry` matching each archetype's multi-part procedural silhouette (e.g., `taxi`: black lower box + yellow upper cabin; `bus`: 2-tier red BEST double-decker with cream stripe & dark window band; `rickshaw`: black lower body + yellow canopy + green trim; `sedan`: white-tinted base geometry so `setColorAt` tints cleanly; `police`: navy/white jeep body).
     - `MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 })`.
     - **`castShadow = true`**, `receiveShadow = true`, `frustumCulled = false`, `instanceMatrix.setUsage(THREE.DynamicDrawUsage)`.
     - Initialize `setColorAt(i, white)` on all `maxVehicles` slots at construction so `instanceColor` attribute is bound before first shader compile (prevents mid-run shader recompile!). On `sedan`, `setColorAt` uses the vehicle's assigned tint; on `isExploded`, sets `0x262626`.
   - **1 Shared Wheel `InstancedMesh`**:
     - Unit cylinder (`CylinderGeometry(0.5, 0.5, 1, 14)` rotated once `rotateZ(Math.PI / 2)` so radius=0.5 / diameter=1, width=1 along X).
     - Scale in matrix = `(def.wheelWidth, def.wheelRadius * 2, def.wheelRadius * 2)`.
     - **`castShadow = false`**, `frustumCulled = false`.
   - **1 Headlight Emissive Lens `InstancedMesh`**:
     - Small front quad/box (`PlaneGeometry(0.24, 0.14)` or thin `BoxGeometry`) using `engine.materials.vehicleHeadlight`, 2 instances per active AI/police vehicle (`1` draw call). `castShadow = false`.
   - **1 Headlight Ground-Cone `InstancedMesh`**:
     - Low-alpha additive/translucent ground projection triangle/trapezoid (`PlaneGeometry` lying at `y = 0.04` ahead of front bumper) using `engine.materials.vehicleHeadlightBeam`. When `timeOfDay === 'DAY'`, set `count = 0` (0 draw calls in Day, `1` draw call in Sunset/Night!). `castShadow = false`.
   - **1 Police Flashing Lightbar `InstancedMesh`**:
     - Dual-pod or split red/blue roof beacon (`BoxGeometry(0.38, 0.14, 0.24)`) with `MeshBasicMaterial({ color: 0xffffff })` (`toneMapped: false`), 2 instances per active `police` vehicle (left pod & right pod). Every frame (`update()`), alternate `setColorAt` at `~6 Hz` (`Math.floor(elapsed * 6) % 2`): left `#ff1744` / right `#2979ff` ↔ left `#2979ff` / right `#ff1744`. `castShadow = false`.

3. **Zero-Allocation `sync(vehicles, timeOfDay, elapsedSec)`**:
   - Pre-allocate `scratchPos`, `scratchQuat`, `scratchScale`, `scratchMat`, `scratchWheelMat`, `scratchColor`, `scratchOffset` at class level.
   - Reset counters `bodyCounts[arch] = 0`, `wheelCount = 0`, `lensCount = 0`, `beamCount = 0`, `lightbarCount = 0`.
   - Iterate `vehicles` with `for (let i = 0; i < vehicles.length; i++)`, skipping direct-rendered vehicles.
   - Set `mesh.count = count` and `mesh.instanceMatrix.needsUpdate = true` (and `instanceColor.needsUpdate = true` where modified).

---

### 2.5 `src/vehicles/TrafficManager.ts` Specification

Implements `ITrafficManager` (`src/core/types.ts:484–502`).

1. **Pool Composition & Archetype Distribution**:
   - Pre-allocate `POOL_SIZE = 44` vehicles (`TARGET_ACTIVE = 40`, `MIN_ACTIVE = 35`) during `init()`, with guaranteed archetype mix:
     - `12 × taxi`
     - `6 × bus`
     - `12 × rickshaw`
     - `14 × sedan` (cycled across `SEDAN_COLOR_PALETTE`)
   - Keep `extraVehicles: Set<VehicleController>` (for player-hijacked vehicles removed from AI pool or police units registered by `WantedSystem`) so `TrafficManager` tracks **all** active vehicles for `y < -1.2m` sea splash-reset and `VehicleInstancer.sync(...)`.
   - `getActiveVehicles()` returns all active AI vehicles (plus hijacked/active vehicles if desired, ensuring `activeCount >= 35` civilian AI vehicles at all times!). Specifically, `getDebugState().vehicles` should report the active traffic vehicles so `traffic.activeCount >= 35`, all 4 civilian archetypes are present, and `moveVehicleToSea(id)` / `placeObstacleAheadOfVehicle(id)` work seamlessly on any reported `vehicle.id`.

2. **Road Graph Indexing & Left-Hand Lane Navigation**:
   - On `init()`, build $O(1)$ lookup maps from `chunkStreamer.getRoadGraph()`:
     - `nodeMap: Map<string, RoadNode>`
     - `edgeMap: Map<string, RoadEdge>`
     - `outgoingEdges: Map<string, RoadEdge[]>`
     - Pre-compute unit segment tangents & left normals `(nx = tz, nz = -tx)` for each `RoadEdge` (zero math allocation in `fixedUpdate`).
   - **Left-hand lane offset**:
     - If `edge.oneway === false` (bidirectional, `build-osm-chunks.ts:755–770` already creates separate directed edges `from->to` and `to->from`): offset target point along **left normal** `(tz, -tx)` by `+laneOffset` (`~1.75m`, or `Math.min(2.2, edge.lanes * 0.9)`), keeping opposite directions separated on the left side of the road!
     - If `edge.oneway === true` and `edge.lanes >= 2` (e.g., 3-lane Marine Drive): assign each AI slot a `laneIndex = slotIdx % edge.lanes` and offset by `((laneIndex - (edge.lanes - 1) * 0.5) * 3.1)` along `(tz, -tx)`.
   - **Pure-Pursuit / Waypoint Steering**:
     - Track per-slot `{ currentEdge, pointIdx, laneIndex, blockedTimer, hornCooldown, stuckTimer }`.
     - Look ahead `6m–10m` along `edge.points` (advancing `pointIdx` when distance `< 5m`, and choosing a connected `outgoingEdges.get(edge.to)` at intersections — preferring edges roughly aligned with current heading to avoid constant sharp U-turns, while avoiding dead-ends since the graph is 1 SCC!).
     - Compute desired heading angle error `angleDiff` between vehicle forward (`-Z` in XZ) and `(targetXZ - posXZ)`.
     - `steer = clamp(angleDiff * 1.4, -1, 1)`.
     - Target speed: `min(edge.speedLimitKmh * 0.72, def.maxSpeedKmh * 0.85)`, reduced in sharp corners (`cornerFactor = clamp(1 - Math.abs(angleDiff) * 0.8, 0.35, 1)`).

3. **Forward Obstacle Raycasting, Smooth Braking & Horn Feedback**:
   - Filter group: `OBSTACLE_RAY_GROUPS = makeCollisionGroups(0xffff, WHEEL_RAYCAST_FILTER | CollisionGroup.VEHICLE_CHASSIS | CollisionGroup.PLAYER_BODY)`.
   - Every `fixedUpdate`, for each AI-driven vehicle:
     - Ray origin = chassis world pos + `forward * (halfLength + 0.35)` + `(0, 0.65, 0)`.
     - Ray dir = `forward` (`-Z` rotated by chassis quaternion, flattened/normalized on XZ or pitched slightly down `-0.03`).
     - `lookahead = clamp(10 + speedMs * 0.85, 10, 26)`.
     - Call `physics.castRay(origin, dir, lookahead, OBSTACLE_RAY_GROUPS, vehicle.getChassisCollider(), true)`.
     - Also check if player on-foot is within a narrow forward corridor (`<= 10m`, dot > `0.85`) as a soft safety yield.
     - If `hit` with `toi < stopDistance` (`stopDistance = clamp(8.5 + speedMs * 0.55, 8.5, 20)`):
       - Compute smooth brake intensity `brake = clamp(1 - (hit.toi - 3.5) / (stopDistance - 3.5), 0.35, 1.0)`, `throttle = 0`, `vehicle.setControls(0, brake, steer)`.
       - Increment `slot.blockedTimer += dt`. If `slot.blockedTimer >= 1.1` and `slot.hornCooldown <= 0`:
         - `vehicle.hornCount++`
         - `eventBus.emit('VEHICLE_HORN', { vehicleId: vehicle.id, position: [pos.x, pos.y, pos.z] })`
         - `slot.hornCooldown = 3.0`.
     - Else if `hit` with `toi < lookahead`:
       - Coast/gentle slow down (`throttle = 0.15`, `brake = 0.2`).
       - Reset `slot.blockedTimer = Math.max(0, slot.blockedTimer - dt)`.

4. **Distance Recycling (`> 450m`) & Unstuck**:
   - Every `fixedUpdate` (staggered check or simple distance-squared check against player position):
     - If `!vehicle.isPlayerControlled` and `distSq(pos, playerPos) > 450 * 450`:
       - Pick a valid `RoadEdge` `120m–380m` from `playerPos` with `>= 22m` clearance from all active vehicles & player; call `vehicle.resetToRoad(...)` and resume driving!
     - If an AI vehicle is `isExploded` for `> 15s` and `dist(pos, playerPos) > 120m`, repair/respawn (`hp = maxHp`, `isExploded = false`) onto a distant edge to keep active traffic `>= 35`.

5. **Unconditional `y < -1.2m` (`SPLASH_RESET_THRESHOLD_Y`) Sea Splash-Reset**:
   - Run **every `fixedUpdate`** across **ALL** active vehicles (pooled AI traffic + hijacked/player-controlled vehicle + registered police vehicles, regardless of sleep/idle/exploded state!):
     - `vehicle.getPosition(scratchPos);`
     - `if (scratchPos.y < SPLASH_RESET_THRESHOLD_Y)` (`-1.2`):
       - Find nearest `RoadNode` via `chunkStreamer.findNearestRoadNode(scratchPos.x, scratchPos.z)` (fallback to linear scan over `roadGraph.nodes` if null).
       - Choose first outgoing edge of that node to compute `yaw = Math.atan2(-(p1[0] - p0[0]), -(p1[1] - p0[1]))` (matching `build-osm-chunks.ts:1846`).
       - Call `vehicle.resetToRoad(node, yaw)`.
       - Increment `vehicle.splashResetCount++`.
       - Emit `eventBus.emit('VEHICLE_SPLASH_RESET', { vehicleId: vehicle.id, fromY: scratchPos.y, toPosition: [node.x, 0, node.z] })`.

6. **Hijack Proximity & Debug Helpers (`ITrafficManager`)**:
   - `findNearestHijackableVehicle(pos, maxDistanceMeters)`: transform `pos` into each non-exploded vehicle's local space using inverse chassis quaternion, clamp to `[-hx..hx, -hy..hy, -hz..hz]`, and compute distance to the OBB surface (handles 9.5m BEST Bus doors accurately!).
   - `placeObstacleAheadOfVehicle(vehicleId, distanceMeters = 8)`:
     - Look up `vehicle`. Compute world pos `distanceMeters` ahead along vehicle `-Z` (`origin + forward * (halfLength + distanceMeters)` at `y = 1.0`).
     - Create fixed `RigidBodyDesc.fixed().setTranslation(x, 1.0, z).setRotation(quat)` + `ColliderDesc.cuboid(1.5, 1.0, 1.0).setCollisionGroups(makeCollisionGroups(CollisionGroup.WORLD_BUILDING, 0xffff))` + visible orange/white barrier `THREE.Mesh` in `scene`. Store in `testObstacles[]`, return `{ obstacleId }`.
   - `clearTestObstacles()`: remove all `testObstacles` colliders/bodies from `physics.world` and meshes from `scene`.
   - `moveVehicleToSea(vehicleId)`:
     - Compute a guaranteed Arabian Sea point: start from seawall nearest point or test `seaX = -450, seaZ = 0` (verified in `build-osm-chunks.ts:1410`: `[-400, 0]` is sea with zero land collider!) or `oceanAndCoast.isOverSea(candidateX, candidateZ)` scanning `-100m..-600m` west from current `pos.x`.
     - Move `vehicle`'s `RigidBody` directly to `{ x: seaX, y: -2.0, z: seaZ }` (`setTranslation(..., true)`), zero `linvel` & `angvel`, wake up body, and update `asset.group` transform immediately. Do **not** short-circuit `splashResetCount` here — let the next `fixedUpdate` detect `y < -1.2m` naturally!

---

## 3. Caveats
1. **Concurrent M2/M3 Modules**: `src/core/{PhysicsWorld,Engine,AssetLoader}.ts` and `src/world/ChunkStreamer.ts` are currently being designed by `explorer_m2` and `explorer_m3` (their `handoff.md` files were not yet written during this read). Exact method signatures in `src/core/types.ts` (`IEngine`, `IPhysicsWorld`, `IAssetLoader`, `IChunkStreamer`, `IOceanAndCoast`) were used as the authoritative contract.
2. **Wheel Mesh Geometry Rotation**: `VehicleController` assumes `AssetLoader.createVehicle()` bakes the `Math.PI / 2` Z-rotation into wheel cylinder `BufferGeometry` (or wraps the rotated cylinder inside a pivot `Object3D`) so `asset.wheels[i].quaternion` represents steer (`Y`) × spin (`X`) cleanly. If `AssetLoader` sets `wheelMesh.rotation.z = Math.PI / 2` directly on `asset.wheels[i]`, overwriting `wheelMesh.quaternion` would undo the axle rotation! M4 implementers must verify `AssetLoader`'s wheel mesh construction once M2 lands.
3. **`Engine` Step Ordering**: `VehicleController.fixedUpdate` calls `controller.updateVehicle(dt, ...)`, which mutates chassis velocity directly; `PhysicsWorld.step(dt)` must run *after* registered systems' `fixedUpdate(dt)`. (If `Engine` steps physics before `fixedUpdate`, wheel forces lag by 1 tick; still functional, though stepping after `fixedUpdate` is cleaner.)

---

## 4. Conclusion
Milestone M4 is ready for implementation against `src/core/types.ts` with zero external dependencies and full compatibility with `@dimforge/rapier3d-compat` `0.21.0` and `Three.js` `0.187.0`. Key invariants enforced by this design:
1. Exact Rapier `0.21.0` compatibility (`setIndexForwardAxis` setter name, `RigidBodyDesc.setCanSleep(false)`, `setDensity(0)` + `setAdditionalMassProperties`, direct `updateVehicle` filter parameters, guarded `wheelGroundObject`, `-Z` engineForce/speed sign inversion).
2. Roll-safe `bus` (`CoM y = -1.35m`, `maxSuspensionForce >= 210kN`) and stable 3-wheel `rickshaw` (`[0, y, -0.96]` front + `±0.64` rear track + speed-scaled steering).
3. Hybrid `VehicleInstancer` (`9` main + `5` body-shadow draw calls for ~45 AI/Police vehicles, player `SpotLight`s strictly exclusive to `isPlayerControlled`).
4. Pooled `TrafficManager` (`44` slots, `>= 35` active across all 4 civilian archetypes, left-hand `(tz, -tx)` lane offsets, forward obstacle raycast braking + `VEHICLE_HORN`, `> 450m` recycling, unconditional `y < -1.2m` splash-reset across all vehicles, and OBB hijack distance).

---

## 5. Verification Method
Once M4 (`src/vehicles/*.ts`) is implemented alongside M2/M3:
1. **Static Typecheck & Build**:
   - `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit` with `"strict": true`) -> `0` errors.
   - `npm run build` -> clean bundle with zero warnings/errors.
2. **Runtime & E2E Checks (`npm test` / Playwright WebGL)**:
   - Verify `traffic.activeCount >= 35` and all 4 civilian archetypes (`taxi`, `bus`, `rickshaw`, `sedan`) present with `rickshaw.wheelCount === 3` and others `=== 4`.
   - Verify `wheelWorldPositions` change as vehicles drive, `placeObstacleAheadOfVehicle(id, 8)` triggers `isBraking === true` and reduces speed, and `moveVehicleToSea(id)` (`y = -2.0`) triggers `splashResetCount` increment + road reset (`y >= 0`) on the next physics tick.
   - Verify `renderer.info.render.calls < 150` under full active night traffic.
3. **Invalidation Conditions**:
   - Calling `controller.indexForwardAxis = 2` instead of `controller.setIndexForwardAxis = 2`, calling `body.setCanSleep(false)` on `RigidBody`, leaving `maxSuspensionForce` at Rapier default `6000` on `bus`, attaching `SpotLight`s to AI vehicles, or skipping player/idle vehicles in the `y < -1.2m` check will break compilation, bus physics, draw-call budget, or E2E tests.
