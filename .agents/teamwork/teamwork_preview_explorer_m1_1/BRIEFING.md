# BRIEFING — 2026-11-28T17:36:30Z

## Mission
Specify exact, production-ready configuration details for M1's project scaffold (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `public/models/manifest.json`, `playwright.config.ts`).

## 🔒 My Identity
- Archetype: Explorer
- Roles: Investigation, Synthesis
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_1`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M1 (`scaffold_and_map`)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement project source/config files
- Write `progress.md` and `handoff.md` in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_1/`
- Verify Node v24.21.0 `--experimental-strip-types`, Chrome/Playwright availability, and exact package versions/compatibility

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: 2026-11-28T17:36:30Z

## Investigation State
- **Explored paths**: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `survey_2/handoff.md`, `survey_3/handoff.md`, `survey_1/BRIEFING.md`, `teamwork_preview_orchestrator_main/BRIEFING.md`
- **Key findings**:
  - Local environment (via `survey_1/BRIEFING.md`): Node `v24.21.0` (`--experimental-strip-types` works), npm `11.19.0`, Chrome `158.0.8127.37` at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, no `~/Library/Caches/ms-playwright` binaries.
  - Verified npm versions: `three@^0.187.0`, `@types/three@^0.187.0`, `@dimforge/rapier3d-compat@^0.21.0`, `vite@^8.4.0`, `typescript@^7.0.2`, `@playwright/test@^1.65.1`, `@types/node@^24.0.0`.
  - Critical traps resolved: `@playwright/test` needed (not bare `playwright`); `@types/node` needed for `"types": ["vite/client", "node"]`; TS 7.0 removes `baseUrl` and defaults `types: []`; `erasableSyntaxOnly` + `verbatimModuleSyntax` guarantee Node `--experimental-strip-types` safety; `index.html` needs `<link rel="icon" href="data:,">` to stop `/favicon.ico` 404 console errors; Chrome 158 needs `--enable-unsafe-swiftshader` alongside `--use-angle=swiftshader`; Playwright needs `workers: 1` and `open: 'never'` HTML reporter.
- **Unexplored areas**: Local `run_command` blocked by permission check; live `npm install` + `tsc` + `playwright` execution remains to be verified by M1 Worker.

## Key Decisions Made
- Single root `tsconfig.json` including `src`, `scripts`, `tests`, `vite.config.ts`, `playwright.config.ts` so `npx tsc --noEmit` (not `-b`) genuinely checks the entire repo under `"strict": true`.
- Unified `vite.config.ts` providing both `virtual:model-manifest` (scanning `public/models/*.glb`) and static `public/models/manifest.json` (`{"models":[]}`).
- `playwright.config.ts` auto-detecting `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, passing `--enable-unsafe-swiftshader`, `workers: 1`, and serving `npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_1/DISPATCH.md` — Recorded dispatch
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_1/BRIEFING.md` — Working memory
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_1/progress.md` — Liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m1_1/handoff.md` — Final 5-component report
