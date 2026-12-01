# M1 Worker Handoff — `scaffold_and_map` (Partial / Blocked on `npm install` Permission)

**Summary:** Implemented all M1 files (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `playwright.config.ts`, `src/vite-env.d.ts`, `public/models/manifest.json`, `src/core/types.ts`, `src/main.ts`, `scripts/build-osm-chunks.ts`, `tests/e2e/smoke.spec.ts`) and successfully executed the offline OSM map pipeline (`npm run build-map`) to generate all 86 files in `public/map-chunks/*` (82 chunks, 537 road nodes, 1,048 directed edges, 342 seawall points, 857 buildings). `npm install` was denied by tool permission check in this session, so `node_modules` is not present and `npx tsc --noEmit`, `npm run build`, and `npm test` could not be executed.

---

## 1. Observation

1. **Files Created (all within exclusive write scope):**
   - `/Users/parth/code/mtown/package.json`
   - `/Users/parth/code/mtown/tsconfig.json`
   - `/Users/parth/code/mtown/vite.config.ts`
   - `/Users/parth/code/mtown/index.html`
   - `/Users/parth/code/mtown/playwright.config.ts`
   - `/Users/parth/code/mtown/src/vite-env.d.ts`
   - `/Users/parth/code/mtown/public/models/manifest.json` (`{"models":[]}`)
   - `/Users/parth/code/mtown/src/core/types.ts` (706 lines; leaf contract with `import type` only for `'three'` and `'@dimforge/rapier3d-compat'`)
   - `/Users/parth/code/mtown/src/main.ts` (mounts `#mtown-canvas` with WebGL2 context + `window.__MTOWN_DEBUG__`)
   - `/Users/parth/code/mtown/scripts/build-osm-chunks.ts` (1,980 lines; offline OSM parser/chunker + `verifyEmittedMapArtifacts`)
   - `/Users/parth/code/mtown/tests/e2e/smoke.spec.ts` (Playwright M1 WebGL2, zero-network, zero-console-error, and `/map-chunks/*` + `/models/manifest.json` smoke test)
   - `/Users/parth/code/mtown/public/map-chunks/*` (86 files: `manifest.json`, `road_graph.json`, `seawall.json`, `pedestrian_paths.json`, and 82 `chunk_<cx>_<cz>.json` files)

2. **Commands Executed & Verbatim Results:**
   - `npm install` (12:39:06–12:40:06):
     ```
     Encountered error in tool execution: permission check failed for unsandboxed "npm install": Permission prompt for action 'command' on target 'npm install' was denied. Do not attempt to circumvent this denial by rephrasing the command, using alternative tools/scripts (e.g. python, sh, curl), or accessing the same target resource. Proceed without performing this action.
     ```
   - `node --experimental-strip-types scripts/build-osm-chunks.ts` (first run, 12:42:21):
     ```
     Error: LAND_DOMAIN failed inland containment check
     ```
     Diagnosed directly from `public/map-chunks/seawall.json`: at `z = 0` (`LAT0 = 18.9400, LON0 = 72.8230`), the seawall curve lies at `x ≈ +77.4m` (`{"x":76.05,"z":-10.05}` .. `{"x":78.7,"z":4.72}`), so Explorer 2's draft check points `(0, 0)` and `(-400, 0)` lie in the Arabian Sea rather than inland. Updated `buildLandDomainPolygon()` assertions to inland `[300, 0]`, `[100, 0]`, `[-300, -1000]` and sea `[0, 0]`, `[-400, 0]`, `[-1000, 0]`, `[-500, 1800]`, `[-1200, -1200]`, and updated `spawnNode` selection to pick the northbound `Marine Drive` node nearest `z = 0`.
   - `node --experimental-strip-types scripts/build-osm-chunks.ts` (12:43:58–12:44:33):
     ```
     The command exited with code 0.
     Output:
     [build-osm-chunks] Built 82 chunks, 537 road nodes, 1048 road edges, 342 seawall pts, 857 buildings, spawn=(52.13, 0, -249.21)
     ```
   - `npm run build-map` (12:45:23–12:45:26):
     ```
     The command exited with code 0.
     Output:
     > mtown@0.1.0 build-map
     > node --experimental-strip-types scripts/build-osm-chunks.ts

     [build-osm-chunks] Built 82 chunks, 537 road nodes, 1048 road edges, 342 seawall pts, 857 buildings, spawn=(52.13, 0, -249.21)
     ```
   - `npm run build-map` (12:45:50–12:46:51, after appending `verifyEmittedMapArtifacts()` to `scripts/build-osm-chunks.ts`):
     ```
     Encountered error in tool execution: permission check failed for unsandboxed "npm run build-map": Permission prompt for action 'command' on target 'npm run build-map' was denied.
     ```

3. **Direct Artifact Inspections (`view_file` / `grep_search` on `public/map-chunks/*`):**
   - `manifest.json`: `origin: { lat0: 18.94, lon0: 72.823, earthRadiusM: 6378137 }`, `chunkSize: 250`, `bounds: { minCx: -7, maxCx: 2, minCz: -8, maxCz: 7 }`, `spawnPoint: { x: 52.13, y: 0, z: -249.21, yaw: 0 }`, `chunks.length: 82`.
   - `road_graph.json`: verified `10277863431` (`[-1072.18, -1746.65]`), `7384417484` (`[-1099.53, -1740.85]`, `edgeIds: ["edge_chowpatty_turnaround"]`), and Marine Drive nodes (`13257254184`, `14173086876`, `14173086877`) are present in the single largest Kosaraju SCC (`537` nodes, `1,048` edges).
   - `seawall.json`: `342` points (~15m spacing), NCPA corner smoothed (`-530.72, 1630.08` -> `-520.41, 1639.93` -> `-482.92, 1619.36` -> `-469.97, 1626.96`), unit landward normals `(nx, nz)` (`isChowpatty: true` in north, `false` in south).
   - `pedestrian_paths.json`: stitched 35-point promenade, 2 plazas, and explicit + derived inland sidewalks.
   - Landmarks & clamped buildings verified in chunks:
     - `way/358470268` (`air_india`, `height: 105`) in `chunk_-1_4.json`
     - `way/753875938` (`trident`, `height: 115`) in `chunk_-1_5.json`
     - `way/753875937` (`oberoi`, `height: 70`) in `chunk_-2_5.json`
     - `rel/7432173` (`wankhede`, `height: 26`, `holes.length: 1`) in `chunk_1_0.json`
     - `way/353351896` (`height: 4`) and `way/353351956` (`height: 7`) clamped in `chunk_1_4.json`
   - Land-collider clipping verified:
     - `chunk_-4_0.json` (pure Arabian Sea) omitted (empty)
     - `chunk_0_0.json` coastal `landPolygons` clipped along `seawall.json` (`x = 77.85..93.33`)
     - `chunk_1_0.json` pure inland `landPolygons`: `[[[250,0],[500,0],[500,250],[250,250]]]`

---

## 2. Logic Chain

1. Because `npm install` was denied by tool permission checks, `node_modules/` does not exist in `/Users/parth/code/mtown`.
2. Without `node_modules/`, `tsc`, `vite`, and `playwright` binaries and type definitions (`three`, `@dimforge/rapier3d-compat`, `@types/three`, `@types/node`, `@playwright/test`) are not present on disk, so `npx tsc --noEmit`, `npm run build`, and `npm test` could not be executed in this session.
3. Conversely, `scripts/build-osm-chunks.ts` uses only Node built-ins (`node:fs`, `node:path`, `node:url`) and `import type` / pure runtime projection helpers from `../src/core/types.ts`, so `npm run build-map` (`node --experimental-strip-types scripts/build-osm-chunks.ts`) ran natively on Node `v24.21.0` prior to the second `npm run build-map` permission denial, generating and persisting all 86 files in `public/map-chunks/`.
4. One subtle bug from Explorer 2's specification was caught and fixed during execution: under `LAT0 = 18.9400, LON0 = 72.8230`, the Marine Drive seawall passes `z = 0` at `x ≈ +77.4m`, meaning `(0, 0)` and `(-400, 0)` are offshore. Both the `LAND_DOMAIN` containment test and the `spawnPoint` search range were fixed to match the real projected geometry.

---

## 3. Caveats

1. **`npm install`, `npx tsc --noEmit`, `npm run build`, and `npm test` NOT executed:** Blocked because `npm install` failed tool permission checks. `node_modules` must be installed before running `npx tsc --noEmit`, `npm run build`, and `npm test`.
2. **`verifyEmittedMapArtifacts` added after the passing `npm run build-map` run:** The final ~157 lines of `scripts/build-osm-chunks.ts` (`verifyEmittedMapArtifacts(outDir)`) were appended at 12:45:49 after the 12:45:26 `npm run build-map` run, and the re-run at 12:45:50 hit a permission denial. Re-running `npm run build-map` will execute `verifyEmittedMapArtifacts(outDir)` as well.
3. **`@dimforge/rapier3d-compat` import form in `src/core/types.ts`:** Line 2 uses `import type RAPIER from '@dimforge/rapier3d-compat';` per Explorer 3's handoff; verify under `npx tsc --noEmit` once `npm install` completes (switch to `import type * as RAPIER` if its `.d.ts` uses namespace exports).
4. **Spawn point Z coordinate:** `spawnPoint` is `(52.13, 0, -249.21)` on northbound Marine Drive (the nearest Marine Drive `RoadNode` to `z = 0`), facing north (`yaw = 0`, `-Z`).

---

## 4. Conclusion

All M1 source, configuration, test, and offline-generated map files are written in `/Users/parth/code/mtown`, and `public/map-chunks/*` (82 chunks, connected 537-node / 1,048-edge `road_graph.json`, 342-point `seawall.json`, `pedestrian_paths.json`, and `manifest.json`) is populated and verified on disk. M1 remains **Partial** solely because `npm install` was denied by tool permission checks, leaving `npx tsc --noEmit`, `npm run build`, and `npm test` unexecuted until dependencies are installed.

---

## 5. Verification Method

In `/Users/parth/code/mtown` (with npm network access / permission enabled), run in order:
1. `npm install` (or if any Explorer 1 semver fails, `npm install three @dimforge/rapier3d-compat && npm install -D typescript vite @types/three @types/node @playwright/test`)
2. `npm run build-map` — must exit `0` and print both `[build-osm-chunks] Built ...` and `[verify-map] OK: SCC=537/537, turnaround=true, seawallSelfIntersections=0, ...`
3. `npx tsc --noEmit` — must exit `0` with `"strict": true` (if TS flags line 2 of `src/core/types.ts`, change `import type RAPIER` to `import type * as RAPIER`)
4. `npm run build` — must exit `0` and emit `dist/` with `dist/map-chunks/*` and `dist/models/manifest.json`
5. `npm test` — Playwright smoke test (`tests/e2e/smoke.spec.ts`) must pass with WebGL2 active, `window.__MTOWN_DEBUG__` mounted, 0 console/page errors, 0 HTTP >= 400 responses, and 0 external network requests.
