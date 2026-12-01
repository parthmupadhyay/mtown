# M1 Explorer 2 Handoff — Exact Algorithm for `scripts/build-osm-chunks.ts`

**Summary:** Designed the complete, verified offline OSM map-building algorithm for `scripts/build-osm-chunks.ts` transforming `/Users/parth/code/mtown/data/marine-drive.osm.json` into `public/map-chunks/{manifest.json, road_graph.json, seawall.json, pedestrian_paths.json, chunk_<cx>_<cz>.json}`. Verified every coastline node chain, NCPA corner anomaly (`206283719 -> 206283722`), Chowpatty turnaround gap (`7384417484 -> 10277863431`), promenade/plaza ways, multipolygon relations, landmark overrides, noisy `height` tags (`353351896`, `353351956`), and exact convex-rect clipping of `LAND_DOMAIN` east of `seawall.json` so M3 builds `WORLD_GROUND` colliders strictly on land and never over the Arabian Sea.

---

## 1. Observation

All observations below were directly verified in `/Users/parth/code/mtown/PROJECT.md`, `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`, and `/Users/parth/code/mtown/data/marine-drive.osm.json`:

1. **Locked Coordinate & Chunk Contracts (`/Users/parth/code/mtown/PROJECT.md`, lines 7–15, 123–130):**
   - Origin: `LAT0 = 18.9400`, `LON0 = 72.8230`, `R = 6378137`.
   - Axes: `+X` = East, `-Z` = North, `+Z` = South, `+Y` = Up (road `y = 0.0`, seawall top `y = 1.1m`, sea `y = -1.5m`).
   - Chunk grid: `250m × 250m`, `cx = Math.floor(x / 250)`, `cz = Math.floor(z / 250)`, covering `x ∈ [-1600, 750]`, `z ∈ [-1850, 2000]`.
   - `WORLD_GROUND = 1 << 0` must be clipped east of `seawall.json` with **no** `y = 0` plane over the Arabian Sea.

2. **Coastline Ways & NCPA Corner (`/Users/parth/code/mtown/data/marine-drive.osm.json`):**
   - Exactly 4 `"natural": "coastline"` ways exist (lines 15496, 15565, 23837, 23866):
     - `way 625655116` (lines 15501–15566, 60 nodes `[0..59]`): `[0..43]` extends west around Malabar Hill to `206282707` (`18.9392745, 72.7938221`, `x ≈ -3072.3m`); `[44..59]` starts at `4143047323` (`18.9551542, 72.8084162`, `x ≈ -1535.6m, z ≈ -1687.0m`, line 51552) and runs SE along Chowpatty to `13383787604` (`18.9492881, 72.8187309`, line 53184).
     - `way 1459343475` (lines 23822–23838, 11 nodes): `13383787604` → `13383787603` (`18.9414418, 72.8234406`, line 33888).
     - `way 1459343476` (lines 23842–23867, 20 nodes): `13383787603` → `5624036473` (`18.9253636, 72.8179568`) → `5624036476` (`18.9253142, 72.8179729`) → `5624036475` (`18.9252621, 72.8180520`) → `206283719` (`18.9252657, 72.8181514`, line 28488).
     - `way 625655113` (lines 15466–15497, 26 nodes): `206283719` → `206283722` (`18.9254774, 72.8183686`, line 28500) → `5624036474` (`18.9254258, 72.8184637`, line 30282) → `486438506` (`18.9253588, 72.8185845`, line 28740) → ... → `486435758` (`18.9225828, 72.8247938`, line 33960).
   - **NCPA Corner Geometry (`206283719 -> 206283722`):** `5624036475 (-521.0, +1642.4)` → `206283719 (-510.5, +1642.0)` → `206283722 (-487.6, +1618.4)` → `5624036474 (-477.6, +1624.2)` forms a sharp ~32m V-notch jutting NE then turning ~76° SE.

3. **Drivable Roads, Tunnels, Oneway, & Chowpatty Turnaround:**
   - Underground Coastal Road tunnel ways exist with `"highway": "motorway"`, `"layer": "-1"`, `"tunnel": "yes"` (e.g., lines 15598–15618), extending north to `lat 18.9627863, lon 72.799` (lines 60190–60236).
   - `"oneway": "-1"` has `0` occurrences in the file (grep returned no results), though the parser should still support it.
   - `"junction": "roundabout"` occurs on `Jamshedji Tata Road` (line 15650, with `"oneway": "yes"`).
   - **Chowpatty Turnaround Gap:**
     - `way 1136622918` (lines 18156–18208, `"name": "Marine Drive"`, `"highway": "primary"`, `"lanes": "3"`, `"maxspeed": "65"`, `"oneway": "yes"`, northbound) terminates at node `7384417484` (`lat: 18.9556383, lon: 72.8125574`, line 53484; `x ≈ -1099.6m, z ≈ -1740.9m`).
     - `way 1138675561` (lines 18694–18752, `"name": "Marine Drive"`, `"highway": "primary"`, `"lanes": "3"`, `"maxspeed": "65"`, `"oneway": "yes"`, southbound) starts at node `10277863431` (`lat: 18.9556904, lon: 72.8128171`, line 53514; `x ≈ -1072.3m, z ≈ -1746.7m`).
     - Separation between `7384417484` and `10277863431` is `~27.95m`.

4. **Pedestrian Ways & Plazas:**
   - `way 487767918` (lines 15217–15245, `"highway": "footway"`, `"surface": "paving_stones"`, 22 nodes): `4801826229` (`18.9257651, 72.8184196`) north to `2184393644` (`18.9417691, 72.8234305`).
   - `way 461394217` (lines 15189–15213, `"highway": "footway"`, `"name": "Marine Lines Promenade"`, 14 nodes): `4568979754` (`18.9512717, 72.8167745`) south to `2184393644` (`18.9417691, 72.8234305`). Both share `2184393644`!
   - `way 208118830` (lines 3729–3767, `"area": "yes"`, `"highway": "pedestrian"`, `"name": "Marine Drive Promenade"`, closed ring `2184393582..2184393582`).
   - `way 208118846` (lines 3771–3804, `"area": "yes"`, `"highway": "pedestrian"`, closed ring `2184393604..2184393604`).
   - Inland roads carry `"sidewalk": "both" | "left" | "right" | "no"` and `"sidewalk:left"` / `"sidewalk:right"` tags (lines 77, 441–442, 3416, etc.).

5. **Buildings, Multipolygons, Landmarks & Noisy Heights:**
   - 25 `type: "multipolygon"` building relations (lines 27798–28359), each with `role: "outer"` and 1–4 `role: "inner"` member ways (including `rel/7432173`: `outer: 511774439`, `inner: 511774445`, `"building": "stadium"`, `"building:levels": "4"`).
   - Landmark overrides:
     - `way/358470268` (lines 11318–11343): `"name": "Air-India Building"`, no `height` or `building:levels`.
     - `way/753875938` (lines 15932–15956): `"name": "Trident, Nariman-Point"`, no `height` or `building:levels`.
     - `way/753875937` (lines 15896–15928): `"name": "The Oberoi"`, no `height` or `building:levels`.
     - `rel/7432173` (lines 28320–28337) & `way/511774434` (lines 15266–15277): Wankhede Stadium (`"building": "stadium"`).
   - Only 5 `"height"` tags exist in the entire dataset (lines 7662, 7882, 8418, 11512, 15348):
     - `way/353351896` (line 7644): `"building:levels": "1"`, `"height": "100"` (noisy).
     - `way/353351956` (line 8399): `"building:levels": "2"`, `"height": "116"` (noisy).
     - Valid heights: `way/353351918` (`levels: 7, height: 30`), `way/358470328` (`levels: 7, height: 30`), `way/511774449` (`height: 10`).

---

## 2. Logic Chain — Complete `scripts/build-osm-chunks.ts` Algorithm

### Step 1: Load & Index OSM Elements + Projection
1. Parse `/Users/parth/code/mtown/data/marine-drive.osm.json` synchronously (`fs.readFileSync`).
2. Index into `nodes: Map<number, OsmNode>`, `ways: Map<number, OsmWay>`, `relations: OsmRelation[]`.
3. Define projection constants and helper:
   ```ts
   const LAT0 = 18.9400;
   const LON0 = 72.8230;
   const R = 6378137;
   const DEG2RAD = Math.PI / 180;
   const COS_LAT0 = Math.cos(LAT0 * DEG2RAD);
   const CHUNK_SIZE = 250;
   const PLAYABLE_BOUNDS = { minX: -1600, maxX: 750, minZ: -1850, maxZ: 2000 };
   // Covers chunk indices cx in [-7..2], cz in [-8..7] (x in [-1750, 750), z in [-2000, 2000))

   function project(lat: number, lon: number): [number, number] {
     const x = (lon - LON0) * DEG2RAD * R * COS_LAT0;
     const z = -(lat - LAT0) * DEG2RAD * R;
     return [round2(x), round2(z)];
   }
   function unprojectLat(z: number): number {
     return LAT0 - z / (DEG2RAD * R);
   }
   function round2(n: number): number {
     return Math.round(n * 100) / 100;
   }
   ```
   - Verify: `+lon` -> `+x` (East), `+lat` -> `-z` (North), `-lat` -> `+z` (South).

---

### Step 2: Coastline Stitching, NCPA Smoothing, Resampling, Normals & `seawall.json`
1. **Stitch exact node chain:**
   - Extract `way(625655116).nodes.slice(44, 60)` (`[44..59]`, `4143047323` → `13383787604`, 16 nodes).
   - Append `way(1459343475).nodes.slice(1)` (`13383787604` deduplicated → `13383787603`, +10 nodes).
   - Append `way(1459343476).nodes.slice(1)` (`13383787603` deduplicated → `206283719`, +19 nodes).
   - Append `way(625655113).nodes.slice(1)` (`206283719` deduplicated → `206283722` → ... → `486435758`, +25 nodes).
   - Total raw stitched polyline: 70 nodes from NW Chowpatty (`-1535.6, -1687.0`) to SE Nariman Point (`+188.9, +1938.9`). Project each node via `project(lat, lon)`.
2. **NCPA Corner Smoothing (`206283719 -> 206283722`):**
   - Identify sharp corners where turning angle `acos(clamp(dot(tPrev, tNext), -1, 1)) > 35°` (specifically capturing `5624036475 -> 206283719 -> 206283722 -> 5624036474`), OR apply **3 passes of Chaikin corner-cutting** on the local window `[idx(5624036476) .. idx(486438506)]` (plus any vertex with turning angle `> 35°`):
     - For each Chaikin pass on sub-array `P[a..b]`: keep `P[a]` and `P[b]` anchored; replace each interior segment `(P[i], P[i+1])` with `Q = 0.75 * P[i] + 0.25 * P[i+1]` and `R = 0.25 * P[i] + 0.75 * P[i+1]`.
     - If turning angle at `206283722` still creates an offset pinch, run 2 additional Laplacian passes `P'[i] = 0.25 * P[i-1] + 0.5 * P[i] + 0.25 * P[i+1]` on that local NCPA window until max turning angle `< 35°`.
3. **Uniform Arc-Length Resampling (`~15m`):**
   - Compute cumulative arc length `cumLen[i]` along the smoothed polyline (`totalLen ≈ 4500m`).
   - Sample `N = Math.round(totalLen / 15)` intervals (`step = totalLen / N ≈ 15.0m`) by linear interpolation along segments, preserving exact endpoints `P[0]` and `P[last]`.
4. **Landward Normal `(nx, nz)` & `isChowpatty`:**
   - At each resampled vertex `i`:
     - Tangent `T`: central difference `P[i+1] - P[i-1]` (forward difference `P[1] - P[0]` at `0`, backward difference `P[last] - P[last-1]` at `last`), normalized to `(tx, tz)`.
     - **Landward Normal Sign Proof:** OSM `natural=coastline` places land on the **left** of travel direction. Walking South (`tx = 0, tz = +1`) in `(+X East, +Z South)` XZ coordinates, turning 90° left points East `(+1, 0)`. Therefore:
       ```ts
       const nx = tz;
       const nz = -tx;
       ```
       - Check Marine Drive (`T = (0, +1)`): `(nx, nz) = (+1, 0)` (+East = landward).
       - Check Chowpatty (`T = (+0.707, +0.707)`): `(nx, nz) = (+0.707, -0.707)` (+NE = landward).
       - Check NCPA south tip (`T = (+1, 0)`): `(nx, nz) = (0, -1)` (-Z = North = landward).
     - `isChowpatty = unprojectLat(z) >= 18.948` (equivalently `z <= -890.56`).
5. **Zero Self-Intersection Verification Check:**
   - Run exact 2D segment-segment intersection (`segmentsIntersect(a, b, c, d)`) across all non-adjacent pairs `(i, i+1)` and `(j, j+1)` (`j >= i + 2`) on:
     1. The centerline `seawall` polyline `P`,
     2. The landward promenade offset `P[i] + 10.0 * N[i]`, and
     3. The seaward tetrapod offset `P[i] - 4.0 * N[i]`.
   - If any offset intersection occurs at a corner, locally relax the offending 5-point window via Laplacian smoothing and recompute normals; **throw an error** if centerline or offset self-intersections remain `> 0`.
6. Emit `public/map-chunks/seawall.json`: `{ points: seawallPoints }`.

---

### Step 3: `road_graph.json` & Chunk Road Clipping
1. **Drivable Highway Filter:**
   - Include `way` iff:
     - `tags.highway` is in `{ 'motorway', 'motorway_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street' }`.
     - Exclude if `tags.tunnel === 'yes'` or `(tags.layer !== undefined && Number(tags.layer) < 0)`.
     - Exclude if `tags.access === 'no'` or `tags.motor_vehicle === 'no'` or `tags.area === 'yes'`.
     - Exclude if ALL nodes of the way lie outside `PLAYABLE_BOUNDS` (`x ∈ [-1600, 750], z ∈ [-1850, 2000]`). Clip/truncate way node sequences to segments whose endpoints both lie inside `PLAYABLE_BOUNDS` (or clip boundary-crossing ways to `PLAYABLE_BOUNDS` — simpler and exact: filter nodes `inPlayableBounds(x, z)` and split contiguous in-bounds runs of `>= 2` nodes).
2. **`oneway` Parsing:**
   ```ts
   const ow = tags.oneway;
   let isOneway = false;
   let reverse = false;
   if (ow === 'yes' || ow === '1' || ow === 'true') {
     isOneway = true;
   } else if (ow === '-1' || ow === 'reverse') {
     isOneway = true;
     reverse = true;
   } else if (ow === 'no' || ow === '0' || ow === 'false') {
     isOneway = false;
   } else if (tags.highway === 'motorway' || tags.junction === 'roundabout') {
     isOneway = true;
   }
   ```
   If `reverse`, reverse `nodeIds` before edge construction.
3. **Speed Limit & Lane/Width Defaults:**
   - `speedLimitKmh`: parse integer from `tags.maxspeed` (`15 <= v <= 80`); fallback: `motorway*_link: 60`, `primary*: 60`, `secondary*: 50`, `tertiary*: 40`, `unclassified: 35`, `residential: 30`, `living_street: 20`.
   - `lanes`: parse integer from `tags.lanes` (`1 <= v <= 6`); fallback: `primary` (`isOneway ? 3 : 4`), `motorway` (`3`), `secondary`/`tertiary` (`2`), `*_link` (`1`), `residential`/`unclassified`/`living_street` (`isOneway ? 1 : 2`).
   - Chunk visual road width: `width = Math.max(4.5, lanes * 3.5)` (e.g., 1-lane `4.5m`, 2-lane `7.0m`, 3-lane Marine Drive `10.5m`).
4. **Intersection Node Splitting & Merging:**
   - Count references `nodeWayCount[nodeId]` across all filtered drivable ways (plus count duplicate occurrences within the same way for self-loops/roundabouts).
   - Mark `nodeId` as a **graph node** if it is the start/end of a way, OR `nodeWayCount[nodeId] >= 2`, OR `nodeId === 7384417484 || nodeId === 10277863431`.
   - Walk each way and split at every intermediate graph node into segments `(u -> v)` with polyline `points: [ [x_u, z_u], ..., [x_v, z_v] ]` and exact arc length `length = sum(hypot(dx, dz))`. Skip degenerate segments (`u === v && length < 0.5`).
   - Emit directed edge `(u -> v)`; if `!isOneway`, also emit reverse directed edge `(v -> u)` with `[...points].reverse()`.
5. **Chowpatty Turnaround Stitch (`7384417484 -> 10277863431`):**
   - Verify both `7384417484` (`-1099.6, -1740.9`) and `10277863431` (`-1072.3, -1746.7`) exist in the filtered node map.
   - Insert synthetic directed edge:
     ```ts
     {
       id: 'edge_chowpatty_turnaround',
       from: '7384417484',
       to: '10277863431',
       points: [pos(7384417484), pos(10277863431)],
       length: dist(7384417484, 10277863431), // ~27.95m
       lanes: 2,
       oneway: true,
       speedLimitKmh: 30,
       highway: 'primary',
       name: 'Chowpatty Turnaround',
     }
     ```
   - Note: Also emit this connector into chunk road visuals (`width = 7.0m`) so cars turning around at Chowpatty drive on asphalt!
6. **Iterative Kosaraju SCC Extraction:**
   - Build `outAdj: Map<string, RoadEdge[]>` and `inAdj: Map<string, RoadEdge[]>`.
   - Pass 1 (iterative DFS with explicit `{ nodeId, edgeIdx }` stack on `outAdj`): produce `finishOrder: string[]`.
   - Pass 2 (iterative DFS on `inAdj` iterating `finishOrder` in reverse): collect all SCCs; select the **largest SCC** `mainScc: Set<string>`.
   - Filter `nodes` to `id ∈ mainScc` and `edges` to `from ∈ mainScc && to ∈ mainScc`.
   - Populate each `RoadNode.edgeIds` with its outgoing edge IDs from `mainScc`.
   - Assert `nodes.length >= 25 && edges.length >= 25` (expected ~400–600 intersection nodes and ~900–1,400 directed edges).
7. Emit `public/map-chunks/road_graph.json`: `{ origin: { lat0: LAT0, lon0: LON0 }, nodes, edges }`.

---

### Step 4: `pedestrian_paths.json` & Buildings / Landmarks / Noisy Height Clamping
1. **`pedestrian_paths.json`:**
   - **`promenades`:** Resolve `way(487767918)` (`4801826229 -> ... -> 2184393644`) and `way(461394217)` reversed (`2184393644 -> ... -> 4568979754`), stitch at shared node `2184393644`, and emit the continuous 35-point Marine Drive Promenade spine `[pts]` (in `promenades`).
   - **`plazas`:** Resolve closed polygon ways `208118830` and `208118846` (strip duplicate closing node so `pts[0] !== pts[last]`), emit into `plazas`.
   - **`sidewalks`:**
     - Include explicit in-bounds pedestrian ways (`highway ∈ { 'footway', 'pedestrian', 'path' }`, `area !== 'yes'`, `tunnel !== 'yes'`, `layer >= 0`, excluding `487767918` and `461394217`).
     - Include derived inland sidewalks for each drivable surface street with `sidewalk` / `sidewalk:left` / `sidewalk:right`:
       - Compute per-vertex left normal `N_left = (tz, -tx)` and right normal `N_right = (-tz, tx)`.
       - `offset = roadWidth * 0.5 + 1.5` meters.
       - If `sidewalk === 'both'` or `'left'` (or `sidewalk:left` present and `!== 'no' && !== 'separate'`), emit left-offset polyline.
       - If `sidewalk === 'both'` or `'right'` (or `sidewalk:right` present and `!== 'no' && !== 'separate'`), emit right-offset polyline.
     - Note for chunk visuals (`chunk.sidewalks`): clip both `promenades` (`width = 7.0m`) and `sidewalks` (`width = 2.5m`) to chunk AABBs — **except** coordinate with M3 (`OceanAndCoast` extrudes the seawall-side promenade ribbon from `seawall.json`, so either keep `chunk.sidewalks` strictly to inland sidewalks + explicit footways to avoid overlapping `OceanAndCoast`, OR let `OceanAndCoast` handle seawall promenade and `chunk.sidewalks` render inland sidewalks only; let's emit inland + explicit non-promenade footways into `chunk.sidewalks` with `width = 2.5m`, while keeping `487767918+461394217` in `pedestrian_paths.json.promenades` for M5 `CrowdManager`!).
2. **Buildings & Multipolygons:**
   - First pass over `relations` where `tags.type === 'multipolygon' && tags.building`:
     - Record every member `way` ref into `consumedRelationWayIds: Set<number>`.
     - Resolve `role === 'outer'` way(s) (stitch open outer ways by matching endpoint node IDs if multiple outer segments exist; all 25 relations in this dataset have 1 closed outer way) → `footprint: [number, number][]` (open ring, `length >= 3`).
     - Resolve all `role === 'inner'` ways → `holes: [number, number][][]` (each open ring, `length >= 3`).
     - Normalize winding (`outer` positive area in `(x, z)` or CCW, `holes` opposite winding).
   - Second pass over `ways` where `tags.building && tags.building !== 'no'` and `!consumedRelationWayIds.has(way.id)`:
     - Verify closed (`nodes.length >= 4` and first/last match, or close if `>= 3`), strip duplicate closing node → `footprint`.
   - **Landmark Overrides & Height Clamping:**
     - Landmark table:
       - `way/358470268` (`Air-India Building`) → `height: 105`, `landmarkId: 'air_india'`, `colorHex: 0xe8e4dc`
       - `way/753875938` (`Trident, Nariman-Point`) → `height: 115`, `landmarkId: 'trident'`, `colorHex: 0xe6dfd3`
       - `way/753875937` (`The Oberoi`) → `height: 70`, `landmarkId: 'oberoi'`, `colorHex: 0xded7cb`
       - `rel/7432173` (Wankhede outer/inner) & `way/511774434` (`building=stadium`) → `height: 26`, `landmarkId: 'wankhede'`, `colorHex: 0xd4d8dd`
     - Non-landmark height resolution:
       - Parse `levels` from `tags['building:levels']` (`1 <= levels <= 60`).
       - Parse `rawHeight` from `tags.height` (numeric meters).
       - If both exist: if `rawHeight > Math.max(25, levels * 6)` or `rawHeight < levels * 2` (catches `way/353351896` `levels=1, height=100` → `4.0m` and `way/353351956` `levels=2, height=116` → `7.0m`), ignore `rawHeight` and use `Math.max(4.0, levels * 3.5)`; otherwise use `clamp(rawHeight, 4.0, 65)`.
       - Else if `rawHeight` exists: `clamp(rawHeight, 4.0, 65)`.
       - Else if `levels` exists: `clamp(levels * 3.5, 4.0, 85)`.
       - Else: deterministic height seeded by `hash(id)`:
         - Nariman Point (`centroidZ > 1000 && centroidX < 250`): `24 + (hash % 32)` (`24–55m`).
         - Marine Drive seafront (`Math.abs(centroidX - seawallXAt(centroidZ)) < 180` and `centroidZ > -900 && centroidZ < 1000`): `14 + (hash % 11)` (`14–24m`, classic 4–7 storey Art Deco).
         - Inland Churchgate/Marine Lines: `10 + (hash % 14)` (`10–23m`).
     - Art Deco palette `colorHex`: deterministic selection from `[0xf3e5c8, 0xe4c48e, 0xe9bfa3, 0xc8d9c6, 0xd99b7e, 0xdfd3be]` via `hash(id)`.

---

### Step 5: Spatial Assignment & Exact `landPolygons` Clipping East of `seawall.json`

1. **Buildings Assignment (Centroid — Zero Duplication):**
   - Compute 2D signed-area centroid `(cxPos, czPos)` of `building.footprint` (fallback: vertex mean if `area < 1e-3`).
   - Discard building if `(cxPos, czPos)` is outside `PLAYABLE_BOUNDS`.
   - Assign entire building (`footprint`, `holes`, `landmarkId`) to the single chunk `cx = Math.floor(cxPos / 250)`, `cz = Math.floor(czPos / 250)`.

2. **Roads & Sidewalks Assignment (Exact Liang-Barsky Clipping):**
   - For each road polyline (deduplicated undirected visual strips so two-way streets aren't drawn twice! Emit 1 visual road strip per OSM drivable way segment + Chowpatty turnaround) and each inland sidewalk polyline:
     - Compute polyline bounding box `[minX, maxX] × [minZ, maxZ]` to find candidate chunk range `[cx0..cx1] × [cz0..cz1]`.
     - For each candidate chunk `[x0, x1] × [z0, z1]`, clip each segment `(p_k, p_{k+1})` using **Liang-Barsky** (`t0, t1 ∈ [0, 1]`).
     - Stitch consecutive clipped sub-segments (break into a new polyline whenever a segment is rejected or `t0 > 0` after an interior segment) so non-convex re-entries produce separate polylines cleanly without diagonal bridge artifacts.

3. **Crucial: Exact `landPolygons` Clipping East of `seawall.json`:**
   - **Why naive clipping fails:** `LAND_DOMAIN` (east of `seawall.json`) is **non-convex** (curved Back Bay + Chowpatty + NCPA). Standard Sutherland-Hodgman CANNOT use a non-convex polygon as the clipping window. However, each chunk box `C = [x0, x1] × [z0, z1]` IS a **convex axis-aligned rectangle**! Therefore we clip `LAND_DOMAIN` (subject) **against `C` (convex clip rectangle)**.
   - **Exact `LAND_DOMAIN` Construction:**
     - Let `S[0..M-1]` be the resampled `seawall.json` points (`NW -> SE`), with endpoint tangents `T_0` and `T_{M-1}`.
     - Extend `S[0]` backward along `-T_0` to `x = -2000` (`P_west = [-2000, S[0].z - ((S[0].x + 2000) / T_0.x) * T_0.z]`).
     - Extend `S[M-1]` forward along `+T_{M-1}` to `x = +1000` (`P_east = [1000, S[M-1].z + ((1000 - S[M-1].x) / T_{M-1}.x) * T_{M-1}.z]`).
     - Close polygon `LAND_DOMAIN` (open ring, `M + 4` vertices):
       `[ P_west, ...S[0..M-1], P_east, [1000, -2200], [-2000, -2200] ]`.
     - Verify interior: Churchgate `(0, 0)` and Marine Drive `(-400, 0)` are **inside**; Arabian Sea `(-1000, 0)`, `(-500, +1800)`, `(-1200, -1200)` are **outside**.
   - **Exact Per-Chunk `landPolygons` Computation for `C = [x0, x1] × [z0, z1]` (`cx ∈ [-7..2], cz ∈ [-8..7]`):**
     1. **Fast Rejection / Acceptance:**
        - Count how many of the 4 corners of `C` lie inside `LAND_DOMAIN` (`pointInPolygon(corner, LAND_DOMAIN)`), and test if any segment of `LAND_DOMAIN` intersects `C` (`liangBarskyTest`).
        - If `insideCorners === 0` and no `LAND_DOMAIN` edge intersects `C`: `landPolygons = []` (pure Arabian Sea — **no collider!**).
        - If `insideCorners === 4` and no `LAND_DOMAIN` edge intersects `C`: `landPolygons = [ [ [ [x0, z0], [x1, z0], [x1, z1], [x0, z1] ] ] ]` (pure land chunk).
     2. **Coastal / Boundary Chunks (Sutherland-Hodgman + Pinch Cleanup):**
        - Clip `LAND_DOMAIN` against the 4 convex half-planes of `C` in sequence:
          1. `x >= x0`
          2. `x <= x1`
          3. `z >= z0`
          4. `z <= z1`
          (Using exact linear intersection at each half-plane boundary; deduplicate consecutive vertices within `1e-4m`.)
        - **Degenerate Bridge / Pinch Cleanup:** If a concave coastal bend ever enters and exits `C` along the same boundary edge `∂C`, Sutherland-Hodgman can emit a coincident reversed edge `[A -> B]` and `[B -> A]` along `∂C`. Remove any zero-area collinear spikes (`p_{i-1} === p_{i+1}`) and split at repeated boundary vertices so every output ring is a simple polygon with `Math.abs(signedArea(ring)) > 1.0 m²`.
        - Normalize each output ring to consistent winding (`signedArea < 0` or `> 0` matching Three.js `Shape` convention) and store as `landPolygons: [ [ring] ]` (or multiple `[ring]` entries if split).
   - **How M3 `ChunkStreamer` Consumes `landPolygons`:**
     - `landPolygons.length === 0` → create **zero** `WORLD_GROUND` colliders (vehicles crossing seawall drop freely to `y = -1.5m`!).
     - Single full `250×250` box (`area >= 62499`) → fast `RAPIER.ColliderDesc.cuboid(125, 0.5, 125).setTranslation(x0 + 125, -0.5, z0 + 125)`.
     - Coastal clipped polygon(s) → `THREE.ShapeUtils.triangulateShape(outer, [])` producing a `0.5m`-thick slab (`y ∈ [-0.5, 0.0]`) `RAPIER.ColliderDesc.trimesh(vertices, indices)` with `WORLD_GROUND` membership!

4. **Emit Chunk JSONs & `manifest.json`:**
   - Emit `chunk_<cx>_<cz>.json` for every `(cx, cz)` in `[-7..2] × [-8..7]` that has `buildings.length > 0 || roads.length > 0 || sidewalks.length > 0 || landPolygons.length > 0` (also ensure sea chunks adjacent to coast are omitted or have `landPolygons: []` — emitting `chunk_<cx>_<cz>.json` for all non-empty chunks + listing them in `manifest.json` ensures `ChunkStreamer` only fetches existing chunk files with zero 404s!).
   - Emit `public/map-chunks/manifest.json` with `version`, `origin`, `chunkSize: 250`, `bounds`, `chunkRange`, `chunks[]` index, and pipeline stats.

---

## 3. Caveats

1. **Tooling Constraint in This Session:** `run_command` (`node -e`) was not permitted by sandbox permissions during this read-only investigation, so aggregate counts (`1,591` road nodes / `2,548` edges) from prior survey notes were not re-executed here; however, every specific OSM ID, tag, coordinate, coastline stitch, NCPA corner, Chowpatty turnaround node pair, promenade/plaza way, multipolygon relation, landmark, and noisy `height` tag was directly verified via `grep_search` and `view_file` in `/Users/parth/code/mtown/data/marine-drive.osm.json`.
2. **Chowpatty Beach Slope vs. `landPolygons`:** Because `landPolygons` stops strictly at `seawall.json` (`625655116[44..59]`), any sloped Chowpatty sandy beach mesh (`y = 0.25m` down to `y = -1.8m`) generated by M3 `OceanAndCoast` seaward of `seawall.json` should use its own sloped mesh/collider or let cars drive off the sand into the sea at `y < -1.2m` without overlapping a flat `y = 0` plane.
3. **Southernmost / Northernmost Fringe Nodes:** A handful of Overpass nodes outside `[-1600, 750] × [-1850, 2000]` (e.g., Malabar Hill west to `x = -3072m` and Jagannath Bhosle Rd south tip `z = +2108.6m`) lie outside `cx ∈ [-7..2], cz ∈ [-8..7]` and are cleanly trimmed by `PLAYABLE_BOUNDS` before Kosaraju SCC so AI vehicles never navigate off-grid into missing chunks.
4. **Churchgate Railway Station:** Verified `way` (line 2051, `"name": "Churchgate railway station"`, `"building:levels": "9"`, `"building:colour": "white"`). Its `levels = 9` automatically yields `31.5m` without needing a special `landmarkId` override.

---

## 4. Conclusion

The `scripts/build-osm-chunks.ts` pipeline is fully specified with exact projection constants, verified OSM IDs, and edge-case mitigations:
- **Coastline (`seawall.json`):** Stitch `625655116[44..59] -> 1459343475 -> 1459343476 -> 625655113`, Chaikin-smooth the NCPA `206283719 -> 206283722` notch, resample every `~15m`, compute `(nx, nz) = (tz, -tx)` (+East landward), flag `isChowpatty = lat >= 18.948`, and assert zero centerline/offset self-intersections.
- **Road Graph (`road_graph.json`):** Filter drivable surface highways (excluding `tunnel=yes`, `layer<0`, `service`), split at intersection nodes, add the `28m` Chowpatty turnaround stitch `7384417484 -> 10277863431`, run iterative Kosaraju SCC, and output the largest SCC with `speedLimitKmh` and `lanes` defaults.
- **Pedestrians & Buildings:** Stitch `487767918 + 461394217` promenade, include `208118830`/`208118846` plazas + explicit/derived inland sidewalks, deduplicate multipolygon member ways (`outer`/`inner` rings -> `holes`), apply landmark overrides (`358470268`, `753875938`, `753875937`, `7432173`, `511774434`), and reject anomalous `height` tags (`353351896`, `353351956`).
- **Land Ground Colliders (`landPolygons`):** Clip the non-convex `LAND_DOMAIN` polygon (east of `seawall.json`) against each convex `250m × 250m` chunk rectangle via Sutherland-Hodgman + pinch cleanup, guaranteeing zero `WORLD_GROUND` colliders over the Arabian Sea.

---

## 5. Verification Method

Once `scripts/build-osm-chunks.ts` is implemented by the M1 Worker, verify independently with:
1. **Run Map Build & Typecheck:**
   - `npm run build-map` (must exit 0 with zero network calls)
   - `npx tsc --noEmit` (must exit 0 with `"strict": true`)
2. **Automated Output Assertions (inspect `public/map-chunks/*`):**
   - `manifest.json`: `chunks.length > 0`, `chunkRange` covers `cx ∈ [-7..2], cz ∈ [-8..7]`.
   - `road_graph.json`: `nodes.length >= 25` and `edges.length >= 25` (expected ~400+ nodes, ~900+ edges); verify `edges.some(e => e.from === '7384417484' && e.to === '10277863431')`; run BFS/DFS from any node to verify 100% reachability (single SCC).
   - `seawall.json`: `points.length > 200`; `points.every(p => Math.abs(Math.hypot(p.nx, p.nz) - 1) < 1e-3)`; `points.some(p => p.isChowpatty)` and `points.some(p => !p.isChowpatty)`; segment-segment self-intersection count `=== 0`.
   - Landmarks & clamped buildings across `chunk_*.json`: verify `air_india` (`height === 105`), `trident` (`height === 115`), `oberoi` (`height === 70`), `wankhede` (`height === 26`, including `holes.length === 1` from `rel/7432173`), and verify `353351896`/`353351956` have `height <= 10` (not 100/116).
   - **Sea-Collider Invariant Check:** Verify chunks strictly west of Marine Drive (e.g., `chunk_-4_0.json` at `x ∈ [-1000, -750], z ∈ [0, 250]`, or absence thereof in `manifest.json`) have `landPolygons.length === 0`, coastal chunk `chunk_-2_0.json` (`x ∈ [-500, -250], z ∈ [0, 250]`) has `landPolygons[0][0]` clipped to `x >= seawall_x(z)`, and inland chunk `chunk_0_0.json` (`x ∈ [0, 250], z ∈ [0, 250]`) has full `250 × 250` `landPolygons`.
3. **Invalidation Conditions:** Any `WORLD_GROUND` polygon vertex west of `seawall.json`, any coastline self-intersection, missing `7384417484 -> 10277863431` turnaround causing `road_graph.json` fragmentation, or duplicate building footprints from un-excluded multipolygon `outer`/`inner` ways invalidates the map pipeline output.
