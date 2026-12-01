# M1 (`scaffold_and_map`) Adversarial Handoff Report — Challenger 2

**Verdict**: `REQUEST_CHANGES`
**Overall Risk Assessment**: MEDIUM (M1 builds and passes smoke tests as a static scaffold, but contains downstream M2–M6 contract gaps, a browser/Node `tsconfig.json` timer-type trap, and a `smoke.spec.ts` WebGL2 false-positive vector that should be fixed before M2–M6 and parallel E2E tracks lock onto M1 contracts.)

---

## 1. Observation

### 1.1 Scaffold & Build Configuration (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `playwright.config.ts`)
- `/Users/parth/code/mtown/package.json:10-24`:
  - `"build-map": "node --experimental-strip-types scripts/build-osm-chunks.ts"`
  - `"dependencies"`: `"@dimforge/rapier3d-compat": "^0.21.0"`, `"three": "^0.187.0"`
  - `"devDependencies"`: `"@playwright/test": "^1.65.1"`, `"@types/node": "^24.0.0"`, `"@types/three": "^0.187.0"`, `"typescript": "^7.0.2"`, `"vite": "^8.4.0"`
- `/Users/parth/code/mtown/tsconfig.json:11-22`:
  - `"verbatimModuleSyntax": true`, `"erasableSyntaxOnly": true`, `"noEmit": true`, `"strict": true`, `"skipLibCheck": true`
  - `"types": ["vite/client", "node"]`
  - `"include": ["src", "scripts", "tests", "vite.config.ts", "playwright.config.ts"]`
- `/Users/parth/code/mtown/node_modules/@types/node/timers.d.ts:197-236`:
  - Declares global `setInterval(...): NodeJS.Timeout` and `setTimeout(...): NodeJS.Timeout`.
- `/Users/parth/code/mtown/node_modules/@types/three/package.json:43` and `/Users/parth/code/mtown/node_modules/@types/three/node_modules/@dimforge/rapier3d-compat/package.json:7`:
  - `@types/three@0.187.0` bundles a nested `@dimforge/rapier3d-compat@0.12.0`, while root `node_modules/@dimforge/rapier3d-compat/package.json:7` is `0.21.0`.
- `/Users/parth/code/mtown/vite.config.ts:8-35`:
  - Defines `modelManifestPlugin()` serving `virtual:model-manifest` (`export const AVAILABLE_MODELS = ...`) by scanning `public/models` for `.glb` files.
  - Meanwhile `/Users/parth/code/mtown/public/models/manifest.json:1-4` contains `{ "models": [] }`, and `/Users/parth/code/mtown/PROJECT.md:134` states `AssetLoader.preloadAll()` reads `public/models/manifest.json`.
- `/Users/parth/code/mtown/index.html:1-59` & `/Users/parth/code/mtown/dist/index.html:1-16`:
  - Zero external fonts, stylesheets, or CDN `<script>` tags (`<link rel="icon" href="data:," />`, system font stack).

### 1.2 Shared Contracts (`src/core/types.ts`) vs `PROJECT.md` & `ORIGINAL_REQUEST.md`
- `IPhysicsWorld` (`/Users/parth/code/mtown/src/core/types.ts:278-291`):
  - Exposes `castRay(origin, dir, maxToi, filterGroups, excludeCollider?): RAPIER.RayColliderHit | null`.
  - Per `/Users/parth/code/mtown/node_modules/@dimforge/rapier3d-compat/dist/geometry/ray.d.ts:95-108`, `RayColliderHit` has only `collider: Collider` and `timeOfImpact: number` (no `normal`, unlike `RayColliderIntersection` returned by `World.castRayAndGetNormal`).
- `IVehicleController` (`/Users/parth/code/mtown/src/core/types.ts:436-461`):
  - Exposes `isPlayerControlled`, `hp`, `isExploded`, `isBraking`, `hornCount`, `splashResetCount`, `getPosition`, `getQuaternion`, `getSpeedMs`, `getSpeedKmh`, `getHalfExtents`, `getWheelWorldPositions`, `resetToRoad`, `applyDamage`, `getSnapshot`.
  - Does **not** declare any driving input method (e.g., `setControls` / `setDriverInput`), `setPlayerControlled(controlled: boolean)`, `getCollider()`, or wheel rotation/steering transforms (`getWheelWorldTransforms()`).
  - Yet `IPlayerController.getCurrentVehicle()` (`types.ts:491`) and `ITrafficManager.findNearestHijackableVehicle()` (`types.ts:471`) return `IVehicleController`.
- `ICrowdManager` (`/Users/parth/code/mtown/src/core/types.ts:504-514`):
  - Exposes `init`, `getActiveCount`, `getNearestPedestrianPos`, `applyExplosionImpact(origin, radius, impulseStrength)`, `getDebugState`.
  - Has no method for hitscan bullet or vehicle collider impact on a specific pedestrian (`RAPIER.Collider` -> `pedId` lookup), even though `CollisionGroup.PEDESTRIAN = 1 << 5` (`types.ts:62`) and `EngineEventMap.PEDESTRIAN_STRUCK` (`types.ts:243`) require `pedId: number`.
- `IPlayerController` (`types.ts:487-488`) vs `IWeaponSystem` (`types.ts:540-541`):
  - Both declare weapon slot state (`IPlayerController.weaponSlot: WeaponSlot` & `isAiming: boolean`, alongside `IWeaponSystem.getActiveSlot()` / `setActiveSlot()`).
- `MTownDebugState.world` (`/Users/parth/code/mtown/src/core/types.ts:594-601`):
  - Contains `activeChunks`, `hasOcean`, `hasSeawall`, `streetlightInstances`, `roadNodeCount`, `roadEdgeCount`.
  - Contains no building/landmark mesh count (compare `/Users/parth/code/mtown/ORIGINAL_REQUEST.md:37`: "Automated test confirms active streamed chunks > 0, ocean/seawall/building meshes and instanced promenade streetlights are mounted in the scene").
- `RoadGraphData.origin` (`types.ts:113-118` vs `PROJECT.md:124`):
  - `types.ts` and `public/map-chunks/road_graph.json:1` include `earthRadiusM: 6378137`; `PROJECT.md:124` lists `{ lat0, lon0 }` (informational doc drift only).

### 1.3 Playwright Smoke Test & Preview Config (`tests/e2e/smoke.spec.ts`, `playwright.config.ts`, `src/main.ts`)
- `/Users/parth/code/mtown/src/main.ts:85-99`:
  - Creates `<canvas id="mtown-canvas">` inside `#app`, calls `canvas.getContext('webgl2')`, and clears the color buffer.
- `/Users/parth/code/mtown/tests/e2e/smoke.spec.ts:38-56`:
  - Lines 40-42:
    ```ts
    const canvas = document.querySelector('#app canvas') as HTMLCanvasElement | null;
    const gl = canvas ? canvas.getContext('webgl2') : null;
    const renderer = gl ? gl.getParameter(gl.RENDERER) : null;
    ```
- `/Users/parth/code/mtown/tests/e2e/smoke.spec.ts:58-97`:
  - Fetches `/map-chunks/manifest.json`, `/map-chunks/road_graph.json`, `/map-chunks/seawall.json`, `/models/manifest.json`.
  - Does **not** fetch `/map-chunks/pedestrian_paths.json` or any `chunk_<cx>_<cz>.json` file (e.g., `/map-chunks/${manifest.chunks[0].file}`).
- `/Users/parth/code/mtown/tests/e2e/smoke.spec.ts:25-34`:
  - Flags any request whose URL does not start with `http://127.0.0.1:4173`, `data:`, or `blob:`.
- `/Users/parth/code/mtown/playwright.config.ts:51-56`:
  - `reuseExistingServer: !process.env.CI` on `http://127.0.0.1:4173`.

---

## 2. Logic Chain

1. **Challenge 1 (`tsconfig.json` global Node types trap — Medium-High)**:
   - Observation 1.1 shows `tsconfig.json` applies `"types": ["vite/client", "node"]` to `src/` as well as `scripts/` and `tests/`.
   - Because `@types/node/timers.d.ts:197-236` declares global `setTimeout`/`setInterval` returning `NodeJS.Timeout`, any browser module in M2–M6 storing a timer ID typed as `number` (`const id: number = setTimeout(...)`) will fail `npx tsc --noEmit`. It also allows Node globals (`process`, `Buffer`) to pass `tsc` in `src/` and fail only at browser runtime.
   - Similarly, `"erasableSyntaxOnly": true` (`tsconfig.json:12`) is applied across `src/` and `tests/`, forbidding TypeScript parameter properties (`constructor(private engine: IEngine)`) and `enum`s in all M2–M6 modules (though required for `scripts/` under `node --experimental-strip-types`).
2. **Challenge 2 (`src/core/types.ts` M2–M6 & E2E readiness gaps — Medium)**:
   - Observation 1.2 shows `IVehicleController` is the return type used across `IPlayerController` and `ITrafficManager`, yet lacks `setControls(...)` (needed by M5 `PlayerController` when `IN_VEHICLE`), `setPlayerControlled(...)`, `getChassisCollider()` (needed for M6 raycast self-exclusion when firing from a vehicle), and wheel quaternion/steer/spin transforms (needed by M4 `VehicleInstancer` and AC5 wheel transform sync).
   - `ICrowdManager` lacks a collider-based bullet/vehicle impact method, preventing M6 `WeaponSystem` from applying hitscan hits to pedestrians via the `ICrowdManager` contract.
   - `IPhysicsWorld.castRay` returns `RayColliderHit` without surface normals, forcing M6 `WeaponSystem` (impact VFX normals) or M5 `CameraRig` to bypass `IPhysicsWorld` and call `physics.world.castRayAndGetNormal` directly.
   - `MTownDebugState.world` lacks a building mesh/count field, leaving the parallel opaque-box E2E track without a direct debug-hook assertion for AC4 ("building meshes ... are mounted in the scene").
3. **Challenge 3 (`tests/e2e/smoke.spec.ts` false-positive & coverage gaps — Medium)**:
   - Observation 1.3 shows `smoke.spec.ts:41` calls `canvas.getContext('webgl2')` directly inside `page.evaluate()`. In WebGL, calling `getContext('webgl2')` on an uninitialized `<canvas>` **creates** a new `WebGL2RenderingContext`. Therefore, if `main.ts` (or M2 `Engine.ts`) created `<canvas>` and silently failed or omitted WebGL2 initialization without throwing, `smoke.spec.ts` would still report `hasWebGL2: true` and `renderer: "ANGLE (...SwiftShader...)"`.
   - Furthermore, `smoke.spec.ts:58-97` omits verifying HTTP 200 + valid JSON for `/map-chunks/pedestrian_paths.json` and at least one `/map-chunks/chunk_<cx>_<cz>.json` file, leaving Vite's serving of those M1 artifacts untested end-to-end.
   - Finally, `vite.config.ts` (`virtual:model-manifest`) and `public/models/manifest.json` represent two independent model manifest mechanisms; M2 `AssetLoader` should rely consistently on `public/models/manifest.json` per `PROJECT.md:134` (or keep both in sync) so `.glb` drop-in testing cannot diverge.

---

## 3. Caveats

- **Static / Inspection Mode Only**: Per dispatch constraint (`NEVER call run_command`), I did not execute commands directly. Build/typecheck/test runtime status relies on the parent session's verified `EXIT=0` runs at `2026-11-28T17:59:39Z` and direct inspection of generated `dist/` and `public/map-chunks/` artifacts.
- **M1 Scope vs Downstream Ergonomics**: All M1 build targets (`build-osm-chunks.ts`, `manifest.json`, `road_graph.json`, `seawall.json`, `pedestrian_paths.json`, `dist/`) pass current M1 checks; the `REQUEST_CHANGES` verdict is driven by preventing contract churn across parallel M2–M6 and E2E workstreams and eliminating the `smoke.spec.ts` WebGL2 false-positive.

---

## 4. Conclusion

Recommend **`REQUEST_CHANGES`** on M1 before unlocking parallel M2–M6 and E2E workstreams. Required/recommended changes:

1. **Split Node vs Browser TypeScript scopes (or document/fix `tsconfig.json`)**:
   - Move `"node"` types out of the browser `src/` compilation scope (e.g., `tsconfig.json` for `src/` with `"types": ["vite/client"]` + a `tsconfig.node.json` for `scripts/`, `vite.config.ts`, `playwright.config.ts`, or remove `"node"` from root and use `/// <reference types="node" />` / project references) so `setTimeout` / `setInterval` in `src/` resolve to DOM `number` and Node globals cannot leak into browser code.
   - Explicitly flag `"erasableSyntaxOnly": true` to M2–M6 (no constructor parameter properties `constructor(private x: T)`).
2. **Complete M4–M6 & E2E contracts in `src/core/types.ts`**:
   - Add `setControls(throttle: number, brake: number, steer: number, handbrake?: boolean): void`, `setPlayerControlled(controlled: boolean): void`, and `getChassisCollider?(): RAPIER.Collider` (or wheel transform snapshot) to `IVehicleController`.
   - Add `applyBulletImpact(collider: RAPIER.Collider, impulse: THREE.Vector3, hitPoint: THREE.Vector3, byPlayer?: boolean): boolean` (or `pedId` resolver) to `ICrowdManager`.
   - Add `castRayAndGetNormal(...)` (or `solid?: boolean` parameter) to `IPhysicsWorld`.
   - Add `buildingMeshes: number` (or `mountedBuildings: number`) to `MTownDebugState.world` so AC4 opaque-box E2E tests can assert building meshes are mounted.
   - Clarify single source of truth between `IPlayerController.weaponSlot` and `IWeaponSystem.getActiveSlot()`.
3. **Eliminate false-positive & missing artifact checks in `tests/e2e/smoke.spec.ts`**:
   - Avoid letting `smoke.spec.ts` create the WebGL2 context itself (e.g., expose WebGL2 readiness/renderer info from the app or verify `main.ts` rendered non-empty WebGL state via `gl.getError()` / `readPixels` clear color check after verifying `main.ts` initialized it).
   - Fetch and validate `/map-chunks/pedestrian_paths.json` and at least one chunk JSON (`/map-chunks/${manifest.chunks[0].file}`) in `smoke.spec.ts`.
   - Consider `reuseExistingServer: false` (or an isolated port/CI check) in `playwright.config.ts` if stale local preview servers could mask fresh builds.

---

## 5. Verification Method

After applying the changes above, independently verify with:
1. `npx tsc --noEmit` — Confirm browser `src/` compiles cleanly without `@types/node` timer pollution (testable by verifying `const t: number = setTimeout(() => {}, 0)` in `src/` typechecks if `tsconfig` is split) and `scripts/build-osm-chunks.ts` still typechecks under Node types.
2. `npm run build-map && npm run build && npm test` — Confirm all map artifacts build, Vite bundles cleanly, and `tests/e2e/smoke.spec.ts` passes with `pedestrian_paths.json` + sample `chunk_*.json` assertions and non-self-created WebGL2 verification.
3. **Files to inspect**: `/Users/parth/code/mtown/tsconfig.json`, `/Users/parth/code/mtown/src/core/types.ts`, `/Users/parth/code/mtown/tests/e2e/smoke.spec.ts`, `/Users/parth/code/mtown/playwright.config.ts`.
4. **Invalidation conditions**: Any M2–M6 worker changing `IVehicleController` / `ICrowdManager` / `MTownDebugState` signatures without updating `src/core/types.ts` or E2E tests.
