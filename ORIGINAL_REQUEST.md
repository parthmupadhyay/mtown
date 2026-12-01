# Original User Request

## Initial Request — 2026-11-28T17:20:47Z

Build a polished, playable browser-based 3D open-world GTA-style sandbox game set along Mumbai's Marine Drive (stretching from NCPA / Nariman Point at `18.9250, 72.8180` north to Girgaon Chowpatty at `18.9550, 72.8280` and inland ~400m to Churchgate Station and Oval Maidan). Purpose: an interactive low-poly arcade sandbox demo featuring the iconic "Queen's Necklace" day/sunset/night cycle, coastal Mumbai traffic, dense promenade crowds, vehicle hijacking, explosive combat, and a 5-star Mumbai Police pursuit loop.

Working directory: /Users/parth/code/mtown
Integrity mode: development

Reference design document: `/Users/parth/Downloads/mumbai_sandbox_multi_agent_blueprint.md` (treat Section 2's directory/file layout as non-binding inspiration—adapt internal module boundaries freely while fulfilling the gameplay, asset-loading, and performance goals below).

## Requirements

### R1. Tech Stack & Offline Local OSM Chunk Pipeline
Build the application with Vite, TypeScript (`strict: true`), Three.js (`three`), and Rapier3D (`@dimforge/rapier3d-compat`). Read the pre-cached OpenStreetMap dataset already present at `/Users/parth/code/mtown/data/marine-drive.osm.json` (9,604 OSM elements across bounding box `18.9250, 72.8180, 18.9550, 72.8280`: 820 highway ways, 857 building ways/relations, 4 coastline ways, and 7,864 coordinate nodes) and convert it via an offline Node build script into static `250m × 250m` spatial chunks, a connected road graph, and a coastal seawall spline under `public/` so the browser loads all map data locally with **zero external runtime API calls**.

### R2. Coastal Environment & "Queen's Necklace" Lighting Cycle
Stream surrounding map chunks dynamically around the player, rendering Art Deco building extrusions (plus landmark silhouettes/heights for the Air India Building, Trident Hotel, and Wankhede Stadium floodlights), the western promenade walkway, concrete seawall collider with coastal tetrapods, Girgaon Chowpatty beach curve, and an animated Arabian Sea water plane. Implement a live Day / Golden Hour Sunset / Night ("Queen's Necklace") cycle with both gradual progression and instant `T`-key toggling that updates sky/hemisphere/sun lighting, fog, building window emissives, vehicle headlights, and the continuous curved ribbon of glowing orange promenade streetlights. Keep GPU draw calls under 150 via static geometry merging and instancing (`THREE.InstancedMesh`).

### R3. AssetLoader Procedural Fallback Wrapper, Drivable Mumbai Vehicles & Traffic AI
Provide an asset loader (`AssetLoader`) that attempts to load optional `.glb` overrides from `public/models/` (`taxi.glb`, `bus.glb`, `rickshaw.glb`, `police.glb`, `sedan.glb`, `human.glb`), supports material tint overrides (e.g., yellow roof + black body for Kaali-Peeli cabs, `#D32F2F` red for BEST double-decker buses) and `THREE.AnimationMixer` clips when rigged `.glb` humanoids are present, and **automatically returns scaled procedural `THREE.Group` meshes with colored box bodies and separated wheel cylinder sub-meshes** whenever a `.glb` file is absent. Implement Rapier3D `DynamicRayCastVehicleController` vehicles driving those separated wheel transforms across **Kaali-Peeli Taxi**, **Red BEST Double-Decker Bus**, **Auto-Rickshaw**, **Sedan**, and **Mumbai Police Jeep** with arcade drift, damage/explosion states, and night headlights. Run an object-pooled AI traffic manager (~40 active vehicles) navigating the road graph with forward obstacle raycasting/braking, horn feedback when blocked, distance-based recycling (>450m), and automatic splash-reset onto the nearest road node if any vehicle drops into the Arabian Sea (`y < -1.2m`).

### R4. On-Foot Controls, Vehicle Hijacking & Promenade Crowds
Provide a third-person kinematic on-foot character controller (walk, sprint with `Shift`, jump with `Space`, curb step-climbing) with smooth camera follow and seamless `E`-key transitions to enter/hijack or exit any nearby vehicle. Populate the Marine Drive promenade and inland sidewalks with ~75 instanced pedestrians (`THREE.InstancedMesh`) that stroll along walkways, suffer physics knockback/ragdoll impulses when struck by vehicles or blasts, and switch into a sprinting `FLEE` state away from nearby gunshots or explosions.

### R5. Weapons, Physics Explosions, 5-Star Police Pursuit & HUD
Implement over-the-shoulder aiming (Right-Click), firing (Left-Click), muzzle/impact feedback, and weapon switching across four slots: `1` Unarmed, `2` Pistol (hitscan), `3` Assault Rifle (automatic hitscan), and `4` RPG Launcher (physical rocket projectile applying radial Rapier blast impulses and vehicle damage/chain explosions). Implement a 1-to-5 star Mumbai Police wanted system where crimes escalate heat and spawn pursuing Mumbai Police Jeeps with flashing red/blue lightbars and roadblocks. Display a clean HUD showing vehicle speed, active weapon, player health, time-of-day indicator, wanted stars, and a toggleable performance counter (FPS & draw calls).

## Acceptance Criteria

### Build, Map Pipeline & Static Verification
- [ ] Offline map build script (`npm run build-map` or equivalent build hook) reads `data/marine-drive.osm.json` without making runtime network requests and outputs valid non-empty chunk JSON files, a coastal/seawall spline, and a connected road network graph (≥ 25 nodes and ≥ 25 directed lane segments spanning Marine Drive and Churchgate cross-streets).
- [ ] `npx tsc --noEmit` passes with `"strict": true` and zero TypeScript errors, and `npm run build` produces a clean production bundle with zero build errors.

### Automated End-to-End Gameplay & Telemetry Verification
- [ ] An automated headless browser verification suite (`npm test` using Playwright with WebGL enabled) boots the app with zero uncaught exceptions, zero failed critical asset errors (gracefully falling back via `AssetLoader` when `public/models/*.glb` files are absent), and zero external runtime network requests, verifying runtime state via an exposed debug hook (e.g., `window.__MTOWN_DEBUG__`).
- [ ] **World & Queen's Necklace Cycle:** Automated test confirms active streamed chunks > 0, ocean/seawall/building meshes and instanced promenade streetlights are mounted in the scene, and toggling time-of-day (`T`) transitions cleanly across `DAY`, `SUNSET`, and `NIGHT` with Night mode increasing streetlight/window emissive intensity above daytime baseline.
- [ ] **AssetLoader Wheels, Vehicles, Traffic & Sea Reset:** Automated test confirms every procedural fallback vehicle exposes 3 or 4 separated wheel sub-meshes synced to Rapier wheel transforms, ≥ 35 pooled AI vehicles spawn across the required Mumbai archetypes (Taxi, BEST Bus, Auto-Rickshaw, Sedan) and advance along road graph waypoints, AI vehicles brake behind a stationary obstacle placed ahead, and any vehicle placed below `y = -1.5` in the Arabian Sea automatically resets onto a valid road coordinate (`y >= 0`).
- [ ] **On-Foot, Hijacking & Crowds:** Automated test verifies the player moves/sprints/jumps in `ON_FOOT` mode, transitions `ON_FOOT -> IN_VEHICLE` when pressing `E` beside a vehicle (and accelerates/steers that vehicle), transitions `IN_VEHICLE -> ON_FOOT` on a second `E` press, and updates ≥ 75 active instanced pedestrians along promenade/sidewalk paths.
- [ ] **Combat, Panic & Police Pursuit:** Automated test verifies switching weapons `1`–`4`, firing hitscan and RPG projectiles, radial RPG detonation applying impulse/damage to a nearby vehicle, nearby pedestrians entering `FLEE` state upon gunfire/explosion, and wanted level escalating from 0 to ≥ 1 star with ≥ 1 pursuing Mumbai Police Jeep spawned and moving toward the player.
- [ ] **Performance Guardrail:** Under full active simulation (streamed chunks + ~40 traffic vehicles + ~75 pedestrians + night lighting), Three.js `renderer.info.render.calls` measured by the automated test remains `< 150`.
