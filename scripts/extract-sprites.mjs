import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const SOURCE_IMAGE = path.join(ROOT, 'public', 'assets', 'roster-4x4-ref.jpg');
const SPRITES_OUT_DIR = path.join(ROOT, 'public', 'assets', 'sprites');
const PORTRAITS_OUT_DIR = path.join(ROOT, 'public', 'assets', 'portraits');
const ATLAS_OUT_PATH = path.join(ROOT, 'public', 'assets', 'roster-4x4-atlas.png');
const MANIFEST_OUT_PATH = path.join(ROOT, 'src', 'data', 'sprites-manifest.json');

const GRID_ROWS = 4;
const GRID_COLS = 4;
const STATES = ['IDLE', 'RUN', 'JUMP', 'ATTACK', 'HURT'];

const FRAME_SIZE = 128;
const PADDING_X = 6;
const PADDING_TOP = 6;
const PADDING_BOTTOM = 4;
const PORTRAIT_SIZE = 96;
const CELL_INSET = 5;

const FEET_ANCHOR = {
  x: 0.5,
  y: Number(((FRAME_SIZE - PADDING_BOTTOM) / FRAME_SIZE).toFixed(4)),
};

/**
 * Exact row-major canonical mapping for the official 4x4 reference sheet.
 * Row 1: Samurai | Elfo | Elfo Negro | Assassino
 * Row 2: Monge | Bárbaro | Ogro | Cavalheiro
 * Row 3: Paladino | Necromante | Mago | Arqueiro
 * Row 4: Ladino | Valquíria | Druida | Golem
 */
const ROSTER_4X4 = [
  { id: 'samurai', name: 'Samurai', row: 0, col: 0 },
  { id: 'elfo', name: 'Elfo', row: 0, col: 1 },
  { id: 'elfo_negro', name: 'Elfo Negro', row: 0, col: 2 },
  { id: 'assassino', name: 'Assassino', row: 0, col: 3 },
  { id: 'monge', name: 'Monge', row: 1, col: 0 },
  { id: 'barbaro', name: 'Bárbaro', row: 1, col: 1 },
  { id: 'ogro', name: 'Ogro', row: 1, col: 2 },
  { id: 'cavalheiro', name: 'Cavalheiro', row: 1, col: 3 },
  { id: 'paladino', name: 'Paladino', row: 2, col: 0 },
  { id: 'necromante', name: 'Necromante', row: 2, col: 1 },
  { id: 'mago', name: 'Mago', row: 2, col: 2 },
  { id: 'arqueiro', name: 'Arqueiro', row: 2, col: 3 },
  { id: 'ladino', name: 'Ladino', row: 3, col: 0 },
  { id: 'valkyrie', name: 'Valkyrie', row: 3, col: 1 },
  { id: 'druida', name: 'Druida', row: 3, col: 2 },
  { id: 'golem', name: 'Golem', row: 3, col: 3 },
];

function colorDistance(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/**
 * Samples the exterior dark-slate background median RGB from the 4 inner corners of a cell.
 */
function sampleCellBackgroundRgb(rgba, width, height) {
  const rs = [];
  const gs = [];
  const bs = [];
  const patch = Math.max(4, Math.min(12, Math.floor(Math.min(width, height) * 0.06)));
  const inset = 6;
  const corners = [
    [inset, inset],
    [width - inset - patch, inset],
    [inset, height - inset - patch],
    [width - inset - patch, height - inset - patch],
  ];

  for (const [cx, cy] of corners) {
    for (let dy = 0; dy < patch; dy++) {
      const y = Math.max(0, Math.min(height - 1, cy + dy));
      for (let dx = 0; dx < patch; dx++) {
        const x = Math.max(0, Math.min(width - 1, cx + dx));
        const off = (y * width + x) * 4;
        rs.push(rgba[off]);
        gs.push(rgba[off + 1]);
        bs.push(rgba[off + 2]);
      }
    }
  }

  return { r: median(rs), g: median(gs), b: median(bs) };
}

/**
 * Removes the exterior slate background via 4-connected border Flood-Fill BFS,
 * preserving dark armor and interior glowing highlights sealed inside outlines.
 */
function removeSlateBackground(cellRgba, width, height) {
  const bg = sampleCellBackgroundRgb(cellRgba, width, height);
  const totalPixels = width * height;
  const visited = new Uint8Array(totalPixels);
  const isBg = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const isExteriorBg = (idx, maxDist) => {
    const off = idx * 4;
    const r = cellRgba[off];
    const g = cellRgba[off + 1];
    const b = cellRgba[off + 2];
    const dist = colorDistance(r, g, b, bg.r, bg.g, bg.b);
    return dist <= maxDist;
  };

  const isDividerLinePixel = (idx) => {
    const off = idx * 4;
    const r = cellRgba[off];
    const g = cellRgba[off + 1];
    const b = cellRgba[off + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    return max - min <= 20 && luma >= 55 && luma <= 140;
  };

  const enqueueIfBg = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    const nearEdge = x < 4 || x >= width - 4 || y < 4 || y >= height - 4;
    if (isExteriorBg(idx, 18) || (nearEdge && isDividerLinePixel(idx))) {
      visited[idx] = 1;
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueueIfBg(x, 0);
    enqueueIfBg(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueIfBg(0, y);
    enqueueIfBg(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueueIfBg(x - 1, y);
    if (x + 1 < width) enqueueIfBg(x + 1, y);
    if (y > 0) enqueueIfBg(x, y - 1);
    if (y + 1 < height) enqueueIfBg(x, y + 1);
  }

  const out = Buffer.from(cellRgba);
  for (let i = 0; i < totalPixels; i++) {
    if (isBg[i]) {
      out[i * 4 + 3] = 0;
    }
  }

  // 1-pass border halo decontamination for JPEG compression fringe against slate background
  const toClear = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (out[idx * 4 + 3] === 0) continue;
      const touchesTransparent =
        (x > 0 && out[(idx - 1) * 4 + 3] === 0) ||
        (x + 1 < width && out[(idx + 1) * 4 + 3] === 0) ||
        (y > 0 && out[(idx - width) * 4 + 3] === 0) ||
        (y + 1 < height && out[(idx + width) * 4 + 3] === 0);
      if (!touchesTransparent) continue;
      const off = idx * 4;
      if (colorDistance(out[off], out[off + 1], out[off + 2], bg.r, bg.g, bg.b) <= 22) {
        toClear.push(idx);
      }
    }
  }
  for (const idx of toClear) {
    out[idx * 4 + 3] = 0;
  }

  removeSmallIslands(out, width, height, 8);
  return out;
}

function removeSmallIslands(rgba, width, height, minIslandSize) {
  const total = width * height;
  const seen = new Uint8Array(total);
  const queue = new Int32Array(total);
  const component = [];

  for (let start = 0; start < total; start++) {
    if (seen[start] || rgba[start * 4 + 3] === 0) continue;
    let head = 0;
    let tail = 0;
    component.length = 0;
    seen[start] = 1;
    queue[tail++] = start;

    while (head < tail) {
      const idx = queue[head++];
      component.push(idx);
      const x = idx % width;
      const y = (idx - x) / width;

      if (x > 0 && !seen[idx - 1] && rgba[(idx - 1) * 4 + 3] > 0) {
        seen[idx - 1] = 1;
        queue[tail++] = idx - 1;
      }
      if (x + 1 < width && !seen[idx + 1] && rgba[(idx + 1) * 4 + 3] > 0) {
        seen[idx + 1] = 1;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && !seen[idx - width] && rgba[(idx - width) * 4 + 3] > 0) {
        seen[idx - width] = 1;
        queue[tail++] = idx - width;
      }
      if (y + 1 < height && !seen[idx + width] && rgba[(idx + width) * 4 + 3] > 0) {
        seen[idx + width] = 1;
        queue[tail++] = idx + width;
      }
    }

    if (component.length < minIslandSize) {
      for (const idx of component) {
        rgba[idx * 4 + 3] = 0;
      }
    }
  }
}

function applyCrispOutline(rgba, width, height) {
  const outlineMask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4 + 3] = rgba[i * 4 + 3] < 128 ? 0 : 255;
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (rgba[idx * 4 + 3] !== 0) continue;
      const touchesOpaque =
        (x > 0 && rgba[(idx - 1) * 4 + 3] === 255) ||
        (x + 1 < width && rgba[(idx + 1) * 4 + 3] === 255) ||
        (y > 0 && rgba[(idx - width) * 4 + 3] === 255) ||
        (y + 1 < height && rgba[(idx + width) * 4 + 3] === 255);
      if (touchesOpaque) {
        outlineMask[idx] = 1;
      }
    }
  }

  for (let i = 0; i < outlineMask.length; i++) {
    if (!outlineMask[i]) continue;
    const off = i * 4;
    rgba[off] = 0x12;
    rgba[off + 1] = 0x0e;
    rgba[off + 2] = 0x1a;
    rgba[off + 3] = 255;
  }
}

function findOpaqueBoundingBox(rgba, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    left: minX,
    top: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

function extractSubBuffer(rgba, srcWidth, left, top, width, height) {
  const buf = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcStart = ((top + y) * srcWidth + left) * 4;
    rgba.copy(buf, y * width * 4, srcStart, srcStart + width * 4);
  }
  return buf;
}

/**
 * Generates a crisp nearest-neighbor posed 128x128 frame anchored to `feetAnchor`
 * for each of the 5 gameplay keyframe states (IDLE, RUN, JUMP, ATTACK, HURT).
 */
async function buildPoseFrame(croppedRgba, bboxW, bboxH, stateName) {
  const maxW = FRAME_SIZE - PADDING_X * 2;
  const maxH = FRAME_SIZE - PADDING_TOP - PADDING_BOTTOM;
  const baseScale = Math.min(maxW / bboxW, maxH / bboxH);

  let scaleX = 1;
  let scaleY = 1;
  let shiftX = 0;
  let shiftY = 0;
  let shearX = 0;

  if (stateName === 'RUN') {
    scaleX = 1.03;
    scaleY = 0.96;
    shearX = 0.08;
    shiftX = 2;
  } else if (stateName === 'JUMP') {
    scaleX = 0.93;
    scaleY = 1.05;
    shiftY = -6;
  } else if (stateName === 'ATTACK') {
    scaleX = 1.07;
    scaleY = 0.95;
    shearX = 0.12;
    shiftX = 4;
  } else if (stateName === 'HURT') {
    scaleX = 1.04;
    scaleY = 0.94;
    shearX = -0.14;
    shiftX = -4;
  }

  const targetH = Math.max(1, Math.min(maxH, Math.round(bboxH * baseScale * scaleY)));
  const shearSpan = Math.abs(Math.round(targetH * shearX));
  const safeMaxW = Math.max(1, maxW - shearSpan);
  const targetW = Math.max(1, Math.min(safeMaxW, Math.round(bboxW * baseScale * scaleX)));

  const resized = await sharp(croppedRgba, {
    raw: { width: bboxW, height: bboxH, channels: 4 },
  })
    .resize(targetW, targetH, {
      kernel: sharp.kernel.nearest,
      fit: 'fill',
    })
    .raw()
    .toBuffer();

  const frame = Buffer.alloc(FRAME_SIZE * FRAME_SIZE * 4, 0);
  const footLineY = FRAME_SIZE - PADDING_BOTTOM;
  const baseOffsetX = Math.max(
    PADDING_X + (shearX < 0 ? shearSpan : 0),
    Math.min(
      FRAME_SIZE - PADDING_X - targetW - (shearX > 0 ? shearSpan : 0),
      Math.floor((FRAME_SIZE - targetW) / 2) + shiftX
    )
  );
  const baseOffsetY = footLineY - targetH + shiftY;

  for (let y = 0; y < targetH; y++) {
    const heightRatioFromFeet = (targetH - 1 - y) / Math.max(1, targetH - 1);
    const rowShear = Math.round(heightRatioFromFeet * targetH * shearX);
    const dstY = baseOffsetY + y;
    if (dstY < 0 || dstY >= FRAME_SIZE) continue;

    for (let x = 0; x < targetW; x++) {
      const srcOff = (y * targetW + x) * 4;
      if (resized[srcOff + 3] < 128) continue;
      const dstX = baseOffsetX + x + rowShear;
      if (dstX < 0 || dstX >= FRAME_SIZE) continue;
      const dstOff = (dstY * FRAME_SIZE + dstX) * 4;
      frame[dstOff] = resized[srcOff];
      frame[dstOff + 1] = resized[srcOff + 1];
      frame[dstOff + 2] = resized[srcOff + 2];
      frame[dstOff + 3] = 255;
    }
  }

  applyCrispOutline(frame, FRAME_SIZE, FRAME_SIZE);
  return frame;
}

async function generatePortrait(croppedRgba, bboxW, bboxH, outPath) {
  const cropH = Math.max(1, Math.min(bboxH, Math.round(bboxH * 0.62)));
  const cropW = Math.max(1, Math.min(bboxW, Math.round(cropH * 1.15)));
  const cropLeft = Math.max(0, Math.floor((bboxW - cropW) / 2));

  const sub = extractSubBuffer(croppedRgba, bboxW, cropLeft, 0, cropW, cropH);
  const innerMax = PORTRAIT_SIZE - 8;
  const scale = Math.min(innerMax / cropW, innerMax / cropH);
  const scaledW = Math.max(1, Math.round(cropW * scale));
  const scaledH = Math.max(1, Math.round(cropH * scale));

  const resized = await sharp(sub, {
    raw: { width: cropW, height: cropH, channels: 4 },
  })
    .resize(scaledW, scaledH, {
      kernel: sharp.kernel.nearest,
      fit: 'fill',
    })
    .raw()
    .toBuffer();

  const portraitBuf = Buffer.alloc(PORTRAIT_SIZE * PORTRAIT_SIZE * 4, 0);
  const offX = Math.floor((PORTRAIT_SIZE - scaledW) / 2);
  const offY = Math.floor((PORTRAIT_SIZE - scaledH) / 2);
  for (let y = 0; y < scaledH; y++) {
    const srcRow = y * scaledW * 4;
    const dstRow = ((offY + y) * PORTRAIT_SIZE + offX) * 4;
    resized.copy(portraitBuf, dstRow, srcRow, srcRow + scaledW * 4);
  }
  applyCrispOutline(portraitBuf, PORTRAIT_SIZE, PORTRAIT_SIZE);

  await sharp(portraitBuf, {
    raw: { width: PORTRAIT_SIZE, height: PORTRAIT_SIZE, channels: 4 },
  })
    .png()
    .toFile(outPath);
}

async function main() {
  console.log('=== Super Vibe Coder — 4x4 Sprite Atlas Pipeline (v2.0.0) ===');
  console.log(`Source: ${SOURCE_IMAGE}`);

  const { data: rgba, info } = await sharp(SOURCE_IMAGE)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  console.log(`Source Dimensions: ${width}x${height} (${GRID_ROWS}x${GRID_COLS} grid)`);

  const rowBounds = Array.from({ length: GRID_ROWS + 1 }, (_, i) =>
    Math.round((i * height) / GRID_ROWS)
  );
  const colBounds = Array.from({ length: GRID_COLS + 1 }, (_, i) =>
    Math.round((i * width) / GRID_COLS)
  );

  await fs.mkdir(SPRITES_OUT_DIR, { recursive: true });
  await fs.mkdir(PORTRAITS_OUT_DIR, { recursive: true });
  await fs.mkdir(path.dirname(MANIFEST_OUT_PATH), { recursive: true });

  const atlasW = GRID_COLS * FRAME_SIZE;
  const atlasH = GRID_ROWS * FRAME_SIZE;
  const atlasBuffer = Buffer.alloc(atlasW * atlasH * 4, 0);
  const fightersManifest = [];

  for (const fighter of ROSTER_4X4) {
    const x0 = colBounds[fighter.col] + CELL_INSET;
    const x1 = colBounds[fighter.col + 1] - CELL_INSET;
    const y0 = rowBounds[fighter.row] + CELL_INSET;
    const y1 = rowBounds[fighter.row + 1] - CELL_INSET;
    const cellW = x1 - x0;
    const cellH = y1 - y0;

    const rawCell = extractSubBuffer(rgba, width, x0, y0, cellW, cellH);
    const cleaned = removeSlateBackground(rawCell, cellW, cellH);
    const bbox = findOpaqueBoundingBox(cleaned, cellW, cellH);
    if (!bbox) {
      throw new Error(`Empty sprite after slate removal: ${fighter.id} (r${fighter.row} c${fighter.col})`);
    }

    const cropped = extractSubBuffer(
      cleaned,
      cellW,
      bbox.left,
      bbox.top,
      bbox.width,
      bbox.height
    );

    const sheetWidth = FRAME_SIZE * STATES.length;
    const sheetHeight = FRAME_SIZE;
    const sheetBuffer = Buffer.alloc(sheetWidth * sheetHeight * 4, 0);
    const stateEntries = {};

    for (let stateIdx = 0; stateIdx < STATES.length; stateIdx++) {
      const stateName = STATES[stateIdx];
      const frame = await buildPoseFrame(cropped, bbox.width, bbox.height, stateName);

      // Copy into horizontal 5-state spritesheet
      const dstXBase = stateIdx * FRAME_SIZE;
      for (let fy = 0; fy < FRAME_SIZE; fy++) {
        const srcStart = fy * FRAME_SIZE * 4;
        const dstStart = (fy * sheetWidth + dstXBase) * 4;
        frame.copy(sheetBuffer, dstStart, srcStart, srcStart + FRAME_SIZE * 4);
      }

      // Pack IDLE frame into the 512x512 4x4 reference atlas
      if (stateName === 'IDLE') {
        const atlasXBase = fighter.col * FRAME_SIZE;
        const atlasYBase = fighter.row * FRAME_SIZE;
        for (let fy = 0; fy < FRAME_SIZE; fy++) {
          const srcStart = fy * FRAME_SIZE * 4;
          const dstStart = ((atlasYBase + fy) * atlasW + atlasXBase) * 4;
          frame.copy(atlasBuffer, dstStart, srcStart, srcStart + FRAME_SIZE * 4);
        }
      }

      stateEntries[stateName] = {
        index: stateIdx,
        x: dstXBase,
        y: 0,
        width: FRAME_SIZE,
        height: FRAME_SIZE,
        sourceBBox: bbox,
      };
    }

    const spritePath = path.join(SPRITES_OUT_DIR, `${fighter.id}.png`);
    await sharp(sheetBuffer, {
      raw: { width: sheetWidth, height: sheetHeight, channels: 4 },
    })
      .png({ compressionLevel: 9 })
      .toFile(spritePath);

    const portraitPath = path.join(PORTRAITS_OUT_DIR, `${fighter.id}.png`);
    await generatePortrait(cropped, bbox.width, bbox.height, portraitPath);

    fightersManifest.push({
      id: fighter.id,
      name: fighter.name,
      gridCell: { row: fighter.row, col: fighter.col },
      spritesheet: `/assets/sprites/${fighter.id}.png`,
      portrait: `/assets/portraits/${fighter.id}.png`,
      sheetWidth,
      sheetHeight,
      frameWidth: FRAME_SIZE,
      frameHeight: FRAME_SIZE,
      stateCount: STATES.length,
      anchor: FEET_ANCHOR,
      states: stateEntries,
    });

    console.log(
      `  [OK] r${fighter.row + 1}c${fighter.col + 1} ${fighter.id.padEnd(11)} bbox=${bbox.width}x${bbox.height} -> 640x128 sheet + 96x96 portrait`
    );
  }

  await sharp(atlasBuffer, {
    raw: { width: atlasW, height: atlasH, channels: 4 },
  })
    .png({ compressionLevel: 9 })
    .toFile(ATLAS_OUT_PATH);

  const manifest = {
    version: '2.0.0',
    source: '/assets/roster-4x4-ref.jpg',
    atlas: '/assets/roster-4x4-atlas.png',
    sourceDimensions: { width, height },
    frameWidth: FRAME_SIZE,
    frameHeight: FRAME_SIZE,
    portraitSize: PORTRAIT_SIZE,
    states: STATES,
    grid: {
      rows: rowBounds,
      columns: colBounds,
    },
    fighters: fightersManifest,
  };

  await fs.writeFile(MANIFEST_OUT_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`\nAtlas written: ${ATLAS_OUT_PATH} (${atlasW}x${atlasH})`);
  console.log(`Manifest written: ${MANIFEST_OUT_PATH}`);
  console.log(`Completed: ${fightersManifest.length} fighters, ${fightersManifest.length * STATES.length} poses.`);
}

main().catch((err) => {
  console.error('\n[FATAL] 4x4 sprite extraction failed:', err.message);
  process.exit(1);
});
