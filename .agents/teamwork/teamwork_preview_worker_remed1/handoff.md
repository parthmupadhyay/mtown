# M2–M6 Review Remediation Handoff (`teamwork_preview_worker_remed1`)

## 1. Observation

All 6 requested remediation items were inspected in full context and applied strictly within the assigned 6-file write scope:

1. **Forward Obstacle Raycast Height (`src/vehicles/TrafficManager.ts:598-609`)**
   - **Before**: `this.scratchRayOrigin.set(this.scratchPos.x + fx * (halfLength + 0.35), this.scratchPos.y + 0.65, ...)` placed BEST double-decker buses (`chassis.y ≈ 2.40–2.50m`) at `y ≈ 3.05–3.15m`, overshooting `2.0m` test obstacles, sedans, taxis, rickshaws, and pedestrians.
   - **After (`src/vehicles/TrafficManager.ts:599-608`)**:
     ```ts
     const halfExt = v.getHalfExtents();
     const halfLength = halfExt[2];
     const halfH = halfExt[1];
     const rayY = Math.max(0.55, this.scratchPos.y - halfH + 0.8);
     this.scratchRayOrigin.set(
       this.scratchPos.x + fx * (halfLength + 0.35),
       rayY,
       this.scratchPos.z + fz * (halfLength + 0.35)
     );
     ```
   - `bus` (`halfH = 2.05`, `y ≈ 2.50m`) now casts at `rayY ≈ 1.25m`; `taxi`/`sedan`/`rickshaw`/`police` cast at `~0.85–0.95m`. Zero heap allocations.

2. **Shared `proceduralBodyMaterial` Mutation (`src/vehicles/VehicleController.ts:95-102, 734-817`)**
   - **Before**: `applyCharredDirectTint()` and `restoreDirectBodyTint()` mutated `m.color` directly on `AssetLoader`'s shared singleton `proceduralBodyMaterial` (`src/core/AssetLoader.ts:208-213, 490`).
   - **After**:
     - Added `originalBodyMaterials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>` and `clonedCharredMaterials: Map<THREE.Mesh, THREE.Material | THREE.Material[]>` (`src/vehicles/VehicleController.ts:95-102`).
     - `applyCharredDirectTint()` (`734-768`) records each mesh's original material once, lazily clones it once into `clonedCharredMaterials` with `color.setHex(0x262626)`, and assigns `mesh.material = charredMat` without mutating the shared singleton.
     - `restoreDirectBodyTint()` (`770-775`) restores `mesh.material = origMat` (preserving both shared `proceduralBodyMaterial` and multi-part GLTF tints).
     - `dispose()` (`805-816`) restores original materials, disposes every cloned charred material (single or array), and clears both maps.

3. **Duplicate Wankhede Floodlight Masts (`src/world/ChunkStreamer.ts:1022-1052`)**
   - **Before**: Every building with `b.landmarkId === 'wankhede'` generated 4 floodlight pylon masts, including `way/511774434` in `public/map-chunks/chunk_1_1.json`.
   - **After (`src/world/ChunkStreamer.ts:1023`)**: Wrapped mast and floodlight head generation in `if (b.id === 'rel/7432173' || Boolean(b.holes && b.holes.length > 0))`, restricting masts to the main stadium bowl in `chunk_1_0.json`.

4. **OTS Aiming Lateral Shift After `aimCameraAt()` (`src/entities/CameraRig.ts:33, 71-76, 134-446`)**
   - **Before**: `aimCameraAt(target)` solved `(yaw, pitch)` for current framing (`rightOffset = 0`, `dist = 4.8` when not aiming). Pressing Right-Click afterwards shifted the camera `+0.65m` right and pulled inward, shifting the aim ray off narrow targets.
   - **After**:
     - Added pre-allocated `aimLockTarget: THREE.Vector3`, `aimLockTimer = 0` (`AIM_LOCK_WINDOW_SEC = 0.6`), and `wasAiming = false` (`src/entities/CameraRig.ts:33, 71-76`).
     - Extracted `convergeAnglesToTarget(targetX, targetY, targetZ, maxDist)` (`372-446`) shared by `aimCameraAt()` and `update()`.
     - `aimCameraAt()` (`159-163`) stores `aimLockTarget`, sets `aimLockTimer = 0.6`, and records `wasAiming`.
     - `update()` (`183-210, 325-338`) clears `aimLockTimer = 0` immediately on any non-zero `consumeLookDelta`, on `IN_VEHICLE`, on releasing aim (`wasAiming && !isNowAiming`), or after `0.6s` decay; while `isNowAiming && this.aimLockTimer > 0`, it calls `convergeAnglesToTarget` with `this.currentDistance` so `(yaw, pitch)` re-converges onto `aimLockTarget` through the OTS `+0.65m` shoulder offset with zero heap allocations.

5. **Per-Repath Closure Allocations in A\* (`src/combat/WantedSystem.ts:93, 976-1124`)**
   - **Before**: `computeAStarPath` created inner closures `heapPush`, `heapSiftUp`, `heapPop` on every repath call.
   - **After**: Added `private heapSize = 0` (`93`), hoisted `heapPush(node: number)`, `heapSiftUp(node: number)`, and `heapPop()` to private methods (`976-1044`), and updated `computeAStarPath` (`1075-1103`) to use `this.heapSize` and `this.heapPush`/`this.heapSiftUp`/`this.heapPop`.

6. **Procedural Textures Disposal (`src/game/GameApp.ts:16-19, 41, 101-102, 232-240`)**
   - **Before**: `textures = createProceduralTextures()` was local to `init()` and never disposed on `GameApp.dispose()`.
   - **After**: Imported `type WorldProceduralTextures` (`16-19`), stored `private textures: WorldProceduralTextures | null = null` (`41`), assigned `this.textures = textures` in `init()` (`102`), and called `this.textures?.dispose(); this.textures = null;` in `GameApp.dispose()` (`238-239`).

---

## 2. Logic Chain

1. **Raycast Bumper Height (`TrafficManager.ts`)**: Because `this.scratchPos.y` is chassis center (`~2.45–2.50m` for buses with `halfH = 2.05`), `this.scratchPos.y - halfH + 0.8` places the origin `0.8m` above the chassis bottom (`~1.25m` for buses, `~0.85–0.95m` for other archetypes), intersecting `2.0m` obstacles, sedans, rickshaws, and pedestrians while staying well above ground (`y = 0`).
2. **Material Isolation (`VehicleController.ts`)**: Because `AssetLoader` shares `this.proceduralBodyMaterial` across all procedural vehicles, cloning lazily per mesh into `clonedCharredMaterials` and restoring `originalBodyMaterials` on `repair()`/`dispose()` prevents one exploded vehicle from altering any other vehicle's appearance, and disposing the cloned materials prevents GPU resource leaks.
3. **Wankhede Bowl Guard (`ChunkStreamer.ts`)**: Gating pylon generation on `b.id === 'rel/7432173' || Boolean(b.holes && b.holes.length > 0)` matches the stadium bowl in `chunk_1_0.json` while excluding `way/511774434` in `chunk_1_1.json`.
4. **OTS Aim-Lock Re-Convergence (`CameraRig.ts`)**: Preserving `aimLockTarget` for at most `0.6s` (and clearing on mouse look, vehicle entry, or aim release) keeps the camera ray centered on narrow targets across the `false -> true` `isAiming` transition and distance/offset lerp, while reusing pre-allocated scratch vectors ensures zero heap allocations in `update()`.
5. **Heap Method Hoisting (`WantedSystem.ts`)**: Moving the binary heap helpers to prototype methods eliminates 3 closure allocations per A\* repath with identical heap semantics (`this.heapSize` reset to `0` on each call).
6. **Texture Lifecycle (`GameApp.ts`)**: `ChunkStreamer` (`ownsTextures = false`), `OceanAndCoast`, and `PropsInstancer` borrow `textures`, so storing and disposing `this.textures` in `GameApp.dispose()` ensures all 6 `CanvasTexture`s are freed on teardown.

---

## 3. Caveats

- Per the strict dispatch constraint (`NEVER call run_command`), `npm run typecheck`, `npm run build`, and `npm test` were not executed in a shell.
- TypeScript strictness (`strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`) and zero-allocation invariants were verified statically by re-reading all 6 modified files.
- Minor findings #4 and #5 from Reviewer 1 (`VehicleController.handleCollisionForce` / `ActiveEvents.CONTACT_FORCE_EVENTS` and `VehicleDefinitions.driftYawAssist`) and Reviewer 2's other minor notes (#2, #4, #5, #6) were outside the 6 specified remediation items and exclusive write scope, so they were left untouched.

---

## 4. Conclusion

All 6 targeted remediation fixes (2 MAJOR, 4 MINOR) are cleanly implemented within the exclusive 6-file write scope, statically verified against `tsconfig.json` strict rules and zero-allocation hot-path requirements, and ready for `typecheck`, `build`, and `npm test` verification.

---

## 5. Verification Method

Run the project verification commands in `/Users/parth/code/mtown`:
1. `npm run typecheck` — verify zero diagnostics under `tsconfig.json` (`strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`).
2. `npm run build` — verify clean Vite production bundle.
3. `npm test` — run the Playwright WebGL E2E suite; specifically confirm:
   - Bus and all traffic archetypes brake and increment `hornCount` behind `placeObstacleAheadOfVehicle`.
   - Exploding a player-driven procedural vehicle does not darken subsequently entered vehicles.
   - Aimed hitscan/RPG shots after `aimCameraAt` + Right-Click stay centered on target.
   - `renderer.info.render.calls < 150`.
4. **Invalidation conditions**: Any TS error in the 6 edited files, failure in `F8` bus obstacle braking, material tint bleed across vehicles, or `F12.T6` aim miss.
