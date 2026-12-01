# M1 Reviewer 2 Handoff — OSM Pipeline & Generated Map Artifacts (`scaffold_and_map`)

**Verdict:** `REQUEST_CHANGES`  
**Overall Risk Assessment:** `MEDIUM` (Major geometric defect in 6 coastal chunks' `landPolygons` that directly impacts M3 `ShapeGeometry` / Rapier `trimesh` ground colliders, including `chunk_-1_-2.json` in the initial spawn 3×3 neighborhood; all other OSM pipeline invariants pass).

---

## 1. Observation

1. **Static Inspection of `scripts/build-osm-chunks.ts` (1,980 lines):**
   - **Offline / Zero Network Purity:** Lines 1–3 import only `node:fs`, `node:path`, `node:url`, and `../src/core/types.ts`. Lines 1568–1575 read `../data/marine-drive.osm.json` via `fs.readFileSync`. `grep_search` for `http` and `fetch` across `scripts/build-osm-chunks.ts` returned zero matches.
   - **Projection:** `src/core/types.ts:8–14, 29–33` defines `LAT0 = 18.9400`, `LON0 = 72.8230`, `EARTH_RADIUS_M = 6378137`, `projectLatLon(lat, lon)` returning `[(lon - LON0) * DEG_TO_RAD * R * COS_LAT0, -(lat - LAT0) * DEG_TO_RAD * R]`, matching `PROJECT.md:7–10`.
   - **Seawall & NCPA Smoothing (`buildSeawall`, lines 330–500):** Stitches ways `625655116[44..59]`, `1459343475`, `1459343476`, `625655113`, applies 3 Chaikin passes over NCPA window `[5624036476..486438506]`, Laplacian smoothing for angles `> 35°`, ~15m arc-length resampling, self-intersection relaxation/assertion on centerline, `+10m`, and `-4m` offsets, and unit normals `{ nx: tz, nz: -tx }`.
   - **Road Graph & SCC (`buildRoadGraphAndVisuals`, lines 558–850):** Adds `edge_chowpatty_turnaround` (`7384417484 -> 10277863431`), runs iterative Kosaraju two-pass SCC (`lines 760–816`), retains the largest SCC (`>= 25` nodes/edges).
   - **Buildings, Multipolygons, Landmarks & Height Clamping (`lines 1048–1234`):**
     - `resolveLandmarkOverride`: `way/358470268 -> air_india (105m)`, `way/753875938 -> trident (115m)`, `way/753875937 -> oberoi (70m)`, `rel/7432173 | way/511774434 | building=stadium -> wankhede (26m)`.
     - `resolveBuildingHeightAndColor` (`lines 1097–1103`): rejects anomalous `height` when `rawHeight > Math.max(25, levels * 6) || rawHeight < levels * 2`, falling back to `Math.max(4.0, levels * 3.5)`.
     - `buildBuildings` (`lines 1152–1203`): processes multipolygon relations, marks `consumedRelationWayIds`, ensures outer CCW (`signedArea2D >= 0`) and inner hole CW (`signedArea2D <= 0`).
   - **Liang-Barsky Clipping (`lines 1240–1323`):** Clips road and sidewalk polylines to `[cx*250, (cx+1)*250] × [cz*250, (cz+1)*250]`.
   - **Sutherland-Hodgman Land Clipping (`lines 1325–1560`):**
     - `cleanClippedRings` (`lines 1428–1442`) attempts to strip spikes via:
       ```ts
       if (dist2D(prev, next) < 1e-3 || dist2D(prev, curr) < 1e-4)
       ```
       This only removes exact `A -> B -> A` reversals (`dist2D(prev, next) < 1e-3`), **not** collinear 180° foldbacks (`A -> B -> C` where `A, B, C` are collinear on the same chunk boundary edge `x = x1` and `B -> C` doubles back over `A -> B`).

2. **Direct Inspection of Generated `public/map-chunks/*` Artifacts:**
   - `list_dir` confirmed 86 files (`manifest.json`, `road_graph.json`, `seawall.json`, `pedestrian_paths.json`, and 82 `chunk_<cx>_<cz>.json` files). Sea chunks such as `chunk_-4_0.json`, `chunk_-3_0.json`, `chunk_-2_0.json`, `chunk_-1_0.json`, `chunk_-1_1.json`, `chunk_-1_2.json` are absent (omitted).
   - `manifest.json`: `origin: { lat0: 18.94, lon0: 72.823, earthRadiusM: 6378137 }`, `chunkSize: 250`, `bounds: { minCx: -7, maxCx: 2, minCz: -8, maxCz: 7, minX: -1600, maxX: 750, minZ: -1850, maxZ: 2000 }`, `spawnPoint: { x: 52.13, y: 0, z: -249.21, yaw: 0 }`, `chunks.length: 82`, `stats: { roadNodeCount: 537, roadEdgeCount: 1048, seawallPointCount: 342, buildingCount: 857 }`.
   - `seawall.json`: 342 points; northern points have `isChowpatty: true` (`[-1535.57, -1686.96]` with `nx: 0.2845, nz: -0.9587`), straight Marine Drive points have `nx ≈ +1` (East/landward), NCPA corner (`[-530.72, 1630.08] .. [-469.97, 1626.96]`) is smoothly rounded with landward normals.
   - `road_graph.json`: contains `537` nodes and `1048` edges including `7384417484 -> 10277863431` (`edge_chowpatty_turnaround`, `length: 27.96`, `name: "Chowpatty Turnaround"`).
   - `pedestrian_paths.json`: non-empty `promenades` (35 points), `plazas` (2 rings), and `sidewalks`.
   - Landmarks & clamping verified directly in chunk JSONs:
     - `chunk_-1_4.json`: `way/358470268` (`landmarkId: "air_india"`, `height: 105`)
     - `chunk_-1_5.json`: `way/753875938` (`landmarkId: "trident"`, `height: 115`)
     - `chunk_-2_5.json`: `way/753875937` (`landmarkId: "oberoi"`, `height: 70`)
     - `chunk_1_0.json`: `rel/7432173` (`landmarkId: "wankhede"`, `height: 26`, `holes.length: 1`)
     - `chunk_1_4.json`: `way/353351896` (`height: 4`), `way/353351956` (`height: 7`), plus `rel/5273449`, `rel/5273453`, `rel/5337804` with holes.
   - **Confirmed Degenerate `landPolygons` Spikes in 6 Coastal Chunks:**
     - `chunk_-1_-2.json` (`x ∈ [-250, 0], z ∈ [-500, -250]`, **in initial spawn 3×3 grid around `(0, -1)`**):
       `landPolygons: [[[[0,-500],[0,-250],[0,-293.82],[-2.3,-299.12],...,[-92.02,-500]]]]`
       -> `[0, -500] -> [0, -250] -> [0, -293.82]` creates a **43.82m zero-width spike** along `x = 0` into the Arabian Sea section (`z ∈ [-293.82, -250]`).
     - `chunk_-1_3.json`: `[[0,1000],[-74.76,1000],...,[0,818.46],[0,750]]` -> **68.46m spike** `[0, 818.46] -> [0, 750] -> [0, 1000]`.
     - `chunk_-2_-4.json`: `[[-250,-1000],[-250,-750],[-250,-768.03],...]` -> **18.03m spike** `[-250, -1000] -> [-250, -750] -> [-250, -768.03]`.
     - `chunk_-2_5.json`: `[[-250,1500],...,[-250,1291.67],[-250,1250]]` -> **41.67m spike** `[-250, 1291.67] -> [-250, 1250] -> [-250, 1500]`.
     - `chunk_-3_-5.json`: `[[-500,-1250],[-500,-1000],[-500,-1098.78],...]` -> **98.78m spike** `[-500, -1250] -> [-500, -1000] -> [-500, -1098.78]`.
     - `chunk_-3_6.json`: `[[-500,1629.2],...,[-500,1590.47],[-500,1500]]` -> **90.47m spike** `[-500, 1590.47] -> [-500, 1500] -> [-500, 1629.2]`.

---

## 2. Logic Chain

1. `landDomain` (`scripts/build-osm-chunks.ts:1355–1361`) is a concave polygon bounded on the west/south by `seawall` and closed back on the north via `[1000, -2200]` and `[-2000, -2200]`.
2. Whenever `seawall` enters/exits a chunk across its eastern boundary `x = x1` without containing either eastern corner `(x1, z0)` or `(x1, z1)`, Sutherland-Hodgman plane 2 (`x <= x1`) clamps both the `z = -2200` northern cap and the seawall segment onto `x = x1`, producing a zero-width boundary seam along `x = x1`.
3. Subsequent clipping against `z >= z0` and `z <= z1` truncates that zero-width seam at `z0` or `z1`, producing three consecutive collinear vertices `prev -> curr -> next` on `x = x1` where `curr` is at `(x1, z0)` or `(x1, z1)` and the edge `curr -> next` folds back 180° over `prev -> curr`.
4. `cleanClippedRings` (`scripts/build-osm-chunks.ts:1428–1442`) only tests `dist2D(prev, next) < 1e-3`, so it fails to strip `curr` when `prev` and `next` are distinct points on `x = x1`.
5. Consequently, 6 coastal chunks (including `chunk_-1_-2.json`, which loads immediately at initial spawn `(52.13, 0, -249.21)`) emit non-simple `landPolygons` with self-overlapping 180° spikes up to 98.78m long along sea-adjacent borders. Feeding these rings into M3's `THREE.ShapeGeometry` (Earcut) and Rapier `ColliderDesc.trimesh` creates zero-area degenerate triangles and potential physics/contact anomalies.
6. `verifyEmittedMapArtifacts` (`lines 1956–1970`) only tested `chunk_0_0.json` and `chunk_1_0.json`, so this clipping bug passed verification undetected.

---

## 3. Quality Review & Adversarial Challenge Report

### Review Summary
**Verdict**: `REQUEST_CHANGES`

### Findings

#### [Major] Finding 1: Collinear 180° Foldback Spikes in `landPolygons` of 6 Coastal Chunks
- **What**: `cleanClippedRings` fails to remove 180° collinear foldbacks (`A -> B -> C` with `A, B, C` collinear on `x = x1` and `dot(B - A, C - B) < 0`), leaving zero-width spikes extending along sea-adjacent borders in `chunk_-1_-2.json`, `chunk_-1_3.json`, `chunk_-2_-4.json`, `chunk_-2_5.json`, `chunk_-3_-5.json`, and `chunk_-3_6.json`.
- **Where**: `scripts/build-osm-chunks.ts:1428–1442` (`cleanClippedRings`) and `scripts/build-osm-chunks.ts:1956–1970` (`verifyEmittedMapArtifacts` missing all-chunk `landPolygons` simplicity check).
- **Why**: `chunk_-1_-2.json` is loaded on boot in the 3×3 grid around `spawnPoint` (`chunk_0_-1`). Degenerate overlapping edges produce zero-area triangles in `THREE.ShapeUtils.triangulateShape` and Rapier `ColliderDesc.trimesh`.
- **Suggestion**:
  1. In `cleanClippedRings` (`scripts/build-osm-chunks.ts:1436`), also remove `curr` when `prev, curr, next` are collinear and `curr -> next` reverses direction (`Math.abs(orient2D(prev, curr, next)) < 1e-3 && (curr[0] - prev[0]) * (next[0] - curr[0]) + (curr[1] - prev[1]) * (next[1] - curr[1]) <= 0`), or strip all collinear intermediate vertices (`Math.abs(orient2D(prev, curr, next)) < 1e-4` when `dist2D(prev, next) >= 0`).
  2. In `verifyEmittedMapArtifacts`, iterate over **all** `manifest.chunks` and assert every `landPolygons` ring has `>= 3` vertices, `signedArea2D > 1.0`, zero self-intersections (`findSelfIntersectionIndex === -1`), and zero collinear 180° foldbacks.
  3. Re-run `npm run build-map` to regenerate `public/map-chunks/*`.

#### [Minor] Finding 2: Extrapolated West-Boundary Chunks (`chunk_-7_-8.json`, `chunk_-7_-7.json`) Beyond `PLAYABLE_BOUNDS.minX`
- **What**: `MIN_CX = -7` covers `x ∈ [-1750, -1500]` while `PLAYABLE_BOUNDS.minX = -1600` and `seawall.json` starts at `x = -1535.57`. Extrapolating `pWest` to `x = -2000` populates `chunk_-7_-8.json` and `chunk_-7_-7.json` with `landPolygons` and `0` buildings/roads.
- **Where**: `scripts/build-osm-chunks.ts:84, 1346–1349` and `public/map-chunks/chunk_-7_-8.json`, `chunk_-7_-7.json`.
- **Why**: Low impact (Malabar Hill landmass west of Chowpatty), harmless to chunk streaming, noted for completeness.

#### [Minor] Finding 3: Sea-Chunk Verification Guard Only Checks Existence Optionally
- **What**: `verifyEmittedMapArtifacts` line 1947 checks `if (fs.existsSync(... 'chunk_-4_0.json'))` instead of asserting sea chunks like `chunk_-4_0.json` and `chunk_-2_0.json` are absent or have `landPolygons.length === 0`.
- **Where**: `scripts/build-osm-chunks.ts:1947–1954`.
- **Suggestion**: Assert `!fs.existsSync(path.join(outDir, 'chunk_-4_0.json'))` (and `chunk_-2_0.json`) or verify `landPolygons.length === 0`.

### Verified Claims
- `build-osm-chunks.ts` reads only local `data/marine-drive.osm.json` (zero network calls) → verified via `view_file` + `grep_search` → **PASS**
- Exact projection (`LAT0 = 18.94`, `LON0 = 72.823`, `R = 6378137`) → verified in `src/core/types.ts` + `manifest.json` → **PASS**
- Kosaraju SCC + Chowpatty turnaround stitch (`7384417484 -> 10277863431`) → verified in `scripts/build-osm-chunks.ts` + `road_graph.json` (`537` nodes, `1048` edges) → **PASS**
- NCPA seawall smoothing & unit landward normals (+East/inland) → verified in `scripts/build-osm-chunks.ts` + `seawall.json` (342 pts) → **PASS**
- Multipolygon holes (`rel/7432173`, `rel/5273449`, `rel/5273453`, `rel/5337804`) → verified in `chunk_1_0.json`, `chunk_1_4.json` → **PASS**
- Landmark overrides (`air_india`, `trident`, `oberoi`, `wankhede`) & height clamping (`way/353351896`, `way/353351956`) → verified in `chunk_-1_4.json`, `chunk_-1_5.json`, `chunk_-2_5.json`, `chunk_1_0.json`, `chunk_1_4.json` → **PASS**
- Liang-Barsky road/sidewalk clipping & sea chunks excluded from `y=0` `landPolygons` → verified across 17 `chunk_*.json` files + `list_dir` → **PASS**
- Clean simple `landPolygons` on all coastal chunks → verified via `view_file` → **FAIL (6 coastal chunks have 180° collinear foldback spikes)**

### Adversarial Challenge Summary
- **Challenge 1 [High]:** Concave coastline clipping against axis-aligned chunk grid (`x <= x1`) creates zero-width boundary seams that fold back 180° when clipped by `z >= z0` / `z <= z1`. Confirmed in 6 coastal chunks (`chunk_-1_-2.json` through `chunk_-3_6.json`). Mitigation: strip collinear foldbacks in `cleanClippedRings` and assert simple non-foldback polygons for all chunks in `verifyEmittedMapArtifacts`.
- **Challenge 2 [Low]:** Multipolygon inner ring stitching (`scripts/build-osm-chunks.ts:1175–1184`) assumes single closed ways for `role === 'inner'` (unlike `stitchWayChainToClosedRing` used for `outer`). Verified all multipolygons in sampled chunks (`chunk_1_0.json`, `chunk_-1_4.json`, `chunk_1_4.json`) have valid closed holes; low risk unless OSM dataset changes.

---

## 4. Caveats

1. Per the critical review constraint (`NEVER call run_command`), I did not execute `npm run build-map`, `npx tsc --noEmit`, `npm run build`, or `npm test`; command exit codes are taken from the parent session's verified run at `2026-11-28T17:59:39Z`.
2. Direct `view_file` inspection covered `manifest.json`, `seawall.json`, `pedestrian_paths.json`, `road_graph.json` (head, middle, tail), and 17 of the 82 `chunk_*.json` files (specifically targeting landmarks, holes, clamped buildings, pure inland, pure sea-bordering, and every east-exit coastal boundary chunk).

---

## 5. Conclusion

The M1 offline OSM pipeline (`scripts/build-osm-chunks.ts`) and generated `public/map-chunks/*` artifacts are well-structured, offline-pure, schema-compliant with `src/core/types.ts`, and satisfy seawall smoothing, road SCC connectivity, landmarks, multipolygon holes, height clamping, and sea-chunk exclusion. However, `cleanClippedRings` leaves 180° collinear foldback spikes (up to 98.78m long) in the `landPolygons` of **6 coastal chunks**—including `chunk_-1_-2.json` in the spawn 3×3 grid—which will produce degenerate zero-area triangles in M3 ground meshes and Rapier trimesh colliders. I issue **`REQUEST_CHANGES`** to fix `cleanClippedRings`, expand `verifyEmittedMapArtifacts` to validate all chunks' `landPolygons`, and regenerate `public/map-chunks/*`.

---

## 6. Verification Method

After updating `cleanClippedRings` and `verifyEmittedMapArtifacts` in `/Users/parth/code/mtown/scripts/build-osm-chunks.ts`:
1. Run `npm run build-map` — must exit `0` and pass all-chunk `landPolygons` simplicity + non-foldback checks.
2. Inspect regenerated `/Users/parth/code/mtown/public/map-chunks/chunk_-1_-2.json`, `chunk_-1_3.json`, `chunk_-2_-4.json`, `chunk_-2_5.json`, `chunk_-3_-5.json`, and `chunk_-3_6.json` to confirm the collinear spikes (`[0,-250]`, `[0,750]`, `[-250,-750]`, `[-250,1250]`, `[-500,-1000]`, `[-500,1500]`) are gone:
   - e.g. `chunk_-1_-2.json` `landPolygons` should contain `[[[0,-500],[0,-293.82],[-2.3,-299.12],...,[-92.02,-500]]]` (without `[0,-250]`).
3. Re-run `npx tsc --noEmit`, `npm run build`, and `npm test` — all must exit `0`.
