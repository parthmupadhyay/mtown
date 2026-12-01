# BRIEFING — 2026-11-29T17:10:00Z

## Mission
Diagnose the exact root cause of E2E test failure T3-06 (`expect(observedBrakingOrHorn).toBe(true)` at `tests/e2e/tier3-combinations.spec.ts:242`) and specify a clean, genuine fix.

## 🔒 My Identity
- Archetype: teamwork_preview_explorer
- Roles: explorer, synthesizer
- Working directory: /Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t306
- Original parent: 6beb6463-14d2-4336-a72e-e435792b1bbd
- Milestone: T3-06 root cause diagnosis

## 🔒 Key Constraints
- Read-only investigation — do NOT implement or modify source files
- NEVER call `run_command`
- Diagnose ONLY T3-06; do not recommend weakening assertions or cheating

## Current Parent
- Conversation ID: 6beb6463-14d2-4336-a72e-e435792b1bbd
- Updated: 2026-11-29T17:10:00Z

## Investigation State
- **Explored paths**:
  - `ORIGINAL_REQUEST.md`, `PROJECT.md`
  - `test-results/tier3-combinations-Tier-3--35875--vehicle-stays-controllable/error-context.md` & `test-failed-1.png`
  - `tests/e2e/tier3-combinations.spec.ts`, `tests/e2e/helpers/mtown-harness.ts`, `tests/e2e/tier1-features.spec.ts`, `tests/e2e/tier2-boundaries.spec.ts`, `tests/e2e/tier4-scenarios.spec.ts`, `tests/e2e/tier5-hardening.spec.ts`
  - `src/vehicles/TrafficManager.ts`, `src/vehicles/VehicleController.ts`, `src/vehicles/VehicleDefinitions.ts`
  - `src/game/GameApp.ts`, `src/world/ChunkStreamer.ts`, `src/combat/WantedSystem.ts`, `src/entities/PlayerController.ts`, `src/core/PhysicsWorld.ts`, `src/core/Engine.ts`, `src/core/types.ts`, `public/map-chunks/manifest.json`
- **Key findings**:
  - `T3-06` screenshot/snapshot shows `★★★☆☆` (3 wanted stars from T3-01..T3-06 hijacks/driving) and player's sedan off-road.
  - `pickMovingAiVehicle(initialState)` (`tier3-combinations.spec.ts:92-99`) picks the first pool slot with `speed > 1.2` regardless of distance to player, right after `hijackArchetype('sedan')` teleports the player and triggers async chunk streaming (`ChunkStreamer.ts:602-609, 711-739`).
  - `TrafficManager` keeps/recycles vehicles up to `450m` (`RECYCLE_DISTANCE_M`) while `ChunkStreamer`'s 3×3 grid (`250m` chunks) only guarantees `WORLD_GROUND` out to `250m` near chunk boundaries (e.g. `spawnPoint.z = -249.21`). Vehicles beyond loaded chunks fall (`y < -1.2m`) and get reset by `enforceSeaSplashReset` (`resetToRoad` clears `isBraking = false` and teleports away), or cross `450m` and get relocated by `relocateSlotToRoad`.
  - Additionally, `TrafficManager.updateAiSlot` uses a single center raycast (`653-674`) that misses when turning/offset, `stopDistance` (`8.5 + 0.55*v`) is `< 8.65m` (obstacle toi at `distanceMeters=10`) at very low speed preventing horn escalation, and `placeObstacleAheadOfVehicle` doesn't call `propagateModifiedBodyPositionsToColliders()`.
- **Unexplored areas**: None required for T3-06 diagnosis (`run_command` prohibited per constraint).

## Key Decisions Made
- Deliver complete 5-component handoff report in `handoff.md` with exact patches for `TrafficManager.ts`, `ChunkStreamer.ts`/`types.ts`, and `tier3-combinations.spec.ts` (`pickMovingAiVehicle`) without weakening any assertions.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t306/DISPATCH.md` — Dispatch log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t306/BRIEFING.md` — Persistent working memory
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t306/progress.md` — Liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t306/handoff.md` — Final 5-component diagnosis & fix specification
