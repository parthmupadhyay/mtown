# BRIEFING — 2026-11-28T18:30:00Z

## Mission
Design exact, implementation-ready specifications for Milestone M6 (`src/combat/{ExplosionSystem,WeaponSystem,WantedSystem}.ts`, `src/ui/HUD.ts`, `src/game/GameApp.ts`, and `src/main.ts` final integration) aligned with `src/core/types.ts`, M2–M5 contracts, draw-call budget (<150), and E2E verification requirements.

## 🔒 My Identity
- Archetype: Explorer (`teamwork_preview_explorer_m6`)
- Roles: Read-only investigation, synthesis
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m6`
- Original parent: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Milestone: M6 (`combat_police_and_hud`)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement project source code
- NEVER call `run_command`
- Use `view_file`, `grep_search`, `list_dir`, `find_by_name` only for codebase inspection

## Current Parent
- Conversation ID: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
- Updated: 2026-11-28T18:30:00Z

## Investigation State
- **Explored paths**: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `src/core/types.ts`, `src/main.ts`, `index.html`, `package.json`, `vite.config.ts`, `tsconfig.json`, `playwright.config.ts`, `TEST_INFRA.md`, `tests/e2e/smoke.spec.ts`, `tests/e2e/helpers/mtown-harness.ts`, `public/map-chunks/{manifest,road_graph}.json`, M2/M3/M4/Survey3 handoffs, `node_modules/three/build/three.module.js`, `node_modules/@dimforge/rapier3d-compat/dist/dynamics/rigid_body.d.ts`, `node_modules/@dimforge/rapier3d-compat/dist/geometry/ray.d.ts`.
- **Key findings**:
  1. Three.js `WebGLLights` bakes `numPointLights` into shader cache keys (`three.module.js:7429, 7567`); mounting 1 persistent `PointLight` with `visible=true, intensity=0` avoids mid-game shader recompile stalls on first explosion.
  2. Rapier `RigidBody.setEnabled(boolean)` (`rigid_body.d.ts:422`) enables pooling inactive Police Jeeps cleanly without destroying/recreating physics bodies.
  3. `smoke.spec.ts:46-69` checks `gl.COLOR_CLEAR_VALUE` `(0.043, 0.063, 0.125, 1.0)` immediately after `goto('/')`, requiring synchronous initial canvas + `#0b1020` clear before async `GameApp.init()` (and flagging sky-dome vs `scene.background` interaction).
  4. Total worst-case draw calls across M2–M6 = ~96–101 (< 150 budget).
- **Unexplored areas**: M5 `handoff.md` (being written concurrently by `explorer_m5`); runtime execution (forbidden by `NEVER call run_command`).

## Key Decisions Made
- Specify zero-alloc pooled `InstancedMesh` VFX for `ExplosionSystem` (2 draw calls), `WeaponSystem` (3 draw calls including swept RPG rocket), and `WantedSystem` roadblock cones (1 draw call, police jeeps rendered via `VehicleInstancer`).
- Specify `WantedSystem` registration with `TrafficManager` so Police Jeeps get `VehicleInstancer` lightbars, `y < -1.2m` sea splash-reset, hijackability, and damage handling.
- Specify `GameApp` + `main.ts` exact M2–M6 initialization ordering, `ready: true` gating, and complete `MTownDebugAPI`.

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m6/DISPATCH.md` — Recorded dispatch
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m6/progress.md` — Liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_m6/handoff.md` — Final M6 specification handoff
