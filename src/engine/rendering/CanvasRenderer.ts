import { getActiveArenaPlatforms } from '../arena/DynamicArenaSystem';
import { SIMULATION_CONFIG } from '../config/PhysicsConfig';
import type { World } from '../core/World';
import type { ParticleSystem } from '../effects/ParticleSystem';
import { getRespawnPlatformForPlayer } from '../physics/PlatformSystem';
import { CANVAS_HEIGHT, CANVAS_WIDTH, type PlayerRuntime, type Vector2 } from '../types';
import {
  renderArenaLedgeMarkers,
  renderDynamicArenaLayer,
  renderParallaxSkyAndSilhouettes,
  renderPlatform,
  renderRespawnPlatform,
  renderWorldBackdropProps,
} from './ArenaBackdropRenderer';
import { ArenaLayerCache } from './ArenaLayerCache';
import type { Camera } from './Camera';
import type { DebugRenderer } from './DebugRenderer';
import { PixelArtAtlas } from './PixelArtAtlas';
import { renderProjectilesAndSpecialVfx } from './ProjectileRenderer';
import type { SpriteRenderer } from './SpriteRenderer';

export const INTERNAL_PIXEL_WIDTH = 640;
export const INTERNAL_PIXEL_HEIGHT = 360;
const BUFFER_SCALE = INTERNAL_PIXEL_WIDTH / CANVAS_WIDTH; // Exact 0.5x -> crisp 2x integer blit!

/**
 * Pixel-Perfect 16-bit Canvas 2D Renderer.
 * Renders the entire arena scene into an internal low-resolution offscreen buffer
 * (640x360) with imageSmoothingEnabled = false, then performs an exact 2x nearest
 * blit to the visible 1280x720 canvas (zero mixels, zero shadowBlur).
 */
export class CanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bufferCanvas: HTMLCanvasElement;
  private readonly bufferCtx: CanvasRenderingContext2D;
  private readonly atlas: PixelArtAtlas;
  private readonly arenaLayerCache: ArenaLayerCache;
  private effectiveDpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.effectiveDpr =
      typeof window !== 'undefined'
        ? Math.min(window.devicePixelRatio || 1, SIMULATION_CONFIG.MAX_RENDER_DPR)
        : 1;
    this.canvas.width = Math.round(CANVAS_WIDTH * this.effectiveDpr);
    this.canvas.height = Math.round(CANVAS_HEIGHT * this.effectiveDpr);

    const context = this.canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('Canvas 2D context could not be initialized.');
    }
    this.ctx = context;
    this.ctx.imageSmoothingEnabled = false;

    this.bufferCanvas = document.createElement('canvas');
    this.bufferCanvas.width = INTERNAL_PIXEL_WIDTH;
    this.bufferCanvas.height = INTERNAL_PIXEL_HEIGHT;
    const bctx = this.bufferCanvas.getContext('2d', { alpha: false });
    if (!bctx) {
      throw new Error('Offscreen pixel buffer could not be initialized.');
    }
    this.bufferCtx = bctx;
    this.bufferCtx.imageSmoothingEnabled = false;

    this.atlas = new PixelArtAtlas();
    this.arenaLayerCache = new ArenaLayerCache();
  }

  public renderFrame(
    world: World,
    camera: Camera,
    spriteRenderer: SpriteRenderer,
    particles: ParticleSystem,
    debugRenderer: DebugRenderer,
    alpha: number,
    fps: number,
    debugEnabled: boolean
  ): void {
    const bctx = this.bufferCtx;
    bctx.imageSmoothingEnabled = false;

    const interpolatedFeetList = world.players.map((p) => interpolatePosition(p, alpha));

    const framingTargets: Vector2[] = [];
    for (let i = 0; i < world.players.length; i++) {
      const p = world.players[i]!;
      if (!p.eliminated && p.currentAction !== 'ko') {
        const feet = interpolatedFeetList[i]!;
        framingTargets.push({ x: feet.x, y: feet.y - 40 });
      }
    }
    const livingPlayers = world.players.filter(
      (p) => !p.eliminated && p.currentAction !== 'ko'
    );
    const lastStockDrama =
      livingPlayers.length === 2 &&
      livingPlayers[0]!.combat.stocks === 1 &&
      livingPlayers[1]!.combat.stocks === 1;
    const da = world.dynamicArena;
    let focusBias: Vector2 | undefined;
    if (da.enabled) {
      if (world.arena.id === 'forja_vulcanica') {
        const rise = Math.max(0, 840 - da.lavaLevelY);
        focusBias = { x: 0, y: -Math.min(60, rise * 0.18) };
      } else if (world.arena.id === 'bastilha_flutuante') {
        focusBias = { x: Math.sin(da.counterweightAngleRad) * 45, y: 0 };
      }
    }
    camera.updateFraming(framingTargets, world.arena, lastStockDrama, focusBias);

    // 1. Low-res buffer screen-space sky & Bayer-dithered parallax backdrop
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    renderParallaxSkyAndSilhouettes(
      bctx,
      world.arena,
      camera,
      this.atlas,
      world.tick,
      INTERNAL_PIXEL_WIDTH,
      INTERNAL_PIXEL_HEIGHT,
      this.arenaLayerCache
    );

    // 2. Low-res buffer world-space transform (scaled cleanly into 640x360)
    const screenOrigin = camera.worldToScreen({ x: 0, y: 0 });
    const worldScale = camera.zoom * BUFFER_SCALE;
    bctx.setTransform(
      worldScale,
      0,
      0,
      worldScale,
      Math.round(screenOrigin.x * BUFFER_SCALE),
      Math.round(screenOrigin.y * BUFFER_SCALE)
    );

    renderWorldBackdropProps(bctx, world.arena, world.tick);
    particles.renderLayer(bctx, 'bg');

    for (const plat of getActiveArenaPlatforms(world)) {
      renderPlatform(bctx, world.arena, plat, this.atlas);
    }
    renderArenaLedgeMarkers(bctx, world.arena, world.tick);
    renderDynamicArenaLayer(bctx, world, world.tick);

    for (const player of world.players) {
      const respawnPlat = getRespawnPlatformForPlayer(player);
      if (respawnPlat) {
        renderRespawnPlatform(bctx, respawnPlat, world.tick, player.profile.accentColor);
      }
    }

    // Track duplicate characters for subtle team-color identification rings
    const charCounts = new Map<string, number>();
    for (const p of world.players) {
      charCounts.set(p.characterId, (charCounts.get(p.characterId) ?? 0) + 1);
    }

    // Grounded elliptical pixel shadows under all living fighters
    for (let i = 0; i < world.players.length; i++) {
      renderGroundedPixelShadow(bctx, world, world.players[i]!, interpolatedFeetList[i]!);
    }

    const inHitstop = world.hitstopTicksRemaining > 0;
    for (let i = 0; i < world.players.length; i++) {
      const p = world.players[i]!;
      const isDuplicate = (charCounts.get(p.characterId) ?? 0) > 1;
      spriteRenderer.renderPlayer(bctx, p, interpolatedFeetList[i]!, world.tick, inHitstop, isDuplicate);
    }

    renderProjectilesAndSpecialVfx(bctx, world, alpha);
    particles.renderLayer(bctx, 'fg');

    // 3. Crisp nearest-neighbor blit from 640x360 buffer to DPR-clamped visible canvas
    const ctx = this.ctx;
    ctx.setTransform(this.effectiveDpr, 0, 0, this.effectiveDpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      this.bufferCanvas,
      0,
      0,
      INTERNAL_PIXEL_WIDTH,
      INTERNAL_PIXEL_HEIGHT,
      0,
      0,
      CANVAS_WIDTH,
      CANVAS_HEIGHT
    );

    // 4. Optional F3 debug overlay on DPR-clamped canvas for crisp telemetry readability
    if (debugEnabled) {
      camera.applyTransform(ctx);
      debugRenderer.renderWorldDebug(ctx, world);
      debugRenderer.renderScreenTelemetry(ctx, world, camera, fps);
    }
  }
}

function renderGroundedPixelShadow(
  ctx: CanvasRenderingContext2D,
  world: World,
  player: PlayerRuntime,
  feet: Vector2
): void {
  if (player.currentAction === 'ko') return;

  // Find closest platform surface beneath fighter's feet
  let surfaceY: number | null = null;
  for (const plat of world.arena.platforms) {
    if (feet.x >= plat.x - 10 && feet.x <= plat.x + plat.width + 10 && plat.y >= feet.y - 4) {
      if (surfaceY === null || plat.y < surfaceY) {
        surfaceY = plat.y;
      }
    }
  }
  if (surfaceY === null) return;

  const heightAbove = Math.max(0, surfaceY - feet.y);
  if (heightAbove > 180) return;

  const shrink = Math.max(0.32, 1 - heightAbove / 200);
  const halfW = Math.round(18 * shrink);
  const cx = Math.round(feet.x);
  const sy = Math.round(surfaceY);

  // Clean subtle 2-row grounded pixel shadow (never obscures sprite legs)
  ctx.save();
  ctx.globalAlpha = 0.26 * shrink;
  ctx.fillStyle = '#09070f';
  ctx.fillRect(cx - halfW, sy, halfW * 2, 2);
  ctx.fillRect(cx - halfW + 4, sy + 2, Math.max(4, (halfW - 4) * 2), 2);
  ctx.restore();
}

function interpolatePosition(
  player: World['players'][number],
  alpha: number
): Vector2 {
  const prev = player.physics.previousPosition;
  const curr = player.physics.position;
  return {
    x: prev.x + (curr.x - prev.x) * alpha,
    y: prev.y + (curr.y - prev.y) * alpha,
  };
}
