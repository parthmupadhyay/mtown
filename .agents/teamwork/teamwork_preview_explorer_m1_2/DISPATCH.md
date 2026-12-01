## 2026-11-28T17:31:57Z

Sender: `50d663e7-5f96-4b6f-9240-a511a479f0d2`

You are M1 Explorer 2 (`teamwork_preview_explorer_m1_2`) for Milestone M1 (`scaffold_and_map`).
Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_2`
Project root: `/Users/parth/code/mtown`

MANDATORY READS:
- `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`
- `/Users/parth/code/mtown/PROJECT.md`

Your Mission (Read-Only Investigation):
Design the complete, exact algorithm for `scripts/build-osm-chunks.ts` reading `/Users/parth/code/mtown/data/marine-drive.osm.json` and producing `public/map-chunks/*`:
1. Projection & chunking (`LAT0 = 18.9400, LON0 = 72.8230, R = 6378137`, `+X` East, `-Z` North, `250m x 250m` grid). Verify exact handling of ways/polygons that cross chunk boundaries (assign by centroid or clip/split? Recommend assigning buildings by centroid to avoid duplicate building extrusions across chunks, while clipping/including roads & sidewalks in intersecting chunks, and computing land polygons clipped east of `seawall.json`!).
2. Exact coastline stitching & smoothing: verify exact node order of `625655116[44..59] -> 1459343475 -> 1459343476 -> 625655113`, NCPA corner smoothing (`206283719 -> 206283722`), resampling (~15m), landward normal `(nx, nz)` sign verification (+X East), `isChowpatty` (`lat >= 18.948`), and zero self-intersection check.
3. Exact `road_graph.json`: drivable highway filter (`motorway`, `primary`, `secondary`, `tertiary`, `residential`, `unclassified`, `living_street`, `*_link`, excluding `tunnel=yes`, `layer<0`, `service`), `oneway` parsing (`yes`/`1`/`true`/`-1`), Chowpatty turnaround stitch (`7384417484 -> 10277863431`), node merging at intersections, Kosaraju SCC extraction, speed limit & lane width defaults.
4. Exact `pedestrian_paths.json` & buildings/landmarks: `Way 487767918` + `Way 461394217` promenade, `Way 208118830`/`208118846` plazas, inland sidewalks; multipolygon `outer`/`inner` rings (`holes`), landmark overrides (`way/358470268` Air-India `105m`, `way/753875938` Trident `115m`, `way/753875937` Oberoi `70m`, `rel/7432173` & `way/511774434` Wankhede `26m`), and clamping noisy `height` tags (`353351896`, `353351956`).
5. **Crucial Check for Land Ground Colliders**: How should `build-osm-chunks.ts` compute `landPolygons` (or seawall boundary) for each chunk so M3's `ChunkStreamer` builds ground colliders ONLY on the land side (east of seawall) and NEVER over the Arabian Sea? Design the exact half-plane / polygon-clipping representation!

Deliverables:
- Write `progress.md` and `handoff.md` in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_2/`.
- Send concise summary + `handoff.md` path to `50d663e7-5f96-4b6f-9240-a511a479f0d2`.
