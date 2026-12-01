import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  CollisionGroup,
  makeCollisionGroups,
  WHEEL_RAYCAST_FILTER,
  type IAssetLoader,
  type IEngine,
  type IVehicleController,
  type LoadedVehicleAsset,
  type RoadNode,
  type TimeOfDay,
  type Vec3Tuple,
  type VehicleArchetype,
  type VehicleDefinition,
  type VehicleStateSnapshot,
  type VehicleTintConfig,
} from '../core/types';
import {
  getVehicleSpec,
  type VehicleHandlingTuning,
} from './VehicleDefinitions';

const UP_Y = new THREE.Vector3(0, 1, 0);
const RIGHT_X = new THREE.Vector3(1, 0, 0);
const IDENTITY_RAPIER_QUAT: RAPIER.Rotation = { x: 0, y: 0, z: 0, w: 1 };
const ZERO_RAPIER_VEC: RAPIER.Vector = { x: 0, y: 0, z: 0 };

const VEHICLE_CHASSIS_COLLISION_GROUPS = makeCollisionGroups(
  CollisionGroup.VEHICLE_CHASSIS,
  CollisionGroup.WORLD_GROUND |
    CollisionGroup.WORLD_BUILDING |
    CollisionGroup.WORLD_SEAWALL |
    CollisionGroup.VEHICLE_CHASSIS |
    CollisionGroup.PLAYER_BODY |
    CollisionGroup.PROJECTILE
);

const WHEEL_RAYCAST_FILTER_GROUPS = makeCollisionGroups(
  0xffff,
  WHEEL_RAYCAST_FILTER
);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export interface VehicleSpawnOptions {
  id: string;
  archetype: VehicleArchetype;
  position: Vec3Tuple;
  yaw?: number;
  tint?: Partial<VehicleTintConfig>;
  isPlayerControlled?: boolean;
}

export class VehicleController implements IVehicleController {
  readonly id: string;
  readonly archetype: VehicleArchetype;
  readonly definition: VehicleDefinition;
  readonly tuning: VehicleHandlingTuning;
  readonly maxHp: number;
  readonly wheelCount: 3 | 4;
  readonly asset: LoadedVehicleAsset;
  readonly tintColorHex: number;

  isPlayerControlled: boolean;
  hp: number;
  isExploded = false;
  isSmoking = false;
  isBraking = false;
  hornCount = 0;
  splashResetCount = 0;

  private readonly engine: IEngine;
  private readonly body: RAPIER.RigidBody;
  private readonly chassisCollider: RAPIER.Collider;
  private readonly controller: RAPIER.DynamicRayCastVehicleController;
  private readonly wheelFilterPredicate: (collider: RAPIER.Collider) => boolean;
  private readonly halfExtents: Vec3Tuple;
  private readonly cachedWheelWorldPos: Vec3Tuple[];
  private readonly cachedWheelWorldQuat: [number, number, number, number][];

  private throttleInput = 0;
  private brakeInput = 0;
  private steerInput = 0;
  private handbrakeInput = false;
  private currentSteer = 0;
  private wasDrifting = false;
  private collisionDamageCooldown = 0.75;
  private currentTimeOfDay: TimeOfDay;
  private headlightSpot: THREE.SpotLight | null = null;
  private unsubTimeOfDay: (() => void) | null = null;
  private disposed = false;
  private readonly originalBodyMaterials = new Map<
    THREE.Mesh,
    THREE.Material | THREE.Material[]
  >();
  private readonly clonedCharredMaterials = new Map<
    THREE.Mesh,
    THREE.Material | THREE.Material[]
  >();

  // Zero-allocation scratch objects
  private readonly scratchRapierVec: RAPIER.Vector = { x: 0, y: 0, z: 0 };
  private readonly scratchRapierQuat: RAPIER.Rotation = { x: 0, y: 0, z: 0, w: 1 };
  private readonly scratchImpulse: RAPIER.Vector = { x: 0, y: 0, z: 0 };
  private readonly scratchPoint: RAPIER.Vector = { x: 0, y: 0, z: 0 };
  private readonly scratchChassisPos = new THREE.Vector3();
  private readonly scratchChassisQuat = new THREE.Quaternion();
  private readonly scratchWheelPos = new THREE.Vector3();
  private readonly scratchSteerQuat = new THREE.Quaternion();
  private readonly scratchSpinQuat = new THREE.Quaternion();
  private readonly scratchLocalWheelQuat = new THREE.Quaternion();
  private readonly scratchWorldWheelQuat = new THREE.Quaternion();
  private readonly scratchEulerQuat = new THREE.Quaternion();

  constructor(
    engine: IEngine,
    assetLoader: IAssetLoader,
    options: VehicleSpawnOptions
  ) {
    this.engine = engine;
    this.id = options.id;
    this.archetype = options.archetype;

    const spec = getVehicleSpec(options.archetype);
    this.definition = spec.definition;
    this.tuning = spec.tuning;
    this.maxHp = this.definition.maxHp;
    this.hp = this.definition.maxHp;
    this.wheelCount = this.definition.wheelCount;
    this.isPlayerControlled = Boolean(options.isPlayerControlled);
    this.currentTimeOfDay = engine.getTimeOfDay();

    const mergedTint: VehicleTintConfig = {
      primaryColor:
        options.tint?.primaryColor ?? this.definition.defaultTint.primaryColor,
      secondaryColor:
        options.tint?.secondaryColor ??
        this.definition.defaultTint.secondaryColor,
      accentColor:
        options.tint?.accentColor ?? this.definition.defaultTint.accentColor,
    };
    this.tintColorHex = mergedTint.primaryColor;

    this.asset = assetLoader.createVehicle(options.archetype, mergedTint);
    this.asset.group.name = `vehicle_${this.id}`;
    this.asset.group.visible =
      this.isPlayerControlled || !this.asset.isProceduralFallback;
    engine.scene.add(this.asset.group);

    const [w, h, l] = this.definition.dimensions;
    this.halfExtents = [w * 0.5, h * 0.5, l * 0.5];

    this.cachedWheelWorldPos = [];
    this.cachedWheelWorldQuat = [];
    for (let i = 0; i < this.wheelCount; i++) {
      this.cachedWheelWorldPos.push([0, 0, 0]);
      this.cachedWheelWorldQuat.push([0, 0, 0, 1]);
    }

    const rapier = engine.physics.rapier;
    const world = engine.physics.world;

    const yaw = options.yaw ?? 0;
    this.scratchEulerQuat.setFromAxisAngle(UP_Y, yaw);

    const ix =
      (1 / 12) *
      this.definition.mass *
      (h * h + l * l) *
      this.tuning.inertiaScale[0];
    const iy =
      (1 / 12) *
      this.definition.mass *
      (w * w + l * l) *
      this.tuning.inertiaScale[1];
    const iz =
      (1 / 12) *
      this.definition.mass *
      (w * w + h * h) *
      this.tuning.inertiaScale[2];

    const bodyDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(
        options.position[0],
        options.position[1],
        options.position[2]
      )
      .setRotation({
        x: this.scratchEulerQuat.x,
        y: this.scratchEulerQuat.y,
        z: this.scratchEulerQuat.z,
        w: this.scratchEulerQuat.w,
      })
      .setCanSleep(false)
      .setLinearDamping(this.tuning.linearDamping)
      .setAngularDamping(this.tuning.angularDamping)
      .setAdditionalMassProperties(
        this.definition.mass,
        {
          x: this.definition.centerOfMassOffset[0],
          y: this.definition.centerOfMassOffset[1],
          z: this.definition.centerOfMassOffset[2],
        },
        { x: ix, y: iy, z: iz },
        IDENTITY_RAPIER_QUAT
      )
      .setUserData({
        kind: 'vehicle',
        vehicleId: this.id,
        archetype: this.archetype,
        controller: this,
      });

    this.body = world.createRigidBody(bodyDesc);

    const colliderDesc = rapier.ColliderDesc.cuboid(
      w * 0.5,
      this.tuning.bodyColliderHalfH,
      l * 0.5
    )
      .setDensity(0)
      .setFriction(0.4)
      .setRestitution(0.05)
      .setCollisionGroups(VEHICLE_CHASSIS_COLLISION_GROUPS)
      .setActiveEvents(rapier.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(this.definition.mass * 14);

    this.chassisCollider = world.createCollider(colliderDesc, this.body);
    const selfColliderHandle = this.chassisCollider.handle;
    this.wheelFilterPredicate = (collider: RAPIER.Collider): boolean =>
      collider.handle !== selfColliderHandle;

    const vehicleCtrl = world.createVehicleController(this.body);
    vehicleCtrl.indexUpAxis = 1;
    vehicleCtrl.setIndexForwardAxis = 2;

    for (let i = 0; i < this.wheelCount; i++) {
      const hp = this.tuning.wheelHardpoints[i];
      vehicleCtrl.addWheel(
        { x: hp[0], y: hp[1], z: hp[2] },
        { x: 0, y: -1, z: 0 },
        { x: 1, y: 0, z: 0 },
        this.definition.suspensionRestLength,
        this.definition.wheelRadius
      );
      vehicleCtrl.setWheelSuspensionStiffness(
        i,
        this.tuning.suspensionStiffness
      );
      vehicleCtrl.setWheelSuspensionCompression(
        i,
        this.tuning.suspensionCompression
      );
      vehicleCtrl.setWheelSuspensionRelaxation(
        i,
        this.tuning.suspensionRelaxation
      );
      vehicleCtrl.setWheelMaxSuspensionTravel(
        i,
        this.tuning.maxSuspensionTravel
      );
      vehicleCtrl.setWheelMaxSuspensionForce(i, this.tuning.maxSuspensionForce);
      vehicleCtrl.setWheelFrictionSlip(i, this.tuning.frictionSlip);
      vehicleCtrl.setWheelSideFrictionStiffness(
        i,
        this.tuning.sideFrictionStiffness
      );
    }

    this.controller = vehicleCtrl;

    this.unsubTimeOfDay = engine.eventBus.on(
      'TIME_OF_DAY_CHANGED',
      (payload) => {
        this.setTimeOfDay(payload.mode);
      }
    );

    if (this.isPlayerControlled) {
      this.ensurePlayerHeadlight(true);
    }

    this.syncVisualTransforms();
  }

  setControls(
    throttle: number,
    brake: number,
    steer: number,
    handbrake = false
  ): void {
    this.throttleInput = clamp(throttle, -1, 1);
    this.brakeInput = clamp(brake, 0, 1);
    this.steerInput = clamp(steer, -1, 1);
    this.handbrakeInput = handbrake;
  }

  setPlayerControlled(controlled: boolean): void {
    this.isPlayerControlled = controlled;
    this.asset.group.visible =
      controlled || !this.asset.isProceduralFallback;
    this.ensurePlayerHeadlight(controlled);
  }

  setTimeOfDay(mode: TimeOfDay): void {
    this.currentTimeOfDay = mode;
    if (this.headlightSpot) {
      this.headlightSpot.visible =
        this.isPlayerControlled && mode !== 'DAY';
    }
  }

  private ensurePlayerHeadlight(active: boolean): void {
    if (active) {
      if (!this.headlightSpot) {
        const spot = new THREE.SpotLight(
          0xfff4d6,
          22,
          65,
          Math.PI / 5,
          0.55,
          1.4
        );
        spot.castShadow = false;
        const halfLen = this.definition.dimensions[2] * 0.5;
        spot.position.set(0, 0.45, -halfLen + 0.05);
        spot.target.position.set(0, -0.4, -halfLen - 20);
        this.asset.group.add(spot);
        this.asset.group.add(spot.target);
        this.headlightSpot = spot;
      }
      this.headlightSpot.visible = this.currentTimeOfDay !== 'DAY';
    } else if (this.headlightSpot) {
      this.asset.group.remove(this.headlightSpot.target);
      this.asset.group.remove(this.headlightSpot);
      this.headlightSpot.dispose();
      this.headlightSpot = null;
    }
  }

  stepPhysics(dt: number): void {
    if (this.disposed) return;

    if (this.collisionDamageCooldown > 0) {
      this.collisionDamageCooldown = Math.max(
        0,
        this.collisionDamageCooldown - dt
      );
    }

    const speedMs = -this.controller.currentVehicleSpeed();
    const speedKmh = Math.abs(speedMs) * 3.6;

    if (this.isExploded) {
      for (let i = 0; i < this.wheelCount; i++) {
        this.controller.setWheelEngineForce(i, 0);
        this.controller.setWheelSteering(i, 0);
        this.controller.setWheelBrake(i, this.definition.maxBrakeForce * 0.6);
      }
      this.isBraking = speedKmh > 0.5;
    } else {
      let effectiveThrottle = this.throttleInput;

      // Top speed governor (forward & reverse)
      if (effectiveThrottle > 0 && speedMs > 0) {
        const maxMs = this.definition.maxSpeedKmh / 3.6;
        if (speedMs >= maxMs) {
          effectiveThrottle = 0;
        } else if (speedMs > maxMs * 0.85) {
          effectiveThrottle *= clamp(
            (maxMs - speedMs) / (maxMs * 0.15),
            0,
            1
          );
        }
      } else if (effectiveThrottle < 0 && speedMs < -28 / 3.6) {
        effectiveThrottle = 0;
      }

      // Speed-sensitive steering smoothing
      const speedRatio = clamp(speedKmh / this.definition.maxSpeedKmh, 0, 1);
      const steerFactor = 1 - this.tuning.speedSteerReduction * speedRatio;
      const targetSteer =
        this.steerInput * this.definition.maxSteerAngle * steerFactor;
      const maxDelta = 6.5 * dt;
      const steerDelta = clamp(
        targetSteer - this.currentSteer,
        -maxDelta,
        maxDelta
      );
      this.currentSteer += steerDelta;

      // Arcade drift via rear wheel side friction reduction
      const isDrifting = this.handbrakeInput && speedKmh > 12;
      if (isDrifting !== this.wasDrifting) {
        const rearStiff = isDrifting
          ? this.tuning.driftRearSideStiffness
          : this.tuning.sideFrictionStiffness;
        const rearIndices = this.tuning.rearWheelIndices;
        for (let i = 0; i < rearIndices.length; i++) {
          this.controller.setWheelSideFrictionStiffness(
            rearIndices[i],
            rearStiff
          );
        }
        this.wasDrifting = isDrifting;
      }

      // Reset all wheel forces/brakes before applying per-role values
      const baseBrake = this.brakeInput * this.definition.maxBrakeForce;
      for (let i = 0; i < this.wheelCount; i++) {
        this.controller.setWheelEngineForce(i, 0);
        this.controller.setWheelBrake(i, baseBrake);
      }

      // Drive wheels: Rapier wheel forward = up x axle = -Z (the nose), so positive force drives forward
      const engineForce = effectiveThrottle * this.definition.maxEngineForce;
      const driveIndices = this.tuning.driveWheelIndices;
      for (let i = 0; i < driveIndices.length; i++) {
        this.controller.setWheelEngineForce(driveIndices[i], engineForce);
      }

      // Handbrake on rear wheels
      if (this.handbrakeInput) {
        const rearBrake = Math.max(
          baseBrake,
          this.definition.maxBrakeForce * 0.45
        );
        const rearIndices = this.tuning.rearWheelIndices;
        for (let i = 0; i < rearIndices.length; i++) {
          this.controller.setWheelBrake(rearIndices[i], rearBrake);
        }
      }

      // Steer wheels
      const steerIndices = this.tuning.steerWheelIndices;
      for (let i = 0; i < steerIndices.length; i++) {
        this.controller.setWheelSteering(steerIndices[i], this.currentSteer);
      }

      this.isBraking =
        this.brakeInput > 0.15 || (this.handbrakeInput && speedKmh > 2);
    }

    this.controller.updateVehicle(
      dt,
      this.engine.physics.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      WHEEL_RAYCAST_FILTER_GROUPS,
      this.wheelFilterPredicate
    );

    this.syncVisualTransforms();
  }

  syncVisualTransforms(): void {
    const t = this.body.translation(this.scratchRapierVec);
    const r = this.body.rotation(this.scratchRapierQuat);

    this.scratchChassisPos.set(t.x, t.y, t.z);
    this.scratchChassisQuat.set(r.x, r.y, r.z, r.w);

    this.asset.group.position.copy(this.scratchChassisPos);
    this.asset.group.quaternion.copy(this.scratchChassisQuat);

    const wheels = this.asset.wheels;
    const count = Math.min(this.wheelCount, wheels.length);
    for (let i = 0; i < count; i++) {
      const conn = this.controller.wheelChassisConnectionPointCs(
        i,
        this.scratchRapierVec
      );
      const hp = this.tuning.wheelHardpoints[i];
      const suspLen =
        this.controller.wheelSuspensionLength(i) ??
        this.definition.suspensionRestLength;
      const steer = this.controller.wheelSteering(i) ?? 0;
      const rot = this.controller.wheelRotation(i) ?? 0;

      const lx = conn ? conn.x : hp[0];
      const ly = (conn ? conn.y : hp[1]) - suspLen;
      const lz = conn ? conn.z : hp[2];

      this.scratchSteerQuat.setFromAxisAngle(UP_Y, steer);
      this.scratchSpinQuat.setFromAxisAngle(RIGHT_X, rot);
      this.scratchLocalWheelQuat.multiplyQuaternions(
        this.scratchSteerQuat,
        this.scratchSpinQuat
      );

      const wheelObj = wheels[i];
      wheelObj.position.set(lx, ly, lz);
      wheelObj.quaternion.copy(this.scratchLocalWheelQuat);

      this.scratchWheelPos
        .set(lx, ly, lz)
        .applyQuaternion(this.scratchChassisQuat)
        .add(this.scratchChassisPos);
      this.scratchWorldWheelQuat.multiplyQuaternions(
        this.scratchChassisQuat,
        this.scratchLocalWheelQuat
      );

      const outPos = this.cachedWheelWorldPos[i];
      outPos[0] = this.scratchWheelPos.x;
      outPos[1] = this.scratchWheelPos.y;
      outPos[2] = this.scratchWheelPos.z;

      const outQuat = this.cachedWheelWorldQuat[i];
      outQuat[0] = this.scratchWorldWheelQuat.x;
      outQuat[1] = this.scratchWorldWheelQuat.y;
      outQuat[2] = this.scratchWorldWheelQuat.z;
      outQuat[3] = this.scratchWorldWheelQuat.w;
    }
  }

  hasGroundedWheel(): boolean {
    for (let i = 0; i < this.wheelCount; i++) {
      if (this.controller.wheelIsInContact(i)) {
        const ground = this.controller.wheelGroundObject(i);
        if (ground !== null) return true;
      }
    }
    return false;
  }

  getChassisCollider(): RAPIER.Collider {
    return this.chassisCollider;
  }

  getRigidBody(): RAPIER.RigidBody {
    return this.body;
  }

  getWheelTransforms(
    outPositions: Vec3Tuple[],
    outQuaternions: [number, number, number, number][]
  ): void {
    for (let i = 0; i < this.wheelCount; i++) {
      const p = this.cachedWheelWorldPos[i];
      const q = this.cachedWheelWorldQuat[i];
      if (outPositions[i]) {
        outPositions[i][0] = p[0];
        outPositions[i][1] = p[1];
        outPositions[i][2] = p[2];
      } else {
        outPositions[i] = [p[0], p[1], p[2]];
      }
      if (outQuaternions[i]) {
        outQuaternions[i][0] = q[0];
        outQuaternions[i][1] = q[1];
        outQuaternions[i][2] = q[2];
        outQuaternions[i][3] = q[3];
      } else {
        outQuaternions[i] = [q[0], q[1], q[2], q[3]];
      }
    }
  }

  getPosition(out: THREE.Vector3): THREE.Vector3 {
    const t = this.body.translation(this.scratchRapierVec);
    return out.set(t.x, t.y, t.z);
  }

  getQuaternion(out: THREE.Quaternion): THREE.Quaternion {
    const r = this.body.rotation(this.scratchRapierQuat);
    return out.set(r.x, r.y, r.z, r.w);
  }

  getSpeedMs(): number {
    return -this.controller.currentVehicleSpeed();
  }

  getSpeedKmh(): number {
    return Math.abs(this.controller.currentVehicleSpeed()) * 3.6;
  }

  getHalfExtents(): Vec3Tuple {
    return this.halfExtents;
  }

  getWheelWorldPositions(): Vec3Tuple[] {
    const result: Vec3Tuple[] = [];
    for (let i = 0; i < this.wheelCount; i++) {
      const p = this.cachedWheelWorldPos[i];
      result.push([p[0], p[1], p[2]]);
    }
    return result;
  }

  getWheelWorldPositionAt(index: number): Vec3Tuple {
    return this.cachedWheelWorldPos[index];
  }

  getWheelWorldQuaternionAt(index: number): [number, number, number, number] {
    return this.cachedWheelWorldQuat[index];
  }

  getSmokeEmitPosition(out: THREE.Vector3): THREE.Vector3 {
    const t = this.body.translation(this.scratchRapierVec);
    const r = this.body.rotation(this.scratchRapierQuat);
    this.scratchChassisQuat.set(r.x, r.y, r.z, r.w);
    out
      .set(0, this.definition.dimensions[1] * 0.25, -this.definition.dimensions[2] * 0.35)
      .applyQuaternion(this.scratchChassisQuat)
      .add(this.scratchChassisPos.set(t.x, t.y, t.z));
    return out;
  }

  setWorldPose(x: number, y: number, z: number, yaw = 0): void {
    this.collisionDamageCooldown = 0.75;
    this.scratchEulerQuat.setFromAxisAngle(UP_Y, yaw);
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation(
      {
        x: this.scratchEulerQuat.x,
        y: this.scratchEulerQuat.y,
        z: this.scratchEulerQuat.z,
        w: this.scratchEulerQuat.w,
      },
      true
    );
    this.body.setLinvel(ZERO_RAPIER_VEC, true);
    this.body.setAngvel(ZERO_RAPIER_VEC, true);
    this.syncVisualTransforms();
  }

  getRestSpawnHeight(): number {
    return Math.max(
      0.65,
      this.definition.wheelRadius +
        this.definition.suspensionRestLength +
        this.tuning.bodyColliderHalfH -
        0.14
    );
  }

  resetToRoad(node: RoadNode, yaw = 0): void {
    const spawnY = this.getRestSpawnHeight();
    this.collisionDamageCooldown = 0.75;
    this.throttleInput = 0;
    this.brakeInput = 0;
    this.steerInput = 0;
    this.handbrakeInput = false;
    this.currentSteer = 0;
    this.isBraking = false;

    for (let i = 0; i < this.wheelCount; i++) {
      this.controller.setWheelEngineForce(i, 0);
      this.controller.setWheelBrake(i, 0);
      this.controller.setWheelSteering(i, 0);
    }

    this.setWorldPose(node.x, spawnY, node.z, yaw);
  }

  repair(): void {
    this.hp = this.maxHp;
    this.isExploded = false;
    this.isSmoking = false;
    this.restoreDirectBodyTint();
  }

  handleCollisionForce(totalForceMagnitude: number): void {
    if (this.isExploded || this.collisionDamageCooldown > 0) return;
    const threshold = this.definition.mass * 16;
    if (totalForceMagnitude <= threshold) return;

    const damage = clamp((totalForceMagnitude / threshold - 1) * 14, 2, 45);
    this.collisionDamageCooldown = 0.35;
    this.applyDamage(damage, undefined, undefined, false);
  }

  applyDamage(
    amount: number,
    impulse?: THREE.Vector3,
    worldPoint?: THREE.Vector3,
    byPlayer = false
  ): void {
    if (this.disposed) return;

    if (impulse) {
      this.scratchImpulse.x = impulse.x;
      this.scratchImpulse.y = impulse.y;
      this.scratchImpulse.z = impulse.z;
      if (worldPoint) {
        this.scratchPoint.x = worldPoint.x;
        this.scratchPoint.y = worldPoint.y;
        this.scratchPoint.z = worldPoint.z;
      } else {
        const t = this.body.translation(this.scratchRapierVec);
        this.scratchPoint.x = t.x;
        this.scratchPoint.y = t.y;
        this.scratchPoint.z = t.z;
      }
      this.body.applyImpulseAtPoint(
        this.scratchImpulse,
        this.scratchPoint,
        true
      );
    }

    if (this.isExploded || amount <= 0) return;

    this.hp = Math.max(0, this.hp - amount);
    this.isSmoking = this.hp > 0 && this.hp <= this.maxHp * 0.45;

    if (this.hp <= 0) {
      this.isExploded = true;
      this.isSmoking = true;
      this.applyCharredDirectTint();

      const t = this.body.translation(this.scratchRapierVec);
      this.scratchImpulse.x = 0;
      this.scratchImpulse.y = this.definition.mass * 3.5;
      this.scratchImpulse.z = 0;
      this.scratchPoint.x = t.x;
      this.scratchPoint.y = t.y;
      this.scratchPoint.z = t.z;
      this.body.applyImpulseAtPoint(
        this.scratchImpulse,
        this.scratchPoint,
        true
      );

      this.engine.eventBus.emit('VEHICLE_EXPLODED', {
        vehicleId: this.id,
        position: [t.x, t.y, t.z],
        byPlayer,
      });
    }
  }

  private applyCharredDirectTint(): void {
    this.asset.bodyMesh.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;

      let origMat = this.originalBodyMaterials.get(mesh);
      if (origMat === undefined) {
        if (!mesh.material) return;
        origMat = mesh.material;
        this.originalBodyMaterials.set(mesh, origMat);
      }

      let charredMat = this.clonedCharredMaterials.get(mesh);
      if (charredMat === undefined) {
        if (Array.isArray(origMat)) {
          const clonedArr: THREE.Material[] = [];
          for (let i = 0; i < origMat.length; i++) {
            const cloned = origMat[i].clone();
            const m = cloned as THREE.MeshStandardMaterial;
            if (m.color) m.color.setHex(0x262626);
            clonedArr.push(cloned);
          }
          charredMat = clonedArr;
        } else {
          const cloned = origMat.clone();
          const m = cloned as THREE.MeshStandardMaterial;
          if (m.color) m.color.setHex(0x262626);
          charredMat = cloned;
        }
        this.clonedCharredMaterials.set(mesh, charredMat);
      }

      mesh.material = charredMat;
    });
  }

  private restoreDirectBodyTint(): void {
    if (this.originalBodyMaterials.size === 0) return;
    for (const [mesh, origMat] of this.originalBodyMaterials) {
      mesh.material = origMat;
    }
  }

  getSnapshot(): VehicleStateSnapshot {
    const t = this.body.translation(this.scratchRapierVec);
    return {
      id: this.id,
      archetype: this.archetype,
      position: [t.x, t.y, t.z],
      speed: -this.controller.currentVehicleSpeed(),
      hp: this.hp,
      maxHp: this.maxHp,
      isBraking: this.isBraking,
      isExploded: this.isExploded,
      isPlayerControlled: this.isPlayerControlled,
      wheelCount: this.wheelCount,
      wheelWorldPositions: this.getWheelWorldPositions(),
      hornCount: this.hornCount,
      splashResetCount: this.splashResetCount,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.unsubTimeOfDay) {
      this.unsubTimeOfDay();
      this.unsubTimeOfDay = null;
    }

    this.restoreDirectBodyTint();
    for (const charredMat of this.clonedCharredMaterials.values()) {
      if (Array.isArray(charredMat)) {
        for (let i = 0; i < charredMat.length; i++) {
          charredMat[i].dispose();
        }
      } else {
        charredMat.dispose();
      }
    }
    this.clonedCharredMaterials.clear();
    this.originalBodyMaterials.clear();

    this.ensurePlayerHeadlight(false);
    this.engine.scene.remove(this.asset.group);

    this.engine.physics.world.removeVehicleController(this.controller);
    this.engine.physics.world.removeRigidBody(this.body);
  }
}
