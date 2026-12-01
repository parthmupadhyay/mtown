# Survey Handoff Report — Core Engine, Coastline/World Streaming, AssetLoader & Draw-Call Architecture

**Summary:** The `/Users/parth/code/mtown` repository is currently a greenfield workspace containing `ORIGINAL_REQUEST.md` and `data/marine-drive.osm.json` (9,604 OSM elements). Achieving zero external runtime calls, zero `.glb` fallback errors, and strict `< 150` GPU draw calls (`renderer.info.render.calls < 150`) under full active simulation (~40+ vehicles, ~75 pedestrians, 3×3 chunks, night lighting, shadows) requires: (1) `@dimforge/rapier3d-compat` base64-inlined WASM + offline Vite config, (2) a land-bounded ground collider that stops at the seawall spline so vehicles fall into the Arabian Sea (`y < -1.2m`), (3) `mergeGeometries` per shared material per chunk + `InstancedMesh` props/crowds, (4) a **Hybrid `VehicleInstancer`** that syncs `InstancedMesh`es from `AssetLoader`'s separated chassis/wheel `Object3D` transforms (saving ~200+ draw calls), and (5) manifest-gated + magic-byte-verified `AssetLoader` fallbacks.

---

## 1. Observation

### 1.1 Workspace & Environment
- Directory listing of `/Users/parth/code/mtown` contains only `.agents/`, `ORIGINAL_REQUEST.md`, and `data/marine-drive.osm.json` (1,099,410 bytes). No `package.json`, `tsconfig.json`, `vite.config.ts`, or `src/` exists yet.
- Runtime toolchain observed via `node -v && npm -v`: `Node v24.21.0`, `npm 11.19.0`.

### 1.2 Requirements & Blueprint Alignment
- `ORIGINAL_REQUEST.md` (lines 14–41) mandates:
  - **R1:** Vite, TypeScript (`"strict": true`), `three`, `@types/three`, `@dimforge/rapier3d-compat`; offline Node script converting `data/marine-drive.osm.json` into static `250m × 250m` chunks, road graph (`>= 25` nodes, `>= 25` directed lane segments), and coastal seawall spline under `public/` with **zero external runtime API calls**.
  - **R2:** Dynamic 3×3 chunk streaming, Art Deco building extrusions + landmarks (Air India Building, Trident Hotel, Wankhede Stadium floodlights), western promenade walkway, concrete seawall collider (`y = 0` to `1.1m`) + coastal tetrapods (`InstancedMesh`), Girgaon Chowpatty beach curve, animated Arabian Sea plane (`y = -1.5m`), Day / Golden Hour Sunset / Night ("Queen's Necklace") cycle (gradual progression + instant `T`-key toggle), and `renderer.info.render.calls < 150`.
  - **R3:** `AssetLoader` supporting optional `.glb` overrides in `public/models/` (`taxi.glb`, `bus.glb`, `rickshaw.glb`, `police.glb`, `sedan.glb`, `human.glb`), material tint overrides, `THREE.AnimationMixer` clips for rigged `.glb` humanoids, and procedural `THREE.Group` fallback with colored box bodies and **3 or 4 separated wheel cylinder sub-meshes** synced to Rapier `DynamicRayCastVehicleController` wheel transforms.
  - **Verification:** `npx tsc --noEmit`, `npm run build`, and Playwright WebGL test suite (`npm test`) checking `window.__MTOWN_DEBUG__`, zero uncaught exceptions, zero failed critical asset errors, zero external runtime requests, and `renderer.info.render.calls < 150`.
- `/Users/parth/Downloads/mumbai_sandbox_multi_agent_blueprint.md` (lines 18–51, 58–73, 106–110) defines the reference module layout (`src/core/*`, `src/world/*`, `src/vehicles/*`, `src/entities/*`, `src/combat/*`), `Updatable` system registration rule, zero heap allocations in `update()`, Rapier collision bitmasks, and procedural fallbacks.

### 1.3 Empirical Findings in `data/marine-drive.osm.json`
Direct inspection of `data/marine-drive.osm.json` revealed concrete data characteristics that directly affect `build-osm-chunks.ts`, `ChunkStreamer.ts`, and `OceanAndCoast.ts`:
- **Element counts:** `9,604` total (`7,864` nodes, `1,715` ways, `25` relations).
- **Actual node coordinate bounds:** `lat: [18.9210507, 18.9627863]`, `lon: [72.7938221, 72.8297620]`.
- **Coastline ways (4 `natural: coastline` ways forming a continuous stitched polyline):**
  - `way 625655116` (60 nodes): `18.93927, 72.79382` → `18.94929, 72.81873` (Malabar Hill / Chowpatty curve)
  - `way 1459343475` (11 nodes): `18.94929, 72.81873` → `18.94144, 72.82344`
  - `way 1459343476` (20 nodes): `18.94144, 72.82344` → `18.92527, 72.81815` (Marine Drive arc down to NCPA)
  - `way 625655113` (26 nodes): `18.92527, 72.81815` → `18.92258, 72.82479` (Nariman Point southern tip)
- **Beach tags:** `0` elements tagged `natural=beach` or named `Chowpatty` in the file — the Chowpatty sandy beach curve must be synthesized geometrically from the northern coastline arc (`lat >= ~18.948`, ways `625655116` / `1459343475`).
- **Promenade ways:** `way 208118830` (`name: "Marine Drive Promenade"`, `area: "yes"`, `highway: "pedestrian"`) and `way 461394217` (`name: "Marine Lines Promenade"`).
- **Buildings & Landmark Tag Quirks (857 buildings total; only 112 have `building:levels`, only 5 have `height`):**
  - **Air India Building:** `way 358470268` has `"name": "Air-India Building"` (hyphenated) and **no `building:levels` or `height` tag**.
  - **Trident & Oberoi Hotels:** `way 753875938` (`"name": "Trident, Nariman-Point"`) and `way 753875937` (`"name": "The Oberoi"`) have **no `building:levels` or `height` tag**.
  - **Wankhede Stadium:** Not named `"Wankhede"` in OSM! Tagged as `way 511774434` (`{"building": "stadium"}` at `18.93723, 72.82589`) + `relation 7432173` (`{"building": "stadium", "building:levels": "4", "type": "multipolygon"}`), adjacent to `way 1044763001` (`"name": "Mumbai Cricket Association"` at `18.93729, 72.82520`). (Other `building: "stadium"` ways `28768699` and `207358969` near `18.9315` are Brabourne Stadium / CCI.)
  - **Noisy OSM `height` tags:** e.g., `way 353351896` has `building:levels: "1", height: "100"` and `way 353351956` has `building:levels: "2", height: "116"` — raw `height` tags require sanity clamping / cross-checking.

---

## 2. Logic Chain

### 2.1 Tech Stack & Zero-Network Vite / WASM Configuration
1. **Packages:**
   - Runtime dependencies: `three`, `@dimforge/rapier3d-compat`.
   - Dev dependencies: `typescript`, `vite`, `@types/three`, `@playwright/test` (plus `tsx` or Vite's bundled `esbuild` to execute `scripts/build-osm-chunks.ts`).
2. **Why `@dimforge/rapier3d-compat`:**
   - Unlike `@dimforge/rapier3d`, `-compat` inlines the compiled Rapier WASM binary as base64 inside the JS bundle and initializes via `await RAPIER.init()`.
   - This eliminates separate `.wasm` MIME/path issues and avoids external CDN WASM fetches at runtime.
3. **`vite.config.ts` & `tsconfig.json` Requirements:**
   - `tsconfig.json`: `"strict": true`, `"target": "ES2022"`, `"module": "ESNext"`, `"moduleResolution": "bundler"`, `"isolatedModules": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"skipLibCheck": true`.
   - `vite.config.ts`:
     - `build.target: 'es2022'` (avoid downleveling WASM/BigInt/top-level constructs).
     - `assetsInclude: ['**/*.glb']`.
     - **Zero external runtime requests:** No Google Fonts `<link>`, no Overpass API URLs, no Three.js CDN imports in `index.html` or `src/`.
     - **Preventing 404 / SPA HTML fallback errors on optional `public/models/*.glb`:**
       - By default, Vite dev/preview servers rewrite unknown paths (like a missing `/models/taxi.glb`) to `index.html` with `200 OK` and `Content-Type: text/html`. Calling `GLTFLoader.load('/models/taxi.glb')` directly on HTML throws a GLB parse exception (`SyntaxError: Unexpected token '<'`), and returning HTTP 404 triggers browser console errors (`Failed to load resource: 404`) that fail Playwright zero-error checks.
       - **Solution (Dual Guard):**
         1. Add a tiny Vite virtual module plugin (`virtual:model-manifest`) in `vite.config.ts` that scans `public/models/*.glb` at dev/build time and exports `AVAILABLE_MODELS: Set<string>` (empty when no `.glb` files exist, so **zero** speculative network requests are issued on default boot!). Also support a static `public/models/manifest.json` fallback if `AssetLoader` is used outside Vite.
         2. When loading any explicit URL (e.g., if a `.glb` is present or tested), `AssetLoader` uses `fetch(url)` → checks `res.ok` and `!contentType.includes('text/html')` → reads `ArrayBuffer` → verifies the 4-byte GLB magic header `0x46546C67` (`'glTF'`) → calls `gltfLoader.parse(buffer, '', ...)` inside `try/catch`, returning the procedural fallback cleanly on any failure.

### 2.2 Core Engine Architecture (`src/core/*`)
1. **System Lifecycle Contract (`Updatable`):**
   - `Engine` owns the `WebGLRenderer`, `PerspectiveCamera`, `Scene`, lighting rig, `requestAnimationFrame` loop, and system registry.
   - Other modules never edit `main.ts` after scaffold; they register with `engine.registerSystem(system)`:
     - `fixedUpdate?(dt: number): void` — runs strictly at `FIXED_DT = 1 / 60` (`0.0166667s`) inside the physics step accumulator (clamped `frameDt <= 0.1s`, max 6 substeps/frame to avoid spiral of death).
     - `update?(dt: number, alpha: number): void` — runs once per render frame (cameras, HUD, shader `uTime`, `AnimationMixer`, `InstancedMesh` matrix upload).
2. **Coordinate System & Projection:**
   - Origin `(lat0 = 18.9380, lon0 = 72.8230)` mapped to `(0, 0, 0)` in meters (`+X` East/inland, `-Z` North toward Chowpatty, `+Z` South toward NCPA, `+Y` Up).
   - `METERS_PER_DEG_LAT = 110692.0` (WGS84 meridional at 18.94°N), `METERS_PER_DEG_LON = 111320 * cos(18.94° * π/180) ≈ 105287.0`.
   - Playable span: ~`3.3 km` N–S × `~1.1 km` E–W; `250m × 250m` chunks (`cx = Math.floor(x / 250)`, `cz = Math.floor(z / 250)`).
3. **Rapier Collision Groups & Bitmasks (`PhysicsWorld.ts`):**
   - Rapier packs `InteractionGroups` as `(membership << 16) | filter`.
   - Proposed 16-bit mask layout:

| Bit | Name | Membership Constant | Collides With (Filter) | Notes |
|---|---|---|---|---|
| 0 | `WORLD_GROUND` | `0x0001` | `VEHICLE_CHASSIS \| PLAYER_BODY \| PEDESTRIAN \| PROJECTILE` | Land terrain/road colliders ONLY (must stop at seawall spline!) |
| 1 | `WORLD_BUILDING` | `0x0002` | `VEHICLE_CHASSIS \| PLAYER_BODY \| PEDESTRIAN \| PROJECTILE` | Merged chunk building trimesh / landmark colliders |
| 2 | `WORLD_SEAWALL` | `0x0004` | `VEHICLE_CHASSIS \| PLAYER_BODY \| PEDESTRIAN \| PROJECTILE` | Concrete seawall (`y=0..1.1m`) |
| 3 | `VEHICLE_CHASSIS` | `0x0008` | `WORLD_GROUND \| WORLD_BUILDING \| WORLD_SEAWALL \| VEHICLE_CHASSIS \| PLAYER_BODY \| PROJECTILE` | Excludes `PEDESTRIAN` solid impulse so cars plow/ragdoll peds instead of bouncing off them |
| 4 | `PLAYER_BODY` | `0x0010` | `WORLD_GROUND \| WORLD_BUILDING \| WORLD_SEAWALL \| VEHICLE_CHASSIS` | Disabled (`filter = 0`) while `IN_VEHICLE` |
| 5 | `PEDESTRIAN` | `0x0020` | `WORLD_GROUND \| WORLD_BUILDING \| WORLD_SEAWALL \| PROJECTILE` | Ragdolls & sensors; hit-detection against vehicles via overlap/distance check |
| 6 | `PROJECTILE` | `0x0040` | `WORLD_GROUND \| WORLD_BUILDING \| WORLD_SEAWALL \| VEHICLE_CHASSIS \| PEDESTRIAN` | RPG rockets & hitscan raycast queries |

   - **Crucial Wheel Raycast Filter:** `DynamicRayCastVehicleController` must pass `filterGroups = (0xFFFF << 16) | (WORLD_GROUND | WORLD_SEAWALL | WORLD_BUILDING)` (explicitly excluding `VEHICLE_CHASSIS`, `PLAYER_BODY`, and `PEDESTRIAN`) so wheels never raycast against their own chassis or pedestrians.
   - **Crucial Sea-Drop Collider Rule:** Do **NOT** place an infinite `y = 0` ground cuboid under the Arabian Sea. Land ground colliders must be clipped to the eastern (land) side of the `seawall.json` polyline (plus sloped Chowpatty beach mesh down to `y = -1.8m`), so any vehicle crossing the seawall drops freely to `y < -1.2m` / `y <= -1.5m` and triggers splash-reset.
4. **Zero Heap Allocations in `update()` / `fixedUpdate()`:**
   - Pre-allocate scratch `THREE.Vector3`, `THREE.Quaternion`, `THREE.Matrix4`, `THREE.Euler`, `THREE.Color`, `RAPIER.Ray` at class/module scope.
   - Cache `body.translation()` and `body.rotation()` once per entity per `fixedUpdate` (since Rapier JS bindings return new wrapper objects on each call).
   - Never use `Array.prototype.map/filter/slice`, `new THREE.Vector3()`, `.clone()`, or object spread inside 60Hz ticks.
5. **`InputManager.ts`:**
   - Separates `heldKeys`, `justPressedKeys`, `justReleasedKeys` (cleared at end of each fixed step or frame, with careful coordination so `T`, `E`, `1`–`4` are never dropped on sub-16ms frames or double-fired on multi-substep frames: process edge-triggered `justPressed` once per `update()` or consume on first read!).
   - Supports **Pointer Lock** (`movementX/Y`) AND **non-locked mouse fallback** (pointer drag / synthetic `MouseEvent` for Playwright headless testing where Pointer Lock may be blocked).
6. **`EventBus.ts`:**
   - Strongly typed `EventMap` covering `TIME_OF_DAY_CHANGED`, `GUNSHOT_FIRED`, `EXPLOSION_TRIGGERED`, `VEHICLE_ENTERED`, `VEHICLE_EXITED`, `VEHICLE_EXPLODED`, `VEHICLE_SPLASH_RESET`, `PEDESTRIAN_STRUCK`, `WANTED_LEVEL_CHANGED`, `CHUNK_LOADED`, `CHUNK_UNLOADED`.

### 2.3 World Streaming, Coastline, Landmarks & Queen's Necklace Lighting
1. **Static Geometry Merging per Chunk (`ChunkStreamer.ts`):**
   - Loads `public/map-chunks/chunk_{cx}_{cz}.json` for the 3×3 grid around the player's chunk (`9` active chunks max).
   - Uses `mergeGeometries` (`three/examples/jsm/utils/BufferGeometryUtils.js`) grouped by **global shared `Material` singletons** (max 4–5 materials per chunk):
     1. `roadAsphaltMat` (asphalt lanes + vertex/UV lane stripes)
     2. `sidewalkConcreteMat` (sidewalks, promenade tiles, curbs)
     3. `artDecoFacadeMat` (buildings extruded by `levels * 3.5m`, colored via vertex colors across Art Deco cream/peach/ochre/mint/terracotta palette + shared procedural facade texture)
     4. `buildingWindowMat` (window grid strips / recessed quads using shared emissive texture toggled by the Queen's Necklace cycle!)
     5. `parkGroundMat` (Oval Maidan / parks / land base)
   - **Disposal discipline:** On chunk unload, call `.dispose()` on the chunk's merged `BufferGeometry` objects and remove the chunk's Rapier `RigidBody`/`Collider` — **never** dispose shared global `Material` or `Texture` instances.
2. **Landmark Overrides (`build-osm-chunks.ts` + `ChunkStreamer.ts`):**
   - Match by OSM ID and/or normalized name in `build-osm-chunks.ts`:
     - `way 358470268` (`Air-India Building`) → override height `~105m` with stepped tower crown geometry.
     - `way 753875938` & `way 753875937` (`Trident, Nariman-Point` & `The Oberoi`) → override height `~110m` / `~80m`.
     - `way 511774434` / `relation 7432173` (`building=stadium` at Wankhede coordinates `lat 18.936–18.940, lon 72.824–72.827`) → stadium bowl (`~24m`) + **4 tall floodlight pylons (`~60m`)** with emissive floodlight panel material synced to Night mode.
     - Clamp anomalous OSM `height` tags (e.g., `levels <= 2` with `height >= 100` on minor ways `353351896`, `353351956`) unless explicitly whitelisted.
3. **Coastline, Tetrapods, Chowpatty & Sea (`OceanAndCoast.ts`, `PropsInstancer.ts`):**
   - Stitches the 4 `natural=coastline` ways (`625655116`, `1459343475`, `1459343476`, `625655113`) into an ordered coastal spline `seawall.json`.
   - **Promenade & Seawall:** Extruded western promenade walkway (`~9m` wide, `y = 0.05m`) + continuous concrete seawall collider (`y = 0m` to `1.1m`, `WORLD_SEAWALL`).
   - **Coastal Tetrapods:** Custom 4-legged tetrahedral `BufferGeometry` rendered via 1 `THREE.InstancedMesh` (~350 instances tucked along the seaward wall base).
   - **Girgaon Chowpatty Beach:** Curved sandy mesh (`#e6cf9b`) generated along the northern arc (`lat >= 18.948`), sloping gently from `y = 0.25m` into `y = -1.8m`.
   - **Arabian Sea (`y = -1.5m`):** Single large `PlaneGeometry` with custom `ShaderMaterial` (or `onBeforeCompile`) driven solely by `uTime`, `uSunDir`, `uSunColor`, `uWaterColor`, `uFogColor`/`uFogDensity` uniforms — zero per-frame allocations, 1 draw call.
   - **Queen's Necklace Streetlights (`PropsInstancer.ts`):** ~150 lampposts spaced every ~22m along `seawall.json`, oriented inward toward Marine Drive, rendered with **2 `InstancedMesh`es** (pole + emissive orange bulb `#ff8c1a`), optionally +1 additive glow sprite/disc `InstancedMesh` for night bloom-like aura without expensive post-processing passes!
4. **Queen's Necklace Day / Sunset / Night Cycle:**
   - States: `'DAY' | 'SUNSET' | 'NIGHT'`.
   - **Immediate `T`-key toggle + passive gradual progression:** Pressing `T` advances `DAY → SUNSET → NIGHT → DAY` and **immediately applies** the target preset's lighting, fog, and emissive intensities within that tick (so automated tests checking emissives immediately after `T` never observe stale intermediate lerp values), while gradual time progression (`cycleSpeed`) smoothly interpolates keyframes when idle.
   - Updates: `DirectionalLight` (color, intensity, azimuth/elevation), `HemisphereLight`, `scene.background`, `scene.fog`, `streetLightBulbMat.emissiveIntensity` (`0.05 → 1.6 → 3.8`), `buildingWindowMat.emissiveIntensity` (`0.0 → 0.65 → 1.5`), `stadiumFloodlightMat.emissiveIntensity` (`0.1 → 1.2 → 3.0`), `vehicleHeadlightMat.emissiveIntensity` (`0.05 → 1.2 → 2.5`), and ocean shader `uSunColor`/`uWaterColor`.

### 2.4 `AssetLoader` & Procedural Fallback Design
1. **Requirements:**
   - Optional `.glb` overrides in `public/models/`: `taxi.glb`, `bus.glb`, `rickshaw.glb`, `police.glb`, `sedan.glb`, `human.glb`.
   - Material tint overrides (e.g., Kaali-Peeli black `#18181b` + yellow roof `#facc15`; BEST Bus `#D32F2F`; Auto-Rickshaw `#1a1a1a` + `#eab308` + `#16a34a`; Police white/navy + lightbar).
   - `THREE.AnimationMixer` + clip map returned when rigged `.glb` humanoids are loaded.
   - Procedural `THREE.Group` fallback with colored box bodies and **3 separated wheel cylinder sub-meshes** (`rickshaw`) or **4 separated wheel cylinder sub-meshes** (`taxi`, `bus`, `police`, `sedan`), each exposed in `wheels: THREE.Object3D[]` (and named `wheel_0..wheel_N`) so Rapier `DynamicRayCastVehicleController` drives their transforms directly.

### 2.5 Deep Dive: Solving the `< 150` GPU Draw-Call Budget
- **Why naive rendering fails `< 150`:**
  - 40 AI vehicles + 1 player + ~5 police jeeps = ~46 vehicles.
  - Each vehicle has 1+ body mesh + 3–4 separated wheel meshes + 2 headlight meshes = **6–8 draw calls/vehicle**.
  - `46 × 7 = 322 draw calls` (before chunks, shadow passes, crowds, props, or ocean!).
  - Furthermore, **Three.js `renderer.info.render.calls` counts `DirectionalLight` shadow-map pass draws!** Every visible mesh with `castShadow = true` inside the shadow frustum counts **2 draw calls** (shadow pass + main pass).
- **Recommended Architecture (`VehicleInstancer` + Merged Chunks + Instanced Props/Crowds):**
  1. **Keep `AssetLoader` `THREE.Group` + wheel `Mesh`es as the canonical transform hierarchy** inside each `VehicleController` (so `vehicle.group`, `vehicle.wheels`, and `DynamicRayCastVehicleController` wheel sync work identically in code and tests).
  2. **Render the Player Vehicle (and any loaded `.glb` override) directly** via its `THREE.Group` (with body sub-meshes merged or minimal = **~5–6 draw calls**).
  3. **Batch ALL pooled AI & Police procedural vehicles via `VehicleInstancer` (`THREE.InstancedMesh`):**
     - Hide the AI proxy `group` (`group.visible = false`), update chassis + wheel local matrices every tick, and copy `matrixWorld` (computed via zero-alloc `Matrix4.multiplyMatrices`) into shared `InstancedMesh` buffers:
       - 5 Archetype Body `InstancedMesh`es (vertex-colored merged chassis+cabin+windows for Taxi, Bus, Rickshaw, Sedan, Police): **5 draw calls**
       - 1 Shared Wheel `InstancedMesh` (all ~160–180 AI wheels, scaled per archetype via instance matrix): **1 draw call**
       - 1 Headlight Emissive Lens `InstancedMesh` + 1 Headlight Ground-Cone `InstancedMesh` (decal beam on road at night — **never** 40 `SpotLight`s!): **2 draw calls**
       - 1 Police Lightbar `InstancedMesh` (alternating red/blue `setColorAt`): **1 draw call**
     - **Result:** All ~45 AI/Police vehicles cost **9 draw calls total** instead of ~315!
  4. **Projected Worst-Case Draw-Call Budget (Full Night Simulation + Shadows):**

| System | Strategy | Est. Draw Calls (Main) | Est. Shadow Pass Calls | Total |
|---|---|---|---|---|
| 3×3 Map Chunks (9 active) | `mergeGeometries` per shared material (3–4 mats/chunk) | 27–36 | 9–18 (buildings only) | 36–54 |
| Ocean, Beach, Seawall | 1 Ocean plane + 1 Beach curve + 1 Seawall/Promenade | 3 | 0 | 3 |
| Props (`PropsInstancer`) | Streetlight poles (1) + bulbs (1) + glow (1) + Tetrapods (1) + Palms (2) | 6 | 1 (poles/palms opt.) | 7 |
| Landmarks (Air India/Trident/Wankhede) | Merged into chunks or 3–4 dedicated meshes | 4 | 3 | 7 |
| Player Vehicle (direct `Group`) | 1 merged body + 4 wheels + 1 headlight mesh | 6 | 1 (body only) | 7 |
| ~45 AI + Police Vehicles (`VehicleInstancer`) | 5 body + 1 wheel + 2 headlight + 1 lightbar `InstancedMesh` | 9 | 5 (bodies only) | 14 |
| ~75 Pedestrians (`CrowdManager`) | 2–3 `InstancedMesh`es (torso/head/limbs) + 1 ragdoll batch | 4 | 2 | 6 |
| Player On-Foot + Weapons/VFX | Player mesh + weapon + pooled muzzle/RPG/explosion `InstancedMesh` | 5 | 1 | 6 |
| **TOTAL (Worst Case)** | | **~64–73** | **~22–31** | **~86–104** |

  - **Headroom:** ~46–64 draw calls below the `< 150` ceiling even with all 9 chunks visible and `PCFSoftShadowMap` active!

---

## 3. Proposed Module Contracts & Interfaces

```ts
// src/core/types.ts
export type TimeOfDay = 'DAY' | 'SUNSET' | 'NIGHT';
export type VehicleArchetype = 'taxi' | 'bus' | 'rickshaw' | 'police' | 'sedan';
export type WeaponId = 1 | 2 | 3 | 4; // 1: Unarmed, 2: Pistol, 3: Rifle, 4: RPG
export type Vec3Tuple = readonly [number, number, number];

export interface Updatable {
  fixedUpdate?(dt: number): void; // Called at strict 60Hz (dt = 1/60)
  update?(dt: number, alpha: number): void; // Called once per render frame
}
```

### `src/core/EventBus.ts`
```ts
export interface EngineEventMap {
  TIME_OF_DAY_CHANGED: { mode: TimeOfDay; progress: number; isNight: boolean };
  GUNSHOT_FIRED: { origin: Vec3Tuple; direction: Vec3Tuple; weaponId: WeaponId; isPlayer: boolean };
  EXPLOSION_TRIGGERED: { position: Vec3Tuple; radius: number; force: number; sourceId?: string };
  VEHICLE_ENTERED: { vehicleId: string; archetype: VehicleArchetype };
  VEHICLE_EXITED: { vehicleId: string; exitPosition: Vec3Tuple };
  VEHICLE_EXPLODED: { vehicleId: string; position: Vec3Tuple; byPlayer: boolean };
  VEHICLE_SPLASH_RESET: { vehicleId: string; fromY: number; toPosition: Vec3Tuple };
  PEDESTRIAN_STRUCK: { pedId: number; position: Vec3Tuple; impulse: Vec3Tuple; byPlayer: boolean };
  WANTED_LEVEL_CHANGED: { level: number; heat: number };
  CHUNK_LOADED: { key: string; cx: number; cz: number };
  CHUNK_UNLOADED: { key: string; cx: number; cz: number };
}

export class EventBus {
  on<K extends keyof EngineEventMap>(event: K, listener: (payload: EngineEventMap[K]) => void): () => void;
  off<K extends keyof EngineEventMap>(event: K, listener: (payload: EngineEventMap[K]) => void): void;
  emit<K extends keyof EngineEventMap>(event: K, payload: EngineEventMap[K]): void;
}
```

### `src/core/Engine.ts`
```ts
export interface SharedWorldMaterials {
  roadAsphalt: THREE.MeshStandardMaterial;
  sidewalkConcrete: THREE.MeshStandardMaterial;
  artDecoFacade: THREE.MeshStandardMaterial;
  buildingWindows: THREE.MeshStandardMaterial;   // Emissive driven by TimeOfDay
  parkGround: THREE.MeshStandardMaterial;
  streetLightBulb: THREE.MeshStandardMaterial;   // Emissive driven by TimeOfDay
  stadiumFloodlight: THREE.MeshStandardMaterial; // Emissive driven by TimeOfDay
  vehicleHeadlight: THREE.MeshStandardMaterial;  // Emissive driven by TimeOfDay
  vehicleHeadlightBeam: THREE.MeshBasicMaterial; // Opacity driven by TimeOfDay
}

export interface Engine {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly eventBus: EventBus;
  readonly input: InputManager;
  readonly physics: PhysicsWorld;
  readonly materials: SharedWorldMaterials;
  registerSystem(system: Updatable): void;
  setTimeOfDay(mode: TimeOfDay, immediate?: boolean): void;
  cycleTimeOfDay(): TimeOfDay;
  getTimeOfDay(): TimeOfDay;
  getRenderStats(): { fps: number; drawCalls: number; triangles: number };
  start(): void;
  dispose(): void;
}
```

### `src/core/PhysicsWorld.ts`
```ts
export const CollisionGroup = {
  WORLD_GROUND: 1 << 0,
  WORLD_BUILDING: 1 << 1,
  WORLD_SEAWALL: 1 << 2,
  VEHICLE_CHASSIS: 1 << 3,
  PLAYER_BODY: 1 << 4,
  PEDESTRIAN: 1 << 5,
  PROJECTILE: 1 << 6,
} as const;

export function makeCollisionGroups(membership: number, filter: number): number;

export interface PhysicsWorld {
  readonly world: RAPIER.World;
  init(): Promise<void>;
  step(fixedDt: number): void;
  castRay(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxToi: number,
    filterGroups: number,
    excludeCollider?: RAPIER.Collider
  ): RAPIER.RayColliderHit | null;
}
```

### `src/core/InputManager.ts`
```ts
export interface InputManager {
  isKeyDown(code: string): boolean;
  wasKeyPressed(code: string): boolean;   // Edge-triggered
  wasKeyReleased(code: string): boolean;
  isMouseDown(button: 0 | 1 | 2): boolean;
  consumeLookDelta(out: THREE.Vector2): void;
  getScrollDelta(): number;
  endFrame(): void;
}
```

### `src/core/AssetLoader.ts` (or `src/world/AssetLoader.ts`)
```ts
export interface VehicleTintConfig {
  primaryColor: number;
  secondaryColor?: number; // e.g. yellow taxi roof, police stripe
  accentColor?: number;
}

export interface LoadedVehicleAsset {
  group: THREE.Group;
  bodyMesh: THREE.Mesh;            // Merged/single body mesh (or root group if GLB)
  wheels: THREE.Object3D[];        // Length 3 (rickshaw) or 4 (all others), separated sub-meshes
  headlightMeshes: THREE.Object3D[];
  isProceduralFallback: boolean;
}

export interface LoadedCharacterAsset {
  group: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  clips: Record<string, THREE.AnimationAction>;
  isProceduralFallback: boolean;
}

export interface AssetLoader {
  preloadAll(): Promise<void>;
  createVehicle(archetype: VehicleArchetype, tint?: Partial<VehicleTintConfig>): LoadedVehicleAsset;
  createCharacter(tintColor?: number): LoadedCharacterAsset;
}
```

### `src/world/ChunkStreamer.ts`, `OceanAndCoast.ts`, `PropsInstancer.ts`
```ts
export interface ChunkData {
  cx: number;
  cz: number;
  buildings: Array<{
    footprint: Array<[number, number]>; // [x, z] polygon
    height: number;
    colorHex: number;
    landmarkId?: 'air_india' | 'trident' | 'oberoi' | 'wankhede' | 'churchgate';
  }>;
  roads: Array<{ points: Array<[number, number]>; width: number; lanes: number }>;
  sidewalks: Array<{ points: Array<[number, number]>; width: number }>;
  landPolygon?: Array<[number, number]>; // Clipped east of seawall for ground collider
}

export interface ChunkStreamer extends Updatable {
  init(): Promise<void>;
  updateFocusPosition(worldX: number, worldZ: number): void;
  getActiveChunkCount(): number;
  getSeawallSpline(): ReadonlyArray<Vec3Tuple>;
}

export interface OceanAndCoast extends Updatable {
  init(seawallSpline: ReadonlyArray<Vec3Tuple>): void;
  getSeaLevel(): number; // -1.5
  isOverSea(x: number, z: number): boolean;
}
```

---

## 4. Caveats
- **Greenfield codebase:** Because no `src/` or `package.json` exists yet, module interfaces above are proposed contracts ready for parallel implementation; exact `three` and `@dimforge/rapier3d-compat` patch versions should be pinned at scaffold time (`npm install`).
- **`.glb` Overrides vs. `< 150` Draw Calls:** If optional multi-material `.glb` models are later placed into `public/models/` and have unmerged sub-meshes (e.g., 12 materials per car), rendering 40 directly would exceed 150 calls. `AssetLoader` / `VehicleInstancer` should extract/merge static `.glb` body parts per material or keep `.glb` instances instanced per archetype.
- **Shadow Map Cost:** Enabling `castShadow = true` on too many chunk/prop meshes directly doubles their `renderer.info.render.calls` count; restrict `castShadow` to building meshes, vehicle body instanced meshes, player, and pedestrian instanced meshes (never roads, sidewalks, water, tetrapods, or streetlight bulbs).
- **Wankhede & Landmarks:** Exact coordinates verified in `data/marine-drive.osm.json`, though if `build-osm-chunks.ts` filters buildings by a tighter bbox (`18.9250..18.9550, 72.8180..72.8280`), note that `way 625655116` (western Chowpatty coastline) extends west to `72.79382` — clipping vs. retaining the Chowpatty curve must preserve `18.948..18.955` around Girgaon Chowpatty.

---

## 5. Verification Method
Once implemented, verify independently via:
1. **Static & Build Checks:**
   - `npm run build-map` (confirms `public/map-chunks/*.json`, `seawall.json`, `road_graph.json` generated offline from `data/marine-drive.osm.json` with `>= 25` road nodes & directed segments, and landmark overrides present for Air India, Trident, Wankhede).
   - `npx tsc --noEmit` (must pass with `"strict": true` and 0 errors).
   - `npm run build` (must produce clean Vite bundle with 0 errors and inlined Rapier WASM).
2. **Runtime & Telemetry Checks (Playwright with WebGL enabled via `npm test`):**
   - Intercept all network requests: fail if any non-`localhost` / non-`data:` / non-`blob:` request occurs, or if any console error / pageerror / HTTP `>= 400` response occurs (confirming `AssetLoader` manifest + fallback works cleanly when `public/models/*.glb` are absent).
   - Inspect `window.__MTOWN_DEBUG__` across `DAY` → `SUNSET` → `NIGHT` (`T` key): verify `activeChunkCount > 0`, `streetLightBulb.emissiveIntensity` & `buildingWindows.emissiveIntensity` increase in `NIGHT` over `DAY`, every vehicle exposes 3 or 4 separated wheel sub-meshes synced to Rapier wheel transforms, a vehicle placed at `y < -1.5` resets to road `y >= 0`, and under full simulation (3×3 chunks + ~40 vehicles + ~75 pedestrians + `NIGHT` mode) `renderer.info.render.calls < 150`.
3. **Invalidation Conditions:** Any change adding per-vehicle `SpotLight`s, rendering 40 unbatched vehicle `Group`s with separate wheel meshes, placing an unclipped global `y = 0` floor collider over the ocean, or fetching `public/models/*.glb` without checking manifest/HTML-fallback invalidates this design.
