# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tier2-boundaries.spec.ts >> Tier 2 — F15: Gameplay HUD & Perf Overlay Boundaries >> F15.B1: #hud-root enforces pointer-events: none so mouse inputs reach WebGL canvas
- Location: tests/e2e/tier2-boundaries.spec.ts:1714:3

# Error details

```
TimeoutError: browserType.launch: Timeout 180000ms exceeded.
Call log:
  - <launching> /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --disable-field-trial-config --disable-background-networking --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-back-forward-cache --disable-breakpad --disable-component-extensions-with-background-pages --disable-component-update --no-default-browser-check --disable-default-apps --disable-dev-shm-usage --disable-edgeupdater --disable-extensions --disable-features=AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,AvoidCorsURLLoaderRestartOnRedirect,TcpPortRandomizationWin,OptimizationHints,NetworkTimeServiceQuerying,AimEnabled,PreconnectToSearch,msForceBrowserSignIn,msEdgeUpdateLaunchServicesPreferredVersion --enable-features=CDPScreenshotNewSurface,SkipListAccountsWithoutGaiaCookies --allow-pre-commit-input --disable-hang-monitor --disable-ipc-flooding-protection --disable-popup-blocking --disable-prompt-on-repost --disable-renderer-backgrounding --disable-updater-scheduler --force-color-profile=srgb --metrics-recording-only --no-first-run --password-store=basic --use-mock-keychain --no-service-autorun --disable-search-engine-choice-screen --unsafely-disable-devtools-self-xss-warnings --enable-unsafe-swiftshader --edge-skip-compat-layer-relaunch --disable-stack-profiler --disable-infobars --disable-sync --do-not-de-elevate --headless --hide-scrollbars --mute-audio --blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4 --no-sandbox --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --enable-webgl --ignore-gpu-blocklist --disable-dev-shm-usage --mute-audio --user-data-dir=/var/folders/w4/z1mhdhvs52l9lcdhv04wtn3h0000gn/T/playwright_chromiumdev_profile-m9nx8W --remote-debugging-pipe --no-startup-window
  - <launched> pid=78749

```

```
TypeError: Cannot read properties of undefined (reading 'detach')
```

# Test source

```ts
  1608 |   test('F14.B2: police.units.length === police.activeUnits invariant holds before and during pursuit', async () => {
  1609 |     const before = await getDebugState(page);
  1610 |     expect(before.police.units.length).toBe(before.police.activeUnits);
  1611 | 
  1612 |     const target = await teleportPlayerNearVehicle(page, 'taxi');
  1613 |     expect(target).not.toBeNull();
  1614 |     await holdKey(page, 'KeyS', 350);
  1615 |     await selectWeaponSlot(page, 4);
  1616 |     const snap = findVehicleSnapshot(await getDebugState(page), target!.vehicleId)!;
  1617 |     await aimCameraAt(page, [snap.position[0], snap.position[1] + 0.6, snap.position[2]]);
  1618 |     await waitFrames(page, 2);
  1619 |     await clickMouseButton(page, 'left');
  1620 | 
  1621 |     await expect
  1622 |       .poll(async () => (await getDebugState(page)).police.activeUnits, {
  1623 |         timeout: 12_000,
  1624 |       })
  1625 |       .toBeGreaterThanOrEqual(1);
  1626 | 
  1627 |     const during = await getDebugState(page);
  1628 |     expect(during.police.units.length).toBe(during.police.activeUnits);
  1629 |   });
  1630 | 
  1631 |   test('F14.B3: wantedStars is strictly clamped to [0, 5] under repeated violent rampage', async () => {
  1632 |     for (let i = 0; i < 4; i += 1) {
  1633 |       await page.waitForTimeout(1300);
  1634 |       const target = await teleportPlayerNearVehicle(page);
  1635 |       if (target) {
  1636 |         await holdKey(page, 'KeyS', 300);
  1637 |         await selectWeaponSlot(page, 4);
  1638 |         const snap = findVehicleSnapshot(await getDebugState(page), target.vehicleId);
  1639 |         if (snap) {
  1640 |           await aimCameraAt(page, [snap.position[0], snap.position[1] + 0.6, snap.position[2]]);
  1641 |           await waitFrames(page, 2);
  1642 |           await clickMouseButton(page, 'left');
  1643 |           await waitFrames(page, 12);
  1644 |         }
  1645 |       }
  1646 |     }
  1647 | 
  1648 |     const state = await getDebugState(page);
  1649 |     expect(state.police.wantedStars).toBeGreaterThanOrEqual(1);
  1650 |     expect(state.police.wantedStars).toBeLessThanOrEqual(5);
  1651 |     expect(state.police.heat).toBeGreaterThanOrEqual(0);
  1652 |   });
  1653 | 
  1654 |   test('F14.B4: pursuing Police Jeep units stay above sea level with non-negative distanceToPlayer', async () => {
  1655 |     const state = await waitFrames(page, 5);
  1656 |     expect(state.police.activeUnits).toBeGreaterThanOrEqual(1);
  1657 |     for (const unit of state.police.units) {
  1658 |       expect(unit.position[1]).toBeGreaterThanOrEqual(-1.5);
  1659 |       expect(unit.distanceToPlayer).toBeGreaterThanOrEqual(0);
  1660 |     }
  1661 |     assertFiniteState(state);
  1662 |   });
  1663 | 
  1664 |   test('F14.B5: player can interact with or hijack a spawned Police Jeep cleanly', async () => {
  1665 |     const policeTarget = await teleportPlayerNearVehicle(page, 'police');
  1666 |     if (policeTarget) {
  1667 |       await waitFrames(page, 2);
  1668 |       const entered = await ensurePlayerMode(page, 'IN_VEHICLE');
  1669 |       expect(entered.player.vehicleId).toBe(policeTarget.vehicleId);
  1670 |     } else {
  1671 |       const state = await getDebugState(page);
  1672 |       expect(state.police.activeUnits).toBeGreaterThanOrEqual(1);
  1673 |       assertFiniteState(state);
  1674 |     }
  1675 |   });
  1676 | });
  1677 | 
  1678 | // ============================================================================
  1679 | // F15: Gameplay HUD & Perf Overlay Boundaries (5 tests)
  1680 | // ============================================================================
  1681 | test.describe('Tier 2 — F15: Gameplay HUD & Perf Overlay Boundaries', () => {
  1682 |   test.describe.configure({ mode: 'serial' });
  1683 | 
  1684 |   let page: Page;
  1685 |   let purity: PurityGuardHandle;
  1686 | 
  1687 |   test.beforeAll(async ({ browser }) => {
  1688 |     page = await browser.newPage();
  1689 |     purity = attachPurityGuards(page);
  1690 |     await bootMTown(page);
  1691 |   });
  1692 | 
  1693 |   test.afterEach(async () => {
  1694 |     const s = await getDebugState(page);
  1695 |     if (s.player.mode !== 'ON_FOOT') {
  1696 |       await ensurePlayerMode(page, 'ON_FOOT');
  1697 |     }
  1698 |     if (s.timeOfDay !== 'DAY') {
  1699 |       await cycleTimeOfDayTo(page, 'DAY');
  1700 |     }
  1701 |     await selectWeaponSlot(page, 1);
  1702 |     await clearTestObstacles(page);
  1703 |     purity.assertClean();
  1704 |     purity.reset();
  1705 |   });
  1706 | 
  1707 |   test.afterAll(async () => {
> 1708 |     purity.detach();
       |            ^ TypeError: Cannot read properties of undefined (reading 'detach')
  1709 |     if (!page.isClosed()) {
  1710 |       await page.close();
  1711 |     }
  1712 |   });
  1713 | 
  1714 |   test('F15.B1: #hud-root enforces pointer-events: none so mouse inputs reach WebGL canvas', async () => {
  1715 |     const hud = await getHudSnapshot(page);
  1716 |     expect(hud.rootExists).toBe(true);
  1717 |     expect(hud.pointerEvents).toBe('none');
  1718 |   });
  1719 | 
  1720 |   test('F15.B2: rapid weapon & time-of-day toggles keep HUD text synced with debug state', async () => {
  1721 |     const keys = ['Digit2', 'KeyT', 'Digit3', 'KeyT', 'Digit4', 'Digit1'];
  1722 |     for (const code of keys) {
  1723 |       await pressKey(page, code, 25);
  1724 |     }
  1725 |     const state = await waitFrames(page, 5);
  1726 |     const hud = await getHudSnapshot(page);
  1727 | 
  1728 |     expect(hud.text.toUpperCase()).toContain(state.timeOfDay);
  1729 |     if (state.player.weaponSlot === 1) {
  1730 |       expect(hud.text).toMatch(/unarmed|1/i);
  1731 |     }
  1732 |   });
  1733 | 
  1734 |   test('F15.B3: exiting a moving vehicle updates HUD cleanly back from driving speed', async () => {
  1735 |     const target = await teleportPlayerNearVehicle(page, 'sedan');
  1736 |     expect(target).not.toBeNull();
  1737 |     await waitFrames(page, 2);
  1738 |     await ensurePlayerMode(page, 'IN_VEHICLE');
  1739 | 
  1740 |     await holdKey(page, 'KeyW', 750);
  1741 |     const driving = await waitFrames(page, 2);
  1742 |     expect(driving.player.speedKmh).toBeGreaterThan(2);
  1743 | 
  1744 |     await ensurePlayerMode(page, 'ON_FOOT');
  1745 |     const onFoot = await waitFrames(page, 5);
  1746 |     const hud = await getHudSnapshot(page);
  1747 |     expect(onFoot.player.mode).toBe('ON_FOOT');
  1748 |     expect(hud.text.length).toBeGreaterThan(0);
  1749 |   });
  1750 | 
  1751 |   test('F15.B4: HUD health indicator updates accurately when player takes close-range RPG blast damage', async () => {
  1752 |     const before = await getDebugState(page);
  1753 |     await selectWeaponSlot(page, 4);
  1754 |     await aimCameraAt(page, [
  1755 |       before.player.position[0],
  1756 |       Math.max(0, before.player.position[1] - 0.3),
  1757 |       before.player.position[2] - 2.0,
  1758 |     ]);
  1759 |     await waitFrames(page, 2);
  1760 |     await clickMouseButton(page, 'left');
  1761 | 
  1762 |     await expect
  1763 |       .poll(
  1764 |         async () => (await getDebugState(page)).combat.explosionsCount,
  1765 |         { timeout: 10_000 }
  1766 |       )
  1767 |       .toBeGreaterThan(before.combat.explosionsCount);
  1768 | 
  1769 |     const after = await waitFrames(page, 5);
  1770 |     const hud = await getHudSnapshot(page);
  1771 |     expect(hud.text).toContain(String(Math.round(after.player.health)));
  1772 |   });
  1773 | 
  1774 |   test('F15.B5: repeated perf overlay toggles (20x) produce zero DOM leaks or console errors', async () => {
  1775 |     const initialHud = await getHudSnapshot(page);
  1776 |     const toggleKey = 'F3';
  1777 |     for (let i = 0; i < 20; i += 1) {
  1778 |       await pressKey(page, toggleKey, 20);
  1779 |     }
  1780 |     await waitFrames(page, 4);
  1781 |     const finalHud = await getHudSnapshot(page);
  1782 |     expect(finalHud.childCount).toBeGreaterThan(0);
  1783 |     expect(Math.abs(finalHud.childCount - initialHud.childCount)).toBeLessThanOrEqual(2);
  1784 |   });
  1785 | });
  1786 | 
  1787 | // ============================================================================
  1788 | // F16: Performance & Runtime Purity Boundaries (6 tests)
  1789 | // ============================================================================
  1790 | test.describe('Tier 2 — F16: Performance & Runtime Purity Boundaries', () => {
  1791 |   test.describe.configure({ mode: 'serial' });
  1792 | 
  1793 |   let page: Page;
  1794 |   let purity: PurityGuardHandle;
  1795 | 
  1796 |   test.beforeAll(async ({ browser }) => {
  1797 |     page = await browser.newPage();
  1798 |     purity = attachPurityGuards(page);
  1799 |     await bootMTown(page);
  1800 |   });
  1801 | 
  1802 |   test.afterEach(async () => {
  1803 |     const s = await getDebugState(page);
  1804 |     if (s.player.mode !== 'ON_FOOT') {
  1805 |       await ensurePlayerMode(page, 'ON_FOOT');
  1806 |     }
  1807 |     if (s.timeOfDay !== 'DAY') {
  1808 |       await cycleTimeOfDayTo(page, 'DAY');
```