import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  type ArenaDefinition,
  type PlatformDefinition,
} from '../types';
import type { Camera } from './Camera';

/**
 * Procedural Dark Fantasy pixel-art renderer for all 4 arenas:
 * - Bastilha Flutuante (Battlefield)
 * - Ponte do Abismo (Flat Final Destination)
 * - Santuário das Ruínas (Mossy ancient temple + high side platforms)
 * - Forja Vulcânica (Volcanic anvil forge + molten lava & embers)
 */
export function renderParallaxSkyAndSilhouettes(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  camera: Camera,
  tick: number
): void {
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;
  const pal = arena.palette;

  // Banded pixel-art sky gradient (8 discrete bands)
  const bands = 8;
  for (let i = 0; i < bands; i++) {
    const ratio = i / (bands - 1);
    ctx.fillStyle = blendHex(pal.skyTop, pal.skyBottom, ratio);
    const y0 = Math.floor((i * h) / bands);
    const y1 = Math.ceil(((i + 1) * h) / bands);
    ctx.fillRect(0, y0, w, y1 - y0);
  }

  // Horizon atmospheric glow
  ctx.fillStyle = pal.horizonGlow;
  ctx.globalAlpha = arena.id === 'forja_vulcanica' ? 0.36 : 0.28;
  ctx.fillRect(0, Math.floor(h * 0.62), w, Math.floor(h * 0.38));
  ctx.globalAlpha = 1;

  // Celestial body / volcanic sun / jade moon
  const moonX = Math.round(w * 0.72 - (camera.x - 800) * 0.06);
  const moonY = Math.round(135 - (camera.y - 500) * 0.04);
  const moonColor =
    arena.id === 'bastilha_flutuante'
      ? '#e8c776'
      : arena.id === 'santuario_das_ruinas'
        ? '#8cf5c4'
        : arena.id === 'forja_vulcanica'
          ? '#ff7b29'
          : '#de4538';
  ctx.fillStyle = moonColor;
  ctx.globalAlpha = 0.22;
  ctx.fillRect(moonX - 58, moonY - 58, 116, 116);
  ctx.globalAlpha = 0.85;
  ctx.fillRect(moonX - 42, moonY - 42, 84, 84);
  ctx.globalAlpha = 1;

  // Far parallax silhouettes per arena
  const farShiftX = Math.round(-(camera.x - 800) * 0.14);
  ctx.fillStyle = pal.farSilhouette;
  if (arena.id === 'bastilha_flutuante') {
    const towers = [80, 250, 470, 740, 980, 1180];
    towers.forEach((bx, idx) => {
      const tx = bx + farShiftX;
      const th = 150 + (idx % 3) * 55;
      const ty = Math.round(290 + Math.sin(tick * 0.02 + idx) * 5);
      ctx.fillRect(tx, ty, 78, th);
      ctx.fillRect(tx + 18, ty - 34, 42, 34);
      ctx.fillRect(tx + 34, ty - 56, 10, 22);
    });
  } else if (arena.id === 'santuario_das_ruinas') {
    // Ancient mossy temple pillars & broken aqueducts
    const columns = [50, 220, 410, 640, 860, 1080, 1250];
    columns.forEach((bx, idx) => {
      const px = bx + farShiftX;
      const topY = 185 + (idx % 3) * 48;
      ctx.fillRect(px, topY, 54, h - topY);
      ctx.fillRect(px - 10, topY, 74, 18);
      if (idx % 2 === 0) {
        ctx.fillRect(px + 54, topY + 26, 120, 20);
      }
    });
  } else if (arena.id === 'forja_vulcanica') {
    // Volcanic caldera ridges & rising smoke plumes
    const peaks = [
      { x: -40, w: 320, y: 310 },
      { x: 240, w: 280, y: 245 },
      { x: 490, w: 340, y: 290 },
      { x: 800, w: 310, y: 220 },
      { x: 1060, w: 320, y: 275 },
    ];
    for (const pk of peaks) {
      const px = pk.x + farShiftX;
      ctx.fillRect(px, pk.y, pk.w, h - pk.y);
      ctx.fillRect(px + 48, pk.y - 36, pk.w - 96, 36);
    }
    // Slow-drifting volcanic smoke columns
    ctx.fillStyle = '#3b1d1b';
    ctx.globalAlpha = 0.35;
    for (let s = 0; s < 5; s++) {
      const sx = 140 + s * 255 + farShiftX + Math.round(Math.sin(tick * 0.015 + s) * 14);
      const sy = 140 + ((s * 53) % 90);
      ctx.fillRect(sx, sy, 48, h - sy);
    }
    ctx.globalAlpha = 1;
  } else {
    const pillars = [40, 210, 420, 650, 910, 1110, 1240];
    pillars.forEach((bx, idx) => {
      const px = bx + farShiftX;
      const pw = 66 + (idx % 2) * 28;
      const topY = 230 + (idx % 3) * 40;
      ctx.fillRect(px, topY, pw, h - topY);
      ctx.fillRect(px + 12, topY - 26, pw - 24, 26);
    });
  }

  // Mid parallax architecture
  const midShiftX = Math.round(-(camera.x - 800) * 0.28);
  ctx.fillStyle = pal.midArchitecture;
  for (let i = -1; i < 8; i++) {
    const ax = i * 210 + midShiftX;
    if (arena.id === 'santuario_das_ruinas') {
      ctx.fillRect(ax, h - 250, 38, 250);
      ctx.fillRect(ax - 8, h - 250, 54, 14);
      ctx.fillRect(ax + 38, h - 210, 172, 22);
    } else if (arena.id === 'forja_vulcanica') {
      // Hanging forge chains & iron girders
      ctx.fillRect(ax + 80, 0, 10, 260);
      ctx.fillRect(ax, h - 190, 54, 190);
      ctx.fillRect(ax + 54, h - 160, 156, 26);
    } else {
      ctx.fillRect(ax, h - 220, 44, 220);
      ctx.fillRect(ax + 44, h - 190, 166, 32);
    }
  }

  // Volcanic lava river glow at bottom of viewport
  if (arena.id === 'forja_vulcanica') {
    const pulse = 0.5 + Math.sin(tick * 0.08) * 0.18;
    ctx.fillStyle = '#c92a14';
    ctx.globalAlpha = 0.65;
    ctx.fillRect(0, h - 42, w, 42);
    ctx.fillStyle = '#ff942e';
    ctx.globalAlpha = pulse;
    for (let lx = 0; lx < w; lx += 84) {
      const waveY = h - 32 + Math.round(Math.sin(tick * 0.09 + lx * 0.03) * 4);
      ctx.fillRect(lx, waveY, 56, 8);
    }
    ctx.globalAlpha = 1;
  }
}

export function renderWorldBackdropProps(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  tick: number
): void {
  const pal = arena.palette;
  if (arena.id === 'bastilha_flutuante') {
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(430, 688, 740, 56);
    ctx.fillRect(520, 744, 560, 52);
    ctx.fillRect(650, 796, 300, 48);
    ctx.fillRect(745, 844, 110, 40);

    ctx.fillStyle = pal.midArchitecture;
    ctx.fillRect(405, 548, 56, 72);
    ctx.fillRect(1139, 548, 56, 72);
    for (let c = 0; c < 3; c++) {
      ctx.fillRect(405 + c * 20, 536, 14, 12);
      ctx.fillRect(1139 + c * 20, 536, 14, 12);
    }

    const pulse = 0.65 + Math.sin(tick * 0.08) * 0.25;
    ctx.globalAlpha = pulse;
    ctx.fillStyle = pal.runeAccent;
    ctx.fillRect(784, 712, 32, 32);
    ctx.globalAlpha = 1;
  } else if (arena.id === 'santuario_das_ruinas') {
    // Foundation temple stairs & overgrown mossy monoliths
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(510, 691, 580, 54);
    ctx.fillRect(590, 745, 420, 48);
    ctx.fillRect(680, 793, 240, 44);

    // Background ruined sanctuary columns flanking main altar
    ctx.fillStyle = pal.midArchitecture;
    for (const cx of [500, 780, 1060]) {
      ctx.fillRect(cx, 485, 36, 140);
      ctx.fillRect(cx - 8, 475, 52, 14);
    }
    // Glowing emerald shrine sigil in center
    const pulse = 0.55 + Math.sin(tick * 0.07) * 0.3;
    ctx.fillStyle = pal.runeAccent;
    ctx.globalAlpha = pulse;
    ctx.fillRect(790, 525, 16, 46);
    ctx.fillRect(782, 540, 32, 14);
    ctx.globalAlpha = 1;
  } else if (arena.id === 'forja_vulcanica') {
    // Massive volcanic anvil supports descending into magma
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(390, 710, 150, 260);
    ctx.fillRect(725, 710, 150, 260);
    ctx.fillRect(1060, 710, 150, 260);

    // Glowing magma conduits pulsing under the forge
    const glow = 0.65 + Math.sin(tick * 0.1) * 0.25;
    ctx.fillStyle = '#ff6a1a';
    ctx.globalAlpha = glow;
    ctx.fillRect(540, 710, 185, 22);
    ctx.fillRect(875, 710, 185, 22);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(575, 716, 115, 8);
    ctx.fillRect(910, 716, 115, 8);
    ctx.globalAlpha = 1;

    // Iron braziers on the forge rim
    const flicker = (tick >> 2) % 2 === 0 ? '#ffd166' : '#ff5a1f';
    for (const bx of [356, 1226]) {
      ctx.fillStyle = pal.stonePrimary;
      ctx.fillRect(bx, 602, 20, 38);
      ctx.fillStyle = flicker;
      ctx.fillRect(bx + 2, 584, 16, 18);
    }
  } else {
    ctx.fillStyle = pal.stoneShadow;
    const archXs = [360, 580, 800, 1020, 1200];
    for (const ax of archXs) {
      ctx.fillRect(ax, 706, 58, 280);
    }
    ctx.fillStyle = pal.midArchitecture;
    ctx.fillRect(340, 706, 920, 26);

    const flicker = (tick >> 2) % 2 === 0 ? '#ff9b42' : '#de4538';
    for (const bx of [366, 1218]) {
      ctx.fillStyle = pal.stonePrimary;
      ctx.fillRect(bx, 594, 18, 36);
      ctx.fillStyle = flicker;
      ctx.fillRect(bx + 2, 578, 14, 16);
    }
  }
}

export function renderPlatform(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  plat: PlatformDefinition
): void {
  const pal = arena.palette;

  if (plat.kind === 'solid') {
    ctx.fillStyle = pal.stonePrimary;
    ctx.fillRect(plat.x, plat.y, plat.width, plat.height);

    ctx.fillStyle = pal.stoneHighlight;
    ctx.fillRect(plat.x, plat.y, plat.width, 8);

    // Moss trim for Santuário or molten rim for Forja
    if (arena.id === 'santuario_das_ruinas') {
      ctx.fillStyle = '#3f8c68';
      for (let mx = plat.x + 12; mx < plat.x + plat.width - 28; mx += 54) {
        ctx.fillRect(mx, plat.y + 4, 24, 6);
      }
    }

    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(plat.x, plat.y + plat.height - 12, plat.width, 12);

    for (let bx = plat.x + 48; bx < plat.x + plat.width - 16; bx += 64) {
      ctx.fillRect(bx, plat.y + 8, 3, plat.height - 20);
    }

    ctx.fillStyle = pal.runeAccent;
    ctx.globalAlpha = 0.75;
    for (let rx = plat.x + 80; rx < plat.x + plat.width - 60; rx += 160) {
      ctx.fillRect(rx, plat.y + 22, 24, 4);
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(plat.x + 6, plat.y + 6, plat.width - 12, plat.height);

    ctx.fillStyle = pal.stonePrimary;
    ctx.fillRect(plat.x, plat.y, plat.width, plat.height - 4);

    ctx.fillStyle = pal.stoneHighlight;
    ctx.fillRect(plat.x, plat.y, plat.width, 5);

    ctx.fillStyle = pal.runeAccent;
    ctx.fillRect(plat.x + 14, plat.y + 7, plat.width - 28, 3);
  }
}

export function renderRespawnPlatform(
  ctx: CanvasRenderingContext2D,
  plat: PlatformDefinition,
  tick: number,
  accentColor: string
): void {
  const alpha = 0.65 + Math.sin(tick * 0.16) * 0.22;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = accentColor;
  ctx.fillRect(plat.x, plat.y, plat.width, 6);
  ctx.fillStyle = '#f0e6d2';
  ctx.fillRect(plat.x + 14, plat.y + 6, plat.width - 28, 4);
  ctx.restore();
}

function blendHex(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}
