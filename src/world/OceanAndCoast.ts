import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  CollisionGroup,
  SEA_LEVEL_Y,
  SEAWALL_HEIGHT_M,
  makeCollisionGroups,
  type IEngine,
  type IOceanAndCoast,
  type SeawallData,
  type SeawallPoint,
  type TimeOfDay,
} from '../core/types';
import type { WorldProceduralTextures } from './ProceduralTextures';

const OCEAN_VERTEX_SHADER = /* glsl */ `
uniform float uTime;

varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vViewDepth;
varying float vWaveHeight;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  float wx = worldPos.x;
  float wz = worldPos.z;

  // 3 directional wave octaves (Gerstner-lite vertical displacement + analytical normal)
  float p1 = wx * 0.045 + wz * 0.032 + uTime * 1.15;
  float p2 = wx * -0.028 + wz * 0.068 + uTime * 1.65;
  float p3 = wx * 0.095 - wz * 0.052 + uTime * 2.25;

  float a1 = 0.075;
  float a2 = 0.045;
  float a3 = 0.022;

  float h = sin(p1) * a1 + sin(p2) * a2 + sin(p3) * a3;
  float dHx = cos(p1) * a1 * 0.045 + cos(p2) * a2 * -0.028 + cos(p3) * a3 * 0.095;
  float dHz = cos(p1) * a1 * 0.032 + cos(p2) * a2 * 0.068 + cos(p3) * a3 * -0.052;

  worldPos.y += h;
  vWaveHeight = h;
  vNormal = normalize(vec3(-dHx, 1.0, -dHz));
  vWorldPos = worldPos.xyz;

  vec4 viewPos = viewMatrix * worldPos;
  vViewDepth = -viewPos.z;
  gl_Position = projectionMatrix * viewPos;
}
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uWaterColor;
uniform vec3 uDeepColor;
uniform vec3 uFogColor;
uniform float uFogDensity;

varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vViewDepth;
varying float vWaveHeight;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);

  float ndotv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndotv, 4.0);
  float crest = clamp((vWaveHeight + 0.14) / 0.28, 0.0, 1.0);

  vec3 baseColor = mix(uDeepColor, uWaterColor, 0.35 + crest * 0.45 + fresnel * 0.35);

  // Specular sun/moon shimmer on the Arabian Sea
  vec3 H = normalize(L + V);
  float ndoth = max(dot(N, H), 0.0);
  float specTight = pow(ndoth, 64.0);
  float specBroad = pow(ndoth, 14.0) * 0.14;
  vec3 color = baseColor + uSunColor * (specTight * 0.9 + specBroad);

  // Exponential squared fog matching THREE.FogExp2
  float fogArg = uFogDensity * vViewDepth;
  float fogFactor = 1.0 - exp(-(fogArg * fogArg));
  color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

  gl_FragColor = vec4(color, 1.0);
}
`;

interface OceanUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uWaterColor: THREE.IUniform<THREE.Color>;
  uDeepColor: THREE.IUniform<THREE.Color>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uFogDensity: THREE.IUniform<number>;
}

const DAY_WATER = new THREE.Color(0x0d5c75);
const DAY_DEEP = new THREE.Color(0x05283d);
const SUNSET_WATER = new THREE.Color(0x2a3d52);
const SUNSET_DEEP = new THREE.Color(0x101c2b);
const NIGHT_WATER = new THREE.Color(0x061826);
const NIGHT_DEEP = new THREE.Color(0x020912);

const WORLD_STATIC_FILTER =
  CollisionGroup.VEHICLE_CHASSIS |
  CollisionGroup.PLAYER_BODY |
  CollisionGroup.PEDESTRIAN |
  CollisionGroup.PROJECTILE;

function pushTri(
  positions: number[],
  normals: number[],
  uvs: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  nx: number,
  ny: number,
  nz: number,
  ua: number,
  va: number,
  ub: number,
  vb: number,
  uc: number,
  vc: number
): void {
  positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  uvs.push(ua, va, ub, vb, uc, vc);
}

function pushQuad(
  positions: number[],
  normals: number[],
  uvs: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  dx: number,
  dy: number,
  dz: number,
  nx: number,
  ny: number,
  nz: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): void {
  // Quad vertices ordered CCW around outward normal (nx, ny, nz): a -> b -> c -> d
  pushTri(
    positions,
    normals,
    uvs,
    ax,
    ay,
    az,
    bx,
    by,
    bz,
    cx,
    cy,
    cz,
    nx,
    ny,
    nz,
    u0,
    v0,
    u1,
    v0,
    u1,
    v1
  );
  pushTri(
    positions,
    normals,
    uvs,
    ax,
    ay,
    az,
    cx,
    cy,
    cz,
    dx,
    dy,
    dz,
    nx,
    ny,
    nz,
    u0,
    v0,
    u1,
    v1,
    u0,
    v1
  );
}

function buildGeometry(
  positions: number[],
  normals: number[],
  uvs: number[]
): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

export class OceanAndCoast implements IOceanAndCoast {
  private readonly engine: IEngine;
  private readonly textures?: WorldProceduralTextures;

  private seawallPoints: SeawallPoint[] = [];
  private oceanMesh: THREE.Mesh | null = null;
  private oceanMaterial: THREE.ShaderMaterial | null = null;
  private seawallMesh: THREE.Mesh | null = null;
  private seawallMaterial: THREE.MeshStandardMaterial | null = null;
  private promenadeMesh: THREE.Mesh | null = null;
  private beachMesh: THREE.Mesh | null = null;
  private beachMaterial: THREE.MeshStandardMaterial | null = null;
  private physicsBody: RAPIER.RigidBody | null = null;

  private cachedSunLight: THREE.DirectionalLight | null = null;
  private searchedSunLight = false;
  private oceanCreated = false;
  private seawallCreated = false;
  private disposed = false;

  private readonly waterUniforms: OceanUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.5, 0.4).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1d6) },
    uWaterColor: { value: new THREE.Color(0x0d5c75) },
    uDeepColor: { value: new THREE.Color(0x05283d) },
    uFogColor: { value: new THREE.Color(0x9ec5e8) },
    uFogDensity: { value: 0.0007 },
  };

  private readonly scratchVec3 = new THREE.Vector3();
  private readonly scratchTargetWater = new THREE.Color();
  private readonly scratchTargetDeep = new THREE.Color();

  constructor(engine: IEngine, textures?: WorldProceduralTextures) {
    this.engine = engine;
    this.textures = textures;
  }

  init(seawall: SeawallData): void {
    this.disposed = false;
    this.seawallPoints = seawall.points;

    if (
      this.textures &&
      this.engine.materials.sidewalkConcrete.map === null
    ) {
      this.engine.materials.sidewalkConcrete.map = this.textures.promenadeTile;
      this.engine.materials.sidewalkConcrete.needsUpdate = true;
    }

    this.createOceanMesh();
    this.createPhysicsBody();
    this.createSeawallMeshAndCollider();
    this.createPromenadeMesh();
    this.createChowpattyBeachMeshAndCollider();
    this.syncWaterUniforms(1.0);
  }

  getSeaLevel(): number {
    return SEA_LEVEL_Y;
  }

  hasOcean(): boolean {
    return this.oceanCreated;
  }

  hasSeawall(): boolean {
    return this.seawallCreated;
  }

  isOverSea(x: number, z: number): boolean {
    const pts = this.seawallPoints;
    const n = pts.length;
    if (n < 2) return false;

    let bestD2 = Infinity;
    let bestOx = 0;
    let bestOz = 0;
    let bestNx = 1;
    let bestNz = 0;

    for (let i = 0; i < n - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-8) continue;

      const rawT = ((x - a.x) * dx + (z - a.z) * dz) / lenSq;
      let t = rawT;
      if (i === 0) {
        if (t > 1) t = 1;
      } else if (i === n - 2) {
        if (t < 0) t = 0;
      } else {
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }

      const px = a.x + t * dx;
      const pz = a.z + t * dz;
      const ox = x - px;
      const oz = z - pz;
      const d2 = ox * ox + oz * oz;

      if (d2 < bestD2) {
        bestD2 = d2;
        bestOx = ox;
        bestOz = oz;

        const ct = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
        let nx = a.nx + (b.nx - a.nx) * ct;
        let nz = a.nz + (b.nz - a.nz) * ct;
        const nLen = Math.hypot(nx, nz);
        if (nLen > 1e-6) {
          nx /= nLen;
          nz /= nLen;
        }
        bestNx = nx;
        bestNz = nz;
      }
    }

    const signedLandDist = bestOx * bestNx + bestOz * bestNz;
    return signedLandDist < -0.25;
  }

  update(dt: number, _alpha: number): void {
    if (this.disposed || !this.oceanCreated) return;
    this.waterUniforms.uTime.value += dt;
    this.syncWaterUniforms(Math.min(1, dt * 3.0));
  }

  dispose(): void {
    this.disposed = true;

    if (this.oceanMesh) {
      this.engine.scene.remove(this.oceanMesh);
      this.oceanMesh.geometry.dispose();
      this.oceanMesh = null;
    }
    if (this.oceanMaterial) {
      this.oceanMaterial.dispose();
      this.oceanMaterial = null;
    }

    if (this.seawallMesh) {
      this.engine.scene.remove(this.seawallMesh);
      this.seawallMesh.geometry.dispose();
      this.seawallMesh = null;
    }
    if (this.seawallMaterial) {
      this.seawallMaterial.dispose();
      this.seawallMaterial = null;
    }

    if (this.promenadeMesh) {
      this.engine.scene.remove(this.promenadeMesh);
      this.promenadeMesh.geometry.dispose();
      // Do NOT dispose engine.materials.sidewalkConcrete (shared singleton)
      this.promenadeMesh = null;
    }

    if (this.beachMesh) {
      this.engine.scene.remove(this.beachMesh);
      this.beachMesh.geometry.dispose();
      this.beachMesh = null;
    }
    if (this.beachMaterial) {
      this.beachMaterial.dispose();
      this.beachMaterial = null;
    }

    if (this.physicsBody) {
      this.engine.physics.world.removeRigidBody(this.physicsBody);
      this.physicsBody = null;
    }

    this.oceanCreated = false;
    this.seawallCreated = false;
  }

  private createOceanMesh(): void {
    const geom = new THREE.PlaneGeometry(6000, 6000, 96, 96);
    geom.rotateX(-Math.PI / 2);

    this.oceanMaterial = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      vertexShader: OCEAN_VERTEX_SHADER,
      fragmentShader: OCEAN_FRAGMENT_SHADER,
    });

    const mesh = new THREE.Mesh(geom, this.oceanMaterial);
    mesh.name = 'ArabianSea';
    mesh.position.set(-1000, SEA_LEVEL_Y, 100);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;

    this.engine.scene.add(mesh);
    this.oceanMesh = mesh;
    this.oceanCreated = true;
  }

  private createPhysicsBody(): void {
    const { world, rapier } = this.engine.physics;
    this.physicsBody = world.createRigidBody(rapier.RigidBodyDesc.fixed());
  }

  private createSeawallMeshAndCollider(): void {
    const pts = this.seawallPoints;
    if (pts.length < 2) return;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    const halfW = 0.4;
    const yBot = -0.5;
    const yTop = SEAWALL_HEIGHT_M;

    // Collect contiguous runs of !isChowpatty points
    let runStart = -1;
    const flushRun = (startIdx: number, endIdx: number): void => {
      if (endIdx - startIdx < 1) return;

      let cumDist = 0;
      for (let i = startIdx; i < endIdx; i++) {
        const p0 = pts[i]!;
        const p1 = pts[i + 1]!;
        const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        const u0 = cumDist * 0.25;
        const u1 = (cumDist + segLen) * 0.25;
        cumDist += segLen;

        const p0SeaX = p0.x - halfW * p0.nx;
        const p0SeaZ = p0.z - halfW * p0.nz;
        const p0LandX = p0.x + halfW * p0.nx;
        const p0LandZ = p0.z + halfW * p0.nz;

        const p1SeaX = p1.x - halfW * p1.nx;
        const p1SeaZ = p1.z - halfW * p1.nz;
        const p1LandX = p1.x + halfW * p1.nx;
        const p1LandZ = p1.z + halfW * p1.nz;

        // Top cap (+Y normal): p0Land -> p0Sea -> p1Sea -> p1Land
        pushQuad(
          positions,
          normals,
          uvs,
          p0LandX,
          yTop,
          p0LandZ,
          p0SeaX,
          yTop,
          p0SeaZ,
          p1SeaX,
          yTop,
          p1SeaZ,
          p1LandX,
          yTop,
          p1LandZ,
          0,
          1,
          0,
          u0,
          0,
          u1,
          1
        );

        // Seaward face (-N normal): p0SeaTop -> p0SeaBot -> p1SeaBot -> p1SeaTop
        const snx = -(p0.nx + p1.nx) * 0.5;
        const snz = -(p0.nz + p1.nz) * 0.5;
        const sLen = Math.hypot(snx, snz) || 1;
        pushQuad(
          positions,
          normals,
          uvs,
          p0SeaX,
          yTop,
          p0SeaZ,
          p0SeaX,
          yBot,
          p0SeaZ,
          p1SeaX,
          yBot,
          p1SeaZ,
          p1SeaX,
          yTop,
          p1SeaZ,
          snx / sLen,
          0,
          snz / sLen,
          u0,
          0,
          u1,
          1
        );

        // Landward face (+N normal): p0LandTop -> p1LandTop -> p1LandBot -> p0LandBot
        pushQuad(
          positions,
          normals,
          uvs,
          p0LandX,
          yTop,
          p0LandZ,
          p1LandX,
          yTop,
          p1LandZ,
          p1LandX,
          yBot,
          p1LandZ,
          p0LandX,
          yBot,
          p0LandZ,
          -snx / sLen,
          0,
          -snz / sLen,
          u0,
          0,
          u1,
          1
        );
      }

      // Start cap (-T normal)
      const ps = pts[startIdx]!;
      const psNext = pts[startIdx + 1]!;
      const sdx = psNext.x - ps.x;
      const sdz = psNext.z - ps.z;
      const sLen = Math.hypot(sdx, sdz) || 1;
      pushQuad(
        positions,
        normals,
        uvs,
        ps.x + halfW * ps.nx,
        yTop,
        ps.z + halfW * ps.nz,
        ps.x + halfW * ps.nx,
        yBot,
        ps.z + halfW * ps.nz,
        ps.x - halfW * ps.nx,
        yBot,
        ps.z - halfW * ps.nz,
        ps.x - halfW * ps.nx,
        yTop,
        ps.z - halfW * ps.nz,
        -sdx / sLen,
        0,
        -sdz / sLen,
        0,
        0,
        1,
        1
      );

      // End cap (+T normal)
      const pe = pts[endIdx]!;
      const pePrev = pts[endIdx - 1]!;
      const edx = pe.x - pePrev.x;
      const edz = pe.z - pePrev.z;
      const eLen = Math.hypot(edx, edz) || 1;
      pushQuad(
        positions,
        normals,
        uvs,
        pe.x - halfW * pe.nx,
        yTop,
        pe.z - halfW * pe.nz,
        pe.x - halfW * pe.nx,
        yBot,
        pe.z - halfW * pe.nz,
        pe.x + halfW * pe.nx,
        yBot,
        pe.z + halfW * pe.nz,
        pe.x + halfW * pe.nx,
        yTop,
        pe.z + halfW * pe.nz,
        edx / eLen,
        0,
        edz / eLen,
        0,
        0,
        1,
        1
      );
    };

    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i]!;
      if (!pt.isChowpatty) {
        if (runStart === -1) runStart = i;
      } else if (runStart !== -1) {
        flushRun(runStart, i - 1);
        runStart = -1;
      }
    }
    if (runStart !== -1) {
      flushRun(runStart, pts.length - 1);
    }

    if (positions.length === 0) return;

    const geom = buildGeometry(positions, normals, uvs);
    this.seawallMaterial = new THREE.MeshStandardMaterial({
      color: 0x9a968e,
      roughness: 0.92,
      metalness: 0.05,
    });

    const mesh = new THREE.Mesh(geom, this.seawallMaterial);
    mesh.name = 'MarineDriveSeawall';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.engine.scene.add(mesh);
    this.seawallMesh = mesh;
    this.seawallCreated = true;

    // Rapier WORLD_SEAWALL trimesh collider
    if (this.physicsBody) {
      const { world, rapier } = this.engine.physics;
      const vertCount = positions.length / 3;
      const verts = new Float32Array(positions);
      const indices = new Uint32Array(vertCount);
      for (let i = 0; i < vertCount; i++) {
        indices[i] = i;
      }
      const desc = rapier.ColliderDesc.trimesh(
        verts,
        indices,
        rapier.TriMeshFlags.FIX_INTERNAL_EDGES
      ).setCollisionGroups(
        makeCollisionGroups(CollisionGroup.WORLD_SEAWALL, WORLD_STATIC_FILTER)
      );
      world.createCollider(desc, this.physicsBody);
    }
  }

  private createPromenadeMesh(): void {
    const pts = this.seawallPoints;
    if (pts.length < 2) return;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    const yProm = 0.05;
    const outerOffset = 9.0;
    let cumDist = 0;

    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i]!;
      const p1 = pts[i + 1]!;
      const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);

      // Along Chowpatty, start promenade at +1.5m so the sand beach ramp (+1.5m -> -28m) has zero overlap
      const in0 = p0.isChowpatty ? 1.5 : 0.4;
      const in1 = p1.isChowpatty ? 1.5 : 0.4;

      const p0InX = p0.x + in0 * p0.nx;
      const p0InZ = p0.z + in0 * p0.nz;
      const p0OutX = p0.x + outerOffset * p0.nx;
      const p0OutZ = p0.z + outerOffset * p0.nz;

      const p1InX = p1.x + in1 * p1.nx;
      const p1InZ = p1.z + in1 * p1.nz;
      const p1OutX = p1.x + outerOffset * p1.nx;
      const p1OutZ = p1.z + outerOffset * p1.nz;

      const u0 = cumDist / 4.0;
      const u1 = (cumDist + segLen) / 4.0;
      const v0 = (in0 - 0.4) / 4.0;
      const v1 = (outerOffset - 0.4) / 4.0;
      cumDist += segLen;

      // Top face (+Y normal): p0Out -> p0In -> p1In -> p1Out
      pushQuad(
        positions,
        normals,
        uvs,
        p0OutX,
        yProm,
        p0OutZ,
        p0InX,
        yProm,
        p0InZ,
        p1InX,
        yProm,
        p1InZ,
        p1OutX,
        yProm,
        p1OutZ,
        0,
        1,
        0,
        u0,
        v0,
        u1,
        v1
      );
    }

    if (positions.length === 0) return;

    const geom = buildGeometry(positions, normals, uvs);
    const mesh = new THREE.Mesh(geom, this.engine.materials.sidewalkConcrete);
    mesh.name = 'MarineDrivePromenade';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.engine.scene.add(mesh);
    this.promenadeMesh = mesh;
  }

  private createChowpattyBeachMeshAndCollider(): void {
    const pts = this.seawallPoints;
    const chowpattyPts: SeawallPoint[] = [];
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i]!;
      if (pt.isChowpatty) {
        chowpattyPts.push(pt);
      }
    }
    if (chowpattyPts.length < 2) return;

    // Cross-section from landward promenade join (+1.5m) sloping into surf (-28.0m)
    const profile: readonly [number, number][] = [
      [1.5, 0.05],
      [1.0, 0.25],
      [0.0, 0.15],
      [-14.0, -0.65],
      [-28.0, -1.8],
    ];

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    let cumDist = 0;
    for (let i = 0; i < chowpattyPts.length - 1; i++) {
      const p0 = chowpattyPts[i]!;
      const p1 = chowpattyPts[i + 1]!;
      const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      const u0 = cumDist / 8.0;
      const u1 = (cumDist + segLen) / 8.0;
      cumDist += segLen;

      for (let k = 0; k < profile.length - 1; k++) {
        const [offA, yA] = profile[k]!;
        const [offB, yB] = profile[k + 1]!;

        const ax0 = p0.x + offA * p0.nx;
        const az0 = p0.z + offA * p0.nz;
        const bx0 = p0.x + offB * p0.nx;
        const bz0 = p0.z + offB * p0.nz;

        const bx1 = p1.x + offB * p1.nx;
        const bz1 = p1.z + offB * p1.nz;
        const ax1 = p1.x + offA * p1.nx;
        const az1 = p1.z + offA * p1.nz;

        // Compute outward face normal from cross product (b0 - a0) x (a1 - a0)
        const ux = bx0 - ax0;
        const uy = yB - yA;
        const uz = bz0 - az0;
        const vx = ax1 - ax0;
        const vy = 0;
        const vz = az1 - az0;

        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        pushQuad(
          positions,
          normals,
          uvs,
          ax0,
          yA,
          az0,
          bx0,
          yB,
          bz0,
          bx1,
          yB,
          bz1,
          ax1,
          yA,
          az1,
          nx,
          ny,
          nz,
          u0,
          k / (profile.length - 1),
          u1,
          (k + 1) / (profile.length - 1)
        );
      }
    }

    if (positions.length === 0) return;

    const geom = buildGeometry(positions, normals, uvs);
    this.beachMaterial = new THREE.MeshStandardMaterial({
      color: 0xe2ca91,
      roughness: 0.95,
      metalness: 0.0,
    });

    const mesh = new THREE.Mesh(geom, this.beachMaterial);
    mesh.name = 'GirgaonChowpattyBeach';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.engine.scene.add(mesh);
    this.beachMesh = mesh;

    // Sloped WORLD_GROUND collider for Chowpatty surf dropoff
    if (this.physicsBody) {
      const { world, rapier } = this.engine.physics;
      const vertCount = positions.length / 3;
      const verts = new Float32Array(positions);
      const indices = new Uint32Array(vertCount);
      for (let i = 0; i < vertCount; i++) {
        indices[i] = i;
      }
      const desc = rapier.ColliderDesc.trimesh(
        verts,
        indices,
        rapier.TriMeshFlags.FIX_INTERNAL_EDGES
      ).setCollisionGroups(
        makeCollisionGroups(CollisionGroup.WORLD_GROUND, WORLD_STATIC_FILTER)
      );
      world.createCollider(desc, this.physicsBody);
    }
  }

  private findSunLightOnce(): THREE.DirectionalLight | null {
    if (this.searchedSunLight) return this.cachedSunLight;
    this.searchedSunLight = true;
    this.engine.scene.traverse((obj) => {
      if (!this.cachedSunLight && obj instanceof THREE.DirectionalLight) {
        this.cachedSunLight = obj;
      }
    });
    return this.cachedSunLight;
  }

  private syncWaterUniforms(lerpAlpha: number): void {
    const fog = this.engine.scene.fog;
    if (fog) {
      if ('isFogExp2' in fog && (fog as THREE.FogExp2).isFogExp2) {
        const f2 = fog as THREE.FogExp2;
        this.waterUniforms.uFogColor.value.copy(f2.color);
        this.waterUniforms.uFogDensity.value = f2.density;
      } else if ('isFog' in fog && (fog as THREE.Fog).isFog) {
        const f1 = fog as THREE.Fog;
        this.waterUniforms.uFogColor.value.copy(f1.color);
        this.waterUniforms.uFogDensity.value = 1.5 / Math.max(100, f1.far);
      }
    }

    const sun = this.findSunLightOnce();
    if (sun) {
      this.scratchVec3.copy(sun.position);
      if (this.scratchVec3.lengthSq() > 1e-6) {
        this.scratchVec3.normalize();
        this.waterUniforms.uSunDir.value.copy(this.scratchVec3);
      }
      const intensityScale = Math.min(1.3, Math.max(0.18, sun.intensity * 0.65));
      this.waterUniforms.uSunColor.value
        .copy(sun.color)
        .multiplyScalar(intensityScale);
    }

    const tod: TimeOfDay = this.engine.getTimeOfDay();
    if (tod === 'DAY') {
      this.scratchTargetWater.copy(DAY_WATER);
      this.scratchTargetDeep.copy(DAY_DEEP);
    } else if (tod === 'SUNSET') {
      this.scratchTargetWater.copy(SUNSET_WATER);
      this.scratchTargetDeep.copy(SUNSET_DEEP);
    } else {
      this.scratchTargetWater.copy(NIGHT_WATER);
      this.scratchTargetDeep.copy(NIGHT_DEEP);
    }

    this.waterUniforms.uWaterColor.value.lerp(
      this.scratchTargetWater,
      lerpAlpha
    );
    this.waterUniforms.uDeepColor.value.lerp(this.scratchTargetDeep, lerpAlpha);
  }
}
