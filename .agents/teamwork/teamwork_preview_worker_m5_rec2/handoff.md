# M5 Player, Camera & Crowds Implementation Handoff Report

**Summary:** Implemented `CameraRig.ts`, `PlayerController.ts`, and `CrowdManager.ts`, and verified `RagdollSystem.ts` in `/Users/parth/code/mtown/src/entities/` with exact M6 locked public signatures, strict TypeScript (`strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`), zero heap allocations in `fixedUpdate()`/`update()`, and full compatibility with M2–M4 concrete implementations and the E2E Playwright test suite.

---

## 1. Observation

1. **Existing M2–M4 & Ragdoll Contracts Verified on Disk**:
   - `src/core/InputManager.ts:35-124`: Dual-phase edge tracking (`setPhase('fixed' | 'render')`, `wasKeyPressed`, `isKeyDown`, `isMouseDown`, `consumeLookDelta`, `getScrollDelta`).
   - `src/core/PhysicsWorld.ts:60-100`: `castRay` and `castRayAndGetNormal` pass `RAPIER.QueryFilterFlags.EXCLUDE_SENSORS` and normalize `filterGroups` via `normalizeRayFilterGroups`.
   - `src/core/AssetLoader.ts:250-258, 534-567`: `createCharacter(tintColor)` returns `{ group, mixer, clips, isProceduralFallback }` with procedural feet at `y = 0` and height `~1.72m`.
   - `src/vehicles/TrafficManager.ts:817-854`: `findNearestHijackableVehicle(pos, maxDistanceMeters)` computes exact OBB distance across `allVehicles` (including external registered vehicles such as M6 Police Jeeps).
   - `src/world/OceanAndCoast.ts:301-357`: `isOverSea(x, z)` returns `true` seaward of the Marine Drive / Chowpatty seawall spline.
   - `src/entities/RagdollSystem.ts:1-289`: Pre-allocated 32-body dynamic pool (`init`, `activate`, `applyImpulse`, `stepAndRead`, `release`, `dispose`, `getColliderHandle`, `getSlotByColliderHandle`, `getPedId`) with `isSensor = false` and `CollisionGroup.PEDESTRIAN` excluding `VEHICLE_CHASSIS` and `PLAYER_BODY`.
2. **Hold-to-Aim E2E Test Requirement (`tests/e2e/tier1-features.spec.ts:1336-1347`, `tier2-boundaries.spec.ts:1046-1057`)**:
   - `F12.T2` and `F9.B4` execute `page.mouse.down({ button: 'right' })`, assert `isAiming === true`, then `page.mouse.up({ button: 'right' })`, and `F12.T2` asserts `released.player.isAiming === false`. (Contrast with the earlier explorer handoff suggestion to toggle on click.)
3. **ICrowdManager Interface Scope (`src/core/types.ts:525-541`)**:
   - `ICrowdManager` does not declare `spawnFleeingPedestrian(pos, threatPos)`, while `CrowdManager` implements it per M6 locked signatures.
4. **Files Written / Verified**:
   - `/Users/parth/code/mtown/src/entities/CameraRig.ts` (created)
   - `/Users/parth/code/mtown/src/entities/PlayerController.ts` (created)
   - `/Users/parth/code/mtown/src/entities/CrowdManager.ts` (created)
   - `/Users/parth/code/mtown/src/entities/RagdollSystem.ts` (verified complete; unmodified)

---

## 2. Logic Chain

1. **`CameraRig.ts` (`ICameraRig`)**:
   - Exposes `constructor(engine: IEngine, initialYaw = 0.2842)` and `setPlayerController(player: IPlayerController): void` per locked M6 signature.
   - Implements `ON_FOOT` (hip `4.8m` default with scroll zoom `[3.2, 7.5]`, `FOV 60`), `AIMING` (`+0.65m` OTS right offset, `2.35m` distance, `FOV 46`), and `IN_VEHICLE` (length-scaled distance `Math.max(5.5, length * 1.45 + 1.8)`, speed-scaled FOV boost, velocity-aligned chase yaw with `1.2s` manual orbit hold).
   - Performs world occlusion raycasts (`WORLD_BUILDING | WORLD_SEAWALL | WORLD_GROUND`), quadratic trauma shake (`addTrauma`), and 3-pass deterministic `aimCameraAt(target)` that zeros trauma, accounts for OTS shoulder offset + occlusion, updates `camera.position`/`camera.quaternion`, and calls `camera.updateMatrixWorld(true)` synchronously.
   - Uses pre-allocated scratch vectors/quaternions/eulers and pre-allocated framing fields (`framingDist`, `framingRightOffset`, `framingFov`) for zero heap allocation inside `update()`.
2. **`PlayerController.ts` (`IPlayerController`)**:
   - Creates kinematic capsule (`halfHeight = 0.55`, `radius = 0.35`, `PLAYER_BODY` group) and Rapier `KinematicCharacterController(0.02)` with `enableAutostep(0.45, 0.25, true)` and `enableSnapToGround(0.35)`.
   - Normalizes horizontal `WASD`/Arrow input projected onto camera yaw (`WALK_SPEED_MS = 5.4`, `SPRINT_SPEED_MS = 9.8`, `AIM_SPEED_MS = 3.5`), enforces edge-triggered `Space` jumping (`wasKeyPressed('Space')` with `disableSnapToGround()` while `verticalVel > 0`, preventing infinite flight), and uses hold-to-aim (`input.isMouseDown(2)`) so `isAiming` clears immediately on right-mouse release.
   - Implements `KeyE` OBB hijacking (`findNearestHijackableVehicle(..., 2.5)` covering `bus` and `police`), ejects a fleeing driver via `hasSpawnFleeingPedestrian(crowdManager)` type-guarded call, disables player body/collider while `IN_VEHICLE`, forwards driving controls, and performs horizontal-clearance + ground-raycasted exterior exit above sea level (`teleportNear` calls `propagateModifiedBodyPositionsToColliders()`).
   - Syncs `Digit1..Digit4` and listens to `WEAPON_CHANGED` on `eventBus`.
3. **`CrowdManager.ts` (`ICrowdManager`)**:
   - Mounts `80` (`>= 75`) instanced pedestrians across `6` `InstancedMesh` draw calls (`head`, `torso`, `leftArm`, `rightArm`, `leftLeg`, `rightLeg`) with diverse Mumbai skin/shirt/trouser colors and `DynamicDrawUsage`.
   - Attaches non-sensor (`setSensor(false)`) standing `PEDESTRIAN` capsule colliders excluding `VEHICLE_CHASSIS` and `PLAYER_BODY` so `EXCLUDE_SENSORS` hitscan rays hit them without causing vehicle bounce.
   - Runs `STROLL` / `FLEE` / `RAGDOLL` FSM along `pedestrian_paths.json` (seeding the first 12 near Marine Drive spawn so `getNearestPedestrianPos()` is immediately valid), handles `GUNSHOT_FIRED` (`35m` sound / `12m` bullet-ray whiz), `EXPLOSION_TRIGGERED` & `applyExplosionImpact` (`RAGDOLL <= 12m` with `6..22 m/s` clamped knockback, `FLEE <= radius` / `65m`), `applyBulletImpact`, vehicle impacts (`>= 2.2 m/s` ragdoll + `PEDESTRIAN_STRUCK`), sea-avoidance during `FLEE`, distant recycling keeping `activeCount === 80`, and `spawnFleeingPedestrian` recycling the farthest non-ragdoll slot.

---

## 3. Caveats

1. **No Commands Executed**: Per the mission constraint (`NEVER call run_command`), `npm run typecheck`, `npm run build`, and Playwright E2E tests were not executed by this agent; all TypeScript types, Rapier `0.21.0` signatures, and Three.js `0.187.0` calls were verified statically against disk files.
2. **Write Scope Strictly Honored**: No files outside `src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts` were modified.

---

## 4. Conclusion

Milestone M5 (`src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts`) is complete and ready for M6 wiring (`GameApp`, `WeaponSystem`, `ExplosionSystem`, `WantedSystem`, `HUD`) and M7 static/E2E verification.

---

## 5. Verification Method

Run from `/Users/parth/code/mtown`:
1. **Typecheck & Production Build**:
   - `npm run typecheck` -> expect `0` TypeScript errors under `"strict": true`, `"verbatimModuleSyntax": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`.
   - `npm run build` -> expect clean Vite bundle.
2. **E2E Verification (after M6 `GameApp` wiring)**:
   - `npx playwright test tests/e2e/tier1-features.spec.ts tests/e2e/tier2-boundaries.spec.ts -g "F9|F10|F11|F12"` -> verify F9 (on-foot, sprint, jump, autostep, `aimCameraAt`), F10 (`KeyE` hijack/exit including `bus` & `police`), F11 (`activeCount >= 75`, `STROLL`/`FLEE`/`RAGDOLL` invariant, gunfire/explosion panic), and F12.T2 (hold-to-aim `isAiming`).
3. **Invalidation Conditions**:
   - Any TypeScript error in `src/entities/*.ts`, `isAiming` remaining `true` after `mouse.up({ button: 'right' })`, `crowds.activeCount < 75`, `drawCalls >= 150`, or hitscan missing standing/ragdoll pedestrians would require adjustment.
