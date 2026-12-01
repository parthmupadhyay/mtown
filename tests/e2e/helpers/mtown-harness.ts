import { expect } from '@playwright/test';
import type { ConsoleMessage, Page, Request, Response } from '@playwright/test';
import type {
  MTownDebugAPI,
  MTownDebugState,
  PlayerMode,
  TimeOfDay,
  Vec3Tuple,
  VehicleArchetype,
  VehicleStateSnapshot,
  WeaponSlot,
} from '../../../src/core/types';

export const DEFAULT_ALLOWED_ORIGIN = 'http://127.0.0.1:4173';

export const WEAPON_SLOT_KEYS: Record<WeaponSlot, string> = {
  1: 'Digit1',
  2: 'Digit2',
  3: 'Digit3',
  4: 'Digit4',
};

export const ALL_VEHICLE_ARCHETYPES: readonly VehicleArchetype[] = [
  'taxi',
  'bus',
  'rickshaw',
  'sedan',
  'police',
];

export const TRAFFIC_VEHICLE_ARCHETYPES: readonly VehicleArchetype[] = [
  'taxi',
  'bus',
  'rickshaw',
  'sedan',
];

export interface PurityViolations {
  consoleErrors: string[];
  pageErrors: string[];
  failedResponses: string[];
  externalRequests: string[];
}

export interface PurityGuardOptions {
  allowedOrigin?: string;
}

export interface PurityGuardHandle {
  getViolations: () => PurityViolations;
  assertClean: () => void;
  reset: () => void;
  detach: () => void;
}

export interface BootMTownOptions {
  path?: string;
  minFrames?: number;
  timeoutMs?: number;
}

export interface WebGLCanvasInfo {
  hasCanvas: boolean;
  webglReady: boolean;
  hasWebGL2: boolean;
  renderer: string | null;
}

export interface HudSnapshot {
  rootExists: boolean;
  pointerEvents: string | null;
  text: string;
  childCount: number;
}

export function attachPurityGuards(
  page: Page,
  options?: PurityGuardOptions
): PurityGuardHandle {
  const allowedOrigin = options?.allowedOrigin ?? DEFAULT_ALLOWED_ORIGIN;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedResponses: string[] = [];
  const externalRequests: string[] = [];

  const onConsole = (msg: ConsoleMessage): void => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  };

  const onPageError = (err: Error): void => {
    pageErrors.push(err.message);
  };

  const onResponse = (res: Response): void => {
    if (res.status() >= 400) {
      failedResponses.push(`${res.status()} ${res.url()}`);
    }
  };

  const onRequest = (req: Request): void => {
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) {
      return;
    }
    try {
      const origin = new URL(url).origin;
      if (origin !== allowedOrigin) {
        externalRequests.push(url);
      }
    } catch {
      externalRequests.push(url);
    }
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('response', onResponse);
  page.on('request', onRequest);

  const getViolations = (): PurityViolations => ({
    consoleErrors: [...consoleErrors],
    pageErrors: [...pageErrors],
    failedResponses: [...failedResponses],
    externalRequests: [...externalRequests],
  });

  const assertClean = (): void => {
    expect(consoleErrors, 'Expected zero console.error messages').toEqual([]);
    expect(pageErrors, 'Expected zero uncaught pageerror exceptions').toEqual([]);
    expect(failedResponses, 'Expected zero HTTP >= 400 responses').toEqual([]);
    expect(externalRequests, 'Expected zero external network requests').toEqual([]);
  };

  const reset = (): void => {
    consoleErrors.length = 0;
    pageErrors.length = 0;
    failedResponses.length = 0;
    externalRequests.length = 0;
  };

  const detach = (): void => {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    page.off('response', onResponse);
    page.off('request', onRequest);
  };

  return {
    getViolations,
    assertClean,
    reset,
    detach,
  };
}

export async function focusGameCanvas(page: Page): Promise<void> {
  await page.evaluate(() => {
    const canvas = document.querySelector('#app canvas') as HTMLElement | null;
    if (canvas) {
      if (!canvas.hasAttribute('tabindex')) {
        canvas.setAttribute('tabindex', '0');
      }
      canvas.focus();
    }
    window.focus();
  });
}

export async function bootMTown(
  page: Page,
  options?: BootMTownOptions
): Promise<MTownDebugState> {
  const targetPath = options?.path ?? '/';
  const minFrames = options?.minFrames ?? 5;
  const timeoutMs = options?.timeoutMs ?? 30_000;

  await page.goto(targetPath);

  await page.waitForFunction(
    (requiredFrames: number) => {
      const api = window.__MTOWN_DEBUG__;
      if (!api) {
        return false;
      }
      const state = api.getState();
      return state.ready === true && state.frameCount >= requiredFrames;
    },
    minFrames,
    { timeout: timeoutMs }
  );

  await focusGameCanvas(page);
  return getDebugState(page);
}

export async function getDebugState(page: Page): Promise<MTownDebugState> {
  return page.evaluate(() => {
    const api: MTownDebugAPI | undefined = window.__MTOWN_DEBUG__;
    if (!api) {
      throw new Error('window.__MTOWN_DEBUG__ is not mounted');
    }
    return api.getState();
  });
}

export async function waitFrames(
  page: Page,
  frames = 5,
  timeoutMs = 15_000
): Promise<MTownDebugState> {
  const safeFrames = Math.max(1, Math.floor(frames));
  const initialState = await getDebugState(page);
  const targetFrame = initialState.frameCount + safeFrames;

  await page.waitForFunction(
    (goalFrame: number) => {
      const api = window.__MTOWN_DEBUG__;
      if (!api) {
        return false;
      }
      return api.getState().frameCount >= goalFrame;
    },
    targetFrame,
    { timeout: timeoutMs }
  );

  return getDebugState(page);
}

export async function holdKey(
  page: Page,
  code: string,
  durationMs: number
): Promise<void> {
  await focusGameCanvas(page);
  await page.keyboard.down(code);
  try {
    if (durationMs > 0) {
      await page.waitForTimeout(durationMs);
    }
  } finally {
    await page.keyboard.up(code);
  }
}

export async function holdKeys(
  page: Page,
  codes: readonly string[],
  durationMs: number
): Promise<void> {
  await focusGameCanvas(page);
  const pressed: string[] = [];
  try {
    for (const code of codes) {
      await page.keyboard.down(code);
      pressed.push(code);
    }
    if (durationMs > 0) {
      await page.waitForTimeout(durationMs);
    }
  } finally {
    for (let i = pressed.length - 1; i >= 0; i -= 1) {
      await page.keyboard.up(pressed[i]);
    }
  }
}

export async function pressKey(
  page: Page,
  code: string,
  holdMs = 80
): Promise<void> {
  await holdKey(page, code, holdMs);
}

export async function holdMouseButton(
  page: Page,
  button: 'left' | 'right' | 'middle',
  durationMs: number
): Promise<void> {
  await focusGameCanvas(page);
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await page.mouse.down({ button });
  try {
    if (durationMs > 0) {
      await page.waitForTimeout(durationMs);
    }
  } finally {
    await page.mouse.up({ button });
  }
}

export async function clickMouseButton(
  page: Page,
  button: 'left' | 'right' | 'middle' = 'left',
  holdMs = 80
): Promise<void> {
  await holdMouseButton(page, button, holdMs);
}

export async function teleportPlayerNearVehicle(
  page: Page,
  archetype?: VehicleArchetype
): Promise<{ vehicleId: string; distance: number } | null> {
  return page.evaluate((targetArchetype?: VehicleArchetype) => {
    const api = window.__MTOWN_DEBUG__;
    if (!api) {
      throw new Error('window.__MTOWN_DEBUG__ is not mounted');
    }
    return api.teleportPlayerNearVehicle(targetArchetype);
  }, archetype);
}

export async function placeObstacleAheadOfVehicle(
  page: Page,
  vehicleId: string,
  distanceMeters?: number
): Promise<{ obstacleId: string } | null> {
  return page.evaluate(
    (params: { vehicleId: string; distanceMeters?: number }) => {
      const api = window.__MTOWN_DEBUG__;
      if (!api) {
        throw new Error('window.__MTOWN_DEBUG__ is not mounted');
      }
      return api.placeObstacleAheadOfVehicle(
        params.vehicleId,
        params.distanceMeters
      );
    },
    { vehicleId, distanceMeters }
  );
}

export async function clearTestObstacles(page: Page): Promise<void> {
  await page.evaluate(() => {
    const api = window.__MTOWN_DEBUG__;
    if (!api) {
      throw new Error('window.__MTOWN_DEBUG__ is not mounted');
    }
    api.clearTestObstacles();
  });
}

export async function moveVehicleToSea(
  page: Page,
  vehicleId: string
): Promise<boolean> {
  return page.evaluate((id: string) => {
    const api = window.__MTOWN_DEBUG__;
    if (!api) {
      throw new Error('window.__MTOWN_DEBUG__ is not mounted');
    }
    return api.moveVehicleToSea(id);
  }, vehicleId);
}

export async function aimCameraAt(
  page: Page,
  target: Vec3Tuple
): Promise<void> {
  await page.evaluate((pos: Vec3Tuple) => {
    const api = window.__MTOWN_DEBUG__;
    if (!api) {
      throw new Error('window.__MTOWN_DEBUG__ is not mounted');
    }
    api.aimCameraAt(pos);
  }, target);
}

export async function getNearestTrafficVehicleId(
  page: Page
): Promise<string | null> {
  return page.evaluate(() => {
    const api = window.__MTOWN_DEBUG__;
    if (!api) {
      throw new Error('window.__MTOWN_DEBUG__ is not mounted');
    }
    return api.getNearestTrafficVehicleId();
  });
}

export async function getNearestPedestrianPos(
  page: Page
): Promise<Vec3Tuple | null> {
  return page.evaluate(() => {
    const api = window.__MTOWN_DEBUG__;
    if (!api) {
      throw new Error('window.__MTOWN_DEBUG__ is not mounted');
    }
    return api.getNearestPedestrianPos();
  });
}

export async function cycleTimeOfDayTo(
  page: Page,
  target: TimeOfDay
): Promise<MTownDebugState> {
  let state = await getDebugState(page);
  for (let i = 0; i < 3 && state.timeOfDay !== target; i += 1) {
    await pressKey(page, 'KeyT');
    state = await waitFrames(page, 2);
  }
  expect(
    state.timeOfDay,
    `Expected timeOfDay to reach ${target} after KeyT cycles`
  ).toBe(target);
  return state;
}

export async function selectWeaponSlot(
  page: Page,
  slot: WeaponSlot
): Promise<MTownDebugState> {
  await pressKey(page, WEAPON_SLOT_KEYS[slot]);
  const state = await waitFrames(page, 2);
  expect(
    state.player.weaponSlot,
    `Expected player.weaponSlot to equal ${slot}`
  ).toBe(slot);
  return state;
}

export async function ensurePlayerMode(
  page: Page,
  targetMode: PlayerMode
): Promise<MTownDebugState> {
  let state = await getDebugState(page);
  if (state.player.mode !== targetMode) {
    await pressKey(page, 'KeyE');
    state = await waitFrames(page, 4);
  }
  expect(
    state.player.mode,
    `Expected player.mode to reach ${targetMode}`
  ).toBe(targetMode);
  return state;
}

export function findVehicleSnapshot(
  state: MTownDebugState,
  vehicleId: string
): VehicleStateSnapshot | undefined {
  return state.traffic.vehicles.find((v) => v.id === vehicleId);
}

export async function getCanvasWebGLInfo(page: Page): Promise<WebGLCanvasInfo> {
  return page.evaluate(() => {
    const canvas = document.querySelector('#app canvas') as HTMLCanvasElement | null;
    if (!canvas) {
      return {
        hasCanvas: false,
        webglReady: false,
        hasWebGL2: false,
        renderer: null,
      };
    }
    const webglReady = canvas.dataset.webglReady === 'true';
    const gl = canvas.getContext('webgl2');
    const rawRenderer = gl ? gl.getParameter(gl.RENDERER) : null;
    return {
      hasCanvas: true,
      webglReady,
      hasWebGL2: Boolean(gl),
      renderer: typeof rawRenderer === 'string' ? rawRenderer : null,
    };
  });
}

export async function getHudSnapshot(page: Page): Promise<HudSnapshot> {
  return page.evaluate(() => {
    const root = document.getElementById('hud-root');
    if (!root) {
      return {
        rootExists: false,
        pointerEvents: null,
        text: '',
        childCount: 0,
      };
    }
    const style = window.getComputedStyle(root);
    return {
      rootExists: true,
      pointerEvents: style.pointerEvents || null,
      text: (root.textContent ?? '').trim(),
      childCount: root.childElementCount,
    };
  });
}

export function distance3D(a: Vec3Tuple, b: Vec3Tuple): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.hypot(dx, dy, dz);
}

export function distanceXZ(a: Vec3Tuple, b: Vec3Tuple): number {
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
}

export function assertFiniteState(state: MTownDebugState): void {
  const scalars: Array<[string, number]> = [
    ['frameCount', state.frameCount],
    ['fps', state.fps],
    ['drawCalls', state.drawCalls],
    ['triangles', state.triangles],
    ['lighting.streetlightEmissive', state.lighting.streetlightEmissive],
    ['lighting.windowEmissive', state.lighting.windowEmissive],
    ['lighting.floodlightEmissive', state.lighting.floodlightEmissive],
    ['lighting.headlightEmissive', state.lighting.headlightEmissive],
    ['world.activeChunks', state.world.activeChunks],
    ['world.buildingMeshes', state.world.buildingMeshes],
    ['world.streetlightInstances', state.world.streetlightInstances],
    ['world.roadNodeCount', state.world.roadNodeCount],
    ['world.roadEdgeCount', state.world.roadEdgeCount],
    ['player.health', state.player.health],
    ['player.speedKmh', state.player.speedKmh],
    ['traffic.activeCount', state.traffic.activeCount],
    ['crowds.activeCount', state.crowds.activeCount],
    ['crowds.strollingCount', state.crowds.strollingCount],
    ['crowds.fleeingCount', state.crowds.fleeingCount],
    ['crowds.ragdollCount', state.crowds.ragdollCount],
    ['combat.shotsFired', state.combat.shotsFired],
    ['combat.rocketsFired', state.combat.rocketsFired],
    ['combat.explosionsCount', state.combat.explosionsCount],
    ['police.wantedStars', state.police.wantedStars],
    ['police.heat', state.police.heat],
    ['police.activeUnits', state.police.activeUnits],
    ['police.roadblockCount', state.police.roadblockCount],
  ];

  for (const [label, value] of scalars) {
    expect(Number.isFinite(value), `Expected finite ${label}, got ${value}`).toBe(true);
  }

  for (let i = 0; i < 3; i += 1) {
    expect(
      Number.isFinite(state.player.position[i]),
      `Expected finite player.position[${i}]`
    ).toBe(true);
    expect(
      Number.isFinite(state.player.velocity[i]),
      `Expected finite player.velocity[${i}]`
    ).toBe(true);
  }

  for (const vehicle of state.traffic.vehicles) {
    expect(Number.isFinite(vehicle.speed), `Finite speed for ${vehicle.id}`).toBe(true);
    expect(Number.isFinite(vehicle.hp), `Finite hp for ${vehicle.id}`).toBe(true);
    for (let i = 0; i < 3; i += 1) {
      expect(
        Number.isFinite(vehicle.position[i]),
        `Finite position[${i}] for ${vehicle.id}`
      ).toBe(true);
    }
    for (let w = 0; w < vehicle.wheelWorldPositions.length; w += 1) {
      const wheelPos = vehicle.wheelWorldPositions[w];
      for (let i = 0; i < 3; i += 1) {
        expect(
          Number.isFinite(wheelPos[i]),
          `Finite wheelWorldPositions[${w}][${i}] for ${vehicle.id}`
        ).toBe(true);
      }
    }
  }

  for (const unit of state.police.units) {
    expect(Number.isFinite(unit.speed), `Finite speed for police ${unit.id}`).toBe(true);
    expect(
      Number.isFinite(unit.distanceToPlayer),
      `Finite distanceToPlayer for police ${unit.id}`
    ).toBe(true);
    for (let i = 0; i < 3; i += 1) {
      expect(
        Number.isFinite(unit.position[i]),
        `Finite position[${i}] for police ${unit.id}`
      ).toBe(true);
    }
  }
}
