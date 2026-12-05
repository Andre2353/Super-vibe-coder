import type { ArenaDefinition, ArenaId } from '../types';

export interface ArenaTileset {
  solidTop: HTMLCanvasElement;
  solidBody: HTMLCanvasElement;
  semisolid: HTMLCanvasElement;
}

const TILE_SIZE = 16;

// Classic 4x4 Bayer ordered dithering matrix (0..15)
const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

// Crisp 3x5 bitmap glyphs for P1 / P2 / CPU badges in low-res pixel buffer
const BITMAP_GLYPHS: Readonly<Record<string, readonly string[]>> = {
  P: ['111', '101', '111', '100', '100'],
  C: ['111', '100', '100', '100', '111'],
  U: ['101', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
};

/**
 * Pre-generates 16x16 pixel-art tilesets, Bayer 4x4 dithering patterns,
 * and bitmap pixel-font helpers once at boot (zero per-frame allocations).
 */
export class PixelArtAtlas {
  private readonly tilesets = new Map<ArenaId, ArenaTileset>();
  private readonly ditherPatterns = new Map<string, CanvasPattern | null>();

  public getTileset(arena: ArenaDefinition): ArenaTileset | null {
    if (typeof document === 'undefined') {
      return null;
    }
    const cached = this.tilesets.get(arena.id);
    if (cached) {
      return cached;
    }
    const built = buildArenaTileset(arena);
    this.tilesets.set(arena.id, built);
    return built;
  }

  public fillBayerDitherRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    colorA: string,
    colorB: string,
    threshold: number
  ): void {
    const key = `${colorA}|${colorB}|${threshold}`;
    let pattern = this.ditherPatterns.get(key);
    if (pattern === undefined) {
      pattern = createBayerPattern(ctx, colorA, colorB, threshold);
      this.ditherPatterns.set(key, pattern);
    }
    if (!pattern) {
      ctx.fillStyle = colorA;
      ctx.fillRect(x, y, w, h);
      return;
    }
    ctx.fillStyle = pattern;
    ctx.fillRect(x, y, w, h);
  }
}

export function drawBitmapPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  topY: number,
  color: string,
  outlineColor = '#120e1a',
  pixelScale = 1
): void {
  const chars = text.toUpperCase().split('');
  const totalWidth = (chars.length * 4 - 1) * pixelScale;
  const startX = Math.round(centerX - totalWidth * 0.5);
  const startY = Math.round(topY);

  // 1px dark outline pass
  ctx.fillStyle = outlineColor;
  for (let ci = 0; ci < chars.length; ci++) {
    const glyph = BITMAP_GLYPHS[chars[ci]!];
    if (!glyph) continue;
    const gx = startX + ci * 4 * pixelScale;
    for (let row = 0; row < glyph.length; row++) {
      const line = glyph[row]!;
      for (let col = 0; col < line.length; col++) {
        if (line[col] !== '1') continue;
        const px = gx + col * pixelScale;
        const py = startY + row * pixelScale;
        ctx.fillRect(px - pixelScale, py, pixelScale * 3, pixelScale);
        ctx.fillRect(px, py - pixelScale, pixelScale, pixelScale * 3);
      }
    }
  }

  // Main bright glyph pass
  ctx.fillStyle = color;
  for (let ci = 0; ci < chars.length; ci++) {
    const glyph = BITMAP_GLYPHS[chars[ci]!];
    if (!glyph) continue;
    const gx = startX + ci * 4 * pixelScale;
    for (let row = 0; row < glyph.length; row++) {
      const line = glyph[row]!;
      for (let col = 0; col < line.length; col++) {
        if (line[col] !== '1') continue;
        ctx.fillRect(gx + col * pixelScale, startY + row * pixelScale, pixelScale, pixelScale);
      }
    }
  }
}

function createOffscreen(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [canvas, ctx];
}

function createBayerPattern(
  targetCtx: CanvasRenderingContext2D,
  colorA: string,
  colorB: string,
  threshold: number
): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  const [tile, tctx] = createOffscreen(4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      tctx.fillStyle = BAYER_4X4[y]![x]! < threshold ? colorB : colorA;
      tctx.fillRect(x, y, 1, 1);
    }
  }
  return targetCtx.createPattern(tile, 'repeat');
}

function buildArenaTileset(arena: ArenaDefinition): ArenaTileset {
  const pal = arena.palette;

  // 1. Solid Top Cap Tile (16x16)
  const [solidTop, topCtx] = createOffscreen(TILE_SIZE);
  topCtx.fillStyle = pal.stonePrimary;
  topCtx.fillRect(0, 0, 16, 16);

  // Dark 1px top outline + bright beveled top lip
  topCtx.fillStyle = '#120e1a';
  topCtx.fillRect(0, 0, 16, 1);
  topCtx.fillStyle = pal.stoneHighlight;
  topCtx.fillRect(0, 1, 16, 3);
  topCtx.fillStyle = pal.stoneShadow;
  topCtx.fillRect(0, 4, 16, 1);

  // Beveled stone block seams
  topCtx.fillStyle = pal.stoneShadow;
  topCtx.fillRect(7, 1, 1, 15);
  topCtx.fillRect(0, 10, 16, 1);
  topCtx.fillRect(15, 10, 1, 6);
  // Subtle highlight bevel on brick corners
  topCtx.fillStyle = pal.stoneHighlight;
  topCtx.fillRect(1, 5, 5, 1);
  topCtx.fillRect(9, 5, 5, 1);
  topCtx.fillRect(1, 11, 12, 1);

  // Arena-specific top identity
  if (arena.id === 'santuario_das_ruinas') {
    // Lush hanging pixel moss cap
    topCtx.fillStyle = '#2d6e50';
    topCtx.fillRect(0, 1, 16, 3);
    topCtx.fillStyle = '#52b87e';
    topCtx.fillRect(1, 1, 5, 2);
    topCtx.fillRect(9, 1, 6, 2);
    topCtx.fillStyle = '#2d6e50';
    topCtx.fillRect(2, 4, 3, 3);
    topCtx.fillRect(11, 4, 4, 2);
    topCtx.fillRect(12, 6, 2, 2);
  } else if (arena.id === 'forja_vulcanica') {
    // Basalt obsidian with glowing ember veins
    topCtx.fillStyle = '#ff6a1a';
    topCtx.fillRect(7, 6, 1, 4);
    topCtx.fillRect(8, 9, 3, 1);
    topCtx.fillStyle = '#ffd166';
    topCtx.fillRect(7, 7, 1, 2);
  } else if (arena.id === 'ponte_do_abismo') {
    // Carved abyssal crimson rune trim
    topCtx.fillStyle = pal.runeAccent;
    topCtx.fillRect(3, 7, 2, 2);
    topCtx.fillRect(11, 7, 2, 2);
  } else {
    // Bastilha gothic stone weathering & crack
    topCtx.fillStyle = '#120e1a';
    topCtx.fillRect(4, 6, 1, 3);
    topCtx.fillRect(5, 8, 1, 2);
  }

  // 2. Solid Masonry Body Tile (16x16)
  const [solidBody, bodyCtx] = createOffscreen(TILE_SIZE);
  bodyCtx.fillStyle = pal.stonePrimary;
  bodyCtx.fillRect(0, 0, 16, 16);
  bodyCtx.fillStyle = pal.stoneShadow;
  bodyCtx.fillRect(0, 0, 16, 1);
  bodyCtx.fillRect(0, 8, 16, 1);
  bodyCtx.fillRect(8, 0, 1, 8);
  bodyCtx.fillRect(2, 8, 1, 8);
  bodyCtx.fillRect(14, 8, 1, 8);
  // Subtle brick highlight + texture pixel
  bodyCtx.fillStyle = pal.stoneHighlight;
  bodyCtx.fillRect(1, 1, 6, 1);
  bodyCtx.fillRect(9, 1, 6, 1);
  bodyCtx.fillRect(4, 9, 8, 1);
  if (arena.id === 'forja_vulcanica') {
    bodyCtx.fillStyle = '#d9481c';
    bodyCtx.fillRect(8, 3, 1, 4);
    bodyCtx.fillStyle = '#ffae42';
    bodyCtx.fillRect(8, 4, 1, 2);
  } else if (arena.id === 'santuario_das_ruinas') {
    bodyCtx.fillStyle = '#2d6e50';
    bodyCtx.fillRect(3, 10, 3, 2);
    bodyCtx.fillRect(10, 2, 2, 2);
  }

  // 3. Semisolid Platform Tile (16x16 -> dark timber + iron rivets OR runic floating stone)
  const [semisolid, semiCtx] = createOffscreen(TILE_SIZE);
  const isWood = arena.id === 'bastilha_flutuante' || arena.id === 'santuario_das_ruinas';
  if (isWood) {
    // Forged wood beam with bright top & iron brackets
    semiCtx.fillStyle = '#120e1a';
    semiCtx.fillRect(0, 0, 16, 1);
    semiCtx.fillRect(0, 11, 16, 1);
    semiCtx.fillStyle = arena.id === 'santuario_das_ruinas' ? '#7b9972' : '#9c7853';
    semiCtx.fillRect(0, 1, 16, 2);
    semiCtx.fillStyle = '#5c3f28';
    semiCtx.fillRect(0, 3, 16, 5);
    semiCtx.fillStyle = '#3b2618';
    semiCtx.fillRect(0, 8, 16, 3);
    // Wood grain + iron bracket with rivets
    semiCtx.fillStyle = '#2d2938';
    semiCtx.fillRect(6, 1, 4, 10);
    semiCtx.fillStyle = '#8b839c';
    semiCtx.fillRect(7, 3, 2, 2);
    semiCtx.fillRect(7, 7, 2, 2);
  } else {
    // Forged dark iron / runic floating slab
    semiCtx.fillStyle = '#120e1a';
    semiCtx.fillRect(0, 0, 16, 1);
    semiCtx.fillRect(0, 11, 16, 1);
    semiCtx.fillStyle = pal.stoneHighlight;
    semiCtx.fillRect(0, 1, 16, 2);
    semiCtx.fillStyle = pal.stonePrimary;
    semiCtx.fillRect(0, 3, 16, 5);
    semiCtx.fillStyle = pal.stoneShadow;
    semiCtx.fillRect(0, 8, 16, 3);
    // Glowing forge/rune inlay
    semiCtx.fillStyle = pal.runeAccent;
    semiCtx.fillRect(3, 5, 4, 2);
    semiCtx.fillRect(10, 5, 4, 2);
  }

  return { solidTop, solidBody, semisolid };
}
