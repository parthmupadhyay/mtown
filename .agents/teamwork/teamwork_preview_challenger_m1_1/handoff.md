# M1 Challenger 1 Handoff Report (`teamwork_preview_challenger_m1_1`)

**Verdict**: `REQUEST_CHANGES`
**Overall risk assessment**: **HIGH** (1 blocking geometry bug affecting 5 coastal chunks' `landPolygons`, plus 2 Medium downstream cautions and 1 Low polish note).

---

## 1. Observation

### A. Coastal `landPolygons` Degenerate Boundary Spikes (5 Chunks)
In `scripts/build-osm-chunks.ts`:
- `clipLandPolygonToChunk` (lines 1521–1559) clips the non-convex `landDomain` polygon sequentially against 4 half-planes (`x >= x0`, `x <= x1`, `z >= z0`, `z <= z1`) using `clipPolygonHalfPlane` (Sutherland-Hodgman, lines 1389–1412), then calls `cleanClippedRings` (lines 1414–1475).
- `cleanClippedRings` only removes adjacent `A -> B -> A` spikes where `dist2D(prev, next) < 1e-3` (line 1436) and splits pinches where `dist2D(ring[i], ring[j]) < 1e-3` (line 1455). It does **not** remove or split collinear boundary reversals `A -> B -> C` where `A`, `B`, `C` lie on the same clip boundary (`x = const`) and `B` protrudes beyond `A` into the sea.
- `verifyEmittedMapArtifacts` (lines 1946–1970) only validates `landPolygons` on `chunk_-4_0.json` (absent), `chunk_0_0.json`, and `chunk_1_0.json`.

Direct inspection of generated coastal `public/map-chunks/chunk_*.json` files reveals **5 coastal chunks** with zero-width, self-overlapping collinear spikes extending into the Arabian Sea:
1. `public/map-chunks/chunk_-3_6.json:1`:
   `"landPolygons":[[[[-500,1629.2],[-506.79,1635.64],[-520.41,1639.93],[-530.72,1630.08],[-522.03,1617.91],[-512.69,1606.14],[-503.27,1594.45],[-500,1590.47],[-500,1500]]]]`
   - Segment `[-500, 1590.47] -> [-500, 1500]` extends **90.47m** north along `x = -500` into the Arabian Sea (at `z = 1500`, `chunk_-2_5.json` shows the seawall is at `x = -424.83`, so `[-500, 1500]` is **75.17m seaward**), and closing edge `[-500, 1500] -> [-500, 1629.2]` folds 180° back over `[-500, 1590.47]`.
2. `public/map-chunks/chunk_-3_-5.json:1`:
   `"landPolygons":[[[[-500,-1250],[-500,-1000],[-500,-1098.78],[-509.15,-1110.54],...]]]`
   - Edge `[-500, -1250] -> [-500, -1000]` passes over `[-500, -1098.78]` and extends **98.78m** south along `x = -500` to `[-500, -1000]` (in `chunk_-2_-4.json`, the seawall at `z = -1000` is at `x = -421.41`, so `[-500, -1000]` is **78.59m seaward**), then `[-500, -1000] -> [-500, -1098.78]` folds 180° back over itself.
3. `public/map-chunks/chunk_-2_-4.json:1`:
   `"landPolygons":[[[[-250,-1000],[-250,-750],[-250,-768.03],[-255.28,-775.5],...]]]`
   - Edge `[-250, -1000] -> [-250, -750]` passes over `[-250, -768.03]` and extends **18.03m** south along `x = -250` to `[-250, -750]` (in `chunk_-1_-4.json`, seawall at `z = -750` is at `x = -237.27`, so **12.73m seaward**), then folds 180° back to `[-250, -768.03]`.
4. `public/map-chunks/chunk_-1_-2.json:1`:
   `"landPolygons":[[[[0,-500],[0,-250],[0,-293.82],[-2.3,-299.12],...]]]`
   - Edge `[0, -500] -> [0, -250]` passes over `[0, -293.82]` and extends **43.82m** south along `x = 0` to `[0, -250]` (in `chunk_0_-1.json`, seawall at `z = -250` is at `x = 16.89`, so **16.89m seaward**), then folds 180° back to `[0, -293.82]`.
5. `public/map-chunks/chunk_-1_3.json:1`:
   `"landPolygons":[[[[0,1000],[-74.76,1000],...,[-0.34,819.35],[0,818.46],[0,750]]]]`
   - Edge `[0, 818.46] -> [0, 750]` extends **68.46m** north along `x = 0` to `[0, 750]` (in `chunk_0_3.json`, seawall at `z = 750` is at `x = 23.26`, so **23.26m seaward**), then `[0, 750] -> [0, 1000]` folds 180° back over `[0, 818.46]`.

Clean coastal chunks verified without spikes: `chunk_0_0.json`, `chunk_0_-1.json`, `chunk_0_1.json`, `chunk_0_2.json`, `chunk_0_3.json`, `chunk_0_7.json`, `chunk_1_7.json`, `chunk_-1_-3.json`, `chunk_-1_-4.json`, `chunk_-1_4.json`, `chunk_-1_5.json`, `chunk_-2_5.json`, `chunk_-2_6.json`, `chunk_-2_7.json`, `chunk_-3_-6.json`, `chunk_-4_-6.json`, `chunk_-5_-7.json`, `chunk_-6_-7.json`, `chunk_-7_-7.json`, `chunk_-7_-8.json`. Sea chunk `chunk_-4_0.json` is correctly absent (`public/map-chunks` listing: 82 chunks + 4 metadata JSONs = 86 files, matching `manifest.json` `chunks.length = 82`).

### B. `seawall.json` Verification (Chowpatty, Mid Marine Drive, NCPA Tip)
- `scripts/build-osm-chunks.ts:267-282` (`computeSeawallNormals`): computes `nx = tz, nz = -tx` (left of directed OSM coastline in `+X` East / `+Z` South coordinates).
- **Chowpatty**: `wChowpatty` (`way 625655116[44..59]`, `4143047323` -> `13383787604` at `18.9492881, 72.8187309`, `z = -1033.95`) stitches seamlessly to `1459343475`. `isChowpatty: unprojectLat(z) >= 18.948` (`z <= -890.56`, `seawall.json:1`) is `true` for points 0..97 (`[-1535.57, -1686.96]` through `[-342.13, -898.03]`) and `false` from `[-333.28, -885.9]` southward. Normals rotate from `(0.2845, -0.9587)` to `(0.8014, -0.5982)` (all strictly landward).
- **Mid Marine Drive**: `z ∈ [-885.9, 1600]` normals stay `(nx > 0.76, nz ∈ [-0.58, +0.64])`, peaking at `x = 93.47, z = 259.39` with `(nx: 1, nz: -0.0052)` (inland `+X`).
- **NCPA Tip (`206283719 -> 206283722`)**:
  - In `data/marine-drive.osm.json:28488-28503`, `206283719` projects to `(-510.52, 1640.22)` and `206283722` projects to `(-487.65, 1616.65)` (heading NE along the east side of NCPA peninsula tip into Back Bay).
  - In `public/map-chunks/seawall.json:1`, the resampled smoothed NCPA tip points and `p + 10n` landward offsets are:
    - `(-530.72, 1630.08)`, `n = (0.9973, -0.0734)` -> `p + 10n = (-520.75, 1629.35)` (East, inside NCPA)
    - `(-520.41, 1639.93)`, `n = (0.2263, -0.9741)` -> `p + 10n = (-518.15, 1630.19)` (NNE, inside NCPA)
    - `(-506.79, 1635.64)`, `n = (-0.5121, -0.8589)` -> `p + 10n = (-511.91, 1627.05)` (NNW, inside NCPA)
    - `(-495.90, 1625.31)`, `n = (-0.5634, -0.8262)` -> `p + 10n = (-501.53, 1617.05)` (NNW, inside NCPA)
    - `(-482.92, 1619.36)`, `n = (0.0634, -0.9980)` -> `p + 10n = (-482.29, 1609.38)` (North, inside NCPA)
    - `(-469.97, 1626.96)`, `n = (0.5604, -0.8282)` -> `p + 10n = (-464.37, 1618.68)` (NNE, inland)
  - Normals never flip seaward.

### C. `road_graph.json` & `manifest.json` Verification
- `manifest.json:19-24`: `spawnPoint = { x: 52.13, y: 0, z: -249.21, yaw: 0 }` (node `13257254184` on northbound Marine Drive, `e_1444852905_932 -> 245654525 (42.86, -280.95)`, well inland of seawall `x ~ 17.5`). Note: road tangent is `dx = -9.27, dz = -31.74` (~16.3° west of `-Z`), while `yaw` is hardcoded to `0`.
- `road_graph.json`:
  - `grep_search` confirmed zero occurrences of `"length":0`, `"edgeIds":[]`, `"lanes":0`, `NaN`, or `null`.
  - All 537 nodes and 1048 edges form 1 SCC (`SCC=537/537` via Kosaraju + `edge_chowpatty_turnaround` `7384417484 -> 10277863431` of length `27.96m`).
  - `points` ordering matches `from -> to` node positions across forward, reversed (`_r`), and 2 valid loop-street self-edges (`13703033114` length `115.75m`, `14341182714` length `137.98m`).
  - Marine Drive `oneway: true` carriageways correctly implement Mumbai left-hand traffic: west/sea-side carriageway goes northbound (`-Z`: e.g., `e_1444852906_933` `z: 278.57 -> -249.21`, `e_1136622918_611` `z: -621.11 -> -1740.85`), east/land-side goes southbound (`+Z`: e.g., `e_1138675561_654` `z: -1746.65 -> -1078.88`, `e_1430000529_931` `z: -167.96 -> 285.85`).

### D. `pedestrian_paths.json` & Landmarks Verification
- `promenades`: 1 continuous stitched polyline (`487767918` + reversed `461394217` at `2184393644`) from `[-482.28, 1584.62]` to `[-655.5, -1254.76]` (~3.1km, ~10–16m landward of seawall). It ends at `z = -1254.76` before northern Chowpatty, while `sidewalks` includes `[[-1069.56,-1752.87], ..., [56.17,-308.07]]` along Chowpatty.
- `plazas`: 2 closed promenade plaza loops (`208118830`, `208118846`).
- `sidewalks`: contains unmerged raw OSM `footway`/`path` stubs as short as 2.0m–10.3m (e.g., `[[74.89,-717.71],[73.75,-716.03]]` = 2.0m; `[[455.89,460.35],[454.27,460.18],[452.22,460.53]]` = 3.7m; `[[280.06,-249.65],[284.05,-247.84]]` = 4.4m).
- **Landmark IDs (`scripts/build-osm-chunks.ts:1061-1067`)**: `tags.building === 'stadium'` assigns `"landmarkId": "wankhede"` not only to Wankhede Stadium (`rel/7432173` in `chunk_1_0.json`), but also to two Brabourne Stadium ways (`way/28768699` in `chunk_0_3.json` and `way/207358969` in `chunk_1_3.json`).

---

## 2. Logic Chain

1. Because `landDomain` is non-convex (concave along the Marine Drive curve and protruding at NCPA tip), sequential Sutherland-Hodgman half-plane clipping in `clipLandPolygonToChunk` (`scripts/build-osm-chunks.ts:1552-1556`) produces zero-width boundary bridges `A -> B -> C` along `x = cx * 250` / `x = (cx + 1) * 250` whenever `landDomain` crosses a vertical chunk edge twice outside `[z0, z1]` (Obs. A).
2. Because `cleanClippedRings` (`scripts/build-osm-chunks.ts:1414-1475`) only checks adjacent `A -> B -> A` reversals (`dist2D(prev, next) < 1e-3`) and identical vertices (`dist2D(ring[i], ring[j]) < 1e-3`), collinear `A -> B -> C` spikes survive intact into 5 coastal chunk JSONs (`chunk_-3_6.json`, `chunk_-3_-5.json`, `chunk_-2_-4.json`, `chunk_-1_-2.json`, `chunk_-1_3.json`) (Obs. A).
3. In M3 (`ChunkStreamer`) and M4 (`TrafficManager`), `landPolygons` drives clipped land mesh triangulation and `WORLD_GROUND` Rapier colliders (`PROJECT.md:15, 96, 114`):
   - Earcut / `THREE.ShapeUtils.triangulateShape` on self-overlapping collinear edges `A -> B -> C` emits degenerate zero-area triangles (risking Rapier `trimesh` warnings/NaN normals or rendering artifacts).
   - Any `convexHull` / AABB / vertex-based ground collider places `y = 0` ground up to **78.59m seaward** of the seawall (e.g., `[-500, 1500]` at NCPA, `[-500, -1000]` at Chowpatty, `[0, 750]` at mid-Marine Drive), breaking `NO y = 0 plane over Arabian Sea!` and sea splash-reset (`y < -1.2m`) (Obs. A).
4. Meanwhile, `seawall.json` (Obs. B) and `road_graph.json` (Obs. C) satisfy all geometric, normal, left-hand-traffic, and SCC invariants.
5. `pedestrian_paths.json` short sidewalk stubs and Brabourne Stadium's `"wankhede"` tag (Obs. D) are easily guardable downstream in M3/M5 (`b.id === 'rel/7432173'` for floodlights; `polylineLength >= 20` for ped spawning) and do not block on their own, whereas the 5 corrupt `landPolygons` in `public/map-chunks/` are directly consumed by M3 and should be fixed in M1 before M3 begins.

---

## 3. Caveats

- Per the dispatch constraint (**NEVER call `run_command`**), no scripts or runtime triangulation tests were executed in this session; all findings are derived from direct static inspection of `scripts/build-osm-chunks.ts`, `src/core/types.ts`, `data/marine-drive.osm.json`, and the generated files in `public/map-chunks/*`.
- Not every inland `chunk_*.json` file was opened individually (all 21+ coastal/border chunks around `seawall.json` were inspected, and all 5 chunks where `landDomain` crosses an X-boundary with a Z-exit were identified).

---

## 4. Conclusion

**Verdict: `REQUEST_CHANGES`**

### Required Fix Before M1 Approval (High)
1. **Fix collinear boundary spikes in `scripts/build-osm-chunks.ts` (`cleanClippedRings` / `clipLandPolygonToChunk`)** and regenerate `public/map-chunks/*`:
   - Strip collinear boundary spikes `prev -> curr -> next` where `|orient2D(prev, curr, next)| < 1e-5` and `(curr[0] - prev[0]) * (next[0] - curr[0]) + (curr[1] - prev[1]) * (next[1] - curr[1]) < 0`, and handle non-adjacent collinear edge overlaps (or use a non-convex polygon clipper).
   - Extend `verifyEmittedMapArtifacts` (`scripts/build-osm-chunks.ts:1946-1970`) to assert across **all** emitted chunks that every `landPolygons` ring has `findSelfIntersectionIndex(ring) === -1`, zero collinear reversing spikes, and all vertices inside/on `landDomain` (tolerance `<= 0.1m`).

### Recommended Downstream / Polish Items (Medium / Low)
2. **[Medium] Wankhede vs Brabourne (`scripts/build-osm-chunks.ts:1061-1067`)**: Restrict `landmarkId: 'wankhede'` to `rel/7432173` / `way/511774434` (or keep Brabourne separate as `brabourne` / untagged) so M3 doesn't mount Wankhede floodlights on Brabourne Stadium.
3. **[Medium] `pedestrian_paths.json` short sidewalk stubs**: Either filter/merge short footway stubs (`< 15m`) in `buildPedestrianPaths` or ensure M5 `CrowdManager` filters `sidewalks` by length before spawning pedestrians.
4. **[Low] `manifest.json` `spawnPoint.yaw`**: Compute `yaw` from the outgoing `spawnNode` road tangent (`~16.3°` west of `-Z` at `(52.13, -249.21)`) instead of hardcoding `0`.

---

## 5. Verification Method

After applying the fix in `scripts/build-osm-chunks.ts`:
1. Run `npm run build-map` (and `npx tsc --noEmit`, `npm run build`).
2. Inspect `landPolygons` in the 5 previously affected chunks to confirm the seaward spike vertices are gone:
   - `public/map-chunks/chunk_-3_6.json`: must NOT contain `[-500, 1500]`
   - `public/map-chunks/chunk_-3_-5.json`: must NOT contain `[-500, -1000]`
   - `public/map-chunks/chunk_-2_-4.json`: must NOT contain `[-250, -750]`
   - `public/map-chunks/chunk_-1_-2.json`: must NOT contain `[0, -250]`
   - `public/map-chunks/chunk_-1_3.json`: must NOT contain `[0, 750]`
3. **Invalidation condition**: If `findSelfIntersectionIndex(ring) !== -1` or any `landPolygons` vertex lies `> 0.1m` outside `landDomain` on any `chunk_*.json`, the fix is incomplete.
