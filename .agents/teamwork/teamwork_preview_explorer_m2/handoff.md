# M2 Core & AssetLoader Blueprint Handoff Report

**Summary:** Verified all installed library APIs (`@dimforge/rapier3d-compat@^0.21.0`, `three@^0.187.0`, `@types/three@^0.187.0`, `typescript@^7.0.2`, `vite@^8.4.0`) against `src/core/types.ts` and existing M1 scaffold files. Key verified findings: (1) Three.js r187 removed `PCFSoftShadowMap` and logs a warning falling back to `PCFShadowMap` — `Engine.ts` must use `THREE.PCFShadowMap`; (2) Rapier `World.castRay` / `castRayAndGetNormal` support `filterExcludeCollider` natively in WASM with zero closure allocation, and `PhysicsWorld` should normalize 16-bit category masks (`(u >>> 16) === 0`) to `makeCollisionGroups(0xffff, u)` with `>>> 0`; (3) `InputManager` should maintain separate fixed-step and render-frame edge-trigger sets so multi-substep frames never double-fire and high-FPS zero-substep frames never drop inputs; and (4) `AssetLoader` procedural wheel cylinders must bake `geometry.rotateZ(Math.PI / 2)` into the geometry at construction so M4 wheel quaternion updates spin around local `+X` without clobbering axle alignment.

---

## 1. Observation

### 1.1 Project Toolchain & Existing Scaffold
- **`package.json` (lines 11–24):**
  - Dependencies: `"@dimforge/rapier3d-compat": "^0.21.0"`, `"three": "^0.187.0"`.
  - DevDependencies: `"@playwright/test": "^1.65.1"`, `"@types/node": "^24.0.0"`, `"@types/three": "^0.187.0"`, `"typescript": "^7.0.2"`, `"vite": "^8.4.0"`.
  - Scripts: `"typecheck": "tsc --noEmit && tsc -p tsconfig.node.json --noEmit"`, `"build": "vite build"`, `"test": "playwright test"`.
- **`tsconfig.json` (lines 2–20):**
  - `"target": "ES2022"`, `"module": "ESNext"`, `"moduleResolution": "bundler"`, `"isolatedModules": true`, `"verbatimModuleSyntax": true`, `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"noFallthroughCasesInSwitch": true`.
  - Note: `"verbatimModuleSyntax": true` requires `import type { ... }` for all type-only imports (otherwise `tsc --noEmit` fails).
- **`vite.config.ts` (lines 8–45):**
  - Defines `modelManifestPlugin()` serving `virtual:model-manifest` (`export const AVAILABLE_MODELS = [...] as const;` scanned from `public/models/*.glb`).
  - `assetsInclude: ['**/*.glb']`, `optimizeDeps.include: ['@dimforge/rapier3d-compat']`, `build.target: 'es2022'`.
- **`src/vite-env.d.ts` (lines 3–10):** Declares `module 'virtual:model-manifest'` (`AVAILABLE_MODELS: readonly string[]`) and `module '*.glb'`.
- **`public/models/manifest.json` (lines 1–3):** `{ "models": [] }`.
- **`public/map-chunks/manifest.json` (lines 19–24):** `spawnPoint: { x: 52.13, y: 0, z: -249.21, yaw: 0.2842 }`.
- **`src/main.ts` (lines 73–101):** Currently installs a scaffold `window.__MTOWN_DEBUG__` and creates `<canvas id="mtown-canvas">` inside `#app` with `dataset.webglReady = 'true'`.
- **`tests/e2e/smoke.spec.ts` (lines 12–153):** Enforces zero `console.error`, zero `pageerror`, zero HTTP status `>= 400`, zero non-`127.0.0.1:4173` requests (except `data:` / `blob:`), `#app canvas` with `dataset.webglReady === 'true'`, and `window.__MTOWN_DEBUG__` returning `timeOfDay === 'DAY'`.
- **`src/core/types.ts` (lines 1–687):** Already locks all M2 interfaces (`Updatable`, `EngineEventMap`, `IEventBus`, `IInputManager`, `IPhysicsWorld`, `SharedWorldMaterials`, `RenderStats`, `LightingTelemetry`, `IEngine`, `VehicleTintConfig`, `LoadedVehicleAsset`, `LoadedCharacterAsset`, `AssetStatus`, `IAssetLoader`) and `CollisionGroup` + `WHEEL_RAYCAST_FILTER` + `makeCollisionGroups`.

### 1.2 Installed `@dimforge/rapier3d-compat` (`^0.21.0`) APIs
Verified directly in `node_modules/@dimforge/rapier3d-compat/dist/`:
- **`rapier.d.ts:1–3` & `exports.d.ts:1–8`:** Default export `RAPIER` plus named exports (`import RAPIER from '@dimforge/rapier3d-compat'`).
- **`init.d.ts:5`:** `export declare function init(): Promise<void>;` — must be `await`ed before instantiating `World` or any Rapier class.
- **`pipeline/world.d.ts`:**
  - `constructor(gravity: Vector, ...)` (`line 44`).
  - `step(eventQueue?: EventQueue, hooks?: PhysicsHooks): void` (`line 75`).
  - `set timestep(dt: number)` / `get timestep(): number` (`lines 93, 106`).
  - `free(): void` (`line 43`) — frees WASM world and all internal sets.
  - `castRay(ray: Ray, maxToi: number, solid: boolean, filterFlags?: QueryFilterFlags, filterGroups?: InteractionGroups, filterExcludeCollider?: Collider, filterExcludeRigidBody?: RigidBody, filterPredicate?: (collider: Collider) => boolean): RayColliderHit | null` (`line 405`).
  - `castRayAndGetNormal(ray: Ray, maxToi: number, solid: boolean, filterFlags?: QueryFilterFlags, filterGroups?: InteractionGroups, filterExcludeCollider?: Collider, filterExcludeRigidBody?: RigidBody, filterPredicate?: (collider: Collider) => boolean): RayColliderIntersection | null` (`line 418`).
- **`rapier_wasm3d.d.ts:7–8`:** Underlying WASM `castRay` / `castRayAndGetNormal` accept `filter_exclude_collider: number | null | undefined` directly as a collider handle integer.
- **`geometry/ray.d.ts:9–26, 60–108`:**
  - `new Ray(origin: Vector, dir: Vector)` exposes mutable `origin: Vector` and `dir: Vector` fields (`lines 13, 17`) so a single `RAPIER.Ray` can be mutated in-place per raycast.
  - `RayColliderHit`: `{ collider: Collider, timeOfImpact: number }`.
  - `RayColliderIntersection`: `{ collider: Collider, timeOfImpact: number, normal: Vector, featureType: FeatureType, featureId: number | undefined }`.
- **`geometry/interaction_groups.d.ts:14–16`:** Pairwise interaction condition is `((a >> 16) & b) != 0 && ((b >> 16) & a) != 0` (32-bit unsigned `(membership << 16) | filter`).
- **`pipeline/event_queue.d.ts:65–113`:** `new EventQueue(autoDrain: boolean)` (`autoDrain = true` recommended), `free(): void`, `drainCollisionEvents`, `drainContactForceEvents`, `clear()`.
- **`pipeline/query_pipeline.d.ts:4–38`:** `QueryFilterFlags`: `EXCLUDE_FIXED = 1`, `EXCLUDE_KINEMATIC = 2`, `EXCLUDE_DYNAMIC = 4`, `EXCLUDE_SENSORS = 8`, `EXCLUDE_SOLIDS = 16`, `ONLY_DYNAMIC = 3`, `ONLY_KINEMATIC = 5`, `ONLY_FIXED = 6`.
- **`dynamics/rigid_body.d.ts:589–839` & `geometry/collider.d.ts:666–1016`:** `RigidBodyDesc.dynamic()`, `.fixed()`, `.kinematicPositionBased()`, `.kinematicVelocityBased()`; `ColliderDesc.cuboid(hx, hy, hz)`, `.capsule(halfHeight, radius)`, `.trimesh(vertices, indices)`, `.cylinder(halfHeight, radius)`, `.setCollisionGroups(groups)`, `.setSolverGroups(groups)`. Also `RigidBody.translation(target?)`, `.rotation(target?)`, `.linvel(target?)` support optional `target` out-objects to avoid allocations.
- **`control/ray_cast_vehicle_controller.d.ts:52` & `control/character_controller.d.ts:115,169`:** Verified `DynamicRayCastVehicleController.set setIndexForwardAxis` (setter quirk to note for M4) and `KinematicCharacterController.enableAutostep(maxHeight, minWidth, includeDynamicBodies)`.

### 1.3 Installed `three` (`^0.187.0`) & `@types/three` (`^0.187.0`) APIs
Verified directly in `node_modules/three/` and `node_modules/@types/three/`:
- **Shadow Map Breaking Change (`constants.d.ts:28–35`, `three.module.js:8944–8948`):**
  - `@types/three/src/constants.d.ts:30–33`: `PCFSoftShadowMap` is `@deprecated since r186. Use {@link PCFShadowMap} instead.`
  - `node_modules/three/build/three.module.js:8944–8948`:
    ```js
    if ( this.type === PCFSoftShadowMap ) {
        warn( 'WebGLShadowMap: PCFSoftShadowMap has been removed. Using PCFShadowMap instead.' );
        this.type = PCFShadowMap;
    }
    ```
- **`GLTFLoader` (`@types/three/examples/jsm/loaders/GLTFLoader.d.ts:43–65`, `three/examples/jsm/loaders/GLTFLoader.js:439–584`):**
  - `parse(data: ArrayBuffer | string, path: string, onLoad: (gltf: GLTF) => void, onError?: (event: ErrorEvent) => void): void`
  - `parseAsync(data: ArrayBuffer | string, path: string): Promise<GLTF>`
  - Checks `BINARY_EXTENSION_HEADER_MAGIC = 'glTF'` (`GLTFLoader.js:1920`), which equals little-endian `uint32` `0x46546C67`.
- **`BufferGeometryUtils` (`@types/three/examples/jsm/utils/BufferGeometryUtils.d.ts:15`, `BufferGeometryUtils.js:156–364`):**
  - TS signature: `export function mergeGeometries(geometries: BufferGeometry[], useGroups?: boolean): BufferGeometry;`
  - Runtime behavior: returns `null` (and logs `console.error`) if geometries mix indexed/non-indexed or have mismatched attribute names/types (`BufferGeometryUtils.js:181–215`).
- **`SkeletonUtils` (`@types/three/examples/jsm/utils/SkeletonUtils.d.ts:30`):** `clone(source: Object3D): Object3D` for cloning rigged `.glb` `SkinnedMesh` hierarchies.
- **`AnimationMixer` (`@types/three/src/animation/AnimationMixer.d.ts:47–133`) & `AnimationAction` (`AnimationAction.d.ts:10–155`):** `new THREE.AnimationMixer(root)`, `mixer.clipAction(clip: AnimationClip): AnimationAction`, `mixer.update(deltaTime: number)`.
- **`DirectionalLight` (`DirectionalLight.d.ts:55–65`) & `WebGLInfo` (`WebGLInfo.d.ts:12,30–36`):**
  - `DirectionalLight.target` must be added to `scene` for target position changes to take effect (`DirectionalLight.d.ts:55–56`).
  - `renderer.info.render` (`{ calls, triangles, frame, lines, points }`) auto-resets at the start of `renderer.render()` when `renderer.info.autoReset === true`.

---

## 2. Logic Chain & Implementation Blueprint

### 2.1 `src/core/EventBus.ts`
- **Contract:** `IEventBus` (`src/core/types.ts:251–262`) over `EngineEventMap` (`lines 227–249`).
- **Zero-Allocation `emit()`:**
  - Store listeners in `private readonly listeners = new Map<keyof EngineEventMap, Array<(payload: any) => void>>();`.
  - In `emit(event, payload)`:
    - Look up `const list = this.listeners.get(event); if (!list || list.length === 0) return;`
    - Iterate with an indexed `for (let i = 0, len = list.length; i < len; i++) { list[i](payload); }` — avoids `Set` iterator allocation and array cloning on every emit.
    - Guard re-entrant `off()` during `emit()` using a `private emitDepth = 0` counter + deferred removal list if `emitDepth > 0` (only touched if a listener unsubscribes mid-emit; zero overhead otherwise).
  - In `on(event, listener)`: deduplicate (`if (!list.includes(listener)) list.push(listener)`), return `() => this.off(event, listener)`.
  - In `clear()`: `this.listeners.clear()`.

### 2.2 `src/core/InputManager.ts`
- **Contract:** `IInputManager` (`src/core/types.ts:264–276`).
- **Decoupling Multi-Substep `fixedUpdate` vs Render `update`:**
  - Because `Engine` runs `0..6` `fixedUpdate(FIXED_DT)` substeps and then `1` `update(dt, alpha)` per animation frame:
    - If `endFrame()` cleared `justPressed` after render, a >60Hz monitor (0 substeps on frame N) would lose keypresses checked in `fixedUpdate`, while a 30Hz lag frame (2 substeps) would fire `wasKeyPressed('KeyE')` twice in `fixedUpdate`.
  - **Solution — Dual Phase Edge Sets:**
    - Maintain `keysDown: Set<string>`, `mouseDown: Set<MouseButton>`, plus **separate edge sets**:
      - Render-phase sets (`justPressedRender`, `justReleasedRender`, `mousePressedRender`) — cleared in `endFrame()`.
      - Fixed-phase sets (`justPressedFixed`, `justReleasedFixed`, `mousePressedFixed`) — cleared in `endFixedStep()`.
    - Add `private phase: 'fixed' | 'render' = 'render'`, `setPhase(phase: 'fixed' | 'render'): void`, and `endFixedStep(): void` (called by `Engine` around the substep loop).
    - `wasKeyPressed(code)`, `wasKeyReleased(code)`, and `wasMousePressed(button)` read from the active phase set!
    - On `keydown`: if `e.repeat` is `true`, ignore edge insertion (only update `keysDown`). Otherwise add `e.code` to `keysDown`, `justPressedRender`, and `justPressedFixed`.
    - On `window` `blur` / `document` `visibilitychange` (`hidden`): clear all down and edge sets so held keys never stick across focus loss.
- **Pointer Lock + Non-Locked Playwright Fallback:**
  - `requestPointerLock()`: wrap `this.domElement.requestPointerLock?.()` in `try/catch` and attach `.catch(() => {})` if a Promise is returned (Chromium headless may reject without user gesture).
  - `isPointerLocked()`: `return document.pointerLockElement === this.domElement;`.
  - `mousemove` handling:
    - If `isPointerLocked()`: accumulate `e.movementX` / `e.movementY` into `lookDeltaX` / `lookDeltaY`.
    - Else (non-locked fallback for Playwright / mouse drag): track `lastClientX` / `lastClientY` (initialized on `mousedown`/`mouseenter` with `hasLastClient = true` so first move never jumps). When `e.buttons !== 0` (dragging with LMB/RMB), accumulate `(e.movementX !== 0 || e.movementY !== 0) ? e.movementX : (e.clientX - lastClientX)` (and same for `Y`). Update `lastClientX = e.clientX; lastClientY = e.clientY`.
  - Prevent `contextmenu` on `domElement` (`e.preventDefault()`) so Right-Click OTS aiming works cleanly.
  - `consumeLookDelta(out: THREE.Vector2)`: `out.set(this.lookDeltaX, this.lookDeltaY); this.lookDeltaX = 0; this.lookDeltaY = 0;` (zero heap alloc).
  - `getScrollDelta()`: returns `this.scrollDelta` (reset in `endFrame()`).

### 2.3 `src/core/PhysicsWorld.ts`
- **Contract:** `IPhysicsWorld` (`src/core/types.ts:278–300`).
- **Initialization & Lifecycle:**
  - `readonly rapier = RAPIER;`
  - `async init(): Promise<void>`:
    - Idempotent guard (`if (this._world) return;`).
    - `await RAPIER.init();` (initializes inlined base64 WASM).
    - `this._world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });`
    - `this._world.timestep = FIXED_DT;`
    - `this._eventQueue = new RAPIER.EventQueue(true);`
    - Pre-allocate `private readonly scratchRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });`.
  - `step(fixedDt: number): void`: sync `this._world.timestep = fixedDt` if changed, call `this._world.step(this._eventQueue)`.
  - `dispose(): void`: call `this._eventQueue?.free()`, `this._world?.free()`, null references.
- **Collision Groups (`>>> 0`) & `castRay` / `castRayAndGetNormal`:**
  - Rapier's pairwise check is `((a >> 16) & b) != 0 && ((b >> 16) & a) != 0` (`interaction_groups.d.ts:15`).
  - If a caller passes a 16-bit category mask (e.g., `WHEEL_RAYCAST_FILTER` or `CollisionGroup.WORLD_BUILDING | CollisionGroup.WORLD_GROUND`), `(filterGroups >>> 16)` is `0`, which would hit **nothing** if passed raw!
  - Normalize with:
    ```ts
    function normalizeRayFilterGroups(filterGroups: number): number {
      const u = filterGroups >>> 0;
      return (u >>> 16) === 0 ? (((0xffff << 16) | (u & 0xffff)) >>> 0) : u;
    }
    ```
    - If upper 16 bits are `0`, membership becomes `0xffff` and filter is `u & 0xffff`.
    - If caller passed `makeCollisionGroups(membership, filter)`, upper 16 bits are preserved with `>>> 0`.
  - In `castRay(origin, dir, maxToi, filterGroups, excludeCollider, solid = true)` and `castRayAndGetNormal(...)`:
    - Mutate `this.scratchRay.origin.x/y/z` and `this.scratchRay.dir.x/y/z` in-place (zero allocation!). Also normalize `scratchRay.dir` in-place if non-unit (guard `lenSq > 1e-12`).
    - Call `this._world.castRay(this.scratchRay, maxToi, solid, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, normalizeRayFilterGroups(filterGroups), excludeCollider)` (and `castRayAndGetNormal` identically).
    - Passing `excludeCollider` as Rapier's native 6th arg `filterExcludeCollider` executes exclusion inside WASM without allocating a JS predicate closure on every raycast. (If an optional custom predicate is ever needed later, it can be added as an optional 7th param without breaking `IPhysicsWorld`).

### 2.4 `src/core/Engine.ts`
- **Contract:** `IEngine` (`src/core/types.ts:328–345`), `SharedWorldMaterials` (`lines 302–312`).
- **Renderer, Camera & Shadow Rig (`three@^0.187.0`):**
  - Create `WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })` (reuse `#mtown-canvas` inside `#app` if present, or create and append to `#app`, setting `canvas.dataset.webglReady = 'true'`).
  - `renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));`
  - `renderer.setSize(window.innerWidth, window.innerHeight);`
  - `renderer.outputColorSpace = THREE.SRGBColorSpace;`
  - `renderer.toneMapping = THREE.ACESFilmicToneMapping;`
  - `renderer.toneMappingExposure = 1.0;`
  - **CRITICAL:** `renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;` (NOT `PCFSoftShadowMap`, which logs a removal warning in r187!).
  - `PerspectiveCamera(60, width / height, 0.3, 1200)` + `ResizeObserver` / `window` `resize` listener.
  - **Tight Directional Shadow Frustum:**
    - `sunLight = new THREE.DirectionalLight(0xfff5e4, 2.2)`:
      - `sunLight.castShadow = true;`
      - `sunLight.shadow.mapSize.set(1024, 1024);` (fast in SwiftShader headless WebGL while giving ~0.15m texel resolution over `150m × 150m`).
      - `const cam = sunLight.shadow.camera; cam.left = -75; cam.right = 75; cam.top = 75; cam.bottom = -75; cam.near = 1; cam.far = 320; cam.updateProjectionMatrix();`
      - `sunLight.shadow.bias = -0.0005; sunLight.shadow.normalBias = 0.03; sunLight.shadow.radius = 2;`
      - Add BOTH `scene.add(sunLight)` and `scene.add(sunLight.target)`.
    - Provide `setShadowFocus(x: number, y: number, z: number)` (defaulting to camera target / `camera.position` each frame if not explicitly set), snapping `(x, z)` to shadow texel size (`150 / 1024`) to prevent shadow shimmer, then setting `sunLight.target.position.set(sx, 0, sz)` + `sunLight.position.set(sx, 0, sz).addScaledVector(this._sunDir, 150)` + `sunLight.target.updateMatrixWorld()`.
  - `hemiLight = new THREE.HemisphereLight(0x87ceeb, 0x475569, 0.75)` + `scene.fog = new THREE.FogExp2(0x9bc4e2, 0.00075)` + `scene.background = new THREE.Color(0x87ceeb)`.
- **`SharedWorldMaterials` (exact 9 keys from `types.ts:302–312`):**
  1. `roadAsphalt`: `MeshStandardMaterial({ color: 0x2b2d33, roughness: 0.9, metalness: 0.05 })`
  2. `sidewalkConcrete`: `MeshStandardMaterial({ color: 0xb8b5ad, roughness: 0.88, metalness: 0.02 })`
  3. `artDecoFacade`: `MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82, metalness: 0.05 })`
  4. `buildingWindows`: `MeshStandardMaterial({ color: 0x1e293b, emissive: 0xffd28a, emissiveIntensity: 0.0, roughness: 0.25, metalness: 0.5 })`
  5. `parkGround`: `MeshStandardMaterial({ color: 0x4b7f47, roughness: 0.95, metalness: 0.0 })`
  6. `streetLightBulb`: `MeshStandardMaterial({ color: 0xffb347, emissive: 0xff8c1a, emissiveIntensity: 0.05, roughness: 0.2, metalness: 0.1 })`
  7. `stadiumFloodlight`: `MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0xf8fafc, emissiveIntensity: 0.1, roughness: 0.2, metalness: 0.1 })`
  8. `vehicleHeadlight`: `MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xfff3b0, emissiveIntensity: 0.05, roughness: 0.2, metalness: 0.1 })`
  9. `vehicleHeadlightBeam`: `MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })`
- **Queen's Necklace Time-of-Day Cycle (Gradual + Instant `T` Snap):**
  - Progress `cycleProgress ∈ [0, 1)` mapped to anchors: `DAY = 0.0`, `SUNSET = 1/3`, `NIGHT = 2/3` (wrapping to `1.0 === DAY`).
  - Gradual progression: e.g. `cycleSpeed = 1 / 240` per second (`~4 min` full cycle), smoothly interpolating keyframe colors, sun direction, light intensities, fog density, and material emissives.
  - **Instant `T`-key toggle (`input.wasKeyPressed('KeyT')` in `update()`):** calls `cycleTimeOfDay()` → `setTimeOfDay(nextMode, true)`.
  - **`setTimeOfDay(mode, immediate = true)`:** when `immediate === true`, snaps `cycleProgress` directly to `DAY=0`, `SUNSET=1/3`, or `NIGHT=2/3` and **synchronously writes** all light, background, fog, and `SharedWorldMaterials` emissives immediately (no multi-frame lerp lag!). Emits `TIME_OF_DAY_CHANGED` (`{ mode, progress, isNight: mode === 'NIGHT' }`).
  - Verified preset telemetry targets (`DAY < SUNSET < NIGHT`):
    - `DAY`: `streetlightEmissive = 0.05`, `windowEmissive = 0.0`, `floodlightEmissive = 0.1`, `headlightEmissive = 0.05`, `beamOpacity = 0.0`, `sunColor = 0xfff5e4`, `sunIntensity = 2.2`, `sky = 0x87ceeb`, `fogColor = 0xa8d0e6`, `fogDensity = 0.00055`.
    - `SUNSET`: `streetlightEmissive = 1.6`, `windowEmissive = 0.65`, `floodlightEmissive = 1.2`, `headlightEmissive = 1.2`, `beamOpacity = 0.14`, `sunColor = 0xff8c42`, `sunIntensity = 1.65`, `sky = 0xd96b43`, `fogColor = 0xc96b4b`, `fogDensity = 0.00095`, low sun elevation over the Arabian Sea (`-X`).
    - `NIGHT`: `streetlightEmissive = 3.8`, `windowEmissive = 1.5`, `floodlightEmissive = 3.0`, `headlightEmissive = 2.5`, `beamOpacity = 0.30`, `sunColor = 0x5c7cfa` (moonlight), `sunIntensity = 0.45`, `sky = 0x090f24`, `fogColor = 0x0b1229`, `fogDensity = 0.00125`.
- **Fixed 60Hz Loop & Zero-Allocation `update()`:**
  - `start()` runs `requestAnimationFrame` loop:
    - `frameDt = Math.min((now - lastTime) * 0.001, 0.1)`
    - `accumulator += frameDt`
    - `input.setPhase('fixed')` → while `accumulator >= FIXED_DT && substeps < 6`: run `sys.fixedUpdate?.(FIXED_DT)`, `physics.step(FIXED_DT)`, `input.endFixedStep()`, `accumulator -= FIXED_DT`, `substeps++`. If `substeps === 6 && accumulator >= FIXED_DT`, clamp `accumulator = 0`.
    - `input.setPhase('render')` → `alpha = accumulator / FIXED_DT` → check `KeyT`, advance `cycleProgress`, update lighting/shadow frustum, run `sys.update?.(frameDt, alpha)` → `renderer.render(scene, camera)` → capture `drawCalls = renderer.info.render.calls` and `triangles = renderer.info.render.triangles` → `frameCount++`, update smoothed FPS → `input.endFrame()`.
  - All scratch `Vector3`, `Color`, `RenderStats`, `LightingTelemetry`, and event payloads are pre-allocated on `Engine` instance.

### 2.5 `src/core/AssetLoader.ts`
- **Contract:** `IAssetLoader` (`src/core/types.ts:373–381`).
- **Manifest-Gated + GLB Magic Header Check (`preloadAll()`):**
  1. Fetch `/models/manifest.json` (`ModelsManifestData: { models: string[] }`) inside `try/catch`, and also union any filenames in `AVAILABLE_MODELS` from `virtual:model-manifest` (so either manifest mechanism works with zero speculative 404 fetches when empty!).
  2. For each declared `.glb` entry (e.g. `taxi.glb`, `bus.glb`, `rickshaw.glb`, `police.glb`, `sedan.glb`, `human.glb`):
     - `const res = await fetch(url);`
     - Check `res.ok` and `!(res.headers.get('content-type') ?? '').includes('text/html')` (prevents Vite SPA `index.html` fallback from entering parser).
     - `const buffer = await res.arrayBuffer();`
     - Verify `buffer.byteLength >= 12 && new DataView(buffer).getUint32(0, true) === 0x46546C67` (`'glTF'` little-endian magic header).
     - Parse via `const gltf = await this.gltfLoader.parseAsync(buffer, '/models/');` inside `try/catch`.
     - Cache parsed `GLTF` by key (`'taxi'`, `'bus'`, etc.) and record in `loadedGlb`.
     - On any failure, fall back cleanly to procedural generation without throwing or logging `console.error`.
- **Material Tint Overrides & `THREE.AnimationMixer` for `.glb` Models:**
  - Vehicles: clone `gltf.scene` (`clone(true)`), apply `tint` (`primaryColor`, `secondaryColor`, `accentColor`) by material/mesh name heuristics (`roof`/`top` → `secondaryColor`, `trim`/`stripe`/`accent` → `accentColor`, `body`/`chassis`/default → `primaryColor`), cloning material instances when tinted. Extract wheel nodes named `wheel_*` (or matching `/wheel/i`), falling back to procedural wheels if a `.glb` lacks separated wheels.
  - Characters (`createCharacter(tintColor?)`):
    - When `human.glb` is cached: clone via `SkeletonUtils.clone(gltf.scene)` (preserves `SkinnedMesh` bone bindings!), optionally tint body material, construct `const mixer = new THREE.AnimationMixer(group);`, populate `clips[clip.name] = mixer.clipAction(clip)` (and lowercase alias `clips[clip.name.toLowerCase()]`), return `{ group, mixer, clips, isProceduralFallback: false }`.
    - When absent: build low-poly procedural humanoid `THREE.Group` (~1.75m tall, origin at feet `y = 0`, torso + head + 2 arms + 2 legs, `castShadow = true`), return `{ group, mixer: null, clips: {}, isProceduralFallback: true }`.
- **Procedural Vehicle `THREE.Group` Fallback (`createVehicle(archetype, tint?)`):**
  - **CRITICAL Wheel Geometry Rule:** Construct each wheel using `CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 12)` and call **`wheelGeom.rotateZ(Math.PI / 2)` directly on the `BufferGeometry`** at construction!
    - Why: `wheel` is returned as a separated `THREE.Mesh` (`wheel_0..N`) inside `wheels: THREE.Object3D[]` with identity quaternion `(0, 0, 0, 1)` and local `+X` as the axle. When M4 `VehicleController` sets `wheel.quaternion` to `steer * spin` every `fixedUpdate`, the cylinder spins around `+X` without `rotation.z = Math.PI / 2` ever being overwritten!
  - **Exact Wheel Counts & Local Frame (`-Z` forward, `+X` right, `+Y` up):**
    - `rickshaw`: **`wheels.length === 3`** (`wheel_0` front center `[0, r, -0.95]`, `wheel_1` rear left `[-0.58, r, +0.85]`, `wheel_2` rear right `[+0.58, r, +0.85]`).
    - `taxi`, `bus`, `sedan`, `police`: **`wheels.length === 4`** (`FL`, `FR`, `RL`, `RR`).
  - **Archetype Dimensions & Default Mumbai Tints:**
    - `taxi` (Kaali-Peeli): ~`1.75 × 1.50 × 4.0m`, `primaryColor: 0x18181b` (black body), `secondaryColor: 0xfacc15` (yellow roof).
    - `bus` (BEST Double-Decker): ~`2.45 × 4.10 × 9.2m`, `primaryColor: 0xd32f2f` (`#D32F2F` BEST red), `secondaryColor: 0xf5f5f4` (cream stripe).
    - `rickshaw` (Auto-Rickshaw): ~`1.35 × 1.72 × 2.65m`, `primaryColor: 0x1a1a1a` (black canopy/lower), `secondaryColor: 0xeab308` (yellow hood/band), `accentColor: 0x16a34a` (green side panels).
    - `police` (Mumbai Police Jeep): ~`1.85 × 1.85 × 4.4m`, `primaryColor: 0x1e3a8a` (navy), `secondaryColor: 0xf8fafc` (white), plus red (`0xef4444`) & blue (`0x3b82f6`) roof lightbar blocks.
    - `sedan` (Civilian Sedan): ~`1.80 × 1.45 × 4.3m`, `primaryColor: 0x64748b` (configurable tint via `tint.primaryColor`), `secondaryColor: 0x1e293b` (dark glass).
  - **Single Merged `bodyMesh` (`BufferGeometryUtils.mergeGeometries`):**
    - Build body sub-boxes (`BoxGeometry`), bake linear RGB vertex colors (`new THREE.Color(hex)` into `'color'` `Float32BufferAttribute`) onto each box so all parts have identical attributes (`position`, `normal`, `uv`, `color`) and indices, then call `mergeGeometries(parts, false)` (`castShadow = true`, `receiveShadow = true`) and dispose temporary box geometries. Guard against `null` return.
    - Keep `headlightMeshes` (`2` meshes for 4-wheelers, `1` or `2` for rickshaw) separated and using the shared `materials.vehicleHeadlight` passed into `AssetLoader` constructor so they glow automatically during `SUNSET`/`NIGHT`.
  - Track fallback archetype keys in a deduplicated `Set<string>` for `getAssetStatus()`.

---

## 3. Caveats
- **Three.js r187 `PCFSoftShadowMap` removal:** Prompt mentioned `PCFSoftShadowMap`; verified in `node_modules/three/build/three.module.js:8944–8946` that Three.js r187 removed `PCFSoftShadowMap` and logs `warn('WebGLShadowMap: PCFSoftShadowMap has been removed. Using PCFShadowMap instead.')`. Implementer MUST use `THREE.PCFShadowMap` to avoid console warnings in Playwright.
- **No `run_command` execution in this investigation:** All findings are based on direct inspection of `node_modules/`, `src/`, `tsconfig.json`, `vite.config.ts`, and `tests/e2e/smoke.spec.ts`. Final compilation and runtime verification must be run after M2 implementation.
- **Bootstrap compatibility (`src/main.ts`):** Existing `tests/e2e/smoke.spec.ts` asserts `#app canvas` has `dataset.webglReady === 'true'`, `window.__MTOWN_DEBUG__` exists, and `getState().timeOfDay === 'DAY'`. M2's `main.ts` update must preserve these guarantees (and avoid leaving a duplicate canvas inside `#app`).

---

## 4. Conclusion
Milestone M2 (`src/core/{EventBus,InputManager,PhysicsWorld,Engine,AssetLoader}.ts` and `src/main.ts`) has full, unambiguous type contracts in `src/core/types.ts` and verified library APIs in `node_modules/`. Implementing the five modules per Section 2 resolves all identified hazards (r187 `PCFShadowMap` deprecation warning, Rapier 16-bit vs 32-bit `filterGroups` raycast mismatch, multi-substep vs zero-substep `InputManager` edge buffering, zero-alloc `EventBus`/`Engine` loops, manifest + `0x46546C67` GLB gating, and `rotateZ(Math.PI / 2)` wheel geometry baking) and establishes a clean foundation for M3–M6.

---

## 5. Verification Method
After implementing M2 (`src/core/{EventBus,InputManager,PhysicsWorld,Engine,AssetLoader}.ts` and `src/main.ts`):
1. **Static Typecheck & Production Build:**
   - Run `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit`) — must pass with 0 errors under `"strict": true` and `"verbatimModuleSyntax": true`.
   - Run `npm run build` (`vite build`) — must bundle cleanly with Rapier WASM inlined and 0 errors.
2. **Existing E2E Smoke & Runtime Checks:**
   - Run `npm test` (`playwright test`) — `tests/e2e/smoke.spec.ts` must pass with 0 console errors, 0 `pageerror`s, 0 HTTP `>= 400` responses, 0 external requests, `#app canvas` WebGL2 ready, and `window.__MTOWN_DEBUG__` valid.
3. **M2 Functional Spot-Checks (via Playwright / `window.__MTOWN_DEBUG__`):**
   - Press `KeyT` twice and verify `getState().timeOfDay` transitions `DAY -> SUNSET -> NIGHT` immediately on the toggle tick with `lighting.streetlightEmissive` and `lighting.windowEmissive` strictly increasing.
   - Verify `getState().assets.proceduralFallbacks` records expected fallback keys when `public/models/manifest.json` is `{"models": []}` with zero `/models/*.glb` 404s.
   - Inspect `createVehicle('rickshaw').wheels.length === 3` and `['taxi', 'bus', 'sedan', 'police']` each have `wheels.length === 4` with non-zero bounding boxes and wheel axle along local `+X`.
4. **Invalidation Conditions:** Any use of `THREE.PCFSoftShadowMap` (triggers r187 warning), per-frame `new THREE.Vector3()`/`new THREE.Color()` in `Engine.update()`, un-normalized 16-bit `filterGroups` in `PhysicsWorld.castRay`, or speculative `fetch('/models/*.glb')` bypassing `manifest.json` invalidates this blueprint.
