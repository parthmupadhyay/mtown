# M7 Phase 1 E2E Remediation Handoff (`teamwork_preview_worker_m7_p1`)

**Status:** Hard Handoff (all 6 targeted fixes implemented and statically audited; runtime build/test execution deferred per `NEVER call run_command` constraint).

---

## 1. Observation

All edits were applied strictly within the exclusive write scope and verified by direct file inspection against `tsconfig.json`, `tsconfig.node.json`, and `teamwork_preview_explorer_m7_p1/handoff.md`:

1. **`src/vehicles/TrafficManager.ts`**:
   - `TrafficSlot` (`lines 69-80`) and `init()` (`lines 225-236`): Added and initialized `wasPlayerControlled: boolean = false` and `postExitParkTimer: number = 0`.
   - `getEdgeLaneOffset` (`lines 301-312`): Updated non-oneway offset to `edge.lanes <= 1 ? 1.1 : Math.min(2.2, Math.max(1.4, edge.lanes * 0.85))`.
   - `fixedUpdate` (`lines 493-522`): Tracks `v.isPlayerControlled` (`wasPlayerControlled = true; postExitParkTimer = 4.5`). On `true -> false` transition, arms `postExitParkTimer = 4.5`; while `postExitParkTimer > 0`, decrements timer by `dt` and holds `v.setControls(0, 0.5, 0, true)` instead of calling `updateAiSlot`. Clears both flags when `v.isExploded` and in `relocateSlotToRoad` (`lines 752-753`).
   - `updateAiSlot` (`lines 656-732`):
     - In `obstacleToi < stopDistance`: relocates via `this.relocateSlotToRoad(slot, slotIndex, 120, 360)` when `this.testObstacles.length === 0 && absSpeedMs < 0.35 && slot.blockedTimer > 8.0` (`lines 678-684`).
     - In `obstacleToi < lookahead`: preserves/increments `slot.stuckTimer += dt` when `absSpeedMs < 0.35 && (this.testObstacles.length === 0 || obstacleToi > stopDistance + 1.0)` and relocates when `slot.stuckTimer > 4.5`, clearing `stuckTimer` otherwise (`lines 688-699`).
     - In cruise/cornering branch: tightened `cornerFactor = clamp(1 - Math.abs(angleDiff) * 0.9, 0.2, 1.0)`, `throttle = clamp((desiredKmh - currentKmh) / 18, 0.22, 0.85)`, and brakes when `currentKmh > desiredKmh + 2.5` with `clamp((currentKmh - desiredKmh) / 20, 0.25, 0.85)` (`lines 707-717`).
   - `findVehicleByArchetype` (`lines 897-982`): Uses pre-allocated scratch vectors (`scratchFocusPos`, `scratchPos`, `scratchQuat`, `scratchForward`, `scratchRayOrigin`, `scratchRayDir`) to cast a 5.5m forward clearance ray (`OBSTACLE_RAY_GROUPS`, excluding `v.getChassisCollider()`, `rayY = Math.max(0.55, this.scratchPos.y - halfH + 0.7)`). Selects nearest `!v.isExploded && !v.isPlayerControlled && !this.oceanAndCoast.isOverSea(...)` vehicle with `hit === null` and `Math.abs(v.getSpeedMs()) > 0.3`, falling back cleanly to `bestClear`, then `bestLand`, then `bestAny` (`!v.isExploded`).

2. **`src/core/InputManager.ts` & `src/core/Engine.ts`**:
   - `src/core/InputManager.ts`: Added `private readonly justPressedRenderCounts = new Map<string, number>()` (`line 14`), incremented in `onKeyDown` when `!e.repeat` (`lines 151-154`), cleared in `endFrame()` (`line 130`) and `resetAllState()` (`line 238`), and exposed `getKeyPressCount(code: string): number` (`lines 61-67`). Zero per-frame Map allocations.
   - `src/core/Engine.ts` (`lines 373-384`): Reads `keyTPresses` via `this.inputControl.getKeyPressCount('KeyT')` (with `this.input.wasKeyPressed('KeyT') ? 1 : 0` fallback) and invokes `this.cycleTimeOfDay()` `keyTPresses` times when `> 0`.

3. **`tests/e2e/tier1-features.spec.ts`**:
   - `F12.T6` (`lines 1374-1404`): Calls `await placeObstacleAheadOfVehicle(page, target!.vehicleId, 5)` and `await selectWeaponSlot(page, 3)`, moves mouse to viewport center before `page.mouse.down({ button: 'right' })`, samples fresh `vBefore` inside `try/finally`, aims at `vBefore!.position[1] + 0.15`, waits 2 frames, and calls `holdMouseButton(page, 'left', 650)`.
   - `F13.T3` (`lines 1473-1505`): Calls `await placeObstacleAheadOfVehicle(page, target!.vehicleId, 5)` before `holdKey(page, 'KeyS', 350)` and `await selectWeaponSlot(page, 4)` before sampling `vBefore`, then aims at `vBefore!.position[1] + 0.2`.

4. **`tests/e2e/tier2-boundaries.spec.ts`**:
   - `F13.B5` (`lines 1538-1560`): Records `rBefore2 = (await getDebugState(page)).combat.rocketsFired`, waits `1400ms`, aims at `[p0[0] + 4, 0, p0[2] - 18]`, polls `aimCameraAt` + `clickMouseButton(page, 'left')` + `waitFrames(page, 2)` until `rocketsFired > rBefore2`, then polls `explosionsCount > e1`.

5. **`tests/e2e/tier3-combinations.spec.ts`**:
   - `T3-15` (`lines 517-572`): Calls `await selectWeaponSlot(page, 4)` and `await startAiming(page)` before sampling `targetSnap` and calling `aimCameraAt`, aims at `targetSnap.position[1] + 0.2`, waits 2 frames, clicks left mouse button, and calls `stopAiming`.

---

## 2. Logic Chain

1. **AI cornering, stuck recovery, and archetype selection (`F7.T5`, `T3-10`, `T4-03`)**:
   - Tightening single-lane two-way offset (`1.1m`) and sharp-turn deceleration (`cornerFactor` down to `0.2`, braking at `desiredKmh + 2.5`) keeps heavy buses and taxis from overshooting turns onto seawalls/sidewalks.
   - Allowing `stuckTimer` to accumulate when `absSpeedMs < 0.35` inside `lookahead` (when no test obstacle is within `stopDistance + 1.0`) and `stopDistance` (`blockedTimer > 8.0` when `testObstacles.length === 0`) rescues any wedged AI vehicle while preserving `F8.T4` / `F8.B1` / `F8.B2` / `T4-02` obstacle braking & horn tests.
   - Filtering `findVehicleByArchetype` by 5.5m forward clearance, landward bounds, `!isPlayerControlled`, and `absSpeedMs > 0.3` ensures `teleportPlayerNearVehicle` picks an unblocked, drivable vehicle rather than a pinned one.
2. **Post-exit park grace (`F10.B4`)**:
   - Holding `setControls(0, 0.5, 0, true)` for `4.5s` after `isPlayerControlled` transitions `true -> false` prevents `TrafficManager` from driving a player-exited vehicle out of the `2.5m` hijack radius during `ensurePlayerMode` / `waitFrames`.
3. **Intra-frame `KeyT` multiplicity (`F6.B3`)**:
   - Counting non-repeat `keydown` events per key in `justPressedRenderCounts` preserves multiple `KeyT` taps arriving within a single slow SwiftShader render frame without altering `IInputManager` or allocating per frame.
4. **Aiming height, target halting, pointer centering, and RPG cooldown polling (`F12.T6`, `F13.T3`, `F13.B5`, `T3-15`)**:
   - Halting moving vehicles with `placeObstacleAheadOfVehicle(..., 5)` and sampling positions right before `aimCameraAt` (after `selectWeaponSlot` / `startAiming`) prevents target drift and `aimLockTimer` expiration; aiming at `+0.15m` / `+0.2m` lands inside `sedan` (`±0.609m`), `taxi` (`±0.630m`), and `rickshaw` (`±0.735m`) colliders; centering the pointer before RMB prevents solo drag spin; and polling Shot 2 firing in `F13.B5` accommodates `Engine.ts`'s `frameDt <= 0.1s` simulation clamp under 5★ load.

---

## 3. Caveats

- **No commands executed**: Per dispatch constraint (`NEVER call run_command`), TypeScript compilation, Vite build, and Playwright tests were verified statically by inspection of every modified file against `tsconfig.json` and `tsconfig.node.json` (`strict: true`, `verbatimModuleSyntax: true`, `erasableSyntaxOnly: true`, `noUnusedLocals: true`, `noUnusedParameters: true`) rather than executed in shell.
- **`Engine.ts` `KeyT` with non-`InputManager` mocks**: If an external test injects a custom `IInputManager` that is not an `InputManager` instance, `Engine.ts` safely falls back to `this.input.wasKeyPressed('KeyT') ? 1 : 0` without breaking `IInputManager` in `src/core/types.ts`.

---

## 4. Conclusion

All 6 fixes from `teamwork_preview_explorer_m7_p1/handoff.md` Section 4 and the dispatch specification are implemented cleanly, with zero TypeScript strictness violations and zero hot-loop heap allocations by static audit. Ready for Gate 2 verification (`typecheck`, `build`, targeted E2E checks, and full Playwright suite).

---

## 5. Verification Method

Run the following commands from `/Users/parth/code/mtown`:
1. `npm run typecheck` (`npx tsc --noEmit`) and `npx tsc -p tsconfig.node.json --noEmit` — both must exit `0`.
2. `npm run build` — must exit `0`.
3. Targeted E2E verification of all 9 previously failing tests:
   - `npx playwright test tests/e2e/tier1-features.spec.ts -g "F7\.T5|F12\.T6|F13\.T3"`
   - `npx playwright test tests/e2e/tier1-features.spec.ts -g "F12\.T6" --repeat-each=3`
   - `npx playwright test tests/e2e/tier2-boundaries.spec.ts -g "F6\.B3|F10\.B4|F13\.B5"`
   - `npx playwright test tests/e2e/tier3-combinations.spec.ts -g "T3-10|T3-15"`
   - `npx playwright test tests/e2e/tier4-scenarios.spec.ts -g "T4-03"`
4. Full suite: `npm test` — all tests pass with zero console/page/HTTP errors, zero external requests, and `drawCalls < 150`.
5. **Invalidation conditions**:
   - Any TypeScript error in `src/vehicles/TrafficManager.ts`, `src/core/InputManager.ts`, `src/core/Engine.ts`, or `tests/e2e/tier{1,2,3}-*.spec.ts`.
   - Any failure among `F7.T5`, `F12.T6`, `F13.T3`, `F6.B3`, `F10.B4`, `F13.B5`, `T3-10`, `T3-15`, `T4-03`, or regression in `F8.*` / `T4-02` obstacle-braking tests.
