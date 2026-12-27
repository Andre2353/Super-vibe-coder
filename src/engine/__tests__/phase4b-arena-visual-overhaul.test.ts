import { describe, expect, it, vi } from 'vitest';
import { ARENAS } from '../../data/arenas';
import { resolveArenaLedges, validateArenaMetrics } from '../../data/arenas/ArenaSchema';
import {
  renderArenaLedgeMarkers,
  renderParallaxSkyAndSilhouettes,
  renderPlatform,
  renderWorldBackdropProps,
} from '../rendering/ArenaBackdropRenderer';
import { ArenaLayerCache } from '../rendering/ArenaLayerCache';
import { Camera } from '../rendering/Camera';
import { PixelArtAtlas } from '../rendering/PixelArtAtlas';

function createMockCtx(): CanvasRenderingContext2D {
  return {
    fillStyle: '#000000',
    globalAlpha: 1,
    imageSmoothingEnabled: false,
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    createPattern: vi.fn(() => null),
  } as unknown as CanvasRenderingContext2D;
}

function createMockCanvasFactory() {
  const created: Array<{ width: number; height: number; ctx: CanvasRenderingContext2D }> = [];
  const factory = (width: number, height: number): HTMLCanvasElement => {
    const ctx = createMockCtx();
    const record = { width, height, ctx };
    created.push(record);
    return {
      width,
      height,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement;
  };
  return { factory, created };
}

describe('Phase 4B — Arena Visual Overhaul, Offscreen Layer Cache & Competitive Readability', () => {
  it('preserves exact physics metrics, valid ledges, wallJumpable faces, and distinct semisolids across all 6 arenas', () => {
    expect(ARENAS).toHaveLength(6);
    for (const arena of ARENAS) {
      const report = validateArenaMetrics(arena);
      expect(report.issues, `${arena.id} validation issues`).toEqual([]);
      expect(report.valid).toBe(true);

      const ledges = resolveArenaLedges(arena);
      expect(ledges.length).toBeGreaterThanOrEqual(2);
      expect(ledges.some((l) => l.side === 'left')).toBe(true);
      expect(ledges.some((l) => l.side === 'right')).toBe(true);

      expect(arena.platforms.some((p) => p.kind === 'solid' && p.wallJumpable)).toBe(true);
      if (arena.id === 'ponte_do_abismo') {
        expect(arena.platforms.some((p) => p.kind === 'semisolid')).toBe(false);
      } else {
        expect(arena.platforms.some((p) => p.kind === 'semisolid')).toBe(true);
      }
    }
  });

  it('caches static sky/far/mid offscreen layers once per arena without re-allocating on subsequent frames', () => {
    const { factory, created } = createMockCanvasFactory();
    const cache = new ArenaLayerCache(factory);
    const atlas = new PixelArtAtlas();

    const first = cache.getLayers(ARENAS[0]!, atlas, 640, 360);
    expect(first).not.toBeNull();
    expect(created).toHaveLength(3); // sky + far + mid
    expect(cache.getCachedCount()).toBe(1);

    // Calling again for the same arena must reuse the exact cached canvases
    const second = cache.getLayers(ARENAS[0]!, atlas, 640, 360);
    expect(second).toBe(first);
    expect(created).toHaveLength(3);

    // Different arena caches a new set of 3 layers
    const third = cache.getLayers(ARENAS[1]!, atlas, 640, 360);
    expect(third).not.toBeNull();
    expect(created).toHaveLength(6);
    expect(cache.getCachedCount()).toBe(2);

    cache.clear();
    expect(cache.getCachedCount()).toBe(0);
  });

  it('renders parallax sky, animated atmosphere, stage props, platforms, and ledge markers cleanly across all 4 arenas', () => {
    const { factory } = createMockCanvasFactory();
    const cache = new ArenaLayerCache(factory);
    const atlas = new PixelArtAtlas();
    const camera = new Camera();

    for (const arena of ARENAS) {
      const ctx = createMockCtx();
      camera.resetToArena(arena);

      for (const tick of [0, 16, 45]) {
        renderParallaxSkyAndSilhouettes(ctx, arena, camera, atlas, tick, 640, 360, cache);
        renderWorldBackdropProps(ctx, arena, tick);
        for (const plat of arena.platforms) {
          renderPlatform(ctx, arena, plat, atlas);
        }
        renderArenaLedgeMarkers(ctx, arena, tick);
      }

      // Must draw cached sky/far/mid images + animated elements
      expect(ctx.drawImage).toHaveBeenCalled();
      expect(ctx.fillRect).toHaveBeenCalled();
    }

    expect(cache.getCachedCount()).toBe(6);
  });
});
