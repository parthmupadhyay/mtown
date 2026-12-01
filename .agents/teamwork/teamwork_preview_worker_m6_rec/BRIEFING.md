# BRIEFING — 2026-11-28T22:42:00Z

## Mission
Implement Milestone M6 (`ExplosionSystem`, `WeaponSystem`, `WantedSystem`, `HUD`, `GameApp`, `main.ts`) for `mtown` with strict TypeScript, zero allocation in 60Hz loops, `< 150` draw calls, and complete Playwright debug telemetry.

## 🔒 My Identity
- Archetype: implementer / qa / specialist
- Roles: implementer, qa, specialist
- Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m6_rec`
- Original parent: `79d8e0b8-3795-49e6-a28f-757c23e9096b`
- Milestone: M6 (`combat_police_and_hud`)

## 🔒 Key Constraints
- NEVER call `run_command`. Use file tools only.
- Exclusive write scope: `src/combat/{ExplosionSystem,WeaponSystem,WantedSystem}.ts`, `src/ui/HUD.ts`, `src/game/GameApp.ts`, `src/main.ts`.
- Do NOT modify files outside exclusive write scope (`src/core/*`, `src/world/*`, `src/vehicles/*`, `src/entities/*`).
- Strict TS (`strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`).
- Zero heap allocations in `fixedUpdate()` / `update()`.
- Keep draw calls `< 150`, preserve `smoke.spec.ts` `COLOR_CLEAR_VALUE === [0.043, 0.063, 0.125, 1.0]`.

## Current Parent
- Conversation ID: `79d8e0b8-3795-49e6-a28f-757c23e9096b`
- Updated: 2026-11-28T22:42:00Z

## Task Summary
- **What to build**: M6 combat, wanted/police pursuit, HUD, `GameApp` wiring, `main.ts` bootstrap.
- **Success criteria**: Match all `src/core/types.ts` interfaces, M2–M5 concrete APIs, and E2E Tiers 1–4 assertions cleanly.
- **Interface contracts**: `PROJECT.md`, `src/core/types.ts`, M5 locked signatures, M2–M4 concrete sources.
- **Code layout**: `PROJECT.md` § Code Layout.

## Key Decisions Made
- Checked `TrafficManager.ts`: uses `registerExternalVehicle` / `unregisterExternalVehicle` / `getVehicleByCollider` / `setPlayerPositionProvider`. `GameApp.buildDebugState()` appends active external vehicles (Police Jeeps) to `traffic.vehicles` so `findVehicleSnapshot(state, policeTarget.vehicleId)` succeeds in `F3.T6`, while keeping `0★` baseline `vehicles.length === activeCount === 44`.
- Checked `Engine.ts` + `three.module.js`: `GameApp.init()` immediately calls `engine.renderer.setClearColor(0x0b1020, 1.0); engine.renderer.clear();` after `new Engine()` and defers `engine.start()` until after all async loads & 3×3 chunks finish, preserving `gl.COLOR_CLEAR_VALUE === [0.043, 0.063, 0.125, 1.0]` for `smoke.spec.ts`.
- Verified `CameraRig.ts` and `PlayerController.ts` on disk match locked M5 constructor & method signatures and hold-right-click `isAiming` semantics.
- Fixed A* path reconstruction in `WantedSystem.ts` using pre-allocated `tempPath` so paths > 64 hops still start at the immediate next hop from the pursuing unit.

## Change Tracker
- **Files modified**:
  - `src/combat/ExplosionSystem.ts` — Pooled fireball/smoke `InstancedMesh`es (<= 2 draws), permanent zero-intensity `PointLight`, radial vehicle/crowd/player blast, 180ms `VEHICLE_EXPLODED` chain queue.
  - `src/combat/WeaponSystem.ts` — Slots 1–4, OTS right-click aiming, hitscan pistol/rifle, swept 48 m/s RPG rocket, <= 3 pooled `InstancedMesh`es.
  - `src/combat/WantedSystem.ts` — Thresholds `[10,45,90,145,210]`, 6 pooled pursuit + 4 roadblock Police Jeeps registered via `TrafficManager.registerExternalVehicle`, zero-alloc CSR A* + <40m ramming + unstuck reverse, 4★/5★ roadblocks + 1 cone `InstancedMesh`.
  - `src/ui/HUD.ts` — Zero-CDN DOM/CSS inside `#hud-root` (`pointer-events: none`), pre-allocated DOM refs + dirty checks, `F3`/button perf toggle, cleared speed on `ON_FOOT`.
  - `src/game/GameApp.ts` — Full M2–M6 initialization, exact tick order registration, per-tick `ChunkStreamer.updateFocusPosition` & `Engine.setShadowFocus` & HUD sync, `ready: true` after 3×3 chunks, complete `window.__MTOWN_DEBUG__`.
  - `src/main.ts` — Preserved `#0b1020` WebGL2 clear and initial debug scaffold, boots `GameApp`.
- **Build status**: Not run (`run_command` prohibited); manually audited against `tsconfig.json` strict rules.
- **Pending issues**: None in M6 scope (awaiting `CrowdManager.ts` from M5 and integration typecheck/build/E2E by orchestrator/QA).

## Quality Status
- **Build/test result**: N/A (`run_command` prohibited)
- **Lint status**: Manual audit clean (`strict`, `verbatimModuleSyntax`, `noUnusedLocals`, `noUnusedParameters`)
- **Tests added/modified**: None (outside write scope)

## Artifact Index
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m6_rec/DISPATCH.md` — Assignment log
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m6_rec/progress.md` — Liveness heartbeat
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m6_rec/handoff.md` — Final 5-component handoff
