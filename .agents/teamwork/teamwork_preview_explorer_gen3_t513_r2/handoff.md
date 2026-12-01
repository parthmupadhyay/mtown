# Handoff Report — T5-13 `122 KM/H` / `~150m` Root Cause & Vehicle Drive-Sign Audit

**Core Finding:** `VehicleController.ts:420` (`const engineForce = -effectiveThrottle * this.definition.maxEngineForce;`) drives **all vehicles in reverse (`+Z`)** because Rapier's `DynamicRayCastVehicleController` already computes forward wheel thrust along `axleCs × directionCs = (1,0,0) × (0,-1,0) = (0,0,-1)` (`-Z`). In `T5-13`, holding `KeyW` (`throttle = +1`) drove the hijacked sedan backward (`+Z`) away from the `12m` `-Z` `test_obstacle` to `~150m` east while bypassing the `speedMs > 0` top-speed governor (`117 → 122 KM/H`), leaving `hp === 100`. Removing the minus sign on `VehicleController.ts:420` (`engineForce = effectiveThrottle * this.definition.maxEngineForce`) restores `-Z` forward driving and resolves `T5-13` without changing `speedMs` or steering signs.

---

## 1. Observation

1. **Failure Artifacts (`error-context.md` & `test-failed-1.png`):**
   - `test-results/tier5-hardening-T5-13-High-805b6-ock-jeep-is-reclaimed-at-0★/error-context.md:14-22, 139-148`: `T5-13` timed out at `tests/e2e/tier5-hardening.spec.ts:1325` (`expect(received).toBeLessThan(100)`, `Received: 100`, `Timeout 12000ms exceeded`).
   - `error-context.md:27-41`: DOM snapshot reports `DAY`, `★☆☆☆☆`, `HEALTH 100 / 100`, `117 KM/H`, `[1] Unarmed`, `[E] Exit Vehicle`.
   - `test-failed-1.png`: Shows the sedan on dark olive ground east of a N–S road at `122 KM/H` (still accelerating from `117 KM/H`), with the camera behind its shorter trunk (`AssetLoader.ts:172` cabin offset `z: +0.15` toward rear, headlights at `z: -2.16` not visible on the camera-facing bumper) looking down a Churchgate cross-street toward the Arabian Sea. The orange `3.6m × 2.0m × 2.0m` `test_obstacle` (`~11-12px` wide in `1280×720` at ~`70°` boosted FOV -> `~150m` away) and a `1★` Police Jeep sit dead ahead (`-Z`).

2. **`VehicleController.ts` Axis, Speed, Drive Force, Steering & Wheel Spin:**
   - `src/vehicles/VehicleController.ts:236-248`:
     ```ts
     const vehicleCtrl = world.createVehicleController(this.body);
     vehicleCtrl.indexUpAxis = 1;
     vehicleCtrl.setIndexForwardAxis = 2;

     for (let i = 0; i < this.wheelCount; i++) {
       const hp = this.tuning.wheelHardpoints[i];
       vehicleCtrl.addWheel(
         { x: hp[0], y: hp[1], z: hp[2] },
         { x: 0, y: -1, z: 0 },
         { x: 1, y: 0, z: 0 },
         this.definition.suspensionRestLength,
         this.definition.wheelRadius
       );
     ```
   - `src/vehicles/VehicleController.ts:354-381, 419-424`:
     ```ts
     const speedMs = -this.controller.currentVehicleSpeed();
     ...
     if (effectiveThrottle > 0 && speedMs > 0) {
       const maxMs = this.definition.maxSpeedKmh / 3.6;
       if (speedMs >= maxMs) {
         effectiveThrottle = 0;
       } else if (speedMs > maxMs * 0.85) {
         effectiveThrottle *= clamp((maxMs - speedMs) / (maxMs * 0.15), 0, 1);
       }
     } else if (effectiveThrottle < 0 && speedMs < -28 / 3.6) {
       effectiveThrottle = 0;
     }
     ...
     // Drive wheels (-Z forward => negate engineForce)
     const engineForce = -effectiveThrottle * this.definition.maxEngineForce;
     ```
   - `src/vehicles/VehicleController.ts:440-442, 479-491`:
     - `this.controller.setWheelSteering(steerIndices[i], this.currentSteer);`
     - `this.scratchSteerQuat.setFromAxisAngle(UP_Y, steer);`
     - `this.scratchSpinQuat.setFromAxisAngle(RIGHT_X, rot);`
     - `this.scratchLocalWheelQuat.multiplyQuaternions(this.scratchSteerQuat, this.scratchSpinQuat);`
   - `src/vehicles/VehicleController.ts:572-578, 785`:
     - `getSpeedMs()` returns `-this.controller.currentVehicleSpeed()`.
     - `getSpeedKmh()` returns `Math.abs(this.controller.currentVehicleSpeed()) * 3.6`.

3. **Collision Force Thresholds & `test_obstacle` Setup:**
   - `src/vehicles/VehicleController.ts:227-230, 666-674` (updated by `worker_gen3_r2`):
     - `chassisCollider` has `ActiveEvents.CONTACT_FORCE_EVENTS` and `contactForceEventThreshold = this.definition.mass * 14` (`18,200 N` for `1300 kg` sedan).
     - `handleCollisionForce` uses `threshold = this.definition.mass * 16` (`20,800 N`) and `damage = clamp((totalForceMagnitude / threshold - 1) * 14, 2, 45)`.
   - `src/vehicles/TrafficManager.ts:40-43, 482-514, 533, 1147-1171`:
     - `placeObstacleAheadOfVehicle(crashVehId, 12)` places a fixed `cuboid(1.8, 1.0, 1.0)` at `dist = 2.15 + 12 = 14.15m` along `(0,0,-1).applyQuaternion(v.getQuaternion())` at `oy = Math.max(1.0, pos.y - halfExt[1] + 1.0)` (`[0.41, 2.41]m` Y vs sedan chassis `[0.53, 1.75]m` Y), calling `world.propagateModifiedBodyPositionsToColliders()`.
     - `TrafficManager.fixedUpdate` calls `drainContactForceEvents()` before `physics.step(FIXED_DT)` (draining events from the previous step before `EventQueue(true)` auto-drains on the next `world.step`).
   - `tests/e2e/tier5-hardening.spec.ts:628-643` (`T5-04` Step 3): `taxi` (`hp <= 20`) passed `isExploded === true` after `placeObstacleAheadOfVehicle(..., 15)` + `KeyW` (by reversing into an obstacle/wall/vehicle within 10s, confirming `drainContactForceEvents` + `handleCollisionForce` do fire on `chassisCollider` vs static/dynamic colliders even when the other collider lacks `CONTACT_FORCE_EVENTS`).

4. **Downstream Consumers (`PlayerController`, `TrafficManager`, `WantedSystem`, `CameraRig`, `Tests`):**
   - `src/entities/PlayerController.ts:627-638`: `KeyW` sets `throttle = 1`; `KeyS` sets `brake = 1` if `speedMs > 1.5`, else `throttle = -0.75`; `steer = (aDown ? 1 : 0) - (dDown ? 1 : 0)`.
   - `src/vehicles/TrafficManager.ts:702-703`: `angleDiff = Math.atan2(fz * tx - fx * tz, fx * tx + fz * tz)`, `steer = clamp(angleDiff * 1.4, -1, 1)`.
   - `src/combat/WantedSystem.ts:630-631, 709-710, 736-763`: `angleDiff = Math.atan2(fz * ux - fx * uz, fx * ux + fz * uz)`, left probe `+0.55 rad` around `+Y`, right probe `-0.55 rad`, `steer = leftClear >= rightClear ? 0.85 : -0.85`, unstuck recovery `v.setControls(-0.75, 0, revSteer, false)`.
   - `src/entities/CameraRig.ts:241-264`: aligns behind `scratchVehicleFwd` (`-Z`), or `player.getVelocity()` when `speedMs > 1.5 && dot(vel, fwd) > 0`.
   - `tests/e2e/tier1-features.spec.ts:785-858, 914-960`, `tier2-boundaries.spec.ts:738-812`, `tier3-combinations.spec.ts:222-257`: `F7.T1..T5`, `F7.B1..B5`, `F8.T3` only assert `speedKmh` and scalar `distanceXZ(...) > ...`, never signed forward displacement; `F8.T4` / `T3-06` pass because `updateAiSlot` casts bumper rays along `-Z` even while `engineForce` drove AI in `+Z`.
   - `tests/e2e/tier5-hardening.spec.ts:125-151` (`driveStepToward`): uses `cross = fz * tx - fx * tz` (`cross > 0.12` -> `KeyA`, `cross < -0.12` -> `KeyD`).

---

## 2. Logic Chain

1. **Why `T5-13` Reached `122 KM/H` at `~150m` Behind `test_obstacle`:**
   - Per Obs. 2, `addWheel` sets `directionCs = (0, -1, 0)` and `axleCs = (1, 0, 0)`. In Rapier's `DynamicRayCastVehicleController`, wheel forward thrust acts along `axleCs × directionCs = (1, 0, 0) × (0, -1, 0) = (0, 0, -1)` (already `-Z` forward).
   - Negating `effectiveThrottle` at `VehicleController.ts:420` (`engineForce = -effectiveThrottle * maxEngineForce`) applied `-3500 N` per rear wheel on `KeyW`, accelerating all vehicles **backward (`+Z`)** (directly matching the user playtest report).
   - In `T5-13`, `placeObstacleAheadOfVehicle` put `test_obstacle` `14.15m` in `-Z`. Holding `KeyW` reversed the sedan in `+Z` away from `test_obstacle`, reaching `89→93 KM/H` at `8s` (`~88m` away in run 1) and `117→122 KM/H` at `12s` (`~150m` away in run 2, Obs. 1). Because `CameraRig` looks along `-Z` when `speedMs <= 1.5` (Obs. 4), `test_obstacle` remained visible straight ahead down the Churchgate street as the sedan backed away onto open ground.
   - This also proves `speedMs = -this.controller.currentVehicleSpeed()` (`VehicleController.ts:354`) was **negative** during `+Z` reversal: with `sedan.maxSpeedKmh = 125`, if `speedMs` had been positive (`+117 km/h`), the governor at `lines 372-377` would have reduced `effectiveThrottle` to `(125-117)/(125*0.15) = 0.427` (`2987 N`), which is **less** than linear damping drag (`1300 * 0.08 * 32.5 = 3380 N`), making acceleration from `117` to `122 KM/H` impossible. Thus `currentVehicleSpeed()` (using `setIndexForwardAxis = 2`, `+Z`) is positive in `+Z` and negative in `-Z`, meaning `speedMs = -this.controller.currentVehicleSpeed()` IS already positive when driving forward (`-Z`) and negative when reversing (`+Z`).

2. **Verification of All Signs After Fixing `VehicleController.ts:420`:**
   - **Drive force (`VehicleController.ts:420`):** Changing to `const engineForce = effectiveThrottle * this.definition.maxEngineForce;` makes `throttle > 0` accelerate along `-Z` (forward) and `throttle < 0` reverse along `+Z`.
   - **Speed & Governors (`VehicleController.ts:354, 368-381, 573, 785`):** Keep `speedMs = -this.controller.currentVehicleSpeed()`. When driving forward (`-Z`), `speedMs > 0` re-engages the `maxSpeedKmh` forward governor (`lines 368-378`); when reversing (`+Z`), `speedMs < 0` re-engages the `-28/3.6 m/s` reverse governor (`lines 379-381`).
   - **Braking/Reverse (`PlayerController.ts:630-634`):** Keep as-is. With `speedMs > 0` when moving forward, `KeyS` brakes (`brake = 1`) when `speedMs > 1.5` and reverses (`throttle = -0.75`) once slowed below `1.5 m/s`.
   - **Steering (`PlayerController.ts:637`, `VehicleController.ts:441, 486`, `TrafficManager.ts:702-703`, `WantedSystem.ts:630-631, 709-710, 763`, `tier5-hardening.spec.ts:137-149`):** Right-hand rotation around `+Y` by `+steer` rotates `(0, 0, -1)` toward `(-sin θ, 0, -cos θ)` (`-X` = LEFT). `KeyA` produces `steer = +1` (LEFT), `KeyD` produces `steer = -1` (RIGHT), and `atan2(fz * tx - fx * tz, fx * tx + fz * tz)` is positive when target is left of `-Z`. All steering signs and `WantedSystem` left/right obstacle probes (`lines 737, 751`) and unstuck reverse (`line 631`) are **already written for `-Z` forward driving** and must NOT be inverted.
   - **Camera (`CameraRig.ts:245`):** Keep as-is. `speedMs > 1.5` now activates velocity-aligned chase cam during forward driving.
   - **Crash Damage & `T5-13` (`VehicleController.ts:229, 668`, `tier5-hardening.spec.ts:1307-1328`):** With `-Z` forward drive restored, `KeyW` accelerates the `1300 kg` sedan over `11m` to `~10.9 m/s` (`~39 km/h`) in `~2.0s` sim time, hitting `test_obstacle` head-on (`F ≈ 850 kN` single-tick / `~170 kN` spread >> `20.8 kN` threshold). Note one minor test polish: in `T5-13:1308`, `holdKey(page, 'Space', 900)` only applies rear handbrake (`0.45 * maxBrakeForce` on rear wheels, `VehicleController.ts:427-436`), which can leave some forward coast or trigger rear drift (`speedKmh > 12`); `holdKey(page, 'KeyS', 750)` (or `Space` + `waitFrames`) is also fine, and `placeObstacleAheadOfVehicle(crashVehId, 12)` runs *after* `Space` + `waitFrames(2)`, so the obstacle is still directly `12m` ahead of the final heading.

---

## 3. Caveats

- **Read-only / `run_command` prohibited:** Changes were not applied or executed; verification relies on static code inspection, `test-failed-1.png` / `error-context.md` runtime evidence, and Rapier `.d.ts` definitions.
- **Visual wheel spin sign (`VehicleController.ts:487`):** `this.scratchSpinQuat.setFromAxisAngle(RIGHT_X, rot)` rotates `+Y` toward `+Z` for positive `rot`. Because Rapier's `wheelRotation(i)` implementation lives inside `rapier_wasm3d_bg.wasm` (not inspectable as source here), whether `wheelRotation(i)` returns `+` or `-` when rolling along `axleCs × directionCs = -Z` should be visually spot-checked after fixing line 420 (negate `rot` at line 487 to `-rot` only if wheels visually spin backward while driving forward).
- **`F7.T4` (`tier1-features.spec.ts:832-842`) / `F7.B4` (`tier2-boundaries.spec.ts:785-797`):** Check that `KeyS` from forward motion brakes properly without breaking `F7.B4` (which starts from `Space` standstill and holds `KeyS` 750ms).

---

## 4. Conclusion

1. **Required Source Fix (`src/vehicles/VehicleController.ts:419-420`):**
   ```ts
   // Drive wheels (axleCs × directionCs = (1,0,0) × (0,-1,0) = (0,0,-1) forward => positive engineForce)
   const engineForce = effectiveThrottle * this.definition.maxEngineForce;
   ```
   **Do NOT change** `speedMs = -this.controller.currentVehicleSpeed()` (`lines 354, 573, 785`), `PlayerController.ts` (`lines 627-638`), `TrafficManager.ts` (`lines 702-703`), `WantedSystem.ts` (`lines 630-631, 709-710, 763`), `CameraRig.ts` (`line 245`), or `VehicleController.ts` crash thresholds (`lines 229, 668`).

2. **Optional Test Enhancement (Recommended for `F7`/`T5-13` Regression Guard):**
   - `T5-13` (`tests/e2e/tier5-hardening.spec.ts:1307-1328`) should pass as-is once `VehicleController.ts:420` is fixed.
   - Optionally strengthen `F7.T1` or `F7.T4` (`tests/e2e/tier1-features.spec.ts`) to assert positive forward dot product (`(afterPos - beforePos) · vehicleForward > 0`) on `KeyW` so reverse-driving regressions cannot pass silently in future runs.

---

## 5. Verification Method

Run from `/Users/parth/code/mtown` after applying the single-line fix at `src/vehicles/VehicleController.ts:420`:
1. **Typecheck & Build:**
   - `npm run typecheck` (`npx tsc --noEmit && tsc -p tsconfig.node.json --noEmit`)
   - `npm run build`
2. **Targeted E2E Tests (Verify `T5-13`, `T5-04`, `F7`, `F8`, `T3-06`):**
   - `npx playwright test tests/e2e/tier5-hardening.spec.ts -g "T5-04|T5-13"`
   - `npx playwright test tests/e2e/tier1-features.spec.ts -g "F7|F8"`
   - `npx playwright test tests/e2e/tier2-boundaries.spec.ts -g "F7"`
   - `npx playwright test tests/e2e/tier3-combinations.spec.ts -g "T3-06"`
3. **Full Suite:**
   - `npm test`
4. **Manual/Visual Spot Check (Optional):**
   - Confirm in preview/playtest that `KeyW` drives forward (`-Z`), `KeyA` turns left, `KeyD` turns right, `KeyS` brakes then reverses (`<= 28 km/h`), and wheel meshes spin forward (`-rot` vs `rot` at `VehicleController.ts:487`).
5. **Invalidation Conditions:**
   - If `T5-13` still stalls with `hp === 100` after `VehicleController.ts:420` is fixed, log `(v.position, v.speed, v.hp)` inside the `T5-13` poll and check `onContactForceEvent` forces for `(chassisCollider, test_obstacle)`.
