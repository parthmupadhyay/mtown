import * as THREE from 'three';
import {
  type ExplosionOptions,
  type EngineEventMap,
  type ICameraRig,
  type ICrowdManager,
  type IEngine,
  type IExplosionSystem,
  type IPlayerController,
  type ITrafficManager,
  type IVehicleController,
} from '../core/types';

const MAX_FIREBALLS = 24;
const MAX_SMOKE_PUFFS = 64;
const MAX_PENDING_CHAINS = 32;

const DEFAULT_BLAST_RADIUS = 11;
const DEFAULT_BLAST_FORCE = 14000;
const DEFAULT_BLAST_DAMAGE = 320;
const CROWD_BLAST_RADIUS = 65;
const CROWD_BLAST_IMPULSE = 18;
const CHAIN_DELAY_SEC = 0.18;
const FLASH_DURATION_SEC = 0.25;
const FLASH_MAX_INTENSITY = 36;

interface FireballSlot {
  active: boolean;
  age: number;
  duration: number;
  maxScale: number;
  pos: THREE.Vector3;
}

interface SmokePuffSlot {
  active: boolean;
  age: number;
  duration: number;
  startScale: number;
  endScale: number;
  rotY: number;
  rotSpeed: number;
  shade: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

interface PendingChainSlot {
  active: boolean;
  delayRemaining: number;
  byPlayer: boolean;
  sourceId: string;
  pos: THREE.Vector3;
}

const COLOR_FIRE_CORE = new THREE.Color(0xfff3a1);
const COLOR_FIRE_MID = new THREE.Color(0xff6a00);
const COLOR_FIRE_TAIL = new THREE.Color(0x991b1b);

export class ExplosionSystem implements IExplosionSystem {
  private readonly engine: IEngine;
  private readonly trafficManager: ITrafficManager;
  private readonly crowdManager: ICrowdManager;
  private readonly cameraRig: ICameraRig;
  private readonly playerController: IPlayerController;

  private readonly fireballGeom: THREE.IcosahedronGeometry;
  private readonly fireballMat: THREE.MeshBasicMaterial;
  private readonly fireballMesh: THREE.InstancedMesh;

  private readonly smokeGeom: THREE.DodecahedronGeometry;
  private readonly smokeMat: THREE.MeshStandardMaterial;
  private readonly smokeMesh: THREE.InstancedMesh;

  private readonly flashLight: THREE.PointLight;
  private flashTimer = 0;

  private readonly fireballs: FireballSlot[] = [];
  private readonly smokePuffs: SmokePuffSlot[] = [];
  private readonly pendingChains: PendingChainSlot[] = [];
  private readonly explodedVehicleIds = new Set<string>();

  private fireballCursor = 0;
  private smokeCursor = 0;
  private chainCursor = 0;
  private explosionsCount = 0;
  private vehicleSmokeTimer = 0;
  private pruneTimer = 0;
  private rngState = 0x51a7b31;
  private unsubVehicleExploded: (() => void) | null = null;
  private disposed = false;

  // Zero-allocation scratch objects
  private readonly scratchVehPos = new THREE.Vector3();
  private readonly scratchPlayerPos = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchImpulse = new THREE.Vector3();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchEuler = new THREE.Euler();
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchColor = new THREE.Color();
  private readonly scratchEventPayload: EngineEventMap['EXPLOSION_TRIGGERED'] = {
    position: [0, 0, 0],
    radius: DEFAULT_BLAST_RADIUS,
    force: DEFAULT_BLAST_FORCE,
    damage: DEFAULT_BLAST_DAMAGE,
    byPlayer: true,
    sourceId: undefined,
  };

  constructor(
    engine: IEngine,
    trafficManager: ITrafficManager,
    crowdManager: ICrowdManager,
    cameraRig: ICameraRig,
    playerController: IPlayerController
  ) {
    this.engine = engine;
    this.trafficManager = trafficManager;
    this.crowdManager = crowdManager;
    this.cameraRig = cameraRig;
    this.playerController = playerController;

    this.fireballGeom = new THREE.IcosahedronGeometry(1.0, 1);
    this.fireballMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.fireballMesh = new THREE.InstancedMesh(
      this.fireballGeom,
      this.fireballMat,
      MAX_FIREBALLS
    );
    this.fireballMesh.name = 'explosion_fireballs';
    this.fireballMesh.castShadow = false;
    this.fireballMesh.receiveShadow = false;
    this.fireballMesh.frustumCulled = false;
    this.fireballMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_FIREBALLS; i++) {
      this.fireballMesh.setColorAt(i, COLOR_FIRE_MID);
      this.fireballs.push({
        active: false,
        age: 0,
        duration: 0.48,
        maxScale: 4.5,
        pos: new THREE.Vector3(),
      });
    }
    if (this.fireballMesh.instanceColor) {
      this.fireballMesh.instanceColor.needsUpdate = true;
    }
    this.fireballMesh.count = 0;
    this.fireballMesh.visible = false;
    engine.scene.add(this.fireballMesh);

    this.smokeGeom = new THREE.DodecahedronGeometry(0.9, 0);
    this.smokeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.0,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(
      this.smokeGeom,
      this.smokeMat,
      MAX_SMOKE_PUFFS
    );
    this.smokeMesh.name = 'explosion_smoke';
    this.smokeMesh.castShadow = false;
    this.smokeMesh.receiveShadow = false;
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scratchColor.setRGB(0.25, 0.25, 0.25);
    for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
      this.smokeMesh.setColorAt(i, this.scratchColor);
      this.smokePuffs.push({
        active: false,
        age: 0,
        duration: 1.35,
        startScale: 0.9,
        endScale: 3.4,
        rotY: 0,
        rotSpeed: 1.2,
        shade: 0.25,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
      });
    }
    if (this.smokeMesh.instanceColor) {
      this.smokeMesh.instanceColor.needsUpdate = true;
    }
    this.smokeMesh.count = 0;
    this.smokeMesh.visible = false;
    engine.scene.add(this.smokeMesh);

    // Keep 1 PointLight permanently mounted & visible with intensity=0 when idle
    // to lock NUM_POINT_LIGHTS in WebGL shaders and avoid mid-frame recompilation hitches.
    this.flashLight = new THREE.PointLight(0xff7a1a, 0, 35, 2);
    this.flashLight.castShadow = false;
    this.flashLight.visible = true;
    this.flashLight.position.set(0, -50, 0);
    engine.scene.add(this.flashLight);

    for (let i = 0; i < MAX_PENDING_CHAINS; i++) {
      this.pendingChains.push({
        active: false,
        delayRemaining: 0,
        byPlayer: true,
        sourceId: '',
        pos: new THREE.Vector3(),
      });
    }

    this.unsubVehicleExploded = engine.eventBus.on(
      'VEHICLE_EXPLODED',
      (evt) => {
        if (this.disposed) return;
        if (this.explodedVehicleIds.has(evt.vehicleId)) {
          return;
        }
        this.explodedVehicleIds.add(evt.vehicleId);
        this.enqueueChainExplosion(
          evt.position[0],
          evt.position[1] + 0.4,
          evt.position[2],
          evt.byPlayer,
          evt.vehicleId
        );
      }
    );
  }

  getExplosionsCount(): number {
    return this.explosionsCount;
  }

  triggerExplosion(position: THREE.Vector3, options?: ExplosionOptions): void {
    if (this.disposed) return;

    const radius = options?.radius ?? DEFAULT_BLAST_RADIUS;
    const force = options?.force ?? DEFAULT_BLAST_FORCE;
    const damage = options?.damage ?? DEFAULT_BLAST_DAMAGE;
    const byPlayer = options?.byPlayer ?? true;
    const sourceId = options?.sourceId;

    this.explosionsCount++;

    // Spawn pooled fireball & smoke burst
    this.spawnFireball(position.x, position.y + 0.4, position.z, 4.6, 0.48);
    this.spawnFireball(
      position.x + (this.nextRand() - 0.5) * 1.4,
      position.y + 1.2,
      position.z + (this.nextRand() - 0.5) * 1.4,
      3.4,
      0.42
    );

    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + this.nextRand() * 0.4;
      const spd = 2.0 + this.nextRand() * 4.5;
      this.spawnSmokePuff(
        position.x + Math.cos(ang) * 0.8,
        position.y + 0.5 + this.nextRand() * 0.6,
        position.z + Math.sin(ang) * 0.8,
        Math.cos(ang) * spd,
        3.5 + this.nextRand() * 3.5,
        Math.sin(ang) * spd,
        1.1 + this.nextRand() * 0.5,
        2.9 + this.nextRand() * 1.4,
        1.15 + this.nextRand() * 0.45,
        0.18 + this.nextRand() * 0.16
      );
    }

    this.flashLight.position.set(position.x, position.y + 1.5, position.z);
    this.flashTimer = FLASH_DURATION_SEC;
    this.flashLight.intensity = FLASH_MAX_INTENSITY;

    // Emit event for WantedSystem & CrowdManager listeners
    this.scratchEventPayload.position[0] = position.x;
    this.scratchEventPayload.position[1] = position.y;
    this.scratchEventPayload.position[2] = position.z;
    this.scratchEventPayload.radius = radius;
    this.scratchEventPayload.force = force;
    this.scratchEventPayload.damage = damage;
    this.scratchEventPayload.byPlayer = byPlayer;
    this.scratchEventPayload.sourceId = sourceId;
    this.engine.eventBus.emit('EXPLOSION_TRIGGERED', this.scratchEventPayload);

    // Radial blast damage & upward-biased impulse to nearby vehicles
    const vehicles = this.trafficManager.getAllManagedVehicles();
    for (let i = 0; i < vehicles.length; i++) {
      const v: IVehicleController = vehicles[i];
      if (sourceId && v.id === sourceId) continue;

      v.getPosition(this.scratchVehPos);
      const dist = this.scratchVehPos.distanceTo(position);
      if (dist <= radius) {
        const falloff = Math.max(0.2, 1 - dist / radius);
        this.scratchDir.subVectors(this.scratchVehPos, position);
        if (this.scratchDir.lengthSq() < 1e-6) {
          this.scratchDir.set(0, 1, 0);
        } else {
          this.scratchDir.normalize();
        }
        this.scratchDir.y = Math.max(this.scratchDir.y, 0) + 0.42;
        this.scratchDir.normalize();

        const impulseMag = Math.min(force, 15000) * falloff;
        this.scratchImpulse.copy(this.scratchDir).multiplyScalar(impulseMag);
        v.applyDamage(damage * falloff, this.scratchImpulse, position, byPlayer);
      }
    }

    // Crowd ragdoll (12m) & panic flee (65m)
    this.crowdManager.applyExplosionImpact(
      position,
      CROWD_BLAST_RADIUS,
      CROWD_BLAST_IMPULSE
    );

    // Camera trauma & bounded close-range player splash damage
    this.playerController.getPosition(this.scratchPlayerPos);
    const playerDist = this.scratchPlayerPos.distanceTo(position);
    const trauma = THREE.MathUtils.clamp((1 - playerDist / 75) * 0.75, 0.05, 0.75);
    this.cameraRig.addTrauma(trauma);

    if (this.playerController.mode === 'ON_FOOT' && playerDist < radius) {
      const rawSplash = Math.max(4, Math.round((1 - playerDist / radius) * 32));
      const maxSafeDamage = Math.max(0, this.playerController.health - 10);
      const applied = Math.min(rawSplash, maxSafeDamage);
      if (applied > 0) {
        this.playerController.applyDamage(applied);
      }
    }
  }

  update(dt: number, _alpha: number): void {
    if (this.disposed) return;

    // 1. Update transient PointLight decay
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      this.flashLight.intensity =
        FLASH_MAX_INTENSITY * (this.flashTimer / FLASH_DURATION_SEC);
    } else {
      this.flashLight.intensity = 0;
    }

    // 2. Process delayed 180ms chain-reaction explosions
    for (let i = 0; i < MAX_PENDING_CHAINS; i++) {
      const slot = this.pendingChains[i];
      if (!slot.active) continue;
      slot.delayRemaining -= dt;
      if (slot.delayRemaining <= 0) {
        slot.active = false;
        this.triggerExplosion(slot.pos, {
          radius: DEFAULT_BLAST_RADIUS,
          force: DEFAULT_BLAST_FORCE,
          damage: 290,
          byPlayer: slot.byPlayer,
          sourceId: slot.sourceId,
        });
      }
    }

    // 3. Periodically prune recycled vehicles from explodedVehicleIds
    this.pruneTimer += dt;
    if (this.pruneTimer >= 1.0) {
      this.pruneTimer = 0;
      for (const id of this.explodedVehicleIds) {
        const v = this.trafficManager.getVehicleById(id);
        if (!v || !v.isExploded) {
          this.explodedVehicleIds.delete(id);
        }
      }
    }

    // 4. Emit subtle smoke plumes from smoking/wrecked vehicles (~7 Hz)
    this.vehicleSmokeTimer += dt;
    if (this.vehicleSmokeTimer >= 0.14) {
      this.vehicleSmokeTimer = 0;
      const vehicles = this.trafficManager.getAllManagedVehicles();
      this.playerController.getPosition(this.scratchPlayerPos);
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        if (!v.isExploded && v.hp > v.maxHp * 0.45) continue;
        v.getPosition(this.scratchVehPos);
        const dx = this.scratchVehPos.x - this.scratchPlayerPos.x;
        const dz = this.scratchVehPos.z - this.scratchPlayerPos.z;
        if (dx * dx + dz * dz > 160 * 160) continue;

        const halfY = v.getHalfExtents()[1];
        this.spawnSmokePuff(
          this.scratchVehPos.x + (this.nextRand() - 0.5) * 0.5,
          this.scratchVehPos.y + halfY * 0.55,
          this.scratchVehPos.z + (this.nextRand() - 0.5) * 0.5,
          (this.nextRand() - 0.5) * 0.7,
          2.2 + this.nextRand() * 1.4,
          (this.nextRand() - 0.5) * 0.7,
          0.45,
          1.5,
          0.85,
          v.isExploded ? 0.18 : 0.42
        );
      }
    }

    // 5. Update Fireballs InstancedMesh
    let fireballCount = 0;
    for (let i = 0; i < MAX_FIREBALLS; i++) {
      const fb = this.fireballs[i];
      if (!fb.active) continue;
      fb.age += dt;
      if (fb.age >= fb.duration) {
        fb.active = false;
        continue;
      }

      const t = fb.age / fb.duration;
      const s = (0.25 + 0.95 * Math.sin(t * Math.PI * 0.85)) * fb.maxScale;
      this.scratchScale.set(s, s, s);
      this.scratchQuat.set(0, 0, 0, 1);
      this.scratchMat.compose(fb.pos, this.scratchQuat, this.scratchScale);
      this.fireballMesh.setMatrixAt(fireballCount, this.scratchMat);

      if (t < 0.35) {
        this.scratchColor.lerpColors(COLOR_FIRE_CORE, COLOR_FIRE_MID, t / 0.35);
      } else {
        this.scratchColor.lerpColors(
          COLOR_FIRE_MID,
          COLOR_FIRE_TAIL,
          (t - 0.35) / 0.65
        );
      }
      this.fireballMesh.setColorAt(fireballCount, this.scratchColor);
      fireballCount++;
    }

    this.fireballMesh.count = fireballCount;
    this.fireballMesh.visible = fireballCount > 0;
    if (fireballCount > 0) {
      this.fireballMesh.instanceMatrix.needsUpdate = true;
      if (this.fireballMesh.instanceColor) {
        this.fireballMesh.instanceColor.needsUpdate = true;
      }
    }

    // 6. Update Smoke InstancedMesh
    let smokeCount = 0;
    const drag = Math.max(0, 1 - 1.6 * dt);
    for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
      const puff = this.smokePuffs[i];
      if (!puff.active) continue;
      puff.age += dt;
      if (puff.age >= puff.duration) {
        puff.active = false;
        continue;
      }

      puff.vel.x *= drag;
      puff.vel.z *= drag;
      puff.vel.y = Math.max(0.8, puff.vel.y * (1 - 0.6 * dt));
      puff.pos.addScaledVector(puff.vel, dt);
      puff.rotY += puff.rotSpeed * dt;

      const t = puff.age / puff.duration;
      let scale = THREE.MathUtils.lerp(puff.startScale, puff.endScale, t);
      if (t > 0.75) {
        scale *= Math.max(0.01, (1 - t) / 0.25);
      }

      this.scratchScale.set(scale, scale, scale);
      this.scratchEuler.set(puff.rotY * 0.4, puff.rotY, 0);
      this.scratchQuat.setFromEuler(this.scratchEuler);
      this.scratchMat.compose(puff.pos, this.scratchQuat, this.scratchScale);
      this.smokeMesh.setMatrixAt(smokeCount, this.scratchMat);

      this.scratchColor.setRGB(puff.shade, puff.shade, puff.shade);
      this.smokeMesh.setColorAt(smokeCount, this.scratchColor);
      smokeCount++;
    }

    this.smokeMesh.count = smokeCount;
    this.smokeMesh.visible = smokeCount > 0;
    if (smokeCount > 0) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      if (this.smokeMesh.instanceColor) {
        this.smokeMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.unsubVehicleExploded) {
      this.unsubVehicleExploded();
      this.unsubVehicleExploded = null;
    }

    this.engine.scene.remove(this.fireballMesh);
    this.fireballGeom.dispose();
    this.fireballMat.dispose();

    this.engine.scene.remove(this.smokeMesh);
    this.smokeGeom.dispose();
    this.smokeMat.dispose();

    this.engine.scene.remove(this.flashLight);
  }

  private spawnFireball(
    x: number,
    y: number,
    z: number,
    maxScale: number,
    duration: number
  ): void {
    const slot = this.fireballs[this.fireballCursor];
    this.fireballCursor = (this.fireballCursor + 1) % MAX_FIREBALLS;
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.maxScale = maxScale;
    slot.pos.set(x, y, z);
  }

  private spawnSmokePuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    startScale: number,
    endScale: number,
    duration: number,
    shade: number
  ): void {
    const slot = this.smokePuffs[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE_PUFFS;
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.rotY = this.nextRand() * Math.PI * 2;
    slot.rotSpeed = (this.nextRand() - 0.5) * 3.0;
    slot.shade = shade;
    slot.pos.set(x, y, z);
    slot.vel.set(vx, vy, vz);
  }

  private enqueueChainExplosion(
    x: number,
    y: number,
    z: number,
    byPlayer: boolean,
    sourceId: string
  ): void {
    const slot = this.pendingChains[this.chainCursor];
    this.chainCursor = (this.chainCursor + 1) % MAX_PENDING_CHAINS;
    slot.active = true;
    slot.delayRemaining = CHAIN_DELAY_SEC;
    slot.byPlayer = byPlayer;
    slot.sourceId = sourceId;
    slot.pos.set(x, y, z);
  }

  private nextRand(): number {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 0x100000000;
  }
}
