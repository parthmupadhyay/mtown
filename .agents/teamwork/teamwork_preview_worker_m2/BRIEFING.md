# BRIEFING — 2026-11-28T18:30:00Z

## Mission
Implement Milestone M2 (`core_and_asset_loader`): `EventBus.ts`, `InputManager.ts`, `PhysicsWorld.ts`, `Engine.ts`, and `AssetLoader.ts` under `/Users/parth/code/mtown/src/core/`.

## 🔒 My Identity
- Archetype: Worker (implementer, qa)
- Roles: implementer, qa
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m2`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M2 (`core_and_asset_loader`)

## 🔒 Key Constraints
- NEVER call `run_command`. File tools only.
- Exclusive write scope: `src/core/{EventBus,InputManager,PhysicsWorld,Engine,AssetLoader}.ts`. Do NOT modify `src/core/types.ts` or `src/main.ts`.
- `tsconfig.json`: `strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`.
- Three.js r187: use `THREE.PCFShadowMap` (NEVER `PCFSoftShadowMap`).
- Zero heap allocations in `Engine.update()` / `fixedUpdate()`.
- Zero external runtime network requests; manifest + GLB magic `0x46546C67` guard in `AssetLoader`.

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: 2026-11-28T18:30:00Z

## Task Summary
- **What to build**: `EventBus.ts`, `InputManager.ts`, `PhysicsWorld.ts`, `Engine.ts`, `AssetLoader.ts`
- **Success criteria**: Full adherence to `src/core/types.ts` contracts, `explorer_m2/handoff.md` verified APIs, strict TS compliance, zero warnings/allocs.
- **Interface contracts**: `/Users/parth/code/mtown/src/core/types.ts`, `/Users/parth/code/mtown/PROJECT.md`
- **Code layout**: `/Users/parth/code/mtown/PROJECT.md` § Code Layout

## Key Decisions Made
- Implemented dual fixed/render edge-trigger sets in `InputManager` with `setPhase('fixed' | 'render')`, `endFixedStep()`, and drag-move fallback.
- Normalized 16-bit raycast masks in `PhysicsWorld` via `normalizeRayFilterGroups` (`>>> 0`) and used native Rapier `filterExcludeCollider`.
- Configured `Engine` with `THREE.PCFShadowMap`, texel-snapped `±75m` directional shadows, all 9 `SharedWorldMaterials`, and instant `KeyT` + gradual Queen's Necklace Day/Sunset/Night cycle.
- Baked `geom.rotateZ(Math.PI / 2)` into `AssetLoader` procedural wheel cylinders so local `+X` is the axle, and merged body boxes with linear vertex colors.

## Change Tracker
- **Files modified**:
  - `src/core/EventBus.ts` — Typed pub/sub with indexed `emit()` loop and `emitDepth` deferred removal guard.
  - `src/core/InputManager.ts` — Dual fixed/render edge sets, pointer lock + drag fallback, `contextmenu` suppression, blur reset.
  - `src/core/PhysicsWorld.ts` — Rapier compat init, `EventQueue(true)`, scratch `Ray`, `normalizeRayFilterGroups`, `castRay`/`castRayAndGetNormal`.
  - `src/core/Engine.ts` — Three.js r187 `PCFShadowMap`, `±75m` texel-snapped shadows, 9 `SharedWorldMaterials`, Day/Sunset/Night cycle + `KeyT` snap, 60Hz fixed loop.
  - `src/core/AssetLoader.ts` — Manifest + `0x46546C67` GLB guard, `SkeletonUtils.clone` + `AnimationMixer`, tint overrides, procedural vehicles (`3` wheels for rickshaw, `4` otherwise) & humanoids.
- **Build status**: Pending parent execution of `npm run typecheck && npm run build`.
- **Pending issues**: None within worker scope.

## Quality Status
- **Build/test result**: Pending parent execution (`run_command` prohibited in worker).
- **Lint status**: Audited manually for `strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`.
- **Tests added/modified**: N/A (parent / E2E suite).

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m2/DISPATCH.md` — Dispatch record
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m2/progress.md` — Progress & heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m2/handoff.md` — Final 5-component handoff
