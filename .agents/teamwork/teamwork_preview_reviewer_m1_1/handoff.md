# M1 Reviewer 1 Handoff — `scaffold_and_map` (Scaffold, Config & Type Contracts)

**Verdict**: **APPROVE**

---

## 1. Observation

Direct file inspections (`view_file`, `grep_search`, `list_dir`, `find_by_name`) were performed on all 10 files in scope, supporting directories, and `PROJECT.md` / `ORIGINAL_REQUEST.md` contracts (`run_command` was not invoked per dispatch constraint; parent-verified command results were provided in dispatch).

1. **Build & TypeScript Config (`/Users/parth/code/mtown/package.json`, `/Users/parth/code/mtown/tsconfig.json`, `/Users/parth/code/mtown/vite.config.ts`, `/Users/parth/code/mtown/src/vite-env.d.ts`):**
   - `package.json:1-26`: `"type": "module"`, scripts `dev`, `build` (`vite build`), `preview` (`vite preview`), `build-map` (`node --experimental-strip-types scripts/build-osm-chunks.ts`), `typecheck` (`tsc --noEmit`), `test` (`playwright test`); dependencies `@dimforge/rapier3d-compat` (`^0.21.0`), `three` (`^0.187.0`); devDependencies `@playwright/test`, `@types/node`, `@types/three`, `typescript`, `vite`.
   - `tsconfig.json:1-23`: `"strict": true` (line 14), `"noUnusedLocals": true` (line 15), `"noUnusedParameters": true` (line 16), `"noFallthroughCasesInSwitch": true` (line 17), `"verbatimModuleSyntax": true` (line 11), `"erasableSyntaxOnly": true` (line 12), `"target": "ES2022"` (line 3), `"include": ["src", "scripts", "tests", "vite.config.ts", "playwright.config.ts"]` (line 21).
   - `vite.config.ts:1-52`: defines `modelManifestPlugin()` serving `virtual:model-manifest` from local `public/models` `.glb` files (lines 8-35), `assetsInclude: ['**/*.glb']` (line 39), `optimizeDeps: { include: ['@dimforge/rapier3d-compat'] }` (lines 40-42), `build: { target: 'es2022' }` (lines 43-45), `preview: { host: '127.0.0.1', port: 4173, strictPort: true }` (lines 46-50).
   - `src/vite-env.d.ts:1-11`: declares `vite/client`, `virtual:model-manifest` (`AVAILABLE_MODELS: readonly string[]`), and `*.glb`.

2. **Zero External URLs / CDNs / Fonts (`index.html`, `vite.config.ts`, `src/**`, `tests/**`, `package.json`, `playwright.config.ts`):**
   - `index.html:1-59`: uses `<link rel="icon" href="data:," />` (line 7), `font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;` (line 24), `#app` and `#hud-root` containers (lines 54-55), and `<script type="module" src="/src/main.ts"></script>` (line 56).
   - `grep_search` for `https?://|fonts\.|cdn|unpkg|jsdelivr|googleapis|gstatic`:
     - `src/**`: 0 matches
     - `index.html`: 0 matches
     - `vite.config.ts`: 0 matches
     - `package.json`: 0 matches
     - `tests/**`: 1 match (`tests/e2e/smoke.spec.ts:28` -> `!url.startsWith('http://127.0.0.1:4173')`)
     - `playwright.config.ts`: 2 matches (`baseURL: 'http://127.0.0.1:4173'` at line 31, `url: 'http://127.0.0.1:4173'` at line 53)
   - `public/models/manifest.json:1-4`: `{"models": []}` (`public/models` contains only `manifest.json`).

3. **Core Types Contract (`/Users/parth/code/mtown/src/core/types.ts`):**
   - Lines 1-2: `import type * as THREE from 'three';` and `import type RAPIER from '@dimforge/rapier3d-compat';`. Zero imports from `src/` or relative modules.
   - Lines 8-19: `LAT0 = 18.9400`, `LON0 = 72.8230`, `EARTH_RADIUS_M = 6378137`, `CHUNK_SIZE = 250`, `FIXED_DT = 1 / 60`, `SEA_LEVEL_Y = -1.5`, `SPLASH_RESET_THRESHOLD_Y = -1.2`, `SEAWALL_HEIGHT_M = 1.1`.
   - Lines 29-50: `projectLatLon`, `unprojectXZ`, `worldToChunk`, `chunkKey` consistent with `+X` East, `-Z` North, `+Z` South.
   - Lines 56-73: `CollisionGroup` (`WORLD_GROUND: 1 << 0`, `WORLD_BUILDING: 1 << 1`, `WORLD_SEAWALL: 1 << 2`, `VEHICLE_CHASSIS: 1 << 3`, `PLAYER_BODY: 1 << 4`, `PEDESTRIAN: 1 << 5`, `PROJECTILE: 1 << 6`), `WHEEL_RAYCAST_FILTER = WORLD_GROUND | WORLD_SEAWALL | WORLD_BUILDING`, and `makeCollisionGroups` using `>>> 0`.
   - Lines 221-658: Defines `Updatable`, `EngineEventMap`, `IEventBus`, `IInputManager`, `IPhysicsWorld`, `IEngine`, `IAssetLoader`, `IChunkStreamer`, `IOceanAndCoast`, `IPropsInstancer`, `IVehicleController`, `ITrafficManager`, `IPlayerController`, `ICameraRig`, `ICrowdManager`, `IExplosionSystem`, `IWeaponSystem`, `IWantedSystem`, `IHUD`, `MTownDebugState`, `MTownDebugAPI`, and `Window.__MTOWN_DEBUG__`.

4. **Entrypoint & E2E Smoke Verification (`/Users/parth/code/mtown/src/main.ts`, `/Users/parth/code/mtown/playwright.config.ts`, `/Users/parth/code/mtown/tests/e2e/smoke.spec.ts`):**
   - `src/main.ts:1-107`: Imports constants/types from `./core/types`, registers `window.__MTOWN_DEBUG__ = scaffoldDebugApi` with `ready: false` and `timeOfDay: 'DAY'`, creates `<canvas id="mtown-canvas">` inside `#app`, obtains `canvas.getContext('webgl2')`, and clears the color buffer.
   - `playwright.config.ts:20-57`: Configures headless Chromium with SwiftShader/ANGLE WebGL flags (`--use-gl=angle`, `--use-angle=swiftshader`, `--enable-unsafe-swiftshader`, `--enable-webgl`, `--ignore-gpu-blocklist`) and `webServer` running `npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`.
   - `tests/e2e/smoke.spec.ts:1-105`: Attaches `console`, `pageerror`, `response`, and `request` listeners; verifies `window.__MTOWN_DEBUG__`, `#app canvas` WebGL2 context and non-empty `gl.RENDERER`, fetches `/map-chunks/manifest.json`, `/map-chunks/road_graph.json`, `/map-chunks/seawall.json`, `/models/manifest.json` from the live preview server, asserts HTTP 200, `chunkCount > 0`, `chunkSize === 250`, `nodeCount >= 25`, `edgeCount >= 25`, `seawallCount > 200`, `modelsIsArray === true`, and asserts zero console errors, zero page errors, zero `status >= 400` responses, and zero external requests.
   - `public/map-chunks/`: 86 files verified on disk (`manifest.json`, `road_graph.json`, `seawall.json`, `pedestrian_paths.json`, and 82 `chunk_*.json` files); `public/map-chunks/manifest.json:1-25` confirms `origin: { lat0: 18.94, lon0: 72.823, earthRadiusM: 6378137 }`, `chunkSize: 250`, `spawnPoint: { x: 52.13, y: 0, z: -249.21, yaw: 0 }`.

5. **Parent-Verified Command Results (2026-11-28T17:59:39Z):**
   - `npm run build-map` -> EXIT=0 (`82 chunks, 537 road nodes, 1048 road edges, 342 seawall pts, 857 buildings`; `[verify-map] OK: SCC=537/537, turnaround=true, seawallSelfIntersections=0, landmarks=oberoi,air_india,trident,wankhede, wankhedeHoles=1, coastalArea=40408.01, inlandArea=62500`)
   - `npx tsc --noEmit` -> EXIT=0
   - `npm run build` -> EXIT=0 (Vite 8.4.0 built in 253ms)
   - `npm test` -> EXIT=0 (Playwright WebGL2 smoke test: 1 passed in 5.6s)

---

## 2. Logic Chain

1. Observation 1 confirms TypeScript strictness (`"strict": true`, unused checks, `erasableSyntaxOnly`) and Vite `es2022` configuration match `PROJECT.md` and allow `scripts/build-osm-chunks.ts` to execute cleanly under Node `--experimental-strip-types`.
2. Observation 2 confirms zero external network dependencies, CDNs, or remote fonts exist in HTML, Vite config, source, or tests, and `data:,` favicon prevents spurious 404 console errors.
3. Observation 3 confirms `src/core/types.ts` is a zero-`src/`-dependency leaf (`import type` only for `three` and `@dimforge/rapier3d-compat`) containing every locked projection constant, Rapier collision bitmask, subsystem interface, and `MTownDebugState` / `MTownDebugAPI` contract required by M2–M6 and the E2E track.
4. Observation 4 & 5 confirm `src/main.ts` honestly represents M1 scaffold state (`ready: false`) while mounting a real WebGL2 canvas, and `smoke.spec.ts` exercises real browser WebGL2 initialization, runtime network purity, and HTTP-served `public/map-chunks/*` + `public/models/manifest.json` artifacts against the production `vite build` + `vite preview` bundle, passing cleanly.
5. No integrity violations (no hardcoded test outputs, no fake `ready: true`, no mocked WebGL/fetch calls) were found in the reviewed files.

---

## 3. Quality Review Report

### Review Summary

**Verdict**: **APPROVE**

### Findings

#### [Minor] Finding 1 — External request origin check in `smoke.spec.ts` uses prefix match
- **What**: `tests/e2e/smoke.spec.ts:28` checks `!url.startsWith('http://127.0.0.1:4173')` instead of an exact origin check (`new URL(url).origin !== 'http://127.0.0.1:4173'`).
- **Where**: `/Users/parth/code/mtown/tests/e2e/smoke.spec.ts:27-31`
- **Why**: Hypothetically, a URL like `http://127.0.0.1:41730/...` would match the prefix without trailing `/`. Harmless in practice, easy to tighten in M2+/E2E track.
- **Suggestion**: Use `new URL(url).origin !== 'http://127.0.0.1:4173'` (or `startsWith('http://127.0.0.1:4173/')`) when expanding E2E tests.

#### [Minor] Finding 2 — Smoke test does not yet fetch `pedestrian_paths.json` or a sample `chunk_<cx>_<cz>.json` over HTTP
- **What**: `tests/e2e/smoke.spec.ts:59-64` verifies `manifest.json`, `road_graph.json`, `seawall.json`, and `/models/manifest.json`, leaving `pedestrian_paths.json` and individual chunk files un-fetched in the HTTP smoke test.
- **Where**: `/Users/parth/code/mtown/tests/e2e/smoke.spec.ts:58-97`
- **Why**: Static `vite build` copies all of `public/map-chunks/*` together and `build-osm-chunks.ts` verifies emitted files on disk, so risk is low; M3/M5 E2E tests will load chunks and pedestrian paths directly.
- **Suggestion**: Acceptable for M1; ensure M3/M5 E2E tests verify `pedestrian_paths.json` and `chunk_<cx>_<cz>.json` HTTP loading.

### Verified Claims
- `"strict": true` in `tsconfig.json` → verified via `view_file` (`tsconfig.json:14`) → **PASS**
- Zero external URLs/CDNs/fonts in `index.html`, `vite.config.ts`, `src/**`, `tests/**` → verified via `view_file` & `grep_search` → **PASS**
- `src/core/types.ts` pure dependency leaf (zero `src/` imports) → verified via `view_file` (`src/core/types.ts:1-2`) → **PASS**
- Locked constants (`LAT0=18.9400`, `LON0=72.8230`, `EARTH_RADIUS_M=6378137`, `CHUNK_SIZE=250`), collision bitmasks, and `MTownDebugState` / `MTownDebugAPI` → verified via `view_file` (`src/core/types.ts:8-73, 586-658`) → **PASS**
- `playwright.config.ts` & `tests/e2e/smoke.spec.ts` genuinely test WebGL2, 0 console/page errors, 0 HTTP>=400, 0 external requests, real `public/map-chunks/*` → verified via `view_file` & parent-verified `npm test` result → **PASS**

### Coverage Gaps
- `scripts/build-osm-chunks.ts` geometry/graph/clipping logic and `public/map-chunks/*` content integrity — out of M1 Reviewer 1 scope (assigned to M1 Reviewer 2) — recommendation: rely on M1 Reviewer 2 verification.

### Unverified Items
- Direct command re-execution (`npm run build-map`, `npx tsc --noEmit`, `npm run build`, `npm test`) — prohibited by `NEVER call run_command` constraint; accepted from parent-verified results in dispatch.

---

## 4. Adversarial Challenge Report

### Challenge Summary

**Overall risk assessment**: **LOW**

### Challenges

#### [Low] Challenge 1 — `virtual:model-manifest` dev-server hot reload vs runtime `public/models/manifest.json`
- **Assumption challenged**: `vite.config.ts:8-35` computes `AVAILABLE_MODELS` once inside `load()` when `virtual:model-manifest` is resolved.
- **Attack scenario**: If a developer drops a `.glb` file into `public/models/` while `vite dev` is already running, Vite's cached virtual module won't invalidate until restart, whereas runtime `fetch('/models/manifest.json')` reads `public/models/manifest.json` directly (which also requires manual update unless generated).
- **Blast radius**: Low — M2's `AssetLoader` contract (`PROJECT.md:134`) relies on `public/models/manifest.json` + GLB magic-byte guard, and `playwright.config.ts` runs `npm run build && npm run preview` cleanly.
- **Mitigation**: Keep `AssetLoader.preloadAll()` aligned with `public/models/manifest.json` (or both) in M2 and document updating `public/models/manifest.json` when adding `.glb` overrides.

#### [Low] Challenge 2 — `src/main.ts` silently ignores null WebGL2 context
- **Assumption challenged**: `src/main.ts:93-98` guards `if (gl)` without setting an error state or DOM message if WebGL2 initialization fails.
- **Attack scenario**: In a browser/environment without WebGL2, the page renders a blank `#0b1020` background without user-visible error text (though `smoke.spec.ts` catches this via `expect(debugCheck.hasWebGL2).toBe(true)`).
- **Blast radius**: Low — M2 `Engine.ts` will replace the M1 canvas scaffold and initialize `THREE.WebGLRenderer`.
- **Mitigation**: In M2 `Engine.ts`, surface an explicit fallback message / throw so WebGL2 failure is unmistakable outside tests too.

### Stress Test Results
- `makeCollisionGroups(membership, filter)` bitmask arithmetic (`src/core/types.ts:71-73`) → tested mentally for bit 15 (`1 << 15` shifted `<< 16`) → `>>> 0` guarantees unsigned 32-bit integer `[0, 0xFFFFFFFF]` for Rapier → **PASS**
- `src/core/types.ts` compatibility with Node `--experimental-strip-types` and `erasableSyntaxOnly` → uses `import type` only, no enums/namespaces/parameter properties → **PASS**
- `smoke.spec.ts` anti-cheat / anti-stub check → checks live `gl.getParameter(gl.RENDERER)` on `#app canvas` and real `fetch()` responses against `vite preview` server (`dist/`) → **PASS**

### Unchallenged Areas
- OSM projection accuracy, Kosaraju SCC connectivity, seawall smoothing, and chunk land-polygon clipping in `scripts/build-osm-chunks.ts` (covered by M1 Reviewer 2).

---

## 5. Caveats

1. Subagent `run_command` was prohibited by dispatch instructions; build, typecheck, map-build, and Playwright execution verification rests on the parent session's verified command outputs from `2026-11-28T17:59:39Z` alongside direct inspection of all source, config, test, and generated manifest/directory files.
2. `scripts/build-osm-chunks.ts` and the full internal geometry of `public/map-chunks/*` were outside Reviewer 1's assigned scope (covered by M1 Reviewer 2).

---

## 6. Conclusion

All M1 files in Reviewer 1's scope (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `playwright.config.ts`, `src/vite-env.d.ts`, `public/models/manifest.json`, `src/core/types.ts`, `src/main.ts`, `tests/e2e/smoke.spec.ts`) conform strictly to `PROJECT.md` and `ORIGINAL_REQUEST.md` with zero integrity violations, zero external URLs/CDNs/fonts, a pure leaf `src/core/types.ts` contract, and a genuine WebGL2 + local artifact Playwright smoke test. **Verdict: APPROVE.**

---

## 7. Verification Method

Independent verification in `/Users/parth/code/mtown`:
1. `npx tsc --noEmit` -> expect exit code `0` with `"strict": true` in `tsconfig.json`.
2. `npm run build` -> expect exit code `0` and `dist/map-chunks/*` + `dist/models/manifest.json` present.
3. `npm test` -> expect `tests/e2e/smoke.spec.ts` to pass (`1 passed`, exit code `0`), confirming WebGL2 renderer, `window.__MTOWN_DEBUG__`, HTTP 200 on `/map-chunks/*` and `/models/manifest.json`, 0 console/page errors, and 0 external requests.
4. Invalidation condition: any external `http(s)://` URL added to `index.html`/`src/**`, any `src/` import added to `src/core/types.ts`, or removal of `"strict": true` invalidates this approval.
