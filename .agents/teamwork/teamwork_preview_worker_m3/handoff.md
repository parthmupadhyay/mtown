# Handoff Report — M3 World & Coastline (`src/world/*`) Implementation

**Type:** Hard Handoff  
**Agent:** `teamwork_preview_worker_m3`  
**Milestone:** M3 (`world_and_coastline`)

---

## 1. Observation

- **Repository & Config State Inspected:**
  - `tsconfig.json` (lines 1–21): `"strict": true`, `"isolatedModules": true`, `"verbatimModuleSyntax": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"moduleResolution": "bundler"`.
  - `src/core/types.ts` (lines 1–687): Verified locked constants (`CHUNK_SIZE = 250`, `SEA_LEVEL_Y = -1.5`, `SEAWALL_HEIGHT_M = 1.1`), `CollisionGroup`, `makeCollisionGroups`, `worldToChunk`, `chunkKey`, `IEngine`, `IPhysicsWorld`, `SharedWorldMaterials`, `IChunkStreamer`, `IOceanAndCoast`, `IPropsInstancer`. Note: `src/core/` currently contains only `types.ts` (M2 runtime files are not present yet).
  - `node_modules/@types/three` (`0.187.0`): Verified `BufferGeometryUtils.d.ts:15` (`mergeGeometries(geometries: BufferGeometry[], useGroups?: boolean): BufferGeometry`), `ShapeUtils.d.ts:24` (`triangulateShape(contour: Vector2Like[], holes: Vector2Like[][]): number[][]`), `ExtrudeGeometry.d.ts`, `MeshStandardMaterial.d.ts`, `FogExp2.d.ts`, `Fog.d.ts`, `InterleavedBufferAttribute.d.ts`, and `BufferGeometry.d.ts:265`.
  - `node_modules/@dimforge/rapier3d-compat/dist/`: Verified `ColliderDesc.trimesh`, `ColliderDesc.cuboid`, `TriMeshFlags.FIX_INTERNAL_EDGES = 144`, `TriMeshFlags.MERGE_DUPLICATE_VERTICES`, `RigidBodyDesc.fixed()`, and `World.removeRigidBody(body)`.
  - `public/map-chunks/`: Inspected `manifest.json` (82 chunks, `spawnPoint: { x: 52.13, y: 0, z: -249.21 }`), `seawall.json` (342 points, Chowpatty transition at point 98), `chunk_0_0.json`, `chunk_1_0.json` (Wankhede Stadium with oval hole), `chunk_-1_4.json` (Air India), `chunk_-3_6.json`, and `chunk_-5_-7.json` (Chowpatty).

- **Files Created (Exclusive Write Scope):**
  1. `/Users/parth/code/mtown/src/world/ProceduralTextures.ts` (266 lines)
  2. `/Users/parth/code/mtown/src/world/OceanAndCoast.ts` (930 lines)
  3. `/Users/parth/code/mtown/src/world/PropsInstancer.ts` (541 lines)
  4. `/Users/parth/code/mtown/src/world/ChunkStreamer.ts` (1233 lines)

---

## 2. Logic Chain

1. **Zero-Network Procedural Textures (`src/world/ProceduralTextures.ts`):**
   - `createProceduralTextures()` synthesizes 6 `THREE.CanvasTexture` assets (`artDecoFacade`, `buildingWindowsMap`, `buildingWindowsEmissive`, `roadAsphalt`, `promenadeTile`, `glowHalo`) using `HTMLCanvasElement` and deterministic LCG PRNGs with zero external URLs.
   - `artDecoFacade` uses near-white plaster (`#f2f0eb`) so per-vertex `building.colorHex` tints buildings cleanly; `buildingWindowsMap` leaves mullions transparent (`clearRect`) with dark glass panes (`#1b2633`) for crisp `alphaTest = 0.5` cutout over plaster; `buildingWindowsEmissive` lights ~65% of panes in warm amber/ivory for Sunset/Night emission.

2. **Coastline, Animated Arabian Sea & Sea Detection (`src/world/OceanAndCoast.ts`):**
   - `OceanAndCoast` implements `IOceanAndCoast` using only `src/core/types.ts` contracts.
   - `createOceanMesh()` mounts a `6000m × 6000m` (`96 × 96` segments) animated `ShaderMaterial` plane at `y = SEA_LEVEL_Y (-1.5)` with `uTime`, `uSunDir`, `uSunColor`, `uWaterColor`, `uDeepColor`, `uFogColor`, and `uFogDensity` synced zero-alloc in `update()`.
   - `createSeawallMeshAndCollider()` extrudes a `0.8m` wide (`y = -0.5..1.1m`) concrete seawall mesh + `WORLD_SEAWALL` Rapier `trimesh` (`TriMeshFlags.FIX_INTERNAL_EDGES`) strictly along `!isChowpatty` runs so Chowpatty Beach remains unobstructed.
   - `createPromenadeMesh()` builds the `y = 0.05m` promenade strip using `engine.materials.sidewalkConcrete` (never disposed on `dispose()`).
   - `createChowpattyBeachMeshAndCollider()` extrudes a sloped sandy beach (`+1.5m @ y=0.05m -> +1.0m @ y=0.25m -> 0.0m @ y=0.15m -> -14.0m @ y=-0.65m -> -28.0m @ y=-1.8m`) with matching `WORLD_GROUND` `trimesh` collider so vehicles driving into Chowpatty surf naturally cross `y < -1.2m`.
   - `isOverSea(x, z)` performs zero-allocation closest-segment projection along `seawall.points` (extending tangents at indices `0` and `n - 2`) and tests `(x - px) * nx + (z - pz) * nz < -0.25`.

3. **6-Draw-Call Instanced Coastal Props (`src/world/PropsInstancer.ts`):**
   - `PropsInstancer` implements `IPropsInstancer` with **strictly 6 `InstancedMesh`es**, all `castShadow = false` and `receiveShadow = false`:
     1. `poleMesh` (`~232` instances at `22m` spacing along `seawall.json`, rotated `atan2(nx, nz)` so davit arms extend landward).
     2. `bulbMesh` (uses `engine.materials.streetLightBulb` directly so Day/Sunset/Night lighting drives bulb glow; never disposed on `dispose()`).
     3. `haloMesh` (crossed quad geometry with additive `glowHalo` map whose `opacity` tracks `streetLightBulb.emissiveIntensity` zero-alloc in `update()`).
     4. `tetrapodMesh` (`350` 4-legged tetrahedral concrete tetrapods along `!isChowpatty` seawall).
     5. `palmTrunkMesh` & 6. `palmFrondMesh` (coastal palms along Chowpatty and promenade edge).

4. **Dynamic 3×3 Streaming, Merging & Strict Land Colliders (`src/world/ChunkStreamer.ts`):**
   - `ChunkStreamer` implements `IChunkStreamer` plus `getBuildingMeshesCount(): number`.
   - `init()` fetches `/map-chunks/{manifest,road_graph,seawall,pedestrian_paths}.json` in parallel, defensively configures `engine.materials` (`map`, `emissiveMap`, `vertexColors`, `alphaTest`, `polygonOffset`, `needsUpdate = true`), and awaits initial 3×3 mount around `manifest.spawnPoint`.
   - `streamAround()` cancels stale async chunk mounts via `desiredKeys` checks after `await`, unloads out-of-range chunks by disposing only `mesh.geometry` (**never** `engine.materials.*`) and calling `world.removeRigidBody()`, and emits `CHUNK_LOADED` / `CHUNK_UNLOADED`.
   - `mountChunk()` normalizes all sub-geometries (`toNonIndexed()`, uniform `['position', 'normal', 'uv']` or `['position', 'normal', 'uv', 'color']`) before `mergeGeometries()`, yielding `<= 5` draw calls per chunk (`roadAsphalt`, `sidewalkConcrete`, `artDecoFacade`, `buildingWindows`, `parkGround`) plus `1` `stadiumFloodlight` mesh in `chunk_1_0` for Wankhede Stadium's 4 floodlight heads (alongside stepped/crowned silhouettes for `air_india`, `trident`, `oberoi`, and Wankhede's infield turf).
   - `buildChunkPhysics()` creates `WORLD_GROUND` colliders strictly from `chunk.landPolygons` (fast `cuboid(125, 0.25, 125)` for full `250×250` squares, `ShapeUtils.triangulateShape` 0.5m slab `trimesh` with fresh `THREE.Vector2` arrays + `+Y` winding guard + `TriMeshFlags.FIX_INTERNAL_EDGES` for coastal clipped chunks, and **none** when `landPolygons` is empty) plus a `WORLD_BUILDING` `trimesh` per chunk.

---

## 3. Caveats

- **No Command Execution (`run_command` prohibited):** `npm run typecheck`, `npm run build`, and `npm test` could not be executed in this worker session. All TypeScript types, Three.js (`0.187.0`), and Rapier (`0.21.0`) signatures were manually verified against `tsconfig.json` and `node_modules/` `.d.ts` files.
- **M2 Core Files Pending:** Because `src/core/` currently only contains `types.ts`, end-to-end integration and runtime WebGL verification depend on M2 (`Engine`, `PhysicsWorld`, `EventBus`) and `GameApp` wiring.
- **Optional Constructor Parameter:** `OceanAndCoast`, `PropsInstancer`, and `ChunkStreamer` all accept `textures?: WorldProceduralTextures` as an optional second constructor argument so callers can share a single `createProceduralTextures()` instance or instantiate without it.

---

## 4. Conclusion

Milestone M3 (`src/world/{ProceduralTextures,OceanAndCoast,PropsInstancer,ChunkStreamer}.ts`) is fully implemented and strictly adheres to `src/core/types.ts`, `PROJECT.md`, and `explorer_m3/handoff.md` specifications. Ready for M4/M6 integration and build/typecheck verification.

---

## 5. Verification Method

Once M2 and `GameApp` wiring are in place, verify independently via:
1. **Typecheck & Production Build:**
   - `npm run typecheck` (must exit `0` with `"strict": true` and `"verbatimModuleSyntax": true`)
   - `npm run build` (must exit `0` with zero build errors)
2. **Code Inspection Checks:**
   - Confirm `src/world/` imports only from `three`, `three/examples/jsm/utils/BufferGeometryUtils.js`, `@dimforge/rapier3d-compat` (`import type`), `../core/types`, and `./ProceduralTextures`.
   - Confirm `PropsInstancer.ts` creates strictly 6 `InstancedMesh`es (`castShadow = false`) and `ChunkStreamer.ts` never calls `material.dispose()` on `engine.materials.*`.
   - Confirm `ChunkStreamer.buildChunkPhysics()` creates zero `WORLD_GROUND` colliders when `data.landPolygons.length === 0`.
3. **Runtime WebGL / Playwright Verification (`npm test`):**
   - `window.__MTOWN_DEBUG__.getState().world` reports `activeChunks > 0`, `hasOcean === true`, `hasSeawall === true`, `buildingMeshes > 0`, `streetlightInstances > 150`.
   - Time-of-day cycling (`T`) increases `lighting.streetlightEmissive`, `lighting.windowEmissive`, and `lighting.floodlightEmissive` in `NIGHT` above `DAY`, and `PropsInstancer` halos illuminate along the Marine Drive curve.
   - Driving/placing a vehicle past the seawall or Chowpatty surf drops below `y = -1.2m` (no ocean floor collider) and triggers splash reset.
   - Total `renderer.info.render.calls < 150` under full active simulation.
