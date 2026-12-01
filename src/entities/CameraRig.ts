import * as THREE from 'three';
import {
  CollisionGroup,
  makeCollisionGroups,
  type ICameraRig,
  type IEngine,
  type IPlayerController,
  type Vec3Tuple,
} from '../core/types';

const LOOK_SENSITIVITY = 0.0024;
const MIN_PITCH = -0.85;
const MAX_PITCH = 1.05;
const AIM_MIN_PITCH = -1.35;
const AIM_MAX_PITCH = 1.48;
const DEFAULT_PITCH = -0.18;
const VEHICLE_CHASE_PITCH = -0.22;

const DEFAULT_FOOT_DISTANCE = 4.8;
const MIN_FOOT_DISTANCE = 3.2;
const MAX_FOOT_DISTANCE = 7.5;
const AIM_OTS_RIGHT_OFFSET = 1.0;
/** On-foot shoulder offset so the character doesn't sit under the crosshair when hip-firing. */
const FOOT_RIGHT_OFFSET = 0.55;
const AIM_DISTANCE = 2.35;

const BASE_FOV = 60;
const AIM_FOV = 46;
const MAX_VEHICLE_FOV_BOOST = 10;

const MANUAL_ORBIT_HOLD_SEC = 1.2;
const TRAUMA_DECAY_PER_SEC = 1.6;
const OCCLUSION_OFFSET_M = 0.3;
const MIN_CAMERA_DISTANCE = 0.6;
const AIM_LOCK_WINDOW_SEC = 0.6;

const OCCLUSION_GROUPS = makeCollisionGroups(
  0xffff,
  CollisionGroup.WORLD_BUILDING |
    CollisionGroup.WORLD_SEAWALL |
    CollisionGroup.WORLD_GROUND
);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = normalizeAngle(b - a);
  return normalizeAngle(a + diff * t);
}

export class CameraRig implements ICameraRig {
  private readonly engine: IEngine;
  private player: IPlayerController | null = null;

  private yaw: number;
  private pitch = DEFAULT_PITCH;
  private footDistance = DEFAULT_FOOT_DISTANCE;
  private currentDistance = DEFAULT_FOOT_DISTANCE;
  private trauma = 0;
  private manualOrbitTimer = 0;
  private elapsedSec = 0;
  private hasPivotInitialized = false;
  private disposed = false;
  private aimLockTimer = 0;
  private wasAiming = false;

  // Pre-allocated scratch objects (zero heap allocation in update/aimCameraAt)
  private readonly aimLockTarget = new THREE.Vector3();
  private readonly smoothedPivot = new THREE.Vector3();
  private readonly scratchTargetPivot = new THREE.Vector3();
  private readonly scratchPivotShoulder = new THREE.Vector3();
  private readonly scratchPlayerPos = new THREE.Vector3();
  private readonly scratchVehiclePos = new THREE.Vector3();
  private readonly scratchVehicleQuat = new THREE.Quaternion();
  private readonly scratchVehicleFwd = new THREE.Vector3();
  private readonly scratchVelocity = new THREE.Vector3();
  private readonly scratchForward = new THREE.Vector3();
  private readonly scratchNegForward = new THREE.Vector3();
  private readonly scratchRightXZ = new THREE.Vector3();
  private readonly scratchCamPos = new THREE.Vector3();
  private readonly scratchLookTarget = new THREE.Vector3();
  private readonly scratchLookDelta = new THREE.Vector2();
  private readonly scratchShakeEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly scratchShakeQuat = new THREE.Quaternion();
  private readonly scratchUp = new THREE.Vector3(0, 1, 0);
  private framingDist = DEFAULT_FOOT_DISTANCE;
  private framingRightOffset = 0;
  private framingFov = BASE_FOV;

  constructor(engine: IEngine, initialYaw = 0.2842) {
    this.engine = engine;
    this.yaw = normalizeAngle(initialYaw);
  }

  setPlayerController(player: IPlayerController): void {
    this.player = player;
    this.player.getPosition(this.scratchPlayerPos);
    this.smoothedPivot.set(
      this.scratchPlayerPos.x,
      this.scratchPlayerPos.y + 1.45,
      this.scratchPlayerPos.z
    );
    this.hasPivotInitialized = true;
    this.snapCameraImmediate();
  }

  getYaw(): number {
    return this.yaw;
  }

  getPitch(): number {
    return this.pitch;
  }

  addTrauma(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      return;
    }
    this.trauma = Math.min(1, this.trauma + amount);
  }

  getAimRay(outOrigin: THREE.Vector3, outDir: THREE.Vector3): void {
    outOrigin.copy(this.engine.camera.position);
    this.engine.camera.getWorldDirection(outDir);
  }

  aimCameraAt(target: Vec3Tuple): void {
    if (this.disposed) {
      return;
    }

    this.computeTargetFraming();
    this.smoothedPivot.copy(this.scratchTargetPivot);
    this.hasPivotInitialized = true;

    const camera = this.engine.camera;
    if (Math.abs(camera.fov - this.framingFov) > 1e-3) {
      camera.fov = this.framingFov;
      camera.updateProjectionMatrix();
    }

    const actualDist = this.convergeAnglesToTarget(
      target[0],
      target[1],
      target[2],
      this.framingDist
    );

    this.currentDistance = actualDist;
    this.trauma = 0;
    this.manualOrbitTimer = MANUAL_ORBIT_HOLD_SEC;
    this.aimLockTarget.set(target[0], target[1], target[2]);
    this.aimLockTimer = AIM_LOCK_WINDOW_SEC;
    this.wasAiming = Boolean(
      this.player && this.player.mode === 'ON_FOOT' && this.player.isAiming
    );

    camera.position.copy(this.scratchCamPos);
    this.scratchLookTarget.copy(this.scratchCamPos).add(this.scratchForward);
    camera.up.copy(this.scratchUp);
    camera.lookAt(this.scratchLookTarget);
    camera.updateMatrixWorld(true);
  }

  update(dt: number, _alpha: number): void {
    if (this.disposed) {
      return;
    }

    const safeDt = dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    this.elapsedSec += safeDt;

    this.engine.input.consumeLookDelta(this.scratchLookDelta);
    const lookDx = this.scratchLookDelta.x;
    const lookDy = this.scratchLookDelta.y;
    if (lookDx !== 0 || lookDy !== 0) {
      this.yaw = normalizeAngle(this.yaw - lookDx * LOOK_SENSITIVITY);
      this.pitch = clamp(
        this.pitch - lookDy * LOOK_SENSITIVITY,
        MIN_PITCH,
        MAX_PITCH
      );
      this.manualOrbitTimer = MANUAL_ORBIT_HOLD_SEC;
      this.aimLockTimer = 0;
    } else {
      if (this.manualOrbitTimer > 0) {
        this.manualOrbitTimer = Math.max(0, this.manualOrbitTimer - safeDt);
      }
      if (this.aimLockTimer > 0) {
        this.aimLockTimer = Math.max(0, this.aimLockTimer - safeDt);
      }
    }

    const isInVehicle = this.player?.mode === 'IN_VEHICLE';
    if (isInVehicle) {
      this.aimLockTimer = 0;
    }
    const isNowAiming = Boolean(
      this.player && this.player.mode === 'ON_FOOT' && this.player.isAiming
    );
    if (this.wasAiming && !isNowAiming) {
      this.aimLockTimer = 0;
    }

    if (
      this.player &&
      this.player.mode === 'ON_FOOT' &&
      !this.player.isAiming
    ) {
      const scroll = this.engine.input.getScrollDelta();
      if (scroll !== 0) {
        this.footDistance = clamp(
          this.footDistance + scroll * 0.004,
          MIN_FOOT_DISTANCE,
          MAX_FOOT_DISTANCE
        );
      }
    }

    this.computeTargetFraming();

    // Velocity-aligned chase yaw in IN_VEHICLE mode
    if (
      this.player &&
      this.player.mode === 'IN_VEHICLE' &&
      this.manualOrbitTimer <= 0
    ) {
      const vehicle = this.player.getCurrentVehicle();
      if (vehicle) {
        vehicle.getQuaternion(this.scratchVehicleQuat);
        this.scratchVehicleFwd
          .set(0, 0, -1)
          .applyQuaternion(this.scratchVehicleQuat);
        const speedMs = vehicle.getSpeedMs();
        let alignX = this.scratchVehicleFwd.x;
        let alignZ = this.scratchVehicleFwd.z;

        if (speedMs > 1.5) {
          this.player.getVelocity(this.scratchVelocity);
          const vHoriz = Math.hypot(
            this.scratchVelocity.x,
            this.scratchVelocity.z
          );
          if (vHoriz > 1.5) {
            const dot =
              this.scratchVelocity.x * alignX + this.scratchVelocity.z * alignZ;
            if (dot > 0) {
              alignX = this.scratchVelocity.x;
              alignZ = this.scratchVelocity.z;
            }
          }
        }

        if (alignX * alignX + alignZ * alignZ > 1e-4) {
          const desiredYaw = Math.atan2(-alignX, -alignZ);
          const alignAlpha = 1 - Math.exp(-3.8 * safeDt);
          this.yaw = lerpAngle(this.yaw, desiredYaw, alignAlpha);
          this.pitch = THREE.MathUtils.lerp(
            this.pitch,
            VEHICLE_CHASE_PITCH,
            1 - Math.exp(-3.0 * safeDt)
          );
        }
      }
    }

    // Pivot smoothing (snap on large teleports)
    if (
      !this.hasPivotInitialized ||
      this.smoothedPivot.distanceToSquared(this.scratchTargetPivot) > 25
    ) {
      this.smoothedPivot.copy(this.scratchTargetPivot);
      this.hasPivotInitialized = true;
    } else {
      const pivotAlpha = 1 - Math.exp(-18 * safeDt);
      this.smoothedPivot.lerp(this.scratchTargetPivot, pivotAlpha);
    }

    // Smooth camera FOV
    const camera = this.engine.camera;
    const prevFov = camera.fov;
    const nextFov = THREE.MathUtils.lerp(
      prevFov,
      this.framingFov,
      1 - Math.exp(-12 * safeDt)
    );
    if (Math.abs(nextFov - prevFov) > 1e-3) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }

    this.computeForwardAndRight(this.yaw, this.pitch);
    this.scratchPivotShoulder
      .copy(this.smoothedPivot)
      .addScaledVector(this.scratchRightXZ, this.framingRightOffset);

    // World occlusion raycast
    this.scratchNegForward.copy(this.scratchForward).negate();
    const hit = this.engine.physics.castRay(
      this.scratchPivotShoulder,
      this.scratchNegForward,
      this.framingDist,
      OCCLUSION_GROUPS,
      undefined,
      true
    );
    const targetDist = hit
      ? Math.max(MIN_CAMERA_DISTANCE, hit.timeOfImpact - OCCLUSION_OFFSET_M)
      : this.framingDist;

    const distRate = targetDist < this.currentDistance ? 28 : 9;
    this.currentDistance = THREE.MathUtils.lerp(
      this.currentDistance,
      targetDist,
      1 - Math.exp(-distRate * safeDt)
    );

    if (isNowAiming && this.aimLockTimer > 0) {
      // Re-converge (yaw, pitch) onto aimLockTarget as OTS +0.65m offset & distance transition
      this.convergeAnglesToTarget(
        this.aimLockTarget.x,
        this.aimLockTarget.y,
        this.aimLockTarget.z,
        this.currentDistance
      );
    } else {
      this.scratchCamPos
        .copy(this.scratchPivotShoulder)
        .addScaledVector(this.scratchForward, -this.currentDistance);
    }
    this.wasAiming = isNowAiming;

    // Trauma decay & multi-sine shake
    this.trauma = Math.max(0, this.trauma - TRAUMA_DECAY_PER_SEC * safeDt);
    const shake = this.trauma * this.trauma;

    camera.position.copy(this.scratchCamPos);
    if (shake > 1e-5) {
      const t = this.elapsedSec;
      const offX =
        (Math.sin(t * 37.3) * 0.6 + Math.cos(t * 61.7) * 0.4) * 0.28 * shake;
      const offY =
        (Math.cos(t * 43.1) * 0.6 + Math.sin(t * 53.9) * 0.4) * 0.24 * shake;
      camera.position.addScaledVector(this.scratchRightXZ, offX);
      camera.position.y += offY;
    }

    this.scratchLookTarget.copy(camera.position).add(this.scratchForward);
    camera.up.copy(this.scratchUp);
    camera.lookAt(this.scratchLookTarget);

    if (shake > 1e-5) {
      const t = this.elapsedSec;
      const pitchJitter = Math.sin(t * 47.0) * 0.02 * shake;
      const yawJitter = Math.cos(t * 39.0) * 0.016 * shake;
      const rollJitter = Math.sin(t * 59.0) * 0.024 * shake;
      this.scratchShakeEuler.set(pitchJitter, yawJitter, rollJitter, 'YXZ');
      this.scratchShakeQuat.setFromEuler(this.scratchShakeEuler);
      camera.quaternion.multiply(this.scratchShakeQuat);
    }

    camera.updateMatrixWorld(true);
  }

  private convergeAnglesToTarget(
    targetX: number,
    targetY: number,
    targetZ: number,
    maxDist: number
  ): number {
    let dx = targetX - this.smoothedPivot.x;
    let dy = targetY - this.smoothedPivot.y;
    let dz = targetZ - this.smoothedPivot.z;
    let solvedYaw = Math.atan2(-dx, -dz);
    let solvedPitch = clamp(
      Math.atan2(dy, Math.max(1e-4, Math.hypot(dx, dz))),
      AIM_MIN_PITCH,
      AIM_MAX_PITCH
    );
    let actualDist = maxDist;

    for (let pass = 0; pass < 3; pass++) {
      this.computeForwardAndRight(solvedYaw, solvedPitch);
      this.scratchPivotShoulder
        .copy(this.smoothedPivot)
        .addScaledVector(this.scratchRightXZ, this.framingRightOffset);

      this.scratchNegForward.copy(this.scratchForward).negate();
      const hit = this.engine.physics.castRay(
        this.scratchPivotShoulder,
        this.scratchNegForward,
        maxDist,
        OCCLUSION_GROUPS,
        undefined,
        true
      );
      actualDist = hit
        ? Math.max(MIN_CAMERA_DISTANCE, hit.timeOfImpact - OCCLUSION_OFFSET_M)
        : maxDist;

      this.scratchCamPos
        .copy(this.scratchPivotShoulder)
        .addScaledVector(this.scratchForward, -actualDist);

      dx = targetX - this.scratchCamPos.x;
      dy = targetY - this.scratchCamPos.y;
      dz = targetZ - this.scratchCamPos.z;
      solvedYaw = Math.atan2(-dx, -dz);
      solvedPitch = clamp(
        Math.atan2(dy, Math.max(1e-4, Math.hypot(dx, dz))),
        AIM_MIN_PITCH,
        AIM_MAX_PITCH
      );
    }

    this.computeForwardAndRight(solvedYaw, solvedPitch);
    this.scratchPivotShoulder
      .copy(this.smoothedPivot)
      .addScaledVector(this.scratchRightXZ, this.framingRightOffset);
    this.scratchNegForward.copy(this.scratchForward).negate();
    const finalHit = this.engine.physics.castRay(
      this.scratchPivotShoulder,
      this.scratchNegForward,
      maxDist,
      OCCLUSION_GROUPS,
      undefined,
      true
    );
    actualDist = finalHit
      ? Math.max(MIN_CAMERA_DISTANCE, finalHit.timeOfImpact - OCCLUSION_OFFSET_M)
      : maxDist;
    this.scratchCamPos
      .copy(this.scratchPivotShoulder)
      .addScaledVector(this.scratchForward, -actualDist);

    this.yaw = normalizeAngle(solvedYaw);
    this.pitch = solvedPitch;
    return actualDist;
  }

  dispose(): void {
    this.disposed = true;
    this.player = null;
  }

  private computeTargetFraming(): void {
    if (!this.player) {
      this.scratchTargetPivot.copy(this.smoothedPivot);
      this.framingDist = this.footDistance;
      this.framingRightOffset = 0;
      this.framingFov = BASE_FOV;
      return;
    }

    if (this.player.mode === 'IN_VEHICLE') {
      const vehicle = this.player.getCurrentVehicle();
      if (vehicle) {
        vehicle.getPosition(this.scratchVehiclePos);
        const halfExt = vehicle.getHalfExtents();
        const length = halfExt[2] * 2;
        const height = halfExt[1] * 2;
        this.framingDist = Math.max(5.5, length * 1.45 + 1.8);
        this.framingRightOffset = 0;
        const pivotY = this.scratchVehiclePos.y + Math.max(1.25, height * 0.72);
        this.scratchTargetPivot.set(
          this.scratchVehiclePos.x,
          pivotY,
          this.scratchVehiclePos.z
        );
        const speedRatio = clamp(vehicle.getSpeedKmh() / 140, 0, 1);
        this.framingFov = BASE_FOV + speedRatio * MAX_VEHICLE_FOV_BOOST;
        return;
      }
    }

    this.player.getPosition(this.scratchPlayerPos);
    if (this.player.isAiming) {
      this.scratchTargetPivot.set(
        this.scratchPlayerPos.x,
        this.scratchPlayerPos.y + 1.52,
        this.scratchPlayerPos.z
      );
      this.framingDist = AIM_DISTANCE;
      this.framingRightOffset = AIM_OTS_RIGHT_OFFSET;
      this.framingFov = AIM_FOV;
      return;
    }

    this.scratchTargetPivot.set(
      this.scratchPlayerPos.x,
      this.scratchPlayerPos.y + 1.45,
      this.scratchPlayerPos.z
    );
    this.framingDist = this.footDistance;
    this.framingRightOffset = FOOT_RIGHT_OFFSET;
    this.framingFov = BASE_FOV;
  }

  private computeForwardAndRight(yaw: number, pitch: number): void {
    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    const sinYaw = Math.sin(yaw);
    const cosYaw = Math.cos(yaw);

    this.scratchForward.set(
      -sinYaw * cosPitch,
      sinPitch,
      -cosYaw * cosPitch
    );
    this.scratchRightXZ.set(cosYaw, 0, -sinYaw);
  }

  private snapCameraImmediate(): void {
    this.computeTargetFraming();
    this.smoothedPivot.copy(this.scratchTargetPivot);
    this.currentDistance = this.framingDist;
    this.computeForwardAndRight(this.yaw, this.pitch);
    this.scratchPivotShoulder
      .copy(this.smoothedPivot)
      .addScaledVector(this.scratchRightXZ, this.framingRightOffset);
    this.scratchCamPos
      .copy(this.scratchPivotShoulder)
      .addScaledVector(this.scratchForward, -this.currentDistance);

    const camera = this.engine.camera;
    camera.fov = this.framingFov;
    camera.updateProjectionMatrix();
    camera.position.copy(this.scratchCamPos);
    this.scratchLookTarget.copy(this.scratchCamPos).add(this.scratchForward);
    camera.up.copy(this.scratchUp);
    camera.lookAt(this.scratchLookTarget);
    camera.updateMatrixWorld(true);
  }
}
