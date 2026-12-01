# T3-06 Root-Cause Analysis Handoff Report

**Core Summary:** `T3-06` fails (`observedBrakingOrHorn === false` at `tests/e2e/tier3-combinations.spec.ts:242`) because `pickMovingAiVehicle` blindly selects the first pool slot with `speed > 1.2` right after `hijackArchetype('sedan')` teleports the player and triggers async chunk streaming—allowing `TrafficManager` to select an AI vehicle near the `450m` recycle boundary or outside the loaded `3×3` `WORLD_GROUND` chunk grid where it falls (`y < -1.2m`) and is teleported away (`relocateSlotToRoad` / `enforceSeaSplashReset` -> `resetToRoad` resetting `isBraking = false`) immediately after `placeObstacleAheadOfVehicle`. Compounding code bugs in `TrafficManager.ts` (no loaded-chunk ground guard, single center raycast missing during turns/collisions from `★★★☆☆` police pursuit, `stopDistance = 8.5m < 8.65m` at low speed, and missing `propagateModifiedBodyPositionsToColliders()`) further cause missed or dropped obstacle reactions.

---

## 1. Observation

1. **Failure Telemetry & Screenshot**:
   - `test-results/tier3-combinations-Tier-3--35875--vehicle-stays-controllable/error-context.md:9-19, 118-144`: `T3-06` failed at `tests/e2e/tier3-combinations.spec.ts:242` with `expect(observedBrakingOrHorn).toBe(true)` receiving `false` after 18 iterations of `waitFrames(page, 5)` (90 frames).
   - `error-context.md:29-36` and `test-failed-1.png`: At failure, the HUD displays `DAY`, **`★★★☆☆` (3 wanted stars)**, `HEALTH 100 / 100`, `3 KM/H`, `[1] Unarmed`, and `[E] Exit Vehicle`. The player's hijacked City Sedan is sitting off-road on grass (`parkGround`) beside a sidewalk, with a smoking auto-rickshaw down the road and no orange test obstacle visible near the player.

2. **Test Setup & Serial State Accumulation (`tests/e2e/tier3-combinations.spec.ts`)**:
   - Group 1 runs `T3-01` through `T3-06` serially on a single shared `Page` (`lines 104-125`).
   - Prior tests hijack and drive vehicles (`T3-01`: taxi `900ms`, `T3-04`: sedan `1500ms`, `T3-05`: taxi `1800ms`), then `afterEach` calls `resetSharedExplorationState(page)` (`lines 57-71`), which clears obstacles, stops aiming, exits the vehicle, resets weapon slot to `1`, and cycles time of day to `DAY` — **without resetting wanted heat/stars or traffic state**.
   - `WantedSystem` (`src/combat/WantedSystem.ts:237-245`) adds `+18` heat per unique `VEHICLE_ENTERED` and `+25` per `PEDESTRIAN_STRUCK`, resulting in `★★★☆☆` (3 active pursuing Police Jeeps ramming the player) by `T3-06`.
   - `T3-06` (`lines 218-242`) begins with:
     - `const { vehicleId: playerVehId, state: initialState } = await hijackArchetype(page, 'sedan');` (`lines 219-222`), which calls `teleportPlayerNearVehicle(page, 'sedan')` -> `KeyE` -> `waitFrames(page, 4)` (`lines 73-90`).
     - `const aiTarget = pickMovingAiVehicle(initialState);` (`line 223`), defined at `lines 92-99`:
       ```ts
       return (
         state.traffic.vehicles.find(
           (v) => !v.isPlayerControlled && !v.isExploded && v.speed > 1.2
         ) ??
         state.traffic.vehicles.find((v) => !v.isPlayerControlled && !v.isExploded)
       );
       ```
       This selects the **lowest-index pool slot** (`traffic_taxi_0`, `traffic_sedan_1`, ...) with `speed > 1.2`, with **no check on distance to the player**.
     - `await placeObstacleAheadOfVehicle(page, aiTarget.id, 10);` (`line 230`).

3. **Chunk Streaming vs. Traffic Pool Radius (`ChunkStreamer.ts`, `GameApp.ts`, `manifest.json`, `TrafficManager.ts`)**:
   - `GameApp.teleportPlayerNearVehicle` (`src/game/GameApp.ts:460-461`) teleports the player to the chosen sedan and calls `chunks.updateFocusPosition(this.scratchCandPos.x, this.scratchCandPos.z)`.
   - `ChunkStreamer.updateFocusPosition` (`src/world/ChunkStreamer.ts:602-609`) calls `void this.streamAround(cx, cz)` without awaiting. Inside `streamAround` (`lines 711-739`), chunks outside the new `3×3` `250m × 250m` window are **synchronously unloaded** (`lines 721-725`, destroying their `WORLD_GROUND` rigid bodies at `lines 753-755`), while missing chunks are fetched asynchronously (`lines 728-738`).
   - Even when all `3×3` chunks are loaded, `WORLD_GROUND` extends only `250m` from a player near a chunk boundary (for example, `public/map-chunks/manifest.json:19-24` has `spawnPoint.z = -249.21`, just `0.79m` from `z = -250`, so loaded ground ends `250.79m` north).
   - Meanwhile, `TrafficManager` spawns/recycles AI vehicles at `55–400m` / `140–380m` and only recycles at `RECYCLE_DISTANCE_M = 450` (`src/vehicles/TrafficManager.ts:28, 203-206, 580-581`).
   - `TrafficManager.enforceSeaSplashReset` (`TrafficManager.ts:796-838`) resets **any** vehicle with `y < SPLASH_RESET_THRESHOLD_Y` (`-1.2m`) regardless of `isOverSea`, using `findNearestRoadNodeWithFallback` (`TrafficManager.ts:840-860`) -> `ChunkStreamer.findNearestRoadNode` (`ChunkStreamer.ts:647-663`), which searches **all** 537 road graph nodes across the entire map (including unloaded chunks). Calling `v.resetToRoad(node, yaw)` (`src/vehicles/VehicleController.ts:640-657`) teleports the vehicle and explicitly sets `this.isBraking = false` (`line 648`).

4. **Forward Raycast & `placeObstacleAheadOfVehicle` Geometry (`TrafficManager.ts`)**:
   - `placeObstacleAheadOfVehicle` (`TrafficManager.ts:1041-1100`) places a `cuboid(1.8, 1.0, 1.0)` (`width = 3.6m`, `depth = 2.0m`, `y ∈ [0.0, 2.0]`) at `halfLength + distanceMeters` ahead of the vehicle's current `(fx, fz)`. It creates the `RigidBody` and `Collider` without calling `world.propagateModifiedBodyPositionsToColliders()`.
   - For `distanceMeters = 10` (`T3-06`, `line 230`), the obstacle near face is at `halfLength + 9.0`.
   - `updateAiSlot` (`TrafficManager.ts:653-674`) casts **one single center ray** from `scratchPos + forward * (halfLength + 0.35)` with `dir = normalize(fx, -0.02, fz)`, so the distance from ray origin to the obstacle near face is **`8.65m`**.
   - `stopDistance` is `clamp(8.5 + absSpeedMs * 0.55, 8.5, 20)` (`line 665`). At `absSpeedMs < 0.28 m/s`, `stopDistance < 8.65m`, so the vehicle misses the `obstacleToi < stopDistance` branch (which increments `blockedTimer` to trigger `hornCount++`) and instead enters `obstacleToi < lookahead` (`lines 721-723`), which **decrements** `blockedTimer`.
   - Note that in `T3-06`, `snap.isBraking` would become `true` on Frame 1 (`waitFrames(5)`) whenever `castRay` returns `hit !== null` with `hit.timeOfImpact < lookahead` (`>= 10m`) and the vehicle is not subsequently reset/relocated. Thus, for all 18 polls (90 frames) to record `false`, `aiTarget` either got relocated/splash-reset away from the obstacle or its single ray missed on Frame 1 and all subsequent frames.

---

## 2. Logic Chain

1. **Primary Failure Path (Teleport + Unloaded Chunk Splash-Reset / 450m Recycle via `pickMovingAiVehicle`)**:
   - From Obs 2 & 3: `T3-06` calls `hijackArchetype(page, 'sedan')`, teleporting the player to a sedan after `T3-04`/`T3-05` moved across the map. `ChunkStreamer.updateFocusPosition` synchronously unloads out-of-range chunks and asynchronously fetches new ones.
   - `pickMovingAiVehicle` (`tier3-combinations.spec.ts:92-99`) picks the first pool slot with `speed > 1.2` without checking proximity to the player or ground support.
   - Because `TrafficManager` allows AI slots up to `450m` from the player while `3×3` `WORLD_GROUND` colliders only cover `250–500m` (and newly-entered chunks may still be fetching), the selected `aiTarget` can be:
     - **(a) Near the `450m` boundary**: When the player's sedan shifts (`3 KM/H` seen in `test-failed-1.png`) or `aiTarget` drives past `450m`, `TrafficManager.ts:580` invokes `relocateSlotToRoad`, teleporting `aiTarget` `140–380m` away from the player (and away from the obstacle) with `isBraking = false`.
     - **(b) In an unloaded chunk (`250–450m` away, or still fetching)**: With no `WORLD_GROUND` collider, `aiTarget` falls under gravity (`0.69s` from `y = 1.15m` to `-1.2m`). Even if `castRay` briefly hits on Frame 1, as soon as `y < -1.2m`, `enforceSeaSplashReset()` (`TrafficManager.ts:800`) calls `v.resetToRoad(node, yaw)` (`VehicleController.ts:648`), resetting `isBraking = false` and teleporting `aiTarget` to a road node (which may again be in an unloaded chunk via `ChunkStreamer.findNearestRoadNode`), repeating the fall loop so `observedBrakingOrHorn` stays `false` for all 90 frames.

2. **Secondary / Compounding Path (State Pollution + Single-Ray Miss + `stopDistance` Margin)**:
   - From Obs 2: Because `resetSharedExplorationState` does not clear wanted stars, `T3-06` runs under `★★★☆☆` police pursuit (and accumulated traffic collisions). If a Police Jeep or traffic collision knocks `aiTarget` sideways, airborne (`rayY > 2.0m` shoots over `oy = 1.0 ± 1.0`), or into a spin, `TrafficManager`'s single center raycast (`TrafficManager.ts:667`) can miss the `3.6m`-wide obstacle (`±1.8m`) on Frame 1 and/or steer around it.
   - From Obs 4: `placeObstacleAheadOfVehicle(..., 10)` places the obstacle at `8.65m` from `scratchRayOrigin`, which is right on the `8.5m` stationary `stopDistance` threshold (so slow vehicles fail to increment `blockedTimer` / `hornCount`) and does not call `propagateModifiedBodyPositionsToColliders()`.
   - Contrast with passing tests (`F8.T4`, `F8.B1`, `F8.B2`, `T4-02`): `F8.*` tests run at `spawnPoint` with zero driving/teleporting and zero wanted stars (so low-index slots are near the player on loaded chunks) and poll for `10,000ms`; `T4-02` runs after only `T4-01` (no 3★ pursuit) and uses `distanceMeters = 9` (`toi = 7.65m < 8.5m`). `T3-06` uniquely combines 5 prior tests (3★ pursuit + map movement), a `hijackArchetype` teleport right before `pickMovingAiVehicle`, `distanceMeters = 10`, and a 90-frame loop.

---

## 3. Caveats

- Per task constraints (`run_command` prohibited), the proposed patches below have not been executed against Playwright or `tsc`/`vite build` in this agent; verification commands are specified in Section 5.
- Because `error-context.md` does not print `aiTarget.id` or `aiTarget.position`, we cannot distinguish from the static failure artifact alone whether the specific run hit sub-case 1(a)/1(b) (unloaded chunk fall / 450m recycle) or sub-case 2 (collision/single-ray miss under 3★ pursuit), though `test-failed-1.png` confirms `★★★☆☆` pursuit, off-road vehicle displacement, and no obstacle near the player, and all contributing defects are directly verified in source.

---

## 4. Conclusion (Exact Patch Specification)

Do **not** weaken assertions in `T3-06` or reduce `RECYCLE_DISTANCE_M` below `450m` (`ORIGINAL_REQUEST.md` R3 / `PROJECT.md` F8 require `>450m` recycling). Apply the following clean, genuine fixes:

### Fix 1 — `src/core/types.ts` & `src/world/ChunkStreamer.ts`: Expose loaded-chunk query for ground safety
- **`src/core/types.ts` (around line 395, inside `IChunkStreamer`)**:
  Add `isPointInLoadedChunk(x: number, z: number): boolean;`
- **`src/world/ChunkStreamer.ts` (after `getActiveChunkCount()` at line 613)**:
  ```ts
  isPointInLoadedChunk(x: number, z: number): boolean {
    const { cx, cz } = worldToChunk(x, z);
    return this.loadedChunks.has(chunkKey(cx, cz));
  }
  ```
- **In `ChunkStreamer.findNearestRoadNode(x, z)` (`lines 647-663`)** (or via an optional `loadedOnly` param / separate helper used by `TrafficManager`):
  Prefer nodes where `this.isPointInLoadedChunk(node.x, node.z)` is `true`, falling back to any node only if none are loaded.

### Fix 2 — `src/vehicles/TrafficManager.ts`: Prevent unloaded-chunk void-falls, widen obstacle detection to 3 forward rays, and harden `placeObstacleAheadOfVehicle`
1. **Guard vehicles in unloaded land chunks (`TrafficManager.ts:555-561` & `796-860`)**:
   - In `fixedUpdate`, before `v.stepPhysics(dt)` for AI slots (or in `updateAiSlot`), if `!v.isPlayerControlled && !this.oceanAndCoast.isOverSea(x, z) && !this.chunkStreamer.isPointInLoadedChunk(x, z)`:
     - Do not let the vehicle fall into the void when its chunk's `WORLD_GROUND` collider isn't loaded (e.g., preserve road elevation `y = v.getRestSpawnHeight()` and clamp negative vertical velocity `if (vel.y < 0) body.setLinvel({ x: vel.x, y: 0, z: vel.z }, true)`), OR relocate out-of-chunk slots onto a loaded road segment when `testObstacles.length === 0`.
   - In `enforceSeaSplashReset()` (`lines 796-838`): only trigger `resetToRoad` when `this.oceanAndCoast.isOverSea(this.scratchPos.x, this.scratchPos.z) || this.chunkStreamer.isPointInLoadedChunk(this.scratchPos.x, this.scratchPos.z)` (and in `findNearestRoadNodeWithFallback`, prefer loaded-chunk nodes first so a reset never places a vehicle onto an unloaded chunk).
   - Also protect vehicles with a nearby test obstacle from being recycled by `stuckTimer` / `relocateSlotToRoad` while `this.testObstacles.length > 0` if they are within `25m` of a test obstacle.
2. **3-ray front bumper sweep in `updateAiSlot` (`TrafficManager.ts:653-674`)**:
   - Compute lateral right vector `(rx, rz) = (-fz, fx)` and cast up to 3 forward rays (`offset = 0, -halfExt[0] * 0.65, +halfExt[0] * 0.65` along `(rx, rz)`), taking the minimum `hit.timeOfImpact` across all hits (`obstacleToi`). This prevents single-ray misses when turning or slightly laterally offset.
3. **Ensure `stopDistance >= 9.5` at low speed (`TrafficManager.ts:665`)**:
   - Change `const stopDistance = clamp(8.5 + absSpeedMs * 0.55, 8.5, 20);` to `const stopDistance = clamp(9.5 + absSpeedMs * 0.55, 9.5, 20);` so even a slow/stopped vehicle (`toi = 8.65m` when `distanceMeters = 10`) enters the braking+horn branch (`obstacleToi < stopDistance`).
4. **Sync Rapier query pipeline and match vehicle elevation in `placeObstacleAheadOfVehicle` (`TrafficManager.ts:1063-1086`)**:
   - Set `const oy = Math.max(1.0, this.scratchPos.y - v.getHalfExtents()[1] + 1.0);`
   - After `world.createCollider(colliderDesc, body)`, call `world.propagateModifiedBodyPositionsToColliders();`.

### Fix 3 — `tests/e2e/tier3-combinations.spec.ts`: Select a nearby AI vehicle on loaded land in `pickMovingAiVehicle`
- **`tests/e2e/tier3-combinations.spec.ts:92-99` (`pickMovingAiVehicle`)**:
  Instead of returning the first array element regardless of distance, sort/select the **nearest** eligible AI vehicle (`!v.isPlayerControlled && !v.isExploded && v.position[1] >= -0.5`) to `state.player.position` (preferring `v.speed > 1.2` and `distanceXZ(v.position, state.player.position) <= 180`):
  ```ts
  function pickMovingAiVehicle(state: MTownDebugState): VehicleStateSnapshot | undefined {
    const pPos = state.player.position;
    const candidates = state.traffic.vehicles
      .filter((v) => !v.isPlayerControlled && !v.isExploded && v.position[1] >= -0.5)
      .sort((a, b) => distanceXZ(a.position, pPos) - distanceXZ(b.position, pPos));

    return (
      candidates.find((v) => v.speed > 1.2 && distanceXZ(v.position, pPos) <= 180) ??
      candidates.find((v) => v.speed > 1.2) ??
      candidates[0]
    );
  }
  ```
- Optional clean test isolation in `tier3-combinations.spec.ts` Group 1: keep `T3-06` testing genuine braking/horn + controllable player vehicle without letting prior tests accumulate `3★` police pursuit into an unrelated traffic-AI test (or verify `T3-06` passes cleanly both with and without prior tests).

---

## 5. Verification Method

After applying the patches above:
1. **Type-check & build**:
   - `npx tsc --noEmit` (must exit 0 with `"strict": true`)
   - `npm run build` (must exit 0)
2. **Run T3-06 and full Tier 3**:
   - `npx playwright test tests/e2e/tier3-combinations.spec.ts -g "T3-06"` (run standalone)
   - `npx playwright test tests/e2e/tier3-combinations.spec.ts` (run full Group 1 serially so `T3-01`..`T3-06` execute in sequence)
3. **Regression check**:
   - `npx playwright test tests/e2e/tier1-features.spec.ts tests/e2e/tier2-boundaries.spec.ts tests/e2e/tier4-scenarios.spec.ts` (verify `F8.T4`, `F8.B1`, `F8.B2`, `T4-02`, and sea splash-reset tests all continue to pass).
4. **Files to inspect**:
   - `src/core/types.ts`, `src/world/ChunkStreamer.ts`, `src/vehicles/TrafficManager.ts`, `tests/e2e/tier3-combinations.spec.ts`.
5. **Invalidation conditions**:
   - If `T3-06` still fails after Fix 1–3, inspect `snap.position`, `snap.speed`, `snap.isBraking`, `snap.hornCount`, and `distanceXZ(player, aiTarget)` across the 18 iterations to see whether `aiTarget` was flipped/damaged by a pursuing Police Jeep or hitting a different obstacle.
