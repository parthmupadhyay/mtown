# M2 Core & AssetLoader Implementation Handoff Report

## 1. Observation

Implemented all five Milestone M2 modules within the exclusive write scope without modifying `src/core/types.ts` or `src/main.ts`, and without invoking `run_command`:

- **`/Users/parth/code/mtown/src/core/EventBus.ts` (lines 1–112):**
  - Implements `IEventBus` (`src/core/types.ts:251–262`) over `EngineEventMap`.
  - Uses `private readonly listeners = new Map<keyof EngineEventMap, ListenerFn[]>()` (`line 11`), an indexed `for (let i = 0, len = list.length; i < len; i++)` dispatch loop in `emit()` (`lines 65–67`) for zero heap allocation, and `emitDepth` + `pendingRemovals` / `pendingClear` (`lines 12–14, 49–52, 62–89, 105–111`) for safe re-entrant `off()` / `clear()` during `emit()`.
- **`/Users/parth/code/mtown/src/core/InputManager.ts` (lines 1–265):**
  - Implements `IInputManager` (`src/core/types.ts:264–276`) plus `setPhase('fixed' | 'render')` (`lines 35–37`), `setPointerLockElement(element)` (`lines 39–48`), `getLookDelta(out)` (`lines 76–78`), and `endFixedStep()` (`lines 113–117`).
  - Maintains separate fixed-step (`justPressedFixed`, `justReleasedFixed`, `mousePressedFixed`) and render-frame (`justPressedRender`, `justReleasedRender`, `mousePressedRender`) edge sets (`lines 11–18, 54–74`) so multi-substep frames do not double-fire and zero-substep frames do not drop edges.
  - Ignores key-repeat edge insertions (`if (!e.repeat)` at `line 138`), prevents `contextmenu` (`line 206`), clears state on `blur` / `visibilitychange` (`lines 209–232`), wraps `requestPointerLock()` in `try/catch` + `.catch(() => {})` (`lines 94–111`), and provides non-locked drag fallback in `onMouseMove` (`lines 183–199`).
- **`/Users/parth/code/mtown/src/core/PhysicsWorld.ts` (lines 1–141):**
  - Implements `IPhysicsWorld` (`src/core/types.ts:278–300`) plus `getEventQueue()` (`lines 25–27`).
  - Calls `await RAPIER.init()`, creates `RAPIER.World({ x: 0, y: -9.81, z: 0 })` with `timestep = FIXED_DT`, `RAPIER.EventQueue(true)`, and pre-allocates `this.scratchRay` inside `initInternal()` (`lines 39–48`).
  - Exports `normalizeRayFilterGroups(filterGroups)` (`lines 5–8`: `(u >>> 16) === 0 ? (((0xffff << 16) | (u & 0xffff)) >>> 0) : u`) and passes `excludeCollider` natively as Rapier's 6th argument (`filterExcludeCollider`) on `castRay` (`lines 60–79`) and `castRayAndGetNormal` (`lines 81–100`) with `RAPIER.QueryFilterFlags.EXCLUDE_SENSORS` and zero per-ray allocations.
- **`/Users/parth/code/mtown/src/core/Engine.ts` (lines 1–642):**
  - Implements `IEngine` (`src/core/types.ts:328–345`), resolving/reusing `#mtown-canvas` inside `#app` (`lines 612–641`), setting `canvas.dataset.webglReady = 'true'` (`line 193`), and configuring `THREE.WebGLRenderer` with `THREE.PCFShadowMap` (`line 192`, avoiding removed `PCFSoftShadowMap` in `three@^0.187.0`).
  - Sets up `sunLight` (`1024×1024`, `±75m` ortho frustum, `sunLight.target` added to `scene` at `lines 200–213`), `setShadowFocus(x, y, z)` (`lines 239–243`) with texel-snapped `applyShadowFocus` (`lines 529–541`), `hemiLight`, `FogExp2`, and all 9 `SharedWorldMaterials` (`lines 550–610`).
  - Implements the Queen's Necklace Day/Sunset/Night cycle (`DAY_KEYFRAME`, `SUNSET_KEYFRAME`, `NIGHT_KEYFRAME` at `lines 52–104`) with gradual progression (`advanceTimeOfDay`, `lines 421–447`) and instant `KeyT` toggle (`line 373–374`) calling `cycleTimeOfDay()` → `setTimeOfDay(next, true)` (`lines 253–275`), synchronously updating all lights, fog, sky, and material emissives before `renderer.render()`.
  - Runs a fixed `60Hz` (`FIXED_DT`) loop capped at `MAX_SUBSTEPS_PER_FRAME = 6`, calling `fixedUpdate` → `physics.step` → `input.endFixedStep()` in `'fixed'` phase, then `update(dt, alpha)` → `renderer.render()` → `renderStats` capture (`drawCalls`, `triangles`, `frameCount`, `fps`) → `input.endFrame()` in `'render'` phase (`lines 335–411`) with pre-allocated scratch vectors/telemetry objects.
- **`/Users/parth/code/mtown/src/core/AssetLoader.ts` (lines 1–693):**
  - Implements `IAssetLoader` (`src/core/types.ts:373–381`) accepting `Pick<SharedWorldMaterials, 'vehicleHeadlight'>` (`line 197`).
  - `preloadAll()` (`lines 229–235, 283–352`) unions `AVAILABLE_MODELS` (`virtual:model-manifest`) and `/models/manifest.json`, validates `res.ok`, non-`text/html` `content-type`, `byteLength >= 12`, and little-endian GLB magic `0x46546c67` before calling `gltfLoader.parseAsync(buffer, '/models/')`.
  - Supports `.glb` cloning (`gltf.scene.clone(true)` for vehicles, `SkeletonUtils.clone` + `THREE.AnimationMixer` clip registration for characters at `lines 420–458`) and material tint overrides (`applyTintToMesh`, `lines 654–692`).
  - Procedural fallbacks (`lines 460–567`) build a single vertex-colored merged `bodyMesh` via `mergeGeometries`, shared `vehicleHeadlight` meshes, `3` separated wheels for `rickshaw` and `4` for `taxi`/`bus`/`sedan`/`police`, with `geom.rotateZ(Math.PI / 2)` baked into wheel `CylinderGeometry` (`lines 632–642`) so local `+X` is the axle.

## 2. Logic Chain

1. All type contracts and module imports were verified against `src/core/types.ts`, `tsconfig.json` (`strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`), and installed `.d.ts` files in `node_modules/@types/three` and `node_modules/@dimforge/rapier3d-compat`.
2. `EventBus` eliminates per-emit allocations and prevents skipped/corrupted iteration during re-entrant `off()` by deferring removals whenever `emitDepth > 0`.
3. `InputManager` avoids input loss on >60Hz monitors and double-triggers on multi-substep frames by splitting edge sets into `'fixed'` and `'render'` phases cleared independently by `Engine`.
4. `PhysicsWorld` avoids silent raycast misses for 16-bit category masks via `normalizeRayFilterGroups` and avoids JS closure allocations via Rapier's native `filterExcludeCollider` parameter.
5. `Engine` avoids Three.js r187's `PCFSoftShadowMap` warning by using `THREE.PCFShadowMap`, prevents shadow swimming via texel-snapped `±75m` ortho frustum tracking, and guarantees immediate lighting/emissive updates on `KeyT` before rendering.
6. `AssetLoader` eliminates speculative `.glb` 404s via manifest + `AVAILABLE_MODELS` gating + magic-header checks, and preserves local `+X` wheel axle alignment under M4 quaternion updates by baking `rotateZ(Math.PI / 2)` into wheel geometry vertices.

## 3. Caveats

- **Build/Typecheck Not Executed Here:** Per the dispatch constraint forbidding `run_command`, `npm run typecheck`, `npm run build`, and `npm test` have not been executed in this worker session and must be run by the parent session.
- **Scope Boundary:** `src/main.ts` and `src/core/types.ts` were left untouched per the exclusive write scope; `src/main.ts` still hosts the M1 scaffold until M2/M6 wiring updates it.

## 4. Conclusion

All five M2 core modules (`EventBus.ts`, `InputManager.ts`, `PhysicsWorld.ts`, `Engine.ts`, `AssetLoader.ts`) are implemented, internally consistent with `src/core/types.ts` and `explorer_m2/handoff.md`, and ready for parent typecheck, build, and downstream M3/M4 integration.

## 5. Verification Method

Run from `/Users/parth/code/mtown`:
1. `npm run typecheck` — confirms zero TypeScript errors across `src/core/*.ts` under `strict: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, and `noUnusedParameters: true`.
2. `npm run build` — confirms clean Vite production bundle with `virtual:model-manifest` and `@dimforge/rapier3d-compat`.
3. `npm test` — confirms existing Playwright WebGL smoke suite passes (and once wired into `main.ts`/`GameApp.ts`, verify `KeyT` toggles `DAY -> SUNSET -> NIGHT` with strictly increasing `lighting.streetlightEmissive`/`windowEmissive`, zero `/models/*.glb` 404s, and `createVehicle('rickshaw').wheels.length === 3` / 4-wheelers `=== 4`).
4. **Invalidation Conditions:** Any `tsc --noEmit` error, any r187 `PCFSoftShadowMap` console warning, any per-frame allocation in `Engine.onAnimationFrame`, or any unguarded `/models/*.glb` 404 invalidates this handoff.
