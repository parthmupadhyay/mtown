import * as THREE from 'three';

export interface WorldProceduralTextures {
  artDecoFacade: THREE.CanvasTexture;
  buildingWindowsMap: THREE.CanvasTexture;
  buildingWindowsEmissive: THREE.CanvasTexture;
  roadAsphalt: THREE.CanvasTexture;
  promenadeTile: THREE.CanvasTexture;
  glowHalo: THREE.CanvasTexture;
  dispose(): void;
}

function createPrng(initialSeed: number): () => number {
  let state = initialSeed >>> 0;
  return (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeat: boolean,
  anisotropy: number
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

function buildArtDecoFacadeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Near-white warm plaster so per-vertex building.colorHex tints cleanly.
    ctx.fillStyle = '#f2f0eb';
    ctx.fillRect(0, 0, size, size);

    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    const rand = createPrng(0x51a7c0);

    for (let i = 0; i < data.length; i += 4) {
      const delta = Math.round((rand() - 0.5) * 14);
      data[i] = Math.min(255, Math.max(0, data[i] + delta));
      data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + delta));
      data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + delta));
    }
    ctx.putImageData(img, 0, 0);

    // Subtle horizontal Art Deco relief bands every 64px & mortar lines every 32px
    for (let y = 0; y < size; y += 64) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(0, y, size, 4);
      ctx.fillStyle = 'rgba(175, 165, 150, 0.24)';
      ctx.fillRect(0, y + 4, size, 3);
    }
    ctx.fillStyle = 'rgba(185, 178, 166, 0.20)';
    for (let y = 32; y < size; y += 64) {
      ctx.fillRect(0, y, size, 1);
    }

    // Subtle vertical Art Deco pilasters every 64px
    ctx.fillStyle = 'rgba(205, 198, 186, 0.14)';
    for (let x = 0; x < size; x += 64) {
      ctx.fillRect(x, 0, 3, size);
    }
  }

  return finalizeTexture(canvas, true, 4);
}

function buildBuildingWindowTextures(): {
  map: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
} {
  const size = 256;
  const cols = 8;
  const rows = 8;
  const cellW = size / cols;
  const cellH = size / rows;

  const mapCanvas = makeCanvas(size, size);
  const mapCtx = mapCanvas.getContext('2d');

  const emissiveCanvas = makeCanvas(size, size);
  const emCtx = emissiveCanvas.getContext('2d');

  if (mapCtx) {
    // Transparent mullions/spandrels for alphaTest=0.5 cutout over plaster facade
    mapCtx.clearRect(0, 0, size, size);
  }
  if (emCtx) {
    emCtx.fillStyle = '#000000';
    emCtx.fillRect(0, 0, size, size);
  }

  const rand = createPrng(0x9e3779b9);
  const litPalette = ['#ffd175', '#ffe4a8', '#ffb85c', '#fff0c4'];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const px = col * cellW + 5;
      const py = row * cellH + 5;
      const pw = cellW - 10;
      const ph = cellH - 11;

      if (mapCtx) {
        const grad = mapCtx.createLinearGradient(px, py, px, py + ph);
        grad.addColorStop(0, '#223142');
        grad.addColorStop(0.55, '#192431');
        grad.addColorStop(1, '#121a24');
        mapCtx.fillStyle = grad;
        mapCtx.fillRect(px, py, pw, ph);

        // Subtle inner frame highlight
        mapCtx.strokeStyle = 'rgba(130, 155, 180, 0.35)';
        mapCtx.lineWidth = 1;
        mapCtx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
      }

      const r = rand();
      if (emCtx && r < 0.65) {
        const colorIdx = Math.floor(rand() * litPalette.length);
        emCtx.fillStyle = litPalette[colorIdx] ?? '#ffd175';
        emCtx.fillRect(px + 1, py + 1, pw - 2, ph - 2);
      }
    }
  }

  return {
    map: finalizeTexture(mapCanvas, true, 4),
    emissive: finalizeTexture(emissiveCanvas, true, 4),
  };
}

function buildRoadAsphaltTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#2a2d33';
    ctx.fillRect(0, 0, size, size);

    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    const rand = createPrng(0x2a2d33);

    for (let i = 0; i < data.length; i += 4) {
      const delta = Math.round((rand() - 0.5) * 20);
      data[i] = Math.min(255, Math.max(0, data[i] + delta));
      data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + delta));
      data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + delta));
    }
    ctx.putImageData(img, 0, 0);

    // Subtle edge curb darkening at u = 0..0.04 and u = 0.96..1.0
    ctx.fillStyle = 'rgba(14, 16, 20, 0.45)';
    ctx.fillRect(0, 0, 10, size);
    ctx.fillRect(size - 10, 0, 10, size);

    // Faint white shoulder lines at u ≈ 0.06 and u ≈ 0.94
    ctx.fillStyle = 'rgba(225, 228, 232, 0.55)';
    ctx.fillRect(14, 0, 3, size);
    ctx.fillRect(size - 17, 0, 3, size);

    // Dashed centerline along v at u = 0.488..0.512
    ctx.fillStyle = 'rgba(240, 232, 200, 0.85)';
    ctx.fillRect(125, 24, 6, 118);
  }

  return finalizeTexture(canvas, true, 8);
}

function buildPromenadeTileTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#b8b0a2';
    ctx.fillRect(0, 0, size, size);

    const tile = 64;
    const rand = createPrng(0x41701e);
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const checker = (gx + gy) % 2 === 0;
        const tint = Math.round((rand() - 0.5) * 8);
        const r = (checker ? 190 : 178) + tint;
        const g = (checker ? 176 : 170) + tint;
        const b = (checker ? 156 : 158) + tint;
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fillRect(gx * tile + 2, gy * tile + 2, tile - 4, tile - 4);
      }
    }

    // Crisp 2px grout lines every 64px
    ctx.fillStyle = 'rgba(95, 88, 78, 0.45)';
    for (let i = 0; i < size; i += tile) {
      ctx.fillRect(i, 0, 2, size);
      ctx.fillRect(0, i, size, 2);
    }
  }

  return finalizeTexture(canvas, true, 4);
}

function buildGlowHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 175, 70, 0.92)');
    grad.addColorStop(0.3, 'rgba(255, 135, 35, 0.45)');
    grad.addColorStop(0.65, 'rgba(255, 100, 15, 0.14)');
    grad.addColorStop(1.0, 'rgba(255, 80, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  return finalizeTexture(canvas, false, 1);
}

export function createProceduralTextures(): WorldProceduralTextures {
  const artDecoFacade = buildArtDecoFacadeTexture();
  const windows = buildBuildingWindowTextures();
  const roadAsphalt = buildRoadAsphaltTexture();
  const promenadeTile = buildPromenadeTileTexture();
  const glowHalo = buildGlowHaloTexture();

  return {
    artDecoFacade,
    buildingWindowsMap: windows.map,
    buildingWindowsEmissive: windows.emissive,
    roadAsphalt,
    promenadeTile,
    glowHalo,
    dispose(): void {
      artDecoFacade.dispose();
      windows.map.dispose();
      windows.emissive.dispose();
      roadAsphalt.dispose();
      promenadeTile.dispose();
      glowHalo.dispose();
    },
  };
}
