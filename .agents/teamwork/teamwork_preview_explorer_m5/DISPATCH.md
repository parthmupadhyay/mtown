## 2026-11-28T18:26:14Z
Sender: `50d663e7-5f96-4b6f-9240-a511a479f0d2`

You are M5 Player, Camera & Crowds Explorer (`teamwork_preview_explorer_m5`).
Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m5`
Project root: `/Users/parth/code/mtown`

CRITICAL CONSTRAINT: **NEVER call `run_command`**. Use `view_file`, `grep_search`, `list_dir`, `find_by_name` only.

MANDATORY READS:
- `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`
- `/Users/parth/code/mtown/PROJECT.md`
- `/Users/parth/code/mtown/src/core/types.ts`
- `/Users/parth/code/mtown/public/map-chunks/pedestrian_paths.json`
- `/Users/parth/code/mtown/public/map-chunks/manifest.json`

Your Mission (Read-Only Investigation):
Inspect `node_modules/@dimforge/rapier3d-compat/dist/control/character_controller.d.ts` (and `world.d.ts`) to produce an implementation-ready blueprint for Milestone M5 (`src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts`):
1. Verify exact Rapier `0.21.0` `KinematicCharacterController` API (`world.createCharacterController(offset)`, `enableAutostep(maxHeight, minWidth, includeDynamicBodies)`, `enableSnapToGround(distance)`, `setMaxSlopeClimbAngle`, `computeColliderMovement`, `computedMovement`, `computedGrounded`, `numComputedCollisions`, `computedCollision`).
2. `CameraRig.ts`: Implement `ICameraRig` (`ON_FOOT`, `AIMING` over-the-shoulder right offset `+0.65m`, `IN_VEHICLE` velocity-aligned chase cam scaled by vehicle length, camera occlusion raycast via `physics.castRay`, trauma shake, `aimCameraAt(target)` deterministic E2E hook setting yaw/pitch so camera ray points directly at `target`, and `getAimRay`).
3. `PlayerController.ts`: Implement `IPlayerController` (`walk`, `Shift` sprint, `Space` jump, curb autostep `0.45m`, seamless `KeyE` bounds-based hijacking `<= 2.5m` via `trafficManager.findNearestHijackableVehicle` -> eject AI driver / spawn fleeing ped / `WANTED_LEVEL` heat / `VEHICLE_ENTERED`, safe door exit `IN_VEHICLE -> ON_FOOT` with raycast clearance, vehicle driving controls forwarded to `vehicle.setControls(...)`, disabling player collider while `IN_VEHICLE`, `teleportNear(pos)`).
4. `RagdollSystem.ts` & `CrowdManager.ts`: Implement `ICrowdManager` (`>= 75` — target `80` — active instanced pedestrians using grouped `InstancedMesh` parts `<= 6` draw calls total, zero alloc in `update()`, `STROLL` along `pedestrian_paths.json` promenades/plazas/sidewalks, `FLEE` away from `GUNSHOT_FIRED` `<35m` / `EXPLOSION_TRIGGERED` `<65m`, `RAGDOLL` knockback on fast vehicle impact / blast `<12m` + `applyBulletImpact`, respawn cleanly at distant promenade node to keep `activeCount >= 75`).

Deliverables:
- Write `progress.md` and `handoff.md` in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m5/`.
- Send concise summary + `handoff.md` path to `50d663e7-5f96-4b6f-9240-a511a479f0d2`.
