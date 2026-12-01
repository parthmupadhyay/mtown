# M5 Player, Camera & Crowds Blueprint Handoff Report

**Summary:** Verified `@dimforge/rapier3d-compat` `0.21.0` (`KinematicCharacterController`, `CharacterCollision`, `RigidBody`, `Collider`, `World`, `QueryFilterFlags`), `three` `0.187.0` (`InstancedMesh`, `PerspectiveCamera`), `public/map-chunks/pedestrian_paths.json`, `public/map-chunks/manifest.json`, `src/core/types.ts`, and `TEST_INFRA.md` to produce an implementation-ready blueprint for Milestone M5 (`src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts`). Verified exact Rapier `0.21.0` character-controller semantics (`computeColliderMovement`, `setNextKinematicTranslation`, `propagateModifiedBodyPositionsToColliders`, disabling `snapToGround` during upward jump impulse, non-sensor `PEDESTRIAN` colliders for `EXCLUDE_SENSORS` hitscan raycasts), zero-allocation 6-draw-call `InstancedMesh` crowd rendering (`80` pedestrians), and deterministic `aimCameraAt` / `KeyE` OBB hijack / safe exit specs.

---

## 1. Observation

### 1.1 Existing Contracts & Map Data
- **`src/core/types.ts`**:
  - Constants (lines 16–20): `FIXED_DT = 1 / 60`, `SEA_LEVEL_Y = -1.5`, `SPLASH_RESET_THRESHOLD_Y = -1.2`, `SEAWALL_HEIGHT_M = 1.1`.
  - Collision bitmasks (lines 56–73): `CollisionGroup.WORLD_GROUND = 1 << 0`, `WORLD_BUILDING = 1 << 1`, `WORLD_SEAWALL = 1 << 2`, `VEHICLE_CHASSIS = 1 << 3`, `PLAYER_BODY = 1 << 4`, `PEDESTRIAN = 1 << 5`, `PROJECTILE = 1 << 6`, `makeCollisionGroups(membership, filter)`.
  - M5 interfaces (lines 504–541): `IPlayerController`, `ICameraRig`, `ICrowdManager`.
  - Events (lines 229–246): `GUNSHOT_FIRED`, `EXPLOSION_TRIGGERED`, `VEHICLE_ENTERED`, `VEHICLE_EXITED`, `PEDESTRIAN_STRUCK`, `PLAYER_DAMAGED`.
  - Telemetry (lines 631–651): `MTownDebugState['player']` and `MTownDebugState['crowds']`.
- **`PROJECT.md` (lines 12, 18–20, 28–30, 141–142)**:
  - Local axes: `-Z` forward, `+X` right, `+Y` up.
  - `VEHICLE_CHASSIS` excludes pedestrian solid bounce; `PLAYER_BODY` disabled when `IN_VEHICLE`.
  - Crowds render via grouped `InstancedMesh` parts (`~4–6` draw calls), zero heap alloc in `update()`.
- **`public/map-chunks/manifest.json` (lines 19–24)**:
  - `spawnPoint`: `{ x: 52.13, y: 0, z: -249.21, yaw: 0.2842 }`.
- **`public/map-chunks/pedestrian_paths.json` (line 1) & `scripts/build-osm-chunks.ts` (lines 921–1022)**:
  - `promenades`: 1 continuous 35-vertex Marine Drive promenade polyline from `[-482.28, 1584.62]` (NCPA) through `[45.33, -196.94]` / `[20.85, -276.57]` (near spawn) to `[-655.5, -1254.76]` (Chowpatty).
  - `plazas`: 2 closed plaza polygons (`29` and `26` vertices).
  - `sidewalks`: `105+` filtered polylines (`>= 12m` length) spanning inland sidewalks and Marine Drive eastern sidewalk (`[60.03, -293.83]..[142.61, 285.76]`).
- **`tests/e2e/helpers/mtown-harness.ts` & `TEST_INFRA.md` (F9–F12)**:
  - `F9`: Grounded `ON_FOOT` spawn, `W/A/S/D` locomotion, `ShiftLeft+W` sprint > walk, `Space` jump (edge-triggered, holding `Space` must not cause infinite flight), `aimCameraAt(target)` points camera ray at target, curb autostep, normalized diagonal `W+D`.
  - `F10`: `KeyE` hijack (`<= 2.5m` OBB distance including `bus` and pursuing `police`), `KeyE` exit places player safely outside & above sea (`>= 0`).
  - `F11`: `activeCount >= 75`, `strollingCount + fleeingCount + ragdollCount === activeCount`, `GUNSHOT_FIRED` -> `FLEE`, `EXPLOSION_TRIGGERED` -> `FLEE`/`RAGDOLL`, vehicle impact -> `RAGDOLL`, promenade peds stay landward of sea, bounded finite coords.
  - `F12`: Right-Click toggles `isAiming`, `aimCameraAt(getNearestPedestrianPos())` aims directly at pedestrian target.

### 1.2 Verified `@dimforge/rapier3d-compat` `0.21.0` Declarations
Verified directly in `node_modules/@dimforge/rapier3d-compat/dist/`:
- **`pipeline/world.d.ts:89, 181, 187`**:
  - `createCharacterController(offset: number): KinematicCharacterController`
  - `removeCharacterController(controller: KinematicCharacterController): void`
  - `propagateModifiedBodyPositionsToColliders(): void` — updates collider spatial poses immediately after `setTranslation` without waiting for `World.step()`.
- **`control/character_controller.d.ts:8–191` & `rapier_wasm3d.d.ts:747–778`**:
  - `setUp(vector: Vector): void` (`line 50`)
  - `setSlideEnabled(enabled: boolean): void` (`line 91`)
  - `setApplyImpulsesToDynamicBodies(enabled: boolean): void` (`line 52`), `setCharacterMass(mass: number | null): void` (`line 67`)
  - `enableAutostep(maxHeight: number, minWidth: number, includeDynamicBodies: boolean): void` (`line 115`)
  - `enableSnapToGround(distance: number): void` / `disableSnapToGround(): void` (`lines 149, 153`)
  - `setMaxSlopeClimbAngle(angle: number): void` (`line 129`), `setMinSlopeSlideAngle(angle: number): void` (`line 139`)
  - `computeColliderMovement(collider: Collider, desiredTranslationDelta: Vector, filterFlags?: QueryFilterFlags, filterGroups?: InteractionGroups, filterPredicate?: (collider: Collider) => boolean): void` (`line 169`)
  - `computedMovement(target?: Vector): Vector` (`line 173` — accepts pre-allocated `target`!)
  - `computedGrounded(): boolean` (`line 177`)
  - `numComputedCollisions(): number` (`line 182`)
  - `computedCollision(i: number, out?: CharacterCollision): CharacterCollision | null` (`line 190` — accepts pre-allocated `CharacterCollision` out-object!)
  - `free(): void` (`line 42`, also freed by `world.removeCharacterController`).
- **`dynamics/rigid_body.d.ts:230, 280, 422` & `geometry/collider.d.ts:193, 707`**:
  - `RigidBodyDesc.kinematicPositionBased()`, `body.setNextKinematicTranslation(t)` (`line 280`), `body.setTranslation(tra, wakeUp)` (`line 230`), `body.setEnabled(enabled)` (`line 422`).
  - `ColliderDesc.capsule(halfHeight, radius)` (`collider.d.ts:707`), `collider.setEnabled(enabled)` (`line 193`).
- **`pipeline/query_pipeline.d.ts:4–38` & M2 `PhysicsWorld.castRay`**:
  - M2 `PhysicsWorld.castRay` passes `RAPIER.QueryFilterFlags.EXCLUDE_SENSORS`. Therefore pedestrian hitboxes **must have `isSensor = false`** (with `CollisionGroup.PEDESTRIAN` excluding `VEHICLE_CHASSIS` & `PLAYER_BODY` so they never cause solid car/player bounces).

---

## 2. Logic Chain & Implementation Blueprint

### 2.1 `src/entities/CameraRig.ts` (`ICameraRig`)
- **Constructor**: `(engine: IEngine, player: IPlayerController, initialYaw = 0.2842)` (seeded from `manifest.spawnPoint.yaw`).
- **Orientation Convention**:
  - `yaw = 0, pitch = 0` looks along `-Z` (`forward = (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))`).
  - `rightXZ = (cos(yaw), 0, -sin(yaw))` (`+X` at `yaw = 0`).
  - Mouse look (`input.consumeLookDelta(scratchLook)`): `yaw -= dx * LOOK_SENS`, `pitch = clamp(pitch - dy * LOOK_SENS, -0.55, 1.05)`.
- **Mode Framing**:
  - `ON_FOOT` (hip): `pivot = playerFeet + (0, 1.45, 0)`, `distance = clamp(footDist - scroll * 0.4, 3.2, 7.5)` (default `4.8m`), `rightOffset = 0`, `targetFov = 60`.
  - `AIMING` (`mode === 'ON_FOOT' && player.isAiming`): `pivot = playerFeet + (0, 1.52, 0) + rightXZ * 0.65` (**`+0.65m` over-the-shoulder right offset**), `distance = 2.35m`, `targetFov = 46`.
  - `IN_VEHICLE`:
    - Read `vehicle = player.getCurrentVehicle()`, `halfExt = vehicle.getHalfExtents()`, `length = halfExt[2] * 2`, `height = halfExt[1] * 2`.
    - `distance = Math.max(5.5, length * 1.45 + 1.8)` (`~5.6m` rickshaw, `~7.7m` taxi/sedan, `~15.6m` BEST bus).
    - `pivot = vehPos + (0, Math.max(1.25, height * 0.72), 0)`.
    - **Velocity-aligned chase yaw**: compute vehicle velocity or `-Z` forward vector in XZ. When `|speedMs| > 1.5`, smoothly align `chaseYaw` toward `Math.atan2(-velX, -velZ)` (when moving forward) or vehicle `-Z` forward (when reversing, avoiding 180° flip). If user drags mouse, hold manual orbit offset for `1.2s` (`manualOrbitTimer`) before blending back to velocity alignment. `targetFov = 60 + clamp(speedKmh / 140, 0, 1) * 10`.
- **Occlusion Raycast (`physics.castRay`)**:
  - `OCCLUSION_GROUPS = makeCollisionGroups(0xffff, CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL | CollisionGroup.WORLD_GROUND)` (ignores `VEHICLE_CHASSIS`, `PLAYER_BODY`, `PEDESTRIAN`, `PROJECTILE`).
  - Cast from `smoothedPivot` along `normalize(desiredCamPos - smoothedPivot)` up to `desiredDist`; if hit, clamp distance to `Math.max(0.6, hit.timeOfImpact - 0.30)`.
- **Trauma Shake (`addTrauma(amount)`)**:
  - `this.trauma = Math.min(1.0, this.trauma + Math.max(0, amount))`, decayed at `1.6 * dt`.
  - Quadratic `shake = trauma * trauma`; apply multi-sine positional jitter (`<= 0.35m`) and pitch/roll jitter (`<= 0.025 rad`) using pre-allocated scratch vectors/quaternions.
- **Deterministic E2E Hook `aimCameraAt(target: Vec3Tuple)`**:
  1. Compute current mode's base pivot (without right offset) and `rightOffset` (`player.isAiming ? 0.65 : 0`) + `distance`.
  2. Solve `yaw` & `pitch` iteratively (2 passes) so the **actual camera eye** (`pivot + right(yaw) * rightOffset - forward(yaw, pitch) * distance`) points directly at `target` (`dx = target[0] - eye.x, dy = target[1] - eye.y, dz = target[2] - eye.z`, `yaw = Math.atan2(-dx, -dz)`, `pitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.15, 1.15)`).
  3. Zero `trauma`, zero `manualOrbitOffset`, snap `smoothedPivot` & `camera.position` & `camera.quaternion` **synchronously** inside `aimCameraAt`, and call `camera.updateMatrixWorld(true)` so `getAimRay` immediately targets `target` on the same tick!
- **`getAimRay(outOrigin, outDir)`**:
  - `outOrigin.copy(this.camera.position);`
  - `this.camera.getWorldDirection(outDir);` (zero allocation).

---

### 2.2 `src/entities/PlayerController.ts` (`IPlayerController`)
- **Physics & Capsule**:
  - `CAPSULE_HALF_HEIGHT = 0.55`, `CAPSULE_RADIUS = 0.35`, `CAPSULE_CENTER_OFFSET_Y = 0.90` (total height `1.80m`; `feetY = bodyY - 0.90`).
  - `RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y + 0.95, spawn.z)`.
  - `ColliderDesc.capsule(0.55, 0.35).setCollisionGroups(makeCollisionGroups(CollisionGroup.PLAYER_BODY, CollisionGroup.WORLD_GROUND | CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL | CollisionGroup.VEHICLE_CHASSIS | CollisionGroup.PROJECTILE))`.
  - `charController = physics.world.createCharacterController(0.02)`:
    - `setUp({ x: 0, y: 1, z: 0 })`
    - `enableAutostep(0.45, 0.25, true)` (curb autostep `0.45m`)
    - `enableSnapToGround(0.35)`
    - `setMaxSlopeClimbAngle((50 * Math.PI) / 180)`
    - `setMinSlopeSlideAngle((35 * Math.PI) / 180)`
    - `setSlideEnabled(true)`
    - `setApplyImpulsesToDynamicBodies(true)`
    - `setCharacterMass(75)`
- **Visual Character**:
  - `assetLoader.createCharacter(0x2563eb)` mounted in `scene`.
  - Hidden when `IN_VEHICLE` (`character.group.visible = false`); positioned at interpolated `(feetX, feetY, feetZ)` when `ON_FOOT`.
  - Updates `character.mixer.update(dt)` if rigged `.glb`, or procedural limb swing if `isProceduralFallback`.
- **On-Foot `fixedUpdate(dt)`**:
  - **Movement**: `WALK_SPEED = 5.2`, `SPRINT_SPEED = 9.4` (`ShiftLeft`/`ShiftRight` when not aiming), `AIM_SPEED = 3.4`. Project `WASD`/Arrows along camera `yaw` (`forwardXZ`, `rightXZ`), normalize horizontal wish vector when `lenSq > 1e-6`.
  - **Jumping (No Infinite Flight)**:
    - Edge-trigger `input.wasKeyPressed('Space')` when `grounded || coyoteTimer > 0`.
    - Set `verticalVel = 6.2`, `grounded = false`, `jumpGraceTicks = 2`, **`charController.disableSnapToGround()`** while `verticalVel > 0`!
    - Once `verticalVel <= 0`, re-enable `charController.enableSnapToGround(0.35)`.
  - **Compute & Apply**:
    - `PLAYER_MOVE_FILTER = makeCollisionGroups(CollisionGroup.PLAYER_BODY, CollisionGroup.WORLD_GROUND | CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL | CollisionGroup.VEHICLE_CHASSIS)`.
    - `charController.computeColliderMovement(collider, desiredDelta, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_MOVE_FILTER)`.
    - `const moved = charController.computedMovement(this.scratchMovement)`.
    - `grounded = jumpGraceTicks > 0 ? false : charController.computedGrounded()`.
    - `body.setNextKinematicTranslation({ x: pos.x + moved.x, y: pos.y + moved.y, z: pos.z + moved.z })`.
  - **On-Foot Sea Rescue**: if `feetY < SPLASH_RESET_THRESHOLD_Y`, rescue via `teleportNear` to `chunkStreamer.findNearestRoadNode(pos.x, pos.z)` (or seawall landward point).
- **Aiming & Weapon Slot**:
  - `if (mode === 'ON_FOOT' && input.wasMousePressed(2)) this.isAiming = !this.isAiming;` (matches `TEST_INFRA.md` F12 Right-Click toggle; cleared to `false` on vehicle entry).
  - Sync `Digit1..Digit4` if not yet overridden by `WeaponSystem`.
- **Seamless `KeyE` Hijacking (`ON_FOOT -> IN_VEHICLE`) & Safe Exit (`IN_VEHICLE -> ON_FOOT`)**:
  - Edge-trigger `input.wasKeyPressed('KeyE')` in `fixedUpdate` (with `0.15s` cooldown).
  - **Enter**:
    - Query `trafficManager.findNearestHijackableVehicle(feetPos, 2.5)` (OBB distance `<= 2.5m` so buses/rickshaws/sedans/taxis/police work accurately).
    - If found and `!vehicle.isExploded`:
      - Compute driver-side ejection point (`vehPos + vehLeft * (halfExt[0] + 0.9)`), spawn fleeing ped via `crowdManager?.spawnFleeingPedestrian(ejectPos, feetPos)`.
      - `vehicle.setPlayerControlled(true)`.
      - `mode = 'IN_VEHICLE'`, `currentVehicle = vehicle`, `isAiming = false`, `character.group.visible = false`.
      - **Disable player collider & body**: `collider.setEnabled(false); body.setEnabled(false);`.
      - Emit `eventBus.emit('VEHICLE_ENTERED', { vehicleId: vehicle.id, archetype: vehicle.archetype })` (M6 `WantedSystem` listens to `VEHICLE_ENTERED` to add `WANTED_LEVEL` heat).
  - **Driving (`mode === 'IN_VEHICLE'`)**:
    - Forward `WASD` / Arrows / `Space` to `currentVehicle.setControls(throttle, brake, steer, handbrake)`:
      - `KeyW`: `throttle = 1, brake = 0`.
      - `KeyS`: if `speedMs > 1.5` -> `throttle = 0, brake = 1`; else `throttle = -0.75, brake = 0`.
      - `KeyA` -> `steer = +1`, `KeyD` -> `steer = -1`.
      - `Space` -> `handbrake = true`.
  - **Safe Exit (`IN_VEHICLE -> ON_FOOT`)**:
    - Test candidate door offsets in order: Left `(-hx - 0.95, 0, 0)`, Right `(+hx + 0.95, 0, 0)`, Rear `(0, 0, +hz + 1.1)`, Front `(0, 0, -hz - 1.1)` transformed by `vehQuat`.
    - For each candidate:
      1. Horizontal clearance raycast from `(vehPos.x, vehPos.y + 0.6, vehPos.z)` to `(cand.x, vehPos.y + 0.6, cand.z)` excluding `vehicle.getChassisCollider()` against `WORLD_BUILDING | WORLD_SEAWALL | VEHICLE_CHASSIS`.
      2. Ground raycast downward from `(cand.x, vehPos.y + 1.5, cand.z)` (`maxToi = 4.0`) against `WORLD_GROUND | WORLD_SEAWALL` + `!oceanAndCoast.isOverSea(cand.x, cand.z)` + `hitY >= SPLASH_RESET_THRESHOLD_Y`.
    - Fallback: vehicle roof `(vehPos.x, vehPos.y + hy + 0.6, vehPos.z)` (or nearest road node if vehicle is in sea).
    - Re-enable `body.setEnabled(true); collider.setEnabled(true);`, call `teleportNear(exitPos)`, `vehicle.setControls(0, 0.5, 0, true)`, `vehicle.setPlayerControlled(false)`, `currentVehicle = null`, `mode = 'ON_FOOT'`, `character.group.visible = true`, and emit `VEHICLE_EXITED`.
- **`teleportNear(position)`**:
  - If `mode === 'IN_VEHICLE'`, exit vehicle cleanly first.
  - Enable body/collider, set `body.setTranslation({ x: position.x, y: position.y + 0.98, z: position.z }, true)` and `setNextKinematicTranslation(...)`, call **`physics.world.propagateModifiedBodyPositionsToColliders()`**, zero `verticalVel`/`velocity`, sync `character.group.position`.

---

### 2.3 `src/entities/RagdollSystem.ts`
Encapsulates a pre-allocated pool of **32 Rapier dynamic rigid bodies** for realistic tumbling ragdoll knockback (plus lightweight bounded analytical fallback if > 32 simultaneous ragdolls ever occur):
- **Pooled Body Setup (`init()`)**:
  - Create `32` `RigidBodyDesc.dynamic().setTranslation(0, -100, 0).setEnabled(false).setLinearDamping(0.8).setAngularDamping(1.1)` + `ColliderDesc.capsule(0.45, 0.28).setRestitution(0.15).setFriction(0.7).setCollisionGroups(makeCollisionGroups(CollisionGroup.PEDESTRIAN, CollisionGroup.WORLD_GROUND | CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_SEAWALL | CollisionGroup.PROJECTILE))`.
  - Expose `getColliderHandle(slotIdx)` so `CrowdManager` can map ragdoll colliders back to `pedId` for follow-up bullet impacts.
- **`activate(pedId, pos, impulseVelocity, angularSpin)`**:
  - Claims free slot (or recycles oldest settled slot).
  - Clamps `impulseVelocity` magnitude `<= 28 m/s` (prevents extreme physics `NaN` or orbital launches).
  - Enables dynamic body at `(pos.x, pos.y + 0.9, pos.z)`, sets `linvel` & `angvel`, calls `wakeUp()`.
- **`stepAndRead(slotIdx, outPos, outQuat)`**:
  - Reads `body.translation(scratchVec)` and `body.rotation(scratchQuat)`, guards with `Number.isFinite(...)` + height clamp `[-10, 80]`.
- **`release(slotIdx)`**:
  - Zeroes velocities, sets `body.setEnabled(false)`, returns slot to free list.

---

### 2.4 `src/entities/CrowdManager.ts` (`ICrowdManager`)
- **Population & Zero-Alloc Data Layout**:
  - `TARGET_ACTIVE = 80` (`>= 75` invariant at all times).
  - Pre-allocated array of `80` `PedestrianSlot` structs (no dynamic object creation in `fixedUpdate`/`update`).
  - Each `PedestrianSlot` holds: `{ id, state: PedestrianState, x, y, z, yaw, speed, phase, pathType, pathIdx, segIdx, segT, dir, latOffset, fleeTimer, ragdollTimer, ragdollSlot, hitCooldown, standingBody, standingCollider, shirtColor, pantsColor, skinColor }`.
  - Pre-allocated `colliderHandleMap = new Map<number, number>()` mapping `standingCollider.handle -> pedIdx` (and ragdoll collider handles dynamically when active).
- **Grouped `InstancedMesh` Rendering (`<= 6` Draw Calls Total!)**:
  - 6 `InstancedMesh` objects (`maxCount = 80`, `MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 })`, `frustumCulled = false`, `instanceMatrix.setUsage(THREE.DynamicDrawUsage)`):
    1. `headMesh` (`BoxGeometry(0.24, 0.24, 0.24)`, `castShadow = false`)
    2. `torsoMesh` (`BoxGeometry(0.38, 0.54, 0.22)`, `castShadow = true`)
    3. `leftArmMesh` (`BoxGeometry(0.11, 0.46, 0.11)` translated `(0, -0.20, 0)` in geometry so shoulder is pivot, `castShadow = false`)
    4. `rightArmMesh` (`BoxGeometry(0.11, 0.46, 0.11)` translated `(0, -0.20, 0)`, `castShadow = false`)
    5. `leftLegMesh` (`BoxGeometry(0.14, 0.56, 0.14)` translated `(0, -0.28, 0)` in geometry so hip is pivot, `castShadow = false`)
    6. `rightLegMesh` (`BoxGeometry(0.14, 0.56, 0.14)` translated `(0, -0.28, 0)`, `castShadow = false`)
  - Initialize `setColorAt(i, ...)` for all 80 instances on `init()` (diverse skin tones + Mumbai casual shirts + dark/denim trousers) and set `instanceColor.needsUpdate = true`.
  - Zero-alloc `update(dt)`:
    - Advance `slot.phase += dt * animRate` (`STROLL`: `6.5`, `FLEE`: `13.0`).
    - Write all 6 part matrices via pre-allocated `scratchPos`, `scratchQuat`, `scratchScale`, `scratchMat`, `scratchPartQuat`:
      - In `STROLL`/`FLEE`: upright at `(slot.x, slot.y, slot.z)` oriented by `slot.yaw`, swinging legs `±0.55 * sin(phase)` and opposite arms around `X`.
      - In `RAGDOLL`: read `ragdollSystem` body pose `(pos, quat)` directly onto torso/head and splayed limbs!
    - Set `mesh.count = this.activeCount` (`80`) and `mesh.instanceMatrix.needsUpdate = true`.
- **Path Network & Spawn (`init()`)**:
  - Load `pedestrian_paths.json` from `chunkStreamer.getPedestrianPaths()`.
  - Precompute segment cumulative lengths and unit tangents/normals for `promenades`, `plazas`, and `sidewalks`.
  - Spawn `80` peds: `~40` along `promenades`/`plazas` (`[18m, 340m]` from `spawnPoint`), `~40` along `sidewalks` (`[18m, 340m]` from `spawnPoint`), verifying `!oceanAndCoast.isOverSea(x, z)`.
- **FSM (`STROLL` / `FLEE` / `RAGDOLL`) & Event Subscriptions**:
  - **`STROLL`**: Advance along assigned polyline at `1.2–1.7 m/s`, reversing at endpoints (or looping on `plazas`). Keep standing kinematic collider (`ColliderDesc.capsule(0.50, 0.28)`, `isSensor: false`, `CollisionGroup.PEDESTRIAN` colliding with `WORLD_GROUND | WORLD_BUILDING | WORLD_SEAWALL | PROJECTILE`) synced via `setNextKinematicTranslation`!
  - **`FLEE`** (`GUNSHOT_FIRED` `< 35m`, `EXPLOSION_TRIGGERED` `< 65m`, or nearby vehicle strike `< 18m`):
    - Set `state = 'FLEE'`, `fleeTimer = 7.0`, store flee away-direction `(fx, fz)`.
    - Move at `5.4–6.8 m/s`. **Sea-avoidance guard**: before committing `(nx, nz)`, check `oceanAndCoast.isOverSea(nx, nz)` — if true, deflect direction inland (`+X` / tangent along seawall) so fleeing peds never run into the Arabian Sea!
    - When `fleeTimer <= 0`, return to `STROLL` on nearest path node.
  - **`RAGDOLL`** (fast vehicle impact `speedMs >= 2.2`, blast `< 12m`, or `applyBulletImpact`):
    - Disable standing collider, activate `RagdollSystem` dynamic body with impulse, set `state = 'RAGDOLL'`, `ragdollTimer = 3.5s`.
    - When `ragdollTimer <= 0` or `ragdollPos.y < SPLASH_RESET_THRESHOLD_Y`: release ragdoll slot, respawn at a distant promenade/sidewalk node (`[70m, 280m]` from player, `!isOverSea`) in `STROLL` state, re-enable standing collider (`propagateModifiedBodyPositionsToColliders` when needed), keeping `activeCount === 80 >= 75`!
  - **Distance Recycling**: Strolling/fleeing peds `> 380m` from player smoothly relocate to `[70m, 280m]` promenade/sidewalk nodes around the player.
  - **Hijack Driver Ejection Helper (`spawnFleeingPedestrian(pos, threatPos)`)**:
    - Recycles the farthest non-ragdolled pedestrian slot (`> 80m` from player, or farthest overall) to `(pos.x, Math.max(0, pos.y), pos.z)` in `FLEE` state running away from `threatPos` — preserves `activeCount === 80` and zero extra draw calls/allocations!
- **`getNearestPedestrianPos(from?: THREE.Vector3)`**:
  - Defaults `from` to `playerController.getPosition(scratchPlayerPos)` if omitted.
  - Returns `[slot.x, slot.y + 0.9, slot.z]` (chest/collider center height so `aimCameraAt(getNearestPedestrianPos())` hits reliably).
- **`getDebugState()`**:
  - Loops once over `80` slots, counts `strollingCount`, `fleeingCount`, `ragdollCount` (asserting `sum === activeCount`), mutates pre-allocated return object (zero allocation).

---

## 3. Caveats
1. **Concurrent M2/M3/M4 Modules**: `src/core/{InputManager,PhysicsWorld,Engine,AssetLoader}.ts`, `src/world/*`, and `src/vehicles/*` are not yet in `src/` (only `src/core/types.ts` and `src/main.ts` exist). M5 relies strictly on `src/core/types.ts` interfaces plus the documented M4 `TrafficManager` hook for `extraVehicles` (so pursuing Police Jeeps are included in `findNearestHijackableVehicle`).
2. **InputManager `wasKeyPressed` Phase Sync**: M5 `PlayerController.fixedUpdate` uses `input.wasKeyPressed('Space')` and `input.wasKeyPressed('KeyE')`, and `wasMousePressed(2)`. M2's `InputManager` dual-phase edge sets (`fixed` vs `render`) prevent multi-substep double-toggles or dropped high-FPS presses.
3. **Pedestrian Collider Sensor Flag**: M2's `PhysicsWorld.castRay` sets `QueryFilterFlags.EXCLUDE_SENSORS`. Pedestrian hitboxes MUST have `isSensor = false` and use `CollisionGroup.PEDESTRIAN` (excluding `VEHICLE_CHASSIS` and `PLAYER_BODY` in their collision masks) so bullets hit pedestrians while cars/player never suffer solid bounces.
4. **No `run_command` Executed**: Per mission constraints, all APIs were verified directly in `node_modules/` `.d.ts` files and `src/`/`public/`/`tests/` files; compilation and E2E tests must be run post-implementation.

---

## 4. Conclusion
Milestone M5 (`src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts`) is fully specified against Rapier `0.21.0`, Three.js `0.187.0`, and `src/core/types.ts`. Following Section 2 ensures:
1. Accurate `KinematicCharacterController` curb autostep (`0.45m`), jump without `snapToGround` clamping or infinite flight, and `setNextKinematicTranslation` + `propagateModifiedBodyPositionsToColliders()` synchronization.
2. Smooth `ON_FOOT` / `+0.65m` OTS `AIMING` / length-scaled `IN_VEHICLE` camera with occlusion raycast, trauma shake, and exact 2-pass `aimCameraAt(target)` eye convergence.
3. Seamless `KeyE` OBB vehicle hijacking (`<= 2.5m`), fleeing driver ejection, player collider disabling while driving, and clearance-raycasted safe exit.
4. `80` instanced pedestrians (`<= 6` draw calls, zero `update()` heap allocations) navigating `pedestrian_paths.json`, reacting to `GUNSHOT_FIRED` (`<35m`), `EXPLOSION_TRIGGERED` (`<65m` flee / `<12m` ragdoll), and fast vehicle impacts, with clean distant promenade respawns.

---

## 5. Verification Method
After implementing M5 (alongside M2–M4):
1. **Static Typecheck & Production Build**:
   - Run `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit` with `"strict": true`, `"verbatimModuleSyntax": true`) -> `0` errors.
   - Run `npm run build` -> clean bundle with `0` errors.
2. **E2E Verification (`npm test` / Playwright WebGL)**:
   - Run `npx playwright test tests/e2e/tier1-features.spec.ts tests/e2e/tier2-boundaries.spec.ts` covering **F9** (walk, `Shift` sprint faster than walk, `Space` jump no infinite flight, curb autostep, `aimCameraAt`), **F10** (`KeyE` hijack including `bus` and `police`, drive, safe `KeyE` exit above sea), and **F11** (`crowds.activeCount >= 75`, `strolling + fleeing + ragdoll === activeCount`, `FLEE` on gunfire/explosion, `RAGDOLL` on vehicle/blast impact, zero `NaN`).
   - Verify `renderer.info.render.calls < 150` under full active night traffic + 80 pedestrians.
3. **Invalidation Conditions**:
   - Leaving `snapToGround` enabled during upward jump velocity, marking pedestrian colliders `isSensor = true` (breaks `EXCLUDE_SENSORS` hitscan), failing to call `propagateModifiedBodyPositionsToColliders()` in `teleportNear`, omitting `VEHICLE_CHASSIS` exclusion on `PEDESTRIAN` colliders, or allocating `Vector3`/`Matrix4`/`Quaternion` inside `CrowdManager.update()`/`fixedUpdate()` invalidates this blueprint.
