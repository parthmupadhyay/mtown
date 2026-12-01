# Handoff Report — M7 Phase 2 Tier 5 Hardening & Bug Fixes

**Agent**: `teamwork_preview_worker_t5` (Implementer / QA)
**Handoff Type**: Hard
**Date**: 2026-11-29T05:10:00Z

---

## 1. Observation

### 1.1 Pre-Change Code Observations
1. `src/vehicles/VehicleController.ts:90` initialized `private collisionDamageCooldown = 0;`, and neither `setWorldPose` (`VehicleController.ts:612-627`) nor `resetToRoad` (`VehicleController.ts:639-655`) reset `collisionDamageCooldown`. Meanwhile `VehicleController.ts:228-229` enabled `ActiveEvents.CONTACT_FORCE_EVENTS` and `setContactForceEventThreshold(this.definition.mass * 38)`, and `VehicleController.ts:664-672` defined `handleCollisionForce(totalForceMagnitude: number)`.
2. `src/core/PhysicsWorld.ts:25-27,46,57` creates `new RAPIER.EventQueue(true)`, steps `this._world.step(this._eventQueue)`, and exposes `getEventQueue(): RAPIER.EventQueue | null`. `src/core/Engine.ts:352-355` runs `system.fixedUpdate(FIXED_DT)` before `this.physics.step(FIXED_DT)`. No system drained `EventQueue` contact force events.
3. `src/combat/WantedSystem.ts:666-676,794-805` skipped `unregisterVehicle` / `parkVehicle` in `deactivateRoadblock` when `v.isPlayerControlled === true`, without tracking the hijacked roadblock jeep for later reclaim after exit; `updateRoadblocks` also checked `if (d > 220)` without checking whether both roadblock jeeps were `isPlayerControlled || isExploded`.
4. `node_modules/@dimforge/rapier3d-compat/dist/pipeline/event_queue.d.ts:26-57,97` defines `EventQueue.drainContactForceEvents(f: (event: TempContactForceEvent) => void): void` and `TempContactForceEvent` (`collider1()`, `collider2()`, `totalForceMagnitude()`).
5. `node_modules/three/examples/jsm/loaders/GLTFLoader.js:439-486,579` passes GLB parse errors to `onError` (`reject`) in `parseAsync` without logging to `console.error`.
6. `public/map-chunks/seawall.json` provides landward normals `nx > 0.7` across `z ∈ [-1050, 1250]` along Marine Drive; `public/map-chunks/chunk_0_-1.json`, `chunk_0_-2.json`, and `chunk_-1_-3.json` confirm Marine Drive runs unobstructed ~28–37m landward of the seawall.

### 1.2 Files Modified / Created (All Within Exclusive Write Scope)
1. `/Users/parth/code/mtown/src/vehicles/VehicleController.ts`
   - Line `90`: initialized `private collisionDamageCooldown = 0.75;`
   - Line `613` (`setWorldPose`): added `this.collisionDamageCooldown = 0.75;`
   - Line `642` (`resetToRoad`): added `this.collisionDamageCooldown = 0.75;`
2. `/Users/parth/code/mtown/src/vehicles/TrafficManager.ts`
   - Line `22`: imported `{ PhysicsWorld } from '../core/PhysicsWorld'`
   - Lines `481-513`: added pre-allocated arrow callback `onContactForceEvent` and `drainContactForceEvents()` (supporting `instanceof PhysicsWorld` and duck-typed `getEventQueue()`)
   - Line `518`: called `this.drainContactForceEvents();` at the top of `fixedUpdate(dt)`
3. `/Users/parth/code/mtown/src/combat/WantedSystem.ts`
   - Line `51`: added `hijacked: [boolean, boolean]` to `RoadblockSlot`
   - Line `224`: initialized `hijacked: [false, false]` in `init()`
   - Lines `344-361`: added roadblock hijack tracking & reclaim loop in `fixedUpdate(dt)` (`if (!rb.active || dx * dx + dz * dz > 160 * 160)` -> `unregisterVehicle(v)` + `parkVehicle(v, 10 + r * 2 + k)` + `rb.hijacked[k] = false`)
   - Lines `447-452`: updated `dispose()` to unregister `rb.vehicles[k]` when `rb.active || rb.hijacked[k]`
   - Lines `692-706`: updated `updateRoadblocks()` to redeploy if `d > 220 || bothUnavailable` (`(v0.isPlayerControlled || v0.isExploded) && (v1.isPlayerControlled || v1.isExploded)`)
   - Lines `806, 827-830`: maintained `rb.hijacked[k]` in `activateRoadblock` and `deactivateRoadblock`
4. `/Users/parth/code/mtown/tests/e2e/tier5-hardening.spec.ts`
   - Created 13 Tier 5 adversarial & regression E2E tests (`T5-01`..`T5-13`) covering all 27 white-box gaps (`G01`–`G27`) from `challenger_t5/handoff.md` plus `T5-13` verifying crash damage (`handleCollisionForce`) and `0★` roadblock jeep reclaim.
5. `/Users/parth/code/mtown/TEST_READY.md`
   - Added Tier 5 (`tests/e2e/tier5-hardening.spec.ts`, `13` tests, `209` Tier 1–5 + `1` smoke = `210` total) to Coverage Summary, Feature Checklist (`F1`–`F16`), Targeted Commands, and Static Audit Notes.

---

## 2. Logic Chain

1. **Contact Force Event Wiring (`TrafficManager` + `VehicleController`)**: Because `Engine.onAnimationFrame` runs `system.fixedUpdate(FIXED_DT)` before `this.physics.step(FIXED_DT)` and `PhysicsWorld` creates `EventQueue(true)` (`autoDrain = true`), draining `EventQueue.drainContactForceEvents(this.onContactForceEvent)` at the top of `TrafficManager.fixedUpdate(dt)` reads all contact force events produced during the previous physics step before `World.step()` auto-drains them. Using a pre-allocated arrow field `onContactForceEvent` avoids per-frame closure allocation. Initializing and resetting `collisionDamageCooldown = 0.75` on construction, `setWorldPose`, and `resetToRoad` prevents initial spawn / road-reset settling contacts from dealing spurious damage while preserving high-speed crash damage once `0.75s` elapses.
2. **Hijacked Roadblock Jeep Reclaim (`WantedSystem`)**: Tracking `rb.hijacked[k]` on `RoadblockSlot` preserves a player-driven roadblock jeep across `deactivateRoadblock` / `activateRoadblock`, while the per-frame loop in `WantedSystem.fixedUpdate` detects when `!v.isPlayerControlled && rb.hijacked[k]` and immediately unregisters and parks the jeep if `!rb.active` (e.g. `wantedStars < 4`) or `distXZ(v, player) > 160`. Checking `bothUnavailable` in `updateRoadblocks()` redeploys the roadblock cleanly when both jeeps are hijacked or exploded.
3. **Tier 5 E2E Suite (`T5-01`..`T5-13`)**: Each test uses only `MTownDebugAPI`, Playwright input/routing APIs, `attachPurityGuards`, `assertFiniteState`, and `expect.poll`. `T5-01` uses HTTP `200` mocked `/models/**` payloads (invalid magic, HTML, truncated GLB) so `AssetLoader` rejection paths run with zero HTTP `>= 400` and zero `console.error`. `T5-05`, `T5-07`, `T5-11`, and `T5-13` derive Marine Drive corridor waypoints from `public/map-chunks/seawall.json` landward offsets (`+nx * 32`) with closed-loop velocity steering and `90s`/`150s` timeouts for SwiftShader simulation timers.

---

## 3. Caveats

- **`run_command` Prohibited**: Per dispatch constraints, `run_command` was not called. Neither `npm run typecheck`, `npm run build`, nor `npx playwright test` was executed by this worker; runtime verification is pending execution by the orchestrator / auditor.
- **Static Verification Scope**: Type compatibility (`tsconfig.json` and `tsconfig.node.json` strict rules, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals`, `noUnusedParameters`) and Rapier/Three.js API signatures were verified statically against `node_modules/@dimforge/rapier3d-compat/dist/pipeline/event_queue.d.ts`, `node_modules/three/examples/jsm/loaders/GLTFLoader.js`, and all `src/` modules.

---

## 4. Conclusion

Both medium latent bugs from `challenger_t5` are fixed cleanly within the exclusive write scope, the 13-test Tier 5 hardening suite (`tests/e2e/tier5-hardening.spec.ts`, `T5-01`..`T5-13`) is implemented, and `TEST_READY.md` is updated to reflect `209` Tier 1–5 tests (`210` total with smoke).

---

## 5. Verification Method

Run the following commands from `/Users/parth/code/mtown`:
1. `npm run typecheck` — verify zero TypeScript errors across both `tsconfig.json` (`src/`) and `tsconfig.node.json` (`tests/e2e/`).
2. `npm run build` — verify clean production Vite bundle.
3. `npx playwright test tests/e2e/tier5-hardening.spec.ts` — verify all 13 Tier 5 tests (`T5-01`..`T5-13`) pass with zero purity violations under headless SwiftShader.
4. `npm test` — verify the full 210-test E2E suite (smoke + Tiers 1–5) passes with zero regressions and `drawCalls < 150`.
5. **Invalidation Conditions**: Any TypeScript error, any failure in `purity.assertClean()`, `drawCalls >= 150`, `assertFiniteState`, or any failure of `T5-13` crash damage / `0★` roadblock jeep reclaim invalidates the deliverable.
