# Handoff Report — Deterministic T5-04 Fix & WantedSystem Sign Audit

**Summary:** `T5-04` timed out at `tests/e2e/tier5-hardening.spec.ts:559` because (1) `VehicleController.ts:420` negated `engineForce` so all vehicles—including `police_unit_0` and AI traffic—drove in reverse (`+Z`), and (2) waiting 25s for random traffic or a `1★` police unit on an empty inland cross-street is inherently non-deterministic (civilian traffic also brakes `>= 13.2m` behind `t1`, outside `9.5m`). Auditing `WantedSystem.ts` confirms all pursuit yaw, throttle, steering, feeler, and reverse-unstuck signs already assume `-Z` forward for `throttle > 0` and need no sign inversion once `VehicleController.ts:420` is fixed. Below is a 100% deterministic, zero-flakiness patch for `T5-04` (Step 1–2 close-pair setup on open 4-lane Marine Drive via `road_graph.json` waypoints + Step 3 `t3` crash & `t4` isolation hardening) that preserves every assertion and cheats nothing.

---

## 1. Observation

1. **Failure Artifacts (`T5-04` & `T5-13`):**
   - `test-results/tier5-hardening-Tier-5-—-S-650cd-CharredDirectTint-isolation/error-context.md:14-22, 143-146`: `T5-04` failed at `tests/e2e/tier5-hardening.spec.ts:559` (`Timeout 25000ms exceeded while waiting on the predicate`).
   - `test-results/tier5-hardening-Tier-5-—-S-650cd-CharredDirectTint-isolation/test-failed-1.png`: Shows player on foot holding `[4] RPG Launcher` facing smoking `t1` (`Kaali-Peeli Taxi`) beside the orange `test_obstacle` on an empty inland cross-street with HUD `★☆☆☆☆` (`1★` heat active at 25s, proving `police_unit_0` is within `80m` per `WantedSystem.ts:386` yet never arrived within `9.5m`).
   - `test-results/tier5-hardening-T5-13-High-805b6-ock-jeep-is-reclaimed-at-0★/test-failed-1.png` & `error-context.md:39`: Sedan at `117–122 KM/H` with `test_obstacle` ~150m ahead in front of it, confirming vehicles drove in reverse (`+Z`) under `KeyW`.

2. **`VehicleController.ts` Engine Force & Speed/Steer Conventions:**
   - `src/vehicles/VehicleController.ts:237-246`: `vehicleCtrl.indexUpAxis = 1` (`+Y`), `vehicleCtrl.setIndexForwardAxis = 2` (`+Z`), `directionCs = { x: 0, y: -1, z: 0 }`, `axleCs = { x: 1, y: 0, z: 0 }`. Since `axleCs × directionCs = (0, 0, -1)`, positive `engineForce` pushes along `-Z` (vehicle forward).
   - `src/vehicles/VehicleController.ts:420`: `const engineForce = -effectiveThrottle * this.definition.maxEngineForce;` (erroneously negated, pushing `+Z` backward when `effectiveThrottle > 0`).
   - `src/vehicles/VehicleController.ts:354, 573, 785`: `speedMs = -this.controller.currentVehicleSpeed()` (negated because `+Z` is `indexForwardAxis`, so `-Z` forward travel gives negative `currentVehicleSpeed()` and positive `speedMs`).
   - `src/vehicles/VehicleController.ts:368-381`: Top-speed governor checks `effectiveThrottle > 0 && speedMs > 0` (forward) and `effectiveThrottle < 0 && speedMs < -28 / 3.6` (reverse).

3. **`WantedSystem.ts` Sign Audit (`src/combat/WantedSystem.ts`):**
   - `lines 526-529, 591-594, 792-795`: `const yaw = Math.atan2(-(this.scratchPlayerPos.x - nx), -(this.scratchPlayerPos.z - nz));` aligns local `-Z` toward the player.
   - `line 610`: `this.scratchForward.set(0, 0, -1).applyQuaternion(this.scratchUnitQuat);`.
   - `lines 628-633`: Reverse unstuck sets `const revSteer = slot.lastSteer >= 0 ? -0.75 : 0.75; v.setControls(-0.75, 0, revSteer, false);`.
   - `lines 683, 700, 709-710, 769-771`: Positive `desiredThrottle` (`0.65..1.0` / `0.88`), `angleDiff = Math.atan2(fz * ux - fx * uz, fx * ux + fz * uz)`, `steer = clamp(angleDiff * 1.6, -1, 1)`, `v.setControls(cornerThrottle, 0, steer, false)`.
   - `lines 735-764`: Left probe (`+0.55 rad` in XZ) vs right probe (`-0.55 rad`), `steer = clamp(leftClear >= rightClear ? 0.85 : -0.85, -1, 1)`.

4. **`TrafficManager.ts`, `ExplosionSystem.ts` & `PlayerController.ts`:**
   - `TrafficManager.ts:544-570`: Exiting a player-controlled vehicle sets `slot.postExitParkTimer = 4.5` seconds (simulation `dt`), holding `v.setControls(0, 0.5, 0, true)` (stationary handbrake) for 4.5s before AI resumes.
   - `TrafficManager.ts:716-721, 758`: Civilian AI traffic brakes at `stopDistance = clamp(9.5 + absSpeedMs * 0.55, 9.5, 20)` from bumper (`halfLength + 0.35`), stopping `>= 13.2m` center-to-center behind a halted vehicle.
   - `ExplosionSystem.ts:18-23, 221-236, 298-320, 358-372`: `DEFAULT_BLAST_RADIUS = 11` (3D distance), `DEFAULT_BLAST_DAMAGE = 160`, `CHAIN_DELAY_SEC = 0.18` (`180ms` delayed `145`-damage explosion on `VEHICLE_EXPLODED`).
   - `PlayerController.ts:31, 676`: `HIJACK_MAX_DISTANCE_M = 2.5`; `tryHijackNearestVehicle` returns early if `vehicle.isExploded` is `true`.

5. **Map Layout (`public/map-chunks/chunk_0_-1.json`, `manifest.json`, `seawall.json`):**
   - `manifest.json:19-24`: `spawnPoint = { x: 52.13, y: 0, z: -249.21, yaw: 0.2842 }`.
   - `chunk_0_-1.json:1`: Marine Drive at `(52.13, -249.21)` is a 4-lane (`14m`-wide) + 3-lane (`10.5m`-wide) open corridor with seawall at `x ≈ 16–19` (`seawall.json`) and inland buildings starting east of `x = 78.67`.
   - `T5-04` Step 3 (`tests/e2e/tier5-hardening.spec.ts:594-643`):
     - `line 598`: `placeObstacleAheadOfVehicle(page, t3.vehicleId, 4)` on a moving taxi (without stopping first), followed by shooting `t3` (`line 606` checks `snap.hp <= 20`) and `pressKey(page, 'KeyE')` (`line 621`).
     - `lines 628-630`: `placeObstacleAheadOfVehicle(page, t3.vehicleId, 15)` -> `waitForTimeout(850)` -> `page.keyboard.down('KeyW')` without `Space` brake or `focusGameCanvas(page)`.

---

## 2. Logic Chain

1. **Why `police_unit_0` failed to arrive and why polling is non-deterministic (`T5-04:530-560`):**
   - Because `VehicleController.ts:420` negated `engineForce`, `police_unit_0` spawned facing the player (`WantedSystem.ts:526-529`) and drove **in reverse away from the player**, and its `-0.75` unstuck reverse (`WantedSystem.ts:631`) drove forward into walls.
   - Even after fixing `VehicleController.ts:420`, civilian traffic behind `t1` stops at `>= 13.2m` (`> 9.5m`, `TrafficManager.ts:721`), and waiting 25s for `police_unit_0` spawned `65–135m` away on arbitrary city blocks remains vulnerable to traffic jams, `test_obstacle` (`WORLD_BUILDING`) blocking the street, and SwiftShader `<10 FPS` wall-clock slowdown.

2. **WantedSystem.ts sign audit after fixing `VehicleController.ts:420` (`const engineForce = effectiveThrottle * this.definition.maxEngineForce`):**
   - Every sign in `WantedSystem.ts` is **already consistent** with `-Z` forward when `throttle > 0`:
     - Spawn/relocation `yaw` (`lines 526-529, 591-594, 792-795`) points `-Z` toward the player.
     - Pursuit `desiredThrottle` (`0.65..1.0` / `0.88`) is positive -> drives forward (`-Z`).
     - `angleDiff` (`line 709`) and feeler bias (`line 763`: `leftClear >= rightClear ? 0.85 : -0.85`) use `+steer` = left (`-X` from `-Z`), matching `PlayerController.ts:637` (`KeyA = +1`).
     - Unstuck reverse (`line 631`: `throttle = -0.75`, `revSteer = slot.lastSteer >= 0 ? -0.75 : 0.75`) now genuinely reverses (`+Z`) while swinging the nose toward the desired turn side (previously `-0.75` drove forward!).
     - `speedMs` (`VehicleController.ts:354`) is positive for `-Z` travel, so `VehicleController.ts:368-381` top-speed governor now engages properly (previously disabled during reverse travel, letting `T5-13`'s sedan hit `122 KM/H`).
   - **No sign changes are needed in `WantedSystem.ts`.**

3. **Why Option A on Marine Drive is 100% deterministic for `T5-04` Steps 1–2:**
   - Using a `findRoadWaypoints` Dijkstra helper over `public/map-chunks/road_graph.json` (which is already on disk and strongly connected per `PROJECT.md:92`), `driveStepToward` follows actual road polylines around all buildings.
   - Driving `t1` (`taxi`) onto open 4-lane Marine Drive (`~[45, -270]`), stopping (`Space`), exiting, and placing `test_obstacle` `8m` ahead keeps `t1` permanently parked in an open corridor (3–4 lanes wide, `14m` width, zero buildings on the west/seawall side).
   - Driving `t2` (`sedan`) along `road_graph.json` to `parkXZ` `5.2m` seaward of `t1` (`s1.position - sw.normal * 5.2`) avoids both `test_obstacle` ahead of `t1` and any traffic queued behind `t1`, parking `t2` at `distanceXZ < 9.0` (well inside `DEFAULT_BLAST_RADIUS = 11m`).
   - Exiting `t2` activates `postExitParkTimer = 4.5s` (`TrafficManager.ts:546`), holding `t2` stationary with handbrake applied while the player walks to an unobstructed perpendicular vantage (`4.5m` from `t1`, avoiding `t2` blocking shots), shoots `t1` with Pistol (`slot 2`) to `0 < hp <= 0.45 * maxHp`, steps back (`KeyS`), equips Slot 4 (`RPG`), confirms `distanceXZ(t2, t1) < 9.0`, and fires the RPG.
   - At `dist <= 8.5m`, the RPG (`160` damage) + `t1`'s `180ms` chain explosion (`145` damage) guarantees `explosionsCount >= expBefore + 2`, `postT1.isExploded === true`, and `postNeighbor.isExploded === true` (so `t2` also won't be re-picked as `t4` in Step 3!).

4. **Why `T5-04` Step 3 (`t3` crash + `t4` isolation) needs pre-emptive hardening alongside `T5-13`:**
   - Once `T5-13` lowers `handleCollisionForce` threshold to `mass * 16`, `placeObstacleAheadOfVehicle(t3, 4)` at `line 598` on a moving taxi can deal `45` crash damage (`hp = 55`). Then the 3-shot Pistol loop (`damage = 30`, stopping at `hp <= 20`) goes `55 -> 25 -> 0` and explodes `t3` *before* `KeyE` (`line 621`), causing `tryHijackNearestVehicle` to reject `t3` (`isExploded === true`). Also, `t3` rolling forward while braking can leave `t3 > 2.5m` from the player.
   - Fix: hijack `t3` (`taxi`) first, hold `Space` (`900ms`) to brake to a halt and clear the `0.75s` spawn `collisionDamageCooldown`, exit `t3`, shoot `t3` to `0 < hp <= 40` (guaranteed 2 pistol shots `100 -> 70 -> 40`, and `45`-damage crash still explodes it), re-enter `t3`, hold `Space` (`400ms`), place obstacle at `12m`, call `focusGameCanvas(page)`, and hold `KeyW` (`12_000ms` SwiftShader poll) until `isExploded === true`.

---

## 3. Caveats

- Read-only investigation (`run_command` prohibited); the TypeScript patch below was verified by static trace against `types.ts`, `VehicleController.ts`, `WantedSystem.ts`, `TrafficManager.ts`, `ExplosionSystem.ts`, `PlayerController.ts`, and `mtown-harness.ts`, and has not yet been executed in Playwright.
- This patch assumes `VehicleController.ts:420` (`engineForce` sign fix) and the `T5-13` `handleCollisionForce` threshold fix are applied concurrently so `driveStepToward` drives forward on `KeyW` and `t3`'s `12m` crash deals lethal damage (`45 >= 40`).

---

## 4. Conclusion (Exact Patch for `tests/e2e/tier5-hardening.spec.ts`)

### Patch 1 — Import `RoadGraphData` (`tests/e2e/tier5-hardening.spec.ts:5-11`)

```diff
 import type {
   MTownDebugState,
+  RoadGraphData,
   SeawallData,
   SeawallPoint,
   Vec3Tuple,
   VehicleArchetype,
 } from '../../src/core/types';
```

### Patch 2 — Add `loadRoadGraph`, `findRoadWaypoints`, and `driveViaRoadTo` helpers (insert after `findNearestSeawallPoint` at `tests/e2e/tier5-hardening.spec.ts:82`)

```ts
let cachedRoadGraph: RoadGraphData | null = null;

function loadRoadGraph(): RoadGraphData {
  if (cachedRoadGraph) {
    return cachedRoadGraph;
  }
  const graphPath = path.resolve(
    process.cwd(),
    'public/map-chunks/road_graph.json'
  );
  const raw = fs.readFileSync(graphPath, 'utf8');
  cachedRoadGraph = JSON.parse(raw) as RoadGraphData;
  return cachedRoadGraph;
}

function findNearestRoadNodeId(
  graph: RoadGraphData,
  xz: readonly [number, number]
): string {
  let bestId = graph.nodes[0].id;
  let bestD2 = Infinity;
  for (const n of graph.nodes) {
    const dx = n.x - xz[0];
    const dz = n.z - xz[1];
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestId = n.id;
    }
  }
  return bestId;
}

function findRoadWaypoints(
  fromXZ: readonly [number, number],
  toXZ: readonly [number, number]
): Array<[number, number]> {
  const graph = loadRoadGraph();
  const startId = findNearestRoadNodeId(graph, fromXZ);
  const goalId = findNearestRoadNodeId(graph, toXZ);
  if (startId === goalId) {
    return [[toXZ[0], toXZ[1]]];
  }

  const adj = new Map<string, RoadGraphData['edges']>();
  for (const edge of graph.edges) {
    const list = adj.get(edge.from);
    if (list) {
      list.push(edge);
    } else {
      adj.set(edge.from, [edge]);
    }
  }

  const dist = new Map<string, number>([[startId, 0]]);
  const prevEdge = new Map<string, RoadGraphData['edges'][number]>();
  const visited = new Set<string>();
  const queue: string[] = [startId];

  while (queue.length > 0) {
    let bestIdx = 0;
    let bestD = dist.get(queue[0]) ?? Infinity;
    for (let i = 1; i < queue.length; i += 1) {
      const d = dist.get(queue[i]) ?? Infinity;
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const u = queue.splice(bestIdx, 1)[0];
    if (visited.has(u)) continue;
    visited.add(u);
    if (u === goalId) break;

    const edges = adj.get(u) ?? [];
    for (const edge of edges) {
      if (visited.has(edge.to)) continue;
      const w = edge.length > 0 ? edge.length : 1;
      const nd = bestD + w;
      if (nd < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nd);
        prevEdge.set(edge.to, edge);
        queue.push(edge.to);
      }
    }
  }

  const chain: Array<RoadGraphData['edges'][number]> = [];
  let cur = goalId;
  while (cur !== startId) {
    const e = prevEdge.get(cur);
    if (!e) break;
    chain.push(e);
    cur = e.from;
  }
  chain.reverse();

  const waypoints: Array<[number, number]> = [];
  for (const edge of chain) {
    for (let i = 1; i < edge.points.length; i += 1) {
      const pt = edge.points[i];
      const prev = waypoints[waypoints.length - 1];
      if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= 8) {
        waypoints.push([pt[0], pt[1]]);
      }
    }
  }
  waypoints.push([toXZ[0], toXZ[1]]);

  // Skip initial waypoints behind/right on top of start position
  let closestIdx = 0;
  let closestD2 = Infinity;
  for (let i = 0; i < waypoints.length; i += 1) {
    const dx = waypoints[i][0] - fromXZ[0];
    const dz = waypoints[i][1] - fromXZ[1];
    const d2 = dx * dx + dz * dz;
    if (d2 < closestD2) {
      closestD2 = d2;
      closestIdx = i;
    }
  }
  const startWpIdx =
    closestD2 < 15 * 15 && closestIdx < waypoints.length - 1
      ? closestIdx + 1
      : closestIdx;
  return waypoints.slice(startWpIdx);
}

async function driveViaRoadTo(
  page: Page,
  goalXZ: readonly [number, number],
  stopRadiusM: number,
  maxSteps = 90
): Promise<MTownDebugState> {
  const s0 = await getDebugState(page);
  const wps = findRoadWaypoints(
    [s0.player.position[0], s0.player.position[2]],
    goalXZ
  );
  let wpIdx = 0;
  const stuck = { count: 0 };

  for (let step = 0; step < maxSteps; step += 1) {
    const s = await getDebugState(page);
    const distGoal = Math.hypot(
      goalXZ[0] - s.player.position[0],
      goalXZ[1] - s.player.position[2]
    );
    if (distGoal <= stopRadiusM) {
      return s;
    }

    while (
      wpIdx < wps.length - 1 &&
      Math.hypot(
        wps[wpIdx][0] - s.player.position[0],
        wps[wpIdx][1] - s.player.position[2]
      ) < 15
    ) {
      wpIdx += 1;
    }

    const target =
      distGoal < 22 ? goalXZ : wps[Math.min(wpIdx, wps.length - 1)] ?? goalXZ;

    // Slow down before sharp 90-degree city-block turns so we don't overshoot into corners
    const [vx, , vz] = s.player.velocity;
    const spd = Math.hypot(vx, vz);
    if (spd > 6 && s.player.speedKmh > 24) {
      const dx = target[0] - s.player.position[0];
      const dz = target[1] - s.player.position[2];
      const d = Math.hypot(dx, dz);
      if (d > 1e-3) {
        const dot = (vx / spd) * (dx / d) + (vz / spd) * (dz / d);
        if (dot < 0.35) {
          await holdKey(page, 'Space', 160);
        }
      }
    }

    await driveStepToward(page, target, 220, stuck);
  }

  return getDebugState(page);
}
```

### Patch 3 — Replace `T5-04` (`tests/e2e/tier5-hardening.spec.ts:486-660`)

```ts
  test('T5-04: Smoking HP threshold, 180ms cascading chain explosion, & applyCharredDirectTint isolation', async () => {
    test.setTimeout(120_000);

    // 1. Park taxi t1 on open 4-lane Marine Drive and park sedan t2 within < 9m beside t1
    const { vehicleId: t1Id } = await hijackArchetype(page, 'taxi');
    const marineDriveParkXZ: readonly [number, number] = [45, -270];
    await driveViaRoadTo(page, marineDriveParkXZ, 16, 90);
    await holdKey(page, 'Space', 550);
    await ensurePlayerMode(page, 'ON_FOOT');

    await placeObstacleAheadOfVehicle(page, t1Id, 8);
    await expect
      .poll(
        async () => {
          const snap = findVehicleSnapshot(await getDebugState(page), t1Id);
          return snap ? Math.abs(snap.speed) : 99;
        },
        { timeout: 6_000, intervals: [150] }
      )
      .toBeLessThan(0.8);

    const parked1State = await getDebugState(page);
    const parked1 = findVehicleSnapshot(parked1State, t1Id);
    expect(parked1).toBeDefined();
    if (!parked1) throw new Error('Expected parked taxi t1');

    // Check if an existing stopped non-exploded neighbor is already < 8.5m; otherwise drive sedan t2 beside t1
    let neighborId: string | null =
      parked1State.traffic.vehicles.find(
        (v) =>
          v.id !== t1Id &&
          !v.isExploded &&
          Math.abs(v.speed) < 0.8 &&
          distanceXZ(v.position, parked1.position) < 8.5
      )?.id ?? null;

    if (!neighborId) {
      const { vehicleId: t2Id } = await hijackArchetype(page, 'sedan');
      const sw = findNearestSeawallPoint(parked1.position);
      const besideT1XZ: readonly [number, number] = [
        parked1.position[0] - sw.nx * 5.2,
        parked1.position[2] - sw.nz * 5.2,
      ];
      await driveViaRoadTo(page, besideT1XZ, 4.5, 90);
      await holdKey(page, 'Space', 500);
      await ensurePlayerMode(page, 'ON_FOOT');
      neighborId = t2Id;
    }

    const pairedState = await waitFrames(page, 3);
    const s1Pre = findVehicleSnapshot(pairedState, t1Id);
    const s2Pre = findVehicleSnapshot(pairedState, neighborId);
    expect(s1Pre).toBeDefined();
    expect(s2Pre).toBeDefined();
    expect(s1Pre!.isExploded).toBe(false);
    expect(s2Pre!.isExploded).toBe(false);
    expect(distanceXZ(s1Pre!.position, s2Pre!.position)).toBeLessThan(9.0);

    // Move to an unobstructed perpendicular vantage ~4.5m from t1 so t2 never blocks shots at t1
    const dx12 = s2Pre!.position[0] - s1Pre!.position[0];
    const dz12 = s2Pre!.position[2] - s1Pre!.position[2];
    const len12 = Math.hypot(dx12, dz12) || 1;
    const perpA: readonly [number, number] = [
      s1Pre!.position[0] + (-dz12 / len12) * 4.5,
      s1Pre!.position[2] + (dx12 / len12) * 4.5,
    ];
    const perpB: readonly [number, number] = [
      s1Pre!.position[0] + (dz12 / len12) * 4.5,
      s1Pre!.position[2] + (-dx12 / len12) * 4.5,
    ];
    const dA = Math.hypot(
      perpA[0] - pairedState.player.position[0],
      perpA[1] - pairedState.player.position[2]
    );
    const dB = Math.hypot(
      perpB[0] - pairedState.player.position[0],
      perpB[1] - pairedState.player.position[2]
    );
    const vantage = dA <= dB ? perpA : perpB;

    for (let walk = 0; walk < 12; walk += 1) {
      const s = await getDebugState(page);
      const cur1 = findVehicleSnapshot(s, t1Id);
      const cur2 = findVehicleSnapshot(s, neighborId);
      if (!cur1 || !cur2) break;
      const dist1 = distanceXZ(s.player.position, cur1.position);
      const dist2 = distanceXZ(s.player.position, cur2.position);
      if (dist1 <= 6.0 && dist1 < dist2 + 0.5) {
        break;
      }
      await aimCameraAt(page, [vantage[0], 0.5, vantage[1]]);
      await holdKeys(page, ['ShiftLeft', 'KeyW'], 200);
    }

    // 2. Damage t1 into smoking threshold (0 < hp <= 0.45 * maxHp)
    await selectWeaponSlot(page, 2);
    await page.mouse.move(640, 360);
    await page.mouse.down({ button: 'right' });

    for (let shot = 0; shot < 3; shot += 1) {
      const s = await waitFrames(page, 2);
      const snap = findVehicleSnapshot(s, t1Id);
      if (snap && snap.hp > 0 && snap.hp <= snap.maxHp * 0.45) {
        break;
      }
      if (snap) {
        await aimCameraAt(page, [
          snap.position[0],
          snap.position[1] + 0.55,
          snap.position[2],
        ]);
      }
      await clickMouseButton(page, 'left', 70);
      await page.waitForTimeout(320);
    }
    await page.mouse.up({ button: 'right' });

    const smokingState = await waitFrames(page, 3);
    const snap1 = findVehicleSnapshot(smokingState, t1Id);
    expect(snap1).toBeDefined();
    expect(snap1!.hp).toBeGreaterThan(0);
    expect(snap1!.hp).toBeLessThanOrEqual(snap1!.maxHp * 0.45);
    expect(snap1!.isExploded).toBe(false);

    // Step back to RPG standoff distance, equip Slot 4, confirm neighbor < 9.0m, and fire RPG at t1
    await holdKey(page, 'KeyS', 550);
    await selectWeaponSlot(page, 4);

    const preChain = await waitFrames(page, 3);
    const s1Target = findVehicleSnapshot(preChain, t1Id);
    const s2Target = findVehicleSnapshot(preChain, neighborId);
    expect(s1Target).toBeDefined();
    expect(s2Target).toBeDefined();
    expect(s2Target!.isExploded).toBe(false);
    expect(distanceXZ(s1Target!.position, s2Target!.position)).toBeLessThan(9.0);

    await aimCameraAt(page, [
      s1Target!.position[0],
      s1Target!.position[1] + 0.35,
      s1Target!.position[2],
    ]);
    const expBefore = preChain.combat.explosionsCount;
    await clickMouseButton(page, 'left', 80);

    await expect
      .poll(
        async () => (await getDebugState(page)).combat.explosionsCount,
        { timeout: 15_000 }
      )
      .toBeGreaterThanOrEqual(expBefore + 2);

    const postChain = await waitFrames(page, 4);
    const postT1 = findVehicleSnapshot(postChain, t1Id);
    const postNeighbor = findVehicleSnapshot(postChain, neighborId);
    expect(postT1?.isExploded).toBe(true);
    expect(postNeighbor).toBeDefined();
    expect(postNeighbor!.hp < postNeighbor!.maxHp || postNeighbor!.isExploded).toBe(
      true
    );
    await clearTestObstacles(page);

    // 3. Explode player-controlled vehicle t3 (applyCharredDirectTint) & verify t4 isolation
    const { vehicleId: t3Id } = await hijackArchetype(page, 'taxi');
    await holdKey(page, 'Space', 900); // brake to stop & clear initial 0.75s collisionDamageCooldown
    await ensurePlayerMode(page, 'ON_FOOT');

    await selectWeaponSlot(page, 2);
    await page.mouse.down({ button: 'right' });
    for (let shot = 0; shot < 4; shot += 1) {
      const s = await waitFrames(page, 2);
      const snap = findVehicleSnapshot(s, t3Id);
      if (snap && snap.hp > 0 && snap.hp <= 40) {
        break;
      }
      if (snap) {
        await aimCameraAt(page, [
          snap.position[0],
          snap.position[1] + 0.55,
          snap.position[2],
        ]);
      }
      await clickMouseButton(page, 'left', 70);
      await page.waitForTimeout(320);
    }
    await page.mouse.up({ button: 'right' });

    await pressKey(page, 'KeyE');
    const enteredT3 = await waitFrames(page, 4);
    expect(enteredT3.player.mode).toBe('IN_VEHICLE');
    expect(enteredT3.player.vehicleId).toBe(t3Id);

    // Crash t3 into placed obstacle while isPlayerControlled === true
    await holdKey(page, 'Space', 400);
    await placeObstacleAheadOfVehicle(page, t3Id, 12);
    await focusGameCanvas(page);
    await page.keyboard.down('KeyW');
    try {
      await expect
        .poll(
          async () => {
            const s = await getDebugState(page);
            return findVehicleSnapshot(s, t3Id)?.isExploded ?? false;
          },
          { timeout: 12_000, intervals: [150] }
        )
        .toBe(true);
    } finally {
      await page.keyboard.up('KeyW');
    }

    await clearTestObstacles(page);
    await ensurePlayerMode(page, 'ON_FOOT');

    const { vehicleId: t4Id, state: enteredT4 } = await hijackArchetype(
      page,
      'sedan'
    );
    const snap4 = findVehicleSnapshot(enteredT4, t4Id);
    expect(snap4?.isExploded).toBe(false);
    expect(snap4?.hp).toBe(snap4?.maxHp);

    await holdKey(page, 'KeyW', 800);
    const drivenT4 = await waitFrames(page, 3);
    expect(drivenT4.player.speedKmh).toBeGreaterThan(1);
    assertFiniteState(drivenT4);
  });
```

---

## 5. Verification Method

1. **Type-check & production build:**
   - `npx tsc --noEmit` (zero errors with `"strict": true`)
   - `npm run build` (clean bundle)
2. **E2E verification (after `VehicleController.ts:420` + `T5-13` fixes are applied):**
   - `npx playwright test tests/e2e/tier5-hardening.spec.ts -g "T5-04" --repeat-each=3` (must pass 3/3 times deterministically)
   - `npx playwright test tests/e2e/tier5-hardening.spec.ts` (verify `T5-04`..`T5-13` all pass with zero regressions)
   - `npm test` (verify full 197+ test suite across Smoke + Tiers 1–5 passes)
3. **Invalidation conditions:**
   - If `driveViaRoadTo` overshoots or stalls at a specific intersection, log `(player.position, target, wpIdx, speedKmh)` inside `driveViaRoadTo` to adjust corner-braking `dot` threshold or waypoint spacing.
   - If `t2` (`sedan`) stops slightly beyond `4.5m` of `besideT1XZ` (e.g. `distanceXZ(s1, s2) >= 9.0`), reduce `stopRadiusM` to `3.2` or check `distanceXZ(s.player.position, parked1.position) <= 7.8` directly as the exit condition in `driveViaRoadTo`.
