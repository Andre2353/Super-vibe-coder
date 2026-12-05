import type { World } from '../core/World';
import type { ParticleSystem } from '../effects/ParticleSystem';
import { getRespawnPlatformForPlayer } from '../physics/PlatformSystem';
import { CANVAS_HEIGHT, CANVAS_WIDTH, type Vector2 } from '../types';
import {
  renderParallaxSkyAndSilhouettes,
  renderPlatform,
  renderRespawnPlatform,
  renderWorldBackdropProps,
} from './ArenaBackdropRenderer';
import type { Camera } from './Camera';
import type { DebugRenderer } from './DebugRenderer';
import { renderProjectilesAndSpecialVfx } from './ProjectileRenderer';
import type { SpriteRenderer } from './SpriteRenderer';

/**
 * Coordinates Canvas 2D frame rendering:
 * parallax backdrops, procedural Dark Fantasy arenas, platforms, projectiles,
 * interpolated fighters, particles, and optional F3 debug overlays.
 */
export class CanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.canvas.width = CANVAS_WIDTH;
    this.canvas.height = CANVAS_HEIGHT;

    const context = this.canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('Canvas 2D context could not be initialized.');
    }
    this.ctx = context;
    this.ctx.imageSmoothingEnabled = false;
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
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    const p1Feet = interpolatePosition(world.players[0], alpha);
    const p2Feet = interpolatePosition(world.players[1], alpha);

    const framingTargets: Vector2[] = [];
    if (world.players[0].currentAction !== 'ko') {
      framingTargets.push({ x: p1Feet.x, y: p1Feet.y - 40 });
    }
    if (world.players[1].currentAction !== 'ko') {
      framingTargets.push({ x: p2Feet.x, y: p2Feet.y - 40 });
    }
    camera.updateFraming(framingTargets, world.arena);

    // 1. Screen-space sky & multi-layer parallax background
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    renderParallaxSkyAndSilhouettes(ctx, world.arena, camera, world.tick);

    // 2. World-space arena architecture, platforms, particles, fighters & projectiles
    camera.applyTransform(ctx);
    renderWorldBackdropProps(ctx, world.arena, world.tick);
    particles.renderLayer(ctx, 'bg');

    for (const plat of world.arena.platforms) {
      renderPlatform(ctx, world.arena, plat);
    }

    for (const player of world.players) {
      const respawnPlat = getRespawnPlatformForPlayer(player);
      if (respawnPlat) {
        renderRespawnPlatform(ctx, respawnPlat, world.tick, player.profile.accentColor);
      }
    }

    const inHitstop = world.hitstopTicksRemaining > 0;
    spriteRenderer.renderPlayer(ctx, world.players[0], p1Feet, world.tick, inHitstop);
    spriteRenderer.renderPlayer(ctx, world.players[1], p2Feet, world.tick, inHitstop);

    renderProjectilesAndSpecialVfx(ctx, world, alpha);
    particles.renderLayer(ctx, 'fg');

    if (debugEnabled) {
      debugRenderer.renderWorldDebug(ctx, world);
      debugRenderer.renderScreenTelemetry(ctx, world, camera, fps);
    }
  }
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
