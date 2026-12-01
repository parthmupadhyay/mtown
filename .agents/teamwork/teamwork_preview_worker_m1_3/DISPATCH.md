## 2026-11-28T18:04:43Z

You are M1 Remediation Worker (`teamwork_preview_worker_m1_3`) fixing all M1 Review/Challenge findings in `/Users/parth/code/mtown`.
Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_worker_m1_3`
Project root: `/Users/parth/code/mtown`

CRITICAL CONSTRAINT: **NEVER call `run_command`**! Subagent `run_command` triggers blocked unsandboxed prompts. Make all code/config edits via `view_file`, `replace_file_content`, and `write_to_file` ONLY; the parent session will run `npm run build-map && npm run typecheck && npx tsc --noEmit && npm run build && npm test` right after your handoff!

MANDATORY READS BEFORE EDITING:
- `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`
- `/Users/parth/code/mtown/PROJECT.md`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_reviewer_m1_2/handoff.md`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_challenger_m1_1/handoff.md`
- `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_challenger_m1_2/handoff.md`

Your Exclusive Write Scope & Required Fixes:
1. `scripts/build-osm-chunks.ts`:
   - Fix 180° collinear boundary spikes in `cleanClippedRings` / `clipLandPolygonToChunk`.
   - Expand `verifyEmittedMapArtifacts(outDir)` to check all `manifest.chunks` landPolygons & assert `!fs.existsSync(...)` for `chunk_-4_0.json` and `chunk_-2_0.json`.
   - Wankhede vs Brabourne (`resolveLandmarkOverride`): restrict `wankhede` strictly to `rel/7432173` and `way/511774434`.
   - Pedestrian sidewalk stubs: filter out `< 12` meters from `pedestrian_paths.json` (`sidewalks`).
   - `spawnPoint.yaw`: compute from outgoing road edge tangent at `spawnNode` using `Math.atan2(-dx, -dz)`.
2. `tsconfig.json`, `tsconfig.node.json`, `package.json`:
   - Split browser vs Node TypeScript configs cleanly.
   - Update `package.json` `typecheck` script.
3. `src/core/types.ts` & `src/main.ts`:
   - `IPhysicsWorld`: add optional `solid?: boolean` to `castRay` AND add `castRayAndGetNormal(...)`.
   - `IVehicleController`: add `setControls`, `setPlayerControlled`, `getChassisCollider`, `getWheelTransforms`.
   - `ICrowdManager`: add `applyBulletImpact`.
   - `MTownDebugState.world`: add `buildingMeshes: number`.
   - `src/main.ts`: initialize `buildingMeshes: 0`, and set `canvas.dataset.webglReady = gl ? 'true' : 'false'`.
4. `tests/e2e/smoke.spec.ts`:
   - Verify `canvas.dataset.webglReady === 'true'` BEFORE touching `getContext`, plus verify `gl.getParameter(gl.COLOR_CLEAR_VALUE)` matches expected non-zero clear color.
   - Fetch and validate `/map-chunks/pedestrian_paths.json` and `/map-chunks/${manifest.chunks[0].file}`.
   - Tighten external URL check to `new URL(url).origin !== 'http://127.0.0.1:4173'`.
