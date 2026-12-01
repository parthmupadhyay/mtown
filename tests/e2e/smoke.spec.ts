import { expect, test } from '@playwright/test';

test.describe('M1 Scaffold & Offline Map Smoke', () => {
  test('boots cleanly with WebGL2, local map artifacts, zero console errors, and zero external requests', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];
    const externalRequests: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('data:') && !url.startsWith('blob:')) {
        try {
          if (new URL(url).origin !== 'http://127.0.0.1:4173') {
            externalRequests.push(url);
          }
        } catch {
          externalRequests.push(url);
        }
      }
    });

    await page.goto('/');

    const debugCheck = await page.evaluate(() => {
      const api = window.__MTOWN_DEBUG__;
      const canvas = document.querySelector('#app canvas') as HTMLCanvasElement | null;
      const webglReady = canvas?.dataset.webglReady === 'true';
      const gl = webglReady && canvas ? canvas.getContext('webgl2') : null;
      const renderer = gl ? gl.getParameter(gl.RENDERER) : null;
      const rawClear = gl ? (gl.getParameter(gl.COLOR_CLEAR_VALUE) as Float32Array | null) : null;
      const clearColor = rawClear ? Array.from(rawClear) : null;
      return {
        hasDebugHook: Boolean(api),
        state: api ? api.getState() : null,
        hasCanvas: Boolean(canvas),
        webglReady,
        hasWebGL2: Boolean(gl),
        renderer: typeof renderer === 'string' ? renderer : null,
        clearColor,
      };
    });

    expect(debugCheck.hasDebugHook).toBe(true);
    expect(debugCheck.state?.timeOfDay).toBe('DAY');
    expect(debugCheck.hasCanvas).toBe(true);
    expect(debugCheck.webglReady).toBe(true);
    expect(debugCheck.hasWebGL2).toBe(true);
    expect(debugCheck.renderer).toBeTruthy();
    expect(debugCheck.clearColor).not.toBeNull();
    expect(debugCheck.clearColor![0]).toBeCloseTo(0.043, 2);
    expect(debugCheck.clearColor![1]).toBeCloseTo(0.063, 2);
    expect(debugCheck.clearColor![2]).toBeCloseTo(0.125, 2);
    expect(debugCheck.clearColor![3]).toBeCloseTo(1.0, 2);

    const localArtifacts = await page.evaluate(async () => {
      const [manifestRes, roadRes, seawallRes, pedRes, modelsRes] = await Promise.all([
        fetch('/map-chunks/manifest.json'),
        fetch('/map-chunks/road_graph.json'),
        fetch('/map-chunks/seawall.json'),
        fetch('/map-chunks/pedestrian_paths.json'),
        fetch('/models/manifest.json'),
      ]);
      const manifest = (await manifestRes.json()) as {
        chunks: Array<{ cx: number; cz: number; file: string }>;
        chunkSize: number;
      };
      const roadGraph = (await roadRes.json()) as {
        nodes: unknown[];
        edges: unknown[];
      };
      const seawall = (await seawallRes.json()) as { points: unknown[] };
      const pedPaths = (await pedRes.json()) as {
        promenades: unknown[];
        plazas: unknown[];
        sidewalks: unknown[];
      };
      const models = (await modelsRes.json()) as { models: unknown[] };

      const firstChunkEntry = manifest.chunks[0];
      const chunkRes = await fetch(`/map-chunks/${firstChunkEntry.file}`);
      const sampleChunk = (await chunkRes.json()) as {
        cx: number;
        cz: number;
        buildings: unknown[];
        roads: unknown[];
        sidewalks: unknown[];
        landPolygons: unknown[];
      };

      return {
        statuses: [
          manifestRes.status,
          roadRes.status,
          seawallRes.status,
          pedRes.status,
          modelsRes.status,
          chunkRes.status,
        ],
        chunkCount: manifest.chunks.length,
        chunkSize: manifest.chunkSize,
        nodeCount: roadGraph.nodes.length,
        edgeCount: roadGraph.edges.length,
        seawallCount: seawall.points.length,
        promenadeCount: pedPaths.promenades.length,
        plazaCount: pedPaths.plazas.length,
        sidewalkCount: pedPaths.sidewalks.length,
        modelsIsArray: Array.isArray(models.models),
        sampleChunkMatchesCoords:
          sampleChunk.cx === firstChunkEntry.cx &&
          sampleChunk.cz === firstChunkEntry.cz,
        sampleChunkValidArrays:
          Array.isArray(sampleChunk.buildings) &&
          Array.isArray(sampleChunk.roads) &&
          Array.isArray(sampleChunk.sidewalks) &&
          Array.isArray(sampleChunk.landPolygons) &&
          sampleChunk.landPolygons.length > 0,
      };
    });

    expect(localArtifacts.statuses).toEqual([200, 200, 200, 200, 200, 200]);
    expect(localArtifacts.chunkCount).toBeGreaterThan(0);
    expect(localArtifacts.chunkSize).toBe(250);
    expect(localArtifacts.nodeCount).toBeGreaterThanOrEqual(25);
    expect(localArtifacts.edgeCount).toBeGreaterThanOrEqual(25);
    expect(localArtifacts.seawallCount).toBeGreaterThan(200);
    expect(localArtifacts.promenadeCount).toBeGreaterThan(0);
    expect(localArtifacts.plazaCount).toBeGreaterThan(0);
    expect(localArtifacts.sidewalkCount).toBeGreaterThan(0);
    expect(localArtifacts.modelsIsArray).toBe(true);
    expect(localArtifacts.sampleChunkMatchesCoords).toBe(true);
    expect(localArtifacts.sampleChunkValidArrays).toBe(true);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
    expect(externalRequests).toEqual([]);
  });
});
