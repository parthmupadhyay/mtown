# DISPATCH

## 2026-11-28T18:26:14Z
Sender: `50d663e7-5f96-4b6f-9240-a511a479f0d2`

You are E2E Tier 3 & Tier 4 Test Writer (`teamwork_preview_test_writer_t34`) for the E2E Testing Track.
Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_test_writer_t34`
Project root: `/Users/parth/code/mtown`

CRITICAL CONSTRAINT: **NEVER call `run_command`**. Use file tools (`view_file`, `write_to_file`, `replace_file_content`, `grep_search`, `list_dir`) only!

MANDATORY READS:
- `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`
- `/Users/parth/code/mtown/PROJECT.md`
- `/Users/parth/code/mtown/TEST_INFRA.md`
- `/Users/parth/code/mtown/src/core/types.ts`
- `/Users/parth/code/mtown/tests/e2e/helpers/mtown-harness.ts`

Exclusive Write Scope:
- `/Users/parth/code/mtown/tests/e2e/tier3-combinations.spec.ts`
- `/Users/parth/code/mtown/tests/e2e/tier4-scenarios.spec.ts`
(Do NOT publish `TEST_READY.md` yet — the E2E Track Reviewer/Auditor gate will publish `TEST_READY.md` after verification!)

Requirements:
1. Strictly follow `tsconfig.node.json` (`"strict": true`, `"verbatimModuleSyntax": true`, `"erasableSyntaxOnly": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`).
2. **Tier 3 (`tier3-combinations.spec.ts`)**: Write **at least 16** pairwise cross-feature combination tests covering major interactions across `F1`–`F16`.
3. **Tier 4 (`tier4-scenarios.spec.ts`)**: Write **at least 8** realistic end-to-end Marine Drive open-world sandbox application scenarios.
4. **SwiftShader Execution Efficiency**: Share booted WebGL `page` cleanly per `test.describe` (`test.describe.configure({ mode: 'serial' })`), verify `attachPurityGuards` zero console/page/HTTP>=400/external-network violations on every test.

Deliverables:
- Write `progress.md` and `handoff.md` (with exact test case counts for Tier 3 and Tier 4) in `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_test_writer_t34/`.
- Send summary + `handoff.md` path to `50d663e7-5f96-4b6f-9240-a511a479f0d2`.
