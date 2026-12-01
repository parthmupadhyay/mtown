# BRIEFING — 2026-11-28T18:31:44Z

## Mission
Implement Milestone M6 (`combat_police_and_hud`): `ExplosionSystem.ts`, `WeaponSystem.ts`, `WantedSystem.ts`, `HUD.ts`, `GameApp.ts`, and `main.ts` in `/Users/parth/code/mtown` with strict TypeScript, `< 150` draw calls, zero runtime allocations, and full E2E debug integration.

## 🔒 My Identity
- Archetype: implementer
- Roles: implementer, qa, specialist
- Working directory: /Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m6
- Original parent: 50d663e7-5f96-4b6f-9240-a511a479f0d2
- Milestone: M6 combat_police_and_hud

## 🔒 Key Constraints
- NEVER call `run_command`. Use file tools only.
- Exclusive write scope: `src/combat/ExplosionSystem.ts`, `src/combat/WeaponSystem.ts`, `src/combat/WantedSystem.ts`, `src/ui/HUD.ts`, `src/game/GameApp.ts`, `src/main.ts` (plus `progress.md`, `handoff.md`, `BRIEFING.md`, `DISPATCH.md` in working directory).
- Zero external runtime network requests, zero-allocation 60Hz loop, `"strict": true` + `"verbatimModuleSyntax": true`, total draw calls < 150.
- Genuine implementations only — no hardcoding or facades.

## Current Parent
- Conversation ID: 50d663e7-5f96-4b6f-9240-a511a479f0d2
- Updated: 2026-11-28T18:31:44Z

## Task Summary
- **What to build**: M6 combat (`ExplosionSystem`, `WeaponSystem`), 5-star police pursuit (`WantedSystem`), DOM/CSS `HUD`, full game wiring (`GameApp`, `main.ts`).
- **Success criteria**: Aligns with `src/core/types.ts`, M2-M5 actual exports, `tests/e2e/smoke.spec.ts`, and `tests/e2e/helpers/mtown-harness.ts`.
- **Interface contracts**: `/Users/parth/code/mtown/PROJECT.md`, `/Users/parth/code/mtown/src/core/types.ts`
- **Code layout**: `/Users/parth/code/mtown/PROJECT.md` § Code Layout

## Key Decisions Made
- Initialized working directory and started inspecting M2-M4 source files and E2E test contracts.

## Change Tracker
- **Files modified**: None yet
- **Build status**: Not run (run_command prohibited)
- **Pending issues**: Need to inspect M2-M4 source files and check M5 status.

## Quality Status
- **Build/test result**: N/A
- **Lint status**: N/A
- **Tests added/modified**: N/A

## Loaded Skills
- None

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m6/DISPATCH.md` — Dispatch record
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m6/progress.md` — Liveness & step progress
