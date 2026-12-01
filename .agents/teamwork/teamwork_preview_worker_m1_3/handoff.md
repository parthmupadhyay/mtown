# M1 Remediation Worker Handoff (`teamwork_preview_worker_m1_3`)

**Status:** All code and configuration edits complete; ready for parent execution of `npm run build-map && npm run typecheck && npx tsc --noEmit && npm run build && npm test`.

---

## 1. Observation

All target files were inspected via `view_file` and modified strictly within the exclusive write scope (zero `run_command` calls):

1. **`/Users/parth/code/mtown/scripts/build-osm-chunks.ts`**:
   - **Lines 263–302:** Added `findRingSelfIntersectionIndex(ring)` (checks all non-adjacent edge pairs including the closing edge `(n - 1) -> 0`), `distToSegment2D(p, a, b)`, and `distToPolygonBoundary2D(p, poly)`.
   - **Lines 1020–1021 (`buildPedestrianPaths`):** Added `const filteredSidewalks = sidewalks.filter((sw) => polylineLength(sw) >= 12);` and returned `{ promenades, plazas, sidewalks: filteredSidewalks }`.
   - **Lines 1090–1114 (`resolveLandmarkOverride` & `resolveBuildingHeightAndColor`):** Removed unused `tags` parameter and `tags.building === 'stadium'` match; restricted `landmarkId: 'wankhede'` strictly to `osmKey === 'rel/7432173' || osmKey === 'way/511774434'`.
   - **Lines 1451–1530 (`stripDegenerateVertices` & `cleanClippedRings`):** Extracted `stripDegenerateVertices`, which deduplicates consecutive vertices (`round2` + `dist2D <= 1e-4`), removes zero-area spikes (`dist2D(prev, next) < 1e-3 || dist2D(prev, curr) < 1e-4`), strips 180° collinear reversing spikes (`Math.abs(orient2D(prev, curr, next)) < 1e-4 && dot <= 0`), and strips axis-aligned collinear intermediate points (`Math.abs(prev[0] - curr[0]) < 1e-6 && Math.abs(curr[0] - next[0]) < 1e-6` or same on `z` when `cross < 1e-4`). `cleanClippedRings` also re-runs `stripDegenerateVertices` on every split ring after pinch-splitting.
   - **Lines 1811–1874 (`spawnPoint`):** Tracked `spawnEdge` alongside `spawnNode` and computed `spawnYaw = round4(Math.atan2(-dx, -dz))` from the outgoing road segment (`p0 -> pNext`) at `spawnNode`.
   - **Lines 1898–2105 (`verifyEmittedMapArtifacts`):**
     - Verifies `pedPaths.sidewalks.length > 0` and every sidewalk has `polylineLength(sw) >= 12`.
     - Reconstructs `landDomain = buildLandDomainPolygon(seawall)` and iterates over **all** `manifest.chunks` checking:
       - Brabourne buildings (`way/28768699`, `way/207358969`) are NOT tagged `landmarkId === 'wankhede'`.
       - Every `landPolygons` ring has `ring.length >= 3`, `Math.abs(signedArea2D(ring)) > 1.0`, `findSelfIntersectionIndex(ring) === -1 && findRingSelfIntersectionIndex(ring) === -1`, zero collinear 180° foldback spikes (`cross < 1e-4 && dot <= 0`), and every vertex satisfies `pointInPolygon(curr, landDomain) || distToPolygonBoundary2D(curr, landDomain) <= 0.15`.
     - Asserts `!fs.existsSync(path.join(outDir, 'chunk_-4_0.json'))` and `!fs.existsSync(path.join(outDir, 'chunk_-2_0.json'))`.

2. **`/Users/parth/code/mtown/tsconfig.json`, `/Users/parth/code/mtown/tsconfig.node.json`, `/Users/parth/code/mtown/package.json`**:
   - **`tsconfig.json` (lines 1–21):** Removed `"erasableSyntaxOnly"` and `"node"` types; set `"types": ["vite/client"]` and `"include": ["src"]` while keeping `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"verbatimModuleSyntax": true`, `"allowImportingTsExtensions": true`, `"noEmit": true`.
   - **`tsconfig.node.json` (lines 1–15):** Created new config extending `./tsconfig.json` with `"erasableSyntaxOnly": true`, `"types": ["node"]`, and `"include": ["scripts", "tests", "vite.config.ts", "playwright.config.ts", "src/core/types.ts"]`.
   - **`package.json` (line 11):** Updated `"typecheck"` to `"tsc --noEmit && tsc -p tsconfig.node.json --noEmit"`.

3. **`/Users/parth/code/mtown/src/core/types.ts` & `/Users/parth/code/mtown/src/main.ts`**:
   - Verified against `/Users/parth/code/mtown/node_modules/@dimforge/rapier3d-compat/dist/pipeline/world.d.ts:405,418` and `dist/geometry/ray.d.ts:60,95` that `World.castRay` returns `RayColliderHit | null` and `World.castRayAndGetNormal` returns `RayColliderIntersection | null`, both exported by `RAPIER` via `dist/exports.d.ts:5`.
   - **`src/core/types.ts`**:
     - `IPhysicsWorld` (lines 278–300): added optional `solid?: boolean` to `castRay` and added `castRayAndGetNormal(origin, dir, maxToi, filterGroups, excludeCollider?, solid?): RAPIER.RayColliderIntersection | null`.
     - `IVehicleController` (lines 456–467): added `setControls(throttle, brake, steer, handbrake?)`, `setPlayerControlled(controlled)`, `getChassisCollider()`, and `getWheelTransforms(outPositions, outQuaternions)`.
     - `ICrowdManager` (lines 529–534): added `applyBulletImpact(collider, impulse, hitPoint, byPlayer?)`.
     - `MTownDebugState.world` (line 625): added `buildingMeshes: number`.
   - **`src/main.ts`**:
     - Line 28: initialized `buildingMeshes: 0`.
     - Line 100: set `canvas.dataset.webglReady = gl ? 'true' : 'false'` after `main.ts` obtains and clears the `webgl2` context.

4. **`/Users/parth/code/mtown/tests/e2e/smoke.spec.ts`**:
   - **Lines 25–36:** Tightened external request check using `new URL(url).origin !== 'http://127.0.0.1:4173'` (allowing only `data:` and `blob:` alongside `http://127.0.0.1:4173`).
   - **Lines 40–69:** Checked `canvas?.dataset.webglReady === 'true'` BEFORE calling `canvas.getContext('webgl2')`, and asserted `gl.getParameter(gl.COLOR_CLEAR_VALUE)` matches `[0.043, 0.063, 0.125, 1.0]` (`toBeCloseTo(..., 2)`).
   - **Lines 71–147:** Added `fetch('/map-chunks/pedestrian_paths.json')` and `fetch('/map-chunks/' + firstChunkEntry.file)` with status `200` and payload shape assertions (`promenades`, `plazas`, `sidewalks`, `cx`/`cz`, `buildings`/`roads`/`sidewalks`/`landPolygons`).

---

## 2. Logic Chain

1. **Collinear Spike Removal (`cleanClippedRings`)**: Tracing the 6 failing coastal polygons (`chunk_-1_-2` `[0,-250]`, `chunk_-1_3` `[0,750]`, `chunk_-2_-4` `[-250,-750]`, `chunk_-2_5` `[-250,1250]`, `chunk_-3_-5` `[-500,-1000]`, `chunk_-3_6` `[-500,1500]`) shows each spike is a `prev -> curr -> next` triplet on an `x = const` chunk boundary with `orient2D = 0` and `(curr - prev) · (next - curr) < 0`. Stripping triplets where `Math.abs(orient2D(prev, curr, next)) < 1e-4 && dot <= 0` (plus axis-aligned collinear intermediates) removes every spike vertex before and after pinch-splitting.
2. **Closed-Ring Verification (`verifyEmittedMapArtifacts`)**: Because `findSelfIntersectionIndex` was written for open polylines and omits the closing edge `(n - 1) -> 0`, adding `findRingSelfIntersectionIndex` guarantees closing-edge self-intersections (such as `chunk_-1_3`, `chunk_-2_5`, `chunk_-3_6` prior to the fix) are caught across all `manifest.chunks`. Allowing `distToPolygonBoundary2D <= 0.15` alongside `pointInPolygon` accommodates `round2` (`<= 0.0071m`) quantization on boundary intersections while still rejecting any seaward protrusion (`>= 10m`).
3. **Browser vs Node TS Split**: Separating `tsconfig.json` (`src/` + `vite/client`, no `erasableSyntaxOnly`) from `tsconfig.node.json` (`scripts`, `tests`, `vite.config.ts`, `playwright.config.ts`, `src/core/types.ts` + `node` types + `erasableSyntaxOnly: true`) prevents `@types/node` `NodeJS.Timeout` from polluting browser `src/` timer types while keeping Node `--experimental-strip-types` compatibility enforced for `scripts/`.
4. **WebGL2 False-Positive Elimination**: Checking `canvas.dataset.webglReady === 'true'` before calling `getContext('webgl2')` and verifying `COLOR_CLEAR_VALUE` ensures `smoke.spec.ts` cannot pass by lazily creating an uninitialized WebGL2 context itself.

---

## 3. Caveats

- Per the mandatory constraint (**NEVER call `run_command`**), no build, map generation, typecheck, or Playwright commands were executed in this subagent.
- Consequently, `/Users/parth/code/mtown/public/map-chunks/*` on disk still contains the pre-remediation generated JSONs until the parent session runs `npm run build-map`.

---

## 4. Conclusion

All M1 Review (`reviewer_m1_2`) and Challenger (`challenger_m1_1`, `challenger_m1_2`) findings have been remediated across `scripts/build-osm-chunks.ts`, `tsconfig.json`, `tsconfig.node.json`, `package.json`, `src/core/types.ts`, `src/main.ts`, and `tests/e2e/smoke.spec.ts`. Ready for parent verification and map regeneration.

---

## 5. Verification Method

Run in `/Users/parth/code/mtown`:
```bash
npm run build-map && npm run typecheck && npx tsc --noEmit && npm run build && npm test
```
Expected outcomes:
1. `npm run build-map` exits `0`, prints `yaw=` alongside `spawn=(...)`, and passes all-chunk `landPolygons`, Brabourne/Wankhede, sidewalk `>= 12m`, and missing `chunk_-4_0.json` / `chunk_-2_0.json` assertions.
2. Inspect regenerated `public/map-chunks/chunk_-1_-2.json`, `chunk_-1_3.json`, `chunk_-2_-4.json`, `chunk_-2_5.json`, `chunk_-3_-5.json`, `chunk_-3_6.json` to confirm `[0,-250]`, `[0,750]`, `[-250,-750]`, `[-250,1250]`, `[-500,-1000]`, `[-500,1500]` are absent.
3. `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit`), `npm run build`, and `npm test` all exit `0`.
4. **Invalidation condition**: Any non-zero exit code from the commands above or any `landPolygons` spike/self-intersection in `public/map-chunks/*.json`.
