# BRIEFING — 2026-11-28T22:45:00Z

## Mission
Implement Milestone M5 (`CameraRig.ts`, `PlayerController.ts`, `CrowdManager.ts`, and verify `RagdollSystem.ts`) for `mtown` with strict TypeScript, zero per-frame heap allocations, and full compliance with M2–M4 concrete implementations and E2E tests.

## 🔒 My Identity
- Archetype: teamwork_preview_worker
- Roles: implementer, qa
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m5_rec2`
- Original parent: `79d8e0b8-3795-49e6-a28f-757c23e9096b`
- Milestone: M5 (`player_and_crowds`)

## 🔒 Key Constraints
- NEVER call `run_command`. Use file tools only.
- Exclusive write scope: `src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts`.
- Do NOT modify files outside exclusive write scope.
- Strict TypeScript (`strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`).
- Zero heap allocations inside `fixedUpdate()` and `update()`.
- Locked public signatures for `CameraRig`, `PlayerController`, `CrowdManager` must match M6 integration.

## Current Parent
- Conversation ID: `79d8e0b8-3795-49e6-a28f-757c23e9096b`
- Updated: 2026-11-28T22:45:00Z

## Task Summary
- **What to build**: `CameraRig.ts`, `PlayerController.ts`, `CrowdManager.ts`, verify `RagdollSystem.ts`.
- **Success criteria**: Match locked signatures, pass F9/F10/F11/F12 behaviors, `activeCount >= 75` (`80`), `<= 6` crowd draw calls, hold-to-aim Right-Click (`isMouseDown(2)`), edge-triggered `Space` jump & `KeyE` OBB hijack/safe exit, zero `run_command` usage.
- **Interface contracts**: `src/core/types.ts`, `PROJECT.md`
- **Code layout**: `PROJECT.md § Code Layout`

## Key Decisions Made
- Verified against `tests/e2e/tier1-features.spec.ts` (`F12.T2`) and `tier2-boundaries.spec.ts` (`F9.B4`): Right-Click `isAiming` is hold-to-aim (`input.isMouseDown(2)` while `ON_FOOT`), NOT toggle.
- `RagdollSystem.ts` verified complete on disk (`init`, `activate`, `applyImpulse`, `stepAndRead`, `release`, `dispose`, `getColliderHandle`, `getSlotByColliderHandle`, `getPedId`); left untouched.
- `CameraRig` uses constructor `(engine, initialYaw = 0.2842)` + `setPlayerController(player)` per locked M6 signature, with pre-allocated framing fields for strict zero-allocation `update()` and `aimCameraAt()`.
- `PlayerController` uses type guard `hasSpawnFleeingPedestrian` on `ICrowdManager` so `spawnFleeingPedestrian` is called without modifying `src/core/types.ts`.

## Change Tracker
- **Files modified**:
  - `src/entities/CameraRig.ts` — Created (`ICameraRig`, 3-pass `aimCameraAt`, `+0.65m` OTS aim, vehicle chase cam, occlusion raycast, trauma shake)
  - `src/entities/PlayerController.ts` — Created (`IPlayerController`, `KinematicCharacterController`, `0.45m` autostep, edge `Space` jump, hold-to-aim, `KeyE` OBB hijack/safe exit, `teleportNear` collider propagation)
  - `src/entities/CrowdManager.ts` — Created (`ICrowdManager`, 80 instanced peds in 6 `InstancedMesh` draw calls, non-sensor `PEDESTRIAN` colliders, `STROLL`/`FLEE`/`RAGDOLL` FSM, sea-avoidance, `spawnFleeingPedestrian`)
  - `src/entities/RagdollSystem.ts` — Verified complete, no edits needed
- **Build status**: Not executed (`run_command` prohibited; manually audited against `tsconfig.json` & Rapier `0.21.0` `.d.ts`)
- **Pending issues**: Orchestrator/M6/M7 to run `npm run typecheck`, `npm run build`, and Playwright E2E suite.

## Quality Status
- **Build/test result**: Pending external run (`run_command` prohibited)
- **Lint status**: Manually audited for `strict`, `verbatimModuleSyntax`, `noUnusedLocals`, `noUnusedParameters`
- **Tests added/modified**: None (outside exclusive write scope)

## Artifact Index
- `/Users/parth/code/mtown/src/entities/CameraRig.ts`
- `/Users/parth/code/mtown/src/entities/PlayerController.ts`
- `/Users/parth/code/mtown/src/entities/RagdollSystem.ts`
- `/Users/parth/code/mtown/src/entities/CrowdManager.ts`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m5_rec2/handoff.md`
