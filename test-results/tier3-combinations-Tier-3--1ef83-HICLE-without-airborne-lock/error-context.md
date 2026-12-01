# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tier3-combinations.spec.ts >> Tier 3 — Group 2: On-Foot, Hijacking, Vehicles & Weapon/HUD Pairs >> T3-08 (F9 × F10): Sprint and jump on foot then E-key hijack transitions cleanly to IN_VEHICLE without airborne lock
- Location: tests/e2e/tier3-combinations.spec.ts:316:3

# Error details

```
TimeoutError: browserType.launch: Timeout 180000ms exceeded.
Call log:
  - <launching> /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --disable-field-trial-config --disable-background-networking --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-back-forward-cache --disable-breakpad --disable-component-extensions-with-background-pages --disable-component-update --no-default-browser-check --disable-default-apps --disable-dev-shm-usage --disable-edgeupdater --disable-extensions --disable-features=AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,AvoidCorsURLLoaderRestartOnRedirect,TcpPortRandomizationWin,OptimizationHints,NetworkTimeServiceQuerying,AimEnabled,PreconnectToSearch,msForceBrowserSignIn,msEdgeUpdateLaunchServicesPreferredVersion --enable-features=CDPScreenshotNewSurface,SkipListAccountsWithoutGaiaCookies --allow-pre-commit-input --disable-hang-monitor --disable-ipc-flooding-protection --disable-popup-blocking --disable-prompt-on-repost --disable-renderer-backgrounding --disable-updater-scheduler --force-color-profile=srgb --metrics-recording-only --no-first-run --password-store=basic --use-mock-keychain --no-service-autorun --disable-search-engine-choice-screen --unsafely-disable-devtools-self-xss-warnings --enable-unsafe-swiftshader --edge-skip-compat-layer-relaunch --disable-stack-profiler --disable-infobars --disable-sync --do-not-de-elevate --headless --hide-scrollbars --mute-audio --blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4 --no-sandbox --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --enable-webgl --ignore-gpu-blocklist --disable-dev-shm-usage --mute-audio --user-data-dir=/var/folders/w4/z1mhdhvs52l9lcdhv04wtn3h0000gn/T/playwright_chromiumdev_profile-etcBHy --remote-debugging-pipe --no-startup-window
  - <launched> pid=78825

```

```
TypeError: Cannot read properties of undefined (reading 'detach')
```

# Test source

```ts
  212 |     for (const archetype of TRAFFIC_VEHICLE_ARCHETYPES) {
  213 |       expect(
  214 |         presentArchetypes.has(archetype),
  215 |         `Expected ${archetype} in active AI traffic`
  216 |       ).toBe(true);
  217 |     }
  218 |     expect(state.world.activeChunks).toBeLessThanOrEqual(9);
  219 |     assertFiniteState(state);
  220 |   });
  221 | 
  222 |   test('T3-06 (F7 × F8): Blocking AI traffic triggers braking and horn feedback while player vehicle stays controllable', async () => {
  223 |     const { vehicleId: playerVehId, state: initialState } = await hijackArchetype(
  224 |       page,
  225 |       'sedan'
  226 |     );
  227 |     const aiTarget = pickMovingAiVehicle(initialState);
  228 |     expect(aiTarget).toBeDefined();
  229 |     if (!aiTarget) {
  230 |       throw new Error('Expected at least one AI vehicle in traffic');
  231 |     }
  232 | 
  233 |     const initialHornCount = aiTarget.hornCount;
  234 |     const obstacle = await placeObstacleAheadOfVehicle(page, aiTarget.id, 10);
  235 |     expect(obstacle).not.toBeNull();
  236 | 
  237 |     let observedBrakingOrHorn = false;
  238 |     for (let i = 0; i < 18; i += 1) {
  239 |       const s = await waitFrames(page, 5);
  240 |       const snap = findVehicleSnapshot(s, aiTarget.id);
  241 |       if (snap && (snap.isBraking || snap.hornCount > initialHornCount)) {
  242 |         observedBrakingOrHorn = true;
  243 |         break;
  244 |       }
  245 |     }
  246 |     expect(observedBrakingOrHorn).toBe(true);
  247 | 
  248 |     // Player vehicle remains independently controllable while AI yields
  249 |     await holdKey(page, 'KeyW', 600);
  250 |     const postDrive = await waitFrames(page, 3);
  251 |     const playerVeh = findVehicleSnapshot(postDrive, playerVehId);
  252 |     expect(playerVeh?.isPlayerControlled).toBe(true);
  253 |     expect(postDrive.player.speedKmh).toBeGreaterThan(0.5);
  254 | 
  255 |     await clearTestObstacles(page);
  256 |     assertFiniteState(postDrive);
  257 |   });
  258 | 
  259 |   test('T3-07 (F8 × F5): Hijacked player vehicle dropped into Arabian Sea splash-resets onto road keeping player alive', async () => {
  260 |     const { vehicleId, state: beforeState } = await hijackArchetype(page, 'taxi');
  261 |     const beforeSnap = findVehicleSnapshot(beforeState, vehicleId);
  262 |     const beforeResets = beforeSnap?.splashResetCount ?? 0;
  263 | 
  264 |     const moved = await moveVehicleToSea(page, vehicleId);
  265 |     expect(moved).toBe(true);
  266 | 
  267 |     let recoveredState = await waitFrames(page, 6);
  268 |     for (let i = 0; i < 15; i += 1) {
  269 |       const snap = findVehicleSnapshot(recoveredState, vehicleId);
  270 |       if (
  271 |         snap &&
  272 |         snap.splashResetCount > beforeResets &&
  273 |         snap.position[1] >= SPLASH_RESET_THRESHOLD_Y
  274 |       ) {
  275 |         break;
  276 |       }
  277 |       recoveredState = await waitFrames(page, 4);
  278 |     }
  279 | 
  280 |     const afterSnap = findVehicleSnapshot(recoveredState, vehicleId);
  281 |     expect(afterSnap).toBeDefined();
  282 |     expect(afterSnap?.splashResetCount).toBeGreaterThan(beforeResets);
  283 |     expect(afterSnap?.position[1]).toBeGreaterThanOrEqual(-0.5);
  284 |     expect(recoveredState.player.mode).toBe('IN_VEHICLE');
  285 |     expect(recoveredState.player.health).toBeGreaterThan(0);
  286 |     assertFiniteState(recoveredState);
  287 |   });
  288 | });
  289 | 
  290 | // ============================================================================
  291 | // Group 2: On-Foot Locomotion, Curb Autostep, Hijacking & HUD Pairs
  292 | // ============================================================================
  293 | test.describe('Tier 3 — Group 2: On-Foot, Hijacking, Vehicles & Weapon/HUD Pairs', () => {
  294 |   test.describe.configure({ mode: 'serial' });
  295 | 
  296 |   let page: Page;
  297 |   let purity: PurityGuardHandle;
  298 | 
  299 |   test.beforeAll(async ({ browser }) => {
  300 |     page = await browser.newPage();
  301 |     purity = attachPurityGuards(page);
  302 |     await bootMTown(page, { minFrames: 10 });
  303 |   });
  304 | 
  305 |   test.afterEach(async () => {
  306 |     await resetSharedExplorationState(page);
  307 |     purity.assertClean();
  308 |     purity.reset();
  309 |   });
  310 | 
  311 |   test.afterAll(async () => {
> 312 |     purity.detach();
      |            ^ TypeError: Cannot read properties of undefined (reading 'detach')
  313 |     await page.close();
  314 |   });
  315 | 
  316 |   test('T3-08 (F9 × F10): Sprint and jump on foot then E-key hijack transitions cleanly to IN_VEHICLE without airborne lock', async () => {
  317 |     const start = await waitFrames(page, 3);
  318 |     expect(start.player.mode).toBe('ON_FOOT');
  319 |     expect(start.player.grounded).toBe(true);
  320 | 
  321 |     await holdKeys(page, ['ShiftLeft', 'KeyW'], 500);
  322 |     await pressKey(page, 'Space', 100);
  323 |     let landed = await waitFrames(page, 18);
  324 |     for (let i = 0; i < 10 && !landed.player.grounded; i += 1) {
  325 |       landed = await waitFrames(page, 5);
  326 |     }
  327 |     expect(landed.player.grounded).toBe(true);
  328 | 
  329 |     const { vehicleId, state: hijacked } = await hijackArchetype(page, 'taxi');
  330 |     expect(hijacked.player.mode).toBe('IN_VEHICLE');
  331 |     expect(hijacked.player.vehicleId).toBe(vehicleId);
  332 | 
  333 |     await holdKey(page, 'KeyW', 600);
  334 |     const driven = await waitFrames(page, 3);
  335 |     expect(driven.player.speedKmh).toBeGreaterThan(1);
  336 |     assertFiniteState(driven);
  337 |   });
  338 | 
  339 |   test('T3-09 (F9 × F12): On-foot sprint, jump, and promenade step movement combine cleanly with OTS aiming and weapon slots', async () => {
  340 |     const s2 = await selectWeaponSlot(page, 2);
  341 |     expect(s2.player.weaponSlot).toBe(2);
  342 | 
  343 |     const aimingState = await startAiming(page);
  344 |     expect(aimingState.player.isAiming).toBe(true);
  345 | 
  346 |     const beforePos = aimingState.player.position;
  347 |     await holdKeys(page, ['ShiftLeft', 'KeyW'], 500);
  348 |     const afterWalk = await waitFrames(page, 3);
  349 |     expect(distanceXZ(beforePos, afterWalk.player.position)).toBeGreaterThan(0.5);
  350 | 
  351 |     const s3 = await selectWeaponSlot(page, 3);
  352 |     expect(s3.player.weaponSlot).toBe(3);
  353 | 
  354 |     const unAimed = await stopAiming(page);
  355 |     expect(unAimed.player.isAiming).toBe(false);
  356 |     assertFiniteState(unAimed);
  357 |   });
  358 | 
  359 |   test('T3-10 (F10 × F7 bus): Bounds-based E hijack of BEST Double-Decker bus, driving, and safe exterior exit', async () => {
  360 |     const { vehicleId, state: inBus } = await hijackArchetype(page, 'bus');
  361 |     const busSnap = findVehicleSnapshot(inBus, vehicleId);
  362 |     expect(busSnap?.archetype).toBe('bus');
  363 |     expect(busSnap?.wheelCount).toBe(4);
  364 |     expect(busSnap?.wheelWorldPositions.length).toBe(4);
  365 | 
  366 |     await holdKey(page, 'KeyW', 900);
  367 |     const driving = await waitFrames(page, 4);
  368 |     expect(driving.player.speedKmh).toBeGreaterThan(0.5);
  369 | 
  370 |     const exited = await ensurePlayerMode(page, 'ON_FOOT');
  371 |     expect(exited.player.vehicleId).toBeNull();
  372 |     expect(exited.player.position[1]).toBeGreaterThanOrEqual(-0.5);
  373 | 
  374 |     const busAfterExit = findVehicleSnapshot(exited, vehicleId);
  375 |     if (busAfterExit) {
  376 |       expect(distanceXZ(exited.player.position, busAfterExit.position)).toBeGreaterThan(0.5);
  377 |     }
  378 |     assertFiniteState(exited);
  379 |   });
  380 | 
  381 |   test('T3-11 (F10 × F7 rickshaw): Hijacking 3-wheel Auto-Rickshaw, handbrake steering, and clean exit', async () => {
  382 |     const { vehicleId, state: inRickshaw } = await hijackArchetype(page, 'rickshaw');
  383 |     const rickshawSnap = findVehicleSnapshot(inRickshaw, vehicleId);
  384 |     expect(rickshawSnap?.archetype).toBe('rickshaw');
  385 |     expect(rickshawSnap?.wheelCount).toBe(3);
  386 |     expect(rickshawSnap?.wheelWorldPositions.length).toBe(3);
  387 | 
  388 |     await holdKey(page, 'KeyW', 700);
  389 |     await holdKeys(page, ['KeyW', 'KeyD', 'Space'], 500);
  390 |     const drifted = await waitFrames(page, 4);
  391 |     const snapAfter = findVehicleSnapshot(drifted, vehicleId);
  392 |     expect(snapAfter?.wheelWorldPositions.length).toBe(3);
  393 |     expect(distanceXZ(inRickshaw.player.position, drifted.player.position)).toBeGreaterThan(
  394 |       0.5
  395 |     );
  396 | 
  397 |     const exited = await ensurePlayerMode(page, 'ON_FOOT');
  398 |     expect(exited.player.mode).toBe('ON_FOOT');
  399 |     assertFiniteState(exited);
  400 |   });
  401 | 
  402 |   test('T3-12 (F12 × F15): Weapon slot switching 1-4 while aiming syncs HUD weapon label and Unarmed fires zero shots', async () => {
  403 |     const slots: Array<{ slot: WeaponSlot; pattern: RegExp }> = [
  404 |       { slot: 1, pattern: /unarmed|fist|none/i },
  405 |       { slot: 2, pattern: /pistol/i },
  406 |       { slot: 3, pattern: /rifle/i },
  407 |       { slot: 4, pattern: /rpg/i },
  408 |     ];
  409 | 
  410 |     const aimState = await startAiming(page);
  411 |     expect(aimState.player.isAiming).toBe(true);
  412 | 
```