import { expect, test } from '@playwright/test';
import {
  bootMTown,
  ensurePlayerMode,
  findVehicleSnapshot,
  getDebugState,
  holdKey,
  holdKeys,
  teleportPlayerNearVehicle,
  waitFrames,
} from './helpers/mtown-harness';

// Direction regression: W must move the vehicle nose-first (signed speed > 0, local -Z),
// S must move it backwards (signed speed < 0).
for (const arch of ['sedan', 'taxi', 'rickshaw', 'bus'] as const) {
  test(`DIR: ${arch} W drives forward, S reverses`, async ({ page }) => {
    test.setTimeout(90_000);
    await bootMTown(page, { minFrames: 10 });
    await teleportPlayerNearVehicle(page, arch);
    await waitFrames(page, 2);
    const entered = await ensurePlayerMode(page, 'IN_VEHICLE');
    const id = entered.player.vehicleId!;
    await holdKey(page, 'Space', 900);

    await holdKey(page, 'KeyW', 1200);
    const fwd = findVehicleSnapshot(await waitFrames(page, 2), id)!;
    console.log(arch, 'after W speed', fwd.speed);
    expect(fwd.speed).toBeGreaterThan(1);

    await holdKey(page, 'Space', 1500);
    await holdKeys(page, ['KeyS'], 2500);
    const rev = findVehicleSnapshot(await getDebugState(page), id)!;
    console.log(arch, 'after S speed', rev.speed);
    expect(rev.speed).toBeLessThan(-0.3);
  });
}
