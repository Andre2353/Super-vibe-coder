import { resolveArenaLedges } from '../../data/arenas/ArenaSchema';
import { ARENA_POWERUP_META } from '../arena/DynamicArenaSystem';
import type { World } from '../core/World';
import type { ArenaDefinition, PlatformDefinition } from '../types';
import { ArenaLayerCache, blendHex } from './ArenaLayerCache';
import type { Camera } from './Camera';
import type { PixelArtAtlas } from './PixelArtAtlas';

const OUTLINE = '#120e1a';

/**
 * Pixel-art arena renderer with cached offscreen static parallax layers,
 * animated environmental storytelling, unmistakable solid/semisolid differentiation,
 * wall-jump grip cleats, and beveled Ledge Snap / Ledge Trump markers.
 */
export function renderParallaxSkyAndSilhouettes(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  camera: Camera,
  atlas: PixelArtAtlas,
  tick: number,
  viewW: number,
  viewH: number,
  layerCache?: ArenaLayerCache
): void {
  const cached = layerCache?.getLayers(arena, atlas, viewW, viewH) ?? null;

  if (cached) {
    // 1. Static sky (cached)
    ctx.drawImage(cached.skyCanvas, 0, 0);

    // 2. Animated twinkling stars & clouds behind far silhouettes
    renderSkyAtmosphere(ctx, arena, camera, tick, viewW);

    // 3. Cached far silhouettes with smooth parallax offset
    const farOffset = Math.max(
      -cached.farPadX,
      Math.min(0, Math.round(-cached.farPadX * 0.5 - (camera.x - 800) * 0.06))
    );
    ctx.drawImage(cached.farCanvas, farOffset, 0);

    // 4. Cached mid architecture
    const midOffset = Math.max(
      -cached.midPadX,
      Math.min(0, Math.round(-cached.midPadX * 0.5 - (camera.x - 800) * 0.14))
    );
    ctx.drawImage(cached.midCanvas, midOffset, 0);
  } else {
    // Safe fallback when offscreen canvas is unavailable
    ctx.fillStyle = blendHex(arena.palette.skyTop, '#1b1d2b', 0.22);
    ctx.fillRect(0, 0, viewW, viewH);
    renderSkyAtmosphere(ctx, arena, camera, tick, viewW);
  }

  // 5. Lightweight per-frame animated atmosphere per arena
  renderAnimatedArenaAtmosphere(ctx, arena, tick, viewW, viewH);
}

function renderSkyAtmosphere(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  camera: Camera,
  tick: number,
  viewW: number
): void {
  // Twinkling pixel stars
  if (arena.id !== 'santuario_das_ruinas') {
    ctx.fillStyle = '#e8dfc8';
    for (let i = 0; i < 18; i++) {
      const sx = (i * 97 + 29) % viewW;
      const sy = (i * 43 + 9) % 128;
      if (((tick >> 4) + i) % 5 !== 0) {
        ctx.fillRect(sx, sy, 1, 1);
      }
    }
  }

  // Slow drifting pixel clouds
  const cloudSpeed = arena.id === 'forja_vulcanica' ? 0.11 : 0.07;
  const cloudShift = Math.round((tick * cloudSpeed - (camera.x - 800) * 0.04) % (viewW + 140));
  const cloudColor =
    arena.id === 'bastilha_flutuante'
      ? '#494e6e'
      : arena.id === 'ponte_do_abismo'
        ? '#392e57'
        : arena.id === 'santuario_das_ruinas'
          ? '#739179'
          : '#3d2529';
  const cloudHighlight = blendHex(cloudColor, '#d8d4e8', 0.22);

  for (let c = 0; c < 4; c++) {
    const cx = (((c * 182 + cloudShift) % (viewW + 140)) + (viewW + 140)) % (viewW + 140) - 70;
    const cy = 38 + (c % 2) * 32;
    ctx.fillStyle = cloudColor;
    ctx.fillRect(cx, cy, 52, 6);
    ctx.fillRect(cx + 8, cy - 4, 34, 4);
    ctx.fillRect(cx + 16, cy - 7, 16, 3);
    ctx.fillStyle = cloudHighlight;
    ctx.fillRect(cx + 10, cy - 4, 24, 2);
  }
}

function renderAnimatedArenaAtmosphere(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  tick: number,
  viewW: number,
  viewH: number
): void {
  if (arena.id === 'ponte_do_abismo') {
    // Drifting blue-violet chasm mist bands + glowing distant abyss beacons
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.fillStyle = '#6f64b5';
    const shift = (tick >> 2) % 160;
    for (let x = -160; x < viewW + 160; x += 160) {
      ctx.fillRect(x + shift, viewH - 58, 120, 14);
      ctx.fillRect(x - shift + 40, viewH - 36, 130, 16);
    }
    ctx.globalAlpha = 0.65;
    for (let b = 0; b < 5; b++) {
      const bx = 64 + b * 124;
      const by = 220 + (b % 2) * 28;
      if (((tick >> 4) + b) % 3 !== 0) {
        ctx.fillStyle = '#6ee7ff';
        ctx.fillRect(bx, by, 3, 3);
      }
    }
    ctx.restore();
    return;
  }

  if (arena.id === 'santuario_das_ruinas') {
    // Oblique sunlit god rays + floating golden dust motes
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#ffec9e';
    for (let r = 0; r < 3; r++) {
      const rx = 120 + r * 175 + Math.round(Math.sin(tick * 0.015 + r) * 8);
      for (let y = 0; y < viewH; y += 24) {
        ctx.fillRect(rx - Math.floor(y * 0.32), y, 42, 24);
      }
    }
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#f8df8c';
    for (let m = 0; m < 14; m++) {
      const mx = (m * 73 + Math.round(Math.sin(tick * 0.03 + m) * 10)) % viewW;
      const my = ((viewH - ((tick * 0.3 + m * 31) % viewH)) | 0);
      ctx.fillRect(mx, my, 2, 2);
    }
    ctx.restore();
    return;
  }

  if (arena.id === 'catedral_do_eclipse') {
    // Eclipse corona shafts + floating amber ash
    ctx.save();
    ctx.globalAlpha = 0.09;
    ctx.fillStyle = '#ffd166';
    for (let i = 0; i < 3; i++) {
      const rx = 200 + i * 110 + Math.round(Math.sin(tick * 0.02 + i) * 6);
      for (let y = 0; y < viewH; y += 26) {
        ctx.fillRect(rx + Math.floor((y - 120) * (i - 1) * 0.14), y, 24, 26);
      }
    }
    ctx.restore();
    return;
  }

  if (arena.id === 'relicario_das_mares') {
    // Rising bioluminescent sea bubbles & underwater caustics
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#6fffe9';
    const shift = (tick >> 1) % 90;
    for (let x = -90; x < viewW + 90; x += 90) {
      ctx.fillRect(x + shift, 0, 18, viewH);
    }
    ctx.globalAlpha = 0.65;
    for (let b = 0; b < 14; b++) {
      const bx = (b * 61 + Math.round(Math.sin(tick * 0.04 + b) * 6)) % viewW;
      const by = (viewH - ((tick * 0.55 + b * 27) % viewH)) | 0;
      ctx.fillRect(bx, by, 3, 3);
      ctx.fillStyle = '#e0fffb';
      ctx.fillRect(bx, by, 1, 1);
      ctx.fillStyle = '#6fffe9';
    }
    ctx.restore();
    return;
  }

  if (arena.id === 'forja_vulcanica') {
    // Bubbling pixel magma at base + rising smoke puffs + embers
    ctx.fillStyle = '#8c1a10';
    ctx.fillRect(0, viewH - 24, viewW, 24);
    ctx.fillStyle = '#e85a19';
    ctx.fillRect(0, viewH - 19, viewW, 9);
    ctx.fillStyle = '#ffcb57';
    const lavaShift = (tick >> 2) % 36;
    for (let lx = -36; lx < viewW + 36; lx += 36) {
      ctx.fillRect(lx + lavaShift, viewH - 17, 16, 3);
      if (((tick >> 3) + lx) % 4 === 0) {
        ctx.fillRect(lx + lavaShift + 6, viewH - 21, 4, 2);
      }
    }
    // Rising smoke & glowing embers
    ctx.save();
    for (let e = 0; e < 12; e++) {
      const ex = (e * 59 + Math.round(Math.sin(tick * 0.04 + e) * 6)) % viewW;
      const ey = (viewH - 24 - ((tick * 0.7 + e * 29) % 210)) | 0;
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = e % 2 === 0 ? '#ff9d3b' : '#ffe07a';
      ctx.fillRect(ex, ey, 2, 2);
    }
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#2d1c1e';
    for (let s = 0; s < 5; s++) {
      const sx = (s * 138 + ((tick >> 3) % 60)) % viewW;
      const sy = (viewH - 42 - ((tick * 0.28 + s * 44) % 160)) | 0;
      ctx.fillRect(sx, sy, 26, 12);
    }
    ctx.restore();
  }
}

export function renderWorldBackdropProps(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  tick: number
): void {
  const pal = arena.palette;

  if (arena.id === 'bastilha_flutuante') {
    // Beveled floating island keel with moss & gold trim
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(426, 686, 748, 60);
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(430, 688, 740, 54);
    ctx.fillRect(520, 742, 560, 52);
    ctx.fillRect(650, 794, 300, 48);
    ctx.fillRect(745, 842, 110, 40);
    // Gold trim & moss patches beneath main floor
    ctx.fillStyle = '#c8a653';
    ctx.fillRect(432, 688, 736, 4);
    ctx.fillStyle = '#4c7a52';
    ctx.fillRect(470, 692, 34, 8);
    ctx.fillRect(1086, 692, 34, 8);

    // Keep towers + swaying royal banners + animated braziers
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(402, 546, 60, 76);
    ctx.fillRect(1138, 546, 60, 76);
    ctx.fillStyle = pal.midArchitecture;
    ctx.fillRect(404, 548, 56, 72);
    ctx.fillRect(1140, 548, 56, 72);
    for (let c = 0; c < 3; c++) {
      ctx.fillRect(404 + c * 20, 536, 14, 12);
      ctx.fillRect(1140 + c * 20, 536, 14, 12);
    }
    drawSwayingBanner(ctx, 432, 564, tick, '#a6334a', '#e6c56c');
    drawSwayingBanner(ctx, 1168, 564, tick + 11, '#a6334a', '#e6c56c');
    drawPixelTorch(ctx, 432, 536, tick);
    drawPixelTorch(ctx, 1168, 536, tick + 7);

    // Pulsing arcane core beneath island
    const bright = (tick >> 3) % 2 === 0;
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(780, 708, 40, 40);
    ctx.fillStyle = bright ? '#8ef5ff' : pal.runeAccent;
    ctx.fillRect(784, 712, 32, 32);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(794, 722, 12, 12);
    return;
  }

  if (arena.id === 'santuario_das_ruinas') {
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(508, 689, 584, 58);
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(510, 691, 580, 54);
    ctx.fillRect(590, 745, 420, 48);
    ctx.fillRect(680, 793, 240, 44);
    // Hanging vines swaying beneath island edges
    for (const vx of [536, 618, 964, 1048]) {
      const sway = Math.round(Math.sin(tick * 0.05 + vx * 0.02) * 3);
      ctx.fillStyle = '#3f6e45';
      ctx.fillRect(vx, 691, 6, 36);
      ctx.fillRect(vx + sway, 727, 4, 24);
      ctx.fillStyle = '#6ba368';
      ctx.fillRect(vx + 2, 695, 2, 22);
    }
    ctx.fillStyle = pal.midArchitecture;
    for (const cx of [500, 782, 1064]) {
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(cx - 2, 483, 40, 144);
      ctx.fillStyle = pal.midArchitecture;
      ctx.fillRect(cx, 485, 36, 140);
      ctx.fillRect(cx - 8, 475, 52, 14);
    }
    const bright = (tick >> 4) % 2 === 0;
    ctx.fillStyle = bright ? '#9bf5c8' : pal.runeAccent;
    ctx.fillRect(792, 525, 16, 46);
    ctx.fillRect(784, 540, 32, 14);
    return;
  }

  if (arena.id === 'forja_vulcanica') {
    for (const px of [390, 725, 1060]) {
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(px - 2, 708, 154, 264);
      ctx.fillStyle = pal.stoneShadow;
      ctx.fillRect(px, 710, 150, 260);
      ctx.fillStyle = '#5c403a';
      ctx.fillRect(px + 8, 716, 10, 10);
      ctx.fillRect(px + 132, 716, 10, 10);
    }
    const hot = (tick >> 3) % 2 === 0;
    ctx.fillStyle = '#ff6a1a';
    ctx.fillRect(540, 710, 185, 22);
    ctx.fillRect(875, 710, 185, 22);
    ctx.fillStyle = hot ? '#ffe680' : '#ffae42';
    ctx.fillRect(575, 716, 115, 8);
    ctx.fillRect(910, 716, 115, 8);

    drawPixelTorch(ctx, 366, 616, tick);
    drawPixelTorch(ctx, 1234, 616, tick + 5);
    return;
  }

  if (arena.id === 'catedral_do_eclipse') {
    for (const px of [410, 770, 1130]) {
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(px - 2, 704, 64, 260);
      ctx.fillStyle = pal.stoneShadow;
      ctx.fillRect(px, 706, 60, 256);
    }
    drawSwayingBanner(ctx, 412, 558, tick, '#4b2a66', '#ffd166');
    drawSwayingBanner(ctx, 1188, 558, tick + 9, '#4b2a66', '#ffd166');
    return;
  }

  if (arena.id === 'relicario_das_mares') {
    for (const px of [390, 770, 1150]) {
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(px - 2, 712, 62, 252);
      ctx.fillStyle = pal.stoneShadow;
      ctx.fillRect(px, 714, 58, 248);
    }
    ctx.fillStyle = '#2ec4b6';
    ctx.fillRect(776, 686, 48, 12);
    ctx.fillStyle = '#ccfff9';
    ctx.fillRect(788, 690, 24, 4);
    return;
  }

  // ponte_do_abismo: colossal stone piers + suspended iron chains + abyss lanterns
  for (const ax of [360, 580, 800, 1020, 1200]) {
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(ax - 2, 704, 62, 284);
    ctx.fillStyle = pal.stoneShadow;
    ctx.fillRect(ax, 706, 58, 280);
  }
  ctx.fillStyle = pal.midArchitecture;
  ctx.fillRect(340, 706, 920, 26);
  // Suspended swaying iron chains under bridge
  for (const chx of [470, 710, 910, 1120]) {
    const sway = Math.round(Math.sin(tick * 0.03 + chx) * 2);
    ctx.fillStyle = '#2d3247';
    for (let cy = 732; cy < 850; cy += 12) {
      const ox = Math.round((sway * (cy - 732)) / 100);
      ctx.fillRect(chx + ox, cy, 4, 8);
      ctx.fillStyle = '#5c6687';
      ctx.fillRect(chx + ox + 1, cy + 1, 2, 3);
      ctx.fillStyle = '#2d3247';
    }
  }
  drawPixelTorch(ctx, 374, 608, tick);
  drawPixelTorch(ctx, 1226, 608, tick + 9);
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

  const tileWorldSize = 32;

  if (plat.kind === 'solid') {
    for (let x = 0; x < pw; x += tileWorldSize) {
      const drawW = Math.min(tileWorldSize, pw - x);
      const srcW = Math.max(1, Math.round((drawW / tileWorldSize) * 16));
      const topH = Math.min(tileWorldSize, ph);
      const srcTopH = Math.max(1, Math.round((topH / tileWorldSize) * 16));
      ctx.drawImage(tileset.solidTop, 0, 0, srcW, srcTopH, px + x, py, drawW, topH);

      for (let y = tileWorldSize; y < ph; y += tileWorldSize) {
        const drawH = Math.min(tileWorldSize, ph - y);
        const srcH = Math.max(1, Math.round((drawH / tileWorldSize) * 16));
        ctx.drawImage(tileset.solidBody, 0, 0, srcW, srcH, px + x, py + y, drawW, drawH);
      }
    }

    // Crisp beveled stage surface trim tailored to arena identity
    const trimColor =
      arena.id === 'bastilha_flutuante'
        ? '#e2c26d'
        : arena.id === 'santuario_das_ruinas'
          ? '#7cc97b'
          : arena.id === 'forja_vulcanica'
            ? '#f09443'
            : '#7f93d9';
    ctx.fillStyle = trimColor;
    ctx.fillRect(px + 2, py, pw - 4, 4);

    // Distinct wall-jump grip cleats along vertical solid faces
    if (plat.wallJumpable) {
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(px - 2, py + 12, 4, ph - 20);
      ctx.fillRect(px + pw - 2, py + 12, 4, ph - 20);
      ctx.fillStyle = trimColor;
      for (let wy = py + 18; wy < py + ph - 12; wy += 18) {
        ctx.fillRect(px - 1, wy, 4, 6);
        ctx.fillRect(px + pw - 3, wy, 4, 6);
      }
    }

    // Crisp #120e1a outer silhouette outline
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(px, py + ph - 2, pw, 2);
    ctx.fillRect(px, py, 2, ph);
    ctx.fillRect(px + pw - 2, py, 2, ph);
  } else {
    // Semi-solid floating platform: visibly thinner, light filigree & drop-through underside
    ctx.save();
    ctx.globalAlpha = 0.88;
    for (let x = 0; x < pw; x += tileWorldSize) {
      const drawW = Math.min(tileWorldSize, pw - x);
      const srcW = Math.max(1, Math.round((drawW / tileWorldSize) * 16));
      ctx.drawImage(tileset.semisolid, 0, 0, srcW, 12, px + x, py, drawW, ph);
    }
    ctx.globalAlpha = 1;
    // Translucent underside chevron cue hinting pass-through / drop-through
    const accent = arena.palette.runeAccent;
    ctx.fillStyle = accent;
    for (let cx = px + 18; cx < px + pw - 18; cx += 36) {
      ctx.fillRect(cx, py + ph, 10, 2);
      ctx.fillRect(cx + 3, py + ph + 2, 4, 2);
    }
    // Delicate metallic end brackets
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(px, py, 4, ph);
    ctx.fillRect(px + pw - 4, py, 4, ph);
    ctx.fillStyle = '#e8e2f0';
    ctx.fillRect(px + 2, py, pw - 4, 2);
    ctx.restore();
  }
}

/**
 * Draws crisp beveled grapple brackets and subtle pulsing rune glints at every
 * authoritative ledge anchor from `resolveArenaLedges(arena)` so Ledge Snap &
 * Ledge Trump points are always readable in 1v1 and 3v3 chaos.
 */
export function renderArenaLedgeMarkers(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  tick: number
): void {
  const ledges = resolveArenaLedges(arena);
  const pulse = (tick >> 4) % 2 === 0;
  const glint = pulse ? '#fff5c4' : arena.palette.runeAccent;

  for (const ledge of ledges) {
    const lx = Math.round(ledge.position.x);
    const ly = Math.round(ledge.position.y);
    const dir = ledge.side === 'left' ? -1 : 1;

    // Beveled metallic grapple hook cap
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(lx + (dir < 0 ? -10 : -4), ly - 2, 14, 14);
    ctx.fillStyle = '#c8a653';
    ctx.fillRect(lx + (dir < 0 ? -8 : -2), ly, 10, 6);
    ctx.fillStyle = glint;
    ctx.fillRect(lx + (dir < 0 ? -8 : 2), ly, 6, 4);
    // Downward corner notch indicating grab volume
    ctx.fillStyle = arena.palette.runeAccent;
    ctx.fillRect(lx + (dir < 0 ? -8 : 4), ly + 6, 4, 4);
  }
}

/**
 * Renders dynamic arena hazards, collapse telegraphs, rising magma tide,
 * swinging eclipse pendulum, tidal current lines, neutral Mini Cavaleirinhos da Morte,
 * and bobbing exclusive arena power-ups. No-ops cleanly when Dynamic Arenas are OFF.
 */
export function renderDynamicArenaLayer(
  ctx: CanvasRenderingContext2D,
  world: World,
  tick: number
): void {
  const da = world.dynamicArena;
  if (!da.enabled) {
    return;
  }

  // 1. Bastilha Flutuante collapse telegraph cracks & counterweight tilt gauge
  if (world.arena.id === 'bastilha_flutuante') {
    if (da.phase === 'telegraph') {
      const flash = (tick >> 2) % 2 === 0;
      for (const plat of world.arena.platforms) {
        if (plat.id === 'bastilha_left' || plat.id === 'bastilha_right') {
          ctx.fillStyle = flash ? '#ff5548' : '#ffd166';
          ctx.fillRect(plat.x, plat.y - 4, plat.width, 4);
          ctx.fillStyle = OUTLINE;
          ctx.fillRect(plat.x + 60, plat.y, 4, plat.height);
          ctx.fillRect(plat.x + plat.width - 70, plat.y, 4, plat.height);
        }
      }
    }
    if (Math.abs(da.counterweightAngleRad) > 0.01) {
      const indicatorX = Math.round(800 + Math.sin(da.counterweightAngleRad) * 180);
      ctx.fillStyle = '#e2c26d';
      ctx.fillRect(indicatorX - 18, 608, 36, 4);
      ctx.fillStyle = '#ff5548';
      ctx.fillRect(indicatorX - 4, 604, 8, 8);
    }
  }

  // 2. Santuário das Ruínas floor polarity indicator & solidified wall-jump edge cues
  if (world.arena.id === 'santuario_das_ruinas') {
    const polarityColor = da.glyphPolaritySign >= 0 ? '#63f5ff' : '#ff66d9';
    ctx.save();
    ctx.globalAlpha = da.phase === 'active' ? 0.55 : 0.25;
    ctx.fillStyle = polarityColor;
    const mainPlat = world.arena.platforms.find((p) => p.id === 'santuario_main');
    if (mainPlat) {
      for (let x = mainPlat.x + 24; x < mainPlat.x + mainPlat.width - 24; x += 48) {
        ctx.fillRect(x, mainPlat.y - 3, 24, 3);
      }
    }
    if (da.solidifiedPlatformIds.length > 0) {
      ctx.globalAlpha = 0.32 + ((tick >> 3) % 2) * 0.14;
      for (const plat of world.arena.platforms) {
        if (!da.solidifiedPlatformIds.includes(plat.id)) continue;
        ctx.fillStyle = polarityColor;
        ctx.fillRect(plat.x - 4, plat.y - 8, plat.width + 8, Math.max(plat.height, 28) + 10);
        // Side wall-jump grip markers
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(plat.x - 4, plat.y, 4, Math.max(plat.height, 28));
        ctx.fillRect(plat.x + plat.width, plat.y, 4, Math.max(plat.height, 28));
      }
    }
    ctx.restore();
  }

  // 3. Forja Vulcânica rising Maré de Magma + overheat telegraphs + lethal blast line
  if (world.arena.id === 'forja_vulcanica') {
    if (da.overheatTelegraphPlatformIds.length > 0 || da.overheatedPlatformIds.length > 0) {
      const flash = (tick >> 2) % 2 === 0;
      for (const plat of world.arena.platforms) {
        if (da.overheatTelegraphPlatformIds.includes(plat.id)) {
          ctx.fillStyle = flash ? '#ffd166' : '#ff7b36';
          ctx.fillRect(plat.x, plat.y - 4, plat.width, 4);
        } else if (da.overheatedPlatformIds.includes(plat.id)) {
          ctx.fillStyle = flash ? '#fff3b0' : '#ff3b30';
          ctx.fillRect(plat.x - 2, plat.y - 6, plat.width + 4, 8);
        }
      }
    }
    if (da.lavaLevelY < 835) {
      const ly = Math.round(da.lavaLevelY);
      ctx.fillStyle = '#8c1a10';
      ctx.fillRect(-100, ly, 1800, 1100 - ly);
      ctx.fillStyle = '#ff6a1a';
      ctx.fillRect(-100, ly, 1800, 18);
      ctx.fillStyle = '#ffe07a';
      const shift = (tick * 2) % 48;
      for (let x = -100; x < 1700; x += 48) {
        ctx.fillRect(x + shift, ly + 4, 22, 5);
      }
      const blastY = Math.round(da.dynamicBlastBottomY);
      ctx.fillStyle = '#ffffff';
      for (let x = 200; x < 1400; x += 64) {
        ctx.fillRect(x, blastY, 24, 3);
      }
    }
  }

  // 4. Catedral do Eclipse swinging pendulum bell + future arc telegraph trail
  if (world.arena.id === 'catedral_do_eclipse') {
    const bx = Math.round(da.pendulumX);
    const by = 540;
    ctx.save();
    if (da.phase === 'telegraph' || da.phase === 'active') {
      const dotColor = da.phase === 'telegraph' ? '#ffe066' : '#ff9f1c';
      ctx.fillStyle = dotColor;
      ctx.globalAlpha = da.phase === 'telegraph' ? 0.55 : 0.35;
      for (let step = 1; step <= 4; step++) {
        const futAngle = Math.sin((tick + step * 10) * 0.038) * 0.82;
        const fx = Math.round(800 + Math.sin(futAngle) * 340);
        ctx.fillRect(fx - 4, by - 4, 8, 8);
      }
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(bx - 3, 180, 6, by - 180);
    ctx.fillStyle = da.phase === 'active' ? '#ffd166' : '#6c5c85';
    ctx.fillRect(bx - 24, by - 26, 48, 52);
    ctx.fillStyle = da.phase === 'active' ? '#fff3b0' : '#9c8ab8';
    ctx.fillRect(bx - 16, by - 18, 32, 36);
    ctx.restore();
  }

  // 5. Relicário das Marés opposing dual-band current streaks differentiated by tidePulse
  if (world.arena.id === 'relicario_das_mares' && da.phase === 'active') {
    ctx.save();
    const isCalm = da.tidePulse === 'calm';
    ctx.globalAlpha = isCalm ? 0.12 : da.tidePulse === 'high' ? 0.36 : 0.22;
    const streakLen = da.tidePulse === 'high' ? 68 : da.tidePulse === 'low' ? 40 : 18;
    const speed = isCalm ? 0 : da.tidePulse === 'high' ? 6 : 3;
    for (const y of [360, 420, 520, 580]) {
      const bandSign = y < 480 ? 1 : -1;
      ctx.fillStyle = bandSign > 0 ? '#6fffe9' : '#ffbf69';
      const shift = (((tick * speed * da.currentDirectionX * bandSign) % 180) + 180) % 180;
      for (let x = 260; x < 1340; x += 180) {
        ctx.fillRect(x + shift - 90, y, streakLen, 4);
      }
    }
    ctx.restore();
  }

  // 6. Ponte do Abismo neutral Mini Cavaleirinhos da Morte (teamId: null)
  for (const m of da.minions) {
    if (!m.active) continue;
    const mx = Math.round(m.position.x);
    const my = Math.round(m.position.y);
    const parried = m.parriedTicks > 0;
    const telegraphing = !parried && m.velocity.x === 0 && m.lifeTicks > 280;
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(mx - 16, my - 46, 32, 46);
    ctx.fillStyle = parried ? '#28536b' : '#2d243b';
    ctx.fillRect(mx - 12, my - 42, 24, 38);
    ctx.fillStyle = parried ? '#63f5ff' : telegraphing ? '#ffe066' : '#b48cff';
    ctx.fillRect(mx - 6, my - 34, 12, 8);
    ctx.fillStyle = parried ? '#ffd166' : '#ff5548';
    ctx.fillRect(mx + m.facing * 2, my - 32, 4, 4);
    ctx.fillStyle = parried ? '#63f5ff' : telegraphing ? '#ff5548' : '#dce6f2';
    ctx.fillRect(mx + m.facing * 12, my - 26, 16 * m.facing, 6);
    if (telegraphing || parried) {
      ctx.fillStyle = parried ? '#63f5ff' : '#ffe066';
      ctx.fillRect(mx - 4, my - 56, 8, 8);
    }
  }

  // 7. Exclusive bobbing arena power-up
  if (da.powerUp) {
    const pu = da.powerUp;
    const meta = ARENA_POWERUP_META[world.arena.id];
    const bob = Math.round(Math.sin(tick * 0.14) * 5);
    const px = Math.round(pu.position.x);
    const py = Math.round(pu.position.y + bob);
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(px - 16, py - 16, 32, 32);
    ctx.fillStyle = meta.color;
    ctx.fillRect(px - 12, py - 12, 24, 24);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px - 5, py - 5, 10, 10);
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
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(px - 2, py - 2, plat.width + 4, 14);
  ctx.fillStyle = bright ? '#ffffff' : accentColor;
  ctx.fillRect(px, py, plat.width, 6);
  ctx.fillStyle = accentColor;
  ctx.fillRect(px + 12, py + 6, plat.width - 24, 4);
}

function drawSwayingBanner(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  tick: number,
  primary: string,
  gold: string
): void {
  const sway = Math.round(Math.sin(tick * 0.06) * 3);
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(cx - 10, topY, 20, 4);
  ctx.fillStyle = gold;
  ctx.fillRect(cx - 8, topY + 2, 16, 2);
  ctx.fillStyle = primary;
  ctx.fillRect(cx - 6, topY + 4, 12, 16);
  ctx.fillRect(cx - 5 + sway, topY + 20, 10, 12);
  ctx.fillRect(cx - 3 + sway, topY + 32, 6, 6);
  ctx.fillStyle = gold;
  ctx.fillRect(cx - 2, topY + 8, 4, 10);
}

function drawPixelTorch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tick: number
): void {
  const frame = (tick >> 2) % 3;
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(x - 10, y - 4, 20, 28);
  ctx.fillStyle = '#474054';
  ctx.fillRect(x - 8, y - 2, 16, 24);
  ctx.fillStyle = '#de4538';
  ctx.fillRect(x - 8, y - 16 - frame * 2, 16, 14 + frame * 2);
  ctx.fillStyle = '#ff9b42';
  ctx.fillRect(x - 6, y - 14 - ((frame + 1) % 2) * 2, 12, 10);
  ctx.fillStyle = '#ffe680';
  ctx.fillRect(x - 3, y - 10, 6, 6);
}
