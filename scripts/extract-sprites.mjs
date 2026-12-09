import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const SOURCE_IMAGE = path.join(ROOT, 'public', 'assets', 'roster-sheet.jpg');
const SPRITES_OUT_DIR = path.join(ROOT, 'public', 'assets', 'sprites');
const PORTRAITS_OUT_DIR = path.join(ROOT, 'public', 'assets', 'portraits');
const MANIFEST_OUT_PATH = path.join(ROOT, 'src', 'data', 'sprites-manifest.json');

const EXPECTED_ROWS = 17; // Row 0 = header, Rows 1..16 = fighters
const EXPECTED_COLS = 6;  // Col 0 = name, Cols 1..5 = IDLE, RUN, JUMP, ATTACK, HURT
const STATES = ['IDLE', 'RUN', 'JUMP', 'ATTACK', 'HURT'];

const FRAME_SIZE = 112;
const PADDING_X = 4;
const PADDING_TOP = 4;
const PADDING_BOTTOM = 4;
const PORTRAIT_SIZE = 96;

const ROSTER_ORDER = [
  { id: 'elfo', name: 'Elfo' },
  { id: 'mago', name: 'Mago' },
  { id: 'demonio', name: 'Demônio' },
  { id: 'barbaro', name: 'Bárbaro' },
  { id: 'arqueiro', name: 'Arqueiro' },
  { id: 'cavalheiro', name: 'Cavalheiro' },
  { id: 'samurai', name: 'Samurai' },
  { id: 'bruxo', name: 'Bruxo' },
  { id: 'druida', name: 'Druida' },
  { id: 'ogro', name: 'Ogro' },
  { id: 'elfo_negro', name: 'Elfo Negro' },
  { id: 'paladino', name: 'Paladino' },
  { id: 'monge', name: 'Monge' },
  { id: 'assassino', name: 'Assassino' },
  { id: 'necromante', name: 'Necromante' },
  { id: 'valkyrie', name: 'Valkyrie' },
];

function computeLumaAndChroma(r, g, b) {
  const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const chroma = max - min;
  return { luma, chroma };
}

/**
 * Builds horizontal and vertical projection profiles measuring how strongly
 * each scanline resembles a continuous light-gray table divider.
 */
function buildDividerProfiles(rgba, width, height) {
  const rowScore = new Float64Array(height);
  const colScore = new Float64Array(width);

  for (let y = 0; y < height; y++) {
    let grayCount = 0;
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      const { luma, chroma } = computeLumaAndChroma(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
      if (chroma <= 24 && luma >= 110 && luma <= 215) {
        grayCount++;
      }
    }
    rowScore[y] = grayCount / width;
  }

  // Skip top header band when scoring vertical dividers so header shading doesn't skew scores
  const startY = Math.floor(height * 0.06);
  const sampleH = Math.max(1, height - startY);
  for (let x = 0; x < width; x++) {
    let grayCount = 0;
    for (let y = startY; y < height; y++) {
      const idx = (y * width + x) * 4;
      const { luma, chroma } = computeLumaAndChroma(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
      if (chroma <= 24 && luma >= 110 && luma <= 215) {
        grayCount++;
      }
    }
    colScore[x] = grayCount / sampleH;
  }

  return { rowScore, colScore };
}

/**
 * Extracts local peak clusters above threshold from a 1D projection profile.
 */
function findProfilePeaks(profile, threshold, minSeparation) {
  const rawPeaks = [];
  let inRun = false;
  let runStart = 0;

  for (let i = 0; i < profile.length; i++) {
    if (profile[i] >= threshold) {
      if (!inRun) {
        inRun = true;
        runStart = i;
      }
    } else if (inRun) {
      rawPeaks.push(summarizeRun(profile, runStart, i - 1));
      inRun = false;
    }
  }
  if (inRun) {
    rawPeaks.push(summarizeRun(profile, runStart, profile.length - 1));
  }

  // Merge peaks closer than minSeparation by keeping the stronger one
  const merged = [];
  for (const peak of rawPeaks) {
    const prev = merged[merged.length - 1];
    if (prev && peak.pos - prev.pos < minSeparation) {
      if (peak.score > prev.score) {
        merged[merged.length - 1] = peak;
      }
    } else {
      merged.push(peak);
    }
  }

  return merged;
}

function summarizeRun(profile, start, end) {
  let bestPos = start;
  let bestScore = -1;
  let weightedSum = 0;
  let weightTotal = 0;
  for (let i = start; i <= end; i++) {
    const s = profile[i];
    if (s > bestScore) {
      bestScore = s;
      bestPos = i;
    }
    weightedSum += i * s;
    weightTotal += s;
  }
  return {
    pos: Math.round(weightTotal > 0 ? weightedSum / weightTotal : bestPos),
    start,
    end,
    score: bestScore,
  };
}

/**
 * Resolves exact grid boundaries (length = expectedCells + 1) using detected
 * projection peaks, with calibrated proportional fallback only for weak/missing dividers.
 */
function resolveAxisBoundaries(profile, totalLength, expectedCells, axisName) {
  const expectedInternal = expectedCells - 1;
  const approxStep = totalLength / expectedCells;
  const minSeparation = Math.max(8, Math.floor(approxStep * 0.45));

  // Ignore outer border pixels (within 2% of edges) when finding internal dividers
  const edgeMargin = Math.max(4, Math.floor(approxStep * 0.25));
  const candidates = findProfilePeaks(profile, 0.42, minSeparation).filter(
    (p) => p.pos > edgeMargin && p.pos < totalLength - edgeMargin
  );

  // Relax threshold slightly if fewer than half the dividers were found strongly
  const peaks =
    candidates.length >= Math.floor(expectedInternal * 0.6)
      ? candidates
      : findProfilePeaks(profile, 0.28, minSeparation).filter(
          (p) => p.pos > edgeMargin && p.pos < totalLength - edgeMargin
        );

  if (peaks.length < Math.ceil(expectedInternal * 0.5)) {
    throw new Error(
      `Dynamic grid detection failed on ${axisName}: found only ${peaks.length}/${expectedInternal} divider peaks.`
    );
  }

  // Calibrate anchor step from median spacing between consecutive detected peaks
  const spacings = [];
  for (let i = 1; i < peaks.length; i++) {
    const d = peaks[i].pos - peaks[i - 1].pos;
    if (d >= approxStep * 0.65 && d <= approxStep * 1.35) {
      spacings.push(d);
    }
  }
  spacings.sort((a, b) => a - b);
  const calibratedStep =
    spacings.length > 0 ? spacings[Math.floor(spacings.length / 2)] : approxStep;

  // If exact count of strong internal dividers was found, validate and use them directly
  if (peaks.length === expectedInternal) {
    const internal = peaks.map((p) => p.pos);
    const meta = peaks.map((p, idx) => ({
      index: idx + 1,
      pos: p.pos,
      mode: 'detected',
      score: Number(p.score.toFixed(3)),
    }));
    const boundaries = [0, ...internal, totalLength];
    for (let i = 0; i < expectedCells; i++) {
      const size = boundaries[i + 1] - boundaries[i];
      if (size < 20) {
        throw new Error(
          `Invalid ${axisName} cell ${i}: [${boundaries[i]}..${boundaries[i + 1]}] (size ${size}px)`
        );
      }
    }
    return { boundaries, meta, calibratedStep };
  }

  const internal = [];
  const meta = [];

  for (let i = 1; i <= expectedInternal; i++) {
    const predicted =
      internal.length > 0
        ? internal[internal.length - 1] + calibratedStep
        : (i * totalLength) / expectedCells;

    const searchRadius = calibratedStep * 0.35;
    let bestMatch = null;
    let bestDist = Infinity;

    for (const p of peaks) {
      const dist = Math.abs(p.pos - predicted);
      if (dist <= searchRadius && dist < bestDist) {
        bestDist = dist;
        bestMatch = p;
      }
    }

    if (bestMatch) {
      internal.push(bestMatch.pos);
      meta.push({
        index: i,
        pos: bestMatch.pos,
        mode: 'detected',
        score: Number(bestMatch.score.toFixed(3)),
      });
    } else {
      const fallbackPos = Math.round(predicted);
      internal.push(fallbackPos);
      meta.push({
        index: i,
        pos: fallbackPos,
        mode: 'calibrated-fallback',
        score: Number((profile[fallbackPos] ?? 0).toFixed(3)),
      });
    }
  }

  const boundaries = [0, ...internal, totalLength];

  // Validate strictly increasing & reasonable cell sizes
  for (let i = 0; i < expectedCells; i++) {
    const size = boundaries[i + 1] - boundaries[i];
    if (size < 20) {
      throw new Error(
        `Invalid ${axisName} cell ${i}: [${boundaries[i]}..${boundaries[i + 1]}] (size ${size}px)`
      );
    }
  }

  const detectedCount = meta.filter((m) => m.mode === 'detected').length;
  if (detectedCount < Math.ceil(expectedInternal * 0.5)) {
    throw new Error(
      `Grid detection on ${axisName} relied too heavily on fallback (${detectedCount}/${expectedInternal} detected).`
    );
  }

  return { boundaries, meta, calibratedStep };
}

/**
 * Removes exterior white / light-gray background via 4-connected border Flood-Fill BFS,
 * preserving all interior whites (eyes, wizard beard, silver armor, highlights),
 * then applies targeted anti-fringing along the outer silhouette.
 */
function removeBackgroundAndAntiFringe(cellRgba, width, height) {
  const totalPixels = width * height;
  const visited = new Uint8Array(totalPixels);
  const isBg = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const isExteriorBgPixel = (pixelIndex) => {
    const off = pixelIndex * 4;
    const r = cellRgba[off];
    const g = cellRgba[off + 1];
    const b = cellRgba[off + 2];
    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const { luma, chroma } = computeLumaAndChroma(r, g, b);
    // Strict paper background + faint JPEG glow-bleed on white paper
    return (
      (luma >= 210 && chroma <= 28) ||
      (luma >= 232 && chroma <= 38 && minC >= 200)
    );
  };

  const enqueueIfBg = (x, y) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    if (isExteriorBgPixel(idx)) {
      visited[idx] = 1;
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  // Seed BFS from all 4 cell borders
  for (let x = 0; x < width; x++) {
    enqueueIfBg(x, 0);
    enqueueIfBg(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueIfBg(0, y);
    enqueueIfBg(width - 1, y);
  }

  // 4-connected flood-fill so diagonal dark outlines stay sealed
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

  // Remove enclosed white/tinted JPEG paper pockets trapped inside weapons, limbs, hair loops, and auras
  removeEnclosedPaperPockets(out, width, height);

  // Three-pass surgical border halo decontamination (removes JPEG white/gray/glow-paper fringe completely
  // while preserving saturated luminous VFX cores such as Mago's orb and Monge's golden chi blast)
  for (let pass = 0; pass < 3; pass++) {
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
        const r = out[off];
        const g = out[off + 1];
        const b = out[off + 2];
        const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const { luma, chroma } = computeLumaAndChroma(r, g, b);
        const lumaThreshold = pass === 0 ? 184 : pass === 1 ? 200 : 216;
        const chromaThreshold = pass === 0 ? 34 : pass === 1 ? 30 : 26;
        const isNeutralFringe = luma >= lumaThreshold && chroma <= chromaThreshold;
        const isTintedPaperHalo = pass < 2 && luma >= 220 && chroma <= 44 && minC >= 186;
        if (isNeutralFringe || isTintedPaperHalo) {
          toClear.push(idx);
        }
      }
    }
    for (const idx of toClear) {
      out[idx * 4 + 3] = 0;
    }
  }

  // Eliminate isolated noise islands (< 6 opaque pixels)
  removeSmallIslands(out, width, height, 6);

  return out;
}

/**
 * Finds and clears trapped white JPEG paper holes enclosed by weapons, limbs,
 * hair loops, trident prongs, or auras using seed-and-grow hysteresis.
 * Preserves interior character whites (beards, eyes, armor highlights) and
 * glowing magical cores (Mago's cyan orb, Monge's golden chi blast) via a
 * surrounding border luminosity/saturation guard.
 */
function removeEnclosedPaperPockets(rgba, width, height) {
  const total = width * height;
  const seen = new Uint8Array(total);
  const queue = new Int32Array(total);
  const component = [];

  const isPaperSeed = (idx) => {
    const off = idx * 4;
    if (rgba[off + 3] === 0) return false;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const { luma, chroma } = computeLumaAndChroma(r, g, b);
    return luma >= 236 && chroma <= 26 && minC >= 212;
  };

  const isPaperGrow = (idx) => {
    const off = idx * 4;
    if (rgba[off + 3] === 0) return false;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const { luma, chroma } = computeLumaAndChroma(r, g, b);
    return luma >= 210 && chroma <= 30 && minC >= 186;
  };

  for (let start = 0; start < total; start++) {
    if (seen[start] || !isPaperSeed(start)) continue;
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

      if (x > 0 && !seen[idx - 1] && isPaperGrow(idx - 1)) {
        seen[idx - 1] = 1;
        queue[tail++] = idx - 1;
      }
      if (x + 1 < width && !seen[idx + 1] && isPaperGrow(idx + 1)) {
        seen[idx + 1] = 1;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && !seen[idx - width] && isPaperGrow(idx - width)) {
        seen[idx - width] = 1;
        queue[tail++] = idx - width;
      }
      if (y + 1 < height && !seen[idx + width] && isPaperGrow(idx + width)) {
        seen[idx + width] = 1;
        queue[tail++] = idx + width;
      }
    }

    // Preserve tiny 1-2px specular eye highlights
    if (component.length < 3) continue;

    // Inspect surrounding opaque border pixels to protect interior whites (beards, armor highlights,
    // eyes) and luminous magic cores (Mago's cyan orb, Monge's golden chi blast)
    const compSet = new Set(component);
    let borderCount = 0;
    let darkBorderCount = 0;
    let borderLumaSum = 0;
    let borderChromaSum = 0;
    for (const idx of component) {
      const x = idx % width;
      const y = (idx - x) / width;
      const neighbors = [];
      if (x > 0) neighbors.push(idx - 1);
      if (x + 1 < width) neighbors.push(idx + 1);
      if (y > 0) neighbors.push(idx - width);
      if (y + 1 < height) neighbors.push(idx + width);

      for (const n of neighbors) {
        if (compSet.has(n) || rgba[n * 4 + 3] === 0) continue;
        const noff = n * 4;
        const { luma, chroma } = computeLumaAndChroma(rgba[noff], rgba[noff + 1], rgba[noff + 2]);
        borderLumaSum += luma;
        borderChromaSum += chroma;
        if (luma <= 135) {
          darkBorderCount++;
        }
        borderCount++;
      }
    }

    const avgBorderLuma = borderCount > 0 ? borderLumaSum / borderCount : 0;
    const avgBorderChroma = borderCount > 0 ? borderChromaSum / borderCount : 0;
    const darkBorderRatio = borderCount > 0 ? darkBorderCount / borderCount : 0;
    let purePaperCount = 0;
    for (const idx of component) {
      const off = idx * 4;
      const { luma, chroma } = computeLumaAndChroma(rgba[off], rgba[off + 1], rgba[off + 2]);
      if (luma >= 245 && chroma <= 14) {
        purePaperCount++;
      }
    }

    // Protect glowing colorful magic cores (Mago's cyan orb, Monge's golden chi blast)
    const isGlowingMagicCore = avgBorderLuma >= 142 && avgBorderChroma >= 24;
    if (isGlowingMagicCore) continue;

    // Large pure-white paper holes (bowstring loops, hair loops, wide limb gaps) always clear;
    // smaller pockets (3..5 pure-paper px) require dark surrounding outlines so interior whites
    // like Mago's beard and Paladino's silver armor highlights stay 100% intact.
    const isLargePurePaperHole = purePaperCount >= 6;
    const isDarkFramedSmallHole = avgBorderLuma < 152 && darkBorderRatio >= 0.25;
    if (!isLargePurePaperHole && !isDarkFramedSmallHole) continue;

    for (const idx of component) {
      rgba[idx * 4 + 3] = 0;
    }
  }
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

      const neighbors = [];
      if (x > 0) neighbors.push(idx - 1);
      if (x + 1 < width) neighbors.push(idx + 1);
      if (y > 0) neighbors.push(idx - width);
      if (y + 1 < height) neighbors.push(idx + width);

      for (const n of neighbors) {
        if (!seen[n] && rgba[n * 4 + 3] > 0) {
          seen[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    if (component.length < minIslandSize) {
      for (const idx of component) {
        rgba[idx * 4 + 3] = 0;
      }
    }
  }
}

function applyPixelOutline(rgba, width, height) {
  const outlineMask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const alpha = rgba[idx * 4 + 3];
      // Crisp 1-bit alpha threshold
      if (alpha < 128) {
        rgba[idx * 4 + 3] = 0;
      } else {
        rgba[idx * 4 + 3] = 255;
      }
    }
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
      const alpha = rgba[(y * width + x) * 4 + 3];
      if (alpha > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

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
    const srcEnd = srcStart + width * 4;
    rgba.copy(buf, y * width * 4, srcStart, srcEnd);
  }
  return buf;
}

/**
 * Estimates the fighter's core body/feet horizontal spine X inside the cropped pose
 * so wide ATTACK poses (arrows, orbs, tridents, staves, chi blasts) keep their feet
 * aligned with IDLE/RUN instead of jumping backward on attack startup.
 */
function estimateBodyPivotX(rgba, width, height) {
  const total = width * height;
  const seen = new Uint8Array(total);
  const queue = new Int32Array(total);
  let largestComp = [];

  for (let start = 0; start < total; start++) {
    if (seen[start] || rgba[start * 4 + 3] <= 20) continue;
    let head = 0;
    let tail = 0;
    const comp = [];
    seen[start] = 1;
    queue[tail++] = start;

    while (head < tail) {
      const idx = queue[head++];
      comp.push(idx);
      const x = idx % width;
      const y = (idx - x) / width;
      if (x > 0 && !seen[idx - 1] && rgba[(idx - 1) * 4 + 3] > 20) {
        seen[idx - 1] = 1;
        queue[tail++] = idx - 1;
      }
      if (x + 1 < width && !seen[idx + 1] && rgba[(idx + 1) * 4 + 3] > 20) {
        seen[idx + 1] = 1;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && !seen[idx - width] && rgba[(idx - width) * 4 + 3] > 20) {
        seen[idx - width] = 1;
        queue[tail++] = idx - width;
      }
      if (y + 1 < height && !seen[idx + width] && rgba[(idx + width) * 4 + 3] > 20) {
        seen[idx + width] = 1;
        queue[tail++] = idx + width;
      }
    }

    if (comp.length > largestComp.length) {
      largestComp = comp;
    }
  }

  if (largestComp.length === 0) {
    return width * 0.5;
  }

  const colWeights = new Float64Array(width);
  for (const idx of largestComp) {
    const x = idx % width;
    const y = (idx - x) / width;
    // Weight torso & legs more strongly than raised weapons/wings
    const yRatio = y / Math.max(1, height - 1);
    const weight = yRatio >= 0.45 ? 1.6 : 0.9;
    colWeights[x] += weight;
  }

  // Sliding body-width window finds the densest torso+feet spine column
  const winHalf = Math.min(12, Math.max(4, Math.floor(width * 0.2)));
  let bestX = Math.floor(width * 0.5);
  let bestScore = -1;
  for (let x = 0; x < width; x++) {
    let score = 0;
    const xMin = Math.max(0, x - winHalf);
    const xMax = Math.min(width - 1, x + winHalf);
    for (let k = xMin; k <= xMax; k++) {
      score += colWeights[k];
    }
    if (score > bestScore) {
      bestScore = score;
      bestX = x;
    }
  }
  return bestX;
}

async function normalizePoseToFrame(croppedRgba, bboxW, bboxH, alignToBodyPivot = false) {
  const maxW = FRAME_SIZE - PADDING_X * 2;
  const maxH = FRAME_SIZE - PADDING_TOP - PADDING_BOTTOM;
  // Preserve 1:1 native pixel scale across all poses so wide ATTACK animations
  // never shrink the fighter relative to IDLE/RUN/JUMP; only scale down if oversized.
  const scale = Math.min(1, maxW / bboxW, maxH / bboxH);
  const scaledW = Math.max(1, Math.round(bboxW * scale));
  const scaledH = Math.max(1, Math.round(bboxH * scale));

  const resized = await sharp(croppedRgba, {
    raw: { width: bboxW, height: bboxH, channels: 4 },
  })
    .resize(scaledW, scaledH, {
      kernel: sharp.kernel.nearest,
      fit: 'fill',
    })
    .raw()
    .toBuffer();

  const frame = Buffer.alloc(FRAME_SIZE * FRAME_SIZE * 4, 0);
  let offsetX = Math.floor((FRAME_SIZE - scaledW) / 2);
  if (alignToBodyPivot) {
    const pivotX = estimateBodyPivotX(resized, scaledW, scaledH);
    const desiredOffsetX = Math.round(FRAME_SIZE * 0.5 - pivotX);
    const minX = PADDING_X;
    const maxX = FRAME_SIZE - PADDING_X - scaledW;
    offsetX = Math.max(minX, Math.min(maxX, desiredOffsetX));
  }
  const offsetY = FRAME_SIZE - PADDING_BOTTOM - scaledH;

  for (let y = 0; y < scaledH; y++) {
    const dstY = offsetY + y;
    if (dstY < 0 || dstY >= FRAME_SIZE) continue;
    const srcRow = y * scaledW * 4;
    const dstRow = (dstY * FRAME_SIZE + offsetX) * 4;
    resized.copy(frame, dstRow, srcRow, srcRow + scaledW * 4);
  }

  // Apply crisp 1px dark #120e1a pixel-art outline after nearest resize
  applyPixelOutline(frame, FRAME_SIZE, FRAME_SIZE);

  return { frame, scaledW, scaledH, offsetX, offsetY };
}

async function generatePortrait(idleCroppedRgba, bboxW, bboxH, outPath) {
  // Focus on face and upper torso (~64% of character height from top)
  const cropH = Math.max(1, Math.min(bboxH, Math.round(bboxH * 0.64)));
  const cropSide = Math.max(cropH, Math.min(bboxW, Math.round(cropH * 1.05)));
  const cropW = Math.min(bboxW, cropSide);
  const cropLeft = Math.max(0, Math.floor((bboxW - cropW) / 2));

  const sub = extractSubBuffer(idleCroppedRgba, bboxW, cropLeft, 0, cropW, cropH);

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
  applyPixelOutline(portraitBuf, PORTRAIT_SIZE, PORTRAIT_SIZE);

  await sharp(portraitBuf, {
    raw: { width: PORTRAIT_SIZE, height: PORTRAIT_SIZE, channels: 4 },
  })
    .png()
    .toFile(outPath);
}

async function main() {
  console.log('=== Super Vibe Coder — Sprite Extraction Pipeline ===');
  console.log(`Source: ${SOURCE_IMAGE}`);

  const meta = await sharp(SOURCE_IMAGE).metadata();
  console.log(
    `Metadata: ${meta.width}x${meta.height}, format=${meta.format}, channels=${meta.channels}`
  );

  const { data: rgba, info } = await sharp(SOURCE_IMAGE)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const { rowScore, colScore } = buildDividerProfiles(rgba, width, height);

  const rowResult = resolveAxisBoundaries(rowScore, height, EXPECTED_ROWS, 'rows');
  const colResult = resolveAxisBoundaries(colScore, width, EXPECTED_COLS, 'columns');

  console.log('\nDetected Horizontal Boundaries (17 rows):');
  console.log(`  Y = [${rowResult.boundaries.join(', ')}]`);
  for (const m of rowResult.meta) {
    console.log(`  Divider #${m.index}: y=${m.pos} (${m.mode}, score=${m.score})`);
  }

  console.log('\nDetected Vertical Boundaries (6 columns):');
  console.log(`  X = [${colResult.boundaries.join(', ')}]`);
  for (const m of colResult.meta) {
    console.log(`  Divider #${m.index}: x=${m.pos} (${m.mode}, score=${m.score})`);
  }

  await fs.mkdir(SPRITES_OUT_DIR, { recursive: true });
  await fs.mkdir(PORTRAITS_OUT_DIR, { recursive: true });
  await fs.mkdir(path.dirname(MANIFEST_OUT_PATH), { recursive: true });

  const CELL_INSET = 2; // Exclude divider line pixels themselves
  const fightersManifest = [];

  for (let rowIdx = 1; rowIdx <= ROSTER_ORDER.length; rowIdx++) {
    const fighter = ROSTER_ORDER[rowIdx - 1];
    const y0 = rowResult.boundaries[rowIdx] + CELL_INSET;
    const y1 = rowResult.boundaries[rowIdx + 1] - CELL_INSET;
    const cellH = y1 - y0;

    if (cellH <= 16) {
      throw new Error(`Cell height too small for ${fighter.id}: ${cellH}px`);
    }

    const sheetWidth = FRAME_SIZE * STATES.length;
    const sheetHeight = FRAME_SIZE;
    const sheetBuffer = Buffer.alloc(sheetWidth * sheetHeight * 4, 0);
    const stateEntries = {};

    let idleCropData = null;

    for (let stateIdx = 0; stateIdx < STATES.length; stateIdx++) {
      const stateName = STATES[stateIdx];
      const colIdx = stateIdx + 1; // Col 0 is fighter name
      const x0 = colResult.boundaries[colIdx] + CELL_INSET;
      const x1 = colResult.boundaries[colIdx + 1] - CELL_INSET;
      const cellW = x1 - x0;

      if (cellW <= 16) {
        throw new Error(`Cell width too small for ${fighter.id} (${stateName}): ${cellW}px`);
      }

      const rawCell = extractSubBuffer(rgba, width, x0, y0, cellW, cellH);
      const cleaned = removeBackgroundAndAntiFringe(rawCell, cellW, cellH);
      const bbox = findOpaqueBoundingBox(cleaned, cellW, cellH);

      if (!bbox) {
        throw new Error(`Empty sprite after background removal: ${fighter.id} (${stateName})`);
      }

      const cropped = extractSubBuffer(
        cleaned,
        cellW,
        bbox.left,
        bbox.top,
        bbox.width,
        bbox.height
      );

      if (stateName === 'IDLE') {
        idleCropData = { cropped, width: bbox.width, height: bbox.height };
      }

      const alignBodyPivot = stateName === 'ATTACK' || stateName === 'IDLE' || stateName === 'RUN';
      const { frame } = await normalizePoseToFrame(cropped, bbox.width, bbox.height, alignBodyPivot);

      // Blit frame into spritesheet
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

    const spritePath = path.join(SPRITES_OUT_DIR, `${fighter.id}.png`);
    await sharp(sheetBuffer, {
      raw: { width: sheetWidth, height: sheetHeight, channels: 4 },
    })
      .png()
      .toFile(spritePath);

    const portraitPath = path.join(PORTRAITS_OUT_DIR, `${fighter.id}.png`);
    await generatePortrait(
      idleCropData.cropped,
      idleCropData.width,
      idleCropData.height,
      portraitPath
    );

    fightersManifest.push({
      id: fighter.id,
      name: fighter.name,
      spritesheet: `/assets/sprites/${fighter.id}.png`,
      portrait: `/assets/portraits/${fighter.id}.png`,
      sheetWidth,
      sheetHeight,
      frameWidth: FRAME_SIZE,
      frameHeight: FRAME_SIZE,
      stateCount: STATES.length,
      anchor: {
        x: 0.5,
        y: Number(((FRAME_SIZE - PADDING_BOTTOM) / FRAME_SIZE).toFixed(4)),
      },
      states: stateEntries,
    });

    console.log(
      `  [OK] #${String(rowIdx).padStart(2, '0')} ${fighter.id.padEnd(11)} -> sprites/${fighter.id}.png + portraits/${fighter.id}.png`
    );
  }

  const manifest = {
    version: '1.0.0',
    source: '/assets/roster-sheet.jpg',
    sourceDimensions: { width, height },
    frameWidth: FRAME_SIZE,
    frameHeight: FRAME_SIZE,
    portraitSize: PORTRAIT_SIZE,
    states: STATES,
    grid: {
      rows: rowResult.boundaries,
      columns: colResult.boundaries,
    },
    fighters: fightersManifest,
  };

  await fs.writeFile(MANIFEST_OUT_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`\nManifest written: ${MANIFEST_OUT_PATH}`);
  console.log(`Completed: ${fightersManifest.length} fighters, ${fightersManifest.length * STATES.length} poses, ${fightersManifest.length} portraits.`);
}

main().catch((err) => {
  console.error('\n[FATAL] Sprite extraction failed:', err.message);
  process.exit(1);
});
