# Survey Explorer 3 Handoff — Vehicles, Traffic AI, Player/Crowds, Combat, Police Pursuit, HUD & E2E Testability

**Summary:** Enumerated all functional requirements, physics/rendering edge cases, cross-module dependencies, TypeScript interface contracts, and the `window.__MTOWN_DEBUG__` Playwright E2E testability architecture for R3, R4, R5, HUD, and performance (`< 150` draw calls). Flagged three critical implementation traps upfront: (1) un-instanced rendering of 40 vehicles with 3–4 separated wheels (~190+ draw calls) would violate the `< 150` draw-call guardrail unless AI traffic uses instanced rendering while preserving separated wheel transforms; (2) probing absent `public/models/*.glb` files via raw `fetch`/`GLTFLoader` triggers Chromium `404` console errors unless gated by a build-time/static manifest; and (3) headless Playwright cannot reliably use Pointer Lock, requiring deterministic camera-aiming test hooks alongside genuine input events.

---

## 1. Observation

1. **Workspace state (`/Users/parth/code/mtown`)**:
   - Observed via `list_dir`: greenfield repository containing only `.agents/`, `ORIGINAL_REQUEST.md` (7,991 bytes), and `data/marine-drive.osm.json` (1,099,410 bytes). No `package.json`, `src/`, or `tests/` exist yet.
2. **Requirements in `/Users/parth/code/mtown/ORIGINAL_REQUEST.md`**:
   - **R1 (line 15)**: Vite, TypeScript (`strict: true`), Three.js (`three`), Rapier3D (`@dimforge/rapier3d-compat`); offline Node build script converts `data/marine-drive.osm.json` into `250m × 250m` chunks, connected road graph (`>= 25` nodes, `>= 25` directed lane segments), and coastal seawall spline under `public/` with zero external runtime API calls.
   - **R2 (line 18)**: Streamed chunks, Art Deco + landmark buildings, promenade, concrete seawall collider + tetrapods, Girgaon Chowpatty, animated Arabian Sea; `DAY` / `SUNSET` / `NIGHT` ("Queen's Necklace") cycle with `T`-key toggle; GPU draw calls `< 150` via static geometry merging and `THREE.InstancedMesh`.
   - **R3 (line 21 & line 38)**: `AssetLoader` optional `.glb` overrides (`taxi.glb`, `bus.glb`, `rickshaw.glb`, `police.glb`, `sedan.glb`, `human.glb`), tint overrides, `THREE.AnimationMixer` for rigged `.glb` humanoids, and procedural `THREE.Group` fallback with colored box bodies and **3 or 4 separated wheel cylinder sub-meshes** synced to Rapier `DynamicRayCastVehicleController` transforms across **Kaali-Peeli Taxi**, **Red BEST Double-Decker Bus**, **Auto-Rickshaw**, **Sedan**, and **Mumbai Police Jeep**. Arcade drift, damage/explosion states, night headlights. Object-pooled AI traffic manager (`~40` active, `>= 35` active minimum), road graph navigation, forward obstacle raycasting/braking, horn feedback, `> 450m` distance recycling, and automatic splash-reset onto nearest road node when `y < -1.2m` (tested with placement below `y = -1.5m`).
   - **R4 (line 24 & line 39)**: Third-person kinematic on-foot controller (walk, Sprint `Shift`, Jump `Space`, curb step-climbing), smooth camera follow, seamless `E`-key transitions `ON_FOOT <-> IN_VEHICLE` for any nearby vehicle; `~75` (`>= 75`) instanced pedestrians (`THREE.InstancedMesh`) along promenade and inland sidewalks, physics knockback/ragdoll impulses from vehicles/blasts, `FLEE` state away from gunshots/explosions.
   - **R5 (line 27 & line 40)**: Over-the-shoulder aiming (Right-Click), firing (Left-Click), muzzle/impact feedback, slots `1` Unarmed, `2` Pistol (hitscan), `3` Assault Rifle (auto hitscan), `4` RPG Launcher (physical rocket projectile applying radial Rapier blast impulses + vehicle damage/chain explosions). 1-to-5 star Mumbai Police wanted system spawning pursuing Mumbai Police Jeeps with flashing red/blue lightbars and roadblocks. HUD: vehicle speed, active weapon, player health, time-of-day indicator, wanted stars, toggleable FPS & draw-call counter.
   - **E2E & Performance (lines 36–41)**: Automated `npm test` via Playwright with WebGL enabled, zero uncaught exceptions, zero failed critical asset errors, zero external runtime network requests, `renderer.info.render.calls < 150` under full active simulation (`streamed chunks + ~40 traffic + ~75 pedestrians + night lighting`).
3. **OSM Data Observations (`/Users/parth/code/mtown/data/marine-drive.osm.json`)**:
   - Line 423–448 (`way 22846055`, "Marine Drive" / "Netaji Subhash Chandra Bose Rd"): `"highway": "primary"`, `"lanes": "3"`, `"oneway": "yes"`, `"sidewalk:left": "separate"`, `"sidewalk:right": "no"`.
   - Line 3762–3768 (`way` "Marine Drive Promenade"): `"area": "yes"`, `"highway": "pedestrian"`, `"name": "Marine Drive Promenade"`.
   - Additional `grep_search` hits show `"highway": "primary" | "secondary" | "tertiary" | "residential" | "service" | "unclassified" | "footway"` and `"sidewalk": "both" | "left" | "right" | "no"`.
4. **Blueprint Read Restriction**:
   - `view_file` on `/Users/parth/Downloads/mumbai_sandbox_multi_agent_blueprint.md` was denied by system permission check; per system policy, no bypass was attempted.

---

## 2. Logic Chain

### A. R3 — `AssetLoader` Fallback & Rapier `DynamicRayCastVehicleController` Vehicles

1. **Vehicle Archetypes & Physics Tuning**:
   All 5 archetypes share a common Rapier `DynamicRayCastVehicleController` wrapper (`VehicleChassis` + `WheelConfig[]`). Standardize **Right-Handed Y-Up (`+Y` up, `+Z` or `-Z` forward — pick ONE convention across R1/R2/R3; below assumes `-Z` forward, `+X` right, `+Y` up)** so wheel axle (`axleCs = { x: 1, y: 0, z: 0 }`) and suspension (`directionCs = { x: 0, y: -1, z: 0 }`) match Three.js `Object3D` axes.

   | Archetype ID | Visual / Livery | Wheels | Approx L×W×H (m) | Mass (kg) | CoM Y Offset | Max Speed (km/h) | Special Physics Notes |
   |---|---|---|---|---|---|---|---|
   | `taxi` | Kaali-Peeli (Black body + Yellow roof) | 4 | 4.1 × 1.7 × 1.5 | 1,250 | -0.25 | 115 | Balanced sedan handling, arcade drift |
   | `sedan` | Civilian colors (white/silver/blue/maroon) | 4 | 4.3 × 1.75 × 1.45 | 1,300 | -0.25 | 125 | Slightly higher top speed |
   | `bus` | Red BEST Double-Decker (`#D32F2F`, 2-tier box) | 4 | 9.5 × 2.5 × 4.1 | 7,500 | -1.10 | 75 | **Must** lower CoM near lower deck to prevent corner rollovers |
   | `rickshaw` | Black/Yellow Bajaj-style 3-wheeler | **3** | 2.6 × 1.35 × 1.75 | 450 | -0.35 | 70 | **1 front centered wheel (`x=0`), 2 rear wheels**; needs roll damping + wider rear track (`~1.25m`) to prevent tipping |
   | `police` | Mumbai Police Jeep (Navy/White + lightbar) | 4 | 4.2 × 1.85 × 1.8 | 1,650 | -0.30 | 140 | Higher torque/grip for pursuit; red/blue lightbar |

2. **Rapier3D Vehicle Controller Integration & Edge Cases**:
   - **Step order**: Call `vehicleController.updateVehicle(fixedDt)` *before* `world.step()`, then read wheel telemetry (`wheelSteering(i)`, `wheelRotation(i)`, `wheelSuspensionLength(i)`, `wheelChassisConnectionPointCs(i)`) to update Three.js wheel transforms.
   - **Sleeping**: Set `chassisBody.setCanSleep(false)` on active vehicles (or wake on throttle/brake/collision), otherwise parked/braked vehicles sleep and ignore `setEngineForce`.
   - **Auto-Rickshaw 3-Wheel Stability**: A 3-wheel vehicle (`wheel 0` front `[0, y, -1.0]`, `wheel 1` rear-left `[-0.62, y, +0.9]`, `wheel 2` rear-right `[+0.62, y, +0.9]`) has a narrow front support triangle. Mitigation: set `centerOfMass` offset via `ColliderDesc.cuboid(...).setTranslation(0, 0.2, 0)` vs lowered rigid body CoM, apply `angularDamping(2.5)`, higher `maxSuspensionForce`, and cap steering angle dynamically at high speed (`maxSteer = lerp(0.55, 0.22, speed / maxSpeed)`).
   - **Arcade Drift**: When handbrake (`Space` in `IN_VEHICLE`) is held or lateral slip exceeds threshold, reduce rear wheel `sideFrictionStiffness` (e.g., `1.8 -> 0.65`), boost yaw responsiveness, and apply subtle counter-stabilization angular damping so vehicles slide predictably without spinning uncontrollably.
   - **Wheel Transform Sync**:
     For each wheel `i`:
     - Position in chassis-local space: `conn.x`, `conn.y - suspensionLength`, `conn.z`.
     - Rotation: steer quaternion around `+Y` (`wheelSteering(i)`) composed with roll/spin quaternion around `+X` (`wheelRotation(i)`).
     - **Important**: Cylinder geometry in Three.js (`CylinderGeometry`) is aligned along `+Y` by default; rotate geometry once by `Math.PI / 2` around `Z` during mesh construction so local `+X` is the wheel axle! Then steering around local `Y` and spinning around local `X` behave cleanly without gimbal conflicts.
   - **Damage, Fire & Chain Explosions**:
     - Track `hp` / `maxHp` (`taxi/sedan: 100`, `rickshaw: 70`, `police: 140`, `bus: 240`).
     - Collision damage: subscribe to Rapier contact/force events (or delta-velocity magnitude between frames); ignore impulses `< threshold` (e.g. curbs/bumps) to prevent self-destruction during normal driving.
     - State progression: `HEALTHY (>40%)` -> `SMOKING (1..40%, pooled smoke billboard/instanced particles)` -> `EXPLODING/WRECKED (<=0%)`.
     - **Chain Explosions**: When a vehicle hits `hp <= 0`, emit a `ExplosionEvent` at chassis world position (`radius = 8m`, `force = 14000`, `damage = 130`). Apply radial damage to nearby vehicles with a short fuse delay (`150–300ms`) if they drop `<= 0` so chain explosions cascade visibly without infinite recursion (`alreadyExploded` guard). Mark wrecked vehicles un-enterable and recycle after `~20s` (or `> 250m`).

3. **Draw Call Budget vs. Separated Wheel Sub-Meshes (`< 150` Draw Calls Trap)**:
   - *Arithmetic check*: 40 AI vehicles × (1 chassis + ~3.75 wheels + headlights) = **~190–270 draw calls** if every AI vehicle renders individual `THREE.Mesh` objects! Add chunks, ocean, buildings, streetlights, pedestrians, police, and HUD/particles -> **exceeds 150 draw calls**.
   - *Design Solution*:
     - Keep `AssetLoader.createVehicleVisual(archetype)` returning a `THREE.Group` with separated `chassisMesh` + `wheelMeshes[3..4]` (used directly for player vehicle, police vehicles, and `AssetLoader` inspection).
     - For the **40-vehicle pooled AI `TrafficManager`**: each pooled `TrafficVehicle` still maintains separated logical `wheelTransforms` (`THREE.Object3D`s or `THREE.Mesh`es detached from direct scene rendering / `visible = false` when instanced) synced every frame to Rapier wheel transforms, while rendering AI traffic via **`THREE.InstancedMesh` batches**: 1 `InstancedMesh` per chassis archetype (`4–5` draw calls) + 1 `InstancedMesh` for all AI wheels (`1` draw call) + 1 `InstancedMesh` for emissive headlight/taillight quads (`1–2` draw calls).
     - **Result**: 40 active AI vehicles with full Rapier wheel sync cost **~7 draw calls total** instead of ~200, while still exposing `vehicle.wheels` (3 or 4 separated wheel sub-objects/matrices synced to Rapier) for telemetry & E2E verification!
     - **Night Headlights**: Real `THREE.SpotLight` ONLY on the player's current vehicle (`<= 2` spotlights total) to stay well within WebGL fragment shader uniform limits and maintain 60 FPS; AI vehicles toggle emissive headlight lenses + subtle ground-projected additive light cones (`InstancedMesh`) when `timeOfDay === 'NIGHT' || 'SUNSET'`.

4. **`AssetLoader` Console-404 Trap**:
   - Because `ORIGINAL_REQUEST.md` requires *"zero failed critical asset errors"* and *"zero console/page errors"* when `public/models/*.glb` are absent, calling `GLTFLoader.load('/models/taxi.glb')` blindly causes Chromium to log `404 Not Found` to `console.error`.
   - **Solution**: Maintain a static `/models/manifest.json` (generated empty `{"models":[]}` or listing present `.glb`s during build/Vite middleware). `AssetLoader` loads `/models/manifest.json` once at startup (200 OK), only calls `GLTFLoader` for models listed in the manifest, and immediately builds the scaled procedural fallback `THREE.Group` (with separated wheel sub-meshes + tint overrides) for any absent model. If an optional `.glb` fails to parse, catch and fall back cleanly.

---

### B. R3 — Object-Pooled AI Traffic Manager (`TrafficManager`)

1. **Pool Lifecycle & Road Graph Navigation**:
   - Pre-allocate pool of `45` vehicle slots (`TARGET_ACTIVE = 40`, `MIN_ACTIVE = 35`). Zero object allocations in 60Hz `update()`.
   - Road graph from R1: `nodes: RoadNode[]`, `edges: RoadEdge[]` (`from`, `to`, `oneway`, `lanes`, `speedLimitKmh`).
   - **Left-Hand Traffic (Mumbai)**: On bidirectional edges (`oneway === false`), offset target lane center to the **left** relative to edge travel direction (`offset = -laneWidth * 0.5`). On 3-lane one-way Marine Drive (`way 22846055`), assign vehicles to lane index `0 | 1 | 2` (`offset = (laneIdx - 1) * 3.2m`).
   - Spawn ring: place pooled vehicles on valid road edges `80m–400m` from player, ensuring minimum `18m` clearance from other vehicles/player so spawns never overlap and explode on frame 1.
   - Distance recycling: recycle active AI vehicles `> 450m` from player (unless hijacked/player-owned or actively wrecked nearby).
2. **Forward Obstacle Raycasting & Horn Feedback**:
   - Cast 1–2 forward Rapier rays (`world.castRay`) from front bumper (`local -Z * (halfLength + 0.3)`) out to `lookahead = clamp(8 + speed * 0.7, 10, 24)` meters, excluding own chassis collider.
   - Also check distance to any player/pedestrian/obstacle ahead.
   - If hit distance `< stopDist` (`~7m` + speed margin): set `throttle = 0`, `brake = 1.0`, `isBraking = true`, and if blocked for `> 1.0s` trigger horn cooldown (`2.5s`–`4.0s`) incrementing `hornCount` / WebAudio synthesized horn (if audio unlocked) + debug event.
   - **E2E note**: When Playwright places a static obstacle `8m` ahead of a moving AI vehicle (`placeObstacleAheadOfVehicle`), the raycast hits it on the very next physics step, `isBraking` flips `true`, and velocity drops to `~0`.
3. **Sea Splash-Reset (`y < -1.2m`)**:
   - Run every physics tick over **ALL active vehicles** (AI traffic, police, and player-occupied vehicles, even if momentarily idle/sleeping!).
   - Condition: `if (chassisBody.translation().y < -1.2)`:
     1. Find nearest `RoadNode` with `y >= 0` (preferring an edge midpoint or node free of overlapping vehicles within `8m`).
     2. Reset `chassisBody.setTranslation({ x: node.x, y: node.y + 1.0, z: node.z }, true)`.
     3. Orient chassis along outgoing road edge yaw (`setRotation(q, true)`), zero `linvel` and `angvel`, reset brake/steer/wheels, wake body, increment `splashResetCount`.
     4. Wait: if player is inside a car that splashes into the sea, resetting the car back onto Marine Drive road (with `y >= 0`) keeps gameplay flowing smoothly!

---

### C. R4 — On-Foot Controller, Camera, Vehicle Hijacking & Promenade Crowds

1. **Third-Person Kinematic On-Foot Controller (`PlayerController`)**:
   - Rapier `KinematicCharacterController` (`offset = 0.04m`) with capsule collider (`halfHeight = 0.55m`, `radius = 0.35m`).
   - Enable `enableAutostep(0.45, 0.25, true)` for seamless Marine Drive promenade curb & sidewalk step-climbing, `enableSnapToGround(0.35)`, `setMaxSlopeClimbAngle(45 * DEG2RAD)`.
   - Movement:
     - Walk speed `5.5 m/s`, Sprint (`ShiftLeft`/`ShiftRight`) `10.0 m/s`.
     - Jump (`Space` while `grounded`): vertical velocity `+7.8 m/s`, gravity `-20 m/s^2`.
     - Camera-relative WASD movement vector projected onto XZ plane; character visual rotates smoothly toward movement direction (or toward camera forward when `isAiming`).
     - **Important**: When `mode === 'IN_VEHICLE'`, disable player capsule collider (`collider.setEnabled(false)`) or move out of collision layer so it never collides with the car interior.
2. **Smooth Camera Controller (`CameraRig`)**:
   - Modes: `ON_FOOT`, `AIMING` (over-the-shoulder right offset `+0.65m`, tighter FOV `50°`, pitch/yaw locked to aim direction), `IN_VEHICLE` (velocity-aligned chase cam, distance `6.5m–10m` by vehicle length e.g. `11m` for BEST Bus, height `2.5m–4.0m`, FOV `65°–78°` speed boost).
   - Camera collision: cast single Rapier ray from player pivot to desired camera eye against static world colliders (`buildings/seawall/ground`) to pull camera forward if occluded.
   - **Headless E2E Pointer Lock Consideration**: In browsers, `requestPointerLock()` often fails or does nothing in headless Playwright without user gesture or if focus shifts. Support mouse-drag / raw mousemove fallback when not pointer-locked (or Q/E/arrow subtle look) AND expose `debug.aimCameraAt(worldPos)` so tests can deterministically aim at targets without needing Pointer Lock!
3. **Seamless `E`-Key Hijacking (`ON_FOOT <-> IN_VEHICLE`)**:
   - Debounce `KeyE` on keydown (`!e.repeat`).
   - **`ON_FOOT -> IN_VEHICLE`**:
     - Query closest non-wrecked vehicle within `3.8m` (center-to-center or chassis AABB distance `<= 2.5m` — using AABB/OBB proximity handles the 9.5m BEST Bus properly so standing beside its door works even though its center is 4.75m away!). *Critical edge case!* Always measure distance to vehicle **bounds/door point**, not just chassis center, otherwise entering a 9.5m bus from the side fails!
     - If AI-occupied: eject AI driver (spawn fleeing pedestrian beside passenger door + add `WantedSystem` heat `+15` for hijacking, or `+35` if hijacking a Police Jeep), set `vehicle.isPlayerControlled = true`, remove from AI pool control (so AI doesn't steer/brake it or recycle it at 450m!).
     - Transition player state to `IN_VEHICLE`, bind `player.vehicleId`.
   - **`IN_VEHICLE -> ON_FOOT`**:
     - Compute left-door exit offset (`-chassisRight * (halfWidth + 1.1)`), fallback to right-door, then rear/roof if blocked by seawall/building raycast.
     - Clamp exit `y >= groundHeight + 0.9` (avoid spawning beneath road), re-enable player capsule collider, set velocity `0`, restore `vehicle.isPlayerControlled = false` (leave vehicle parked with brake applied so it doesn't roll away; optionally return to traffic pool only after distance recycle).
4. **Promenade & Sidewalk Crowds (`CrowdManager`, `~75` Instanced Pedestrians)**:
   - **Spawn Geometry**: Sample points along (a) `Marine Drive Promenade` polyline/seawall sidewalk (`x` offset just west of Marine Drive southbound carriageway / east of seawall) and (b) inland street sidewalks (`sidewalk: both|left|right` or road edge offsets). Maintain `activeCount >= 75` (target `78–85` pooled slots).
   - **Instanced Rendering (`< 150` draw call budget)**:
     - If `human.glb` is absent (default procedural): render all 75+ peds via grouped `THREE.InstancedMesh` parts (e.g., 1 instanced torso + 1 instanced head + 1 instanced legs/arms, or 5 `InstancedMesh`es for body, head, 2 legs, 2 arms -> **only 5–6 draw calls total** for 80 animated pedestrians!). Use varied shirt/pant colors via `InstancedMesh.setColorAt()`.
     - Pre-allocate `Matrix4`, `Vector3`, `Quaternion` scratch objects at class level (zero GC in 60Hz loop).
   - **Pedestrian State Machine**:
     - `STROLL`: follow sidewalk waypoint loop at `1.2–1.7 m/s`, smooth leg/arm stride phase.
     - `FLEE`: triggered by any gunshot within `35m` or explosion within `65m` (or nearby fast vehicle impact). Computes unit vector away from threat origin, snaps/steers onto sidewalk/promenade or open ground at `5.5–6.8 m/s` for `8–12s`, exaggerated arm/leg sprint animation.
     - `RAGDOLL` / `KNOCKBACK`: triggered when struck by a moving vehicle (`speed > 3.0 m/s`) or within explosion blast radius (`< 10m`). Apply physics launch impulse (`vel = impactDir * speedFactor + up * 4..8`, tumble angular velocity), simulate gravity + ground bounce (`y = 0`) for `2.5s`, notify `WantedSystem` if player caused it, then mark downed (`~4s`) and respawn cleanly at a distant promenade node (`> 100m` away) to maintain `>= 75` active pedestrians.

---

### D. R5 — Weapons, Explosions, 5-Star Police Pursuit & HUD

1. **Weapons & Combat (`WeaponSystem`)**:
   - Slots:
     - `1`: `UNARMED` (no weapon mesh, melee shove optional).
     - `2`: `PISTOL` (semi-auto hitscan, cooldown `0.26s`, range `85m`, damage `28`, spread `0.008 rad`).
     - `3`: `ASSAULT_RIFLE` (full-auto hitscan while Left-Click held, cooldown `0.10s`, range `120m`, damage `18`, spread `0.018 rad`).
     - `4`: `RPG` (physical rocket projectile, cooldown `1.3s`, speed `48 m/s`, slight gravity drop or flat trajectory, max lifetime `4.5s`).
   - **Input & Aiming UX**:
     - `Digit1`..`Digit4` (plus scroll wheel) switch slots in `ON_FOOT`.
     - Right-Click (`button === 2`, suppress `contextmenu`) enters `AIMING` over-the-shoulder zoom.
     - Left-Click (`button === 0`) fires active weapon (support **both** aimed and hip-fire on Left-Click so neither human players nor E2E tests get blocked if firing without holding Right-Click).
     - Raycast origin: cast from **camera center** (`ndc (0, 0)`) along camera forward (excluding player collider) to find world impact point; draw brief pooled tracer/muzzle flash from weapon muzzle to impact point (`~50ms`) + pooled spark/dust impact burst (`InstancedMesh`).
   - **RPG Rocket & Radial Explosion (`ExplosionSystem`)**:
     - Rocket steps via Rapier raycast/segment sweep from `prevPos` to `prevPos + vel * dt` every fixed tick (prevents tunneling through thin cars/walls at `48 m/s`!).
     - On hit (static world, vehicle, pedestrian, or `y <= 0`):
       - Detonate at hit point: pooled expanding fireball + smoke sphere (`InstancedMesh`), optional transient `PointLight` (`0.25s`), camera trauma shake scaled by distance.
       - Query all active vehicles within `11m` and all pedestrians within `65m`:
         - Vehicles within `11m`: apply radial Rapier impulse `applyImpulseAtPoint(dir * falloff * 18000, hitPoint, true)` + upward lift (`+0.35 * dir.y`) + `damage = 160 * falloff` (destroys cars in 1 direct hit, triggers chain explosions).
         - Pedestrians within `12m`: `RAGDOLL` knockback impulse; pedestrians within `12–65m`: immediate `FLEE` away from explosion center!
         - Notify `WantedSystem` (`+40` heat).
2. **5-Star Mumbai Police `WantedSystem` (`WantedSystem`)**:
   - **Heat & Stars**:
     - `heat` (`0..250`), thresholds: `1★: 10`, `2★: 45`, `3★: 90`, `4★: 145`, `5★: 210`.
     - Heat sources: gunfire in public (`+12`), vehicle hijack (`+18`), pedestrian hit/kill (`+25`), vehicle explosion/RPG detonation (`+40`), hitting/destroying police jeep (`+50`).
     - Cooldown decay: after `18s` with no crimes and no police line-of-sight within `80m`, heat decays slowly (`-6/s`).
   - **Pursuit Units & Roadblocks**:
     - Target police units by star level: `1★: 1`, `2★: 2`, `3★: 3`, `4★: 4 (+1 roadblock)`, `5★: 5 (+2 roadblocks)`.
     - Spawn Mumbai Police Jeeps (`police` archetype, pooled separately from civilian traffic pool so civilian traffic stays `>= 35`) on road graph nodes `70m–140m` from player.
     - **Pursuit AI**: Navigate road graph toward player's nearest road node (A* / BFS / greedy heuristic on connected road graph) when `dist > 40m` or occluded, switching to direct steering/ramming toward player when `dist <= 40m` or player is off-road (e.g., on beach/promenade). Include forward obstacle avoidance/unstuck timer (reverse `1.2s` if stuck `< 0.5 m/s` for `2s`).
     - **Flashing Lightbar**: Dual emissive red (`#ff1744`) and blue (`#2979ff`) strobes alternating at `~6Hz` (plus optional single pooled `PointLight` on closest pursuing unit).
     - **Roadblocks (`3★+`)**: Place 2 parked police jeeps angled across a road edge `~100m–140m` ahead of the player's heading with cone props.
3. **HUD (`HUD.ts`)**:
   - Pure DOM/CSS overlay (zero external fonts/CDNs—use system sans/mono + inline SVG star icons).
   - Top-Right: Time-of-day badge (`DAY` / `SUNSET` / `NIGHT`), 5 Wanted Stars (lit gold/red-blue blink when active), Player Health bar (`0–100`).
   - Bottom-Right: Active Weapon slot & name (`[1] Unarmed`, `[2] Pistol`, `[3] Assault Rifle`, `[4] RPG`), Speedometer (`KM/H` + gear/drift tag when `IN_VEHICLE`).
   - Bottom-Center: Contextual prompt (`[E] Enter <Archetype>` when within hijack range, `[E] Exit Vehicle` hint).
   - Center: Dynamic crosshair (visible when aiming or weapon `2–4` active; expands slightly on rifle recoil).
   - Top-Left: Toggleable (`F3` or HUD button) Perf Counter (`FPS: 60 | Draw Calls: 42`).

---

### E. Cross-Module Dependencies & Shared Interfaces

| Module | Needs From R1 (OSM Map Pipeline) | Needs From R2 (World / Lighting / Scene) | Provides To Others |
|---|---|---|---|
| **Vehicle / Traffic** | `RoadGraph` (`nodes`, `edges`, `oneway`, `lanes`), `findNearestRoadNode(x, z)` | Ground/road Rapier static colliders, `timeOfDay` (`DAY`/`SUNSET`/`NIGHT`) for headlights | Pooled drivable/AI vehicles, hijackable targets, `splashReset` hook |
| **Player / Crowds** | `PromenadePath` + sidewalk polylines (`Marine Drive Promenade` + road sidewalk offsets) | Seawall & building Rapier colliders (for camera collision + exit checks + curb autostep) | Player world position (drives R2 chunk streaming!), `ON_FOOT`/`IN_VEHICLE` state |
| **Combat / Police** | Road graph connectivity (for police A* pathfinding & roadblock placement) | Static world colliders (hitscan & RPG impact), camera shake / lighting flash hooks | Explosion events, `FLEE`/`RAGDOLL` triggers, wanted stars |
| **HUD / Debug** | Road node/edge counts | `renderer.info.render.calls`, `timeOfDay`, streetlight/window emissives, active chunk count | `window.__MTOWN_DEBUG__` telemetry & deterministic E2E setup hooks |

---

### F. Automated Headless E2E Verification & `window.__MTOWN_DEBUG__` Contract

To guarantee 100% authentic gameplay while eliminating headless Playwright flakiness (no pointer lock, random traffic spawn distances, exact sea placement), expose a clean typed `window.__MTOWN_DEBUG__` object:

```ts
export type TimeOfDay = 'DAY' | 'SUNSET' | 'NIGHT';
export type PlayerMode = 'ON_FOOT' | 'IN_VEHICLE';
export type VehicleArchetype = 'taxi' | 'bus' | 'rickshaw' | 'sedan' | 'police';
export type WeaponSlot = 1 | 2 | 3 | 4;

export interface MTownDebugState {
  ready: boolean;
  frameCount: number;
  fps: number;
  drawCalls: number;          // renderer.info.render.calls
  triangles: number;          // renderer.info.render.triangles
  timeOfDay: TimeOfDay;
  lighting: {
    streetlightEmissive: number;
    windowEmissive: number;
  };
  world: {
    activeChunks: number;
    hasOcean: boolean;
    hasSeawall: boolean;
    streetlightInstances: number;
    roadNodeCount: number;
    roadEdgeCount: number;
  };
  assets: {
    loadedGlb: string[];
    proceduralFallbacks: string[]; // e.g. ['taxi','bus','rickshaw','sedan','police','human']
  };
  player: {
    mode: PlayerMode;
    position: [number, number, number];
    velocity: [number, number, number];
    grounded: boolean;
    health: number;
    weaponSlot: WeaponSlot;
    isAiming: boolean;
    vehicleId: string | null;
    speedKmh: number;
  };
  traffic: {
    activeCount: number;
    vehicles: Array<{
      id: string;
      archetype: VehicleArchetype;
      position: [number, number, number];
      speed: number;
      hp: number;
      isBraking: boolean;
      isExploded: boolean;
      wheelCount: number;       // 3 for rickshaw, 4 for others
      wheelWorldPositions: Array<[number, number, number]>;
      hornCount: number;
      splashResetCount: number;
    }>;
  };
  crowds: {
    activeCount: number;
    strollingCount: number;
    fleeingCount: number;
    ragdollCount: number;
  };
  combat: {
    shotsFired: number;
    rocketsFired: number;
    explosionsCount: number;
  };
  police: {
    wantedStars: number;        // 0..5
    heat: number;
    activeUnits: number;
    roadblockCount: number;
    units: Array<{
      id: string;
      position: [number, number, number];
      speed: number;
      distanceToPlayer: number;
    }>;
  };
}

export interface MTownDebugAPI {
  getState(): MTownDebugState;

  // Deterministic E2E setup helpers (mutate real physics/camera state only; never fake outcomes)
  teleportPlayerNearVehicle(archetype?: VehicleArchetype): { vehicleId: string; distance: number } | null;
  placeObstacleAheadOfVehicle(vehicleId: string, distanceMeters?: number): { obstacleId: string } | null;
  clearTestObstacles(): void;
  moveVehicleToSea(vehicleId: string): boolean; // places real vehicle RigidBody at y = -2.0 over Arabian Sea
  aimCameraAt(target: [number, number, number]): void;
  getNearestTrafficVehicleId(): string | null;
  getNearestPedestrianPos(): [number, number, number] | null;
}
```

**How Each Acceptance Criterion Maps to Playwright E2E (`npm test`)**:
1. **Boot & Zero Network/Console Errors**: Launch Chromium with `--use-gl=angle --use-angle=swiftshader --enable-webgl --ignore-gpu-blocklist`. Fail on any `pageerror`, `console.error`, or external network request (`!url.startsWith('http://localhost') && !url.startsWith('http://127.0.0.1') && !url.startsWith('data:') && !url.startsWith('blob:')`).
2. **World & Night Cycle**: Assert `activeChunks > 0`, `hasOcean`, `hasSeawall`, `streetlightInstances > 0`. Press `KeyT` through `DAY -> SUNSET -> NIGHT`; assert `lighting.streetlightEmissive` & `lighting.windowEmissive` increase in `NIGHT` vs `DAY`.
3. **Vehicles, Wheels, Traffic Braking & Sea Reset**:
   - Assert `traffic.activeCount >= 35`, all archetypes (`taxi`, `bus`, `rickshaw`, `sedan`) present, `rickshaw.wheelCount === 3`, others `=== 4`, wheel world positions track movement over frames.
   - Pick a moving AI vehicle, call `placeObstacleAheadOfVehicle(id, 8)`, assert `isBraking === true` and speed decreases within ~2s.
   - Call `moveVehicleToSea(id)` (`y = -2.0 < -1.5`), wait ~0.5s, assert `splashResetCount` incremented and `position[1] >= 0` (back on a valid road coordinate).
4. **On-Foot, Hijacking & Crowds**:
   - In `ON_FOOT`, dispatch `KeyW`, `ShiftLeft+KeyW`, `Space`; assert position deltas and jump `y > ground`.
   - Call `teleportPlayerNearVehicle('taxi')`, press real `KeyE`, assert `player.mode === 'IN_VEHICLE'`, hold `KeyW` + `KeyA`/`KeyD`, assert vehicle moves and `speedKmh > 5`. Press `KeyE` again, assert `player.mode === 'ON_FOOT'`.
   - Assert `crowds.activeCount >= 75` and strolling positions update over 1s.
5. **Combat, Panic & Police Pursuit**:
   - Ensure `ON_FOOT`, press `Digit2`, `Digit3`, `Digit4`; aim via `aimCameraAt(targetVehiclePos)`, click mouse (`mousedown`/`mouseup`), assert `rocketsFired >= 1`, `explosionsCount >= 1`, target vehicle `hp` drops or `isExploded === true`, `crowds.fleeingCount > 0`, `police.wantedStars >= 1`, `police.activeUnits >= 1`, and police unit moves closer to player over time.
6. **Performance Guardrail**: Wait for full simulation (night mode + `>= 35` traffic + `>= 75` peds) and assert `drawCalls < 150`.

---

## 3. Caveats

1. `/Users/parth/Downloads/mumbai_sandbox_multi_agent_blueprint.md` could not be read due to a system permission denial; all analysis above is grounded strictly in `/Users/parth/code/mtown/ORIGINAL_REQUEST.md` and `/Users/parth/code/mtown/data/marine-drive.osm.json`.
2. Rapier3D (`@dimforge/rapier3d-compat`) API method names (`createVehicleController`, `wheelChassisConnectionPointCs`, `wheelSuspensionLength`, `enableAutostep`, etc.) should be verified against the exact installed version of `@dimforge/rapier3d-compat` during Milestone 1 toolchain setup.
3. Coordinate convention (`-Z` forward vs `+Z` forward) and road-graph schema (`RoadNode`, `RoadEdge`) must be locked in `PROJECT.md` between Survey 1 (OSM pipeline), Survey 2 (World/AssetLoader), and R3–R5 modules before implementation begins.

---

## 4. Conclusion

The R3–R5 + E2E architecture is fully feasible within the `< 150` draw-call and zero-external-network constraints **provided three key architectural decisions are enforced from the start**:
1. **Instanced AI Traffic + Instanced Crowds**: Render the ~40 pooled AI vehicles and ~75 pedestrians with `THREE.InstancedMesh` batches (~7 + ~6 draw calls) while keeping per-vehicle separated wheel `Object3D` transforms synced to Rapier `DynamicRayCastVehicleController`.
2. **Manifest-Gated `AssetLoader`**: Check a static `/models/manifest.json` before invoking `GLTFLoader` so missing optional `.glb` files trigger clean procedural fallbacks with **zero** browser `404` console errors.
3. **Non-Cheating `window.__MTOWN_DEBUG__` Contract**: Expose read-only telemetry plus physical setup primitives (`teleportPlayerNearVehicle`, `placeObstacleAheadOfVehicle`, `moveVehicleToSea`, `aimCameraAt`) so Playwright tests execute 100% genuine Rapier physics, AI braking, hijacking, RPG blasts, and police pursuit deterministically.

---

## 5. Verification Method

Once implemented, independently verify all findings via:
1. `npx tsc --noEmit` (with `"strict": true` in `tsconfig.json`) -> 0 errors.
2. `npm run build` -> clean bundle, `public/models/manifest.json` present.
3. `npm test` (Playwright headless Chromium with WebGL flags) -> executes all 6 E2E suites above and asserts `window.__MTOWN_DEBUG__.getState().drawCalls < 150`, `traffic.activeCount >= 35`, `crowds.activeCount >= 75`, zero console/page errors, and zero external HTTP requests.
4. **Invalidation conditions**: If AI vehicles render un-instanced chassis+wheels directly (`~190+` draw calls), if `AssetLoader` issues unguarded `fetch('/models/*.glb')` requests producing `404` console errors, or if `y < -1.2` splash-reset skips player-driven/stationary vehicles, the E2E suite will fail.
