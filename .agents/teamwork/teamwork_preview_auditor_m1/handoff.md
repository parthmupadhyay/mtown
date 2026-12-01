# Forensic Integrity Audit Handoff — Milestone M1 (`scaffold_and_map`)

## Forensic Audit Report

**Work Product**: Milestone M1 (`scaffold_and_map`) in `/Users/parth/code/mtown`
**Profile**: General Project (Integrity Mode: `development`, read directly from `/Users/parth/code/mtown/ORIGINAL_REQUEST.md:8`, plus offline / zero-external-runtime-API-calls constraints at lines 15, 32, 36)
**Verdict**: **CLEAN**

### Phase Results
- **Phase 1 — Workspace Scan (External URLs, `fetch()`, Placeholders, Pre-Populated Artifacts)**: **PASS** — Zero external URLs/CDNs; zero `fetch()` in build/app code; zero `TODO`/`FIXME`/`NotImplemented`/`placeholder`/`mock`/`fake` hits in `src/`, `scripts/`, `tests/`, or root config files.
- **Phase 1 — Check 1 (`scripts/build-osm-chunks.ts` Authenticity)**: **PASS** — Genuinely reads `/Users/parth/code/mtown/data/marine-drive.osm.json` via `node:fs` and executes real lat/lon projection, coastline stitching + Chaikin/Laplacian smoothing + self-intersection checks, iterative Kosaraju SCC + Chowpatty turnaround edge, pedestrian path stitching + road-sidewalk offsets, building multipolygon/way extraction + height clamping, Liang-Barsky polyline clipping, Sutherland-Hodgman land-domain clipping, and unconditional `verifyEmittedMapArtifacts(outDir)`.
- **Phase 1 — Check 2 (`public/map-chunks/*` & `dist/*` Authenticity)**: **PASS** — All 86 files in `public/map-chunks/` (and mirrored in `dist/map-chunks/`) contain real OSM-derived coordinates, names, landmarks (`air_india`, `trident`, `oberoi`, `wankhede` with 1 inner hole), clamped noisy heights, clipped coastal land polygons, and omitted pure-sea chunks (`chunk_-4_0.json` absent).
- **Phase 1 — Check 3 (`tests/e2e/smoke.spec.ts`, `index.html`, `vite.config.ts`, `src/main.ts` Authenticity)**: **PASS** — Zero external fonts/CDNs/URLs, honest M1 scaffold `window.__MTOWN_DEBUG__` state (`ready: false`, `frameCount: 0`), real WebGL2 canvas boot, and genuine Playwright verification of local artifact HTTP 200 responses, counts, and zero external requests.
- **Phase 2 — Mode-Specific Flagging (`development`)**: **PASS** — Zero prohibited patterns (no hardcoded test results, no facade implementations disguising unbuilt logic, no fabricated verification outputs, no external runtime network calls).

---

## 1. Observation

1. **Ground-Truth Constraints (`/Users/parth/code/mtown/ORIGINAL_REQUEST.md`)**:
   - Line 8: `Integrity mode: development`
   - Line 15 (`R1`): Read `/Users/parth/code/mtown/data/marine-drive.osm.json` via offline Node script into `250m × 250m` chunks, connected road graph, and coastal seawall spline under `public/` with **zero external runtime API calls**.
   - Line 36 (`AC3`): Automated Playwright WebGL suite boots with zero uncaught exceptions, zero failed critical asset errors, and zero external runtime network requests, verifying `window.__MTOWN_DEBUG__`.

2. **Global Static Forensics (`grep_search` & `find_by_name`)**:
   - `grep_search` for `https?://|fetch\(` (excluding `node_modules/**`, `.agents/**`, `dist/**`, `data/**`, `package-lock.json`) returned only two local preview URLs in `/Users/parth/code/mtown/playwright.config.ts`:
     - Line 31: `baseURL: 'http://127.0.0.1:4173',`
     - Line 53: `url: 'http://127.0.0.1:4173',`
     (Plus local relative `fetch('/map-chunks/...')` / `fetch('/models/manifest.json')` inside `tests/e2e/smoke.spec.ts:60-63`.)
   - `grep_search` (case-insensitive) for `TODO|FIXME|NotImplemented|placeholder|mock|fake` across the same scope returned `No results found`.
   - `list_dir` of `/Users/parth/code/mtown/src` and `/Users/parth/code/mtown/src/core` confirmed only M1 files (`main.ts`, `vite-env.d.ts`, `core/types.ts`) exist, and `.agents/teamwork/` contains only agent folders.

3. **Check 1 — `scripts/build-osm-chunks.ts` (1,980 lines) & `src/core/types.ts` (659 lines)**:
   - Imports only Node built-ins (`node:fs`, `node:path`, `node:url`) and constants/types/projection from `../src/core/types.ts` (`LAT0 = 18.9400`, `LON0 = 72.8230`, `EARTH_RADIUS_M = 6378137`, `CHUNK_SIZE = 250`, `projectLatLon`) at lines 1–26. Zero `http`/`https`/`fetch` imports or calls.
   - `main()` (lines 1566–1822) reads `../data/marine-drive.osm.json` (line 1568, 1575), indexes `node`/`way`/`relation` elements, cleanly recreates `../public/map-chunks` (lines 1588–1589), and runs:
     - `buildSeawall(nodes, ways)` (lines 330–500): stitches OSM ways `625655116[44..60]`, `1459343475`, `1459343476`, `625655113`, applies 3 Chaikin passes (`chaikinLocalWindow`, lines 296–311, 391–396) over NCPA window `5624036476..486438506`, Laplacian turning-angle smoothing (`> 35°`, lines 399–408), ~15m arc-length resampling (lines 411–443), and strict centerline/+10m/-4m self-intersection check (`findSelfIntersectionIndex`, lines 446–485).
     - `buildRoadGraphAndVisuals(nodes, ways)` (lines 558–850): filters drivable highways (`DRIVABLE_HIGHWAYS`, lines 89–101), splits in-bounds runs, builds directed/bidirectional `RoadEdge`s, adds `edge_chowpatty_turnaround` (`7384417484 -> 10277863431`, lines 734–757), and runs iterative 2-pass Kosaraju SCC (lines 760–828) keeping only the largest SCC (`>= 25` nodes/edges).
     - `buildPedestrianPaths(nodes, ways, drivableRuns)` (lines 880–980): stitches promenade `487767918` + reversed `461394217` at `2184393644`, plazas `208118830`/`208118846`, explicit footways, and offset-derived road sidewalks.
     - `buildBuildings(nodes, ways, relations, seawall)` (lines 1126–1234): handles multipolygon relations (outer/inner rings with orientation normalization) and simple ways, landmark overrides (`way/358470268` -> `air_india` 105m; `way/753875938` -> `trident` 115m; `way/753875937` -> `oberoi` 70m; `rel/7432173` / `way/511774434` / `stadium` -> `wankhede` 26m, lines 1048–1069), and anomalous height clamping (`resolveBuildingHeightAndColor`, lines 1071–1124).
     - `clipPolylineToRect` / `clipSegmentLiangBarsky` (lines 1240–1323) and `buildLandDomainPolygon` / `clipLandPolygonToChunk` (Sutherland-Hodgman 4 half-planes + `cleanClippedRings`, lines 1325–1560).
     - Unconditional `verifyEmittedMapArtifacts(outDir)` call at line 1821 (defined lines 1824–1977), reading back the written JSON files from disk and asserting manifest origin/chunkSize, full BFS strong connectivity (`visited.size === roadGraph.nodes.length`), `edge_chowpatty_turnaround`, seawall normals/Chowpatty split/zero self-intersections, promenades+plazas, all 4 landmarks, `wankhedeHoles === 1`, clamped noisy buildings `way/353351896` & `way/353351956` (`<= 10m`), absent/empty sea chunk `-4_0`, coastal `chunk_0_0` area (`1000 < area < 62499`), and inland `chunk_1_0` area (`≈ 62500`).

4. **Check 2 — `public/map-chunks/*` & `data/marine-drive.osm.json` Cross-Verification**:
   - `list_dir` of `/Users/parth/code/mtown/public/map-chunks` and `/Users/parth/code/mtown/dist/map-chunks` confirmed 86 matching files (`manifest.json`, `road_graph.json`, `seawall.json`, `pedestrian_paths.json`, and 82 `chunk_<cx>_<cz>.json` files; `chunk_-4_0.json` is absent).
   - `manifest.json`: `version: 1`, `origin: { lat0: 18.94, lon0: 72.823, earthRadiusM: 6378137 }`, `chunkSize: 250`, `bounds: { minCx: -7, maxCx: 2, minCz: -8, maxCz: 7, minX: -1600, maxX: 750, minZ: -1850, maxZ: 2000 }`, `spawnPoint: { x: 52.13, y: 0, z: -249.21, yaw: 0 }`, `chunks.length: 82`, `stats: { roadNodeCount: 537, roadEdgeCount: 1048, seawallPointCount: 342, buildingCount: 857 }`.
   - Direct projection & tag cross-checks against `/Users/parth/code/mtown/data/marine-drive.osm.json`:
     - Node `7384417484` (`lat: 18.9556383, lon: 72.8125574`, `data/marine-drive.osm.json:53483-53487`) projects to `[-1099.53, -1740.85]` — matches `road_graph.json` (`{"id":"7384417484","x":-1099.53,"z":-1740.85,"edgeIds":["edge_chowpatty_turnaround"]}`).
     - Node `10277863431` (`lat: 18.9556904, lon: 72.8128171`, `data/marine-drive.osm.json:53513-53517`) projects to `[-1072.18, -1746.65]` — matches `road_graph.json` and `edge_chowpatty_turnaround` tail (`[-1099.53,-1740.85],[-1072.18,-1746.65]`, `length: 27.96`).
     - Real OSM road names verified in `road_graph.json`: `Marine Drive`, `Veer Nariman Road`, `Jamshedji Tata Road`, `Dinshaw Wachha Road`, `Sir Dorab Tata Road`, `Jagannath Shankarsheth Marg`, `Barrister Rajni Patel Marg`, `Chowpatty Turnaround`.
     - `way/358470268` ("Air-India Building", `data/marine-drive.osm.json:11316-11344`) verified in `chunk_-1_4.json` (`height: 105`, `landmarkId: "air_india"`, 15-vertex polygon).
     - `way/753875938` (`trident`, `height: 115`) in `chunk_-1_5.json`; `way/753875937` (`oberoi`, `height: 70`) in `chunk_-2_5.json`.
     - `rel/7432173` (`wankhede`, `height: 26`, `holes.length: 1`) in `chunk_1_0.json` alongside inland `landPolygons: [[[[250,0],[500,0],[500,250],[250,250]]]]`.
     - `chunk_0_0.json` contains 6 real buildings, 2 clipped roads, 2 clipped sidewalks, and coastal `landPolygons` clipped along seawall `x = 77.85..93.33` to `x = 250`.
     - Noisy OSM buildings `way/353351896` (`building:levels: "1", height: "100"`, `data/marine-drive.osm.json:7642-7665`) and `way/353351956` (`building:levels: "2", height: "116"`, `data/marine-drive.osm.json:8397-8423`) verified in `chunk_1_4.json` clamped to `height: 4` and `height: 7` respectively.
     - `seawall.json` verified: `342` points, unit landward normals `(nx, nz)`, `isChowpatty: true` in north and `false` in south, smoothed NCPA corner (`-530.72,1630.08` -> `-482.92,1619.36` -> `-469.97,1626.96`).
     - `pedestrian_paths.json` verified: continuous promenade polyline (`[-482.28,1584.62]`..`[-655.5,-1254.76]`), 2 plazas, and explicit/derived sidewalks.

5. **Check 3 — `tests/e2e/smoke.spec.ts`, `index.html`, `vite.config.ts`, `src/main.ts`, `dist/*`**:
   - `index.html`: Zero external `<link>`/`<script>`/CDN URLs (`<link rel="icon" href="data:," />`, `<script type="module" src="/src/main.ts"></script>`, system font stack).
   - `vite.config.ts`: `modelManifestPlugin()` scans local `public/models` directory via `node:fs` to generate `virtual:model-manifest`; `build.target: 'es2022'`; `preview` bound to `127.0.0.1:4173`.
   - `public/models/manifest.json`: `{"models": []}`.
   - `src/main.ts` & `dist/assets/index-BBOK9TFH.js`: Creates `#mtown-canvas` with `webgl2` context, clears color buffer, and mounts `window.__MTOWN_DEBUG__` with honest M1 scaffold state (`ready: false`, `frameCount: 0`, `timeOfDay: 'DAY'`, `world.activeChunks: 0`, etc.) — does NOT spoof `ready: true` or fake engine metrics.
   - `tests/e2e/smoke.spec.ts`: Attaches `console`, `pageerror`, `response (>= 400)`, and `request` listeners; verifies `window.__MTOWN_DEBUG__` exists and `timeOfDay === 'DAY'`; verifies `#app canvas` has live `webgl2` context & non-empty `RENDERER`; fetches `/map-chunks/manifest.json`, `/map-chunks/road_graph.json`, `/map-chunks/seawall.json`, and `/models/manifest.json` from local preview server and asserts real counts (`chunkCount > 0`, `chunkSize === 250`, `nodeCount >= 25`, `edgeCount >= 25`, `seawallCount > 200`, `Array.isArray(models.models)`) plus empty `consoleErrors`, `pageErrors`, `failedResponses`, and `externalRequests`. (Notice it intentionally does NOT assert `ready: true` in M1.)

---

## 2. Logic Chain

1. From `ORIGINAL_REQUEST.md:8,15,32,36`, the applicable integrity rules are `development` mode plus strict offline operation (no external runtime API calls / CDN requests).
2. Static grep and full source reads across `index.html`, `vite.config.ts`, `src/main.ts`, `src/core/types.ts`, `scripts/build-osm-chunks.ts`, `playwright.config.ts`, and `tests/e2e/smoke.spec.ts` show zero external network dependencies, zero placeholder/fake-pass logic, and zero bypassed verification checks.
3. Line-by-line inspection of `scripts/build-osm-chunks.ts` combined with direct coordinate projection math and OSM ID/tag cross-checks against `data/marine-drive.osm.json` proves that `public/map-chunks/*` (and `dist/map-chunks/*`) were authentically computed from the real OSM dataset rather than hardcoded or fabricated.
4. `src/main.ts` and `dist/assets/index-BBOK9TFH.js` honestly report `ready: false` for the M1 scaffold while providing the WebGL2 canvas and typed `MTownDebugAPI` contract, and `tests/e2e/smoke.spec.ts` tests genuine runtime invariants rather than trivial or tautological conditions.
5. Combining these verified facts with the parent session's verified `2026-11-28T17:59:39Z` execution of `npm run build-map`, `npx tsc --noEmit`, `npm run build`, and `npm test` (all EXIT=0), every Phase 1 and Phase 2 forensic check passes.

---

## 3. Caveats

- Per dispatch constraint (`NEVER call run_command`), this auditor performed static source forensics and generated-artifact/build-output inspection without directly executing shell commands; command execution results (`npm run build-map`, `npx tsc --noEmit`, `npm run build`, `npm test` at `2026-11-28T17:59:39Z`) are taken from the parent session's verified report and corroborated by the matching emitted files in `public/map-chunks/` and `dist/`.

---

## 4. Conclusion

**Verdict: CLEAN.** Milestone M1 (`scaffold_and_map`) passes all forensic integrity checks with zero violations. `scripts/build-osm-chunks.ts` authentically processes `/Users/parth/code/mtown/data/marine-drive.osm.json` offline, `public/map-chunks/*` and `dist/*` contain genuine OSM-derived map artifacts, `index.html`/`vite.config.ts`/`src/main.ts` make zero external requests and honestly report `ready: false` in the M1 scaffold, and `tests/e2e/smoke.spec.ts` performs genuine WebGL2 and offline-purity assertions.

---

## 5. Verification Method

To independently reproduce and verify all checks:
1. Run `npm run build-map` in `/Users/parth/code/mtown` — verify EXIT=0 and both `[build-osm-chunks] Built 82 chunks, 537 road nodes, 1048 road edges, 342 seawall pts, 857 buildings, spawn=(52.13, 0, -249.21)` and `[verify-map] OK: SCC=537/537, turnaround=true, seawallSelfIntersections=0, landmarks=oberoi,air_india,trident,wankhede, wankhedeHoles=1, coastalArea=40408.01, inlandArea=62500`.
2. Run `npx tsc --noEmit && npm run build && npm test` in `/Users/parth/code/mtown` — verify EXIT=0 on strict TypeScript, Vite production bundle (`dist/`), and Playwright WebGL2 smoke suite (`tests/e2e/smoke.spec.ts`).
3. Inspect `/Users/parth/code/mtown/scripts/build-osm-chunks.ts`, `/Users/parth/code/mtown/public/map-chunks/{manifest,road_graph,seawall,pedestrian_paths}.json`, `/Users/parth/code/mtown/src/main.ts`, and `/Users/parth/code/mtown/tests/e2e/smoke.spec.ts` — invalidation condition: any external URL, `fetch()` to non-local origin, hardcoded map output, bypassed `verifyEmittedMapArtifacts` check, or spoofed `ready: true` in M1.
