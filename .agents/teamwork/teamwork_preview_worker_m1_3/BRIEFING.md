# BRIEFING — 2026-11-28T18:04:43Z

## Mission
Remediate all M1 Review & Challenge findings across `scripts/build-osm-chunks.ts`, `tsconfig*.json`, `package.json`, `src/core/types.ts`, `src/main.ts`, and `tests/e2e/smoke.spec.ts`.

## 🔒 My Identity
- Archetype: implementer / qa
- Roles: implementer, qa, specialist
- Working directory: /Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m1_3
- Original parent: 50d663e7-5f96-4b6f-9240-a511a479f0d2
- Milestone: M1 (`scaffold_and_map`)

## 🔒 Key Constraints
- NEVER call `run_command`! Subagent `run_command` triggers blocked unsandboxed prompts. Make all edits via `view_file`, `replace_file_content`, `write_to_file` ONLY.
- Only edit files in Exclusive Write Scope: `scripts/build-osm-chunks.ts`, `tsconfig.json`, `tsconfig.node.json`, `package.json`, `src/core/types.ts`, `src/main.ts`, `tests/e2e/smoke.spec.ts` (plus own workspace files).
- DO NOT CHEAT / genuine implementations only.

## Current Parent
- Conversation ID: 50d663e7-5f96-4b6f-9240-a511a479f0d2
- Updated: 2026-11-28T18:10:00Z

## Task Summary
- **What to build**: M1 remediation fixes for OSM polygon clipping spikes, artifact verification, Wankhede/Brabourne override, sidewalk stubs, spawn yaw, TS browser/node config split, Rapier/vehicle/crowd/debug contracts, WebGL2 readiness flag, and smoke test hardening.
- **Success criteria**: Parent runs `npm run build-map && npm run typecheck && npx tsc --noEmit && npm run build && npm test` with exit 0.
- **Interface contracts**: `/Users/parth/code/mtown/PROJECT.md`, `/Users/parth/code/mtown/src/core/types.ts`
- **Code layout**: `/Users/parth/code/mtown/PROJECT.md`

## Change Tracker
- **Files modified**:
  - `scripts/build-osm-chunks.ts` — Fixed 180° collinear boundary spikes in `stripDegenerateVertices`/`cleanClippedRings`, expanded `verifyEmittedMapArtifacts` across all chunks + sea-chunk assertions, restricted `wankhede` to `rel/7432173` and `way/511774434`, filtered sidewalk stubs `< 12m`, computed `spawnPoint.yaw` via `Math.atan2(-dx, -dz)`.
  - `tsconfig.json` — Scoped strictly to browser `src/` (`types: ["vite/client"]`, no `erasableSyntaxOnly`).
  - `tsconfig.node.json` — Created Node/test/config TS config (`erasableSyntaxOnly: true`, `types: ["node"]`).
  - `package.json` — Updated `typecheck` to run both `tsc --noEmit` and `tsc -p tsconfig.node.json --noEmit`.
  - `src/core/types.ts` — Updated `IPhysicsWorld` (`solid`, `castRayAndGetNormal`), `IVehicleController` (`setControls`, `setPlayerControlled`, `getChassisCollider`, `getWheelTransforms`), `ICrowdManager` (`applyBulletImpact`), `MTownDebugState.world.buildingMeshes`.
  - `src/main.ts` — Initialized `buildingMeshes: 0`, added `canvas.dataset.webglReady = gl ? 'true' : 'false'`.
  - `tests/e2e/smoke.spec.ts` — Verified `canvas.dataset.webglReady === 'true'` before `getContext`, checked `COLOR_CLEAR_VALUE`, fetched `pedestrian_paths.json` and `manifest.chunks[0].file`, tightened external URL origin check.
- **Build status**: Pending parent session execution (`run_command` prohibited in subagent).
- **Pending issues**: None in code/config; parent must run `npm run build-map` to regenerate `public/map-chunks/*` and run verification commands.

## Quality Status
- **Build/test result**: Pending parent execution
- **Lint status**: Verified types/imports manually via `view_file`
- **Tests added/modified**: `tests/e2e/smoke.spec.ts`

## Key Decisions Made
- Added `findRingSelfIntersectionIndex` alongside `findSelfIntersectionIndex` because the existing helper only checked open polylines and would miss closing-edge intersections on closed `landPolygons` rings.
- Used `distToPolygonBoundary2D(curr, landDomain) <= 0.15` alongside `pointInPolygon` to account for `round2` (0.01m) vertex quantization along `landDomain` edges.
- Created `tsconfig.node.json` extending `./tsconfig.json` so DOM + Node types work cleanly for `tests/e2e` while keeping `src/` pure browser.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m1_3/DISPATCH.md` — Dispatch log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m1_3/progress.md` — Heartbeat log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m1_3/handoff.md` — Final 5-component handoff
