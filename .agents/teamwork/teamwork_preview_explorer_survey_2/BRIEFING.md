# BRIEFING — 2026-11-28T17:24:30Z

## Mission
Survey and specify requirements, constraints, dependencies, draw-call budget architecture (<150 calls), and module contracts for Core Engine, Coastline/World Streaming, Queen's Necklace Day/Sunset/Night cycle, and AssetLoader.

## 🔒 My Identity
- Archetype: Explorer (`teamwork_preview_explorer_survey_2`)
- Roles: Investigation, Synthesis
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: Survey

## 🔒 Key Constraints
- Read-only investigation — do NOT implement project source code
- Write only to `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2`
- Zero external network calls at runtime; `strict: true` TS; `< 150` GPU draw calls under full active sim
- Produce `progress.md` and `handoff.md`, then report via `send_message` to `50d663e7-5f96-4b6f-9240-a511a479f0d2`

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: 2026-11-28T17:24:30Z

## Investigation State
- **Explored paths**:
  - `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`
  - `/Users/parth/Downloads/mumbai_sandbox_multi_agent_blueprint.md`
  - `/Users/parth/code/mtown/data/marine-drive.osm.json`
- **Key findings**:
  - Repo is greenfield (`ORIGINAL_REQUEST.md` + `data/marine-drive.osm.json` only); Node v24.21.0 & npm 11.19.0 available.
  - OSM dataset has 9,604 elements (7,864 nodes, 1,715 ways, 25 relations); bounds lat `18.9211–18.9628`, lon `72.7938–72.8298`.
  - Coastline consists of 4 chained `natural=coastline` ways (`625655116`, `1459343475`, `1459343476`, `625655113`).
  - Landmarks in OSM have specific quirks: `Air-India Building` (way 358470268) & `Trident, Nariman-Point` (way 753875938) lack `levels`/`height`; Wankhede Stadium is tagged `building=stadium` (way 511774434 / relation 7432173) without `"Wankhede"` in `name`; some buildings have conflicting `levels`/`height` tags.
  - Naive 40+ vehicles with 4 separated wheel meshes each would consume >200 draw calls alone (exceeding `<150` limit, especially with shadow pass doubling). Hybrid `VehicleInstancer` + chunk material merging keeps total calls ~85–115.
  - `AssetLoader` needs manifest + GLB magic-header check to prevent Vite SPA HTML fallback parse errors and 404 noise.
- **Unexplored areas**: None within read-only survey scope.

## Key Decisions Made
- Recommend `@dimforge/rapier3d-compat` (inlined base64 WASM) + manifest-gated `AssetLoader` to guarantee zero runtime network errors/external calls.
- Recommend `VehicleInstancer` (`InstancedMesh`es synced from `AssetLoader` group/wheel transforms) + merged chunk geometry (max 4–5 shared materials/chunk) + bounded land ground collider stopping at seawall spline.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2/DISPATCH.md` — Dispatch message log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2/BRIEFING.md` — Persistent situational briefing
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2/progress.md` — Liveness heartbeat & progress
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2/handoff.md` — Comprehensive survey handoff report (next)
