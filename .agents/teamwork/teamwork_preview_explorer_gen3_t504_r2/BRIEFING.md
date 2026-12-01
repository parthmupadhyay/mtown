# BRIEFING — 2026-11-29T17:44:00Z

## Mission
Design a 100% deterministic, zero-flakiness fix for `T5-04` in `tests/e2e/tier5-hardening.spec.ts` (including Step 2 chain-explosion setup and Step 3 crash/tint isolation verification), plus audit `WantedSystem.ts` signs wrt the `VehicleController.ts:420` `engineForce` reverse-sign bug.

## 🔒 My Identity
- Archetype: teamwork_preview_explorer
- Roles: explorer, synthesizer
- Working directory: /Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t504_r2
- Original parent: 6beb6463-14d2-4336-a72e-e435792b1bbd
- Milestone: T5-04 deterministic fix

## 🔒 Key Constraints
- Read-only investigation — do NOT implement or modify source files
- NEVER call `run_command`

## Current Parent
- Conversation ID: 6beb6463-14d2-4336-a72e-e435792b1bbd
- Updated: 2026-11-29T17:44:00Z

## Investigation State
- **Explored paths**:
  - `ORIGINAL_REQUEST.md`, `PROJECT.md`
  - `test-results/tier5-hardening-Tier-5-—-S-650cd-CharredDirectTint-isolation/{error-context.md,test-failed-1.png}`
  - `test-results/tier5-hardening-T5-13-High-805b6-ock-jeep-is-reclaimed-at-0★/{error-context.md,test-failed-1.png}`
  - `tests/e2e/tier5-hardening.spec.ts`, `tests/e2e/helpers/mtown-harness.ts`, `tests/e2e/tier2-boundaries.spec.ts`
  - `src/combat/{WantedSystem,ExplosionSystem,WeaponSystem}.ts`
  - `src/vehicles/{VehicleController,TrafficManager,VehicleDefinitions}.ts`
  - `src/entities/{PlayerController,CameraRig}.ts`, `src/core/{PhysicsWorld,InputManager,types}.ts`, `src/game/GameApp.ts`
  - `node_modules/@dimforge/rapier3d-compat/dist/control/ray_cast_vehicle_controller.d.ts`
  - `public/map-chunks/{manifest.json,chunk_0_-1.json,seawall.json,road_graph.json}`
- **Key findings**:
  1. `VehicleController.ts:420` (`-effectiveThrottle * maxEngineForce`) drove ALL vehicles (player, AI traffic, Police Jeeps) in reverse (`+Z`), causing `police_unit_0` to reverse away from `t1` in `T5-04` and causing the sedan to back away from `test_obstacle` at `122 KM/H` in `T5-13`.
  2. All `WantedSystem.ts` yaw/throttle/steer/reverse-unstuck signs (`526-529`, `591-594`, `610`, `628-633`, `683-771`, `792-795`) are ALREADY authored for `-Z` forward when `throttle > 0` and require NO sign changes once `VehicleController.ts:420` is fixed.
  3. Even with `VehicleController.ts:420` fixed, `T5-04` Step 2 (`lines 530-560`) was non-deterministic because AI traffic brakes `>= 13.2m` behind `t1` (`TrafficManager.ts:721`) and waiting 25s for `1★` police (`65-135m` away) is subject to blocks/SwiftShader timing.
  4. `T5-04` Step 3 (`lines 594-643`) has latent pitfalls once `T5-13` lowers `handleCollisionForce`: `placeObstacleAheadOfVehicle(t3, 4)` on a moving taxi can deal `45` crash damage (making the 3rd pistol shot explode `t3` prematurely before `KeyE`) and move `t3` >2.5m from the player; also `focusGameCanvas` was missing before `KeyW` at line 630.
- **Unexplored areas**: None (verification requires Playwright execution by worker/parent).

## Key Decisions Made
- Propose Option A for `T5-04` Step 1+2: use `road_graph.json` Dijkstra waypoints + `driveStepToward` to park `t1` (`taxi`) on open 4-lane Marine Drive (`test_obstacle` 8m ahead), drive/park `t2` (`sedan`) `~5.2m` west beside `t1` (`distanceXZ < 9.0`, leveraging `postExitParkTimer = 4.5s`), step to an unobstructed vantage beside `t1`, shoot `t1` to smoking HP (`0 < hp <= 0.45 * maxHp`), step back (`KeyS`), fire Slot 4 RPG at `t1`, and assert all original chain-explosion criteria.
- Harden `T5-04` Step 3 (`t3` crash + `t4` isolation): hijack & `Space`-brake `t3` to a stop before exiting & shooting `t3` to `0 < hp <= 40`, re-enter `t3`, brake & place obstacle at `12m`, `focusGameCanvas`, hold `KeyW` to explode `t3`, then verify `t4` (`sedan`) isolation.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t504_r2/DISPATCH.md` — dispatch log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t504_r2/BRIEFING.md` — working memory
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t504_r2/progress.md` — liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t504_r2/handoff.md` — final 5-component handoff report
