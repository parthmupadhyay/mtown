# BRIEFING — 2026-11-28T18:24:00Z

## Mission
Specify exact implementation details for Milestone M3 (`src/world/{ProceduralTextures,OceanAndCoast,PropsInstancer,ChunkStreamer}.ts`) via read-only inspection of `public/map-chunks/*`, `src/core/*`, `scripts/build-osm-chunks.ts`, and `node_modules/three/`.

## 🔒 My Identity
- Archetype: Teamwork explorer (`teamwork_preview_explorer_m3`)
- Roles: Read-only investigation & synthesis
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m3`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M3 (`world_and_coastline`)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement source code
- NEVER call `run_command` (use `view_file`, `grep_search`, `list_dir`, `find_by_name` only)
- Write deliverables (`progress.md`, `handoff.md`) in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m3/`

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: 2026-11-28T18:24:00Z

## Investigation State
- **Explored paths**: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `src/core/types.ts`, `src/main.ts`, `package.json`, `tsconfig.json`, `vite.config.ts`, `scripts/build-osm-chunks.ts`, `public/map-chunks/{manifest,seawall,pedestrian_paths,chunk_0_0,chunk_-1_4,chunk_1_0,chunk_-1_5,chunk_-1_6,chunk_-2_5,chunk_-5_-7,chunk_-3_6,chunk_-7_-8,chunk_-1_-5,chunk_-1_-8}.json`, `node_modules/{three,@types/three,@dimforge/rapier3d-compat}`
- **Key findings**:
  - `three@^0.187.0` `mergeGeometries` requires identical index presence (`toNonIndexed()`) and identical attribute key sets (`position`, `normal`, `uv`, plus `color` if `vertexColors`).
  - `ExtrudeGeometry` extrudes along `+Z` from `THREE.Shape` `(x, y)` and calls `ShapeUtils.isClockWise`; mapping `[x, -z]` into `Shape` + `rotateX(-Math.PI/2)` maps correctly to `(worldX, +Y, worldZ)` with `det=+1`.
  - `ShapeUtils.triangulateShape` mutates `contour`/`holes` via `removeDupEndPts`; top-face `+Y` normals for Rapier `trimesh` require checking 2D `(x,z)` orientation and swapping `(b,c)` when `> 0`, using `TriMeshFlags.FIX_INTERNAL_EDGES` (`144`).
  - `seawall.json` has 342 points (~15m spacing), `isChowpatty: true` for northern 98 points (`unprojectLat(z) >= 18.948`) and `false` for Marine Drive + Nariman Point; landward normals `(nx, nz)` rotate >120 deg so `isOverSea(x, z)` must use closest seawall segment + dot product with `(nx, nz)` (ray-extending endpoints).
  - Landmarks verified: `air_india` (`chunk_-1_4`, `height: 105`), `trident` (`chunk_-1_5`, `height: 115`), `oberoi` (`chunk_-2_5`, `height: 70`), `wankhede` (`chunk_1_0`, `rel/7432173`, `height: 26`, 1 oval hole).
- **Unexplored areas**: None within M3 scope.

## Key Decisions Made
- Specify all 4 M3 files (`ProceduralTextures.ts`, `OceanAndCoast.ts`, `PropsInstancer.ts`, `ChunkStreamer.ts`) with exact Three.js v0.187.0 / Rapier v0.21.0 signatures, TS strict compliance, zero-alloc `update()`, and draw-call budget verification.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m3/DISPATCH.md` — Dispatch log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m3/progress.md` — Liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m3/handoff.md` — Final 5-component report
