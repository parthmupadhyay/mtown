import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { IEngine, TimeOfDay, VehicleArchetype } from '../core/types';
import { VEHICLE_DEFINITIONS } from './VehicleDefinitions';
import type { VehicleController } from './VehicleController';

const ARCHETYPES: readonly VehicleArchetype[] = [
  'taxi',
  'bus',
  'rickshaw',
  'sedan',
  'police',
];

const WHITE = new THREE.Color(0xffffff);
const CHARRED = new THREE.Color(0x262626);
const SIREN_RED = new THREE.Color(0xff1744);
const SIREN_BLUE = new THREE.Color(0x2979ff);
const UP_Y = new THREE.Vector3(0, 1, 0);

function makeColoredBox(
  w: number,
  h: number,
  d: number,
  tx: number,
  ty: number,
  tz: number,
  hexColor: number
): THREE.BufferGeometry {
  const indexed = new THREE.BoxGeometry(w, h, d);
  indexed.translate(tx, ty, tz);
  const geom = indexed.toNonIndexed();
  indexed.dispose();

  const posAttr = geom.getAttribute('position');
  const vertCount = posAttr.count;
  const colors = new Float32Array(vertCount * 3);
  const c = new THREE.Color(hexColor);
  for (let i = 0; i < vertCount; i++) {
    const idx = i * 3;
    colors[idx] = c.r;
    colors[idx + 1] = c.g;
    colors[idx + 2] = c.b;
  }
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geom;
}

function buildArchetypeBodyGeometry(
  archetype: VehicleArchetype
): THREE.BufferGeometry {
  const [w, h, l] = VEHICLE_DEFINITIONS[archetype].dimensions;
  const parts: THREE.BufferGeometry[] = [];

  switch (archetype) {
    case 'taxi': {
      // Kaali-Peeli: black lower body + yellow roof/cabin + dark windshield band
      parts.push(makeColoredBox(w, h * 0.48, l, 0, -h * 0.14, 0, 0x18181b));
      parts.push(
        makeColoredBox(
          w * 0.88,
          h * 0.38,
          l * 0.56,
          0,
          h * 0.28,
          0.12,
          0xfacc15
        )
      );
      parts.push(
        makeColoredBox(
          w * 0.90,
          h * 0.22,
          l * 0.50,
          0,
          h * 0.24,
          0.12,
          0x1e293b
        )
      );
      break;
    }
    case 'bus': {
      // BEST Double-Decker: red lower deck + cream divider stripe + red upper deck + dark window bands
      parts.push(makeColoredBox(w, h * 0.42, l, 0, -h * 0.22, 0, 0xd32f2f));
      parts.push(
        makeColoredBox(w * 1.01, h * 0.08, l * 1.005, 0, 0.0, 0, 0xf5f5f4)
      );
      parts.push(makeColoredBox(w, h * 0.44, l * 0.98, 0, h * 0.26, 0, 0xd32f2f));
      parts.push(
        makeColoredBox(
          w * 1.01,
          h * 0.18,
          l * 0.92,
          0,
          h * 0.28,
          -0.05,
          0x1e293b
        )
      );
      parts.push(
        makeColoredBox(
          w * 1.01,
          h * 0.16,
          l * 0.90,
          0,
          -h * 0.14,
          -0.05,
          0x1e293b
        )
      );
      break;
    }
    case 'rickshaw': {
      // Auto-Rickshaw: yellow lower hood/fender + green side panels + black canopy top
      parts.push(
        makeColoredBox(w * 0.94, h * 0.36, l * 0.88, 0, -h * 0.22, 0.08, 0xeab308)
      );
      parts.push(
        makeColoredBox(w * 0.96, h * 0.22, l * 0.62, 0, -h * 0.05, 0.24, 0x16a34a)
      );
      parts.push(
        makeColoredBox(w * 0.92, h * 0.44, l * 0.68, 0, h * 0.24, 0.18, 0x1a1a1a)
      );
      // Front cowling
      parts.push(
        makeColoredBox(
          w * 0.56,
          h * 0.44,
          l * 0.34,
          0,
          -h * 0.14,
          -l * 0.32,
          0xeab308
        )
      );
      break;
    }
    case 'sedan': {
      // Civilian Sedan: white-tinted body shell (colored via instanceColor) + dark glass cabin
      parts.push(makeColoredBox(w, h * 0.46, l, 0, -h * 0.14, 0, 0xffffff));
      parts.push(
        makeColoredBox(
          w * 0.86,
          h * 0.36,
          l * 0.54,
          0,
          h * 0.26,
          0.12,
          0xffffff
        )
      );
      parts.push(
        makeColoredBox(
          w * 0.88,
          h * 0.20,
          l * 0.48,
          0,
          h * 0.22,
          0.12,
          0x1e293b
        )
      );
      break;
    }
    case 'police': {
      // Mumbai Police Jeep: white lower + navy hood/stripe + white cabin
      parts.push(makeColoredBox(w, h * 0.46, l, 0, -h * 0.16, 0, 0xf8fafc));
      parts.push(
        makeColoredBox(w * 1.01, h * 0.14, l * 0.98, 0, -h * 0.04, 0, 0x1e3a8a)
      );
      parts.push(
        makeColoredBox(
          w * 0.88,
          h * 0.40,
          l * 0.62,
          0,
          h * 0.26,
          0.14,
          0xf8fafc
        )
      );
      parts.push(
        makeColoredBox(
          w * 0.90,
          h * 0.22,
          l * 0.54,
          0,
          h * 0.22,
          0.14,
          0x1e293b
        )
      );
      break;
    }
  }

  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) {
    parts[i].dispose();
  }
  if (!merged) {
    return makeColoredBox(w, h * 0.7, l, 0, 0, 0, 0xffffff);
  }
  merged.computeBoundingSphere();
  return merged;
}

export class VehicleInstancer {
  private readonly engine: IEngine;
  private readonly maxVehicles: number;
  private readonly maxWheels: number;
  private readonly maxPoliceLightbars: number;

  private readonly bodyMaterial: THREE.MeshStandardMaterial;
  private readonly wheelMaterial: THREE.MeshStandardMaterial;
  private readonly lightbarMaterial: THREE.MeshBasicMaterial;

  private readonly bodyMeshes: Record<VehicleArchetype, THREE.InstancedMesh>;
  private readonly bodyCounts: Record<VehicleArchetype, number>;
  private readonly wheelMesh: THREE.InstancedMesh;
  private readonly headlightLensMesh: THREE.InstancedMesh;
  private readonly headlightBeamMesh: THREE.InstancedMesh;
  private readonly policeLightbarMesh: THREE.InstancedMesh;

  // Zero-allocation scratch objects
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchOffset = new THREE.Vector3();
  private readonly scratchColor = new THREE.Color();
  private readonly scratchForward = new THREE.Vector3();
  private readonly scratchYawQuat = new THREE.Quaternion();

  private disposed = false;

  constructor(engine: IEngine, maxVehicles = 64) {
    this.engine = engine;
    this.maxVehicles = maxVehicles;
    this.maxWheels = maxVehicles * 4;
    this.maxPoliceLightbars = 24;

    this.bodyMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.25,
    });

    this.wheelMaterial = new THREE.MeshStandardMaterial({
      color: 0x1f2937,
      roughness: 0.85,
      metalness: 0.1,
    });

    this.lightbarMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });

    const bodies = {} as Record<VehicleArchetype, THREE.InstancedMesh>;
    const counts = {} as Record<VehicleArchetype, number>;
    for (let i = 0; i < ARCHETYPES.length; i++) {
      const arch = ARCHETYPES[i];
      const geom = buildArchetypeBodyGeometry(arch);
      const mesh = new THREE.InstancedMesh(
        geom,
        this.bodyMaterial,
        this.maxVehicles
      );
      mesh.name = `instanced_vehicle_${arch}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let j = 0; j < this.maxVehicles; j++) {
        mesh.setColorAt(j, WHITE);
      }
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
      mesh.count = 0;
      mesh.visible = false;
      engine.scene.add(mesh);
      bodies[arch] = mesh;
      counts[arch] = 0;
    }
    this.bodyMeshes = bodies;
    this.bodyCounts = counts;

    // 1 Shared Wheel InstancedMesh (axis along local +X via rotateZ(PI/2))
    const wheelGeom = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
    wheelGeom.rotateZ(Math.PI / 2);
    this.wheelMesh = new THREE.InstancedMesh(
      wheelGeom,
      this.wheelMaterial,
      this.maxWheels
    );
    this.wheelMesh.name = 'instanced_vehicle_wheels';
    this.wheelMesh.castShadow = false;
    this.wheelMesh.receiveShadow = false;
    this.wheelMesh.frustumCulled = false;
    this.wheelMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wheelMesh.count = 0;
    this.wheelMesh.visible = false;
    engine.scene.add(this.wheelMesh);

    // 1 Shared Headlight Emissive Lens InstancedMesh
    const lensGeom = new THREE.BoxGeometry(0.24, 0.14, 0.06);
    this.headlightLensMesh = new THREE.InstancedMesh(
      lensGeom,
      engine.materials.vehicleHeadlight,
      this.maxVehicles * 2
    );
    this.headlightLensMesh.name = 'instanced_vehicle_headlight_lenses';
    this.headlightLensMesh.castShadow = false;
    this.headlightLensMesh.receiveShadow = false;
    this.headlightLensMesh.frustumCulled = false;
    this.headlightLensMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.headlightLensMesh.count = 0;
    this.headlightLensMesh.visible = false;
    engine.scene.add(this.headlightLensMesh);

    // 1 Shared Headlight Ground-Cone InstancedMesh
    const beamGeom = new THREE.PlaneGeometry(3.0, 12.0);
    beamGeom.rotateX(-Math.PI / 2);
    beamGeom.translate(0, 0, -6.0);
    this.headlightBeamMesh = new THREE.InstancedMesh(
      beamGeom,
      engine.materials.vehicleHeadlightBeam,
      this.maxVehicles
    );
    this.headlightBeamMesh.name = 'instanced_vehicle_headlight_beams';
    this.headlightBeamMesh.castShadow = false;
    this.headlightBeamMesh.receiveShadow = false;
    this.headlightBeamMesh.frustumCulled = false;
    this.headlightBeamMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.headlightBeamMesh.count = 0;
    this.headlightBeamMesh.visible = false;
    engine.scene.add(this.headlightBeamMesh);

    // 1 Police Alternating Red/Blue Lightbar InstancedMesh
    const lightbarGeom = new THREE.BoxGeometry(0.38, 0.14, 0.24);
    this.policeLightbarMesh = new THREE.InstancedMesh(
      lightbarGeom,
      this.lightbarMaterial,
      this.maxPoliceLightbars * 2
    );
    this.policeLightbarMesh.name = 'instanced_police_lightbars';
    this.policeLightbarMesh.castShadow = false;
    this.policeLightbarMesh.receiveShadow = false;
    this.policeLightbarMesh.frustumCulled = false;
    this.policeLightbarMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let j = 0; j < this.maxPoliceLightbars * 2; j++) {
      this.policeLightbarMesh.setColorAt(j, j % 2 === 0 ? SIREN_RED : SIREN_BLUE);
    }
    if (this.policeLightbarMesh.instanceColor) {
      this.policeLightbarMesh.instanceColor.needsUpdate = true;
    }
    this.policeLightbarMesh.count = 0;
    this.policeLightbarMesh.visible = false;
    engine.scene.add(this.policeLightbarMesh);
  }

  sync(
    vehicles: ReadonlyArray<VehicleController>,
    timeOfDay: TimeOfDay,
    elapsedSec: number
  ): void {
    if (this.disposed) return;

    for (let i = 0; i < ARCHETYPES.length; i++) {
      this.bodyCounts[ARCHETYPES[i]] = 0;
    }

    let wheelIdx = 0;
    let lensIdx = 0;
    let beamIdx = 0;
    let lightbarIdx = 0;

    const showBeams = timeOfDay !== 'DAY';
    const sirenPhase = Math.floor(elapsedSec * 6) % 2;

    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];

      // Player vehicle and external .glb overrides render directly
      if (v.isPlayerControlled || !v.asset.isProceduralFallback) {
        v.asset.group.visible = true;
        continue;
      }

      v.asset.group.visible = false;

      const arch = v.archetype;
      const bodySlot = this.bodyCounts[arch];
      if (bodySlot >= this.maxVehicles) continue;

      v.getPosition(this.scratchPos);
      v.getQuaternion(this.scratchQuat);
      this.scratchScale.set(1, 1, 1);
      this.scratchMat.compose(
        this.scratchPos,
        this.scratchQuat,
        this.scratchScale
      );

      const bodyMesh = this.bodyMeshes[arch];
      bodyMesh.setMatrixAt(bodySlot, this.scratchMat);
      if (v.isExploded) {
        bodyMesh.setColorAt(bodySlot, CHARRED);
      } else if (arch === 'sedan') {
        this.scratchColor.setHex(v.tintColorHex);
        bodyMesh.setColorAt(bodySlot, this.scratchColor);
      } else {
        bodyMesh.setColorAt(bodySlot, WHITE);
      }
      this.bodyCounts[arch] = bodySlot + 1;

      const def = v.definition;
      const [w, h, l] = def.dimensions;

      // Sync wheels into shared wheel InstancedMesh
      for (let wi = 0; wi < v.wheelCount; wi++) {
        if (wheelIdx >= this.maxWheels) break;
        const wp = v.getWheelWorldPositionAt(wi);
        const wq = v.getWheelWorldQuaternionAt(wi);
        this.scratchPos.set(wp[0], wp[1], wp[2]);
        this.scratchQuat.set(wq[0], wq[1], wq[2], wq[3]);
        this.scratchScale.set(
          def.wheelWidth,
          def.wheelRadius * 2,
          def.wheelRadius * 2
        );
        this.scratchMat.compose(
          this.scratchPos,
          this.scratchQuat,
          this.scratchScale
        );
        this.wheelMesh.setMatrixAt(wheelIdx, this.scratchMat);
        wheelIdx++;
      }

      // Restore chassis pos/quat for bumper/roof attachments
      v.getPosition(this.scratchPos);
      v.getQuaternion(this.scratchQuat);
      this.scratchScale.set(1, 1, 1);

      if (!v.isExploded) {
        // Headlight lenses
        if (arch === 'rickshaw') {
          if (lensIdx < this.maxVehicles * 2) {
            this.scratchOffset
              .set(0, -h * 0.10, -(l * 0.5) - 0.01)
              .applyQuaternion(this.scratchQuat)
              .add(this.scratchPos);
            this.scratchMat.compose(
              this.scratchOffset,
              this.scratchQuat,
              this.scratchScale
            );
            this.headlightLensMesh.setMatrixAt(lensIdx++, this.scratchMat);
          }
        } else {
          const xOff = w * 0.32;
          for (let side = -1; side <= 1; side += 2) {
            if (lensIdx >= this.maxVehicles * 2) break;
            this.scratchOffset
              .set(side * xOff, -h * 0.12, -(l * 0.5) - 0.01)
              .applyQuaternion(this.scratchQuat)
              .add(this.scratchPos);
            this.scratchMat.compose(
              this.scratchOffset,
              this.scratchQuat,
              this.scratchScale
            );
            this.headlightLensMesh.setMatrixAt(lensIdx++, this.scratchMat);
          }
        }

        // Ground-projected headlight beam cone (0 draw calls in DAY)
        if (showBeams && beamIdx < this.maxVehicles) {
          this.scratchForward
            .set(0, 0, -1)
            .applyQuaternion(this.scratchQuat);
          const yaw = Math.atan2(
            -this.scratchForward.x,
            -this.scratchForward.z
          );
          this.scratchYawQuat.setFromAxisAngle(UP_Y, yaw);
          this.scratchOffset
            .set(0, 0, -(l * 0.5))
            .applyQuaternion(this.scratchYawQuat)
            .add(this.scratchPos);
          this.scratchOffset.y = Math.max(
            0.04,
            this.scratchPos.y - h * 0.45
          );
          this.scratchMat.compose(
            this.scratchOffset,
            this.scratchYawQuat,
            this.scratchScale
          );
          this.headlightBeamMesh.setMatrixAt(beamIdx++, this.scratchMat);
        }

        // Police flashing red/blue lightbar pods
        if (
          arch === 'police' &&
          lightbarIdx + 1 < this.maxPoliceLightbars * 2
        ) {
          const leftColor = sirenPhase === 0 ? SIREN_RED : SIREN_BLUE;
          const rightColor = sirenPhase === 0 ? SIREN_BLUE : SIREN_RED;

          this.scratchOffset
            .set(-0.26, h * 0.5 + 0.07, -0.10)
            .applyQuaternion(this.scratchQuat)
            .add(this.scratchPos);
          this.scratchMat.compose(
            this.scratchOffset,
            this.scratchQuat,
            this.scratchScale
          );
          this.policeLightbarMesh.setMatrixAt(lightbarIdx, this.scratchMat);
          this.policeLightbarMesh.setColorAt(lightbarIdx, leftColor);
          lightbarIdx++;

          this.scratchOffset
            .set(0.26, h * 0.5 + 0.07, -0.10)
            .applyQuaternion(this.scratchQuat)
            .add(this.scratchPos);
          this.scratchMat.compose(
            this.scratchOffset,
            this.scratchQuat,
            this.scratchScale
          );
          this.policeLightbarMesh.setMatrixAt(lightbarIdx, this.scratchMat);
          this.policeLightbarMesh.setColorAt(lightbarIdx, rightColor);
          lightbarIdx++;
        }
      }
    }

    for (let i = 0; i < ARCHETYPES.length; i++) {
      const arch = ARCHETYPES[i];
      const count = this.bodyCounts[arch];
      const mesh = this.bodyMeshes[arch];
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }

    this.wheelMesh.count = wheelIdx;
    this.wheelMesh.visible = wheelIdx > 0;
    if (wheelIdx > 0) {
      this.wheelMesh.instanceMatrix.needsUpdate = true;
    }

    this.headlightLensMesh.count = lensIdx;
    this.headlightLensMesh.visible = lensIdx > 0;
    if (lensIdx > 0) {
      this.headlightLensMesh.instanceMatrix.needsUpdate = true;
    }

    this.headlightBeamMesh.count = beamIdx;
    this.headlightBeamMesh.visible = beamIdx > 0;
    if (beamIdx > 0) {
      this.headlightBeamMesh.instanceMatrix.needsUpdate = true;
    }

    this.policeLightbarMesh.count = lightbarIdx;
    this.policeLightbarMesh.visible = lightbarIdx > 0;
    if (lightbarIdx > 0) {
      this.policeLightbarMesh.instanceMatrix.needsUpdate = true;
      if (this.policeLightbarMesh.instanceColor) {
        this.policeLightbarMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (let i = 0; i < ARCHETYPES.length; i++) {
      const mesh = this.bodyMeshes[ARCHETYPES[i]];
      this.engine.scene.remove(mesh);
      mesh.geometry.dispose();
    }

    this.engine.scene.remove(this.wheelMesh);
    this.wheelMesh.geometry.dispose();

    this.engine.scene.remove(this.headlightLensMesh);
    this.headlightLensMesh.geometry.dispose();

    this.engine.scene.remove(this.headlightBeamMesh);
    this.headlightBeamMesh.geometry.dispose();

    this.engine.scene.remove(this.policeLightbarMesh);
    this.policeLightbarMesh.geometry.dispose();

    this.bodyMaterial.dispose();
    this.wheelMaterial.dispose();
    this.lightbarMaterial.dispose();
  }
}
