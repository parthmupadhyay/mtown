# BRIEFING — 2026-11-28T18:31:00Z

## Mission
Implement Milestone M4 (`vehicles_and_traffic`) across `src/vehicles/{VehicleDefinitions,VehicleController,VehicleInstancer,TrafficManager}.ts` strictly adhering to `src/core/types.ts`, Rapier `0.21.0`, Three.js `0.187.0`, and TypeScript `"strict": true` / `verbatimModuleSyntax: true`.

## 🔒 My Identity
- Archetype: worker
- Roles: implementer, qa
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m4`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M4 (`vehicles_and_traffic`)

## 🔒 Key Constraints
- NEVER call `run_command`. File tools only (`view_file`, `write_to_file`, `replace_file_content`, `grep_search`, `list_dir`).
- Exclusive Write Scope: ONLY `src/vehicles/{VehicleDefinitions,VehicleController,VehicleInstancer,TrafficManager}.ts` plus `.agents/teamwork/teamwork_preview_worker_m4/*`.
- Strict TypeScript (`strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`).
- Exact Rapier `0.21.0` APIs: `controller.indexUpAxis = 1; controller.setIndexForwardAxis = 2;`, `RigidBodyDesc.setCanSleep(false)`, `colliderDesc.setDensity(0)` with `setAdditionalMassProperties`, `maxSuspensionForce >= Math.max(25000, def.mass * 28)`, `updateVehicle(dt, QueryFilterFlags.EXCLUDE_SENSORS, WHEEL_FILTER_GROUPS, this.wheelFilterPredicate)`, `-Z` forward sign (`-effectiveThrottle * maxEngineForce` & `-currentVehicleSpeed()`), guard `wheelGroundObject(i)` with `wheelIsInContact(i)`.
- Zero heap allocations in `fixedUpdate()` and `update()`.
- `SpotLight` strictly ONLY when `isPlayerControlled === true && timeOfDay !== 'DAY'`.
- Unconditional `y < -1.2m` (`SPLASH_RESET_THRESHOLD_Y`) sea splash-reset across ALL active vehicles.

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: `2026-11-28T18:31:00Z`

## Task Summary
- **What to build**: `VehicleDefinitions.ts`, `VehicleController.ts`, `VehicleInstancer.ts`, `TrafficManager.ts`
- **Success criteria**: Full contract compliance (`IVehicleController`, `ITrafficManager`), exact Rapier 0.21.0 APIs, hybrid instancing (<15 draw calls), 44-slot pool (`>= 35` active AI vehicles), obstacle raycast braking + horn, >450m recycle, unconditional sea splash-reset, OBB hijack proximity, test obstacle & sea helpers, external vehicle registration for M5/M6.
- **Interface contracts**: `/Users/parth/code/mtown/src/core/types.ts`, `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m4/handoff.md`
- **Code layout**: `/Users/parth/code/mtown/PROJECT.md` § Code Layout

## Key Decisions Made
- Checked `types.ts`, `explorer_m2/handoff.md`, `explorer_m3/handoff.md`, `explorer_m4/handoff.md`, and `node_modules/@dimforge/rapier3d-compat` + `@types/three` declarations directly.
- `AssetLoader` bakes `rotateZ(Math.PI / 2)` into wheel `BufferGeometry`, so `asset.wheels[i].quaternion` cleanly represents `qSteer * qSpin`.
- Added `VehicleController.getRestSpawnHeight()` (`wheelRadius + suspensionRestLength + bodyColliderHalfH - 0.14`) and used it across initial spawn, relocation, and `resetToRoad()` so tall vehicles (e.g., 4.10m BEST bus) spawn cleanly at road wheel-contact without penetration.

## Change Tracker
- **Files modified**:
  - `src/vehicles/VehicleDefinitions.ts` — Locked specs, tints, wheel hardpoints, and stability tuning for `taxi`, `bus`, `rickshaw`, `sedan`, `police`.
  - `src/vehicles/VehicleController.ts` — `IVehicleController` implementation using Rapier 0.21.0 `DynamicRayCastVehicleController`, arcade drift, exclusive player `SpotLight`, damage/smoking/explosion, and wheel transform sync.
  - `src/vehicles/VehicleInstancer.ts` — Hybrid `InstancedMesh` batching (5 archetype bodies, 1 shared wheel mesh, 1 headlight lens, 1 ground beam cone, 1 alternating red/blue police lightbar).
  - `src/vehicles/TrafficManager.ts` — `ITrafficManager` implementation: 44-slot civilian pool, left-hand road graph nav, obstacle raycast braking + horn, >450m recycling, unconditional `y < -1.2m` sea splash-reset, OBB hijack proximity, test helpers, and external vehicle registration.
- **Build status**: Not run (`run_command` prohibited by dispatch constraint; static audit passed against `tsconfig.json` and `node_modules` `.d.ts`).
- **Pending issues**: Run `npm run typecheck`, `npm run build`, and `npm test` once M2/M3/M4 are integrated.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m4/DISPATCH.md` — Dispatch record
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m4/BRIEFING.md` — Persistent working memory
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m4/progress.md` — Heartbeat progress log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m4/handoff.md` — Final 5-component handoff report
