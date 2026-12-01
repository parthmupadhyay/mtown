# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tier2-boundaries.spec.ts >> Tier 2 — F7: Drivable Mumbai Vehicles Boundaries >> F7.B6: exploded vehicle (hp <= 0) sets isExploded === true and cannot accelerate normally
- Location: tests/e2e/tier2-boundaries.spec.ts:814:3

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - generic:
    - button "[F3] Perf" [ref=e4] [cursor=pointer]
    - generic:
      - generic:
        - generic: DAY
        - generic: ★★★★☆
      - generic:
        - generic:
          - generic: HEALTH
          - generic: 100 / 100
    - generic: "[1] Unarmed"
```

# Test source

```ts
  739 |     const target = await teleportPlayerNearVehicle(page, 'sedan');
  740 |     expect(target).not.toBeNull();
  741 |     await waitFrames(page, 2);
  742 |     await ensurePlayerMode(page, 'IN_VEHICLE');
  743 | 
  744 |     await holdKey(page, 'KeyW', 1500);
  745 |     const state = await waitFrames(page, 3);
  746 |     expect(state.player.speedKmh).toBeGreaterThan(4);
  747 |     expect(state.player.speedKmh).toBeLessThan(300);
  748 |     assertFiniteState(state);
  749 |   });
  750 | 
  751 |   test('F7.B2: 3-wheel rickshaw stays upright above road level during full-lock left/right steering', async () => {
  752 |     const target = await teleportPlayerNearVehicle(page, 'rickshaw');
  753 |     expect(target).not.toBeNull();
  754 |     await waitFrames(page, 2);
  755 |     await ensurePlayerMode(page, 'IN_VEHICLE');
  756 | 
  757 |     await holdKeys(page, ['KeyW', 'KeyA'], 800);
  758 |     await holdKeys(page, ['KeyW', 'KeyD'], 800);
  759 |     const state = await waitFrames(page, 4);
  760 |     const snap = findVehicleSnapshot(state, target!.vehicleId);
  761 |     expect(snap).toBeDefined();
  762 |     expect(snap!.wheelCount).toBe(3);
  763 |     expect(snap!.position[1]).toBeGreaterThanOrEqual(-0.5);
  764 |     assertFiniteState(state);
  765 |   });
  766 | 
  767 |   test('F7.B3: heavy BEST Double-Decker bus accelerates and handbrakes cleanly without ground penetration', async () => {
  768 |     const target = await teleportPlayerNearVehicle(page, 'bus');
  769 |     expect(target).not.toBeNull();
  770 |     await waitFrames(page, 2);
  771 |     await ensurePlayerMode(page, 'IN_VEHICLE');
  772 | 
  773 |     await holdKey(page, 'KeyW', 900);
  774 |     const fast = await getDebugState(page);
  775 |     await holdKey(page, 'Space', 600);
  776 |     const slowed = await waitFrames(page, 3);
  777 |     const snap = findVehicleSnapshot(slowed, target!.vehicleId);
  778 | 
  779 |     expect(snap).toBeDefined();
  780 |     expect(snap!.wheelCount).toBe(4);
  781 |     expect(snap!.position[1]).toBeGreaterThanOrEqual(-0.5);
  782 |     expect(slowed.player.speedKmh).toBeLessThanOrEqual(fast.player.speedKmh + 0.5);
  783 |   });
  784 | 
  785 |   test('F7.B4: braking/reversing with KeyS from standstill remains finite and controlled', async () => {
  786 |     const target = await teleportPlayerNearVehicle(page, 'taxi');
  787 |     expect(target).not.toBeNull();
  788 |     await waitFrames(page, 2);
  789 |     await ensurePlayerMode(page, 'IN_VEHICLE');
  790 | 
  791 |     await holdKey(page, 'Space', 400);
  792 |     await holdKey(page, 'KeyS', 750);
  793 |     const state = await waitFrames(page, 3);
  794 |     expect(state.player.speedKmh).toBeGreaterThanOrEqual(0);
  795 |     expect(state.player.speedKmh).toBeLessThan(200);
  796 |     assertFiniteState(state);
  797 |   });
  798 | 
  799 |   test('F7.B5: wheel transforms remain tightly grouped within chassis bounds while steering', async () => {
  800 |     const target = await teleportPlayerNearVehicle(page, 'sedan');
  801 |     expect(target).not.toBeNull();
  802 |     await waitFrames(page, 2);
  803 |     await ensurePlayerMode(page, 'IN_VEHICLE');
  804 | 
  805 |     await holdKeys(page, ['KeyW', 'KeyD'], 600);
  806 |     const state = await waitFrames(page, 3);
  807 |     const snap = findVehicleSnapshot(state, target!.vehicleId)!;
  808 | 
  809 |     for (const wp of snap.wheelWorldPositions) {
  810 |       expect(distance3D(wp, snap.position)).toBeLessThan(6.0);
  811 |     }
  812 |   });
  813 | 
  814 |   test('F7.B6: exploded vehicle (hp <= 0) sets isExploded === true and cannot accelerate normally', async () => {
  815 |     const target = await teleportPlayerNearVehicle(page, 'taxi');
  816 |     expect(target).not.toBeNull();
  817 |     await holdKey(page, 'KeyS', 350);
  818 |     await selectWeaponSlot(page, 4);
  819 | 
  820 |     let exploded = false;
  821 |     for (let attempt = 0; attempt < 4 && !exploded; attempt += 1) {
  822 |       await page.waitForTimeout(1300);
  823 |       const s = await getDebugState(page);
  824 |       const v = findVehicleSnapshot(s, target!.vehicleId);
  825 |       if (!v || v.isExploded) {
  826 |         exploded = Boolean(v?.isExploded);
  827 |         break;
  828 |       }
  829 |       await aimCameraAt(page, [v.position[0], v.position[1] + 0.6, v.position[2]]);
  830 |       await waitFrames(page, 2);
  831 |       await clickMouseButton(page, 'left');
  832 |       await waitFrames(page, 20);
  833 |       const after = await getDebugState(page);
  834 |       const vAfter = findVehicleSnapshot(after, target!.vehicleId);
  835 |       if (vAfter && vAfter.isExploded && vAfter.hp <= 0) {
  836 |         exploded = true;
  837 |       }
  838 |     }
> 839 |     expect(exploded).toBe(true);
      |                      ^ Error: expect(received).toBe(expected) // Object.is equality
  840 | 
  841 |     await pressKey(page, 'KeyE');
  842 |     await holdKey(page, 'KeyW', 500);
  843 |     const finalState = await waitFrames(page, 3);
  844 |     const finalSnap = findVehicleSnapshot(finalState, target!.vehicleId);
  845 |     expect(finalSnap?.isExploded).toBe(true);
  846 |     expect(finalSnap?.hp ?? 0).toBeLessThanOrEqual(0);
  847 |     expect(
  848 |       finalState.player.mode === 'ON_FOOT' || finalState.player.speedKmh < 5
  849 |     ).toBe(true);
  850 |   });
  851 | });
  852 | 
  853 | // ============================================================================
  854 | // F8: Pooled AI Traffic & Sea Reset Boundaries (6 tests)
  855 | // ============================================================================
  856 | test.describe('Tier 2 — F8: Pooled AI Traffic & Sea Reset Boundaries', () => {
  857 |   test.describe.configure({ mode: 'serial' });
  858 | 
  859 |   let page: Page;
  860 |   let purity: PurityGuardHandle;
  861 | 
  862 |   test.beforeAll(async ({ browser }) => {
  863 |     page = await browser.newPage();
  864 |     purity = attachPurityGuards(page);
  865 |     await bootMTown(page);
  866 |   });
  867 | 
  868 |   test.afterEach(async () => {
  869 |     const s = await getDebugState(page);
  870 |     if (s.player.mode !== 'ON_FOOT') {
  871 |       await ensurePlayerMode(page, 'ON_FOOT');
  872 |     }
  873 |     await clearTestObstacles(page);
  874 |     purity.assertClean();
  875 |     purity.reset();
  876 |   });
  877 | 
  878 |   test.afterAll(async () => {
  879 |     purity.detach();
  880 |     if (!page.isClosed()) {
  881 |       await page.close();
  882 |     }
  883 |   });
  884 | 
  885 |   test('F8.B1: clearTestObstacles unblocks previously braked AI vehicle to resume movement', async () => {
  886 |     const s0 = await getDebugState(page);
  887 |     const candidate =
  888 |       s0.traffic.vehicles.find((v) => v.speed > 1.5 && !v.isBraking) ?? s0.traffic.vehicles[0];
  889 |     expect(candidate).toBeDefined();
  890 | 
  891 |     await placeObstacleAheadOfVehicle(page, candidate.id, 9);
  892 |     await expect
  893 |       .poll(
  894 |         async () => {
  895 |           const v = findVehicleSnapshot(await getDebugState(page), candidate.id);
  896 |           return Boolean(v && (v.isBraking || v.speed < 1.0));
  897 |         },
  898 |         { timeout: 10_000 }
  899 |       )
  900 |       .toBe(true);
  901 | 
  902 |     await clearTestObstacles(page);
  903 |     const clearedPos = findVehicleSnapshot(await getDebugState(page), candidate.id)!.position;
  904 |     await expect
  905 |       .poll(
  906 |         async () => {
  907 |           const v = findVehicleSnapshot(await getDebugState(page), candidate.id);
  908 |           return v ? distanceXZ(clearedPos, v.position) : 0;
  909 |         },
  910 |         { timeout: 10_000 }
  911 |       )
  912 |       .toBeGreaterThan(0.3);
  913 |   });
  914 | 
  915 |   test('F8.B2: close-range (6m) and medium-range (15m) obstacles brake AI traffic without tunneling', async () => {
  916 |     const s0 = await getDebugState(page);
  917 |     const vClose = s0.traffic.vehicles.find((v) => v.speed > 1.0) ?? s0.traffic.vehicles[0];
  918 |     const vMed =
  919 |       s0.traffic.vehicles.find((v) => v.id !== vClose.id && v.speed > 1.0) ??
  920 |       s0.traffic.vehicles[1];
  921 | 
  922 |     expect(await placeObstacleAheadOfVehicle(page, vClose.id, 6)).not.toBeNull();
  923 |     expect(await placeObstacleAheadOfVehicle(page, vMed.id, 15)).not.toBeNull();
  924 | 
  925 |     await expect
  926 |       .poll(
  927 |         async () => {
  928 |           const s = await getDebugState(page);
  929 |           const a = findVehicleSnapshot(s, vClose.id);
  930 |           const b = findVehicleSnapshot(s, vMed.id);
  931 |           return Boolean(
  932 |             a &&
  933 |               b &&
  934 |               (a.isBraking || a.hornCount > vClose.hornCount || a.speed < vClose.speed) &&
  935 |               (b.isBraking || b.hornCount > vMed.hornCount || b.speed < vMed.speed)
  936 |           );
  937 |         },
  938 |         { timeout: 10_000 }
  939 |       )
```