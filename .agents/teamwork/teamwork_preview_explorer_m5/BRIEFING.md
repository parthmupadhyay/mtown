# BRIEFING — 2026-11-28T18:28:30Z

## Mission
Investigate Rapier 0.21.0 `KinematicCharacterController` API and existing project interfaces/modules to produce an implementation-ready blueprint for Milestone M5 (`src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts`).

## 🔒 My Identity
- Archetype: Explorer (`teamwork_preview_explorer_m5`)
- Roles: Read-only investigation, synthesis
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m5`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M5 (Player, Camera & Crowds)

## 🔒 Key Constraints
- Read-only investigation — do NOT modify source code
- NEVER call `run_command` (use `view_file`, `grep_search`, `list_dir`, `find_by_name` only)
- Write outputs only to `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m5/`

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: `2026-11-28T18:26:14Z`

## Investigation State
- **Explored paths**: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `TEST_INFRA.md`, `src/core/types.ts`, `src/main.ts`, `tsconfig.json`, `package.json`, `public/map-chunks/{manifest,seawall,pedestrian_paths}.json`, `scripts/build-osm-chunks.ts`, `tests/e2e/helpers/mtown-harness.ts`, `node_modules/@dimforge/rapier3d-compat/dist/{control/character_controller.d.ts,pipeline/world.d.ts,pipeline/query_pipeline.d.ts,dynamics/rigid_body.d.ts,geometry/collider.d.ts,geometry/ray.d.ts,geometry/shape.d.ts,geometry/interaction_groups.d.ts,rapier_wasm3d.d.ts}`, `node_modules/@types/three/src/{objects/InstancedMesh.d.ts,math/Quaternion.d.ts}`, M2/M3/M4 explorer handoffs.
- **Key findings**:
  - Rapier `0.21.0` `KinematicCharacterController` verified (`enableAutostep(0.45, 0.25, true)`, `enableSnapToGround` must be disabled while `verticalVel > 0` during jumps, `setNextKinematicTranslation` + `propagateModifiedBodyPositionsToColliders()` on teleport, `CharacterCollision` / `computedMovement(target)` zero-alloc).
  - M2 `PhysicsWorld.castRay` uses `EXCLUDE_SENSORS`, so pedestrian colliders must have `isSensor = false` with `CollisionGroup.PEDESTRIAN` excluding `VEHICLE_CHASSIS` & `PLAYER_BODY`.
  - `CameraRig` 2-pass `aimCameraAt(target)` converges camera eye ray directly onto target even with `+0.65m` OTS offset.
  - `CrowdManager` renders 80 pedestrians in 6 `InstancedMesh` draw calls (`head`, `torso`, `leftArm`, `rightArm`, `leftLeg`, `rightLeg`) with 32 pooled dynamic ragdoll bodies in `RagdollSystem`.
- **Unexplored areas**: None within M5 scope (`run_command` prohibited per dispatch constraint).

## Key Decisions Made
- Completed M5 blueprint in `handoff.md` and aligned with M2/M3/M4 handoffs and `TEST_INFRA.md` F9–F12.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m5/DISPATCH.md` — dispatch log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m5/BRIEFING.md` — persistent working memory
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m5/progress.md` — liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m5/handoff.md` — complete 5-component M5 blueprint
