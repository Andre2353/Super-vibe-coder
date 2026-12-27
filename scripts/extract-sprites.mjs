import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const SOURCE_IMAGE = path.join(ROOT, 'public', 'assets', 'roster-4x4-ref.jpg');
const MULTI_POSE_DIR = path.join(ROOT, 'assets-src', 'sheets');
const SPRITES_OUT_DIR = path.join(ROOT, 'public', 'assets', 'sprites');
const PORTRAITS_OUT_DIR = path.join(ROOT, 'public', 'assets', 'portraits');
const ATLAS_OUT_PATH = path.join(ROOT, 'public', 'assets', 'roster-4x4-atlas.png');
const MANIFEST_OUT_PATH = path.join(ROOT, 'src', 'data', 'sprites-manifest.json');

const GRID_ROWS = 4;
const GRID_COLS = 4;
const MP_ROWS = 4;
const MP_COLS = 6;
const MP_CELL_INSET = 6;

const MP_STATE_CELL_MAP = {
  idle: [0, 0],
  run: [0, 2],
  dash_start: [0, 4],
  dash_pivot: [0, 5],
  jump_up: [1, 0],
  respawn: [1, 1],
  fall: [1, 2],
  fast_fall: [1, 3],
  wall_slide: [1, 4],
  ledge_hang: [1, 5],
  landing_lag: [2, 0],
  attack: [2, 1],
  special_windup: [2, 4],
  special_active: [2, 5],
  dodge: [3, 0],
  air_dodge: [3, 1],
  hitstun: [3, 2],
  tumble: [3, 3],
  ko: [3, 5],
};
const STATES = [
  'idle',
  'run',
  'dash_start',
  'dash_pivot',
  'jump_up',
  'fall',
  'fast_fall',
  'wall_slide',
  'ledge_hang',
  'dodge',
  'air_dodge',
  'hitstun',
  'tumble',
  'landing_lag',
  'attack',
  'special_windup',
  'special_active',
  'ko',
  'respawn',
];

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
 * Row 3: Paladino | Necromante | Mago | Cronomante
 * Row 4: Ladino | Valquíria | Druida | Golem
 */
const ROSTER_4X4 = [
  { id: 'samurai', name: 'Samurai', row: 0, col: 0, accent: [0xf4, 0x5d, 0x75] },
  { id: 'elfo', name: 'Elfo', row: 0, col: 1, accent: [0x44, 0xf2, 0xff] },
  { id: 'elfo_negro', name: 'Elfo Negro', row: 0, col: 2, accent: [0xa2, 0x7b, 0xff] },
  { id: 'assassino', name: 'Assassino', row: 0, col: 3, accent: [0xff, 0x4d, 0x6d] },
  { id: 'monge', name: 'Monge', row: 1, col: 0, accent: [0x44, 0xf2, 0xc8] },
  { id: 'barbaro', name: 'Bárbaro', row: 1, col: 1, accent: [0xff, 0x8a, 0x3d] },
  { id: 'ogro', name: 'Ogro', row: 1, col: 2, accent: [0xb4, 0xe8, 0x56] },
  { id: 'cavalheiro', name: 'Cavalheiro', row: 1, col: 3, accent: [0x7d, 0xb8, 0xff] },
  { id: 'paladino', name: 'Paladino', row: 2, col: 0, accent: [0xff, 0xe0, 0x66] },
  { id: 'necromante', name: 'Necromante', row: 2, col: 1, accent: [0x48, 0xf2, 0xb3] },
  { id: 'mago', name: 'Mago', row: 2, col: 2, accent: [0x7a, 0xa8, 0xff] },
  { id: 'cronomante', name: 'Cronomante', row: 2, col: 3, accent: [0x38, 0xbd, 0xf8] },
  { id: 'ladino', name: 'Ladino', row: 3, col: 0, accent: [0xff, 0xb3, 0x47] },
  { id: 'valkyrie', name: 'Valkyrie', row: 3, col: 1, accent: [0xff, 0xd9, 0x66] },
  { id: 'druida', name: 'Druida', row: 3, col: 2, accent: [0x67, 0xd6, 0x6e] },
  { id: 'golem', name: 'Golem', row: 3, col: 3, accent: [0xff, 0x7b, 0x36] },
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

function setPixel(buf, w, h, x, y, r, g, b, a = 255) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= w || iy < 0 || iy >= h) return;
  const off = (iy * w + ix) * 4;
  buf[off] = r;
  buf[off + 1] = g;
  buf[off + 2] = b;
  buf[off + 3] = a;
}

function drawRectPx(buf, w, h, x0, y0, rw, rh, rgb, a = 255) {
  for (let dy = 0; dy < rh; dy++) {
    for (let dx = 0; dx < rw; dx++) {
      setPixel(buf, w, h, x0 + dx, y0 + dy, rgb[0], rgb[1], rgb[2], a);
    }
  }
}

function drawRingPx(buf, w, h, cx, cy, rx, ry, thickness, rgb, a = 220) {
  for (let y = Math.floor(cy - ry - thickness); y <= Math.ceil(cy + ry + thickness); y++) {
    for (let x = Math.floor(cx - rx - thickness); x <= Math.ceil(cx + rx + thickness); x++) {
      const nx = (x - cx) / Math.max(1, rx);
      const ny = (y - cy) / Math.max(1, ry);
      const d = Math.sqrt(nx * nx + ny * ny);
      if (Math.abs(d - 1) <= thickness / Math.max(rx, ry)) {
        setPixel(buf, w, h, x, y, rgb[0], rgb[1], rgb[2], a);
      }
    }
  }
}

/**
 * Deterministic temporal palette shift transforming the Row 3 Col 4 silhouette into the
 * original Cronomante (midnight indigo robe, cyan chronos energy, gold astrolabe trim).
 */
function transformCronomantePalette(rgba) {
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;

    if (luma < 42) {
      rgba[i] = 0x16;
      rgba[i + 1] = 0x13;
      rgba[i + 2] = 0x33;
    } else if (g >= r && g >= b && max - min > 14) {
      // Shift greens to temporal indigo / cyan
      rgba[i] = Math.min(255, Math.round(luma * 0.28 + 18));
      rgba[i + 1] = Math.min(255, Math.round(luma * 0.52 + 24));
      rgba[i + 2] = Math.min(255, Math.round(luma * 1.15 + 60));
    } else if (r > g + 16 && r > b + 20 && luma > 95) {
      // Shift warm wood/leather highlights toward chronos gold
      rgba[i] = Math.min(255, Math.round(luma * 1.1 + 45));
      rgba[i + 1] = Math.min(255, Math.round(luma * 0.92 + 20));
      rgba[i + 2] = Math.min(255, Math.round(luma * 0.35 + 10));
    } else if (r > b + 10 && max - min > 18) {
      // Deep browns -> midnight navy
      rgba[i] = Math.min(255, Math.round(luma * 0.42 + 12));
      rgba[i + 1] = Math.min(255, Math.round(luma * 0.46 + 18));
      rgba[i + 2] = Math.min(255, Math.round(luma * 0.95 + 42));
    }
  }
}

const POSE_SPECS = {
  idle: { scaleX: 1.0, scaleY: 1.0, headShift: 0, torsoShift: 0, legShift: 0, shiftX: 0, shiftY: 0, shearX: 0, rotDeg: 0, tintMode: 'none' },
  run: { scaleX: 1.05, scaleY: 0.95, headShift: 5, torsoShift: 2, legShift: -4, shiftX: 2, shiftY: -2, shearX: 0.08, rotDeg: 0, tintMode: 'none' },
  dash_start: { scaleX: 1.15, scaleY: 0.87, headShift: 9, torsoShift: 5, legShift: -6, shiftX: 6, shiftY: 1, shearX: 0.16, rotDeg: 0, tintMode: 'dash' },
  dash_pivot: { scaleX: 1.11, scaleY: 0.9, headShift: -7, torsoShift: -3, legShift: 6, shiftX: -5, shiftY: 0, shearX: -0.14, rotDeg: 0, tintMode: 'pivot' },
  jump_up: { scaleX: 0.91, scaleY: 1.09, headShift: 2, torsoShift: 0, legShift: -3, shiftX: 1, shiftY: -9, shearX: 0.04, rotDeg: 0, tintMode: 'jump' },
  fall: { scaleX: 0.96, scaleY: 1.04, headShift: -2, torsoShift: 1, legShift: 3, shiftX: -1, shiftY: -4, shearX: -0.05, rotDeg: 0, tintMode: 'none' },
  fast_fall: { scaleX: 0.85, scaleY: 1.14, headShift: 1, torsoShift: 0, legShift: -2, shiftX: 0, shiftY: 2, shearX: -0.08, rotDeg: 0, tintMode: 'fast_fall' },
  wall_slide: { scaleX: 0.92, scaleY: 1.05, headShift: -4, torsoShift: -1, legShift: 2, shiftX: -7, shiftY: -2, shearX: -0.09, rotDeg: 0, tintMode: 'wall' },
  ledge_hang: { scaleX: 0.93, scaleY: 1.04, headShift: 3, torsoShift: 1, legShift: -4, shiftX: 4, shiftY: -10, shearX: 0.06, rotDeg: 0, tintMode: 'ledge' },
  dodge: { scaleX: 1.12, scaleY: 0.86, headShift: 8, torsoShift: 4, legShift: -5, shiftX: 5, shiftY: 3, shearX: 0.14, rotDeg: 0, tintMode: 'dodge' },
  air_dodge: { scaleX: 1.14, scaleY: 0.88, headShift: 6, torsoShift: 2, legShift: -6, shiftX: 4, shiftY: -6, shearX: 0.18, rotDeg: 22, tintMode: 'air_dodge' },
  hitstun: { scaleX: 1.06, scaleY: 0.92, headShift: -8, torsoShift: -4, legShift: 3, shiftX: -6, shiftY: 0, shearX: -0.17, rotDeg: 0, tintMode: 'hitstun' },
  tumble: { scaleX: 1.02, scaleY: 0.94, headShift: 0, torsoShift: 0, legShift: 0, shiftX: 0, shiftY: -6, shearX: 0, rotDeg: 145, tintMode: 'tumble' },
  landing_lag: { scaleX: 1.18, scaleY: 0.8, headShift: 3, torsoShift: 1, legShift: -2, shiftX: 0, shiftY: 3, shearX: 0.06, rotDeg: 0, tintMode: 'land' },
  attack: { scaleX: 1.1, scaleY: 0.94, headShift: 6, torsoShift: 4, legShift: -5, shiftX: 7, shiftY: 0, shearX: 0.13, rotDeg: 0, tintMode: 'attack' },
  special_windup: { scaleX: 0.91, scaleY: 1.09, headShift: -5, torsoShift: -2, legShift: 3, shiftX: -4, shiftY: -2, shearX: -0.09, rotDeg: 0, tintMode: 'windup' },
  special_active: { scaleX: 1.14, scaleY: 0.93, headShift: 7, torsoShift: 5, legShift: -4, shiftX: 8, shiftY: -1, shearX: 0.15, rotDeg: 0, tintMode: 'special_active' },
  ko: { scaleX: 1.12, scaleY: 0.72, headShift: 0, torsoShift: 0, legShift: 0, shiftX: -2, shiftY: 6, shearX: 0, rotDeg: -92, tintMode: 'ko' },
  respawn: { scaleX: 0.97, scaleY: 1.04, headShift: 0, torsoShift: 0, legShift: 0, shiftX: 0, shiftY: -11, shearX: 0, rotDeg: 0, tintMode: 'respawn' },
};

/**
 * Generates a crisp nearest-neighbor articulated 128x128 reaction frame anchored to `feetAnchor`
 * for all 19 dedicated gameplay/reaction states with per-band limb separation and state markers.
 */
async function buildPoseFrame(croppedRgba, bboxW, bboxH, stateName, accentRgb, fighterId) {
  const spec = POSE_SPECS[stateName] ?? POSE_SPECS.idle;
  const maxW = FRAME_SIZE - PADDING_X * 2;
  const maxH = FRAME_SIZE - PADDING_TOP - PADDING_BOTTOM;
  const baseScale = Math.min(maxW / bboxW, maxH / bboxH);

  const targetH = Math.max(1, Math.min(maxH, Math.round(bboxH * baseScale * spec.scaleY)));
  const shearSpan = Math.abs(Math.round(targetH * spec.shearX)) + 10;
  const safeMaxW = Math.max(1, maxW - Math.min(28, shearSpan));
  const targetW = Math.max(1, Math.min(safeMaxW, Math.round(bboxW * baseScale * spec.scaleX)));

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

  // Add subtle golden astrolabe ring behind Cronomante for unmistakable silhouette
  if (fighterId === 'cronomante') {
    drawRingPx(frame, FRAME_SIZE, FRAME_SIZE, 64, 52, 26, 26, 2, [0xfa, 0xcc, 0x15], 210);
    drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 63, 24, 2, 6, [0x38, 0xbd, 0xf8], 220);
    drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 63, 74, 2, 6, [0x38, 0xbd, 0xf8], 220);
  }

  const footLineY = FRAME_SIZE - PADDING_BOTTOM;
  const cxFrame = FRAME_SIZE / 2;
  const baseOffsetX = Math.max(
    PADDING_X,
    Math.min(FRAME_SIZE - PADDING_X - targetW, Math.floor((FRAME_SIZE - targetW) / 2) + spec.shiftX)
  );
  const baseOffsetY = Math.max(PADDING_TOP, Math.min(FRAME_SIZE - PADDING_BOTTOM - targetH, footLineY - targetH + spec.shiftY));

  const rotRad = (spec.rotDeg * Math.PI) / 180;
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  const pivotX = baseOffsetX + targetW / 2;
  const pivotY = baseOffsetY + targetH * 0.55;

  for (let y = 0; y < targetH; y++) {
    const v = y / Math.max(1, targetH - 1);
    const bandShift = v < 0.34 ? spec.headShift : v < 0.68 ? spec.torsoShift : spec.legShift;
    const heightRatioFromFeet = 1 - v;
    const rowShear = Math.round(heightRatioFromFeet * targetH * spec.shearX);

    for (let x = 0; x < targetW; x++) {
      const srcOff = (y * targetW + x) * 4;
      if (resized[srcOff + 3] < 128) continue;

      let px = baseOffsetX + x + rowShear + bandShift;
      let py = baseOffsetY + y;

      if (spec.rotDeg !== 0) {
        const dx = px - pivotX;
        const dy = py - pivotY;
        px = Math.round(pivotX + dx * cosR - dy * sinR);
        py = Math.round(pivotY + dx * sinR + dy * cosR);
      }

      if (px < 1 || px >= FRAME_SIZE - 1 || py < 1 || py >= FRAME_SIZE - 1) continue;

      let r = resized[srcOff];
      let g = resized[srcOff + 1];
      let b = resized[srcOff + 2];

      if (spec.tintMode === 'dodge' || spec.tintMode === 'air_dodge') {
        r = Math.round(r * 0.6 + accentRgb[0] * 0.4);
        g = Math.round(g * 0.6 + accentRgb[1] * 0.4);
        b = Math.round(b * 0.6 + accentRgb[2] * 0.4);
      } else if (spec.tintMode === 'hitstun') {
        r = Math.min(255, Math.round(r * 0.72 + 72));
        g = Math.round(g * 0.72);
        b = Math.round(b * 0.72);
      } else if (spec.tintMode === 'ko') {
        const gray = Math.round(0.3 * r + 0.59 * g + 0.11 * b);
        r = Math.round(gray * 0.85);
        g = Math.round(gray * 0.78);
        b = Math.round(gray * 0.9);
      } else if (spec.tintMode === 'special_active') {
        r = Math.min(255, Math.round(r * 0.78 + accentRgb[0] * 0.22));
        g = Math.min(255, Math.round(g * 0.78 + accentRgb[1] * 0.22));
        b = Math.min(255, Math.round(b * 0.78 + accentRgb[2] * 0.22));
      }

      setPixel(frame, FRAME_SIZE, FRAME_SIZE, px, py, r, g, b, 255);
    }
  }

  // Dedicated crisp pixel-art reaction VFX baked directly into state frames
  switch (spec.tintMode) {
    case 'dash':
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 10, 46, 20, 3, accentRgb);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 14, 62, 16, 3, [255, 255, 255]);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 12, 78, 18, 3, accentRgb);
      break;
    case 'pivot':
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 86, 104, 14, 6, [235, 232, 224]);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 94, 96, 10, 6, accentRgb);
      break;
    case 'fast_fall':
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 30, 12, 3, 28, accentRgb);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 92, 10, 3, 30, [255, 255, 255]);
      break;
    case 'wall':
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 16, 40, 4, 42, [220, 226, 238]);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 20, 74, 6, 4, accentRgb);
      break;
    case 'ledge':
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 74, 22, 18, 4, [255, 240, 170]);
      break;
    case 'dodge':
      drawRingPx(frame, FRAME_SIZE, FRAME_SIZE, cxFrame + 2, 74, 34, 26, 2, accentRgb);
      break;
    case 'air_dodge':
      drawRingPx(frame, FRAME_SIZE, FRAME_SIZE, cxFrame, 64, 38, 34, 2, accentRgb);
      break;
    case 'hitstun':
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 82, 36, 16, 4, [255, 240, 120]);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 88, 30, 4, 16, [255, 110, 90]);
      break;
    case 'tumble':
      drawRingPx(frame, FRAME_SIZE, FRAME_SIZE, cxFrame, 62, 40, 40, 2, [255, 220, 140]);
      break;
    case 'land':
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 18, 112, 22, 6, [228, 222, 210]);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 88, 112, 22, 6, [228, 222, 210]);
      break;
    case 'attack':
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 86, 42, 24, 6, accentRgb);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 96, 48, 16, 22, [255, 255, 255]);
      break;
    case 'windup':
      drawRingPx(frame, FRAME_SIZE, FRAME_SIZE, 44, 54, 14, 14, 3, accentRgb);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 40, 50, 8, 8, [255, 255, 255]);
      break;
    case 'special_active':
      drawRingPx(frame, FRAME_SIZE, FRAME_SIZE, 84, 56, 24, 24, 3, accentRgb);
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 80, 48, 28, 8, [255, 255, 255]);
      break;
    case 'respawn':
      drawRectPx(frame, FRAME_SIZE, FRAME_SIZE, 36, 114, 56, 6, [255, 232, 130]);
      drawRingPx(frame, FRAME_SIZE, FRAME_SIZE, cxFrame, 110, 26, 6, 2, accentRgb);
      break;
    default:
      break;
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

async function findMultiPoseSheetPath(fighterId) {
  for (const ext of ['.jpg', '.png', '.webp']) {
    const candidate = path.join(MULTI_POSE_DIR, `${fighterId}-6x4-ref${ext}`);
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // try next extension
    }
  }
  return null;
}

/**
 * Fits an already-posed real pixel-art crop directly into a crisp 128x128 frame
 * anchored to `FEET_ANCHOR` with zero synthetic distortion or idle reuse.
 */
async function fitRealPoseToFrame(croppedRgba, bboxW, bboxH, stateName) {
  const maxW = FRAME_SIZE - PADDING_X * 2;
  const maxH = FRAME_SIZE - PADDING_TOP - PADDING_BOTTOM;
  const scale = Math.min(maxW / bboxW, maxH / bboxH);
  const targetW = Math.max(1, Math.min(maxW, Math.round(bboxW * scale)));
  const targetH = Math.max(1, Math.min(maxH, Math.round(bboxH * scale)));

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
  const offX = Math.floor((FRAME_SIZE - targetW) / 2);
  // Keep airborne/KO poses vertically centered so jumps & blasts read naturally;
  // ground states sit flush on the feetAnchor baseline.
  const isAirborne =
    stateName === 'jump_up' ||
    stateName === 'fall' ||
    stateName === 'fast_fall' ||
    stateName === 'air_dodge' ||
    stateName === 'tumble' ||
    stateName === 'ledge_hang' ||
    stateName === 'respawn';
  const offY = isAirborne
    ? Math.max(PADDING_TOP, Math.floor((FRAME_SIZE - targetH) / 2))
    : Math.max(PADDING_TOP, footLineY - targetH);

  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      const srcOff = (y * targetW + x) * 4;
      if (resized[srcOff + 3] < 128) continue;
      const dstOff = ((offY + y) * FRAME_SIZE + (offX + x)) * 4;
      frame[dstOff] = resized[srcOff];
      frame[dstOff + 1] = resized[srcOff + 1];
      frame[dstOff + 2] = resized[srcOff + 2];
      frame[dstOff + 3] = 255;
    }
  }

  applyCrispOutline(frame, FRAME_SIZE, FRAME_SIZE);
  return frame;
}

async function extractFromMultiPoseSheet(sheetPath, fighter) {
  const { data: mpRgba, info: mpInfo } = await sharp(sheetPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const mpW = mpInfo.width;
  const mpH = mpInfo.height;
  const rBounds = Array.from({ length: MP_ROWS + 1 }, (_, i) => Math.round((i * mpH) / MP_ROWS));
  const cBounds = Array.from({ length: MP_COLS + 1 }, (_, i) => Math.round((i * mpW) / MP_COLS));

  const sliceCell = (row, col) => {
    const x0 = cBounds[col] + MP_CELL_INSET;
    const x1 = cBounds[col + 1] - MP_CELL_INSET;
    const y0 = rBounds[row] + MP_CELL_INSET;
    const y1 = rBounds[row + 1] - MP_CELL_INSET;
    const cw = x1 - x0;
    const ch = y1 - y0;
    const raw = extractSubBuffer(mpRgba, mpW, x0, y0, cw, ch);
    const cleaned = removeSlateBackground(raw, cw, ch);
    const bbox = findOpaqueBoundingBox(cleaned, cw, ch);
    if (!bbox) return null;
    return {
      cropped: extractSubBuffer(cleaned, cw, bbox.left, bbox.top, bbox.width, bbox.height),
      bbox,
    };
  };

  const idleCell = sliceCell(0, 0);
  if (!idleCell) {
    throw new Error(`Empty idle cell in 6x4 sheet: ${sheetPath}`);
  }

  const sheetWidth = FRAME_SIZE * STATES.length;
  const sheetHeight = FRAME_SIZE;
  const sheetBuffer = Buffer.alloc(sheetWidth * sheetHeight * 4, 0);
  const stateEntries = {};
  let idleFrame = null;

  for (let stateIdx = 0; stateIdx < STATES.length; stateIdx++) {
    const stateName = STATES[stateIdx];
    const [row, col] = MP_STATE_CELL_MAP[stateName] ?? [0, 0];
    let cell = sliceCell(row, col);
    if (!cell) {
      console.warn(`  [WARN] ${fighter.id} empty cell r${row}c${col} for ${stateName}, using idle crop`);
      cell = idleCell;
    }

    const frame = await fitRealPoseToFrame(
      cell.cropped,
      cell.bbox.width,
      cell.bbox.height,
      stateName
    );
    if (stateName === 'idle') idleFrame = frame;

    const dstXBase = stateIdx * FRAME_SIZE;
    for (let fy = 0; fy < FRAME_SIZE; fy++) {
      const srcStart = fy * FRAME_SIZE * 4;
      const dstStart = (fy * sheetWidth + dstXBase) * 4;
      frame.copy(sheetBuffer, dstStart, srcStart, srcStart + FRAME_SIZE * 4);
    }

    stateEntries[stateName] = {
      index: stateIdx,
      x: dstXBase,
      y: 0,
      width: FRAME_SIZE,
      height: FRAME_SIZE,
      sourceBBox: cell.bbox,
    };
  }

  return {
    sheetBuffer,
    sheetWidth,
    sheetHeight,
    stateEntries,
    idleFrame,
    portraitSource: idleCell,
    multiPoseSheet: true,
  };
}

async function main() {
  console.log('=== Super Vibe Coder — Hybrid 6x4 Multi-Pose / 4x4 Sprite Atlas Pipeline (v3.1.0) ===');
  console.log(`Fallback 4x4 Source: ${SOURCE_IMAGE}`);
  console.log(`Multi-Pose 6x4 Dir:  ${MULTI_POSE_DIR}`);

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

  let realSheetCount = 0;
  let fallbackCount = 0;

  for (const fighter of ROSTER_4X4) {
    const mpPath = await findMultiPoseSheetPath(fighter.id);
    const sheetWidth = FRAME_SIZE * STATES.length;
    const sheetHeight = FRAME_SIZE;
    let sheetBuffer;
    let stateEntries;
    let idleFrame;
    let portraitSource;
    let multiPoseSheet;

    if (mpPath) {
      const result = await extractFromMultiPoseSheet(mpPath, fighter);
      sheetBuffer = result.sheetBuffer;
      stateEntries = result.stateEntries;
      idleFrame = result.idleFrame;
      portraitSource = result.portraitSource;
      multiPoseSheet = true;
      realSheetCount += 1;
    } else {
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

      if (fighter.id === 'cronomante') {
        transformCronomantePalette(cropped);
      }

      sheetBuffer = Buffer.alloc(sheetWidth * sheetHeight * 4, 0);
      stateEntries = {};
      idleFrame = null;

      for (let stateIdx = 0; stateIdx < STATES.length; stateIdx++) {
        const stateName = STATES[stateIdx];
        const frame = await buildPoseFrame(
          cropped,
          bbox.width,
          bbox.height,
          stateName,
          fighter.accent,
          fighter.id
        );
        if (stateName === 'idle') idleFrame = frame;

        const dstXBase = stateIdx * FRAME_SIZE;
        for (let fy = 0; fy < FRAME_SIZE; fy++) {
          const srcStart = fy * FRAME_SIZE * 4;
          const dstStart = (fy * sheetWidth + dstXBase) * 4;
          frame.copy(sheetBuffer, dstStart, srcStart, srcStart + FRAME_SIZE * 4);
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

      portraitSource = { cropped, bbox };
      multiPoseSheet = false;
      fallbackCount += 1;
    }

    // Pack idle frame into the 512x512 4x4 reference atlas
    if (idleFrame) {
      const atlasXBase = fighter.col * FRAME_SIZE;
      const atlasYBase = fighter.row * FRAME_SIZE;
      for (let fy = 0; fy < FRAME_SIZE; fy++) {
        const srcStart = fy * FRAME_SIZE * 4;
        const dstStart = ((atlasYBase + fy) * atlasW + atlasXBase) * 4;
        idleFrame.copy(atlasBuffer, dstStart, srcStart, srcStart + FRAME_SIZE * 4);
      }
    }

    const spritePath = path.join(SPRITES_OUT_DIR, `${fighter.id}.png`);
    await sharp(sheetBuffer, {
      raw: { width: sheetWidth, height: sheetHeight, channels: 4 },
    })
      .png({ compressionLevel: 9 })
      .toFile(spritePath);

    const portraitPath = path.join(PORTRAITS_OUT_DIR, `${fighter.id}.png`);
    await generatePortrait(
      portraitSource.cropped,
      portraitSource.bbox.width,
      portraitSource.bbox.height,
      portraitPath
    );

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
      multiPoseSheet,
      uniquePoseCount: STATES.length,
      anchor: FEET_ANCHOR,
      states: stateEntries,
    });

    console.log(
      `  [${multiPoseSheet ? '6x4' : '4x4'}] r${fighter.row + 1}c${fighter.col + 1} ${fighter.id.padEnd(11)} -> ${sheetWidth}x${sheetHeight} sheet + 96x96 portrait`
    );
  }

  await sharp(atlasBuffer, {
    raw: { width: atlasW, height: atlasH, channels: 4 },
  })
    .png({ compressionLevel: 9 })
    .toFile(ATLAS_OUT_PATH);

  const manifest = {
    version: '3.1.0',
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
  console.log(`Manifest written: ${MANIFEST_OUT_PATH} (v3.1.0)`);
  console.log(
    `Completed: ${fightersManifest.length} fighters (${realSheetCount} real 6x4 multi-pose, ${fallbackCount} articulated fallback), ${fightersManifest.length * STATES.length} poses.`
  );
}

main().catch((err) => {
  console.error('\n[FATAL] 4x4 sprite extraction failed:', err.message);
  process.exit(1);
});
