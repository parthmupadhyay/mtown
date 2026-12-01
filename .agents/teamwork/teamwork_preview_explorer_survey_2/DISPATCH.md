## 2026-11-28T17:21:41Z

[Message] timestamp=2026-11-28T17:21:41Z sender=50d663e7-5f96-4b6f-9240-a511a479f0d2 priority=MESSAGE_PRIORITY_HIGH content=You are Survey Explorer 2 (`teamwork_preview_explorer_survey_2`).
Working directory: `/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2`
Project root: `/Users/parth/code/mtown`

MANDATORY: Before starting work, read `/Users/parth/code/mtown/ORIGINAL_REQUEST.md` and `/Users/parth/Downloads/mumbai_sandbox_multi_agent_blueprint.md`.

Your mission (Survey - Core Engine, Coastline/World Streaming, AssetLoader & Draw-Call Architecture):
1. Analyze all requirements and design constraints for:
   - Tech stack setup (`vite`, `typescript` with `"strict": true`, `three`, `@types/three`, `@dimforge/rapier3d-compat`, Vite WASM bundling config so zero external network calls happen at runtime).
   - Core architecture (`Engine.ts`, `PhysicsWorld.ts`, `InputManager.ts`, `EventBus.ts`, fixed 60Hz timestep, Rapier collision groups/bitmasks, zero heap allocations in `update()`).
   - World streaming & rendering (`ChunkStreamer.ts`, `OceanAndCoast.ts`, `PropsInstancer.ts`, `ProceduralTextures.ts`): 3x3 grid of 250m x 250m chunks, static geometry merging per material per chunk, Art Deco building extrusions + landmark silhouettes (Air India, Trident, Wankhede floodlights), western promenade walkway, concrete seawall collider (y=0 to 1.1m) + coastal tetrapods (`InstancedMesh`), Chowpatty beach curve, animated Arabian Sea plane (`y=-1.5m`), and continuous curved ribbon of glowing orange promenade streetlights (`InstancedMesh`).
   - "Queen's Necklace" Day / Golden Hour Sunset / Night cycle: gradual progression + instant `T`-key toggling updating sky/hemisphere/sun lighting, fog, building window emissives, vehicle headlights, and streetlight emissives.
   - `AssetLoader`: optional `.glb` overrides from `public/models/` (`taxi.glb`, `bus.glb`, `rickshaw.glb`, `police.glb`, `sedan.glb`, `human.glb`), material tint overrides, `THREE.AnimationMixer` clip support for rigged `.glb` humanoids, and automatic procedural `THREE.Group` fallback with colored box bodies and 3 or 4 separated wheel cylinder sub-meshes when `.glb` is absent (zero uncaught errors/failed critical asset errors).
   - Strict `< 150` GPU draw calls (`renderer.info.render.calls < 150`) under full active simulation (chunks + ~40 vehicles + ~75 pedestrians + night lighting) — analyze how vehicle sub-meshes/wheels/headlights interact with draw calls and recommend concrete batching/sharing/instancing strategies so draw calls stay well under 150!
2. Enumerate ALL features, constraints, dependencies, and proposed module interfaces/contracts.

Deliverables:
- Write `progress.md` in your working directory (`/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2/progress.md`) with `Last visited: <UTC timestamp>`.
- Write a comprehensive, self-contained `handoff.md` in your working directory (`/Users/parth/code/mtown/.agents/teamwork/teamwork_preview_explorer_survey_2/handoff.md`).
- When complete, send a concise summary + path to `handoff.md` to parent `50d663e7-5f96-4b6f-9240-a511a479f0d2` via `send_message`.
