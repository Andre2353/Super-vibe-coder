import type { ArenaDefinition, ArenaId } from '../types';
import type { PixelArtAtlas } from './PixelArtAtlas';

export interface ArenaStaticLayers {
  readonly skyCanvas: HTMLCanvasElement;
  readonly farCanvas: HTMLCanvasElement;
  readonly midCanvas: HTMLCanvasElement;
  readonly farPadX: number;
  readonly midPadX: number;
}

export type CanvasFactory = (width: number, height: number) => HTMLCanvasElement | null;

const LAYER_CONFIG = {
  FAR_PAD_X: 120,
  MID_PAD_X: 180,
  OUTLINE: '#120e1a',
} as const;

function defaultCanvasFactory(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Offscreen static parallax layer cache for all 4 arenas.
 * Pre-bakes Bayer-dithered sky bands, distant silhouettes, and mid-ground
 * architecture once per `arena.id`, leaving only lightweight animated accents
 * (clouds, mist, god rays, banners, magma, embers) for the 60 Hz frame loop.
 */
export class ArenaLayerCache {
  private readonly cache = new Map<ArenaId, ArenaStaticLayers>();
  private readonly createCanvas: CanvasFactory;

  public constructor(createCanvas: CanvasFactory = defaultCanvasFactory) {
    this.createCanvas = createCanvas;
  }

  public getLayers(
    arena: ArenaDefinition,
    atlas: PixelArtAtlas,
    viewW: number,
    viewH: number
  ): ArenaStaticLayers | null {
    const cached = this.cache.get(arena.id);
    if (cached && cached.skyCanvas.width === viewW && cached.skyCanvas.height === viewH) {
      return cached;
    }

    const skyCanvas = this.createCanvas(viewW, viewH);
    const farCanvas = this.createCanvas(viewW + LAYER_CONFIG.FAR_PAD_X, viewH);
    const midCanvas = this.createCanvas(viewW + LAYER_CONFIG.MID_PAD_X, viewH);
    if (!skyCanvas || !farCanvas || !midCanvas) {
      return null;
    }

    const skyCtx = skyCanvas.getContext('2d');
    const farCtx = farCanvas.getContext('2d');
    const midCtx = midCanvas.getContext('2d');
    if (!skyCtx || !farCtx || !midCtx) {
      return null;
    }

    skyCtx.imageSmoothingEnabled = false;
    farCtx.imageSmoothingEnabled = false;
    midCtx.imageSmoothingEnabled = false;

    bakeSkyLayer(skyCtx, arena, atlas, viewW, viewH);
    bakeFarLayer(farCtx, arena, farCanvas.width, viewH);
    bakeMidLayer(midCtx, arena, midCanvas.width, viewH);

    const layers: ArenaStaticLayers = {
      skyCanvas,
      farCanvas,
      midCanvas,
      farPadX: LAYER_CONFIG.FAR_PAD_X,
      midPadX: LAYER_CONFIG.MID_PAD_X,
    };
    this.cache.set(arena.id, layers);
    return layers;
  }

  public getCachedCount(): number {
    return this.cache.size;
  }

  public clear(): void {
    this.cache.clear();
  }
}

export function blendHex(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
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

function bakeSkyLayer(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  atlas: PixelArtAtlas,
  viewW: number,
  viewH: number
): void {
  const pal = arena.palette;
  // Slightly mute sky toward dark slate so 6 foreground fighters keep instant readability
  const mute = (hex: string, amount: number) => blendHex(hex, '#1b1d2b', amount);

  const c0 = mute(pal.skyTop, 0.22);
  const c1 = mute(blendHex(pal.skyTop, pal.skyBottom, 0.36), 0.18);
  const c2 = mute(blendHex(pal.skyTop, pal.skyBottom, 0.72), 0.16);
  const c3 = mute(pal.skyBottom, 0.14);
  const c4 = mute(blendHex(pal.skyBottom, pal.horizonGlow, 0.4), 0.12);

  const bands: Array<{ y: number; h: number; a: string; b?: string; t?: number }> = [
    { y: 0, h: 48, a: c0 },
    { y: 48, h: 16, a: c0, b: c1, t: 6 },
    { y: 64, h: 56, a: c1 },
    { y: 120, h: 16, a: c1, b: c2, t: 8 },
    { y: 136, h: 64, a: c2 },
    { y: 200, h: 16, a: c2, b: c3, t: 8 },
    { y: 216, h: 66, a: c3 },
    { y: 282, h: 18, a: c3, b: c4, t: 8 },
    { y: 300, h: Math.max(0, viewH - 300), a: c4 },
  ];

  for (const band of bands) {
    if (band.b && band.t !== undefined) {
      atlas.fillBayerDitherRect(ctx, 0, band.y, viewW, band.h, band.a, band.b, band.t);
    } else {
      ctx.fillStyle = band.a;
      ctx.fillRect(0, band.y, viewW, band.h);
    }
  }

  // Stepped cel-shaded moon / sun focal landmark
  const moonX = Math.round(viewW * 0.74);
  const moonY = 62;
  const moonOuter =
    arena.id === 'bastilha_flutuante'
      ? '#6d6080'
      : arena.id === 'santuario_das_ruinas'
        ? '#55876b'
        : arena.id === 'forja_vulcanica'
          ? '#752f24'
          : arena.id === 'catedral_do_eclipse'
            ? '#8f5f24'
            : arena.id === 'relicario_das_mares'
              ? '#1e6e73'
              : '#493c6e';
  const moonRim =
    arena.id === 'bastilha_flutuante'
      ? '#c9a65e'
      : arena.id === 'santuario_das_ruinas'
        ? '#8bd9b2'
        : arena.id === 'forja_vulcanica'
          ? '#cf5625'
          : arena.id === 'catedral_do_eclipse'
            ? '#f7d774'
            : arena.id === 'relicario_das_mares'
              ? '#4de8d9'
              : '#8f69c4';
  const moonCore =
    arena.id === 'bastilha_flutuante'
      ? '#e8d7a5'
      : arena.id === 'santuario_das_ruinas'
        ? '#d9f5d5'
        : arena.id === 'forja_vulcanica'
          ? '#f0a651'
          : arena.id === 'catedral_do_eclipse'
            ? '#120d1d'
            : arena.id === 'relicario_das_mares'
              ? '#ccfff9'
              : '#cdbbf0';

  drawPixelDisc(ctx, moonX, moonY, 30, moonOuter);
  drawPixelDisc(ctx, moonX, moonY, 22, moonRim);
  drawPixelDisc(ctx, moonX - 2, moonY - 2, 16, moonCore);
}

function bakeFarLayer(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  layerW: number,
  viewH: number
): void {
  const pal = arena.palette;
  const body = blendHex(pal.farSilhouette, '#181a28', 0.25);
  const trim = blendHex(pal.midArchitecture, pal.skyBottom, 0.25);

  if (arena.id === 'bastilha_flutuante') {
    const spires = [
      { x: 55, y: 128, w: 46, h: 126 },
      { x: 165, y: 162, w: 38, h: 102 },
      { x: 278, y: 112, w: 56, h: 148 },
      { x: 412, y: 148, w: 42, h: 116 },
      { x: 540, y: 122, w: 50, h: 134 },
      { x: 655, y: 166, w: 38, h: 98 },
    ];
    for (const s of spires) {
      ctx.fillStyle = LAYER_CONFIG.OUTLINE;
      ctx.fillRect(s.x - 1, s.y - 1, s.w + 2, s.h + 2);
      ctx.fillStyle = body;
      ctx.fillRect(s.x, s.y, s.w, s.h);
      // Pointed keep roof & spire tip
      ctx.fillRect(s.x + 8, s.y - 18, s.w - 16, 18);
      ctx.fillRect(s.x + Math.floor(s.w / 2) - 3, s.y - 32, 6, 14);
      // Floating rocky keel underneath tower
      ctx.fillRect(s.x + 6, s.y + s.h, s.w - 12, 12);
      ctx.fillRect(s.x + 14, s.y + s.h + 12, s.w - 28, 10);
      // Warm rim highlight & small gothic windows
      ctx.fillStyle = trim;
      ctx.fillRect(s.x, s.y, s.w, 3);
      ctx.fillStyle = '#c8aa66';
      ctx.fillRect(s.x + 12, s.y + 18, 4, 7);
      ctx.fillRect(s.x + s.w - 16, s.y + 18, 4, 7);
      ctx.fillRect(s.x + Math.floor(s.w / 2) - 2, s.y + 42, 4, 8);
    }
    return;
  }

  if (arena.id === 'ponte_do_abismo') {
    const pillars = [32, 126, 232, 348, 464, 578, 678];
    pillars.forEach((px, idx) => {
      const pw = 34 + (idx % 2) * 14;
      const topY = 92 + (idx % 3) * 28;
      ctx.fillStyle = LAYER_CONFIG.OUTLINE;
      ctx.fillRect(px - 1, topY - 1, pw + 2, viewH - topY + 2);
      ctx.fillStyle = body;
      ctx.fillRect(px, topY, pw, viewH - topY);
      // Fractured top cap
      ctx.fillStyle = trim;
      ctx.fillRect(px - 3, topY, pw + 6, 6);
      ctx.fillRect(px + 6, topY - 8, pw - 16, 8);
      // Faint glowing chasm runes
      ctx.fillStyle = blendHex(pal.runeAccent, '#3a4a8f', 0.35);
      ctx.fillRect(px + Math.floor(pw * 0.5) - 2, topY + 26, 4, 14);
      ctx.fillRect(px + Math.floor(pw * 0.5) - 1, topY + 46, 2, 18);
    });
    return;
  }

  if (arena.id === 'santuario_das_ruinas') {
    const cols = [40, 142, 250, 368, 480, 590, 682];
    cols.forEach((px, idx) => {
      const topY = 96 + (idx % 3) * 22;
      ctx.fillStyle = LAYER_CONFIG.OUTLINE;
      ctx.fillRect(px - 1, topY - 1, 28, viewH - topY + 2);
      ctx.fillStyle = body;
      ctx.fillRect(px, topY, 26, viewH - topY);
      ctx.fillStyle = trim;
      ctx.fillRect(px - 4, topY, 34, 7);
      // Broken connecting lintel arch
      if (idx % 2 === 0) {
        ctx.fillStyle = LAYER_CONFIG.OUTLINE;
        ctx.fillRect(px + 25, topY + 12, 82, 12);
        ctx.fillStyle = body;
        ctx.fillRect(px + 26, topY + 13, 80, 10);
      }
      // Moss drape
      ctx.fillStyle = '#4c7550';
      ctx.fillRect(px + 2, topY + 7, 10, 6);
      ctx.fillRect(px + 4, topY + 13, 4, 8);
    });
    return;
  }

  if (arena.id === 'catedral_do_eclipse') {
    // Giant eclipsed rose window & gothic flying buttresses
    const cx = Math.floor(layerW * 0.5);
    drawPixelDisc(ctx, cx, 138, 66, '#120e1a');
    drawPixelDisc(ctx, cx, 138, 56, '#3a2b52');
    drawPixelDisc(ctx, cx, 138, 42, '#694d80');
    drawPixelDisc(ctx, cx, 138, 22, '#ffd166');
    drawPixelDisc(ctx, cx, 138, 16, '#140f21');
    for (const bx of [80, 195, 510, 625]) {
      ctx.fillStyle = LAYER_CONFIG.OUTLINE;
      ctx.fillRect(bx - 1, 70, 34, viewH - 70);
      ctx.fillStyle = body;
      ctx.fillRect(bx, 71, 32, viewH - 71);
      ctx.fillStyle = trim;
      ctx.fillRect(bx + 12, 92, 8, 28);
      ctx.fillStyle = '#c9a65e';
      ctx.fillRect(bx + 14, 96, 4, 20);
    }
    return;
  }

  if (arena.id === 'relicario_das_mares') {
    // Sunken pearl dome & reef arches
    const cx = Math.floor(layerW * 0.5);
    drawPixelDisc(ctx, cx, 210, 118, '#0b2530');
    drawPixelDisc(ctx, cx, 210, 96, '#134754');
    drawPixelDisc(ctx, cx, 210, 34, '#6fffe9');
    drawPixelDisc(ctx, cx, 210, 20, '#d8fff9');
    for (const bx of [54, 174, 524, 644]) {
      ctx.fillStyle = LAYER_CONFIG.OUTLINE;
      ctx.fillRect(bx - 1, 128, 30, viewH - 128);
      ctx.fillStyle = body;
      ctx.fillRect(bx, 129, 28, viewH - 129);
      ctx.fillStyle = '#2ec4b6';
      ctx.fillRect(bx + 4, 129, 6, 16);
    }
    return;
  }

  // forja_vulcanica: volcanic calderas + giant industrial pipes/silhouettes
  const peaks = [
    { x: 0, w: 180, y: 142 },
    { x: 150, w: 165, y: 118 },
    { x: 295, w: 190, y: 146 },
    { x: 465, w: 175, y: 108 },
    { x: 610, w: 170, y: 138 },
  ];
  for (const pk of peaks) {
    ctx.fillStyle = LAYER_CONFIG.OUTLINE;
    ctx.fillRect(pk.x - 1, pk.y - 1, pk.w + 2, viewH - pk.y + 2);
    ctx.fillStyle = body;
    ctx.fillRect(pk.x, pk.y, pk.w, viewH - pk.y);
    ctx.fillRect(pk.x + 28, pk.y - 16, pk.w - 56, 16);
    // Warm rim vent glow
    ctx.fillStyle = '#b84b1e';
    ctx.fillRect(pk.x + Math.floor(pk.w * 0.5) - 10, pk.y - 16, 20, 4);
    ctx.fillStyle = '#e68c32';
    ctx.fillRect(pk.x + Math.floor(pk.w * 0.5) - 5, pk.y - 16, 10, 2);
  }
  // Distant smelter chimneys & pipes
  for (let x = 90; x < layerW; x += 190) {
    ctx.fillStyle = '#1b1318';
    ctx.fillRect(x, 60, 14, viewH - 60);
    ctx.fillRect(x - 4, 60, 22, 6);
    ctx.fillRect(x + 14, 150, 46, 8);
  }
}

function bakeMidLayer(
  ctx: CanvasRenderingContext2D,
  arena: ArenaDefinition,
  layerW: number,
  viewH: number
): void {
  const pal = arena.palette;
  const body = blendHex(pal.midArchitecture, '#151624', 0.22);
  const rim = blendHex(pal.stonePrimary, pal.skyBottom, 0.28);

  for (let x = -20; x < layerW + 20; x += 116) {
    if (arena.id === 'santuario_das_ruinas') {
      ctx.fillStyle = LAYER_CONFIG.OUTLINE;
      ctx.fillRect(x - 1, viewH - 122, 22, 122);
      ctx.fillStyle = body;
      ctx.fillRect(x, viewH - 121, 20, 121);
      ctx.fillStyle = rim;
      ctx.fillRect(x - 4, viewH - 121, 28, 6);
      ctx.fillStyle = body;
      ctx.fillRect(x + 20, viewH - 98, 96, 11);
      ctx.fillStyle = '#4f7a53';
      ctx.fillRect(x + 26, viewH - 98, 32, 4);
      ctx.fillRect(x + 32, viewH - 94, 4, 14);
    } else if (arena.id === 'forja_vulcanica') {
      // Heavy industrial girder & forge anvil silhouette
      ctx.fillStyle = LAYER_CONFIG.OUTLINE;
      ctx.fillRect(x + 42, 0, 8, 126);
      ctx.fillStyle = '#24191e';
      ctx.fillRect(x + 44, 0, 4, 124);
      ctx.fillStyle = body;
      ctx.fillRect(x, viewH - 92, 28, 92);
      ctx.fillRect(x + 28, viewH - 76, 88, 12);
      // Riveted beam highlight
      ctx.fillStyle = '#5c3c36';
      ctx.fillRect(x + 34, viewH - 73, 4, 4);
      ctx.fillRect(x + 70, viewH - 73, 4, 4);
      // Distant anvil silhouette on girder
      ctx.fillStyle = '#1b1218';
      ctx.fillRect(x + 48, viewH - 90, 26, 14);
      ctx.fillRect(x + 42, viewH - 94, 38, 6);
    } else if (arena.id === 'ponte_do_abismo') {
      ctx.fillStyle = LAYER_CONFIG.OUTLINE;
      ctx.fillRect(x - 1, viewH - 108, 26, 108);
      ctx.fillStyle = body;
      ctx.fillRect(x, viewH - 107, 24, 107);
      ctx.fillStyle = rim;
      ctx.fillRect(x + 24, viewH - 92, 92, 13);
      // Broken arch notch
      ctx.fillStyle = '#1a152b';
      ctx.fillRect(x + 62, viewH - 92, 12, 6);
    } else {
      // bastilha_flutuante battlements
      ctx.fillStyle = LAYER_CONFIG.OUTLINE;
      ctx.fillRect(x - 1, viewH - 108, 24, 108);
      ctx.fillStyle = body;
      ctx.fillRect(x, viewH - 107, 22, 107);
      ctx.fillRect(x + 22, viewH - 92, 94, 14);
      ctx.fillStyle = rim;
      ctx.fillRect(x, viewH - 107, 22, 3);
      ctx.fillRect(x + 22, viewH - 92, 94, 3);
      // Castle crenellations
      ctx.fillStyle = body;
      ctx.fillRect(x + 40, viewH - 100, 14, 8);
      ctx.fillRect(x + 76, viewH - 100, 14, 8);
    }
  }
}
