const TARGET_CANVAS_SIZE = 256;
const TARGET_MAX_DIM = 208;
const TARGET_BASELINE_Y = 228;
const CENTERED_MAX_DIM = 196;
const MAX_CELL_DIM = 512;

export interface SliceOptions {
  centered?: boolean;
}

async function loadImageSource(file: File): Promise<{
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load sprite sheet image'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: Math.max(1, img.naturalWidth || img.width),
      height: Math.max(1, img.naturalHeight || img.height),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function median3(a: number, b: number, c: number): number {
  if (a > b) {
    if (b > c) return b;
    return a > c ? c : a;
  }
  if (a > c) return a;
  return b > c ? c : b;
}

function median4(a: number, b: number, c: number, d: number): number {
  const arr = [a, b, c, d].sort((x, y) => x - y);
  return Math.round((arr[1] + arr[2]) * 0.5);
}

function sampleCornerBackground(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): { r: number; g: number; b: number } {
  const corners: [number, number][] = [
    [1, 1],
    [Math.max(0, w - 2), 1],
    [1, Math.max(0, h - 2)],
    [Math.max(0, w - 2), Math.max(0, h - 2)],
  ];
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  for (const [cx, cy] of corners) {
    const idx = (cy * w + cx) * 4;
    if (data[idx + 3] >= 128) {
      rs.push(data[idx]);
      gs.push(data[idx + 1]);
      bs.push(data[idx + 2]);
    }
  }

  if (rs.length === 0) {
    return { r: 236, g: 235, b: 230 };
  }
  if (rs.length === 1) {
    return { r: rs[0], g: gs[0], b: bs[0] };
  }
  if (rs.length === 2) {
    return {
      r: Math.round((rs[0] + rs[1]) * 0.5),
      g: Math.round((gs[0] + gs[1]) * 0.5),
      b: Math.round((bs[0] + bs[1]) * 0.5),
    };
  }
  if (rs.length === 3) {
    return {
      r: median3(rs[0], rs[1], rs[2]),
      g: median3(gs[0], gs[1], gs[2]),
      b: median3(bs[0], bs[1], bs[2]),
    };
  }
  return {
    r: median4(rs[0], rs[1], rs[2], rs[3]),
    g: median4(gs[0], gs[1], gs[2], gs[3]),
    b: median4(bs[0], bs[1], bs[2], bs[3]),
  };
}

function cleanCellAndRender(
  cellCanvas: HTMLCanvasElement,
  centered: boolean,
): string {
  const w = cellCanvas.width;
  const h = cellCanvas.height;
  const ctx = cellCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D unavailable');
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;
  const bg = sampleCornerBackground(data, w, h);
  const bgIsPureWhite = Math.min(bg.r, bg.g, bg.b) >= 244;
  const bgLuma = (bg.r + bg.g + bg.b) / 3;

  // 1. Classify background-eligible pixels (matching corner background or soft ground shadow)
  const isBgEligible = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const a = data[p + 3];
    if (a < 128) {
      isBgEligible[i] = 1;
      continue;
    }

    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const minRgb = Math.min(r, g, b);
    const maxRgb = Math.max(r, g, b);
    const chroma = maxRgb - minRgb;
    const brightness = (r + g + b) / 3;

    // Stop cleanly at dark outlines
    if (brightness < 145) {
      continue;
    }
    // Stop cleanly at bright white sticker border (unless the sampled sheet background itself is pure white)
    if (!bgIsPureWhite && minRgb >= 244) {
      continue;
    }

    const maxDiff = Math.max(Math.abs(r - bg.r), Math.abs(g - bg.g), Math.abs(b - bg.b));
    const matchesBg = bgIsPureWhite ? maxDiff <= 20 : maxDiff <= 28;
    const isGroundShadow = brightness >= 175 && brightness <= 246 && chroma <= 22;

    if (matchesBg || isGroundShadow) {
      isBgEligible[i] = 1;
    }
  }

  // 2. 4-neighbor Border-BFS from all outer cell edges
  const visitedBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  for (let x = 0; x < w; x++) {
    const topIdx = x;
    if (isBgEligible[topIdx] && !visitedBg[topIdx]) {
      visitedBg[topIdx] = 1;
      queue[qTail++] = topIdx;
    }
    const botIdx = (h - 1) * w + x;
    if (isBgEligible[botIdx] && !visitedBg[botIdx]) {
      visitedBg[botIdx] = 1;
      queue[qTail++] = botIdx;
    }
  }
  for (let y = 0; y < h; y++) {
    const leftIdx = y * w;
    if (isBgEligible[leftIdx] && !visitedBg[leftIdx]) {
      visitedBg[leftIdx] = 1;
      queue[qTail++] = leftIdx;
    }
    const rightIdx = y * w + (w - 1);
    if (isBgEligible[rightIdx] && !visitedBg[rightIdx]) {
      visitedBg[rightIdx] = 1;
      queue[qTail++] = rightIdx;
    }
  }

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % w;
    const y = (idx - x) / w;

    if (x > 0) {
      const n = idx - 1;
      if (!visitedBg[n] && isBgEligible[n]) {
        visitedBg[n] = 1;
        queue[qTail++] = n;
      }
    }
    if (x + 1 < w) {
      const n = idx + 1;
      if (!visitedBg[n] && isBgEligible[n]) {
        visitedBg[n] = 1;
        queue[qTail++] = n;
      }
    }
    if (y > 0) {
      const n = idx - w;
      if (!visitedBg[n] && isBgEligible[n]) {
        visitedBg[n] = 1;
        queue[qTail++] = n;
      }
    }
    if (y + 1 < h) {
      const n = idx + w;
      if (!visitedBg[n] && isBgEligible[n]) {
        visitedBg[n] = 1;
        queue[qTail++] = n;
      }
    }
  }

  // 3. Connected Components on foreground (!visitedBg) — keep ONLY the single largest component
  const compIds = new Int32Array(total);
  let curCompId = 0;
  let bestCompId = 0;
  let bestCount = 0;
  let bestMinX = w;
  let bestMaxX = -1;
  let bestMinY = h;
  let bestMaxY = -1;

  for (let i = 0; i < total; i++) {
    if (visitedBg[i] || compIds[i] !== 0) continue;
    curCompId += 1;
    let cHead = 0;
    let cTail = 0;
    compIds[i] = curCompId;
    queue[cTail++] = i;

    let count = 0;
    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;

    while (cHead < cTail) {
      const idx = queue[cHead++];
      count += 1;
      const x = idx % w;
      const y = (idx - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const n = idx - 1;
        if (!visitedBg[n] && compIds[n] === 0) {
          compIds[n] = curCompId;
          queue[cTail++] = n;
        }
      }
      if (x + 1 < w) {
        const n = idx + 1;
        if (!visitedBg[n] && compIds[n] === 0) {
          compIds[n] = curCompId;
          queue[cTail++] = n;
        }
      }
      if (y > 0) {
        const n = idx - w;
        if (!visitedBg[n] && compIds[n] === 0) {
          compIds[n] = curCompId;
          queue[cTail++] = n;
        }
      }
      if (y + 1 < h) {
        const n = idx + w;
        if (!visitedBg[n] && compIds[n] === 0) {
          compIds[n] = curCompId;
          queue[cTail++] = n;
        }
      }
    }

    if (count > bestCount) {
      bestCount = count;
      bestCompId = curCompId;
      bestMinX = minX;
      bestMaxX = maxX;
      bestMinY = minY;
      bestMaxY = maxY;
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = TARGET_CANVAS_SIZE;
  outCanvas.height = TARGET_CANVAS_SIZE;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('Canvas 2D unavailable');
  }

  if (bestCompId === 0 || bestCount === 0 || bestMaxX < bestMinX || bestMaxY < bestMinY) {
    return outCanvas.toDataURL('image/png');
  }

  // 4. Mask non-largest components & apply 1px AA defringe toward #FFFFFF on outer edge pixels
  for (let y = bestMinY; y <= bestMaxY; y++) {
    for (let x = bestMinX; x <= bestMaxX; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      if (compIds[idx] !== bestCompId) {
        data[p + 3] = 0;
        continue;
      }

      const touchesBg =
        x === 0 ||
        x === w - 1 ||
        y === 0 ||
        y === h - 1 ||
        compIds[idx - 1] !== bestCompId ||
        compIds[idx + 1] !== bestCompId ||
        compIds[idx - w] !== bestCompId ||
        compIds[idx + w] !== bestCompId;

      const origAlpha = data[p + 3];
      if (!touchesBg && (origAlpha === 255 || origAlpha === 0)) {
        continue;
      }

      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const luma = (r + g + b) / 3;

      if (origAlpha > 0 && origAlpha < 255) {
        const aNorm = origAlpha / 255;
        data[p] = Math.round(r * aNorm + 255 * (1 - aNorm));
        data[p + 1] = Math.round(g * aNorm + 255 * (1 - aNorm));
        data[p + 2] = Math.round(b * aNorm + 255 * (1 - aNorm));
      } else if (touchesBg && chroma <= 22) {
        if (luma >= 249) {
          data[p] = 255;
          data[p + 1] = 255;
          data[p + 2] = 255;
          data[p + 3] = 255;
        } else if (luma >= bgLuma - 8) {
          const denom = Math.max(1, 249 - (bgLuma - 8));
          const ratio = Math.min(0.96, Math.max(0.22, (luma - (bgLuma - 8)) / denom));
          data[p] = 255;
          data[p + 1] = 255;
          data[p + 2] = 255;
          data[p + 3] = Math.round(ratio * 255);
        }
      }
    }
  }

  // Zero out pixels outside the tight bounding box
  for (let i = 0; i < total; i++) {
    if (compIds[i] !== bestCompId) {
      data[i * 4 + 3] = 0;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // 5. Tight-crop and normalize onto 256x256 transparent PNG
  const cropW = bestMaxX - bestMinX + 1;
  const cropH = bestMaxY - bestMinY + 1;
  const maxDim = centered ? CENTERED_MAX_DIM : TARGET_MAX_DIM;
  const scale = maxDim / Math.max(cropW, cropH);
  const drawW = Math.max(1, Math.round(cropW * scale));
  const drawH = Math.max(1, Math.round(cropH * scale));
  const dx = Math.round((TARGET_CANVAS_SIZE - drawW) * 0.5);
  const dy = centered
    ? Math.round((TARGET_CANVAS_SIZE - drawH) * 0.5)
    : Math.max(4, TARGET_BASELINE_Y - drawH);

  outCtx.clearRect(0, 0, TARGET_CANVAS_SIZE, TARGET_CANVAS_SIZE);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(cellCanvas, bestMinX, bestMinY, cropW, cropH, dx, dy, drawW, drawH);

  return outCanvas.toDataURL('image/png');
}

/**
 * Pure-JS Canvas 2D sprite sheet slicer & sticker background cleaner.
 * Splits an input sheet evenly into cols × rows cells, strips uniform backgrounds +
 * soft shadows via Border-BFS, keeps only the largest connected component per cell,
 * defringes 1px outer edges, and returns 256×256 transparent PNG data URLs.
 */
export async function sliceAndCleanSpriteSheet(
  file: File,
  cols: number,
  rows: number,
  options?: SliceOptions,
): Promise<string[]> {
  const safeCols = Math.max(1, Math.min(8, Math.floor(cols)));
  const safeRows = Math.max(1, Math.min(8, Math.floor(rows)));
  const centered = Boolean(options?.centered);

  const loaded = await loadImageSource(file);
  try {
    const srcW = Math.max(1, loaded.width);
    const srcH = Math.max(1, loaded.height);
    const results: string[] = [];

    const cellCanvas = document.createElement('canvas');
    const cellCtx = cellCanvas.getContext('2d', { willReadFrequently: true });
    if (!cellCtx) {
      throw new Error('Canvas 2D unavailable');
    }

    for (let r = 0; r < safeRows; r++) {
      const y0 = Math.round((r * srcH) / safeRows);
      const y1 = Math.round(((r + 1) * srcH) / safeRows);
      const sy = y0;
      const sh = Math.max(1, y1 - y0);

      for (let c = 0; c < safeCols; c++) {
        const x0 = Math.round((c * srcW) / safeCols);
        const x1 = Math.round(((c + 1) * srcW) / safeCols);
        const sx = x0;
        const sw = Math.max(1, x1 - x0);

        const capScale = Math.min(1, MAX_CELL_DIM / Math.max(sw, sh));
        const cw = Math.max(1, Math.round(sw * capScale));
        const ch = Math.max(1, Math.round(sh * capScale));

        cellCanvas.width = cw;
        cellCanvas.height = ch;
        cellCtx.clearRect(0, 0, cw, ch);
        cellCtx.imageSmoothingEnabled = true;
        cellCtx.imageSmoothingQuality = 'high';
        cellCtx.drawImage(loaded.source, sx, sy, sw, sh, 0, 0, cw, ch);

        results.push(cleanCellAndRender(cellCanvas, centered));
      }
    }

    return results;
  } finally {
    loaded.cleanup();
  }
}
