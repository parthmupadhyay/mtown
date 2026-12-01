# E2E Test Infrastructure Specification (`TEST_INFRA.md`)

## 1. Opaque-Box, Requirement-Driven Philosophy

The `mtown` E2E Verification Suite treats the built Vite + Three.js + Rapier3D browser application (`http://127.0.0.1:4173`) as an **opaque black box**.

- **Authoritative Sources**: Every test case and expected assertion is derived strictly from:
  1. `ORIGINAL_REQUEST.md` (Requirements `R1`–`R5` and Acceptance Criteria `AC1`–`AC8`).
  2. `PROJECT.md` (Locked coordinate/physics conventions, collision groups, milestone contracts, and `MTownDebugAPI`).
  3. `src/core/types.ts` (Domain types, constants `LAT0`, `LON0`, `CHUNK_SIZE`, `SEA_LEVEL_Y`, `SPLASH_RESET_THRESHOLD_Y`, `SEAWALL_HEIGHT_M`, and `MTownDebugState` / `MTownDebugAPI`).
  4. Pre-built static map artifacts under `public/map-chunks/*` and `public/models/manifest.json`.
- **Zero White-Box Coupling**: E2E tests **never** import `src/` implementation classes or inspect internal private fields. TypeScript `import type` references are limited to `src/core/types.ts`.
- **Expected Output Derivation**:
  - Quantitative thresholds (`>= 25` road nodes/edges, `< 150` draw calls, `>= 35` AI traffic vehicles, `>= 75` pedestrians, `y < -1.2m` sea splash-reset, `3` vs `4` wheels, `1–5` wanted stars) come directly from `ORIGINAL_REQUEST.md` and `PROJECT.md`.
  - Lighting, physics, and locomotion tests compare relative before/after observable deltas (e.g., Night emissive > Day emissive; sprint displacement > walk displacement; RPG blast reduces nearby vehicle `hp` and increments `explosionsCount`).
  - Non-deterministic outputs (frame rate, exact spawn coordinates, exact frame timestamps) use bounded tolerances and finite-number invariants rather than brittle hardcoded literals.

### Four-Methodology Testing Framework

| Tier | Methodology | File | Minimum Quota | Purpose |
|------|-------------|------|---------------|---------|
| **Tier 1** | Category-Partition Testing | `tests/e2e/tier1-features.spec.ts` | **>= 80** (`>= 5` per feature `F1`–`F16`) | Verify every functional equivalence class & primary happy path across all 16 features. |
| **Tier 2** | Boundary Value Analysis (BVA) & Adversarial Corner Cases | `tests/e2e/tier2-boundaries.spec.ts` | **>= 80** (`>= 5` per feature `F1`–`F16`) | Probe thresholds, extremes, invalid/rapid inputs, empty/edge chunks, clamping, and error resilience. |
| **Tier 3** | Pairwise / Combinatorial Cross-Feature Interaction | `tests/e2e/tier3-combinations.spec.ts` | **>= 16** | Verify cross-module interactions across orthogonal feature pairs (`TimeOfDay × Vehicle`, `Weapon × Crowd × Police`, etc.). |
| **Tier 4** | Real-World Sandbox Workloads | `tests/e2e/tier4-scenarios.spec.ts` | **>= 8** | Multi-step end-to-end player sessions along Marine Drive, Nariman Point, Churchgate, and Chowpatty. |
| **Total** | **Full Opaque-Box Suite** | `tests/e2e/tier*.spec.ts` | **>= 184** | Complete requirement coverage prior to Tier 5 white-box hardening. |

---

## 2. Complete Feature Inventory (`F1`–`F16`) & Coverage Matrix

Every feature in `PROJECT.md` maps directly to `ORIGINAL_REQUEST.md` and has explicit Tier 1 and Tier 2 quotas:

| ID | Feature | Requirement Source | Observable Verification Surface | Tier 1 (>= 5) | Tier 2 (>= 5) |
|----|---------|--------------------|---------------------------------|---------------|---------------|
| **F1** | Offline OSM Map Pipeline | `R1`, `AC1` | `/map-chunks/manifest.json`, `road_graph.json`, `seawall.json`, `pedestrian_paths.json`, `chunk_<cx>_<cz>.json`, `world.roadNodeCount/EdgeCount` | Schema/bounds/origin, road graph `>=25` nodes & edges + valid node refs, seawall `>=200` pts + landward normals, pedestrian paths non-empty, sample chunk structure | Boundary chunks (`-7_-8`, `2_7`), sea-only vs dense inland chunks, positive finite road edge lengths, projection bounds consistency, zero external URLs in static JSON |
| **F2** | Core Engine, Physics & Input | `R1`, `R2`, `AC2` | `#app canvas`, WebGL2 context, `frameCount`, `fps`, `InputManager` responses, `window.__MTOWN_DEBUG__` | WebGL2 ready, monotonic `frameCount`, finite `fps > 0`, keyboard input tracking without errors, full `MTownDebugAPI` methods present | Idle 60-frame stability (no `NaN`), multi-key chord (`W+A+Shift+Space`), rapid/zero-duration key presses, unmapped keys (`F12`, `Backquote`), viewport resize resilience |
| **F3** | AssetLoader & Procedural Fallbacks | `R3`, `AC3`, `AC5` | `/models/manifest.json`, `assets.loadedGlb`, `assets.proceduralFallbacks`, vehicle `wheelCount` & `wheelWorldPositions` | Manifest loads HTTP 200 with zero 404s, fallback status populated when `.glb` absent, 4-wheel vehicles (`taxi/bus/sedan/police`) report 4 wheels, 3-wheel `rickshaw` reports 3 wheels, character fallbacks mount crowds/player | Distinct non-coincident wheel positions, wheel transforms update as vehicle drives, rickshaw strictly 3 wheels, zero network errors for absent `.glb` assets, finite wheel coordinates across all active vehicles |
| **F4** | Chunk Streaming & Landmarks | `R2`, `AC4` | `world.activeChunks`, `world.buildingMeshes`, `player.position` across Nariman Point / Churchgate / Chowpatty | Initial `activeChunks > 0`, `buildingMeshes > 0`, driving/moving south streams Nariman Point chunks, moving north streams Chowpatty/Wankhede chunks, map stats match manifest | `activeChunks <= 9` (3×3 streaming cap), crossing `250m` chunk borders cleans old chunks, rapid cross-map teleport stability, edge-of-bounds chunks do not crash, finite landmark geometry |
| **F5** | Coastline, Tetrapods, Beach & Sea | `R2`, `AC4` | `world.hasOcean`, `world.hasSeawall`, `player.grounded`, `player.position[1]`, `moveVehicleToSea` | `hasOcean === true`, `hasSeawall === true`, Marine Drive land collider supports player (`y >= 0`), seawall coastal boundary supports entities (`0..1.1m`), Chowpatty north curve retains ocean + coast | No `y=0` ground plane over Arabian Sea (vehicle falls past `y < -1.2m`), `SEAWALL_HEIGHT_M` collision without `NaN`, far north beach curve `z < -1000` integrity, `SEA_LEVEL_Y = -1.5` consistency, repeated coastal impacts remain finite |
| **F6** | Queen's Necklace Lighting Cycle | `R2`, `AC4` | `timeOfDay`, `lighting.*Emissive`, `world.streetlightInstances`, `#hud-root` | Boots in `DAY`, `T` transitions `DAY -> SUNSET`, `T` transitions `SUNSET -> NIGHT`, `T` wraps `NIGHT -> DAY`, `streetlightInstances > 0` & Night `streetlightEmissive` / `windowEmissive` / `headlightEmissive` > Day | `SUNSET` intermediate lighting distinct from Day/Night, Wankhede `floodlightEmissive` rises at Night, rapid 10× `T` toggles cycle cleanly mod 3, holding `T` does not glitch state, gradual progression leaves `T` toggle deterministic |
| **F7** | Drivable Mumbai Vehicles | `R3`, `AC5` | `player.mode`, `player.vehicleId`, `player.speedKmh`, `VehicleStateSnapshot` across all 5 archetypes | Drive `taxi`, `bus`, `rickshaw`, `sedan`, `police`; `W` accelerates (`speedKmh > 0`), `S` brakes/reverses, `A`/`D` steers trajectory, `Space` handbrake/drift, Night mode turns on vehicle headlight emissives | Speed remains bounded & finite, 3-wheel `rickshaw` stays drivable in tight turns, heavy `bus` turns/accelerates cleanly, `hp <= 0` marks `isExploded === true` & disables driving, wheel world positions track chassis rotation |
| **F8** | Pooled AI Traffic & Sea Reset | `R3`, `AC5` | `traffic.activeCount`, `traffic.vehicles[]`, `isBraking`, `hornCount`, `splashResetCount` | `activeCount >= 35`, diverse Mumbai archetypes (`taxi/bus/rickshaw/sedan`), AI advances along road waypoints, `placeObstacleAheadOfVehicle` causes `isBraking` + `hornCount` increase, `moveVehicleToSea` resets vehicle to road (`y >= 0`, `splashResetCount++`) | `clearTestObstacles` resumes blocked traffic, consecutive sea resets increment `splashResetCount`, >450m vehicles recycle maintaining `activeCount >= 35`, close (`6m`) vs medium (`15m`) obstacles brake without tunneling, traffic collisions remain finite |
| **F9** | On-Foot Controller & Camera | `R4`, `AC6` | `player.mode === 'ON_FOOT'`, `player.position`, `player.velocity`, `player.grounded`, `aimCameraAt` | Initial `ON_FOOT` grounded spawn, `W`/`A`/`S`/`D` locomotion, `ShiftLeft + W` sprint faster than walk, `Space` jump (`!grounded` -> land), `aimCameraAt` rotates camera toward target | Curb `autostep` crosses sidewalk-to-road smoothly, building colliders block penetration, holding `Space` does not cause infinite flight, aiming while walking moves smoothly, diagonal `W+D` movement remains normalized/finite |
| **F10** | Seamless Vehicle Hijacking | `R4`, `AC6` | `player.mode`, `player.vehicleId`, `VehicleStateSnapshot.isPlayerControlled` | `teleportPlayerNearVehicle` + `E` enters vehicle (`IN_VEHICLE`), hijacked vehicle responds to `W`/`A`/`S`/`D`, second `E` exits (`ON_FOOT`, `vehicleId === null`), works on `bus` (bounds-based proximity), works across multiple traffic vehicles | `E` far from vehicles (`> 2.5m`) stays `ON_FOOT`, rapid double `E` does not corrupt mode/vehicleId, exiting a moving vehicle places player safely outside & above sea, re-hijacking same vehicle works, hijacking moving AI vehicle transfers control cleanly |
| **F11** | Promenade & Sidewalk Crowds | `R4`, `AC6`, `AC7` | `crowds.activeCount`, `strollingCount`, `fleeingCount`, `ragdollCount`, `getNearestPedestrianPos` | `activeCount >= 75`, pedestrians start in `STROLL` (`strollingCount > 0`), gunshot near ped triggers `FLEE` (`fleeingCount > 0`), explosion near peds triggers `FLEE`/`RAGDOLL`, vehicle impact triggers `RAGDOLL` (`ragdollCount > 0`) | Distant gunfire does not corrupt active count (`>= 75`), `strolling + fleeing + ragdoll === activeCount` invariant, ragdolled peds stay bounded/finite, promenade peds stay landward of sea, repeated gunfire sustains `FLEE` cleanly |
| **F12** | Aiming & Hitscan Weapons | `R5`, `AC7` | `player.weaponSlot`, `player.isAiming`, `combat.shotsFired`, vehicle `hp` | Slots `1`–`4` select cleanly, Right-Click toggles `isAiming`, Left-Click slot `2` (Pistol) increments `shotsFired`, holding Left-Click slot `3` (Rifle) fires automatic burst, Left-Click slot `1` (Unarmed) fires 0 shots | Weapon switch while aiming preserves valid state, hitscan aimed at vehicle lowers `hp`, rapid `1->2->3->4->1` switching settles on slot `1`, Left-Click while `IN_VEHICLE` does not trigger on-foot gunshots, `shotsFired` non-negative monotonic |
| **F13** | RPG Launcher & Chain Explosions | `R5`, `AC7` | `combat.rocketsFired`, `combat.explosionsCount`, vehicle `hp` & `isExploded` | Slot `4` equips RPG, Left-Click increments `rocketsFired`, rocket impact increments `explosionsCount`, blast lowers nearby vehicle `hp` & imparts impulse, `hp <= 0` triggers explosion & chain damage to nearby vehicle | Firing RPG into open sky/sea does not crash, close-range blast remains finite, rapid clicks respect RPG cooldown, destroyed vehicle stays `isExploded === true`, `explosionsCount` monotonically non-decreasing |
| **F14** | 5-Star Mumbai Police Pursuit | `R5`, `AC7` | `police.wantedStars`, `police.heat`, `police.activeUnits`, `police.roadblockCount`, `police.units[]` | Starts at `0` stars / `0` units, crime escalates `wantedStars >= 1` & `heat > 0`, `activeUnits >= 1` Police Jeep spawns & pursues player, sustained crimes escalate stars upward, higher stars spawn additional units/roadblocks | `wantedStars` clamped to `[0, 5]`, `units.length === activeUnits`, Police Jeep is drivable/damageable, pursuing units stay valid on land/reset from sea, non-violent walking keeps `wantedStars === 0` |
| **F15** | Gameplay HUD & Perf Overlay | `R5` | `#hud-root` DOM text, `pointer-events`, speed/weapon/health/time/stars/perf indicators | `#hud-root` mounts non-empty HUD, updates weapon label across `1`–`4`, updates time-of-day across `T`, displays vehicle speed in `km/h` while driving, displays health/wanted stars & toggleable FPS/draw-call overlay | `#hud-root` has `pointer-events: none`, rapid weapon/time toggles stay synced, health updates on damage, exiting vehicle clears driving speed, repeated perf overlay toggles cause zero DOM leaks |
| **F16** | Performance & Runtime Purity | `AC3`, `AC8` | `drawCalls`, `triangles`, `fps`, `frameCount`, Purity Guards (`pageerror`, `console.error`, `status >= 400`, external URLs) | `drawCalls < 150` in `DAY` full sim, `drawCalls < 150` in `NIGHT` full sim, zero `pageerror` & `console.error`, zero HTTP `>= 400` responses, zero external network requests | `drawCalls < 150` while driving across chunks, `drawCalls < 150` during explosions + police pursuit, `triangles > 0` & finite `fps > 0`, frame progression without stalls, zero `NaN` across all `MTownDebugState` numeric fields |

---

## 3. Tier 3 Pairwise & Tier 4 Real-World Scenario Blueprints

### Tier 3: Cross-Feature Pairwise Interactions (`>= 16` cases)
1. **F6 × F7**: Night mode (`NIGHT`) + driving each vehicle archetype activates headlight emissives while keeping `drawCalls < 150`.
2. **F6 × F11**: Night mode (`NIGHT`) + promenade crowd panic (`FLEE`) maintains instanced rendering under `< 150` draw calls.
3. **F7 × F8**: Player driving a hijacked vehicle collides/blocks an AI traffic vehicle -> AI brakes & honks while player vehicle remains controllable.
4. **F8 × F5**: Hijacked player vehicle driven west over seawall/into sea (`y < -1.2m`) triggers splash-reset back onto road while keeping player alive.
5. **F9 × F10**: Sprint (`Shift + W`) + jump (`Space`) near vehicle then `E` hijack transitions cleanly without retaining sprint/airborne lock.
6. **F10 × F7 (`bus`)**: Bounds-based `E` hijack on oversized `bus` + driving + `E` exit places player safely outside bus bounding box.
7. **F10 × F14**: Hijacking a pursuing `police` Jeep (`wantedStars >= 1`) transfers player into Police Jeep while pursuit system remains consistent.
8. **F11 × F12**: Aiming (`Right-Click`) + firing Assault Rifle (`3`) near promenade pedestrians triggers `FLEE` and hitscan/ragdoll interaction.
9. **F11 × F13**: Firing RPG (`4`) near traffic & pedestrians triggers simultaneous `explosionsCount++`, vehicle damage, and `FLEE`/`RAGDOLL` crowd reaction.
10. **F13 × F14**: RPG chain explosion destroying multiple vehicles escalates `wantedStars` and spawns pursuing Police Jeeps.
11. **F12 × F15**: Cycling `1`–`4` + `Right-Click` aim + firing updates HUD weapon indicator synchronously.
12. **F6 × F15**: Cycling `DAY -> SUNSET -> NIGHT -> DAY` updates HUD time-of-day indicator synchronously.
13. **F4 × F7**: High-speed `sedan` / `taxi` drive along Marine Drive crosses chunk boundaries (`activeChunks <= 9`) without stalling physics.
14. **F4 × F8**: Driving >500m north/south triggers AI traffic >450m recycling so `traffic.activeCount` stays `>= 35`.
15. **F3 × F13**: Destroying procedural-fallback `rickshaw` (3 wheels) and `taxi` (4 wheels) via RPG validates damage & explosion state without mesh/wheel `NaN`.
16. **F14 × F16**: Multi-star Police pursuit (`activeUnits >= 2`) + Night lighting + active traffic/crowds stays strictly `< 150` draw calls with zero purity errors.

### Tier 4: Real-World Sandbox Scenarios (`>= 8` cases)
1. **Queen's Necklace Night Cruise**: Boot -> toggle to `NIGHT` -> hijack `taxi` -> cruise along Marine Drive promenade -> verify streetlights, headlights, `drawCalls < 150`, exit cleanly.
2. **BEST Double-Decker Coastal Commute**: Locate/teleport near `bus` -> hijack `bus` -> drive across chunk boundaries toward Nariman Point -> verify AI traffic yields/brakes -> exit safely.
3. **Auto-Rickshaw Promenade Drift & Sea Rescue**: Hijack 3-wheel `rickshaw` -> accelerate + steer/handbrake drift -> trigger sea drop (`moveVehicleToSea`) -> verify automatic road recovery (`y >= 0`, `splashResetCount++`) -> continue driving.
4. **Chowpatty Beach & Wankhede Northern Run**: Drive/navigate north toward Girgaon Chowpatty & Wankhede -> verify chunk streaming, coastal ocean/seawall presence, and Wankhede night floodlights.
5. **Promenade Shootout & Crowd Stampede**: Equip Pistol (`2`) & Assault Rifle (`3`) near promenade pedestrians -> aim & fire bursts -> verify `STROLL -> FLEE` panic, `shotsFired++`, and `wantedStars >= 1`.
6. **Marine Drive RPG Pileup & Chain Explosion**: Block traffic (`placeObstacleAheadOfVehicle`) -> equip RPG (`4`) -> aim at clustered traffic -> fire rocket -> verify blast impulse, `explosionsCount++`, cascading damage, and crowd `RAGDOLL`/`FLEE`.
7. **5-Star Mumbai Police Pursuit Survival**: Escalate crimes with RPG/rifle until `wantedStars >= 3` -> evade pursuing Police Jeeps in a hijacked `sedan` -> verify active pursuing units track player & HUD reflects wanted stars.
8. **Full Sandbox Loop (On-Foot -> Hijack -> Combat -> Night -> Perf Audit)**: Complete multi-phase session covering `ON_FOOT` sprint/jump, `IN_VEHICLE` driving, `NIGHT` toggle, combat + wanted escalation, HUD telemetry, and final `< 150` draw-call & zero-purity-violation audit.

---

## 4. Test Architecture & SwiftShader Execution Rules

### File Layout (`tests/e2e/`)
```
tests/e2e/
├── smoke.spec.ts                  # Existing M1 scaffold smoke check (do not modify)
├── helpers/
│   └── mtown-harness.ts           # Typed Playwright harness & Purity Guard wrapper
├── tier1-features.spec.ts         # >= 80 Category-Partition tests (F1..F16)
├── tier2-boundaries.spec.ts       # >= 80 BVA & adversarial tests (F1..F16)
├── tier3-combinations.spec.ts     # >= 16 Pairwise cross-feature tests
└── tier4-scenarios.spec.ts        # >= 8 Real-world sandbox workload scenarios
```

### Shared WebGL Context Pattern (SwiftShader Performance)
`playwright.config.ts` runs Chromium sequentially (`workers: 1`, `fullyParallel: false`, `timeout: 60_000`) with software WebGL (`--use-gl=angle --use-angle=swiftshader`). To avoid booting Rapier3D WASM and compiling Three.js shaders 180+ times:

1. **Tiers 1–3 (`test.describe.configure({ mode: 'serial' })`)**:
   - Group tests into focused `test.describe` blocks (e.g., 1 block per feature `F1`–`F16`, or logical subsystems).
   - Open **one shared `Page`** per `test.describe` in `test.beforeAll`, attach `attachPurityGuards(page)`, and run `bootMTown(page)`.
   - Clean up deterministic state between tests (`clearTestObstacles(page)`, `ensurePlayerMode(page, 'ON_FOOT')`, `selectWeaponSlot(page, 1)`, `cycleTimeOfDayTo(page, 'DAY')` as needed).
   - Assert `purity.assertClean()` in `test.afterEach` / `test.afterAll` and close the shared page in `test.afterAll`.
2. **Tier 4 (Fresh Page Per Scenario)**:
   - Each Tier 4 scenario runs against a fresh Playwright `page` fixture (`bootMTown(page)` + `attachPurityGuards(page)`) so destructive sandbox runs (explosions, 5-star police, vehicle destruction) are 100% isolated from one another.

### Purity Guard Contract (`attachPurityGuards`)
Every E2E test file **must** attach `attachPurityGuards(page)` before `bootMTown(page)` and verify zero violations:
- `pageerror`: 0 uncaught runtime exceptions.
- `console` (`error`): 0 `console.error(...)` logs.
- `response` (`status >= 400`): 0 failed HTTP requests (including `/models/*.glb` — `AssetLoader` must consult `/models/manifest.json` so missing `.glb` files never produce 404s).
- `request`: 0 external network requests (`origin !== 'http://127.0.0.1:4173'`, ignoring `data:` and `blob:` URIs).

### Verification Commands
- **Typecheck (app + test harness + specs)**: `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit`)
- **Rebuild Offline Map Chunks**: `npm run build-map`
- **Production Build**: `npm run build`
- **Full E2E Suite**: `npm test` (runs `playwright test` against built `vite preview` at `http://127.0.0.1:4173`)
- **Targeted Tier Run**: `npx playwright test tests/e2e/tier1-features.spec.ts`
