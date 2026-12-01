# BRIEFING — 2026-11-29T17:10:00Z

## Mission
Diagnose the exact root cause of failure T5-04 in `tests/e2e/tier5-hardening.spec.ts:485-680` and propose a clean, genuine fix.

## 🔒 My Identity
- Archetype: teamwork_preview_explorer
- Roles: explorer, synthesizer
- Working directory: /Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t504
- Original parent: 6beb6463-14d2-4336-a72e-e435792b1bbd
- Milestone: tier5-hardening T5-04 diagnosis

## 🔒 Key Constraints
- Read-only investigation — do NOT implement or modify source files
- NEVER call `run_command`
- Diagnose ONLY failure T5-04 (`tests/e2e/tier5-hardening.spec.ts:485-680`)
- Do NOT recommend weakening assertions or cheating

## Current Parent
- Conversation ID: 6beb6463-14d2-4336-a72e-e435792b1bbd
- Updated: 2026-11-29T16:48:03Z

## Investigation State
- **Explored paths**: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `error-context.md`, `test-failed-1.png`, `tests/e2e/tier5-hardening.spec.ts`, `tests/e2e/tier2-boundaries.spec.ts`, `tests/e2e/tier3-combinations.spec.ts`, `tests/e2e/tier4-scenarios.spec.ts`, `tests/e2e/helpers/mtown-harness.ts`, `src/combat/ExplosionSystem.ts`, `src/combat/WantedSystem.ts`, `src/combat/WeaponSystem.ts`, `src/vehicles/TrafficManager.ts`, `src/vehicles/VehicleController.ts`, `src/vehicles/VehicleDefinitions.ts`, `src/vehicles/VehicleInstancer.ts`, `src/game/GameApp.ts`, `src/entities/CameraRig.ts`, `src/entities/PlayerController.ts`, `src/core/AssetLoader.ts`, `src/core/types.ts`, `src/world/ChunkStreamer.ts`, `public/map-chunks/manifest.json`, `public/map-chunks/road_graph.json`.
- **Key findings**:
  1. Following civilian traffic stops >= 12.225m–12.95m behind `t1` (`TrafficManager.ts:657-697`, `stopDistance = 8.5`), strictly > 9.5m, and `testObstacles.length > 0` disables blocked relocation (`TrafficManager.ts:715`).
  2. Pursuing 1★ `police_unit_0` (`WantedSystem.ts:619-671`) switches blindly to `useDirectRam` at `distToPlayer < 40 || playerOffRoadDist > 22` without line-of-sight checks or forward obstacle raycasting, wedging on buildings within 40–80m (`★☆☆☆☆` stays lit at 25s in `test-failed-1.png`).
  3. Secondary pitfalls in `T5-04`: moving passing vehicles can leave 11m blast radius during `KeyS` 750ms backoff (`lines 549-578`), and Step 3 (`lines 583-607`) shoots moving `t3` for ~1.3s without placing an obstacle ahead of `t3` first.
- **Unexplored areas**: None within T5-04 scope.

## Key Decisions Made
- Do NOT reduce `TrafficManager.ts` `stopDistance = 8.5m` (required by `tier2-boundaries.spec.ts` `F8.B2`).
- Fix `WantedSystem.ts` pursuit navigation (LOS-gated `useDirectRam`, forward/side obstacle feeler steering, stuck-cycle road-node recovery that respects the 80m decay boundary) AND harden `T5-04` test setup (`KeyS` + RPG equip before neighbor poll, and `placeObstacleAheadOfVehicle(t3, 4)` before shooting `t3` in Step 3).

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t504/DISPATCH.md` — Dispatch log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t504/progress.md` — Liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t504/handoff.md` — Final 5-component handoff report
