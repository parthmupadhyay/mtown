# BRIEFING — 2026-11-28T18:25:00Z

## Mission
Verify exact installed library APIs in `node_modules/` and produce an implementation-ready blueprint for Milestone M2 (`src/core/{EventBus,InputManager,PhysicsWorld,Engine,AssetLoader}.ts`, plus `src/main.ts` bootstrap notes).

## 🔒 My Identity
- Archetype: Explorer
- Roles: Investigator, Synthesizer
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m2`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M2 (`core_and_asset_loader`)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement source code
- NEVER call `run_command` — use `view_file`, `grep_search`, `list_dir`, `find_by_name` only
- Write deliverables (`progress.md`, `handoff.md`, `BRIEFING.md`, `DISPATCH.md`) only in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m2/`

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: `2026-11-28T18:25:00Z`

## Investigation State
- **Explored paths**: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/core/types.ts`, `src/main.ts`, `src/vite-env.d.ts`, `public/models/manifest.json`, `public/map-chunks/manifest.json`, `tests/e2e/smoke.spec.ts`, `node_modules/@dimforge/rapier3d-compat/dist/*`, `node_modules/three/*`, `node_modules/@types/three/*`
- **Key findings**:
  1. `three@0.187.0` removed `PCFSoftShadowMap` (logs console warn and falls back to `PCFShadowMap`); use `THREE.PCFShadowMap`!
  2. Rapier `0.21.0` `World.castRay`/`castRayAndGetNormal` accept `filterExcludeCollider` natively in WASM (zero closure alloc) and require non-zero upper-16 membership bits in `filterGroups` (`>>> 0` normalization needed if callers pass 16-bit category masks).
  3. `tsconfig.json` enforces `"strict": true` + `"verbatimModuleSyntax": true` + `"noUnusedLocals": true`.
  4. `InputManager` needs dual render/fixed edge buffers (`setPhase('fixed'|'render')` + `endFixedStep()`) to avoid dropped keys on >60Hz monitors or double-triggers on multi-substep frames.
  5. `AssetLoader` procedural wheel cylinders must call `geometry.rotateZ(Math.PI / 2)` at geometry construction so M4 wheel `quaternion` updates don't wipe out the axle orientation.
- **Unexplored areas**: None within M2 scope.

## Key Decisions Made
- Recommend `THREE.PCFShadowMap` over deprecated `PCFSoftShadowMap` to prevent Three.js r187 console warnings.
- Recommend `BufferGeometry.rotateZ(Math.PI / 2)` on procedural wheel cylinders + vertex-colored `mergeGeometries` for procedural vehicle bodies.
- Recommend normalizing 16-bit `filterGroups` in `PhysicsWorld.castRay`/`castRayAndGetNormal`.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m2/DISPATCH.md` — Dispatch message log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m2/BRIEFING.md` — Working memory
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m2/progress.md` — Liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m2/handoff.md` — Final M2 blueprint report
