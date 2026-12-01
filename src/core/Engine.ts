import * as THREE from 'three';
import { EventBus } from './EventBus';
import { InputManager } from './InputManager';
import { PhysicsWorld } from './PhysicsWorld';
import {
  FIXED_DT,
  type EngineEventMap,
  type IEngine,
  type IEventBus,
  type IInputManager,
  type IPhysicsWorld,
  type LightingTelemetry,
  type RenderStats,
  type SharedWorldMaterials,
  type TimeOfDay,
  type Updatable,
} from './types';

export interface EngineOptions {
  canvas?: HTMLCanvasElement;
  container?: HTMLElement | null;
  eventBus?: IEventBus;
  input?: IInputManager;
  physics?: IPhysicsWorld;
}

interface TimeKeyframe {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
  skyColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  streetlightEmissive: number;
  windowEmissive: number;
  floodlightEmissive: number;
  headlightEmissive: number;
  headlightBeamOpacity: number;
  exposure: number;
}

const SHADOW_FRUSTUM_HALF_SIZE = 75;
const SHADOW_MAP_RESOLUTION = 1024;
const SHADOW_TEXEL_SIZE = (SHADOW_FRUSTUM_HALF_SIZE * 2) / SHADOW_MAP_RESOLUTION;
const SUN_DISTANCE = 150;
const MAX_SUBSTEPS_PER_FRAME = 6;
const DEFAULT_CYCLE_SPEED = 1 / 240; // ~4 minute full Day -> Sunset -> Night -> Day cycle

const DAY_KEYFRAME: TimeKeyframe = {
  sunDir: new THREE.Vector3(0.45, 0.82, 0.35).normalize(),
  sunColor: new THREE.Color(0xfff5e4),
  sunIntensity: 2.2,
  hemiSkyColor: new THREE.Color(0x87ceeb),
  hemiGroundColor: new THREE.Color(0x475569),
  hemiIntensity: 0.85,
  skyColor: new THREE.Color(0x87ceeb),
  fogColor: new THREE.Color(0xa8d0e6),
  fogDensity: 0.00055,
  streetlightEmissive: 0.05,
  windowEmissive: 0.0,
  floodlightEmissive: 0.1,
  headlightEmissive: 0.05,
  headlightBeamOpacity: 0.0,
  exposure: 1.0,
};

const SUNSET_KEYFRAME: TimeKeyframe = {
  sunDir: new THREE.Vector3(-0.88, 0.22, -0.42).normalize(),
  sunColor: new THREE.Color(0xff8c42),
  sunIntensity: 1.65,
  hemiSkyColor: new THREE.Color(0xfb923c),
  hemiGroundColor: new THREE.Color(0x3b2d4a),
  hemiIntensity: 0.6,
  skyColor: new THREE.Color(0xd96b43),
  fogColor: new THREE.Color(0xc96b4b),
  fogDensity: 0.00095,
  streetlightEmissive: 1.6,
  windowEmissive: 0.65,
  floodlightEmissive: 1.2,
  headlightEmissive: 1.2,
  headlightBeamOpacity: 0.14,
  exposure: 1.05,
};

const NIGHT_KEYFRAME: TimeKeyframe = {
  sunDir: new THREE.Vector3(-0.35, 0.72, 0.55).normalize(),
  sunColor: new THREE.Color(0x5c7cfa),
  sunIntensity: 0.45,
  hemiSkyColor: new THREE.Color(0x1e293b),
  hemiGroundColor: new THREE.Color(0x0f172a),
  hemiIntensity: 0.4,
  skyColor: new THREE.Color(0x090f24),
  fogColor: new THREE.Color(0x0b1229),
  fogDensity: 0.00125,
  streetlightEmissive: 3.8,
  windowEmissive: 1.5,
  floodlightEmissive: 3.0,
  headlightEmissive: 2.5,
  headlightBeamOpacity: 0.3,
  exposure: 1.1,
};

export class Engine implements IEngine {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly eventBus: IEventBus;
  readonly input: IInputManager;
  readonly physics: IPhysicsWorld;
  readonly materials: SharedWorldMaterials;

  private readonly canvas: HTMLCanvasElement;
  private readonly inputControl: InputManager | null;
  private readonly systems: Updatable[] = [];

  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly skyColor: THREE.Color;
  private readonly fog: THREE.FogExp2;

  private readonly sunDir = new THREE.Vector3();
  private readonly shadowFocus = new THREE.Vector3(52.13, 0, -249.21);
  private hasExplicitShadowFocus = false;

  private cycleProgress = 0;
  private cycleSpeed = DEFAULT_CYCLE_SPEED;
  private timeCyclePaused = false;
  private targetProgress: number | null = null;
  private currentMode: TimeOfDay = 'DAY';

  private readonly lightingTelemetry: LightingTelemetry = {
    streetlightEmissive: DAY_KEYFRAME.streetlightEmissive,
    windowEmissive: DAY_KEYFRAME.windowEmissive,
    floodlightEmissive: DAY_KEYFRAME.floodlightEmissive,
    headlightEmissive: DAY_KEYFRAME.headlightEmissive,
  };

  private readonly renderStats: RenderStats = {
    fps: 0,
    drawCalls: 0,
    triangles: 0,
    frameCount: 0,
  };

  private readonly timeEventPayload: EngineEventMap['TIME_OF_DAY_CHANGED'] = {
    mode: 'DAY',
    progress: 0,
    isNight: false,
  };

  private rafId: number | null = null;
  private running = false;
  private disposed = false;
  private lastTimestampMs = 0;
  private accumulator = 0;
  private fpsAccumTime = 0;
  private fpsAccumFrames = 0;

  constructor(options: EngineOptions = {}) {
    this.canvas = this.resolveCanvas(options.canvas, options.container);
    this.eventBus = options.eventBus ?? new EventBus();
    this.input = options.input ?? new InputManager(this.canvas);
    this.inputControl = this.input instanceof InputManager ? this.input : null;
    this.physics = options.physics ?? new PhysicsWorld();

    this.scene = new THREE.Scene();
    this.skyColor = new THREE.Color(DAY_KEYFRAME.skyColor);
    this.scene.background = this.skyColor;
    this.fog = new THREE.FogExp2(DAY_KEYFRAME.fogColor.getHex(), DAY_KEYFRAME.fogDensity);
    this.scene.fog = this.fog;

    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;
    this.camera = new THREE.PerspectiveCamera(60, width / Math.max(1, height), 0.3, 1200);
    this.camera.position.set(52.13, 6, -235);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = DAY_KEYFRAME.exposure;
    this.renderer.shadowMap.enabled = true;
    // Three.js r187 removed PCFSoftShadowMap; use PCFShadowMap directly.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.canvas.dataset.webglReady = 'true';

    this.sunLight = new THREE.DirectionalLight(
      DAY_KEYFRAME.sunColor.getHex(),
      DAY_KEYFRAME.sunIntensity
    );
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(SHADOW_MAP_RESOLUTION, SHADOW_MAP_RESOLUTION);
    const shadowCam = this.sunLight.shadow.camera;
    shadowCam.left = -SHADOW_FRUSTUM_HALF_SIZE;
    shadowCam.right = SHADOW_FRUSTUM_HALF_SIZE;
    shadowCam.top = SHADOW_FRUSTUM_HALF_SIZE;
    shadowCam.bottom = -SHADOW_FRUSTUM_HALF_SIZE;
    shadowCam.near = 1;
    shadowCam.far = 320;
    shadowCam.updateProjectionMatrix();
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.sunLight.shadow.radius = 2;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(
      DAY_KEYFRAME.hemiSkyColor.getHex(),
      DAY_KEYFRAME.hemiGroundColor.getHex(),
      DAY_KEYFRAME.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.materials = this.createSharedWorldMaterials();
    this.applyLightingForProgress(0);
    this.applyShadowFocus(this.shadowFocus.x, this.shadowFocus.y, this.shadowFocus.z);

    window.addEventListener('resize', this.onResize);
  }

  async init(): Promise<void> {
    await this.physics.init();
  }

  registerSystem(system: Updatable): void {
    if (!this.systems.includes(system)) {
      this.systems.push(system);
    }
  }

  setShadowFocus(x: number, y: number, z: number): void {
    this.shadowFocus.set(x, y, z);
    this.hasExplicitShadowFocus = true;
    this.applyShadowFocus(x, y, z);
  }

  setTimeCyclePaused(paused: boolean): void {
    this.timeCyclePaused = paused;
  }

  setTimeCycleSpeed(cyclesPerSecond: number): void {
    this.cycleSpeed = Math.max(0, cyclesPerSecond);
  }

  setTimeOfDay(mode: TimeOfDay, immediate = true): void {
    const target = mode === 'DAY' ? 0 : mode === 'SUNSET' ? 1 / 3 : 2 / 3;
    if (immediate) {
      this.targetProgress = null;
      this.cycleProgress = target;
      this.currentMode = mode;
      this.applyLightingForProgress(this.cycleProgress);
      this.emitTimeOfDayChanged();
    } else {
      this.targetProgress = target;
    }
  }

  cycleTimeOfDay(): TimeOfDay {
    const next: TimeOfDay =
      this.currentMode === 'DAY'
        ? 'SUNSET'
        : this.currentMode === 'SUNSET'
          ? 'NIGHT'
          : 'DAY';
    this.setTimeOfDay(next, true);
    return next;
  }

  getTimeOfDay(): TimeOfDay {
    return this.currentMode;
  }

  getTimeProgress(): number {
    return this.cycleProgress;
  }

  getLightingTelemetry(): LightingTelemetry {
    return this.lightingTelemetry;
  }

  getRenderStats(): RenderStats {
    return this.renderStats;
  }

  start(): void {
    if (this.running || this.disposed) {
      return;
    }
    this.running = true;
    this.lastTimestampMs = performance.now();
    this.accumulator = 0;
    this.rafId = window.requestAnimationFrame(this.onAnimationFrame);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.running = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.onResize);

    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].dispose?.();
    }
    this.systems.length = 0;

    this.materials.roadAsphalt.dispose();
    this.materials.sidewalkConcrete.dispose();
    this.materials.artDecoFacade.dispose();
    this.materials.buildingWindows.dispose();
    this.materials.parkGround.dispose();
    this.materials.streetLightBulb.dispose();
    this.materials.stadiumFloodlight.dispose();
    this.materials.vehicleHeadlight.dispose();
    this.materials.vehicleHeadlightBeam.dispose();

    this.input.dispose();
    this.physics.dispose();
    this.renderer.dispose();
  }

  private readonly onAnimationFrame = (nowMs: number): void => {
    if (!this.running || this.disposed) {
      return;
    }

    const rawDt = (nowMs - this.lastTimestampMs) * 0.001;
    this.lastTimestampMs = nowMs;
    const frameDt = rawDt > 0 ? Math.min(rawDt, 0.1) : FIXED_DT;

    this.accumulator += frameDt;

    if (this.inputControl) {
      this.inputControl.setPhase('fixed');
    }

    let substeps = 0;
    while (this.accumulator >= FIXED_DT && substeps < MAX_SUBSTEPS_PER_FRAME) {
      for (let i = 0; i < this.systems.length; i++) {
        this.systems[i].fixedUpdate?.(FIXED_DT);
      }
      this.physics.step(FIXED_DT);
      if (this.inputControl) {
        this.inputControl.endFixedStep();
      }
      this.accumulator -= FIXED_DT;
      substeps++;
    }

    if (substeps === MAX_SUBSTEPS_PER_FRAME && this.accumulator >= FIXED_DT) {
      this.accumulator = 0;
    }

    if (this.inputControl) {
      this.inputControl.setPhase('render');
    }

    const alpha = this.accumulator / FIXED_DT;

    const keyTPresses = this.inputControl
      ? this.inputControl.getKeyPressCount('KeyT')
      : this.input.wasKeyPressed('KeyT')
        ? 1
        : 0;
    if (keyTPresses > 0) {
      for (let i = 0; i < keyTPresses; i++) {
        this.cycleTimeOfDay();
      }
    } else {
      this.advanceTimeOfDay(frameDt);
    }

    this.hasExplicitShadowFocus = false;
    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].update?.(frameDt, alpha);
    }

    if (!this.hasExplicitShadowFocus) {
      this.applyShadowFocus(
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z
      );
    }

    this.renderer.render(this.scene, this.camera);

    this.renderStats.drawCalls = this.renderer.info.render.calls;
    this.renderStats.triangles = this.renderer.info.render.triangles;
    this.renderStats.frameCount++;

    this.fpsAccumTime += frameDt;
    this.fpsAccumFrames++;
    if (this.renderStats.frameCount === 1) {
      this.renderStats.fps = Math.round(1 / Math.max(frameDt, 1e-4));
    } else if (this.fpsAccumTime >= 0.25) {
      this.renderStats.fps = Math.round(this.fpsAccumFrames / this.fpsAccumTime);
      this.fpsAccumTime = 0;
      this.fpsAccumFrames = 0;
    }

    this.input.endFrame();

    this.rafId = window.requestAnimationFrame(this.onAnimationFrame);
  };

  private readonly onResize = (): void => {
    const width = window.innerWidth || 1280;
    const height = Math.max(1, window.innerHeight || 720);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private advanceTimeOfDay(dt: number): void {
    if (this.targetProgress !== null) {
      let diff = this.targetProgress - this.cycleProgress;
      if (diff < 0) {
        diff += 1;
      }
      const step = dt * 0.4;
      if (diff <= step || diff > 0.999) {
        this.cycleProgress = this.targetProgress;
        this.targetProgress = null;
      } else {
        this.cycleProgress = (this.cycleProgress + step) % 1;
      }
    } else if (!this.timeCyclePaused && this.cycleSpeed > 0) {
      this.cycleProgress = (this.cycleProgress + this.cycleSpeed * dt) % 1;
    } else {
      return;
    }

    this.applyLightingForProgress(this.cycleProgress);

    const nextMode = this.getModeForProgress(this.cycleProgress);
    if (nextMode !== this.currentMode) {
      this.currentMode = nextMode;
      this.emitTimeOfDayChanged();
    }
  }

  private getModeForProgress(progress: number): TimeOfDay {
    if (progress >= 2 / 3 - 1e-6) {
      return 'NIGHT';
    }
    if (progress >= 1 / 3 - 1e-6) {
      return 'SUNSET';
    }
    return 'DAY';
  }

  private applyLightingForProgress(rawProgress: number): void {
    const p = ((rawProgress % 1) + 1) % 1;
    let from: TimeKeyframe;
    let to: TimeKeyframe;
    let t: number;

    if (p < 1 / 3) {
      from = DAY_KEYFRAME;
      to = SUNSET_KEYFRAME;
      t = p * 3;
    } else if (p < 2 / 3) {
      from = SUNSET_KEYFRAME;
      to = NIGHT_KEYFRAME;
      t = (p - 1 / 3) * 3;
    } else {
      from = NIGHT_KEYFRAME;
      to = DAY_KEYFRAME;
      t = (p - 2 / 3) * 3;
    }

    this.sunDir.lerpVectors(from.sunDir, to.sunDir, t).normalize();
    this.sunLight.color.lerpColors(from.sunColor, to.sunColor, t);
    this.sunLight.intensity = THREE.MathUtils.lerp(from.sunIntensity, to.sunIntensity, t);

    this.hemiLight.color.lerpColors(from.hemiSkyColor, to.hemiSkyColor, t);
    this.hemiLight.groundColor.lerpColors(from.hemiGroundColor, to.hemiGroundColor, t);
    this.hemiLight.intensity = THREE.MathUtils.lerp(from.hemiIntensity, to.hemiIntensity, t);

    this.skyColor.lerpColors(from.skyColor, to.skyColor, t);
    this.fog.color.lerpColors(from.fogColor, to.fogColor, t);
    this.fog.density = THREE.MathUtils.lerp(from.fogDensity, to.fogDensity, t);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(from.exposure, to.exposure, t);

    const streetlight = THREE.MathUtils.lerp(
      from.streetlightEmissive,
      to.streetlightEmissive,
      t
    );
    const windowVal = THREE.MathUtils.lerp(from.windowEmissive, to.windowEmissive, t);
    const floodlight = THREE.MathUtils.lerp(
      from.floodlightEmissive,
      to.floodlightEmissive,
      t
    );
    const headlight = THREE.MathUtils.lerp(
      from.headlightEmissive,
      to.headlightEmissive,
      t
    );
    const beamOpacity = THREE.MathUtils.lerp(
      from.headlightBeamOpacity,
      to.headlightBeamOpacity,
      t
    );

    this.materials.streetLightBulb.emissiveIntensity = streetlight;
    this.materials.buildingWindows.emissiveIntensity = windowVal;
    this.materials.stadiumFloodlight.emissiveIntensity = floodlight;
    this.materials.vehicleHeadlight.emissiveIntensity = headlight;
    this.materials.vehicleHeadlightBeam.opacity = beamOpacity;

    this.lightingTelemetry.streetlightEmissive = streetlight;
    this.lightingTelemetry.windowEmissive = windowVal;
    this.lightingTelemetry.floodlightEmissive = floodlight;
    this.lightingTelemetry.headlightEmissive = headlight;

    // Refresh sun position immediately when lighting updates (e.g. instant KeyT toggle).
    this.applyShadowFocus(this.shadowFocus.x, this.shadowFocus.y, this.shadowFocus.z);
  }

  private applyShadowFocus(x: number, y: number, z: number): void {
    const sx = Math.round(x / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const sy = Math.round(y / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const sz = Math.round(z / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;

    this.sunLight.target.position.set(sx, sy, sz);
    this.sunLight.position.set(
      sx + this.sunDir.x * SUN_DISTANCE,
      sy + this.sunDir.y * SUN_DISTANCE,
      sz + this.sunDir.z * SUN_DISTANCE
    );
    this.sunLight.target.updateMatrixWorld();
  }

  private emitTimeOfDayChanged(): void {
    this.timeEventPayload.mode = this.currentMode;
    this.timeEventPayload.progress = this.cycleProgress;
    this.timeEventPayload.isNight = this.currentMode === 'NIGHT';
    this.eventBus.emit('TIME_OF_DAY_CHANGED', this.timeEventPayload);
  }

  private createSharedWorldMaterials(): SharedWorldMaterials {
    return {
      roadAsphalt: new THREE.MeshStandardMaterial({
        color: 0x2b2d33,
        roughness: 0.9,
        metalness: 0.05,
      }),
      sidewalkConcrete: new THREE.MeshStandardMaterial({
        color: 0xb8b5ad,
        roughness: 0.88,
        metalness: 0.02,
      }),
      artDecoFacade: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.05,
      }),
      buildingWindows: new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0xffd28a,
        emissiveIntensity: 0.0,
        roughness: 0.25,
        metalness: 0.5,
      }),
      parkGround: new THREE.MeshStandardMaterial({
        color: 0x4b7f47,
        roughness: 0.95,
        metalness: 0.0,
      }),
      streetLightBulb: new THREE.MeshStandardMaterial({
        color: 0xffb347,
        emissive: 0xff8c1a,
        emissiveIntensity: 0.05,
        roughness: 0.2,
        metalness: 0.1,
      }),
      stadiumFloodlight: new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        emissive: 0xf8fafc,
        emissiveIntensity: 0.1,
        roughness: 0.2,
        metalness: 0.1,
      }),
      vehicleHeadlight: new THREE.MeshStandardMaterial({
        color: 0xfff8dc,
        emissive: 0xfff3b0,
        emissiveIntensity: 0.05,
        roughness: 0.2,
        metalness: 0.1,
      }),
      vehicleHeadlightBeam: new THREE.MeshBasicMaterial({
        color: 0xfff3b0,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    };
  }

  private resolveCanvas(
    explicitCanvas?: HTMLCanvasElement,
    container?: HTMLElement | null
  ): HTMLCanvasElement {
    if (explicitCanvas) {
      return explicitCanvas;
    }

    const existing = document.getElementById('mtown-canvas');
    if (existing instanceof HTMLCanvasElement) {
      return existing;
    }

    const host = container ?? document.getElementById('app') ?? document.body;
    const hostCanvas = host.querySelector('canvas');
    if (hostCanvas instanceof HTMLCanvasElement) {
      if (!hostCanvas.id) {
        hostCanvas.id = 'mtown-canvas';
      }
      return hostCanvas;
    }

    const created = document.createElement('canvas');
    created.id = 'mtown-canvas';
    created.style.display = 'block';
    created.style.width = '100%';
    created.style.height = '100%';
    host.appendChild(created);
    return created;
  }
}
