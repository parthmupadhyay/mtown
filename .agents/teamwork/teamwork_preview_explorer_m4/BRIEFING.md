# BRIEFING — 2026-11-28T18:24:00Z

## Mission
Specify exact implementation details for Milestone M4 (`src/vehicles/{VehicleDefinitions,VehicleController,VehicleInstancer,TrafficManager}.ts`) via read-only inspection of Rapier 0.21.0 `.d.ts`, `road_graph.json`, and existing codebase.

## 🔒 My Identity
- Archetype: Explorer (`teamwork_preview_explorer_m4`)
- Roles: Read-only Investigator, Synthesizer
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m4`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M4 Vehicles & Traffic

## 🔒 Key Constraints
- Read-only investigation — do NOT implement source code
- NEVER call `run_command`
- Use `view_file`, `grep_search`, `list_dir`, `find_by_name` only

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: 2026-11-28T18:24:00Z

## Investigation State
- **Explored paths**: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `src/core/types.ts`, `src/main.ts`, `package.json`, `tsconfig.json`, `vite.config.ts`, `scripts/build-osm-chunks.ts`, `public/map-chunks/{manifest,road_graph,seawall}.json`, `public/models/manifest.json`, `tests/e2e/smoke.spec.ts`, `survey_2/handoff.md`, `survey_3/handoff.md`, `node_modules/@dimforge/rapier3d-compat/dist/{control/ray_cast_vehicle_controller,dynamics/rigid_body,geometry/collider,geometry/interaction_groups,geometry/ray,pipeline/world,pipeline/query_pipeline,pipeline/event_queue,rapier_wasm3d,math}.d.ts`, `node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs`, `node_modules/@types/three/src/{objects/InstancedMesh,lights/SpotLight}.d.ts`, `node_modules/@types/three/examples/jsm/utils/BufferGeometryUtils.d.ts`
- **Key findings**:
  - `DynamicRayCastVehicleController` is in `dist/control/ray_cast_vehicle_controller.d.ts` (NOT `dist/dynamics/`).
  - `updateVehicle` directly takes `(dt, filterFlags?, filterGroups?, filterPredicate?)`; no `setFilterFlags` method exists.
  - `set setIndexForwardAxis(axis)` is a Rapier `.d.ts` setter typo (not `indexForwardAxis = ...`), while `indexUpAxis` has normal getter+setter.
  - `RigidBodyDesc` has `setCanSleep(false)`, `RigidBody` does NOT.
  - `wheelGroundObject(i)` must be guarded by `wheelIsInContact(i)` to avoid `bI.get(undefined)` returning handle 0.
  - `road_graph.json` has 537 nodes, 1048 directed edges, 1 SCC, left normal `(tz, -tx)` per `build-osm-chunks.ts`.
- **Unexplored areas**: None for M4 scope.

## Key Decisions Made
- Specify `-Z` forward vehicle physics via negative `engineForce` and negative `currentVehicleSpeed()` since Rapier `indexForwardAxis = 2` treats `+Z` as positive axis.
- Use `ColliderDesc.setDensity(0)` + `RigidBodyDesc.setAdditionalMassProperties(...)` for exact CoM lowering (crucial for `bus` and `rickshaw`).
- Hybrid `VehicleInstancer` (9 main + 5 shadow draw calls) with `group.visible = false` on procedural AI/Police vehicles and real `SpotLight`s strictly gated by `isPlayerControlled`.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m4/DISPATCH.md` — Dispatch log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m4/progress.md` — Liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m4/handoff.md` — Final 5-component report
