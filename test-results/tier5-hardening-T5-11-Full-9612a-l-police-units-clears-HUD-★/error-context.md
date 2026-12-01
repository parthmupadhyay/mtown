# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tier5-hardening.spec.ts >> T5-11: Full 1★ -> 0★ evasion cooldown cleanup removes all police units & clears HUD ★
- Location: tests/e2e/tier5-hardening.spec.ts:1216:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 0
Received: 2
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - generic:
    - button "[F3] Perf" [ref=e4] [cursor=pointer]
    - generic:
      - generic:
        - generic: DAY
        - generic: ★★☆☆☆
      - generic:
        - generic:
          - generic: HEALTH
          - generic: 100 / 100
    - generic:
      - generic: 0 KM/H
      - generic: "[2] Pistol"
    - generic: "[E] Exit Vehicle"
```

# Test source

```ts
  1186 |       .toBe(true);
  1187 | 
  1188 |     // Trigger active fireball/smoke + crowd panic right before sampling
  1189 |     await selectWeaponSlot(page, 4);
  1190 |     const pedPos = await getNearestPedestrianPos(page);
  1191 |     if (pedPos) {
  1192 |       await aimCameraAt(page, [pedPos[0], 0.2, pedPos[2]]);
  1193 |     }
  1194 |     const exp0 = (await getDebugState(page)).combat.explosionsCount;
  1195 |     await clickMouseButton(page, 'left', 80);
  1196 |     await expect
  1197 |       .poll(async () => (await getDebugState(page)).combat.explosionsCount)
  1198 |       .toBeGreaterThan(exp0);
  1199 | 
  1200 |     for (let sample = 0; sample < 5; sample += 1) {
  1201 |       const s = await waitFrames(page, 2);
  1202 |       expect(s.timeOfDay).toBe('NIGHT');
  1203 |       expect(s.police.wantedStars).toBe(5);
  1204 |       expect(s.police.roadblockCount).toBe(2);
  1205 |       expect(s.drawCalls).toBeLessThan(150);
  1206 |       expect(s.triangles).toBeGreaterThan(0);
  1207 |       expect(s.fps).toBeGreaterThan(0);
  1208 |       assertFiniteState(s);
  1209 |     }
  1210 |   });
  1211 | });
  1212 | 
  1213 | // ============================================================================
  1214 | // T5-11 (Isolated Fresh Page): Full 1★ -> 0★ Evasion Cooldown Cleanup (18s + Decay)
  1215 | // ============================================================================
  1216 | test('T5-11: Full 1★ -> 0★ evasion cooldown cleanup removes all police units & clears HUD ★', async ({
  1217 |   page,
  1218 | }) => {
  1219 |   test.setTimeout(90_000);
  1220 |   const purity = attachPurityGuards(page);
  1221 |   const booted = await bootMTown(page, { minFrames: 10 });
  1222 |   expect(booted.police.wantedStars).toBe(0);
  1223 |   expect(booted.police.activeUnits).toBe(0);
  1224 |   expect(booted.police.roadblockCount).toBe(0);
  1225 | 
  1226 |   // 1 pistol shot skyward -> 1★ (heat = 12)
  1227 |   await selectWeaponSlot(page, 2);
  1228 |   await aimCameraAt(page, [
  1229 |     booted.player.position[0],
  1230 |     45,
  1231 |     booted.player.position[2],
  1232 |   ]);
  1233 |   await clickMouseButton(page, 'left', 70);
  1234 | 
  1235 |   await expect
  1236 |     .poll(async () => {
  1237 |       const s = await getDebugState(page);
  1238 |       return s.police.wantedStars === 1 && s.police.activeUnits === 1;
  1239 |     })
  1240 |     .toBe(true);
  1241 | 
  1242 |   // Hijack getaway sedan (heat becomes 30, still 1★) and keep police in 100..210m evasion band
  1243 |   const { state: inSedan } = await hijackArchetype(page, 'sedan');
  1244 |   const wps = getMarineDriveCorridorPoints('north', inSedan.player.position[2]);
  1245 |   let wpIdx = 0;
  1246 |   const stuck = { count: 0 };
  1247 | 
  1248 |   const deadline = Date.now() + 75_000;
  1249 |   while (Date.now() < deadline) {
  1250 |     const s = await getDebugState(page);
  1251 |     if (
  1252 |       s.police.wantedStars === 0 &&
  1253 |       s.police.heat === 0 &&
  1254 |       s.police.activeUnits === 0 &&
  1255 |       s.police.roadblockCount === 0
  1256 |     ) {
  1257 |       break;
  1258 |     }
  1259 | 
  1260 |     const minDist =
  1261 |       s.police.units.length > 0
  1262 |         ? Math.min(...s.police.units.map((u) => u.distanceToPlayer))
  1263 |         : 999;
  1264 | 
  1265 |     if (minDist < 155) {
  1266 |       while (
  1267 |         wpIdx < wps.length - 1 &&
  1268 |         Math.hypot(
  1269 |           wps[wpIdx][0] - s.player.position[0],
  1270 |           wps[wpIdx][1] - s.player.position[2]
  1271 |         ) < 28
  1272 |       ) {
  1273 |         wpIdx += 1;
  1274 |       }
  1275 |       const target = wps[Math.min(wpIdx, wps.length - 1)] ?? [
  1276 |         s.player.position[0] - 80,
  1277 |         s.player.position[2] - 250,
  1278 |       ];
  1279 |       await driveStepToward(page, target, 260, stuck);
  1280 |     } else {
  1281 |       await page.waitForTimeout(350);
  1282 |     }
  1283 |   }
  1284 | 
  1285 |   const cleared = await waitFrames(page, 4);
> 1286 |   expect(cleared.police.wantedStars).toBe(0);
       |                                      ^ Error: expect(received).toBe(expected) // Object.is equality
  1287 |   expect(cleared.police.heat).toBe(0);
  1288 |   expect(cleared.police.activeUnits).toBe(0);
  1289 |   expect(cleared.police.roadblockCount).toBe(0);
  1290 | 
  1291 |   const starsBox = page.locator('.mt-stars');
  1292 |   await expect(starsBox).not.toHaveClass(/is-wanted/);
  1293 |   const starsText = (await starsBox.textContent()) ?? '';
  1294 |   expect(starsText).not.toContain('★');
  1295 | 
  1296 |   await ensurePlayerMode(page, 'ON_FOOT');
  1297 |   assertFiniteState(await waitFrames(page, 2));
  1298 |   purity.assertClean();
  1299 |   purity.detach();
  1300 | });
  1301 | 
  1302 | // ============================================================================
  1303 | // T5-13 (Isolated Fresh Page): High-Speed Crash Damage & Roadblock Jeep Reclaim at 0★
  1304 | // ============================================================================
  1305 | test('T5-13: High-speed crash deals handleCollisionForce damage & hijacked roadblock jeep is reclaimed at 0★', async ({
  1306 |   page,
  1307 | }) => {
  1308 |   test.setTimeout(150_000);
  1309 |   const purity = attachPurityGuards(page);
  1310 |   await bootMTown(page, { minFrames: 10 });
  1311 | 
  1312 |   // 1. Verify handleCollisionForce deals real crash damage on impact
  1313 |   const { vehicleId: crashVehId } = await hijackArchetype(page, 'sedan');
  1314 |   await holdKey(page, 'Space', 900); // > 0.75s initial spawn collisionDamageCooldown while braking to a stop
  1315 |   const preCrash = await waitFrames(page, 2);
  1316 |   const hpBefore =
  1317 |     findVehicleSnapshot(preCrash, crashVehId)?.hp ?? 100;
  1318 | 
  1319 |   await placeObstacleAheadOfVehicle(page, crashVehId, 12);
  1320 |   await focusGameCanvas(page);
  1321 |   await page.keyboard.down('KeyW');
  1322 |   try {
  1323 |     await expect
  1324 |       .poll(
  1325 |         async () => {
  1326 |           const s = await getDebugState(page);
  1327 |           return findVehicleSnapshot(s, crashVehId)?.hp ?? hpBefore;
  1328 |         },
  1329 |         { timeout: 12_000, intervals: [150] }
  1330 |       )
  1331 |       .toBeLessThan(hpBefore);
  1332 |   } finally {
  1333 |     await page.keyboard.up('KeyW');
  1334 |   }
  1335 | 
  1336 |   await clearTestObstacles(page);
  1337 |   await ensurePlayerMode(page, 'ON_FOOT');
  1338 | 
  1339 |   // 2. Escalate to 4★ (3 RPGs => 156 heat >= 145) facing north along Marine Drive
  1340 |   const preEsc = await getDebugState(page);
  1341 |   await aimCameraAt(page, [
  1342 |     preEsc.player.position[0] - 12,
  1343 |     0.2,
  1344 |     preEsc.player.position[2] - 120,
  1345 |   ]);
  1346 |   await selectWeaponSlot(page, 4);
  1347 |   for (let i = 0; i < 3; i += 1) {
  1348 |     await clickMouseButton(page, 'left', 80);
  1349 |     await page.waitForTimeout(1350);
  1350 |   }
  1351 | 
  1352 |   await expect
  1353 |     .poll(
  1354 |       async () => {
  1355 |         const s = await getDebugState(page);
  1356 |         return s.police.wantedStars >= 4 && s.police.roadblockCount >= 1;
  1357 |       },
  1358 |       { timeout: 15_000, intervals: [250] }
  1359 |     )
  1360 |     .toBe(true);
  1361 | 
  1362 |   const fourStar = await getDebugState(page);
  1363 |   const rbTarget = fourStar.traffic.vehicles.find(
  1364 |     (v) => v.id.startsWith('police_rb_') && !v.isExploded
  1365 |   );
  1366 |   expect(rbTarget).toBeDefined();
  1367 |   if (!rbTarget) throw new Error('Expected active roadblock jeep');
  1368 |   let rbId = rbTarget.id;
  1369 | 
  1370 |   // Drive a sedan near the roadblock jeep, exit, walk up to rbId, and hijack it
  1371 |   await hijackArchetype(page, 'sedan');
  1372 |   const approachStuck = { count: 0 };
  1373 |   for (let step = 0; step < 50; step += 1) {
  1374 |     const s = await getDebugState(page);
  1375 |     const liveRb = findVehicleSnapshot(s, rbId);
  1376 |     if (!liveRb) break;
  1377 |     if (distanceXZ(s.player.position, liveRb.position) < 10) {
  1378 |       break;
  1379 |     }
  1380 |     await driveStepToward(
  1381 |       page,
  1382 |       [liveRb.position[0], liveRb.position[2]],
  1383 |       240,
  1384 |       approachStuck
  1385 |     );
  1386 |   }
```