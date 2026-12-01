# BRIEFING — 2026-11-28T17:34:00Z

## Mission
Design exact, self-consistent TypeScript contracts for `src/core/types.ts` and `src/main.ts` stub for Milestone M1 (`scaffold_and_map`).

## 🔒 My Identity
- Archetype: Explorer (Read-Only Investigation)
- Roles: Investigation, Synthesis
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_3`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M1 (`scaffold_and_map`)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement project source code
- Write deliverables only inside `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_3/`
- Zero circular dependencies between `src/core/types.ts` and any module
- Reconcile types across `build-osm-chunks.ts`, `core/*`, `world/*`, `vehicles/*`, `entities/*`, `combat/*`, `ui/HUD`, `window.__MTOWN_DEBUG__`

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: `2026-11-28T17:34:00Z`

## Investigation State
- **Explored paths**: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `survey_2/handoff.md`, `survey_3/handoff.md`, `survey_1/BRIEFING.md`, `orchestrator_main/BRIEFING.md`, `data/`
- **Key findings**:
  - `PROJECT.md` locks `LAT0 = 18.9400`, `LON0 = 72.8230`, `EARTH_RADIUS_M = 6378137`, `CHUNK_SIZE = 250` (superseding `survey_2`'s `18.9380` draft).
  - Resolved differences across `PROJECT.md`, `survey_2`, and `survey_3`: `Vec3Tuple = [number, number, number]` (mutable tuple for compatibility), `WeaponSlot` + `WeaponId` alias, `LoadedVehicleAsset.bodyMesh: THREE.Object3D`, `ChunkData` with `holes?`, `landmarkId?`, `roads[].oneway`, `landPolygons`, and `MTownDebugState` with all lighting/world/assets/player/traffic/crowds/combat/police fields.
  - Leaf-module architecture (`types.ts` uses `import type` only for `three`/`rapier3d-compat`, zero imports from `src/*`, interface-based `I*` contracts) guarantees zero circular dependencies.
  - Pure erasable TS in `types.ts` + `"allowImportingTsExtensions": true` (or `tsx`) lets `scripts/build-osm-chunks.ts` import constants/schemas directly.
- **Unexplored areas**: Exact installed `@dimforge/rapier3d-compat` `.d.ts` namespace export shape (`import type RAPIER` vs `import type * as RAPIER`), to be verified upon `npm install` in M1.

## Key Decisions Made
- Completed full reconciliation and drafted complete `src/core/types.ts` and `src/main.ts` M1 stub specifications.

## Artifact Index
- `DISPATCH.md` — Initial dispatch log
- `BRIEFING.md` — Persistent situational awareness
- `progress.md` — Liveness heartbeat
- `handoff.md` — Final 5-component analysis & TypeScript contract specification
