import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  CHUNK_SIZE,
  CollisionGroup,
  chunkKey,
  makeCollisionGroups,
  worldToChunk,
  type ChunkBuilding,
  type ChunkData,
  type IChunkStreamer,
  type IEngine,
  type MapManifestChunkEntry,
  type MapManifestData,
  type PedestrianPathsData,
  type Point2D,
  type RoadGraphData,
  type RoadNode,
  type SeawallData,
} from '../core/types';
import {
  createProceduralTextures,
  type WorldProceduralTextures,
} from './ProceduralTextures';

const WORLD_STATIC_FILTER =
  CollisionGroup.VEHICLE_CHASSIS |
  CollisionGroup.PLAYER_BODY |
  CollisionGroup.PEDESTRIAN |
  CollisionGroup.PROJECTILE;

const URBAN_GROUND_HEX = 0x5a5853;
const WANKHEDE_TURF_HEX = 0x3b7d38;
const WANKHEDE_MAST_HEX = 0xd8dce2;

interface LoadedChunkRecord {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  rigidBody: RAPIER.RigidBody | null;
  hasBuildingMesh: boolean;
}

function normalizeForMerge(
  geom: THREE.BufferGeometry,
  vertexColorRgb?: readonly [number, number, number]
): THREE.BufferGeometry {
  const g = geom.index !== null ? geom.toNonIndexed() : geom;
  if (g !== geom) geom.dispose();

  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }

  const pos = g.getAttribute('position');
  const vertCount = pos ? pos.count : 0;

  if (!g.getAttribute('uv')) {
    g.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(new Float32Array(vertCount * 2), 2)
    );
  }

  if (vertexColorRgb) {
    const colors = new Float32Array(vertCount * 3);
    const [r, gr, b] = vertexColorRgb;
    for (let i = 0; i < vertCount; i++) {
      const idx = i * 3;
      colors[idx] = r;
      colors[idx + 1] = gr;
      colors[idx + 2] = b;
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }

  for (const attr of Object.keys(g.attributes)) {
    const keep =
      attr === 'position' ||
      attr === 'normal' ||
      attr === 'uv' ||
      (vertexColorRgb !== undefined && attr === 'color');
    if (!keep) {
      g.deleteAttribute(attr);
    }
  }

  return g;
}

function mergeBucket(
  geoms: THREE.BufferGeometry[]
): THREE.BufferGeometry | null {
  if (geoms.length === 0) return null;
  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) {
    g.dispose();
  }
  return merged ?? null;
}

function buildRibbonGeometry(
  points: readonly Point2D[],
  width: number,
  y: number,
  uScale: number,
  vScaleMeters: number
): THREE.BufferGeometry | null {
  if (points.length < 2) return null;

  const halfW = width * 0.5;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  // Precompute smoothed right-hand normals at each vertex for watertight joints
  const rx: number[] = new Array<number>(points.length);
  const rz: number[] = new Array<number>(points.length);
  const cumDist: number[] = new Array<number>(points.length);
  cumDist[0] = 0;

  for (let i = 0; i < points.length; i++) {
    let tx = 0;
    let tz = 0;

    if (i > 0) {
      const pPrev = points[i - 1]!;
      const pCurr = points[i]!;
      const dx = pCurr[0] - pPrev[0];
      const dz = pCurr[1] - pPrev[1];
      const len = Math.hypot(dx, dz);
      cumDist[i] = cumDist[i - 1]! + len;
      if (len > 1e-5) {
        tx += dx / len;
        tz += dz / len;
      }
    }
    if (i < points.length - 1) {
      const pCurr = points[i]!;
      const pNext = points[i + 1]!;
      const dx = pNext[0] - pCurr[0];
      const dz = pNext[1] - pCurr[1];
      const len = Math.hypot(dx, dz);
      if (len > 1e-5) {
        tx += dx / len;
        tz += dz / len;
      }
    }

    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;
    // Right vector in XZ plane (+Y up): R = (-tz, tx)
    rx[i] = -tz;
    rz[i] = tx;
  }

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i]!;
    const p1 = points[i + 1]!;
    const r0x = rx[i]!;
    const r0z = rz[i]!;
    const r1x = rx[i + 1]!;
    const r1z = rz[i + 1]!;

    const l0x = p0[0] - halfW * r0x;
    const l0z = p0[1] - halfW * r0z;
    const g0x = p0[0] + halfW * r0x;
    const g0z = p0[1] + halfW * r0z;

    const l1x = p1[0] - halfW * r1x;
    const l1z = p1[1] - halfW * r1z;
    const g1x = p1[0] + halfW * r1x;
    const g1z = p1[1] + halfW * r1z;

    const v0 = cumDist[i]! / vScaleMeters;
    const v1 = cumDist[i + 1]! / vScaleMeters;

    // (+Y upward winding): (l0, g0, l1) and (g0, g1, l1)
    positions.push(
      l0x,
      y,
      l0z,
      g0x,
      y,
      g0z,
      l1x,
      y,
      l1z,
      g0x,
      y,
      g0z,
      g1x,
      y,
      g1z,
      l1x,
      y,
      l1z
    );
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uvs.push(0, v0, uScale, v0, 0, v1, uScale, v0, uScale, v1, 0, v1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

function computeCentroid(ring: readonly Point2D[]): Point2D {
  let len = ring.length;
  if (len > 1) {
    const first = ring[0]!;
    const last = ring[len - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-3) {
      len -= 1;
    }
  }
  if (len === 0) return [0, 0];
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < len; i++) {
    sx += ring[i]![0];
    sz += ring[i]![1];
  }
  return [sx / len, sz / len];
}

function scaleRing(
  ring: readonly Point2D[],
  cx: number,
  cz: number,
  factor: number
): Point2D[] {
  const out: Point2D[] = new Array<Point2D>(ring.length);
  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i]!;
    out[i] = [cx + (x - cx) * factor, cz + (z - cz) * factor];
  }
  return out;
}

function signedAreaXZ(ring: readonly Point2D[]): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

function buildExtrudedBuildingPart(
  footprint: readonly Point2D[],
  holes: readonly Point2D[][] | undefined,
  baseY: number,
  height: number,
  rgb: readonly [number, number, number]
): THREE.BufferGeometry | null {
  if (footprint.length < 3 || height <= 0) return null;

  const shape = new THREE.Shape();
  const p0 = footprint[0]!;
  shape.moveTo(p0[0], -p0[1]);
  for (let i = 1; i < footprint.length; i++) {
    const p = footprint[i]!;
    shape.lineTo(p[0], -p[1]);
  }
  shape.closePath();

  if (holes) {
    for (const hole of holes) {
      if (hole.length < 3) continue;
      const path = new THREE.Path();
      const h0 = hole[0]!;
      path.moveTo(h0[0], -h0[1]);
      for (let i = 1; i < hole.length; i++) {
        const h = hole[i]!;
        path.lineTo(h[0], -h[1]);
      }
      path.closePath();
      shape.holes.push(path);
    }
  }

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    steps: 1,
  });

  // Map (shapeX, shapeY, depthZ) -> (worldX, +Y, worldZ) with det=+1
  geom.rotateX(-Math.PI / 2);
  if (baseY !== 0) {
    geom.translate(0, baseY, 0);
  }

  const uvAttr = geom.getAttribute('uv');
  if (uvAttr) {
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) / 24, uvAttr.getY(i) / 24);
    }
  }

  return normalizeForMerge(geom, rgb);
}

function buildBuildingWindowsGeometry(
  building: ChunkBuilding
): THREE.BufferGeometry | null {
  const ring = building.footprint;
  if (ring.length < 3 || building.height < 6) return null;

  let topY = building.height - 1.5;
  if (building.landmarkId === 'air_india') topY = 81.0;
  else if (building.landmarkId === 'trident') topY = 104.5;
  const botY = 3.5;
  if (topY <= botY + 0.5) return null;

  const area = signedAreaXZ(ring);
  const sign = area >= 0 ? 1 : -1;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  let cumDist = 0;
  const vTop = (topY - botY) / 28.0;

  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.5) continue;

    // Outward normal in XZ
    const nx = (sign * dz) / segLen;
    const nz = (-sign * dx) / segLen;

    const offset = 0.06;
    const ax = a[0] + nx * offset;
    const az = a[1] + nz * offset;
    const bx = b[0] + nx * offset;
    const bz = b[1] + nz * offset;

    const u0 = cumDist / 24.0;
    const u1 = (cumDist + segLen) / 24.0;
    cumDist += segLen;

    if (sign > 0) {
      // (+Y) x (+T) = +N => (aBot, aTop, bTop) and (aBot, bTop, bBot)
      positions.push(
        ax,
        botY,
        az,
        ax,
        topY,
        az,
        bx,
        topY,
        bz,
        ax,
        botY,
        az,
        bx,
        topY,
        bz,
        bx,
        botY,
        bz
      );
      uvs.push(u0, 0, u0, vTop, u1, vTop, u0, 0, u1, vTop, u1, 0);
    } else {
      // (+T) x (+Y) = +N => (aBot, bTop, aTop) and (aBot, bBot, bTop)
      positions.push(
        ax,
        botY,
        az,
        bx,
        topY,
        bz,
        ax,
        topY,
        az,
        ax,
        botY,
        az,
        bx,
        botY,
        bz,
        bx,
        topY,
        bz
      );
      uvs.push(u0, 0, u1, vTop, u0, vTop, u0, 0, u1, 0, u1, vTop);
    }

    for (let k = 0; k < 6; k++) {
      normals.push(nx, 0, nz);
    }
  }

  if (positions.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geom;
}

function buildPolygonFlatGeometry(
  outerRing: readonly Point2D[],
  holeRings: readonly Point2D[][] | undefined,
  y: number,
  rgb: readonly [number, number, number]
): THREE.BufferGeometry | null {
  if (outerRing.length < 3) return null;

  const contour: THREE.Vector2[] = outerRing.map(
    (p) => new THREE.Vector2(p[0], p[1])
  );
  const holes: THREE.Vector2[][] = (holeRings ?? []).map((ring) =>
    ring.map((p) => new THREE.Vector2(p[0], p[1]))
  );

  const faces = THREE.ShapeUtils.triangulateShape(contour, holes);
  if (faces.length === 0) return null;

  const allPts: THREE.Vector2[] = [...contour];
  for (const h of holes) {
    for (const pt of h) {
      allPts.push(pt);
    }
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  for (const face of faces) {
    const ia = face[0]!;
    const ib = face[1]!;
    const ic = face[2]!;
    const a = allPts[ia]!;
    const b = allPts[ib]!;
    const c = allPts[ic]!;

    const orient = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(orient) < 1e-4) continue;

    // For (x, 0, z), (+Y) winding is (a, c, b) if orient > 0, else (a, b, c)
    const p1 = a;
    const p2 = orient > 0 ? c : b;
    const p3 = orient > 0 ? b : c;

    positions.push(p1.x, y, p1.y, p2.x, y, p2.y, p3.x, y, p3.y);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    uvs.push(
      p1.x / 20,
      p1.y / 20,
      p2.x / 20,
      p2.y / 20,
      p3.x / 20,
      p3.y / 20
    );
  }

  if (positions.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return normalizeForMerge(geom, rgb);
}

function isFullChunkSquare(
  landPolygons: readonly Point2D[][][],
  cx: number,
  cz: number
): boolean {
  if (landPolygons.length !== 1) return false;
  const poly = landPolygons[0]!;
  if (poly.length !== 1) return false;
  const ring = poly[0]!;
  let count = ring.length;
  if (count === 5) {
    const first = ring[0]!;
    const last = ring[4]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-2) {
      count = 4;
    }
  }
  if (count !== 4) return false;

  const x0 = cx * CHUNK_SIZE;
  const x1 = x0 + CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  const z1 = z0 + CHUNK_SIZE;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < 4; i++) {
    const [px, pz] = ring[i]!;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (pz < minZ) minZ = pz;
    if (pz > maxZ) maxZ = pz;
    const onX = Math.abs(px - x0) < 0.15 || Math.abs(px - x1) < 0.15;
    const onZ = Math.abs(pz - z0) < 0.15 || Math.abs(pz - z1) < 0.15;
    if (!onX || !onZ) return false;
  }

  return (
    Math.abs(minX - x0) < 0.15 &&
    Math.abs(maxX - x1) < 0.15 &&
    Math.abs(minZ - z0) < 0.15 &&
    Math.abs(maxZ - z1) < 0.15
  );
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load ${url}: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

export class ChunkStreamer implements IChunkStreamer {
  private readonly engine: IEngine;
  private readonly textures: WorldProceduralTextures;
  private readonly ownsTextures: boolean;

  private manifest: MapManifestData | null = null;
  private roadGraph: RoadGraphData | null = null;
  private seawall: SeawallData | null = null;
  private pedestrianPaths: PedestrianPathsData | null = null;

  private readonly manifestMap = new Map<string, MapManifestChunkEntry>();
  private readonly chunkDataCache = new Map<string, ChunkData>();
  private readonly loadedChunks = new Map<string, LoadedChunkRecord>();
  private readonly loadingKeys = new Set<string>();
  private desiredKeys = new Set<string>();

  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private buildingMeshesCount = 0;
  private disposed = false;

  private readonly scratchColor = new THREE.Color();

  constructor(engine: IEngine, textures?: WorldProceduralTextures) {
    this.engine = engine;
    if (textures) {
      this.textures = textures;
      this.ownsTextures = false;
    } else {
      this.textures = createProceduralTextures();
      this.ownsTextures = true;
    }
  }

  async init(): Promise<void> {
    this.disposed = false;

    const [manifest, roadGraph, seawall, pedestrianPaths] = await Promise.all([
      fetchJson<MapManifestData>('/map-chunks/manifest.json'),
      fetchJson<RoadGraphData>('/map-chunks/road_graph.json'),
      fetchJson<SeawallData>('/map-chunks/seawall.json'),
      fetchJson<PedestrianPathsData>('/map-chunks/pedestrian_paths.json'),
    ]);

    if (this.disposed) return;

    this.manifest = manifest;
    this.roadGraph = roadGraph;
    this.seawall = seawall;
    this.pedestrianPaths = pedestrianPaths;

    this.manifestMap.clear();
    for (const entry of manifest.chunks) {
      this.manifestMap.set(entry.key, entry);
    }

    this.configureSharedMaterials();

    const { x, z } = manifest.spawnPoint;
    const { cx, cz } = worldToChunk(x, z);
    this.lastCenterCx = cx;
    this.lastCenterCz = cz;
    await this.streamAround(cx, cz);
  }

  updateFocusPosition(worldX: number, worldZ: number): void {
    if (this.disposed || !this.manifest) return;
    const { cx, cz } = worldToChunk(worldX, worldZ);
    if (cx === this.lastCenterCx && cz === this.lastCenterCz) return;
    this.lastCenterCx = cx;
    this.lastCenterCz = cz;
    void this.streamAround(cx, cz);
  }

  getActiveChunkCount(): number {
    return this.loadedChunks.size;
  }

  isPointInLoadedChunk(x: number, z: number): boolean {
    const { cx, cz } = worldToChunk(x, z);
    return this.loadedChunks.has(chunkKey(cx, cz));
  }

  getBuildingMeshesCount(): number {
    return this.buildingMeshesCount;
  }

  getManifest(): MapManifestData {
    if (!this.manifest) {
      throw new Error('ChunkStreamer.getManifest() called before init()');
    }
    return this.manifest;
  }

  getRoadGraph(): RoadGraphData {
    if (!this.roadGraph) {
      throw new Error('ChunkStreamer.getRoadGraph() called before init()');
    }
    return this.roadGraph;
  }

  getSeawall(): SeawallData {
    if (!this.seawall) {
      throw new Error('ChunkStreamer.getSeawall() called before init()');
    }
    return this.seawall;
  }

  getPedestrianPaths(): PedestrianPathsData {
    if (!this.pedestrianPaths) {
      throw new Error('ChunkStreamer.getPedestrianPaths() called before init()');
    }
    return this.pedestrianPaths;
  }

  findNearestRoadNode(x: number, z: number): RoadNode | null {
    if (!this.roadGraph || this.roadGraph.nodes.length === 0) return null;
    let bestLoadedNode: RoadNode | null = null;
    let bestLoadedD2 = Infinity;
    let bestAnyNode: RoadNode | null = null;
    let bestAnyD2 = Infinity;
    const nodes = this.roadGraph.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      const dx = node.x - x;
      const dz = node.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestAnyD2) {
        bestAnyD2 = d2;
        bestAnyNode = node;
      }
      if (this.isPointInLoadedChunk(node.x, node.z) && d2 < bestLoadedD2) {
        bestLoadedD2 = d2;
        bestLoadedNode = node;
      }
    }
    return bestLoadedNode ?? bestAnyNode;
  }

  dispose(): void {
    this.disposed = true;
    this.desiredKeys.clear();
    for (const key of Array.from(this.loadedChunks.keys())) {
      this.unloadChunk(key);
    }
    this.loadingKeys.clear();
    this.chunkDataCache.clear();
    if (this.ownsTextures) {
      this.textures.dispose();
    }
  }

  private configureSharedMaterials(): void {
    const mats = this.engine.materials;

    mats.artDecoFacade.map = this.textures.artDecoFacade;
    mats.artDecoFacade.vertexColors = true;
    mats.artDecoFacade.roughness = 0.85;
    mats.artDecoFacade.needsUpdate = true;

    mats.buildingWindows.map = this.textures.buildingWindowsMap;
    mats.buildingWindows.emissiveMap = this.textures.buildingWindowsEmissive;
    mats.buildingWindows.emissive.setHex(0xffffff);
    mats.buildingWindows.alphaTest = 0.5;
    mats.buildingWindows.transparent = false;
    mats.buildingWindows.polygonOffset = true;
    mats.buildingWindows.polygonOffsetFactor = -1;
    mats.buildingWindows.polygonOffsetUnits = -1;
    mats.buildingWindows.roughness = 0.25;
    mats.buildingWindows.metalness = 0.3;
    mats.buildingWindows.needsUpdate = true;

    mats.roadAsphalt.map = this.textures.roadAsphalt;
    mats.roadAsphalt.roughness = 0.9;
    mats.roadAsphalt.needsUpdate = true;

    mats.sidewalkConcrete.map = this.textures.promenadeTile;
    mats.sidewalkConcrete.roughness = 0.88;
    mats.sidewalkConcrete.needsUpdate = true;

    mats.parkGround.vertexColors = true;
    mats.parkGround.roughness = 0.95;
    mats.parkGround.needsUpdate = true;
  }

  private async streamAround(centerCx: number, centerCz: number): Promise<void> {
    const nextDesired = new Set<string>();
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        nextDesired.add(chunkKey(centerCx + dx, centerCz + dz));
      }
    }
    this.desiredKeys = nextDesired;

    // Unload chunks outside the 3x3 window
    for (const key of Array.from(this.loadedChunks.keys())) {
      if (!nextDesired.has(key)) {
        this.unloadChunk(key);
      }
    }

    // Load missing chunks within the 3x3 window
    const loadPromises: Promise<void>[] = [];
    for (const key of nextDesired) {
      if (this.loadedChunks.has(key) || this.loadingKeys.has(key)) continue;
      const entry = this.manifestMap.get(key);
      if (!entry) continue;
      loadPromises.push(this.loadAndMountChunk(entry));
    }

    if (loadPromises.length > 0) {
      await Promise.all(loadPromises);
    }
  }

  private unloadChunk(key: string): void {
    const record = this.loadedChunks.get(key);
    if (!record) return;

    this.engine.scene.remove(record.group);
    record.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        // Dispose only per-chunk merged BufferGeometry; NEVER dispose shared engine.materials!
        obj.geometry.dispose();
      }
    });

    if (record.rigidBody) {
      this.engine.physics.world.removeRigidBody(record.rigidBody);
    }

    if (record.hasBuildingMesh) {
      this.buildingMeshesCount = Math.max(0, this.buildingMeshesCount - 1);
    }

    this.loadedChunks.delete(key);
    this.engine.eventBus.emit('CHUNK_UNLOADED', {
      key: record.key,
      cx: record.cx,
      cz: record.cz,
    });
  }

  private async loadAndMountChunk(entry: MapManifestChunkEntry): Promise<void> {
    const { key } = entry;
    this.loadingKeys.add(key);

    try {
      let data = this.chunkDataCache.get(key);
      if (!data) {
        data = await fetchJson<ChunkData>(`/map-chunks/${entry.file}`);
        this.chunkDataCache.set(key, data);
      }

      if (
        this.disposed ||
        !this.desiredKeys.has(key) ||
        this.loadedChunks.has(key)
      ) {
        return;
      }

      this.mountChunk(key, data);
    } finally {
      this.loadingKeys.delete(key);
    }
  }

  private mountChunk(key: string, data: ChunkData): void {
    const group = new THREE.Group();
    group.name = `chunk_${key}`;

    const mats = this.engine.materials;
    const roadGeoms: THREE.BufferGeometry[] = [];
    const sidewalkGeoms: THREE.BufferGeometry[] = [];
    const facadeGeoms: THREE.BufferGeometry[] = [];
    const windowGeoms: THREE.BufferGeometry[] = [];
    const groundGeoms: THREE.BufferGeometry[] = [];
    const floodlightGeoms: THREE.BufferGeometry[] = [];

    // 1. Roads
    for (const road of data.roads) {
      const g = buildRibbonGeometry(road.points, road.width, 0.02, 1.0, 10.0);
      if (g) roadGeoms.push(normalizeForMerge(g));
    }

    // 2. Sidewalks
    for (const sw of data.sidewalks) {
      const g = buildRibbonGeometry(
        sw.points,
        sw.width,
        0.08,
        sw.width / 4.0,
        4.0
      );
      if (g) sidewalkGeoms.push(normalizeForMerge(g));
    }

    // 3. Buildings & Landmarks
    for (const b of data.buildings) {
      this.appendBuildingGeometry(b, facadeGeoms, windowGeoms, groundGeoms, floodlightGeoms);
    }

    // 4. Urban land surface visuals from chunk.landPolygons
    this.scratchColor.setHex(URBAN_GROUND_HEX);
    const groundRgb: [number, number, number] = [
      this.scratchColor.r,
      this.scratchColor.g,
      this.scratchColor.b,
    ];
    for (const poly of data.landPolygons) {
      const outer = poly[0];
      if (!outer || outer.length < 3) continue;
      const holes = poly.length > 1 ? poly.slice(1) : undefined;
      const g = buildPolygonFlatGeometry(outer, holes, 0.0, groundRgb);
      if (g) groundGeoms.push(g);
    }

    // Merge each bucket into <= 1 Mesh per shared material
    const roadMerged = mergeBucket(roadGeoms);
    if (roadMerged) {
      const m = new THREE.Mesh(roadMerged, mats.roadAsphalt);
      m.castShadow = false;
      m.receiveShadow = true;
      group.add(m);
    }

    const swMerged = mergeBucket(sidewalkGeoms);
    if (swMerged) {
      const m = new THREE.Mesh(swMerged, mats.sidewalkConcrete);
      m.castShadow = false;
      m.receiveShadow = true;
      group.add(m);
    }

    let facadeMesh: THREE.Mesh | null = null;
    const facadeMerged = mergeBucket(facadeGeoms);
    if (facadeMerged) {
      facadeMesh = new THREE.Mesh(facadeMerged, mats.artDecoFacade);
      facadeMesh.castShadow = true;
      facadeMesh.receiveShadow = true;
      group.add(facadeMesh);
    }

    const windowsMerged = mergeBucket(windowGeoms);
    if (windowsMerged) {
      const m = new THREE.Mesh(windowsMerged, mats.buildingWindows);
      m.castShadow = false;
      m.receiveShadow = false;
      group.add(m);
    }

    const groundMerged = mergeBucket(groundGeoms);
    if (groundMerged) {
      const m = new THREE.Mesh(groundMerged, mats.parkGround);
      m.castShadow = false;
      m.receiveShadow = true;
      group.add(m);
    }

    const floodlightMerged = mergeBucket(floodlightGeoms);
    if (floodlightMerged) {
      const m = new THREE.Mesh(floodlightMerged, mats.stadiumFloodlight);
      m.castShadow = false;
      m.receiveShadow = false;
      group.add(m);
    }

    // 5. Rapier Physics Colliders (1 Fixed body per chunk)
    const rigidBody = this.buildChunkPhysics(data, facadeMesh);

    this.engine.scene.add(group);
    const hasBuildingMesh = facadeMesh !== null;
    if (hasBuildingMesh) {
      this.buildingMeshesCount += 1;
    }

    this.loadedChunks.set(key, {
      key,
      cx: data.cx,
      cz: data.cz,
      group,
      rigidBody,
      hasBuildingMesh,
    });

    this.engine.eventBus.emit('CHUNK_LOADED', {
      key,
      cx: data.cx,
      cz: data.cz,
    });
  }

  private appendBuildingGeometry(
    b: ChunkBuilding,
    facadeGeoms: THREE.BufferGeometry[],
    windowGeoms: THREE.BufferGeometry[],
    groundGeoms: THREE.BufferGeometry[],
    floodlightGeoms: THREE.BufferGeometry[]
  ): void {
    this.scratchColor.setHex(b.colorHex);
    const rgb: [number, number, number] = [
      this.scratchColor.r,
      this.scratchColor.g,
      this.scratchColor.b,
    ];

    if (b.landmarkId === 'air_india') {
      const [cx, cz] = computeCentroid(b.footprint);
      const base = buildExtrudedBuildingPart(b.footprint, b.holes, 0, 82, rgb);
      const t1 = buildExtrudedBuildingPart(
        scaleRing(b.footprint, cx, cz, 0.78),
        undefined,
        82,
        13.5,
        rgb
      );
      const t2 = buildExtrudedBuildingPart(
        scaleRing(b.footprint, cx, cz, 0.52),
        undefined,
        95.5,
        9.5,
        rgb
      );
      const spire = new THREE.BoxGeometry(1.0, 12.0, 1.0);
      spire.translate(cx, 111.0, cz);
      if (base) facadeGeoms.push(base);
      if (t1) facadeGeoms.push(t1);
      if (t2) facadeGeoms.push(t2);
      facadeGeoms.push(normalizeForMerge(spire, rgb));
    } else if (b.landmarkId === 'trident') {
      const [cx, cz] = computeCentroid(b.footprint);
      const podium = buildExtrudedBuildingPart(
        b.footprint,
        b.holes,
        0,
        18,
        rgb
      );
      const tower = buildExtrudedBuildingPart(
        scaleRing(b.footprint, cx, cz, 0.85),
        undefined,
        18,
        88,
        rgb
      );
      const crown = buildExtrudedBuildingPart(
        scaleRing(b.footprint, cx, cz, 0.65),
        undefined,
        106,
        9,
        rgb
      );
      if (podium) facadeGeoms.push(podium);
      if (tower) facadeGeoms.push(tower);
      if (crown) facadeGeoms.push(crown);
    } else if (b.landmarkId === 'oberoi') {
      const [cx, cz] = computeCentroid(b.footprint);
      const podium = buildExtrudedBuildingPart(
        b.footprint,
        b.holes,
        0,
        14,
        rgb
      );
      const tower = buildExtrudedBuildingPart(
        scaleRing(b.footprint, cx, cz, 0.88),
        undefined,
        14,
        56,
        rgb
      );
      if (podium) facadeGeoms.push(podium);
      if (tower) facadeGeoms.push(tower);
    } else if (b.landmarkId === 'wankhede') {
      const bowl = buildExtrudedBuildingPart(
        b.footprint,
        b.holes,
        0,
        b.height,
        rgb
      );
      if (bowl) facadeGeoms.push(bowl);

      // Lush cricket outfield turf inside stadium hole
      if (b.holes && b.holes[0] && b.holes[0].length >= 3) {
        this.scratchColor.setHex(WANKHEDE_TURF_HEX);
        const turfRgb: [number, number, number] = [
          this.scratchColor.r,
          this.scratchColor.g,
          this.scratchColor.b,
        ];
        const turf = buildPolygonFlatGeometry(b.holes[0], undefined, 0.08, turfRgb);
        if (turf) groundGeoms.push(turf);
      }

      // 4 Wankhede floodlight pylon masts + angled stadiumFloodlight banks (main bowl only)
      if (b.id === 'rel/7432173' || Boolean(b.holes && b.holes.length > 0)) {
        const [cx, cz] = computeCentroid(b.footprint);
        this.scratchColor.setHex(WANKHEDE_MAST_HEX);
        const mastRgb: [number, number, number] = [
          this.scratchColor.r,
          this.scratchColor.g,
          this.scratchColor.b,
        ];
        const angles = [
          Math.PI * 0.25,
          Math.PI * 0.75,
          Math.PI * 1.25,
          Math.PI * 1.75,
        ];
        const mastRadius = 88;
        for (const ang of angles) {
          const mx = cx + Math.cos(ang) * mastRadius;
          const mz = cz + Math.sin(ang) * mastRadius;

          const mast = new THREE.CylinderGeometry(0.65, 1.15, 58, 8);
          mast.translate(mx, 29, mz);
          facadeGeoms.push(normalizeForMerge(mast, mastRgb));

          const head = new THREE.BoxGeometry(10.0, 6.0, 2.2);
          head.rotateX(0.35);
          head.rotateY(Math.atan2(cx - mx, cz - mz));
          head.translate(mx, 57.5, mz);
          floodlightGeoms.push(normalizeForMerge(head));
        }
      }
    } else {
      const g = buildExtrudedBuildingPart(
        b.footprint,
        b.holes,
        0,
        b.height,
        rgb
      );
      if (g) facadeGeoms.push(g);
    }

    // Window strip overlay for buildings >= 6m (excluding open-bowl Wankhede)
    if (b.height >= 6 && b.landmarkId !== 'wankhede') {
      const wg = buildBuildingWindowsGeometry(b);
      if (wg) windowGeoms.push(normalizeForMerge(wg));
    }
  }

  private buildChunkPhysics(
    data: ChunkData,
    facadeMesh: THREE.Mesh | null
  ): RAPIER.RigidBody | null {
    const hasLand = data.landPolygons.length > 0;
    const hasBuilding = facadeMesh !== null;
    if (!hasLand && !hasBuilding) return null;

    const { world, rapier } = this.engine.physics;
    const body = world.createRigidBody(rapier.RigidBodyDesc.fixed());
    const groundGroups = makeCollisionGroups(
      CollisionGroup.WORLD_GROUND,
      WORLD_STATIC_FILTER
    );

    // 1. WORLD_GROUND strictly from chunk.landPolygons (never spawn over empty sea!)
    if (hasLand) {
      if (isFullChunkSquare(data.landPolygons, data.cx, data.cz)) {
        const centerX = data.cx * CHUNK_SIZE + CHUNK_SIZE * 0.5;
        const centerZ = data.cz * CHUNK_SIZE + CHUNK_SIZE * 0.5;
        const desc = rapier.ColliderDesc.cuboid(
          CHUNK_SIZE * 0.5,
          0.25,
          CHUNK_SIZE * 0.5
        )
          .setTranslation(centerX, -0.25, centerZ)
          .setCollisionGroups(groundGroups);
        world.createCollider(desc, body);
      } else {
        this.createClippedLandCollider(data.landPolygons, body, groundGroups);
      }
    }

    // 2. WORLD_BUILDING trimesh from merged facade geometry
    if (facadeMesh) {
      const posAttr = facadeMesh.geometry.getAttribute('position');
      if (posAttr && posAttr.count >= 3) {
        const verts = new Float32Array(posAttr.count * 3);
        const src = posAttr.array as Float32Array;
        verts.set(src.subarray(0, posAttr.count * 3));
        const indices = new Uint32Array(posAttr.count);
        for (let i = 0; i < posAttr.count; i++) {
          indices[i] = i;
        }
        const bldgDesc = rapier.ColliderDesc.trimesh(
          verts,
          indices,
          rapier.TriMeshFlags.MERGE_DUPLICATE_VERTICES
        ).setCollisionGroups(
          makeCollisionGroups(
            CollisionGroup.WORLD_BUILDING,
            WORLD_STATIC_FILTER
          )
        );
        world.createCollider(bldgDesc, body);
      }
    }

    return body;
  }

  private createClippedLandCollider(
    landPolygons: readonly Point2D[][][],
    body: RAPIER.RigidBody,
    collisionGroups: number
  ): void {
    const { world, rapier } = this.engine.physics;
    const vertList: number[] = [];
    const idxList: number[] = [];
    let vertexBase = 0;

    for (const poly of landPolygons) {
      const outer = poly[0];
      if (!outer || outer.length < 3) continue;

      const contour: THREE.Vector2[] = outer.map(
        (p) => new THREE.Vector2(p[0], p[1])
      );
      const holes: THREE.Vector2[][] = poly
        .slice(1)
        .filter((h) => h.length >= 3)
        .map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));

      // triangulateShape mutates input arrays via removeDupEndPts
      const faces = THREE.ShapeUtils.triangulateShape(contour, holes);
      if (faces.length === 0 || contour.length < 3) continue;

      const allPts: THREE.Vector2[] = [...contour];
      for (const h of holes) {
        for (const pt of h) {
          allPts.push(pt);
        }
      }
      const n = allPts.length;

      // Top vertices [0 .. n-1] at y = 0.0, bottom vertices [n .. 2n-1] at y = -0.5
      for (let i = 0; i < n; i++) {
        const p = allPts[i]!;
        vertList.push(p.x, 0.0, p.y);
      }
      for (let i = 0; i < n; i++) {
        const p = allPts[i]!;
        vertList.push(p.x, -0.5, p.y);
      }

      // Top (+Y) & bottom (-Y) faces
      for (const face of faces) {
        const ia = face[0]!;
        const ib = face[1]!;
        const ic = face[2]!;
        const a = allPts[ia]!;
        const b = allPts[ib]!;
        const c = allPts[ic]!;
        const orient = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if (Math.abs(orient) < 1e-4) continue;

        if (orient > 0) {
          idxList.push(vertexBase + ia, vertexBase + ic, vertexBase + ib);
          idxList.push(
            vertexBase + n + ia,
            vertexBase + n + ib,
            vertexBase + n + ic
          );
        } else {
          idxList.push(vertexBase + ia, vertexBase + ib, vertexBase + ic);
          idxList.push(
            vertexBase + n + ia,
            vertexBase + n + ic,
            vertexBase + n + ib
          );
        }
      }

      // Vertical boundary skirts along outer contour & holes so slab is watertight
      const addSkirt = (ringStart: number, ringLen: number): void => {
        for (let i = 0; i < ringLen; i++) {
          const i0 = vertexBase + ringStart + i;
          const i1 = vertexBase + ringStart + ((i + 1) % ringLen);
          const b0 = i0 + n;
          const b1 = i1 + n;
          idxList.push(i0, i1, b1, i0, b1, b0);
        }
      };

      addSkirt(0, contour.length);
      let offset = contour.length;
      for (const h of holes) {
        addSkirt(offset, h.length);
        offset += h.length;
      }

      vertexBase += n * 2;
    }

    if (vertList.length === 0 || idxList.length === 0) return;

    const desc = rapier.ColliderDesc.trimesh(
      new Float32Array(vertList),
      new Uint32Array(idxList),
      rapier.TriMeshFlags.FIX_INTERNAL_EDGES
    ).setCollisionGroups(collisionGroups);
    world.createCollider(desc, body);
  }
}
