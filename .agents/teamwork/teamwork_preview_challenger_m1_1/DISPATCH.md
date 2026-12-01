## 2026-11-28T18:00:24Z

Sender: 50d663e7-5f96-4b6f-9240-a511a479f0d2 (parent)
Priority: MESSAGE_PRIORITY_HIGH

You are M1 Challenger 1 (`teamwork_preview_challenger_m1_1`) for Milestone M1 (`scaffold_and_map`).
Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_challenger_m1_1`
Project root: `/Users/parth/code/mtown`

CRITICAL CONSTRAINT: **NEVER call `run_command`**. Perform adversarial static & generated-artifact verification using `view_file`, `grep_search`, `list_dir`, `find_by_name`.

MANDATORY READS:
- `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`
- `/Users/parth/code/mtown/PROJECT.md`

VERIFIED COMMAND RESULTS (executed by parent session at 2026-11-28T17:59:39Z):
- `npm run build-map` -> `[verify-map] OK: SCC=537/537, turnaround=true, seawallSelfIntersections=0, landmarks=oberoi,air_india,trident,wankhede, wankhedeHoles=1, coastalArea=40408.01, inlandArea=62500` (EXIT=0)
- `npx tsc --noEmit`, `npm run build`, `npm test` -> EXIT=0

Your Adversarial Challenge (Map Data Edge Cases & Downstream Compatibility):
Challenge `scripts/build-osm-chunks.ts` and `public/map-chunks/*` for hidden bugs that could break M2–M6:
1. Check `seawall.json` coordinates & normals at Chowpatty, mid Marine Drive, and NCPA tip (`206283719 -> 206283722`), ensuring normals never flip seaward and `isChowpatty` covers the northern beach arc.
2. Check `road_graph.json` (`spawnPoint` in `manifest.json`, `oneway` directions, `lanes`, `points` ordering vs `from -> to` node positions, edge lengths > 0, no disconnected subgraphs).
3. Check `chunk_*.json` `landPolygons` on coastal chunks (e.g., `chunk_0_0.json`, `chunk_-1_4.json`, `chunk_-4_0.json`) and check `pedestrian_paths.json` continuity so M3 `ChunkStreamer`, M4 `TrafficManager`, and M5 `CrowdManager` won't hit degenerate polygons or missing nodes.

Deliverables:
- Write `progress.md` and `handoff.md` (with explicit Verdict: `APPROVE` or `REQUEST_CHANGES` / `REJECT`) in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_challenger_m1_1/`.
- Send verdict + `handoff.md` path to `50d663e7-5f96-4b6f-9240-a511a479f0d2`.
