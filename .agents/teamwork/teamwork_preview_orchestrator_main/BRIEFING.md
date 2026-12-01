# BRIEFING — 2026-11-28T17:20:47Z

## Mission
Orchestrate end-to-end development and verification of the Mumbai Marine Drive 3D GTA-style browser sandbox game in `/Users/parth/code/mtown`.

## 🔒 My Identity
- Archetype: teamwork_preview_orchestrator
- Roles: orchestrator, user_liaison, human_reporter, successor
- Level: Project Orchestrator (top-level)
- Working directory: /Users/parth/code/mtown/.agents/teamwork/teamwork_preview_orchestrator_main
- Original parent: Sentinel
- Original parent conversation ID: a48a999f-7ae1-4d8b-866b-6ff655f3c79c

## 🔒 My Workflow
- **Pattern**: Project Pattern (Survey -> Decompose & Delegate -> Dual Track: Implementation Track + E2E Testing Track -> Final Milestone Phase 1 Tiers 1-4 + Phase 2 Tier 5 Adversarial Hardening)
- **Scope document**: /Users/parth/code/mtown/PROJECT.md
1. **Decompose**: Survey with 3 parallel Explorers (OSM dataset & map pipeline, Core/World/Rendering architecture, Vehicles/Entities/Combat & Playwright testability), synthesize into `PROJECT.md` with Feature Inventory, Milestones (3-7 module-aligned milestones), Interface Contracts, and Code Layout.
2. **Dispatch & Execute**:
   - Delegate each milestone to a sub-orchestrator (`teamwork_preview_orchestrator`) + spawn the E2E Testing Orchestrator in parallel.
   - Respect milestone dependencies; update `PROJECT.md` status at every trigger.
   - Final Milestone executes Phase 1 (Tiers 1-4 E2E pass) then Phase 2 (Tier 5 adversarial coverage hardening).
3. **On failure**: Retry -> Replace -> Skip (never skip Auditor) -> Redistribute -> Redesign.
4. **Succession**: Self-succeed at >= 16 cumulative spawns (once non-orchestrator subagents complete; notify running sub-orchestrators of successor ID).
- **Work items**:
  1. Survey (3 Explorers) [done]
  2. PROJECT.md & Decomposition [done]
  3. Implementation Track (M1 -> M2 -> M3/M4 -> M5 -> M6) + E2E Testing Track [in-progress]
  4. Final Milestone (M7: Phase 1 E2E Pass + Phase 2 Tier 5 Hardening) [pending]
- **Current phase**: 2 (Decompose & Delegate)
- **Current focus**: Dispatching M1 (`scaffold_and_map`) sub-orchestrator; E2E Testing Track will launch right after M1 scaffold establishes package.json/Playwright

## 🔒 Key Constraints
- DISPATCH-ONLY orchestrator: NEVER write source code or run build/test commands directly.
- Pass `ORIGINAL_REQUEST.md` path in every subagent dispatch.
- Integrity enforcement: Forensic Auditor (`teamwork_preview_auditor`) has binary veto; never skip auditor.
- Never reuse a subagent after handoff — always spawn fresh.
- Keep draw calls < 150, zero heap allocations in 60Hz `update()`, procedural fallbacks via `AssetLoader`, zero external runtime network requests.

## Current Parent
- Conversation ID: a48a999f-7ae1-4d8b-866b-6ff655f3c79c
- Updated: 2026-11-28T17:20:47Z

## Key Decisions Made
- Initialized working directory and `ORIGINAL_REQUEST.md` successfully (no permission denials).
- Locked projection (`LAT0=18.9400, LON0=72.8230`, `+X` East, `-Z` North, `+Y` Up), Hybrid `VehicleInstancer` + merged chunks (`<150` draw calls), manifest + magic-byte `AssetLoader` guard (0 console errors), and `window.__MTOWN_DEBUG__` contract in `PROJECT.md`.
- Decomposed into 7 Implementation milestones (M1..M7) + parallel E2E Testing Track.
- `teamwork_preview_orchestrator` is not in the runtime subagent allowlist; executing Direct Iteration Loops (3 Explorers -> 1 Worker -> 2 Reviewers -> 2 Challengers -> 1 Auditor -> Gate) per milestone with succession at >=16 spawns.

## Team Roster
| Agent | Type | Work Item | Status | Conv ID |
|-------|------|-----------|--------|---------|
| teamwork_preview_explorer_survey_1 | teamwork_preview_explorer | Survey 1: OSM & Toolchain | completed | e1549229-431a-42e1-b15a-b90c0be8a4f |
| teamwork_preview_explorer_survey_2 | teamwork_preview_explorer | Survey 2: Core, World, AssetLoader | completed | 6d13db46-933d-4308-9137-f84816088ada |
| teamwork_preview_explorer_survey_3 | teamwork_preview_explorer | Survey 3: Vehicles, AI, Combat, E2E | completed | 00271f4e-552a-4615-9ea3-5f3c0a47a6b7 |
| teamwork_preview_explorer_m1_1 | teamwork_preview_explorer | M1 Config & Scaffold Explorer | completed | 4bfde557-9efb-44a0-8341-8cebfc0410a7 |
| teamwork_preview_explorer_m1_2 | teamwork_preview_explorer | M1 OSM Pipeline Explorer | completed | 63697084-db3f-4e0c-9e15-8c51e377ca0b |
| teamwork_preview_explorer_m1_3 | teamwork_preview_explorer | M1 Shared Types Explorer | completed | 2dd7768b-f45a-4bff-afc7-ebece4142e61 |
| teamwork_preview_worker_m1 | teamwork_preview_worker | M1 Scaffold & OSM Map Worker | completed | b24389b6-7b00-424f-9b43-2843caaae9d2 |
| teamwork_preview_worker_m1_2 | teamwork_preview_worker | M1 Verification & Fix Worker | blocked-on-perm | c68598b7-8689-486a-959f-6305033eea59 |
| teamwork_preview_reviewer_m1_1 | teamwork_preview_reviewer | M1 Scaffold & Types Reviewer | completed | e4719b06-7d86-4b5c-8541-4e4537b46086 |
| teamwork_preview_reviewer_m1_2 | teamwork_preview_reviewer | M1 OSM Pipeline Reviewer | completed | 400c0103-64b4-4f7e-a80d-328840961d23 |
| teamwork_preview_challenger_m1_1 | teamwork_preview_challenger | M1 Map Artifacts Challenger | completed | 29a7214d-3f78-4744-8f02-aa0fcde70df1 |
| teamwork_preview_challenger_m1_2 | teamwork_preview_challenger | M1 Contracts & Testability Challenger | completed | 1395841f-be73-4048-ae4a-9a23efa2c212 |
| teamwork_preview_auditor_m1 | teamwork_preview_auditor | M1 Forensic Integrity Auditor | completed | 73e990a6-438-4d7d-a7b4-e9185afaf94c |

## Succession Status
- Succession required: yes (ready for succession)
- Spawn count: 16 / 16
- Pending subagents: none
- Predecessor: none
- Successor: not yet spawned

## Active Timers
- Heartbeat cron: 50d663e7-5f96-4b6f-9240-a511a479f0d2/task-11
- Safety timer: covered by 10-min heartbeat cron (task-11)
- On succession: kill all timers before spawning successor
- On context truncation: run `manage_task(Action="list")` — re-create if missing

## Artifact Index
- `/Users/parth/code/mtown/ORIGINAL_REQUEST.md` — Verbatim user request
- `/Users/parth/code/mtown/PROJECT.md` — Global architecture, feature inventory, milestones, interface contracts
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_orchestrator_main/DISPATCH.md` — Dispatch log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_orchestrator_main/progress.md` — Liveness & step checklist
