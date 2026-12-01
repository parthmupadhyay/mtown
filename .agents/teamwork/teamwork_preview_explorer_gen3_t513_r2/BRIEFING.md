# BRIEFING — 2026-11-29T17:46:00Z

## Mission
Diagnose why T5-13 failed in `task-324` with hijacked sedan at 122 KM/H, `test_obstacle` ~150m away, and `hp=100`, plus verify all sign conventions in `VehicleController.ts`, `PlayerController.ts`, `TrafficManager.ts`, `WantedSystem.ts`, `CameraRig.ts`, and `T5-13`/`F7`/`F8` tests.

## 🔒 My Identity
- Archetype: teamwork_preview_explorer (`explorer_gen3_t513_r2`)
- Roles: explorer, synthesizer
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_gen3_t513_r2`
- Original parent: `6beb6463-14d2-4336-a72e-e435792b1bbd`
- Milestone: T5-13 + reverse driving sign verification

## 🔒 Key Constraints
- Read-only investigation — do NOT implement / modify source files
- NEVER call `run_command`

## Current Parent
- Conversation ID: `6beb6463-14d2-4336-a72e-e435792b1bbd`
- Updated: 2026-11-29T17:42:43Z

## Investigation State
- **Explored paths**: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `error-context.md`, `test-failed-1.png`, `VehicleController.ts`, `VehicleDefinitions.ts`, `VehicleInstancer.ts`, `PlayerController.ts`, `TrafficManager.ts`, `WantedSystem.ts`, `CameraRig.ts`, `PhysicsWorld.ts`, `Engine.ts`, `AssetLoader.ts`, `ChunkStreamer.ts`, `tests/e2e/tier5-hardening.spec.ts`, `tests/e2e/tier1-features.spec.ts`, `tests/e2e/tier2-boundaries.spec.ts`, `tests/e2e/tier3-combinations.spec.ts`, `tests/e2e/helpers/mtown-harness.ts`, Rapier `.d.ts` files.
- **Key findings**:
  - `VehicleController.ts:420` negates `effectiveThrottle` (`engineForce = -effectiveThrottle * maxEngineForce`) even though `axleCs × directionCs = (1,0,0) × (0,-1,0) = (0,0,-1)` is already `-Z` forward.
  - Because `setIndexForwardAxis = 2` (`+Z`), reversing in `+Z` yields `currentVehicleSpeed() > 0`, making `speedMs = -currentVehicleSpeed() < 0`, which bypassed the `effectiveThrottle > 0 && speedMs > 0` forward top-speed governor and drove the `T5-13` sedan backward (`+Z`) at `122 KM/H` `~150m` away from the `12m` `-Z` obstacle.
  - `speedMs = -currentVehicleSpeed()` (`354, 573, 785`), `PlayerController` steering/brake signs (`629-638`), `TrafficManager` steering (`702-703`), `WantedSystem` steering/probes/unstuck (`630-631, 709-710, 763`), `CameraRig` chase cam (`245`), and `VehicleController` crash thresholds (`229, 668`) are all consistent once line 420 is changed to `effectiveThrottle * this.definition.maxEngineForce`.
- **Unexplored areas**: Runtime check of `wheelRotation(i)` spin sign (`+rot` vs `-rot` around `RIGHT_X`) inside Rapier WASM.

## Key Decisions Made
- Recommend single surgical sign fix at `VehicleController.ts:419-420`, keep `speedMs` and all steering signs unchanged, and run Playwright regression across `T5-13`, `T5-04`, `F7`, `F8`, and `T3-06`.

## Artifact Index
- `DISPATCH.md` — incoming dispatch & urgent update record
- `BRIEFING.md` — working memory
- `progress.md` — liveness heartbeat
- `handoff.md` — final 5-component analysis report
