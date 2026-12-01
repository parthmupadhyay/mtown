# Soft Handoff — Project Orchestrator (`teamwork_preview_orchestrator_main` -> `gen2`)

**Type**: Soft Handoff (Succession at 16 / 16 cumulative subagent spawns)
**Parent / Sentinel Conversation ID**: `a48a999f-7ae1-4d8b-866b-6ff655f3c79c`
**Project Root**: `/Users/parth/code/mtown`

## Milestone State
| Milestone | Status | Notes |
|---|---|---|
| Survey (3 Explorers) | DONE | Mapped OSM dataset (`data/marine-drive.osm.json`), Core/World/AssetLoader, and Vehicles/Crowds/Combat/E2E contracts |
| `PROJECT.md` Decomposition | DONE | Locked projection (`LAT0=18.9400, LON0=72.8230`, `+X` East, `-Z` North, `+Y` Up), Feature Inventory `F1..F16`, M1..M7 + E2E Track |
| M1 (`scaffold_and_map`) | **DONE (Gate PASS)** | `npm run build-map && npm run typecheck && npx tsc --noEmit && npm run build && npm test` all `EXIT=0`; Reviewer `APPROVE` + Forensic Auditor `CLEAN`. 82 chunks, 537 road nodes, 1048 road edges, 342 seawall pts, 857 buildings, `spawn=(52.13, 0, -249.21, yaw=0.2842)` |
| E2E Testing Track | PLANNED | `TEST_INFRA.md`, Tiers 1–4 (`tests/e2e/` covering `F1..F16`, `>= 184` test cases), `TEST_READY.md` |
| M2 (`core_and_asset_loader`) | PLANNED | `src/core/{EventBus,InputManager,PhysicsWorld,Engine,AssetLoader}.ts`, `src/main.ts` |
| M3 (`world_and_coastline`) | PLANNED | `src/world/{ProceduralTextures,OceanAndCoast,PropsInstancer,ChunkStreamer}.ts` |
| M4 (`vehicles_and_traffic`) | PLANNED | `src/vehicles/{VehicleDefinitions,VehicleController,VehicleInstancer,TrafficManager}.ts` |
| M5 (`player_and_crowds`) | PLANNED | `src/entities/{CameraRig,PlayerController,RagdollSystem,CrowdManager}.ts` |
| M6 (`combat_police_and_hud`) | PLANNED | `src/combat/{ExplosionSystem,WeaponSystem,WantedSystem}.ts`, `src/ui/HUD.ts`, `src/game/GameApp.ts` |
| M7 (`final_e2e_and_hardening`) | PLANNED | Phase 1: pass 100% of E2E Tiers 1–4; Phase 2: Tier 5 white-box adversarial coverage hardening |

## Active Subagents
- None (`Pending subagents: none`). All 16 previous subagents have completed and are retired.

## CRITICAL OPERATING PROTOCOL (From Sentinel `a48a999f-7ae1-4d8b-866b-6ff655f3c79c`)
1. **NEVER let subagents call `run_command`**: Subagent `run_command` routes as unsandboxed and hits permission denials. Instruct EVERY Worker, Explorer, Reviewer, Challenger, Test Writer, Critic, and Auditor NEVER to call `run_command` and to use file/inspection tools only (`view_file`, `write_to_file`, `replace_file_content`, `grep_search`, `find_by_name`, `list_dir`).
2. **Batch command execution via Sentinel**: Whenever a wave is ready to compile, bundle, or run Playwright tests, send `a48a999f-7ae1-4d8b-866b-6ff655f3c79c` the batched command string (e.g., `npm run typecheck && npm run build && npm test`) and Sentinel will run it in `/Users/parth/code/mtown` via the parent session and return verbatim stdout/stderr.
3. **`teamwork_preview_orchestrator` is not in the subagent allowlist**: Execute Direct Iteration Loops yourself in waves (using `teamwork_preview_explorer`, `teamwork_preview_worker`, `teamwork_preview_test_writer`, `teamwork_preview_reviewer`, `teamwork_preview_challenger`, `teamwork_preview_auditor`).
4. **Do NOT run `npm install`**: `node_modules/` (31 packages) and Playwright Chromium (`chromium-1255`) are already installed.

## Pending Decisions & Constraints
- **Browser vs Node TS configs**: `tsconfig.json` is browser-only (`src/`, `types: ["vite/client"]`, no `erasableSyntaxOnly`), `tsconfig.node.json` is Node/tests/scripts (`types: ["node"]`, `erasableSyntaxOnly: true`). Run both via `npm run typecheck`.
- **Draw-Call Guardrail (`< 150`)**: Use `mergeGeometries` per shared material per chunk, `PropsInstancer` (`InstancedMesh`), Hybrid `VehicleInstancer` (`InstancedMesh` synced from separated wheel transforms), and instanced `CrowdManager` (`InstancedMesh`). Never attach `SpotLight`s to AI vehicles; limit `castShadow` to buildings, vehicle bodies, player, and pedestrians.
- **Zero Heap Allocations in 60Hz `update()` / `fixedUpdate()`**: Pre-allocate scratch `Vector3`/`Quaternion`/`Matrix4`/`Ray`.
- **Zero Console Errors / Zero External Requests**: `AssetLoader` gates `.glb` loads via `/models/manifest.json` + GLB magic header `0x46546C67` check.
- **Forensic Auditor Binary Veto**: Never advance a milestone without a `CLEAN` Forensic Auditor verdict.

## Remaining Work (Concrete Next Steps for Successor)
1. **Create your working directory** under `.agents/teamwork/teamwork_preview_orchestrator_gen2/`, read `ORIGINAL_REQUEST.md`, `PROJECT.md`, and this `handoff.md`, start a 10-min heartbeat cron, and update `BRIEFING.md` (`Current Parent: a48a999f-7ae1-4d8b-866b-6ff655f3c79c`).
2. **Launch Wave 1 (Parallel Authoring)**:
   - **Explorers / Design** (or directly if contracts in `src/core/types.ts` + Survey 2/3 handoffs are sufficient — follow Project Pattern: 3 Explorers for M2+M3+M4 wave or split cleanly):
     - **M2 (`core_and_asset_loader`)**: `src/core/{EventBus,InputManager,PhysicsWorld,Engine,AssetLoader}.ts`
     - **M3 (`world_and_coastline`)**: `src/world/{ProceduralTextures,OceanAndCoast,PropsInstancer,ChunkStreamer}.ts`
     - **M4 (`vehicles_and_traffic`)**: `src/vehicles/{VehicleDefinitions,VehicleController,VehicleInstancer,TrafficManager}.ts`
     - **E2E Testing Track**: `TEST_INFRA.md` + `tests/e2e/*` (`>= 184` opaque-box tests across Tiers 1–4 covering `F1..F16`) + `TEST_READY.md` (via `teamwork_preview_test_writer`).
   - Enforce strict disjoint file ownership per worker and full alignment with `src/core/types.ts`.
3. **Wire M5 (`player_and_crowds`) & M6 (`combat_police_and_hud` + `src/game/GameApp.ts` + `src/main.ts`)** in Wave 2, then batch `npm run typecheck && npm run build && npm test` via Sentinel `a48a999f-7ae1-4d8b-866b-6ff655f3c79c`.
4. **Run R/C/A Gates** (2 Reviewers, 2 Challengers, 1 Forensic Auditor) + **M7 Final Milestone** (Phase 1: 100% E2E Tiers 1–4 pass; Phase 2: Tier 5 adversarial white-box coverage hardening with 2 Challengers until zero gaps remain, plus Forensic Audit `CLEAN`).
5. **Report completion** to Sentinel `a48a999f-7ae1-4d8b-866b-6ff655f3c79c` once all acceptance criteria pass.

## Key Artifacts
- `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`
- `/Users/parth/code/mtown/PROJECT.md`
- `/Users/parth/code/mtown/src/core/types.ts`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_orchestrator_main/BRIEFING.md`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_orchestrator_main/progress.md`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_orchestrator_main/GATE_STATUS.md`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2/handoff.md`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_3/handoff.md`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m1_3/handoff.md`
