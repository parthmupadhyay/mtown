import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHUNK_SIZE,
  DEG_TO_RAD,
  EARTH_RADIUS_M,
  LAT0,
  LON0,
  chunkKey,
  projectLatLon,
  type ChunkBuilding,
  type ChunkData,
  type ChunkRoad,
  type ChunkSidewalk,
  type LandmarkId,
  type MapManifestChunkEntry,
  type MapManifestData,
  type PedestrianPathsData,
  type Point2D,
  type RoadEdge,
  type RoadGraphData,
  type RoadNode,
  type SeawallData,
  type SeawallPoint,
} from '../src/core/types.ts';

// ============================================================================
// Raw OSM Types
// ============================================================================

interface OsmNode {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

interface OsmWay {
  type: 'way';
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
}

interface OsmRelationMember {
  type: 'node' | 'way' | 'relation';
  ref: number;
  role: string;
}

interface OsmRelation {
  type: 'relation';
  id: number;
  members: OsmRelationMember[];
  tags?: Record<string, string>;
}

type OsmElement = OsmNode | OsmWay | OsmRelation;

interface OsmDataset {
  elements: OsmElement[];
}

interface RawVisualRoad {
  points: Point2D[];
  width: number;
  lanes: number;
  oneway: boolean;
}

// ============================================================================
// Constants & Helpers
// ============================================================================

const PLAYABLE_BOUNDS = {
  minX: -1600,
  maxX: 750,
  minZ: -1850,
  maxZ: 2000,
} as const;

const MIN_CX = -7;
const MAX_CX = 2;
const MIN_CZ = -8;
const MAX_CZ = 7;

const DRIVABLE_HIGHWAYS = new Set([
  'motorway',
  'motorway_link',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'residential',
  'unclassified',
  'living_street',
]);

const ART_DECO_PALETTE: readonly number[] = [
  0xf3e5c8,
  0xe4c48e,
  0xe9bfa3,
  0xc8d9c6,
  0xd99b7e,
  0xdfd3be,
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function projectRounded(lat: number, lon: number): Point2D {
  const [x, z] = projectLatLon(lat, lon);
  return [round2(x), round2(z)];
}

function unprojectLat(z: number): number {
  return LAT0 - z / (DEG_TO_RAD * EARTH_RADIUS_M);
}

function inPlayableBounds(x: number, z: number): boolean {
  return (
    x >= PLAYABLE_BOUNDS.minX &&
    x <= PLAYABLE_BOUNDS.maxX &&
    z >= PLAYABLE_BOUNDS.minZ &&
    z <= PLAYABLE_BOUNDS.maxZ
  );
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function dist2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function polylineLength(pts: readonly Point2D[]): number {
  let len = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    len += dist2D(pts[i], pts[i + 1]);
  }
  return len;
}

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function signedArea2D(ring: readonly Point2D[]): number {
  let area2 = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % n];
    area2 += x1 * z2 - x2 * z1;
  }
  return area2 * 0.5;
}

function polygonCentroid(ring: readonly Point2D[]): Point2D {
  const n = ring.length;
  if (n === 0) return [0, 0];
  let area6 = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % n];
    const cross = x0 * z1 - x1 * z0;
    area6 += cross;
    cx += (x0 + x1) * cross;
    cz += (z0 + z1) * cross;
  }
  if (Math.abs(area6) < 1e-3) {
    let sx = 0;
    let sz = 0;
    for (const p of ring) {
      sx += p[0];
      sz += p[1];
    }
    return [sx / n, sz / n];
  }
  const inv = 1 / (3 * area6);
  return [cx * inv, cz * inv];
}

function pointInPolygon(pt: Point2D, poly: readonly Point2D[]): boolean {
  const [px, pz] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    const intersect =
      zi > pz !== zj > pz &&
      px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-18) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function orient2D(a: Point2D, b: Point2D, c: Point2D): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function onSegment(a: Point2D, b: Point2D, p: Point2D): boolean {
  return (
    p[0] >= Math.min(a[0], b[0]) - 1e-6 &&
    p[0] <= Math.max(a[0], b[0]) + 1e-6 &&
    p[1] >= Math.min(a[1], b[1]) - 1e-6 &&
    p[1] <= Math.max(a[1], b[1]) + 1e-6
  );
}

function segmentsIntersect(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D
): boolean {
  const o1 = orient2D(a, b, c);
  const o2 = orient2D(a, b, d);
  const o3 = orient2D(c, d, a);
  const o4 = orient2D(c, d, b);

  if (
    ((o1 > 1e-9 && o2 < -1e-9) || (o1 < -1e-9 && o2 > 1e-9)) &&
    ((o3 > 1e-9 && o4 < -1e-9) || (o3 < -1e-9 && o4 > 1e-9))
  ) {
    return true;
  }
  if (Math.abs(o1) <= 1e-9 && onSegment(a, b, c)) return true;
  if (Math.abs(o2) <= 1e-9 && onSegment(a, b, d)) return true;
  if (Math.abs(o3) <= 1e-9 && onSegment(c, d, a)) return true;
  if (Math.abs(o4) <= 1e-9 && onSegment(c, d, b)) return true;
  return false;
}

function findSelfIntersectionIndex(pts: readonly Point2D[]): number {
  for (let i = 0; i < pts.length - 1; i++) {
    for (let j = i + 2; j < pts.length - 1; j++) {
      if (segmentsIntersect(pts[i], pts[i + 1], pts[j], pts[j + 1])) {
        return i;
      }
    }
  }
  return -1;
}

function findRingSelfIntersectionIndex(ring: readonly Point2D[]): number {
  const n = ring.length;
  if (n < 4) return -1;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = ring[j];
      const d = ring[(j + 1) % n];
      if (segmentsIntersect(a, b, c, d)) {
        return i;
      }
    }
  }
  return -1;
}

function distToSegment2D(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-12) {
    return dist2D(p, a);
  }
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / lenSq, 0, 1);
  const projX = a[0] + t * dx;
  const projZ = a[1] + t * dz;
  return Math.hypot(p[0] - projX, p[1] - projZ);
}

function distToPolygonBoundary2D(p: Point2D, poly: readonly Point2D[]): number {
  let minDist = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const d = distToSegment2D(p, poly[i], poly[(i + 1) % n]);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

// ============================================================================
// Step 2: Coastline & Seawall Builder
// ============================================================================

function computeSeawallNormals(pts: readonly Point2D[]): Array<{ nx: number; nz: number }> {
  const normals: Array<{ nx: number; nz: number }> = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = i === 0 ? pts[0] : pts[i - 1];
    const next = i === n - 1 ? pts[n - 1] : pts[i + 1];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    // Land is to the left of OSM coastline direction -> (+tz, -tx)
    normals.push({ nx: tz, nz: -tx });
  }
  return normals;
}

function turningAngleDeg(a: Point2D, b: Point2D, c: Point2D): number {
  const ux = b[0] - a[0];
  const uz = b[1] - a[1];
  const vx = c[0] - b[0];
  const vz = c[1] - b[1];
  const lu = Math.hypot(ux, uz);
  const lv = Math.hypot(vx, vz);
  if (lu < 1e-6 || lv < 1e-6) return 0;
  const dot = clamp((ux * vx + uz * vz) / (lu * lv), -1, 1);
  return (Math.acos(dot) * 180) / Math.PI;
}

function chaikinLocalWindow(
  pts: Point2D[],
  startIdx: number,
  endIdx: number
): Point2D[] {
  const prefix = pts.slice(0, startIdx + 1);
  const suffix = pts.slice(endIdx);
  const mid: Point2D[] = [];
  for (let i = startIdx; i < endIdx; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    mid.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
    mid.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
  }
  return [...prefix, ...mid, ...suffix];
}

function laplacianSmoothRange(
  pts: Point2D[],
  startIdx: number,
  endIdx: number
): void {
  const lo = Math.max(1, startIdx);
  const hi = Math.min(pts.length - 2, endIdx);
  if (lo > hi) return;
  const copy = pts.map((p): Point2D => [p[0], p[1]]);
  for (let i = lo; i <= hi; i++) {
    pts[i] = [
      0.25 * copy[i - 1][0] + 0.5 * copy[i][0] + 0.25 * copy[i + 1][0],
      0.25 * copy[i - 1][1] + 0.5 * copy[i][1] + 0.25 * copy[i + 1][1],
    ];
  }
}

function buildSeawall(
  nodes: Map<number, OsmNode>,
  ways: Map<number, OsmWay>
): SeawallData {
  const wChowpatty = ways.get(625655116);
  const wMarine = ways.get(1459343475);
  const wNcpaApproach = ways.get(1459343476);
  const wNcpaTip = ways.get(625655113);

  if (!wChowpatty || !wMarine || !wNcpaApproach || !wNcpaTip) {
    throw new Error('Missing expected coastline way(s) in OSM data');
  }

  const seg1 = wChowpatty.nodes.slice(44, 60);
  const seg2 = wMarine.nodes;
  const seg3 = wNcpaApproach.nodes;
  const seg4 = wNcpaTip.nodes;

  if (
    seg1[seg1.length - 1] !== seg2[0] ||
    seg2[seg2.length - 1] !== seg3[0] ||
    seg3[seg3.length - 1] !== seg4[0]
  ) {
    throw new Error('Coastline stitch node mismatch');
  }

  const stitchedIds: number[] = [
    ...seg1,
    ...seg2.slice(1),
    ...seg3.slice(1),
    ...seg4.slice(1),
  ];

  // Locate NCPA window [5624036476 .. 486438506]
  const ncpaStartNodeIdx = stitchedIds.indexOf(5624036476);
  const ncpaEndNodeIdx = stitchedIds.indexOf(486438506);
  if (ncpaStartNodeIdx === -1 || ncpaEndNodeIdx === -1 || ncpaEndNodeIdx <= ncpaStartNodeIdx) {
    throw new Error('Could not locate NCPA corner window in stitched coastline');
  }

  let rawPts: Point2D[] = [];
  let mappedNcpaStart = -1;
  let mappedNcpaEnd = -1;

  for (let i = 0; i < stitchedIds.length; i++) {
    const n = nodes.get(stitchedIds[i]);
    if (!n) throw new Error(`Missing coastline node ${stitchedIds[i]}`);
    const pt = projectLatLon(n.lat, n.lon);
    if (rawPts.length > 0 && dist2D(rawPts[rawPts.length - 1], pt) < 1e-4) {
      if (i === ncpaStartNodeIdx) mappedNcpaStart = rawPts.length - 1;
      if (i === ncpaEndNodeIdx) mappedNcpaEnd = rawPts.length - 1;
      continue;
    }
    if (i === ncpaStartNodeIdx) mappedNcpaStart = rawPts.length;
    if (i === ncpaEndNodeIdx) mappedNcpaEnd = rawPts.length;
    rawPts.push(pt);
  }

  // Smooth NCPA corner window with 3 Chaikin passes
  let winStart = Math.max(0, mappedNcpaStart - 1);
  let winEnd = Math.min(rawPts.length - 1, mappedNcpaEnd + 1);
  for (let pass = 0; pass < 3; pass++) {
    const beforeLen = rawPts.length;
    rawPts = chaikinLocalWindow(rawPts, winStart, winEnd);
    const added = rawPts.length - beforeLen;
    winEnd += added;
  }

  // Ensure max turning angle in the NCPA window (and any sharp corner > 35 deg) is smoothed
  for (let iter = 0; iter < 12; iter++) {
    let sharpFound = false;
    for (let i = 1; i < rawPts.length - 1; i++) {
      if (turningAngleDeg(rawPts[i - 1], rawPts[i], rawPts[i + 1]) > 35) {
        sharpFound = true;
        laplacianSmoothRange(rawPts, i - 1, i + 1);
      }
    }
    if (!sharpFound) break;
  }

  // Uniform arc-length resampling (~15m)
  const cumLen: number[] = [0];
  for (let i = 1; i < rawPts.length; i++) {
    cumLen.push(cumLen[i - 1] + dist2D(rawPts[i - 1], rawPts[i]));
  }
  const totalLen = cumLen[cumLen.length - 1];
  const numSteps = Math.max(10, Math.round(totalLen / 15));
  const stepLen = totalLen / numSteps;

  let resampled: Point2D[] = [];
  let segIdx = 0;
  for (let k = 0; k <= numSteps; k++) {
    if (k === 0) {
      resampled.push([rawPts[0][0], rawPts[0][1]]);
      continue;
    }
    if (k === numSteps) {
      resampled.push([rawPts[rawPts.length - 1][0], rawPts[rawPts.length - 1][1]]);
      continue;
    }
    const target = k * stepLen;
    while (segIdx < cumLen.length - 2 && cumLen[segIdx + 1] < target) {
      segIdx++;
    }
    const s0 = cumLen[segIdx];
    const s1 = cumLen[segIdx + 1];
    const t = s1 > s0 ? (target - s0) / (s1 - s0) : 0;
    const p0 = rawPts[segIdx];
    const p1 = rawPts[segIdx + 1];
    resampled.push([
      p0[0] + (p1[0] - p0[0]) * t,
      p0[1] + (p1[1] - p0[1]) * t,
    ]);
  }

  // Verify zero self-intersections on centerline, +10m promenade offset, and -4m tetrapod offset
  for (let relax = 0; relax < 25; relax++) {
    const normals = computeSeawallNormals(resampled);
    const landOffset: Point2D[] = resampled.map((p, idx) => [
      p[0] + 10.0 * normals[idx].nx,
      p[1] + 10.0 * normals[idx].nz,
    ]);
    const seaOffset: Point2D[] = resampled.map((p, idx) => [
      p[0] - 4.0 * normals[idx].nx,
      p[1] - 4.0 * normals[idx].nz,
    ]);

    const cHit = findSelfIntersectionIndex(resampled);
    const lHit = findSelfIntersectionIndex(landOffset);
    const sHit = findSelfIntersectionIndex(seaOffset);

    if (cHit === -1 && lHit === -1 && sHit === -1) {
      break;
    }
    const hitIdx = cHit !== -1 ? cHit : lHit !== -1 ? lHit : sHit;
    laplacianSmoothRange(resampled, hitIdx - 2, hitIdx + 3);
  }

  // Final strict assertion
  const finalNormals = computeSeawallNormals(resampled);
  const finalLandOffset: Point2D[] = resampled.map((p, idx) => [
    p[0] + 10.0 * finalNormals[idx].nx,
    p[1] + 10.0 * finalNormals[idx].nz,
  ]);
  const finalSeaOffset: Point2D[] = resampled.map((p, idx) => [
    p[0] - 4.0 * finalNormals[idx].nx,
    p[1] - 4.0 * finalNormals[idx].nz,
  ]);

  if (
    findSelfIntersectionIndex(resampled) !== -1 ||
    findSelfIntersectionIndex(finalLandOffset) !== -1 ||
    findSelfIntersectionIndex(finalSeaOffset) !== -1
  ) {
    throw new Error('Seawall self-intersection check failed after smoothing');
  }

  const points: SeawallPoint[] = resampled.map((p, idx) => {
    const x = round2(p[0]);
    const z = round2(p[1]);
    return {
      x,
      z,
      nx: round4(finalNormals[idx].nx),
      nz: round4(finalNormals[idx].nz),
      isChowpatty: unprojectLat(z) >= 18.948,
    };
  });

  return { points };
}

// ============================================================================
// Step 3: Road Graph & Visual Road Strips
// ============================================================================

function defaultSpeedLimitKmh(highway: string): number {
  if (highway.startsWith('motorway')) return 60;
  if (highway.startsWith('primary')) return 60;
  if (highway.startsWith('secondary')) return 50;
  if (highway.startsWith('tertiary')) return 40;
  if (highway === 'unclassified') return 35;
  if (highway === 'residential') return 30;
  if (highway === 'living_street') return 20;
  return 35;
}

function parseSpeedLimitKmh(tags: Record<string, string>, highway: string): number {
  const raw = tags.maxspeed;
  if (raw) {
    const parsed = parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 15 && parsed <= 80) {
      return parsed;
    }
  }
  return defaultSpeedLimitKmh(highway);
}

function parseLanes(
  tags: Record<string, string>,
  highway: string,
  isOneway: boolean
): number {
  const raw = tags.lanes;
  if (raw) {
    const parsed = parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 6) {
      return parsed;
    }
  }
  if (highway === 'primary') return isOneway ? 3 : 4;
  if (highway === 'motorway') return 3;
  if (highway.endsWith('_link')) return 1;
  if (highway === 'secondary' || highway === 'tertiary') return 2;
  return isOneway ? 1 : 2;
}

interface ProcessedWayRun {
  wayId: number;
  nodeIds: number[];
  isOneway: boolean;
  lanes: number;
  speedLimitKmh: number;
  highway: string;
  name?: string;
  tags: Record<string, string>;
}

function buildRoadGraphAndVisuals(
  nodes: Map<number, OsmNode>,
  ways: Map<number, OsmWay>
): {
  roadGraph: RoadGraphData;
  visualRoads: RawVisualRoad[];
  drivableRuns: ProcessedWayRun[];
} {
  const drivableRuns: ProcessedWayRun[] = [];
  const nodeWayCount = new Map<number, number>();

  for (const way of ways.values()) {
    const tags = way.tags ?? {};
    const highway = tags.highway;
    if (!highway || !DRIVABLE_HIGHWAYS.has(highway)) continue;
    if (tags.tunnel === 'yes') continue;
    if (tags.layer !== undefined && Number(tags.layer) < 0) continue;
    if (tags.access === 'no' || tags.motor_vehicle === 'no' || tags.area === 'yes') {
      continue;
    }

    const ow = tags.oneway;
    let isOneway = false;
    let reverse = false;
    if (ow === 'yes' || ow === '1' || ow === 'true') {
      isOneway = true;
    } else if (ow === '-1' || ow === 'reverse') {
      isOneway = true;
      reverse = true;
    } else if (ow === 'no' || ow === '0' || ow === 'false') {
      isOneway = false;
    } else if (highway === 'motorway' || tags.junction === 'roundabout') {
      isOneway = true;
    }

    const lanes = parseLanes(tags, highway, isOneway);
    const speedLimitKmh = parseSpeedLimitKmh(tags, highway);

    // Split contiguous in-bounds runs of >= 2 nodes
    let currentRun: number[] = [];
    const flushRun = () => {
      if (currentRun.length >= 2) {
        const ordered = reverse ? [...currentRun].reverse() : [...currentRun];
        drivableRuns.push({
          wayId: way.id,
          nodeIds: ordered,
          isOneway,
          lanes,
          speedLimitKmh,
          highway,
          name: tags.name,
          tags,
        });
        for (const nid of ordered) {
          nodeWayCount.set(nid, (nodeWayCount.get(nid) ?? 0) + 1);
        }
      }
      currentRun = [];
    };

    for (const nid of way.nodes) {
      const n = nodes.get(nid);
      if (!n) {
        flushRun();
        continue;
      }
      const [x, z] = projectLatLon(n.lat, n.lon);
      if (inPlayableBounds(x, z)) {
        currentRun.push(nid);
      } else {
        flushRun();
      }
    }
    flushRun();
  }

  // Mark graph intersection nodes
  const graphNodeIds = new Set<number>();
  for (const run of drivableRuns) {
    graphNodeIds.add(run.nodeIds[0]);
    graphNodeIds.add(run.nodeIds[run.nodeIds.length - 1]);
    for (const nid of run.nodeIds) {
      if ((nodeWayCount.get(nid) ?? 0) >= 2) {
        graphNodeIds.add(nid);
      }
    }
  }
  graphNodeIds.add(7384417484);
  graphNodeIds.add(10277863431);

  const nodePos = (nid: number): Point2D => {
    const n = nodes.get(nid);
    if (!n) throw new Error(`Missing road node ${nid}`);
    return projectRounded(n.lat, n.lon);
  };

  const rawNodes = new Map<string, RoadNode>();
  const ensureNode = (nid: number): RoadNode => {
    const id = String(nid);
    let existing = rawNodes.get(id);
    if (!existing) {
      const [x, z] = nodePos(nid);
      existing = { id, x, z, edgeIds: [] };
      rawNodes.set(id, existing);
    }
    return existing;
  };

  const allEdges: RoadEdge[] = [];
  const visualRoads: RawVisualRoad[] = [];
  let edgeSeq = 0;

  for (const run of drivableRuns) {
    let segStartIdx = 0;
    for (let i = 1; i < run.nodeIds.length; i++) {
      const nid = run.nodeIds[i];
      if (!graphNodeIds.has(nid) && i < run.nodeIds.length - 1) {
        continue;
      }

      const subNodeIds = run.nodeIds.slice(segStartIdx, i + 1);
      segStartIdx = i;

      const u = subNodeIds[0];
      const v = subNodeIds[subNodeIds.length - 1];
      const pts: Point2D[] = subNodeIds.map((id) => nodePos(id));
      const len = round2(polylineLength(pts));
      if (u === v && len < 0.5) continue;
      if (len < 0.05) continue;

      ensureNode(u);
      ensureNode(v);

      const width = round2(Math.max(4.5, run.lanes * 3.5));
      visualRoads.push({
        points: pts,
        width,
        lanes: run.lanes,
        oneway: run.isOneway,
      });

      const fwdId = `e_${run.wayId}_${edgeSeq++}`;
      const fwdEdge: RoadEdge = {
        id: fwdId,
        from: String(u),
        to: String(v),
        points: pts,
        length: len,
        lanes: run.lanes,
        oneway: run.isOneway,
        speedLimitKmh: run.speedLimitKmh,
        highway: run.highway,
        ...(run.name ? { name: run.name } : {}),
      };
      allEdges.push(fwdEdge);

      if (!run.isOneway) {
        const revId = `e_${run.wayId}_${edgeSeq++}_r`;
        const revEdge: RoadEdge = {
          id: revId,
          from: String(v),
          to: String(u),
          points: [...pts].reverse(),
          length: len,
          lanes: run.lanes,
          oneway: false,
          speedLimitKmh: run.speedLimitKmh,
          highway: run.highway,
          ...(run.name ? { name: run.name } : {}),
        };
        allEdges.push(revEdge);
      }
    }
  }

  // Chowpatty Turnaround Stitch (7384417484 -> 10277863431)
  if (!rawNodes.has('7384417484') || !rawNodes.has('10277863431')) {
    throw new Error('Missing Chowpatty turnaround endpoint node(s) 7384417484 / 10277863431');
  }
  const turnaroundFrom = nodePos(7384417484);
  const turnaroundTo = nodePos(10277863431);
  const turnaroundLen = round2(dist2D(turnaroundFrom, turnaroundTo));
  allEdges.push({
    id: 'edge_chowpatty_turnaround',
    from: '7384417484',
    to: '10277863431',
    points: [turnaroundFrom, turnaroundTo],
    length: turnaroundLen,
    lanes: 2,
    oneway: true,
    speedLimitKmh: 30,
    highway: 'primary',
    name: 'Chowpatty Turnaround',
  });
  visualRoads.push({
    points: [turnaroundFrom, turnaroundTo],
    width: 7.0,
    lanes: 2,
    oneway: true,
  });

  // Iterative Kosaraju SCC
  const outAdj = new Map<string, string[]>();
  const inAdj = new Map<string, string[]>();
  for (const id of rawNodes.keys()) {
    outAdj.set(id, []);
    inAdj.set(id, []);
  }
  for (const e of allEdges) {
    outAdj.get(e.from)?.push(e.to);
    inAdj.get(e.to)?.push(e.from);
  }

  const visited1 = new Set<string>();
  const finishOrder: string[] = [];

  for (const startId of rawNodes.keys()) {
    if (visited1.has(startId)) continue;
    visited1.add(startId);
    const stack: Array<{ id: string; idx: number }> = [{ id: startId, idx: 0 }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const neighbors = outAdj.get(top.id) ?? [];
      if (top.idx < neighbors.length) {
        const next = neighbors[top.idx++];
        if (!visited1.has(next)) {
          visited1.add(next);
          stack.push({ id: next, idx: 0 });
        }
      } else {
        finishOrder.push(top.id);
        stack.pop();
      }
    }
  }

  const visited2 = new Set<string>();
  let largestScc = new Set<string>();

  for (let i = finishOrder.length - 1; i >= 0; i--) {
    const startId = finishOrder[i];
    if (visited2.has(startId)) continue;
    const comp = new Set<string>();
    const stack: string[] = [startId];
    visited2.add(startId);
    while (stack.length > 0) {
      const curr = stack.pop()!;
      comp.add(curr);
      for (const prev of inAdj.get(curr) ?? []) {
        if (!visited2.has(prev)) {
          visited2.add(prev);
          stack.push(prev);
        }
      }
    }
    if (comp.size > largestScc.size) {
      largestScc = comp;
    }
  }

  const sccEdges = allEdges.filter(
    (e) => largestScc.has(e.from) && largestScc.has(e.to)
  );
  const sccNodesMap = new Map<string, RoadNode>();
  for (const id of largestScc) {
    const n = rawNodes.get(id)!;
    sccNodesMap.set(id, { id: n.id, x: n.x, z: n.z, edgeIds: [] });
  }
  for (const e of sccEdges) {
    sccNodesMap.get(e.from)!.edgeIds.push(e.id);
  }

  const sccNodes = Array.from(sccNodesMap.values());
  if (sccNodes.length < 25 || sccEdges.length < 25) {
    throw new Error(
      `Largest SCC too small: nodes=${sccNodes.length}, edges=${sccEdges.length}`
    );
  }

  return {
    roadGraph: {
      origin: {
        lat0: LAT0,
        lon0: LON0,
        earthRadiusM: EARTH_RADIUS_M,
      },
      nodes: sccNodes,
      edges: sccEdges,
    },
    visualRoads,
    drivableRuns,
  };
}

// ============================================================================
// Step 4: Pedestrian Paths & Sidewalks
// ============================================================================

function computeOffsetPolyline(
  pts: readonly Point2D[],
  offsetSigned: number // positive = left normal (+tz, -tx), negative = right normal (-tz, +tx)
): Point2D[] {
  const out: Point2D[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = i === 0 ? pts[0] : pts[i - 1];
    const next = i === n - 1 ? pts[n - 1] : pts[i + 1];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    const nx = tz;
    const nz = -tx;
    out.push([
      round2(pts[i][0] + offsetSigned * nx),
      round2(pts[i][1] + offsetSigned * nz),
    ]);
  }
  return out;
}

function buildPedestrianPaths(
  nodes: Map<number, OsmNode>,
  ways: Map<number, OsmWay>,
  drivableRuns: readonly ProcessedWayRun[]
): PedestrianPathsData {
  const projectIds = (ids: readonly number[]): Point2D[] =>
    ids.map((nid) => {
      const n = nodes.get(nid);
      if (!n) throw new Error(`Missing pedestrian node ${nid}`);
      return projectRounded(n.lat, n.lon);
    });

  // 1. Promenades: stitch 487767918 + reversed 461394217 at node 2184393644
  const wPromSouth = ways.get(487767918);
  const wPromNorth = ways.get(461394217);
  if (!wPromSouth || !wPromNorth) {
    throw new Error('Missing promenade ways 487767918 / 461394217');
  }
  const southIds = [...wPromSouth.nodes];
  const northRevIds = [...wPromNorth.nodes].reverse();
  if (southIds[southIds.length - 1] !== northRevIds[0]) {
    throw new Error('Promenade stitch node mismatch at 2184393644');
  }
  const promIds = [...southIds, ...northRevIds.slice(1)];
  const promenades: Point2D[][] = [projectIds(promIds)];

  // 2. Plazas: 208118830, 208118846
  const plazas: Point2D[][] = [];
  for (const plazaId of [208118830, 208118846]) {
    const w = ways.get(plazaId);
    if (!w) continue;
    const ids = [...w.nodes];
    if (ids.length >= 4 && ids[0] === ids[ids.length - 1]) {
      ids.pop();
    }
    if (ids.length >= 3) {
      plazas.push(projectIds(ids));
    }
  }

  // 3. Explicit in-bounds footways/pedestrian/path (excluding promenade & area=yes)
  const sidewalks: Point2D[][] = [];
  for (const way of ways.values()) {
    if (way.id === 487767918 || way.id === 461394217) continue;
    const tags = way.tags ?? {};
    const hw = tags.highway;
    if (hw !== 'footway' && hw !== 'pedestrian' && hw !== 'path') continue;
    if (tags.area === 'yes' || tags.tunnel === 'yes') continue;
    if (tags.layer !== undefined && Number(tags.layer) < 0) continue;

    let run: Point2D[] = [];
    for (const nid of way.nodes) {
      const n = nodes.get(nid);
      if (!n) {
        if (run.length >= 2) sidewalks.push(run);
        run = [];
        continue;
      }
      const pt = projectRounded(n.lat, n.lon);
      if (inPlayableBounds(pt[0], pt[1])) {
        run.push(pt);
      } else {
        if (run.length >= 2) sidewalks.push(run);
        run = [];
      }
    }
    if (run.length >= 2) sidewalks.push(run);
  }

  // 4. Derived inland sidewalks from road sidewalk tags
  for (const run of drivableRuns) {
    const tags = run.tags;
    const sw = tags.sidewalk;
    const swLeft = tags['sidewalk:left'];
    const swRight = tags['sidewalk:right'];

    const hasLeft =
      sw === 'both' ||
      sw === 'left' ||
      (swLeft !== undefined && swLeft !== 'no' && swLeft !== 'separate');
    const hasRight =
      sw === 'both' ||
      sw === 'right' ||
      (swRight !== undefined && swRight !== 'no' && swRight !== 'separate');

    if (!hasLeft && !hasRight) continue;

    const pts = projectIds(run.nodeIds);
    const roadWidth = Math.max(4.5, run.lanes * 3.5);
    const offset = roadWidth * 0.5 + 1.5;

    if (hasLeft) {
      sidewalks.push(computeOffsetPolyline(pts, offset));
    }
    if (hasRight) {
      sidewalks.push(computeOffsetPolyline(pts, -offset));
    }
  }

  const filteredSidewalks = sidewalks.filter((sw) => polylineLength(sw) >= 12);
  return { promenades, plazas, sidewalks: filteredSidewalks };
}

// ============================================================================
// Step 5: Buildings, Multipolygons, Landmarks & Height Clamping
// ============================================================================

function stitchWayChainToClosedRing(
  wayIds: readonly number[],
  ways: Map<number, OsmWay>
): number[] | null {
  const segments: number[][] = [];
  for (const wid of wayIds) {
    const w = ways.get(wid);
    if (w && w.nodes.length >= 2) {
      segments.push([...w.nodes]);
    }
  }
  if (segments.length === 0) return null;

  // If single closed way
  if (segments.length === 1) {
    const s = segments[0];
    if (s[0] === s[s.length - 1]) s.pop();
    return s.length >= 3 ? s : null;
  }

  const ring = [...segments[0]];
  const used = new Set<number>([0]);
  while (used.size < segments.length) {
    const head = ring[0];
    const tail = ring[ring.length - 1];
    if (head === tail) break;
    let matched = false;
    for (let i = 0; i < segments.length; i++) {
      if (used.has(i)) continue;
      const seg = segments[i];
      if (seg[0] === tail) {
        ring.push(...seg.slice(1));
        used.add(i);
        matched = true;
        break;
      } else if (seg[seg.length - 1] === tail) {
        ring.push(...[...seg].reverse().slice(1));
        used.add(i);
        matched = true;
        break;
      }
    }
    if (!matched) break;
  }
  if (ring[0] === ring[ring.length - 1]) ring.pop();
  return ring.length >= 3 ? ring : null;
}

function seawallXAtZ(z: number, seawall: SeawallData): number {
  const pts = seawall.points;
  let bestDist = Infinity;
  let bestX = -420;
  for (let i = 0; i < pts.length; i++) {
    const dz = Math.abs(pts[i].z - z);
    if (dz < bestDist) {
      bestDist = dz;
      bestX = pts[i].x;
    }
  }
  return bestX;
}

function resolveLandmarkOverride(
  osmKey: string
): { height: number; landmarkId: LandmarkId; colorHex: number } | null {
  if (osmKey === 'way/358470268') {
    return { height: 105, landmarkId: 'air_india', colorHex: 0xe8e4dc };
  }
  if (osmKey === 'way/753875938') {
    return { height: 115, landmarkId: 'trident', colorHex: 0xe6dfd3 };
  }
  if (osmKey === 'way/753875937') {
    return { height: 70, landmarkId: 'oberoi', colorHex: 0xded7cb };
  }
  if (osmKey === 'rel/7432173' || osmKey === 'way/511774434') {
    return { height: 26, landmarkId: 'wankhede', colorHex: 0xd4d8dd };
  }
  return null;
}

function resolveBuildingHeightAndColor(
  osmKey: string,
  tags: Record<string, string>,
  centroid: Point2D,
  seawall: SeawallData
): { height: number; colorHex: number; landmarkId?: LandmarkId } {
  const landmark = resolveLandmarkOverride(osmKey);
  if (landmark) {
    return landmark;
  }

  const h = stableHash(osmKey);
  const colorHex = ART_DECO_PALETTE[h % ART_DECO_PALETTE.length];

  const rawLevels = tags['building:levels']
    ? parseFloat(tags['building:levels'])
    : NaN;
  const levels =
    Number.isFinite(rawLevels) && rawLevels >= 1 && rawLevels <= 60
      ? rawLevels
      : NaN;

  const rawHeight = tags.height ? parseFloat(tags.height) : NaN;
  const hasValidRawHeight = Number.isFinite(rawHeight) && rawHeight > 0;

  let height: number;
  if (!Number.isNaN(levels) && hasValidRawHeight) {
    // Reject anomalous height tags (e.g. way/353351896 levels=1, height=100; way/353351956 levels=2, height=116)
    if (rawHeight > Math.max(25, levels * 6) || rawHeight < levels * 2) {
      height = Math.max(4.0, levels * 3.5);
    } else {
      height = clamp(rawHeight, 4.0, 65);
    }
  } else if (hasValidRawHeight) {
    height = clamp(rawHeight, 4.0, 65);
  } else if (!Number.isNaN(levels)) {
    height = clamp(levels * 3.5, 4.0, 85);
  } else {
    const [cxPos, czPos] = centroid;
    if (czPos > 1000 && cxPos < 250) {
      height = 24 + (h % 32);
    } else if (
      Math.abs(cxPos - seawallXAtZ(czPos, seawall)) < 180 &&
      czPos > -900 &&
      czPos < 1000
    ) {
      height = 14 + (h % 11);
    } else {
      height = 10 + (h % 14);
    }
  }

  return { height: round2(height), colorHex };
}

function buildBuildings(
  nodes: Map<number, OsmNode>,
  ways: Map<number, OsmWay>,
  relations: readonly OsmRelation[],
  seawall: SeawallData
): Array<{ cx: number; cz: number; building: ChunkBuilding }> {
  const consumedRelationWayIds = new Set<number>();
  const results: Array<{ cx: number; cz: number; building: ChunkBuilding }> = [];

  const toPoints = (ids: readonly number[]): Point2D[] | null => {
    const pts: Point2D[] = [];
    for (const nid of ids) {
      const n = nodes.get(nid);
      if (!n) return null;
      const p = projectRounded(n.lat, n.lon);
      if (pts.length === 0 || dist2D(pts[pts.length - 1], p) > 1e-4) {
        pts.push(p);
      }
    }
    if (pts.length >= 2 && dist2D(pts[0], pts[pts.length - 1]) <= 1e-4) {
      pts.pop();
    }
    return pts.length >= 3 ? pts : null;
  };

  // Pass 1: Multipolygon building relations
  for (const rel of relations) {
    const tags = rel.tags ?? {};
    if (tags.type !== 'multipolygon' || !tags.building || tags.building === 'no') {
      continue;
    }

    const outerWayIds: number[] = [];
    const innerWayIds: number[] = [];
    for (const m of rel.members) {
      if (m.type === 'way') {
        consumedRelationWayIds.add(m.ref);
        if (m.role === 'outer') outerWayIds.push(m.ref);
        else if (m.role === 'inner') innerWayIds.push(m.ref);
      }
    }

    const outerNodeIds = stitchWayChainToClosedRing(outerWayIds, ways);
    if (!outerNodeIds) continue;
    const outerPts = toPoints(outerNodeIds);
    if (!outerPts) continue;
    if (signedArea2D(outerPts) < 0) outerPts.reverse();

    const holes: Point2D[][] = [];
    for (const iwid of innerWayIds) {
      const iw = ways.get(iwid);
      if (!iw) continue;
      const holeIds = [...iw.nodes];
      if (holeIds[0] === holeIds[holeIds.length - 1]) holeIds.pop();
      const holePts = toPoints(holeIds);
      if (!holePts) continue;
      if (signedArea2D(holePts) > 0) holePts.reverse();
      holes.push(holePts);
    }

    const centroid = polygonCentroid(outerPts);
    if (!inPlayableBounds(centroid[0], centroid[1])) continue;

    const osmKey = `rel/${rel.id}`;
    const style = resolveBuildingHeightAndColor(osmKey, tags, centroid, seawall);
    const cx = clamp(Math.floor(centroid[0] / CHUNK_SIZE), MIN_CX, MAX_CX);
    const cz = clamp(Math.floor(centroid[1] / CHUNK_SIZE), MIN_CZ, MAX_CZ);

    const building: ChunkBuilding = {
      id: osmKey,
      footprint: outerPts,
      ...(holes.length > 0 ? { holes } : {}),
      height: style.height,
      colorHex: style.colorHex,
      ...(style.landmarkId ? { landmarkId: style.landmarkId } : {}),
    };
    results.push({ cx, cz, building });
  }

  // Pass 2: Simple building ways not consumed by multipolygon relations
  for (const way of ways.values()) {
    if (consumedRelationWayIds.has(way.id)) continue;
    const tags = way.tags ?? {};
    if (!tags.building || tags.building === 'no') continue;

    const pts = toPoints(way.nodes);
    if (!pts) continue;
    if (signedArea2D(pts) < 0) pts.reverse();

    const centroid = polygonCentroid(pts);
    if (!inPlayableBounds(centroid[0], centroid[1])) continue;

    const osmKey = `way/${way.id}`;
    const style = resolveBuildingHeightAndColor(osmKey, tags, centroid, seawall);
    const cx = clamp(Math.floor(centroid[0] / CHUNK_SIZE), MIN_CX, MAX_CX);
    const cz = clamp(Math.floor(centroid[1] / CHUNK_SIZE), MIN_CZ, MAX_CZ);

    const building: ChunkBuilding = {
      id: osmKey,
      footprint: pts,
      height: style.height,
      colorHex: style.colorHex,
      ...(style.landmarkId ? { landmarkId: style.landmarkId } : {}),
    };
    results.push({ cx, cz, building });
  }

  return results;
}

// ============================================================================
// Step 6: Liang-Barsky Polyline Clipping & Sutherland-Hodgman Land Clipping
// ============================================================================

function clipSegmentLiangBarsky(
  p0: Point2D,
  p1: Point2D,
  x0: number,
  x1: number,
  z0: number,
  z1: number
): { a: Point2D; b: Point2D; t0: number; t1: number } | null {
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  let t0 = 0;
  let t1 = 1;

  const tests: Array<[number, number]> = [
    [-dx, p0[0] - x0],
    [dx, x1 - p0[0]],
    [-dz, p0[1] - z0],
    [dz, z1 - p0[1]],
  ];

  for (const [p, q] of tests) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  if (t0 > t1) return null;

  const a: Point2D = [round2(p0[0] + t0 * dx), round2(p0[1] + t0 * dz)];
  const b: Point2D = [round2(p0[0] + t1 * dx), round2(p0[1] + t1 * dz)];
  if (dist2D(a, b) < 1e-3) return null;
  return { a, b, t0, t1 };
}

function clipPolylineToRect(
  pts: readonly Point2D[],
  x0: number,
  x1: number,
  z0: number,
  z1: number
): Point2D[][] {
  const pieces: Point2D[][] = [];
  let current: Point2D[] = [];

  const flush = () => {
    if (current.length >= 2) {
      pieces.push(current);
    }
    current = [];
  };

  for (let i = 0; i < pts.length - 1; i++) {
    const clipped = clipSegmentLiangBarsky(pts[i], pts[i + 1], x0, x1, z0, z1);
    if (!clipped) {
      flush();
      continue;
    }
    if (current.length === 0) {
      current.push(clipped.a, clipped.b);
    } else {
      const last = current[current.length - 1];
      if (clipped.t0 <= 1e-6 && dist2D(last, clipped.a) < 0.05) {
        current.push(clipped.b);
      } else {
        flush();
        current.push(clipped.a, clipped.b);
      }
    }
    if (clipped.t1 < 1 - 1e-6) {
      flush();
    }
  }
  flush();
  return pieces;
}

function buildLandDomainPolygon(seawall: SeawallData): Point2D[] {
  const s = seawall.points;
  const first = s[0];
  const second = s[1];
  let t0x = second.x - first.x;
  let t0z = second.z - first.z;
  const l0 = Math.hypot(t0x, t0z) || 1;
  t0x /= l0;
  t0z /= l0;

  const last = s[s.length - 1];
  const prev = s[s.length - 2];
  let t1x = last.x - prev.x;
  let t1z = last.z - prev.z;
  const l1 = Math.hypot(t1x, t1z) || 1;
  t1x /= l1;
  t1z /= l1;

  const safeT0x = Math.abs(t0x) > 1e-4 ? t0x : 0.707;
  const safeT1x = Math.abs(t1x) > 1e-4 ? t1x : 1.0;

  const pWest: Point2D = [
    -2000,
    round2(first.z - ((first.x + 2000) / safeT0x) * t0z),
  ];
  const pEast: Point2D = [
    1000,
    round2(last.z + ((1000 - last.x) / safeT1x) * t1z),
  ];

  const poly: Point2D[] = [
    pWest,
    ...s.map((p): Point2D => [p.x, p.z]),
    pEast,
    [1000, -2200],
    [-2000, -2200],
  ];

  // Verify expected inland/sea points (at z=0 seawall is at x~=+77.4m)
  if (
    !pointInPolygon([300, 0], poly) ||
    !pointInPolygon([100, 0], poly) ||
    !pointInPolygon([-300, -1000], poly)
  ) {
    throw new Error('LAND_DOMAIN failed inland containment check');
  }
  if (
    pointInPolygon([0, 0], poly) ||
    pointInPolygon([-400, 0], poly) ||
    pointInPolygon([-1000, 0], poly) ||
    pointInPolygon([-500, 1800], poly) ||
    pointInPolygon([-1200, -1200], poly)
  ) {
    throw new Error('LAND_DOMAIN failed sea exclusion check');
  }

  return poly;
}

type ClipPlane = {
  inside: (p: Point2D) => boolean;
  intersect: (a: Point2D, b: Point2D) => Point2D;
};

function clipPolygonHalfPlane(
  poly: readonly Point2D[],
  plane: ClipPlane
): Point2D[] {
  if (poly.length === 0) return [];
  const out: Point2D[] = [];
  let prev = poly[poly.length - 1];
  let prevIn = plane.inside(prev);

  for (const curr of poly) {
    const currIn = plane.inside(curr);
    if (currIn) {
      if (!prevIn) {
        out.push(plane.intersect(prev, curr));
      }
      out.push(curr);
    } else if (prevIn) {
      out.push(plane.intersect(prev, curr));
    }
    prev = curr;
    prevIn = currIn;
  }
  return out;
}

function stripDegenerateVertices(raw: readonly Point2D[]): Point2D[] {
  if (raw.length < 3) return [];

  // Deduplicate consecutive vertices
  const pts: Point2D[] = [];
  for (const p of raw) {
    const rounded: Point2D = [round2(p[0]), round2(p[1])];
    if (pts.length === 0 || dist2D(pts[pts.length - 1], rounded) > 1e-4) {
      pts.push(rounded);
    }
  }
  if (pts.length >= 2 && dist2D(pts[0], pts[pts.length - 1]) <= 1e-4) {
    pts.pop();
  }

  // Remove zero-area spikes (A -> B -> A), 180-degree collinear foldbacks, and axis-aligned collinear intermediates
  let changed = true;
  while (changed && pts.length >= 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const curr = pts[i];
      const next = pts[(i + 1) % pts.length];
      const isDuplicate = dist2D(prev, next) < 1e-3 || dist2D(prev, curr) < 1e-4;
      const cross = Math.abs(orient2D(prev, curr, next));
      const dot =
        (curr[0] - prev[0]) * (next[0] - curr[0]) +
        (curr[1] - prev[1]) * (next[1] - curr[1]);
      const isCollinearReversal = cross < 1e-4 && dot <= 0;
      const isAxisCollinearIntermediate =
        cross < 1e-4 &&
        ((Math.abs(prev[0] - curr[0]) < 1e-6 && Math.abs(curr[0] - next[0]) < 1e-6) ||
          (Math.abs(prev[1] - curr[1]) < 1e-6 && Math.abs(curr[1] - next[1]) < 1e-6));
      if (isDuplicate || isCollinearReversal || isAxisCollinearIntermediate) {
        pts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }

  return pts;
}

function cleanClippedRings(raw: readonly Point2D[]): Point2D[][] {
  const pts = stripDegenerateVertices(raw);
  if (pts.length < 3) return [];

  // Split at repeated vertices if a pinch occurred along a boundary edge
  const rings: Point2D[][] = [];
  const stack: Point2D[][] = [pts];

  while (stack.length > 0) {
    const ring = stripDegenerateVertices(stack.pop()!);
    if (ring.length < 3) continue;
    let splitDone = false;
    for (let i = 0; i < ring.length && !splitDone; i++) {
      for (let j = i + 2; j < ring.length; j++) {
        if (i === 0 && j === ring.length - 1) continue;
        if (dist2D(ring[i], ring[j]) < 1e-3) {
          const r1 = ring.slice(i, j);
          const r2 = [...ring.slice(0, i), ...ring.slice(j)];
          if (r1.length >= 3) stack.push(r1);
          if (r2.length >= 3) stack.push(r2);
          splitDone = true;
          break;
        }
      }
    }
    if (!splitDone) {
      const area = signedArea2D(ring);
      if (Math.abs(area) > 1.0) {
        if (area < 0) ring.reverse();
        rings.push(ring);
      }
    }
  }

  return rings;
}

function clipLandPolygonToChunk(
  landDomain: readonly Point2D[],
  x0: number,
  x1: number,
  z0: number,
  z1: number
): Point2D[][][] {
  const corners: Point2D[] = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  let insideCorners = 0;
  for (const c of corners) {
    if (pointInPolygon(c, landDomain)) insideCorners++;
  }

  let edgeIntersectsRect = false;
  for (let i = 0; i < landDomain.length; i++) {
    const a = landDomain[i];
    const b = landDomain[(i + 1) % landDomain.length];
    if (clipSegmentLiangBarsky(a, b, x0, x1, z0, z1) !== null) {
      edgeIntersectsRect = true;
      break;
    }
  }

  if (insideCorners === 0 && !edgeIntersectsRect) {
    return [];
  }
  if (insideCorners === 4 && !edgeIntersectsRect) {
    return [
      [
        [
          [x0, z0],
          [x1, z0],
          [x1, z1],
          [x0, z1],
        ],
      ],
    ];
  }

  const planes: ClipPlane[] = [
    {
      inside: (p) => p[0] >= x0,
      intersect: (a, b) => {
        const t = (x0 - a[0]) / (b[0] - a[0] || 1e-12);
        return [x0, a[1] + t * (b[1] - a[1])];
      },
    },
    {
      inside: (p) => p[0] <= x1,
      intersect: (a, b) => {
        const t = (x1 - a[0]) / (b[0] - a[0] || 1e-12);
        return [x1, a[1] + t * (b[1] - a[1])];
      },
    },
    {
      inside: (p) => p[1] >= z0,
      intersect: (a, b) => {
        const t = (z0 - a[1]) / (b[1] - a[1] || 1e-12);
        return [a[0] + t * (b[0] - a[0]), z0];
      },
    },
    {
      inside: (p) => p[1] <= z1,
      intersect: (a, b) => {
        const t = (z1 - a[1]) / (b[1] - a[1] || 1e-12);
        return [a[0] + t * (b[0] - a[0]), z1];
      },
    },
  ];

  let clipped: Point2D[] = [...landDomain];
  for (const plane of planes) {
    clipped = clipPolygonHalfPlane(clipped, plane);
    if (clipped.length === 0) return [];
  }

  const rings = cleanClippedRings(clipped);
  return rings.map((r) => [r]);
}

// ============================================================================
// Main Pipeline Execution
// ============================================================================

function main(): void {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const osmPath = path.resolve(__dirname, '../data/marine-drive.osm.json');
  const outDir = path.resolve(__dirname, '../public/map-chunks');

  if (!fs.existsSync(osmPath)) {
    throw new Error(`Missing OSM dataset at ${osmPath}`);
  }

  const raw = JSON.parse(fs.readFileSync(osmPath, 'utf-8')) as OsmDataset;

  const nodes = new Map<number, OsmNode>();
  const ways = new Map<number, OsmWay>();
  const relations: OsmRelation[] = [];

  for (const el of raw.elements) {
    if (el.type === 'node') nodes.set(el.id, el);
    else if (el.type === 'way') ways.set(el.id, el);
    else if (el.type === 'relation') relations.push(el);
  }

  // Recreate output directory cleanly
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Seawall
  const seawall = buildSeawall(nodes, ways);
  fs.writeFileSync(
    path.join(outDir, 'seawall.json'),
    JSON.stringify(seawall)
  );

  // 2. Road Graph & Visual Roads
  const { roadGraph, visualRoads, drivableRuns } = buildRoadGraphAndVisuals(
    nodes,
    ways
  );
  fs.writeFileSync(
    path.join(outDir, 'road_graph.json'),
    JSON.stringify(roadGraph)
  );

  // 3. Pedestrian Paths
  const pedestrianPaths = buildPedestrianPaths(nodes, ways, drivableRuns);
  fs.writeFileSync(
    path.join(outDir, 'pedestrian_paths.json'),
    JSON.stringify(pedestrianPaths)
  );

  // 4. Buildings
  const buildings = buildBuildings(nodes, ways, relations, seawall);

  // 5. Land Domain
  const landDomain = buildLandDomainPolygon(seawall);

  // Initialize chunk grid map
  const chunkGrid = new Map<string, ChunkData>();
  for (let cx = MIN_CX; cx <= MAX_CX; cx++) {
    for (let cz = MIN_CZ; cz <= MAX_CZ; cz++) {
      const x0 = cx * CHUNK_SIZE;
      const x1 = x0 + CHUNK_SIZE;
      const z0 = cz * CHUNK_SIZE;
      const z1 = z0 + CHUNK_SIZE;
      chunkGrid.set(chunkKey(cx, cz), {
        cx,
        cz,
        buildings: [],
        roads: [],
        sidewalks: [],
        landPolygons: clipLandPolygonToChunk(landDomain, x0, x1, z0, z1),
      });
    }
  }

  // Assign buildings by centroid
  for (const item of buildings) {
    chunkGrid.get(chunkKey(item.cx, item.cz))?.buildings.push(item.building);
  }

  // Clip visual roads into chunks
  for (const road of visualRoads) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of road.points) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const cx0 = clamp(Math.floor(minX / CHUNK_SIZE), MIN_CX, MAX_CX);
    const cx1 = clamp(Math.floor(maxX / CHUNK_SIZE), MIN_CX, MAX_CX);
    const cz0 = clamp(Math.floor(minZ / CHUNK_SIZE), MIN_CZ, MAX_CZ);
    const cz1 = clamp(Math.floor(maxZ / CHUNK_SIZE), MIN_CZ, MAX_CZ);

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const x0 = cx * CHUNK_SIZE;
        const z0 = cz * CHUNK_SIZE;
        const pieces = clipPolylineToRect(
          road.points,
          x0,
          x0 + CHUNK_SIZE,
          z0,
          z0 + CHUNK_SIZE
        );
        const chunk = chunkGrid.get(chunkKey(cx, cz));
        if (!chunk) continue;
        for (const pts of pieces) {
          const entry: ChunkRoad = {
            points: pts,
            width: road.width,
            lanes: road.lanes,
            oneway: road.oneway,
          };
          chunk.roads.push(entry);
        }
      }
    }
  }

  // Clip inland sidewalks & explicit footways into chunks
  for (const sw of pedestrianPaths.sidewalks) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of sw) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const cx0 = clamp(Math.floor(minX / CHUNK_SIZE), MIN_CX, MAX_CX);
    const cx1 = clamp(Math.floor(maxX / CHUNK_SIZE), MIN_CX, MAX_CX);
    const cz0 = clamp(Math.floor(minZ / CHUNK_SIZE), MIN_CZ, MAX_CZ);
    const cz1 = clamp(Math.floor(maxZ / CHUNK_SIZE), MIN_CZ, MAX_CZ);

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const x0 = cx * CHUNK_SIZE;
        const z0 = cz * CHUNK_SIZE;
        const pieces = clipPolylineToRect(
          sw,
          x0,
          x0 + CHUNK_SIZE,
          z0,
          z0 + CHUNK_SIZE
        );
        const chunk = chunkGrid.get(chunkKey(cx, cz));
        if (!chunk) continue;
        for (const pts of pieces) {
          const entry: ChunkSidewalk = {
            points: pts,
            width: 2.5,
          };
          chunk.sidewalks.push(entry);
        }
      }
    }
  }

  // Emit non-empty chunks
  const manifestChunks: MapManifestChunkEntry[] = [];
  for (let cx = MIN_CX; cx <= MAX_CX; cx++) {
    for (let cz = MIN_CZ; cz <= MAX_CZ; cz++) {
      const key = chunkKey(cx, cz);
      const chunk = chunkGrid.get(key)!;
      if (
        chunk.buildings.length === 0 &&
        chunk.roads.length === 0 &&
        chunk.sidewalks.length === 0 &&
        chunk.landPolygons.length === 0
      ) {
        continue;
      }
      const file = `chunk_${key}.json`;
      fs.writeFileSync(path.join(outDir, file), JSON.stringify(chunk));
      manifestChunks.push({
        key,
        cx,
        cz,
        file,
        buildingCount: chunk.buildings.length,
        roadCount: chunk.roads.length,
      });
    }
  }

  // Pick spawnPoint on northbound Marine Drive near z=0 with yaw from outgoing edge tangent
  const nodeById = new Map<string, RoadNode>(
    roadGraph.nodes.map((n) => [n.id, n])
  );
  let spawnNode = roadGraph.nodes[0];
  let spawnEdge: RoadEdge | null = null;
  let bestSpawnScore = Infinity;
  for (const edge of roadGraph.edges) {
    if (!edge.name || !edge.name.includes('Marine Drive')) continue;
    const fromNode = nodeById.get(edge.from);
    const toNode = nodeById.get(edge.to);
    if (!fromNode || !toNode) continue;
    // Prefer northbound lane (to.z < from.z) near z=0
    const isNorthbound = toNode.z < fromNode.z;
    const score = Math.abs(fromNode.z) + (isNorthbound ? 0 : 1000);
    if (score < bestSpawnScore) {
      bestSpawnScore = score;
      spawnNode = fromNode;
      spawnEdge = edge;
    }
  }

  let spawnYaw = 0;
  if (spawnEdge && spawnEdge.points.length >= 2) {
    const p0 = spawnEdge.points[0];
    let pNext = spawnEdge.points[1];
    for (let i = 1; i < spawnEdge.points.length; i++) {
      if (dist2D(p0, spawnEdge.points[i]) > 1e-4) {
        pNext = spawnEdge.points[i];
        break;
      }
    }
    const dx = pNext[0] - p0[0];
    const dz = pNext[1] - p0[1];
    if (Math.hypot(dx, dz) > 1e-4) {
      spawnYaw = round4(Math.atan2(-dx, -dz));
    }
  }

  const manifest: MapManifestData = {
    version: 1,
    origin: {
      lat0: LAT0,
      lon0: LON0,
      earthRadiusM: EARTH_RADIUS_M,
    },
    chunkSize: CHUNK_SIZE,
    bounds: {
      minCx: MIN_CX,
      maxCx: MAX_CX,
      minCz: MIN_CZ,
      maxCz: MAX_CZ,
      minX: PLAYABLE_BOUNDS.minX,
      maxX: PLAYABLE_BOUNDS.maxX,
      minZ: PLAYABLE_BOUNDS.minZ,
      maxZ: PLAYABLE_BOUNDS.maxZ,
    },
    spawnPoint: {
      x: spawnNode.x,
      y: 0,
      z: spawnNode.z,
      yaw: spawnYaw,
    },
    chunks: manifestChunks,
    stats: {
      roadNodeCount: roadGraph.nodes.length,
      roadEdgeCount: roadGraph.edges.length,
      seawallPointCount: seawall.points.length,
      buildingCount: buildings.length,
    },
  };

  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2)
  );

  console.log(
    `[build-osm-chunks] Built ${manifestChunks.length} chunks, ` +
      `${roadGraph.nodes.length} road nodes, ${roadGraph.edges.length} road edges, ` +
      `${seawall.points.length} seawall pts, ${buildings.length} buildings, ` +
      `spawn=(${spawnNode.x}, 0, ${spawnNode.z}, yaw=${spawnYaw})`
  );

  verifyEmittedMapArtifacts(outDir);
}

function verifyEmittedMapArtifacts(outDir: string): void {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf-8')
  ) as MapManifestData;
  const roadGraph = JSON.parse(
    fs.readFileSync(path.join(outDir, 'road_graph.json'), 'utf-8')
  ) as RoadGraphData;
  const seawall = JSON.parse(
    fs.readFileSync(path.join(outDir, 'seawall.json'), 'utf-8')
  ) as SeawallData;
  const pedPaths = JSON.parse(
    fs.readFileSync(path.join(outDir, 'pedestrian_paths.json'), 'utf-8')
  ) as PedestrianPathsData;

  if (manifest.chunks.length === 0) {
    throw new Error('Verification failed: manifest.chunks is empty');
  }
  if (
    manifest.origin.lat0 !== 18.94 ||
    manifest.origin.lon0 !== 72.823 ||
    manifest.origin.earthRadiusM !== 6378137 ||
    manifest.chunkSize !== 250
  ) {
    throw new Error('Verification failed: manifest origin/chunkSize mismatch');
  }

  // Road graph connectivity (single SCC BFS reachability)
  if (roadGraph.nodes.length < 25 || roadGraph.edges.length < 25) {
    throw new Error('Verification failed: road graph below minimum size');
  }
  const hasTurnaround = roadGraph.edges.some(
    (e) =>
      e.id === 'edge_chowpatty_turnaround' &&
      e.from === '7384417484' &&
      e.to === '10277863431'
  );
  if (!hasTurnaround) {
    throw new Error('Verification failed: missing Chowpatty turnaround edge');
  }

  const adj = new Map<string, string[]>();
  for (const n of roadGraph.nodes) adj.set(n.id, []);
  for (const e of roadGraph.edges) adj.get(e.from)?.push(e.to);

  const visited = new Set<string>([roadGraph.nodes[0].id]);
  const queue: string[] = [roadGraph.nodes[0].id];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const nxt of adj.get(curr) ?? []) {
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push(nxt);
      }
    }
  }
  if (visited.size !== roadGraph.nodes.length) {
    throw new Error(
      `Verification failed: road graph not strongly connected (${visited.size}/${roadGraph.nodes.length})`
    );
  }

  // Seawall invariants
  if (seawall.points.length <= 200) {
    throw new Error('Verification failed: seawall points <= 200');
  }
  for (const p of seawall.points) {
    if (Math.abs(Math.hypot(p.nx, p.nz) - 1) >= 1e-3) {
      throw new Error('Verification failed: non-unit seawall normal');
    }
  }
  if (
    !seawall.points.some((p) => p.isChowpatty) ||
    !seawall.points.some((p) => !p.isChowpatty)
  ) {
    throw new Error('Verification failed: seawall missing Chowpatty flag split');
  }
  const seawallPts: Point2D[] = seawall.points.map((p) => [p.x, p.z]);
  if (findSelfIntersectionIndex(seawallPts) !== -1) {
    throw new Error('Verification failed: seawall has self-intersection');
  }

  // Pedestrian paths
  if (
    pedPaths.promenades.length === 0 ||
    pedPaths.plazas.length === 0 ||
    pedPaths.sidewalks.length === 0
  ) {
    throw new Error('Verification failed: missing promenades, plazas, or sidewalks');
  }
  for (const sw of pedPaths.sidewalks) {
    if (polylineLength(sw) < 12) {
      throw new Error(
        `Verification failed: disconnected sidewalk stub shorter than 12m (${round2(polylineLength(sw))}m)`
      );
    }
  }

  // Land domain for all-chunk polygon validation
  const landDomain = buildLandDomainPolygon(seawall);

  // Landmarks, noisy height clamp, and all-chunk landPolygons invariants
  const foundLandmarks = new Set<string>();
  let checked353351896 = false;
  let checked353351956 = false;
  let wankhedeHoles = 0;

  for (const entry of manifest.chunks) {
    const chunk = JSON.parse(
      fs.readFileSync(path.join(outDir, entry.file), 'utf-8')
    ) as ChunkData;
    for (const b of chunk.buildings) {
      if (b.landmarkId) foundLandmarks.add(b.landmarkId);
      if (b.id === 'rel/7432173') wankhedeHoles = b.holes?.length ?? 0;
      if (
        (b.id === 'way/28768699' || b.id === 'way/207358969') &&
        b.landmarkId === 'wankhede'
      ) {
        throw new Error(`Verification failed: Brabourne building ${b.id} mistagged as wankhede`);
      }
      if (b.id === 'way/353351896') {
        if (b.height > 10) throw new Error(`Noisy height not clamped on ${b.id}: ${b.height}`);
        checked353351896 = true;
      }
      if (b.id === 'way/353351956') {
        if (b.height > 10) throw new Error(`Noisy height not clamped on ${b.id}: ${b.height}`);
        checked353351956 = true;
      }
    }

    for (const poly of chunk.landPolygons) {
      for (const ring of poly) {
        if (ring.length < 3) {
          throw new Error(`Verification failed: ${entry.file} has landPolygons ring with < 3 vertices`);
        }
        const area = signedArea2D(ring);
        if (Math.abs(area) <= 1.0) {
          throw new Error(`Verification failed: ${entry.file} has degenerate landPolygons area=${area}`);
        }
        if (findSelfIntersectionIndex(ring) !== -1 || findRingSelfIntersectionIndex(ring) !== -1) {
          throw new Error(`Verification failed: ${entry.file} has self-intersecting landPolygons ring`);
        }
        for (let i = 0; i < ring.length; i++) {
          const prev = ring[(i - 1 + ring.length) % ring.length];
          const curr = ring[i];
          const next = ring[(i + 1) % ring.length];
          const cross = Math.abs(orient2D(prev, curr, next));
          const dot =
            (curr[0] - prev[0]) * (next[0] - curr[0]) +
            (curr[1] - prev[1]) * (next[1] - curr[1]);
          if (cross < 1e-4 && dot <= 0) {
            throw new Error(
              `Verification failed: ${entry.file} has collinear 180-deg foldback spike at [${curr[0]}, ${curr[1]}]`
            );
          }
          if (!pointInPolygon(curr, landDomain) && distToPolygonBoundary2D(curr, landDomain) > 0.15) {
            throw new Error(
              `Verification failed: ${entry.file} vertex [${curr[0]}, ${curr[1]}] lies outside landDomain`
            );
          }
        }
      }
    }
  }

  for (const lm of ['air_india', 'trident', 'oberoi', 'wankhede']) {
    if (!foundLandmarks.has(lm)) {
      throw new Error(`Verification failed: missing landmark ${lm}`);
    }
  }
  if (wankhedeHoles !== 1) {
    throw new Error(`Verification failed: expected wankhede holes=1, got ${wankhedeHoles}`);
  }
  if (!checked353351896 || !checked353351956) {
    throw new Error('Verification failed: noisy test buildings missing');
  }

  // Sea chunks (-4, 0) and (-2, 0) must not exist
  if (fs.existsSync(path.join(outDir, 'chunk_-4_0.json'))) {
    throw new Error('Verification failed: sea chunk chunk_-4_0.json must not exist');
  }
  if (fs.existsSync(path.join(outDir, 'chunk_-2_0.json'))) {
    throw new Error('Verification failed: sea chunk chunk_-2_0.json must not exist');
  }

  // Coastal chunk (0, 0) clipped & inland chunk (1, 0) full 250x250
  const coastalChunk = JSON.parse(
    fs.readFileSync(path.join(outDir, 'chunk_0_0.json'), 'utf-8')
  ) as ChunkData;
  const coastalArea = Math.abs(signedArea2D(coastalChunk.landPolygons[0][0]));
  if (coastalArea <= 1000 || coastalArea >= 62499) {
    throw new Error(`Verification failed: coastal chunk_0_0 area=${coastalArea}`);
  }
  const inlandChunk = JSON.parse(
    fs.readFileSync(path.join(outDir, 'chunk_1_0.json'), 'utf-8')
  ) as ChunkData;
  const inlandArea = Math.abs(signedArea2D(inlandChunk.landPolygons[0][0]));
  if (Math.abs(inlandArea - 62500) > 1) {
    throw new Error(`Verification failed: inland chunk_1_0 area=${inlandArea}`);
  }

  console.log(
    `[verify-map] OK: SCC=${visited.size}/${roadGraph.nodes.length}, ` +
      `turnaround=true, seawallSelfIntersections=0, landmarks=${Array.from(foundLandmarks).join(',')}, ` +
      `wankhedeHoles=${wankhedeHoles}, coastalArea=${round2(coastalArea)}, inlandArea=${round2(inlandArea)}`
  );
}

main();
