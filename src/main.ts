import {
  CHUNK_SIZE,
  EARTH_RADIUS_M,
  LAT0,
  LON0,
  type MTownDebugAPI,
  type MTownDebugState,
} from './core/types';
import { GameApp } from './game/GameApp';

function createInitialDebugState(): MTownDebugState {
  return {
    ready: false,
    frameCount: 0,
    fps: 0,
    drawCalls: 0,
    triangles: 0,
    timeOfDay: 'DAY',
    lighting: {
      streetlightEmissive: 0,
      windowEmissive: 0,
      floodlightEmissive: 0,
      headlightEmissive: 0,
    },
    world: {
      activeChunks: 0,
      hasOcean: false,
      hasSeawall: false,
      buildingMeshes: 0,
      streetlightInstances: 0,
      roadNodeCount: 0,
      roadEdgeCount: 0,
    },
    assets: {
      loadedGlb: [],
      proceduralFallbacks: [],
    },
    player: {
      mode: 'ON_FOOT',
      position: [0, 0, 0],
      velocity: [0, 0, 0],
      grounded: false,
      health: 100,
      weaponSlot: 1,
      isAiming: false,
      vehicleId: null,
      speedKmh: 0,
    },
    traffic: {
      activeCount: 0,
      vehicles: [],
    },
    crowds: {
      activeCount: 0,
      strollingCount: 0,
      fleeingCount: 0,
      ragdollCount: 0,
    },
    combat: {
      shotsFired: 0,
      rocketsFired: 0,
      explosionsCount: 0,
    },
    police: {
      wantedStars: 0,
      heat: 0,
      activeUnits: 0,
      roadblockCount: 0,
      units: [],
    },
  };
}

const scaffoldDebugApi: MTownDebugAPI = {
  getState: createInitialDebugState,
  teleportPlayerNearVehicle: () => null,
  placeObstacleAheadOfVehicle: () => null,
  clearTestObstacles: () => {},
  moveVehicleToSea: () => false,
  placeNeighborBehindVehicle: () => null,
  aimCameraAt: () => {},
  getNearestTrafficVehicleId: () => null,
  getNearestPedestrianPos: () => null,
};

window.__MTOWN_DEBUG__ = scaffoldDebugApi;

const appRoot = document.getElementById('app');
if (appRoot) {
  const canvas = document.createElement('canvas');
  canvas.id = 'mtown-canvas';
  canvas.width = window.innerWidth || 1280;
  canvas.height = window.innerHeight || 720;
  appRoot.appendChild(canvas);

  const gl = canvas.getContext('webgl2');
  if (gl) {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.043, 0.063, 0.125, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  canvas.dataset.webglReady = gl ? 'true' : 'false';

  const app = new GameApp(canvas);
  void app.init().catch((err: unknown) => {
    console.error('Failed to initialize mtown GameApp:', err);
  });
}

export const SCAFFOLD_PROJECTION = {
  lat0: LAT0,
  lon0: LON0,
  earthRadiusM: EARTH_RADIUS_M,
  chunkSize: CHUNK_SIZE,
} as const;
