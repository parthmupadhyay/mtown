# BRIEFING — 2026-11-28T18:32:00Z

## Mission
Implement Milestone M5 (`player_and_crowds`): `CameraRig.ts`, `PlayerController.ts`, `RagdollSystem.ts`, and `CrowdManager.ts` in `/Users/parth/code/mtown/src/entities/`.

## 🔒 My Identity
- Archetype: Worker (implementer)
- Roles: implementer, qa, specialist
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m5`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M5 (`player_and_crowds`)

## 🔒 Key Constraints
- NEVER call `run_command`. Use file tools only.
- Exclusive write scope: `src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts`.
- Strict TypeScript (`"strict": true`, `"verbatimModuleSyntax": true`, `noUnusedLocals`, `noUnusedParameters`). Use `import type` for type-only imports.
- Zero heap allocations in `fixedUpdate()` and `update()` (pre-allocate scratch vectors, quaternions, matrices, `CharacterCollision`, debug return objects).
- Follow `src/core/types.ts` interfaces (`ICameraRig`, `IPlayerController`, `ICrowdManager`) and `explorer_m5/handoff.md` specifications.

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: 2026-11-28T18:32:00Z

## Task Summary
- **What to build**: `CameraRig.ts`, `PlayerController.ts`, `RagdollSystem.ts`, `CrowdManager.ts`
- **Success criteria**: Type-clean under strict TS + verbatimModuleSyntax, zero alloc hot paths, accurate Rapier KCC autostep & jump (`disableSnapToGround` when `verticalVel > 0`), `KeyE` OBB hijack/safe exit, 32-slot dynamic ragdoll pool, 80 instanced pedestrians in <= 6 draw calls with STROLL/FLEE/RAGDOLL FSM.
- **Interface contracts**: `/Users/parth/code/mtown/src/core/types.ts`, `/Users/parth/code/mtown/PROJECT.md`
- **Code layout**: `/Users/parth/code/mtown/PROJECT.md` § Code Layout

## Change Tracker
- **Files modified**: None yet (investigating codebase)
- **Build status**: Not run (run_command disabled)
- **Pending issues**: None

## Quality Status
- **Build/test result**: Pending verification by orchestrator/verifier
- **Lint status**: Checking strict TS rules manually (`noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`)
- **Tests added/modified**: N/A (outside write scope)

## Loaded Skills
- None

## Key Decisions Made
- Inspected concrete `InputManager`, `Engine`, `ChunkStreamer`, `OceanAndCoast`, `TrafficManager`, `VehicleController`, `PhysicsWorld`, `AssetLoader` implementations.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m5/DISPATCH.md` — Assignment log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m5/progress.md` — Heartbeat log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m5/handoff.md` — Final 5-component handoff report
