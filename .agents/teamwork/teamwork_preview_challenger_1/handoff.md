# Adversarial Verification Handoff — M1–M4 Math, Physics, Coordinate Signs & Map Data

**Verdict**: **APPROVE**

---

## 1. Observation

All files in `src/core/*`, `src/world/*`, `src/vehicles/*`, `public/map-chunks/*`, `ORIGINAL_REQUEST.md`, `PROJECT.md`, and relevant cross-module consumers (`src/entities/*`, `src/combat/*`, `src/game/GameApp.ts`, `scripts/build-osm-chunks.ts`, `node_modules/@dimforge/rapier3d-compat/dist/control/ray_cast_vehicle_controller.d.ts`) were directly inspected using file tools (`run_command` was strictly NOT called per constraint).

### Focus 1: Coordinate & Quaternion Signs
- `src/core/types.ts:29-33`: `projectLatLon` maps `+X` East, `-Z` North (`z = -(lat - LAT0) * DEG_TO_RAD * EARTH_RADIUS_M`), `+Y` Up.
- `node_modules/@dimforge/rapier3d-compat/dist/control/ray_cast_vehicle_controller.d.ts:52`: Rapier's `DynamicRayCastVehicleController` exposes `set setIndexForwardAxis(axis: number);` as a JS setter property.
- `src/vehicles/VehicleController.ts:237-248`: Sets `indexUpAxis = 1` (`+Y`), `setIndexForwardAxis = 2` (`+Z` axis index), `directionCs = (0, -1, 0)`, `axleCs = (1, 0, 0)`.
- `src/vehicles/VehicleController.ts:354, 420, 573`: Negates Rapier's `+Z` forward velocity/force (`speedMs = -this.controller.currentVehicleSpeed()`, `engineForce = -effectiveThrottle * this.definition.maxEngineForce`) so `+throttle` drives along local `-Z`.
- `src/vehicles/VehicleController.ts:486-504`: Wheel transforms compute `qSteer = setFromAxisAngle(UP_Y, steer)`, `qSpin = setFromAxisAngle(RIGHT_X, rot)`, `qLocal = qSteer * qSpin`, `qWorld = qChassis * qLocal`.
- `src/core/AssetLoader.ts:636-638` and `src/vehicles/VehicleInstancer.ts:292-293, 424-442`: Both bake `geom.rotateZ(Math.PI / 2)` so cylinder wheel axis is `+X`. `VehicleInstancer` reads `v.getWheelWorldPositionAt(wi)` and `v.getWheelWorldQuaternionAt(wi)` directly and scales unit `(r=0.5, h=1)` cylinder by `(def.wheelWidth, def.wheelRadius * 2, def.wheelRadius * 2)`.
- `src/vehicles/VehicleInstancer.ts:388-393` & `src/vehicles/VehicleController.ts:301-306`: When `isPlayerControlled || !isProceduralFallback`, `asset.group.visible = true` and `VehicleInstancer` skips instancing; otherwise `asset.group.visible = false` and `VehicleInstancer` draws body, wheels, headlight lenses, headlight beam cones (`VehicleInstancer.ts:325-327, 482-505` using `yaw = Math.atan2(-fx, -fz)`), and police lightbar pods (`VehicleInstancer.ts:508-540`).
- `src/vehicles/TrafficManager.ts:288, 297-324`: Left-hand traffic normal is `nx: tz, nz: -tx` with positive `getEdgeLaneOffset` for two-way edges (`1.6..2.2m`), shifting vehicles to the left of travel direction. Yaw uses `Math.atan2(-meta.tx, -meta.tz)` (`TrafficManager.ts:398, 416, 741, 931`). Steering uses `angleDiff = Math.atan2(fz * tx - fx * tz, fx * tx + fz * tz)` (`TrafficManager.ts:592`).

### Focus 2: Collision Bitmasks & Raycasts
- `src/core/types.ts:71-73`: `makeCollisionGroups(membership, filter)` packs `((membership & 0xffff) << 16) | (filter & 0xffff) >>> 0`.
- `src/core/PhysicsWorld.ts:5-8`: `normalizeRayFilterGroups(filterGroups)` returns `((0xffff << 16) | (u & 0xffff)) >>> 0` when `(u >>> 16) === 0`, otherwise preserves `u`.
- `src/core/types.ts:56-69`: `WHEEL_RAYCAST_FILTER = WORLD_GROUND | WORLD_SEAWALL | WORLD_BUILDING` (`0x0007`).
- `src/vehicles/VehicleController.ts:29-42, 232-235`:
  - `VEHICLE_CHASSIS_COLLISION_GROUPS`: membership `VEHICLE_CHASSIS` (`1<<3`), filter `WORLD_GROUND | WORLD_BUILDING | WORLD_SEAWALL | VEHICLE_CHASSIS | PLAYER_BODY | PROJECTILE` (`0x004f`).
  - `WHEEL_RAYCAST_FILTER_GROUPS`: `makeCollisionGroups(0xffff, WHEEL_RAYCAST_FILTER)` (`0xffff_0007`), plus `wheelFilterPredicate` excluding `selfColliderHandle`.
- `src/world/ChunkStreamer.ts:27-31, 1081-1084, 1120-1124` & `src/world/OceanAndCoast.ts:111-115, 666, 867`: `WORLD_GROUND`, `WORLD_BUILDING`, `WORLD_SEAWALL` all use `WORLD_STATIC_FILTER = VEHICLE_CHASSIS | PLAYER_BODY | PEDESTRIAN | PROJECTILE` (`0x0078`).
- `src/vehicles/TrafficManager.ts:32-42`:
  - `OBSTACLE_RAY_GROUPS = makeCollisionGroups(0xffff, WHEEL_RAYCAST_FILTER | VEHICLE_CHASSIS | PLAYER_BODY)` (`0xffff_001f`).
  - `TEST_OBSTACLE_GROUPS = makeCollisionGroups(CollisionGroup.WORLD_BUILDING, 0xffff)` (`0x0002_ffff`).
  - `TrafficManager.ts:613-620` passes `v.getChassisCollider()` as `excludeCollider`.
- `src/vehicles/VehicleDefinitions.ts:150-234`: `makeConnY(height) = -(height * 0.42) + 0.14`, `bodyColliderHalfH = height * 0.42`.
  - `bus`: `height = 4.10`, `bodyColliderHalfH = 1.722`, `connY = -1.582`, `wheelRadius = 0.52`, `suspensionRestLength = 0.40`, `maxSuspensionTravel = 0.34`, `stiffness = 44`, `mass = 7500`, `maxSuspensionForce = 210000`.
  - `rickshaw`: `height = 1.75`, `bodyColliderHalfH = 0.735`, `connY = -0.595`, `wheelRadius = 0.26`, `suspensionRestLength = 0.28`, `maxSuspensionTravel = 0.238`, `stiffness = 42`, `mass = 480`, `maxSuspensionForce = 25000`.

### Focus 3: Sea & Land Collider Integrity
- `src/world/OceanAndCoast.ts:301-357`: `isOverSea(x, z)` projects `(x, z)` onto the nearest seawall segment (extrapolating at `i === 0` and `i === n - 2`), interpolates landward normal `(nx, nz)`, and returns `signedLandDist < -0.25`.
- `src/world/OceanAndCoast.ts:747-871`: `createChowpattyBeachMeshAndCollider` builds a sloped quad strip along `isChowpatty` seawall points using profile `[1.5, 0.05] -> [1.0, 0.25] -> [0.0, 0.15] -> [-14.0, -0.65] -> [-28.0, -1.8]`, with outward normal `(b0 - a0) x (a1 - a0)` and `WORLD_GROUND` trimesh collider.
- `public/map-chunks/chunk_-5_-7.json:1`, `chunk_-1_4.json:1`, `chunk_0_0.json:1`, `chunk_1_0.json:1`:
  - `chunk_-5_-7.json` (`x in [-1250, -1000], z in [-1750, -1500]`): `landPolygons` covers only the northern land portion north of Chowpatty (`z = -1500..-1598.93`), leaving the Arabian Sea open.
  - `chunk_-1_4.json` (`x in [-250, 0], z in [1000, 1250]`): `landPolygons` clips cleanly along the Marine Drive seawall (`x = -74.76..-218.19`), leaving the sea west of the seawall open.
  - `chunk_1_0.json`: full `250m x 250m` square (`[250,0]..[500,250]`), handled by `ChunkStreamer.ts:1088-1098` cuboid `y in [-0.5, 0.0]`.
  - Clipped chunks (`ChunkStreamer.ts:1132-1233`) triangulate `landPolygons` into a watertight `y = 0.0` to `-0.5` trimesh slab with outward `+Y` top, `-Y` bottom, and boundary skirts.
- `src/vehicles/TrafficManager.ts:977-1011, 722-764` & `src/vehicles/VehicleController.ts:629-655`:
  - `moveVehicleToSea` scans west `[80, 160, 260, 400, 600, 900]` (with fallback over sea) and calls `v.setWorldPose(seaX, -2.0, seaZ, 0)` (`-2.0 < -1.2` = `SPLASH_RESET_THRESHOLD_Y`).
  - `enforceSeaSplashReset()` runs every `fixedUpdate` across `this.allVehicles`, detects `y < -1.2`, finds nearest `RoadNode`, computes `yaw` from its first outgoing edge, and calls `v.resetToRoad(node, yaw)` which sets `y = getRestSpawnHeight() >= 0.65` (`1.135m..2.502m`, i.e., `y >= 0`).

### Focus 4: Remediation Check
- `src/vehicles/TrafficManager.ts:602-608`: Raycast origin height is `rayY = Math.max(0.55, this.scratchPos.y - halfH + 0.8)` with `dir = (fx, -0.02, fz).normalize()`.
- `src/vehicles/VehicleController.ts:95-102, 657-662, 734-775, 805-816`: `applyCharredDirectTint()` saves `originalBodyMaterials`, clones `origMat` (single or array) into `clonedCharredMaterials`, sets `0x262626` on the clones only, and assigns them; `restoreDirectBodyTint()` restores `originalBodyMaterials` on `repair()` and `dispose()`, and `dispose()` disposes only the clones.

---

## 2. Logic Chain

1. **Coordinate & Quaternion Consistency**:
   - Because world `+X` is East and `-Z` is North (`types.ts:29-32`), rotating `(0, 0, -1)` by `yaw` around `+Y` yields `(-sin(yaw), 0, -cos(yaw))`. Setting `yaw = atan2(-tx, -tz)` aligns local `-Z` with `(tx, tz)`.
   - Left-hand traffic in `(-Z forward, +X right)` requires offsetting perpendicular to `(tx, tz)` toward left (`-(forward x up) = (tz, 0, -tx)`), matching `TrafficManager.ts:288`.
   - In `TrafficManager.ts:592`, `atan2(fz * tx - fx * tz, fx * tx + fz * tz)` is positive when target `(tx, tz)` is left of `(fx, fz)`. `PlayerController.ts:637` sets `steer = +1` for `A` (left). Positive `steer` around `+Y` (`VehicleController.ts:486`) turns `-Z` toward `-X` (left).
   - Because Rapier `indexForwardAxis = 2` (`+Z`) while vehicles face `-Z`, negating `engineForce` and `currentVehicleSpeed()` (`VehicleController.ts:354, 420`) aligns `+throttle` with `-Z` and matches negative wheel spin rotation (`RIGHT_X`, negative angle rolls top of wheel toward `-Z`).
   - `VehicleInstancer` consumes the exact `wheelWorldPos`/`wheelWorldQuat` from `VehicleController` and rotates its unit wheel cylinder by `PI/2` around `Z` just like `AssetLoader`, ensuring direct and instanced wheel transforms are identical. (Minor cosmetic offsets in `VehicleInstancer` for bus headlights `y=-0.492` vs `AssetLoader` `-1.1` and police lightbar `y=0.98` vs cabin top `0.837` do not affect physics, alignment, or gameplay.)

2. **Bitmasks, Raycasts & Suspension**:
   - Every collider and ray filter pairs correctly under Rapier's symmetric `(A.membership & B.filter) !== 0 && (B.membership & A.filter) !== 0` rule. `normalizeRayFilterGroups` safely upgrades 16-bit masks without corrupting 32-bit packed groups.
   - Wheel raycasts (`0xffff_0007`) exclude `VEHICLE_CHASSIS`, `PLAYER_BODY`, `PEDESTRIAN`, and `PROJECTILE`, and additionally exclude `selfColliderHandle`.
   - At max suspension compression (`L = restLen - maxTravel`), `Y_chassis_bottom = L + wheelRadius - 0.14`:
     - `taxi`: `+0.248m`; `bus`: `+0.440m`; `rickshaw`: `+0.162m`; `sedan`: `+0.258m`; `police`: `+0.293m`.
     - Static sag under `g = 9.81` (`compression = g / (N_wheels * stiffness)`) is `0.056m` for `bus` (16.4% of `0.34m` travel) and `0.078m` for `rickshaw` (32.7% of `0.238m` travel), and `maxSuspensionForce` (`210,000 N` bus, `25,000 N` rickshaw) exceeds per-wheel static load (`18,394 N` bus, `1,570 N` rickshaw) by >11x. Neither `bus` nor `rickshaw` bottoms out.

3. **Sea & Land Colliders + Splash Reset**:
   - All coastal chunks (`chunk_-5_-7.json`, `chunk_-1_4.json`, `chunk_0_0.json`) clip `landPolygons` strictly to the landward side of `seawall.json`, guaranteeing zero `y = 0` `WORLD_GROUND` over the Arabian Sea while `OceanAndCoast` supplies the `y = +0.25 -> -1.8` sloped Chowpatty beach collider with verified `+Y` outward normals.
   - `moveVehicleToSea` places the vehicle at `y = -2.0 < -1.2`, and `enforceSeaSplashReset` runs unconditionally across all managed/external vehicles in `fixedUpdate`, resetting them onto `findNearestRoadNodeWithFallback` at `getRestSpawnHeight() >= 0.65m` (`y >= 0`).

4. **Remediations**:
   - `TrafficManager.ts:602` places forward obstacle rays at bumper height (`~1.19m` for bus, `~1.14m` for taxi/sedan, `~0.985m` for rickshaw) with `-0.02` vertical slope: hits all vehicle archetypes (`top >= 1.67m`), `test_obstacle` (`[0, 2.0]`), `PLAYER_BODY` (`[0, 1.8]`), and `WORLD_SEAWALL` (`1.1m`) without shooting over cars (previous bus bug) or hitting flat road (`y = 0`) within `lookahead <= 26m` (`y_min >= 0.465m`).
   - `VehicleController.ts:734-775` clones `AssetLoader`'s shared `proceduralBodyMaterial` on explosion and restores/disposes cleanly, preventing cross-vehicle tint contamination.

---

## 3. Caveats

- Per dispatch constraint (`NEVER call run_command`), no runtime execution, TypeScript compilation, or Playwright E2E tests were executed by this agent; all findings are established via static code, type-definition, geometric, and map-data inspection.
- Non-blocking cosmetic observation: in `src/vehicles/VehicleInstancer.ts:469` and `516-529`, `bus` instanced headlight lenses sit at `y = -0.492` (vs `-1.1` in `AssetLoader.ts:89-90`) and `police` instanced lightbar pods sit at `y = 0.98` (7cm above instanced cabin roof `0.837` vs `1.0` in `AssetLoader.ts:147-149`). These do not affect physics, raycasts, or gameplay acceptance criteria.

---

## 4. Conclusion

**APPROVE.** M1–M4 coordinate/quaternion signs, `VehicleController` / `VehicleInstancer` transform parity, Rapier collision bitmasks and raycast filters, `bus`/`rickshaw` suspension clearances, sea/land collider clipping (`OceanAndCoast` + `ChunkStreamer` + `chunk_-5_-7.json`/`chunk_-1_4.json`), `moveVehicleToSea`/`resetToRoad` sea-reset pipeline, and both targeted remediations (`TrafficManager.ts` bumper-height raycast and `VehicleController.ts` charred material cloning) are mathematically sound and consistent with `PROJECT.md` and `ORIGINAL_REQUEST.md`.

---

## 5. Verification Method

To independently verify at runtime:
1. Run `npx tsc --noEmit` and `npm run build` to confirm zero TypeScript or bundle errors.
2. Run `npm test` (Playwright WebGL E2E suite) to verify empirically:
   - `TrafficManager` AI vehicles (including `bus` and `rickshaw`) brake behind `placeObstacleAheadOfVehicle(...)` (`isBraking === true` and speed drops).
   - `moveVehicleToSea(vehicleId)` triggers `splashResetCount > 0` and resets vehicle to a valid road coordinate with `y >= 0`.
   - Exploding a direct/player vehicle chars only that vehicle without darkening intact procedural traffic vehicles.
3. Invalidation condition: Any runtime failure in `npm test` on obstacle braking, sea splash-reset, suspension collapse (`y < 0.2`), or shared material corruption invalidates this approval.
