import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  IEngine,
  IPropsInstancer,
  MapManifestData,
  SeawallData,
  SeawallPoint,
} from '../core/types';
import type { WorldProceduralTextures } from './ProceduralTextures';

const STREETLIGHT_SPACING_M = 22.0;
const TETRAPOD_COUNT = 350;

function createPrng(initialSeed: number): () => number {
  let state = initialSeed >>> 0;
  return (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function normalizeGeometry(geom: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geom.index !== null ? geom.toNonIndexed() : geom;
  if (g !== geom) geom.dispose();
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const pos = g.getAttribute('position');
  if (!g.getAttribute('uv') && pos) {
    g.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2)
    );
  }
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

function mergeNormalized(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map(normalizeGeometry);
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) {
    g.dispose();
  }
  return merged ?? new THREE.BufferGeometry();
}

function createFallbackHaloTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 175, 70, 0.92)');
    grad.addColorStop(0.35, 'rgba(255, 130, 30, 0.42)');
    grad.addColorStop(1.0, 'rgba(255, 80, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildStreetlightPoleGeometry(): THREE.BufferGeometry {
  // Vertical tapered post (base y=0 to y=6.2)
  const post = new THREE.CylinderGeometry(0.1, 0.16, 6.2, 8);
  post.translate(0, 3.1, 0);

  // Base plinth
  const plinth = new THREE.CylinderGeometry(0.22, 0.28, 0.45, 8);
  plinth.translate(0, 0.225, 0);

  // Davit arm extending landward along +Z to (0, 6.0, 1.05)
  const arm = new THREE.CylinderGeometry(0.055, 0.08, 1.25, 6);
  arm.rotateX(Math.PI / 2.25);
  arm.translate(0, 6.08, 0.55);

  return mergeNormalized([plinth, post, arm]);
}

function buildHaloCrossGeometry(): THREE.BufferGeometry {
  const p1 = new THREE.PlaneGeometry(3.4, 3.4);
  const p2 = new THREE.PlaneGeometry(3.4, 3.4);
  p2.rotateY(Math.PI / 2);
  const p3 = new THREE.PlaneGeometry(3.4, 3.4);
  p3.rotateX(-Math.PI / 2);
  return mergeNormalized([p1, p2, p3]);
}

function buildTetrapodGeometry(): THREE.BufferGeometry {
  const dirs: readonly [number, number, number][] = [
    [0, 1, 0],
    [0.942809, -0.333333, 0],
    [-0.471405, -0.333333, 0.816497],
    [-0.471405, -0.333333, -0.816497],
  ];
  const up = new THREE.Vector3(0, 1, 0);
  const dirVec = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const parts: THREE.BufferGeometry[] = [];

  for (const [dx, dy, dz] of dirs) {
    const leg = new THREE.CylinderGeometry(0.28, 0.48, 1.35, 6);
    leg.translate(0, 0.52, 0);
    dirVec.set(dx, dy, dz).normalize();
    quat.setFromUnitVectors(up, dirVec);
    leg.applyQuaternion(quat);
    parts.push(leg);
  }

  return mergeNormalized(parts);
}

function buildPalmTrunkGeometry(): THREE.BufferGeometry {
  const segments = 5;
  const parts: THREE.BufferGeometry[] = [];
  const totalH = 7.4;
  const segH = totalH / segments;

  for (let i = 0; i < segments; i++) {
    const rBot = 0.28 - i * 0.024;
    const rTop = 0.28 - (i + 1) * 0.024;
    const seg = new THREE.CylinderGeometry(rTop, rBot, segH + 0.08, 6);
    // Slight natural seaward/coastal curve
    const leanZ = Math.pow(i / segments, 1.6) * 0.55;
    seg.translate(0, i * segH + segH * 0.5, leanZ);
    parts.push(seg);
  }

  return mergeNormalized(parts);
}

function buildPalmFrondsGeometry(): THREE.BufferGeometry {
  const frondCount = 7;
  const parts: THREE.BufferGeometry[] = [];

  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2;
    const blade = new THREE.PlaneGeometry(0.95, 2.7, 1, 3);

    // Bend blade downward along its length
    const pos = blade.getAttribute('position');
    for (let v = 0; v < pos.count; v++) {
      const lx = pos.getX(v);
      const ly = pos.getY(v) + 1.35; // 0 .. 2.7 along frond
      const t = ly / 2.7;
      // Taper width near tip & base
      const widthScale = Math.sin(t * Math.PI) * 1.15;
      const archY = Math.sin(t * Math.PI * 0.78) * 0.65 - t * t * 1.05;
      pos.setXYZ(v, lx * widthScale, archY, ly);
    }
    blade.computeVertexNormals();
    blade.rotateY(angle);
    blade.translate(0, 7.25, 0.52);
    parts.push(blade);
  }

  return mergeNormalized(parts);
}

interface PointPlacement {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  isChowpatty: boolean;
}

function sampleSplineByArcLength(
  points: readonly SeawallPoint[],
  stepMeters: number,
  filterChowpatty?: boolean
): PointPlacement[] {
  const results: PointPlacement[] = [];
  if (points.length < 2) return results;

  let nextTargetDist = 0;
  let accum = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (filterChowpatty !== undefined) {
      if (a.isChowpatty !== filterChowpatty && b.isChowpatty !== filterChowpatty) {
        continue;
      }
    }

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1e-4) continue;

    while (nextTargetDist <= accum + segLen) {
      const t = (nextTargetDist - accum) / segLen;
      const x = a.x + dx * t;
      const z = a.z + dz * t;
      let nx = a.nx + (b.nx - a.nx) * t;
      let nz = a.nz + (b.nz - a.nz) * t;
      const nLen = Math.hypot(nx, nz) || 1;
      nx /= nLen;
      nz /= nLen;

      results.push({
        x,
        y: 0.05,
        z,
        nx,
        nz,
        isChowpatty: t < 0.5 ? a.isChowpatty : b.isChowpatty,
      });

      nextTargetDist += stepMeters;
    }

    accum += segLen;
  }

  return results;
}

export class PropsInstancer implements IPropsInstancer {
  private readonly engine: IEngine;
  private readonly textures?: WorldProceduralTextures;

  private poleMesh: THREE.InstancedMesh | null = null;
  private bulbMesh: THREE.InstancedMesh | null = null;
  private haloMesh: THREE.InstancedMesh | null = null;
  private tetrapodMesh: THREE.InstancedMesh | null = null;
  private palmTrunkMesh: THREE.InstancedMesh | null = null;
  private palmFrondMesh: THREE.InstancedMesh | null = null;

  private poleMaterial: THREE.MeshStandardMaterial | null = null;
  private haloMaterial: THREE.MeshBasicMaterial | null = null;
  private tetrapodMaterial: THREE.MeshStandardMaterial | null = null;
  private palmTrunkMaterial: THREE.MeshStandardMaterial | null = null;
  private palmFrondMaterial: THREE.MeshStandardMaterial | null = null;
  private ownedHaloTexture: THREE.CanvasTexture | null = null;

  private streetlightCount = 0;
  private disposed = false;

  constructor(engine: IEngine, textures?: WorldProceduralTextures) {
    this.engine = engine;
    this.textures = textures;
  }

  init(seawall: SeawallData, _manifest: MapManifestData): void {
    this.disposed = false;
    const pts = seawall.points;
    if (pts.length < 2) return;

    this.buildStreetlights(pts);
    this.buildTetrapods(pts);
    this.buildPalms(pts);
    this.updateHaloAppearance();
  }

  getStreetlightCount(): number {
    return this.streetlightCount;
  }

  update(_dt: number, _alpha: number): void {
    if (this.disposed) return;
    this.updateHaloAppearance();
  }

  dispose(): void {
    this.disposed = true;

    const removeInstanced = (mesh: THREE.InstancedMesh | null): void => {
      if (mesh) {
        this.engine.scene.remove(mesh);
        mesh.geometry.dispose();
      }
    };

    removeInstanced(this.poleMesh);
    removeInstanced(this.bulbMesh); // Material is shared engine.materials.streetLightBulb — NEVER dispose
    removeInstanced(this.haloMesh);
    removeInstanced(this.tetrapodMesh);
    removeInstanced(this.palmTrunkMesh);
    removeInstanced(this.palmFrondMesh);

    this.poleMesh = null;
    this.bulbMesh = null;
    this.haloMesh = null;
    this.tetrapodMesh = null;
    this.palmTrunkMesh = null;
    this.palmFrondMesh = null;

    this.poleMaterial?.dispose();
    this.haloMaterial?.dispose();
    this.tetrapodMaterial?.dispose();
    this.palmTrunkMaterial?.dispose();
    this.palmFrondMaterial?.dispose();
    this.ownedHaloTexture?.dispose();

    this.poleMaterial = null;
    this.haloMaterial = null;
    this.tetrapodMaterial = null;
    this.palmTrunkMaterial = null;
    this.palmFrondMaterial = null;
    this.ownedHaloTexture = null;
    this.streetlightCount = 0;
  }

  private updateHaloAppearance(): void {
    if (!this.haloMaterial || !this.haloMesh) return;
    const emissive = this.engine.materials.streetLightBulb.emissiveIntensity;
    const opacity = THREE.MathUtils.clamp((emissive - 0.3) / 3.5, 0, 0.85);
    this.haloMaterial.opacity = opacity;
    this.haloMesh.visible = opacity > 0.02;
  }

  private buildStreetlights(pts: readonly SeawallPoint[]): void {
    const placements = sampleSplineByArcLength(pts, STREETLIGHT_SPACING_M);
    const count = placements.length;
    this.streetlightCount = count;
    if (count === 0) return;

    const poleGeom = buildStreetlightPoleGeometry();
    const bulbGeom = new THREE.SphereGeometry(0.28, 8, 6);
    const haloGeom = buildHaloCrossGeometry();

    this.poleMaterial = new THREE.MeshStandardMaterial({
      color: 0x22262b,
      roughness: 0.7,
      metalness: 0.5,
    });

    const haloMap =
      this.textures?.glowHalo ??
      (this.ownedHaloTexture = createFallbackHaloTexture());
    this.haloMaterial = new THREE.MeshBasicMaterial({
      map: haloMap,
      color: 0xff9a2e,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const poles = new THREE.InstancedMesh(poleGeom, this.poleMaterial, count);
    const bulbs = new THREE.InstancedMesh(
      bulbGeom,
      this.engine.materials.streetLightBulb,
      count
    );
    const halos = new THREE.InstancedMesh(haloGeom, this.haloMaterial, count);

    poles.name = 'QueensNecklacePoles';
    bulbs.name = 'QueensNecklaceBulbs';
    halos.name = 'QueensNecklaceHalos';

    poles.castShadow = false;
    poles.receiveShadow = false;
    bulbs.castShadow = false;
    bulbs.receiveShadow = false;
    halos.castShadow = false;
    halos.receiveShadow = false;

    poles.frustumCulled = false;
    bulbs.frustumCulled = false;
    halos.frustumCulled = false;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const p = placements[i]!;
      const baseX = p.x + p.nx * 1.0;
      const baseZ = p.z + p.nz * 1.0;
      const yaw = Math.atan2(p.nx, p.nz);

      dummy.position.set(baseX, p.y, baseZ);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      // Arm tip in world space (+1.05m along landward normal at y = 6.0m)
      dummy.position.set(baseX + p.nx * 1.05, p.y + 5.95, baseZ + p.nz * 1.05);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
      halos.setMatrixAt(i, dummy.matrix);
    }

    poles.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    halos.instanceMatrix.needsUpdate = true;

    poles.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    halos.computeBoundingSphere();

    this.engine.scene.add(poles, bulbs, halos);
    this.poleMesh = poles;
    this.bulbMesh = bulbs;
    this.haloMesh = halos;
  }

  private buildTetrapods(pts: readonly SeawallPoint[]): void {
    // Compute total !isChowpatty arc length to place exactly TETRAPOD_COUNT instances
    let seawallLen = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (!a.isChowpatty && !b.isChowpatty) {
        seawallLen += Math.hypot(b.x - a.x, b.z - a.z);
      }
    }
    if (seawallLen < 1) return;

    const spacing = seawallLen / TETRAPOD_COUNT;
    const rawPlacements = sampleSplineByArcLength(pts, spacing, false);
    const count = Math.min(TETRAPOD_COUNT, rawPlacements.length);
    if (count === 0) return;

    const geom = buildTetrapodGeometry();
    this.tetrapodMaterial = new THREE.MeshStandardMaterial({
      color: 0x7c7972,
      roughness: 0.95,
      metalness: 0.02,
    });

    const tetrapods = new THREE.InstancedMesh(geom, this.tetrapodMaterial, count);
    tetrapods.name = 'CoastalTetrapods';
    tetrapods.castShadow = false;
    tetrapods.receiveShadow = false;
    tetrapods.frustumCulled = false;

    const rand = createPrng(0x7e7a40d);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const p = rawPlacements[i]!;
      const seaOffset = -1.8 - rand() * 2.4;
      const y = -1.32 + rand() * 0.56;
      const scale = 0.9 + rand() * 0.4;

      dummy.position.set(
        p.x + p.nx * seaOffset,
        y,
        p.z + p.nz * seaOffset
      );
      dummy.rotation.set(
        (rand() - 0.5) * 1.4,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 1.4
      );
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      tetrapods.setMatrixAt(i, dummy.matrix);
    }

    tetrapods.instanceMatrix.needsUpdate = true;
    tetrapods.computeBoundingSphere();

    this.engine.scene.add(tetrapods);
    this.tetrapodMesh = tetrapods;
  }

  private buildPalms(pts: readonly SeawallPoint[]): void {
    const sampled = sampleSplineByArcLength(pts, 56.0);
    if (sampled.length === 0) return;

    const rand = createPrng(0x9a1a000);
    const trunkGeom = buildPalmTrunkGeometry();
    const frondGeom = buildPalmFrondsGeometry();

    this.palmTrunkMaterial = new THREE.MeshStandardMaterial({
      color: 0x6b533b,
      roughness: 0.95,
    });
    this.palmFrondMaterial = new THREE.MeshStandardMaterial({
      color: 0x2f6e31,
      roughness: 0.8,
      side: THREE.DoubleSide,
    });

    const count = sampled.length;
    const trunks = new THREE.InstancedMesh(
      trunkGeom,
      this.palmTrunkMaterial,
      count
    );
    const fronds = new THREE.InstancedMesh(
      frondGeom,
      this.palmFrondMaterial,
      count
    );

    trunks.name = 'CoastalPalmTrunks';
    fronds.name = 'CoastalPalmFronds';

    trunks.castShadow = false;
    trunks.receiveShadow = false;
    fronds.castShadow = false;
    fronds.receiveShadow = false;
    trunks.frustumCulled = false;
    fronds.frustumCulled = false;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const p = sampled[i]!;
      const landOffset = p.isChowpatty ? 9.6 + rand() * 3.5 : 9.4;
      const yaw = rand() * Math.PI * 2;
      const scale = 0.85 + rand() * 0.35;

      dummy.position.set(p.x + p.nx * landOffset, 0.0, p.z + p.nz * landOffset);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();

      trunks.setMatrixAt(i, dummy.matrix);
      fronds.setMatrixAt(i, dummy.matrix);
    }

    trunks.instanceMatrix.needsUpdate = true;
    fronds.instanceMatrix.needsUpdate = true;
    trunks.computeBoundingSphere();
    fronds.computeBoundingSphere();

    this.engine.scene.add(trunks, fronds);
    this.palmTrunkMesh = trunks;
    this.palmFrondMesh = fronds;
  }
}
