## 2026-11-28T18:19:35Z

Sender: 50d663e7-5f96-4b6f-9240-a511a479f0d2

You are M3 World & Coastline Explorer (`teamwork_preview_explorer_m3`).
Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m3`
Project root: `/Users/parth/code/mtown`

CRITICAL CONSTRAINT: **NEVER call `run_command`**. Use `view_file`, `grep_search`, `list_dir`, `find_by_name` only.

MANDATORY READS:
- `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`
- `/Users/parth/code/mtown/PROJECT.md`
- `/Users/parth/code/mtown/src/core/types.ts`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2/handoff.md`

Your Mission (Read-Only Investigation):
Inspect `public/map-chunks/{manifest,seawall,pedestrian_paths,chunk_0_0,chunk_-1_4,chunk_1_0}.json` and `node_modules/three/` (`mergeGeometries` in `BufferGeometryUtils.d.ts`, `ShapeUtils.triangulateShape`, `InstancedMesh`) to specify exact implementation details for Milestone M3 (`src/world/{ProceduralTextures,OceanAndCoast,PropsInstancer,ChunkStreamer}.ts`):
1. `ProceduralTextures.ts`: Offline `HTMLCanvasElement` procedural textures (zero network calls): Art Deco plaster + subtle horizontal banding, lit window grid texture (`emissiveMap` driven by `buildingWindows.emissiveIntensity`), dashed asphalt road texture, promenade tiling.
2. `OceanAndCoast.ts`: Animated Arabian Sea plane (`y = -1.5m`) with custom vertex/fragment `ShaderMaterial` (`uTime`, `uSunDir`, `uSunColor`, `uWaterColor`, `uFogColor`, `uFogDensity`), continuous concrete seawall mesh + Rapier `WORLD_SEAWALL` collider (`y = 0` to `1.1m`) + western promenade walkway (`~8–9m` landward of seawall at `y = 0.05m`), and Girgaon Chowpatty sandy beach curve (`isChowpatty` points sloped `y = 0.25m` to `-1.8m` on seaward side with sloped collider or clean transition). Verify `isOverSea(x, z)` uses seawall spline!
3. `PropsInstancer.ts`: Queen's Necklace streetlights every ~22m along `seawall.json` (pole `InstancedMesh` + orange emissive bulb `InstancedMesh` + optional additive glow halo `InstancedMesh`), ~350 coastal 4-legged tetrapods (`InstancedMesh` tucked seaward of seawall), and optional coastal palms (`InstancedMesh`). Strictly 5–6 draw calls total!
4. `ChunkStreamer.ts`: Dynamic 3×3 chunk streaming around player (`load` + `unload` disposing chunk `BufferGeometry` + removing Rapier chunk colliders, NEVER disposing shared global materials). Merge static geometry (`mergeGeometries` with non-indexed conversion + matching attributes!) per shared material per chunk so each chunk uses `<= 4–5` draw calls! Implement landmark silhouette details (Air India stepped crown, Trident/Oberoi towers, Wankhede `rel/7432173` stadium bowl + 4 tall `~60m` floodlight pylons using `materials.stadiumFloodlight`). Build `WORLD_GROUND` colliders strictly from `chunk.landPolygons` (fast cuboid for full 250×250, `ShapeUtils.triangulateShape` thin 0.5m slab trimesh for clipped coastal chunks, NONE when `landPolygons` is empty so vehicles drop into the Arabian Sea!). Track `buildingMeshes` count accurately for `MTownDebugState.world`.

Deliverables:
- Write `progress.md` and `handoff.md` in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m3/`.
- Send concise summary + `handoff.md` path to `50d663e7-5f96-4b6f-9240-a511a479f0d2`.
