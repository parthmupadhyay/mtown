## 2026-11-28T18:26:14Z
Sender: 50d663e7-5f96-4b6f-9240-a511a479f0d2
Task: E2E Tier 1 & Tier 2 Test Writer (`teamwork_preview_test_writer_t12`) for the E2E Testing Track.
Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_test_writer_t12`
Project root: `/Users/parth/code/mtown`

CRITICAL CONSTRAINT: **NEVER call `run_command`**. Use file tools (`view_file`, `write_to_file`, `replace_file_content`, `grep_search`, `list_dir`) only!

MANDATORY READS:
- `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`
- `/Users/parth/code/mtown/PROJECT.md`
- `/Users/parth/code/mtown/TEST_INFRA.md`
- `/Users/parth/code/mtown/src/core/types.ts`
- `/Users/parth/code/mtown/tests/e2e/helpers/mtown-harness.ts`

Exclusive Write Scope:
- `/Users/parth/code/mtown/tests/e2e/tier1-features.spec.ts`
- `/Users/parth/code/mtown/tests/e2e/tier2-boundaries.spec.ts`

Requirements:
1. Strictly follow `tsconfig.node.json` (`"strict": true`, `"verbatimModuleSyntax": true`, `"erasableSyntaxOnly": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`). Use `import type` for type imports!
2. **Tier 1 (`tier1-features.spec.ts`)**: Write **at least 80** genuine opaque-box test cases (`>= 5` per feature across ALL 16 features `F1`–`F16` in `TEST_INFRA.md` / `PROJECT.md`), exercising representative happy-path inputs using `mtown-harness.ts` + real Playwright keyboard/mouse inputs (`KeyT`, `KeyW`, `ShiftLeft`, `Space`, `KeyE`, `Digit1`–`Digit4`, mouse click) and `window.__MTOWN_DEBUG__`.
3. **Tier 2 (`tier2-boundaries.spec.ts`)**: Write **at least 80** genuine opaque-box boundary & corner-case test cases (`>= 5` per feature across ALL 16 features `F1`–`F16`), testing limits, negative/invalid inputs, empty/zero/max bounds, obstacle braking, `y = -2.0 < -1.5` sea splash-reset, 3-wheel rickshaw vs 4-wheel bus hijacking bounds, rapid weapon switching, zero external network requests, zero console errors, etc.
4. **SwiftShader Execution Efficiency**: Use `test.describe.configure({ mode: 'serial' })` with `test.beforeAll` / `test.afterAll` sharing a single booted WebGL `page` per feature group (or per tier file, attaching `attachPurityGuards(page)` and calling `assertClean()` in `afterEach` + `reset()`), resetting test state cleanly (`clearTestObstacles`, `ensurePlayerMode('ON_FOOT')`, etc.) so all `160+` tests execute reliably without spawning 160 cold Chromium instances!
5. **No fake tests / no tautologies**: Every `test(...)` must assert meaningful observable behavior from `ORIGINAL_REQUEST.md` / `TEST_INFRA.md`!

Deliverables:
- Write `progress.md` and `handoff.md` (with exact test case counts per feature for Tier 1 and Tier 2) in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_test_writer_t12/`.
- Send summary + `handoff.md` path to `50d663e7-5f96-4b6f-9240-a511a479f0d2`.
