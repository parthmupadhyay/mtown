# Handoff Report — M3 World & Coastline (`src/world/*`) Specification

**Core Findings:** Milestone M3 (`ProceduralTextures.ts`, `OceanAndCoast.ts`, `PropsInstancer.ts`, `ChunkStreamer.ts`) can render Mumbai's Marine Drive (82 offline chunks, 342 seawall spline points, 4 landmarks, animated Arabian Sea, ~230 Queen's Necklace streetlights, ~350 tetrapods, and Chowpatty Beach) in **~55–66 total draw calls** (including shadow pass) with zero external network requests, zero heap allocations in `update()`, and exact sea-dropoff physics by: (1) synthesizing all textures via offline `HTMLCanvasElement` + `THREE.CanvasTexture`, (2) deriving `isOverSea(x, z)` and coastal meshes directly from `seawall.json`'s curving polyline + landward normals `(nx, nz)`, (3) keeping `PropsInstancer` at strictly 6 `InstancedMesh` draw calls (`castShadow = false`) using `engine.materials.streetLightBulb`, and (4) merging chunk static geometry per shared material with `toNonIndexed()` + uniform attributes (`position`, `normal`, `uv`, `color`) while constructing `WORLD_GROUND` colliders strictly from `chunk.landPolygons`.

---

## 1. Observation

### 1.1 Workspace, TypeScript & Installed Dependency Versions
- **`package.json`** (lines 14–24):
  - Runtime: `"three": "^0.187.0"`, `"@dimforge/rapier3d-compat": "^0.21.0"`.
  - Dev: `"typescript": "^7.0.2"`, `"vite": "^8.4.0"`, `"@types/three": "^0.187.0"`.
- **`tsconfig.json`** (lines 1–21):
  - `"strict": true`, `"isolatedModules": true`, `"verbatimModuleSyntax": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"moduleResolution": "bundler"`, `"allowImportingTsExtensions": true`, `"include": ["src"]`.
- **`src/core/types.ts`** (lines 11–20, 56–73, 123–211, 302–345, 387–410, 621–629):
  - Constants: `CHUNK_SIZE = 250`, `SEA_LEVEL_Y = -1.5`, `SPLASH_RESET_THRESHOLD_Y = -1.2`, `SEAWALL_HEIGHT_M = 1.1`.
  - Collision groups (`CollisionGroup`): `WORLD_GROUND = 1 << 0`, `WORLD_BUILDING = 1 << 1`, `WORLD_SEAWALL = 1 << 2`, `VEHICLE_CHASSIS = 1 << 3`, `PLAYER_BODY = 1 << 4`, `PEDESTRIAN = 1 << 5`, `PROJECTILE = 1 << 6`. Packed via `makeCollisionGroups(membership, filter)`.
  - `SharedWorldMaterials` (lines 302–312): `roadAsphalt`, `sidewalkConcrete`, `artDecoFacade`, `buildingWindows`, `parkGround`, `streetLightBulb`, `stadiumFloodlight`, `vehicleHeadlight`, `vehicleHeadlightBeam`.
  - M3 interface contracts: `IChunkStreamer` (lines 387–396), `IOceanAndCoast` (lines 398–404), `IPropsInstancer` (lines 406–409), `MTownDebugState['world']` (lines 621–629: `activeChunks`, `hasOcean`, `hasSeawall`, `buildingMeshes`, `streetlightInstances`, `roadNodeCount`, `roadEdgeCount`).
  - Events: `CHUNK_LOADED` / `CHUNK_UNLOADED` (`{ key, cx, cz }`, lines 247–248).
- Note on M2 status: `src/core/` currently contains only `src/core/types.ts` (M2 worker is being dispatched concurrently; M3 should depend solely on `src/core/types.ts` interfaces `IEngine`, `IPhysicsWorld`, `SharedWorldMaterials`, etc.).

### 1.2 Empirical Observations of `public/map-chunks/*` & `scripts/build-osm-chunks.ts`
- **`public/map-chunks/manifest.json`** (lines 2–24, 683–688):
  - Bounds: `minCx: -7, maxCx: 2, minCz: -8, maxCz: 7`, `minX: -1600, maxX: 750, minZ: -1850, maxZ: 2000`.
  - `spawnPoint`: `{ x: 52.13, y: 0, z: -249.21, yaw: 0.2842 }`.
  - `chunks`: **82** non-empty chunk entries (`key: "${cx}_${cz}"`, `file: "chunk_${cx}_${cz}.json"`). Pure sea chunks (`-4_0`, `-2_0`, etc.) do **not** exist on disk.
  - `stats`: `roadNodeCount: 537`, `roadEdgeCount: 1048`, `seawallPointCount: 342`, `buildingCount: 857`.
- **`public/map-chunks/seawall.json`** (line 1) & `scripts/build-osm-chunks.ts` (lines 308–541):
  - **342 points** uniformly resampled at **~15m** arc-length spacing (`totalLen ≈ 5115m`).
  - Point 0: `{"x":-1535.57,"z":-1686.96,"nx":0.2845,"nz":-0.9587,"isChowpatty":true}` (NW Chowpatty).
  - Transition to Marine Drive (`isChowpatty: false`): occurs at `[-333.28, -885.9]` (`unprojectLat(z) < 18.948`, line 536 of `build-osm-chunks.ts`).
  - Point 341: `{"x":188.87,"z":1938.87,"nx":0.2451,"nz":-0.9695,"isChowpatty":false}` (Nariman Point SE tip).
  - Normals `(nx, nz)` point **landward** (`(+tz, -tx)`) and rotate >120° across the map (NE at Chowpatty, East along Marine Drive, North at Nariman Point tip). Zero self-intersections along centerline, `+10m` landward offset, and `-4m` seaward offset (lines 487–526).
- **`public/map-chunks/pedestrian_paths.json`** (line 1):
  - Contains `promenades` (1 stitched polyline from `[-482.28, 1584.62]` to `[-655.5, -1254.76]`), `plazas` (2 closed promenade/NCPA polygons), and `sidewalks` (filtered >= 12m).
- **Inspected Chunk Files:**
  - `chunk_0_0.json` (coastal clipped): 6 buildings (`height` 14–21), 2 oneway roads (`width: 10.5`, `lanes: 3`), 2 sidewalks (`width: 2.5`), `landPolygons` has 1 polygon (21 vertices clipped along seawall `x ≈ 77.85..93.33`).
  - `chunk_1_0.json` (full inland): 4 buildings including **`rel/7432173` (`landmarkId: "wankhede"`, `height: 26`, `colorHex: 13949149`)** with **1 hole** (32-vertex oval pitch spanning roughly `x ∈ [218, 359.5], z ∈ [48.7, 190.2]` inside outer ring `x ∈ [201, 384], z ∈ [18.7, 227.5]`). `landPolygons` is full 250×250 square `[[[250,0],[500,0],[500,250],[250,250]]]`.
  - `chunk_-1_4.json` (coastal clipped): 8 buildings including `rel/5317354` (1 courtyard hole) and **`way/358470268` (`landmarkId: "air_india"`, `height: 105`, `colorHex: 15262940`)**, 15-vertex footprint in `x ∈ [-133.73, -51.75], z ∈ [1200.3, 1285.66]`.
  - `chunk_-1_5.json` (coastal clipped): 8 buildings including **`way/753875938` (`landmarkId: "trident"`, `height: 115`, `colorHex: 15130579`)**.
  - `chunk_-2_5.json` (coastal clipped): 1 building **`way/753875937` (`landmarkId: "oberoi"`, `height: 70`, `colorHex: 14604235`)**.
  - `chunk_-3_6.json`: 0 buildings, 0 roads, 0 sidewalks, 1 small clipped `landPolygons` tip (`8` vertices).
  - `chunk_-7_-8.json` & `chunk_-5_-7.json`: Chowpatty coastal edge chunks with `landPolygons` clipped along the northern `isChowpatty: true` seawall points.

### 1.3 Verified Three.js (`0.187.0`) & Rapier (`0.21.0`) APIs in `node_modules/`
- **`mergeGeometries`** (`node_modules/three/examples/jsm/utils/BufferGeometryUtils.js`, lines 156–325; `.d.ts` line 15):
  - Signature: `mergeGeometries(geometries: BufferGeometry[], useGroups?: boolean): BufferGeometry` (returns `null` at runtime on failure).
  - Line 181: `if (isIndexed !== (geometry.index !== null))` — **all geometries must either be all-indexed or all non-indexed**.
  - Lines 190–214: **all geometries must have the exact same attribute names** (`attributesUsed.size === attributesCount`).
- **`ShapeUtils.triangulateShape`** (`node_modules/three/src/extras/ShapeUtils.js`, lines 50–112; `.d.ts` line 24):
  - Signature: `ShapeUtils.triangulateShape(contour: Vector2Like[], holes: Vector2Like[][]): number[][]`.
  - **Mutates input arrays** via `removeDupEndPts(contour)` and `holes.forEach(removeDupEndPts)` using `.equals()` (so pass `THREE.Vector2` instances, not plain `{x,y}` literals which lack `.equals()`!).
  - Returns `number[][]` (triples `[i0, i1, i2]` indexing into `[...contour, ...holes.flat()]`).
- **`ExtrudeGeometry`** (`node_modules/three/src/geometries/ExtrudeGeometry.js`, lines 74–166, 808–864):
  - Generates ONLY `position`, `normal`, and `uv` attributes (non-indexed, no `color` attribute).
  - Extrudes `THREE.Shape` `(x, y)` along `+Z` (`0 .. depth`), and automatically normalizes winding via `ShapeUtils.isClockWise`.
- **`ShaderMaterial`** (`node_modules/@types/three/src/materials/ShaderMaterial.d.ts`, lines 51, 107):
  - `fog: true` only injects fog uniforms if merged with `UniformsLib.fog`; for custom water shader, passing explicit `uFogColor` and `uFogDensity` (`FogExp2` formula: `exp(-pow(uFogDensity * depth, 2.0))`) avoids Three.js shader chunk coupling and updates cleanly in `update()`.
- **`InstancedMesh`** (`node_modules/@types/three/src/objects/InstancedMesh.d.ts`, lines 51, 58, 74, 96, 126, 150):
  - Constructor: `new THREE.InstancedMesh(geometry, material, count)`.
  - Must set `mesh.instanceMatrix.needsUpdate = true` (and `mesh.instanceColor.needsUpdate = true` if `setColorAt` is used), plus call `mesh.computeBoundingSphere()` after initial population.
- **`RAPIER.ColliderDesc.trimesh` & `TriMeshFlags`** (`node_modules/@dimforge/rapier3d-compat/dist/geometry/collider.d.ts` line 760, `shape.d.ts` line 185, `world.d.ts` lines 336, 350):
  - `RAPIER.ColliderDesc.trimesh(vertices: Float32Array, indices: Uint32Array, flags?: TriMeshFlags)`.
  - `RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES = 144` (combines `MERGE_DUPLICATE_VERTICES` + internal edge contact smoothing).
  - Cleanup: `world.removeCollider(collider, false)` (or `world.removeRigidBody(body)` which removes all attached colliders).

---

## 2. Logic Chain — Exact M3 Module Specifications

### 2.1 `src/world/ProceduralTextures.ts`
Zero runtime network calls; creates reusable `THREE.CanvasTexture` singletons via `document.createElement('canvas')` + `CanvasRenderingContext2D`:

```ts
export interface WorldProceduralTextures {
  artDecoFacade: THREE.CanvasTexture;
  buildingWindowsMap: THREE.CanvasTexture;
  buildingWindowsEmissive: THREE.CanvasTexture;
  roadAsphalt: THREE.CanvasTexture;
  promenadeTile: THREE.CanvasTexture;
  glowHalo: THREE.CanvasTexture;
  dispose(): void;
}
```

1. **`artDecoFacade` (`256×256`, `RepeatWrapping`, `SRGBColorSpace`):**
   - Base warm off-white plaster (`#f2f0eb` — kept near-white so per-vertex `building.colorHex` tints cleanly without darkening!).
   - Subtle stucco noise (deterministic LCG PRNG, ±8 brightness variation) + **subtle horizontal Art Deco banding** (light relief bands every ~64px + fine mortar lines every 32px) + `anisotropy = 4`.
2. **`buildingWindowsMap` & `buildingWindowsEmissive` (`256×256`, `RepeatWrapping`, `SRGBColorSpace`):**
   - Grid of `8 columns × 8 floors` per `256×256` tile (each tile maps to e.g. `24m wide × 28m tall`, so 1 floor = `3.5m`, 1 window bay = `3.0m`).
   - `buildingWindowsMap` (RGBA): transparent (`alpha = 0`) concrete spandrel/mullion borders (`~25%` margin around each pane) and dark reflective slate glass (`#1b2633`, `alpha = 255`) inside each rectangular window pane. Pair with `alphaTest = 0.5, transparent = false` on `materials.buildingWindows` so plaster facade shows cleanly between panes with full depth write and zero alpha sorting issues.
   - `buildingWindowsEmissive` (RGB): black (`#000000`) everywhere outside panes and on ~35% of panes (unlit rooms), and warm amber/gold/soft-ivory (`#ffd175`, `#ffe4a8`, `#ffb85c`, deterministic hash) on ~65% of panes. Set `materials.buildingWindows.emissive.setHex(0xffffff)` (or `0xffd584`) and `materials.buildingWindows.emissiveMap = textures.buildingWindowsEmissive`, so `Engine.ts` modulating `buildingWindows.emissiveIntensity` (`0.0 -> 0.65 -> 1.5`) turns the city skyline on smoothly at Sunset/Night!
3. **`roadAsphalt` (`256×256`, `RepeatWrapping`, `SRGBColorSpace`, `anisotropy = 8`):**
   - Dark weathered asphalt (`#2a2d33`) with deterministic aggregate grain (`±10`), subtle edge curb shading at `u = 0..0.04` and `u = 0.96..1.0`, solid/faint white shoulder lines at `u = 0.06` and `u = 0.94`, and **dashed white/yellow center line** along `v` at `u = 0.49..0.51` (dash `v ∈ [0.1, 0.55]`, gap `v ∈ [0.55, 1.0]`).
4. **`promenadeTile` (`256×256`, `RepeatWrapping`, `SRGBColorSpace`, `anisotropy = 4`):**
   - Warm Mumbai concrete paver pattern (`#b8b0a2` base with subtle terracotta/sandstone checker alternation and crisp 2px grout lines every 64px).
5. **`glowHalo` (`128×128`, `ClampToEdgeWrapping`, `SRGBColorSpace`):**
   - Radial canvas gradient (`rgba(255, 155, 45, 0.85)` center → `rgba(255, 120, 20, 0.3)` mid → `rgba(255, 90, 0, 0.0)` edge) for Queen's Necklace streetlight additive halos.

### 2.2 `src/world/OceanAndCoast.ts`
Implements `IOceanAndCoast` (`src/core/types.ts:398–404`). Constructor takes `(engine: IEngine, textures?: WorldProceduralTextures)`:

1. **Animated Arabian Sea (`y = SEA_LEVEL_Y = -1.5`):**
   - `PlaneGeometry(6000, 6000, 96, 96)` rotated `-Math.PI / 2` around `X`, centered at `(x = -1000, y = -1.5, z = 100)` so it covers all playable bounds (`x ∈ [-4000, 2000], z ∈ [-2900, 3100]`) and beyond to the western horizon.
   - `Mesh.receiveShadow = false`, `Mesh.castShadow = false`, `frustumCulled = false`.
   - `ShaderMaterial` with uniforms:
     - `uTime: { value: 0 }`
     - `uSunDir: { value: new THREE.Vector3(-0.6, 0.5, 0.4).normalize() }`
     - `uSunColor: { value: new THREE.Color(0xfff1d6) }`
     - `uWaterColor: { value: new THREE.Color(0x0b4f6c) }`
     - `uDeepColor: { value: new THREE.Color(0x05283d) }`
     - `uFogColor: { value: new THREE.Color(0x9ec5e8) }`
     - `uFogDensity: { value: 0.0007 }`
   - Vertex shader: 3 directional Gerstner-lite sine wave octaves displacing `pos.y` (amplitude `~0.14m`) and computing analytical surface normal `vNormal`, `vWorldPos`, and `vViewDepth`.
   - Fragment shader: Fresnel reflection + sun specular highlight (`pow(max(dot(R, L), 0.0), 64.0) * uSunColor`) + `FogExp2` blend (`mix(color, uFogColor, 1.0 - exp(-uFogDensity * uFogDensity * vViewDepth * vViewDepth))`).
   - In `update(dt, _alpha)` (zero allocations!):
     - Advance `uTime.value += dt`.
     - Sync `uFogColor.value` and `uFogDensity.value` from `engine.scene.fog` (if `FogExp2`, copy `.color` & `.density`; if linear `Fog`, approximate density from `far`).
     - Read `DirectionalLight` from `engine.scene` (cached once on `init` or first tick!) to copy normalized `light.position` into `uSunDir.value` and `light.color` into `uSunColor.value`; derive `uWaterColor` from `timeOfDay` (`DAY`: `#0d5c75`, `SUNSET`: `#2a3d52` with golden specular, `NIGHT`: `#061826`) using pre-allocated scratch `Color`s + `.lerp()`.
2. **Concrete Seawall Mesh & Rapier `WORLD_SEAWALL` Collider (`!isChowpatty` segments):**
   - Walk consecutive pairs `(p0, p1)` in `seawall.points` where `!p0.isChowpatty || !p1.isChowpatty`:
     - Build continuous ribbon wall cross-section: width `0.8m` (offset `-0.4m .. +0.4m` along vertex normals `(nx, nz)` so miter joints stay watertight!), height `y = -0.5m` to `SEAWALL_HEIGHT_M = 1.1m` (top cap + seaward face + landward face).
     - Mount 1 merged `Mesh` (`seawallMat`, weathered concrete `#9a968e`, `castShadow = false`, `receiveShadow = true`).
     - Create 1 Rapier `Fixed` body + `trimesh` collider (or per-segment `cuboid`s / merged `trimesh` with `TriMeshFlags.FIX_INTERNAL_EDGES`) with `makeCollisionGroups(CollisionGroup.WORLD_SEAWALL, CollisionGroup.VEHICLE_CHASSIS | CollisionGroup.PLAYER_BODY | CollisionGroup.PEDESTRIAN | CollisionGroup.PROJECTILE)`.
     - **Important:** Do **NOT** build a `1.1m` blocking wall along `isChowpatty: true` segments — replace with a low `0.25m` transition lip (`y = 0..0.25m`) or seamless beach transition so players/vehicles can step onto Chowpatty sand!
3. **Western Promenade Walkway (`~8–9m` landward of seawall at `y = 0.05m`):**
   - For all `seawall.points` (or `!isChowpatty` + northern promenade): extrude a flat ribbon quad strip from offset `+0.4m` to `+9.0m` along landward normal `(nx, nz)` at `y = 0.05m` (above `y = 0.0` ground, below `0.08m` inland sidewalks).
   - Assign `engine.materials.sidewalkConcrete` (with `promenadeTile` UV tiling: `u` along arc-length `/ 4.0`, `v` across `8.6m / 4.0`) — **1 draw call**, `castShadow = false`, `receiveShadow = true`.
4. **Girgaon Chowpatty Sandy Beach Curve (`isChowpatty: true` points):**
   - Filter contiguous `isChowpatty === true` points from `seawall.points` (points `0..97`, extending ~1.4km along the northern bay).
   - At each point `i`, extrude cross-section from `+1.0m` landward (`y = 0.25m`) → `0.0m` (`y = 0.15m`) → `-14.0m` seaward (`y = -0.65m`) → `-28.0m` seaward (`y = -1.8m`, well below `SEA_LEVEL_Y = -1.5m`!).
   - Render 1 merged `Mesh` with warm sandy material (`#e2ca91`, `roughness: 0.95`, `castShadow = false`, `receiveShadow = true`).
   - Build 1 sloped Rapier `trimesh` collider (`WORLD_GROUND` collision group!) matching the sand surface (`+1m` down to `-28m` seaward). Because the sand slopes to `y = -1.8m` (and stops beyond `-28m`), driving into Chowpatty surf reaches `y < -1.2m` (`SPLASH_RESET_THRESHOLD_Y`) naturally!
5. **Exact `isOverSea(x, z)` Implementation (Using Seawall Spline, Zero Allocations):**
   - Why naive `x < seawallX(z)` fails: `seawall.json` curves >120° from Chowpatty (`nx=0.28, nz=-0.96`) to Marine Drive (`nx=0.99, nz=-0.10`) to Nariman Point (`nx=0.24, nz=-0.97`).
   - Algorithm:
     - Loop `i = 0 .. pts.length - 2` over `seawall.points`:
       - Segment `a = pts[i]`, `b = pts[i+1]`, `dx = b.x - a.x`, `dz = b.z - a.z`, `lenSq = dx*dx + dz*dz`.
       - Raw projection `t = ((x - a.x) * dx + (z - a.z) * dz) / lenSq`.
       - **Clamp `t` to `[0, 1]` on interior segments**, but allow `t < 0` on `i === 0` and `t > 1` on `i === pts.length - 2` (matching `buildLandDomainPolygon`'s west/east tangent extensions in `scripts/build-osm-chunks.ts:1362–1390`).
       - Keep segment with minimum squared distance `d2` from `(x, z)` to projected point `(px, pz)`.
     - Compute landward normal at `(px, pz)`: `(nx, nz) = (dz / len, -dx / len)` (or interpolated `lerp(a.nx, b.nx, clamp(t,0,1))`).
     - Compute `signedLandDist = (x - px) * nx + (z - pz) * nz`.
     - Return `signedLandDist < -0.25` (seaward of seawall centerline!).
   - Also expose `hasOcean(): boolean` (`true` after `init`) and `hasSeawall(): boolean` (`true` after `init`).

### 2.3 `src/world/PropsInstancer.ts`
Implements `IPropsInstancer` (`src/core/types.ts:406–409`). Strictly **6 draw calls total** (all `castShadow = false`, `receiveShadow = false` except poles if desired — keep `castShadow = false` per `PROJECT.md` line 29 so shadow pass adds 0 calls):

1. **Queen's Necklace Streetlights (~22m spacing along `seawall.json`):**
   - Walk `seawall.points` accumulating arc length; place a lamppost every `22.0m` (total `~232` streetlights along the ~5,115m spline) at `offset = +1.0m` landward along `(nx, nz)` at `y = 0.05m`, rotated to face landward (`atan2(nx, nz)`).
   - **Draw Call 1 — Poles (`InstancedMesh`):** Merged pole + curved davit arm geometry (`CylinderGeometry(0.11, 0.16, 6.2)` + angled top arm extending `+1.1m` toward road), dark iron `MeshStandardMaterial({ color: 0x22262b, roughness: 0.7, metalness: 0.5 })`.
   - **Draw Call 2 — Emissive Bulbs (`InstancedMesh`):** `SphereGeometry(0.26, 8, 6)` (or capsule) mounted at arm tip (`y = 6.0m`, offset `+1.0m` landward), using **`engine.materials.streetLightBulb`** directly so `Engine`'s Day/Sunset/Night cycle drives `emissiveIntensity` (`0.05 -> 1.6 -> 3.8`).
   - **Draw Call 3 — Additive Glow Halos (`InstancedMesh`):** Crossed quad or horizontal/camera-facing disc (`PlaneGeometry(3.2, 3.2)` rotated flat + vertical crossed quad, or single billboarded/vertical quad) at bulb center using `MeshBasicMaterial({ map: textures.glowHalo, color: 0xff9a2e, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })`. In `update()` (zero alloc), set `haloMat.opacity = THREE.MathUtils.clamp((engine.materials.streetLightBulb.emissiveIntensity - 0.3) / 3.5, 0, 0.85)` and `haloMesh.visible = haloMat.opacity > 0.02`.
   - `getStreetlightCount()` returns `streetlightPlacements.length` (`~232`).
2. **Coastal 4-Legged Tetrapods (~350 instances):**
   - **Draw Call 4 — Tetrapods (`InstancedMesh`, `count = 350`):**
     - Build canonical 4-legged tetrahedral `BufferGeometry` once at init: 4 tapered `CylinderGeometry(0.28, 0.48, 1.35, 6)` legs radiating from `(0,0,0)` along the 4 regular tetrahedron directions `[(0,1,0), (0.9428,-0.3333,0), (-0.4714,-0.3333,0.8165), (-0.4714,-0.3333,-0.8165)]`, converted to non-indexed and merged via `mergeGeometries`.
     - Distribute 350 instances deterministically along `!isChowpatty` seawall arc-length (from `-1.8m` to `-4.2m` seaward of seawall, `y = -1.35m` to `-0.75m`, deterministic pseudo-random yaw/pitch/roll + scale `0.9..1.3`). Weathered concrete `MeshStandardMaterial({ color: 0x7c7972, roughness: 0.95 })`.
3. **Coastal Palms (~70–90 instances along Chowpatty & promenade outer edge):**
   - **Draw Call 5 — Palm Trunks (`InstancedMesh`):** Slightly curved/tapered `CylinderGeometry(0.16, 0.28, 7.5, 6)` placed at `+9.8m` landward on Chowpatty (`isChowpatty: true`) and wide promenade plazas (`seawall.points` spaced every ~55m where `isChowpatty` or along Marine Drive inner edge), bark `MeshStandardMaterial({ color: 0x6b533b, roughness: 0.95 })`.
   - **Draw Call 6 — Palm Fronds (`InstancedMesh`):** 6 drooped diamond/plane leaf blades merged via `mergeGeometries` at `y = 7.3m`, tropical green `MeshStandardMaterial({ color: 0x2f6e31, roughness: 0.8, side: THREE.DoubleSide })`.

### 2.4 `src/world/ChunkStreamer.ts`
Implements `IChunkStreamer` (`src/core/types.ts:387–396`).

1. **Initialization & Offline Data Loading (`init()`):**
   - Parallel fetch (`Promise.all`) of `/map-chunks/manifest.json`, `/map-chunks/road_graph.json`, `/map-chunks/seawall.json`, `/map-chunks/pedestrian_paths.json` (zero external URLs).
   - Build `manifestMap = new Map<string, MapManifestChunkEntry>()` so missing sea chunks are never fetched (zero 404s).
   - Configure shared global materials on `engine.materials` once (`needsUpdate = true`):
     - `artDecoFacade`: `map = textures.artDecoFacade`, `vertexColors = true`.
     - `buildingWindows`: `map = textures.buildingWindowsMap`, `emissiveMap = textures.buildingWindowsEmissive`, `emissive.setHex(0xffffff)`, `alphaTest = 0.5`, `transparent = false`, `polygonOffset = true`, `polygonOffsetFactor = -1`, `polygonOffsetUnits = -1`.
     - `roadAsphalt`: `map = textures.roadAsphalt`.
     - `sidewalkConcrete`: `map = textures.promenadeTile`.
     - `parkGround`: `vertexColors = true` (allows muted urban ground `#5a5853` under city blocks + lush cricket turf `#3a7a38` in Wankhede hole!).
   - Call `await updateFocusPosition(manifest.spawnPoint.x, manifest.spawnPoint.z)` (waiting for initial 3×3 chunks to mount before `init()` resolves so `ready` state starts with `activeChunks > 0` and `buildingMeshes > 0`).
2. **3×3 Dynamic Streaming (`updateFocusPosition(worldX, worldZ)`):**
   - Compute `(cx, cz) = worldToChunk(worldX, worldZ)`. Skip work if `(cx === lastCenterCx && cz === lastCenterCz)`.
   - Compute `desiredKeys` for `dx ∈ [-1, 0, 1]`, `dz ∈ [-1, 0, 1]`.
   - **Unload** any key in `loadedChunks` not in `desiredKeys`:
     - Remove chunk `THREE.Group` from `scene`; for every child `Mesh`, call `mesh.geometry.dispose()` (**NEVER** dispose `mesh.material`, as all materials are shared `engine.materials` singletons!).
     - Remove chunk Rapier rigid body / colliders via `engine.physics.world.removeRigidBody(chunkBody)` (or `removeCollider(c, false)`).
     - Decrement `activeBuildingMeshes` / `activeChunks`, emit `CHUNK_UNLOADED`.
   - **Load** any key in `desiredKeys` present in `manifestMap` and not in `loadedChunks` or `loadingKeys`:
     - Fetch `/map-chunks/${entry.file}` (or reuse cached `ChunkData` JSON in memory).
     - Check `if (!desiredKeys.has(key) || disposed) return;` after `await` to avoid stale mounts when player moves quickly!
3. **Static Geometry Merging (`<= 4–5` Draw Calls per Chunk):**
   - Helper `normalizeForMerge(geom: THREE.BufferGeometry, rgb?: [number, number, number]): THREE.BufferGeometry`:
     - If `geom.index !== null`, replace with `const nonIndexed = geom.toNonIndexed(); geom.dispose(); geom = nonIndexed;`.
     - Ensure `normal` exists (`computeVertexNormals()` if missing) and `uv` exists.
     - Strip any extra attributes (e.g. `tangent` or `uv1`) so all geometries in a bucket share the **exact** attribute list: `['position', 'normal', 'uv']` (or `['position', 'normal', 'uv', 'color']` when `rgb` / vertex colors are used).
     - If `rgb` is provided, attach `new THREE.Float32BufferAttribute(colors, 3)` filled with `[r, g, b]`.
     - If `mergeGeometries(bucket, false)` returns `null`, log error and skip rather than crashing.
   - **5 Merged Buckets per Chunk:**
     1. **`roadAsphalt` (`y = 0.02m`, `castShadow = false`, `receiveShadow = true`):**
        - Ribbon quad strip per segment of `chunk.roads`: width = `road.width`, UVs: `u = 0` (left edge) to `1` (right edge), `v = cumDist / 10.0` (so dashed centerlines repeat every 10m along road direction!).
     2. **`sidewalkConcrete` (`y = 0.08m`, `castShadow = false`, `receiveShadow = true`):**
        - Ribbon quad strip per segment of `chunk.sidewalks`: width = `sw.width`, UVs in world meters `/ 4.0`.
     3. **`artDecoFacade` (`castShadow = true`, `receiveShadow = true`):**
        - For each `b` in `chunk.buildings`:
          - Build `THREE.Shape` using `(pt[0], -pt[1])` for `b.footprint` (and `b.holes` if present, each mapped `(h[0], -h[1])`).
          - `new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, steps: 1 })`, then `geom.rotateX(-Math.PI / 2)` so `(x, y, z) -> (worldX, +Y, worldZ)` with `det = +1`!
          - Scale UVs on sidewalls cleanly (`uv.x / 24`, `uv.y / 28` or custom `UVGenerator`) and attach `building.colorHex` vertex color (`new THREE.Color(b.colorHex)`).
          - **Landmark Overrides (Zero Extra Draw Calls for Towers, +1 Draw Call in `chunk_1_0` for Floodlights):**
            - `air_india` (`way/358470268`, `chunk_-1_4`, `height = 105`): main shaft `0..82m` + stepped tier 1 (`0.78×` footprint around centroid, `82..95.5m`) + stepped crown tier 2 (`0.52×`, `95.5..105m`) + rooftop spire (`0.8×0.8×12m` at `105..117m`).
            - `trident` (`way/753875938`, `chunk_-1_5`, `height = 115`): podium `0..18m` + tower `18..106m` (`0.85×`) + rooftop crown `106..115m` (`0.65×`).
            - `oberoi` (`way/753875937`, `chunk_-2_5`, `height = 70`): podium `0..14m` + coastal tower `14..70m` (`0.88×`).
            - `wankhede` (`rel/7432173`, `chunk_1_0`, `height = 26`, 1 hole): outer bowl extruded `0..26m` with oval hole + 4 tapered pylon masts (`0..58m`, radius `1.1..0.6m`) positioned around the outer stadium ring (at `45°, 135°, 225°, 315°` from stadium centroid at `radius ≈ 88m`) + 4 angled floodlight heads (`10m × 6m` boxes) placed into a dedicated `floodlightBucket` using **`engine.materials.stadiumFloodlight`** (1 draw call total, only in `chunk_1_0`, `castShadow = false`).
     4. **`buildingWindows` (`castShadow = false`, `receiveShadow = false`):**
        - For each building with `height >= 6` and `landmarkId !== 'wankhede'`, generate quad strips along each outer footprint edge pushed `+0.05m` outward along the edge normal, spanning `y = 3.5m` to `height - 1.5m`, with `u = edgeDist / 24.0`, `v = (y - 3.5) / 28.0`. Merge into 1 mesh with `engine.materials.buildingWindows`.
     5. **`parkGround` (`y = 0.0m`, `castShadow = false`, `receiveShadow = true`):**
        - Triangulate `chunk.landPolygons` via `ShapeUtils.triangulateShape` (with `+Y` upward normals!) with muted urban ground vertex color (`0x5a5853`), PLUS for `wankhede` (`chunk_1_0`), triangulate `b.holes[0]` at `y = 0.08m` with lush cricket outfield green (`0x3b7d38`)!
   - **Building Mesh Telemetry:** Increment `buildingMeshCount` by `1` whenever a chunk mounts a `facadeMesh` (or track both `buildingMeshCount` = active mounted `facadeMesh` count and `logicalBuildingCount`, returning `buildingMeshCount > 0` for `MTownDebugState.world.buildingMeshes`).
4. **Rapier Physics Colliders per Chunk (`WORLD_GROUND` + `WORLD_BUILDING`):**
   - Attach all chunk colliders to 1 fixed `RigidBody` per chunk (`RAPIER.RigidBodyDesc.fixed()`) for fast O(1) cleanup on unload (`physics.world.removeRigidBody(body)`).
   - **`WORLD_GROUND` strictly from `chunk.landPolygons`:**
     - **If `chunk.landPolygons.length === 0`**: create **NO** `WORLD_GROUND` collider (vehicles drop freely into the Arabian Sea!).
     - **Fast path for full 250×250 inland chunks:** Check if `landPolygons.length === 1 && landPolygons[0].length === 1 && ring.length === 4` and its min/max `[x, z]` match `[cx*250, (cx+1)*250] × [cz*250, (cz+1)*250]` within `0.1m`: create `RAPIER.ColliderDesc.cuboid(125, 0.25, 125).setTranslation(x0 + 125, -0.25, z0 + 125)` (top at `y = 0.0`).
     - **Clipped coastal chunks (`ShapeUtils.triangulateShape` 0.5m slab trimesh):**
       - Convert `outerRing` and `holes` to **fresh `THREE.Vector2` arrays** (since `ShapeUtils.triangulateShape` mutates inputs via `removeDupEndPts`!).
       - Call `const faces = THREE.ShapeUtils.triangulateShape(contour, holeVecs)`.
       - Build `allPts = [...contour, ...holeVecs.flat()]`.
       - Emit `N` top vertices `(p.x, 0.0, p.y)` (`0..N-1`) and `N` bottom vertices `(p.x, -0.5, p.y)` (`N..2N-1`).
       - For each triangle `[a, b, c]` in `faces`:
         - Compute 2D orient `(bx - ax)*(cz - az) - (bz - az)*(cx - ax)`. Skip if `Math.abs(orient) < 1e-4`.
         - For **top face (`+Y` normal)**, push `(a, c, b)` if `orient > 0`, else `(a, b, c)`.
         - For **bottom face (`-Y` normal)**, push opposite winding offset by `+N`.
       - Emit vertical side wall quad triangles between `(i, next)` at `y = 0` and `(i+N, next+N)` at `y = -0.5` along every ring so edges are closed solid slabs.
       - Create `RAPIER.ColliderDesc.trimesh(vertices, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)` with `makeCollisionGroups(CollisionGroup.WORLD_GROUND, CollisionGroup.VEHICLE_CHASSIS | CollisionGroup.PLAYER_BODY | CollisionGroup.PEDESTRIAN | CollisionGroup.PROJECTILE)`.
   - **`WORLD_BUILDING` collider:**
     - Create 1 merged `trimesh` per chunk directly from the merged `facadeMesh` `position` attribute (`vertices = Float32Array`, sequential indices `0..vertexCount-1`, `TriMeshFlags.MERGE_DUPLICATE_VERTICES`) with `makeCollisionGroups(CollisionGroup.WORLD_BUILDING, CollisionGroup.VEHICLE_CHASSIS | CollisionGroup.PLAYER_BODY | CollisionGroup.PEDESTRIAN | CollisionGroup.PROJECTILE)`.

---

## 3. Caveats
- **M2 (`src/core/*`) not yet implemented in `src/`:** M3 relies strictly on `src/core/types.ts` interfaces (`IEngine`, `IPhysicsWorld`, `SharedWorldMaterials`, `Updatable`, `CollisionGroup`). M3 should defensively set `map`, `emissiveMap`, and `vertexColors` + `needsUpdate = true` on `engine.materials` in `ChunkStreamer.init()` so M3 does not depend on M2 pre-setting `vertexColors: true`.
- **UV Generator on `ExtrudeGeometry`:** Default `WorldUVGenerator` in `ExtrudeGeometry.js` (lines 808–864) outputs raw meter-scale UVs (`a_x, 1 - a_z`). Scaling the `uv` attribute by `1 / 24` after `rotateX(-Math.PI / 2)` keeps `artDecoFacade` stucco and horizontal banding consistent across all building sizes.
- **Draw-Call Budget Check:**
  - 9 active chunks (`<= 5` meshes each, only `facadeMesh` has `castShadow = true`): `9 × 5 = 45` main + `9` shadow + `1` Wankhede floodlight = **55 calls** worst case.
  - `OceanAndCoast`: 1 ocean + 1 seawall + 1 promenade + 1 Chowpatty beach = **4 calls** (`0` shadow).
  - `PropsInstancer`: poles + bulbs + halos + tetrapods + palm trunks + palm fronds = **6 calls** (`0` shadow).
  - **Total World & Coastline worst case:** **~65 draw calls** (leaving ~85 draw calls of headroom under the `< 150` ceiling for vehicles, crowds, player, and VFX!).
- **Runtime Verification Not Executed:** Per explorer constraints (`run_command` prohibited), TypeScript compilation and runtime WebGL verification were not executed here; APIs were verified directly against `node_modules/` type definitions and `Three.js` / `Rapier` implementation sources.

---

## 4. Conclusion
Implement M3 across `src/world/{ProceduralTextures,OceanAndCoast,PropsInstancer,ChunkStreamer}.ts` strictly adhering to the specifications in Section 2:
1. `ProceduralTextures.ts`: 5 procedural `CanvasTexture`s (`artDecoFacade`, `buildingWindowsMap`, `buildingWindowsEmissive`, `roadAsphalt`, `promenadeTile`, `glowHalo`) with zero network calls.
2. `OceanAndCoast.ts`: Animated `ShaderMaterial` sea at `y = -1.5m`, concrete seawall + `WORLD_SEAWALL` colliders (`y = 0..1.1m` on `!isChowpatty`), `8.6m` promenade at `y = 0.05m`, Chowpatty sloped beach (`y = 0.25m..-1.8m`), and segment-projected normal dot-product `isOverSea(x, z)`.
3. `PropsInstancer.ts`: 6 `InstancedMesh`es (`castShadow = false`) for ~232 streetlights (poles, `engine.materials.streetLightBulb` bulbs, additive halos), 350 tetrahedral tetrapods, and coastal palms.
4. `ChunkStreamer.ts`: 3×3 async streaming with stale-load cancellation, geometry-only disposal on unload, `toNonIndexed()` + attribute-normalized `mergeGeometries` per shared material, landmark crowns/Wankhede floodlights, and `landPolygons`-strict `WORLD_GROUND` colliders (`cuboid` fast path, `ShapeUtils.triangulateShape` 0.5m slab trimesh, and none on empty `landPolygons`).

---

## 5. Verification Method
Once M2 and M3 are implemented, verify independently via:
1. **Static Checks:**
   - `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit` — must exit `0` with `"strict": true`).
   - `npm run build` (must exit `0` cleanly).
2. **Files to Inspect:**
   - `src/world/ProceduralTextures.ts` (verify zero `fetch`/URL strings, `CanvasTexture` creation).
   - `src/world/OceanAndCoast.ts` (verify `isOverSea` handles Chowpatty, Marine Drive, and Nariman Point normals; zero `new THREE.Vector3`/`Color` inside `update()`).
   - `src/world/PropsInstancer.ts` (verify max 6 `InstancedMesh`es, `castShadow = false`, `streetLightBulb` material reuse).
   - `src/world/ChunkStreamer.ts` (verify `toNonIndexed()` + attribute matching before `mergeGeometries`, `geometry.dispose()` without material disposal on unload, empty `landPolygons` -> no `WORLD_GROUND` collider).
3. **Playwright WebGL Checks (`npm test`):**
   - `window.__MTOWN_DEBUG__.getState().world` reports `activeChunks > 0`, `hasOcean === true`, `hasSeawall === true`, `buildingMeshes > 0`, `streetlightInstances > 150`.
   - Pressing `T` cycles `DAY -> SUNSET -> NIGHT` with `lighting.streetlightEmissive` and `lighting.windowEmissive` and `lighting.floodlightEmissive` increasing in `NIGHT` over `DAY`.
   - `moveVehicleToSea()` drops vehicle below `y = -1.2m` (confirming no sea floor collider) and triggers splash reset.
   - `drawCalls < 150` under full active simulation.
4. **Invalidation Conditions:** Any unclipped global `y = 0` ground collider, disposing `engine.materials.*` on chunk unload, calling `mergeGeometries` on mixed indexed/non-indexed or mismatched-attribute geometries, or exceeding 6 draw calls in `PropsInstancer` / 5–6 draw calls per chunk invalidates this design.
