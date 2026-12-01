# Project: Mumbai Marine Drive 3D Open-World Sandbox (`mtown`)

## Architecture
A browser-based 3D GTA-style open-world arcade sandbox along Mumbai's Marine Drive (NCPA / Nariman Point to Girgaon Chowpatty, inland to Churchgate & Oval Maidan), built with Vite, TypeScript (`"strict": true`), Three.js, and Rapier3D (`@dimforge/rapier3d-compat` base64-inlined WASM) with **zero external runtime network requests**.

### Coordinate & Physics Conventions (Locked Across All Modules)
- **Projection Origin**: `LAT0 = 18.9400`, `LON0 = 72.8230`, `R = 6378137`.
  - `+X` = East (inland toward Churchgate / Oval Maidan)
  - `-Z` = North (toward Girgaon Chowpatty)
  - `+Z` = South (toward NCPA / Nariman Point)
  - `+Y` = Up (road level `y = 0.0`, seawall top `y = 1.1m`, Arabian Sea plane `y = -1.5m`)
- **Entity/Vehicle Local Axes**: `-Z` forward, `+X` right, `+Y` up. Rapier `DynamicRayCastVehicleController` uses `directionCs = (0, -1, 0)` and `axleCs = (1, 0, 0)`. Wheel cylinder meshes are rotated once by `Math.PI / 2` around `Z` at construction so local `+X` is the axle.
- **Chunk Grid**: `250m × 250m` chunks (`cx = Math.floor(x / 250)`, `cz = Math.floor(z / 250)`), covering `x ∈ [-1600, 750]`, `z ∈ [-1850, 2000]` so Chowpatty Beach (`way 625655116[44..59]`) and northern Marine Drive (`1136622918`/`1138675561`) are never truncated.
- **Rapier Collision Groups (`(membership << 16) | filter`)**:
  - `WORLD_GROUND = 1 << 0` (clipped east of `seawall.json`; NO `y = 0` plane over Arabian Sea!)
  - `WORLD_BUILDING = 1 << 1`
  - `WORLD_SEAWALL = 1 << 2`
  - `VEHICLE_CHASSIS = 1 << 3` (collides with ground, building, seawall, vehicle, player, projectile — excludes pedestrian solid bounce)
  - `PLAYER_BODY = 1 << 4` (disabled when `IN_VEHICLE`)
  - `PEDESTRIAN = 1 << 5`
  - `PROJECTILE = 1 << 6`
  - Wheel raycasts filter exclusively `(WORLD_GROUND | WORLD_SEAWALL | WORLD_BUILDING)`.

### Draw-Call & Performance Architecture (`< 150` Draw Calls, Zero Heap Alloc in `update()`)
- **Static Chunk Merging**: `mergeGeometries` per shared global material (`roadAsphalt`, `sidewalkConcrete`, `artDecoFacade`, `buildingWindows`, `parkGround`) across the active 3×3 chunk grid.
- **Instanced World Props**: Queen's Necklace streetlights (poles + orange emissive bulbs + glow halos), coastal tetrapods, and palms rendered via `THREE.InstancedMesh`.
- **Hybrid `VehicleInstancer`**: Every vehicle maintains a canonical `AssetLoader` `THREE.Group` with 3 (`rickshaw`) or 4 (`taxi`, `bus`, `sedan`, `police`) separated wheel `Object3D` sub-meshes synced to Rapier wheel transforms. Player vehicle (and optional `.glb` overrides) renders directly; pooled AI traffic and Police Jeeps render via shared `InstancedMesh` batches (archetype bodies, shared wheels, emissive headlight lenses/cones, police lightbars) so ~45 vehicles cost ~9–14 draw calls instead of ~300+.
- **Instanced Crowds**: ~75+ pedestrians render via grouped `THREE.InstancedMesh` parts (~4–6 draw calls).
- **Shadow Restraint**: `castShadow = true` limited to buildings, vehicle bodies, player, and pedestrians (never roads, sidewalks, ocean, tetrapods, or streetlight bulbs).
- **Zero-Allocation 60Hz Loop**: Pre-allocated scratch `Vector3`/`Quaternion`/`Matrix4`/`Ray` at class/module scope.

## Code Layout
```
/Users/parth/code/mtown/
├── package.json
├── tsconfig.json                   # "strict": true
├── vite.config.ts                  # es2022 target, virtual/static model manifest
├── index.html                      # zero external fonts/CDNs
├── playwright.config.ts
├── scripts/
│   └── build-osm-chunks.ts         # Offline OSM -> chunks, road_graph, seawall, pedestrian_paths
├── public/
│   ├── map-chunks/
│   │   ├── manifest.json
│   │   ├── road_graph.json
│   │   ├── seawall.json
│   │   ├── pedestrian_paths.json
│   │   └── chunk_<cx>_<cz>.json
│   └── models/
│       └── manifest.json           # {"models":[]} unless optional .glb files are added
├── src/
│   ├── main.ts                     # App entrypoint & system registration
│   ├── core/
│   │   ├── types.ts                # Shared domain, map, and MTownDebugState interfaces
│   │   ├── EventBus.ts             # Typed pub/sub
│   │   ├── InputManager.ts         # Keyboard/Mouse + non-locked fallback
│   │   ├── PhysicsWorld.ts         # @dimforge/rapier3d-compat init, step, collision groups, raycasts
│   │   ├── Engine.ts               # Scene, Renderer, Queen's Necklace lighting cycle, 60Hz loop
│   │   └── AssetLoader.ts          # Manifest + GLB magic-byte guard, tints, AnimationMixer, procedural fallbacks
│   ├── world/
│   │   ├── ProceduralTextures.ts   # Canvas textures (Art Deco facades, lit windows, asphalt, tiles)
│   │   ├── OceanAndCoast.ts        # Animated Arabian Sea (-1.5m), seawall, Chowpatty sand curve
│   │   ├── PropsInstancer.ts       # Instanced streetlights, coastal tetrapods, palms
│   │   └── ChunkStreamer.ts        # 3x3 chunk streaming, mergeGeometries, landmark overrides, clipped ground colliders
│   ├── vehicles/
│   │   ├── VehicleDefinitions.ts   # Specs for taxi, bus, rickshaw, sedan, police
│   │   ├── VehicleController.ts    # Rapier DynamicRayCastVehicleController, drift, damage, sea splash-reset
│   │   ├── VehicleInstancer.ts     # InstancedMesh batch renderer synced to vehicle/wheel transforms
│   │   └── TrafficManager.ts       # ~40 pooled AI vehicles, road graph nav, raycast braking, horn, >450m recycle
│   ├── entities/
│   │   ├── CameraRig.ts            # Smooth follow, OTS aim, chase cam, occlusion raycast, aimCameraAt hook
│   │   ├── PlayerController.ts     # KinematicCharacterController, walk/sprint/jump/autostep, E-key hijacking
│   │   ├── RagdollSystem.ts        # Impact knockback & explosion ragdoll dynamics
│   │   └── CrowdManager.ts         # >=75 instanced promenade/sidewalk pedestrians, STROLL/FLEE/RAGDOLL FSM
│   ├── combat/
│   │   ├── ExplosionSystem.ts      # Pooled fireball/smoke VFX + radial Rapier blast + chain explosions
│   │   ├── WeaponSystem.ts         # Slots 1-4 (Unarmed, Pistol, Rifle, RPG), hitscan & swept rocket
│   │   └── WantedSystem.ts         # 1-5 star heat, pursuing Police Jeeps with lightbars, roadblocks
│   ├── ui/
│   │   └── HUD.ts                  # Minimal zero-CDN DOM/CSS HUD + toggleable FPS/draw-call counter
│   └── game/
│       └── GameApp.ts              # Wires all systems + exposes window.__MTOWN_DEBUG__
└── tests/
    └── e2e/                        # Playwright WebGL verification suite (Tiers 1-4 + Tier 5)
```

## Feature Inventory
Every feature from `ORIGINAL_REQUEST.md` is assigned to a milestone and must be covered by the E2E Testing Track.

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F1 | Offline OSM Map Pipeline | `build-osm-chunks.ts` reads `data/marine-drive.osm.json`, outputs `250m×250m` chunks, `seawall.json`, `pedestrian_paths.json`, and connected `road_graph.json` (>=25 nodes & directed lane segments; Kosaraju SCC + Chowpatty bridge) with zero runtime API calls | M1 | R1, AC1 |
| F2 | Core Engine, Physics & Input | Vite + TS strict, Rapier3D-compat fixed 60Hz loop, collision bitmasks, `InputManager`, `EventBus`, zero heap allocs in `update()` | M2 | R1, R2, AC2 |
| F3 | AssetLoader & Procedural Fallbacks | Optional `.glb` override loader (`taxi/bus/rickshaw/police/sedan/human.glb`) gated by manifest + GLB header check, tint overrides, `AnimationMixer`, procedural `THREE.Group` with colored box bodies & 3–4 separated wheel cylinder sub-meshes | M2 | R3, AC3, AC5 |
| F4 | Chunk Streaming & Landmarks | Dynamic 3×3 chunk streaming around player, static `mergeGeometries` per material, Art Deco extrusions + Air India (`way/358470268`), Trident (`way/753875938`), Oberoi (`way/753875937`), and Wankhede Stadium (`rel/7432173` + floodlights) | M3 | R2, AC4 |
| F5 | Coastline, Tetrapods, Beach & Sea | Western promenade walkway, concrete seawall collider (`y=0..1.1m`), instanced tetrapods, Girgaon Chowpatty sand curve, animated Arabian Sea (`y=-1.5m`), clipped land collider | M3 | R2, AC4 |
| F6 | Queen's Necklace Lighting Cycle | Live Day / Sunset / Night cycle with gradual progression + `T`-key instant toggle updating sun/sky/hemisphere/fog, window emissives, vehicle headlights, and curved ribbon of orange instanced promenade streetlights | M3 | R2, AC4 |
| F7 | Drivable Mumbai Vehicles | Rapier `DynamicRayCastVehicleController` syncing 3–4 separated wheel transforms across Kaali-Peeli Taxi, BEST Double-Decker Bus, Auto-Rickshaw, Sedan, and Police Jeep; arcade drift, damage/explosion states, night headlights | M4 | R3, AC5 |
| F8 | Pooled AI Traffic & Sea Reset | ~40 pooled AI vehicles (>=35 active) navigating `road_graph.json` (left-hand traffic), forward obstacle raycast braking, horn feedback, >450m recycling, automatic splash-reset onto nearest road node when `y < -1.2m` | M4 | R3, AC5 |
| F9 | On-Foot Controller & Camera | Third-person Rapier `KinematicCharacterController` (walk, `Shift` sprint, `Space` jump, curb step-climbing) with smooth camera follow and occlusion raycast | M5 | R4, AC6 |
| F10 | Seamless Vehicle Hijacking | `E`-key transitions `ON_FOOT <-> IN_VEHICLE` for any nearby vehicle (bounds-based proximity so buses work), AI driver ejection, exit placement clearance | M5 | R4, AC6 |
| F11 | Promenade & Sidewalk Crowds | ~75+ instanced pedestrians (`THREE.InstancedMesh`) along promenade & sidewalks, `STROLL` locomotion, physics knockback/ragdoll on vehicle/blast impact, `FLEE` away from gunfire/explosions | M5 | R4, AC6, AC7 |
| F12 | Aiming & Hitscan Weapons | Right-Click over-the-shoulder aim, Left-Click fire, muzzle/impact VFX, slots `1` Unarmed, `2` Pistol, `3` Assault Rifle | M6 | R5, AC7 |
| F13 | RPG Launcher & Chain Explosions | Slot `4` RPG physical swept rocket applying radial Rapier blast impulses, vehicle damage, and cascading chain explosions | M6 | R5, AC7 |
| F14 | 5-Star Mumbai Police Pursuit | 1–5 star `WantedSystem` escalating heat on crimes, spawning pursuing Mumbai Police Jeeps with flashing red/blue lightbars and roadblocks | M6 | R5, AC7 |
| F15 | Gameplay HUD & Perf Overlay | Clean DOM/CSS HUD: vehicle speed, active weapon, player health, time-of-day, wanted stars, toggleable FPS & draw-call counter | M6 | R5 |
| F16 | Performance & Runtime Purity | Headless WebGL Playwright boot with zero uncaught exceptions, zero failed critical asset errors, zero external runtime network requests, `window.__MTOWN_DEBUG__`, and `renderer.info.render.calls < 150` under full active simulation | M7 | AC3, AC8 |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|--------------|--------|
| M1 | `scaffold_and_map` | Vite + TS strict + Three.js + Rapier3D-compat + Playwright scaffold, `src/core/types.ts`, `scripts/build-osm-chunks.ts`, generated `public/map-chunks/*` & `public/models/manifest.json` | none | DONE (82 chunks, 537 nodes, 1048 edges, 342 seawall pts, 857 buildings) |
| M2 | `core_and_asset_loader` | `src/core/{EventBus,InputManager,PhysicsWorld,Engine,AssetLoader}.ts`, `src/main.ts` bootstrap, Queen's Necklace lighting rig & shared materials, `AssetLoader` procedural fallbacks + manifest/GLB guard | M1 | IN_PROGRESS |
| M3 | `world_and_coastline` | `src/world/{ProceduralTextures,OceanAndCoast,PropsInstancer,ChunkStreamer}.ts`: 3×3 streaming, `mergeGeometries`, Art Deco & landmark overrides, seawall collider, tetrapods, Chowpatty, animated sea, streetlights | M1, M2 | IN_PROGRESS |
| M4 | `vehicles_and_traffic` | `src/vehicles/{VehicleDefinitions,VehicleController,VehicleInstancer,TrafficManager}.ts`: 5 archetypes, 3/4 separated wheels, arcade drift, ~40 pooled AI traffic, raycast braking, horn, >450m recycle, `y < -1.2m` sea reset | M1, M2, M3 | IN_PROGRESS |
| M5 | `player_and_crowds` | `src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts`: kinematic on-foot + curb autostep, `E` hijacking, ~75+ instanced pedestrians with stroll/knockback/`FLEE` | M1, M2, M3, M4 | IN_PROGRESS |
| M6 | `combat_police_and_hud` | `src/combat/{ExplosionSystem,WeaponSystem,WantedSystem}.ts`, `src/ui/HUD.ts`, `src/game/GameApp.ts`: weapons `1`–`4`, RPG blasts & chain explosions, 1–5★ Police Jeeps + roadblocks, HUD, complete `window.__MTOWN_DEBUG__` | M2, M3, M4, M5 | IN_PROGRESS |
| M7 | `final_e2e_and_hardening` | Phase 1: Pass 100% of E2E Test Suite (Tiers 1–4); Phase 2: Adversarial white-box coverage hardening (Tier 5) until zero gaps remain | M1–M6, E2E Track | PLANNED |
| E2E | `e2e_testing_track` | Parallel opaque-box Playwright WebGL test infrastructure + Tiers 1–4 tests covering F1–F16; publishes `TEST_READY.md` | M1 (for `playwright` install & `types.ts` debug contract) | IN_PROGRESS |

## Interface Contracts

### 1. OSM Map Artifacts (`public/map-chunks/*`)
- **`road_graph.json`**: `{ origin: { lat0, lon0 }, nodes: RoadNode[], edges: RoadEdge[] }`
  - `RoadNode`: `{ id: string, x: number, z: number, edgeIds: string[] }`
  - `RoadEdge`: `{ id: string, from: string, to: string, points: [number, number][], length: number, lanes: number, oneway: boolean, speedLimitKmh: number, highway: string, name?: string }`
- **`seawall.json`**: `{ points: Array<{ x: number, z: number, nx: number, nz: number, isChowpatty: boolean }> }` (`nx, nz` point landward/+East).
- **`pedestrian_paths.json`**: `{ promenades: Array<[number, number][]>, plazas: Array<[number, number][]>, sidewalks: Array<[number, number][]> }`.
- **`chunk_<cx>_<cz>.json`**: `{ cx, cz, buildings: Array<{ id, footprint: [number,number][], holes?: [number,number][][], height, colorHex, landmarkId? }>, roads: Array<{ points: [number,number][], width, lanes, oneway }>, sidewalks: Array<{ points: [number,number][], width }>, landPolygons: Array<[number,number][][]> }`.

### 2. Core & AssetLoader (`src/core/*`)
- **`Updatable`**: `{ fixedUpdate?(dt: number): void; update?(dt: number, alpha: number): void }` registered via `engine.registerSystem(system)`.
- **`AssetLoader`**:
  - `preloadAll(): Promise<void>` (reads `public/models/manifest.json` — zero 404s when no `.glb` files exist; verifies GLB magic `0x46546C67` before `GLTFLoader.parse`).
  - `createVehicle(archetype: VehicleArchetype, tint?: Partial<VehicleTintConfig>): LoadedVehicleAsset` -> returns `{ group, bodyMesh, wheels: THREE.Object3D[], headlightMeshes, isProceduralFallback }` (`wheels.length === 3` for `rickshaw`, `4` for `taxi`/`bus`/`sedan`/`police`).
  - `createCharacter(tintColor?: number): LoadedCharacterAsset` -> returns `{ group, mixer, clips, isProceduralFallback }`.

### 3. Vehicles, Entities & Combat (`src/vehicles/*`, `src/entities/*`, `src/combat/*`)
- **`VehicleController`**: wraps Rapier `RigidBody` + `DynamicRayCastVehicleController` + `LoadedVehicleAsset`, exposes `id`, `archetype`, `isPlayerControlled`, `hp`, `maxHp`, `isExploded`, `isBraking`, `hornCount`, `splashResetCount`, `getWheelWorldPositions()`, `resetToRoad(node)`, `applyDamage(amount, impulse?, point?)`.
- **`TrafficManager`**: maintains `>= 35` (`~40` target) pooled AI vehicles on `road_graph.json`, forward raycast braking, >450m recycle, unconditional `y < -1.2m` splash-reset across all active vehicles, and `VehicleInstancer` updates.
- **`PlayerController`**: `mode: 'ON_FOOT' | 'IN_VEHICLE'`, Rapier `KinematicCharacterController` with `enableAutostep(0.45, 0.25, true)`, `E`-key bounds-based hijacking (`<= 2.5m` to vehicle AABB/OBB) & safe exit.
- **`CrowdManager`**: `>= 75` (`~78–85`) instanced pedestrians (`STROLL | FLEE | RAGDOLL`), subscribes to `GUNSHOT_FIRED`, `EXPLOSION_TRIGGERED`, and checks vehicle impacts.
- **`WeaponSystem` / `ExplosionSystem` / `WantedSystem`**: Slots `1`–`4`, camera-center hitscan + swept RPG projectile, radial Rapier impulse + chain explosions, 1–5 star heat, pursuing Police Jeeps + roadblocks.

### 4. Debug & E2E Telemetry Contract (`window.__MTOWN_DEBUG__`)
Defined in `src/core/types.ts`:
- `getState(): MTownDebugState` (exposes `ready`, `frameCount`, `fps`, `drawCalls`, `triangles`, `timeOfDay`, `lighting`, `world`, `assets`, `player`, `traffic`, `crowds`, `combat`, `police`).
- Deterministic non-cheating test helpers: `teleportPlayerNearVehicle(archetype?)`, `placeObstacleAheadOfVehicle(vehicleId, distanceMeters?)`, `clearTestObstacles()`, `moveVehicleToSea(vehicleId)`, `aimCameraAt(target)`, `getNearestTrafficVehicleId()`, `getNearestPedestrianPos()`.
