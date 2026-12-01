# DISPATCH

## 2026-11-28T18:31:44Z
You are M6 Combat, Police, HUD & GameApp Worker (`teamwork_preview_worker_m6`) implementing Milestone M6 (`combat_police_and_hud`) and full game wiring.
Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m6`
Project root: `/Users/parth/code/mtown`

CRITICAL CONSTRAINT: **NEVER call `run_command`**. Use file tools (`view_file`, `write_to_file`, `replace_file_content`, `grep_search`, `list_dir`) only!

Exclusive Write Scope:
- `/Users/parth/code/mtown/src/combat/ExplosionSystem.ts`
- `/Users/parth/code/mtown/src/combat/WeaponSystem.ts`
- `/Users/parth/code/mtown/src/combat/WantedSystem.ts`
- `/Users/parth/code/mtown/src/ui/HUD.ts`
- `/Users/parth/code/mtown/src/game/GameApp.ts`
- `/Users/parth/code/mtown/src/main.ts`

Deliverables:
- Write `progress.md` and `handoff.md` in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m6/`.
- Send summary + `handoff.md` path to `50d663e7-5f96-4b6f-9240-a511a479f0d2`.
