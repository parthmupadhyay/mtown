# E2E Test Suite Ready (`TEST_READY.md`)

**Status**: COMPLETE (Static Verification Passed — Runtime Execution Pending M2–M6 Integration)  
**Test Runner**: `npm test` (`npx playwright test`)  
**Typecheck Command**: `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.node.json --noEmit`)  
**Targeted Tier Commands**:
- `npx playwright test tests/e2e/smoke.spec.ts`
- `npx playwright test tests/e2e/tier1-features.spec.ts`
- `npx playwright test tests/e2e/tier2-boundaries.spec.ts`
- `npx playwright test tests/e2e/tier3-combinations.spec.ts`
- `npx playwright test tests/e2e/tier4-scenarios.spec.ts`
- `npx playwright test tests/e2e/tier5-hardening.spec.ts`

---

## Coverage Summary

| Tier | Methodology | File | Required Quota | Actual Count | Status |
|------|-------------|------|----------------|--------------|--------|
| **Smoke** | M1 Scaffold & Offline Map Artifacts | `tests/e2e/smoke.spec.ts` | 1 | **1** | Complete |
| **Tier 1** | Category-Partition Testing (`F1`–`F16`) | `tests/e2e/tier1-features.spec.ts` | >= 80 (>= 5/feature) | **85** (5–6/feature) | Complete |
| **Tier 2** | Boundary Value Analysis & Adversarial (`F1`–`F16`) | `tests/e2e/tier2-boundaries.spec.ts` | >= 80 (>= 5/feature) | **83** (5–6/feature) | Complete |
| **Tier 3** | Pairwise Cross-Feature Interactions | `tests/e2e/tier3-combinations.spec.ts` | >= 16 | **19** | Complete |
| **Tier 4** | Real-World Sandbox Workloads | `tests/e2e/tier4-scenarios.spec.ts` | >= 8 | **9** | Complete |
| **Tier 5** | White-Box Adversarial Hardening & Bug Regression | `tests/e2e/tier5-hardening.spec.ts` | >= 12 | **13** | Complete |
| **Total (Tiers 1–5)** | **Full E2E & Hardening Suite** | `tests/e2e/tier*.spec.ts` | **>= 196** | **209** (+1 smoke = **210**) | **Complete** |

Shared Test Harness: `tests/e2e/helpers/mtown-harness.ts` (typed Playwright wrapper around `window.__MTOWN_DEBUG__`, `#hud-root`, `#app canvas`, and `attachPurityGuards` enforcing zero `console.error`, zero `pageerror`, zero HTTP `>= 400`, and zero external network requests).

---

## Feature Checklist (`F1`–`F16`)

| ID | Feature | Requirements | Tier 1 | Tier 2 | Tier 3 / Tier 4 / Tier 5 Coverage | Status |
|----|---------|--------------|--------|--------|-----------------------------------|--------|
| **F1** | Offline OSM Map Pipeline | `R1`, `AC1` | 6 | 5 | `T3-03`, `T4-01`..`T4-09`, `T5-06`, `T5-07` | Covered |
| **F2** | Core Engine, Physics & Input | `R1`, `R2`, `AC2` | 5 | 5 | `T3-01`..`T3-19`, `T4-01`..`T4-09`, `T5-01`, `T5-02` | Covered |
| **F3** | AssetLoader & Procedural Fallbacks | `R3`, `AC3`, `AC5` | 6 | 5 | `T3-16`, `T4-01`, `T4-03`, `T5-01`, `T5-04` | Covered |
| **F4** | Chunk Streaming & Landmarks | `R2`, `AC4` | 5 | 5 | `T3-03`, `T3-04`, `T3-05`, `T4-04`, `T4-09`, `T5-07` | Covered |
| **F5** | Coastline, Tetrapods, Beach & Sea | `R2`, `AC4` | 5 | 5 | `T3-07`, `T4-03`, `T4-04`, `T5-03`, `T5-06`, `T5-09` | Covered |
| **F6** | Queen's Necklace Lighting Cycle | `R2`, `AC4` | 6 | 6 | `T3-01`, `T3-02`, `T3-14`, `T3-19`, `T4-01`, `T4-04`, `T4-09`, `T5-01`, `T5-12` | Covered |
| **F7** | Drivable Mumbai Vehicles | `R3`, `AC5` | 6 | 6 | `T3-01`, `T3-04`, `T3-06`, `T3-10`, `T3-11`, `T4-01`..`T4-05`, `T4-08`, `T4-09`, `T5-04`, `T5-13` | Covered |
| **F8** | Pooled AI Traffic & Sea Reset | `R3`, `AC5` | 5 | 5 | `T3-05`, `T3-06`, `T3-07`, `T4-02`, `T4-03`, `T4-04`, `T4-09`, `T5-05`, `T5-13` | Covered |
| **F9** | On-Foot Controller & Camera | `R4`, `AC6` | 5 | 5 | `T3-08`, `T3-09`, `T4-05`, `T5-02`, `T5-06` | Covered |
| **F10** | Seamless Vehicle Hijacking | `R4`, `AC6` | 5 | 5 | `T3-08`, `T3-10`, `T3-11`, `T3-18`, `T4-01`..`T4-05`, `T4-08`, `T4-09`, `T5-06`, `T5-10`, `T5-13` | Covered |
| **F11** | Promenade & Sidewalk Crowds | `R4`, `AC6`, `AC7` | 5 | 5 | `T3-13`, `T3-14`, `T3-15`, `T4-05`, `T4-06`, `T4-07`, `T4-09`, `T5-08`, `T5-09`, `T5-12` | Covered |
| **F12** | Aiming & Hitscan Weapons | `R5`, `AC7` | 6 | 5 | `T3-09`, `T3-12`, `T3-13`, `T4-06`, `T5-02`, `T5-03`, `T5-04`, `T5-08` | Covered |
| **F13** | RPG Launcher & Chain Explosions | `R5`, `AC7` | 5 | 5 | `T3-15`, `T3-16`, `T3-17`, `T4-07`, `T4-08`, `T5-03`, `T5-04`, `T5-09`, `T5-12` | Covered |
| **F14** | 5-Star Mumbai Police Pursuit | `R5`, `AC7` | 5 | 5 | `T3-17`, `T3-18`, `T3-19`, `T4-06`, `T4-07`, `T4-08`, `T4-09`, `T5-10`, `T5-11`, `T5-12`, `T5-13` | Covered |
| **F15** | Gameplay HUD & Perf Overlay | `R5` | 5 | 5 | `T3-02`, `T3-12`, `T3-19`, `T4-01`, `T4-06`..`T4-09`, `T5-02`, `T5-11` | Covered |
| **F16** | Performance & Runtime Purity | `AC3`, `AC8` | 5 | 6 | `T3-01`, `T3-04`, `T3-14`, `T3-19`, `T4-01`, `T4-04`, `T4-09`, `T5-01`, `T5-12` | Covered |

---

## Static Audit Notes & Runtime Execution Status

1. **Static Audit Verified**:
   - All 7 files under `tests/e2e/` (`smoke.spec.ts`, `helpers/mtown-harness.ts`, `tier1-features.spec.ts`, `tier2-boundaries.spec.ts`, `tier3-combinations.spec.ts`, `tier4-scenarios.spec.ts`, `tier5-hardening.spec.ts`) maintain strict opaque-box separation: zero imports from `src/` runtime modules, `import type` (plus locked constants in `src/core/types.ts`) only.
   - Zero `enum`, `namespace`, or parameter-property syntax (`tsconfig.node.json` `erasableSyntaxOnly: true` & `verbatimModuleSyntax: true`), and all imported symbols/locals are referenced (`noUnusedLocals: true`, `noUnusedParameters: true`).
   - All `test.describe` blocks and isolated tests in Tiers 1–5 attach `attachPurityGuards(page)` and assert clean console/page errors, zero HTTP `>= 400` responses, and zero external network requests.
   - Tier 5 (`T5-01`..`T5-13`) covers all 27 white-box gaps (`G01`–`G27`) plus regression verification (`T5-13`) for Rapier contact-force collision damage (`TrafficManager` + `VehicleController`) and hijacked roadblock jeep reclaim at `0★` (`WantedSystem`).
2. **Runtime Execution Pending**:
   - Command execution (`npm run typecheck`, `npm run build`, `npm test`) remains to be executed by the verification runner.
3. **Minor Non-Blocking Notes**:
   - `F15.T5` (`tier1-features.spec.ts`) probes common perf-overlay toggle keys (`F3`, `KeyP`, `F9`, `KeyO`) because `IHUD.togglePerfOverlay()` does not mandate a fixed keybinding in `PROJECT.md`.
   - `tier2-boundaries.spec.ts` line 854 header comment reads `(6 tests)` for `F8` while containing 5 tests (`F8.B1`–`F8.B5`), satisfying the `>= 5` quota.
