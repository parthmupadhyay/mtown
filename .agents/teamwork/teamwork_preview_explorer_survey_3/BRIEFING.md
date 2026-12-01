# BRIEFING — 2026-11-28T17:22:55Z

## Mission
Survey requirements, edge cases, dependencies, and interface contracts for R3 (Vehicles & Traffic AI), R4 (On-Foot, Hijacking & Promenade Crowds), R5 (Weapons, Explosions, 5-Star Police Pursuit & HUD), and Automated E2E Testability (`window.__MTOWN_DEBUG__`).

## 🔒 My Identity
- Archetype: Explorer (Survey Explorer 3)
- Roles: Investigation, Synthesis
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_3`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: Survey

## 🔒 Key Constraints
- Read-only investigation — do NOT implement source code
- Write only to `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_3/`
- Note: `/Users/parth/Downloads/mumbai_sandbox_multi_agent_blueprint.md` was denied by system permission check; do not attempt to bypass or re-read it. Rely on `ORIGINAL_REQUEST.md` and workspace files.

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: 2026-11-28T17:22:55Z

## Investigation State
- **Explored paths**: `/Users/parth/code/mtown`, `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`, `/Users/parth/code/mtown/data/marine-drive.osm.json` (lines 1-120, 420-465, 3735-3780, plus `highway`/`sidewalk`/`Marine Drive`/`promenade` grep searches)
- **Key findings**:
  - Marine Drive (`way 22846055`) is tagged `oneway: yes`, `lanes: 3`, `sidewalk:left: separate`; `Marine Drive Promenade` is `highway: pedestrian`, `area: yes`.
  - Un-instanced rendering of 40 vehicles with 3–4 separated wheels (~190+ draw calls) would breach `< 150` draw calls; AI traffic must batch chassis/wheels via `THREE.InstancedMesh` while keeping per-vehicle separated wheel transforms synced to Rapier.
  - Probing missing `public/models/*.glb` files via unguarded HTTP requests causes Chromium `404` console errors; `AssetLoader` must check a static `/models/manifest.json`.
  - Defined `window.__MTOWN_DEBUG__` telemetry & non-cheating E2E setup hooks (`teleportPlayerNearVehicle`, `placeObstacleAheadOfVehicle`, `moveVehicleToSea`, `aimCameraAt`).
- **Unexplored areas**: Exact installed `@dimforge/rapier3d-compat` method signatures (greenfield repo; verify during Milestone 1); external blueprint file denied by permission check.

## Key Decisions Made
- Structure `handoff.md` cleanly across R3, R4, R5, E2E Debug Telemetry Contract, cross-module dependencies (with R1/R2/AssetLoader), and draw-call budget (`< 150`).
- Recommend instanced AI traffic + instanced crowds + manifest-gated `AssetLoader` + AABB/door-proximity hijacking + camera-center hitscan raycasting.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_3/DISPATCH.md` — Recorded parent dispatch
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_3/progress.md` — Liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_3/BRIEFING.md` — Persistent working memory
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_3/handoff.md` — Complete Survey 3 5-component handoff report
