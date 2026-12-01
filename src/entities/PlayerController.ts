import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  CollisionGroup,
  SPLASH_RESET_THRESHOLD_Y,
  makeCollisionGroups,
  type IAssetLoader,
  type ICameraRig,
  type IChunkStreamer,
  type ICrowdManager,
  type IEngine,
  type IOceanAndCoast,
  type IPlayerController,
  type ITrafficManager,
  type IVehicleController,
  type LoadedCharacterAsset,
  type MTownDebugState,
  type PlayerMode,
  type WeaponSlot,
} from '../core/types';

const CAPSULE_HALF_HEIGHT = 0.55;
const CAPSULE_RADIUS = 0.35;
const CAPSULE_CENTER_OFFSET_Y = CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS; // 0.90m

const WALK_SPEED_MS = 5.4;
const SPRINT_SPEED_MS = 9.8;
const AIM_SPEED_MS = 3.5;
const JUMP_VELOCITY_MS = 6.6;
const GRAVITY_MS2 = 18.0;
const HIJACK_MAX_DISTANCE_M = 2.5;
const HIJACK_COOLDOWN_SEC = 0.18;

const PLAYER_COLLISION_GROUPS = makeCollisionGroups(
  CollisionGroup.PLAYER_BODY,
  CollisionGroup.WORLD_GROUND |
    CollisionGroup.WORLD_BUILDING |
    CollisionGroup.WORLD_SEAWALL |
    CollisionGroup.VEHICLE_CHASSIS |
    CollisionGroup.PROJECTILE
);

const PLAYER_MOVE_FILTER = makeCollisionGroups(
  CollisionGroup.PLAYER_BODY,
  CollisionGroup.WORLD_GROUND |
    CollisionGroup.WORLD_BUILDING |
    CollisionGroup.WORLD_SEAWALL |
    CollisionGroup.VEHICLE_CHASSIS
);

const EXIT_BLOCKER_FILTER = makeCollisionGroups(
  0xffff,
  CollisionGroup.WORLD_BUILDING |
    CollisionGroup.WORLD_SEAWALL |
    CollisionGroup.VEHICLE_CHASSIS
);

const EXIT_GROUND_FILTER = makeCollisionGroups(
  0xffff,
  CollisionGroup.WORLD_GROUND | CollisionGroup.WORLD_SEAWALL
);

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

interface CameraYawProvider {
  getYaw(): number;
}

function hasGetYaw(rig: ICameraRig): rig is ICameraRig & CameraYawProvider {
  return (
    'getYaw' in rig &&
    typeof (rig as unknown as CameraYawProvider).getYaw === 'function'
  );
}

interface FleeingSpawner {
  spawnFleeingPedestrian(pos: THREE.Vector3, threatPos: THREE.Vector3): void;
}

function hasSpawnFleeingPedestrian(
  crowd: ICrowdManager
): crowd is ICrowdManager & FleeingSpawner {
  return (
    'spawnFleeingPedestrian' in crowd &&
    typeof (crowd as unknown as FleeingSpawner).spawnFleeingPedestrian ===
      'function'
  );
}

export class PlayerController implements IPlayerController {
  private readonly engine: IEngine;
  private readonly trafficManager: ITrafficManager;
  private readonly cameraRig: ICameraRig;
  private readonly spawnPoint: { x: number; y: number; z: number; yaw?: number };

  private crowdManager: ICrowdManager | null = null;
  private oceanAndCoast: IOceanAndCoast | null = null;
  private chunkStreamer: IChunkStreamer | null = null;

  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly charController: RAPIER.KinematicCharacterController;
  private readonly character: LoadedCharacterAsset;
  private unsubWeaponChanged: (() => void) | null = null;

  private _mode: PlayerMode = 'ON_FOOT';
  health = 100;
  readonly maxHealth = 100;
  isAiming = false;
  weaponSlot: WeaponSlot = 1;

  private currentVehicle: IVehicleController | null = null;
  private grounded = true;
  private verticalVel = -1.5;
  private coyoteTimer = 0;
  private jumpGraceTicks = 0;
  private hijackCooldown = 0;
  private charYaw: number;
  private walkAnimPhase = 0;
  private disposed = false;

  // Pre-allocated scratch vectors/structs (zero heap allocation in fixedUpdate/update)
  private readonly prevFeetPos = new THREE.Vector3();
  private readonly currFeetPos = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private readonly prevVehiclePos = new THREE.Vector3();

  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchCenterPos = new THREE.Vector3();
  private readonly scratchVehQuat = new THREE.Quaternion();
  private readonly scratchVehFwd = new THREE.Vector3();
  private readonly scratchVehRight = new THREE.Vector3();
  private readonly scratchEjectPos = new THREE.Vector3();
  private readonly scratchExitPos = new THREE.Vector3();
  private readonly scratchRescuePos = new THREE.Vector3();
  private readonly scratchRayOrigin = new THREE.Vector3();
  private readonly scratchRayDir = new THREE.Vector3();
  private readonly scratchDownDir = new THREE.Vector3(0, -1, 0);

  private readonly scratchRapierVec: RAPIER.Vector = { x: 0, y: 0, z: 0 };
  private readonly scratchDesiredDelta: RAPIER.Vector = { x: 0, y: 0, z: 0 };
  private readonly scratchMoved: RAPIER.Vector = { x: 0, y: 0, z: 0 };
  private readonly scratchNextPos: RAPIER.Vector = { x: 0, y: 0, z: 0 };

  private readonly debugState: MTownDebugState['player'] = {
    mode: 'ON_FOOT',
    position: [0, 0, 0],
    velocity: [0, 0, 0],
    grounded: true,
    health: 100,
    weaponSlot: 1,
    isAiming: false,
    vehicleId: null,
    speedKmh: 0,
  };

  constructor(
    engine: IEngine,
    assetLoader: IAssetLoader,
    trafficManager: ITrafficManager,
    cameraRig: ICameraRig,
    spawnPoint: { x: number; y: number; z: number; yaw?: number }
  ) {
    this.engine = engine;
    this.trafficManager = trafficManager;
    this.cameraRig = cameraRig;
    this.spawnPoint = {
      x: spawnPoint.x,
      y: spawnPoint.y,
      z: spawnPoint.z,
      yaw: spawnPoint.yaw,
    };
    this.charYaw = spawnPoint.yaw ?? 0;

    const { world, rapier } = this.engine.physics;
    const bodyDesc = rapier.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(
        spawnPoint.x,
        spawnPoint.y + CAPSULE_CENTER_OFFSET_Y + 0.05,
        spawnPoint.z
      )
      .setUserData({ kind: 'player' });

    this.body = world.createRigidBody(bodyDesc);
    const colliderDesc = rapier.ColliderDesc.capsule(
      CAPSULE_HALF_HEIGHT,
      CAPSULE_RADIUS
    ).setCollisionGroups(PLAYER_COLLISION_GROUPS);
    this.collider = world.createCollider(colliderDesc, this.body);

    const ctrl = world.createCharacterController(0.02);
    ctrl.setUp({ x: 0, y: 1, z: 0 });
    ctrl.enableAutostep(0.45, 0.25, true);
    ctrl.enableSnapToGround(0.35);
    ctrl.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    ctrl.setMinSlopeSlideAngle((35 * Math.PI) / 180);
    ctrl.setSlideEnabled(true);
    ctrl.setApplyImpulsesToDynamicBodies(true);
    ctrl.setCharacterMass(75);
    this.charController = ctrl;

    this.character = assetLoader.createCharacter(0x2563eb);
    this.character.group.name = 'player_character';
    this.character.group.position.set(spawnPoint.x, spawnPoint.y, spawnPoint.z);
    this.character.group.rotation.y = this.charYaw;
    this.engine.scene.add(this.character.group);

    this.prevFeetPos.set(spawnPoint.x, spawnPoint.y, spawnPoint.z);
    this.currFeetPos.set(spawnPoint.x, spawnPoint.y, spawnPoint.z);

    this.unsubWeaponChanged = this.engine.eventBus.on(
      'WEAPON_CHANGED',
      (payload) => {
        this.weaponSlot = payload.slot;
      }
    );
  }

  get mode(): PlayerMode {
    return this._mode;
  }

  setCrowdManager(crowdManager: ICrowdManager): void {
    this.crowdManager = crowdManager;
  }

  setOceanAndCoast(oceanAndCoast: IOceanAndCoast): void {
    this.oceanAndCoast = oceanAndCoast;
  }

  setChunkStreamer(chunkStreamer: IChunkStreamer): void {
    this.chunkStreamer = chunkStreamer;
  }

  getPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this._mode === 'IN_VEHICLE' && this.currentVehicle) {
      return this.currentVehicle.getPosition(out);
    }
    return out.copy(this.currFeetPos);
  }

  getVelocity(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.velocity);
  }

  getCurrentVehicle(): IVehicleController | null {
    return this.currentVehicle;
  }

  isGrounded(): boolean {
    return this._mode === 'ON_FOOT' ? this.grounded : false;
  }

  applyDamage(amount: number): void {
    if (this.disposed || !Number.isFinite(amount) || amount <= 0) {
      return;
    }
    const prev = this.health;
    this.health = Math.max(0, this.health - amount);
    this.engine.eventBus.emit('PLAYER_DAMAGED', {
      health: this.health,
      maxHealth: this.maxHealth,
      delta: this.health - prev,
    });
  }

  teleportNear(position: THREE.Vector3): void {
    if (this.disposed) {
      return;
    }

    if (this._mode === 'IN_VEHICLE' && this.currentVehicle) {
      const prevVeh = this.currentVehicle;
      prevVeh.setControls(0, 0.5, 0, true);
      prevVeh.setPlayerControlled(false);
      this.currentVehicle = null;
      this._mode = 'ON_FOOT';
    }

    this.body.setEnabled(true);
    this.collider.setEnabled(true);

    // Probe ground height so teleportNear lands cleanly on ground/sidewalk surface
    const probeTopY = Math.max(position.y + 1.5, 2.0);
    this.scratchRayOrigin.set(position.x, probeTopY, position.z);
    const groundHit = this.engine.physics.castRay(
      this.scratchRayOrigin,
      this.scratchDownDir,
      4.5,
      EXIT_GROUND_FILTER,
      undefined,
      true
    );
    const feetY = groundHit
      ? Math.max(SPLASH_RESET_THRESHOLD_Y + 0.2, probeTopY - groundHit.timeOfImpact)
      : Math.max(0, position.y);

    this.scratchNextPos.x = position.x;
    this.scratchNextPos.y = feetY + CAPSULE_CENTER_OFFSET_Y + 0.04;
    this.scratchNextPos.z = position.z;

    this.body.setTranslation(this.scratchNextPos, true);
    this.body.setNextKinematicTranslation(this.scratchNextPos);
    this.engine.physics.world.propagateModifiedBodyPositionsToColliders();

    this.verticalVel = -1.5;
    this.grounded = true;
    this.coyoteTimer = 0.12;
    this.jumpGraceTicks = 0;
    this.charController.enableSnapToGround(0.35);

    this.velocity.set(0, 0, 0);
    this.prevFeetPos.set(position.x, feetY, position.z);
    this.currFeetPos.set(position.x, feetY, position.z);

    this.character.group.position.copy(this.currFeetPos);
    this.character.group.visible = true;

    this.chunkStreamer?.updateFocusPosition(position.x, position.z);
  }

  fixedUpdate(dt: number): void {
    if (this.disposed) {
      return;
    }

    if (this.hijackCooldown > 0) {
      this.hijackCooldown = Math.max(0, this.hijackCooldown - dt);
    }

    // Weapon slot sync if Digit1..Digit4 pressed before/alongside WeaponSystem
    const input = this.engine.input;
    if (input.wasKeyPressed('Digit1')) this.weaponSlot = 1;
    else if (input.wasKeyPressed('Digit2')) this.weaponSlot = 2;
    else if (input.wasKeyPressed('Digit3')) this.weaponSlot = 3;
    else if (input.wasKeyPressed('Digit4')) this.weaponSlot = 4;

    // Seamless E-key vehicle hijack / exit
    if (input.wasKeyPressed('KeyE') && this.hijackCooldown <= 0) {
      if (this._mode === 'ON_FOOT') {
        this.tryHijackNearestVehicle();
      } else {
        this.exitCurrentVehicle();
      }
    }

    if (this._mode === 'IN_VEHICLE' && this.currentVehicle) {
      this.isAiming = false;
      this.fixedUpdateInVehicle(dt);
    } else {
      this.isAiming = input.isMouseDown(2);
      this.fixedUpdateOnFoot(dt);
    }
  }

  update(dt: number, alpha: number): void {
    if (this.disposed) {
      return;
    }

    if (this._mode === 'ON_FOOT') {
      this.isAiming = this.engine.input.isMouseDown(2);
      this.character.group.visible = true;
      this.character.group.position.lerpVectors(
        this.prevFeetPos,
        this.currFeetPos,
        alpha
      );
      this.character.group.rotation.y = this.charYaw;

      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (this.character.mixer) {
        this.character.mixer.update(dt);
      } else if (this.character.isProceduralFallback) {
        if (horizSpeed > 0.3 && this.grounded) {
          this.walkAnimPhase += dt * (horizSpeed > 7 ? 14 : 9);
          this.character.group.position.y +=
            Math.abs(Math.sin(this.walkAnimPhase)) * 0.045;
        } else {
          this.walkAnimPhase = 0;
        }
      }
    } else {
      this.isAiming = false;
      this.character.group.visible = false;
    }
  }

  getDebugState(): MTownDebugState['player'] {
    if (this._mode === 'IN_VEHICLE' && this.currentVehicle) {
      this.currentVehicle.getPosition(this.scratchPos);
      this.debugState.mode = 'IN_VEHICLE';
      this.debugState.position[0] = this.scratchPos.x;
      this.debugState.position[1] = this.scratchPos.y;
      this.debugState.position[2] = this.scratchPos.z;
      this.debugState.velocity[0] = this.velocity.x;
      this.debugState.velocity[1] = this.velocity.y;
      this.debugState.velocity[2] = this.velocity.z;
      this.debugState.grounded = false;
      this.debugState.vehicleId = this.currentVehicle.id;
      this.debugState.speedKmh = this.currentVehicle.getSpeedKmh();
    } else {
      this.debugState.mode = 'ON_FOOT';
      this.debugState.position[0] = this.currFeetPos.x;
      this.debugState.position[1] = this.currFeetPos.y;
      this.debugState.position[2] = this.currFeetPos.z;
      this.debugState.velocity[0] = this.velocity.x;
      this.debugState.velocity[1] = this.velocity.y;
      this.debugState.velocity[2] = this.velocity.z;
      this.debugState.grounded = this.grounded;
      this.debugState.vehicleId = null;
      this.debugState.speedKmh =
        Math.hypot(this.velocity.x, this.velocity.z) * 3.6;
    }

    this.debugState.health = this.health;
    this.debugState.weaponSlot = this.weaponSlot;
    this.debugState.isAiming = this.isAiming;
    return this.debugState;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    if (this.unsubWeaponChanged) {
      this.unsubWeaponChanged();
      this.unsubWeaponChanged = null;
    }

    if (this.currentVehicle) {
      this.currentVehicle.setPlayerControlled(false);
      this.currentVehicle = null;
    }

    this.engine.scene.remove(this.character.group);
    this.character.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });

    const world = this.engine.physics.world;
    world.removeCharacterController(this.charController);
    world.removeRigidBody(this.body);
  }

  private fixedUpdateOnFoot(dt: number): void {
    this.prevFeetPos.copy(this.currFeetPos);

    const t = this.body.translation(this.scratchRapierVec);
    const input = this.engine.input;

    // Resolve camera-relative horizontal axes
    let fwdX = 0;
    let fwdZ = -1;
    let camYaw = this.charYaw;
    if (hasGetYaw(this.cameraRig)) {
      camYaw = this.cameraRig.getYaw();
      fwdX = -Math.sin(camYaw);
      fwdZ = -Math.cos(camYaw);
    } else {
      this.cameraRig.getAimRay(this.scratchRayOrigin, this.scratchRayDir);
      const horiz = Math.hypot(this.scratchRayDir.x, this.scratchRayDir.z);
      if (horiz > 1e-4) {
        fwdX = this.scratchRayDir.x / horiz;
        fwdZ = this.scratchRayDir.z / horiz;
        camYaw = Math.atan2(-fwdX, -fwdZ);
      }
    }
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const wishFwd =
      (input.isKeyDown('KeyW') || input.isKeyDown('ArrowUp') ? 1 : 0) -
      (input.isKeyDown('KeyS') || input.isKeyDown('ArrowDown') ? 1 : 0);
    const wishRight =
      (input.isKeyDown('KeyD') || input.isKeyDown('ArrowRight') ? 1 : 0) -
      (input.isKeyDown('KeyA') || input.isKeyDown('ArrowLeft') ? 1 : 0);

    let moveX = fwdX * wishFwd + rightX * wishRight;
    let moveZ = fwdZ * wishFwd + rightZ * wishRight;
    const moveLenSq = moveX * moveX + moveZ * moveZ;
    if (moveLenSq > 1e-6) {
      const invLen = 1 / Math.sqrt(moveLenSq);
      moveX *= invLen;
      moveZ *= invLen;
    } else {
      moveX = 0;
      moveZ = 0;
    }

    const sprinting =
      !this.isAiming &&
      (input.isKeyDown('ShiftLeft') || input.isKeyDown('ShiftRight'));
    const moveSpeed = this.isAiming
      ? AIM_SPEED_MS
      : sprinting
        ? SPRINT_SPEED_MS
        : WALK_SPEED_MS;

    if (this.isAiming) {
      this.charYaw = lerpAngle(this.charYaw, camYaw, 1 - Math.exp(-18 * dt));
    } else if (moveLenSq > 1e-6) {
      const desiredYaw = Math.atan2(-moveX, -moveZ);
      this.charYaw = lerpAngle(this.charYaw, desiredYaw, 1 - Math.exp(-14 * dt));
    }

    // Edge-triggered jump with snapToGround disabled while rising
    if (this.coyoteTimer > 0) {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    if (this.jumpGraceTicks > 0) {
      this.jumpGraceTicks--;
    }

    if (input.wasKeyPressed('Space') && (this.grounded || this.coyoteTimer > 0)) {
      this.verticalVel = JUMP_VELOCITY_MS;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpGraceTicks = 2;
      this.charController.disableSnapToGround();
    }

    if (!this.grounded || this.verticalVel > 0) {
      this.verticalVel = Math.max(-28, this.verticalVel - GRAVITY_MS2 * dt);
    } else {
      this.verticalVel = -1.5;
    }

    if (this.verticalVel > 0) {
      this.charController.disableSnapToGround();
    } else {
      this.charController.enableSnapToGround(0.35);
    }

    this.scratchDesiredDelta.x = moveX * moveSpeed * dt;
    this.scratchDesiredDelta.y = this.verticalVel * dt;
    this.scratchDesiredDelta.z = moveZ * moveSpeed * dt;

    this.charController.computeColliderMovement(
      this.collider,
      this.scratchDesiredDelta,
      this.engine.physics.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      PLAYER_MOVE_FILTER
    );

    const moved = this.charController.computedMovement(this.scratchMoved);
    const computedGround =
      this.jumpGraceTicks > 0 ? false : this.charController.computedGrounded();

    if (computedGround) {
      this.grounded = true;
      this.coyoteTimer = 0.12;
      if (this.verticalVel < 0) {
        this.verticalVel = -1.5;
      }
    } else {
      this.grounded = false;
    }

    this.scratchNextPos.x = t.x + moved.x;
    this.scratchNextPos.y = t.y + moved.y;
    this.scratchNextPos.z = t.z + moved.z;
    this.body.setNextKinematicTranslation(this.scratchNextPos);

    const feetY = this.scratchNextPos.y - CAPSULE_CENTER_OFFSET_Y;
    this.currFeetPos.set(this.scratchNextPos.x, feetY, this.scratchNextPos.z);

    const invDt = dt > 1e-5 ? 1 / dt : 60;
    this.velocity.set(moved.x * invDt, moved.y * invDt, moved.z * invDt);

    this.chunkStreamer?.updateFocusPosition(
      this.currFeetPos.x,
      this.currFeetPos.z
    );

    // Rescue if player steps off seawall into Arabian Sea
    if (feetY < SPLASH_RESET_THRESHOLD_Y) {
      const node = this.chunkStreamer?.findNearestRoadNode(
        this.currFeetPos.x,
        this.currFeetPos.z
      );
      if (node) {
        this.scratchRescuePos.set(node.x, 0.05, node.z);
      } else {
        this.scratchRescuePos.set(
          this.spawnPoint.x,
          this.spawnPoint.y,
          this.spawnPoint.z
        );
      }
      this.teleportNear(this.scratchRescuePos);
    }
  }

  private fixedUpdateInVehicle(dt: number): void {
    const vehicle = this.currentVehicle;
    if (!vehicle) {
      this._mode = 'ON_FOOT';
      return;
    }

    const input = this.engine.input;
    const wDown = input.isKeyDown('KeyW') || input.isKeyDown('ArrowUp');
    const sDown = input.isKeyDown('KeyS') || input.isKeyDown('ArrowDown');
    const aDown = input.isKeyDown('KeyA') || input.isKeyDown('ArrowLeft');
    const dDown = input.isKeyDown('KeyD') || input.isKeyDown('ArrowRight');
    const handbrake = input.isKeyDown('Space');

    const speedMs = vehicle.getSpeedMs();
    let throttle = 0;
    let brake = 0;

    if (wDown && !sDown) {
      throttle = 1;
    } else if (sDown && !wDown) {
      if (speedMs > 1.5) {
        brake = 1;
      } else {
        throttle = -0.75;
      }
    }

    const steer = (aDown ? 1 : 0) - (dDown ? 1 : 0);
    vehicle.setControls(throttle, brake, steer, handbrake);

    vehicle.getPosition(this.scratchPos);
    const dx = this.scratchPos.x - this.prevVehiclePos.x;
    const dy = this.scratchPos.y - this.prevVehiclePos.y;
    const dz = this.scratchPos.z - this.prevVehiclePos.z;
    const moveSq = dx * dx + dy * dy + dz * dz;
    if (moveSq < 40 * 40 && dt > 1e-5) {
      const invDt = 1 / dt;
      this.velocity.set(dx * invDt, dy * invDt, dz * invDt);
    } else {
      this.velocity.set(0, 0, 0);
    }
    this.prevVehiclePos.copy(this.scratchPos);
    this.currFeetPos.copy(this.scratchPos);

    this.chunkStreamer?.updateFocusPosition(
      this.scratchPos.x,
      this.scratchPos.z
    );
  }

  private tryHijackNearestVehicle(): void {
    this.scratchCenterPos.set(
      this.currFeetPos.x,
      this.currFeetPos.y + CAPSULE_CENTER_OFFSET_Y,
      this.currFeetPos.z
    );

    const match = this.trafficManager.findNearestHijackableVehicle(
      this.scratchCenterPos,
      HIJACK_MAX_DISTANCE_M
    );
    if (!match) {
      return;
    }

    const vehicle = match.vehicle;
    if (vehicle.isExploded) {
      return;
    }

    // Eject fleeing AI driver on door side
    if (this.crowdManager && hasSpawnFleeingPedestrian(this.crowdManager)) {
      vehicle.getPosition(this.scratchPos);
      this.computeHorizontalVehicleAxes(vehicle);
      const sideDist = vehicle.getHalfExtents()[0] + 0.9;
      let ejectX = this.scratchPos.x - this.scratchVehRight.x * sideDist;
      let ejectZ = this.scratchPos.z - this.scratchVehRight.z * sideDist;
      if (this.oceanAndCoast?.isOverSea(ejectX, ejectZ)) {
        ejectX = this.scratchPos.x + this.scratchVehRight.x * sideDist;
        ejectZ = this.scratchPos.z + this.scratchVehRight.z * sideDist;
      }
      if (!this.oceanAndCoast?.isOverSea(ejectX, ejectZ)) {
        this.scratchEjectPos.set(
          ejectX,
          Math.max(0, this.scratchPos.y - 0.4),
          ejectZ
        );
        this.crowdManager.spawnFleeingPedestrian(
          this.scratchEjectPos,
          this.currFeetPos
        );
      }
    }

    vehicle.setPlayerControlled(true);
    this.currentVehicle = vehicle;
    this._mode = 'IN_VEHICLE';
    this.isAiming = false;
    this.grounded = false;
    this.verticalVel = 0;
    this.velocity.set(0, 0, 0);
    vehicle.getPosition(this.prevVehiclePos);

    this.character.group.visible = false;
    this.collider.setEnabled(false);
    this.body.setEnabled(false);
    this.hijackCooldown = HIJACK_COOLDOWN_SEC;

    this.engine.eventBus.emit('VEHICLE_ENTERED', {
      vehicleId: vehicle.id,
      archetype: vehicle.archetype,
    });
  }

  private exitCurrentVehicle(): void {
    const vehicle = this.currentVehicle;
    if (!vehicle) {
      this._mode = 'ON_FOOT';
      return;
    }

    this.findSafeVehicleExitPosition(vehicle, this.scratchExitPos);

    vehicle.setControls(0, 0.5, 0, true);
    vehicle.setPlayerControlled(false);
    this.currentVehicle = null;
    this._mode = 'ON_FOOT';
    this.hijackCooldown = HIJACK_COOLDOWN_SEC;

    this.teleportNear(this.scratchExitPos);

    this.engine.eventBus.emit('VEHICLE_EXITED', {
      vehicleId: vehicle.id,
      exitPosition: [
        this.currFeetPos.x,
        this.currFeetPos.y,
        this.currFeetPos.z,
      ],
    });
  }

  private computeHorizontalVehicleAxes(vehicle: IVehicleController): void {
    vehicle.getQuaternion(this.scratchVehQuat);
    this.scratchVehFwd.set(0, 0, -1).applyQuaternion(this.scratchVehQuat);
    this.scratchVehFwd.y = 0;
    if (this.scratchVehFwd.lengthSq() > 1e-4) {
      this.scratchVehFwd.normalize();
    } else {
      this.scratchVehFwd.set(0, 0, -1);
    }
    // Right = forward x up
    this.scratchVehRight.set(
      -this.scratchVehFwd.z,
      0,
      this.scratchVehFwd.x
    );
  }

  private findSafeVehicleExitPosition(
    vehicle: IVehicleController,
    out: THREE.Vector3
  ): THREE.Vector3 {
    vehicle.getPosition(this.scratchPos);
    this.computeHorizontalVehicleAxes(vehicle);
    const [hx, hy, hz] = vehicle.getHalfExtents();
    const chassisCollider = vehicle.getChassisCollider();

    const sideOff = hx + 0.95;
    const endOff = hz + 1.1;

    // Try Left, Right, Rear, Front
    for (let c = 0; c < 4; c++) {
      let offX = 0;
      let offZ = 0;
      if (c === 0) {
        offX = -this.scratchVehRight.x * sideOff;
        offZ = -this.scratchVehRight.z * sideOff;
      } else if (c === 1) {
        offX = this.scratchVehRight.x * sideOff;
        offZ = this.scratchVehRight.z * sideOff;
      } else if (c === 2) {
        offX = -this.scratchVehFwd.x * endOff;
        offZ = -this.scratchVehFwd.z * endOff;
      } else {
        offX = this.scratchVehFwd.x * endOff;
        offZ = this.scratchVehFwd.z * endOff;
      }

      const candX = this.scratchPos.x + offX;
      const candZ = this.scratchPos.z + offZ;
      if (this.oceanAndCoast?.isOverSea(candX, candZ)) {
        continue;
      }

      const dist = Math.hypot(offX, offZ);
      this.scratchRayOrigin.set(
        this.scratchPos.x,
        Math.max(0.6, this.scratchPos.y + 0.4),
        this.scratchPos.z
      );
      this.scratchRayDir.set(offX / dist, 0, offZ / dist);
      const wallHit = this.engine.physics.castRay(
        this.scratchRayOrigin,
        this.scratchRayDir,
        dist + 0.35,
        EXIT_BLOCKER_FILTER,
        chassisCollider,
        true
      );
      if (wallHit && wallHit.timeOfImpact < dist + 0.25) {
        continue;
      }

      const probeTopY = Math.max(this.scratchPos.y + 1.8, 2.5);
      this.scratchRayOrigin.set(candX, probeTopY, candZ);
      const groundHit = this.engine.physics.castRay(
        this.scratchRayOrigin,
        this.scratchDownDir,
        6.0,
        EXIT_GROUND_FILTER,
        undefined,
        true
      );
      if (!groundHit) {
        continue;
      }
      const hitY = probeTopY - groundHit.timeOfImpact;
      if (hitY < SPLASH_RESET_THRESHOLD_Y) {
        continue;
      }

      return out.set(candX, hitY + 0.05, candZ);
    }

    // Fallback: vehicle roof if above sea, else nearest road node
    if (
      !this.oceanAndCoast?.isOverSea(this.scratchPos.x, this.scratchPos.z) &&
      this.scratchPos.y >= SPLASH_RESET_THRESHOLD_Y
    ) {
      return out.set(
        this.scratchPos.x,
        this.scratchPos.y + hy + 0.45,
        this.scratchPos.z
      );
    }

    const node = this.chunkStreamer?.findNearestRoadNode(
      this.scratchPos.x,
      this.scratchPos.z
    );
    if (node) {
      return out.set(node.x, 0.1, node.z);
    }

    return out.set(
      this.spawnPoint.x,
      this.spawnPoint.y + 0.1,
      this.spawnPoint.z
    );
  }
}
