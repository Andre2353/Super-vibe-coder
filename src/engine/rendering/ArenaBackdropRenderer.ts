import type { ArenaDefinition, PlatformDefinition } from '../types';
import type { Camera } from './Camera';
import type { PixelArtAtlas } from './PixelArtAtlas';

/**
 * 16-bit Pixel Art procedural renderer for all 4 Dark Fantasy arenas.
 * Draws onto the low-res internal pixel buffer (640x360) using Bayer 4x4
 * dithering, pixel clouds/moons, lit citadel windows, animated pixel torches,
 * and pre-baked 16x16 tilesets from PixelArtAtlas.
 */
export function renderParallaxSkyAndSilhouettes(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  camera: Camera,
  atlas: PixelArtAtlas,
  tick: number,
  viewW: number,
  viewH: number
): void {
  const pal = arena.palette;

  // 1. Discrete 16-bit sky bands with Bayer 4x4 ordered dithering transitions
  const c0 = pal.skyTop;
  const c1 = blendHex(pal.skyTop, pal.skyBottom, 0.35);
  const c2 = blendHex(pal.skyTop, pal.skyBottom, 0.7);
  const c3 = pal.skyBottom;
  const c4 = blendHex(pal.skyBottom, pal.horizonGlow, 0.42);

  const bands: Array<{ y: number; h: number; a: string; b?: string; t?: number }> = [
    { y: 0, h: 52, a: c0 },
    { y: 52, h: 16, a: c0, b: c1, t: 6 },
    { y: 68, h: 56, a: c1 },
    { y: 124, h: 16, a: c1, b: c2, t: 8 },
    { y: 140, h: 64, a: c2 },
    { y: 204, h: 16, a: c2, b: c3, t: 8 },
    { y: 220, h: 64, a: c3 },
    { y: 284, h: 20, a: c3, b: c4, t: 8 },
    { y: 304, h: viewH - 304, a: c4 },
  ];

  for (const band of bands) {
    if (band.b && band.t !== undefined) {
      atlas.fillBayerDitherRect(ctx, 0, band.y, viewW, band.h, band.a, band.b, band.t);
    } else {
      ctx.fillStyle = band.a;
      ctx.fillRect(0, band.y, viewW, band.h);
    }
  }

  // 2. Twinkling 1px pixel stars in upper sky
  ctx.fillStyle = '#f0e6d2';
  for (let i = 0; i < 18; i++) {
    const sx = (i * 97 + 31) % viewW;
    const sy = (i * 41 + 11) % 135;
    if (((tick >> 4) + i) % 5 !== 0) {
      ctx.fillRect(sx, sy, 1, 1);
    }
  }

  // 3. Stepped Pixel Moon / Volcanic Sun (no smooth circles or blur)
  const moonX = Math.round(viewW * 0.74 - (camera.x - 800) * 0.03);
  const moonY = Math.round(64 - (camera.y - 500) * 0.02);
  const moonCore =
    arena.id === 'bastilha_flutuante'
      ? '#f2d98d'
      : arena.id === 'santuario_das_ruinas'
        ? '#9ff5cc'
        : arena.id === 'forja_vulcanica'
          ? '#ff8533'
          : '#e65045';
  const moonRim =
    arena.id === 'bastilha_flutuante'
      ? '#c9a24b'
      : arena.id === 'santuario_das_ruinas'
        ? '#45a87a'
        : '#a6261c';
  drawPixelDisc(ctx, moonX, moonY, 22, moonRim);
  drawPixelDisc(ctx, moonX - 1, moonY - 1, 18, moonCore);

  // 4. Slow drifting pixel clouds
  const cloudShift = Math.round((tick * 0.08 - (camera.x - 800) * 0.04) % (viewW + 120));
  ctx.fillStyle = pal.midArchitecture;
  for (let c = 0; c < 4; c++) {
    const cx = ((c * 175 + cloudShift) % (viewW + 120)) - 60;
    const cy = 42 + (c % 2) * 34;
    ctx.fillRect(cx, cy, 48, 6);
    ctx.fillRect(cx + 8, cy - 4, 30, 4);
    ctx.fillRect(cx + 14, cy - 7, 14, 3);
  }

  // 5. Far parallax silhouettes + tiny lit windows
  const farShiftX = Math.round(-(camera.x - 800) * 0.08);
  ctx.fillStyle = pal.farSilhouette;
  if (arena.id === 'bastilha_flutuante') {
    const towers = [40, 130, 240, 370, 490, 585];
    towers.forEach((bx, idx) => {
      const tx = bx + farShiftX;
      const th = 95 + (idx % 3) * 28;
      const ty = Math.round(150 + Math.sin(tick * 0.02 + idx) * 2);
      ctx.fillStyle = pal.farSilhouette;
      ctx.fillRect(tx, ty, 38, th);
      ctx.fillRect(tx + 9, ty - 16, 20, 16);
      ctx.fillRect(tx + 17, ty - 26, 4, 10);
      // Warm lit gothic castle windows
      ctx.fillStyle = '#e8c776';
      ctx.fillRect(tx + 12, ty + 14, 3, 5);
      ctx.fillRect(tx + 23, ty + 14, 3, 5);
      ctx.fillRect(tx + 17, ty + 32, 4, 6);
    });
  } else if (arena.id === 'santuario_das_ruinas') {
    const columns = [25, 110, 210, 325, 435, 540, 620];
    columns.forEach((bx, idx) => {
      const px = bx + farShiftX;
      const topY = 100 + (idx % 3) * 24;
      ctx.fillStyle = pal.farSilhouette;
      ctx.fillRect(px, topY, 26, viewH - topY);
      ctx.fillRect(px - 4, topY, 34, 8);
      if (idx % 2 === 0) {
        ctx.fillRect(px + 26, topY + 14, 60, 10);
      }
      ctx.fillStyle = pal.runeAccent;
      ctx.fillRect(px + 11, topY + 24, 4, 12);
    });
  } else if (arena.id === 'forja_vulcanica') {
    const peaks = [
      { x: -20, w: 165, y: 155 },
      { x: 120, w: 145, y: 125 },
      { x: 245, w: 170, y: 145 },
      { x: 400, w: 155, y: 112 },
      { x: 530, w: 160, y: 140 },
    ];
    for (const pk of peaks) {
      const px = pk.x + farShiftX;
      ctx.fillStyle = pal.farSilhouette;
      ctx.fillRect(px, pk.y, pk.w, viewH - pk.y);
      ctx.fillRect(px + 24, pk.y - 16, pk.w - 48, 16);
      // Glowing magma vent at caldera tip
      ctx.fillStyle = '#ff6a1a';
      ctx.fillRect(px + Math.floor(pk.w * 0.5) - 6, pk.y - 16, 12, 3);
    }
  } else {
    const pillars = [20, 105, 210, 325, 455, 555, 620];
    pillars.forEach((bx, idx) => {
      const px = bx + farShiftX;
      const pw = 32 + (idx % 2) * 14;
      const topY = 115 + (idx % 3) * 20;
      ctx.fillStyle = pal.farSilhouette;
      ctx.fillRect(px, topY, pw, viewH - topY);
      ctx.fillRect(px + 6, topY - 12, pw - 12, 12);
      ctx.fillStyle = pal.runeAccent;
      ctx.fillRect(px + Math.floor(pw * 0.5) - 2, topY + 20, 4, 8);
    });
  }

  // 6. Mid parallax battlements / ruined arches / hanging forge chains
  const midShiftX = Math.round(-(camera.x - 800) * 0.16);
  ctx.fillStyle = pal.midArchitecture;
  for (let i = -1; i < 8; i++) {
    const ax = i * 105 + midShiftX;
    if (arena.id === 'santuario_das_ruinas') {
      ctx.fillRect(ax, viewH - 125, 18, 125);
      ctx.fillRect(ax - 4, viewH - 125, 26, 7);
      ctx.fillRect(ax + 18, viewH - 104, 87, 10);
    } else if (arena.id === 'forja_vulcanica') {
      ctx.fillRect(ax + 40, 0, 4, 130);
      ctx.fillRect(ax, viewH - 96, 26, 96);
      ctx.fillRect(ax + 26, viewH - 80, 79, 12);
    } else {
      ctx.fillRect(ax, viewH - 110, 22, 110);
      ctx.fillRect(ax + 22, viewH - 94, 83, 15);
    }
  }

  // 7. Animated pixel lava surface for Forja Vulcânica
  if (arena.id === 'forja_vulcanica') {
    ctx.fillStyle = '#a82010';
    ctx.fillRect(0, viewH - 22, viewW, 22);
    ctx.fillStyle = '#ff6a1a';
    ctx.fillRect(0, viewH - 18, viewW, 8);
    ctx.fillStyle = '#ffd166';
    const shift = (tick >> 2) % 32;
    for (let lx = -32; lx < viewW + 32; lx += 32) {
      ctx.fillRect(lx + shift, viewH - 16, 14, 3);
    }
  }
}

export function renderWorldBackdropProps(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  tick: number
): void {
  const pal = arena.palette;
  if (arena.id === 'bastilha_flutuante') {
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(428, 688, 744, 58);
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(432, 688, 736, 54);
    ctx.fillRect(520, 742, 560, 52);
    ctx.fillRect(650, 794, 300, 48);
    ctx.fillRect(745, 842, 110, 40);

    // Ruined keep towers + animated torches
    ctx.fillStyle = pal.midArchitecture;
    ctx.fillRect(404, 548, 56, 72);
    ctx.fillRect(1140, 548, 56, 72);
    for (let c = 0; c < 3; c++) {
      ctx.fillRect(404 + c * 20, 536, 14, 12);
      ctx.fillRect(1140 + c * 20, 536, 14, 12);
    }
    drawPixelTorch(ctx, 432, 536, tick);
    drawPixelTorch(ctx, 1168, 536, tick + 7);

    // Pulsing arcane rune core beneath island
    const bright = (tick >> 3) % 2 === 0;
    ctx.fillStyle = bright ? '#8ef5ff' : pal.runeAccent;
    ctx.fillRect(784, 712, 32, 32);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(794, 722, 12, 12);
  } else if (arena.id === 'santuario_das_ruinas') {
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(510, 691, 580, 54);
    ctx.fillRect(590, 745, 420, 48);
    ctx.fillRect(680, 793, 240, 44);

    ctx.fillStyle = pal.midArchitecture;
    for (const cx of [500, 782, 1064]) {
      ctx.fillRect(cx, 485, 36, 140);
      ctx.fillRect(cx - 8, 475, 52, 14);
    }
    const bright = (tick >> 4) % 2 === 0;
    ctx.fillStyle = bright ? '#9bf5c8' : pal.runeAccent;
    ctx.fillRect(792, 525, 16, 46);
    ctx.fillRect(784, 540, 32, 14);
  } else if (arena.id === 'forja_vulcanica') {
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(390, 710, 150, 260);
    ctx.fillRect(725, 710, 150, 260);
    ctx.fillRect(1060, 710, 150, 260);

    const hot = (tick >> 3) % 2 === 0;
    ctx.fillStyle = '#ff6a1a';
    ctx.fillRect(540, 710, 185, 22);
    ctx.fillRect(875, 710, 185, 22);
    ctx.fillStyle = hot ? '#ffe680' : '#ffae42';
    ctx.fillRect(575, 716, 115, 8);
    ctx.fillRect(910, 716, 115, 8);

    drawPixelTorch(ctx, 366, 616, tick);
    drawPixelTorch(ctx, 1234, 616, tick + 5);
  } else {
    ctx.fillStyle = pal.stoneShadow;
    for (const ax of [360, 580, 800, 1020, 1200]) {
      ctx.fillRect(ax, 706, 58, 280);
    }
    ctx.fillStyle = pal.midArchitecture;
    ctx.fillRect(340, 706, 920, 26);

    drawPixelTorch(ctx, 374, 608, tick);
    drawPixelTorch(ctx, 1226, 608, tick + 9);
  }
}

export function renderPlatform(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  plat: PlatformDefinition,
  atlas: PixelArtAtlas
): void {
  const tileset = atlas.getTileset(arena);
  const px = Math.round(plat.x);
  const py = Math.round(plat.y);
  const pw = Math.round(plat.width);
  const ph = Math.round(plat.height);

  if (!tileset) {
    ctx.fillStyle = arena.palette.stonePrimary;
    ctx.fillRect(px, py, pw, ph);
    return;
  }

  const tileWorldSize = 32; // 16px tile rendered at 2x world units -> 1:1 on 640x360 pixel buffer!

  if (plat.kind === 'solid') {
    for (let x = 0; x < pw; x += tileWorldSize) {
      const drawW = Math.min(tileWorldSize, pw - x);
      const srcW = Math.max(1, Math.round((drawW / tileWorldSize) * 16));
      // Top cap row
      const topH = Math.min(tileWorldSize, ph);
      const srcTopH = Math.max(1, Math.round((topH / tileWorldSize) * 16));
      ctx.drawImage(tileset.solidTop, 0, 0, srcW, srcTopH, px + x, py, drawW, topH);

      // Lower masonry body rows
      for (let y = tileWorldSize; y < ph; y += tileWorldSize) {
        const drawH = Math.min(tileWorldSize, ph - y);
        const srcH = Math.max(1, Math.round((drawH / tileWorldSize) * 16));
        ctx.drawImage(tileset.solidBody, 0, 0, srcW, srcH, px + x, py + y, drawW, drawH);
      }
    }
    // Crisp 2-world-unit (1 buffer px) dark pixel outline around solid block
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(px, py + ph - 2, pw, 2);
    ctx.fillRect(px, py, 2, ph);
    ctx.fillRect(px + pw - 2, py, 2, ph);
  } else {
    // Semisolid tiled beam / floating runic slab
    for (let x = 0; x < pw; x += tileWorldSize) {
      const drawW = Math.min(tileWorldSize, pw - x);
      const srcW = Math.max(1, Math.round((drawW / tileWorldSize) * 16));
      ctx.drawImage(tileset.semisolid, 0, 0, srcW, 12, px + x, py, drawW, ph);
    }
    ctx.fillStyle = '#120e1a';
    ctx.fillRect(px, py, 2, ph);
    ctx.fillRect(px + pw - 2, py, 2, ph);
  }
}

export function renderRespawnPlatform(
  ctx: CanvasRenderingContext2D,
  plat: PlatformDefinition,
  tick: number,
  accentColor: string
): void {
  const bright = (tick >> 2) % 2 === 0;
  const px = Math.round(plat.x);
  const py = Math.round(plat.y);
  ctx.fillStyle = '#120e1a';
  ctx.fillRect(px - 2, py - 2, plat.width + 4, 14);
  ctx.fillStyle = bright ? '#ffffff' : accentColor;
  ctx.fillRect(px, py, plat.width, 6);
  ctx.fillStyle = accentColor;
  ctx.fillRect(px + 12, py + 6, plat.width - 24, 4);
}

function drawPixelDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string
): void {
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy += 2) {
    const span = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    ctx.fillRect(cx - span, cy + dy, span * 2, 2);
  }
}

function drawPixelTorch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tick: number
): void {
  const frame = (tick >> 2) % 3;
  // Iron brazier stand
  ctx.fillStyle = '#120e1a';
  ctx.fillRect(x - 10, y - 4, 20, 28);
  ctx.fillStyle = '#474054';
  ctx.fillRect(x - 8, y - 2, 16, 24);
  // 3-frame animated pixel fire
  ctx.fillStyle = '#de4538';
  ctx.fillRect(x - 8, y - 16 - frame * 2, 16, 14 + frame * 2);
  ctx.fillStyle = '#ff9b42';
  ctx.fillRect(x - 6, y - 14 - ((frame + 1) % 2) * 2, 12, 10);
  ctx.fillStyle = '#ffe680';
  ctx.fillRect(x - 3, y - 10, 6, 6);
}

function blendHex(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}
