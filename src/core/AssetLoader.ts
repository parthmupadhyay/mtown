import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AVAILABLE_MODELS } from 'virtual:model-manifest';
import type {
  AssetStatus,
  IAssetLoader,
  LoadedCharacterAsset,
  LoadedVehicleAsset,
  ModelsManifestData,
  SharedWorldMaterials,
  VehicleArchetype,
  VehicleTintConfig,
} from './types';

const GLB_MAGIC_LE = 0x46546c67; // 'glTF' in little-endian uint32
const EXPECTED_MODEL_KEYS = [
  'taxi',
  'bus',
  'rickshaw',
  'police',
  'sedan',
  'human',
] as const;

interface ProceduralBoxSpec {
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  role: 'primary' | 'secondary' | 'accent' | 'glass' | 'chrome' | 'red' | 'blue' | 'dark';
}

interface ProceduralVehicleBlueprint {
  defaultTint: Required<VehicleTintConfig>;
  wheelRadius: number;
  wheelWidth: number;
  wheelPositions: Array<[number, number, number]>;
  headlights: Array<{ w: number; h: number; d: number; x: number; y: number; z: number }>;
  parts: ProceduralBoxSpec[];
}

const VEHICLE_BLUEPRINTS: Record<VehicleArchetype, ProceduralVehicleBlueprint> = {
  taxi: {
    defaultTint: {
      primaryColor: 0x18181b,
      secondaryColor: 0xfacc15,
      accentColor: 0xfef08a,
    },
    wheelRadius: 0.34,
    wheelWidth: 0.22,
    wheelPositions: [
      [-0.8, -0.34, -1.25],
      [0.8, -0.34, -1.25],
      [-0.8, -0.34, 1.25],
      [0.8, -0.34, 1.25],
    ],
    headlights: [
      { w: 0.24, h: 0.16, d: 0.08, x: -0.62, y: -0.02, z: -2.01 },
      { w: 0.24, h: 0.16, d: 0.08, x: 0.62, y: -0.02, z: -2.01 },
    ],
    parts: [
      { w: 1.75, h: 0.56, d: 4.0, x: 0, y: -0.08, z: 0, role: 'primary' },
      { w: 1.56, h: 0.5, d: 2.0, x: 0, y: 0.45, z: 0.15, role: 'glass' },
      { w: 1.54, h: 0.12, d: 1.96, x: 0, y: 0.74, z: 0.15, role: 'secondary' },
      { w: 0.42, h: 0.14, d: 0.2, x: 0, y: 0.86, z: -0.35, role: 'accent' },
      { w: 1.78, h: 0.15, d: 0.14, x: 0, y: -0.26, z: -2.0, role: 'chrome' },
      { w: 1.78, h: 0.15, d: 0.14, x: 0, y: -0.26, z: 2.0, role: 'chrome' },
    ],
  },
  bus: {
    defaultTint: {
      primaryColor: 0xd32f2f,
      secondaryColor: 0xf5f5f4,
      accentColor: 0x1e293b,
    },
    wheelRadius: 0.52,
    wheelWidth: 0.32,
    wheelPositions: [
      [-1.12, -1.48, -2.9],
      [1.12, -1.48, -2.9],
      [-1.12, -1.48, 2.9],
      [1.12, -1.48, 2.9],
    ],
    headlights: [
      { w: 0.3, h: 0.22, d: 0.08, x: -0.85, y: -1.1, z: -4.61 },
      { w: 0.3, h: 0.22, d: 0.08, x: 0.85, y: -1.1, z: -4.61 },
    ],
    parts: [
      { w: 2.45, h: 1.65, d: 9.2, x: 0, y: -0.6, z: 0, role: 'primary' },
      { w: 2.47, h: 0.22, d: 9.22, x: 0, y: 0.25, z: 0, role: 'secondary' },
      { w: 2.42, h: 1.65, d: 9.1, x: 0, y: 1.15, z: 0, role: 'primary' },
      { w: 2.46, h: 0.62, d: 8.5, x: 0, y: -0.18, z: 0, role: 'accent' },
      { w: 2.44, h: 0.62, d: 8.5, x: 0, y: 1.28, z: 0, role: 'accent' },
      { w: 2.36, h: 0.12, d: 9.0, x: 0, y: 2.02, z: 0, role: 'secondary' },
    ],
  },
  rickshaw: {
    defaultTint: {
      primaryColor: 0x1a1a1a,
      secondaryColor: 0xeab308,
      accentColor: 0x16a34a,
    },
    wheelRadius: 0.26,
    wheelWidth: 0.16,
    wheelPositions: [
      [0, -0.52, -0.95],
      [-0.62, -0.52, 0.85],
      [0.62, -0.52, 0.85],
    ],
    headlights: [{ w: 0.22, h: 0.18, d: 0.08, x: 0, y: -0.05, z: -1.32 }],
    parts: [
      { w: 1.3, h: 0.45, d: 2.2, x: 0, y: -0.25, z: 0.15, role: 'primary' },
      { w: 0.62, h: 0.52, d: 0.72, x: 0, y: -0.2, z: -0.95, role: 'secondary' },
      { w: 1.12, h: 0.56, d: 0.12, x: 0, y: 0.3, z: -0.68, role: 'glass' },
      { w: 1.28, h: 0.68, d: 1.8, x: 0, y: 0.36, z: 0.28, role: 'primary' },
      { w: 1.3, h: 0.22, d: 1.82, x: 0, y: 0.56, z: 0.28, role: 'secondary' },
      { w: 1.32, h: 0.2, d: 1.5, x: 0, y: -0.18, z: 0.3, role: 'accent' },
    ],
  },
  police: {
    defaultTint: {
      primaryColor: 0x1e3a8a,
      secondaryColor: 0xf8fafc,
      accentColor: 0xfacc15,
    },
    wheelRadius: 0.38,
    wheelWidth: 0.25,
    wheelPositions: [
      [-0.84, -0.44, -1.4],
      [0.84, -0.44, -1.4],
      [-0.84, -0.44, 1.4],
      [0.84, -0.44, 1.4],
    ],
    headlights: [
      { w: 0.26, h: 0.18, d: 0.08, x: -0.66, y: -0.02, z: -2.21 },
      { w: 0.26, h: 0.18, d: 0.08, x: 0.66, y: -0.02, z: -2.21 },
    ],
    parts: [
      { w: 1.85, h: 0.68, d: 4.4, x: 0, y: -0.1, z: 0, role: 'primary' },
      { w: 1.87, h: 0.18, d: 4.42, x: 0, y: 0.08, z: 0, role: 'secondary' },
      { w: 1.74, h: 0.66, d: 2.55, x: 0, y: 0.54, z: 0.42, role: 'glass' },
      { w: 1.76, h: 0.12, d: 2.58, x: 0, y: 0.9, z: 0.42, role: 'secondary' },
      { w: 1.1, h: 0.1, d: 0.26, x: 0, y: 1.0, z: 0.05, role: 'dark' },
      { w: 0.45, h: 0.12, d: 0.22, x: -0.3, y: 1.04, z: 0.05, role: 'red' },
      { w: 0.45, h: 0.12, d: 0.22, x: 0.3, y: 1.04, z: 0.05, role: 'blue' },
    ],
  },
  sedan: {
    defaultTint: {
      primaryColor: 0x64748b,
      secondaryColor: 0x1e293b,
      accentColor: 0xcbd5e1,
    },
    wheelRadius: 0.34,
    wheelWidth: 0.22,
    wheelPositions: [
      [-0.82, -0.34, -1.35],
      [0.82, -0.34, -1.35],
      [-0.82, -0.34, 1.35],
      [0.82, -0.34, 1.35],
    ],
    headlights: [
      { w: 0.26, h: 0.15, d: 0.08, x: -0.64, y: -0.02, z: -2.16 },
      { w: 0.26, h: 0.15, d: 0.08, x: 0.64, y: -0.02, z: -2.16 },
    ],
    parts: [
      { w: 1.8, h: 0.55, d: 4.3, x: 0, y: -0.08, z: 0, role: 'primary' },
      { w: 1.54, h: 0.5, d: 2.1, x: 0, y: 0.44, z: 0.15, role: 'secondary' },
      { w: 1.5, h: 0.1, d: 1.9, x: 0, y: 0.72, z: 0.15, role: 'primary' },
      { w: 1.82, h: 0.14, d: 0.16, x: 0, y: -0.25, z: -2.15, role: 'accent' },
      { w: 1.82, h: 0.14, d: 0.16, x: 0, y: -0.25, z: 2.15, role: 'accent' },
    ],
  },
};

export class AssetLoader implements IAssetLoader {
  private readonly gltfLoader = new GLTFLoader();
  private readonly loadedGltfs = new Map<string, GLTF>();
  private readonly loadedGlbSet = new Set<string>();
  private readonly proceduralFallbackSet = new Set<string>();

  private readonly headlightMaterial: THREE.MeshStandardMaterial;
  private readonly proceduralBodyMaterial: THREE.MeshStandardMaterial;
  private readonly proceduralWheelMaterial: THREE.MeshStandardMaterial;
  private readonly proceduralCharacterMaterial: THREE.MeshStandardMaterial;

  private readonly wheelGeometryCache = new Map<string, THREE.BufferGeometry>();
  private readonly headlightGeometryCache = new Map<string, THREE.BufferGeometry>();
  private readonly scratchColor = new THREE.Color();

  private preloadPromise: Promise<void> | null = null;

  constructor(materials?: Pick<SharedWorldMaterials, 'vehicleHeadlight'>) {
    this.headlightMaterial =
      materials?.vehicleHeadlight ??
      new THREE.MeshStandardMaterial({
        color: 0xfff8dc,
        emissive: 0xfff3b0,
        emissiveIntensity: 0.05,
        roughness: 0.2,
        metalness: 0.1,
      });

    this.proceduralBodyMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.2,
    });

    this.proceduralWheelMaterial = new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.85,
      metalness: 0.1,
    });

    this.proceduralCharacterMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.05,
    });
  }

  async preloadAll(): Promise<void> {
    if (this.preloadPromise) {
      return this.preloadPromise;
    }
    this.preloadPromise = this.preloadAllInternal();
    await this.preloadPromise;
  }

  createVehicle(
    archetype: VehicleArchetype,
    tint?: Partial<VehicleTintConfig>
  ): LoadedVehicleAsset {
    const gltf = this.loadedGltfs.get(archetype);
    if (gltf) {
      return this.instantiateGltfVehicle(archetype, gltf, tint);
    }

    this.proceduralFallbackSet.add(archetype);
    return this.createProceduralVehicle(archetype, tint);
  }

  createCharacter(tintColor = 0x2563eb): LoadedCharacterAsset {
    const gltf = this.loadedGltfs.get('human');
    if (gltf) {
      return this.instantiateGltfCharacter(gltf, tintColor);
    }

    this.proceduralFallbackSet.add('human');
    return this.createProceduralCharacter(tintColor);
  }

  getAssetStatus(): AssetStatus {
    return {
      loadedGlb: Array.from(this.loadedGlbSet),
      proceduralFallbacks: Array.from(this.proceduralFallbackSet),
    };
  }

  dispose(): void {
    for (const geom of this.wheelGeometryCache.values()) {
      geom.dispose();
    }
    this.wheelGeometryCache.clear();

    for (const geom of this.headlightGeometryCache.values()) {
      geom.dispose();
    }
    this.headlightGeometryCache.clear();

    this.proceduralBodyMaterial.dispose();
    this.proceduralWheelMaterial.dispose();
    this.proceduralCharacterMaterial.dispose();
  }

  private async preloadAllInternal(): Promise<void> {
    const candidateFiles = new Set<string>(AVAILABLE_MODELS);

    try {
      const res = await fetch('/models/manifest.json');
      if (res.ok) {
        const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
        if (!contentType.includes('text/html')) {
          const manifest = (await res.json()) as Partial<ModelsManifestData>;
          if (Array.isArray(manifest.models)) {
            for (const entry of manifest.models) {
              if (typeof entry === 'string' && entry.toLowerCase().endsWith('.glb')) {
                candidateFiles.add(entry);
              }
            }
          }
        }
      }
    } catch {
      // Manifest absent or unreachable; fall back cleanly to procedural assets.
    }

    const loadTasks: Promise<void>[] = [];
    for (const filename of candidateFiles) {
      loadTasks.push(this.tryLoadGlb(filename));
    }
    await Promise.all(loadTasks);

    for (const key of EXPECTED_MODEL_KEYS) {
      if (!this.loadedGltfs.has(key)) {
        this.proceduralFallbackSet.add(key);
      }
    }
  }

  private async tryLoadGlb(filename: string): Promise<void> {
    const cleanName = filename.replace(/^\/+/, '');
    if (!cleanName.toLowerCase().endsWith('.glb')) {
      return;
    }

    try {
      const res = await fetch(`/models/${cleanName}`);
      if (!res.ok) {
        return;
      }

      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('text/html')) {
        return;
      }

      const buffer = await res.arrayBuffer();
      if (buffer.byteLength < 12) {
        return;
      }

      const magic = new DataView(buffer).getUint32(0, true);
      if (magic !== GLB_MAGIC_LE) {
        return;
      }

      const gltf = await this.gltfLoader.parseAsync(buffer, '/models/');
      const key = cleanName.replace(/\.glb$/i, '').toLowerCase();
      this.loadedGltfs.set(key, gltf);
      this.loadedGlbSet.add(cleanName);
    } catch {
      // Corrupt or unparseable .glb falls back to procedural generation cleanly.
    }
  }

  private instantiateGltfVehicle(
    archetype: VehicleArchetype,
    gltf: GLTF,
    tint?: Partial<VehicleTintConfig>
  ): LoadedVehicleAsset {
    const blueprint = VEHICLE_BLUEPRINTS[archetype];
    const group = gltf.scene.clone(true);
    group.name = `vehicle_${archetype}`;

    const wheels: THREE.Object3D[] = [];
    const headlightMeshes: THREE.Object3D[] = [];
    let bodyMesh: THREE.Object3D | null = null;

    group.traverse((obj) => {
      const lowerName = obj.name.toLowerCase();
      if (lowerName.includes('wheel')) {
        wheels.push(obj);
      } else if (lowerName.includes('headlight')) {
        headlightMeshes.push(obj);
        if (obj instanceof THREE.Mesh) {
          obj.material = this.headlightMaterial;
        }
      } else if (!bodyMesh && (lowerName.includes('body') || lowerName.includes('chassis'))) {
        bodyMesh = obj;
      }

      if (obj instanceof THREE.Mesh) {
        obj.castShadow = !lowerName.includes('wheel') && !lowerName.includes('headlight');
        obj.receiveShadow = true;

        if (tint && !lowerName.includes('headlight') && !lowerName.includes('wheel')) {
          this.applyTintToMesh(obj, lowerName, tint);
        }
      }
    });

    wheels.sort((a, b) => a.name.localeCompare(b.name));

    const expectedWheels = blueprint.wheelPositions.length;
    if (wheels.length !== expectedWheels) {
      wheels.length = 0;
      const wheelGeom = this.getOrCreateWheelGeometry(
        blueprint.wheelRadius,
        blueprint.wheelWidth
      );
      for (let i = 0; i < expectedWheels; i++) {
        const [wx, wy, wz] = blueprint.wheelPositions[i];
        const wheel = new THREE.Mesh(wheelGeom, this.proceduralWheelMaterial);
        wheel.name = `wheel_${i}`;
        wheel.position.set(wx, wy, wz);
        wheel.castShadow = false;
        wheel.receiveShadow = true;
        group.add(wheel);
        wheels.push(wheel);
      }
    }

    return {
      group,
      bodyMesh: bodyMesh ?? group,
      wheels,
      headlightMeshes,
      isProceduralFallback: false,
    };
  }

  private instantiateGltfCharacter(gltf: GLTF, tintColor: number): LoadedCharacterAsset {
    const cloned = SkeletonUtils.clone(gltf.scene);
    const group =
      cloned instanceof THREE.Group ? cloned : new THREE.Group().add(cloned);

    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const lowerName = obj.name.toLowerCase();
        if (
          lowerName.includes('torso') ||
          lowerName.includes('shirt') ||
          lowerName.includes('body')
        ) {
          this.applyTintToMesh(obj, lowerName, { primaryColor: tintColor });
        }
      }
    });

    const mixer = new THREE.AnimationMixer(group);
    const clips: Record<string, THREE.AnimationAction> = {};
    for (let i = 0; i < gltf.animations.length; i++) {
      const clip = gltf.animations[i];
      const action = mixer.clipAction(clip);
      clips[clip.name] = action;
      const lower = clip.name.toLowerCase();
      if (!(lower in clips)) {
        clips[lower] = action;
      }
    }

    return {
      group,
      mixer,
      clips,
      isProceduralFallback: false,
    };
  }

  private createProceduralVehicle(
    archetype: VehicleArchetype,
    tint?: Partial<VehicleTintConfig>
  ): LoadedVehicleAsset {
    const blueprint = VEHICLE_BLUEPRINTS[archetype];
    const primary = tint?.primaryColor ?? blueprint.defaultTint.primaryColor;
    const secondary = tint?.secondaryColor ?? blueprint.defaultTint.secondaryColor;
    const accent = tint?.accentColor ?? blueprint.defaultTint.accentColor;

    const group = new THREE.Group();
    group.name = `vehicle_${archetype}`;

    const partGeometries: THREE.BufferGeometry[] = [];
    for (let i = 0; i < blueprint.parts.length; i++) {
      const spec = blueprint.parts[i];
      const color = this.resolvePartColor(spec.role, primary, secondary, accent);
      partGeometries.push(
        this.createColoredBoxGeometry(
          spec.w,
          spec.h,
          spec.d,
          spec.x,
          spec.y,
          spec.z,
          color
        )
      );
    }

    const mergedBodyGeom = this.mergePartGeometries(partGeometries, primary);
    const bodyMesh = new THREE.Mesh(mergedBodyGeom, this.proceduralBodyMaterial);
    bodyMesh.name = `${archetype}_body`;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    group.add(bodyMesh);

    const wheels: THREE.Object3D[] = [];
    const wheelGeom = this.getOrCreateWheelGeometry(
      blueprint.wheelRadius,
      blueprint.wheelWidth
    );
    for (let i = 0; i < blueprint.wheelPositions.length; i++) {
      const [wx, wy, wz] = blueprint.wheelPositions[i];
      const wheel = new THREE.Mesh(wheelGeom, this.proceduralWheelMaterial);
      wheel.name = `wheel_${i}`;
      wheel.position.set(wx, wy, wz);
      wheel.castShadow = false;
      wheel.receiveShadow = true;
      group.add(wheel);
      wheels.push(wheel);
    }

    const headlightMeshes: THREE.Object3D[] = [];
    for (let i = 0; i < blueprint.headlights.length; i++) {
      const hl = blueprint.headlights[i];
      const hlGeom = this.getOrCreateHeadlightGeometry(hl.w, hl.h, hl.d);
      const hlMesh = new THREE.Mesh(hlGeom, this.headlightMaterial);
      hlMesh.name = `headlight_${i}`;
      hlMesh.position.set(hl.x, hl.y, hl.z);
      hlMesh.castShadow = false;
      hlMesh.receiveShadow = false;
      group.add(hlMesh);
      headlightMeshes.push(hlMesh);
    }

    return {
      group,
      bodyMesh,
      wheels,
      headlightMeshes,
      isProceduralFallback: true,
    };
  }

  private createProceduralCharacter(tintColor: number): LoadedCharacterAsset {
    const group = new THREE.Group();
    group.name = 'character_procedural';

    const trouserColor = 0x1e293b;
    const skinColor = 0xd6a57c;
    const shoeColor = 0x111827;

    // Feet sit at y = 0, total height ~1.74m.
    const parts: THREE.BufferGeometry[] = [
      this.createColoredBoxGeometry(0.16, 0.72, 0.18, -0.11, 0.42, 0, trouserColor),
      this.createColoredBoxGeometry(0.16, 0.72, 0.18, 0.11, 0.42, 0, trouserColor),
      this.createColoredBoxGeometry(0.17, 0.1, 0.24, -0.11, 0.05, -0.02, shoeColor),
      this.createColoredBoxGeometry(0.17, 0.1, 0.24, 0.11, 0.05, -0.02, shoeColor),
      this.createColoredBoxGeometry(0.44, 0.62, 0.24, 0, 1.09, 0, tintColor),
      this.createColoredBoxGeometry(0.14, 0.54, 0.14, -0.31, 1.08, 0, tintColor),
      this.createColoredBoxGeometry(0.14, 0.54, 0.14, 0.31, 1.08, 0, tintColor),
      this.createColoredBoxGeometry(0.26, 0.28, 0.26, 0, 1.58, 0, skinColor),
    ];

    const merged = this.mergePartGeometries(parts, tintColor);
    const mesh = new THREE.Mesh(merged, this.proceduralCharacterMaterial);
    mesh.name = 'human_body';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    return {
      group,
      mixer: null,
      clips: {},
      isProceduralFallback: true,
    };
  }

  private resolvePartColor(
    role: ProceduralBoxSpec['role'],
    primary: number,
    secondary: number,
    accent: number
  ): number {
    switch (role) {
      case 'primary':
        return primary;
      case 'secondary':
        return secondary;
      case 'accent':
        return accent;
      case 'glass':
        return 0x1e293b;
      case 'chrome':
        return 0xd4d4d8;
      case 'red':
        return 0xef4444;
      case 'blue':
        return 0x3b82f6;
      case 'dark':
        return 0x111827;
    }
  }

  private createColoredBoxGeometry(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    colorHex: number
  ): THREE.BufferGeometry {
    const geom = new THREE.BoxGeometry(w, h, d);
    geom.translate(x, y, z);
    const pos = geom.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    this.scratchColor.setHex(colorHex);
    for (let i = 0; i < pos.count; i++) {
      colors[i * 3] = this.scratchColor.r;
      colors[i * 3 + 1] = this.scratchColor.g;
      colors[i * 3 + 2] = this.scratchColor.b;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geom;
  }

  private mergePartGeometries(
    parts: THREE.BufferGeometry[],
    fallbackColor: number
  ): THREE.BufferGeometry {
    const merged: THREE.BufferGeometry | null = mergeGeometries(parts, false);
    for (let i = 0; i < parts.length; i++) {
      parts[i].dispose();
    }
    if (merged) {
      return merged;
    }
    return this.createColoredBoxGeometry(1.6, 0.8, 3.6, 0, 0, 0, fallbackColor);
  }

  private getOrCreateWheelGeometry(radius: number, width: number): THREE.BufferGeometry {
    const key = `${radius}_${width}`;
    let geom = this.wheelGeometryCache.get(key);
    if (!geom) {
      geom = new THREE.CylinderGeometry(radius, radius, width, 12);
      // Bake PI/2 Z rotation into vertices so local +X is the axle axis.
      geom.rotateZ(Math.PI / 2);
      this.wheelGeometryCache.set(key, geom);
    }
    return geom;
  }

  private getOrCreateHeadlightGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
    const key = `${w}_${h}_${d}`;
    let geom = this.headlightGeometryCache.get(key);
    if (!geom) {
      geom = new THREE.BoxGeometry(w, h, d);
      this.headlightGeometryCache.set(key, geom);
    }
    return geom;
  }

  private applyTintToMesh(
    mesh: THREE.Mesh,
    lowerMeshName: string,
    tint: Partial<VehicleTintConfig>
  ): void {
    const applyToSingle = (mat: THREE.Material): THREE.Material => {
      const cloned = mat.clone();
      if ('color' in cloned && cloned.color instanceof THREE.Color) {
        const matName = mat.name.toLowerCase();
        if (
          (matName.includes('roof') ||
            matName.includes('top') ||
            lowerMeshName.includes('roof') ||
            lowerMeshName.includes('top')) &&
          tint.secondaryColor !== undefined
        ) {
          cloned.color.setHex(tint.secondaryColor);
        } else if (
          (matName.includes('trim') ||
            matName.includes('stripe') ||
            matName.includes('accent') ||
            lowerMeshName.includes('trim') ||
            lowerMeshName.includes('stripe')) &&
          tint.accentColor !== undefined
        ) {
          cloned.color.setHex(tint.accentColor);
        } else if (tint.primaryColor !== undefined) {
          cloned.color.setHex(tint.primaryColor);
        }
      }
      return cloned;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(applyToSingle);
    } else if (mesh.material) {
      mesh.material = applyToSingle(mesh.material);
    }
  }
}
