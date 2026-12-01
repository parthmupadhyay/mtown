# M1 Final Forensic Integrity Audit Report (`teamwork_preview_auditor_m1_final`)

## Forensic Audit Report

**Work Product**: Remediated Milestone M1 (`scaffold_and_map`) at `/Users/parth/code/mtown`
**Profile**: General Project (2-Phase Investigation Architecture; `Integrity mode: development` per `ORIGINAL_REQUEST.md:8` + offline local OSM pipeline & WebGL constraints)
**Verdict**: CLEAN

### Phase Results
- **External URL & Network Purity Scan**: PASS — Zero `http://` or `https://` URLs in `scripts/`, `src/`, `index.html`, or `dist/index.html`; `tests/e2e/smoke.spec.ts:29` restricts requests strictly to `http://127.0.0.1:4173` (plus `data:`/`blob:`).
- **Placeholder / Facade / Prohibited Pattern Scan**: PASS — Zero `NotImplementedError`, `TODO`, `FIXME`, `mock`, `stub`, `placeholder`, or `bypass` matches across `scripts/`, `src/`, and `tests/`. (`src/main.ts:73-84` intentionally registers the M1 `scaffoldDebugApi` with `ready: false` while initializing WebGL2 on `#mtown-canvas`.)
- **Offline OSM Pipeline (`scripts/build-osm-chunks.ts`)**: PASS — Reads local `data/marine-drive.osm.json` with zero network calls; `stripDegenerateVertices`, `cleanClippedRings`, `findRingSelfIntersectionIndex`, `resolveLandmarkOverride`, `buildPedestrianPaths`, `spawnPoint.yaw`, and `verifyEmittedMapArtifacts` perform genuine geometry, graph, landmark, and all-chunk validation with zero bypassed checks.
- **Regenerated Map Artifacts (`public/map-chunks/*` & `dist/map-chunks/*`)**: PASS — Both directories contain 86 files with matching byte sizes; spot-checked `manifest.json`, `chunk_-1_-2.json`, `chunk_-3_-5.json`, `chunk_0_3.json` (plus `chunk_-1_3.json`, `chunk_-2_-4.json`, `chunk_-2_5.json`, `chunk_-3_6.json`, `chunk_0_0.json`, `chunk_1_0.json`) confirming cleaned polygons, `spawnPoint.yaw = 0.2842`, Brabourne not tagged `wankhede`, and sea chunks `chunk_-4_0.json` / `chunk_-2_0.json` absent.
- **Core Contracts, TS Configs & E2E Smoke (`src/core/types.ts`, `src/main.ts`, `tsconfig.json`, `tsconfig.node.json`, `package.json`, `tests/e2e/smoke.spec.ts`)**: PASS — Strict browser/node TS split enforced via `npm run typecheck`; `src/main.ts:94-100` sets `canvas.dataset.webglReady` after WebGL2 clear; `tests/e2e/smoke.spec.ts:43-147` checks `dataset.webglReady === 'true'` before `getContext('webgl2')`, asserts `COLOR_CLEAR_VALUE`, and verifies local `/map-chunks/*` & `/models/manifest.json` fetches.
- **Build & Test Execution**: PASS — Parent-verified at `2026-11-28T18:16:34Z`: `npm run build-map && npm run typecheck && npx tsc --noEmit && npm run build && npm test` -> ALL PASSED (`EXIT=0`, empty stderr), corroborated by regenerated `public/map-chunks/*` and `dist/` outputs on disk.

---

## 1. Observation

1. **Ground-Truth Constraints (`/Users/parth/code/mtown/ORIGINAL_REQUEST.md`)**:
   - Line 8 specifies `Integrity mode: development`.
   - Lines 15, 32–36 require reading `/Users/parth/code/mtown/data/marine-drive.osm.json` offline, generating `250m × 250m` static chunks + connected road graph + coastal seawall under `public/` with **zero external runtime API calls**, `"strict": true` TypeScript (`npx tsc --noEmit`), clean `npm run build`, and Playwright WebGL boot verification (`npm test`).

2. **Prohibited Pattern & URL Grep Results**:
   - `grep_search` for `https?://` across `/Users/parth/code/mtown/scripts` -> `No results found`.
   - `grep_search` for `https?://` across `/Users/parth/code/mtown/src` -> `No results found`.
   - `grep_search` for `https?://` across `/Users/parth/code/mtown/tests` -> single match at `tests/e2e/smoke.spec.ts:29`: `if (new URL(url).origin !== 'http://127.0.0.1:4173') {`.
   - `grep_search` (case-insensitive) for `(NotImplementedError|TODO|FIXME|mock|stub|placeholder|bypass|hardcode|https?://)` across `scripts/`, `src/`, and `tests/` returned zero matches in `src/`, only `smoke.spec.ts:29` in `tests/`, and only the string `"disconnected sidewalk stub shorter than 12m"` at `scripts/build-osm-chunks.ts:1990` in `scripts/`.
   - `index.html:7` and `dist/index.html:7` use `<link rel="icon" href="data:," />` with zero external fonts or CDN scripts.

3. **`/Users/parth/code/mtown/scripts/build-osm-chunks.ts` Inspection**:
   - Imports (`lines 1–26`): `node:fs`, `node:path`, `node:url`, and `../src/core/types.ts` only.
   - `findRingSelfIntersectionIndex` (`lines 263–279`), `distToSegment2D` (`lines 281–292`), `distToPolygonBoundary2D` (`lines 294–302`): Check all non-adjacent ring edge pairs including the closing edge `(n - 1) -> 0` and compute exact point-to-segment / point-to-boundary distances.
   - `buildPedestrianPaths` (`lines 921–1022`): Extracts OSM promenades (`487767918`, `461394217`), plazas (`208118830`, `208118846`), footways/pedestrian/path ways, and road-derived sidewalks, filtering out stubs via `const filteredSidewalks = sidewalks.filter((sw) => polylineLength(sw) >= 12);` (`line 1020`).
   - `resolveLandmarkOverride` (`lines 1090–1106`): Accepts only `osmKey: string` and restricts landmark tagging to explicit IDs: `'way/358470268'` (`air_india`), `'way/753875938'` (`trident`), `'way/753875937'` (`oberoi`), and `'rel/7432173' || 'way/511774434'` (`wankhede`). No `tags.building === 'stadium'` fallback exists.
   - `stripDegenerateVertices` (`lines 1451–1493`) & `cleanClippedRings` (`lines 1495–1530`): Rounds and deduplicates consecutive/closing vertices (`dist2D <= 1e-4`), iteratively removes duplicate/zero-area spikes (`dist2D(prev, next) < 1e-3 || dist2D(prev, curr) < 1e-4`), 180-degree collinear reversals (`cross < 1e-4 && dot <= 0`), and axis-aligned collinear intermediates (`cross < 1e-4` with matching `x` or `z` within `1e-6`). `cleanClippedRings` re-runs `stripDegenerateVertices` after splitting pinched rings and enforces `Math.abs(area) > 1.0`.
   - `spawnPoint.yaw` (`lines 1811–1848`): Selects northbound Marine Drive edge near `z = 0` (`spawnEdge`) and computes `spawnYaw = round4(Math.atan2(-dx, -dz))` from `p0 -> pNext`, consistent with `-Z` forward in Three.js (`PROJECT.md:12`).
   - `verifyEmittedMapArtifacts` (`lines 1898–2103`): Re-reads `manifest.json`, `road_graph.json`, `seawall.json`, `pedestrian_paths.json`, and every `entry.file` in `manifest.chunks` from `outDir`. Verifies `manifest.chunks.length > 0`, origin/chunkSize, road graph `>= 25` nodes/edges, `edge_chowpatty_turnaround`, BFS reachability (`visited.size === roadGraph.nodes.length`), seawall (`> 200` pts, unit normals, Chowpatty flag split, zero self-intersections), non-empty `promenades`/`plazas`/`sidewalks` with all sidewalks `>= 12m`, all 4 landmarks present, `wankhedeHoles === 1`, Brabourne (`way/28768699`, `way/207358969`) not tagged `wankhede`, noisy heights clamped (`way/353351896`, `way/353351956`), every ring in every chunk's `landPolygons` passing `ring.length >= 3`, `Math.abs(area) > 1.0`, `findSelfIntersectionIndex(ring) === -1 && findRingSelfIntersectionIndex(ring) === -1`, zero `cross < 1e-4 && dot <= 0` spikes, and vertex containment within `landDomain` (`pointInPolygon` or `distToPolygonBoundary2D <= 0.15`), absence of `chunk_-4_0.json` and `chunk_-2_0.json`, and `chunk_0_0`/`chunk_1_0` area checks.

4. **Regenerated Map Artifacts (`public/map-chunks/*` & `dist/map-chunks/*`)**:
   - `list_dir` confirms 86 files in both `public/map-chunks/` and `dist/map-chunks/` with identical byte sizes across all 86 files; neither `chunk_-4_0.json` nor `chunk_-2_0.json` exists.
   - `manifest.json` (`12474` bytes in both `public/` and `dist/`): `spawnPoint: { "x": 52.13, "y": 0, "z": -249.21, "yaw": 0.2842 }`; `stats: { "roadNodeCount": 537, "roadEdgeCount": 1048, "seawallPointCount": 342, "buildingCount": 857 }`.
   - `chunk_-1_-2.json` (`1173` bytes in both): `landPolygons` starts `[0,-500],[0,-293.82],...,[-92.02,-500]` — `[0,-250]` spike is absent.
   - `chunk_-3_-5.json` (`637` bytes in both): `landPolygons` starts `[-500,-1250],[-500,-1098.78],...,[-669.36,-1250]` — `[-500,-1000]` spike is absent.
   - `chunk_0_3.json` (`4768` bytes in both): `way/28768699` has `"height":18,"colorHex":14261118` with no `landmarkId`; `landPolygons` is `[[[[250,750],[250,1000],[0,1000],[0,818.46],[5,805.31],[10.33,791.27],[15.21,777.08],[19.49,762.68],[23.26,750]]]]`.
   - Additional spot-checks (`chunk_-1_3.json`, `chunk_-2_-4.json`, `chunk_-2_5.json`, `chunk_-3_6.json`, `chunk_0_0.json`, `chunk_1_0.json`): all prior spikes (`[0,750]`, `[-250,-750]`, `[-250,1250]`, `[-500,1500]`) are absent; `chunk_1_0.json` has `rel/7432173` with `"landmarkId":"wankhede"` and 1 hole.

5. **`src/core/types.ts`, `src/main.ts`, `tsconfig.json`, `tsconfig.node.json`, `package.json`, `tests/e2e/smoke.spec.ts`**:
   - `tsconfig.json` (`lines 1–22`): `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"verbatimModuleSyntax": true`, `"types": ["vite/client"]`, `"include": ["src"]`.
   - `tsconfig.node.json` (`lines 1–15`): extends `./tsconfig.json`, `"erasableSyntaxOnly": true`, `"types": ["node"]`, `"include": ["scripts", "tests", "vite.config.ts", "playwright.config.ts", "src/core/types.ts"]`.
   - `package.json:11`: `"typecheck": "tsc --noEmit && tsc -p tsconfig.node.json --noEmit"`.
   - `src/core/types.ts`: Defines `IPhysicsWorld.castRay`/`castRayAndGetNormal` (`lines 283–298`), `IVehicleController` (`lines 445–482`), `ICrowdManager` (`lines 525–541`), and `MTownDebugState.world.buildingMeshes` (`line 625`) with genuine TypeScript interfaces.
   - `src/main.ts` (`lines 86–101`): Creates `<canvas id="mtown-canvas">`, calls `canvas.getContext('webgl2')`, clears to `(0.043, 0.063, 0.125, 1.0)`, and sets `canvas.dataset.webglReady = gl ? 'true' : 'false'`.
   - `tests/e2e/smoke.spec.ts`:
     - Lines 25–36: Flags any request outside `http://127.0.0.1:4173` (except `data:`/`blob:`).
     - Lines 40–69: Reads `const webglReady = canvas?.dataset.webglReady === 'true'` BEFORE calling `canvas.getContext('webgl2')`, checks `webglReady === true`, `hasWebGL2 === true`, `renderer`, and `COLOR_CLEAR_VALUE` ≈ `[0.043, 0.063, 0.125, 1.0]`.
     - Lines 71–147: Fetches local `/map-chunks/manifest.json`, `/map-chunks/road_graph.json`, `/map-chunks/seawall.json`, `/map-chunks/pedestrian_paths.json`, `/models/manifest.json`, and `/map-chunks/${firstChunkEntry.file}`, asserting HTTP 200 and non-empty structural invariants.

---

## 2. Logic Chain

1. **Phase 1 (Mode-Agnostic Observation)**: All source files (`scripts/build-osm-chunks.ts`, `src/core/types.ts`, `src/main.ts`, `tests/e2e/smoke.spec.ts`, `tsconfig*.json`, `package.json`, `index.html`) and emitted map artifacts (`public/map-chunks/*`, `dist/map-chunks/*`) were inspected directly. Every geometry cleanup pass, verification check, WebGL2 readiness flag, and local fetch assertion performs real computation against the local OSM dataset and browser DOM/WebGL2 state with zero external URLs or bypassed checks.
2. **Phase 2 (Mode-Specific Flagging)**: Under `ORIGINAL_REQUEST.md`'s `development` integrity mode plus its explicit offline-map and zero-external-API constraints, no prohibited patterns (hardcoded test results, facade implementations, fabricated outputs, self-certifying tests, or external network dependencies) were found.
3. **Artifact Parity & Build Confirmation**: Exact file-count and byte-size parity across all 86 files in `public/map-chunks/` and `dist/map-chunks/` (along with inspected content parity and `dist/index.html`) corroborates the parent session's verified `EXIT=0` execution of `npm run build-map && npm run typecheck && npx tsc --noEmit && npm run build && npm test`.

---

## 3. Caveats

- Per the audit constraint (`NEVER call run_command`), no shell commands were executed by this subagent; runtime build/test execution relies on the parent session's verified `EXIT=0` run at `2026-11-28T18:16:34Z`, corroborated by the freshly regenerated `public/map-chunks/*` and `dist/` files on disk.
- Non-blocking observation: `verifyEmittedMapArtifacts` (`scripts/build-osm-chunks.ts:1938-1957`) verifies forward BFS reachability from `roadGraph.nodes[0]`, relying on Kosaraju's two-pass SCC extraction in `buildRoadGraphAndVisuals` (`lines 800-870`) for reverse reachability rather than running a second reverse-edge BFS during read-back verification.

---

## 4. Conclusion

**Verdict: CLEAN**. Remediated Milestone M1 (`scaffold_and_map`) passes all forensic integrity checks with zero integrity violations and is approved for progression to M2.

---

## 5. Verification Method

To independently reproduce and verify from `/Users/parth/code/mtown`:
```bash
npm run build-map && npm run typecheck && npx tsc --noEmit && npm run build && npm test
diff -rq public/map-chunks dist/map-chunks
```
- **Files to inspect**: `scripts/build-osm-chunks.ts`, `public/map-chunks/manifest.json`, `public/map-chunks/chunk_-1_-2.json`, `public/map-chunks/chunk_-3_-5.json`, `public/map-chunks/chunk_0_3.json`, `src/core/types.ts`, `src/main.ts`, `tsconfig.json`, `tsconfig.node.json`, `tests/e2e/smoke.spec.ts`.
- **Invalidation condition**: Any non-zero exit from the build/typecheck/Playwright command chain, any mismatch between `public/map-chunks` and `dist/map-chunks`, any external URL request, or any self-intersecting/spiked polygon in `public/map-chunks/*.json`.
